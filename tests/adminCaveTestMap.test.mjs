import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { readFile } from "node:fs/promises";
import {
  ADMIN_CAVE_TEST_MAP_FBX_URL,
  ADMIN_CAVE_TEST_MAP_SCALE,
  findAdminCaveBridgePlacement,
  findAdminCaveWalkableSpawnPlacement,
  prepareAdminCaveTestMapScene,
  AdminCaveTestMapCollision,
} from "../adminCaveTestMap.js";

test("admin cave test map points at the uploaded FBX asset", () => {
  assert.match(ADMIN_CAVE_TEST_MAP_FBX_URL, /\/assets\/environment_sources\/final_cave\/cave\.fbx(?:\?|$)/);
});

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

test("normalizes FBX centimetre-scale coordinates to the intended cave size", () => {
  assert.equal(ADMIN_CAVE_TEST_MAP_SCALE, 0.001);
  const cave = makeCave(2000, 1400, 9000, new THREE.Vector3(1200, 700, -3500));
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
  const cave = makeCave(12000, 3000, 1800, new THREE.Vector3(-800, 400, 2200));
  const result = prepareAdminCaveTestMapScene(cave);

  assert.equal(result.horizontalAxis, "x-rotated-to-z");
  assert.ok(Math.abs(result.dimensions.width - 1.8) < 1e-8);
  assert.ok(Math.abs(result.dimensions.length - 12) < 1e-8);
  assert.ok(Math.abs(result.bounds.minY) < 1e-8);
  assert.ok(Math.abs(result.bounds.minX + 0.9) < 1e-8);
  assert.ok(Math.abs(result.bounds.maxX - 0.9) < 1e-8);
});

test("marks cave meshes as static test-map assets without enabling shadow casting", () => {
  const cave = makeCave(1200, 800, 3200, new THREE.Vector3());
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


test("cave collision follows the scaled cave mesh and its world-space bounds", async () => {
  const cave=makeCave(2000,1400,9000,new THREE.Vector3());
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
  await collision.buildAcceleration();

  assert.equal(collision.meshes.length,1);
  assert.ok(prepared.scene.children[0].geometry.boundsTree);
  assert.equal(collision.raycaster.firstHitOnly,true);
  assert.equal(collision.isBlocked(900,900,.30),false);
  assert.equal(collision.isBlocked(901.1,900,.30),true);
  assert.equal(collision.isBlocked(900,900,1.55),true);
  assert.equal(collision.isBlocked(900,1000,.30),true);
  collision.dispose();
  assert.equal(prepared.scene.children[0].geometry.boundsTree,null);
});


test("finds a bridge deck from geometry without relying on its Blender name",()=>{
  const scene=new THREE.Group();
  const bridgeGeometry=new THREE.PlaneGeometry(4,20);
  bridgeGeometry.rotateX(-Math.PI/2);
  bridgeGeometry.computeBoundingBox();
  bridgeGeometry.boundingBox.min.y-=.1;
  const bridge=new THREE.Mesh(
    bridgeGeometry,
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
  );
  bridge.name="FBX_Mesh_085";
  bridge.position.set(2,.8,-3);
  scene.add(bridge);
  scene.updateMatrixWorld(true);

  const placement=findAdminCaveBridgePlacement(scene);
  assert.ok(placement);
  assert.ok(Math.abs(placement.x-2)<1e-8);
  assert.ok(placement.z>placement.bounds.minZ);
  assert.ok(placement.z<placement.bounds.maxZ);
  assert.ok(Math.abs(placement.deckY-.8)<1e-6);
});

test("finds a bridge mesh inside an arbitrary FBX hierarchy",()=>{
  const scene=new THREE.Group();
  const bridgeNode=new THREE.Group();
  bridgeNode.name="FBX_Model_24";
  const deckGeometry=new THREE.PlaneGeometry(.61,12.5);
  deckGeometry.rotateX(Math.PI/2);
  const deck=new THREE.Mesh(
    deckGeometry,
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
  );
  // The FBX exporter assigns a different mesh name from the Blender object.
  deck.name="Cube.085";
  deck.position.set(.256,.3,-9.33);
  bridgeNode.add(deck);
  scene.add(bridgeNode);
  scene.updateMatrixWorld(true);

  const placement=findAdminCaveBridgePlacement(scene);
  assert.ok(placement,
    "the deck must be found even when its FBX parent and mesh use unrelated names");
  assert.ok(Math.abs(placement.x-.256)<1e-8);
  assert.ok(Math.abs(placement.deckY-.3)<1e-6);
  assert.ok(placement.z>placement.bounds.minZ);
  assert.ok(placement.z<placement.bounds.maxZ);
});

test("finds a reversed-winding bridge without relying on a mesh name",()=>{
  const scene=new THREE.Group();
  const deckGeometry=new THREE.PlaneGeometry(.61,12.5);
  deckGeometry.rotateX(Math.PI/2);
  const deck=new THREE.Mesh(
    deckGeometry,
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
  );
  deck.name="FBX_DeckPiece_02";
  deck.position.set(.256,.3,-9.33);
  scene.add(deck);
  scene.updateMatrixWorld(true);

  const placement=findAdminCaveBridgePlacement(scene);
  assert.ok(placement,"a directly exposed FBX deck mesh must be found");
  assert.ok(Math.abs(placement.deckY-.3)<1e-6,
    "a downward-facing deck must still produce a walkable spawn height");
});

test("finds a bridge after the cave has been normalized",()=>{
  const scene=new THREE.Group();
  const deckGeometry=new THREE.PlaneGeometry(.61,12.5);
  deckGeometry.rotateX(-Math.PI/2);
  deckGeometry.computeBoundingBox();
  const bridge=new THREE.Mesh(
    deckGeometry,
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
  );
  bridge.name="FBX_Walkway_Segment";
  bridge.position.set(.256,.3,-9.33);
  scene.add(bridge);
  scene.updateMatrixWorld(true);

  const placement=findAdminCaveBridgePlacement(scene);
  assert.ok(placement, "the normalized 0.61-unit-wide bridge must remain detectable");
  assert.ok(Math.abs(placement.x-.256)<1e-8);
  assert.ok(Math.abs(placement.deckY-.3)<1e-6);
  assert.ok(placement.z>placement.bounds.minZ);
  assert.ok(placement.z<placement.bounds.maxZ);
});

test("returns no bridge placement when the cave export has no authored bridge mesh",()=>{
  const scene=new THREE.Group();
  scene.add(new THREE.Mesh(
    new THREE.BoxGeometry(12,8,32),
    new THREE.MeshBasicMaterial()
  ));
  assert.equal(findAdminCaveBridgePlacement(scene),null);
});

test("finds the highest walkable surface under the player",async()=>{
  const scene=new THREE.Group();
  const caveFloor=new THREE.Mesh(
    new THREE.BoxGeometry(8,.1,8),
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
  );
  caveFloor.position.y=.05;
  const bridgeDeck=new THREE.Mesh(
    new THREE.BoxGeometry(4,.1,20),
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
  );
  bridgeDeck.position.y=.55;
  scene.add(caveFloor,bridgeDeck);
  scene.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(scene);
  const collision=new AdminCaveTestMapCollision(scene,{bounds,groundY:0});
  await collision.buildAcceleration();

  assert.ok(Math.abs(collision.getWalkableHeight(0,0,.60)-.60)<1e-6);
  assert.ok(Math.abs(collision.getWalkableHeight(3,0,.10)-.10)<1e-6);
  collision.dispose();
});

test("collision probes use the walk surface rather than the lowered cave root",async()=>{
  const cave=new THREE.Group();
  const deck=new THREE.Mesh(
    new THREE.BoxGeometry(.4,.0666666667,.4),
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
  );
  deck.position.y=.3333333333;
  cave.add(deck);
  cave.updateMatrixWorld(true);
  const localBounds=new THREE.Box3().setFromObject(cave);

  const mapRoot=new THREE.Group();
  mapRoot.position.set(900,-.5,900);
  mapRoot.scale.setScalar(1.5);
  mapRoot.add(cave);
  mapRoot.updateMatrixWorld(true);

  const collision=new AdminCaveTestMapCollision(cave,{
    bounds:localBounds,
    origin:mapRoot.position,
    rootScale:mapRoot.scale.x,
    groundY:0
  });
  await collision.buildAcceleration();
  assert.equal(collision.isBlocked(900,900,.20,0),false,
    "the bridge deck directly under the player must not count as a wall");
  collision.dispose();
});

test("cave BVH preparation can be cancelled between geometry batches",async()=>{
  const scene=new THREE.Group();
  scene.add(
    new THREE.Mesh(new THREE.BoxGeometry(2,2,2),new THREE.MeshBasicMaterial()),
    new THREE.Mesh(new THREE.BoxGeometry(3,3,3),new THREE.MeshBasicMaterial())
  );
  scene.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(scene);
  const collision=new AdminCaveTestMapCollision(scene,{bounds});
  let completed=0;
  await assert.rejects(
    collision.buildAcceleration({
      onProgress:progress=>{completed=progress.completed;},
      shouldCancel:()=>completed>=1
    }),
    /cancelled/
  );
  assert.equal(completed,1);
  collision.dispose();
  assert.equal(collision.meshes.length,0);
});


test("finds a narrow FBX bridge at the normalized FBX scale",()=>{
  const scene=new THREE.Group();
  const deckGeometry=new THREE.PlaneGeometry(.061,1.25);
  deckGeometry.rotateX(-Math.PI/2);
  const bridge=new THREE.Mesh(
    deckGeometry,
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
  );
  bridge.name="FBX_Walkway_Segment";
  bridge.position.set(.025,.3,-.625);
  scene.add(bridge);
  scene.updateMatrixWorld(true);

  const placement=findAdminCaveBridgePlacement(scene);
  assert.ok(placement,
    "a valid 0.061-by-1.25-unit deck must remain detectable after FBX normalization");
  assert.ok(placement.x>placement.bounds.minX && placement.x<placement.bounds.maxX);
  assert.ok(Math.abs(placement.deckY-.3)<1e-6);
  assert.ok(placement.z>placement.bounds.minZ);
  assert.ok(placement.z<placement.bounds.maxZ);
});


test("finds a walkable fallback spawn when the cave has no individually identifiable bridge mesh",async()=>{
  const scene=new THREE.Group();
  const floor=new THREE.Mesh(
    new THREE.BoxGeometry(8,.1,8),
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
  );
  floor.position.y=.05;
  floor.name="FBX_CaveFloor";
  scene.add(floor);
  scene.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(scene);

  const mapRoot=new THREE.Group();
  mapRoot.position.set(900,0,900);
  mapRoot.scale.setScalar(1.5);
  mapRoot.add(scene);
  mapRoot.updateMatrixWorld(true);

  const collision=new AdminCaveTestMapCollision(scene,{
    bounds,
    origin:mapRoot.position,
    rootScale:mapRoot.scale.x,
    groundY:0
  });
  await collision.buildAcceleration();
  assert.ok(Object.values(collision.bounds).every(Number.isFinite),
    "Box3 bounds must be normalized before constructing world collision bounds");
  const placement=findAdminCaveWalkableSpawnPlacement(collision,{
    bounds,
    origin:mapRoot.position,
    rootScale:mapRoot.scale.x,
    gridSize:9,
    clearanceRadius:.3
  });
  assert.ok(placement,"a generic horizontal floor must provide a safe fallback spawn");
  assert.equal(placement.source,"walkable-surface-fallback");
  assert.ok(Math.abs(placement.deckY-.1)<1e-6);
  assert.ok(Math.abs(placement.x)<1e-6);
  assert.ok(Math.abs(placement.z)<1e-6);
  collision.dispose();
});

test("walkable height accepts reversed FBX triangle winding",async()=>{
  const scene=new THREE.Group();
  const deckGeometry=new THREE.PlaneGeometry(4,12);
  deckGeometry.rotateX(Math.PI/2);
  const deck=new THREE.Mesh(
    deckGeometry,
    new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
  );
  deck.position.y=.6;
  scene.add(deck);
  scene.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(scene);
  const collision=new AdminCaveTestMapCollision(scene,{bounds,groundY:.6});
  await collision.buildAcceleration();

  assert.ok(Math.abs(collision.getWalkableHeight(0,0,.6)-.6)<1e-6);
  collision.dispose();
});

test("loads the committed cave FBX and builds collision from its actual meshes",async()=>{
  const source=await readFile(new URL("../assets/environment_sources/final_cave/cave.fbx",import.meta.url));
  const arrayBuffer=source.buffer.slice(
    source.byteOffset,
    source.byteOffset+source.byteLength
  );
  let loaded;
  const originalWindow=globalThis.window;
  try{
    // FBXLoader creates its exported camera using the browser viewport size.
    // The test does not render, so provide only the two dimensions it reads.
    if(typeof globalThis.window==="undefined"){
      globalThis.window={innerWidth:1280,innerHeight:720};
    }
    loaded=new FBXLoader().parse(arrayBuffer,"");
  }finally{
    if(typeof originalWindow==="undefined")delete globalThis.window;
    else globalThis.window=originalWindow;
  }
  assert.ok(loaded?.isObject3D,"FBXLoader must return a Three.js scene");

  const prepared=prepareAdminCaveTestMapScene(loaded);
  const bridge=findAdminCaveBridgePlacement(prepared.scene);
  const preparedDimensions=prepared.dimensions;
  assert.ok(preparedDimensions.width>50&&preparedDimensions.width<80,
    "the FBX lateral span must be normalized into the expected Blender-scale range");
  assert.ok(prepared.dimensions.height>40&&prepared.dimensions.height<65,
    "the FBX vertical span must not retain its 100x unit mismatch");
  assert.ok(prepared.dimensions.length>150&&prepared.dimensions.length<220,
    "the FBX long axis must be normalized to a walkable cave scale");
  const root=new THREE.Group();
  root.scale.setScalar(1.5);
  root.add(prepared.scene);
  root.updateMatrixWorld(true);

  const collision=new AdminCaveTestMapCollision(prepared.scene,{
    bounds:prepared.bounds,
    origin:root.position,
    rootScale:root.scale.x,
    groundY:0
  });
  try{
    await collision.buildAcceleration();
    const hasPlayerClearance=(candidate)=>{
      if(!candidate)return false;
      const x=root.position.x+candidate.x*root.scale.x;
      const z=root.position.z+candidate.z*root.scale.z;
      const y=root.position.y+candidate.deckY*root.scale.y;
      const support=collision.getWalkableHeight(x,z,y,{
        maxHeight:.2,maxDrop:.45,rayClearance:.25
      });
      return Number.isFinite(support)&&Math.abs(support-y)<.08&&
        !collision.isBlocked(x,z,.34,support);
    };
    const bridgeClearance=hasPlayerClearance(bridge);
    const placement=bridgeClearance?bridge:
      findAdminCaveWalkableSpawnPlacement(collision,{
        bounds:prepared.bounds,
        origin:root.position,
        rootScale:root.scale.x,
        gridSize:19,
        clearanceRadius:.34
      });
    assert.ok(placement,"the real FBX must provide a deck or another clear walkable spawn");

    const structuralMeshes=collision.meshes
      .filter(mesh=>!mesh.name.includes("|Dupli|"))
      .map(mesh=>{
        const bounds=new THREE.Box3().setFromObject(mesh);
        const size=bounds.getSize(new THREE.Vector3());
        const center=bounds.getCenter(new THREE.Vector3());
        const position=mesh.geometry.getAttribute("position");
        const normal=mesh.geometry.getAttribute("normal");
        const index=mesh.geometry.index;
        const normalMatrix=new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
        const horizontal=[];
        const triangleCount=index?index.count/3:Math.floor(position.count/3);
        for(let tri=0;tri<triangleCount;tri++){
          const ia=index?index.getX(tri*3):tri*3;
          const ib=index?index.getX(tri*3+1):tri*3+1;
          const ic=index?index.getX(tri*3+2):tri*3+2;
          const a=new THREE.Vector3().fromBufferAttribute(position,ia).applyMatrix4(mesh.matrixWorld);
          const b=new THREE.Vector3().fromBufferAttribute(position,ib).applyMatrix4(mesh.matrixWorld);
          const c=new THREE.Vector3().fromBufferAttribute(position,ic).applyMatrix4(mesh.matrixWorld);
          const faceNormal=b.clone().sub(a).cross(c.clone().sub(a)).normalize();
          if(Math.abs(faceNormal.y)<.9)continue;
          horizontal.push({y:(a.y+b.y+c.y)/3,x:(a.x+b.x+c.x)/3,z:(a.z+b.z+c.z)/3,normalY:faceNormal.y,area:b.clone().sub(a).cross(c.clone().sub(a)).length()*.5});
        }
        horizontal.sort((a,b)=>b.area-a.area);
        return {
          name:mesh.name,
          size:{x:size.x,y:size.y,z:size.z},
          center:center.toArray(),
          bounds:{min:bounds.min.toArray(),max:bounds.max.toArray()},
          vertexCount:position.count,
          triangles:triangleCount,
          horizontalTriangleCount:horizontal.length,
          highestHorizontal:horizontal.slice(0,12)
        };
      });
    console.log("FBX_STRUCTURAL_RUNTIME",JSON.stringify(structuralMeshes));

    console.log("FBX_SPAWN_RESULT",JSON.stringify({
      source:placement.source,
      bridgeDetected:Boolean(bridge),
      bridgeClearance,
      position:{x:placement.x,y:placement.deckY,z:placement.z},
      preparedDimensions:prepared.dimensions,
      preparedBounds:prepared.bounds,
      deckDimensions:bridge?.dimensions||null,
      meshCount:collision.meshes.length,
      uniqueGeometryCount:new Set(collision.meshes.map(mesh=>mesh.geometry)).size,
      largestMeshBounds:collision.meshBounds
        .map(({mesh,bounds})=>{
          const size=bounds.getSize(new THREE.Vector3());
          return {
            name:mesh.name,
            size:{x:size.x,y:size.y,z:size.z},
            center:bounds.getCenter(new THREE.Vector3()).toArray(),
            min:bounds.min.toArray(),
            max:bounds.max.toArray(),
            vertices:mesh.geometry.getAttribute("position")?.count||0,
            triangles:mesh.geometry.index
              ?mesh.geometry.index.count/3
              :(mesh.geometry.getAttribute("position")?.count||0)/3
          };
        })
        .sort((a,b)=>(b.size.x*b.size.z)-(a.size.x*a.size.z))
        .slice(0,24)
    }));
    const worldX=root.position.x+placement.x*root.scale.x;
    const worldZ=root.position.z+placement.z*root.scale.z;
    const worldY=root.position.y+placement.deckY*root.scale.y;
    const supportY=collision.getWalkableHeight(worldX,worldZ,worldY,{
      maxHeight:.2,maxDrop:.45,rayClearance:.25
    });
    assert.equal(collision.isBlocked(worldX,worldZ,.34,supportY),false,
      "the selected FBX surface must have player clearance");
    assert.ok(Number.isFinite(supportY),
      "the player spawn must be supported by a real FBX triangle");
    assert.ok(Math.abs(supportY-worldY)<.08,
      "the spawn height must match the real FBX walk surface");
  }finally{
    collision.dispose();
  }
});
