import * as THREE from "three";

export const ADMIN_CAVE_TEST_MAP_SCALE = 1 / 50;

export const ADMIN_CAVE_TEST_MAP_GLB_URL =
  "./assets/environment_sources/final_cave/Cave.glb?v=20261201-cave-test-map";

/**
 * Normalize the exported Blender cave for the isolated browser test map.
 * Blender exports Y-up glTF, so the cave's longest horizontal axis is kept
 * along Three.js +Z and its lowest point is placed on the test-map floor.
 */
export function prepareAdminCaveTestMapScene(scene) {
  if (!scene || scene.isObject3D !== true) {
    throw new TypeError("A Three.js cave scene is required.");
  }

  // Keep the full cave layout, but shrink it to 1/50 scale for the test map.
  scene.scale.multiplyScalar(ADMIN_CAVE_TEST_MAP_SCALE);
  scene.updateMatrixWorld(true);
  let bounds = new THREE.Box3().setFromObject(scene);
  if (bounds.isEmpty()) {
    throw new Error("The exported cave contains no visible geometry.");
  }

  const sourceSize = bounds.getSize(new THREE.Vector3());
  let horizontalAxis = "z";
  if (sourceSize.x > sourceSize.z) {
    scene.rotation.y += Math.PI / 2;
    scene.updateMatrixWorld(true);
    bounds = new THREE.Box3().setFromObject(scene);
    horizontalAxis = "x-rotated-to-z";
  }

  const center = bounds.getCenter(new THREE.Vector3());
  scene.position.x -= center.x;
  scene.position.y -= bounds.min.y;
  scene.position.z -= center.z;
  scene.updateMatrixWorld(true);

  const normalizedBounds = new THREE.Box3().setFromObject(scene);
  const dimensions = normalizedBounds.getSize(new THREE.Vector3());
  scene.traverse((object) => {
    object.userData.adminCaveAsset = true;
    if (!object.isMesh) return;
    object.castShadow = false;
    object.receiveShadow = true;
    object.frustumCulled = true;
  });

  return {
    scene,
    horizontalAxis,
    bounds: Object.freeze({
      minX: normalizedBounds.min.x,
      maxX: normalizedBounds.max.x,
      minY: normalizedBounds.min.y,
      maxY: normalizedBounds.max.y,
      minZ: normalizedBounds.min.z,
      maxZ: normalizedBounds.max.z,
    }),
    dimensions: Object.freeze({
      width: dimensions.x,
      height: dimensions.y,
      length: dimensions.z,
    }),
  };
}
