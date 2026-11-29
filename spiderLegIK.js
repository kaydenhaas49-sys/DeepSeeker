import * as THREE from "three";

export const SPIDER_IK_TEST_FLOOR_NORMAL_Y=.985;

export function isSpiderLegIKTestSurface(testMapActive,normalY){
  return testMapActive===true&&
    Number.isFinite(normalY)&&
    normalY>=SPIDER_IK_TEST_FLOOR_NORMAL_Y;
}

export function getSpiderLegIKStrideLength(speed,stance,cycleRate){
  const velocity=Number(speed);
  const duty=Number(stance);
  const rate=Number(cycleRate);
  if(
    !Number.isFinite(velocity)||velocity<=0||
    !Number.isFinite(duty)||duty<=0||duty>=1||
    !Number.isFinite(rate)||rate<=0
  )return 0;
  const expectedStanceTravel=velocity*((Math.PI*2)/rate)*duty;
  return THREE.MathUtils.clamp(expectedStanceTravel,.32,.72);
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
