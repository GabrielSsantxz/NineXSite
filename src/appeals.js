const APPEAL_STATUSES = ["pending", "accepted", "rejected"];
const APPEAL_ACTIONS = ["ban", "kick", "timeout", "warn"];

class AppealFilterError extends Error {
  constructor(message) {
    super(message);
    this.name = "AppealFilterError";
    this.status = 400;
  }
}

function readString(query, key) {
  const value = query[key];
  if (value === undefined) return "";
  if (typeof value !== "string") throw new AppealFilterError(`O filtro "${key}" é inválido.`);
  return value.trim();
}

function parseDate(value, label) {
  if (!value) return "";
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00.000Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new AppealFilterError(`Informe uma data válida para "${label}".`);
  }
  return value;
}

function parseInteger(query, key, fallback, maximum) {
  const value = query[key];
  if (value === undefined || value === "") return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new AppealFilterError(`O filtro "${key}" é inválido.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) {
    throw new AppealFilterError(`O filtro "${key}" está fora do limite permitido.`);
  }
  return parsed;
}

function parseAppealFilters(query) {
  const status = readString(query, "status") || "pending";
  const action = readString(query, "action");
  const search = readString(query, "q").slice(0, 100);
  const from = parseDate(readString(query, "from"), "data inicial");
  const to = parseDate(readString(query, "to"), "data final");
  const assigned = readString(query, "assigned");
  const limit = parseInteger(query, "limit", 25, 50);
  const offset = parseInteger(query, "offset", 0, 1_000_000);

  if (!APPEAL_STATUSES.includes(status)) throw new AppealFilterError("Status de apelação inválido.");
  if (action && !APPEAL_ACTIONS.includes(action)) throw new AppealFilterError("Tipo de punição inválido.");
  if (assigned && !["mine", "unassigned"].includes(assigned)) {
    throw new AppealFilterError("Filtro de responsável inválido.");
  }
  if (from && to && from > to) throw new AppealFilterError("A data inicial não pode ser posterior à data final.");
  if (limit < 1) throw new AppealFilterError("O limite de resultados deve ser maior que zero.");

  return { status, action, search, from, to, assigned, limit, offset };
}

function listAppeals(db, guildId, filters, staffId) {
  const clauses = ["p.guild_id = ?", "p.status = ?"];
  const parameters = [guildId, filters.status];

  if (filters.search) {
    const term = `%${filters.search.replace(/[!%_]/g, "!$&")}%`;
    clauses.push(`(
      LOWER(p.member_tag) LIKE LOWER(?) ESCAPE '!'
      OR p.member_id LIKE ? ESCAPE '!'
      OR CAST(p.id AS TEXT) LIKE ? ESCAPE '!'
      OR CAST(a.id AS TEXT) LIKE ? ESCAPE '!'
      OR LOWER(COALESCE(p.assignee_tag, '')) LIKE LOWER(?) ESCAPE '!'
    )`);
    parameters.push(term, term, term, term, term);
  }
  if (filters.assigned === "mine") {
    clauses.push("p.assignee_id = ?");
    parameters.push(staffId);
  } else if (filters.assigned === "unassigned") {
    clauses.push("p.assignee_id IS NULL");
  }
  if (filters.action) {
    clauses.push("a.action = ?");
    parameters.push(filters.action);
  }
  if (filters.from) {
    clauses.push("date(p.created_at) >= ?");
    parameters.push(filters.from);
  }
  if (filters.to) {
    clauses.push("date(p.created_at) <= ?");
    parameters.push(filters.to);
  }

  const fromSql = `
    FROM moderation_appeals p
    JOIN moderation_actions a ON a.id = p.action_id AND a.guild_id = p.guild_id
    WHERE ${clauses.join(" AND ")}
  `;
  const counts = Object.fromEntries(APPEAL_STATUSES.map((value) => [value, 0]));
  for (const row of db.prepare(`
    SELECT status, COUNT(*) AS count
    FROM moderation_appeals
    WHERE guild_id = ?
    GROUP BY status
  `).all(guildId)) {
    counts[row.status] = row.count;
  }
  const total = db.prepare(`SELECT COUNT(*) AS count ${fromSql}`).get(...parameters).count;
  const appeals = db.prepare(`
    SELECT p.*, a.action, a.reason AS case_reason, a.duration_ms, a.evidence_url,
      a.created_at AS case_created_at, a.actor_tag AS case_actor_tag,
      (SELECT COUNT(*) FROM moderation_appeal_notes n
       WHERE n.appeal_id = p.id AND n.guild_id = p.guild_id) AS note_count,
      (SELECT COUNT(*) FROM moderation_appeal_attachments f
       WHERE f.appeal_id = p.id AND f.guild_id = p.guild_id) AS attachment_count
    ${fromSql}
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT ? OFFSET ?
  `).all(...parameters, filters.limit, filters.offset);

  return { appeals, counts, total, offset: filters.offset, limit: filters.limit };
}

function getAppealMetrics(db, guildId, staffId) {
  const metrics = db.prepare(`
    SELECT
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status = 'pending' AND created_at <= datetime('now', '-30 minutes')
        THEN 1 ELSE 0 END) AS overdue,
      SUM(CASE WHEN status = 'pending' AND assignee_id IS NULL THEN 1 ELSE 0 END) AS unassigned,
      SUM(CASE WHEN status = 'pending' AND assignee_id = ? THEN 1 ELSE 0 END) AS assigned_to_me,
      SUM(CASE WHEN status != 'pending' AND reviewed_at >= datetime('now', '-30 days')
        THEN 1 ELSE 0 END) AS reviewed_last_30_days,
      AVG(CASE WHEN status != 'pending' AND reviewed_at >= datetime('now', '-30 days')
        THEN (julianday(reviewed_at) - julianday(created_at)) * 1440 END) AS average_review_minutes
    FROM moderation_appeals
    WHERE guild_id = ?
  `).get(staffId, guildId);
  const daily = db.prepare(`
    SELECT date, SUM(submitted) AS submitted, SUM(decided) AS decided
    FROM (
      SELECT date(created_at) AS date, COUNT(*) AS submitted, 0 AS decided
      FROM moderation_appeals
      WHERE guild_id = ? AND created_at >= datetime('now', '-6 days')
      GROUP BY date(created_at)
      UNION ALL
      SELECT date(reviewed_at) AS date, 0 AS submitted, COUNT(*) AS decided
      FROM moderation_appeals
      WHERE guild_id = ? AND status != 'pending'
        AND reviewed_at >= datetime('now', '-6 days')
      GROUP BY date(reviewed_at)
    )
    GROUP BY date ORDER BY date
  `).all(guildId, guildId);
  return {
    pending: metrics.pending || 0,
    overdue: metrics.overdue || 0,
    unassigned: metrics.unassigned || 0,
    assignedToMe: metrics.assigned_to_me || 0,
    reviewedLast30Days: metrics.reviewed_last_30_days || 0,
    averageReviewMinutes: metrics.average_review_minutes === null
      ? null
      : Math.round(metrics.average_review_minutes * 10) / 10,
    daily,
  };
}

module.exports = { AppealFilterError, getAppealMetrics, listAppeals, parseAppealFilters };
