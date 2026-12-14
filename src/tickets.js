const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
} = require("discord.js");
const { configuredRoles, roleDefinition } = require("./permissions");
const { recordActivity } = require("./audit");

const DEFAULT_TICKET_CATEGORIES = [
  { id: "support", name: "Suporte geral", slaMinutes: 30, roleIds: [] },
  { id: "report", name: "Denúncia", slaMinutes: 15, roleIds: [] },
  { id: "other", name: "Outro assunto", slaMinutes: 60, roleIds: [] },
];

function getSetting(db, guildId, key) {
  return db.prepare("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?")
    .get(guildId, key)?.value || "";
}

function getTicketCategories(db, guildId) {
  const saved = getSetting(db, guildId, "ticket_categories");
  if (!saved) return DEFAULT_TICKET_CATEGORIES.map((category) => ({ ...category, roleIds: [] }));
  let categories;
  try {
    categories = JSON.parse(saved);
  } catch (error) {
    throw new Error("As categorias de tickets salvas estão inválidas. Revise as configurações de atendimento.", { cause: error });
  }
  if (!Array.isArray(categories) || categories.length < 1 || categories.length > 20
    || categories.some((category) => !category || typeof category.id !== "string"
      || !/^[a-z0-9-]{2,32}$/.test(category.id) || typeof category.name !== "string"
      || !category.name.trim() || category.name.length > 48 || !Number.isInteger(category.slaMinutes)
      || category.slaMinutes < 5 || category.slaMinutes > 1440 || !Array.isArray(category.roleIds)
      || category.roleIds.length > 10 || category.roleIds.some((roleId) =>
        typeof roleId !== "string" || !/^\d{17,20}$/.test(roleId)))) {
    throw new Error("As categorias de tickets salvas estão inválidas. Revise as configurações de atendimento.");
  }
  return categories;
}

function getTicketCategory(db, guildId, categoryId) {
  const categories = getTicketCategories(db, guildId);
  return categories.find((category) => category.id === categoryId);
}

function ticketRoleIds(db, guildId, category) {
  if (category?.roleIds?.length) {
    return category.roleIds.filter((roleId) => {
      const definition = roleDefinition(roleId, db, guildId);
      return definition?.permissions.includes("*") || definition?.permissions.includes("tickets.manage");
    });
  }
  const ids = new Set([
    ...Object.keys(configuredRoles()),
    ...db.prepare("SELECT role_id FROM role_permissions WHERE guild_id = ?").all(guildId).map((row) => row.role_id),
  ]);
  return [...ids].filter((roleId) => {
    const definition = roleDefinition(roleId, db, guildId);
    return definition?.permissions.includes("*") || definition?.permissions.includes("tickets.manage");
  });
}

function ticketControls(ticketId, closed = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket:close:${ticketId}`)
      .setLabel(closed ? "Atendimento encerrado" : "Encerrar atendimento")
      .setStyle(closed ? ButtonStyle.Secondary : ButtonStyle.Danger)
      .setDisabled(closed),
  );
}

function ticketRatingControls(ticketId) {
  return new ActionRowBuilder().addComponents(
    [1, 2, 3, 4, 5].map((rating) => new ButtonBuilder()
      .setCustomId(`ticket:rate:${ticketId}:${rating}`)
      .setLabel(String(rating))
      .setStyle(ButtonStyle.Secondary)),
  );
}

async function fetchTicketMessages(channel, maximum = 500) {
  const messages = [];
  let before;
  while (messages.length < maximum) {
    const batch = await channel.messages.fetch({
      limit: Math.min(100, maximum - messages.length),
      ...(before ? { before } : {}),
    });
    if (!batch.size) break;
    messages.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  return messages.reverse().map((message) => {
    const embed = message.embeds?.[0];
    return {
      id: message.id,
      author: embed?.author?.name || message.author.globalName || message.author.username,
      authorId: embed?.footer?.text?.match(/^(?:member|staff):(\d{17,20})$/)?.[1] || message.author.id,
      avatar: message.author.displayAvatarURL({ size: 64, extension: "png" }),
      content: (message.content || (message.embeds || []).map((item) => item.description || "").join("\n")).slice(0, 4000),
      createdAt: message.createdAt,
      attachments: [...message.attachments.values()].map((attachment) => ({
        name: attachment.name || "anexo",
        url: attachment.url,
        contentType: attachment.contentType || "",
      })),
    };
  });
}

async function archiveTicketTranscript(guild, ticket, db) {
  if (!ticket.channel_id) return null;
  const channel = await guild.channels.fetch(ticket.channel_id).catch((error) => {
    if (error.code === 10003) return null;
    throw error;
  });
  if (!channel?.isTextBased() || !channel.messages) return null;
  const messages = await fetchTicketMessages(channel);
  const retentionDays = Number(getSetting(db, guild.id, "ticket_retention_days")) || 365;
  const saved = db.prepare(`
    INSERT INTO ticket_transcripts (ticket_id, guild_id, content, message_count, expires_at)
    VALUES (?, ?, ?, ?, datetime('now', ?))
    ON CONFLICT(ticket_id) DO UPDATE SET content = excluded.content,
      message_count = excluded.message_count, archived_at = datetime('now'),
      expires_at = excluded.expires_at
  `).run(ticket.id, guild.id, JSON.stringify(messages), messages.length, `+${retentionDays} days`);
  return { messages, channel, transcriptId: saved.lastInsertRowid };
}

async function openTicket({
  guild,
  requester,
  subject,
  description = "",
  categoryId = "support",
  priority = "normal",
  attachments = [],
  db,
}) {
  if (typeof subject !== "string" || subject.trim().length < 3 || subject.trim().length > 180
    || typeof description !== "string" || description.length > 2000) {
    throw Object.assign(new Error("Informe um assunto entre 3 e 180 caracteres e detalhes de até 2.000 caracteres."), { status: 400 });
  }
  const category = getTicketCategory(db, guild.id, categoryId);
  if (!category) {
    throw Object.assign(new Error("Selecione uma categoria de atendimento válida."), { status: 400 });
  }
  if (!["normal", "high", "urgent"].includes(priority)) {
    throw Object.assign(new Error("Prioridade de atendimento inválida."), { status: 400 });
  }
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

  const discordParentCategoryId = getSetting(db, guild.id, "ticket_category_id");
  let parent;
  if (discordParentCategoryId) {
    parent = await guild.channels.fetch(discordParentCategoryId);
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
    ...ticketRoleIds(db, guild.id, category).filter((id) => guild.roles.cache.has(id)).map((id) => ({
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
    topic: `Ticket ${category.name} · ${requester.tag} (${requester.id}) · ${subject}`,
    permissionOverwrites: overwrites,
    reason: `Ticket solicitado por ${requester.tag} (${requester.id})`,
  });

  let ticketId;
  try {
    const createRecord = db.transaction(() => {
      const result = db.prepare(`
        INSERT INTO tickets
          (guild_id, channel_id, subject, requester_id, requester_tag, category, priority, conversation_status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting_staff')
      `).run(guild.id, channel.id, subject, requester.id, requester.tag, category.id, priority);
      ticketId = Number(result.lastInsertRowid);
      recordActivity({
        guildId: guild.id,
        actorId: requester.id,
        actorTag: requester.tag,
        targetId: String(ticketId),
        targetTag: `Atendimento #${ticketId} · ${subject}`,
        action: "ticket_open",
        reason: `Atendimento privado aberto no portal ou Discord · ${category.name} · prioridade ${priority}.`,
      });
    });
    createRecord();
    await channel.send({
      content: `<@${requester.id}> seu atendimento foi aberto.\n**Categoria:** ${category.name} · **Prioridade:** ${priority === "urgent" ? "Urgente" : priority === "high" ? "Alta" : "Normal"}${description ? "" : "\nA equipe responderá por aqui."}`,
      allowedMentions: { users: [requester.id] },
      components: [ticketControls(ticketId)],
    });
    let submissionMessageId = null;
    if (description || attachments.length) {
      const submission = await channel.send({
        content: description.slice(0, 2000) || "Arquivos enviados pelo portal de suporte.",
        files: attachments.map((file) => ({ attachment: file.path, name: file.discordName })),
        allowedMentions: { parse: [] },
      });
      submissionMessageId = submission.id;
    }
    return { existing: false, id: ticketId, channel, submissionMessageId };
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

async function setTicketStatus({ guild, ticket, status, db, actor, reason = "" }) {
  if (!["waiting_staff", "waiting_member", "resolved"].includes(status)) {
    throw Object.assign(new Error("Estado de atendimento inválido."), { status: 400 });
  }
  if ((status === "resolved" && ticket.status === "closed")
    || (status !== "resolved" && ticket.status === "open" && ticket.conversation_status === status)) {
    throw Object.assign(new Error("O atendimento já está nesse estado."), { status: 409 });
  }
  if (status === "resolved") {
    await archiveTicketTranscript(guild, ticket, db);
    await updateTicketChannel(guild, ticket, "closed");
  }
  else await updateTicketChannel(guild, ticket, "open");
  const closed = status === "resolved";
  db.prepare(`
    UPDATE tickets
    SET status = ?, conversation_status = ?, closed_at = ?, archived_at = ?,
      resolution_reason = ?, updated_at = datetime('now'), alert_sent_at = NULL
    WHERE id = ? AND guild_id = ?
  `).run(closed ? "closed" : "open", status, closed ? new Date().toISOString().replace("T", " ").slice(0, 19) : null,
    closed ? new Date().toISOString().replace("T", " ").slice(0, 19) : null,
    closed ? reason || null : null, ticket.id, guild.id);
  if (closed && ticket.channel_id) {
    const channel = await guild.channels.fetch(ticket.channel_id).catch((error) => {
      if (error.code === 10003) return null;
      throw error;
    });
    if (channel?.isTextBased()) {
      await channel.send({
        content: `Atendimento encerrado${reason ? `: ${reason.slice(0, 500)}.` : "."}\nSe puder, avalie o suporte abaixo.`,
          components: [ticketRatingControls(ticket.id)],
        allowedMentions: { parse: [] },
      });
    }
  }
  if (actor) {
    recordActivity({
      guildId: guild.id,
      actorId: actor.id,
      actorTag: actor.tag || actor.user?.tag || actor.id,
      targetId: ticket.requester_id,
      targetTag: `Atendimento #${ticket.id} · ${ticket.subject}`,
      action: closed ? "ticket_close" : "ticket_reopen",
      reason: `Atendimento ${status === "resolved" ? "resolvido" : status === "waiting_staff" ? "aguardando equipe" : "aguardando membro"}.`,
    });
  }
  return { status, closed };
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

async function routeTicketChannel(guild, ticket, categoryId, db) {
  const category = getTicketCategory(db, guild.id, categoryId);
  if (!category) throw Object.assign(new Error("Categoria de encaminhamento inválida."), { status: 400 });
  const channel = ticket.channel_id
    ? await guild.channels.fetch(ticket.channel_id).catch((error) => {
      if (error.code === 10003) return null;
      throw error;
    })
    : null;
  if (!channel?.permissionOverwrites) {
    throw Object.assign(new Error("O canal deste atendimento não está mais disponível."), { status: 410 });
  }
  const oldCategory = getTicketCategory(db, guild.id, ticket.category);
  const previousRoleIds = ticketRoleIds(db, guild.id, oldCategory);
  const nextRoleIds = ticketRoleIds(db, guild.id, category);
  for (const roleId of previousRoleIds) {
    if (!nextRoleIds.includes(roleId) && guild.roles.cache.has(roleId)) {
      await channel.permissionOverwrites.edit(roleId, { ViewChannel: false },
        `Removido do encaminhamento do ticket #${ticket.id}`);
    }
  }
  for (const roleId of nextRoleIds) {
    if (guild.roles.cache.has(roleId)) {
      await channel.permissionOverwrites.edit(roleId, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true,
        AttachFiles: true,
      }, `Encaminhado para ${category.name} no ticket #${ticket.id}`);
    }
  }
  if (typeof channel.setTopic === "function") {
    await channel.setTopic(
      `Ticket ${category.name} · ${ticket.requester_tag} (${ticket.requester_id}) · ${ticket.subject}`,
      `Ticket #${ticket.id} encaminhado`,
    );
  }
  return category;
}

module.exports = {
  DEFAULT_TICKET_CATEGORIES,
  addTicketParticipant,
  archiveTicketTranscript,
  fetchTicketMessages,
  getTicketCategories,
  getTicketCategory,
  openTicket,
  routeTicketChannel,
  setTicketStatus,
  ticketControls,
  ticketRatingControls,
  updateTicketChannel,
};
