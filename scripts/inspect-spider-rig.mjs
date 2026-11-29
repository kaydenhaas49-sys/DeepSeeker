import * as THREE from "three";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { SpiderLegIK } from "../spiderLegIK.js";

const archivePath = "assets/Spider-Psionic.zip";
const entries = execFileSync("unzip", ["-Z1", archivePath], { encoding: "utf8" })
  .split(/\r?\n/)
  .filter(name => /\.fbx$/i.test(name));

if (!entries.length) {
  throw new Error(`No FBX files found in ${archivePath}`);
}

// FBXLoader only needs a texture object while building materials. The rig
// inspection intentionally skips image decoding and GPU/WebGL initialization.
globalThis.window = globalThis.window || { URL: globalThis.URL };
const originalTextureLoad = THREE.TextureLoader.prototype.load;
THREE.TextureLoader.prototype.load = function () {
  return new THREE.Texture();
};

function objectPath(object) {
  const names = [];
  for (let node = object; node; node = node.parent) {
    if (node.name) names.unshift(node.name);
  }
  return names.join("/");
}

function worldPosition(object) {
  const position = new THREE.Vector3();
  object.getWorldPosition(position);
  return { x: +position.x.toFixed(6), y: +position.y.toFixed(6), z: +position.z.toFixed(6) };
}

function depthOf(object) {
  let depth = 0;
  for (let node = object.parent; node; node = node.parent) depth++;
  return depth;
}

function inspect(root, source) {
  // Match fitSpiderModel() in main.js: gameplay scales the imported model to
  // SPIDER_TARGET_SPAN = 8.2 * 1.5 world units.
  const unscaledBounds = new THREE.Box3().setFromObject(root);
  const unscaledSize = unscaledBounds.getSize(new THREE.Vector3());
  const maxDimension = Math.max(unscaledSize.x, unscaledSize.y, unscaledSize.z);
  if (!Number.isFinite(maxDimension) || maxDimension <= 1e-6) {
    throw new Error("Invalid FBX bounds for " + source);
  }
  const gameplayScale = 12.3 / maxDimension;
  root.scale.multiplyScalar(gameplayScale);
  root.updateMatrixWorld(true);
  const all = [];
  root.traverse(object => all.push(object));
  const bones = all.filter(object => object.isBone);
  const boneIndex = new Map(bones.map((bone, index) => [bone, index]));
  const skinnedMeshes = all.filter(object => object.isSkinnedMesh && object.skeleton);
  const skeletons = [...new Set(skinnedMeshes.map(mesh => mesh.skeleton))];
  const oneLegIkProbe = (() => {
    if (skeletons.length !== 1) throw new Error(`Expected one spider skeleton, found ${skeletons.length}`);
    const skeleton = skeletons[0];
    const chainNames = ["L_Leg1", "L_Leg11", "L_Leg12", "L_Leg13", "L_Leg14"];
    const chain = chainNames.map(name => skeleton.bones.find(bone => bone.name === name) || null);
    if (chain.some(bone => !bone) || chain.some((bone, index) => index > 0 && bone.parent !== chain[index - 1])) {
      throw new Error("The authored L1 five-bone chain could not be mapped from this FBX");
    }
    const locator = root.getObjectByName("L1");
    if (!locator || locator.isBone) throw new Error("The authored L1 foot locator is missing");
    const restQuaternions = chain.map(bone => bone.quaternion.clone());
    const settings = [
      { name: "runtime", iterations: 5, maxStepAngle: 0.24, tolerance: 0.025 },
      { name: "balanced", iterations: 8, maxStepAngle: 0.32, tolerance: 0.06 },
      { name: "extended", iterations: 24, maxStepAngle: 0.4, tolerance: 0.15 },
    ];
    const probes = settings.map(setting => {
      chain.forEach((bone, index) => bone.quaternion.copy(restQuaternions[index]));
      root.updateMatrixWorld(true);
      const target = locator.getWorldPosition(new THREE.Vector3());
      const before = chain.at(-1).getWorldPosition(new THREE.Vector3()).distanceTo(target);
      const solver = new SpiderLegIK(chain, setting);
      const result = solver.solve(target);
      root.updateMatrixWorld(true);
      const after = chain.at(-1).getWorldPosition(new THREE.Vector3()).distanceTo(target);
      const finitePose = chain.every(bone =>
        Number.isFinite(bone.quaternion.x) && Number.isFinite(bone.quaternion.y) &&
        Number.isFinite(bone.quaternion.z) && Number.isFinite(bone.quaternion.w)
      );
      if (!finitePose || !Number.isFinite(after) || after >= before) {
        throw new Error("One-leg FBX IK did not improve its locator error for " + setting.name);
      }
      return {
        name: setting.name,
        iterations: setting.iterations,
        maxStepAngle: setting.maxStepAngle,
        tolerance: setting.tolerance,
        maxReach: solver.maxReach,
        initialError: before,
        finalError: after,
        improvement: before - after,
        clamped: result.clamped,
        solverReportedSolved: result.solved,
        finitePose,
      };
    });
    chain.forEach((bone, index) => bone.quaternion.copy(restQuaternions[index]));
    root.updateMatrixWorld(true);
    const runtimeProbe = probes.find(probe => probe.name === "runtime");
    if (!runtimeProbe) throw new Error("Missing runtime IK probe");
    return {
      chain: chainNames,
      locator: locator.name,
      gameplayScale,
      probes,
      runtimeProbe,
    };
  })();
  const boneRows = bones.map((bone, index) => {
    const boneChildren = bone.children.filter(child => child.isBone);
    return {
      index,
      name: bone.name || `(unnamed-${index})`,
      parentIndex: boneIndex.has(bone.parent) ? boneIndex.get(bone.parent) : null,
      parentName: bone.parent?.name || null,
      depth: depthOf(bone),
      childBoneIndices: boneChildren.map(child => boneIndex.get(child)),
      childNames: boneChildren.map(child => child.name),
      position: worldPosition(bone),
      isLeaf: boneChildren.length === 0,
    };
  });
  const empties = all.filter(object =>
    !object.isBone && !object.isMesh && !object.isLine && !object.isPoints &&
    object.children.length === 0
  ).map(object => ({
    name: object.name || "(unnamed)",
    path: objectPath(object),
    position: worldPosition(object),
  }));
  const locatorCandidates = all.filter(object =>
    !object.isBone && /foot|toe|tars|locat|effector|ankle|ik[_ -]?target|^[LR][1-4]$/i.test(object.name || "")
  ).map(object => ({
    name: object.name,
    type: object.type,
    path: objectPath(object),
    position: worldPosition(object),
    parentName: object.parent?.name || null,
  }));
  const leafChains = [];
  for (const leaf of bones.filter(bone => bone.children.every(child => !child.isBone))) {
    const chain = [leaf];
    let cursor = leaf;
    while (cursor.parent?.isBone && cursor.parent.children.filter(child => child.isBone).length === 1) {
      cursor = cursor.parent;
      chain.unshift(cursor);
      if (chain.length > 12) break;
    }
    if (chain.length >= 3) {
      leafChains.push({
        length: chain.length,
        names: chain.map(bone => bone.name),
        indices: chain.map(bone => boneIndex.get(bone)),
        start: worldPosition(chain[0]),
        end: worldPosition(chain.at(-1)),
        rootPath: objectPath(chain[0]),
      });
    }
  }
  const animationClips = (root.animations || []).map(clip => ({
    name: clip.name,
    duration: clip.duration,
    tracks: clip.tracks.length,
  }));
  return {
    source,
    gameplayScale,
    objectCount: all.length,
    boneCount: bones.length,
    skinnedMeshCount: skinnedMeshes.length,
    skeletonCount: skeletons.length,
    oneLegIkProbe,
    skeletons: skeletons.map((skeleton, index) => ({
      index,
      boneCount: skeleton.bones.length,
      meshNames: skinnedMeshes.filter(mesh => mesh.skeleton === skeleton).map(mesh => mesh.name),
      boneNames: skeleton.bones.map(bone => bone.name),
    })),
    boneRows,
    leafChains,
    locatorCandidates,
    emptyLeafObjects: empties,
    animationClips,
  };
}

const results = [];
const loader = new FBXLoader();
for (const entry of entries) {
  const buffer = execFileSync("unzip", ["-p", archivePath, entry], {
    maxBuffer: 256 * 1024 * 1024,
  });
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const root = loader.parse(arrayBuffer, "assets/");
  results.push(inspect(root, entry));
}

THREE.TextureLoader.prototype.load = originalTextureLoad;
const report = {
  generatedAt: new Date().toISOString(),
  threeVersion: THREE.REVISION,
  archive: archivePath,
  fbxFiles: results,
};
writeFileSync("spider-rig-inspection.json", JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  threeVersion: report.threeVersion,
  fbxFiles: results.map(result => ({
    source: result.source,
    bones: result.boneCount,
    skinnedMeshes: result.skinnedMeshCount,
    skeletons: result.skeletonCount,
    chains: result.leafChains.length,
    locators: result.locatorCandidates.length,
    animations: result.animationClips,
  })),
  report: "spider-rig-inspection.json",
}, null, 2));
