const content = document.querySelector("#roster-content");
const modalRoot = document.querySelector("#roster-modal-root");
const count = document.querySelector("#roster-count");
const searchInput = document.querySelector("#roster-search");
let rosterMembers = [];
let rosterCategories = [];
let lastFocusedElement = null;
let currentAudio = null;
let activeProfileId = null;
let rosterRefreshTimeout = null;
let rosterLoaded = false;
let activityClock = null;
let rosterRequestId = 0;

function escapeRosterHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function rosterInitial(name) {
  return escapeRosterHtml(String(name || "?").trim().slice(0, 1).toUpperCase() || "?");
}

function rosterImage(url, name, className = "") {
  return url
    ? `<img class="${className || "roster-card-image"}" data-roster-image="true" data-roster-name="${escapeRosterHtml(name)}" src="${escapeRosterHtml(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : `<span class="roster-card-placeholder ${className}">${rosterInitial(name)}</span>`;
}

function statusMarkup(status) {
  if (!["online", "idle", "dnd"].includes(status)) return "";
  const labels = { online: "Online", idle: "Ausente", dnd: "Ocupado" };
  return `<span class="roster-status ${status}" title="${labels[status]}" aria-label="${labels[status]}"></span>`;
}

function memberRoleLabel(member, fallback = "Integrante") {
  return member.role_label || member.discord.roles[0] || fallback;
}

function activityTypeLabel(type) {
  return ({ 0: "Jogando", 1: "Transmitindo", 2: "Ouvindo", 3: "Assistindo", 4: "Status personalizado", 5: "Competindo" })[type]
    || "Atividade";
}

function activityTitle(activity) {
  if (!activity) return "";
  if (activity.type === 4) return activity.details || activity.state;
  return activity.type === 2 ? activity.details || activity.name : activity.name || activity.details || activity.state;
}

function activitySubtitle(activity) {
  if (!activity || activity.type === 4) return "";
  const subtitle = activity.type === 2 ? activity.state : activity.details || activity.state;
  return subtitle && subtitle !== activityTitle(activity) ? subtitle : "";
}

function formatActivityElapsed(startedAt) {
  const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  const remainder = seconds % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${minutes}:${String(remainder).padStart(2, "0")}`;
}

function activityTimeMarkup(startedAt, compact = false) {
  if (!Number.isSafeInteger(startedAt) || startedAt <= 0 || startedAt > Date.now()) return "";
  const time = new Date(startedAt).toISOString();
  return `<time class="${compact ? "roster-card-activity-time" : "roster-activity-time"}" datetime="${time}" data-activity-start="${startedAt}">${formatActivityElapsed(startedAt)}</time>`;
}

function updateActivityTimes() {
  const timeElements = document.querySelectorAll("[data-activity-start]");
  for (const element of timeElements) {
    element.textContent = formatActivityElapsed(Number(element.dataset.activityStart));
  }
  if (!timeElements.length && activityClock) {
    window.clearInterval(activityClock);
    activityClock = null;
  } else if (timeElements.length && !activityClock) {
    activityClock = window.setInterval(updateActivityTimes, 1000);
  }
}

function activitySvgMarkup(type) {
  const icons = {
    0: '<path d="M6 9h12a4 4 0 0 1 3.8 5l-.7 2.2a2 2 0 0 1-3.3.8L15.5 14h-7l-2.3 3a2 2 0 0 1-3.3-.8L2.2 14A4 4 0 0 1 6 9Z"/><path d="M7 11v4m-2-2h4m7-1h.01M18 14h.01"/>',
    1: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="m10 8 5 2.5-5 2.5zM8 21h8m-4-4v4"/>',
    2: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    3: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4m-3-10a3 3 0 1 1 6 0c0 2-3 3-3 3s-3-1-3-3Z"/>',
    5: '<path d="M8 21h8m-4-4v4m-5-17h10v5a5 5 0 0 1-10 0V4Zm0 2H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4"/>',
  };
  const path = icons[type] || '<path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4"/><circle cx="12" cy="12" r="4"/>';
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
}

function activityIconMarkup(activity, compact = false) {
  const iconClass = compact ? "roster-card-activity-icon" : "roster-activity-icon";
  if (!activity.imageUrl) return `<span class="${iconClass}">${activitySvgMarkup(activity.type)}</span>`;
  const smallImage = activity.smallImageUrl
    ? `<img class="roster-activity-small-image" data-activity-image="small" src="${escapeRosterHtml(activity.smallImageUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : "";
  return `<span class="${iconClass}" data-activity-icon-type="${Number.isInteger(activity.type) ? activity.type : -1}">
    <img class="roster-activity-large-image" data-activity-image="large" src="${escapeRosterHtml(activity.imageUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">
    ${smallImage}
  </span>`;
}

function activityMarkup(activity) {
  const title = activityTitle(activity);
  if (!title) return "";
  const subtitle = activitySubtitle(activity);
  return `<section class="roster-activity" aria-label="Atividade no Discord">
    ${activityIconMarkup(activity)}
    <div class="roster-activity-copy">
      <div class="roster-activity-meta"><span>${activityTypeLabel(activity.type)}</span>${activityTimeMarkup(activity.startedAt)}</div>
      <strong>${escapeRosterHtml(title)}</strong>
      ${subtitle ? `<p>${escapeRosterHtml(subtitle)}</p>` : ""}
    </div>
  </section>`;
}

function roleChipsMarkup(roles = []) {
  const visibleRoles = roles.slice(0, 3);
  return `${visibleRoles.map((role) => `<span class="roster-role-chip">${escapeRosterHtml(role)}</span>`).join("")}${
    roles.length > visibleRoles.length
      ? `<span class="roster-role-chip roster-role-more">+${roles.length - visibleRoles.length}</span>`
      : ""}`;
}

function socialIconMarkup(link) {
  const label = String(link.label || "").toLowerCase();
  const url = String(link.url || "").toLowerCase();
  const host = url.replace(/^https?:\/\//, "").split(/[/?#]/, 1)[0].replace(/^www\./, "");
  const hasLabel = (...labels) => labels.includes(label);
  const hasUrl = (...domains) => domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
  let platform = "link";
  if (hasLabel("instagram", "insta", "ig") || hasUrl("instagram.com")) platform = "instagram";
  else if (hasLabel("youtube", "yt") || hasUrl("youtube.com", "youtu.be")) platform = "youtube";
  else if (hasLabel("tiktok", "tik tok") || hasUrl("tiktok.com")) platform = "tiktok";
  else if (hasLabel("twitch") || hasUrl("twitch.tv")) platform = "twitch";
  else if (hasLabel("x", "twitter") || hasUrl("x.com", "twitter.com")) platform = "x";
  else if (hasLabel("discord") || hasUrl("discord.com", "discord.gg")) platform = "discord";
  else if (hasLabel("spotify") || hasUrl("spotify.com")) platform = "spotify";
  else if (hasLabel("github") || hasUrl("github.com")) platform = "github";
  else if (hasLabel("linkedin") || hasUrl("linkedin.com")) platform = "linkedin";
  else if (hasLabel("facebook", "fb") || hasUrl("facebook.com", "fb.com")) platform = "facebook";

  const icons = {
    instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".7" fill="currentColor"/>',
    youtube: '<rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="m10 9 5 3-5 3z"/>',
    tiktok: '<path d="M14 4v10a3.5 3.5 0 1 1-3-3.46M14 7c1.2 1.5 2.8 2.2 4.5 2.2"/>',
    twitch: '<path d="M5 3h16v13l-4 4h-4l-3 2v-2H5z"/><path d="M10 8v5M15 8v5"/>',
    x: '<path d="m5 4 14 16M19 4 5 20"/>',
    discord: '<path d="M7 7.5a15 15 0 0 1 10 0l2 9a12 12 0 0 1-4 2l-1-1.5h-4L9 18.5a12 12 0 0 1-4-2z"/><circle cx="9" cy="12" r=".8" fill="currentColor"/><circle cx="15" cy="12" r=".8" fill="currentColor"/>',
    spotify: '<circle cx="12" cy="12" r="9"/><path d="M7 10c3.5-1 7.5-.6 10 1M8 13c2.8-.7 5.7-.3 8 1M9 16c2-.4 3.8-.1 5 .6"/>',
    github: '<circle cx="12" cy="12" r="9"/><path d="m9 9-3 3 3 3M15 9l3 3-3 3"/>',
    linkedin: '<path d="M5 9v10M5 5h.01M10 19v-6a4 4 0 0 1 8 0v6M10 10v9"/>',
    facebook: '<path d="M14 21v-8h3l.5-4H14V7c0-1.2.4-2 2-2h1.7V1.5c-.8-.1-1.7-.2-2.7-.2-3 0-5 1.8-5 5V9H7v4h3v8z"/>',
    link: '<path d="M10 13.5a4 4 0 0 0 5.7 0l2-2a4 4 0 0 0-5.7-5.7l-1.1 1.1M14 10.5a4 4 0 0 0-5.7 0l-2 2A4 4 0 0 0 12 18.2l1.1-1.1"/>',
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[platform]}</svg>`;
}

function renderRoster(data) {
  rosterMembers = data.members;
  rosterCategories = data.categories;
  rosterLoaded = true;
  const query = searchInput.value.trim().toLocaleLowerCase("pt-BR");
  const categoryMap = new Map(rosterCategories.map((category) => [Number(category.id), category.name]));
  const visibleMembers = rosterMembers.filter((member) => {
    if (!query) return true;
    const categoryId = member.category_id === null ? null : Number(member.category_id);
    const searchable = [
      member.display_name,
      member.discord.displayName,
      member.discord.globalName,
      member.discord.username,
      member.discord_id,
      member.role_label,
      member.discord.roles.join(" "),
      categoryMap.get(categoryId),
      member.bio,
    ].filter(Boolean).join(" ").toLocaleLowerCase("pt-BR");
    return searchable.includes(query);
  });
  count.textContent = query
    ? `${visibleMembers.length} de ${rosterMembers.length} integrantes`
    : `${rosterMembers.length} ${rosterMembers.length === 1 ? "integrante" : "integrantes"}`;
  if (!visibleMembers.length) {
    if (query) {
      content.innerHTML = `<div class="roster-empty"><strong>Nenhum perfil encontrado</strong><p>Tente outro nome, usuário ou cargo.</p></div>`;
      return;
    }
    content.innerHTML = `<div class="roster-empty"><strong>O elenco está sendo preparado.</strong><p>Os perfis publicados aparecerão aqui assim que forem configurados.</p></div>`;
    return;
  }
  const grouped = new Map();
  for (const member of visibleMembers) {
    const categoryId = member.category_id === null ? null : Number(member.category_id);
    const key = categoryId === null ? "none" : String(categoryId);
    const group = grouped.get(key) || { name: categoryMap.get(categoryId) || "Outros", members: [] };
    group.members.push(member);
    grouped.set(key, group);
  }
  const orderedGroups = [
    ...data.categories.map((category) => grouped.get(String(category.id))).filter(Boolean),
    grouped.get("none"),
  ].filter(Boolean);
  content.innerHTML = orderedGroups.map((group) => `<section class="roster-category">
    <header class="roster-category-heading"><h2>${escapeRosterHtml(group.name)}</h2><span>${group.members.length}</span></header>
    <div class="roster-grid">${group.members.map((member) => {
      const name = member.display_name || member.discord.displayName || member.discord.globalName;
      return `<button class="roster-card" type="button" data-roster-profile="${escapeRosterHtml(member.discord_id)}" aria-label="Abrir perfil de ${escapeRosterHtml(name)}">
        <span class="roster-card-avatar">${rosterImage(member.discord.avatar, name)}${statusMarkup(member.discord.status)}</span>
        <span class="roster-card-copy"><strong>${escapeRosterHtml(name)}</strong><span>${escapeRosterHtml(memberRoleLabel(member, group.name))}</span>
          ${member.discord.activity && activityTitle(member.discord.activity)
            ? `<span class="roster-card-activity">${activityIconMarkup(member.discord.activity, true)}<span>${escapeRosterHtml(activityTypeLabel(member.discord.activity.type))}</span><strong>${escapeRosterHtml(activityTitle(member.discord.activity))}</strong>${activityTimeMarkup(member.discord.activity.startedAt, true)}</span>`
            : ""}
        </span>
        <span class="roster-card-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 17 17 7M7 7h10v10"/></svg></span>
      </button>`;
    }).join("")}</div>
    </section>`).join("");
    updateActivityTimes();
}

function formatAudioTime(seconds) {
  if (!Number.isFinite(seconds)) return "0:00";
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function syncProfileBanner(member) {
  const modal = modalRoot.querySelector(".roster-modal");
  const holder = modalRoot.querySelector(".roster-modal-banner");
  if (!modal || !holder) return;

  const sources = [...new Set([member.banner_url, member.discord?.banner].filter(Boolean))];
  let image = holder.querySelector("img");
  if (!sources.length) {
    image?.remove();
    modal.classList.add("no-banner");
    return;
  }

  modal.classList.remove("no-banner");
  const currentSource = image?.dataset.bannerSource;
  let sourceIndex = sources.indexOf(currentSource);
  if (sourceIndex < 0) sourceIndex = 0;
  if (!image) {
    image = document.createElement("img");
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    holder.prepend(image);
  }

  const useSource = (index) => {
    sourceIndex = index;
    image.dataset.bannerSource = sources[index];
    image.src = sources[index];
  };
  image.onerror = () => {
    if (sourceIndex + 1 < sources.length) {
      useSource(sourceIndex + 1);
      return;
    }
    image.remove();
    modal.classList.add("no-banner");
  };
  if (image.dataset.bannerSource !== sources[sourceIndex]) useSource(sourceIndex);
}

function renderProfile(member) {
  closeProfile(false);
  lastFocusedElement = document.activeElement;
  activeProfileId = member.discord_id;
  const name = member.display_name || member.discord.displayName || member.discord.globalName;
  const roleLabel = memberRoleLabel(member);
  const extraRoles = member.discord.roles.filter((role) => role !== roleLabel);
  const statusLabels = { online: "Online", idle: "Ausente", dnd: "Ocupado" };
  const socials = member.socialLinks.map((link) =>
    `<a href="${escapeRosterHtml(link.url)}" target="_blank" rel="noopener noreferrer" title="${escapeRosterHtml(link.label)}">${socialIconMarkup(link)}<span>${escapeRosterHtml(link.label)}</span></a>`).join("");
  const musicNote = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
  const music = member.music_url
    ? `<section class="roster-music" aria-label="Player musical">
        <div class="roster-album">${member.music_cover
          ? `<img src="${escapeRosterHtml(member.music_cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
          : musicNote}</div>
        <div class="roster-track"><strong>${escapeRosterHtml(member.music_title)}</strong><span>${escapeRosterHtml(member.music_artist)}</span></div>
        <button class="roster-play" id="roster-play" type="button" aria-label="Reproduzir música"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 12 7-12 7z"/></svg></button>
        <audio id="roster-audio" preload="none" src="${escapeRosterHtml(member.music_url)}"></audio>
        <div class="roster-audio-controls">
          <input id="roster-progress" type="range" min="0" max="1000" value="0" aria-label="Progresso da música">
          <input class="roster-volume" id="roster-volume" type="range" min="0" max="1" step="0.01" value="0.8" aria-label="Volume">
          <div class="roster-audio-time"><span id="roster-elapsed">0:00</span><span id="roster-duration">0:00</span></div>
        </div>
        <p class="roster-audio-error" id="roster-audio-error" role="status" hidden></p>
      </section>`
    : '<p class="roster-music-empty">Nenhuma música configurada para este perfil.</p>';
  modalRoot.innerHTML = `<div class="roster-modal-backdrop" id="roster-backdrop">
    <section class="roster-modal" role="dialog" aria-modal="true" aria-labelledby="roster-profile-name">
      <button class="roster-modal-close" id="roster-close" type="button" aria-label="Fechar perfil">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
      </button>
      <div class="roster-modal-banner"></div>
      <div class="roster-modal-content">
        <div class="roster-modal-identity">
          ${rosterImage(member.discord.avatar, name, `roster-modal-avatar${member.discord.avatar ? "" : " roster-modal-placeholder"}`)}
          <header class="roster-modal-heading"><div><h2 id="roster-profile-name">${escapeRosterHtml(name)}</h2>
            <p class="roster-modal-role">${escapeRosterHtml(roleLabel)}</p></div>
            ${statusLabels[member.discord.status] ? `<span class="roster-modal-status ${member.discord.status}">${statusLabels[member.discord.status]}</span>` : ""}
          </header>
        </div>
        <div class="roster-account-details">
          <span class="roster-modal-handle">${member.discord.username ? `@${escapeRosterHtml(member.discord.username)}` : "Membro NineX"}</span>
          <a class="roster-discord-link" href="https://discord.com/users/${escapeRosterHtml(member.discord.id)}" target="_blank" rel="noopener noreferrer">Abrir perfil Discord <span aria-hidden="true">↗</span></a>
        </div>
        ${extraRoles.length ? `<div class="roster-role-list" aria-label="Outros cargos do Discord">${roleChipsMarkup(extraRoles)}</div>` : ""}
        ${activityMarkup(member.discord.activity)}
        ${member.bio ? `<p class="roster-modal-bio">${escapeRosterHtml(member.bio).replace(/\n/g, "<br>")}</p>` : ""}
        ${socials ? `<nav class="roster-socials" aria-label="Redes sociais">${socials}</nav>` : ""}
        ${music}
      </div>
    </section>
  </div>`;
  const backdrop = document.querySelector("#roster-backdrop");
  const closeButton = document.querySelector("#roster-close");
  syncProfileBanner(member);
  const album = modalRoot.querySelector(".roster-album");
  const albumImage = album?.querySelector("img");
  albumImage?.addEventListener("error", () => { album.innerHTML = musicNote; }, { once: true });
  closeButton.addEventListener("click", () => closeProfile());
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) closeProfile();
  });
  closeButton.focus();
  updateActivityTimes();
  setupPlayer();
}

function updateOpenProfile(member) {
  if (activeProfileId !== member.discord_id) return;
  const name = member.display_name || member.discord.displayName || member.discord.globalName;
  const avatar = modalRoot.querySelector(".roster-modal-avatar");
  if (avatar) {
    const avatarUrl = member.discord.avatar;
    if (avatarUrl && avatar instanceof HTMLImageElement) {
      avatar.dataset.rosterName = name;
      if (avatar.getAttribute("src") !== avatarUrl) avatar.src = avatarUrl;
    } else if (!avatarUrl && avatar instanceof HTMLImageElement) {
      avatar.outerHTML = rosterImage("", name, "roster-modal-avatar roster-modal-placeholder");
    } else if (avatarUrl) {
      avatar.outerHTML = rosterImage(avatarUrl, name, "roster-modal-avatar");
    } else {
      avatar.textContent = String(name || "?").trim().slice(0, 1).toUpperCase() || "?";
    }
  }
  syncProfileBanner(member);
  modalRoot.querySelector("#roster-profile-name").textContent = name;
  modalRoot.querySelector(".roster-modal-role").textContent = memberRoleLabel(member);
  modalRoot.querySelector(".roster-modal-handle").textContent =
    member.discord.username ? `@${member.discord.username}` : "Membro NineX";
  const extraRoles = member.discord.roles.filter((role) => role !== memberRoleLabel(member));
  const roleList = modalRoot.querySelector(".roster-role-list");
  if (extraRoles.length) {
    if (roleList) roleList.innerHTML = roleChipsMarkup(extraRoles);
    else {
      const newRoleList = document.createElement("div");
      newRoleList.className = "roster-role-list";
      newRoleList.setAttribute("aria-label", "Outros cargos do Discord");
      newRoleList.innerHTML = roleChipsMarkup(extraRoles);
      modalRoot.querySelector(".roster-account-details").after(newRoleList);
    }
  } else {
    roleList?.remove();
  }
  const statusLabels = { online: "Online", idle: "Ausente", dnd: "Ocupado" };
  const heading = modalRoot.querySelector(".roster-modal-heading");
  let status = heading.querySelector(".roster-modal-status");
  if (statusLabels[member.discord.status]) {
    if (!status) {
      status = document.createElement("span");
      heading.append(status);
    }
    status.className = `roster-modal-status ${member.discord.status}`;
    status.textContent = statusLabels[member.discord.status];
  } else {
    status?.remove();
  }
  const activity = modalRoot.querySelector(".roster-activity");
  const activityMarkupValue = activityMarkup(member.discord.activity);
  if (activityMarkupValue) {
    if (activity) activity.outerHTML = activityMarkupValue;
    else modalRoot.querySelector(".roster-role-list, .roster-account-details").insertAdjacentHTML("afterend", activityMarkupValue);
  } else {
    activity?.remove();
  }
  updateActivityTimes();
}

function setupPlayer() {
  const audio = document.querySelector("#roster-audio");
  if (!audio) return;
  currentAudio = audio;
  const playButton = document.querySelector("#roster-play");
  const progress = document.querySelector("#roster-progress");
  const volume = document.querySelector("#roster-volume");
  const elapsed = document.querySelector("#roster-elapsed");
  const duration = document.querySelector("#roster-duration");
  const error = document.querySelector("#roster-audio-error");
  const updateRangeFill = (input, value) => {
    input.style.setProperty("--range-progress", `${Math.max(0, Math.min(1, value)) * 100}%`);
  };
  const playIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 12 7-12 7z"/></svg>';
  const pauseIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM15 5h4v14h-4z"/></svg>';
  const playAudio = async () => {
    error.hidden = true;
    try { await audio.play(); }
    catch (playError) {
      error.textContent = playError.name === "NotAllowedError"
        ? "O navegador bloqueou a reprodução automática. Toque em reproduzir para tentar novamente."
        : "Não foi possível reproduzir. Confira o link e as permissões do áudio.";
      error.hidden = false;
    }
  };
  playButton.addEventListener("click", async () => {
    if (audio.paused) await playAudio();
    else audio.pause();
  });
  audio.addEventListener("play", () => {
    playButton.innerHTML = pauseIcon;
    playButton.setAttribute("aria-label", "Pausar música");
  });
  audio.addEventListener("pause", () => {
    playButton.innerHTML = playIcon;
    playButton.setAttribute("aria-label", "Reproduzir música");
  });
  audio.addEventListener("loadedmetadata", () => { duration.textContent = formatAudioTime(audio.duration); });
  audio.addEventListener("timeupdate", () => {
    elapsed.textContent = formatAudioTime(audio.currentTime);
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      progress.value = String(Math.round(audio.currentTime / audio.duration * 1000));
      updateRangeFill(progress, audio.currentTime / audio.duration);
    }
  });
  audio.addEventListener("error", () => {
    error.textContent = "Áudio indisponível. Confira o link ou as permissões do canal Discord.";
    error.hidden = false;
  });
  progress.addEventListener("input", () => {
    updateRangeFill(progress, Number(progress.value) / Number(progress.max));
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      audio.currentTime = Number(progress.value) / 1000 * audio.duration;
    }
  });
  volume.addEventListener("input", () => {
    audio.volume = Number(volume.value);
    updateRangeFill(volume, audio.volume);
  });
  audio.volume = Number(volume.value);
  updateRangeFill(volume, audio.volume);
  void playAudio();
}

function closeProfile(restoreFocus = true) {
  activeProfileId = null;
  const backdrop = document.querySelector("#roster-backdrop");
  if (!backdrop) return;
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.removeAttribute("src");
    currentAudio.load();
    currentAudio = null;
  }
  backdrop.classList.add("closing");
  backdrop.querySelector(".roster-modal")?.classList.add("closing");
  window.setTimeout(() => {
    if (modalRoot.contains(backdrop)) modalRoot.innerHTML = "";
  }, 160);
  if (restoreFocus && lastFocusedElement instanceof HTMLElement) lastFocusedElement.focus();
}

content.addEventListener("click", (event) => {
  const button = event.target instanceof Element ? event.target.closest("[data-roster-profile]") : null;
  if (!button) return;
  const member = rosterMembers.find((item) => item.discord_id === button.dataset.rosterProfile);
  if (member) renderProfile(member);
});

searchInput.addEventListener("input", () => {
  if (rosterLoaded) renderRoster({ members: rosterMembers, categories: rosterCategories });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.querySelector("#roster-backdrop")) closeProfile();
});

document.addEventListener("error", (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement)) return;
  if (image.dataset.rosterImage === "true") {
    const placeholder = document.createElement("span");
    placeholder.className = `roster-card-placeholder ${image.className}`;
    if (image.classList.contains("roster-modal-avatar")) placeholder.classList.add("roster-modal-placeholder");
    placeholder.textContent = String(image.dataset.rosterName || "?").trim().slice(0, 1).toUpperCase() || "?";
    image.replaceWith(placeholder);
  } else if (image.dataset.rosterBanner === "true") {
    image.remove();
  } else if (image.dataset.activityImage === "small") {
    image.remove();
  } else if (image.dataset.activityImage === "large") {
    const icon = image.closest("[data-activity-icon-type]");
    if (icon) icon.innerHTML = activitySvgMarkup(Number(icon.dataset.activityIconType));
  }
}, true);

async function loadRoster({ quiet = false } = {}) {
  const requestId = ++rosterRequestId;
  if (!quiet) content.innerHTML = '<div class="roster-loading"><span></span><span></span><span></span></div>';
  try {
    const response = await fetch("/api/roster", { cache: "no-store", headers: { Accept: "application/json" } });
    const data = await response.json();
    if (requestId !== rosterRequestId) return;
    if (!response.ok) throw new Error(data.error || "Não foi possível carregar o elenco.");
    const openProfileId = activeProfileId;
    renderRoster(data);
    if (openProfileId) {
      const updatedProfile = data.members.find((member) => member.discord_id === openProfileId);
      if (updatedProfile) updateOpenProfile(updatedProfile);
      else closeProfile();
    }
  } catch (error) {
    if (requestId !== rosterRequestId) return;
    if (quiet) {
      console.error("Falha ao atualizar o elenco em tempo real:", error);
      return;
    }
    count.textContent = "";
    content.innerHTML = `<div class="roster-error"><strong>Elenco temporariamente indisponível</strong>
      <p>${escapeRosterHtml(error.message)}</p><button class="button" id="roster-retry" type="button">Tentar novamente</button></div>`;
    document.querySelector("#roster-retry").addEventListener("click", loadRoster);
  }
}

function scheduleRosterRefresh() {
  window.clearTimeout(rosterRefreshTimeout);
  rosterRefreshTimeout = window.setTimeout(() => { void loadRoster({ quiet: true }); }, 250);
}

loadRoster();
if ("EventSource" in window) {
  const rosterEvents = new EventSource("/api/roster/events");
  rosterEvents.addEventListener("update", scheduleRosterRefresh);
  window.setInterval(() => {
    if (document.visibilityState === "visible") void loadRoster({ quiet: true });
  }, 120_000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void loadRoster({ quiet: true });
  });
  window.addEventListener("beforeunload", () => rosterEvents.close(), { once: true });
}
