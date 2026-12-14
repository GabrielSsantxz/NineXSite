const root = document.querySelector("#appeal-app");
const uploadLimits = { files: 5, fileSize: 25 * 1024 * 1024, totalSize: 50 * 1024 * 1024 };
const uploadTypes = new Set([
  "image/avif", "image/gif", "image/jpeg", "image/png", "image/webp",
  "video/mp4", "video/quicktime", "video/webm",
]);
let selectedFiles = [];
let previewUrls = [];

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

function pageError(message) {
  root.innerHTML = `<article class="card content-card appeal-login"><h1>Apelações de moderação</h1><p>${escapeHtml(message)}</p><a class="button primary" href="/auth/discord?next=%2Fappeal">Entrar com Discord</a></article>`;
}

function formatDate(value) {
  const date = new Date(`${String(value).replace(" ", "T")}Z`);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium", timeStyle: "short",
  }).format(date);
}

function formatFileSize(size) {
  return size >= 1024 * 1024 ? `${(size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
}

function renderSelectedFiles() {
  const holder = document.querySelector("#appeal-file-list");
  if (!holder) return;
  holder.innerHTML = selectedFiles.map((file, index) => {
    const preview = previewUrls[index];
    return `<article class="appeal-upload-file">${file.type.startsWith("image/")
      ? `<img src="${preview}" alt="" loading="lazy">`
      : file.type.startsWith("video/")
        ? `<video src="${preview}" muted preload="metadata"></video>`
        : '<span class="appeal-upload-file-mark">VID</span>'}
      <span class="appeal-upload-file-name">${escapeHtml(file.name)}<small>${formatFileSize(file.size)}</small></span>
      <button class="icon-button" type="button" data-remove-appeal-file="${index}" aria-label="Remover ${escapeHtml(file.name)}">×</button>
    </article>`;
  }).join("");
  holder.querySelectorAll("[data-remove-appeal-file]").forEach((button) => button.addEventListener("click", () => {
    const index = Number(button.dataset.removeAppealFile);
    URL.revokeObjectURL(previewUrls[index]);
    selectedFiles.splice(index, 1);
    previewUrls.splice(index, 1);
    renderSelectedFiles();
  }));
}

function addSelectedFiles(files) {
  const additions = Array.from(files);
  const nextFiles = [...selectedFiles, ...additions];
  const invalidType = nextFiles.find((file) => !uploadTypes.has(file.type));
  const invalidSize = nextFiles.find((file) => file.size > uploadLimits.fileSize);
  const totalSize = nextFiles.reduce((total, file) => total + file.size, 0);
  if (nextFiles.length > uploadLimits.files || totalSize > uploadLimits.totalSize || invalidType || invalidSize) {
    const message = invalidType ? `Formato não aceito: ${invalidType.name}`
      : invalidSize ? `Cada arquivo pode ter até 25 MB: ${invalidSize.name}`
        : "Anexe até 5 arquivos e 50 MB no total.";
    const notice = document.querySelector("#appeal-file-notice");
    if (notice) notice.textContent = message;
    return false;
  }
  const notice = document.querySelector("#appeal-file-notice");
  if (notice) notice.textContent = "";
  selectedFiles = nextFiles;
  previewUrls.push(...additions.map((file) => URL.createObjectURL(file)));
  renderSelectedFiles();
  return true;
}

function clearSelectedFiles() {
  previewUrls.forEach((url) => URL.revokeObjectURL(url));
  selectedFiles = [];
  previewUrls = [];
}

async function load() {
  let session;
  try {
    session = await request("/api/appeal/session");
  } catch (error) {
    if (error.status === 401) return pageError("Entre com sua conta Discord para consultar as punições vinculadas a você.");
    root.innerHTML = `<article class="card content-card appeal-login"><h1>Apelações de moderação</h1><p>${escapeHtml(error.message)}</p></article>`;
    return;
  }
  const { cases } = await request("/api/appeal/cases");
  const available = cases.filter((item) => !item.appeal_status);
  const greeting = session.user.username === session.user.id ? "Olá." : `Olá, ${escapeHtml(session.user.username)}.`;
  root.innerHTML = `<header class="appeal-title"><div><span class="eyebrow">NINEX · REVISÃO</span><h1>Apelações de moderação</h1><p>${greeting} Consulte suas punições e envie uma contestação para análise da equipe.</p></div>${session.user.avatar ? `<img src="${escapeHtml(session.user.avatar)}" alt="" class="appeal-avatar">` : ""}</header>
    ${available.length ? `<form id="appeal-form" class="card content-card appeal-submit">
      <h2>Contestar uma punição</h2>
      <label class="field"><span>Escolha o caso</span><select class="select" name="actionId" required>${available.map((item) => `<option value="${item.id}">Caso #${item.id} · ${escapeHtml(item.action)} · ${formatDate(item.created_at)}</option>`).join("")}</select></label>
      <label class="field"><span>Explique o que aconteceu</span><textarea class="textarea" name="statement" minlength="20" maxlength="2000" required placeholder="Inclua contexto relevante para a revisão, sem compartilhar senhas ou informações privadas."></textarea></label>
      <div class="appeal-upload-controls"><button class="appeal-attach-button" type="button" id="appeal-file-picker"><span aria-hidden="true">+</span> Anexar evidências</button><input id="appeal-files" type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif,video/mp4,video/quicktime,video/webm" multiple hidden><span>Até 5 arquivos · 25 MB por arquivo · 50 MB no total</span></div>
      <div id="appeal-file-list" class="appeal-upload-list"></div><p id="appeal-file-notice" class="appeal-error" aria-live="polite"></p>
      <button class="button primary" type="submit">Enviar apelação</button>
      <p class="subtle-copy">É permitido enviar uma apelação por caso. A equipe analisará sua solicitação e registrará a decisão.</p>
    </form>` : ""}
    <section class="appeal-case-list"><h2>Suas punições</h2>${cases.length ? cases.map((item) => `<article class="card content-card appeal-case-card">
      <div class="appeal-case-heading"><div><span class="badge purple">Caso #${item.id}</span><strong>${escapeHtml(item.action)}</strong></div><time>${formatDate(item.created_at)}</time></div>
      <p>${escapeHtml(item.reason)}</p>${item.evidence_url ? `<a href="${escapeHtml(item.evidence_url)}" target="_blank" rel="noopener noreferrer">Ver evidência</a>` : ""}
      ${item.appeal_status ? `<div class="appeal-status"><span class="badge ${item.appeal_status === "accepted" ? "green" : item.appeal_status === "rejected" ? "red" : "amber"}">${item.appeal_status === "accepted" ? "Apelação aceita" : item.appeal_status === "rejected" ? "Apelação recusada" : "Em análise"}</span>${item.decision ? `<p>${escapeHtml(item.decision)}</p>` : ""}${item.appeal_status === "accepted" ? `<p>${item.reversal_status === "completed" ? "A punição foi revertida." : item.reversal_status === "processing" ? "A reversão da punição está em andamento." : item.action === "kick" ? "A expulsão não é reversível; será necessário retornar por convite." : "A equipe ainda pode precisar concluir a reversão da punição no servidor."}</p>` : ""}</div>` : '<span class="badge">Ainda sem apelação</span>'}
      ${item.attachments?.length ? `<div class="appeal-evidence-grid">${item.attachments.map((file) => {
        const url = `/api/appeal/cases/${item.appeal_id}/attachments/${file.id}`;
        const name = escapeHtml(file.original_name);
        return file.content_type.startsWith("image/")
          ? `<a class="appeal-evidence-item" href="${url}" target="_blank" rel="noopener noreferrer"><img src="${url}" alt="${name}" loading="lazy"><span>${name}</span></a>`
          : `<div class="appeal-evidence-item"><video src="${url}" controls preload="metadata"></video><span>${name}</span></div>`;
      }).join("")}</div>` : ""}
    </article>`).join("") : '<article class="card content-card appeal-empty"><span class="appeal-empty-mark">—</span><div><strong>Nenhuma punição disponível</strong><p>Não encontramos casos elegíveis para contestação vinculados à sua conta.</p></div></article>'}</section>
    <footer class="appeal-footer"><a href="/">Voltar ao NineX</a><span>As apelações são revisadas pela equipe do servidor.</span></footer>`;
  const form = document.querySelector("#appeal-form");
  const picker = document.querySelector("#appeal-file-picker");
  const input = document.querySelector("#appeal-files");
  picker?.addEventListener("click", () => input.click());
  input?.addEventListener("change", () => {
    addSelectedFiles(input.files || []);
    input.value = "";
  });
  if (form) renderSelectedFiles();
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      const payload = new FormData();
      payload.set("actionId", String(data.get("actionId")));
      payload.set("statement", String(data.get("statement") || ""));
      selectedFiles.forEach((file) => payload.append("attachments", file, file.name));
      await request("/api/appeal/cases", {
        method: "POST",
        headers: { "x-csrf-token": session.csrf },
        body: payload,
      });
      clearSelectedFiles();
      await load();
    } catch (error) {
      button.disabled = false;
      const notice = document.createElement("p");
      notice.className = "appeal-error";
      notice.textContent = error.message;
      form.append(notice);
    }
  });
}

load().catch((error) => {
  root.innerHTML = `<article class="card content-card appeal-login"><h1>Apelações de moderação</h1><p>${escapeHtml(error.message)}</p></article>`;
});
