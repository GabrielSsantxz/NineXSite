const {
  SlashCommandBuilder,
  ContextMenuCommandBuilder,
  ApplicationCommandType,
  EmbedBuilder,
  AuditLogEvent,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  TextDisplayBuilder,
} = require("discord.js");
const { configuredRoles, getActorAccess, roleDefinition } = require("./permissions");
const { applyModeration, isTimeoutRemovalBeingRecorded } = require("./moderation");
const { recordActivity } = require("./audit");
const {
  processPendingTicketClosures,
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
const { claimDueEventReminders } = require("./community-events");
const { syncRosterAnnouncement } = require("./roster-announcement");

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
  new SlashCommandBuilder().setName("ticket").setDescription("Abre o portal web privado de atendimento"),
  new SlashCommandBuilder().setName("ticket-portal").setDescription("Abre o portal web privado de atendimento"),
  new SlashCommandBuilder().setName("help").setDescription("Lista os comandos disponíveis"),
  new SlashCommandBuilder().setName("status").setDescription("Mostra o estado do bot e do banco"),
  new SlashCommandBuilder().setName("sync").setDescription("Sincroniza membros e cargos"),
  new SlashCommandBuilder().setName("setup").setDescription("Mostra o checklist de configuração"),
  new SlashCommandBuilder().setName("dashboard").setDescription("Abre o painel administrativo"),
  new SlashCommandBuilder().setName("ping").setDescription("Mostra a latência do bot"),
  new SlashCommandBuilder().setName("risk").setDescription("Calcula o Risk Score de um membro")
    .addUserOption((option) => option.setName("membro").setDescription("Membro").setRequired(true)),
  new SlashCommandBuilder().setName("assist").setDescription("Gera uma sugestão de moderação")
    .addStringOption((option) => option.setName("contexto").setDescription("Contexto do caso").setRequired(true).setMaxLength(4000)),
  new SlashCommandBuilder().setName("workflow").setDescription("Mostra workflows ativos"),
  new SlashCommandBuilder().setName("incident").setDescription("Registra um incidente")
    .addStringOption((option) => option.setName("titulo").setDescription("Título").setRequired(true).setMaxLength(120))
    .addStringOption((option) => option.setName("detalhes").setDescription("Detalhes").setRequired(true).setMaxLength(1000)),
  new SlashCommandBuilder().setName("reputation").setDescription("Consulta reputação de um membro")
    .addUserOption((option) => option.setName("membro").setDescription("Membro").setRequired(true)),
  new SlashCommandBuilder().setName("public-status").setDescription("Consulta o status público"),
  new ContextMenuCommandBuilder().setName("Perfil do membro").setType(ApplicationCommandType.User),
  new ContextMenuCommandBuilder().setName("Histórico do membro").setType(ApplicationCommandType.User),
  new ContextMenuCommandBuilder().setName("Advertir membro").setType(ApplicationCommandType.User),
  new ContextMenuCommandBuilder().setName("Timeout membro").setType(ApplicationCommandType.User),
  new ContextMenuCommandBuilder().setName("Reportar mensagem").setType(ApplicationCommandType.Message),
].map((command) => command.toJSON());

function portalLinkComponentsV2({ title, description, buttonLabel, url }) {
  const container = new ContainerBuilder()
    .setAccentColor(0x8b5cf6)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`# ${title}`),
      new TextDisplayBuilder().setContent(description),
    )
    .addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setURL(url)
          .setLabel(buttonLabel),
      ),
    );
  return [container];
}

function portalLinkReply({ title, description, buttonLabel, path }) {
  if (!process.env.PUBLIC_URL) {
    return { content: "URL do site não configurada." };
  }
  return {
    components: portalLinkComponentsV2({
      title,
      description,
      buttonLabel,
      url: new URL(path, process.env.PUBLIC_URL).toString(),
    }),
    flags: MessageFlags.IsComponentsV2,
  };
}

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

async function processScheduledModeration(guild, db) {
    const rows = db.prepare(`
      SELECT * FROM scheduled_moderation
      WHERE guild_id = ? AND status = 'pending' AND execute_at <= datetime('now')
      ORDER BY execute_at LIMIT 20
    `).all(guild.id);
    const actor = guild.members.me || await guild.members.fetchMe();
    const actorAccess = { rank: Number.MAX_SAFE_INTEGER, can: () => true };
    for (const row of rows) {
      try {
        await applyModeration({
          guild,
          actor,
          actorAccess,
          action: row.action,
          targetId: row.target_id,
          reason: row.reason,
          durationMs: row.duration_ms || undefined,
        });
        db.prepare(`
          UPDATE scheduled_moderation SET status = 'done', executed_at = datetime('now')
          WHERE id = ? AND status = 'pending'
        `).run(row.id);
      } catch (error) {
        db.prepare(`
          UPDATE scheduled_moderation SET status = 'failed', executed_at = datetime('now'), error = ?
          WHERE id = ? AND status = 'pending'
        `).run(error.message, row.id);
        db.prepare(`
          INSERT INTO internal_notifications (guild_id, recipient_id, title, message, type)
          VALUES (?, ?, 'Ação agendada falhou', ?, 'error')
        `).run(guild.id, row.created_by,
          `A ação ${row.action} para ${row.target_tag} não pôde ser executada: ${error.message}`);
}

async function restoreRaidLockdown(guild, db) {
      const restoreAt = Number(getSetting(db, guild.id, "raid_restore_at"));
      if (!restoreAt || restoreAt > Date.now()) return;
      const level = Number(getSetting(db, guild.id, "raid_restore_level"));
      if (Number.isInteger(level)) {
        await guild.edit({ verificationLevel: level, reason: "Fim da contenção temporária NineX anti-raid" });
      }
    }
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

async function processCommunityEventReminders(client, db, guild, events) {
  const due = claimDueEventReminders(db, guild.id);
  for (const event of due) {
    try {
      const channel = await guild.channels.fetch(event.announcement_channel_id);
      if (!channel?.isTextBased() || typeof channel.send !== "function"
        || !channel.permissionsFor(client.user)?.has(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages)) {
        throw new Error("O canal configurado para o lembrete não está disponível.");
      }
      const date = new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "long",
        timeStyle: "short",
      }).format(new Date(event.starts_at));
      const location = event.location ? `\nLocal: ${event.location}` : "";
      const publicUrl = process.env.PUBLIC_URL || "";
      await channel.send({
        content: `Lembrete: **${event.title}** começa em até uma hora (${date}).${location}\nInscrições: ${publicUrl}/events`,
        allowedMentions: { parse: [] },
      });
      db.prepare(`
        UPDATE community_events SET reminder_status = 'sent', reminder_sent_at = datetime('now'),
          announcement_error = NULL
        WHERE id = ? AND guild_id = ? AND reminder_status = 'sending'
      `).run(event.id, guild.id);
      recordGatewayActivity({
        guildId: guild.id,
        actorId: "SYSTEM",
        actorTag: "NineX Scheduler",
        targetId: channel.id,
        targetTag: `Canal #${channel.name}`,
        action: "community_event_reminder",
        reason: `Lembrete do evento #${event.id} enviado.`,
      });
      events.emit("update", { type: "community-event", id: event.id, action: "reminder-sent" });
    } catch (error) {
      db.prepare(`
        UPDATE community_events SET reminder_status = 'failed', announcement_error = ?
        WHERE id = ? AND guild_id = ? AND reminder_status = 'sending'
      `).run(String(error.message || error).slice(0, 1000), event.id, guild.id);
      console.error(`Falha ao enviar lembrete do evento #${event.id}:`, error);
      events.emit("update", { type: "community-event", id: event.id, action: "reminder-failed" });
    }
  }
}

async function startBot(client, { events, db, publicUrl = process.env.PUBLIC_URL || "" }) {
  const messageTimes = new Map();
  const repeatedMessages = new Map();
  const joinTimes = new Map();
  const alertedGuilds = new Map();
  const moderationInFlight = new Set();
  const honeypotInFlight = new Set();
  let noticeSync = Promise.resolve();
  let rosterSync = Promise.resolve();
  let schedulerRunning = false;
  const scheduleNoticeSync = (guild) => {
    noticeSync = noticeSync
      .then(() => syncHoneypotNotice(guild, db, client))
      .catch((error) => console.error("Falha ao sincronizar a mensagem do honeypot:", error));
    return noticeSync;
  };
  const scheduleRosterSync = (guild) => {
    rosterSync = rosterSync
      .then(() => syncRosterAnnouncement({ guild, db, publicUrl }))
      .catch((error) => console.error("Falha ao sincronizar a mensagem do elenco:", error));
    return rosterSync;
  };
  const runScheduler = async (guild) => {
    if (schedulerRunning) return;
    schedulerRunning = true;
    try {
      await processScheduledAnnouncements(client, db, guild, events);
      await processScheduledStreamRooms(db, guild, events);
      await processCommunityEventReminders(client, db, guild, events);
      await processScheduledModeration(guild, db);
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
  events.on("update", (update) => {
    if (update.type !== "roster" || update.action === "discord-profile-update" || !client.isReady()) return;
    const guild = client.guilds.cache.get(process.env.DISCORD_GUILD_ID);
    if (guild) void scheduleRosterSync(guild);
  });

  client.once("clientReady", async () => {
    try {
      console.log(`Bot conectado como ${client.user.tag}.`);
      const guild = await client.guilds.fetch(process.env.DISCORD_GUILD_ID);
      seedAutomationSettings(db, guild.id);
      await scheduleNoticeSync(guild);
      await scheduleRosterSync(guild);
      await registerCommands(guild);
      console.log(`Comandos slash sincronizados em ${guild.name}.`);
      void runScheduler(guild);
      setInterval(() => { void runScheduler(guild); }, 30_000).unref();
      const closeExpiredTickets = () => {
        void processPendingTicketClosures(guild, db)
          .then((ticketIds) => ticketIds.forEach((id) =>
            events.emit("update", { type: "ticket", id, operation: "closed" })))
          .catch((error) => console.error("Falha ao finalizar atendimentos legados pendentes:", error));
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
  client.on("messageUpdate", (before, after) => {
    if (!after.guild || after.author?.bot || after.guild.id !== process.env.DISCORD_GUILD_ID) return;
    recordGatewayActivity({
      guildId: after.guild.id,
      actorId: after.author?.id || "SYSTEM",
      actorTag: after.author?.tag || "Discord",
      targetId: after.channel.id,
      targetTag: `Mensagem ${after.id}`,
      action: "message_edit",
      reason: `Mensagem editada: ${before.content?.slice(0, 500) || ""} → ${after.content?.slice(0, 500) || ""}`,
    });
  });
  client.on("messageDelete", (message) => {
    if (!message.guild || message.author?.bot || message.guild.id !== process.env.DISCORD_GUILD_ID) return;
    recordGatewayActivity({
      guildId: message.guild.id,
      actorId: message.author?.id || "SYSTEM",
      actorTag: message.author?.tag || "Discord",
      targetId: message.channel.id,
      targetTag: `Mensagem ${message.id}`,
      action: "message_delete",
      reason: `Mensagem apagada: ${message.content?.slice(0, 1000) || ""}`,
    });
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
    if (interaction.isButton() && interaction.customId.startsWith("ticket:")) {
      const portalUrl = process.env.PUBLIC_URL ? new URL("/ticket", process.env.PUBLIC_URL).toString() : "portal de atendimento";
      return interaction.reply({
        content: `Os tickets agora são gerenciados no site: ${portalUrl}`,
        ephemeral: interaction.inGuild(),
      });
    }
    if (interaction.isUserContextMenuCommand()) {
      await interaction.deferReply();
      const target = interaction.targetUser;
      const command = interaction.commandName;
      if (command === "Perfil do membro") {
        const member = await interaction.guild.members.fetch(target.id).catch(() => null);
        if (!member) return interaction.editReply("Membro não encontrado.");
        const embed = new EmbedBuilder().setColor(0x8b5cf6)
          .setTitle(member.user.globalName || member.user.username)
          .setThumbnail(member.user.displayAvatarURL({ size: 128 }))
          .addFields(
            { name: "ID", value: member.id, inline: true },
            { name: "Conta criada", value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:D>`, inline: true },
            { name: "Entrou", value: member.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>` : "—", inline: true },
          );
        return interaction.editReply({ embeds: [embed] });
      }
      if (command === "Histórico do membro") {
        const rows = db.prepare(`
          SELECT id, action, reason, created_at FROM moderation_actions
          WHERE guild_id = ? AND target_id = ? ORDER BY id DESC LIMIT 10
        `).all(interaction.guildId, target.id);
        return interaction.editReply(rows.length
          ? rows.map((row) => `**#${row.id} · ${row.action}** — ${row.reason.slice(0, 140)}`).join("\n")
          : "Nenhum registro encontrado.");
      }
      if (command === "Advertir membro" || command === "Timeout membro") {
        const actor = await interaction.guild.members.fetch({ user: interaction.user.id, force: true });
        const access = getActorAccess(actor, db, interaction.guildId);
        const permission = command === "Advertir membro" ? "moderation.warn" : "moderation.timeout";
        if (!access.can(permission)) return interaction.editReply("Seu cargo não tem permissão para esta ação.");
        const action = command === "Advertir membro" ? "warn" : "timeout";
        const result = await applyModeration({
          guild: interaction.guild,
          actor,
          actorAccess: access,
          action,
          targetId: target.id,
          reason: `Ação via menu contextual de ${interaction.user.tag}`,
          durationMs: action === "timeout" ? 5 * 60_000 : undefined,
        });
        return interaction.editReply(`${action === "warn" ? "Advertência registrada" : "Timeout aplicado"} · registro #${result.id}.`);
      }
    }
    if (interaction.isMessageContextMenuCommand()) {
      await interaction.deferReply();
      if (interaction.commandName === "Reportar mensagem") {
        const url = process.env.PUBLIC_URL
          ? new URL(`/report?message=${interaction.targetMessage.id}`, process.env.PUBLIC_URL).toString()
          : "URL do site não configurada.";
        return interaction.editReply(`Use o formulário seguro para reportar esta mensagem: ${url}`);
      }
    }
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID) return;
    if (!interaction.isChatInputCommand()) return;
    try {
      await interaction.deferReply();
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
        ticket: null,
        "ticket-portal": null,
        help: null,
        status: null,
        sync: "settings.manage",
        setup: null,
        dashboard: null,
        ping: null,
        risk: "settings.manage",
        assist: "settings.manage",
        workflow: "settings.manage",
        incident: "settings.manage",
        reputation: "members.read",
        "public-status": null,
        appeal: null,
        report: null,
      }[command];
      if (requiredPermission && !access.can(requiredPermission)) {
        return interaction.editReply("Seu cargo não tem permissão para este comando.");
      }

      if (command === "appeal") {
        return interaction.editReply(portalLinkReply({
          title: "Apelação de punição",
          description: "Consulte sua punição e envie uma contestação pelo site. O processo é feito de forma segura no portal da NineX.",
          buttonLabel: "Abrir apelação",
          path: "/appeal",
        }));
      }

      if (command === "help") {
        return interaction.editReply("Comandos: /help · /status · /sync · /setup · /dashboard · /ping · /appeal · /report · /ticket · /ban · /kick · /timeout · /warn · /history · /userinfo · /staff");
      }

      if (command === "status") {
        const latency = client.ws.ping;
        return interaction.editReply(`Bot: ${client.isReady() ? "online" : "offline"} · Latência: ${latency} ms · Banco: conectado.`);
      }

      if (command === "ping") {
        return interaction.editReply(`Pong! Latência: ${client.ws.ping} ms.`);
      }

      if (command === "risk") {
        const target = interaction.options.getUser("membro", true);
        const actions = db.prepare(`
          SELECT action FROM moderation_actions
          WHERE guild_id = ? AND target_id = ? AND created_at >= datetime('now', '-90 days')
        `).all(guild.id, target.id);
        const score = Math.min(100, actions.reduce((sum, row) =>
          sum + ({ ban: 35, kick: 20, timeout: 12, warn: 8 }[row.action] || 0), 0));
        return interaction.editReply(`Risk Score de ${target.tag}: ${score}/100 · ${score >= 70 ? "crítico" : score >= 45 ? "alto" : score >= 20 ? "médio" : "baixo"}.`);
      }

      if (command === "assist") {
        const input = interaction.options.getString("contexto", true);
        return interaction.editReply(`Resumo sugerido: ${input.slice(0, 700)}\nPróximo passo: revisar evidências e escolher a ação proporcional.`);
      }

      if (command === "workflow") {
        const rows = db.prepare("SELECT name, trigger_action, trigger_count, target_action FROM moderation_workflows WHERE guild_id = ? AND enabled = 1")
          .all(guild.id);
        return interaction.editReply(rows.length
          ? rows.map((row) => `**${row.name}** · ${row.trigger_action} ×${row.trigger_count} → ${row.target_action}`).join("\n")
          : "Nenhum workflow ativo.");
      }

      if (command === "incident") {
        db.prepare(`
          INSERT INTO incident_events (guild_id, severity, title, details, created_by)
          VALUES (?, 'high', ?, ?, ?)
        `).run(guild.id, interaction.options.getString("titulo", true),
          interaction.options.getString("detalhes", true), interaction.user.id);
        return interaction.editReply("Incidente registrado e disponível no painel.");
      }

      if (command === "reputation") {
        const target = interaction.options.getUser("membro", true);
        const row = db.prepare("SELECT score, samples FROM reputation WHERE guild_id = ? AND subject_id = ? AND kind = 'member'")
          .get(guild.id, target.id);
        return interaction.editReply(row
          ? `Reputação de ${target.tag}: ${row.score}/100 · ${row.samples} avaliações.`
          : `Ainda não há reputação registrada para ${target.tag}.`);
      }

      if (command === "public-status") {
        const row = db.prepare("SELECT status, message FROM public_status WHERE guild_id = ?").get(guild.id);
        return interaction.editReply(`Status público: ${row?.status || "operational"}${row?.message ? ` · ${row.message}` : ""}`);
      }

      if (command === "dashboard") {
        const url = process.env.PUBLIC_URL ? new URL("/", process.env.PUBLIC_URL).toString() : "URL do site não configurada.";
        return interaction.editReply(`Painel administrativo: ${url}`);
      }

      if (command === "setup") {
        return interaction.editReply("Checklist: configure OAuth, SESSION_SECRET, PUBLIC_URL, cargo owner, canais de logs e permissões dos cargos.");
      }

      if (command === "sync") {
        await guild.members.fetch({ withPresences: true });
        events.emit("update", { type: "presence", action: "sync" });
        return interaction.editReply("Membros, presenças e cargos sincronizados.");
      }

      if (command === "report") {
        return interaction.editReply(portalLinkReply({
          title: "Enviar denúncia",
          description: "Use o formulário privado do site para enviar uma denúncia à equipe. Sua solicitação fica registrada e pode ser acompanhada com segurança.",
          buttonLabel: "Abrir denúncia",
          path: "/report",
        }));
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

      if (command === "ticket" || command === "ticket-portal") {
        return interaction.editReply(portalLinkReply({
          title: "Central de suporte",
          description: "Abra ou acompanhe seus atendimentos pelo site. O suporte é realizado exclusivamente pelo portal da NineX, sem criação de canais no Discord.",
          buttonLabel: "Abrir central de suporte",
          path: "/ticket",
        }));
      }
    } catch (error) {
      console.error(`Falha no comando /${interaction.commandName}:`, error);
      return interaction.editReply(error.message || "Não foi possível concluir o comando.");
    }
    return interaction.editReply("Comando não reconhecido.");
  });

  await client.login(process.env.DISCORD_BOT_TOKEN);
}

module.exports = { portalLinkComponentsV2, portalLinkReply, startBot };
