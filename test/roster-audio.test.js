const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isValidRosterAudio,
  parseDiscordMessageLink,
  rosterAudioContentType,
  rosterAudioExtension,
  rosterAudioFilename,
  rosterAudioUrl,
  rosterDiscordAudioParts,
  rosterDiscordAudioUrl,
} = require("../src/roster-audio");

test("accepts supported audio formats only when their signatures match", () => {
  assert.equal(isValidRosterAudio("audio/mpeg", 4, Buffer.from("ID3!")), true);
  assert.equal(isValidRosterAudio("audio/ogg", 4, Buffer.from("OggS")), true);
  assert.equal(isValidRosterAudio("audio/wav", 12, Buffer.from("RIFF0000WAVE")), true);
  assert.equal(isValidRosterAudio("audio/mpeg", 4, Buffer.from("text")), false);
  assert.equal(isValidRosterAudio("audio/mpeg", 0, Buffer.from("ID3!")), false);
  assert.equal(isValidRosterAudio("audio/video", 8, Buffer.alloc(8)), false);
});

test("maps upload MIME types to safe extensions and response content types", () => {
  assert.equal(rosterAudioExtension("audio/x-m4a"), "m4a");
  assert.equal(rosterAudioExtension("application/octet-stream"), null);
  assert.equal(rosterAudioContentType("123e4567-e89b-12d3-a456-426614174000.mp3"), "audio/mpeg");
  assert.equal(rosterAudioContentType("../song.mp3"), null);
});

test("recognizes only generated local roster audio URLs", () => {
  const filename = "123e4567-e89b-12d3-a456-426614174000.mp3";
  const url = rosterAudioUrl(filename);
  assert.equal(rosterAudioFilename(url), filename);
  assert.equal(rosterAudioFilename(`${url}?download=1`), null);
  assert.equal(rosterAudioFilename("/api/roster/audio/../../secret.mp3"), null);
});

test("parses Discord message links and validates stored audio references", () => {
  const link = "https://discord.com/channels/12345678901234567/22345678901234567/32345678901234567";
  assert.deepEqual(parseDiscordMessageLink(link), {
    guildId: "12345678901234567",
    channelId: "22345678901234567",
    messageId: "32345678901234567",
  });
  assert.equal(parseDiscordMessageLink("https://discord.com/channels/@me/22345678901234567/32345678901234567"), null);
  const url = rosterDiscordAudioUrl("22345678901234567", "32345678901234567", "42345678901234567");
  assert.deepEqual(rosterDiscordAudioParts(url), {
    channelId: "22345678901234567",
    messageId: "32345678901234567",
    attachmentId: "42345678901234567",
  });
  assert.equal(rosterDiscordAudioParts(`${url}?next=https://example.com`), null);
});
