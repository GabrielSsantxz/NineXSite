const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ninex-backup-tests-"));
process.env.DATABASE_PATH = path.join(tempDir, "backup.sqlite");
const db = require("../src/database");
const {
  exportGuildBackup,
  restoreGuildBackup,
  verifyGuildBackup,
} = require("../src/backups");

test.after(() => {
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test("validates a backup by restoring it in an isolated database", async () => {
  const startsAt = new Date(Date.now() + 60 * 60_000).toISOString();
  const event = db.prepare(`
    INSERT INTO community_events (guild_id, title, starts_at, created_by)
    VALUES ('guild', 'Test event', ?, 'staff')
  `).run(startsAt);
  db.prepare(`
    INSERT INTO community_event_rsvps (event_id, guild_id, user_id, user_tag)
    VALUES (?, 'guild', 'member', 'Member')
  `).run(event.lastInsertRowid);
  const backup = exportGuildBackup(db, "guild");

  const verified = await verifyGuildBackup(db, backup, "guild");
  assert.equal(verified.inserted, 2);
  assert.equal(verified.skipped, 0);

  assert.throws(() => restoreGuildBackup(db, backup, "other-guild"), { status: 400 });
  await assert.rejects(
    verifyGuildBackup(db, { ...backup, data: { ...backup.data, unknown: [] } }, "guild"),
    { status: 400 },
  );
});

test("merges missing records without overwriting existing rows", () => {
  const event = db.prepare(`
    INSERT INTO community_events (guild_id, title, starts_at, created_by)
    VALUES ('guild', 'Restorable event', ?, 'staff')
  `).run(new Date(Date.now() + 60 * 60_000).toISOString());
  db.prepare(`
    INSERT INTO community_event_rsvps (event_id, guild_id, user_id, user_tag)
    VALUES (?, 'guild', 'member-restore', 'Member')
  `).run(event.lastInsertRowid);
  const backup = exportGuildBackup(db, "guild");

  db.prepare("DELETE FROM community_events WHERE id = ?").run(event.lastInsertRowid);
  const restored = restoreGuildBackup(db, backup, "guild");
  assert.equal(restored.inserted, 2);
  assert.equal(db.prepare("SELECT title FROM community_events WHERE id = ?").get(event.lastInsertRowid).title, "Restorable event");

  db.prepare("UPDATE community_events SET title = 'Keep current data' WHERE id = ?").run(event.lastInsertRowid);
  const replayed = restoreGuildBackup(db, backup, "guild");
  assert.equal(replayed.inserted, 0);
  assert.ok(replayed.skipped >= 2);
  assert.equal(db.prepare("SELECT title FROM community_events WHERE id = ?").get(event.lastInsertRowid).title, "Keep current data");
});

test("exports and restores guild-scoped ticket messages without mixing other servers", async () => {
  const ticket = db.prepare(`
    INSERT INTO tickets (guild_id, subject, requester_id, requester_tag)
    VALUES ('guild', 'Backup ticket', 'member-1', 'Member One')
  `).run();
  db.prepare(`
    INSERT INTO ticket_messages (id, ticket_id, author_id, author_tag, author_type, content, attachments)
    VALUES ('message-backup', ?, 'member-1', 'Member One', 'member', 'Message content', '[]')
  `).run(ticket.lastInsertRowid);
  db.prepare(`
    INSERT INTO ticket_notes (ticket_id, actor_id, actor_tag, note)
    VALUES (?, 'staff-1', 'Staff', 'Internal note')
  `).run(ticket.lastInsertRowid);
  const otherTicket = db.prepare(`
    INSERT INTO tickets (guild_id, subject, requester_id, requester_tag)
    VALUES ('other-guild', 'Private ticket', 'member-2', 'Other Member')
  `).run();
  db.prepare(`
    INSERT INTO ticket_messages (id, ticket_id, author_id, author_tag, author_type, content, attachments)
    VALUES ('other-message', ?, 'member-2', 'Other Member', 'member', 'Private content', '[]')
  `).run(otherTicket.lastInsertRowid);
  const backup = exportGuildBackup(db, "guild");

  assert.equal(backup.data.ticket_messages.length, 1);
  assert.equal(backup.data.ticket_messages[0].content, "Message content");
  assert.equal(backup.data.ticket_notes.length, 1);
  const verified = await verifyGuildBackup(db, backup, "guild");
  assert.equal(verified.inserted, Object.values(backup.data).reduce((total, rows) => total + rows.length, 0));
  assert.equal(verified.skipped, 0);

  db.prepare("DELETE FROM tickets WHERE id = ?").run(ticket.lastInsertRowid);
  const restored = restoreGuildBackup(db, backup, "guild");
  assert.equal(restored.inserted, 3);
  assert.equal(db.prepare("SELECT content FROM ticket_messages WHERE id = ?").get("message-backup").content, "Message content");
  assert.equal(db.prepare("SELECT content FROM ticket_messages WHERE id = ?").get("other-message").content, "Private content");
});
