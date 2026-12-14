const root = document.querySelector("#appeal-app");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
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
      <button class="button primary" type="submit">Enviar apelação</button>
      <p class="subtle-copy">É permitido enviar uma apelação por caso. A equipe analisará sua solicitação e registrará a decisão.</p>
    </form>` : ""}
    <section class="appeal-case-list"><h2>Suas punições</h2>${cases.length ? cases.map((item) => `<article class="card content-card appeal-case-card">
      <div class="appeal-case-heading"><div><span class="badge purple">Caso #${item.id}</span><strong>${escapeHtml(item.action)}</strong></div><time>${formatDate(item.created_at)}</time></div>
      <p>${escapeHtml(item.reason)}</p>${item.evidence_url ? `<a href="${escapeHtml(item.evidence_url)}" target="_blank" rel="noopener noreferrer">Ver evidência</a>` : ""}
      ${item.appeal_status ? `<div class="appeal-status"><span class="badge ${item.appeal_status === "accepted" ? "green" : item.appeal_status === "rejected" ? "red" : "amber"}">${item.appeal_status === "accepted" ? "Apelação aceita" : item.appeal_status === "rejected" ? "Apelação recusada" : "Em análise"}</span>${item.decision ? `<p>${escapeHtml(item.decision)}</p>` : ""}</div>` : '<span class="badge">Ainda sem apelação</span>'}
    </article>`).join("") : '<article class="card content-card appeal-empty"><span class="appeal-empty-mark">—</span><div><strong>Nenhuma punição disponível</strong><p>Não encontramos casos elegíveis para contestação vinculados à sua conta.</p></div></article>'}</section>
    <footer class="appeal-footer"><a href="/">Voltar ao NineX</a><span>As apelações são revisadas pela equipe do servidor.</span></footer>`;
  const form = document.querySelector("#appeal-form");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      await request("/api/appeal/cases", {
        method: "POST",
        headers: { "x-csrf-token": session.csrf },
        body: JSON.stringify({ actionId: Number(data.get("actionId")), statement: data.get("statement") }),
      });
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
