import test from "node:test";
import assert from "node:assert/strict";

const policy = await import("../multiplayerPolicy.js");

function requirePolicy(name) {
  const fn = policy?.[name];
  assert.equal(typeof fn, "function", `${name} must be exported`);
  return fn;
}

test("normalizesOnlySupportedLevelsAndApartmentAlias", () => {
  const normalizeGameLevel = requirePolicy("normalizeGameLevel");
  assert.equal(normalizeGameLevel(" backrooms "), "backrooms");
  assert.equal(normalizeGameLevel("apartment"), "house");
  assert.equal(normalizeGameLevel("house"), "house");
  assert.equal(normalizeGameLevel("poolrooms"), "poolrooms");
  assert.equal(normalizeGameLevel("unknown-level"), null);
});

test("selectsFirstConnectedIdInJoinOrder", () => {
  const selectConnectedAuthority = requirePolicy("selectConnectedAuthority");
  assert.equal(
    selectConnectedAuthority(["guest-b", "host", "guest-a"], ["host", "guest-a"]),
    "host"
  );
  assert.equal(selectConnectedAuthority([], ["guest-b", "guest-a"]), "guest-b");
  assert.equal(selectConnectedAuthority(["gone"], []), null);
});

test("soloMaySimulateButDisconnectedRoomMayNot", () => {
  const isLocalWorldAuthority = requirePolicy("isLocalWorldAuthority");
  assert.equal(isLocalWorldAuthority({ solo: true, multiplayerConfigured: false }), true);
  assert.equal(isLocalWorldAuthority({ solo: false, multiplayerConfigured: true, socketOpen: false }), false);
  assert.equal(isLocalWorldAuthority({
    solo: false,
    multiplayerConfigured: true,
    socketOpen: true,
    localId: "host",
    authorityId: "host",
  }), true);
  assert.equal(isLocalWorldAuthority({
    solo: false,
    multiplayerConfigured: true,
    socketOpen: true,
    localId: "guest",
    authorityId: "host",
  }), false);
});
