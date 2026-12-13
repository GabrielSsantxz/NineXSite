const { ChannelType, PermissionFlagsBits } = require("discord.js");
const { configuredRoles, roleDefinition } = require("./permissions");
const { recordActivity } = require("./audit");

function getSetting(db, guildId, key) {
  return db.prepare("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?")
    .get(guildId, key)?.value || "";
}

function ticketRoleIds(db, guildId) {
  const ids = new Set([
    ...Object.keys(configuredRoles()),
    ...db.prepare("SELECT role_id FROM role_permissions WHERE guild_id = ?").all(guildId).map((row) => row.role_id),
  ]);
  return [...ids].filter((roleId) => {
    const definition = roleDefinition(roleId, db, guildId);
    return definition?.permissions.includes("*") || definition?.permissions.includes("tickets.manage");
  });
}

async function openTicket({ guild, requester, subject, db }) {
  const existing = db.prepare(`
    SELECT id, channel_id FROM tickets
    WHERE guild_id = ? AND requester_id = ? AND status = 'open'
    ORDER BY id DESC LIMIT 1
  `).get(guild.id, requester.id);
  if (existing) {
    const existingChannel = existing.channel_id
      ? await guild.channels.fetch(existing.channel_id).catch((error) => {
        if (error.code === 10003) return null;
        throw error;
      })
      : null;
    const isPrivate = existingChannel?.permissionOverwrites.cache
      .get(guild.id)?.deny.has(PermissionFlagsBits.ViewChannel);
    if (existingChannel && isPrivate) return { existing: true, id: existing.id, channel: existingChannel };
    db.prepare("UPDATE tickets SET status = 'closed', closed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
      .run(existing.id);
    recordActivity({
      guildId: guild.id,
      actorId: "SYSTEM",
      actorTag: "NineX",
      targetId: requester.id,
      targetTag: requester.tag,
      action: "ticket_close",
      reason: `Atendimento #${existing.id} encerrado automaticamente: canal removido do Discord.`,
    });
  }

  const botMember = guild.members.me;
  if (!botMember?.permissions.has(PermissionFlagsBits.ManageChannels)) {
    throw new Error("O bot precisa da permissão Gerenciar Canais para criar tickets privados.");
  }

  const categoryId = getSetting(db, guild.id, "ticket_category_id");
  let parent;
  if (categoryId) {
    parent = await guild.channels.fetch(categoryId);
    if (!parent || parent.type !== ChannelType.GuildCategory) {
      throw new Error("A categoria de tickets configurada não existe mais. Atualize as configurações do servidor.");
    }
  }

  const overwrites = [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: requester.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
      ],
    },
    {
      id: botMember.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageChannels,
      ],
    },
    ...ticketRoleIds(db, guild.id).filter((id) => guild.roles.cache.has(id)).map((id) => ({
      id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
      ],
    })),
  ];
  const safeName = requester.username.toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "membro";
  const channel = await guild.channels.create({
    name: `ticket-${safeName}`,
    type: ChannelType.GuildText,
    parent: parent?.id,
    topic: `Atendimento privado de ${requester.tag} (${requester.id}) · ${subject}`,
    permissionOverwrites: overwrites,
    reason: `Ticket solicitado por ${requester.tag} (${requester.id})`,
  });

  let ticketId;
  try {
    const createRecord = db.transaction(() => {
      const result = db.prepare(`
        INSERT INTO tickets (guild_id, channel_id, subject, requester_id, requester_tag)
        VALUES (?, ?, ?, ?, ?)
      `).run(guild.id, channel.id, subject, requester.id, requester.tag);
      ticketId = Number(result.lastInsertRowid);
      recordActivity({
        guildId: guild.id,
        actorId: requester.id,
        actorTag: requester.tag,
        targetId: String(ticketId),
        targetTag: `Atendimento #${ticketId} · ${subject}`,
        action: "ticket_open",
        reason: "Atendimento privado aberto pelo comando Discord.",
      });
    });
    createRecord();
    await channel.send({
      content: `<@${requester.id}> seu atendimento foi aberto. A equipe responderá por aqui.`,
      allowedMentions: { users: [requester.id] },
    });
  } catch (error) {
    if (ticketId) {
      db.transaction(() => {
        db.prepare("UPDATE tickets SET status = 'closed', closed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
          .run(ticketId);
        recordActivity({
          guildId: guild.id,
          actorId: "SYSTEM",
          actorTag: "NineX",
          targetId: String(ticketId),
          targetTag: `Atendimento #${ticketId} · ${subject}`,
          action: "ticket_close",
          reason: "Atendimento fechado automaticamente após falha ao inicializar o canal.",
        });
      })();
    }
    await channel.delete("Falha ao registrar ou inicializar o ticket").catch((deleteError) =>
      console.error("Falha ao remover canal de ticket não inicializado:", deleteError));
    throw error;
  }
  return { existing: false, id: ticketId, channel };
}

async function updateTicketChannel(guild, ticket, status) {
  if (!ticket.channel_id) return null;
  const channel = await guild.channels.fetch(ticket.channel_id).catch((error) => {
    if (error.code === 10003) return null;
    throw error;
  });
  if (!channel) return null;
  await channel.permissionOverwrites.edit(ticket.requester_id, {
    SendMessages: status === "open",
  }, `Ticket #${ticket.id} ${status === "open" ? "reaberto" : "encerrado"}`);
  return channel;
}

async function addTicketParticipant(guild, ticket, userId) {
  const channel = ticket.channel_id
    ? await guild.channels.fetch(ticket.channel_id).catch((error) => {
      if (error.code === 10003) return null;
      throw error;
    })
    : null;
  if (!channel) throw new Error("O canal deste atendimento não está mais disponível.");
  const member = await guild.members.fetch(userId);
  await channel.permissionOverwrites.edit(member.id, {
    ViewChannel: true,
    SendMessages: true,
    ReadMessageHistory: true,
    AttachFiles: true,
  }, `Adicionado ao atendimento #${ticket.id}`);
  return member;
}

module.exports = { addTicketParticipant, openTicket, updateTicketChannel };
