require("dotenv").config();

const crypto = require("node:crypto");
const path = require("node:path");
const http = require("node:http");
const fs = require("node:fs");
const fsPromises = require("node:fs/promises");
const express = require("express");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const multer = require("multer");
const { WebSocketServer, WebSocket } = require("ws");
const { Client, EmbedBuilder, GatewayIntentBits, Partials, PermissionFlagsBits, ChannelType } = require("discord.js");
const db = require("./database");
const {
  KNOWN_PERMISSIONS,
  configuredRoles,
  getActorAccess,
  roleDefinition,
  validateRolePermissions,
} = require("./permissions");
const { applyModeration } = require("./moderation");
const { recordActivity } = require("./audit");
const { notifyStaff } = require("./notifications");
const { stripRosterBio } = require("./roster-bio");
const { rosterActivity } = require("./roster-presence");
const {
  DEFAULT_TICKET_CATEGORIES,
  archiveTicketTranscript,
  addTicketMessage,
  getTicketCategories,
  getTicketCategory,
  importLegacyTicketHistory,
  openTicket,
  setTicketStatus,
} = require("./tickets");
const { auditCsv, getAuditDateRange, persistRolePermissions } = require("./admin");
const {
  exportGuildBackup,
  previewGuildBackup,
  restoreGuildBackup,
  verifyGuildBackup,
} = require("./backups");
const { AppealFilterError, getAppealMetrics, listAppeals, parseAppealFilters } = require("./appeals");
const { isSafeAutoRole } = require("./automations");
const { startBot } = require("./bot");
const { normalizeEventInput, setEventRsvp } = require("./community-events");
const {
  isValidRosterAudio,
  parseDiscordMessageLink,
  rosterAudioContentType,
  rosterAudioExtension,
  rosterAudioFilename,
  rosterAudioUrl,
  rosterDiscordAudioParts,
  rosterDiscordAudioUrl,
} = require("./roster-audio");
const {
  isValidRosterImage,
  rosterImageContentType,
  rosterImageExtension,
  rosterImageFilename,
  rosterImageUrl,
} = require("./roster-image");
const {
  streamSettings,
  makeCode,
  normalizeGuestName,
  canJoinStreamRoom,
  recordStreamEvent,
  roomList,
  publicRoomList,
  roomParticipants,
} = require("./transmissions");
const { EventEmitter } = require("node:events");

const app = express();
const events = new EventEmitter();
const staffStreams = new Map();
const PORT = Number(process.env.PORT) || 3000;
const GUILD_ID = process.env.DISCORD_GUILD_ID;
const PUBLIC_URL = process.env.PUBLIC_URL || `http://localhost:${PORT}`;
const COOKIE_NAME = "mod_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 12;
const MAX_REPORT_ATTACHMENT_FILES = 5;
const MAX_REPORT_ATTACHMENT_FILE_SIZE = 25 * 1024 * 1024;
const MAX_REPORT_ATTACHMENT_TOTAL_SIZE = 50 * 1024 * 1024;
const MAX_TICKET_ATTACHMENT_FILES = 5;
const MAX_TICKET_ATTACHMENT_FILE_SIZE = 25 * 1024 * 1024;
const MAX_TICKET_ATTACHMENT_TOTAL_SIZE = 50 * 1024 * 1024;
const REPORT_ATTACHMENT_DIRECTORY = path.join(path.dirname(db.name), "report-attachments");
const APPEAL_ATTACHMENT_DIRECTORY = path.join(path.dirname(db.name), "appeal-attachments");
const TICKET_ATTACHMENT_DIRECTORY = path.join(path.dirname(db.name), "ticket-attachments");
const ROSTER_AUDIO_DIRECTORY = path.join(path.dirname(db.name), "roster-audio");
const ROSTER_IMAGE_DIRECTORY = path.join(path.dirname(db.name), "roster-images");
const MAX_ROSTER_AUDIO_FILE_SIZE = 20 * 1024 * 1024;
const MAX_ROSTER_IMAGE_FILE_SIZE = 5 * 1024 * 1024;
const MAX_BACKUP_FILE_SIZE = 20 * 1024 * 1024;
const backupUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BACKUP_FILE_SIZE, files: 1 },
});
const ROSTER_AUDIO_MIME_TYPES = new Set([
  "audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/ogg",
  "audio/wav", "audio/x-wav", "audio/webm", "audio/flac", "audio/x-flac",
]);
const ROSTER_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

db.prepare("UPDATE stream_members SET left_at = datetime('now') WHERE left_at IS NULL").run();
db.prepare("UPDATE stream_rooms SET broadcaster_id = NULL WHERE status = 'active' AND broadcaster_id IS NOT NULL").run();
db.prepare(`
  UPDATE community_events SET reminder_status = 'failed',
    announcement_error = 'O processo reiniciou durante o envio; revise o evento manualmente.'
  WHERE reminder_status = 'sending'
`).run();
fs.mkdirSync(REPORT_ATTACHMENT_DIRECTORY, { recursive: true });
fs.mkdirSync(APPEAL_ATTACHMENT_DIRECTORY, { recursive: true });
fs.mkdirSync(TICKET_ATTACHMENT_DIRECTORY, { recursive: true });
fs.mkdirSync(ROSTER_AUDIO_DIRECTORY, { recursive: true });
fs.mkdirSync(ROSTER_IMAGE_DIRECTORY, { recursive: true });

const reportAttachmentTypes = new Set([
  "image/avif", "image/gif", "image/jpeg", "image/png", "image/webp",
  "video/mp4", "video/quicktime", "video/webm",
]);
const ticketAttachmentTypes = new Set([
  ...reportAttachmentTypes,
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/rtf",
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);
function createAttachmentUpload(directory, allowedTypes = reportAttachmentTypes, options = {}) {
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, callback) => callback(null, directory),
      filename: (_req, _file, callback) => callback(null, crypto.randomUUID()),
    }),
    limits: {
      fileSize: options.fileSize || MAX_REPORT_ATTACHMENT_FILE_SIZE,
      files: options.files || MAX_REPORT_ATTACHMENT_FILES,
      fields: 4,
      fieldSize: 4000,
      parts: MAX_REPORT_ATTACHMENT_FILES + 4,
    },
    fileFilter: (_req, file, callback) => {
      if (!allowedTypes.has(file.mimetype)) {
        return callback(Object.assign(
          new Error(options.typeError || "Anexe somente imagens ou vídeos nos formatos JPEG, PNG, GIF, WebP, AVIF, MP4, MOV ou WebM."),
          { status: 400 },
        ));
      }
      return callback(null, true);
    },
  });
}
const reportAttachmentUpload = createAttachmentUpload(REPORT_ATTACHMENT_DIRECTORY);
const appealAttachmentUpload = createAttachmentUpload(APPEAL_ATTACHMENT_DIRECTORY);
const ticketAttachmentUpload = createAttachmentUpload(TICKET_ATTACHMENT_DIRECTORY, ticketAttachmentTypes, {
  fileSize: MAX_TICKET_ATTACHMENT_FILE_SIZE,
  files: MAX_TICKET_ATTACHMENT_FILES,
  typeError: "Anexe imagens, vídeos ou documentos em PDF, TXT, CSV, DOC, DOCX, XLS, XLSX, PPT, PPTX ou RTF.",
});
const rosterMediaUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, file, callback) => callback(null,
      ROSTER_IMAGE_MIME_TYPES.has(file.mimetype) ? ROSTER_IMAGE_DIRECTORY : ROSTER_AUDIO_DIRECTORY),
    filename: (_req, file, callback) => {
      const extension = rosterImageExtension(file.mimetype) || rosterAudioExtension(file.mimetype);
      callback(null, `${crypto.randomUUID()}.${extension}`);
    },
  }),
  limits: { fileSize: MAX_ROSTER_AUDIO_FILE_SIZE, files: 3, fields: 24, parts: 30 },
  fileFilter: (_req, file, callback) => {
    if (!ROSTER_AUDIO_MIME_TYPES.has(file.mimetype) && !ROSTER_IMAGE_MIME_TYPES.has(file.mimetype)) {
      return callback(Object.assign(
        new Error("Use áudio MP3, M4A, AAC, OGG, WAV, WebM ou FLAC e imagens JPG, PNG ou WebP."),
        { status: 400 },
      ));
    }
    return callback(null, true);
  },
});

function managedRoleIds(guildId) {
  const savedRoleIds = db.prepare(
    "SELECT role_id FROM role_permissions WHERE guild_id = ?",
  ).all(guildId).map((row) => row.role_id);
  return [...new Set([...Object.keys(configuredRoles()), ...savedRoleIds])];
}

const rosterProfileCache = new Map();
const ROSTER_PROFILE_CACHE_MS = 60 * 1000;

function invalidateRosterDiscordProfile(discordId, guildId = GUILD_ID) {
  if (!GUILD_ID || guildId !== GUILD_ID) return;
  rosterProfileCache.delete(discordId);
  events.emit("update", { type: "roster", action: "discord-profile-update", memberId: discordId });
}

async function getRosterDiscordProfile(guild, discordId) {
  const cached = rosterProfileCache.get(discordId);
  if (cached && cached.expiresAt > Date.now()) return cached.profile;

  let member;
  try {
    member = await guild.members.fetch({ user: discordId, force: true });
  } catch (error) {
    if ([10007, 10013].includes(error.code)) return null;
    throw error;
  }
  const user = await client.users.fetch(discordId, { force: true });
  const profile = {
    id: user.id,
    username: user.username,
    globalName: user.globalName || user.username,
    displayName: member.displayName || user.globalName || user.username,
    avatar: user.displayAvatarURL({ size: 256 }),
    banner: user.bannerURL({ size: 1024 })
      || member.displayBannerURL({ size: 1024 })
      || null,
    status: member.presence?.status || "unknown",
    activity: rosterActivity(member.presence),
    roles: member.roles.cache.filter((role) => role.id !== guild.id)
      .sort((left, right) => right.position - left.position).map((role) => role.name),
  };
  rosterProfileCache.set(discordId, { profile, expiresAt: Date.now() + ROSTER_PROFILE_CACHE_MS });
  return profile;
}

async function fetchDiscordAudioAttachment(guild, { channelId, messageId, attachmentId }) {
  try {
    const channel = await guild.channels.fetch(channelId);
    if (!channel?.isTextBased() || !channel.messages) return null;
    const message = await channel.messages.fetch(messageId);
    const supportedExtensions = new Set(["mp3", "m4a", "aac", "ogg", "wav", "webm", "flac"]);
    const isSupported = (attachment) => {
      const contentType = (attachment.contentType || "").split(";")[0].toLowerCase();
      const extension = path.extname(attachment.name || "").slice(1).toLowerCase();
      if (!ROSTER_AUDIO_MIME_TYPES.has(contentType) && !supportedExtensions.has(extension)) return false;
      try {
        const attachmentUrl = new URL(attachment.url);
        return attachmentUrl.protocol === "https:"
          && ["cdn.discordapp.com", "media.discordapp.net"].includes(attachmentUrl.hostname);
      } catch {
        return false;
      }
    };
    if (attachmentId) {
      const attachment = message.attachments.get(attachmentId);
      return attachment && isSupported(attachment) ? attachment : null;
    }
    return message.attachments.find(isSupported) || null;
  } catch (error) {
    if ([10003, 10008, 50001, 50013].includes(error.code)) return null;
    throw error;
  }
}

function rosterProfileResponse(profile, discord) {
  return {
    discord_id: profile.discord_id,
    category_id: profile.category_id,
    display_name: profile.display_name,
    role_label: profile.role_label,
    bio: stripRosterBio(profile.bio),
    music_title: profile.music_title,
    music_artist: profile.music_artist,
    music_url: profile.music_url,
    music_cover: profile.music_cover,
    banner_url: profile.banner_url,
    sort_order: profile.sort_order,
    discord: discord ? {
      id: discord.id,
      username: discord.username,
      globalName: discord.globalName,
      displayName: discord.displayName,
      avatar: discord.avatar,
      banner: profile.discord_banner_url || discord.banner || null,
      status: discord.status,
      activity: discord.activity,
      roles: discord.roles,
    } : null,
    socialLinks: JSON.parse(profile.social_links),
    active: Boolean(profile.is_active),
  };
}

app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
app.use(helmet({
  strictTransportSecurity: process.env.NODE_ENV === "production" ? undefined : false,
  crossOriginResourcePolicy: { policy: "same-site" },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "blob:", "https:", "https://cdn.discordapp.com", "https://media.discordapp.net"],
      mediaSrc: ["'self'", "blob:", "https:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'", "https://discord.com"],
      upgradeInsecureRequests: process.env.NODE_ENV === "production" ? [] : null,
    },
  },
}));
app.use(express.json({ limit: "64kb" }));
app.use(sessionMiddleware);

function sessionCookie(value, maxAge) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function signSessionId(id) {
  return crypto.createHmac("sha256", process.env.SESSION_SECRET || "setup-required").update(id).digest("base64url");
}

function validSessionCookie(value) {
  if (!value) return null;
  const separator = value.lastIndexOf(".");
  if (separator < 1) return null;
  const id = value.slice(0, separator);
  const signature = value.slice(separator + 1);
  const expected = signSessionId(id);
  if (signature.length !== expected.length) return null;
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? id : null;
}

function sessionMiddleware(req, res, next) {
  const cookies = Object.fromEntries((req.headers.cookie || "").split(";").filter(Boolean).map((part) => {
    const index = part.indexOf("=");
    return [part.slice(0, index).trim(), part.slice(index + 1).trim()];
  }));
  const sessionId = validSessionCookie(cookies[COOKIE_NAME]);
  const stored = sessionId
    ? db.prepare("SELECT data FROM sessions WHERE sid = ? AND expires_at > ?").get(sessionId, Date.now())
    : null;
  req.sessionId = stored ? sessionId : null;
  req.session = stored ? JSON.parse(stored.data) : {};
  req.sessionDirty = false;
  req.saveSession = (writeCookie = true) => {
    if (!req.sessionId) req.sessionId = crypto.randomBytes(32).toString("base64url");
    const expiresAt = Date.now() + SESSION_TTL_MS;
    db.prepare("INSERT OR REPLACE INTO sessions (sid, data, expires_at) VALUES (?, ?, ?)")
      .run(req.sessionId, JSON.stringify(req.session), expiresAt);
    if (writeCookie) {
      res.setHeader("Set-Cookie", sessionCookie(`${req.sessionId}.${signSessionId(req.sessionId)}`, SESSION_TTL_MS / 1000));
    }
    req.sessionDirty = false;
  };
  req.destroySession = () => {
    if (req.sessionId) db.prepare("DELETE FROM sessions WHERE sid = ?").run(req.sessionId);
    req.sessionId = null;
    req.session = {};
    res.setHeader("Set-Cookie", sessionCookie("", 0));
  };
  if (!stored && sessionId) res.setHeader("Set-Cookie", sessionCookie("", 0));
  if (req.sessionId) req.sessionDirty = false;
  res.on("finish", () => {
    if (req.sessionDirty) req.saveSession(false);
  });
  next();
}

function markSessionDirty(req) {
  req.sessionDirty = true;
}

function isDiscordConfigured() {
  return Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET
    && process.env.DISCORD_BOT_TOKEN && GUILD_ID && process.env.DISCORD_REDIRECT_URI);
}

function defaultDiscordAvatarUrl(userId) {
  if (!/^\d{17,20}$/.test(userId || "")) return null;
  const index = Number((BigInt(userId) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.GuildMember, Partials.User],
});
client.on("userUpdate", (_before, user) => {
  invalidateRosterDiscordProfile(user.id);
});
client.on("presenceUpdate", (_before, presence) => {
  if (presence?.guild?.id === GUILD_ID) {
    invalidateRosterDiscordProfile(presence.userId, presence.guild.id);
  }
});
const verifiedMembers = new Map();
async function fetchVerifiedMember(guild, userId) {
  const cached = verifiedMembers.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.member;
  const guildMember = guild.members.cache.get(userId);
  if (guildMember) {
    verifiedMembers.set(userId, { member: guildMember, expiresAt: Date.now() + 30_000 });
    return guildMember;
  }
  const member = await guild.members.fetch({ user: userId, force: true });
  verifiedMembers.set(userId, { member, expiresAt: Date.now() + 30_000 });
  return member;
}

function notifyAccessChanged(userId) {
  const streams = staffStreams.get(userId);
  if (!streams) return;
  for (const response of streams) {
    if (response.destroyed || response.writableEnded || !response.writable) {
      streams.delete(response);
      continue;
    }
    response.write("event: access-changed\ndata: {}\n\n");
    response.end();
  }
  if (!streams.size) staffStreams.delete(userId);
}

function notifyRoleAccessChanged(roleId) {
  for (const [userId, entry] of verifiedMembers) {
    if (entry.member.roles.cache.has(roleId)) notifyAccessChanged(userId);
  }
}

client.on("guildMemberUpdate", (before, member) => {
  verifiedMembers.set(member.id, { member, expiresAt: Date.now() + 30_000 });
  invalidateRosterDiscordProfile(member.id, member.guild.id);
  const rolesChanged = before.roles.cache.size !== member.roles.cache.size
    || before.roles.cache.some((role) => !member.roles.cache.has(role.id));
  if (!rolesChanged) return;
  notifyAccessChanged(member.id);
});
client.on("guildMemberRemove", (member) => {
  verifiedMembers.delete(member.id);
  notifyAccessChanged(member.id);
});
let botStartError = null;
if (process.env.DISCORD_BOT_TOKEN) {
  startBot(client, { events, db, publicUrl: PUBLIC_URL }).catch((error) => {
    botStartError = error.message;
    console.error("Falha ao iniciar o bot Discord:", error);
  });
}

function apiError(res, error) {
  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) console.error("Erro na API:", error);
  return res.status(status).json({ error: status >= 500 ? "Erro interno. Tente novamente." : error.message });
}

function receiveAttachments(upload) {
  return (req, res, next) => upload.array("attachments", MAX_REPORT_ATTACHMENT_FILES)(req, res, (error) => {
    if (!error) return next();
    void removePendingFiles(req.files || [], "envio").then(() => {
      if (error instanceof multer.MulterError) {
        const tooLarge = ["LIMIT_FILE_SIZE", "LIMIT_FILE_COUNT"].includes(error.code);
        return res.status(tooLarge ? 413 : 400).json({
          error: tooLarge
            ? "Envie até 5 arquivos, com no máximo 25 MB por arquivo e 50 MB no total."
            : "Não foi possível processar os anexos enviados.",
        });
      }
      if (error.status === 400) return res.status(400).json({ error: error.message });
      return next(error);
    }).catch(next);
  });
}

function receiveRosterMedia(req, res, next) {
  rosterMediaUpload.fields([
    { name: "musicFile", maxCount: 1 },
    { name: "musicCoverFile", maxCount: 1 },
    { name: "bannerFile", maxCount: 1 },
  ])(req, res, (error) => {
    if (!error) return next();
    const files = Object.values(req.files || {}).flat();
    void removePendingFiles(files, "mídia do elenco").then(() => {
      if (error instanceof multer.MulterError) {
        const tooLarge = error.code === "LIMIT_FILE_SIZE";
        return res.status(tooLarge ? 413 : 400).json({
          error: tooLarge
            ? error.field === "musicFile"
              ? "O arquivo de áudio deve ter no máximo 20 MB."
              : "Cada imagem deve ter no máximo 5 MB."
            : "Envie no máximo um áudio, uma capa e um banner.",
        });
      }
      if (error.status === 400) return res.status(400).json({ error: error.message });
      return next(error);
    }).catch(next);
  });
}

const receiveReportAttachments = receiveAttachments(reportAttachmentUpload);
const receiveAppealAttachments = receiveAttachments(appealAttachmentUpload);
const receiveTicketAttachments = receiveAttachments(ticketAttachmentUpload);

function isValidMediaAttachment(file, signature) {
  const startsWith = (...bytes) => bytes.every((byte, index) => signature[index] === byte);
  const isFtyp = signature.length >= 12 && signature.toString("ascii", 4, 8) === "ftyp";
  switch (file.mimetype) {
    case "image/jpeg": return file.size >= 4 && startsWith(0xff, 0xd8, 0xff);
    case "image/png": return file.size >= 24
      && startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
      && signature.toString("ascii", 12, 16) === "IHDR";
    case "image/gif": return file.size >= 14 && ["GIF87a", "GIF89a"].includes(signature.toString("ascii", 0, 6));
    case "image/webp": return file.size >= 12 && signature.toString("ascii", 0, 4) === "RIFF"
      && signature.toString("ascii", 8, 12) === "WEBP";
    case "image/avif": return file.size >= 16 && isFtyp && ["avif", "avis"].includes(signature.toString("ascii", 8, 12));
    case "video/mp4": return file.size >= 16 && isFtyp;
    case "video/quicktime": return file.size >= 16 && isFtyp && signature.toString("ascii", 8, 12) === "qt  ";
    case "video/webm": return file.size >= 5 && startsWith(0x1a, 0x45, 0xdf, 0xa3);
    default: return false;
  }
}

function isValidTicketAttachment(file, signature) {
  if (reportAttachmentTypes.has(file.mimetype)) return isValidMediaAttachment(file, signature);
  const startsWith = (...bytes) => bytes.every((byte, index) => signature[index] === byte);
  switch (file.mimetype) {
    case "application/pdf":
      return file.size >= 5 && signature.toString("ascii", 0, 5) === "%PDF-";
    case "text/plain":
    case "text/csv":
      return !signature.includes(0);
    case "application/rtf":
      return signature.toString("ascii", 0, 5) === "{\\rtf";
    case "application/msword":
    case "application/vnd.ms-excel":
    case "application/vnd.ms-powerpoint":
      return startsWith(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return startsWith(0x50, 0x4b, 0x03, 0x04);
    default:
      return false;
  }
}

async function validateTicketAttachments(files) {
  if (files.reduce((total, file) => total + file.size, 0) > MAX_TICKET_ATTACHMENT_TOTAL_SIZE) {
    throw Object.assign(new Error("Os anexos ultrapassam o limite total de 50 MB."), { status: 413 });
  }
  for (const file of files) {
    if (!file.size) {
      throw Object.assign(new Error(`O arquivo "${cleanAttachmentName(file.originalname)}" está vazio.`), { status: 400 });
    }
    const handle = await fsPromises.open(file.path, "r");
    const signature = Buffer.alloc(16);
    try {
      await handle.read(signature, 0, signature.length, 0);
    } finally {
      await handle.close();
    }
    if (!isValidTicketAttachment(file, signature)) {
      throw Object.assign(new Error(`O arquivo "${cleanAttachmentName(file.originalname)}" não corresponde ao formato informado.`), { status: 400 });
    }
  }
}

async function removePendingTicketFiles(files) {
  await removePendingFiles(files, "atendimento");
}

function saveTicketAttachments(ticketId, messageId, uploaderId, files) {
  if (!files.length) return;
  const insertAttachment = db.prepare(`
    INSERT INTO ticket_attachments
      (ticket_id, message_id, uploader_id, original_name, content_type, file_size, storage_name)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  db.transaction(() => {
    for (const file of files) {
      insertAttachment.run(ticketId, messageId, uploaderId, cleanAttachmentName(file.originalname),
        file.mimetype, file.size, file.filename);
    }
  })();
}

function saveTicketMessageAttachments(ticketId, messageId, uploaderId, files, res) {
  try {
    saveTicketAttachments(ticketId, messageId, uploaderId, files);
    return true;
  } catch (error) {
    console.error(`Mensagem do atendimento #${ticketId} salva, mas seus anexos não foram persistidos:`, error);
    res.status(503).json({
      error: "A mensagem foi salva, mas não foi possível salvar os anexos. Não reenvie; atualize o atendimento e confira a conversa.",
    });
    return false;
  }
}

function ticketMessageAttachmentLinks(ticketId, messages, routePrefix) {
  if (!messages.length) return messages;
  const stored = db.prepare(`
    SELECT id, message_id, original_name, content_type, file_size
    FROM ticket_attachments WHERE ticket_id = ? ORDER BY id
  `).all(ticketId);
  if (!stored.length) return messages;
  const byMessage = new Map();
  for (const attachment of stored) {
    const current = byMessage.get(attachment.message_id) || [];
    current.push({
      id: attachment.id,
      name: attachment.original_name,
      contentType: attachment.content_type,
      size: attachment.file_size,
      url: `${routePrefix}/${attachment.id}`,
    });
    byMessage.set(attachment.message_id, current);
  }
  return messages.map((message) => ({
    ...message,
    attachments: byMessage.get(message.id) || message.attachments,
  }));
}

function sendTicketAttachment(res, attachment) {
  if (!/^[\da-f-]{36}$/i.test(attachment.storage_name) || !ticketAttachmentTypes.has(attachment.content_type)) {
    return res.status(404).json({ error: "Anexo não encontrado." });
  }
  const filename = cleanAttachmentName(attachment.original_name);
  const fallbackName = filename.replace(/[^\x20-\x7e]|["\\;]/g, "_");
  res.set({
    "Cache-Control": "private, no-store",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Content-Type": attachment.content_type,
    "Content-Disposition": `${reportAttachmentTypes.has(attachment.content_type) ? "inline" : "attachment"}; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    "X-Content-Type-Options": "nosniff",
  });
  res.sendFile(attachment.storage_name, { root: TICKET_ATTACHMENT_DIRECTORY }, (error) => {
    if (!error) return;
    if (res.headersSent) {
      console.error(`Falha ao transmitir anexo do ticket ${attachment.ticket_id}:`, error);
      return res.destroy(error);
    }
    if (error.statusCode === 404) return res.status(404).json({ error: "Anexo não encontrado." });
    return apiError(res, error);
  });
}

async function removePendingFiles(files, context) {
  await Promise.all(files.map(async (file) => {
    try {
      await fsPromises.unlink(file.path);
    } catch (error) {
      if (error.code !== "ENOENT") console.error(`Falha ao remover anexo temporário de ${context}:`, error);
    }
  }));
}

async function removePendingReportFiles(files) {
  await removePendingFiles(files, "denúncia");
}

async function removePendingAppealFiles(files) {
  await removePendingFiles(files, "apelação");
}

function cleanAttachmentName(name) {
  return path.basename(name).replace(/[\\/]/g, "_").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 150) || "anexo";
}

function sendAppealAttachment(res, attachment) {
  if (!/^[\da-f-]{36}$/i.test(attachment.storage_name) || !reportAttachmentTypes.has(attachment.content_type)) {
    return res.status(404).json({ error: "Anexo não encontrado." });
  }
  const fallbackName = attachment.original_name.replace(/[^\x20-\x7e]|["\\;]/g, "_");
  res.set({
    "Cache-Control": "private, no-store",
    "Content-Type": attachment.content_type,
    "Content-Disposition": `inline; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(attachment.original_name)}`,
    "X-Content-Type-Options": "nosniff",
  });
  res.sendFile(attachment.storage_name, { root: APPEAL_ATTACHMENT_DIRECTORY }, (error) => {
    if (!error) return;
    if (res.headersSent) {
      console.error("Falha ao transmitir anexo privado de apelação:", error);
      return res.destroy(error);
    }
    if (error.statusCode === 404) return res.status(404).json({ error: "Anexo não encontrado." });
    return apiError(res, error);
  });
}

async function validateAppealAttachments(files) {
  if (files.reduce((total, file) => total + file.size, 0) > MAX_REPORT_ATTACHMENT_TOTAL_SIZE) {
    throw Object.assign(new Error("Os anexos ultrapassam o limite total de 50 MB."), { status: 413 });
  }
  for (const file of files) {
    const handle = await fsPromises.open(file.path, "r");
    const signature = Buffer.alloc(16);
    try {
      await handle.read(signature, 0, signature.length, 0);
    } finally {
      await handle.close();
    }
    if (!isValidMediaAttachment(file, signature)) {
      throw Object.assign(new Error(`O arquivo "${cleanAttachmentName(file.originalname)}" não corresponde ao formato informado.`), { status: 400 });
    }
  }
}

async function saveReportMessage({
  report, newReport, actorId, actorTag, authorType, body, files, conversationStatus,
}) {
  const cleanBody = typeof body === "string" ? body.trim() : "";
  if (cleanBody.length > 4000 || (!cleanBody && !files.length)) {
    throw Object.assign(new Error("Escreva uma mensagem de até 4.000 caracteres ou anexe pelo menos um arquivo."), { status: 400 });
  }
  let filesSaved = false;
  try {
    if (files.reduce((total, file) => total + file.size, 0) > MAX_REPORT_ATTACHMENT_TOTAL_SIZE) {
      throw Object.assign(new Error("Os anexos desta mensagem ultrapassam o limite total de 50 MB."), { status: 413 });
    }
    for (const file of files) {
      const handle = await fsPromises.open(file.path, "r");
      const signature = Buffer.alloc(16);
      try {
        await handle.read(signature, 0, signature.length, 0);
      } finally {
        await handle.close();
      }
      if (!isValidMediaAttachment(file, signature)) {
        throw Object.assign(new Error(`O arquivo "${cleanAttachmentName(file.originalname)}" não corresponde ao formato informado.`), { status: 400 });
      }
    }
    const createMessage = db.transaction(() => {
      let reportId = report?.id;
      if (report) {
        const currentReport = db.prepare(`
          SELECT reporter_id, conversation_status FROM member_reports WHERE id = ?
        `).get(report.id);
        if (!currentReport) throw Object.assign(new Error("Atendimento não encontrado."), { status: 404 });
        if (currentReport.conversation_status === "closed") {
          throw Object.assign(new Error("Este atendimento foi encerrado pela equipe."), { status: 409 });
        }
        if (authorType === "reporter" && currentReport.reporter_id !== actorId) {
          throw Object.assign(new Error("Você não pode responder a este atendimento."), { status: 403 });
        }
      }
      if (newReport) {
        const result = db.prepare(`
          INSERT INTO member_reports
            (guild_id, reporter_id, reporter_tag, target_id, target_tag, description,
              status, conversation_status, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 'pending', 'waiting_staff', datetime('now'))
        `).run(newReport.guild_id, newReport.reporter_id, newReport.reporter_tag,
          newReport.target_id, newReport.target_tag, cleanBody);
        reportId = Number(result.lastInsertRowid);
      }
      const result = db.prepare(`
        INSERT INTO member_report_messages (report_id, author_id, author_tag, author_type, body)
        VALUES (?, ?, ?, ?, ?)
      `).run(reportId, actorId, actorTag, authorType, cleanBody);
      const messageId = Number(result.lastInsertRowid);
      const insertAttachment = db.prepare(`
        INSERT INTO member_report_attachments
          (report_id, message_id, uploader_id, original_name, content_type, file_size, storage_name)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const file of files) {
        insertAttachment.run(reportId, messageId, actorId, cleanAttachmentName(file.originalname),
          file.mimetype, file.size, file.filename);
      }
      db.prepare(`
        UPDATE member_reports SET conversation_status = ?, status = 'pending', updated_at = datetime('now')
        WHERE id = ?
      `).run(conversationStatus, reportId);
      recordActivity({
        guildId: report?.guild_id || newReport.guild_id,
        actorId,
        actorTag,
        targetId: report?.reporter_id || newReport.reporter_id,
        targetTag: `Denúncia #${reportId}`,
        action: newReport ? "report_submitted" : "report_message",
        reason: newReport
          ? `Novo atendimento de denúncia #${reportId}.`
          : `${authorType === "staff" ? "Resposta da equipe" : "Nova mensagem do autor"} no atendimento #${reportId}.`,
      });
      return { reportId, messageId };
    });
    const result = createMessage();
    filesSaved = true;
    return result;
  } finally {
    if (!filesSaved) await removePendingReportFiles(files);
  }
}

function reportThreadMessages(reportId) {
  const messages = db.prepare(`
    SELECT id, author_id, author_tag, author_type, body, created_at
    FROM member_report_messages WHERE report_id = ? ORDER BY id
  `).all(reportId);
  const attachments = db.prepare(`
    SELECT id, message_id, original_name, content_type, file_size
    FROM member_report_attachments WHERE report_id = ? ORDER BY id
  `).all(reportId);
  const attachmentsByMessage = new Map();
  for (const attachment of attachments) {
    const current = attachmentsByMessage.get(attachment.message_id) || [];
    current.push(attachment);
    attachmentsByMessage.set(attachment.message_id, current);
  }
  return messages.map((message) => ({
    ...message,
    attachments: attachmentsByMessage.get(message.id) || [],
  }));
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function requireStaff(permission) {
  return async (req, res, next) => {
    try {
      if (!req.session.discordId) {
        return res.status(401).json({ error: "Entre com o Discord para continuar." });
      }
      if (!client.isReady()) return res.status(503).json({ error: "O bot Discord está desconectado; a verificação de cargos está indisponível." });
      const guild = await client.guilds.fetch(GUILD_ID);
      const member = await fetchVerifiedMember(guild, req.session.discordId);
      const access = getActorAccess(member, db, guild.id);
      if (!access.can("site.access")) return res.status(403).json({ error: "Seu cargo não possui permissão de entrada neste painel." });
      if (permission && !access.can(permission)) return res.status(403).json({ error: "Seu cargo não tem permissão para esta área." });
      req.staff = { guild, member, access, user: member.user };
      return next();
    } catch (error) {
      if (error.code === 10004 || error.code === 10007 || error.code === 10013) {
        return res.status(403).json({ error: "Não foi possível confirmar seu acesso ao servidor. Verifique se você ainda é membro." });
      }
      return next(error);
    }
  };
}

function receiveBackupFile(req, res, next) {
  backupUpload.single("backup")(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE";
      return res.status(tooLarge ? 413 : 400).json({
        error: tooLarge ? "O arquivo de backup excede 20 MB." : "Envie somente um arquivo de backup.",
      });
    }
    return next(error);
  });
}

const authenticateStaff = (permission) => asyncRoute(async (req, res, next) => {
  return requireStaff(permission)(req, res, next);
});

const authenticateGuildMember = () => asyncRoute(async (req, res, next) => {
  try {
    if (!req.session.discordId) return res.status(401).json({ error: "Entre com o Discord para continuar." });
    if (!GUILD_ID) return res.status(503).json({ error: "O servidor Discord não está configurado." });
    if (!client.isReady()) return res.status(503).json({ error: "O bot Discord está desconectado." });
    const guild = await client.guilds.fetch(GUILD_ID);
    const member = await fetchVerifiedMember(guild, req.session.discordId);
    const access = getActorAccess(member, db, guild.id);
    req.streamUser = { guild, member, access, user: member.user };
    return next();
  } catch (error) {
    if ([10004, 10007, 10013].includes(error.code)) {
      return res.status(403).json({ error: "Você precisa pertencer ao servidor Discord." });
    }
    return next(error);
  }
});

const authenticateAppealUser = () => asyncRoute(async (req, res, next) => {
  if (!req.session.discordId) return res.status(401).json({ error: "Entre com o Discord para continuar." });
  if (!GUILD_ID) return res.status(503).json({ error: "O servidor Discord não está configurado." });
  const user = {
    id: req.session.discordId,
    tag: req.session.discordTag || req.session.discordId,
    username: req.session.discordUsername || req.session.discordId,
  };
  req.appealUser = { guildId: GUILD_ID, user };
  return next();
});

function requireCsrf(req, res, next) {
  const origin = req.get("origin");
  let trustedOrigin;
  try {
    trustedOrigin = new URL(PUBLIC_URL).origin;
  } catch (error) {
    return next(new Error("PUBLIC_URL invalida."));
  }
  if (!origin || origin !== trustedOrigin || !req.session.csrf
    || req.get("x-csrf-token") !== req.session.csrf) {
    return res.status(403).json({ error: "Requisição bloqueada pela proteção CSRF. Atualize o painel e tente novamente." });
  }
  next();
}

function requireSameOrigin(req, res, next) {
  let trustedOrigin;
  try {
    trustedOrigin = new URL(PUBLIC_URL).origin;
  } catch (error) {
    return next(new Error("PUBLIC_URL invalida."));
  }
  if (!req.get("origin") || req.get("origin") !== trustedOrigin) {
    return res.status(403).json({ error: "Requisição bloqueada. Atualize a página e tente novamente." });
  }
  next();
}

const authenticateStreamUser = () => asyncRoute(async (req, res, next) => {
  try {
    if (req.session.discordId) {
      if (!client.isReady()) return res.status(503).json({ error: "O bot Discord está desconectado." });
      const guild = await client.guilds.fetch(GUILD_ID);
      const member = await fetchVerifiedMember(guild, req.session.discordId);
      const access = getActorAccess(member, db, guild.id);
      req.streamUser = { guild, member, access, user: member.user, isGuest: false };
      return next();
    }
    if (req.session.guestId && req.session.guestTag && GUILD_ID) {
      req.streamUser = {
        guild: { id: GUILD_ID },
        member: null,
        access: null,
        isGuest: true,
        user: {
          id: req.session.guestId,
          tag: req.session.guestTag,
          username: req.session.guestTag,
          globalName: req.session.guestTag,
        },
      };
      return next();
    }
    return res.status(401).json({ error: "Entre com o Discord ou informe um nome para continuar." });
  } catch (error) {
    if ([10004, 10007, 10013].includes(error.code)) {
      return res.status(403).json({ error: "Você precisa pertencer ao servidor Discord." });
    }
    return next(error);
  }
});

const mutating = [requireCsrf];
const oauthLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });
const moderationLimiter = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false });
const appealLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: "draft-8", legacyHeaders: false });
const ticketLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });
const guestIdentityLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false });

app.get("/api/status", (_req, res) => {
  const required = ["DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "DISCORD_BOT_TOKEN", "DISCORD_GUILD_ID", "DISCORD_REDIRECT_URI", "SESSION_SECRET"];
  const missing = required.filter((key) => !process.env[key]);
  res.json({
    configured: isDiscordConfigured() && Boolean(process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32),
    missing: missing.filter((key) => key !== "DISCORD_CLIENT_SECRET" && key !== "DISCORD_BOT_TOKEN" && key !== "SESSION_SECRET"),
    botConnected: client.isReady(),
    botError: Boolean(botStartError),
  });
});

app.get("/api/operations/health", authenticateStaff("settings.manage"), asyncRoute(async (req, res) => {
  const guildId = req.staff.guild.id;
  const quickCheck = db.pragma("quick_check")[0]?.quick_check;
  const dbBytes = fs.statSync(db.name).size;
  const walPath = `${db.name}-wal`;
  const walBytes = fs.existsSync(walPath) ? fs.statSync(walPath).size : 0;
  const botMember = req.staff.guild.members.me;
  const requiredBotPermissions = [
    ["Ver registro de auditoria", PermissionFlagsBits.ViewAuditLog],
    ["Banir membros", PermissionFlagsBits.BanMembers],
    ["Expulsar membros", PermissionFlagsBits.KickMembers],
    ["Aplicar timeout", PermissionFlagsBits.ModerateMembers],
    ["Gerenciar canais", PermissionFlagsBits.ManageChannels],
    ["Gerenciar webhooks", PermissionFlagsBits.ManageWebhooks],
    ["Ler histórico de mensagens", PermissionFlagsBits.ReadMessageHistory],
    ["Enviar mensagens", PermissionFlagsBits.SendMessages],
  ];
  const missingBotPermissions = requiredBotPermissions
    .filter(([, permission]) => !botMember?.permissions.has(permission))
    .map(([label]) => label);
  const jobs = {
    failedModeration: db.prepare(
      "SELECT COUNT(*) AS count FROM scheduled_moderation WHERE guild_id = ? AND status = 'failed'",
    ).get(guildId).count,
    failedAnnouncements: db.prepare(
      "SELECT COUNT(*) AS count FROM scheduled_announcements WHERE guild_id = ? AND status = 'failed'",
    ).get(guildId).count,
    failedStreams: db.prepare(
      "SELECT COUNT(*) AS count FROM stream_schedules WHERE guild_id = ? AND status = 'failed'",
    ).get(guildId).count,
    failedEventReminders: db.prepare(
      "SELECT COUNT(*) AS count FROM community_events WHERE guild_id = ? AND reminder_status = 'failed'",
    ).get(guildId).count,
    dueModeration: db.prepare(`
      SELECT COUNT(*) AS count FROM scheduled_moderation
      WHERE guild_id = ? AND status = 'pending' AND execute_at <= datetime('now')
    `).get(guildId).count,
    dueAnnouncements: db.prepare(`
      SELECT COUNT(*) AS count FROM scheduled_announcements
      WHERE guild_id = ? AND status = 'pending' AND send_at <= datetime('now')
    `).get(guildId).count,
  };
  const checkpoints = Object.fromEntries(db.prepare(`
    SELECT checkpoint, completed_at FROM operational_checkpoints WHERE guild_id = ?
  `).all(guildId).map((row) => [row.checkpoint, row.completed_at]));
  const backupVerifiedAt = checkpoints.backup_restore_test;
  const backupStatus = backupVerifiedAt ? "ok" : "warning";
  const backupDetail = backupVerifiedAt
    ? `Restauração isolada verificada em ${backupVerifiedAt}.`
    : checkpoints.backup_export
      ? `Último backup exportado em ${checkpoints.backup_export}; restauração ainda não testada.`
      : "Ainda não há backup exportado e validado por este painel.";
  const checks = [
    {
      id: "database",
      label: "Integridade do banco",
      status: quickCheck === "ok" ? "ok" : "error",
      detail: quickCheck === "ok" ? "SQLite passou na verificação rápida." : "A verificação do SQLite encontrou uma inconsistência.",
    },
    {
      id: "bot",
      label: "Gateway do Discord",
      status: client.isReady() ? "ok" : "error",
      detail: client.isReady() ? `Conectado · ${client.ws.ping} ms` : "Bot desconectado; operações Discord podem falhar.",
    },
    {
      id: "permissions",
      label: "Permissões do bot",
      status: missingBotPermissions.length ? "warning" : "ok",
      detail: missingBotPermissions.length
        ? `Faltando: ${missingBotPermissions.join(", ")}`
        : "Permissões essenciais encontradas no servidor.",
    },
    {
      id: "jobs",
      label: "Tarefas agendadas",
      status: Object.values(jobs).some((count) => count > 0) ? "warning" : "ok",
      detail: `${jobs.failedModeration + jobs.failedAnnouncements + jobs.failedStreams + jobs.failedEventReminders} falhas · ${jobs.dueModeration + jobs.dueAnnouncements} tarefas vencidas`,
    },
    {
      id: "backup",
      label: "Backup e restauração",
      status: backupStatus,
      detail: backupDetail,
    },
  ];
  res.json({
    checkedAt: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    discordLatencyMs: client.isReady() ? client.ws.ping : null,
    database: { quickCheck, sizeBytes: dbBytes, walBytes },
    missingBotPermissions,
    jobs,
    checkpoints,
    checks,
  });
}));

app.get("/auth/discord", oauthLimiter, (req, res) => {
  if (!isDiscordConfigured() || !process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    return res.status(503).send("Configure as credenciais Discord e SESSION_SECRET no ambiente antes de entrar.");
  }
  const state = crypto.randomBytes(32).toString("hex");
  req.session.oauthState = state;
  const requestedReturn = typeof req.query.next === "string" ? req.query.next : "";
  req.session.oauthReturnTo = requestedReturn === "/appeal" || requestedReturn === "/report"
    || requestedReturn === "/ticket" || requestedReturn === "/elenco" || requestedReturn === "/events"
    || /^\/comunicacao(?:\?(?:room=[A-Za-z0-9-]+|join=[A-Za-z0-9-]+(?:&code=[A-Za-z0-9]+)?))?$/.test(requestedReturn)
    || /^\/invite\/[A-Za-z0-9]+$/.test(requestedReturn)
    ? requestedReturn
    : "/";
  markSessionDirty(req);
  req.saveSession();
  const parameters = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID,
    redirect_uri: process.env.DISCORD_REDIRECT_URI,
    response_type: "code",
    scope: "identify",
    state,
  });
  res.redirect(`https://discord.com/oauth2/authorize?${parameters.toString()}`);
});

app.get("/auth/discord/callback", oauthLimiter, asyncRoute(async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return res.redirect("/?login=cancelled");
  if (typeof code !== "string" || typeof state !== "string" || !req.session.oauthState
    || state !== req.session.oauthState) {
    req.destroySession();
    return res.redirect("/?login=invalid");
  }
  if (!client.isReady()) return res.redirect("/?login=bot-offline");

  const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.DISCORD_CLIENT_ID,
      client_secret: process.env.DISCORD_CLIENT_SECRET,
      grant_type: "authorization_code",
      code,
      redirect_uri: process.env.DISCORD_REDIRECT_URI,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!tokenResponse.ok) throw Object.assign(new Error("Falha na troca do código OAuth com o Discord."), { status: 502 });
  const token = await tokenResponse.json();
  const userResponse = await fetch("https://discord.com/api/users/@me", {
    headers: { Authorization: `Bearer ${token.access_token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!userResponse.ok) throw Object.assign(new Error("Não foi possível identificar a conta Discord."), { status: 502 });
  const discordUser = await userResponse.json();

  const returnTo = req.session.oauthReturnTo || "/";
  const appealPage = returnTo === "/appeal";
  let guild;
  let member = null;
  try {
    guild = await client.guilds.fetch(GUILD_ID);
    member = await guild.members.fetch({ user: discordUser.id, force: true });
  } catch (error) {
    if ([10007, 10013].includes(error.code) && appealPage) {
      // OAuth identity is sufficient for an appeal; the API limits cases to this account ID.
    } else if ([10004, 10007, 10013].includes(error.code)) {
      return res.redirect("/?login=not-member");
    } else throw error;
  }
  if (member) {
    const bannerUrl = typeof discordUser.banner === "string"
      ? client.rest.cdn.banner(discordUser.id, discordUser.banner, { size: 1024 })
      : "";
    db.prepare(`
      UPDATE roster_members SET discord_banner_url = ?
      WHERE guild_id = ? AND discord_id = ?
    `).run(bannerUrl, guild.id, discordUser.id);
    invalidateRosterDiscordProfile(discordUser.id, guild.id);
  }
  const access = member ? getActorAccess(member, db, guild.id) : { roleIds: [] };
  if (member) verifiedMembers.set(member.id, { member, expiresAt: Date.now() + 30_000 });
  const memberPage = returnTo === "/appeal" || returnTo === "/elenco"
    || (["/report", "/ticket"].includes(returnTo) && Boolean(member))
    || /^\/comunicacao(?:\?(?:room|join)=[A-Za-z0-9-]+(?:&code=[A-Za-z0-9]+)?)?$/.test(returnTo)
    || /^\/invite\/[A-Za-z0-9]+$/.test(returnTo);
  if (!access.roleIds.length && !memberPage) return res.redirect("/?login=unauthorized");
  const oldId = req.sessionId;
  req.sessionId = crypto.randomBytes(32).toString("base64url");
  req.session = {
    discordId: discordUser.id,
    discordTag: discordUser.discriminator && discordUser.discriminator !== "0"
      ? `${discordUser.username}#${discordUser.discriminator}` : discordUser.username,
    discordUsername: discordUser.username,
    discordAvatar: discordUser.avatar
      ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.png?size=128`
      : defaultDiscordAvatarUrl(discordUser.id),
    csrf: crypto.randomBytes(32).toString("base64url"),
  };
  if (oldId) db.prepare("DELETE FROM sessions WHERE sid = ?").run(oldId);
  req.saveSession();
  res.redirect(returnTo);
}));

app.post("/auth/logout", requireCsrf, (req, res) => {
  const userId = req.session.discordId;
  req.destroySession();
  if (userId) notifyAccessChanged(userId);
  res.json({ ok: true });
});

app.get("/api/guest/session", (req, res) => {
  if (!req.session.guestId || !req.session.guestTag || !req.session.csrf) {
    return res.json({ guest: null });
  }
  res.json({
    guest: { id: req.session.guestId, username: req.session.guestTag, globalName: req.session.guestTag },
    csrf: req.session.csrf,
  });
});

app.post("/api/guest/identity", guestIdentityLimiter, requireSameOrigin, (req, res) => {
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    return res.status(503).json({ error: "O acesso de convidados exige SESSION_SECRET configurado com pelo menos 32 caracteres." });
  }
  if (req.session.discordId) return res.status(409).json({ error: "Sua sessão já está conectada ao Discord." });
  const name = normalizeGuestName(req.body.name);
  if (!name) return res.status(400).json({ error: "Informe um nome de 2 a 32 caracteres, sem < ou >." });
  req.sessionId = req.sessionId || crypto.randomBytes(32).toString("base64url");
  req.session = {
    guestId: req.session.guestId || `guest_${crypto.randomUUID()}`,
    guestTag: name,
    csrf: req.session.csrf || crypto.randomBytes(32).toString("base64url"),
  };
  req.saveSession();
  res.json({
    guest: { id: req.session.guestId, username: name, globalName: name },
    csrf: req.session.csrf,
  });
});

app.get("/api/me", authenticateGuildMember(), (req, res) => {
  if (!req.session.csrf) {
    req.session.csrf = crypto.randomBytes(32).toString("base64url");
    markSessionDirty(req);
  }
  db.prepare(`
    INSERT INTO session_audit (guild_id, user_id, user_tag, event, ip_address, user_agent)
    VALUES (?, ?, ?, 'session_check', ?, ?)
  `).run(req.streamUser.guild.id, req.streamUser.user.id, req.streamUser.user.tag,
    req.ip, req.get("user-agent") || "");
  res.json({
    user: {
      id: req.streamUser.user.id,
      username: req.streamUser.user.username,
      globalName: req.streamUser.user.globalName,
      avatar: req.streamUser.user.displayAvatarURL({ size: 128, extension: "png" }),
    },
    guild: { id: req.streamUser.guild.id, name: req.streamUser.guild.name, icon: req.streamUser.guild.iconURL({ size: 64 }) },
    roles: req.streamUser.access.roleIds.map((id) => req.streamUser.guild.roles.cache.get(id)?.name || id),
    permissions: req.streamUser.access.permissions,
    rank: req.streamUser.access.rank,
    csrf: req.session.csrf,
  });
});

app.get("/api/appeal/session", authenticateAppealUser(), (req, res) => {
  if (!req.session.csrf) {
    req.session.csrf = crypto.randomBytes(32).toString("base64url");
    markSessionDirty(req);
  }
  res.json({
    user: {
      id: req.appealUser.user.id,
      username: req.appealUser.user.username,
      avatar: req.session.discordAvatar || defaultDiscordAvatarUrl(req.session.discordId),
    },
    csrf: req.session.csrf,
  });
});

app.get("/api/report/session", authenticateAppealUser(), (req, res) => {
  if (!req.session.csrf) {
    req.session.csrf = crypto.randomBytes(32).toString("base64url");
    markSessionDirty(req);
  }
  res.json({
    user: {
      id: req.appealUser.user.id,
      username: req.appealUser.user.username,
      avatar: req.session.discordAvatar || defaultDiscordAvatarUrl(req.appealUser.user.id),
    },
    csrf: req.session.csrf,
  });
});

app.get("/api/report/members", authenticateGuildMember(), asyncRoute(async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  if (query.length < 2) return res.json({ members: [] });
  let members;
  if (/^\d{17,20}$/.test(query)) {
    const member = await req.streamUser.guild.members.fetch(query).catch((error) => {
      if ([10007, 10013].includes(error.code)) return null;
      throw error;
    });
    members = member ? [member] : [];
  } else {
    members = [...(await req.streamUser.guild.members.fetch({ query, limit: 10 })).values()];
  }
  res.json({
    members: members.filter((member) => member.id !== req.streamUser.user.id).slice(0, 10).map((member) => ({
      id: member.id,
      username: member.user.username,
      globalName: member.user.globalName,
      tag: member.user.tag,
      avatar: member.user.displayAvatarURL({ size: 64, extension: "png" }),
    })),
  });
}));

app.post("/api/reports", mutating, appealLimiter, authenticateGuildMember(), receiveReportAttachments, asyncRoute(async (req, res) => {
  const description = typeof req.body.description === "string" ? req.body.description.trim() : "";
  const targetId = typeof req.body.targetId === "string" ? req.body.targetId.trim() : "";
  if (description.length < 20 || description.length > 2000 || !/^\d{17,20}$/.test(targetId)
    || targetId === req.streamUser.user.id) {
    await removePendingReportFiles(req.files || []);
    return res.status(400).json({ error: "Selecione outro membro do servidor e descreva o ocorrido (20–2.000 caracteres)." });
  }
  const target = await req.streamUser.guild.members.fetch(targetId).catch(async (error) => {
    if ([10007, 10013].includes(error.code)) {
      await removePendingReportFiles(req.files || []);
      return null;
    }
    await removePendingReportFiles(req.files || []);
    throw error;
  });
  if (!target) return res.status(400).json({ error: "O membro selecionado não está mais no servidor." });
  const { reportId } = await saveReportMessage({
    newReport: {
      guild_id: req.streamUser.guild.id,
      reporter_id: req.streamUser.user.id,
      reporter_tag: req.streamUser.user.tag,
      target_id: target.id,
      target_tag: target.user.tag,
    },
    actorId: req.streamUser.user.id,
    actorTag: req.streamUser.user.tag,
    authorType: "reporter",
    body: description,
    files: req.files || [],
    conversationStatus: "waiting_staff",
  });
  const report = db.prepare("SELECT id, target_tag FROM member_reports WHERE id = ?").get(reportId);
  void notifyStaff(req.streamUser.guild, db,
    `Novo atendimento de denúncia #${report.id} enviado por ${req.streamUser.user.tag} sobre ${report.target_tag}.`)
    .catch((error) => console.error(`Falha ao notificar sobre a denúncia #${report.id}:`, error));
  events.emit("update", { type: "report", id: report.id, status: "waiting_staff" });
  res.status(201).json({ id: report.id });
}));

app.get("/api/my/reports", authenticateAppealUser(), (req, res) => {
  const reports = db.prepare(`
    SELECT r.id, r.target_id, r.target_tag, r.status, r.conversation_status, r.created_at, r.updated_at,
      (SELECT body FROM member_report_messages m WHERE m.report_id = r.id ORDER BY m.id DESC LIMIT 1) AS last_message,
      (SELECT author_type FROM member_report_messages m WHERE m.report_id = r.id ORDER BY m.id DESC LIMIT 1) AS last_author_type
    FROM member_reports r
    WHERE r.guild_id = ? AND r.reporter_id = ?
    ORDER BY r.updated_at DESC LIMIT 50
  `).all(req.appealUser.guildId, req.appealUser.user.id);
  res.json({ reports });
});

app.get("/api/my/reports/:id", authenticateAppealUser(), (req, res) => {
  const report = db.prepare(`
    SELECT * FROM member_reports WHERE id = ? AND guild_id = ? AND reporter_id = ?
  `).get(req.params.id, req.appealUser.guildId, req.appealUser.user.id);
  if (!report) return res.status(404).json({ error: "Atendimento não encontrado." });
  res.json({ report, messages: reportThreadMessages(report.id) });
});

app.post("/api/my/reports/:id/messages", mutating, appealLimiter, authenticateAppealUser(), receiveReportAttachments, asyncRoute(async (req, res) => {
  const report = db.prepare(`
    SELECT * FROM member_reports WHERE id = ? AND guild_id = ? AND reporter_id = ?
  `).get(req.params.id, req.appealUser.guildId, req.appealUser.user.id);
  if (!report) {
    await removePendingReportFiles(req.files || []);
    return res.status(404).json({ error: "Atendimento não encontrado." });
  }
  if (report.conversation_status === "closed") {
    await removePendingReportFiles(req.files || []);
    return res.status(409).json({ error: "Este atendimento foi encerrado pela equipe." });
  }
  const { messageId } = await saveReportMessage({
    report,
    actorId: req.appealUser.user.id,
    actorTag: req.appealUser.user.tag,
    authorType: "reporter",
    body: req.body.message,
    files: req.files || [],
    conversationStatus: "waiting_staff",
  });
  void client.guilds.fetch(req.appealUser.guildId).then((guild) => notifyStaff(guild, db,
    `Nova mensagem no atendimento de denúncia #${report.id} enviada por ${req.appealUser.user.tag}.`))
    .catch((error) => console.error(`Falha ao notificar sobre a mensagem da denúncia #${report.id}:`, error));
  events.emit("update", { type: "report", id: report.id, messageId, status: "waiting_staff" });
  res.status(201).json({ ok: true });
}));

app.get("/api/report-tickets", authenticateStaff("reports.manage"), (req, res) => {
  const status = req.query.status === "closed" ? "closed" : "active";
  const reports = db.prepare(`
    SELECT r.id, r.reporter_id, r.reporter_tag, r.target_id, r.target_tag,
      r.assignee_id, r.assignee_tag, r.conversation_status,
      r.created_at, r.updated_at,
      (SELECT body FROM member_report_messages m WHERE m.report_id = r.id ORDER BY m.id DESC LIMIT 1) AS last_message,
      (SELECT author_type FROM member_report_messages m WHERE m.report_id = r.id ORDER BY m.id DESC LIMIT 1) AS last_author_type,
      (SELECT COUNT(*) FROM member_report_messages m WHERE m.report_id = r.id) AS message_count
    FROM member_reports r
    WHERE r.guild_id = ? AND ((? = 'active' AND r.conversation_status != 'closed')
      OR (? = 'closed' AND r.conversation_status = 'closed'))
    ORDER BY r.updated_at DESC LIMIT 100
  `).all(req.staff.guild.id, status, status);
  res.json({ reports });
});

app.get("/api/report-tickets/:id", authenticateStaff("reports.manage"), (req, res) => {
  const report = db.prepare("SELECT * FROM member_reports WHERE id = ? AND guild_id = ?")
    .get(req.params.id, req.staff.guild.id);
  if (!report) return res.status(404).json({ error: "Atendimento não encontrado." });
  res.json({ report, messages: reportThreadMessages(report.id) });
});

app.post("/api/report-tickets/:id/messages", mutating, authenticateStaff("reports.manage"), receiveReportAttachments, asyncRoute(async (req, res) => {
  const report = db.prepare("SELECT * FROM member_reports WHERE id = ? AND guild_id = ?")
    .get(req.params.id, req.staff.guild.id);
  if (!report) {
    await removePendingReportFiles(req.files || []);
    return res.status(404).json({ error: "Atendimento não encontrado." });
  }
  if (report.conversation_status === "closed") {
    await removePendingReportFiles(req.files || []);
    return res.status(409).json({ error: "Reabra o atendimento antes de responder." });
  }
  const { messageId } = await saveReportMessage({
    report,
    actorId: req.staff.user.id,
    actorTag: req.staff.user.tag,
    authorType: "staff",
    body: req.body.message,
    files: req.files || [],
    conversationStatus: "waiting_member",
  });
  void req.staff.guild.members.fetch(report.reporter_id).then((member) => member.send({
    content: `A equipe respondeu ao seu atendimento de denúncia #${report.id}. Consulte a conversa em ${PUBLIC_URL}/report.`,
    allowedMentions: { parse: [] },
  })).catch((error) => console.error(`Falha ao notificar o autor da denúncia #${report.id}:`, error));
  events.emit("update", { type: "report", id: report.id, messageId, status: "waiting_member" });
  res.status(201).json({ ok: true });
}));

app.patch("/api/report-tickets/:id", mutating, authenticateStaff("reports.manage"), (req, res) => {
  const report = db.prepare("SELECT * FROM member_reports WHERE id = ? AND guild_id = ?")
    .get(req.params.id, req.staff.guild.id);
  if (!report) return res.status(404).json({ error: "Atendimento não encontrado." });
  if (req.body.operation === "claim") {
    if (report.conversation_status === "closed") {
      return res.status(409).json({ error: "Reabra o atendimento antes de assumi-lo." });
    }
    if (report.assignee_id && report.assignee_id !== req.staff.user.id) {
      return res.status(409).json({ error: `Este atendimento já está atribuído a ${report.assignee_tag}.` });
    }
    db.prepare(`
      UPDATE member_reports SET assignee_id = ?, assignee_tag = ?, updated_at = datetime('now')
      WHERE id = ? AND guild_id = ?
    `).run(req.staff.user.id, req.staff.user.tag, report.id, req.staff.guild.id);
    recordActivity({
      guildId: req.staff.guild.id,
      actorId: req.staff.user.id,
      actorTag: req.staff.user.tag,
      targetId: report.reporter_id,
      targetTag: `Denúncia #${report.id}`,
      action: "report_claim",
      reason: `Atendimento de denúncia #${report.id} assumido.`,
    });
    events.emit("update", { type: "report", id: report.id, operation: "claim" });
    return res.json({ ok: true });
  }
  const status = req.body.status;
  if (status !== "closed" && status !== "waiting_staff") {
    return res.status(400).json({ error: "Status de atendimento inválido." });
  }
  if (status === report.conversation_status || (status === "closed" && report.conversation_status === "closed")) {
    return res.status(409).json({ error: "O atendimento já está nesse status." });
  }
  const close = status === "closed";
  db.prepare(`
    UPDATE member_reports SET conversation_status = ?, status = ?, reviewer_id = ?, reviewer_tag = ?,
      reviewed_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END,
      decision = CASE WHEN ? = 1 THEN 'Atendimento encerrado pela equipe.' ELSE NULL END,
      updated_at = datetime('now') WHERE id = ? AND guild_id = ?
  `).run(status, close ? "resolved" : "pending", close ? req.staff.user.id : null,
    close ? req.staff.user.tag : null, close ? 1 : 0, close ? 1 : 0, report.id, req.staff.guild.id);
  recordActivity({
    guildId: req.staff.guild.id,
    actorId: req.staff.user.id,
    actorTag: req.staff.user.tag,
    targetId: report.reporter_id,
    targetTag: `Denúncia #${report.id}`,
    action: "report_decision",
    reason: close ? `Atendimento de denúncia #${report.id} encerrado.` : `Atendimento de denúncia #${report.id} reaberto.`,
  });
  events.emit("update", { type: "report", id: report.id, status });
  res.json({ ok: true });
});

app.get("/api/reports/:reportId/attachments/:attachmentId", authenticateAppealUser(), (req, res) => {
  const attachment = db.prepare(`
    SELECT a.*, r.reporter_id FROM member_report_attachments a
    JOIN member_reports r ON r.id = a.report_id
    WHERE a.id = ? AND a.report_id = ? AND r.guild_id = ?
  `).get(req.params.attachmentId, req.params.reportId, req.appealUser.guildId);
  if (!attachment) return res.status(404).json({ error: "Anexo não encontrado." });
  if (attachment.reporter_id !== req.appealUser.user.id) {
    return authenticateStaff("reports.manage")(req, res, () => sendReportAttachment(res, attachment));
  }
  return sendReportAttachment(res, attachment);
});

function sendReportAttachment(res, attachment) {
  if (path.basename(attachment.storage_name) !== attachment.storage_name) {
    return res.status(404).json({ error: "Anexo não encontrado." });
  }
  const stream = fs.createReadStream(path.join(REPORT_ATTACHMENT_DIRECTORY, attachment.storage_name));
  stream.on("error", (error) => {
    console.error(`Falha ao ler anexo ${attachment.id} do atendimento #${attachment.report_id}:`, error);
    if (!res.headersSent) res.status(404).json({ error: "O arquivo não está disponível." });
    else res.destroy(error);
  });
  res.setHeader("Content-Type", attachment.content_type);
  res.setHeader("Content-Length", attachment.file_size);
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(attachment.original_name)}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  stream.pipe(res);
}

app.get("/api/reports", authenticateStaff("reports.manage"), (req, res) => {
  const status = ["pending", "resolved", "dismissed"].includes(req.query.status)
    ? req.query.status : "pending";
  const reports = db.prepare(`
    SELECT * FROM member_reports WHERE guild_id = ? AND status = ?
    ORDER BY created_at DESC LIMIT 100
  `).all(req.staff.guild.id, status);
  res.json({ reports });
});

app.patch("/api/reports/:id", mutating, authenticateStaff("reports.manage"), asyncRoute(async (req, res) => {
  const report = db.prepare("SELECT * FROM member_reports WHERE id = ? AND guild_id = ?")
    .get(req.params.id, req.staff.guild.id);
  if (!report) return res.status(404).json({ error: "Denúncia não encontrada." });
  if (report.status !== "pending") return res.status(409).json({ error: "Esta denúncia já foi analisada." });
  const { status } = req.body;
  const decision = typeof req.body.decision === "string" ? req.body.decision.trim() : "";
  if (!["resolved", "dismissed"].includes(status) || decision.length < 5 || decision.length > 1000) {
    return res.status(400).json({ error: "Informe uma decisão e uma justificativa entre 5 e 1.000 caracteres." });
  }
  const updated = db.prepare(`
    UPDATE member_reports SET status = ?, conversation_status = 'closed',
      reviewer_id = ?, reviewer_tag = ?, decision = ?, updated_at = datetime('now'),
      reviewed_at = datetime('now') WHERE id = ? AND guild_id = ? AND status = 'pending'
  `).run(status, req.staff.user.id, req.staff.user.tag, decision, report.id, req.staff.guild.id);
  if (updated.changes !== 1) {
    return res.status(409).json({ error: "Esta denúncia já foi analisada." });
  }
  recordActivity({
    guildId: req.staff.guild.id,
    actorId: req.staff.user.id,
    actorTag: req.staff.user.tag,
    targetId: report.reporter_id,
    targetTag: report.reporter_tag,
    action: "report_decision",
    reason: `Denúncia #${report.id} ${status === "resolved" ? "resolvida" : "arquivada"}: ${decision}`,
  });
  events.emit("update", { type: "report", id: report.id, status: "closed" });
  try {
    const member = await req.staff.guild.members.fetch(report.reporter_id);
    await member.send({
      content: `Seu atendimento de denúncia #${report.id} foi encerrado.\n\n${decision}`,
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    console.error(`Não foi possível notificar o autor da denúncia #${report.id}:`, error);
  }
  res.json({ ok: true });
}));

app.get("/api/appeal/cases", authenticateAppealUser(), (req, res) => {
  const cases = db.prepare(`
    SELECT a.id, a.action, a.reason, a.duration_ms, a.evidence_url, a.created_at,
      p.id AS appeal_id, p.status AS appeal_status, p.decision, p.reviewed_at,
      p.reversal_status, p.reversal_action_id
    FROM moderation_actions a
    LEFT JOIN moderation_appeals p ON p.guild_id = a.guild_id AND p.action_id = a.id
    WHERE a.guild_id = ? AND a.target_id = ?
      AND a.action IN ('ban', 'kick', 'timeout', 'warn')
    ORDER BY a.id DESC LIMIT 50
  `).all(req.appealUser.guildId, req.appealUser.user.id);
  const appealIds = cases.map((item) => item.appeal_id).filter(Boolean);
  const attachmentsByAppeal = new Map();
  if (appealIds.length) {
    const attachments = db.prepare(`
      SELECT id, appeal_id, original_name, content_type, file_size
      FROM moderation_appeal_attachments
      WHERE guild_id = ? AND appeal_id IN (${appealIds.map(() => "?").join(",")})
      ORDER BY id
    `).all(req.appealUser.guildId, ...appealIds);
    for (const attachment of attachments) {
      const current = attachmentsByAppeal.get(attachment.appeal_id) || [];
      current.push(attachment);
      attachmentsByAppeal.set(attachment.appeal_id, current);
    }
  }
  res.json({
    cases: cases.map((item) => ({
      ...item,
      attachments: attachmentsByAppeal.get(item.appeal_id) || [],
    })),
  });
});

app.get("/api/appeal/cases/:appealId/attachments/:attachmentId", authenticateAppealUser(), asyncRoute(async (req, res) => {
  const attachment = db.prepare(`
    SELECT f.storage_name, f.content_type, f.original_name
    FROM moderation_appeal_attachments f
    JOIN moderation_appeals p ON p.id = f.appeal_id AND p.guild_id = f.guild_id
    WHERE f.id = ? AND f.appeal_id = ? AND f.guild_id = ? AND p.member_id = ?
  `).get(req.params.attachmentId, req.params.appealId,
    req.appealUser.guildId, req.appealUser.user.id);
  if (!attachment) return res.status(404).json({ error: "Anexo não encontrado." });
  sendAppealAttachment(res, attachment);
}));

app.post("/api/appeal/cases", mutating, appealLimiter, authenticateAppealUser(), receiveAppealAttachments, asyncRoute(async (req, res) => {
  const files = req.files || [];
  let filesSaved = false;
  try {
    const actionId = Number(req.body.actionId);
    const statement = typeof req.body.statement === "string" ? req.body.statement.trim() : "";
    if (!Number.isSafeInteger(actionId) || actionId < 1 || statement.length < 20 || statement.length > 2000) {
      return res.status(400).json({ error: "Selecione uma punição e escreva uma contestação entre 20 e 2.000 caracteres." });
    }
    const moderation = db.prepare(`
      SELECT id, target_id, target_tag, action FROM moderation_actions
      WHERE id = ? AND guild_id = ? AND target_id = ? AND action IN ('ban', 'kick', 'timeout', 'warn')
    `).get(actionId, req.appealUser.guildId, req.appealUser.user.id);
    if (!moderation) return res.status(404).json({ error: "Punição não encontrada para esta conta." });
    const existing = db.prepare("SELECT id FROM moderation_appeals WHERE guild_id = ? AND action_id = ?")
      .get(req.appealUser.guildId, actionId);
    if (existing) return res.status(409).json({ error: "Esta punição já possui uma apelação registrada." });

    await validateAppealAttachments(files);
    const createAppeal = db.transaction(() => {
      const result = db.prepare(`
        INSERT INTO moderation_appeals
          (guild_id, action_id, member_id, member_tag, member_avatar, statement)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(req.appealUser.guildId, actionId, req.appealUser.user.id,
          req.appealUser.user.tag, req.session.discordAvatar || null, statement);
      const id = Number(result.lastInsertRowid);
      const insertAttachment = db.prepare(`
        INSERT INTO moderation_appeal_attachments
          (appeal_id, guild_id, uploader_id, original_name, content_type, file_size, storage_name)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      for (const file of files) {
        insertAttachment.run(id, req.appealUser.guildId, req.appealUser.user.id,
          cleanAttachmentName(file.originalname), file.mimetype, file.size, file.filename);
      }
      recordActivity({
        guildId: req.appealUser.guildId,
        actorId: req.appealUser.user.id,
        actorTag: req.appealUser.user.tag,
        targetId: String(actionId),
        targetTag: `Caso #${actionId} · ${moderation.action}`,
        action: "appeal_submitted",
        reason: `Apelação #${id} enviada.`,
      });
      return id;
    });
    const id = createAppeal();
    filesSaved = true;
    void client.guilds.fetch(req.appealUser.guildId).then((guild) => notifyStaff(guild, db,
      `Nova apelação #${id} para o caso #${actionId} (${moderation.action}), enviada por ${req.appealUser.user.tag}.`))
      .catch((error) => console.error(`Falha ao notificar sobre a apelação #${id}:`, error));
    events.emit("update", { type: "appeal", id, status: "pending" });
    res.status(201).json({ id });
  } finally {
    if (!filesSaved) await removePendingAppealFiles(files);
  }
}));

app.get("/api/appeals", authenticateStaff("appeals.manage"), (req, res) => {
  let filters;
  try {
    filters = parseAppealFilters(req.query);
  } catch (error) {
    if (error instanceof AppealFilterError) return res.status(error.status).json({ error: error.message });
    throw error;
  }
  const result = listAppeals(db, req.staff.guild.id, filters, req.staff.user.id);
  const appealIds = result.appeals.map((appeal) => appeal.id);
  const attachmentsByAppeal = new Map();
  if (appealIds.length) {
    const attachments = db.prepare(`
      SELECT id, appeal_id, original_name, content_type, file_size
      FROM moderation_appeal_attachments
      WHERE guild_id = ? AND appeal_id IN (${appealIds.map(() => "?").join(",")})
      ORDER BY id
    `).all(req.staff.guild.id, ...appealIds);
    for (const attachment of attachments) {
      const current = attachmentsByAppeal.get(attachment.appeal_id) || [];
      current.push(attachment);
      attachmentsByAppeal.set(attachment.appeal_id, current);
    }
  }
  res.json({
    ...result,
    metrics: getAppealMetrics(db, req.staff.guild.id, req.staff.user.id),
    appeals: result.appeals.map((appeal) => {
      const cachedUser = client.users.cache.get(appeal.member_id);
      return {
        ...appeal,
        note_count: req.staff.access.can("appeals.notes") ? appeal.note_count : null,
        attachments: attachmentsByAppeal.get(appeal.id) || [],
        member_avatar: appeal.member_avatar
          || cachedUser?.displayAvatarURL({ size: 128, extension: "png" })
          || defaultDiscordAvatarUrl(appeal.member_id),
      };
    }),
  });
});

app.get("/api/appeals/staff", authenticateStaff("appeals.assign"), asyncRoute(async (req, res) => {
  let members = req.staff.guild.members.cache;
  if (members.size < req.staff.guild.memberCount) {
    members = await req.staff.guild.members.fetch();
  }
  const eligibleRoleIds = managedRoleIds(req.staff.guild.id).filter((roleId) => {
    const permissions = roleDefinition(roleId, db, req.staff.guild.id)?.permissions || [];
    return permissions.includes("*") || permissions.includes("appeals.manage");
  });
  const staff = new Map();
  for (const roleId of eligibleRoleIds) {
    for (const member of members.values()) {
      if (!member.roles.cache.has(roleId)) continue;
      staff.set(member.id, {
        id: member.id,
        tag: member.user.tag,
        displayName: member.displayName,
      });
    }
  }
  res.json({ staff: [...staff.values()].sort((a, b) => a.displayName.localeCompare(b.displayName)) });
}));

app.get("/api/appeals/:id/attachments/:attachmentId", authenticateStaff("appeals.manage"), (req, res) => {
  const attachment = db.prepare(`
    SELECT storage_name, content_type, original_name
    FROM moderation_appeal_attachments
    WHERE id = ? AND appeal_id = ? AND guild_id = ?
  `).get(req.params.attachmentId, req.params.id, req.staff.guild.id);
  if (!attachment) return res.status(404).json({ error: "Anexo não encontrado." });
  sendAppealAttachment(res, attachment);
});

app.get("/api/appeals/:id/notes", authenticateStaff("appeals.notes"), (req, res) => {
  const appeal = db.prepare("SELECT id FROM moderation_appeals WHERE id = ? AND guild_id = ?")
    .get(req.params.id, req.staff.guild.id);
  if (!appeal) return res.status(404).json({ error: "Apelação não encontrada." });
  const notes = db.prepare(`
    SELECT id, actor_id, actor_tag, note, created_at
    FROM moderation_appeal_notes
    WHERE appeal_id = ? AND guild_id = ?
    ORDER BY id
  `).all(appeal.id, req.staff.guild.id);
  res.json({ notes });
});

app.post("/api/appeals/:id/notes", mutating, authenticateStaff("appeals.notes"), (req, res) => {
  const appeal = db.prepare("SELECT id, member_id, member_tag FROM moderation_appeals WHERE id = ? AND guild_id = ?")
    .get(req.params.id, req.staff.guild.id);
  if (!appeal) return res.status(404).json({ error: "Apelação não encontrada." });
  const note = typeof req.body.note === "string" ? req.body.note.trim() : "";
  if (!note || note.length > 2000) {
    return res.status(400).json({ error: "Escreva uma nota interna com até 2.000 caracteres." });
  }
  const createNote = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO moderation_appeal_notes (appeal_id, guild_id, actor_id, actor_tag, note)
      VALUES (?, ?, ?, ?, ?)
    `).run(appeal.id, req.staff.guild.id, req.staff.user.id, req.staff.user.tag, note);
    recordActivity({
      guildId: req.staff.guild.id,
      actorId: req.staff.user.id,
      actorTag: req.staff.user.tag,
      targetId: appeal.member_id,
      targetTag: appeal.member_tag,
      action: "appeal_note",
      reason: `Nota interna adicionada à apelação #${appeal.id}.`,
    });
    return Number(result.lastInsertRowid);
  });
  const id = createNote();
  events.emit("update", { type: "appeal", id: appeal.id, action: "note" });
  res.status(201).json({ id });
});

app.patch("/api/appeals/:id/assignment", mutating, authenticateStaff("appeals.assign"), asyncRoute(async (req, res) => {
  const appeal = db.prepare("SELECT * FROM moderation_appeals WHERE id = ? AND guild_id = ?")
    .get(req.params.id, req.staff.guild.id);
  if (!appeal) return res.status(404).json({ error: "Apelação não encontrada." });
  if (appeal.status !== "pending") return res.status(409).json({ error: "Só é possível atribuir apelações pendentes." });
  if (typeof req.body.assigneeId !== "string") {
    return res.status(400).json({ error: "Informe um responsável válido ou deixe a apelação sem atribuição." });
  }
  const assigneeId = req.body.assigneeId.trim();
  let assignee = null;
  if (assigneeId) {
    let members = req.staff.guild.members.cache;
    if (members.size < req.staff.guild.memberCount) members = await req.staff.guild.members.fetch();
    assignee = members.get(assigneeId);
    if (!assignee) return res.status(400).json({ error: "O responsável escolhido não pertence à equipe elegível." });
    const eligibleRoleIds = managedRoleIds(req.staff.guild.id).filter((roleId) => {
      const permissions = roleDefinition(roleId, db, req.staff.guild.id)?.permissions || [];
      return permissions.includes("*") || permissions.includes("appeals.manage");
    });
    if (!eligibleRoleIds.some((roleId) => assignee.roles.cache.has(roleId))) {
      return res.status(400).json({ error: "O responsável escolhido não possui acesso à fila de apelações." });
    }
  }
  if (appeal.assignee_id === (assignee?.id || null)) return res.json({ ok: true });

  const assignAppeal = db.transaction(() => {
    const update = db.prepare(`
      UPDATE moderation_appeals
      SET assignee_id = ?, assignee_tag = ?, assigned_at = CASE WHEN ? IS NULL THEN NULL ELSE datetime('now') END
      WHERE id = ? AND guild_id = ? AND status = 'pending'
    `).run(assignee?.id || null, assignee?.user.tag || null, assignee?.id || null,
      appeal.id, req.staff.guild.id);
    if (update.changes !== 1) {
      throw Object.assign(new Error("A apelação deixou de estar pendente antes da atualização."), { status: 409 });
    }
    recordActivity({
      guildId: req.staff.guild.id,
      actorId: req.staff.user.id,
      actorTag: req.staff.user.tag,
      targetId: appeal.member_id,
      targetTag: appeal.member_tag,
      action: "appeal_assigned",
      reason: assignee
        ? `Apelação #${appeal.id} atribuída a ${assignee.user.tag}.`
        : `Atribuição removida da apelação #${appeal.id}.`,
    });
  });
  assignAppeal();
  events.emit("update", {
    type: "appeal",
    id: appeal.id,
    action: "assignment",
    assigneeId: assignee?.id || null,
  });
  res.json({ ok: true });
}));

app.patch("/api/appeals/:id", mutating, authenticateStaff("appeals.manage"), asyncRoute(async (req, res) => {
  const appeal = db.prepare("SELECT * FROM moderation_appeals WHERE id = ? AND guild_id = ?")
    .get(req.params.id, req.staff.guild.id);
  if (!appeal) return res.status(404).json({ error: "Apelação não encontrada." });
  if (appeal.status !== "pending") return res.status(409).json({ error: "Esta apelação já foi analisada." });
  const { status } = req.body;
  const decision = typeof req.body.decision === "string" ? req.body.decision.trim() : "";
  if (!["accepted", "rejected"].includes(status) || decision.length < 5 || decision.length > 1000) {
    return res.status(400).json({ error: "Informe uma decisão e uma justificativa entre 5 e 1.000 caracteres." });
  }
  const updateAppeal = db.transaction(() => {
    db.prepare(`
      UPDATE moderation_appeals
      SET status = ?, reviewer_id = ?, reviewer_tag = ?, decision = ?, reviewed_at = datetime('now')
      WHERE id = ? AND guild_id = ? AND status = 'pending'
    `).run(status, req.staff.user.id, req.staff.user.tag, decision, appeal.id, req.staff.guild.id);
    recordActivity({
      guildId: req.staff.guild.id,
      actorId: req.staff.user.id,
      actorTag: req.staff.user.tag,
      targetId: appeal.member_id,
      targetTag: appeal.member_tag,
      action: "appeal_decision",
      reason: `Apelação #${appeal.id} ${status === "accepted" ? "aceita" : "recusada"}: ${decision}`,
    });
  });
  updateAppeal();
  events.emit("update", { type: "appeal", id: appeal.id, status });
  try {
    const member = await req.staff.guild.members.fetch(appeal.member_id);
    await member.send({
      content: `Sua apelação #${appeal.id} foi ${status === "accepted" ? "aceita" : "recusada"}.\n\n${decision}`,
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    console.error(`Não foi possível notificar o membro sobre a apelação #${appeal.id}:`, error);
  }
  res.json({ ok: true });
}));

app.post("/api/appeals/:id/reverse", mutating, authenticateStaff("appeals.reverse"), asyncRoute(async (req, res) => {
  const appeal = db.prepare(`
    SELECT p.*, a.action, a.id AS moderation_id
    FROM moderation_appeals p
    JOIN moderation_actions a ON a.id = p.action_id AND a.guild_id = p.guild_id
    WHERE p.id = ? AND p.guild_id = ?
  `).get(req.params.id, req.staff.guild.id);
  if (!appeal) return res.status(404).json({ error: "Apelação não encontrada." });
  if (appeal.status !== "accepted") return res.status(409).json({ error: "Apenas apelações aceitas podem reverter uma punição." });
  if (appeal.reversal_action_id || appeal.reversal_status === "completed") {
    return res.status(409).json({ error: "A punição desta apelação já foi revertida." });
  }
  if (appeal.reversal_status === "processing") {
    return res.status(409).json({ error: "A reversão desta punição já está em andamento." });
  }
  const reverseActions = {
    ban: { action: "unban", permission: "moderation.ban" },
    timeout: { action: "untimeout", permission: "moderation.timeout" },
    warn: { action: "unwarn", permission: "moderation.warn" },
  };
  const reversal = reverseActions[appeal.action];
  if (!reversal) {
    return res.status(400).json({ error: "Expulsões não podem ser desfeitas automaticamente; o membro precisa retornar por convite." });
  }
  if (!req.staff.access.can(reversal.permission)) {
    return res.status(403).json({ error: "Seu cargo também precisa da permissão correspondente para reverter esta punição." });
  }
  const reason = typeof req.body.reason === "string" ? req.body.reason.trim() : "";
  if (reason.length < 5 || reason.length > 950) {
    return res.status(400).json({ error: "Informe uma justificativa entre 5 e 950 caracteres." });
  }
  const claim = db.prepare(`
    UPDATE moderation_appeals SET reversal_status = 'processing'
    WHERE id = ? AND guild_id = ? AND status = 'accepted'
      AND reversal_action_id IS NULL AND (reversal_status IS NULL OR reversal_status = '')
  `).run(appeal.id, req.staff.guild.id);
  if (claim.changes !== 1) return res.status(409).json({ error: "A reversão já foi iniciada por outro responsável." });

  let result;
  try {
    result = await applyModeration({
      guild: req.staff.guild,
      actor: req.staff.member,
      actorAccess: req.staff.access,
      action: reversal.action,
      targetId: appeal.member_id,
      relatedId: appeal.action === "warn" ? appeal.moderation_id : undefined,
      reason: `Reversão da apelação #${appeal.id}: ${reason}`,
    });
  } catch (error) {
    db.prepare(`
      UPDATE moderation_appeals SET reversal_status = NULL
      WHERE id = ? AND guild_id = ? AND reversal_status = 'processing'
    `).run(appeal.id, req.staff.guild.id);
    throw error;
  }

  const completeReversal = db.transaction(() => {
    db.prepare(`
      UPDATE moderation_appeals
      SET reversal_status = 'completed', reversal_action_id = ?
      WHERE id = ? AND guild_id = ? AND reversal_status = 'processing'
    `).run(result.id, appeal.id, req.staff.guild.id);
    recordActivity({
      guildId: req.staff.guild.id,
      actorId: req.staff.user.id,
      actorTag: req.staff.user.tag,
      targetId: appeal.member_id,
      targetTag: appeal.member_tag,
      action: "appeal_reversal",
      reason: `Punição da apelação #${appeal.id} revertida (${reversal.action}): ${reason}`,
    });
  });
  completeReversal();
  events.emit("update", { type: "appeal", id: appeal.id, action: "reversal" });
  try {
    const user = await client.users.fetch(appeal.member_id);
    await user.send({
      content: `A punição do caso #${appeal.action_id} foi revertida após a revisão da apelação #${appeal.id}.`,
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    console.error(`Não foi possível notificar o membro sobre a reversão da apelação #${appeal.id}:`, error);
  }
  res.json({ ok: true, action: reversal.action, moderationActionId: result.id });
}));

app.get("/api/events", authenticateStaff(), (req, res) => {
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "private, no-cache, no-store, no-transform",
    "X-Accel-Buffering": "no",
  });
  const send = (payload) => {
    if (res.destroyed || res.writableEnded || !res.writable) return;
    res.write(`event: update\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  const listener = (payload) => send(payload);
  events.on("update", listener);
  const userId = req.staff.user.id;
  const userStreams = staffStreams.get(userId) || new Set();
  userStreams.add(res);
  staffStreams.set(userId, userStreams);
  const cleanup = () => {
    clearInterval(heartbeat);
    events.off("update", listener);
    userStreams.delete(res);
    if (!userStreams.size) staffStreams.delete(userId);
  };
  const heartbeat = setInterval(() => {
    if (res.destroyed || res.writableEnded || !res.writable) {
      cleanup();
      return;
    }
    let active;
    try {
      active = db.prepare("SELECT 1 FROM sessions WHERE sid = ? AND expires_at > ?").get(req.sessionId, Date.now());
    } catch (error) {
      console.error("Falha ao validar a sessão do fluxo de eventos:", error);
      cleanup();
      res.destroy(error);
      return;
    }
    if (!active) {
      res.end();
      return;
    }
    res.write(": keepalive\n\n");
  }, 15000);
  res.once("close", cleanup);
  res.once("finish", cleanup);
  res.once("error", cleanup);
  res.flushHeaders();
  res.write("retry: 5000\n: connected\n\n");
});

app.get("/api/stats", authenticateStaff("dashboard.read"), (req, res) => {
  const guildId = req.staff.guild.id;
  const canManageTickets = req.staff.access.can("tickets.manage");
  const canReviewAppeals = req.staff.access.can("appeals.manage");
  const canReviewReports = req.staff.access.can("reports.manage");
  const count = (action) => db.prepare(
    "SELECT COUNT(*) AS count FROM moderation_actions WHERE guild_id = ? AND action = ?",
  ).get(guildId, action).count;
  const totals = db.prepare(
    "SELECT COUNT(*) AS total FROM moderation_actions WHERE guild_id = ?",
  ).get(guildId).total;
  const recent = db.prepare(`
    SELECT id, actor_tag, target_tag, target_id, action, reason, created_at
    FROM (
      SELECT id, actor_tag, target_tag, target_id, action, reason, created_at FROM moderation_actions WHERE guild_id = ?
      UNION ALL
      SELECT id, actor_tag, target_tag, target_id, action, reason, created_at FROM activity_events WHERE guild_id = ?
    ) ORDER BY created_at DESC LIMIT 7
  `).all(guildId, guildId);
  const daily = db.prepare(`
    SELECT date(created_at) AS date, COUNT(*) AS count
    FROM moderation_actions WHERE guild_id = ? AND created_at >= datetime('now', '-6 days')
    GROUP BY date(created_at) ORDER BY date(created_at)
  `).all(guildId);
  const growth = db.prepare(`
    SELECT date(created_at) AS date,
      SUM(CASE WHEN action = 'member_join' THEN 1 ELSE 0 END) AS joined,
      SUM(CASE WHEN action = 'member_leave' THEN 1 ELSE 0 END) AS departed
    FROM activity_events
    WHERE guild_id = ? AND action IN ('member_join', 'member_leave')
      AND created_at >= datetime('now', '-6 days')
    GROUP BY date(created_at) ORDER BY date(created_at)
  `).all(guildId);
  const openTickets = canManageTickets ? db.prepare(
    "SELECT COUNT(*) AS count FROM tickets WHERE guild_id = ? AND status = 'open'",
  ).get(guildId).count : null;
  const appealMetrics = canReviewAppeals ? getAppealMetrics(db, guildId, req.staff.user.id) : null;
  const pendingReports = canReviewReports ? db.prepare(`
    SELECT COUNT(*) AS count FROM member_reports
    WHERE guild_id = ? AND conversation_status != 'closed'
  `).get(guildId).count : null;
  const awaitingStaffReports = canReviewReports ? db.prepare(`
    SELECT COUNT(*) AS count FROM member_reports
    WHERE guild_id = ? AND conversation_status = 'waiting_staff'
  `).get(guildId).count : null;
  const overdueStaffReports = canReviewReports ? db.prepare(`
    SELECT COUNT(*) AS count FROM member_reports
    WHERE guild_id = ? AND conversation_status = 'waiting_staff'
      AND updated_at <= datetime('now', '-30 minutes')
  `).get(guildId).count : null;
  const visibleRecent = recent.filter((item) => {
    if (item.action.startsWith("appeal_")) return canReviewAppeals;
    if (item.action.startsWith("report_")) return canReviewReports;
    if (item.action.startsWith("ticket_")) return canManageTickets;
    return true;
  });
  const online = req.staff.guild.members.cache.filter((member) => member.presence?.status && member.presence.status !== "offline").size;
  res.json({
    members: req.staff.guild.memberCount,
    online,
    onlineAvailable: client.options.intents.has(GatewayIntentBits.GuildPresences)
      && req.staff.guild.members.cache.size >= req.staff.guild.memberCount,
    punishments: totals,
    bans: count("ban"),
    warnings: db.prepare(`
      SELECT COUNT(*) AS count FROM moderation_actions a
      WHERE a.guild_id = ? AND a.action = 'warn'
        AND NOT EXISTS (SELECT 1 FROM moderation_actions u WHERE u.related_id = a.id AND u.action = 'unwarn')
    `).get(guildId).count,
    timeouts: count("timeout"),
    openTickets,
    pendingAppeals: appealMetrics?.pending ?? null,
    overdueAppeals: appealMetrics?.overdue ?? null,
    unassignedAppeals: appealMetrics?.unassigned ?? null,
    assignedToMeAppeals: appealMetrics?.assignedToMe ?? null,
    reviewedAppealsLast30Days: appealMetrics?.reviewedLast30Days ?? null,
    averageAppealReviewMinutes: appealMetrics?.averageReviewMinutes ?? null,
    pendingReports,
    awaitingStaffReports,
    overdueStaffReports,
    averageFirstResponseMinutes: canManageTickets ? db.prepare(`
      SELECT ROUND(AVG((julianday(first_response_at) - julianday(created_at)) * 1440), 1) AS average
      FROM tickets WHERE guild_id = ? AND first_response_at IS NOT NULL
        AND created_at >= datetime('now', '-30 days')
    `).get(guildId).average : null,
    botConnected: client.isReady(),
    recent: visibleRecent,
    daily,
    growth,
  });
});

app.get("/api/members", authenticateStaff("members.read"), asyncRoute(async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const parsedOffset = Number.parseInt(typeof req.query.offset === "string" ? req.query.offset : "0", 10);
  const offset = Number.isSafeInteger(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0;
  const pageSize = 50;
  let members;
  let total;
  let nextOffset = null;
  if (query.length >= 2 && /^\d{17,20}$/.test(query)) {
    const member = await req.staff.guild.members.fetch(query).catch(() => null);
    members = member ? [member] : [];
    total = members.length;
  } else if (query.length >= 2) {
    members = [...(await req.staff.guild.members.fetch({ query, limit: 100 })).values()];
    total = members.length;
  } else {
    let cachedMembers = req.staff.guild.members.cache;
    if (cachedMembers.size < req.staff.guild.memberCount) {
      cachedMembers = await req.staff.guild.members.fetch();
    }
    const allMembers = [...cachedMembers.values()]
      .sort((a, b) => a.user.username.localeCompare(b.user.username, "pt-BR"));
    total = allMembers.length;
    members = allMembers.slice(offset, offset + pageSize);
    if (offset + members.length < total) nextOffset = offset + members.length;
  }
  res.json({
    total,
    nextOffset,
    members: members.map((member) => ({
      id: member.id,
      username: member.user.username,
      globalName: member.user.globalName,
      avatar: member.user.displayAvatarURL({ size: 64, extension: "png" }),
      roles: member.roles.cache.filter((role) => role.id !== req.staff.guild.id).map((role) => role.name),
      joinedAt: member.joinedAt,
    })),
  });
}));

app.get("/api/search", authenticateStaff(), asyncRoute(async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  if (query.length < 2) return res.json({ results: [] });
  const guildId = req.staff.guild.id;
  const escaped = query.replace(/[\\%_]/g, "\\$&");
  const pattern = `%${escaped}%`;
  const results = [];

  if (req.staff.access.can("members.read")) {
    let members;
    if (/^\d{17,20}$/.test(query)) {
      const member = await req.staff.guild.members.fetch(query).catch((error) => {
        if (error.code === 10007) return null;
        throw error;
      });
      members = member ? [member] : [];
    } else {
      members = [...(await req.staff.guild.members.fetch({ query, limit: 6 })).values()];
    }
    results.push(...members.slice(0, 6).map((member) => ({
      type: "member",
      id: member.id,
      title: member.user.globalName || member.user.username,
      subtitle: `${member.user.username} · ${member.id}`,
    })));
  }

  if (req.staff.access.can("history.read")) {
    results.push(...db.prepare(`
      SELECT id, target_id, target_tag, action, reason, created_at
      FROM moderation_actions WHERE guild_id = ?
        AND (target_id LIKE ? ESCAPE '\\' OR target_tag LIKE ? ESCAPE '\\'
          OR CAST(id AS TEXT) = ?)
      ORDER BY id DESC LIMIT 6
    `).all(guildId, pattern, pattern, query).map((item) => ({
      type: "moderation",
      id: item.id,
      targetId: item.target_id,
      title: `Caso #${item.id} · ${item.action}`,
      subtitle: `${item.target_tag} · ${item.reason}`,
    })));
  }

  if (req.staff.access.can("tickets.manage")) {
    results.push(...db.prepare(`
      SELECT id, subject, requester_id, requester_tag, status
      FROM tickets WHERE guild_id = ?
        AND (subject LIKE ? ESCAPE '\\' OR requester_tag LIKE ? ESCAPE '\\'
          OR requester_id LIKE ? ESCAPE '\\' OR CAST(id AS TEXT) = ?)
      ORDER BY updated_at DESC LIMIT 6
    `).all(guildId, pattern, pattern, pattern, query).map((item) => ({
      type: "ticket",
      id: item.id,
      status: item.status,
      title: `Ticket #${item.id} · ${item.subject}`,
      subtitle: `${item.requester_tag} · ${item.status === "open" ? "aberto" : "encerrado"}`,
    })));
  }

  if (req.staff.access.can("appeals.manage")) {
    results.push(...db.prepare(`
      SELECT id, member_id, member_tag, status FROM moderation_appeals
      WHERE guild_id = ? AND (member_id LIKE ? ESCAPE '\\' OR member_tag LIKE ? ESCAPE '\\'
        OR CAST(id AS TEXT) = ?)
      ORDER BY created_at DESC LIMIT 6
    `).all(guildId, pattern, pattern, query).map((item) => ({
      type: "appeal",
      id: item.id,
      memberId: item.member_id,
      status: item.status,
      title: `Apelação #${item.id}`,
      subtitle: `${item.member_tag} · ${item.status === "pending" ? "pendente" : item.status}`,
    })));
  }

  if (req.staff.access.can("reports.manage")) {
    results.push(...db.prepare(`
      SELECT id, reporter_id, reporter_tag, target_tag, conversation_status
      FROM member_reports WHERE guild_id = ?
        AND (reporter_id LIKE ? ESCAPE '\\' OR reporter_tag LIKE ? ESCAPE '\\'
          OR target_tag LIKE ? ESCAPE '\\' OR CAST(id AS TEXT) = ?)
      ORDER BY updated_at DESC LIMIT 6
    `).all(guildId, pattern, pattern, pattern, query).map((item) => ({
      type: "report",
      id: item.id,
      status: item.conversation_status === "closed" ? "closed" : "active",
      title: `Denúncia #${item.id}`,
      subtitle: `${item.reporter_tag} · sobre ${item.target_tag || "membro"} · ${item.conversation_status}`,
    })));
  }

  if (req.staff.access.can("settings.manage")) {
    results.push(...db.prepare(`
      SELECT id, title, starts_at, status FROM community_events
      WHERE guild_id = ? AND (title LIKE ? ESCAPE '\\' OR CAST(id AS TEXT) = ?)
      ORDER BY starts_at DESC LIMIT 6
    `).all(guildId, pattern, query).map((item) => ({
      type: "event",
      id: item.id,
      title: item.title,
      subtitle: `${item.status === "scheduled" ? "agendado" : "cancelado"} · ${item.starts_at}`,
    })));
  }

  res.setHeader("Cache-Control", "private, no-store");
  res.json({ results: results.slice(0, 30) });
}));

app.get("/api/support/queue", authenticateStaff(), (req, res) => {
  const guildId = req.staff.guild.id;
  const permissions = req.staff.access;
  const items = [];
  const totals = { tickets: 0, appeals: 0, reports: 0 };
  if (permissions.can("tickets.manage")) {
    const categories = new Map(getTicketCategories(db, guildId).map((category) => [category.id, category]));
    const tickets = db.prepare(`
      SELECT id, subject, requester_tag, assignee_id, assignee_tag, category, priority,
        COALESCE(last_member_message_at, created_at) AS waiting_since, updated_at
      FROM tickets WHERE guild_id = ? AND status = 'open' AND conversation_status = 'waiting_staff'
      ORDER BY updated_at ASC LIMIT 100
    `).all(guildId);
    for (const ticket of tickets) {
      const slaMinutes = categories.get(ticket.category)?.slaMinutes || 30;
      const waitingSince = new Date(`${ticket.waiting_since.replace(" ", "T")}Z`).getTime();
      const overdue = Number.isFinite(waitingSince) && Date.now() - waitingSince >= slaMinutes * 60_000;
      items.push({
        type: "ticket",
        id: ticket.id,
        title: `Ticket #${ticket.id} · ${ticket.subject}`,
        subtitle: ticket.requester_tag,
        status: "aguardando equipe",
        priority: ticket.priority,
        assigneeId: ticket.assignee_id,
        assignee: ticket.assignee_tag,
        updatedAt: ticket.updated_at,
        waitingSince: ticket.waiting_since,
        slaMinutes,
        overdue,
      });
    }
    totals.tickets = tickets.length;
  }
  if (permissions.can("appeals.manage")) {
    const appeals = db.prepare(`
      SELECT id, member_id, member_tag, assignee_id, assignee_tag, created_at
      FROM moderation_appeals WHERE guild_id = ? AND status = 'pending'
      ORDER BY created_at ASC LIMIT 100
    `).all(guildId);
    for (const appeal of appeals) {
      const waitingSince = new Date(`${appeal.created_at.replace(" ", "T")}Z`).getTime();
      items.push({
        type: "appeal",
        id: appeal.id,
        title: `Apelação #${appeal.id}`,
        subtitle: appeal.member_tag,
        status: "aguardando análise",
        assigneeId: appeal.assignee_id,
        assignee: appeal.assignee_tag,
        updatedAt: appeal.created_at,
        waitingSince: appeal.created_at,
        slaMinutes: 30,
        overdue: Number.isFinite(waitingSince) && Date.now() - waitingSince >= 30 * 60_000,
      });
    }
    totals.appeals = appeals.length;
  }
  if (permissions.can("reports.manage")) {
    const reports = db.prepare(`
      SELECT id, reporter_tag, target_tag, assignee_id, assignee_tag, updated_at
      FROM member_reports WHERE guild_id = ? AND conversation_status = 'waiting_staff'
      ORDER BY updated_at ASC LIMIT 100
    `).all(guildId);
    for (const report of reports) {
      const waitingSince = new Date(`${report.updated_at.replace(" ", "T")}Z`).getTime();
      items.push({
        type: "report",
        id: report.id,
        title: `Denúncia #${report.id}`,
        subtitle: `${report.reporter_tag} · sobre ${report.target_tag || "membro"}`,
        status: "aguardando equipe",
        assigneeId: report.assignee_id,
        assignee: report.assignee_tag,
        updatedAt: report.updated_at,
        waitingSince: report.updated_at,
        slaMinutes: 30,
        overdue: Number.isFinite(waitingSince) && Date.now() - waitingSince >= 30 * 60_000,
      });
    }
    totals.reports = reports.length;
  }
  items.sort((a, b) => Number(b.overdue) - Number(a.overdue)
    || new Date(a.waitingSince).getTime() - new Date(b.waitingSince).getTime());
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ items, totals, permissions: {
    tickets: permissions.can("tickets.manage"),
    appeals: permissions.can("appeals.manage"),
    appealAssignment: permissions.can("appeals.assign"),
    reports: permissions.can("reports.manage"),
  } });
});

app.get("/api/members/:id", authenticateStaff("members.read"), asyncRoute(async (req, res) => {
  const member = await req.staff.guild.members.fetch(req.params.id).catch(() => null);
  if (!member) return res.status(404).json({ error: "Membro não encontrado neste servidor." });
  const guildId = req.staff.guild.id;
  const actions = db.prepare(`
    SELECT id, actor_tag, action, reason, created_at, duration_ms, evidence_url
    FROM moderation_actions WHERE guild_id = ? AND target_id = ? ORDER BY id DESC LIMIT 30
  `).all(guildId, member.id);
  const warnings = db.prepare(`
    SELECT a.id, a.actor_tag, a.reason, a.created_at
    FROM moderation_actions a
    WHERE a.guild_id = ? AND a.target_id = ? AND a.action = 'warn'
      AND NOT EXISTS (SELECT 1 FROM moderation_actions u WHERE u.related_id = a.id AND u.action = 'unwarn')
    ORDER BY a.id DESC
  `).all(guildId, member.id);
  const notes = db.prepare(`
    SELECT id, actor_tag, note, created_at FROM member_notes
    WHERE guild_id = ? AND member_id = ? ORDER BY id DESC LIMIT 30
  `).all(guildId, member.id);
  const activity = db.prepare(`
    SELECT actor_tag, action, reason, created_at FROM activity_events
    WHERE guild_id = ? AND target_id = ? ORDER BY id DESC LIMIT 20
  `).all(guildId, member.id);
  res.json({
    member: {
      id: member.id,
      username: member.user.username,
      globalName: member.user.globalName,
      avatar: member.user.displayAvatarURL({ size: 128, extension: "png" }),
      roles: member.roles.cache.filter((role) => role.id !== guildId).map((role) => role.name),
      joinedAt: member.joinedAt,
      createdAt: member.user.createdAt,
      timedOutUntil: member.communicationDisabledUntil,
    },
    actions,
    activity,
    warnings,
    notes: req.staff.access.can("members.notes") ? notes : [],
  });
}));

app.post("/api/members/:id/notes", mutating, authenticateStaff("members.notes"), asyncRoute(async (req, res) => {
  const note = typeof req.body.note === "string" ? req.body.note.trim() : "";
  if (!note || note.length > 2000) return res.status(400).json({ error: "A observação deve ter entre 1 e 2.000 caracteres." });
  const member = await req.staff.guild.members.fetch(req.params.id).catch(() => null);
  if (!member) return res.status(404).json({ error: "Membro não encontrado neste servidor." });
  const createNote = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO member_notes (guild_id, member_id, actor_id, actor_tag, note)
      VALUES (?, ?, ?, ?, ?)
    `).run(req.staff.guild.id, req.params.id, req.staff.user.id, req.staff.user.tag, note);
    recordActivity({
      guildId: req.staff.guild.id,
      actorId: req.staff.user.id,
      actorTag: req.staff.user.tag,
      targetId: req.params.id,
      targetTag: member.user.tag,
      action: "member_note",
      reason: "Observação interna adicionada; conteúdo restrito ao painel de membro.",
    });
    return Number(result.lastInsertRowid);
  });
  const id = createNote();
  events.emit("update", { type: "member_note", memberId: req.params.id });
  res.status(201).json({ id });
}));

app.get("/api/warnings", authenticateStaff("history.read"), (req, res) => {
  const warnings = db.prepare(`
    SELECT a.id, a.actor_id, a.actor_tag, a.target_id, a.target_tag, a.reason, a.created_at
    FROM moderation_actions a
    WHERE a.guild_id = ? AND a.action = 'warn'
      AND NOT EXISTS (SELECT 1 FROM moderation_actions u WHERE u.related_id = a.id AND u.action = 'unwarn')
    ORDER BY a.id DESC LIMIT 100
  `).all(req.staff.guild.id);
  res.json({ warnings });
});

app.post("/api/moderation", mutating, moderationLimiter, authenticateStaff(), asyncRoute(async (req, res) => {
  const { action, targetId, reason, durationMs, relatedId, evidenceUrl } = req.body;
  const result = await applyModeration({
    guild: req.staff.guild,
    actor: req.staff.member,
    actorAccess: req.staff.access,
    action,
    targetId,
    reason,
    durationMs,
    evidenceUrl,
    relatedId,
  });
  events.emit("update", { type: "moderation", action, targetId });
  res.status(201).json(result);
}));

app.get("/api/logs", authenticateStaff("logs.read"), (req, res) => {
  const filters = ["guild_id = ?"];
  const parameters = [req.staff.guild.id];
  if (!req.staff.access.can("appeals.manage")) filters.push("substr(action, 1, 7) != 'appeal_'");
  const action = typeof req.query.action === "string" ? req.query.action : "";
  if (action && [
    "ban", "unban", "kick", "timeout", "untimeout", "warn", "unwarn",
    "member_join", "member_leave", "role_change", "role_permissions_change",
    "server_settings_change", "roster_category_updated", "roster_category_deleted",
    "roster_profile_updated", "roster_profile_deleted",
    "ticket_open", "ticket_claim", "ticket_close",
    "ticket_reopen", "ticket_note", "member_note",
    "appeal_submitted", "appeal_decision", "appeal_assigned", "appeal_note", "appeal_reversal",
    "timeout_expired", "timeout_removed_external",
    "report_message",
    "stream_schedule_created", "stream_schedule_cancelled", "stream_schedule_live",
    "raid_lockdown_start", "raid_lockdown_end",
    "report_submitted", "report_decision",
  ].includes(action)) {
    filters.push("action = ?");
    parameters.push(action);
  }
  for (const [key, column] of [["actor", "actor_id"], ["target", "target_id"]]) {
    const value = typeof req.query[key] === "string" ? req.query[key].trim().slice(0, 50) : "";
    if (value) {
      filters.push(`${column} = ?`);
      parameters.push(value);
    }
  }
  for (const [key, comparator] of [["from", ">="], ["to", "<="]]) {
    const value = typeof req.query[key] === "string" ? req.query[key] : "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      filters.push(`date(created_at) ${comparator} date(?)`);
      parameters.push(value);
    }
  }
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const logSource = req.query.scope === "moderation"
    ? `SELECT id, guild_id, actor_id, actor_tag, target_id, target_tag, action, reason, duration_ms, created_at
       FROM moderation_actions`
    : `SELECT id, guild_id, actor_id, actor_tag, target_id, target_tag, action, reason, duration_ms, created_at
       FROM moderation_actions
       UNION ALL
       SELECT id, guild_id, actor_id, actor_tag, target_id, target_tag, action, reason, NULL AS duration_ms, created_at
       FROM activity_events`;
  const logs = db.prepare(`
    SELECT id, actor_id, actor_tag, target_id, target_tag, action, reason, duration_ms, created_at
    FROM (${logSource}) WHERE ${filters.join(" AND ")} ORDER BY created_at DESC LIMIT ?
  `).all(...parameters, limit);
  res.json({ logs });
});

app.get("/api/staff", authenticateStaff("staff.read"), asyncRoute(async (req, res) => {
  const guild = req.staff.guild;
  let membersCache = guild.members.cache;
  if (membersCache.size < guild.memberCount) {
    membersCache = await guild.members.fetch();
  }
  const allStaffMembers = new Map();
  const result = managedRoleIds(req.staff.guild.id).map((roleId) => {
    const role = guild.roles.cache.get(roleId);
    if (!role) return null;
    const definition = roleDefinition(roleId, db, req.staff.guild.id);
    const members = membersCache
      .filter((member) => member.roles.cache.has(roleId))
      .map((member) => ({
        id: member.id,
        username: member.user.username,
        globalName: member.user.globalName,
        avatar: member.user.displayAvatarURL({ size: 128, extension: "png" }),
        status: member.presence?.status || "unknown",
        joinedAt: member.joinedAt,
      }));
    for (const member of members) {
      const current = allStaffMembers.get(member.id);
      if (!current || member.status === "online" || member.status === "idle" || member.status === "dnd") {
        allStaffMembers.set(member.id, member);
      }
    }
    return {
      id: roleId,
      name: role.name,
      color: role.hexColor,
      rank: definition?.rank || 0,
      permissions: definition?.permissions || [],
      memberCount: members.length,
      onlineCount: members.filter((member) => ["online", "idle", "dnd"].includes(member.status)).length,
      members,
    };
  }).filter(Boolean).sort((a, b) => b.rank - a.rank || b.memberCount - a.memberCount);
  const uniqueStaff = [...allStaffMembers.values()];
  res.json({
    roles: result,
    summary: {
      members: uniqueStaff.length,
      online: uniqueStaff.filter((member) => ["online", "idle", "dnd"].includes(member.status)).length,
      offline: uniqueStaff.filter((member) => member.status === "offline").length,
      unknownPresence: uniqueStaff.filter((member) => member.status === "unknown").length,
    },
  });
}));

app.get("/api/roles", authenticateStaff("roles.manage"), (req, res) => {
  const roles = managedRoleIds(req.staff.guild.id).map((roleId) => {
    const role = req.staff.guild.roles.cache.get(roleId);
    if (!role) return null;
    const definition = roleDefinition(roleId, db, req.staff.guild.id);
    const memberCount = req.staff.guild.members.cache.filter((member) => member.roles.cache.has(roleId)).size;
    return {
      id: roleId,
      name: role.name,
      rank: definition.rank,
      permissions: definition.permissions,
      memberCount,
    };
  }).filter(Boolean).sort((a, b) => b.rank - a.rank);
  res.json({ roles, knownPermissions: KNOWN_PERMISSIONS });
});

app.get("/api/server-summary", authenticateStaff("settings.manage"), (req, res) => {
  const guildId = req.staff.guild.id;
  const settings = Object.fromEntries(db.prepare(
    "SELECT key, value FROM guild_settings WHERE guild_id = ?",
  ).all(guildId).map((setting) => [setting.key, setting.value]));
  const staffRoleIds = new Set([
    ...Object.keys(configuredRoles()),
    ...db.prepare("SELECT role_id FROM role_permissions WHERE guild_id = ?").all(guildId).map((row) => row.role_id),
  ]);
  const moderationCount = db.prepare("SELECT COUNT(*) AS count FROM moderation_actions WHERE guild_id = ?").get(guildId).count;
  const activityCount = db.prepare("SELECT COUNT(*) AS count FROM activity_events WHERE guild_id = ?").get(guildId).count;
  res.json({
    name: req.staff.guild.name,
    members: req.staff.guild.memberCount,
    botConnected: client.isReady(),
    logChannelConfigured: Boolean(settings.log_channel_id),
    welcomeConfigured: Boolean(settings.welcome_channel_id && settings.welcome_message
      && settings.welcome_enabled !== "false"),
    farewellConfigured: Boolean(settings.farewell_channel_id && settings.farewell_message
      && settings.farewell_enabled === "true"),
    joinLeaveLogsEnabled: settings.join_leave_logs_enabled !== "false",
    autoRoleConfigured: Boolean(settings.auto_role_enabled === "true" && settings.auto_role_id),
    antiSpamEnabled: settings.anti_spam_enabled === "true",
    antiRepeatEnabled: settings.anti_repeat_enabled === "true",
    mentionFloodEnabled: settings.mention_flood_enabled === "true",
    raidEnabled: settings.raid_enabled === "true",
    raidLockdownEnabled: settings.raid_lockdown_enabled === "true",
    honeypotConfigured: Boolean(settings.honeypot_enabled !== "false"
      && settings.honeypot_channel_id && settings.honeypot_message),
    pendingAnnouncements: db.prepare(
      "SELECT COUNT(*) AS count FROM scheduled_announcements WHERE guild_id = ? AND status = 'pending'",
    ).get(guildId).count,
    staffRoles: [...staffRoleIds].filter((roleId) => req.staff.guild.roles.cache.has(roleId)).length,
    openTickets: db.prepare("SELECT COUNT(*) AS count FROM tickets WHERE guild_id = ? AND status = 'open'").get(guildId).count,
    pendingAppeals: db.prepare("SELECT COUNT(*) AS count FROM moderation_appeals WHERE guild_id = ? AND status = 'pending'").get(guildId).count,
    pendingReports: db.prepare("SELECT COUNT(*) AS count FROM member_reports WHERE guild_id = ? AND status = 'pending'").get(guildId).count,
    upcomingStreamSchedules: db.prepare("SELECT COUNT(*) AS count FROM stream_schedules WHERE guild_id = ? AND status = 'pending'").get(guildId).count,
    auditEntries: moderationCount + activityCount,
    channels: req.staff.guild.channels.cache.size,
  });
});

app.get("/api/operations", authenticateStaff("settings.manage"), (req, res) => {
    const guildId = req.staff.guild.id;
    const watchlist = db.prepare(`
      SELECT member_id, member_tag, reason, risk, created_by, created_at
      FROM member_watchlist WHERE guild_id = ? ORDER BY created_at DESC
    `).all(guildId);
    const scheduled = db.prepare(`
      SELECT id, target_id, target_tag, action, reason, duration_ms, execute_at,
        created_by, status, created_at, executed_at, error
      FROM scheduled_moderation WHERE guild_id = ? ORDER BY execute_at DESC LIMIT 100
    `).all(guildId);
    const notifications = db.prepare(`
      SELECT id, title, message, type, read_at, created_at
      FROM internal_notifications WHERE guild_id = ? AND recipient_id = ?
      ORDER BY created_at DESC LIMIT 100
    `).all(guildId, req.staff.user.id);
    const sessions = db.prepare(`
      SELECT id, user_tag, event, ip_address, user_agent, created_at
      FROM session_audit WHERE guild_id = ? ORDER BY created_at DESC LIMIT 100
    `).all(guildId);
    const analytics = db.prepare(`
      SELECT action, COUNT(*) AS count FROM moderation_actions
      WHERE guild_id = ? AND created_at >= datetime('now', '-30 days')
      GROUP BY action ORDER BY count DESC
    `).all(guildId);
    res.json({ watchlist, scheduled, notifications, sessions, analytics });
  });

  app.post("/api/operations/watchlist", mutating, authenticateStaff("settings.manage"), (req, res) => {
    const { memberId, memberTag, reason, risk = "medium" } = req.body;
    if (!/^\d{17,20}$/.test(memberId) || typeof memberTag !== "string"
      || typeof reason !== "string" || reason.trim().length < 3 || reason.length > 1000
      || !["low", "medium", "high"].includes(risk)) {
      return res.status(400).json({ error: "Informe membro, motivo e nível de risco válidos." });
    }
    db.prepare(`
      INSERT INTO member_watchlist (guild_id, member_id, member_tag, reason, risk, created_by)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(guild_id, member_id) DO UPDATE SET
        member_tag = excluded.member_tag, reason = excluded.reason, risk = excluded.risk,
        created_by = excluded.created_by, created_at = datetime('now')
    `).run(req.staff.guild.id, memberId, memberTag.trim(), reason.trim(), risk, req.staff.user.id);
    res.json({ ok: true });
  });

  app.delete("/api/operations/watchlist/:memberId", mutating, authenticateStaff("settings.manage"), (req, res) => {
    db.prepare("DELETE FROM member_watchlist WHERE guild_id = ? AND member_id = ?")
      .run(req.staff.guild.id, req.params.memberId);
    res.json({ ok: true });
  });

  app.post("/api/operations/scheduled", mutating, authenticateStaff("settings.manage"), (req, res) => {
    const { targetId, targetTag, action, reason, executeAt, durationMs } = req.body;
    const executeTime = new Date(executeAt);
    if (!/^\d{17,20}$/.test(targetId) || typeof targetTag !== "string"
      || !["ban", "kick", "timeout", "warn", "unban", "untimeout"].includes(action)
      || typeof reason !== "string" || reason.trim().length < 3 || reason.length > 1000
      || Number.isNaN(executeTime.getTime()) || executeTime.getTime() <= Date.now()) {
      return res.status(400).json({ error: "Informe uma ação programada válida e um horário futuro." });
    }
    if (action === "timeout" && (!Number.isInteger(durationMs) || durationMs < 60_000 || durationMs > 40320 * 60_000)) {
      return res.status(400).json({ error: "A duração do timeout é inválida." });
    }
    db.prepare(`
      INSERT INTO scheduled_moderation
        (guild_id, target_id, target_tag, action, reason, duration_ms, execute_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(req.staff.guild.id, targetId, targetTag.trim(), action, reason.trim(),
      action === "timeout" ? durationMs : null, executeTime.toISOString(), req.staff.user.id);
    res.status(201).json({ ok: true });
  });

  app.delete("/api/operations/scheduled/:id", mutating, authenticateStaff("settings.manage"), (req, res) => {
    const result = db.prepare(`
      UPDATE scheduled_moderation SET status = 'cancelled'
      WHERE id = ? AND guild_id = ? AND status = 'pending'
    `).run(req.params.id, req.staff.guild.id);
    if (!result.changes) return res.status(404).json({ error: "Agendamento não encontrado." });
    res.json({ ok: true });
  });

  app.post("/api/operations/notifications/read", mutating, authenticateStaff("settings.manage"), (req, res) => {
    db.prepare(`
      UPDATE internal_notifications SET read_at = datetime('now')
      WHERE guild_id = ? AND recipient_id = ? AND read_at IS NULL
    `).run(req.staff.guild.id, req.staff.user.id);
    res.json({ ok: true });
  });

  app.get("/api/operations/backup", authenticateStaff("settings.manage"), (req, res) => {
    const guildId = req.staff.guild.id;
    const exportedAt = new Date().toISOString();
    const backup = exportGuildBackup(db, guildId, exportedAt);
    const serialized = JSON.stringify(backup);
    if (Buffer.byteLength(serialized, "utf8") > MAX_BACKUP_FILE_SIZE) {
      return res.status(413).json({
        error: "O backup excede 20 MB. Exporte após aplicar a retenção de dados ou arquive o banco e os arquivos do Volume.",
      });
    }
    db.prepare(`
      INSERT INTO operational_checkpoints (guild_id, checkpoint, completed_at, completed_by, details)
      VALUES (?, 'backup_export', ?, ?, ?)
      ON CONFLICT(guild_id, checkpoint) DO UPDATE SET
        completed_at = excluded.completed_at, completed_by = excluded.completed_by, details = excluded.details
    `).run(guildId, exportedAt, req.staff.user.id, "Exportação JSON criada pelo painel.");
    res.setHeader("Content-Disposition", `attachment; filename="ninex-${guildId}-${Date.now()}.json"`);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "private, no-store");
    res.send(serialized);
  });

app.post("/api/operations/backup/verify", mutating, authenticateStaff("settings.manage"), receiveBackupFile, asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Selecione um arquivo JSON de backup." });
  let backup;
  try {
    backup = JSON.parse(req.file.buffer.toString("utf8"));
  } catch {
    return res.status(400).json({ error: "O arquivo não contém JSON válido." });
  }
  const guildId = req.staff.guild.id;
  const preview = previewGuildBackup(db, backup, guildId);
  const testResult = await verifyGuildBackup(db, backup, guildId);
  const verifiedAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO operational_checkpoints (guild_id, checkpoint, completed_at, completed_by, details)
    VALUES (?, 'backup_restore_test', ?, ?, ?)
    ON CONFLICT(guild_id, checkpoint) DO UPDATE SET
      completed_at = excluded.completed_at, completed_by = excluded.completed_by, details = excluded.details
  `).run(guildId, verifiedAt, req.staff.user.id,
    `Teste isolado: ${testResult.inserted} registros inseridos e ${testResult.skipped} ignorados.`);
  res.json({
    ...preview,
    verifiedAt,
    restoreTest: { inserted: testResult.inserted, skipped: testResult.skipped },
    strategy: "Mescla registros ausentes; registros atuais não são substituídos nem apagados.",
    exclusions: ["Sessões ativas", "Tokens de webhooks", "Arquivos de anexos e mídia"],
  });
}));

app.post("/api/operations/backup/restore", mutating, authenticateStaff("settings.manage"), receiveBackupFile, asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Selecione um arquivo JSON de backup." });
  let backup;
  try {
    backup = JSON.parse(req.file.buffer.toString("utf8"));
  } catch {
    return res.status(400).json({ error: "O arquivo não contém JSON válido." });
  }
  const guildId = req.staff.guild.id;
  await verifyGuildBackup(db, backup, guildId);
  let restored;
  try {
    restored = restoreGuildBackup(db, backup, guildId);
  } catch (error) {
    if (error.code?.startsWith("SQLITE_CONSTRAINT")) {
      error.status = 400;
      error.message = "O backup não pode ser mesclado porque contém referências incompatíveis.";
    }
    throw error;
  }
  const restoredAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO operational_checkpoints (guild_id, checkpoint, completed_at, completed_by, details)
    VALUES (?, 'backup_restore', ?, ?, ?)
    ON CONFLICT(guild_id, checkpoint) DO UPDATE SET
      completed_at = excluded.completed_at, completed_by = excluded.completed_by, details = excluded.details
  `).run(guildId, restoredAt, req.staff.user.id,
    `Restauração por mesclagem: ${restored.inserted} registros adicionados; ${restored.skipped} mantidos.`);
  recordActivity({
    guildId,
    actorId: req.staff.user.id,
    actorTag: req.staff.user.tag,
    targetId: guildId,
    targetTag: req.staff.guild.name,
    action: "backup_restored",
    reason: `${restored.inserted} registros restaurados por mesclagem; ${restored.skipped} registros existentes foram mantidos.`,
  });
  res.json({ ok: true, restoredAt, inserted: restored.inserted, skipped: restored.skipped });
}));

app.get("/api/innovation", authenticateStaff("settings.manage"), (req, res) => {
  const guildId = req.staff.guild.id;
  const risks = db.prepare("SELECT * FROM member_risk WHERE guild_id = ? ORDER BY score DESC LIMIT 50").all(guildId);
  const workflows = db.prepare("SELECT * FROM moderation_workflows WHERE guild_id = ? ORDER BY id DESC").all(guildId);
  const approvals = db.prepare("SELECT * FROM approval_requests WHERE guild_id = ? ORDER BY id DESC LIMIT 50").all(guildId);
  const incidents = db.prepare("SELECT * FROM incident_events WHERE guild_id = ? ORDER BY id DESC LIMIT 50").all(guildId);
  const reputation = db.prepare("SELECT * FROM reputation WHERE guild_id = ? ORDER BY score DESC LIMIT 50").all(guildId);
  const status = db.prepare("SELECT * FROM public_status WHERE guild_id = ?").get(guildId);
  res.json({ risks, workflows, approvals, incidents, reputation, status: status || { status: "operational", message: "" } });
});

app.post("/api/innovation/risk/:memberId", mutating, authenticateStaff("settings.manage"), (req, res) => {
  const memberId = req.params.memberId;
  const member = req.staff.guild.members.cache.get(memberId);
  const actions = db.prepare(`
    SELECT action, created_at FROM moderation_actions
    WHERE guild_id = ? AND target_id = ? AND created_at >= datetime('now', '-90 days')
  `).all(req.staff.guild.id, memberId);
  const score = Math.min(100, actions.reduce((total, row) =>
    total + ({ ban: 35, kick: 20, timeout: 12, warn: 8 }[row.action] || 0), 0));
  const level = score >= 70 ? "critical" : score >= 45 ? "high" : score >= 20 ? "medium" : "low";
  const reasons = actions.map((row) => row.action);
  db.prepare(`
    INSERT INTO member_risk (guild_id, member_id, member_tag, score, level, reasons)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(guild_id, member_id) DO UPDATE SET
      member_tag = excluded.member_tag, score = excluded.score, level = excluded.level,
      reasons = excluded.reasons, updated_at = datetime('now')
  `).run(req.staff.guild.id, memberId, member?.user.tag || memberId, score, level, JSON.stringify(reasons));
  db.prepare(`
    INSERT INTO behavior_timeline (guild_id, member_id, event, details, risk_delta)
    VALUES (?, ?, 'risk_calculated', ?, ?)
  `).run(req.staff.guild.id, memberId, `Risco recalculado: ${level}`, score);
  res.json({ memberId, score, level, reasons });
});

app.post("/api/innovation/workflow", mutating, authenticateStaff("settings.manage"), (req, res) => {
  const { name, triggerAction, triggerCount, triggerDays, targetAction, durationMs } = req.body;
  if (typeof name !== "string" || !name.trim() || !["warn", "timeout", "kick", "ban"].includes(triggerAction)
    || !["warn", "timeout", "kick", "ban"].includes(targetAction)
    || !Number.isInteger(triggerCount) || triggerCount < 1 || triggerCount > 20
    || !Number.isInteger(triggerDays) || triggerDays < 1 || triggerDays > 365) {
    return res.status(400).json({ error: "Workflow inválido." });
  }
  db.prepare(`
    INSERT INTO moderation_workflows
      (guild_id, name, trigger_action, trigger_count, trigger_days, target_action, duration_ms, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(req.staff.guild.id, name.trim(), triggerAction, triggerCount, triggerDays,
    targetAction, targetAction === "timeout" ? durationMs : null, req.staff.user.id);
  res.status(201).json({ ok: true });
});

app.post("/api/innovation/approval", mutating, authenticateStaff("settings.manage"), (req, res) => {
  const { targetId, targetTag, action, reason } = req.body;
  if (!/^\d{17,20}$/.test(targetId) || typeof targetTag !== "string"
    || !["ban", "kick", "timeout", "warn"].includes(action)
    || typeof reason !== "string" || reason.trim().length < 3) {
    return res.status(400).json({ error: "Solicitação de aprovação inválida." });
  }
  db.prepare(`
    INSERT INTO approval_requests
      (guild_id, requester_id, requester_tag, target_id, target_tag, action, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(req.staff.guild.id, req.staff.user.id, req.staff.user.tag,
    targetId, targetTag.trim(), action, reason.trim());
  res.status(201).json({ ok: true });
});

app.post("/api/innovation/approval/:id", mutating, authenticateStaff("settings.manage"), asyncRoute(async (req, res) => {
  const decision = req.body.decision;
  if (!["approved", "rejected"].includes(decision)) return res.status(400).json({ error: "Decisão inválida." });
  const request = db.prepare(`
    SELECT * FROM approval_requests WHERE id = ? AND guild_id = ? AND status = 'pending'
  `).get(req.params.id, req.staff.guild.id);
  if (!request) return res.status(404).json({ error: "Solicitação não encontrada." });
  if (decision === "approved") {
    await applyModeration({
      guild: req.staff.guild,
      actor: req.staff.member,
      actorAccess: req.staff.access,
      action: request.action,
      targetId: request.target_id,
      reason: request.reason,
    });
  }
  const result = db.prepare(`
    UPDATE approval_requests SET status = ?, approver_id = ?, approver_tag = ?, resolved_at = datetime('now')
    WHERE id = ? AND guild_id = ? AND status = 'pending'
  `).run(decision, req.staff.user.id, req.staff.user.tag, req.params.id, req.staff.guild.id);
  if (!result.changes) return res.status(404).json({ error: "Solicitação não encontrada." });
  res.json({ ok: true });
}));

app.post("/api/innovation/incident", mutating, authenticateStaff("settings.manage"), (req, res) => {
  const { severity = "medium", title, details } = req.body;
  if (!["low", "medium", "high", "critical"].includes(severity)
    || typeof title !== "string" || title.trim().length < 3
    || typeof details !== "string" || details.trim().length < 3) {
    return res.status(400).json({ error: "Incidente inválido." });
  }
  db.prepare(`
    INSERT INTO incident_events (guild_id, severity, title, details, created_by)
    VALUES (?, ?, ?, ?, ?)
  `).run(req.staff.guild.id, severity, title.trim(), details.trim(), req.staff.user.id);
  res.status(201).json({ ok: true });
});

app.post("/api/innovation/assistant", mutating, authenticateStaff("settings.manage"), (req, res) => {
  const { kind = "summary", input } = req.body;
  if (typeof input !== "string" || input.trim().length < 3 || input.length > 4000) {
    return res.status(400).json({ error: "Entrada do assistente inválida." });
  }
  const output = kind === "reason"
    ? `Motivo sugerido: ${input.trim().slice(0, 500)}. Ação registrada após revisão da equipe.`
    : `Resumo: ${input.trim().slice(0, 800)}\nPróximo passo: revisar contexto, evidências e risco antes de agir.`;
  db.prepare(`
    INSERT INTO assistant_history (guild_id, actor_id, kind, input, output)
    VALUES (?, ?, ?, ?, ?)
  `).run(req.staff.guild.id, req.staff.user.id, kind, input.trim(), output);
  res.json({ output });
});

app.patch("/api/innovation/status", mutating, authenticateStaff("settings.manage"), (req, res) => {
  const { status, message = "" } = req.body;
  if (!["operational", "degraded", "maintenance", "incident"].includes(status)) {
    return res.status(400).json({ error: "Status público inválido." });
  }
  db.prepare(`
    INSERT INTO public_status (guild_id, status, message)
    VALUES (?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET status = excluded.status, message = excluded.message,
      updated_at = datetime('now')
  `).run(req.staff.guild.id, status, String(message).slice(0, 1000));
  res.json({ ok: true });
});

app.get("/api/public-status", (req, res) => {
  const status = db.prepare("SELECT * FROM public_status WHERE guild_id = ?").get(GUILD_ID);
  res.json(status || { status: "operational", message: "" });
});

app.get("/api/admin/channels", authenticateStaff("settings.manage"), asyncRoute(async (req, res) => {
  const channels = await req.staff.guild.channels.fetch();
  const textTypes = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement]);
  const textChannels = [...channels.values()]
    .filter((channel) => channel && textTypes.has(channel.type)
      && channel.permissionsFor(client.user)?.has(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages))
    .map((channel) => ({ id: channel.id, name: channel.name, position: channel.position }))
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "pt-BR"));
  const categories = [...channels.values()]
    .filter((channel) => channel && channel.type === ChannelType.GuildCategory)
    .map((channel) => ({ id: channel.id, name: channel.name, position: channel.position }))
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, "pt-BR"));
  res.json({
    textChannels,
    categories,
    canManageChannels: req.staff.guild.members.me.permissions.has(PermissionFlagsBits.ManageChannels),
  });
}));

app.get("/api/admin/automation-options", authenticateStaff("settings.manage"), asyncRoute(async (req, res) => {
  const [roles] = await Promise.all([req.staff.guild.roles.fetch()]);
  const assignableRoles = [...roles.values()]
    .filter(isSafeAutoRole)
    .map((role) => ({ id: role.id, name: role.name, position: role.position }))
    .sort((a, b) => b.position - a.position || a.name.localeCompare(b.name, "pt-BR"));
  res.json({
    assignableRoles,
    automodRoles: [...roles.values()]
      .filter((role) => role.id !== req.staff.guild.id && !role.managed)
      .map((role) => ({ id: role.id, name: role.name, position: role.position }))
      .sort((a, b) => b.position - a.position || a.name.localeCompare(b.name, "pt-BR")),
    canManageRoles: Boolean(req.staff.guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles)),
    canManageGuild: Boolean(req.staff.guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuild)),
  });
}));

app.get("/api/admin/audit.csv", authenticateStaff("settings.manage"), (req, res) => {
  const { from, to } = getAuditDateRange(
    typeof req.query.from === "string" ? req.query.from : "",
    typeof req.query.to === "string" ? req.query.to : "",
  );
  const guildId = req.staff.guild.id;
  const rows = db.prepare(`
    SELECT * FROM (
      SELECT 'moderation' AS source, id, actor_tag, target_tag, target_id, action, reason, created_at
      FROM moderation_actions WHERE guild_id = ? AND date(created_at) BETWEEN ? AND ?
      UNION ALL
      SELECT 'activity' AS source, id, actor_tag, target_tag, target_id, action, reason, created_at
      FROM activity_events WHERE guild_id = ? AND date(created_at) BETWEEN ? AND ?
    ) ORDER BY created_at DESC LIMIT 5001
  `).all(guildId, from, to, guildId, from, to);
  if (rows.length > 5000) {
    return res.status(413).json({ error: "A exportação excede 5.000 registros. Reduza o intervalo de datas." });
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="ninex-auditoria-${from}-a-${to}.csv"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(`\uFEFF${auditCsv(rows)}`);
});

function saveRolePermissions(guild, actorId, actorTag, role, rank, permissions) {
  persistRolePermissions(db, recordActivity, {
    guildId: guild.id,
    roleId: role.id,
    roleName: role.name,
    rank,
    permissions,
    actorId,
    actorTag,
  });
  notifyRoleAccessChanged(role.id);
  events.emit("update", { type: "roles", roleId: role.id });
}

app.post("/api/roles", mutating, authenticateStaff("roles.manage"), asyncRoute(async (req, res) => {
  const roleId = typeof req.body.roleId === "string" ? req.body.roleId.trim() : "";
  if (!/^\d{17,20}$/.test(roleId) || roleId === req.staff.guild.id) {
    return res.status(400).json({ error: "Informe um ID válido de cargo deste servidor." });
  }
  if (roleId === process.env.SITE_OWNER_ROLE_ID?.trim()) {
    return res.status(403).json({ error: "O cargo proprietário não pode ser reconfigurado." });
  }

  let role;
  try {
    role = await req.staff.guild.roles.fetch(roleId);
  } catch (error) {
    if (error.code === 10011) return res.status(404).json({ error: "Cargo não encontrado neste servidor." });
    throw error;
  }
  if (!role) return res.status(404).json({ error: "Cargo não encontrado neste servidor." });
  if (role.managed) return res.status(403).json({ error: "Cargos gerenciados por integrações não podem receber acesso ao painel." });
  if (roleDefinition(roleId, db, req.staff.guild.id)) {
    return res.status(409).json({ error: "Este cargo já está configurado. Edite-o na lista de cargos." });
  }

  const { permissions, rank } = req.body;
  const validation = validateRolePermissions(permissions, rank, req.staff.access);
  if (validation) return res.status(validation.status).json({ error: validation.error });
  saveRolePermissions(req.staff.guild, req.staff.user.id, req.staff.user.tag, role, rank, permissions);
  res.status(201).json({ ok: true });
}));

app.patch("/api/roles/:id", mutating, authenticateStaff("roles.manage"), (req, res) => {
  const roleId = req.params.id;
  const role = req.staff.guild.roles.cache.get(roleId);
  if (!role) return res.status(404).json({ error: "Cargo não encontrado." });
  const current = roleDefinition(roleId, db, req.staff.guild.id);
  if (!current) return res.status(404).json({ error: "Cargo ainda não configurado. Adicione-o pelo ID antes de editar." });
  if (current.rank >= req.staff.access.rank || role.managed || role.id === req.staff.guild.id) {
    return res.status(403).json({ error: "Você não pode alterar este cargo por causa da hierarquia." });
  }
  const { permissions, rank } = req.body;
  const validation = validateRolePermissions(permissions, rank, req.staff.access);
  if (validation) return res.status(validation.status).json({ error: validation.error });
  saveRolePermissions(req.staff.guild, req.staff.user.id, req.staff.user.tag, role, rank, permissions);
  res.json({ ok: true });
});

app.get("/api/ticket/session", authenticateGuildMember(), (req, res) => {
  if (!req.session.csrf) {
    req.session.csrf = crypto.randomBytes(32).toString("base64url");
    markSessionDirty(req);
  }
  res.json({
    user: {
      id: req.streamUser.user.id,
      username: req.streamUser.user.username,
      avatar: req.streamUser.user.displayAvatarURL({ size: 128, extension: "png" }),
    },
    csrf: req.session.csrf,
  });
});

app.get("/api/ticket/categories", authenticateGuildMember(), (req, res) => {
  res.json({ categories: getTicketCategories(db, req.streamUser.guild.id)
    .map(({ id, name }) => ({ id, name })) });
});

app.post("/api/tickets", mutating, ticketLimiter, authenticateGuildMember(), receiveTicketAttachments, asyncRoute(async (req, res) => {
  const files = req.files || [];
  let attachmentsSaved = false;
  try {
    await validateTicketAttachments(files);
    const subject = typeof req.body.subject === "string" ? req.body.subject.trim() : "";
    const description = typeof req.body.description === "string" ? req.body.description.trim() : "";
    const categoryId = typeof req.body.category === "string" ? req.body.category : "";
    if (subject.length < 3 || subject.length > 180 || description.length < 20 || description.length > 2000) {
      return res.status(400).json({ error: "Informe um assunto (3–180 caracteres) e detalhes (20–2.000 caracteres)." });
    }
    if (!getTicketCategories(db, req.streamUser.guild.id).some((category) => category.id === categoryId)) {
      return res.status(400).json({ error: "Selecione uma categoria de atendimento válida." });
    }
    const ticket = await openTicket({
      guild: req.streamUser.guild,
      requester: req.streamUser.user,
      subject,
      description,
      categoryId,
      attachments: files.map((file) => ({ ...file, discordName: cleanAttachmentName(file.originalname) })),
      db,
    });
    if (ticket.existing) return res.status(409).json({
      error: "Você já possui um atendimento aberto.",
      id: ticket.id,
    });
    if (files.length) {
      if (!saveTicketMessageAttachments(ticket.id, ticket.submissionMessageId, req.streamUser.user.id, files, res)) return;
    }
    attachmentsSaved = true;
    events.emit("update", { type: "ticket", id: ticket.id, operation: "open" });
    res.status(201).json({ id: ticket.id });
  } finally {
    if (!attachmentsSaved) await removePendingTicketFiles(files);
  }
}));

app.get("/api/my/tickets", authenticateGuildMember(), (req, res) => {
  const tickets = db.prepare(`
    SELECT id, subject, category, priority, status, conversation_status, created_at, updated_at,
      closed_at, rating, rating_deadline, archived_at
    FROM tickets WHERE guild_id = ? AND requester_id = ?
    ORDER BY updated_at DESC LIMIT 50
  `).all(req.streamUser.guild.id, req.streamUser.user.id);
  res.json({ tickets });
});

app.get("/api/my/tickets/:id", authenticateGuildMember(), asyncRoute(async (req, res) => {
  const ticket = db.prepare(`
    SELECT id, channel_id, subject, category, priority, status, conversation_status, created_at,
      updated_at, closed_at, rating, rating_deadline,
      resolution_reason, archived_at
    FROM tickets WHERE id = ? AND guild_id = ? AND requester_id = ?
  `).get(req.params.id, req.streamUser.guild.id, req.streamUser.user.id);
  if (!ticket) return res.status(404).json({ error: "Atendimento não encontrado." });
  const messages = await importLegacyTicketHistory(req.streamUser.guild, ticket, db);
  const transcriptExpired = ticket.status === "closed" && Boolean(ticket.archived_at)
    && !db.prepare(`SELECT 1 FROM ticket_transcripts
      WHERE ticket_id = ? AND guild_id = ? AND expires_at > datetime('now')`)
      .get(ticket.id, req.streamUser.guild.id)
    && !messages.length;
  res.json({
    ticket,
    messages: ticketMessageAttachmentLinks(ticket.id, messages, `/api/my/tickets/${ticket.id}/attachments`),
    transcriptExpired,
  });
}));

app.get("/api/my/tickets/:id/attachments/:attachmentId", authenticateGuildMember(), (req, res) => {
  const attachment = db.prepare(`
    SELECT a.* FROM ticket_attachments a JOIN tickets t ON t.id = a.ticket_id
    WHERE a.id = ? AND t.id = ? AND t.guild_id = ? AND t.requester_id = ?
  `).get(req.params.attachmentId, req.params.id, req.streamUser.guild.id, req.streamUser.user.id);
  if (!attachment) return res.status(404).json({ error: "Anexo não encontrado." });
  return sendTicketAttachment(res, attachment);
});

app.post("/api/my/tickets/:id/messages", mutating, ticketLimiter, authenticateGuildMember(), receiveTicketAttachments, asyncRoute(async (req, res) => {
  const files = req.files || [];
  let attachmentsSaved = false;
  try {
    await validateTicketAttachments(files);
    const ticket = db.prepare(`
      SELECT * FROM tickets WHERE id = ? AND guild_id = ? AND requester_id = ?
    `).get(req.params.id, req.streamUser.guild.id, req.streamUser.user.id);
    const message = typeof req.body.message === "string" ? req.body.message.trim() : "";
    if (!ticket) return res.status(404).json({ error: "Atendimento não encontrado." });
    if (ticket.status !== "open" || ticket.conversation_status === "resolved") {
      return res.status(409).json({ error: "Este atendimento está encerrando ou já foi fechado." });
    }
    if ((!message && !files.length) || message.length > 2000) {
      return res.status(400).json({ error: "Escreva uma mensagem de até 2.000 caracteres ou adicione um anexo." });
    }
    await importLegacyTicketHistory(req.streamUser.guild, ticket, db);
    const messageId = addTicketMessage(db, {
      ticketId: ticket.id,
      authorId: req.streamUser.user.id,
      authorTag: req.streamUser.user.tag,
      authorType: "member",
      content: message || "",
    });
    if (files.length && !saveTicketMessageAttachments(ticket.id, messageId, req.streamUser.user.id, files, res)) return;
    attachmentsSaved = true;
    db.prepare(`
      UPDATE tickets SET last_member_message_at = datetime('now'), conversation_status = 'waiting_staff',
        alert_sent_at = NULL, updated_at = datetime('now') WHERE id = ?
    `).run(ticket.id);
    events.emit("update", { type: "ticket", id: ticket.id, operation: "message" });
    res.status(201).json({ ok: true });
  } finally {
    if (!attachmentsSaved) await removePendingTicketFiles(files);
  }
}));

app.post("/api/my/tickets/:id/rating", mutating, ticketLimiter, authenticateGuildMember(), (req, res) => {
  const rating = Number(req.body.rating);
  const comment = typeof req.body.comment === "string" ? req.body.comment.trim() : "";
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || comment.length > 1000) {
    return res.status(400).json({ error: "Escolha uma avaliação de 1 a 5 e escreva um comentário de até 1.000 caracteres." });
  }
  const result = db.prepare(`
    UPDATE tickets SET rating = ?, rating_comment = ?, updated_at = datetime('now')
    WHERE id = ? AND guild_id = ? AND requester_id = ? AND status = 'closed' AND rating IS NULL
  `).run(rating, comment || null, req.params.id, req.streamUser.guild.id, req.streamUser.user.id);
  if (!result.changes) {
    const ticket = db.prepare(`
      SELECT status, rating FROM tickets
      WHERE id = ? AND guild_id = ? AND requester_id = ?
    `).get(req.params.id, req.streamUser.guild.id, req.streamUser.user.id);
    if (!ticket) return res.status(404).json({ error: "Atendimento não encontrado." });
    if (ticket.status !== "closed") return res.status(409).json({ error: "A avaliação fica disponível após o encerramento do atendimento." });
    if (ticket.rating !== null) return res.status(409).json({ error: "Este atendimento já foi avaliado." });
    return res.status(409).json({ error: "Não foi possível registrar esta avaliação." });
  }
  recordActivity({
    guildId: req.streamUser.guild.id,
    actorId: req.streamUser.user.id,
    actorTag: req.streamUser.user.tag,
    targetId: req.streamUser.user.id,
    targetTag: `Atendimento #${req.params.id}`,
    action: "ticket_rating",
    reason: `Avaliação do atendimento: ${rating}/5.${comment ? ` Comentário: ${comment}` : ""}`,
  });
  events.emit("update", { type: "ticket", id: Number(req.params.id), operation: "rating" });
  res.json({ ok: true, rating });
});

app.get("/api/tickets/settings", authenticateStaff("tickets.manage"), (req, res) => {
  const settings = Object.fromEntries(db.prepare(`
    SELECT key, value FROM guild_settings WHERE guild_id = ?
      AND key IN ('ticket_categories', 'ticket_retention_days')
  `).all(req.staff.guild.id).map((row) => [row.key, row.value]));
  const macros = db.prepare(`
    SELECT id, name, body, created_by, updated_at FROM ticket_macros
    WHERE guild_id = ? ORDER BY name COLLATE NOCASE
  `).all(req.staff.guild.id);
  res.json({
    categories: getTicketCategories(db, req.staff.guild.id),
    macros,
    retentionDays: Number(settings.ticket_retention_days) || 365,
  });
});

app.patch("/api/tickets/settings", mutating, authenticateStaff("tickets.manage"), asyncRoute(async (req, res) => {
  const { categories, retentionDays } = req.body;
  if (!Array.isArray(categories) || categories.length < 1 || categories.length > 20
    || !Number.isInteger(retentionDays) || retentionDays < 7 || retentionDays > 3650) {
    return res.status(400).json({ error: "Configure 1–20 categorias e retenção entre 7 e 3.650 dias." });
  }
  const ids = new Set();
  for (const category of categories) {
    if (!category || typeof category.id !== "string" || !/^[a-z0-9-]{2,32}$/.test(category.id)
      || ids.has(category.id) || typeof category.name !== "string" || !category.name.trim()
      || category.name.trim().length > 48 || !Number.isInteger(category.slaMinutes)
      || category.slaMinutes < 5 || category.slaMinutes > 1440 || !Array.isArray(category.roleIds)
      || category.roleIds.length > 10 || category.roleIds.some((id) => typeof id !== "string" || !/^\d{17,20}$/.test(id))) {
      return res.status(400).json({ error: "Uma categoria contém ID, nome, SLA ou cargos inválidos." });
    }
    ids.add(category.id);
  }
  const roles = await req.staff.guild.roles.fetch();
  for (const category of categories) {
    for (const roleId of category.roleIds) {
      const role = roles.get(roleId);
      const definition = roleDefinition(roleId, db, req.staff.guild.id);
      if (!role || !(definition?.permissions.includes("*") || definition?.permissions.includes("tickets.manage"))) {
        return res.status(400).json({ error: `O cargo ${roleId} não existe ou não possui permissão tickets.manage.` });
      }
    }
  }
  const activeCategoryIds = new Set(db.prepare(`
    SELECT DISTINCT category FROM tickets WHERE guild_id = ? AND status = 'open'
  `).all(req.staff.guild.id).map((ticket) => ticket.category));
  const configuredCategoryIds = new Set(categories.map((category) => category.id));
  if ([...activeCategoryIds].some((categoryId) => !configuredCategoryIds.has(categoryId))) {
    return res.status(409).json({ error: "Uma categoria ainda possui atendimentos abertos. Conclua esses casos ou mantenha a categoria antes de removê-la." });
  }
  const updateSetting = db.prepare(`
    INSERT INTO guild_settings (guild_id, key, value, updated_by) VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id, key) DO UPDATE SET value = excluded.value,
      updated_by = excluded.updated_by, updated_at = datetime('now')
  `);
  db.transaction(() => {
    updateSetting.run(req.staff.guild.id, "ticket_categories", JSON.stringify(categories.map((category) => ({
      id: category.id,
      name: category.name.trim(),
      slaMinutes: category.slaMinutes,
      roleIds: [...new Set(category.roleIds)],
    }))), req.staff.user.id);
    updateSetting.run(req.staff.guild.id, "ticket_retention_days", String(retentionDays), req.staff.user.id);
    recordActivity({
      guildId: req.staff.guild.id,
      actorId: req.staff.user.id,
      actorTag: req.staff.user.tag,
      targetId: req.staff.guild.id,
      targetTag: req.staff.guild.name,
      action: "ticket_settings_change",
      reason: `Categorias: ${categories.length} · Retenção de transcrições: ${retentionDays} dias.`,
    });
  })();
  res.json({ ok: true });
}));

app.post("/api/tickets/macros", mutating, authenticateStaff("tickets.manage"), (req, res) => {
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  const body = typeof req.body.body === "string" ? req.body.body.trim() : "";
  if (!name || name.length > 48 || !body || body.length > 1500) {
    return res.status(400).json({ error: "A resposta pronta precisa de um nome (até 48 caracteres) e texto (até 1.500)." });
  }
  try {
    const result = db.prepare(`
      INSERT INTO ticket_macros (guild_id, name, body, created_by) VALUES (?, ?, ?, ?)
    `).run(req.staff.guild.id, name, body, req.staff.user.id);
    recordActivity({
      guildId: req.staff.guild.id,
      actorId: req.staff.user.id,
      actorTag: req.staff.user.tag,
      targetId: String(result.lastInsertRowid),
      targetTag: `Resposta pronta · ${name}`,
      action: "ticket_macro_create",
      reason: "Resposta pronta criada para a equipe de suporte.",
    });
    res.status(201).json({ id: result.lastInsertRowid });
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") return res.status(409).json({ error: "Já existe uma resposta pronta com esse nome." });
    throw error;
  }
});

app.delete("/api/tickets/macros/:id", mutating, authenticateStaff("tickets.manage"), (req, res) => {
  const macro = db.prepare("SELECT * FROM ticket_macros WHERE id = ? AND guild_id = ?")
    .get(req.params.id, req.staff.guild.id);
  if (!macro) return res.status(404).json({ error: "Resposta pronta não encontrada." });
  db.prepare("DELETE FROM ticket_macros WHERE id = ? AND guild_id = ?").run(macro.id, req.staff.guild.id);
  recordActivity({
    guildId: req.staff.guild.id,
    actorId: req.staff.user.id,
    actorTag: req.staff.user.tag,
    targetId: String(macro.id),
    targetTag: `Resposta pronta · ${macro.name}`,
    action: "ticket_macro_delete",
    reason: "Resposta pronta removida.",
  });
  res.json({ ok: true });
});

app.get("/api/tickets", authenticateStaff("tickets.manage"), (req, res) => {
  const status = req.query.status === "closed" ? "closed" : "open";
  const category = typeof req.query.category === "string" ? req.query.category : "";
  const priority = ["normal", "high", "urgent"].includes(req.query.priority) ? req.query.priority : "";
  const conversationStatus = ["waiting_staff", "waiting_member", "resolved"].includes(req.query.conversationStatus)
    ? req.query.conversationStatus : "";
  const tickets = db.prepare(`
    SELECT id, channel_id, subject, requester_id, requester_tag, assignee_id, assignee_tag,
      status, category, priority, conversation_status, internal_note, resolution_reason, rating,
      first_response_at, last_member_message_at, last_staff_message_at, archived_at,
      created_at, updated_at, closed_at, rating_deadline
    FROM tickets WHERE guild_id = ? AND status = ?
      AND (? = '' OR category = ?) AND (? = '' OR priority = ?)
      AND (? = '' OR conversation_status = ?)
    ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,
      updated_at DESC LIMIT 200
  `).all(req.staff.guild.id, status, category, category, priority, priority, conversationStatus, conversationStatus);
  const metrics = db.prepare(`
    SELECT
      SUM(CASE WHEN status = 'open' AND conversation_status = 'waiting_staff' THEN 1 ELSE 0 END) AS awaiting_staff,
      ROUND(AVG((julianday(first_response_at) - julianday(created_at)) * 1440), 1) AS average_first_response_minutes,
      ROUND(AVG(rating), 1) AS average_rating,
      SUM(CASE WHEN rating IS NOT NULL THEN 1 ELSE 0 END) AS rating_count
    FROM tickets WHERE guild_id = ?
  `).get(req.staff.guild.id);
  res.json({ tickets, metrics, categories: getTicketCategories(db, req.staff.guild.id) });
});

app.get("/api/staff-activity", authenticateStaff("logs.read"), (req, res) => {
  const guildId = req.staff.guild.id;
  const activity = db.prepare(`
    SELECT actor_id, actor_tag, COUNT(*) AS actions FROM (
      SELECT actor_id, actor_tag, created_at FROM activity_events
      WHERE guild_id = ? AND created_at >= datetime('now', '-30 days')
      UNION ALL
      SELECT actor_id, actor_tag, created_at FROM moderation_actions
      WHERE guild_id = ? AND created_at >= datetime('now', '-30 days')
    ) WHERE actor_id != 'SYSTEM'
    GROUP BY actor_id, actor_tag ORDER BY actions DESC LIMIT 10
  `).all(guildId, guildId);
  const totalActions = db.prepare(`
    SELECT COUNT(*) AS count FROM (
      SELECT id FROM activity_events WHERE guild_id = ? AND created_at >= datetime('now', '-30 days')
      UNION ALL
      SELECT id FROM moderation_actions WHERE guild_id = ? AND created_at >= datetime('now', '-30 days')
    )
  `).get(guildId, guildId).count;
  const firstResponse = db.prepare(`
    SELECT ROUND(AVG((julianday(first_response_at) - julianday(created_at)) * 1440), 1) AS average
    FROM tickets WHERE guild_id = ? AND first_response_at IS NOT NULL
      AND created_at >= datetime('now', '-30 days')
  `).get(guildId).average;
  const awaiting = db.prepare(`
    SELECT COUNT(*) AS count FROM tickets
    WHERE guild_id = ? AND status = 'open' AND conversation_status = 'waiting_staff'
  `).get(guildId).count;
  const categories = getTicketCategories(db, guildId);
  const slaByCategory = new Map(categories.map((category) => [category.id, category.slaMinutes]));
  const waiting = db.prepare(`
    SELECT id, subject, requester_tag, assignee_tag, category,
      COALESCE(last_member_message_at, created_at) AS waiting_since
    FROM tickets
    WHERE guild_id = ? AND status = 'open' AND conversation_status = 'waiting_staff'
      AND (first_response_at IS NULL
        OR COALESCE(last_member_message_at, created_at) > COALESCE(last_staff_message_at, first_response_at, ''))
    ORDER BY waiting_since ASC LIMIT 100
  `).all(guildId);
  const overdue = waiting.map((ticket) => ({
    ...ticket,
    sla_minutes: slaByCategory.get(ticket.category) || 30,
  })).filter((ticket) => Date.now() - new Date(`${ticket.waiting_since.replace(" ", "T")}Z`).getTime()
    >= ticket.sla_minutes * 60_000).slice(0, 20);
  res.json({ activity, totalActions, averageFirstResponseMinutes: firstResponse, awaitingStaff: awaiting, overdue });
});

app.get("/api/tickets/:id", authenticateStaff("tickets.manage"), asyncRoute(async (req, res) => {
  const ticket = db.prepare("SELECT * FROM tickets WHERE id = ? AND guild_id = ?").get(req.params.id, req.staff.guild.id);
  if (!ticket) return res.status(404).json({ error: "Atendimento não encontrado." });
  const notes = db.prepare(`
    SELECT id, actor_tag, note, created_at FROM ticket_notes
    WHERE ticket_id = ? ORDER BY id DESC LIMIT 50
  `).all(ticket.id);
  const messages = await importLegacyTicketHistory(req.staff.guild, ticket, db);
  const transcriptExpired = ticket.status === "closed" && Boolean(ticket.archived_at)
    && !db.prepare(`SELECT 1 FROM ticket_transcripts
      WHERE ticket_id = ? AND guild_id = ? AND expires_at > datetime('now')`)
      .get(ticket.id, req.staff.guild.id)
    && !messages.length;
  res.json({
    ticket,
    notes,
    messages: ticketMessageAttachmentLinks(ticket.id, messages, `/api/tickets/${ticket.id}/attachments`),
    transcriptExpired,
  });
}));

app.get("/api/tickets/:id/attachments/:attachmentId", authenticateStaff("tickets.manage"), (req, res) => {
  const attachment = db.prepare(`
    SELECT a.* FROM ticket_attachments a JOIN tickets t ON t.id = a.ticket_id
    WHERE a.id = ? AND t.id = ? AND t.guild_id = ?
  `).get(req.params.attachmentId, req.params.id, req.staff.guild.id);
  if (!attachment) return res.status(404).json({ error: "Anexo não encontrado." });
  return sendTicketAttachment(res, attachment);
});

app.post("/api/tickets/:id/reply", mutating, ticketLimiter, authenticateStaff("tickets.manage"), receiveTicketAttachments, asyncRoute(async (req, res) => {
  const files = req.files || [];
  let attachmentsSaved = false;
  try {
    await validateTicketAttachments(files);
    const ticket = db.prepare("SELECT * FROM tickets WHERE id = ? AND guild_id = ?").get(req.params.id, req.staff.guild.id);
    const message = typeof req.body.message === "string" ? req.body.message.trim() : "";
    if (!ticket) return res.status(404).json({ error: "Atendimento não encontrado." });
    if (ticket.status !== "open" || ticket.conversation_status === "resolved") {
      return res.status(409).json({ error: "Reabra o atendimento antes de responder." });
    }
    if ((!message && !files.length) || message.length > 2000) {
      return res.status(400).json({ error: "Escreva uma mensagem de até 2.000 caracteres ou adicione um anexo." });
    }
    await importLegacyTicketHistory(req.staff.guild, ticket, db);
    const messageId = addTicketMessage(db, {
      ticketId: ticket.id,
      authorId: req.staff.user.id,
      authorTag: "Equipe NineX",
      authorType: "staff",
      content: message || "",
    });
    if (files.length && !saveTicketMessageAttachments(ticket.id, messageId, req.staff.user.id, files, res)) return;
    attachmentsSaved = true;
    db.prepare(`
      UPDATE tickets SET first_response_at = COALESCE(first_response_at, datetime('now')),
        last_staff_message_at = datetime('now'), conversation_status = 'waiting_member',
        alert_sent_at = NULL, updated_at = datetime('now') WHERE id = ?
    `).run(ticket.id);
    events.emit("update", { type: "ticket", id: ticket.id, operation: "reply" });
    res.status(201).json({ ok: true });
  } finally {
    if (!attachmentsSaved) await removePendingTicketFiles(files);
  }
}));

app.patch("/api/tickets/:id", mutating, authenticateStaff("tickets.manage"), asyncRoute(async (req, res) => {
  const ticket = db.prepare("SELECT * FROM tickets WHERE id = ? AND guild_id = ?").get(req.params.id, req.staff.guild.id);
  if (!ticket) return res.status(404).json({ error: "Atendimento não encontrado." });
  const { operation, note, status, priority, category } = req.body;
  if (!["claim", "close", "reopen", "note", "status", "priority", "archive", "route"].includes(operation)) {
    return res.status(400).json({ error: "Operação de atendimento inválida." });
  }
  if (operation === "claim" && ticket.status !== "open") return res.status(409).json({ error: "Reabra o atendimento antes de assumi-lo." });
  if (operation === "claim" && ticket.assignee_id && ticket.assignee_id !== req.staff.user.id) {
    return res.status(409).json({ error: `Este atendimento já está atribuído a ${ticket.assignee_tag}.` });
  }
  if (operation === "note" && (typeof note !== "string" || !note.trim() || note.trim().length > 2000)) {
    return res.status(400).json({ error: "A nota deve ter entre 1 e 2.000 caracteres." });
  }
  if (operation === "priority" && !["normal", "high", "urgent"].includes(priority)) {
    return res.status(400).json({ error: "Prioridade inválida." });
  }
  if (operation === "route" && ticket.status !== "open") {
    return res.status(409).json({ error: "Somente atendimentos abertos podem ser encaminhados." });
  }
  if (ticket.conversation_status === "resolved" && operation !== "reopen" && operation !== "archive") {
    return res.status(409).json({ error: "O atendimento já está em processo de encerramento." });
  }
  if (operation === "route" && typeof category !== "string") {
    return res.status(400).json({ error: "Selecione uma categoria para encaminhar o atendimento." });
  }
  if (operation === "status" && !["waiting_staff", "waiting_member", "resolved"].includes(status)) {
    return res.status(400).json({ error: "Estado de conversa inválido." });
  }
  if (operation === "close" || operation === "reopen" || operation === "status") {
    await setTicketStatus({
      guild: req.staff.guild,
      ticket,
      status: operation === "close" ? "resolved" : operation === "reopen" ? "waiting_staff" : status,
      db,
      actor: req.staff.user,
    });
  }
  if (operation === "archive") {
    if (ticket.status !== "closed") return res.status(409).json({ error: "Encerre o atendimento antes de arquivá-lo." });
    await archiveTicketTranscript(req.staff.guild, ticket, db);
  }
  const routedCategory = operation === "route"
    ? getTicketCategory(db, req.staff.guild.id, category)
    : null;
  if (operation === "route" && !routedCategory) {
    return res.status(400).json({ error: "Categoria de encaminhamento inválida." });
  }
  const updateTicket = db.transaction(() => {
    if (operation === "claim") db.prepare(
      "UPDATE tickets SET assignee_id = ?, assignee_tag = ?, updated_at = datetime('now') WHERE id = ?",
    ).run(req.staff.user.id, req.staff.user.tag, ticket.id);
    else if (operation === "priority") db.prepare(
      "UPDATE tickets SET priority = ?, updated_at = datetime('now') WHERE id = ?",
    ).run(priority, ticket.id);
    else if (operation === "route") db.prepare(
      "UPDATE tickets SET category = ?, updated_at = datetime('now') WHERE id = ?",
    ).run(routedCategory.id, ticket.id);
    else if (operation === "archive") db.prepare(
      "UPDATE tickets SET archived_at = datetime('now'), updated_at = datetime('now') WHERE id = ?",
    ).run(ticket.id);
    else if (operation === "close" || operation === "reopen" || operation === "status") return;
    else {
      db.prepare(
        "INSERT INTO ticket_notes (ticket_id, actor_id, actor_tag, note) VALUES (?, ?, ?, ?)",
      ).run(ticket.id, req.staff.user.id, req.staff.user.tag, note.trim());
      db.prepare("UPDATE tickets SET updated_at = datetime('now') WHERE id = ?").run(ticket.id);
    }
    recordActivity({
      guildId: req.staff.guild.id,
      actorId: req.staff.user.id,
      actorTag: req.staff.user.tag,
      targetId: ticket.requester_id,
      targetTag: `Atendimento #${ticket.id} · ${ticket.subject}`,
      action: `ticket_${operation}`,
      reason: operation === "note"
        ? "Nota interna adicionada; conteúdo restrito ao atendimento."
        : `Atendimento ${operation === "claim" ? "assumido" : operation === "close" ? "encerrado" : operation === "reopen" ? "reaberto" : operation === "priority" ? `prioridade alterada para ${priority}` : operation === "route" ? `encaminhado para ${routedCategory.name}` : operation === "archive" ? "arquivado" : `estado alterado para ${status}`}.`,
    });
  });
  updateTicket();
  events.emit("update", { type: "ticket", id: ticket.id, operation });
  res.json({ ok: true });
}));

app.get("/api/settings", authenticateStaff("settings.manage"), (req, res) => {
  const settings = db.prepare("SELECT key, value, updated_at FROM guild_settings WHERE guild_id = ?")
    .all(req.staff.guild.id);
  res.json({
    settings: Object.fromEntries(settings.map((setting) => [setting.key, setting.value])),
    updatedAt: settings.reduce((latest, setting) => setting.updated_at > latest ? setting.updated_at : latest, ""),
  });
});

app.patch("/api/settings", mutating, authenticateStaff("settings.manage"), asyncRoute(async (req, res) => {
  const previous = Object.fromEntries(db.prepare(
    "SELECT key, value FROM guild_settings WHERE guild_id = ?",
  ).all(req.staff.guild.id).map((setting) => [setting.key, setting.value]));
  const readField = (field, key) => {
    if (!Object.prototype.hasOwnProperty.call(req.body, field)) return previous[key] || "";
    return typeof req.body[field] === "string" ? req.body[field].trim() : null;
  };
  const readBoolean = (field, key, fallback) => {
    if (!Object.prototype.hasOwnProperty.call(req.body, field)) return previous[key] || fallback;
    return typeof req.body[field] === "boolean" ? String(req.body[field]) : null;
  };
  const readInteger = (field, key, fallback) => {
    if (!Object.prototype.hasOwnProperty.call(req.body, field)) return Number(previous[key] || fallback);
    return Number.isSafeInteger(req.body[field]) ? req.body[field] : null;
  };
  const submitted = (field) => Object.prototype.hasOwnProperty.call(req.body, field);
  const logChannelId = readField("logChannelId", "log_channel_id");
  const rosterChannelId = readField("rosterChannelId", "roster_channel_id");
  const welcomeChannelId = readField("welcomeChannelId", "welcome_channel_id");
  const welcomeMessage = readField("welcomeMessage", "welcome_message");
  const welcomeEnabled = readBoolean("welcomeEnabled", "welcome_enabled", "true");
  const farewellChannelId = readField("farewellChannelId", "farewell_channel_id");
  const farewellMessage = readField("farewellMessage", "farewell_message");
  const farewellEnabled = readBoolean("farewellEnabled", "farewell_enabled", "false");
  const joinLeaveLogsEnabled = readBoolean("joinLeaveLogsEnabled", "join_leave_logs_enabled", "true");
  const autoRoleId = readField("autoRoleId", "auto_role_id");
  const autoRoleEnabled = readBoolean("autoRoleEnabled", "auto_role_enabled", "false");
  const antiSpamEnabled = readBoolean("antiSpamEnabled", "anti_spam_enabled", "false");
  const antiSpamMaxMessages = readInteger("antiSpamMaxMessages", "anti_spam_max_messages", 6);
  const antiSpamWindowSeconds = readInteger("antiSpamWindowSeconds", "anti_spam_window_seconds", 5);
  const antiSpamTimeoutMinutes = readInteger("antiSpamTimeoutMinutes", "anti_spam_timeout_minutes", 5);
  const antiRepeatEnabled = readBoolean("antiRepeatEnabled", "anti_repeat_enabled", "false");
  const antiRepeatCount = readInteger("antiRepeatCount", "anti_repeat_count", 3);
  const antiRepeatWindowSeconds = readInteger("antiRepeatWindowSeconds", "anti_repeat_window_seconds", 10);
  const antiRepeatTimeoutMinutes = readInteger("antiRepeatTimeoutMinutes", "anti_repeat_timeout_minutes", 5);
  const mentionFloodEnabled = readBoolean("mentionFloodEnabled", "mention_flood_enabled", "false");
  const mentionFloodMax = readInteger("mentionFloodMax", "mention_flood_max", 5);
  const mentionFloodTimeoutMinutes = readInteger("mentionFloodTimeoutMinutes", "mention_flood_timeout_minutes", 10);
  const raidEnabled = readBoolean("raidEnabled", "raid_enabled", "false");
  const raidJoinThreshold = readInteger("raidJoinThreshold", "raid_join_threshold", 8);
  const raidWindowSeconds = readInteger("raidWindowSeconds", "raid_window_seconds", 10);
  const raidLockdownEnabled = readBoolean("raidLockdownEnabled", "raid_lockdown_enabled", "false");
  const automodExemptRoleIds = submitted("automodExemptRoleIds")
    ? req.body.automodExemptRoleIds
    : (previous.automod_exempt_role_ids || "").split(",").filter(Boolean);
  const honeypotChannelId = readField("honeypotChannelId", "honeypot_channel_id");
  const honeypotMessage = readField("honeypotMessage", "honeypot_message");
  const honeypotEnabled = readBoolean("honeypotEnabled", "honeypot_enabled", "false");
  const textValues = [
    logChannelId, rosterChannelId, welcomeChannelId, welcomeMessage, farewellChannelId,
    farewellMessage, autoRoleId, honeypotChannelId, honeypotMessage,
  ];
  const booleanValues = [
    welcomeEnabled, farewellEnabled, joinLeaveLogsEnabled, autoRoleEnabled, antiSpamEnabled, honeypotEnabled,
    antiRepeatEnabled, mentionFloodEnabled, raidEnabled, raidLockdownEnabled,
  ];
  if (textValues.includes(null) || booleanValues.includes(null)
    || !Array.isArray(automodExemptRoleIds)
    || automodExemptRoleIds.length > 50
    || automodExemptRoleIds.some((roleId) => typeof roleId !== "string" || !/^\d{17,20}$/.test(roleId))
    || [
      antiSpamMaxMessages, antiSpamWindowSeconds, antiSpamTimeoutMinutes,
      antiRepeatCount, antiRepeatWindowSeconds, antiRepeatTimeoutMinutes,
      mentionFloodMax, mentionFloodTimeoutMinutes, raidJoinThreshold,
      raidWindowSeconds,
    ].includes(null)) {
    return res.status(400).json({ error: "Os valores enviados para as configurações são inválidos." });
  }
  if (submitted("automodExemptRoleIds")) {
    const roles = await req.staff.guild.roles.fetch();
    if (automodExemptRoleIds.some((roleId) => !roles.has(roleId))) {
      return res.status(400).json({ error: "Um ou mais cargos de exceção não existem neste servidor." });
    }
  }
  for (const [field, channelId] of [
    ["logChannelId", logChannelId],
    ["rosterChannelId", rosterChannelId],
    ["welcomeChannelId", welcomeChannelId],
    ["farewellChannelId", farewellChannelId],
    ["honeypotChannelId", honeypotChannelId],
  ]) {
    if (submitted(field) && channelId && !/^\d{17,20}$/.test(channelId)) {
      return res.status(400).json({ error: "Informe IDs de canal Discord válidos." });
    }
  }
  if (welcomeMessage.length > 500 || farewellMessage.length > 500 || honeypotMessage.length > 2000) {
    return res.status(400).json({ error: "As mensagens de boas-vindas e despedida aceitam até 500 caracteres; o aviso do honeypot, até 2.000." });
  }
  if (antiSpamMaxMessages < 3 || antiSpamMaxMessages > 30
    || antiSpamWindowSeconds < 2 || antiSpamWindowSeconds > 60
    || antiSpamTimeoutMinutes < 1 || antiSpamTimeoutMinutes > 40320) {
    return res.status(400).json({ error: "Os limites anti-spam devem estar entre 3–30 mensagens, 2–60 segundos e 1–40.320 minutos." });
  }
  if (antiRepeatCount < 2 || antiRepeatCount > 20 || antiRepeatWindowSeconds < 2 || antiRepeatWindowSeconds > 60
    || antiRepeatTimeoutMinutes < 1 || antiRepeatTimeoutMinutes > 40320
    || mentionFloodMax < 2 || mentionFloodMax > 20 || mentionFloodTimeoutMinutes < 1 || mentionFloodTimeoutMinutes > 40320
    || raidJoinThreshold < 3 || raidJoinThreshold > 100 || raidWindowSeconds < 5 || raidWindowSeconds > 120) {
    return res.status(400).json({ error: "Os limites de repetição, menções e anti-raid estão fora da faixa permitida." });
  }
  if (submitted("raidLockdownEnabled") && raidLockdownEnabled === "true"
    && !req.staff.guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuild)) {
    return res.status(400).json({ error: "O bot precisa de Gerenciar Servidor para ativar a contenção temporária anti-raid." });
  }
  if (autoRoleId && !/^\d{17,20}$/.test(autoRoleId)) {
    return res.status(400).json({ error: "Informe um ID de cargo Discord válido para o cargo automático." });
  }
  if (autoRoleEnabled === "true" && !autoRoleId) {
    return res.status(400).json({ error: "Selecione um cargo antes de ativar a atribuição automática." });
  }
  if (autoRoleId && (submitted("autoRoleId") || submitted("autoRoleEnabled"))) {
    const role = await req.staff.guild.roles.fetch(autoRoleId).catch(() => null);
    if (!isSafeAutoRole(role)
      || !req.staff.guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
      return res.status(400).json({ error: "Esse cargo é gerenciado, possui permissões elevadas ou não pode ser atribuído pelo bot." });
    }
  }
  if (honeypotEnabled === "true" && (!honeypotChannelId || !honeypotMessage)) {
    return res.status(400).json({ error: "Configure o canal e o aviso do honeypot antes de ativá-lo." });
  }
  const channelCache = new Map();
  for (const [field, channelId, label] of [
    ["logChannelId", logChannelId, "logs"],
    ["rosterChannelId", rosterChannelId, "elenco"],
    ["welcomeChannelId", welcomeChannelId, "boas-vindas"],
    ["farewellChannelId", farewellChannelId, "despedida"],
    ["honeypotChannelId", honeypotChannelId, "honeypot"],
  ]) {
    if (!submitted(field)) continue;
    if (!channelId) continue;
    let channel = channelCache.get(channelId);
    if (!channelCache.has(channelId)) {
      channel = await req.staff.guild.channels.fetch(channelId).catch(() => null);
      channelCache.set(channelId, channel);
    }
    if (!channel?.isTextBased() || typeof channel.send !== "function" || channel.guildId !== req.staff.guild.id) {
      return res.status(400).json({ error: `O canal de ${label} não existe ou não aceita mensagens neste servidor.` });
    }
    const permissions = channel.permissionsFor(client.user);
    const requiredPermissions = label === "honeypot" && honeypotEnabled !== "true"
      ? 0n
      : label === "honeypot"
        ? PermissionFlagsBits.ViewChannel | PermissionFlagsBits.ReadMessageHistory
          | PermissionFlagsBits.SendMessages | PermissionFlagsBits.ManageMessages
        : label === "elenco"
          ? PermissionFlagsBits.ViewChannel | PermissionFlagsBits.ReadMessageHistory
            | PermissionFlagsBits.SendMessages
          : PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages;
    if (requiredPermissions && !permissions?.has(requiredPermissions)) {
      return res.status(400).json({ error: `O bot precisa de permissões de leitura e envio no canal de ${label}.` });
    }
  }
  if (honeypotEnabled === "true"
    && !req.staff.guild.members.me?.permissions.has(PermissionFlagsBits.ModerateMembers)) {
    return res.status(400).json({ error: "O bot precisa da permissão Moderar Membros para ativar o honeypot." });
  }
  const updateSetting = db.prepare(`
    INSERT INTO guild_settings (guild_id, key, value, updated_by)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guild_id, key) DO UPDATE SET
      value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')
  `);
  const updateSettings = db.transaction(() => {
    for (const [field, key, value] of [
      ["logChannelId", "log_channel_id", logChannelId],
      ["rosterChannelId", "roster_channel_id", rosterChannelId],
      ["welcomeChannelId", "welcome_channel_id", welcomeChannelId],
      ["welcomeMessage", "welcome_message", welcomeMessage],
      ["welcomeEnabled", "welcome_enabled", welcomeEnabled],
      ["farewellChannelId", "farewell_channel_id", farewellChannelId],
      ["farewellMessage", "farewell_message", farewellMessage],
      ["farewellEnabled", "farewell_enabled", farewellEnabled],
      ["joinLeaveLogsEnabled", "join_leave_logs_enabled", joinLeaveLogsEnabled],
      ["autoRoleId", "auto_role_id", autoRoleId],
      ["autoRoleEnabled", "auto_role_enabled", autoRoleEnabled],
      ["antiSpamEnabled", "anti_spam_enabled", antiSpamEnabled],
      ["antiSpamMaxMessages", "anti_spam_max_messages", String(antiSpamMaxMessages)],
      ["antiSpamWindowSeconds", "anti_spam_window_seconds", String(antiSpamWindowSeconds)],
      ["antiSpamTimeoutMinutes", "anti_spam_timeout_minutes", String(antiSpamTimeoutMinutes)],
      ["antiRepeatEnabled", "anti_repeat_enabled", antiRepeatEnabled],
      ["antiRepeatCount", "anti_repeat_count", String(antiRepeatCount)],
      ["antiRepeatWindowSeconds", "anti_repeat_window_seconds", String(antiRepeatWindowSeconds)],
      ["antiRepeatTimeoutMinutes", "anti_repeat_timeout_minutes", String(antiRepeatTimeoutMinutes)],
      ["mentionFloodEnabled", "mention_flood_enabled", mentionFloodEnabled],
      ["mentionFloodMax", "mention_flood_max", String(mentionFloodMax)],
      ["mentionFloodTimeoutMinutes", "mention_flood_timeout_minutes", String(mentionFloodTimeoutMinutes)],
      ["raidEnabled", "raid_enabled", raidEnabled],
      ["raidJoinThreshold", "raid_join_threshold", String(raidJoinThreshold)],
      ["raidWindowSeconds", "raid_window_seconds", String(raidWindowSeconds)],
      ["raidLockdownEnabled", "raid_lockdown_enabled", raidLockdownEnabled],
      ["automodExemptRoleIds", "automod_exempt_role_ids", automodExemptRoleIds.join(",")],
      ["honeypotChannelId", "honeypot_channel_id", honeypotChannelId],
      ["honeypotMessage", "honeypot_message", honeypotMessage],
      ["honeypotEnabled", "honeypot_enabled", honeypotEnabled],
    ]) {
      if (submitted(field)) updateSetting.run(req.staff.guild.id, key, value, req.staff.user.id);
    }
    recordActivity({
      guildId: req.staff.guild.id,
      actorId: req.staff.user.id,
      actorTag: req.staff.user.tag,
      targetId: req.staff.guild.id,
      targetTag: req.staff.guild.name,
      action: "server_settings_change",
      reason: `Boas-vindas: ${welcomeEnabled === "true" && welcomeChannelId ? "ativas" : "desativadas"} · Despedida: ${farewellEnabled === "true" && farewellChannelId ? "ativa" : "desativada"} · Auto cargo: ${autoRoleEnabled === "true" && autoRoleId ? "ativo" : "desativado"} · Anti-spam: ${antiSpamEnabled} · Anti-raid: ${raidEnabled} · Honeypot: ${honeypotEnabled}`,
    });
  });
  updateSettings();
  events.emit("update", { type: "settings" });
  if (submitted("honeypotEnabled") || submitted("honeypotChannelId") || submitted("honeypotMessage")) {
    events.emit("update", { type: "honeypot-settings" });
  }
  if (submitted("rosterChannelId")) {
    events.emit("update", { type: "roster", action: "channel-settings" });
  }
  res.json({ ok: true });
}));

app.get("/api/announcements", authenticateStaff("settings.manage"), (req, res) => {
  const announcements = db.prepare(`
    SELECT id, channel_id, content, send_at, status, created_at, sent_at, error
    FROM scheduled_announcements
    WHERE guild_id = ?
    ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'sending' THEN 1 ELSE 2 END, send_at, id DESC
    LIMIT 50
  `).all(req.staff.guild.id);
  res.json({ announcements });
});

app.post("/api/announcements", mutating, authenticateStaff("settings.manage"), asyncRoute(async (req, res) => {
  const channelId = typeof req.body.channelId === "string" ? req.body.channelId.trim() : "";
  const content = typeof req.body.content === "string" ? req.body.content.trim() : "";
  const sendAtValue = typeof req.body.sendAt === "string" ? req.body.sendAt : "";
  const sendAtTimestamp = Date.parse(sendAtValue);
  if (!/^\d{17,20}$/.test(channelId) || !content || content.length > 2000
    || !Number.isFinite(sendAtTimestamp)) {
    return res.status(400).json({ error: "Informe canal, mensagem de até 2.000 caracteres e horário válido." });
  }
  const sendAt = new Date(sendAtTimestamp).toISOString();
  const delay = sendAtTimestamp - Date.now();
  if (delay < 60_000 || delay > 90 * 24 * 60 * 60 * 1000) {
    return res.status(400).json({ error: "Agende o anúncio entre 1 minuto e 90 dias a partir de agora." });
  }
  const channel = await req.staff.guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || typeof channel.send !== "function" || channel.guildId !== req.staff.guild.id) {
    return res.status(400).json({ error: "Selecione um canal de texto deste servidor." });
  }
  if (!channel.permissionsFor(client.user)?.has(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages)) {
    return res.status(400).json({ error: "O bot precisa de permissões de leitura e envio no canal escolhido." });
  }
  const createAnnouncement = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO scheduled_announcements (guild_id, channel_id, content, send_at, created_by)
      VALUES (?, ?, ?, ?, ?)
    `).run(req.staff.guild.id, channelId, content, sendAt, req.staff.user.id);
    recordActivity({
      guildId: req.staff.guild.id,
      actorId: req.staff.user.id,
      actorTag: req.staff.user.tag,
      targetId: channelId,
      targetTag: `Canal #${channel.name}`,
      action: "announcement_scheduled",
      reason: `Anúncio #${result.lastInsertRowid} agendado para ${sendAt}.`,
    });
    return Number(result.lastInsertRowid);
  });
  const id = createAnnouncement();
  events.emit("update", { type: "announcements", id, status: "pending" });
  res.status(201).json({ ok: true, id });
}));

app.delete("/api/announcements/:id", mutating, authenticateStaff("settings.manage"), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "ID de anúncio inválido." });
  const announcement = db.prepare(
    "SELECT id, status, channel_id FROM scheduled_announcements WHERE id = ? AND guild_id = ?",
  ).get(id, req.staff.guild.id);
  if (!announcement) return res.status(404).json({ error: "Anúncio agendado não encontrado." });
  if (announcement.status !== "pending") {
    return res.status(409).json({ error: "Somente anúncios pendentes podem ser cancelados." });
  }
  db.prepare(`
    UPDATE scheduled_announcements SET status = 'cancelled'
    WHERE id = ? AND guild_id = ? AND status = 'pending'
  `).run(id, req.staff.guild.id);
  recordActivity({
    guildId: req.staff.guild.id,
    actorId: req.staff.user.id,
    actorTag: req.staff.user.tag,
    targetId: announcement.channel_id,
    targetTag: `Anúncio #${id}`,
    action: "announcement_cancelled",
    reason: "Anúncio agendado cancelado.",
  });
  events.emit("update", { type: "announcements", id, status: "cancelled" });
  res.json({ ok: true });
});

app.get("/api/streams/ice", authenticateStreamUser(), (_req, res) => {
  const stunUrls = process.env.STUN_URL
    ? [process.env.STUN_URL]
    : [
      "stun:stun.l.google.com:19302",
      "stun:stun1.l.google.com:19302",
      "stun:stun2.l.google.com:19302",
      "stun:stun3.l.google.com:19302",
      "stun:stun4.l.google.com:19302",
    ];
  const iceServers = [{ urls: stunUrls }];
  if (process.env.TURN_URL) {
    const turnServer = { urls: process.env.TURN_URL };
    if (process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
      turnServer.username = process.env.TURN_USERNAME;
      turnServer.credential = process.env.TURN_CREDENTIAL;
    }
    iceServers.push(turnServer);
  }
  res.json({ iceServers });
});

app.get("/api/streams/public-rooms", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!GUILD_ID) return res.status(503).json({ error: "O servidor Discord não está configurado." });
  const settings = streamSettings(db, GUILD_ID);
  if (!settings.enabled) return res.json({ enabled: false, rooms: [] });
  const onlineCount = db.prepare(`
    SELECT COUNT(DISTINCT m.user_id) AS count
    FROM stream_members m
    JOIN stream_rooms r ON r.id = m.room_id
    WHERE r.guild_id = ? AND r.status = 'active' AND r.is_private = 0 AND m.left_at IS NULL
  `).get(GUILD_ID).count;
  res.json({
    enabled: true,
    maxParticipants: Math.min(settings.max_participants, 12),
    allowPrivate: Boolean(settings.allow_private),
    onlineCount,
    rooms: publicRoomList(db, GUILD_ID).map((room) => ({
      ...room,
      max_participants: Math.min(room.max_participants, settings.max_participants, 12),
    })),
  });
});

app.get("/api/streams/rooms", authenticateStaff("streams.view"), (req, res) => {
  const settings = streamSettings(db, req.staff.guild.id);
  if (!settings.enabled) return res.status(403).json({ error: "O sistema de transmissões está desativado." });
  const canListPrivate = req.staff.access.can("site.access");
  const rooms = roomList(db, req.staff.guild.id)
    .filter((room) => room.status === "active"
      && (!room.is_private || room.owner_id === req.staff.user.id || canListPrivate))
    .map((room) => ({
    id: room.id, name: room.name, is_private: room.is_private,
    max_participants: Math.min(room.max_participants, settings.max_participants, 12),
    participant_count: room.participant_count,
    broadcaster_id: room.broadcaster_id,
  }));
  const schedules = db.prepare(`
    SELECT s.id, s.name, s.starts_at, s.created_by, s.created_tag, s.status, s.room_id, s.error
    FROM stream_schedules s
    LEFT JOIN stream_rooms r ON r.id = s.room_id AND r.guild_id = s.guild_id
    WHERE s.guild_id = ? AND (s.status = 'pending' OR (s.status = 'live' AND r.status = 'active'))
    ORDER BY s.starts_at ASC LIMIT 50
  `).all(req.staff.guild.id);
  res.json({ settings, rooms, schedules });
});

app.post("/api/streams/schedules", mutating, authenticateGuildMember(), (req, res) => {
  if (!req.streamUser.access.can("streams.create")) {
    return res.status(403).json({ error: "Seu cargo não tem permissão para agendar salas." });
  }
  if (!streamSettings(db, req.streamUser.guild.id).enabled) {
    return res.status(403).json({ error: "O sistema de transmissões está desativado." });
  }
  const name = typeof req.body.name === "string" ? req.body.name.trim().replace(/\s+/g, " ").slice(0, 60) : "";
  const startsAt = typeof req.body.startsAt === "string" ? new Date(req.body.startsAt) : null;
  if (name.length < 2 || /[<>]/.test(name)) {
    return res.status(400).json({ error: "Informe um nome de sala válido com pelo menos 2 caracteres." });
  }
  if (!startsAt || Number.isNaN(startsAt.getTime())
    || startsAt.getTime() < Date.now() + 60_000
    || startsAt.getTime() > Date.now() + 90 * 24 * 60 * 60 * 1000) {
    return res.status(400).json({ error: "Agende a sala entre 1 minuto e 90 dias a partir de agora." });
  }
  const result = db.prepare(`
    INSERT INTO stream_schedules (guild_id, name, starts_at, created_by, created_tag)
    VALUES (?, ?, ?, ?, ?)
  `).run(req.streamUser.guild.id, name, startsAt.toISOString(), req.streamUser.user.id, req.streamUser.user.tag);
  recordActivity({
    guildId: req.streamUser.guild.id,
    actorId: req.streamUser.user.id,
    actorTag: req.streamUser.user.tag,
    targetId: String(result.lastInsertRowid),
    targetTag: name,
    action: "stream_schedule_created",
    reason: `Sala agendada para ${startsAt.toISOString()}.`,
  });
  events.emit("update", { type: "streams", action: "schedule-created" });
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.delete("/api/streams/schedules/:id", mutating, authenticateGuildMember(), (req, res) => {
  const schedule = db.prepare("SELECT * FROM stream_schedules WHERE id = ? AND guild_id = ?")
    .get(req.params.id, req.streamUser.guild.id);
  if (!schedule) return res.status(404).json({ error: "Agendamento não encontrado." });
  if (schedule.status !== "pending") return res.status(409).json({ error: "Este agendamento já foi publicado ou cancelado." });
  if (schedule.created_by !== req.streamUser.user.id && !req.streamUser.access.can("streams.settings")) {
    return res.status(403).json({ error: "Somente quem criou o agendamento ou um administrador de transmissões pode cancelá-lo." });
  }
  db.prepare("UPDATE stream_schedules SET status = 'cancelled' WHERE id = ? AND status = 'pending'")
    .run(schedule.id);
  recordActivity({
    guildId: req.streamUser.guild.id,
    actorId: req.streamUser.user.id,
    actorTag: req.streamUser.user.tag,
    targetId: String(schedule.id),
    targetTag: schedule.name,
    action: "stream_schedule_cancelled",
    reason: "Agendamento de sala cancelado.",
  });
  events.emit("update", { type: "streams", action: "schedule-cancelled" });
  res.json({ ok: true });
});

app.post("/api/streams/rooms", mutating, authenticateGuildMember(), (req, res) => {
  if (!req.streamUser.access.can("streams.create")) {
    return res.status(403).json({ error: "Seu cargo não tem permissão para criar salas." });
  }
  const settings = streamSettings(db, req.streamUser.guild.id);
  if (!settings.enabled) return res.status(403).json({ error: "O sistema de transmissões está desativado." });
  const name = typeof req.body.name === "string" ? req.body.name.trim().replace(/\s+/g, " ").slice(0, 60) : "";
  if (name.length < 2) return res.status(400).json({ error: "Informe um nome com pelo menos 2 caracteres." });
  if (/[<>]/.test(name)) return res.status(400).json({ error: "O nome da sala contém caracteres inválidos." });
  const isPrivate = req.body.private === true;
  if (isPrivate && !settings.allow_private) return res.status(403).json({ error: "Salas privadas estão desativadas." });
  const configuredMax = Math.min(settings.max_participants, 12);
  const requestedMax = Number(req.body.maxParticipants);
  const maxParticipants = Math.min(configuredMax, Math.max(2,
    Number.isInteger(requestedMax) ? requestedMax : configuredMax));
  let code;
  do code = makeCode(8); while (db.prepare("SELECT id FROM stream_rooms WHERE code = ?").get(code));
  const id = crypto.randomUUID();
  const createRoom = db.transaction(() => {
    db.prepare("INSERT INTO stream_rooms (id, guild_id, name, code, is_private, max_participants, owner_id, owner_tag) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, req.streamUser.guild.id, name, code, isPrivate ? 1 : 0, maxParticipants, req.streamUser.user.id, req.streamUser.user.tag);
    db.prepare("INSERT INTO stream_members (room_id, user_id, user_tag, role, can_publish) VALUES (?, ?, ?, 'owner', 1)")
      .run(id, req.streamUser.user.id, req.streamUser.user.tag);
  });
  createRoom();
  recordStreamEvent(db, { guildId: req.streamUser.guild.id, roomId: id, actorId: req.streamUser.user.id, actorTag: req.streamUser.user.tag, action: "room_created", details: name });
  events.emit("update", { type: "streams" });
  const room = db.prepare("SELECT * FROM stream_rooms WHERE id = ?").get(id);
  res.status(201).json({
    room,
    inviteUrl: `${PUBLIC_URL}/invite/${room.code}`,
  });
});

app.post("/api/streams/invites/:code/join", mutating, authenticateStreamUser(), (req, res) => {
  const code = String(req.params.code || "").trim().toUpperCase();
  const room = db.prepare(
    "SELECT * FROM stream_rooms WHERE code = ? AND guild_id = ? AND status = 'active'",
  ).get(code, req.streamUser.guild.id);
  if (!room) return res.status(404).json({ error: "Convite inválido ou sala encerrada." });
  req.params.id = room.id;
  req.body.code = code;
  return joinStreamRoomRequest(req, res);
});

function joinStreamRoomRequest(req, res) {
  const room = db.prepare("SELECT * FROM stream_rooms WHERE id = ? AND guild_id = ? AND status = 'active'")
    .get(req.params.id, req.streamUser.guild.id);
  if (!room) return res.status(404).json({ error: "Sala não encontrada ou encerrada." });
  if (!streamSettings(db, room.guild_id).enabled) {
    return res.status(403).json({ error: "O sistema de transmissões está desativado." });
  }
  if (!canJoinStreamRoom(room, req.streamUser.user.id, req.body.code)) {
    return res.status(403).json({ error: "Código de convite inválido." });
  }
  const count = db.prepare(
    "SELECT COUNT(*) AS count FROM stream_members WHERE room_id = ? AND left_at IS NULL",
  ).get(room.id).count;
  const maxParticipants = Math.min(room.max_participants, streamSettings(db, room.guild_id).max_participants, 12);
  const existing = db.prepare(
    "SELECT 1 FROM stream_members WHERE room_id = ? AND user_id = ? AND left_at IS NULL",
  ).get(room.id, req.streamUser.user.id);
  if (!existing && count >= maxParticipants) {
    return res.status(409).json({ error: "Esta sala atingiu o limite de participantes." });
  }
  db.prepare(`
    INSERT INTO stream_members (room_id, user_id, user_tag, is_guest, role, can_publish)
    VALUES (?, ?, ?, ?, ?, 1)
    ON CONFLICT(room_id, user_id) DO UPDATE SET
      user_tag = excluded.user_tag, is_guest = excluded.is_guest, left_at = NULL, joined_at = datetime('now')
  `).run(room.id, req.streamUser.user.id, req.streamUser.user.tag, req.streamUser.isGuest ? 1 : 0,
    room.owner_id === req.streamUser.user.id ? "owner" : "participant");
  recordStreamEvent(db, {
    guildId: req.streamUser.guild.id, roomId: room.id, actorId: req.streamUser.user.id,
    actorTag: req.streamUser.user.tag, action: req.streamUser.isGuest ? "guest_joined" : "room_joined",
  });
  events.emit("update", { type: "streams" });
  return res.json({ room, participants: roomParticipants(db, room.id) });
}

app.post("/api/streams/rooms/:id/join", mutating, authenticateStreamUser(), (req, res) => {
  return joinStreamRoomRequest(req, res);
});

app.post("/api/streams/rooms/:id/leave", mutating, authenticateStreamUser(), (req, res) => {
  const room = db.prepare("SELECT * FROM stream_rooms WHERE id = ? AND guild_id = ?").get(req.params.id, req.streamUser.guild.id);
  if (!room) return res.status(404).json({ error: "Sala não encontrada." });
  const member = db.prepare("SELECT role FROM stream_members WHERE room_id = ? AND user_id = ? AND left_at IS NULL")
    .get(room.id, req.streamUser.user.id);
  if (!member) return res.json({ ok: true });
  db.prepare("UPDATE stream_members SET left_at = datetime('now') WHERE room_id = ? AND user_id = ?").run(room.id, req.streamUser.user.id);
  if (room.broadcaster_id === req.streamUser.user.id) {
    db.prepare("UPDATE stream_rooms SET broadcaster_id = NULL WHERE id = ?").run(room.id);
    broadcastStream(room.id, { type: "broadcast-stop", broadcasterId: req.streamUser.user.id });
  }
  recordStreamEvent(db, { guildId: req.streamUser.guild.id, roomId: room.id, actorId: req.streamUser.user.id, actorTag: req.streamUser.user.tag, action: "room_left" });
  broadcastStream(room.id, { type: "presence", participants: roomParticipants(db, room.id) });
  events.emit("update", { type: "streams" });
  res.json({ ok: true });
});

app.post("/api/streams/admin-join", mutating, authenticateStaff("streams.manage"), (req, res) => {
  const name = typeof req.body.name === "string" ? req.body.name.trim().replace(/\s+/g, " ").slice(0, 60) : "";
  if (!name) return res.status(400).json({ error: "Informe o nome da sala." });
  const matches = db.prepare(
    "SELECT * FROM stream_rooms WHERE guild_id = ? AND status = 'active' AND name = ? COLLATE NOCASE",
  ).all(req.staff.guild.id, name);
  if (!matches.length) return res.status(404).json({ error: "Nenhuma sala ativa encontrada com esse nome." });
  if (matches.length > 1) {
    return res.status(409).json({
      error: "Há mais de uma sala ativa com esse nome. Escolha pela lista de salas.",
      rooms: matches.map(({ id, name: roomName, owner_tag: ownerTag }) => ({ id, name: roomName, ownerTag })),
    });
  }
  const [room] = matches;
  req.params.id = room.id;
  return joinAdminStreamRoom(req, res);
});

function joinAdminStreamRoom(req, res) {
  if (!streamSettings(db, req.staff.guild.id).enabled) {
    return res.status(403).json({ error: "O sistema de transmissões está desativado." });
  }
  const room = db.prepare(
    "SELECT * FROM stream_rooms WHERE id = ? AND guild_id = ? AND status = 'active'",
  ).get(req.params.id, req.staff.guild.id);
  if (!room) return res.status(404).json({ error: "Sala não encontrada ou encerrada." });
  db.prepare(`
    INSERT INTO stream_members (room_id, user_id, user_tag, role, can_publish)
    VALUES (?, ?, ?, 'moderator', 1)
    ON CONFLICT(room_id, user_id) DO UPDATE SET
      user_tag = excluded.user_tag, role = 'moderator', can_publish = 1, left_at = NULL,
      joined_at = datetime('now')
  `).run(room.id, req.staff.user.id, req.staff.user.tag);
  recordStreamEvent(db, {
    guildId: req.staff.guild.id, roomId: room.id, actorId: req.staff.user.id,
    actorTag: req.staff.user.tag, action: "admin_joined_room",
  });
  events.emit("update", { type: "streams" });
  return res.json({ room, participants: roomParticipants(db, room.id) });
}

app.post("/api/streams/rooms/:id/admin-join", mutating, authenticateStaff("streams.manage"), (req, res) => {
  return joinAdminStreamRoom(req, res);
});

app.post("/api/streams/rooms/:id/end", mutating, authenticateGuildMember(), (req, res) => {
  const room = db.prepare("SELECT * FROM stream_rooms WHERE id = ? AND guild_id = ?").get(req.params.id, req.streamUser.guild.id);
  if (!room) return res.status(404).json({ error: "Sala não encontrada." });
  const member = db.prepare("SELECT role FROM stream_members WHERE room_id = ? AND user_id = ? AND left_at IS NULL").get(room.id, req.streamUser.user.id);
  if (!["owner", "moderator"].includes(member?.role) && !req.streamUser.access.can("streams.moderate")) return res.status(403).json({ error: "Você não pode encerrar esta sala." });
  db.prepare("UPDATE stream_rooms SET status = 'closed', closed_at = datetime('now'), broadcaster_id = NULL WHERE id = ?").run(room.id);
  db.prepare("UPDATE stream_members SET left_at = COALESCE(left_at, datetime('now')) WHERE room_id = ?").run(room.id);
  broadcastStream(room.id, { type: "room-ended" });
  recordStreamEvent(db, { guildId: req.streamUser.guild.id, roomId: room.id, actorId: req.streamUser.user.id, actorTag: req.streamUser.user.tag, action: "room_closed" });
  events.emit("update", { type: "streams" });
  res.json({ ok: true });
});

app.post("/api/streams/rooms/:id/kick", mutating, authenticateStreamUser(), (req, res) => {
  const room = db.prepare("SELECT * FROM stream_rooms WHERE id = ? AND guild_id = ?").get(req.params.id, req.streamUser.guild.id);
  if (!room) return res.status(404).json({ error: "Sala não encontrada." });
  const actor = db.prepare("SELECT role FROM stream_members WHERE room_id = ? AND user_id = ? AND left_at IS NULL").get(room.id, req.streamUser.user.id);
  if (!["owner", "moderator"].includes(actor?.role) && !req.streamUser.access?.can("streams.moderate")) return res.status(403).json({ error: "Você não pode remover participantes." });
  const targetId = typeof req.body.userId === "string" ? req.body.userId.trim() : "";
  if (!targetId || targetId === req.streamUser.user.id) return res.status(400).json({ error: "Informe um participante válido." });
  const target = db.prepare("SELECT role FROM stream_members WHERE room_id = ? AND user_id = ? AND left_at IS NULL").get(room.id, targetId);
  if (!target) return res.status(404).json({ error: "Participante não encontrado nesta sala." });
  if (target?.role === "owner") return res.status(403).json({ error: "Não é possível remover o proprietário." });
  db.prepare("UPDATE stream_members SET left_at = datetime('now') WHERE room_id = ? AND user_id = ?").run(room.id, targetId);
  if (room.broadcaster_id === targetId) {
    db.prepare("UPDATE stream_rooms SET broadcaster_id = NULL WHERE id = ?").run(room.id);
    broadcastStream(room.id, { type: "broadcast-stop", broadcasterId: targetId });
  }
  broadcastStream(room.id, { type: "kicked", targetId });
  broadcastStream(room.id, { type: "presence", participants: roomParticipants(db, room.id) });
  recordStreamEvent(db, { guildId: req.streamUser.guild.id, roomId: room.id, actorId: req.streamUser.user.id, actorTag: req.streamUser.user.tag, targetId, action: "participant_removed" });
  events.emit("update", { type: "streams" });
  res.json({ ok: true });
});

app.get("/api/streams/rooms/:id/messages", authenticateStreamUser(), (req, res) => {
  const room = db.prepare("SELECT guild_id FROM stream_rooms WHERE id = ? AND status = 'active'").get(req.params.id);
  if (!room || !streamSettings(db, room.guild_id).enabled) {
    return res.status(403).json({ error: "O chat desta sala está indisponível." });
  }
  const member = db.prepare("SELECT 1 FROM stream_members WHERE room_id = ? AND user_id = ? AND left_at IS NULL").get(req.params.id, req.streamUser.user.id);
  if (!member) return res.status(403).json({ error: "Entre na sala para acessar o chat." });
  res.json({ messages: db.prepare("SELECT id, user_id, user_tag, is_guest, message, created_at FROM stream_messages WHERE room_id = ? ORDER BY id DESC LIMIT 100").all(req.params.id).reverse() });
});

app.post("/api/streams/rooms/:id/messages", mutating, authenticateStreamUser(), (req, res) => {
  const message = typeof req.body.message === "string" ? req.body.message.trim().slice(0, 1000) : "";
  if (!message) return res.status(400).json({ error: "Escreva uma mensagem." });
  const member = db.prepare("SELECT 1 FROM stream_members WHERE room_id = ? AND user_id = ? AND left_at IS NULL").get(req.params.id, req.streamUser.user.id);
  if (!member) return res.status(403).json({ error: "Entre na sala para enviar mensagens." });
  const room = db.prepare("SELECT guild_id FROM stream_rooms WHERE id = ? AND status = 'active'").get(req.params.id);
  if (!room || !streamSettings(db, room.guild_id).enabled) return res.status(403).json({ error: "O chat desta sala está indisponível." });
  const result = db.prepare("INSERT INTO stream_messages (room_id, user_id, user_tag, is_guest, message) VALUES (?, ?, ?, ?, ?)")
    .run(req.params.id, req.streamUser.user.id, req.streamUser.user.tag, req.streamUser.isGuest ? 1 : 0, message);
  const saved = db.prepare("SELECT id, user_id, user_tag, is_guest, message, created_at FROM stream_messages WHERE id = ?").get(result.lastInsertRowid);
  broadcastStream(req.params.id, { type: "chat", message: saved });
  res.status(201).json({ message: saved });
});

app.get("/api/streams/admin", authenticateStaff("streams.view"), (req, res) => {
  const settings = streamSettings(db, req.staff.guild.id);
  res.json({
    settings: { ...settings, max_participants: Math.min(settings.max_participants, 12) },
    permissions: {
      manage: req.staff.access.can("streams.manage"),
      moderate: req.staff.access.can("streams.moderate"),
      configure: req.staff.access.can("streams.settings"),
    },
    rooms: roomList(db, req.staff.guild.id).map((room) => ({
      ...room,
      max_participants: Math.min(room.max_participants, settings.max_participants, 12),
      participants: roomParticipants(db, room.id),
    })),
    events: db.prepare("SELECT * FROM stream_events WHERE guild_id = ? ORDER BY id DESC LIMIT 200").all(req.staff.guild.id),
  });
});

app.patch("/api/streams/settings", mutating, authenticateStaff("streams.settings"), (req, res) => {
  const current = streamSettings(db, req.staff.guild.id);
  const enabled = typeof req.body.enabled === "boolean" ? req.body.enabled : Boolean(current.enabled);
  const allowPrivate = typeof req.body.allowPrivate === "boolean" ? req.body.allowPrivate : Boolean(current.allow_private);
  const requestedMax = Number(req.body.maxParticipants);
  const maxParticipants = Math.max(2, Math.min(12,
    Number.isInteger(requestedMax) ? requestedMax : current.max_participants));
  db.prepare(`
    INSERT INTO stream_settings (guild_id, enabled, max_participants, allow_private, updated_by)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(guild_id) DO UPDATE SET enabled = excluded.enabled, max_participants = excluded.max_participants,
      allow_private = excluded.allow_private, updated_by = excluded.updated_by, updated_at = datetime('now')
  `).run(req.staff.guild.id, enabled ? 1 : 0, maxParticipants, allowPrivate ? 1 : 0, req.staff.user.id);
  if (!enabled) {
    for (const socket of streamSockets) {
      if (socket.guildId === req.staff.guild.id && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "error", message: "O sistema de transmissões foi desativado." }));
        socket.close(4003, "Transmissões desativadas");
      }
    }
  }
  recordStreamEvent(db, { guildId: req.staff.guild.id, actorId: req.staff.user.id, actorTag: req.staff.user.tag, action: "stream_settings_changed" });
  events.emit("update", { type: "streams" });
  res.json({ settings: streamSettings(db, req.staff.guild.id) });
});

app.post("/api/automations/preview", mutating, authenticateStaff("settings.manage"), asyncRoute(async (req, res) => {
  const { kind } = req.body;
  const channelId = typeof req.body.channelId === "string" ? req.body.channelId.trim() : "";
  const template = typeof req.body.content === "string" ? req.body.content.trim() : "";
  if (!["welcome", "farewell", "honeypot"].includes(kind)
    || !/^\d{17,20}$/.test(channelId) || !template || template.length > 1900) {
    return res.status(400).json({ error: "Informe uma automação, canal e mensagem válida para a prévia." });
  }
  const channel = await req.staff.guild.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || typeof channel.send !== "function" || channel.guildId !== req.staff.guild.id
    || !channel.permissionsFor(client.user)?.has(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages)) {
    return res.status(400).json({ error: "O canal selecionado não está disponível para envio pelo bot." });
  }
  const preview = template
    .replaceAll("{user}", "@novo_membro")
    .replaceAll("{username}", "Novo membro")
    .replaceAll("{server}", req.staff.guild.name);
  await channel.send({ content: `**Prévia · ${kind}**\n${preview}`, allowedMentions: { parse: [] } });
  recordActivity({
    guildId: req.staff.guild.id,
    actorId: req.staff.user.id,
    actorTag: req.staff.user.tag,
    targetId: channelId,
    targetTag: `Canal #${channel.name}`,
    action: "automation_preview",
    reason: `Prévia da automação ${kind} enviada.`,
  });
  res.status(201).json({ ok: true });
}));

app.post("/internal/moderation", asyncRoute(async (req, res) => {
  const provided = req.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  const expected = process.env.BOT_API_KEY || "";
  if (!expected || provided.length !== expected.length
    || !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected))) {
    return res.status(401).json({ error: "Credencial interna inválida." });
  }
  const { actorId, action, targetId, reason, durationMs } = req.body;
  const guild = await client.guilds.fetch(GUILD_ID);
  const actor = await guild.members.fetch({ user: actorId, force: true });
  const actorAccess = getActorAccess(actor, db, guild.id);
  if (!actorAccess.roleIds.length) return res.status(403).json({ error: "Responsável sem cargo autorizado." });
  const result = await applyModeration({ guild, actor, actorAccess, action, targetId, reason, durationMs });
  events.emit("update", { type: "moderation", action, targetId });
  res.status(201).json(result);
}));

async function removeUnusedRosterAudio(url) {
  const filename = rosterAudioFilename(url);
  if (!filename || db.prepare("SELECT 1 FROM roster_members WHERE music_url = ? LIMIT 1").get(url)) return;
  try {
    await fsPromises.unlink(path.join(ROSTER_AUDIO_DIRECTORY, filename));
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Falha ao remover áudio antigo do elenco:", error);
  }
}

async function removeUnusedRosterImage(url) {
  const filename = rosterImageFilename(url);
  if (!filename || db.prepare(`
    SELECT 1 FROM roster_members WHERE music_cover = ? OR banner_url = ? LIMIT 1
  `).get(url, url)) return;
  try {
    await fsPromises.unlink(path.join(ROSTER_IMAGE_DIRECTORY, filename));
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Falha ao remover imagem antiga do elenco:", error);
  }
}

const rosterAudioLimiter = rateLimit({ windowMs: 60 * 1000, limit: 180, standardHeaders: "draft-8", legacyHeaders: false });

app.get("/api/roster/image/:filename", rosterAudioLimiter, (req, res) => {
  const contentType = rosterImageContentType(req.params.filename);
  const imageUrl = rosterImageUrl(req.params.filename);
  if (!contentType || !db.prepare(`
    SELECT 1 FROM roster_members
    WHERE is_active = 1 AND (music_cover = ? OR banner_url = ?) LIMIT 1
  `).get(imageUrl, imageUrl)) {
    return res.status(404).json({ error: "Imagem não encontrada." });
  }
  res.set({
    "Cache-Control": "public, max-age=300",
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
  });
  res.sendFile(req.params.filename, { root: ROSTER_IMAGE_DIRECTORY }, (error) => {
    if (!error) return;
    if (res.headersSent) {
      console.error("Falha ao transmitir imagem do elenco:", error);
      return res.destroy(error);
    }
    if (error.statusCode === 404) return res.status(404).json({ error: "Imagem não encontrada." });
    return apiError(res, error);
  });
});

app.get("/api/roster/audio/:filename", rosterAudioLimiter, (req, res) => {
  const contentType = rosterAudioContentType(req.params.filename);
  const musicUrl = rosterAudioUrl(req.params.filename);
  if (!contentType || !db.prepare(`
    SELECT 1 FROM roster_members WHERE music_url = ? AND is_active = 1 LIMIT 1
  `).get(musicUrl)) {
    return res.status(404).json({ error: "Áudio não encontrado." });
  }
  res.set({
    "Cache-Control": "public, max-age=300",
    "Content-Type": contentType,
    "Content-Disposition": "inline",
    "X-Content-Type-Options": "nosniff",
  });
  res.sendFile(req.params.filename, { root: ROSTER_AUDIO_DIRECTORY }, (error) => {
    if (!error) return;
    if (res.headersSent) {
      console.error("Falha ao transmitir áudio do elenco:", error);
      return res.destroy(error);
    }
    if (error.statusCode === 404) return res.status(404).json({ error: "Áudio não encontrado." });
    return apiError(res, error);
  });
});

app.get("/api/roster/discord-audio/:channelId/:messageId/:attachmentId", rosterAudioLimiter, asyncRoute(async (req, res) => {
  const musicUrl = rosterDiscordAudioUrl(req.params.channelId, req.params.messageId, req.params.attachmentId);
  const reference = rosterDiscordAudioParts(musicUrl);
  if (!reference || !db.prepare(`
    SELECT 1 FROM roster_members WHERE music_url = ? AND is_active = 1 LIMIT 1
  `).get(musicUrl)) {
    return res.status(404).json({ error: "Áudio não encontrado." });
  }
  if (!GUILD_ID || !client.isReady()) {
    return res.status(503).json({ error: "O bot Discord está indisponível para reproduzir este anexo." });
  }
  const guild = await client.guilds.fetch(GUILD_ID);
  const attachment = await fetchDiscordAudioAttachment(guild, reference);
  if (!attachment) return res.status(404).json({ error: "O áudio não está mais disponível no Discord." });
  res.set("Cache-Control", "no-store");
  res.redirect(302, attachment.url);
}));

const publicRosterLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false });

app.get("/api/roster/events", publicRosterLimiter, (req, res) => {
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "private, no-cache, no-store, no-transform",
    "X-Accel-Buffering": "no",
  });
  const sendRefresh = () => {
    if (res.destroyed || res.writableEnded || !res.writable) return;
    res.write('event: update\ndata: {"type":"roster"}\n\n');
  };
  const listener = (payload) => {
    if (payload?.type === "roster" && payload.action === "discord-profile-update") sendRefresh();
  };
  const cleanup = () => {
    clearInterval(heartbeat);
    events.off("update", listener);
  };
  const heartbeat = setInterval(() => {
    if (res.destroyed || res.writableEnded || !res.writable) {
      cleanup();
      return;
    }
    res.write(": keepalive\n\n");
  }, 15_000);
  events.on("update", listener);
  res.once("close", cleanup);
  res.once("finish", cleanup);
  res.once("error", cleanup);
  res.flushHeaders();
  res.write("retry: 5000\n: connected\n\n");
  sendRefresh();
});

app.get("/api/roster", publicRosterLimiter, asyncRoute(async (req, res) => {
  if (!GUILD_ID || !client.isReady()) {
    return res.status(503).json({ error: "Os dados do elenco estão indisponíveis enquanto o bot Discord estiver desconectado." });
  }
  const guild = await client.guilds.fetch(GUILD_ID);
  const categories = db.prepare(`
    SELECT id, name, sort_order FROM roster_categories
    WHERE guild_id = ? ORDER BY sort_order, id
  `).all(guild.id);
  const profiles = db.prepare(`
    SELECT * FROM roster_members
    WHERE guild_id = ? AND is_active = 1
    ORDER BY category_id IS NULL, category_id, sort_order, display_name, discord_id
    LIMIT 100
  `).all(guild.id);
  const members = await Promise.all(profiles.map(async (profile) => {
    const discord = await getRosterDiscordProfile(guild, profile.discord_id);
    return discord ? rosterProfileResponse(profile, discord) : null;
  }));
  res.set("Cache-Control", "no-store");
  res.json({ categories, members: members.filter(Boolean) });
}));

app.get("/api/roster/admin", authenticateStaff("roster.manage"), asyncRoute(async (req, res) => {
  const categories = db.prepare(`
    SELECT id, name, sort_order FROM roster_categories
    WHERE guild_id = ? ORDER BY sort_order, id
  `).all(req.staff.guild.id);
  const profiles = db.prepare(`
    SELECT * FROM roster_members WHERE guild_id = ?
    ORDER BY category_id IS NULL, category_id, sort_order, display_name, discord_id
  `).all(req.staff.guild.id);
  const members = await Promise.all(profiles.map(async (profile) => {
    const discord = await getRosterDiscordProfile(req.staff.guild, profile.discord_id);
    return rosterProfileResponse(profile, discord);
  }));
  res.json({ categories, members });
}));

app.get("/api/roster/discord-members", authenticateStaff("roster.manage"), asyncRoute(async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (query.length < 2 || query.length > 80) {
    return res.status(400).json({ error: "Digite pelo menos 2 caracteres ou informe um ID Discord completo." });
  }
  let members;
  if (/^\d{17,20}$/.test(query)) {
    try {
      const member = await req.staff.guild.members.fetch({ user: query, force: true });
      members = [member];
    } catch (error) {
      if ([10007, 10013].includes(error.code)) members = [];
      else throw error;
    }
  } else {
    members = [...(await req.staff.guild.members.search({ query, limit: 10, cache: false })).values()];
  }
  res.json({
    members: members.slice(0, 10).map((member) => ({
      id: member.id,
      displayName: member.displayName,
      username: member.user.username,
      avatar: member.user.displayAvatarURL({ size: 128 }),
    })),
  });
}));

app.post("/api/roster/categories", mutating, authenticateStaff("roster.manage"), (req, res) => {
  const id = req.body.id === null || req.body.id === undefined || req.body.id === "" ? null : Number(req.body.id);
  const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
  const sortOrder = req.body.sortOrder === undefined ? 0 : Number(req.body.sortOrder);
  if ((id !== null && (!Number.isSafeInteger(id) || id < 1))
    || !name || name.length > 48 || !Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 10_000) {
    return res.status(400).json({ error: "Informe um nome de categoria e uma ordem válidos." });
  }
  if (!id && db.prepare("SELECT COUNT(*) AS count FROM roster_categories WHERE guild_id = ?")
    .get(req.staff.guild.id).count >= 30) {
    return res.status(409).json({ error: "O elenco pode ter no máximo 30 categorias." });
  }
  try {
    if (id) {
      const result = db.prepare(`
        UPDATE roster_categories SET name = ?, sort_order = ?, updated_at = datetime('now')
        WHERE id = ? AND guild_id = ?
      `).run(name, sortOrder, id, req.staff.guild.id);
      if (!result.changes) return res.status(404).json({ error: "Categoria não encontrada." });
    } else {
      db.prepare("INSERT INTO roster_categories (guild_id, name, sort_order) VALUES (?, ?, ?)")
        .run(req.staff.guild.id, name, sortOrder);
    }
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({ error: "Já existe uma categoria com esse nome." });
    }
    throw error;
  }
  recordActivity({
    guildId: req.staff.guild.id,
    actorId: req.staff.user.id,
    actorTag: req.staff.user.tag,
    targetId: id ? String(id) : "roster",
    targetTag: `Categoria ${name}`,
    action: "roster_category_updated",
    reason: `${id ? "Categoria atualizada" : "Categoria criada"}: ${name}.`,
  });
  events.emit("update", { type: "roster" });
  res.status(id ? 200 : 201).json({ ok: true });
});

app.delete("/api/roster/categories/:id", mutating, authenticateStaff("roster.manage"), (req, res) => {
  const category = db.prepare("SELECT id, name FROM roster_categories WHERE id = ? AND guild_id = ?")
    .get(req.params.id, req.staff.guild.id);
  if (!category) return res.status(404).json({ error: "Categoria não encontrada." });
  db.prepare("DELETE FROM roster_categories WHERE id = ? AND guild_id = ?")
    .run(category.id, req.staff.guild.id);
  recordActivity({
    guildId: req.staff.guild.id,
    actorId: req.staff.user.id,
    actorTag: req.staff.user.tag,
    targetId: String(category.id),
    targetTag: `Categoria ${category.name}`,
    action: "roster_category_deleted",
    reason: `Categoria removida: ${category.name}.`,
  });
  events.emit("update", { type: "roster" });
  res.json({ ok: true });
});

app.post("/api/roster/members", mutating, authenticateStaff("roster.manage"), receiveRosterMedia, asyncRoute(async (req, res) => {
  const uploadedAudio = req.files?.musicFile?.[0] || null;
  const uploadedCover = req.files?.musicCoverFile?.[0] || null;
  const uploadedBanner = req.files?.bannerFile?.[0] || null;
  const uploadedFiles = [uploadedAudio, uploadedCover, uploadedBanner].filter(Boolean);
  let keepUploadedMedia = false;
  try {
    const body = req.body || {};
    const discordId = typeof body.discordId === "string" ? body.discordId.trim() : "";
    const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
    const roleLabel = typeof body.roleLabel === "string" ? body.roleLabel.trim() : "";
    const bio = typeof body.bio === "string" ? stripRosterBio(body.bio) : "";
    const sortOrder = body.sortOrder === undefined ? 0 : Number(body.sortOrder);
    const categoryId = body.categoryId === null || body.categoryId === undefined || body.categoryId === ""
      ? null : Number(body.categoryId);
    const musicTitle = typeof body.musicTitle === "string" ? body.musicTitle.trim() : "";
    const musicArtist = typeof body.musicArtist === "string" ? body.musicArtist.trim() : "";
    const musicUrl = uploadedAudio ? rosterAudioUrl(uploadedAudio.filename)
      : typeof body.musicUrl === "string" ? body.musicUrl.trim() : "";
    const musicCover = typeof body.musicCover === "string" ? body.musicCover.trim() : "";
    const bannerUrl = typeof body.bannerUrl === "string" ? body.bannerUrl.trim() : "";
    const previousProfile = db.prepare(`
      SELECT music_url, music_cover, banner_url FROM roster_members WHERE guild_id = ? AND discord_id = ?
    `)
      .get(req.staff.guild.id, discordId);
    let socials = body.socialLinks === undefined ? [] : body.socialLinks;
    if (typeof socials === "string") {
      try {
        socials = JSON.parse(socials);
      } catch {
        socials = null;
      }
    }
    const parseHttpsUrl = (value) => {
      if (!value) return "";
      if (typeof value !== "string" || value.length > 2048) return null;
      try {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
      } catch {
        return null;
      }
    };
    const discordMessageLink = uploadedAudio ? null : parseDiscordMessageLink(musicUrl);
    const isStoredAudioUrl = Boolean(rosterAudioFilename(musicUrl)
      || (rosterDiscordAudioParts(musicUrl) && previousProfile?.music_url === musicUrl));
    let safeMusicUrl = isStoredAudioUrl ? musicUrl : parseHttpsUrl(musicUrl);
    if (discordMessageLink) {
      if (discordMessageLink.guildId !== req.staff.guild.id) {
        return res.status(400).json({ error: "Use um link de mensagem do servidor configurado." });
      }
      const attachment = await fetchDiscordAudioAttachment(req.staff.guild, discordMessageLink);
      if (!attachment) {
        return res.status(400).json({ error: "Não encontrei um anexo de áudio acessível nessa mensagem do Discord." });
      }
      safeMusicUrl = rosterDiscordAudioUrl(
        discordMessageLink.channelId,
        discordMessageLink.messageId,
        attachment.id,
      );
    }
    const uploadedCoverUrl = uploadedCover ? rosterImageUrl(uploadedCover.filename) : "";
    const uploadedBannerUrl = uploadedBanner ? rosterImageUrl(uploadedBanner.filename) : "";
    const safeMusicCover = uploadedCoverUrl
      || (rosterImageFilename(musicCover) && previousProfile?.music_cover === musicCover
        ? musicCover : parseHttpsUrl(musicCover));
    const safeBannerUrl = uploadedBannerUrl
      || (rosterImageFilename(bannerUrl) && previousProfile?.banner_url === bannerUrl
        ? bannerUrl : parseHttpsUrl(bannerUrl));
    const normalizedSocials = Array.isArray(socials) && socials.length <= 8
      ? socials.map((link) => ({
        label: typeof link?.label === "string" ? link.label.trim() : "",
        url: parseHttpsUrl(link?.url),
      }))
      : null;
    for (const imageFile of [uploadedCover, uploadedBanner].filter(Boolean)) {
      if (imageFile.size > MAX_ROSTER_IMAGE_FILE_SIZE) {
        return res.status(413).json({ error: "Cada imagem deve ter no máximo 5 MB." });
      }
      const handle = await fsPromises.open(imageFile.path, "r");
      const signature = Buffer.alloc(16);
      try {
        await handle.read(signature, 0, signature.length, 0);
      } finally {
        await handle.close();
      }
      if (!isValidRosterImage(imageFile.mimetype, imageFile.size, signature)) {
        return res.status(400).json({ error: "A capa e o banner devem ser imagens JPG, PNG ou WebP válidas." });
      }
    }
    if (uploadedAudio) {
      if (!uploadedAudio.size) return res.status(400).json({ error: "O arquivo de áudio está vazio." });
      const handle = await fsPromises.open(uploadedAudio.path, "r");
      const signature = Buffer.alloc(16);
      try {
        await handle.read(signature, 0, signature.length, 0);
      } finally {
        await handle.close();
      }
      if (!isValidRosterAudio(uploadedAudio.mimetype, uploadedAudio.size, signature)) {
        return res.status(400).json({ error: "O arquivo enviado não corresponde a um formato de áudio compatível." });
      }
    }
    if (!/^\d{17,20}$/.test(discordId) || displayName.length > 48 || roleLabel.length > 48
      || bio.length > 1500 || !Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 10_000
      || (categoryId !== null && (!Number.isSafeInteger(categoryId) || categoryId < 1))
      || (categoryId !== null && !db.prepare("SELECT 1 FROM roster_categories WHERE id = ? AND guild_id = ?")
        .get(categoryId, req.staff.guild.id))
      || safeMusicUrl === null || safeMusicCover === null || safeBannerUrl === null
      || (musicUrl && (!musicTitle || !musicArtist))
      || musicTitle.length > 100 || musicArtist.length > 100
      || !normalizedSocials || normalizedSocials.some((link) =>
        !link.label || link.label.length > 32 || !link.url)) {
      return res.status(400).json({ error: "Revise o ID Discord, os campos do perfil, os links HTTPS e as imagens enviadas." });
    }
    const exists = Boolean(previousProfile);
    if (!exists && db.prepare("SELECT COUNT(*) AS count FROM roster_members WHERE guild_id = ?")
      .get(req.staff.guild.id).count >= 100) {
      return res.status(409).json({ error: "O elenco pode ter no máximo 100 integrantes." });
    }
    const discordProfile = await getRosterDiscordProfile(req.staff.guild, discordId);
    if (!discordProfile) return res.status(404).json({ error: "Esta conta não é membro do servidor configurado." });
    const active = body.active === undefined ? true
      : body.active === true || body.active === "true" ? true
        : body.active === false || body.active === "false" ? false : null;
    if (active === null) return res.status(400).json({ error: "O estado de exibição do perfil é inválido." });
    db.prepare(`
      INSERT INTO roster_members (
        guild_id, discord_id, category_id, display_name, role_label, bio, social_links,
        music_title, music_artist, music_url, music_cover, banner_url, sort_order, is_active, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(guild_id, discord_id) DO UPDATE SET
        category_id = excluded.category_id, display_name = excluded.display_name,
        role_label = excluded.role_label, bio = excluded.bio, social_links = excluded.social_links,
        music_title = excluded.music_title, music_artist = excluded.music_artist,
        music_url = excluded.music_url, music_cover = excluded.music_cover, banner_url = excluded.banner_url,
        sort_order = excluded.sort_order, is_active = excluded.is_active,
        updated_at = datetime('now')
    `).run(req.staff.guild.id, discordId, categoryId, displayName, roleLabel, bio,
      JSON.stringify(normalizedSocials), musicTitle, musicArtist, safeMusicUrl, safeMusicCover, safeBannerUrl,
      sortOrder, active ? 1 : 0);
    keepUploadedMedia = uploadedFiles.length > 0;
    if (previousProfile?.music_url && previousProfile.music_url !== safeMusicUrl) {
      await removeUnusedRosterAudio(previousProfile.music_url);
    }
    for (const [previousUrl, nextUrl] of [
      [previousProfile?.music_cover, safeMusicCover],
      [previousProfile?.banner_url, safeBannerUrl],
    ]) {
      if (previousUrl && previousUrl !== nextUrl) await removeUnusedRosterImage(previousUrl);
    }
    recordActivity({
      guildId: req.staff.guild.id,
      actorId: req.staff.user.id,
      actorTag: req.staff.user.tag,
      targetId: discordId,
      targetTag: displayName || discordProfile.displayName,
      action: "roster_profile_updated",
      reason: `${exists ? "Perfil do elenco atualizado" : "Perfil adicionado ao elenco"}: ${displayName || discordProfile.displayName}.`,
    });
    events.emit("update", { type: "roster", memberId: discordId });
    res.status(exists ? 200 : 201).json({ ok: true });
  } finally {
    if (uploadedFiles.length && !keepUploadedMedia) {
      await removePendingFiles(uploadedFiles, "mídia do elenco");
    }
  }
}));

app.delete("/api/roster/members/:discordId", mutating, authenticateStaff("roster.manage"), asyncRoute(async (req, res) => {
  const profile = db.prepare(`
    SELECT discord_id, display_name, music_url, music_cover, banner_url
    FROM roster_members WHERE guild_id = ? AND discord_id = ?
  `).get(req.staff.guild.id, req.params.discordId);
  if (!profile) return res.status(404).json({ error: "Perfil do elenco não encontrado." });
  db.prepare("DELETE FROM roster_members WHERE guild_id = ? AND discord_id = ?")
    .run(req.staff.guild.id, profile.discord_id);
  await removeUnusedRosterAudio(profile.music_url);
  await Promise.all([
    removeUnusedRosterImage(profile.music_cover),
    removeUnusedRosterImage(profile.banner_url),
  ]);
  recordActivity({
    guildId: req.staff.guild.id,
    actorId: req.staff.user.id,
    actorTag: req.staff.user.tag,
    targetId: profile.discord_id,
    targetTag: profile.display_name || profile.discord_id,
    action: "roster_profile_deleted",
    reason: "Perfil removido do elenco público.",
  });
  events.emit("update", { type: "roster", memberId: profile.discord_id });
  res.json({ ok: true });
}));

app.get("/api/community/events", (req, res) => {
  if (!GUILD_ID) return res.status(503).json({ error: "O servidor Discord não está configurado." });
  const eventsList = db.prepare(`
    SELECT e.id, e.title, e.description, e.starts_at, e.ends_at, e.location, e.capacity,
      e.status,
      (SELECT COUNT(*) FROM community_event_rsvps r WHERE r.event_id = e.id) AS attendee_count,
      CASE WHEN ? IS NOT NULL AND EXISTS (
        SELECT 1 FROM community_event_rsvps r WHERE r.event_id = e.id AND r.user_id = ?
      ) THEN 1 ELSE 0 END AS attending
    FROM community_events e
    WHERE e.guild_id = ? AND e.status = 'scheduled'
      AND julianday(e.starts_at) >= julianday('now')
    ORDER BY e.starts_at ASC LIMIT 100
  `).all(req.session.discordId || null, req.session.discordId || null, GUILD_ID);
  res.setHeader("Cache-Control", "private, no-store");
  res.json({ events: eventsList });
});

app.get("/api/community/events/admin", authenticateStaff("settings.manage"), (req, res) => {
  const eventsList = db.prepare(`
    SELECT e.*,
      (SELECT COUNT(*) FROM community_event_rsvps r WHERE r.event_id = e.id) AS attendee_count
    FROM community_events e WHERE e.guild_id = ?
    ORDER BY CASE e.status WHEN 'scheduled' THEN 0 ELSE 1 END, e.starts_at ASC
    LIMIT 100
  `).all(req.staff.guild.id);
  res.json({ events: eventsList });
});

app.post("/api/community/events", mutating, authenticateStaff("settings.manage"), asyncRoute(async (req, res) => {
  const input = normalizeEventInput(req.body);
  let channel = null;
  if (input.channelId) {
    channel = await req.staff.guild.channels.fetch(input.channelId).catch((error) => {
      if ([10003, 50001, 50013].includes(error.code)) return null;
      throw error;
    });
    if (!channel?.isTextBased() || typeof channel.send !== "function" || channel.guildId !== req.staff.guild.id) {
      return res.status(400).json({ error: "Selecione um canal de texto deste servidor." });
    }
    if (!channel.permissionsFor(client.user)?.has(PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages)) {
      return res.status(400).json({ error: "O bot precisa de permissões de leitura e envio no canal escolhido." });
    }
  }
  const result = db.prepare(`
    INSERT INTO community_events
      (guild_id, title, description, starts_at, ends_at, location, capacity,
        announcement_channel_id, reminder_status, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(req.staff.guild.id, input.title, input.description, input.startsAt, input.endsAt,
    input.location, input.capacity, input.channelId, input.channelId ? "pending" : "none",
    req.staff.user.id);
  const id = Number(result.lastInsertRowid);
  let announcementWarning = "";
  if (channel) {
    const date = new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: "America/Sao_Paulo",
    }).format(new Date(input.startsAt));
    try {
      await channel.send({
        content: `📅 **${input.title}**\n${date}${input.location ? ` · ${input.location}` : ""}\nDetalhes e inscrições: ${PUBLIC_URL}/events`,
        allowedMentions: { parse: [] },
      });
      db.prepare(`
        UPDATE community_events SET announcement_sent_at = datetime('now'), announcement_error = NULL
        WHERE id = ? AND guild_id = ?
      `).run(id, req.staff.guild.id);
    } catch (error) {
      announcementWarning = "O evento foi criado, mas o anúncio inicial não pôde ser enviado ao Discord.";
      db.prepare("UPDATE community_events SET announcement_error = ? WHERE id = ? AND guild_id = ?")
        .run(String(error.message || error).slice(0, 1000), id, req.staff.guild.id);
      console.error(`Falha ao anunciar o evento #${id}:`, error);
    }
  }
  recordActivity({
    guildId: req.staff.guild.id,
    actorId: req.staff.user.id,
    actorTag: req.staff.user.tag,
    targetId: String(id),
    targetTag: input.title,
    action: "community_event_created",
    reason: `Evento criado para ${input.startsAt}.`,
  });
  events.emit("update", { type: "community-event", id, action: "created" });
  res.status(201).json({ id, announcementWarning });
}));

app.delete("/api/community/events/:id", mutating, authenticateStaff("settings.manage"), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "ID de evento inválido." });
  const result = db.prepare(`
    UPDATE community_events SET status = 'cancelled', reminder_status = 'none'
    WHERE id = ? AND guild_id = ? AND status = 'scheduled'
  `).run(id, req.staff.guild.id);
  if (!result.changes) return res.status(404).json({ error: "Evento agendado não encontrado." });
  recordActivity({
    guildId: req.staff.guild.id,
    actorId: req.staff.user.id,
    actorTag: req.staff.user.tag,
    targetId: String(id),
    targetTag: `Evento #${id}`,
    action: "community_event_cancelled",
    reason: "Evento da comunidade cancelado.",
  });
  events.emit("update", { type: "community-event", id, action: "cancelled" });
  res.json({ ok: true });
});

app.post("/api/community/events/:id/rsvp", mutating, authenticateGuildMember(), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: "ID de evento inválido." });
  const rsvp = setEventRsvp(db, {
    eventId: id,
    guildId: req.streamUser.guild.id,
    userId: req.streamUser.user.id,
    userTag: req.streamUser.user.tag,
  });
  events.emit("update", { type: "community-event", id, action: "rsvp" });
  res.json(rsvp);
});

app.use("/api", (_req, res) => res.status(404).json({ error: "Rota da API não encontrada." }));
app.use("/auth", (_req, res) => res.status(404).send("Rota de autenticação não encontrada."));
app.use("/internal", (_req, res) => res.status(404).json({ error: "Rota interna não encontrada." }));
app.use(express.static(path.join(__dirname, "..", "public"), {
  index: "index.html",
  maxAge: "1h",
  setHeaders(res, filePath) {
    if (/\.(?:html|js)$/.test(filePath)) res.setHeader("Cache-Control", "no-cache");
  },
}));
app.get("/invite/:code", (_req, res) => res.sendFile(path.join(__dirname, "..", "public", "comunicacao.html")));
app.get("/appeal", (_req, res) => res.sendFile(path.join(__dirname, "..", "public", "appeal.html")));
app.get("/report", (_req, res) => res.sendFile(path.join(__dirname, "..", "public", "report.html")));
app.get("/ticket", (_req, res) => res.sendFile(path.join(__dirname, "..", "public", "ticket.html")));
app.get("/elenco", (_req, res) => res.sendFile(path.join(__dirname, "..", "public", "elenco.html")));
app.get("/events", (_req, res) => res.sendFile(path.join(__dirname, "..", "public", "events.html")));
app.get("/comunicacao", (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "comunicacao.html"));
});
app.get("/{*path}", (_req, res) => res.sendFile(path.join(__dirname, "..", "public", "index.html")));
app.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  apiError(res, error);
});

setInterval(() => {
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(Date.now());
}, 60 * 60 * 1000).unref();
async function purgeExpiredTicketData() {
  const expired = db.prepare(`
    SELECT ticket_id FROM ticket_transcripts WHERE expires_at <= datetime('now')
  `).all();
  for (const { ticket_id: ticketId } of expired) {
    const attachments = db.prepare(`
      SELECT a.storage_name FROM ticket_attachments a
      WHERE a.ticket_id = ? AND NOT EXISTS (
        SELECT 1 FROM ticket_messages m WHERE m.ticket_id = a.ticket_id AND m.id = a.message_id
      )
    `).all(ticketId);
    for (const { storage_name: storageName } of attachments) {
      if (!/^[\da-f-]{36}$/i.test(storageName)) {
        throw new Error(`Nome de armazenamento inválido para anexo do ticket ${ticketId}.`);
      }
      try {
        await fsPromises.unlink(path.join(TICKET_ATTACHMENT_DIRECTORY, storageName));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
  }
  db.transaction(() => {
    for (const { ticket_id: ticketId } of expired) {
      db.prepare(`
        DELETE FROM ticket_attachments
        WHERE ticket_id = ? AND NOT EXISTS (
          SELECT 1 FROM ticket_messages m WHERE m.ticket_id = ticket_attachments.ticket_id
            AND m.id = ticket_attachments.message_id
        )
      `).run(ticketId);
      db.prepare("DELETE FROM ticket_message_actors WHERE ticket_id = ?").run(ticketId);
      db.prepare("DELETE FROM ticket_transcripts WHERE ticket_id = ?").run(ticketId);
    }
  })();
}
void purgeExpiredTicketData().catch((error) => console.error("Falha ao remover dados expirados dos tickets:", error));
setInterval(() => {
  void purgeExpiredTicketData().catch((error) => console.error("Falha ao remover dados expirados dos tickets:", error));
}, 60 * 60 * 1000).unref();
setInterval(() => {
  for (const [userId, entry] of verifiedMembers) {
    if (entry.expiresAt <= Date.now()) verifiedMembers.delete(userId);
  }
}, 60 * 1000).unref();

const httpServer = http.createServer(app);
const streamSockets = new Set();

function broadcastStream(roomId, payload, except = null) {
  for (const socket of streamSockets) {
    if (socket.readyState === WebSocket.OPEN && socket.roomId === roomId && socket !== except) {
      socket.send(JSON.stringify(payload));
    }
  }
}

function handleStreamSocketMessage(socket, raw) {
  let message;
  try {
    message = JSON.parse(raw.toString());
  } catch {
    return;
  }
  if (!message || typeof message !== "object" || Array.isArray(message)) return;
  if (message.type === "join") {
    const roomId = typeof message.roomId === "string" ? message.roomId : "";
    const room = db.prepare("SELECT * FROM stream_rooms WHERE id = ? AND guild_id = ? AND status = 'active'")
      .get(roomId, socket.guildId);
    const member = room ? db.prepare(
      "SELECT role, can_publish FROM stream_members WHERE room_id = ? AND user_id = ? AND left_at IS NULL",
    ).get(room.id, socket.userId) : null;
    if (!room || !member || !streamSettings(db, socket.guildId).enabled) {
      socket.send(JSON.stringify({ type: "error", message: "Você não pode entrar nesta sala." }));
      return;
    }
    if (socket.roomId && socket.roomId !== room.id) {
      socket.send(JSON.stringify({ type: "error", message: "Este canal já está conectado a outra sala." }));
      return;
    }
    socket.roomId = room.id;
    socket.memberRole = member.role;
    socket.canPublish = Boolean(member.can_publish);
    broadcastStream(room.id, {
      type: "presence",
      participants: roomParticipants(db, room.id),
      broadcasterId: room.broadcaster_id,
    });
    return;
  }
  if (!socket.roomId) return;
  if (!streamSettings(db, socket.guildId).enabled) {
    socket.send(JSON.stringify({ type: "error", message: "O sistema de transmissões foi desativado." }));
    socket.close(4003, "Transmissões desativadas");
    return;
  }
  const activeRoom = db.prepare("SELECT broadcaster_id FROM stream_rooms WHERE id = ? AND guild_id = ? AND status = 'active'")
    .get(socket.roomId, socket.guildId);
  const activeMember = db.prepare("SELECT can_publish FROM stream_members WHERE room_id = ? AND user_id = ? AND left_at IS NULL")
    .get(socket.roomId, socket.userId);
  if (!activeRoom || !activeMember) {
    socket.send(JSON.stringify({ type: "error", message: "Sua conexão com esta sala não está mais ativa." }));
    socket.close(4004, "Acesso à sala encerrado");
    return;
  }
  if (message.type === "chat") {
    const text = typeof message.text === "string" ? message.text.trim().slice(0, 1000) : "";
    if (!text) return;
    const result = db.prepare("INSERT INTO stream_messages (room_id, user_id, user_tag, is_guest, message) VALUES (?, ?, ?, ?, ?)")
      .run(socket.roomId, socket.userId, socket.userTag, socket.isGuest ? 1 : 0, text);
    const saved = db.prepare("SELECT id, user_id, user_tag, is_guest, message, created_at FROM stream_messages WHERE id = ?")
      .get(result.lastInsertRowid);
    broadcastStream(socket.roomId, { type: "chat", message: saved });
    return;
  }
  if (message.type === "broadcast-start") {
    if (!activeMember.can_publish) {
      socket.send(JSON.stringify({ type: "error", message: "Você não pode transmitir nesta sala." }));
      return;
    }
    if (activeRoom.broadcaster_id && activeRoom.broadcaster_id !== socket.userId) {
      socket.send(JSON.stringify({ type: "error", message: "Já existe alguém transmitindo nesta sala." }));
      return;
    }
    db.prepare("UPDATE stream_rooms SET broadcaster_id = ? WHERE id = ?").run(socket.userId, socket.roomId);
    recordStreamEvent(db, {
      guildId: socket.guildId, roomId: socket.roomId, actorId: socket.userId,
      actorTag: socket.userTag, action: "broadcast_started",
    });
    broadcastStream(socket.roomId, { type: "broadcast-start", broadcasterId: socket.userId, broadcasterTag: socket.userTag });
    return;
  }
  if (message.type === "broadcast-stop") {
    if (activeRoom.broadcaster_id === socket.userId) {
      db.prepare("UPDATE stream_rooms SET broadcaster_id = NULL WHERE id = ?").run(socket.roomId);
      broadcastStream(socket.roomId, { type: "broadcast-stop", broadcasterId: socket.userId });
    }
    return;
  }
  if (["offer", "answer", "ice"].includes(message.type) && typeof message.targetId === "string"
    && message.payload && JSON.stringify(message.payload).length <= 12 * 1024) {
    for (const target of streamSockets) {
      if (target.readyState === WebSocket.OPEN && target.roomId === socket.roomId && target.userId === message.targetId
        && db.prepare("SELECT 1 FROM stream_members WHERE room_id = ? AND user_id = ? AND left_at IS NULL")
          .get(socket.roomId, target.userId)) {
        target.send(JSON.stringify({ type: message.type, fromId: socket.userId, payload: message.payload }));
      }
    }
  }
}

const streamWebSocketServer = new WebSocketServer({ server: httpServer, path: "/ws/streams", maxPayload: 16 * 1024 });
streamWebSocketServer.on("connection", async (socket, request) => {
  socket.isAlive = true;
  socket.on("pong", () => { socket.isAlive = true; });
  let trustedOrigin;
  try {
    trustedOrigin = new URL(PUBLIC_URL).origin;
  } catch {
    socket.close(4003, "Origem indisponível");
    return;
  }
  if (request.headers.origin !== trustedOrigin) {
    socket.close(4003, "Origem não autorizada");
    return;
  }
  const pendingMessages = [];
  let authorized = false;
  socket.on("message", (raw) => {
    if (authorized) {
      handleStreamSocketMessage(socket, raw);
      return;
    }
    if (pendingMessages.length >= 10) {
      socket.close(4008, "Muitas mensagens pendentes");
      return;
    }
    pendingMessages.push(raw);
  });

  try {
    const cookies = Object.fromEntries((request.headers.cookie || "").split(";").filter(Boolean).map((part) => {
      const index = part.indexOf("=");
      return [part.slice(0, index).trim(), part.slice(index + 1).trim()];
    }));
    const sessionId = validSessionCookie(cookies[COOKIE_NAME]);
    const stored = sessionId
      ? db.prepare("SELECT data FROM sessions WHERE sid = ? AND expires_at > ?").get(sessionId, Date.now())
      : null;
    if (!stored) {
      socket.close(4001, "Sessão inválida");
      return;
    }
    const session = JSON.parse(stored.data);
    if (session.discordId) {
      if (!client.isReady()) {
        socket.close(4003, "Acesso indisponível");
        return;
      }
      const guild = await client.guilds.fetch(GUILD_ID);
      const member = await fetchVerifiedMember(guild, session.discordId);
      socket.guildId = guild.id;
      socket.userId = member.id;
      socket.userTag = member.user.tag;
      socket.isGuest = false;
    } else if (session.guestId && session.guestTag && GUILD_ID) {
      socket.guildId = GUILD_ID;
      socket.userId = session.guestId;
      socket.userTag = session.guestTag;
      socket.isGuest = true;
    } else {
      socket.close(4003, "Acesso indisponível");
      return;
    }
    if (socket.readyState !== WebSocket.OPEN) return;
    streamSockets.add(socket);
    authorized = true;
    for (const raw of pendingMessages.splice(0)) handleStreamSocketMessage(socket, raw);
  } catch (error) {
    socket.close(4003, "Não foi possível validar a sessão");
    return;
  }

  socket.on("close", () => {
    const roomId = socket.roomId;
    streamSockets.delete(socket);
    if (!roomId) return;
    const stillConnected = Array.from(streamSockets).some((other) =>
      other.readyState === WebSocket.OPEN && other.roomId === roomId && other.userId === socket.userId);
    if (!stillConnected) {
      db.prepare("UPDATE stream_members SET left_at = datetime('now') WHERE room_id = ? AND user_id = ? AND left_at IS NULL")
        .run(roomId, socket.userId);
      const room = db.prepare("SELECT broadcaster_id FROM stream_rooms WHERE id = ? AND status = 'active'").get(roomId);
      if (room?.broadcaster_id === socket.userId) {
        db.prepare("UPDATE stream_rooms SET broadcaster_id = NULL WHERE id = ?").run(roomId);
        broadcastStream(roomId, { type: "broadcast-stop", broadcasterId: socket.userId });
      }
    }
    broadcastStream(roomId, { type: "presence", participants: roomParticipants(db, roomId) });
    events.emit("update", { type: "streams" });
  });
});

const streamHeartbeat = setInterval(() => {
  for (const socket of streamSockets) {
    if (!socket.isAlive) {
      socket.terminate();
      continue;
    }
    socket.isAlive = false;
    socket.ping();
  }
}, 30_000);
streamHeartbeat.unref();

httpServer.listen(PORT, () => {
  console.log(`Painel de moderação disponível em ${PUBLIC_URL}`);
  if (!isDiscordConfigured()) console.warn("Configure as variáveis Discord e SESSION_SECRET para habilitar o login.");
});
