// worldRuin.js — seeded, non-blocking environmental damage for procedural chunks.
// This module deliberately returns decoration data only; none of it becomes collision.

export const RUIN_CELL_SIZE = 4;
export const RUIN_CHUNK_CELLS = 16;
export const RUIN_WALL_HEIGHT = 9;

function chunkSeed(cx, cz, seed) {
  let h = (seed ^ 0x9e3779b9) | 0;
  h = Math.imul(h ^ (cx | 0), 0x9e3779b1);
  h = Math.imul(h ^ (cz | 0), 0x85ebca77);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function mulberry32(value) {
  let a = value | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cellKey = (x, z) => x + "," + z;

export function isProtectedRuinCell(gx, gz) {
  return (
    (gz >= 7 && gz <= 9 && gx >= -23 && gx <= 23) ||
    (gx >= -21 && gx <= -19 && gz >= -160 && gz <= 8) ||
    (gx >= -22 && gx <= -18 && gz >= -25 && gz <= -21) ||
    (gx >= 118 && gx <= 122 && gz >= -122 && gz <= -118) ||
    (gx >= -122 && gx <= -118 && gz >= 118 && gz <= 122)
  );
}

export function isSpawnRuinCell(cx, cz, gx, gz) {
  return cx === 0 && cz === 0 && gx >= 5 && gx <= 10 && gz >= 5 && gz <= 10;
}

function makeWallDamage(wall, rng) {
  const width = 1.1 + rng() * 1.75;
  const height = 0.85 + rng() * 1.45;
  const along = width * 0.5 + rng() * Math.max(0.1, wall.len * RUIN_CELL_SIZE - width);
  const y = 1.15 + rng() * 4.75;
  const side = rng() < 0.5 ? -1 : 1;
  const surfaceOffset = 0.35 * 0.5 + 0.025;

  if (wall.horiz) {
    return {
      x: wall.x * RUIN_CELL_SIZE + along,
      y,
      z: (wall.z + 0.5) * RUIN_CELL_SIZE + side * surfaceOffset,
      width,
      height,
      rotationY: side < 0 ? Math.PI : 0,
      seed: Math.floor(rng() * 0xffffffff) >>> 0,
      paperFlake: rng() < 0.68,
    };
  }

  return {
    x: (wall.x + 0.5) * RUIN_CELL_SIZE + side * surfaceOffset,
    y,
    z: wall.z * RUIN_CELL_SIZE + along,
    width,
    height,
    rotationY: side < 0 ? -Math.PI / 2 : Math.PI / 2,
    seed: Math.floor(rng() * 0xffffffff) >>> 0,
    paperFlake: rng() < 0.68,
  };
}

function makeRubbleCluster(gx, gz, rng) {
  const count = 4 + Math.floor(rng() * 4);
  const rocks = [];
  for (let i = 0; i < count; i++) {
    rocks.push({
      x: (rng() - 0.5) * 0.78,
      z: (rng() - 0.5) * 0.78,
      sx: 0.13 + rng() * 0.27,
      sy: 0.055 + rng() * 0.12,
      sz: 0.12 + rng() * 0.25,
      rx: rng() * 0.9,
      ry: rng() * Math.PI * 2,
      rz: rng() * 0.9,
      material: Math.floor(rng() * 3),
    });
  }

  return {
    x: (gx + 0.5) * RUIN_CELL_SIZE + (rng() - 0.5) * 0.42,
    z: (gz + 0.5) * RUIN_CELL_SIZE + (rng() - 0.5) * 0.42,
    rocks,
  };
}

export function generateRuinLayout({ cx = 0, cz = 0, seed = 0, walls = [], cells = new Set() } = {}) {
  const rng = mulberry32(chunkSeed(cx, cz, seed) ^ 0x72a91d4b);
  const wallDamage = [];

  // Expose worn plaster on a minority of wall sections, not every surface.
  for (const wall of walls) {
    if (rng() < 0.39) wallDamage.push(makeWallDamage(wall, rng));
    if (wall.len >= 7 && rng() < 0.075) wallDamage.push(makeWallDamage(wall, rng));
  }

  // Small piles gather beside walls. Keep all decoration out of objective pads,
  // the spawn approach, and the main protected walking corridors.
  const candidates = [];
  const seen = new Set();
  const addCandidate = (gx, gz) => {
    const lx = gx - cx * RUIN_CHUNK_CELLS;
    const lz = gz - cz * RUIN_CHUNK_CELLS;
    if (lx <= 1 || lx >= RUIN_CHUNK_CELLS - 2 || lz <= 1 || lz >= RUIN_CHUNK_CELLS - 2) return;
    const key = cellKey(gx, gz);
    if (seen.has(key) || cells.has(key)) return;
    if (isProtectedRuinCell(gx, gz) || isSpawnRuinCell(cx, cz, gx, gz)) return;
    seen.add(key);
    candidates.push({ gx, gz });
  };

  for (const wall of walls) {
    for (let i = 0; i < wall.len; i++) {
      for (const side of [-1, 1]) {
        addCandidate(
          wall.x + (wall.horiz ? i : side),
          wall.z + (wall.horiz ? side : i)
        );
      }
    }
  }

  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  const clusterCount = Math.min(candidates.length, 2 + Math.floor(rng() * 4));
  const debris = candidates.slice(0, clusterCount).map(({ gx, gz }) => makeRubbleCluster(gx, gz, rng));

  // Missing ceiling panels and loose cable are overhead details only.
  const ceilingDamage = [];
  const ceilingCount = rng() < 0.70 ? 1 : rng() < 0.18 ? 2 : 0;
  for (let i = 0; i < ceilingCount; i++) {
    const width = 1.05 + rng() * 0.72;
    const depth = 1.05 + rng() * 0.72;
    const x = cx * RUIN_CHUNK_CELLS * RUIN_CELL_SIZE + 9 + rng() * 46;
    const z = cz * RUIN_CHUNK_CELLS * RUIN_CELL_SIZE + 9 + rng() * 46;
    ceilingDamage.push({
      x,
      z,
      width,
      depth,
      rotationY: rng() < 0.5 ? 0 : Math.PI / 2,
      cableLength: rng() < 0.86 ? 1.8 + rng() * 2.1 : 0,
      cableOffsetX: (rng() - 0.5) * width * 0.3,
      cableOffsetZ: (rng() - 0.5) * depth * 0.3,
      seed: Math.floor(rng() * 0xffffffff) >>> 0,
    });
  }

  return { wallDamage, debris, ceilingDamage };
}
