import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

// Optional CC0 models. They never participate in the initial loading gate:
// interaction markers still work if a decorative model request fails.
const ASSETS = Object.freeze({
  poolroom: "https://cdn.3dassets.dev/assets/25335/v1/model.glb",
});

const RELAYS = Object.freeze([
  // Keep the first compass discoverable from the starting region; put the two
  // follow-up relays in opposite outer regions of the finite Backrooms map.
  { id: 0, title: "POCKET COMPASS", x: -80, z: -92, device: "compass" },
  { id: 1, title: "GENERATOR 01", x: 480, z: -480, device: "generator" },
  { id: 2, title: "GENERATOR 02", x: -480, z: 480, device: "generator" },
]);

function makeBox(parent, name, w, h, d, x, y, z, material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}



function addDeviceMesh(parent, name, geometry, material, x=0, y=0, z=0, rotation=[0,0,0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(x,y,z);
  mesh.rotation.set(rotation[0],rotation[1],rotation[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addDeviceTube(parent, name, points, radius, material) {
  const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
  return addDeviceMesh(parent,name,new THREE.TubeGeometry(curve,24,radius,8,false),material);
}

function makeRelayDisplayTexture(relay, active=false, progress=0) {
  const canvas=document.createElement("canvas");
  canvas.width=384;
  canvas.height=192;
  const ctx=canvas.getContext("2d");
  const isGenerator=relay.device==="generator";
  const completed=Math.max(0,Math.min(3,Number(progress)||0));
  ctx.fillStyle="#06100d";
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.strokeStyle=isGenerator?"#38463a":"#436957";
  ctx.lineWidth=5;
  ctx.strokeRect(7,7,370,178);

  if(isGenerator){
    // No labels or decoration: three illuminated repair-state bars only.
    const segmentWidth=82;
    const gap=25;
    const totalWidth=segmentWidth*3+gap*2;
    const left=(canvas.width-totalWidth)/2;
    for(let i=0;i<3;i++){
      const x=left+i*(segmentWidth+gap);
      ctx.fillStyle=(active||i<completed)?"#83c58d":"#263329";
      ctx.fillRect(x,76,segmentWidth,40);
      ctx.strokeStyle="#53634f";
      ctx.lineWidth=2;
      ctx.strokeRect(x,76,segmentWidth,40);
    }
    ctx.beginPath();
    ctx.arc(344,38,9,0,Math.PI*2);
    ctx.fillStyle=active?"#83c58d":"#b46e3d";
    ctx.fill();
  }else{
    ctx.fillStyle="#a7c99f";
    ctx.font="bold 24px monospace";
    ctx.fillText(relay.device==="compass"?"POCKET COMPASS":"RF TRANSMITTER",20,38);
    ctx.fillStyle="#d5ddc2";
    ctx.font="bold 34px monospace";
    ctx.fillText("CH 0"+(relay.id+1),20,91);
    ctx.fillStyle=active?"#8bd39c":"#df9a54";
    ctx.font="bold 22px monospace";
    ctx.fillText(active?"SIGNAL LOCKED":"NO CARRIER",20,127);
    ctx.fillStyle="#345a45";
    for(let i=0;i<14;i++){
      const h=8+((i*17+relay.id*11)%30);
      ctx.fillRect(20+i*24,164-h,12,h);
    }
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=4;
  return texture;
}
function makeDishGeometry(radius=0.23, depth=0.12, radialSegments=12, segments=28) {
  const positions=[];
  const indices=[];
  for(let ring=0;ring<=radialSegments;ring++){
    const t=ring/radialSegments;
    const r=radius*t;
    const z=-depth*(1-t*t);
    for(let segment=0;segment<=segments;segment++){
      const angle=segment/segments*Math.PI*2;
      positions.push(Math.cos(angle)*r,Math.sin(angle)*r,z);
    }
  }
  for(let ring=0;ring<radialSegments;ring++){
    for(let segment=0;segment<segments;segment++){
      const a=ring*(segments+1)+segment;
      const b=a+segments+1;
      indices.push(a,b,a+1,a+1,b,b+1);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createPocketCompassModel() {
  // CAD-matched field instrument: graphite housing, warm ivory dial, satin brass trim, and a separate animated two-colour needle.
  const root = new THREE.Group();
  root.name = "PocketCompassPhysicalModel";

  const caseMetal = new THREE.MeshStandardMaterial({
    color: 0x1a2429, roughness: 0.34, metalness: 0.86
  });
  const darkSteel = new THREE.MeshStandardMaterial({
    color: 0x101619, roughness: 0.48, metalness: 0.78
  });
  const agedBrass = new THREE.MeshStandardMaterial({
    color: 0xc18a40, roughness: 0.31, metalness: 0.78
  });
  const brightBrass = new THREE.MeshStandardMaterial({
    color: 0xd3a45f, roughness: 0.25, metalness: 0.82
  });
  const redNeedle = new THREE.MeshStandardMaterial({
    color: 0xc71912, roughness: 0.28, metalness: 0.48,
    side: THREE.DoubleSide
  });
  const paleNeedle = new THREE.MeshStandardMaterial({
    color: 0xebe7d8, roughness: 0.32, metalness: 0.34,
    side: THREE.DoubleSide
  });

  function addPart(name, geometry, material, x=0, y=0, z=0, rotation=null) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.position.set(x, y, z);
    if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }

  function addHorizontalRing(name, radius, tube, y, material) {
    const ring = addPart(name, new THREE.TorusGeometry(radius, tube, 10, 64),
      material, 0, y, 0, [Math.PI / 2, 0, 0]);
    return ring;
  }

  // A very soft warm point light sits just above the dial. Because the light
  // belongs to the shared model root, it illuminates both the floor pickup and
  // the carried compass without creating a separate player light source.
  const selfLight = new THREE.PointLight(0xffd9a0, 0.55, 0.72, 2);
  selfLight.name = "CompassSelfIllumination";
  selfLight.position.set(0, 0.17, 0);
  selfLight.castShadow = false;
  root.add(selfLight);

  // A genuinely thick, stepped metal case rather than a flat coin.
  addPart("CompassLowerHousing",
    new THREE.CylinderGeometry(0.178, 0.185, 0.061, 64, 1),
    caseMetal, 0, 0.035, 0);
  addPart("CompassBaseCap",
    new THREE.CylinderGeometry(0.174, 0.177, 0.009, 64),
    darkSteel, 0, 0.008, 0);
  addHorizontalRing("CompassLowerSeam", 0.178, 0.0035, 0.019, agedBrass);
  addHorizontalRing("CompassUpperShoulder", 0.174, 0.0045, 0.064, darkSteel);

  // Short grip flutes around the outer wall make the casing read as machined metal.
  for (let i = 0; i < 36; i++) {
    const angle = (i / 36) * Math.PI * 2;
    const rib = addPart("CompassKnurl_" + i,
      new THREE.BoxGeometry(0.006, 0.024, 0.008),
      darkSteel,
      Math.cos(angle) * 0.181, 0.035, Math.sin(angle) * 0.181,
      [0, -angle, 0]);
    rib.castShadow = true;
  }

  // Dial artwork: warm enamel, degree graduations, cardinal labels and a restrained rose.
  const faceCanvas = document.createElement("canvas");
  faceCanvas.width = 1024;
  faceCanvas.height = 1024;
  const ctx = faceCanvas.getContext("2d");
  const center = 512;
  const paper = ctx.createRadialGradient(center, center, 30, center, center, 500);
  paper.addColorStop(0, "#f3edda");
  paper.addColorStop(0.72, "#e7ddc1");
  paper.addColorStop(1, "#c9b994");
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, 1024, 1024);

  ctx.beginPath();
  ctx.arc(center, center, 497, 0, Math.PI * 2);
  ctx.strokeStyle = "#756b52";
  ctx.lineWidth = 9;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(center, center, 473, 0, Math.PI * 2);
  ctx.strokeStyle = "#b3a47e";
  ctx.lineWidth = 3;
  ctx.stroke();

  for (let tick = 0; tick < 60; tick++) {
    const angle = -Math.PI / 2 + tick * Math.PI / 30;
    const major = tick % 5 === 0;
    const medium = tick % 2 === 0;
    const inner = major ? 365 : medium ? 390 : 414;
    const outer = 461;
    ctx.beginPath();
    ctx.moveTo(center + Math.cos(angle) * inner, center + Math.sin(angle) * inner);
    ctx.lineTo(center + Math.cos(angle) * outer, center + Math.sin(angle) * outer);
    ctx.strokeStyle = major ? "#39392f" : medium ? "#69634f" : "#8e856d";
    ctx.lineWidth = major ? 6 : medium ? 3.5 : 2;
    ctx.stroke();
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const directions = [
    ["N", 0, "#c71912", 60],
    ["E", 90, "#303a3e", 48],
    ["S", 180, "#303a3e", 48],
    ["W", 270, "#303a3e", 48]
  ];
  for (const [label, degrees, color, size] of directions) {
    const angle = (-90 + degrees) * Math.PI / 180;
    const radius = label.length === 1 ? 270 : 235;
    ctx.fillStyle = color;
    ctx.font = "bold " + size + "px Georgia, serif";
    ctx.fillText(label,
      center + Math.cos(angle) * radius,
      center + Math.sin(angle) * radius);
  }

  ctx.beginPath();
  ctx.arc(center, center, 178, 0, Math.PI * 2);
  ctx.strokeStyle = "#9c8b65";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(center, center, 145, 0, Math.PI * 2);
  ctx.strokeStyle = "#c3b48d";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Fine eight-point rose, deliberately behind the moving metal needle.
  for (let point = 0; point < 8; point++) {
    const angle = -Math.PI / 2 + point * Math.PI / 4;
    const outer = point % 2 === 0 ? 132 : 77;
    const innerAngle = angle + Math.PI / 8;
    const nextAngle = angle + Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(center + Math.cos(angle) * outer, center + Math.sin(angle) * outer);
    ctx.lineTo(center + Math.cos(innerAngle) * 26, center + Math.sin(innerAngle) * 26);
    ctx.lineTo(center + Math.cos(nextAngle) * (point % 2 === 0 ? 77 : 132),
      center + Math.sin(nextAngle) * (point % 2 === 0 ? 77 : 132));
    ctx.strokeStyle = point % 2 === 0 ? "#8e3e32" : "#75705c";
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.fillStyle = "#655a43";
  ctx.font = "italic 22px Georgia, serif";
  ctx.fillText("DS  /  FIELD COMPASS", center, 710);

  const faceTexture = new THREE.CanvasTexture(faceCanvas);
  faceTexture.colorSpace = THREE.SRGBColorSpace;
  faceTexture.anisotropy = 8;

  const roseGroup = new THREE.Group();
  roseGroup.name = "CompassRotatingDial";
  root.add(roseGroup);
  const dialBacking = new THREE.Mesh(
    new THREE.CylinderGeometry(0.161, 0.161, 0.006, 64),
    darkSteel
  );
  dialBacking.name = "CompassDialBacking";
  dialBacking.position.y = 0.069;
  dialBacking.castShadow = false;
  roseGroup.add(dialBacking);

  const dial = new THREE.Mesh(
    new THREE.CircleGeometry(0.157, 96),
    new THREE.MeshStandardMaterial({
      map: faceTexture,
      roughness: 0.68,
      metalness: 0.06,
      emissive: 0x241d10,
      emissiveIntensity: 0.14
    })
  );
  dial.name = "CompassEnamelDial";
  dial.rotation.x = -Math.PI / 2;
  dial.position.y = 0.073;
  dial.receiveShadow = true;
  roseGroup.add(dial);

  // Raised brass retaining bezel and individual fasteners.
  addHorizontalRing("PocketCompassBrassBezel", 0.164, 0.009, 0.076, agedBrass);
  addHorizontalRing("CompassInnerBead", 0.153, 0.0018, 0.079, brightBrass);
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const screw = addPart("CompassBezelScrew_" + i,
      new THREE.CylinderGeometry(0.0042, 0.0042, 0.003, 12),
      brightBrass,
      Math.cos(angle) * 0.163, 0.080, Math.sin(angle) * 0.163);
    screw.castShadow = false;
  }

  // The needle is a separate, raised two-piece metal assembly on a visible pivot.
  const needleGroup = new THREE.Group();
  needleGroup.name = "CompassFloatingNeedle";
  needleGroup.position.y = 0.081;
  root.add(needleGroup);

  function makeNeedle(name, points, material) {
    const shape = new THREE.Shape();
    shape.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: 0.003, bevelEnabled: true, bevelSegments: 2,
      steps: 1, bevelSize: 0.0012, bevelThickness: 0.001
    });
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    needleGroup.add(mesh);
    return mesh;
  }

  makeNeedle("CompassNorthNeedle", [
    [0, 0.112], [-0.015, 0.006], [0, 0.021], [0.015, 0.006]
  ], redNeedle);
  makeNeedle("CompassSouthNeedle", [
    [0, -0.103], [0.013, -0.006], [0, -0.021], [-0.013, -0.006]
  ], paleNeedle);

  const pivot = new THREE.Mesh(
    new THREE.SphereGeometry(0.009, 20, 12),
    brightBrass
  );
  pivot.name = "CompassNeedlePivot";
  pivot.position.y = 0.004;
  pivot.castShadow = true;
  needleGroup.add(pivot);
  const pivotCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.012, 0.002, 8, 24),
    agedBrass
  );
  pivotCollar.name = "CompassPivotCollar";
  pivotCollar.rotation.x = Math.PI / 2;
  pivotCollar.position.y = 0.001;
  needleGroup.add(pivotCollar);

  // Shallow clear dome: the needle visibly sits underneath a lens, not on a flat decal.
  const domeGeometry = new THREE.SphereGeometry(
    0.157, 48, 18, 0, Math.PI * 2, 0, Math.PI / 2
  );
  domeGeometry.scale(1, 0.105, 1);
  const dome = new THREE.Mesh(
    domeGeometry,
    new THREE.MeshPhysicalMaterial({
      color: 0xeaf1e9, transparent: true, opacity: 0.16,
      roughness: 0.08, metalness: 0, clearcoat: 1,
      clearcoatRoughness: 0.05, side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  dome.name = "CompassRaisedGlassDome";
  dome.position.y = 0.078;
  dome.renderOrder = 3;
  root.add(dome);

  // Hinge barrel, spring latch and a real carry ring complete the instrument silhouette.
  const hingeBarrel = addPart("CompassCarryHinge",
    new THREE.CylinderGeometry(0.011, 0.011, 0.047, 20),
    agedBrass, -0.178, 0.036, 0, [Math.PI / 2, 0, 0]);
  hingeBarrel.castShadow = true;
  addPart("CompassHingePin",
    new THREE.CylinderGeometry(0.004, 0.004, 0.052, 12),
    darkSteel, -0.178, 0.036, 0, [Math.PI / 2, 0, 0]);
  addPart("CompassLatchBlock",
    new RoundedBoxGeometry(0.034, 0.018, 0.026, 3, 0.004),
    agedBrass, 0, 0.046, -0.181);
  addPart("CompassLatchThumb",
    new RoundedBoxGeometry(0.023, 0.008, 0.012, 3, 0.002),
    brightBrass, 0, 0.058, -0.19);

  addPart("CompassRingMount",
    new RoundedBoxGeometry(0.032, 0.018, 0.024, 3, 0.004),
    agedBrass, -0.185, 0.032, 0);
  const carryRing = addPart("CompassCarryRing",
    new THREE.TorusGeometry(0.032, 0.0055, 10, 36),
    brightBrass, -0.218, 0.032, 0, [Math.PI / 2, 0, 0]);
  carryRing.castShadow = true;

  root.scale.setScalar(0.36); // 13 cm-class casing, including the carry ring.
  root.userData.isPhysicalCompass = true;
  return { root, roseGroup, needleGroup };
}

function buildRelayDevice(station, relay, baseMaterial) {
  const root=new THREE.Group();
  root.name=relay.device==="compass"?"PocketCompassPickup":
    relay.device==="generator"?"ProceduralBackupGenerator":"DetailedSignalTransmitter";
  station.add(root);

  if(relay.device==="compass"){
    const compass = createPocketCompassModel();
    root.add(compass.root);
    return {
      root,
      roseGroup:compass.roseGroup,
      needleGroup:compass.needleGroup,
      setActive(active){root.userData.collected=Boolean(active);}
    };
  }

  const housing=new THREE.MeshStandardMaterial({
    color:0x3d493d,roughness:.78,metalness:.18
  });
  const trim=new THREE.MeshStandardMaterial({
    color:0x202824,roughness:.58,metalness:.54
  });
  const edgeMetal=new THREE.MeshStandardMaterial({
    color:0x77796d,roughness:.45,metalness:.64
  });
  const panelMat=new THREE.MeshStandardMaterial({
    color:0x121916,roughness:.52,metalness:.26
  });
  const rubber=new THREE.MeshStandardMaterial({
    color:0x101512,roughness:.94,metalness:.02
  });
  const caution=new THREE.MeshStandardMaterial({
    color:0x98722e,roughness:.72,metalness:.12
  });
  let screenTexture=makeRelayDisplayTexture(relay,false,0);
  const screenMat=screenTexture
    ?new THREE.MeshBasicMaterial({map:screenTexture,toneMapped:false})
    :panelMat;
  const redLed=new THREE.MeshStandardMaterial({
    color:0xb33a27,emissive:0x601005,emissiveIntensity:.7,roughness:.32
  });
  const greenLed=new THREE.MeshStandardMaterial({
    color:0x58b87e,emissive:0x087432,emissiveIntensity:1.05,roughness:.24
  });
  const amberLed=new THREE.MeshStandardMaterial({
    color:0xe5a64d,emissive:0x82440b,emissiveIntensity:.72,roughness:.28
  });

  let statusLed;
  if(relay.device==="generator"){
    // Enclosed diesel generator scaled to match the simple CAD prop.
    addDeviceMesh(root,"GeneratorSkid",new RoundedBoxGeometry(1.56,.14,1.08,4,.035),
      trim,0,.16,0);
    for(const x of [-.62,.62]){
      for(const z of [-.42,.42]){
        addDeviceMesh(root,"GeneratorRubberFoot",new THREE.CylinderGeometry(.075,.085,.10,12),
          rubber,x,.07,z);
        addDeviceMesh(root,"GeneratorFootBolt",new THREE.CylinderGeometry(.018,.018,.012,10),
          edgeMetal,x,.022,z);
      }
    }
    addDeviceMesh(root,"GeneratorEnclosure",new RoundedBoxGeometry(1.44,.88,.90,5,.055),
      housing,0,.66,0);
    addDeviceMesh(root,"GeneratorTopSeam",new RoundedBoxGeometry(1.48,.035,.93,4,.012),
      trim,0,1.115,0);
    addDeviceMesh(root,"GeneratorTopCover",new RoundedBoxGeometry(1.38,.09,.83,4,.025),
      housing,0,1.17,0);

    // Front control panel: one progress screen, one gauge and two controls.
    addDeviceMesh(root,"GeneratorPanelBezel",new RoundedBoxGeometry(.61,.43,.035,4,.012),
      edgeMetal,-.34,.69,.468);
    addDeviceMesh(root,"GeneratorPanelInset",new RoundedBoxGeometry(.56,.38,.018,4,.008),
      panelMat,-.34,.69,.494);
    addDeviceMesh(root,"GeneratorProgressScreen",new THREE.PlaneGeometry(.49,.29),
      screenMat,-.34,.69,.506);
    statusLed=addDeviceMesh(root,"GeneratorStatusLED",new THREE.SphereGeometry(.025,12,10),
      redLed,.02,.91,.49);
    addDeviceMesh(root,"GeneratorFuelGaugeBezel",new THREE.CylinderGeometry(.078,.078,.025,18),
      edgeMetal,.10,.59,.49,[Math.PI/2,0,0]);
    addDeviceMesh(root,"GeneratorFuelGaugeFace",new THREE.CircleGeometry(.061,18),
      panelMat,.10,.59,.508);
    addDeviceMesh(root,"GeneratorStartButton",new THREE.CylinderGeometry(.045,.05,.035,16),
      amberLed,-.43,.38,.49,[Math.PI/2,0,0]);
    addDeviceMesh(root,"GeneratorStopButton",new THREE.CylinderGeometry(.045,.05,.035,16),
      redLed,-.25,.38,.49,[Math.PI/2,0,0]);

    // Wide front vent grille with simple horizontal slats.
    addDeviceMesh(root,"GeneratorVentFrame",new RoundedBoxGeometry(.55,.45,.028,3,.012),
      trim,.405,.69,.465);
    for(let i=0;i<7;i++){
      addDeviceMesh(root,"GeneratorVentSlat",new RoundedBoxGeometry(.47,.018,.016,2,.006),
        edgeMetal,.405,.51+i*.06,.487);
    }
    // A short caution strip along the lower front edge.
    addDeviceMesh(root,"GeneratorLowerCautionStripe",new THREE.BoxGeometry(1.20,.018,.012),
      caution,0,.27,.462);

    // Raised engine/service cover and fuel cap.
    addDeviceMesh(root,"GeneratorEngineCover",new RoundedBoxGeometry(.73,.15,.52,4,.035),
      trim,-.16,1.295,-.08);
    addDeviceMesh(root,"GeneratorFuelCap",new THREE.CylinderGeometry(.065,.07,.025,16),
      edgeMetal,-.16,1.385,-.08);
    addDeviceMesh(root,"GeneratorFuelCapGrip",new THREE.BoxGeometry(.12,.012,.018),
      trim,-.16,1.403,-.08);

    // Compact vertical exhaust and protective cap.
    addDeviceMesh(root,"GeneratorExhaustPipe",new THREE.CylinderGeometry(.035,.04,.30,14),
      edgeMetal,.48,1.335,-.28);
    addDeviceMesh(root,"GeneratorExhaustTip",new THREE.CylinderGeometry(.05,.04,.025,14),
      trim,.48,1.49,-.28);
    addDeviceMesh(root,"GeneratorExhaustRainCap",new THREE.CylinderGeometry(.075,.075,.014,16),
      edgeMetal,.48,1.51,-.28);

    // Side cooling fan and its four-spoke guard.
    addDeviceMesh(root,"GeneratorSideFanRing",new THREE.TorusGeometry(.205,.012,7,24),
      edgeMetal,.724,.68,-.08,[0,Math.PI/2,0]);
    addDeviceMesh(root,"GeneratorSideFanHub",new THREE.CylinderGeometry(.045,.045,.025,14),
      trim,.738,.68,-.08,[0,0,Math.PI/2]);
    for(let i=0;i<4;i++){
      const angle=i*Math.PI/2;
      const spoke=new THREE.Mesh(new RoundedBoxGeometry(.012,.17,.012,2,.003),edgeMetal);
      spoke.name="GeneratorSideFanSpoke";
      spoke.position.set(.742,.68+Math.cos(angle)*.09,-.08+Math.sin(angle)*.09);
      spoke.rotation.x=angle;
      root.add(spoke);
    }

    // Side service hatch and carrying handle.
    addDeviceMesh(root,"GeneratorSideHatch",new RoundedBoxGeometry(.028,.34,.43,3,.012),
      trim,-.724,.68,-.04);
    addDeviceMesh(root,"GeneratorSideHatchInset",new THREE.BoxGeometry(.012,.27,.35),
      housing,-.744,.68,-.04);
    addDeviceMesh(root,"GeneratorCarryHandle",new THREE.TorusGeometry(.14,.014,6,18),
      edgeMetal,-.47,1.28,.22,[Math.PI/2,0,0]);
  }else{
    // The unused signal-transmitter model keeps its own pedestal.
    addDeviceMesh(station,"SignalRelayPedestal",
      new RoundedBoxGeometry(1.72,.16,1.32,4,.045),baseMaterial,0,.08,0);
    for(const x of [-.72,.72]){
      for(const z of [-.52,.52]){
        addDeviceMesh(root,"PedestalBolt",new THREE.CylinderGeometry(.025,.025,.018,10),
          edgeMetal,x,.165,z);
      }
    }
    addDeviceMesh(root,"TransmitterCabinet",new RoundedBoxGeometry(.91,1.10,.49,5,.045),
      housing,0,.76,0);
    addDeviceMesh(root,"TransmitterFrontPlate",new RoundedBoxGeometry(.73,.84,.035,4,.012),
      panelMat,0,.76,.258);
    addDeviceMesh(root,"TransmitterScreenFrame",new RoundedBoxGeometry(.43,.19,.018,3,.008),
      edgeMetal,-.04,1.075,.283);
    addDeviceMesh(root,"TransmitterSignalScreen",new THREE.PlaneGeometry(.38,.14),
      screenMat,-.04,1.075,.295);
    for(const x of [-.49,.49]){
      addDeviceMesh(root,"CabinetSideRail",new RoundedBoxGeometry(.055,.74,.13,3,.014),
        trim,x,.78,-.055);
    }
    for(let i=0;i<8;i++){
      addDeviceMesh(root,"TransmitterVent",new RoundedBoxGeometry(.045,.012,.012,2,.004),
        rubber,-.24+i*.068,.47,.284);
    }
    for(let i=0;i<3;i++){
      addDeviceMesh(root,"SignalStrengthLED",new THREE.SphereGeometry(.025,12,8),
        i===0?redLed:(i===1?amberLed:greenLed),.22+i*.075,.91,.286);
    }
    statusLed=addDeviceMesh(root,"RelayOnlineLED",new THREE.SphereGeometry(.034,14,10),
      redLed,.25,.67,.288);
    addDeviceMesh(root,"DishMastBase",new THREE.CylinderGeometry(.065,.078,.13,16),
      edgeMetal,-.27,1.385,-.08);
    addDeviceMesh(root,"DishAntennaMast",new THREE.CylinderGeometry(.012,.022,.60,12),
      edgeMetal,-.27,1.73,-.08);
    for(let i=0;i<5;i++){
      const y=1.49+i*.035;
      addDeviceMesh(root,"MastTunerCoil",new THREE.TorusGeometry(.035,.008,6,16),
        amberLed,-.27,y,-.08,[Math.PI/2,0,0]);
    }
    addDeviceTube(root,"DishSupportArm",
      [[-.17,1.39,-.02],[-.05,1.49,.12],[.08,1.59,.27],[.15,1.66,.32]],
      .022,edgeMetal);
    const dishMat=new THREE.MeshStandardMaterial({
      color:0x7d8578,roughness:.5,metalness:.58,side:THREE.DoubleSide
    });
    addDeviceMesh(root,"ParabolicSignalDish",makeDishGeometry(),dishMat,.15,1.70,.43);
    addDeviceMesh(root,"DishOuterRim",new THREE.TorusGeometry(.23,.016,8,32),
      edgeMetal,.15,1.70,.43);
    addDeviceMesh(root,"DishFeedArm",new THREE.CylinderGeometry(.010,.018,.17,10),
      edgeMetal,.15,1.70,.365,[Math.PI/2,0,0]);
    addDeviceMesh(root,"DishFeedHorn",new THREE.SphereGeometry(.035,14,10),
      amberLed,.15,1.70,.465);
    addDeviceMesh(root,"AuxAntennaFoot",new THREE.CylinderGeometry(.035,.045,.07,12),
      edgeMetal,.31,1.35,-.12);
    addDeviceMesh(root,"AuxAntenna",new THREE.CylinderGeometry(.007,.014,.51,10),
      edgeMetal,.31,1.64,-.12);
    addDeviceTube(root,"TransmitterCable",
      [[.47,.56,-.08],[.56,.47,-.11],[.53,.27,-.20],[.34,.22,-.30]],
      .022,rubber);
  }

  return {
    root,
    setActive(active,progress=0){
      const online=Boolean(active);
      const repaired=Math.max(0,Math.min(3,Number(progress)||0));
      if(statusLed)statusLed.material=online?greenLed:redLed;
      if(root.userData.online!==online||root.userData.progress!==repaired){
        root.userData.online=online;
        root.userData.progress=repaired;
        if(screenTexture){
          screenTexture.dispose();
          screenTexture=makeRelayDisplayTexture(relay,online,repaired);
          screenMat.map=screenTexture;
          screenMat.needsUpdate=true;
        }
      }
    }
  };
}


function buildProceduralPoolroomsGateDoor(parent) {
  const door=new THREE.Group();
  door.name="PoolroomsProceduralGateDoor";
  parent.add(door);

  const frameMat=new THREE.MeshStandardMaterial({color:0x26302e,roughness:0.62,metalness:0.58});
  const shellMat=new THREE.MeshStandardMaterial({color:0x52615a,roughness:0.72,metalness:0.38});
  const insetMat=new THREE.MeshStandardMaterial({color:0x26332f,roughness:0.66,metalness:0.46});
  const ribMat=new THREE.MeshStandardMaterial({color:0x78837a,roughness:0.48,metalness:0.66});
  const darkMat=new THREE.MeshStandardMaterial({color:0x0c1412,roughness:0.86,metalness:0.12});
  const cautionMat=new THREE.MeshStandardMaterial({color:0xc39445,roughness:0.58,metalness:0.18});
  const cyanMat=new THREE.MeshStandardMaterial({
    color:0x44d2d5,emissive:0x168e9c,emissiveIntensity:1.3,roughness:0.28,metalness:0.12
  });
  const amberMat=new THREE.MeshStandardMaterial({
    color:0xdca45a,emissive:0x65330b,emissiveIntensity:0.75,roughness:0.32
  });
  const add=(name,w,h,d,x,y,z,material,radius=0.015)=>
    addDeviceMesh(door,name,
      new RoundedBoxGeometry(w,h,d,4,Math.min(radius,Math.min(w,h,d)*0.22)),
      material,x,y,z);

  // A heavy, sealed double-leaf gate fitted to the original doorway opening.
  add("GateFrameLeft",0.12,2.68,0.23,-0.99,1.37,0.11,frameMat,0.018);
  add("GateFrameRight",0.12,2.68,0.23,0.99,1.37,0.11,frameMat,0.018);
  add("GateFrameHeader",2.03,0.14,0.23,0,2.69,0.11,frameMat,0.018);
  add("GateThreshold",1.98,0.09,0.30,0,0.045,0.10,frameMat,0.012);

  for(const side of [-1,1]){
    const x=side*0.435;
    add("GateDoorLeaf",0.84,2.52,0.16,x,1.34,0.095,shellMat,0.026);
    add("GateDoorInset",0.68,2.08,0.035,x,1.38,0.193,insetMat,0.014);
    add("GateDoorInnerPlate",0.57,1.86,0.025,x,1.39,0.218,darkMat,0.009);
    for(const y of [0.57,0.91,1.87,2.21]){
      add("GateReinforcementRib",0.61,0.035,0.028,x,y,0.239,ribMat,0.008);
    }
    add("GateVerticalReinforcement",0.035,2.19,0.032,x+side*0.30,1.36,0.238,ribMat,0.007);
    add("GateStatusLight",0.075,0.16,0.035,x,2.42,0.239,cyanMat,0.012);
    add("GateLockHousing",0.095,0.37,0.075,x-side*0.11,1.29,0.235,frameMat,0.012);
    add("GateLockHandle",0.035,0.22,0.035,x-side*0.11,1.29,0.281,ribMat,0.007);
    for(const y of [0.39,2.29]){
      addDeviceMesh(door,"GateRivet",new THREE.SphereGeometry(0.019,8,6),
        ribMat,x-side*0.31,y,0.242);
      addDeviceMesh(door,"GateRivet",new THREE.SphereGeometry(0.019,8,6),
        ribMat,x+side*0.31,y,0.242);
    }
    for(let i=0;i<4;i++){
      const stripe=addDeviceMesh(door,"GateHazardStripe",
        new THREE.BoxGeometry(0.12,0.022,0.018),
        i%2===0?cautionMat:darkMat,x-0.24+i*0.16,0.20,0.23);
      stripe.rotation.z=-0.48;
    }
  }

  add("GateCentreSeam",0.032,2.43,0.04,0,1.35,0.205,darkMat,0.006);
  for(const x of [-0.76,0.76]){
    add("GateVerticalSignalStrip",0.024,2.20,0.025,x,1.36,0.228,cyanMat,0.006);
    addDeviceMesh(door,"GateWarningLamp",new THREE.SphereGeometry(0.035,12,8),
      amberMat,x,0.24,0.25);
  }
  door.userData.procedural=true;
  return door;
}

function buildProceduralSignalPortal(parent,x,y,z,rotationY=Math.PI) {
  const portal=new THREE.Group();
  portal.name="ProceduralSignalExitPortal";
  portal.position.set(x,y,z);
  portal.rotation.y=rotationY;
  parent.add(portal);

  const frameMat=new THREE.MeshStandardMaterial({color:0x253330,roughness:0.56,metalness:0.62});
  const trimMat=new THREE.MeshStandardMaterial({color:0x718a80,roughness:0.42,metalness:0.72});
  const cyanMat=new THREE.MeshStandardMaterial({
    color:0x4ddce8,emissive:0x1ab3c7,emissiveIntensity:1.1,roughness:0.24,metalness:0.1
  });
  const darkMat=new THREE.MeshBasicMaterial({color:0x02090c,toneMapped:false});
  const add=(name,w,h,d,px,py,pz,material,radius=0.012)=>
    addDeviceMesh(portal,name,
      new RoundedBoxGeometry(w,h,d,4,Math.min(radius,Math.min(w,h,d)*0.22)),
      material,px,py,pz);

  add("SignalExitFrameLeft",0.15,2.78,0.28,-0.96,1.39,0,frameMat,0.025);
  add("SignalExitFrameRight",0.15,2.78,0.28,0.96,1.39,0,frameMat,0.025);
  add("SignalExitFrameHeader",2.06,0.16,0.28,0,2.70,0,frameMat,0.025);
  add("SignalExitThreshold",1.98,0.10,0.34,0,0.05,0.02,frameMat,0.016);
  const exitMesh=addDeviceMesh(portal,"SignalExitVoid",new THREE.PlaneGeometry(1.70,2.48),
    darkMat,0,1.24,0.08);
  add("SignalExitInnerTrimLeft",0.035,2.42,0.04,-0.84,1.24,0.105,cyanMat,0.008);
  add("SignalExitInnerTrimRight",0.035,2.42,0.04,0.84,1.24,0.105,cyanMat,0.008);
  add("SignalExitInnerTrimTop",1.72,0.035,0.04,0,2.49,0.105,cyanMat,0.008);

  const bars=[];
  for(let i=0;i<11;i++){
    const width=0.28+((i*7)%6)*0.16;
    const x=Math.sin(i*1.71)*0.20;
    const py=0.19+i*0.205;
    const material=new THREE.MeshBasicMaterial({
      color:i%3===0?0x7bf2ed:0x28a9c3,
      transparent:true,opacity:0.42,depthWrite:false,toneMapped:false
    });
    const mesh=addDeviceMesh(portal,"SignalExitScanBar",
      new RoundedBoxGeometry(width,0.014,0.014,3,0.005),
      material,x,py,0.112);
    bars.push({mesh,material,phase:i*0.71,baseX:x});
  }

  for(const x of [-0.67,-0.50,-0.33,0.33,0.50,0.67]){
    add("SignalExitSideTick",0.025,0.055,0.018,x,
      0.22+((Math.abs(x)*100)%4)*0.24,0.12,trimMat,0.005);
  }
  const light=new THREE.PointLight(0x39cfe3,0.85,6.5,2);
  light.position.set(0,1.25,0.22);
  light.castShadow=false;
  portal.add(light);
  portal.userData.procedural=true;
  return {root:portal,bars,light,exitMesh};
}

function placeModelOnFloor(model, { x = 0, z = 0, scale = 1, rotationY = 0 } = {}) {
  model.scale.setScalar(scale);
  model.rotation.y = rotationY;
  model.position.set(0, 0, 0);
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.set(x - center.x, -bounds.min.y, z - center.z);
  model.updateMatrixWorld(true);
  return model;
}

export class StoryMissionWorld {
  constructor({ scene, world, loader }) {
    this.scene = scene;
    this.world = world;
    this.loader = loader;
    this.root = new THREE.Group();
    this.root.name = "DeepSeekerStoryMission";
    this.root.visible = false;
    world.root.add(this.root);

    this.poolroomsRoot = new THREE.Group();
    this.poolroomsRoot.name = "DeepSeekerPoolrooms";
    this.poolroomsRoot.visible = false;
    scene.add(this.poolroomsRoot);

    this.interactables = [];
    this.relayCards = [];
    this.relayDevices = [];
    this.poolroomsDoorInteractable = null;
    this.poolroomsExitMesh = null;
    this.poolroomsLoaded = false;
    this.poolroomsLoadPromise = null;
    this.signalBeacons = [];
    this.signalClock = 0;
    this.signalTrackMaterial = null;
    this.portalSignalBars = [];
    this.portalSignalLight = null;
    this.lastGateUnlocked = false;
    this.templates = new Map();
    this.built = false;
    this.buildPromise = null;
    this.lastLoadError = "";
    this.gateDoorBounds = null;
    this.gateSideBounds = [];
    this.poolroomsBounds = [];
    this.poolBasinBounds = [];

    // Collision meshes for the poolroom are deliberately separate from its
    // render models. They keep the nine shallow basins out of the walkable deck.
    const outerMinX = -14.25, outerMaxX = 14.25;
    const outerMinZ = -4.55, outerMaxZ = 18.45;
    const wallThickness = 0.55;
    this.poolroomsBounds.push(
      { minX: outerMinX - wallThickness, maxX: outerMinX, minZ: outerMinZ - wallThickness, maxZ: outerMaxZ + wallThickness },
      { minX: outerMaxX, maxX: outerMaxX + wallThickness, minZ: outerMinZ - wallThickness, maxZ: outerMaxZ + wallThickness },
      { minX: outerMinX, maxX: outerMaxX, minZ: outerMinZ - wallThickness, maxZ: outerMinZ },
      { minX: outerMinX, maxX: outerMaxX, minZ: outerMaxZ, maxZ: outerMaxZ + wallThickness }
    );
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 3; column++) {
        const centerX = (column - 1) * 9.6;
        const centerZ = row * 6.5888 + 1.0;
        this.poolBasinBounds.push({
          minX: centerX - 3.0, maxX: centerX + 3.0,
          minZ: centerZ - 1.7, maxZ: centerZ + 1.7
        });
      }
    }
    this.poolroomsBounds.push(...this.poolBasinBounds);
  }

  loadModel(key) {
    if (this.templates.has(key)) return this.templates.get(key);
    const url = ASSETS[key];
    const promise = new Promise((resolve, reject) => {
      this.loader.load(url, resolve, undefined, reject);
    });
    this.templates.set(key, promise);
    promise.catch(error => {
      if (this.templates.get(key) === promise) this.templates.delete(key);
      this.lastLoadError = String(error?.message || error || "Asset failed to load");
      console.warn("[DeepSeeker] Optional mission model failed:", key, error);
    });
    return promise;
  }

  _signTexture(title, subtitle, status = "ACTIVE") {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0a100e";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#1b2b23";
    ctx.fillRect(12, 12, canvas.width - 24, canvas.height - 24);
    ctx.strokeStyle = "#78917a";
    ctx.lineWidth = 4;
    ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32);
    ctx.fillStyle = "#b7c8b9";
    ctx.font = "bold 23px monospace";
    ctx.textAlign = "center";
    ctx.fillText(String(title).slice(0, 32), 256, 66);
    ctx.fillStyle = "#e1e3d7";
    ctx.font = "20px monospace";
    ctx.fillText(String(subtitle).slice(0, 38), 256, 126);
    ctx.fillStyle = status === "LOCKED" || status === "OFFLINE" ? "#ee6565" : "#79e6a2";
    ctx.font = "bold 20px monospace";
    ctx.fillText(String(status).slice(0, 24), 256, 190);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  _addSign(parent, options) {
    const {
      x, y = 1.65, z, rotationY = 0, width = 1.5, height = 0.76,
      title, subtitle, status = "ACTIVE", interactable, register = true,
    } = options;
    const texture = this._signTexture(title, subtitle, status);
    const material = new THREE.MeshBasicMaterial({
      map: texture, side: THREE.DoubleSide, toneMapped: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    mesh.name = "MissionInteractableSign";
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotationY;
    mesh.userData.interactable = interactable;
    mesh.renderOrder = 4;
    parent.add(mesh);
    const card = { mesh, material, texture, config: { title, subtitle, status } };
    if (register) this.interactables.push(mesh);
    return card;
  }

  _updateCard(card, title, subtitle, status) {
    if (!card) return;
    card.texture.dispose();
    card.texture = this._signTexture(title, subtitle, status);
    card.material.map = card.texture;
    card.material.needsUpdate = true;
    card.config = { title, subtitle, status };
  }

  async build() {
    if (this.buildPromise) return this.buildPromise;
    this.buildPromise = this._build();
    return this.buildPromise;
  }

  async _build() {
    if (this.built) return;
    this.built = true;
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x303831, roughness: 0.82, metalness: 0.2 });
    const gateMat = new THREE.MeshStandardMaterial({ color: 0x6d766b, roughness: 0.8, metalness: 0.12 });
    const gateBarrierMat = new THREE.MeshStandardMaterial({ color: 0x373e38, roughness: 0.9 });

    // A small set of claw gouges is embedded just above the floor along
    // the approach to the compass. Keeping them on the floor avoids floating
    // marks when procedural corridor walls are absent or offset.
    const scratchGroove = new THREE.MeshBasicMaterial({
      color: 0x332b1d, transparent: true, opacity: 0.72,
      depthWrite: false, side: THREE.DoubleSide, toneMapped: false
    });
    const scratchTrail = [-54, -67, -79, -87];
    for (let groupIndex = 0; groupIndex < scratchTrail.length; groupIndex++) {
      const centerZ = scratchTrail[groupIndex];
      for (let slash = 0; slash < 3; slash++) {
        const groove = new THREE.Mesh(
          new THREE.BoxGeometry(0.045, 0.009, 0.52 + (slash % 2) * 0.12),
          scratchGroove
        );
        groove.name = "CompassApproachClawScratch";
        groove.position.set(-80 + (slash - 1) * 0.24, 0.014, centerZ + (slash - 1) * 0.10);
        groove.rotation.y = (slash - 1) * 0.10 + (groupIndex % 2 ? -0.04 : 0.04);
        groove.renderOrder = 2;
        groove.castShadow = false;
        groove.receiveShadow = false;
        this.root.add(groove);
      }
    }

    for (const relay of RELAYS) {
      const station = new THREE.Group();
      station.name = "StoryRelay_" + relay.id;
      station.position.set(relay.x, 0, relay.z);
      this.root.add(station);
      const device=buildRelayDevice(station,relay,darkMetal);
      this.relayDevices.push(device);
      device.root.userData.interactable = {
        type: relay.device==="generator" ? "storyGenerator" : "storyRelay",
        relayIndex: relay.id,
        prompt: relay.id === 0 ? "Pick up the pocket compass" : "Repair " + relay.title,
      };
      // Raycast the actual device meshes; the overhead sign is no longer needed.
      this.interactables.push(device.root);
    }

    const gate = new THREE.Group();
    gate.name = "PoolroomsLockedDoor";
    gate.position.set(-80, 0, -472);
    this.root.add(gate);

    // A wall, jamb and lintel make the door a real threshold across the clear
    // route, instead of a freestanding prop that players can simply walk around.
    makeBox(gate, "PoolroomsGateLeftWall", 6.15, 3.3, 0.42, -4.125, 1.65, 0, gateMat);
    makeBox(gate, "PoolroomsGateRightWall", 6.15, 3.3, 0.42, 4.125, 1.65, 0, gateMat);
    makeBox(gate, "PoolroomsGateLintel", 2.1, 0.55, 0.42, 0, 3.025, 0, gateMat);
    const x = -80, z = -472, depth = 0.42;
    this.gateSideBounds = [
      { minX: x - 7.2, maxX: x - 1.05, minZ: z - depth * 0.5, maxZ: z + depth * 0.5 },
      { minX: x + 1.05, maxX: x + 7.2, minZ: z - depth * 0.5, maxZ: z + depth * 0.5 },
    ];
    this.gateDoorBounds = {
      minX: x - 1.05, maxX: x + 1.05,
      minZ: z - depth * 0.5, maxZ: z + depth * 0.5
    };
    this.world.boundaryWallBounds.push(...this.gateSideBounds, this.gateDoorBounds);

    // Keep the sealed exit free of signage. The physical door leaves receive
    // the interaction target, so no invisible sign or overlay is needed.
    const gateDoor = buildProceduralPoolroomsGateDoor(gate);
    this.poolroomsDoorInteractable = {
      type: "poolroomsDoor",
      prompt: "The Poolrooms door has no power",
    };
    for (const leaf of gateDoor.children.filter(child => child.name === "GateDoorLeaf")) {
      leaf.userData.interactable = this.poolroomsDoorInteractable;
      this.interactables.push(leaf);
    }

    this._buildPoolroomsArchitecture();
    this.syncState({ relays: [false, false, false], breakerSolved: false });
  }

  _buildPoolroomsArchitecture() {
    const root = this.poolroomsRoot;
    const wall = new THREE.MeshStandardMaterial({ color: 0x8eb9b7, roughness: 0.86 });
    const floor = new THREE.MeshStandardMaterial({ color: 0x8ca9a4, roughness: 0.56, metalness: 0.02 });
    makeBox(root, "PoolroomsLeftDryWalkway", 1.7, 0.12, 23.0, -13.35, -0.14, 6.95, floor);
    makeBox(root, "PoolroomsRightDryWalkway", 1.7, 0.12, 23.0, 13.35, -0.14, 6.95, floor);
    makeBox(root, "PoolroomsEntryDeck", 28.8, 0.12, 1.9, 0, -0.14, -3.45, floor);
    makeBox(root, "PoolroomsExitDeck", 28.8, 0.12, 1.7, 0, -0.14, 17.55, floor);
    makeBox(root, "PoolroomsCrosswalkWest", 3.35, 0.12, 23.0, -4.8, -0.14, 6.95, floor);
    makeBox(root, "PoolroomsCrosswalkEast", 3.35, 0.12, 23.0, 4.8, -0.14, 6.95, floor);
    makeBox(root, "PoolroomsNorthWall", 28.8, 5.9, 0.36, 0, 2.9, -4.55, wall);
    makeBox(root, "PoolroomsSouthWall", 28.8, 5.9, 0.36, 0, 2.9, 18.45, wall);
    makeBox(root, "PoolroomsWestWall", 0.36, 5.9, 23.0, -14.25, 2.9, 6.95, wall);
    makeBox(root, "PoolroomsEastWall", 0.36, 5.9, 23.0, 14.25, 2.9, 6.95, wall);
    this._buildPoolroomSignalPath(root);
  }

  _buildPoolroomSignalPath(root) {
    const baseMat=new THREE.MeshStandardMaterial({color:0x26312f,roughness:0.65,metalness:0.48});
    const trimMat=new THREE.MeshStandardMaterial({color:0x657971,roughness:0.42,metalness:0.68});
    const mastMat=new THREE.MeshStandardMaterial({color:0x354540,roughness:0.52,metalness:0.56});
    const trackMat=new THREE.MeshBasicMaterial({
      color:0x277c89,transparent:true,opacity:0.48,toneMapped:false
    });
    this.signalTrackMaterial=trackMat;

    // Beacons are generated along the crosswalk, then turn toward the exit deck.
    const points=[
      {x:5.82,z:-1.35},
      {x:5.82,z:2.0},
      {x:5.82,z:5.5},
      {x:5.82,z:9.0},
      {x:5.82,z:12.5},
      {x:5.82,z:15.7},
      {x:7.35,z:17.12},
      {x:9.25,z:17.12},
      {x:10.55,z:17.12},
    ];
    const add=(parent,name,geometry,material,x,y,z)=>{
      const mesh=new THREE.Mesh(geometry,material);
      mesh.name=name;
      mesh.position.set(x,y,z);
      mesh.castShadow=false;
      mesh.receiveShadow=false;
      parent.add(mesh);
      return mesh;
    };

    points.forEach((point,index)=>{
      const beacon=new THREE.Group();
      beacon.name="ProceduralPoolroomSignalBeacon_"+String(index+1).padStart(2,"0");
      beacon.position.set(point.x,-0.08,point.z);
      root.add(beacon);
      add(beacon,"SignalBeaconBase",new RoundedBoxGeometry(0.36,0.12,0.32,4,0.025),
        baseMat,0,0.06,0);
      add(beacon,"SignalBeaconMast",new THREE.CylinderGeometry(0.035,0.052,0.29,10),
        mastMat,0,0.235,0);
      add(beacon,"SignalBeaconCap",new THREE.CylinderGeometry(0.095,0.12,0.06,14),
        trimMat,0,0.40,0);

      const lensMaterial=new THREE.MeshStandardMaterial({
        color:0x55e6ed,emissive:0x1aaabb,emissiveIntensity:1.1,
        roughness:0.24,metalness:0.08
      });
      add(beacon,"SignalBeaconLens",new RoundedBoxGeometry(0.12,0.18,0.065,4,0.018),
        lensMaterial,0,0.51,0.025);
      for(const y of [0.16,0.34]){
        const ring=new THREE.Mesh(new THREE.TorusGeometry(0.105,0.009,6,18),lensMaterial);
        ring.name="SignalBeaconRing";
        ring.rotation.x=Math.PI/2;
        ring.position.set(0,y,0);
        ring.castShadow=false;
        beacon.add(ring);
      }

      let light=null;
      if(index%2===0){
        light=new THREE.PointLight(0x3bd5e8,0.30,4.6,2);
        light.position.set(0,0.47,0);
        light.castShadow=false;
        beacon.add(light);
      }
      this.signalBeacons.push({lensMaterial,light,phase:index*0.82,baseIntensity:0.30});
    });

    const firstZ=-1.35,lastZ=15.7;
    add(root,"ProceduralSignalTrackLong",new THREE.BoxGeometry(0.028,0.012,lastZ-firstZ),
      trackMat,5.82,-0.071,(firstZ+lastZ)/2);
    const trackStart=5.82,trackEnd=12.15;
    add(root,"ProceduralSignalTrackTurn",new THREE.BoxGeometry(trackEnd-trackStart,0.012,0.028),
      trackMat,(trackStart+trackEnd)/2,-0.071,17.12);
  }



  _syncGate(state) {
    const relays = Array.isArray(state?.relays) ? state.relays : [];
    const unlocked = Boolean(
      state?.poolroomsUnlocked ||
      (relays.length >= 3 && relays.slice(0, 3).every(Boolean) &&
        state?.breakerSolved)
    );
    const generatorProgress=Array.isArray(state?.generatorProgress)
      ?state.generatorProgress:[0,0];
    for (let i = 0; i < this.relayDevices.length; i++) {
      const active = Boolean(relays[i]);
      const device = this.relayDevices[i];
      const progress=i>0?Math.max(0,Math.min(3,Number(generatorProgress[i-1])||0)):0;
      device?.setActive(active,progress);
      const interactable = device?.root?.userData?.interactable;
      if (interactable) {
        interactable.prompt = active
          ? (i === 0 ? "Pocket compass already collected" : RELAYS[i].title + " powered")
          : (i === 0 ? "Pick up the pocket compass" :
            progress>0 ? "Continue repairing "+RELAYS[i].title+" · "+progress+"/3"
              : "Repair "+RELAYS[i].title);
      }
      // Picking up the compass removes the loose floor item from the world.
      if (i === 0 && device?.root?.parent) device.root.parent.visible = !active;
    }
    if (this.poolroomsDoorInteractable) {
      this.poolroomsDoorInteractable.prompt = unlocked
        ? "Finish the beta test"
        : "The Poolrooms door has no power";
    }
    // The Poolrooms are future content. Even after the demo objectives are
    // complete, retain the physical gate collider and never play its open animation.
    if (this.gateDoorBounds && !this.world.boundaryWallBounds.includes(this.gateDoorBounds)) {
      this.world.boundaryWallBounds.push(this.gateDoorBounds);
    }
    this.lastGateUnlocked = unlocked;
  }

  syncState(state, { tutorialActive = false, poolroomsActive = false, missionVisible = true } = {}) {
    this.root.visible = Boolean(missionVisible && !tutorialActive && !poolroomsActive);
    this.poolroomsRoot.visible = Boolean(poolroomsActive && this.poolroomsLoaded);
    const relays = Array.isArray(state?.relays) ? state.relays : [];
    this._syncGate({ ...state, relays });
  }

  getInteractables() {
    if (!this.root.visible) return [];
    return this.interactables.filter(object => {
      let node = object;
      while (node) {
        if (!node.visible) return false;
        node = node.parent;
      }
      return true;
    });
  }

  getRelayLocations() {
    return RELAYS.map(item => ({ id: item.id, x: item.x, z: item.z, title: item.title }));
  }

  update(dt) {
    if(!Number.isFinite(dt)||dt<=0) return;
    this.signalClock+=Math.min(dt,0.1);
    if(!this.poolroomsRoot.visible) return;

    for(const beacon of this.signalBeacons){
      const wave=0.5+0.5*Math.sin(this.signalClock*2.15+beacon.phase);
      beacon.lensMaterial.emissiveIntensity=0.75+1.3*wave;
      if(beacon.light) beacon.light.intensity=beacon.baseIntensity*(0.55+0.85*wave);
    }
    for(const bar of this.portalSignalBars){
      const wave=0.5+0.5*Math.sin(this.signalClock*2.4+bar.phase);
      bar.material.opacity=0.20+0.68*wave;
      bar.mesh.position.x=bar.baseX+Math.sin(this.signalClock*1.7+bar.phase)*0.025;
    }
    if(this.portalSignalLight){
      this.portalSignalLight.intensity=0.55+0.45*(0.5+0.5*Math.sin(this.signalClock*1.85));
    }
    if(this.signalTrackMaterial){
      this.signalTrackMaterial.opacity=0.30+0.24*(0.5+0.5*Math.sin(this.signalClock*1.4));
    }
  }

  async enterPoolrooms() {
    if (this.poolroomsLoadPromise) return this.poolroomsLoadPromise;
    this.poolroomsLoadPromise = this._buildPoolrooms();
    try {
      await this.poolroomsLoadPromise;
      return true;
    } catch (error) {
      this.poolroomsLoadPromise = null;
      this.lastLoadError = String(error?.message || error || "Poolrooms model failed to load");
      console.error("[DeepSeeker] Poolrooms could not load:", error);
      return false;
    }
  }

  async _buildPoolrooms() {
    if (this.poolroomsLoaded) return;
    const gltf = await this.loadModel("poolroom");
    const source = gltf.scene;
    const group = this.poolroomsRoot;

    // A 3x3 tile of real, textured poolroom modules. Repetition makes a
    // navigable indoor pool complex rather than replacing the hero architecture
    // with primitive placeholder rooms.
    const moduleScale = 1.6;
    const stepX = 6 * moduleScale;
    const stepZ = 4.118 * moduleScale;
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 3; column++) {
        const instance = source.clone(true);
        instance.name = "PoolroomHall_" + row + "_" + column;
        const rotationY = (row + column) % 2 === 1 ? Math.PI : 0;
        placeModelOnFloor(instance, {
          x: (column - 1) * stepX,
          z: row * stepZ + 1.0,
          scale: moduleScale,
          rotationY
        });
        group.add(instance);
      }
    }

    const exitPortal=buildProceduralSignalPortal(group,12.15,-0.08,17.02,Math.PI);
    this.portalSignalBars=exitPortal.bars;
    this.portalSignalLight=exitPortal.light;
    this.poolroomsExitMesh=exitPortal.exitMesh;
    this.poolroomsExitMesh.userData.interactable={
      type:"poolroomsExit",
      prompt:"Finish the beta test",
    };
    this.poolroomsLoaded = true;
  }

  getPoolroomsCollisionBoxes() {
    return this.poolroomsBounds;
  }

  getPoolroomsExitInteractable() {
    return this.poolroomsExitMesh || null;
  }
}
