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
const { openTicket, updateTicketChannel } = require("../src/tickets");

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
          send: async (message) => createdChannel.sent.push(message),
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

  const ticket = await openTicket({ guild, requester, subject: "Ajuda", db });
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

  const duplicate = await openTicket({ guild, requester, subject: "Outro assunto", db });
  assert.equal(duplicate.existing, true);
  assert.equal(duplicate.id, ticket.id);

  await updateTicketChannel(guild, record, "closed");
  assert.equal(permissions[0].userId, requester.id);
  assert.equal(permissions[0].changes.SendMessages, false);
});

test.after(() => {
  db.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});
