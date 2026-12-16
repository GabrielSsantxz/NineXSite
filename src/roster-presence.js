function rosterActivity(presence) {
  const activities = Array.isArray(presence?.activities) ? presence.activities : [];
  const selected = activities.find((activity) => activity.type !== 4)
    || activities.find((activity) => activity.type === 4 && typeof activity.state === "string" && activity.state.trim());
  if (!selected) return null;

  const isCustomStatus = selected.type === 4;
  const text = (value) => typeof value === "string" ? value.trim().slice(0, 128) : "";
  const name = isCustomStatus ? "Custom Status" : text(selected.name);
  const details = text(isCustomStatus ? selected.state : selected.details);
  const state = isCustomStatus ? "" : text(selected.state);
  if (!name && !details && !state) return null;

  const rawStart = selected.timestamps?.start;
  const startedAt = rawStart instanceof Date ? rawStart.getTime() : rawStart;
  return {
    type: Number.isInteger(selected.type) ? selected.type : null,
    name,
    details,
    state,
    startedAt: Number.isSafeInteger(startedAt) && startedAt > 0 && startedAt <= Date.now()
      ? startedAt
      : null,
  };
}

module.exports = { rosterActivity };
