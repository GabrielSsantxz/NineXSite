const assert = require("node:assert/strict");
const Database = require("better-sqlite3");
const { MessageFlags } = require("discord.js");
const test = require("node:test");
const {
  buildRosterAnnouncement,
  syncRosterAnnouncement,
} = require("../src/roster-announcement");

function createDatabase() {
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
    CREATE TABLE roster_categories (
      id INTEGER PRIMARY KEY,
      guild_id TEXT NOT NULL,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE roster_members (
      guild_id TEXT NOT NULL,
      discord_id TEXT NOT NULL,
      category_id INTEGER,
      display_name TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );
  `);
  db.prepare("INSERT INTO guild_settings (guild_id, key, value, updated_by) VALUES ('guild', 'roster_channel_id', 'channel-a', 'admin')")
    .run();
  db.prepare("INSERT INTO roster_categories (id, guild_id, name) VALUES (1, 'guild', 'Líderes')")
    .run();
  db.prepare(`
    INSERT INTO roster_members (guild_id, discord_id, category_id, display_name)
    VALUES ('guild', '111111111111111111', 1, 'Primeiro')
  `).run();
  return db;
}

function makeGuild() {
  const channelMap = new Map();
  let nextMessageId = 1;
  const guild = {
    id: "guild",
    name: "NineX",
    iconURL: () => "https://cdn.example/server-icon.png",
    client: { user: { id: "bot" } },
    channels: {
      fetch: async (id) => {
        const channel = channelMap.get(id);
        if (!channel) throw Object.assign(new Error("Unknown channel"), { code: 10003 });
        return channel;
      },
    },
  };
  const createChannel = (id) => {
    const channel = {
      id,
      guildId: guild.id,
      sent: [],
      isTextBased: () => true,
      permissionsFor: () => ({ has: () => true }),
      messages: {
        fetch: async (messageId) => {
          const message = channel.sent.find((item) => item.id === messageId && !item.deleted);
          if (!message) throw Object.assign(new Error("Unknown message"), { code: 10008 });
          return message;
        },
      },
      send: async (payload) => {
        const message = {
          id: `message-${nextMessageId}`,
          author: guild.client.user,
          payload,
          deleted: false,
          edits: 0,
          edit: async (updatedPayload) => {
            message.payload = updatedPayload;
            message.edits += 1;
            return message;
          },
          delete: async () => {
            message.deleted = true;
          },
        };
        nextMessageId += 1;
        channel.sent.push(message);
        return message;
      },
    };
    channelMap.set(id, channel);
    return channel;
  };
  return { guild, createChannel };
}

function readSetting(db, key) {
  return db.prepare("SELECT value FROM guild_settings WHERE guild_id = 'guild' AND key = ?").get(key)?.value || "";
}

test("builds a Components V2 roster with the website link and quiet member mentions", () => {
  const db = createDatabase();
  const payload = buildRosterAnnouncement(
    db, "guild", "https://ninex.example", "https://cdn.example/server-icon.png",
  );
  const components = payload.components[0].toJSON().components;
  const text = JSON.stringify(components);
  const button = components.find((component) => component.type === 1).components[0];
  const header = components.find((component) => component.type === 9);
  const banner = components.find((component) => component.type === 12);
  const bannerIndex = components.indexOf(banner);
  const buttonIndex = components.findIndex((component) => component.type === 1);

  assert.equal(payload.flags, MessageFlags.IsComponentsV2);
  assert.deepEqual(payload.allowedMentions, { parse: [] });
  assert.match(text, /Líderes \(1\)/);
  assert.match(text, /<@111111111111111111>/);
  assert.match(text, /<:imageremovebgpreview:1526372429960843354>/);
  assert.doesNotMatch(text, /\d+ integrantes?/);
  assert.doesNotMatch(text, /Lista oficial do servidor NineX/);
  assert.equal(header.accessory.media.url, "https://cdn.example/server-icon.png");
  assert.equal(banner.items[0].media.url, "https://ninex.example/roster-banner.png");
  assert.equal(buttonIndex, bannerIndex + 1);
  assert.equal(button.url, "https://ninex.example/elenco");
  assert.equal(button.label, "Abrir elenco no site");
  db.close();
});

test("edits the existing roster message after member changes instead of sending another", async () => {
  const db = createDatabase();
  const { guild, createChannel } = makeGuild();
  const channel = createChannel("channel-a");

  const first = await syncRosterAnnouncement({ guild, db, publicUrl: "https://ninex.example" });
  db.prepare(`
    INSERT INTO roster_members (guild_id, discord_id, category_id, display_name)
    VALUES ('guild', '222222222222222222', 1, 'Segundo')
  `).run();
  const second = await syncRosterAnnouncement({ guild, db, publicUrl: "https://ninex.example" });

  assert.equal(first.status, "created");
  assert.equal(second.status, "edited");
  assert.equal(channel.sent.length, 1);
  assert.equal(channel.sent[0].edits, 1);
  assert.match(JSON.stringify(channel.sent[0].payload), /<@222222222222222222>/);
  assert.equal(readSetting(db, "roster_message_id"), first.messageId);
  db.close();
});

test("recreates a deleted message and moves the announcement when its channel changes", async () => {
  const db = createDatabase();
  const { guild, createChannel } = makeGuild();
  const oldChannel = createChannel("channel-a");
  const first = await syncRosterAnnouncement({ guild, db, publicUrl: "https://ninex.example" });
  oldChannel.sent[0].deleted = true;
  const recovered = await syncRosterAnnouncement({ guild, db, publicUrl: "https://ninex.example" });
  assert.equal(recovered.status, "created");
  assert.equal(oldChannel.sent.length, 2);

  const newChannel = createChannel("channel-b");
  db.prepare("UPDATE guild_settings SET value = 'channel-b' WHERE guild_id = 'guild' AND key = 'roster_channel_id'")
    .run();
  const moved = await syncRosterAnnouncement({ guild, db, publicUrl: "https://ninex.example" });

  assert.equal(moved.status, "created");
  assert.equal(readSetting(db, "roster_message_channel_id"), "channel-b");
  assert.equal(oldChannel.sent[1].deleted, true);
  assert.equal(newChannel.sent.length, 1);
  assert.equal(first.status, "created");
  db.close();
});
