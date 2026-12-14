const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Database = require("better-sqlite3");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ninex-report-migration-"));
const databasePath = path.join(tempDir, "test.sqlite");
const oldDb = new Database(databasePath);
oldDb.exec(`
  CREATE TABLE member_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    reporter_id TEXT NOT NULL,
    reporter_tag TEXT NOT NULL,
    target_id TEXT,
    target_tag TEXT,
    description TEXT NOT NULL,
    evidence_url TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK(status IN ('pending', 'resolved', 'dismissed')),
    reviewer_id TEXT,
    reviewer_tag TEXT,
    decision TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    reviewed_at TEXT
  );
  INSERT INTO member_reports (
    guild_id, reporter_id, reporter_tag, target_id, target_tag, description,
    status, reviewer_id, reviewer_tag, decision, created_at, reviewed_at
  ) VALUES
    ('guild', '111111111111111111', 'member#0001', '222222222222222222', 'target#0001',
      'Relato antigo pendente para testar a migração.', 'pending', NULL, NULL, NULL,
      '2026-12-01 10:00:00', NULL),
    ('guild', '333333333333333333', 'other#0001', '444444444444444444', 'member#0002',
      'Relato antigo que já possui decisão.', 'resolved', '555555555555555555', 'staff#0001',
      'Atendimento revisado.', '2026-12-02 10:00:00', '2026-12-02 11:00:00');
`);
oldDb.close();
process.env.DATABASE_PATH = databasePath;
const db = require("../src/database");

test("migra relatos antigos para conversas e preserva respostas já registradas", () => {
  const pending = db.prepare("SELECT conversation_status, updated_at FROM member_reports WHERE id = 1").get();
  const closed = db.prepare("SELECT conversation_status FROM member_reports WHERE id = 2").get();
  const pendingMessages = db.prepare("SELECT author_type, body FROM member_report_messages WHERE report_id = 1").all();
  const closedMessages = db.prepare("SELECT author_type, body FROM member_report_messages WHERE report_id = 2 ORDER BY id").all();

  assert.equal(pending.conversation_status, "waiting_staff");
  assert.equal(pending.updated_at, "2026-12-01 10:00:00");
  assert.equal(closed.conversation_status, "closed");
  assert.deepEqual(pendingMessages, [{ author_type: "reporter", body: "Relato antigo pendente para testar a migração." }]);
  assert.deepEqual(closedMessages, [
    { author_type: "reporter", body: "Relato antigo que já possui decisão." },
    { author_type: "staff", body: "Atendimento revisado." },
  ]);
});

test("mantém na mesma fila os atendimentos abertos após uma resposta", () => {
  db.prepare("UPDATE member_reports SET conversation_status = 'waiting_member' WHERE id = 1").run();
  const active = db.prepare(`
    SELECT id FROM member_reports
    WHERE guild_id = ? AND ((? = 'active' AND conversation_status != 'closed')
      OR (? = 'closed' AND conversation_status = 'closed'))
    ORDER BY id
  `).all("guild", "active", "active");
  const closed = db.prepare(`
    SELECT id FROM member_reports
    WHERE guild_id = ? AND ((? = 'active' AND conversation_status != 'closed')
      OR (? = 'closed' AND conversation_status = 'closed'))
    ORDER BY id
  `).all("guild", "closed", "closed");

  assert.deepEqual(active, [{ id: 1 }]);
  assert.deepEqual(closed, [{ id: 2 }]);
});

test.after(() => {
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});
