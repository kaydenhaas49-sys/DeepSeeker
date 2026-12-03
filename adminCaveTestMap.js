import * as THREE from "three";
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";

export const ADMIN_CAVE_TEST_MAP_SCALE = 1 / 10;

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
 * Lightweight solid collision queries for the isolated cave map.
 *
 * The authored cave remains the visible asset. A set of radial ray probes
 * checks its real triangles at body height, while its world-space bounds keep
 * agents from leaving the open cave entrance or slipping around the scan edge.
 */
export class AdminCaveTestMapCollision {
  constructor(scene,{bounds,origin=new THREE.Vector3(),rootScale=1}={}){
    if(!scene||scene.isObject3D!==true)throw new TypeError("A Three.js cave scene is required.");
    if(!bounds||!Number.isFinite(rootScale)||rootScale<=0)throw new TypeError("Cave bounds and a positive root scale are required.");
    this.meshes=[];
    this.bvhGeometries=new Set();
    scene.traverse(object=>{
      if(object.isMesh&&object.geometry&&object.geometry.getAttribute("position")){
        this.meshes.push(object);
      }
    });
    if(!this.meshes.length)throw new Error("The cave needs at least one collision mesh.");

    // The scan contains hundreds of thousands of triangles. Build one BVH per
    // unique geometry so movement and spider A* queries do not brute-force it.
    const preparedGeometries=new Set();
    for(const mesh of this.meshes){
      mesh.updateWorldMatrix(true,false);
      const geometry=mesh.geometry;
      if(!preparedGeometries.has(geometry)){
        preparedGeometries.add(geometry);
        if(!geometry.boundsTree){
          computeBoundsTree.call(geometry,{maxLeafTris:12});
          this.bvhGeometries.add(geometry);
        }
      }
      mesh.raycast=acceleratedRaycast;
    }

    this.rootScale=rootScale;
    this.origin=origin.clone();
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
  }

  isBlocked(x,z,radius=.30){
    if(!Number.isFinite(x)||!Number.isFinite(z))return true;
    const safeRadius=Math.max(.05,Number(radius)||.30);
    const edge=safeRadius+.05;
    if(
      x<this.bounds.minX+edge||x>this.bounds.maxX-edge||
      z<this.bounds.minZ+edge||z>this.bounds.maxZ-edge
    )return true;

    const far=safeRadius+.12;
    for(const height of this.probeHeights){
      this.originScratch.set(x,this.origin.y+height,z);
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
    for(const geometry of this.bvhGeometries){
      disposeBoundsTree.call(geometry);
    }
    this.bvhGeometries.clear();
    this.meshes.length=0;
  }
}
