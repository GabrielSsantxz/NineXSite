const root = document.querySelector("#ticket-app");
let session;
let categories = [];
let tickets = [];
let selectedTicketId = null;
let newestMessageStamp = "";
let lastRenderedStatus = "";
let lastRenderedMode = "";
let ticketRefreshInFlight = false;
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
  const getFiles = () => selectedFiles;
  getFiles.clear = () => {
    selectedFiles = [];
    error.hidden = true;
    render();
  };
  return getFiles;
}

function statusName(ticket) {
  if (ticket.status === "closed") return "Encerrado";
  if (ticket.conversation_status === "resolved") return "Aguardando avaliação";
  return ticket.conversation_status === "waiting_member" ? "Aguardando você" : "Aguardando equipe";
}

function ticketMode(ticket) {
  if (ticket.status === "closed") return "closed";
  return ticket.conversation_status === "resolved" ? "closing" : "open";
}

function renderTicketList() {
  const list = document.querySelector("#ticket-list");
  if (!list) return;
  list.innerHTML = tickets.length ? tickets.map((ticket) => {
    const category = categories.find((item) => item.id === ticket.category)?.name || ticket.category;
    const pendingClose = ticketMode(ticket) === "closing";
    return `<button class="report-ticket-item ${Number(ticket.id) === Number(selectedTicketId) ? "active" : ""}" type="button" data-ticket-open="${ticket.id}">
      <span class="report-ticket-top"><strong>Atendimento #${ticket.id}</strong><span class="badge ${ticket.status === "closed" ? "" : pendingClose ? "amber" : "green"}">${statusName(ticket)}</span></span>
      <span class="report-ticket-target">${escapeHtml(ticket.subject)} · ${escapeHtml(category)}</span>
      <span class="report-ticket-preview">${ticket.priority === "urgent" ? "Urgente · " : ticket.priority === "high" ? "Prioridade alta · " : ""}${dateLabel(ticket.updated_at)}</span>
    </button>`;
  }).join("") : `<p class="report-list-empty">Seus atendimentos aparecerão aqui após o primeiro envio.</p>`;
  list.querySelectorAll("[data-ticket-open]").forEach((button) => button.addEventListener("click", () => {
    selectedTicketId = Number(button.dataset.ticketOpen);
    renderTicketList();
    showThread(selectedTicketId).catch(showError);
  }));
}

function renderShell() {
  root.innerHTML = `<header class="appeal-title report-title">
      <div><span class="eyebrow">NINEX · SUPORTE</span><h1>Central de suporte</h1><p>Olá, ${escapeHtml(session.user.username)}. Abra um atendimento privado e acompanhe as respostas da equipe pelo site.</p></div>
      ${session.user.avatar ? `<img src="${escapeHtml(session.user.avatar)}" alt="" class="appeal-avatar">` : ""}
    </header>
    <div class="report-layout">
      <aside class="report-sidebar"><article class="card report-list-card">
        <div class="report-list-heading">        <div><h2>Seus atendimentos</h2><p>Atendimentos privados com a equipe.</p></div><button class="button small" id="new-ticket">Novo</button></div>
        <div id="ticket-list" class="report-ticket-list"></div>
      </article></aside>
      <section id="ticket-main" class="report-main"></section>
    </div>
    <footer class="appeal-footer report-footer"><a href="/">Voltar ao NineX</a><span>Somente você e a equipe autorizada podem ver seus atendimentos.</span></footer>`;
  renderTicketList();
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
  lastRenderedMode = "";
  renderTicketList();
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
    <p class="subtle-copy">A equipe responderá por aqui quando seu atendimento for atualizado.</p>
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
  return `<div class="report-chat-row ${message.authorId === session.user.id ? "own" : ""}" data-ticket-message-id="${escapeHtml(message.id)}">
    <span class="report-chat-avatar ${message.authorId === session.user.id ? "reporter" : "staff"}">${escapeHtml(author.slice(0, 2).toUpperCase())}</span>
    <article class="report-message"><header><strong>${escapeHtml(author)}<span>${message.authorType === "staff" ? "Equipe" : message.authorId === session.user.id ? "Você" : "Membro"}</span></strong><time>${dateLabel(message.createdAt)}</time></header>
      ${message.content ? `<p>${escapeHtml(message.content).replace(/\n/g, "<br>")}</p>` : ""}
      ${attachments ? `<div class="report-attachment-grid">${attachments}</div>` : ""}
    </article>
  </div>`;
}

function closedTicketNote(ticket) {
  return ticket.rating
    ? `Obrigado por avaliar este atendimento: ${ticket.rating}/5.`
    : `Este atendimento foi encerrado. Sua avaliação continua disponível enquanto o ticket estiver no histórico. <button class="button small" id="ticket-rating-open" type="button">Avaliar atendimento</button>`;
}

function ticketRatingModalMarkup(ticket) {
  return `<div class="modal-backdrop ticket-rating-backdrop" id="ticket-rating-modal" role="dialog" aria-modal="true" aria-labelledby="ticket-rating-title">
    <section class="modal ticket-rating-modal">
      <div class="modal-head"><div><h2 id="ticket-rating-title">Como foi o atendimento?</h2><p>Avalie sua experiência com a equipe no ticket #${ticket.id}.</p></div><button class="icon-button" id="ticket-rating-dismiss" type="button" aria-label="Fechar avaliação">×</button></div>
      <form id="ticket-rating-form">
        <div class="ticket-rating-options" role="radiogroup" aria-label="Nota de 1 a 5">
          ${[1, 2, 3, 4, 5].map((rating) => `<button class="ticket-rating-star" type="button" data-rating-value="${rating}" aria-label="${rating} de 5 estrelas" aria-pressed="false">★</button>`).join("")}
        </div>
        <label class="field"><span>Comentário opcional</span><textarea class="textarea" name="comment" maxlength="1000" placeholder="Conte como foi sua experiência."></textarea></label>
        <p id="ticket-rating-error" class="appeal-error" hidden></p>
        <div class="modal-foot"><button class="button" id="ticket-rating-later" type="button">Avaliar depois</button><button class="button primary" type="submit" disabled>Enviar avaliação</button></div>
      </form>
    </section>
  </div>`;
}

function bindTicketRating(ticket) {
  const modal = document.querySelector("#ticket-rating-modal");
  if (!modal) return;
  const hide = () => { modal.hidden = true; };
  const show = () => { modal.hidden = false; };
  document.querySelector("#ticket-rating-open")?.addEventListener("click", show);
  document.querySelector("#ticket-rating-dismiss")?.addEventListener("click", hide);
  document.querySelector("#ticket-rating-later")?.addEventListener("click", hide);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) hide();
  });

  let selectedRating = 0;
  const form = document.querySelector("#ticket-rating-form");
  const submit = form.querySelector("[type=submit]");
  const error = document.querySelector("#ticket-rating-error");
  modal.querySelectorAll("[data-rating-value]").forEach((button) => button.addEventListener("click", () => {
    selectedRating = Number(button.dataset.ratingValue);
    modal.querySelectorAll("[data-rating-value]").forEach((star) => {
      const active = Number(star.dataset.ratingValue) <= selectedRating;
      star.setAttribute("aria-pressed", String(Number(star.dataset.ratingValue) === selectedRating));
      star.classList.toggle("selected", active);
    });
    submit.disabled = false;
    error.hidden = true;
  }));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!selectedRating) return;
    submit.disabled = true;
    error.hidden = true;
    try {
      const result = await request(`/api/my/tickets/${ticket.id}/rating`, {
        method: "POST",
        headers: { "x-csrf-token": session.csrf },
        body: JSON.stringify({ rating: selectedRating, comment: form.elements.comment.value }),
      });
      ticket.rating = result.rating;
      document.querySelector("#ticket-closed-note").innerHTML = closedTicketNote(ticket);
      modal.remove();
      lastRenderedStatus = `${ticket.status}:${ticket.conversation_status}:${ticket.rating_deadline || ""}:${ticket.rating || ""}`;
    } catch (requestError) {
      submit.disabled = false;
      error.textContent = requestError.message;
      error.hidden = false;
    }
  });
}

async function showThread(id, response = null) {
  const data = response || await request(`/api/my/tickets/${id}`);
  if (Number(id) !== Number(selectedTicketId)) return;
  const { ticket, messages } = data;
  newestMessageStamp = messages.length ? String(messages[messages.length - 1].createdAt) : "";
  lastRenderedStatus = `${ticket.status}:${ticket.conversation_status}:${ticket.rating_deadline || ""}:${ticket.rating || ""}`;
  lastRenderedMode = ticketMode(ticket);
  const closed = ticket.status === "closed";
  const closing = !closed && ticket.conversation_status === "resolved";
  const badgeClass = closed ? "" : closing ? "amber" : "green";
  const main = document.querySelector("#ticket-main");
  if (!main) return;
  const transcriptNotice = data.transcriptExpired
    ? "A cópia desta conversa expirou conforme a retenção configurada."
    : "";
  main.innerHTML = `<section class="card report-thread-card">
    <header class="report-thread-header"><div class="report-chat-contact"><span class="report-chat-avatar staff">NX</span><div><span class="eyebrow">NINEX · EQUIPE DE SUPORTE</span><h2>Atendimento #${ticket.id}</h2><p>${escapeHtml(ticket.subject)} · Criado ${dateLabel(ticket.created_at)}</p></div></div><span id="ticket-status" class="badge ${badgeClass}">${statusName(ticket)}</span></header>
    <div id="ticket-conversation" class="report-conversation">${messages.map(messageMarkup).join("") || `<p class="subtle-copy">${transcriptNotice || "A conversa ainda não possui mensagens."}</p>`}</div>
    ${closed
      ? `<div class="report-closed-note" id="ticket-closed-note">${closedTicketNote(ticket)}<p>${escapeHtml(transcriptNotice || "Este atendimento foi encerrado. Abra um novo caso se precisar de mais ajuda.")}</p></div>`
      : closing
        ? `<div class="report-closed-note"><span>Atendimento encerrando</span><p>As respostas estão desativadas enquanto a equipe finaliza o atendimento.</p></div>`
        : `<form id="ticket-reply-form" class="report-reply-form"><textarea class="textarea" name="message" maxlength="2000" aria-label="Mensagem para a equipe" placeholder="Escreva sua mensagem..."></textarea><div class="report-reply-controls"><button type="button" class="report-attach-button" id="ticket-reply-files-trigger"><span aria-hidden="true">+</span> Anexar arquivos</button><input id="ticket-reply-files" type="file" accept="${TICKET_UPLOAD_ACCEPT}" multiple hidden><span class="subtle-copy">Arraste anexos · Enter envia · Shift+Enter quebra linha</span><button class="button primary" type="submit">Enviar</button></div><div id="ticket-reply-file-list" class="report-file-list"></div><p id="ticket-reply-error" class="appeal-error" hidden></p></form>`}
  </section>${closed && !ticket.rating ? ticketRatingModalMarkup(ticket) : ""}`;
  const conversation = document.querySelector("#ticket-conversation");
  conversation.scrollTop = conversation.scrollHeight;
  bindTicketRating(ticket);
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
    } catch (requestError) {
      button.disabled = false;
      error.textContent = requestError.message;
      error.hidden = false;
      return;
    }
    textarea.value = "";
    getFiles.clear();
    try {
      await refreshSelectedTicket();
    } catch (refreshError) {
      console.error("Mensagem enviada, mas não foi possível atualizar a conversa:", refreshError);
      error.textContent = "Mensagem enviada, mas a conversa não atualizou. Ela será atualizada automaticamente.";
      error.hidden = false;
    }
    button.disabled = false;
  });
}

async function refreshSelectedTicket(data = null) {
  if (!selectedTicketId) return;
  const ticketId = Number(selectedTicketId);
  const [detail, listing] = await Promise.all([
    data ? Promise.resolve(data) : request(`/api/my/tickets/${ticketId}`),
    request("/api/my/tickets"),
  ]);
  if (Number(selectedTicketId) !== ticketId || Number(detail.ticket.id) !== ticketId) return;
  tickets = listing.tickets;
  if (!tickets.some((ticket) => Number(ticket.id) === ticketId)) {
    selectedTicketId = null;
    renderTicketList();
    showNewTicketForm();
    return;
  }
  renderTicketList();
  if (ticketMode(detail.ticket) !== lastRenderedMode) {
    await showThread(selectedTicketId, detail);
    return;
  }
  const conversation = document.querySelector("#ticket-conversation");
  if (!conversation) {
    await showThread(selectedTicketId, detail);
    return;
  }
  const wasAtBottom = conversation.scrollHeight - conversation.scrollTop - conversation.clientHeight < 80;
  const incomingIds = new Set(detail.messages.map((message) => String(message.id)));
  const currentRows = [...conversation.querySelectorAll("[data-ticket-message-id]")];
  for (const row of currentRows) {
    if (!incomingIds.has(row.dataset.ticketMessageId)) row.remove();
  }
  if (!detail.messages.length) {
    conversation.innerHTML = `<p class="subtle-copy">${detail.transcriptExpired
      ? "A cópia desta conversa expirou conforme a retenção configurada."
      : "A conversa ainda não possui mensagens."}</p>`;
  } else {
    conversation.querySelector(".subtle-copy")?.remove();
    const existingIds = new Set(
      [...conversation.querySelectorAll("[data-ticket-message-id]")].map((row) => row.dataset.ticketMessageId),
    );
    let appendedMessage = false;
    for (const message of detail.messages) {
      if (existingIds.has(String(message.id))) continue;
      conversation.insertAdjacentHTML("beforeend", messageMarkup(message));
      existingIds.add(String(message.id));
      appendedMessage = true;
    }
    if (wasAtBottom && appendedMessage) conversation.scrollTop = conversation.scrollHeight;
  }
  newestMessageStamp = detail.messages.length
    ? String(detail.messages[detail.messages.length - 1].createdAt) : "";
  lastRenderedStatus = `${detail.ticket.status}:${detail.ticket.conversation_status}:${detail.ticket.rating_deadline || ""}:${detail.ticket.rating || ""}`;
  const badge = document.querySelector("#ticket-status");
  if (badge) {
    badge.textContent = statusName(detail.ticket);
    badge.className = `badge ${detail.ticket.status === "closed" ? "" : detail.ticket.conversation_status === "resolved" ? "amber" : "green"}`;
  }
  const closedNote = document.querySelector("#ticket-closed-note");
  if (closedNote && detail.ticket.status === "closed") {
    closedNote.innerHTML = `${closedTicketNote(detail.ticket)}<p>${escapeHtml(detail.transcriptExpired
      ? "A cópia desta conversa expirou conforme a retenção configurada."
      : "Este atendimento foi encerrado. Abra um novo caso se precisar de mais ajuda.")}</p>`;
    if (detail.ticket.rating) document.querySelector("#ticket-rating-modal")?.remove();
  }
}

async function loadTickets(selected = selectedTicketId) {
  tickets = (await request("/api/my/tickets")).tickets;
  selectedTicketId = selected && tickets.some((ticket) => Number(ticket.id) === Number(selected))
    ? Number(selected) : null;
  if (!document.querySelector("#ticket-list")) {
    renderShell();
    return;
  }
  renderTicketList();
  if (selectedTicketId) await showThread(selectedTicketId);
  else showNewTicketForm();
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
    if (ticketRefreshInFlight) return;
    ticketRefreshInFlight = true;
    try {
      const data = await request(`/api/my/tickets/${selectedTicketId}`);
      const stamp = data.messages.length ? String(data.messages[data.messages.length - 1].createdAt) : "";
      if (stamp !== newestMessageStamp
        || `${data.ticket.status}:${data.ticket.conversation_status}:${data.ticket.rating_deadline || ""}:${data.ticket.rating || ""}` !== lastRenderedStatus) {
        await refreshSelectedTicket(data);
      }
    } catch (error) {
      if (error.status !== 401) console.error("Não foi possível atualizar o atendimento:", error);
    } finally {
      ticketRefreshInFlight = false;
    }
  }, 8000);
}

load().catch((error) => {
  root.innerHTML = `<article class="card content-card appeal-login"><h1>Central de suporte</h1><p>${escapeHtml(error.message)}</p></article>`;
});
