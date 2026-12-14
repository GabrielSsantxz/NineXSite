const crypto = require("node:crypto");
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  WebhookClient,
} = require("discord.js");
const { configuredRoles, roleDefinition } = require("./permissions");
const { recordActivity } = require("./audit");

let processingTicketClosures = false;

function webhookEncryptionKey() {
  const secret = process.env.SESSION_SECRET;
  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("SESSION_SECRET deve ter pelo menos 32 caracteres para proteger os webhooks dos tickets.");
  }
  return crypto.scryptSync(secret, "ninex-ticket-webhook-v1", 32);
}

function encryptWebhookToken(token) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", webhookEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64url")).join(".");
}

function decryptWebhookToken(token) {
  const [encodedIv, encodedTag, encodedCiphertext] = token.split(".");
  if (!encodedIv || !encodedTag || !encodedCiphertext) {
    throw new Error("O token do webhook do ticket está inválido.");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    webhookEncryptionKey(),
    Buffer.from(encodedIv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encodedCiphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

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

function ticketRatingControls(ticketId, disabled = false) {
  return new ActionRowBuilder().addComponents(
    [1, 2, 3, 4, 5].map((rating) => new ButtonBuilder()
      .setCustomId(`ticket:rate:${ticketId}:${rating}`)
      .setLabel(String(rating))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled)),
  );
}

async function fetchTicketMessages(channel, maximum = 500, db, ticketId) {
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
  const actorByMessage = db && ticketId
    ? new Map(db.prepare(`
      SELECT discord_message_id, actor_id, actor_name, actor_type, avatar_url
      FROM ticket_message_actors WHERE ticket_id = ?
    `).all(ticketId).map((row) => [row.discord_message_id, row]))
    : new Map();
  return messages.reverse().map((message) => {
    const embed = message.embeds?.[0];
    const recordedActor = actorByMessage.get(message.id);
    return {
      id: message.id,
      author: recordedActor?.actor_name || embed?.author?.name || message.author.globalName || message.author.username,
      authorId: recordedActor?.actor_id || embed?.footer?.text?.match(/^(?:member|staff):(\d{17,20})$/)?.[1] || message.author.id,
      authorType: recordedActor?.actor_type || null,
      avatar: recordedActor?.avatar_url || message.author.displayAvatarURL({ size: 64, extension: "png" }),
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
  const messages = await fetchTicketMessages(channel, 500, db, ticket.id);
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

async function getTicketWebhook(channel, ticketId, db) {
  const saved = db.prepare("SELECT webhook_id, webhook_token FROM ticket_webhooks WHERE ticket_id = ?")
    .get(ticketId);
  if (saved) return { ...saved, webhook_token: decryptWebhookToken(saved.webhook_token) };
  const botPermissions = channel.permissionsFor?.(channel.guild.members.me);
  if (!channel.createWebhook || (botPermissions && !botPermissions.has(PermissionFlagsBits.ManageWebhooks))) {
    throw new Error("O bot precisa da permissão Gerenciar Webhooks para enviar mensagens identificadas nos tickets.");
  }
  const webhook = await channel.createWebhook({
    name: `NineX Ticket #${ticketId}`,
    reason: `Mensagens autenticadas do atendimento #${ticketId}`,
  });
  try {
    db.prepare(`
      INSERT INTO ticket_webhooks (ticket_id, webhook_id, webhook_token) VALUES (?, ?, ?)
    `).run(ticketId, webhook.id, encryptWebhookToken(webhook.token));
    return { webhook_id: webhook.id, webhook_token: webhook.token };
  } catch (error) {
    await webhook.delete("Webhook duplicado após uma criação concorrente").catch((deleteError) =>
      console.error(`Falha ao remover webhook duplicado do ticket #${ticketId}:`, deleteError));
    const existing = db.prepare("SELECT webhook_id, webhook_token FROM ticket_webhooks WHERE ticket_id = ?")
      .get(ticketId);
    if (existing) return existing;
    throw error;
  }
}

function ticketMessageIdentity(channel, actor, actorType) {
  const isStaff = actorType === "staff";
  const identity = isStaff ? channel.guild?.client?.user : actor;
  const actorName = isStaff
    ? "Equipe NineX"
    : actor.globalName || actor.displayName || actor.username || actor.tag || actor.id;
  const avatarUrl = typeof identity?.displayAvatarURL === "function"
    ? identity.displayAvatarURL({ size: 128, extension: "png" })
    : typeof identity?.avatarURL === "string" ? identity.avatarURL : undefined;
  return { actorName, avatarUrl };
}

async function sendTicketMessage({ channel, ticketId, db, actor, actorType, content, attachments = [] }) {
  const savedWebhook = await getTicketWebhook(channel, ticketId, db);
  const webhook = new WebhookClient({ id: savedWebhook.webhook_id, token: savedWebhook.webhook_token });
  const { actorName, avatarUrl } = ticketMessageIdentity(channel, actor, actorType);
  try {
    const sent = await webhook.send({
      content: content || (attachments.length ? "Arquivos enviados pelo atendimento." : ""),
      username: actorName.slice(0, 80),
      ...(avatarUrl ? { avatarURL: avatarUrl } : {}),
      files: attachments.map((file) => ({ attachment: file.path, name: file.discordName })),
      allowedMentions: { parse: [] },
      wait: true,
    });
    const actorId = actor.id || actor.user?.id;
    if (actorId) {
      db.prepare(`
        INSERT OR REPLACE INTO ticket_message_actors
          (discord_message_id, ticket_id, actor_id, actor_name, actor_type, avatar_url)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(sent.id, ticketId, actorId, actorName, actorType, avatarUrl || null);
    }
    return sent;
  } finally {
    webhook.destroy();
  }
}

async function postTicketChannelEvent(guild, ticket, actor, title, detail = "") {
  if (!ticket.channel_id) return null;
  const channel = await guild.channels.fetch(ticket.channel_id).catch((error) => {
    if (error.code === 10003) return null;
    throw error;
  });
  if (!channel?.isTextBased()) return null;
  const actorName = actor?.tag || actor?.globalName || actor?.username || actor?.user?.tag || "NineX";
  const lines = [`**NineX · Atendimento #${ticket.id} · ${title}**`, `Responsável: ${actorName}`];
  if (detail) lines.push(detail.slice(0, 1000));
  return channel.send({ content: lines.join("\n"), allowedMentions: { parse: [] } });
}

async function enforceTicketChannelPermissions(guild, ticket, db) {
  if (!ticket.channel_id) return null;
  const channel = await guild.channels.fetch(ticket.channel_id).catch((error) => {
    if (error.code === 10003) return null;
    throw error;
  });
  if (!channel?.permissionOverwrites) return null;
  const botId = guild.members.me?.id || guild.client?.user?.id;
  await channel.permissionOverwrites.edit(guild.id, {
    ViewChannel: false,
    SendMessages: false,
    AttachFiles: false,
  }, `Canal somente leitura do atendimento #${ticket.id}`);
  await channel.permissionOverwrites.edit(ticket.requester_id, {
    ViewChannel: true,
    ReadMessageHistory: true,
    SendMessages: false,
    AttachFiles: false,
  }, `Solicitante somente leitura no atendimento #${ticket.id}`);
  if (botId) {
    await channel.permissionOverwrites.edit(botId, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true,
      AttachFiles: true,
      ManageChannels: true,
      ManageWebhooks: true,
    }, `Permitir sincronização do bot no atendimento #${ticket.id}`);
  }
  const category = getTicketCategory(db, guild.id, ticket.category);
  const staffIds = ticketRoleIds(db, guild.id, category).filter((id) => guild.roles.cache.has(id));
  for (const roleId of staffIds) {
    await channel.permissionOverwrites.edit(roleId, {
      ViewChannel: true,
      ReadMessageHistory: true,
      SendMessages: false,
      AttachFiles: false,
    }, `Equipe somente leitura no atendimento #${ticket.id}`);
  }
  const protectedIds = new Set([guild.id, ticket.requester_id, botId, ...staffIds].filter(Boolean));
  for (const overwrite of channel.permissionOverwrites.cache.values()) {
    if (protectedIds.has(overwrite.id)) continue;
    if (overwrite.allow.has(PermissionFlagsBits.SendMessages)
      || overwrite.allow.has(PermissionFlagsBits.AttachFiles)) {
      await channel.permissionOverwrites.edit(overwrite.id, {
        SendMessages: false,
        AttachFiles: false,
      }, `Restringir escrita no atendimento #${ticket.id}`);
    }
  }
  return channel;
}

async function updateTicketControlMessage(channel, ticket, disabled) {
  if (!ticket.control_message_id || !channel?.messages) return;
  const message = await channel.messages.fetch(ticket.control_message_id).catch((error) => {
    if (error.code === 10008) return null;
    throw error;
  });
  if (message) await message.edit({ components: [ticketControls(ticket.id, disabled)] });
}

async function updateTicketRatingMessage(guild, ticket, content) {
  if (!ticket.rating_message_id || !ticket.rating_dm_channel_id) return;
  const dmChannel = await guild.client.channels.fetch(ticket.rating_dm_channel_id);
  if (!dmChannel?.messages) return;
  const message = await dmChannel.messages.fetch(ticket.rating_message_id).catch((error) => {
    if (error.code === 10008) return null;
    throw error;
  });
  if (message) {
    await message.edit({
      content,
      components: [ticketRatingControls(ticket.id, true)],
    });
  }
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
  if (!botMember?.permissions.has(PermissionFlagsBits.ManageChannels)
    || !botMember.permissions.has(PermissionFlagsBits.ManageWebhooks)) {
    throw new Error("O bot precisa das permissões Gerenciar Canais e Gerenciar Webhooks para criar tickets sincronizados.");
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
    {
      id: guild.id,
      deny: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.AttachFiles,
      ],
    },
    {
      id: requester.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.ReadMessageHistory,
      ],
      deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles],
    },
    {
      id: botMember.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ManageWebhooks,
        PermissionFlagsBits.AttachFiles,
      ],
    },
    ...ticketRoleIds(db, guild.id, category).filter((id) => guild.roles.cache.has(id)).map((id) => ({
      id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.ReadMessageHistory,
      ],
      deny: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles],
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
    const intro = await channel.send({
      content: `<@${requester.id}> seu atendimento foi aberto.\n**Categoria:** ${category.name} · **Prioridade:** ${priority === "urgent" ? "Urgente" : priority === "high" ? "Alta" : "Normal"}${description ? "" : "\nA equipe responderá por aqui."}`,
      allowedMentions: { users: [requester.id] },
      components: [ticketControls(ticketId)],
    });
    db.prepare("UPDATE tickets SET control_message_id = ? WHERE id = ?").run(intro.id, ticketId);
    const createdTicket = db.prepare("SELECT * FROM tickets WHERE id = ?").get(ticketId);
    await enforceTicketChannelPermissions(guild, createdTicket, db);
    let submissionMessageId = null;
    if (description || attachments.length) {
      const submission = await sendTicketMessage({
        channel,
        ticketId,
        db,
        actor: requester,
        actorType: "member",
        content: description.slice(0, 2000),
        attachments,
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

async function updateTicketChannel(guild, ticket, status, db) {
  const channel = await enforceTicketChannelPermissions(guild, ticket, db);
  if (!channel) return null;
  await updateTicketControlMessage(channel, ticket, status !== "open");
  return channel;
}

async function setTicketStatus({ guild, ticket, status, db, actor, reason = "" }) {
  if (!["waiting_staff", "waiting_member", "resolved"].includes(status)) {
    throw Object.assign(new Error("Estado de atendimento inválido."), { status: 400 });
  }
  const closing = ticket.status === "open" && ticket.conversation_status === "resolved"
    && ticket.rating_deadline;
  if ((status === "resolved" && (ticket.status === "closed" || closing))
    || (status !== "resolved" && ticket.status === "open" && ticket.conversation_status === status)) {
    throw Object.assign(new Error("O atendimento já está nesse estado."), { status: 409 });
  }
  const isClosing = status === "resolved";
  const channel = await updateTicketChannel(guild, ticket, isClosing ? "closed" : "open", db);
  if (isClosing) {
    await postTicketChannelEvent(
      guild,
      ticket,
      actor,
      "Encerramento iniciado",
      `${reason ? `Motivo: ${reason.slice(0, 500)} · ` : ""}A avaliação será enviada por DM. O ticket será fechado em 30 segundos.`,
    );
    db.prepare(`
      UPDATE tickets
      SET status = 'open', conversation_status = 'resolved',
        rating_deadline = datetime('now', '+30 seconds'), closed_at = NULL,
        archived_at = datetime('now'), resolution_reason = ?, updated_at = datetime('now'),
        alert_sent_at = NULL
      WHERE id = ? AND guild_id = ? AND status = 'open'
    `).run(reason || null, ticket.id, guild.id);
  } else {
    if (ticket.rating_deadline) {
      try {
        await updateTicketRatingMessage(
          guild,
          ticket,
          `O atendimento #${ticket.id} foi reaberto. A avaliação anterior foi cancelada.`,
        );
      } catch (error) {
        console.error(`Falha ao cancelar a avaliação anterior do atendimento #${ticket.id}:`, error);
      }
    }
    db.prepare(`
      UPDATE tickets
      SET status = 'open', conversation_status = ?, closed_at = NULL, archived_at = NULL,
        rating_deadline = NULL, rating_message_id = NULL, rating_dm_channel_id = NULL,
        resolution_reason = NULL, updated_at = datetime('now'), alert_sent_at = NULL
      WHERE id = ? AND guild_id = ?
    `).run(status, ticket.id, guild.id);
    await postTicketChannelEvent(
      guild,
      ticket,
      actor,
      status === "waiting_staff" ? "Atendimento reaberto" : "Estado atualizado",
      status === "waiting_staff" ? "A equipe continuará o atendimento." : "O atendimento aguarda uma resposta do membro.",
    );
  }
  if (actor) {
    recordActivity({
      guildId: guild.id,
      actorId: actor.id,
      actorTag: actor.tag || actor.user?.tag || actor.id,
      targetId: ticket.requester_id,
      targetTag: `Atendimento #${ticket.id} · ${ticket.subject}`,
      action: isClosing ? "ticket_close" : "ticket_reopen",
      reason: `Atendimento ${isClosing ? "resolvido; avaliação disponível por DM durante 30 segundos" : status === "waiting_staff" ? "aguardando equipe" : "aguardando membro"}.`,
    });
  }
  let ratingDmSent = false;
  if (isClosing) {
    try {
      const requester = await guild.client.users.fetch(ticket.requester_id);
      const dm = await requester.send({
        content: `Como foi o atendimento #${ticket.id}? Avalie em até 30 segundos:`,
        components: [ticketRatingControls(ticket.id)],
        allowedMentions: { parse: [] },
      });
      db.prepare(`
        UPDATE tickets SET rating_message_id = ?, rating_dm_channel_id = ? WHERE id = ?
      `).run(dm.id, dm.channel.id, ticket.id);
      ratingDmSent = true;
    } catch (error) {
      console.error(`Não foi possível enviar a avaliação do atendimento #${ticket.id} por DM:`, error);
    }
    await archiveTicketTranscript(guild, db.prepare("SELECT * FROM tickets WHERE id = ?").get(ticket.id), db);
  }
  return { status, closed: false, closing: isClosing, ratingDmSent, channel };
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
    ReadMessageHistory: true,
    SendMessages: false,
    AttachFiles: false,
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
        ReadMessageHistory: true,
        SendMessages: false,
        AttachFiles: false,
      }, `Encaminhado para ${category.name} no ticket #${ticket.id}`);
    }
  }
  await enforceTicketChannelPermissions(guild, ticket, db);
  if (typeof channel.setTopic === "function") {
    await channel.setTopic(
      `Ticket ${category.name} · ${ticket.requester_tag} (${ticket.requester_id}) · ${ticket.subject}`,
      `Ticket #${ticket.id} encaminhado`,
    );
  }
  return category;
}

async function syncAllTicketChannels(guild, db) {
  const tickets = db.prepare("SELECT * FROM tickets WHERE guild_id = ? AND channel_id IS NOT NULL")
    .all(guild.id);
  for (const ticket of tickets) await enforceTicketChannelPermissions(guild, ticket, db);
  return tickets.length;
}

async function processPendingTicketClosures(guild, db) {
  if (processingTicketClosures) return [];
  processingTicketClosures = true;
  try {
    const tickets = db.prepare(`
      SELECT * FROM tickets
      WHERE guild_id = ? AND status = 'open' AND conversation_status = 'resolved'
        AND rating_deadline IS NOT NULL AND rating_deadline <= datetime('now')
      ORDER BY rating_deadline LIMIT 50
    `).all(guild.id);
    const finalized = [];
    for (const ticket of tickets) {
      let channel = null;
      if (ticket.channel_id) {
        channel = await guild.channels.fetch(ticket.channel_id).catch((error) => {
          if (error.code === 10003) return null;
          throw error;
        });
      }
      if (channel?.isTextBased()) {
        try {
          await channel.send({
            content: `**NineX · Atendimento #${ticket.id} · Fechado**\nO prazo de avaliação terminou.`,
            allowedMentions: { parse: [] },
          });
          await enforceTicketChannelPermissions(guild, ticket, db);
        } catch (error) {
          console.error(`Falha ao publicar o fechamento do atendimento #${ticket.id} no Discord:`, error);
        }
      }
      if (ticket.rating_message_id && ticket.rating_dm_channel_id) {
        try {
          await updateTicketRatingMessage(
            guild,
            ticket,
            ticket.rating
              ? `Obrigado por avaliar o atendimento #${ticket.id}: ${ticket.rating}/5.`
              : `O prazo para avaliar o atendimento #${ticket.id} terminou.`,
          );
        } catch (error) {
          console.error(`Falha ao desativar a avaliação por DM do atendimento #${ticket.id}:`, error);
        }
      }
      const result = db.prepare(`
        UPDATE tickets SET status = 'closed', closed_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ? AND guild_id = ? AND status = 'open' AND conversation_status = 'resolved'
          AND rating_deadline <= datetime('now')
      `).run(ticket.id, guild.id);
      if (!result.changes) continue;
      recordActivity({
        guildId: guild.id,
        actorId: "SYSTEM",
        actorTag: "NineX",
        targetId: ticket.requester_id,
        targetTag: `Atendimento #${ticket.id} · ${ticket.subject}`,
        action: "ticket_closed",
        reason: "Janela de avaliação de 30 segundos encerrada.",
      });
      finalized.push(ticket.id);
    }
    return finalized;
  } finally {
    processingTicketClosures = false;
  }
}

module.exports = {
  DEFAULT_TICKET_CATEGORIES,
  addTicketParticipant,
  archiveTicketTranscript,
  enforceTicketChannelPermissions,
  fetchTicketMessages,
  getTicketCategories,
  getTicketCategory,
  openTicket,
  postTicketChannelEvent,
  processPendingTicketClosures,
  routeTicketChannel,
  sendTicketMessage,
  setTicketStatus,
  syncAllTicketChannels,
  ticketControls,
  ticketMessageIdentity,
  ticketRatingControls,
  updateTicketChannel,
};
