// Photo Explorer Studio — High-Precision 60fps Canvas 2D Renderer

import { clamp, clampCenter, computeScales, lerp } from './templates.js';

function drawImageCamera(ctx, img, canvasW, canvasH, cam, { alpha = 1, blurBg = true } = {}) {
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  const safe = clampCenter(cam.x, cam.y, cam.scale, imgW, imgH, canvasW, canvasH);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Soft ambient backdrop fill if image doesn't cover the full canvas (e.g. fit mode)
  const visW = imgW * cam.scale;
  const visH = imgH * cam.scale;
  if (blurBg && (visW < canvasW - 2 || visH < canvasH - 2)) {
    const coverScale = Math.max(canvasW / imgW, canvasH / imgH) * 1.08;
    ctx.save();
    ctx.filter = 'blur(38px) brightness(0.42) saturate(1.25)';
    const bw = imgW * coverScale;
    const bh = imgH * coverScale;
    ctx.drawImage(img, (canvasW - bw) / 2, (canvasH - bh) / 2, bw, bh);
    ctx.restore();
  }

  ctx.translate(canvasW / 2, canvasH / 2);
  if (cam.rot) ctx.rotate(cam.rot);
  ctx.scale(cam.scale, cam.scale);
  ctx.drawImage(img, -safe.x * imgW, -safe.y * imgH, imgW, imgH);
  ctx.restore();

  return { safe, visW, visH };
}

function drawVignette(ctx, w, h, strength = 0.38) {
  if (strength <= 0) return;
  const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, Math.max(w, h) * 0.78);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawMiniMap(ctx, img, canvasW, canvasH, cam, safe) {
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  const maxBox = Math.min(canvasW, canvasH) * 0.24;
  const aspect = imgW / imgH;
  const mapW = aspect >= 1 ? maxBox : maxBox * aspect;
  const mapH = aspect >= 1 ? maxBox / aspect : maxBox;
  const pad = Math.round(Math.min(canvasW, canvasH) * 0.035);
  const mx = canvasW - mapW - pad;
  const my = pad;

  ctx.save();
  // Glass card frame
  drawRoundedRect(ctx, mx - 8, my - 8, mapW + 16, mapH + 16, 14);
  ctx.fillStyle = 'rgba(10, 14, 22, 0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Clip thumbnail
  drawRoundedRect(ctx, mx, my, mapW, mapH, 8);
  ctx.clip();
  ctx.drawImage(img, mx, my, mapW, mapH);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  ctx.fillRect(mx, my, mapW, mapH);

  // Active viewport box
  const vwNorm = Math.min(1, (canvasW / cam.scale) / imgW);
  const vhNorm = Math.min(1, (canvasH / cam.scale) / imgH);
  const vx = mx + clamp(safe.x - vwNorm / 2, 0, 1 - vwNorm) * mapW;
  const vy = my + clamp(safe.y - vhNorm / 2, 0, 1 - vhNorm) * mapH;
  const vw = vwNorm * mapW;
  const vh = vhNorm * mapH;

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.5;
  ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.fillRect(vx, vy, vw, vh);
  ctx.strokeRect(vx, vy, vw, vh);
  ctx.restore();
}

function drawHudOverlay(ctx, canvasW, canvasH, { hudMode, label, zoomPct, progress, durationSec, templateName }) {
  if (hudMode === 'clean') return;
  const unit = Math.min(canvasW, canvasH);
  const pad = Math.round(unit * 0.042);

  ctx.save();
  // Bottom editorial caption pill
  if (label) {
    const fontSize = Math.max(18, Math.round(unit * 0.025));
    ctx.font = `600 ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
    const metrics = ctx.measureText(label);
    const pillW = Math.min(canvasW - pad * 2, metrics.width + fontSize * 1.9);
    const pillH = fontSize * 2.0;
    const px = pad;
    const py = canvasH - pad - pillH - (hudMode === 'technical' ? 28 : 0);

    drawRoundedRect(ctx, px, py, pillW, pillH, pillH / 2);
    ctx.fillStyle = 'rgba(8, 12, 20, 0.62)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Accent dot
    ctx.beginPath();
    ctx.arc(px + fontSize * 0.72, py + pillH / 2, fontSize * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, px + fontSize * 1.15, py + pillH / 2 + 1, pillW - fontSize * 1.5);
  }

  // Technical camera telemetry (top-left + bottom progress hairline)
  if (hudMode === 'technical') {
    const small = Math.max(14, Math.round(unit * 0.019));
    ctx.font = `600 ${small}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const curSec = (progress * durationSec).toFixed(1);
    const hudText = `ZOOM ${zoomPct}%  ·  ${curSec}s / ${durationSec}s  ·  ${templateName.toUpperCase()}`;
    const m = ctx.measureText(hudText);
    const boxW = Math.min(canvasW - pad * 2, m.width + 28);
    const boxH = small * 1.85;
    drawRoundedRect(ctx, pad, pad, boxW, boxH, 8);
    ctx.fillStyle = 'rgba(8, 12, 20, 0.58)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
    ctx.textBaseline = 'middle';
    ctx.fillText(hudText, pad + 14, pad + boxH / 2 + 1, boxW - 24);

    // Subtle viewfinder corner brackets
    const bLen = Math.round(unit * 0.032);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 2;
    const corners = [
      [pad, pad + boxH + 14, 1, 1],
      [canvasW - pad, pad, -1, 1],
      [pad, canvasH - pad - 10, 1, -1],
      [canvasW - pad, canvasH - pad - 10, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * bLen, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * bLen);
      ctx.stroke();
    }

    // Bottom thin progress bar
    const barY = canvasH - pad + 4;
    const barW = canvasW - pad * 2;
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(pad, barY, barW, 3);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(pad, barY, barW * clamp(progress), 3);
  }
  ctx.restore();
}

export function renderPhotoFrame(canvas, {
  img,
  template,
  progress,
  durationSec,
  waypoints,
  customPath = null,
  zoomMultiplier = 1.0,
  hudMode = 'editorial',
  vignette = true,
}) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#070a10';
  ctx.fillRect(0, 0, w, h);

  if (!img || !(img.naturalWidth || img.width)) return;

  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  const scales = computeScales(imgW, imgH, w, h, zoomMultiplier);
  const state = template.evaluate(clamp(progress), {
    wp: waypoints,
    customPath,
    scales,
    imgW,
    imgH,
    canvasW: w,
    canvasH: h,
  });

  const cam = state.camera;
  let activeZoomScale = cam.scale;
  let activeLabel = cam.label || '';

  if (template.mode === 'loupe' && state.loupe) {
    // Dimmed full photo background
    drawImageCamera(ctx, img, w, h, cam, { alpha: 1, blurBg: true });
    ctx.fillStyle = 'rgba(5, 8, 15, 0.42)';
    ctx.fillRect(0, 0, w, h);

    // Compute where the loupe focal point sits on the fitted photo
    const fitW = imgW * cam.scale;
    const fitH = imgH * cam.scale;
    const imgLeft = (w - fitW) / 2;
    const imgTop = (h - fitH) / 2;
    const lx = imgLeft + state.loupe.x * fitW;
    const ly = imgTop + state.loupe.y * fitH;
    const radius = Math.min(w, h) * 0.255;

    // Connector crosshair on background
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(lx, 0); ctx.lineTo(lx, h);
    ctx.moveTo(0, ly); ctx.lineTo(w, ly);
    ctx.stroke();

    // Circular 1:1 magnifier lens
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = 42;
    ctx.beginPath();
    ctx.arc(lx, ly, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(lx, ly, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const lScale = state.loupe.scale;
    ctx.translate(lx, ly);
    ctx.scale(lScale, lScale);
    ctx.drawImage(img, -state.loupe.x * imgW, -state.loupe.y * imgH, imgW, imgH);
    ctx.restore();

    // Glowing glass rim around lens
    ctx.save();
    ctx.beginPath();
    ctx.arc(lx, ly, radius, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lx, ly, radius + 6, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    activeZoomScale = state.loupe.scale;
    activeLabel = `${state.loupe.label || 'Detail'} · 1:1 Loupe`;
  } else if (template.mode === 'triptych' && state.triptych) {
    const { panels, merge } = state.triptych;
    if (merge > 0.01) {
      drawImageCamera(ctx, img, w, h, cam, { alpha: 1, blurBg: true });
    }
    if (merge < 0.99) {
      const vertical = h >= w;
      const gap = Math.round(Math.min(w, h) * 0.014);
      ctx.save();
      ctx.globalAlpha = 1 - merge;
      for (let i = 0; i < 3; i++) {
        const pCam = panels[i];
        const rx = vertical ? 0 : (w / 3) * i + (i > 0 ? gap / 2 : 0);
        const ry = vertical ? (h / 3) * i + (i > 0 ? gap / 2 : 0) : 0;
        const rw = vertical ? w : w / 3 - (i === 1 ? gap : gap / 2);
        const rh = vertical ? h / 3 - (i === 1 ? gap : gap / 2) : h;

        ctx.save();
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.clip();
        const safe = clampCenter(pCam.x, pCam.y, pCam.scale, imgW, imgH, rw, rh);
        ctx.translate(rx + rw / 2, ry + rh / 2);
        ctx.scale(pCam.scale, pCam.scale);
        ctx.drawImage(img, -safe.x * imgW, -safe.y * imgH, imgW, imgH);
        ctx.restore();

        // Crisp hairline border
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 2;
        ctx.strokeRect(rx, ry, rw, rh);
      }
      ctx.restore();
    }
    activeZoomScale = lerp(panels[0].scale, cam.scale, merge);
  } else if (template.mode === 'scanner' && state.scanner) {
    const { pos, zoomScale } = state.scanner;
    drawImageCamera(ctx, img, w, h, cam, { alpha: 1, blurBg: true });
    ctx.fillStyle = 'rgba(6, 10, 18, 0.34)';
    ctx.fillRect(0, 0, w, h);

    const horizontal = w >= h;
    const bandThickness = Math.round((horizontal ? w : h) * 0.28);
    const centerCoord = pos * (horizontal ? w : h);
    const rx = horizontal ? centerCoord - bandThickness / 2 : 0;
    const ry = horizontal ? 0 : centerCoord - bandThickness / 2;
    const rw = horizontal ? bandThickness : w;
    const rh = horizontal ? h : bandThickness;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rx, ry, rw, rh);
    ctx.clip();
    const scanCam = {
      x: horizontal ? pos : 0.5,
      y: horizontal ? 0.5 : pos,
      scale: zoomScale,
      rot: 0,
    };
    drawImageCamera(ctx, img, w, h, scanCam, { alpha: 1, blurBg: false });
    ctx.restore();

    // Glowing scanner edges
    ctx.save();
    ctx.strokeStyle = '#38bdf8';
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 3;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
    activeZoomScale = zoomScale;
  } else if (template.mode === 'split' && state.split) {
    const { divider, detailX, detailY, detailScale } = state.split;
    // Left / Top side: Full wide photo
    drawImageCamera(ctx, img, w, h, cam, { alpha: 1, blurBg: true });

    // Right / Bottom side: 1:1 Actual-size detail
    const splitX = Math.round(w * divider);
    ctx.save();
    ctx.beginPath();
    ctx.rect(splitX, 0, w - splitX, h);
    ctx.clip();
    drawImageCamera(ctx, img, w, h, { x: detailX, y: detailY, scale: detailScale, rot: 0 }, { alpha: 1, blurBg: false });
    ctx.restore();

    // Divider line & handle
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(splitX, 0);
    ctx.lineTo(splitX, h);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(splitX, h / 2, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 16px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⇄', splitX, h / 2 + 1);
    ctx.restore();
    activeZoomScale = detailScale;
  } else {
    // Standard cinematic camera mode (including minimap & reticle modes)
    const { safe } = drawImageCamera(ctx, img, w, h, cam, { alpha: 1, blurBg: true });
    if (state.warmGrade) {
      ctx.fillStyle = `rgba(255, 185, 110, ${state.warmGrade * 0.5})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (state.flash) {
      ctx.fillStyle = `rgba(255, 255, 255, ${state.flash})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (state.showMiniMap) {
      drawMiniMap(ctx, img, w, h, cam, safe);
    }
    if (state.showReticle && hudMode !== 'clean') {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 1.5;
      const r = Math.min(w, h) * 0.04;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(w / 2 - r - 10, h / 2); ctx.lineTo(w / 2 - r + 6, h / 2);
      ctx.moveTo(w / 2 + r - 6, h / 2); ctx.lineTo(w / 2 + r + 10, h / 2);
      ctx.moveTo(w / 2, h / 2 - r - 10); ctx.lineTo(w / 2, h / 2 - r + 6);
      ctx.moveTo(w / 2, h / 2 + r - 6); ctx.lineTo(w / 2, h / 2 + r + 10);
      ctx.stroke();
      ctx.restore();
    }
  }

  if (vignette) {
    drawVignette(ctx, w, h, 0.34);
  }

  const zoomPct = Math.round(activeZoomScale * 100);
  drawHudOverlay(ctx, w, h, {
    hudMode,
    label: activeLabel,
    zoomPct,
    progress,
    durationSec,
    templateName: template.name,
  });
}
