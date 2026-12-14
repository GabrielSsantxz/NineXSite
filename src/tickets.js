const crypto = require("node:crypto");
const { recordActivity } = require("./audit");

let processingTicketClosures = false;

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

function addTicketMessage(db, {
  ticketId,
  authorId,
  authorTag,
  authorType,
  content = "",
  attachments = [],
  createdAt = new Date().toISOString(),
  id = `site-${crypto.randomUUID()}`,
}) {
  db.prepare(`
    INSERT OR IGNORE INTO ticket_messages
      (id, ticket_id, author_id, author_tag, author_type, content, attachments, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, ticketId, authorId, authorTag, authorType, content, JSON.stringify(attachments), createdAt);
  return id;
}

function getTicketMessages(db, ticketId) {
  return db.prepare(`
    SELECT id, author_id, author_tag, author_type, content, attachments, created_at
    FROM ticket_messages WHERE ticket_id = ? ORDER BY sequence
  `).all(ticketId).map((message) => ({
    id: message.id,
    authorId: message.author_id,
    author: message.author_tag,
    authorType: message.author_type,
    content: message.content,
    attachments: JSON.parse(message.attachments),
    createdAt: message.created_at,
  }));
}

async function importLegacyTicketHistory(guild, ticket, db) {
  const historyState = db.prepare("SELECT legacy_history_imported FROM tickets WHERE id = ?").get(ticket.id);
  if (historyState?.legacy_history_imported) return getTicketMessages(db, ticket.id);
  const existing = getTicketMessages(db, ticket.id);
  if (existing.length || !ticket.channel_id) {
    db.prepare("UPDATE tickets SET legacy_history_imported = 1 WHERE id = ?").run(ticket.id);
    return existing;
  }

  const transcript = db.prepare(`
    SELECT content FROM ticket_transcripts
    WHERE ticket_id = ? AND guild_id = ? AND expires_at > datetime('now')
  `).get(ticket.id, ticket.guild_id);
  let messages = transcript ? JSON.parse(transcript.content) : [];
  if (!messages.length) {
    const channel = await guild.channels.fetch(ticket.channel_id).catch((error) => {
      if ([10003, 50001, 50013].includes(Number(error.code))) return null;
      throw error;
    });
    if (channel?.isTextBased() && channel.messages) {
      messages = await fetchTicketMessages(channel, 500, db, ticket.id);
    }
  }

  const insertMessages = db.transaction(() => {
    for (const message of messages) {
      addTicketMessage(db, {
        ticketId: ticket.id,
        id: String(message.id),
        authorId: String(message.authorId || "SYSTEM"),
        authorTag: String(message.author || "Discord"),
        authorType: message.authorType === "member" || String(message.authorId || "") === ticket.requester_id
          ? "member" : "staff",
        content: String(message.content || ""),
        attachments: message.attachments || [],
        createdAt: message.createdAt instanceof Date
          ? message.createdAt.toISOString()
          : new Date(message.createdAt).toISOString(),
      });
    }
    db.prepare("UPDATE tickets SET legacy_history_imported = 1 WHERE id = ?").run(ticket.id);
  });
  insertMessages();
  return getTicketMessages(db, ticket.id);
}

async function archiveTicketTranscript(guild, ticket, db) {
  const messages = await importLegacyTicketHistory(guild, ticket, db);
  const retentionDays = Number(getSetting(db, guild.id, "ticket_retention_days")) || 365;
  const saved = db.prepare(`
    INSERT INTO ticket_transcripts (ticket_id, guild_id, content, message_count, expires_at)
    VALUES (?, ?, ?, ?, datetime('now', ?))
    ON CONFLICT(ticket_id) DO UPDATE SET content = excluded.content,
      message_count = excluded.message_count, archived_at = datetime('now'),
      expires_at = excluded.expires_at
  `).run(ticket.id, guild.id, JSON.stringify(messages), messages.length, `+${retentionDays} days`);
  return { messages, channel: null, transcriptId: saved.lastInsertRowid };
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
    SELECT id FROM tickets
    WHERE guild_id = ? AND requester_id = ? AND status = 'open'
    ORDER BY id DESC LIMIT 1
  `).get(guild.id, requester.id);
  if (existing) return { existing: true, id: existing.id };

  let ticketId;
  let submissionMessageId = null;
  const createRecord = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO tickets
        (guild_id, subject, requester_id, requester_tag, category, priority,
          conversation_status, legacy_history_imported)
      VALUES (?, ?, ?, ?, ?, ?, 'waiting_staff', 1)
    `).run(guild.id, subject, requester.id, requester.tag, category.id, priority);
    ticketId = Number(result.lastInsertRowid);
    if (description || attachments.length) {
      submissionMessageId = addTicketMessage(db, {
        ticketId,
        authorId: requester.id,
        authorTag: requester.tag,
        authorType: "member",
        content: description.slice(0, 2000),
      });
    }
    recordActivity({
      guildId: guild.id,
      actorId: requester.id,
      actorTag: requester.tag,
      targetId: String(ticketId),
      targetTag: `Atendimento #${ticketId} · ${subject}`,
      action: "ticket_open",
      reason: `Atendimento aberto pelo portal · ${category.name} · prioridade ${priority}.`,
    });
  });
  createRecord();
  return { existing: false, id: ticketId, submissionMessageId };
}

async function setTicketStatus({ guild, ticket, status, db, actor, reason = "" }) {
  if (!["waiting_staff", "waiting_member", "resolved"].includes(status)) {
    throw Object.assign(new Error("Estado de atendimento inválido."), { status: 400 });
  }
  if ((status === "resolved" && ticket.status === "closed")
    || (status !== "resolved" && ticket.status === "open" && ticket.conversation_status === status)) {
    throw Object.assign(new Error("O atendimento já está nesse estado."), { status: 409 });
  }
  const isClosing = status === "resolved";
  if (isClosing) {
    db.prepare(`
      UPDATE tickets
      SET status = 'closed', conversation_status = 'resolved',
        rating_deadline = NULL, closed_at = datetime('now'), archived_at = datetime('now'),
        resolution_reason = ?, updated_at = datetime('now'),
        alert_sent_at = NULL
      WHERE id = ? AND guild_id = ? AND status = 'open'
    `).run(reason || null, ticket.id, guild.id);
  } else {
    db.prepare(`
      UPDATE tickets
      SET status = 'open', conversation_status = ?, closed_at = NULL, archived_at = NULL,
        rating_deadline = NULL, rating_message_id = NULL, rating_dm_channel_id = NULL,
        rating = NULL, rating_comment = NULL, resolution_reason = NULL,
        updated_at = datetime('now'), alert_sent_at = NULL
      WHERE id = ? AND guild_id = ?
    `).run(status, ticket.id, guild.id);
  }
  if (actor) {
    recordActivity({
      guildId: guild.id,
      actorId: actor.id,
      actorTag: actor.tag || actor.user?.tag || actor.id,
      targetId: ticket.requester_id,
      targetTag: `Atendimento #${ticket.id} · ${ticket.subject}`,
      action: isClosing ? "ticket_close" : "ticket_reopen",
      reason: isClosing
        ? `Atendimento fechado; avaliação disponível no portal.${reason ? ` Motivo: ${reason.slice(0, 500)}` : ""}`
        : status === "waiting_staff" ? "aguardando equipe" : "aguardando membro",
    });
  }
  return { status, closed: isClosing, closing: false, ratingDmSent: false, channel: null };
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
      const result = db.prepare(`
        UPDATE tickets SET status = 'closed', closed_at = datetime('now'), rating_deadline = NULL,
          rating_message_id = NULL, rating_dm_channel_id = NULL, updated_at = datetime('now')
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
        reason: "Atendimento fechado; avaliação disponível no portal.",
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
  addTicketMessage,
  archiveTicketTranscript,
  fetchTicketMessages,
  getTicketCategories,
  getTicketCategory,
  getTicketMessages,
  importLegacyTicketHistory,
  openTicket,
  processPendingTicketClosures,
  setTicketStatus,
};
