import test from "node:test";
import { SpiderHunter, shouldStartSpiderLunge } from "../spiderHunter.js";
import { SpiderSurfaceController } from "../spiderSurface.js";
import assert from "node:assert/strict";
import * as THREE from "three";
import { SpiderLegIK, SpiderGroundGait, SpiderSurfaceGait, SpiderWallCrawlGait, SPIDER_WALL_REACH_LEG_LAYOUT, SPIDER_WALL_CRAWL_TIMING, getWallCrawlPathPose, projectWallFootTargetToReach, projectGroundFootTargetToReach, projectSurfaceFootTargetToReach, sortWallReachLegsFrontToBack, applyProceduralFootSwingTarget } from "../spiderLegIK.js";

function makeChain(){
  const rig=new THREE.Group();
  const names=["L_Leg1","L_Leg11","L_Leg12","L_Leg13","L_Leg14"];
  const chain=[];
  let parent=rig;
  for(const name of names){
    const bone=new THREE.Bone();
    bone.name=name;
    bone.position.set(0,chain.length===0?0:1,0);
    parent.add(bone);
    chain.push(bone);
    parent=bone;
  }
  rig.updateMatrixWorld(true);
  return {rig,chain};
}

test("acceptsTheAuthoredFiveBoneParentToChildChain",()=>{
  const {chain}=makeChain();
  const solver=new SpiderLegIK(chain);
  assert.equal(solver.chain.length,5);
  assert.equal(solver.effector.name,"L_Leg14");
  assert.ok(solver.maxReach>3.9&&solver.maxReach<4.1);
});

test("rejectsDisconnectedOrDuplicatedChains",()=>{
  const {chain}=makeChain();
  const unrelated=new THREE.Bone();
  assert.throws(()=>new SpiderLegIK([chain[0],unrelated,chain[2]]),/parent-to-child/);
  assert.throws(()=>new SpiderLegIK([chain[0],chain[1],chain[1]]),/duplicate/);
});

test("ccdMovesTheEffectorTowardAReachableWorldTargetAndKeepsTheRootPinned",()=>{
  const {chain}=makeChain();
  const solver=new SpiderLegIK(chain,{iterations:16,maxStepAngle:.55,tolerance:.01});
  const rootBefore=chain[0].getWorldPosition(new THREE.Vector3()).clone();
  const target=new THREE.Vector3(2.0,2.0,0);
  const before=chain.at(-1).getWorldPosition(new THREE.Vector3()).distanceTo(target);
  const result=solver.solve(target);
  const after=chain.at(-1).getWorldPosition(new THREE.Vector3()).distanceTo(target);
  const rootAfter=chain[0].getWorldPosition(new THREE.Vector3());
  assert.ok(after<before*.35);
  assert.ok(result.distance<before);
  assert.ok(rootAfter.distanceTo(rootBefore)<1e-8);
  for(const bone of chain){
    assert.ok(Number.isFinite(bone.quaternion.x));
    assert.ok(Number.isFinite(bone.quaternion.y));
    assert.ok(Number.isFinite(bone.quaternion.z));
    assert.ok(Number.isFinite(bone.quaternion.w));
  }
});

test("keepsTheLowerDistalLegJointsRigidDuringIK",()=>{
  const {chain}=makeChain();
  const solver=new SpiderLegIK(chain,{
    iterations:24,maxStepAngle:.65,tolerance:.015,
    activeJointCount:3
  });
  const distalBefore=chain.slice(3).map(bone=>bone.quaternion.clone());
  const proximalBefore=chain.slice(0,3).map(bone=>bone.quaternion.clone());
  const result=solver.solve(new THREE.Vector3(2.2,1.8,.2));
  assert.ok(result.distance<.25,"residual "+result.distance);
  for(let index=3;index<chain.length;index++){
    assert.ok(
      chain[index].quaternion.angleTo(distalBefore[index-3])<1e-12,
      "distal joint "+index+" must retain its authored local rotation"
    );
  }
  assert.ok(
    chain.slice(0,3).some((bone,index)=>bone.quaternion.angleTo(proximalBefore[index])>1e-4),
    "the proximal joints should still articulate to reach the target"
  );
});

test("rejectsAnActiveJointCountThatWouldIncludeTheEffector",()=>{
  const {chain}=makeChain();
  assert.throws(()=>new SpiderLegIK(chain,{activeJointCount:chain.length}),/activeJointCount/);
  assert.throws(()=>new SpiderLegIK(chain,{activeJointCount:0}),/activeJointCount/);
});

test("wallCrawlTuningIsFasterLowerAndWider",()=>{
  assert.ok(SPIDER_WALL_CRAWL_TIMING.angularSpeed>.18);
  assert.ok(SPIDER_WALL_CRAWL_TIMING.stride>.82);
  assert.ok(SPIDER_WALL_CRAWL_TIMING.stepDuration<.42);
  assert.ok(SPIDER_WALL_CRAWL_TIMING.bodyCenterHeight<6.65);
  assert.ok(SPIDER_WALL_CRAWL_TIMING.bodyClearance<.6,"the body should stay close to the wall");
  assert.ok(SPIDER_WALL_CRAWL_TIMING.legSpreadX>1);
  assert.ok(SPIDER_WALL_CRAWL_TIMING.legSpreadZ>1);
  assert.ok(SPIDER_WALL_CRAWL_TIMING.activeJointCount<4);
});
test("clampsUnreachableTargetsToTheMeasuredChainReach",()=>{
  const {chain}=makeChain();
  const solver=new SpiderLegIK(chain,{iterations:24,maxStepAngle:.75,tolerance:.04});
  const result=solver.solve(new THREE.Vector3(100,0,0));
  assert.equal(result.clamped,true);
  assert.ok(result.distance<.25,`residual ${result.distance}`);
});

test("rejectsNonFiniteTargetsWithoutChangingThePose",()=>{
  const {chain}=makeChain();
  const solver=new SpiderLegIK(chain);
  const before=chain.map(bone=>bone.quaternion.clone());
  const result=solver.solve({x:NaN,y:0,z:0});
  assert.equal(result.reason,"invalid-target");
  for(let index=0;index<chain.length;index++){
    assert.ok(chain[index].quaternion.angleTo(before[index])<1e-12);
  }
});


test("mapsAllEightAuthoredLegChainsToTheirFootLocators",()=>{
  assert.equal(SPIDER_WALL_REACH_LEG_LAYOUT.length,8);
  assert.deepEqual(
    SPIDER_WALL_REACH_LEG_LAYOUT.map(leg=>leg.id),
    ["L1","R2","L3","R4","R1","L2","R3","L4"]
  );
  for(const leg of SPIDER_WALL_REACH_LEG_LAYOUT){
    assert.equal(leg.chain.length,5);
    assert.equal(leg.chain[4],leg.chain[0].replace(/(\\d+)$/,"$1")+"4");
    assert.ok(leg.wallHeight>3&&leg.wallHeight<8);
  }
});

test("sortsAuthoredLegsFrontToBackUsingTheFBXForwardAxis",()=>{
  const sorted=sortWallReachLegsFrontToBack([
    {id:"rear-left",frontness:-2},
    {id:"front-right",frontness:3},
    {id:"rear-right",frontness:-1},
    {id:"front-left",frontness:2}
  ]);
  assert.deepEqual(sorted.map(leg=>leg.id),[
    "front-right","front-left","rear-right","rear-left"
  ]);
});

test("wallCrawlPathMovesOnTheWallPlaneWithAContinuousTangent",()=>{
  const pose=getWallCrawlPathPose(0,{
    centerX:5,centerY:8,radiusX:3,radiusY:2,angularSpeed:.2
  });
  assert.ok(Math.abs(pose.position.x-8)<1e-10);
  assert.ok(Math.abs(pose.position.y-8)<1e-10);
  assert.equal(pose.position.z,0);
  assert.ok(Math.abs(pose.forward.x)<1e-10);
  assert.ok(Math.abs(pose.forward.y-1)<1e-10);
  assert.ok(Math.abs(pose.forward.length()-1)<1e-10);

  const later=getWallCrawlPathPose(Math.PI/.4,{
    centerX:5,centerY:8,radiusX:3,radiusY:2,angularSpeed:.2
  });
  assert.ok(Math.abs(later.position.x-5)<1e-10);
  assert.ok(Math.abs(later.position.y-10)<1e-10);
  assert.ok(later.forward.x<-.999);
  assert.ok(Math.abs(later.forward.y)<1e-10);
  assert.ok(SPIDER_WALL_CRAWL_TIMING.stepDuration<.42);
});

test("projectsWallFootContactsOntoTheSurfaceAndInsideMeasuredLegReach",()=>{
  const root=new THREE.Vector3(0,0,2);
  const desired=new THREE.Vector3(10,0,9);
  const target=projectWallFootTargetToReach(
    new THREE.Vector3(),desired,root,0,4,.9
  );
  assert.equal(target.z,0);
  assert.ok(target.x>0&&target.x<4);
  assert.ok(Math.abs(target.y)<1e-10);
  assert.ok(target.distanceTo(root)<=4*.9+1e-10);
});

test("wallFootProjectionRejectsInvalidReachData",()=>{
  assert.throws(()=>projectWallFootTargetToReach(
    new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3(),0,0,.9
  ),/Invalid wall foot target/);
});



test("usesTheUploadedProceduralSpiderFootfallCurveForWorldSpaceWallTargets",()=>{
  const from=new THREE.Vector3(1,2,3);
  const to=new THREE.Vector3(9,6,-1);
  const target=new THREE.Vector3();
  const progress=.25;
  applyProceduralFootSwingTarget(target,from,to,progress,{liftY:.42,liftZ:.32});

  const eased=progress*progress*(3-2*progress);
  const lift=Math.sin(Math.PI*Math.pow(progress,.82));
  assert.ok(Math.abs(target.x-(from.x+(to.x-from.x)*eased))<1e-10);
  assert.ok(Math.abs(target.y-(from.y+(to.y-from.y)*eased+lift*.42))<1e-10);
  assert.ok(Math.abs(target.z-(from.z+(to.z-from.z)*eased+lift*.32))<1e-10);

  applyProceduralFootSwingTarget(target,from,to,0,{liftY:.42,liftZ:.32});
  assert.ok(target.distanceTo(from)<1e-10);
  applyProceduralFootSwingTarget(target,from,to,1,{liftY:.42,liftZ:.32});
  assert.ok(target.distanceTo(to)<1e-10);
});

function makeEightLegGroundRig(){
  const entity=new THREE.Group();
  const model=new THREE.Group();
  entity.add(model);
  for(const definition of SPIDER_WALL_REACH_LEG_LAYOUT){
    const ordinal=Number(definition.id.slice(-1))-1;
    const side=definition.side==="left"?-1:1;
    let parent=model;
    const chain=[];
    for(let index=0;index<5;index++){
      const bone=new THREE.Bone();
      bone.name=definition.chain[index];
      bone.position.set(
        index===0?side*(1.0+ordinal*.08):0,
        index===0?1.15:-.5,
        index===0?(1.25-ordinal*.72):0
      );
      parent.add(bone);
      chain.push(bone);
      parent=bone;
    }
    const locator=new THREE.Object3D();
    locator.name=definition.id;
    locator.position.set(
      side*(1.45+ordinal*.08),
      .02,
      1.25-ordinal*.72
    );
    model.add(locator);
  }
  entity.updateMatrixWorld(true);
  return {entity,model};
}

test("projectsGroundContactsOntoTheFloorAndInsideMeasuredReach",()=>{
  const root=new THREE.Vector3(0,1,0);
  const target=projectGroundFootTargetToReach(
    new THREE.Vector3(),new THREE.Vector3(20,8,0),root,.02,2,.9
  );
  assert.equal(target.y,.02);
  assert.ok(target.x>0&&target.x<2);
  assert.ok(target.distanceTo(root)<=1.8+1e-10);
});

test("groundGaitUsesAllEightAuthoredChainsAndAlternatesFourLegGroups",()=>{
  const {entity,model}=makeEightLegGroundRig();
  const gait=new SpiderGroundGait(entity,model,{iterations:8});
  assert.equal(gait.legs.length,8);
  assert.ok(gait.legs.every(leg=>leg.solver.activeJointCount===3));
  let result;
  for(let frame=0;frame<2;frame++){
    result=gait.update(.05,{
      speed:6,
      forward:new THREE.Vector3(0,0,1)
    });
  }
  assert.equal(result.active,true);
  assert.equal(result.running,true);
  assert.ok(entity.position.y<.02,"the spider body should crouch while moving");
  assert.equal(result.stepping,4);
  assert.equal(gait.legs.filter(leg=>leg.stepping).length,4);
  for(const leg of gait.legs){
    assert.ok(Number.isFinite(leg.result.distance));
    assert.ok(leg.result.distance<.4);
  }
  gait.reset();
  assert.ok(Math.abs(entity.position.y-.02)<1e-10,"the body should return to its resting height");
});

test("groundGaitKeepsDistalLowerLegJointsRigidDuringWalking",()=>{
  const {entity,model}=makeEightLegGroundRig();
  const gait=new SpiderGroundGait(entity,model,{iterations:10});
  const distalBefore=gait.legs.map(leg=>leg.solver.chain.slice(3).map(
    bone=>bone.quaternion.clone()
  ));
  gait.update(.05,{speed:6,forward:new THREE.Vector3(0,0,1)});
  for(let legIndex=0;legIndex<gait.legs.length;legIndex++){
    const distal=gait.legs[legIndex].solver.chain.slice(3);
    for(let jointIndex=0;jointIndex<distal.length;jointIndex++){
      assert.ok(
        distal[jointIndex].quaternion.angleTo(distalBefore[legIndex][jointIndex])<1e-12,
        gait.legs[legIndex].id+" distal joint "+jointIndex+" should stay rigid"
      );
    }
  }
});


test("projectsSurfaceContactsOntoAnArbitraryWallPlaneInsideLegReach",()=>{
  const normal=new THREE.Vector3(0,0,1);
  const planePoint=new THREE.Vector3(0,0,0);
  const root=new THREE.Vector3(0,0,2);
  const desired=new THREE.Vector3(10,4,9);
  const target=projectSurfaceFootTargetToReach(
    new THREE.Vector3(),desired,root,normal,planePoint,4,.9
  );
  assert.ok(Math.abs(target.z)<1e-10,"contact must lie on the wall plane");
  assert.ok(target.x>0&&target.x<3);
  assert.ok(target.distanceTo(root)<=3.6+1e-10);
});

test("surfaceGaitUsesAllEightAuthoredChainsAndAlternatesFourWallContacts",()=>{
  const {entity,model}=makeEightLegGroundRig();
  entity.position.z=.2;
  const gait=new SpiderSurfaceGait(entity,model,{
    iterations:10,stanceRatio:.58,cycleDistance:1.8
  });
  const distalBefore=gait.legs.map(leg=>leg.solver.chain.slice(3).map(
    bone=>bone.quaternion.clone()
  ));
  let result;
  for(let frame=0;frame<3;frame++){
    result=gait.update(.05,{
      speed:1.8,
      cycleDistance:1.8,
      normal:new THREE.Vector3(0,0,1),
      planePoint:new THREE.Vector3(0,0,0),
      forward:new THREE.Vector3(0,1,0)
    });
  }
  assert.equal(result.active,true);
  assert.equal(gait.legs.length,8);
  assert.equal(result.stepping,4);
  for(let legIndex=0;legIndex<gait.legs.length;legIndex++){
    const leg=gait.legs[legIndex];
    assert.ok(Number.isFinite(leg.result.distance));
    for(let jointIndex=0;jointIndex<2;jointIndex++){
      assert.ok(
        leg.solver.chain[jointIndex+3].quaternion.angleTo(
          distalBefore[legIndex][jointIndex]
        )<1e-12,
        leg.id+" distal joint "+jointIndex+" should remain rigid on walls"
      );
    }
  }
});

test("spiderLungeOnlyStartsForVisibleTargetsInsideItsCloseRangeAndOffCooldown",()=>{
  const ready={
    mode:"enrage",distance:6.2,targetVisible:true,cooldown:0
  };
  assert.equal(shouldStartSpiderLunge(ready),true);
  assert.equal(shouldStartSpiderLunge({...ready,targetVisible:false}),false);
  assert.equal(shouldStartSpiderLunge({...ready,cooldown:.1}),false);
  assert.equal(shouldStartSpiderLunge({...ready,distance:9}),false);
  assert.equal(shouldStartSpiderLunge({...ready,distance:2.5}),false);
  assert.equal(shouldStartSpiderLunge({...ready,mode:"roam"}),false);
});


test("surfaceAmbushDoesNotPretendToClimbWhenNoWallRouteExists",()=>{
  const entity=new THREE.Group();
  const controller=new SpiderSurfaceController({
    entity,
    getWallMeshes:()=>[],
    isBlocked:()=>false,
    groundY:.08,
    bodyRadius:1.0
  });
  assert.equal(controller.startAmbush(),false);
  assert.equal(controller.phase,"idle");
  assert.equal(controller.active,false);
});

test("surfaceAmbushSearchesFartherThanTheOldThirteenMetreLimit",()=>{
  const entity=new THREE.Group();
  entity.position.set(0,.08,0);
  const wall=new THREE.Mesh(
    new THREE.BoxGeometry(.2,4.25,12),
    new THREE.MeshBasicMaterial()
  );
  wall.position.set(19,2.125,0);
  wall.updateMatrixWorld(true);
  const controller=new SpiderSurfaceController({
    entity,
    getWallMeshes:()=>[wall],
    isBlocked:()=>false,
    groundY:.08,
    bodyRadius:1.0
  });
  const route=controller._findClimbRoute(24);
  assert.ok(route,"a wall beyond the old 13m scan should still be found");
  assert.ok(route.distance>13&&route.distance<24);
});

test("beginChaseSynchronizesFacingAfterSurfaceApproachChangesBodyYaw",()=>{
  const group=new THREE.Group();
  const visualRig={
    root:new THREE.Group(),
    setFrozen(){},
    update(){},
    distanceToHitbox(){return 0;}
  };
  const hunter=new SpiderHunter({group,visualRig});
  group.rotation.y=2.35;
  hunter.facing=-1.2;
  hunter.beginChase();
  assert.ok(Math.abs(hunter.facing-2.35)<1e-10,
    "the hunter must resume from the visible body's current yaw");
});

test("actualSurfaceControllerFindsAClimbableWallFromTheBackroomsWallMeshes",()=>{
  const entity=new THREE.Group();
  entity.position.set(0,.08,0);
  const scene=new THREE.Group();
  const wall=new THREE.Mesh(
    new THREE.BoxGeometry(12,4.25,.2),
    new THREE.MeshBasicMaterial()
  );
  wall.position.set(0,2.125,-3);
  scene.add(wall);
  scene.updateMatrixWorld(true);
  const controller=new SpiderSurfaceController({
    entity,
    getWallMeshes:()=>[wall],
    isBlocked:()=>false,
    groundY:.08,
    bodyRadius:1.0
  });
  const route=controller._findClimbRoute(13);
  assert.ok(route,"a real vertical Backrooms wall should produce a climb route");
  assert.ok(route.normal.z>.9,"the route normal should point from the wall toward the spider");
  assert.ok(route.approach.z>-2.9,"the approach point should be offset from the wall face");
  assert.ok(Math.abs(route.ceilingY-4.25)<1e-8);
});



test("surfaceFadeUsesOneElapsedIncrementPerUpdate",()=>{
  const entity=new THREE.Group();
  const controller=new SpiderSurfaceController({entity,groundY:.08});
  controller.phase="fade";
  controller.elapsed=0;
  controller.fadeDuration=1.35;
  controller.fadeStartScale=1;
  controller.update(.04,{pos:new THREE.Vector3(0,0,5)});
  assert.ok(Math.abs(entity.scale.x-(1-.04/1.35))<1e-8,
    "fade progress should advance by exactly one frame delta");
});

test("failedSurfaceTransitionReturnsTheSpiderToAnUprightGroundPose",()=>{
  const entity=new THREE.Group();
  entity.position.set(2,8,3);
  entity.rotation.set(Math.PI/2,.4,-.2);
  const controller=new SpiderSurfaceController({
    entity,groundY:.08,getPlayerPosition:()=>new THREE.Vector3(8,0,3)
  });
  controller.phase="ceiling-approach";
  controller.abortToGround();
  assert.equal(controller.phase,"idle");
  assert.ok(Math.abs(entity.position.y-.08)<1e-10);
  assert.ok(Math.abs(entity.rotation.x)<1e-10);
  assert.ok(Math.abs(entity.rotation.z)<1e-10);
  const forward=new THREE.Vector3(0,0,1).applyQuaternion(entity.quaternion);
  assert.ok(forward.x>.99,"the recovered spider should face its chase target");
});

test("surfaceWallClimbUsesTheSynchronizedTestMapPace",()=>{
  const entity=new THREE.Group();
  entity.position.set(0,.08,0);
  const controller=new SpiderSurfaceController({
    entity,
    getWallMeshes:()=>[],
    groundY:.08,
    bodyRadius:1.0
  });
  controller.phase="wall";
  controller.wallApproach.set(0,.08,0);
  controller.wallNormal.set(0,0,1);
  controller.ceilingY=4.25;
  controller.update(.1,{pos:new THREE.Vector3(0,0,5)});
  assert.ok(Math.abs(entity.position.y-.1225)<1e-8,
    "the controller should move at the shared 0.85m/s test-map crawl pace");
});

test("ordinaryGroundGaitRemainsTheOnlyProductionWallContactPath",()=>{
  const {entity,model}=makeEightLegGroundRig();
  const gait=new SpiderGroundGait(entity,model,{iterations:8});
  const result=gait.update(.05,{
    speed:3,
    forward:new THREE.Vector3(0,0,1)
  });
  assert.equal(result.active,true);
  assert.equal(gait.legs.length,8);
  assert.ok(gait.legs.every(leg=>leg.wallSupportActive===false),
    "without a nearby wall the spider should keep all feet on the floor");
});




test("wallCrawlGaitKeepsSingleFootContactsOnTheCeilingPlane",()=>{
  const {entity,model}=makeEightLegGroundRig();
  entity.position.set(0,1.58,0);
  entity.updateMatrixWorld(true);
  const gait=new SpiderWallCrawlGait(entity,model);
  let result;
  for(let frame=0;frame<6;frame++){
    result=gait.update(.05,{
      speed:SPIDER_WALL_CRAWL_TIMING.climbSpeed,
      forward:new THREE.Vector3(0,0,-1),
      normal:new THREE.Vector3(0,-1,0),
      planePoint:new THREE.Vector3(0,2,0)
    });
  }
  assert.equal(result.active,true);
  assert.equal(result.stepping,1);
  assert.equal(result.steppingLeg,"L1");
  for(const leg of gait.legs){
    assert.ok(Math.abs(leg.plant.y-2)<1e-8,leg.id+" planted foot should remain on the ceiling plane");
    assert.ok(Number.isFinite(leg.result.distance));
  }
});

test("productionWallCrawlUsesTheTestMapsSingleFrontToBackFootStepping",()=>{
  const {entity,model}=makeEightLegGroundRig();
  entity.position.set(0,0,SPIDER_WALL_CRAWL_TIMING.bodyClearance);
  entity.updateMatrixWorld(true);
  const gait=new SpiderWallCrawlGait(entity,model);
  assert.equal(gait.legs.length,8);
  assert.equal(gait.legs[0].id,"L1","the forward-most authored leg should step first");
  assert.ok(gait.legs.every(leg=>leg.solver.activeJointCount===3));

  let result;
  for(let frame=0;frame<6;frame++){
    result=gait.update(.05,{
      speed:1.45,
      forward:new THREE.Vector3(0,1,0),
      normal:new THREE.Vector3(0,0,1),
      planePoint:new THREE.Vector3(0,0,0),
    });
  }
  assert.equal(result.active,true);
  assert.equal(result.stepping,1,"only one foot should leave the wall at a time");
  assert.equal(result.steppingLeg,"L1");
  for(const leg of gait.legs){
    assert.ok(Number.isFinite(leg.result.distance),leg.id+" should have a finite IK result");
    assert.ok(Math.abs(leg.plant.z)<1e-8,leg.id+" planted contact should remain on the wall plane");
    if(leg.id!=="L1"){
      assert.ok(Math.abs(leg.target.z)<1e-8,leg.id+" planted foot should stay on the wall");
    }else{
      assert.ok(leg.target.z>0, "the moving front foot should lift away from the wall during its swing");
    }
    for(const distal of leg.solver.chain.slice(3)){
      assert.ok(
        distal.quaternion.angleTo(new THREE.Quaternion())<1e-12,
        leg.id+" distal lower-leg joints should stay rigid"
      );
    }
  }
  gait.reset();
  assert.equal(gait.initialized,false);
  assert.equal(gait.activeLegIndex,-1);
});




test("wallGaitExportsAndRestoresItsEightWorldSpaceFootContacts",()=>{
  const {entity,model}=makeEightLegGroundRig();
  entity.position.set(0,0,SPIDER_WALL_CRAWL_TIMING.bodyClearance);
  entity.updateMatrixWorld(true);
  const gait=new SpiderWallCrawlGait(entity,model);
  for(let frame=0;frame<6;frame++){
    gait.update(.05,{
      speed:SPIDER_WALL_CRAWL_TIMING.climbSpeed,
      forward:new THREE.Vector3(0,1,0),
      normal:new THREE.Vector3(0,0,1),
      planePoint:new THREE.Vector3(0,0,0)
    });
  }
  const state=gait.exportState();
  const second=new SpiderWallCrawlGait(entity,model);
  assert.equal(second.restoreState(state),true);
  assert.equal(second.activeLegIndex,gait.activeLegIndex);
  assert.equal(second.stepCursor,gait.stepCursor);
  for(let i=0;i<8;i++){
    assert.ok(second.legs[i].plant.distanceTo(gait.legs[i].plant)<1e-10);
    assert.equal(second.legs[i].stepping,gait.legs[i].stepping);
  }
  assert.equal(second.restoreState({...state,legs:state.legs.slice(1)}),false);
});

test("productionWallApproachMovesIntoTheTestMapsCloseWallContactClearance",()=>{
  const entity=new THREE.Group();
  entity.position.set(0,.08,0);
  const wall=new THREE.Mesh(
    new THREE.BoxGeometry(12,4.25,.2),
    new THREE.MeshBasicMaterial()
  );
  wall.position.set(0,2.125,-3);
  wall.updateMatrixWorld(true);
  const controller=new SpiderSurfaceController({
    entity,
    getWallMeshes:()=>[wall],
    isBlocked:()=>false,
    moveOnPlane:(dt,x,z)=>{
      entity.position.x=x;
      entity.position.z=z;
      return true;
    },
    groundY:.08,
    bodyRadius:1.0
  });
  assert.equal(controller.startAmbush(),true);
  const route=controller.route;
  assert.ok(route.wallPoint,"the route should retain the actual wall contact point");
  assert.ok(route.bodyOffset>1.4,"ground approach should respect the collision radius");
  controller.update(.05,{pos:new THREE.Vector3(0,0,5)});
  assert.equal(controller.phase,"wall-contact");
  const approachDistance=entity.position.distanceTo(controller.wallApproach);
  assert.ok(approachDistance>.05,"wall contact should be approached over time, not snapped instantly");
  for(let frame=0;frame<8;frame++)controller.update(.05,{pos:new THREE.Vector3(0,0,5)});
  assert.equal(controller.phase,"wall");
  const bodyToWall=entity.position.clone().sub(controller.wallSurfacePoint);
  const normalDistance=bodyToWall.dot(controller.wallNormal);
  assert.ok(Math.abs(normalDistance-.42)<.015,
    "the body should close smoothly to the same 0.42m clearance used by the test map");
});


test("surfaceWallClimbKeepsAdvancingOverMultipleFrames",()=>{
  const entity=new THREE.Group();
  entity.position.set(0,.08,0);
  const controller=new SpiderSurfaceController({
    entity,
    getWallMeshes:()=>[],
    groundY:.08,
    bodyRadius:1.0
  });
  controller.phase="wall";
  controller.wallApproach.set(0,.08,0);
  controller.wallNormal.set(0,0,1);
  controller.ceilingY=9;
  for(let frame=0;frame<50;frame++){
    controller.update(.05,{pos:new THREE.Vector3(0,0,5)});
  }
  assert.ok(entity.position.y>2.1,
    "the body should visibly crawl upward rather than remain at the wall base");
  assert.equal(controller.phase,"wall");
});

test("groundGaitCanResetItsLegStateWithoutSnappingAClimbingBodyToTheFloor",()=>{
  const {entity,model}=makeEightLegGroundRig();
  const gait=new SpiderGroundGait(entity,model,{groundY:.02,bodyDrop:.16});
  entity.position.y=.08;
  gait.reset({preserveEntityPosition:true});
  assert.ok(Math.abs(entity.position.y-.08)<1e-10,
    "surface transitions must keep their controller-owned body height");
  gait.reset();
  assert.ok(Math.abs(entity.position.y-.02)<1e-10,
    "ordinary ground gait reset should still restore its normal resting height");
});

test("groundGaitUsesNearbyWallsForNaturalSideFootBracing",()=>{
  const {entity,model}=makeEightLegGroundRig();
  const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const leftWall=new THREE.Mesh(new THREE.BoxGeometry(.12,4,6),material);
  const rightWall=new THREE.Mesh(new THREE.BoxGeometry(.12,4,6),material);
  leftWall.position.set(-1.95,1,0);
  rightWall.position.set(1.95,1,0);
  leftWall.updateMatrixWorld(true);
  rightWall.updateMatrixWorld(true);
  const gait=new SpiderGroundGait(entity,model,{
    iterations:10,
    walkStride:1.5,
    getWallMeshes:()=>[leftWall,rightWall]
  });
  for(let frame=0;frame<8;frame++){
    gait.update(.05,{speed:3,forward:new THREE.Vector3(0,0,1)});
  }
  const left=gait.legs.find(leg=>leg.id==="L1");
  const right=gait.legs.find(leg=>leg.id==="R1");
  const debugRoot=left.solver.root.getWorldPosition(new THREE.Vector3());
  const debugRay=new THREE.Raycaster();
  debugRay.far=3.25;
  const debugHits=[];
  for(const [name,dir] of [["left",new THREE.Vector3(-1,0,0)],["right",new THREE.Vector3(1,0,0)]]){
    debugRay.set(debugRoot.clone().addScaledVector(dir,.04),dir);
    debugHits.push({name,hits:debugRay.intersectObjects([leftWall,rightWall],false).map(hit=>{
      const normal=hit.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld));
      return {distance:hit.distance,point:hit.point.toArray(),normal:normal.toArray(),dot:normal.dot(dir)};
    })});
  }
  console.log("[SpiderGroundGait wall debug]",{root:debugRoot.toArray(),support:gait._findWallSupport(left,debugRoot,new THREE.Vector3(0,0,1)),debugHits});
  assert.equal(left.wallSupportActive,true,"left legs should find the nearby left wall");
  assert.equal(right.wallSupportActive,true,"right legs should find the nearby right wall");
  assert.ok(left.to.x<-1.7&&left.to.x>-1.95,"the left foot should plant on the inside face");
  assert.ok(right.to.x>1.7&&right.to.x<1.95,"the right foot should plant on the inside face");
  assert.ok(Number.isFinite(left.result.distance));
  assert.ok(Number.isFinite(right.result.distance));
  leftWall.geometry.dispose();
  rightWall.geometry.dispose();
  material.dispose();
});

test("groundGaitDoesNotBraceAgainstASingleWallInAnOpenRoom",()=>{
  const {entity,model}=makeEightLegGroundRig();
  const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const leftWall=new THREE.Mesh(new THREE.BoxGeometry(.12,4,6),material);
  leftWall.position.set(-1.95,1,0);
  leftWall.updateMatrixWorld(true);
  const gait=new SpiderGroundGait(entity,model,{
    iterations:8,
    walkStride:1.5,
    getWallMeshes:()=>[leftWall]
  });
  for(let frame=0;frame<10;frame++){
    gait.update(.05,{speed:3,forward:new THREE.Vector3(0,0,1)});
  }
  assert.ok(
    gait.legs.every(leg=>!leg.wallSupportActive),
    "one wall beside the spider must not pull feet off the floor"
  );
  leftWall.geometry.dispose();
  material.dispose();
});

test("groundGaitRejectsWallContactsWhenALegRootIsInsideTheWall",()=>{
  const {entity,model}=makeEightLegGroundRig();
  const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const gait=new SpiderGroundGait(entity,model,{
    iterations:8,
    getWallMeshes:()=>[]
  });
  const leg=gait.legs.find(item=>item.id==="L1");
  const root=leg.solver.root.getWorldPosition(new THREE.Vector3());
  const embeddedWall=new THREE.Mesh(new THREE.BoxGeometry(.12,4,6),material);
  embeddedWall.position.set(root.x,1,root.z);
  embeddedWall.updateMatrixWorld(true);
  gait.getWallMeshes=()=>[embeddedWall];
  const support=gait._findWallSupport(
    leg,root,new THREE.Vector3(0,0,1)
  );
  assert.equal(support,null,"a ray exiting a wall must not be flipped into a valid foot contact");
  embeddedWall.geometry.dispose();
  material.dispose();
});
