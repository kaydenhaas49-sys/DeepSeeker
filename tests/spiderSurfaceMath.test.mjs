import test from "node:test";
import assert from "node:assert/strict";
import { buildSurfaceFrame, transportSurfaceForward } from "../spiderSurfaceMath.js";
function dot(a,b){return a.x*b.x+a.y*b.y+a.z*b.z;}
function length(v){return Math.hypot(v.x,v.y,v.z);}
test("buildsAnOrthonormalSurfaceFrame",()=>{
 const frame=buildSurfaceFrame({x:0,y:1,z:0},{x:.3,y:.1,z:-1});
 assert.ok(frame);
 for(const axis of [frame.right,frame.up,frame.forward])assert.ok(Math.abs(length(axis)-1)<1e-9);
 assert.ok(Math.abs(dot(frame.right,frame.up))<1e-9);
 assert.ok(Math.abs(dot(frame.right,frame.forward))<1e-9);
 assert.ok(Math.abs(dot(frame.up,frame.forward))<1e-9);
});
test("transportsHeadingFromFloorToWallAndCeiling",()=>{
 const floorForward={x:0,y:0,z:-1},floorNormal={x:0,y:1,z:0};
 const wallNormal={x:1,y:0,z:0},ceilingNormal={x:0,y:-1,z:0};
 const onWall=transportSurfaceForward(floorForward,floorNormal,wallNormal);
 const onCeiling=transportSurfaceForward(onWall,wallNormal,ceilingNormal);
 assert.ok(onWall&&onCeiling);
 assert.ok(Math.abs(dot(onWall,wallNormal))<1e-9);
 assert.ok(Math.abs(dot(onCeiling,ceilingNormal))<1e-9);
 assert.ok(dot(onWall,floorForward)>.99);
 assert.ok(dot(onCeiling,onWall)>.99);
});
test("usesTransportedHeadingWhenRequestedForwardIsNormalAligned",()=>{
 const frame=buildSurfaceFrame({x:0,y:-1,z:0},{x:0,y:-1,z:0},{x:0,y:0,z:-1},{x:1,y:0,z:0});
 assert.ok(frame);
 assert.ok(Math.abs(dot(frame.forward,frame.up))<1e-9);
 assert.ok(frame.forward.z<-.99);
});
test("handlesAntiparallelNormalsWithoutLosingTheTangent",()=>{
 const transported=transportSurfaceForward({x:0,y:0,z:-1},{x:0,y:1,z:0},{x:0,y:-1,z:0});
 assert.deepEqual(transported,{x:0,y:0,z:-1});
});
test("rejectsInvalidNormalsAndFallsBackFromDegenerateHeading",()=>{
 assert.equal(buildSurfaceFrame({x:NaN,y:0,z:0},{x:0,y:0,z:1}),null);
 const frame=buildSurfaceFrame({x:0,y:1,z:0},{x:0,y:0,z:0});
 assert.ok(frame);
 assert.ok(Math.abs(dot(frame.forward,frame.up))<1e-9);
});
