const KNOWN_PERMISSIONS = [
  "site.access",
  "dashboard.read",
  "members.read",
  "members.notes",
  "logs.read",
  "history.read",
  "moderation.warn",
  "moderation.kick",
  "moderation.timeout",
  "moderation.ban",
  "tickets.manage",
  "appeals.manage",
  "appeals.assign",
  "appeals.notes",
  "appeals.reverse",
  "reports.manage",
  "staff.read",
  "roster.manage",
  "roles.manage",
  "settings.manage",
  "streams.view",
  "streams.create",
  "streams.manage",
  "streams.moderate",
  "streams.settings",
];

const SITE_OWNER_RANK = Number.MAX_SAFE_INTEGER;
const STREAM_PERMISSIONS = [
  "streams.view",
  "streams.create",
  "streams.manage",
  "streams.moderate",
  "streams.settings",
];

function effectivePermissions(permissions) {
  const effective = new Set(permissions);
  if (effective.has("settings.manage")) {
    STREAM_PERMISSIONS.forEach((permission) => effective.add(permission));
    effective.add("appeals.manage");
    effective.add("appeals.assign");
    effective.add("appeals.notes");
    effective.add("appeals.reverse");
    effective.add("reports.manage");
    effective.add("roster.manage");
  }
  if (effective.has("streams.manage")) effective.add("streams.moderate");
  if (STREAM_PERMISSIONS.slice(1).some((permission) => effective.has(permission))) {
    effective.add("streams.view");
  }
  return [...effective];
}

function configuredRoles() {
  try {
    const parsed = JSON.parse(process.env.STAFF_ROLE_PERMISSIONS || "{}");
    const roles = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    const ownerRoleId = process.env.SITE_OWNER_ROLE_ID?.trim();
    if (ownerRoleId) {
      if (!/^\d{17,20}$/.test(ownerRoleId)) {
        throw new Error("SITE_OWNER_ROLE_ID precisa ser um ID válido de cargo Discord.");
      }
      roles[ownerRoleId] = { rank: SITE_OWNER_RANK, permissions: ["*"] };
    }
    return roles;
  } catch (error) {
    if (error.message.startsWith("SITE_OWNER_ROLE_ID")) throw error;
    throw new Error("STAFF_ROLE_PERMISSIONS precisa conter JSON valido.", { cause: error });
  }
}

function roleDefinition(roleId, db, guildId) {
  const configured = configuredRoles()[roleId];
  if (roleId === process.env.SITE_OWNER_ROLE_ID?.trim()) {
    return { id: roleId, rank: SITE_OWNER_RANK, permissions: ["*"], siteAccess: true };
  }
  const override = db.prepare(
    "SELECT rank, permissions, site_access FROM role_permissions WHERE guild_id = ? AND role_id = ?",
  ).get(guildId, roleId);
  if (!override && (!configured || !Number.isFinite(configured.rank))) return null;
  const permissions = override ? JSON.parse(override.permissions) : [...configured.permissions];
  const rank = override ? override.rank : configured.rank;
  if (!Array.isArray(permissions)) {
    throw new Error(`Permissoes invalidas configuradas para o cargo ${roleId}.`);
  }

  if (override) {
    const permissionIndex = permissions.indexOf("site.access");
    if (override.site_access && permissionIndex === -1) permissions.push("site.access");
    if (!override.site_access && permissionIndex !== -1) permissions.splice(permissionIndex, 1);
  } else if (!permissions.includes("*") && !permissions.includes("site.access")) {
    permissions.push("site.access");
  }

  if (!Array.isArray(permissions) || permissions.some((permission) =>
    permission !== "*" && !KNOWN_PERMISSIONS.includes(permission))) {
    throw new Error(`Permissoes invalidas configuradas para o cargo ${roleId}.`);
  }

  return {
    id: roleId,
    rank,
    permissions: permissions.includes("*") ? permissions : effectivePermissions(permissions),
    siteAccess: override ? Boolean(override.site_access) : permissions.includes("*") || permissions.includes("site.access"),
  };
}

function getActorAccess(member, db, guildId) {
  const roleIds = [...member.roles.cache.keys()];
  const definitions = roleIds.map((id) => roleDefinition(id, db, guildId)).filter(Boolean);
  const permissions = new Set(definitions.flatMap((role) => role.permissions));
  const rank = definitions.reduce((highest, role) => Math.max(highest, role.rank), 0);

  return {
    rank,
    roleIds: definitions.map((role) => role.id),
    permissions: permissions.has("*") ? ["*"] : [...permissions],
    can: (permission) => permission === "site.access"
      ? definitions.some((role) => role.siteAccess)
      : permissions.has("*") || permissions.has(permission),
  };
}

function validateRolePermissions(permissions, rank, access) {
  if (!Array.isArray(permissions) || permissions.some((permission) => !KNOWN_PERMISSIONS.includes(permission))
    || !Number.isInteger(rank) || rank < 0 || rank >= access.rank) {
    return { status: 400, error: "Permissões ou nível hierárquico inválidos." };
  }
  if (permissions.some((permission) => !access.can(permission))) {
    return { status: 403, error: "Você não pode conceder permissões que seu próprio cargo não possui." };
  }
  return null;
}

module.exports = {
  KNOWN_PERMISSIONS,
  configuredRoles,
  getActorAccess,
  roleDefinition,
  validateRolePermissions,
};
