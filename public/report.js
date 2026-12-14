const root = document.querySelector("#report-app");
const MAX_FILES = 5;
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const MAX_TOTAL_SIZE = 50 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "image/avif", "image/gif", "image/jpeg", "image/png", "image/webp",
  "video/mp4", "video/quicktime", "video/webm",
]);
let session;
let reports = [];
let selectedReportId = null;
let selectedMember = null;
let selectedFiles = [];
let lastRenderedMessageId = 0;
let lastRenderedReportStatus = "";
let memberSearchTimer;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

async function request(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !(options.body instanceof FormData)) headers["Content-Type"] = "application/json";
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || "Não foi possível concluir a solicitação."), { status: response.status });
  return data;
}

function formatDate(value) {
  const date = new Date(`${String(value).replace(" ", "T")}Z`);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium", timeStyle: "short",
  }).format(date);
}

function formatBytes(bytes) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function statusLabel(status) {
  return ({
    waiting_staff: "Aguardando equipe",
    waiting_member: "Resposta da equipe",
    closed: "Encerrado",
  })[status] || "Em atendimento";
}

function setMainError(error) {
  const main = document.querySelector("#report-main");
  if (main) main.innerHTML = `<article class="card content-card appeal-login"><h2>Não foi possível abrir</h2><p>${escapeHtml(error.message)}</p></article>`;
}

function renderReportList() {
  const list = document.querySelector("#report-ticket-list");
  if (!list) return;
  list.innerHTML = reports.length ? reports.map((report) => `
    <button class="report-ticket-item ${Number(report.id) === Number(selectedReportId) ? "active" : ""}" type="button" data-report-open="${report.id}">
      <span class="report-ticket-top"><strong>Denúncia #${report.id}</strong><span class="badge ${report.conversation_status === "closed" ? "" : report.conversation_status === "waiting_staff" ? "amber" : "purple"}">${statusLabel(report.conversation_status)}</span></span>
      <span class="report-ticket-target">Sobre ${escapeHtml(report.target_tag || "membro")}</span>
      <span class="report-ticket-preview">${escapeHtml(report.last_message || "Sem mensagens")}</span>
      <time>${formatDate(report.updated_at)}</time>
    </button>`).join("") : `<p class="report-list-empty">Seus atendimentos aparecerão aqui após o primeiro envio.</p>`;
  list.querySelectorAll("[data-report-open]").forEach((button) => button.addEventListener("click", () => {
    selectedReportId = Number(button.dataset.reportOpen);
    selectedMember = null;
    selectedFiles = [];
    renderReportList();
    showThread(selectedReportId).catch(setMainError);
  }));
}

function renderShell() {
  root.innerHTML = `<header class="appeal-title report-title">
      <div><span class="eyebrow">NINEX · SUPORTE</span><h1>Central de denúncias</h1><p>Olá, ${escapeHtml(session.user.username === session.user.id ? "membro" : session.user.username)}. Abra um atendimento privado e acompanhe a conversa com a equipe.</p></div>
      ${session.user.avatar ? `<img src="${escapeHtml(session.user.avatar)}" alt="" class="appeal-avatar">` : ""}
    </header>
    <div class="report-layout">
      <aside class="report-sidebar">
        <article class="card report-list-card">
          <div class="report-list-heading"><div><h2>Seus atendimentos</h2><p>Histórico privado com a equipe.</p></div><button class="button small" id="new-report-ticket">Novo</button></div>
          <div id="report-ticket-list" class="report-ticket-list"></div>
        </article>
      </aside>
      <section id="report-main" class="report-main"></section>
    </div>
    <footer class="appeal-footer report-footer"><a href="/">Voltar ao NineX</a><span>Somente você e a equipe autorizada podem ver seus atendimentos.</span></footer>`;
  renderReportList();
  document.querySelector("#new-report-ticket").addEventListener("click", showNewReportForm);
  if (selectedReportId && reports.some((report) => Number(report.id) === Number(selectedReportId))) {
    showThread(selectedReportId).catch(setMainError);
  } else {
    selectedReportId = null;
    showNewReportForm();
  }
}

function showNewReportForm() {
  selectedReportId = null;
  selectedMember = null;
  selectedFiles = [];
  renderReportList();
  const main = document.querySelector("#report-main");
  main.innerHTML = `<form id="report-form" class="card content-card appeal-submit report-create-form">
    <div class="report-form-heading"><span class="report-form-icon">+</span><div><h2>Novo atendimento</h2><p>Descreva a situação e informe o membro relacionado.</p></div></div>
    <div class="field report-member-field"><label for="report-member-search">Membro denunciado</label>
      <div class="report-member-picker"><input class="input" id="report-member-search" type="search" autocomplete="off" placeholder="Pesquise por nome ou ID do Discord" required><input type="hidden" name="targetId" id="report-target-id"><div id="report-member-results" class="report-member-results" hidden></div></div>
      <div id="report-member-selected" class="report-member-selected" hidden></div>
    </div>
    <label class="field" for="report-description"><span>Descrição</span><textarea class="textarea" id="report-description" name="description" minlength="20" maxlength="2000" required placeholder="Conte o que aconteceu, quando ocorreu e qualquer contexto útil para a equipe."></textarea></label>
    <div class="field"><label for="report-files">Imagens ou vídeos</label><input class="input report-file-input" id="report-files" type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif,video/mp4,video/quicktime,video/webm" multiple><small>Até 5 arquivos · 25 MB por arquivo · 50 MB por mensagem.</small><div id="report-file-list" class="report-file-list"></div></div>
    <p id="report-form-error" class="appeal-error" hidden></p>
    <button class="button primary report-submit-button" type="submit">Criar atendimento</button>
    <p class="subtle-copy">O envio não garante uma punição. A equipe analisará o relato conforme as regras do servidor.</p>
  </form>`;
  const form = document.querySelector("#report-form");
  const search = document.querySelector("#report-member-search");
  search.addEventListener("input", () => {
    selectedMember = null;
    document.querySelector("#report-target-id").value = "";
    document.querySelector("#report-member-selected").hidden = true;
    clearTimeout(memberSearchTimer);
    const query = search.value.trim();
    const results = document.querySelector("#report-member-results");
    if (query.length < 2) {
      results.hidden = true;
      results.replaceChildren();
      return;
    }
    results.hidden = false;
    results.innerHTML = `<span class="report-member-loading">Buscando membros...</span>`;
    memberSearchTimer = setTimeout(async () => {
      try {
        const data = await request(`/api/report/members?q=${encodeURIComponent(query)}`);
        if (search.value.trim() !== query) return;
        results.innerHTML = data.members.length ? data.members.map((member) => `
          <button type="button" class="report-member-option" data-report-member="${escapeHtml(member.id)}">
            <img src="${escapeHtml(member.avatar)}" alt=""><span><strong>${escapeHtml(member.globalName || member.username)}</strong><small>${escapeHtml(member.tag || member.username)} · ${escapeHtml(member.id)}</small></span>
          </button>`).join("") : `<span class="report-member-loading">Nenhum membro encontrado.</span>`;
        results.querySelectorAll("[data-report-member]").forEach((button) => button.addEventListener("click", () => {
          selectedMember = data.members.find((member) => member.id === button.dataset.reportMember);
          if (!selectedMember) return;
          search.value = selectedMember.globalName || selectedMember.username;
          document.querySelector("#report-target-id").value = selectedMember.id;
          const chosen = document.querySelector("#report-member-selected");
          chosen.innerHTML = `<span>Selecionado: <strong>${escapeHtml(selectedMember.globalName || selectedMember.username)}</strong></span><button type="button" class="icon-button" id="report-member-clear" aria-label="Remover membro selecionado">×</button>`;
          chosen.hidden = false;
          results.hidden = true;
          document.querySelector("#report-member-clear").addEventListener("click", () => {
            selectedMember = null;
            search.value = "";
            document.querySelector("#report-target-id").value = "";
            chosen.hidden = true;
            search.focus();
          });
        }));
      } catch (error) {
        results.innerHTML = `<span class="report-member-loading">${escapeHtml(error.message)}</span>`;
      }
    }, 250);
  });

  const fileInput = document.querySelector("#report-files");
  fileInput.addEventListener("change", () => {
    const nextFiles = [...selectedFiles, ...Array.from(fileInput.files || [])];
    const total = nextFiles.reduce((sum, file) => sum + file.size, 0);
    const invalidType = nextFiles.find((file) => !ALLOWED_TYPES.has(file.type));
    const invalidSize = nextFiles.find((file) => file.size > MAX_FILE_SIZE);
    const notice = document.querySelector("#report-form-error");
    if (nextFiles.length > MAX_FILES || total > MAX_TOTAL_SIZE || invalidType || invalidSize) {
      notice.textContent = invalidType
        ? `O formato de "${invalidType.name}" não é aceito.`
        : invalidSize ? `Cada arquivo deve ter no máximo 25 MB: "${invalidSize.name}".`
          : "Selecione até 5 arquivos, totalizando no máximo 50 MB.";
      notice.hidden = false;
      fileInput.value = "";
      return;
    }
    notice.hidden = true;
    selectedFiles = nextFiles;
    fileInput.value = "";
    renderSelectedFiles();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const notice = document.querySelector("#report-form-error");
    if (!selectedMember) {
      notice.textContent = "Pesquise e selecione o membro relacionado à denúncia.";
      notice.hidden = false;
      return;
    }
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    notice.hidden = true;
    const payload = new FormData();
    payload.set("targetId", selectedMember.id);
    payload.set("description", String(new FormData(form).get("description") || ""));
    selectedFiles.forEach((file) => payload.append("attachments", file, file.name));
    try {
      const result = await request("/api/reports", {
        method: "POST",
        headers: { "x-csrf-token": session.csrf },
        body: payload,
      });
      selectedReportId = Number(result.id);
      selectedFiles = [];
      await loadReports(selectedReportId);
    } catch (error) {
      button.disabled = false;
      notice.textContent = error.message;
      notice.hidden = false;
    }
  });
}

function renderSelectedFiles() {
  const holder = document.querySelector("#report-file-list");
  if (!holder) return;
  holder.innerHTML = selectedFiles.map((file, index) => `<div class="report-file-row"><span class="report-file-type">${file.type.startsWith("video/") ? "VID" : "IMG"}</span><span class="report-file-name">${escapeHtml(file.name)}<small>${formatBytes(file.size)}</small></span><button type="button" class="icon-button" data-remove-file="${index}" aria-label="Remover arquivo">×</button></div>`).join("");
  holder.querySelectorAll("[data-remove-file]").forEach((button) => button.addEventListener("click", () => {
    selectedFiles.splice(Number(button.dataset.removeFile), 1);
    renderSelectedFiles();
  }));
}

function attachmentMarkup(reportId, attachments) {
  return attachments.map((attachment) => {
    const url = `/api/reports/${reportId}/attachments/${attachment.id}`;
    const name = escapeHtml(attachment.original_name);
    if (attachment.content_type.startsWith("image/")) {
      return `<a class="report-attachment report-attachment-image" href="${url}" target="_blank" rel="noopener noreferrer"><img src="${url}" alt="${name}" loading="lazy"><span>${name}</span></a>`;
    }
    return `<div class="report-attachment report-attachment-video"><video src="${url}" controls preload="metadata"></video><span>${name}</span></div>`;
  }).join("");
}

function messageMarkup(reportId, message, currentAuthorType) {
  const ownMessage = message.author_type === currentAuthorType;
  return `<article class="report-message ${ownMessage ? "own" : ""}">
    <header><strong>${escapeHtml(message.author_tag)}</strong><time>${formatDate(message.created_at)}</time></header>
    ${message.body ? `<p>${escapeHtml(message.body).replace(/\n/g, "<br>")}</p>` : ""}
    ${message.attachments.length ? `<div class="report-attachment-grid">${attachmentMarkup(reportId, message.attachments)}</div>` : ""}
  </article>`;
}

async function showThread(reportId, response = null) {
  const data = response || await request(`/api/my/reports/${reportId}`);
  selectedReportId = Number(reportId);
  const report = data.report;
  const newestId = data.messages.length ? data.messages[data.messages.length - 1].id : 0;
  lastRenderedMessageId = newestId;
  lastRenderedReportStatus = report.conversation_status;
  const main = document.querySelector("#report-main");
  if (!main) return;
  const closed = report.conversation_status === "closed";
  main.innerHTML = `<section class="card report-thread-card">
    <header class="report-thread-header"><div><span class="eyebrow">ATENDIMENTO #${report.id}</span><h2>Sobre ${escapeHtml(report.target_tag || "membro")}</h2><p>Criado em ${formatDate(report.created_at)}</p></div><span class="badge ${closed ? "" : report.conversation_status === "waiting_staff" ? "amber" : "purple"}">${statusLabel(report.conversation_status)}</span></header>
    ${report.evidence_url ? `<a class="report-evidence-link" href="${escapeHtml(report.evidence_url)}" target="_blank" rel="noopener noreferrer">Abrir evidência externa</a>` : ""}
    <div id="report-conversation" class="report-conversation">${data.messages.map((message) => messageMarkup(report.id, message, "reporter")).join("")}</div>
    ${closed ? `<div class="report-closed-note">Este atendimento foi encerrado pela equipe. Se precisar de ajuda novamente, abra um novo atendimento.</div>` : `<form id="report-reply-form" class="report-reply-form"><label class="field" for="report-reply">Sua mensagem</label><textarea class="textarea" id="report-reply" name="message" maxlength="4000" placeholder="Escreva uma resposta para a equipe..."></textarea><div class="report-reply-controls"><label class="button report-attach-button" for="report-reply-files">Anexar arquivos</label><input id="report-reply-files" type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif,video/mp4,video/quicktime,video/webm" multiple hidden><span class="subtle-copy">Até 5 arquivos · 50 MB no total</span><button class="button primary" type="submit">Enviar mensagem</button></div><div id="report-reply-file-list" class="report-file-list"></div><p id="report-reply-error" class="appeal-error" hidden></p></form>`}
  </section>`;
  const conversation = document.querySelector("#report-conversation");
  conversation.scrollTop = conversation.scrollHeight;
  const form = document.querySelector("#report-reply-form");
  if (!form) return;
  const input = document.querySelector("#report-reply-files");
  input.addEventListener("change", () => {
    const nextFiles = [...selectedFiles, ...Array.from(input.files || [])];
    const total = nextFiles.reduce((sum, file) => sum + file.size, 0);
    const invalid = nextFiles.find((file) => !ALLOWED_TYPES.has(file.type) || file.size > MAX_FILE_SIZE);
    const notice = document.querySelector("#report-reply-error");
    if (nextFiles.length > MAX_FILES || total > MAX_TOTAL_SIZE || invalid) {
      notice.textContent = invalid ? `Arquivo inválido ou acima de 25 MB: "${invalid.name}".` : "Selecione até 5 arquivos, totalizando no máximo 50 MB.";
      notice.hidden = false;
    } else {
      selectedFiles = nextFiles;
      notice.hidden = true;
    }
    input.value = "";
    renderReplyFiles();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = String(new FormData(form).get("message") || "").trim();
    const notice = document.querySelector("#report-reply-error");
    if (!message && !selectedFiles.length) {
      notice.textContent = "Escreva uma mensagem ou anexe pelo menos um arquivo.";
      notice.hidden = false;
      return;
    }
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    const payload = new FormData();
    payload.set("message", message);
    selectedFiles.forEach((file) => payload.append("attachments", file, file.name));
    try {
      await request(`/api/my/reports/${reportId}/messages`, {
        method: "POST",
        headers: { "x-csrf-token": session.csrf },
        body: payload,
      });
      selectedFiles = [];
      await loadReports(reportId);
    } catch (error) {
      button.disabled = false;
      notice.textContent = error.message;
      notice.hidden = false;
    }
  });
  renderReplyFiles();
}

function renderReplyFiles() {
  const holder = document.querySelector("#report-reply-file-list");
  if (!holder) return;
  holder.innerHTML = selectedFiles.map((file, index) => `<div class="report-file-row"><span class="report-file-type">${file.type.startsWith("video/") ? "VID" : "IMG"}</span><span class="report-file-name">${escapeHtml(file.name)}<small>${formatBytes(file.size)}</small></span><button type="button" class="icon-button" data-remove-reply-file="${index}" aria-label="Remover arquivo">×</button></div>`).join("");
  holder.querySelectorAll("[data-remove-reply-file]").forEach((button) => button.addEventListener("click", () => {
    selectedFiles.splice(Number(button.dataset.removeReplyFile), 1);
    renderReplyFiles();
  }));
}

async function loadReports(selectId = selectedReportId) {
  const data = await request("/api/my/reports");
  reports = data.reports;
  selectedReportId = selectId && reports.some((report) => Number(report.id) === Number(selectId))
    ? Number(selectId) : null;
  renderShell();
}

async function load() {
  try {
    session = await request("/api/report/session");
  } catch (error) {
    if (error.status === 401) {
      root.innerHTML = `<article class="card content-card appeal-login"><h1>Central de denúncias</h1><p>Entre com sua conta Discord para abrir e acompanhar um atendimento.</p><a class="button primary" href="/auth/discord?next=%2Freport">Entrar com Discord</a></article>`;
      return;
    }
    root.innerHTML = `<article class="card content-card appeal-login"><h1>Central de denúncias</h1><p>${escapeHtml(error.message)}</p></article>`;
    return;
  }
  await loadReports(null);
  window.setInterval(async () => {
    if (!selectedReportId || document.visibilityState !== "visible") return;
    const composer = document.querySelector("#report-reply");
    if (composer && (composer.value.trim() || selectedFiles.length)) return;
    try {
      const data = await request(`/api/my/reports/${selectedReportId}`);
      const newestId = data.messages.length ? data.messages[data.messages.length - 1].id : 0;
      if (newestId !== lastRenderedMessageId || data.report.conversation_status !== lastRenderedReportStatus) {
        const selected = selectedReportId;
        reports = (await request("/api/my/reports")).reports;
        renderReportList();
        await showThread(selected, data);
      }
    } catch (error) {
      if (error.status !== 401) console.error("Não foi possível atualizar a conversa:", error);
    }
  }, 7000);
}

load().catch((error) => {
  root.innerHTML = `<article class="card content-card appeal-login"><h1>Central de denúncias</h1><p>${escapeHtml(error.message)}</p></article>`;
});
