const fs = require("node:fs");
const path = require("node:path");
const Database = require("better-sqlite3");
const { getDatabasePath } = require("./database-path");

const databasePath = getDatabasePath();
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const db = new Database(databasePath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
  CREATE TABLE IF NOT EXISTS moderation_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    actor_tag TEXT NOT NULL,
    target_id TEXT NOT NULL,
    target_tag TEXT NOT NULL,
    action TEXT NOT NULL,
    reason TEXT NOT NULL,
    duration_ms INTEGER,
    related_id INTEGER REFERENCES moderation_actions(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS moderation_guild_time ON moderation_actions(guild_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS moderation_target ON moderation_actions(guild_id, target_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS activity_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    actor_tag TEXT NOT NULL,
    target_id TEXT NOT NULL,
    target_tag TEXT NOT NULL,
    action TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS activity_guild_time ON activity_events(guild_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS member_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    actor_tag TEXT NOT NULL,
    note TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    channel_id TEXT,
    subject TEXT NOT NULL,
    requester_id TEXT NOT NULL,
    requester_tag TEXT NOT NULL,
    assignee_id TEXT,
    assignee_tag TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'closed')),
    internal_note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    closed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS tickets_guild_status ON tickets(guild_id, status, updated_at DESC);
  CREATE TABLE IF NOT EXISTS ticket_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    actor_id TEXT NOT NULL,
    actor_tag TEXT NOT NULL,
    note TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS guild_settings (
    guild_id TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (guild_id, key)
  );
  CREATE TABLE IF NOT EXISTS scheduled_announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    content TEXT NOT NULL,
    send_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK(status IN ('pending', 'sending', 'sent', 'failed', 'cancelled')),
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    sent_at TEXT,
    error TEXT
  );
  CREATE INDEX IF NOT EXISTS scheduled_announcements_due
    ON scheduled_announcements(guild_id, status, send_at);
  CREATE TABLE IF NOT EXISTS role_permissions (
    guild_id TEXT NOT NULL,
    role_id TEXT NOT NULL,
    rank INTEGER NOT NULL,
    permissions TEXT NOT NULL,
    updated_by TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (guild_id, role_id)
  );
  CREATE TABLE IF NOT EXISTS stream_settings (
    guild_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    max_participants INTEGER NOT NULL DEFAULT 12,
    allow_private INTEGER NOT NULL DEFAULT 1,
    updated_by TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS stream_rooms (
    id TEXT PRIMARY KEY,
    guild_id TEXT NOT NULL,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    is_private INTEGER NOT NULL DEFAULT 0,
    max_participants INTEGER NOT NULL DEFAULT 12,
    owner_id TEXT NOT NULL,
    owner_tag TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active'
      CHECK(status IN ('active', 'closed')),
    broadcaster_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    closed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS stream_rooms_guild_status
    ON stream_rooms(guild_id, status);
  CREATE TABLE IF NOT EXISTS stream_members (
    room_id TEXT NOT NULL REFERENCES stream_rooms(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    user_tag TEXT NOT NULL,
    is_guest INTEGER NOT NULL DEFAULT 0,
    role TEXT NOT NULL DEFAULT 'participant'
      CHECK(role IN ('owner', 'moderator', 'participant')),
    can_publish INTEGER NOT NULL DEFAULT 1,
    joined_at TEXT NOT NULL DEFAULT (datetime('now')),
    left_at TEXT,
    PRIMARY KEY(room_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS stream_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id TEXT NOT NULL REFERENCES stream_rooms(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    user_tag TEXT NOT NULL,
    is_guest INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS stream_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    room_id TEXT,
    actor_id TEXT NOT NULL,
    actor_tag TEXT NOT NULL,
    target_id TEXT,
    action TEXT NOT NULL,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

if (!db.pragma("table_info(stream_members)").some((column) => column.name === "is_guest")) {
  db.exec("ALTER TABLE stream_members ADD COLUMN is_guest INTEGER NOT NULL DEFAULT 0");
}
if (!db.pragma("table_info(stream_messages)").some((column) => column.name === "is_guest")) {
  db.exec("ALTER TABLE stream_messages ADD COLUMN is_guest INTEGER NOT NULL DEFAULT 0");
}

if (!db.pragma("table_info(role_permissions)").some((column) => column.name === "site_access")) {
  db.exec("ALTER TABLE role_permissions ADD COLUMN site_access INTEGER NOT NULL DEFAULT 1");
}

module.exports = db;
