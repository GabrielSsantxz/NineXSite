const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SectionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} = require("discord.js");

const ROSTER_SETTING_KEYS = [
  "roster_message_id",
  "roster_message_channel_id",
];

function readSetting(db, guildId, key) {
  return db.prepare("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?")
    .get(guildId, key)?.value || "";
}

function saveSettings(db, guildId, entries) {
  const save = db.prepare(`
    INSERT INTO guild_settings (guild_id, key, value, updated_by)
    VALUES (?, ?, ?, 'SYSTEM')
    ON CONFLICT(guild_id, key) DO UPDATE SET
      value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')
  `);
  const transaction = db.transaction(() => {
    for (const [key, value] of entries) save.run(guildId, key, value);
  });
  transaction();
}

function rosterGroups(db, guildId) {
  const categories = db.prepare(`
    SELECT id, name FROM roster_categories
    WHERE guild_id = ? ORDER BY sort_order, id
  `).all(guildId);
  const members = db.prepare(`
    SELECT discord_id, category_id FROM roster_members
    WHERE guild_id = ? AND is_active = 1
    ORDER BY category_id IS NULL, category_id, sort_order, display_name, discord_id
  `).all(guildId);
  const groups = categories.map((category) => ({
    id: category.id,
    name: category.name,
    members: members.filter((member) => member.category_id === category.id),
  })).filter((group) => group.members.length);
  const uncategorized = members.filter((member) => member.category_id === null);
  if (uncategorized.length) groups.push({ name: "Outros integrantes", members: uncategorized });
  return groups;
}

function groupText(group) {
  return `**${group.name} (${group.members.length})**\n${group.members.map((member) => `<@${member.discord_id}>`).join("\n")}`;
}

function buildRosterAnnouncement(db, guildId, publicUrl, guildName = "NineX", guildIconUrl = null) {
  if (!publicUrl) throw new Error("Configure PUBLIC_URL antes de publicar o elenco no Discord.");
  const groups = rosterGroups(db, guildId);
  const rosterUrl = new URL("/elenco", publicUrl).toString();
  const bannerUrl = new URL("/roster-banner.png", publicUrl).toString();
  const descriptions = groups.length ? groups.map(groupText) : ["Nenhum integrante cadastrado no elenco."];
  const textChunks = [];
  let currentChunk = "";
  for (const description of descriptions) {
    const nextChunk = currentChunk ? `${currentChunk}\n\n${description}` : description;
    if (currentChunk && nextChunk.length > 3500) {
      textChunks.push(currentChunk);
      currentChunk = description;
    } else {
      currentChunk = nextChunk;
    }
  }
  if (currentChunk) textChunks.push(currentChunk);

  const header = new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent("# <:imageremovebgpreview:1526372429960843354> Elenco NineX"),
      new TextDisplayBuilder().setContent(`Lista oficial do servidor ${guildName}.`),
    );
  if (guildIconUrl) {
    header.setThumbnailAccessory(new ThumbnailBuilder({ media: { url: guildIconUrl } }));
  }

  const container = new ContainerBuilder()
    .setAccentColor(0x8b5cf6)
    .addSectionComponents(header)
    .addTextDisplayComponents(...textChunks.map((text) => new TextDisplayBuilder().setContent(text)))
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# Atualizado <t:${Math.floor(Date.now() / 1000)}:R>`),
    )
    .addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder({ media: { url: bannerUrl } }),
      ),
    )
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setURL(rosterUrl)
          .setLabel("Abrir elenco no site"),
      ),
    );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [] },
  };
}

async function fetchStoredMessage(guild, channelId, messageId, { missingChannelIsOkay = false } = {}) {
  if (!channelId || !messageId) return null;
  let channel;
  try {
    channel = await guild.channels.fetch(channelId);
  } catch (error) {
    if (missingChannelIsOkay && error.code === 10003) return null;
    throw error;
  }
  if (!channel?.messages?.fetch) return null;
  try {
    return await channel.messages.fetch(messageId);
  } catch (error) {
    if (error.code === 10008 || (missingChannelIsOkay && error.code === 10003)) return null;
    throw error;
  }
}

async function deleteStoredMessage(guild, channelId, messageId) {
  const message = await fetchStoredMessage(guild, channelId, messageId, { missingChannelIsOkay: true });
  if (!message) return;
  if (message.author?.id !== guild.client.user.id) {
    throw new Error("A mensagem salva para o elenco não pertence ao bot; ela não foi removida.");
  }
  await message.delete();
}

async function syncRosterAnnouncement({ guild, db, publicUrl }) {
  const channelId = readSetting(db, guild.id, "roster_channel_id");
  const messageId = readSetting(db, guild.id, "roster_message_id");
  const messageChannelId = readSetting(db, guild.id, "roster_message_channel_id") || channelId;

  if (!channelId) {
    if (messageId) await deleteStoredMessage(guild, messageChannelId, messageId);
    saveSettings(db, guild.id, ROSTER_SETTING_KEYS.map((key) => [key, ""]));
    return { status: "disabled" };
  }

  const channel = await guild.channels.fetch(channelId);
  if (!channel?.isTextBased?.() || !channel.messages?.fetch || channel.guildId !== guild.id
    || typeof channel.send !== "function") {
    throw new Error("O canal configurado para o elenco não está disponível para mensagens.");
  }
  const requiredPermissions = PermissionFlagsBits.ViewChannel
    | PermissionFlagsBits.ReadMessageHistory
    | PermissionFlagsBits.SendMessages;
  if (!channel.permissionsFor(guild.client.user)?.has(requiredPermissions)) {
    throw new Error("O bot precisa de Ver Canal, Ler Histórico e Enviar Mensagens no canal do elenco.");
  }

  const guildIconUrl = guild.iconURL({ extension: "png", size: 128 });
  const payload = buildRosterAnnouncement(db, guild.id, publicUrl, guild.name, guildIconUrl);
  if (messageId && messageChannelId === channelId) {
    const message = await fetchStoredMessage(guild, channelId, messageId);
    if (message) {
      if (message.author?.id !== guild.client.user.id) {
        throw new Error("A mensagem salva para o elenco não pertence ao bot; ela não foi editada.");
      }
      await message.edit(payload);
      return { status: "edited", messageId };
    }
  }

  const message = await channel.send(payload);
  saveSettings(db, guild.id, [
    ["roster_message_id", message.id],
    ["roster_message_channel_id", channelId],
  ]);
  if (messageId && messageChannelId !== channelId) {
    await deleteStoredMessage(guild, messageChannelId, messageId);
  }
  return { status: "created", messageId: message.id };
}

module.exports = {
  buildRosterAnnouncement,
  syncRosterAnnouncement,
};
