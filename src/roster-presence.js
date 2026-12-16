const activityImageHosts = new Set([
  "cdn.discordapp.com",
  "media.discordapp.net",
  "i.scdn.co",
  "i.ytimg.com",
  "static-cdn.jtvnw.net",
]);

function activityImageUrl(assets, method) {
  if (typeof assets?.[method] !== "function") return null;
  const rawUrl = assets[method]({ extension: "png", size: 128 });
  if (typeof rawUrl !== "string" || rawUrl.length > 2048) return null;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" || url.username || url.password || !activityImageHosts.has(url.hostname)) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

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
  const largeImageUrl = activityImageUrl(selected.assets, "largeImageURL");
  const smallImageUrl = activityImageUrl(selected.assets, "smallImageURL");
  return {
    type: Number.isInteger(selected.type) ? selected.type : null,
    name,
    details,
    state,
    imageUrl: largeImageUrl || smallImageUrl,
    smallImageUrl: largeImageUrl ? smallImageUrl : null,
    startedAt: Number.isSafeInteger(startedAt) && startedAt > 0 && startedAt <= Date.now()
      ? startedAt
      : null,
  };
}

module.exports = { rosterActivity };
