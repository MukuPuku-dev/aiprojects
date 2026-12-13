import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findFfmpegExe } from './fb-downloader-service.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ANALYZE_PY = path.join(HERE, 'analyze_music_beats.py');

export const VISUALIZER_STYLES = [
  {
    id: 'studio-marble-wall',
    name: '🎯 Exact Reference Replica (3D Musical Marble Run)',
    tagline: '1:1 visual & physics replica: Elevated studio camera, wide twin blue rails, bold 4-stripe zebra xylophone bars & discs, vivid saturated gradients, delicate wire struts & crisp down-left shadows',
  },
];

export const COLOR_THEMES = [
  {
    id: 'olive-studio',
    name: 'Exact Olive Studio (1:1 Reference Colors)',
    wallCenter: '#5c6852',
    wallEdge: '#3b4435',
    bg: '#4b5743',
    rail: '#476ec7',
  },
];

function studioDir(root) {
  const dir = path.resolve(root, 'projects', 'music-visualizer-studio');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function tracksDir(root) {
  const dir = path.join(studioDir(root), 'tracks');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function rendersDir(root) {
  const dir = path.join(studioDir(root), 'renders');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function previewDir(root) {
  const dir = path.join(studioDir(root), 'preview');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function sanitizeId(raw, fallback = 'track') {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return s || fallback;
}

function getFfmpegBin() {
  return findFfmpegExe() || 'ffmpeg';
}

function analyzeAudioFile(mp3Path, analysisPath) {
  execFileSync('python', [ANALYZE_PY, mp3Path, analysisPath, getFfmpegBin()], {
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 60000,
    windowsHide: true,
  });
  return JSON.parse(fs.readFileSync(analysisPath, 'utf8'));
}

export function listFbStyleAudios(root) {
  const dir = path.resolve(root, 'projects', 'download-facebook-videos', 'styles', 'audio');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => /\.mp3$/i.test(f))
    .map(f => {
      const st = fs.statSync(path.join(dir, f));
      return {
        filename: f,
        name: f.replace(/\.mp3$/i, '').replace(/[-_]+/g, ' '),
        sizeKb: Math.round(st.size / 1024),
      };
    });
}

export function listMusicTracks(root) {
  const dir = tracksDir(root);
  const files = fs.readdirSync(dir).filter(f => /\.mp3$/i.test(f));
  const out = [];
  for (const f of files) {
    const id = f.replace(/\.mp3$/i, '');
    const mp3Path = path.join(dir, f);
    const metaPath = path.join(dir, `${id}.meta.json`);
    const analysisPath = path.join(dir, `${id}.analysis.json`);
    let meta = {};
    let analysis = null;
    try { if (fs.existsSync(metaPath)) meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {}
    try { if (fs.existsSync(analysisPath)) analysis = JSON.parse(fs.readFileSync(analysisPath, 'utf8')); } catch {}
    const stat = fs.statSync(mp3Path);
    out.push({
      id,
      name: meta.name || id.replace(/[-_]+/g, ' '),
      source: meta.source || 'upload',
      sizeKb: Math.round(stat.size / 1024),
      durationSec: analysis?.durationSec || 0,
      bpm: analysis?.bpm || 120,
      onsetCount: analysis?.onsetCount || 0,
      analyzed: Boolean(analysis),
      audioUrl: `/api/music-visualizer/track-audio/${encodeURIComponent(id)}`,
      createdAt: meta.createdAt || new Date(stat.mtimeMs).toISOString(),
    });
  }
  return out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export function getTrackPaths(root, trackId) {
  const safe = sanitizeId(trackId, '');
  if (!safe) throw new Error('Invalid track id.');
  const dir = tracksDir(root);
  const mp3Path = path.join(dir, `${safe}.mp3`);
  const analysisPath = path.join(dir, `${safe}.analysis.json`);
  const metaPath = path.join(dir, `${safe}.meta.json`);
  if (!fs.existsSync(mp3Path)) throw new Error(`Music track not found: ${safe}`);
  return { id: safe, mp3Path, analysisPath, metaPath };
}

export function getTrackAnalysis(root, trackId) {
  const { mp3Path, analysisPath } = getTrackPaths(root, trackId);
  if (fs.existsSync(analysisPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(analysisPath, 'utf8'));
      if (Number(parsed?.analysisVersion || 0) >= 5 && Array.isArray(parsed.flux)) return parsed;
    } catch {}
  }
  return analyzeAudioFile(mp3Path, analysisPath);
}

export function saveTrackOnsets(root, trackId, onsets, extra = {}) {
  const { analysisPath } = getTrackPaths(root, trackId);
  const analysis = getTrackAnalysis(root, trackId);
  const clean = [...new Set(
    (Array.isArray(onsets) ? onsets : [])
      .map(x => Math.round(Number(x) * 1000) / 1000)
      .filter(x => Number.isFinite(x) && x >= 0 && x <= (analysis.durationSec || 600))
  )].sort((a, b) => a - b);
  analysis.onsets = clean;
  analysis.onsetCount = clean.length;
  if (Array.isArray(extra.aiSections)) analysis.aiSections = extra.aiSections;
  if (extra.aiSummary) analysis.aiSummary = String(extra.aiSummary);
  fs.writeFileSync(analysisPath, JSON.stringify(analysis), 'utf8');
  return analysis;
}

// ============================================================================
// GEMINI AUDIO CHOREOGRAPHY + 10ms ACOUSTIC SPIKE SNAPPER (HYBRID AI + DSP)
// ============================================================================
export function buildGeminiBeatMapPrompt(trackName, analysis) {
  const dur = Number(analysis?.durationSec || 30).toFixed(2);
  const bpm = analysis?.bpm || 120;
  return [
    'You are an elite Musical Rhythm Analyst & 3D Musical Marble-Run Choreographer (like @MADUMEE viral 50M-view marble run videos).',
    `LISTEN CAREFULLY to the attached audio track "${trackName}" from 0.00s to ${dur}s (estimated ~${bpm} BPM).`,
    '',
    'YOUR MISSION:',
    'Listen like a human musician to the LEAD MELODY and MAIN RHYTHM HITS (do NOT get fooled by quiet background hiss or reverb!).',
    '1. Break the song into musical sections from 0.00s to ' + dur + 's:',
    '   - Use "mode": "rail" for intros, pauses, long held vocal/synth notes, or smooth glides where the marble should roll smoothly on Twin Blue Metal Rails WITHOUT bouncing.',
    '   - Use "mode": "drum_chute" for crisp melodic bounce sections (round glowing drums).',
    '   - Use "mode": "xylo_funnel" for energetic / fast-paced zig-zag note runs (steep 3D xylophone blocks).',
    '   - Use "mode": "xylo_row" for rhythmic stepping-stone melody runs (horizontal row of 5-7 flat xylophone keys).',
    '2. Inside EVERY non-rail section, list EVERY SINGLE audible lead-melody / beat hit timestamp in seconds (including fast double-taps & 16th-note runs!) with 0.05s precision in "hits": [1.05, 1.48, ...].',
    '   - For "mode": "rail", set "hits": [] (empty array).',
    '   - Also set "density": "fast" for rapid-fire note runs so our local 100Hz acoustic snapper catches every rapid transient in that section!',
    '',
    'Return ONLY a single valid JSON object inside a ```json ... ``` block:',
    '```json',
    '{',
    '  "summary": "<1-sentence musical description of the song rhythm & melody>",',
    '  "bpm": ' + bpm + ',',
    '  "sections": [',
    '    { "startSec": 0.0, "endSec": 1.0, "mode": "rail", "density": "silent", "hits": [] },',
    '    { "startSec": 1.0, "endSec": 4.2, "mode": "drum_chute", "density": "normal", "hits": [1.05, 1.50, 1.75, 2.25, 2.50] },',
    '    { "startSec": 4.2, "endSec": 6.0, "mode": "rail", "density": "silent", "hits": [] },',
    '    { "startSec": 6.0, "endSec": 10.5, "mode": "xylo_funnel", "density": "fast", "hits": [6.10, 6.25, 6.40, 6.65] }',
    '  ]',
    '}',
    '```',
  ].join('\n');
}

export function extractGeminiJson(raw) {
  const txt = String(raw || '').trim();
  if (!txt) throw new Error('Gemini returned an empty response.');
  const fenced = txt.match(/```json\s*([\s\S]*?)```/i) || txt.match(/```\s*(\{[\s\S]*?\})\s*```/i);
  const cand = fenced ? fenced[1].trim() : txt;
  const first = cand.indexOf('{');
  const last = cand.lastIndexOf('}');
  if (first < 0 || last <= first) throw new Error('Could not find valid JSON in Gemini response.');
  return JSON.parse(cand.slice(first, last + 1));
}

/**
 * Snap every Gemini-detected musical hit to the nearest exact 10ms acoustic flux spike (±90ms window)
 * so we get BOTH Gemini's human-level musical intelligence AND sample-accurate millisecond sync!
 */
export function snapGeminiBeatMapToAcousticPeaks(parsed, analysis) {
  const flux = Array.isArray(analysis?.flux) ? analysis.flux : [];
  const energy = Array.isArray(analysis?.energy) ? analysis.energy : [];
  const fps = analysis?.analysisFps || 100;
  const dur = Number(analysis?.durationSec || 60);
  const rawSections = Array.isArray(parsed?.sections) ? parsed.sections : [];

  function snapTimestamp(tSec) {
    if (!flux.length) return Math.round(tSec * 1000) / 1000;
    const center = Math.round(tSec * fps);
    const radius = Math.round(0.09 * fps); // ±90ms snap window
    const lo = Math.max(1, center - radius);
    const hi = Math.min(flux.length - 2, center + radius);
    let bestI = center;
    let bestScore = -1;
    for (let i = lo; i <= hi; i++) {
      if (flux[i] >= flux[i - 1] && flux[i] >= flux[i + 1]) {
        const distPenalty = 1.0 - (Math.abs(i - center) / (radius + 2)) * 0.35;
        const score = flux[i] * distPenalty;
        if (score > bestScore) {
          bestScore = score;
          bestI = i;
        }
      }
    }
    return bestScore > 0.03 ? Math.round((bestI / fps) * 1000) / 1000 : Math.round(tSec * 1000) / 1000;
  }

  const aiSections = [];
  const snappedHits = [];

  for (const sec of rawSections) {
    const startSec = Math.max(0, Math.min(dur, Number(sec?.startSec) || 0));
    const endSec = Math.max(startSec, Math.min(dur, Number(sec?.endSec) || dur));
    const mode = ['rail', 'drum_chute', 'xylo_funnel', 'xylo_row'].includes(sec?.mode) ? sec.mode : 'xylo_funnel';
    const density = ['silent', 'normal', 'fast'].includes(sec?.density) ? sec.density : 'normal';
    aiSections.push({ startSec, endSec, mode, density });

    if (mode === 'rail' || density === 'silent') continue;

    const hits = Array.isArray(sec?.hits) ? sec.hits.map(Number).filter(x => Number.isFinite(x) && x >= startSec - 0.05 && x <= endSec + 0.05) : [];
    if (hits.length) {
      for (const h of hits) snappedHits.push(snapTimestamp(h));
    } else if (flux.length) {
      // If Gemini marked a section as drum_chute/xylo_funnel/fast without listing every individual timestamp,
      // auto-fill from the 100Hz acoustic flux peaks inside [startSec, endSec]!
      const minGapF = Math.max(1, Math.round((density === 'fast' ? 0.065 : 0.14) * fps));
      const i0 = Math.max(1, Math.floor(startSec * fps));
      const i1 = Math.min(flux.length - 2, Math.ceil(endSec * fps));
      const slice = flux.slice(i0, i1 + 1);
      const meanF = slice.reduce((a, b) => a + b, 0) / Math.max(1, slice.length);
      const thresh = meanF + (density === 'fast' ? 0.03 : 0.075);
      let lastI = -minGapF;
      for (let i = i0; i <= i1; i++) {
        if (i - lastI < minGapF) continue;
        if (flux[i] > thresh && flux[i] >= flux[i - 1] && flux[i] >= flux[i + 1] && (energy[i] ?? 1) > 0.04) {
          snappedHits.push(Math.round((i / fps) * 1000) / 1000);
          lastI = i;
        }
      }
    }
  }

  // Deduplicate any hits closer than 50ms
  const sorted = [...new Set(snappedHits)].sort((a, b) => a - b);
  const deduped = [];
  for (const t of sorted) {
    if (!deduped.length || t - deduped[deduped.length - 1] >= 0.05) deduped.push(t);
  }
  return { onsets: deduped, aiSections, aiSummary: String(parsed?.summary || '') };
}

export function importMusicTrackFromBuffer(root, { name, buffer, ext = '.mp3', source = 'upload' }) {
  const cleanName = String(name || 'Music Track').replace(/\.[^.]+$/, '').trim() || 'Music Track';
  const dir = tracksDir(root);
  let id = sanitizeId(cleanName, `track-${Date.now()}`);
  if (fs.existsSync(path.join(dir, `${id}.mp3`))) {
    id = `${id}-${Date.now().toString().slice(-4)}`;
  }

  const mp3Path = path.join(dir, `${id}.mp3`);
  const cleanExt = String(ext || '.mp3').toLowerCase();
  if (cleanExt === '.mp3') {
    fs.writeFileSync(mp3Path, buffer);
  } else {
    const tmpIn = path.join(dir, `_tmp_${id}${cleanExt}`);
    fs.writeFileSync(tmpIn, buffer);
    try {
      execFileSync(getFfmpegBin(), [
        '-y', '-loglevel', 'error', '-i', tmpIn,
        '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', mp3Path,
      ], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000, windowsHide: true });
    } finally {
      try { fs.unlinkSync(tmpIn); } catch {}
    }
  }

  const analysisPath = path.join(dir, `${id}.analysis.json`);
  const analysis = analyzeAudioFile(mp3Path, analysisPath);
  fs.writeFileSync(
    path.join(dir, `${id}.meta.json`),
    JSON.stringify({ id, name: cleanName, source, createdAt: new Date().toISOString() }, null, 2) + '\n',
    'utf8'
  );
  return { id, name: cleanName, analysis };
}

export function importMusicTrackFromFbStyle(root, filename) {
  const clean = path.basename(String(filename || ''));
  const srcPath = path.resolve(root, 'projects', 'download-facebook-videos', 'styles', 'audio', clean);
  if (!clean || !fs.existsSync(srcPath)) throw new Error(`Facebook style audio not found: ${clean}`);
  const buffer = fs.readFileSync(srcPath);
  const niceName = clean.replace(/\.mp3$/i, '').replace(/[-_]+/g, ' ');
  return importMusicTrackFromBuffer(root, { name: niceName, buffer, ext: '.mp3', source: 'fb-reel' });
}

export function deleteMusicTrack(root, trackId) {
  const { id, mp3Path, analysisPath, metaPath } = getTrackPaths(root, trackId);
  const livePrev = path.join(previewDir(root), 'live_preview.html');
  for (const p of [mp3Path, analysisPath, metaPath, livePrev]) {
    if (fs.existsSync(p)) try { fs.unlinkSync(p); } catch {}
  }
  return { deleted: id };
}

export function listMusicRenders(root) {
  const dir = rendersDir(root);
  return fs.readdirSync(dir)
    .filter(f => /\.mp4$/i.test(f))
    .map(f => {
      const full = path.join(dir, f);
      const st = fs.statSync(full);
      return {
        filename: f,
        sizeMb: +(st.size / 1e6).toFixed(2),
        mtimeMs: st.mtimeMs,
        url: `/api/music-visualizer/render-media/${encodeURIComponent(f)}`,
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export function deleteMusicRender(root, filename) {
  const clean = path.basename(String(filename || ''));
  if (!clean || !/\.mp4$/i.test(clean)) throw new Error('Invalid render filename.');
  const full = path.join(rendersDir(root), clean);
  if (fs.existsSync(full)) fs.unlinkSync(full);
  return { deleted: clean };
}

// ============================================================================
// 1:1 EXACT VISUAL & PHYSICS REPLICA OF THE 53M-VIEW 3D MUSICAL MARBLE RUN
// ============================================================================
export function buildMusicVisualizerHtml({
  styleId = 'studio-marble-wall',
  themeId = 'olive-studio',
  title = '',
  subtitle = '',
  aspectRatio = '9:16',
  analysis,
  audioUrl = '',
  interactive = false,
  showBeatNumbers = false,
}) {
  const theme = COLOR_THEMES.find(t => t.id === themeId) || COLOR_THEMES[0];
  const cfg = {
    styleId: 'studio-marble-wall',
    theme,
    title: String(title || '').trim(),
    subtitle: String(subtitle || '').trim(),
    aspectRatio,
    interactive: Boolean(interactive),
    showBeatNumbers: Boolean(showBeatNumbers),
    audioUrl: String(audioUrl || ''),
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>BeatSync 3D · Exact Studio Marble Replica</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; background: ${theme.bg}; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
    canvas { display: block; width: 100%; height: 100%; }
    .studio-vignette {
      position: fixed; inset: 0; pointer-events: none; z-index: 2;
      background: radial-gradient(ellipse 80% 72% at 50% 46%, rgba(132, 150, 112, 0.06) 0%, rgba(16, 20, 14, 0.38) 100%);
    }
    .hud-top {
      position: fixed; top: 6.5%; left: 0; right: 0; text-align: center; pointer-events: none; z-index: 5;
      padding: 0 8%;
    }
    .hud-title {
      display: inline-block; padding: 8px 20px; border-radius: 999px;
      background: rgba(15, 18, 15, 0.48); border: 1px solid rgba(255,255,255,0.22);
      color: #ffffff; font-weight: 800; letter-spacing: 0.03em;
      font-size: clamp(16px, 3.2vw, 40px); backdrop-filter: blur(8px);
    }
    .hud-sub {
      margin-top: 6px; color: rgba(255,255,255,0.88); font-weight: 700; letter-spacing: 0.12em;
      text-transform: uppercase; font-size: clamp(10px, 1.6vw, 20px);
      text-shadow: 0 2px 8px rgba(0,0,0,0.5);
    }
    .preview-bar {
      position: fixed; bottom: 14px; left: 50%; transform: translateX(-50%); z-index: 20;
      display: flex; align-items: center; gap: 10px; padding: 8px 14px; border-radius: 999px;
      background: rgba(16, 19, 16, 0.88); border: 1px solid rgba(255,255,255,0.22); backdrop-filter: blur(10px);
    }
    .preview-bar button {
      background: #43f3d8; color: #0b110e; border: 0; border-radius: 999px;
      padding: 6px 14px; font-weight: 800; cursor: pointer; font-size: 13px;
    }
    .preview-bar audio { height: 32px; }
  </style>
</head>
<body>
  <div class="studio-vignette"></div>
  ${cfg.showBeatNumbers ? `<div id="beat-hud" style="position:fixed;top:12px;left:12px;z-index:15;padding:5px 12px;border-radius:99px;background:rgba(8,10,16,0.82);border:1.5px solid #00e5ff;color:#00e5ff;font:800 14px ui-monospace,Consolas,monospace;pointer-events:none">Hit #0</div>` : ''}
  ${(cfg.title || cfg.subtitle) ? `
    <div class="hud-top">
      ${cfg.title ? `<div class="hud-title">${cfg.title.replace(/[<>&]/g, '')}</div>` : ''}
      ${cfg.subtitle ? `<div class="hud-sub">${cfg.subtitle.replace(/[<>&]/g, '')}</div>` : ''}
    </div>
  ` : ''}
  ${cfg.interactive && cfg.audioUrl ? `
    <div class="preview-bar" id="standalone-bar" style="display:none">
      <button id="btn-play-sync" type="button">▶ Play</button>
      <audio id="bg-audio" controls preload="auto" src="${cfg.audioUrl}"></audio>
    </div>
  ` : ''}

  <script type="module">
    import * as THREE from 'https://unpkg.com/three@0.170.0/build/three.module.js';

    const CFG = ${JSON.stringify(cfg)};
    const AUDIO = ${JSON.stringify(analysis)};

    const DUR = AUDIO.durationSec || 38.9;
    const RAW_ONSETS = Array.isArray(AUDIO.onsets) && AUDIO.onsets.length ? AUDIO.onsets : [1.0, 1.5, 2.0, 2.5];

    // ========================================================================
    // 1. EXACT PROCEDURAL TEXTURES (4-5 Bold Chunky Stripes + Vivid Saturated Gradients + Crisp Pin Holes)
    // ========================================================================
    function makeMarbleTexture() {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 512;
      const g = c.getContext('2d');
      const bands = [
        ['#f5efe6', 0.11],
        ['#9ba9e3', 0.08],
        ['#7370ba', 0.07],
        ['#f6f1e8', 0.10],
        ['#e6483d', 0.12],
        ['#f3ab3c', 0.09],
        ['#ec6e92', 0.08],
        ['#f5f0e6', 0.11],
        ['#8fa2df', 0.09],
        ['#e54b42', 0.08],
        ['#f4efe6', 0.07],
      ];
      let y = 0;
      for (const [col, frac] of bands) {
        const h = frac * c.height;
        g.fillStyle = col;
        g.fillRect(0, y, c.width, h + 1.5);
        y += h;
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      return tex;
    }

    function makeBoldZebraDiscTexture() {
      // ONLY 4-5 BOLD CHUNKY DIAGONAL STRIPES across the disc (exact match to hires_02_25.jpg!)
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      g.fillStyle = '#a8ada9';
      g.fillRect(0, 0, 256, 256);
      g.fillStyle = '#313532';
      g.save();
      g.translate(128, 128);
      g.rotate(-Math.PI / 4.2);
      for (let x = -280; x < 280; x += 84) {
        g.fillRect(x, -280, 42, 560);
      }
      g.restore();
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    }

    function makeBoldZebraXylophoneTexture(withPinHoles = true) {
      // 4-5 BOLD ARCHITECTURAL DIAGONAL STRIPES + 2 CRISP PITCH-BLACK PIN HOLES (exact match to hires_08_00 & hires_29_25!)
      const c = document.createElement('canvas');
      c.width = 256; c.height = 512;
      const g = c.getContext('2d');
      g.fillStyle = '#aaafab';
      g.fillRect(0, 0, 256, 512);
      g.fillStyle = '#2f3330';
      g.save();
      g.translate(128, 256);
      g.rotate(-Math.PI / 3.8);
      for (let x = -460; x < 460; x += 116) {
        g.fillRect(x, -460, 58, 920);
      }
      g.restore();
      if (withPinHoles) {
        g.fillStyle = '#0a0c0b';
        for (const py of [112, 400]) {
          g.beginPath();
          g.arc(128, py, 21, 0, Math.PI * 2);
          g.fill();
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    }

    function makeLitGradientTexture(stops, withPinHoles = false) {
      // Vivid, rich saturated gradient (NO white washout!) + pitch-black pin holes on xylophone top face!
      const c = document.createElement('canvas');
      c.width = 256; c.height = 512;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 256, 512);
      stops.forEach(([pos, col]) => grad.addColorStop(pos, col));
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 512);
      if (withPinHoles) {
        g.fillStyle = '#050605';
        for (const py of [112, 400]) {
          g.beginPath();
          g.arc(128, py, 22, 0, Math.PI * 2);
          g.fill();
        }
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return tex;
    }

    function makeVolumetricGlowSprite(colInner, colOuter) {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(128, 128, 4, 128, 128, 124);
      grad.addColorStop(0, colInner);
      grad.addColorStop(0.35, colOuter);
      grad.addColorStop(0.72, colOuter.slice(0, 7) + '22');
      grad.addColorStop(1, colOuter.slice(0, 7) + '00');
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }

    // ========================================================================
    // 2. THREE.JS SCENE, ELEVATED STUDIO CAMERA & RAKING DOWN-LEFT SHADOW LIGHT
    // ========================================================================
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    document.body.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#535f49');

    const isWide = CFG.aspectRatio === '16:9';
    const camera = new THREE.PerspectiveCamera(isWide ? 35 : 37, window.innerWidth / window.innerHeight, 0.5, 160);

    const ambLight = new THREE.HemisphereLight(0xf3f8ec, 0x2b3326, 0.68);
    scene.add(ambLight);

    const keyLight = new THREE.DirectionalLight(0xfffdf5, 1.85);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 55;
    keyLight.shadow.camera.left = -13;
    keyLight.shadow.camera.right = 13;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -18;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.radius = 1.6;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const WALL_Z = -2.55;
    const wallMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#54604a'),
      roughness: 0.94,
      metalness: 0.01,
    });
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(80, 1600), wallMat);
    backWall.position.set(0, -700, WALL_Z);
    backWall.receiveShadow = true;
    scene.add(backWall);

    // ========================================================================
    // 3. EXACT PHRASE CHOREOGRAPHY (Spacious Proportions, Wide Twin Blue Rails, Clean Non-Overlapping Rows)
    // ========================================================================
    // Keep 100% 1-to-1 parity with AUDIO.onsets so Beat #k on the Graph is ALWAYS Pad #k in 3D!
    const filteredOnsets = RAW_ONSETS
      .map(x => Number(x))
      .filter(x => Number.isFinite(x) && x >= 0)
      .sort((a, b) => a - b);
    if (!filteredOnsets.length) {
      for (let k = 1; k <= 20; k++) filteredOnsets.push(0.5 + k * 0.4);
    }

    // Visual section cycle (ZERO beats ever skipped! Rails ONLY appear automatically on REAL musical gaps >= 0.68s!)
    const SECTIONS = [
      { kind: 'drum_chute', count: 8, pal: 0 },
      { kind: 'drum_chute', count: 8, pal: 0 },
      { kind: 'xylo_funnel', count: 14, pal: 1 },
      { kind: 'xylo_row', count: 6, dir: 1, pal: 2 },
      { kind: 'xylo_funnel', count: 14, pal: 2 },
      { kind: 'xylo_funnel', count: 14, pal: 3 },
      { kind: 'xylo_row', count: 6, dir: -1, pal: 3 },
      { kind: 'xylo_funnel', count: 18, pal: 4, withRedTube: true },
    ];

    const GRAVITY = 22.0;
    const BALL_R = 0.37;

    const timeline = [];
    let curX = 0.0;
    let curY = 2.6;
    let prevCenterAxisX = 0.0;
    let side = 1;

    // Only place an opening Twin Blue Rail if the first note starts at >= 0.45s (never skip early beats!)
    if (filteredOnsets[0] >= 0.45) {
      const openEndT = Math.max(0.28, filteredOnsets[0] - 0.16);
      timeline.push({
        type: 'rail',
        t0: 0.0,
        t1: openEndT,
        x0: -3.0,
        y0: 3.1,
        x1: 0.55,
        y1: 2.55,
        dip: 0.0,
      });
      curX = 0.55;
      curY = 2.55;
    }

    let secIdx = 0;
    let secUsed = 0;

    for (let i = 0; i < filteredOnsets.length; i++) {
      const t = filteredOnsets[i];
      const prevEv = timeline[timeline.length - 1];
      const prevT = prevEv ? (prevEv.type === 'hit' ? prevEv.t : prevEv.t1) : 0;
      const gap = t - prevT;

      // If the music ACTUALLY has a sustained hold/gap >= 0.68s between real notes, insert a smooth Twin Blue Rail!
      if (i > 0 && gap >= 0.68) {
        const afterRow = prevEv && prevEv.type === 'hit' && prevEv.mode === 'row';
        const rStartT = prevT + 0.16;
        const rEndT = t - 0.18;
        if (rEndT - rStartT >= 0.32) {
          const rDir = afterRow ? prevEv.side : (curX > prevCenterAxisX ? -1 : 1);
          const xStart = afterRow ? (curX + rDir * 0.7) : (curX - rDir * 0.2);
          const yStart = afterRow ? (curY - 0.85) : (curY - 1.35);
          const span = Math.min(4.8, Math.max(2.6, (rEndT - rStartT) * 2.6));
          const xEnd = xStart + rDir * span;
          const yEnd = yStart - 0.55;
          timeline.push({
            type: 'rail',
            t0: rStartT,
            t1: rEndT,
            x0: xStart,
            y0: yStart,
            x1: xEnd,
            y1: yEnd,
            dip: gap >= 1.5 ? -0.55 : -0.05,
          });
          curX = xEnd;
          curY = yEnd;
          prevCenterAxisX = curX;
          side = -rDir;
          // Start a fresh visual section cleanly after a rail!
          secIdx = (secIdx + 1) % SECTIONS.length;
          secUsed = 0;
        }
      }

      const spec = SECTIONS[secIdx % SECTIONS.length];
      const dt = Math.max(0.075, Math.min(0.65, gap));
      const isFast = dt < 0.18;

      if (spec.kind === 'xylo_row') {
        const rDir = spec.dir || 1;
        if (secUsed === 0) {
          curY -= 1.45;
          curX += rDir * 0.6;
        } else {
          curX += rDir * (isFast ? 0.92 : 1.18);
          curY -= isFast ? 0.14 : 0.22;
        }
        timeline.push({
          type: 'hit',
          t,
          x: curX,
          y: curY,
          shape: 'xylo',
          mode: 'row',
          side: rDir,
          pal: spec.pal,
        });
        prevCenterAxisX = curX;
      } else {
        if (secUsed === 0) {
          prevCenterAxisX = curX + (side * -0.45);
          curY -= 0.45;
        }
        const drop = isFast
          ? (0.36 + dt * 1.35)
          : (spec.kind === 'drum_chute' ? (0.82 + dt * 1.15) : (0.90 + dt * 1.30));
        curY -= drop;
        const spread = isFast
          ? 0.78
          : (spec.kind === 'drum_chute' ? 1.10 : 1.20);
        curX = prevCenterAxisX + side * (spread + ((secUsed % 3) - 1) * 0.09);

        timeline.push({
          type: 'hit',
          t,
          x: curX,
          y: curY,
          shape: spec.kind === 'drum_chute' ? 'drum' : 'xylo',
          mode: 'chute',
          side,
          pal: spec.pal,
          redTubeAfter: Boolean(spec.withRedTube && secUsed === Math.floor(spec.count * 0.65)),
        });
        side *= -1;
      }

      secUsed++;
      if (secUsed >= spec.count) {
        secIdx = (secIdx + 1) % SECTIONS.length;
        secUsed = 0;
      }
    }

    // ========================================================================
    // 4. CONTINUOUS PIECEWISE TRAJECTORY
    // ========================================================================
    const segments = [];
    for (let i = 0; i < timeline.length; i++) {
      const cur = timeline[i];
      if (cur.type === 'rail') {
        segments.push({
          kind: 'rail',
          t0: cur.t0, t1: cur.t1,
          x0: cur.x0, y0: cur.y0,
          x1: cur.x1, y1: cur.y1,
          dip: cur.dip || 0,
        });
      }
      if (i + 1 < timeline.length) {
        const next = timeline[i + 1];
        const tA = cur.type === 'rail' ? cur.t1 : cur.t;
        const xA = cur.type === 'rail' ? cur.x1 : cur.x;
        const yA = cur.type === 'rail' ? cur.y1 : cur.y;
        const tB = next.type === 'rail' ? next.t0 : next.t;
        const xB = next.type === 'rail' ? next.x0 : next.x;
        const yB = next.type === 'rail' ? next.y0 : next.y;
        const dt = Math.max(0.02, tB - tA);
        const vx = (xB - xA) / dt;
        const vy0 = (yB - yA + 0.5 * GRAVITY * dt * dt) / dt;
        segments.push({ kind: 'arc', t0: tA, t1: tB, x0: xA, y0: yA, vx, vy0 });
      } else if (cur.type === 'hit') {
        segments.push({
          kind: 'arc',
          t0: cur.t, t1: cur.t + 4.0,
          x0: cur.x, y0: cur.y,
          vx: -cur.side * 1.6, vy0: 2.8,
        });
      }
    }

    // ========================================================================
    // 5. VIVID SATURATED MATERIALS (Zero White Washout!)
    // ========================================================================
    const zebraDiscTopMat = new THREE.MeshStandardMaterial({
      map: makeBoldZebraDiscTexture(),
      roughness: 0.44,
      metalness: 0.06,
    });
    const cleanRimUnlitMat = new THREE.MeshStandardMaterial({
      color: 0x8d928e,
      roughness: 0.48,
      metalness: 0.10,
    });
    // CylinderGeometry material groups: [sideRim, topCap, bottomCap]
    const zebraDiscMat = [cleanRimUnlitMat, zebraDiscTopMat, cleanRimUnlitMat];

    const zebraXyloTopMat = new THREE.MeshStandardMaterial({
      map: makeBoldZebraXylophoneTexture(true),
      roughness: 0.44,
      metalness: 0.06,
    });

    const blackSteelMat = new THREE.MeshStandardMaterial({
      color: 0x151816,
      roughness: 0.40,
      metalness: 0.72,
    });
    const blueRailMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#4a74cf'),
      roughness: 0.24,
      metalness: 0.58,
    });
    const rubyTubeMat = new THREE.MeshPhysicalMaterial({
      color: 0xa11a24,
      roughness: 0.14,
      metalness: 0.08,
      transmission: 0.55,
      transparent: true,
      opacity: 0.84,
    });

    // Rich, saturated multi-color gradients (NO white midpoint, controlled emissiveIntensity=0.42!)
    const PALETTES = [
      { stops: [[0, '#00f5c8'], [0.50, '#5ce1ff'], [1, '#df48ff']], glowIn: '#4effd2', glowOut: '#38c99e' },
      { stops: [[0, '#00f0ff'], [0.52, '#5f9cff'], [1, '#b83dff']], glowIn: '#4cf2ff', glowOut: '#3ea8d8' },
      { stops: [[0, '#18f28a'], [0.48, '#ffd230'], [1, '#ff1f44']], glowIn: '#ffd25a', glowOut: '#eb6434' },
      { stops: [[0, '#14f5dc'], [0.50, '#447bff'], [1, '#a033ff']], glowIn: '#4ef5e2', glowOut: '#3d7be0' },
      { stops: [[0, '#2af5a8'], [0.48, '#ffb82e'], [1, '#ff1744']], glowIn: '#ffbe55', glowOut: '#eb4438' },
    ];

    const litDrumMats = PALETTES.map(p => {
      const topTex = makeLitGradientTexture([[0, p.stops[0][1]], [0.55, '#cafff7'], [1, p.stops[2][1]]], false);
      const rimTex = makeLitGradientTexture(p.stops, false);
      const topM = new THREE.MeshStandardMaterial({
        map: topTex, emissive: 0xffffff, emissiveMap: topTex, emissiveIntensity: 0.48, roughness: 0.22, metalness: 0.05,
      });
      const rimM = new THREE.MeshStandardMaterial({
        map: rimTex, emissive: 0xffffff, emissiveMap: rimTex, emissiveIntensity: 0.36, roughness: 0.30, metalness: 0.08,
      });
      return [rimM, topM, rimM];
    });

    const unlitXyloBoxMats = [
      cleanRimUnlitMat, cleanRimUnlitMat,
      zebraXyloTopMat,  cleanRimUnlitMat,
      cleanRimUnlitMat, cleanRimUnlitMat,
    ];
    const litXyloBoxMats = PALETTES.map(p => {
      const topTex = makeLitGradientTexture(p.stops, true);
      const sideTex = makeLitGradientTexture(p.stops, false);
      const topM = new THREE.MeshStandardMaterial({
        map: topTex, emissive: 0xffffff, emissiveMap: topTex, emissiveIntensity: 0.44, roughness: 0.26, metalness: 0.05,
      });
      const sideM = new THREE.MeshStandardMaterial({
        map: sideTex, emissive: 0xffffff, emissiveMap: sideTex, emissiveIntensity: 0.32, roughness: 0.34, metalness: 0.05,
      });
      return [sideM, sideM, topM, sideM, sideM, sideM];
    });

    const glowTextures = PALETTES.map(p => makeVolumetricGlowSprite(p.glowIn, p.glowOut));

    // ========================================================================
    // 6. BUILD SLEEK 3D OBSTACLES, DELICATE WIRE STRUTS & WIDE TWIN BLUE RAILS
    // ========================================================================
    const courseGroup = new THREE.Group();
    scene.add(courseGroup);
    const hitPads = [];

    const smallJointGeo = new THREE.SphereGeometry(0.075, 12, 12);
    const padWallKnobGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.06, 14);

    function addStrutBetween(parent, pA, pB, radius = 0.032) {
      const dir = new THREE.Vector3().subVectors(pB, pA);
      const len = dir.length();
      if (len < 0.01) return;
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 10), blackSteelMat);
      mesh.position.copy(pA).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      mesh.castShadow = true;
      parent.add(mesh);
    }

    function makeNumberBadgeSprite(num, lit = false) {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = lit ? '#ff2bd6' : 'rgba(10, 12, 18, 0.88)';
      g.beginPath(); g.arc(64, 64, 48, 0, Math.PI * 2); g.fill();
      g.lineWidth = 6;
      g.strokeStyle = lit ? '#ffffff' : '#00e5ff';
      g.stroke();
      g.fillStyle = '#ffffff';
      g.font = 'bold 54px ui-monospace, Consolas, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(num), 64, 67);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    }

    let beatCounter = 0;
    for (const item of timeline) {
      if (item.type === 'rail') {
        const steps = 32;
        const ptsFront = [];
        const ptsBack = [];
        const spinePts = [];

        for (let s = -2; s <= steps + 2; s++) {
          const uRaw = s / steps;
          const u = Math.max(0, Math.min(1, uRaw));
          const px = item.x0 + (item.x1 - item.x0) * uRaw;
          let py = item.y0 + (item.y1 - item.y0) * u + Math.sin(u * Math.PI) * (item.dip || 0) - BALL_R * 0.80;
          if (s < 0) py += Math.pow(-s / 2, 1.7) * 0.14;
          if (s > steps) py += Math.pow((s - steps) / 2, 1.7) * 0.12;
          ptsFront.push(new THREE.Vector3(px, py, 0.24));
          ptsBack.push(new THREE.Vector3(px, py, -0.24));
          if (s >= 0 && s <= steps) spinePts.push(new THREE.Vector3(px, py, 0));
        }

        for (const pts of [ptsFront, ptsBack]) {
          const tube = new THREE.Mesh(
            new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.044, 12, false),
            blueRailMat
          );
          tube.castShadow = true;
          tube.receiveShadow = true;
          courseGroup.add(tube);
        }

        // 3 delicate wire support struts going cleanly back into the wall (NO giant black polka-dots!)
        const strutFracs = [0.16, 0.50, 0.84];
        for (const frac of strutFracs) {
          const sp = spinePts[Math.round(frac * (spinePts.length - 1))];
          addStrutBetween(courseGroup, new THREE.Vector3(sp.x, sp.y - 0.04, -0.25), new THREE.Vector3(sp.x, sp.y - 0.04, 0.25), 0.026);
          const under = new THREE.Vector3(sp.x, sp.y - 0.20, -0.05);
          addStrutBetween(courseGroup, new THREE.Vector3(sp.x, sp.y - 0.04, -0.22), under, 0.026);
          addStrutBetween(courseGroup, new THREE.Vector3(sp.x, sp.y - 0.04, 0.22), under, 0.026);
          const wallPt = new THREE.Vector3(sp.x + 0.12, sp.y - 0.45, WALL_Z + 0.02);
          addStrutBetween(courseGroup, under, wallPt, 0.028);
        }
        continue;
      }

      // ---- HIT PAD (ROUND DRUM DISC or 3D XYLOPHONE BAR) ----
      let padAngleZ = 0;
      let padTiltX = 0;
      if (item.mode === 'row') {
        // Horizontal stepping-stone xylophone bar: flat Z, gentle forward tilt so top face & 2 black pin holes gleam!
        padAngleZ = -item.side * 0.07;
        padTiltX = 0.16;
      } else if (item.shape === 'drum') {
        padAngleZ = item.side > 0 ? 0.58 : -0.58;
        padTiltX = 0.12;
      } else {
        // Steep xylophone block in chute: angled ~52 deg inward + subtle forward tilt so top face & 2 pin holes are clearly visible!
        padAngleZ = item.side > 0 ? 0.88 : -0.88;
        padTiltX = 0.24;
      }

      const nx = -Math.sin(padAngleZ);
      const ny = Math.cos(padAngleZ);
      const padCenterX = item.x - nx * (BALL_R + 0.08);
      const padCenterY = item.y - ny * (BALL_R + 0.08);

      const pivot = new THREE.Group();
      pivot.position.set(padCenterX, padCenterY, 0);
      pivot.rotation.order = 'ZXY';
      pivot.rotation.z = padAngleZ;
      pivot.rotation.x = padTiltX;

      let padMesh;
      if (item.shape === 'drum') {
        padMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.60, 0.60, 0.15, 40), zebraDiscMat);
        padMesh.castShadow = true;
        padMesh.receiveShadow = true;
        pivot.add(padMesh);

        const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.14, 12), blackSteelMat);
        collar.position.set(0, -0.12, 0);
        collar.castShadow = true;
        pivot.add(collar);

        const elbowLocal = new THREE.Vector3(0, -0.34, -0.12);
        addStrutBetween(pivot, new THREE.Vector3(0, -0.08, 0), elbowLocal, 0.036);

        const wallWorld = new THREE.Vector3(padCenterX + item.side * 0.24, padCenterY - 0.24, WALL_Z + 0.03);
        pivot.updateMatrixWorld();
        const wallLocal = pivot.worldToLocal(wallWorld.clone());
        addStrutBetween(pivot, elbowLocal, wallLocal, 0.036);

        const knob = new THREE.Mesh(padWallKnobGeo, blackSteelMat);
        knob.position.copy(wallWorld);
        knob.rotation.x = Math.PI / 2;
        courseGroup.add(knob);
      } else {
        // Sleek 3D Xylophone Bar (width=0.68, thickness=0.15, depthZ=1.62) -> clean gaps in rows + visible 2 pin holes in chutes!
        padMesh = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.15, 1.62), unlitXyloBoxMats);
        padMesh.castShadow = true;
        padMesh.receiveShadow = true;
        pivot.add(padMesh);

        const legDepth = -0.36;
        const pFTop = new THREE.Vector3(0, -0.075, 0.44);
        const pBTop = new THREE.Vector3(0, -0.075, -0.44);
        const pFBot = new THREE.Vector3(0, legDepth, 0.44);
        const pBBot = new THREE.Vector3(0, legDepth, -0.44);
        addStrutBetween(pivot, pFTop, pFBot, 0.032);
        addStrutBetween(pivot, pBTop, pBBot, 0.032);
        addStrutBetween(pivot, pFBot, pBBot, 0.034);

        const midBot = new THREE.Vector3(0, legDepth, -0.18);
        const wallWorld = new THREE.Vector3(padCenterX + item.side * 0.28, padCenterY - 0.18, WALL_Z + 0.03);
        pivot.updateMatrixWorld();
        const wallLocal = pivot.worldToLocal(wallWorld.clone());
        addStrutBetween(pivot, midBot, wallLocal, 0.036);

        const knob = new THREE.Mesh(padWallKnobGeo, blackSteelMat);
        knob.position.copy(wallWorld);
        knob.rotation.x = Math.PI / 2;
        courseGroup.add(knob);
      }

      const pIdx = (item.pal || 0) % PALETTES.length;
      const airHaloMat = new THREE.MeshBasicMaterial({
        map: glowTextures[pIdx],
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const airHalo = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), airHaloMat);
      airHalo.position.set(padCenterX, padCenterY, -0.65);
      courseGroup.add(airHalo);

      const wallWashMat = new THREE.MeshBasicMaterial({
        map: glowTextures[pIdx],
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const wallWash = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), wallWashMat);
      wallWash.position.set(padCenterX - 0.30, padCenterY - 0.35, WALL_Z + 0.04);
      courseGroup.add(wallWash);

      courseGroup.add(pivot);
      beatCounter++;
      let numSprite = null;
      let numMatUnlit = null;
      let numMatLit = null;
      if (CFG.showBeatNumbers) {
        numMatUnlit = makeNumberBadgeSprite(beatCounter, false);
        numMatLit = makeNumberBadgeSprite(beatCounter, true);
        numSprite = new THREE.Sprite(numMatUnlit);
        numSprite.position.set(padCenterX, padCenterY, 0.95);
        numSprite.scale.set(0.68, 0.68, 1);
        numSprite.renderOrder = 999;
        courseGroup.add(numSprite);
      }
      hitPads.push({
        beatNum: beatCounter,
        numSprite,
        numMatUnlit,
        numMatLit,
        pivot,
        padMesh,
        litMat: item.shape === 'drum' ? litDrumMats[pIdx] : litXyloBoxMats[pIdx],
        unlitMat: item.shape === 'drum' ? zebraDiscMat : unlitXyloBoxMats,
        airHaloMat,
        wallWashMat,
        baseX: padCenterX,
        baseY: padCenterY,
        nx, ny,
        tHit: item.t,
      });

      if (item.redTubeAfter) {
        const tubeGrp = new THREE.Group();
        tubeGrp.position.set(padCenterX - item.side * 1.3, padCenterY - 1.45, 0);
        tubeGrp.rotation.z = Math.PI / 2 - item.side * 0.20;
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 3.8, 32, 1, true), rubyTubeMat);
        cyl.castShadow = true;
        tubeGrp.add(cyl);
        for (const ry of [-1.45, -0.45, 0.55, 1.55]) {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.028, 10, 32), blackSteelMat);
          ring.rotation.x = Math.PI / 2;
          ring.position.y = ry;
          ring.castShadow = true;
          tubeGrp.add(ring);
        }
        courseGroup.add(tubeGrp);
      }
    }

    // ========================================================================
    // 7. HERO STRIPED CERAMIC MARBLE
    // ========================================================================
    const marbleTex = makeMarbleTexture();
    const marbleMat = new THREE.MeshStandardMaterial({
      map: marbleTex,
      emissive: 0xffffff,
      emissiveMap: marbleTex,
      emissiveIntensity: 0.26,
      roughness: 0.28,
      metalness: 0.04,
    });
    const marble = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 40, 40), marbleMat);
    marble.castShadow = true;
    marble.receiveShadow = true;
    scene.add(marble);

    // ========================================================================
    // 8. DETERMINISTIC BALL & ELEVATED STUDIO CAMERA
    // ========================================================================
    function rawBallStateAt(t) {
      if (!segments.length) return { x: 0, y: 0, vx: 0, vy: 0 };
      if (t <= segments[0].t0) {
        const s0 = segments[0];
        if (s0.kind === 'rail') return { x: s0.x0, y: s0.y0, vx: 1.5, vy: 0 };
        // Smooth gravity entry drop onto Pad #1 before t0
        const dtRem = Math.max(0, s0.t0 - t);
        return {
          x: s0.x0 - dtRem * 1.4,
          y: s0.y0 + 0.5 * GRAVITY * dtRem * dtRem,
          vx: 1.4,
          vy: -GRAVITY * dtRem,
        };
      }
      let seg = segments[segments.length - 1];
      for (let i = 0; i < segments.length; i++) {
        if (t >= segments[i].t0 && t <= segments[i].t1) {
          seg = segments[i];
          break;
        }
      }
      if (seg.kind === 'rail') {
        const dt = Math.max(0.05, seg.t1 - seg.t0);
        const u = Math.max(0, Math.min(1, (t - seg.t0) / dt));
        const uEased = 0.35 * u + 0.65 * (u * u * (3 - 2 * u));
        const x = seg.x0 + (seg.x1 - seg.x0) * uEased;
        const y = seg.y0 + (seg.y1 - seg.y0) * uEased + Math.sin(uEased * Math.PI) * (seg.dip || 0);
        return { x, y, vx: (seg.x1 - seg.x0) / dt, vy: (seg.y1 - seg.y0) / dt };
      }
      const tau = Math.max(0, t - seg.t0);
      return {
        x: seg.x0 + seg.vx * tau,
        y: seg.y0 + seg.vy0 * tau - 0.5 * GRAVITY * tau * tau,
        vx: seg.vx,
        vy: seg.vy0 - GRAVITY * tau,
      };
    }

    function smoothCameraTargetAt(t) {
      let sx = 0, sy = 0, wSum = 0;
      for (let k = -4; k <= 6; k++) {
        const sampleT = Math.max(0, t + k * 0.09);
        const st = rawBallStateAt(sampleT);
        const w = 1.0 - Math.abs(k) * 0.08;
        sx += st.x * w;
        sy += st.y * w;
        wSum += w;
      }
      return { x: sx / wSum, y: (sy / wSum) - 0.55 };
    }

    window.renderFrame = (timeSec) => {
      const t = Math.max(0, Number(timeSec) || 0);
      const b = rawBallStateAt(t);

      marble.position.set(b.x, b.y, 0);
      marble.rotation.z = -b.x / BALL_R - t * 1.5;
      marble.rotation.x = Math.sin(t * 1.6) * 0.42 + 0.35;

      // ELEVATED STUDIO CAMERA (dy = +3.35 looking slightly down -> reveals BOTH parallel blue rails + full xylophone top faces with 2 black pin holes!)
      const camT = smoothCameraTargetAt(t);
      const camDist = isWide ? 15.6 : 17.2;
      camera.position.set(camT.x - 0.55, camT.y + 3.35, camDist);
      camera.lookAt(camT.x + 0.05, camT.y - 0.35, -0.35);

      // Raking Top-Right-Front studio key light -> long crisp shadows DOWN-AND-LEFT onto the olive wall!
      keyLight.position.set(camT.x + 4.2, camT.y + 9.4, 8.6);
      keyLight.target.position.set(camT.x - 0.8, camT.y - 1.5, WALL_Z);
      keyLight.target.updateMatrixWorld();

      let activeHitNum = 0;
      for (let i = 0; i < hitPads.length; i++) {
        const p = hitPads[i];
        const dt = t - p.tHit;
        if (dt >= -0.008) {
          activeHitNum = p.beatNum || (i + 1);
          const dPos = Math.max(0, dt);
          if (p.padMesh.material !== p.litMat) p.padMesh.material = p.litMat;
          if (p.numSprite && p.numSprite.material !== p.numMatLit) p.numSprite.material = p.numMatLit;
          const recoil = Math.exp(-dPos * 16.0) * Math.sin(dPos * 36.0) * 0.15;
          p.pivot.position.set(p.baseX - p.nx * recoil, p.baseY - p.ny * recoil, 0);
          const flash = Math.exp(-dPos * 4.5);
          p.airHaloMat.opacity = 0.16 + flash * 0.28;
          p.wallWashMat.opacity = 0.22 + flash * 0.28;
        } else {
          if (p.padMesh.material !== p.unlitMat) p.padMesh.material = p.unlitMat;
          if (p.numSprite && p.numSprite.material !== p.numMatUnlit) p.numSprite.material = p.numMatUnlit;
          p.pivot.position.set(p.baseX, p.baseY, 0);
          p.airHaloMat.opacity = 0;
          p.wallWashMat.opacity = 0;
        }
      }
      const hudEl = document.getElementById('beat-hud');
      if (hudEl) hudEl.textContent = 'Hit #' + activeHitNum + ' · ' + t.toFixed(2) + 's';

      renderer.render(scene, camera);
    };

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
      window.renderFrame(0);
    });

    window.renderFrame(0);

    if (CFG.interactive && !window.__VIRTUAL_CLOCK__) {
      const inIframe = window.self !== window.top;
      const standaloneBar = document.getElementById('standalone-bar');
      const audioEl = document.getElementById('bg-audio');
      const playBtn = document.getElementById('btn-play-sync');
      let externalSync = inIframe;

      // Only show standalone play bar when opened in its own browser tab (never inside the studio iframe!)
      if (!inIframe && standaloneBar) standaloneBar.style.display = 'flex';

      window.addEventListener('message', (ev) => {
        const d = ev.data;
        if (!d || typeof d !== 'object') return;
        if (d.type === 'beatsync-seek') {
          externalSync = true;
          if (audioEl && !audioEl.paused) audioEl.pause();
          window.renderFrame(Number(d.timeSec) || 0);
        }
      });

      playBtn?.addEventListener('click', () => {
        if (!audioEl) return;
        externalSync = false;
        if (audioEl.paused) { audioEl.play(); playBtn.textContent = '⏸ Pause'; }
        else { audioEl.pause(); playBtn.textContent = '▶ Play'; }
      });

      if (!inIframe) {
        function tick() {
          if (!externalSync && audioEl) {
            window.renderFrame(audioEl.currentTime || 0);
          }
          requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }
    }
  </script>
</body>
</html>`;
}

export function writePreviewHtml(root, html) {
  const outPath = path.join(previewDir(root), 'live_preview.html');
  fs.writeFileSync(outPath, html, 'utf8');
  return outPath;
}

// ============================================================================
// ASYNC RENDER JOB TRACKER
// ============================================================================
const vizJobs = new Map();

export function startVizJob(kind, fn) {
  const id = randomUUID();
  const job = { id, kind, status: 'running', logs: [], result: null, error: null, startedAt: new Date().toISOString() };
  vizJobs.set(id, job);
  const log = (msg) => {
    job.logs.push(`[${new Date().toLocaleTimeString()}] ${msg}`);
    if (job.logs.length > 200) job.logs.shift();
  };
  (async () => {
    try {
      job.result = await fn(log);
      job.status = 'done';
    } catch (err) {
      job.error = String(err?.message || err);
      job.status = 'error';
      log('ERROR: ' + job.error);
    }
  })();
  return job;
}

export function getVizJob(id) {
  return vizJobs.get(id) || null;
}
