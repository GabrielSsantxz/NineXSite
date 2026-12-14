const root = document.querySelector("#ticket-app");
let session;
let categories = [];
let tickets = [];
let selectedTicketId = null;
let newestMessageStamp = "";
let lastRenderedStatus = "";
const TICKET_UPLOAD_LIMITS = { files: 5, fileSize: 25 * 1024 * 1024, totalSize: 50 * 1024 * 1024 };
const TICKET_UPLOAD_TYPES = new Set([
  "image/avif", "image/gif", "image/jpeg", "image/png", "image/webp",
  "video/mp4", "video/quicktime", "video/webm",
  "application/pdf", "text/plain", "text/csv", "application/rtf",
  "application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);
const TICKET_UPLOAD_ACCEPT = [...TICKET_UPLOAD_TYPES].join(",");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

async function request(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !(options.body instanceof FormData)) headers["Content-Type"] = "application/json";
  const response = await fetch(url, { credentials: "same-origin", ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || "Não foi possível concluir a solicitação."), { status: response.status });
  return data;
}

function dateLabel(value) {
  const raw = String(value || "");
  const date = new Date(raw.includes(" ") ? `${raw.replace(" ", "T")}Z` : raw);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium", timeStyle: "short",
  }).format(date);
}

function showError(message) {
  const main = document.querySelector("#ticket-main");
  if (main) main.innerHTML = `<article class="card content-card appeal-login"><h2>Não foi possível abrir</h2><p>${escapeHtml(message)}</p></article>`;
}

function bindTicketFilePicker(form, buttonId, inputId, listId, errorId) {
  const picker = form.querySelector(`#${buttonId}`);
  const input = form.querySelector(`#${inputId}`);
  const list = form.querySelector(`#${listId}`);
  const error = form.querySelector(`#${errorId}`);
  let selectedFiles = [];
  const render = () => {
    list.innerHTML = selectedFiles.map((file, index) => {
      const type = file.type.startsWith("video/") ? "VID" : file.type.startsWith("image/") ? "IMG"
        : (file.name.split(".").pop() || "FILE").slice(0, 4).toUpperCase();
      return `<div class="report-file-row"><span class="report-file-type">${escapeHtml(type)}</span><span class="report-file-name">${escapeHtml(file.name)}<small>${(file.size / (1024 * 1024)).toFixed(1)} MB</small></span><button type="button" class="icon-button" data-remove-ticket-file="${index}" aria-label="Remover ${escapeHtml(file.name)}">×</button></div>`;
    }).join("");
    list.querySelectorAll("[data-remove-ticket-file]").forEach((removeButton) => removeButton.addEventListener("click", () => {
      selectedFiles.splice(Number(removeButton.dataset.removeTicketFile), 1);
      render();
    }));
  };
  const add = (files) => {
    const nextFiles = [...selectedFiles, ...files];
    const invalidType = nextFiles.find((file) => !TICKET_UPLOAD_TYPES.has(file.type));
    const invalidSize = nextFiles.find((file) => file.size > TICKET_UPLOAD_LIMITS.fileSize);
    const totalSize = nextFiles.reduce((total, file) => total + file.size, 0);
    if (nextFiles.length > TICKET_UPLOAD_LIMITS.files || totalSize > TICKET_UPLOAD_LIMITS.totalSize
      || invalidType || invalidSize) {
      error.textContent = invalidType ? `Formato não aceito: ${invalidType.name}`
        : invalidSize ? `Cada arquivo pode ter até 25 MB: ${invalidSize.name}`
          : "Adicione até 5 arquivos e 50 MB no total.";
      error.hidden = false;
      return;
    }
    selectedFiles = nextFiles;
    error.hidden = true;
    render();
  };
  picker.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    add(Array.from(input.files || []));
    input.value = "";
  });
  form.addEventListener("dragover", (event) => {
    event.preventDefault();
    picker.classList.add("dragover");
  });
  form.addEventListener("dragleave", (event) => {
    if (!form.contains(event.relatedTarget)) picker.classList.remove("dragover");
  });
  form.addEventListener("drop", (event) => {
    event.preventDefault();
    picker.classList.remove("dragover");
    add(Array.from(event.dataTransfer?.files || []));
  });
  return () => selectedFiles;
}

function statusName(ticket) {
  if (ticket.status === "closed") return "Encerrado";
  return ticket.conversation_status === "waiting_member" ? "Aguardando você" : "Aguardando equipe";
}

function renderShell() {
  root.innerHTML = `<header class="appeal-title report-title">
      <div><span class="eyebrow">NINEX · SUPORTE</span><h1>Central de suporte</h1><p>Olá, ${escapeHtml(session.user.username)}. Abra um atendimento privado e acompanhe as respostas da equipe.</p></div>
      ${session.user.avatar ? `<img src="${escapeHtml(session.user.avatar)}" alt="" class="appeal-avatar">` : ""}
    </header>
    <div class="report-layout">
      <aside class="report-sidebar"><article class="card report-list-card">
        <div class="report-list-heading"><div><h2>Seus atendimentos</h2><p>Conversas sincronizadas com o Discord.</p></div><button class="button small" id="new-ticket">Novo</button></div>
        <div id="ticket-list" class="report-ticket-list"></div>
      </article></aside>
      <section id="ticket-main" class="report-main"></section>
    </div>
    <footer class="appeal-footer report-footer"><a href="/">Voltar ao NineX</a><span>Somente você e a equipe autorizada podem ver seus atendimentos.</span></footer>`;
  const list = document.querySelector("#ticket-list");
  list.innerHTML = tickets.length ? tickets.map((ticket) => {
    const category = categories.find((item) => item.id === ticket.category)?.name || ticket.category;
    return `<button class="report-ticket-item ${Number(ticket.id) === Number(selectedTicketId) ? "active" : ""}" type="button" data-ticket-open="${ticket.id}">
      <span class="report-ticket-top"><strong>Atendimento #${ticket.id}</strong><span class="badge ${ticket.status === "closed" ? "" : "green"}">${statusName(ticket)}</span></span>
      <span class="report-ticket-target">${escapeHtml(ticket.subject)} · ${escapeHtml(category)}</span>
      <span class="report-ticket-preview">${ticket.priority === "urgent" ? "Urgente · " : ticket.priority === "high" ? "Prioridade alta · " : ""}${dateLabel(ticket.updated_at)}</span>
    </button>`;
  }).join("") : `<p class="report-list-empty">Seus atendimentos aparecerão aqui após o primeiro envio.</p>`;
  list.querySelectorAll("[data-ticket-open]").forEach((button) => button.addEventListener("click", () => {
    selectedTicketId = Number(button.dataset.ticketOpen);
    renderShell();
    showThread(selectedTicketId).catch(showError);
  }));
  document.querySelector("#new-ticket").addEventListener("click", showNewTicketForm);
  if (selectedTicketId && tickets.some((ticket) => Number(ticket.id) === Number(selectedTicketId))) {
    showThread(selectedTicketId).catch(showError);
  } else {
    selectedTicketId = null;
    showNewTicketForm();
  }
}

function showNewTicketForm() {
  selectedTicketId = null;
  const main = document.querySelector("#ticket-main");
  main.innerHTML = `<form id="ticket-create-form" class="card content-card appeal-submit report-create-form">
    <div class="report-form-heading"><span class="report-form-icon">+</span><div><h2>Novo atendimento</h2><p>Escolha o assunto e conte à equipe como podemos ajudar.</p></div></div>
    <label class="field"><span>Categoria</span><select class="select" name="category" required>${categories.map((category) => `<option value="${escapeHtml(category.id)}">${escapeHtml(category.name)}</option>`).join("")}</select></label>
    <label class="field"><span>Assunto</span><input class="input" name="subject" minlength="3" maxlength="180" required placeholder="Ex.: Preciso de ajuda com meu acesso"></label>
    <label class="field"><span>Detalhes</span><textarea class="textarea" name="description" minlength="20" maxlength="2000" required placeholder="Descreva o que aconteceu e inclua qualquer contexto que ajude a equipe."></textarea><small class="report-file-hint">Enter envia · Shift+Enter cria um parágrafo</small></label>
    <div class="field"><span class="report-field-label">Anexos opcionais</span><button type="button" class="report-file-picker" id="ticket-create-files-trigger" aria-describedby="ticket-create-files-help">
      <span class="report-file-picker-icon" aria-hidden="true">+</span><span class="report-file-picker-copy"><strong>Adicionar arquivos, imagens ou vídeos</strong><small>Arraste para esta área ou clique para procurar</small></span><span class="report-file-picker-action">Selecionar</span>
    </button><input id="ticket-create-files" type="file" accept="${TICKET_UPLOAD_ACCEPT}" multiple hidden><small id="ticket-create-files-help" class="report-file-hint">Até 5 arquivos · 25 MB por arquivo · 50 MB no total.</small><div id="ticket-create-file-list" class="report-file-list"></div></div>
    <p id="ticket-create-error" class="appeal-error" hidden></p>
    <button class="button primary report-submit-button" type="submit">Abrir atendimento</button>
    <p class="subtle-copy">O canal privado correspondente também será criado no Discord.</p>
  </form>`;
  const form = document.querySelector("#ticket-create-form");
  const getFiles = bindTicketFilePicker(form, "ticket-create-files-trigger", "ticket-create-files",
    "ticket-create-file-list", "ticket-create-error");
  const textarea = form.querySelector("textarea");
  textarea.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("[type=submit]");
    const error = document.querySelector("#ticket-create-error");
    button.disabled = true;
    error.hidden = true;
    try {
      const payload = new FormData(form);
      for (const file of getFiles()) payload.append("attachments", file);
      const result = await request("/api/tickets", {
        method: "POST",
        headers: { "x-csrf-token": session.csrf },
        body: payload,
      });
      selectedTicketId = Number(result.id);
      await loadTickets();
    } catch (requestError) {
      button.disabled = false;
      error.textContent = requestError.message;
      error.hidden = false;
    }
  });
}

function messageMarkup(message) {
  const author = message.author || "Membro";
  const attachments = (message.attachments || []).map((attachment) => {
    const name = escapeHtml(attachment.name || "Anexo");
    const url = escapeHtml(attachment.url || "");
    const safeUrl = (url.startsWith("/") && !url.startsWith("//")) || url.startsWith("https://");
    if (!safeUrl) return "";
    if ((attachment.contentType || "").startsWith("image/")) {
      return `<a class="report-attachment report-attachment-image" href="${url}" target="_blank" rel="noopener noreferrer"><img src="${url}" alt="${name}" loading="lazy"><span>${name}</span></a>`;
    }
    if ((attachment.contentType || "").startsWith("video/")) {
      return `<div class="report-attachment report-attachment-video"><video src="${url}" controls preload="metadata"></video><span>${name}</span></div>`;
    }
    return `<a class="report-evidence-link" href="${url}" target="_blank" rel="noopener noreferrer">${name}</a>`;
  }).join("");
  return `<div class="report-chat-row ${message.authorId === session.user.id ? "own" : ""}">
    <span class="report-chat-avatar ${message.authorId === session.user.id ? "reporter" : "staff"}">${escapeHtml(author.slice(0, 2).toUpperCase())}</span>
    <article class="report-message"><header><strong>${escapeHtml(author)}<span>${message.authorId === session.user.id ? "Você" : "Discord"}</span></strong><time>${dateLabel(message.createdAt)}</time></header>
      ${message.content ? `<p>${escapeHtml(message.content).replace(/\n/g, "<br>")}</p>` : ""}
      ${attachments ? `<div class="report-attachment-grid">${attachments}</div>` : ""}
    </article>
  </div>`;
}

async function showThread(id, response = null) {
  const data = response || await request(`/api/my/tickets/${id}`);
  const { ticket, messages } = data;
  newestMessageStamp = messages.length ? String(messages[messages.length - 1].createdAt) : "";
  lastRenderedStatus = `${ticket.status}:${ticket.conversation_status}`;
  const closed = ticket.status === "closed";
  const main = document.querySelector("#ticket-main");
  if (!main) return;
  const transcriptNotice = data.transcriptExpired
    ? "A cópia desta conversa expirou conforme a retenção configurada; o canal original pode continuar no Discord."
    : "";
  main.innerHTML = `<section class="card report-thread-card">
    <header class="report-thread-header"><div class="report-chat-contact"><span class="report-chat-avatar staff">NX</span><div><span class="eyebrow">NINEX · EQUIPE DE SUPORTE</span><h2>Atendimento #${ticket.id}</h2><p>${escapeHtml(ticket.subject)} · Criado ${dateLabel(ticket.created_at)}</p></div></div><span class="badge ${closed ? "" : "green"}">${statusName(ticket)}</span></header>
    <div id="ticket-conversation" class="report-conversation">${messages.map(messageMarkup).join("") || `<p class="subtle-copy">${transcriptNotice || "A conversa ainda não possui mensagens."}</p>`}</div>
    ${closed ? `<div class="report-closed-note">${ticket.rating ? `Obrigado por avaliar este atendimento: ${ticket.rating}/5.` : `<span>Como foi o atendimento?</span><div class="ticket-rating">${[1, 2, 3, 4, 5].map((rating) => `<button class="button small" data-rating="${rating}" type="button">${rating}</button>`).join("")}</div>`}<p>${escapeHtml(transcriptNotice || "Este atendimento foi encerrado. Abra um novo caso se precisar de mais ajuda.")}</p></div>` : `<form id="ticket-reply-form" class="report-reply-form"><textarea class="textarea" name="message" maxlength="2000" aria-label="Mensagem para a equipe" placeholder="Escreva sua mensagem..."></textarea><div class="report-reply-controls"><button type="button" class="report-attach-button" id="ticket-reply-files-trigger"><span aria-hidden="true">+</span> Anexar arquivos</button><input id="ticket-reply-files" type="file" accept="${TICKET_UPLOAD_ACCEPT}" multiple hidden><span class="subtle-copy">Arraste anexos · Enter envia · Shift+Enter quebra linha</span><button class="button primary" type="submit">Enviar</button></div><div id="ticket-reply-file-list" class="report-file-list"></div><p id="ticket-reply-error" class="appeal-error" hidden></p></form>`}
  </section>`;
  const conversation = document.querySelector("#ticket-conversation");
  conversation.scrollTop = conversation.scrollHeight;
  document.querySelectorAll("[data-rating]").forEach((button) => button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await request(`/api/my/tickets/${ticket.id}/rating`, {
        method: "POST",
        headers: { "x-csrf-token": session.csrf },
        body: JSON.stringify({ rating: Number(button.dataset.rating) }),
      });
      await loadTickets(ticket.id);
    } catch (error) {
      button.disabled = false;
      showError(error.message);
    }
  }));
  const form = document.querySelector("#ticket-reply-form");
  if (!form) return;
  const getFiles = bindTicketFilePicker(form, "ticket-reply-files-trigger", "ticket-reply-files",
    "ticket-reply-file-list", "ticket-reply-error");
  const textarea = form.querySelector("textarea");
  textarea.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = form.querySelector("[type=submit]");
    const error = document.querySelector("#ticket-reply-error");
    button.disabled = true;
    error.hidden = true;
    try {
      const payload = new FormData();
      payload.set("message", textarea.value);
      for (const file of getFiles()) payload.append("attachments", file);
      await request(`/api/my/tickets/${ticket.id}/messages`, {
        method: "POST",
        headers: { "x-csrf-token": session.csrf },
        body: payload,
      });
      await loadTickets(ticket.id);
    } catch (requestError) {
      button.disabled = false;
      error.textContent = requestError.message;
      error.hidden = false;
    }
  });
}

async function loadTickets(selected = selectedTicketId) {
  tickets = (await request("/api/my/tickets")).tickets;
  selectedTicketId = selected && tickets.some((ticket) => Number(ticket.id) === Number(selected))
    ? Number(selected) : null;
  renderShell();
}

async function load() {
  try {
    session = await request("/api/ticket/session");
  } catch (error) {
    if (error.status === 401) {
      root.innerHTML = `<article class="card content-card appeal-login"><h1>Central de suporte</h1><p>Entre com sua conta Discord e faça parte do servidor para abrir ou acompanhar um atendimento.</p><a class="button primary" href="/auth/discord?next=%2Fticket">Entrar com Discord</a></article>`;
      return;
    }
    root.innerHTML = `<article class="card content-card appeal-login"><h1>Central de suporte</h1><p>${escapeHtml(error.message)}</p></article>`;
    return;
  }
  categories = (await request("/api/ticket/categories")).categories;
  await loadTickets(null);
  window.setInterval(async () => {
    if (!selectedTicketId || document.visibilityState !== "visible") return;
    const composer = document.querySelector("#ticket-reply-form textarea");
    if (composer && composer.value.trim()) return;
    try {
      const data = await request(`/api/my/tickets/${selectedTicketId}`);
      const stamp = data.messages.length ? String(data.messages[data.messages.length - 1].createdAt) : "";
      if (stamp !== newestMessageStamp || `${data.ticket.status}:${data.ticket.conversation_status}` !== lastRenderedStatus) {
        const selected = selectedTicketId;
        await loadTickets(selected);
      }
    } catch (error) {
      if (error.status !== 401) console.error("Não foi possível atualizar o atendimento:", error);
    }
  }, 8000);
}

load().catch((error) => {
  root.innerHTML = `<article class="card content-card appeal-login"><h1>Central de suporte</h1><p>${escapeHtml(error.message)}</p></article>`;
});
