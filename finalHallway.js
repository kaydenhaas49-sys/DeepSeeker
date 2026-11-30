export const FINAL_HALLWAY_LAYOUT=Object.freeze({
  bridgeWidth:9.2,
  trussHeight:4.6,
  entryOffset:35.5,
  supportFrames:6,
  deckPanelLength:3.4,
  lightCount:4
});

export function isInsideFinalHallway(x,z,bounds){
  return Number.isFinite(x)&&Number.isFinite(z)&&Boolean(bounds)&&
    x>bounds.minX&&x<bounds.maxX&&z>bounds.minZ&&z<bounds.maxZ;
}

export function canReleaseFinalHallway(state={}){
  return state?.entered===true&&state?.released!==true;
}

export function hasCrossedFinalHallwayExit({
  released=false,doorOpen=false,playerZ=NaN,backZ=NaN
}={}){
  return released===true&&doorOpen===true&&
    Number.isFinite(playerZ)&&Number.isFinite(backZ)&&playerZ<backZ+1.0;
}
