import * as THREE from "three";
import { normalizeSpiderSurfaceState } from "./spiderSnapshot.js";
import { buildSurfaceFrame } from "./spiderSurfaceMath.js";

export class SpiderSurfaceController {
  constructor({entity,getWallMeshes,isBlocked,moveOnPlane,getPlayerPosition,canPlayerSee,setAnimation,groundY=0.08,bodyRadius=1.85,wallClimbSpeed=0.85,wallPursuitSpeed=1.6}){
    this.entity=entity;this.getWallMeshes=getWallMeshes||(()=>[]);
    this.isBlocked=isBlocked||(()=>false);this.moveOnPlane=moveOnPlane||(()=>{});
    this.getPlayerPosition=getPlayerPosition||(()=>new THREE.Vector3());
    this.canPlayerSee=canPlayerSee||(()=>false);this.setAnimation=setAnimation||(()=>{});
    this.groundY=groundY;this.bodyRadius=bodyRadius;this.wallClimbSpeed=Number.isFinite(wallClimbSpeed)&&wallClimbSpeed>0?wallClimbSpeed:.85;
    this.raycaster=new THREE.Raycaster();this.rayOrigin=new THREE.Vector3();
    this.rayDirection=new THREE.Vector3();this.wallNormal=new THREE.Vector3();
    this.wallApproach=new THREE.Vector3();this.wallSurfacePoint=new THREE.Vector3();this.wallBodyClearance=.42;this.up=new THREE.Vector3(0,1,0);
    this.down=new THREE.Vector3(0,-1,0);this.forward=new THREE.Vector3();
    this.normalMatrix=new THREE.Matrix3();this.wallQuaternion=new THREE.Quaternion();
    this.ceilingQuaternion=new THREE.Quaternion();this.floorQuaternion=new THREE.Quaternion();
    this.frameRight=new THREE.Vector3();this.frameUp=new THREE.Vector3();this.frameForward=new THREE.Vector3();
    this.frameNormal=new THREE.Vector3(0,1,0);this.frameTransportForward=new THREE.Vector3(0,0,-1);
    this.frameMatrix=new THREE.Matrix4();this.surfaceFrameInitialized=false;
    this.pounceStart=new THREE.Vector3();this.pounceTarget=new THREE.Vector3();
    this.retreatTarget=new THREE.Vector3();this.retreatDirection=new THREE.Vector3();
    this.wallContactStart=new THREE.Vector3();this.wallContactElapsed=0;this.wallContactDuration=.32;
    // Horizontal pursuit speed used while climbing/cornering so wall and
    // ceiling traversal stays integrated with the chase instead of freezing.
    this.wallPursuitSpeed=Number.isFinite(wallPursuitSpeed)&&wallPursuitSpeed>0?wallPursuitSpeed:1.6;
    this.wallPursuitDir=new THREE.Vector3();
    this.phase="idle";this.kind=null;this.elapsed=0;this.cornerDuration=1.15;
    this.pounceDuration=1.30;this.fadeDuration=1.35;this.ceilingY=9;
    this.route=null;this.pounceStartedPending=false;this.pounceLandedPending=false;
    this.completedPending=false;this.fadeStartScale=1;
  }

  get active(){return this.phase!=="idle";}
  get behavior(){
    if(["approach","wall-contact","wall","corner","ground-approach"].includes(this.phase))return this.kind==="retreat"?"retreat-climb":"climbing";
    if(this.phase==="ceiling-approach")return "ceiling-stalk";
    if(this.phase==="ceiling-retreat")return "retreat-ceiling";
    if(this.phase==="pounce"||this.phase==="landed")return "pounce";
    if(["fallback","fade","complete"].includes(this.phase))return "retreating";
    return "idle";
  }

  reset(){
    this.phase="idle";this.kind=null;this.elapsed=0;this.route=null;
    this.pounceStartedPending=false;this.pounceLandedPending=false;this.completedPending=false;
    this.wallContactElapsed=0;this.wallContactStart.set(0,0,0);
    this.entity.scale.setScalar(1);
    this.frameNormal.set(0,1,0);this.frameTransportForward.set(0,0,-1);
    this.surfaceFrameInitialized=false;
  }

  abortToGround(targetPosition=null){
    const target=targetPosition?.pos||targetPosition||this.getPlayerPosition();
    let yaw=this.entity.rotation.y;
    if(Number.isFinite(target?.x)&&Number.isFinite(target?.z)){
      const dx=target.x-this.entity.position.x,dz=target.z-this.entity.position.z;
      if(Math.hypot(dx,dz)>.001)yaw=Math.atan2(dx,dz);
    }else{
      const forward=new THREE.Vector3(0,0,1).applyQuaternion(this.entity.quaternion);
      forward.y=0;
      if(forward.lengthSq()>1e-8)yaw=Math.atan2(forward.x,forward.z);
    }
    this.entity.position.y=this.groundY;
    this.entity.rotation.set(0,yaw,0);
    this.entity.scale.setScalar(1);
    this.reset();
  }

  exportState(){
    const vector=point=>({
      x:Number.isFinite(point?.x)?point.x:0,
      y:Number.isFinite(point?.y)?point.y:0,
      z:Number.isFinite(point?.z)?point.z:0,
    });
    return {
      phase:this.phase,
      kind:this.kind,
      elapsed:Number.isFinite(this.elapsed)?Math.max(0,Math.min(60,this.elapsed)):0,
      ceilingY:Number.isFinite(this.ceilingY)?this.ceilingY:9,
      cornerDuration:this.cornerDuration,
      pounceDuration:this.pounceDuration,
      fadeDuration:this.fadeDuration,
      route:this.route?{
        approach:vector(this.route.approach),
        normal:vector(this.route.normal),
        wallPoint:vector(this.route.wallPoint||this.wallSurfacePoint),
        bodyOffset:Number.isFinite(this.route.bodyOffset)?this.route.bodyOffset:this.bodyRadius+.48,
        ceilingY:Number.isFinite(this.route.ceilingY)?this.route.ceilingY:this.ceilingY,
        distance:Number.isFinite(this.route.distance)?this.route.distance:0,
      }:null,
      wallApproach:vector(this.wallApproach),
      wallNormal:vector(this.wallNormal),
      wallContactStart:vector(this.wallContactStart),
      wallContactElapsed:Number.isFinite(this.wallContactElapsed)?Math.max(0,Math.min(this.wallContactDuration,this.wallContactElapsed)):0,
      retreatTarget:vector(this.retreatTarget),
      retreatDirection:vector(this.retreatDirection),
      pounceStart:vector(this.pounceStart),
      pounceTarget:vector(this.pounceTarget),
      fadeStartScale:Number.isFinite(this.fadeStartScale)?this.fadeStartScale:1,
      surfaceFrame:{
        normal:vector(this.frameNormal),
        forward:vector(this.frameTransportForward),
      },
    };
  }

  restoreState(state){
    const normalized=normalizeSpiderSurfaceState(state);
    if(!normalized)return false;
    this.phase=normalized.phase;
    this.kind=normalized.kind;
    this.elapsed=normalized.elapsed;
    this.ceilingY=normalized.ceilingY;
    this.cornerDuration=normalized.cornerDuration;
    this.pounceDuration=normalized.pounceDuration;
    this.fadeDuration=normalized.fadeDuration;
    this.route=normalized.route?{
      approach:new THREE.Vector3(normalized.route.approach.x,normalized.route.approach.y,normalized.route.approach.z),
      normal:new THREE.Vector3(normalized.route.normal.x,normalized.route.normal.y,normalized.route.normal.z),
      wallPoint:normalized.route.wallPoint?new THREE.Vector3(normalized.route.wallPoint.x,normalized.route.wallPoint.y,normalized.route.wallPoint.z):null,
      bodyOffset:normalized.route.bodyOffset,
      ceilingY:normalized.route.ceilingY,
      distance:normalized.route.distance,
    }:null;
    this.wallApproach.set(normalized.wallApproach.x,normalized.wallApproach.y,normalized.wallApproach.z);
    this.wallContactStart.set(normalized.wallContactStart.x,normalized.wallContactStart.y,normalized.wallContactStart.z);
    this.wallContactElapsed=normalized.wallContactElapsed;
    this.wallSurfacePoint.copy(normalized.route?.wallPoint||new THREE.Vector3(normalized.wallApproach.x,normalized.wallApproach.y,normalized.wallApproach.z).addScaledVector(new THREE.Vector3(normalized.wallNormal.x,normalized.wallNormal.y,normalized.wallNormal.z),-(normalized.route?.bodyOffset??(this.bodyRadius+.48))));
    this.wallNormal.set(normalized.wallNormal.x,normalized.wallNormal.y,normalized.wallNormal.z);
    this.retreatTarget.set(normalized.retreatTarget.x,normalized.retreatTarget.y,normalized.retreatTarget.z);
    this.retreatDirection.set(normalized.retreatDirection.x,normalized.retreatDirection.y,normalized.retreatDirection.z);
    this.pounceStart.set(normalized.pounceStart.x,normalized.pounceStart.y,normalized.pounceStart.z);
    this.pounceTarget.set(normalized.pounceTarget.x,normalized.pounceTarget.y,normalized.pounceTarget.z);
    this.fadeStartScale=normalized.fadeStartScale;
    if(normalized.surfaceFrame){
      this.frameNormal.set(normalized.surfaceFrame.normal.x,normalized.surfaceFrame.normal.y,normalized.surfaceFrame.normal.z).normalize();
      this.frameTransportForward.set(normalized.surfaceFrame.forward.x,normalized.surfaceFrame.forward.y,normalized.surfaceFrame.forward.z).normalize();
      this.surfaceFrameInitialized=true;
    }else{
      this.frameNormal.set(0,1,0);this.frameTransportForward.set(0,0,-1);
      this.surfaceFrameInitialized=false;
    }
    this.pounceStartedPending=false;
    this.pounceLandedPending=false;
    this.completedPending=false;
    if(this.active)this.setAnimation(this.phase==="pounce"?"jump":"walk");
    return true;
  }

  _orientation(normal,forward,output=new THREE.Quaternion()){
    const frame=buildSurfaceFrame(
      normal,
      forward,
      this.surfaceFrameInitialized?this.frameTransportForward:null,
      this.surfaceFrameInitialized?this.frameNormal:null,
    );
    if(!frame)return output.identity();
    this.frameRight.set(frame.right.x,frame.right.y,frame.right.z);
    this.frameUp.set(frame.up.x,frame.up.y,frame.up.z);
    this.frameForward.set(frame.forward.x,frame.forward.y,frame.forward.z);
    this.frameNormal.copy(this.frameUp);
    this.frameTransportForward.copy(this.frameForward);
    this.surfaceFrameInitialized=true;
    return output.setFromRotationMatrix(
      this.frameMatrix.makeBasis(this.frameRight,this.frameUp,this.frameForward)
    );
  }

  _applyOrientation(normal,forward,dt,snap=false){
    this.entity.quaternion.slerp(this._orientation(normal,forward),snap?1:1-Math.exp(-7.5*Math.max(0,dt)));
  }

  _findClimbRoute(maxDistance){
    const meshes=this.getWallMeshes().filter(mesh=>mesh?.isMesh&&mesh.visible);
    if(!meshes.length)return null;
    const rayHeights=[.68,1.18,1.72];
    const candidateOffsets=[
      this.bodyRadius+.48,
      this.bodyRadius+.88,
      this.bodyRadius+1.28
    ];
    let best=null;
    this.raycaster.near=.05;
    this.raycaster.far=maxDistance;

    // Probe at several body heights and angles. A single waist-height ray
    // frequently misses the narrow wall segments between streamed room props.
    for(const height of rayHeights){
      this.rayOrigin.copy(this.entity.position);
      this.rayOrigin.y+=height;
      for(let i=0;i<48;i++){
        const angle=i/48*Math.PI*2;
        this.rayDirection.set(Math.cos(angle),0,Math.sin(angle));
        this.raycaster.set(this.rayOrigin,this.rayDirection);
        const hits=this.raycaster.intersectObjects(meshes,false);
        for(const hit of hits){
          if(!hit.face||!hit.object)continue;
          hit.object.updateWorldMatrix?.(true,false);
          this.normalMatrix.getNormalMatrix(hit.object.matrixWorld);
          const normal=hit.face.normal.clone()
            .applyMatrix3(this.normalMatrix).normalize();
          const incidence=-normal.dot(this.rayDirection);
          if(Math.abs(normal.y)>.22||incidence<.35)continue;

          const bounds=new THREE.Box3().setFromObject(hit.object);
          const ceilingY=bounds.max.y;
          if(!Number.isFinite(ceilingY)||ceilingY<3.45||ceilingY>10.5)continue;
          if(hit.point.y<.25||hit.point.y>ceilingY-.35)continue;

          for(const offset of candidateOffsets){
            const approach=hit.point.clone().addScaledVector(normal,offset);
            approach.y=this.groundY;
            if(this.isBlocked(approach.x,approach.z))continue;
            const distance=Math.hypot(
              approach.x-this.entity.position.x,
              approach.z-this.entity.position.z
            );
            if(distance>maxDistance)continue;
            if(!best||distance<best.distance){
              best={approach,normal,wallPoint:hit.point.clone(),bodyOffset:offset,ceilingY,distance};
            }
            break;
          }
        }
      }
    }
    return best;
  }
  startAmbush(){
    if(this.active)return false;
    // Search a wider area with denser angular coverage. If no wall is actually
    // found, leave the hunter in its normal chase instead of pretending to
    // begin a climb by switching into a floor-level pursuit.
    const route=this._findClimbRoute(24);
    if(!route){
      this.kind=null;
      this.route=null;
      this.phase="idle";
      this.elapsed=0;
      return false;
    }
    this._startRoute(route,"ambush");
    return true;
  }

  startRetreat(targetPosition=null){
    if(this.active)return false;
    const route=this._findClimbRoute(15);
    this.kind="retreat";this.elapsed=0;this.entity.scale.setScalar(1);
    const player=targetPosition?.pos||targetPosition||this.getPlayerPosition();
    this.retreatDirection.set(this.entity.position.x-player.x,0,this.entity.position.z-player.z);
    if(this.retreatDirection.lengthSq()<1e-4)this.retreatDirection.set(Math.cos(this.entity.rotation.y),0,Math.sin(this.entity.rotation.y));
    this.retreatDirection.normalize();
    if(!route){
      this.phase="fallback";
      this.retreatTarget.copy(this.entity.position).addScaledVector(this.retreatDirection,9);
      this.retreatTarget.y=this.groundY;this.setAnimation("walk");return true;
    }
    this._startRoute(route,"retreat");
    return true;
  }

  _startRoute(route,kind){
    this.kind=kind;this.route=route;this.ceilingY=route.ceilingY;
    this.wallNormal.copy(route.normal);this.wallApproach.copy(route.approach);
    this.wallSurfacePoint.copy(route.wallPoint||route.approach.clone().addScaledVector(route.normal,-(route.bodyOffset??(this.bodyRadius+.48))));
    this.elapsed=0;this.wallContactElapsed=0;this.phase="approach";this.entity.scale.setScalar(1);this.setAnimation("walk");
  }

  _beginCorner(){
    this._orientation(this.wallNormal,new THREE.Vector3(0,1,0),this.wallQuaternion);
    const target=this.getPlayerPosition();
    const ceilingForward=new THREE.Vector3(target.x-this.entity.position.x,0,target.z-this.entity.position.z);
    if(this.kind==="retreat")ceilingForward.copy(this.retreatDirection);
    this._orientation(this.down,ceilingForward,this.ceilingQuaternion);
    this.elapsed=0;this.phase="corner";
  }

  _beginCeilingMovement(){
    this.entity.position.y=this.ceilingY-.08;this.entity.quaternion.copy(this.ceilingQuaternion);
    if(this.kind==="ambush")this.phase="ceiling-approach";
    else{
      this.retreatTarget.copy(this.entity.position).addScaledVector(this.retreatDirection,14);
      this.retreatTarget.y=this.ceilingY-.08;this.phase="ceiling-retreat";
    }
    this.elapsed=0;this.setAnimation("walk");
  }

  _beginPounce(player){
    // Ground locomotion lowers the body slightly while the legs are stepping.
    // Return to the controller's floor height before capturing a ground takeoff,
    // but leave ceiling-origin pounces at their current surface height.
    if(this.entity.position.y<this.groundY+1.0)this.entity.position.y=this.groundY;
    this.pounceStart.copy(this.entity.position);
    this.pounceTarget.set(player.pos.x,this.groundY,player.pos.z);
    this.elapsed=0;this.phase="pounce";this.pounceStartedPending=true;
    const forward=this.pounceTarget.clone().sub(this.pounceStart);forward.y=0;
    this._orientation(this.down,forward,this.ceilingQuaternion);
    this._orientation(this.up,forward,this.floorQuaternion);
    this.setAnimation("jump");
  }

  completePounce(){
    this.entity.position.copy(this.pounceTarget);this.entity.position.y=this.groundY;
    const heading=Math.atan2(this.pounceTarget.x-this.pounceStart.x,this.pounceTarget.z-this.pounceStart.z);
    this.entity.quaternion.identity();this.entity.rotation.set(0,heading,0);
    this.phase="idle";this.kind=null;this.elapsed=0;this.route=null;
    this.pounceStartedPending=false;this.pounceLandedPending=false;this.entity.scale.setScalar(1);
  }

  _beginFade(){
    this.phase="fade";this.elapsed=0;this.fadeStartScale=this.entity.scale.x||1;this.setAnimation("walk");
  }

  _tickFade(){
    const t=THREE.MathUtils.clamp(this.elapsed/this.fadeDuration,0,1);
    this.entity.scale.setScalar(Math.max(.015,this.fadeStartScale*(1-t)));
    if(t>=1){this.phase="complete";this.completedPending=true;}
  }

  update(dt,player){
    const events={pounceStarted:false,pounceLanded:false,completed:false,failed:false,behavior:this.behavior};
    if(!this.active)return events;
    const step=THREE.MathUtils.clamp(Number(dt)||0,0,.05);
    this.elapsed+=step;

    if(this.phase==="ground-approach"){
      const target=player.pos;
      this.forward.set(target.x-this.entity.position.x,0,target.z-this.entity.position.z);
      const distance=Math.hypot(this.forward.x,this.forward.z);
      if(distance<5.2){
        this._beginPounce(player);
      }else if(this.elapsed>12){
        this.phase="idle";
        // Keep kind=ambush until the main controller consumes failed.
        this.route=null;
        events.failed=true;
      }else{
        this.moveOnPlane(step,target.x,target.z,3.1);
        this.forward.set(target.x-this.entity.position.x,0,target.z-this.entity.position.z);
        this._applyOrientation(this.up,this.forward,step);
      }
    }else if(this.phase==="approach"){
      const dx=this.wallApproach.x-this.entity.position.x,dz=this.wallApproach.z-this.entity.position.z;
      this.moveOnPlane(step,this.wallApproach.x,this.wallApproach.z,3.0);
      this._applyOrientation(this.up,new THREE.Vector3(dx,0,dz),step);
      const remaining=Math.hypot(this.wallApproach.x-this.entity.position.x,this.wallApproach.z-this.entity.position.z);
      if(remaining<.82){
        // Move from the collision-safe approach radius into leg-contact range
        // over several frames instead of teleporting the body through the wall.
        this.wallContactStart.copy(this.entity.position);
        this.wallApproach.set(
          this.wallSurfacePoint.x+this.wallNormal.x*this.wallBodyClearance,
          this.entity.position.y,
          this.wallSurfacePoint.z+this.wallNormal.z*this.wallBodyClearance
        );
        this.wallContactElapsed=0;
        this.phase="wall-contact";this.elapsed=0;
      }
      else if(this.elapsed>12){
        if(this.kind==="retreat")this._beginFade();
        else{this.phase="idle";events.failed=true;}
      }
    }else if(this.phase==="wall-contact"){
      this.wallContactElapsed=Math.min(this.wallContactDuration,this.wallContactElapsed+step);
      const t=THREE.MathUtils.clamp(this.wallContactElapsed/this.wallContactDuration,0,1);
      const eased=t*t*(3-2*t);
      this.entity.position.lerpVectors(this.wallContactStart,this.wallApproach,eased);
      this._applyOrientation(this.wallNormal,this.up,step);
      if(t>=1){
        this.entity.position.copy(this.wallApproach);
        this._applyOrientation(this.wallNormal,this.up,step,true);
        this.phase="wall";this.elapsed=0;
      }
    }else if(this.phase==="wall"){
      // Pursuit-integrated climb: the body keeps sliding horizontally toward
      // the player along the wall surface while it ascends, instead of being
      // pinned to a fixed point. The wall gait carries the feet onto the
      // moving contact plane, so the climb reads as continuous movement.
      const wallTarget=this.getPlayerPosition();
      this.wallPursuitDir.set(
        wallTarget.x-this.entity.position.x,0,wallTarget.z-this.entity.position.z
      );
      this.wallPursuitDir.addScaledVector(
        this.wallNormal,-this.wallPursuitDir.dot(this.wallNormal)
      );
      if(this.wallPursuitDir.lengthSq()>1e-6){
        this.wallPursuitDir.normalize();
        this.entity.position.addScaledVector(
          this.wallPursuitDir,step*this.wallPursuitSpeed
        );
      }
      // A deliberate climb gives the eight feet time to replant between steps.
      this.entity.position.y=Math.min(this.ceilingY-.08,this.entity.position.y+step*this.wallClimbSpeed);
      this._applyOrientation(this.wallNormal,this.up,step);
      if(this.entity.position.y>=this.ceilingY-.1)this._beginCorner();
    }else if(this.phase==="corner"){
      const t=THREE.MathUtils.clamp(this.elapsed/this.cornerDuration,0,1),eased=t*t*(3-2*t);
      this.entity.position.y=this.ceilingY-.08;
      // The wall-to-ceiling rotation stays part of the pursuit: keep closing
      // on the player horizontally while the body turns onto the ceiling.
      const cornerTarget=this.getPlayerPosition();
      this.wallPursuitDir.set(
        cornerTarget.x-this.entity.position.x,0,cornerTarget.z-this.entity.position.z
      );
      if(this.wallPursuitDir.lengthSq()>1e-6){
        this.wallPursuitDir.normalize();
        this.entity.position.addScaledVector(
          this.wallPursuitDir,step*this.wallPursuitSpeed
        );
      }
      this.entity.quaternion.copy(this.wallQuaternion).slerp(this.ceilingQuaternion,eased);
      if(t>=1)this._beginCeilingMovement();
    }else if(this.phase==="ceiling-approach"){
      const target=player.pos;
      this.moveOnPlane(step,target.x,target.z,2.55);
      this.forward.set(target.x-this.entity.position.x,0,target.z-this.entity.position.z);
      this._applyOrientation(this.down,this.forward,step);
      if(Math.hypot(this.forward.x,this.forward.z)<2.55)this._beginPounce(player);
      else if(this.elapsed>18){this.phase="idle";events.failed=true;}
    }else if(this.phase==="ceiling-retreat"){
      this.moveOnPlane(step,this.retreatTarget.x,this.retreatTarget.z,2.65);
      this.forward.set(this.retreatTarget.x-this.entity.position.x,0,this.retreatTarget.z-this.entity.position.z);
      this._applyOrientation(this.down,this.forward,step);
      const distance=Math.hypot(this.forward.x,this.forward.z);
      if(distance<1){
        if(this.canPlayerSee()&&this.elapsed<18)this.retreatTarget.addScaledVector(this.retreatDirection,7);
        else this._beginFade();
      }else if(this.elapsed>22)this._beginFade();
    }else if(this.phase==="pounce"){
      const t=THREE.MathUtils.clamp(this.elapsed/this.pounceDuration,0,1),eased=t*t*(3-2*t);
      this.entity.position.lerpVectors(this.pounceStart,this.pounceTarget,eased);
      this.entity.position.y+=Math.sin(Math.PI*t)*.55;
      this.entity.quaternion.copy(this.ceilingQuaternion).slerp(this.floorQuaternion,eased);
      if(t>=1){this.entity.position.copy(this.pounceTarget);this.phase="landed";this.elapsed=0;this.pounceLandedPending=true;}
    }else if(this.phase==="fallback"){
      this.moveOnPlane(step,this.retreatTarget.x,this.retreatTarget.z,2.4);
      this.forward.set(this.retreatTarget.x-this.entity.position.x,0,this.retreatTarget.z-this.entity.position.z);
      this._applyOrientation(this.up,this.forward,step);
      if(Math.hypot(this.forward.x,this.forward.z)<1.2||this.elapsed>6)this._beginFade();
    }else if(this.phase==="fade")this._tickFade();
    else if(this.phase==="complete")events.completed=true;

    if(this.pounceStartedPending){events.pounceStarted=true;this.pounceStartedPending=false;}
    if(this.pounceLandedPending){events.pounceLanded=true;this.pounceLandedPending=false;}
    if(this.completedPending){events.completed=true;this.completedPending=false;}
    events.behavior=this.behavior;
    return events;
  }
}
