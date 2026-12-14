function configuredLogChannel(db, guildId) {
  return db.prepare("SELECT value FROM guild_settings WHERE guild_id = ? AND key = 'log_channel_id'")
    .get(guildId)?.value || "";
}

async function notifyStaff(guild, db, content) {
  const channelId = configuredLogChannel(db, guild.id);
  if (!channelId) return false;
  const channel = await guild.channels.fetch(channelId);
  if (!channel?.isTextBased() || typeof channel.send !== "function") {
    throw new Error("O canal de notificações da equipe não está disponível.");
  }
  await channel.send({ content, allowedMentions: { parse: [] } });
  return true;
}

module.exports = { notifyStaff };
