import test from "node:test";
import assert from "node:assert/strict";

const events = await import("../multiplayerEvents.js");

function requireEventHelper(name) {
  const fn = events?.[name];
  assert.equal(typeof fn, "function", `${name} must be exported`);
  return fn;
}

function noise(overrides = {}) {
  return {
    level: "backrooms",
    x: 12,
    z: -8,
    timeMs: 1000,
    intensity: 0.6,
    running: false,
    crouched: false,
    kind: "footstep",
    ...overrides,
  };
}

test("rejectsMalformedOrWrongLevelNoise", () => {
  const normalizePlayerNoiseEvent = requireEventHelper("normalizePlayerNoiseEvent");
  assert.equal(normalizePlayerNoiseEvent(null, "backrooms"), null);
  assert.equal(normalizePlayerNoiseEvent(noise({ x: "12" }), "backrooms"), null);
  assert.equal(normalizePlayerNoiseEvent(noise({ level: "house" }), "backrooms"), null);
  assert.equal(normalizePlayerNoiseEvent(noise({ kind: "unknown" }), "backrooms"), null);
  assert.equal(normalizePlayerNoiseEvent(noise({ timeMs: Infinity }), "backrooms"), null);
});

test("clampsNoiseFieldsToAllowedRanges", () => {
  const normalizePlayerNoiseEvent = requireEventHelper("normalizePlayerNoiseEvent");
  const loud = normalizePlayerNoiseEvent(noise({ intensity: 4, running: true }), "backrooms");
  const quiet = normalizePlayerNoiseEvent(noise({ intensity: -2, crouched: true }), "backrooms");
  assert.equal(loud?.intensity, 1);
  assert.equal(loud?.running, true);
  assert.equal(quiet?.intensity, 0);
  assert.equal(quiet?.crouched, true);
});

test("rejectsDuplicateOrOlderSenderSequence", () => {
  const RemoteEventGate = events?.RemoteEventGate;
  assert.equal(typeof RemoteEventGate, "function", "RemoteEventGate must be exported");
  const gate = new RemoteEventGate({ minIntervalMs: 0, maxEventsPerWindow: 20 });
  assert.equal(gate.accept("guest", 4, 100), true);
  assert.equal(gate.accept("guest", 4, 200), false);
  assert.equal(gate.accept("guest", 3, 300), false);
  assert.equal(gate.accept("guest", 5, 400), true);
});

test("rateLimitsNoisePerSender", () => {
  const RemoteEventGate = events?.RemoteEventGate;
  assert.equal(typeof RemoteEventGate, "function", "RemoteEventGate must be exported");
  const gate = new RemoteEventGate({ minIntervalMs: 80, maxEventsPerWindow: 2, windowMs: 1000 });
  assert.equal(gate.accept("guest", 1, 0), true);
  assert.equal(gate.accept("guest", 2, 100), true);
  assert.equal(gate.accept("guest", 3, 200), false);
  assert.equal(gate.accept("guest", 4, 1100), true);
});

test("clampsNoisePositionToLatestPlayerSnapshot", () => {
  const clampNoisePosition = requireEventHelper("clampNoisePosition");
  const result = clampNoisePosition(noise({ x: 100, z: -8 }), {
    id: "guest",
    level: "backrooms",
    x: 10,
    z: -8,
    validPosition: true,
  }, 6);
  assert.equal(Math.hypot(result.x - 10, result.z + 8), 6);
  assert.equal(clampNoisePosition(noise(), {
    id: "guest",
    level: "house",
    x: 10,
    z: -8,
    validPosition: true,
  }, 6), null);
});

test("acceptsCatchOnlyForCurrentAuthorityAndEligibleTarget", () => {
  const normalizeSpiderCatchEvent = requireEventHelper("normalizeSpiderCatchEvent");
  const payload = {
    schemaVersion: 1,
    encounterId: "host:catch:12",
    targetId: "guest",
    startPose: {
      player: { x: 14, y: 1.6, z: -3, yaw: 0.4, pitch: -0.1, crouched: false, flashlight: true },
      spider: { x: 13, y: 0.08, z: -3, yaw: 1.2 },
    },
  };
  const normalized = normalizeSpiderCatchEvent(payload, {
    senderId: "host",
    authorityId: "host",
    eligibleTargetIds: ["guest"],
  });
  assert.equal(normalized?.targetId, "guest");
  assert.equal(normalizeSpiderCatchEvent(payload, {
    senderId: "guest",
    authorityId: "host",
    eligibleTargetIds: ["guest"],
  }), null);
  assert.equal(normalizeSpiderCatchEvent(payload, {
    senderId: "host",
    authorityId: "host",
    eligibleTargetIds: [],
  }), null);
});

test("rejectsDuplicateCatchEvent", () => {
  const SpiderCatchGate = events?.SpiderCatchGate;
  assert.equal(typeof SpiderCatchGate, "function", "SpiderCatchGate must be exported");
  const gate = new SpiderCatchGate();
  const event = { encounterId: "host:catch:12", targetId: "guest" };
  assert.equal(gate.accept(event), true);
  assert.equal(gate.accept(event), false);
  assert.equal(gate.accept({ ...event, targetId: "other" }), false);
});
