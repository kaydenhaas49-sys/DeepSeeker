import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { SpiderHunter } from "../spiderHunter.js";

function makeHunter(isBlocked){
  const group=new THREE.Group();
  const visualRig={
    root:new THREE.Group(),
    setFrozen(){},
    update(){},
    distanceToHitbox(){return 0;}
  };
  return new SpiderHunter({group,visualRig,isBlocked});
}

test("blockedDirectSteeringKeepsProgressButRequestsPathfinding",()=>{
  const hunter=makeHunter((x,z)=>x>.15&&z>.15);
  hunter.position.set(0,0,0);
  const movedDirectly=hunter.tryDirectSteering(.4,1,1,1);
  assert.equal(movedDirectly,false,
    "a partial axis slide must not be reported as a clear direct route");
  assert.ok(hunter.position.x>0,
    "useful collision sliding should be preserved while the pathfinder takes over");
  assert.ok(Math.abs(hunter.position.z)<1e-8);
});

test("clearDirectSteeringStillUsesTheFastPath",()=>{
  const hunter=makeHunter(()=>false);
  hunter.position.set(0,0,0);
  assert.equal(hunter.tryDirectSteering(.2,1,0,1),true);
  assert.ok(hunter.position.x>0);
  assert.ok(Math.abs(hunter.position.z)<1e-8);
});
