import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  ADMIN_CAVE_TEST_MAP_SCALE,
  prepareAdminCaveTestMapScene,
  AdminCaveTestMapCollision,
} from "../adminCaveTestMap.js";

function makeCave(width, height, depth, position) {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    new THREE.MeshBasicMaterial()
  );
  mesh.position.copy(position);
  root.add(mesh);
  root.updateMatrixWorld(true);
  return root;
}

test("shrinks the cave to exactly one-tenth of its source size", () => {
  assert.equal(ADMIN_CAVE_TEST_MAP_SCALE, 0.1);
  const cave = makeCave(20, 14, 90, new THREE.Vector3(12, 7, -35));
  const result = prepareAdminCaveTestMapScene(cave);

  assert.equal(result.horizontalAxis, "z");
  assert.ok(Math.abs(result.dimensions.width - 2) < 1e-8);
  assert.ok(Math.abs(result.dimensions.height - 1.4) < 1e-8);
  assert.ok(Math.abs(result.dimensions.length - 9) < 1e-8);
  assert.ok(Math.abs(result.bounds.minX + 1) < 1e-8);
  assert.ok(Math.abs(result.bounds.maxX - 1) < 1e-8);
  assert.ok(Math.abs(result.bounds.minY) < 1e-8);
  assert.ok(Math.abs(result.bounds.maxY - 1.4) < 1e-8);
  assert.ok(Math.abs(result.bounds.minZ + 4.5) < 1e-8);
  assert.ok(Math.abs(result.bounds.maxZ - 4.5) < 1e-8);
});

test("rotates an X-oriented cavern so its long axis follows test-map Z", () => {
  const cave = makeCave(120, 30, 18, new THREE.Vector3(-8, 4, 22));
  const result = prepareAdminCaveTestMapScene(cave);

  assert.equal(result.horizontalAxis, "x-rotated-to-z");
  assert.ok(Math.abs(result.dimensions.width - 1.8) < 1e-8);
  assert.ok(Math.abs(result.dimensions.length - 12) < 1e-8);
  assert.ok(Math.abs(result.bounds.minY) < 1e-8);
  assert.ok(Math.abs(result.bounds.minX + 0.9) < 1e-8);
  assert.ok(Math.abs(result.bounds.maxX - 0.9) < 1e-8);
});

test("marks cave meshes as static test-map assets without enabling shadow casting", () => {
  const cave = makeCave(12, 8, 32, new THREE.Vector3());
  const result = prepareAdminCaveTestMapScene(cave);
  const mesh = result.scene.children[0];

  assert.equal(mesh.userData.adminCaveAsset, true);
  assert.equal(mesh.castShadow, false);
  assert.equal(mesh.receiveShadow, true);
});

test("rejects missing or non-Three.js cave scenes", () => {
  assert.throws(() => prepareAdminCaveTestMapScene(null), /Three.js cave scene/);
  assert.throws(() => prepareAdminCaveTestMapScene({}), /Three.js cave scene/);
});


test("cave collision follows the scaled cave mesh and its world-space bounds", () => {
  const cave=makeCave(20,14,90,new THREE.Vector3());
  const prepared=prepareAdminCaveTestMapScene(cave);
  const mapRoot=new THREE.Group();
  mapRoot.position.set(900,0,900);
  mapRoot.scale.setScalar(1.5);
  mapRoot.add(prepared.scene);
  mapRoot.updateMatrixWorld(true);
  const collision=new AdminCaveTestMapCollision(prepared.scene,{
    bounds:prepared.bounds,
    origin:mapRoot.position,
    rootScale:mapRoot.scale.x
  });

  assert.equal(collision.meshes.length,1);
  assert.ok(prepared.scene.children[0].geometry.boundsTree);
  assert.equal(collision.raycaster.firstHitOnly,true);
  assert.equal(collision.isBlocked(900,900,.30),false);
  assert.equal(collision.isBlocked(901.1,900,.30),true);
  assert.equal(collision.isBlocked(900,900,1.55),true);
  assert.equal(collision.isBlocked(900,1000,.30),true);
  collision.dispose();
  assert.equal(prepared.scene.children[0].geometry.boundsTree,undefined);
});
