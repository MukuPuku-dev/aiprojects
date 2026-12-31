// Photo Explorer Studio — 12 Cinematic Exploration Templates & Smart Focal Detector

export const ASPECT_PRESETS = {
  '9:16': { label: '9:16 Reels / Shorts', width: 1080, height: 1920 },
  '16:9': { label: '16:9 YouTube HD', width: 1920, height: 1080 },
  '4:5':  { label: '4:5 Portrait Post', width: 1080, height: 1350 },
  '1:1':  { label: '1:1 Square', width: 1080, height: 1080 },
};

export const DURATION_OPTIONS = [10, 15, 20, 30];

export const DEFAULT_EVEREST_PHOTO = {
  url: './assets/everest-himalayas.jpg',
  name: 'Mount Everest & Khumbu Glacier (Sample)',
  waypoints: [
    { x: 0.495, y: 0.395, label: 'Everest Summit Pyramid' },
    { x: 0.425, y: 0.785, label: 'Khumbu Glacier Curve' },
    { x: 0.725, y: 0.435, label: 'Lhotse & Western Cwm' },
    { x: 0.245, y: 0.245, label: 'Distant 8,000m Horizon' },
    { x: 0.790, y: 0.680, label: 'Nuptse Ice Ridges' },
  ],
};

// --- Easing library ---
export const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (t) => {
  const x = clamp(t);
  return x * x * (3 - 2 * x);
};
export const smootherstep = (t) => {
  const x = clamp(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
};
export const easeInOutCubic = (t) => {
  const x = clamp(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
export const easeOutExpo = (t) => {
  const x = clamp(t);
  return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
};
export const easeInOutExpo = (t) => {
  const x = clamp(t);
  if (x === 0 || x === 1) return x;
  return x < 0.5 ? Math.pow(2, 20 * x - 10) / 2 : (2 - Math.pow(2, -20 * x + 10)) / 2;
};
export const easeOutBack = (t) => {
  const x = clamp(t);
  const c1 = 1.15;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

// --- Scale helpers ---
// Computes fit scale (entire photo visible), cover scale (fills canvas), panScale (true 1:1 actual size for
// high-res photos, or guaranteed pan-room zoom for smaller photos), and detail scale.
export function computeScales(imgW, imgH, canvasW, canvasH, zoomMultiplier = 1.0) {
  const fit = Math.min(canvasW / imgW, canvasH / imgH);
  const cover = Math.max(canvasW / imgW, canvasH / imgH);
  const pan = Math.max(1.0, cover * 1.55) * zoomMultiplier;
  const naturalDetail = Math.max(1.0, cover * 1.85);
  const detail = naturalDetail * zoomMultiplier;
  const superDetail = detail * 1.38;
  return { fit, cover, actual: 1.0, pan, detail, superDetail };
}

// Exact edge-to-edge pan bounds so camera starts at the true image edge with zero dead pause
export function panBounds(scale, imgW, imgH, canvasW, canvasH) {
  const halfW = (canvasW / (2 * scale)) / imgW;
  const halfH = (canvasH / (2 * scale)) / imgH;
  return {
    minX: halfW >= 0.5 ? 0.5 : halfW,
    maxX: halfW >= 0.5 ? 0.5 : 1 - halfW,
    minY: halfH >= 0.5 ? 0.5 : halfH,
    maxY: halfH >= 0.5 ? 0.5 : 1 - halfH,
  };
}

// Clamp camera center (nx, ny in 0..1) so the viewport stays inside the image bounds when zoomed >= cover
export function clampCenter(nx, ny, scale, imgW, imgH, canvasW, canvasH) {
  const halfVisW = (canvasW / (2 * scale)) / imgW;
  const halfVisH = (canvasH / (2 * scale)) / imgH;
  const x = halfVisW >= 0.5 ? 0.5 : clamp(nx, halfVisW, 1 - halfVisW);
  const y = halfVisH >= 0.5 ? 0.5 : clamp(ny, halfVisH, 1 - halfVisH);
  return { x, y };
}

// Interpolate through an array of timed keyframes: [{ t: 0..1, x, y, scale, rot?, label? }]
export function sampleKeyframes(keyframes, p, easeFn = easeInOutCubic) {
  if (!keyframes.length) return { x: 0.5, y: 0.5, scale: 1, rot: 0, label: '' };
  if (p <= keyframes[0].t) return { rot: 0, label: '', ...keyframes[0] };
  const last = keyframes[keyframes.length - 1];
  if (p >= last.t) return { rot: 0, label: '', ...last };
  for (let i = 0; i < keyframes.length - 1; i++) {
    const a = keyframes[i];
    const b = keyframes[i + 1];
    if (p >= a.t && p <= b.t) {
      const span = Math.max(1e-6, b.t - a.t);
      const local = (p - a.t) / span;
      const e = (b.ease || easeFn)(local);
      // Exponential scale interpolation feels visually constant-speed to the human eye!
      const scale = a.scale > 0 && b.scale > 0
        ? a.scale * Math.pow(b.scale / a.scale, e)
        : lerp(a.scale, b.scale, e);
      return {
        x: lerp(a.x, b.x, e),
        y: lerp(a.y, b.y, e),
        scale,
        rot: lerp(a.rot || 0, b.rot || 0, e),
        label: local < 0.5 ? (a.label || b.label || '') : (b.label || a.label || ''),
        segmentIndex: i,
        segmentProgress: local,
      };
    }
  }
  return { rot: 0, label: '', ...last };
}

// --- Smart Automatic Focal Point Detector ---
// Analyzes local edge/contrast energy across an image to automatically pick 5 well-spaced regions of interest.
export function detectSmartWaypoints(img) {
  const fallback = [
    { x: 0.50, y: 0.42, label: 'Hero Subject' },
    { x: 0.30, y: 0.32, label: 'Upper Left Detail' },
    { x: 0.72, y: 0.35, label: 'Upper Right Detail' },
    { x: 0.35, y: 0.72, label: 'Lower Left Texture' },
    { x: 0.68, y: 0.70, label: 'Lower Right Texture' },
  ];
  try {
    const sampleW = 144;
    const sampleH = 144;
    const off = document.createElement('canvas');
    off.width = sampleW;
    off.height = sampleH;
    const ctx = off.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, sampleW, sampleH);
    const { data } = ctx.getImageData(0, 0, sampleW, sampleH);

    // Grayscale luminance
    const lum = new Float32Array(sampleW * sampleH);
    for (let i = 0; i < lum.length; i++) {
      const k = i * 4;
      lum[i] = 0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2];
    }

    // Score 12x12 grid cells by edge gradient + local contrast
    const grid = 12;
    const cellW = sampleW / grid;
    const cellH = sampleH / grid;
    const cells = [];
    for (let gy = 1; gy < grid - 1; gy++) {
      for (let gx = 1; gx < grid - 1; gx++) {
        let energy = 0;
        const x0 = Math.floor(gx * cellW);
        const y0 = Math.floor(gy * cellH);
        const x1 = Math.floor((gx + 1) * cellW);
        const y1 = Math.floor((gy + 1) * cellH);
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const idx = y * sampleW + x;
            const dx = Math.abs(lum[idx + 1] - lum[idx - 1]);
            const dy = Math.abs(lum[idx + sampleW] - lum[idx - sampleW]);
            energy += dx + dy;
          }
        }
        const nx = (gx + 0.5) / grid;
        const ny = (gy + 0.5) / grid;
        // Slight center-rule-of-thirds weight
        const distCenter = Math.hypot(nx - 0.5, ny - 0.45);
        const weight = 1.25 - distCenter * 0.45;
        cells.push({ x: nx, y: ny, score: energy * weight });
      }
    }
    cells.sort((a, b) => b.score - a.score);

    const chosen = [];
    const labels = ['Primary Focal Detail', 'High-Contrast Zone', 'Texture Highlight', 'Scenic Corner', 'Fine Detail Study'];
    for (const c of cells) {
      if (chosen.length >= 5) break;
      const tooClose = chosen.some(p => Math.hypot(p.x - c.x, p.y - c.y) < 0.24);
      if (!tooClose) {
        chosen.push({ x: Number(c.x.toFixed(3)), y: Number(c.y.toFixed(3)), label: labels[chosen.length] });
      }
    }
    while (chosen.length < 5) {
      chosen.push(fallback[chosen.length]);
    }
    return chosen;
  } catch {
    return fallback;
  }
}

// --- 18 Exploration Templates (Living 2.5D AI Parallax + Natural Full-Size Pans + Cinematic Styles) ---
export const TEMPLATES = [
  {
    id: 'living-25d-everest',
    name: 'Living 2.5D Everest (AI Layers + VFX)',
    badge: 'AI 2.5D + Audio',
    icon: '🏔️',
    category: 'Living 2.5D',
    description: '5 cut & inpainted 2.5D parallax layers (foreground ridges → main peak → mid ranges → far peaks → sky), drifting clouds behind/around the peak, summit snow plume, sweeping warm sunrise light on snow, wind-to-swell-to-silence soundscape, and "8,848.86 m" finale.',
    mode: 'living25d',
    variant: 'climb',
    evaluate() {
      return { camera: { x: 0.5, y: 0.5, scale: 1, rot: 0, label: '8,848.86 m' } };
    },
  },
  {
    id: 'living-25d-drone',
    name: 'Living 2.5D Everest — Cinema Drone Flyover',
    badge: 'Drone 2.5D',
    icon: '🚁',
    category: 'Living 2.5D',
    description: 'Sweeping 3-axis Himalayan cinema drone shot: swoops low over the Khumbu Glacier, banks through the foreground ridges with deep lateral 2.5D parallax, arcs past the summit snow plume in sunrise light, and levels off at "8,848.86 m".',
    mode: 'living25d',
    variant: 'drone',
    evaluate() {
      return { camera: { x: 0.5, y: 0.5, scale: 1, rot: 0, label: '8,848.86 m' } };
    },
  },
  {
    id: 'pan-top-bottom',
    name: 'Full-Size Pan: Top → Bottom',
    badge: 'Natural Pan',
    icon: '⬇️',
    category: 'Natural Pan',
    description: 'Pure, steady browser-style scroll from the very top edge to the bottom edge at full size — no gimmicks, just smooth camera panning.',
    mode: 'camera',
    evaluate(p, ctx) {
      const { scales, imgW, imgH, canvasW, canvasH } = ctx;
      const s = scales.pan;
      const b = panBounds(s, imgW, imgH, canvasW, canvasH);
      const e = smoothstep(p);
      return {
        camera: { x: 0.5, y: lerp(b.minY, b.maxY, e), scale: s, rot: 0, label: 'Full-Size Pan · Top → Bottom' },
      };
    },
  },
  {
    id: 'pan-bottom-top',
    name: 'Full-Size Pan: Bottom → Top',
    badge: 'Natural Pan',
    icon: '⬆️',
    category: 'Natural Pan',
    description: 'Climbs smoothly from the bottom foreground all the way up to the top peak/sky at full size — classic vertical reveal.',
    mode: 'camera',
    evaluate(p, ctx) {
      const { scales, imgW, imgH, canvasW, canvasH } = ctx;
      const s = scales.pan;
      const b = panBounds(s, imgW, imgH, canvasW, canvasH);
      const e = smoothstep(p);
      return {
        camera: { x: 0.5, y: lerp(b.maxY, b.minY, e), scale: s, rot: 0, label: 'Full-Size Pan · Bottom → Top' },
      };
    },
  },
  {
    id: 'pan-left-right',
    name: 'Full-Size Pan: Left → Right',
    badge: 'Natural Pan',
    icon: '➡️',
    category: 'Natural Pan',
    description: 'Clean horizontal camera pan gliding edge-to-edge from left to right at full size, centered on your Pin #1 vertical line.',
    mode: 'camera',
    evaluate(p, ctx) {
      const { wp, scales, imgW, imgH, canvasW, canvasH } = ctx;
      const s = scales.pan;
      const b = panBounds(s, imgW, imgH, canvasW, canvasH);
      const e = smoothstep(p);
      const y = clamp(wp[0]?.y ?? 0.5, b.minY, b.maxY);
      return {
        camera: { x: lerp(b.minX, b.maxX, e), y, scale: s, rot: 0, label: 'Full-Size Pan · Left → Right' },
      };
    },
  },
  {
    id: 'pan-zigzag-scroll',
    name: 'Full-Size Browser Scroll (Zig-Zag)',
    badge: 'Natural Pan',
    icon: '🧭',
    category: 'Natural Pan',
    description: 'Just like scrolling a huge photo in your browser: glides left→right across the top, drops down, pans right→left across the middle, then finishes across the bottom.',
    mode: 'camera',
    evaluate(p, ctx) {
      const { scales, imgW, imgH, canvasW, canvasH } = ctx;
      const s = scales.pan;
      const b = panBounds(s, imgW, imgH, canvasW, canvasH);
      const midY = (b.minY + b.maxY) / 2;
      const frames = [
        { t: 0.00, x: b.minX, y: b.minY, scale: s, label: 'Top Left → Right' },
        { t: 0.28, x: b.maxX, y: b.minY, scale: s, label: 'Top Left → Right' },
        { t: 0.38, x: b.maxX, y: midY, scale: s, label: 'Gliding Down…' },
        { t: 0.64, x: b.minX, y: midY, scale: s, label: 'Middle Right → Left' },
        { t: 0.74, x: b.minX, y: b.maxY, scale: s, label: 'Gliding Down…' },
        { t: 1.00, x: b.maxX, y: b.maxY, scale: s, label: 'Bottom Left → Right' },
      ];
      return { camera: sampleKeyframes(frames, p, smoothstep) };
    },
  },
  {
    id: 'pan-custom-path',
    name: 'Custom Point-to-Point Path',
    badge: 'Custom A → B → C',
    icon: '📍',
    category: 'Natural Pan',
    description: 'Create your own animation! Drag or add points (1 → 2 → 3…) anywhere on the photo, choose per-point zoom (Full, 1:1, 1.5×, 2×) and pause time, and animate smoothly between them.',
    mode: 'camera',
    evaluate(p, ctx) {
      const { wp, scales, imgW, imgH, canvasW, canvasH, customPath } = ctx;
      const pts = (Array.isArray(customPath?.points) && customPath.points.length >= 2)
        ? customPath.points
        : [
            { x: wp[0]?.x ?? 0.5, y: wp[0]?.y ?? 0.25, zoom: 'pan', hold: 0, label: 'Start (1)' },
            { x: wp[1]?.x ?? 0.5, y: wp[1]?.y ?? 0.78, zoom: 'pan', hold: 0, label: 'End (2)' },
          ];
      const easeName = customPath?.easing || 'smooth';
      const easeFn = easeName === 'linear'
        ? (t => clamp(t))
        : (easeName === 'cinematic' ? easeInOutExpo : smootherstep);

      const resolveScale = (z) => {
        if (z === 'fit') return scales.fit;
        if (z === 'cover') return scales.cover;
        if (z === 'pan' || z === undefined || z === null) return scales.pan;
        const num = Number(z);
        return Number.isFinite(num) && num > 0 ? scales.pan * num : scales.pan;
      };

      // Build timed keyframes incorporating optional hold durations at each point
      const n = pts.length;
      const travelWeight = 1.0;
      const segments = [];
      let totalWeight = 0;
      for (let i = 0; i < n; i++) {
        const holdW = Math.max(0, Number(pts[i].hold) || 0) * 0.35;
        if (holdW > 0) {
          segments.push({ type: 'hold', idx: i, weight: holdW });
          totalWeight += holdW;
        }
        if (i < n - 1) {
          segments.push({ type: 'move', from: i, to: i + 1, weight: travelWeight });
          totalWeight += travelWeight;
        }
      }

      const frames = [];
      let acc = 0;
      const pointToFrame = (pt, t, i) => {
        const s = resolveScale(pt.zoom);
        const b = panBounds(s, imgW, imgH, canvasW, canvasH);
        return {
          t,
          x: clamp(pt.x, b.minX, b.maxX),
          y: clamp(pt.y, b.minY, b.maxY),
          scale: s,
          ease: easeFn,
          label: pt.label || `Point ${i + 1}`,
        };
      };

      frames.push(pointToFrame(pts[0], 0, 0));
      for (const seg of segments) {
        acc += seg.weight;
        const tEnd = totalWeight > 0 ? acc / totalWeight : 1;
        if (seg.type === 'hold') {
          frames.push(pointToFrame(pts[seg.idx], tEnd, seg.idx));
        } else {
          frames.push(pointToFrame(pts[seg.to], tEnd, seg.to));
        }
      }

      return { camera: sampleKeyframes(frames, p, easeFn) };
    },
  },
  {
    id: 'grand-reveal',
    name: 'Grand Reveal (1:1 → Full)',
    badge: 'Signature',
    icon: '🔭',
    category: 'Cinematic',
    description: 'Opens locked onto the hero detail at actual 1:1 size, glides across crisp textures, then pulls back exponentially to reveal the full photograph.',
    mode: 'camera',
    evaluate(p, ctx) {
      const { wp, scales } = ctx;
      const w0 = wp[0];
      const w1 = wp[1] || wp[0];
      const frames = [
        { t: 0.00, x: w0.x, y: w0.y, scale: scales.detail * 1.15, label: `${w0.label} · 1:1 Detail` },
        { t: 0.34, x: lerp(w0.x, w1.x, 0.35), y: lerp(w0.y, w1.y, 0.35), scale: scales.detail, label: 'Actual-Size Texture Drift' },
        { t: 0.52, x: w0.x, y: w0.y, scale: scales.detail * 0.92, label: 'Pulling Back…' },
        { t: 0.86, x: 0.5, y: 0.5, scale: scales.fit, ease: easeInOutExpo, label: 'Full Frame Reveal' },
        { t: 1.00, x: 0.5, y: 0.5, scale: scales.fit * 1.02, ease: smoothstep, label: 'Full Frame' },
      ];
      return { camera: sampleKeyframes(frames, p), showBadge: true };
    },
  },
  {
    id: 'overview-dive',
    name: 'Overview → 1:1 Deep Dive',
    badge: 'Classic',
    icon: '🎯',
    category: 'Cinematic',
    description: 'Establishes the complete photo first, then dives straight into the hero focal zone at true actual pixel scale and pans across secondary details.',
    mode: 'camera',
    evaluate(p, ctx) {
      const { wp, scales } = ctx;
      const frames = [
        { t: 0.00, x: 0.5, y: 0.5, scale: scales.fit, label: 'Full Photograph' },
        { t: 0.20, x: 0.5, y: 0.5, scale: scales.fit * 1.04, label: 'Establishing Frame' },
        { t: 0.48, x: wp[0].x, y: wp[0].y, scale: scales.detail * 1.1, ease: easeInOutExpo, label: wp[0].label },
        { t: 0.78, x: wp[2].x, y: wp[2].y, scale: scales.detail, ease: smootherstep, label: wp[2].label },
        { t: 1.00, x: wp[1].x, y: wp[1].y, scale: scales.detail * 1.08, ease: smootherstep, label: wp[1].label },
      ];
      return { camera: sampleKeyframes(frames, p), showBadge: true };
    },
  },
  {
    id: 'guided-tour',
    name: '5-Stop Guided Tour',
    badge: 'Documentary',
    icon: '🗺️',
    category: 'Storytelling',
    description: 'Visits all 5 focal waypoints one by one at actual-size zoom with silky camera arcs, editorial callouts, and an epic full-frame finale.',
    mode: 'camera',
    evaluate(p, ctx) {
      const { wp, scales } = ctx;
      const frames = [
        { t: 0.00, x: 0.5, y: 0.5, scale: scales.fit, label: 'Overview' },
        { t: 0.14, x: wp[0].x, y: wp[0].y, scale: scales.detail, label: `01 · ${wp[0].label}` },
        { t: 0.24, x: wp[0].x + 0.02, y: wp[0].y - 0.01, scale: scales.detail * 1.06, label: `01 · ${wp[0].label}` },
        { t: 0.38, x: wp[1].x, y: wp[1].y, scale: scales.detail, label: `02 · ${wp[1].label}` },
        { t: 0.48, x: wp[1].x - 0.015, y: wp[1].y + 0.01, scale: scales.detail * 1.05, label: `02 · ${wp[1].label}` },
        { t: 0.62, x: wp[2].x, y: wp[2].y, scale: scales.detail, label: `03 · ${wp[2].label}` },
        { t: 0.74, x: wp[3].x, y: wp[3].y, scale: scales.detail, label: `04 · ${wp[3].label}` },
        { t: 0.86, x: wp[4].x, y: wp[4].y, scale: scales.detail, label: `05 · ${wp[4].label}` },
        { t: 1.00, x: 0.5, y: 0.5, scale: scales.fit, ease: easeInOutExpo, label: 'Complete View' },
      ];
      return { camera: sampleKeyframes(frames, p), showReticle: true, showBadge: true };
    },
  },
  {
    id: 'loupe-magnifier',
    name: '1:1 Magnifier Loupe',
    badge: 'Interactive Feel',
    icon: '🔍',
    category: 'Inspection',
    description: 'Displays the full photograph softly dimmed while a razor-sharp circular 1:1 actual-size magnifier lens glides smoothly across every hotspot.',
    mode: 'loupe',
    evaluate(p, ctx) {
      const { wp, scales } = ctx;
      const pathPts = [
        { t: 0.00, x: wp[0].x, y: wp[0].y, scale: scales.detail * 1.15, label: wp[0].label },
        { t: 0.24, x: wp[1].x, y: wp[1].y, scale: scales.detail * 1.15, label: wp[1].label },
        { t: 0.48, x: wp[2].x, y: wp[2].y, scale: scales.detail * 1.15, label: wp[2].label },
        { t: 0.72, x: wp[3].x, y: wp[3].y, scale: scales.detail * 1.15, label: wp[3].label },
        { t: 0.90, x: wp[4].x, y: wp[4].y, scale: scales.detail * 1.15, label: wp[4].label },
        { t: 1.00, x: wp[0].x, y: wp[0].y, scale: scales.detail * 1.15, label: wp[0].label },
      ];
      return {
        camera: { x: 0.5, y: 0.5, scale: scales.fit, rot: 0 },
        loupe: sampleKeyframes(pathPts, p, smootherstep),
        showBadge: true,
      };
    },
  },
  {
    id: 'minimap-radar',
    name: 'Radar Mini-Map Explorer',
    badge: 'Pro HUD',
    icon: '📡',
    category: 'Inspection',
    description: 'Full-screen actual-size camera exploration paired with a sleek corner mini-map and live glowing viewport box showing your exact position on the photo.',
    mode: 'minimap',
    evaluate(p, ctx) {
      const { wp, scales } = ctx;
      const frames = [
        { t: 0.00, x: wp[3].x, y: wp[3].y, scale: scales.detail, label: wp[3].label },
        { t: 0.25, x: wp[0].x, y: wp[0].y, scale: scales.detail * 1.12, label: wp[0].label },
        { t: 0.50, x: wp[2].x, y: wp[2].y, scale: scales.detail, label: wp[2].label },
        { t: 0.75, x: wp[1].x, y: wp[1].y, scale: scales.detail * 1.08, label: wp[1].label },
        { t: 0.92, x: wp[4].x, y: wp[4].y, scale: scales.detail, label: wp[4].label },
        { t: 1.00, x: 0.5, y: 0.5, scale: scales.fit, ease: easeInOutExpo, label: 'Full Overview' },
      ];
      return { camera: sampleKeyframes(frames, p, smootherstep), showMiniMap: true, showBadge: true };
    },
  },
  {
    id: 'triptych-split',
    name: 'Triptych Filmstrip Split',
    badge: 'Editorial',
    icon: '🎞️',
    category: 'Creative',
    description: 'Splits the canvas into 3 synchronized actual-size detail panels drifting in counter-motion parallax, then merges seamlessly into the full image.',
    mode: 'triptych',
    evaluate(p, ctx) {
      const { wp, scales } = ctx;
      const merge = smoothstep((p - 0.72) / 0.18);
      const drift = (p - 0.35) * 0.14;
      const panels = [
        { x: wp[0].x + drift * 0.6, y: wp[0].y - drift * 0.4, scale: scales.detail, label: wp[0].label },
        { x: wp[1].x - drift * 0.7, y: wp[1].y + drift * 0.3, scale: scales.detail * 1.05, label: wp[1].label },
        { x: wp[2].x + drift * 0.5, y: wp[2].y + drift * 0.5, scale: scales.detail, label: wp[2].label },
      ];
      return {
        camera: { x: 0.5, y: 0.5, scale: lerp(scales.cover * 1.08, scales.fit, merge), rot: 0, label: merge > 0.5 ? 'Full Photograph' : '3× Actual-Size Triptych' },
        triptych: { panels, merge },
        showBadge: true,
      };
    },
  },
  {
    id: 'panoramic-glider',
    name: 'Panoramic S-Curve Glider',
    badge: 'Silky',
    icon: '🦅',
    category: 'Motion',
    description: 'Drone-like continuous flight across the photo at actual detail scale, tracing a smooth S-curve from upper horizon through mid-frame to foreground.',
    mode: 'camera',
    evaluate(p, ctx) {
      const { scales } = ctx;
      const e = smootherstep(p);
      // S-curve sweep across X while descending Y, then pulling out at end
      const pullOut = smoothstep((p - 0.84) / 0.16);
      const sweepX = 0.5 + Math.sin(e * Math.PI * 2.2 - 0.8) * 0.34;
      const sweepY = lerp(0.22, 0.80, clamp(p / 0.86));
      const scale = scales.detail * Math.pow(scales.fit / scales.detail, pullOut);
      return {
        camera: {
          x: lerp(sweepX, 0.5, pullOut),
          y: lerp(sweepY, 0.5, pullOut),
          scale,
          rot: Math.sin(p * Math.PI * 2) * 0.008 * (1 - pullOut),
          label: pullOut > 0.3 ? 'Full Panorama' : 'Aerial 1:1 Sweep',
        },
        showBadge: true,
      };
    },
  },
  {
    id: 'whip-beat-cuts',
    name: 'Speed-Ramp Beat Cuts',
    badge: 'Viral Reel',
    icon: '⚡',
    category: 'Dynamic',
    description: 'Energetic viral-reel style whip-zooms and snappy beat cuts jumping cleanly across 5 actual-size macro details before snapping to the full frame.',
    mode: 'camera',
    evaluate(p, ctx) {
      const { wp, scales } = ctx;
      const stops = [
        { x: wp[0].x, y: wp[0].y, scale: scales.superDetail, label: wp[0].label },
        { x: wp[1].x, y: wp[1].y, scale: scales.detail * 1.15, label: wp[1].label },
        { x: wp[2].x, y: wp[2].y, scale: scales.superDetail, label: wp[2].label },
        { x: wp[3].x, y: wp[3].y, scale: scales.detail * 1.15, label: wp[3].label },
        { x: wp[4].x, y: wp[4].y, scale: scales.superDetail, label: wp[4].label },
        { x: 0.5, y: 0.5, scale: scales.fit, label: 'Full Photo' },
      ];
      const segCount = stops.length;
      const rawIdx = Math.min(segCount - 1, Math.floor(p * segCount));
      const local = (p * segCount) - rawIdx;
      const cur = stops[rawIdx];
      const prev = stops[Math.max(0, rawIdx - 1)];
      // Fast 22% whip transition, then 78% gentle push-in hold
      const whip = easeOutExpo(clamp(local / 0.24));
      const drift = local * 0.045;
      const isFinal = rawIdx === segCount - 1;
      return {
        camera: {
          x: lerp(prev.x, cur.x, rawIdx === 0 ? 1 : whip),
          y: lerp(prev.y, cur.y, rawIdx === 0 ? 1 : whip),
          scale: lerp(prev.scale, cur.scale, rawIdx === 0 ? 1 : whip) * (isFinal ? 1 + local * 0.025 : 1 + drift),
          rot: (rawIdx % 2 === 0 ? 1 : -1) * (1 - whip) * 0.02,
          label: cur.label,
        },
        flash: rawIdx > 0 && local < 0.08 ? (1 - local / 0.08) * 0.16 : 0,
        showBadge: true,
      };
    },
  },
  {
    id: 'curtain-scan',
    name: 'Luminous Detail Scanner',
    badge: 'Sci-Fi / Tech',
    icon: '✨',
    category: 'Inspection',
    description: 'A glowing scanner band sweeps smoothly across the entire photograph, magnifying the scanned strip to crisp 1:1 actual size in real time.',
    mode: 'scanner',
    evaluate(p, ctx) {
      const { scales } = ctx;
      // Smooth back-and-forth scan line
      const scanPos = 0.12 + 0.76 * (0.5 - 0.5 * Math.cos(p * Math.PI * 2));
      return {
        camera: { x: 0.5, y: 0.5, scale: scales.fit, rot: 0, label: `1:1 Detail Scan · ${Math.round(scanPos * 100)}%` },
        scanner: { pos: scanPos, zoomScale: scales.detail * 1.1 },
        showBadge: true,
      };
    },
  },
  {
    id: 'ken-burns-museum',
    name: 'Museum Ken Burns Float',
    badge: 'Timeless',
    icon: '🏛️',
    category: 'Cinematic',
    description: 'Ultra-slow, gallery-grade documentary drift with subtle 2.5D tilt rotation, gentle zoom breathing, and warm cinematic vignette.',
    mode: 'camera',
    evaluate(p, ctx) {
      const { wp, scales } = ctx;
      const e = smootherstep(p);
      const startScale = scales.cover * 1.02;
      const endScale = scales.detail * 0.95;
      const scale = startScale * Math.pow(endScale / startScale, e);
      return {
        camera: {
          x: lerp(0.5, wp[0].x, e * 0.85),
          y: lerp(0.54, wp[0].y, e * 0.85),
          scale,
          rot: lerp(-0.018, 0.018, e),
          label: wp[0].label,
        },
        warmGrade: 0.12,
        showBadge: true,
      };
    },
  },
  {
    id: 'spiral-orbit',
    name: 'Golden Spiral Inward Orbit',
    badge: 'Artistic',
    icon: '🌀',
    category: 'Motion',
    description: 'Orbits around the outer perimeter details at actual size along a smooth golden spiral, gradually converging onto the central hero peak.',
    mode: 'camera',
    evaluate(p, ctx) {
      const { wp, scales } = ctx;
      const hero = wp[0];
      const pullOut = smoothstep((p - 0.85) / 0.15);
      const orbitP = clamp(p / 0.85);
      const angle = orbitP * Math.PI * 2.5 - Math.PI * 0.5;
      const radius = lerp(0.32, 0.02, smootherstep(orbitP));
      const ox = clamp(hero.x + Math.cos(angle) * radius, 0.12, 0.88);
      const oy = clamp(hero.y + Math.sin(angle) * radius, 0.12, 0.88);
      const scale = scales.detail * Math.pow(scales.fit / scales.detail, pullOut);
      return {
        camera: {
          x: lerp(ox, 0.5, pullOut),
          y: lerp(oy, 0.5, pullOut),
          scale,
          rot: Math.sin(angle) * 0.012 * (1 - pullOut),
          label: pullOut > 0.3 ? 'Full Composition' : 'Spiral Detail Orbit',
        },
        showBadge: true,
      };
    },
  },
  {
    id: 'split-compare',
    name: 'Wide vs 1:1 Split Lens',
    badge: 'Showcase',
    icon: '🌗',
    category: 'Comparison',
    description: 'Sweeps a crisp glass divider across the screen comparing the full wide-angle photograph side by side with its razor-sharp 1:1 actual-size detail.',
    mode: 'split',
    evaluate(p, ctx) {
      const { wp, scales } = ctx;
      // Cycle between 3 focal points while the split divider sweeps smoothly
      const idx = Math.min(2, Math.floor(p * 3));
      const local = (p * 3) - idx;
      const target = wp[idx] || wp[0];
      const divider = 0.15 + 0.70 * (0.5 - 0.5 * Math.cos(local * Math.PI * 2));
      return {
        camera: { x: 0.5, y: 0.5, scale: scales.fit, rot: 0, label: `Wide vs 1:1 · ${target.label}` },
        split: {
          divider,
          detailX: target.x + (local - 0.5) * 0.04,
          detailY: target.y,
          detailScale: scales.detail * 1.15,
          label: target.label,
        },
        showBadge: true,
      };
    },
  },
];
