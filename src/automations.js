const { PermissionFlagsBits } = require("discord.js");

const HONEYPOT_DEFAULT_CHANNEL_ID = "1524599771149504562";
const HONEYPOT_DEFAULT_MESSAGE = `# NAO MANDE MENSAGEM AQUI!!!

> -# Galera, pra quem está com dúvidas sobre o canal, ele serve como **forma de proteção para spam, grabbers e outras coisas:** qualquer mensagem aqui resulta em **timeout de 3 dias** e as mensagens recentes do autor são apagadas.`;
const PREVIOUS_HONEYPOT_DEFAULT_MESSAGE = `# NAO MANDE MENSAGEM AQUI!!!

> -# Galera, pra quem está com dúvidas sobre o canal, ele serve como **forma de proteção para spam, grabbers e outras coisas:** assim sendo, **qualquer mensagem enviada aqui será apagada e o usuário banido do servidor**.`;

const AUTO_ROLE_BLOCKED_PERMISSIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.MentionEveryone,
];

function isSafeAutoRole(role) {
  return Boolean(role
    && role.id !== role.guild.id
    && !role.managed
    && role.editable
    && !AUTO_ROLE_BLOCKED_PERMISSIONS.some((permission) => role.permissions.has(permission)));
}

function formatMemberMessage(template, member, mentionUser = true) {
  const username = member.user.globalName || member.user.username;
  return String(template)
    .replaceAll("{user}", mentionUser ? `<@${member.id}>` : username)
    .replaceAll("{username}", member.user.username)
    .replaceAll("{server}", member.guild.name);
}

function detectMessageBurst(messageTimes, key, now, windowSeconds, maxMessages) {
  const windowStart = now - windowSeconds * 1000;
  const recent = (messageTimes.get(key) || []).filter((timestamp) => timestamp > windowStart);
  recent.push(now);
  if (recent.length >= maxMessages) {
    messageTimes.delete(key);
    return true;
  }
  messageTimes.set(key, recent);
  return false;
}

function detectRepeatedMessage(messageHistory, key, content, now, windowSeconds, maxRepeats) {
  const normalized = String(content || "").trim().replace(/\s+/g, " ").toLowerCase();
  if (!normalized) return false;
  const windowStart = now - windowSeconds * 1000;
  const recent = (messageHistory.get(key) || [])
    .filter((entry) => entry.timestamp > windowStart && entry.content === normalized);
  recent.push({ content: normalized, timestamp: now });
  if (recent.length >= maxRepeats) {
    messageHistory.set(key, []);
    return true;
  }
  messageHistory.set(key, recent.slice(-maxRepeats));
  return false;
}

function detectMentionFlood(message, maxMentions) {
  const mentionCount = message.mentions.users.size
    + message.mentions.roles.size
    + (message.mentions.everyone ? 1 : 0);
  return mentionCount >= maxMentions;
}

function detectRaid(joinTimes, guildId, now, windowSeconds, threshold) {
  const cutoff = now - windowSeconds * 1000;
  const recent = (joinTimes.get(guildId) || []).filter((timestamp) => timestamp > cutoff);
  recent.push(now);
  joinTimes.set(guildId, recent);
  return recent.length >= threshold;
}

function isAutomodExempt(member, exemptRoleIds) {
  return member.permissions.has(PermissionFlagsBits.Administrator)
    || member.roles.cache.some((role) => exemptRoleIds.has(role.id));
}

async function deleteHoneypotHistory(channel, preservedMessageId, authorId, now = Date.now()) {
  const cutoff = now - 7 * 24 * 60 * 60 * 1000;
  let before;
  while (true) {
    const messages = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!messages.size) return;

    const oldest = [...messages.values()].reduce((current, message) =>
      message.createdTimestamp < current.createdTimestamp ? message : current);
    const toDelete = messages.filter((message) =>
      message.id !== preservedMessageId
      && message.author.id === authorId
      && message.createdTimestamp >= cutoff);
    if (toDelete.size) await channel.bulkDelete(toDelete, true);

    if (oldest.createdTimestamp < cutoff || messages.size < 100) return;
    before = oldest.id;
  }
}

function seedAutomationSettings(db, guildId) {
  const defaults = [
    ["join_leave_logs_enabled", "true"],
    ["farewell_enabled", "false"],
    ["farewell_channel_id", ""],
    ["farewell_message", "Até mais, {username}. Esperamos ver você novamente em {server}!"],
    ["auto_role_enabled", "false"],
    ["auto_role_id", ""],
    ["anti_spam_enabled", "false"],
    ["anti_spam_max_messages", "6"],
    ["anti_spam_window_seconds", "5"],
    ["anti_spam_timeout_minutes", "5"],
    ["automod_exempt_role_ids", ""],
    ["anti_repeat_enabled", "false"],
    ["anti_repeat_count", "3"],
    ["anti_repeat_window_seconds", "10"],
    ["anti_repeat_timeout_minutes", "5"],
    ["mention_flood_enabled", "false"],
    ["mention_flood_max", "5"],
    ["mention_flood_timeout_minutes", "10"],
    ["raid_enabled", "false"],
    ["raid_join_threshold", "8"],
    ["raid_window_seconds", "10"],
    ["raid_lockdown_enabled", "false"],
    ["ticket_response_alert_minutes", "30"],
    ["honeypot_enabled", "true"],
    ["honeypot_channel_id", HONEYPOT_DEFAULT_CHANNEL_ID],
    ["honeypot_message", HONEYPOT_DEFAULT_MESSAGE],
    ["honeypot_notice_id", ""],
    ["honeypot_notice_channel_id", ""],
  ];
  const insert = db.prepare(`
    INSERT OR IGNORE INTO guild_settings (guild_id, key, value, updated_by)
    VALUES (?, ?, ?, 'SYSTEM')
  `);
  const seed = db.transaction(() => {
    for (const [key, value] of defaults) insert.run(guildId, key, value);
    db.prepare(`
      UPDATE scheduled_announcements
      SET status = 'failed', error = 'O processo foi interrompido antes da confirmação de envio.'
      WHERE guild_id = ? AND status = 'sending'
    `).run(guildId);
  });
  seed();
  db.prepare(`
    UPDATE guild_settings
    SET value = ?
    WHERE guild_id = ? AND key = 'honeypot_message' AND value = ?
  `).run(HONEYPOT_DEFAULT_MESSAGE, guildId, PREVIOUS_HONEYPOT_DEFAULT_MESSAGE);
}

function claimDueAnnouncements(db, guildId, now = new Date().toISOString(), limit = 10) {
  const claim = db.transaction(() => {
    const due = db.prepare(`
      SELECT id, channel_id, content, send_at
      FROM scheduled_announcements
      WHERE guild_id = ? AND status = 'pending' AND send_at <= ?
      ORDER BY send_at, id
      LIMIT ?
    `).all(guildId, now, limit);
    const update = db.prepare(`
      UPDATE scheduled_announcements SET status = 'sending', error = NULL
      WHERE id = ? AND guild_id = ? AND status = 'pending'
    `);
    return due.filter((announcement) => update.run(announcement.id, guildId).changes === 1);
  });
  return claim();
}

module.exports = {
  HONEYPOT_DEFAULT_CHANNEL_ID,
  HONEYPOT_DEFAULT_MESSAGE,
  claimDueAnnouncements,
  deleteHoneypotHistory,
  detectMessageBurst,
  detectRepeatedMessage,
  detectMentionFlood,
  detectRaid,
  isAutomodExempt,
  formatMemberMessage,
  isSafeAutoRole,
  seedAutomationSettings,
};
