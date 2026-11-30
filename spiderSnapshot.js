const HUNTER_MODES = new Set(["hidden", "roam", "investigate", "hunt", "enrage"]);
const SURFACE_PHASES = new Set([
  "idle", "approach", "wall-contact", "wall", "corner", "ceiling-approach", "ceiling-retreat",
  "pounce", "landed", "fallback", "fade", "complete", "ground-approach",
]);

function finiteRange(value, min, max) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function vector2(value) {
  if (!value || !finiteRange(value.x, -10000, 10000) || !finiteRange(value.z, -10000, 10000)) return null;
  return Object.freeze({ x: value.x, z: value.z });
}

function vector3(value) {
  if (
    !value ||
    !finiteRange(value.x, -10000, 10000) ||
    !finiteRange(value.y, -1000, 1000) ||
    !finiteRange(value.z, -10000, 10000)
  ) return null;
  return Object.freeze({ x: value.x, y: value.y, z: value.z });
}

function optionalTime(value) {
  if (value === null) return null;
  return finiteRange(value, -1000000, 1000000) ? value : undefined;
}

function bool(value) {
  return typeof value === "boolean" ? value : null;
}

export function normalizeSpiderHunterState(state) {
  if (!state || typeof state !== "object" || !HUNTER_MODES.has(state.mode)) return null;
  const position = vector3(state.position);
  const lastKnownTarget = vector2(state.lastKnownTarget);
  const lastPathTarget = vector2(state.lastPathTarget);
  const roamTarget = vector2(state.roamTarget);
  const investigateTarget = vector2(state.investigateTarget);
  const lastSeenTime = optionalTime(state.lastSeenTime);
  const lastHeardTime = optionalTime(state.lastHeardTime);
  const path = Array.isArray(state.path) && state.path.length <= 64
    ? state.path.map(point => Array.isArray(point) && point.length === 2 &&
        finiteRange(point[0], -10000, 10000) && finiteRange(point[1], -10000, 10000)
      ? Object.freeze([point[0], point[1]])
      : null)
    : null;
  if (!position || !lastKnownTarget || !lastPathTarget || !roamTarget || !investigateTarget) return null;
  if (lastSeenTime === undefined || lastHeardTime === undefined || !path || path.includes(null)) return null;
  if (!finiteRange(state.facing, -1000, 1000) || !finiteRange(state.speed, 0, 100)) return null;
  if (!Number.isInteger(state.pathIndex) || state.pathIndex < 0 || state.pathIndex > path.length) return null;
  for (const field of ["hasPathTarget", "hasRoamTarget", "hasInvestigateTarget", "investigateAtLastKnown"]) {
    if (typeof state[field] !== "boolean") return null;
  }
  for (const field of ["replanTimer", "roamPauseTimer", "investigateSearchTimer"]) {
    if (!finiteRange(state[field], 0, 60)) return null;
  }

  return Object.freeze({
    mode: state.mode,
    position,
    facing: state.facing,
    speed: state.speed,
    path: Object.freeze(path),
    pathIndex: state.pathIndex,
    replanTimer: state.replanTimer,
    lastSeenTime,
    lastHeardTime,
    lastKnownTarget,
    lastPathTarget,
    hasPathTarget: state.hasPathTarget,
    hasRoamTarget: state.hasRoamTarget,
    hasInvestigateTarget: state.hasInvestigateTarget,
    roamTarget,
    investigateTarget,
    roamPauseTimer: state.roamPauseTimer,
    investigateSearchTimer: state.investigateSearchTimer,
    investigateAtLastKnown: state.investigateAtLastKnown,
  });
}

export function normalizeSpiderSurfaceState(state) {
  if (!state || typeof state !== "object" || !SURFACE_PHASES.has(state.phase)) return null;
  if (state.kind !== null && state.kind !== "ambush" && state.kind !== "retreat") return null;
  if (!finiteRange(state.elapsed, 0, 60) || !finiteRange(state.ceilingY, 0, 20)) return null;
  if (!finiteRange(state.cornerDuration, 0.05, 10) ||
      !finiteRange(state.pounceDuration, 0.05, 10) ||
      !finiteRange(state.fadeDuration, 0.05, 10) ||
      !finiteRange(state.fadeStartScale, 0, 10)) return null;

  const wallApproach = vector3(state.wallApproach);
  const wallNormal = vector3(state.wallNormal);
  const wallContactStart = state.wallContactStart === undefined
    ? wallApproach
    : vector3(state.wallContactStart);
  const wallContactElapsed = state.wallContactElapsed === undefined ? 0 : state.wallContactElapsed;
  const retreatTarget = vector3(state.retreatTarget);
  const retreatDirection = vector3(state.retreatDirection);
  const pounceStart = vector3(state.pounceStart);
  const pounceTarget = vector3(state.pounceTarget);
  if (!wallApproach || !wallNormal || !wallContactStart || !finiteRange(wallContactElapsed, 0, 10) ||
      !retreatTarget || !retreatDirection || !pounceStart || !pounceTarget) return null;

  let surfaceFrame = null;
  if (state.surfaceFrame !== undefined && state.surfaceFrame !== null) {
    const normal = vector3(state.surfaceFrame.normal);
    const forward = vector3(state.surfaceFrame.forward);
    if (!normal || !forward ||
        Math.hypot(normal.x, normal.y, normal.z) < 1e-5 ||
        Math.hypot(forward.x, forward.y, forward.z) < 1e-5) return null;
    surfaceFrame = Object.freeze({ normal, forward });
  }

  let route = null;
  if (state.route !== null) {
    const approach = vector3(state.route?.approach);
    const normal = vector3(state.route?.normal);
    const wallPoint = state.route?.wallPoint === undefined || state.route?.wallPoint === null
      ? null
      : vector3(state.route.wallPoint);
    const bodyOffset = state.route?.bodyOffset === undefined || state.route?.bodyOffset === null
      ? null
      : state.route.bodyOffset;
    if (!approach || !normal || (state.route?.wallPoint !== undefined && state.route?.wallPoint !== null && !wallPoint) ||
        (bodyOffset !== null && !finiteRange(bodyOffset, 0, 10)) ||
        !finiteRange(state.route?.ceilingY, 0, 20) ||
        !finiteRange(state.route?.distance, 0, 10000)) return null;
    route = Object.freeze({
      approach,
      normal,
      wallPoint,
      bodyOffset,
      ceilingY: state.route.ceilingY,
      distance: state.route.distance,
    });
  }

  return Object.freeze({
    phase: state.phase,
    kind: state.kind,
    elapsed: state.elapsed,
    ceilingY: state.ceilingY,
    cornerDuration: state.cornerDuration,
    pounceDuration: state.pounceDuration,
    fadeDuration: state.fadeDuration,
    route,
    wallApproach,
    wallNormal,
    wallContactStart,
    wallContactElapsed,
    retreatTarget,
    retreatDirection,
    pounceStart,
    pounceTarget,
    fadeStartScale: state.fadeStartScale,
    surfaceFrame,
  });
}

const SPIDER_WALL_GAIT_LEG_IDS = new Set(["L1","R2","L3","R4","R1","L2","R3","L4"]);

export function normalizeSpiderWallGaitState(state) {
  if(!state||typeof state!=="object"||!Array.isArray(state.legs)||state.legs.length!==8)return null;
  if(typeof state.initialized!=="boolean"||
     !finiteRange(state.elapsed,0,100000)||!finiteRange(state.speed,0,20)||
     !Number.isInteger(state.stepCursor)||state.stepCursor<0||state.stepCursor>7||
     !Number.isInteger(state.activeLegIndex)||state.activeLegIndex< -1||state.activeLegIndex>7||
     !finiteRange(state.nextStepAt,0,100000))return null;
  const normal=vector3(state.normal),planePoint=vector3(state.planePoint),forward=vector3(state.forward);
  if(!normal||!planePoint||!forward)return null;
  const seenLegs=new Set();
  const legs=state.legs.map(leg=>{
    if(!leg||!SPIDER_WALL_GAIT_LEG_IDS.has(leg.id)||seenLegs.has(leg.id)||
       typeof leg.stepping!=="boolean"||!finiteRange(leg.stepElapsed,0,10))return null;
    seenLegs.add(leg.id);
    const plant=vector3(leg.plant),from=vector3(leg.from),to=vector3(leg.to),target=vector3(leg.target);
    if(!plant||!from||!to||!target)return null;
    return Object.freeze({id:leg.id,plant,from,to,target,stepping:leg.stepping,stepElapsed:leg.stepElapsed});
  });
  if(legs.includes(null))return null;
  return Object.freeze({
    initialized:state.initialized,elapsed:state.elapsed,speed:state.speed,
    stepCursor:state.stepCursor,activeLegIndex:state.activeLegIndex,
    nextStepAt:state.nextStepAt,normal,planePoint,forward,legs:Object.freeze(legs)
  });
}

const SPIDER_BEHAVIORS = new Set([
  "idle", "peek", "chase", "climbing", "ceiling-stalk", "pounce", "caught", "retreating", "jumpscare",
]);

export function normalizeSpiderSnapshot(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const schemaVersion = payload.schemaVersion === undefined ? 0 : payload.schemaVersion;
  if (schemaVersion !== 0 && schemaVersion !== 1) return null;
  if (typeof payload.active !== "boolean" || typeof payload.caught !== "boolean") return null;
  for (const field of ["x", "y", "z", "rotationX", "rotationY", "rotationZ", "scale", "animationTime", "caughtElapsed", "jumpscareTimer"]) {
    if (!finiteRange(payload[field], -10000, 10000)) return null;
  }
  if (Math.abs(payload.y) > 1000 || Math.abs(payload.rotationX) > 100 ||
      Math.abs(payload.rotationY) > 1000 || Math.abs(payload.rotationZ) > 100 ||
      payload.animationTime < 0 || payload.caughtElapsed < 0 || payload.jumpscareTimer < 0) return null;
  if (!Number.isSafeInteger(payload.animationSequence) || payload.animationSequence < 0) return null;
  if (typeof payload.behavior !== "string" || !SPIDER_BEHAVIORS.has(payload.behavior)) return null;
  if (typeof payload.animation !== "string" || !/^[a-z0-9_-]{1,32}$/i.test(payload.animation)) return null;

  let hunter = null;
  let surface = null;
  let wallGait = null;
  if (schemaVersion === 1) {
    hunter = normalizeSpiderHunterState(payload.hunter);
    surface = normalizeSpiderSurfaceState(payload.surface);
    wallGait = payload.wallGait === undefined || payload.wallGait === null
      ? null
      : normalizeSpiderWallGaitState(payload.wallGait);
    if (!hunter || !surface || (payload.wallGait !== undefined && payload.wallGait !== null && !wallGait)) return null;
  }

  const remoteCatch = payload.remoteCatch === undefined || payload.remoteCatch === null
    ? null
    : normalizeRemoteCatchState(payload.remoteCatch);
  if (payload.remoteCatch !== undefined && payload.remoteCatch !== null && !remoteCatch) return null;
  const normalizeOptionalId = value => {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value !== "string" && typeof value !== "number") return undefined;
    const id = String(value).trim();
    return id && id.length <= 96 && !/[\u0000-\u001f]/.test(id) ? id : undefined;
  };
  const targetId = normalizeOptionalId(payload.targetId);
  const pounceTargetId = normalizeOptionalId(payload.pounceTargetId);
  const encounterWasTriggered = schemaVersion === 0 ? Boolean(payload.encounterWasTriggered) : payload.encounterWasTriggered;
  const ambushAttempted = schemaVersion === 0 ? Boolean(payload.ambushAttempted) : payload.ambushAttempted;
  const afterDodge = schemaVersion === 0 ? Boolean(payload.afterDodge) : payload.afterDodge;
  const behaviorTime = schemaVersion === 0 ? (finiteRange(payload.behaviorTime, 0, 10000) ? payload.behaviorTime : 0) : payload.behaviorTime;
  const chaseDuration = schemaVersion === 0 ? (finiteRange(payload.chaseDuration, 0, 1000) ? payload.chaseDuration : 0) : payload.chaseDuration;
  if (targetId === undefined || pounceTargetId === undefined) return null;
  if (typeof encounterWasTriggered !== "boolean" ||
      typeof ambushAttempted !== "boolean" ||
      typeof afterDodge !== "boolean" ||
      !finiteRange(behaviorTime, 0, 10000) ||
      !finiteRange(chaseDuration, 0, 1000)) return null;

  return Object.freeze({
    schemaVersion,
    active: payload.active,
    x: payload.x,
    y: payload.y,
    z: payload.z,
    rotationX: payload.rotationX,
    rotationY: payload.rotationY,
    rotationZ: payload.rotationZ,
    scale: Math.max(0.1, Math.min(3, payload.scale)),
    behavior: payload.behavior,
    animation: payload.animation,
    animationSequence: payload.animationSequence,
    animationTime: Math.min(600, payload.animationTime),
    caught: payload.caught,
    caughtElapsed: Math.min(4.8, payload.caughtElapsed),
    jumpscareTimer: Math.min(2, payload.jumpscareTimer),
    targetId,
    pounceTargetId,
    encounterWasTriggered,
    ambushAttempted,
    afterDodge,
    behaviorTime,
    chaseDuration,
    hunter,
    surface,
    wallGait,
    remoteCatch,
  });
}

function normalizeRemoteCatchState(state) {
  if (!state || typeof state !== "object") return null;
  const encounterId = typeof state.encounterId === "string" ? state.encounterId.trim() : "";
  const targetId = typeof state.targetId === "string" ? state.targetId.trim() : "";
  const playerStart = vector3(state.playerStart);
  const spiderStart = vector3(state.spiderStart);
  const retreatDirection = vector3(state.retreatDirection);
  if (!encounterId || encounterId.length > 96 || !targetId || targetId.length > 96) return null;
  if (!playerStart || !spiderStart || !retreatDirection || !finiteRange(state.elapsed, 0, 4.8)) return null;
  return Object.freeze({ encounterId, targetId, playerStart, spiderStart, retreatDirection, elapsed: state.elapsed });
}
