const state = {
  user: null,
  csrf: null,
  room: null,
  participants: [],
  socket: null,
  peers: new Map(),
  screenStream: null,
  micStream: null,
  privateRoom: false,
};

const $ = (selector) => document.querySelector(selector);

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
  state.csrf = me.csrf;
  $("#header-login")?.remove();
  $("#header-user").innerHTML = `<button class="user-button" id="public-user">${escapeHtml(me.user.globalName || me.user.username)}</button>`;
  $("#discord-login").innerHTML = "Criar ou entrar em uma sala";
}

async function loadUser() {
  try {
    setAuthenticated(await api("/api/me"));
  } catch (error) {
    const login = () => { location.href = "/auth/discord"; };
    $("#discord-login").addEventListener("click", login);
    $("#header-login").addEventListener("click", login);
  }
}

async function loadRooms() {
  if (!state.user) {
    location.href = "/auth/discord";
    return;
  }
  try {
    const data = await api("/api/streams/rooms");
    $("#online-count").textContent = `${data.rooms.reduce((sum, room) => sum + room.participant_count, 0)} pessoas online`;
    const holder = $("#rooms-grid");
    holder.innerHTML = data.rooms.map((room) => `
      <article class="room-card">
        <div>
          <strong>${escapeHtml(room.name)}</strong>
          <span>${room.is_private ? "Sala privada" : "Sala pública"} · ${room.participant_count}/${room.max_participants}</span>
        </div>
        ${room.is_private ? "" : `<button type="button" data-room-id="${room.id}">Entrar</button>`}
      </article>
    `).join("") || '<p class="room-card"><strong>Nenhuma sala ativa</strong></p>';
    holder.querySelectorAll("[data-room-id]").forEach((button) => {
      button.addEventListener("click", () => joinRoom(button.dataset.roomId));
    });
  } catch (error) {
    toast(error.message);
  }
}

async function createRoom(event) {
  event.preventDefault();
  if (!state.user) {
    location.href = "/auth/discord";
    return;
  }
  const form = new FormData(event.currentTarget);
  try {
    const created = await api("/api/streams/rooms", {
      method: "POST",
      body: JSON.stringify({
        name: form.get("name"),
        maxParticipants: Number(form.get("limit")),
        private: state.privateRoom,
      }),
    });
    await joinRoom(created.room.id);
    if (created.inviteUrl) {
      try {
        await navigator.clipboard.writeText(created.inviteUrl);
      } catch {}
      toast(`Sala criada. Link: ${created.inviteUrl}`);
    }
  } catch (error) {
    toast(error.message);
  }
}

async function joinRoom(roomId, code = "") {
  try {
    const joined = await api(`/api/streams/rooms/${roomId}/join`, {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    state.room = joined.room;
    state.participants = joined.participants;
    showRoom();
  } catch (error) {
    toast(error.message);
  }
}

async function joinByCode(event) {
  event.preventDefault();
  if (!state.user) {
    location.href = "/auth/discord";
    return;
  }
  const value = new FormData(event.currentTarget).get("code").trim();
  const match = value.match(/\/invite\/([A-Za-z0-9]+)$/);
  const code = (match?.[1] || value).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  try {
    const joined = await api(`/api/streams/invites/${encodeURIComponent(code)}/join`, {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    state.room = joined.room;
    state.participants = joined.participants;
    showRoom();
  } catch (error) {
    toast(error.message);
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
  const inviteUrl = `${location.origin}/invite/${state.room.code}`;
  $("#room-link-input").value = inviteUrl;
  $("#people-count").textContent = String(state.participants.length);
  renderParticipants(state.participants);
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
  holder.innerHTML = messages.map((message) => `
    <article class="chat-message">
      <strong>${escapeHtml(message.user_tag)}</strong>
      <p>${escapeHtml(message.message)}</p>
    </article>
  `).join("");
  holder.scrollTop = holder.scrollHeight;
}

function renderParticipants(participants) {
  $("#people-count").textContent = String(participants.length);
  const holder = $("#participants-list");
  const me = participants.find((participant) => participant.user_id === state.user?.id);
  state.currentRole = me?.role || "participant";
  holder.innerHTML = participants.map((participant) => `
    <div class="participant">
      <span class="participant-avatar">${escapeHtml((participant.user_tag || "N").slice(0, 2).toUpperCase())}</span>
      <div>
        <strong>${escapeHtml(participant.user_tag)} ${participant.role === "owner" ? '<span class="role-badge owner" title="Dono"><svg viewBox="0 0 24 24"><path d="m3 8 4 4 5-7 5 7 4-4-2 11H5Z"/></svg></span>' : participant.role === "moderator" ? '<span class="role-badge admin" title="Administrador"><svg viewBox="0 0 24 24"><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6Z"/><path d="m9 12 2 2 4-4"/></svg></span>' : ""}</strong>
        <small>${participant.role === "owner" ? "Dono" : participant.role === "moderator" ? "Administrador" : "Participante"}</small>
      </div>
      ${["owner", "moderator"].includes(state.currentRole) && participant.role !== "owner" && participant.role !== "moderator" && participant.user_id !== state.user?.id ? `<button class="kick-participant" data-kick="${escapeHtml(participant.user_id)}" title="Remover participante">×</button>` : ""}
    </div>
  `).join("");
  holder.querySelectorAll("[data-kick]").forEach((button) => {
    button.addEventListener("click", () => kickParticipant(button.dataset.kick));
  });
}

async function kickParticipant(userId) {
  try {
    await api(`/api/streams/rooms/${state.room.id}/kick`, {
      method: "POST",
      body: JSON.stringify({ userId }),
    });
    toast("Participante removido.");
  } catch (error) {
    toast(error.message);
  }
}

function connectSocket() {
  if (state.socket?.readyState === WebSocket.OPEN) {
    state.socket.send(JSON.stringify({ type: "join", roomId: state.room.id }));
    return;
  }
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  state.socket = new WebSocket(`${protocol}//${location.host}/ws/streams`);
  state.socket.addEventListener("open", () => {
    state.socket.send(JSON.stringify({ type: "join", roomId: state.room.id }));
  });
  state.socket.addEventListener("message", async (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "presence") renderParticipants(message.participants);
    if (message.type === "kicked" && message.targetId === state.user?.id) {
      toast("Você foi removido desta sala.");
      leaveRoom();
    }
    if (message.type === "chat") {
      const holder = $("#chat-messages");
      holder.insertAdjacentHTML("beforeend", `<article class="chat-message"><strong>${escapeHtml(message.message.user_tag)}</strong><p>${escapeHtml(message.message.message)}</p></article>`);
      holder.scrollTop = holder.scrollHeight;
    }
    if (message.type === "broadcast-start") $("#waiting-stream").classList.add("hidden");
    if (message.type === "broadcast-stop") stopVideo();
    if (message.type === "offer") await acceptOffer(message.fromId, message.payload);
    if (message.type === "answer") await state.peers.get(message.fromId)?.setRemoteDescription(message.payload);
    if (message.type === "ice") await state.peers.get(message.fromId)?.addIceCandidate(message.payload).catch(() => {});
  });
}

async function getIceServers() {
  try {
    return (await api("/api/streams/ice")).iceServers;
  } catch {
    return [{ urls: "stun:stun.l.google.com:19302" }];
  }
}

async function createPeer(targetId) {
  const peer = new RTCPeerConnection({ iceServers: await getIceServers() });
  state.peers.set(targetId, peer);
  [state.screenStream, state.micStream].forEach((stream) => {
    stream?.getTracks().forEach((track) => peer.addTrack(track, stream));
  });
  peer.onicecandidate = ({ candidate }) => {
    if (candidate) {
      state.socket?.send(JSON.stringify({ type: "ice", targetId, payload: candidate }));
    }
  };
  peer.ontrack = ({ streams }) => {
    const video = $("#screen-video");
    if (video && streams[0]) {
      video.srcObject = streams[0];
      $("#waiting-stream").classList.add("hidden");
    }
  };
  return peer;
}

async function acceptOffer(fromId, payload) {
  const peer = await createPeer(fromId);
  await peer.setRemoteDescription(payload);
  const answer = await peer.createAnswer();
  await peer.setLocalDescription(answer);
  state.socket.send(JSON.stringify({ type: "answer", targetId: fromId, payload: answer }));
}

async function shareScreen() {
  try {
    state.screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    const video = $("#screen-video");
    video.srcObject = state.screenStream;
    $("#waiting-stream").classList.add("hidden");
    state.socket?.send(JSON.stringify({ type: "broadcast-start" }));
    state.participants.forEach(async (participant) => {
      if (participant.user_id === state.user.id) return;
      const peer = await createPeer(participant.user_id);
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      state.socket.send(JSON.stringify({ type: "offer", targetId: participant.user_id, payload: offer }));
    });
    state.screenStream.getVideoTracks()[0]?.addEventListener("ended", stopScreen);
  } catch (error) {
    toast(error.name === "NotAllowedError" ? "Compartilhamento cancelado." : error.message);
  }
}

async function toggleMic() {
  if (state.micStream) {
    const track = state.micStream.getAudioTracks()[0];
    if (track) track.enabled = !track.enabled;
    return;
  }
  try {
    state.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    toast(error.message);
  }
}

function stopScreen() {
  state.screenStream?.getTracks().forEach((track) => track.stop());
  state.screenStream = null;
  $("#screen-video").srcObject = null;
  $("#waiting-stream").classList.remove("hidden");
  state.socket?.send(JSON.stringify({ type: "broadcast-stop" }));
}

function stopVideo() {
  $("#screen-video").srcObject = null;
  $("#waiting-stream").classList.remove("hidden");
}

async function leaveRoom() {
  if (!state.room) return;
  try {
    await api(`/api/streams/rooms/${state.room.id}/leave`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  } catch {}
  state.socket?.send(JSON.stringify({ type: "broadcast-stop" }));
  state.socket?.close();
  state.peers.forEach((peer) => peer.close());
  state.peers = new Map();
  stopScreen();
  state.micStream?.getTracks().forEach((track) => track.stop());
  state.room = null;
  location.reload();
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
  $("#toggle-public-rooms").addEventListener("click", () => {
    $("#rooms-grid").classList.toggle("hidden");
  });
  $("#share-screen").addEventListener("click", shareScreen);
  $("#share-screen-main").addEventListener("click", shareScreen);
  $("#header-mic").addEventListener("click", toggleMic);
  $("#copy-room-link").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("#room-link-input").value);
      toast("Link copiado.");
    } catch {
      $("#room-link-input").select();
      document.execCommand("copy");
    }
  });
  $("#invite-room").addEventListener("click", async () => {
    await $("#copy-room-link").click();
  });
  $("#close-notice").addEventListener("click", () => $(".room-notice").remove());
  $("#toggle-mic").addEventListener("click", toggleMic);
  $("#toggle-audio").addEventListener("click", () => {
    const video = $("#screen-video");
    video.muted = !video.muted;
  });
  $("#leave-room").addEventListener("click", leaveRoom);
  $("#end-room").addEventListener("click", async () => {
    if (["owner", "moderator"].includes(state.currentRole)) {
      try {
        await api(`/api/streams/rooms/${state.room.id}/end`, {
          method: "POST",
          body: JSON.stringify({}),
        });
        location.reload();
      } catch (error) {
        toast(error.message);
      }
      return;
    }
    await leaveRoom();
  });
  $("#chat-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = event.currentTarget.elements.message;
    if (!input.value.trim()) return;
    try {
      await api(`/api/streams/rooms/${state.room.id}/messages`, {
        method: "POST",
        body: JSON.stringify({ message: input.value }),
      });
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
  const roomQuery = new URLSearchParams(location.search).get("room");
  if (roomQuery && state.user) {
    try {
      const joined = await api(`/api/streams/rooms/${encodeURIComponent(roomQuery)}/admin-join`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      state.room = joined.room;
      state.participants = joined.participants;
      showRoom();
      return;
    } catch (error) {
      toast(error.message);
    }
  }
  const inviteMatch = location.pathname.match(/^\/invite\/([A-Za-z0-9]+)$/);
  if (inviteMatch && state.user) {
    try {
      const joined = await api(`/api/streams/invites/${inviteMatch[1]}/join`, {
        method: "POST",
        body: JSON.stringify({ code: inviteMatch[1] }),
      });
      state.room = joined.room;
      state.participants = joined.participants;
      showRoom();
    } catch (error) {
      toast(error.message);
    }
  }
}

init();
