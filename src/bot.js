const {
  SlashCommandBuilder,
  EmbedBuilder,
  AuditLogEvent,
  PermissionFlagsBits,
} = require("discord.js");
const { configuredRoles, getActorAccess, roleDefinition } = require("./permissions");
const { applyModeration, isTimeoutRemovalBeingRecorded } = require("./moderation");
const { recordActivity } = require("./audit");
const {
  addTicketParticipant,
  getTicketCategories,
  openTicket,
  postTicketChannelEvent,
  processPendingTicketClosures,
  routeTicketChannel,
  setTicketStatus,
  syncAllTicketChannels,
  ticketRatingControls,
} = require("./tickets");
const {
  claimDueAnnouncements,
  deleteHoneypotHistory,
  detectMentionFlood,
  detectMessageBurst,
  detectRaid,
  detectRepeatedMessage,
  formatMemberMessage,
  isAutomodExempt,
  isSafeAutoRole,
  seedAutomationSettings,
} = require("./automations");
const { notifyStaff } = require("./notifications");
const { claimDueStreamSchedules, streamSettings } = require("./transmissions");

const reason = (command) => command
  .addStringOption((option) =>
    option.setName("motivo").setDescription("Motivo registrado no histórico").setRequired(true).setMaxLength(1000))
  .addStringOption((option) =>
    option.setName("evidencia").setDescription("URL opcional de evidência").setRequired(false).setMaxLength(500));
const commands = [
  reason(new SlashCommandBuilder().setName("ban").setDescription("Bane um membro do servidor").addUserOption((option) =>
    option.setName("membro").setDescription("Membro a banir").setRequired(true))),
  reason(new SlashCommandBuilder().setName("kick").setDescription("Expulsa um membro do servidor").addUserOption((option) =>
    option.setName("membro").setDescription("Membro a expulsar").setRequired(true))),
  new SlashCommandBuilder().setName("unban").setDescription("Desbane por ID").addStringOption((option) =>
    option.setName("usuario_id").setDescription("ID do usuário").setRequired(true))
    .addStringOption((option) => option.setName("motivo").setDescription("Motivo").setRequired(true).setMaxLength(1000))
    .addStringOption((option) => option.setName("evidencia").setDescription("URL opcional de evidência").setRequired(false).setMaxLength(500)),
  new SlashCommandBuilder().setName("timeout").setDescription("Aplica timeout em um membro")
    .addUserOption((option) => option.setName("membro").setDescription("Membro").setRequired(true))
    .addIntegerOption((option) => option.setName("minutos").setDescription("Duração (1–40320 min)").setRequired(true).setMinValue(1).setMaxValue(40320))
    .addStringOption((option) => option.setName("motivo").setDescription("Motivo").setRequired(true).setMaxLength(1000))
    .addStringOption((option) => option.setName("evidencia").setDescription("URL opcional de evidência").setRequired(false).setMaxLength(500)),
  reason(new SlashCommandBuilder().setName("untimeout").setDescription("Remove o timeout")
    .addUserOption((option) => option.setName("membro").setDescription("Membro").setRequired(true))),
  reason(new SlashCommandBuilder().setName("warn").setDescription("Registra uma advertência")
    .addUserOption((option) => option.setName("membro").setDescription("Membro").setRequired(true))),
  new SlashCommandBuilder().setName("warnings").setDescription("Consulta advertências ativas")
    .addStringOption((option) => option.setName("usuario_id").setDescription("ID do membro").setRequired(true)),
  new SlashCommandBuilder().setName("history").setDescription("Consulta histórico de moderação")
    .addStringOption((option) => option.setName("usuario_id").setDescription("ID do membro").setRequired(true)),
  new SlashCommandBuilder().setName("case").setDescription("Consulta uma ação de moderação pelo ID do registro")
    .addIntegerOption((option) => option.setName("id").setDescription("ID do registro").setRequired(true).setMinValue(1)),
  new SlashCommandBuilder().setName("modlogs").setDescription("Consulta as atividades recentes do servidor")
    .addStringOption((option) => option.setName("usuario_id").setDescription("Filtrar por ID de usuário").setRequired(false)),
  new SlashCommandBuilder().setName("userinfo").setDescription("Exibe informações de um membro")
    .addUserOption((option) => option.setName("membro").setDescription("Membro").setRequired(true)),
  new SlashCommandBuilder().setName("staff").setDescription("Lista os cargos autorizados da equipe"),
  new SlashCommandBuilder().setName("appeal").setDescription("Abre a página segura para contestar uma punição"),
  new SlashCommandBuilder().setName("report").setDescription("Abre o formulário privado para denunciar um ocorrido"),
  new SlashCommandBuilder().setName("ticket-open").setDescription("Abre um pedido de atendimento")
    .addStringOption((option) => option.setName("assunto").setDescription("Resumo do atendimento").setRequired(true).setMaxLength(180))
    .addStringOption((option) => option.setName("categoria").setDescription("ID da categoria de atendimento").setRequired(false).setMaxLength(32))
    .addStringOption((option) => option.setName("prioridade").setDescription("Prioridade do atendimento").setRequired(false)
      .addChoices(
        { name: "Normal", value: "normal" },
        { name: "Alta", value: "high" },
        { name: "Urgente", value: "urgent" },
      ))
    .addStringOption((option) => option.setName("detalhes").setDescription("Contexto para a equipe").setRequired(false).setMaxLength(2000)),
  new SlashCommandBuilder().setName("ticket-portal").setDescription("Abre o portal web privado de atendimento"),
  new SlashCommandBuilder().setName("ticket-close").setDescription("Encerra um atendimento")
    .addIntegerOption((option) => option.setName("id").setDescription("ID do atendimento (somente staff)").setRequired(false).setMinValue(1)),
  new SlashCommandBuilder().setName("ticket-add").setDescription("Adiciona um membro ao canal do atendimento")
    .addUserOption((option) => option.setName("membro").setDescription("Membro a adicionar").setRequired(true)),
  new SlashCommandBuilder().setName("ticket-status").setDescription("Atualiza o estado de um atendimento")
    .addStringOption((option) => option.setName("estado").setDescription("Estado da conversa").setRequired(true)
      .addChoices(
        { name: "Aguardando equipe", value: "waiting_staff" },
        { name: "Aguardando membro", value: "waiting_member" },
        { name: "Resolvido", value: "resolved" },
      )),
  new SlashCommandBuilder().setName("ticket-route").setDescription("Encaminha o atendimento para uma categoria")
    .addStringOption((option) => option.setName("categoria").setDescription("ID da categoria de destino").setRequired(true).setMaxLength(32)),
].map((command) => command.toJSON());

function hierarchyError(member, access, permission, target, db, guildId) {
  if (!access.can(permission)) return "Seu cargo não tem permissão para esta ação.";
  if (target?.id === member.id) return "Você não pode aplicar uma ação a si mesmo.";
  if (target) {
    const targetRank = Math.max(0, ...target.roles.cache.map((role) =>
      Number(roleDefinition(role.id, db, guildId)?.rank || 0)));
    if (targetRank >= access.rank) return "A hierarquia impede agir sobre um membro de cargo igual ou superior.";
  }
  return null;
}

async function registerCommands(guild) {
  const existing = await guild.commands.fetch();
  for (const command of commands) {
    const previous = existing.find((item) => item.name === command.name);
    if (previous) await guild.commands.edit(previous.id, command);
    else await guild.commands.create(command);
  }
}

function recordGatewayActivity(entry) {
  try {
    recordActivity(entry);
  } catch (error) {
    console.error(`Falha ao persistir evento Discord ${entry.action}:`, error);
  }
}

function getSetting(db, guildId, key) {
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

async function sendMemberAutomation(db, member, prefix, mentionUser) {
  if (getSetting(db, member.guild.id, `${prefix}_enabled`) === "false") return;
  const channelId = getSetting(db, member.guild.id, `${prefix}_channel_id`);
  const template = getSetting(db, member.guild.id, `${prefix}_message`);
  if (!channelId || !template) return;
  const channel = await member.guild.channels.fetch(channelId);
  if (!channel?.isTextBased() || typeof channel.send !== "function") {
    throw new Error(`O canal da automação ${prefix} não está disponível.`);
  }
  await channel.send({
    content: formatMemberMessage(template, member, mentionUser),
    allowedMentions: mentionUser ? { users: [member.id], parse: [] } : { parse: [] },
  });
}

async function sendMemberLog(db, member, action) {
  if (getSetting(db, member.guild.id, "join_leave_logs_enabled") === "false") return;
  const channelId = getSetting(db, member.guild.id, "log_channel_id");
  if (!channelId) return;
  const channel = await member.guild.channels.fetch(channelId);
  if (!channel?.isTextBased() || typeof channel.send !== "function") {
    throw new Error("O canal de auditoria configurado não está disponível.");
  }
  const label = action === "join" ? "Entrou no servidor" : "Saiu do servidor";
  await channel.send({
    content: `**${label}:** ${member.user.tag} (\`${member.id}\`)`,
    allowedMentions: { parse: [] },
  });
}

async function assignAutomaticRole(db, member, events) {
  if (getSetting(db, member.guild.id, "auto_role_enabled") !== "true") return;
  const roleId = getSetting(db, member.guild.id, "auto_role_id");
  if (!roleId) return;
  const role = await member.guild.roles.fetch(roleId);
  if (!isSafeAutoRole(role)) {
    throw new Error(`O cargo automático ${roleId} não é mais seguro ou gerenciável pelo bot.`);
  }
  await member.roles.add(role, "Cargo automático de entrada NineX");
  recordGatewayActivity({
    guildId: member.guild.id,
    actorId: member.client.user.id,
    actorTag: member.client.user.tag,
    targetId: member.id,
    targetTag: member.user.tag,
    action: "auto_role_add",
    reason: `Cargo automático atribuído: ${role.name}.`,
  });
  events.emit("update", { type: "member", action: "auto_role", memberId: member.id });
}

async function syncHoneypotNotice(guild, db, client) {
  const previousId = getSetting(db, guild.id, "honeypot_notice_id");
  const previousChannelId = getSetting(db, guild.id, "honeypot_notice_channel_id");
  if (previousId && previousChannelId) {
    try {
      const previousChannel = await guild.channels.fetch(previousChannelId);
      const previousMessage = previousChannel?.messages
        ? await previousChannel.messages.fetch(previousId)
        : null;
      if (previousMessage?.author.id === client.user.id) await previousMessage.delete();
    } catch (error) {
      if (error.code !== 10008 && error.code !== 10003) {
        throw new Error(`Não foi possível remover a mensagem antiga do honeypot: ${error.message}`, { cause: error });
      }
    }
  }
  saveSettings(db, guild.id, [["honeypot_notice_id", ""], ["honeypot_notice_channel_id", ""]]);
  if (getSetting(db, guild.id, "honeypot_enabled") !== "true") return;

  const channelId = getSetting(db, guild.id, "honeypot_channel_id");
  const content = getSetting(db, guild.id, "honeypot_message");
  if (!channelId || !content) throw new Error("O honeypot está ativo, mas falta canal ou mensagem.");
  const channel = await guild.channels.fetch(channelId);
  const botMember = guild.members.me || await guild.members.fetchMe();
  const requiredChannelPermissions = PermissionFlagsBits.ViewChannel
    | PermissionFlagsBits.SendMessages
    | PermissionFlagsBits.ManageMessages
    | PermissionFlagsBits.ReadMessageHistory;
  if (!channel || channel.guildId !== guild.id || !channel.isTextBased()
    || typeof channel.send !== "function"
    || !channel.permissionsFor(client.user)?.has(requiredChannelPermissions)
    || !botMember.permissions.has(PermissionFlagsBits.ModerateMembers)) {
    throw new Error("O canal do honeypot exige ver canal, ler histórico, enviar e gerenciar mensagens, além de permissão para aplicar timeout.");
  }
  const notice = await channel.send({ content, allowedMentions: { parse: [] } });
  saveSettings(db, guild.id, [
    ["honeypot_notice_id", notice.id],
    ["honeypot_notice_channel_id", channel.id],
  ]);
}

async function punishHoneypotMessage(message, events, db) {
  try {
    await message.delete();
  } catch (error) {
    console.error(`Falha ao apagar mensagem de honeypot ${message.id}:`, error);
  }
  const guild = message.guild;
  const actor = guild.members.me || await guild.members.fetchMe();
  let result;
  let actionError;
  try {
    result = await applyModeration({
      guild,
      actor,
      actorAccess: { rank: Number.MAX_SAFE_INTEGER, can: (permission) => permission === "moderation.timeout" },
      action: "timeout",
      targetId: message.author.id,
      durationMs: 3 * 24 * 60 * 60 * 1000,
      reason: "Mensagem enviada no canal honeypot. Timeout automático de 3 dias.",
    });
    events.emit("update", { type: "moderation", action: "timeout", targetId: message.author.id });
  } catch (error) {
    actionError = error;
  }

  try {
    await deleteHoneypotHistory(
      message.channel,
      getSetting(db, guild.id, "honeypot_notice_id"),
      message.author.id,
    );
  } catch (error) {
    console.error(`Falha ao limpar mensagens recentes do honeypot ${message.channel.id}:`, error);
  }
  if (actionError) throw actionError;
  return result;
}

async function applyMessageProtections(message, db, events, messageTimes, repeatedMessages, inFlight) {
  const guildId = message.guild.id;
  const key = `${guildId}:${message.author.id}`;
  if (inFlight.has(key)) return;
  const member = message.member || await message.guild.members.fetch(message.author.id);
  const excludedRoles = new Set(getSetting(db, guildId, "automod_exempt_role_ids").split(",").filter(Boolean));
  if (isAutomodExempt(member, excludedRoles)
    || getActorAccess(member, db, guildId).roleIds.length) return;
  const now = Date.now();
  let reason;
  let timeoutMinutes;
  if (getSetting(db, guildId, "mention_flood_enabled") === "true"
    && detectMentionFlood(message, Number(getSetting(db, guildId, "mention_flood_max")) || 5)) {
    timeoutMinutes = Number(getSetting(db, guildId, "mention_flood_timeout_minutes")) || 10;
    reason = `Anti-mention-flood automático: ${Number(getSetting(db, guildId, "mention_flood_max")) || 5} menções.`;
  } else if (getSetting(db, guildId, "anti_repeat_enabled") === "true"
    && detectRepeatedMessage(repeatedMessages, key, message.content, now,
      Number(getSetting(db, guildId, "anti_repeat_window_seconds")) || 10,
      Number(getSetting(db, guildId, "anti_repeat_count")) || 3)) {
    timeoutMinutes = Number(getSetting(db, guildId, "anti_repeat_timeout_minutes")) || 5;
    reason = `Anti-spam automático: mensagem repetida ${Number(getSetting(db, guildId, "anti_repeat_count")) || 3} vezes.`;
  } else if (getSetting(db, guildId, "anti_spam_enabled") === "true") {
    const limit = Number(getSetting(db, guildId, "anti_spam_max_messages")) || 6;
    const windowSeconds = Number(getSetting(db, guildId, "anti_spam_window_seconds")) || 5;
    if (!detectMessageBurst(messageTimes, key, now, windowSeconds, limit)) return;
    timeoutMinutes = Number(getSetting(db, guildId, "anti_spam_timeout_minutes")) || 5;
    reason = `Anti-spam automático: ${limit} mensagens em ${windowSeconds} segundos.`;
  } else return;

  inFlight.add(key);
  try {
    const actor = message.guild.members.me || await message.guild.members.fetchMe();
    const result = await applyModeration({
      guild: message.guild,
      actor,
      actorAccess: { rank: Number.MAX_SAFE_INTEGER, can: (permission) => permission === "moderation.timeout" },
      action: "timeout",
      targetId: member.id,
      durationMs: timeoutMinutes * 60_000,
      reason,
    });
    events.emit("update", { type: "moderation", action: "timeout", targetId: member.id });
    return result;
  } finally {
    inFlight.delete(key);
  }
}

async function trackTicketMessage(message, db, events) {
  const ticket = db.prepare(`
    SELECT id, requester_id, first_response_at FROM tickets
    WHERE guild_id = ? AND channel_id = ? AND status = 'open'
  `).get(message.guild.id, message.channel.id);
  if (!ticket) return;
  if (message.author.id === ticket.requester_id) {
    db.prepare(`
      UPDATE tickets SET last_member_message_at = datetime('now'), alert_sent_at = NULL,
        conversation_status = 'waiting_staff', updated_at = datetime('now') WHERE id = ?
    `).run(ticket.id);
  } else {
    db.prepare(`
      UPDATE tickets SET first_response_at = COALESCE(first_response_at, datetime('now')),
        last_staff_message_at = datetime('now'), alert_sent_at = NULL,
        conversation_status = 'waiting_member', updated_at = datetime('now') WHERE id = ?
    `).run(ticket.id);
    void message.guild.members.fetch(ticket.requester_id).then((member) => member.send({
      content: `A equipe respondeu ao seu atendimento #${ticket.id}.${process.env.PUBLIC_URL ? ` Acompanhe em ${new URL("/ticket", process.env.PUBLIC_URL).toString()}.` : ""}`,
      allowedMentions: { parse: [] },
    })).catch((error) => console.error(`Falha ao avisar o autor do atendimento #${ticket.id}:`, error));
  }
  if (message.author.id === ticket.requester_id) {
    void notifyStaff(message.guild, db,
      `Nova mensagem no atendimento #${ticket.id} enviada por ${message.author.tag} · ${ticket.subject}`)
      .catch((error) => console.error(`Falha ao notificar sobre o atendimento #${ticket.id}:`, error));
  }
  events.emit("update", { type: "ticket", id: ticket.id, operation: "message" });
}

async function processUnansweredTicketAlerts(guild, db) {
  const categories = getTicketCategories(db, guild.id);
  const fallbackMinutes = Number(getSetting(db, guild.id, "ticket_response_alert_minutes")) || 30;
  for (const category of categories) {
    const minutes = category.slaMinutes || fallbackMinutes;
    const overdue = db.prepare(`
      SELECT id, subject, requester_tag FROM tickets
      WHERE guild_id = ? AND category = ? AND status = 'open' AND conversation_status = 'waiting_staff'
        AND alert_sent_at IS NULL
        AND (first_response_at IS NULL
          OR COALESCE(last_member_message_at, created_at) > COALESCE(last_staff_message_at, first_response_at, ''))
        AND datetime(COALESCE(last_member_message_at, created_at)) <= datetime('now', ?)
      ORDER BY created_at LIMIT 20
    `).all(guild.id, category.id, `-${minutes} minutes`);
    for (const ticket of overdue) {
      if (!await notifyStaff(guild, db,
        `Atendimento #${ticket.id} (${category.name}) aguarda resposta há ${minutes}+ min · ${ticket.requester_tag} · ${ticket.subject}`)) continue;
      db.prepare("UPDATE tickets SET alert_sent_at = datetime('now') WHERE id = ? AND alert_sent_at IS NULL")
        .run(ticket.id);
    }
  }
}

async function restoreRaidLockdown(guild, db) {
  const restoreAt = Number(getSetting(db, guild.id, "raid_restore_at"));
  if (!restoreAt || restoreAt > Date.now()) return;
  const level = Number(getSetting(db, guild.id, "raid_restore_level"));
  if (Number.isInteger(level)) {
    await guild.edit({ verificationLevel: level, reason: "Fim da contenção temporária NineX anti-raid" });
  }
  saveSettings(db, guild.id, [["raid_restore_at", ""], ["raid_restore_level", ""]]);
  recordGatewayActivity({
    guildId: guild.id,
    actorId: "SYSTEM",
    actorTag: "NineX Anti-Raid",
    targetId: guild.id,
    targetTag: guild.name,
    action: "raid_lockdown_end",
    reason: "O nível de verificação temporário foi restaurado.",
  });
}

async function handleRaidJoin(member, db, events, joinTimes, alertedGuilds) {
  const guildId = member.guild.id;
  if (getSetting(db, guildId, "raid_enabled") !== "true") return;
  const threshold = Number(getSetting(db, guildId, "raid_join_threshold")) || 8;
  const windowSeconds = Number(getSetting(db, guildId, "raid_window_seconds")) || 10;
  if (!detectRaid(joinTimes, guildId, Date.now(), windowSeconds, threshold)) return;
  const previousAlert = alertedGuilds.get(guildId) || 0;
  if (Date.now() - previousAlert < windowSeconds * 1000) return;
  alertedGuilds.set(guildId, Date.now());
  let containment = "Somente alerta";
  if (getSetting(db, guildId, "raid_lockdown_enabled") === "true"
    && member.guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuild)
    && !Number(getSetting(db, guildId, "raid_restore_at"))) {
    const previousLevel = Number(member.guild.verificationLevel) || 0;
    if (previousLevel < 3) {
      try {
        await member.guild.edit({ verificationLevel: 3, reason: "Contenção temporária de entrada em massa NineX" });
        saveSettings(db, guildId, [
          ["raid_restore_level", String(previousLevel)],
          ["raid_restore_at", String(Date.now() + 10 * 60_000)],
        ]);
        containment = "Verificação elevada por 10 minutos";
        recordGatewayActivity({
          guildId,
          actorId: "SYSTEM",
          actorTag: "NineX Anti-Raid",
          targetId: guildId,
          targetTag: member.guild.name,
          action: "raid_lockdown_start",
          reason: containment,
        });
      } catch (error) {
        containment = "Falha ao elevar a verificação; revisar permissões do bot";
        console.error("Não foi possível aplicar contenção temporária anti-raid:", error);
      }
    }
  }
  await notifyStaff(member.guild, db,
    `Alerta anti-raid: ${threshold} entradas em ${windowSeconds}s. Contenção: ${containment}.`);
  events.emit("update", { type: "raid", action: "detected" });
}

async function processScheduledAnnouncements(client, db, guild, events) {
  const due = claimDueAnnouncements(db, guild.id);
  for (const announcement of due) {
    try {
      const channel = await guild.channels.fetch(announcement.channel_id);
      if (!channel?.isTextBased() || typeof channel.send !== "function"
        || !channel.permissionsFor(client.user)?.has(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages)) {
        throw new Error("O canal não está disponível para envio pelo bot.");
      }
      await channel.send({ content: announcement.content, allowedMentions: { parse: [] } });
      db.prepare(`
        UPDATE scheduled_announcements
        SET status = 'sent', sent_at = datetime('now'), error = NULL
        WHERE id = ? AND guild_id = ? AND status = 'sending'
      `).run(announcement.id, guild.id);
      recordGatewayActivity({
        guildId: guild.id,
        actorId: "SYSTEM",
        actorTag: "NineX Scheduler",
        targetId: channel.id,
        targetTag: `Canal #${channel.name}`,
        action: "scheduled_announcement",
        reason: `Anúncio agendado #${announcement.id} enviado.`,
      });
      events.emit("update", { type: "announcements", id: announcement.id, status: "sent" });
    } catch (error) {
      db.prepare(`
        UPDATE scheduled_announcements
        SET status = 'failed', error = ?
        WHERE id = ? AND guild_id = ? AND status = 'sending'
      `).run(String(error.message || error).slice(0, 1000), announcement.id, guild.id);
      console.error(`Falha ao enviar anúncio agendado #${announcement.id}:`, error);
      events.emit("update", { type: "announcements", id: announcement.id, status: "failed" });
    }
  }
}

async function processScheduledStreamRooms(db, guild, events) {
  if (!streamSettings(db, guild.id).enabled) return;
  const due = claimDueStreamSchedules(db, guild.id);
  for (const schedule of due) {
    recordGatewayActivity({
      guildId: guild.id,
      actorId: "SYSTEM",
      actorTag: "NineX Scheduler",
      targetId: schedule.roomId,
      targetTag: schedule.name,
      action: "stream_schedule_live",
      reason: `Sala agendada #${schedule.id} publicada.`,
    });
    try {
      await notifyStaff(guild, db, `A sala agendada "${schedule.name}" está disponível em /comunicacao.`);
    } catch (error) {
      console.error(`Falha ao notificar sobre a sala agendada #${schedule.id}:`, error);
    }
    events.emit("update", { type: "streams", action: "scheduled-live", roomId: schedule.roomId });
  }
}

async function startBot(client, { events, db }) {
  const messageTimes = new Map();
  const repeatedMessages = new Map();
  const joinTimes = new Map();
  const alertedGuilds = new Map();
  const moderationInFlight = new Set();
  const honeypotInFlight = new Set();
  let noticeSync = Promise.resolve();
  let schedulerRunning = false;
  const scheduleNoticeSync = (guild) => {
    noticeSync = noticeSync
      .then(() => syncHoneypotNotice(guild, db, client))
      .catch((error) => console.error("Falha ao sincronizar a mensagem do honeypot:", error));
    return noticeSync;
  };
  const runScheduler = async (guild) => {
    if (schedulerRunning) return;
    schedulerRunning = true;
    try {
      await processScheduledAnnouncements(client, db, guild, events);
      await processScheduledStreamRooms(db, guild, events);
      await processUnansweredTicketAlerts(guild, db);
      await restoreRaidLockdown(guild, db);
    } catch (error) {
      console.error("Falha ao processar tarefas agendadas do bot:", error);
    } finally {
      schedulerRunning = false;
    }
  };

  events.on("update", (update) => {
    if (update.type !== "honeypot-settings" || !client.isReady()) return;
    const guild = client.guilds.cache.get(process.env.DISCORD_GUILD_ID);
    if (guild) void scheduleNoticeSync(guild);
  });

  client.once("clientReady", async () => {
    try {
      console.log(`Bot conectado como ${client.user.tag}.`);
      const guild = await client.guilds.fetch(process.env.DISCORD_GUILD_ID);
      seedAutomationSettings(db, guild.id);
      await scheduleNoticeSync(guild);
      await registerCommands(guild);
      console.log(`Comandos slash sincronizados em ${guild.name}.`);
      void syncAllTicketChannels(guild, db)
        .then((count) => console.log(`Permissões somente leitura sincronizadas em ${count} canais de atendimento.`))
        .catch((error) => console.error("Falha ao sincronizar canais somente leitura de tickets existentes:", error));
      void runScheduler(guild);
      setInterval(() => { void runScheduler(guild); }, 30_000).unref();
      const closeExpiredTickets = () => {
        void processPendingTicketClosures(guild, db)
          .then((ticketIds) => ticketIds.forEach((id) =>
            events.emit("update", { type: "ticket", id, operation: "closed" })))
          .catch((error) => console.error("Falha ao finalizar atendimentos após a janela de avaliação:", error));
      };
      closeExpiredTickets();
      setInterval(closeExpiredTickets, 1000).unref();
      events.emit("update", { type: "bot", action: "ready" });
      events.emit("update", { type: "settings" });
      await restoreRaidLockdown(guild, db).catch((error) =>
        console.error("Falha ao restaurar contenção anti-raid pendente:", error));
      try {
        await guild.members.fetch({ withPresences: true });
        events.emit("update", { type: "presence", action: "sync" });
      } catch (error) {
        console.error("Falha ao sincronizar membros e presenças Discord:", error);
      }
    } catch (error) {
      console.error("Falha ao sincronizar comandos Discord:", error);
    }
  });
  client.on("shardDisconnect", () => {
    events.emit("update", { type: "bot", action: "disconnect" });
    const guild = client.guilds.cache.get(process.env.DISCORD_GUILD_ID);
    if (guild) void notifyStaff(guild, db, "Alerta: a conexão do bot com o Discord foi interrompida.")
      .catch((error) => console.error("Falha ao notificar desconexão do bot:", error));
  });
  client.on("shardResume", () => {
    events.emit("update", { type: "bot", action: "resume" });
    const guild = client.guilds.cache.get(process.env.DISCORD_GUILD_ID);
    if (guild) void notifyStaff(guild, db, "A conexão do bot com o Discord foi restabelecida.")
      .catch((error) => console.error("Falha ao notificar reconexão do bot:", error));
  });
  client.on("presenceUpdate", (_before, presence) => {
    if (presence?.guild?.id === process.env.DISCORD_GUILD_ID) {
      events.emit("update", { type: "presence", action: "update" });
    }
  });

  client.on("guildMemberAdd", (guildMember) => {
    void handleRaidJoin(guildMember, db, events, joinTimes, alertedGuilds)
      .catch((error) => console.error("Falha ao avaliar entrada em massa anti-raid:", error));
    recordGatewayActivity({ guildId: guildMember.guild.id, actorId: "SYSTEM", actorTag: "Discord",
      targetId: guildMember.id, targetTag: guildMember.user.tag, action: "member_join", reason: "Entrada no servidor" });
    events.emit("update", { type: "member", action: "join", memberId: guildMember.id });
    void sendMemberAutomation(db, guildMember, "welcome", true)
      .catch((error) => console.error("Falha ao enviar mensagem automática de boas-vindas:", error));
    void sendMemberLog(db, guildMember, "join")
      .catch((error) => console.error("Falha ao registrar entrada no canal de auditoria:", error));
    void assignAutomaticRole(db, guildMember, events)
      .catch((error) => console.error("Falha ao atribuir cargo automático:", error));
  });
  client.on("guildMemberRemove", (guildMember) => {
    recordGatewayActivity({ guildId: guildMember.guild.id, actorId: "SYSTEM", actorTag: "Discord",
      targetId: guildMember.id, targetTag: guildMember.user.tag, action: "member_leave", reason: "Saída do servidor" });
    events.emit("update", { type: "member", action: "leave", memberId: guildMember.id });
    void sendMemberAutomation(db, guildMember, "farewell", false)
      .catch((error) => console.error("Falha ao enviar mensagem de despedida:", error));
    void sendMemberLog(db, guildMember, "leave")
      .catch((error) => console.error("Falha ao registrar saída no canal de auditoria:", error));
  });
  client.on("messageCreate", (message) => {
    if (!message.guild || message.author.bot || message.guild.id !== process.env.DISCORD_GUILD_ID) return;
    void trackTicketMessage(message, db, events)
      .catch((error) => console.error("Falha ao atualizar atividade de ticket:", error));
    const honeypotEnabled = getSetting(db, message.guild.id, "honeypot_enabled") === "true";
    const honeypotChannelId = getSetting(db, message.guild.id, "honeypot_channel_id");
    if (honeypotEnabled && message.channel.id === honeypotChannelId) {
      if (honeypotInFlight.has(message.author.id)) {
        void message.delete()
          .catch((error) => console.error(`Falha ao apagar mensagem adicional do honeypot ${message.id}:`, error));
        return;
      }
      honeypotInFlight.add(message.author.id);
      void punishHoneypotMessage(message, events, db)
        .catch((error) => console.error(`Falha ao aplicar ação do honeypot para ${message.author.id}:`, error))
        .finally(() => honeypotInFlight.delete(message.author.id));
      return;
    }
    void applyMessageProtections(message, db, events, messageTimes, repeatedMessages, moderationInFlight)
      .catch((error) => console.error(`Falha na automação anti-spam para ${message.author.id}:`, error));
  });
  setInterval(() => {
    const cutoff = Date.now() - 60_000;
    for (const [key, timestamps] of messageTimes) {
      const recent = timestamps.filter((timestamp) => timestamp > cutoff);
      if (recent.length) messageTimes.set(key, recent);
      else messageTimes.delete(key);
    }
    for (const [key, entries] of repeatedMessages) {
      const recent = entries.filter((entry) => entry.timestamp > cutoff);
      if (recent.length) repeatedMessages.set(key, recent);
      else repeatedMessages.delete(key);
    }
    for (const [guildId, timestamps] of joinTimes) {
      const recent = timestamps.filter((timestamp) => timestamp > cutoff);
      if (recent.length) joinTimes.set(guildId, recent);
      else joinTimes.delete(guildId);
    }
  }, 60_000).unref();
  client.on("guildMemberUpdate", async (before, after) => {
    const previousTimeout = before.communicationDisabledUntilTimestamp;
    const currentTimeout = after.communicationDisabledUntilTimestamp;
    if (previousTimeout && !currentTimeout
      && !isTimeoutRemovalBeingRecorded(after.guild.id, after.id)) {
      const expiredNaturally = previousTimeout <= Date.now();
      recordGatewayActivity({
        guildId: after.guild.id,
        actorId: "SYSTEM",
        actorTag: "Discord",
        targetId: after.id,
        targetTag: after.user.tag,
        action: expiredNaturally ? "timeout_expired" : "timeout_removed_external",
        reason: expiredNaturally
          ? "O timeout terminou conforme o prazo configurado."
          : "O timeout foi removido fora dos fluxos auditados do NineX.",
      });
      events.emit("update", { type: "moderation", action: "timeout-expired", targetId: after.id });
    }
    const added = after.roles.cache.filter((role) => !before.roles.cache.has(role.id)).map((role) => role.name);
    const removed = before.roles.cache.filter((role) => !after.roles.cache.has(role.id)).map((role) => role.name);
    if (!added.length && !removed.length) return;
    const reason = [
      added.length ? `Cargos adicionados: ${added.join(", ")}` : "",
      removed.length ? `Cargos removidos: ${removed.join(", ")}` : "",
    ].filter(Boolean).join(" · ");
    let actorId = "SYSTEM";
    let actorTag = "Discord (responsável não identificado)";
    try {
      const audit = await after.guild.fetchAuditLogs({ type: AuditLogEvent.MemberRoleUpdate, limit: 5 });
      const entry = audit.entries.find((item) =>
        item.target?.id === after.id && Date.now() - item.createdTimestamp < 15_000);
      if (entry?.executor) {
        actorId = entry.executor.id;
        actorTag = entry.executor.tag;
      }
    } catch (error) {
      console.error("Não foi possível identificar o responsável pela alteração de cargos:", error);
    }
    recordGatewayActivity({ guildId: after.guild.id, actorId, actorTag, targetId: after.id,
      targetTag: after.user.tag, action: "role_change", reason });
    events.emit("update", { type: "member", action: "role_change", memberId: after.id });
  });

  client.on("interactionCreate", async (interaction) => {
    if (interaction.isButton() && interaction.customId.startsWith("ticket:rate:")) {
      try {
        const [, , rawTicketId, rawRating] = interaction.customId.split(":");
        const ticketId = Number(rawTicketId);
        const rating = Number(rawRating);
        const ticket = Number.isSafeInteger(ticketId)
          ? db.prepare("SELECT * FROM tickets WHERE id = ? AND requester_id = ?")
            .get(ticketId, interaction.user.id)
          : null;
        if (!ticket || ticket.guild_id !== process.env.DISCORD_GUILD_ID
          || (interaction.guildId && ticket.guild_id !== interaction.guildId)) {
          return interaction.reply({ content: "Somente quem abriu o atendimento pode avaliá-lo.", ephemeral: interaction.inGuild() });
        }
        if (ticket.status !== "open" || ticket.conversation_status !== "resolved"
          || !ticket.rating_deadline || !Number.isInteger(rating) || rating < 1 || rating > 5) {
          return interaction.reply({ content: "Esta avaliação não está disponível.", ephemeral: interaction.inGuild() });
        }
        const result = db.prepare(`
          UPDATE tickets SET rating = ?, updated_at = datetime('now')
          WHERE id = ? AND requester_id = ? AND status = 'open' AND conversation_status = 'resolved'
            AND rating_deadline > datetime('now') AND rating IS NULL
        `).run(rating, ticket.id, interaction.user.id);
        await interaction.deferUpdate();
        await interaction.message.edit({
          content: result.changes
            ? `Obrigado por avaliar o atendimento #${ticket.id}: ${rating}/5.`
            : "O prazo expirou ou este atendimento já foi avaliado.",
          components: [ticketRatingControls(ticket.id, true)],
        });
        if (result.changes) {
          recordActivity({
            guildId: ticket.guild_id,
            actorId: interaction.user.id,
            actorTag: interaction.user.tag,
            targetId: ticket.requester_id,
            targetTag: `Atendimento #${ticket.id} · ${ticket.subject}`,
            action: "ticket_rating",
            reason: `Avaliação do atendimento: ${rating}/5.`,
          });
          events.emit("update", { type: "ticket", id: ticket.id, operation: "rating" });
        }
      } catch (error) {
        console.error("Falha ao registrar avaliação de atendimento:", error);
        if (!interaction.deferred && !interaction.replied) {
          await interaction.reply({ content: "Não foi possível registrar a avaliação.", ephemeral: interaction.inGuild() });
        }
      }
      return;
    }
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID) return;
    if (interaction.isButton() && interaction.customId.startsWith("ticket:")) {
      try {
        await interaction.deferReply({ ephemeral: true });
        const [, action, rawTicketId] = interaction.customId.split(":");
        const ticketId = Number(rawTicketId);
        const ticket = Number.isSafeInteger(ticketId)
          ? db.prepare("SELECT * FROM tickets WHERE id = ? AND guild_id = ?").get(ticketId, interaction.guildId)
          : null;
        if (!ticket) return interaction.editReply("Atendimento não encontrado.");
        if (action !== "close" || ticket.status !== "open") {
          return interaction.editReply("Este atendimento já está encerrado.");
        }
        const actor = await interaction.guild.members.fetch({ user: interaction.user.id, force: true });
        const access = getActorAccess(actor, db, interaction.guildId);
        if (ticket.requester_id !== interaction.user.id && !access.can("tickets.manage")) {
          return interaction.editReply("Você não pode encerrar este atendimento.");
        }
        const result = await setTicketStatus({
          guild: interaction.guild,
          ticket,
          status: "resolved",
          db,
          actor: interaction.user,
        });
        events.emit("update", { type: "ticket", id: ticket.id, operation: "close" });
        return interaction.editReply(result.ratingDmSent
          ? `Atendimento #${ticket.id} encerrado. A avaliação foi enviada por DM e ficará disponível por 30 segundos.`
          : `O encerramento do atendimento #${ticket.id} foi iniciado, mas não foi possível enviar a avaliação por DM. Verifique se as mensagens diretas estão habilitadas.`);
      } catch (error) {
        console.error("Falha ao processar componente de atendimento:", error);
        if (interaction.deferred || interaction.replied) {
          return interaction.editReply(error.message || "Não foi possível concluir esta ação.");
        }
        return interaction.reply({ content: error.message || "Não foi possível concluir esta ação.", ephemeral: true });
      }
    }
    if (!interaction.isChatInputCommand()) return;
    try {
      await interaction.deferReply({ ephemeral: true });
    } catch (error) {
      console.error(`Falha ao responder ao comando /${interaction.commandName}:`, error);
      return;
    }

    try {
      const guild = interaction.guild;
      const actor = await guild.members.fetch({ user: interaction.user.id, force: true });
      const access = getActorAccess(actor, db, guild.id);
      const command = interaction.commandName;
      const requiredPermission = {
        ban: "moderation.ban",
        unban: "moderation.ban",
        kick: "moderation.kick",
        timeout: "moderation.timeout",
        untimeout: "moderation.timeout",
        warn: "moderation.warn",
        warnings: "history.read",
        history: "history.read",
        case: "history.read",
        modlogs: "logs.read",
        userinfo: "members.read",
        staff: "staff.read",
        "ticket-open": null,
        "ticket-portal": null,
        "ticket-close": null,
        "ticket-add": "tickets.manage",
        "ticket-status": "tickets.manage",
        "ticket-route": "tickets.manage",
        appeal: null,
        report: null,
      }[command];
      if (requiredPermission && !access.can(requiredPermission)) {
        return interaction.editReply("Seu cargo não tem permissão para este comando.");
      }

      if (command === "appeal") {
        const appealUrl = process.env.PUBLIC_URL ? new URL("/appeal", process.env.PUBLIC_URL).toString() : "URL do site não configurada.";
        return interaction.editReply(`Use a página segura para consultar e contestar suas punições: ${appealUrl}`);
      }

      if (command === "report") {
        const reportUrl = process.env.PUBLIC_URL ? new URL("/report", process.env.PUBLIC_URL).toString() : "URL do site não configurada.";
        return interaction.editReply(`Use este formulário seguro para enviar uma denúncia privada à equipe: ${reportUrl}`);
      }

      if (["ban", "kick", "timeout", "untimeout", "warn"].includes(command)) {
        const target = interaction.options.getUser("membro", true);
        const targetMember = command === "ban"
          ? await guild.members.fetch(target.id).catch(() => null)
          : await guild.members.fetch(target.id).catch(() => null);
        const denied = hierarchyError(actor, access, requiredPermission, targetMember, db, guild.id);
        if (denied) return interaction.editReply(denied);
        const action = command === "untimeout" ? "untimeout" : command;
        const result = await applyModeration({
          guild,
          actor,
          actorAccess: access,
          action,
          targetId: target.id,
          reason: interaction.options.getString("motivo", true),
          durationMs: command === "timeout" ? interaction.options.getInteger("minutos", true) * 60_000 : undefined,
          evidenceUrl: interaction.options.getString("evidencia") || "",
        });
        events.emit("update", { type: "moderation", action, targetId: target.id });
        return interaction.editReply(`${result.action === "warn" ? "Advertência registrada" : "Ação concluída"} para ${result.targetTag}. Registro #${result.id}.`);
      }

      if (command === "unban") {
        const result = await applyModeration({
          guild, actor, actorAccess: access, action: "unban",
          targetId: interaction.options.getString("usuario_id", true),
          reason: interaction.options.getString("motivo", true),
          evidenceUrl: interaction.options.getString("evidencia") || "",
        });
        events.emit("update", { type: "moderation", action: "unban", targetId: result.targetId });
        return interaction.editReply(`Desbanimento concluído. Registro #${result.id}.`);
      }

      if (command === "warnings" || command === "history") {
        const targetId = interaction.options.getString("usuario_id", true);
        if (!/^\d{17,20}$/.test(targetId)) return interaction.editReply("Informe um ID de usuário Discord válido.");
        const rows = command === "warnings"
          ? db.prepare(`SELECT a.id, a.reason, a.created_at FROM moderation_actions a
              WHERE a.guild_id = ? AND a.target_id = ? AND a.action = 'warn'
                AND NOT EXISTS (SELECT 1 FROM moderation_actions u WHERE u.related_id = a.id AND u.action = 'unwarn')
              ORDER BY a.id DESC LIMIT 10`).all(guild.id, targetId)
          : db.prepare(`SELECT id, action, reason, created_at FROM moderation_actions
              WHERE guild_id = ? AND target_id = ? ORDER BY id DESC LIMIT 10`).all(guild.id, targetId);
        const embed = new EmbedBuilder().setColor(0x8b5cf6)
          .setTitle(command === "warnings" ? `Advertências · ${targetId}` : `Histórico · ${targetId}`)
          .setDescription(rows.length
            ? rows.map((row) => `**#${row.id} · ${row.action || "warn"}** — ${row.reason.slice(0, 180)}\n<t:${Math.floor(new Date(row.created_at + "Z").getTime() / 1000)}:R>`).join("\n\n")
            : "Nenhum registro encontrado.");
        return interaction.editReply({ embeds: [embed] });
      }

      if (command === "case") {
        const caseId = interaction.options.getInteger("id", true);
        const row = db.prepare(`SELECT id, actor_tag, target_tag, target_id, action, reason, duration_ms, evidence_url, created_at
          FROM moderation_actions WHERE guild_id = ? AND id = ?`).get(guild.id, caseId);
        if (!row) return interaction.editReply("Registro de moderação não encontrado.");
        const embed = new EmbedBuilder().setColor(0x8b5cf6)
          .setTitle(`Registro de moderação #${row.id}`)
          .addFields(
            { name: "Ação", value: row.action, inline: true },
            { name: "Responsável", value: row.actor_tag, inline: true },
            { name: "Usuário", value: `${row.target_tag} (${row.target_id})` },
            { name: "Motivo", value: row.reason.slice(0, 1000) },
            ...(row.evidence_url ? [{ name: "Evidência", value: row.evidence_url }] : []),
            ...(row.duration_ms ? [{ name: "Duração", value: `${Math.round(row.duration_ms / 60_000)} minutos`, inline: true }] : []),
            { name: "Data", value: `<t:${Math.floor(new Date(`${row.created_at}Z`).getTime() / 1000)}:F>` },
          );
        return interaction.editReply({ embeds: [embed] });
      }

      if (command === "modlogs") {
        const targetId = interaction.options.getString("usuario_id");
        if (targetId && !/^\d{17,20}$/.test(targetId)) {
          return interaction.editReply("Informe um ID de usuário Discord válido.");
        }
        const rows = db.prepare(`SELECT id, actor_tag, target_tag, target_id, action, reason, created_at FROM (
            SELECT id, actor_tag, target_tag, target_id, action, reason, created_at FROM moderation_actions WHERE guild_id = ?
            UNION ALL
            SELECT id, actor_tag, target_tag, target_id, action, reason, created_at FROM activity_events WHERE guild_id = ?
          ) WHERE (? IS NULL OR target_id = ?) ORDER BY created_at DESC LIMIT 10`)
          .all(guild.id, guild.id, targetId, targetId);
        const embed = new EmbedBuilder().setColor(0x8b5cf6)
          .setTitle(targetId ? `Atividade recente · ${targetId}` : "Atividade recente do servidor")
          .setDescription(rows.length
            ? rows.map((row) => `**${row.action}** · ${row.target_tag} · por ${row.actor_tag}\n${row.reason.slice(0, 140)} · <t:${Math.floor(new Date(`${row.created_at}Z`).getTime() / 1000)}:R>`).join("\n\n")
            : "Nenhuma atividade encontrada.");
        return interaction.editReply({ embeds: [embed] });
      }

      if (command === "userinfo") {
        const user = interaction.options.getUser("membro", true);
        const target = await guild.members.fetch(user.id).catch(() => null);
        if (!target) return interaction.editReply("Membro não encontrado neste servidor.");
        const embed = new EmbedBuilder().setColor(0x8b5cf6)
          .setTitle(target.user.globalName || target.user.username)
          .setThumbnail(target.user.displayAvatarURL({ size: 128 }))
          .addFields(
            { name: "ID", value: target.id, inline: true },
            { name: "Conta criada", value: `<t:${Math.floor(target.user.createdTimestamp / 1000)}:D>`, inline: true },
            { name: "Entrou no servidor", value: target.joinedTimestamp ? `<t:${Math.floor(target.joinedTimestamp / 1000)}:D>` : "—", inline: true },
            { name: "Cargos", value: target.roles.cache.filter((role) => role.id !== guild.id).map((role) => role.name).join(", ") || "Nenhum" },
          );
        return interaction.editReply({ embeds: [embed] });
      }

      if (command === "staff") {
        const roleIds = Object.keys(configuredRoles());
        const lines = roleIds.map((id) => {
          const role = guild.roles.cache.get(id);
          const members = guild.members.cache.filter((item) => item.roles.cache.has(id)).size;
          return role ? `**${role.name}** · ${members} integrante(s)` : null;
        }).filter(Boolean);
        return interaction.editReply(lines.join("\n") || "Nenhum cargo staff configurado.");
      }

      if (command === "ticket-open") {
        const subject = interaction.options.getString("assunto", true).trim();
        const ticket = await openTicket({
          guild,
          requester: interaction.user,
          subject,
          description: interaction.options.getString("detalhes") || "",
          categoryId: interaction.options.getString("categoria") || "support",
          priority: interaction.options.getString("prioridade") || "normal",
          db,
        });
        if (ticket.existing) {
          return interaction.editReply(`Você já tem o atendimento aberto em <#${ticket.channel.id}>.`);
        }
        void notifyStaff(guild, db, `Novo atendimento #${ticket.id} · ${interaction.user.tag} · ${subject}`)
          .catch((error) => console.error(`Falha ao notificar sobre o atendimento #${ticket.id}:`, error));
        events.emit("update", { type: "ticket", id: ticket.id, operation: "open" });
        return interaction.editReply(`Atendimento **#${ticket.id}** criado: <#${ticket.channel.id}>. Somente você e a equipe autorizada podem ver o canal.`);
      }

      if (command === "ticket-portal") {
        const url = process.env.PUBLIC_URL ? new URL("/ticket", process.env.PUBLIC_URL).toString() : "URL do portal não configurada.";
        return interaction.editReply(`Abra e acompanhe seus atendimentos pelo portal seguro: ${url}`);
      }

      if (command === "ticket-close") {
        const ticketId = interaction.options.getInteger("id");
        if (ticketId && !access.can("tickets.manage")) {
          return interaction.editReply("Somente a equipe autorizada pode encerrar um atendimento pelo ID.");
        }
        const ticket = ticketId
          ? db.prepare("SELECT * FROM tickets WHERE id = ? AND guild_id = ?").get(ticketId, guild.id)
          : db.prepare("SELECT * FROM tickets WHERE channel_id = ? AND guild_id = ? AND status = 'open'")
            .get(interaction.channelId, guild.id);
        if (!ticket || ticket.status === "closed") return interaction.editReply("Atendimento não encontrado ou já encerrado.");
        if (!access.can("tickets.manage") && ticket.requester_id !== interaction.user.id) {
          return interaction.editReply("Você só pode encerrar o atendimento que abriu.");
        }
        await setTicketStatus({ guild, ticket, status: "resolved", db, actor: interaction.user });
        events.emit("update", { type: "ticket", id: ticket.id, operation: "close" });
        return interaction.editReply(`Atendimento #${ticket.id} encerrado.`);
      }

      if (command === "ticket-status") {
        const ticket = db.prepare("SELECT * FROM tickets WHERE channel_id = ? AND guild_id = ?")
          .get(interaction.channelId, guild.id);
        if (!ticket) return interaction.editReply("Use este comando dentro do canal de um atendimento.");
        const status = interaction.options.getString("estado", true);
        await setTicketStatus({ guild, ticket, status, db, actor: interaction.user });
        events.emit("update", { type: "ticket", id: ticket.id, operation: "status" });
        return interaction.editReply(`Estado do atendimento #${ticket.id} atualizado.`);
      }

      if (command === "ticket-route") {
        const ticket = db.prepare("SELECT * FROM tickets WHERE channel_id = ? AND guild_id = ?")
          .get(interaction.channelId, guild.id);
        if (!ticket) return interaction.editReply("Use este comando dentro do canal de um atendimento.");
        if (ticket.status !== "open") return interaction.editReply("Reabra o atendimento antes de encaminhá-lo.");
        const categoryId = interaction.options.getString("categoria", true);
        const category = await routeTicketChannel(guild, ticket, categoryId, db);
        db.prepare("UPDATE tickets SET category = ?, updated_at = datetime('now') WHERE id = ?")
          .run(category.id, ticket.id);
        recordActivity({
          guildId: guild.id,
          actorId: interaction.user.id,
          actorTag: interaction.user.tag,
          targetId: ticket.requester_id,
          targetTag: `Atendimento #${ticket.id} · ${ticket.subject}`,
          action: "ticket_route",
          reason: `Encaminhado para a categoria ${category.name}.`,
        });
        await postTicketChannelEvent(guild, ticket, interaction.user, "Atendimento encaminhado",
          `Categoria: ${category.name}.`);
        events.emit("update", { type: "ticket", id: ticket.id, operation: "route" });
        return interaction.editReply(`Atendimento #${ticket.id} encaminhado para **${category.name}**.`);
      }

      if (command === "ticket-add") {
        const ticket = db.prepare("SELECT * FROM tickets WHERE channel_id = ? AND guild_id = ? AND status = 'open'")
          .get(interaction.channelId, guild.id);
        if (!ticket) return interaction.editReply("Use este comando dentro do canal de um atendimento aberto.");
        const user = interaction.options.getUser("membro", true);
        const member = await addTicketParticipant(guild, ticket, user.id);
        recordActivity({
          guildId: guild.id,
          actorId: interaction.user.id,
          actorTag: interaction.user.tag,
          targetId: member.id,
          targetTag: member.user.tag,
          action: "ticket_participant_add",
          reason: `Adicionado ao atendimento #${ticket.id}.`,
        });
        await postTicketChannelEvent(guild, ticket, interaction.user, "Participante adicionado",
          `${member.user.tag} recebeu acesso de leitura ao canal.`);
        events.emit("update", { type: "ticket", id: ticket.id, operation: "participant_add" });
        return interaction.editReply(`${member.user.tag} agora pode acessar este atendimento.`);
      }
    } catch (error) {
      console.error(`Falha no comando /${interaction.commandName}:`, error);
      return interaction.editReply(error.message || "Não foi possível concluir o comando.");
    }
    return interaction.editReply("Comando não reconhecido.");
  });

  await client.login(process.env.DISCORD_BOT_TOKEN);
}

module.exports = { startBot };
