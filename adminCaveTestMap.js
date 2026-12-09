import * as THREE from "three";
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";

export const ADMIN_CAVE_TEST_MAP_SCALE = 1 / 1000;

export const ADMIN_CAVE_TEST_MAP_FBX_URL =
  "./assets/environment_sources/final_cave/cave.fbx?v=20261208-fbx-clearance-spawn";


export const ADMIN_CAVE_TEST_MAP_TEXTURE_URL =
  "./assets/rock_cave_0026_01.jpg?v=20261208-cave-texture-pass-v1";

/**
 * Supply lightweight UVs when a mesh arrives without them. Existing FBX UVs
 * are preserved; the fallback chooses the two largest local-space axes.
 */
function ensureAdminCaveTextureUV(geometry) {
  const position = geometry?.getAttribute?.("position");
  if (!position || position.count < 3) return false;

  const currentUV = geometry.getAttribute("uv");
  if (currentUV && currentUV.count === position.count) {
    return { ready: true, generated: false };
  }

  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  if (!bounds) return false;

  const size = [
    bounds.max.x - bounds.min.x,
    bounds.max.y - bounds.min.y,
    bounds.max.z - bounds.min.z,
  ];
  const axes = [0, 1, 2].sort((a, b) => size[b] - size[a]);
  const uAxis = axes[0];
  const vAxis = axes[1];
  const minima = [bounds.min.x, bounds.min.y, bounds.min.z];
  const uScale = 1 / Math.max(size[uAxis], 0.001);
  const vScale = 1 / Math.max(size[vAxis], 0.001);
  const uv = new Float32Array(position.count * 2);

  const readPosition = (index, axis) => (
    axis === 0 ? position.getX(index)
      : axis === 1 ? position.getY(index)
        : position.getZ(index)
  );
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = (readPosition(i, uAxis) - minima[uAxis]) * uScale;
    uv[i * 2 + 1] = (readPosition(i, vAxis) - minima[vAxis]) * vScale;
  }

  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return { ready: true, generated: true };
}

/**
 * Repair FBX material groups before either Three.js or MeshBVH raycasting.
 * Some Blender FBX exports contain sparse/invalid group entries or material
 * indices that no longer exist after the texture pass. BVH raycasting assumes
 * every group is a valid object with a usable materialIndex.
 */
function normalizeAdminCaveRaycastGroups(mesh) {
  const geometry = mesh?.geometry;
  const position = geometry?.getAttribute?.("position");
  if (!geometry || !position) return false;

  const elementCount = geometry.index?.count ?? position.count;
  if (!Number.isInteger(elementCount) || elementCount < 3) return false;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const materialCount = Math.max(1, materials.length);
  const sourceGroups = Array.isArray(geometry.groups) ? geometry.groups : [];
  const validGroups = sourceGroups.filter((group) =>
    group &&
    Number.isInteger(group.start) && group.start >= 0 && group.start < elementCount &&
    Number.isInteger(group.count) && group.count >= 3 &&
    Number.isInteger(group.materialIndex) && group.materialIndex >= 0
  );

  geometry.clearGroups();
  if (!validGroups.length) {
    geometry.addGroup(0, elementCount - (elementCount % 3), 0);
    return true;
  }

  for (const group of validGroups) {
    const start = group.start - (group.start % 3);
    const available = elementCount - start;
    const count = Math.min(group.count - (group.count % 3), available - (available % 3));
    if (count < 3) continue;
    const materialIndex = Math.min(group.materialIndex, materialCount - 1);
    geometry.addGroup(start, count, materialIndex);
  }

  if (geometry.groups.length === 0) {
    geometry.addGroup(0, elementCount - (elementCount % 3), 0);
  }
  return true;
}

/**
 * Texture the imported cave with one shared, downscaled rock image.
 *
 * The shared map keeps GPU memory bounded on Chromebooks. Bridge/metal meshes
 * receive small material tint/roughness variations without extra texture files.
 */
export async function applyAdminCaveTextures(scene, {
  maxTextureSize = 1024,
  anisotropy = 2,
} = {}) {
  if (!scene || scene.isObject3D !== true) {
    throw new TypeError("A Three.js cave scene is required.");
  }

  const image = new Image();
  image.decoding = "async";
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error("The cave rock texture could not be loaded."));
    image.src = ADMIN_CAVE_TEST_MAP_TEXTURE_URL;
  });
  if (typeof image.decode === "function") await image.decode();

  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (!sourceWidth || !sourceHeight) {
    throw new Error("The cave rock texture has no usable image dimensions.");
  }

  const limit = Math.min(2048, Math.max(256, Math.floor(maxTextureSize) || 1024));
  const scale = Math.min(1, limit / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("A 2D canvas is unavailable for cave texture preparation.");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(3, 3);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = Math.max(1, Math.min(4, Math.floor(anisotropy) || 1));
  texture.needsUpdate = true;

  const materialCache = new Map();
  const getMaterial = (category, vertexColors, original) => {
    const key = category + (vertexColors ? ":vertex" : ":plain");
    if (materialCache.has(key)) return materialCache.get(key);

    const tint = category === "bridge"
      ? 0xc0b6a6
      : category === "metal"
        ? 0x92918d
        : 0xb4aea4;
    const material = new THREE.MeshStandardMaterial({
      name: "DeepSeeker_Cave_" + category,
      color: tint,
      map: texture,
      roughness: category === "metal" ? 0.72 : category === "bridge" ? 0.92 : 0.97,
      metalness: category === "metal" ? 0.18 : 0.015,
      side: THREE.DoubleSide,
      vertexColors,
      transparent: Boolean(original?.transparent),
      opacity: Number.isFinite(original?.opacity) ? original.opacity : 1,
      alphaTest: Number.isFinite(original?.alphaTest) ? original.alphaTest : 0,
      depthWrite: original?.depthWrite !== false,
    });
    materialCache.set(key, material);
    return material;
  };

  let meshCount = 0;
  let texturedMeshes = 0;
  let generatedUVMeshes = 0;
  let skippedMeshes = 0;

  scene.traverse((object) => {
    if (!object.isMesh || !object.geometry?.getAttribute?.("position")) return;
    meshCount++;

    const uvResult = ensureAdminCaveTextureUV(object.geometry);
    if (!uvResult?.ready) {
      skippedMeshes++;
      return;
    }
    if (uvResult.generated) generatedUVMeshes++;

    const originalMaterials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    object.material = originalMaterials.map((original) => {
      const label = (object.name + " " + (original?.name || "")).toLowerCase();
      const category = /metal|iron|steel|chain/.test(label)
        ? "metal"
        : /bridge|deck|walkway|plank|railing|beam|support/.test(label)
          ? "bridge"
          : "rock";
      return getMaterial(
        category,
        Boolean(object.geometry.getAttribute("color")),
        original
      );
    });
    texturedMeshes++;
  });

  return Object.freeze({
    meshCount,
    texturedMeshes,
    generatedUVMeshes,
    skippedMeshes,
    textureWidth: width,
    textureHeight: height,
    anisotropy: texture.anisotropy,
  });
}

/**
 * Normalize the imported Blender FBX cave for the isolated browser test map.
 * The FBX is authored Y-up; keep its longest horizontal axis along Three.js +Z
 * and place its lowest point on the test-map floor.
 */
export function prepareAdminCaveTestMapScene(scene) {
  if (!scene || scene.isObject3D !== true) {
    throw new TypeError("A Three.js cave scene is required.");
  }

  // Keep the full cave layout, scaled to one-tenth size for the test map.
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
    normalizeAdminCaveRaycastGroups(object);
    const materials=Array.isArray(object.material)?object.material:[object.material];
    for(const material of materials){
      if(!material)continue;
      material.side=THREE.DoubleSide;
      material.needsUpdate=true;
    }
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


/**
 * Find a bridge-like walk surface from the imported geometry itself.
 *
 * FBX exports do not consistently preserve Blender object names or hierarchy.
 * Search for thin, elongated, horizontal mesh surfaces instead of relying on
 * any exporter-specific object or mesh name.
 */
export function findAdminCaveBridgePlacement(scene, {
  spawnInset = 4,
  rayStartHeight = 0.82,
  maxSurfaceHeight = 0.68,
} = {}) {
  if (!scene || scene.isObject3D !== true) {
    throw new TypeError("A Three.js cave scene is required.");
  }
  if (![spawnInset, rayStartHeight, maxSurfaceHeight].every(Number.isFinite) ||
      spawnInset <= 0 || rayStartHeight <= 0 || maxSurfaceHeight <= 0) {
    throw new TypeError("Bridge placement settings must be finite and positive.");
  }

  scene.updateMatrixWorld(true);
  const sceneBounds = new THREE.Box3().setFromObject(scene);
  if (sceneBounds.isEmpty()) return null;

  const sceneSize = sceneBounds.getSize(new THREE.Vector3());
  const overallHorizontalSpan = Math.max(sceneSize.x, sceneSize.z, 0.001);
  const meshes = [];
  scene.traverse((object) => {
    if (object.isMesh && object.geometry?.getAttribute("position")) {
      meshes.push(object);
    }
  });
  if (!meshes.length) return null;

  const raycaster = new THREE.Raycaster();
  const normalMatrix = new THREE.Matrix3();
  const candidates = [];
  const shortFractions = [0.3, 0.5, 0.7];
  const longFractions = [0.12, 0.3, 0.5, 0.7, 0.88];

  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const bounds = new THREE.Box3().setFromObject(mesh);
    if (bounds.isEmpty()) continue;

    const size = bounds.getSize(new THREE.Vector3());
    const longAxis = size.x >= size.z ? "x" : "z";
    const length = Math.max(size.x, size.z);
    const width = Math.min(size.x, size.z);
    const aspectRatio = length / Math.max(width, 0.001);

    // A normal deck has a thin mesh envelope. Some FBX bridges also include
    // tall rails/supports in the same mesh, so allow those only when the mesh
    // is extremely elongated and spans most of the cavern.
    const thinDeck = size.y <= Math.max(1.5, width * 0.45);
    const tallBridgeStructure =
      !thinDeck &&
      aspectRatio >= 8 &&
      length >= overallHorizontalSpan * 0.65;
    if (
      !Number.isFinite(length) ||
      !Number.isFinite(width) ||
      length < 0.55 ||
      width < 0.035 ||
      aspectRatio < 1.35 ||
      (!thinDeck && !tallBridgeStructure)
    ) {
      continue;
    }

    const minimumDeckY = tallBridgeStructure
      ? sceneBounds.min.y + Math.max(maxSurfaceHeight, sceneSize.y * 0.12)
      : sceneBounds.min.y - 0.06;
    const maximumDeckY = tallBridgeStructure
      ? sceneBounds.min.y + sceneSize.y * 0.88
      : sceneBounds.max.y + 0.06;

    const shortMin = longAxis === "x" ? bounds.min.z : bounds.min.x;
    const shortMax = longAxis === "x" ? bounds.max.z : bounds.max.x;
    const longMin = longAxis === "x" ? bounds.min.x : bounds.min.z;
    const longMax = longAxis === "x" ? bounds.max.x : bounds.max.z;
    const rayY = bounds.max.y + Math.max(rayStartHeight, size.y + 0.08);
    raycaster.near = 0.001;
    raycaster.far = rayY - bounds.min.y + 0.12;

    const supportPoints = [];
    for (const shortFraction of shortFractions) {
      for (const longFraction of longFractions) {
        const short = THREE.MathUtils.lerp(shortMin, shortMax, shortFraction);
        const along = THREE.MathUtils.lerp(longMin, longMax, longFraction);
        const x = longAxis === "x" ? along : short;
        const z = longAxis === "x" ? short : along;

        raycaster.set(
          new THREE.Vector3(x, rayY, z),
          new THREE.Vector3(0, -1, 0)
        );
        const hits = raycaster.intersectObject(mesh, false);
        let support = null;

        for (const hit of hits) {
          if (!hit.face || !hit.object) continue;
          normalMatrix.getNormalMatrix(hit.object.matrixWorld);
          const normalY = hit.face.normal.clone()
            .applyMatrix3(normalMatrix)
            .normalize().y;

          // FBX files can contain reversed triangle winding. Both orientations
          // are acceptable here, but the surface must still be near-horizontal.
          if (Math.abs(normalY) < 0.58) continue;
          if (
            hit.point.y < minimumDeckY - 0.06 ||
            hit.point.y > maximumDeckY
          ) {
            continue;
          }

          // Select the highest coherent horizontal surface in the walkable
          // cave band. This finds decks built into a tall structural mesh
          // without mistaking its lower supports for the walking surface.
          if (!support || hit.point.y > support.y) {
            support = { x, z, y: hit.point.y };
          }
        }

        if (support) supportPoints.push(support);
      }
    }

    if (supportPoints.length < 4) continue;

    const heights = supportPoints.map((point) => point.y).sort((a, b) => a - b);
    const medianY = heights[Math.floor(heights.length / 2)];
    const coherenceTolerance = Math.max(0.14, Math.min(0.6, size.y * 0.12 + 0.1));
    const coherentPoints = supportPoints.filter(
      (point) => Math.abs(point.y - medianY) <= coherenceTolerance
    );
    const sampledSections = new Set(coherentPoints.map((point) => {
      const along = longAxis === "x" ? point.x : point.z;
      return Math.round(((along - longMin) / Math.max(length, 0.001)) * 4);
    }));
    if (coherentPoints.length < 4 || sampledSections.size < 3) continue;

    const coverage = coherentPoints.length / (shortFractions.length * longFractions.length);
    const crossExtent = longAxis === "x" ? sceneSize.z : sceneSize.x;
    const widthFraction = width / Math.max(crossExtent, width, 0.001);
    const heightFraction = THREE.MathUtils.clamp(
      (medianY - sceneBounds.min.y) / Math.max(sceneSize.y, 0.001),
      0,
      1
    );

    // Narrow, continuous, elevated surfaces score above the cave shell or a
    // broad ground slab when both happen to contain horizontal triangles.
    const score =
      length *
      Math.sqrt(aspectRatio) *
      (0.35 + coverage) *
      (1.3 - 0.7 * widthFraction) *
      (1 + 0.12 * heightFraction);

    candidates.push({
      score,
      bounds,
      longAxis,
      longMin,
      length,
      width,
      points: coherentPoints,
      medianY,
    });
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  // Spawn near the entrance end, but clamp the inset to the actual deck size.
  const inset = THREE.MathUtils.clamp(
    spawnInset,
    best.width * 0.75,
    best.length * 0.42
  );
  const targetAlong = best.longMin + inset;
  const targetShort = best.longAxis === "x"
    ? (best.bounds.min.z + best.bounds.max.z) * 0.5
    : (best.bounds.min.x + best.bounds.max.x) * 0.5;
  const point = best.points.reduce((closest, candidate) => {
    const along = best.longAxis === "x" ? candidate.x : candidate.z;
    const across = best.longAxis === "x" ? candidate.z : candidate.x;
    const score =
      ((along - targetAlong) / Math.max(best.length, 0.001)) ** 2 +
      ((across - targetShort) / Math.max(best.width, 0.001)) ** 2;
    return !closest || score < closest.score
      ? { score, point: candidate }
      : closest;
  }, null).point;

  const size = best.bounds.getSize(new THREE.Vector3());
  return Object.freeze({
    x: point.x,
    z: point.z,
    deckY: point.y,
    source: "geometry-surface",
    bounds: Object.freeze({
      minX: best.bounds.min.x,
      maxX: best.bounds.max.x,
      minY: best.bounds.min.y,
      maxY: best.bounds.max.y,
      minZ: best.bounds.min.z,
      maxZ: best.bounds.max.z,
    }),
    dimensions: Object.freeze({
      width: size.x,
      height: size.y,
      length: size.z,
    }),
  });
}

/**
 * Fallback spawn search used when the FBX has no single mesh that looks like
 * a bridge deck. It finds an open, horizontal walk surface across the imported
 * cave rather than refusing to load the entire test map.
 *
 * Returned coordinates are local to the cave, ready for the map-root transform.
 */
function normalizeAdminCaveBounds(bounds) {
  const normalized = {
    minX: bounds?.minX ?? bounds?.min?.x,
    maxX: bounds?.maxX ?? bounds?.max?.x,
    minY: bounds?.minY ?? bounds?.min?.y,
    maxY: bounds?.maxY ?? bounds?.max?.y,
    minZ: bounds?.minZ ?? bounds?.min?.z,
    maxZ: bounds?.maxZ ?? bounds?.max?.z,
  };
  return Object.values(normalized).every(Number.isFinite) ? normalized : null;
}

/**
 * Fallback spawn search when no single mesh can be identified as a bridge.
 * Samples the actual imported mesh bounds as well as a cave-wide grid, so a
 * narrow walk surface is not lost between widely spaced global grid points.
 *
 * Returned coordinates are local to the cave, ready for the map-root transform.
 */
export function findAdminCaveWalkableSpawnPlacement(collision, {
  bounds,
  origin = new THREE.Vector3(),
  rootScale = 1,
  gridSize = 17,
  clearanceRadius = 0.3,
} = {}) {
  if (
    !collision ||
    typeof collision.getWalkableHeight !== "function" ||
    typeof collision.isBlocked !== "function"
  ) {
    throw new TypeError("A prepared cave collision system is required.");
  }
  const localBounds = normalizeAdminCaveBounds(bounds);
  if (
    !localBounds ||
    !origin?.isVector3 ||
    !Number.isFinite(rootScale) ||
    rootScale <= 0 ||
    !Number.isInteger(gridSize) ||
    gridSize < 5 ||
    !Number.isFinite(clearanceRadius) ||
    clearanceRadius <= 0
  ) {
    throw new TypeError("Fallback spawn settings are invalid.");
  }
  if (!collision.accelerationReady || collision.disposed) return null;

  const worldBounds = {
    minX: origin.x + localBounds.minX * rootScale,
    maxX: origin.x + localBounds.maxX * rootScale,
    minY: origin.y + localBounds.minY * rootScale,
    maxY: origin.y + localBounds.maxY * rootScale,
    minZ: origin.z + localBounds.minZ * rootScale,
    maxZ: origin.z + localBounds.maxZ * rootScale,
  };
  const width = worldBounds.maxX - worldBounds.minX;
  const height = worldBounds.maxY - worldBounds.minY;
  const length = worldBounds.maxZ - worldBounds.minZ;
  if (width <= clearanceRadius * 2 || length <= clearanceRadius * 2 || height < 0) {
    return null;
  }

  // Keep candidates on the lower part of the cavern, away from the roof.
  const targetY = worldBounds.minY + Math.max(0.1, height * 0.42);
  const maxHeight = Math.max(0.25, height * 0.34);
  const maxDrop = Math.max(0.4, height * 0.58);
  const lowerSurfaceLimit = worldBounds.minY + Math.max(1, height * 0.78);
  const centerX = (worldBounds.minX + worldBounds.maxX) * 0.5;
  const centerZ = (worldBounds.minZ + worldBounds.maxZ) * 0.5;
  let best = null;

  const evaluate = (x, z, referenceY, above, below, shapeBonus = 0) => {
    if (
      x < worldBounds.minX + clearanceRadius ||
      x > worldBounds.maxX - clearanceRadius ||
      z < worldBounds.minZ + clearanceRadius ||
      z > worldBounds.maxZ - clearanceRadius
    ) return;

    const supportY = collision.getWalkableHeight(x, z, referenceY, {
      maxHeight: above,
      maxDrop: below,
      rayClearance: 0.25,
    });
    if (!Number.isFinite(supportY) || supportY > lowerSurfaceLimit) return;
    if (collision.isBlocked(x, z, clearanceRadius, supportY)) return;

    const centerDistance = Math.hypot(
      (x - centerX) / Math.max(width * 0.5, 0.001),
      (z - centerZ) / Math.max(length * 0.5, 0.001)
    );
    const elevation = (supportY - worldBounds.minY) / Math.max(height, 0.001);
    const score = elevation * 0.65 - centerDistance * 0.12 + shapeBonus;
    if (!best || score > best.score) best = { score, x, z, supportY };
  };

  // Prioritize plausible horizontal surfaces found in the real FBX mesh bounds.
  // A few samples along each mesh's long axis are enough to cover a narrow deck
  // without doing a costly dense scan over the full cave footprint.
  const surfaceCandidates = [];
  for (const entry of collision.meshBounds || []) {
    const b = entry.bounds;
    if (!b?.min || !b?.max) continue;
    const sizeX = b.max.x - b.min.x;
    const sizeY = b.max.y - b.min.y;
    const sizeZ = b.max.z - b.min.z;
    const shortExtent = Math.min(sizeX, sizeZ);
    const longExtent = Math.max(sizeX, sizeZ);
    if (
      ![sizeX, sizeY, sizeZ].every(Number.isFinite) ||
      shortExtent < Math.max(0.2, clearanceRadius * 1.35) ||
      sizeY > Math.max(2.5, shortExtent * 0.65) ||
      b.max.y < worldBounds.minY ||
      b.max.y > lowerSurfaceLimit
    ) continue;

    const aspect = longExtent / Math.max(shortExtent, 0.001);
    const flatness = sizeY / Math.max(shortExtent, 0.001);
    surfaceCandidates.push({
      bounds: b,
      aspect,
      flatness,
      rank: Math.log1p(sizeX * sizeZ) + Math.min(2, Math.log1p(aspect)) - flatness * 0.35,
    });
  }
  surfaceCandidates.sort((a, b) => b.rank - a.rank);

  for (const candidate of surfaceCandidates.slice(0, 240)) {
    const b = candidate.bounds;
    const fractions = candidate.bounds.max.x - candidate.bounds.min.x >=
      candidate.bounds.max.z - candidate.bounds.min.z
      ? [[0.2, 0.5], [0.5, 0.5], [0.8, 0.5]]
      : [[0.5, 0.2], [0.5, 0.5], [0.5, 0.8]];
    const candidateDrop = Math.max(
      0.55,
      Math.min(height * 0.36, (b.max.y - b.min.y) + 0.45)
    );
    const shapeBonus = Math.min(0.07, Math.log1p(candidate.aspect) * 0.025);
    for (const [fx, fz] of fractions) {
      evaluate(
        THREE.MathUtils.lerp(b.min.x, b.max.x, fx),
        THREE.MathUtils.lerp(b.min.z, b.max.z, fz),
        b.max.y,
        0.28,
        candidateDrop,
        shapeBonus
      );
    }
  }

  // Keep a broad grid for floors built from many small meshes or merged shell
  // geometry whose individual mesh bounds do not resemble a deck.
  for (let iz = 1; iz < gridSize - 1; iz++) {
    const z = THREE.MathUtils.lerp(
      worldBounds.minZ + clearanceRadius,
      worldBounds.maxZ - clearanceRadius,
      iz / (gridSize - 1)
    );
    for (let ix = 1; ix < gridSize - 1; ix++) {
      const x = THREE.MathUtils.lerp(
        worldBounds.minX + clearanceRadius,
        worldBounds.maxX - clearanceRadius,
        ix / (gridSize - 1)
      );
      evaluate(x, z, targetY, maxHeight, maxDrop);
    }
  }

  if (!best) return null;
  return Object.freeze({
    x: (best.x - origin.x) / rootScale,
    z: (best.z - origin.z) / rootScale,
    deckY: (best.supportY - origin.y) / rootScale,
    source: "walkable-surface-fallback",
    bounds: Object.freeze({ ...localBounds }),
  });
}

/**
 * Lightweight solid collision queries for the isolated cave map.
 *
 * The authored cave remains the visible asset. A set of radial ray probes
 * checks its real triangles at body height, while its world-space bounds keep
 * agents from leaving the open cave entrance or slipping around the scan edge.
 */
export class AdminCaveTestMapCollision {
  constructor(scene,{bounds,origin=new THREE.Vector3(),rootScale=1,groundY=0}={}){
    if(!scene||scene.isObject3D!==true)throw new TypeError("A Three.js cave scene is required.");
    const localBounds=normalizeAdminCaveBounds(bounds);
    if(!localBounds||!origin?.isVector3||!Number.isFinite(rootScale)||rootScale<=0||!Number.isFinite(groundY))throw new TypeError("Cave bounds, a valid origin, a positive root scale, and a finite ground height are required.");
    this.meshes=[];
    this.meshBounds=[];
    this.bvhGeometries=new Set();
    scene.updateMatrixWorld(true);
    scene.traverse(object=>{
      if(object.isMesh&&object.geometry&&object.geometry.getAttribute("position")){
        object.updateWorldMatrix(true,false);
        this.meshes.push(object);
        this.meshBounds.push({
          mesh:object,
          bounds:new THREE.Box3().setFromObject(object)
        });
      }
    });
    if(!this.meshes.length)throw new Error("The cave needs at least one collision mesh.");

    // Build BVHs separately from construction so the browser can yield between
    // meshes instead of freezing while the entire cave is prepared.
    this.accelerationReady=false;
    this.disposed=false;

    this.rootScale=rootScale;
    this.origin=origin.clone();
    this.groundY=groundY;
    this.bounds=Object.freeze({
      minX:origin.x+localBounds.minX*rootScale,
      maxX:origin.x+localBounds.maxX*rootScale,
      minY:origin.y+localBounds.minY*rootScale,
      maxY:origin.y+localBounds.maxY*rootScale,
      minZ:origin.z+localBounds.minZ*rootScale,
      maxZ:origin.z+localBounds.maxZ*rootScale
    });
    this.raycaster=new THREE.Raycaster();
    this.raycaster.near=.025;
    this.raycaster.firstHitOnly=true;
    this.directions=Array.from({length:16},(_,index)=>{
      const angle=index/16*Math.PI*2;
      return new THREE.Vector3(Math.cos(angle),0,Math.sin(angle));
    });
    this.probeHeights=Object.freeze([.55,1.25]);
    this.originScratch=new THREE.Vector3();
    this.rayOriginScratch=new THREE.Vector3();
    this.rayDirectionScratch=new THREE.Vector3();
  }

  getNearbyMeshes(minX,maxX,minY,maxY,minZ,maxZ){
    const nearby=[];
    for(const entry of this.meshBounds){
      const b=entry.bounds;
      if(
        b.max.x<minX||b.min.x>maxX||
        b.max.y<minY||b.min.y>maxY||
        b.max.z<minZ||b.min.z>maxZ
      )continue;
      nearby.push(entry.mesh);
    }
    return nearby;
  }

  /**
   * Build one BVH per unique cave geometry, yielding to the browser between
   * meshes. The progress callback keeps the developer overlay informative,
   * and shouldCancel lets Escape safely interrupt the preparation.
   */
  async buildAcceleration({onProgress,shouldCancel=()=>false}={}){
    if(this.disposed)throw new Error("Cave collision has already been disposed.");
    if(this.accelerationReady)return this;

    const geometries=[...new Set(this.meshes.map(mesh=>mesh.geometry))];
    for(const mesh of this.meshes)mesh.updateWorldMatrix(true,false);

    for(let index=0;index<geometries.length;index++){
      if(this.disposed||shouldCancel())throw new Error("Cave collision build cancelled.");
      const geometry=geometries[index];
      if(!geometry.boundsTree){
        computeBoundsTree.call(geometry,{maxLeafTris:12});
        this.bvhGeometries.add(geometry);
      }
      const completed=index+1;
      onProgress?.({
        completed,
        total:geometries.length,
        percent:Math.round(completed/geometries.length*100)
      });
      // Give input, painting, and rendering a chance to run between meshes.
      await new Promise(resolve=>setTimeout(resolve,0));
    }

    if(this.disposed||shouldCancel())throw new Error("Cave collision build cancelled.");
    for(const mesh of this.meshes)mesh.raycast=acceleratedRaycast;
    this.accelerationReady=true;
    return this;
  }

  getWalkableHeight(x,z,groundY=this.groundY,{
    maxHeight=.42,maxDrop=.55,rayClearance=.20
  }={}){
    if(!this.accelerationReady||this.disposed)return null;
    if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(groundY)||
       !Number.isFinite(maxHeight)||maxHeight<=0||
       !Number.isFinite(maxDrop)||maxDrop<=0||
       !Number.isFinite(rayClearance)||rayClearance<=0)return null;
    this.rayOriginScratch.set(x,groundY+maxHeight+rayClearance,z);
    this.rayDirectionScratch.set(0,-1,0);
    this.raycaster.set(this.rayOriginScratch,this.rayDirectionScratch);
    this.raycaster.near=.001;
    this.raycaster.far=maxHeight+maxDrop+rayClearance;

    // BVH firstHitOnly is useful for the radial wall probes, but it can return
    // a truss beam above the deck and hide the actual walk surface in the same
    // merged mesh. Inspect all crossings and choose the surface nearest the
    // player's current ground height. Absolute normal accepts reversed faces.
    const nearbyMeshes=this.getNearbyMeshes(
      x-.06,x+.06,
      groundY-maxDrop,groundY+maxHeight+rayClearance,
      z-.06,z+.06
    );
    if(!nearbyMeshes.length)return null;
    const firstHitOnly=this.raycaster.firstHitOnly;
    this.raycaster.firstHitOnly=false;
    let hits;
    try{
      hits=this.raycaster.intersectObjects(nearbyMeshes,false);
    }finally{
      this.raycaster.firstHitOnly=firstHitOnly;
    }

    const normalMatrix=new THREE.Matrix3();
    let supportY=null;
    let bestDelta=Infinity;
    for(const hit of hits){
      if(!hit.face||!hit.object)continue;
      normalMatrix.getNormalMatrix(hit.object.matrixWorld);
      const normal=hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
      if(Math.abs(normal.y)<.55||
         hit.point.y>groundY+maxHeight||
         hit.point.y<groundY-maxDrop)continue;
      const delta=Math.abs(hit.point.y-groundY);
      if(delta<bestDelta){
        bestDelta=delta;
        supportY=hit.point.y;
      }
    }
    return supportY;
  }

  isBlocked(x,z,radius=.30,groundY=this.groundY){
    if(!this.accelerationReady||this.disposed)return true;
    if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(groundY))return true;
    const safeRadius=Math.max(.05,Number(radius)||.30);
    const edge=safeRadius+.05;
    if(
      x<this.bounds.minX+edge||x>this.bounds.maxX-edge||
      z<this.bounds.minZ+edge||z>this.bounds.maxZ-edge
    )return true;

    const far=safeRadius+.12;
    const nearbyMeshes=this.getNearbyMeshes(
      x-far,x+far,
      groundY+Math.min(...this.probeHeights)-far,
      groundY+Math.max(...this.probeHeights)+far,
      z-far,z+far
    );
    if(!nearbyMeshes.length)return false;
    for(const height of this.probeHeights){
      this.originScratch.set(x,groundY+height,z);
      for(const direction of this.directions){
        this.raycaster.set(this.originScratch,direction);
        this.raycaster.far=far;
        const hits=this.raycaster.intersectObjects(nearbyMeshes,false);
        if(hits.length&&hits[0].distance<=far)return true;
      }
    }
    return false;
  }

  dispose(){
    if(this.disposed)return;
    this.disposed=true;
    this.accelerationReady=false;
    for(const geometry of this.bvhGeometries){
      disposeBoundsTree.call(geometry);
    }
    this.bvhGeometries.clear();
    this.meshes.length=0;
    this.meshBounds.length=0;
  }
}
