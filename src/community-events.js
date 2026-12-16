function invalidEvent(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function normalizeEventInput(input, now = Date.now()) {
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  const description = typeof input?.description === "string" ? input.description.trim() : "";
  const location = typeof input?.location === "string" ? input.location.trim() : "";
  const start = typeof input?.startsAt === "string" ? new Date(input.startsAt) : null;
  const end = typeof input?.endsAt === "string" && input.endsAt ? new Date(input.endsAt) : null;
  const rawCapacity = input?.capacity;
  const capacity = rawCapacity === "" || rawCapacity === null || rawCapacity === undefined
    ? null : Number(rawCapacity);
  const channelId = typeof input?.channelId === "string" ? input.channelId.trim() : "";

  if (title.length < 3 || title.length > 100 || description.length > 3000
    || location.length > 120 || !start || !Number.isFinite(start.getTime())
    || start.getTime() < now + 60_000 || start.getTime() > now + 180 * 24 * 60 * 60 * 1000
    || (end && (!Number.isFinite(end.getTime()) || end.getTime() <= start.getTime()))
    || (capacity !== null && (!Number.isInteger(capacity) || capacity < 2 || capacity > 500))
    || (channelId && !/^\d{17,20}$/.test(channelId))) {
    throw invalidEvent("Informe título, horário futuro, local, capacidade e canal válidos.");
  }

  return {
    title,
    description,
    location,
    startsAt: start.toISOString(),
    endsAt: end ? end.toISOString() : null,
    capacity,
    channelId: channelId || null,
  };
}

function setEventRsvp(db, { eventId, guildId, userId, userTag, now = Date.now() }) {
  const update = db.transaction(() => {
    const event = db.prepare(`
      SELECT id, status, starts_at, capacity FROM community_events
      WHERE id = ? AND guild_id = ?
    `).get(eventId, guildId);
    if (!event) throw invalidEvent("Evento não encontrado.", 404);
    if (event.status !== "scheduled" || new Date(event.starts_at).getTime() <= now) {
      throw invalidEvent("As inscrições para este evento estão encerradas.", 409);
    }

    const existing = db.prepare(`
      SELECT 1 FROM community_event_rsvps WHERE event_id = ? AND user_id = ?
    `).get(event.id, userId);
    if (existing) {
      db.prepare("DELETE FROM community_event_rsvps WHERE event_id = ? AND user_id = ?")
        .run(event.id, userId);
      return { attending: false, count: db.prepare(
        "SELECT COUNT(*) AS count FROM community_event_rsvps WHERE event_id = ?",
      ).get(event.id).count };
    }

    const count = db.prepare(
      "SELECT COUNT(*) AS count FROM community_event_rsvps WHERE event_id = ?",
    ).get(event.id).count;
    if (event.capacity !== null && count >= event.capacity) {
      throw invalidEvent("As vagas deste evento foram preenchidas.", 409);
    }
    db.prepare(`
      INSERT INTO community_event_rsvps (event_id, guild_id, user_id, user_tag)
      VALUES (?, ?, ?, ?)
    `).run(event.id, guildId, userId, userTag);
    return { attending: true, count: count + 1 };
  });
  return update();
}

function claimDueEventReminders(db, guildId, now = new Date(), limit = 20) {
  const start = new Date(now);
  const cutoff = new Date(start.getTime() + 60 * 60_000);
  const claim = db.transaction(() => {
    const due = db.prepare(`
      SELECT id, title, starts_at, location, announcement_channel_id
      FROM community_events
      WHERE guild_id = ? AND status = 'scheduled' AND reminder_status = 'pending'
        AND announcement_channel_id IS NOT NULL
        AND julianday(starts_at) > julianday(?)
        AND julianday(starts_at) <= julianday(?)
      ORDER BY starts_at, id LIMIT ?
    `).all(guildId, start.toISOString(), cutoff.toISOString(), limit);
    const update = db.prepare(`
      UPDATE community_events SET reminder_status = 'sending'
      WHERE id = ? AND guild_id = ? AND reminder_status = 'pending'
    `);
    return due.filter((event) => update.run(event.id, guildId).changes === 1);
  });
  return claim();
}

module.exports = { claimDueEventReminders, normalizeEventInput, setEventRsvp };
