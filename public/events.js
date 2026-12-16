const eventsList = document.querySelector("#events-list");
const eventCount = document.querySelector("#event-count");
const eventNotice = document.querySelector("#events-notice");
const loginLink = document.querySelector("#login-link");
let csrfToken = "";
let user = null;

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function formatEventDate(value) {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

async function loadSession() {
  const response = await fetch("/api/ticket/session", { credentials: "same-origin" });
  if (response.ok) {
    const data = await response.json();
    csrfToken = data.csrf;
    user = data.user;
    loginLink.textContent = `Discord · ${user.username}`;
    loginLink.href = `https://discord.com/users/${encodeURIComponent(user.id)}`;
    loginLink.target = "_blank";
    loginLink.rel = "noopener noreferrer";
    loginLink.setAttribute("aria-label", `Ver perfil Discord de ${user.username}`);
    return;
  }
  if (response.status === 401) return;
  const data = await response.json().catch(() => ({}));
  if (response.status === 403) {
    eventNotice.textContent = "Sua conta não pertence ao servidor configurado para confirmar presença.";
    return;
  }
  if (response.status === 503) {
    eventNotice.textContent = data.error || "A verificação do servidor está temporariamente indisponível.";
    return;
  }
  throw new Error(data.error || "Não foi possível verificar sua sessão.");
}

function eventMarkup(item) {
  const full = item.capacity !== null && Number(item.attendee_count) >= item.capacity;
  const button = user
    ? `<button class="rsvp-button ${item.attending ? "attending" : ""}" type="button" data-rsvp="${item.id}" ${full && !item.attending ? "disabled" : ""}>${item.attending ? "Cancelar presença" : full ? "Vagas preenchidas" : "Confirmar presença"}</button>`
    : `<a class="rsvp-button" href="/auth/discord?next=%2Fevents">Entrar para confirmar</a>`;
  const capacityText = item.capacity === null
    ? `${Number(item.attendee_count)} confirmados`
    : `${Number(item.attendee_count)} de ${item.capacity} vagas`;
  return `<article class="event-card">
    <div class="event-topline"><span class="event-date"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>${escapeHtml(formatEventDate(item.starts_at))}</span><span class="event-capacity">${full ? "Lotado" : "Inscrições abertas"}</span></div>
    <h3>${escapeHtml(item.title)}</h3>
    <p class="event-description">${escapeHtml(item.description || "Um novo encontro da comunidade NineX.")}</p>
    ${item.location ? `<div class="event-location"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>${escapeHtml(item.location)}</div>` : ""}
    <div class="event-bottom"><span class="event-attendees">${capacityText}</span>${button}</div>
  </article>`;
}

async function loadEvents() {
  const response = await fetch("/api/community/events", { credentials: "same-origin" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Não foi possível carregar a agenda.");
  eventCount.textContent = `${data.events.length} ${data.events.length === 1 ? "evento agendado" : "eventos agendados"}`;
  eventsList.innerHTML = data.events.length
    ? data.events.map(eventMarkup).join("")
    : '<div class="events-empty">Ainda não há eventos agendados. Volte em breve.</div>';
}

eventsList.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-rsvp]");
  if (!button || !user) return;
  button.disabled = true;
  eventNotice.textContent = "";
  try {
    const response = await fetch(`/api/community/events/${encodeURIComponent(button.dataset.rsvp)}/rsvp`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: "{}",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Não foi possível atualizar sua inscrição.");
    eventNotice.textContent = data.attending ? "Presença confirmada." : "Sua inscrição foi cancelada.";
    await loadEvents();
  } catch (error) {
    eventNotice.textContent = error.message;
    button.disabled = false;
  }
});

async function initialize() {
  try {
    await loadSession();
    await loadEvents();
    window.setInterval(() => {
      loadEvents().catch((error) => { eventNotice.textContent = error.message; });
    }, 60_000);
  } catch (error) {
    eventCount.textContent = "Agenda indisponível";
    eventsList.innerHTML = `<div class="events-error">${escapeHtml(error.message)}</div>`;
  }
}

initialize();
