import * as THREE from "three";
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";

export const ADMIN_CAVE_TEST_MAP_SCALE = 1 / 10;

export const ADMIN_CAVE_TEST_MAP_GLB_URL =
  "./assets/environment_sources/final_cave/Cave.glb?v=20261203-bridge-spawn";

/**
 * Normalize the exported Blender cave for the isolated browser test map.
 * Blender exports Y-up glTF, so the cave's longest horizontal axis is kept
 * along Three.js +Z and its lowest point is placed on the test-map floor.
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
 * Find the authored bridge inside the normalized cave and identify a safe
 * spawn point on its upper walk surface. Blender exports the bridge meshes
 * under Blender nodes with names beginning "Cube.001".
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
  const bridgeMeshes = new Set();
  scene.traverse((object) => {
    // glTF exports a Blender object name on the node, while its mesh data can
    // carry a different name (the current cave exports Cube.001 -> Cube.002).
    // Walk descendants so multi-material bridge objects are detected too.
    if (!/^Cube\\.001(?:_|$)/.test(object.name || "")) return;
    object.traverse((child) => {
      if (child.isMesh && child.geometry?.getAttribute("position")) {
        bridgeMeshes.add(child);
      }
    });
  });
  if (!bridgeMeshes.size) return null;
  const bridgeMeshList = [...bridgeMeshes];

  const bounds = new THREE.Box3().makeEmpty();
  for (const mesh of bridgeMeshList) bounds.expandByObject(mesh);
  if (bounds.isEmpty()) return null;

  const size = bounds.getSize(new THREE.Vector3());
  // This scene has already been normalized to one-tenth scale. Keep the
  // minimum width in the same coordinate space instead of applying the
  // unscaled one-unit threshold (the authored bridge is about 0.61 units wide).
  if (size.x < ADMIN_CAVE_TEST_MAP_SCALE || size.z < 3 || size.y < 0) return null;

  const x = (bounds.min.x + bounds.max.x) * 0.5;
  const inset = Math.min(spawnInset, Math.max(1.5, size.z * 0.32));
  const z = Math.min(bounds.max.z - 1, bounds.min.z + inset);
  // Cast from above the highest truss. The supplied bridge's walk-deck faces
  // are wound downward, so deck detection must not depend on face-normal sign.
  const rayY = bounds.max.y + rayStartHeight;
  if (!Number.isFinite(rayY) || rayY <= bounds.min.y) return null;

  const raycaster = new THREE.Raycaster();
  raycaster.near = 0.001;
  raycaster.far = rayY - bounds.min.y + 0.18;
  raycaster.set(
    new THREE.Vector3(x, rayY, z),
    new THREE.Vector3(0, -1, 0)
  );

  const hits = raycaster.intersectObjects(bridgeMeshList, false);
  const normalMatrix = new THREE.Matrix3();
  let support = null;
  for (const hit of hits) {
    if (!hit.face || !hit.object) continue;
    normalMatrix.getNormalMatrix(hit.object.matrixWorld);
    const normal = hit.face.normal.clone().applyMatrix3(normalMatrix).normalize();
    // The bridge's upper deck faces are upward-facing but some are steeply
    // pitched; the overhead truss lives above this lower height band.
    if (normal.y < 0.55) continue;
    if (hit.point.y < bounds.min.y - 0.04 ||
        hit.point.y > bounds.min.y + maxSurfaceHeight) continue;
    if (!support || hit.point.y > support.y) {
      support = {y: hit.point.y};
    }
  }
  if (!support) return null;

  return Object.freeze({
    x,
    z,
    deckY: support.y,
    bounds: Object.freeze({
      minX: bounds.min.x,
      maxX: bounds.max.x,
      minY: bounds.min.y,
      maxY: bounds.max.y,
      minZ: bounds.min.z,
      maxZ: bounds.max.z,
    }),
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
    if(!bounds||!Number.isFinite(rootScale)||rootScale<=0||!Number.isFinite(groundY))throw new TypeError("Cave bounds, a positive root scale, and a finite ground height are required.");
    this.meshes=[];
    this.bvhGeometries=new Set();
    scene.traverse(object=>{
      if(object.isMesh&&object.geometry&&object.geometry.getAttribute("position")){
        this.meshes.push(object);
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
      minX:origin.x+bounds.minX*rootScale,
      maxX:origin.x+bounds.maxX*rootScale,
      minY:origin.y+bounds.minY*rootScale,
      maxY:origin.y+bounds.maxY*rootScale,
      minZ:origin.z+bounds.minZ*rootScale,
      maxZ:origin.z+bounds.maxZ*rootScale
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
    const firstHitOnly=this.raycaster.firstHitOnly;
    this.raycaster.firstHitOnly=false;
    let hits;
    try{
      hits=this.raycaster.intersectObjects(this.meshes,false);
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
      if(normal.y<.55||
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
    for(const height of this.probeHeights){
      this.originScratch.set(x,groundY+height,z);
      for(const direction of this.directions){
        this.raycaster.set(this.originScratch,direction);
        this.raycaster.far=far;
        const hits=this.raycaster.intersectObjects(this.meshes,false);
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
  }
}
