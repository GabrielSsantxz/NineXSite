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
    category TEXT NOT NULL DEFAULT 'support',
    priority TEXT NOT NULL DEFAULT 'normal',
    conversation_status TEXT NOT NULL DEFAULT 'waiting_staff',
    internal_note TEXT,
    resolution_reason TEXT,
    rating INTEGER,
    rating_comment TEXT,
    rating_deadline TEXT,
    rating_message_id TEXT,
    rating_dm_channel_id TEXT,
    control_message_id TEXT,
    first_response_at TEXT,
    last_member_message_at TEXT,
    last_staff_message_at TEXT,
    alert_sent_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    closed_at TEXT,
    archived_at TEXT,
    legacy_history_imported INTEGER NOT NULL DEFAULT 0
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
  CREATE TABLE IF NOT EXISTS ticket_messages (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    author_id TEXT NOT NULL,
    author_tag TEXT NOT NULL,
    author_type TEXT NOT NULL CHECK(author_type IN ('member', 'staff')),
    content TEXT NOT NULL DEFAULT '',
    attachments TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS ticket_messages_thread
    ON ticket_messages(ticket_id, sequence);
  CREATE TABLE IF NOT EXISTS ticket_transcripts (
    ticket_id INTEGER PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
    guild_id TEXT NOT NULL,
    content TEXT NOT NULL,
    message_count INTEGER NOT NULL DEFAULT 0,
    archived_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT
  );
  CREATE INDEX IF NOT EXISTS ticket_transcripts_expiry
    ON ticket_transcripts(guild_id, expires_at);
  CREATE TABLE IF NOT EXISTS ticket_macros (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    name TEXT NOT NULL,
    body TEXT NOT NULL,
    created_by TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(guild_id, name)
  );
  CREATE TABLE IF NOT EXISTS ticket_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL,
    uploader_id TEXT NOT NULL,
    original_name TEXT NOT NULL,
    content_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    storage_name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS ticket_attachments_thread
    ON ticket_attachments(ticket_id, message_id, id);
  CREATE TABLE IF NOT EXISTS ticket_webhooks (
    ticket_id INTEGER PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
    webhook_id TEXT NOT NULL,
    webhook_token TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS ticket_message_actors (
    discord_message_id TEXT PRIMARY KEY,
    ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    actor_id TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    actor_type TEXT NOT NULL CHECK(actor_type IN ('member', 'staff')),
    avatar_url TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS ticket_message_actors_thread
    ON ticket_message_actors(ticket_id, discord_message_id);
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
  CREATE TABLE IF NOT EXISTS community_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    starts_at TEXT NOT NULL,
    ends_at TEXT,
    location TEXT NOT NULL DEFAULT '',
    capacity INTEGER,
    announcement_channel_id TEXT,
    announcement_sent_at TEXT,
    reminder_sent_at TEXT,
    reminder_status TEXT NOT NULL DEFAULT 'pending'
      CHECK(reminder_status IN ('pending', 'sending', 'sent', 'failed', 'none')),
    announcement_error TEXT,
    status TEXT NOT NULL DEFAULT 'scheduled'
      CHECK(status IN ('scheduled', 'cancelled')),
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS community_events_schedule
    ON community_events(guild_id, status, starts_at);
  CREATE TABLE IF NOT EXISTS community_event_rsvps (
    event_id INTEGER NOT NULL REFERENCES community_events(id) ON DELETE CASCADE,
    guild_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_tag TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY(event_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS community_event_rsvps_guild
    ON community_event_rsvps(guild_id, event_id);
  CREATE TABLE IF NOT EXISTS operational_checkpoints (
    guild_id TEXT NOT NULL,
    checkpoint TEXT NOT NULL,
    completed_at TEXT NOT NULL,
    completed_by TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    PRIMARY KEY(guild_id, checkpoint)
  );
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
  CREATE TABLE IF NOT EXISTS member_watchlist (
    guild_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    member_tag TEXT NOT NULL,
    reason TEXT NOT NULL,
    risk TEXT NOT NULL DEFAULT 'medium' CHECK(risk IN ('low', 'medium', 'high')),
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY(guild_id, member_id)
  );
  CREATE TABLE IF NOT EXISTS scheduled_moderation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    target_tag TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('ban', 'kick', 'timeout', 'warn', 'unban', 'untimeout')),
    reason TEXT NOT NULL,
    duration_ms INTEGER,
    execute_at TEXT NOT NULL,
    created_by TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'done', 'cancelled', 'failed')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    executed_at TEXT,
    error TEXT
  );
  CREATE INDEX IF NOT EXISTS scheduled_moderation_due
    ON scheduled_moderation(guild_id, status, execute_at);
  CREATE TABLE IF NOT EXISTS internal_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    recipient_id TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'info',
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS internal_notifications_recipient
    ON internal_notifications(guild_id, recipient_id, read_at, created_at DESC);
  CREATE TABLE IF NOT EXISTS session_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    user_tag TEXT NOT NULL,
    event TEXT NOT NULL,
    ip_address TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS session_audit_user
    ON session_audit(guild_id, user_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS member_risk (
    guild_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    member_tag TEXT NOT NULL,
    score INTEGER NOT NULL DEFAULT 0,
    level TEXT NOT NULL DEFAULT 'low',
    reasons TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY(guild_id, member_id)
  );
  CREATE TABLE IF NOT EXISTS behavior_timeline (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    event TEXT NOT NULL,
    details TEXT NOT NULL,
    risk_delta INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS behavior_timeline_member
    ON behavior_timeline(guild_id, member_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS moderation_workflows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    name TEXT NOT NULL,
    trigger_action TEXT NOT NULL,
    trigger_count INTEGER NOT NULL DEFAULT 1,
    trigger_days INTEGER NOT NULL DEFAULT 30,
    target_action TEXT NOT NULL,
    duration_ms INTEGER,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS approval_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    requester_id TEXT NOT NULL,
    requester_tag TEXT NOT NULL,
    target_id TEXT NOT NULL,
    target_tag TEXT NOT NULL,
    action TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
    approver_id TEXT,
    approver_tag TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT
  );
  CREATE TABLE IF NOT EXISTS incident_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'medium',
    title TEXT NOT NULL,
    details TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    resolved_at TEXT
  );
  CREATE TABLE IF NOT EXISTS reputation (
    guild_id TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    subject_tag TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('member', 'staff')),
    score INTEGER NOT NULL DEFAULT 50,
    samples INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY(guild_id, subject_id, kind)
  );
  CREATE TABLE IF NOT EXISTS assistant_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    input TEXT NOT NULL,
    output TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS public_status (
    guild_id TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'operational',
    message TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS roster_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(guild_id, id)
  );
  CREATE INDEX IF NOT EXISTS roster_categories_order
    ON roster_categories(guild_id, sort_order, id);
  CREATE UNIQUE INDEX IF NOT EXISTS roster_categories_name
    ON roster_categories(guild_id, name);
  CREATE TABLE IF NOT EXISTS roster_members (
    guild_id TEXT NOT NULL,
    discord_id TEXT NOT NULL,
    category_id INTEGER REFERENCES roster_categories(id) ON DELETE SET NULL,
    display_name TEXT NOT NULL DEFAULT '',
    role_label TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    social_links TEXT NOT NULL DEFAULT '[]',
    music_title TEXT NOT NULL DEFAULT '',
    music_artist TEXT NOT NULL DEFAULT '',
    music_url TEXT NOT NULL DEFAULT '',
    music_cover TEXT NOT NULL DEFAULT '',
    banner_url TEXT NOT NULL DEFAULT '',
    discord_banner_url TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY(guild_id, discord_id)
  );
  CREATE INDEX IF NOT EXISTS roster_members_order
    ON roster_members(guild_id, is_active, category_id, sort_order, discord_id);
`);

for (const [table, column, definition] of [
  ["moderation_actions", "evidence_url", "TEXT"],
  ["roster_members", "banner_url", "TEXT NOT NULL DEFAULT ''"],
  ["roster_members", "discord_banner_url", "TEXT NOT NULL DEFAULT ''"],
  ["moderation_appeals", "member_avatar", "TEXT"],
  ["moderation_appeals", "assignee_id", "TEXT"],
  ["moderation_appeals", "assignee_tag", "TEXT"],
  ["moderation_appeals", "assigned_at", "TEXT"],
  ["moderation_appeals", "reversal_status", "TEXT"],
  ["moderation_appeals", "reversal_action_id", "INTEGER"],
  ["tickets", "first_response_at", "TEXT"],
  ["tickets", "category", "TEXT NOT NULL DEFAULT 'support'"],
  ["tickets", "priority", "TEXT NOT NULL DEFAULT 'normal'"],
  ["tickets", "conversation_status", "TEXT NOT NULL DEFAULT 'waiting_staff'"],
  ["tickets", "resolution_reason", "TEXT"],
  ["tickets", "rating", "INTEGER"],
  ["tickets", "rating_comment", "TEXT"],
  ["tickets", "last_member_message_at", "TEXT"],
  ["tickets", "last_staff_message_at", "TEXT"],
  ["tickets", "alert_sent_at", "TEXT"],
  ["tickets", "archived_at", "TEXT"],
  ["member_reports", "conversation_status", "TEXT NOT NULL DEFAULT 'waiting_staff' CHECK(conversation_status IN ('waiting_staff', 'waiting_member', 'closed'))"],
  ["member_reports", "updated_at", "TEXT NOT NULL DEFAULT ''"],
  ["member_reports", "assignee_id", "TEXT"],
  ["member_reports", "assignee_tag", "TEXT"],
]) {
  if (!db.pragma(`table_info(${table})`).some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

db.exec(`CREATE INDEX IF NOT EXISTS member_reports_conversation_queue
  ON member_reports(guild_id, conversation_status, updated_at DESC)`);
db.exec(`CREATE INDEX IF NOT EXISTS moderation_appeals_assignee
  ON moderation_appeals(guild_id, status, assignee_id, created_at DESC)`);
db.exec(`CREATE INDEX IF NOT EXISTS tickets_queue
  ON tickets(guild_id, status, category, priority, updated_at DESC)`);
db.exec(`
  UPDATE tickets SET conversation_status = 'resolved'
    WHERE status = 'closed' AND conversation_status != 'resolved';
  UPDATE tickets SET conversation_status = 'waiting_member'
    WHERE status = 'open' AND first_response_at IS NOT NULL
      AND COALESCE(last_member_message_at, created_at)
        <= COALESCE(last_staff_message_at, first_response_at, '');
`);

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

const ticketColumns = new Set(db.pragma("table_info(tickets)").map((column) => column.name));
for (const [column, definition] of [
  ["rating_deadline", "TEXT"],
  ["rating_message_id", "TEXT"],
  ["rating_dm_channel_id", "TEXT"],
  ["control_message_id", "TEXT"],
  ["legacy_history_imported", "INTEGER NOT NULL DEFAULT 0"],
]) {
  if (!ticketColumns.has(column)) db.exec(`ALTER TABLE tickets ADD COLUMN ${column} ${definition}`);
}

const ticketAttachmentColumns = new Set(db.pragma("table_info(ticket_attachments)").map((column) => column.name));
if (!ticketAttachmentColumns.has("message_id")) {
  db.exec("ALTER TABLE ticket_attachments ADD COLUMN message_id TEXT NOT NULL DEFAULT ''");
  db.exec("UPDATE ticket_attachments SET message_id = discord_message_id WHERE message_id = ''");
}
db.exec(`CREATE INDEX IF NOT EXISTS ticket_attachments_by_message
  ON ticket_attachments(ticket_id, message_id, id)`);

module.exports = db;
