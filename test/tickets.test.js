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
const {
  addTicketParticipant,
  fetchTicketMessages,
  getTicketCategories,
  openTicket,
  processPendingTicketClosures,
  setTicketStatus,
  ticketMessageIdentity,
  updateTicketChannel,
} = require("../src/tickets");

test("respostas do painel usam a identidade visual da equipe", () => {
  const channel = {
    guild: {
      client: {
        user: { displayAvatarURL: () => "https://cdn.discordapp.com/ninex.png" },
      },
    },
  };
  const staffActor = {
    id: "staff-id",
    username: "moderator",
    displayAvatarURL: () => "https://cdn.discordapp.com/staff.png",
  };
  const memberActor = {
    id: "member-id",
    username: "member",
    displayAvatarURL: () => "https://cdn.discordapp.com/member.png",
  };

  assert.deepEqual(ticketMessageIdentity(channel, staffActor, "staff"), {
    actorName: "Equipe NineX",
    avatarUrl: "https://cdn.discordapp.com/ninex.png",
  });
  assert.deepEqual(ticketMessageIdentity(channel, memberActor, "member"), {
    actorName: "member",
    avatarUrl: "https://cdn.discordapp.com/member.png",
  });
});

test("cria canal privado, registra o atendimento e permite reuso sem duplicar tickets", async () => {
  const permissions = [];
  let createdChannel;
  const channelMessages = new Collection();
  const everyoneOverwrite = {
    deny: new Set([PermissionFlagsBits.ViewChannel]),
    allow: new Set(),
    id: "guild",
  };
  const requester = { id: "12345678901234567", tag: "member#1234", username: "Member Name" };
  const ratingMessage = {
    id: "rating-message",
    channel: { id: "dm-channel" },
  };
  const dmMessage = {
    ...ratingMessage,
    edit: async (content) => { ratingMessage.edited = content; },
  };
  const guild = {
    id: "guild",
    client: {
      user: { id: "bot-id" },
      channels: {
        fetch: async (id) => (id === "dm-channel" ? {
          messages: { fetch: async () => dmMessage },
        } : null),
      },
      users: {
        fetch: async () => ({ send: async () => dmMessage }),
      },
    },
    members: {
      me: { id: "bot-id", permissions: { has: () => true } },
      fetch: async (id) => ({
        id,
        user: { id, tag: "member#1234" },
        send: async () => dmMessage,
      }),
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
            const sent = {
              id: `message-${createdChannel.sent.length}`,
              ...message,
              author: {
                id: "bot-id",
                username: "NineX",
                displayAvatarURL: () => "",
              },
              createdAt: new Date(),
              attachments: new Collection(),
              embeds: [],
              edit: async (content) => Object.assign(sent, content),
            };
            channelMessages.set(sent.id, sent);
            return sent;
          },
          isTextBased: () => true,
          delete: async () => {},
          permissionsFor: () => ({ has: () => true }),
          messages: {
            fetch: async (id) => {
              if (typeof id === "string") return channelMessages.get(id) || null;
              return channelMessages;
            },
          },
          permissionOverwrites: {
            cache: new Collection([["guild", everyoneOverwrite]]),
            edit: async (userId, changes, reason) => {
              permissions.push({ userId, changes, reason });
              const existing = createdChannel.permissionOverwrites.cache.get(userId) || {
                id: userId,
                allow: new Set(),
                deny: new Set(),
              };
              for (const [permission, allowed] of Object.entries(changes)) {
                const bit = PermissionFlagsBits[permission];
                if (allowed) {
                  existing.allow.add(bit);
                  existing.deny.delete(bit);
                } else {
                  existing.deny.add(bit);
                  existing.allow.delete(bit);
                }
              }
              createdChannel.permissionOverwrites.cache.set(userId, existing);
              return existing;
            },
          },
        };
        createdChannel.options = options;
        return createdChannel;
      },
      fetch: async (id) => (id === "ticket-channel" ? createdChannel : null),
    },
  };
  const ticket = await openTicket({
    guild,
    requester,
    subject: "Ajuda",
    db,
  });
  const record = db.prepare("SELECT * FROM tickets WHERE id = ?").get(ticket.id);
  const staffOverwrite = createdChannel.options.permissionOverwrites.find((item) => item.id === "owner-role");
  const publicOverwrite = createdChannel.options.permissionOverwrites.find((item) => item.id === guild.id);

  assert.equal(ticket.existing, false);
  assert.equal(createdChannel.options.type, ChannelType.GuildText);
  assert.equal(createdChannel.options.name, "ticket-member-name");
  assert.equal(record.channel_id, createdChannel.id);
  assert.equal(record.control_message_id, "message-1");
  assert.ok(publicOverwrite.deny.includes(PermissionFlagsBits.ViewChannel));
  assert.ok(publicOverwrite.deny.includes(PermissionFlagsBits.SendMessages));
  assert.ok(staffOverwrite.allow.includes(PermissionFlagsBits.ViewChannel));
  assert.ok(staffOverwrite.deny.includes(PermissionFlagsBits.SendMessages));
  assert.ok(createdChannel.sent[0].content.includes(`<@${requester.id}>`));
  assert.equal(ticket.submissionMessageId, null);

  const duplicate = await openTicket({ guild, requester, subject: "Outro assunto", db });
  assert.equal(duplicate.existing, true);
  assert.equal(duplicate.id, ticket.id);

  await addTicketParticipant(guild, record, "staff-helper");
  const participantPermission = permissions.filter((item) => item.userId === "staff-helper").pop();
  assert.equal(participantPermission.changes.SendMessages, false);
  assert.equal(participantPermission.changes.AttachFiles, false);

  await updateTicketChannel(guild, record, "closed", db);
  const requesterPermission = permissions.filter((item) => item.userId === requester.id).pop();
  assert.equal(requesterPermission.changes.SendMessages, false);

  assert.deepEqual(getTicketCategories(db, guild.id).map((category) => category.id), ["support", "report", "other"]);
  const closeResult = await setTicketStatus({
    guild,
    ticket: record,
    status: "resolved",
    db,
    actor: { id: requester.id, tag: requester.tag },
  });
  const resolved = db.prepare("SELECT status, conversation_status, rating, rating_deadline FROM tickets WHERE id = ?").get(ticket.id);
  assert.equal(resolved.status, "open");
  assert.equal(resolved.conversation_status, "resolved");
  assert.equal(resolved.rating, null);
  assert.ok(Math.abs(Date.parse(`${resolved.rating_deadline.replace(" ", "T")}Z`) - Date.now() - 30_000) < 2_000);
  assert.equal(closeResult.ratingDmSent, true);
  assert.ok(createdChannel.sent.some((message) => message.content.includes("Encerramento iniciado")));
  assert.ok(!createdChannel.sent.some((message) => message.components?.[0]?.components?.length === 5));
  assert.deepEqual(channelMessages.get(record.control_message_id).components[0].components[0].data.disabled, true);

  db.prepare("UPDATE tickets SET rating_deadline = datetime('now', '-1 second') WHERE id = ?").run(ticket.id);
  const finalized = await processPendingTicketClosures(guild, db);
  assert.deepEqual(finalized, [ticket.id]);
  assert.equal(db.prepare("SELECT status FROM tickets WHERE id = ?").get(ticket.id).status, "closed");
  assert.equal(ratingMessage.edited.components[0].components[0].data.disabled, true);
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
