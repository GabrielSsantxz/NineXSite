const crypto = require("node:crypto");

function streamSettings(db, guildId) {
  const row = db.prepare("SELECT * FROM stream_settings WHERE guild_id = ?").get(guildId);
  return row || { guild_id: guildId, enabled: 1, max_participants: 12, allow_private: 1 };
}

function makeCode(length = 8) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(length);
  let code = "";
  for (let index = 0; index < length; index += 1) {
    code += alphabet[bytes[index] % alphabet.length];
  }
  return code;
}

function normalizeGuestName(value) {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ").slice(0, 32);
  if (name.length < 2 || /[<>]/.test(name)) return null;
  return name;
}

function canJoinStreamRoom(room, userId, code) {
  return !room.is_private
    || room.owner_id === userId
    || String(code || "").trim().toUpperCase() === room.code;
}

function recordStreamEvent(db, { guildId, roomId = null, actorId, actorTag, targetId = null, action, details = null }) {
  db.prepare(`
    INSERT INTO stream_events (guild_id, room_id, actor_id, actor_tag, target_id, action, details)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, roomId, actorId, actorTag, targetId, action, details);
}

function roomList(db, guildId) {
  return db.prepare(`
    SELECT r.*, (
      SELECT COUNT(*) FROM stream_members m
      WHERE m.room_id = r.id AND m.left_at IS NULL
    ) AS participant_count
    FROM stream_rooms r
    WHERE r.guild_id = ?
    ORDER BY r.status = 'active' DESC, r.created_at DESC
  `).all(guildId);
}

function publicRoomList(db, guildId) {
  return db.prepare(`
    SELECT r.id, r.name, r.max_participants,
        CASE WHEN r.broadcaster_id IS NULL THEN 0 ELSE 1 END AS is_live, (
        SELECT COUNT(*) FROM stream_members m
        WHERE m.room_id = r.id AND m.left_at IS NULL
      ) AS participant_count
    FROM stream_rooms r
    WHERE r.guild_id = ? AND r.status = 'active' AND r.is_private = 0
    ORDER BY r.created_at DESC
  `).all(guildId);
}

function roomParticipants(db, roomId) {
  return db.prepare(`
    SELECT user_id, user_tag, is_guest, role, can_publish, joined_at
    FROM stream_members
    WHERE room_id = ? AND left_at IS NULL
    ORDER BY role = 'owner' DESC, role = 'moderator' DESC, joined_at ASC
  `).all(roomId);
}

function claimDueStreamSchedules(db, guildId, now = new Date().toISOString(), limit = 10) {
  const claim = db.transaction(() => {
    const due = db.prepare(`
      SELECT id, name, starts_at, created_by, created_tag
      FROM stream_schedules
      WHERE guild_id = ? AND status = 'pending' AND starts_at <= ?
      ORDER BY starts_at, id LIMIT ?
    `).all(guildId, now, limit);
    const activate = db.prepare(`
      UPDATE stream_schedules SET status = 'live', room_id = ?
      WHERE id = ? AND guild_id = ? AND status = 'pending'
    `);
    const created = [];
    for (const schedule of due) {
      let code;
      do {
        const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        const bytes = crypto.randomBytes(8);
        code = [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
      } while (db.prepare("SELECT 1 FROM stream_rooms WHERE code = ?").get(code));
      const roomId = crypto.randomUUID();
      if (activate.run(roomId, schedule.id, guildId).changes !== 1) continue;
      db.prepare(`
        INSERT INTO stream_rooms
          (id, guild_id, name, code, is_private, max_participants, owner_id, owner_tag, status)
        VALUES (?, ?, ?, ?, 0, 12, ?, ?, 'active')
      `).run(roomId, guildId, schedule.name, code, schedule.created_by, schedule.created_tag);
      db.prepare(`
        INSERT INTO stream_events (guild_id, room_id, actor_id, actor_tag, action, details)
        VALUES (?, ?, 'SYSTEM', 'NineX Scheduler', 'room_scheduled_live', ?)
      `).run(guildId, roomId, `Agenda #${schedule.id} · ${schedule.name}`);
      created.push({ ...schedule, roomId, code });
    }
    return created;
  });
  return claim();
}

module.exports = {
  streamSettings,
  makeCode,
  normalizeGuestName,
  canJoinStreamRoom,
  recordStreamEvent,
  roomList,
  publicRoomList,
  roomParticipants,
  claimDueStreamSchedules,
};
