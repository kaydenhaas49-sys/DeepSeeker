import * as THREE from "three";
import { disposeRemoteFlashlightObjects } from "./remoteFlashlight.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";

const CHARACTER_PATHS = [
  "./assets/hazmat_suit_pack-_character_a.glb",
  "./assets/backrooms_rigged_hazmat.glb",
  "./assets/hazmat suit 3d model.glb"
];
const UAL_ANIMATION_PATH = "./projects/Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb";
const CHARACTER_HEIGHT = 1.8;
// Extra model rotation in degrees. Adjust these to change the Hazmat's angle.
const CHARACTER_ROTATION_DEGREES = {
  x: -90, // Pitch: tilt forward or backward
  y: 0, // Yaw: turn left or right
  z: 0  // Roll: lean side to side
};

let templatePromise = null;
let animationPackPromise = null;
let retargetedAnimationsPromise = null;

function makeLoader(){
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath(
    "https://cdn.jsdelivr.net/npm/three@0.165.0/examples/jsm/libs/draco/gltf/"
  );
  loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

function hardenCharacterMaterial(material){
  if(!material) return;
  const clean=new THREE.MeshStandardMaterial({
    color:material.color?.clone?.() || new THREE.Color(0xffffff),
    map:material.map || null,
    normalMap:material.normalMap || null,
    normalScale:material.normalScale?.clone?.() || new THREE.Vector2(1,1),
    roughness:Number.isFinite(material.roughness) ? material.roughness : .72,
    metalness:Number.isFinite(material.metalness) ? material.metalness : 0,
    roughnessMap:material.roughnessMap || null,
    metalnessMap:material.metalnessMap || null,
    aoMap:material.aoMap || null,
    aoMapIntensity:Number.isFinite(material.aoMapIntensity) ? material.aoMapIntensity : 1,
    emissive:material.emissive?.clone?.() || new THREE.Color(0x000000),
    emissiveMap:material.emissiveMap || null,
    emissiveIntensity:Number.isFinite(material.emissiveIntensity) ? material.emissiveIntensity : 1,
    vertexColors:Boolean(material.vertexColors),
    side:THREE.DoubleSide,
    transparent:false, opacity:1, alphaTest:0, depthTest:true, depthWrite:true
  });
  clean.name=(material.name || "CharacterMaterial")+"__Clean";
  clean.premultipliedAlpha=false;
  if("alphaHash" in clean) clean.alphaHash=false;
  if("alphaToCoverage" in clean) clean.alphaToCoverage=false;
  clean.blending=THREE.NormalBlending;
  clean.needsUpdate=true;
  return clean;
}
function cloneCharacterMaterials(root){
  root.traverse(obj=>{
    if(!obj.isMesh) return;
    if(Array.isArray(obj.material)){
      obj.material=obj.material.map(hardenCharacterMaterial);
    }else{
      obj.material=hardenCharacterMaterial(obj.material);
    }
    if(obj.isSkinnedMesh && obj.normalizeSkinWeights) obj.normalizeSkinWeights();
    obj.frustumCulled=false;
  });
}

function normalizeTemplate(scene){
  // Apply the final upright orientation before measuring the model. Measuring
  // the source Y dimension first made Z-up/rotated assets use their depth as
  // their height, which could shrink the finished player to a tiny size.
  scene.rotation.x += THREE.MathUtils.degToRad(CHARACTER_ROTATION_DEGREES.x);
  scene.rotation.y += THREE.MathUtils.degToRad(CHARACTER_ROTATION_DEGREES.y);
  scene.rotation.z += THREE.MathUtils.degToRad(CHARACTER_ROTATION_DEGREES.z);
  scene.updateMatrixWorld(true);

  const orientedBox = new THREE.Box3().setFromObject(scene);
  const orientedSize = orientedBox.getSize(new THREE.Vector3());
  const scale = CHARACTER_HEIGHT / Math.max(orientedSize.y, 0.001);
  scene.scale.multiplyScalar(scale);
  scene.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(scene);
  const center = scaledBox.getCenter(new THREE.Vector3());

  // Center the model on X/Z and place its feet at the configured vertical offset.
  scene.position.x -= center.x;
  scene.position.z -= center.z;
  scene.position.y -= scaledBox.min.y - 0.78;
  scene.updateMatrixWorld(true);

  scene.traverse(obj=>{
    if(!obj.isMesh) return;

    obj.castShadow=false;
    obj.receiveShadow=false;
    obj.frustumCulled=false;

    const materials=Array.isArray(obj.material) ? obj.material : [obj.material];
    for(const mat of materials){
      if(!mat) continue;
      mat.toneMapped=true;
    }
  });

  cloneCharacterMaterials(scene);
  return scene;
}

function findFirstSkinnedMesh(root){
  let found=null;
  root?.traverse?.(object=>{
    if(!found && object.isSkinnedMesh && object.skeleton?.bones?.length) found=object;
  });
  return found;
}

function loadGLTFAsset(path){
  return new Promise((resolve,reject)=>{
    const loader=makeLoader();
    loader.load(path,resolve,undefined,reject);
  });
}

export function loadHazmatCharacter(){
  if(!templatePromise){
    templatePromise=(async()=>{
      let staticFallback=null;
      let bestRigged=null;
      let bestScore=-1;
      const errors=[];
      let sourceSkeleton=null;

      try{
        const pack=await loadUniversalAnimationPack();
        sourceSkeleton=pack.sourceMesh.skeleton;
      }catch(error){
        console.warn("[DeepSeeker] UAL 1 skeleton unavailable during Hazmat selection:",error);
      }

      for(const path of CHARACTER_PATHS){
        try{
          const gltf=await loadGLTFAsset(path);
          const scene=normalizeTemplate(gltf.scene);
          const skinnedMesh=findFirstSkinnedMesh(scene);
          const candidate={scene,animations:gltf.animations||[],skinnedMesh,path};

          if(skinnedMesh){
            const mapping=sourceSkeleton
              ? buildUALBoneNameMap(skinnedMesh.skeleton,sourceSkeleton)
              : {mappedBoneCount:0,requiredBoneCount:0};
            const score=mapping.mappedBoneCount+mapping.requiredBoneCount*10;
            candidate.mapping=mapping;
            candidate.compatibilityScore=score;
            console.info("[DeepSeeker] checked Hazmat rig compatibility",{
              path,
              targetBones:skinnedMesh.skeleton.bones.length,
              mappedBones:mapping.mappedBoneCount,
              requiredMatches:mapping.requiredBoneCount
            });
            if(score>bestScore){
              bestRigged=candidate;
              bestScore=score;
            }
          }else if(!staticFallback){
            staticFallback=candidate;
            console.warn("[DeepSeeker] Hazmat asset has no usable skin:",path);
          }
        }catch(error){
          errors.push({path,message:String(error?.message||error)});
          console.warn("[DeepSeeker] Hazmat asset failed to load:",path,error);
        }
      }

      if(bestRigged){
        console.info("[DeepSeeker] selected best matching rigged Hazmat asset",{
          path:bestRigged.path,
          mappedBones:bestRigged.mapping.mappedBoneCount,
          requiredMatches:bestRigged.mapping.requiredBoneCount
        });
        return bestRigged;
      }
      if(staticFallback){
        console.warn("[DeepSeeker] no rigged Hazmat asset loaded; using static fallback",staticFallback.path);
        return staticFallback;
      }
      throw new Error("No Hazmat character asset could be loaded: "+JSON.stringify(errors));
    })();
  }
  return templatePromise;
}

function loadUniversalAnimationPack(){
  if(!animationPackPromise){
    animationPackPromise=(async()=>{
      const gltf=await loadGLTFAsset(UAL_ANIMATION_PATH);
      const sourceMesh=findFirstSkinnedMesh(gltf.scene);
      if(!sourceMesh) throw new Error("UAL 1 GLB did not contain a skinned humanoid mesh");
      gltf.scene.updateMatrixWorld(true);
      console.info("[DeepSeeker] UAL 1 loaded",{
        clips:gltf.animations?.length||0,
        sourceBones:sourceMesh.skeleton.bones.length
      });
      return {scene:gltf.scene,sourceMesh,animations:gltf.animations||[]};
    })();
  }
  return animationPackPromise;
}

function normalizeRigBoneName(name){
  let value=String(name||"").toLowerCase();
  // Mixamo exports append numeric IDs (for example, Hips_66). UAL uses
  // meaningful numeric suffixes such as spine_01, so strip IDs only from
  // Mixamo-prefixed names before normalizing punctuation.
  if(/^mixamorig:?/.test(value)) value=value.replace(/^mixamorig:?/,"").replace(/_\d+$/,"");
  return value.replace(/[^a-z0-9]/g,"");
}

function isFingerRigBoneName(name){
  const token=normalizeRigBoneName(name);
  return token.includes("finger") ||
    /(?:hand)?(?:thumb|index|middle|ring|pinky|little)(?:[0-9]+)?(?:[lr])?/.test(token);
}

function buildUALBoneNameMap(targetSkeleton,sourceSkeleton){
  const sourceNames=new Map();
  for(const bone of sourceSkeleton.bones) sourceNames.set(normalizeRigBoneName(bone.name),bone.name);
  const aliases={
    hips:"pelvis",hip:"pelvis",spine:"spine_01",spine1:"spine_02",spine2:"spine_03",
    neck:"neck_01",leftshoulder:"clavicle_l",rightshoulder:"clavicle_r",
    leftarm:"upperarm_l",rightarm:"upperarm_r",leftupperarm:"upperarm_l",rightupperarm:"upperarm_r",
    leftforearm:"lowerarm_l",rightforearm:"lowerarm_r",leftlowerarm:"lowerarm_l",rightlowerarm:"lowerarm_r",
    lefthand:"hand_l",righthand:"hand_r",leftupleg:"thigh_l",rightupleg:"thigh_r",
    leftthigh:"thigh_l",rightthigh:"thigh_r",leftleg:"calf_l",rightleg:"calf_r",
    leftcalf:"calf_l",rightcalf:"calf_r",leftfoot:"foot_l",rightfoot:"foot_r",
    lefttoebase:"ball_l",righttoebase:"ball_r"
  };
  for(const [side,letter] of [["left","l"],["right","r"]]){
    for(const [finger,sourceFinger] of [
      ["index","index"],["middle","middle"],["ring","ring"],["pinky","pinky"],["thumb","thumb"]
    ]){
      for(let segment=1;segment<=3;segment++){
        aliases[side+"hand"+finger+segment]=sourceFinger+"_0"+segment+"_"+letter;
      }
    }
  }
  const names={},matchedSourceNames=new Set(),required=[
    "hips","spine","leftarm","rightarm","leftforearm","rightforearm",
    "leftupleg","rightupleg","leftleg","rightleg"
  ];
  const matchedRequired=new Set();
  for(const targetBone of targetSkeleton.bones){
    const token=normalizeRigBoneName(targetBone.name);
    // UAL finger rotations use a different local convention on this Hazmat
    // rig and were bending the fingers backward. Keep the model's neutral
    // bind-pose fingers instead of retargeting those joints.
    if(isFingerRigBoneName(token)) continue;
    const mappedName=aliases[token]||sourceNames.get(token);
    if(!mappedName) continue;
    const actualSourceName=sourceNames.get(normalizeRigBoneName(mappedName));
    if(!actualSourceName) continue;
    names[targetBone.name]=actualSourceName;
    matchedSourceNames.add(actualSourceName);
    if(required.includes(token)) matchedRequired.add(token);
  }
  return {names,mappedBoneCount:Object.keys(names).length,requiredBoneCount:matchedRequired.size,matchedSourceNames:[...matchedSourceNames]};
}

function retargetUALClipByBindPose(targetMesh,sourceMesh,clip,mapping){
  // Retarget in world space, then convert each desired target orientation back
  // into its own parent space. This compensates for different bone-local axes.
  targetMesh.skeleton.pose();
  sourceMesh.skeleton.pose();
  targetMesh.updateMatrixWorld(true);
  sourceMesh.updateMatrixWorld(true);

  const sourceByName=new Map(sourceMesh.skeleton.bones.map(bone=>[bone.name,bone]));
  const mapped=[];
  for(const targetBone of targetMesh.skeleton.bones){
    const sourceName=mapping.names[targetBone.name];
    const sourceBone=sourceName ? sourceByName.get(sourceName) : null;
    if(!sourceBone) continue;
    let depth=0;
    for(let parent=targetBone.parent;parent;parent=parent.parent) depth++;
    mapped.push({
      targetBone,
      sourceBone,
      depth,
      inverseSourceBindWorldQuaternion:sourceBone.getWorldQuaternion(new THREE.Quaternion()).invert(),
      targetBindWorldQuaternion:targetBone.getWorldQuaternion(new THREE.Quaternion())
    });
  }
  mapped.sort((a,b)=>a.depth-b.depth);

  const sampleCount=Math.max(2,...clip.tracks.map(track=>track.times.length));
  const times=new Float32Array(sampleCount);
  for(let i=0;i<sampleCount;i++) times[i]=clip.duration*i/(sampleCount-1);

  const mixer=new THREE.AnimationMixer(sourceMesh);
  const action=mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce,0);
  action.clampWhenFinished=true;
  action.play();

  const valuesByBone=new Map(mapped.map(item=>[
    item.targetBone,
    new Float32Array(sampleCount*4)
  ]));

  for(let frame=0;frame<sampleCount;frame++){
    const sampleTime=Math.min(times[frame],Math.max(0,clip.duration-1e-5));
    mixer.setTime(sampleTime);
    sourceMesh.updateMatrixWorld(true);

    const desiredWorldByBone=new Map();
    for(const item of mapped){
      const sourceAnimatedWorldQuaternion=item.sourceBone.getWorldQuaternion(new THREE.Quaternion());
      // Compute the source's WORLD-space delta from bind to animated pose:
      // qDeltaWorld = qSourceAnimated * inverse(qSourceBind).
      // Apply that world delta to the target's bind orientation:
      // qTargetWorld = qDeltaWorld * qTargetBind.
      // Reversing this order rotates the whole rig into the wrong frame.
      const targetDesiredWorldQuaternion=sourceAnimatedWorldQuaternion.clone()
        .multiply(item.inverseSourceBindWorldQuaternion)
        .multiply(item.targetBindWorldQuaternion)
        .normalize();

      const parent=item.targetBone.parent;
      const parentWorldQuaternion=parent?.isBone
        ? (desiredWorldByBone.get(parent) || parent.getWorldQuaternion(new THREE.Quaternion()))
        : (parent ? parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion());

      const targetLocalQuaternion=parentWorldQuaternion.clone()
        .invert()
        .multiply(targetDesiredWorldQuaternion)
        .normalize();

      desiredWorldByBone.set(item.targetBone,targetDesiredWorldQuaternion);
      targetLocalQuaternion.toArray(valuesByBone.get(item.targetBone),frame*4);
    }
  }

  mixer.stopAllAction();
  mixer.uncacheAction(clip,sourceMesh);
  sourceMesh.skeleton.pose();
  sourceMesh.updateMatrixWorld(true);

  const tracks=mapped.map(item=>new THREE.QuaternionKeyframeTrack(
    ".bones["+item.targetBone.name+"].quaternion",
    times,
    valuesByBone.get(item.targetBone)
  ));
  return new THREE.AnimationClip(clip.name,clip.duration,tracks);
}
function retargetUALClips(targetMesh,sourceMesh,sourceClips){
  const mapping=buildUALBoneNameMap(targetMesh.skeleton,sourceMesh.skeleton);
  if(mapping.mappedBoneCount<8||mapping.requiredBoneCount<6){
    console.warn("[DeepSeeker] UAL retarget skipped: Hazmat skeleton match is too small",{
      targetBones:targetMesh.skeleton.bones.length,sourceBones:sourceMesh.skeleton.bones.length,
      mappedBones:mapping.mappedBoneCount,requiredMatches:mapping.requiredBoneCount
    });
    return {clips:{},mapping};
  }

  const wanted=new Set(["Idle_Loop","Walk_Loop","Sprint_Loop","Crouch_Fwd_Loop","Crouch_Idle_Loop"]);
  const clips={};
  for(const clip of sourceClips){
    if(!wanted.has(clip.name)) continue;
    try{
      clips[clip.name]=retargetUALClipByBindPose(targetMesh,sourceMesh,clip,mapping);
    }catch(error){
      console.warn("[DeepSeeker] UAL bind-pose retarget failed:",clip.name,error);
    }
  }

  targetMesh.skeleton.pose();
  targetMesh.updateMatrixWorld(true);
  console.info("[DeepSeeker] UAL bind-pose retarget complete",{
    mappedBones:mapping.mappedBoneCount,
    clips:Object.keys(clips)
  });
  return {clips,mapping};
}
function loadRetargetedUALAnimations(targetMesh){
  if(!retargetedAnimationsPromise){
    retargetedAnimationsPromise=(async()=>{
      const pack=await loadUniversalAnimationPack();
      return retargetUALClips(targetMesh,pack.sourceMesh,pack.animations);
    })().catch(error=>{
      retargetedAnimationsPromise=null;
      throw error;
    });
  }
  return retargetedAnimationsPromise;
}

function findRightHandBone(root){
  const candidates=[];
  root.traverse(obj=>{
    if(!obj.isBone) return;

    const name=String(obj.name||"").toLowerCase().replace(/[^a-z0-9]/g,"");
    const token=name.replace(/^mixamorig/,"");

    // Do not mistake a finger segment (for example RightHandIndex1) for
    // the palm bone. The flashlight must be parented to the actual hand.
    if(/index|middle|ring|pinky|little|thumb/.test(token)) return;

    let score=0;
    if(token==="righthand" || token==="handr" || token==="handright") score=100;
    else if(token.endsWith("righthand")) score=95;
    else if(token==="rightwrist" || token.endsWith("rightwrist")) score=85;
    else if(token.endsWith("handr")) score=80;
    else if(token.includes("righthand")) score=70;

    if(score>0) candidates.push({bone:obj,score});
  });

  candidates.sort((a,b)=>b.score-a.score);
  return candidates[0]?.bone || null;
}

function getFlashlightHandPose(model,hand){
  // Aim the torch along the character's actual forward axis, not the average
  // of the finger-bone offsets (those offsets vary between exported rigs).
  // The model faces local +Z; the torch lens and beam point along local -Z.
  model.updateMatrixWorld(true);
  hand.updateMatrixWorld(true);
  const modelForward=new THREE.Vector3(0,0,1)
    .applyQuaternion(model.getWorldQuaternion(new THREE.Quaternion()))
    .normalize();
  const handInverse=hand.getWorldQuaternion(new THREE.Quaternion()).invert();
  const handForward=modelForward.applyQuaternion(handInverse).normalize();
  const quaternion=new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0,0,-1),
    handForward
  );

  const fingerBones=hand.children.filter(child=>
    child.isBone && /(index|middle|ring|pinky|little)/i.test(child.name||"")
  );
  const position=new THREE.Vector3();
  if(fingerBones.length){
    for(const finger of fingerBones) position.add(finger.position);
    position.multiplyScalar(.30/fingerBones.length);
  }else{
    position.set(0,0,.015);
  }
  return {position,quaternion,fingerCount:fingerBones.length};
}

export function attachFlashlight(model){
  const hand=findRightHandBone(model);
  if(!hand) return null;

  const bodyMat=new THREE.MeshStandardMaterial({
    color:0x171917,
    roughness:.6,
    metalness:.35
  });

  const ringMat=new THREE.MeshStandardMaterial({
    color:0x55564c,
    roughness:.38,
    metalness:.7
  });

  const lensMat=new THREE.MeshStandardMaterial({
    color:0xf4e8be,
    emissive:0xd8bd72,
    emissiveIntensity:2.4,
    roughness:.28,
    metalness:.04
  });

  const flashlight=new THREE.Group();
  flashlight.name="HeldFlashlight";
  const handPose=getFlashlightHandPose(model,hand);
  flashlight.position.copy(handPose.position);
  flashlight.quaternion.copy(handPose.quaternion);
  flashlight.scale.setScalar(.72);
  flashlight.userData.attachedHandBone=hand.name;
  flashlight.userData.fingerGuideCount=handPose.fingerCount;

  const body=new THREE.Mesh(
    new THREE.CylinderGeometry(.055,.066,.50,10),
    bodyMat
  );
  body.rotation.x=Math.PI/2;

  const head=new THREE.Mesh(
    new THREE.CylinderGeometry(.092,.067,.15,10),
    bodyMat
  );
  head.rotation.x=Math.PI/2;
  head.position.z=-.30;

  const bezel=new THREE.Mesh(
    new THREE.TorusGeometry(.094,.011,6,14),
    ringMat
  );
  bezel.rotation.x=Math.PI/2;
  bezel.position.z=-.375;

  const lens=new THREE.Mesh(
    new THREE.CylinderGeometry(.073,.073,.022,12),
    lensMat
  );
  lens.name="FlashlightLens";
  lens.rotation.x=Math.PI/2;
  lens.position.z=-.388;

  const rear=new THREE.Mesh(
    new THREE.CylinderGeometry(.064,.064,.04,10),
    ringMat
  );
  rear.rotation.x=Math.PI/2;
  rear.position.z=.278;

  flashlight.add(body,head,bezel,lens,rear);

  flashlight.traverse(obj=>{
    obj.renderOrder=1100;
    if(obj.isMesh) obj.frustumCulled=false;
  });

  hand.add(flashlight);
  return flashlight;
}

function normalizeBoneName(name){
  return (name||"").toLowerCase().replace(/[^a-z0-9]/g,"");
}

function findBone(root, patterns){
  const list=Array.isArray(patterns)?patterns:[patterns];
  let found=null;
  let bestScore=-1;

  root.traverse(obj=>{
    if(!obj.isBone) return;

    const n=normalizeBoneName(obj.name);
    for(const pattern of list){
      let score=-1;

      if(pattern instanceof RegExp){
        if(pattern.test(n)) score=pattern.source.length;
      }else{
        const token=normalizeBoneName(pattern);
        if(token && n.includes(token)) score=token.length;
      }

      if(score>bestScore){
        bestScore=score;
        found=obj;
      }
    }
  });

  return found;
}

function findBoneByNameParts(root, parts){
  const candidates=[];
  root.traverse(obj=>{
    if(!obj.isBone) return;
    const n=normalizeBoneName(obj.name);
    const score=parts.reduce((total,part)=>{
      const token=normalizeBoneName(part);
      return total + (n.includes(token) ? token.length : 0);
    },0);
    if(score>0) candidates.push({bone:obj,score});
  });

  candidates.sort((a,b)=>b.score-a.score);
  return candidates[0]?.bone || null;
}

function findDescendantBone(root, patterns){
  return findBone(root, patterns);
}

function getBoneChild(bone){
  if(!bone) return null;
  for(const child of bone.children){
    if(child.isBone) return child;
  }
  return null;
}

function aimBoneAtWorldDirection(bone, worldDirection){
  const child=getBoneChild(bone);
  if(!bone || !child) return false;

  const current=child.getWorldPosition(new THREE.Vector3())
    .sub(bone.getWorldPosition(new THREE.Vector3()))
    .normalize();

  const target=worldDirection.clone().normalize();
  if(current.lengthSq() < 1e-8 || target.lengthSq() < 1e-8) return false;

  const delta=new THREE.Quaternion().setFromUnitVectors(current,target);
  const worldQ=bone.getWorldQuaternion(new THREE.Quaternion());
  worldQ.premultiply(delta);

  if(bone.parent){
    const parentQ=bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    bone.quaternion.copy(parentQ.multiply(worldQ));
  }else{
    bone.quaternion.copy(worldQ);
  }

  return true;
}

function findArmBoneByHierarchy(root, side){
  const candidates=[];
  root.traverse(obj=>{
    if(!obj.isBone) return;

    const child=getBoneChild(obj);
    if(!child) return;

    const p=obj.getWorldPosition(new THREE.Vector3());
    const c=child.getWorldPosition(new THREE.Vector3());
    const delta=c.clone().sub(p);

    const horizontal=Math.hypot(delta.x,delta.z);
    const vertical=Math.abs(delta.y);
    const sideOk=side==="left" ? delta.x<-.015 : delta.x>.015;
    const heightOk=p.y>.55 && p.y<1.75;
    const armShape=horizontal>.015;

    if(!sideOk || !heightOk || !armShape) return;

    const n=normalizeBoneName(obj.name);
    let score=horizontal*100;
    if(n.includes("shoulder") || n.includes("arm")) score+=40;
    if(n.includes("forearm") || n.includes("hand") || n.includes("wrist")) score-=80;

    candidates.push({bone:obj,score});
  });

  candidates.sort((a,b)=>b.score-a.score);
  return candidates[0]?.bone || null;
}

function applyNeutralMixamoPose(model){
  model.updateMatrixWorld(true);

  let leftUpper=findBoneByNameParts(model,[
    "mixamorigleftupperarm","mixamorigleftarm","leftupperarm","leftarm","upperarml","arml"
  ]);
  let rightUpper=findBoneByNameParts(model,[
    "mixamorigrightupperarm","mixamorigrightarm","rightupperarm","rightarm","upperarmr","armr"
  ]);

  if(!leftUpper) leftUpper=findArmBoneByHierarchy(model,"left");
  if(!rightUpper) rightUpper=findArmBoneByHierarchy(model,"right");

  const leftForearm=findBoneByNameParts(model,[
    "mixamorigleftforearm","leftforearm","leftlowerarm","leftelbow","forearml"
  ]) || getBoneChild(leftUpper);

  const rightForearm=findBoneByNameParts(model,[
    "mixamorigrightforearm","rightforearm","rightlowerarm","rightelbow","forearmr"
  ]) || getBoneChild(rightUpper);

  // Aim real skeleton segments downward instead of guessing Euler axes.
  const leftDown=new THREE.Vector3(-0.08,-0.98,-0.12).normalize();
  const rightDown=new THREE.Vector3(0.08,-0.98,-0.12).normalize();
  const leftHandDir=new THREE.Vector3(-0.12,-0.96,-0.22).normalize();
  const rightHandDir=new THREE.Vector3(0.12,-0.96,-0.22).normalize();

  aimBoneAtWorldDirection(leftUpper,leftDown);
  aimBoneAtWorldDirection(rightUpper,rightDown);

  model.updateMatrixWorld(true);

  aimBoneAtWorldDirection(leftForearm,leftHandDir);
  aimBoneAtWorldDirection(rightForearm,rightHandDir);

  model.updateMatrixWorld(true);
}

function pickIdleAnimation(clips){
  if(!clips?.length) return null;

  const ranked=clips.map((clip,index)=>{
    const n=(clip.name||"").toLowerCase();
    let score=0;

    if(/idle|standing|stand|rest|neutral|breath/.test(n)) score+=1000;
    if(/walk|walking/.test(n)) score+=50;
    if(/run|running|sprint|jog|jump|fall|attack|hit|death|roll|slide/.test(n)) score-=1000;

    if(clip.duration>=1 && clip.duration<=8) score+=20;
    score-=index*.01;

    return {clip,score};
  });

  ranked.sort((x,y)=>y.score-x.score);
  return ranked[0]?.score>=500 ? ranked[0].clip : null;
}


function isArmBoneName(name){
  const n=normalizeBoneName(name);
  if(!n || n==="armature" || n==="root" || n==="hips" || n==="pelvis") return false;
  return /shoulder|clavicle|upperarm|lowerarm|forearm|elbow|wrist|hand|arm(?:l|r)$|leftarm|rightarm/.test(n);
}

function meshNameLooksLikeArm(mesh){
  const n=normalizeBoneName(mesh.name);
  // Also accept an explicit mesh called "arms", but never the rig root "Armature".
  return /shoulder|sleeve|upperarm|lowerarm|forearm|elbow|wrist|hand|glove|cuff|leftarm|rightarm|armleft|armright|arms?$/.test(n);
}

function attributeComponent(attribute,index,component){
  if(component===0) return attribute.getX(index);
  if(component===1) return attribute.getY(index);
  if(component===2) return attribute.getZ(index);
  return attribute.getW(index);
}

function vertexArmWeight(skinnedMesh,vertexIndex,armBoneIndices){
  const geometry=skinnedMesh.geometry;
  const skinIndex=geometry.getAttribute("skinIndex");
  const skinWeight=geometry.getAttribute("skinWeight");
  if(!skinIndex || !skinWeight) return 0;

  let total=0;
  for(let i=0;i<4;i++){
    const boneIndex=attributeComponent(skinIndex,vertexIndex,i);
    const weight=attributeComponent(skinWeight,vertexIndex,i);
    if(armBoneIndices.has(boneIndex)) total+=weight;
  }
  return total;
}

function collectArmBoneIndices(source, armRoot){
  const bones=source.skeleton?.bones || [];
  const indices=new Set();
  const addBranch=(seed)=>{
    if(!seed) return;
    seed.traverse(obj=>{
      if(!obj.isBone) return;
      const index=bones.indexOf(obj);
      if(index>=0) indices.add(index);
    });
  };

  // Named upper-arm roots are the cleanest option: their child chains contain
  // the forearms and hands without picking up chest/torso skin weights.
  const namedUpper=[
    findBoneByNameParts(armRoot,["mixamorigleftupperarm","leftupperarm","leftarm","upperarml","arml"]),
    findBoneByNameParts(armRoot,["mixamorigrightupperarm","rightupperarm","rightarm","upperarmr","armr"])
  ];
  for(const upper of namedUpper) addBranch(upper);

  // Some GLBs only name the wrists/forearms. If a named upper-arm branch is
  // unavailable on a side, find that side's best lateral bone and walk upward
  // only until the torso/root, then include that limb branch.
  const centralName=/(hips|pelvis|spine|torso|chest|neck|head|armature|skeleton|^root$)/i;
  for(let sideIndex=0;sideIndex<2;sideIndex++){
    if(namedUpper[sideIndex]) continue;
    const side=sideIndex===0?"left":"right";
    let seed=findArmBoneByHierarchy(armRoot,side);
    if(!seed) continue;
    let limbRoot=seed;
    let parent=limbRoot.parent;
    while(parent?.isBone && !centralName.test(parent.name||"")){
      limbRoot=parent;
      parent=parent.parent;
    }
    addBranch(limbRoot);
  }

  // Keep any explicitly named arm/hand bones whose chains are not connected
  // in the imported hierarchy.
  bones.forEach((bone,index)=>{
    if(isArmBoneName(bone.name)) indices.add(index);
  });

  return indices;
}

function extractArmGeometry(source, armRoot){
  const geometry=source.geometry;
  const position=geometry.getAttribute("position");
  if(!position || !geometry.getAttribute("skinIndex") || !geometry.getAttribute("skinWeight")) return null;

  const bones=source.skeleton?.bones || [];
  const armBoneIndices=collectArmBoneIndices(source,armRoot || source);
  if(!armBoneIndices.size) return null;

  const sourceIndex=geometry.index;
  const triangleCount=sourceIndex ? Math.floor(sourceIndex.count/3) : Math.floor(position.count/3);
  const keptVertices=[];
  const keptMaterialIndices=[];
  const groups=geometry.groups || [];

  const materialForTriangle=(triangleIndex)=>{
    const sourceOffset=triangleIndex*3;
    for(const group of groups){
      if(sourceOffset>=group.start && sourceOffset<group.start+group.count){
        return group.materialIndex || 0;
      }
    }
    return 0;
  };

  for(let tri=0;tri<triangleCount;tri++){
    const vertices=[
      sourceIndex ? sourceIndex.getX(tri*3) : tri*3,
      sourceIndex ? sourceIndex.getX(tri*3+1) : tri*3+1,
      sourceIndex ? sourceIndex.getX(tri*3+2) : tri*3+2
    ];
    const weights=vertices.map(index=>vertexArmWeight(source,index,armBoneIndices));
    const average=(weights[0]+weights[1]+weights[2])/3;
    const strongVertices=weights.filter(weight=>weight>=.08).length;
    const maxWeight=Math.max(...weights);

    if(
      (average>=.035 && strongVertices>=1) ||
      maxWeight>=.12
    ){
      keptVertices.push(...vertices);
      keptMaterialIndices.push(materialForTriangle(tri));
    }
  }
  if(!keptVertices.length) return null;

  const result=new THREE.BufferGeometry();
  for(const [name,attribute] of Object.entries(geometry.attributes)){
    const values=[];
    for(const sourceVertex of keptVertices){
      for(let component=0;component<attribute.itemSize;component++){
        values.push(attributeComponent(attribute,sourceVertex,component));
      }
    }
    result.setAttribute(
      name,
      new THREE.BufferAttribute(
        new attribute.array.constructor(values),
        attribute.itemSize,
        attribute.normalized
      )
    );
  }

  for(const [name,targets] of Object.entries(geometry.morphAttributes || {})){
    result.morphAttributes[name]=targets.map(attribute=>{
      const values=[];
      for(const sourceVertex of keptVertices){
        for(let component=0;component<attribute.itemSize;component++){
          values.push(attributeComponent(attribute,sourceVertex,component));
        }
      }
      return new THREE.BufferAttribute(
        new attribute.array.constructor(values),
        attribute.itemSize,
        attribute.normalized
      );
    });
  }
  result.morphTargetsRelative=geometry.morphTargetsRelative;

  let runStart=0;
  let runMaterial=keptMaterialIndices[0] ?? 0;
  for(let i=1;i<=keptMaterialIndices.length;i++){
    const material=keptMaterialIndices[i];
    if(i<keptMaterialIndices.length && material===runMaterial) continue;
    const runCount=(i-runStart)*3;
    if(runCount>0) result.addGroup(runStart*3,runCount,runMaterial);
    runStart=i;
    runMaterial=material ?? 0;
  }

  result.computeBoundingBox();
  result.computeBoundingSphere();
  return result;
}

function applyFirstPersonArmPose(root){
  root.updateMatrixWorld(true);

  let leftUpper=findBoneByNameParts(root,[
    "mixamorigleftupperarm","leftupperarm","leftarm","upperarml","arml"
  ]);
  let rightUpper=findBoneByNameParts(root,[
    "mixamorigrightupperarm","rightupperarm","rightarm","upperarmr","armr"
  ]);

  if(!leftUpper) leftUpper=findArmBoneByHierarchy(root,"left");
  if(!rightUpper) rightUpper=findArmBoneByHierarchy(root,"right");

  const leftForearm=findBoneByNameParts(root,[
    "mixamorigleftforearm","leftforearm","leftlowerarm","leftelbow","forearml"
  ]) || getBoneChild(leftUpper);
  const rightForearm=findBoneByNameParts(root,[
    "mixamorigrightforearm","rightforearm","rightlowerarm","rightelbow","forearmr"
  ]) || getBoneChild(rightUpper);

  // Upper arms angle out and down; forearms return inward toward the torch.
  // This gives the wrists a visibly bent, supported pose instead of two straight
  // arms held out like a karate stance.
  aimBoneAtWorldDirection(leftUpper,new THREE.Vector3(.56,-.66,-.50).normalize());
  aimBoneAtWorldDirection(rightUpper,new THREE.Vector3(-.56,-.66,-.50).normalize());

  root.updateMatrixWorld(true);

  aimBoneAtWorldDirection(leftForearm,new THREE.Vector3(-.20,-.08,-.977).normalize());
  aimBoneAtWorldDirection(rightForearm,new THREE.Vector3(.20,-.08,-.977).normalize());

  root.updateMatrixWorld(true);
  applyNaturalGripPose(findFirstPersonHandBone(root,"left"));
  applyNaturalGripPose(findFirstPersonHandBone(root,"right"));
  root.updateMatrixWorld(true);
}

function findFirstPersonHandBone(root,side){
  const fingerPattern=/(thumb|index|middle|ring|pinky|little|finger)/;
  const candidates=[];
  root.traverse(obj=>{
    if(!obj.isBone)return;
    const token=normalizeBoneName(obj.name);
    if(fingerPattern.test(token))return;
    let score=0;
    if(token===(side+"hand") || token===("hand"+(side==="left"?"l":"r")))score=100;
    else if(token.endsWith(side+"hand"))score=95;
    else if(token.includes(side)&&token.endsWith("hand"))score=85;
    if(score)candidates.push({bone:obj,score});
  });
  candidates.sort((a,b)=>b.score-a.score);
  return candidates[0]?.bone||null;
}

function applyNaturalGripPose(hand){
  if(!hand)return;
  hand.updateWorldMatrix(true,true);
  const digits=new Map();
  hand.traverse(obj=>{
    if(!obj.isBone || obj===hand)return;
    const token=normalizeBoneName(obj.name);
    const digit=["thumb","index","middle","ring","pinky","little"]
      .find(name=>token.includes(name));
    if(!digit)return;
    const match=token.match(/([123])(?:l|r)?$/);
    if(!match)return;
    if(!digits.has(digit))digits.set(digit,[]);
    digits.get(digit).push({bone:obj,segment:Number(match[1])});
  });

  const basePositions=[];
  for(const chain of digits.values()){
    for(const item of chain){
      if(item.segment===1){
        basePositions.push(item.bone.getWorldPosition(new THREE.Vector3()));
      }
    }
  }
  if(!basePositions.length)return;
  const handPosition=hand.getWorldPosition(new THREE.Vector3());
  const knuckleCenter=basePositions.reduce(
    (sum,point)=>sum.add(point),new THREE.Vector3()
  ).multiplyScalar(1/basePositions.length);
  // A point just inside the palm gives each finger a shared, natural curl target.
  const palmCenter=handPosition.clone().lerp(knuckleCenter,.34);

  for(const [digit,chain] of digits){
    chain.sort((a,b)=>a.segment-b.segment);
    for(const item of chain){
      const bone=item.bone;
      const child=bone.children.find(candidate=>
        candidate.isBone &&
        normalizeBoneName(candidate.name).includes(digit)
      );
      if(!child)continue;

      hand.updateWorldMatrix(true,true);
      const bonePosition=bone.getWorldPosition(new THREE.Vector3());
      const childPosition=child.getWorldPosition(new THREE.Vector3());
      const currentDirection=childPosition.sub(bonePosition).normalize();
      const targetDirection=palmCenter.clone().sub(bonePosition).normalize();
      if(currentDirection.lengthSq()<1e-8||targetDirection.lengthSq()<1e-8)continue;

      const delta=new THREE.Quaternion().setFromUnitVectors(
        currentDirection,targetDirection
      );
      const curl=item.segment===1?.19:item.segment===2?.25:.17;
      const weightedDelta=new THREE.Quaternion().identity().slerp(delta,curl);
      const desiredWorld=weightedDelta.multiply(
        bone.getWorldQuaternion(new THREE.Quaternion())
      );
      const parentWorld=bone.parent?.getWorldQuaternion(new THREE.Quaternion())
        ||new THREE.Quaternion();
      bone.quaternion.copy(parentWorld.invert().multiply(desiredWorld));
    }
  }
  hand.updateWorldMatrix(true,true);
}

function createWeightedArmSubset(source, armRoot){
  const geometry=source.geometry;
  const skinIndex=geometry?.getAttribute("skinIndex");
  const skinWeight=geometry?.getAttribute("skinWeight");
  const position=geometry?.getAttribute("position");
  if(!geometry || !position || !skinIndex || !skinWeight || !source.skeleton) return null;

  const armBones=collectArmBoneIndices(source,armRoot);
  if(!armBones.size) return null;
  const triangleIndices=(meshGeometry,triangle)=>{
    const offset=triangle*3;
    return meshGeometry.index
      ? [meshGeometry.index.getX(offset),meshGeometry.index.getX(offset+1),meshGeometry.index.getX(offset+2)]
      : [offset,offset+1,offset+2];
  };
  const triangleMaterialIndex=(meshGeometry,triangle)=>{
    const offset=triangle*3;
    for(const group of meshGeometry.groups||[]){
      if(offset>=group.start && offset<group.start+group.count) return group.materialIndex||0;
    }
    return 0;
  };
  const triangleCount=geometry.index
    ? Math.floor(geometry.index.count/3)
    : Math.floor(position.count/3);
  const selectedIndices=[];
  const selectedMaterials=[];
  let selectedTriangles=0;

  for(let tri=0;tri<triangleCount;tri++){
    const indices=triangleIndices(geometry,tri);
    const weights=indices.map(vertex=>vertexArmWeight(source,vertex,armBones));
    const maxWeight=Math.max(...weights);
    const averageWeight=(weights[0]+weights[1]+weights[2])/3;

    // Preserve whole source triangles down to small shoulder/cuff skin weights.
    // Keeping the original indexed mesh avoids cracks, faceted normals, and
    // missing normal/tangent data caused by rebuilding isolated triangle flakes.
    if(maxWeight<.015 && averageWeight<.008) continue;

    selectedIndices.push(...indices);
    selectedMaterials.push(triangleMaterialIndex(geometry,tri));
    selectedTriangles++;
  }
  if(!selectedTriangles) return null;

  const subset=geometry.clone();
  subset.setIndex(selectedIndices);
  subset.clearGroups();

  let runStart=0;
  let runMaterial=selectedMaterials[0]??0;
  for(let tri=1;tri<=selectedMaterials.length;tri++){
    const material=selectedMaterials[tri];
    if(tri<selectedMaterials.length && material===runMaterial) continue;
    const count=(tri-runStart)*3;
    if(count>0) subset.addGroup(runStart*3,count,runMaterial);
    runStart=tri;
    runMaterial=material??0;
  }
  subset.setDrawRange(0,selectedIndices.length);
  subset.computeBoundingBox();
  subset.computeBoundingSphere();
  return {geometry:subset,triangleCount:selectedTriangles};
}

export function createFirstPersonArms(model){
  // Keep the real rig and its arm-weighted triangles skinned. Baking the
  // selected triangles into a new static mesh discarded the original normals,
  // tangents, and skin deformation at the shoulders, cuffs, and gloves.
  const rig=cloneSkeleton(model);
  cloneCharacterMaterials(rig);
  rig.name="FirstPersonArmExtractionRig";
  rig.rotation.set(0,Math.PI,0);
  applyFirstPersonArmPose(rig);
  rig.updateMatrixWorld(true);

  const sourceMeshes=[];
  rig.traverse(obj=>{
    if(obj.isMesh && obj.geometry) sourceMeshes.push(obj);
  });

  const armMeshes=[];
  let extractedArmMeshCount=0;
  let extractedArmTriangleCount=0;

  const isFlashlightPart=(object)=>{
    let current=object;
    while(current && current!==rig){
      if(current.name==="HeldFlashlight") return true;
      current=current.parent;
    }
    return false;
  };

  for(const source of sourceMeshes){
    if(isFlashlightPart(source)) continue;

    if(source.isSkinnedMesh && source.skeleton){
      const subset=createWeightedArmSubset(source,rig);
      if(!subset){
        source.visible=false;
        continue;
      }

      const armMesh=new THREE.SkinnedMesh(subset.geometry,source.material);
      armMesh.name="FirstPersonRealArmSurface";
      armMesh.position.copy(source.position);
      armMesh.quaternion.copy(source.quaternion);
      armMesh.scale.copy(source.scale);
      armMesh.matrixAutoUpdate=source.matrixAutoUpdate;
      if(source.matrixAutoUpdate){
        armMesh.updateMatrix();
      }else{
        armMesh.matrix.copy(source.matrix);
      }
      armMesh.bindMode=source.bindMode;
      armMesh.bind(source.skeleton,source.bindMatrix);
      armMesh.frustumCulled=false;
      armMesh.castShadow=false;
      armMesh.receiveShadow=false;
      armMesh.renderOrder=2000;
      armMesh.visible=true;
      source.parent.add(armMesh);
      source.visible=false;
      armMeshes.push(armMesh);
      extractedArmMeshCount++;
      extractedArmTriangleCount+=subset.triangleCount;
      continue;
    }

    // Static glove/sleeve parts can be kept whole when the asset names them
    // explicitly; never crop their geometry into a partial surface.
    if(meshNameLooksLikeArm(source)){
      source.visible=true;
      source.frustumCulled=false;
      source.castShadow=false;
      source.receiveShadow=false;
      source.renderOrder=2000;
      armMeshes.push(source);
      extractedArmMeshCount++;
      if(source.geometry.index){
        extractedArmTriangleCount+=Math.floor(source.geometry.index.count/3);
      }else{
        extractedArmTriangleCount+=Math.floor(source.geometry.getAttribute("position")?.count/3||0);
      }
    }else{
      source.visible=false;
    }
  }

  rig.updateMatrixWorld(true);
  rig.traverse(obj=>{
    if(obj.isSkinnedMesh && obj.skeleton) obj.skeleton.update();
  });
  rig.updateMatrixWorld(true);

  const inverseRigWorld=rig.matrixWorld.clone().invert();
  const armBounds=new THREE.Box3();
  const position=new THREE.Vector3();
  for(const mesh of armMeshes){
    const geometry=mesh.geometry;
    if(mesh.isSkinnedMesh && geometry.getAttribute("position")){
      const vertexCount=geometry.index ? geometry.index.count : geometry.getAttribute("position").count;
      const visited=new Set();
      for(let offset=0;offset<vertexCount;offset++){
        const vertex=geometry.index ? geometry.index.getX(offset) : offset;
        if(visited.has(vertex)) continue;
        visited.add(vertex);
        mesh.getVertexPosition(vertex,position);
        position.applyMatrix4(mesh.matrixWorld).applyMatrix4(inverseRigWorld);
        armBounds.expandByPoint(position);
      }
    }else{
      if(!geometry.boundingBox) geometry.computeBoundingBox();
      if(geometry.boundingBox){
        const toRigLocal=inverseRigWorld.clone().multiply(mesh.matrixWorld);
        armBounds.union(geometry.boundingBox.clone().applyMatrix4(toRigLocal));
      }
    }
  }

  const viewmodel=new THREE.Group();
  viewmodel.name="FirstPersonActualHazmatArms";
  if(!armBounds.isEmpty()){
    const center=armBounds.getCenter(new THREE.Vector3())
      .multiply(rig.scale)
      .applyQuaternion(rig.quaternion)
      .add(rig.position);
    viewmodel.position.set(-center.x,-.40-center.y,-.84-center.z);
  }else{
    viewmodel.position.set(0,-.40,-.84);
  }
  viewmodel.add(rig);

  // Leave the model-mounted light parented to the actual wrist/hand skeleton.
  // The player installer gives it its own render order and visible materials.
  const heldFlashlight=rig.getObjectByName("HeldFlashlight");
  if(heldFlashlight){
    // First-person rendering uses the stable camera-local torch model. Keep
    // this skeleton-mounted duplicate hidden so two props cannot overlap.
    heldFlashlight.visible=false;
    heldFlashlight.traverse(obj=>{
      if(!obj.isMesh) return;
      obj.frustumCulled=false;
      obj.castShadow=false;
      obj.receiveShadow=false;
      obj.renderOrder=2010;
      const materials=Array.isArray(obj.material)?obj.material:[obj.material];
      for(const material of materials){
        if(!material) continue;
        material.depthTest=false;
        material.depthWrite=false;
        material.needsUpdate=true;
      }
    });
  }

  viewmodel.userData.extractedArmMeshCount=extractedArmMeshCount;
  viewmodel.userData.extractedArmTriangleCount=extractedArmTriangleCount;
  console.log("[DeepSeeker] using skinned real hazmat arms",{
    extractedArmMeshCount,
    extractedArmTriangleCount,
    flashlightFound:!!heldFlashlight,
    armBounds:armBounds.isEmpty()?null:{
      min:armBounds.min.toArray(),
      max:armBounds.max.toArray()
    }
  });
  return viewmodel;
}

export function createRemoteFlashlight(scene){
  const target=new THREE.Object3D();
  const light=new THREE.SpotLight(0xf0dfad,35,110,Math.PI/8,.58,1.35);
  light.castShadow=false;
  scene.add(light);
  scene.add(target);
  light.target=target;

  return {
    light,
    target,
    origin:new THREE.Vector3(),
    direction:new THREE.Vector3(),
    disposed:false,
  };
}

export function updateRemoteFlashlight(remoteLight, origin, yaw, pitch, enabled){
  remoteLight.light.position.copy(origin);
  remoteLight.direction.set(
    -Math.sin(yaw)*Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw)*Math.cos(pitch)
  );
  remoteLight.target.position.copy(origin).addScaledVector(remoteLight.direction,110);
  remoteLight.light.visible=enabled;
  remoteLight.light.intensity=enabled ? 35 : 0;
}

export function disposeRemoteFlashlight(scene, remoteLight){
  return disposeRemoteFlashlightObjects(scene,remoteLight);
}

export function flashlightFlicker(time){
  // Keep the normal beam subtle and slow. Fast strobing is especially
  // unpleasant at low battery, where the separate battery modulation also runs.
  return .94 + .06 * Math.sin(time * 4.2) * Math.sin(time * 2.15);
}

export async function createHazmatCharacter(){
  const template=await loadHazmatCharacter();
  const model=cloneSkeleton(template.scene);
  cloneCharacterMaterials(model);

  const targetMesh=findFirstSkinnedMesh(model);
  let mixer=null,action=null,idleClip=null,activeAction=null;
  let retargetedAnimations={},animationNameMap={};

  if(targetMesh){
    try{
      const retargeted=await loadRetargetedUALAnimations(targetMesh);
      retargetedAnimations=retargeted.clips;
      animationNameMap=retargeted.mapping.names;
      if(Object.keys(retargetedAnimations).length) mixer=new THREE.AnimationMixer(targetMesh);
    }catch(error){
      console.warn("[DeepSeeker] UAL 1 animation setup unavailable; keeping Hazmat rig static",error);
    }
  }else{
    console.warn("[DeepSeeker] selected Hazmat model is not skinned; animation playback is disabled");
  }

  const actions={};
  if(mixer){
    for(const [name,clip] of Object.entries(retargetedAnimations)) actions[name]=mixer.clipAction(clip);
    idleClip=retargetedAnimations.Idle_Loop||null;
  }

  const playAnimation=(name,fadeSeconds=.28)=>{
    const next=actions[name]||actions.Idle_Loop||actions.Walk_Loop;
    if(!next) return null;
    if(activeAction===next) return next.getClip().name;

    const previous=activeAction;
    const previousClip=previous?.getClip?.();
    const nextClip=next.getClip();
    const gaitLoop=clip=>/walk|sprint|crouch_fwd/i.test(clip?.name||"");
    if(previous && gaitLoop(previousClip) && gaitLoop(nextClip) &&
       previousClip.duration>0 && nextClip.duration>0){
      // Keep the stride at the same normalized point when changing walk/run
      // loops so the feet do not visibly jump back to the start of a cycle.
      const phase=(previous.time%previousClip.duration)/previousClip.duration;
      next.time=phase*nextClip.duration;
    }else{
      next.reset();
    }

    next.enabled=true;
    next.setLoop(THREE.LoopRepeat,Infinity);
    next.setEffectiveWeight(1);
    const clipName=nextClip.name;
    const locomotionRate=/sprint/i.test(clipName) ? 1.06 :
      /walk/i.test(clipName) ? .96 :
      /crouch/i.test(clipName) ? .92 : 1;
    next.setEffectiveTimeScale(locomotionRate);
    next.play();

    const blend=Math.max(0,fadeSeconds);
    if(previous && blend>0){
      previous.crossFadeTo(next,blend,true);
    }else{
      if(previous) previous.stop();
      next.fadeIn(0);
    }

    activeAction=next;
    action=next;
    return clipName;
  };
  if(actions.Idle_Loop) playAnimation("Idle_Loop",0);

  const flashlight=attachFlashlight(model);
  console.info("[DeepSeeker] Hazmat character ready",{
    rig:template.path,bones:targetMesh?.skeleton?.bones?.length||0,
    retargetedClips:Object.keys(retargetedAnimations),
    mappedBones:Object.keys(animationNameMap).length,flashlight:!!flashlight
  });

  return {
    model,mixer,action,actions,playAnimation,flashlight,
    animations:Object.values(retargetedAnimations),idleClip,rigPath:template.path
  };
}
