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
  assert.equal(selectConnectedAuthority([], ["guest-b", "guest-a"]), "guest-a");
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

test("serializesCanonicalPoolroomsLevel", () => {
  const serializeGameLevel = requirePolicy("serializeGameLevel");
  assert.equal(serializeGameLevel("poolrooms"), "poolrooms");
  assert.equal(serializeGameLevel("apartment"), "house");
  assert.equal(serializeGameLevel("unknown-level"), null);
});

test("defaultsOnlyMissingLegacyLevelToBackrooms", () => {
  const normalizeRemoteGameLevel = requirePolicy("normalizeRemoteGameLevel");
  assert.equal(normalizeRemoteGameLevel(undefined), "backrooms");
  assert.equal(normalizeRemoteGameLevel("apartment"), "house");
  assert.equal(normalizeRemoteGameLevel("poolrooms"), "poolrooms");
});

test("keepsUnknownRemoteLevelInvalid", () => {
  const normalizeRemoteGameLevel = requirePolicy("normalizeRemoteGameLevel");
  assert.equal(normalizeRemoteGameLevel("sideways-room"), null);
  assert.equal(normalizeRemoteGameLevel(""), null);
  assert.equal(normalizeRemoteGameLevel(null), null);
  assert.equal(normalizeRemoteGameLevel(7), null);
});

test("filtersStaleOrInvalidPlayerSnapshots", () => {
  const getFreshPlayerSnapshots = requirePolicy("getFreshPlayerSnapshots");
  const snapshots = getFreshPlayerSnapshots([
    { id: "host", level: "backrooms", x: 1, z: 2, receivedAtMs: 9000, validPosition: true, active: true },
    { id: "stale", level: "backrooms", x: 3, z: 4, receivedAtMs: 5000, validPosition: true, active: true },
    { id: "bad-position", level: "backrooms", x: NaN, z: 4, receivedAtMs: 9500, validPosition: true, active: true },
    { id: "unknown-level", level: "limbo", x: 1, z: 2, receivedAtMs: 9500, validPosition: true, active: true },
    { id: "caught", level: "backrooms", x: 1, z: 2, receivedAtMs: 9500, validPosition: true, active: true, caught: true },
    { id: "inactive", level: "backrooms", x: 1, z: 2, receivedAtMs: 9500, validPosition: true, active: false },
    { id: "future", level: "backrooms", x: 1, z: 2, receivedAtMs: 10001, validPosition: true, active: true },
  ], 10000, 3500);

  assert.deepEqual(snapshots.map(snapshot => snapshot.id), ["host"]);
  assert.equal(Object.isFrozen(snapshots), true);
  assert.equal(Object.isFrozen(snapshots[0]), true);
  assert.notEqual(snapshots[0].id, undefined);
});

test("choosesOnlyFreshEligibleBackroomsRespawnTeammates",()=>{
  const chooseTeammate=requirePolicy("getClosestEligibleTeammatePosition");
  const snapshots=requirePolicy("getFreshPlayerSnapshots")([
    {id:"host",level:"backrooms",x:0,z:0,validPosition:true,active:true,receivedAtMs:9900},
    {id:"caught",level:"backrooms",x:1,z:0,validPosition:true,active:true,caught:true,receivedAtMs:9900},
    {id:"other-level",level:"house",x:2,z:0,validPosition:true,active:true,receivedAtMs:9900},
    {id:"bad",level:"backrooms",x:NaN,z:0,validPosition:true,active:true,receivedAtMs:9900},
    {id:"stale",level:"backrooms",x:1,z:1,validPosition:true,active:true,receivedAtMs:1000},
    {id:"guest",level:"backrooms",x:7,z:-3,validPosition:true,active:true,receivedAtMs:9900},
  ],10000);
  const selected=chooseTeammate(snapshots,"host",0,0);
  assert.deepEqual(selected,{x:7,z:-3});
  assert.equal(chooseTeammate([
    {id:"host",level:"backrooms",x:0,z:0,validPosition:true,active:true},
  ],"host",0,0),null);
});
