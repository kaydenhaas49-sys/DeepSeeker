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

export function serializeGameLevel(value) {
  return normalizeGameLevel(value);
}

export function normalizeRemoteGameLevel(value) {
  if (value === undefined) return "backrooms";
  return normalizeGameLevel(value);
}

export function getFreshPlayerSnapshots(records, nowMs, maxAgeMs = 3500) {
  if (!Number.isFinite(nowMs) || !Number.isFinite(maxAgeMs) || maxAgeMs < 0) {
    return Object.freeze([]);
  }

  const snapshots = [];
  for (const record of records || []) {
    if (!record || !normalizeId(record.id)) continue;
    if (record.active !== true || record.caught === true) continue;
    if (record.validPosition !== true) continue;
    if (typeof record.x !== "number" || !Number.isFinite(record.x)) continue;
    if (typeof record.z !== "number" || !Number.isFinite(record.z)) continue;

    const receivedAtMs = record.receivedAtMs;
    if (
      typeof receivedAtMs !== "number" ||
      !Number.isFinite(receivedAtMs) ||
      receivedAtMs < 0 ||
      receivedAtMs > nowMs ||
      nowMs - receivedAtMs > maxAgeMs
    ) continue;

    const level = normalizeRemoteGameLevel(record.level);
    if (!level) continue;

    snapshots.push(Object.freeze({
      ...record,
      id: normalizeId(record.id),
      level,
      receivedAtMs,
    }));
  }

  return Object.freeze(snapshots);
}

export function getClosestEligibleTeammatePosition(snapshots, localId, x, z) {
  const local=normalizeId(localId);
  if(!Number.isFinite(x)||!Number.isFinite(z))return null;
  let closest=null;
  let closestDistance=Infinity;
  for(const player of snapshots||[]){
    if(!player||normalizeId(player.id)===local||player.active!==true||player.caught===true||
       player.validPosition!==true||normalizeGameLevel(player.level)!=="backrooms"||
       !Number.isFinite(player.x)||!Number.isFinite(player.z))continue;
    const dx=player.x-x,dz=player.z-z;
    const distance=dx*dx+dz*dz;
    if(distance<closestDistance){
      closestDistance=distance;
      closest=Object.freeze({x:player.x,z:player.z});
    }
  }
  return closest;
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

  return Array.from(connected).sort((a, b) => a < b ? -1 : a > b ? 1 : 0)[0] || null;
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
