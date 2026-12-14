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
    evidence_url TEXT,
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
    first_response_at TEXT,
    last_member_message_at TEXT,
    last_staff_message_at TEXT,
    alert_sent_at TEXT,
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
  CREATE TABLE IF NOT EXISTS moderation_appeals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    action_id INTEGER NOT NULL REFERENCES moderation_actions(id),
    member_id TEXT NOT NULL,
    member_tag TEXT NOT NULL,
    member_avatar TEXT,
    statement TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK(status IN ('pending', 'accepted', 'rejected')),
    reviewer_id TEXT,
    reviewer_tag TEXT,
    decision TEXT,
    assignee_id TEXT,
    assignee_tag TEXT,
    assigned_at TEXT,
    reversal_status TEXT,
    reversal_action_id INTEGER REFERENCES moderation_actions(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    reviewed_at TEXT,
    UNIQUE(guild_id, action_id)
  );
  CREATE INDEX IF NOT EXISTS moderation_appeals_queue
    ON moderation_appeals(guild_id, status, created_at DESC);
  CREATE TABLE IF NOT EXISTS moderation_appeal_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    appeal_id INTEGER NOT NULL REFERENCES moderation_appeals(id) ON DELETE CASCADE,
    guild_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    actor_tag TEXT NOT NULL,
    note TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS moderation_appeal_notes_thread
    ON moderation_appeal_notes(guild_id, appeal_id, created_at);
  CREATE TABLE IF NOT EXISTS moderation_appeal_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    appeal_id INTEGER NOT NULL REFERENCES moderation_appeals(id) ON DELETE CASCADE,
    guild_id TEXT NOT NULL,
    uploader_id TEXT NOT NULL,
    original_name TEXT NOT NULL,
    content_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    storage_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS moderation_appeal_attachments_thread
    ON moderation_appeal_attachments(guild_id, appeal_id, id);
  CREATE TABLE IF NOT EXISTS member_reports (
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
    reviewed_at TEXT,
    conversation_status TEXT NOT NULL DEFAULT 'waiting_staff'
      CHECK(conversation_status IN ('waiting_staff', 'waiting_member', 'closed')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS member_reports_queue
    ON member_reports(guild_id, status, created_at DESC);
  CREATE TABLE IF NOT EXISTS member_report_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL REFERENCES member_reports(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL,
    author_tag TEXT NOT NULL,
    author_type TEXT NOT NULL CHECK(author_type IN ('reporter', 'staff')),
    body TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS member_report_messages_thread
    ON member_report_messages(report_id, id);
  CREATE TABLE IF NOT EXISTS member_report_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL REFERENCES member_reports(id) ON DELETE CASCADE,
    message_id INTEGER NOT NULL REFERENCES member_report_messages(id) ON DELETE CASCADE,
    uploader_id TEXT NOT NULL,
    original_name TEXT NOT NULL,
    content_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    storage_name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS member_report_attachments_thread
    ON member_report_attachments(report_id, message_id);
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
  CREATE TABLE IF NOT EXISTS stream_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    name TEXT NOT NULL,
    starts_at TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_tag TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK(status IN ('pending', 'live', 'cancelled', 'failed')),
    room_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    error TEXT
  );
  CREATE INDEX IF NOT EXISTS stream_schedules_due
    ON stream_schedules(guild_id, status, starts_at);
`);

for (const [table, column, definition] of [
  ["moderation_actions", "evidence_url", "TEXT"],
  ["moderation_appeals", "member_avatar", "TEXT"],
  ["moderation_appeals", "assignee_id", "TEXT"],
  ["moderation_appeals", "assignee_tag", "TEXT"],
  ["moderation_appeals", "assigned_at", "TEXT"],
  ["moderation_appeals", "reversal_status", "TEXT"],
  ["moderation_appeals", "reversal_action_id", "INTEGER"],
  ["tickets", "first_response_at", "TEXT"],
  ["tickets", "last_member_message_at", "TEXT"],
  ["tickets", "last_staff_message_at", "TEXT"],
  ["tickets", "alert_sent_at", "TEXT"],
  ["member_reports", "conversation_status", "TEXT NOT NULL DEFAULT 'waiting_staff' CHECK(conversation_status IN ('waiting_staff', 'waiting_member', 'closed'))"],
  ["member_reports", "updated_at", "TEXT NOT NULL DEFAULT ''"],
]) {
  if (!db.pragma(`table_info(${table})`).some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

db.exec(`CREATE INDEX IF NOT EXISTS member_reports_conversation_queue
  ON member_reports(guild_id, conversation_status, updated_at DESC)`);
db.exec(`CREATE INDEX IF NOT EXISTS moderation_appeals_assignee
  ON moderation_appeals(guild_id, status, assignee_id, created_at DESC)`);

db.exec(`
  UPDATE member_reports SET updated_at = created_at WHERE updated_at = '';
  UPDATE member_reports SET conversation_status = 'closed'
    WHERE status IN ('resolved', 'dismissed') AND conversation_status = 'waiting_staff';
  INSERT INTO member_report_messages (report_id, author_id, author_tag, author_type, body, created_at)
  SELECT r.id, r.reporter_id, r.reporter_tag, 'reporter', r.description, r.created_at
  FROM member_reports r
  WHERE NOT EXISTS (
    SELECT 1 FROM member_report_messages m WHERE m.report_id = r.id
  );
  INSERT INTO member_report_messages (report_id, author_id, author_tag, author_type, body, created_at)
  SELECT r.id, COALESCE(r.reviewer_id, 'SYSTEM'), COALESCE(r.reviewer_tag, 'Equipe'),
    'staff', r.decision, COALESCE(r.reviewed_at, r.updated_at)
  FROM member_reports r
  WHERE r.decision IS NOT NULL AND TRIM(r.decision) != ''
    AND NOT EXISTS (
      SELECT 1 FROM member_report_messages m
      WHERE m.report_id = r.id AND m.author_type = 'staff' AND m.body = r.decision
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
