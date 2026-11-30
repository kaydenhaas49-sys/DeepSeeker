import test from "node:test";
import assert from "node:assert/strict";
import {
  FINAL_HALLWAY_LAYOUT,isInsideFinalHallway,
  canReleaseFinalHallway,hasCrossedFinalHallwayExit
} from "../finalHallway.js";

test("ruined bridge layout keeps a broad deck and rigid support frame",()=>{
  assert.ok(FINAL_HALLWAY_LAYOUT.bridgeWidth>=8);
  assert.ok(FINAL_HALLWAY_LAYOUT.bridgeWidth<=12);
  assert.ok(FINAL_HALLWAY_LAYOUT.trussHeight>=4);
  assert.ok(FINAL_HALLWAY_LAYOUT.supportFrames>=5);
  assert.ok(FINAL_HALLWAY_LAYOUT.deckPanelLength>=3);
  assert.equal(FINAL_HALLWAY_LAYOUT.lightCount,4);
});

test("bridge entry is detected against the span bounds",()=>{
  const bounds={minX:-5,maxX:5,minZ:-40,maxZ:-5};
  assert.equal(isInsideFinalHallway(0,-20,bounds),true);
  assert.equal(isInsideFinalHallway(6,-20,bounds),false);
  assert.equal(isInsideFinalHallway(0,-4,bounds),false);
  assert.equal(isInsideFinalHallway(NaN,-20,bounds),false);
});

test("bridge release requires entry and is one-shot",()=>{
  assert.equal(canReleaseFinalHallway({entered:false,released:false}),false);
  assert.equal(canReleaseFinalHallway({entered:true,released:false}),true);
  assert.equal(canReleaseFinalHallway({entered:true,released:true}),false);
});

test("far gate crossing requires release and an open gate",()=>{
  assert.equal(hasCrossedFinalHallwayExit({released:false,doorOpen:true,playerZ:-20,backZ:-21}),false);
  assert.equal(hasCrossedFinalHallwayExit({released:true,doorOpen:false,playerZ:-20,backZ:-21}),false);
  assert.equal(hasCrossedFinalHallwayExit({released:true,doorOpen:true,playerZ:-21.2,backZ:-21}),true);
  assert.equal(hasCrossedFinalHallwayExit({released:true,doorOpen:true,playerZ:-19,backZ:-21}),false);
});
