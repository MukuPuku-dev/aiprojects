// Photo Explorer Studio — Living 2.5D Parallax VFX Engine
// Renders 5-layer depth parallax, multi-speed drifting clouds behind/around the peak,
// summit snow plume, snow-masked moving sunrise light, and single-line summit title.

import { clamp, lerp, smoothstep, smootherstep } from './templates.js';

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
}

// Pre-render a soft organic multi-lobe cloud puff sprite once for silky 60fps performance
function createCloudSprite(seed = 1) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 220;
  const ctx = c.getContext('2d');
  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  for (let i = 0; i < 24; i++) {
    const cx = 110 + rand() * 290;
    const cy = 75 + rand() * 85;
    const rx = 45 + rand() * 85;
    const ry = rx * (0.36 + rand() * 0.25);
    const alpha = 0.055 + rand() * 0.065;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const grad = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
    grad.addColorStop(0, `rgba(255, 252, 248, ${alpha})`);
    grad.addColorStop(0.55, `rgba(232, 242, 255, ${alpha * 0.55})`);
    grad.addColorStop(1, 'rgba(220, 235, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  return c;
}

// Create a warm golden snow-only light overlay canvas from the luminance snow mask
function createWarmSnowCanvas(snowMaskImg) {
  const w = snowMaskImg.naturalWidth || snowMaskImg.width;
  const h = snowMaskImg.naturalHeight || snowMaskImg.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(snowMaskImg, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const maskVal = d[i]; // grayscale snow intensity 0..255
    // Warm sunlit peach-gold RGB; alpha driven directly by snow mask
    d[i] = 255;
    d[i + 1] = 196;
    d[i + 2] = 122;
    d[i + 3] = maskVal;
  }
  ctx.putImageData(imgData, 0, 0);
  return c;
}

export async function loadEverest25DPack(baseUrl = './assets/everest-25d') {
  const res = await fetch(`${baseUrl}/manifest.json`);
  if (!res.ok) throw new Error(`Could not load 2.5D manifest (${res.status})`);
  const manifest = await res.json();

  const layers = await Promise.all(
    manifest.layers.map(async (layer) => ({
      ...layer,
      img: await loadImage(`${baseUrl}/${layer.file}`),
    }))
  );
  const snowMaskImg = await loadImage(`${baseUrl}/${manifest.snowMask}`);
  const warmSnowCanvas = createWarmSnowCanvas(snowMaskImg);
  const cloudSprites = [createCloudSprite(1), createCloudSprite(7), createCloudSprite(19)];

  // Deterministic particle table for summit snow plume
  const particles = Array.from({ length: 135 }, (_, i) => {
    const a = Math.sin(i * 12.9898) * 43758.5453;
    const b = Math.sin(i * 78.233) * 43758.5453;
    const c = Math.sin(i * 39.425) * 43758.5453;
    return {
      phase: a - Math.floor(a),
      speed: 0.72 + (b - Math.floor(b)) * 0.65,
      spread: ((c - Math.floor(c)) - 0.5) * 2.0,
      size: 1.1 + Math.abs((a * 7) % 1) * 2.3,
    };
  });

  return {
    manifest,
    layers,
    warmSnowCanvas,
    cloudSprites,
    particles,
    baseUrl,
  };
}

// Compute screen-space transform of a layer given camera climb progress
function computeLayerTransform(layer, camX, camY, baseScale, progress, imgW, imgH, canvasW, canvasH, strength) {
  // Nearer layers travel further & zoom faster -> genuine 2.5D depth separation
  const pFactor = layer.parallax * strength;
  const zFactor = 1.0 + layer.zoomRate * progress * strength;
  const scale = baseScale * zFactor;

  // Compute offset from neutral center (0.5, 0.5) scaled by layer depth
  const dxNorm = (camX - 0.5) * (0.45 + pFactor * 0.85);
  const dyNorm = (camY - 0.5) * (0.42 + pFactor * 0.88);
  const cx = 0.5 + dxNorm;
  const cy = 0.5 + dyNorm;

  // Keep every layer safely covering canvas without exposing edges
  const halfW = (canvasW / (2 * scale)) / imgW;
  const halfH = (canvasH / (2 * scale)) / imgH;
  const safeX = halfW >= 0.5 ? 0.5 : clamp(cx, halfW, 1 - halfW);
  const safeY = halfH >= 0.5 ? 0.5 : clamp(cy, halfH, 1 - halfH);

  return { safeX, safeY, scale };
}

function drawLayerImg(ctx, img, tf, imgW, imgH, canvasW, canvasH, roll = 0) {
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(canvasW / 2, canvasH / 2);
  if (roll) ctx.rotate(roll);
  ctx.scale(tf.scale, tf.scale);
  ctx.drawImage(img, -tf.safeX * imgW, -tf.safeY * imgH, imgW, imgH);
  ctx.restore();
}

function imgPointToScreen(nx, ny, tf, imgW, imgH, canvasW, canvasH, roll = 0) {
  const lx = (nx - tf.safeX) * imgW * tf.scale;
  const ly = (ny - tf.safeY) * imgH * tf.scale;
  if (!roll) return { x: canvasW / 2 + lx, y: canvasH / 2 + ly };
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  return {
    x: canvasW / 2 + lx * c - ly * s,
    y: canvasH / 2 + lx * s + ly * c,
  };
}

function drawDriftingClouds(ctx, sprites, clouds, timeSec, tf, imgW, imgH, canvasW, canvasH, opacityMul = 1.0) {
  if (opacityMul <= 0.01) return;
  ctx.save();
  for (const cl of clouds) {
    // Wrap seamlessly across -0.25 .. 1.35 normalized X
    const rawX = (cl.x0 + timeSec * cl.speed) % 1.6;
    const nx = rawX < -0.25 ? rawX + 1.6 : rawX - 0.25;
    const ny = cl.y + Math.sin(timeSec * 0.28 + cl.phase) * 0.008;
    const pt = imgPointToScreen(nx, ny, tf, imgW, imgH, canvasW, canvasH);
    const drawW = cl.w * imgW * tf.scale;
    const drawH = drawW * 0.43;
    ctx.globalAlpha = cl.alpha * opacityMul;
    ctx.drawImage(sprites[cl.sprite % sprites.length], pt.x - drawW / 2, pt.y - drawH / 2, drawW, drawH);
  }
  ctx.restore();
}

function drawSummitSnowPlume(ctx, summitPt, timeSec, particles, scale, intensity = 1.0) {
  if (intensity <= 0.01) return;
  const gust = 0.85 + 0.15 * Math.sin(timeSec * 1.45) + 0.08 * Math.sin(timeSec * 3.1);
  const plumeLen = 210 * scale * gust;

  ctx.save();
  // 1. Delicate wind-sheared spindrift ribbon streaming off the summit pyramid
  for (let band = 0; band < 3; band++) {
    const bandOff = (band - 1) * 5.5 * scale;
    const steps = 16;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = summitPt.x + u * plumeLen;
      const wave = Math.sin(u * 5.5 - timeSec * 3.8 + band * 1.4) * (4.0 + u * 16.0) * scale;
      const lift = -u * 26.0 * scale + u * u * 12.0 * scale;
      const y = summitPt.y + lift + wave + bandOff * u;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    const grad = ctx.createLinearGradient(summitPt.x, summitPt.y, summitPt.x + plumeLen, summitPt.y - 18 * scale);
    grad.addColorStop(0.0, `rgba(255, 255, 255, ${0.42 * intensity})`);
    grad.addColorStop(0.28, `rgba(242, 248, 255, ${0.26 * intensity})`);
    grad.addColorStop(0.70, `rgba(225, 238, 255, ${0.10 * intensity})`);
    grad.addColorStop(1.0, 'rgba(220, 235, 255, 0)');
    ctx.strokeStyle = grad;
    ctx.lineCap = 'round';
    ctx.lineWidth = (5.5 + band * 5.0) * scale;
    ctx.stroke();
  }

  // 2. Sparkling blown snow crystals riding the jet stream
  for (const pt of particles) {
    const u = (pt.phase + timeSec * 0.42 * pt.speed) % 1.0;
    const x = summitPt.x + u * plumeLen * 1.18;
    const spreadY = pt.spread * (2.5 + u * u * 34.0) * scale;
    const turb = Math.sin(u * 9.0 - timeSec * 5.2 + pt.phase * 20.0) * (2.0 + u * 8.0) * scale;
    const y = summitPt.y - u * 24.0 * scale + spreadY + turb;
    const fadeIn = smoothstep(u / 0.08);
    const fadeOut = 1.0 - smoothstep((u - 0.35) / 0.65);
    const alpha = fadeIn * fadeOut * 0.72 * intensity;
    if (alpha <= 0.01) continue;
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, pt.size * scale * (0.7 + u * 0.5), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawMovingSunriseLight(ctx, warmSnowCanvas, tf, imgW, imgH, canvasW, canvasH, progress, intensity = 1.0) {
  if (intensity <= 0.01) return;
  // Sweeps a diagonal warm golden sunrise beam across the mountain snow while keeping shadows cool
  const sweep = smootherstep(clamp((progress - 0.06) / 0.82));
  const beamX = lerp(-0.35, 1.25, sweep) * canvasW;
  const beamY = lerp(0.85, 0.22, sweep) * canvasH;
  const radius = Math.max(canvasW, canvasH) * 0.78;

  // Offscreen masked sunrise beam at 0.5x scale (soft radial glow -> 4x faster, identical visual softness)
  const sw = Math.max(2, Math.round(canvasW * 0.5));
  const sh = Math.max(2, Math.round(canvasH * 0.5));
  const off = drawMovingSunriseLight._off || (drawMovingSunriseLight._off = document.createElement('canvas'));
  if (off.width !== sw || off.height !== sh) {
    off.width = sw;
    off.height = sh;
  }
  const octx = off.getContext('2d');
  octx.clearRect(0, 0, sw, sh);

  // Draw snow-only warm canvas in the exact main-peak transform (scaled 0.5x)
  octx.save();
  octx.scale(0.5, 0.5);
  octx.translate(canvasW / 2, canvasH / 2);
  octx.scale(tf.scale, tf.scale);
  octx.drawImage(warmSnowCanvas, -tf.safeX * imgW, -tf.safeY * imgH, imgW, imgH);
  octx.restore();

  // Mask it with the sweeping sunrise radial light beam
  octx.save();
  octx.scale(0.5, 0.5);
  octx.globalCompositeOperation = 'destination-in';
  const beamGrad = octx.createRadialGradient(beamX, beamY, radius * 0.08, beamX, beamY, radius);
  beamGrad.addColorStop(0.0, `rgba(255, 255, 255, ${0.88 * intensity})`);
  beamGrad.addColorStop(0.48, `rgba(255, 255, 255, ${0.46 * intensity})`);
  beamGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
  octx.fillStyle = beamGrad;
  octx.fillRect(0, 0, canvasW, canvasH);
  octx.restore();

  // Composite warm snow light with soft-light + subtle screen bloom
  ctx.save();
  ctx.globalCompositeOperation = 'soft-light';
  ctx.globalAlpha = 0.85 * intensity;
  ctx.drawImage(off, 0, 0, canvasW, canvasH);

  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.26 * intensity;
  ctx.drawImage(off, 0, 0, canvasW, canvasH);

  // Keep unlit shadows subtly cool alpine blue
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = `rgba(232, 241, 255, ${0.22 * intensity})`;
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Subtle warm atmospheric sun bloom in upper-right sky as light crests the summit
  const skyBloom = smoothstep((progress - 0.32) / 0.45) * intensity;
  if (skyBloom > 0.01) {
    ctx.globalCompositeOperation = 'screen';
    const sg = ctx.createRadialGradient(
      canvasW * lerp(0.15, 0.82, sweep),
      canvasH * 0.16,
      10,
      canvasW * lerp(0.15, 0.82, sweep),
      canvasH * 0.16,
      Math.max(canvasW, canvasH) * 0.55
    );
    sg.addColorStop(0, `rgba(255, 210, 150, ${0.22 * skyBloom})`);
    sg.addColorStop(0.5, `rgba(255, 178, 108, ${0.08 * skyBloom})`);
    sg.addColorStop(1, 'rgba(255, 160, 90, 0)');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, canvasW, canvasH);
  }
  ctx.restore();
}

function drawSummitEndText(ctx, canvasW, canvasH, text, progress) {
  const clean = String(text || '').trim();
  if (!clean) return;
  // Appears only in the final quiet summit beat (p = 0.78 .. 1.00)
  const fadeIn = smootherstep((progress - 0.78) / 0.11);
  if (fadeIn <= 0.005) return;

  const unit = Math.min(canvasW, canvasH);
  const fontSize = Math.max(26, Math.round(unit * 0.052));
  const liftY = (1 - fadeIn) * 14;
  const tx = canvasW / 2;
  const ty = canvasH * 0.175 + liftY;

  ctx.save();
  ctx.globalAlpha = fadeIn;
  ctx.font = `300 ${fontSize}px Inter, "Segoe UI", system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(4, 10, 22, 0.72)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';

  // Subtle airy letter spacing for cinematic documentary polish
  const chars = [...clean];
  const tracking = fontSize * 0.16;
  const totalW = chars.reduce((acc, ch) => acc + ctx.measureText(ch).width, 0) + tracking * Math.max(0, chars.length - 1);
  let curX = tx - totalW / 2;
  for (const ch of chars) {
    const cw = ctx.measureText(ch).width;
    ctx.fillText(ch, curX + cw / 2, ty);
    curX += cw + tracking;
  }

  // Hairline rule subtly expanding underneath
  const ruleW = totalW * 0.42 * fadeIn;
  ctx.fillStyle = `rgba(255, 232, 198, ${(0.55 * fadeIn).toFixed(3)})`;
  ctx.fillRect(tx - ruleW / 2, ty + fontSize * 0.74, ruleW, 1.5);
  ctx.restore();
}

const BACK_CLOUDS = [
  { x0: 0.10, y: 0.39, w: 0.52, speed: 0.018, alpha: 0.72, sprite: 0, phase: 0.2 },
  { x0: 0.58, y: 0.36, w: 0.48, speed: 0.014, alpha: 0.60, sprite: 1, phase: 1.5 },
  { x0: 1.05, y: 0.41, w: 0.56, speed: 0.021, alpha: 0.66, sprite: 2, phase: 2.8 },
];

const FRONT_CLOUDS = [
  { x0: 0.22, y: 0.56, w: 0.46, speed: 0.036, alpha: 0.42, sprite: 2, phase: 0.9 },
  { x0: 0.85, y: 0.49, w: 0.42, speed: 0.044, alpha: 0.36, sprite: 0, phase: 2.1 },
  { x0: 1.25, y: 0.64, w: 0.50, speed: 0.032, alpha: 0.34, sprite: 1, phase: 3.7 },
];

export function renderLiving25DFrame(canvas, pack, {
  progress = 0,
  durationSec = 15,
  variant = 'climb',
  zoomMultiplier = 1.0,
  parallaxStrength = 1.0,
  cloudsOn = true,
  plumeOn = true,
  sunriseOn = true,
  endText = '8,848.86 m',
  vignette = true,
} = {}) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#070b14';
  ctx.fillRect(0, 0, w, h);

  if (!pack || !pack.layers?.length) return;

  const { manifest, layers, warmSnowCanvas, cloudSprites, particles } = pack;
  const imgW = manifest.width;
  const imgH = manifest.height;
  const timeSec = progress * durationSec;
  const isDrone = variant === 'drone';

  const cover = Math.max(w / imgW, h / imgH);
  let camX;
  let camY;
  let baseScale;
  let camRoll = 0;
  let effParallax = parallaxStrength;

  if (isDrone) {
    // 3-Axis Cinema Drone Flyover:
    // Swoops in low-left over Khumbu Glacier -> banks right & forward across foreground ridges ->
    // arcs left around Everest pyramid -> levels off smoothly above the summit!
    const arc = smootherstep(clamp(progress / 0.88));
    const levelOut = smoothstep(clamp((progress - 0.72) / 0.24));
    const flyForward = smootherstep(progress);

    // Wide lateral S-arc creates dramatic side-to-side 2.5D depth separation between ridges
    camX = lerp(0.32, 0.64, arc) - Math.sin(arc * Math.PI) * 0.14;
    camX = lerp(camX, 0.50, levelOut * 0.85);
    camY = lerp(0.76, 0.38, arc) - Math.sin(arc * Math.PI) * 0.04;

    // Steady drone forward dolly-in push (1.26x -> 1.48x cover so banking never exposes corners!)
    baseScale = cover * lerp(1.26, 1.46, flyForward) * zoomMultiplier;

    // Gentle authentic cinema drone banking roll (+2.4 deg -> -1.8 deg -> 0 deg level at summit)
    const rawBank = Math.sin(progress * Math.PI * 1.65) * 0.036;
    camRoll = rawBank * (1.0 - levelOut);
    effParallax = parallaxStrength * 1.32;
  } else {
    // Classic vertical summit ascent
    const climbEase = smootherstep(clamp(progress / 0.86));
    const settleEase = smoothstep(clamp((progress - 0.82) / 0.18));
    camX = lerp(0.455, 0.505, climbEase) + Math.sin(progress * Math.PI) * 0.018;
    camY = lerp(0.735, 0.395, climbEase) - settleEase * 0.015;
    baseScale = cover * 1.18 * zoomMultiplier;
  }

  const transforms = layers.map(layer =>
    computeLayerTransform(layer, camX, camY, baseScale, progress, imgW, imgH, w, h, effParallax)
  );

  // Layer 0: Sky
  drawLayerImg(ctx, layers[0].img, transforms[0], imgW, imgH, w, h, camRoll * 0.35);
  // Layer 1: Far 8,000m Peaks
  drawLayerImg(ctx, layers[1].img, transforms[1], imgW, imgH, w, h, camRoll * 0.55);
  // Layer 2: Middle Ranges
  drawLayerImg(ctx, layers[2].img, transforms[2], imgW, imgH, w, h, camRoll * 0.78);

  // Drifting Clouds BEHIND Everest's central peak (between Layer 2 and Layer 3!)
  if (cloudsOn) {
    drawDriftingClouds(ctx, cloudSprites, BACK_CLOUDS, timeSec, transforms[2], imgW, imgH, w, h, 0.92);
  }

  // Layer 3: Mount Everest Main Peak + Lhotse + Khumbu Glacier
  drawLayerImg(ctx, layers[3].img, transforms[3], imgW, imgH, w, h, camRoll);

  // Summit Snow Plume anchored directly to the live transformed Everest summit tip!
  if (plumeOn) {
    const summitPt = imgPointToScreen(manifest.summit.x, manifest.summit.y, transforms[3], imgW, imgH, w, h, camRoll);
    drawSummitSnowPlume(ctx, summitPt, timeSec, particles, transforms[3].scale / cover, 1.0);
  }

  // Faster translucent clouds drifting AROUND / IN FRONT of the central peak's flanks
  if (cloudsOn) {
    drawDriftingClouds(ctx, cloudSprites, FRONT_CLOUDS, timeSec, transforms[3], imgW, imgH, w, h, 0.85);
  }

  // Layer 4: Closest Foreground Ridges (moving fastest!)
  drawLayerImg(ctx, layers[4].img, transforms[4], imgW, imgH, w, h, camRoll * 1.15);

  // Moving Warm Sunrise Light sweeping across snow while shadows stay cool
  if (sunriseOn) {
    drawMovingSunriseLight(ctx, warmSnowCanvas, transforms[3], imgW, imgH, w, h, progress, 1.0);
  }

  // Subtle vignette framing
  if (vignette) {
    const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.30, w / 2, h / 2, Math.max(w, h) * 0.80);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  // Single-line quiet summit text at the end ("8,848.86 m")
  drawSummitEndText(ctx, w, h, endText, progress);
}
