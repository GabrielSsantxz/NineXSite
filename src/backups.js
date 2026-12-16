const fsPromises = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const Database = require("better-sqlite3");

const BACKUP_FORMAT = "ninex-guild-backup";
const BACKUP_VERSION = 1;
const MAX_BACKUP_ROWS = 100_000;

const BACKUP_TABLES = [
  "activity_events",
  "member_notes",
  "guild_settings",
  "role_permissions",
  "tickets",
  "ticket_messages",
  "ticket_notes",
  "ticket_transcripts",
  "moderation_actions",
  "moderation_appeals",
  "moderation_appeal_notes",
  "member_reports",
  "member_report_messages",
  "scheduled_announcements",
  "stream_settings",
  "stream_rooms",
  "stream_members",
  "stream_messages",
  "stream_events",
  "stream_schedules",
  "member_watchlist",
  "scheduled_moderation",
  "internal_notifications",
  "session_audit",
  "member_risk",
  "behavior_timeline",
  "moderation_workflows",
  "approval_requests",
  "incident_events",
  "reputation",
  "assistant_history",
  "public_status",
  "roster_categories",
  "roster_members",
  "community_events",
  "community_event_rsvps",
];

const DERIVED_BACKUP_QUERIES = {
  ticket_messages: `
    SELECT m.*, t.guild_id FROM ticket_messages m
    JOIN tickets t ON t.id = m.ticket_id WHERE t.guild_id = ?
  `,
  ticket_notes: `
    SELECT n.*, t.guild_id FROM ticket_notes n
    JOIN tickets t ON t.id = n.ticket_id WHERE t.guild_id = ?
  `,
  member_report_messages: `
    SELECT m.*, r.guild_id FROM member_report_messages m
    JOIN member_reports r ON r.id = m.report_id WHERE r.guild_id = ?
  `,
  stream_members: `
    SELECT m.*, r.guild_id FROM stream_members m
    JOIN stream_rooms r ON r.id = m.room_id WHERE r.guild_id = ?
  `,
  stream_messages: `
    SELECT m.*, r.guild_id FROM stream_messages m
    JOIN stream_rooms r ON r.id = m.room_id WHERE r.guild_id = ?
  `,
};

const DERIVED_BACKUP_TABLES = new Set(Object.keys(DERIVED_BACKUP_QUERIES));
const DERIVED_BACKUP_DELETE_QUERIES = {
  ticket_messages: "DELETE FROM ticket_messages WHERE ticket_id IN (SELECT id FROM tickets WHERE guild_id = ?)",
  ticket_notes: "DELETE FROM ticket_notes WHERE ticket_id IN (SELECT id FROM tickets WHERE guild_id = ?)",
  member_report_messages: "DELETE FROM member_report_messages WHERE report_id IN (SELECT id FROM member_reports WHERE guild_id = ?)",
  stream_members: "DELETE FROM stream_members WHERE room_id IN (SELECT id FROM stream_rooms WHERE guild_id = ?)",
  stream_messages: "DELETE FROM stream_messages WHERE room_id IN (SELECT id FROM stream_rooms WHERE guild_id = ?)",
};

function deleteGuildRows(db, table, guildId) {
  const query = DERIVED_BACKUP_DELETE_QUERIES[table]
    || `DELETE FROM "${table}" WHERE guild_id = ?`;
  db.prepare(query).run(guildId);
}

function backupError(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function exportGuildBackup(db, guildId, exportedAt = new Date().toISOString()) {
  const data = {};
  for (const table of BACKUP_TABLES) {
    data[table] = db.prepare(DERIVED_BACKUP_QUERIES[table]
      || `SELECT * FROM "${table}" WHERE guild_id = ?`).all(guildId);
  }
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt, guildId, data };
}

function validateGuildBackup(db, backup, expectedGuildId) {
  if (!backup || typeof backup !== "object" || Array.isArray(backup)
    || backup.format !== BACKUP_FORMAT || backup.version !== BACKUP_VERSION
    || backup.guildId !== expectedGuildId || !backup.data
    || typeof backup.data !== "object" || Array.isArray(backup.data)) {
    throw backupError("O arquivo não é um backup NineX compatível com este servidor.");
  }

  const unknownTables = Object.keys(backup.data).filter((table) => !BACKUP_TABLES.includes(table));
  if (unknownTables.length) throw backupError("O backup contém tabelas não reconhecidas.");

  const tables = {};
  let totalRows = 0;
  for (const table of BACKUP_TABLES) {
    const rows = backup.data[table] ?? [];
    if (!Array.isArray(rows)) throw backupError(`A tabela ${table} não contém uma lista válida.`);
    totalRows += rows.length;
    if (totalRows > MAX_BACKUP_ROWS) throw backupError("O backup excede o limite de registros permitido.");

    const schema = db.pragma(`table_info("${table}")`);
    const columns = new Set(schema.map((column) => column.name));
    const primaryKey = schema.filter((column) => column.pk > 0)
      .sort((a, b) => a.pk - b.pk).map((column) => column.name);
    if ((!columns.has("guild_id") && !DERIVED_BACKUP_TABLES.has(table)) || !primaryKey.length) {
      throw new Error(`A tabela de backup ${table} não possui o esquema esperado.`);
    }

    tables[table] = rows.map((row) => {
      if (!row || typeof row !== "object" || Array.isArray(row)
        || row.guild_id !== expectedGuildId
        || Object.keys(row).some((column) =>
          !(column === "guild_id" && DERIVED_BACKUP_TABLES.has(table)) && !columns.has(column))
        || primaryKey.some((column) => row[column] === undefined || row[column] === null)
        || Object.values(row).some((value) => value !== null
          && !["string", "number"].includes(typeof value))
        || Object.values(row).some((value) => typeof value === "number" && !Number.isFinite(value))) {
        throw backupError(`O backup contém um registro inválido na tabela ${table}.`);
      }
      return row;
    });
  }

  return { guildId: expectedGuildId, exportedAt: backup.exportedAt, tables, totalRows };
}

function previewGuildBackup(db, backup, expectedGuildId) {
  const validated = validateGuildBackup(db, backup, expectedGuildId);
  const tables = {};
  for (const table of BACKUP_TABLES) {
    const schema = db.pragma(`table_info("${table}")`);
    const primaryKey = schema.filter((column) => column.pk > 0)
      .sort((a, b) => a.pk - b.pk).map((column) => column.name);
    const exists = db.prepare(`SELECT 1 FROM "${table}" WHERE ${primaryKey.map((column) => `"${column}" IS ?`).join(" AND ")} LIMIT 1`);
    let existing = 0;
    for (const row of validated.tables[table]) {
      if (exists.get(...primaryKey.map((column) => row[column]))) existing += 1;
    }
    tables[table] = { total: validated.tables[table].length, existing };
  }
  return { exportedAt: validated.exportedAt, totalRows: validated.totalRows, tables };
}

function restoreGuildBackup(db, backup, expectedGuildId) {
  const validated = validateGuildBackup(db, backup, expectedGuildId);
  const result = {};
  const restore = db.transaction(() => {
    for (const table of BACKUP_TABLES) {
      const schema = db.pragma(`table_info("${table}")`);
      const columns = new Set(schema.map((column) => column.name));
      let inserted = 0;
      let skipped = 0;
      for (const row of validated.tables[table]) {
        const rowColumns = Object.keys(row).filter((column) => columns.has(column));
        const placeholders = rowColumns.map(() => "?").join(", ");
        const insert = db.prepare(`INSERT OR IGNORE INTO "${table}" (${rowColumns.map((column) => `"${column}"`).join(", ")}) VALUES (${placeholders})`);
        const changes = insert.run(...rowColumns.map((column) => row[column])).changes;
        if (changes) inserted += 1;
        else skipped += 1;
      }
      result[table] = { inserted, skipped };
    }
  });
  restore();
  return {
    tables: result,
    inserted: Object.values(result).reduce((sum, item) => sum + item.inserted, 0),
    skipped: Object.values(result).reduce((sum, item) => sum + item.skipped, 0),
  };
}

async function verifyGuildBackup(db, backup, expectedGuildId) {
  validateGuildBackup(db, backup, expectedGuildId);
  const directory = await fsPromises.mkdtemp(path.join(os.tmpdir(), "ninex-backup-check-"));
  const testDatabasePath = path.join(directory, "restore-check.sqlite");
  let testDb;
  try {
    await db.backup(testDatabasePath);
    testDb = new Database(testDatabasePath);
    testDb.pragma("foreign_keys = ON");
    const clearGuild = testDb.transaction(() => {
      for (const table of [...BACKUP_TABLES].reverse()) {
        deleteGuildRows(testDb, table, expectedGuildId);
      }
    });
    clearGuild();
    return restoreGuildBackup(testDb, backup, expectedGuildId);
  } finally {
    if (testDb?.open) testDb.close();
    await fsPromises.rm(directory, { recursive: true, force: true });
  }
}

module.exports = {
  BACKUP_FORMAT,
  BACKUP_TABLES,
  BACKUP_VERSION,
  exportGuildBackup,
  previewGuildBackup,
  restoreGuildBackup,
  verifyGuildBackup,
};
