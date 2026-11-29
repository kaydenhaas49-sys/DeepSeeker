export function getRemoteFlashlightUpdatePlan({stateRenderable,flashlightOn,nearby,lowEnd}={}){
  const refreshPosition=lowEnd!==true||nearby===true;
  return Object.freeze({
    refreshPosition,
    enabled:refreshPosition&&nearby===true&&stateRenderable===true&&flashlightOn===true,
  });
}

export function disposeRemoteFlashlightObjects(scene,remoteLight){
  if(!scene||typeof scene.remove!=="function"||!remoteLight||remoteLight.disposed)return false;
  remoteLight.disposed=true;
  if(remoteLight.light){
    remoteLight.light.visible=false;
    remoteLight.light.intensity=0;
    scene.remove(remoteLight.light);
  }
  if(remoteLight.target)scene.remove(remoteLight.target);
  return true;
}
