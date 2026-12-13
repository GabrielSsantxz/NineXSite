const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const { auditCsv, getAuditDateRange, persistRolePermissions } = require("../src/admin");

test("limita exportação de auditoria a um intervalo de até 90 dias", () => {
  const now = new Date("2026-12-13T12:00:00.000Z");
  assert.deepEqual(getAuditDateRange("", "", now), { from: "2026-11-14", to: "2026-12-13" });
  assert.deepEqual(getAuditDateRange("2026-09-15", "2026-12-13", now), {
    from: "2026-09-15",
    to: "2026-12-13",
  });
  assert.throws(() => getAuditDateRange("2026-09-14", "2026-12-13", now), { status: 400 });
  assert.throws(() => getAuditDateRange("2026-12-14", "2026-12-13", now), { status: 400 });
  assert.throws(() => getAuditDateRange("2026-02-30", "2026-03-01", now), { status: 400 });
});

test("exportação CSV escapa aspas e neutraliza fórmulas de planilha", () => {
  const csv = auditCsv([{
    source: "moderation",
    id: 8,
    actor_tag: "Equipe",
    target_tag: "Membro",
    target_id: "123",
    action: "warn",
    reason: '=HYPERLINK("https://example.invalid")',
    created_at: "2026-12-13 12:00:00",
  }]);

  assert.match(csv, /"'=HYPERLINK\(""https:\/\/example\.invalid""\)"/);
  assert.match(csv, /"moderation","8","Equipe"/);
});

test("salva o cargo e audita responsável sem depender da forma do objeto Discord", () => {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE role_permissions (
      guild_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      rank INTEGER NOT NULL,
      permissions TEXT NOT NULL,
      site_access INTEGER NOT NULL,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (guild_id, role_id)
    );
  `);
  let auditEntry;

  persistRolePermissions(db, (entry) => { auditEntry = entry; }, {
    guildId: "guild",
    roleId: "role",
    roleName: "Moderator",
    rank: 20,
    permissions: ["site.access", "members.read"],
    actorId: "staff-id",
    actorTag: "staff#0001",
  });

  const saved = db.prepare("SELECT * FROM role_permissions WHERE guild_id = ? AND role_id = ?").get("guild", "role");
  assert.equal(saved.updated_by, "staff-id");
  assert.equal(saved.site_access, 1);
  assert.deepEqual(JSON.parse(saved.permissions), ["site.access", "members.read"]);
  assert.equal(auditEntry.actorId, "staff-id");
  assert.equal(auditEntry.actorTag, "staff#0001");
  assert.equal(auditEntry.targetTag, "Moderator");
  db.close();
});
