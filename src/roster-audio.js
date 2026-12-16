const audioExtensions = new Map([
  ["audio/mpeg", "mp3"],
  ["audio/mp3", "mp3"],
  ["audio/mp4", "m4a"],
  ["audio/x-m4a", "m4a"],
  ["audio/aac", "aac"],
  ["audio/ogg", "ogg"],
  ["audio/wav", "wav"],
  ["audio/x-wav", "wav"],
  ["audio/webm", "webm"],
  ["audio/flac", "flac"],
  ["audio/x-flac", "flac"],
]);
const audioContentTypes = new Map([
  ["mp3", "audio/mpeg"],
  ["m4a", "audio/mp4"],
  ["aac", "audio/aac"],
  ["ogg", "audio/ogg"],
  ["wav", "audio/wav"],
  ["webm", "audio/webm"],
  ["flac", "audio/flac"],
]);
const audioFilenamePattern = /^([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\.(mp3|m4a|aac|ogg|wav|webm|flac)$/i;
const discordAudioPathPattern = /^\/api\/roster\/discord-audio\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})$/;

function rosterAudioExtension(mimeType) {
  return typeof mimeType === "string" ? audioExtensions.get(mimeType.toLowerCase()) || null : null;
}

function rosterAudioUrl(filename) {
  return `/api/roster/audio/${filename}`;
}

function rosterAudioFilename(url) {
  if (typeof url !== "string") return null;
  const match = /^\/api\/roster\/audio\/([^/?#]+)$/.exec(url);
  return match && audioFilenamePattern.test(match[1]) ? match[1] : null;
}

function rosterAudioContentType(filename) {
  const match = audioFilenamePattern.exec(filename);
  return match ? audioContentTypes.get(match[2].toLowerCase()) || null : null;
}

function parseDiscordMessageLink(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (!["discord.com", "www.discord.com", "discordapp.com", "www.discordapp.com"].includes(url.hostname)
      || url.protocol !== "https:" || url.username || url.password) return null;
    const match = /^\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})\/?$/.exec(url.pathname);
    if (!match) return null;
    return { guildId: match[1], channelId: match[2], messageId: match[3] };
  } catch {
    return null;
  }
}

function rosterDiscordAudioUrl(channelId, messageId, attachmentId) {
  return `/api/roster/discord-audio/${channelId}/${messageId}/${attachmentId}`;
}

function rosterDiscordAudioParts(url) {
  if (typeof url !== "string") return null;
  const match = discordAudioPathPattern.exec(url);
  return match ? { channelId: match[1], messageId: match[2], attachmentId: match[3] } : null;
}

function isValidRosterAudio(mimeType, size, signature) {
  if (typeof mimeType !== "string" || !Buffer.isBuffer(signature) || size <= 0) return false;
  const startsWith = (...bytes) => bytes.every((byte, index) => signature[index] === byte);
  const isFtyp = signature.length >= 12 && signature.toString("ascii", 4, 8) === "ftyp";
  switch (mimeType.toLowerCase()) {
    case "audio/mpeg":
    case "audio/mp3":
      return signature.toString("ascii", 0, 3) === "ID3"
        || (signature[0] === 0xff && (signature[1] & 0xe0) === 0xe0);
    case "audio/mp4":
    case "audio/x-m4a":
      return size >= 16 && isFtyp;
    case "audio/aac":
      return signature[0] === 0xff && (signature[1] & 0xf6) === 0xf0;
    case "audio/ogg":
      return startsWith(0x4f, 0x67, 0x67, 0x53);
    case "audio/wav":
    case "audio/x-wav":
      return size >= 12 && signature.toString("ascii", 0, 4) === "RIFF"
        && signature.toString("ascii", 8, 12) === "WAVE";
    case "audio/webm":
      return startsWith(0x1a, 0x45, 0xdf, 0xa3);
    case "audio/flac":
    case "audio/x-flac":
      return startsWith(0x66, 0x4c, 0x61, 0x43);
    default:
      return false;
  }
}

module.exports = {
  isValidRosterAudio,
  parseDiscordMessageLink,
  rosterAudioContentType,
  rosterAudioExtension,
  rosterAudioFilename,
  rosterAudioUrl,
  rosterDiscordAudioParts,
  rosterDiscordAudioUrl,
};
