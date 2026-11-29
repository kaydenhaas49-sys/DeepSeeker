import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { SpiderLegIK, isSpiderLegIKTestSurface, getSpiderLegIKStrideLength } from "../spiderLegIK.js";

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

test("keepsTheIKTestMapSolverOnTheFlatFloorOnly",()=>{
  assert.equal(isSpiderLegIKTestSurface(false,1),false);
  assert.equal(isSpiderLegIKTestSurface(true,0),false);
  assert.equal(isSpiderLegIKTestSurface(true,.92),false);
  assert.equal(isSpiderLegIKTestSurface(true,.984),false);
  assert.equal(isSpiderLegIKTestSurface(true,.985),true);
  assert.equal(isSpiderLegIKTestSurface(true,NaN),false);
});

test("matchesTheTestMapStepLengthToItsFlatGroundTravelSpeed",()=>{
  const stride=getSpiderLegIKStrideLength(.87,.62,4.5+.87*.72);
  assert.ok(stride>.60&&stride<.72, `stride ${stride}`);
  assert.equal(getSpiderLegIKStrideLength(NaN,.62,5),0);
  assert.equal(getSpiderLegIKStrideLength(.87,1,5),0);
});
