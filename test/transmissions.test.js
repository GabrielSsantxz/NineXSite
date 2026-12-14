const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const { publicRoomList, normalizeGuestName, canJoinStreamRoom } = require("../src/transmissions");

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
