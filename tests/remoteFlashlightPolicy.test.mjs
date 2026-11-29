import test from "node:test";
import assert from "node:assert/strict";

const remoteFlashlight=await import("../remoteFlashlight.js");

function requirePlan(){
  assert.equal(typeof remoteFlashlight.getRemoteFlashlightUpdatePlan,"function");
  return remoteFlashlight.getRemoteFlashlightUpdatePlan;
}

test("disablesSceneLightWhenLowEndDistanceCullSkipsPoseRefresh",()=>{
  const plan=requirePlan()({stateRenderable:false,flashlightOn:true,nearby:false,lowEnd:true});
  assert.deepEqual(plan,{refreshPosition:false,enabled:false});
});

test("requiresRenderableSameLevelNearbyPlayerAndEnabledTorch",()=>{
  const getPlan=requirePlan();
  assert.deepEqual(getPlan({stateRenderable:true,flashlightOn:true,nearby:true,lowEnd:true}),{
    refreshPosition:true,enabled:true,
  });
  assert.equal(getPlan({stateRenderable:false,flashlightOn:true,nearby:true,lowEnd:false}).enabled,false);
  assert.equal(getPlan({stateRenderable:true,flashlightOn:false,nearby:true,lowEnd:false}).enabled,false);
  assert.equal(getPlan({stateRenderable:true,flashlightOn:true,nearby:false,lowEnd:false}).enabled,false);
});

test("refreshesPositionBeforeReenablingAfterReentry",()=>{
  const getPlan=requirePlan();
  const culled=getPlan({stateRenderable:false,flashlightOn:true,nearby:false,lowEnd:true});
  const reentered=getPlan({stateRenderable:true,flashlightOn:true,nearby:true,lowEnd:true});
  assert.equal(culled.enabled,false);
  assert.equal(reentered.refreshPosition,true);
  assert.equal(reentered.enabled,true);
});

test("disposesRemoteSceneLightExactlyOnceWhenPlayerLeaves",()=>{
  const dispose=remoteFlashlight.disposeRemoteFlashlightObjects;
  assert.equal(typeof dispose,"function");
  const removed=[];
  const scene={remove(object){removed.push(object);}};
  const light={visible:true,intensity:35};
  const target={};
  const state={light,target,disposed:false};
  assert.equal(dispose(scene,state),true);
  assert.equal(dispose(scene,state),false);
  assert.deepEqual(removed,[light,target]);
  assert.equal(light.visible,false);
  assert.equal(light.intensity,0);
});
