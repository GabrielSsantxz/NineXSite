const state = {
  user: null,
  guest: null,
  permissions: [],
  csrf: null,
  room: null,
  participants: [],
  socket: null,
  socketJoined: false,
  peers: new Map(),
  pendingIce: new Map(),
  remoteAudioStreams: new Map(),
  screenStream: null,
  micStream: null,
  privateRoom: false,
  broadcasterId: null,
  broadcasterTag: "",
  muted: true,
  audioEnabled: true,
  isSharing: false,
  adminRoom: false,
  reconnectAttempts: 0,
  reconnectTimer: null,
  broadcastAnnounced: false,
};

const $ = (selector) => document.querySelector(selector);
let identityResolver = null;
let identityLoginReturnTo = "";

function currentIdentity() {
  return state.user || state.guest;
}

function currentIdentityId() {
  return currentIdentity()?.id || null;
}

function escapeHtml(value) {
  const element = document.createElement("span");
  element.textContent = String(value ?? "");
  return element.innerHTML;
}

function toast(message) {
  const holder = $("#toast");
  holder.textContent = message;
  holder.classList.add("visible");
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => holder.classList.remove("visible"), 3200);
}

function discordLoginUrl(returnTo = `${location.pathname}${location.search}`) {
  return `/auth/discord?next=${encodeURIComponent(returnTo)}`;
}

async function api(url, options = {}) {
  const headers = options.headers ? new Headers(options.headers) : new Headers();
  if (options.body) headers.set("Content-Type", "application/json");
  if (state.csrf && !["GET", "HEAD"].includes(options.method || "GET")) {
    headers.set("X-CSRF-Token", state.csrf);
  }
  const response = await fetch(url, { ...options, headers, credentials: "same-origin" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Não foi possível concluir a ação.");
  return data;
}

function setAuthenticated(me) {
  state.user = me.user;
  state.guest = null;
  state.permissions = me.permissions || [];
  state.csrf = me.csrf;
  $("#header-login")?.remove();
  $("#header-user").innerHTML = `<span class="user-button">${escapeHtml(me.user.globalName || me.user.username)}</span>`;
  $("#discord-login").innerHTML = "Criar ou entrar em uma sala";
  if (!state.permissions.includes("*") && !state.permissions.includes("streams.create")) {
    const createTab = document.querySelector('.action-tab[data-mode="create"]');
    createTab?.classList.add("hidden");
    createTab?.classList.remove("active");
    document.querySelector('.action-tab[data-mode="join"]')?.classList.add("active");
    $("#create-room-form").classList.add("hidden");
    $("#join-room-form").classList.remove("hidden");
  }
}

async function loadUser() {
  try {
    setAuthenticated(await api("/api/me"));
  } catch {
    try {
      const session = await api("/api/guest/session");
      if (session.guest) {
        state.guest = session.guest;
        state.csrf = session.csrf;
      }
    } catch (error) {
      toast(error.message);
    }
    const login = () => { location.href = discordLoginUrl(); };
    $("#discord-login").addEventListener("click", login);
    $("#header-login").addEventListener("click", login);
  }
}

function promptIdentity(returnTo = `${location.pathname}${location.search}`) {
  const dialog = $("#identity-dialog");
  const discordIdentity = $("#discord-identity");
  const identity = currentIdentity();
  if (dialog.open) return Promise.resolve(false);
  identityLoginReturnTo = returnTo;
  discordIdentity.classList.toggle("hidden", !state.user);
  $("#discord-identity-name").textContent = state.user
    ? state.user.globalName || state.user.username
    : "";
  $("#guest-name").value = state.guest?.globalName || state.guest?.username || "";
  $("#identity-discord-login").classList.toggle("hidden", Boolean(state.user));
  $("#identity-description").textContent = identity
    ? "Confirme como quer aparecer para as outras pessoas."
    : "Entre com sua conta Discord ou escolha um nome de convidado.";
  if (typeof dialog.showModal !== "function") return Promise.reject(new Error("Seu navegador não oferece suporte à janela de entrada."));
  dialog.showModal();
  return new Promise((resolve) => {
    identityResolver = resolve;
    $("#guest-name").focus();
  });
}

function finishIdentity(result) {
  const dialog = $("#identity-dialog");
  if (dialog.open) dialog.close();
  const resolve = identityResolver;
  identityResolver = null;
  resolve?.(result);
}

async function submitGuestIdentity(event) {
  event.preventDefault();
  if (state.user) {
    finishIdentity(true);
    return;
  }
  const name = new FormData(event.currentTarget).get("name");
  const submit = event.currentTarget.querySelector("button[type=submit]");
  submit.disabled = true;
  try {
    const result = await api("/api/guest/identity", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    state.guest = result.guest;
    state.csrf = result.csrf;
    finishIdentity(true);
  } catch (error) {
    toast(error.message);
  } finally {
    submit.disabled = false;
  }
}

async function loadRooms() {
  try {
    const data = await api("/api/streams/public-rooms");
    if (!data.enabled) {
      $("#online-count").textContent = "Salas temporariamente desativadas";
      $("#rooms-grid").innerHTML = '<p class="room-card"><strong>O sistema de salas está desativado.</strong></p>';
      $("#rooms-grid").classList.remove("hidden");
      $(".room-actions").classList.add("hidden");
      $("#toggle-public-rooms").classList.add("hidden");
      return;
    }
    const limitInput = $("#room-limit");
    limitInput.max = String(Math.min(data.maxParticipants, 12));
    limitInput.value = String(Math.min(Number(limitInput.value), Number(limitInput.max)));
    const privateOption = document.querySelector('.privacy-card[data-private="true"]');
    privateOption.disabled = !data.allowPrivate;
    privateOption.title = data.allowPrivate ? "" : "Salas privadas desativadas pela administração";
    $("#online-count").textContent = `${data.onlineCount} pessoas online`;
    const holder = $("#rooms-grid");
    holder.innerHTML = data.rooms.map((room) => `
      <article class="room-card">
        <div>
          <strong>${escapeHtml(room.name)}</strong>
          <span>Sala pública · ${room.participant_count}/${room.max_participants} · ${room.is_live ? "Transmitindo" : "Aguardando"}</span>
        </div>
        <button type="button" data-room-id="${escapeHtml(room.id)}">Entrar</button>
      </article>
    `).join("") || '<p class="room-card"><strong>Nenhuma sala ativa</strong></p>';
    holder.querySelectorAll("[data-room-id]").forEach((button) => {
      button.addEventListener("click", () => {
        joinRoom(button.dataset.roomId);
      });
    });
  } catch (error) {
    toast(error.message);
  }
}

async function createRoom(event) {
  event.preventDefault();
  if (!state.user) {
    location.href = discordLoginUrl();
    return;
  }
  if (!state.permissions.includes("*") && !state.permissions.includes("streams.create")) {
    toast("Seu cargo não tem permissão para criar salas.");
    return;
  }
  const form = new FormData(event.currentTarget);
  const submit = event.currentTarget.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    const created = await api("/api/streams/rooms", {
      method: "POST",
      body: JSON.stringify({
        name: form.get("name"),
        maxParticipants: Number(form.get("limit")),
        private: state.privateRoom,
      }),
    });
    const entered = await joinRoom(created.room.id, "", true);
    if (created.inviteUrl) {
      if (!entered) {
        toast(`Sala criada, mas não foi possível entrar agora. Link: ${created.inviteUrl}`);
        return;
      }
      try {
        await navigator.clipboard.writeText(created.inviteUrl);
      } catch {}
      toast(`Sala criada. Link: ${created.inviteUrl}`);
    }
  } catch (error) {
    toast(error.message);
  } finally {
    submit.disabled = false;
  }
}

async function joinRoom(roomId, code = "", identityConfirmed = false) {
  const returnTo = `/comunicacao?join=${encodeURIComponent(roomId)}${code ? `&code=${encodeURIComponent(code)}` : ""}`;
  if (!identityConfirmed && !await promptIdentity(returnTo)) return false;
  try {
    const joined = await api(`/api/streams/rooms/${roomId}/join`, {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    state.room = joined.room;
    state.participants = joined.participants;
    state.adminRoom = false;
    showRoom();
    return true;
  } catch (error) {
    toast(error.message);
    return false;
  }
}

async function joinByCode(event) {
  event.preventDefault();
  const value = new FormData(event.currentTarget).get("code").trim();
  const match = value.match(/\/invite\/([A-Za-z0-9]+)$/);
  const code = (match?.[1] || value).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  await joinInviteCode(code);
}

async function joinInviteCode(code) {
  if (!code || !await promptIdentity(`/invite/${encodeURIComponent(code)}`)) return false;
  try {
    const joined = await api(`/api/streams/invites/${encodeURIComponent(code)}/join`, {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    state.room = joined.room;
    state.participants = joined.participants;
    state.adminRoom = false;
    showRoom();
    return true;
  } catch (error) {
    toast(error.message);
    return false;
  }
}

function showRoom() {
  $(".hero").classList.add("hidden");
  $(".room-actions").classList.add("hidden");
  $(".public-rooms").classList.add("hidden");
  $("#room-stage").classList.remove("hidden");
  $("#stage-name").textContent = state.room.name;
  $("#stage-code").textContent = state.room.code || "";
  $("#stage-private").textContent = state.room.is_private ? "Privada" : "Pública";
  const identity = currentIdentity();
  $("#room-identity").textContent = `Conectado como ${identity.globalName || identity.username}${state.guest ? " (convidado)" : ""}.`;
  const inviteUrl = `${location.origin}/invite/${state.room.code}`;
  $("#room-link-input").value = inviteUrl;
  $("#people-count").textContent = String(state.participants.length);
  $("#watch-count").textContent = String(state.participants.length);
  $("#room-header-count").textContent = `${state.participants.length} ${state.participants.length === 1 ? "pessoa" : "pessoas"}`;
  renderParticipants(state.participants);
  renderScreenShelf();
  updateRoomControls();
  $("#end-room").classList.toggle("hidden", !["owner", "moderator"].includes(state.currentRole));
  loadMessages();
  connectSocket();
}

async function loadMessages() {
  try {
    const data = await api(`/api/streams/rooms/${state.room.id}/messages`);
    renderMessages(data.messages);
  } catch (error) {
    toast(error.message);
  }
}

function renderMessages(messages) {
  const holder = $("#chat-messages");
  holder.innerHTML = messages.length ? messages.map((message) => `
    <article class="chat-message">
      <strong>${escapeHtml(message.user_tag)}${message.is_guest ? ' <small class="guest-badge">Convidado</small>' : ""}</strong>
      <p>${escapeHtml(message.message)}</p>
    </article>
  `).join("") : '<div class="chat-empty"><div class="chat-empty-icon"><svg viewBox="0 0 24 24"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-5.5A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11.5h.01M12 11.5h.01M16 11.5h.01"/></svg></div><strong>Nenhuma mensagem ainda</strong><span>Diga oi para quem chegar</span></div>';
  holder.scrollTop = holder.scrollHeight;
}

function appendMessage(message) {
  const holder = $("#chat-messages");
  if (!holder) return;
  holder.querySelector(".chat-empty")?.remove();
  const article = document.createElement("article");
  article.className = "chat-message";
  article.innerHTML = `<strong>${escapeHtml(message.user_tag)}${message.is_guest ? ' <small class="guest-badge">Convidado</small>' : ""}</strong><p>${escapeHtml(message.message)}</p>`;
  holder.append(article);
  holder.scrollTop = holder.scrollHeight;
}

function renderParticipants(participants) {
  $("#people-count").textContent = String(participants.length);
  $("#watch-count").textContent = String(participants.length);
  $("#room-header-count").textContent = `${participants.length} ${participants.length === 1 ? "pessoa" : "pessoas"}`;
  const holder = $("#participants-list");
  const me = participants.find((participant) => participant.user_id === currentIdentityId());
  state.currentRole = me?.role || "participant";
  holder.innerHTML = participants.map((participant) => `
    <div class="participant">
      <span class="participant-avatar">${escapeHtml((participant.user_tag || "N").slice(0, 2).toUpperCase())}</span>
      <div>
        <strong>${escapeHtml(participant.user_tag)} ${participant.role === "owner" ? '<span class="role-badge owner" title="Dono"><svg viewBox="0 0 24 24"><path d="m3 8 4 4 5-7 5 7 4-4-2 11H5Z"/></svg></span>' : participant.role === "moderator" ? '<span class="role-badge admin" title="Administrador"><svg viewBox="0 0 24 24"><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6Z"/><path d="m9 12 2 2 4-4"/></svg></span>' : ""}</strong>
        <small>${participant.is_guest ? "Convidado" : participant.role === "owner" ? "Dono" : participant.role === "moderator" ? "Administrador" : "Participante"}</small>
      </div>
      ${["owner", "moderator"].includes(state.currentRole) && participant.role !== "owner" && participant.role !== "moderator" && participant.user_id !== currentIdentityId() ? `<button class="kick-participant" data-kick="${escapeHtml(participant.user_id)}" title="Remover participante"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button>` : ""}
    </div>
  `).join("");
  holder.querySelectorAll("[data-kick]").forEach((button) => {
    button.addEventListener("click", () => kickParticipant(button.dataset.kick));
  });
}

function renderScreenShelf() {
  const toggle = $("#toggle-screen-shelf");
  const shelf = $("#screen-shelf");
  if (!toggle || !shelf) return;
  const broadcaster = state.broadcasterId
    ? state.participants.find((participant) => participant.user_id === state.broadcasterId)
    : null;
  const count = state.broadcasterId ? 1 : 0;
  $("#screen-shelf-count").textContent = String(count);
  toggle.setAttribute("aria-label", count ? `Ver telas compartilhadas (${count})` : "Ver telas compartilhadas");
  if (!count) {
    shelf.innerHTML = `<div class="screen-shelf-empty"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></svg><span>Nenhuma tela sendo transmitida</span></div>`;
    return;
  }
  const name = broadcaster?.user_tag || state.broadcasterTag
    || (state.broadcasterId === currentIdentityId() ? currentIdentity()?.globalName || currentIdentity()?.username : "Participante");
  shelf.innerHTML = `
    <button class="screen-shelf-tile" id="screen-shelf-tile" type="button" aria-label="Voltar para a transmissão de ${escapeHtml(name)}">
      <span class="screen-shelf-preview"><video id="screen-shelf-preview" muted autoplay playsinline></video><span class="screen-shelf-live"><i></i> AO VIVO</span></span>
      <span class="screen-shelf-copy"><strong>${escapeHtml(name)}</strong><small>Compartilhamento de tela</small></span>
      <svg class="screen-shelf-open" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>
    </button>`;
  const preview = $("#screen-shelf-preview");
  const mainVideo = $("#screen-video");
  if (preview && mainVideo?.srcObject) preview.srcObject = mainVideo.srcObject;
  $("#screen-shelf-tile")?.addEventListener("click", () => {
    mainVideo?.scrollIntoView({ behavior: "smooth", block: "center" });
    $("#toggle-screen-shelf")?.click();
  });
}

function updateRoomControls() {
  const mic = $("#toggle-mic");
  if (mic) {
    const micLabel = state.muted ? "Ativar microfone" : "Silenciar microfone";
    mic.classList.toggle("red", state.muted);
    mic.setAttribute("aria-label", micLabel);
    mic.setAttribute("title", micLabel);
    mic.setAttribute("aria-pressed", String(!state.muted));
  }
  const audio = $("#toggle-audio");
  if (audio) {
    const audioLabel = state.audioEnabled ? "Desativar áudio" : "Ativar áudio";
    audio.classList.toggle("muted", !state.audioEnabled);
    audio.setAttribute("aria-label", audioLabel);
    audio.setAttribute("title", audioLabel);
    audio.setAttribute("aria-pressed", String(state.audioEnabled));
  }
  const share = $("#share-screen");
  if (share) {
    const shareLabel = state.isSharing ? "Parar compartilhamento" : "Compartilhar tela";
    share.classList.toggle("sharing", state.isSharing);
    share.setAttribute("aria-label", shareLabel);
    share.setAttribute("title", shareLabel);
    share.setAttribute("aria-pressed", String(state.isSharing));
    share.querySelector("small").textContent = state.isSharing ? "Transmitindo" : "Tela";
  }
}

async function kickParticipant(userId) {
  try {
    await api(`/api/streams/rooms/${state.room.id}/kick`, {
      method: "POST",
      body: JSON.stringify({ userId }),
    });
    state.participants = state.participants.filter((participant) => participant.user_id !== userId);
    renderParticipants(state.participants);
    toast("Participante removido.");
  } catch (error) {
    toast(error.message);
  }
}

function connectSocket() {
  if ([WebSocket.OPEN, WebSocket.CONNECTING].includes(state.socket?.readyState)) {
    if (state.socket.readyState === WebSocket.OPEN) {
      state.socket.send(JSON.stringify({ type: "join", roomId: state.room.id }));
    }
    return;
  }
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${protocol}//${location.host}/ws/streams`);
  state.socket = socket;
  socket.addEventListener("open", () => {
    if (!state.room) return socket.close();
    socket.send(JSON.stringify({ type: "join", roomId: state.room.id }));
  });
  socket.addEventListener("message", async (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "presence") {
      state.socketJoined = true;
      state.reconnectAttempts = 0;
      window.clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
      state.broadcasterId = message.broadcasterId || null;
      state.broadcasterTag = message.broadcasterTag || "";
      state.participants = message.participants;
      renderParticipants(message.participants);
      renderScreenShelf();
      if (state.broadcasterId || state.isSharing) $("#waiting-stream").classList.add("hidden");
      else $("#waiting-stream").classList.remove("hidden");
      await syncPeers(message.participants);
      if (state.isSharing && !state.broadcastAnnounced && state.socket?.readyState === WebSocket.OPEN) {
        state.broadcastAnnounced = true;
        state.socket.send(JSON.stringify({ type: "broadcast-start" }));
      }
    }
    if (message.type === "kicked" && message.targetId === currentIdentityId()) {
      toast("Você foi removido desta sala.");
      leaveRoom();
    }
    if (message.type === "chat") appendMessage(message.message);
    if (message.type === "broadcast-start") {
      state.broadcasterId = message.broadcasterId;
      state.broadcasterTag = message.broadcasterTag || "";
      if (message.broadcasterId === currentIdentityId()) state.broadcastAnnounced = true;
      $("#waiting-stream").classList.add("hidden");
      renderScreenShelf();
    }
    if (message.type === "broadcast-stop") {
      if (!message.broadcasterId || message.broadcasterId === state.broadcasterId) {
        state.broadcasterId = null;
        state.broadcasterTag = "";
      }
      state.broadcastAnnounced = false;
      stopVideo();
      renderScreenShelf();
    }
    if (message.type === "room-ended") {
      toast("O proprietário encerrou a sala.");
      cleanupRoom();
      location.assign("/comunicacao");
    }
    if (message.type === "error") {
      toast(message.message);
      if (message.message.includes("Já existe alguém transmitindo")
        || message.message.includes("não pode transmitir")) stopScreen();
      if (message.message.includes("sistema de transmissões foi desativado")) {
        cleanupRoom();
        location.assign("/comunicacao");
      }
      if (message.message.includes("não pode entrar nesta sala")
        || message.message.includes("conexão com esta sala não está mais ativa")) {
        cleanupRoom();
        location.assign("/comunicacao");
      }
    }
    if (message.type === "offer") await acceptOffer(message.fromId, message.payload);
    if (message.type === "answer") {
      const peer = state.peers.get(message.fromId);
      if (peer && peer.signalingState === "have-local-offer") {
        await peer.setRemoteDescription(message.payload);
        const pending = state.pendingIce.get(message.fromId) || [];
        state.pendingIce.delete(message.fromId);
        for (const candidate of pending) await peer.addIceCandidate(candidate).catch(() => {});
      }
    }
    if (message.type === "ice") {
      const peer = state.peers.get(message.fromId);
      if (!peer) {
        const queued = state.pendingIce.get(message.fromId) || [];
        queued.push(message.payload);
        state.pendingIce.set(message.fromId, queued);
        return;
      }
      if (!peer.remoteDescription) {
        const queued = state.pendingIce.get(message.fromId) || [];
        queued.push(message.payload);
        state.pendingIce.set(message.fromId, queued);
      } else {
        await peer.addIceCandidate(message.payload).catch(() => {});
      }
    }
  });
  socket.addEventListener("close", () => {
    if (!state.room) return;
    if (state.socket !== socket) return;
    state.socket = null;
    state.socketJoined = false;
    state.peers.forEach((peer) => peer.close());
    state.peers.clear();
    state.pendingIce.clear();
    state.remoteAudioStreams.clear();
    document.querySelectorAll("[data-peer-audio]").forEach((audio) => audio.remove());
    state.broadcasterId = null;
    state.broadcasterTag = "";
    stopVideo();
    renderScreenShelf();
    state.broadcastAnnounced = false;
    state.participants = state.participants.filter((participant) => participant.user_id !== currentIdentityId());
    renderParticipants(state.participants);
    scheduleReconnect();
  });
}

function scheduleReconnect() {
  if (!state.room || state.reconnectTimer) return;
  if (state.reconnectAttempts >= 5) {
    toast("Conexão perdida. Atualize a página para tentar novamente.");
    cleanupRoom();
    location.assign("/comunicacao");
    return;
  }
  const delay = Math.min(1000 * (2 ** state.reconnectAttempts), 15000);
  state.reconnectAttempts += 1;
  state.reconnectTimer = window.setTimeout(async () => {
    state.reconnectTimer = null;
    if (!state.room) return;
    try {
      const endpoint = state.adminRoom
        ? `/api/streams/rooms/${state.room.id}/admin-join`
        : `/api/streams/rooms/${state.room.id}/join`;
      const joined = await api(endpoint, {
        method: "POST",
        body: JSON.stringify(state.room.is_private ? { code: state.room.code } : {}),
      });
      if (!state.room) return;
      state.participants = joined.participants;
      renderParticipants(joined.participants);
      connectSocket();
    } catch (error) {
      toast(`Reconexão falhou: ${error.message}`);
      scheduleReconnect();
    }
  }, delay);
}

async function getIceServers() {
  try {
    return (await api("/api/streams/ice")).iceServers;
  } catch {
    return [{
      urls: [
        "stun:stun.l.google.com:19302",
        "stun:stun1.l.google.com:19302",
        "stun:stun2.l.google.com:19302",
        "stun:stun3.l.google.com:19302",
        "stun:stun4.l.google.com:19302",
      ],
    }];
  }
}

async function createPeer(targetId) {
  const existing = state.peers.get(targetId);
  if (existing) return existing;
  const peer = new RTCPeerConnection({ iceServers: await getIceServers() });
  peer.polite = String(currentIdentityId()) > String(targetId);
  peer.makingOffer = false;
  peer.iceRestartAttempts = 0;
  peer.iceRestartTimer = null;
  state.peers.set(targetId, peer);
  [state.screenStream, state.micStream].forEach((stream) => {
    stream?.getTracks().forEach((track) => peer.addTrack(track, stream));
  });
  peer.onicecandidate = ({ candidate }) => {
    if (candidate && state.socket?.readyState === WebSocket.OPEN) {
      state.socket?.send(JSON.stringify({ type: "ice", targetId, payload: candidate }));
    }
  };
  peer.onnegotiationneeded = async () => {
    try {
      peer.makingOffer = true;
      await peer.setLocalDescription();
      if (state.socket?.readyState === WebSocket.OPEN && state.socketJoined) {
        state.socket.send(JSON.stringify({ type: "offer", targetId, payload: peer.localDescription }));
      }
    } catch (error) {
      toast(`Falha ao negociar áudio/vídeo: ${error.message}`);
    } finally {
      peer.makingOffer = false;
    }
  };
  peer.ontrack = ({ track, streams }) => {
    if (track.kind === "video") {
      const video = $("#screen-video");
      if (video) {
        video.srcObject = streams[0] || new MediaStream([track]);
        video.muted = true;
        $("#waiting-stream").classList.add("hidden");
        video.play().catch(() => {});
        renderScreenShelf();
      }
      return;
    }
    let audio = document.querySelector(`[data-peer-audio="${CSS.escape(targetId)}"]`);
    if (!audio) {
      audio = document.createElement("audio");
      audio.autoplay = true;
      audio.hidden = true;
      audio.muted = !state.audioEnabled;
      audio.dataset.peerAudio = targetId;
      document.body.append(audio);
    }
    let remoteStream = state.remoteAudioStreams.get(targetId);
    if (!remoteStream) {
      remoteStream = new MediaStream();
      state.remoteAudioStreams.set(targetId, remoteStream);
    }
    if (!remoteStream.getTracks().some((existing) => existing.id === track.id)) remoteStream.addTrack(track);
    audio.srcObject = remoteStream;
  };
  peer.onconnectionstatechange = () => {
    if (peer.connectionState === "closed") {
      window.clearTimeout(peer.iceRestartTimer);
      peer.close();
      state.peers.delete(targetId);
      state.remoteAudioStreams.delete(targetId);
      document.querySelector(`[data-peer-audio="${CSS.escape(targetId)}"]`)?.remove();
    }
  };
  peer.oniceconnectionstatechange = () => {
    if (["connected", "completed"].includes(peer.iceConnectionState)) {
      window.clearTimeout(peer.iceRestartTimer);
      return;
    }
    if (peer.iceConnectionState !== "failed" || peer.iceRestartAttempts >= 2) return;
    peer.iceRestartAttempts += 1;
    try {
      peer.restartIce();
      peer.iceRestartTimer = window.setTimeout(() => {
        if (!["connected", "completed"].includes(peer.iceConnectionState)
          && state.broadcasterId === targetId) {
          toast("Não foi possível conectar à transmissão. Tente outra rede; algumas redes bloqueiam conexões sem relay.");
        }
      }, 8000);
    } catch (error) {
      toast(`Falha ao recuperar a conexão de mídia: ${error.message}`);
    }
  };
  return peer;
}

async function acceptOffer(fromId, payload) {
  const peer = await createPeer(fromId);
  const collision = payload.type === "offer"
    && (peer.makingOffer || peer.signalingState !== "stable");
  if (collision && !peer.polite) return;
  if (collision) await peer.setLocalDescription({ type: "rollback" });
  await peer.setRemoteDescription(payload);
  const pending = state.pendingIce.get(fromId) || [];
  state.pendingIce.delete(fromId);
  for (const candidate of pending) await peer.addIceCandidate(candidate).catch(() => {});
  if (payload.type === "offer") {
    await peer.setLocalDescription();
    state.socket.send(JSON.stringify({ type: "answer", targetId: fromId, payload: peer.localDescription }));
  }
}

async function syncPeers(participants) {
  if (state.socket?.readyState !== WebSocket.OPEN) return;
  const activeIds = new Set(participants.map((participant) => participant.user_id));
  for (const [participantId, peer] of state.peers) {
    if (!activeIds.has(participantId)) {
      peer.close();
      state.peers.delete(participantId);
      state.pendingIce.delete(participantId);
      document.querySelector(`[data-peer-audio="${CSS.escape(participantId)}"]`)?.remove();
    }
    for (const participantId of state.pendingIce.keys()) {
      if (!activeIds.has(participantId)) state.pendingIce.delete(participantId);
    }
  }
  for (const participant of participants) {
    if (participant.user_id === currentIdentityId()) continue;
    const existing = state.peers.get(participant.user_id);
    if (existing) {
      if (String(currentIdentityId()) < String(participant.user_id)
        && existing.localDescription?.type === "offer" && !existing.remoteDescription) {
        state.socket.send(JSON.stringify({
          type: "offer", targetId: participant.user_id, payload: existing.localDescription,
        }));
      }
      continue;
    }
    const localBroadcaster = state.screenStream && currentIdentityId() === state.broadcasterId;
    if (localBroadcaster || String(currentIdentityId()) < String(participant.user_id)) {
      await createPeer(participant.user_id);
    }
  }
}

async function shareScreen() {
  if (state.screenStream) {
    stopScreen();
    return;
  }
  try {
    if (state.socket?.readyState !== WebSocket.OPEN || !state.socketJoined) {
      throw new Error("Conexão em tempo real indisponível. Tente novamente.");
    }
    const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    if (state.socket?.readyState !== WebSocket.OPEN) {
      screenStream.getTracks().forEach((track) => track.stop());
      throw new Error("A conexão foi perdida durante a seleção da tela.");
    }
    state.screenStream = screenStream;
    const video = $("#screen-video");
    video.srcObject = state.screenStream;
    video.muted = true;
    state.isSharing = true;
    state.broadcasterId = currentIdentityId();
    state.broadcasterTag = currentIdentity().globalName || currentIdentity().username;
    updateRoomControls();
    $("#waiting-stream").classList.add("hidden");
    renderScreenShelf();
    state.broadcastAnnounced = true;
    state.socket.send(JSON.stringify({ type: "broadcast-start" }));
    for (const peer of state.peers.values()) {
      for (const track of state.screenStream.getTracks()) peer.addTrack(track, state.screenStream);
    }
    state.screenStream.getVideoTracks()[0]?.addEventListener("ended", stopScreen);
  } catch (error) {
    if (state.screenStream) stopScreen();
    toast(error.name === "NotAllowedError" ? "Compartilhamento cancelado." : error.message);
  }
}

async function toggleMic() {
  if (state.micStream) {
    const track = state.micStream.getAudioTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      state.muted = !track.enabled;
      updateRoomControls();
    }
    return;
  }
  try {
    state.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.muted = false;
    updateRoomControls();
    state.peers.forEach((peer) => {
      state.micStream.getTracks().forEach((track) => peer.addTrack(track, state.micStream));
    });
  } catch (error) {
    toast(error.message);
  }
}

function stopScreen() {
  state.screenStream?.getTracks().forEach((track) => track.stop());
  state.screenStream = null;
  state.isSharing = false;
  updateRoomControls();
  state.broadcastAnnounced = false;
  $("#screen-video").srcObject = null;
  state.broadcasterId = null;
  state.broadcasterTag = "";
  $("#waiting-stream").classList.remove("hidden");
  renderScreenShelf();
  if (state.socket?.readyState === WebSocket.OPEN && state.socketJoined) {
    state.socket.send(JSON.stringify({ type: "broadcast-stop" }));
  }
}

function stopVideo() {
  $("#screen-video").srcObject = null;
  $("#waiting-stream").classList.remove("hidden");
  renderScreenShelf();
}

function cleanupRoom() {
  state.room = null;
  state.socketJoined = false;
  window.clearTimeout(state.reconnectTimer);
  state.reconnectTimer = null;
  state.reconnectAttempts = 0;
  state.socket?.close();
  state.socket = null;
  state.peers.forEach((peer) => peer.close());
  state.peers.clear();
  state.pendingIce.clear();
  state.remoteAudioStreams.clear();
  state.screenStream?.getTracks().forEach((track) => track.stop());
  state.micStream?.getTracks().forEach((track) => track.stop());
  state.screenStream = null;
  state.micStream = null;
  state.isSharing = false;
  state.muted = true;
  state.audioEnabled = true;
  state.broadcastAnnounced = false;
  updateRoomControls();
  document.querySelectorAll("[data-peer-audio]").forEach((audio) => audio.remove());
  stopVideo();
}

async function leaveRoom() {
  if (!state.room) return;
  let leaveError = null;
  try {
    await api(`/api/streams/rooms/${state.room.id}/leave`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  } catch (error) {
    leaveError = error;
    toast(`Não foi possível registrar sua saída: ${error.message}`);
  }
  if (leaveError) return;
  if (state.socket?.readyState === WebSocket.OPEN && state.socketJoined) {
    state.socket.send(JSON.stringify({ type: "broadcast-stop" }));
  }
  cleanupRoom();
  location.assign("/comunicacao");
}

function setupEvents() {
  document.querySelectorAll(".action-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".action-tab").forEach((item) => item.classList.remove("active"));
      tab.classList.add("active");
      const create = tab.dataset.mode === "create";
      $("#create-room-form").classList.toggle("hidden", !create);
      $("#join-room-form").classList.toggle("hidden", create);
    });
  });
  document.querySelectorAll(".privacy-card").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".privacy-card").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      state.privateRoom = button.dataset.private === "true";
    });
  });
  $("#create-room-form").addEventListener("submit", createRoom);
  $("#join-room-form").addEventListener("submit", joinByCode);
  $("#guest-identity-form").addEventListener("submit", submitGuestIdentity);
  $("#identity-cancel").addEventListener("click", () => finishIdentity(false));
  $("#identity-dialog").addEventListener("cancel", (event) => {
    event.preventDefault();
    finishIdentity(false);
  });
  $("#use-discord-identity").addEventListener("click", () => finishIdentity(true));
  $("#identity-discord-login").addEventListener("click", () => {
    finishIdentity(false);
    location.assign(discordLoginUrl(identityLoginReturnTo));
  });
  $("#toggle-public-rooms").addEventListener("click", () => {
    $("#rooms-grid").classList.toggle("hidden");
  });
  $("#toggle-screen-shelf").addEventListener("click", (event) => {
    const expanded = event.currentTarget.getAttribute("aria-expanded") === "true";
    event.currentTarget.setAttribute("aria-expanded", String(!expanded));
    $("#screen-shelf").classList.toggle("hidden", expanded);
  });
  $("#share-screen").addEventListener("click", shareScreen);
  $(".room-home").addEventListener("click", () => location.assign("/comunicacao"));
  $("#copy-room-link-header").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("#room-link-input").value);
      toast("Link copiado.");
    } catch {
      $("#room-link-input").select();
      document.execCommand("copy");
    }
  });
  $("#close-notice").addEventListener("click", () => $(".room-notice").remove());
  $("#toggle-mic").addEventListener("click", toggleMic);
  $("#leave-room").addEventListener("click", leaveRoom);
  $("#toggle-audio").addEventListener("click", () => {
    state.audioEnabled = !state.audioEnabled;
    document.querySelectorAll("[data-peer-audio]").forEach((audio) => {
      audio.muted = !state.audioEnabled;
    });
    updateRoomControls();
  });
  $("#end-room").addEventListener("click", async () => {
    if (!window.confirm("Encerrar esta sala para todos os participantes?")) return;
    $("#end-room").disabled = true;
    try {
      await api(`/api/streams/rooms/${state.room.id}/end`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      cleanupRoom();
      location.assign("/comunicacao");
    } catch (error) {
      toast(error.message);
      $("#end-room").disabled = false;
    }
  });
  $("#chat-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = event.currentTarget.elements.message;
    if (!input.value.trim()) return;
    const text = input.value.trim();
    try {
      if (state.socket?.readyState === WebSocket.OPEN && state.socketJoined) {
        state.socket.send(JSON.stringify({ type: "chat", text }));
      } else {
        const result = await api(`/api/streams/rooms/${state.room.id}/messages`, {
          method: "POST",
          body: JSON.stringify({ message: text }),
        });
        appendMessage(result.message);
      }
      input.value = "";
    } catch (error) {
      toast(error.message);
    }
  });
}

async function init() {
  setupEvents();
  await loadUser();
  await loadRooms();
  window.setInterval(() => {
    if (!state.room) loadRooms();
  }, 15_000);
  const params = new URLSearchParams(location.search);
  const roomQuery = params.get("room");
  if (roomQuery) {
    if (!state.user) {
      location.assign(discordLoginUrl());
      return;
    }
    if (!await promptIdentity()) return;
    try {
      const joined = await api(`/api/streams/rooms/${encodeURIComponent(roomQuery)}/admin-join`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      state.room = joined.room;
      state.participants = joined.participants;
      state.adminRoom = true;
      showRoom();
      return;
    } catch (error) {
      toast(error.message);
    }
  }
  const joinQuery = params.get("join");
  if (joinQuery) {
    const rawCode = params.get("code") || "";
    const inviteMatch = rawCode.match(/\/invite\/([A-Za-z0-9]+)/);
    const code = (inviteMatch?.[1] || rawCode).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (await joinRoom(joinQuery, code)) history.replaceState(null, "", "/comunicacao");
    return;
  }
  const inviteMatch = location.pathname.match(/^\/invite\/([A-Za-z0-9]+)$/);
  if (inviteMatch) await joinInviteCode(inviteMatch[1]);
}

init();
