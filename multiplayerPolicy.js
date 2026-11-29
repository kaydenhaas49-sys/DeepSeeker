const GAME_LEVELS = new Set(["backrooms", "house", "poolrooms"]);

function normalizeId(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  const id = String(value).trim();
  return id || null;
}

export function normalizeGameLevel(value) {
  if (typeof value !== "string") return null;
  const level = value.trim().toLowerCase();
  if (level === "apartment") return "house";
  return GAME_LEVELS.has(level) ? level : null;
}

export function selectConnectedAuthority(joinOrder, connectedIds) {
  const connected = new Set(
    Array.from(connectedIds || [])
      .map(normalizeId)
      .filter(Boolean)
  );

  for (const id of joinOrder || []) {
    const normalized = normalizeId(id);
    if (!normalized) continue;
    if (connected.has(normalized)) return normalized;
  }

  for (const id of connected) return id;
  return null;
}

export function isLocalWorldAuthority({
  solo = false,
  multiplayerConfigured = false,
  socketOpen = false,
  localId = null,
  authorityId = null,
} = {}) {
  if (!multiplayerConfigured) return solo === true;
  if (!socketOpen) {
    return false;
  }
  const local = normalizeId(localId);
  const authority = normalizeId(authorityId);
  return Boolean(local && authority && local === authority);
}

function finiteNonNegative(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function compareTargets(a, b) {
  if (a.distance !== b.distance) return a.distance - b.distance;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function selectSpiderTarget(candidates, currentId, options = {}) {
  const level = normalizeGameLevel(options.level);
  if (!level) return null;

  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : 0;
  const soundMemorySeconds = finiteNonNegative(options.soundMemorySeconds)
    ? Number(options.soundMemorySeconds)
    : 6;
  const currentTargetHoldSeconds = finiteNonNegative(options.currentTargetHoldSeconds)
    ? Number(options.currentTargetHoldSeconds)
    : 1.25;
  const switchMargin = finiteNonNegative(options.switchMargin)
    ? Number(options.switchMargin)
    : 2;
  const selectedId = normalizeId(currentId);

  const eligible = Array.from(candidates || []).filter(candidate => {
    if (!candidate || !normalizeId(candidate.id)) return false;
    if (candidate.active !== true || candidate.fresh !== true || candidate.caught === true) return false;
    if (normalizeGameLevel(candidate.level) !== level) return false;
    if (typeof candidate.x !== "number" || !Number.isFinite(candidate.x)) return false;
    if (typeof candidate.z !== "number" || !Number.isFinite(candidate.z)) return false;
    return finiteNonNegative(candidate.distance);
  }).map(candidate => ({
    candidate,
    id: normalizeId(candidate.id),
    distance: candidate.distance,
  }));

  const current = eligible.find(entry => entry.id === selectedId) || null;
  const visible = eligible.filter(entry => entry.candidate.visible === true).sort(compareTargets);

  if (visible.length) {
    const best = visible[0];
    if (current?.candidate.visible === true) {
      const challenger = visible.find(entry => entry.id !== selectedId);
      if (!challenger || challenger.distance + switchMargin >= current.distance) {
        return current.candidate;
      }
      return challenger.candidate;
    }
    return best.candidate;
  }

  const recentNoise = eligible.filter(entry => {
    const heardAt = entry.candidate.heardAt;
    return typeof heardAt === "number" && Number.isFinite(heardAt) && heardAt <= now && now - heardAt <= soundMemorySeconds;
  }).sort((a, b) => {
    const heardDifference = b.candidate.heardAt - a.candidate.heardAt;
    return heardDifference || compareTargets(a, b);
  });
  if (recentNoise.length) return recentNoise[0].candidate;

  if (current) {
    const lastSeenAt = current.candidate.lastSeenAt;
    if (
      typeof lastSeenAt === "number" &&
      Number.isFinite(lastSeenAt) &&
      lastSeenAt <= now &&
      now - lastSeenAt <= currentTargetHoldSeconds
    ) {
      return current.candidate;
    }
  }

  return null;
}
