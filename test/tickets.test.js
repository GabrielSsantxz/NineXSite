const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Collection } = require("discord.js");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ninex-ticket-tests-"));
process.env.DATABASE_PATH = path.join(tempDir, "tickets.sqlite");

const db = require("../src/database");
const {
  addTicketMessage,
  fetchTicketMessages,
  getTicketCategories,
  getTicketMessages,
  importLegacyTicketHistory,
  openTicket,
  setTicketStatus,
} = require("../src/tickets");

test("cria tickets locais e mantém suas mensagens no SQLite", async () => {
  const guild = { id: "guild" };
  const requester = { id: "12345678901234567", tag: "member#1234" };
  const ticket = await openTicket({
    guild,
    requester,
    subject: "Ajuda com acesso",
    description: "Preciso de ajuda para acessar a comunidade.",
    db,
  });
  const record = db.prepare("SELECT * FROM tickets WHERE id = ?").get(ticket.id);

  assert.equal(ticket.existing, false);
  assert.equal(record.channel_id, null);
  assert.equal(record.legacy_history_imported, 1);
  assert.deepEqual(getTicketMessages(db, ticket.id).map((message) => ({
    authorId: message.authorId,
    author: message.author,
    authorType: message.authorType,
    content: message.content,
  })), [{
    authorId: requester.id,
    author: requester.tag,
    authorType: "member",
    content: "Preciso de ajuda para acessar a comunidade.",
  }]);

  const replyId = addTicketMessage(db, {
    ticketId: ticket.id,
    authorId: "staff-id",
    authorTag: "equipe",
    authorType: "staff",
    content: "Vamos ajudar.",
  });
  assert.match(replyId, /^site-/);
  assert.equal(getTicketMessages(db, ticket.id).length, 2);

  const duplicate = await openTicket({ guild, requester, subject: "Outro assunto", db });
  assert.equal(duplicate.existing, true);
  assert.equal(duplicate.id, ticket.id);
  assert.deepEqual(getTicketCategories(db, guild.id).map((category) => category.id), ["support", "report", "other"]);
});

test("encerra o ticket imediatamente e mantém avaliação pendente", async () => {
  const guild = { id: "guild" };
  const requester = { id: "22345678901234567", tag: "member#5678" };
  const ticket = await openTicket({ guild, requester, subject: "Solicitação", db });
  const record = db.prepare("SELECT * FROM tickets WHERE id = ?").get(ticket.id);

  const result = await setTicketStatus({
    guild,
    ticket: record,
    status: "resolved",
    db,
    actor: { id: requester.id, tag: requester.tag },
  });
  const closed = db.prepare("SELECT status, conversation_status, rating, rating_deadline FROM tickets WHERE id = ?")
    .get(ticket.id);

  assert.deepEqual(result, { status: "resolved", closed: true, closing: false, ratingDmSent: false, channel: null });
  assert.equal(closed.status, "closed");
  assert.equal(closed.conversation_status, "resolved");
  assert.equal(closed.rating, null);
  assert.equal(closed.rating_deadline, null);
});

test("importa uma única vez o histórico de canais Discord antigos", async () => {
  const requester = { id: "32345678901234567", tag: "member#9012" };
  const ticket = await openTicket({
    guild: { id: "guild" },
    requester,
    subject: "Ticket legado",
    db,
  });
  db.prepare("UPDATE tickets SET channel_id = ?, legacy_history_imported = 0 WHERE id = ?")
    .run("legacy-channel", ticket.id);
  const record = db.prepare("SELECT * FROM tickets WHERE id = ?").get(ticket.id);

  let fetchCount = 0;
  const message = {
    id: "legacy-message",
    embeds: [],
    author: {
      id: requester.id,
      username: "member",
      globalName: "Member",
      displayAvatarURL: () => "https://cdn.discordapp.com/avatar.png",
    },
    content: "Histórico antigo",
    createdAt: new Date("2025-01-01T00:00:00.000Z"),
    attachments: new Collection(),
  };
  const guild = {
    channels: {
      fetch: async (id) => {
        assert.equal(id, "legacy-channel");
        fetchCount += 1;
        return {
          isTextBased: () => true,
          messages: {
            fetch: async () => new Collection([[message.id, message]]),
          },
        };
      },
    },
  };

  const imported = await importLegacyTicketHistory(guild, record, db);
  const repeated = await importLegacyTicketHistory(guild, record, db);

  assert.equal(fetchCount, 1);
  assert.equal(imported[0].id, "legacy-message");
  assert.equal(imported[0].authorType, "member");
  assert.equal(repeated.length, 1);
  assert.equal(repeated[0].content, "Histórico antigo");
});

test("lê anexos de conversas antigas sem transformá-los em uploads do site", async () => {
  const message = {
    id: "discord-message",
    embeds: [],
    author: {
      id: "staff-id",
      username: "staff",
      globalName: "Staff",
      displayAvatarURL: () => "https://cdn.discordapp.com/avatar.png",
    },
    content: "",
    createdAt: new Date("2025-01-01T00:00:00.000Z"),
    attachments: new Collection([["file-id", {
      name: "evidencia.png",
      url: "https://cdn.discordapp.com/evidencia.png",
      contentType: "image/png",
    }]]),
  };
  const channel = { messages: { fetch: async () => new Collection([[message.id, message]]) } };
  const [result] = await fetchTicketMessages(channel);

  assert.equal(result.id, "discord-message");
  assert.equal(result.attachments[0].name, "evidencia.png");
  assert.equal(result.attachments[0].contentType, "image/png");
});

test.after(() => {
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});
