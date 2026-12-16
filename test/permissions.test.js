const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Collection } = require("discord.js");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ninex-tests-"));
process.env.DATABASE_PATH = path.join(tempDir, "test.sqlite");
process.env.STAFF_ROLE_PERMISSIONS = JSON.stringify({
  "owner-role": { rank: 100, permissions: ["*"] },
  "mod-role": { rank: 40, permissions: ["moderation.timeout", "members.read"] },
  "legacy-admin-role": { rank: 60, permissions: ["settings.manage"] },
  "appeal-reviewer-role": { rank: 30, permissions: ["appeals.manage"] },
  "stream-creator-role": { rank: 20, permissions: ["streams.create"] },
});

const db = require("../src/database");
const {
  KNOWN_PERMISSIONS,
  getActorAccess,
  roleDefinition,
  validateRolePermissions,
} = require("../src/permissions");
const { applyModeration } = require("../src/moderation");

test("cargo configurado como dono recebe acesso total e ignora overrides antigos", () => {
  const ownerRoleId = "987654321098765432";
  process.env.SITE_OWNER_ROLE_ID = ownerRoleId;
  db.prepare(`INSERT INTO role_permissions (guild_id, role_id, rank, permissions, updated_by)
    VALUES (?, ?, ?, ?, ?)`).run("guild", ownerRoleId, 5, JSON.stringify(["dashboard.read"]), "old-admin");
  const member = {
    roles: { cache: new Collection([[ownerRoleId, { id: ownerRoleId }]]) },
  };
  try {
    const access = getActorAccess(member, db, "guild");

    assert.equal(access.rank, Number.MAX_SAFE_INTEGER);
    assert.equal(access.can("settings.manage"), true);
    assert.equal(access.can("moderation.ban"), true);
    assert.deepEqual(access.roleIds, [ownerRoleId]);
    assert.deepEqual(roleDefinition(ownerRoleId, db, "guild").permissions, ["*"]);
  } finally {
    db.prepare("DELETE FROM role_permissions WHERE guild_id = ? AND role_id = ?").run("guild", ownerRoleId);
    delete process.env.SITE_OWNER_ROLE_ID;
  }
});

test("combina permissoes de cargos autorizados e ignora cargos comuns", () => {
  const member = {
    roles: { cache: new Collection([
      ["guild", { id: "guild" }],
      ["mod-role", { id: "mod-role" }],
      ["ordinary-role", { id: "ordinary-role" }],
    ]) },
  };
  const access = getActorAccess(member, db, "guild");

  assert.equal(access.rank, 40);
  assert.equal(access.can("moderation.timeout"), true);
  assert.equal(access.can("moderation.ban"), false);
  assert.equal(access.can("reports.manage"), false);
  assert.deepEqual(access.roleIds, ["mod-role"]);
});

test("permissoes antigas de configuracao mantem acesso completo ao gerenciamento de salas", () => {
  const member = {
    roles: { cache: new Collection([["legacy-admin-role", { id: "legacy-admin-role" }]]) },
  };
  const access = getActorAccess(member, db, "guild");

  for (const permission of [
    "streams.view",
    "streams.create",
    "streams.manage",
    "streams.moderate",
    "streams.settings",
    "appeals.manage",
    "appeals.assign",
    "appeals.notes",
    "appeals.reverse",
    "reports.manage",
    "roster.manage",
  ]) {
    assert.equal(access.can(permission), true);
    assert.equal(roleDefinition("legacy-admin-role", db, "guild").permissions.includes(permission), true);
  }
});

test("permissoes de apelação são granulares e reconhecidas pelo controle de cargos", () => {
  const member = {
    roles: { cache: new Collection([["appeal-reviewer-role", { id: "appeal-reviewer-role" }]]) },
  };
  const access = getActorAccess(member, db, "guild");

  assert.equal(access.can("appeals.manage"), true);
  assert.equal(access.can("appeals.assign"), false);
  assert.equal(access.can("appeals.notes"), false);
  assert.equal(access.can("appeals.reverse"), false);
  assert.equal(validateRolePermissions(["site.access", "appeals.manage"], 29, access), null);
  assert.equal(validateRolePermissions(["site.access", "appeals.manage", "appeals.notes"], 29, access).status, 403);
});

test("lista do painel contém todas as permissões reconhecidas pelo backend", () => {
  const appSource = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");
  const permissionBlock = appSource.match(/const permissionNames = \{([\s\S]*?)\n\};/)?.[1];
  assert.ok(permissionBlock);
  const frontendPermissions = [...permissionBlock.matchAll(/"([^"]+)":/g)].map((match) => match[1]);

  assert.deepEqual([...frontendPermissions].sort(), [...KNOWN_PERMISSIONS].sort());
});

test("persistencia do elenco mantém perfis vinculados ao Discord ao excluir uma categoria", () => {
  const guildId = `roster-test-${Date.now()}`;
  const category = db.prepare(`
    INSERT INTO roster_categories (guild_id, name) VALUES (?, ?)
  `).run(guildId, "Equipe");
  const categoryId = Number(category.lastInsertRowid);
  const discordId = "123456789012345678";
  db.prepare(`
    INSERT INTO roster_members (guild_id, discord_id, category_id, display_name)
    VALUES (?, ?, ?, ?)
  `).run(guildId, discordId, categoryId, "Pessoa");

  db.prepare("DELETE FROM roster_categories WHERE guild_id = ? AND id = ?").run(guildId, categoryId);
  const profile = db.prepare(`
    SELECT category_id, display_name, banner_url, discord_banner_url
    FROM roster_members WHERE guild_id = ? AND discord_id = ?
  `).get(guildId, discordId);

  assert.equal(profile.category_id, null);
  assert.equal(profile.display_name, "Pessoa");
  assert.equal(profile.banner_url, "");
  assert.equal(profile.discord_banner_url, "");
  db.prepare("DELETE FROM roster_members WHERE guild_id = ?").run(guildId);
});

test("permissoes de salas podem ser concedidas separadamente por cargo", () => {
  const member = {
    roles: { cache: new Collection([["stream-creator-role", { id: "stream-creator-role" }]]) },
  };
  const access = getActorAccess(member, db, "guild");

  assert.equal(access.can("site.access"), true);
  assert.equal(access.can("streams.view"), true);
  assert.equal(access.can("streams.create"), true);
  assert.equal(access.can("streams.manage"), false);
  assert.equal(access.can("streams.moderate"), false);
  assert.equal(access.can("streams.settings"), false);
  assert.equal(validateRolePermissions(["site.access", "streams.view", "streams.create"], 19, access), null);
  assert.equal(validateRolePermissions(["site.access", "streams.settings"], 19, access).status, 403);
});

test("mantem acesso dos cargos antigos e permite revogar entrada no painel", () => {
  const legacyRole = roleDefinition("mod-role", db, "guild");
  assert.equal(legacyRole.permissions.includes("site.access"), true);

  const disabledRoleId = "555555555555555555";
  db.prepare(`INSERT INTO role_permissions (guild_id, role_id, rank, permissions, site_access, updated_by)
    VALUES (?, ?, ?, ?, ?, ?)`).run("guild", disabledRoleId, 20, JSON.stringify(["members.read"]), 0, "admin");
  const member = {
    roles: { cache: new Collection([[disabledRoleId, { id: disabledRoleId }]]) },
  };
  try {
    const access = getActorAccess(member, db, "guild");
    assert.equal(access.can("site.access"), false);
    assert.equal(access.can("members.read"), true);
  } finally {
    db.prepare("DELETE FROM role_permissions WHERE guild_id = ? AND role_id = ?").run("guild", disabledRoleId);
  }
});

test("impede configurar cargo acima do próprio nível ou conceder permissões superiores", () => {
  const member = {
    roles: { cache: new Collection([["mod-role", { id: "mod-role" }]]) },
  };
  const access = getActorAccess(member, db, "guild");

  assert.equal(validateRolePermissions(["site.access", "members.read"], 39, access), null);
  assert.equal(validateRolePermissions(["site.access"], 40, access).status, 400);
  assert.equal(validateRolePermissions(["site.access", "settings.manage"], 39, access).status, 403);
  assert.equal(validateRolePermissions(["unknown.permission"], 39, access).status, 400);
});

test("bloqueia moderacao de membro com cargo igual ou superior", async () => {
  const actor = {
    id: "111111111111111111",
    user: { tag: "moderator" },
    roles: { cache: new Collection([["mod-role", { id: "mod-role" }]]) },
  };
  const target = {
    id: "222222222222222222",
    user: { tag: "staff" },
    roles: { cache: new Collection([["owner-role", { id: "owner-role" }]]) },
    timeout: async () => assert.fail("A ação não deveria ser chamada."),
  };
  const guild = { id: "guild", members: { fetch: async () => target } };
  const access = getActorAccess(actor, db, guild.id);

  await assert.rejects(
    applyModeration({
      guild, actor, actorAccess: access, action: "timeout",
      targetId: target.id, reason: "teste", durationMs: 60_000,
    }),
    (error) => error.status === 403,
  );
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM moderation_actions").get().count, 0);
});

test("timeout permitido usa API Discord e grava auditoria persistente", async () => {
  let appliedTimeout = null;
  const actor = {
    id: "111111111111111111",
    user: { tag: "moderator" },
    roles: { cache: new Collection([["owner-role", { id: "owner-role" }]]) },
  };
  const target = {
    id: "333333333333333333",
    user: { tag: "member" },
    roles: { cache: new Collection([["mod-role", { id: "mod-role" }]]) },
    timeout: async (duration, reason) => { appliedTimeout = { duration, reason }; },
  };
  const guild = {
    id: "guild",
    members: { fetch: async () => target },
    channels: { fetch: async () => null },
  };
  const access = getActorAccess(actor, db, guild.id);
  const result = await applyModeration({
    guild, actor, actorAccess: access, action: "timeout",
    targetId: target.id, reason: "Spam repetido", durationMs: 120_000,
    evidenceUrl: "https://example.com/evidence",
  });
  const record = db.prepare("SELECT * FROM moderation_actions WHERE id = ?").get(result.id);

  assert.deepEqual(appliedTimeout, { duration: 120_000, reason: "Spam repetido | moderator (111111111111111111)" });
  assert.equal(record.actor_id, actor.id);
  assert.equal(record.target_id, target.id);
  assert.equal(record.duration_ms, 120_000);
  assert.equal(record.reason, "Spam repetido");
  assert.equal(record.evidence_url, "https://example.com/evidence");
});

test("evidência inválida impede a ação antes de chamar o Discord", async () => {
  const actor = {
    id: "111111111111111111",
    user: { tag: "moderator" },
    roles: { cache: new Collection([["owner-role", { id: "owner-role" }]]) },
  };
  const access = getActorAccess(actor, db, "guild");
  const guild = { id: "guild", members: { fetch: async () => assert.fail("Não deveria buscar o membro.") } };
  await assert.rejects(applyModeration({
    guild, actor, actorAccess: access, action: "warn",
    targetId: "555555555555555555", reason: "Motivo", evidenceUrl: "javascript:alert(1)",
  }), (error) => error.status === 400);
});

test("advertencia removida permanece auditada e deixa de contar como ativa", async () => {
  const actor = {
    id: "111111111111111111",
    user: { tag: "moderator" },
    roles: { cache: new Collection([["owner-role", { id: "owner-role" }]]) },
  };
  const target = {
    id: "444444444444444444",
    user: { tag: "member" },
    roles: { cache: new Collection([["mod-role", { id: "mod-role" }]]) },
  };
  const guild = { id: "guild", members: { fetch: async () => target } };
  const access = getActorAccess(actor, db, guild.id);
  const warning = await applyModeration({
    guild, actor, actorAccess: access, action: "warn",
    targetId: target.id, reason: "Advertência duplicada",
  });
  const removal = await applyModeration({
    guild, actor, actorAccess: access, action: "unwarn",
    targetId: target.id, relatedId: warning.id, reason: "Revisão confirmou duplicidade",
  });
  const active = db.prepare(`
    SELECT COUNT(*) AS count FROM moderation_actions a
    WHERE a.id = ? AND NOT EXISTS (
      SELECT 1 FROM moderation_actions u WHERE u.related_id = a.id AND u.action = 'unwarn'
    )
  `).get(warning.id);
  const audit = db.prepare("SELECT reason, related_id FROM moderation_actions WHERE id = ?").get(removal.id);

  assert.equal(active.count, 0);
  assert.equal(audit.related_id, warning.id);
  assert.match(audit.reason, /Revisão confirmou duplicidade/);
});

test.after(() => {
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});
