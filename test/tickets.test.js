const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ChannelType, Collection, PermissionFlagsBits } = require("discord.js");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ninex-ticket-tests-"));
process.env.DATABASE_PATH = path.join(tempDir, "tickets.sqlite");
process.env.STAFF_ROLE_PERMISSIONS = JSON.stringify({
  "owner-role": { rank: 100, permissions: ["*"] },
  "mod-role": { rank: 40, permissions: ["moderation.timeout"] },
});

const db = require("../src/database");
const { fetchTicketMessages, getTicketCategories, openTicket, setTicketStatus, updateTicketChannel } = require("../src/tickets");

test("cria canal privado, registra o atendimento e permite reuso sem duplicar tickets", async () => {
  const permissions = [];
  let createdChannel;
  const everyoneOverwrite = {
    deny: new Set([PermissionFlagsBits.ViewChannel]),
  };
  const guild = {
    id: "guild",
    members: {
      me: { id: "bot-id", permissions: { has: () => true } },
      fetch: async (id) => ({ id, user: { id, tag: "member#1234" } }),
    },
    roles: { cache: new Collection([["owner-role", { id: "owner-role" }]]) },
    channels: {
      create: async (options) => {
        createdChannel = {
          ...options,
          id: "ticket-channel",
          sent: [],
          send: async (message) => {
            createdChannel.sent.push(message);
            return { id: `message-${createdChannel.sent.length}` };
          },
          isTextBased: () => true,
          delete: async () => {},
          permissionOverwrites: {
            cache: new Collection([["guild", everyoneOverwrite]]),
            edit: async (userId, changes, reason) => permissions.push({ userId, changes, reason }),
          },
        };
        createdChannel.options = options;
        return createdChannel;
      },
      fetch: async (id) => (id === "ticket-channel" ? createdChannel : null),
    },
  };
  const requester = { id: "12345678901234567", tag: "member#1234", username: "Member Name" };

  const ticket = await openTicket({
    guild,
    requester,
    subject: "Ajuda",
    description: "Preciso de ajuda com meu acesso.",
    attachments: [{ path: "ticket-attachment.png", discordName: "evidencia.png" }],
    db,
  });
  const record = db.prepare("SELECT * FROM tickets WHERE id = ?").get(ticket.id);
  const staffOverwrite = createdChannel.options.permissionOverwrites.find((item) => item.id === "owner-role");
  const publicOverwrite = createdChannel.options.permissionOverwrites.find((item) => item.id === guild.id);

  assert.equal(ticket.existing, false);
  assert.equal(createdChannel.options.type, ChannelType.GuildText);
  assert.equal(createdChannel.options.name, "ticket-member-name");
  assert.equal(record.channel_id, createdChannel.id);
  assert.deepEqual(publicOverwrite.deny, [PermissionFlagsBits.ViewChannel]);
  assert.ok(staffOverwrite.allow.includes(PermissionFlagsBits.ViewChannel));
  assert.ok(createdChannel.sent[0].content.includes(`<@${requester.id}>`));
  assert.equal(createdChannel.sent[1].content, "Preciso de ajuda com meu acesso.");
  assert.deepEqual(createdChannel.sent[1].files, [{ attachment: "ticket-attachment.png", name: "evidencia.png" }]);
  assert.equal(ticket.submissionMessageId, "message-2");

  const duplicate = await openTicket({ guild, requester, subject: "Outro assunto", db });
  assert.equal(duplicate.existing, true);
  assert.equal(duplicate.id, ticket.id);

  await updateTicketChannel(guild, record, "closed");
  assert.equal(permissions[0].userId, requester.id);
  assert.equal(permissions[0].changes.SendMessages, false);

  assert.deepEqual(getTicketCategories(db, guild.id).map((category) => category.id), ["support", "report", "other"]);
  await setTicketStatus({
    guild,
    ticket: record,
    status: "resolved",
    db,
    actor: { id: requester.id, tag: requester.tag },
  });
  const resolved = db.prepare("SELECT status, conversation_status, rating FROM tickets WHERE id = ?").get(ticket.id);
  assert.deepEqual(resolved, { status: "closed", conversation_status: "resolved", rating: null });
  assert.ok(createdChannel.sent.some((message) => message.components?.[0]?.components?.length === 5));
});

test("expõe IDs das mensagens e arquivos para reconstruir o histórico do ticket", async () => {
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
