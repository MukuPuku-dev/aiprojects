import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findFfmpegExe } from './fb-downloader-service.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OVERLAY_RENDER_PY = path.join(HERE, 'render_reel_overlay.py');

export const PRODUCTION_ENGINES = [
  { id: 'auto', label: '🤖 Auto (Let Gemini Decide Best Engine / Hybrid)' },
  { id: 'google-flow', label: '🎬 Google Flow (Veo / Omni 1.2 Flash AI Video)' },
  { id: 'threejs', label: '🌐 Three.js + GLSL (WebGL / 4K Procedural 3D)' },
  { id: 'blender', label: '🧊 Blender 3D (Python bpy Script)' },
  { id: 'manim', label: '📐 Manim (Python Math & Motion Graphics)' },
  { id: 'python-motion', label: '🐍 Python (Pillow / OpenCV / Matplotlib / FFmpeg)' },
  { id: 'hybrid', label: '🔀 Hybrid (Best Mix per Shot)' },
];

export function normalizeEngineId(raw, fallback = 'auto') {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return fallback;
  if (s.includes('three') || s.includes('webgl') || s.includes('glsl')) return 'threejs';
  if (s.includes('blender') || s.includes('bpy')) return 'blender';
  if (s.includes('manim')) return 'manim';
  if (s.includes('python') || s.includes('pillow') || s.includes('moviepy') || s.includes('matplotlib') || s.includes('opencv') || s.includes('ffmpeg')) return 'python-motion';
  if (s.includes('hybrid') || s.includes('mix') || s.includes('combo')) return 'hybrid';
  if (s.includes('flow') || s.includes('veo') || s.includes('omni')) return 'google-flow';
  if (s === 'auto') return 'auto';
  return fallback;
}

function stylesRoot(root) {
  const dir = path.resolve(root, 'projects', 'download-facebook-videos', 'styles');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function libraryFile(root) {
  return path.join(stylesRoot(root), 'library.json');
}

function audioDir(root) {
  const dir = path.join(stylesRoot(root), 'audio');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function remixesRoot(root) {
  const dir = path.join(stylesRoot(root), 'remixes');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, filePath);
}

function sanitizeId(raw, fallback = 'style') {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return s || fallback;
}

function getFfmpegBin() {
  return findFfmpegExe() || 'ffmpeg';
}

function getFfprobeBin() {
  const ff = findFfmpegExe();
  if (ff) {
    const candidate = path.join(path.dirname(ff), 'ffprobe.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'ffprobe';
}

export function probeVideoMeta(videoPath) {
  const fallback = {
    durationSec: 15,
    width: 1080,
    height: 1920,
    fps: 30,
    aspectRatio: '9:16',
    hasAudio: true,
    sizeMb: fs.existsSync(videoPath) ? +(fs.statSync(videoPath).size / 1e6).toFixed(2) : 0,
  };
  try {
    const out = execFileSync(
      getFfprobeBin(),
      ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', videoPath],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000, windowsHide: true }
    );
    const parsed = JSON.parse(out);
    const vStream = (parsed.streams || []).find(s => s.codec_type === 'video');
    const aStream = (parsed.streams || []).find(s => s.codec_type === 'audio');
    const width = Number(vStream?.width) || fallback.width;
    const height = Number(vStream?.height) || fallback.height;
    const dur = Number(parsed.format?.duration || vStream?.duration) || fallback.durationSec;
    let fps = 30;
    if (vStream?.r_frame_rate && String(vStream.r_frame_rate).includes('/')) {
      const [n, d] = String(vStream.r_frame_rate).split('/').map(Number);
      if (n > 0 && d > 0) fps = Math.round((n / d) * 100) / 100;
    }
    const ratio = width / Math.max(1, height);
    const aspectRatio = ratio < 0.8 ? '9:16' : (ratio > 1.25 ? '16:9' : '1:1');
    return {
      durationSec: Math.round(dur * 10) / 10,
      width,
      height,
      fps,
      aspectRatio,
      hasAudio: Boolean(aStream),
      sizeMb: fallback.sizeMb,
    };
  } catch {
    return fallback;
  }
}

export function extractAudioTrack(root, styleId, sourceVideoPath) {
  const safeId = sanitizeId(styleId, `style-${Date.now()}`);
  const outMp3 = path.join(audioDir(root), `${safeId}.mp3`);
  execFileSync(
    getFfmpegBin(),
    ['-y', '-loglevel', 'error', '-i', sourceVideoPath, '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', outMp3],
    { stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000, windowsHide: true }
  );
  const stat = fs.statSync(outMp3);
  return {
    file: `${safeId}.mp3`,
    absPath: outMp3,
    sizeKb: Math.round(stat.size / 1024),
    url: `/api/fb-downloader/style-audio/${encodeURIComponent(`${safeId}.mp3`)}`,
  };
}

export function resolveStyleAudioPath(root, filename) {
  const clean = path.basename(String(filename || ''));
  if (!clean || !clean.endsWith('.mp3')) throw new Error('Invalid audio filename.');
  const full = path.join(audioDir(root), clean);
  if (!fs.existsSync(full)) throw new Error('Extracted audio file not found.');
  return full;
}

// ============================================================================
// STYLE LIBRARY CRUD
// ============================================================================
export function listReelStyles(root) {
  const file = libraryFile(root);
  if (!fs.existsSync(file)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const arr = Array.isArray(raw) ? raw : [];
    return arr
      .map(st => {
        const audioFile = st.audioFile || '';
        const hasAudioFile = Boolean(audioFile && fs.existsSync(path.join(audioDir(root), path.basename(audioFile))));
        return {
          ...st,
          hasAudioFile,
          audioUrl: hasAudioFile ? `/api/fb-downloader/style-audio/${encodeURIComponent(path.basename(audioFile))}` : '',
        };
      })
      .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  } catch {
    return [];
  }
}

export function getReelStyle(root, id) {
  return listReelStyles(root).find(s => s.id === id) || null;
}

export function saveReelStyle(root, entry) {
  const list = listReelStyles(root).map(({ hasAudioFile, audioUrl, ...rest }) => rest);
  const now = new Date().toISOString();
  const baseId = sanitizeId(entry.id || entry.styleName, `style-${Date.now()}`);
  let id = baseId;
  const existingIdx = list.findIndex(s => s.id === entry.id);
  if (existingIdx < 0) {
    let suffix = 2;
    while (list.some(s => s.id === id)) {
      id = `${baseId}-${suffix++}`;
    }
  } else {
    id = list[existingIdx].id;
  }

  const prev = existingIdx >= 0 ? list[existingIdx] : {};
  const beats = Array.isArray(entry.beats)
    ? entry.beats.map((b, i) => {
        const startSec = Number.isFinite(Number(b?.startSec)) ? Number(b.startSec) : 0;
        const endSec = Number.isFinite(Number(b?.endSec)) ? Number(b.endSec) : +(startSec + (Number(b?.durationSec) || 3)).toFixed(2);
        const durationSec = Number.isFinite(Number(b?.durationSec)) && Number(b.durationSec) > 0
          ? +Number(b.durationSec).toFixed(2)
          : +Math.max(0.4, endSec - startSec).toFixed(2);
        return {
          index: Number(b?.index) || (i + 1),
          startSec: +startSec.toFixed(2),
          endSec: +endSec.toFixed(2),
          durationSec,
          shotType: String(b?.shotType || 'Cinematic Shot').trim(),
          cameraAngle: String(b?.cameraAngle || '').trim(),
          cameraMotion: String(b?.cameraMotion || '').trim(),
          lightingAndColor: String(b?.lightingAndColor || '').trim(),
          transitionOut: String(b?.transitionOut || 'Hard cut on beat').trim(),
          visualRole: String(b?.visualRole || '').trim(),
          onScreenTextPattern: String(b?.onScreenTextPattern || 'None').trim(),
          recommendedEngine: normalizeEngineId(b?.recommendedEngine, ''),
          buildTemplate: String(b?.buildTemplate || b?.flowPromptTemplate || '').trim(),
          flowPromptTemplate: String(b?.flowPromptTemplate || b?.buildTemplate || '').trim(),
        };
      })
    : (prev.beats || []);

  const psIn = (entry.productionStrategy && typeof entry.productionStrategy === 'object') ? entry.productionStrategy : {};
  const psPrev = (prev.productionStrategy && typeof prev.productionStrategy === 'object') ? prev.productionStrategy : {};
  const primaryEngine = normalizeEngineId(
    psIn.primaryEngine || entry.primaryEngine || psPrev.primaryEngine || entry.preferredEngine || prev.preferredEngine,
    'google-flow'
  );

  const saved = {
    id,
    styleName: String(entry.styleName || prev.styleName || 'Untitled Viral Style').trim(),
    category: String(entry.category || prev.category || 'Viral Reel').trim(),
    summary: String(entry.summary || prev.summary || '').trim(),
    aspectRatio: String(entry.aspectRatio || prev.aspectRatio || '9:16').trim(),
    totalDurationSec: Number(entry.totalDurationSec || prev.totalDurationSec || 15),
    preferredEngine: normalizeEngineId(entry.preferredEngine || prev.preferredEngine, 'auto'),
    productionStrategy: {
      primaryEngine,
      secondaryEngines: Array.isArray(psIn.secondaryEngines)
        ? psIn.secondaryEngines.map(e => normalizeEngineId(e, '')).filter(Boolean)
        : (psPrev.secondaryEngines || []),
      rationale: String(psIn.rationale || psPrev.rationale || '').trim(),
      reusableTemplateArchitecture: String(psIn.reusableTemplateArchitecture || psPrev.reusableTemplateArchitecture || '').trim(),
      starterCodeOutline: String(psIn.starterCodeOutline || psPrev.starterCodeOutline || '').trim(),
    },
    recommendedFlowModel: String(entry.recommendedFlowModel || prev.recommendedFlowModel || 'Omni 1.2 Flash').trim(),
    sourceVideoName: String(entry.sourceVideoName || prev.sourceVideoName || '').trim(),
    sourceVideoMeta: entry.sourceVideoMeta || prev.sourceVideoMeta || null,
    audioFile: String(entry.audioFile || prev.audioFile || '').trim(),
    geminiSessionUrl: String(entry.geminiSessionUrl || prev.geminiSessionUrl || '').trim(),
    visualDna: {
      colorPalette: Array.isArray(entry.visualDna?.colorPalette) ? entry.visualDna.colorPalette.slice(0, 6).map(String) : (prev.visualDna?.colorPalette || []),
      colorGrade: String(entry.visualDna?.colorGrade || prev.visualDna?.colorGrade || '').trim(),
      lighting: String(entry.visualDna?.lighting || prev.visualDna?.lighting || '').trim(),
      cameraAndLens: String(entry.visualDna?.cameraAndLens || prev.visualDna?.cameraAndLens || '').trim(),
      motionStyle: String(entry.visualDna?.motionStyle || prev.visualDna?.motionStyle || '').trim(),
      pacingAndTransitions: String(entry.visualDna?.pacingAndTransitions || prev.visualDna?.pacingAndTransitions || '').trim(),
      textAndHookStyle: String(entry.visualDna?.textAndHookStyle || prev.visualDna?.textAndHookStyle || '').trim(),
    },
    audioDna: {
      type: String(entry.audioDna?.type || prev.audioDna?.type || 'Music / SFX').trim(),
      mood: String(entry.audioDna?.mood || prev.audioDna?.mood || '').trim(),
      bpmEstimate: String(entry.audioDna?.bpmEstimate ?? prev.audioDna?.bpmEstimate ?? '').trim(),
      beatDropSec: entry.audioDna?.beatDropSec ?? prev.audioDna?.beatDropSec ?? null,
      canReuseOriginalAudio: entry.audioDna?.canReuseOriginalAudio !== undefined
        ? Boolean(entry.audioDna.canReuseOriginalAudio)
        : (prev.audioDna?.canReuseOriginalAudio ?? true),
      audioSyncNotes: String(entry.audioDna?.audioSyncNotes || prev.audioDna?.audioSyncNotes || '').trim(),
    },
    beats,
    flowTips: Array.isArray(entry.flowTips) ? entry.flowTips.map(String).filter(Boolean) : (prev.flowTips || []),
    createdAt: prev.createdAt || now,
    updatedAt: now,
  };

  if (existingIdx >= 0) list[existingIdx] = saved;
  else list.unshift(saved);
  writeAtomic(libraryFile(root), JSON.stringify(list, null, 2) + '\n');
  return getReelStyle(root, id);
}

export function deleteReelStyle(root, id) {
  const list = listReelStyles(root).map(({ hasAudioFile, audioUrl, ...rest }) => rest);
  const hit = list.find(s => s.id === id);
  const next = list.filter(s => s.id !== id);
  writeAtomic(libraryFile(root), JSON.stringify(next, null, 2) + '\n');
  if (hit?.audioFile) {
    const p = path.join(audioDir(root), path.basename(hit.audioFile));
    if (fs.existsSync(p)) {
      try { fs.unlinkSync(p); } catch {}
    }
  }
  return { deleted: id };
}

// ============================================================================
// REMIX PLANS CRUD (Saved Topic-Remixed Google Flow Blueprints)
// ============================================================================
export function listStyleRemixes(root) {
  const dir = remixesRoot(root);
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  const out = [];
  for (const f of files) {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const clipsDir = path.join(dir, r.id);
      const savedShots = fs.existsSync(clipsDir)
        ? fs.readdirSync(clipsDir).filter(x => /^shot_\d+\.mp4$/i.test(x)).sort()
        : [];
      const finalPath = path.join(clipsDir, 'final_reel.mp4');
      out.push({
        ...r,
        savedShots,
        hasFinalReel: fs.existsSync(finalPath),
        finalReelUrl: fs.existsSync(finalPath) ? `/api/fb-downloader/remix-media/${encodeURIComponent(r.id)}/final_reel.mp4` : '',
      });
    } catch {}
  }
  return out.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
}

export function getStyleRemix(root, remixId) {
  const safe = sanitizeId(remixId, '');
  if (!safe) return null;
  return listStyleRemixes(root).find(r => r.id === safe) || null;
}

export function saveStyleRemix(root, remix) {
  const dir = remixesRoot(root);
  const now = new Date().toISOString();
  const id = sanitizeId(remix.id || `${remix.styleId || 'style'}-${remix.topic || Date.now()}`, `remix-${Date.now()}`);
  const existing = getStyleRemix(root, id) || {};
  const shots = Array.isArray(remix.shots)
    ? remix.shots.map((s, i) => {
        const dur = Math.max(0.5, Number(s?.durationSec) || 3);
        const flowSec = Math.min(10, Math.max(3, Math.round(Number(s?.flowClipSec) || dur)));
        return {
          index: Number(s?.index) || (i + 1),
          id: `shot_${String(Number(s?.index) || (i + 1)).padStart(2, '0')}`,
          startSec: Number.isFinite(Number(s?.startSec)) ? +Number(s.startSec).toFixed(2) : 0,
          endSec: Number.isFinite(Number(s?.endSec)) ? +Number(s.endSec).toFixed(2) : +dur.toFixed(2),
          durationSec: +dur.toFixed(2),
          flowClipSec: flowSec,
          trimHint: String(s?.trimHint || (dur < flowSec ? `Generate ${flowSec}s in Flow, trim to ${dur.toFixed(1)}s on beat` : `Use full ${flowSec}s clip`)).trim(),
          shotType: String(s?.shotType || '').trim(),
          cameraAngle: String(s?.cameraAngle || '').trim(),
          cameraMotion: String(s?.cameraMotion || '').trim(),
          colorAndLighting: String(s?.colorAndLighting || '').trim(),
          transitionOut: String(s?.transitionOut || '').trim(),
          onScreenText: String(s?.onScreenText || '').trim(),
          engine: normalizeEngineId(s?.engine, ''),
          buildSpec: String(s?.buildSpec || s?.flowPrompt || '').trim(),
          flowPrompt: String(s?.flowPrompt || s?.buildSpec || '').trim(),
        };
      })
    : (existing.shots || []);

  const payload = {
    id,
    styleId: String(remix.styleId || existing.styleId || ''),
    styleName: String(remix.styleName || existing.styleName || ''),
    topic: String(remix.topic || existing.topic || '').trim(),
    aspectRatio: String(remix.aspectRatio || existing.aspectRatio || '9:16'),
    reuseOriginalAudio: remix.reuseOriginalAudio !== undefined ? Boolean(remix.reuseOriginalAudio) : (existing.reuseOriginalAudio ?? true),
    targetEngine: normalizeEngineId(remix.targetEngine || existing.targetEngine, 'auto'),
    productionEngine: normalizeEngineId(remix.productionEngine || existing.productionEngine || remix.targetEngine, 'google-flow'),
    engineRationale: String(remix.engineRationale || existing.engineRationale || '').trim(),
    templateCodeLanguage: String(remix.templateCodeLanguage || existing.templateCodeLanguage || '').trim(),
    templateCodeFilename: String(remix.templateCodeFilename || existing.templateCodeFilename || '').trim(),
    templateCode: String(remix.templateCode || existing.templateCode || ''),
    codeRunInstructions: String(remix.codeRunInstructions || existing.codeRunInstructions || '').trim(),
    remixTitle: String(remix.remixTitle || existing.remixTitle || remix.topic || 'Untitled Remix').trim(),
    viralHookText: String(remix.viralHookText || existing.viralHookText || '').trim(),
    captionIdea: String(remix.captionIdea || existing.captionIdea || '').trim(),
    hashtags: Array.isArray(remix.hashtags) ? remix.hashtags.map(String) : (existing.hashtags || []),
    musicPlan: String(remix.musicPlan || existing.musicPlan || '').trim(),
    recommendedFlowModel: String(remix.recommendedFlowModel || existing.recommendedFlowModel || 'Omni 1.2 Flash').trim(),
    textOverlays: {
      globalEnabled: remix.textOverlays?.globalEnabled ?? existing.textOverlays?.globalEnabled ?? false,
      globalText: String(remix.textOverlays?.globalText ?? existing.textOverlays?.globalText ?? remix.viralHookText ?? existing.viralHookText ?? '').trim(),
      globalPosition: ['top', 'center', 'bottom'].includes(remix.textOverlays?.globalPosition) ? remix.textOverlays.globalPosition : (existing.textOverlays?.globalPosition || 'top'),
      globalStyle: ['bold-outline', 'gold-pill', 'white-box'].includes(remix.textOverlays?.globalStyle) ? remix.textOverlays.globalStyle : (existing.textOverlays?.globalStyle || 'white-box'),
      globalFontSize: Math.max(28, Math.min(92, Number(remix.textOverlays?.globalFontSize ?? existing.textOverlays?.globalFontSize ?? 52))),
      perClipEnabled: remix.textOverlays?.perClipEnabled ?? existing.textOverlays?.perClipEnabled ?? false,
      perClipPosition: ['top', 'center', 'bottom'].includes(remix.textOverlays?.perClipPosition) ? remix.textOverlays.perClipPosition : (existing.textOverlays?.perClipPosition || 'bottom'),
      perClipStyle: ['bold-outline', 'gold-pill', 'white-box'].includes(remix.textOverlays?.perClipStyle) ? remix.textOverlays.perClipStyle : (existing.textOverlays?.perClipStyle || 'bold-outline'),
      perClipFontSize: Math.max(28, Math.min(92, Number(remix.textOverlays?.perClipFontSize ?? existing.textOverlays?.perClipFontSize ?? 48))),
    },
    shots,
    assemblyTips: Array.isArray(remix.assemblyTips) ? remix.assemblyTips.map(String).filter(Boolean) : (existing.assemblyTips || []),
    createdAt: existing.createdAt || now,
    updatedAt: now,
  };
  writeAtomic(path.join(dir, `${id}.json`), JSON.stringify(payload, null, 2) + '\n');
  if (payload.templateCode && payload.templateCode.trim()) {
    const clipDir = path.join(dir, id);
    fs.mkdirSync(clipDir, { recursive: true });
    const isHtml = payload.templateCodeLanguage === 'html'
      || /\.html?$/i.test(payload.templateCodeFilename || '')
      || /^\s*<!doctype\s+html|<html[\s>]/i.test(payload.templateCode);
    writeAtomic(path.join(clipDir, isHtml ? 'template.html' : 'template.py'), payload.templateCode);
  }
  return getStyleRemix(root, id);
}

export function saveRemixTemplateCode(root, remixId, { templateCode, templateCodeFilename, templateCodeLanguage } = {}) {
  const remix = getStyleRemix(root, remixId);
  if (!remix) throw new Error(`Remix not found: ${remixId}`);
  const code = String(templateCode ?? '');
  const isHtml = templateCodeLanguage === 'html'
    || /\.html?$/i.test(templateCodeFilename || remix.templateCodeFilename || '')
    || /^\s*<!doctype\s+html|<html[\s>]/i.test(code);
  return saveStyleRemix(root, {
    ...remix,
    templateCode: code,
    templateCodeLanguage: templateCodeLanguage || (isHtml ? 'html' : 'python'),
    templateCodeFilename: templateCodeFilename || remix.templateCodeFilename || (isHtml ? 'reel_template.html' : 'reel_template.py'),
  });
}

export function deleteStyleRemix(root, remixId) {
  const safe = sanitizeId(remixId, '');
  if (!safe) return { deleted: '' };
  const jsonP = path.join(remixesRoot(root), `${safe}.json`);
  const folderP = path.join(remixesRoot(root), safe);
  if (fs.existsSync(jsonP)) fs.unlinkSync(jsonP);
  if (fs.existsSync(folderP)) fs.rmSync(folderP, { recursive: true, force: true });
  return { deleted: safe };
}

export function resolveRemixMediaPath(root, remixId, filename) {
  const safeId = sanitizeId(remixId, '');
  const cleanFile = path.basename(String(filename || ''));
  if (!safeId || !cleanFile || !/\.(mp4|mp3|jpg|png|html|py)$/i.test(cleanFile)) {
    throw new Error('Invalid remix media path.');
  }
  const full = path.join(remixesRoot(root), safeId, cleanFile);
  if (!fs.existsSync(full)) throw new Error('Remix media file not found.');
  return full;
}

// ============================================================================
// CLIP VAULT & CROSS-STYLE CLIP REUSE (Reuse Generated Clips on Any New Style!)
// ============================================================================
export function listAllSavedClips(root) {
  const remixes = listStyleRemixes(root);
  const clips = [];
  for (const rx of remixes) {
    const clipDir = path.join(remixesRoot(root), rx.id);
    if (!fs.existsSync(clipDir)) continue;
    const shotMap = new Map((rx.shots || []).map(s => [s.id, s]));
    for (const fname of rx.savedShots || []) {
      const full = path.join(clipDir, fname);
      if (!fs.existsSync(full)) continue;
      const shotId = path.parse(fname).name;
      const meta = shotMap.get(shotId) || {};
      const stat = fs.statSync(full);
      clips.push({
        remixId: rx.id,
        remixTitle: rx.remixTitle || rx.topic || rx.id,
        styleName: rx.styleName || '',
        topic: rx.topic || '',
        aspectRatio: rx.aspectRatio || '9:16',
        shotId,
        shotIndex: Number(meta.index) || 0,
        shotType: meta.shotType || 'Shot',
        durationSec: Number(meta.durationSec) || 3,
        prompt: meta.flowPrompt || '',
        sizeMb: +(stat.size / 1e6).toFixed(2),
        url: `/api/fb-downloader/remix-media/${encodeURIComponent(rx.id)}/${encodeURIComponent(fname)}`,
      });
    }
  }
  return clips;
}

export function reuseClipForShot(root, { targetRemixId, targetShotId, sourceRemixId, sourceShotId }) {
  const target = getStyleRemix(root, targetRemixId);
  if (!target) throw new Error(`Target remix not found: ${targetRemixId}`);
  const cleanTargetShot = String(targetShotId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanTargetShot) throw new Error('targetShotId is required.');
  const srcPath = resolveRemixMediaPath(root, sourceRemixId, `${String(sourceShotId || '').replace(/[^a-zA-Z0-9_-]/g, '')}.mp4`);

  const dstDir = path.join(remixesRoot(root), target.id);
  fs.mkdirSync(dstDir, { recursive: true });
  const dstPath = path.join(dstDir, `${cleanTargetShot}.mp4`);
  if (path.resolve(srcPath) !== path.resolve(dstPath)) {
    fs.copyFileSync(srcPath, dstPath);
  }
  return {
    targetRemixId: target.id,
    targetShotId: cleanTargetShot,
    reusedFrom: `${sourceRemixId}/${sourceShotId}`,
    remix: getStyleRemix(root, target.id),
    remixes: listStyleRemixes(root),
  };
}

function tokenSet(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 3)
  );
}

export function autoFillRemixFromClips(root, { targetRemixId, sourceRemixId = '__all__', mode = 'smart', onlyMissing = true }) {
  const target = getStyleRemix(root, targetRemixId);
  if (!target) throw new Error(`Target remix not found: ${targetRemixId}`);
  const allClips = listAllSavedClips(root).filter(c =>
    c.remixId !== target.id && (sourceRemixId === '__all__' || c.remixId === sourceRemixId)
  );
  if (!allClips.length) {
    throw new Error('No saved clips found in the selected source episode.');
  }

  const dstDir = path.join(remixesRoot(root), target.id);
  fs.mkdirSync(dstDir, { recursive: true });
  const pool = [...allClips];
  if (mode === 'shuffle') {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  }

  const usedIndices = new Set();
  let copied = 0;
  let skipped = 0;
  let seqCursor = 0;

  for (const shot of target.shots || []) {
    const dstPath = path.join(dstDir, `${shot.id}.mp4`);
    if (onlyMissing && fs.existsSync(dstPath) && fs.statSync(dstPath).size > 16384) {
      skipped++;
      continue;
    }

    let pickedIdx = -1;
    if (mode === 'smart') {
      const targetTokens = tokenSet(`${shot.shotType} ${shot.cameraAngle} ${shot.cameraMotion} ${shot.flowPrompt}`);
      let bestScore = -1;
      for (let i = 0; i < pool.length; i++) {
        if (usedIndices.has(i) && usedIndices.size < pool.length) continue;
        const cand = pool[i];
        const candTokens = tokenSet(`${cand.shotType} ${cand.prompt}`);
        let score = 0;
        for (const t of targetTokens) if (candTokens.has(t)) score++;
        if (score > bestScore) {
          bestScore = score;
          pickedIdx = i;
        }
      }
    }
    if (pickedIdx < 0) {
      pickedIdx = seqCursor % pool.length;
      seqCursor++;
    }
    usedIndices.add(pickedIdx);
    const chosen = pool[pickedIdx];
    const srcPath = resolveRemixMediaPath(root, chosen.remixId, `${chosen.shotId}.mp4`);
    fs.copyFileSync(srcPath, dstPath);
    copied++;
  }

  return {
    copied,
    skipped,
    remix: getStyleRemix(root, target.id),
    remixes: listStyleRemixes(root),
  };
}

export function updateRemixOverlays(root, remixId, { textOverlays = null, shotTexts = null } = {}) {
  const remix = getStyleRemix(root, remixId);
  if (!remix) throw new Error(`Remix not found: ${remixId}`);
  const nextShots = (remix.shots || []).map(s => {
    if (shotTexts && Object.prototype.hasOwnProperty.call(shotTexts, s.id)) {
      return { ...s, onScreenText: String(shotTexts[s.id] ?? '').trim() };
    }
    return s;
  });
  return saveStyleRemix(root, {
    ...remix,
    textOverlays: textOverlays ? { ...(remix.textOverlays || {}), ...textOverlays } : remix.textOverlays,
    shots: nextShots,
  });
}

function renderOverlayPng(spec) {
  execFileSync('python', [OVERLAY_RENDER_PY], {
    input: JSON.stringify(spec),
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: 30000,
    windowsHide: true,
  });
}

// ============================================================================
// STITCH GENERATED GOOGLE FLOW SHOTS + OPTIONAL TEXT OVERLAYS + ORIGINAL AUDIO
// ============================================================================
export function stitchRemixReel(root, remixId, { useOriginalAudio = true, textOverlays = null, shotTexts = null } = {}, log = console.log) {
  let remix = getStyleRemix(root, remixId);
  if (!remix) throw new Error(`Remix not found: ${remixId}`);
  if (textOverlays || shotTexts) {
    remix = updateRemixOverlays(root, remixId, { textOverlays, shotTexts });
  }
  const ov = remix.textOverlays || {};
  const style = getReelStyle(root, remix.styleId);
  const clipDir = path.join(remixesRoot(root), remix.id);
  fs.mkdirSync(clipDir, { recursive: true });

  const ff = getFfmpegBin();
  const isLandscape = remix.aspectRatio === '16:9';
  const W = isLandscape ? 1920 : 1080;
  const H = isLandscape ? 1080 : 1920;

  const trimmedFiles = [];
  const tempOverlayPngs = [];
  for (const shot of remix.shots || []) {
    const rawMp4 = path.join(clipDir, `${shot.id}.mp4`);
    if (!fs.existsSync(rawMp4)) continue;
    const trimMp4 = path.join(clipDir, `_norm_${shot.id}.mp4`);
    const dur = Math.max(0.4, Number(shot.durationSec) || 3);
    const actualDur = Math.max(0.5, probeVideoMeta(rawMp4).durationSec || 3);
    const scaleFilter = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`;
    let vf = `${scaleFilter},fps=30,format=yuv420p`;
    const inputArgs = [];
    if (actualDur + 0.08 < dur) {
      // Smoothly fit a shorter reused clip onto a longer beat (up to 1.85x slow-mo, or loop if much longer)
      const ratio = dur / actualDur;
      if (ratio <= 1.85) {
        vf = `setpts=${ratio.toFixed(4)}*PTS,${scaleFilter},fps=30,format=yuv420p`;
        log(`Fitting ${shot.id}.mp4 (${actualDur.toFixed(1)}s -> ${dur.toFixed(2)}s smooth slow-mo)...`);
      } else {
        inputArgs.push('-stream_loop', '-1');
        log(`Fitting ${shot.id}.mp4 (${actualDur.toFixed(1)}s -> ${dur.toFixed(2)}s looped)...`);
      }
    } else {
      log(`Trimming ${shot.id}.mp4 -> ${dur.toFixed(2)}s (${W}x${H} @ 30fps)...`);
    }

    const wantGlobal = Boolean(ov.globalEnabled && String(ov.globalText || '').trim());
    const wantClip = Boolean(ov.perClipEnabled && String(shot.onScreenText || '').trim());
    if (wantGlobal || wantClip) {
      const ovPng = path.join(clipDir, `_ov_${shot.id}.png`);
      renderOverlayPng({
        width: W,
        height: H,
        outPng: ovPng,
        global: {
          enabled: wantGlobal,
          text: ov.globalText || '',
          position: ov.globalPosition || 'top',
          style: ov.globalStyle || 'white-box',
          fontSize: Number(ov.globalFontSize) || 52,
        },
        clip: {
          enabled: wantClip,
          text: shot.onScreenText || '',
          position: ov.perClipPosition || 'bottom',
          style: ov.perClipStyle || 'bold-outline',
          fontSize: Number(ov.perClipFontSize) || 48,
        },
      });
      tempOverlayPngs.push(ovPng);
      const baseVf = vf.replace(/,format=yuv420p$/, '');
      execFileSync(ff, [
        '-y', '-loglevel', 'error', ...inputArgs, '-i', rawMp4, '-i', ovPng,
        '-t', dur.toFixed(3),
        '-filter_complex', `[0:v]${baseVf}[v];[v][1:v]overlay=0:0:format=auto,format=yuv420p[outv]`,
        '-map', '[outv]',
        '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18',
        trimMp4,
      ], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, windowsHide: true });
    } else {
      execFileSync(ff, [
        '-y', '-loglevel', 'error', ...inputArgs, '-i', rawMp4,
        '-t', dur.toFixed(3),
        '-vf', vf,
        '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18',
        trimMp4,
      ], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, windowsHide: true });
    }
    trimmedFiles.push(trimMp4);
  }
  for (const p of tempOverlayPngs) { try { fs.unlinkSync(p); } catch {} }

  if (!trimmedFiles.length) {
    throw new Error('No generated shot MP4 clips found yet. Generate at least one shot in Google Flow first.');
  }

  const concatTxt = path.join(clipDir, '_concat.txt');
  fs.writeFileSync(concatTxt, trimmedFiles.map(f => `file '${f.replace(/\\/g, '/')}'`).join('\n') + '\n', 'utf8');

  const finalOut = path.join(clipDir, 'final_reel.mp4');
  const audioPath = (useOriginalAudio && style?.audioFile)
    ? path.join(audioDir(root), path.basename(style.audioFile))
    : '';

  if (audioPath && fs.existsSync(audioPath)) {
    log(`Stitching ${trimmedFiles.length} shots + original reference audio (${path.basename(audioPath)})...`);
    execFileSync(ff, [
      '-y', '-loglevel', 'error',
      '-f', 'concat', '-safe', '0', '-i', concatTxt,
      '-i', audioPath,
      '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
      '-shortest', '-movflags', '+faststart',
      finalOut,
    ], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, windowsHide: true });
  } else {
    log(`Stitching ${trimmedFiles.length} shots (silent video track)...`);
    execFileSync(ff, [
      '-y', '-loglevel', 'error',
      '-f', 'concat', '-safe', '0', '-i', concatTxt,
      '-c:v', 'copy', '-movflags', '+faststart',
      finalOut,
    ], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000, windowsHide: true });
  }

  // Cleanup temp normalized files
  for (const f of trimmedFiles) { try { fs.unlinkSync(f); } catch {} }
  try { fs.unlinkSync(concatTxt); } catch {}

  log(`Final stitched reel saved -> final_reel.mp4 (${(fs.statSync(finalOut).size / 1e6).toFixed(2)} MB) ✓`);
  return getStyleRemix(root, remix.id);
}

// ============================================================================
// GEMINI BROWSER PROMPTS (1. ANALYZE VIDEO -> STYLE, 2. STYLE + TOPIC -> MULTI-ENGINE PLAN)
// ============================================================================
function engineGuidanceBlock(engineId) {
  const e = normalizeEngineId(engineId, 'auto');
  const map = {
    auto: [
      'ENGINE SELECTION MODE: AUTO — YOU DECIDE THE BEST PRODUCTION ENGINE (OR HYBRID COMBINATION)!',
      'Critically evaluate what visual technique this video actually uses and pick the smartest, fastest, most repeatable engine to generalize it as a reusable template:',
      '- "google-flow": Best for photorealistic live-action, nature/travel landscapes, human faces, cinema camera B-roll, realistic wildlife/cities.',
      '- "threejs": Best for procedural 3D graphics, glowing particles, interactive/kinetic 3D typography, maps/globes, data-viz, sleek UI animations, shaders, neon/abstract motion graphics (renders cleanly at 4K via headless Chrome / Colab!).',
      '- "blender": Best for photorealistic sculpted 3D objects, product renders, physics/fluid/rigid-body simulations, isometric 3D worlds, cutaway engineering models (automated via Python bpy scripts!).',
      '- "manim": Best for mathematical animations, geometry proofs, graphs, equations, clean diagrams, algorithmic/educational explainers (Python Manim CE).',
      '- "python-motion": Best for kinetic typography, data bar-chart races, quiz cards, split-screen comparisons, meme/POV templates, image-pan/zoom slideshows (Python Pillow + OpenCV + Matplotlib + FFmpeg).',
      '- "hybrid": Best when different beats need different tools (e.g. Google Flow cinematic clips combined with Three.js/Python motion overlays, or Blender 3D hero shots + Manim callouts).',
      'DO NOT default to Google Flow if Three.js, Blender, Manim, or Python can replicate & parameterize this template cleaner, cheaper, and with 100% consistency!',
    ].join('\n'),
    'google-flow': 'ENGINE SELECTION MODE: USER CHOSE "google-flow" (Google Flow — Veo / Omni 1.2 Flash). Design every beat and template specifically for Google Flow AI video generation.',
    threejs: 'ENGINE SELECTION MODE: USER CHOSE "threejs" (Three.js + GLSL WebGL). Design this style as a reusable, parameterized Three.js + GLSL scene/template (renderable in browser or headless Chrome/Colab at 1080x1920 or 4K). Specify meshes, shaders, lighting, camera keyframes, and procedural motion.',
    blender: 'ENGINE SELECTION MODE: USER CHOSE "blender" (Blender 3D Python `bpy`). Design this style as a reusable Blender Python (`bpy`) procedural scene/template (geometry, materials/nodes, Eevee/Cycles lighting, camera rig, animation keyframes).',
    manim: 'ENGINE SELECTION MODE: USER CHOSE "manim" (Python Manim Community Edition). Design this style as a reusable Manim `Scene` template (Mobjects, animations, camera zooms, typography, color palette, timing synced to beats).',
    'python-motion': 'ENGINE SELECTION MODE: USER CHOSE "python-motion" (Python Pillow / OpenCV / Matplotlib / FFmpeg). Design this style as a reusable Python programmatic video template (frame-by-frame canvas, typography, charts, transitions, FFmpeg encoding).',
    hybrid: 'ENGINE SELECTION MODE: USER CHOSE "hybrid" (Multi-Engine Combination). Assign the optimal engine ("google-flow", "threejs", "blender", "manim", or "python-motion") to EACH individual beat and explain how they composite together cleanly.',
  };
  return map[e] || map.auto;
}

export function buildReelStyleAnalysisPrompt(meta, filename, { preferredEngine = 'auto' } = {}) {
  const pref = normalizeEngineId(preferredEngine, 'auto');
  return [
    'You are an elite Viral Reels Director, Creative Technologist, Technical Artist, and Multi-Engine Video Architect (expert in Google Flow / Veo, Three.js + GLSL, Blender Python `bpy`, Manim, and Python Pillow/OpenCV/FFmpeg motion graphics).',
    'Watch the attached video from the very first frame to the very last frame AND listen carefully to its audio/music/beats.',
    `TECHNICAL FILE METADATA: filename="${filename}", exact duration=${meta.durationSec}s, resolution=${meta.width}x${meta.height} (${meta.aspectRatio}), fps=${meta.fps}, hasAudio=${meta.hasAudio}.`,
    '',
    engineGuidanceBlock(pref),
    '',
    'TASK: Deconstruct EVERY visual, technical, pacing, lighting, color, camera-angle, audio-sync, and editing detail of this video so we can save it as a reusable "Video Style Blueprint" and recreate/generalize the EXACT SAME TEMPLATE for ANY new topic using the BEST production engine(s)!',
    '',
    'BE ULTRA-SPECIFIC:',
    '- Give this video style a catchy, descriptive "styleName" (3–6 words, e.g. "Moody Golden-Hour Drone Reveal", "Three.js Neon Data Globe", "Blender Isometric Physics Loop", "Manim Kinetic Equation Explainer").',
    '- Fill "productionStrategy" thoroughly: pick "primaryEngine" ("google-flow" | "threejs" | "blender" | "manim" | "python-motion" | "hybrid"), any "secondaryEngines", a clear "rationale" explaining WHY this engine beats alternatives for this exact reel, a concrete "reusableTemplateArchitecture" (how to parameterize this into a reusable JSON-driven template), and "starterCodeOutline" (key libraries/modules/shaders/nodes or Flow workflow).',
    '- Break down EVERY SINGLE SHOT / CUT from 0.0s to ' + meta.durationSec + 's with exact "startSec", "endSec", and "durationSec" timestamps.',
    '- For EVERY shot, specify "recommendedEngine" ("google-flow" | "threejs" | "blender" | "manim" | "python-motion"), exact shotType, cameraAngle, cameraMotion, lightingAndColor, transitionOut, visualRole, onScreenTextPattern, and BOTH:',
    '  * "buildTemplate": reusable template instructions for that shot\'s recommendedEngine using [TOPIC]/[SUBJECT] placeholders (for code engines: exact Three.js/Blender/Manim/Python scene/animation recipe; for google-flow: exact Flow prompt).',
    '  * "flowPromptTemplate": if google-flow is used (or as a fallback), a clean zero-text Google Flow prompt template with [TOPIC]/[SUBJECT].',
    '- Analyze the audio/music thoroughly: is it music-only or voiceover? Estimate BPM, exact beat-drop timestamp ("beatDropSec"), and set "canReuseOriginalAudio": true if the original audio track can be reused cleanly on a new topic.',
    '- Provide 5–8 practical production "flowTips" tailored to the chosen primaryEngine (e.g., Three.js shader/render tips, Blender Eevee/bpy tips, Manim tips, Python/FFmpeg tips, or Google Flow clip-trimming tips).',
    '',
    'Return ONLY a single valid JSON object inside a ```json ... ``` block with this exact schema:',
    '```json',
    '{',
    '  "styleName": "<catchy memorable style name>",',
    '  "category": "<e.g. Cinematic Travel / 3D Motion Graphics / Math & Science Explainer / Data Viz / Blender Simulation / Dark Motivation>",',
    '  "summary": "<2-3 sentences on why this style goes viral and how it works visually>",',
    '  "aspectRatio": "' + meta.aspectRatio + '",',
    '  "totalDurationSec": ' + meta.durationSec + ',',
    '  "productionStrategy": {',
    '    "primaryEngine": "google-flow" | "threejs" | "blender" | "manim" | "python-motion" | "hybrid",',
    '    "secondaryEngines": ["<optional supporting engines>"],',
    '    "rationale": "<2-3 crisp sentences explaining WHY this engine (or hybrid combo) is the best way to replicate and generalize this template vs other tools>",',
    '    "reusableTemplateArchitecture": "<how to parameterize this reel into a reusable template (e.g. JSON config -> Three.js HTML / Blender bpy / Manim Scene / Python script / Flow batch)>",',
    '    "starterCodeOutline": "<key libraries, shaders, Blender nodes, Manim classes, or Flow pipeline steps needed>"',
    '  },',
    '  "recommendedFlowModel": "Omni 1.2 Flash" | "Veo 3.1 - Fast" | "Veo 3.1 - Quality",',
    '  "visualDna": {',
    '    "colorPalette": ["#HEX1", "#HEX2", "#HEX3", "#HEX4"],',
    '    "colorGrade": "<exact color grading recipe, film stock look, contrast, saturation>",',
    '    "lighting": "<exact lighting setup, time of day, shadows, reflections, rim light>",',
    '    "cameraAndLens": "<exact lens feel, focal length, depth of field, photorealism vs 3D/procedural/2D style, framing>",',
    '    "motionStyle": "<signature camera/object movement pattern across the reel>",',
    '    "pacingAndTransitions": "<exact cut tempo, transition types, speed ramps, beat-sync behavior>",',
    '    "textAndHookStyle": "<font style, placement, animation, and 0-3s hook structure (or None if clean visual)>"',
    '  },',
    '  "audioDna": {',
    '    "type": "Trending Music Only" | "Music + SFX" | "Voiceover + Music" | "ASMR / Ambient",',
    '    "mood": "<emotional arc of music/sound>",',
    '    "bpmEstimate": "<e.g. 124 BPM or Ambient>",',
    '    "beatDropSec": 3.2,',
    '    "canReuseOriginalAudio": true,',
    '    "audioSyncNotes": "<how visual cuts and motion hit the audio beats/risers/drops>"',
    '  },',
    '  "beats": [',
    '    {',
    '      "index": 1,',
    '      "startSec": 0.0,',
    '      "endSec": 2.4,',
    '      "durationSec": 2.4,',
    '      "recommendedEngine": "google-flow" | "threejs" | "blender" | "manim" | "python-motion",',
    '      "shotType": "<exact shot type>",',
    '      "cameraAngle": "<exact camera angle & lens>",',
    '      "cameraMotion": "<exact camera movement & speed>",',
    '      "lightingAndColor": "<exact lighting & color palette in this beat>",',
    '      "transitionOut": "<hard cut on beat / whip-pan / speed ramp / zoom-through / morph / crossfade>",',
    '      "visualRole": "<Hook / Build-up / Beat Drop Climax / Reveal / Loop Ending>",',
    '      "onScreenTextPattern": "<exact text overlay style if any, or None>",',
    '      "buildTemplate": "<detailed reusable template spec for this beat\'s recommendedEngine using [TOPIC]/[SUBJECT] placeholders>",',
    '      "flowPromptTemplate": "<optional Google Flow fallback prompt template with [TOPIC]/[SUBJECT], zero on-screen text>"',
    '    }',
    '  ],',
    '  "flowTips": [',
    '    "<tip 1 tailored to the recommended production engine>",',
    '    "<tip 2 on beat-syncing, rendering, and generalizing into a reusable template>"',
    '  ]',
    '}',
    '```',
  ].join('\n');
}

export function buildStyleRemixPrompt(style, {
  topic = '',
  aspectRatio = '',
  reuseOriginalAudio = true,
  language = 'English',
  extraNotes = '',
  targetEngine = 'auto',
} = {}) {
  const ar = aspectRatio || style.aspectRatio || '9:16';
  const resolvedEngine = targetEngine && targetEngine !== 'auto'
    ? normalizeEngineId(targetEngine, 'auto')
    : normalizeEngineId(style.productionStrategy?.primaryEngine, 'auto');
  const isCodeEngine = ['threejs', 'blender', 'manim', 'python-motion'].includes(resolvedEngine);
  const isHybrid = resolvedEngine === 'hybrid';

  const styleBlueprint = {
    styleName: style.styleName,
    category: style.category,
    summary: style.summary,
    aspectRatio: ar,
    totalDurationSec: style.totalDurationSec,
    productionStrategy: style.productionStrategy || { primaryEngine: 'google-flow' },
    recommendedFlowModel: style.recommendedFlowModel,
    visualDna: style.visualDna,
    audioDna: style.audioDna,
    beats: style.beats,
    flowTips: style.flowTips,
  };

  const codeEngineRules = {
    threejs: 'TARGET ENGINE = THREE.JS + GLSL: Provide a COMPLETE, self-contained, runnable single-file HTML (`templateCodeLanguage: "html"`, `templateCodeFilename: "reel_template.html"`) using Three.js (ESM CDN `https://unpkg.com/three@0.170.0/build/three.module.js`) + custom GLSL shaders that renders this exact reel at ' + ar + ' synced to the beat timestamps, parameterized cleanly at the top with a `CONFIG` object so any future topic can be swapped in 5 seconds! IMPORTANT: expose `window.renderFrame = (timeSec) => { ... }` to deterministically render any timestamp for headless MP4 capture AND also run a normal `requestAnimationFrame` loop for live browser preview!',
    blender: 'TARGET ENGINE = BLENDER 3D (`bpy`): Provide a COMPLETE, runnable Blender Python script (`templateCodeLanguage: "python"`, `templateCodeFilename: "blender_reel.py"`) using `bpy` that builds the entire 3D scene, materials, lighting, camera keyframes, and beat-synced animation for ' + ar + ', with a clean `CONFIG` dict at the top for easy reuse on future topics!',
    manim: 'TARGET ENGINE = MANIM (Python): Provide a COMPLETE, runnable Manim Community Edition script (`templateCodeLanguage: "python"`, `templateCodeFilename: "manim_reel.py"`) with a `CONFIG` dict at the top, exact color palette, beat-synced `self.wait()` / animation timings, and ' + ar + ' vertical/horizontal framing config!',
    'python-motion': 'TARGET ENGINE = PYTHON MOTION (Pillow / OpenCV / Matplotlib / FFmpeg): Provide a COMPLETE, runnable Python script (`templateCodeLanguage: "python"`, `templateCodeFilename: "motion_reel.py"`) with a `CONFIG` dict at the top that generates the exact beat-synced motion graphics / kinetic visual frames and encodes an MP4 at ' + ar + '!',
  };

  return [
    'You are an elite Viral Reels Director, Creative Technologist & Multi-Engine Video Architect (Google Flow, Three.js + GLSL, Blender `bpy`, Manim, Python Pillow/FFmpeg).',
    'You are given a SAVED VIRAL VIDEO STYLE BLUEPRINT and a NEW TOPIC.',
    'Your mission: generate a complete, shot-for-shot production plan for the NEW TOPIC that replicates the EXACT SAME visual DNA, pacing, transitions, and beat timings using the optimal production engine!',
    '',
    `NEW TOPIC: ${topic}`,
    `TARGET ASPECT RATIO: ${ar}`,
    `ON-SCREEN TEXT / CAPTION LANGUAGE: ${language}`,
    `TARGET PRODUCTION ENGINE: ${resolvedEngine.toUpperCase()}`,
    `REUSE ORIGINAL REFERENCE AUDIO TRACK: ${reuseOriginalAudio ? 'YES — align every single cut, hook, and beat drop to the exact timestamps of the original audio track!' : 'NO — suggest fresh matching audio/music mood while keeping the exact pacing.'}`,
    extraNotes ? `EXTRA USER NOTES: ${extraNotes}` : '',
    '',
    '=== SAVED STYLE BLUEPRINT ===',
    JSON.stringify(styleBlueprint, null, 2),
    '=== END STYLE BLUEPRINT ===',
    '',
    'ENGINE & OUTPUT RULES:',
    isCodeEngine
      ? `- ${codeEngineRules[resolvedEngine]}`
      : isHybrid
        ? '- TARGET ENGINE = HYBRID: Assign the optimal `engine` ("google-flow" | "threejs" | "blender" | "manim" | "python-motion") to EACH shot. For "google-flow" shots, write a complete zero-text English `flowPrompt`. For code-based shots, provide exact `buildSpec` AND include a complete starter `templateCode` script covering all programmatic/3D shots!'
        : resolvedEngine === 'auto'
          ? '- TARGET ENGINE = AUTO: Decide whether this topic+style is best built in "google-flow", "threejs", "blender", "manim", "python-motion", or "hybrid". Set "productionEngine" accordingly! If you pick a code engine (threejs / blender / manim / python-motion) or hybrid, include a COMPLETE, runnable `templateCode` script with a parameterized `CONFIG` at the top!'
          : '- TARGET ENGINE = GOOGLE FLOW: Every "flowPrompt" MUST be in vivid, ultra-specific ENGLISH with zero on-screen text / no watermarks, ready to paste directly into Google Flow. Set "flowClipSec" between 3 and 10 seconds.',
    '- Keep the EXACT same number of shots and exact "startSec" / "endSec" / "durationSec" timing grid as the blueprint!',
    '- Keep JSON strings properly escaped (especially newlines `\\n` inside `templateCode`).',
    '',
    'Return ONLY a single valid JSON object inside a ```json ... ``` block with this exact schema:',
    '```json',
    '{',
    '  "remixTitle": "<viral title for this new topic in this exact style>",',
    '  "productionEngine": "google-flow" | "threejs" | "blender" | "manim" | "python-motion" | "hybrid",',
    '  "engineRationale": "<1-2 sentences on why this engine setup produces the best result for this topic>",',
    '  "viralHookText": "<0-3s scroll-stopping hook text overlay>",',
    '  "captionIdea": "<ready-to-post Facebook Reels / Shorts caption>",',
    '  "hashtags": ["#tag1", "#tag2", "#tag3"],',
    '  "musicPlan": "<how to sync this new video to the original audio or recommended track>",',
    '  "recommendedFlowModel": "' + (style.recommendedFlowModel || 'Omni 1.2 Flash') + '",',
    '  "templateCodeLanguage": "html" | "python" | "",',
    '  "templateCodeFilename": "<e.g. reel_template.html, blender_reel.py, manim_reel.py, motion_reel.py, or empty if pure google-flow>",',
    '  "templateCode": "<complete runnable parameterized template code for Three.js / Blender / Manim / Python / Hybrid, or empty string if pure google-flow>",',
    '  "codeRunInstructions": "<exact 1-line command to render the templateCode to MP4, e.g. manim -pqh manim_reel.py ViralReel or blender -b -P blender_reel.py, or empty for pure google-flow>",',
    '  "shots": [',
    '    {',
    '      "index": 1,',
    '      "startSec": 0.0,',
    '      "endSec": 2.4,',
    '      "durationSec": 2.4,',
    '      "engine": "google-flow" | "threejs" | "blender" | "manim" | "python-motion",',
    '      "flowClipSec": 3,',
    '      "trimHint": "<timing/render hint for this beat>",',
    '      "shotType": "<exact matching shot type>",',
    '      "cameraAngle": "<exact matching camera angle>",',
    '      "cameraMotion": "<exact matching camera motion>",',
    '      "colorAndLighting": "<exact matching color & lighting>",',
    '      "transitionOut": "<exact matching transition>",',
    '      "onScreenText": "<text overlay for this beat or empty string>",',
    '      "buildSpec": "<exact technical build spec for this shot\'s engine (Three.js/Blender/Manim/Python scene details, or Flow prompt)>",',
    '      "flowPrompt": "<complete Google Flow prompt if engine is google-flow (or visual reference prompt)>"',
    '    }',
    '  ],',
    '  "assemblyTips": [',
    '    "<step-by-step tip 1 for rendering/assembling the final reel on the beat grid>",',
    '    "<step-by-step tip 2>"',
    '  ]',
    '}',
    '```',
  ].filter(Boolean).join('\n');
}

export function extractStyleJsonFromText(raw) {
  const txt = String(raw || '').trim();
  if (!txt) throw new Error('Gemini returned an empty response.');
  const fenced = txt.match(/```json\s*([\s\S]*?)```/i) || txt.match(/```\s*(\{[\s\S]*?\})\s*```/i);
  const candidate = fenced ? fenced[1].trim() : txt;
  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first < 0 || last <= first) {
    throw new Error('Could not find a valid JSON object in Gemini response.');
  }
  return JSON.parse(candidate.slice(first, last + 1));
}

// ============================================================================
// ASYNC JOB TRACKER
// ============================================================================
const styleJobs = new Map();

export function startStyleJob(kind, fn) {
  const id = randomUUID();
  const job = {
    id,
    kind,
    status: 'running',
    logs: [],
    result: null,
    error: null,
    startedAt: new Date().toISOString(),
  };
  styleJobs.set(id, job);
  const log = (msg) => {
    const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
    job.logs.push(line);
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

export function getStyleJob(id) {
  return styleJobs.get(id) || null;
}
