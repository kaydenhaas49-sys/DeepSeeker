import { normalizeGameLevel } from "./multiplayerPolicy.js";

const NOISE_KINDS = new Set(["footstep", "interaction"]);

function normalizeSenderId(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  const senderId = String(value).trim();
  return senderId || null;
}

function finiteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

export function normalizePlayerNoiseEvent(payload, expectedLevel) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const level = normalizeGameLevel(expectedLevel);
  const eventLevel = normalizeGameLevel(payload.level);
  if (!level || eventLevel !== level) return null;
  if (!finiteNumber(payload.x) || !finiteNumber(payload.z)) return null;
  if (!finiteNumber(payload.timeMs) || payload.timeMs < 0) return null;
  if (!finiteNumber(payload.intensity)) return null;
  if (typeof payload.running !== "boolean" || typeof payload.crouched !== "boolean") return null;
  if (!NOISE_KINDS.has(payload.kind)) return null;

  return Object.freeze({
    x: payload.x,
    z: payload.z,
    level,
    timeMs: payload.timeMs,
    intensity: Math.max(0, Math.min(1, payload.intensity)),
    running: payload.running,
    crouched: payload.crouched,
    kind: payload.kind,
  });
}

export function clampNoisePosition(noise, playerSnapshot, maxDistance = 6) {
  if (!noise || !playerSnapshot || !finiteNumber(maxDistance) || maxDistance <= 0) return null;
  if (playerSnapshot.validPosition !== true) return null;
  if (!finiteNumber(playerSnapshot.x) || !finiteNumber(playerSnapshot.z)) return null;
  const playerLevel = normalizeGameLevel(playerSnapshot.level);
  const noiseLevel = normalizeGameLevel(noise.level);
  if (!playerLevel || playerLevel !== noiseLevel) return null;
  if (!finiteNumber(noise.x) || !finiteNumber(noise.z)) return null;

  const dx = noise.x - playerSnapshot.x;
  const dz = noise.z - playerSnapshot.z;
  const distance = Math.hypot(dx, dz);
  if (!Number.isFinite(distance)) return null;
  if (distance <= maxDistance) return noise;

  const scale = maxDistance / distance;
  return Object.freeze({
    ...noise,
    x: playerSnapshot.x + dx * scale,
    z: playerSnapshot.z + dz * scale,
  });
}

export class RemoteEventGate {
  constructor({ minIntervalMs = 80, maxEventsPerWindow = 12, windowMs = 1000 } = {}) {
    this.minIntervalMs = finiteNumber(minIntervalMs) ? Math.max(0, minIntervalMs) : 80;
    this.maxEventsPerWindow = Number.isInteger(maxEventsPerWindow)
      ? Math.max(1, maxEventsPerWindow)
      : 12;
    this.windowMs = finiteNumber(windowMs) ? Math.max(1, windowMs) : 1000;
    this.senders = new Map();
  }

  accept(senderId, sequence, nowMs) {
    const sender = normalizeSenderId(senderId);
    if (!sender || !Number.isSafeInteger(sequence) || sequence <= 0 || !finiteNumber(nowMs) || nowMs < 0) {
      return false;
    }

    let state = this.senders.get(sender);
    if (!state) {
      state = { lastSequence: 0, windowStartMs: nowMs, count: 0, lastAcceptedAtMs: null };
      this.senders.set(sender, state);
    }
    if (sequence <= state.lastSequence) return false;
    state.lastSequence = sequence;

    if (state.lastAcceptedAtMs !== null && nowMs < state.lastAcceptedAtMs) return false;
    if (nowMs - state.windowStartMs >= this.windowMs) {
      state.windowStartMs = nowMs;
      state.count = 0;
    }

    if (state.count >= this.maxEventsPerWindow) return false;
    if (state.lastAcceptedAtMs !== null && nowMs - state.lastAcceptedAtMs < this.minIntervalMs) {
      return false;
    }

    state.count += 1;
    state.lastAcceptedAtMs = nowMs;
    return true;
  }

  clear(senderId) {
    if (senderId === undefined) {
      this.senders.clear();
      return;
    }
    const sender = normalizeSenderId(senderId);
    if (sender) this.senders.delete(sender);
  }
}
