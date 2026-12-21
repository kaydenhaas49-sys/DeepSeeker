import * as THREE from "three";

const STORAGE_KEY="deepseeker-arachnophobia-mode";

let duckTexture=null;
let duckTexturePromise=null;
const pendingDuckMaterials=new Set();

export function preloadDuckTexture(){
  if(duckTexture) return Promise.resolve(duckTexture);
  if(duckTexturePromise) return duckTexturePromise;

  duckTexturePromise=new Promise((resolve,reject)=>{
    new THREE.TextureLoader().load(
      "./assets/rubber-duck.svg",
      texture=>{
        texture.colorSpace=THREE.SRGBColorSpace;
        duckTexture=texture;
        for(const material of pendingDuckMaterials){
          material.map=texture;
          material.needsUpdate=true;
        }
        pendingDuckMaterials.clear();
        resolve(texture);
      },
      undefined,
      reject
    );
  });

  return duckTexturePromise;
}

export function getArachnophobiaMode(){
  try{
    return localStorage.getItem(STORAGE_KEY)==="1";
  }catch{
    return false;
  }
}

export function setArachnophobiaMode(enabled){
  try{
    localStorage.setItem(STORAGE_KEY,enabled?"1":"0");
  }catch{}
  return Boolean(enabled);
}

export function createFunnyDuckEntity(){
  const root=new THREE.Group();
  root.name="ArachnophobiaDuck";
  root.scale.setScalar(1.0);

  // The rubber-duck artwork is preloaded behind the startup screen. If a duck
  // is created before it finishes, the shared promise attaches the texture.
  const material=new THREE.SpriteMaterial({
    map:duckTexture,
    transparent:true,
    depthTest:true,
    depthWrite:true,
    sizeAttenuation:true
  });
  if(!duckTexture){
    pendingDuckMaterials.add(material);
    preloadDuckTexture().catch(error=>{
      console.error("[DeepSeeker] Rubber duck texture failed to load:",error);
    });
  }

  const sprite=new THREE.Sprite(material);
  sprite.name="RubberDuckImage";
  sprite.scale.set(5.4,4.5,1);
  sprite.position.y=2.25;
  root.add(sprite);

  root.userData.entityReplacement="rubber-duck";
  root.userData.entityLabel="RUBBER DUCK";
  return root;
}
