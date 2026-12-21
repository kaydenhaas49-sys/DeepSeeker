// textures.js — procedural canvas textures (no external assets).
// Every surface in the backrooms is drawn here at startup:
//   wall    — aged yellow wallpaper with a faded botanical print
//   floor   — warm beige carpet with fine noise
//   ceiling — off-white drop tiles with a dark grid
//   panel   — fluorescent fixture: dark frame + warm-white diffuser
import * as THREE from "three";

function canvasTexture(canvas, anisotropy) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

// Deterministic small PRNG so textures look the same every load.
function rng32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Blend the horizontal repeat edges of procedural wallpaper.
// The wall UVs repeat along wall length; mismatched border pixels can look like black hairlines.
function blendHorizontalTextureEdges(canvas, blend = 20) {
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  const image = ctx.getImageData(0, 0, width, height);
  const source = new Uint8ClampedArray(image.data);
  const channels = 4;
  const edgeWidth = Math.min(blend, Math.floor(width / 2));

  for (let y = 0; y < height; y++) {
    for (let d = 0; d < edgeWidth; d++) {
      const left = (y * width + d) * channels;
      const right = (y * width + (width - 1 - d)) * channels;
      const amount = 1 - d / edgeWidth;
      for (let channel = 0; channel < 3; channel++) {
        const average = (source[left + channel] + source[right + channel]) * 0.5;
        image.data[left + channel] = Math.round(
          source[left + channel] * (1 - amount) + average * amount
        );
        image.data[right + channel] = Math.round(
          source[right + channel] * (1 - amount) + average * amount
        );
      }
    }
  }

  ctx.putImageData(image, 0, 0);
  return canvas;
}

function makeWallpaper() {
  // Match the wall texture to the real-world 4 m x 9 m wall UVs. A taller
  // canvas keeps the printed motif the same size in both directions.
  const S = 512;
  const H = 1152;
  const CELL = 32;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = H;
  const g = c.getContext("2d");
  const rnd = rng32(101);

  // Warm, aged yellow paper rather than a flat, saturated mustard color.
  g.fillStyle = "#c2af59";
  g.fillRect(0, 0, S, H);

  // Broad, very soft patches of faded pigment. Copy marks over the horizontal
  // edge so the texture still joins cleanly when the wallpaper repeats.
  for (let i = 0; i < 56; i++) {
    const x = rnd() * S;
    const y = rnd() * H;
    const r = 22 + rnd() * 74;
    const light = rnd() > 0.53;
    const alpha = 0.018 + rnd() * 0.036;
    for (const ox of [-S, 0, S]) {
      const px = x + ox;
      const grad = g.createRadialGradient(px, y, 0, px, y, r);
      grad.addColorStop(0, light
        ? "rgba(245,227,157," + alpha + ")"
        : "rgba(101,84,34," + alpha + ")");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.fillRect(px - r, y - r, r * 2, r * 2);
    }
  }

  // Faded vintage wallpaper print: a small botanical/diamond repeat. Keep the
  // ink muted and imperfect so it reads as old paper, not a crisp game grid.
  for (let y = CELL / 2; y < H; y += CELL) {
    for (let x = CELL / 2; x < S; x += CELL) {
      const px = x + (rnd() - 0.5) * 2.0;
      const py = y + (rnd() - 0.5) * 2.0;
      const wear = rnd();
      if (wear < 0.09) continue; // occasional faded-away print
      const ink = 0.075 + rnd() * 0.075;
      g.lineWidth = 0.8 + rnd() * 0.45;
      g.strokeStyle = "rgba(103,88,42," + ink + ")";
      g.beginPath();
      g.moveTo(px, py - 11);
      g.lineTo(px + 7, py);
      g.lineTo(px, py + 11);
      g.lineTo(px - 7, py);
      g.closePath();
      g.stroke();

      // Four rounded petals and a tiny center make the repeat feel more like
      // faded printed wallpaper than a row of identical diamonds.
      g.beginPath();
      g.moveTo(px, py - 8);
      g.bezierCurveTo(px + 5, py - 5, px + 5, py - 2, px, py);
      g.bezierCurveTo(px - 5, py - 2, px - 5, py - 5, px, py - 8);
      g.moveTo(px, py + 8);
      g.bezierCurveTo(px + 5, py + 5, px + 5, py + 2, px, py);
      g.bezierCurveTo(px - 5, py + 2, px - 5, py + 5, px, py + 8);
      g.moveTo(px - 6, py);
      g.bezierCurveTo(px - 3, py - 4, px - 1, py - 4, px, py);
      g.bezierCurveTo(px - 1, py + 4, px - 3, py + 4, px - 6, py);
      g.moveTo(px + 6, py);
      g.bezierCurveTo(px + 3, py - 4, px + 1, py - 4, px, py);
      g.bezierCurveTo(px + 1, py + 4, px + 3, py + 4, px + 6, py);
      g.stroke();

      if (rnd() > 0.43) {
        g.fillStyle = "rgba(239,220,145," + (0.08 + rnd() * 0.09) + ")";
        g.fillRect(px - 1, py - 1, 2, 2);
      }
    }
  }

  // Uneven, translucent vertical fading and old damp marks. These are
  // individual soft smudges, never continuous stripes across the wall.
  for (let i = 0; i < 42; i++) {
    const x = rnd() * S;
    const width = 3 + rnd() * 13;
    const top = rnd() * (H - 180);
    const height = 65 + rnd() * 240;
    const grad = g.createLinearGradient(x, top, x + width, top + height);
    grad.addColorStop(0, "rgba(76,62,25,0)");
    grad.addColorStop(0.28, "rgba(76,62,25," + (0.018 + rnd() * 0.025) + ")");
    grad.addColorStop(0.68, "rgba(76,62,25," + (0.012 + rnd() * 0.021) + ")");
    grad.addColorStop(1, "rgba(76,62,25,0)");
    g.fillStyle = grad;
    g.fillRect(x, top, width, height);
  }

  // Damp, failed wallpaper: broad mildew blooms and long water trails.
  for (let i = 0; i < 18; i++) {
    const x = 28 + rnd() * (S - 56);
    const y = 40 + rnd() * (H - 80);
    const r = 18 + rnd() * 78;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, "rgba(43,43,34," + (0.10 + rnd() * 0.12) + ")");
    grad.addColorStop(0.62, "rgba(58,57,43," + (0.045 + rnd() * 0.055) + ")");
    grad.addColorStop(1, "rgba(38,39,31,0)");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  for (let i = 0; i < 22; i++) {
    const x = 22 + rnd() * (S - 44);
    const top = rnd() * (H * 0.72);
    const length = 70 + rnd() * 420;
    const width = 1.5 + rnd() * 7.5;
    const grad = g.createLinearGradient(x, top, x + (rnd() - 0.5) * 7, top + length);
    grad.addColorStop(0, "rgba(36,39,31,0)");
    grad.addColorStop(0.12, "rgba(43,44,34," + (0.12 + rnd() * 0.10) + ")");
    grad.addColorStop(0.78, "rgba(45,43,33," + (0.07 + rnd() * 0.08) + ")");
    grad.addColorStop(1, "rgba(38,38,31,0)");
    g.fillStyle = grad;
    g.fillRect(x - width * 0.5, top, width, length);
    if (rnd() > 0.48) {
      g.fillStyle = "rgba(39,40,31,0.18)";
      g.fillRect(x - width * 0.18, top + length * 0.72, width * 0.38, 12 + rnd() * 22);
    }
  }

  // Torn sections expose a darker adhesive layer and grey plaster underneath.
  for (let i = 0; i < 9; i++) {
    const cx = 40 + rnd() * (S - 80);
    const cy = 150 + rnd() * (H - 300);
    const w = 34 + rnd() * 105;
    const h = 38 + rnd() * 170;
    const count = 7 + Math.floor(rnd() * 5);
    const points = [];
    for (let p = 0; p < count; p++) {
      const angle = -Math.PI / 2 + p / count * Math.PI * 2;
      const radius = 0.72 + rnd() * 0.48;
      points.push([Math.cos(angle) * w * 0.5 * radius, Math.sin(angle) * h * 0.5 * radius]);
    }
    const drawTear = (scale, fill) => {
      g.beginPath();
      points.forEach(([px, py], index) => {
        const x = cx + px * scale, y = cy + py * scale;
        if (index === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.closePath();
      g.fillStyle = fill;
      g.fill();
    };
    drawTear(1.10, "rgba(38,37,31,0.42)");
    drawTear(0.88, rnd() > 0.5 ? "rgba(133,132,119,0.91)" : "rgba(157,151,132,0.94)");
    g.strokeStyle = "rgba(42,39,31,0.42)";
    g.lineWidth = 2 + rnd() * 2;
    g.stroke();
    // A few pale fibres catch the light at the torn edge.
    for (let fibre = 0; fibre < 5; fibre++) {
      const px = cx + (rnd() - 0.5) * w * 0.72;
      const py = cy + (rnd() - 0.5) * h * 0.72;
      g.strokeStyle = "rgba(205,192,151,0.42)";
      g.lineWidth = 0.7;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + (rnd() - 0.5) * 10, py + 5 + rnd() * 12);
      g.stroke();
    }
  }

  // Scuffs and small flecks from age and handling, sparse enough to disappear
  // into the wall at a distance instead of turning into visual noise.
  for (let i = 0; i < 190; i++) {
    const x = rnd() * S;
    const y = rnd() * H;
    const len = 1.5 + rnd() * 8;
    const drop = 1 + rnd() * 7;
    g.strokeStyle = rnd() > 0.55
      ? "rgba(71,57,24," + (0.045 + rnd() * 0.055) + ")"
      : "rgba(255,238,171," + (0.07 + rnd() * 0.08) + ")";
    g.lineWidth = 0.45 + rnd() * 0.55;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * len, y + drop);
    g.stroke();
  }

  // Fine paper grain and slight print mottling.
  for (let i = 0; i < 9800; i++) {
    const v = rnd();
    g.fillStyle = v > 0.54
      ? "rgba(255,244,190," + (0.025 + rnd() * 0.035) + ")"
      : "rgba(61,49,18," + (0.018 + rnd() * 0.035) + ")";
    g.fillRect(rnd() * S, rnd() * H, 1, 1);
  }

  // Keep the repeating edge seamless and free of dark hairline seams.
  return blendHorizontalTextureEdges(c, 24);
}
function makeCarpet() {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  const rnd = rng32(202);

  g.fillStyle = "#cfc094";
  g.fillRect(0, 0, S, S);

  // Seamless, low-contrast wear: repeat each soft mark across tile edges so
  // the carpet never forms obvious square patches at the texture boundaries.
  for (let i = 0; i < 18; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 14 + rnd() * 34;
    const light = rnd() > 0.5;
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const px = x + ox;
        const py = y + oy;
        const grad = g.createRadialGradient(px, py, 0, px, py, r);
        grad.addColorStop(0, light ? "rgba(233,224,186,0.075)" : "rgba(178,164,120,0.065)");
        grad.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = grad;
        g.fillRect(px - r, py - r, r * 2, r * 2);
      }
    }
  }

  // Draw every fiber periodically across the texture edges. Without these
  // wrapped copies, the canvas repeats cleanly in theory but hairline seams
  // appear where randomly clipped strokes stop at the tile boundary.
  for (let i = 0; i < 5200; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const dx = (rnd() - 0.5) * 1.5;
    const dy = 1 + rnd() * 2.5;
    const shade = rnd();
    g.strokeStyle = shade > 0.52
      ? "rgba(238,230,198,0.17)"
      : "rgba(111,98,68,0.13)";
    g.lineWidth = 0.35 + rnd() * 0.45;
    const xs = [0];
    const ys = [0];
    if (x < 2) xs.push(S);
    if (x + dx > S - 2) xs.push(-S);
    if (y < 4) ys.push(S);
    if (y + dy > S - 1) ys.push(-S);
    for (const ox of xs) for (const oy of ys) {
      g.beginPath();
      g.moveTo(x + ox, y + oy);
      g.lineTo(x + dx + ox, y + dy + oy);
      g.stroke();
    }
  }

  // Fine, uneven fibers; tiny marks crossing an edge are copied to the
  // opposite edge so adjacent repeats have no abrupt cut-off line.
  for (let i = 0; i < 4400; i++) {
    const v = rnd();
    g.fillStyle =
      v > 0.66
        ? "rgba(238,230,198,0.15)"
        : v > 0.33
          ? "rgba(196,182,138,0.16)"
          : "rgba(150,136,96,0.14)";
    const x = rnd() * S, y = rnd() * S;
    const w = 0.5 + rnd() * 1.5, h = 0.5 + rnd() * 1.3;
    const xs = [0], ys = [0];
    if (x + w > S) xs.push(-S);
    if (y + h > S) ys.push(-S);
    for (const ox of xs) for (const oy of ys) g.fillRect(x + ox, y + oy, w, h);
  }
  // Dark water marks and torn carpet reveal the dirty backing underneath.
  for (let i = 0; i < 9; i++) {
    const x = 24 + rnd() * (S - 48);
    const y = 24 + rnd() * (S - 48);
    const rx = 12 + rnd() * 42;
    const ry = 10 + rnd() * 34;
    const grad = g.createRadialGradient(x, y, 2, x, y, Math.max(rx, ry));
    grad.addColorStop(0, "rgba(54,49,37," + (0.13 + rnd() * 0.10) + ")");
    grad.addColorStop(0.58, "rgba(76,67,48,0.11)");
    grad.addColorStop(1, "rgba(70,61,44,0)");
    g.fillStyle = grad;
    g.save();
    g.translate(x, y);
    g.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    g.fillRect(-Math.max(rx, ry), -Math.max(rx, ry), Math.max(rx, ry) * 2, Math.max(rx, ry) * 2);
    g.restore();
  }

  for (let i = 0; i < 4; i++) {
    const x = 30 + rnd() * (S - 60);
    const y = 30 + rnd() * (S - 60);
    const w = 18 + rnd() * 38;
    const h = 12 + rnd() * 30;
    g.beginPath();
    g.moveTo(x - w * 0.5, y - h * 0.22);
    g.lineTo(x - w * 0.16, y - h * 0.5);
    g.lineTo(x + w * 0.34, y - h * 0.34);
    g.lineTo(x + w * 0.5, y + h * 0.12);
    g.lineTo(x + w * 0.12, y + h * 0.5);
    g.lineTo(x - w * 0.38, y + h * 0.28);
    g.closePath();
    g.fillStyle = "rgba(66,59,43,0.30)";
    g.fill();
    g.strokeStyle = "rgba(190,176,139,0.18)";
    g.lineWidth = 1;
    g.stroke();
  }

  return c;
}

function makeCeiling() {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  const rnd = rng32(303);

  const TILE = S / 4; // 4x4 tiles per canvas; canvas covers 4m -> 1m tiles
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      // per-tile brightness variation (subdued beige, not bright cream)
      const l = 174 + Math.floor(rnd() * 12) - 6;
      g.fillStyle = `rgb(${l},${l - 4},${l - 18})`;
      g.fillRect(tx * TILE, ty * TILE, TILE, TILE);
      // inner bevel: lighter top-left, darker bottom-right
      g.fillStyle = "rgba(255,255,255,0.25)";
      g.fillRect(tx * TILE, ty * TILE, TILE, 2);
      g.fillRect(tx * TILE, ty * TILE, 2, TILE);
      g.fillStyle = "rgba(90,86,70,0.30)";
      g.fillRect(tx * TILE, ty * TILE + TILE - 2, TILE, 2);
      g.fillRect(tx * TILE + TILE - 2, ty * TILE, 2, TILE);
    }
  }
  // dark grid lines
  g.strokeStyle = "#5f5b48";
  g.lineWidth = 4;
  for (let i = 0; i <= 4; i++) {
    g.beginPath();
    g.moveTo(i * TILE, 0);
    g.lineTo(i * TILE, S);
    g.stroke();
    g.beginPath();
    g.moveTo(0, i * TILE);
    g.lineTo(S, i * TILE);
    g.stroke();
  }
  // faint stains
  for (let i = 0; i < 10; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 10 + rnd() * 30;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, "rgba(120,112,84,0.10)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Water damage spreads from tile seams; a few tiles are nearly black with damp.
  for (let i = 0; i < 8; i++) {
    const x = 18 + rnd() * (S - 36);
    const y = 18 + rnd() * (S - 36);
    const r = 9 + rnd() * 28;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, "rgba(63,58,43," + (0.14 + rnd() * 0.13) + ")");
    grad.addColorStop(1, "rgba(63,58,43,0)");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 6; i++) {
    const tx = Math.floor(rnd() * 4), ty = Math.floor(rnd() * 4);
    const x = tx * TILE + 8 + rnd() * 25;
    const y = ty * TILE + 8 + rnd() * 25;
    g.strokeStyle = "rgba(61,57,45,0.40)";
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rnd() - 0.5) * 16, y + 7 + rnd() * 12);
    g.lineTo(x + (rnd() - 0.5) * 22, y + 14 + rnd() * 18);
    g.stroke();
  }

  return c;
}

function makePanel() {
  const W = 128;
  const H = 64;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d");

  // dark fixture frame
  g.fillStyle = "#26231c";
  g.fillRect(0, 0, W, H);

  // warm-white diffuser with soft edge falloff
  const pad = 7;
  const grad = g.createLinearGradient(0, pad, 0, H - pad);
  grad.addColorStop(0, "#e8dcae");
  grad.addColorStop(0.5, "#fff7d9");
  grad.addColorStop(1, "#e8dcae");
  g.fillStyle = grad;
  g.fillRect(pad, pad, W - pad * 2, H - pad * 2);

  // faint diffuser slats
  g.fillStyle = "rgba(160,150,110,0.18)";
  for (let y = pad + 4; y < H - pad; y += 6) {
    g.fillRect(pad, y, W - pad * 2, 1);
  }
  return c;
}

export function createTextures(anisotropy) {
  const floor = canvasTexture(makeCarpet(), anisotropy);
  floor.repeat.set(16, 16); // canvas covers 4m -> 16 repeats over a 64m chunk

  const ceiling = canvasTexture(makeCeiling(), anisotropy);
  ceiling.repeat.set(16, 16); // canvas covers 4m of 1m tiles

  return {
    wall: canvasTexture(makeWallpaper(), anisotropy), // 1 repeat = 4m (UV-remapped)
    floor,
    ceiling,
    panel: canvasTexture(makePanel(), anisotropy),
  };
}
