const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const {
  publicRoomList,
  normalizeGuestName,
  canJoinStreamRoom,
  claimDueStreamSchedules,
} = require("../src/transmissions");

test("guests can enter public rooms and private rooms only with the invite code", () => {
  const publicRoom = { is_private: 0, owner_id: "owner", code: "PUBLIC01" };
  const privateRoom = { is_private: 1, owner_id: "owner", code: "PRIVATE1" };

  assert.equal(canJoinStreamRoom(publicRoom, "guest_1", ""), true);
  assert.equal(canJoinStreamRoom(privateRoom, "guest_1", ""), false);
  assert.equal(canJoinStreamRoom(privateRoom, "guest_1", "private1"), true);
  assert.equal(canJoinStreamRoom(privateRoom, "owner", ""), true);
});

test("guest display names are normalized and bounded", () => {
  assert.equal(normalizeGuestName("  Alex   Silva  "), "Alex Silva");
  assert.equal(normalizeGuestName("a"), null);
  assert.equal(normalizeGuestName("<script>"), null);
  assert.equal(normalizeGuestName("x".repeat(40)).length, 32);
  assert.equal(normalizeGuestName(null), null);
});

test("publicRoomList exposes only active public rooms from the requested guild", () => {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE stream_rooms (
      id TEXT PRIMARY KEY, guild_id TEXT, name TEXT, code TEXT, is_private INTEGER,
      max_participants INTEGER, owner_id TEXT, owner_tag TEXT, broadcaster_id TEXT,
      status TEXT, created_at TEXT
    );
    CREATE TABLE stream_members (room_id TEXT, left_at TEXT);
    INSERT INTO stream_rooms VALUES
      ('public', 'guild-a', 'Public room', 'PUBLIC01', 0, 12, 'owner-a', 'owner#1', NULL, 'active', '2025-01-03'),
      ('private', 'guild-a', 'Private room', 'PRIVATE1', 1, 12, 'owner-a', 'owner#1', NULL, 'active', '2025-01-02'),
      ('closed', 'guild-a', 'Closed room', 'CLOSED01', 0, 12, 'owner-a', 'owner#1', NULL, 'closed', '2025-01-01'),
      ('other-guild', 'guild-b', 'Other room', 'OTHER001', 0, 12, 'owner-b', 'owner#2', NULL, 'active', '2025-01-04');
    INSERT INTO stream_members VALUES ('public', NULL), ('public', '2025-01-01'), ('private', NULL);
  `);

  assert.deepEqual(publicRoomList(db, "guild-a"), [{
    id: "public",
    name: "Public room",
    max_participants: 12,
    is_live: 0,
    participant_count: 1,
  }]);

  db.close();
});

test("agenda publica salas vencidas uma única vez e preserva o criador", () => {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE stream_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, name TEXT, starts_at TEXT,
      created_by TEXT, created_tag TEXT, status TEXT DEFAULT 'pending', room_id TEXT, error TEXT
    );
    CREATE TABLE stream_rooms (
      id TEXT PRIMARY KEY, guild_id TEXT, name TEXT, code TEXT UNIQUE, is_private INTEGER,
      max_participants INTEGER, owner_id TEXT, owner_tag TEXT, status TEXT
    );
    CREATE TABLE stream_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT, room_id TEXT, actor_id TEXT,
      actor_tag TEXT, target_id TEXT, action TEXT, details TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO stream_schedules (guild_id, name, starts_at, created_by, created_tag)
      VALUES ('guild', 'Sala marcada', '2026-12-14T10:00:00.000Z', 'creator', 'creator#1');
  `);

  const activated = claimDueStreamSchedules(db, "guild", "2026-12-14T10:01:00.000Z");
  assert.equal(activated.length, 1);
  assert.equal(activated[0].name, "Sala marcada");
  assert.equal(db.prepare("SELECT status FROM stream_schedules WHERE id = 1").get().status, "live");
  assert.equal(db.prepare("SELECT owner_id FROM stream_rooms WHERE id = ?").get(activated[0].roomId).owner_id, "creator");
  assert.deepEqual(claimDueStreamSchedules(db, "guild", "2026-12-14T10:02:00.000Z"), []);
  db.close();
});
