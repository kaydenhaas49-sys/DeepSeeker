export const GENERATOR_SKILL_CHECK_CONFIG=Object.freeze({
  requiredHits:3,
  rotationSpeedDegrees:185,
  greatWindowDegrees:8,
  successWindowDegrees:22,
});

export function angularDistanceDegrees(a,b){
  if(!Number.isFinite(a)||!Number.isFinite(b))return Infinity;
  const difference=((a-b+540)%360)-180;
  return Math.abs(difference);
}

export function evaluateGeneratorSkillCheck(
  pointerAngle,
  zoneCenter,
  {
    greatWindowDegrees=GENERATOR_SKILL_CHECK_CONFIG.greatWindowDegrees,
    successWindowDegrees=GENERATOR_SKILL_CHECK_CONFIG.successWindowDegrees
  }={}
){
  if(!Number.isFinite(pointerAngle)||!Number.isFinite(zoneCenter)||
     !Number.isFinite(greatWindowDegrees)||!Number.isFinite(successWindowDegrees)||
     greatWindowDegrees<0||successWindowDegrees<greatWindowDegrees||
     successWindowDegrees>180){
    return "miss";
  }
  const difference=angularDistanceDegrees(pointerAngle,zoneCenter);
  if(difference<=greatWindowDegrees)return "great";
  if(difference<=successWindowDegrees)return "good";
  return "miss";
}

export function createGeneratorSkillZone(random=Math.random){
  const value=Number(random());
  const normalized=Number.isFinite(value)?Math.max(0,Math.min(0.999999,value)):0.5;
  // Avoid the dial's top seam and keep the target window easy to read.
  return 28+normalized*304;
}
