const db = require("./database");

function recordActivity({ guildId, actorId, actorTag, targetId, targetTag, action, reason }) {
  db.prepare(`
    INSERT INTO activity_events (guild_id, actor_id, actor_tag, target_id, target_tag, action, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, actorId, actorTag, targetId, targetTag, action, reason);
}

module.exports = { recordActivity };
