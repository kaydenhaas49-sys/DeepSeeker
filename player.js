// player.js — pointer lock, WASD+SHIFT movement, collision, head bob / FOV kick.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { EYE, WALL_H } from "./world.js?v=20261101-darker-env";
import { createHazmatCharacter, createFirstPersonArms } from "./character.js?v=20261220-player-scale-fix";

const WALK_SPEED = 4; // m/s
const RUN_SPEED = 8; // m/s
const CROUCH_SPEED = 2.2; // m/s
const PLAYER_RADIUS = 0.30; // m — tighter collision so visible walls don't feel surrounded by invisible padding
const MOUSE_SENS = 0.0022;
const ACCEL = 12; // velocity smoothing (per second)
const PITCH_LIMIT = Math.PI / 2 - 0.01;


function makeLocalFirstPersonFlashlight(group){
  // A standalone field torch with the proportions and finish of the Aircad
  // DeepSeeker flashlight: anodized barrel, ribbed grip, brass collars,
  // amber switch, recessed optic and a compact lanyard eye.
  const flashlight=new THREE.Group();
  flashlight.name="LocalFirstPersonFlashlight";
  flashlight.position.set(.245,-.345,-.68);
  flashlight.rotation.set(
    THREE.MathUtils.degToRad(-3),
    THREE.MathUtils.degToRad(4),
    THREE.MathUtils.degToRad(-1)
  );
  group.add(flashlight);

  const viewMaterial={
    side:THREE.DoubleSide,
    depthTest:false,
    depthWrite:false
  };
  const metal=new THREE.MeshStandardMaterial({
    color:0x192126, roughness:.34, metalness:.84, ...viewMaterial
  });
  const darkMetal=new THREE.MeshStandardMaterial({
    color:0x101619, roughness:.48, metalness:.72, ...viewMaterial
  });
  const brass=new THREE.MeshStandardMaterial({
    color:0xc18a40, roughness:.31, metalness:.76, ...viewMaterial
  });
  const rubber=new THREE.MeshStandardMaterial({
    color:0x101416, roughness:.84, metalness:.04, ...viewMaterial
  });
  const amber=new THREE.MeshStandardMaterial({
    color:0xd15a1d, roughness:.34, metalness:.45, ...viewMaterial
  });
  const lensMaterial=new THREE.MeshStandardMaterial({
    color:0x777f77, emissive:0x000000, emissiveIntensity:0,
    roughness:.2, metalness:.08, ...viewMaterial
  });
  const emitterMaterial=new THREE.MeshStandardMaterial({
    color:0xe9dfbd, emissive:0x69552e, emissiveIntensity:.12,
    roughness:.24, metalness:.24, ...viewMaterial
  });

  const addPart=(geometry,material,name,renderOrder=2010)=>{
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=name;
    mesh.renderOrder=renderOrder;
    mesh.frustumCulled=false;
    mesh.castShadow=false;
    mesh.receiveShadow=false;
    flashlight.add(mesh);
    return mesh;
  };
  const addAxialCylinder=(radiusTop,radiusBottom,length,material,name,z)=>{
    const mesh=addPart(
      new THREE.CylinderGeometry(radiusTop,radiusBottom,length,32,1),
      material,name
    );
    mesh.rotation.x=Math.PI/2;
    mesh.position.z=z;
    return mesh;
  };
  const addGripRing=(radius,tube,z,index)=>{
    const ring=addPart(
      new THREE.TorusGeometry(radius,tube,8,32),
      rubber,
      "FlashlightGripRib"+index
    );
    ring.position.z=z;
    return ring;
  };
  const addBrassRing=(radius,tube,z,name)=>{
    const ring=addPart(
      new THREE.TorusGeometry(radius,tube,10,36),
      brass,name
    );
    ring.position.z=z;
    return ring;
  };

  // Main barrel runs along the camera-local -Z viewing axis.
  addAxialCylinder(.026,.026,.255,metal,"LocalFlashlightBody",0);
  addAxialCylinder(.028,.027,.027,darkMetal,"LocalFlashlightTailCap",.139);
  addBrassRing(.027,.0018,.126,"FlashlightTailAccent");
  addBrassRing(.026,.0016,.104,"FlashlightRearWitnessRing");

  // Eight narrow rubber rings make the hand grip readable at a glance.
  [-.085,-.060,-.035,-.010,.015,.040,.065,.090].forEach((z,index)=>{
    addGripRing(.0265,.00125,z,index);
  });

  // Stepped, widened head with cooling fins and a bright brass optic bezel.
  addAxialCylinder(.032,.026,.055,metal,"LocalFlashlightHead",-.151);
  addAxialCylinder(.035,.032,.012,darkMetal,"FlashlightOpticSeat",-.184);
  [-.135,-.151,-.167].forEach((z,index)=>{
    const fin=addPart(
      new THREE.TorusGeometry(.0345,.0013,8,36),
      darkMetal,
      "FlashlightCoolingFin"+index
    );
    fin.position.z=z;
  });
  addBrassRing(.0355,.0032,-.187,"LocalFlashlightBrassBezel");
  const lens=addAxialCylinder(.0325,.0325,.006,lensMaterial,"FlashlightLens",-.190);
  addAxialCylinder(.014,.014,.002,emitterMaterial,"FlashlightLEDCore",-.194);
  addAxialCylinder(.006,.006,.001,brass,"FlashlightLEDCap",-.196);

  // Amber power switch, recessed into the upper side of the barrel.
  const switchBase=addPart(
    new RoundedBoxGeometry(.026,.010,.032,3,.003),
    darkMetal,
    "FlashlightSwitchBase"
  );
  switchBase.position.set(0,.028,.038);
  const powerSwitch=addPart(
    new RoundedBoxGeometry(.017,.006,.021,3,.002),
    amber,
    "FlashlightPowerSwitch"
  );
  powerSwitch.position.set(0,.036,.038);

  // A low-profile side clip and a small tail eye finish the silhouette.
  const clip=addPart(
    new RoundedBoxGeometry(.012,.0035,.092,3,.0015),
    darkMetal,
    "FlashlightPocketClip"
  );
  clip.position.set(.027,.006,.055);
  const lanyardMount=addPart(
    new RoundedBoxGeometry(.022,.014,.018,3,.003),
    brass,
    "FlashlightLanyardMount"
  );
  lanyardMount.position.set(0,0,.153);
  const lanyard=addPart(
    new THREE.TorusGeometry(.014,.002,8,28),
    brass,
    "FlashlightLanyardEye"
  );
  lanyard.position.set(0,0,.171);

  // A thin identification stripe sits on the barrel without adding clutter.
  const indexStripe=addPart(
    new THREE.BoxGeometry(.002,.0018,.038),
    brass,
    "FlashlightIndexStripe"
  );
  indexStripe.position.set(-.0265,.004,.005);

  flashlight.userData.isDeepSeekerFieldFlashlight=true;
  flashlight.userData.emitter=flashlight.getObjectByName("FlashlightLEDCore");
  return {lens,flashlight};
}

export class Player {
  constructor(camera, domElement, world) {
    this.camera = camera;
    this.dom = domElement;
    this.world = world;

    // Spawn at the center of chunk (0,0), which is kept clear of walls.
    this.pos = new THREE.Vector3(32, EYE, 32);
    this.yaw = 0;
    this.pitch = 0;
    this.vel = new THREE.Vector3();
    this.keys = new Set();
    this.locked = false;
    this.inputEnabled = false;
    this.eyeHeightOffset = 0;
    this.movementFrozen = false;
    this.bobPhase = 0;
    this.bobOffset = 0;
    this.fov = 70;
    this.crouched = false;
    this.stamina = 100;
    this.lastLookInputAt = 0;
    this.stepDistance = 0;
    this.onStep = null;
    this.jumpY = 0;
    this.jumpVelocity = 0;
    this.extraCollisionBoxes = [];
    this.extraCollisionTests = [];
    this.sliding = false;
    this.slideTimer = 0;
    this.slideDistance = 0;
    this.landingKick = 0;
    this.breathTimer = 0;
    this.onBreath = null;
    this.onLand = null;
    this.onSlide = null;
    this.ignoreWorldCollision = false;
    this.adminFlyMode = false;

    this.characterModel = null;
    this.characterMixer = null;
    this.characterFlashlight = null;
    this.characterFlashlightLens = null;
    this.characterLoaded = false;

    camera.rotation.order = "YXZ";
    this.setupHands();

    this.onKeyDown = (e) => {
      const adminOverlay=document.getElementById("adminOverlay");
      if(adminOverlay?.classList.contains("open")) return;

      const target=e.target;
      const typingTarget=
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable ||
        target?.closest?.('input, textarea, [contenteditable="true"]');

      if(typingTarget) return;
      if(this.movementFrozen){
        this.keys.clear();
        if(e.code.startsWith("Arrow") || /^Key[WASD]$/.test(e.code) || e.code==="Space"){
          e.preventDefault();
        }
        return;
      }

      if (
        e.code.startsWith("Arrow") ||
        e.code === "KeyW" ||
        e.code === "KeyA" ||
        e.code === "KeyS" ||
        e.code === "KeyD" ||
        e.code === "ControlLeft" ||
        e.code === "ControlRight" ||
        (e.code === "Space" && this.adminFlyMode)
      ) {
        e.preventDefault();
      }
      if(e.repeat && (e.code === "ControlLeft" || e.code === "ControlRight" || e.code === "Space")) return;
      if((e.code === "ControlLeft" || e.code === "ControlRight") && this.movementActive && !this.adminFlyMode){
        if(!this.sliding && this.isRunning && Math.hypot(this.vel.x,this.vel.z)>3.0){
          this.sliding=true;
          this.slideTimer=.62;
          this.crouched=true;
          this.slideDistance=0;
          if(this.onSlide) this.onSlide();
        }else{
          this.crouched = !this.crouched;
        }
      }
      this.keys.add(e.code);
    };
    this.onKeyUp = (e) => {
      if(document.getElementById("adminOverlay")?.classList.contains("open")){
        this.keys.clear();
        return;
      }
      if(
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target?.isContentEditable ||
        e.target?.closest?.('input, textarea, [contenteditable="true"]')
      ) return;
      this.keys.delete(e.code);
    };
    this.onMouseMove = (e) => {
      if (!this.locked || this.movementFrozen) return;
      this.lastLookInputAt = performance.now();
      this.yaw -= e.movementX * MOUSE_SENS;
      this.pitch -= e.movementY * MOUSE_SENS;
      this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch));
    };
    this.onLockChange = () => {
      this.locked = document.pointerLockElement === this.dom;
      if (!this.locked) this.keys.clear();
    };
    this.onBlur = () => this.keys.clear();
  }

  setupHands() {
    // Retain the historical property name because main.js toggles this
    // camera-local container, but its only visible child is the flashlight.
    this.hands = new THREE.Group();
    this.hands.name = "PlayerFirstPersonHands";
    this.hands.visible = true;
    this.hands.renderOrder = 2999;
    this.camera.add(this.hands);

    const viewmodel=makeLocalFirstPersonFlashlight(this.hands);
    this.proceduralArmFlashlightLens=viewmodel.lens;
    this.proceduralArmFlashlight=viewmodel.flashlight;
    this.standaloneFlashlightViewmodel=viewmodel.flashlight;
    this.proceduralHands=null;
    this.firstPersonArmViewmodel=null;
    this.firstPersonArmsDesiredVisible=true;
    this.armViewmodelBasePosition=null;
    this.armViewmodelBaseRotation=null;
    this.armSwayPhase=0;
    this.flashlightVisualOn=true;
    this.onFlashlightMountChanged=null;

    this.characterModel = null;
    this.characterMixer = null;
    this.characterFlashlight = null;
    this.characterLoaded = false;
    this.characterLoadFailed = false;

    this.worldAvatar = new THREE.Group();
    this.worldAvatar.name = "LocalHazmatAvatar";
    this.worldAvatar.visible = false;

    const worldRoot = this.camera.parent || this.camera;
    worldRoot.add(this.worldAvatar);

    // Defer the 16+ MB player GLB until gameplay actually starts so the
    // title screen doesn't wait for its network/decode/clone work.
    this.characterReadyPromise=null;
  }

  ensureCharacterLoaded(){
    if(this.characterLoaded) return Promise.resolve(true);
    if(this.characterReadyPromise) return this.characterReadyPromise;

    this.characterLoadFailed=false;
    this.characterReadyPromise=this.loadCharacterModel();
    return this.characterReadyPromise;
  }

  async loadCharacterModel() {
    try{
      const character = await createHazmatCharacter();

      this.characterModel = character.model;
      this.characterMixer = character.mixer;
      this.characterFlashlight = character.flashlight;
      if(this.characterFlashlight) this.characterFlashlight.visible=false;
      this.characterFlashlightLens =
        character.flashlight?.getObjectByName("FlashlightLens") || null;

      // Use the actual skinned Hazmat sleeves and gloves in first person.
      // The fallback torch stays available if the source rig has no arm mesh.
      this.hands.visible=true;
      this.hands.renderOrder=2999;
      this.proceduralArmFlashlight.visible=true;
      if(this.characterFlashlight) this.characterFlashlight.visible=false;

      try{
        const armViewmodel=createFirstPersonArms(character.model);
        const heldTorch=armViewmodel?.getObjectByName("HeldFlashlight");
        const armMeshCount=armViewmodel?.userData?.extractedArmMeshCount||0;
        if(armViewmodel && armMeshCount>0 && heldTorch){
          this.firstPersonArmViewmodel=armViewmodel;
          armViewmodel.visible=this.firstPersonArmsDesiredVisible;
          this.hands.add(armViewmodel);
          this.armViewmodelBasePosition=armViewmodel.position.clone();
          this.armViewmodelBaseRotation=armViewmodel.rotation.clone();
          // Keep the known-good camera-local flashlight model visible. The
          // skeleton clone's wrist-mounted copy is hidden to avoid a broken
          // duplicate or an incorrectly scaled beam mount.
          heldTorch.visible=false;
          this.standaloneFlashlightViewmodel.visible=true;
          this.proceduralArmFlashlight=this.standaloneFlashlightViewmodel;
          this.proceduralArmFlashlightLens=
            this.standaloneFlashlightViewmodel.getObjectByName("FlashlightLens")
            ||this.proceduralArmFlashlightLens;
          console.info("[DeepSeeker] first-person Hazmat hands installed",{
            armMeshes:armMeshCount,
            armTriangles:armViewmodel.userData.extractedArmTriangleCount||0
          });
        }else{
          console.warn("[DeepSeeker] first-person arm mesh unavailable; using standalone flashlight");
        }
      }catch(armError){
        console.warn("[DeepSeeker] first-person arms could not be built; using standalone flashlight",armError);
      }

      this.setFlashlightVisual(this.flashlightVisualOn);
      this.worldAvatar.add(character.model);
      this.characterLoaded = true;
      this.characterLoadFailed = false;

      console.log("[DeepSeeker] local hazmat avatar ready");
      return true;
    }catch(error){
      this.characterLoadFailed = true;
      // The camera-local flashlight is independent of this optional body asset,
      // so model failure must not hide the hands or flashlight.
      this.hands.visible=true;
      console.error("[DeepSeeker] local hazmat avatar failed:",error);
      return false;
    }
  }

  setFlashlightVisual(on){
    this.flashlightVisualOn=Boolean(on);
    const updateLens=(lens)=>{
      if(!lens?.material) return;
      lens.material.emissive.set(0x000000);
      lens.material.emissiveIntensity=0;
      lens.material.color.set(on ? 0x696653 : 0x37392f);
    };

    updateLens(this.characterFlashlightLens);
    updateLens(this.proceduralArmFlashlightLens);

    const emitter=this.proceduralArmFlashlight?.userData?.emitter;
    if(emitter?.material){
      emitter.material.emissive.set(on?0x9b7b42:0x000000);
      emitter.material.emissiveIntensity=on ? 0.42 : 0;
    }

    // The hidden world-space rig never supplies first-person rendering.
    if(this.characterFlashlight) this.characterFlashlight.visible=false;
  }

  attach() {
    document.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("keyup", this.onKeyUp);
    document.addEventListener("mousemove", this.onMouseMove);
    document.addEventListener("pointerlockchange", this.onLockChange);
    window.addEventListener("blur", this.onBlur);
  }

  detach() {
    document.removeEventListener("keydown", this.onKeyDown);
    document.removeEventListener("keyup", this.onKeyUp);
    document.removeEventListener("mousemove", this.onMouseMove);
    document.removeEventListener("pointerlockchange", this.onLockChange);
    window.removeEventListener("blur", this.onBlur);
  }

  lock() {
    try {
      const p = this.dom.requestPointerLock();
      if (p && p.catch) p.catch(() => {}); // some browsers reject without gesture
    } catch {
      /* pointer lock unavailable — overlay stays up */
    }
  }

  get wantsToRun() {
    return this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
  }

  get movementActive() {
    return !this.movementFrozen && (this.locked || this.inputEnabled);
  }

  get isRunning() {
    return this.movementActive && !this.crouched && this.wantsToRun && this.stamina > 1;
  }

  update(dt) {
    if(this.movementFrozen){
      this.keys.clear();
      this.vel.set(0,0,0);
      this.jumpY=0;
      this.jumpVelocity=0;
      this.sliding=false;
      this.slideTimer=0;
    }

    // Keyboard movement can continue when pointer lock is unavailable, but
    // main.js disables input while menus, controls, and other overlays
    // are active.
    const k = this.keys;
    const active = this.movementActive;
    const f = active
      ? (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) -
          (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0)
      : 0;
    const s = active
      ? (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) -
          (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0)
      : 0;
    const running = active && this.isRunning && !this.sliding;
    let speed = this.adminFlyMode ? 14 : this.crouched ? CROUCH_SPEED : running ? RUN_SPEED : WALK_SPEED;

    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    let dx = fx * f + rx * s;
    let dz = fz * f + rz * s;
    const len = Math.hypot(dx, dz);
    if (len > 0) {
      dx /= len;
      dz /= len;
    }

    // --- velocity smoothing (frame-rate independent) ---
    const kSm = 1 - Math.exp(-ACCEL * dt);
    if(this.sliding){
      this.slideTimer=Math.max(0,this.slideTimer-dt);
      this.slideDistance+=Math.hypot(this.vel.x,this.vel.z)*dt;
      const slideFriction=Math.exp(-2.15*dt);
      this.vel.x*=slideFriction;
      this.vel.z*=slideFriction;
      if(this.slideTimer<=0 || Math.hypot(this.vel.x,this.vel.z)<1.0){
        this.sliding=false;
      }
    }else{
      this.vel.x += (dx * speed - this.vel.x) * kSm;
      this.vel.z += (dz * speed - this.vel.z) * kSm;
    }

    // --- move with candidate-position collision ---
    // Calculate the whole next position first. The player is only moved to a
    // position that is actually clear, which prevents snapping/teleporting.
    const oldX = this.pos.x;
    const oldZ = this.pos.z;
    const stepX = this.vel.x * dt;
    const stepZ = this.vel.z * dt;
    const nextX = oldX + stepX;
    const nextZ = oldZ + stepZ;

    if (!this.isWallBlocked(nextX, nextZ)) {
      this.pos.x = nextX;
      this.pos.z = nextZ;
    } else {
      // Preserve smooth wall sliding: test each axis independently from the
      // original position instead of correcting the player into a new spot.
      const canX = !this.isWallBlocked(nextX, oldZ);
      const canZ = !this.isWallBlocked(oldX, nextZ);

      if (canX) this.pos.x = nextX;
      else this.vel.x = 0;

      if (canZ) this.pos.z = nextZ;
      else this.vel.z = 0;
    }

    // --- head bob + FOV kick ---
    const hSpeed = Math.hypot(this.vel.x, this.vel.z);

    if(running && hSpeed > 0.5) {
      this.stamina = Math.max(0, this.stamina - 18 * dt);
    } else if(this.sliding) {
      this.stamina = Math.max(0, this.stamina - 5 * dt);
    } else {
      this.stamina = Math.min(100, this.stamina + (this.crouched ? 7 : 10) * dt);
    }

    if(hSpeed > 0.45) {
      this.stepDistance += hSpeed * dt;
      const stride = this.crouched ? 2.0 : running ? 2.15 : 2.45;
      if(this.stepDistance >= stride) {
        this.stepDistance -= stride;
        if(this.onStep) this.onStep({running,crouched:this.crouched,intensity:Math.min(1,hSpeed/RUN_SPEED)});
      }
    }
    if (hSpeed > 0.5) this.bobPhase += dt * hSpeed * 1.8;
    const bobTarget =
      Math.sin(this.bobPhase) * (this.crouched ? 0.025 : 0.05) * Math.min(1, hSpeed / WALK_SPEED);
    this.bobOffset += (bobTarget - this.bobOffset) * (1 - Math.exp(-10 * dt));

    const targetFov = running && hSpeed > 1 ? 74 : this.crouched ? 67 : 70;
    this.fov += (targetFov - this.fov) * (1 - Math.exp(-8 * dt));
    if (Math.abs(this.fov - this.camera.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }

    // --- camera ---
    const targetEye = (this.crouched ? 1.12 : EYE) +
      (Number.isFinite(this.eyeHeightOffset) ? this.eyeHeightOffset : 0);
    const wasAirborne = this.jumpY > 0.001;
    this.breathTimer=Math.max(0,this.breathTimer-dt);
    this.landingKick=Math.max(0,this.landingKick-dt*.75);

    if(running && this.stamina<48 && this.breathTimer<=0){
      this.breathTimer=this.stamina<18 ? .72 : 1.18;
      if(this.onBreath) this.onBreath(Math.min(1,(48-this.stamina)/30));
    }

    if(this.adminFlyMode){
      // Free flight is relative to the camera pitch instead of being a vertical-only elevator.
      // Space/Control still give direct altitude control, while W/S follow where the view points.
      const vertical=(k.has("Space")?1:0)-((k.has("ControlLeft")||k.has("ControlRight"))?1:0);
      const forwardLift=f*Math.sin(this.pitch);
      this.jumpY=THREE.MathUtils.clamp(this.jumpY+(vertical+forwardLift)*speed*dt,0,120);
      this.jumpVelocity=0;
    }else{
      // Normal play is grounded; jumping has been removed. Space remains
      // available for vertical movement in admin free-flight mode only.
      this.jumpY=0;
      this.jumpVelocity=0;
    }

    // Keep pos.y at its long-standing eye-height baseline: gameplay systems
    // such as spider scare/look logic rely on it.
    const currentEye=this.camera.position.y-this.bobOffset;
    const eye=currentEye+(targetEye-currentEye)*(1-Math.exp(-12*dt));
    this.camera.position.set(
      this.pos.x,
      eye+this.bobOffset+this.jumpY-this.landingKick,
      this.pos.z
    );
    this.camera.rotation.set(this.pitch, this.yaw, 0);

    if(
      this.firstPersonArmViewmodel &&
      this.armViewmodelBasePosition &&
      this.armViewmodelBaseRotation
    ){
      const motion=THREE.MathUtils.clamp(hSpeed/RUN_SPEED,0,1);
      const lateralVelocity=this.vel.x*Math.cos(this.yaw)-this.vel.z*Math.sin(this.yaw);
      this.armSwayPhase+=dt*(2.8+hSpeed*1.55);
      const phase=this.armSwayPhase;
      const breath=Math.sin(phase*.34);
      const stride=Math.sin(phase);
      const base=this.armViewmodelBasePosition;
      const baseRotation=this.armViewmodelBaseRotation;

      this.firstPersonArmViewmodel.position.set(
        base.x+breath*.0015+Math.sin(phase*.5)*.0035*motion,
        base.y+this.bobOffset*.32+(1-Math.cos(phase))*.0025*motion,
        base.z+Math.cos(phase)*.005*motion
      );
      this.firstPersonArmViewmodel.rotation.set(
        baseRotation.x+breath*.0015+stride*.0055*motion,
        baseRotation.y+Math.sin(phase*.5)*.004*motion,
        baseRotation.z+
          THREE.MathUtils.clamp(lateralVelocity/RUN_SPEED,-1,1)*.012+
          stride*.005*motion
      );
    }

    if(this.characterMixer) {
      this.characterMixer.update(dt);
    }

    if(this.worldAvatar && this.characterLoaded){
      this.worldAvatar.position.set(
        this.pos.x,
        0,
        this.pos.z
      );
      this.worldAvatar.rotation.y=this.yaw + Math.PI;
      this.worldAvatar.visible=false;
    }

    // Keep the first-person arm rig camera-local and always available while
    // the player is in normal gameplay.
    if(this.hands){
      this.hands.visible=true;
    }
  }

  // Exact circle-vs-thin-wall test at a proposed player position.
  isWallBlocked(x, z) {
    const r = PLAYER_RADIUS;

    if (!this.ignoreWorldCollision) {
      const walls = this.world.getNearbyWallBounds(x, z, r + 1.0);
      for (const wall of walls) {
        const nx = Math.max(wall.minX, Math.min(x, wall.maxX));
        const nz = Math.max(wall.minZ, Math.min(z, wall.maxZ));
        const dx = x - nx;
        const dz = z - nz;
        if (dx * dx + dz * dz < r * r) return true;
      }
    }

    for (const box of this.extraCollisionBoxes) {
      // House wall proxies are deliberate, lightweight world-space AABBs.
      // Keep collision logic simple and deterministic; angled/furniture meshes
      // are excluded when the proxies are built.
      const nx = Math.max(box.minX, Math.min(x, box.maxX));
      const nz = Math.max(box.minZ, Math.min(z, box.maxZ));
      const dx = x - nx;
      const dz = z - nz;
      if (dx * dx + dz * dz < r * r) return true;
    }

    for (const test of this.extraCollisionTests) {
      if (typeof test === "function" && test(x, z)) return true;
    }

    return false;
  }
}
