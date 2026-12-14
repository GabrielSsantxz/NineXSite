const root = document.querySelector("#report-app");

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

function showLogin(message) {
  root.innerHTML = `<article class="card content-card appeal-login"><h1>Enviar denúncia à equipe</h1><p>${escapeHtml(message)}</p><a class="button primary" href="/auth/discord?next=%2Freport">Entrar com Discord</a></article>`;
}

async function load() {
  let session;
  try {
    session = await request("/api/report/session");
  } catch (error) {
    if (error.status === 401) return showLogin("Entre com sua conta Discord para enviar uma denúncia privada à equipe.");
    root.innerHTML = `<article class="card content-card appeal-login"><h1>Enviar denúncia à equipe</h1><p>${escapeHtml(error.message)}</p></article>`;
    return;
  }
  root.innerHTML = `<header class="appeal-title"><div><span class="eyebrow">NINEX · SUPORTE</span><h1>Enviar denúncia</h1><p>Olá, ${escapeHtml(session.user.username)}. Descreva o ocorrido com clareza; somente a equipe autorizada poderá consultar o relato.</p></div><img src="${escapeHtml(session.user.avatar || "/ninex-logo.png")}" alt="" class="appeal-avatar"></header>
    <form id="report-form" class="card content-card appeal-submit">
      <label class="field"><span>ID do membro envolvido (opcional)</span><input class="input" name="targetId" inputmode="numeric" pattern="[0-9]{17,20}" maxlength="20" placeholder="ID Discord"></label>
      <label class="field"><span>O que aconteceu?</span><textarea class="textarea" name="description" minlength="20" maxlength="2000" required placeholder="Inclua contexto e informações relevantes. Não compartilhe senhas ou dados privados."></textarea></label>
      <label class="field"><span>Link de evidência (opcional)</span><input class="input" type="url" name="evidenceUrl" maxlength="500" placeholder="https://..."></label>
      <button class="button primary" type="submit">Enviar denúncia privada</button>
      <p class="subtle-copy">O envio não garante uma punição. A equipe analisará o relato conforme as regras do servidor.</p>
    </form>
    <footer class="appeal-footer"><a href="/">Voltar ao NineX</a><a href="/appeal">Contestar uma punição</a></footer>`;
  const form = document.querySelector("#report-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      const result = await request("/api/reports", {
        method: "POST",
        headers: { "x-csrf-token": session.csrf },
        body: JSON.stringify({
          targetId: String(data.get("targetId") || "").trim(),
          description: data.get("description"),
          evidenceUrl: String(data.get("evidenceUrl") || "").trim(),
        }),
      });
      root.innerHTML = `<article class="card content-card appeal-login"><span class="badge green">Recebida</span><h1>Denúncia #${result.id} enviada</h1><p>O relato foi encaminhado à equipe autorizada. Acompanhe atualizações por mensagem direta no Discord.</p><a class="button" href="/">Voltar ao NineX</a></article>`;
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
  root.innerHTML = `<article class="card content-card appeal-login"><h1>Enviar denúncia à equipe</h1><p>${escapeHtml(error.message)}</p></article>`;
});
