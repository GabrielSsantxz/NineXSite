const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const { AppealFilterError, listAppeals, parseAppealFilters } = require("../src/appeals");

function makeDatabase() {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE moderation_actions (
      id INTEGER PRIMARY KEY,
      guild_id TEXT NOT NULL,
      actor_tag TEXT NOT NULL,
      action TEXT NOT NULL,
      reason TEXT NOT NULL,
      duration_ms INTEGER,
      evidence_url TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE moderation_appeals (
      id INTEGER PRIMARY KEY,
      guild_id TEXT NOT NULL,
      action_id INTEGER NOT NULL,
      member_id TEXT NOT NULL,
      member_tag TEXT NOT NULL,
      member_avatar TEXT,
      statement TEXT NOT NULL,
      status TEXT NOT NULL,
      reviewer_tag TEXT,
      decision TEXT,
      created_at TEXT NOT NULL
    );
  `);
  const addCase = db.prepare(`
    INSERT INTO moderation_actions (id, guild_id, actor_tag, action, reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const addAppeal = db.prepare(`
    INSERT INTO moderation_appeals
      (id, guild_id, action_id, member_id, member_tag, statement, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  addCase.run(1, "guild-a", "Moderator", "warn", "Spam", "2026-12-01 10:00:00");
  addCase.run(2, "guild-a", "Moderator", "ban", "Abuse", "2026-12-02 10:00:00");
  addCase.run(3, "guild-a", "Moderator", "timeout", "Flood", "2026-12-03 10:00:00");
  addCase.run(4, "guild-b", "Moderator", "warn", "Other server", "2026-12-03 10:00:00");
  addAppeal.run(1, "guild-a", 1, "123456789012345678", "member_one", "Please review this warning", "pending", "2026-12-01 11:00:00");
  addAppeal.run(2, "guild-a", 2, "223456789012345678", "member_two", "Please review this ban", "accepted", "2026-12-02 11:00:00");
  addAppeal.run(3, "guild-a", 3, "323456789012345678", "member_three", "Please review this timeout", "pending", "2026-12-03 11:00:00");
  addAppeal.run(4, "guild-b", 4, "423456789012345678", "member_other", "Another server appeal", "pending", "2026-12-03 11:00:00");
  return db;
}

test("validates appeal filters and rejects invalid dates, statuses, and ranges", () => {
  assert.deepEqual(parseAppealFilters({
    status: "accepted",
    action: "ban",
    q: " member ",
    from: "2026-12-01",
    to: "2026-12-14",
    limit: "10",
    offset: "20",
  }), {
    status: "accepted",
    action: "ban",
    search: "member",
    from: "2026-12-01",
    to: "2026-12-14",
    limit: 10,
    offset: 20,
  });
  assert.throws(() => parseAppealFilters({ from: "2026-02-30" }), AppealFilterError);
  assert.throws(() => parseAppealFilters({ status: "all" }), AppealFilterError);
  assert.throws(() => parseAppealFilters({ from: "2026-12-02", to: "2026-12-01" }), AppealFilterError);
});

test("lists only the staff guild and returns independent status totals", () => {
  const db = makeDatabase();
  const result = listAppeals(db, "guild-a", parseAppealFilters({ status: "pending" }));

  assert.deepEqual(result.counts, { pending: 2, accepted: 1, rejected: 0 });
  assert.equal(result.total, 2);
  assert.equal(result.appeals[0].case_actor_tag, "Moderator");
  assert.equal(result.appeals[0].case_reason, "Flood");
  db.close();
});

test("filters by member, case type, date, and paginates without wildcard broadening", () => {
  const db = makeDatabase();
  const result = listAppeals(db, "guild-a", parseAppealFilters({
    status: "pending",
    q: "member_three",
    action: "timeout",
    from: "2026-12-03",
    to: "2026-12-03",
    limit: "1",
    offset: "0",
  }));
  assert.equal(result.total, 1);
  assert.equal(result.appeals[0].member_tag, "member_three");

  const noWildcard = listAppeals(db, "guild-a", parseAppealFilters({
    status: "pending",
    q: "%",
  }));
  assert.equal(noWildcard.total, 0);

  const secondPage = listAppeals(db, "guild-a", parseAppealFilters({
    status: "pending",
    limit: "1",
    offset: "1",
  }));
  assert.equal(secondPage.total, 2);
  assert.equal(secondPage.appeals[0].member_tag, "member_one");
  db.close();
});
