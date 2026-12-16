const app = document.querySelector("#app");
document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    const search = document.querySelector("#global-search");
    if (!search) return;
    event.preventDefault();
    search.focus();
    search.select();
  }
});
document.addEventListener("click", (event) => {
  if (event.target.closest(".search-global")) return;
  const search = document.querySelector("#global-search-results");
  if (search) {
    search.hidden = true;
    document.querySelector("#global-search")?.setAttribute("aria-expanded", "false");
  }
});
const STATS_REFRESH_INTERVAL = 30_000;
const REPORT_UPLOAD_LIMITS = { files: 5, fileSize: 25 * 1024 * 1024, totalSize: 50 * 1024 * 1024 };
const REPORT_UPLOAD_TYPES = new Set([
  "image/avif", "image/gif", "image/jpeg", "image/png", "image/webp",
  "video/mp4", "video/quicktime", "video/webm",
]);
const TICKET_UPLOAD_LIMITS = { files: 5, fileSize: 25 * 1024 * 1024, totalSize: 50 * 1024 * 1024 };
const TICKET_UPLOAD_TYPES = new Set([
  ...REPORT_UPLOAD_TYPES,
  "application/pdf", "text/plain", "text/csv", "application/rtf",
  "application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);
app.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target.closest("[data-go]") : null;
  if (!target) return;
  event.preventDefault();
  navigate(target.dataset.go);
});
const iconPaths = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
  chart: '<path d="M3 3v18h18"/><path d="m18 9-5 5-4-4-4 4"/><path d="M14 9h4v4"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11"/><path d="m9 12 2 2 4-4"/>',
  alert: '<path d="M10.3 3.9 1.8 18.2A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/>',
  history: '<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3v5h5m4-1v5l3 2"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8m-8 4h8"/>',
  ticket: '<path d="M2 9a3 3 0 0 0 0 6v3a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-3a3 3 0 0 1 0-6V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z"/><path d="M13 5v2m0 4v2m0 4v2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  settings: '<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.5-1.7-.7a8 8 0 0 1-1.7 1l-.3 1.8h-2.9l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.7-1.4-2.5 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.5 1.7.7a8 8 0 0 1 1.7-1l.3-1.8h2.9l.3 1.8a8 8 0 0 1 1.7 1l1.7-.7 1.4 2.5-1.4 1.1a7 7 0 0 1 0 2z" transform="translate(-1 -1)"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.1 0l3-3A5 5 0 0 0 13 2.9l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.1 0l-3 3A5 5 0 0 0 11 21.1l1.7-1.7"/>',
  server: '<rect x="3" y="3" width="18" height="8" rx="2"/><rect x="3" y="13" width="18" height="8" rx="2"/><path d="M7 7h.01M7 17h.01m4-10h6m-6 10h6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  down: '<path d="m7 10 5 5 5-5"/>',
  logout: '<path d="M10 17l5-5-5-5m5 5H3"/><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/>',
  plus: '<path d="M12 5v14m-7-7h14"/>',
  minus: '<path d="M5 12h14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  refresh: '<path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2"/>',
  close: '<path d="m18 6-12 12M6 6l12 12"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  arrow: '<path d="M7 17 17 7M7 7h10v10"/>',
  note: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/>',
  usersRound: '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 8v6m3-3h-6"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 19v3"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7m3-10a9 9 0 0 1 0 13"/>',
};

const navGroups = [
  { heading: "GERAL", links: [["dashboard", "Dashboard", "grid", "dashboard.read"], ["statistics", "Estatísticas", "chart", "dashboard.read"]] },
  { heading: "MODERAÇÃO", links: [["members", "Membros", "users", "members.read"], ["punishments", "Punições", "shield", "history.read"], ["warnings", "Advertências", "alert", "history.read"], ["history", "Histórico", "history", "history.read"], ["logs", "Logs", "file", "logs.read"]] },
  { heading: "EQUIPE", links: [["staff", "Staff", "usersRound", "staff.read"], ["roster", "Gerenciar elenco", "users", "roster.manage"], ["roles", "Cargos e permissões", "shield", "roles.manage"], ["activity", "Atividade da equipe", "chart", "logs.read"]] },
  { heading: "SUPORTE", links: [["inbox", "Fila da equipe", "ticket", "site.access"], ["tickets", "Tickets", "ticket", "tickets.manage"], ["appeals", "Apelações", "alert", "appeals.manage"], ["reports", "Atendimento de denúncias", "file", "reports.manage"]] },
  { heading: "COMUNICAÇÃO", links: [["events", "Eventos", "calendar", "settings.manage"], ["streams", "Transmissões", "monitor", "streams.view"]] },
  { heading: "ADMINISTRAÇÃO", links: [["admin", "Visão geral", "grid", "settings.manage"], ["stream-admin", "Gerenciamento de transmissões", "monitor", "streams.view"]] },
  { heading: "OPERAÇÕES", links: [["operations", "Operações avançadas", "shield", "settings.manage"]] },
  { heading: "CONFIGURAÇÃO", links: [["channels", "Canais e logs", "server", "settings.manage"], ["automation", "Automações", "bell", "settings.manage"]] },
  { heading: "SISTEMA", links: [["health", "Saúde do sistema", "server", "settings.manage"], ["integration", "Bot e comandos", "link", "settings.manage"], ["server", "Servidor", "server", "settings.manage"], ["settings", "Segurança e acesso", "shield", "settings.manage"]] },
];

const pageTitles = {
  dashboard: ["Visão geral", "Acompanhe a saúde do servidor e as últimas ações da equipe."],
  statistics: ["Estatísticas", "Indicadores e tendências recentes da moderação."],
  members: ["Membros", "Encontre pessoas e consulte informações importantes do servidor."],
  punishments: ["Punições", "Registro consolidado de ações e medidas aplicadas."],
  warnings: ["Advertências", "Acompanhe e gerencie advertências ativas."],
  history: ["Histórico", "Linha do tempo das ações de moderação."],
  logs: ["Logs de atividade", "Registros auditáveis de ações realizadas no servidor."],
  staff: ["Equipe", "Cargos e integrantes da equipe com acesso ao painel."],
  roster: ["ELENCO", "Gerencie os perfis públicos, categorias e músicas dos integrantes."],
  roles: ["Cargos e permissões", "Defina acessos e hierarquia sem ultrapassar seu próprio nível."],
  activity: ["Atividade da equipe", "Ações registradas por responsáveis da equipe."],
  tickets: ["Central de suporte", "Atendimentos privados gerenciados pelo site."],
  appeals: ["Apelações", "Revise contestações de punições enviadas pelos membros."],
  reports: ["Atendimento de denúncias", "Converse com membros e acompanhe os relatos enviados ao servidor."],
  inbox: ["Fila da equipe", "Pendências de tickets, apelações e denúncias em uma única fila."],
  events: ["Eventos da comunidade", "Organize encontros, inscrições e avisos automáticos no Discord."],
  admin: ["Painel administrativo", "Resumo operacional e atalhos para as configurações principais."],
  channels: ["Canais e logs", "Escolha canais válidos para auditoria e organize os tickets."],
  automation: ["Automações", "Configure mensagens, proteção, cargos automáticos e anúncios agendados."],
  settings: ["Segurança e acesso", "Revise o estado de autenticação, sessões e controle de permissões."],
  health: ["Saúde do sistema", "Verifique bot, banco de dados, permissões e tarefas agendadas."],
  integration: ["Bot e comandos", "Acompanhe a conexão e os comandos disponíveis no Discord."],
  server: ["Servidor", "Resumo das configurações e atividade da comunidade."],
  operations: ["Operações avançadas", "Watchlist, ações agendadas, notificações, auditoria e backups."],
  streams: ["Transmissões", "Entre em uma sala e compartilhe tela, áudio e mensagens em tempo real."],
  "stream-admin": ["Gerenciamento de transmissões", "Controle salas, participantes, limites e configuração do sistema."],
};

const permissionNames = {
  "site.access": "Entrar no painel",
  "dashboard.read": "Acessar dashboard",
  "members.read": "Consultar membros",
  "members.notes": "Ver observações internas",
  "logs.read": "Consultar logs",
  "history.read": "Consultar histórico e punições",
  "moderation.warn": "Advertir membros",
  "moderation.kick": "Expulsar membros",
  "moderation.timeout": "Aplicar e remover timeout",
  "moderation.ban": "Banir e desbanir membros",
  "tickets.manage": "Gerenciar atendimentos",
  "appeals.manage": "Revisar apelações",
  "appeals.assign": "Atribuir apelações à equipe",
  "appeals.notes": "Consultar e adicionar notas internas de apelações",
  "appeals.reverse": "Reverter punições após apelações aceitas",
  "reports.manage": "Revisar denúncias",
  "staff.read": "Consultar equipe",
  "roster.manage": "Gerenciar o elenco público",
  "roles.manage": "Gerenciar permissões",
  "settings.manage": "Gerenciar configurações",
  "streams.view": "Ver salas e participantes",
  "streams.create": "Criar salas",
  "streams.manage": "Entrar como administrador nas salas",
  "streams.moderate": "Remover participantes e encerrar salas",
  "streams.settings": "Alterar configurações globais das salas",
};

const state = {
  user: null,
  guild: null,
  csrf: "",
  permissions: [],
  page: "dashboard",
  stats: null,
  statsUpdatedAt: 0,
  memberSearch: "",
  memberRequestId: 0,
  staffFilter: "all",
  staffSearch: "",
  selectedMember: null,
  selectedProfile: null,
  selectedRole: null,
  ticketStatus: "open",
  ticketTab: "queue",
  selectedTicketId: null,
  ticketCategory: "",
  ticketPriority: "",
  appealStatus: "pending",
  appealSearch: "",
  appealAction: "",
  appealFrom: "",
  appealTo: "",
  appealOffset: 0,
  appealRequestId: 0,
  appealSearchTimer: null,
  appealAssigned: "",
  appealStaff: [],
  appealStaffLoaded: false,
  reportAttachments: [],
  reportDraft: "",
  reportDraftId: null,
  reportId: null,
  reportStatus: "active",
  inboxFilter: "all",
  globalSearchResults: [],
  globalSearchQuery: "",
  globalSearchRequestId: 0,
  logs: [],
  eventSource: null,
  searchTimer: null,
  rosterSearchTimer: null,
  presenceTimer: null,
};

function icon(name, className = "") {
  return `<svg class="${className} icon-svg" viewBox="0 0 24 24" aria-hidden="true">${iconPaths[name] || iconPaths.grid}</svg>`;
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function formatNumber(number) {
  return new Intl.NumberFormat("pt-BR").format(Number(number) || 0);
}

function formatDate(value, dateOnly = false) {
  if (!value) return "—";
  const date = new Date(value.includes?.(" ") ? `${value.replace(" ", "T")}Z` : value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", dateOnly
    ? { day: "2-digit", month: "short", year: "numeric" }
    : { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(date);
}

function timeAgo(value) {
  if (!value) return "—";
  const date = new Date(value.includes?.(" ") ? `${value.replace(" ", "T")}Z` : value);
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return "agora mesmo";
  if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 1440) return `há ${Math.floor(minutes / 60)} h`;
  return `há ${Math.floor(minutes / 1440)} d`;
}

function elapsedTime(startValue, endValue) {
  const start = new Date(startValue.includes?.(" ") ? `${startValue.replace(" ", "T")}Z` : startValue);
  const end = endValue
    ? new Date(endValue.includes?.(" ") ? `${endValue.replace(" ", "T")}Z` : endValue)
    : new Date();
  const minutes = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${Math.floor(minutes / 1440)} d ${Math.floor((minutes % 1440) / 60)} h`;
}

function hasPermission(permission) {
  if (!permission) return true;
  return state.permissions.includes("*") || state.permissions.includes(permission);
}

async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !(options.body instanceof FormData)) headers["Content-Type"] = "application/json";
  if (options.method && options.method !== "GET") headers["X-CSRF-Token"] = state.csrf;
  const body = options.body && Object.getPrototypeOf(options.body) === Object.prototype
    ? JSON.stringify(options.body)
    : options.body;
  let response;
  try {
    response = await fetch(url, { credentials: "same-origin", ...options, body, headers });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error("Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.");
    }
    throw error;
  }
  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) throw new Error(data?.error || data || "A solicitação não foi concluída.");
  return data;
}

function toast(message, type = "success") {
  let stack = document.querySelector(".toast-stack");
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "toast-stack";
    stack.setAttribute("aria-live", "polite");
    document.body.append(stack);
  }
  const item = document.createElement("div");
  item.className = `toast ${type}`;
  item.innerHTML = `<span class="toast-dot"></span><span>${escapeHtml(message)}</span>`;
  stack.append(item);
  window.setTimeout(() => item.remove(), 4200);
}

function pageHeading(page, action = "") {
  const [title, subtitle] = pageTitles[page] || pageTitles.dashboard;
  const group = navGroups.find((item) => item.links.some((link) => link[0] === page));
  return `<header class="page-heading"><div><div class="eyebrow">${escapeHtml(group?.heading || "VISÃO GERAL")}</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(subtitle)}</p></div>${action}</header>`;
}

function initials(name = "?") {
  return escapeHtml(name.trim().slice(0, 1).toUpperCase() || "?");
}

function avatar(url, name, className = "") {
  if (!url) return `<span class="avatar-placeholder ${className}">${initials(name)}</span>`;
  return `<img class="${className}" src="${escapeHtml(url)}" alt="" data-avatar-fallback="true" data-avatar-name="${escapeHtml(name)}" loading="lazy" referrerpolicy="no-referrer">`;
}

app.addEventListener("error", (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || image.dataset.avatarFallback !== "true") return;
  const placeholder = document.createElement("span");
  placeholder.classList.add("avatar-placeholder", ...image.classList);
  placeholder.textContent = image.dataset.avatarName?.trim().slice(0, 1).toUpperCase() || "?";
  image.replaceWith(placeholder);
}, true);

function showAuth(message = "") {
  const setupLink = "?setup=1";
  const errors = {
    cancelled: "A autorização foi cancelada. Você pode tentar novamente.",
    invalid: "A verificação de segurança da sessão falhou. Inicie o login novamente.",
    "not-member": "Seu Discord precisa pertencer ao servidor configurado para acessar este painel.",
    unauthorized: "Seu usuário está no servidor, mas não possui um cargo staff autorizado.",
    "bot-offline": "O bot está desconectado. O login depende da verificação segura de membros e cargos; tente novamente quando ele voltar.",
  };
  const text = errors[message] || "";
  app.innerHTML = `<main class="auth-page">
    <section class="auth-showcase">
      <a class="auth-brand" href="/" aria-label="NineX">
        <img class="brand-logo auth-logo" src="/ninex-logo.png?v=3" alt="NINEX">
        <span class="brand-sub">STAFF OPERATIONS</span>
      </a>
      <div class="auth-intro">
        <div class="auth-tag"><span></span> NINEX / MODERATION PLATFORM</div>
        <h2>Controle total.<br><em>Ruído zero.</em></h2>
        <p>Uma central de comando para proteger sua comunidade, coordenar a equipe e manter cada ação sob controle.</p>
      </div>
      <div class="auth-visual" aria-hidden="true">
        <div class="visual-head"><span>NX / COMMAND DECK</span><span>STAFF CHANNEL</span></div>
        <div class="visual-spectrum"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <div class="visual-foot"><span>MODERAÇÃO</span><span>AUDITORIA</span><span>PERMISSÕES</span><span class="visual-mark">N9X</span></div>
      </div>
      <div class="auth-feature-row">
        <div><span>01</span><strong>Controle</strong><small>por cargo e hierarquia</small></div>
        <div><span>02</span><strong>Auditoria</strong><small>ações em um só lugar</small></div>
        <div><span>03</span><strong>Integração</strong><small>painel conectado ao bot</small></div>
      </div>
      <div class="auth-showcase-foot"><span>PLATAFORMA DE MODERAÇÃO</span><span>DISCORD NATIVE <i></i></span></div>
    </section>
    <section class="auth-card">
      <div class="auth-card-top"><span class="auth-secure-mark">${icon("shield")}</span><span>STAFF ACCESS</span><span class="auth-step">01 / 01</span></div>
      <div class="auth-card-copy">
        <div class="eyebrow">ÁREA RESTRITA</div>
        <h1>Entre no painel.</h1>
        <p>Conecte sua conta Discord para validar sua identidade e permissões.</p>
      </div>
    <div class="auth-error ${text ? "visible" : ""}" role="alert">${escapeHtml(text)}</div>
    <button class="button primary auth-button" id="login"><svg class="discord-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M19.7 5.3A18.2 18.2 0 0 0 15.2 4l-.6 1.2a17 17 0 0 0-5.2 0L8.8 4a18.2 18.2 0 0 0-4.5 1.3C1.5 9.5.7 13.6 1.1 17.6a18.2 18.2 0 0 0 5.5 2.8l1.2-2a11.8 11.8 0 0 1-1.9-.9l.5-.4a13 13 0 0 0 11.2 0l.5.4a11.8 11.8 0 0 1-1.9.9l1.2 2a18.2 18.2 0 0 0 5.5-2.8c.5-4.6-.8-8.7-3.2-12.3ZM8.5 14.8c-1.1 0-2-1-2-2.2s.9-2.2 2-2.2 2 1 2 2.2-.9 2.2-2 2.2Zm7 0c-1.1 0-2-1-2-2.2s.9-2.2 2-2.2 2 1 2 2.2-.9 2.2-2 2.2Z"/></svg>Entrar com Discord</button>
    <a class="auth-roster-link" href="/elenco">Conheça o elenco ${icon("arrow")}</a>
    <div id="setup-message"></div>
    <div class="auth-note"><span class="icon">${icon("shield")}</span><span>O acesso é protegido por OAuth2 e verificado com os cargos do seu servidor. Apenas a equipe autorizada pode entrar.</span></div>
      <div class="auth-foot">SESSÃO SEGURA <span></span> ACESSO VALIDADO PELO SERVIDOR</div>
    </section>
  </main>`;
  document.querySelector("#login").addEventListener("click", () => { window.location.href = "/auth/discord"; });
  api("/api/status").then((status) => {
    const button = document.querySelector("#login");
    if (!status.configured) {
      button.disabled = true;
      button.title = "Configure as credenciais do Discord no ambiente do servidor.";
      document.querySelector("#setup-message").innerHTML = `<div class="setup-list"><strong>Integração ainda não configurada.</strong><br>Adicione as credenciais Discord e SESSION_SECRET no arquivo .env conforme o README para habilitar o login. Nenhum dado de configuração é exibido no navegador.</div>`;
    } else if (!status.botConnected) {
      button.disabled = true;
      document.querySelector("#setup-message").innerHTML = `<div class="setup-list"><strong>Bot desconectado.</strong><br>Confirme o token e as permissões do bot. O login depende da verificação de membros do servidor.</div>`;
    }
  }).catch(() => {});
}

function renderShell() {
  const visibleGroups = navGroups.map((group) => ({
    ...group,
    links: group.links.filter((link) => hasPermission(link[3])),
  })).filter((group) => group.links.length);
  app.innerHTML = `<div class="shell">
    <aside class="sidebar" id="sidebar">
      <a class="brand" href="#dashboard" data-page="dashboard" aria-label="NineX dashboard"><img class="brand-logo" src="/ninex-logo.png?v=3" alt="NINEX"><span class="brand-copy"><span class="brand-name">NineX</span><span class="brand-sub">moderação discord</span></span></a>
      <div class="sidebar-nav-label">NAVEGAÇÃO</div>
      <nav class="nav-list" aria-label="Navegação principal">${visibleGroups.map((group) => `<div class="nav-heading">${escapeHtml(group.heading)}</div>${group.links.map(([id, label, iconName]) => `<a href="#${id}" class="nav-link ${state.page === id ? "active" : ""}" data-page="${id}"><span class="nav-icon">${icon(iconName)}</span>${escapeHtml(label)}</a>`).join("")}`).join("")}</nav>
      <div class="sidebar-bottom">
        <div class="bot-status"><span class="status-dot ${state.stats?.botConnected ? "" : "offline"}"></span><span><strong>Bot ${state.stats?.botConnected ? "operacional" : "desconectado"}</strong><span>${state.stats?.botConnected ? "Sincronizado com o servidor" : "Verifique a integração Discord"}</span></span></div>
        <div class="user-mini">${avatar(state.user?.avatar, state.user?.globalName || state.user?.username)}<span class="user-info"><strong>${escapeHtml(state.user?.globalName || state.user?.username)}</strong><span>${escapeHtml(state.user?.roles?.[0] || "Equipe")}</span></span><button class="logout-button" id="logout" aria-label="Sair" title="Sair">${icon("logout")}</button></div>
      </div>
    </aside>
    <main class="main">
      <header class="topbar"><div class="header-leading"><button class="mobile-menu" id="mobile-menu" aria-label="Abrir menu">${icon("menu")}</button><div class="topbar-context"><div class="workspace-chip"><span class="guild-avatar">${state.guild?.icon ? `<img src="${escapeHtml(state.guild.icon)}" alt="" width="30" height="30">` : initials(state.guild?.name)}</span><span class="workspace-copy"><strong>${escapeHtml(state.guild?.name || "Servidor Discord")}</strong><span>Servidor conectado</span></span></div><span class="topbar-divider"></span><div class="crumbs"><span>NineX</span>${icon("chevron")}<span class="crumb-current">${escapeHtml(pageTitles[state.page]?.[0] || "Dashboard")}</span></div></div></div>
        <div class="top-actions"><a class="button small roster-public-link" href="/elenco">ELENCO ${icon("arrow")}</a><label class="search-global">${icon("search")}<input type="search" id="global-search" placeholder="Buscar em tudo · Ctrl K" autocomplete="off" aria-label="Buscar em todo o painel" aria-controls="global-search-results" aria-expanded="false"><span class="search-shortcut">Ctrl K</span><div class="global-search-results" id="global-search-results" role="listbox" hidden></div></label><button class="header-icon" id="refresh" aria-label="Atualizar">${icon("refresh")}</button></div>
      </header>
      <section class="page" id="page-content"><div class="loading-lines"><span></span><span></span><span></span></div></section>
    </main>
  </div>`;
  document.querySelectorAll("[data-page]").forEach((link) => link.addEventListener("click", (event) => {
    event.preventDefault();
    navigate(link.dataset.page);
    document.querySelector("#sidebar").classList.remove("open");
  }));
  document.querySelector("#mobile-menu").addEventListener("click", () => document.querySelector("#sidebar").classList.toggle("open"));
  document.querySelector("#refresh").addEventListener("click", () => renderPage());
  document.querySelector("#logout").addEventListener("click", logout);
  const search = document.querySelector("#global-search");
  const searchResults = document.querySelector("#global-search-results");
  search.value = state.globalSearchQuery;
  search.addEventListener("input", () => {
    state.globalSearchQuery = search.value;
    clearTimeout(state.searchTimer);
    const query = search.value.trim();
    const requestId = ++state.globalSearchRequestId;
    state.searchTimer = setTimeout(async () => {
      if (query.length < 2) {
        state.globalSearchResults = [];
        renderGlobalSearchResults(searchResults, query);
        return;
      }
      try {
        const data = await api(`/api/search?q=${encodeURIComponent(query)}`);
        if (requestId !== state.globalSearchRequestId || !search.isConnected) return;
        state.globalSearchResults = data.results;
        renderGlobalSearchResults(searchResults, query);
      } catch (error) {
        if (requestId !== state.globalSearchRequestId || !search.isConnected) return;
        searchResults.innerHTML = `<div class="global-search-message">${escapeHtml(error.message)}</div>`;
        searchResults.hidden = false;
        search.setAttribute("aria-expanded", "true");
      }
    }, 350);
  });
  search.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      searchResults.hidden = true;
      search.setAttribute("aria-expanded", "false");
    } else if (event.key === "Enter") {
      event.preventDefault();
      searchResults.querySelector("[data-search-result]")?.click();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      searchResults.querySelector("[data-search-result]")?.focus();
    }
  });
  searchResults.addEventListener("click", (event) => {
    const item = event.target.closest("[data-search-result]");
    if (!item) return;
    const result = state.globalSearchResults[Number(item.dataset.searchResult)];
    if (result) openGlobalSearchResult(result);
  });
  renderPage();
}

function renderGlobalSearchResults(holder, query) {
  const matchingPages = Object.entries(pageTitles)
    .filter(([id, [title, subtitle]]) => hasPermission(
      navGroups.flatMap((group) => group.links).find((link) => link[0] === id)?.[3],
    ) && `${title} ${subtitle}`.toLocaleLowerCase("pt-BR").includes(query.toLocaleLowerCase("pt-BR")))
    .slice(0, 3)
    .map(([id, [title, subtitle]]) => ({ type: "page", page: id, title, subtitle }));
  state.globalSearchResults = [...matchingPages, ...state.globalSearchResults.filter((item) => item.type !== "page")].slice(0, 10);
  if (!state.globalSearchResults.length) {
    holder.innerHTML = '<div class="global-search-message">Nenhum resultado encontrado.</div>';
  } else {
    const typeLabels = {
      page: "Página",
      member: "Membro",
      moderation: "Moderação",
      ticket: "Ticket",
      appeal: "Apelação",
      report: "Denúncia",
      event: "Evento",
    };
    holder.innerHTML = state.globalSearchResults.map((item, index) => `<button type="button" class="global-search-result" role="option" data-search-result="${index}">
      <span class="global-search-result-icon">${icon(item.type === "member" ? "users" : item.type === "page" ? "grid" : item.type === "event" ? "calendar" : "file")}</span>
      <span class="global-search-result-copy"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.subtitle || typeLabels[item.type])}</small></span>
      <span class="global-search-result-type">${typeLabels[item.type] || "Resultado"}</span>
    </button>`).join("");
  }
  holder.hidden = false;
  holder.parentElement.querySelector("#global-search").setAttribute("aria-expanded", "true");
}

function openGlobalSearchResult(result) {
  state.globalSearchQuery = "";
  if (result.type === "page") {
    navigate(result.page);
    return;
  }
  if (result.type === "member") {
    state.memberSearch = result.id;
    navigate("members");
  } else if (result.type === "moderation") {
    if (hasPermission("members.read")) {
      state.memberSearch = result.targetId;
      navigate("members");
    } else {
      navigate("history");
    }
  } else if (result.type === "ticket") {
    state.ticketStatus = result.status || "open";
    state.selectedTicketId = Number(result.id);
    navigate("tickets");
  } else if (result.type === "appeal") {
    state.appealStatus = result.status || "pending";
    state.appealSearch = result.memberId || String(result.id);
    navigate("appeals");
  } else if (result.type === "report") {
    state.reportStatus = result.status || "active";
    state.reportId = Number(result.id);
    navigate("reports");
  } else if (result.type === "event") {
    navigate("events");
  }
}

function updateSidebarBotStatus() {
  const status = document.querySelector(".bot-status");
  if (!status || !state.stats) return;
  status.innerHTML = `<span class="status-dot ${state.stats.botConnected ? "" : "offline"}"></span><span><strong>Bot ${state.stats.botConnected ? "operacional" : "desconectado"}</strong><span>${state.stats.botConnected ? "Sincronizado com o servidor" : "Verifique a integração Discord"}</span></span>`;
}

function statsFreshness() {
  const updated = state.statsUpdatedAt
    ? `Atualizado ${timeAgo(new Date(state.statsUpdatedAt).toISOString())}`
    : "Sincronizando estatísticas";
  return `<div class="stats-freshness" aria-live="polite"><span class="status-dot"></span><span data-stats-updated>${updated}</span></div>`;
}

function refreshStatsPage(force = false) {
  if (!["dashboard", "statistics"].includes(state.page)) return;
  if (!force && Date.now() - state.statsUpdatedAt < STATS_REFRESH_INTERVAL) return;

  const refresh = state.page === "dashboard" ? renderDashboard : renderStatistics;
  refresh().catch((error) => {
    console.error("Falha ao atualizar as estatísticas:", error);
    const indicator = document.querySelector("[data-stats-updated]");
    if (indicator) {
      indicator.textContent = "Falha na atualização · tentando novamente";
      indicator.parentElement.classList.add("stale");
    }
  });
}

function navigate(page) {
  if (!pageTitles[page]) return;
  const requiredPermission = navGroups.flatMap((group) => group.links).find((link) => link[0] === page)?.[3];
  if (!hasPermission(requiredPermission)) {
    toast("Seu cargo não tem acesso a esta página.", "error");
    return;
  }
  state.page = page;
  if (location.hash !== `#${page}`) history.pushState(null, "", `#${page}`);
  renderShell();
}

function emptyState(title, message, symbol = "file") {
  return `<div class="empty-state"><span class="empty-symbol">${icon(symbol)}</span><strong>${escapeHtml(title)}</strong><p>${escapeHtml(message)}</p></div>`;
}

function renderDashboard() {
  return api("/api/stats").then((stats) => {
    state.stats = stats;
    state.statsUpdatedAt = Date.now();
    updateSidebarBotStatus();
    const cards = [
      ["Membros no servidor", stats.members, "users", "Contagem atual do Discord"],
      ["Ações registradas", stats.punishments, "shield", "Histórico completo de moderação"],
      ["Banimentos registrados", stats.bans, "ban", "Registros de banimento"],
      ["Advertências", stats.warnings, "alert", "Advertências registradas"],
    ];
    const actions = (stats.recent || []).map((item) => activityRow(item)).join("");
    const reviewQueue = [];
    if (hasPermission("appeals.manage")) {
      reviewQueue.push({
        label: "Apelações pendentes",
        count: stats.pendingAppeals,
        overdue: stats.overdueAppeals,
        unassigned: stats.unassignedAppeals,
        assignedToMe: stats.assignedToMeAppeals,
        page: "appeals",
      });
    }
    if (hasPermission("reports.manage")) {
      reviewQueue.push({
        label: "Denúncias aguardando equipe",
        count: stats.awaitingStaffReports,
        overdue: stats.overdueStaffReports,
        page: "reports",
      });
    }
    const reviewQueueSection = reviewQueue.length ? `<section class="card review-queue">
      <header class="card-heading"><div><h2>Fila que precisa de atenção</h2><p>Itens aguardando a equipe; sinalizamos os que estão parados há mais de 30 minutos.</p></div></header>
      <div class="review-queue-list">${reviewQueue.map((item) => `<article class="review-queue-item"><div><strong>${escapeHtml(item.label)}</strong><span>${formatNumber(item.count)} ${item.count === 1 ? "item" : "itens"} aguardando${item.unassigned === undefined ? "" : ` · ${formatNumber(item.unassigned)} sem responsável${item.assignedToMe ? ` · ${formatNumber(item.assignedToMe)} atribuídas a você` : ""}`}</span></div><div class="review-queue-actions">${item.overdue ? `<span class="review-queue-overdue">${formatNumber(item.overdue)} há +30 min</span>` : '<span class="review-queue-clear">Em dia</span>'}<button class="button small" data-go="${item.page}">Abrir fila ${icon("arrow")}</button></div></article>`).join("")}</div>
    </section>` : "";
    const miniCards = [
      `<article class="card mini-card"><div><span>Timeouts aplicados</span><strong>${formatNumber(stats.timeouts)}</strong></div><span class="mini-symbol">${icon("clock")}</span></article>`,
      hasPermission("tickets.manage") ? `<article class="card mini-card"><div><span>Atendimentos abertos</span><strong>${formatNumber(stats.openTickets)}</strong></div><span class="mini-symbol">${icon("ticket")}</span></article>` : "",
      hasPermission("appeals.manage") ? `<article class="card mini-card"><div><span>Apelações pendentes</span><strong>${formatNumber(stats.pendingAppeals)}</strong></div><span class="mini-symbol">${icon("alert")}</span></article>` : "",
      hasPermission("reports.manage") ? `<article class="card mini-card"><div><span>Denúncias em atendimento</span><strong>${formatNumber(stats.pendingReports)}</strong></div><span class="mini-symbol">${icon("file")}</span></article>` : "",
      `<article class="card mini-card"><div><span>Membros online</span><strong>${stats.onlineAvailable ? formatNumber(stats.online) : "—"}</strong></div><span class="mini-symbol">${icon("usersRound")}</span></article>`,
    ].filter(Boolean).join("");
    const section = `${statsFreshness()}<div class="stats-grid">${cards.map(([label, number, symbol, hint]) => `<article class="card stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon(symbol)}</span></div><strong class="stat-value">${formatNumber(number)}</strong><div class="stat-foot">${hint}</div></article>`).join("")}</div>
      <div class="overview-grid"><article class="card chart-card"><div class="card-heading"><div><h2>Atividade de moderação</h2><p>Ações registradas nos últimos 7 dias</p></div><span class="chart-key">Ações</span></div>
      <div class="chart-wrap">${renderChart(stats.daily)}</div></article>
      <article class="card activity-card"><div class="card-heading"><div><h2>Atividade recente</h2><p>Últimos registros da equipe</p></div><button class="button small" data-go="logs">Ver tudo ${icon("arrow")}</button></div>
      <div class="activity-list">${actions || emptyState("Tudo tranquilo", "As próximas ações da equipe aparecerão aqui.", "history")}</div></article></div>
      ${reviewQueueSection}<div class="bottom-grid">${miniCards}</div>`;
    document.querySelector("#page-content").innerHTML = `${pageHeading("dashboard", '<button class="button primary" data-go="members">' + icon("search") + "Pesquisar membro</button>")}${section}`;
  });
}

function activityRow(item) {
  const labels = {
    ban: "banimento", unban: "desbanimento", kick: "expulsão", timeout: "timeout",
    untimeout: "timeout removido", warn: "advertência", unwarn: "advertência removida",
    member_join: "entrada no servidor", member_leave: "saída do servidor", role_change: "alteração de cargo",
    role_permissions_change: "atualização de permissões", server_settings_change: "alteração nas configurações",
    roster_category_updated: "categoria do elenco atualizada", roster_category_deleted: "categoria do elenco removida",
    roster_profile_updated: "perfil do elenco atualizado", roster_profile_deleted: "perfil removido do elenco",
    ticket_open: "abertura de atendimento", ticket_close: "encerramento de atendimento",
    ticket_claim: "atribuição de atendimento", ticket_reopen: "reabertura de atendimento", ticket_note: "nota no atendimento",
    appeal_submitted: "apelação enviada", appeal_decision: "decisão de apelação",
    appeal_assigned: "atribuição de apelação", appeal_note: "nota interna de apelação",
    appeal_reversal: "punição revertida por apelação",
    report_submitted: "denúncia enviada", report_decision: "decisão de denúncia",
    report_message: "mensagem em denúncia",
    timeout_expired: "timeout encerrado", timeout_removed_external: "timeout removido fora do painel",
    stream_schedule_created: "sala agendada", stream_schedule_cancelled: "agendamento cancelado",
    stream_schedule_live: "sala publicada", raid_lockdown_start: "contenção anti-raid ativada",
    raid_lockdown_end: "contenção anti-raid encerrada",
  };
  const symbols = { ban: "ban", kick: "users", warn: "alert", timeout: "clock", untimeout: "check", ticket_open: "ticket", ticket_close: "ticket" };
  return `<div class="activity-row"><span class="activity-bullet">${icon(symbols[item.action] || "shield")}</span><div class="activity-copy"><strong>${escapeHtml(item.actor_tag)}</strong> · ${escapeHtml(labels[item.action] || item.action)}<p>${escapeHtml(item.target_tag)} · ${escapeHtml(item.reason)}</p></div><time class="activity-time">${timeAgo(item.created_at)}</time></div>`;
}

function renderStatistics() {
  return api("/api/stats").then((stats) => {
    state.stats = stats;
    state.statsUpdatedAt = Date.now();
    updateSidebarBotStatus();
    const counts = [
      ["Membros", stats.members, "users"], ["Banimentos", stats.bans, "ban"],
      ["Advertências", stats.warnings, "alert"], ["Timeouts", stats.timeouts, "clock"],
      ["Equipe online no cache", stats.onlineAvailable ? stats.online : "—", "usersRound"],
    ];
    if (hasPermission("tickets.manage")) counts.push(["Atendimentos abertos", stats.openTickets, "ticket"]);
    if (hasPermission("appeals.manage")) {
      counts.push(["Apelações pendentes", stats.pendingAppeals, "alert"]);
      counts.push(["Apelações atrasadas", stats.overdueAppeals, "clock"]);
      counts.push(["Apelações sem responsável", stats.unassignedAppeals, "users"]);
    }
    if (hasPermission("reports.manage")) counts.push(["Denúncias em atendimento", stats.pendingReports, "file"]);
    document.querySelector("#page-content").innerHTML = `${pageHeading("statistics")}${statsFreshness()}<div class="stats-grid">${counts.map(([label, value, glyph]) => `<article class="card stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon(glyph)}</span></div><strong class="stat-value">${formatNumber(value)}</strong><div class="stat-foot">Dados sincronizados com o Discord</div></article>`).join("")}</div><article class="card chart-card" style="margin-top:13px"><div class="card-heading"><div><h2>Panorama da equipe</h2><p>Atividade diária registrada pelo painel e pelo bot</p></div></div><div class="chart-wrap">${renderChart(stats.daily)}</div></article><article class="card chart-card" style="margin-top:13px"><div class="card-heading"><div><h2>Crescimento da comunidade</h2><p>Variação líquida desde a sincronização do bot</p></div></div><div class="chart-wrap">${renderGrowthChart(stats.growth)}</div></article>`;
  });
}

function renderChart(daily = []) {
  const values = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - index));
    const key = date.toISOString().slice(0, 10);
    return { label: new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(date).replace(".", ""), value: daily.find((entry) => entry.date === key)?.count || 0 };
  });
  if (!values.some((entry) => Number(entry.value))) {
    return `<div class="chart-empty">${icon("chart")}<strong>Sem atividade nesta semana</strong><span>As ações registradas aparecerão aqui.</span></div>`;
  }
  const max = Math.max(4, ...values.map((entry) => entry.value));
  const points = values.map((entry, index) => `${36 + index * 138},${155 - entry.value / max * 119}`).join(" ");
  return `<svg viewBox="0 0 900 190" preserveAspectRatio="none"><defs><linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#8b5cf6" stop-opacity=".24"/><stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/></linearGradient></defs>${[35,75,115,155].map((y) => `<line class="chart-grid" x1="35" y1="${y}" x2="865" y2="${y}"/>`).join("")}<polygon class="chart-area" points="${points} 864,160 36,160"/><polyline class="chart-line" points="${points}"/>${values.map((entry, index) => `<circle class="chart-point" cx="${36 + index * 138}" cy="${155 - entry.value / max * 119}" r="3.5"/><text class="chart-label" x="${36 + index * 138}" y="181" text-anchor="middle">${escapeHtml(entry.label)}</text>`).join("")}</svg>`;
}

function renderGrowthChart(daily = []) {
  const values = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - index));
    const key = date.toISOString().slice(0, 10);
    const record = daily.find((entry) => entry.date === key);
    return {
      label: new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(date).replace(".", ""),
      delta: Number(record?.joined || 0) - Number(record?.left || 0),
    };
  });
  let running = 0;
  const cumulative = values.map((entry) => { running += entry.delta; return running; });
  if (!values.some((entry) => entry.delta !== 0)) {
    return `<div class="chart-empty">${icon("users")}<strong>Sem mudanças recentes</strong><span>Entradas e saídas registradas pelo bot aparecerão aqui.</span></div>`;
  }
  const minimum = Math.min(0, ...cumulative);
  const maximum = Math.max(0, ...cumulative);
  const range = Math.max(1, maximum - minimum);
  const points = cumulative.map((value, index) => `${36 + index * 138},${145 - ((value - minimum) / range) * 112}`).join(" ");
  const baseline = 145 - ((0 - minimum) / range) * 112;
  return `<svg viewBox="0 0 900 190" preserveAspectRatio="none"><defs><linearGradient id="growthFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#8b5cf6" stop-opacity=".2"/><stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/></linearGradient></defs><line class="chart-grid" x1="35" y1="${baseline}" x2="865" y2="${baseline}"/><polygon class="chart-area" points="${points} 864,160 36,160"/><polyline class="chart-line" points="${points}"/>${values.map((entry, index) => `<circle class="chart-point" cx="${36 + index * 138}" cy="${145 - ((cumulative[index] - minimum) / range) * 112}" r="3.5"><title>${entry.delta > 0 ? "+" : ""}${entry.delta} membros</title></circle><text class="chart-label" x="${36 + index * 138}" y="181" text-anchor="middle">${escapeHtml(entry.label)}</text>`).join("")}</svg>`;
}

async function renderMembers(query = "") {
  const target = document.querySelector("#page-content");
  if (!target) return;
  const initialSearch = query.trim();
  const requestId = ++state.memberRequestId;
  state.memberSearch = initialSearch;
  target.innerHTML = `${pageHeading("members")}<section class="member-directory"><div class="member-directory-head"><div><strong id="member-count">Carregando membros...</strong><span id="member-hint">Sincronizando a lista do servidor.</span></div><label class="input-wrap">${icon("search", "icon")}<input class="input" type="search" id="member-search" placeholder="Buscar por nome ou ID" value="${escapeHtml(initialSearch)}" autocomplete="off"></label></div><div id="member-results" class="table-wrap"><div class="loading-lines"><span></span><span></span><span></span></div></div><div id="member-pagination" class="member-pagination"></div></section><div id="member-profile"></div>`;
  const search = document.querySelector("#member-search");
  search.addEventListener("input", () => {
    state.memberSearch = search.value;
    clearTimeout(state.searchTimer);
    state.searchTimer = setTimeout(() => {
      const value = search.value.trim();
      const nextRequestId = ++state.memberRequestId;
      document.querySelector("#member-profile").innerHTML = "";
      loadMemberPage(value.length >= 2 ? value : "", 0, false, nextRequestId)
        .catch((error) => toast(error.message, "error"));
    }, 300);
  });
  try {
    await loadMemberPage(initialSearch.length >= 2 ? initialSearch : "", 0, false, requestId);
  } catch (error) { toast(error.message, "error"); }
}

async function loadMemberPage(query, offset, append, requestId) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  else params.set("offset", String(offset));
  const result = await api(`/api/members?${params.toString()}`);
  if (requestId !== state.memberRequestId) return;
  const holder = document.querySelector("#member-results");
  if (!holder) return;
  const summary = document.querySelector("#member-count");
  const hint = document.querySelector("#member-hint");
  const pagination = document.querySelector("#member-pagination");
  if (summary) summary.textContent = query
    ? `${formatNumber(result.total)} ${result.total === 1 ? "resultado" : "resultados"}`
    : `${formatNumber(result.total)} membros no servidor`;
  if (hint) hint.textContent = query
    ? `Correspondências para “${query}”.`
    : state.memberSearch.length === 1
      ? "Digite mais um caractere para filtrar a lista."
      : "Lista completa, organizada por nome.";
  if (!result.members.length) {
    holder.innerHTML = emptyState("Nenhum membro encontrado", "Confira o nome ou o identificador e tente novamente.", "users");
    if (pagination) pagination.innerHTML = "";
    return;
  }
  const rows = result.members.map((item) => `<tr><td><div class="member-cell">${avatar(item.avatar, item.globalName || item.username)}<span><strong>${escapeHtml(item.globalName || item.username)}</strong><span>${escapeHtml(item.username)} · ${escapeHtml(item.id)}</span></span></div></td><td>${item.roles.slice(0, 2).map((role) => `<span class="badge">${escapeHtml(role)}</span>`).join(" ") || '<span class="subtle-copy">Membro</span>'}</td><td>${formatDate(item.joinedAt, true)}</td><td><button class="button small" data-member="${escapeHtml(item.id)}">Ver perfil ${icon("chevron")}</button></td></tr>`).join("");
  if (append) holder.querySelector("tbody")?.insertAdjacentHTML("beforeend", rows);
  else holder.innerHTML = `<table><thead><tr><th>Membro</th><th>Cargos</th><th>Entrou no servidor</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
  holder.querySelectorAll("[data-member]").forEach((button) => button.addEventListener("click", () => openProfile(button.dataset.member)));
  if (pagination) {
    pagination.innerHTML = result.nextOffset === null ? "" : `<button class="button" type="button" id="load-more-members">Carregar mais membros</button>`;
    document.querySelector("#load-more-members")?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      button.textContent = "Carregando...";
      try { await loadMemberPage("", result.nextOffset, true, requestId); }
      catch (error) {
        button.disabled = false;
        button.textContent = "Tentar novamente";
        toast(error.message, "error");
      }
    });
  }
}

async function openProfile(id) {
  try {
    const data = await api(`/api/members/${encodeURIComponent(id)}`);
    state.selectedProfile = data;
    renderProfile(data);
  } catch (error) {
    toast(error.message, "error");
  }
}

function renderProfile(data) {
  const holder = document.querySelector("#member-profile");
  if (!holder) return;
  const member = data.member;
  holder.innerHTML = `<div class="two-column" style="margin-top:14px"><article class="card content-card"><div class="member-profile-head">${avatar(member.avatar, member.globalName || member.username)}<div><h2>${escapeHtml(member.globalName || member.username)}</h2><p>${escapeHtml(member.username)} · ${escapeHtml(member.id)}</p></div></div>
    <div class="profile-meta"><div><span>Entrou no servidor</span><strong>${formatDate(member.joinedAt, true)}</strong></div><div><span>Conta criada</span><strong>${formatDate(member.createdAt, true)}</strong></div><div><span>Timeout</span><strong>${member.timedOutUntil ? formatDate(member.timedOutUntil) : "Nenhum ativo"}</strong></div><div><span>Cargos</span><strong>${escapeHtml(member.roles.join(", ") || "Membro")}</strong></div></div>
    <div class="profile-actions">${hasPermission("moderation.warn") ? `<button class="button" data-action="warn" data-target="${escapeHtml(member.id)}">${icon("alert")}Advertir</button>` : ""}${hasPermission("moderation.timeout") ? `<button class="button" data-action="${member.timedOutUntil ? "untimeout" : "timeout"}" data-target="${escapeHtml(member.id)}">${icon("clock")}${member.timedOutUntil ? "Remover timeout" : "Aplicar timeout"}</button>` : ""}${hasPermission("moderation.kick") ? `<button class="button danger" data-action="kick" data-target="${escapeHtml(member.id)}">${icon("users")}Expulsar</button>` : ""}${hasPermission("moderation.ban") ? `<button class="button danger" data-action="ban" data-target="${escapeHtml(member.id)}">${icon("ban")}Banir</button>` : ""}${hasPermission("members.notes") ? `<button class="button" id="add-note">${icon("note")}Observação interna</button>` : ""}</div></article>
    <article class="card content-card"><h2 class="section-title">Advertências ativas <span class="badge purple">${data.warnings.length}</span></h2>${data.warnings.length ? data.warnings.map((warning) => `<div class="log-line"><div><strong>#${warning.id} · ${escapeHtml(warning.actor_tag)}</strong><p>${escapeHtml(warning.reason)}</p><span class="subtle-copy">${formatDate(warning.created_at)}</span></div>${hasPermission("moderation.warn") ? `<button class="button small" data-unwarn="${warning.id}" data-target="${escapeHtml(member.id)}">Remover</button>` : ""}</div>`).join("") : '<p class="subtle-copy">Nenhuma advertência ativa.</p>'}
    <div class="profile-section"><h3>Histórico recente</h3>${data.actions.length ? data.actions.slice(0, 5).map((item) => `<div class="log-line"><div><strong>${escapeHtml(item.action)} · ${escapeHtml(item.actor_tag)}</strong><p>${escapeHtml(item.reason)}</p></div><span class="activity-time">${timeAgo(item.created_at)}</span></div>`).join("") : '<p class="subtle-copy">Nenhuma ação registrada.</p>'}</div>
    ${data.actions.some((item) => item.evidence_url) ? `<div class="profile-section"><h3>Evidências</h3>${data.actions.filter((item) => item.evidence_url).map((item) => `<div class="log-line"><div><strong>Caso #${item.id} · ${escapeHtml(item.action)}</strong><p><a href="${escapeHtml(item.evidence_url)}" target="_blank" rel="noopener noreferrer">Abrir evidência ${icon("arrow")}</a></p></div></div>`).join("")}</div>` : ""}
    <div class="profile-section"><h3>Atividade no servidor</h3>${data.activity.length ? data.activity.map((item) => `<div class="log-line"><div><strong>${escapeHtml(item.action)} · ${escapeHtml(item.actor_tag)}</strong><p>${escapeHtml(item.reason)}</p></div><span class="activity-time">${timeAgo(item.created_at)}</span></div>`).join("") : '<p class="subtle-copy">Sem eventos recentes para este membro.</p>'}</div>
    ${hasPermission("members.notes") ? `<div class="profile-section"><h3>Observações internas · ${data.notes.length}</h3>${data.notes.length ? data.notes.map((note) => `<div class="log-line"><div><strong>${escapeHtml(note.actor_tag)}</strong><p>${escapeHtml(note.note)}</p><span class="subtle-copy">${formatDate(note.created_at)}</span></div></div>`).join("") : '<p class="subtle-copy">Sem observações.</p>'}</div>` : ""}</article></div>`;
  holder.querySelectorAll("[data-action]").forEach((button) => button.addEventListener("click", () => openModerationModal(button.dataset.action, button.dataset.target)));
  holder.querySelectorAll("[data-unwarn]").forEach((button) => button.addEventListener("click", () => openUnwarnModal(button.dataset.target, button.dataset.unwarn)));
  document.querySelector("#add-note")?.addEventListener("click", () => openNoteModal(member.id));
}

function rosterNumberStepper(name, value, min, max, label, inputId = "") {
  return `<span class="roster-number-stepper">
    <button class="roster-number-button" type="button" data-number-step="-1" aria-label="Diminuir ${escapeHtml(label)}">${icon("minus")}</button>
    <input class="input" ${inputId ? `id="${escapeHtml(inputId)}"` : ""} name="${escapeHtml(name)}" type="number" min="${min}" max="${max}" step="1" value="${escapeHtml(value)}" aria-label="${escapeHtml(label)}">
    <button class="roster-number-button" type="button" data-number-step="1" aria-label="Aumentar ${escapeHtml(label)}">${icon("plus")}</button>
  </span>`;
}

function bindRosterNumberSteppers(root) {
  root.querySelectorAll(".roster-number-stepper [data-number-step]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = button.parentElement.querySelector('input[type="number"]');
      const step = Number(input.step) || 1;
      const min = input.min === "" ? -Infinity : Number(input.min);
      const max = input.max === "" ? Infinity : Number(input.max);
      const current = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : (min === -Infinity ? 0 : min);
      input.value = String(Math.max(min, Math.min(max, current + Number(button.dataset.numberStep) * step)));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  });
}

async function renderRosterAdmin() {
  const data = await api("/api/roster/admin");
  const categoryNames = new Map(data.categories.map((category) => [Number(category.id), category.name]));
  const profiles = data.members.map((profile) => `<tr>
    <td><div class="member-cell">${avatar(profile.discord?.avatar, profile.display_name || profile.discord?.displayName || profile.discord_id)}
      <span><strong>${escapeHtml(profile.display_name || profile.discord?.displayName || "Membro indisponível")}</strong>
      <span>${escapeHtml(profile.discord?.username || "Conta não encontrada")} · ${escapeHtml(profile.discord_id)}</span></span></div></td>
    <td>${escapeHtml(categoryNames.get(Number(profile.category_id)) || "Sem categoria")}</td>
    <td>${escapeHtml(profile.role_label || "—")}</td>
    <td><span class="badge ${profile.active ? "green" : ""}">${profile.active ? "Publicado" : "Oculto"}</span></td>
    <td><div class="roster-row-actions"><button class="button small" type="button" data-roster-edit="${escapeHtml(profile.discord_id)}">Editar</button>
      <button class="button small danger" type="button" data-roster-delete="${escapeHtml(profile.discord_id)}">Remover</button></div></td>
  </tr>`).join("");
  const categoryRows = data.categories.map((category) => `<form class="roster-category-row" data-roster-category="${category.id}">
    <input class="input" name="name" maxlength="48" value="${escapeHtml(category.name)}" aria-label="Nome da categoria">
    ${rosterNumberStepper("sortOrder", category.sort_order, 0, 10000, "ordem da categoria")}
    <button class="button small" type="submit">Salvar</button>
    <button class="button small danger" type="button" data-roster-category-delete="${category.id}">Excluir</button>
  </form>`).join("");
  document.querySelector("#page-content").innerHTML = `${pageHeading("roster", '<a class="button small" href="/elenco" target="_blank" rel="noopener noreferrer">Ver página pública ' + icon("arrow") + '</a>')}
    <article class="card content-card roster-table-card">
      <header class="card-heading roster-list-heading"><div><h2>Integrantes</h2><p>Contas Discord vinculadas ao elenco público.</p></div>
        <div class="roster-list-tools"><span class="badge">${data.members.length}/100</span><button class="button primary" id="roster-add">${icon("plus")}Adicionar integrante</button></div>
      </header>
      <div class="table-wrap"><table><thead><tr><th>Conta vinculada</th><th>Categoria</th><th>Função</th><th>Visibilidade</th><th></th></tr></thead><tbody>${profiles || `<tr><td colspan="5">${emptyState("Elenco vazio", "Adicione uma conta do servidor para começar.", "users")}</td></tr>`}</tbody></table></div>
    </article>
    <details class="card roster-category-settings">
      <summary><span><strong>Categorias</strong><small>Organize as seções da página pública.</small></span><span class="badge">${data.categories.length}/30</span></summary>
      <div class="roster-category-content">
        <form id="roster-category-create" class="roster-category-create">
          <input class="input" name="name" maxlength="48" placeholder="Nome da nova categoria" aria-label="Nome da nova categoria" required>
          <button class="button" type="submit">${icon("plus")}Adicionar categoria</button>
        </form>
        <div class="roster-category-list">${categoryRows || '<p class="subtle-copy">Nenhuma categoria criada.</p>'}</div>
      </div>
    </details>`;

  bindRosterNumberSteppers(document.querySelector("#page-content"));
  document.querySelector("#roster-add").addEventListener("click", () => openRosterEditor(null, data.categories));
  document.querySelectorAll("[data-roster-edit]").forEach((button) => button.addEventListener("click", () => {
    const profile = data.members.find((item) => item.discord_id === button.dataset.rosterEdit);
    if (!profile?.discord) return toast("A conta não está mais disponível no servidor. Remova o perfil ou vincule um membro ativo.", "error");
    openRosterEditor(profile, data.categories);
  }));
  document.querySelectorAll("[data-roster-delete]").forEach((button) => button.addEventListener("click", async () => {
    if (!window.confirm("Remover este perfil do elenco público?")) return;
    try {
      await api(`/api/roster/members/${encodeURIComponent(button.dataset.rosterDelete)}`, { method: "DELETE" });
      toast("Perfil removido.");
      await renderRosterAdmin();
    } catch (error) { toast(error.message, "error"); }
  }));
  document.querySelector("#roster-category-create").addEventListener("submit", async (event) => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      await api("/api/roster/categories", {
        method: "POST",
        body: { name: fields.name, sortOrder: (data.categories.length + 1) * 10 },
      });
      toast("Categoria criada.");
      await renderRosterAdmin();
    } catch (error) { toast(error.message, "error"); }
  });
  document.querySelectorAll("[data-roster-category]").forEach((categoryForm) => {
    categoryForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const fields = Object.fromEntries(new FormData(categoryForm).entries());
      try {
        await api("/api/roster/categories", {
          method: "POST",
          body: { id: Number(categoryForm.dataset.rosterCategory), name: fields.name, sortOrder: Number(fields.sortOrder) },
        });
        toast("Categoria atualizada.");
        await renderRosterAdmin();
      } catch (error) { toast(error.message, "error"); }
    });
  });
  document.querySelectorAll("[data-roster-category-delete]").forEach((button) => button.addEventListener("click", async () => {
    if (!window.confirm("Excluir a categoria? Os perfis permanecerão no elenco, sem categoria.")) return;
    try {
      await api(`/api/roster/categories/${button.dataset.rosterCategoryDelete}`, { method: "DELETE" });
      toast("Categoria removida.");
      await renderRosterAdmin();
    } catch (error) { toast(error.message, "error"); }
  }));
}

const rosterSocialPlatforms = [
  { id: "instagram", label: "Instagram", domains: ["instagram.com"], placeholder: "https://instagram.com/usuario" },
  { id: "tiktok", label: "TikTok", domains: ["tiktok.com"], placeholder: "https://tiktok.com/@usuario" },
  { id: "youtube", label: "YouTube", domains: ["youtube.com", "youtu.be"], placeholder: "https://youtube.com/@canal" },
  { id: "twitch", label: "Twitch", domains: ["twitch.tv"], placeholder: "https://twitch.tv/usuario" },
  { id: "x", label: "X / Twitter", domains: ["x.com", "twitter.com"], placeholder: "https://x.com/usuario" },
  { id: "discord", label: "Discord", domains: ["discord.com", "discord.gg"], placeholder: "https://discord.gg/convite" },
  { id: "spotify", label: "Spotify", domains: ["spotify.com"], placeholder: "https://open.spotify.com/..." },
  { id: "github", label: "GitHub", domains: ["github.com"], placeholder: "https://github.com/usuario" },
  { id: "linkedin", label: "LinkedIn", domains: ["linkedin.com"], placeholder: "https://linkedin.com/in/usuario" },
  { id: "facebook", label: "Facebook", domains: ["facebook.com", "fb.com"], placeholder: "https://facebook.com/usuario" },
  { id: "other", label: "Outra rede", domains: [], placeholder: "https://..." },
];

function rosterSocialPlatformId(link = {}) {
  const label = String(link.label || "").toLowerCase().trim();
  const url = String(link.url || "").toLowerCase();
  const host = url.replace(/^https?:\/\//, "").split(/[/?#]/, 1)[0].replace(/^www\./, "");
  const platform = rosterSocialPlatforms.find((item) =>
    item.id !== "other" && (item.id === label
      || item.label.toLowerCase() === label
      || item.domains.some((domain) => host === domain || host.endsWith(`.${domain}`))));
  return platform?.id || "other";
}

function rosterSocialRowMarkup(link = {}) {
  const platformId = rosterSocialPlatformId(link);
  const platform = rosterSocialPlatforms.find((item) => item.id === platformId);
  const customLabel = platformId === "other" ? String(link.label || "") : "";
  const options = rosterSocialPlatforms.map((item) =>
    `<option value="${item.id}" ${item.id === platformId ? "selected" : ""}>${item.label}</option>`).join("");
  return `<div class="roster-social-row" data-roster-social-row>
    <div class="roster-social-row-main">
      <select class="select" data-social-platform aria-label="Rede social">${options}</select>
      <input class="input" type="url" data-social-url aria-label="Link da rede social" value="${escapeHtml(link.url || "")}" placeholder="${platform.placeholder}">
      <button class="icon-button danger roster-social-remove" type="button" data-social-remove aria-label="Remover rede social">${icon("close")}</button>
    </div>
    <input class="input roster-social-custom" data-social-label aria-label="Nome da rede social" value="${escapeHtml(customLabel)}" placeholder="Nome da rede" ${platformId === "other" ? "" : "hidden"}>
  </div>`;
}

function openRosterEditor(profile, categories) {
  const isEditing = Boolean(profile);
  const hasUploadedMusic = Boolean(profile?.music_url?.startsWith("/api/roster/audio/"));
  const hasUploadedMusicCover = Boolean(profile?.music_cover?.startsWith("/api/roster/image/"));
  const hasCustomBanner = Boolean(profile?.banner_url);
  const hasUploadedBanner = Boolean(profile?.banner_url?.startsWith("/api/roster/image/"));
  const discordMusicParts = profile?.music_url?.match(/^\/api\/roster\/discord-audio\/(\d{17,20})\/(\d{17,20})\/\d{17,20}$/);
  const discordMusicLink = discordMusicParts && state.guild?.id
    ? `https://discord.com/channels/${state.guild.id}/${discordMusicParts[1]}/${discordMusicParts[2]}` : "";
  const initialMusicSource = hasUploadedMusic ? "file" : "link";
  const initialCoverSource = hasUploadedMusicCover ? "file" : "link";
  const initialBannerSource = hasCustomBanner ? "custom" : "discord";
  const options = categories.map((category) =>
    `<option value="${category.id}" ${Number(profile?.category_id) === Number(category.id) ? "selected" : ""}>${escapeHtml(category.name)}</option>`).join("");
  const socialRows = profile?.socialLinks.map(rosterSocialRowMarkup).join("") || "";
  const statusLabel = profile?.active === false ? "Oculto da página pública" : "Visível na página pública";
  showModal(`<header class="modal-head roster-editor-head">
      <div><span class="eyebrow">${isEditing ? "ELENCO / PERFIL" : "ELENCO / NOVO PERFIL"}</span>
        <h2 id="roster-editor-title">${isEditing ? "Editar integrante" : "Adicionar integrante"}</h2>
        <p>${isEditing ? "Atualize as informações que aparecem na página pública." : "Siga os dois passos para adicionar alguém ao elenco."}</p>
        <div class="roster-wizard-progress ${isEditing ? "is-complete" : ""}" id="roster-editor-progress"><span id="roster-editor-step">${isEditing ? "Passo 2 de 2 · Perfil" : "Passo 1 de 2 · Escolher conta"}</span><i></i></div></div>
      <button class="icon-button" type="button" data-close-modal aria-label="Fechar">${icon("close")}</button>
    </header>
    <div class="roster-account-picker" id="roster-account-picker" ${isEditing ? "hidden" : ""}>
      <label class="roster-field"><span>1. Escolha um membro do servidor</span>
        <input class="input" id="roster-discord-search" type="search" autocomplete="off" placeholder="Nome, apelido ou ID Discord">
      </label>
      <p class="roster-hint">Digite pelo menos 2 caracteres. A conta é vinculada pelo ID do Discord, não pelo nome.</p>
      <div class="roster-search-feedback" id="roster-search-feedback" role="status" aria-live="polite"></div>
      <div class="roster-search-results" id="roster-search-results"></div>
    </div>
    <div class="roster-selected-account" id="roster-selected-account" ${isEditing ? "" : "hidden"}></div>
    <form id="roster-profile-form" class="roster-profile-form" ${isEditing ? "" : "hidden"}>
      <input type="hidden" name="discordId" value="${escapeHtml(profile?.discord_id || "")}">
      <div class="roster-form-section-title"><span>2. Informações do perfil</span><small>Nome, função e categoria são opcionais.</small></div>
      <div class="roster-basic-fields">
        <label class="roster-field"><span>Nome de exibição <small>Opcional</small></span>
          <input class="input" name="displayName" maxlength="48" value="${escapeHtml(profile?.display_name || "")}" placeholder="${escapeHtml(profile?.discord?.displayName || "Usar apelido do servidor")}">
        </label>
        <label class="roster-field"><span>Função <small>Opcional</small></span>
          <input class="input" name="roleLabel" maxlength="48" value="${escapeHtml(profile?.role_label || "")}" placeholder="${escapeHtml(profile?.discord?.roles?.[0] || "Usar cargo mais alto no Discord")}">
        </label>
        <label class="roster-field"><span>Categoria</span>
          <select class="select" name="categoryId"><option value="">Sem categoria</option>${options}</select>
        </label>
      </div>
      <details class="roster-advanced" ${profile?.bio || profile?.socialLinks?.length ? "open" : ""}>
        <summary>Biografia e redes sociais <span>Opcional</span></summary>
        <div class="roster-advanced-content">
          <label class="roster-field"><span>Biografia</span>
            <textarea class="textarea" name="bio" maxlength="1500" rows="3" placeholder="Uma apresentação curta">${escapeHtml(profile?.bio || "")}</textarea>
            <small>Emojis e símbolos decorativos são removidos ao salvar.</small>
          </label>
          <div class="roster-field"><span>Redes sociais <small>Adicione até 8 links</small></span>
            <div class="roster-social-editor">
              <div class="roster-social-list" id="roster-social-list">${socialRows}</div>
              <p class="roster-social-empty" id="roster-social-empty" ${socialRows ? "hidden" : ""}>Nenhuma rede adicionada.</p>
              <div class="roster-social-footer">
                <button class="button small" type="button" id="roster-social-add">${icon("plus")}Adicionar rede</button>
                <span id="roster-social-count"></span>
              </div>
            </div>
          </div>
          <div class="roster-field roster-order-control"><label for="roster-sort-order">Ordem de exibição</label>
            ${rosterNumberStepper("sortOrder", profile?.sort_order ?? 0, 0, 10000, "ordem de exibição", "roster-sort-order")}
          </div>
        </div>
      </details>
      <section class="roster-music-editor roster-banner-editor" aria-labelledby="roster-banner-heading">
        <div class="roster-music-heading"><div><strong id="roster-banner-heading">Banner do perfil</strong><small>Use o banner pessoal do Discord ou personalize.</small></div></div>
        <div class="roster-audio-source" role="group" aria-label="Origem do banner">
          <button class="roster-audio-source-option ${initialBannerSource === "discord" ? "active" : ""}" type="button" data-banner-source="discord" aria-pressed="${initialBannerSource === "discord"}">Discord</button>
          <button class="roster-audio-source-option ${initialBannerSource === "custom" ? "active" : ""}" type="button" data-banner-source="custom" aria-pressed="${initialBannerSource === "custom"}">Personalizar</button>
        </div>
        <div class="roster-audio-panel" data-banner-panel="discord" ${initialBannerSource !== "discord" ? "hidden" : ""}>
          <p class="roster-hint">Usa o banner pessoal da conta Discord (não o do servidor). Se não houver um, usamos o fundo padrão.</p>
        </div>
        <div class="roster-audio-panel" data-banner-panel="custom" ${initialBannerSource !== "custom" ? "hidden" : ""}>
          <label class="roster-field"><span>Link da imagem <small>Opcional se enviar arquivo</small></span>
            <input class="input" name="bannerUrl" type="url" value="${escapeHtml(hasUploadedBanner ? "" : profile?.banner_url || "")}" placeholder="https://...">
          </label>
          <input class="roster-file-input" type="file" name="bannerFile" accept="image/jpeg,image/png,image/webp">
          <div class="roster-file-picker">
            <button class="button" type="button" id="roster-banner-pick">${icon("file")}Enviar imagem</button>
            <span id="roster-banner-file-name">${hasUploadedBanner ? "Imagem atual mantida" : "JPG, PNG ou WebP"}</span>
            <button class="button small danger" type="button" id="roster-banner-clear" ${hasCustomBanner ? "" : "hidden"}>Remover</button>
          </div>
          <p class="roster-hint">Até 5 MB. Se informar link e arquivo, o arquivo escolhido será usado.</p>
        </div>
      </section>
      <section class="roster-music-editor" aria-labelledby="roster-music-heading">
        <div class="roster-music-heading"><div><strong id="roster-music-heading">Música do perfil</strong><small>Opcional · escolha como adicionar.</small></div></div>
        <div class="roster-audio-source" role="group" aria-label="Origem da música">
          <button class="roster-audio-source-option ${initialMusicSource === "link" ? "active" : ""}" type="button" data-music-source="link" aria-pressed="${initialMusicSource === "link"}">${icon("link")}Link</button>
          <button class="roster-audio-source-option ${initialMusicSource === "file" ? "active" : ""}" type="button" data-music-source="file" aria-pressed="${initialMusicSource === "file"}">${icon("file")}Arquivo</button>
        </div>
        <div class="roster-audio-panel" data-music-panel="link" ${initialMusicSource !== "link" ? "hidden" : ""}>
          <label class="roster-field"><span>Link de áudio ou mensagem Discord</span>
            <input class="input" name="musicUrl" type="url" value="${escapeHtml(discordMusicLink || (hasUploadedMusic ? "" : profile?.music_url || ""))}" placeholder="https://...">
          </label>
          <input type="hidden" name="storedDiscordMusicUrl" value="${escapeHtml(discordMusicParts ? profile.music_url : "")}">
          <div class="roster-link-help"><p class="roster-hint">Use um link direto de áudio ou a mensagem Discord com o anexo. O bot precisa ler o canal; o link da mensagem também renova URLs de anexo expiradas. Links de páginas como YouTube/Spotify não são reproduzíveis aqui.</p>
            <button class="button small danger" type="button" id="roster-music-link-clear" ${profile?.music_url ? "" : "hidden"}>Remover música</button></div>
        </div>
        <div class="roster-audio-panel" data-music-panel="file" ${initialMusicSource !== "file" ? "hidden" : ""}>
          <input class="roster-file-input" type="file" name="musicFile" accept=".mp3,.m4a,.aac,.ogg,.wav,.webm,.flac,audio/mpeg,audio/mp4,audio/aac,audio/ogg,audio/wav,audio/webm,audio/flac">
          <div class="roster-file-picker">
            <button class="button" type="button" id="roster-music-pick">${icon("file")}Escolher arquivo</button>
            <span id="roster-music-file-name">${hasUploadedMusic ? "Arquivo atual mantido" : "Nenhum arquivo selecionado"}</span>
            <button class="button small danger" type="button" id="roster-music-clear" ${profile?.music_url ? "" : "hidden"}>Remover</button>
          </div>
          <p class="roster-hint">MP3, M4A, AAC, OGG, WAV, WebM ou FLAC · até 20 MB.</p>
        </div>
        <div class="roster-music-fields">
          <label class="roster-field"><span>Título</span><input class="input" name="musicTitle" maxlength="100" value="${escapeHtml(profile?.music_title || "")}" placeholder="Nome da música"></label>
          <label class="roster-field"><span>Artista</span><input class="input" name="musicArtist" maxlength="100" value="${escapeHtml(profile?.music_artist || "")}" placeholder="Nome do artista"></label>
        </div>
        <div class="roster-cover-editor">
          <span class="roster-cover-label">Imagem da música</span>
          <div class="roster-audio-source" role="group" aria-label="Origem da imagem da música">
            <button class="roster-audio-source-option ${initialCoverSource === "link" ? "active" : ""}" type="button" data-cover-source="link" aria-pressed="${initialCoverSource === "link"}">${icon("link")}Link</button>
            <button class="roster-audio-source-option ${initialCoverSource === "file" ? "active" : ""}" type="button" data-cover-source="file" aria-pressed="${initialCoverSource === "file"}">${icon("file")}Arquivo</button>
          </div>
          <div class="roster-audio-panel" data-cover-panel="link" ${initialCoverSource !== "link" ? "hidden" : ""}>
            <label class="roster-field"><span>Link da capa <small>HTTPS</small></span>
              <input class="input" name="musicCover" type="url" value="${escapeHtml(hasUploadedMusicCover ? "" : profile?.music_cover || "")}" placeholder="https://...">
            </label>
            <button class="button small danger roster-image-clear" type="button" id="roster-cover-link-clear" ${profile?.music_cover ? "" : "hidden"}>Remover capa</button>
          </div>
          <div class="roster-audio-panel" data-cover-panel="file" ${initialCoverSource !== "file" ? "hidden" : ""}>
            <input class="roster-file-input" type="file" name="musicCoverFile" accept="image/jpeg,image/png,image/webp">
            <div class="roster-file-picker">
              <button class="button" type="button" id="roster-cover-pick">${icon("file")}Enviar capa</button>
              <span id="roster-cover-file-name">${hasUploadedMusicCover ? "Imagem atual mantida" : "JPG, PNG ou WebP"}</span>
              <button class="button small danger" type="button" id="roster-cover-clear" ${profile?.music_cover ? "" : "hidden"}>Remover</button>
            </div>
            <p class="roster-hint">Até 5 MB.</p>
          </div>
        </div>
        <p class="roster-hint">A música só toca quando o visitante clicar em reproduzir.</p>
      </section>
      <footer class="roster-editor-footer">
        <label class="roster-visibility"><input type="checkbox" name="active" ${profile?.active === false ? "" : "checked"}><span>${statusLabel}</span></label>
        <div><button class="button" type="button" data-close-modal>Cancelar</button>
          <button class="button primary" type="submit">${isEditing ? "Salvar alterações" : "Adicionar ao elenco"}</button></div>
      </footer>
    </form>`);
  const modal = document.querySelector(".modal-backdrop .modal");
  modal?.classList.add("roster-editor-modal");
  modal?.setAttribute("aria-labelledby", "roster-editor-title");
  bindRosterNumberSteppers(modal);
  const picker = document.querySelector("#roster-account-picker");
  const selectedHolder = document.querySelector("#roster-selected-account");
  const form = document.querySelector("#roster-profile-form");
  const feedback = document.querySelector("#roster-search-feedback");
  const results = document.querySelector("#roster-search-results");
  const musicFileInput = form.elements.musicFile;
  const musicCoverFileInput = form.elements.musicCoverFile;
  const bannerFileInput = form.elements.bannerFile;
  const musicFileName = document.querySelector("#roster-music-file-name");
  const musicCoverFileName = document.querySelector("#roster-cover-file-name");
  const bannerFileName = document.querySelector("#roster-banner-file-name");
  const musicClearButton = document.querySelector("#roster-music-clear");
  const musicCoverClearButton = document.querySelector("#roster-cover-clear");
  const bannerClearButton = document.querySelector("#roster-banner-clear");
  const musicLinkInput = form.elements.musicUrl;
  const musicCoverLinkInput = form.elements.musicCover;
  const bannerLinkInput = form.elements.bannerUrl;
  const musicLinkClearButton = document.querySelector("#roster-music-link-clear");
  const musicCoverLinkClearButton = document.querySelector("#roster-cover-link-clear");
  const socialList = document.querySelector("#roster-social-list");
  const socialAddButton = document.querySelector("#roster-social-add");
  const socialCount = document.querySelector("#roster-social-count");
  const socialEmpty = document.querySelector("#roster-social-empty");
  const progress = document.querySelector("#roster-editor-progress");
  let removedExistingAudio = false;
  let removedExistingCover = false;
  let removedExistingBanner = false;
  form.dataset.musicSource = initialMusicSource;
  form.dataset.coverSource = initialCoverSource;
  form.dataset.bannerSource = initialBannerSource;
  const displayAccount = (member, changeable) => {
    selectedHolder.innerHTML = `<div class="roster-selected-person">${avatar(member.avatar, member.displayName || member.username)}
      <span><strong>${escapeHtml(member.displayName || member.username)}</strong><small>${escapeHtml(member.username)} · ${escapeHtml(member.id)}</small></span></div>
      ${changeable ? '<button class="button small" type="button" id="roster-change-account">Trocar conta</button>' : '<span class="badge green">Conta vinculada</span>'}`;
    selectedHolder.hidden = false;
    form.elements.discordId.value = member.id;
    document.querySelector("#roster-editor-step").textContent = "Passo 2 de 2 · Perfil";
    progress.classList.add("is-complete");
  };
  if (isEditing) {
    displayAccount({
      id: profile.discord_id,
      displayName: profile.discord.displayName,
      username: profile.discord.username,
      avatar: profile.discord.avatar,
    }, false);
  }
  const changeAccount = () => {
    selectedHolder.hidden = true;
    picker.hidden = false;
    form.hidden = true;
    document.querySelector("#roster-editor-step").textContent = "Passo 1 de 2 · Escolher conta";
    progress.classList.remove("is-complete");
    document.querySelector("#roster-discord-search").focus();
  };
  const saveButton = form.querySelector('[type="submit"]');
  const updateSocialEditor = () => {
    const rowCount = socialList.querySelectorAll("[data-roster-social-row]").length;
    socialCount.textContent = `${rowCount}/8`;
    socialAddButton.disabled = rowCount >= 8;
    socialEmpty.hidden = rowCount > 0;
  };
  socialList.addEventListener("click", (event) => {
    if (!event.target.closest("[data-social-remove]")) return;
    event.target.closest("[data-roster-social-row]").remove();
    updateSocialEditor();
  });
  socialList.addEventListener("change", (event) => {
    if (!event.target.matches("[data-social-platform]")) return;
    const row = event.target.closest("[data-roster-social-row]");
    const platform = rosterSocialPlatforms.find((item) => item.id === event.target.value);
    const customLabel = row.querySelector("[data-social-label]");
    customLabel.hidden = platform.id !== "other";
    row.querySelector("[data-social-url]").placeholder = platform.placeholder;
    if (!customLabel.hidden) customLabel.focus();
  });
  socialAddButton.addEventListener("click", () => {
    if (socialList.querySelectorAll("[data-roster-social-row]").length >= 8) return;
    socialList.insertAdjacentHTML("beforeend", rosterSocialRowMarkup());
    updateSocialEditor();
    socialList.lastElementChild.querySelector("[data-social-url]").focus();
  });
  updateSocialEditor();
  selectedHolder.addEventListener("click", (event) => {
    if (event.target.closest("#roster-change-account")) changeAccount();
  });
  const bindSourceSelector = (source) => {
    modal.querySelectorAll(`[data-${source}-source]`).forEach((button) => {
      button.addEventListener("click", () => {
        const selectedSource = button.dataset[`${source}Source`];
        form.dataset[`${source}Source`] = selectedSource;
        modal.querySelectorAll(`[data-${source}-source]`).forEach((option) => {
          const selected = option === button;
          option.classList.toggle("active", selected);
          option.setAttribute("aria-pressed", String(selected));
        });
        modal.querySelectorAll(`[data-${source}-panel]`).forEach((panel) => {
          panel.hidden = panel.dataset[`${source}Panel`] !== selectedSource;
        });
      });
    });
  };
  bindSourceSelector("music");
  bindSourceSelector("cover");
  bindSourceSelector("banner");
  document.querySelector("#roster-music-pick").addEventListener("click", () => musicFileInput.click());
  document.querySelector("#roster-cover-pick").addEventListener("click", () => musicCoverFileInput.click());
  document.querySelector("#roster-banner-pick").addEventListener("click", () => bannerFileInput.click());
  musicFileInput.addEventListener("change", () => {
    const file = musicFileInput.files[0];
    if (file) {
      removedExistingAudio = false;
      musicFileName.textContent = file.name;
      musicClearButton.hidden = false;
      return;
    }
    musicFileName.textContent = hasUploadedMusic ? "Arquivo atual mantido" : "Nenhum arquivo selecionado";
  });
  musicClearButton.addEventListener("click", () => {
    musicFileInput.value = "";
    musicLinkInput.value = "";
    form.elements.storedDiscordMusicUrl.value = "";
    removedExistingAudio = true;
    musicFileName.textContent = "Nenhum arquivo selecionado";
    musicClearButton.hidden = true;
  });
  musicCoverFileInput.addEventListener("change", () => {
    const file = musicCoverFileInput.files[0];
    if (file) {
      removedExistingCover = false;
      musicCoverFileName.textContent = file.name;
      musicCoverClearButton.hidden = false;
      return;
    }
    musicCoverFileName.textContent = hasUploadedMusicCover ? "Imagem atual mantida" : "JPG, PNG ou WebP";
  });
  const clearMusicCover = () => {
    musicCoverFileInput.value = "";
    musicCoverLinkInput.value = "";
    removedExistingCover = true;
    musicCoverFileName.textContent = "JPG, PNG ou WebP";
    musicCoverClearButton.hidden = true;
    musicCoverLinkClearButton.hidden = true;
  };
  musicCoverClearButton.addEventListener("click", clearMusicCover);
  musicCoverLinkInput.addEventListener("input", () => {
    if (musicCoverLinkInput.value.trim()) removedExistingCover = false;
    else if (profile?.music_cover) removedExistingCover = true;
    musicCoverLinkClearButton.hidden = !musicCoverLinkInput.value.trim();
  });
  musicCoverLinkClearButton.addEventListener("click", clearMusicCover);
  bannerFileInput.addEventListener("change", () => {
    const file = bannerFileInput.files[0];
    if (file) {
      removedExistingBanner = false;
      bannerFileName.textContent = file.name;
      bannerClearButton.hidden = false;
      return;
    }
    bannerFileName.textContent = hasUploadedBanner ? "Imagem atual mantida" : "JPG, PNG ou WebP";
  });
  bannerLinkInput.addEventListener("input", () => {
    if (bannerLinkInput.value.trim()) removedExistingBanner = false;
    else if (hasCustomBanner) removedExistingBanner = true;
    bannerClearButton.hidden = !bannerLinkInput.value.trim() && !hasCustomBanner;
  });
  bannerClearButton.addEventListener("click", () => {
    bannerFileInput.value = "";
    bannerLinkInput.value = "";
    removedExistingBanner = true;
    bannerFileName.textContent = "JPG, PNG ou WebP";
    bannerClearButton.hidden = true;
  });
  musicLinkInput.addEventListener("input", () => {
    if (musicLinkInput.value.trim() !== discordMusicLink) form.elements.storedDiscordMusicUrl.value = "";
    musicLinkClearButton.hidden = !musicLinkInput.value.trim() && !form.elements.storedDiscordMusicUrl.value;
  });
  musicLinkClearButton.addEventListener("click", () => {
    musicLinkInput.value = "";
    form.elements.storedDiscordMusicUrl.value = "";
    musicLinkClearButton.hidden = true;
  });
  document.querySelector("#roster-discord-search")?.addEventListener("input", (event) => {
    const query = event.currentTarget.value.trim();
    clearTimeout(state.rosterSearchTimer);
    results.innerHTML = "";
    if (query.length < 2) {
      feedback.textContent = "Digite pelo menos 2 caracteres.";
      feedback.className = "roster-search-feedback";
      return;
    }
    feedback.textContent = "Buscando no servidor…";
    feedback.className = "roster-search-feedback loading";
    state.rosterSearchTimer = window.setTimeout(async () => {
      if (!document.querySelector("#roster-search-results")) return;
      try {
        const { members } = await api(`/api/roster/discord-members?q=${encodeURIComponent(query)}`);
        if (!document.querySelector("#roster-search-results")) return;
        if (document.querySelector("#roster-discord-search")?.value.trim() !== query) return;
        if (!members.length) {
          feedback.textContent = "Nenhum integrante encontrado.";
          feedback.className = "roster-search-feedback";
          return;
        }
        feedback.textContent = "";
        feedback.className = "roster-search-feedback";
        results.innerHTML = members.map((member) => `<button class="roster-search-result" type="button" data-roster-member="${escapeHtml(member.id)}">
          ${avatar(member.avatar, member.displayName)}<span><strong>${escapeHtml(member.displayName)}</strong><small>${escapeHtml(member.username)} · ${escapeHtml(member.id)}</small></span>${icon("chevron")}
        </button>`).join("");
        results.querySelectorAll("[data-roster-member]").forEach((button) => button.addEventListener("click", () => {
          const member = members.find((item) => item.id === button.dataset.rosterMember);
          if (!member) return;
          displayAccount(member, true);
          picker.hidden = true;
          form.hidden = false;
          form.elements.displayName.focus();
        }));
      } catch (error) {
        if (!document.querySelector("#roster-search-results")
          || document.querySelector("#roster-discord-search")?.value.trim() !== query) return;
        feedback.textContent = error.message;
        feedback.className = "roster-search-feedback error";
      }
    }, 350);
  });
  form.addEventListener("change", (event) => {
    if (event.target.name === "active") {
      form.querySelector(".roster-visibility span").textContent = event.target.checked
        ? "Visível na página pública" : "Oculto da página pública";
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form).entries());
    const socialLinks = [...socialList.querySelectorAll("[data-roster-social-row]")].flatMap((row) => {
      const url = row.querySelector("[data-social-url]").value.trim();
      if (!url) return [];
      const platform = rosterSocialPlatforms.find((item) =>
        item.id === row.querySelector("[data-social-platform]").value);
      const label = platform.id === "other"
        ? row.querySelector("[data-social-label]").value.trim() : platform.label;
      return [{ label, url }];
    });
    if (socialLinks.some((link) => !link.label)) {
      return toast("Informe o nome da rede social escolhida como “Outra rede”.", "error");
    }
    const selectedMusicFile = form.dataset.musicSource === "file" ? musicFileInput.files[0] : null;
    const selectedCoverFile = form.dataset.coverSource === "file" ? musicCoverFileInput.files[0] : null;
    const selectedBannerFile = form.dataset.bannerSource === "custom" ? bannerFileInput.files[0] : null;
    const enteredMusicLink = fields.musicUrl.trim();
    const musicUrl = form.dataset.musicSource === "link"
      ? fields.storedDiscordMusicUrl && enteredMusicLink === discordMusicLink
        ? fields.storedDiscordMusicUrl : enteredMusicLink
      : selectedMusicFile ? "" : hasUploadedMusic && !removedExistingAudio ? profile.music_url : "";
    const musicCover = form.dataset.coverSource === "link"
      ? fields.musicCover.trim() || (!removedExistingCover ? profile?.music_cover || "" : "")
      : selectedCoverFile ? "" : !removedExistingCover ? profile?.music_cover || "" : "";
    const bannerUrl = form.dataset.bannerSource === "custom"
      ? fields.bannerUrl.trim() || (hasCustomBanner && !removedExistingBanner ? profile.banner_url : "")
      : "";
    if ((selectedMusicFile || musicUrl) && (!fields.musicTitle.trim() || !fields.musicArtist.trim())) {
      return toast("Preencha o título e o artista para adicionar a música.", "error");
    }
    saveButton.disabled = true;
    saveButton.textContent = "Salvando…";
    try {
      const profileData = {
        discordId: fields.discordId,
        displayName: fields.displayName,
        roleLabel: fields.roleLabel,
        categoryId: fields.categoryId,
        bio: fields.bio,
        socialLinks,
        musicTitle: fields.musicTitle,
        musicArtist: fields.musicArtist,
        musicUrl,
        musicCover,
        bannerUrl,
        sortOrder: Number(fields.sortOrder || 0),
        active: form.elements.active.checked,
      };
      let body = profileData;
      if (selectedMusicFile || selectedCoverFile || selectedBannerFile) {
        body = new FormData();
        Object.entries(profileData).forEach(([key, value]) => {
          body.append(key, key === "socialLinks" ? JSON.stringify(value) : String(value ?? ""));
        });
        if (selectedMusicFile) body.append("musicFile", selectedMusicFile);
        if (selectedCoverFile) body.append("musicCoverFile", selectedCoverFile);
        if (selectedBannerFile) body.append("bannerFile", selectedBannerFile);
      }
      await api("/api/roster/members", {
        method: "POST",
        body,
      });
      closeModal();
      toast(isEditing ? "Perfil atualizado." : "Integrante adicionado ao elenco.");
      await renderRosterAdmin();
    } catch (error) {
      toast(error.message, "error");
      saveButton.disabled = false;
      saveButton.textContent = isEditing ? "Salvar alterações" : "Adicionar ao elenco";
    }
  });
}

function renderLogs(mode = "all") {
  const heading = pageHeading(state.page);
  const options = `<option value="">Todas as ações</option><option value="ban">Banimento</option><option value="unban">Desbanimento</option><option value="kick">Expulsão</option><option value="timeout">Timeout</option><option value="untimeout">Timeout removido</option><option value="timeout_expired">Timeout encerrado</option><option value="timeout_removed_external">Timeout removido fora do painel</option><option value="warn">Advertência</option><option value="unwarn">Advertência removida</option><option value="role_change">Alteração de cargo</option><option value="role_permissions_change">Permissão alterada</option><option value="server_settings_change">Configuração alterada</option><option value="roster_category_updated">Categoria do elenco atualizada</option><option value="roster_category_deleted">Categoria do elenco removida</option><option value="roster_profile_updated">Perfil do elenco atualizado</option><option value="roster_profile_deleted">Perfil do elenco removido</option><option value="member_join">Entrada de membro</option><option value="member_leave">Saída de membro</option><option value="member_note">Observação interna</option><option value="ticket_open">Atendimento aberto</option><option value="ticket_claim">Atendimento assumido</option><option value="ticket_close">Atendimento encerrado</option><option value="ticket_reopen">Atendimento reaberto</option><option value="ticket_note">Nota no atendimento</option><option value="appeal_submitted">Apelação enviada</option><option value="appeal_decision">Decisão de apelação</option><option value="appeal_assigned">Atribuição de apelação</option><option value="appeal_note">Nota interna de apelação</option><option value="appeal_reversal">Reversão de punição</option><option value="report_submitted">Denúncia enviada</option><option value="report_message">Mensagem em denúncia</option><option value="report_decision">Decisão de denúncia</option><option value="stream_schedule_created">Sala agendada</option><option value="stream_schedule_cancelled">Agendamento cancelado</option><option value="stream_schedule_live">Sala publicada</option>`;
  const unban = mode === "punishments" && hasPermission("moderation.ban") ? `<button class="button" id="unban-button">${icon("check")}Desbanir por ID</button>` : "";
  document.querySelector("#page-content").innerHTML = `${pageHeading(state.page, unban)}<form class="toolbar" id="log-filters"><select class="select" name="action" aria-label="Tipo de ação">${options}</select><input class="input" name="actor" placeholder="ID do responsável"><input class="input" name="target" placeholder="ID do membro"><input class="input" type="date" name="from" aria-label="Data inicial"><input class="input" type="date" name="to" aria-label="Data final"><button class="button primary" type="submit">${icon("search")}Filtrar</button></form><div class="table-wrap" id="log-results"><div class="loading-lines"><span></span><span></span><span></span></div></div>`;
  const form = document.querySelector("#log-filters");
  if (mode === "punishments") form.elements.action.value = "";
  if (mode === "warnings") return renderWarnings();
  document.querySelector("#unban-button")?.addEventListener("click", openUnbanModal);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    fetchLogs(new FormData(form));
  });
  fetchLogs(new FormData(form));
}

async function fetchLogs(formData) {
  try {
    const params = new URLSearchParams();
    for (const [key, value] of formData.entries()) if (value) params.set(key, value);
    if (state.page === "punishments") params.set("scope", "moderation");
    const data = await api(`/api/logs?${params.toString()}`);
    const holder = document.querySelector("#log-results");
    if (!holder) return;
    state.logs = data.logs;
    if (!data.logs.length) {
      holder.innerHTML = emptyState("Nenhum registro encontrado", "Tente ajustar os filtros ou aguarde novas ações.", "history");
      return;
    }
    holder.innerHTML = `<table><thead><tr><th>Ação</th><th>Responsável</th><th>Membro</th><th>Motivo</th><th>Data</th></tr></thead><tbody>${data.logs.map((log) => `<tr><td><span class="badge ${log.action === "ban" || log.action === "kick" ? "red" : log.action === "warn" ? "amber" : "purple"}">${escapeHtml(log.action)}</span></td><td>${escapeHtml(log.actor_tag)}<span class="subtle-copy"><br>${escapeHtml(log.actor_id)}</span></td><td><strong>${escapeHtml(log.target_tag)}</strong><span class="subtle-copy"><br>${escapeHtml(log.target_id)}</span></td><td>${escapeHtml(log.reason)}${log.duration_ms ? `<br><span class="subtle-copy">${Math.round(log.duration_ms / 60000)} min</span>` : ""}</td><td>${formatDate(log.created_at)}</td></tr>`).join("")}</tbody></table>`;
  } catch (error) {
    toast(error.message, "error");
  }
}

async function renderWarnings() {
  const holder = document.querySelector("#log-results");
  if (!holder) return;
  try {
    const { warnings } = await api("/api/warnings");
    if (!warnings.length) {
      holder.innerHTML = emptyState("Sem advertências ativas", "As advertências ativas aparecerão nesta lista.", "alert");
      return;
    }
    holder.innerHTML = `<table><thead><tr><th>Membro</th><th>Responsável</th><th>Motivo</th><th>Data</th><th></th></tr></thead><tbody>${warnings.map((warning) => `<tr><td><strong>${escapeHtml(warning.target_tag)}</strong><span class="subtle-copy"><br>${escapeHtml(warning.target_id)}</span></td><td>${escapeHtml(warning.actor_tag)}</td><td>${escapeHtml(warning.reason)}</td><td>${formatDate(warning.created_at)}</td><td>${hasPermission("moderation.warn") ? `<button class="button small" data-unwarn="${warning.id}" data-target="${escapeHtml(warning.target_id)}">Remover</button>` : ""}</td></tr>`).join("")}</tbody></table>`;
    holder.querySelectorAll("[data-unwarn]").forEach((button) => button.addEventListener("click", () => openUnwarnModal(button.dataset.target, button.dataset.unwarn)));
  } catch (error) { toast(error.message, "error"); }
}

async function renderStaff() {
  const data = await api("/api/staff");
  const summary = data.summary || { members: 0, online: 0, unknownPresence: 0 };
  const statusLabels = {
    online: ["Online", "online"],
    idle: ["Ausente", "idle"],
    dnd: ["Ocupado", "dnd"],
    offline: ["Offline", "offline"],
    unknown: ["Sem presença", "unknown"],
  };
  const cards = data.roles.map((role) => {
    const color = /^#[\da-f]{6}$/i.test(role.color || "") ? role.color : "#786b89";
    const members = role.members.map((person) => {
      const [statusLabel, statusClass] = statusLabels[person.status] || statusLabels.unknown;
      const displayName = person.globalName || person.username;
      return `<article class="staff-member" data-status="${statusClass}" data-search="${escapeHtml(`${displayName} ${person.username} ${person.id}`.toLowerCase())}">
        ${avatar(person.avatar, displayName, "staff-avatar")}
        <div class="staff-member-copy"><strong>${escapeHtml(displayName)}</strong><span>@${escapeHtml(person.username)}</span></div>
        <span class="staff-presence ${statusClass}"><i></i>${statusLabel}</span>
        ${hasPermission("members.read") ? `<button class="staff-profile-link" type="button" data-staff-profile="${escapeHtml(person.id)}" aria-label="Abrir perfil de ${escapeHtml(displayName)}" title="Ver perfil">${icon("arrow")}</button>` : ""}
      </article>`;
    }).join("");
    const permissionLabels = role.permissions.includes("*")
      ? ["Acesso total"]
      : role.permissions.map((permission) => permissionNames[permission] || permission);
    const permissionBadges = permissionLabels.slice(0, 4)
      .map((permission) => `<span class="badge">${escapeHtml(permission)}</span>`).join("");
    const morePermissions = permissionLabels.length > 4
      ? `<span class="badge">+${permissionLabels.length - 4}</span>`
      : "";
    return `<article class="card role-card" style="--role-color:${color}" data-staff-role>
      <header class="role-head">
        <div class="role-title"><span class="role-color-mark"></span><div><h2>${escapeHtml(role.name)}</h2><p>Nível ${role.rank} · ${role.memberCount ?? role.members.length} integrantes</p></div></div>
        <span class="role-online-count"><i></i>${role.onlineCount || 0} online</span>
      </header>
      <div class="staff-roster">${members || '<p class="staff-empty">Nenhum integrante deste cargo foi sincronizado.</p>'}</div>
      <footer class="role-permissions">${permissionBadges}${morePermissions}</footer>
    </article>`;
  }).join("");
  const activeTab = (filter, label, count) => `<button class="staff-tab ${state.staffFilter === filter ? "active" : ""}" type="button" data-staff-tab="${filter}">${label}<span>${formatNumber(count)}</span></button>`;
  document.querySelector("#page-content").innerHTML = `${pageHeading("staff", hasPermission("roles.manage") ? `<button class="button" data-go="roles">${icon("shield")}Cargos e permissões</button>` : "")}
    <div class="staff-summary-grid">
      <article class="card staff-summary-card"><span>Integrantes da equipe</span><strong>${formatNumber(summary.members)}</strong><small>Contagem sem duplicar cargos</small></article>
      <article class="card staff-summary-card"><span>Presentes agora</span><strong>${formatNumber(summary.online)}</strong><small>Online, ausentes ou ocupados</small></article>
      <article class="card staff-summary-card"><span>Cargos na hierarquia</span><strong>${formatNumber(data.roles.length)}</strong><small>Ordenados pelo nível de acesso</small></article>
    </div>
    <section class="staff-directory">
      <header class="staff-directory-head"><div><h2>Equipe por cargo</h2><p>Perfis e presença sincronizados com o Discord.</p></div><label class="input-wrap">${icon("search", "icon")}<input class="input" type="search" id="staff-search" placeholder="Buscar staff por nome ou ID" value="${escapeHtml(state.staffSearch)}" autocomplete="off"></label></header>
      <div class="staff-filter-tabs" role="tablist" aria-label="Filtrar equipe">
        ${activeTab("all", "Todos", summary.members)}
        ${activeTab("online", "Ativos", summary.online)}
        ${activeTab("offline", "Offline", summary.offline || 0)}
        ${activeTab("unknown", "Sem presença", summary.unknownPresence)}
      </div>
      <div class="staff-grid">${cards || emptyState("Sem cargos cadastrados", "Adicione cargos autorizados em Cargos e permissões.", "users")}</div>
      <p class="staff-no-results" hidden>Nenhum integrante corresponde aos filtros.</p>
    </section>`;
  document.querySelector("#staff-search").addEventListener("input", (event) => {
    state.staffSearch = event.currentTarget.value;
    filterStaffDirectory();
  });
  document.querySelectorAll("[data-staff-tab]").forEach((button) => button.addEventListener("click", () => {
    state.staffFilter = button.dataset.staffTab;
    document.querySelectorAll("[data-staff-tab]").forEach((tab) => tab.classList.toggle("active", tab === button));
    filterStaffDirectory();
  }));
  document.querySelectorAll("[data-staff-profile]").forEach((button) => button.addEventListener("click", () => openProfile(button.dataset.staffProfile)));
  filterStaffDirectory();
}

function filterStaffDirectory() {
  const query = state.staffSearch.trim().toLowerCase();
  let visibleMembers = 0;
  document.querySelectorAll("[data-staff-role]").forEach((role) => {
    const members = [...role.querySelectorAll(".staff-member")];
    let visibleInRole = 0;
    for (const member of members) {
      const matchesSearch = !query || member.dataset.search.includes(query);
      const matchesStatus = state.staffFilter === "all"
        || (state.staffFilter === "online" && ["online", "idle", "dnd"].includes(member.dataset.status))
        || member.dataset.status === state.staffFilter;
      const visible = matchesSearch && matchesStatus;
      member.hidden = !visible;
      if (visible) visibleInRole += 1;
    }
    role.hidden = members.length > 0 && visibleInRole === 0;
    visibleMembers += visibleInRole;
  });
  const empty = document.querySelector(".staff-no-results");
  if (empty) empty.hidden = visibleMembers > 0 || !document.querySelector("[data-staff-role]");
}

async function renderRoles() {
  const data = await api("/api/roles");
  document.querySelector("#page-content").innerHTML = `${pageHeading("roles")}<section class="card role-toolbar"><div><h2>Autorizar um cargo</h2><p>Cadastre pelo ID do Discord e escolha o que ele pode acessar no painel.</p></div><button class="button primary" data-add-role>Adicionar por ID</button></section><div class="table-wrap"><table><thead><tr><th>Cargo</th><th>Nível</th><th>Permissões</th><th>Integrantes em cache</th><th></th></tr></thead><tbody>${data.roles.map((role) => `<tr><td><strong>${escapeHtml(role.name)}</strong><span class="subtle-copy"><br>${escapeHtml(role.id)}</span></td><td>${role.rank}</td><td>${role.permissions.includes("*") ? '<span class="badge purple">Acesso total</span>' : `<span class="badge">${role.permissions.length} permissões</span>`}</td><td>${role.memberCount}</td><td><button class="button small" data-edit-role="${escapeHtml(role.id)}">Editar permissões</button></td></tr>`).join("") || `<tr><td colspan="5">${emptyState("Nenhum cargo gerenciado", "Adicione um cargo pelo ID para liberar acesso ao painel.", "shield")}</td></tr>`}</tbody></table></div><p class="subtle-copy role-hierarchy-note">Você só pode editar cargos com nível inferior ao seu. O nível configurado nunca pode alcançar ou ultrapassar sua autoridade atual.</p>`;
  document.querySelector("[data-add-role]").addEventListener("click", () => openRoleModal(null, data.knownPermissions));
  document.querySelectorAll("[data-edit-role]").forEach((button) => button.addEventListener("click", () => openRoleModal(
    data.roles.find((role) => role.id === button.dataset.editRole),
    data.knownPermissions,
  )));
}

function openRoleModal(role, knownPermissions = Object.keys(permissionNames)) {
  const isNewRole = !role;
  const roleData = role || { id: "", name: "novo cargo", rank: 0, permissions: ["site.access"] };
  const permissionChecks = (entries) => entries.map(([key, label]) => `<label class="permission-option"><input type="checkbox" name="permission" value="${key}" ${roleData.permissions.includes("*") || roleData.permissions.includes(key) ? "checked" : ""}>${escapeHtml(label)}</label>`).join("");
  const permissionEntries = knownPermissions.map((key) => [key, permissionNames[key] || key]);
  const generalPermissions = permissionEntries.filter(([key]) => !key.startsWith("streams.") && !key.startsWith("appeals."));
  const appealPermissions = permissionEntries.filter(([key]) => key.startsWith("appeals."));
  const streamPermissions = permissionEntries.filter(([key]) => key.startsWith("streams."));
  const roleIdField = isNewRole
    ? '<div class="field"><label for="role-id">ID do cargo Discord</label><input class="input" id="role-id" name="roleId" type="text" inputmode="numeric" minlength="17" maxlength="20" pattern="[0-9]{17,20}" autocomplete="off" placeholder="Ex.: 123456789012345678" required><small>Copie o ID do cargo no Discord com o Modo Desenvolvedor ativado.</small></div>'
    : "";
  showModal(`<div class="modal-head"><div><h2>${isNewRole ? "Adicionar cargo por ID" : `Editar ${escapeHtml(roleData.name)}`}</h2><p>Defina os acessos deste cargo. As permissões também são validadas no backend e respeitam seu nível hierárquico.</p></div><button class="icon-button" data-close-modal aria-label="Fechar">${icon("close")}</button></div><form id="role-form">${roleIdField}<div class="field"><label for="role-rank">Nível hierárquico</label><input class="input" id="role-rank" name="rank" type="number" min="0" max="${Math.max(0, state.user.rank - 1)}" value="${roleData.rank}" required></div><div class="role-permission-list"><section class="permission-group"><h3>Painel, equipe e moderação</h3><div class="permission-group-options">${permissionChecks(generalPermissions)}</div></section><section class="permission-group"><h3>Apelações</h3><p>Controle a revisão, atribuição, notas privadas e reversão de punições aceitas.</p><div class="permission-group-options">${permissionChecks(appealPermissions)}</div></section><section class="permission-group"><h3>Salas e transmissões</h3><p>Gerencie salas sem conceder acesso às outras áreas administrativas.</p><div class="permission-group-options">${permissionChecks(streamPermissions)}</div></section></div><div class="modal-foot"><button class="button" type="button" data-close-modal>Cancelar</button><button class="button primary" type="submit">${isNewRole ? "Adicionar cargo" : "Salvar alterações"}</button></div></form>`);
  document.querySelector("#role-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const permissions = form.getAll("permission");
    try {
      const payload = { rank: Number(form.get("rank")), permissions };
      if (isNewRole) payload.roleId = String(form.get("roleId")).trim();
      await api(isNewRole ? "/api/roles" : `/api/roles/${encodeURIComponent(roleData.id)}`, {
        method: isNewRole ? "POST" : "PATCH",
        body: JSON.stringify(payload),
      });
      closeModal();
      toast(isNewRole ? "Cargo autorizado no painel." : "Permissões do cargo atualizadas.");
      renderRoles();
    } catch (error) { toast(error.message, "error"); }
  });
}

function ticketStatusLabel(ticket) {
  if (ticket.status === "closed") return "Encerrado";
  if (ticket.conversation_status === "resolved") return "Aguardando avaliação";
  return ({
    waiting_staff: "Aguardando equipe",
    waiting_member: "Aguardando membro",
  })[ticket.conversation_status] || "Em andamento";
}

function ticketQueueItem(ticket, categories, selected) {
  const category = categories.find((item) => item.id === ticket.category)?.name || ticket.category;
  const priority = ticket.priority === "urgent" ? "Urgente" : ticket.priority === "high" ? "Alta" : "Normal";
  const statusClass = ticket.status === "closed" ? "" : ticket.conversation_status === "waiting_staff" ? "amber" : "green";
  return `<button type="button" class="ticket-queue-item ${selected ? "active" : ""}" data-ticket-select="${ticket.id}" aria-pressed="${selected}">
    <span class="ticket-queue-item-top"><strong>#${ticket.id} · ${escapeHtml(ticket.subject)}</strong><span class="badge ${statusClass}">${ticketStatusLabel(ticket)}</span></span>
    <span class="ticket-queue-requester">${escapeHtml(ticket.requester_tag)}${ticket.assignee_tag ? ` · ${escapeHtml(ticket.assignee_tag)}` : ""}</span>
    <span class="ticket-queue-item-bottom"><span>${escapeHtml(category)} · ${priority}</span><time>${formatDate(ticket.updated_at)}</time></span>
  </button>`;
}

function ticketChatMessageMarkup(message) {
  return `<div class="report-chat-row ${message.authorId === state.user.id ? "own" : ""}" data-ticket-message-id="${escapeHtml(message.id)}">
      <span class="report-chat-avatar ${message.authorId === state.user.id ? "staff" : "reporter"}">${escapeHtml(String(message.author || "?").slice(0, 2).toUpperCase())}</span>
      <article class="report-message"><header><strong>${escapeHtml(message.author || "Membro")}<span>${message.authorType === "staff" ? "Equipe" : message.authorId === state.user.id ? "Você" : escapeHtml(message.authorId || "Discord")}</span></strong><time>${formatDate(message.createdAt)}</time></header>
        ${message.content ? `<p class="ticket-message">${escapeHtml(message.content).replace(/\n/g, "<br>")}</p>` : ""}
        ${message.attachments?.length ? `<div class="report-attachment-grid">${message.attachments.map(ticketAttachmentMarkup).join("")}</div>` : ""}
      </article>
    </div>`;
}

function ticketChatHistoryMarkup(detail) {
  const { messages, transcriptExpired } = detail;
  return messages.length
    ? messages.map(ticketChatMessageMarkup).join("")
    : `<div class="ticket-chat-empty ticket-chat-empty-inline"><strong>${transcriptExpired ? "A transcrição expirou" : "Conversa iniciada"}</strong><p>${transcriptExpired ? "A cópia desta conversa expirou conforme a retenção configurada." : "Envie uma mensagem para começar a conversa."}</p></div>`;
}

function ticketChatMarkup(detail, settings, loadError = "") {
  if (loadError) return `<div class="ticket-chat-empty"><span class="ticket-chat-empty-icon">${icon("alert")}</span><strong>Não foi possível carregar a conversa</strong><p>${escapeHtml(loadError)}</p></div>`;
  if (!detail) return `<div class="ticket-chat-empty"><span class="ticket-chat-empty-icon">${icon("ticket")}</span><strong>Selecione um atendimento</strong><p>As mensagens e ferramentas da equipe aparecerão aqui.</p></div>`;

  const { ticket, messages, notes, transcriptExpired } = detail;
  const closed = ticket.status === "closed";
  const closing = !closed && ticket.conversation_status === "resolved";
  const macros = (settings?.macros || []).map((macro) => `<button class="button small" type="button" data-ticket-macro="${macro.id}">${escapeHtml(macro.name)}</button>`).join("");
  const category = settings?.categories?.find((item) => item.id === ticket.category)?.name || ticket.category;
  const statusClass = closed ? "" : closing || ticket.conversation_status === "waiting_staff" ? "amber" : "green";
  const internalNotes = notes.length
    ? `<details class="ticket-chat-notes"><summary>Notas internas <span>${notes.length}</span></summary>${notes.map((item) => `<p><span>${escapeHtml(item.actor_tag)} · ${formatDate(item.created_at)}</span>${escapeHtml(item.note)}</p>`).join("")}</details>`
    : "";
  const openActions = closed
    ? `<button class="button small" data-ticket-op="reopen" data-id="${ticket.id}">Reabrir</button>`
    : closing ? "" : `<button class="button small" data-ticket-op="claim" data-id="${ticket.id}">Assumir</button><button class="button small danger" data-ticket-op="close" data-id="${ticket.id}">Encerrar</button>`;

  return `<header class="ticket-chat-header">
    <div class="ticket-chat-title"><span class="eyebrow">ATENDIMENTO #${ticket.id}</span><h2>${escapeHtml(ticket.subject)}</h2><p>${escapeHtml(ticket.requester_tag)} · ${escapeHtml(ticket.requester_id)}</p></div>
    <div class="ticket-chat-header-actions"><span class="badge ${statusClass}">${ticketStatusLabel(ticket)}</span><button class="button small" type="button" id="ticket-export">Transcrição</button><button class="icon-button" type="button" data-ticket-op="note" data-id="${ticket.id}" aria-label="Adicionar nota interna">${icon("note")}</button>${openActions}</div>
  </header>
  <div class="ticket-chat-controls">
    <span class="badge">${escapeHtml(category)}</span><span class="badge ${ticket.priority === "urgent" ? "red" : ticket.priority === "high" ? "amber" : ""}">${ticket.priority === "urgent" ? "Urgente" : ticket.priority === "high" ? "Alta" : "Normal"}</span>
    ${!closed && !closing ? `<label>Prioridade<select class="select ticket-inline-select" data-ticket-priority="${ticket.id}" aria-label="Prioridade">${[["normal","Normal"],["high","Alta"],["urgent","Urgente"]].map(([value,label]) => `<option value="${value}" ${ticket.priority === value ? "selected" : ""}>${label}</option>`).join("")}</select></label><label>Estado<select class="select ticket-inline-select" data-ticket-state="${ticket.id}" aria-label="Estado">${[["waiting_staff","Aguardando equipe"],["waiting_member","Aguardando membro"]].map(([value,label]) => `<option value="${value}" ${ticket.conversation_status === value ? "selected" : ""}>${label}</option>`).join("")}</select></label><label>Categoria<select class="select ticket-inline-select" data-ticket-route="${ticket.id}" aria-label="Encaminhar categoria">${(settings?.categories || []).map((item) => `<option value="${escapeHtml(item.id)}" ${ticket.category === item.id ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}</select></label>` : `<span class="subtle-copy">${closing ? "Atendimento sendo finalizado" : ticket.rating ? `Avaliação do membro: ${ticket.rating}/5` : "Atendimento encerrado"}</span>`}
    ${ticket.assignee_tag ? `<span class="subtle-copy ticket-chat-assignee">Responsável: ${escapeHtml(ticket.assignee_tag)}</span>` : ""}
  </div>
  <div class="ticket-chat-messages" id="ticket-chat-messages">${ticketChatHistoryMarkup(detail)}</div>
  ${internalNotes}
  ${closed
    ? `<div class="report-closed-note">${transcriptExpired ? "A transcrição expirou conforme a retenção configurada." : "Atendimento encerrado. Reabra para continuar respondendo."}</div>`
    : closing
      ? `<div class="report-closed-note">A equipe está finalizando este atendimento. A avaliação ficará disponível no portal após o encerramento.</div>`
      : `<form id="ticket-staff-reply" class="ticket-staff-reply">
    ${macros ? `<div class="toolbar ticket-macro-buttons">${macros}</div>` : ""}
    <textarea class="textarea" name="message" maxlength="2000" placeholder="Escreva uma resposta..."></textarea>
    <div class="ticket-staff-attachment-field"><button type="button" class="report-attach-button" id="ticket-staff-files-trigger"><span aria-hidden="true">+</span> Anexar arquivos</button><input id="ticket-staff-files" type="file" accept="${[...TICKET_UPLOAD_TYPES].join(",")}" multiple hidden><span class="subtle-copy">Enter envia · Shift+Enter quebra linha · até 5 arquivos</span></div>
    <div id="ticket-staff-file-list" class="report-file-list"></div>
    <div class="settings-footer"><span class="subtle-copy">A resposta ficará disponível para o membro no portal.</span><button class="button primary" type="submit">Enviar resposta</button></div>
  </form>`}`;
}

function bindTicketChat(detail, settings) {
  if (!detail) return;
  const { ticket, messages } = detail;
  const history = document.querySelector("#ticket-chat-messages");
  if (history) history.scrollTop = history.scrollHeight;
  document.querySelector("#ticket-export")?.addEventListener("click", () => {
    const content = messages.map((message) => `[${formatDate(message.createdAt)}] ${message.author}\n${message.content || "[mensagem sem texto]"}${(message.attachments || []).map((attachment) => `\nAnexo: ${attachment.url}`).join("")}`).join("\n\n");
    const blob = new Blob([`NineX · Atendimento #${ticket.id}\n${ticket.subject}\n\n${content}`], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ninex-ticket-${ticket.id}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  });
  document.querySelectorAll("[data-ticket-macro]").forEach((button) => button.addEventListener("click", () => {
    const macro = settings.macros.find((item) => String(item.id) === button.dataset.ticketMacro);
    const textarea = document.querySelector("#ticket-staff-reply textarea");
    if (macro && textarea) {
      textarea.value = macro.body;
      textarea.focus();
    }
  }));
  const replyForm = document.querySelector("#ticket-staff-reply");
  if (!replyForm) return;
  const textarea = replyForm.querySelector("textarea");
  const fileInput = replyForm.querySelector("#ticket-staff-files");
  const fileList = replyForm.querySelector("#ticket-staff-file-list");
  let selectedFiles = [];
  const renderFiles = () => {
    fileList.innerHTML = selectedFiles.map((file, index) => {
      const type = file.type.startsWith("video/") ? "VID" : file.type.startsWith("image/") ? "IMG"
        : (file.name.split(".").pop() || "FILE").slice(0, 4).toUpperCase();
      return `<div class="report-file-row"><span class="report-file-type">${escapeHtml(type)}</span><span class="report-file-name">${escapeHtml(file.name)}<small>${(file.size / (1024 * 1024)).toFixed(1)} MB</small></span><button type="button" class="icon-button" data-remove-ticket-file="${index}" aria-label="Remover ${escapeHtml(file.name)}">×</button></div>`;
    }).join("");
    fileList.querySelectorAll("[data-remove-ticket-file]").forEach((button) => button.addEventListener("click", () => {
      selectedFiles.splice(Number(button.dataset.removeTicketFile), 1);
      renderFiles();
    }));
  };
  const addFiles = (files) => {
    const nextFiles = [...selectedFiles, ...files];
    const invalidType = nextFiles.find((file) => !TICKET_UPLOAD_TYPES.has(file.type));
    const invalidSize = nextFiles.find((file) => file.size > TICKET_UPLOAD_LIMITS.fileSize);
    const totalSize = nextFiles.reduce((total, file) => total + file.size, 0);
    if (nextFiles.length > TICKET_UPLOAD_LIMITS.files || totalSize > TICKET_UPLOAD_LIMITS.totalSize
      || invalidType || invalidSize) {
      toast(invalidType ? `Formato não aceito: ${invalidType.name}`
        : invalidSize ? `Cada arquivo pode ter até 25 MB: ${invalidSize.name}`
          : "Adicione até 5 arquivos e 50 MB no total.", "error");
      return;
    }
    selectedFiles = nextFiles;
    renderFiles();
  };
  replyForm.querySelector("#ticket-staff-files-trigger").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    addFiles(Array.from(fileInput.files || []));
    fileInput.value = "";
  });
  replyForm.addEventListener("dragover", (event) => {
    event.preventDefault();
    replyForm.classList.add("dragover");
  });
  replyForm.addEventListener("dragleave", (event) => {
    if (!replyForm.contains(event.relatedTarget)) replyForm.classList.remove("dragover");
  });
  replyForm.addEventListener("drop", (event) => {
    event.preventDefault();
    replyForm.classList.remove("dragover");
    addFiles(Array.from(event.dataTransfer?.files || []));
  });
  textarea.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      replyForm.requestSubmit();
    }
  });
  replyForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = replyForm.querySelector("[type=submit]");
    button.disabled = true;
    try {
      const payload = new FormData();
      payload.set("message", textarea.value);
      for (const file of selectedFiles) payload.append("attachments", file);
      await api(`/api/tickets/${ticket.id}/reply`, { method: "POST", body: payload });
      toast("Resposta enviada ao membro.");
      textarea.value = "";
      selectedFiles = [];
      renderFiles();
      state.selectedTicketId = ticket.id;
      try {
        await refreshTicketConversation(ticket.id);
      } catch (error) {
        console.error("Resposta enviada, mas não foi possível atualizar a conversa:", error);
        toast("Resposta enviada. A conversa será atualizada automaticamente.", "error");
      }
      button.disabled = false;
    } catch (error) {
      button.disabled = false;
      toast(error.message, "error");
    }
  });
}

async function refreshTicketConversation(ticketId) {
  const query = new URLSearchParams({ status: state.ticketStatus });
  if (state.ticketCategory) query.set("category", state.ticketCategory);
  if (state.ticketPriority) query.set("priority", state.ticketPriority);
  const [detail, data] = await Promise.all([
    api(`/api/tickets/${ticketId}`),
    api(`/api/tickets?${query}`),
  ]);
  if (state.page !== "tickets" || Number(state.selectedTicketId) !== Number(ticketId)) return;

  const messages = document.querySelector("#ticket-chat-messages");
  if (messages && detail.messages.length) {
    const wasAtBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 80;
    const incomingIds = new Set(detail.messages.map((message) => String(message.id)));
    const currentRows = [...messages.querySelectorAll("[data-ticket-message-id]")];
    for (const row of currentRows) {
      if (!incomingIds.has(row.dataset.ticketMessageId)) row.remove();
    }
    messages.querySelector(".ticket-chat-empty-inline")?.remove();
    const existingIds = new Set(
      [...messages.querySelectorAll("[data-ticket-message-id]")].map((row) => row.dataset.ticketMessageId),
    );
    let appendedMessage = false;
    for (const message of detail.messages) {
      if (existingIds.has(String(message.id))) continue;
      messages.insertAdjacentHTML("beforeend", ticketChatMessageMarkup(message));
      existingIds.add(String(message.id));
      appendedMessage = true;
    }
    if (wasAtBottom && appendedMessage) messages.scrollTop = messages.scrollHeight;
  }

  const ticket = detail.ticket;
  const statusBadge = document.querySelector(".ticket-chat-header-actions .badge");
  if (statusBadge) {
    statusBadge.textContent = ticketStatusLabel(ticket);
    statusBadge.className = `badge ${ticket.status === "closed" ? "" : ticket.conversation_status === "resolved" || ticket.conversation_status === "waiting_staff" ? "amber" : "green"}`;
  }
  const stateSelect = document.querySelector(`[data-ticket-state="${ticketId}"]`);
  if (stateSelect) stateSelect.value = ticket.conversation_status;

  const queueItem = document.querySelector(`.ticket-queue-list [data-ticket-select="${Number(ticketId)}"]`);
  const listedTicket = data.tickets.find((item) => Number(item.id) === Number(ticketId));
  if (queueItem && listedTicket) {
    const badge = queueItem.querySelector(".ticket-queue-item-top .badge");
    if (badge) {
      badge.textContent = ticketStatusLabel(listedTicket);
      badge.className = `badge ${listedTicket.status === "closed" ? "" : listedTicket.conversation_status === "waiting_staff" ? "amber" : "green"}`;
    }
    const updatedAt = queueItem.querySelector(".ticket-queue-item-bottom time");
    if (updatedAt) updatedAt.textContent = formatDate(listedTicket.updated_at);
  }

  const metricValues = document.querySelectorAll(".ticket-metrics .stat-value");
  if (metricValues[0]) metricValues[0].textContent = formatNumber(data.metrics?.awaiting_staff || 0);
  if (metricValues[1]) metricValues[1].textContent = data.metrics?.average_first_response_minutes === null
    ? "—" : `${formatNumber(data.metrics?.average_first_response_minutes)} min`;
  if (metricValues[2]) metricValues[2].textContent = data.metrics?.average_rating === null
    ? "—" : `${formatNumber(data.metrics?.average_rating)}/5`;
  const metricFooters = document.querySelectorAll(".ticket-metrics .stat-foot");
  if (metricFooters[2]) metricFooters[2].textContent = `${formatNumber(data.metrics?.rating_count || 0)} avaliações recebidas`;
}

async function renderTickets() {
  if (state.ticketTab === "settings") return renderTicketSettings();
  const query = new URLSearchParams({ status: state.ticketStatus });
  if (state.ticketCategory) query.set("category", state.ticketCategory);
  if (state.ticketPriority) query.set("priority", state.ticketPriority);
  const data = await api(`/api/tickets?${query}`);
  const selectedTicket = data.tickets.find((ticket) => Number(ticket.id) === Number(state.selectedTicketId))
    || data.tickets[0] || null;
  state.selectedTicketId = selectedTicket ? Number(selectedTicket.id) : null;
  let selectedDetail = null;
  let ticketSettings = null;
  let detailError = "";
  if (selectedTicket) {
    try {
      [selectedDetail, ticketSettings] = await Promise.all([
        api(`/api/tickets/${selectedTicket.id}`),
        api("/api/tickets/settings"),
      ]);
    } catch (error) {
      detailError = error.message;
    }
  }
  const switcher = `<div class="ticket-toolbar">
    <div class="toolbar"><button class="button ${state.ticketStatus === "open" ? "primary" : ""}" data-ticket-status="open">Abertos</button><button class="button ${state.ticketStatus === "closed" ? "primary" : ""}" data-ticket-status="closed">Encerrados</button></div>
    <label class="ticket-filter"><span>Categoria</span><select class="select" id="ticket-category-filter"><option value="">Todas</option>${data.categories.map((category) => `<option value="${escapeHtml(category.id)}" ${state.ticketCategory === category.id ? "selected" : ""}>${escapeHtml(category.name)}</option>`).join("")}</select></label>
    <label class="ticket-filter"><span>Prioridade</span><select class="select" id="ticket-priority-filter"><option value="">Todas</option>${[["normal","Normal"],["high","Alta"],["urgent","Urgente"]].map(([value,label]) => `<option value="${value}" ${state.ticketPriority === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>
    <span class="subtle-copy">${data.tickets.length} atendimentos</span></div>`;
  const queue = data.tickets.length
    ? data.tickets.map((ticket) => ticketQueueItem(ticket, data.categories, Number(ticket.id) === state.selectedTicketId)).join("")
    : emptyState("Fila vazia", state.ticketStatus === "open" ? "Não há atendimentos abertos no momento." : "Nenhum atendimento encerrado encontrado.", "ticket");
  const metrics = data.metrics || {};
  const metricCards = `<div class="stats-grid ticket-metrics"><article class="card stat-card"><div class="stat-top"><span>Aguardando resposta</span>${icon("clock")}</div><strong class="stat-value">${formatNumber(metrics.awaiting_staff || 0)}</strong><div class="stat-foot">Tickets pendentes de resposta da equipe</div></article><article class="card stat-card"><div class="stat-top"><span>Primeira resposta média</span>${icon("ticket")}</div><strong class="stat-value">${metrics.average_first_response_minutes === null ? "—" : `${formatNumber(metrics.average_first_response_minutes)} min`}</strong><div class="stat-foot">Tempo médio desde a abertura</div></article><article class="card stat-card"><div class="stat-top"><span>Avaliação do suporte</span>${icon("check")}</div><strong class="stat-value">${metrics.average_rating === null ? "—" : `${formatNumber(metrics.average_rating)}/5`}</strong><div class="stat-foot">${formatNumber(metrics.rating_count || 0)} avaliações recebidas</div></article></div>`;
  const tabs = `<div class="ticket-tabs"><button class="button ${state.ticketTab === "queue" ? "primary" : ""}" data-ticket-tab="queue">Fila de atendimento</button><button class="button ${state.ticketTab === "settings" ? "primary" : ""}" data-ticket-tab="settings">Categorias e respostas</button><a class="button" href="/ticket" target="_blank" rel="noopener noreferrer">Portal do membro ${icon("arrow")}</a></div>`;
  document.querySelector("#page-content").innerHTML = `${pageHeading("tickets")}${tabs}${metricCards}${switcher}
    <div class="ticket-workspace">
      <aside class="card ticket-queue-panel"><div class="ticket-panel-heading"><h2>Atendimentos</h2><span>${data.tickets.length}</span></div><div class="ticket-queue-list">${queue}</div></aside>
      <section class="card ticket-chat-panel" id="ticket-chat-panel">${ticketChatMarkup(selectedDetail, ticketSettings, detailError)}</section>
    </div>`;
  bindTicketChat(selectedDetail, ticketSettings);
  document.querySelectorAll("[data-ticket-tab]").forEach((button) => button.addEventListener("click", () => {
    state.ticketTab = button.dataset.ticketTab;
    renderTickets();
  }));
  document.querySelectorAll("[data-ticket-status]").forEach((button) => button.addEventListener("click", () => {
    state.ticketStatus = button.dataset.ticketStatus;
    renderTickets();
  }));
  document.querySelector("#ticket-category-filter").addEventListener("change", (event) => {
    state.ticketCategory = event.target.value;
    renderTickets();
  });
  document.querySelector("#ticket-priority-filter").addEventListener("change", (event) => {
    state.ticketPriority = event.target.value;
    renderTickets();
  });
  document.querySelectorAll("[data-ticket-select]").forEach((button) => button.addEventListener("click", () => {
    state.selectedTicketId = Number(button.dataset.ticketSelect);
    renderTickets();
  }));
  document.querySelectorAll("[data-ticket-op]").forEach((button) => button.addEventListener("click", () => ticketOperation(button.dataset.id, button.dataset.ticketOp)));
  document.querySelectorAll("[data-ticket-priority]").forEach((select) => select.addEventListener("change", async () => {
    try {
      await api(`/api/tickets/${select.dataset.ticketPriority}`, {
        method: "PATCH",
        body: JSON.stringify({ operation: "priority", priority: select.value }),
      });
      toast("Prioridade atualizada.");
      renderTickets();
    } catch (error) { toast(error.message, "error"); }
  }));
  document.querySelectorAll("[data-ticket-state]").forEach((select) => select.addEventListener("change", async () => {
    try {
      await api(`/api/tickets/${select.dataset.ticketState}`, {
        method: "PATCH",
        body: JSON.stringify({ operation: "status", status: select.value }),
      });
      toast("Estado da conversa atualizado.");
      renderTickets();
    } catch (error) { toast(error.message, "error"); }
  }));
  document.querySelectorAll("[data-ticket-route]").forEach((select) => select.addEventListener("change", async () => {
    try {
      await api(`/api/tickets/${select.dataset.ticketRoute}`, {
        method: "PATCH",
        body: JSON.stringify({ operation: "route", category: select.value }),
      });
      toast("Atendimento encaminhado.");
      renderTickets();
    } catch (error) { toast(error.message, "error"); }
  }));
}

async function renderTicketSettings() {
  const data = await api("/api/tickets/settings");
  document.querySelector("#page-content").innerHTML = `${pageHeading("tickets")}
    <div class="ticket-tabs"><button class="button" data-ticket-tab="queue">Fila de atendimento</button><button class="button primary" data-ticket-tab="settings">Categorias e respostas</button><a class="button" href="/ticket" target="_blank" rel="noopener noreferrer">Portal do membro ${icon("arrow")}</a></div>
    <div class="ticket-settings-grid"><section class="card content-card"><div class="card-heading"><div><h2>Roteamento e prazos</h2><p>Defina categorias, cargos responsáveis e o SLA de primeira resposta.</p></div><button class="button small" id="ticket-add-category">${icon("plus")} Categoria</button></div>
      <form id="ticket-categories-form" class="settings-form"><div id="ticket-category-editor">${data.categories.map((category, index) => `<div class="ticket-category-row" data-category-row>
        <label class="field"><span>Identificador</span><input class="input" name="categoryId" value="${escapeHtml(category.id)}" pattern="[a-z0-9\\-]{2,32}" required></label>
        <label class="field"><span>Nome exibido</span><input class="input" name="categoryName" value="${escapeHtml(category.name)}" maxlength="48" required></label>
        <label class="field"><span>SLA (min)</span><input class="input" type="number" name="slaMinutes" min="5" max="1440" value="${category.slaMinutes}" required></label>
        <label class="field"><span>Cargos staff (IDs, vírgula)</span><input class="input" name="roleIds" value="${escapeHtml((category.roleIds || []).join(", "))}" placeholder="Vazio = equipe com tickets.manage"></label>
        <button class="icon-button danger" type="button" data-remove-category aria-label="Remover categoria">${icon("close")}</button>
      </div>`).join("")}</div>
      <label class="field ticket-retention-field"><span>Retenção de transcrições (dias)</span><input class="input" type="number" name="retentionDays" min="7" max="3650" value="${data.retentionDays}" required><small>Após o prazo, o conteúdo da transcrição expira; o registro do atendimento permanece.</small></label>
      <div class="settings-footer"><button class="button primary" type="submit">Salvar configuração</button><span class="subtle-copy">O SLA mínimo é de 5 minutos.</span></div></form></section>
      <section class="card content-card"><div class="card-heading"><div><h2>Respostas prontas</h2><p>Textos para inserir rapidamente na conversa da equipe.</p></div></div>
        <form id="ticket-macro-form" class="settings-form"><label class="field"><span>Nome</span><input class="input" name="name" maxlength="48" required placeholder="Ex.: Boas-vindas"></label><label class="field"><span>Mensagem</span><textarea class="textarea" name="body" maxlength="1500" required placeholder="Olá! Obrigado por entrar em contato..."></textarea></label><button class="button primary" type="submit">Adicionar resposta</button></form>
        <div class="ticket-macro-list">${data.macros.map((macro) => `<div class="ticket-macro-row"><div><strong>${escapeHtml(macro.name)}</strong><p>${escapeHtml(macro.body)}</p></div><button class="icon-button danger" data-remove-macro="${macro.id}" aria-label="Remover resposta">${icon("close")}</button></div>`).join("") || emptyState("Sem respostas prontas", "Adicione mensagens usadas com frequência pela equipe.", "ticket")}</div>
      </section></div>`;
  document.querySelectorAll("[data-ticket-tab]").forEach((button) => button.addEventListener("click", () => {
    state.ticketTab = button.dataset.ticketTab;
    renderTickets();
  }));
  const categoryEditor = document.querySelector("#ticket-category-editor");
  const categoryMarkup = (category = { id: "", name: "", slaMinutes: 30, roleIds: [] }) => `<div class="ticket-category-row" data-category-row>
    <label class="field"><span>Identificador</span><input class="input" name="categoryId" value="${escapeHtml(category.id)}" pattern="[a-z0-9\\-]{2,32}" required></label>
    <label class="field"><span>Nome exibido</span><input class="input" name="categoryName" value="${escapeHtml(category.name)}" maxlength="48" required></label>
    <label class="field"><span>SLA (min)</span><input class="input" type="number" name="slaMinutes" min="5" max="1440" value="${category.slaMinutes}" required></label>
    <label class="field"><span>Cargos staff (IDs, vírgula)</span><input class="input" name="roleIds" value="${escapeHtml((category.roleIds || []).join(", "))}" placeholder="Vazio = equipe com tickets.manage"></label>
    <button class="icon-button danger" type="button" data-remove-category aria-label="Remover categoria">${icon("close")}</button>
  </div>`;
  document.querySelector("#ticket-add-category").addEventListener("click", () => categoryEditor.insertAdjacentHTML("beforeend", categoryMarkup()));
  categoryEditor.addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-category]");
    if (button && categoryEditor.querySelectorAll("[data-category-row]").length > 1) button.closest("[data-category-row]").remove();
  });
  document.querySelector("#ticket-categories-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const rows = [...categoryEditor.querySelectorAll("[data-category-row]")];
    const categories = rows.map((row) => ({
      id: row.querySelector("[name=categoryId]").value.trim(),
      name: row.querySelector("[name=categoryName]").value.trim(),
      slaMinutes: Number(row.querySelector("[name=slaMinutes]").value),
      roleIds: row.querySelector("[name=roleIds]").value.split(",").map((id) => id.trim()).filter(Boolean),
    }));
    try {
      await api("/api/tickets/settings", { method: "PATCH", body: JSON.stringify({
        categories, retentionDays: Number(new FormData(form).get("retentionDays")),
      }) });
      toast("Categorias e retenção atualizadas.");
      renderTicketSettings();
    } catch (error) { toast(error.message, "error"); }
  });
  document.querySelector("#ticket-macro-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api("/api/tickets/macros", { method: "POST", body: JSON.stringify(payload) });
      toast("Resposta pronta adicionada.");
      renderTicketSettings();
    } catch (error) { toast(error.message, "error"); }
  });
  document.querySelectorAll("[data-remove-macro]").forEach((button) => button.addEventListener("click", async () => {
    try {
      await api(`/api/tickets/macros/${button.dataset.removeMacro}`, { method: "DELETE" });
      toast("Resposta pronta removida.");
      renderTicketSettings();
    } catch (error) { toast(error.message, "error"); }
  }));
}

async function renderInbox() {
  const data = await api("/api/support/queue");
  const filters = [
    ["all", "Tudo"],
    ["ticket", "Tickets"],
    ["appeal", "Apelações"],
    ["report", "Denúncias"],
  ];
  const visible = state.inboxFilter === "all"
    ? data.items
    : data.items.filter((item) => item.type === state.inboxFilter);
  const labels = { ticket: "Ticket", appeal: "Apelação", report: "Denúncia" };
  const icons = { ticket: "ticket", appeal: "alert", report: "file" };
  const rows = visible.map((item) => {
    const canClaim = !item.assigneeId && (
      item.type === "ticket"
      || (item.type === "appeal" && data.permissions.appealAssignment)
      || item.type === "report"
    );
    return `<article class="support-queue-item ${item.overdue ? "overdue" : ""}">
    <span class="activity-bullet">${icon(icons[item.type])}</span>
    <div class="support-queue-copy"><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.subtitle)} · ${labels[item.type]}${item.assignee ? ` · ${escapeHtml(item.assignee)}` : " · sem responsável"}</span></div>
    <span class="badge ${item.overdue ? "red" : item.priority === "urgent" ? "amber" : ""}">${item.overdue ? `Fora do SLA · ${item.slaMinutes} min` : escapeHtml(item.status)}</span>
    <span class="activity-time">${timeAgo(item.waitingSince)}</span>
    ${canClaim ? `<button class="button small" type="button" data-inbox-claim="${item.type}" data-id="${item.id}">Assumir</button>` : ""}
    <button class="button small" type="button" data-inbox-open="${item.type}" data-id="${item.id}">Abrir</button>
  </article>`;
  }).join("");
  const total = Object.values(data.totals).reduce((sum, value) => sum + value, 0);
  document.querySelector("#page-content").innerHTML = `${pageHeading("inbox", `<button class="button" id="inbox-refresh">${icon("refresh")}Atualizar</button>`)}
    <div class="stats-grid">
      <article class="card stat-card"><div class="stat-top"><span>Pendências</span>${icon("ticket")}</div><strong class="stat-value">${formatNumber(total)}</strong><div class="stat-foot">Casos aguardando a equipe</div></article>
      <article class="card stat-card"><div class="stat-top"><span>Tickets</span>${icon("ticket")}</div><strong class="stat-value">${formatNumber(data.totals.tickets)}</strong><div class="stat-foot">${data.permissions.tickets ? "Acesso autorizado" : "Sem permissão"}</div></article>
      <article class="card stat-card"><div class="stat-top"><span>Apelações</span>${icon("alert")}</div><strong class="stat-value">${formatNumber(data.totals.appeals)}</strong><div class="stat-foot">${data.permissions.appeals ? "Acesso autorizado" : "Sem permissão"}</div></article>
      <article class="card stat-card"><div class="stat-top"><span>Denúncias</span>${icon("file")}</div><strong class="stat-value">${formatNumber(data.totals.reports)}</strong><div class="stat-foot">${data.permissions.reports ? "Acesso autorizado" : "Sem permissão"}</div></article>
    </div>
    <div class="toolbar" style="margin-top:16px">${filters.map(([id, label]) => `<button class="button ${state.inboxFilter === id ? "primary" : ""}" type="button" data-inbox-filter="${id}">${label}</button>`).join("")}<span class="subtle-copy">Itens mais antigos e fora do prazo aparecem primeiro.</span></div>
    <section class="support-queue-list">${rows || emptyState(total ? "Nenhuma pendência neste filtro" : "Fila em dia", total ? "Escolha outra categoria para continuar." : "Não há tickets, apelações ou denúncias aguardando a equipe.", "check")}</section>`;
  document.querySelector("#inbox-refresh").addEventListener("click", renderInbox);
  document.querySelectorAll("[data-inbox-filter]").forEach((button) => button.addEventListener("click", () => {
    state.inboxFilter = button.dataset.inboxFilter;
    renderInbox();
  }));
  document.querySelectorAll("[data-inbox-open]").forEach((button) => button.addEventListener("click", () => {
    const id = Number(button.dataset.id);
    if (button.dataset.inboxOpen === "ticket") {
      state.ticketStatus = "open";
      state.selectedTicketId = id;
      navigate("tickets");
    } else if (button.dataset.inboxOpen === "appeal") {
      state.appealStatus = "pending";
      state.appealSearch = String(id);
      navigate("appeals");
    } else {
      state.reportStatus = "active";
      state.reportId = id;
      navigate("reports");
    }
  }));
  document.querySelectorAll("[data-inbox-claim]").forEach((button) => button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      if (button.dataset.inboxClaim === "ticket") {
        await api(`/api/tickets/${button.dataset.id}`, {
          method: "PATCH",
          body: JSON.stringify({ operation: "claim" }),
        });
      } else if (button.dataset.inboxClaim === "appeal") {
        await api(`/api/appeals/${button.dataset.id}/assignment`, {
          method: "PATCH",
          body: JSON.stringify({ assigneeId: state.user.id }),
        });
      } else {
        await api(`/api/report-tickets/${button.dataset.id}`, {
          method: "PATCH",
          body: JSON.stringify({ operation: "claim" }),
        });
      }
      toast("Atendimento atribuído a você.");
      renderInbox();
    } catch (error) { toast(error.message, "error"); }
  }));
}

async function renderHealth() {
  const data = await api("/api/operations/health");
  const iconForStatus = (status) => status === "ok" ? "check" : status === "error" ? "close" : "alert";
  const size = (bytes) => `${formatNumber(Math.round(bytes / 1024))} KB`;
  const checkpoints = data.checkpoints || {};
  const lastRestoreCheck = checkpoints.backup_restore_test
    ? formatDate(checkpoints.backup_restore_test) : "Ainda não validado";
  document.querySelector("#page-content").innerHTML = `${pageHeading("health", `<button class="button" id="health-refresh">${icon("refresh")}Atualizar</button>`)}
    <div class="health-grid">${data.checks.map((check) => `<article class="card health-check ${check.status}">
      <span class="health-check-icon">${icon(iconForStatus(check.status))}</span><div><strong>${escapeHtml(check.label)}</strong><p>${escapeHtml(check.detail)}</p></div>
      <span class="badge ${check.status === "ok" ? "green" : check.status === "error" ? "red" : "amber"}">${check.status === "ok" ? "Operacional" : check.status === "error" ? "Falha" : "Atenção"}</span>
    </article>`).join("")}</div>
    <div class="admin-module-grid" style="margin-top:14px">
      <article class="card content-card"><h2 class="section-title">Banco e processo</h2>
        <div class="log-line"><strong>SQLite</strong><span class="badge ${data.database.quickCheck === "ok" ? "green" : "red"}">${escapeHtml(data.database.quickCheck || "indisponível")}</span></div>
        <div class="log-line"><strong>Banco principal</strong><span>${size(data.database.sizeBytes)}</span></div>
        <div class="log-line"><strong>Journal WAL</strong><span>${size(data.database.walBytes)}</span></div>
        <div class="log-line"><strong>Tempo ativo</strong><span>${formatNumber(Math.floor(data.uptimeSeconds / 3600))} h</span></div>
        <div class="log-line"><strong>Última verificação</strong><span>${formatDate(data.checkedAt)}</span></div>
      </article>
      <article class="card content-card"><h2 class="section-title">Backups e tarefas</h2>
        <div class="log-line"><strong>Último teste de restauração</strong><span>${escapeHtml(lastRestoreCheck)}</span></div>
        <div class="log-line"><strong>Moderações vencidas</strong><span>${formatNumber(data.jobs.dueModeration)}</span></div>
        <div class="log-line"><strong>Anúncios vencidos</strong><span>${formatNumber(data.jobs.dueAnnouncements)}</span></div>
        <div class="log-line"><strong>Lembretes de evento com falha</strong><span>${formatNumber(data.jobs.failedEventReminders)}</span></div>
        <div class="admin-quick-actions"><button class="button" data-go="operations">Abrir operações e backups ${icon("arrow")}</button></div>
      </article>
    </div>`;
  document.querySelector("#health-refresh").addEventListener("click", renderHealth);
}

async function renderCommunityEvents() {
  const [data, channels] = await Promise.all([
    api("/api/community/events/admin"),
    api("/api/admin/channels"),
  ]);
  const dateValue = (offsetMs) => {
    const date = new Date(Date.now() + offsetMs);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 16);
  };
  const rows = data.events.map((item) => `<article class="event-admin-item">
    <div><strong>${escapeHtml(item.title)} <span class="badge ${item.status === "scheduled" ? "green" : ""}">${item.status === "scheduled" ? "Agendado" : "Cancelado"}</span></strong>
      <p>${formatDate(item.starts_at)} · ${formatNumber(item.attendee_count)} inscritos${item.capacity ? ` / ${item.capacity}` : ""}${item.location ? ` · ${escapeHtml(item.location)}` : ""}</p>
      ${item.announcement_error ? `<p class="subtle-copy">${escapeHtml(item.announcement_error)}</p>` : ""}
    </div>${item.status === "scheduled" ? `<button class="button small danger" type="button" data-event-cancel="${item.id}">Cancelar evento</button>` : ""}
  </article>`).join("");
  document.querySelector("#page-content").innerHTML = `${pageHeading("events", `<a class="button" href="/events" target="_blank" rel="noopener noreferrer">Abrir agenda pública ${icon("arrow")}</a>`)}
    <div class="admin-module-grid">
      <section class="card content-card"><div class="card-heading"><div><h2>Criar evento</h2><p>As inscrições ficam disponíveis na agenda pública da comunidade.</p></div></div>
        <form id="community-event-form" class="settings-form">
          <label class="field"><span>Nome do evento</span><input class="input" name="title" minlength="3" maxlength="100" required placeholder="Ex.: Noite de jogos"></label>
          <label class="field"><span>Descrição</span><textarea class="textarea" name="description" maxlength="3000" placeholder="O que vai acontecer?"></textarea></label>
          <div class="two-column"><label class="field"><span>Início</span><input class="input" name="startsAt" type="datetime-local" min="${dateValue(60_000)}" value="${dateValue(24 * 60 * 60_000)}" required></label>
            <label class="field"><span>Encerramento (opcional)</span><input class="input" name="endsAt" type="datetime-local"></label></div>
          <div class="two-column"><label class="field"><span>Local ou canal</span><input class="input" name="location" maxlength="120" placeholder="Ex.: Sala principal"></label>
            <label class="field"><span>Limite de participantes</span><input class="input" name="capacity" type="number" min="2" max="500" placeholder="Sem limite"></label></div>
          <label class="field"><span>Anúncio e lembrete no Discord</span><select class="select" name="channelId"><option value="">Não publicar no Discord</option>${channels.textChannels.map((channel) => `<option value="${escapeHtml(channel.id)}">#${escapeHtml(channel.name)}</option>`).join("")}</select><small>O anúncio é enviado ao criar o evento; um lembrete será enviado até uma hora antes.</small></label>
          <button class="button primary" type="submit">Publicar evento</button>
        </form>
      </section>
      <section class="card content-card"><div class="card-heading"><div><h2>Agenda cadastrada</h2><p>Inscrições e avisos sincronizados com o Discord.</p></div><span class="badge purple">${data.events.length} eventos</span></div>
        <div class="event-admin-list">${rows || emptyState("Agenda vazia", "Crie um evento para começar.", "calendar")}</div>
      </section>
    </div>`;
  document.querySelector("#community-event-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    try {
      const result = await api("/api/community/events", { method: "POST", body: JSON.stringify({
        title: values.get("title"),
        description: values.get("description"),
        startsAt: new Date(values.get("startsAt")).toISOString(),
        endsAt: values.get("endsAt") ? new Date(values.get("endsAt")).toISOString() : "",
        location: values.get("location"),
        capacity: values.get("capacity"),
        channelId: values.get("channelId"),
      }) });
      toast(result.announcementWarning || "Evento publicado.", result.announcementWarning ? "error" : "success");
      renderCommunityEvents();
    } catch (error) { toast(error.message, "error"); }
  });
  document.querySelectorAll("[data-event-cancel]").forEach((button) => button.addEventListener("click", async () => {
    if (!window.confirm("Cancelar este evento? As inscrições serão encerradas.")) return;
    try {
      await api(`/api/community/events/${button.dataset.eventCancel}`, { method: "DELETE" });
      toast("Evento cancelado.");
      renderCommunityEvents();
    } catch (error) { toast(error.message, "error"); }
  }));
}

async function renderStaffActivity() {
  const data = await api("/api/staff-activity");
  const leaders = data.activity.map((item, index) => `<div class="log-line"><div class="staff-activity-person"><span class="badge purple">${index + 1}</span><strong>${escapeHtml(item.actor_tag)}</strong><span class="subtle-copy">${escapeHtml(item.actor_id)}</span></div><span class="badge">${formatNumber(item.actions)} ações</span></div>`).join("");
  const overdue = data.overdue.map((ticket) => `<div class="log-line"><div><strong>Ticket #${ticket.id} · ${escapeHtml(ticket.subject)}</strong><p>${escapeHtml(ticket.requester_tag)}${ticket.assignee_tag ? ` · responsável ${escapeHtml(ticket.assignee_tag)}` : " · sem responsável"}</p></div><span class="activity-time">${timeAgo(ticket.waiting_since)} · SLA ${ticket.sla_minutes} min</span></div>`).join("");
  document.querySelector("#page-content").innerHTML = `${pageHeading("activity", `<button class="button" data-go="tickets">${icon("ticket")}Abrir tickets</button>`)}
    <div class="stats-grid"><article class="card stat-card"><div class="stat-top"><span>Ações da equipe</span>${icon("chart")}</div><strong class="stat-value">${formatNumber(data.totalActions)}</strong><div class="stat-foot">Últimos 30 dias, painel e bot</div></article>
    <article class="card stat-card"><div class="stat-top"><span>Tickets aguardando</span>${icon("clock")}</div><strong class="stat-value">${formatNumber(data.awaitingStaff)}</strong><div class="stat-foot">Aguardando uma resposta da equipe</div></article>
    <article class="card stat-card"><div class="stat-top"><span>Primeira resposta</span>${icon("ticket")}</div><strong class="stat-value">${data.averageFirstResponseMinutes === null ? "—" : `${formatNumber(data.averageFirstResponseMinutes)} min`}</strong><div class="stat-foot">Média dos últimos 30 dias</div></article></div>
    <div class="two-column staff-activity-panels"><article class="card content-card"><h2 class="section-title">Atividade por staff</h2><p class="section-caption">Ações de moderação e eventos registrados nos últimos 30 dias.</p>${leaders || emptyState("Sem ações recentes", "A atividade registrada aparecerá aqui.", "chart")}</article>
    <article class="card content-card"><h2 class="section-title">Fila que precisa de atenção</h2><p class="section-caption">Atendimentos aguardando a equipe além do SLA definido para sua categoria.</p>${overdue || emptyState("Fila em dia", "Nenhum atendimento ultrapassou o prazo da categoria.", "check")}</article></div>`;
}

async function renderAppeals() {
  if (hasPermission("appeals.assign") && !state.appealStaffLoaded) {
    try {
      state.appealStaff = (await api("/api/appeals/staff")).staff;
      state.appealStaffLoaded = true;
    } catch (error) {
      toast(`Não foi possível carregar a equipe elegível: ${error.message}`, "error");
    }
  }
  document.querySelector("#page-content").innerHTML = `${pageHeading("appeals")}
    <section class="appeal-queue-controls">
      <div id="appeal-tabs" class="appeal-tabs" role="tablist" aria-label="Status das apelações"></div>
      <div class="appeal-filter-bar">
        <label class="appeal-search">${icon("search")}<input class="input" type="search" id="appeal-search" maxlength="100" placeholder="Buscar membro, ID ou protocolo" value="${escapeHtml(state.appealSearch)}" autocomplete="off"></label>
        <label class="appeal-filter-field"><span>Punição</span><select class="select" id="appeal-action"><option value="">Todas</option><option value="ban" ${state.appealAction === "ban" ? "selected" : ""}>Banimento</option><option value="kick" ${state.appealAction === "kick" ? "selected" : ""}>Expulsão</option><option value="timeout" ${state.appealAction === "timeout" ? "selected" : ""}>Timeout</option><option value="warn" ${state.appealAction === "warn" ? "selected" : ""}>Advertência</option></select></label>
        <label class="appeal-filter-field"><span>Responsável</span><select class="select" id="appeal-assigned"><option value="" ${state.appealAssigned === "" ? "selected" : ""}>Todos</option><option value="mine" ${state.appealAssigned === "mine" ? "selected" : ""}>Atribuídas a mim</option><option value="unassigned" ${state.appealAssigned === "unassigned" ? "selected" : ""}>Sem responsável</option></select></label>
        <label class="appeal-filter-field"><span>De</span><input class="input" type="date" id="appeal-from" value="${escapeHtml(state.appealFrom)}"></label>
        <label class="appeal-filter-field"><span>Até</span><input class="input" type="date" id="appeal-to" value="${escapeHtml(state.appealTo)}"></label>
        <button class="button appeal-clear-filters" type="button" data-appeal-clear>Limpar filtros</button>
      </div>
    </section>
    <div id="appeal-metrics" class="appeal-metrics"></div>
    <section class="card appeal-volume"><header><div><h2>Volume das apelações</h2><p>Entradas e decisões registradas nos últimos 7 dias</p></div><div class="appeal-volume-legend"><span><i class="submitted"></i>Enviadas</span><span><i class="decided"></i>Decididas</span></div></header><div id="appeal-volume-chart"></div></section>
    <div class="appeal-results-meta" id="appeal-results-meta" aria-live="polite"></div>
    <div class="appeal-list" id="appeal-list"><div class="loading-lines"><span></span><span></span><span></span></div></div>
    <nav class="appeal-pagination" id="appeal-pagination" aria-label="Paginação das apelações"></nav>`;

  const load = () => loadAppealResults().catch((error) => toast(error.message, "error"));
  const search = document.querySelector("#appeal-search");
  search.addEventListener("input", () => {
    state.appealSearch = search.value.trim();
    state.appealOffset = 0;
    clearTimeout(state.appealSearchTimer);
    state.appealSearchTimer = setTimeout(load, 250);
  });
  document.querySelector("#appeal-action").addEventListener("change", (event) => {
    state.appealAction = event.currentTarget.value;
    state.appealOffset = 0;
    load();
  });
  document.querySelector("#appeal-assigned").addEventListener("change", (event) => {
    state.appealAssigned = event.currentTarget.value;
    state.appealOffset = 0;
    load();
  });
  document.querySelector("#appeal-from").addEventListener("change", (event) => {
    state.appealFrom = event.currentTarget.value;
    state.appealOffset = 0;
    load();
  });
  document.querySelector("#appeal-to").addEventListener("change", (event) => {
    state.appealTo = event.currentTarget.value;
    state.appealOffset = 0;
    load();
  });
  document.querySelector("[data-appeal-clear]").addEventListener("click", () => {
    clearTimeout(state.appealSearchTimer);
    state.appealSearch = "";
    state.appealAction = "";
    state.appealAssigned = "";
    state.appealFrom = "";
    state.appealTo = "";
    state.appealOffset = 0;
    renderAppeals().catch((error) => toast(error.message, "error"));
  });
  await loadAppealResults();
}

async function loadAppealResults() {
  const requestId = ++state.appealRequestId;
  const params = new URLSearchParams({
    status: state.appealStatus || "pending",
    limit: "25",
    offset: String(state.appealOffset),
  });
  if (state.appealSearch) params.set("q", state.appealSearch);
  if (state.appealAction) params.set("action", state.appealAction);
  if (state.appealAssigned) params.set("assigned", state.appealAssigned);
  if (state.appealFrom) params.set("from", state.appealFrom);
  if (state.appealTo) params.set("to", state.appealTo);
  const list = document.querySelector("#appeal-list");
  if (!list) return;
  list.innerHTML = '<div class="loading-lines"><span></span><span></span><span></span></div>';

  let data;
  try {
    data = await api(`/api/appeals?${params.toString()}`);
  } catch (error) {
    if (requestId === state.appealRequestId && document.querySelector("#appeal-list")) {
      list.innerHTML = emptyState("Não foi possível carregar", error.message, "refresh");
    }
    throw error;
  }
  if (requestId !== state.appealRequestId || !document.querySelector("#appeal-list")) return;
  if (data.total > 0 && state.appealOffset >= data.total) {
    state.appealOffset = Math.floor((data.total - 1) / data.limit) * data.limit;
    return loadAppealResults();
  }

  const tabs = [["pending", "Pendentes"], ["accepted", "Aceitas"], ["rejected", "Recusadas"]];
  const actionLabels = { ban: "Banimento", kick: "Expulsão", timeout: "Timeout", warn: "Advertência" };
  const statusLabels = { pending: "Pendente", accepted: "Aceita", rejected: "Recusada" };
  document.querySelector("#appeal-tabs").innerHTML = tabs.map(([key, label]) => `<button class="appeal-tab ${state.appealStatus === key ? "active" : ""}" type="button" role="tab" data-appeal-status="${key}" aria-selected="${state.appealStatus === key}">${label}<span>${formatNumber(data.counts[key] || 0)}</span></button>`).join("");
  const metrics = data.metrics || {};
  document.querySelector("#appeal-metrics").innerHTML = [
    ["Aguardando", metrics.pending, "alert"],
    ["Atrasadas · +30 min", metrics.overdue, "clock"],
    ["Sem responsável", metrics.unassigned, "users"],
    ["Atribuídas a mim", metrics.assignedToMe, "usersRound"],
    ["Decididas · 30 dias", metrics.reviewedLast30Days, "check"],
    ["Tempo médio", metrics.averageReviewMinutes === null ? "—" : `${formatNumber(metrics.averageReviewMinutes)} min`, "chart"],
  ].map(([label, value, glyph]) => `<article class="card appeal-metric"><span>${icon(glyph)}${label}</span><strong>${typeof value === "number" ? formatNumber(value) : escapeHtml(value)}</strong></article>`).join("");
  document.querySelector("#appeal-volume-chart").innerHTML = renderAppealVolumeChart(metrics.daily || []);
  const rows = data.appeals.map((appeal) => {
    const timeline = [
      { title: "Punição aplicada", detail: `por ${appeal.case_actor_tag}`, at: appeal.case_created_at },
      { title: "Apelação enviada", detail: `por ${appeal.member_tag}`, at: appeal.created_at },
      ...(appeal.reviewed_at ? [{ title: "Decisão registrada", detail: `por ${appeal.reviewer_tag || "staff"}`, at: appeal.reviewed_at }] : []),
    ];
    const assignedTo = appeal.assignee_tag
      ? `<span class="appeal-assignee">${escapeHtml(appeal.assignee_tag)}</span>`
      : '<span class="appeal-assignee unassigned">Sem responsável</span>';
    const assignment = hasPermission("appeals.assign") && appeal.status === "pending"
      ? `<label class="appeal-assignment"><span>Responsável</span><select class="select" data-appeal-assignee="${appeal.id}"><option value="">Sem responsável</option>${state.appealStaff.map((member) => `<option value="${escapeHtml(member.id)}" ${member.id === appeal.assignee_id ? "selected" : ""}>${escapeHtml(member.displayName)} · ${escapeHtml(member.tag)}</option>`).join("")}</select></label>`
      : `<div class="appeal-assignment"><span>Responsável</span>${assignedTo}</div>`;
    const attachments = appeal.attachment_count ? `<section class="appeal-evidence-grid">${(appeal.attachments || []).map((file) => {
      const url = `/api/appeals/${appeal.id}/attachments/${file.id}`;
      const name = escapeHtml(file.original_name);
      return file.content_type.startsWith("image/")
        ? `<a class="appeal-evidence-item" href="${url}" target="_blank" rel="noopener noreferrer"><img src="${url}" alt="${name}" loading="lazy"><span>${name}</span></a>`
        : `<div class="appeal-evidence-item"><video src="${url}" controls preload="metadata"></video><span>${name}</span></div>`;
    }).join("")}</section>` : "";
    const reversePermission = { ban: "moderation.ban", timeout: "moderation.timeout", warn: "moderation.warn" }[appeal.action];
    const reversal = appeal.reversal_status === "completed" || appeal.reversal_action_id
      ? '<span class="badge green">Punição revertida</span>'
      : appeal.reversal_status === "processing"
        ? '<span class="badge amber">Reversão em andamento</span>'
        : appeal.action === "kick" && appeal.status === "accepted"
          ? '<span class="appeal-reversal-hint">Expulsões não podem ser desfeitas automaticamente.</span>'
          : appeal.status === "accepted" && hasPermission("appeals.reverse") && reversePermission
            ? hasPermission(reversePermission)
              ? `<button class="button small" type="button" data-appeal-reverse="${appeal.id}">Reverter punição</button>`
              : '<span class="appeal-reversal-hint">Seu cargo não pode executar esta reversão.</span>'
            : "";
    const noteButton = hasPermission("appeals.notes")
      ? `<button class="button small" type="button" data-appeal-notes="${appeal.id}">Notas internas${appeal.note_count ? ` · ${appeal.note_count}` : ""}</button>`
      : "";
    const createdAt = new Date(`${String(appeal.created_at).replace(" ", "T")}Z`).getTime();
    const overdue = appeal.status === "pending" && Number.isFinite(createdAt) && Date.now() - createdAt >= 30 * 60 * 1000;
    return `<article class="card appeal-card">
      <header class="appeal-card-head">
        <div class="appeal-reference"><span class="appeal-reference-id">Apelação #${appeal.id}</span><span>Caso #${appeal.action_id} · ${escapeHtml(actionLabels[appeal.action] || appeal.action)}</span><span class="appeal-status-badge ${appeal.status}">${escapeHtml(statusLabels[appeal.status] || appeal.status)}</span>${overdue ? '<span class="appeal-sla-badge">Aguardando há mais de 30 min</span>' : ""}</div>
        <time>${formatDate(appeal.created_at)}</time>
      </header>
      <div class="appeal-member">${avatar(appeal.member_avatar, appeal.member_tag, "appeal-member-avatar")}<div><strong>${escapeHtml(appeal.member_tag)}</strong><span>ID Discord · ${escapeHtml(appeal.member_id)}</span></div><button class="button small appeal-copy-id" type="button" data-copy-id="${escapeHtml(appeal.member_id)}">Copiar ID</button></div>
      <div class="appeal-details">
        <section class="appeal-case"><strong>Motivo original</strong><p>${escapeHtml(appeal.case_reason)}</p>${appeal.evidence_url ? `<a href="${escapeHtml(appeal.evidence_url)}" target="_blank" rel="noopener noreferrer">Ver evidência ${icon("arrow")}</a>` : ""}</section>
        <section class="appeal-statement"><strong>Contestação do membro</strong><p>${escapeHtml(appeal.statement)}</p></section>
      </div>
      ${attachments}
      <section class="appeal-history"><h3>Histórico do caso</h3><ol>${timeline.map((item) => `<li><span class="appeal-history-dot"></span><div><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.detail)}</span></div><time title="${escapeHtml(formatDate(item.at))}">${escapeHtml(timeAgo(item.at))}</time></li>`).join("")}</ol></section>
      <div class="appeal-workflow-row">${assignment}<div class="appeal-workflow-actions">${noteButton}${reversal}</div></div>
      ${appeal.status === "pending" ? `<footer class="appeal-review"><span>Aceitar não remove automaticamente a punição no Discord.</span><div class="appeal-actions"><button class="button" type="button" data-appeal-decision="rejected" data-appeal-id="${appeal.id}">Recusar</button><button class="button primary" type="button" data-appeal-decision="accepted" data-appeal-id="${appeal.id}">Aceitar</button></div></footer>` : `<div class="appeal-decision"><strong>Decisão por ${escapeHtml(appeal.reviewer_tag || "staff")}</strong><p>${escapeHtml(appeal.decision || "")}</p></div>`}
    </article>`;
  }).join("");
  const hasFilters = Boolean(state.appealSearch || state.appealAction || state.appealAssigned || state.appealFrom || state.appealTo);
  list.innerHTML = rows || emptyState(
    hasFilters ? "Nenhum resultado encontrado" : "Nenhuma apelação nesta fila",
    hasFilters ? "Ajuste ou limpe os filtros para ampliar a busca." : "Novas contestações dos membros aparecerão aqui.",
    "alert",
  );
  const start = data.total ? data.offset + 1 : 0;
  const end = Math.min(data.offset + data.appeals.length, data.total);
  document.querySelector("#appeal-results-meta").textContent = `${start}–${end} de ${formatNumber(data.total)} ${data.total === 1 ? "resultado" : "resultados"}`;
  document.querySelector("#appeal-pagination").innerHTML = data.total > data.limit
    ? `<button class="button small" type="button" data-appeal-page="previous" ${data.offset === 0 ? "disabled" : ""}>Anterior</button><span>Página ${Math.floor(data.offset / data.limit) + 1} de ${Math.ceil(data.total / data.limit)}</span><button class="button small" type="button" data-appeal-page="next" ${data.offset + data.appeals.length >= data.total ? "disabled" : ""}>Próxima</button>`
    : "";

  document.querySelectorAll("[data-appeal-status]").forEach((button) => button.addEventListener("click", () => {
    state.appealStatus = button.dataset.appealStatus;
    state.appealOffset = 0;
    loadAppealResults().catch((error) => toast(error.message, "error"));
  }));
  document.querySelectorAll("[data-appeal-page]").forEach((button) => button.addEventListener("click", () => {
    state.appealOffset += button.dataset.appealPage === "next" ? data.limit : -data.limit;
    loadAppealResults().catch((error) => toast(error.message, "error"));
  }));
  document.querySelectorAll("[data-copy-id]").forEach((button) => button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copyId);
      toast("ID copiado.");
    } catch (error) { toast("Não foi possível copiar o ID neste navegador.", "error"); }
  }));
  document.querySelectorAll("[data-appeal-decision]").forEach((button) => button.addEventListener("click", async () => {
    const accepted = button.dataset.appealDecision === "accepted";
    const appeal = data.appeals.find((item) => String(item.id) === button.dataset.appealId);
    if (!appeal) return toast("Esta apelação não está mais disponível.", "error");
    const decision = await appealDecisionModal(appeal, accepted);
    if (!decision) return;
    button.disabled = true;
    try {
      await api(`/api/appeals/${button.dataset.appealId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: button.dataset.appealDecision, decision }),
      });
    } catch (error) {
      button.disabled = false;
      toast(error.message, "error");
      return;
    }
    toast("Decisão registrada e membro notificado.");
    loadAppealResults().catch((error) => toast(`Decisão registrada, mas a fila não atualizou: ${error.message}`, "error"));
  }));
  document.querySelectorAll("[data-appeal-assignee]").forEach((select) => select.addEventListener("change", async () => {
    select.disabled = true;
    try {
      await api(`/api/appeals/${select.dataset.appealAssignee}/assignment`, {
        method: "PATCH",
        body: JSON.stringify({ assigneeId: select.value }),
      });
      toast(select.value ? "Responsável atualizado." : "Apelação removida da fila atribuída.");
      await loadAppealResults();
    } catch (error) {
      toast(error.message, "error");
      select.disabled = false;
    }
  }));
  document.querySelectorAll("[data-appeal-notes]").forEach((button) => button.addEventListener("click", async () => {
    const appeal = data.appeals.find((item) => String(item.id) === button.dataset.appealNotes);
    if (appeal) await openAppealNotes(appeal);
  }));
  document.querySelectorAll("[data-appeal-reverse]").forEach((button) => button.addEventListener("click", async () => {
    const appeal = data.appeals.find((item) => String(item.id) === button.dataset.appealReverse);
    if (!appeal) return toast("Esta apelação não está mais disponível.", "error");
    const reason = await appealReverseModal(appeal);
    if (!reason) return;
    button.disabled = true;
    try {
      await api(`/api/appeals/${appeal.id}/reverse`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
      toast("Punição revertida e registrada no histórico de moderação.");
      await loadAppealResults();
    } catch (error) {
      button.disabled = false;
      toast(error.message, "error");
    }
  }));
}

function renderAppealVolumeChart(daily) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - index));
    const key = date.toISOString().slice(0, 10);
    const row = daily.find((entry) => entry.date === key);
    return {
      label: new Intl.DateTimeFormat("pt-BR", { weekday: "short" }).format(date).replace(".", ""),
      submitted: Number(row?.submitted || 0),
      decided: Number(row?.decided || 0),
    };
  });
  const maximum = Math.max(1, ...days.flatMap((day) => [day.submitted, day.decided]));
  return `<div class="appeal-volume-chart">${days.map((day) => `<div class="appeal-volume-day"><div class="appeal-volume-bars"><span class="submitted" title="${day.submitted} enviadas" style="height:${Math.max(3, day.submitted / maximum * 100)}%"></span><span class="decided" title="${day.decided} decididas" style="height:${Math.max(3, day.decided / maximum * 100)}%"></span></div><span>${escapeHtml(day.label)}</span></div>`).join("")}</div>`;
}

function appealDecisionModal(appeal, accepted) {
  return new Promise((resolve) => {
    const action = accepted ? "aceitar" : "recusar";
    showModal(`<div class="modal-head"><div><span class="eyebrow">REVISÃO DA APELAÇÃO #${appeal.id}</span><h2>Confirmar ${action}</h2><p>${accepted ? "A decisão será registrada e enviada ao membro; a punição no Discord não é removida automaticamente." : "A decisão e a justificativa serão registradas e enviadas ao membro."}</p></div><button class="icon-button" type="button" data-appeal-cancel aria-label="Fechar">${icon("close")}</button></div>
      <div class="appeal-review-summary"><strong>${escapeHtml(appeal.member_tag)}</strong><span>Caso #${appeal.action_id} · ${escapeHtml(appeal.action)}</span></div>
      <form class="appeal-decision-form" id="appeal-decision-form"><div class="field"><label for="appeal-decision-text">Justificativa da decisão</label><textarea class="textarea" id="appeal-decision-text" name="decision" minlength="5" maxlength="1000" required placeholder="Explique a decisão de forma clara para o membro."></textarea><small>Entre 5 e 1.000 caracteres. Esta justificativa ficará no histórico.</small></div><div class="modal-foot"><button class="button" type="button" data-appeal-cancel>Voltar</button><button class="button ${accepted ? "primary" : "danger"}" type="submit">Confirmar ${action}</button></div></form>`);
    const backdrop = document.querySelector(".modal-backdrop");
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) resolve("");
    });
    document.querySelectorAll("[data-appeal-cancel]").forEach((button) => button.addEventListener("click", () => {
      closeModal();
      resolve("");
    }));
    const form = document.querySelector("#appeal-decision-form");
    const textarea = document.querySelector("#appeal-decision-text");
    textarea.focus();
    textarea.addEventListener("input", () => textarea.setCustomValidity(""));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const decision = new FormData(form).get("decision").trim();
      if (decision.length < 5) {
        textarea.setCustomValidity("A justificativa precisa ter pelo menos 5 caracteres.");
        textarea.reportValidity();
        return;
      }
      closeModal();
      resolve(decision);
    });
  });
}

async function openAppealNotes(appeal) {
  try {
    const { notes } = await api(`/api/appeals/${appeal.id}/notes`);
    const rows = notes.map((note) => `<article class="appeal-note"><header><strong>${escapeHtml(note.actor_tag)}</strong><time>${formatDate(note.created_at)}</time></header><p>${escapeHtml(note.note)}</p></article>`).join("");
    showModal(`<div class="modal-head"><div><span class="eyebrow">ACESSO RESTRITO À EQUIPE</span><h2>Notas internas · Apelação #${appeal.id}</h2><p>Estas observações não são exibidas ao membro.</p></div><button class="icon-button" type="button" data-appeal-note-close aria-label="Fechar">${icon("close")}</button></div>
      <div class="appeal-notes-list">${rows || emptyState("Sem notas internas", "Adicione contexto útil para a próxima pessoa da equipe.", "note")}</div>
      <form class="appeal-note-form" id="appeal-note-form"><label class="field"><span>Adicionar nota</span><textarea class="textarea" name="note" maxlength="2000" required placeholder="Registre contexto privado para a equipe."></textarea></label><div class="modal-foot"><button class="button" type="button" data-appeal-note-close>Fechar</button><button class="button primary" type="submit">Salvar nota</button></div></form>`);
    document.querySelectorAll("[data-appeal-note-close]").forEach((button) => button.addEventListener("click", closeModal));
    const form = document.querySelector("#appeal-note-form");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector("[type=submit]");
      button.disabled = true;
      try {
        const note = new FormData(form).get("note").trim();
        await api(`/api/appeals/${appeal.id}/notes`, {
          method: "POST",
          body: JSON.stringify({ note }),
        });
        closeModal();
        toast("Nota interna salva.");
        await loadAppealResults();
      } catch (error) {
        button.disabled = false;
        toast(error.message, "error");
      }
    });
  } catch (error) {
    toast(error.message, "error");
  }
}

function appealReverseModal(appeal) {
  return new Promise((resolve) => {
    const reverseLabels = { ban: "desbanir o membro", timeout: "remover o timeout", warn: "remover a advertência" };
    const action = reverseLabels[appeal.action];
    if (!action) return resolve("");
    showModal(`<div class="modal-head"><div><span class="eyebrow">REVERSÃO AUDITADA · APELAÇÃO #${appeal.id}</span><h2>Confirmar reversão</h2><p>Esta ação será executada pelo sistema de moderação e registrada no histórico, incluindo responsável e justificativa.</p></div><button class="icon-button" type="button" data-appeal-reverse-cancel aria-label="Fechar">${icon("close")}</button></div>
      <div class="appeal-review-summary"><strong>${escapeHtml(appeal.member_tag)}</strong><span>O NineX vai ${action} no Discord.</span></div>
      <form class="appeal-decision-form" id="appeal-reverse-form"><div class="field"><label for="appeal-reverse-reason">Justificativa</label><textarea class="textarea" id="appeal-reverse-reason" name="reason" minlength="5" maxlength="950" required placeholder="Explique por que esta punição está sendo revertida."></textarea><small>Entre 5 e 950 caracteres.</small></div><div class="modal-foot"><button class="button" type="button" data-appeal-reverse-cancel>Voltar</button><button class="button primary" type="submit">Confirmar reversão</button></div></form>`);
    document.querySelectorAll("[data-appeal-reverse-cancel]").forEach((button) => button.addEventListener("click", () => {
      closeModal();
      resolve("");
    }));
    document.querySelector(".modal-backdrop").addEventListener("click", (event) => {
      if (event.target === event.currentTarget) resolve("");
    });
    document.querySelector("#appeal-reverse-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const reason = new FormData(event.currentTarget).get("reason").trim();
      if (reason.length < 5) return;
      closeModal();
      resolve(reason);
    });
  });
}

function renderReportAttachments() {
  const holder = document.querySelector("#staff-report-file-list");
  if (!holder) return;
  holder.innerHTML = state.reportAttachments.map((file, index) => `
    <div class="report-file-row">
      <span class="report-file-type">${file.type.startsWith("video/") ? "VID" : "IMG"}</span>
      <span class="report-file-name">${escapeHtml(file.name)}<small>${(file.size / (1024 * 1024)).toFixed(1)} MB</small></span>
      <button type="button" class="icon-button" data-remove-report-file="${index}" aria-label="Remover ${escapeHtml(file.name)}">×</button>
    </div>`).join("");
  holder.querySelectorAll("[data-remove-report-file]").forEach((button) => button.addEventListener("click", () => {
    state.reportAttachments.splice(Number(button.dataset.removeReportFile), 1);
    renderReportAttachments();
  }));
}

function addReportAttachments(files) {
  const nextFiles = [...state.reportAttachments, ...files];
  const invalidType = nextFiles.find((file) => !REPORT_UPLOAD_TYPES.has(file.type));
  const invalidSize = nextFiles.find((file) => file.size > REPORT_UPLOAD_LIMITS.fileSize);
  const totalSize = nextFiles.reduce((total, file) => total + file.size, 0);
  if (nextFiles.length > REPORT_UPLOAD_LIMITS.files || totalSize > REPORT_UPLOAD_LIMITS.totalSize
    || invalidType || invalidSize) {
    const message = invalidType
      ? `Formato não aceito: ${invalidType.name}`
      : invalidSize ? `Cada arquivo pode ter até 25 MB: ${invalidSize.name}`
        : "Anexe até 5 arquivos e 50 MB por mensagem.";
    toast(message, "error");
    return false;
  }
  state.reportAttachments = nextFiles;
  renderReportAttachments();
  return true;
}

function bindReportComposer(form) {
  const textarea = form.querySelector("textarea[name=message]");
  const input = form.querySelector("#staff-report-files");
  const picker = form.querySelector("#staff-report-files-trigger");
  textarea.value = state.reportDraftId === state.reportId ? state.reportDraft : "";
  textarea.addEventListener("input", () => {
    state.reportDraft = textarea.value;
    state.reportDraftId = state.reportId;
  });
  textarea.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    if (!form.querySelector("[type=submit]")?.disabled) form.requestSubmit();
  });
  picker.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    addReportAttachments(Array.from(input.files || []));
    input.value = "";
    textarea.focus();
  });
  form.addEventListener("dragover", (event) => {
    event.preventDefault();
    form.classList.add("dragover");
  });
  form.addEventListener("dragleave", (event) => {
    if (!form.contains(event.relatedTarget)) form.classList.remove("dragover");
  });
  form.addEventListener("drop", (event) => {
    event.preventDefault();
    form.classList.remove("dragover");
    addReportAttachments(Array.from(event.dataTransfer?.files || []));
    textarea.focus();
  });
}

async function renderReports() {
  const status = state.reportStatus === "closed" ? "closed" : "active";
  const { reports } = await api(`/api/report-tickets?status=${status}`);
  const statuses = [
    ["active", "Abertos"],
    ["closed", "Encerrados"],
  ];
  state.reportId = state.reportId && reports.some((report) => Number(report.id) === Number(state.reportId))
    ? Number(state.reportId) : reports.length ? Number(reports[0].id) : null;
  const detail = state.reportId ? await api(`/api/report-tickets/${state.reportId}`) : null;
  const ticketList = reports.map((report) => `<button type="button" class="report-ticket-item ${Number(report.id) === state.reportId ? "active" : ""}" data-report-open="${report.id}">
    <span class="report-ticket-top"><strong>Denúncia #${report.id}</strong><span class="badge ${report.conversation_status === "closed" ? "" : "green"}">${report.conversation_status === "closed" ? "Encerrado" : "Em andamento"}</span></span>
    <span class="report-ticket-target">Sobre ${escapeHtml(report.target_tag || "membro")}</span>
    <span class="report-ticket-preview">${escapeHtml(report.reporter_tag)} · ${report.assignee_tag ? `responsável ${escapeHtml(report.assignee_tag)} · ` : "sem responsável · "}${escapeHtml(report.last_message || "Sem mensagens")}</span>
    <time>${formatDate(report.updated_at)}</time>
  </button>`).join("");
  const thread = detail ? detail.messages.map((message) => `<div class="report-chat-row ${message.author_type === "staff" ? "own" : ""}">
    <span class="report-chat-avatar ${message.author_type}">${initials(message.author_tag)}</span>
    <article class="report-message">
      <header><strong>${escapeHtml(message.author_tag)}<span>${message.author_type === "staff" ? "Equipe" : "Membro"}</span></strong><time>${formatDate(message.created_at)}</time></header>
      ${message.body ? `<p>${escapeHtml(message.body).replace(/\n/g, "<br>")}</p>` : ""}
      ${message.attachments.length ? `<div class="report-attachment-grid">${message.attachments.map((attachment) => {
        const url = `/api/reports/${detail.report.id}/attachments/${attachment.id}`;
        const name = escapeHtml(attachment.original_name);
        return attachment.content_type.startsWith("image/")
          ? `<a class="report-attachment report-attachment-image" href="${url}" target="_blank" rel="noopener noreferrer"><img src="${url}" alt="${name}" loading="lazy"><span>${name}</span></a>`
          : `<div class="report-attachment report-attachment-video"><video src="${url}" controls preload="metadata"></video><span>${name}</span></div>`;
      }).join("")}</div>` : ""}
    </article>
  </div>`).join("") : "";
  const isClosed = detail?.report.conversation_status === "closed";
  document.querySelector("#page-content").innerHTML = `${pageHeading("reports")}
    <div class="toolbar appeal-tabs report-status-tabs"><div class="report-queue-label"><strong>Caixa de entrada</strong><span>As conversas abertas permanecem nesta lista até serem encerradas.</span></div><div class="report-queue-filters">${statuses.map(([key, label]) => `<button class="button ${status === key ? "primary" : ""}" data-report-status="${key}">${label}</button>`).join("")}</div><span class="subtle-copy">${reports.length} atendimentos</span></div>
    <div class="report-inbox-layout">
      <aside class="card report-inbox-list">${ticketList || emptyState("Fila vazia", "Não há atendimentos nesta categoria.", "file")}</aside>
      <section class="card report-staff-thread">
        ${detail ? `<header class="report-thread-header"><div class="report-chat-contact"><span class="report-chat-avatar reporter">${initials(detail.report.reporter_tag)}</span><div><span class="eyebrow">ATENDIMENTO #${detail.report.id}</span><h2>Sobre ${escapeHtml(detail.report.target_tag || "membro")}</h2><p>${escapeHtml(detail.report.reporter_tag)} · ${escapeHtml(detail.report.reporter_id)} · ${detail.report.assignee_tag ? `responsável ${escapeHtml(detail.report.assignee_tag)}` : "sem responsável"}</p></div></div><div class="report-staff-thread-actions"><span class="badge ${isClosed ? "" : "green"}">${isClosed ? "Encerrado" : "Em andamento"}</span>${isClosed ? `<button class="button small" data-report-action="reopen">Reabrir</button>` : `<button class="button small danger" data-report-action="close">Encerrar</button>`}</div></header>
          ${detail.report.evidence_url ? `<a class="report-evidence-link" href="${escapeHtml(detail.report.evidence_url)}" target="_blank" rel="noopener noreferrer">Abrir evidência externa</a>` : ""}
          <div id="report-staff-conversation" class="report-conversation">${thread || emptyState("Conversa vazia", "As mensagens aparecerão aqui.", "file")}</div>
          ${isClosed ? `<div class="report-closed-note">Atendimento encerrado. Reabra para continuar respondendo.</div>` : `<form id="report-staff-reply" class="report-reply-form"><textarea class="textarea" id="staff-report-message" name="message" maxlength="4000" placeholder="Escreva uma mensagem para o membro..." aria-label="Mensagem para o membro"></textarea><div class="report-reply-controls"><button type="button" class="report-attach-button" id="staff-report-files-trigger"><span aria-hidden="true">+</span> Anexar arquivos</button><input id="staff-report-files" type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif,video/mp4,video/quicktime,video/webm" multiple hidden><span class="subtle-copy">Arraste anexos · Enter envia · Shift+Enter quebra linha</span><button class="button primary" type="submit">Enviar</button></div><div id="staff-report-file-list" class="report-file-list"></div></form>`}`
          : emptyState("Selecione um atendimento", "Abra uma denúncia na lista para ler e responder à conversa.", "file")}
      </section>
    </div>`;
  document.querySelectorAll("[data-report-status]").forEach((button) => button.addEventListener("click", () => {
    state.reportStatus = button.dataset.reportStatus;
    state.reportId = null;
    state.reportAttachments = [];
    state.reportDraft = "";
    state.reportDraftId = null;
    renderReports();
  }));
  document.querySelectorAll("[data-report-open]").forEach((button) => button.addEventListener("click", () => {
    state.reportId = Number(button.dataset.reportOpen);
    state.reportAttachments = [];
    state.reportDraft = "";
    state.reportDraftId = null;
    renderReports();
  }));
  document.querySelector("[data-report-action]")?.addEventListener("click", async (event) => {
    const statusValue = event.currentTarget.dataset.reportAction === "close" ? "closed" : "waiting_staff";
    try {
      await api(`/api/report-tickets/${state.reportId}`, { method: "PATCH", body: JSON.stringify({ status: statusValue }) });
      toast(statusValue === "closed" ? "Atendimento encerrado." : "Atendimento reaberto.");
      state.reportStatus = statusValue === "closed" ? "closed" : "active";
      state.reportAttachments = [];
      state.reportDraft = "";
      state.reportDraftId = null;
      renderReports();
    } catch (error) { toast(error.message, "error"); }
  });
  const replyForm = document.querySelector("#report-staff-reply");
  replyForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = replyForm.querySelector("button[type=submit]");
    const message = replyForm.querySelector("textarea[name=message]").value.trim();
    if (!message && !state.reportAttachments.length) {
      toast("Escreva uma mensagem ou adicione um anexo.", "error");
      return;
    }
    button.disabled = true;
    try {
      const payload = new FormData();
      payload.set("message", message);
      state.reportAttachments.forEach((file) => payload.append("attachments", file, file.name));
      await api(`/api/report-tickets/${state.reportId}/messages`, {
        method: "POST",
        body: payload,
      });
      state.reportAttachments = [];
      state.reportDraft = "";
      state.reportDraftId = null;
      toast("Resposta enviada ao autor.");
      renderReports();
    } catch (error) {
      button.disabled = false;
      toast(error.message, "error");
    }
  });
  if (replyForm) {
    bindReportComposer(replyForm);
    renderReportAttachments();
  }
  const conversation = document.querySelector("#report-staff-conversation");
  if (conversation) conversation.scrollTop = conversation.scrollHeight;
}

function ticketAttachmentMarkup(attachment) {
  const url = escapeHtml(attachment.url || "");
  const name = escapeHtml(attachment.name || "Anexo");
  const safeUrl = (url.startsWith("/") && !url.startsWith("//")) || url.startsWith("https://");
  if (!safeUrl) return "";
  if ((attachment.contentType || "").startsWith("image/")) {
    return `<a class="report-attachment report-attachment-image" href="${url}" target="_blank" rel="noopener noreferrer"><img src="${url}" alt="${name}" loading="lazy"><span>${name}</span></a>`;
  }
  if ((attachment.contentType || "").startsWith("video/")) {
    return `<div class="report-attachment report-attachment-video"><video src="${url}" controls preload="metadata"></video><span>${name}</span></div>`;
  }
  return `<a class="ticket-attachment-link" href="${url}" target="_blank" rel="noopener noreferrer" download>${name}</a>`;
}

async function ticketOperation(id, operation) {
  if (operation === "transcript") {
    state.selectedTicketId = Number(id);
    return renderTickets();
  }
  let note = "";
  if (operation === "note") {
    try {
      const { notes } = await api(`/api/tickets/${id}`);
      note = await promptModal("Observação interna", "A nota ficará visível para a equipe autorizada.", notes);
    } catch (error) { return toast(error.message, "error"); }
  }
  if (operation === "note" && !note) return;
  if (["close", "reopen"].includes(operation) && !window.confirm(operation === "close" ? "Encerrar este atendimento?" : "Reabrir este atendimento?")) return;
  try {
    const result = await api(`/api/tickets/${id}`, { method: "PATCH", body: JSON.stringify({ operation, ...(operation === "note" ? { note } : {}) }) });
    if (result.warning) toast(result.warning, "error");
    else if (operation === "close") toast("Ticket encerrado. A avaliação está disponível no portal do membro.");
    else toast(operation === "note" ? "Nota interna registrada." : `Atendimento ${operation === "reopen" ? "reaberto" : "assumido"}.`);
    renderTickets();
  } catch (error) { toast(error.message, "error"); }
}

function dateInputValue(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

async function renderAdminOverview() {
  const [summary, status] = await Promise.all([api("/api/server-summary"), api("/api/status")]);
  const end = new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - 29);
  const cards = [
    ["Membros", summary.members, "users", "Total informado pelo Discord"],
    ["Tickets abertos", summary.openTickets, "ticket", "Atendimentos em andamento"],
    ["Apelações pendentes", summary.pendingAppeals, "alert", "Aguardando decisão da staff"],
    ["Denúncias pendentes", summary.pendingReports, "file", "Relatos aguardando análise"],
    ["Salas agendadas", summary.upcomingStreamSchedules, "monitor", "Prontas para publicação no horário"],
    ["Registros de auditoria", summary.auditEntries, "history", "Histórico persistente"],
    ["Canais do servidor", summary.channels, "server", "Canais visíveis ao bot"],
  ];
  const automations = [
    ["Boas-vindas", summary.welcomeConfigured],
    ["Despedida", summary.farewellConfigured],
    ["Cargo automático", summary.autoRoleConfigured],
    ["Anti-spam", summary.antiSpamEnabled],
    ["Mensagens repetidas", summary.antiRepeatEnabled],
    ["Excesso de menções", summary.mentionFloodEnabled],
    ["Alerta anti-raid", summary.raidEnabled],
    ["Honeypot", summary.honeypotConfigured],
    ["Logs de entrada/saída", summary.joinLeaveLogsEnabled],
  ];
  const shortcuts = [
    ["channels", "Canais e logs", "Configure auditoria e canais do bot.", "server", "settings.manage"],
    ["automation", "Automações", "Mensagens, proteção e anúncios.", "bell", "settings.manage"],
    ["integration", "Bot e comandos", "Conexão e recursos disponíveis.", "link", "settings.manage"],
    ["roles", "Cargos e permissões", "Acesso, cargos e hierarquia.", "shield", "roles.manage"],
    ["settings", "Segurança e acesso", "Sessões, OAuth e controles.", "settings", "settings.manage"],
  ];
  document.querySelector("#page-content").innerHTML = `${pageHeading("admin", `<button class="button primary" data-go="automation">${icon("bell")}Gerenciar automações</button>`)}
    <section class="admin-server-banner">
      <span class="admin-server-symbol">${icon("server")}</span>
      <div class="admin-server-copy"><span>AMBIENTE CONECTADO</span><strong>${escapeHtml(summary.name)}</strong></div>
      <div class="admin-server-health"><span class="status-dot ${summary.botConnected ? "" : "offline"}"></span><span>${summary.botConnected ? "Bot online" : "Bot desconectado"}</span><i></i><span>${status.configured ? "OAuth configurado" : "Configuração pendente"}</span></div>
    </section>
    <div class="stats-grid">${cards.map(([label, value, symbol, hint]) => `<article class="card stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon(symbol)}</span></div><strong class="stat-value">${formatNumber(value)}</strong><div class="stat-foot">${hint}</div></article>`).join("")}</div>
    <div class="admin-console-grid">
      <article class="card admin-console-card">
        <div class="admin-section-heading"><div><span class="eyebrow">CONTROLES</span><h2>Módulos administrativos</h2><p>Acesse uma área para revisar ou atualizar as configurações.</p></div><span class="badge">${summary.staffRoles} cargos staff</span></div>
        <div class="admin-shortcut-grid">${shortcuts.filter(([, , , , permission]) => hasPermission(permission)).map(([page, title, description, glyph]) => `<button class="admin-shortcut" data-go="${page}"><span class="admin-shortcut-icon">${icon(glyph)}</span><span class="admin-shortcut-copy"><strong>${title}</strong><small>${description}</small></span><span class="admin-shortcut-arrow">${icon("chevron")}</span></button>`).join("")}</div>
      </article>
      <article class="card admin-console-card">
        <div class="admin-section-heading"><div><span class="eyebrow">CONFIGURAÇÃO</span><h2>Estado das automações</h2><p>Resumo dos recursos salvos para este servidor.</p></div></div>
        <div class="admin-automation-list">${automations.map(([label, enabled]) => `<div class="admin-state-row"><span>${label}</span><span class="admin-state-value ${enabled ? "is-on" : ""}"><i></i>${enabled ? "Ativa" : "Inativa"}</span></div>`).join("")}
          <div class="admin-state-row admin-announcement-state"><span>Anúncios pendentes</span><strong>${formatNumber(summary.pendingAnnouncements)}</strong></div>
        </div>
        <button class="button admin-inline-action" data-go="automation">Abrir automações ${icon("arrow")}</button>
      </article>
    </div>
    <article class="card admin-console-card admin-export-card">
      <div class="admin-section-heading"><div><span class="eyebrow">AUDITORIA</span><h2>Exportar registros</h2><p>Baixe ações de moderação e eventos da equipe em CSV. Período máximo de 90 dias e até 5.000 registros.</p></div><span class="admin-export-mark">${icon("file")}</span></div>
      <form id="audit-export-form" class="audit-export-form"><div class="field"><label for="audit-from">De</label><input class="input" type="date" id="audit-from" name="from" value="${dateInputValue(start)}" required></div><div class="field"><label for="audit-to">Até</label><input class="input" type="date" id="audit-to" name="to" value="${dateInputValue(end)}" required></div><button class="button primary" type="submit">Baixar CSV ${icon("arrow")}</button></form>
    </article>`;
  document.querySelector("#audit-export-form").addEventListener("submit", downloadAuditExport);
}

async function downloadAuditExport(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const from = form.get("from");
  const to = form.get("to");
  try {
    const response = await fetch(`/api/admin/audit.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, {
      credentials: "same-origin",
    });
    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || "Não foi possível exportar a auditoria.");
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `ninex-auditoria-${from}-a-${to}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Arquivo de auditoria baixado.");
  } catch (error) { toast(error.message, "error"); }
}

function selectOptions(items, selected, emptyLabel, typeLabel) {
  const exists = items.some((item) => item.id === selected);
  const stale = selected && !exists
    ? `<option value="${escapeHtml(selected)}" selected>${typeLabel} não localizado · ${escapeHtml(selected)}</option>`
    : "";
  return `<option value="">${emptyLabel}</option>${stale}${items.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === selected ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}`;
}

async function renderChannels() {
  const [settings, channels] = await Promise.all([api("/api/settings"), api("/api/admin/channels")]);
  document.querySelector("#page-content").innerHTML = `${pageHeading("channels")}<div class="admin-module-grid"><article class="card content-card"><h2 class="section-title">Canais do servidor</h2><p class="section-caption">Configure onde o bot publica notificações e mantém a mensagem sincronizada do elenco.</p><form id="channel-settings-form" class="settings-form"><div class="field"><label for="log-channel">Canal de logs</label><select class="select" name="logChannelId" id="log-channel">${selectOptions(channels.textChannels, settings.settings.log_channel_id || "", "Não enviar notificações de log", "Canal atual")}</select><small>O histórico de moderação permanece no banco mesmo quando as notificações estão desativadas.</small></div><div class="field"><label for="roster-channel">Canal do elenco público</label><select class="select" name="rosterChannelId" id="roster-channel">${selectOptions(channels.textChannels, settings.settings.roster_channel_id || "", "Não publicar no Discord", "Canal atual")}</select><small>O bot cria uma mensagem Components V2 com o elenco e o link do site; alterações no elenco editam essa mesma mensagem. Precisa de Ver Canal, Ler Histórico e Enviar Mensagens.</small></div><div class="settings-footer"><button class="button primary" type="submit">Salvar canais</button><span class="subtle-copy">${settings.updatedAt ? `Atualizado em ${formatDate(settings.updatedAt)}` : "Sem alterações recentes"}</span></div></form></article><article class="card content-card"><h2 class="section-title">Canais disponíveis</h2><p class="section-caption">A lista inclui apenas canais onde o bot pode visualizar e enviar mensagens.</p><div class="admin-channel-list">${channels.textChannels.map((channel) => `<div class="log-line"><strong>#${escapeHtml(channel.name)}</strong><span class="subtle-copy">${escapeHtml(channel.id)}</span></div>`).join("") || emptyState("Nenhum canal disponível", "Verifique as permissões do bot no servidor.", "server")}</div></article></div>`;
  document.querySelector("#channel-settings-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/settings", { method: "PATCH", body: JSON.stringify({
        logChannelId: form.get("logChannelId"),
        rosterChannelId: form.get("rosterChannelId"),
      }) });
      toast("Canais atualizados. A mensagem do elenco será sincronizada pelo bot.");
      renderChannels();
    } catch (error) { toast(error.message, "error"); }
  });
}

async function renderAutomation() {
  const [settings, channels, options, announcementData] = await Promise.all([
    api("/api/settings"),
    api("/api/admin/channels"),
    api("/api/admin/automation-options"),
    api("/api/announcements"),
  ]);
  const saved = settings.settings;
  const channelOptions = (selected) => selectOptions(channels.textChannels, selected || "", "Selecione um canal", "Canal atual");
  const automodExemptRoles = new Set((saved.automod_exempt_role_ids || "").split(",").filter(Boolean));
  const scheduledRows = announcementData.announcements.map((item) => {
    const status = {
      pending: ["Pendente", "amber"],
      sending: ["Enviando", "purple"],
      sent: ["Enviado", "green"],
      failed: ["Falhou", "red"],
      cancelled: ["Cancelado", ""],
    }[item.status] || [item.status, ""];
    return `<tr><td>#${item.id}</td><td>${formatDate(item.send_at)}</td><td><span class="badge ${status[1]}">${status[0]}</span></td><td>${escapeHtml(item.content.slice(0, 100))}${item.content.length > 100 ? "…" : ""}${item.error ? `<span class="subtle-copy"><br>${escapeHtml(item.error)}</span>` : ""}</td><td>${item.status === "pending" ? `<button class="button small danger" data-cancel-announcement="${item.id}">Cancelar</button>` : ""}</td></tr>`;
  }).join("");
  const localDateTime = (date) => {
    const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return adjusted.toISOString().slice(0, 16);
  };
  document.querySelector("#page-content").innerHTML = `${pageHeading("automation")}
    <form id="automation-settings-form">
      <div class="automation-grid">
        <article class="card content-card automation-card">
          <div class="card-heading"><div><h2>Mensagens de entrada e saída</h2><p>As configurações ficam salvas no banco e continuam após reiniciar.</p></div></div>
          <label class="toggle-row"><input type="checkbox" name="welcomeEnabled" ${saved.welcome_enabled !== "false" ? "checked" : ""}><span class="toggle-switch"></span><span>Enviar boas-vindas</span></label>
          <div class="field"><label for="welcome-channel">Canal de boas-vindas</label><select class="select" name="welcomeChannelId" id="welcome-channel">${channelOptions(saved.welcome_channel_id)}</select></div>
          <div class="field"><label for="welcome-message">Mensagem</label><textarea class="textarea" name="welcomeMessage" id="welcome-message" maxlength="500" placeholder="Bem-vindo(a), {user}, ao {server}!">${escapeHtml(saved.welcome_message || "")}</textarea><small>Variáveis: <code>{user}</code>, <code>{username}</code> e <code>{server}</code>.</small></div>
          <div class="automation-separator"></div>
          <label class="toggle-row"><input type="checkbox" name="farewellEnabled" ${saved.farewell_enabled === "true" ? "checked" : ""}><span class="toggle-switch"></span><span>Enviar despedida</span></label>
          <div class="field"><label for="farewell-channel">Canal de despedida</label><select class="select" name="farewellChannelId" id="farewell-channel">${channelOptions(saved.farewell_channel_id)}</select></div>
          <div class="field"><label for="farewell-message">Mensagem</label><textarea class="textarea" name="farewellMessage" id="farewell-message" maxlength="500" placeholder="Até mais, {username}!">${escapeHtml(saved.farewell_message || "")}</textarea><small>Variáveis: <code>{user}</code> (sem menção), <code>{username}</code> e <code>{server}</code>.</small></div>
        </article>
        <article class="card content-card automation-card">
          <div class="card-heading"><div><h2>Proteção e equipe</h2><p>Recursos de moderação automática ficam desativados até serem habilitados.</p></div></div>
          <label class="toggle-row"><input type="checkbox" name="joinLeaveLogsEnabled" ${saved.join_leave_logs_enabled !== "false" ? "checked" : ""}><span class="toggle-switch"></span><span>Registrar entradas e saídas no canal de logs</span></label>
          <div class="automation-separator"></div>
          <label class="toggle-row"><input type="checkbox" name="autoRoleEnabled" ${saved.auto_role_enabled === "true" ? "checked" : ""}><span class="toggle-switch"></span><span>Atribuir cargo automático ao entrar</span></label>
          <div class="field"><label for="auto-role">Cargo seguro para novos membros</label><select class="select" name="autoRoleId" id="auto-role">${selectOptions(options.assignableRoles, saved.auto_role_id || "", "Não atribuir cargo", "Cargo atual")}</select><small>${options.canManageRoles ? "Cargos administrativos, gerenciados ou acima do bot são excluídos." : "O bot precisa de Gerenciar Cargos para atribuir cargos."}</small></div>
          <div class="automation-separator"></div>
          <label class="toggle-row"><input type="checkbox" name="antiSpamEnabled" ${saved.anti_spam_enabled === "true" ? "checked" : ""}><span class="toggle-switch"></span><span>Aplicar timeout automático por spam</span></label>
          <div class="automation-number-grid">
            <div class="field"><label for="anti-spam-count">Mensagens</label><input class="input" type="number" id="anti-spam-count" name="antiSpamMaxMessages" min="3" max="30" value="${escapeHtml(saved.anti_spam_max_messages || "6")}" required></div>
            <div class="field"><label for="anti-spam-window">Em segundos</label><input class="input" type="number" id="anti-spam-window" name="antiSpamWindowSeconds" min="2" max="60" value="${escapeHtml(saved.anti_spam_window_seconds || "5")}" required></div>
            <div class="field"><label for="anti-spam-timeout">Timeout (minutos)</label><input class="input" type="number" id="anti-spam-timeout" name="antiSpamTimeoutMinutes" min="1" max="40320" value="${escapeHtml(saved.anti_spam_timeout_minutes || "5")}" required></div>
          </div>
          <div class="automation-separator"></div>
          <label class="toggle-row"><input type="checkbox" name="antiRepeatEnabled" ${saved.anti_repeat_enabled === "true" ? "checked" : ""}><span class="toggle-switch"></span><span>Detectar mensagens repetidas</span></label>
          <div class="automation-number-grid">
            <div class="field"><label for="repeat-count">Repetições</label><input class="input" type="number" id="repeat-count" name="antiRepeatCount" min="2" max="20" value="${escapeHtml(saved.anti_repeat_count || "3")}" required></div>
            <div class="field"><label for="repeat-window">Em segundos</label><input class="input" type="number" id="repeat-window" name="antiRepeatWindowSeconds" min="2" max="60" value="${escapeHtml(saved.anti_repeat_window_seconds || "10")}" required></div>
            <div class="field"><label for="repeat-timeout">Timeout (minutos)</label><input class="input" type="number" id="repeat-timeout" name="antiRepeatTimeoutMinutes" min="1" max="40320" value="${escapeHtml(saved.anti_repeat_timeout_minutes || "5")}" required></div>
          </div>
          <div class="automation-separator"></div>
          <label class="toggle-row"><input type="checkbox" name="mentionFloodEnabled" ${saved.mention_flood_enabled === "true" ? "checked" : ""}><span class="toggle-switch"></span><span>Aplicar timeout por excesso de menções</span></label>
          <div class="automation-number-grid">
            <div class="field"><label for="mention-flood-max">Menções no limite</label><input class="input" type="number" id="mention-flood-max" name="mentionFloodMax" min="2" max="20" value="${escapeHtml(saved.mention_flood_max || "5")}" required></div>
            <div class="field"><label for="mention-timeout">Timeout (minutos)</label><input class="input" type="number" id="mention-timeout" name="mentionFloodTimeoutMinutes" min="1" max="40320" value="${escapeHtml(saved.mention_flood_timeout_minutes || "10")}" required></div>
          </div>
          <div class="automation-separator"></div>
          <label class="toggle-row"><input type="checkbox" name="raidEnabled" ${saved.raid_enabled === "true" ? "checked" : ""}><span class="toggle-switch"></span><span>Alertar sobre entradas em massa</span></label>
          <label class="toggle-row"><input type="checkbox" name="raidLockdownEnabled" ${saved.raid_lockdown_enabled === "true" ? "checked" : ""} ${options.canManageGuild ? "" : "disabled"}><span class="toggle-switch"></span><span>Elevar verificação do servidor por 10 minutos durante um alerta</span></label>
          <div class="automation-number-grid">
            <div class="field"><label for="raid-threshold">Entradas</label><input class="input" type="number" id="raid-threshold" name="raidJoinThreshold" min="3" max="100" value="${escapeHtml(saved.raid_join_threshold || "8")}" required></div>
            <div class="field"><label for="raid-window">Em segundos</label><input class="input" type="number" id="raid-window" name="raidWindowSeconds" min="5" max="120" value="${escapeHtml(saved.raid_window_seconds || "10")}" required></div>
          </div>
          <small>${options.canManageGuild ? "A contenção restaura automaticamente o nível de verificação anterior após 10 minutos." : "O bot precisa de Gerenciar Servidor para ativar a contenção; alertas continuam disponíveis."}</small>
          <div class="automation-separator"></div>
          <div class="field"><label for="automod-exempt-roles">Cargos isentos da moderação automática</label><select class="select automod-role-select" id="automod-exempt-roles" name="automodExemptRoleIds" multiple size="5">${options.automodRoles.map((role) => `<option value="${escapeHtml(role.id)}" ${automodExemptRoles.has(role.id) ? "selected" : ""}>${escapeHtml(role.name)}</option>`).join("")}</select><small>Administradores e cargos staff autorizados também são sempre isentos. Use Ctrl ou Command para selecionar vários cargos.</small></div>
          <small>Membros com acesso staff e administradores são excluídos. O timeout e o responsável ficam no histórico de moderação.</small>
        </article>
        <article class="card content-card automation-card">
          <div class="card-heading"><div><h2>Canal honeypot</h2><p>O autor recebe timeout de três dias e tem suas mensagens dos últimos sete dias apagadas.</p></div><span class="badge ${saved.honeypot_enabled === "false" ? "" : "purple"}">${saved.honeypot_enabled === "false" ? "Desativado" : "Ativo"}</span></div>
          <label class="toggle-row"><input type="checkbox" name="honeypotEnabled" ${saved.honeypot_enabled !== "false" ? "checked" : ""}><span class="toggle-switch"></span><span>Ativar timeout e limpeza automáticos</span></label>
          <div class="field"><label for="honeypot-channel">Canal protegido</label><select class="select" name="honeypotChannelId" id="honeypot-channel">${channelOptions(saved.honeypot_channel_id)}</select><small>O bot precisa de Ver Canal, Ler Histórico, Enviar Mensagens, Gerenciar Mensagens e Moderar Membros.</small></div>
          <div class="field"><label for="honeypot-message">Aviso publicado pelo bot</label><textarea class="textarea" name="honeypotMessage" id="honeypot-message" maxlength="2000" rows="6" required>${escapeHtml(saved.honeypot_message || "")}</textarea></div>
          <p class="admin-warning">Qualquer mensagem de usuário nesse canal aciona a expulsão. Bots são ignorados. Confirme o canal antes de ativar.</p>
        </article>
        <article class="card content-card automation-card">
          <div class="card-heading"><div><h2>Pré-visualizar mensagem</h2><p>Envia uma amostra ao canal selecionado, sem mencionar usuários.</p></div></div>
          <div class="field"><label for="preview-kind">Automação</label><select class="select" id="preview-kind"><option value="welcome">Boas-vindas</option><option value="farewell">Despedida</option><option value="honeypot">Honeypot</option></select></div>
          <button class="button" type="button" id="preview-automation">Enviar prévia ao Discord</button>
          <div class="automation-save-row"><button class="button primary" type="submit">Salvar automações</button><span class="subtle-copy">${settings.updatedAt ? `Último salvamento: ${formatDate(settings.updatedAt)}` : "Ainda não há alterações salvas."}</span></div>
        </article>
      </div>
    </form>
    <article class="card content-card automation-card schedule-card">
      <div class="card-heading"><div><h2>Anúncios agendados</h2><p>Mensagens e horários ficam persistidos; menções automáticas são bloqueadas.</p></div></div>
      <form id="announcement-form" class="announcement-form">
        <div class="field"><label for="announcement-channel">Canal</label><select class="select" name="channelId" id="announcement-channel" required>${channelOptions("")}</select></div>
        <div class="field"><label for="announcement-time">Enviar em</label><input class="input" type="datetime-local" id="announcement-time" name="sendAt" min="${localDateTime(new Date(Date.now() + 60_000))}" max="${localDateTime(new Date(Date.now() + 90 * 24 * 60 * 60 * 1000))}" required></div>
        <div class="field announcement-content"><label for="announcement-content">Mensagem</label><textarea class="textarea" id="announcement-content" name="content" maxlength="2000" required placeholder="Escreva o anúncio..."></textarea></div>
        <button class="button primary" type="submit">Agendar anúncio</button>
      </form>
      <div class="table-wrap announcement-table">${scheduledRows ? `<table><thead><tr><th>ID</th><th>Envio</th><th>Status</th><th>Mensagem</th><th></th></tr></thead><tbody>${scheduledRows}</tbody></table>` : emptyState("Nenhum anúncio agendado", "Os anúncios futuros aparecerão nesta lista.", "bell")}</div>
    </article>`;
  document.querySelector("#automation-settings-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/settings", { method: "PATCH", body: JSON.stringify({
        welcomeEnabled: form.get("welcomeEnabled") === "on",
        welcomeChannelId: form.get("welcomeChannelId"),
        welcomeMessage: form.get("welcomeMessage"),
        farewellEnabled: form.get("farewellEnabled") === "on",
        farewellChannelId: form.get("farewellChannelId"),
        farewellMessage: form.get("farewellMessage"),
        joinLeaveLogsEnabled: form.get("joinLeaveLogsEnabled") === "on",
        autoRoleEnabled: form.get("autoRoleEnabled") === "on",
        autoRoleId: form.get("autoRoleId"),
        antiSpamEnabled: form.get("antiSpamEnabled") === "on",
        antiSpamMaxMessages: Number(form.get("antiSpamMaxMessages")),
        antiSpamWindowSeconds: Number(form.get("antiSpamWindowSeconds")),
        antiSpamTimeoutMinutes: Number(form.get("antiSpamTimeoutMinutes")),
        antiRepeatEnabled: form.get("antiRepeatEnabled") === "on",
        antiRepeatCount: Number(form.get("antiRepeatCount")),
        antiRepeatWindowSeconds: Number(form.get("antiRepeatWindowSeconds")),
        antiRepeatTimeoutMinutes: Number(form.get("antiRepeatTimeoutMinutes")),
        mentionFloodEnabled: form.get("mentionFloodEnabled") === "on",
        mentionFloodMax: Number(form.get("mentionFloodMax")),
        mentionFloodTimeoutMinutes: Number(form.get("mentionFloodTimeoutMinutes")),
        raidEnabled: form.get("raidEnabled") === "on",
        raidJoinThreshold: Number(form.get("raidJoinThreshold")),
        raidWindowSeconds: Number(form.get("raidWindowSeconds")),
        raidLockdownEnabled: options.canManageGuild && form.get("raidLockdownEnabled") === "on",
        automodExemptRoleIds: form.getAll("automodExemptRoleIds"),
        honeypotEnabled: form.get("honeypotEnabled") === "on",
        honeypotChannelId: form.get("honeypotChannelId"),
        honeypotMessage: form.get("honeypotMessage"),
      }) });
      toast("Automações salvas no banco de dados.");
      renderAutomation();
    } catch (error) { toast(error.message, "error"); }
  });
  document.querySelector("#preview-automation").addEventListener("click", async () => {
    const kind = document.querySelector("#preview-kind").value;
    const channelId = document.querySelector(`#${kind}-channel`).value;
    const content = document.querySelector(`#${kind}-message`).value;
    if (!channelId || !content.trim()) return toast("Escolha o canal e escreva a mensagem antes de testar.", "error");
    if (!window.confirm("Enviar uma mensagem de prévia ao canal selecionado?")) return;
    try {
      await api("/api/automations/preview", {
        method: "POST",
        body: JSON.stringify({ kind, channelId, content }),
      });
      toast("Prévia enviada ao Discord sem mencionar usuários.");
    } catch (error) { toast(error.message, "error"); }
  });
  document.querySelector("#announcement-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const sendAt = new Date(form.get("sendAt"));
    if (Number.isNaN(sendAt.getTime())) return toast("Informe um horário válido.", "error");
    try {
      await api("/api/announcements", {
        method: "POST",
        body: JSON.stringify({
          channelId: form.get("channelId"),
          content: form.get("content"),
          sendAt: sendAt.toISOString(),
        }),
      });
      toast("Anúncio agendado e salvo.");
      renderAutomation();
    } catch (error) { toast(error.message, "error"); }
  });
  document.querySelectorAll("[data-cancel-announcement]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!window.confirm(`Cancelar o anúncio #${button.dataset.cancelAnnouncement}?`)) return;
      try {
        await api(`/api/announcements/${encodeURIComponent(button.dataset.cancelAnnouncement)}`, { method: "DELETE" });
        toast("Anúncio cancelado.");
        renderAutomation();
      } catch (error) { toast(error.message, "error"); }
    });
  });
}

async function renderSettings() {
  const [status, summary] = await Promise.all([api("/api/status"), api("/api/server-summary")]);
  const items = [
    ["Credenciais Discord", status.configured, "Client ID, OAuth e sessão configurados no servidor"],
    ["Bot conectado", status.botConnected, "A verificação de cargos e as ações dependem da conexão"],
    ["Canal de auditoria", summary.logChannelConfigured, "Notificações do bot para ações administrativas"],
    ["Mensagem de boas-vindas", summary.welcomeConfigured, "Automação de entrada de novos membros"],
  ];
  document.querySelector("#page-content").innerHTML = `${pageHeading("settings")}<div class="admin-module-grid"><article class="card content-card"><h2 class="section-title">Estado de segurança</h2><p class="section-caption">Segredos e tokens não são exibidos nesta página; eles permanecem no ambiente do servidor.</p>${items.map(([label, enabled, hint]) => `<div class="log-line"><div><strong>${escapeHtml(label)}</strong><p class="subtle-copy">${escapeHtml(hint)}</p></div><span class="badge ${enabled ? "green" : "amber"}">${enabled ? "Ativo" : "Pendente"}</span></div>`).join("")}</article><article class="card content-card"><h2 class="section-title">Controles de acesso</h2><p class="subtle-copy">A permissão “Entrar no painel” controla o acesso ao site. Cada área e ação também é validada no backend com os cargos do Discord; a hierarquia impede conceder autoridade igual ou superior à do operador.</p><div class="admin-quick-actions"><button class="button" data-go="roles">Cargos e permissões ${icon("arrow")}</button><button class="button" data-go="integration">Bot e comandos ${icon("arrow")}</button></div><div class="admin-health"><span class="badge green">Sessões HTTP-only</span><span class="badge green">Proteção CSRF</span><span class="badge green">Auditoria persistente</span></div></article></div>`;
}

async function renderIntegration() {
  const status = await api("/api/status");
  document.querySelector("#page-content").innerHTML = `${pageHeading("integration")}<div class="two-column"><article class="card content-card"><div class="card-heading"><div><h2>Conexão do bot</h2><p>O bot e o painel compartilham banco e serviço de auditoria.</p></div><span class="badge ${status.botConnected ? "green" : "amber"}"><span class="status-dot ${status.botConnected ? "" : "offline"}"></span>${status.botConnected ? "Conectado" : "Desconectado"}</span></div><div class="profile-section" style="margin-top:15px"><h3>Capacidades</h3><div class="role-permissions">${["OAuth2 identify", "Verificação de cargos em cada requisição", "SQLite persistente", "Comandos slash", "Ações auditadas", "AutoMod e anti-raid", "Apelações e denúncias", "Salas agendadas", "Alertas operacionais"].map((item) => `<span class="badge purple">${icon("check")}${escapeHtml(item)}</span>`).join("")}</div></div><div class="profile-section"><h3>Comandos disponíveis</h3><p class="subtle-copy">/ban · /unban · /kick · /timeout · /untimeout · /warn · /warnings · /history · /case · /modlogs · /userinfo · /staff · /appeal · /report · /ticket · /ticket-portal</p></div></article><article class="card content-card"><h2 class="section-title">Configuração segura</h2><p class="subtle-copy">Credenciais são lidas somente pelo servidor através de variáveis de ambiente e nunca são enviadas ao navegador.</p><div class="log-line"><strong>Client ID e Secret OAuth2</strong><span class="badge green">No servidor</span></div><div class="log-line"><strong>Token do bot</strong><span class="badge green">No servidor</span></div><div class="log-line"><strong>Chave de API interna</strong><span class="badge green">Obrigatória</span></div><div class="log-line"><strong>Segredo de sessão</strong><span class="badge green">HTTP-only · SameSite</span></div></article></div>`;
}

async function renderServer() {
  const summary = await api("/api/server-summary");
  document.querySelector("#page-content").innerHTML = `${pageHeading("server")}<div class="stats-grid"><article class="card stat-card"><div class="stat-top"><span>Membros</span><span class="stat-icon">${icon("users")}</span></div><strong class="stat-value">${formatNumber(summary.members)}</strong><div class="stat-foot">Contagem reportada pelo Discord</div></article><article class="card stat-card"><div class="stat-top"><span>Cargos staff</span><span class="stat-icon">${icon("shield")}</span></div><strong class="stat-value">${formatNumber(summary.staffRoles)}</strong><div class="stat-foot">Cargos com permissões configuradas</div></article><article class="card stat-card"><div class="stat-top"><span>Tickets abertos</span><span class="stat-icon">${icon("ticket")}</span></div><strong class="stat-value">${formatNumber(summary.openTickets)}</strong><div class="stat-foot">Atendimentos aguardando ou em andamento</div></article><article class="card stat-card"><div class="stat-top"><span>Canais</span><span class="stat-icon">${icon("server")}</span></div><strong class="stat-value">${formatNumber(summary.channels)}</strong><div class="stat-foot">Canais em cache no Discord</div></article></div><div class="admin-module-grid"><article class="card content-card"><h2 class="section-title">Servidor conectado</h2><p class="subtle-copy">${escapeHtml(summary.name)} · A NineX registra ${formatNumber(summary.auditEntries)} eventos de moderação e atividade.</p><div class="admin-health"><span class="badge ${summary.logChannelConfigured ? "green" : "amber"}">Logs ${summary.logChannelConfigured ? "configurados" : "pendentes"}</span><span class="badge ${summary.welcomeConfigured ? "green" : "amber"}">Boas-vindas ${summary.welcomeConfigured ? "ativas" : "pendentes"}</span></div></article><article class="card content-card"><h2 class="section-title">Atalhos</h2><div class="admin-quick-actions"><button class="button" data-go="channels">Gerenciar canais ${icon("arrow")}</button><button class="button" data-go="automation">Configurar automações ${icon("arrow")}</button><button class="button" data-go="admin">Voltar ao painel admin ${icon("arrow")}</button></div></article></div>`;
}

async function renderOperations() {
  const [data, innovation] = await Promise.all([api("/api/operations"), api("/api/innovation")]);
  const pendingScheduled = data.scheduled.filter((item) => item.status === "pending");
  const pendingApprovals = innovation.approvals.filter((item) => item.status === "pending");
  const scheduled = pendingScheduled.slice(0, 5).map((item) =>
    `<div class="log-line"><div><strong>${escapeHtml(item.action)} · ${escapeHtml(item.target_tag)}</strong><p class="subtle-copy">${formatDate(item.execute_at)} · ${escapeHtml(item.reason)}</p></div><button class="button small" data-scheduled-cancel="${item.id}">Cancelar</button></div>`).join("");
  const watchlist = data.watchlist.slice(0, 5).map((item) =>
    `<div class="log-line"><div><strong>${escapeHtml(item.member_tag)}</strong><p class="subtle-copy">${escapeHtml(item.reason)}</p></div><span class="badge ${item.risk === "high" ? "red" : item.risk === "medium" ? "amber" : ""}">${escapeHtml(item.risk)}</span><button class="button small danger" data-watchlist-remove="${escapeHtml(item.member_id)}">Remover</button></div>`).join("");
  const risks = innovation.risks.slice(0, 5).map((item) =>
    `<div class="log-line"><div><strong>${escapeHtml(item.member_tag)}</strong><p class="subtle-copy">${escapeHtml(item.level)}</p></div><span class="badge ${item.score >= 70 ? "red" : item.score >= 45 ? "amber" : ""}">${item.score}/100</span></div>`).join("");
  const approvals = pendingApprovals.slice(0, 5).map((item) =>
    `<div class="log-line"><div><strong>${escapeHtml(item.target_tag)} · ${escapeHtml(item.action)}</strong><p class="subtle-copy">${escapeHtml(item.reason)}</p></div><span class="badge amber">Pendente</span></div>`).join("");
  const incidents = innovation.incidents.slice(0, 5).map((item) =>
    `<div class="log-line"><div><strong>${escapeHtml(item.title)}</strong><p class="subtle-copy">${escapeHtml(item.details)}</p></div><span class="badge ${item.severity === "critical" ? "red" : "amber"}">${escapeHtml(item.severity)}</span></div>`).join("");
  const workflows = innovation.workflows.slice(0, 5).map((item) =>
    `<div class="log-line"><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(item.trigger_action)} ×${item.trigger_count} → ${escapeHtml(item.target_action)}</span></div>`).join("");
  const notifications = data.notifications.filter((item) => !item.read_at).slice(0, 5);
  const metrics = [
    ["Ações agendadas", pendingScheduled.length, "clock"],
    ["Watchlist", data.watchlist.length, "shield"],
    ["Riscos altos", innovation.risks.filter((item) => item.score >= 45).length, "alert"],
    ["Aprovações", pendingApprovals.length, "check"],
  ];
  document.querySelector("#page-content").innerHTML = `${pageHeading("operations")}
    <div class="stats-grid operations-summary">${metrics.map(([label, value, glyph]) =>
      `<article class="card stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon(glyph)}</span></div><strong class="stat-value">${formatNumber(value)}</strong></article>`).join("")}</div>
    <div class="toolbar operations-actions">
      <button class="button primary" data-operation-modal="schedule">Agendar ação</button>
      <button class="button" data-operation-modal="watchlist">Adicionar watchlist</button>
      <button class="button" data-operation-modal="approval">Solicitar aprovação</button>
      <button class="button" data-operation-modal="incident">Registrar incidente</button>
      <button class="button" data-operation-modal="risk">Calcular risco</button>
      <button class="button" data-operation-modal="assistant">Assistente</button>
      <a class="button" href="/api/operations/backup" target="_blank" rel="noopener noreferrer">Exportar dados</a>
      <button class="button" id="backup-restore" type="button">Validar / restaurar backup</button>
    </div>
    <div class="admin-module-grid operations-grid">
      <article class="card content-card"><h2>Próximas ações</h2><p class="section-caption">Agenda ativa.</p><div class="admin-channel-list">${scheduled || emptyState("Sem ações", "Nenhuma ação está programada.", "clock")}</div></article>
      <article class="card content-card"><h2>Monitoramento</h2><p class="section-caption">Watchlist e Risk Score.</p><div class="admin-channel-list">${watchlist || emptyState("Watchlist vazia", "Nenhum membro monitorado.", "shield")}${risks}</div></article>
      <article class="card content-card"><h2>Automações</h2><p class="section-caption">Workflows e aprovações pendentes.</p><div class="admin-channel-list">${workflows || emptyState("Sem workflows", "Nenhuma regra criada.", "bell")}${approvals}</div><button class="button small" data-operation-modal="workflow">Novo workflow</button></article>
      <article class="card content-card"><h2>Incidentes e alertas</h2><p class="section-caption">Eventos recentes e notificações novas.</p><div class="admin-channel-list">${incidents || emptyState("Sem incidentes", "Nenhum evento registrado.", "alert")}${notifications.map((item) => `<div class="log-line"><strong>${escapeHtml(item.title)}</strong><span class="badge purple">Nova</span></div>`).join("")}</div>${notifications.length ? '<button class="button small" id="notifications-read">Marcar notificações como lidas</button>' : ""}</article>
    </div>`;
  document.querySelectorAll("[data-operation-modal]").forEach((button) =>
    button.addEventListener("click", () => openOperationModal(button.dataset.operationModal)));
  document.querySelector("#backup-restore").addEventListener("click", beginBackupRestore);
  document.querySelectorAll("[data-scheduled-cancel]").forEach((button) => button.addEventListener("click", async () => {
    await api(`/api/operations/scheduled/${button.dataset.scheduledCancel}`, { method: "DELETE" });
    renderOperations();
  }));
  document.querySelectorAll("[data-watchlist-remove]").forEach((button) => button.addEventListener("click", async () => {
    await api(`/api/operations/watchlist/${button.dataset.watchlistRemove}`, { method: "DELETE" });
    renderOperations();
  }));
  document.querySelector("#notifications-read")?.addEventListener("click", async () => {
    await api("/api/operations/notifications/read", { method: "POST" });
    renderOperations();
  });
}

function beginBackupRestore() {
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = ".json,application/json";
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const upload = new FormData();
    upload.set("backup", file, file.name);
    try {
      const preview = await api("/api/operations/backup/verify", { method: "POST", body: upload });
      const rows = Object.entries(preview.tables)
        .filter(([, counts]) => counts.total > 0)
        .map(([table, counts]) => `<div class="log-line"><strong>${escapeHtml(table)}</strong><span>${formatNumber(counts.total - counts.existing)} novos · ${formatNumber(counts.existing)} existentes</span></div>`)
        .join("");
      showModal(`<div class="modal-head"><div><h2>Restaurar backup NineX</h2><p>O teste de restauração isolado foi concluído.</p></div><button class="icon-button" data-close-modal aria-label="Fechar">${icon("close")}</button></div>
        <div class="backup-preview"><p><strong>Arquivo:</strong> ${escapeHtml(file.name)}</p><p><strong>Exportado em:</strong> ${escapeHtml(formatDate(preview.exportedAt))}</p><p><strong>Registros:</strong> ${formatNumber(preview.totalRows)} · ${formatNumber(preview.restoreTest.inserted)} restaurados no teste.</p><div class="backup-preview-tables">${rows || '<p class="subtle-copy">O backup não contém registros para importar.</p>'}</div>
        <p class="subtle-copy">A importação adiciona somente registros ausentes e mantém o conteúdo atual. Sessões, tokens de webhooks e arquivos de anexos/mídia não fazem parte do backup.</p>
        <label class="backup-confirm"><input id="backup-restore-confirmation" type="checkbox"><span>Confirmo que quero mesclar este backup com os dados atuais.</span></label>
        <div class="modal-foot"><button class="button" type="button" data-close-modal>Cancelar</button><button class="button primary" id="backup-restore-submit" type="button" disabled>Restaurar registros</button></div></div>`);
      const checkbox = document.querySelector("#backup-restore-confirmation");
      const submit = document.querySelector("#backup-restore-submit");
      checkbox.addEventListener("change", () => { submit.disabled = !checkbox.checked; });
      submit.addEventListener("click", async () => {
        submit.disabled = true;
        try {
          const result = await api("/api/operations/backup/restore", { method: "POST", body: upload });
          closeModal();
          toast(`Backup mesclado: ${formatNumber(result.inserted)} registros restaurados; ${formatNumber(result.skipped)} já existiam.`);
          renderOperations();
        } catch (error) {
          submit.disabled = false;
          toast(error.message, "error");
        }
      });
    } catch (error) {
      toast(error.message, "error");
    }
  });
  fileInput.click();
}

function openOperationModal(kind) {
  const forms = {
    schedule: {
      title: "Agendar ação",
      fields: `<div class="field"><label>ID do membro</label><input class="input" name="targetId" pattern="[0-9]{17,20}" required></div><div class="field"><label>Nome ou tag</label><input class="input" name="targetTag" maxlength="100" required></div><div class="field"><label>Ação</label><select class="select" name="action"><option value="warn">Advertir</option><option value="timeout">Timeout</option><option value="kick">Expulsar</option><option value="ban">Banir</option><option value="untimeout">Remover timeout</option><option value="unban">Desbanir</option></select></div><div class="field"><label>Executar em</label><input class="input" name="executeAt" type="datetime-local" required></div><div class="field"><label>Motivo</label><textarea class="textarea" name="reason" maxlength="1000" required></textarea></div>`,
      submit: "Agendar",
    },
    watchlist: {
      title: "Adicionar à watchlist",
      fields: `<div class="field"><label>ID do membro</label><input class="input" name="memberId" pattern="[0-9]{17,20}" required></div><div class="field"><label>Nome ou tag</label><input class="input" name="memberTag" maxlength="100" required></div><div class="field"><label>Motivo</label><textarea class="textarea" name="reason" maxlength="1000" required></textarea></div><div class="field"><label>Risco</label><select class="select" name="risk"><option value="low">Baixo</option><option value="medium" selected>Médio</option><option value="high">Alto</option></select></div>`,
      submit: "Salvar",
    },
    approval: {
      title: "Solicitar aprovação",
      fields: `<div class="field"><label>ID do alvo</label><input class="input" name="targetId" pattern="[0-9]{17,20}" required></div><div class="field"><label>Nome ou tag</label><input class="input" name="targetTag" maxlength="100" required></div><div class="field"><label>Ação</label><select class="select" name="action"><option value="warn">Advertir</option><option value="timeout">Timeout</option><option value="kick">Expulsar</option><option value="ban">Banir</option></select></div><div class="field"><label>Motivo</label><textarea class="textarea" name="reason" maxlength="1000" required></textarea></div>`,
      submit: "Solicitar",
    },
    incident: {
      title: "Registrar incidente",
      fields: `<div class="field"><label>Título</label><input class="input" name="title" maxlength="120" required></div><div class="field"><label>Severidade</label><select class="select" name="severity"><option value="low">Baixa</option><option value="medium" selected>Média</option><option value="high">Alta</option><option value="critical">Crítica</option></select></div><div class="field"><label>Detalhes</label><textarea class="textarea" name="details" maxlength="1000" required></textarea></div>`,
      submit: "Registrar",
    },
    workflow: {
      title: "Novo workflow",
      fields: `<div class="field"><label>Nome</label><input class="input" name="name" maxlength="80" required></div><div class="field"><label>Quando ocorrer</label><select class="select" name="triggerAction"><option value="warn">Advertência</option><option value="timeout">Timeout</option><option value="kick">Expulsão</option><option value="ban">Banimento</option></select></div><div class="field"><label>Quantidade</label><input class="input" name="triggerCount" type="number" min="1" max="20" value="3" required></div><div class="field"><label>Janela (dias)</label><input class="input" name="triggerDays" type="number" min="1" max="365" value="30" required></div><div class="field"><label>Executar</label><select class="select" name="targetAction"><option value="timeout">Timeout</option><option value="kick">Expulsão</option><option value="ban">Banimento</option><option value="warn">Advertência</option></select></div>`,
      submit: "Criar",
    },
    assistant: {
      title: "Assistente de moderação",
      fields: `<div class="field"><label>Tipo</label><select class="select" name="kind"><option value="summary">Resumo</option><option value="reason">Motivo</option></select></div><div class="field"><label>Contexto</label><textarea class="textarea" name="input" maxlength="4000" required></textarea></div>`,
      submit: "Gerar",
    },
    risk: {
      title: "Calcular Risk Score",
      fields: `<div class="field"><label>ID do membro</label><input class="input" name="memberId" pattern="[0-9]{17,20}" required></div>`,
      submit: "Calcular",
    },
  };
  const form = forms[kind];
  if (!form) return;
  showModal(`<div class="modal-head"><div><h2>${form.title}</h2></div><button class="icon-button" data-close-modal aria-label="Fechar">${icon("close")}</button></div><form id="operation-modal-form" class="settings-form">${form.fields}<div class="modal-foot"><button class="button" type="button" data-close-modal>Cancelar</button><button class="button primary" type="submit">${form.submit}</button></div></form>`);
  document.querySelector("#operation-modal-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    try {
      if (kind === "schedule") {
        await api("/api/operations/scheduled", { method: "POST", body: JSON.stringify({
          targetId: values.get("targetId"), targetTag: values.get("targetTag"),
          action: values.get("action"), reason: values.get("reason"),
          executeAt: values.get("executeAt"), durationMs: values.get("action") === "timeout" ? 5 * 60_000 : null,
        }) });
      } else if (kind === "watchlist") {
        await api("/api/operations/watchlist", { method: "POST", body: JSON.stringify({
          memberId: values.get("memberId"), memberTag: values.get("memberTag"),
          reason: values.get("reason"), risk: values.get("risk"),
        }) });
      } else if (kind === "approval") {
        await api("/api/innovation/approval", { method: "POST", body: JSON.stringify({
          targetId: values.get("targetId"), targetTag: values.get("targetTag"),
          action: values.get("action"), reason: values.get("reason"),
        }) });
      } else if (kind === "incident") {
        await api("/api/innovation/incident", { method: "POST", body: JSON.stringify({
          title: values.get("title"), severity: values.get("severity"), details: values.get("details"),
        }) });
      } else if (kind === "workflow") {
        await api("/api/innovation/workflow", { method: "POST", body: JSON.stringify({
          name: values.get("name"), triggerAction: values.get("triggerAction"),
          triggerCount: Number(values.get("triggerCount")), triggerDays: Number(values.get("triggerDays")),
          targetAction: values.get("targetAction"), durationMs: 5 * 60_000,
        }) });
      } else if (kind === "assistant") {
        const result = await api("/api/innovation/assistant", { method: "POST", body: JSON.stringify({
          kind: values.get("kind"), input: values.get("input"),
        }) });
        toast(result.output);
      } else if (kind === "risk") {
        await api(`/api/innovation/risk/${values.get("memberId")}`, { method: "POST" });
      }
      closeModal();
      toast(kind === "assistant" ? "Sugestão gerada." : "Operação concluída.");
      renderOperations();
    } catch (error) {
      toast(error.message, "error");
    }
  });
}

function showPermissionDenied() {
  document.querySelector("#page-content").innerHTML = `${pageHeading(state.page)}<article class="card permission-denied"><span class="empty-symbol">${icon("shield")}</span><h2 class="section-title">Acesso não autorizado</h2><p class="subtle-copy">Seu cargo atual não tem permissão para visualizar esta área. As permissões são verificadas no servidor.</p></article>`;
}

async function renderPage() {
  const page = state.page;
  const permission = navGroups.flatMap((group) => group.links).find((link) => link[0] === page)?.[3];
  if (permission && !hasPermission(permission)) return showPermissionDenied();
  const holder = document.querySelector("#page-content");
  if (!holder) return;
  holder.innerHTML = '<div class="loading-lines"><span></span><span></span><span></span></div>';
  try {
    if (page === "dashboard") await renderDashboard();
    else if (page === "statistics") await renderStatistics();
    else if (page === "members") await renderMembers(state.memberSearch);
    else if (["punishments", "warnings", "history", "logs"].includes(page)) renderLogs(page);
    else if (page === "activity") await renderStaffActivity();
    else if (page === "staff") await renderStaff();
    else if (page === "roster") await renderRosterAdmin();
    else if (page === "roles") await renderRoles();
    else if (page === "tickets") await renderTickets();
    else if (page === "inbox") await renderInbox();
    else if (page === "appeals") await renderAppeals();
    else if (page === "reports") await renderReports();
    else if (page === "events") await renderCommunityEvents();
    else if (page === "admin") await renderAdminOverview();
    else if (page === "channels") await renderChannels();
    else if (page === "automation") await renderAutomation();
    else if (page === "settings") await renderSettings();
    else if (page === "health") await renderHealth();
    else if (page === "integration") await renderIntegration();
    else if (page === "server") await renderServer();
    else if (page === "operations") await renderOperations();
    else if (page === "streams") await renderStreams();
    else if (page === "stream-admin") await renderStreamAdmin();
  } catch (error) {
    if (error.message.includes("permissão") || error.message.includes("cargo")) showPermissionDenied();
    else {
      holder.innerHTML = `${pageHeading(page)}<article class="card content-card">${emptyState("Não foi possível carregar", error.message, "refresh")}<button class="button" id="retry">${icon("refresh")}Tentar novamente</button></article>`;
      document.querySelector("#retry").addEventListener("click", renderPage);
    }
  }
}

async function renderStreamsLegacy() {
  let data;
  try {
    data = await api("/api/streams/rooms");
  } catch (error) {
    document.querySelector("#page-content").innerHTML = `${pageHeading("streams")}<article class="card content-card">${emptyState("Transmissões indisponíveis", error.message, "refresh")}</article>`;
    return;
  }
  document.querySelector("#page-content").innerHTML = `
    ${pageHeading("streams")}
    <div class="stream-layout">
      <section class="stream-room-list">
        <div class="card stream-create-card">
          <div>
            <span class="eyebrow">Salas disponíveis</span>
            <h2 class="section-title">Comunicação ao vivo</h2>
          </div>
          ${hasPermission("streams.create") ? `<button class="button primary" id="create-stream-room">${icon("plus")}Criar sala</button>` : ""}
        </div>
        <div class="stream-room-grid">
          ${data.rooms.map((room) => `
            <article class="card stream-room-card ${state.activeStreamRoom?.id === room.id ? "active" : ""}">
              <div class="stream-room-top">
                <span class="status-dot ${room.status === "active" ? "live" : ""}"></span>
                <span>${room.is_private ? "Privada" : "Pública"}</span>
              </div>
              <h3>${escapeHtml(room.name)}</h3>
              <p>${room.participant_count}/${room.max_participants} participantes</p>
              ${room.broadcaster_id ? '<span class="stream-live-badge">Transmissão ativa</span>' : '<span class="subtle-copy">Aguardando transmissão</span>'}
              <button class="button stream-open-room" data-room-id="${room.id}" ${room.is_private ? 'data-private="true"' : ""}>${icon("arrow")}Entrar</button>
            </article>`).join("") || '<article class="card content-card"><p class="subtle-copy">Nenhuma sala ativa.</p></article>'}
        </div>
      </section>
      <section class="stream-stage card">
        <div class="stream-stage-header">
          <div>
            <span class="eyebrow">${state.activeStreamRoom ? "Sala ativa" : "Sala"}</span>
            <h2>${state.activeStreamRoom ? escapeHtml(state.activeStreamRoom.name) : "Selecione uma sala"}</h2>
          </div>
          ${state.activeStreamRoom ? `<button class="icon-button" id="leave-stream" title="Sair da sala">${icon("logout")}</button>` : ""}
        </div>
        <div class="stream-video-area ${state.activeStreamRoom ? "" : "waiting"}">
          ${state.activeStreamRoom ? '<video id="stream-video" autoplay playsinline></video><audio id="stream-audio" autoplay></audio>' : `<div class="stream-waiting-symbol">${icon("monitor")}<p>Ninguém está transmitindo</p></div>`}
        </div>
        ${state.activeStreamRoom ? `
          <div class="stream-controls">
            <button class="stream-control" id="toggle-mic" title="Microfone">${icon("mic")}<span>Microfone</span></button>
            <button class="stream-control" id="toggle-speaker" title="Áudio">${icon("volume")}<span>Áudio</span></button>
            <button class="stream-control accent" id="start-screen" title="Compartilhar tela">${icon("monitor")}<span>Transmitir</span></button>
            <button class="stream-control danger" id="stop-stream" title="Encerrar">${icon("close")}<span>Sair</span></button>
          </div>
          <div class="stream-bottom">
            <div class="stream-participants" id="stream-participants"></div>
            <div class="stream-chat">
              <div class="stream-chat-messages" id="stream-chat-messages"></div>
              <form id="stream-chat-form" class="stream-chat-form">
                <input name="message" maxlength="1000" placeholder="Enviar mensagem" autocomplete="off">
                <button class="icon-button" type="submit" title="Enviar">${icon("arrow")}</button>
              </form>
            </div>
          </div>` : ""}
      </section>
    </div>`;

  document.querySelector("#create-stream-room")?.addEventListener("click", () => showCreateStreamModal());
  document.querySelectorAll(".stream-open-room").forEach((button) => button.addEventListener("click", () => {
    const room = data.rooms.find((item) => item.id === button.dataset.roomId);
    if (button.dataset.private === "true") {
      showModal(`
        <form id="join-private-stream" class="modal-form">
          <h2 class="section-title">Entrar na sala privada</h2>
          <label>Código de convite<input name="code" maxlength="8" required></label>
          <div class="modal-actions"><button type="button" class="button" data-close-modal>Cancelar</button><button class="button primary" type="submit">Entrar</button></div>
        </form>`);
      const form = document.querySelector("#join-private-stream");
      form?.addEventListener("submit", async (event) => {
        event.preventDefault();
        await joinStreamRoom(room, new FormData(form).get("code"));
      });
    } else joinStreamRoom(room);
  }));
  if (state.activeStreamRoom) setupActiveStreamUi();
}

function showCreateStreamModalLegacy() {
  showModal(`
    <form id="create-stream-form" class="modal-form">
      <h2 class="section-title">Criar sala</h2>
      <label>Nome da sala<input name="name" minlength="2" maxlength="60" required></label>
      <label>Limite de participantes<input name="limit" type="number" min="2" max="100" value="25" required></label>
      <label class="check-row"><input name="private" type="checkbox"> Sala privada</label>
      <div class="modal-actions"><button type="button" class="button" data-close-modal>Cancelar</button><button type="submit" class="button primary">Criar sala</button></div>
    </form>`);
  document.querySelector("#create-stream-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const created = await api("/api/streams/rooms", {
      method: "POST",
      body: { name: new FormData(form).get("name"), maxParticipants: Number(new FormData(form).get("limit")), private: new FormData(form).has("private") },
    });
    closeModal();
    if (created.inviteUrl) {
      const copyInvite = async () => {
        try {
          await navigator.clipboard.writeText(created.inviteUrl);
          toast("Link de convite copiado.", "success");
        } catch {
          toast(created.inviteUrl, "success");
        }
      };
      showModal(`
        <div class="modal-head"><div><h2>Sala criada</h2><p>Compartilhe o link com participantes do servidor.</p></div></div>
        <div class="stream-invite-link"><code>${escapeHtml(created.inviteUrl)}</code><button class="button primary" id="copy-stream-invite">${icon("link")}Copiar link</button></div>
        <div class="modal-actions"><button class="button" data-close-modal>Fechar</button></div>`);
      document.querySelector("#copy-stream-invite")?.addEventListener("click", copyInvite);
    }
    await joinStreamRoom(created.room);
  });
}

async function joinStreamRoom(room, code = "") {
  try {
    const joined = await api(`/api/streams/rooms/${room.id}/join`, { method: "POST", body: { code } });
    state.activeStreamRoom = joined.room;
    state.streamParticipants = joined.participants;
    closeModal();
    await renderStreams();
  } catch (error) {
    toast(error.message, "error");
  }
}

async function setupActiveStreamUi() {
  await loadStreamMessages();
  connectStreamWebSocket();
  const leave = document.querySelector("#leave-stream");
  leave?.addEventListener("click", leaveStreamRoom);
  document.querySelector("#stop-stream")?.addEventListener("click", leaveStreamRoom);
  document.querySelector("#toggle-mic")?.addEventListener("click", toggleStreamMic);
  document.querySelector("#toggle-speaker")?.addEventListener("click", toggleStreamSpeaker);
  document.querySelector("#start-screen")?.addEventListener("click", startScreenBroadcast);
  document.querySelector("#stream-chat-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = event.currentTarget.elements.message;
    if (!input.value.trim()) return;
    await api(`/api/streams/rooms/${state.activeStreamRoom.id}/messages`, { method: "POST", body: { message: input.value } });
    input.value = "";
  });
  if (state.streamParticipants) renderStreamParticipants(state.streamParticipants);
}

async function loadStreamMessages() {
  if (!state.activeStreamRoom) return;
  const data = await api(`/api/streams/rooms/${state.activeStreamRoom.id}/messages`);
  renderStreamChat(data.messages);
}

function renderStreamChat(messages) {
  const holder = document.querySelector("#stream-chat-messages");
  if (!holder) return;
  holder.innerHTML = messages.map((message) => `<article class="stream-chat-message"><strong>${escapeHtml(message.user_tag)}</strong><p>${escapeHtml(message.message)}</p><time>${escapeHtml(new Date(message.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }))}</time></article>`).join("");
  holder.scrollTop = holder.scrollHeight;
}

function renderStreamParticipants(participants) {
  const holder = document.querySelector("#stream-participants");
  if (!holder) return;
  holder.innerHTML = `<span class="eyebrow">Participantes</span>${participants.map((participant) => `<div class="stream-participant"><span class="participant-avatar">${escapeHtml(participant.user_tag.slice(0, 2).toUpperCase())}</span><div><strong>${escapeHtml(participant.user_tag)}</strong><small>${participant.role === "owner" ? "Proprietário" : participant.role === "moderator" ? "Moderador" : "Participante"}</small></div></div>`).join("")}`;
}

function connectStreamWebSocket() {
  if (state.streamSocket?.readyState === WebSocket.OPEN) {
    state.streamSocket.send(JSON.stringify({ type: "join", roomId: state.activeStreamRoom.id }));
    return;
  }
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  state.streamSocket = new WebSocket(`${protocol}//${location.host}/ws/streams`);
  state.streamSocket.addEventListener("open", () => state.streamSocket.send(JSON.stringify({ type: "join", roomId: state.activeStreamRoom.id })));
  state.streamSocket.addEventListener("message", (event) => handleStreamSocketMessage(JSON.parse(event.data)));
  state.streamSocket.addEventListener("close", () => {
    state.streamPeers?.forEach((peer) => peer.close());
  });
}

function handleStreamSocketMessage(message) {
  if (message.type === "presence") renderStreamParticipants(message.participants);
  if (message.type === "chat") {
    const holder = document.querySelector("#stream-chat-messages");
    if (holder) {
      holder.insertAdjacentHTML("beforeend", `<article class="stream-chat-message"><strong>${escapeHtml(message.message.user_tag)}</strong><p>${escapeHtml(message.message.message)}</p></article>`);
      holder.scrollTop = holder.scrollHeight;
    }
  }
  if (message.type === "broadcast-start") startReceivingStream(message.broadcasterId);
  if (message.type === "offer") acceptStreamOffer(message.fromId, message.payload);
  if (message.type === "answer") state.streamPeers?.get(message.fromId)?.setRemoteDescription(message.payload);
  if (message.type === "ice") state.streamPeers?.get(message.fromId)?.addIceCandidate(message.payload).catch(() => {});
  if (message.type === "broadcast-stop") stopReceivingStream();
}

async function getStreamIceServers() {
  try { return (await api("/api/streams/ice")).iceServers; }
  catch { return [{ urls: "stun:stun.l.google.com:19302" }]; }
}

async function createStreamPeer(targetId) {
  const iceServers = await getStreamIceServers();
  const peer = new RTCPeerConnection({ iceServers });
  state.streamPeers.set(targetId, peer);
  const screenStream = state.streamLocalScreen;
  const micStream = state.streamLocalMic;
  for (const stream of [screenStream, micStream]) {
    stream?.getTracks().forEach((track) => peer.addTrack(track, stream));
  }
  peer.onicecandidate = ({ candidate }) => {
    if (candidate) state.streamSocket?.send(JSON.stringify({ type: "ice", targetId, payload: candidate }));
  };
  peer.ontrack = ({ streams }) => {
    const video = document.querySelector("#stream-video");
    if (video && streams[0]) video.srcObject = streams[0];
  };
  return peer;
}

async function startScreenBroadcast() {
  try {
    state.streamLocalScreen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    state.streamSocket?.send(JSON.stringify({ type: "broadcast-start" }));
    const video = document.querySelector("#stream-video");
    if (video) video.srcObject = state.streamLocalScreen;
    const activeParticipants = state.streamParticipants || [];
    for (const participant of activeParticipants) {
      if (participant.user_id === state.user.id) continue;
      const peer = await createStreamPeer(participant.user_id);
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      state.streamSocket.send(JSON.stringify({ type: "offer", targetId: participant.user_id, payload: offer }));
    }
  } catch (error) {
    toast(error.name === "NotAllowedError" ? "Compartilhamento cancelado." : error.message, "error");
  }
}

async function toggleStreamMic() {
  if (state.streamLocalMic) {
    const track = state.streamLocalMic.getAudioTracks()[0];
    if (track) track.enabled = !track.enabled;
    return;
  }
  try {
    state.streamLocalMic = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    toast(error.message, "error");
  }
}

function toggleStreamSpeaker() {
  const audio = document.querySelector("#stream-audio");
  if (audio) audio.muted = !audio.muted;
  const video = document.querySelector("#stream-video");
  if (video) video.muted = !video.muted;
}

async function acceptStreamOffer(fromId, payload) {
  const peer = await createStreamPeer(fromId);
  await peer.setRemoteDescription(payload);
  const answer = await peer.createAnswer();
  await peer.setLocalDescription(answer);
  state.streamSocket.send(JSON.stringify({ type: "answer", targetId: fromId, payload: answer }));
}

function startReceivingStream(broadcasterId) {
  state.activeBroadcasterId = broadcasterId;
  toast("Transmissão iniciada.", "success");
}

function stopReceivingStream() {
  const video = document.querySelector("#stream-video");
  if (video) video.srcObject = null;
}

async function leaveStreamRoom() {
  if (!state.activeStreamRoom) return;
  await api(`/api/streams/rooms/${state.activeStreamRoom.id}/leave`, { method: "POST", body: {} });
  state.streamSocket?.send(JSON.stringify({ type: "broadcast-stop" }));
  state.streamSocket?.close();
  state.streamPeers?.forEach((peer) => peer.close());
  state.streamPeers = new Map();
  state.streamLocalScreen?.getTracks().forEach((track) => track.stop());
  state.streamLocalMic?.getTracks().forEach((track) => track.stop());
  state.streamLocalScreen = null;
  state.streamLocalMic = null;
  state.activeStreamRoom = null;
  await renderStreams();
}

async function renderStreams() {
  let data;
  try {
    data = await api("/api/streams/rooms");
  } catch (error) {
    document.querySelector("#page-content").innerHTML = `${pageHeading("streams")}<article class="card content-card">${emptyState("Transmissões indisponíveis", error.message, "refresh")}</article>`;
    return;
  }
  const activeParticipants = data.rooms.reduce((total, room) => total + room.participant_count, 0);
  const liveRooms = data.rooms.filter((room) => room.broadcaster_id).length;
  const schedules = (data.schedules || []).map((schedule) => `<div class="stream-schedule-row">
    <div><strong>${escapeHtml(schedule.name)}</strong><span>${formatDate(schedule.starts_at)} · ${escapeHtml(schedule.created_tag)}</span></div>
    <span class="badge ${schedule.status === "live" ? "green" : "purple"}">${schedule.status === "live" ? "Publicada" : "Agendada"}</span>
    <div class="stream-schedule-actions">${schedule.room_id ? `<a class="button small" href="/comunicacao?join=${encodeURIComponent(schedule.room_id)}">Abrir sala ${icon("arrow")}</a>` : ""}${schedule.status === "pending" && (schedule.created_by === state.user.id || hasPermission("streams.settings")) ? `<button class="button small danger" data-cancel-stream-schedule="${schedule.id}">Cancelar</button>` : ""}</div>
  </div>`).join("");
  const minScheduleTime = new Date(Date.now() + 60_000);
  const localScheduleTime = (date) => {
    const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return adjusted.toISOString().slice(0, 16);
  };
  document.querySelector("#page-content").innerHTML = `
    ${pageHeading("streams", `<a class="button primary" href="/comunicacao">${icon("arrow")}Abrir comunicação</a>`)}
    <div class="stream-overview">
      <article class="card stream-overview-card"><span class="stream-overview-icon">${icon("monitor")}</span><div><span>Salas ativas</span><strong>${data.rooms.length}</strong></div></article>
      <article class="card stream-overview-card"><span class="stream-overview-icon">${icon("users")}</span><div><span>Participantes</span><strong>${activeParticipants}</strong></div></article>
      <article class="card stream-overview-card"><span class="stream-overview-icon">${icon("video")}</span><div><span>Transmitindo agora</span><strong>${liveRooms}</strong></div></article>
    </div>
    ${hasPermission("streams.create") ? `<article class="card stream-schedule-card">
      <div class="stream-library-heading"><div><span class="eyebrow">Agenda</span><h2 class="section-title">Próximas salas</h2><p>Salas agendadas são publicadas automaticamente no horário escolhido.</p></div></div>
      <form id="stream-schedule-form" class="stream-schedule-form"><label>Nome da sala<input class="input" name="name" minlength="2" maxlength="60" required placeholder="Ex.: Sala de comunidade"></label><label>Data e horário<input class="input" type="datetime-local" name="startsAt" min="${localScheduleTime(minScheduleTime)}" max="${localScheduleTime(new Date(Date.now() + 90 * 24 * 60 * 60 * 1000))}" required></label><button class="button primary" type="submit">${icon("clock")}Agendar</button></form>
      <div class="stream-schedule-list">${schedules || '<p class="subtle-copy">Nenhuma sala agendada.</p>'}</div>
    </article>` : ""}
    <section class="card stream-room-library">
      <div class="stream-library-heading">
        <div><span class="eyebrow">Comunidade</span><h2 class="section-title">Salas ao vivo</h2><p>Entre para conversar, ativar o microfone ou compartilhar sua tela.</p></div>
        ${hasPermission("streams.create") ? `<button class="button primary" id="create-stream-room">${icon("plus")}Criar sala</button>` : ""}
      </div>
      <div class="stream-room-grid">
        ${data.rooms.map((room) => `
          <article class="card stream-room-card">
            <div class="stream-room-top"><span class="status-dot ${room.broadcaster_id ? "live" : ""}"></span><span>${room.broadcaster_id ? "Transmitindo" : "Sala ativa"}</span><span class="stream-room-privacy">${room.is_private ? "Privada" : "Pública"}</span></div>
            <h3>${escapeHtml(room.name)}</h3>
            <div class="stream-room-capacity"><span>${room.participant_count} de ${room.max_participants} participantes</span><span>${Math.round((room.participant_count / room.max_participants) * 100)}%</span></div>
            <div class="stream-capacity-track"><span style="width:${Math.min(100, (room.participant_count / room.max_participants) * 100)}%"></span></div>
            <button class="button stream-open-room" data-room-id="${escapeHtml(room.id)}" ${room.is_private ? 'data-private="true"' : ""}>${icon("arrow")}${room.is_private ? "Usar convite" : "Entrar na sala"}</button>
          </article>`).join("") || `<div class="stream-empty">${emptyState("Nenhuma sala ativa", "Crie uma sala e compartilhe o link com os participantes.", "monitor")}</div>`}
      </div>
    </section>
  `;
  document.querySelector("#create-stream-room")?.addEventListener("click", () => showCreateStreamModal(data.settings));
  document.querySelector("#stream-schedule-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const startsAt = new Date(form.get("startsAt"));
    if (Number.isNaN(startsAt.getTime())) return toast("Informe uma data válida.", "error");
    try {
      await api("/api/streams/schedules", {
        method: "POST",
        body: JSON.stringify({ name: form.get("name"), startsAt: startsAt.toISOString() }),
      });
      toast("Sala adicionada à agenda.");
      renderStreams();
    } catch (error) { toast(error.message, "error"); }
  });
  document.querySelectorAll("[data-cancel-stream-schedule]").forEach((button) => button.addEventListener("click", async () => {
    if (!window.confirm("Cancelar este agendamento de sala?")) return;
    try {
      await api(`/api/streams/schedules/${button.dataset.cancelStreamSchedule}`, { method: "DELETE" });
      toast("Agendamento cancelado.");
      renderStreams();
    } catch (error) { toast(error.message, "error"); }
  }));
  document.querySelectorAll(".stream-open-room").forEach((button) => button.addEventListener("click", () => {
    const room = data.rooms.find((item) => item.id === button.dataset.roomId);
    if (button.dataset.private === "true") {
      showModal(`
        <form id="join-private-stream" class="modal-form">
          <div class="modal-head"><div><h2>Entrar na sala privada</h2><p>Informe o código de convite recebido do proprietário.</p></div><button class="icon-button" type="button" data-close-modal aria-label="Fechar">${icon("close")}</button></div>
          <label>Código ou link do convite<input name="code" maxlength="300" autocomplete="off" required></label>
          <div class="modal-actions"><button type="button" class="button" data-close-modal>Cancelar</button><button class="button primary" type="submit">Continuar</button></div>
        </form>`);
      const form = document.querySelector("#join-private-stream");
      form?.addEventListener("submit", (event) => {
        event.preventDefault();
        const value = String(new FormData(form).get("code") || "").trim();
        const match = value.match(/\/invite\/([A-Za-z0-9]+)/);
        const code = (match?.[1] || value).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
        if (!code) return toast("Informe um código de convite válido.", "error");
        location.href = `/comunicacao?join=${encodeURIComponent(room.id)}&code=${encodeURIComponent(code)}`;
      });
    } else {
      location.href = `/comunicacao?join=${encodeURIComponent(room.id)}`;
    }
  }));
}

function showCreateStreamModal(settings) {
  const limit = Math.min(Number(settings?.max_participants) || 12, 12);
  const canCreatePrivate = Boolean(settings?.allow_private);
  showModal(`
    <form id="create-stream-form" class="modal-form">
      <div class="modal-head"><div><h2>Criar uma sala</h2><p>Defina o nome e compartilhe o convite com quem vai participar.</p></div><button class="icon-button" type="button" data-close-modal aria-label="Fechar">${icon("close")}</button></div>
      <label>Nome da sala<input name="name" minlength="2" maxlength="60" required></label>
      <label>Limite de participantes<input name="limit" type="number" min="2" max="${limit}" value="${limit}" required></label>
      <label class="check-row"><input name="private" type="checkbox" ${canCreatePrivate ? "" : "disabled"}> Sala privada${canCreatePrivate ? "" : " (indisponível)"}</label>
      <div class="modal-actions"><button type="button" class="button" data-close-modal>Cancelar</button><button type="submit" class="button primary">Criar sala</button></div>
    </form>`);
  document.querySelector("#create-stream-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const created = await api("/api/streams/rooms", {
        method: "POST",
        body: { name: new FormData(form).get("name"), maxParticipants: Number(new FormData(form).get("limit")), private: new FormData(form).has("private") },
      });
      closeModal();
      const inviteUrl = created.inviteUrl || `${location.origin}/invite/${created.room.code}`;
      showModal(`
        <div class="modal-head"><div><h2>Sala criada</h2><p>O convite está pronto. Abra a sala para começar.</p></div><button class="icon-button" type="button" data-close-modal aria-label="Fechar">${icon("close")}</button></div>
        <div class="stream-invite-link"><code>${escapeHtml(inviteUrl)}</code><button class="button primary" id="copy-stream-invite">${icon("link")}Copiar convite</button></div>
        <div class="modal-actions"><button class="button" data-close-modal>Depois</button><button class="button primary" id="open-created-room">${icon("arrow")}Abrir sala</button></div>`);
      document.querySelector("#copy-stream-invite")?.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(inviteUrl);
          toast("Link de convite copiado.", "success");
        } catch {
          toast(inviteUrl, "success");
        }
      });
      document.querySelector("#open-created-room")?.addEventListener("click", () => {
        const code = created.room.is_private ? `&code=${encodeURIComponent(created.room.code)}` : "";
        location.href = `/comunicacao?join=${encodeURIComponent(created.room.id)}${code}`;
      });
    } catch (error) {
      toast(error.message, "error");
    }
  });
}

async function renderStreamAdmin() {
  let data;
  try {
    data = await api("/api/streams/admin");
  } catch (error) {
    document.querySelector("#page-content").innerHTML = `${pageHeading("stream-admin")}<article class="card content-card">${emptyState("Não foi possível carregar", error.message, "refresh")}</article>`;
    return;
  }
  const activeRooms = data.rooms.filter((room) => room.status === "active");
  const activeParticipants = activeRooms.reduce((total, room) => total + room.participants.length, 0);
  const liveRooms = activeRooms.filter((room) => room.broadcaster_id).length;
  document.querySelector("#page-content").innerHTML = `
    ${pageHeading("stream-admin")}
    <div class="stream-overview stream-admin-overview">
      <article class="card stream-overview-card"><span class="stream-overview-icon">${icon("monitor")}</span><div><span>Salas ativas</span><strong>${activeRooms.length}</strong></div></article>
      <article class="card stream-overview-card"><span class="stream-overview-icon">${icon("users")}</span><div><span>Participantes conectados</span><strong>${activeParticipants}</strong></div></article>
      <article class="card stream-overview-card"><span class="stream-overview-icon">${icon("video")}</span><div><span>Transmissões ativas</span><strong>${liveRooms}</strong></div></article>
      <article class="card stream-overview-card"><span class="stream-overview-icon">${icon("history")}</span><div><span>Salas registradas</span><strong>${data.rooms.length}</strong></div></article>
    </div>
    <div class="stream-admin-grid ${data.permissions.configure ? "" : "without-settings"}">
      ${data.permissions.configure ? `<form id="stream-settings-form" class="card stream-settings-card">
        <div class="stream-admin-card-heading"><span class="eyebrow">Configuração global</span><h2 class="section-title">Sistema de transmissões</h2><p>Defina a disponibilidade do recurso para todo o servidor.</p></div>
        <label class="check-row"><input type="checkbox" name="enabled" ${data.settings.enabled ? "checked" : ""}> Sistema habilitado</label>
        <label class="check-row"><input type="checkbox" name="allowPrivate" ${data.settings.allow_private ? "checked" : ""}> Permitir salas privadas</label>
        <label>Limite máximo de participantes<input name="maxParticipants" type="number" min="2" max="12" value="${data.settings.max_participants}"></label>
        <button class="button primary" type="submit">${icon("check")}Salvar configurações</button>
      </form>` : ""}
      <article class="card stream-admin-list">
        <div class="stream-admin-card-heading"><span class="eyebrow">Salas do servidor</span><h2 class="section-title">Salas e participantes</h2><p>${data.permissions.manage ? "Você pode entrar como administrador." : "Visualize as salas e seus participantes."}${data.permissions.moderate ? " Você também pode remover participantes e encerrar salas." : ""}</p></div>
        ${data.permissions.manage ? `<form id="stream-admin-name-join" class="stream-admin-name-join">
          <input class="input" name="name" placeholder="Buscar uma sala ativa pelo nome" autocomplete="off" required>
          <button class="button primary" type="submit">${icon("arrow")}Entrar como admin</button>
        </form>` : ""}
        ${data.rooms.map((room) => `
          <div class="stream-admin-room">
            <div class="stream-admin-room-info"><div class="stream-admin-room-title"><strong>${escapeHtml(room.name)}</strong><span class="stream-room-privacy ${room.status === "active" ? "is-active" : "is-closed"}">${room.status === "active" ? "Ativa" : "Encerrada"}</span>${room.broadcaster_id ? '<span class="stream-room-privacy is-live">Ao vivo</span>' : ""}</div><p>${room.participant_count}/${room.max_participants} participantes · Proprietário: ${escapeHtml(room.owner_tag)}</p></div>
            ${room.status === "active" && (data.permissions.manage || data.permissions.moderate) ? `<div class="stream-admin-actions">${data.permissions.manage ? `<button class="button stream-admin-enter" data-room-id="${room.id}">${icon("arrow")}Entrar como admin</button>` : ""}${data.permissions.moderate ? `<button class="button danger stream-admin-end" data-room-id="${room.id}">${icon("close")}Encerrar</button>` : ""}</div>` : ""}
            ${room.status === "active" ? `<div class="stream-admin-participants"><strong>Participantes <span>${room.participants.length}</span></strong>${room.participants.map((participant) => `<div><span>${escapeHtml(participant.user_tag)}${participant.role === "owner" ? " · proprietário" : ""}${participant.is_guest ? " · convidado" : ""}${participant.user_id === room.broadcaster_id ? " · transmitindo" : ""}</span>${data.permissions.moderate && participant.role !== "owner" ? `<button class="button danger stream-admin-kick" data-room-id="${escapeHtml(room.id)}" data-user-id="${escapeHtml(participant.user_id)}">Remover</button>` : ""}</div>`).join("") || '<p class="subtle-copy">Sala vazia no momento.</p>'}</div>` : ""}
          </div>`).join("") || '<p class="subtle-copy">Nenhuma sala registrada.</p>'}
      </article>
      <article class="card stream-admin-events">
        <div class="stream-admin-card-heading"><span class="eyebrow">Auditoria</span><h2 class="section-title">Atividade recente</h2><p>Eventos registrados pelo sistema de salas.</p></div>
        ${data.events.map((event) => `<div class="stream-event"><strong>${escapeHtml(event.actor_tag)}</strong><span>${escapeHtml(event.action)}</span><time>${escapeHtml(event.created_at)}</time></div>`).join("") || '<p class="subtle-copy">Nenhuma atividade.</p>'}
      </article>
    </div>`;
  document.querySelector("#stream-settings-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      await api("/api/streams/settings", {
        method: "PATCH",
        body: {
          enabled: form.elements.enabled.checked,
          allowPrivate: form.elements.allowPrivate.checked,
          maxParticipants: Number(form.elements.maxParticipants.value),
        },
      });
      toast("Configurações de transmissão atualizadas.", "success");
      await renderStreamAdmin();
    } catch (error) {
      toast(error.message, "error");
    }
  });
  document.querySelector("#stream-admin-name-join")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") || "").trim();
    const matches = data.rooms.filter((room) => room.status === "active" && room.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"));
    if (!matches.length) return toast("Não encontramos uma sala ativa com esse nome.", "error");
    if (matches.length > 1) return toast("Há salas com esse mesmo nome. Use o botão da sala correta na lista.", "error");
    location.href = `/comunicacao?room=${encodeURIComponent(matches[0].id)}`;
  });
  document.querySelectorAll(".stream-admin-enter").forEach((button) => button.addEventListener("click", async () => {
    location.href = `/comunicacao?room=${encodeURIComponent(button.dataset.roomId)}`;
  }));
  document.querySelectorAll(".stream-admin-end").forEach((button) => button.addEventListener("click", async () => {
    if (!window.confirm("Encerrar esta sala para todos os participantes?")) return;
    button.disabled = true;
    try {
      await api(`/api/streams/rooms/${button.dataset.roomId}/end`, { method: "POST", body: {} });
      toast("Sala encerrada.", "success");
      await renderStreamAdmin();
    } catch (error) {
      toast(error.message, "error");
      button.disabled = false;
    }
  }));
  document.querySelectorAll(".stream-admin-kick").forEach((button) => button.addEventListener("click", async () => {
    try {
      await api(`/api/streams/rooms/${button.dataset.roomId}/kick`, {
        method: "POST",
        body: { userId: button.dataset.userId },
      });
      toast("Participante removido da sala.", "success");
      renderStreamAdmin();
    } catch (error) {
      toast(error.message, "error");
    }
  }));
}

function showModal(content) {
  closeModal();
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `<section class="modal" role="dialog" aria-modal="true">${content}</section>`;
  backdrop.addEventListener("click", (event) => { if (event.target === backdrop) closeModal(); });
  document.body.append(backdrop);
  backdrop.querySelectorAll("[data-close-modal]").forEach((button) => button.addEventListener("click", closeModal));
  backdrop.querySelector("input,textarea,button")?.focus();
}

function closeModal() {
  document.querySelector(".modal-backdrop")?.remove();
}

function openModerationModal(action, targetId) {
  const labels = { ban: "Banir membro", kick: "Expulsar membro", timeout: "Aplicar timeout", untimeout: "Remover timeout", warn: "Advertir membro" };
  const isSevere = ["ban", "kick"].includes(action);
  showModal(`<div class="modal-head"><div><h2>${labels[action] || action}</h2><p>${isSevere ? "Esta ação tem impacto imediato e deve ser confirmada. " : ""}Toda ação registra responsável, motivo e horário.</p></div><button class="icon-button" data-close-modal aria-label="Fechar">${icon("close")}</button></div><form id="moderation-form"><div class="field"><label for="mod-reason">${action === "warn" ? "Motivo da advertência" : "Motivo"}</label><textarea class="textarea" id="mod-reason" name="reason" maxlength="1000" required placeholder="Descreva o motivo de forma clara e objetiva."></textarea></div><div class="field" style="margin-top:14px"><label for="mod-evidence">Link de evidência (opcional)</label><input class="input" type="url" id="mod-evidence" name="evidenceUrl" maxlength="500" placeholder="https://..."></div>${action === "timeout" ? '<div class="field" style="margin-top:14px"><label for="timeout-minutes">Duração em minutos (1–40.320)</label><input class="input" type="number" id="timeout-minutes" name="minutes" min="1" max="40320" value="60" required></div>' : ""}<div class="modal-foot"><button class="button" type="button" data-close-modal>Cancelar</button><button class="button ${isSevere ? "danger" : "primary"}" type="submit">${isSevere ? "Confirmar ação" : "Aplicar"}</button></div></form>`);
  document.querySelector("#moderation-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (isSevere && !window.confirm(`${labels[action]}? Esta operação não poderá ser desfeita automaticamente.`)) return;
    const body = { action, targetId, reason: form.get("reason"), evidenceUrl: form.get("evidenceUrl") };
    if (action === "timeout") body.durationMs = Number(form.get("minutes")) * 60_000;
    try {
      await api("/api/moderation", { method: "POST", body: JSON.stringify(body) });
      closeModal();
      toast(`${labels[action]} concluído.`);
      await openProfile(targetId);
      if (state.page === "dashboard") renderDashboard();
    } catch (error) { toast(error.message, "error"); }
  });
}

function openUnwarnModal(targetId, warningId) {
  showModal(`<div class="modal-head"><div><h2>Remover advertência</h2><p>A remoção e a justificativa ficarão registradas permanentemente na auditoria.</p></div><button class="icon-button" data-close-modal>${icon("close")}</button></div><form id="unwarn-form"><div class="field"><label for="unwarn-confirm">Confirme o ID da advertência #${warningId}</label><input class="input" id="unwarn-confirm" name="warningId" inputmode="numeric" required></div><div class="field" style="margin-top:13px"><label for="unwarn-reason">Justificativa para remover</label><textarea class="textarea" id="unwarn-reason" name="reason" maxlength="1000" required></textarea></div><div class="modal-foot"><button class="button" type="button" data-close-modal>Cancelar</button><button class="button primary" type="submit">Remover</button></div></form>`);
  document.querySelector("#unwarn-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("warningId") !== String(warningId)) return toast("O ID informado não corresponde.", "error");
    try {
      await api("/api/moderation", { method: "POST", body: JSON.stringify({
        action: "unwarn",
        targetId,
        relatedId: warningId,
        reason: form.get("reason"),
      }) });
      closeModal();
      toast("Advertência removida e registrada.");
      openProfile(targetId);
    } catch (error) { toast(error.message, "error"); }
  });
}

function openUnbanModal() {
  showModal(`<div class="modal-head"><div><h2>Desbanir usuário</h2><p>O usuário precisa estar banido do servidor. A ação e o motivo ficarão registrados.</p></div><button class="icon-button" data-close-modal aria-label="Fechar">${icon("close")}</button></div><form id="unban-form"><div class="field"><label for="unban-id">ID do usuário Discord</label><input class="input" id="unban-id" name="targetId" inputmode="numeric" pattern="[0-9]{17,20}" required placeholder="123456789012345678"></div><div class="field" style="margin-top:13px"><label for="unban-reason">Motivo</label><textarea class="textarea" id="unban-reason" name="reason" maxlength="1000" required></textarea></div><div class="modal-foot"><button class="button" type="button" data-close-modal>Cancelar</button><button class="button primary" type="submit">Confirmar desbanimento</button></div></form>`);
  document.querySelector("#unban-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!window.confirm("Confirmar o desbanimento deste usuário?")) return;
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/moderation", { method: "POST", body: JSON.stringify({
        action: "unban",
        targetId: form.get("targetId").trim(),
        reason: form.get("reason"),
      }) });
      closeModal();
      toast("Usuário desbanido e ação registrada.");
      renderLogs("punishments");
    } catch (error) { toast(error.message, "error"); }
  });
}

function openNoteModal(memberId) {
  showModal(`<div class="modal-head"><div><h2>Observação interna</h2><p>Informação visível somente a integrantes autorizados.</p></div><button class="icon-button" data-close-modal>${icon("close")}</button></div><form id="note-form"><div class="field"><label for="member-note">Nota</label><textarea class="textarea" id="member-note" name="note" maxlength="2000" required></textarea></div><div class="modal-foot"><button class="button" type="button" data-close-modal>Cancelar</button><button class="button primary" type="submit">Salvar nota</button></div></form>`);
  document.querySelector("#note-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api(`/api/members/${memberId}/notes`, { method: "POST", body: JSON.stringify({ note: new FormData(event.currentTarget).get("note") }) });
      closeModal();
      toast("Observação salva.");
      openProfile(memberId);
    } catch (error) { toast(error.message, "error"); }
  });
}

function promptModal(title, description, notes = [], inputLabel = "Nova observação") {
  return new Promise((resolve) => {
    const history = notes.length ? `<div class="profile-section"><h3>Histórico de observações</h3>${notes.map((item) => `<div class="log-line"><div><strong>${escapeHtml(item.actor_tag)}</strong><p>${escapeHtml(item.note)}</p><span class="subtle-copy">${formatDate(item.created_at)}</span></div></div>`).join("")}</div>` : '<p class="subtle-copy">Ainda não há observações registradas.</p>';
    showModal(`<div class="modal-head"><div><h2>${escapeHtml(title)}</h2><p>${escapeHtml(description)}</p></div><button class="icon-button" data-cancel>${icon("close")}</button></div>${history}<form id="prompt-form"><div class="field"><label for="ticket-note">${escapeHtml(inputLabel)}</label><textarea class="textarea" id="ticket-note" name="value" maxlength="2000" required></textarea></div><div class="modal-foot"><button class="button" type="button" data-cancel>Cancelar</button><button class="button primary" type="submit">Salvar</button></div></form>`);
    document.querySelectorAll("[data-cancel]").forEach((button) => button.addEventListener("click", () => { closeModal(); resolve(""); }));
    document.querySelector("#prompt-form").addEventListener("submit", (event) => {
      event.preventDefault();
      resolve(new FormData(event.currentTarget).get("value").trim());
      closeModal();
    });
  });
}

async function logout() {
  try {
    await api("/auth/logout", { method: "POST" });
    state.eventSource?.close();
    window.location.href = "/";
  } catch (error) { toast(error.message, "error"); }
}

async function start() {
  const params = new URLSearchParams(location.search);
  if (params.get("login")) {
    showAuth(params.get("login"));
    history.replaceState(null, "", "/");
    return;
  }
  try {
    const me = await api("/api/me");
    state.user = me.user;
    state.user.rank = me.rank;
    state.guild = me.guild;
    state.csrf = me.csrf;
    state.permissions = me.permissions || [];
    const inviteMatch = location.pathname.match(/^\/invite\/([A-Za-z0-9]+)$/);
    state.inviteCode = inviteMatch?.[1]?.toUpperCase() || null;
    state.page = state.inviteCode ? "streams" : (pageTitles[location.hash.slice(1)] ? location.hash.slice(1) : "dashboard");
    renderShell();
    if (state.inviteCode) {
      api(`/api/streams/invites/${encodeURIComponent(state.inviteCode)}/join`, { method: "POST", body: { code: state.inviteCode } })
        .then(async (joined) => {
          state.activeStreamRoom = joined.room;
          state.streamParticipants = joined.participants;
          history.replaceState(null, "", "/#streams");
          await renderStreams();
        })
        .catch((error) => toast(error.message, "error"));
    }
    state.eventSource = new EventSource("/api/events");
    window.setInterval(() => refreshStatsPage(), STATS_REFRESH_INTERVAL);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") refreshStatsPage();
    });
    state.eventSource.addEventListener("update", (event) => {
      const update = JSON.parse(event.data);
      if (update.type === "presence" && ["dashboard", "statistics", "staff"].includes(state.page)) {
        window.clearTimeout(state.presenceTimer);
        state.presenceTimer = window.setTimeout(() => {
          if (["dashboard", "statistics"].includes(state.page)) refreshStatsPage(true);
          if (state.page === "staff") renderStaff();
        }, 500);
      }
      if (state.stats) {
        state.stats.botConnected = update.type === "bot" ? update.action !== "disconnect" : state.stats.botConnected;
        updateSidebarBotStatus();
      }
      if (["dashboard", "statistics"].includes(state.page) && update.type !== "presence") {
        refreshStatsPage(true);
      }
      if (state.page === "tickets" && update.type === "ticket") {
        if (["message", "reply"].includes(update.operation)
          && Number(update.id) === Number(state.selectedTicketId)) {
          refreshTicketConversation(update.id).catch((error) => {
            console.error("Não foi possível atualizar a conversa do atendimento:", error);
          });
        } else {
          renderTickets();
        }
      }
      if (update.type === "appeal" && update.action === "assignment" && update.assigneeId === state.user.id) {
        toast(`A apelação #${update.id} foi atribuída a você.`);
      }
      if (state.page === "appeals" && update.type === "appeal") renderAppeals();
      if (state.page === "reports" && update.type === "report") renderReports();
      if (state.page === "inbox" && ["ticket", "appeal", "report"].includes(update.type)) renderInbox();
      if (state.page === "events" && update.type === "community-event") renderCommunityEvents();
      if (state.page === "automation" && update.type === "announcements") renderAutomation();
      if (["punishments", "history", "logs"].includes(state.page)) renderLogs(state.page);
      if (state.page === "activity" && ["ticket", "moderation", "member", "appeal", "report"].includes(update.type)) renderStaffActivity();
      if (state.page === "warnings") renderLogs("warnings");
      if (state.page === "staff" && update.type === "member") renderStaff();
      if (state.page === "roles" && update.type === "roles") renderRoles();
      if (update.type === "settings") {
        if (state.page === "settings") renderSettings();
        if (state.page === "channels") renderChannels();
        if (state.page === "automation") renderAutomation();
        if (state.page === "server") renderServer();
      }
      if (state.page === "admin" && ["settings", "ticket", "roles", "moderation", "member", "report"].includes(update.type)) {
        renderAdminOverview();
      }
      if (state.page === "channels" && update.type === "ticket") renderChannels();
      if (state.page === "server" && ["bot", "ticket", "moderation", "member", "roles"].includes(update.type)) renderServer();
      if (state.page === "integration" && update.type === "bot") renderIntegration();
      if (["streams", "stream-admin"].includes(state.page) && update.type === "streams") {
        state.page === "streams" ? renderStreams() : renderStreamAdmin();
      }
      if (state.page === "members" && state.selectedProfile?.member.id === update.memberId) openProfile(update.memberId);
    });
    state.eventSource.addEventListener("access-changed", () => {
      state.eventSource.close();
      window.location.reload();
    });
    window.addEventListener("popstate", () => {
      const next = location.hash.slice(1);
      if (pageTitles[next]) { state.page = next; renderShell(); }
    });
  } catch (error) {
    if (error.message.includes("permissão")) showAuth("unauthorized");
    else if (error.message.includes("desconectado")) showAuth("bot-offline");
    else showAuth();
  }
}

start();
