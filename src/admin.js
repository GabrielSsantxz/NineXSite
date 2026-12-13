const DAY_MS = 24 * 60 * 60 * 1000;

function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function getAuditDateRange(fromValue, toValue, now = new Date()) {
  const end = toValue || now.toISOString().slice(0, 10);
  const start = fromValue || new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() - 29,
  )).toISOString().slice(0, 10);
  if (!isIsoDate(start) || !isIsoDate(end)) {
    throw Object.assign(new Error("Informe datas válidas no formato AAAA-MM-DD."), { status: 400 });
  }
  const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS + 1;
  if (days < 1 || days > 90) {
    throw Object.assign(new Error("O período deve estar entre 1 e 90 dias."), { status: 400 });
  }
  return { from: start, to: end };
}

function csvCell(value) {
  const text = String(value ?? "");
  const safe = /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function auditCsv(rows) {
  const columns = ["origem", "id", "responsavel", "alvo", "id_alvo", "acao", "motivo", "data_utc"];
  const lines = rows.map((row) => [
    row.source, row.id, row.actor_tag, row.target_tag, row.target_id,
    row.action, row.reason, row.created_at,
  ].map(csvCell).join(","));
  return [columns.map(csvCell).join(","), ...lines].join("\r\n");
}

function persistRolePermissions(db, recordActivity, {
  guildId,
  roleId,
  roleName,
  rank,
  permissions,
  actorId,
  actorTag,
}) {
  const updateRolePermissions = db.transaction(() => {
    db.prepare(`
      INSERT INTO role_permissions (guild_id, role_id, rank, permissions, site_access, updated_by)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(guild_id, role_id) DO UPDATE SET
        rank = excluded.rank, permissions = excluded.permissions, site_access = excluded.site_access,
        updated_by = excluded.updated_by, updated_at = datetime('now')
    `).run(
      guildId,
      roleId,
      rank,
      JSON.stringify(permissions),
      Number(permissions.includes("site.access")),
      actorId,
    );
    recordActivity({
      guildId,
      actorId,
      actorTag,
      targetId: roleId,
      targetTag: roleName,
      action: "role_permissions_change",
      reason: `Nível ${rank}; permissões: ${permissions.join(", ") || "nenhuma"}`,
    });
  });
  updateRolePermissions();
}

module.exports = { auditCsv, getAuditDateRange, persistRolePermissions };
