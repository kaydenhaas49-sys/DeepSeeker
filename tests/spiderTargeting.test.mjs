import test from "node:test";
import assert from "node:assert/strict";

const policy = await import("../multiplayerPolicy.js");

function requirePolicy(name) {
  const fn = policy?.[name];
  assert.equal(typeof fn, "function", `${name} must be exported`);
  return fn;
}

function candidate(id, overrides = {}) {
  return {
    id,
    level: "backrooms",
    x: 0,
    z: 0,
    distance: 5,
    visible: false,
    caught: false,
    active: true,
    fresh: true,
    heardAt: -Infinity,
    lastSeenAt: -Infinity,
    ...overrides,
  };
}

const options = { level: "backrooms", now: 10, soundMemorySeconds: 3, switchMargin: 2, currentTargetHoldSeconds: 1.25 };

test("rejectsIneligibleSpiderTargets", () => {
  const selectSpiderTarget = requirePolicy("selectSpiderTarget");
  const selected = selectSpiderTarget([
    candidate("wrong-level", { level: "house", visible: true }),
    candidate("caught", { caught: true, visible: true }),
    candidate("inactive", { active: false, visible: true }),
    candidate("stale", { fresh: false, visible: true }),
    candidate("bad-coordinate", { x: NaN, visible: true }),
    candidate("unknown-level", { level: "void", visible: true }),
  ], null, options);
  assert.equal(selected, null);
});

test("rejectsNonNumericDistance", () => {
  const selectSpiderTarget = requirePolicy("selectSpiderTarget");
  assert.equal(selectSpiderTarget([
    candidate("bad-distance", { distance: null, visible: true }),
  ], null, options), null);
});

test("rejectsBlankTargetIds", () => {
  const selectSpiderTarget = requirePolicy("selectSpiderTarget");
  assert.equal(selectSpiderTarget([
    candidate(" ", { visible: true }),
  ], null, options), null);
});

test("prefersVisibleEligibleTarget", () => {
  const selectSpiderTarget = requirePolicy("selectSpiderTarget");
  const selected = selectSpiderTarget([
    candidate("heard", { distance: 1, heardAt: 9.9 }),
    candidate("visible", { distance: 8, visible: true }),
  ], null, options);
  assert.equal(selected?.id, "visible");
});

test("usesRecentNoiseWhenNoTargetIsVisible", () => {
  const selectSpiderTarget = requirePolicy("selectSpiderTarget");
  const selected = selectSpiderTarget([
    candidate("old-noise", { heardAt: 6 }),
    candidate("recent-noise", { heardAt: 8 }),
  ], null, options);
  assert.equal(selected?.id, "recent-noise");
});

test("keepsCurrentTargetUntilSwitchMarginIsExceeded", () => {
  const selectSpiderTarget = requirePolicy("selectSpiderTarget");
  const current = candidate("host", { distance: 10, visible: true });
  const slightlyCloser = candidate("guest", { distance: 8.5, visible: true });
  assert.equal(selectSpiderTarget([current, slightlyCloser], "host", options)?.id, "host");

  const clearlyCloser = candidate("guest", { distance: 7.9, visible: true });
  assert.equal(selectSpiderTarget([current, clearlyCloser], "host", options)?.id, "guest");
});

test("retainsRecentlySeenCurrentTargetWhenNoFreshPerceptionExists", () => {
  const selectSpiderTarget = requirePolicy("selectSpiderTarget");
  const selected = selectSpiderTarget([
    candidate("host", { lastSeenAt: 9.5 }),
  ], "host", options);
  assert.equal(selected?.id, "host");
});

test("breaksEqualTargetScoresById", () => {
  const selectSpiderTarget = requirePolicy("selectSpiderTarget");
  const selected = selectSpiderTarget([
    candidate("guest-z", { distance: 4, visible: true }),
    candidate("guest-a", { distance: 4, visible: true }),
  ], null, options);
  assert.equal(selected?.id, "guest-a");
});

test("selectsGuestWhenHostIsIneligible", () => {
  const selectSpiderTarget = requirePolicy("selectSpiderTarget");
  const selected = selectSpiderTarget([
    candidate("host", { caught: true, distance: 1, visible: true }),
    candidate("guest", { distance: 6, visible: true }),
  ], null, options);
  assert.equal(selected?.id, "guest");
});
