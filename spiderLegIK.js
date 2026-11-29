import * as THREE from "three";
import { smooth as referenceFootfallSmooth } from "./threejs-procedural-spider-main/src/core/dynamics.js";

export const SPIDER_WALL_REACH_LEG_LAYOUT=Object.freeze([
  Object.freeze({id:"L1",side:"left",chain:["L_Leg1","L_Leg11","L_Leg12","L_Leg13","L_Leg14"],wallHeight:7.3}),
  Object.freeze({id:"R2",side:"right",chain:["R_Leg2","R_Leg21","R_Leg22","R_Leg23","R_Leg24"],wallHeight:5.5}),
  Object.freeze({id:"L3",side:"left",chain:["L_Leg3","L_Leg31","L_Leg32","L_Leg33","L_Leg34"],wallHeight:5.7}),
  Object.freeze({id:"R4",side:"right",chain:["R_Leg4","R_Leg41","R_Leg42","R_Leg43","R_Leg44"],wallHeight:4.8}),
  Object.freeze({id:"R1",side:"right",chain:["R_Leg1","R_Leg11","R_Leg12","R_Leg13","R_Leg14"],wallHeight:6.3}),
  Object.freeze({id:"L2",side:"left",chain:["L_Leg2","L_Leg21","L_Leg22","L_Leg23","L_Leg24"],wallHeight:6.6}),
  Object.freeze({id:"R3",side:"right",chain:["R_Leg3","R_Leg31","R_Leg32","R_Leg33","R_Leg34"],wallHeight:4.7}),
  Object.freeze({id:"L4",side:"left",chain:["L_Leg4","L_Leg41","L_Leg42","L_Leg43","L_Leg44"],wallHeight:6.4})
]);

export const SPIDER_WALL_REACH_TIMING=Object.freeze({
  stepInterval:1.25,
  moveDuration:.95,
  pauseDuration:1.8,
  groupTransitionDuration:1.6
});

function getWallReachSchedule(legCount){
  const count=Math.floor(Number(legCount));
  if(!Number.isInteger(count)||count<1)return null;
  const frontCount=Math.ceil(count/2);
  const backCount=count-frontCount;
  const {stepInterval,moveDuration,pauseDuration,groupTransitionDuration}=SPIDER_WALL_REACH_TIMING;
  const frontSequenceDuration=(frontCount-1)*stepInterval+moveDuration;
  const backSequenceDuration=backCount>0
    ? (backCount-1)*stepInterval+moveDuration
    : 0;
  const transitionDuration=backCount>0 ? groupTransitionDuration : 0;
  const sequenceDuration=frontSequenceDuration+transitionDuration+backSequenceDuration;
  const releaseStart=sequenceDuration+pauseDuration;
  const releaseBackEnd=releaseStart+backSequenceDuration;
  const releaseFrontStart=releaseBackEnd+transitionDuration;
  const releaseEnd=releaseFrontStart+frontSequenceDuration;
  const cycleDuration=releaseEnd+pauseDuration;
  return {
    count,frontCount,backCount,stepInterval,moveDuration,pauseDuration,
    frontSequenceDuration,backSequenceDuration,transitionDuration,
    sequenceDuration,releaseStart,releaseBackEnd,releaseFrontStart,
    releaseEnd,cycleDuration
  };
}

export function sortWallReachLegsFrontToBack(legs){
  if(!Array.isArray(legs))return [];
  if(legs.some(leg=>!Number.isFinite(Number(leg?.frontness)))){
    throw new TypeError("Each wall-reach leg needs a finite frontness value");
  }
  return legs.slice().sort((a,b)=>Number(b.frontness)-Number(a.frontness));
}

export function getWallReachBodyProgress(elapsed,legCount=SPIDER_WALL_REACH_LEG_LAYOUT.length){
  const time=Number(elapsed),schedule=getWallReachSchedule(legCount);
  if(!Number.isFinite(time)||time<0||!schedule)return 0;
  const phase=((time%schedule.cycleDuration)+schedule.cycleDuration)%schedule.cycleDuration;
  if(schedule.transitionDuration<=0)return 0;
  if(phase<schedule.frontSequenceDuration)return 0;
  if(phase<schedule.frontSequenceDuration+schedule.transitionDuration){
    const progress=(phase-schedule.frontSequenceDuration)/schedule.transitionDuration;
    return referenceFootfallSmooth(THREE.MathUtils.clamp(progress,0,1));
  }
  if(phase<schedule.releaseBackEnd)return 1;
  if(phase<schedule.releaseFrontStart){
    const progress=(phase-schedule.releaseBackEnd)/schedule.transitionDuration;
    return 1-referenceFootfallSmooth(THREE.MathUtils.clamp(progress,0,1));
  }
  return 0;
}

export function getSequentialWallReachState(
  elapsed,
  legIndex,
  legCount=SPIDER_WALL_REACH_LEG_LAYOUT.length
){
  const time=Number(elapsed),index=Math.floor(Number(legIndex));
  const schedule=getWallReachSchedule(legCount);
  if(!Number.isFinite(time)||time<0||!schedule||!Number.isInteger(index)||index<0||index>=schedule.count){
    return {phase:"floor",progress:0};
  }
  const {
    frontCount,stepInterval,moveDuration,sequenceDuration,releaseStart,
    backSequenceDuration,releaseFrontStart,releaseEnd,cycleDuration
  }=schedule;
  const phase=((time%cycleDuration)+cycleDuration)%cycleDuration;
  const climbStart=index<frontCount
    ? index*stepInterval
    : schedule.frontSequenceDuration+schedule.transitionDuration+(index-frontCount)*stepInterval;

  if(phase<sequenceDuration){
    if(phase<climbStart)return {phase:"floor",progress:0};
    if(phase<climbStart+moveDuration){
      return {phase:"climbing",progress:THREE.MathUtils.clamp((phase-climbStart)/moveDuration,0,1)};
    }
    return {phase:"wall",progress:1};
  }
  if(phase<releaseStart)return {phase:"wall",progress:1};

  const lowerStart=index>=frontCount
    ? releaseStart+(schedule.backCount-1-(index-frontCount))*stepInterval
    : releaseFrontStart+(frontCount-1-index)*stepInterval;
  if(phase<lowerStart)return {phase:"wall",progress:1};
  if(phase<lowerStart+moveDuration){
    return {phase:"releasing",progress:THREE.MathUtils.clamp((phase-lowerStart)/moveDuration,0,1)};
  }
  if(phase<releaseEnd)return {phase:"floor",progress:0};
  return {phase:"floor",progress:0};
}

export function applyProceduralFootSwingTarget(
  out,
  from,
  to,
  progress,
  {liftY=0,liftZ=0}={}
){
  const t=THREE.MathUtils.clamp(Number(progress)||0,0,1);
  out.lerpVectors(from,to,referenceFootfallSmooth(t));
  const lift=Math.sin(Math.PI*Math.pow(t,.82));
  out.y+=lift*liftY;
  out.z+=lift*liftZ;
  return out;
}

function finiteVector3(value){
  return value&&Number.isFinite(value.x)&&Number.isFinite(value.y)&&Number.isFinite(value.z);
}

/**
 * CCD for a connected Object3D/Bone chain with an arbitrary world-space target.
 * The local-space rotation step follows Three.js's SkinnedMesh CCDIKSolver,
 * but accepts an existing FBX locator without adding a synthetic target bone.
 */
export class SpiderLegIK{
  constructor(chain,{
    iterations=5,
    maxStepAngle=.24,
    tolerance=.025,
    maxReachRatio=.985,
  }={}){
    if(!Array.isArray(chain)||chain.length<3)throw new TypeError("SpiderLegIK requires at least three connected bones");
    if(new Set(chain).size!==chain.length)throw new TypeError("SpiderLegIK chain cannot contain duplicate bones");
    for(let index=1;index<chain.length;index++){
      if(chain[index].parent!==chain[index-1])throw new TypeError("SpiderLegIK bones must be supplied in parent-to-child order");
    }
    this.chain=chain.slice();
    this.root=this.chain[0];
    this.effector=this.chain.at(-1);
    this.links=this.chain.slice(0,-1).reverse();
    this.iterations=THREE.MathUtils.clamp(Math.floor(iterations)||5,1,24);
    this.maxStepAngle=THREE.MathUtils.clamp(Number(maxStepAngle)||.24,.01,Math.PI);
    this.tolerance=THREE.MathUtils.clamp(Number(tolerance)||.025,.0001,1);
    this.maxReachRatio=THREE.MathUtils.clamp(Number(maxReachRatio)||.985,.5,1);

    this._rootPosition=new THREE.Vector3();
    this._linkPosition=new THREE.Vector3();
    this._effectorPosition=new THREE.Vector3();
    this._worldQuaternion=new THREE.Quaternion();
    this._inverseWorldQuaternion=new THREE.Quaternion();
    this._worldScale=new THREE.Vector3();
    this._effectorDirection=new THREE.Vector3();
    this._targetDirection=new THREE.Vector3();
    this._axis=new THREE.Vector3();
    this._fallbackAxis=new THREE.Vector3();
    this._deltaQuaternion=new THREE.Quaternion();
    this._target=new THREE.Vector3();

    this.root.updateWorldMatrix(true,true);
    this.maxReach=0;
    for(let index=0;index<this.chain.length-1;index++){
      this.chain[index].getWorldPosition(this._linkPosition);
      this.chain[index+1].getWorldPosition(this._effectorPosition);
      this.maxReach+=this._linkPosition.distanceTo(this._effectorPosition);
    }
    if(!Number.isFinite(this.maxReach)||this.maxReach<=1e-5){
      throw new TypeError("SpiderLegIK chain has no measurable segment length");
    }
  }

  solve(targetWorld,{
    iterations=this.iterations,
    maxStepAngle=this.maxStepAngle,
    tolerance=this.tolerance,
    blendFactor=1,
  }={}){
    if(!finiteVector3(targetWorld)){
      return {solved:false,clamped:false,distance:Infinity,reason:"invalid-target"};
    }
    this._target.set(targetWorld.x,targetWorld.y,targetWorld.z);
    this.root.updateWorldMatrix(true,true);
    this.root.getWorldPosition(this._rootPosition);
    const rootToTarget=this._target.clone().sub(this._rootPosition);
    const requestedDistance=rootToTarget.length();
    if(!Number.isFinite(requestedDistance)||requestedDistance<1e-7){
      return {solved:false,clamped:false,distance:requestedDistance,reason:"degenerate-target"};
    }

    let clamped=false;
    const allowedReach=this.maxReach*this.maxReachRatio;
    if(requestedDistance>allowedReach){
      this._target.copy(this._rootPosition).addScaledVector(
        rootToTarget.normalize(),allowedReach
      );
      clamped=true;
    }

    const passCount=THREE.MathUtils.clamp(Math.floor(iterations)||this.iterations,1,24);
    const angleLimit=THREE.MathUtils.clamp(Number(maxStepAngle)||this.maxStepAngle,.01,Math.PI);
    const blend=THREE.MathUtils.clamp(Number(blendFactor)||0,0,1);
    const stopDistance=THREE.MathUtils.clamp(Number(tolerance)||this.tolerance,.0001,1);
    let distance=Infinity;

    for(let pass=0;pass<passCount;pass++){
      let rotated=false;
      for(const link of this.links){
        this.root.updateWorldMatrix(true,true);
        link.matrixWorld.decompose(
          this._linkPosition,
          this._worldQuaternion,
          this._worldScale,
        );
        this._inverseWorldQuaternion.copy(this._worldQuaternion).invert();
        this.effector.getWorldPosition(this._effectorPosition);
        this._effectorDirection.copy(this._effectorPosition)
          .sub(this._linkPosition)
          .applyQuaternion(this._inverseWorldQuaternion);
        this._targetDirection.copy(this._target)
          .sub(this._linkPosition)
          .applyQuaternion(this._inverseWorldQuaternion);
        if(this._effectorDirection.lengthSq()<1e-10||this._targetDirection.lengthSq()<1e-10)continue;
        this._effectorDirection.normalize();
        this._targetDirection.normalize();

        const cosine=THREE.MathUtils.clamp(
          this._effectorDirection.dot(this._targetDirection),-1,1
        );
        let angle=Math.acos(cosine);
        if(!Number.isFinite(angle)||angle<1e-5)continue;
        angle=Math.min(angle,angleLimit)*blend;
        if(angle<1e-5)continue;

        this._axis.crossVectors(this._effectorDirection,this._targetDirection);
        if(this._axis.lengthSq()<1e-10){
          this._fallbackAxis.set(
            Math.abs(this._effectorDirection.x)<.8?1:0,
            Math.abs(this._effectorDirection.x)<.8?0:1,
            0
          );
          this._axis.crossVectors(this._effectorDirection,this._fallbackAxis);
        }
        if(this._axis.lengthSq()<1e-10)continue;
        this._axis.normalize();
        this._deltaQuaternion.setFromAxisAngle(this._axis,angle);
        link.quaternion.multiply(this._deltaQuaternion).normalize();
        link.updateWorldMatrix(true,true);
        rotated=true;
      }

      this.root.updateWorldMatrix(true,true);
      this.effector.getWorldPosition(this._effectorPosition);
      distance=this._effectorPosition.distanceTo(this._target);
      if(!rotated||distance<=stopDistance)break;
    }

    return {
      solved:distance<=stopDistance,
      clamped,
      distance,
      maxReach:this.maxReach,
      target:{x:this._target.x,y:this._target.y,z:this._target.z},
    };
  }
}
