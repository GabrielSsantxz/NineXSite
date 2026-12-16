const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ninex-community-event-tests-"));
process.env.DATABASE_PATH = path.join(tempDir, "events.sqlite");
const db = require("../src/database");
const {
  claimDueEventReminders,
  normalizeEventInput,
  setEventRsvp,
} = require("../src/community-events");

function createEvent({ guildId = "guild", startsAt = new Date(Date.now() + 2 * 60 * 60_000).toISOString(), capacity = 2 } = {}) {
  const result = db.prepare(`
    INSERT INTO community_events
      (guild_id, title, starts_at, capacity, announcement_channel_id, created_by)
    VALUES (?, 'Community night', ?, ?, '12345678901234567', 'staff')
  `).run(guildId, startsAt, capacity);
  return Number(result.lastInsertRowid);
}

test.after(() => {
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test("validates and normalizes scheduled event input", () => {
  const now = Date.now();
  const event = normalizeEventInput({
    title: "  Noite de jogos ",
    description: "  Vamos jogar juntos. ",
    startsAt: new Date(now + 2 * 60_000).toISOString(),
    endsAt: new Date(now + 62 * 60_000).toISOString(),
    location: "Sala principal",
    capacity: "25",
    channelId: "12345678901234567",
  }, now);

  assert.equal(event.title, "Noite de jogos");
  assert.equal(event.description, "Vamos jogar juntos.");
  assert.equal(event.capacity, 25);
  assert.equal(event.channelId, "12345678901234567");
  assert.throws(() => normalizeEventInput({
    title: "x",
    startsAt: new Date(now + 10_000).toISOString(),
  }, now), { status: 400 });
});

test("enforces event capacity and lets a member cancel and rejoin", () => {
  const eventId = createEvent();
  assert.deepEqual(setEventRsvp(db, {
    eventId, guildId: "guild", userId: "member-1", userTag: "Member One",
  }), { attending: true, count: 1 });
  assert.deepEqual(setEventRsvp(db, {
    eventId, guildId: "guild", userId: "member-2", userTag: "Member Two",
  }), { attending: true, count: 2 });
  assert.throws(() => setEventRsvp(db, {
    eventId, guildId: "guild", userId: "member-3", userTag: "Member Three",
  }), { status: 409 });
  assert.deepEqual(setEventRsvp(db, {
    eventId, guildId: "guild", userId: "member-1", userTag: "Member One",
  }), { attending: false, count: 1 });
  assert.deepEqual(setEventRsvp(db, {
    eventId, guildId: "guild", userId: "member-3", userTag: "Member Three",
  }), { attending: true, count: 2 });
  assert.throws(() => setEventRsvp(db, {
    eventId, guildId: "another-guild", userId: "member-4", userTag: "Member Four",
  }), { status: 404 });
});

test("claims due reminders once and excludes events outside the reminder window", () => {
  const now = new Date(Date.now() + 5_000);
  const dueId = createEvent({
    startsAt: new Date(now.getTime() + 30 * 60_000).toISOString(),
  });
  createEvent({ startsAt: new Date(now.getTime() + 2 * 60 * 60_000).toISOString() });
  const due = claimDueEventReminders(db, "guild", now);

  assert.deepEqual(due.map((event) => event.id), [dueId]);
  assert.deepEqual(claimDueEventReminders(db, "guild", now), []);
  assert.equal(db.prepare("SELECT reminder_status FROM community_events WHERE id = ?").get(dueId).reminder_status, "sending");
});
