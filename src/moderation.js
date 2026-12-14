const ACTION_PERMISSION = {
  ban: "moderation.ban",
  unban: "moderation.ban",
  kick: "moderation.kick",
  timeout: "moderation.timeout",
  untimeout: "moderation.timeout",
  warn: "moderation.warn",
  unwarn: "moderation.warn",
};

const { EmbedBuilder } = require("discord.js");
const db = require("./database");
const { roleDefinition } = require("./permissions");

const activeTimeoutRemovals = new Set();
function timeoutRemovalKey(guildId, targetId) {
  return `${guildId}:${targetId}`;
}

function isTimeoutRemovalBeingRecorded(guildId, targetId) {
  return activeTimeoutRemovals.has(timeoutRemovalKey(guildId, targetId));
}

async function applyModeration({
  guild,
  actor,
  actorAccess,
  action,
  targetId,
  reason,
  durationMs,
  evidenceUrl = "",
  relatedId: warningId,
}) {
  const permission = ACTION_PERMISSION[action];
  if (!permission) throw Object.assign(new Error("Ação de moderação inválida."), { status: 400 });
  if (!actorAccess.can(permission)) throw Object.assign(new Error("Você não tem permissão para esta ação."), { status: 403 });
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 1000) {
    throw Object.assign(new Error("Informe um motivo com até 1.000 caracteres."), { status: 400 });
  }
  if (typeof targetId !== "string" || !/^\d{17,20}$/.test(targetId)) {
    throw Object.assign(new Error("ID de membro inválido."), { status: 400 });
  }
  if (typeof evidenceUrl !== "string" || evidenceUrl.length > 500) {
    throw Object.assign(new Error("O link de evidência deve ter até 500 caracteres."), { status: 400 });
  }
  if (evidenceUrl) {
    let parsedEvidence;
    try {
      parsedEvidence = new URL(evidenceUrl);
    } catch {
      throw Object.assign(new Error("Informe um link de evidência válido."), { status: 400 });
    }
    if (!["http:", "https:"].includes(parsedEvidence.protocol)) {
      throw Object.assign(new Error("O link de evidência deve usar HTTPS ou HTTP."), { status: 400 });
    }
  }
  if (action === "timeout" && (!Number.isInteger(durationMs) || durationMs < 60_000 || durationMs > 2_419_200_000)) {
    throw Object.assign(new Error("O timeout deve durar entre 1 minuto e 28 dias."), { status: 400 });
  }
  if (targetId === actor.id) throw Object.assign(new Error("Você não pode aplicar uma ação a si mesmo."), { status: 403 });

  const auditReason = `${reason.trim()} | ${actor.user?.tag || actor.tag || actor.id} (${actor.id})`.slice(0, 512);
  let target;
  let relatedId = null;
  let timeoutRemovalKeyToClear = null;
  let timeoutRemovalTimer = null;
  if (action === "unban") {
    target = await guild.bans.fetch(targetId).catch((error) => {
      if (error.code === 10026) return null;
      throw error;
    });
    if (!target) throw Object.assign(new Error("Este usuário não está banido."), { status: 404 });
    await guild.members.unban(targetId, auditReason);
  } else {
    target = await guild.members.fetch(targetId).catch(() => null);
    if (!target) throw Object.assign(new Error("Membro não encontrado neste servidor."), { status: 404 });

    const targetRank = Math.max(0, ...target.roles.cache.map((role) =>
      Number(roleDefinition(role.id, db, guild.id)?.rank || 0)));
    if (targetRank >= actorAccess.rank) {
      throw Object.assign(new Error("A hierarquia impede agir sobre um membro de cargo igual ou superior."), { status: 403 });
    }

    if (action === "ban") await target.ban({ reason: auditReason });
    else if (action === "kick") await target.kick(auditReason);
    else if (action === "timeout") await target.timeout(durationMs, auditReason);
    else if (action === "untimeout") {
      timeoutRemovalKeyToClear = timeoutRemovalKey(guild.id, targetId);
      activeTimeoutRemovals.add(timeoutRemovalKeyToClear);
      timeoutRemovalTimer = setTimeout(() => activeTimeoutRemovals.delete(timeoutRemovalKeyToClear), 60_000);
      timeoutRemovalTimer.unref();
      try {
        await target.timeout(null, auditReason);
      } catch (error) {
        clearTimeout(timeoutRemovalTimer);
        activeTimeoutRemovals.delete(timeoutRemovalKeyToClear);
        throw error;
      }
    }
    if (action === "unwarn") {
      if (!Number.isInteger(warningId) || warningId < 1) {
        throw Object.assign(new Error("Informe o identificador da advertência a remover."), { status: 400 });
      }
      const warning = db.prepare(
        "SELECT id FROM moderation_actions WHERE id = ? AND guild_id = ? AND target_id = ? AND action = 'warn' AND NOT EXISTS (SELECT 1 FROM moderation_actions u WHERE u.related_id = moderation_actions.id AND u.action = 'unwarn')",
      ).get(warningId, guild.id, targetId);
      if (!warning) throw Object.assign(new Error("Advertência não encontrada."), { status: 404 });
      relatedId = warning.id;
    }
  }

  const targetTag = target?.user?.tag || target?.tag || targetId;
  const savedReason = action === "unwarn"
    ? `Advertência #${relatedId} removida: ${reason.trim()}`
    : reason.trim();
  const result = db.prepare(`
    INSERT INTO moderation_actions (guild_id, actor_id, actor_tag, target_id, target_tag, action, reason, duration_ms, evidence_url, related_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    guild.id,
    actor.id,
    actor.user?.tag || actor.tag || actor.id,
    targetId,
    targetTag,
    action,
    savedReason,
    action === "timeout" ? durationMs : null,
    evidenceUrl || null,
    relatedId,
  );

  const saved = {
    id: Number(result.lastInsertRowid),
    action,
    targetId,
    targetTag,
    reason: savedReason,
    durationMs,
    evidenceUrl: evidenceUrl || null,
  };
  await sendModerationLog(guild, saved, actor.user?.tag || actor.tag || actor.id);
  return saved;
}

async function sendModerationLog(guild, action, actorTag) {
  const setting = db.prepare(
    "SELECT value FROM guild_settings WHERE guild_id = ? AND key = 'log_channel_id'",
  ).get(guild.id);
  if (!setting?.value) return;
  const channel = await guild.channels.fetch(setting.value).catch((error) => {
    console.error("Nao foi possivel carregar o canal de logs configurado:", error);
    return null;
  });
  if (!channel?.isTextBased() || !channel.send) {
    console.error(`O canal de logs configurado (${setting.value}) nao existe ou nao aceita mensagens.`);
    return;
  }
  const embed = new EmbedBuilder()
    .setColor(0x8b5cf6)
    .setTitle(`Ação de moderação · ${action.action}`)
    .addFields(
      { name: "Responsável", value: actorTag, inline: true },
      { name: "Membro", value: `${action.targetTag} (${action.targetId})`, inline: true },
      { name: "Motivo", value: action.reason.slice(0, 1000) },
      ...(action.evidenceUrl ? [{ name: "Evidência", value: action.evidenceUrl }] : []),
    )
    .setTimestamp(new Date());
  if (action.durationMs) embed.addFields({ name: "Duração", value: `${Math.round(action.durationMs / 60000)} min`, inline: true });
  await channel.send({ embeds: [embed] }).catch((error) => {
    console.error("Falha ao enviar o registro de moderação ao canal configurado:", error);
  });
}

module.exports = { ACTION_PERMISSION, applyModeration, isTimeoutRemovalBeingRecorded };
