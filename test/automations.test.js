const test = require("node:test");
const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const { Collection, PermissionsBitField } = require("discord.js");
const {
  HONEYPOT_DEFAULT_MESSAGE,
  claimDueAnnouncements,
  deleteHoneypotHistory,
  detectMessageBurst,
  formatMemberMessage,
  isSafeAutoRole,
  seedAutomationSettings,
} = require("../src/automations");

function automationDatabase() {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE guild_settings (
      guild_id TEXT NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (guild_id, key)
    );
    CREATE TABLE scheduled_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      content TEXT NOT NULL,
      send_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      sent_at TEXT,
      error TEXT
    );
  `);
  return db;
}

test("formata mensagem sem mencionar o usuário em automações de saída", () => {
  const member = {
    id: "123",
    user: { username: "Member", globalName: "Nome público" },
    guild: { name: "NineX" },
  };
  assert.equal(formatMemberMessage("Olá {user} ({username}) de {server}", member), "Olá <@123> (Member) de NineX");
  assert.equal(formatMemberMessage("Até mais, {user}", member, false), "Até mais, Nome público");
});

test("detector antispam aciona no limite e descarta mensagens fora da janela", () => {
  const history = new Map();
  assert.equal(detectMessageBurst(history, "guild:user", 1000, 5, 3), false);
  assert.equal(detectMessageBurst(history, "guild:user", 2000, 5, 3), false);
  assert.equal(detectMessageBurst(history, "guild:user", 3000, 5, 3), true);
  assert.equal(detectMessageBurst(history, "guild:user", 10_000, 5, 3), false);
});

test("honeypot limpa mensagens dos últimos sete dias, preservando o aviso e as antigas", async () => {
  const now = Date.now();
  const cutoff = now - 7 * 24 * 60 * 60 * 1000;
  const recent = { id: "recent", author: { id: "member" }, createdTimestamp: now - 1_000 };
  const notice = { id: "notice", author: { id: "bot" }, createdTimestamp: now - 2_000 };
  const otherRecent = { id: "other", author: { id: "other-member" }, createdTimestamp: now - 3_000 };
  const old = { id: "old", author: { id: "member" }, createdTimestamp: cutoff - 1 };
  const messages = new Collection([
    [recent.id, recent], [notice.id, notice], [otherRecent.id, otherRecent], [old.id, old],
  ]);
  const deleted = [];
  const channel = {
    messages: { fetch: async () => messages },
    bulkDelete: async (items, filterOld) => {
      deleted.push({ ids: [...items.keys()], filterOld });
    },
  };

  await deleteHoneypotHistory(channel, notice.id, "member", now);

  assert.deepEqual(deleted, [{ ids: ["recent"], filterOld: true }]);
});

test("honeypot percorre páginas antigas até ultrapassar o limite de sete dias", async () => {
  const now = Date.now();
  const cutoff = now - 7 * 24 * 60 * 60 * 1000;
  const firstPage = new Collection();
  for (let index = 0; index < 100; index += 1) {
    const message = {
      id: `page-one-${index}`,
      author: { id: "member" },
      createdTimestamp: now - index,
    };
    firstPage.set(message.id, message);
  }
  const secondPage = new Collection([
    ["last-recent", { id: "last-recent", author: { id: "member" }, createdTimestamp: cutoff + 1 }],
    ["old", { id: "old", author: { id: "member" }, createdTimestamp: cutoff - 1 }],
  ]);
  const fetchCalls = [];
  const deleted = [];
  const channel = {
    messages: {
      fetch: async (options) => {
        fetchCalls.push(options);
        return fetchCalls.length === 1 ? firstPage : secondPage;
      },
    },
    bulkDelete: async (messages) => deleted.push([...messages.keys()]),
  };

  await deleteHoneypotHistory(channel, null, "member", now);

  assert.deepEqual(fetchCalls, [
    { limit: 100 },
    { limit: 100, before: "page-one-99" },
  ]);
  assert.equal(deleted.length, 2);
  assert.equal(deleted[0].length, 100);
  assert.deepEqual(deleted[1], ["last-recent"]);
});

test("cargo automatico rejeita cargos gerenciados, nao editaveis e administrativos", () => {
  const safeRole = {
    id: "role",
    guild: { id: "guild" },
    managed: false,
    editable: true,
    permissions: new PermissionsBitField(),
  };
  assert.equal(isSafeAutoRole(safeRole), true);
  assert.equal(isSafeAutoRole({ ...safeRole, managed: true }), false);
  assert.equal(isSafeAutoRole({ ...safeRole, editable: false }), false);
  assert.equal(isSafeAutoRole({
    ...safeRole,
    permissions: new PermissionsBitField(["Administrator"]),
  }), false);
});

test("valores iniciais de automacao sao persistidos sem sobrescrever ajustes", () => {
  const db = automationDatabase();
  seedAutomationSettings(db, "guild");
  const initial = db.prepare("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?")
    .get("guild", "honeypot_channel_id");
  assert.equal(initial.value, "1524599771149504562");
  db.prepare("UPDATE guild_settings SET value = 'false' WHERE guild_id = ? AND key = ?")
    .run("guild", "honeypot_enabled");
  seedAutomationSettings(db, "guild");
  const saved = db.prepare("SELECT value FROM guild_settings WHERE guild_id = ? AND key = ?")
    .get("guild", "honeypot_enabled");
  assert.equal(saved.value, "false");
  const previousMessage = `# NAO MANDE MENSAGEM AQUI!!!

> -# Galera, pra quem está com dúvidas sobre o canal, ele serve como **forma de proteção para spam, grabbers e outras coisas:** assim sendo, **qualquer mensagem enviada aqui será apagada e o usuário banido do servidor**.`;
  db.prepare("UPDATE guild_settings SET value = ? WHERE guild_id = ? AND key = 'honeypot_message'")
    .run(previousMessage, "guild");
  seedAutomationSettings(db, "guild");
  const updatedMessage = db.prepare("SELECT value FROM guild_settings WHERE guild_id = ? AND key = 'honeypot_message'")
    .get("guild");
  assert.equal(updatedMessage.value, HONEYPOT_DEFAULT_MESSAGE);
  db.close();
});

test("agenda reclama apenas anúncios vencidos uma única vez", () => {
  const db = automationDatabase();
  db.prepare(`
    INSERT INTO scheduled_announcements (guild_id, channel_id, content, send_at, created_by)
    VALUES ('guild', 'channel', 'vencido', '2026-12-13T10:00:00.000Z', 'staff')
  `).run();
  db.prepare(`
    INSERT INTO scheduled_announcements (guild_id, channel_id, content, send_at, created_by)
    VALUES ('guild', 'channel', 'futuro', '2026-12-14T10:00:00.000Z', 'staff')
  `).run();
  const due = claimDueAnnouncements(db, "guild", "2026-12-13T11:00:00.000Z");
  assert.deepEqual(due.map((announcement) => announcement.content), ["vencido"]);
  assert.deepEqual(claimDueAnnouncements(db, "guild", "2026-12-13T11:00:00.000Z"), []);
  db.close();
});
