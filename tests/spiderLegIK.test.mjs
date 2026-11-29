import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { SpiderLegIK, SPIDER_WALL_REACH_LEG_LAYOUT, SPIDER_WALL_REACH_TIMING, getSequentialWallReachState, getWallReachBodyProgress, sortWallReachLegsFrontToBack, applyProceduralFootSwingTarget } from "../spiderLegIK.js";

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

test("wallReachMovesFrontLegsThenRearLegsAndReleasesInReverseGroups",()=>{
  const count=SPIDER_WALL_REACH_LEG_LAYOUT.length;
  const frontCount=Math.ceil(count/2);
  const {
    stepInterval,moveDuration,pauseDuration,groupTransitionDuration
  }=SPIDER_WALL_REACH_TIMING;
  const frontSequenceDuration=(frontCount-1)*stepInterval+moveDuration;
  const backSequenceDuration=(count-frontCount-1)*stepInterval+moveDuration;
  const sequenceDuration=frontSequenceDuration+groupTransitionDuration+backSequenceDuration;

  assert.equal(getSequentialWallReachState(.2,0,count).phase,"climbing");
  assert.equal(getSequentialWallReachState(.2,1,count).phase,"floor");
  assert.equal(getSequentialWallReachState(stepInterval+.2,1,count).phase,"climbing");
  assert.equal(getSequentialWallReachState(frontSequenceDuration+.1,frontCount-1,count).phase,"wall");
  assert.equal(getSequentialWallReachState(frontSequenceDuration+.1,frontCount,count).phase,"floor");
  assert.equal(getSequentialWallReachState(frontSequenceDuration+groupTransitionDuration+.1,frontCount,count).phase,"climbing");

  const releaseBase=sequenceDuration+pauseDuration;
  assert.equal(getSequentialWallReachState(releaseBase+.1,count-1,count).phase,"releasing");
  assert.equal(getSequentialWallReachState(releaseBase+.1,0,count).phase,"wall");
  assert.equal(getSequentialWallReachState(releaseBase+backSequenceDuration+groupTransitionDuration+.1,frontCount-1,count).phase,"releasing");
  assert.equal(getSequentialWallReachState(releaseBase+backSequenceDuration+groupTransitionDuration+.1,frontCount,count).phase,"floor");
});

test("bodyMovesBetweenTheFrontAndRearLegGroupsAndReturnsBeforeFrontRelease",()=>{
  const count=SPIDER_WALL_REACH_LEG_LAYOUT.length;
  const frontCount=Math.ceil(count/2);
  const {stepInterval,moveDuration,pauseDuration,groupTransitionDuration}=SPIDER_WALL_REACH_TIMING;
  const frontSequenceDuration=(frontCount-1)*stepInterval+moveDuration;
  const backSequenceDuration=(count-frontCount-1)*stepInterval+moveDuration;
  const sequenceDuration=frontSequenceDuration+groupTransitionDuration+backSequenceDuration;
  const releaseBase=sequenceDuration+pauseDuration;

  assert.equal(getWallReachBodyProgress(0,count),0);
  assert.equal(getWallReachBodyProgress(frontSequenceDuration-.01,count),0);
  assert.ok(getWallReachBodyProgress(frontSequenceDuration+groupTransitionDuration*.5,count)>.45);
  assert.equal(getWallReachBodyProgress(frontSequenceDuration+groupTransitionDuration+.01,count),1);
  assert.equal(getWallReachBodyProgress(releaseBase+backSequenceDuration+.01,count),1);
  assert.ok(getWallReachBodyProgress(releaseBase+backSequenceDuration+groupTransitionDuration*.5,count)<.55);
  assert.equal(getWallReachBodyProgress(releaseBase+backSequenceDuration+groupTransitionDuration+.01,count),0);
});

test("wallReachExposesRawStepProgressForTheReferenceFootfallCurve",()=>{
  const {moveDuration}=SPIDER_WALL_REACH_TIMING;
  const state=getSequentialWallReachState(moveDuration*.25,0,8);
  assert.equal(state.phase,"climbing");
  assert.ok(Math.abs(state.progress-.25)<1e-10);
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

test("wallReachExposesRawStepProgressForTheReferenceFootfallCurve",()=>{
  const {moveDuration}=SPIDER_WALL_REACH_TIMING;
  const state=getSequentialWallReachState(moveDuration*.25,0,8);
  assert.equal(state.phase,"climbing");
  assert.ok(Math.abs(state.progress-.25)<1e-10);
});
