import test from "node:test";
import assert from "node:assert/strict";
import {
  generateRuinLayout,
  isProtectedRuinCell,
  isSpawnRuinCell,
  RUIN_CELL_SIZE,
  RUIN_WALL_HEIGHT,
} from "../worldRuin.js";

function makeChunkData(cx = 0, cz = 0) {
  const ox = cx * 16, oz = cz * 16;
  const walls = [];
  const cells = new Set();
  for (let z = 2; z <= 12; z += 2) {
    const wall = { x: ox + 3, z: oz + z, len: 8, horiz: true };
    walls.push(wall);
    for (let i = 0; i < wall.len; i++) cells.add(`${wall.x + i},${wall.z}`);
  }
  for (let x = 5; x <= 11; x += 2) {
    const wall = { x: ox + x, z: oz + 3, len: 8, horiz: false };
    walls.push(wall);
    for (let i = 0; i < wall.len; i++) cells.add(`${wall.x},${wall.z + i}`);
  }
  return { walls, cells };
}

test("ruin dressing is deterministic for a chunk seed", () => {
  const data = makeChunkData(2, -3);
  const first = generateRuinLayout({ cx: 2, cz: -3, seed: 1337, ...data });
  const second = generateRuinLayout({ cx: 2, cz: -3, seed: 1337, ...data });
  assert.deepEqual(second, first);
});

test("different seeds produce different environmental damage", () => {
  const data = makeChunkData(2, -3);
  const first = generateRuinLayout({ cx: 2, cz: -3, seed: 1337, ...data });
  const second = generateRuinLayout({ cx: 2, cz: -3, seed: 1338, ...data });
  assert.notDeepEqual(second, first);
});

test("rubble clusters stay out of protected routes and the spawn pad", () => {
  const data = makeChunkData();
  const layout = generateRuinLayout({ cx: 0, cz: 0, seed: 1337, ...data });
  for (const cluster of layout.debris) {
    const gx = Math.floor(cluster.x / RUIN_CELL_SIZE);
    const gz = Math.floor(cluster.z / RUIN_CELL_SIZE);
    assert.equal(isProtectedRuinCell(gx, gz), false);
    assert.equal(isSpawnRuinCell(0, 0, gx, gz), false);
  }
});

test("rubble remains low-profile decorative geometry", () => {
  const data = makeChunkData(2, -3);
  const layout = generateRuinLayout({ cx: 2, cz: -3, seed: 1337, ...data });
  assert.ok(layout.debris.length >= 1);
  for (const cluster of layout.debris) {
    assert.ok(cluster.rocks.length >= 4 && cluster.rocks.length <= 7);
    for (const rock of cluster.rocks) {
      assert.ok(rock.sx <= 0.4 && rock.sz <= 0.37);
      assert.ok(rock.sy <= 0.175);
    }
  }
});

test("wall damage stays inside the wall height and has a valid face direction", () => {
  const data = makeChunkData(2, -3);
  const layout = generateRuinLayout({ cx: 2, cz: -3, seed: 1337, ...data });
  assert.ok(layout.wallDamage.length >= 1);
  for (const patch of layout.wallDamage) {
    assert.ok(patch.y - patch.height / 2 >= 0);
    assert.ok(patch.y + patch.height / 2 <= RUIN_WALL_HEIGHT);
    assert.ok([0, Math.PI, Math.PI / 2, -Math.PI / 2].includes(patch.rotationY));
    assert.ok(patch.width > 0 && patch.height > 0);
  }
});

test("ceiling damage remains overhead and cables stop well above the player", () => {
  const data = makeChunkData(2, -3);
  const layout = generateRuinLayout({ cx: 2, cz: -3, seed: 1337, ...data });
  for (const damage of layout.ceilingDamage) {
    assert.ok(damage.x >= 2 * 16 * 4 + 9);
    assert.ok(damage.x <= 2 * 16 * 4 + 55);
    assert.ok(damage.z >= -3 * 16 * 4 + 9);
    assert.ok(damage.z <= -3 * 16 * 4 + 55);
    if (damage.cableLength) assert.ok(9 - 0.2 - damage.cableLength > 4.8);
  }
});
