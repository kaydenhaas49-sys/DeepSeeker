// world.js — seeded RNG, chunk layout generation, chunk meshes, chunk manager.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createTextures } from "./textures.js?v=20261220-ruined-world-surfaces";
import { generateRuinLayout } from "./worldRuin.js?v=20261220-ruin-layout";
import { FINAL_HALLWAY_LAYOUT, canReleaseFinalHallway, isInsideFinalHallway, hasCrossedFinalHallwayExit } from "./finalHallway.js?v=20261130-ruined-metal-bridge";

export const CELL = 4; // meters per grid cell
export const CHUNK_CELLS = 16; // cells per chunk side
export const CHUNK_SIZE = CELL * CHUNK_CELLS; // 64 m
export const WALL_H = 9.0; // 9 m Backrooms ceiling
export const WALL_T = 0.35; // wall thickness
export const EYE = 1.6; // eye height

// Twenty-one-by-twenty-one 64m chunks create a finite 1344m x 1344m floor.
export const MAP_MIN_CHUNK = -10;
export const MAP_MAX_CHUNK = 10;

// ---------------------------------------------------------------------------
// Seeded RNG
// ---------------------------------------------------------------------------

// Deterministic integer hash of (chunkX, chunkZ, worldSeed) -> uint32.
export function hashSeed(cx, cz, seed) {
  let h = (seed ^ 0x9e3779b9) | 0;
  h = Math.imul(h ^ (cx | 0), 0x9e3779b1);
  h = Math.imul(h ^ (cz | 0), 0x85ebca77);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

// mulberry32 — small fast PRNG, returns [0, 1).
export function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cellKey = (x, z) => x + "," + z;
const ROOM_DOOR_WIDTH=2.05;
const ROOM_DOOR_HEIGHT=2.85;
const ROOM_WALL_THICKNESS=0.24;
const ROOM_HEIGHT=3.35;
const OUTER_ROOM_DOOR=Object.freeze({cx:-2,cz:-3,localX:12});
function isProtectedRouteCell(gx,gz){
  return (
    (gz >= 7 && gz <= 9 && gx >= -23 && gx <= 23) ||
    (gx >= -21 && gx <= -19 && gz >= MAP_MIN_CHUNK * CHUNK_CELLS && gz <= 8) ||
    // Clear 20 m approach pads for the radio and the two far-flung relays.
    (gx >= -22 && gx <= -18 && gz >= -25 && gz <= -21) ||
    (gx >= 118 && gx <= 122 && gz >= -122 && gz <= -118) ||
    (gx >= -122 && gx <= -118 && gz >= 118 && gz <= 122)
  );
}

// ---------------------------------------------------------------------------
// Chunk layout generation
// ---------------------------------------------------------------------------
// A chunk's layout is a set of axis-aligned wall segments on the grid.
// Segments never cross chunk borders, so chunks are independent and seamless.
// Returns { cx, cz, walls: [{x, z, len, horiz}], cells: Set<"x,z"> }
// where coordinates are ABSOLUTE grid cells and `cells` is the collision set.

export function generateChunk(cx, cz, seed) {
  const rng = mulberry32(hashSeed(cx, cz, seed));
  const walls = [];
  const cells = new Set();
  const spawnClear = cx === 0 && cz === 0;
  // Random enclosed side rooms are intentionally disabled; keep the main maze open.
  const rooms = [];


  // Reserve the spawn corridor and the approach to the new maintenance-room door.
  const inClear = (x, z) => {
    if (spawnClear && x >= 5 && x <= 10 && z >= 5 && z <= 10) return true;
    const gx=cx*CHUNK_CELLS+x, gz=cz*CHUNK_CELLS+z;
    if(isProtectedRouteCell(gx,gz)) return true;
    return false;
  };

  const tryAdd = (lx, lz, len, horiz) => {
    // Never occupy the outermost cell of a chunk. The perimeter stays open so
    // the player can always cross into the next procedural chunk without
    // hitting an accidental wall seam.
    if (horiz && (lz <= 0 || lz >= CHUNK_CELLS - 1)) return false;
    if (!horiz && (lx <= 0 || lx >= CHUNK_CELLS - 1)) return false;

    for (let i = 0; i < len; i++) {
      const x = horiz ? lx + i : lx;
      const z = horiz ? lz : lz + i;
      if (x <= 0 || z <= 0 || x >= CHUNK_CELLS - 1 || z >= CHUNK_CELLS - 1) return false;
      if (inClear(x, z)) return false;
      if (cells.has(cellKey(cx * CHUNK_CELLS + x, cz * CHUNK_CELLS + z))) return false;
    }
    for (let i = 0; i < len; i++) {
      const x = horiz ? lx + i : lx;
      const z = horiz ? lz : lz + i;
      cells.add(cellKey(cx * CHUNK_CELLS + x, cz * CHUNK_CELLS + z));
    }
    walls.push({ x: cx * CHUNK_CELLS + lx, z: cz * CHUNK_CELLS + lz, len, horiz });
    return true;
  };

  // 1) Large architectural partitions — fewer, longer walls create
  // believable rooms and long Backrooms sightlines instead of a noisy maze.
  const nSeg = 22 + Math.floor(rng() * 7); // 22–28 wall attempts for more open sightlines
  for (let i = 0; i < nSeg; i++) {
    const horiz = rng() < 0.5;
    const len = 3 + Math.floor(rng() * 6); // 3–8 cells
    let lx = Math.floor(rng() * CHUNK_CELLS);
    let lz = Math.floor(rng() * CHUNK_CELLS);
    if (horiz && lx + len > CHUNK_CELLS) lx = CHUNK_CELLS - len;
    if (!horiz && lz + len > CHUNK_CELLS) lz = CHUNK_CELLS - len;
    tryAdd(lx, lz, len, horiz);
  }

  // A ring side, optionally leaving a wider doorway at `gapAt`.
  const addRingSide = (x, z, len, horiz, gapAt, gapWidth = 1) => {
    if (gapAt < 0) {
      tryAdd(x, z, len, horiz);
      return;
    }
    gapWidth = Math.min(Math.max(1, gapWidth), len);
    gapAt = Math.min(Math.max(gapAt, 0), len - gapWidth);
    if (gapAt > 0) tryAdd(x, z, gapAt, horiz);
    const rest = len - gapAt - gapWidth;
    if (rest > 0) {
      tryAdd(
        x + (horiz ? gapAt + gapWidth : 0),
        z + (horiz ? 0 : gapAt + gapWidth),
        rest,
        horiz
      );
    }
  };

  // Extra short partitions: these break up the big empty expanses and make
  // each chunk feel much more like a dense Backrooms floor plan.
  const nShort = 5 + Math.floor(rng() * 5); // 5–9 extra attempts, with fewer tight pockets
  for (let i = 0; i < nShort; i++) {
    const horiz = rng() < 0.5;
    const len = 2 + Math.floor(rng() * 4); // 2–5 cells
    let lx = 1 + Math.floor(rng() * (CHUNK_CELLS - len - 2));
    let lz = 1 + Math.floor(rng() * (CHUNK_CELLS - len - 2));
    tryAdd(lx, lz, len, horiz);
  }

  // 2) Larger side rooms / service spaces with a deliberate doorway.
  if (rng() < 0.72) {
    const w = 5 + Math.floor(rng() * 4); // 5–8 cells
    const h = 5 + Math.floor(rng() * 4); // 5–8 cells
    const x0 = 1 + Math.floor(rng() * (CHUNK_CELLS - w - 2));
    const z0 = 1 + Math.floor(rng() * (CHUNK_CELLS - h - 2));
    const side = Math.floor(rng() * 4); // 0 top, 1 bottom, 2 left, 3 right
    const gap = (n) => Math.floor(rng() * Math.max(1, n - 1));
    addRingSide(x0, z0, w, true, side === 0 ? gap(w) : -1, 2);
    addRingSide(x0, z0 + h - 1, w, true, side === 1 ? gap(w) : -1, 2);
    addRingSide(x0, z0 + 1, h - 2, false, side === 2 ? gap(h - 2) : -1, 2);
    addRingSide(x0 + w - 1, z0 + 1, h - 2, false, side === 3 ? gap(h - 2) : -1, 2);
  }

  // 3) Main corridor spines: broad, long lanes with enough breathing room
  // to create readable spaces and strong lines of sight.
  if (rng() < 0.72) {
    const horiz = rng() < 0.5;
    const len = 9 + Math.floor(rng() * 8); // 9–16 cells
    const lane = 3 + Math.floor(rng() * 2); // 3–4 cells wide for the larger spider
    const a = Math.floor(rng() * (CHUNK_CELLS - len));
    const b = Math.floor(rng() * (CHUNK_CELLS - lane - 2));
    if (horiz) {
      tryAdd(a, b, len, true);
      tryAdd(a, b + lane + 1, len, true);
    } else {
      tryAdd(a, b, len, false);
      tryAdd(a + lane + 1, b, len, false);
    }
  }

  // 4) One occasional "backroom" motif: a wide partial divider. It creates
  // a large room that still feels connected rather than becoming a dead-end box.
  if (rng() < 0.48) {
    const horiz = rng() < 0.5;
    const len = 6 + Math.floor(rng() * 6); // 6–11 cells
    const start = 2 + Math.floor(rng() * Math.max(1, CHUNK_CELLS - len - 4));
    const offset = 3 + Math.floor(rng() * 5);
    if (horiz) tryAdd(start, offset, len, true);
    else tryAdd(offset, start, len, false);
  }

  return { cx, cz, walls, cells, rooms };
}

// ---------------------------------------------------------------------------
// Chunk meshes + chunk manager
// ---------------------------------------------------------------------------

const QUALITY_PARAM=new URLSearchParams(location.search).get("quality");
function detectWorldHardware(){
 const cores=navigator.hardwareConcurrency||4,memory=navigator.deviceMemory||4;let gpu="";
 try{const canvas=document.createElement("canvas"),gl=canvas.getContext("webgl2")||canvas.getContext("webgl");
 const ext=gl?.getExtension("WEBGL_debug_renderer_info");
 gpu=ext?String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)||""):String(gl?.getParameter(gl.RENDERER)||"");
 gl?.getExtension("WEBGL_lose_context")?.loseContext();}catch{}
 const software=/swiftshader|llvmpipe|software rasterizer|microsoft basic render/i.test(gpu);
 const oldIntel=/intel(?:r)?\s+hd\s+graphics|mesa.*intel\s+hd/i.test(gpu);
 const weakCpu=cores<=4&&memory<=4;
 const discreteGpu=/nvidia|geforce|radeon\s+rx|arc\s*[ab]\d+/i.test(gpu);
 return {low:software||oldIntel||weakCpu,discreteGpu};
}
const WORLD_HARDWARE=detectWorldHardware();
const WORLD_QUALITY_PROFILES={
 low:{lowEnd:true,generate:1,dispose:1,lightBudget:6,lightInterval:170,buildInterval:135,anisotropy:2},
 medium:{lowEnd:false,generate:1,dispose:2,lightBudget:10,lightInterval:125,buildInterval:90,anisotropy:4},
 high:{lowEnd:false,generate:2,dispose:3,lightBudget:14,lightInterval:100,buildInterval:65,anisotropy:8},
 ultra:{lowEnd:false,generate:2,dispose:3,lightBudget:18,lightInterval:80,buildInterval:50,anisotropy:16}
};
function readWorldQualityPreset(){
 try{const saved=localStorage.getItem("deepseeker-quality-v1");if(["auto","low","medium","high","ultra"].includes(saved))return saved;}catch{}
 if(QUALITY_PARAM==="low"||QUALITY_PARAM==="potato")return "low";
 return ["auto","medium","high","ultra"].includes(QUALITY_PARAM)?QUALITY_PARAM:"auto";
}
// Nearby ceiling fixtures stay electrically on around the player even when turned away.
const FIXTURE_LOCAL_ON_RADIUS=32;
let worldQualityPreset=readWorldQualityPreset(),LOW_END_DEVICE=false,R_GENERATE=2,R_DISPOSE=3,LIGHT_BUDGET=4,LIGHT_INTERVAL=100,CHUNK_BUILD_INTERVAL=65;
function configureWorldQuality(preset){
 worldQualityPreset=["auto","low","medium","high","ultra"].includes(preset)?preset:"auto";
 const effective=worldQualityPreset==="auto"?(WORLD_HARDWARE.low?"low":WORLD_HARDWARE.discreteGpu?"high":"medium"):worldQualityPreset;
 const profile=WORLD_QUALITY_PROFILES[effective]||WORLD_QUALITY_PROFILES.high;
 LOW_END_DEVICE=profile.lowEnd;R_GENERATE=profile.generate;R_DISPOSE=profile.dispose;
 LIGHT_BUDGET=profile.lightBudget;LIGHT_INTERVAL=profile.lightInterval;CHUNK_BUILD_INTERVAL=profile.buildInterval;
}
configureWorldQuality(worldQualityPreset);
// BoxGeometry face order: 0:+x 1:-x 2:+y 3:-y 4:+z 5:-z (4 verts each).
// Scale the U coordinate of a face so the wallpaper repeats every CELL meters.
function scaleFaceU(geo, face, s) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < 4; i++) {
    const idx = face * 4 + i;
    uv.setX(idx, uv.getX(idx) * s);
  }
}

// A wall segment as a thin box, with UVs remapped so the wallpaper is to
// scale (1 texture tile per 4 m) along the long faces and the end caps.
function wallGeometry(len, horiz) {
  const L = len * CELL;
  const geo = horiz
    ? new THREE.BoxGeometry(L, WALL_H, WALL_T)
    : new THREE.BoxGeometry(WALL_T, WALL_H, L);
  if (horiz) {
    scaleFaceU(geo, 4, L / CELL); // +z long face
    scaleFaceU(geo, 5, L / CELL); // -z long face
    scaleFaceU(geo, 0, WALL_T / CELL); // +x end cap
    scaleFaceU(geo, 1, WALL_T / CELL); // -x end cap
  } else {
    scaleFaceU(geo, 0, L / CELL); // +x long face
    scaleFaceU(geo, 1, L / CELL); // -x long face
    scaleFaceU(geo, 4, WALL_T / CELL); // +z end cap
    scaleFaceU(geo, 5, WALL_T / CELL); // -z end cap
  }
  geo.translate(0, WALL_H / 2, 0); // sit on the floor
  return geo;
}

export class World {
  constructor(scene, seed, anisotropy) {
    this.scene = scene;
    this.seed = seed;
    this.maxAnisotropy = anisotropy;
    this.chunks = new Map(); // "cx,cz" -> { data, group, wallBounds }
    this.root = new THREE.Group();
    this.lastStreamCX = null;
    this.lastStreamCZ = null;
    this.streamNeedsWork = true;
    this.lastChunkBuildAt = 0;
    this.wallQueryScratch = [];
    scene.add(this.root);

    const effectiveQuality=worldQualityPreset==="auto"?(LOW_END_DEVICE?"low":"high"):worldQualityPreset;
    const tex = createTextures(Math.min(anisotropy,WORLD_QUALITY_PROFILES[effectiveQuality]?.anisotropy||8));
    this.materials = {
      wall: new THREE.MeshStandardMaterial({ map: tex.wall, roughness: 0.92 }),
      floor: new THREE.MeshStandardMaterial({ map: tex.floor, roughness: 1.0 }),
      // The drop ceiling sits directly under the player's light sources, so a
      // white StandardMaterial gets blown out and reads as a flat white roof.
      // Keep the real tile texture, darken the base, and render both sides so
      // there is never a disappearing ceiling when the camera crosses a chunk.
      ceiling: new THREE.MeshStandardMaterial({
        map: tex.ceiling,
        color: 0x77725e,
        roughness: 0.98,
        metalness: 0,
        side: THREE.DoubleSide,
      }),
    };

    // Shared, low-cost materials for deterministic ruined-world decoration.
    // These meshes are visual only: they never enter wall collision or AI occlusion.
    this.ruinUndercoatMaterial = new THREE.MeshStandardMaterial({
      color: 0x34352f, roughness: 1, side: THREE.DoubleSide,
    });
    this.ruinPlasterMaterial = new THREE.MeshStandardMaterial({
      color: 0x77766b, roughness: 1, side: THREE.DoubleSide,
    });
    this.ruinPaperMaterial = new THREE.MeshStandardMaterial({
      color: 0x8c7c4d, roughness: 1, side: THREE.DoubleSide,
    });
    this.ruinVoidMaterial = new THREE.MeshStandardMaterial({
      color: 0x11120f, roughness: 1, side: THREE.DoubleSide,
    });
    this.ruinCableMaterial = new THREE.MeshStandardMaterial({
      color: 0x242620, roughness: 0.96, metalness: 0.12,
    });
    this.ruinRubbleMaterials = [
      new THREE.MeshStandardMaterial({ color: 0x65645b, roughness: 1 }),
      new THREE.MeshStandardMaterial({ color: 0x4b4b45, roughness: 1 }),
      new THREE.MeshStandardMaterial({ color: 0x888477, roughness: 1 }),
    ];

    // Shared fluorescent materials. Fixture meshes are per-chunk so they are
    // disposed with the chunk, while these materials are reused everywhere.
    this.fixtureMaterial = new THREE.MeshStandardMaterial({
      color: 0xfff4ca,
      emissive: 0xffe2a0,
      emissiveIntensity: 0.18,
      roughness: 0.28,
    });
    this.fixtureDimMaterial = new THREE.MeshStandardMaterial({
      color: 0xfff4ca,
      emissive: 0xffe2a0,
      emissiveIntensity: 0.11,
      roughness: 0.30,
    });
    this.fixtureBlackMaterial = new THREE.MeshStandardMaterial({
      color: 0x10100e,
      roughness: 0.96,
    });
    // Muted, worn institutional hardware: painted steel, dull stainless trim,
    // and dark wired safety glass rather than glossy decorative sci-fi panels.
    const doorPaintCanvas=document.createElement("canvas");
    doorPaintCanvas.width=256;doorPaintCanvas.height=512;
    const doorPaintCtx=doorPaintCanvas.getContext("2d");
    doorPaintCtx.fillStyle="#85877b";
    doorPaintCtx.fillRect(0,0,256,512);
    const grime=doorPaintCtx.createLinearGradient(0,0,0,512);
    grime.addColorStop(0,"rgba(255,255,244,0.025)");
    grime.addColorStop(0.58,"rgba(35,37,31,0.035)");
    grime.addColorStop(1,"rgba(24,26,22,0.22)");
    doorPaintCtx.fillStyle=grime;doorPaintCtx.fillRect(0,0,256,512);
    for(let i=0;i<30;i++){
      const x=(i*73+17)%256;
      doorPaintCtx.fillStyle=i%3===0?"rgba(28,31,25,0.10)":"rgba(225,222,201,0.055)";
      doorPaintCtx.fillRect(x,(i*61)%390,1+(i%3),25+(i*19)%125);
    }
    for(let i=0;i<24;i++){
      const x=(i*47+9)%256,y=350+(i*29)%150;
      doorPaintCtx.strokeStyle=i%2===0?"rgba(30,31,27,0.18)":"rgba(223,218,197,0.13)";
      doorPaintCtx.lineWidth=1;
      doorPaintCtx.beginPath();doorPaintCtx.moveTo(x,y);doorPaintCtx.lineTo(x+3+(i%9),y-1-(i%5));doorPaintCtx.stroke();
    }
    const doorPaintTexture=new THREE.CanvasTexture(doorPaintCanvas);
    doorPaintTexture.colorSpace=THREE.SRGBColorSpace;
    this.roomDoorMaterial=new THREE.MeshStandardMaterial({map:doorPaintTexture,roughness:0.96,metalness:0.03});
    this.roomDoorTrimMaterial=new THREE.MeshStandardMaterial({color:0x484b43,roughness:0.9,metalness:0.08});
    this.roomDoorMetalMaterial=new THREE.MeshStandardMaterial({color:0x77786f,roughness:0.68,metalness:0.34});
    this.roomDoorGlassMaterial=new THREE.MeshStandardMaterial({color:0x27312f,roughness:0.3,metalness:0.05});
    this.breakerRoomLightMaterial=new THREE.MeshStandardMaterial({
      color:0x353328,emissive:0x000000,emissiveIntensity:0,roughness:.4
    });
    this.breakerRoomLights=[];
    this.roomDoors=[];
    this.breakerProgress=0;
    this.breakerFailTimer=0;
    this.maintenanceDoor=null;
    this.maintenancePuzzleType="breakers"; // retained only for old save compatibility
    this.maintenancePuzzleSeed=1;
    this.maintenanceEntryDoor=null;
    this.breakerRoomDoor=null;
    this.breakerRoomGroup=null;
    this.breakerRoomBounds=[];
    this.maintenanceRoomGroup=null;
    this.breakerRoomAlarmMaterial=null;
    this.finalHallwayGroup=null;
    this.finalHallwayState=null;
    this.finalHallwayControl=null;
    this.finalHallwayEntryDoor=null;

    // Ceiling fixtures use a tiny real-light budget. They only activate when
    // the player's camera is actually looking toward them.
    this.fixtureLights = [];
    this.wallOccluders = [];
    this.fixtureLightLastUpdate = 0;
    this.fixtureLightCamera = null;
    this.fixtureLightFrustum = new THREE.Frustum();
    this.fixtureLightProjectionView = new THREE.Matrix4();
    this.fixtureLightSphere = new THREE.Sphere(new THREE.Vector3(),1.8);
    this.fixtureLightRaycaster = new THREE.Raycaster();
    this.fixtureLightViewOrigin = new THREE.Vector3();
    this.fixtureLightDirection = new THREE.Vector3();
    this.fixtureLightTargetDirection = new THREE.Vector3();
    this.fixtureLightToTarget = new THREE.Vector3();
    this.fixtureLightTarget = new THREE.Vector3();

    // Permanent outer walls survive chunk streaming and block both players and AI.
    this.boundaryWallBounds = [];
    this.boundaryGroup = new THREE.Group();
    this.boundaryGroup.name = "BackroomsMapBoundary";
    this.boundaryMaterial = this.materials.wall.clone();
    this.boundaryMaterial.color.multiplyScalar(0.78);
    this.root.add(this.boundaryGroup);
    this.buildMapBoundary();

    // Shared per-chunk geometry templates (never disposed per chunk).
    this.floorGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE);
    this.floorGeo.rotateX(-Math.PI / 2);
    this.ceilGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE);
    this.ceilGeo.rotateX(Math.PI / 2); // face down
  }

  // -- fixed map boundary ----------------------------------------------------

  buildMapBoundary() {
    const minX=MAP_MIN_CHUNK*CHUNK_SIZE;
    const maxX=(MAP_MAX_CHUNK+1)*CHUNK_SIZE;
    const minZ=MAP_MIN_CHUNK*CHUNK_SIZE;
    const maxZ=(MAP_MAX_CHUNK+1)*CHUNK_SIZE;
    const thickness=1.2,height=WALL_H+4;
    const width=maxX-minX,depth=maxZ-minZ;
    const midX=(minX+maxX)*.5,midZ=(minZ+maxZ)*.5;
    const doorCenterX=(OUTER_ROOM_DOOR.cx*CHUNK_CELLS+OUTER_ROOM_DOOR.localX)*CELL;

    const addWall=(name,geometry,x,z,bounds,horizontal)=>{
      const length=horizontal?geometry.parameters.width:geometry.parameters.depth;
      if(horizontal){
        scaleFaceU(geometry,4,length/CELL);scaleFaceU(geometry,5,length/CELL);
        scaleFaceU(geometry,0,thickness/CELL);scaleFaceU(geometry,1,thickness/CELL);
      }else{
        scaleFaceU(geometry,0,length/CELL);scaleFaceU(geometry,1,length/CELL);
        scaleFaceU(geometry,4,thickness/CELL);scaleFaceU(geometry,5,thickness/CELL);
      }
      const mesh=new THREE.Mesh(geometry,this.boundaryMaterial);
      mesh.name=name;mesh.position.set(x,height*0.5,z);
      mesh.castShadow=false;mesh.receiveShadow=false;mesh.userData.fixtureLightOccluder=true;
      this.boundaryGroup.add(mesh);this.wallOccluders.push(mesh);this.boundaryWallBounds.push(bounds);
    };

    // Only the north wall has a real doorway; the former openings are now just one doorway.
    const halfOpening=ROOM_DOOR_WIDTH*0.5+0.16;
    const openingLeft=doorCenterX-halfOpening,openingRight=doorCenterX+halfOpening;
    const wallMinX=minX-thickness,wallMaxX=maxX+thickness;
    const addNorthSegment=(name,x1,x2)=>{
      if(x2<=x1)throw new Error("Invalid maintenance room opening segment");
      addWall(name,new THREE.BoxGeometry(x2-x1,height,thickness),(x1+x2)*.5,
        minZ+thickness*.5,
        {minX:x1,maxX:x2,minZ,maxZ:minZ+thickness},true);
    };
    addNorthSegment("BoundaryNorthWest",wallMinX,openingLeft);
    addNorthSegment("BoundaryNorthEast",openingRight,wallMaxX);
    const lintelTop=new THREE.Mesh(
      new THREE.BoxGeometry(openingRight-openingLeft,height-ROOM_DOOR_HEIGHT,thickness),
      this.boundaryMaterial
    );
    lintelTop.name="BoundaryNorthMaintenanceLintel";
    lintelTop.position.set(doorCenterX,(height+ROOM_DOOR_HEIGHT)*.5,minZ+thickness*.5);
    lintelTop.castShadow=false;lintelTop.receiveShadow=false;lintelTop.userData.fixtureLightOccluder=true;
    this.boundaryGroup.add(lintelTop);this.wallOccluders.push(lintelTop);

    addWall("BoundarySouth",new THREE.BoxGeometry(width+2*thickness,height,thickness),
      midX,maxZ-thickness*.5,
      {minX:minX-thickness,maxX:maxX+thickness,minZ:maxZ-thickness,maxZ},true);
    addWall("BoundaryWest",new THREE.BoxGeometry(thickness,height,depth+2*thickness),
      minX+thickness*.5,midZ,
      {minX,minZ:minZ-thickness,maxX:minX+thickness,maxZ:maxZ+thickness},false);
    addWall("BoundaryEast",new THREE.BoxGeometry(thickness,height,depth+2*thickness),
      maxX-thickness*.5,midZ,
      {minX:maxX-thickness,maxX,minZ:minZ-thickness,maxZ:maxZ+thickness},false);

    this.buildOuterMaintenanceRoom(doorCenterX,minZ,thickness);
  }

  buildOuterMaintenanceRoom(centerX,minZ,boundaryThickness){
    const roomWidth=48,roomDepth=72,roomHeight=4.25,wallT=ROOM_WALL_THICKNESS;
    const frontZ=minZ+boundaryThickness,backZ=frontZ-roomDepth;
    const partitionZ=frontZ-FINAL_HALLWAY_LAYOUT.entryOffset;
    const approachDepth=frontZ-partitionZ+.6,approachCenterZ=(frontZ+partitionZ)*.5;
    const spanDepth=partitionZ-backZ,spanCenterZ=(partitionZ+backZ)*.5;
    this.maintenanceRoomFrontZ=frontZ;this.maintenanceRoomBackZ=backZ;
    this.maintenanceRoomCenterX=centerX;this.maintenanceRoomWidth=roomWidth;
    this.maintenanceRoomDepth=roomDepth;this.maintenanceRoomCenterZ=(backZ+frontZ)*.5;
    const room=this.maintenanceRoomGroup=new THREE.Group();
    room.name="OuterMaintenanceRoom";this.boundaryGroup.add(room);
    const addBox=(name,sx,sy,sz,x,y,z,material,host=room)=>{
      const mesh=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),material);
      mesh.name=name;mesh.position.set(x,y,z);mesh.castShadow=false;mesh.receiveShadow=true;
      mesh.userData.fixtureLightOccluder=true;host.add(mesh);return mesh;
    };
    const steel=new THREE.MeshStandardMaterial({color:0x343b3d,roughness:.88,metalness:.34});
    const bulkhead=new THREE.MeshStandardMaterial({color:0x202729,roughness:.96,metalness:.18});
    const voidMaterial=new THREE.MeshStandardMaterial({color:0x080d10,roughness:1,metalness:0});
    // Keep a solid approach, then open the old room floor into a deep shaft
    // beneath the bridge span. The bridge deck is built separately above it.
    addBox("MaintenanceRoomApproachDeck",roomWidth-.08,.08,approachDepth,
      centerX,-.025,approachCenterZ,this.materials.floor);
    addBox("MaintenanceBridgeAbyss",roomWidth+8,.8,spanDepth+12,
      centerX,-22,spanCenterZ,voidMaterial);
    const leftEdge=centerX-roomWidth*.5,rightEdge=centerX+roomWidth*.5;
    addBox("MaintenanceApproachLeftWall",wallT,roomHeight,approachDepth,
      leftEdge,roomHeight*.5,approachCenterZ,this.materials.wall);
    addBox("MaintenanceApproachRightWall",wallT,roomHeight,approachDepth,
      rightEdge,roomHeight*.5,approachCenterZ,this.materials.wall);
    this.boundaryWallBounds.push(
      {minX:leftEdge-wallT*.5,maxX:leftEdge+wallT*.5,minZ:partitionZ,maxZ:frontZ},
      {minX:rightEdge-wallT*.5,maxX:rightEdge+wallT*.5,minZ:partitionZ,maxZ:frontZ}
    );
    // Distant shaft walls and high ribs frame the open span without enclosing it.
    addBox("MaintenanceShaftLeftWall",.45,24,spanDepth+5,leftEdge,8,spanCenterZ,bulkhead);
    addBox("MaintenanceShaftRightWall",.45,24,spanDepth+5,rightEdge,8,spanCenterZ,bulkhead);
    addBox("MaintenanceShaftUpperBeam",roomWidth,1.2,1.1,centerX,18,partitionZ-1.2,steel);
    addBox("MaintenanceShaftUpperBeamFar",roomWidth,1.2,1.1,centerX,18,backZ+1.2,steel);
    for(let i=0;i<4;i++){
      const z=partitionZ-5-i*8.2;
      for(const side of [-1,1]){
        addBox("MaintenanceShaftRib",.65,19,.65,centerX+side*21.5,8.5,z,steel);
      }
      if(i!==2)addBox("MaintenanceShaftCrossRib",roomWidth-1,.5,.5,centerX,17.7,z,steel);
    }

    this.maintenanceEntryDoor=this.buildRoomDoor(room,centerX,frontZ,{
      doorHeight:ROOM_DOOR_HEIGHT,roomHeight,requiresPower:false,sealed:true,ownerChunk:null
    },this.boundaryWallBounds);
    const doorLeft=centerX-ROOM_DOOR_WIDTH*.5,doorRight=centerX+ROOM_DOOR_WIDTH*.5;
    addBox("MaintenanceRoomBackWallLeft",doorLeft-leftEdge,roomHeight,wallT,
      (leftEdge+doorLeft)*.5,roomHeight*.5,backZ,this.materials.wall);
    addBox("MaintenanceRoomBackWallRight",rightEdge-doorRight,roomHeight,wallT,
      (doorRight+rightEdge)*.5,roomHeight*.5,backZ,this.materials.wall);
    addBox("MaintenanceRoomBackDoorLintel",ROOM_DOOR_WIDTH,roomHeight-ROOM_DOOR_HEIGHT,wallT,
      centerX,(roomHeight+ROOM_DOOR_HEIGHT)*.5,backZ,this.materials.wall);
    this.boundaryWallBounds.push(
      {minX:leftEdge,maxX:doorLeft,minZ:backZ-wallT*.5,maxZ:backZ+wallT*.5},
      {minX:doorRight,maxX:rightEdge,minZ:backZ-wallT*.5,maxZ:backZ+wallT*.5}
    );
    this.maintenanceDoor=this.buildRoomDoor(room,centerX,backZ,{
      doorHeight:ROOM_DOOR_HEIGHT,roomHeight,requiresPower:true,sealed:true,ownerChunk:null
    },this.boundaryWallBounds);

    this.breakerRoomGroup=new THREE.Group();this.breakerRoomGroup.name="FinalHallwayBridge";
    this.breakerRoomGroup.visible=true;room.add(this.breakerRoomGroup);
    this.finalHallwayGroup=this.breakerRoomGroup;
    this.buildFinalHallway(centerX,backZ);
    this.boundaryWallBounds.push(...this.breakerRoomBounds);
  }

  buildFinalHallway(centerX,backZ){
    this.breakerRoomBounds=[];
    this.breakerRoomLights=[];
    const group=this.finalHallwayGroup||this.breakerRoomGroup;
    const layout=FINAL_HALLWAY_LAYOUT;
    const bridgeWidth=layout.bridgeWidth;
    const leftX=centerX-bridgeWidth*.5,rightX=centerX+bridgeWidth*.5;
    const partitionZ=this.maintenanceRoomFrontZ-layout.entryOffset;
    const depth=partitionZ-backZ,midZ=(partitionZ+backZ)*.5;
    const trussX=bridgeWidth*.5+.35,trussHeight=layout.trussHeight;
    let seed=0x41b7d39;
    const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};

    const steel=new THREE.MeshStandardMaterial({color:0x3b4649,roughness:.79,metalness:.68});
    const darkSteel=new THREE.MeshStandardMaterial({color:0x1e282b,roughness:.9,metalness:.54});
    const rust=new THREE.MeshStandardMaterial({color:0x704638,roughness:.94,metalness:.38});
    const rustDark=new THREE.MeshStandardMaterial({color:0x392d29,roughness:.97,metalness:.22});
    const deckMaterials=[
      new THREE.MeshStandardMaterial({color:0x424b4d,roughness:.92,metalness:.52}),
      new THREE.MeshStandardMaterial({color:0x343d40,roughness:.94,metalness:.48}),
      new THREE.MeshStandardMaterial({color:0x514a40,roughness:.96,metalness:.34})
    ];
    const hazard=new THREE.MeshStandardMaterial({color:0x9a793d,roughness:.94,metalness:.18});
    const lampHousing=new THREE.MeshStandardMaterial({color:0x20282a,roughness:.82,metalness:.45});
    this.breakerRoomLightMaterial=new THREE.MeshStandardMaterial({
      color:0x6b4a30,emissive:0x6d3218,emissiveIntensity:.45,roughness:.48,metalness:.24
    });

    const addBox=(name,sx,sy,sz,x,y,z,material,rotation=null)=>{
      const mesh=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),material);
      mesh.name=name;mesh.position.set(x,y,z);
      if(rotation)mesh.rotation.set(rotation.x||0,rotation.y||0,rotation.z||0);
      mesh.castShadow=false;mesh.receiveShadow=true;group.add(mesh);return mesh;
    };
    const addBeam=(name,start,end,width,height,material)=>{
      const a=new THREE.Vector3(...start),b=new THREE.Vector3(...end);
      const direction=new THREE.Vector3().subVectors(b,a);
      const mesh=new THREE.Mesh(new THREE.BoxGeometry(direction.length(),height,width),material);
      mesh.name=name;mesh.position.copy(a).add(b).multiplyScalar(.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(1,0,0),direction.normalize());
      mesh.castShadow=false;mesh.receiveShadow=true;group.add(mesh);return mesh;
    };
    const addCable=(name,start,end,radius,material)=>{
      const a=new THREE.Vector3(...start),b=new THREE.Vector3(...end);
      const direction=new THREE.Vector3().subVectors(b,a);
      const mesh=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,direction.length(),8),material);
      mesh.name=name;mesh.position.copy(a).add(b).multiplyScalar(.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),direction.normalize());
      group.add(mesh);return mesh;
    };
    const addRailCollision=(x,z0,z1)=>{
      this.breakerRoomBounds.push({minX:x-.17,maxX:x+.17,minZ:Math.min(z0,z1),maxZ:Math.max(z0,z1)});
    };

    // Six lanes of heavy plates. The center remains crossable; missing outer
    // plates expose the dark shaft and leave folded, rusted fragments behind.
    const panelCount=Math.ceil(depth/layout.deckPanelLength);
    const panelLength=depth/panelCount,columns=6,panelWidth=(bridgeWidth-.28)/columns;
    for(let row=0;row<panelCount;row++){
      const z=partitionZ-(row+.5)*panelLength;
      for(let col=0;col<columns;col++){
        const x=leftX+.14+(col+.5)*panelWidth;
        const edge=col===0||col===columns-1;
        const missing=edge&&((col===0&&[2,6,9].includes(row))||(col===columns-1&&[4,8].includes(row)));
        if(missing){
          addBox("BridgeBrokenDeckStub",panelWidth*.72,.10,panelLength*.52,
            x+(col===0?.19:-.19),-.12,z+(row%2?.34:-.34),rust,
            {x:(row%2?.10:-.08),z:(col===0?.22:-.22)});
          continue;
        }
        const plate=addBox("BridgeDeckPlate",panelWidth-.055,.14,panelLength-.07,
          x,.015,z,deckMaterials[(row+col)%deckMaterials.length],{z:(random()-.5)*.012});
        plate.userData.bridgeDeckPlate=true;
        if(random()<.22){
          addBox("BridgeDeckRustPatch",panelWidth*.55,.012,panelLength*.38,
            x+(random()-.5)*.22,.091,z+(random()-.5)*.32,rustDark,{z:(random()-.5)*.04});
        }
      }
    }

    // Heavy I-girders and transverse members make the bridge look load-bearing.
    for(const x of [centerX-4.18,centerX-1.42,centerX+1.42,centerX+4.18]){
      addBeam("BridgeMainLongitudinalGirder",[x,-.28,partitionZ],[x,-.28,backZ],.42,.58,steel);
      addBeam("BridgeGirderLowerFlange",[x,-.59,partitionZ],[x,-.59,backZ],.66,.11,darkSteel);
    }
    const crossCount=Math.ceil(depth/2.7);
    for(let i=0;i<=crossCount;i++){
      const z=partitionZ-i*depth/crossCount;
      addBeam("BridgeTransverseCrossbeam",[leftX-.25,-.34,z],[rightX+.25,-.34,z],.30,.38,
        i%3===0?rust:darkSteel);
    }

    // Tall steel side trusses with one missing diagonal and a sheared rail section.
    for(const side of [-1,1]){
      const x=centerX+side*trussX;
      addBeam("BridgeTrussBottomChord",[x,.18,partitionZ],[x,.18,backZ],.28,.34,darkSteel);
      addBeam("BridgeTrussTopChord",[x,trussHeight,partitionZ],[x,trussHeight,backZ],.30,.38,steel);
      for(let i=0;i<=layout.supportFrames;i++){
        const z=partitionZ-i*depth/layout.supportFrames;
        addBeam("BridgeTrussVertical",[x,.22,z],[x,trussHeight,z],.24,.28,i===3?rust:steel);
        if(i<layout.supportFrames){
          const nextZ=partitionZ-(i+1)*depth/layout.supportFrames;
          if(!(i===4&&side===-1)){
            addBeam("BridgeTrussDiagonal",[x,.25,z],[x,trussHeight,nextZ],.19,.24,side===1&&i===2?rust:darkSteel);
          }
          if(i!==1||side!==-1){
            addBeam("BridgeTrussDiagonal",[x,trussHeight,z],[x,.25,nextZ],.17,.22,steel);
          }
        }
      }
      const railSegments=layout.supportFrames+1;
      for(let i=0;i<railSegments;i++){
        const z0=partitionZ-i*depth/railSegments,z1=partitionZ-(i+1)*depth/railSegments;
        const damaged=(side===-1&&i===2)||(side===1&&i===4);
        if(!damaged){
          const railX=centerX+side*(bridgeWidth*.5-.12);
          addBeam("BridgeHandrail",[railX,1.12,z0],[railX,1.12,z1],.12,.12,steel);
          addRailCollision(railX,z0,z1);
        }else{
          const railX=centerX+side*(bridgeWidth*.5-.12);
          addBeam("BridgeCollapsedHandrail",[railX,1.0,z0],[railX+(side===-1?.72:-.62),.32,(z0+z1)*.5],.13,.13,rust);
          addBeam("BridgeBrokenToeRail",[railX,.12,z0],[railX,.12,z1],.16,.18,rust);
          addRailCollision(railX,z0,z1);
        }
      }
      for(let i=0;i<=layout.supportFrames*2;i++){
        const z=partitionZ-i*depth/(layout.supportFrames*2);
        const damaged=(side===1&&i===7)||(side===-1&&i===4);
        if(!damaged){
          const railX=centerX+side*(bridgeWidth*.5-.12);
          addBeam("BridgeRailingPost",[railX,.14,z],[railX,1.12,z],.10,.10,steel);
        }
      }
    }

    // Overhead cross-ties keep the truss rigid, but one has collapsed.
    for(let i=0;i<=layout.supportFrames;i++){
      const z=partitionZ-i*depth/layout.supportFrames;
      if(i!==3)addBeam("BridgeOverheadCrossTie",
        [centerX-trussX,trussHeight,z],[centerX+trussX,trussHeight,z],.22,.24,darkSteel);
      if(i===1||i===4){
        const bend=i===1?1:-1;
        addCable("BridgeDanglingCable",
          [centerX+trussX*.86,trussHeight-.25,z],
          [centerX+trussX*.86+.65*bend,1.15,z-1.8],.035,rust);
      }
    }

    // Deep supports descend into the dark; one is visibly torn away.
    for(const side of [-1,1]){
      for(let i=1;i<=3;i++){
        const z=partitionZ-i*depth/4,x=centerX+side*5.65;
        if(i===2&&side===1){
          addBeam("BridgeShearedSupport",[x,-7,z],[x+side*.85,-.25,z+.7],.42,.48,rust);
        }else{
          addBeam("BridgeDeepSupport",[x,-16,z],[x,-.25,z],.48,.52,darkSteel);
        }
      }
    }
    for(const [x,z,angle] of [
      [leftX+.48,partitionZ-depth*.24,-.38],
      [rightX-.42,partitionZ-depth*.65,.42]
    ]){
      addBox("BridgeHangingPlate",1.25,.10,2.05,x,-.62,z,rust,{z:angle});
      addCable("BridgeHangingPlateCable",[x,-.18,z],[x+.35,-2.2,z-.35],.028,darkSteel);
    }

    // Faded threshold markings and battered span identification.
    for(let i=0;i<8;i++){
      addBox("BridgeThresholdStripe",.22,.012,.66,leftX+.55+i*1.04,.095,
        partitionZ-.52,i%2?darkSteel:hazard,{y:-.10});
    }
    const addSign=(name,label,x,y,z,rotationY=0)=>{
      const canvas=document.createElement("canvas");canvas.width=768;canvas.height=192;
      const ctx=canvas.getContext("2d");ctx.fillStyle="#252d30";ctx.fillRect(0,0,768,192);
      ctx.fillStyle="#6e6550";ctx.font="700 46px ui-monospace,monospace";
      ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(label,384,96,700);
      const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
      const mesh=new THREE.Mesh(new THREE.PlaneGeometry(2.8,.70),
        new THREE.MeshStandardMaterial({map:texture,roughness:.92,metalness:.24,side:THREE.DoubleSide}));
      mesh.name=name;mesh.position.set(x,y,z);mesh.rotation.y=rotationY;group.add(mesh);
    };
    addSign("BridgeSpanSign","SPAN 04  /  LOAD LIMIT 5T",centerX,trussHeight-.55,partitionZ-1.2);
    addSign("BridgeExitSign","FAR ACCESS  /  MANUAL RELEASE",centerX,2.7,backZ+1.0,Math.PI);

    // A battered lever on the right truss replaces the old wall-mounted panel.
    const panelZ=backZ+3.25,panelX=rightX-.16;
    addBox("BridgeReleaseHousing",.24,1.05,.82,panelX,1.24,panelZ,darkSteel);
    addBox("BridgeReleaseRim",.28,1.13,.90,panelX-.03,1.24,panelZ,rust);
    const face=new THREE.Mesh(new THREE.PlaneGeometry(.62,.80),
      new THREE.MeshStandardMaterial({color:0x3a2924,roughness:.9,metalness:.2,side:THREE.DoubleSide}));
    face.name="FinalHallwayReleasePanelFace";face.position.set(panelX-.17,1.24,panelZ);
    face.rotation.y=-Math.PI*.5;group.add(face);
    const lever=new THREE.Mesh(new THREE.CylinderGeometry(.065,.065,.72,10),rust);
    lever.name="BridgeEmergencyLever";lever.position.set(panelX-.34,1.08,panelZ-.1);
    lever.rotation.z=-.42;group.add(lever);
    const grip=new THREE.Mesh(new THREE.SphereGeometry(.13,14,10),hazard);
    grip.name="FinalHallwayEmergencyRelease";grip.position.set(panelX-.40,.78,panelZ-.25);
    grip.userData.interactable={type:"finalHallwayRelease",prompt:"Pull the bridge release lever"};
    group.add(grip);
    const indicatorMaterial=new THREE.MeshStandardMaterial({
      color:0x9c2c26,roughness:.34,emissive:0x6b1712,emissiveIntensity:.8
    });
    const indicator=new THREE.Mesh(new THREE.SphereGeometry(.06,12,10),indicatorMaterial);
    indicator.name="FinalHallwayReleaseIndicator";indicator.position.set(panelX-.34,1.63,panelZ);
    group.add(indicator);
    this.finalHallwayControl=grip;this.breakerRoomAlarmMaterial=indicatorMaterial;
    this.finalHallwayState={
      minX:leftX,maxX:rightX,minZ:backZ,maxZ:partitionZ,backZ,
      entered:false,started:false,released:false,escaped:false,elapsed:0,statusMaterial:indicatorMaterial
    };

    // Caged amber work lamps replace the corridor fluorescents.
    for(let i=0;i<layout.lightCount;i++){
      const z=partitionZ-(i+.5)*depth/layout.lightCount,side=i%2===0?-1:1;
      const x=centerX+side*(trussX-.30);
      addBox("BridgeWorkLampHousing",.48,.34,.48,x,trussHeight-.25,z,lampHousing);
      addBox("BridgeWorkLampLens",.30,.10,.30,x,trussHeight-.25,z,this.breakerRoomLightMaterial);
      const light=new THREE.PointLight(0xffbd79,0,16,2);
      light.position.set(x,trussHeight-.62,z);light.visible=false;group.add(light);
      this.breakerRoomLights.push({light,baseIntensity:2.2,phase:i*.91});
    }

    for(const name of ["MaintenanceRoomBackWallLeft","MaintenanceRoomBackWallRight","MaintenanceRoomBackDoorLintel"]){
      const wallSection=this.maintenanceRoomGroup?.getObjectByName(name);
      if(wallSection)wallSection.material=darkSteel;
    }
    this.breakerRoomBeacon=null;
  }

  markFinalHallwayEntry(px,pz){
    const state=this.finalHallwayState;
    if(!isInsideFinalHallway(px,pz,state))return false;
    state.entered=true;
    return true;
  }

  startFinalHallwayEncounter(){
    const state=this.finalHallwayState;
    if(!canReleaseFinalHallway(state))return false;
    state.started=true;state.elapsed=0;return true;
  }

  updateFinalHallway(dt,px,pz,enabled=true){
    const state=this.finalHallwayState;
    if(!state||!enabled)return;
    this.markFinalHallwayEntry(px,pz);
    if(state.entered&&!state.released)state.elapsed+=Math.max(0,dt||0);
    if(hasCrossedFinalHallwayExit({
      released:state.released,
      doorOpen:(this.maintenanceDoor?.openProgress||0)>.70,
      playerZ:pz,backZ:state.backZ
    }))state.escaped=true;
  }

  buildRoomDoor(parent,centerX,frontZ,options={},boundsTarget=null){
    const doorWidth=ROOM_DOOR_WIDTH,doorHeight=options.doorHeight||ROOM_DOOR_HEIGHT;
    const frameMat=this.roomDoorTrimMaterial,metalMat=this.roomDoorMetalMaterial;
    const addBox=(name,sx,sy,sz,x,y,z,material,host=parent)=>{
      const mesh=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),material);
      mesh.name=name;mesh.position.set(x,y,z);mesh.castShadow=false;mesh.receiveShadow=true;host.add(mesh);return mesh;
    };
    addBox("RoomDoorFrameLeft",.12,doorHeight,.28,centerX-doorWidth*.5-.06,doorHeight*.5,frontZ,frameMat);
    addBox("RoomDoorFrameRight",.12,doorHeight,.28,centerX+doorWidth*.5+.06,doorHeight*.5,frontZ,frameMat);
    addBox("RoomDoorFrameTop",doorWidth+.16,.12,.28,centerX,doorHeight+.06,frontZ,frameMat);

    const pivot=new THREE.Group();pivot.name=options.requiresPower?"MaintenanceRoomDoor":"ProceduralRoomDoor";
    pivot.position.set(centerX-doorWidth*.5,0,frontZ);parent.add(pivot);
    addBox("RoomDoorPanel",doorWidth-.07,doorHeight-.06,.13,doorWidth*.5,doorHeight*.5,0,this.roomDoorMaterial,pivot);
    addBox("RoomDoorVisionGlass",.36,.47,.025,doorWidth*.5,doorHeight*.72,.079,this.roomDoorGlassMaterial,pivot);
    addBox("RoomDoorVisionFrameTop",.44,.045,.035,doorWidth*.5,doorHeight*.72+.255,.088,metalMat,pivot);
    addBox("RoomDoorVisionFrameBottom",.44,.045,.035,doorWidth*.5,doorHeight*.72-.255,.088,metalMat,pivot);
    addBox("RoomDoorHandle",.24,.055,.06,doorWidth*.73,doorHeight*.48,.10,metalMat,pivot);
    const bounds={minX:centerX-doorWidth*.5,maxX:centerX+doorWidth*.5,minZ:frontZ-.10,maxZ:frontZ+.10};
    const state={
      group:pivot,ownerChunk:options.ownerChunk||null,centerX,frontZ,doorZ:frontZ,face:1,doorWidth,doorHeight,
      requiresPower:Boolean(options.requiresPower),sealed:Boolean(options.sealed),unlocked:!options.requiresPower,targetOpen:false,openProgress:0,
      rotationSign:1,collisionBounds:bounds,closedCollisionBounds:{...bounds},
      toggle(){
        if(this.sealed)return false;
        if(this.requiresPower&&!this.unlocked)return false;
        this.targetOpen=!this.targetOpen;return true;
      }
    };
    const interactable={
      type:"roomDoor",
      prompt:state.sealed?"View end credits":state.requiresPower&&!state.unlocked?"Door has no power":"Open door",
      doorState:state,toggle:()=>state.toggle(),isOpen:()=>state.openProgress>.82
    };
    state.interactable=interactable;pivot.userData.interactable=interactable;
    if(boundsTarget)boundsTarget.push(bounds);
    this.roomDoors.push(state);
    return state;
  }

  buildProceduralRoom(group,room,cx,cz){
    const left=(cx*CHUNK_CELLS+room.x0)*CELL;
    const back=(cz*CHUNK_CELLS+room.z0)*CELL;
    const width=room.w*CELL,depth=room.h*CELL;
    const right=left+width,front=back+depth;
    const centerX=(left+right)*.5,centerZ=(back+front)*.5;
    const wallT=ROOM_WALL_THICKNESS;
    const roomHeight=ROOM_HEIGHT;
    const bounds=group.userData.roomWallBounds;
    const addBox=(name,sx,sy,sz,x,y,z,material)=>{
      const mesh=new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz),material);
      mesh.name=name;mesh.position.set(x,y,z);mesh.castShadow=false;mesh.receiveShadow=true;group.add(mesh);return mesh;
    };
    const addBound=(minX,maxX,minZ,maxZ)=>bounds.push({minX,maxX,minZ,maxZ});
    const floor=new THREE.Mesh(new THREE.BoxGeometry(width-.15,.065,depth-.15),this.materials.floor);
    floor.name="ServiceRoomFloor";
    floor.position.set(centerX,-.02,centerZ);group.add(floor);
    addBox("RoomBackWall",width,roomHeight,wallT,centerX,roomHeight*.5,back,this.materials.wall);
    addBound(left,right,back-wallT*.5,back+wallT*.5);

    if(room.kind==="door"){
      addBox("RoomLeftWall",wallT,roomHeight,depth,left,roomHeight*.5,centerZ,this.materials.wall);
      addBox("RoomRightWall",wallT,roomHeight,depth,right,roomHeight*.5,centerZ,this.materials.wall);
      addBound(left-wallT*.5,left+wallT*.5,back,front);
      addBound(right-wallT*.5,right+wallT*.5,back,front);
      const doorLeft=centerX-ROOM_DOOR_WIDTH*.5,doorRight=centerX+ROOM_DOOR_WIDTH*.5;
      const leftWidth=doorLeft-left,rightWidth=right-doorRight;
      if(leftWidth>.1){
        addBox("RoomFrontWallLeft",leftWidth,roomHeight,wallT,(left+doorLeft)*.5,roomHeight*.5,front,this.materials.wall);
        addBound(left,doorLeft,front-wallT*.5,front+wallT*.5);
      }
      if(rightWidth>.1){
        addBox("RoomFrontWallRight",rightWidth,roomHeight,wallT,(doorRight+right)*.5,roomHeight*.5,front,this.materials.wall);
        addBound(doorRight,right,front-wallT*.5,front+wallT*.5);
      }
      addBox("RoomFrontLintel",ROOM_DOOR_WIDTH,roomHeight-ROOM_DOOR_HEIGHT,wallT,
        centerX,(roomHeight+ROOM_DOOR_HEIGHT)*.5,front,this.materials.wall);
      const roof=new THREE.Mesh(new THREE.BoxGeometry(width,.12,depth),this.materials.ceiling);
      roof.name="RoomCeiling";roof.position.set(centerX,roomHeight,centerZ);group.add(roof);
      this.buildRoomDoor(group,centerX,front,{
        doorHeight:ROOM_DOOR_HEIGHT,roomHeight,ownerChunk:group
      },bounds).ownerChunk=group;
    }
  }

  setMaintenancePuzzleType(_type,seed=1){
    this.maintenancePuzzleType="breakers"; // retain the legacy save identifier
    this.maintenancePuzzleSeed=(Number(seed)>>>0);
    this.breakerProgress=0;this.breakerFailTimer=0;
    for(const door of this.roomDoors){
      if(!door)continue;
      door.targetOpen=false;door.openProgress=0;
      if(door.group)door.group.rotation.y=0;
      if(door.closedCollisionBounds)Object.assign(door.collisionBounds,door.closedCollisionBounds);
    }
    if(this.maintenanceDoor)this.maintenanceDoor.unlocked=false;
    for(const bound of this.breakerRoomBounds){
      const index=this.boundaryWallBounds.indexOf(bound);
      if(index>=0)this.boundaryWallBounds.splice(index,1);
    }
    this.boundaryWallBounds.push(...this.breakerRoomBounds);
    if(this.finalHallwayGroup)this.finalHallwayGroup.visible=true;
    if(this.finalHallwayState){
      Object.assign(this.finalHallwayState,{entered:false,started:false,released:false,escaped:false,elapsed:0});
      if(this.finalHallwayControl)this.finalHallwayControl.visible=true;
      this.finalHallwayState.statusMaterial?.color.setHex(0x9c2c26);
      this.finalHallwayState.statusMaterial?.emissive.setHex(0x6b1712);
    }
  }

  restoreMaintenancePuzzleState(state={}){
    const roomDoor=this.breakerRoomDoor;
    if(roomDoor){
      roomDoor.targetOpen=Boolean(state.breakerRoomDoorOpen);
      roomDoor.openProgress=roomDoor.targetOpen?1:0;
      if(roomDoor.group)roomDoor.group.rotation.y=roomDoor.openProgress*Math.PI*.49*roomDoor.rotationSign;
      if(roomDoor.closedCollisionBounds&&roomDoor.collisionBounds){
        Object.assign(roomDoor.collisionBounds,roomDoor.openProgress>.82
          ?{minX:1e9,maxX:1e9+1,minZ:1e9,maxZ:1e9+1}
          :roomDoor.closedCollisionBounds);
      }
    }
    if(state.unlocked){
      this.completeMaintenancePuzzle(this.maintenancePuzzleType);
      if(this.finalHallwayState){
        this.finalHallwayState.entered=true;
        this.finalHallwayState.started=true;
        this.finalHallwayState.escaped=true;
      }
      return;
    }
    this.breakerProgress=0;
    if(this.finalHallwayState){
      Object.assign(this.finalHallwayState,{entered:false,started:false,released:false,escaped:false,elapsed:0});
      if(this.finalHallwayControl)this.finalHallwayControl.visible=true;
      this.finalHallwayState.statusMaterial?.color.setHex(0x9c2c26);
      this.finalHallwayState.statusMaterial?.emissive.setHex(0x6b1712);
    }
  }

  completeMaintenancePuzzle(type=this.maintenancePuzzleType){
    if(type!==this.maintenancePuzzleType||!this.maintenanceDoor)return false;
    this.maintenanceDoor.unlocked=true;this.maintenanceDoor.targetOpen=true;
    if(this.maintenanceDoor.interactable)this.maintenanceDoor.interactable.prompt="Open door";
    if(this.finalHallwayState){
      this.finalHallwayState.released=true;
      this.finalHallwayState.statusMaterial?.color.setHex(0x81d7a2);
      this.finalHallwayState.statusMaterial?.emissive.setHex(0x247846);
    }
    if(this.finalHallwayControl)this.finalHallwayControl.visible=false;
    return true;
  }

  // -- chunk lifecycle -------------------------------------------------------

  spawnChunk(cx, cz) {
    const data=generateChunk(cx,cz,this.seed);
    const group=this.buildChunkMeshes(data,cx,cz);
    const wallBounds=data.walls.map(w=>{
      if(w.horiz){
        const minX=w.x*CELL,maxX=(w.x+w.len)*CELL;
        const midZ=(w.z+.5)*CELL,halfT=WALL_T*.5;
        return {minX,maxX,minZ:midZ-halfT,maxZ:midZ+halfT};
      }
      const midX=(w.x+.5)*CELL,halfT=WALL_T*.5;
      const minZ=w.z*CELL,maxZ=(w.z+w.len)*CELL;
      return {minX:midX-halfT,maxX:midX+halfT,minZ,maxZ};
    });
    wallBounds.push(...(group.userData.roomWallBounds||[]));
    for(const state of (group.userData.roomDoorStates||[])){
      state.ownerChunk=group;
      wallBounds.push(state.collisionBounds);
    }
    this.root.add(group);
    this.chunks.set(cellKey(cx,cz),{data,group,wallBounds});
  }

  disposeChunk(key) {
    const entry = this.chunks.get(key);
    if (!entry) return;
    this.root.remove(entry.group);
    // Detached children keep their .parent, so check live root membership.
    this.wallOccluders=this.wallOccluders.filter(mesh=>
      mesh.parent && this.root.children.includes(mesh.parent)
    );
    entry.group.traverse((o) => {
      if (o.isMesh && o.geometry !== this.floorGeo && o.geometry !== this.ceilGeo) {
        o.geometry.dispose();
      }
    });

    this.fixtureLights = this.fixtureLights.filter(item=>
      item.light.parent && this.root.children.includes(item.light.parent)
    );
    this.roomDoors=this.roomDoors.filter(door=>door.ownerChunk!==entry.group);
    this.chunks.delete(key);
  }

  setQualityPreset(preset){
    configureWorldQuality(preset);this.streamNeedsWork=true;this.lastChunkBuildAt=0;
    const effective=worldQualityPreset==="auto"?(LOW_END_DEVICE?"low":"high"):worldQualityPreset;
    const anisotropy=Math.min(this.maxAnisotropy,WORLD_QUALITY_PROFILES[effective]?.anisotropy||8);
    for(const material of Object.values(this.materials)){const map=material?.map;if(map){map.anisotropy=anisotropy;map.needsUpdate=true;}}
  }

  // Called every frame with the player position.
  updateFixtureLights(px,pz){
    const now=performance.now();
    const interval=LIGHT_INTERVAL;

    if(now-this.fixtureLightLastUpdate<interval) return;
    this.fixtureLightLastUpdate=now;

    this.fixtureLights=this.fixtureLights.filter(item=>
      item.light.parent && this.root.children.includes(item.light.parent)
    );
    this.wallOccluders=this.wallOccluders.filter(mesh=>
      mesh.parent && this.root.children.includes(mesh.parent)
    );

    const flickerTime=now*.003;
    const lightBudget=LIGHT_BUDGET;
    const camera=this.fixtureLightCamera;
    if(camera){
      camera.updateMatrixWorld(true);
      this.fixtureLightProjectionView.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse
      );
      this.fixtureLightFrustum.setFromProjectionMatrix(this.fixtureLightProjectionView);
      camera.getWorldPosition(this.fixtureLightViewOrigin);
    }
    const nearestLights=this.fixtureLights
      .map(item=>({
        item,
        distanceSq:(item.x-px)*(item.x-px)+(item.z-pz)*(item.z-pz)
      }))
      .filter(entry=>{
        // Increase the activation range and only spend real-light budget on
        // fixtures actually in the camera's view, not lamps behind the player.
        const range=entry.item.light.distance||48;
        if(entry.distanceSq>range*range) return false;
        // Within this local radius, keep the fixture illuminated regardless of
        // camera direction. Farther fixtures can still turn on when in view.
        if(!camera || entry.distanceSq<=FIXTURE_LOCAL_ON_RADIUS*FIXTURE_LOCAL_ON_RADIUS) return true;
        entry.item.light.getWorldPosition(this.fixtureLightTarget);
        this.fixtureLightSphere.center.copy(this.fixtureLightTarget);
        return this.fixtureLightFrustum.intersectsSphere(this.fixtureLightSphere);
      })
      .sort((a,b)=>a.distanceSq-b.distanceSq)
      .slice(0,lightBudget);
    const activeLights=new Set(nearestLights.map(entry=>entry.item));

    for(const item of this.fixtureLights){
      const active=activeLights.has(item)&&this.breakerFailTimer<=0;
      item.light.visible=active;
      if(!active){
        item.light.intensity=0;
        continue;
      }
      const flicker=item.cracked
        ? .88+.10*Math.sin(flickerTime*item.flickerSpeed+item.phase)
        : .95+.035*Math.sin(flickerTime*item.flickerSpeed+item.phase);

      item.light.intensity=item.baseIntensity*flicker;
    }
  }

  update(px, pz) {
    this.updateFixtureLights(px,pz);
    const pcx = Math.floor(px / CHUNK_SIZE);
    const pcz = Math.floor(pz / CHUNK_SIZE);

    const movedChunk=pcx!==this.lastStreamCX || pcz!==this.lastStreamCZ;

    if(movedChunk){
      this.lastStreamCX=pcx;
      this.lastStreamCZ=pcz;
      this.streamNeedsWork=true;
    }

    if(!this.streamNeedsWork){
      return;
    }

    // Chunk meshes require CPU-side geometry creation and merging. Space builds
    // apart so streaming cannot produce a burst of expensive work in adjacent frames.
    const now=performance.now();
    const buildInterval=CHUNK_BUILD_INTERVAL;
    if(this.lastChunkBuildAt && now-this.lastChunkBuildAt<buildInterval) return;

    const missing = [];
    for (let dz = -R_GENERATE; dz <= R_GENERATE; dz++) {
      for (let dx = -R_GENERATE; dx <= R_GENERATE; dx++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        if (
          cx < MAP_MIN_CHUNK || cx > MAP_MAX_CHUNK ||
          cz < MAP_MIN_CHUNK || cz > MAP_MAX_CHUNK
        ) continue;
        if (!this.chunks.has(cellKey(cx, cz))) {
          missing.push([cx, cz, dx * dx + dz * dz]);
        }
      }
    }
    missing.sort((a, b) => a[2] - b[2]);
    let built=0;
    for (const [cx, cz] of missing) {
      if(built>=1) break;
      this.spawnChunk(cx, cz);
      built++;
    }
    if(built) this.lastChunkBuildAt=performance.now();

    this.streamNeedsWork=missing.length>built;

    // Dispose chunks beyond the dispose radius.
    for (const [key, entry] of this.chunks) {
      const d = Math.max(
        Math.abs(entry.data.cx - pcx),
        Math.abs(entry.data.cz - pcz)
      );
      if (d > R_DISPOSE) this.disposeChunk(key);
    }
  }

  // -- collision -------------------------------------------------------------

  isCellBlocked(ax, az) {
    const chunk = this.chunks.get(
      cellKey(Math.floor(ax / CHUNK_CELLS), Math.floor(az / CHUNK_CELLS))
    );
    return chunk ? chunk.data.cells.has(cellKey(ax, az)) : false;
  }

  updateRoomDoors(dt){
    this.breakerFailTimer=Math.max(0,this.breakerFailTimer-dt);
    const breakerRoomLightsOn=Boolean(
      this.breakerRoomDoor &&
      this.breakerRoomDoor.openProgress>.05 &&
      this.breakerFailTimer<=0
    );
    // The fluorescent strips are dark when the door is shut. Opening it wakes
    // the fixtures and their actual light sources together.
    this.breakerRoomLightMaterial.color.setHex(
      breakerRoomLightsOn?0xffe8b5:0x353328
    );
    this.breakerRoomLightMaterial.emissive.setHex(
      breakerRoomLightsOn?0xffd98d:0x000000
    );
    this.breakerRoomLightMaterial.emissiveIntensity=breakerRoomLightsOn?1.05:0;
    const lightFlickerTime=performance.now()*.004;
    if(this.breakerRoomAlarmMaterial){
      const active=Boolean(this.finalHallwayState?.entered&&!this.finalHallwayState?.released);
      const released=Boolean(this.finalHallwayState?.released);
      this.breakerRoomAlarmMaterial.color.setHex(released?0x81d7a2:0x9c2c26);
      this.breakerRoomAlarmMaterial.emissive.setHex(released?0x247846:0x6b1712);
      this.breakerRoomAlarmMaterial.emissiveIntensity=active
        ?(1.0+.35*Math.sin(lightFlickerTime*2.2))
        :(released ? .92 : (.70+.12*Math.sin(lightFlickerTime*.8)));
    }
    for(const item of this.breakerRoomLights){
      item.light.visible=breakerRoomLightsOn;
      item.light.intensity=breakerRoomLightsOn
        ? item.baseIntensity*(.97+.03*Math.sin(lightFlickerTime+item.phase))
        : 0;
    }
    for(const door of this.roomDoors){
      if(!door.group?.parent)continue;
      if(door.sealed)door.targetOpen=false;
      const direction=door.targetOpen?1:-1;
      door.openProgress=THREE.MathUtils.clamp(door.openProgress+direction*dt*2.6,0,1);
      door.group.rotation.y=door.openProgress*Math.PI*.49*door.rotationSign;
      if(door.openProgress>.82){
        Object.assign(door.collisionBounds,{minX:1e9,maxX:1e9+1,minZ:1e9,maxZ:1e9+1});
      }else{
        Object.assign(door.collisionBounds,door.closedCollisionBounds);
      }
      if(door.interactable){
        door.interactable.prompt=door.sealed
          ?"View end credits"
          :door.requiresPower&&!door.unlocked
          ?"Find the emergency release in the final hallway"
          :door===this.breakerRoomDoor
            ?(door.targetOpen?"Close final hallway":"Enter final hallway")
            :(door.targetOpen?"Close door":"Open door");
      }
    }
  }
  // Return the actual axis-aligned wall rectangles near a world position.
  // Collision uses these real bounds instead of treating an entire 4m cell as solid.
  getNearbyWallBounds(px, pz, radius = 1.0) {
    const minCx = Math.floor((px - radius) / CHUNK_SIZE);
    const maxCx = Math.floor((px + radius) / CHUNK_SIZE);
    const minCz = Math.floor((pz - radius) / CHUNK_SIZE);
    const maxCz = Math.floor((pz + radius) / CHUNK_SIZE);

    this.wallQueryScratch.length = 0;
    const query = {
      minX: px - radius, maxX: px + radius,
      minZ: pz - radius, maxZ: pz + radius
    };
    const overlaps = bounds =>
      bounds.maxX >= query.minX && bounds.minX <= query.maxX &&
      bounds.maxZ >= query.minZ && bounds.minZ <= query.maxZ;

    for (const bounds of this.boundaryWallBounds) {
      if (overlaps(bounds)) this.wallQueryScratch.push(bounds);
    }

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const entry = this.chunks.get(cellKey(cx, cz));
        if (!entry) continue;
        for (const bounds of entry.wallBounds) {
          if (overlaps(bounds)) this.wallQueryScratch.push(bounds);
        }
      }
    }

    return this.wallQueryScratch;
  }

  // -- mesh building ---------------------------------------------------------

  buildChunkMeshes(data, cx, cz) {
    const group = new THREE.Group();
    const ox = cx * CHUNK_SIZE;
    const oz = cz * CHUNK_SIZE;
    const mid = CHUNK_SIZE / 2;

    group.userData.roomWallBounds=[];
    group.userData.roomDoorStates=[];
    const floor=new THREE.Mesh(this.floorGeo,this.materials.floor);
    floor.position.set(ox+mid,0,oz+mid);
    floor.name="BackroomsFloor";
    group.add(floor);

    const ceiling = new THREE.Mesh(this.ceilGeo, this.materials.ceiling);
    ceiling.position.set(ox + mid, WALL_H, oz + mid);
    group.add(ceiling);

    let wallMesh=null;
    if (data.walls.length > 0) {
      const geos = data.walls.map((w) => {
        const g = wallGeometry(w.len, w.horiz);
        g.translate(
          (w.x + (w.horiz ? w.len / 2 : 0.5)) * CELL,
          0,
          (w.z + (w.horiz ? 0.5 : w.len / 2)) * CELL
        );
        return g;
      });
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      wallMesh=new THREE.Mesh(merged, this.materials.wall);
      wallMesh.name="BackroomsWallOccluder";
      wallMesh.userData.fixtureLightOccluder=true;
      group.add(wallMesh);
      this.wallOccluders.push(wallMesh);
    }

    this.buildRuinDressing(group,data,cx,cz);
    for(const room of (data.rooms||[])) this.buildProceduralRoom(group,room,cx,cz);
    group.userData.roomDoorStates=this.roomDoors.filter(door=>door.ownerChunk===group);
    this.buildCeilingFixtures(group,cx,cz);
    return group;
  }

  buildRuinDressing(group,data,cx,cz) {
    const layout=generateRuinLayout({
      cx,cz,seed:this.seed,walls:data.walls,cells:data.cells,
    });
    group.userData.ruinDecorative=true;
    group.userData.ruinDecorationCount={
      wallPatches:layout.wallDamage.length,
      rubblePiles:layout.debris.length,
      ceilingBreaks:layout.ceilingDamage.length,
    };

    const backingGeos=[],plasterGeos=[],paperGeos=[];
    const rubbleGeos=[[],[],[]];
    const ceilingVoidGeos=[],ceilingFragmentGeos=[],cableGeos=[];

    const createRaggedPatch=(width,height,seed)=>{
      const rng=mulberry32(seed>>>0);
      const pointCount=8+Math.floor(rng()*4);
      const shape=new THREE.Shape();
      for(let i=0;i<pointCount;i++){
        const angle=-Math.PI/2+(i/pointCount)*Math.PI*2;
        const radius=.76+rng()*.36;
        const x=Math.cos(angle)*width*.5*radius;
        const y=Math.sin(angle)*height*.5*radius;
        if(i===0)shape.moveTo(x,y);else shape.lineTo(x,y);
      }
      shape.closePath();
      return new THREE.ShapeGeometry(shape,1);
    };
    const placeWallLayer=(geometry,damage,offsetX,offsetY,offsetNormal)=>{
      geometry.translate(offsetX,offsetY,offsetNormal);
      geometry.rotateY(damage.rotationY);
      geometry.translate(damage.x,damage.y,damage.z);
      return geometry;
    };

    for(const damage of layout.wallDamage){
      const dark=createRaggedPatch(
        damage.width*1.14,damage.height*1.12,damage.seed^0x51a7
      );
      backingGeos.push(placeWallLayer(dark,damage,0,0,.010));

      const plaster=createRaggedPatch(
        damage.width*.91,damage.height*.89,damage.seed^0x9a31
      );
      plasterGeos.push(placeWallLayer(plaster,damage,0,0,.022));

      if(damage.paperFlake){
        const rng=mulberry32(damage.seed^0x34d9);
        const flakeWidth=damage.width*(.20+rng()*.17);
        const flakeHeight=damage.height*(.11+rng()*.12);
        const flake=createRaggedPatch(
          flakeWidth,flakeHeight,damage.seed^0x71c3
        );
        paperGeos.push(placeWallLayer(
          flake,damage,
          (rng()-.5)*damage.width*.42,
          (rng()-.5)*damage.height*.46,
          .034
        ));
      }
    }

    for(const cluster of layout.debris){
      for(const rock of cluster.rocks){
        const geometry=new THREE.DodecahedronGeometry(1,0);
        geometry.scale(rock.sx,rock.sy,rock.sz);
        geometry.rotateX(rock.rx);
        geometry.rotateY(rock.ry);
        geometry.rotateZ(rock.rz);
        geometry.translate(
          cluster.x+rock.x,
          rock.sy*.88,
          cluster.z+rock.z
        );
        rubbleGeos[rock.material].push(geometry);
      }
    }

    for(const damage of layout.ceilingDamage){
      const opening=new THREE.BoxGeometry(damage.width,.085,damage.depth);
      opening.rotateY(damage.rotationY);
      opening.translate(damage.x,WALL_H-.008,damage.z);
      ceilingVoidGeos.push(opening);

      const rng=mulberry32(damage.seed^0x5c91);
      for(let i=0;i<3;i++){
        const width=.22+rng()*.38;
        const depth=.12+rng()*.30;
        const fragment=new THREE.BoxGeometry(width,.055,depth);
        fragment.rotateY(damage.rotationY+(rng()-.5)*.35);
        fragment.rotateZ((rng()-.5)*.12);
        fragment.translate(
          damage.x+(rng()-.5)*damage.width*1.08,
          WALL_H-.095,
          damage.z+(rng()-.5)*damage.depth*1.08
        );
        ceilingFragmentGeos.push(fragment);
      }

      if(damage.cableLength>0){
        const cable=new THREE.CylinderGeometry(.018,.028,damage.cableLength,5);
        cable.rotateX((rng()-.5)*.10);
        cable.rotateZ((rng()-.5)*.10);
        cable.translate(
          damage.x+damage.cableOffsetX,
          WALL_H-.13-damage.cableLength*.5,
          damage.z+damage.cableOffsetZ
        );
        cableGeos.push(cable);
      }
    }

    const mergeDecoration=(geometries,material,name)=>{
      if(!geometries.length)return;
      const merged=mergeGeometries(geometries,false);
      for(const geometry of geometries)geometry.dispose();
      if(!merged)return;
      const mesh=new THREE.Mesh(merged,material);
      mesh.name=name;
      mesh.userData.decorativeRuin=true;
      mesh.castShadow=false;
      mesh.receiveShadow=true;
      group.add(mesh);
    };

    mergeDecoration(backingGeos,this.ruinUndercoatMaterial,"ExposedWallUndercoat");
    mergeDecoration(plasterGeos,this.ruinPlasterMaterial,"BrokenPlasterPatches");
    mergeDecoration(paperGeos,this.ruinPaperMaterial,"PeeledWallpaperFragments");
    for(let i=0;i<rubbleGeos.length;i++){
      mergeDecoration(rubbleGeos[i],this.ruinRubbleMaterials[i],"CollapsedWallRubble");
    }
    mergeDecoration(ceilingVoidGeos,this.ruinVoidMaterial,"MissingCeilingPanels");
    mergeDecoration(ceilingFragmentGeos,this.ruinPlasterMaterial,"BrokenCeilingFragments");
    mergeDecoration(cableGeos,this.ruinCableMaterial,"ExposedHangingCables");
  }

  buildCeilingFixtures(group, cx, cz) {
    const fixturePositions = [
      [18,18],
      [48,46],
    ];
    const rng = mulberry32(hashSeed(cx, cz, this.seed) ^ 0x6f31a9);

    const crackedPattern = [
      [
        {w:1.02,x:-1.16,y:.012,z:.01,rx:-.030,rz:-.018},
        {w:.78,x:-.08,y:-.020,z:-.02,rx:.015,rz:.035,black:true},
        {w:1.12,x:1.00,y:.016,z:.02,rx:-.022,rz:-.028},
      ],
      [
        {w:.72,x:-1.28,y:-.012,z:-.03,rx:.020,rz:.045},
        {w:1.22,x:-.18,y:.010,z:.015,rx:-.010,rz:-.020},
        {w:.86,x:1.13,y:-.026,z:-.018,rx:.030,rz:.065},
      ],
      [
        {w:.92,x:-1.12,y:.018,z:.025,rx:-.035,rz:.020,black:true},
        {w:1.04,x:-.02,y:-.010,z:-.012,rx:.020,rz:-.040},
        {w:.62,x:1.05,y:.022,z:.030,rx:-.050,rz:.080},
      ],
      [
        {w:1.30,x:-1.02,y:-.018,z:-.015,rx:.012,rz:-.050},
        {w:.58,x:.16,y:.028,z:.035,rx:-.040,rz:.070},
        {w:.98,x:1.10,y:-.008,z:-.020,rx:.030,rz:-.015},
      ],
      [
        {w:.80,x:-1.24,y:.020,z:.005,rx:-.025,rz:-.075,black:true},
        {w:.90,x:-.16,y:-.030,z:-.028,rx:.040,rz:.050},
        {w:1.25,x:1.05,y:.014,z:.018,rx:-.018,rz:-.030},
      ],
      [
        {w:1.10,x:-1.10,y:-.008,z:-.025,rx:.018,rz:.025},
        {w:.68,x:-.08,y:.024,z:.030,rx:-.045,rz:-.080},
        {w:.96,x:1.02,y:-.022,z:-.012,rx:.050,rz:.060},
      ],
    ];

    const intactGeos=[];
    const dimGeos=[];
    const blackGeos=[];
    const addBoxGeometry=(target,w,h,d,x,y,z,rx=0,ry=0,rz=0)=>{
      const geometry=new THREE.BoxGeometry(w,h,d);
      const rotation=new THREE.Euler(rx,ry,rz,"XYZ");
      geometry.applyMatrix4(
        new THREE.Matrix4().compose(
          new THREE.Vector3(x,y,z),
          new THREE.Quaternion().setFromEuler(rotation),
          new THREE.Vector3(1,1,1)
        )
      );
      target.push(geometry);
    };

    for(let index=0; index<fixturePositions.length; index++){
      const [localX,localZ]=fixturePositions[index];

      // Keep one strong reference fixture per chunk; the rest are usually damaged.
      const cracked=index!==0 && rng()<.82;
      const phase=rng()*Math.PI*2;
      const power=cracked ? .62+rng()*.18 : 1.35+rng()*.20;
      const x=cx*CHUNK_SIZE+localX;
      const z=cz*CHUNK_SIZE+localZ;
      const y=WALL_H-.035;

      if(cracked){
        const pieces=crackedPattern[index%crackedPattern.length];
        for(const piece of pieces){
          const target=piece.black ? blackGeos : dimGeos;
          addBoxGeometry(
            target,
            piece.w,.065,.84,
            x+piece.x,y+piece.y,z+piece.z,
            piece.rx,0,piece.rz
          );
        }
      }else{
        addBoxGeometry(
          intactGeos,
          3.5,.10,.95,
          x,y,z
        );
      }

      // Cracked fixtures are real light sources, not just emissive meshes.
      // Keep every fixture registered, then enable only the nearest few at runtime.
      const point=new THREE.PointLight(
        0xffe6a8,
        power,
        100,
        1.3
      );
      // The emitter sits just below the ceiling panel so its real light cone
      // washes across the surrounding walls and floor.
      point.position.set(x,y-.20,z);
      point.castShadow=false;
      point.visible=false;
      point.name=cracked ? "CrackedFluorescentLight" : "FluorescentLight";
      group.add(point);
      this.fixtureLights.push({
        light:point,
        x,
        z,
        cracked,
        baseIntensity:power,
        phase,
        flickerSpeed:cracked ? (8+rng()*5) : (4+rng()*3)
      });
    }

    const mergeFixtureGeometries=(geometries,material,name)=>{
      if(!geometries.length) return;
      const merged=mergeGeometries(geometries,false);
      for(const geometry of geometries) geometry.dispose();
      const mesh=new THREE.Mesh(merged,material);
      mesh.name=name;
      group.add(mesh);
    };

    mergeFixtureGeometries(intactGeos,this.fixtureMaterial,"FluorescentDiffusers");
    mergeFixtureGeometries(dimGeos,this.fixtureDimMaterial,"CrackedDiffusers");
    mergeFixtureGeometries(blackGeos,this.fixtureBlackMaterial,"CrackedBlackSections");
  }
  // Compatibility hooks for feature-branch systems. The main Backrooms
  // generator has no imported interactables/camera records or animated
  // atmosphere layer, so expose safe empty/no-op APIs for those callers.
  getInteractables() {
    return [
      ...this.roomDoors.filter(door=>door.group?.parent).map(door=>door.group),
      ...(this.finalHallwayControl?.parent&&this.finalHallwayControl.visible
        ?[this.finalHallwayControl]:[]),
    ];
  }

  getSecurityCameras() {
    return [];
  }

  updateAtmosphereEffects() {}

}
