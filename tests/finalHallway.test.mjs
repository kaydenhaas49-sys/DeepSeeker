import test from "node:test";
import assert from "node:assert/strict";
import {
  FINAL_HALLWAY_LAYOUT,isInsideFinalHallway,
  canReleaseFinalHallway,hasCrossedFinalHallwayExit
} from "../finalHallway.js";

test("corridor dimensions and repeated service details are valid",()=>{
  assert.ok(FINAL_HALLWAY_LAYOUT.corridorWidth>=8);
  assert.ok(FINAL_HALLWAY_LAYOUT.corridorWidth<=12);
  assert.equal(FINAL_HALLWAY_LAYOUT.sideDoorCount,4);
  assert.equal(FINAL_HALLWAY_LAYOUT.lightCount,4);
  assert.ok(FINAL_HALLWAY_LAYOUT.roomHeight>3);
});

test("player entry is detected against corridor bounds",()=>{
  const bounds={minX:-5,maxX:5,minZ:-40,maxZ:-5};
  assert.equal(isInsideFinalHallway(0,-20,bounds),true);
  assert.equal(isInsideFinalHallway(6,-20,bounds),false);
  assert.equal(isInsideFinalHallway(0,-4,bounds),false);
  assert.equal(isInsideFinalHallway(NaN,-20,bounds),false);
});

test("emergency release requires hallway entry and is one-shot",()=>{
  assert.equal(canReleaseFinalHallway({entered:false,released:false}),false);
  assert.equal(canReleaseFinalHallway({entered:true,released:false}),true);
  assert.equal(canReleaseFinalHallway({entered:true,released:true}),false);
});

test("exit crossing requires the release and open far door",()=>{
  assert.equal(hasCrossedFinalHallwayExit({released:false,doorOpen:true,playerZ:-20,backZ:-21}),false);
  assert.equal(hasCrossedFinalHallwayExit({released:true,doorOpen:false,playerZ:-20,backZ:-21}),false);
  assert.equal(hasCrossedFinalHallwayExit({released:true,doorOpen:true,playerZ:-21.2,backZ:-21}),true);
  assert.equal(hasCrossedFinalHallwayExit({released:true,doorOpen:true,playerZ:-19,backZ:-21}),false);
});
