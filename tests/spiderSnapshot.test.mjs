import test from "node:test";
import assert from "node:assert/strict";

const snapshots = await import("../spiderSnapshot.js");

function requireSnapshotHelper(name) {
  const fn = snapshots?.[name];
  assert.equal(typeof fn, "function", `${name} must be exported`);
  return fn;
}

function hunterState(overrides = {}) {
  return {
    mode: "hunt",
    position: { x: 4, y: 0.08, z: -2 },
    facing: 0.8,
    speed: 3.4,
    path: [[4, -2], [5, -2], [5, -1]],
    pathIndex: 1,
    replanTimer: 0.2,
    lastSeenTime: 12,
    lastHeardTime: 9,
    lastKnownTarget: { x: 8, z: -4 },
    lastPathTarget: { x: 8, z: -4 },
    hasPathTarget: true,
    hasRoamTarget: false,
    hasInvestigateTarget: false,
    roamTarget: { x: 0, z: 0 },
    investigateTarget: { x: 0, z: 0 },
    roamPauseTimer: 0,
    investigateSearchTimer: 0,
    investigateAtLastKnown: true,
    ...overrides,
  };
}

function spiderSnapshot(overrides = {}) {
  return {
    schemaVersion: 1,
    active: true,
    x: 4,
    y: 0.08,
    z: -2,
    rotationX: 0,
    rotationY: 0.8,
    rotationZ: 0,
    scale: 1,
    behavior: "chase",
    animation: "chase",
    animationSequence: 4,
    animationTime: 2.1,
    caught: false,
    caughtElapsed: 0,
    jumpscareTimer: 0,
    targetId: "guest",
    pounceTargetId: null,
    encounterWasTriggered: true,
    ambushAttempted: false,
    afterDodge: false,
    behaviorTime: 4,
    chaseDuration: 12,
    hunter: hunterState(),
    surface: {
      phase: "idle", kind: null, elapsed: 0, ceilingY: 9,
      cornerDuration: 1.15, pounceDuration: 1.3, fadeDuration: 1.35, fadeStartScale: 1,
      route: null,
      wallApproach: { x: 0, y: 0.08, z: 0 }, wallNormal: { x: 0, y: 1, z: 0 },
      retreatTarget: { x: 0, y: 0.08, z: 0 }, retreatDirection: { x: 0, y: 0, z: 1 },
      pounceStart: { x: 0, y: 0.08, z: 0 }, pounceTarget: { x: 0, y: 0.08, z: 0 },
    },
    ...overrides,
  };
}



test("fullSpiderSnapshotCarriesValidatedWallGaitAndKeepsOlderPacketsCompatible",()=>{
  const normalizeSpiderSnapshot=requireSnapshotHelper("normalizeSpiderSnapshot");
  const ids=["L1","R2","L3","R4","R1","L2","R3","L4"];
  const point=(x,y,z)=>({x,y,z});
  const wallGait={
    initialized:true,elapsed:1.2,speed:.85,stepCursor:1,activeLegIndex:0,nextStepAt:1.3,
    normal:point(0,0,1),planePoint:point(0,2,0),forward:point(0,1,0),
    legs:ids.map((id,index)=>({
      id,plant:point(index,2,0),from:point(index,2,0),to:point(index,2.5,0),
      target:point(index,2.2,.1),stepping:index===0,stepElapsed:index===0?.1:0
    }))
  };
  const packet=spiderSnapshot({wallGait});
  assert.equal(normalizeSpiderSnapshot(packet)?.wallGait?.legs.length,8);
  const duplicate={...wallGait,legs:wallGait.legs.map((leg,index)=>index===7?{...leg,id:"L1"}:leg)};
  assert.equal(normalizeSpiderSnapshot(spiderSnapshot({wallGait:duplicate})),null);
  assert.equal(normalizeSpiderSnapshot(spiderSnapshot())?.wallGait,null);
});

test("normalizesVersionedSpiderSnapshot", () => {
  const normalizeSpiderSnapshot = requireSnapshotHelper("normalizeSpiderSnapshot");
  const normalized = normalizeSpiderSnapshot(spiderSnapshot({ scale: 99, caughtElapsed: 99 }));
  assert.equal(normalized?.schemaVersion, 1);
  assert.equal(normalized?.scale, 3);
  assert.equal(normalized?.caughtElapsed, 4.8);
  assert.equal(normalizeSpiderSnapshot(spiderSnapshot({ schemaVersion: 4 })), null);
  assert.equal(normalizeSpiderSnapshot(spiderSnapshot({ x: NaN })), null);
  assert.equal(normalizeSpiderSnapshot(spiderSnapshot({ hunter: undefined })), null);
  assert.equal(normalizeSpiderSnapshot({
    active:false,x:0,y:.08,z:0,rotationX:0,rotationY:0,rotationZ:0,scale:1,
    behavior:"idle",animation:"idle",animationSequence:0,animationTime:0,
    caught:false,caughtElapsed:0,jumpscareTimer:0,
  })?.schemaVersion,0);
});

test("normalizesRemoteCatchStateForHandover",()=>{
  const normalizeSpiderSnapshot=requireSnapshotHelper("normalizeSpiderSnapshot");
  const normalized=normalizeSpiderSnapshot(spiderSnapshot({
    remoteCatch:{
      encounterId:"host:spider:1",targetId:"guest",
      playerStart:{x:4,y:1.6,z:-2},
      spiderStart:{x:3,y:.08,z:-2},
      retreatDirection:{x:1,y:0,z:0},elapsed:2.2,
    },
  }));
  assert.equal(normalized?.remoteCatch?.targetId,"guest");
  assert.equal(normalized?.remoteCatch?.elapsed,2.2);
  assert.equal(normalizeSpiderSnapshot(spiderSnapshot({remoteCatch:{targetId:"guest"}})),null);
});

test("restoresHunterModeAndPathFromSnapshot", () => {
  const normalizeSpiderHunterState = requireSnapshotHelper("normalizeSpiderHunterState");
  const restored = normalizeSpiderHunterState(hunterState());
  assert.equal(restored?.mode, "hunt");
  assert.deepEqual(restored?.path, [[4, -2], [5, -2], [5, -1]]);
  assert.equal(restored?.pathIndex, 1);
  assert.equal(normalizeSpiderHunterState(hunterState({ mode: "teleport" })), null);
  assert.equal(normalizeSpiderHunterState(hunterState({ path: [[0, 0], [Infinity, 1]] })), null);
});



test("normalizesAndRejectsWallGaitFootContactSnapshots",()=>{
  const normalizeSpiderWallGaitState=requireSnapshotHelper("normalizeSpiderWallGaitState");
  const ids=["L1","R2","L3","R4","R1","L2","R3","L4"];
  const point=(x,y,z)=>({x,y,z});
  const state={
    initialized:true,elapsed:1.2,speed:.85,stepCursor:1,activeLegIndex:0,nextStepAt:1.3,
    normal:point(0,0,1),planePoint:point(0,2,0),forward:point(0,1,0),
    legs:ids.map((id,index)=>({
      id,plant:point(index,2,0),from:point(index,2,0),to:point(index,2.5,0),
      target:point(index,2.2,.1),stepping:index===0,stepElapsed:index===0?.1:0
    }))
  };
  const normalized=normalizeSpiderWallGaitState(state);
  assert.equal(normalized?.legs.length,8);
  assert.equal(normalized?.activeLegIndex,0);
  assert.equal(normalizeSpiderWallGaitState({...state,legs:state.legs.slice(1)}),null);
  assert.equal(normalizeSpiderWallGaitState({...state,activeLegIndex:8}),null);
  assert.equal(normalizeSpiderWallGaitState({...state,legs:state.legs.map((leg,index)=>index===0?{...leg,plant:{x:Infinity,y:0,z:0}}:leg)}),null);
});

test("normalizesSurfaceTransitionStateForResume", () => {
  const normalizeSpiderSurfaceState = requireSnapshotHelper("normalizeSpiderSurfaceState");
  const normalized = normalizeSpiderSurfaceState({
    phase: "wall",
    kind: "ambush",
    elapsed: 1.1,
    ceilingY: 9,
    cornerDuration: 1.15,
    pounceDuration: 1.3,
    fadeDuration: 1.35,
    wallApproach: { x: 2, y: 0.08, z: 3 },
    wallNormal: { x: -1, y: 0, z: 0 },
    route: {
      approach: { x: 2, y: 0.08, z: 3 },
      normal: { x: -1, y: 0, z: 0 },
      ceilingY: 9,
      distance: 4,
    },
    retreatTarget: { x: 0, y: 0.08, z: 0 },
    retreatDirection: { x: 1, y: 0, z: 0 },
    pounceStart: { x: 0, y: 0.08, z: 0 },
    pounceTarget: { x: 3, y: 0.08, z: 1 },
    fadeStartScale: 1,
  });
  assert.equal(normalized?.phase, "wall");
  assert.equal(normalized?.route?.distance, 4);
  assert.equal(normalized?.surfaceFrame, null, "older snapshots remain compatible");
  const withFrame = normalizeSpiderSurfaceState({
    ...spiderSnapshot().surface,
    surfaceFrame: {
      normal: { x: 1, y: 0, z: 0 },
      forward: { x: 0, y: 0, z: -1 },
    },
  });
  assert.deepEqual(withFrame?.surfaceFrame?.normal, { x: 1, y: 0, z: 0 });
  assert.equal(normalizeSpiderSurfaceState({
    ...spiderSnapshot().surface,
    surfaceFrame: { normal: { x: 0, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 } },
  }), null);
  assert.equal(normalizeSpiderSurfaceState({ phase: "unknown", kind: null }), null);
});
