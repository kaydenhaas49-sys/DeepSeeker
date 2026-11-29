const EPSILON = 1e-8;
function finiteVector(value) {
  return value && Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z);
}
function normalized(value) {
  if (!finiteVector(value)) return null;
  const length = Math.hypot(value.x, value.y, value.z);
  if (!Number.isFinite(length) || length < EPSILON) return null;
  return { x: value.x / length, y: value.y / length, z: value.z / length };
}
function dot(a, b) { return a.x*b.x + a.y*b.y + a.z*b.z; }
function cross(a, b) {
  return { x:a.y*b.z-a.z*b.y, y:a.z*b.x-a.x*b.z, z:a.x*b.y-a.y*b.x };
}
function projectOntoPlane(value, normal) {
  if (!finiteVector(value)) return null;
  const amount=dot(value,normal);
  return normalized({x:value.x-normal.x*amount,y:value.y-normal.y*amount,z:value.z-normal.z*amount});
}
function rotateAroundAxis(value, axis, angle) {
  const cosine=Math.cos(angle),sine=Math.sin(angle),axisDot=dot(axis,value),axisCross=cross(axis,value);
  return {
    x:value.x*cosine+axisCross.x*sine+axis.x*axisDot*(1-cosine),
    y:value.y*cosine+axisCross.y*sine+axis.y*axisDot*(1-cosine),
    z:value.z*cosine+axisCross.z*sine+axis.z*axisDot*(1-cosine),
  };
}
/** Transport a tangent direction using the shortest rotation between two surface normals. */
export function transportSurfaceForward(previousForward, previousNormal, nextNormal) {
  const from=normalized(previousNormal),to=normalized(nextNormal);
  if(!from||!to)return null;
  const tangent=projectOntoPlane(previousForward,from);
  if(!tangent)return null;
  const axisRaw=cross(from,to),sine=Math.hypot(axisRaw.x,axisRaw.y,axisRaw.z);
  const cosine=Math.max(-1,Math.min(1,dot(from,to)));
  let transported=tangent;
  if(sine>EPSILON){
    const axis={x:axisRaw.x/sine,y:axisRaw.y/sine,z:axisRaw.z/sine};
    transported=rotateAroundAxis(tangent,axis,Math.atan2(sine,cosine));
  }
  // With antiparallel normals the tangent plane is unchanged; retain its heading.
  return projectOntoPlane(transported,to);
}
/** Build an orthonormal right/up/forward frame for a surface-aligned creature. */
export function buildSurfaceFrame(normal, preferredForward, previousForward=null, previousNormal=null) {
  const up=normalized(normal);
  if(!up)return null;
  let forward=projectOntoPlane(preferredForward,up);
  if(!forward)forward=transportSurfaceForward(previousForward,previousNormal,up);
  if(!forward){
    const axis=Math.abs(up.x)<0.72?{x:1,y:0,z:0}:{x:0,y:0,z:1};
    forward=projectOntoPlane(axis,up);
  }
  if(!forward)return null;
  const right=normalized(cross(up,forward));
  if(!right)return null;
  forward=normalized(cross(right,up));
  if(!forward)return null;
  return Object.freeze({right:Object.freeze(right),up:Object.freeze(up),forward:Object.freeze(forward)});
}
