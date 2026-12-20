import * as THREE from "three";
import { smooth as referenceFootfallSmooth } from "./threejs-procedural-spider-main/src/core/dynamics.js";
import { normalizeSpiderWallGaitState } from "./spiderSnapshot.js";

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

export const SPIDER_WALL_CRAWL_TIMING=Object.freeze({
  angularSpeed:.30,
  climbSpeed:.85,
  radiusX:3.2,
  radiusY:2.2,
  bodyCenterHeight:5.45,
  // Keep the normalized lower body close to the wall instead of hovering away from it.
  bodyClearance:.42,
  legSpreadX:1.22,
  legSpreadZ:1.18,
  stride:1.35,
  stepDuration:.28,
  stepCooldown:.025,
  plantThreshold:.68,
  reachThreshold:.78,
  reachRatio:.9,
  swingLift:.46,
  activeJointCount:3
});

export function sortWallReachLegsFrontToBack(legs){
  if(!Array.isArray(legs))return [];
  if(legs.some(leg=>!Number.isFinite(Number(leg?.frontness)))){
    throw new TypeError("Each wall-reach leg needs a finite frontness value");
  }
  return legs.slice().sort((a,b)=>Number(b.frontness)-Number(a.frontness));
}

/** A bounded oval path that keeps the spider on the vertical wall plane. */
export function getWallCrawlPathPose(elapsed,{
  centerX=0,
  centerY=0,
  radiusX=SPIDER_WALL_CRAWL_TIMING.radiusX,
  radiusY=SPIDER_WALL_CRAWL_TIMING.radiusY,
  angularSpeed=SPIDER_WALL_CRAWL_TIMING.angularSpeed
}={}){
  const time=Number(elapsed);
  if(!Number.isFinite(time)||time<0)throw new TypeError("Wall-crawl elapsed time must be a finite non-negative number");
  if(![centerX,centerY,radiusX,radiusY,angularSpeed].every(Number.isFinite)||radiusX<=0||radiusY<=0||angularSpeed<=0){
    throw new TypeError("Wall-crawl path dimensions and speed must be finite and positive");
  }
  const angle=time*angularSpeed;
  const position=new THREE.Vector3(
    centerX+radiusX*Math.cos(angle),
    centerY+radiusY*Math.sin(angle),
    0
  );
  const forward=new THREE.Vector3(
    -radiusX*Math.sin(angle),
    radiusY*Math.cos(angle),
    0
  ).normalize();
  return {position,forward,angle};
}

/**
 * Projects a desired foot contact onto a flat wall and keeps it inside the
 * measured five-bone chain reach, leaving a little flex for the CCD solver.
 */
export function projectWallFootTargetToReach(
  out,
  desired,
  root,
  wallZ,
  maxReach,
  reachRatio=SPIDER_WALL_CRAWL_TIMING.reachRatio
){
  if(!out?.isVector3||!finiteVector3(desired)||!finiteVector3(root)||
     ![wallZ,maxReach,reachRatio].every(Number.isFinite)||maxReach<=0||reachRatio<=0||reachRatio>1){
    throw new TypeError("Invalid wall foot target projection arguments");
  }
  out.set(desired.x,desired.y,wallZ);
  const allowed=maxReach*reachRatio;
  const normalDistance=root.z-wallZ;
  const tangentReach=Math.sqrt(Math.max(0,allowed*allowed-normalDistance*normalDistance));
  const dx=out.x-root.x,dy=out.y-root.y;
  const tangentDistance=Math.hypot(dx,dy);
  if(tangentDistance>tangentReach&&tangentDistance>1e-8){
    const scale=tangentReach/tangentDistance;
    out.x=root.x+dx*scale;
    out.y=root.y+dy*scale;
  }
  return out;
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
    activeJointCount=chain?.length-1,
  }={}){
    if(!Array.isArray(chain)||chain.length<3)throw new TypeError("SpiderLegIK requires at least three connected bones");
    if(new Set(chain).size!==chain.length)throw new TypeError("SpiderLegIK chain cannot contain duplicate bones");
    for(let index=1;index<chain.length;index++){
      if(chain[index].parent!==chain[index-1])throw new TypeError("SpiderLegIK bones must be supplied in parent-to-child order");
    }
    if(!Number.isInteger(activeJointCount)||activeJointCount<1||activeJointCount>chain.length-1){
      throw new RangeError("SpiderLegIK activeJointCount must select one or more joints before the effector");
    }
    this.chain=chain.slice();
    this.root=this.chain[0];
    this.effector=this.chain.at(-1);
    this.activeJointCount=activeJointCount;
    // Only the proximal joints participate in CCD. Distal joints retain their
    // authored local quaternions, so the lower leg stays a rigid assembly.
    this.links=this.chain.slice(0,activeJointCount).reverse();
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

/**
 * Eight-leg ground locomotion for the original Spider-Psionic rig.
 * Feet stay planted during stance and step forward in alternating four-leg
 * groups. The original five-bone chains are retained; only proximal joints
 * participate in CCD, leaving the distal lower-leg sections rigid.
 */
export class SpiderGroundGait {
  constructor(entity,model,{
    groundY=.02,
    activeJointCount=3,
    iterations=12,
    maxStepAngle=.40,
    tolerance=.06,
    reachRatio=.92,
    stanceRatio=.58,
    walkStride=3.0,
    runStride=4.0,
    walkLift=.12,
    runLift=.20,
    lungeLift=.28,
    bodyDrop=.16,
    bodyBob=.025,
    getWallMeshes=()=>[],
  }={}){
    if(!entity?.isObject3D||!model?.isObject3D){
      throw new TypeError("SpiderGroundGait requires an entity and model Object3D");
    }
    if(![groundY,reachRatio,stanceRatio,walkStride,runStride,walkLift,runLift,lungeLift,bodyDrop,bodyBob].every(Number.isFinite)||
       reachRatio<=0||reachRatio>1||stanceRatio<=0||stanceRatio>=1||
       walkStride<=0||runStride<=0||walkLift<0||runLift<0||lungeLift<0||bodyDrop<0||bodyBob<0){
      throw new TypeError("SpiderGroundGait tuning values are invalid");
    }
    this.entity=entity;
    this.model=model;
    this.groundY=groundY;
    this.getWallMeshes=typeof getWallMeshes==="function"?getWallMeshes:()=>[];
    this.wallRaycaster=new THREE.Raycaster();
    this.wallRayOrigin=new THREE.Vector3();
    this.wallRayDirection=new THREE.Vector3();
    this.oppositeWallDirection=new THREE.Vector3();
    this.wallRight=new THREE.Vector3();
    this.wallNormal=new THREE.Vector3();
    this.normalMatrix=new THREE.Matrix3();
    this.reachRatio=reachRatio;
    this.stanceRatio=stanceRatio;
    this.walkStride=walkStride;
    this.runStride=runStride;
    this.walkLift=walkLift;
    this.runLift=runLift;
    this.lungeLift=lungeLift;
    this.bodyDrop=bodyDrop;
    this.bodyBob=bodyBob;
    this.phase=0;
    this.initialized=false;
    this.legs=[];
    entity.updateWorldMatrix(true,true);
    model.updateWorldMatrix(true,true);

    for(const definition of SPIDER_WALL_REACH_LEG_LAYOUT){
      const chain=definition.chain.map(name=>model.getObjectByName(name)||null);
      if(chain.some(bone=>!bone?.isBone)||
         chain.some((bone,index)=>index>0&&bone.parent!==chain[index-1])){
        throw new TypeError("SpiderGroundGait could not validate leg chain "+definition.id);
      }
      const locator=model.getObjectByName(definition.id);
      if(!locator||locator.isBone){
        throw new TypeError("SpiderGroundGait could not find foot locator "+definition.id);
      }
      const solver=new SpiderLegIK(chain,{
        iterations,maxStepAngle,tolerance,maxReachRatio:.97,activeJointCount
      });
      const ordinal=Number(definition.id.slice(-1))-1;
      const phaseGroup=(ordinal+(definition.side==="right"?1:0))%2;
      this.legs.push({
        id:definition.id,
        side:definition.side,
        locator,
        solver,
        homeLocal:new THREE.Vector3(),
        plant:new THREE.Vector3(),
        from:new THREE.Vector3(),
        to:new THREE.Vector3(),
        target:new THREE.Vector3(),
        stepping:false,
        wallSupportActive:false,
        supportNormal:new THREE.Vector3(0,1,0),
        supportPoint:new THREE.Vector3(),
        phaseOffset:phaseGroup*.5,
        result:null
      });
    }
  }

  _initializeContacts(){
    this.entity.updateWorldMatrix(true,true);
    this.model.updateWorldMatrix(true,true);
    for(const leg of this.legs){
      const root=leg.solver.root.getWorldPosition(new THREE.Vector3());
      const foot=leg.locator.getWorldPosition(new THREE.Vector3());
      leg.homeLocal.copy(this.entity.worldToLocal(foot.clone()));
      const contact=projectGroundFootTargetToReach(
        new THREE.Vector3(),foot,root,this.groundY,
        leg.solver.maxReach,this.reachRatio
      );
      leg.plant.copy(contact);
      leg.from.copy(contact);
      leg.to.copy(contact);
      leg.target.copy(contact);
      leg.stepping=false;
      leg.wallSupportActive=false;
      leg.supportNormal.set(0,1,0);
      leg.supportPoint.copy(contact);
    }
    this.phase=0;
    this.initialized=true;
  }

  reset({preserveEntityPosition=false}={}){
    // Surface controllers own the body's world-space position while climbing.
    // Resetting the grounded gait must not pull a wall/ceiling pose back to
    // floor height during the first frames of a surface transition.
    const loweredGroundY=this.groundY-this.bodyDrop;
    if(!preserveEntityPosition&&
       Math.abs(this.entity.position.y-loweredGroundY)<=this.bodyDrop+.06+1e-6){
      this.entity.position.y=this.groundY;
      this.entity.updateMatrixWorld(true);
    }
    this.initialized=false;
    this.phase=0;
    for(const leg of this.legs)leg.stepping=false;
  }

  _findWallSupport(leg,root,travel){
    const meshes=this.getWallMeshes()||[];
    if(!meshes.length)return null;
    this.wallRight.set(travel.z,0,-travel.x);
    if(this.wallRight.lengthSq()<1e-8)return null;
    this.wallRight.normalize();
    this.wallRayDirection.copy(this.wallRight).multiplyScalar(
      leg.side==="left"?-1:1
    );

    // Wall bracing is reserved for a genuinely narrow passage. A single wall
    // beside the spider is not enough: feet must not reach through that wall
    // when roaming in otherwise open rooms.
    const maxSideReach=3.25;
    const findFacingWall=(direction,requireLegReach=false)=>{
      this.wallRayOrigin.copy(root).addScaledVector(direction,.04);
      this.wallRaycaster.set(this.wallRayOrigin,direction);
      this.wallRaycaster.near=0;
      this.wallRaycaster.far=maxSideReach;
      const hits=this.wallRaycaster.intersectObjects(meshes,false);
      for(const hit of hits){
        if(!hit.face||!hit.object)continue;
        hit.object.updateWorldMatrix?.(true,false);
        this.normalMatrix.getNormalMatrix(hit.object.matrixWorld);
        this.wallNormal.copy(hit.face.normal)
          .applyMatrix3(this.normalMatrix).normalize();
        if(Math.abs(this.wallNormal.y)>.28)continue;

        // A real corridor-side face points back toward the ray origin. If the
        // first surface normal points along the ray, its origin is inside the
        // wall or the ray has reached the far side: never flip it into a valid
        // contact, because that would solve the leg through solid geometry.
        if(this.wallNormal.dot(direction)>-.45)return null;

        const point=hit.point.clone().addScaledVector(this.wallNormal,.035);
        if(requireLegReach&&root.distanceTo(point)>leg.solver.maxReach*.90)return null;
        return {normal:this.wallNormal.clone(),point,distance:hit.distance};
      }
      return null;
    };

    const support=findFacingWall(this.wallRayDirection,true);
    if(!support)return null;

    this.oppositeWallDirection.copy(this.wallRayDirection).negate();
    const opposite=findFacingWall(this.oppositeWallDirection);
    if(!opposite)return null;

    // Two nearby faces define the narrow gap. This also prevents wall support
    // from activating beside a lone wall in an open room.
    if(support.distance+opposite.distance>5.35)return null;
    return {normal:support.normal,point:support.point};
  }

  update(dt,{speed=0,forward=null,lunge=false}={}){
    const delta=THREE.MathUtils.clamp(Number(dt)||0,0,.05);
    const moveSpeed=Number(speed);
    if(!Number.isFinite(moveSpeed)||moveSpeed<.22||delta<=0){
      this.reset();
      return {active:false,running:false,stepping:0};
    }
    if(!this.initialized)this._initializeContacts();

    const running=moveSpeed>=5.9;
    const stride=running?this.runStride:this.walkStride;
    const lift=lunge?this.lungeLift:running?this.runLift:this.walkLift;
    this.phase=(this.phase+delta*moveSpeed/stride)%1;
    this.entity.position.y=this.groundY-this.bodyDrop+Math.sin(this.phase*Math.PI*4)*this.bodyBob;
    this.entity.updateMatrixWorld(true);

    const travel=forward?.isVector3?forward.clone():new THREE.Vector3(
      Math.sin(this.entity.rotation.y),0,Math.cos(this.entity.rotation.y)
    );
    travel.y=0;
    if(travel.lengthSq()<1e-8)travel.set(0,0,1);
    travel.normalize();

    let stepping=0;
    for(const leg of this.legs){
      const phase=(this.phase+leg.phaseOffset)%1;
      const inSwing=phase>=this.stanceRatio;
      if(inSwing&&!leg.stepping){
        leg.from.copy(leg.plant);
        const root=leg.solver.root.getWorldPosition(new THREE.Vector3());
        const home=this.entity.localToWorld(leg.homeLocal.clone());
        const desired=home.addScaledVector(travel,stride*.42);
        const wallSupport=this._findWallSupport(leg,root,travel);
        if(wallSupport){
          leg.wallSupportActive=true;
          leg.supportNormal.copy(wallSupport.normal);
          leg.supportPoint.copy(wallSupport.point);
          projectSurfaceFootTargetToReach(
            leg.to,desired,root,leg.supportNormal,leg.supportPoint,
            leg.solver.maxReach,this.reachRatio
          );
        }else{
          leg.wallSupportActive=false;
          leg.supportNormal.set(0,1,0);
          projectGroundFootTargetToReach(
            leg.to,desired,root,this.groundY,
            leg.solver.maxReach,this.reachRatio
          );
        }
        leg.stepping=true;
      }else if(!inSwing&&leg.stepping){
        leg.plant.copy(leg.to);
        leg.stepping=false;
      }

      if(leg.stepping){
        stepping++;
        const progress=THREE.MathUtils.clamp(
          (phase-this.stanceRatio)/(1-this.stanceRatio),0,1
        );
        if(leg.wallSupportActive){
          leg.target.lerpVectors(leg.from,leg.to,referenceFootfallSmooth(progress));
          const liftAmount=Math.sin(Math.PI*Math.pow(progress,.82))*Math.max(.05,lift*.55);
          leg.target.addScaledVector(leg.supportNormal,liftAmount);
        }else{
          applyProceduralFootSwingTarget(
            leg.target,leg.from,leg.to,progress,{liftY:lift,liftZ:0}
          );
        }
      }else{
        leg.target.copy(leg.plant);
      }
      leg.result=leg.solver.solve(leg.target);
    }
    return {active:true,running,stepping,phase:this.phase};
  }
}

/**
 * Eight-leg IK for vertical walls and ceilings in the real Backrooms.
 * The feet are projected onto one shared surface plane, then alternate in
 * four-leg groups. The entity controller owns body motion/orientation; this
 * class only owns the eight articulated foot contacts.
 */
export function projectSurfaceFootTargetToReach(
  out,desired,root,normal,planePoint,maxReach,reachRatio=.9
){
  if(!out?.isVector3||!finiteVector3(desired)||!finiteVector3(root)||
     !finiteVector3(normal)||!finiteVector3(planePoint)||
     ![maxReach,reachRatio].every(Number.isFinite)||
     maxReach<=0||reachRatio<=0||reachRatio>1||normal.lengthSq()<1e-8){
    throw new TypeError("Invalid surface foot target projection arguments");
  }
  const unitNormal=normal.clone().normalize();
  const allowed=maxReach*reachRatio;
  const normalDistance=root.clone().sub(planePoint).dot(unitNormal);
  const tangentReach=Math.sqrt(Math.max(0,allowed*allowed-normalDistance*normalDistance));
  const projectedRoot=root.clone().addScaledVector(unitNormal,-normalDistance);
  out.copy(desired).addScaledVector(
    unitNormal,-desired.clone().sub(planePoint).dot(unitNormal)
  );
  const tangent=out.clone().sub(projectedRoot);
  tangent.addScaledVector(unitNormal,-tangent.dot(unitNormal));
  const tangentDistance=tangent.length();
  if(tangentDistance>tangentReach&&tangentDistance>1e-8){
    tangent.multiplyScalar(tangentReach/tangentDistance);
  }
  return out.copy(projectedRoot).add(tangent);
}

export class SpiderSurfaceGait{
  constructor(entity,model,{
    activeJointCount=3,
    iterations=12,
    maxStepAngle=.40,
    tolerance=.06,
    reachRatio=.9,
    stanceRatio=.58,
    cycleDistance=1.8,
    stepLift=.16,
  }={}){
    if(!entity?.isObject3D||!model?.isObject3D){
      throw new TypeError("SpiderSurfaceGait requires an entity and model Object3D");
    }
    if(![reachRatio,stanceRatio,cycleDistance,stepLift].every(Number.isFinite)||
       reachRatio<=0||reachRatio>1||stanceRatio<=0||stanceRatio>=1||
       cycleDistance<=0||stepLift<0){
      throw new TypeError("SpiderSurfaceGait tuning values are invalid");
    }
    this.entity=entity;
    this.model=model;
    this.reachRatio=reachRatio;
    this.stanceRatio=stanceRatio;
    this.cycleDistance=cycleDistance;
    this.stepLift=stepLift;
    this.phase=0;
    this.initialized=false;
    this.legs=[];
    this.normal=new THREE.Vector3();
    this.planePoint=new THREE.Vector3();
    this.forward=new THREE.Vector3();
    this._home=new THREE.Vector3();
    this._root=new THREE.Vector3();
    this._desired=new THREE.Vector3();
    this._smooth=0;
    entity.updateWorldMatrix(true,true);
    model.updateWorldMatrix(true,true);

    for(const definition of SPIDER_WALL_REACH_LEG_LAYOUT){
      const chain=definition.chain.map(name=>model.getObjectByName(name)||null);
      if(chain.some(bone=>!bone?.isBone)||
         chain.some((bone,index)=>index>0&&bone.parent!==chain[index-1])){
        throw new TypeError("SpiderSurfaceGait could not validate leg chain "+definition.id);
      }
      const locator=model.getObjectByName(definition.id);
      if(!locator||locator.isBone){
        throw new TypeError("SpiderSurfaceGait could not find foot locator "+definition.id);
      }
      const solver=new SpiderLegIK(chain,{
        iterations,maxStepAngle,tolerance,maxReachRatio:.97,activeJointCount
      });
      const ordinal=Number(definition.id.slice(-1))-1;
      const phaseGroup=(ordinal+(definition.side==="right"?1:0))%2;
      this.legs.push({
        id:definition.id,
        locator,
        solver,
        homeLocal:new THREE.Vector3(),
        plant:new THREE.Vector3(),
        from:new THREE.Vector3(),
        to:new THREE.Vector3(),
        target:new THREE.Vector3(),
        stepping:false,
        phaseOffset:phaseGroup*.5,
        result:null
      });
    }
  }

  _initializeContacts(normal,planePoint){
    this.entity.updateWorldMatrix(true,true);
    this.model.updateWorldMatrix(true,true);
    for(const leg of this.legs){
      const root=leg.solver.root.getWorldPosition(new THREE.Vector3());
      const foot=leg.locator.getWorldPosition(new THREE.Vector3());
      leg.homeLocal.copy(this.entity.worldToLocal(foot.clone()));
      const contact=projectSurfaceFootTargetToReach(
        new THREE.Vector3(),foot,root,normal,planePoint,
        leg.solver.maxReach,this.reachRatio
      );
      leg.plant.copy(contact);
      leg.from.copy(contact);
      leg.to.copy(contact);
      leg.target.copy(contact);
      leg.stepping=false;
    }
    this.phase=0;
    this.initialized=true;
  }

  reset(){
    this.initialized=false;
    this.phase=0;
    for(const leg of this.legs)leg.stepping=false;
  }

  update(dt,{
    speed=0,
    forward=null,
    normal=null,
    planePoint=null,
    cycleDistance=this.cycleDistance,
    lift=this.stepLift,
  }={}){
    const delta=THREE.MathUtils.clamp(Number(dt)||0,0,.05);
    const moveSpeed=Number(speed);
    if(!Number.isFinite(moveSpeed)||moveSpeed<.08||delta<=0||
       !finiteVector3(normal)||!finiteVector3(planePoint)||
       !Number.isFinite(cycleDistance)||cycleDistance<=0||
       !Number.isFinite(lift)||lift<0){
      this.reset();
      return {active:false,stepping:0};
    }
    this.normal.copy(normal).normalize();
    this.planePoint.copy(planePoint);
    this.forward.copy(forward?.isVector3?forward:new THREE.Vector3(0,1,0));
    this.forward.addScaledVector(this.normal,-this.forward.dot(this.normal));
    if(this.forward.lengthSq()<1e-8){
      this.forward.set(0,1,0).addScaledVector(
        this.normal,-this.normal.y
      );
    }
    if(this.forward.lengthSq()<1e-8)this.forward.set(0,0,1);
    this.forward.normalize();

    if(!this.initialized)this._initializeContacts(this.normal,this.planePoint);
    this.phase=(this.phase+delta*moveSpeed/cycleDistance)%1;
    this.entity.updateMatrixWorld(true);
    this.model.updateMatrixWorld(true);

    let stepping=0;
    for(const leg of this.legs){
      leg.solver.root.getWorldPosition(this._root);
      // Keep fallback-gait contacts on the smoothly rotating wall/corner plane.
      leg.plant.copy(projectSurfaceFootTargetToReach(
        new THREE.Vector3(),leg.plant,this._root,this.normal,this.planePoint,
        leg.solver.maxReach,this.reachRatio
      ));
      if(leg.stepping){
        leg.from.copy(projectSurfaceFootTargetToReach(
          new THREE.Vector3(),leg.from,this._root,this.normal,this.planePoint,
          leg.solver.maxReach,this.reachRatio
        ));
        leg.to.copy(projectSurfaceFootTargetToReach(
          new THREE.Vector3(),leg.to,this._root,this.normal,this.planePoint,
          leg.solver.maxReach,this.reachRatio
        ));
      }
      const phase=(this.phase+leg.phaseOffset)%1;
      const inSwing=phase>=this.stanceRatio;
      if(inSwing&&!leg.stepping){
        leg.from.copy(leg.plant);
        leg.solver.root.getWorldPosition(this._root);
        this._home.copy(this.entity.localToWorld(leg.homeLocal.clone()));
        this._desired.copy(this._home).addScaledVector(
          this.forward,cycleDistance*(1-this.stanceRatio)
        );
        projectSurfaceFootTargetToReach(
          leg.to,this._desired,this._root,this.normal,this.planePoint,
          leg.solver.maxReach,this.reachRatio
        );
        leg.stepping=true;
      }else if(!inSwing&&leg.stepping){
        leg.plant.copy(leg.to);
        leg.stepping=false;
      }

      if(leg.stepping){
        stepping++;
        const progress=THREE.MathUtils.clamp(
          (phase-this.stanceRatio)/(1-this.stanceRatio),0,1
        );
        leg.target.lerpVectors(leg.from,leg.to,referenceFootfallSmooth(progress));
        leg.target.addScaledVector(
          this.normal,
          Math.sin(Math.PI*Math.pow(progress,.82))*lift
        );
      }else{
        leg.target.copy(leg.plant);
      }
      leg.result=leg.solver.solve(leg.target);
    }
    return {active:true,stepping,phase:this.phase};
  }
}


/**
 * Production wall crawl gait, based on the validated Backrooms test crawler.
 * One foot moves at a time in front-to-back order while the other seven keep
 * their world-space wall contacts. Unlike the general surface gait, this
 * deliberately avoids four simultaneous foot swings on a vertical wall.
 */
export class SpiderWallCrawlGait{
  constructor(entity,model,{
    activeJointCount=SPIDER_WALL_CRAWL_TIMING.activeJointCount,
    iterations=18,
    maxStepAngle=.46,
    tolerance=.055,
    reachRatio=SPIDER_WALL_CRAWL_TIMING.reachRatio,
    legSpreadX=SPIDER_WALL_CRAWL_TIMING.legSpreadX,
    legSpreadZ=SPIDER_WALL_CRAWL_TIMING.legSpreadZ,
    stride=SPIDER_WALL_CRAWL_TIMING.stride,
    stepDuration=SPIDER_WALL_CRAWL_TIMING.stepDuration,
    stepCooldown=SPIDER_WALL_CRAWL_TIMING.stepCooldown,
    swingLift=SPIDER_WALL_CRAWL_TIMING.swingLift,
  }={}){
    if(!entity?.isObject3D||!model?.isObject3D){
      throw new TypeError("SpiderWallCrawlGait requires an entity and model Object3D");
    }
    if(![reachRatio,legSpreadX,legSpreadZ,stride,stepDuration,stepCooldown,swingLift].every(Number.isFinite)||
       reachRatio<=0||reachRatio>1||legSpreadX<=0||legSpreadZ<=0||
       stride<=0||stepDuration<=0||stepCooldown<0||swingLift<0){
      throw new TypeError("SpiderWallCrawlGait tuning values are invalid");
    }
    this.entity=entity;
    this.model=model;
    this.reachRatio=reachRatio;
    this.legSpreadX=legSpreadX;
    this.legSpreadZ=legSpreadZ;
    this.stride=stride;
    this.stepDuration=stepDuration;
    this.stepCooldown=stepCooldown;
    this.swingLift=swingLift;
    this.normal=new THREE.Vector3(0,0,1);
    this.planePoint=new THREE.Vector3();
    this.forward=new THREE.Vector3(0,1,0);
    this.speed=0;
    this.elapsed=0;
    this.stepCursor=0;
    this.activeLegIndex=-1;
    this.nextStepAt=.25;
    this.initialized=false;
    this.legs=[];
    entity.updateWorldMatrix(true,true);
    model.updateWorldMatrix(true,true);

    for(const definition of SPIDER_WALL_REACH_LEG_LAYOUT){
      const chain=definition.chain.map(name=>model.getObjectByName(name)||null);
      if(chain.some(bone=>!bone?.isBone)||
         chain.some((bone,index)=>index>0&&bone.parent!==chain[index-1])){
        throw new TypeError("SpiderWallCrawlGait could not validate leg chain "+definition.id);
      }
      const locator=model.getObjectByName(definition.id);
      if(!locator||locator.isBone){
        throw new TypeError("SpiderWallCrawlGait could not find foot locator "+definition.id);
      }
      const solver=new SpiderLegIK(chain,{
        iterations,maxStepAngle,tolerance,maxReachRatio:.96,activeJointCount
      });
      const root=solver.root.getWorldPosition(new THREE.Vector3());
      const frontness=entity.worldToLocal(root.clone()).z;
      this.legs.push({
        id:definition.id,solver,locator,frontness,
        homeLocal:new THREE.Vector3(),
        plant:new THREE.Vector3(),
        from:new THREE.Vector3(),
        to:new THREE.Vector3(),
        target:new THREE.Vector3(),
        stepping:false,
        stepElapsed:0,
        result:null,
      });
    }
    this.legs=sortWallReachLegsFrontToBack(this.legs);
  }

  _initializeContacts(){
    this.entity.updateWorldMatrix(true,true);
    this.model.updateWorldMatrix(true,true);
    for(const leg of this.legs){
      const root=leg.solver.root.getWorldPosition(new THREE.Vector3());
      const foot=leg.locator.getWorldPosition(new THREE.Vector3());
      const contact=projectSurfaceFootTargetToReach(
        new THREE.Vector3(),foot,root,this.normal,this.planePoint,
        leg.solver.maxReach,this.reachRatio
      );
      leg.homeLocal.copy(this.entity.worldToLocal(contact.clone()));
      // Match the proven test-map stance: slightly widen each foot's home
      // while keeping it projected onto the exact same wall plane.
      leg.homeLocal.x*=this.legSpreadX;
      leg.homeLocal.z*=this.legSpreadZ;
      const spreadHome=this.entity.localToWorld(leg.homeLocal.clone());
      const reachable=projectSurfaceFootTargetToReach(
        new THREE.Vector3(),spreadHome,root,this.normal,this.planePoint,
        leg.solver.maxReach,this.reachRatio
      );
      leg.plant.copy(reachable);
      leg.from.copy(reachable);
      leg.to.copy(reachable);
      leg.target.copy(reachable);
      leg.stepping=false;
      leg.stepElapsed=0;
    }
    this.elapsed=0;
    this.stepCursor=0;
    this.activeLegIndex=-1;
    this.nextStepAt=.25;
    this.initialized=true;
  }

  reset(){
    this.initialized=false;
    this.speed=0;
    this.elapsed=0;
    this.stepCursor=0;
    this.activeLegIndex=-1;
    this.nextStepAt=.25;
    for(const leg of this.legs){
      leg.stepping=false;
      leg.stepElapsed=0;
    }
  }

  exportState(){
    const point=value=>({
      x:Number.isFinite(value?.x)?value.x:0,
      y:Number.isFinite(value?.y)?value.y:0,
      z:Number.isFinite(value?.z)?value.z:0,
    });
    return {
      initialized:this.initialized,
      elapsed:Number.isFinite(this.elapsed)?Math.max(0,Math.min(100000,this.elapsed)):0,
      speed:Number.isFinite(this.speed)?Math.max(0,Math.min(20,this.speed)):0,
      stepCursor:this.stepCursor,
      activeLegIndex:this.activeLegIndex,
      nextStepAt:Number.isFinite(this.nextStepAt)?Math.max(0,Math.min(100000,this.nextStepAt)):.25,
      normal:point(this.normal),planePoint:point(this.planePoint),forward:point(this.forward),
      legs:this.legs.map(leg=>({
        id:leg.id,plant:point(leg.plant),from:point(leg.from),
        to:point(leg.to),target:point(leg.target),
        stepping:Boolean(leg.stepping),
        stepElapsed:Number.isFinite(leg.stepElapsed)?Math.max(0,Math.min(10,leg.stepElapsed)):0,
      })),
    };
  }

  restoreState(state){
    const normalized=normalizeSpiderWallGaitState(state);
    if(!normalized||normalized.legs.length!==this.legs.length)return false;
    this.initialized=normalized.initialized;
    this.elapsed=normalized.elapsed;
    this.speed=normalized.speed;
    this.stepCursor=normalized.stepCursor;
    this.activeLegIndex=normalized.activeLegIndex;
    this.nextStepAt=normalized.nextStepAt;
    this.normal.set(normalized.normal.x,normalized.normal.y,normalized.normal.z);
    this.planePoint.set(normalized.planePoint.x,normalized.planePoint.y,normalized.planePoint.z);
    this.forward.set(normalized.forward.x,normalized.forward.y,normalized.forward.z);
    for(let index=0;index<this.legs.length;index++){
      const leg=this.legs[index],saved=normalized.legs[index];
      if(leg.id!==saved.id)return false;
      leg.plant.set(saved.plant.x,saved.plant.y,saved.plant.z);
      leg.from.set(saved.from.x,saved.from.y,saved.from.z);
      leg.to.set(saved.to.x,saved.to.y,saved.to.z);
      leg.target.set(saved.target.x,saved.target.y,saved.target.z);
      leg.stepping=saved.stepping;
      leg.stepElapsed=saved.stepElapsed;
    }
    return true;
  }

  update(dt,{
    speed=0,
    forward=null,
    normal=null,
    planePoint=null,
    stride=this.stride,
    stepDuration=this.stepDuration,
    stepLift=this.swingLift,
  }={}){
    const delta=THREE.MathUtils.clamp(Number(dt)||0,0,.05);
    const moveSpeed=Number(speed);
    if(!Number.isFinite(moveSpeed)||moveSpeed<.08||delta<=0||
       !finiteVector3(normal)||!finiteVector3(planePoint)||
       !Number.isFinite(stride)||stride<=0||
       !Number.isFinite(stepDuration)||stepDuration<=0||
       !Number.isFinite(stepLift)||stepLift<0){
      this.reset();
      return {active:false,stepping:0,steppingLeg:null};
    }

    this.normal.copy(normal).normalize();
    this.planePoint.copy(planePoint);
    this.forward.copy(forward?.isVector3?forward:new THREE.Vector3(0,1,0));
    this.forward.addScaledVector(this.normal,-this.forward.dot(this.normal));
    if(this.forward.lengthSq()<1e-8){
      this.forward.set(0,1,0).addScaledVector(this.normal,-this.normal.y);
    }
    if(this.forward.lengthSq()<1e-8){
      this.forward.set(0,0,1).addScaledVector(this.normal,-this.normal.z);
    }
    this.forward.normalize();

    if(!this.initialized)this._initializeContacts();
    this.speed=moveSpeed;
    this.elapsed+=delta;
    this.entity.updateWorldMatrix(true,true);
    this.model.updateWorldMatrix(true,true);

    const roots=[];
    const homes=[];
    for(let index=0;index<this.legs.length;index++){
      const leg=this.legs[index];
      const root=leg.solver.root.getWorldPosition(new THREE.Vector3());
      roots.push(root);
      // During a wall-to-ceiling corner the contact plane rotates gradually.
      // Carry planted and swinging contacts onto that moving plane each frame.
      leg.plant.copy(projectSurfaceFootTargetToReach(
        new THREE.Vector3(),leg.plant,root,this.normal,this.planePoint,
        leg.solver.maxReach,this.reachRatio
      ));
      if(leg.stepping){
        leg.from.copy(projectSurfaceFootTargetToReach(
          new THREE.Vector3(),leg.from,root,this.normal,this.planePoint,
          leg.solver.maxReach,this.reachRatio
        ));
        leg.to.copy(projectSurfaceFootTargetToReach(
          new THREE.Vector3(),leg.to,root,this.normal,this.planePoint,
          leg.solver.maxReach,this.reachRatio
        ));
      }else{
        leg.target.copy(leg.plant);
      }
      const home=this.entity.localToWorld(leg.homeLocal.clone());
      homes.push(projectSurfaceFootTargetToReach(
        new THREE.Vector3(),home,root,this.normal,this.planePoint,
        leg.solver.maxReach,this.reachRatio
      ));
    }

    let steppingLeg=null;
    if(this.activeLegIndex>=0){
      const leg=this.legs[this.activeLegIndex];
      leg.stepElapsed+=delta;
      const progress=THREE.MathUtils.clamp(leg.stepElapsed/stepDuration,0,1);
      leg.target.lerpVectors(leg.from,leg.to,referenceFootfallSmooth(progress));
      leg.target.addScaledVector(
        this.normal,
        Math.sin(Math.PI*Math.pow(progress,.82))*stepLift
      );
      steppingLeg=leg;
      if(progress>=1){
        leg.stepping=false;
        leg.plant.copy(leg.to);
        leg.target.copy(leg.plant);
        this.activeLegIndex=-1;
        this.nextStepAt=this.elapsed+this.stepCooldown;
      }
    }

    if(this.activeLegIndex<0&&this.elapsed>=this.nextStepAt){
      const index=this.stepCursor;
      const leg=this.legs[index];
      const desired=homes[index].clone().addScaledVector(this.forward,stride);
      const nextPlant=projectSurfaceFootTargetToReach(
        new THREE.Vector3(),desired,roots[index],this.normal,this.planePoint,
        leg.solver.maxReach,this.reachRatio
      );
      leg.from.copy(leg.plant);
      leg.to.copy(nextPlant);
      leg.target.copy(leg.plant);
      leg.stepElapsed=0;
      leg.stepping=true;
      this.activeLegIndex=index;
      this.stepCursor=(index+1)%this.legs.length;
      steppingLeg=leg;
    }

    for(const leg of this.legs){
      if(leg!==steppingLeg&&!leg.stepping)leg.target.copy(leg.plant);
      leg.result=leg.solver.solve(leg.target);
    }
    return {
      active:true,
      stepping:this.activeLegIndex>=0?1:0,
      steppingLeg:steppingLeg?.id||null,
      stepCursor:this.stepCursor,
      elapsed:this.elapsed,
    };
  }
}

/** Clamp a ground contact to the measured 3D reach of its five-bone leg. */
export function projectGroundFootTargetToReach(
  out,desired,root,groundY,maxReach,reachRatio=SPIDER_WALL_CRAWL_TIMING.reachRatio
){
  if(!out?.isVector3||!finiteVector3(desired)||!finiteVector3(root)||
     ![groundY,maxReach,reachRatio].every(Number.isFinite)||
     maxReach<=0||reachRatio<=0||reachRatio>1){
    throw new TypeError("Invalid ground foot target projection arguments");
  }
  out.set(desired.x,groundY,desired.z);
  const allowed=maxReach*reachRatio;
  const vertical=root.y-groundY;
  const tangentReach=Math.sqrt(Math.max(0,allowed*allowed-vertical*vertical));
  const dx=out.x-root.x,dz=out.z-root.z;
  const tangentDistance=Math.hypot(dx,dz);
  if(tangentDistance>tangentReach&&tangentDistance>1e-8){
    const scale=tangentReach/tangentDistance;
    out.x=root.x+dx*scale;
    out.z=root.z+dz*scale;
  }
  return out;
}
