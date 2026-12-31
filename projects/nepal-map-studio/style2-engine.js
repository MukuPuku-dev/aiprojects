/**
 * Nepal Map Studio — Style II (Vector Infographic Engine)
 * Inspired by clean flat-vector motion graphics (Yesto Pani Huncha style):
 * Royal-cobalt radial studio backdrop, 7-province flat vector palette,
 * crisp white borders, animated infographic cards, counters, coordinate grids,
 * river traces, Dasgaja cross-section, and lake showcase modules.
 */

export const W = 720;
export const H = 1280;

export const PROV_COLORS = {
  1: '#EF4752', // Koshi - coral red
  2: '#FACC15', // Madhesh - golden yellow
  3: '#2EC971', // Bagmati - emerald green
  4: '#9368F4', // Gandaki - vivid purple
  5: '#38BDF8', // Lumbini - sky blue
  6: '#F58E36', // Karnali - vibrant orange
  7: '#EC5E9E', // Sudurpashchim - hot pink
};

export const PROV_NAMES_NE = {
  1: 'कोशी',
  2: 'मधेश',
  3: 'बागमती',
  4: 'गण्डकी',
  5: 'लुम्बिनी',
  6: 'कर्णाली',
  7: 'सुदूरपश्चिम',
};

export const OLD_REGION_COLORS = {
  far_west: '#C87D64',
  mid_west: '#A8B768',
  west: '#6D72D2',
  central: '#35B2D4',
  east: '#7CD3D8',
};

export const ECO_COLORS = {
  himal: '#F1F5F9',
  pahad: '#6EE7B7',
  terai: '#16A34A',
};

const NEP_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
export function toNep(val) {
  return String(val).replace(/\d/g, d => NEP_DIGITS[Number(d)]);
}
export function formatNepNum(n) {
  const s = Math.round(n).toString();
  // Indian/Nepali comma grouping: 1,47,516
  if (s.length <= 3) return toNep(s);
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return toNep(`${rest},${last3}`);
}

export function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
export function easeOutCubic(t) {
  const u = clamp01(t);
  return 1 - Math.pow(1 - u, 3);
}
export function easeInOutCubic(t) {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}
export function easeOutBack(t) {
  const u = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
}
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Compute approximate bounding center of a GeoJSON feature
function computeFeatureCentroid(feat) {
  let minLon = 999, maxLon = -999, minLat = 999, maxLat = -999;
  const walk = coords => {
    if (typeof coords[0] === 'number') {
      if (coords[0] < minLon) minLon = coords[0];
      if (coords[0] > maxLon) maxLon = coords[0];
      if (coords[1] < minLat) minLat = coords[1];
      if (coords[1] > maxLat) maxLat = coords[1];
      return;
    }
    for (const c of coords) walk(c);
  };
  if (feat?.geometry?.coordinates) walk(feat.geometry.coordinates);
  return { lon: (minLon + maxLon) / 2, lat: (minLat + maxLat) / 2, minLon, maxLon, minLat, maxLat };
}

export class VectorMapEngine {
  constructor() {
    this.ready = false;
    this.world = null;
    this.neighbors = null;
    this.nepalBorder = null;
    this.provinces = null;
    this.districts = null;
    this.provById = new Map();
    this.distByKey = new Map();
    this.neighborByKey = new Map();
    this.palikaDots = [];
    this.photoCache = new Map();
  }

  async loadGeoData(basePath = 'nepal_data') {
    if (this.ready) return;
    const [world, neighbors, nepalBorder, provinces, districts] = await Promise.all([
      fetch(`${basePath}/world_countries.geojson`).then(r => r.json()),
      fetch(`${basePath}/neighbor_regions.geojson`).then(r => r.json()),
      fetch(`${basePath}/nepal_border.geojson`).then(r => r.json()),
      fetch(`${basePath}/nepal_provinces.geojson`).then(r => r.json()),
      fetch(`${basePath}/nepal_districts_enriched.geojson`).then(r => r.json()),
    ]);
    this.world = world;
    this.neighbors = neighbors;
    this.nepalBorder = nepalBorder;
    this.provinces = provinces;
    this.districts = districts;

    for (const f of provinces.features || []) {
      const pid = Number(f.properties?.ADM1_EN || 0);
      f._centroid = computeFeatureCentroid(f);
      if (pid) this.provById.set(pid, f);
    }
    for (const f of districts.features || []) {
      const k = String(f.properties?.key || '').toLowerCase();
      f._centroid = {
        lon: Number(f.properties?.centroid_lon) || computeFeatureCentroid(f).lon,
        lat: Number(f.properties?.centroid_lat) || computeFeatureCentroid(f).lat,
      };
      if (k) this.distByKey.set(k, f);
    }
    for (const f of neighbors.features || []) {
      const k = String(f.properties?.key || '').toLowerCase();
      f._centroid = computeFeatureCentroid(f);
      if (k) this.neighborByKey.set(k, f);
    }

    // Generate deterministic micro-dots inside Nepal districts for 753 local-levels sparkle effect
    this.palikaDots = [];
    let seed = 4219;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (const f of districts.features || []) {
      const c = f._centroid;
      for (let i = 0; i < 6; i++) {
        this.palikaDots.push({
          lon: c.lon + (rand() - 0.5) * 0.28,
          lat: c.lat + (rand() - 0.5) * 0.22,
          delay: rand() * 0.8,
        });
      }
    }
    this.ready = true;
  }

  preloadPhotos(story) {
    if (!story?.beats) return;
    for (const b of story.beats) {
      const url = b.photo || b.fx?.photo || '';
      if (url && !this.photoCache.has(url)) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = url;
        this.photoCache.set(url, img);
      }
    }
  }

  // Projection: lon/lat -> canvas (x, y)
  project(lon, lat, cam) {
    const scale = cam.scale; // pixels per degree of lon
    const cosLat = Math.cos((28.4 * Math.PI) / 180);
    const x = W / 2 + (lon - cam.lon) * scale * cosLat;
    const y = (cam.cy ?? H * 0.45) - (lat - cam.lat) * scale;
    return [x, y];
  }

  traceGeometry(ctx, geom, cam) {
    if (!geom) return;
    const drawRing = ring => {
      if (!ring || ring.length < 2) return;
      const [x0, y0] = this.project(ring[0][0], ring[0][1], cam);
      ctx.moveTo(x0, y0);
      for (let i = 1; i < ring.length; i++) {
        const [x, y] = this.project(ring[i][0], ring[i][1], cam);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
    };
    if (geom.type === 'Polygon') {
      for (const ring of geom.coordinates) drawRing(ring);
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        for (const ring of poly) drawRing(ring);
      }
    }
  }

  fillStrokeFeature(ctx, feat, cam, fill, stroke, lineWidth = 1.5, shadow = false) {
    ctx.save();
    if (shadow) {
      ctx.shadowColor = 'rgba(2, 8, 23, 0.55)';
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 9;
    }
    ctx.beginPath();
    this.traceGeometry(ctx, feat.geometry, cam);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill('evenodd');
    }
    if (stroke && lineWidth > 0) {
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }

  drawBackdrop(ctx, cam, showWorld = false, worldAlpha = 0.7) {
    // Signature Yesto Pani Huncha royal-cobalt radial studio backdrop
    const grad = ctx.createRadialGradient(W * 0.5, H * 0.43, 40, W * 0.5, H * 0.48, H * 0.68);
    grad.addColorStop(0, '#1B52A8');
    grad.addColorStop(0.52, '#11377A');
    grad.addColorStop(1, '#081C44');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle world/Asia silhouette layer when requested
    if (showWorld && this.world?.features) {
      ctx.save();
      ctx.globalAlpha = clamp01(worldAlpha);
      for (const f of this.world.features) {
        const name = String(f.properties?.name || f.properties?.NAME || f.properties?.ADMIN || '').toLowerCase();
        if (name === 'nepal') continue;
        this.fillStrokeFeature(ctx, f, cam, '#184082', 'rgba(147, 197, 253, 0.16)', 0.9, false);
      }
      ctx.restore();
    }
  }

  drawRoundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  drawPill(ctx, text, cx, cy, opts = {}) {
    const {
      bg = 'rgba(10, 22, 48, 0.90)',
      color = '#FFFFFF',
      border = 'rgba(255,255,255,0.18)',
      fontSize = 22,
      padX = 16,
      padY = 8,
      radius = 12,
      scale = 1,
      alpha = 1,
      bold = true,
      subText = '',
      subColor = '#CBD5E1',
      subSize = 14,
      shadow = true,
    } = opts;
    if (alpha <= 0.01 || scale <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = clamp01(alpha);
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    const fontFamily = '"Noto Sans Devanagari", "Segoe UI", sans-serif';
    ctx.font = `${bold ? '800' : '600'} ${fontSize}px ${fontFamily}`;
    const mainW = ctx.measureText(text).width;
    let subW = 0;
    if (subText) {
      ctx.font = `700 ${subSize}px ${fontFamily}`;
      subW = ctx.measureText(subText).width;
    }
    const bw = Math.max(mainW, subW) + padX * 2;
    const bh = subText ? (fontSize + subSize + padY * 2 + 4) : (fontSize + padY * 2);
    if (shadow) {
      ctx.shadowColor = 'rgba(2, 6, 23, 0.5)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 5;
    }
    this.drawRoundRect(ctx, -bw / 2, -bh / 2, bw, bh, radius);
    ctx.fillStyle = bg;
    ctx.fill();
    if (border) {
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = border;
      ctx.stroke();
    }
    ctx.shadowColor = 'transparent';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.font = `${bold ? '800' : '600'} ${fontSize}px ${fontFamily}`;
    if (subText) {
      ctx.fillText(text, 0, -subSize * 0.55);
      ctx.fillStyle = subColor;
      ctx.font = `700 ${subSize}px ${fontFamily}`;
      ctx.fillText(subText, 0, fontSize * 0.52);
    } else {
      ctx.fillText(text, 0, 1);
    }
    ctx.restore();
  }

  drawTopTitle(ctx, title, alpha = 1, y = 78) {
    if (!title || alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = clamp01(alpha);
    ctx.font = '900 36px "Noto Sans Devanagari", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(title, W / 2, y);
    ctx.restore();
  }

  drawNepalProvinces(ctx, cam, opts = {}) {
    const {
      mode = 'provinces', // 'provinces' | 'mono' | 'gold' | 'green' | 'old5' | 'eco' | 'dim'
      spotlightProv = 0, // 1..7 or 0
      spotlightDist = '', // district key
      showDistrictLines = false,
      ecoReveal = 1, // 0..1 (0..0.33 himal, 0.33..0.66 pahad, 0.66..1 terai)
      alpha = 1,
    } = opts;
    if (!this.provinces?.features || alpha <= 0.01) return;

    ctx.save();
    ctx.globalAlpha = clamp01(alpha);

    // Outer drop shadow on whole Nepal border first
    if (this.nepalBorder?.features?.[0]) {
      this.fillStrokeFeature(ctx, this.nepalBorder.features[0], cam, 'rgba(8,28,68,0.4)', null, 0, true);
    }

    if (mode === 'eco' && this.districts?.features) {
      for (const f of this.districts.features) {
        const belt = String(f.properties?.belt || 'pahad').toLowerCase();
        let fill = '#224F93';
        if (belt === 'himal' && ecoReveal >= 0.05) fill = ECO_COLORS.himal;
        else if (belt === 'pahad' && ecoReveal >= 0.36) fill = ECO_COLORS.pahad;
        else if (belt === 'terai' && ecoReveal >= 0.68) fill = ECO_COLORS.terai;
        this.fillStrokeFeature(ctx, f, cam, fill, 'rgba(255,255,255,0.22)', 0.6, false);
      }
      if (this.nepalBorder?.features?.[0]) {
        this.fillStrokeFeature(ctx, this.nepalBorder.features[0], cam, null, '#FFFFFF', 2.2, false);
      }
    } else if (mode === 'old5' && this.districts?.features) {
      for (const f of this.districts.features) {
        const pid = Number(f.properties?.province_id || 3);
        let fill = OLD_REGION_COLORS.central;
        if (pid === 7) fill = OLD_REGION_COLORS.far_west;
        else if (pid === 6) fill = OLD_REGION_COLORS.mid_west;
        else if (pid === 4 || pid === 5) fill = OLD_REGION_COLORS.west;
        else if (pid === 1) fill = OLD_REGION_COLORS.east;
        this.fillStrokeFeature(ctx, f, cam, fill, 'rgba(255,255,255,0.55)', 0.9, false);
      }
    } else {
      for (const f of this.provinces.features) {
        const pid = Number(f.properties?.ADM1_EN || 1);
        let fill = PROV_COLORS[pid] || '#38BDF8';
        if (mode === 'mono') fill = '#25589E';
        else if (mode === 'gold') fill = '#F5B82E';
        else if (mode === 'green') fill = '#22C55E';
        else if (mode === 'dim') fill = 'rgba(30, 58, 108, 0.72)';

        const isSpot = spotlightProv > 0 && pid === spotlightProv;
        if (spotlightProv > 0 && !isSpot) {
          // Desaturated darkened province
          ctx.save();
          ctx.globalAlpha = alpha * 0.34;
          this.fillStrokeFeature(ctx, f, cam, fill, 'rgba(255,255,255,0.45)', 1.2, false);
          ctx.restore();
          continue;
        }
        this.fillStrokeFeature(ctx, f, cam, fill, '#FFFFFF', isSpot ? 2.8 : 1.7, isSpot);
      }
      if (showDistrictLines && this.districts?.features) {
        for (const f of this.districts.features) {
          this.fillStrokeFeature(ctx, f, cam, null, 'rgba(255,255,255,0.55)', 0.9, false);
        }
      }
    }

    // Highlight specific district if requested (e.g., Kathmandu, Mugu, Dolpa, Manang, Kaski)
    if (spotlightDist) {
      const keys = Array.isArray(spotlightDist) ? spotlightDist : [spotlightDist];
      for (const dk of keys) {
        const df = this.distByKey.get(String(dk).toLowerCase());
        if (df) {
          this.fillStrokeFeature(ctx, df, cam, '#EF4444', '#FFFFFF', 2.8, true);
        }
      }
    }
    ctx.restore();
  }

  drawSubtitle(ctx, beat, localT, globalT) {
    const words = beat?.words || [];
    let text = '';
    if (words.length) {
      let activeIdx = 0;
      for (let i = 0; i < words.length; i++) {
        if (globalT >= words[i].start) activeIdx = i;
      }
      const chunkSize = 4;
      const chunkStart = Math.floor(activeIdx / chunkSize) * chunkSize;
      text = words.slice(chunkStart, chunkStart + chunkSize).map(w => w.word).join(' ');
    } else if (beat?.narration_ne) {
      const parts = beat.narration_ne.trim().split(/\s+/);
      const chunkSize = 4;
      const totalChunks = Math.max(1, Math.ceil(parts.length / chunkSize));
      const prog = clamp01(localT / Math.max(0.5, beat.duration || 4));
      const cIdx = Math.min(totalChunks - 1, Math.floor(prog * totalChunks));
      text = parts.slice(cIdx * chunkSize, (cIdx + 1) * chunkSize).join(' ');
    }
    if (!text) return;

    ctx.save();
    const fontFamily = '"Noto Sans Devanagari", "Segoe UI", sans-serif';
    ctx.font = `700 22px ${fontFamily}`;
    const maxW = W - 96;
    const rawW = ctx.measureText(text).width;
    const boxW = Math.min(maxW, Math.max(160, rawW + 38));
    const boxH = 48;
    const bx = (W - boxW) / 2;
    const by = H - 152;
    this.drawRoundRect(ctx, bx, by, boxW, boxH, 10);
    ctx.fillStyle = 'rgba(5, 14, 34, 0.80)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(147, 197, 253, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W / 2, by + boxH / 2 + 1, maxW - 24);
    ctx.restore();
  }

  // Draw glowing turquoise lake pin with animated concentric ripple rings
  drawLakeRipple(ctx, lon, lat, cam, t, labelNe, subNe = '', color = '#22D3EE') {
    const [x, y] = this.project(lon, lat, cam);
    ctx.save();
    for (let r = 0; r < 3; r++) {
      const phase = (t * 0.95 + r * 0.33) % 1;
      const rad = 8 + phase * 42;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.globalAlpha = (1 - phase) * 0.75;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 16;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.restore();

    if (labelNe) {
      this.drawPill(ctx, labelNe, x, y - 42, {
        bg: 'rgba(6, 20, 48, 0.92)',
        border: color,
        color: '#FFFFFF',
        fontSize: 20,
        subText: subNe,
        subColor: '#67E8F9',
        subSize: 13,
      });
    }
  }

  // Main frame renderer for Style II
  renderFrame(ctx, story, timelineBeats, globalT) {
    if (!this.ready || !timelineBeats?.length) {
      this.drawBackdrop(ctx, { lon: 84.1, lat: 28.4, scale: 82, cy: H * 0.44 }, false);
      return;
    }

    let bIdx = timelineBeats.length - 1;
    for (let i = 0; i < timelineBeats.length; i++) {
      if (globalT < timelineBeats[i].end) { bIdx = i; break; }
    }
    const beat = timelineBeats[bIdx];
    const localT = Math.max(0, globalT - beat.start);
    const dur = Math.max(0.4, beat.duration || 4);
    const p = clamp01(localT / dur);
    const fx = beat.fx || {};
    const mod = beat.module || 'provinces';

    // Default Nepal framing (exact Yesto Pani Huncha proportions)
    const defaultCam = { lon: 84.15, lat: 28.35, scale: 82, cy: H * 0.44 };
    const camStart = { ...defaultCam, ...(beat.camStart || beat.camera || {}) };
    const camEnd = { ...defaultCam, ...(beat.camEnd || beat.camera || camStart) };
    const camEase = easeInOutCubic(clamp01(localT / Math.min(dur, beat.camDur || dur)));
    const cam = {
      lon: lerp(camStart.lon, camEnd.lon, camEase),
      lat: lerp(camStart.lat, camEnd.lat, camEase),
      scale: lerp(camStart.scale, camEnd.scale, camEase),
      cy: lerp(camStart.cy, camEnd.cy, camEase),
    };

    // 1. Backdrop
    const showWorld = mod === 'world_zoom' || mod === 'neighbors' || mod === 'himal_border';
    this.drawBackdrop(ctx, cam, showWorld, mod === 'world_zoom' ? 0.88 : 0.48);

    // 2. Module-specific vector choreography
    if (mod === 'world_zoom') {
      // Video 1 Scene 1: Asia zoom into Nepal + "नेपालको भूगोल" + red "नेपाल" pill + "भूपरिवेष्ठित"
      const showGreen = easeOutCubic(clamp01((p - 0.12) / 0.3));
      this.drawNepalProvinces(ctx, cam, { mode: p > 0.68 ? 'provinces' : 'green', alpha: Math.max(0.25, showGreen) });
      this.drawTopTitle(ctx, beat.title_ne || story.title_ne || 'नेपालको भूगोल', 1 - clamp01((p - 0.55) / 0.2));
      const [nx, ny] = this.project(84.1, 28.4, cam);
      if (p > 0.18 && p < 0.65) {
        this.drawPill(ctx, 'नेपाल', nx, ny - 54, {
          bg: '#EF4444', border: '#FCA5A5', fontSize: 22, scale: easeOutBack((p - 0.18) / 0.14),
        });
      }
      if (p > 0.52) {
        this.drawPill(ctx, 'भूपरिवेष्ठित', nx, ny + 48, {
          bg: 'rgba(9, 20, 44, 0.92)', border: '#60A5FA', fontSize: 20, scale: easeOutBack((p - 0.52) / 0.16),
        });
      }
    } else if (mod === 'neighbors') {
      // Video 1 Scene 2: Tibet (north) + 4 direction arrows + 5 Indian states sequentially
      const tibetF = this.neighborByKey.get('tibet');
      if (tibetF) {
        this.fillStrokeFeature(ctx, tibetF, cam, '#CBD5E1', '#94A3B8', 1.4, true);
      }
      const statesOrder = [
        { key: 'uttarakhand', ne: 'उत्तराखण्ड', at: 0.36, lon: 79.2, lat: 30.0 },
        { key: 'uttar_pradesh', ne: 'उत्तर प्रदेश', at: 0.48, lon: 80.8, lat: 27.1 },
        { key: 'bihar', ne: 'बिहार', at: 0.62, lon: 85.4, lat: 25.8 },
        { key: 'west_bengal', ne: 'पश्चिम बङ्गाल', at: 0.74, lon: 87.9, lat: 24.7 },
        { key: 'sikkim', ne: 'सिक्किम', at: 0.84, lon: 88.6, lat: 27.6 },
      ];
      for (const st of statesOrder) {
        if (p >= st.at) {
          const sf = this.neighborByKey.get(st.key);
          const a = easeOutCubic((p - st.at) / 0.12);
          if (sf) {
            ctx.save();
            ctx.globalAlpha = a;
            this.fillStrokeFeature(ctx, sf, cam, '#CBD5E1', '#64748B', 1.2, false);
            ctx.restore();
          }
        }
      }
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces' });

      // China / Tibet badges
      const [tx, ty] = this.project(85.2, 31.3, cam);
      this.drawPill(ctx, 'चीन', tx + 48, ty - 84, { bg: '#EF4444', border: '#FCA5A5', fontSize: 22, scale: easeOutBack(p / 0.12) });
      this.drawPill(ctx, 'तिब्बत', tx, ty - 22, { bg: 'rgba(12, 26, 54, 0.92)', subText: 'स्वशासित क्षेत्र', fontSize: 20, scale: easeOutBack((p - 0.06) / 0.14) });

      // Direction arrows (उत्तर, पूर्व, दक्षिण, पश्चिम)
      const [nx, ny] = this.project(84.1, 28.4, cam);
      if (p < 0.48) {
        this.drawPill(ctx, '▲ उत्तर', nx - 20, ny - 95, { bg: '#2563EB', border: '#93C5FD', fontSize: 17, scale: easeOutBack((p - 0.08) / 0.12) });
      }
      if (p >= 0.18 && p < 0.48) {
        this.drawPill(ctx, 'पूर्व ▶', nx + 210, ny + 48, { bg: '#2563EB', border: '#93C5FD', fontSize: 17, scale: easeOutBack((p - 0.18) / 0.1) });
        this.drawPill(ctx, '▼ दक्षिण', nx + 18, ny + 115, { bg: '#2563EB', border: '#93C5FD', fontSize: 17, scale: easeOutBack((p - 0.24) / 0.1) });
        this.drawPill(ctx, '◀ पश्चिम', nx - 200, ny + 25, { bg: '#2563EB', border: '#93C5FD', fontSize: 17, scale: easeOutBack((p - 0.30) / 0.1) });
      }

      // State labels + India pill
      for (const st of statesOrder) {
        if (p >= st.at) {
          const [sx, sy] = this.project(st.lon, st.lat, cam);
          this.drawPill(ctx, st.ne, sx, sy, { bg: 'rgba(10, 22, 48, 0.92)', fontSize: 15, padX: 10, padY: 5, scale: easeOutBack((p - st.at) / 0.1) });
        }
      }
      if (p >= 0.36) {
        const [ix, iy] = this.project(82.8, 24.4, cam);
        this.drawPill(ctx, 'भारत', ix, iy, { bg: 'rgba(10, 22, 48, 0.95)', border: '#60A5FA', fontSize: 22, scale: easeOutBack((p - 0.36) / 0.12) });
      }
    } else if (mod === 'himal_border') {
      // Video 1 Scene 3: Northern border Himalayas icy white ridge
      const tibetF = this.neighborByKey.get('tibet');
      if (tibetF) this.fillStrokeFeature(ctx, tibetF, cam, '#CBD5E1', '#94A3B8', 1.2, false);
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces', alpha: 0.72 });
      // Highlight northern Himalayan districts in snow white
      const rev = easeOutCubic(clamp01(p / 0.6));
      if (this.districts?.features) {
        ctx.save();
        ctx.globalAlpha = rev;
        for (const f of this.districts.features) {
          if (f.properties?.belt === 'himal') {
            this.fillStrokeFeature(ctx, f, cam, '#F8FAFC', '#BAE6FD', 1.4, true);
          }
        }
        ctx.restore();
      }
      const [hx, hy] = this.project(84.4, 29.5, cam);
      this.drawPill(ctx, 'हिमालय', hx, hy - 36, { bg: 'rgba(10, 22, 48, 0.92)', border: '#E0F2FE', fontSize: 24, scale: easeOutBack((p - 0.15) / 0.2) });
    } else if (mod === 'river_east' || mod === 'river_west') {
      // Video 1 Scenes 4 & 5: Zoom into Koshi (Mechi River) or Sudurpashchim (Mahakali River)
      const isEast = mod === 'river_east';
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces', spotlightProv: isEast ? 1 : 7 });
      // Animated glowing river stroke
      const pts = isEast
        ? [[88.14, 27.82], [88.08, 27.42], [88.12, 27.08], [88.17, 26.75], [88.08, 26.44]]
        : [[80.92, 30.18], [80.62, 29.85], [80.35, 29.56], [80.24, 29.24], [80.14, 28.94], [80.07, 28.72]];
      const drawProg = easeOutCubic(clamp01(p / 0.65));
      ctx.save();
      ctx.beginPath();
      const totalSegs = pts.length - 1;
      const fIdx = drawProg * totalSegs;
      const [sx0, sy0] = this.project(pts[0][0], pts[0][1], cam);
      ctx.moveTo(sx0, sy0);
      for (let i = 0; i < totalSegs; i++) {
        const segP = clamp01(fIdx - i);
        if (segP <= 0) break;
        const lon = lerp(pts[i][0], pts[i + 1][0], segP);
        const lat = lerp(pts[i][1], pts[i + 1][1], segP);
        const [rx, ry] = this.project(lon, lat, cam);
        ctx.lineTo(rx, ry);
      }
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = '#38BDF8';
      ctx.shadowBlur = 18;
      ctx.stroke();
      ctx.strokeStyle = '#E0F2FE';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();

      const mid = pts[Math.floor(pts.length / 2)];
      const [lx, ly] = this.project(mid[0], mid[1], cam);
      this.drawPill(ctx, isEast ? 'मेची नदी' : 'महाकाली नदी', lx + (isEast ? -35 : 55), ly, {
        bg: 'rgba(14, 116, 144, 0.92)',
        border: '#7DD3FC',
        subText: isEast ? 'पूर्वी सिमाना' : 'पश्चिमी सिमाना',
        fontSize: 22,
        scale: easeOutBack((p - 0.12) / 0.2),
      });
    } else if (mod === 'south_dasgaja') {
      // Video 1 Scene 6: Southern border pillars + animated Dasgaja (10 Gaj) cross-section card!
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces' });
      const southPts = [
        [80.4, 28.65], [81.4, 28.05], [82.6, 27.68], [83.6, 27.45],
        [84.9, 27.0], [86.0, 26.68], [87.2, 26.42], [87.95, 26.45],
      ];
      const pinP = easeOutCubic(clamp01(p / 0.25));
      ctx.save();
      ctx.globalAlpha = pinP;
      for (const [lon, lat] of southPts) {
        const [px, py] = this.project(lon, lat, cam);
        ctx.beginPath();
        ctx.arc(px, py, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#EF4444';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();
      }
      ctx.restore();

      if (p < 0.34) {
        const [cx, cy] = this.project(84.2, 27.2, cam);
        this.drawPill(ctx, 'सीमा स्तम्भ', cx, cy + 52, { bg: '#EF4444', subText: 'दक्षिणी सिमाना', fontSize: 20, scale: easeOutBack(p / 0.14) });
      } else {
        // Slide up Dasgaja 10-Gaj cross-section infographic card!
        const cardP = easeOutBack(clamp01((p - 0.34) / 0.16));
        ctx.save();
        const cw = 610, ch = 228;
        const cx = (W - cw) / 2, cy = 675;
        ctx.translate(W / 2, cy + ch / 2);
        ctx.scale(cardP, cardP);
        ctx.translate(-cw / 2, -ch / 2);

        // Card container
        this.drawRoundRect(ctx, 0, 0, cw, ch, 22);
        ctx.fillStyle = '#0F172A';
        ctx.shadowColor = 'rgba(2, 6, 23, 0.65)';
        ctx.shadowBlur = 24;
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.save();
        this.drawRoundRect(ctx, 0, 0, cw, ch, 22);
        ctx.clip();

        // Top Nepal green strip
        ctx.fillStyle = '#15803D';
        ctx.fillRect(0, 0, cw, 62);
        // Middle No-Man's-Land dark strip
        ctx.fillStyle = '#1E293B';
        ctx.fillRect(0, 62, cw, 104);
        // Bottom India blue strip
        ctx.fillStyle = '#1D4ED8';
        ctx.fillRect(0, 166, cw, 62);

        // Diagonal subtle stripes in empty land
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 8;
        for (let sx = -40; sx < cw + 80; sx += 32) {
          ctx.beginPath(); ctx.moveTo(sx, 62); ctx.lineTo(sx - 40, 166); ctx.stroke();
        }
        // Dashed border lines + red pillars
        ctx.setLineDash([12, 8]);
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(0, 62); ctx.lineTo(cw, 62); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, 166); ctx.lineTo(cw, 166); ctx.stroke();
        ctx.setLineDash([]);
        for (let px = 48; px < cw; px += 110) {
          ctx.fillStyle = '#EF4444';
          ctx.beginPath(); ctx.arc(px, 62, 6, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.arc(px, 166, 6, 0, Math.PI * 2); ctx.fill();
        }

        // Labels inside cross-section
        ctx.font = '800 22px "Noto Sans Devanagari", sans-serif';
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('नेपाल', 26, 32);
        ctx.fillText('भारत', 26, 198);

        // Double vertical arrow + १० गज
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(305, 72); ctx.lineTo(305, 156); ctx.stroke();
        ctx.fillStyle = '#FACC15';
        ctx.beginPath(); ctx.moveTo(305, 67); ctx.lineTo(298, 79); ctx.lineTo(312, 79); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(305, 161); ctx.lineTo(298, 149); ctx.lineTo(312, 149); ctx.closePath(); ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '900 34px "Noto Sans Devanagari", sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText('१० गज', 284, 108);
        ctx.fillStyle = '#CBD5E1';
        ctx.font = '700 16px "Noto Sans Devanagari", sans-serif';
        ctx.fillText('खाली जमिन', 284, 138);

        // Golden दशगजा pill popping on right!
        if (p > 0.68) {
          const gp = easeOutBack((p - 0.68) / 0.14);
          this.drawPill(ctx, 'दशगजा', 468, 114, { bg: '#F59E0B', color: '#0F172A', border: '#FDE68A', fontSize: 26, padX: 24, padY: 10, scale: gp });
        }
        ctx.restore();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        this.drawRoundRect(ctx, 0, 0, cw, ch, 22);
        ctx.stroke();
        ctx.restore();
      }
    } else if (mod === 'coord_grid') {
      // Video 1 Scene 7: Latitude & Longitude dashed bounding grid + 4 navy badges!
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces' });
      const [xMin, yTop] = this.project(80.06, 30.45, cam);
      const [xMax, yBot] = this.project(88.20, 26.36, cam);

      ctx.save();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      // Bottom lat (26°22' N)
      if (p > 0.05) {
        const lp = easeOutCubic((p - 0.05) / 0.18);
        ctx.beginPath(); ctx.moveTo(40, yBot); ctx.lineTo(lerp(40, W - 40, lp), yBot); ctx.stroke();
      }
      // Top lat (30°27' N)
      if (p > 0.25) {
        const lp = easeOutCubic((p - 0.25) / 0.18);
        ctx.beginPath(); ctx.moveTo(40, yTop); ctx.lineTo(lerp(40, W - 40, lp), yTop); ctx.stroke();
      }
      // Left lon (80°4' E)
      if (p > 0.52) {
        const lp = easeOutCubic((p - 0.52) / 0.18);
        ctx.beginPath(); ctx.moveTo(xMin, 140); ctx.lineTo(xMin, lerp(140, 960, lp)); ctx.stroke();
      }
      // Right lon (88°12' E)
      if (p > 0.72) {
        const lp = easeOutCubic((p - 0.72) / 0.18);
        ctx.beginPath(); ctx.moveTo(xMax, 140); ctx.lineTo(xMax, lerp(140, 960, lp)); ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();

      if (p > 0.08) this.drawPill(ctx, "२६° २२' उ", xMax - 20, yBot + 24, { fontSize: 18, border: '#38BDF8', scale: easeOutBack((p - 0.08) / 0.12) });
      if (p > 0.28) this.drawPill(ctx, "३०° २७' उ", xMax - 20, yTop - 24, { fontSize: 18, border: '#38BDF8', scale: easeOutBack((p - 0.28) / 0.12) });
      if (p > 0.56) this.drawPill(ctx, "८०° ४' पू", xMin + 55, yBot + 66, { fontSize: 18, border: '#FACC15', scale: easeOutBack((p - 0.56) / 0.12) });
      if (p > 0.76) this.drawPill(ctx, "८८° १२' पू", xMax - 55, yBot + 66, { fontSize: 18, border: '#FACC15', scale: easeOutBack((p - 0.76) / 0.12) });
    } else if (mod === 'area_counter') {
      // Video 1 Scene 8: Gold Nepal + animated count-up card 0 -> १,४७,५१६ वर्ग किलोमिटर
      this.drawNepalProvinces(ctx, cam, { mode: 'gold' });
      const countP = easeOutCubic(clamp01((p - 0.1) / 0.62));
      const targetVal = Number(fx.target_num || 147516);
      const curVal = Math.round(targetVal * countP);
      const cardS = easeOutBack(clamp01((p - 0.08) / 0.18));
      this.drawPill(ctx, formatNepNum(curVal), W / 2, 760, {
        bg: 'rgba(10, 22, 48, 0.94)',
        border: '#FACC15',
        color: '#FFFFFF',
        fontSize: 48,
        padX: 46,
        padY: 22,
        radius: 18,
        subText: fx.unit_ne || 'वर्ग किलोमिटर',
        subColor: '#FDE68A',
        subSize: 20,
        scale: cardS,
      });
    } else if (mod === 'eco_zones' || mod === 'outro_statement') {
      // Video 1 Scenes 9 & 10: Himal / Pahad / Terai bands + badges + closing statement
      const ecoRev = mod === 'outro_statement' ? 1 : p;
      this.drawNepalProvinces(ctx, cam, { mode: 'eco', ecoReveal: ecoRev });
      const [hx, hy] = this.project(84.4, 29.8, cam);
      const [px, py] = this.project(83.8, 28.3, cam);
      const [tx, ty] = this.project(84.6, 26.8, cam);
      if (ecoRev >= 0.10) this.drawPill(ctx, 'हिमाल', hx, hy - 22, { fontSize: 20, border: '#F8FAFC', scale: easeOutBack((ecoRev - 0.10) / 0.15) });
      if (ecoRev >= 0.40) this.drawPill(ctx, 'पहाड', px, py, { fontSize: 20, border: '#6EE7B7', scale: easeOutBack((ecoRev - 0.40) / 0.15) });
      if (ecoRev >= 0.70) this.drawPill(ctx, 'तराई', tx, ty + 32, { fontSize: 20, border: '#22C55E', scale: easeOutBack((ecoRev - 0.70) / 0.15) });

      if (mod === 'outro_statement') {
        const line1 = fx.line1 || 'सानो देखिने,';
        const line2 = fx.line2 || 'तर विशाल';
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 40px "Noto Sans Devanagari", sans-serif';
        ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
        ctx.shadowBlur = 16;
        if (p > 0.18) {
          ctx.globalAlpha = easeOutCubic((p - 0.18) / 0.22);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(p > 0.55 ? `${line1} ${line2}` : line1, W / 2, 795);
        }
        ctx.restore();
      }
    } else if (mod === 'constitution_book') {
      // Video 2 Scene 1: Red Constitution 2072 book + morphing monochrome -> old5 -> 7 provinces
      this.drawTopTitle(ctx, beat.title_ne || story.title_ne || 'नेपालको संघीय संरचना', 1 - clamp01((p - 0.25) / 0.15));
      if (p > 0.14) {
        const mapMode = p < 0.35 ? 'mono' : p < 0.72 ? 'old5' : 'provinces';
        this.drawNepalProvinces(ctx, cam, { mode: mapMode, alpha: easeOutCubic((p - 0.14) / 0.16) });
      }
      // Draw Constitution Book (centers first, then shrinks and rises above Nepal, then fades out)
      if (p < 0.44) {
        const liftP = easeInOutCubic(clamp01((p - 0.12) / 0.20));
        const fadeOut = 1 - clamp01((p - 0.34) / 0.10);
        const bx = W / 2;
        const by = lerp(H * 0.44, 215, liftP);
        const sc = lerp(1.0, 0.56, liftP) * easeOutBack(clamp01(p / 0.14));
        ctx.save();
        ctx.globalAlpha = fadeOut;
        ctx.translate(bx, by);
        ctx.scale(sc, sc);
        const bw = 200, bh = 265;
        this.drawRoundRect(ctx, -bw / 2, -bh / 2, bw, bh, 12);
        ctx.fillStyle = '#B91C1C';
        ctx.shadowColor = 'rgba(2, 6, 23, 0.65)';
        ctx.shadowBlur = 24;
        ctx.fill();
        ctx.shadowColor = 'transparent';
        // Spine & gold trim
        ctx.fillStyle = '#991B1B';
        ctx.fillRect(-bw / 2, -bh / 2, 22, bh);
        ctx.strokeStyle = '#FDE68A';
        ctx.lineWidth = 2.5;
        this.drawRoundRect(ctx, -bw / 2 + 28, -bh / 2 + 16, bw - 42, bh - 32, 6);
        ctx.stroke();
        // Emblem circle
        ctx.beginPath(); ctx.arc(10, -56, 24, 0, Math.PI * 2);
        ctx.strokeStyle = '#FDE68A'; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.fillStyle = '#FDE68A';
        ctx.font = '800 22px "Noto Sans Devanagari", sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('नेपालको', 10, 6);
        ctx.fillText('संविधान', 10, 36);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '900 32px "Noto Sans Devanagari", sans-serif';
        ctx.fillText('२०७२', 10, 82);
        ctx.restore();
      }
    } else if (mod === 'tier_bars' || mod === 'outro_tiers') {
      // Video 2 Scenes 2 & 7: 7-province Nepal + red "३ तह" badge + 3 gradient tier bars!
      if (mod === 'outro_tiers') {
        this.drawTopTitle(ctx, fx.heading || 'तीन तहका सरकार', easeOutCubic(clamp01((p - 0.55) / 0.25)), 118);
      }
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces' });
      const tiers = fx.tiers || [
        { label: 'संघ', c1: '#F97316', c2: '#EF4444', at: 0.08 },
        { label: 'प्रदेश', c1: '#38BDF8', c2: '#0EA5E9', at: 0.28 },
        { label: 'स्थानीय तह', c1: '#A855F7', c2: '#7C3AED', at: 0.48 },
      ];
      if (p > 0.52) {
        this.drawPill(ctx, '३', W / 2, 188, {
          bg: '#EF4444', border: '#FCA5A5', fontSize: 32, padX: 20, padY: 10, subText: 'तह', subSize: 14, scale: easeOutBack((p - 0.52) / 0.16),
        });
      }
      tiers.forEach((tier, idx) => {
        if (p < tier.at) return;
        const tp = easeOutBack((p - tier.at) / 0.16);
        const bw = 440, bh = 58;
        const y = 700 + idx * 78;
        ctx.save();
        ctx.translate(W / 2, y);
        ctx.scale(tp, tp);
        const g = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0);
        g.addColorStop(0, tier.c1);
        g.addColorStop(1, tier.c2);
        this.drawRoundRect(ctx, -bw / 2, -bh / 2, bw, bh, 14);
        ctx.fillStyle = g;
        ctx.shadowColor = 'rgba(2, 6, 23, 0.5)';
        ctx.shadowBlur = 16;
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '800 26px "Noto Sans Devanagari", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tier.label, 0, 1);
        ctx.restore();
      });
    } else if (mod === 'counter_badges') {
      // Video 2 Scene 3: Top red badges (७ प्रदेश, ७७ जिल्ला, ७५३ स्थानीय तह) + district borders + micro dots!
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces', showDistrictLines: p > 0.34 });
      if (p > 0.60) {
        const dotP = clamp01((p - 0.60) / 0.30);
        ctx.save();
        for (const d of this.palikaDots) {
          if (dotP < d.delay) continue;
          const [dx, dy] = this.project(d.lon, d.lat, cam);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
          ctx.beginPath(); ctx.arc(dx, dy, 2.2, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
      if (p > 0.05) {
        this.drawPill(ctx, '७', 165, 215, { bg: '#EF4444', border: '#FCA5A5', fontSize: 30, padX: 22, subText: 'प्रदेश', subSize: 15, scale: easeOutBack((p - 0.05) / 0.14) });
      }
      if (p > 0.34) {
        this.drawPill(ctx, '७७', 360, 215, { bg: '#EF4444', border: '#FCA5A5', fontSize: 30, padX: 22, subText: 'जिल्ला', subSize: 15, scale: easeOutBack((p - 0.34) / 0.14) });
      }
      if (p > 0.60) {
        const cnt = Math.round(753 * easeOutCubic(clamp01((p - 0.60) / 0.25)));
        this.drawPill(ctx, toNep(cnt), 555, 215, { bg: '#EF4444', border: '#FCA5A5', fontSize: 30, padX: 22, subText: 'स्थानीय तह', subSize: 15, scale: easeOutBack((p - 0.60) / 0.14) });
      }
    } else if (mod === 'capital_zoom') {
      // Video 2 Scene 4: Zoom into Kathmandu + red highlight + "काठमाडौँ • संघीय राजधानी" badge
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces', spotlightDist: 'kathmandu' });
      const [kx, ky] = this.project(85.324, 27.717, cam);
      this.drawLakeRipple(ctx, 85.324, 27.717, cam, globalT, '', '', '#FCA5A5');
      this.drawPill(ctx, 'काठमाडौँ', kx, ky - 86, {
        bg: '#EF4444', border: '#FECACA', fontSize: 30, padX: 26, padY: 12,
        subText: 'संघीय राजधानी', subColor: '#FEF2F2', subSize: 16,
        scale: easeOutBack(clamp01((p - 0.12) / 0.18)),
      });
    } else if (mod === 'province_tour') {
      // Video 2 Scene 5: Spotlight each of the 7 provinces sequentially!
      const order = [1, 2, 3, 4, 5, 6, 7];
      const idx = Math.min(order.length - 1, Math.floor(p * order.length));
      const activePid = order[idx];
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces', spotlightProv: activePid });
      this.drawPill(ctx, '७', W / 2, 200, { bg: '#EF4444', border: '#FCA5A5', fontSize: 30, padX: 22, subText: 'प्रदेश', subSize: 15 });
      const pf = this.provById.get(activePid);
      if (pf?._centroid) {
        const [px, py] = this.project(pf._centroid.lon, pf._centroid.lat, cam);
        this.drawPill(ctx, PROV_NAMES_NE[activePid], px, py, {
          bg: 'rgba(9, 20, 44, 0.92)', border: '#FFFFFF', fontSize: 22, padX: 18, padY: 8,
        });
      }
    } else if (mod === 'palika_grid' || mod === 'stat_grid') {
      // Video 2 Scene 6 & Reusable 2x2 Vibrant Stat Cards!
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces', showDistrictLines: mod === 'palika_grid' });
      if (fx.top_badge_num) {
        this.drawPill(ctx, fx.top_badge_num, W / 2, 168, {
          bg: '#EF4444', border: '#FCA5A5', fontSize: 30, padX: 24, subText: fx.top_badge_sub || '', subSize: 15,
        });
      }
      const cards = fx.cards || [
        { num: '६', label: 'महानगरपालिका', c1: '#F97316', c2: '#EA580C', at: 0.10 },
        { num: '११', label: 'उपमहानगरपालिका', c1: '#38BDF8', c2: '#0284C7', at: 0.32 },
        { num: '२७६', label: 'नगरपालिका', c1: '#A855F7', c2: '#7C3AED', at: 0.54 },
        { num: '४६०', label: 'गाउँपालिका', c1: '#FACC15', c2: '#EAB308', textColor: '#0F172A', at: 0.74 },
      ];
      cards.forEach((c, idx) => {
        if (p < (c.at ?? idx * 0.2)) return;
        const cp = easeOutBack((p - (c.at ?? idx * 0.2)) / 0.16);
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cw = 278, ch = 128;
        const cx = col === 0 ? (W / 2 - cw / 2 - 14) : (W / 2 + cw / 2 + 14);
        const cy = 720 + row * 148;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(cp, cp);
        const g = ctx.createLinearGradient(-cw / 2, -ch / 2, cw / 2, ch / 2);
        g.addColorStop(0, c.c1);
        g.addColorStop(1, c.c2);
        this.drawRoundRect(ctx, -cw / 2, -ch / 2, cw, ch, 20);
        ctx.fillStyle = g;
        ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
        ctx.shadowBlur = 18;
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 2;
        ctx.stroke();
        const tc = c.textColor || '#FFFFFF';
        ctx.fillStyle = tc;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `900 ${c.num.length > 5 ? 30 : 42}px "Noto Sans Devanagari", sans-serif`;
        ctx.fillText(c.num, 0, -18);
        ctx.font = '800 19px "Noto Sans Devanagari", sans-serif';
        ctx.fillText(c.label, 0, 28);
        ctx.restore();
      });
    } else if (mod === 'lake_intro') {
      // Video 3 Scene 1: Nepal Lakes Intro — turquoise ripples across Nepal + 5,358 counter!
      this.drawTopTitle(ctx, beat.title_ne || 'नेपालका प्रमुख तालहरू', 1, 92);
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces' });
      const lakes = fx.lakes || [
        [82.09, 29.53], [82.95, 29.20], [83.85, 28.68], [83.95, 28.21],
        [85.41, 28.08], [87.93, 27.01], [80.95, 28.69], [84.43, 27.62],
        [83.10, 27.62], [85.16, 27.61],
      ];
      lakes.forEach((lk, i) => {
        if (p > i * 0.06) this.drawLakeRipple(ctx, lk[0], lk[1], cam, globalT + i * 0.3, '', '', '#22D3EE');
      });
      const cnt = Math.round(5358 * easeOutCubic(clamp01((p - 0.15) / 0.55)));
      this.drawPill(ctx, `${formatNepNum(cnt)}+`, W / 2, 815, {
        bg: 'rgba(6, 20, 48, 0.94)', border: '#22D3EE', fontSize: 46, padX: 40, padY: 20, radius: 20,
        subText: 'ताल, पोखरी तथा सिमसार क्षेत्र', subColor: '#67E8F9', subSize: 19,
        scale: easeOutBack(clamp01((p - 0.12) / 0.18)),
      });
    } else if (mod === 'lake_spotlight') {
      // Video 3 Spotlight: Zoom to district + turquoise ripple + photo badge + floating stat card!
      const pid = Number(fx.province_id || 0);
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces', spotlightProv: pid, spotlightDist: fx.district || '' });
      if (fx.lon && fx.lat) {
        this.drawLakeRipple(ctx, fx.lon, fx.lat, cam, globalT, fx.lake_ne || '', fx.district_ne || '', fx.color || '#22D3EE');
      }
      if (fx.top_tag) {
        this.drawPill(ctx, fx.top_tag, W / 2, 132, {
          bg: fx.tag_bg || '#0891B2', border: '#A5F3FC', fontSize: 22, padX: 24, padY: 10,
          scale: easeOutBack(clamp01(p / 0.18)),
        });
      }
      // Bottom-center sleek infographic card (with optional circular photo thumbnail!)
      const cardP = easeOutBack(clamp01((p - 0.12) / 0.2));
      const cw = 590, ch = 166;
      const cy = 835;
      ctx.save();
      ctx.translate(W / 2, cy);
      ctx.scale(cardP, cardP);
      this.drawRoundRect(ctx, -cw / 2, -ch / 2, cw, ch, 22);
      ctx.fillStyle = 'rgba(7, 19, 44, 0.94)';
      ctx.shadowColor = 'rgba(2, 6, 23, 0.65)';
      ctx.shadowBlur = 22;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = fx.color || '#22D3EE';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      const photoUrl = beat.photo || fx.photo || '';
      const img = photoUrl ? this.photoCache.get(photoUrl) : null;
      const hasImg = img && img.complete && img.naturalWidth > 0;
      let textX = 0;
      if (hasImg) {
        ctx.save();
        this.drawRoundRect(ctx, -cw / 2 + 16, -ch / 2 + 16, 134, 134, 16);
        ctx.clip();
        const ar = img.naturalWidth / img.naturalHeight;
        let dw = 134, dh = 134;
        if (ar > 1) dw = 134 * ar; else dh = 134 / ar;
        ctx.drawImage(img, -cw / 2 + 16 - (dw - 134) / 2, -ch / 2 + 16 - (dh - 134) / 2, dw, dh);
        ctx.restore();
        textX = 76;
      }
      ctx.textAlign = hasImg ? 'left' : 'center';
      ctx.textBaseline = 'middle';
      const tx = hasImg ? (-cw / 2 + 170) : 0;
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 30px "Noto Sans Devanagari", sans-serif';
      ctx.fillText(fx.card_title || fx.lake_ne || '', tx, -34);
      ctx.fillStyle = '#67E8F9';
      ctx.font = '800 22px "Noto Sans Devanagari", sans-serif';
      ctx.fillText(fx.card_metric || '', tx, 6);
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '700 18px "Noto Sans Devanagari", sans-serif';
      ctx.fillText(fx.card_sub || '', tx, 42);
      ctx.restore();
    } else if (mod === 'lake_compare') {
      // Video 3 Animated Bar Comparison (Depth: Rara 167m vs Shey Phoksundo 145m!)
      this.drawTopTitle(ctx, fx.heading || 'गहिराइ तुलना (मिटर)', 1, 110);
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces', alpha: 0.85 });
      const bars = fx.bars || [
        { label: 'रारा ताल', sub: 'मुगु (सबैभन्दा गहिरो)', val: 167, max: 180, unit: 'मि.', c1: '#22D3EE', c2: '#0284C7' },
        { label: 'शे-फोक्सुण्डो', sub: 'डोल्पा', val: 145, max: 180, unit: 'मि.', c1: '#A855F7', c2: '#7C3AED' },
      ];
      const baseY = 955;
      const maxH = 260;
      bars.forEach((b, i) => {
        const bp = easeOutCubic(clamp01((p - 0.12 - i * 0.15) / 0.45));
        const bh = Math.max(12, (b.val / b.max) * maxH * bp);
        const bw = 190;
        const bx = W / 2 + (i === 0 ? -125 : 125) - bw / 2;
        const by = baseY - bh;
        ctx.save();
        const g = ctx.createLinearGradient(bx, by, bx, baseY);
        g.addColorStop(0, b.c1);
        g.addColorStop(1, b.c2);
        this.drawRoundRect(ctx, bx, by, bw, bh, 16);
        ctx.fillStyle = g;
        ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
        ctx.shadowBlur = 18;
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.font = '900 32px "Noto Sans Devanagari", sans-serif';
        ctx.fillText(`${toNep(Math.round(b.val * bp))} ${b.unit}`, bx + bw / 2, by - 24);
        ctx.font = '800 22px "Noto Sans Devanagari", sans-serif';
        ctx.fillText(b.label, bx + bw / 2, baseY + 30);
        ctx.fillStyle = '#94A3B8';
        ctx.font = '700 15px "Noto Sans Devanagari", sans-serif';
        ctx.fillText(b.sub, bx + bw / 2, baseY + 56);
        ctx.restore();
      });
    } else if (mod === 'lake_duet') {
      // Video 3 Twin Lakes Spotlight + Side-by-Side Cards
      const dists = (fx.items || []).map(it => it.district).filter(Boolean);
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces', spotlightDist: dists });
      const items = fx.items || [];
      items.forEach((it, idx) => {
        if (it.lon && it.lat) {
          this.drawLakeRipple(ctx, it.lon, it.lat, cam, globalT + idx * 0.4, it.name_ne, it.district_ne, it.color || '#22D3EE');
        }
        const cp = easeOutBack(clamp01((p - 0.12 - idx * 0.18) / 0.18));
        const cw = 290, ch = 158;
        const cx = W / 2 + (idx === 0 ? -156 : 156);
        const cy = 835;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(cp, cp);
        this.drawRoundRect(ctx, -cw / 2, -ch / 2, cw, ch, 20);
        ctx.fillStyle = 'rgba(7, 19, 44, 0.94)';
        ctx.shadowColor = 'rgba(2, 6, 23, 0.6)';
        ctx.shadowBlur = 18;
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = it.color || '#22D3EE';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '900 25px "Noto Sans Devanagari", sans-serif';
        ctx.fillText(it.name_ne || '', 0, -34);
        ctx.fillStyle = it.color || '#67E8F9';
        ctx.font = '800 19px "Noto Sans Devanagari", sans-serif';
        ctx.fillText(it.badge || '', 0, 6);
        ctx.fillStyle = '#CBD5E1';
        ctx.font = '700 16px "Noto Sans Devanagari", sans-serif';
        ctx.fillText(it.sub || '', 0, 40);
        ctx.restore();
      });
    } else {
      this.drawNepalProvinces(ctx, cam, { mode: 'provinces' });
    }

    // 3. Clean Editorial Subtitle Pill
    this.drawSubtitle(ctx, beat, localT, globalT);
  }
}
