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

function roleChipsMarkup(roles = []) {
  const visibleRoles = roles.slice(0, 3);
  return `${visibleRoles.map((role) => `<span class="roster-role-chip">${escapeRosterHtml(role)}</span>`).join("")}${
    roles.length > visibleRoles.length
      ? `<span class="roster-role-chip roster-role-more">+${roles.length - visibleRoles.length}</span>`
      : ""}`;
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
        <span class="roster-card-copy"><strong>${escapeRosterHtml(name)}</strong><span>${escapeRosterHtml(memberRoleLabel(member, group.name))}</span></span>
        <span class="roster-card-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 17 17 7M7 7h10v10"/></svg></span>
      </button>`;
    }).join("")}</div>
  </section>`).join("");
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
    `<a href="${escapeRosterHtml(link.url)}" target="_blank" rel="noopener noreferrer">${escapeRosterHtml(link.label)}</a>`).join("");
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
  playButton.addEventListener("click", async () => {
    error.hidden = true;
    if (audio.paused) {
      try { await audio.play(); }
      catch {
        error.textContent = "Não foi possível reproduzir. Use um link direto de áudio ou uma mensagem Discord com anexo acessível.";
        error.hidden = false;
      }
    } else audio.pause();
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
  }
}, true);

async function loadRoster({ quiet = false } = {}) {
  if (!quiet) content.innerHTML = '<div class="roster-loading"><span></span><span></span><span></span></div>';
  try {
    const response = await fetch("/api/roster", { cache: "no-store", headers: { Accept: "application/json" } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Não foi possível carregar o elenco.");
    const openProfileId = activeProfileId;
    renderRoster(data);
    if (openProfileId) {
      const updatedProfile = data.members.find((member) => member.discord_id === openProfileId);
      if (updatedProfile) updateOpenProfile(updatedProfile);
      else closeProfile();
    }
  } catch (error) {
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
