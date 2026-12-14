const crypto = require("node:crypto");

function streamSettings(db, guildId) {
  const row = db.prepare("SELECT * FROM stream_settings WHERE guild_id = ?").get(guildId);
  return row || { guild_id: guildId, enabled: 1, max_participants: 25, allow_private: 1 };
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

function roomParticipants(db, roomId) {
  return db.prepare(`
    SELECT user_id, user_tag, role, can_publish, joined_at
    FROM stream_members
    WHERE room_id = ? AND left_at IS NULL
    ORDER BY role = 'owner' DESC, role = 'moderator' DESC, joined_at ASC
  `).all(roomId);
}

module.exports = { streamSettings, makeCode, recordStreamEvent, roomList, roomParticipants };
