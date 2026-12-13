import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GEMINI_TTS_URL, parseSampleRate, pcmToWav, wavDurationSeconds } from './explainer-service.mjs';
import { searchPublicArchiveImages } from './real-images-service.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const VAULT_FILE = path.join(HERE, 'notebook-videos-vault.json');

export const VIDEO_TEMPLATES = [
  {
    id: 'cinema-kinetics-4k',
    name: '4K Documentary Cinema Kinetics (Real Photos + Flow Clips + HUD)',
    badge: 'Flagship Style',
    engine: 'cinema-kinetics',
    isDefault: true,
    bestFor: 'Our Mt. Everest gold-standard documentary style: rapid-cut full-bleed 4K Ken Burns kinetics mixing real archival/public photos + Google Flow AI stills + 3–10s HD Flow video clips, 0.55s film crossfades, chapter title slams, and bold word-highlight HUD subtitles.',
    colabRuntime: 'L4 or T4 GPU',
    usesFlowClips: true,
    usesCinemaImages: true,
  },
  {
    id: 'threejs-editorial-4k',
    name: 'Three.js + GLSL 4K Editorial Documentary',
    badge: 'Default Style',
    engine: 'threejs',
    isDefault: true,
    bestFor: 'Math, science, history, & Veritasium/Quanta-grade explainers with custom GLSL shaders, archival plates, and dual-canvas 4K HUD.',
    colabRuntime: 'L4 or T4 GPU',
    usesFlowClips: false,
  },
  {
    id: 'threejs-archival-hybrid',
    name: 'Hybrid Real Archival Footage + 3D Three.js',
    badge: 'Default Style',
    engine: 'threejs',
    isDefault: true,
    bestFor: 'Space (NASA SDO/SVS), world history, and events where real public-domain video atlases blend with 3D CGI telemetry.',
    colabRuntime: 'L4 or T4 GPU',
    usesFlowClips: false,
  },
  {
    id: 'flow-hybrid-cinema',
    name: 'Flow AI Clips + Three.js / Blender 3D Hybrid',
    badge: 'New Hybrid',
    engine: 'hybrid',
    isDefault: false,
    bestFor: 'High-retention viral documentaries combining 4–8s Google Flow cinematic hero shots (people, drama, B-roll) with 3D Three.js/Blender maps & diagrams in Colab.',
    colabRuntime: 'L4 or T4 GPU',
    usesFlowClips: true,
  },
  {
    id: 'flow-to-blender-remake',
    name: 'Flow Video → Blender 4.2 High-Detail 3D Remake',
    badge: '3D Remake',
    engine: 'blender',
    isDefault: false,
    bestFor: 'Preserves the exact motion of Google Flow clips via Depth Anything V2 3D relief or MediaPipe 3D pose mocap, then re-renders in Blender Cycles with PBR micro-detail, volumetric lighting, and .blend export.',
    colabRuntime: 'T4 or L4 GPU',
    usesFlowClips: true,
  },
  {
    id: 'blender-cycles-3d',
    name: 'Blender Headless Python (bpy) 4K Cinema',
    badge: 'Blender 3D',
    engine: 'blender',
    isDefault: false,
    bestFor: 'Photorealistic architectural reconstructions, mechanical cutaways, ancient cities, and museum-lit 3D dioramas rendered via Cycles/EEVEE on Colab GPU.',
    colabRuntime: 'L4 or A100 GPU',
    usesFlowClips: false,
  },
  {
    id: 'blender-physics-sim',
    name: 'Blender Physics & Destruction Explainer',
    badge: 'Blender Physics',
    engine: 'blender',
    isDefault: false,
    bestFor: 'Volcanoes, bridge collapses, fluid/smoke dynamics, orbital mechanics, and domino-effect explainers scripted in Python bpy.',
    colabRuntime: 'L4 or A100 GPU',
    usesFlowClips: false,
  },
  {
    id: 'python-manim-quanta',
    name: 'Python Manim / Vector Math & Data Studio',
    badge: 'Python Manim',
    engine: 'manim',
    isDefault: false,
    bestFor: '3Blue1Brown-style animated equations, geometry proofs, algorithms, AI neural networks, and crisp data journalism charts.',
    colabRuntime: 'T4 or L4 GPU',
    usesFlowClips: false,
  },
  {
    id: 'geopolitics-warroom-3d',
    name: '3D Geopolitical Map & War-Room Dossier',
    badge: '3D Maps',
    engine: 'threejs',
    isDefault: false,
    bestFor: 'Johnny Harris / RealLifeLore-style 3D Natural Earth globes, animated borders, trade/conflict arcs, timelines, and live data cards.',
    colabRuntime: 'L4 or T4 GPU',
    usesFlowClips: false,
  },
  {
    id: 'threejs-character-movie',
    name: '3D Animated Multi-Voice Story Film',
    badge: 'Default Movie',
    engine: 'threejs',
    isDefault: true,
    bestFor: 'Fables, parables, and character-driven animated short films with articulated 3D rigs, multi-voice Gemini TTS, and word-synced lip-sync.',
    colabRuntime: 'T4 or L4 GPU',
    usesFlowClips: false,
  },
];

export const VOICE_OPTIONS = [
  { id: 'Charon', label: 'Charon — Deep, Resonant Documentary Narrator (Default)' },
  { id: 'Kore',   label: 'Kore — Clear, Warm Editorial Narrator' },
  { id: 'Puck',   label: 'Puck — Energetic, Curious Explainer' },
  { id: 'Fenrir', label: 'Fenrir — Dramatic, Authoritative Historian' },
  { id: 'Aoede',  label: 'Aoede — Expressive Storyteller' },
];

export function sanitizeSlug(raw, fallback = 'untitled-notebook') {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return s || fallback;
}

export function episodesRoot(root) {
  const dir = path.join(root, 'projects', 'notebook-videos', 'episodes');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function projectDir(root, id) {
  const slug = sanitizeSlug(id);
  const dir = path.join(episodesRoot(root), slug);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, 'utf-8');
  fs.renameSync(tmp, filePath);
}

// ============================================================================
// ONE-TIME LOCAL CREDENTIALS VAULT (YouTube Channels + Facebook Pages + Drive)
// ============================================================================
export function readVault() {
  const base = {
    driveRootFolder: 'NotebookVideos4K',
    defaultResolution: '4K',
    defaultVoice: 'Charon',
    youtubeChannels: [],
    facebookPages: [],
  };
  if (!fs.existsSync(VAULT_FILE)) return base;
  try {
    const raw = JSON.parse(fs.readFileSync(VAULT_FILE, 'utf-8'));
    return {
      ...base,
      ...raw,
      youtubeChannels: Array.isArray(raw.youtubeChannels) ? raw.youtubeChannels : [],
      facebookPages: Array.isArray(raw.facebookPages) ? raw.facebookPages : [],
    };
  } catch {
    return base;
  }
}

export function maskSecret(s) {
  const str = String(s || '').trim();
  if (!str) return '';
  if (str.length <= 8) return '••••••••';
  return `••••••${str.slice(-4)}`;
}

export function getPublicVault() {
  const v = readVault();
  return {
    driveRootFolder: v.driveRootFolder,
    defaultResolution: v.defaultResolution,
    defaultVoice: v.defaultVoice,
    youtubeChannels: v.youtubeChannels.map(ch => ({
      id: ch.id,
      name: ch.name,
      categoryId: ch.categoryId || '27',
      defaultPrivacy: ch.defaultPrivacy || 'private',
      driveTokenDir: ch.driveTokenDir || 'TheSun4K',
      hasClientSecret: Boolean(ch.clientSecretJson && String(ch.clientSecretJson).trim()),
      clientSecretPreview: maskSecret(ch.clientSecretJson),
    })),
    facebookPages: v.facebookPages.map(pg => ({
      id: pg.id,
      name: pg.name,
      pageId: pg.pageId,
      profileKey: pg.profileKey || pg.id,
      maxHeight: Number(pg.maxHeight) || 1080,
      hasToken: Boolean(pg.accessToken && String(pg.accessToken).trim()),
      tokenPreview: maskSecret(pg.accessToken),
    })),
  };
}

export function saveVaultSettings(patch) {
  const cur = readVault();
  if (typeof patch.driveRootFolder === 'string' && patch.driveRootFolder.trim()) {
    cur.driveRootFolder = patch.driveRootFolder.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  }
  if (patch.defaultResolution === '4K' || patch.defaultResolution === '1080p') {
    cur.defaultResolution = patch.defaultResolution;
  }
  if (typeof patch.defaultVoice === 'string' && patch.defaultVoice.trim()) {
    cur.defaultVoice = patch.defaultVoice.trim();
  }
  writeAtomic(VAULT_FILE, JSON.stringify(cur, null, 2));
  return getPublicVault();
}

export function upsertYouTubeChannel(entry) {
  const cur = readVault();
  const id = sanitizeSlug(entry.id || entry.name, `yt-${Date.now()}`);
  const idx = cur.youtubeChannels.findIndex(c => c.id === id);
  const existing = idx >= 0 ? cur.youtubeChannels[idx] : {};
  const next = {
    id,
    name: String(entry.name || id).trim(),
    categoryId: String(entry.categoryId || existing.categoryId || '27'),
    defaultPrivacy: ['private', 'unlisted', 'public'].includes(entry.defaultPrivacy) ? entry.defaultPrivacy : (existing.defaultPrivacy || 'private'),
    driveTokenDir: String(entry.driveTokenDir || existing.driveTokenDir || 'TheSun4K').trim(),
    clientSecretJson: entry.clientSecretJson && String(entry.clientSecretJson).trim()
      ? String(entry.clientSecretJson).trim()
      : (existing.clientSecretJson || ''),
  };
  if (idx >= 0) cur.youtubeChannels[idx] = next;
  else cur.youtubeChannels.push(next);
  writeAtomic(VAULT_FILE, JSON.stringify(cur, null, 2));
  return getPublicVault();
}

export function deleteYouTubeChannel(id) {
  const cur = readVault();
  cur.youtubeChannels = cur.youtubeChannels.filter(c => c.id !== id);
  writeAtomic(VAULT_FILE, JSON.stringify(cur, null, 2));
  return getPublicVault();
}

export function upsertFacebookPage(entry) {
  const cur = readVault();
  const id = sanitizeSlug(entry.id || entry.name, `fb-${Date.now()}`);
  const idx = cur.facebookPages.findIndex(p => p.id === id);
  const existing = idx >= 0 ? cur.facebookPages[idx] : {};
  const next = {
    id,
    name: String(entry.name || id).trim(),
    pageId: String(entry.pageId || existing.pageId || '').trim(),
    profileKey: sanitizeSlug(entry.profileKey || existing.profileKey || id, id),
    maxHeight: Number(entry.maxHeight) === 2160 ? 2160 : 1080,
    accessToken: entry.accessToken && String(entry.accessToken).trim()
      ? String(entry.accessToken).trim()
      : (existing.accessToken || ''),
  };
  if (!next.pageId) throw new Error('Facebook Page ID is required.');
  if (idx >= 0) cur.facebookPages[idx] = next;
  else cur.facebookPages.push(next);
  writeAtomic(VAULT_FILE, JSON.stringify(cur, null, 2));
  return getPublicVault();
}

export function deleteFacebookPage(id) {
  const cur = readVault();
  cur.facebookPages = cur.facebookPages.filter(p => p.id !== id);
  writeAtomic(VAULT_FILE, JSON.stringify(cur, null, 2));
  return getPublicVault();
}

// ============================================================================
// PROJECT CRUD
// ============================================================================
export function listNotebookProjects(root) {
  const base = episodesRoot(root);
  const entries = fs.readdirSync(base, { withFileTypes: true }).filter(d => d.isDirectory());
  const out = [];
  for (const d of entries) {
    const p = path.join(base, d.name, 'project.json');
    if (!fs.existsSync(p)) continue;
    try {
      const proj = JSON.parse(fs.readFileSync(p, 'utf-8'));
      out.push(proj);
    } catch { /* ignore corrupt */ }
  }
  return out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

export function loadNotebookProject(root, id) {
  const dir = projectDir(root, id);
  const p = path.join(dir, 'project.json');
  if (!fs.existsSync(p)) return null;
  const proj = JSON.parse(fs.readFileSync(p, 'utf-8'));
  // Refresh live file status
  const clipsDir = path.join(dir, 'flow_clips');
  const existingClips = fs.existsSync(clipsDir)
    ? fs.readdirSync(clipsDir).filter(f => /\.(mp4|mov|webm)$/i.test(f))
    : [];
  const imagesDir = path.join(dir, 'flow_images');
  const existingImages = fs.existsSync(imagesDir)
    ? fs.readdirSync(imagesDir).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f))
    : [];
  const imagesZipName = `${proj.id}_images.zip`;
  const imagesZipPath = path.join(dir, imagesZipName);
  const mp3Path = path.join(dir, `${proj.id}-narration.mp3`);
  const tsPath = path.join(dir, `${proj.id}-word-timestamps.json`);
  const nbPath = path.join(dir, `${proj.id}_4K_Colab.ipynb`);
  const ytNbPath = path.join(dir, `Upload_to_YouTube_${proj.id}.ipynb`);
  const fbNbPath = path.join(dir, `Upload_to_Facebook_${proj.id}.ipynb`);
  proj.assets = {
    hasNarration: fs.existsSync(mp3Path),
    narrationSizeMb: fs.existsSync(mp3Path) ? +(fs.statSync(mp3Path).size / 1e6).toFixed(2) : 0,
    hasTimestamps: fs.existsSync(tsPath),
    hasMainNotebook: fs.existsSync(nbPath),
    mainNotebookFile: path.basename(nbPath),
    hasYouTubeUploader: fs.existsSync(ytNbPath),
    youtubeUploaderFile: path.basename(ytNbPath),
    hasFacebookUploader: fs.existsSync(fbNbPath),
    facebookUploaderFile: path.basename(fbNbPath),
    flowClipFiles: existingClips,
    cinemaImageFiles: existingImages,
    hasImagesZip: fs.existsSync(imagesZipPath),
    imagesZipFile: imagesZipName,
    imagesZipSizeMb: fs.existsSync(imagesZipPath) ? +(fs.statSync(imagesZipPath).size / 1e6).toFixed(2) : 0,
    projectDir: dir,
  };
  return proj;
}

export function saveNotebookProject(root, input) {
  const vault = readVault();
  const id = sanitizeSlug(input.id || input.topic || input.title, `nb-${Date.now()}`);
  const dir = projectDir(root, id);
  const existing = loadNotebookProject(root, id) || {};
  const now = new Date().toISOString();
  const rawMode = input.imageSourceMode ?? existing.imageSourceMode ?? 'mix';
  const imageSourceMode = ['mix', 'real-only', 'flow-only'].includes(rawMode) ? rawMode : 'mix';
  const realImageCount = Math.max(0, Math.min(40, Number(input.realImageCount ?? existing.realImageCount ?? (imageSourceMode === 'flow-only' ? 0 : 14))));
  const flowImageCount = Math.max(0, Math.min(40, Number(input.flowImageCount ?? existing.flowImageCount ?? (imageSourceMode === 'real-only' ? 0 : 10))));
  const normalizeCinemaImages = (arr) => arr.map((img, i) => ({
    id: String(img?.id || `img_${String(i + 1).padStart(2, '0')}`).replace(/[^a-zA-Z0-9_-]/g, '_'),
    chapter: Math.max(1, Number(img?.chapter) || 1),
    source: img?.source === 'flow' ? 'flow' : 'real',
    motion: String(img?.motion || ['zoom-in', 'pan-right', 'zoom-out', 'pan-left', 'tilt-up', 'drift-zoom', 'punch-in', 'archival-zoom'][i % 8]),
    searchQuery: String(img?.searchQuery || '').trim(),
    fallbackQuery: String(img?.fallbackQuery || '').trim(),
    prompt: String(img?.prompt || '').trim(),
    badge: String(img?.badge || '').trim(),
    selectedUrl: String(img?.selectedUrl || '').trim(),
    attribution: String(img?.attribution || '').trim(),
  }));
  const proj = {
    id,
    topic: String(input.topic ?? existing.topic ?? '').trim(),
    title: String(input.title ?? existing.title ?? input.topic ?? 'Untitled Documentary').trim(),
    desiredMinutes: Math.max(1, Math.min(45, Number(input.desiredMinutes ?? existing.desiredMinutes ?? 12))),
    templateId: VIDEO_TEMPLATES.some(t => t.id === input.templateId) ? input.templateId : (existing.templateId || 'cinema-kinetics-4k'),
    hybridEngine: ['threejs', 'blender'].includes(input.hybridEngine) ? input.hybridEngine : (existing.hybridEngine || 'threejs'),
    resolution: input.resolution === '1080p' ? '1080p' : (input.resolution === '4K' ? '4K' : (existing.resolution || vault.defaultResolution || '4K')),
    language: ['en', 'ne'].includes(input.language) ? input.language : (existing.language || 'en'),
    voice: String(input.voice || existing.voice || vault.defaultVoice || 'Charon'),
    captions: input.captions !== undefined ? Boolean(input.captions) : (existing.captions ?? true),
    useArchivalMedia: input.useArchivalMedia !== undefined ? Boolean(input.useArchivalMedia) : (existing.useArchivalMedia ?? true),
    imageSourceMode,
    realImageCount,
    flowImageCount,
    driveFolder: String(input.driveFolder || existing.driveFolder || `${id.replace(/-/g, '_')}_4K`).replace(/[^a-zA-Z0-9_-]/g, ''),
    youtubeChannelId: String(input.youtubeChannelId ?? existing.youtubeChannelId ?? (vault.youtubeChannels[0]?.id || '')),
    facebookPageId: String(input.facebookPageId ?? existing.facebookPageId ?? (vault.facebookPages[0]?.id || '')),
    notes: String(input.notes ?? existing.notes ?? ''),
    selectedReferences: Array.isArray(input.selectedReferences)
      ? input.selectedReferences.map(String).filter(Boolean)
      : (Array.isArray(existing.selectedReferences) ? existing.selectedReferences : ['ref-mt-everest-4k-cinema-kinetics', 'skill-colab-4k-documentary']),
    customReferences: Array.isArray(input.customReferences)
      ? input.customReferences.map((r, i) => ({
          id: String(r?.id || `cref_${i + 1}`),
          label: String(r?.label || `Reference ${i + 1}`).trim(),
          value: String(r?.value || '').trim(),
          enabled: r?.enabled !== false,
        })).filter(r => r.label || r.value)
      : (Array.isArray(existing.customReferences) ? existing.customReferences : []),
    includeFlowClips: input.includeFlowClips !== undefined ? Boolean(input.includeFlowClips) : (existing.includeFlowClips ?? true),
    flowClipCount: Math.max(0, Math.min(12, Number(input.flowClipCount ?? existing.flowClipCount ?? 4))),
    scriptEngine: ['gemini-browser', 'claude-browser'].includes(input.scriptEngine) ? input.scriptEngine : (existing.scriptEngine || 'gemini-browser'),
    builderEngine: ['hybrid', 'claude-browser', 'gemini-browser'].includes(input.builderEngine) ? input.builderEngine : (existing.builderEngine || 'hybrid'),
    claudeAdvice: input.claudeAdvice !== undefined ? input.claudeAdvice : (existing.claudeAdvice || null),
    chapters: Array.isArray(input.chapters) ? input.chapters : (existing.chapters || []),
    flowClips: Array.isArray(input.flowClips) ? input.flowClips : (existing.flowClips || []),
    cinemaImages: Array.isArray(input.cinemaImages)
      ? normalizeCinemaImages(input.cinemaImages)
      : (Array.isArray(existing.cinemaImages) ? normalizeCinemaImages(existing.cinemaImages) : []),
    archivalQueries: Array.isArray(input.archivalQueries) ? input.archivalQueries : (existing.archivalQueries || []),
    geminiVisualCode: typeof input.geminiVisualCode === 'string' ? input.geminiVisualCode : (existing.geminiVisualCode || ''),
    bespokeSceneCode: typeof input.bespokeSceneCode === 'string' ? input.bespokeSceneCode : (existing.bespokeSceneCode || ''),
    claudeSessionUrl: typeof input.claudeSessionUrl === 'string' ? input.claudeSessionUrl : (existing.claudeSessionUrl || ''),
    geminiSessionUrl: typeof input.geminiSessionUrl === 'string' ? input.geminiSessionUrl : (existing.geminiSessionUrl || ''),
    driveSync: input.driveSync !== undefined ? input.driveSync : (existing.driveSync || null),
    createdAt: existing.createdAt || now,
    updatedAt: now,
  };
  writeAtomic(path.join(dir, 'project.json'), JSON.stringify(proj, null, 2));
  return loadNotebookProject(root, id);
}

export function deleteNotebookProject(root, id) {
  const dir = projectDir(root, id);
  fs.rmSync(dir, { recursive: true, force: true });
  return { deleted: id };
}

// ============================================================================
// SELECTIVE REFERENCE LIBRARY (Auto-Discover Proven 4K Notebooks & Playbooks)
// ============================================================================
function walkIpynbFiles(dir, out = [], maxDepth = 3, depth = 0) {
  if (depth > maxDepth || !fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name.startsWith('.')) continue;
      walkIpynbFiles(full, out, maxDepth, depth + 1);
    } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.ipynb') && !/^upload_to_/i.test(ent.name)) {
      out.push(full);
    }
  }
  return out;
}

function summarizeIpynbQuick(filePath) {
  try {
    const nb = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    const cells = Array.isArray(nb.cells) ? nb.cells : [];
    const headers = [];
    for (const c of cells) {
      const src = Array.isArray(c.source) ? c.source.join('') : String(c.source || '');
      const firstLine = src.split('\n').map(l => l.trim()).find(l => l && (l.startsWith('#') || l.startsWith('##')));
      if (firstLine) headers.push(firstLine.replace(/^#+\s*/, '').slice(0, 72));
      if (headers.length >= 4) break;
    }
    return { cells: cells.length, summary: headers.join(' · ') || `${cells.length} cells` };
  } catch {
    return { cells: 0, summary: 'Colab notebook' };
  }
}

export function listReferenceSources(root) {
  const refs = [];
  const seenNames = new Set();

  // 0. Flagship Gold-Standard Cinema Kinetics Reference (Mt. Everest 4K Cinema Kinetics)
  const everestRefPath = path.join(episodesRoot(root), 'mt-everest', 'Mt_Everest_4K_Cinema_Kinetics.ipynb');
  if (fs.existsSync(everestRefPath)) {
    seenNames.add('mt_everest_4k_cinema_kinetics.ipynb');
    const info = summarizeIpynbQuick(everestRefPath);
    refs.push({
      id: 'ref-mt-everest-4k-cinema-kinetics',
      name: '★ Mt. Everest 4K Cinema Kinetics (Flagship Reference)',
      kind: 'ipynb',
      source: 'Flagship Reference',
      path: everestRefPath,
      sizeKb: Math.round(fs.statSync(everestRefPath).size / 1024),
      cells: info.cells,
      summary: 'Gold-standard 4K documentary: rapid-cut full-bleed Ken Burns stills + 24fps HD Flow clips + 0.55s crossfades + title slams + bold word-highlight HUD subtitles',
    });
  }

  // 1. Flagship Colab 4K Documentary engineering playbook (SKILL.md)
  const skillPath = path.join(root, '.agents', 'skills', 'colab-4k-documentary', 'SKILL.md');
  if (fs.existsSync(skillPath)) {
    refs.push({
      id: 'skill-colab-4k-documentary',
      name: '4K Documentary Playbook (SKILL.md)',
      kind: 'skill',
      source: 'Workspace Skill',
      path: skillPath,
      sizeKb: Math.round(fs.statSync(skillPath).size / 1024),
      cells: 0,
      summary: 'Proven Three.js + GLSL, NVIDIA EGL, BT.709 NVENC, dual-canvas HUD, and sidechain audio checklist',
    });
  }

  // 2. Proven notebooks in projects/colab-4k-documentary/
  const colabRoot = path.join(root, 'projects', 'colab-4k-documentary');
  for (const fp of walkIpynbFiles(colabRoot, [], 2)) {
    const base = path.basename(fp);
    const key = base.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    const info = summarizeIpynbQuick(fp);
    refs.push({
      id: 'ref-' + sanitizeSlug(base.replace(/\.ipynb$/i, '')),
      name: base.replace(/\.ipynb$/i, '').replace(/_/g, ' '),
      kind: 'ipynb',
      source: 'colab-4k-documentary',
      path: fp,
      sizeKb: Math.round(fs.statSync(fp).size / 1024),
      cells: info.cells,
      summary: info.summary,
    });
  }

  // 3. Proven 4K notebooks in user's Downloads folder (e.g. Riemann Proof 4K, The Sun 4K)
  const dlDir = path.join(os.homedir(), 'Downloads');
  if (fs.existsSync(dlDir)) {
    for (const ent of fs.readdirSync(dlDir, { withFileTypes: true })) {
      if (!ent.isFile() || !ent.name.toLowerCase().endsWith('.ipynb')) continue;
      if (/^upload_to_/i.test(ent.name)) continue;
      if (!/(4k|documentary|cinematic|solar|sun|riemann|pythagorean|threejs)/i.test(ent.name)) continue;
      const key = ent.name.toLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);
      const fp = path.join(dlDir, ent.name);
      const info = summarizeIpynbQuick(fp);
      refs.push({
        id: 'dl-' + sanitizeSlug(ent.name.replace(/\.ipynb$/i, '')),
        name: ent.name.replace(/\.ipynb$/i, '').replace(/_/g, ' '),
        kind: 'ipynb',
        source: 'Downloads',
        path: fp,
        sizeKb: Math.round(fs.statSync(fp).size / 1024),
        cells: info.cells,
        summary: info.summary,
      });
    }
  }

  // 4. Previously built Notebook Videos episodes
  const epDir = episodesRoot(root);
  for (const fp of walkIpynbFiles(epDir, [], 2)) {
    const base = path.basename(fp);
    if (!base.endsWith('_4K_Colab.ipynb') && !base.endsWith('_Cinema_Kinetics.ipynb')) continue;
    const key = base.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    const info = summarizeIpynbQuick(fp);
    refs.push({
      id: 'ep-' + sanitizeSlug(base.replace(/\.ipynb$/i, '')),
      name: base.replace(/\.ipynb$/i, '').replace(/_/g, ' '),
      kind: 'ipynb',
      source: 'Notebook Videos Episode',
      path: fp,
      sizeKb: Math.round(fs.statSync(fp).size / 1024),
      cells: info.cells,
      summary: info.summary,
    });
  }

  return refs;
}

export function extractReferenceDigest(filePath, maxChars = 3600) {
  if (!filePath || !fs.existsSync(filePath)) return '';
  const ext = path.extname(filePath).toLowerCase();
  if (ext !== '.ipynb') {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return raw.slice(0, maxChars).trim();
  }
  try {
    const nb = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    const cells = Array.isArray(nb.cells) ? nb.cells : [];
    const parts = [];
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const src = (Array.isArray(c.source) ? c.source.join('') : String(c.source || '')).trim();
      if (!src) continue;
      const lines = src.split('\n');
      const title = lines.find(l => l.trim().startsWith('#')) || `Cell ${i + 1} (${c.cell_type})`;
      // Keep richer snippet for scene/engine/HUD/shader cells
      const isKeyCell = /(three|shader|glsl|hud|scene|chapter|canvas|blender|manim|flow|atlas|score)/i.test(src.slice(0, 600));
      const snippet = lines.slice(0, isKeyCell ? 26 : 10).join('\n');
      parts.push(`[Cell ${i + 1}: ${title.trim().slice(0, 90)}]\n${snippet}`);
    }
    return parts.join('\n---\n').slice(0, maxChars).trim();
  } catch {
    return '';
  }
}

export function buildSelectedReferencesBlock(root, proj) {
  const catalog = listReferenceSources(root);
  const selectedIds = Array.isArray(proj?.selectedReferences) ? proj.selectedReferences : [];
  const customRefs = Array.isArray(proj?.customReferences) ? proj.customReferences.filter(r => r && r.enabled !== false && (r.label || r.value)) : [];
  const blocks = [];
  const perRefBudget = Math.max(1200, Math.floor(9000 / Math.max(1, selectedIds.length + customRefs.length)));

  for (const id of selectedIds) {
    const hit = catalog.find(r => r.id === id);
    if (!hit) continue;
    const digest = extractReferenceDigest(hit.path, perRefBudget);
    if (digest) {
      blocks.push(`### REFERENCE: ${hit.name} (${hit.source})\n${digest}`);
    }
  }
  for (const cr of customRefs) {
    const val = String(cr.value || '').trim();
    if (!val) continue;
    const isFile = !/^https?:\/\//i.test(val) && val.length < 260 && fs.existsSync(val);
    const body = isFile ? extractReferenceDigest(val, perRefBudget) : val.slice(0, perRefBudget);
    if (body) {
      blocks.push(`### CUSTOM REFERENCE: ${cr.label || 'Custom Note'}\n${body}`);
    }
  }
  if (!blocks.length) return '';
  return [
    '=== SELECTED REFERENCE NOTEBOOKS & STYLE BLUEPRINTS (MATCH THIS QUALITY & ARCHITECTURE) ===',
    blocks.join('\n\n'),
    '=== END SELECTED REFERENCES ===',
  ].join('\n');
}

// ============================================================================
// JSON & BESPOKE CODE EXTRACTION HELPERS FOR BROWSER AI RESPONSES
// ============================================================================
export function extractJsonFromText(raw) {
  const txt = String(raw || '').trim();
  const fenced = txt.match(/```json\s*([\s\S]*?)```/i) || txt.match(/```\s*(\{[\s\S]*?\})\s*```/i);
  const candidate = fenced ? fenced[1].trim() : txt;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) {
    throw new Error('AI response did not contain a valid JSON object.');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}

export function extractBespokeJsFromText(raw) {
  const txt = String(raw || '');
  const matches = [...txt.matchAll(/```(?:javascript|js)\s*([\s\S]*?)```/gi)]
    .map(m => (m[1] || '').trim())
    .filter(c => c.length >= 40)
    .sort((a, b) => b.length - a.length);
  for (const code of matches) {
    try {
      // Verify valid JS syntax before embedding into Colab notebook
      // eslint-disable-next-line no-new-func
      new Function(code);
      return code;
    } catch { /* try next candidate */ }
  }
  return '';
}

// ============================================================================
// 1. CLAUDE / GEMINI BROWSER: STRATEGIC PATH ADVISOR (WITH REFERENCES + FLOW CLIPS)
// ============================================================================
export function buildClaudeAdvicePrompt(proj, root = '') {
  const catalog = VIDEO_TEMPLATES.map(t => `- "${t.id}": ${t.name} (${t.bestFor})`).join('\n');
  const refBlock = root ? buildSelectedReferencesBlock(root, proj) : '';
  const wantFlow = proj.includeFlowClips !== false;
  const clipTarget = wantFlow ? Math.max(2, Math.min(12, Number(proj.flowClipCount) || 4)) : 0;
  const isNe = proj.language === 'ne';
  return [
    'You are a Veritasium / Quanta Magazine / Johnny Harris executive documentary producer advising on the BEST production path for a viral 4K Google Colab documentary.',
    isNe ? 'OUTPUT LANGUAGE: Nepali (नेपाली, Devanagari script) for suggestedTitle, viralHook, chapterOutline titles, and thumbnailConcept text — keep JSON keys, template ids, and Google Flow video prompts in ENGLISH for best AI video quality.' : '',
    '',
    `TOPIC: ${proj.topic}`,
    `LANGUAGE: ${isNe ? 'Nepali (नेपाली)' : 'English'}`,
    `DESIRED LENGTH: ${proj.desiredMinutes} minutes`,
    `INTEGRATE GOOGLE FLOW AI VIDEO CLIPS (3–10s): ${wantFlow ? `YES — plan ${clipTarget} strategic 3–10 second AI cutaway clips in the most impactful visual moments` : 'NO'}`,
    `EXTRA NOTES: ${proj.notes || '(none)'}`,
    '',
    refBlock,
    '',
    'AVAILABLE VIDEO GENERATION PATHS:',
    catalog,
    '',
    'Recommend the SINGLE BEST path (or "flow-hybrid-cinema" if short 3–10s Google Flow cinematic AI video clips blended with bespoke Three.js/GLSL or Blender 3D scenes will maximize retention).',
    'Return ONLY valid JSON (no markdown commentary outside the JSON block) with this exact schema:',
    '{',
    '  "recommendedTemplate": "<one of the template ids above>",',
    '  "hybridEngine": "threejs" | "blender",',
    '  "suggestedTitle": "<high-CTR viral documentary title>",',
    '  "viralHook": "<2-sentence opening 20-second visual + narrative hook>",',
    '  "whyThisPath": "<concise explanation of why this engine/path beats alternatives for this topic>",',
    '  "thumbnailConcept": "<bold high-CTR thumbnail composition & 3-5 word text>",',
    '  "suggestedFlowClips": [',
    '    { "id": "clip_01", "chapter": 1, "startOffsetSec": 8, "durationSec": 6, "placement": "full-bleed" | "split-left" | "pip-left" | "background-blend", "purpose": "...", "prompt": "<detailed 16:9 Google Flow video prompt, zero on-screen text>" }',
    '  ],',
    '  "chapterOutline": [',
    '    { "chapter": 1, "title": "1. Cold Open: ...", "visualIdea": "..." }',
    '  ]',
    '}',
  ].filter(Boolean).join('\n');
}

// ============================================================================
// 2. GEMINI / CLAUDE BROWSER: RESEARCHED SCRIPT + CHAPTERS + 3–10s FLOW CLIPS PLANNER
// ============================================================================
export function buildGeminiPlanPrompt(proj, root = '') {
  const tpl = VIDEO_TEMPLATES.find(t => t.id === proj.templateId) || VIDEO_TEMPLATES[0];
  const targetWords = Math.round(proj.desiredMinutes * 150);
  const numChapters = Math.max(4, Math.min(10, Math.round(proj.desiredMinutes / 1.65)));
  const wordsPerChapter = Math.round(targetWords / numChapters);
  const includeFlow = proj.includeFlowClips !== false || tpl.usesFlowClips || proj.templateId === 'flow-hybrid-cinema';
  const clipTarget = includeFlow ? Math.max(2, Math.min(12, Number(proj.flowClipCount) || 4)) : 0;
  const isCinemaKinetics = tpl.engine === 'cinema-kinetics' || proj.templateId === 'cinema-kinetics-4k';
  const imgMode = proj.imageSourceMode || 'mix';
  const realTarget = isCinemaKinetics ? (imgMode === 'flow-only' ? 0 : Math.max(0, Number(proj.realImageCount ?? 14))) : 0;
  const flowImgTarget = isCinemaKinetics ? (imgMode === 'real-only' ? 0 : Math.max(0, Number(proj.flowImageCount ?? 10))) : 0;
  const totalImgTarget = realTarget + flowImgTarget;
  const refBlock = root ? buildSelectedReferencesBlock(root, proj) : '';
  const isNe = proj.language === 'ne';

  const cinemaImageInstructions = isCinemaKinetics && totalImgTarget > 0
    ? [
        `DOCUMENTARY STILLS MIX (CINEMA KINETICS 4K — Mt. Everest Gold Standard):`,
        `- Plan EXACTLY ${totalImgTarget} full-bleed 16:9 documentary stills in "cinemaImages" distributed evenly across all ${numChapters} chapters:`,
        `  * ${realTarget} stills with "source": "real" — REAL archival / Wikimedia Commons / Wikipedia / Openverse documentary photographs. For each real still, provide a crisp, factual English "searchQuery" (e.g. "Mount Everest summit aerial photo", "Edmund Hillary Tenzing Norgay 1953") AND a broader "fallbackQuery" so real photos are always found, PLUS a backup "prompt" in case the user swaps it to AI.`,
        `  * ${flowImgTarget} stills with "source": "flow" — ultra-realistic 16:9 IMAX documentary photography prompts for Google Flow AI (for dramatic moments, cross-sections, or historical recreations where real photos don't exist; ZERO on-screen text, ZERO watermarks).`,
        `- Prefer "source": "real" for real places, landmarks, historical people, nature, wildlife, science labs, and archival events!`,
        `- Assign each still a varied kinetic camera "motion" from: "zoom-in", "zoom-out", "pan-right", "pan-left", "tilt-up", "drift-zoom", "punch-in", "archival-zoom" (use "archival-zoom" for historical photos).`,
        `- Optionally add a short uppercase fact/location "badge" (e.g. "SOUTH COL · 7,906 m") on ~30% of stills for documentary authority.`,
      ].join('\n')
    : '';

  return [
    'You are the lead documentary writer, historian/scientist, and technical director for a native 4K Google Colab documentary.',
    'STRICT FACTUAL ACCURACY: Every date, statistic, name, and event MUST be historically/scientifically verified. Never fabricate quotes or numbers.',
    isNe ? 'STRICT NEPALI LANGUAGE RULE: Write title, description, chapter titles, keyMetric, and EVERY chapter spoken "text" in natural, engaging, broadcast-grade Nepali (Devanagari script — नेपाली). Keep JSON keys, "directive", "visualPlan", "archivalQueries", "searchQuery", "fallbackQuery", and Google Flow video/image "prompt" fields in ENGLISH so 3D code, real-photo search, and AI generation stay razor-accurate.' : '',
    'STRICT GEMINI TTS RULES:',
    '- Put NO [brackets] anywhere inside chapter text (delivery directive goes in its own "directive" field).',
    '- NEVER use "hushed" or "whisper" in directives; use clear, full-voice resonant documentary cues.',
    '',
    `TOPIC: ${proj.topic}`,
    `LANGUAGE: ${isNe ? 'Nepali (नेपाली)' : 'English'}`,
    `WORKING TITLE: ${proj.title}`,
    `VIDEO STYLE: ${tpl.name} (${tpl.id}) — Engine: ${tpl.engine === 'hybrid' ? `Google Flow Clips + ${proj.hybridEngine}` : tpl.engine}`,
    `TARGET LENGTH: ${proj.desiredMinutes} minutes (~${targetWords} spoken words total across ${numChapters} chapters, ~${wordsPerChapter} words per chapter).`,
    includeFlow
      ? `GOOGLE FLOW AI VIDEO CLIPS: Plan ${clipTarget} short 3–10 second cinematic AI video clips placed at the exact most dramatic/illustrative moments across chapters (use placement "full-bleed", "split-left", "pip-left", or "background-blend", with exact "startOffsetSec" and "durationSec" between 3 and 10).`
      : 'GOOGLE FLOW AI VIDEO CLIPS: Disabled for this project (return empty flowClips array).',
    cinemaImageInstructions,
    proj.claudeAdvice ? `CREATIVE DIRECTION TO HONOR: ${proj.claudeAdvice.whyThisPath} | Hook: ${proj.claudeAdvice.viralHook}` : '',
    `USER NOTES: ${proj.notes || '(none)'}`,
    '',
    refBlock,
    '',
    'Return ONLY valid JSON with this exact schema:',
    '{',
    '  "title": "<compelling viral documentary title>",',
    '  "description": "<YouTube/Facebook description paragraph>",',
    '  "tags": ["tag1", "tag2", "..."],',
    '  "archivalQueries": ["<Wikimedia Commons / NASA public-domain photo or video search query 1>", "..."],',
    includeFlow
      ? '  "flowClips": [ { "id": "clip_01", "chapter": 1, "startOffsetSec": 10, "durationSec": 6, "placement": "full-bleed" | "split-left" | "pip-left" | "background-blend", "purpose": "<why this AI video elevates this exact moment>", "prompt": "<cinematic 16:9 Google Flow prompt, rich lighting & camera motion, zero on-screen text>" } ],'
      : '  "flowClips": [],',
    isCinemaKinetics
      ? '  "cinemaImages": [ { "id": "img_01", "chapter": 1, "source": "real" | "flow", "motion": "zoom-in" | "zoom-out" | "pan-right" | "pan-left" | "tilt-up" | "drift-zoom" | "punch-in" | "archival-zoom", "searchQuery": "<factual Wikimedia/Wikipedia/Openverse photo search query>", "fallbackQuery": "<broader backup real-photo query>", "prompt": "<ultra-realistic 16:9 IMAX documentary still prompt for Google Flow, zero text>", "badge": "<optional short uppercase location/fact callout or empty string>" } ],'
      : '',
    '  "chapters": [',
    '    {',
    '      "chapter": 1,',
    '      "title": "1. Cold Open: ...",',
    '      "directive": "clear, resonant, authoritative documentary narrator at a steady gripping pace, full natural voice",',
    '      "visualPlan": "<exact bespoke visual plan + camera motion + data callouts for this chapter>",',
    '      "keyMetric": "<short bold HUD data headline for this chapter>",',
    '      "text": "<~' + wordsPerChapter + ' words of crisp, vivid, zero-fluff narration with NO bracket tags>"',
    '    }',
    '  ]',
    '}',
  ].filter(Boolean).join('\n');
}

// ============================================================================
// 3. GEMINI TTS NARRATION + EXACT WORD TIMESTAMPS + CLEAN SRT
// ============================================================================
function fmtSrt(sec) {
  const ms = Math.round(Math.max(0, sec) * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
}

export async function generateProjectNarration(root, id, log = console.log) {
  const proj = loadNotebookProject(root, id);
  if (!proj || !proj.chapters.length) throw new Error('Generate or enter chapters first before synthesizing narration.');
  const dir = projectDir(root, id);
  const chDir = path.join(dir, 'chapters_audio');
  fs.mkdirSync(chDir, { recursive: true });

  const results = [];
  for (const ch of proj.chapters) {
    const num = Number(ch.chapter) || (results.length + 1);
    const wavPath = path.join(chDir, `ch_${String(num).padStart(2, '0')}.wav`);
    const tsPath = path.join(chDir, `ch_${String(num).padStart(2, '0')}.json`);
    const cleanText = String(ch.text || '').replace(/\[[^\]]+\]/g, ' ').replace(/\s+/g, ' ').trim();
    const safeDir = String(ch.directive || 'clear, resonant documentary narrator at a steady natural pace, full voice')
      .replace(/hushed|whisper\w*/gi, 'calm');

    if (fs.existsSync(wavPath) && fs.existsSync(tsPath) && fs.statSync(wavPath).size > 16000) {
      const cached = JSON.parse(fs.readFileSync(tsPath, 'utf-8'));
      log(`[CACHE] Chapter ${num} (${cached.duration.toFixed(1)}s, ${cached.words.length} words)`);
      results.push({ ch, num, wavPath, ...cached });
      continue;
    }

    log(`[TTS] Synthesizing Chapter ${num}/${proj.chapters.length} (${cleanText.split(/\s+/).length} words, voice=${proj.voice}, lang=${proj.language || 'en'})...`);
    const resp = await fetch(GEMINI_TTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: `[${safeDir}] ${cleanText}`, voice: proj.voice || 'Charon', timestamps: true, language: proj.language || 'en' }),
      signal: AbortSignal.timeout(240000),
    });
    const body = await resp.json();
    if (!resp.ok || !body.audioBase64) throw new Error(body.detail || `Gemini TTS failed on Chapter ${num}`);
    const sr = parseSampleRate(body.mimeType || 'audio/pcm;rate=24000');
    const wav = pcmToWav(Buffer.from(body.audioBase64, 'base64'), sr);
    const dur = wavDurationSeconds(wav);
    const words = Array.isArray(body.timestamps) ? body.timestamps : [];
    fs.writeFileSync(wavPath, wav);
    fs.writeFileSync(tsPath, JSON.stringify({ duration: dur, sampleRate: sr, words }, null, 2));
    log(`  [OK] Chapter ${num}: ${dur.toFixed(2)}s, ${words.length} words`);
    results.push({ ch, num, wavPath, duration: dur, sampleRate: sr, words });
  }

  const sr = results[0].sampleRate || 24000;
  const pauseSec = 0.65;
  const silPath = path.join(chDir, 'pause.wav');
  fs.writeFileSync(silPath, pcmToWav(Buffer.alloc(Math.round(pauseSec * sr) * 2), sr));

  const concatTxt = path.join(chDir, 'concat.txt');
  const concatLines = [];
  const chaptersOut = [];
  const allWords = [];
  let cursor = 0;

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    chaptersOut.push({
      chapter: r.num,
      title: r.ch.title || `${r.num}. Chapter ${r.num}`,
      start: Math.round(cursor * 1000) / 1000,
      end: Math.round((cursor + r.duration) * 1000) / 1000,
      duration: Math.round(r.duration * 1000) / 1000,
      visualPlan: r.ch.visualPlan || '',
      keyMetric: r.ch.keyMetric || '',
    });
    for (const w of r.words) {
      allWords.push({
        word: String(w.word || '').trim(),
        start: Math.round((cursor + Number(w.start || 0)) * 1000) / 1000,
        end: Math.round((cursor + Number(w.end || 0)) * 1000) / 1000,
        chapter: r.num,
      });
    }
    concatLines.push(`file '${r.wavPath.replace(/\\/g, '/')}'`);
    cursor += r.duration;
    if (i < results.length - 1) {
      concatLines.push(`file '${silPath.replace(/\\/g, '/')}'`);
      cursor += pauseSec;
    }
  }
  fs.writeFileSync(concatTxt, concatLines.join('\n') + '\n');

  const mp3Path = path.join(dir, `${proj.id}-narration.mp3`);
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concatTxt,
    '-c:a', 'libmp3lame', '-b:a', '160k', '-ar', String(sr), '-ac', '1', mp3Path,
  ], { windowsHide: true });

  const totalDuration = Math.round(cursor * 1000) / 1000;
  writeAtomic(path.join(dir, `${proj.id}-word-timestamps.json`), JSON.stringify({
    episodeId: proj.id,
    title: proj.title,
    voice: proj.voice,
    totalDuration,
    chapters: chaptersOut,
    words: allWords,
  }, null, 2));

  // Build clean SRT
  const srtBlocks = [];
  let buf = [];
  const flush = () => {
    if (!buf.length) return;
    srtBlocks.push(`${srtBlocks.length + 1}\n${fmtSrt(buf[0].start)} --> ${fmtSrt(buf[buf.length - 1].end)}\n${buf.map(x => x.word).join(' ')}\n`);
    buf = [];
  };
  for (const w of allWords) {
    if (buf.length && (buf.map(x => x.word).join(' ').length + w.word.length > 44 || w.start - buf[buf.length - 1].end > 1.0)) flush();
    buf.push(w);
    if (/[.?!]$/.test(w.word) && buf.length >= 4) flush();
  }
  flush();
  writeAtomic(path.join(dir, `${proj.id}-captions.srt`), srtBlocks.join('\n'));
  log(`Narration complete: ${(totalDuration / 60).toFixed(2)} min (${allWords.length} words) -> ${path.basename(mp3Path)}`);
  return loadNotebookProject(root, id);
}

// ============================================================================
// 4. CLAUDE + GEMINI BROWSER BESPOKE NOTEBOOK BUILDER (Three.js / Blender / Manim / Flow Hybrid)
// ============================================================================
export function buildGeminiVisualCodePrompt(proj, root = '') {
  const tpl = VIDEO_TEMPLATES.find(t => t.id === proj.templateId) || VIDEO_TEMPLATES[0];
  const effectiveEngine = tpl.engine === 'hybrid' ? proj.hybridEngine : tpl.engine;
  const chapterSummary = (proj.chapters || []).map(c =>
    `Ch ${c.chapter} (${c.title}): visual="${c.visualPlan || ''}" | metric="${c.keyMetric || ''}"`
  ).join('\n');
  const flowSummary = (proj.flowClips || []).map(fc =>
    `- ${fc.id}: Ch ${fc.chapter || 1}, offset=${fc.startOffsetSec ?? 8}s, dur=${fc.durationSec || 6}s, placement=${fc.placement || 'full-bleed'} (${fc.purpose || ''})`
  ).join('\n');
  const refBlock = root ? buildSelectedReferencesBlock(root, proj) : '';

  if (effectiveEngine === 'blender') {
    return [
      'You are a senior Blender 4.x Python (bpy) technical director building a headless GPU Colab 4K cinematic documentary.',
      `TITLE: ${proj.title}`,
      `TOPIC: ${proj.topic}`,
      `STYLE: ${tpl.name}`,
      'CHAPTERS:\n' + chapterSummary,
      flowSummary ? 'GOOGLE FLOW 3–10s AI VIDEO CLIPS INTEGRATED:\n' + flowSummary : '',
      refBlock,
      '',
      'Write a clean, self-contained Python Blender `bpy` script function `build_chapter_scene(ch_idx, title, metric)` wrapped in ```python ... ``` that configures Cycles GPU lighting, camera animation, volumetric atmosphere, and procedural 3D geometry tailored to each chapter of this topic.',
      'Return ONLY the Python code block.',
    ].filter(Boolean).join('\n');
  }
  if (effectiveEngine === 'manim') {
    return [
      'You are a 3Blue1Brown-level Manim Community Python visual director.',
      `TITLE: ${proj.title}`,
      `TOPIC: ${proj.topic}`,
      'CHAPTERS:\n' + chapterSummary,
      refBlock,
      '',
      'Write clean Manim Community Python scene classes wrapped in ```python ... ``` that animate the core concepts, formulas, diagrams, and timelines for each chapter in crisp 4K dark-editorial style.',
      'Return ONLY the Python code block.',
    ].filter(Boolean).join('\n');
  }
  return [
    'You are a Veritasium / Quanta Magazine Three.js r165 & GLSL creative director building a bespoke 4K documentary notebook.',
    `TITLE: ${proj.title}`,
    `TOPIC: ${proj.topic}`,
    `LANGUAGE: ${proj.language === 'ne' ? 'Nepali (नेपाली — write HUD headline & bullets in crisp Nepali Devanagari)' : 'English'}`,
    `STYLE: ${tpl.name}`,
    'CHAPTERS:\n' + chapterSummary,
    flowSummary ? 'GOOGLE FLOW 3–10s AI VIDEO CLIPS INTEGRATED (avoid clashing during these windows):\n' + flowSummary : '',
    refBlock,
    '',
    'Return TWO fenced blocks:',
    '1) A ```json ... ``` visual spec defining custom color palettes, per-chapter 3D visual motifs, and punchy 3-line HUD dossier bullets for EVERY chapter:',
    '```json',
    '{ "accent": "#38BDF8", "chapters": [ { "chapter": 1, "palette": ["#04060B","#121D33","#38BDF8"], "motif": "globe"|"bars"|"orbit"|"wave"|"grid", "kicker": "...", "headline": "...", "bullets": ["...", "...", "..."] } ] }',
    '```',
    '2) A ```javascript ... ``` bespoke Three.js r165 chapter scene module defining `window.__BESPOKE_SCENES__` with TWO methods:',
    '   - `build(THREE, parentGroup, chIdx, vis)`: creates topic-specific procedural 3D models, starfields/particles, custom ShaderMaterial/MeshStandardMaterial meshes, orbital rings, bars, or architectural forms for chapter `chIdx` (0-based) inside `parentGroup` (centered around x=-1.6, y=0.15, radius~2.1). Return a state object.',
    '   - `update(chIdx, t, localT, state, camera)`: animates the chapter meshes and subtle camera drift smoothly at time `t` (global seconds) and `localT` (seconds since chapter start).',
    'Keep the JavaScript 100% self-contained (use only `THREE` passed as argument, zero external URLs or imports, zero syntax errors).',
  ].filter(Boolean).join('\n');
}
export const buildBespokeVisualCodePrompt = buildGeminiVisualCodePrompt;

function makeCodeCell(src) {
  return { cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source: src.split('\n').map((l, i, arr) => i < arr.length - 1 ? l + '\n' : l) };
}
function makeMdCell(src) {
  return { cell_type: 'markdown', metadata: {}, source: src.split('\n').map((l, i, arr) => i < arr.length - 1 ? l + '\n' : l) };
}

function validateNotebookPython(nb, label) {
  const codeCells = nb.cells.filter(c => c.cell_type === 'code').map(c => c.source.join(''));
  const script = `import ast, json, sys\ncells = json.loads(sys.stdin.read())\nfor i, s in enumerate(cells):\n    ast.parse(s, filename=f'${label}_cell_{i}.py')\nprint('AST_OK', len(cells))\n`;
  execFileSync('python', ['-c', script], { input: JSON.stringify(codeCells), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
}

// ============================================================================
// CINEMA KINETICS: REAL ARCHIVAL PHOTOS + GOOGLE FLOW STILLS + SINGLE-ZIP SYNC
// ============================================================================
export function zipProjectCinemaImages(root, id) {
  const proj = loadNotebookProject(root, id);
  if (!proj) throw new Error(`Project not found: ${id}`);
  const dir = projectDir(root, proj.id);
  const imgDir = path.join(dir, 'flow_images');
  const zipPath = path.join(dir, `${proj.id}_images.zip`);
  if (!fs.existsSync(imgDir)) {
    return { zipFile: path.basename(zipPath), count: 0, sizeMb: 0 };
  }
  const files = fs.readdirSync(imgDir).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f)).sort();
  if (!files.length) {
    return { zipFile: path.basename(zipPath), count: 0, sizeMb: 0 };
  }
  const py = [
    'import os, sys, zipfile',
    'img_dir, zip_path = sys.argv[1], sys.argv[2]',
    'exts = (".jpg", ".jpeg", ".png", ".webp")',
    'files = sorted(f for f in os.listdir(img_dir) if f.lower().endswith(exts))',
    'with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:',
    '    for f in files:',
    '        zf.write(os.path.join(img_dir, f), arcname=f)',
    'print(len(files))',
  ].join('\n');
  execFileSync('python', ['-c', py, imgDir, zipPath], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const sizeMb = fs.existsSync(zipPath) ? +(fs.statSync(zipPath).size / 1e6).toFixed(2) : 0;
  return { zipFile: path.basename(zipPath), count: files.length, sizeMb };
}

export async function downloadCinemaRealImage(root, id, imgId, imageUrl, meta = {}) {
  const proj = loadNotebookProject(root, id);
  if (!proj) throw new Error(`Project not found: ${id}`);
  const safeImgId = String(imgId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!safeImgId) throw new Error('imgId is required.');
  const url = String(imageUrl || '').trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('A valid http(s) image URL is required.');

  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': 'NotebookVideosStudio/1.0 (https://github.com/mukeshpokharel; educational documentary)',
      Accept: 'image/avif,image/webp,image/apng,image/jpeg,image/png,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(30000),
  });
  if (!resp.ok) throw new Error(`Could not download real photo (HTTP ${resp.status}).`);
  const ct = String(resp.headers.get('content-type') || '').toLowerCase();
  if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) {
    throw new Error(`URL did not return an image (${ct}).`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  if (!buf || buf.length < 2048) throw new Error('Downloaded image is too small or empty.');

  const dir = projectDir(root, proj.id);
  const imgDir = path.join(dir, 'flow_images');
  fs.mkdirSync(imgDir, { recursive: true });
  // Remove any old extension variants for this imgId so there's only one clean file
  for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const oldP = path.join(imgDir, `${safeImgId}${ext}`);
    if (fs.existsSync(oldP)) fs.unlinkSync(oldP);
  }
  const ext = ct.includes('png') ? '.png' : '.jpg';
  const outName = `${safeImgId}${ext}`;
  fs.writeFileSync(path.join(imgDir, outName), buf);

  // Update project metadata for this image
  const nextImages = (proj.cinemaImages || []).map(item =>
    item.id === safeImgId
      ? {
          ...item,
          source: 'real',
          selectedUrl: url,
          attribution: String(meta.attribution || meta.source || item.attribution || 'Public Archive').trim(),
        }
      : item
  );
  saveNotebookProject(root, { id: proj.id, cinemaImages: nextImages });
  const zipInfo = zipProjectCinemaImages(root, proj.id);
  return {
    imgId: safeImgId,
    file: outName,
    url: `/projects/notebook-videos/episodes/${encodeURIComponent(proj.id)}/flow_images/${encodeURIComponent(outName)}?t=${Date.now()}`,
    sizeKb: Math.round(buf.length / 1024),
    zip: zipInfo,
    project: loadNotebookProject(root, proj.id),
  };
}

export async function autoFetchAllRealCinemaImages(root, id, log = console.log, { force = false } = {}) {
  const proj = loadNotebookProject(root, id);
  if (!proj) throw new Error(`Project not found: ${id}`);
  const dir = projectDir(root, proj.id);
  const imgDir = path.join(dir, 'flow_images');
  fs.mkdirSync(imgDir, { recursive: true });

  const targets = (proj.cinemaImages || []).filter(item => item.source === 'real');
  if (!targets.length) {
    log('No "real" stills in cinemaImages list.');
    return loadNotebookProject(root, proj.id);
  }
  const existingFiles = new Set(fs.readdirSync(imgDir).map(f => path.parse(f).name));
  const usedUrls = new Set();
  let fetched = 0;
  let skipped = 0;
  let failed = 0;

  for (let i = 0; i < targets.length; i++) {
    const item = targets[i];
    if (!force && existingFiles.has(item.id)) {
      skipped++;
      log(`[SKIP ${i + 1}/${targets.length}] ${item.id} already saved`);
      continue;
    }
    const q = item.searchQuery || item.fallbackQuery || `${proj.topic} ${item.badge || ''}`.trim();
    log(`[SEARCH ${i + 1}/${targets.length}] ${item.id}: "${q}"...`);
    try {
      const res = await searchPublicArchiveImages(q, { fallbackQuery: item.fallbackQuery || proj.topic, limit: 12 });
      const candidates = (res.results || []).filter(c => c.fullUrl && !usedUrls.has(c.fullUrl));
      // Prefer high-res landscape (16:9-friendly) photos first!
      const scored = [...candidates].sort((a, b) => {
        const aLand = (a.width || 0) >= (a.height || 0) ? 1 : 0;
        const bLand = (b.width || 0) >= (b.height || 0) ? 1 : 0;
        if (bLand !== aLand) return bLand - aLand;
        const aHi = (a.width || 0) >= 900 ? 1 : 0;
        const bHi = (b.width || 0) >= 900 ? 1 : 0;
        if (bHi !== aHi) return bHi - aHi;
        return (b.width || 0) - (a.width || 0);
      });

      let saved = false;
      for (const cand of scored.slice(0, 4)) {
        try {
          await downloadCinemaRealImage(root, proj.id, item.id, cand.fullUrl, {
            attribution: `${cand.source}${cand.license ? ` (${cand.license})` : ''}`,
          });
          usedUrls.add(cand.fullUrl);
          fetched++;
          saved = true;
          log(`  [OK] ${item.id} <- ${cand.source} (${cand.width || '?'}x${cand.height || '?'})`);
          break;
        } catch (dlErr) {
          log(`  [RETRY] candidate failed: ${dlErr.message}`);
        }
      }
      if (!saved) {
        failed++;
        log(`  [MISS] Could not download a real photo for ${item.id} — you can pick manually or switch it to Flow AI.`);
      }
    } catch (err) {
      failed++;
      log(`  [ERR] ${item.id}: ${err.message}`);
    }
  }
  const zipInfo = zipProjectCinemaImages(root, proj.id);
  log(`Real photo batch finished: ${fetched} downloaded, ${skipped} skipped, ${failed} missed. Zip: ${zipInfo.zipFile} (${zipInfo.count} images, ${zipInfo.sizeMb} MB)`);
  return loadNotebookProject(root, proj.id);
}

function buildCinemaKineticsCells(proj, tpl, masterName, fbName, width, height, ytChan, fbPage) {
  const isNe = proj.language === 'ne';
  const zipName = `${proj.id}_images.zip`;
  const mdBanner = `# ${proj.title} — ${proj.resolution} Documentary Cinema Kinetics Notebook\n\n` +
    `- **Template:** ${tpl.name} (\`${tpl.id}\` — Mt. Everest Gold-Standard Pipeline)\n` +
    `- **Visuals:** Rapid-cut full-bleed 4K Ken Burns kinetics combining Real Archival/Public Photos + Google Flow AI Stills (\`${zipName}\`) + 24fps HD Google Flow Video Clips (\`flow_clips/\`)\n` +
    `- **HUD & Polish:** Smooth 0.55s film crossfades, subtle ambient particles, kinetic chapter title slams, optional fact/location badges, and bold word-highlight HUD subtitles\n` +
    `- **Target:** ${width}×${height} @ 30 FPS (BT.709 \`h264_nvenc\`) + Auto 1080p Facebook Copy\n` +
    `- **Drive Folder:** \`MyDrive/${proj.driveFolder}/\`\n` +
    `- **Selected YouTube Channel:** ${ytChan ? ytChan.name : '(configure in Notebook Videos Vault)'}\n` +
    `- **Selected Facebook Page:** ${fbPage ? `${fbPage.name} (ID: ${fbPage.pageId})` : '(configure in Notebook Videos Vault)'}\n`;

  const cinemaImagesJson = JSON.stringify((proj.cinemaImages || []).map(img => ({
    id: img.id,
    chapter: Number(img.chapter) || 1,
    source: img.source || 'real',
    motion: img.motion || 'zoom-in',
    badge: img.badge || '',
    attribution: img.attribution || '',
  })), null, 2);

  const flowClipsJson = JSON.stringify((proj.flowClips || []).map(fc => ({
    id: fc.id,
    chapter: Number(fc.chapter) || 1,
    startOffsetSec: Number(fc.startOffsetSec ?? 8),
    durationSec: Math.max(3, Math.min(10, Number(fc.durationSec) || 6)),
    badge: fc.badge || '',
  })), null, 2);

  const cell1 = `# Cell 1: Configuration, Google Drive Mount & Verify Assets
import os, glob, shutil

DRIVE_FOLDER_NAME = ${JSON.stringify(proj.driveFolder)}
PROJECT_SLUG      = ${JSON.stringify(proj.id)}
PROJECT_TITLE     = ${JSON.stringify(proj.title)}
IS_NEPALI         = ${isNe ? 'True' : 'False'}
WIDTH, HEIGHT     = ${width}, ${height}
FPS               = 30
CAPTIONS          = ${proj.captions ? 'True' : 'False'}
NUM_SEGMENTS      = 24
TEST_SECONDS      = None     # Set e.g. 20.0 for quick smoke test, None for full video
FORCE_RERENDER    = False
MAKE_FB_1080P     = True

WORK_DIR = f'/content/{PROJECT_SLUG}_cinema'
os.makedirs(WORK_DIR, exist_ok=True)

from google.colab import drive, files as colab_files
if not os.path.ismount('/content/drive'):
    drive.mount('/content/drive')
DRIVE_DIR = f'/content/drive/MyDrive/{DRIVE_FOLDER_NAME}'
os.makedirs(DRIVE_DIR, exist_ok=True)

def resolve_asset(filename, patterns, required=True):
    for d in [DRIVE_DIR, '/content']:
        p = os.path.join(d, filename)
        if os.path.exists(p) and os.path.getsize(p) > 512:
            return p
    for d in [DRIVE_DIR, '/content']:
        for pat in patterns:
            hits = sorted(glob.glob(os.path.join(d, pat)))
            if hits:
                return hits[0]
    if not required:
        return ''
    print(f'Missing {filename} — please upload it:')
    up = colab_files.upload()
    dst = os.path.join(DRIVE_DIR, filename)
    shutil.move(next(iter(up.keys())), dst)
    return dst

NARR_PATH  = resolve_asset(f'{PROJECT_SLUG}-narration.mp3', ['*narration*.mp3', '*.mp3'])
WORDS_PATH = resolve_asset(f'{PROJECT_SLUG}-word-timestamps.json', ['*timestamps*.json', '*.json'])
ZIP_PATH   = resolve_asset(${JSON.stringify(zipName)}, ['*images*.zip', '*.zip'], required=False)
CLIPS_DIR  = os.path.join(DRIVE_DIR, 'flow_clips')
print(f'Ready: {PROJECT_TITLE} ({WIDTH}x{HEIGHT} @ {FPS}fps) | ImagesZip={os.path.basename(ZIP_PATH) if ZIP_PATH else "none"}')
`;

  const cell2 = `# Cell 2: Setup GPU (NVIDIA EGL + NVENC + Playwright Chromium + Designer Fonts)
import os, json, glob, shutil, subprocess

def run_cmd(cmd, check=True):
    return subprocess.run(cmd, check=check, text=True, capture_output=True)

smi = run_cmd(['nvidia-smi', '--query-gpu=name,memory.total', '--format=csv,noheader'], check=False) if shutil.which('nvidia-smi') else None
GPU_NAME = smi.stdout.strip().splitlines()[0] if (smi and smi.returncode == 0 and smi.stdout.strip()) else 'CPU'
print('Detected GPU:', GPU_NAME)

egl_libs = sorted(set(glob.glob('/usr/**/libEGL_nvidia.so*', recursive=True) + glob.glob('/lib/**/libEGL_nvidia.so*', recursive=True)), key=len)
icd_path = '/usr/share/glvnd/egl_vendor.d/10_nvidia.json'
if egl_libs:
    os.makedirs('/usr/share/glvnd/egl_vendor.d', exist_ok=True)
    json.dump({'file_format_version': '1.0.0', 'ICD': {'library_path': egl_libs[0]}}, open(icd_path, 'w'), indent=2)
    os.environ['__EGL_VENDOR_LIBRARY_FILENAMES'] = icd_path
    os.environ['__NV_PRIME_RENDER_OFFLOAD'] = '1'
    os.environ['__GLX_VENDOR_LIBRARY_NAME'] = 'nvidia'

run_cmd(['apt-get', '-qq', 'update'], check=False)
run_cmd(['apt-get', '-qq', 'install', '-y', 'ffmpeg', 'fonts-noto-core', 'libegl1', 'libgl1', 'libgles2', 'libgbm1', 'libnss3', 'libatk-bridge2.0-0', 'libxkbcommon0', 'libgtk-3-0'], check=False)
run_cmd(['pip', 'install', '-q', 'playwright', 'pillow', 'numpy'])
run_cmd(['playwright', 'install', 'chromium'])
run_cmd(['playwright', 'install-deps', 'chromium'], check=False)

HAS_NVENC = 'h264_nvenc' in run_cmd(['ffmpeg', '-hide_banner', '-encoders'], check=False).stdout and GPU_NAME != 'CPU'
ACTIVE_WORKERS = 6 if 'A100' in GPU_NAME.upper() else (4 if 'L4' in GPU_NAME.upper() else (3 if 'T4' in GPU_NAME.upper() else 2))
print(f'NVENC={HAS_NVENC} | Workers={ACTIVE_WORKERS}')
`;

  const cell3 = `# Cell 3: Unzip Documentary Stills (Real + Flow AI), Extract Crisp 24fps HD Flow Clip Frames & Cache Fonts
import os, glob, json, time, zipfile, urllib.request, subprocess

IMG_DIR = os.path.join(WORK_DIR, 'images')
os.makedirs(IMG_DIR, exist_ok=True)
if ZIP_PATH and os.path.exists(ZIP_PATH):
    with zipfile.ZipFile(ZIP_PATH, 'r') as zf:
        zf.extractall(IMG_DIR)
images_found = sorted(glob.glob(os.path.join(IMG_DIR, '*.*')))
print(f'Unzipped {len(images_found)} documentary stills into {IMG_DIR}')

CLIP_FRAMES_DIR = os.path.join(WORK_DIR, 'clip_frames')
os.makedirs(CLIP_FRAMES_DIR, exist_ok=True)
CLIP_META = {}
if os.path.isdir(CLIPS_DIR):
    for mp4 in sorted(glob.glob(os.path.join(CLIPS_DIR, '*.mp4'))):
        stem = os.path.splitext(os.path.basename(mp4))[0]
        out_sub = os.path.join(CLIP_FRAMES_DIR, stem)
        os.makedirs(out_sub, exist_ok=True)
        existing = sorted(glob.glob(os.path.join(out_sub, 'f_*.jpg')))
        if len(existing) < 20:
            subprocess.run([
                'ffmpeg', '-y', '-loglevel', 'error', '-an', '-i', mp4,
                '-vf', 'fps=24,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080',
                '-q:v', '2', os.path.join(out_sub, 'f_%04d.jpg'),
            ], check=True)
            existing = sorted(glob.glob(os.path.join(out_sub, 'f_*.jpg')))
        CLIP_META[stem] = {'frames': len(existing), 'dir': f'clip_frames/{stem}'}
        print(f'  [CLIP HD] {stem}.mp4 -> {len(existing)} crisp 1080p frames')

GF = 'https://github.com/google/fonts/raw/main/ofl/'
FONTS = {
    'CormorantGaramond.ttf': GF + 'cormorantgaramond/CormorantGaramond%5Bwght%5D.ttf',
    'Inter.ttf': GF + 'inter/Inter%5Bopsz,wght%5D.ttf',
    'JetBrainsMono.ttf': GF + 'jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf',
    'NotoSansDevanagari.ttf': GF + 'notosansdevanagari/NotoSansDevanagari%5Bwdth%2Cwght%5D.ttf',
}
fdir = os.path.join(WORK_DIR, 'fonts'); os.makedirs(fdir, exist_ok=True)
for name, url in FONTS.items():
    dst = os.path.join(fdir, name)
    if not (os.path.exists(dst) and os.path.getsize(dst) > 50000):
        for k in range(4):
            try:
                open(dst, 'wb').write(urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'CinemaKinetics4K/1.0'}), timeout=60).read())
                break
            except Exception:
                time.sleep(2 * (k + 1))
print('All stills, HD clip frames, and fonts ready!')
`;

  const cell4 = `# Cell 4: Build Dynamic Rapid-Cut Cinema Timeline & Clean Word-Highlight Captions (Stripping [TTS Directives])
import json, re, os, glob

PLANNED_IMAGES = ${cinemaImagesJson}
PLANNED_CLIPS  = ${flowClipsJson}
PUA = re.compile('[\\ue000-\\uf8ff]')

raw = json.load(open(WORDS_PATH, encoding='utf-8'))
words = []
in_bracket = False
for w in raw.get('words', []):
    txt = PUA.sub('', str(w.get('word', ''))).strip()
    if not txt:
        continue
    if txt.startswith('['):
        in_bracket = True
    if in_bracket:
        if txt.endswith(']'):
            in_bracket = False
        continue
    txt = re.sub(r'\\[[^\\]]*\\]', '', txt).strip()
    if txt:
        words.append({'word': txt, 'start': float(w['start']), 'end': float(w['end']), 'chapter': int(w.get('chapter', 1))})

for i, w in enumerate(words):
    if i and w['start'] < words[i - 1]['start']: w['start'] = words[i - 1]['start']
    if w['end'] - w['start'] < 0.06: w['end'] = w['start'] + 0.14

lines, cur = [], []
def _flush():
    if cur:
        lines.append({'s': cur[0]['start'], 'e': cur[-1]['end'], 'w': [[x['word'], round(x['start'], 3), round(x['end'], 3)] for x in cur]})

for w in words:
    if cur and (w['start'] - cur[-1]['end'] > 0.85 or len(' '.join(x['word'] for x in cur + [w])) > 44):
        _flush(); cur = []
    cur.append(w)
    if w['word'][-1:] in '.?!।' and len(' '.join(x['word'] for x in cur)) > 16:
        _flush(); cur = []
_flush()
for i, ln in enumerate(lines):
    nxt = lines[i + 1]['s'] if i + 1 < len(lines) else ln['e'] + 1.0
    ln['e'] = round(min(nxt - 0.02, ln['e'] + 0.50), 3)

# Discover available image stems on disk
avail_imgs = {}
for fp in sorted(glob.glob(os.path.join(IMG_DIR, '*.*'))):
    stem = os.path.splitext(os.path.basename(fp))[0]
    avail_imgs[stem] = os.path.basename(fp)

chapters = raw.get('chapters') or [{'chapter': 1, 'title': PROJECT_TITLE, 'start': 0.0, 'end': float(raw.get('totalDuration', 120.0))}]
total = float(raw.get('totalDuration') or chapters[-1]['end'])

# Build rapid-cut beat timeline per chapter interleaving available HD Flow clips + Real/Flow stills
MOTIONS = ['zoom-in', 'pan-right', 'zoom-out', 'pan-left', 'tilt-up', 'drift-zoom', 'punch-in', 'archival-zoom']
TIMELINE = []
used_imgs = set()
used_clips = set()
for ci, ch in enumerate(chapters):
    ch_num = int(ch.get('chapter', ci + 1))
    ch_s = float(ch.get('start', 0.0))
    ch_e = float(chapters[ci + 1]['start']) if ci + 1 < len(chapters) else total
    ch_dur = max(2.0, ch_e - ch_s)

    ch_imgs = [im for im in PLANNED_IMAGES if int(im.get('chapter', 1)) == ch_num and im['id'] in avail_imgs]
    ch_clips = [fc for fc in PLANNED_CLIPS if int(fc.get('chapter', 1)) == ch_num and fc['id'] in CLIP_META]
    for im in ch_imgs: used_imgs.add(im['id'])
    for fc in ch_clips: used_clips.add(fc['id'])

    # Interleave clips and stills smoothly across the chapter
    beats = []
    if ch_clips and ch_imgs:
        step = max(1, len(ch_imgs) // max(1, len(ch_clips)))
        ci_p, cl_p = 0, 0
        # Open act 1 or alternating acts with a clip if available
        if ci % 2 == 0 and cl_p < len(ch_clips):
            beats.append({'type': 'clip', 'id': ch_clips[cl_p]['id'], 'motion': 'push', 'badge': ch_clips[cl_p].get('badge', '')})
            cl_p += 1
        while ci_p < len(ch_imgs) or cl_p < len(ch_clips):
            for _ in range(step):
                if ci_p < len(ch_imgs):
                    im = ch_imgs[ci_p]; ci_p += 1
                    beats.append({'type': 'image', 'id': im['id'], 'file': avail_imgs[im['id']], 'motion': im.get('motion') or MOTIONS[len(beats) % len(MOTIONS)], 'badge': im.get('badge', ''), 'attribution': im.get('attribution', '')})
            if cl_p < len(ch_clips):
                fc = ch_clips[cl_p]; cl_p += 1
                beats.append({'type': 'clip', 'id': fc['id'], 'motion': 'push', 'badge': fc.get('badge', '')})
    elif ch_imgs:
        for im in ch_imgs:
            beats.append({'type': 'image', 'id': im['id'], 'file': avail_imgs[im['id']], 'motion': im.get('motion') or MOTIONS[len(beats) % len(MOTIONS)], 'badge': im.get('badge', ''), 'attribution': im.get('attribution', '')})
    elif ch_clips:
        for fc in ch_clips:
            beats.append({'type': 'clip', 'id': fc['id'], 'motion': 'push', 'badge': fc.get('badge', '')})
    else:
        # Fallback: pick any available image/clip so there is never a blank beat
        any_img = next(iter(avail_imgs.items()), None)
        if any_img:
            beats.append({'type': 'image', 'id': any_img[0], 'file': any_img[1], 'motion': MOTIONS[ci % len(MOTIONS)], 'badge': '', 'attribution': ''})
        elif CLIP_META:
            any_clip = next(iter(CLIP_META.keys()))
            beats.append({'type': 'clip', 'id': any_clip, 'motion': 'push', 'badge': ''})

    seg_dur = ch_dur / max(1, len(beats))
    for bi, b in enumerate(beats):
        bs = round(ch_s + bi * seg_dur, 3)
        be = round(ch_s + (bi + 1) * seg_dur, 3) if bi < len(beats) - 1 else round(ch_e, 3)
        entry = {
            'start': bs,
            'end': be,
            'type': b['type'],
            'id': b['id'],
            'file': b.get('file', ''),
            'motion': b['motion'],
            'badge': b.get('badge', ''),
            'attribution': b.get('attribution', ''),
            'metric': ch.get('keyMetric', ''),
            'wind': 0.35,
        }
        if bi == 0:
            clean_title = re.sub(r'^\\d+\\.\\s*', '', str(ch.get('title') or PROJECT_TITLE)).strip()
            entry['titleCard'] = {
                'kicker': f'ACT {ci + 1} / {len(chapters)}',
                'main': clean_title,
                'sub': str(ch.get('keyMetric') or '').strip(),
            }
        TIMELINE.append(entry)

DOC_DATA = {
    'title': PROJECT_TITLE,
    'isNepali': IS_NEPALI,
    'total': total,
    'chapters': chapters,
    'timeline': TIMELINE,
    'clips': CLIP_META,
    'captions': lines if CAPTIONS else [],
}
json.dump(DOC_DATA, open(os.path.join(WORK_DIR, 'data.json'), 'w', encoding='utf-8'), ensure_ascii=False)
DURATION_SEC = float(TEST_SECONDS) if TEST_SECONDS else total
TOTAL_FRAMES = int(round(DURATION_SEC * FPS))
print(f'Clean words: {len(words)} | {len(TIMELINE)} rapid-cut beats ({len(used_imgs)} stills + {len(used_clips)} HD clips) | {DURATION_SEC:.2f}s ({TOTAL_FRAMES:,} frames)')
`;

  const engineHtml = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,">
<title>${proj.title}</title>
<style>
  @font-face { font-family: 'Cormorant'; src: url('fonts/CormorantGaramond.ttf'); font-weight: 300 700; }
  @font-face { font-family: 'Inter'; src: url('fonts/Inter.ttf'); font-weight: 100 900; }
  @font-face { font-family: 'JBMono'; src: url('fonts/JetBrainsMono.ttf'); font-weight: 100 800; }
  @font-face { font-family: 'NotoDeva'; src: url('fonts/NotoSansDevanagari.ttf'); font-weight: 100 900; }
  html, body { margin: 0; padding: 0; background: #000; overflow: hidden; }
  canvas { position: absolute; left: 0; top: 0; }
</style>
</head><body><canvas id="c"></canvas>
<script>window.__ready=false;window.__initError=null;window.__noCaptions=false;</script>
<script src="engine.js"></script></body></html>`;

  const engineJs = `(async function boot() {
  const params = new URLSearchParams(location.search);
  const W = parseInt(params.get('w') || '1920', 10);
  const H = parseInt(params.get('h') || '1080', 10);
  if (params.get('nocaptions') === '1') window.__noCaptions = true;

  const canvas = document.getElementById('c');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  await Promise.allSettled([
    '700 64px "Cormorant"', '600 44px "Inter"', '600 28px "JBMono"', '600 48px "NotoDeva"'
  ].map(f => document.fonts.load(f)));

  const D = await fetch('data.json').then(r => r.json());
  const uiFont = D.isNepali ? '"NotoDeva", "Inter", sans-serif' : '"Inter", "NotoDeva", sans-serif';
  const titleFont = D.isNepali ? '"NotoDeva", "Cormorant", serif' : '"Cormorant", "NotoDeva", serif';

  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeInOut = x => { x = clamp(x); return x < 0.5 ? 2*x*x : 1 - Math.pow(-2*x + 2, 2)/2; };
  const easeOut = x => 1 - Math.pow(1 - clamp(x), 3);

  function loadImg(url) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error('Failed to load ' + url));
      im.src = url;
    });
  }

  const stills = {};
  const stillEntries = D.timeline.filter(b => b.type === 'image');
  await Promise.all(stillEntries.map(async b => {
    if (stills[b.id]) return;
    if (b.file) {
      try { stills[b.id] = await loadImg('images/' + b.file); return; } catch {}
    }
    for (const ext of ['.jpg', '.png', '.jpeg', '.webp']) {
      try { stills[b.id] = await loadImg('images/' + b.id + ext); return; } catch {}
    }
  }));

  const frameCache = new Map();
  async function getClipFrame(clipId, prog) {
    const meta = (D.clips || {})[clipId];
    if (!meta || !meta.frames) return null;
    const idx = clamp(Math.floor(prog * (meta.frames - 1)) + 1, 1, meta.frames);
    const key = clipId + '_' + idx;
    if (frameCache.has(key)) return frameCache.get(key);
    const fname = String(idx).padStart(4, '0');
    try {
      const im = await loadImg(meta.dir + '/f_' + fname + '.jpg');
      frameCache.set(key, im);
      if (frameCache.size > 48) frameCache.delete(frameCache.keys().next().value);
      return im;
    } catch { return null; }
  }

  const PARTICLES = Array.from({ length: 95 }, (_, i) => {
    const r1 = (Math.sin(i * 127.1 + 311.7) * 43758.5453) % 1;
    const r2 = (Math.sin(i * 269.5 + 183.3) * 43758.5453) % 1;
    const r3 = (Math.sin(i * 419.2 + 97.1) * 43758.5453) % 1;
    return { x: Math.abs(r1), y: Math.abs(r2), r: 0.7 + Math.abs(r3) * 2.1, spd: 0.25 + Math.abs(r3) * 0.9, alpha: 0.08 + Math.abs(r3) * 0.24 };
  });

  function drawKineticImage(img, motion, prog, t, alpha) {
    if (!img || alpha <= 0.005) return;
    const e = easeInOut(prog);
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const baseScale = Math.max(W / iw, H / ih);

    let zoom = 1.06, dx = 0, dy = 0, rot = 0;
    if (motion === 'zoom-in') {
      zoom = lerp(1.03, 1.17, e); dx = lerp(-0.012, 0.012, e); dy = lerp(0.008, -0.010, e);
    } else if (motion === 'zoom-out') {
      zoom = lerp(1.18, 1.03, e); dx = lerp(0.012, -0.010, e);
    } else if (motion === 'pan-right') {
      zoom = 1.14; dx = lerp(-0.055, 0.055, e); dy = Math.sin(prog * Math.PI) * -0.008;
    } else if (motion === 'pan-left') {
      zoom = 1.14; dx = lerp(0.055, -0.055, e); dy = Math.sin(prog * Math.PI) * 0.008;
    } else if (motion === 'tilt-up') {
      zoom = 1.16; dy = lerp(0.055, -0.055, e);
    } else if (motion === 'punch-in') {
      zoom = lerp(1.04, 1.24, easeOut(prog)); rot = lerp(-0.006, 0.008, e);
    } else if (motion === 'drift-zoom') {
      zoom = lerp(1.05, 1.16, e); dx = Math.sin(t * 0.85) * 0.014; dy = Math.cos(t * 0.65) * 0.010; rot = Math.sin(t * 0.55) * 0.006;
    } else if (motion === 'archival-zoom') {
      zoom = lerp(1.04, 1.15, e); dx = lerp(-0.015, 0.015, e);
    } else {
      zoom = lerp(1.01, 1.065, e);
    }

    const dw = iw * baseScale * zoom;
    const dh = ih * baseScale * zoom;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(W * 0.5 + dx * W, H * 0.5 + dy * H);
    if (rot) ctx.rotate(rot);
    if (motion === 'archival-zoom') {
      ctx.filter = 'sepia(' + (0.28 * (1 - prog * 0.6)).toFixed(2) + ') contrast(1.06)';
    }
    ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);
    ctx.restore();
  }

  async function resolveBeatImage(beat, t) {
    const dur = Math.max(0.1, beat.end - beat.start);
    const prog = clamp((t - beat.start) / dur, 0, 1);
    if (beat.type === 'clip') return await getClipFrame(beat.id, prog);
    return stills[beat.id] || null;
  }

  window.renderAtTime = async (t) => {
    ctx.fillStyle = '#04060B';
    ctx.fillRect(0, 0, W, H);
    const TL = D.timeline || [];
    if (!TL.length) return;
    let idx = TL.length - 1;
    for (let i = 0; i < TL.length; i++) {
      if (t >= TL[i].start && t < TL[i].end) { idx = i; break; }
    }
    const cur = TL[idx];
    const prev = idx > 0 ? TL[idx - 1] : null;
    const localT = Math.max(0, t - cur.start);
    const dur = Math.max(0.1, cur.end - cur.start);
    const prog = clamp(localT / dur, 0, 1);

    const xfade = 0.55;
    if (prev && localT < xfade) {
      const prevImg = await resolveBeatImage(prev, prev.end - 0.02);
      drawKineticImage(prevImg, prev.motion, 1.0, t, 1.0);
    }
    const curImg = await resolveBeatImage(cur, t);
    const curAlpha = (prev && localT < xfade) ? easeInOut(localT / xfade) : 1.0;
    drawKineticImage(curImg, cur.motion, prog, t, curAlpha);

    const S = W / 3840;

    // Subtle atmospheric dust/light motes
    ctx.save();
    for (const p of PARTICLES) {
      const px = ((p.x + t * 0.03 * p.spd) % 1 + 1) % 1;
      const py = ((p.y + t * 0.015 * p.spd) % 1 + 1) % 1;
      ctx.fillStyle = 'rgba(235, 244, 255, ' + p.alpha.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(px * W, py * H, p.r * 1.8 * S, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Cinema top + bottom gradients
    const topGrad = ctx.createLinearGradient(0, 0, 0, H * 0.22);
    topGrad.addColorStop(0, 'rgba(3,5,10,0.68)');
    topGrad.addColorStop(1, 'rgba(3,5,10,0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, W, H * 0.22);

    const botGrad = ctx.createLinearGradient(0, H * 0.68, 0, H);
    botGrad.addColorStop(0, 'rgba(3,5,10,0)');
    botGrad.addColorStop(1, 'rgba(3,5,10,0.78)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, H * 0.68, W, H * 0.32);

    let chIdx = 0;
    for (let i = 0; i < D.chapters.length; i++) if (t >= D.chapters[i].start) chIdx = i;
    const accent = '#38BDF8';

    // Top documentary chapter bar + progress line
    ctx.fillStyle = 'rgba(244,240,232,0.88)';
    ctx.font = '600 ' + Math.round(26 * S) + 'px ' + (D.isNepali ? uiFont : '"JBMono", monospace');
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const chTitle = String((D.chapters[chIdx] && D.chapters[chIdx].title) || D.title);
    ctx.fillText('ACT ' + (chIdx + 1) + ' / ' + D.chapters.length + '  ·  ' + (D.isNepali ? chTitle : chTitle.toUpperCase()), 110 * S, 76 * S);

    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(110 * S, 110 * S, W - 220 * S, 3 * S);
    ctx.fillStyle = accent;
    ctx.fillRect(110 * S, 110 * S, (W - 220 * S) * clamp(t / D.total), 3 * S);

    // Optional location/fact callout badge
    if (cur.badge && localT > 0.35 && localT < dur - 0.45) {
      const ba = Math.min(easeOut((localT - 0.35) / 0.4), easeOut((dur - 0.45 - localT) / 0.4));
      ctx.save();
      ctx.globalAlpha = ba;
      ctx.font = '600 ' + Math.round(26 * S) + 'px "JBMono", ' + uiFont;
      const bw = Math.min(W * 0.45, ctx.measureText(cur.badge).width + 54 * S);
      ctx.fillStyle = 'rgba(6, 10, 18, 0.78)';
      ctx.fillRect(110 * S, 138 * S, bw, 64 * S);
      ctx.fillStyle = '#FBBF24';
      ctx.fillRect(110 * S, 138 * S, 6 * S, 64 * S);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(cur.badge, 136 * S, 171 * S, bw - 36 * S);
      ctx.restore();
    }

    // Subtle real-photo archival credit in top-right (only when real photo has attribution)
    if (cur.attribution && cur.type === 'image') {
      ctx.save();
      ctx.font = '500 ' + Math.round(20 * S) + 'px "JBMono", monospace';
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.52)';
      ctx.fillText('ARCHIVE: ' + cur.attribution.slice(0, 38), W - 110 * S, 160 * S);
      ctx.restore();
    }

    // Kinetic Chapter Title Slam
    if (cur.titleCard && localT < 4.0) {
      const tc = cur.titleCard;
      const aIn = easeOut(localT / 0.55);
      const aOut = localT > 3.1 ? (1 - easeInOut((localT - 3.1) / 0.9)) : 1.0;
      const ta = clamp(aIn * aOut, 0, 1);
      if (ta > 0.01) {
        ctx.save();
        ctx.globalAlpha = ta;
        const ySlide = (1 - aIn) * 34 * S;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 28 * S;
        ctx.fillStyle = '#FBBF24';
        ctx.font = '600 ' + Math.round(32 * S) + 'px "JBMono", monospace';
        ctx.fillText(tc.kicker, W * 0.5, H * 0.40 + ySlide);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 ' + Math.round(132 * S) + 'px ' + titleFont;
        ctx.fillText(tc.main, W * 0.5, H * 0.49 + ySlide, W * 0.86);
        if (tc.sub) {
          ctx.fillStyle = 'rgba(226, 232, 240, 0.92)';
          ctx.font = '500 ' + Math.round(34 * S) + 'px ' + uiFont;
          ctx.fillText(tc.sub, W * 0.5, H * 0.57 + ySlide, W * 0.82);
        }
        ctx.restore();
      }
    }

    // Bold Word-Highlight HUD Subtitles
    if (!window.__noCaptions && D.captions) {
      const hit = D.captions.find(ln => t >= ln.s - 0.05 && t <= ln.e + 0.05);
      if (hit) {
        ctx.save();
        ctx.font = '600 ' + Math.round(56 * S) + 'px ' + uiFont;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const full = hit.w.map(x => x[0]).join(' ');
        const tw = ctx.measureText(full).width;
        const padX = 44 * S, boxH = 102 * S, boxY = H * 0.835;
        ctx.fillStyle = 'rgba(5, 8, 15, 0.84)';
        ctx.fillRect((W - tw) / 2 - padX, boxY, tw + padX * 2, boxH);
        let cx = (W - tw) / 2;
        for (const [w, ws, we] of hit.w) {
          ctx.fillStyle = (t >= ws - 0.03 && t <= we + 0.08) ? '#FBBF24' : '#F4F0E8';
          ctx.fillText(w, cx, boxY + boxH * 0.52);
          cx += ctx.measureText(w + ' ').width;
        }
        ctx.restore();
      }
    }
  };

  window.captureFrameB64 = async (t, q = 0.92) => {
    await window.renderAtTime(t);
    return canvas.toDataURL('image/jpeg', q).split(',')[1];
  };

  await window.renderAtTime(2.0);
  window.__ready = true;
})().catch(e => { window.__initError = String(e && e.stack || e); });`;

  const cell5 = `# Cell 5: Write 4K Documentary Cinema Kinetics Engine (engine.html + engine.js)
import os

open(os.path.join(WORK_DIR, 'engine.html'), 'w', encoding='utf-8').write(${JSON.stringify(engineHtml)})
open(os.path.join(WORK_DIR, 'engine.js'), 'w', encoding='utf-8').write(${JSON.stringify(engineJs)})
print('4K Documentary Cinema Kinetics Engine written!')
`;

  const cell6 = `# Cell 6: Visual Verification — 6-Still 1080p Contact Sheet Across the Documentary
import io, os, json, base64, threading, subprocess
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from IPython.display import display, Image as IPyImage

CHROMIUM_ARGS = [
    '--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ozone-platform=headless',
    '--enable-gpu-rasterization', '--ignore-gpu-blocklist',
    '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio',
]

class LocalHandler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw): super().__init__(*a, directory=WORK_DIR, **kw)
    def log_message(self, *a): pass

PREV_SCRIPT = '''
import io, os, sys, json, base64, asyncio
import numpy as np
from PIL import Image
from playwright.async_api import async_playwright
if os.path.exists('/usr/share/glvnd/egl_vendor.d/10_nvidia.json'):
    os.environ['__EGL_VENDOR_LIBRARY_FILENAMES'] = '/usr/share/glvnd/egl_vendor.d/10_nvidia.json'
port, drive_dir, args_j, times_j = int(sys.argv[1]), sys.argv[2], json.loads(sys.argv[3]), json.loads(sys.argv[4])
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, args=args_j)
        pg = await (await b.new_context(viewport={'width':1920,'height':1080})).new_page()
        await pg.goto(f'http://127.0.0.1:{port}/engine.html?w=1920&h=1080', wait_until='domcontentloaded', timeout=60000)
        await pg.wait_for_function('window.__ready===true || window.__initError!==null', timeout=60000)
        init_err = await pg.evaluate('window.__initError')
        if init_err: raise RuntimeError(f'Engine boot error: {init_err}')
        imgs = []
        for idx, sec in enumerate(times_j):
            b64 = await pg.evaluate(f'window.captureFrameB64({sec:.2f}, 0.94)')
            im = Image.open(io.BytesIO(base64.b64decode(b64))).convert('RGB')
            std = float(np.asarray(im, dtype=np.float32).std())
            assert std > 4.0, f'Blank frame at t={sec}'
            imgs.append(im)
            print(f'  [OK] still {idx+1} t={sec:.1f}s std={std:.1f}', flush=True)
        await b.close()
    sheet = Image.new('RGB', (1920, 1620), (6,8,12))
    for i, im in enumerate(imgs[:6]):
        r, c = divmod(i, 2)
        sheet.paste(im.resize((960, 540)), (c*960, r*540))
    sheet.save(os.path.join(drive_dir, 'contact_sheet_cinema.jpg'), quality=92)
asyncio.run(run())
'''
prev_py = os.path.join(WORK_DIR, 'prev.py'); open(prev_py, 'w').write(PREV_SCRIPT)
times = [round(DURATION_SEC * frac, 1) for frac in [0.03, 0.18, 0.35, 0.55, 0.74, 0.91]]
srv = ThreadingHTTPServer(('127.0.0.1', 0), LocalHandler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
try:
    pr = subprocess.Popen(['python3', prev_py, str(srv.server_address[1]), DRIVE_DIR, json.dumps(CHROMIUM_ARGS), json.dumps(times)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    for ln in pr.stdout: print(ln, end='', flush=True)
    if pr.wait() != 0: raise RuntimeError('Preview failed!')
finally:
    srv.shutdown(); srv.server_close()
display(IPyImage(filename=os.path.join(DRIVE_DIR, 'contact_sheet_cinema.jpg'), width=960))
`;

  const cell7 = `# Cell 7: Broadcast -14 LUFS Audio Master + Resumable Parallel 4K BT.709 Render & 1080p Facebook Copy
import os, math, json, time, wave, shutil, threading, subprocess
import numpy as np
from http.server import ThreadingHTTPServer

sr = 48000
n_samp = int((DURATION_SEC + 1.0) * sr)
t_arr = np.arange(n_samp, dtype=np.float32) / sr
drone = (
    0.34 * np.sin(2 * np.pi * 73.42 * t_arr) +
    0.24 * np.sin(2 * np.pi * 110.0 * t_arr) +
    0.16 * np.sin(2 * np.pi * 146.83 * t_arr) +
    0.10 * np.sin(2 * np.pi * 220.0 * t_arr) * (0.5 + 0.5 * np.sin(2 * np.pi * 0.08 * t_arr))
) * (0.72 + 0.28 * np.sin(2 * np.pi * 0.05 * t_arr))
stereo = np.stack([drone, drone * 0.96], axis=1)
score_wav = os.path.join(WORK_DIR, 'score.wav')
with wave.open(score_wav, 'wb') as wf:
    wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(sr)
    wf.writeframes(np.clip(stereo * 22000, -32767, 32767).astype(np.int16).tobytes())

AUDIO_M4A = os.path.join(WORK_DIR, 'master_audio.m4a')
fc = '[0:a]aformat=sample_rates=48000:channel_layouts=stereo,highpass=f=65,apad=pad_dur=2,loudnorm=I=-15.5:TP=-1.5:LRA=10,asplit=2[v][sc];[1:a]volume=0.25[b];[b][sc]sidechaincompress=threshold=0.018:ratio=4.5:attack=35:release=650[d];[v][d]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.2:LRA=11[out]'
subprocess.run(['ffmpeg','-y','-loglevel','error','-i',NARR_PATH,'-i',score_wav,'-filter_complex',fc,'-map','[out]','-t',f'{DURATION_SEC:.3f}','-c:a','aac','-b:a','384k',AUDIO_M4A], check=True)
print('Broadcast -14 LUFS audio master ready!')

CACHE_DIR = os.path.join(DRIVE_DIR, 'render_cache_cinema'); os.makedirs(CACHE_DIR, exist_ok=True)
seg_size = math.ceil(TOTAL_FRAMES / NUM_SEGMENTS)
all_segs, todo = [], []
for sid in range(NUM_SEGMENTS):
    s, e = sid * seg_size, min(TOTAL_FRAMES, (sid + 1) * seg_size)
    if s >= e: break
    p = os.path.join(CACHE_DIR, f'seg_{sid:03d}.mp4')
    all_segs.append((sid, s, e, p))
    if not FORCE_RERENDER and os.path.exists(p) and os.path.getsize(p) > 8192:
        print(f'  [CACHE HIT] seg_{sid:03d}.mp4')
    else:
        todo.append((sid, s, e, p))

W_SCRIPT = '''
import os, sys, json, time, base64, shutil, asyncio, subprocess
from playwright.async_api import async_playwright
if os.path.exists('/usr/share/glvnd/egl_vendor.d/10_nvidia.json'):
    os.environ['__EGL_VENDOR_LIBRARY_FILENAMES'] = '/usr/share/glvnd/egl_vendor.d/10_nvidia.json'
wid, port, w, h, fps = map(int, sys.argv[1:6])
nv, cap = sys.argv[6]=='1', sys.argv[7]=='1'
args_j, tasks = json.loads(sys.argv[8]), json.loads(sys.argv[9])
bt = ['-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-pix_fmt','yuv420p']
vc = ['-c:v','h264_nvenc','-preset','p5','-rc','vbr','-cq','19','-maxrate','45M','-bufsize','90M','-g',str(fps*2)] if nv else ['-c:v','libx264','-preset','fast','-crf','19','-maxrate','45M','-bufsize','90M','-g',str(fps*2)]
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, args=args_j)
        pg = await (await b.new_context(viewport={'width':w,'height':h})).new_page()
        await pg.goto(f'http://127.0.0.1:{port}/engine.html?w={w}&h={h}&nocaptions={0 if cap else 1}', wait_until='domcontentloaded', timeout=90000)
        await pg.wait_for_function('window.__ready===true || window.__initError!==null', timeout=90000)
        init_err = await pg.evaluate('window.__initError')
        if init_err: raise RuntimeError(f'Engine boot error: {init_err}')
        for sid, s, e, fp_out in tasks:
            tmp = f'/content/tmp_w{wid}_s{sid:03d}.mp4'
            ff = subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','image2pipe','-vcodec','mjpeg','-r',str(fps),'-i','-',*bt,*vc,tmp], stdin=subprocess.PIPE)
            t0 = time.time()
            for i in range(e - s):
                b64 = await pg.evaluate(f'window.captureFrameB64({(s+i)/fps:.5f}, 0.92)')
                ff.stdin.write(base64.b64decode(b64))
            ff.stdin.close()
            if ff.wait() != 0: raise RuntimeError(f'FFmpeg fail seg {sid}')
            shutil.move(tmp, fp_out)
            print(f'[W{wid}] Cached seg_{sid:03d}.mp4 ({time.time()-t0:.1f}s)', flush=True)
        await b.close()
asyncio.run(run())
'''
wpy = os.path.join(WORK_DIR, 'worker.py'); open(wpy, 'w').write(W_SCRIPT)
if todo:
    srv = ThreadingHTTPServer(('127.0.0.1', 0), LocalHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        buckets = [[] for _ in range(ACTIVE_WORKERS)]
        for i, it in enumerate(todo): buckets[i % ACTIVE_WORKERS].append(it)
        procs = []
        for wid, bkt in enumerate(buckets):
            if not bkt: continue
            pr = subprocess.Popen(['python3', wpy, str(wid), str(srv.server_address[1]), str(WIDTH), str(HEIGHT), str(FPS), '1' if HAS_NVENC else '0', '1' if CAPTIONS else '0', json.dumps(CHROMIUM_ARGS), json.dumps(bkt)])
            procs.append((wid, pr)); time.sleep(0.8)
        for wid, pr in procs:
            if pr.wait() != 0: raise RuntimeError(f'Worker {wid} failed — re-run to resume from Drive cache!')
    finally:
        srv.shutdown(); srv.server_close()

concat_txt = os.path.join(WORK_DIR, 'concat.txt')
open(concat_txt, 'w').write('\\n'.join(f"file '{p}'" for _, _, _, p in all_segs) + '\\n')
OUT_MASTER = os.path.join(DRIVE_DIR, ${JSON.stringify(masterName)})
local_mux = os.path.join(WORK_DIR, ${JSON.stringify(masterName)})
subprocess.run(['ffmpeg','-y','-loglevel','error','-f','concat','-safe','0','-i',concat_txt,'-i',AUDIO_M4A,'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','copy','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-movflags','+faststart','-shortest',local_mux], check=True)
shutil.copy2(local_mux, OUT_MASTER)
print(f'Saved Final Master -> {OUT_MASTER} ({os.path.getsize(OUT_MASTER)/1e6:.1f} MB)')

if MAKE_FB_1080P and WIDTH == 3840:
    fb_local = os.path.join(WORK_DIR, ${JSON.stringify(fbName)})
    fb_drive = os.path.join(DRIVE_DIR, ${JSON.stringify(fbName)})
    has_sc = HAS_NVENC and ('scale_cuda' in subprocess.run(['ffmpeg','-hide_banner','-filters'], capture_output=True, text=True).stdout)
    hw_in = ['-hwaccel','cuda','-hwaccel_output_format','cuda'] if has_sc else (['-hwaccel','cuda'] if HAS_NVENC else [])
    vf = ['-vf','scale_cuda=-2:1080'] if has_sc else ['-vf','scale=-2:1080:flags=fast_bilinear']
    vc = ['-c:v','h264_nvenc','-preset','p2','-rc','vbr','-cq','20','-maxrate','14M','-bufsize','28M'] if HAS_NVENC else ['-c:v','libx264','-preset','superfast','-crf','20','-maxrate','14M','-bufsize','28M']
    subprocess.run(['ffmpeg','-y','-loglevel','error',*hw_in,'-i',local_mux,*vf,*vc,*([] if has_sc else ['-pix_fmt','yuv420p']),'-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-c:a','copy','-movflags','+faststart',fb_local], check=True)
    shutil.copy2(fb_local, fb_drive)
    print(f'Saved Facebook 1080p Copy -> {fb_drive} ({os.path.getsize(fb_drive)/1e6:.1f} MB)')
`;

  return [makeMdCell(mdBanner), makeCodeCell(cell1), makeCodeCell(cell2), makeCodeCell(cell3), makeCodeCell(cell4), makeCodeCell(cell5), makeCodeCell(cell6), makeCodeCell(cell7)];
}

export function assembleProjectNotebooks(root, id, geminiSpecRaw = '') {
  const proj = loadNotebookProject(root, id);
  if (!proj) throw new Error('Project not found.');
  const dir = projectDir(root, id);
  const vault = readVault();
  const tpl = VIDEO_TEMPLATES.find(t => t.id === proj.templateId) || VIDEO_TEMPLATES[0];
  const effectiveEngine = tpl.engine === 'hybrid' ? proj.hybridEngine : tpl.engine;
  const isHybridFlow = tpl.usesFlowClips || (proj.flowClips && proj.flowClips.length > 0);

  // Parse Claude/Gemini visual design spec + optional bespoke Three.js chapter scenes
  let visualSpec = { accent: '#38BDF8', chapters: [] };
  if (geminiSpecRaw && effectiveEngine === 'threejs') {
    try { visualSpec = extractJsonFromText(geminiSpecRaw); } catch { /* fallback below */ }
  }
  const bespokeJs = effectiveEngine === 'threejs'
    ? (extractBespokeJsFromText(geminiSpecRaw) || extractBespokeJsFromText(proj.bespokeSceneCode || ''))
    : '';
  const chList = (proj.chapters || []).map((c, idx) => {
    const gv = (visualSpec.chapters || [])[idx] || {};
    return {
      chapter: Number(c.chapter) || (idx + 1),
      title: c.title || `${idx + 1}. Chapter ${idx + 1}`,
      palette: Array.isArray(gv.palette) && gv.palette.length === 3 ? gv.palette : ['#05070D', '#121E33', '#38BDF8'],
      motif: gv.motif || ['globe', 'bars', 'orbit', 'wave', 'grid'][idx % 5],
      kicker: gv.kicker || `ACT ${idx + 1}`,
      headline: gv.headline || c.keyMetric || c.title || proj.title,
      bullets: Array.isArray(gv.bullets) && gv.bullets.length ? gv.bullets.slice(0, 3) : [c.visualPlan || proj.topic],
    };
  });

  const ytChan = vault.youtubeChannels.find(c => c.id === proj.youtubeChannelId) || vault.youtubeChannels[0] || null;
  const fbPage = vault.facebookPages.find(p => p.id === proj.facebookPageId) || vault.facebookPages[0] || null;
  const width = proj.resolution === '1080p' ? 1920 : 3840;
  const height = proj.resolution === '1080p' ? 1080 : 2160;
  const masterName = `${proj.id}_${proj.resolution}_Master.mp4`;
  const fbName = `${proj.id}_1080p_FB.mp4`;

  // ---- MAIN COLAB NOTEBOOK (Full SKILL.md Checklist: EGL Ubuntu 24.04, port=0, BT.709, Resume Cache, Flow Hybrid!) ----
  const mdBanner = `# ${proj.title} — ${proj.resolution} Colab Studio Notebook\n\n` +
    `- **Template:** ${tpl.name} (\`${tpl.id}\`)\n` +
    `- **Engine:** \`${effectiveEngine}\`${isHybridFlow ? ' + **Google Flow Hero Clips Hybrid Integration**' : ''}\n` +
    `- **Target:** ${width}×${height} @ 30 FPS (BT.709 \`h264_nvenc\`) + Auto Full-GPU 1080p Facebook Copy\n` +
    `- **Drive Folder:** \`MyDrive/${proj.driveFolder}/\`\n` +
    `- **Selected YouTube Channel:** ${ytChan ? ytChan.name : '(configure in Notebook Videos Vault)'}\n` +
    `- **Selected Facebook Page:** ${fbPage ? `${fbPage.name} (ID: ${fbPage.pageId})` : '(configure in Notebook Videos Vault)'}\n`;

  const cell1 = `# Cell 1: Configuration, Google Drive Mount & Auto-Find / Upload Fallback
import os, glob, shutil

DRIVE_FOLDER_NAME = ${JSON.stringify(proj.driveFolder)}
PROJECT_SLUG      = ${JSON.stringify(proj.id)}
PROJECT_TITLE     = ${JSON.stringify(proj.title)}
ENGINE_MODE       = ${JSON.stringify(effectiveEngine)}
IS_FLOW_HYBRID    = ${isHybridFlow ? 'True' : 'False'}
WIDTH, HEIGHT     = ${width}, ${height}
FPS               = 30
CAPTIONS          = ${proj.captions ? 'True' : 'False'}
NUM_SEGMENTS      = 24
TEST_SECONDS      = None     # Set e.g. 20.0 for quick smoke test, None for full video
FORCE_RERENDER    = False
MAKE_FB_1080P     = True

WORK_DIR = f'/content/{PROJECT_SLUG}'
os.makedirs(WORK_DIR, exist_ok=True)

from google.colab import drive, files as colab_files
if not os.path.ismount('/content/drive'):
    drive.mount('/content/drive')
DRIVE_DIR = f'/content/drive/MyDrive/{DRIVE_FOLDER_NAME}'
os.makedirs(DRIVE_DIR, exist_ok=True)

def resolve_asset(filename, patterns):
    for d in [DRIVE_DIR, '/content']:
        p = os.path.join(d, filename)
        if os.path.exists(p) and os.path.getsize(p) > 512:
            dst = os.path.join(DRIVE_DIR, filename)
            if os.path.abspath(p) != os.path.abspath(dst): shutil.copy2(p, dst)
            return dst
    for d in [DRIVE_DIR, '/content']:
        for pat in patterns:
            hits = sorted(glob.glob(os.path.join(d, pat)))
            if hits:
                dst = os.path.join(DRIVE_DIR, filename)
                if os.path.abspath(hits[0]) != os.path.abspath(dst): shutil.copy2(hits[0], dst)
                return dst
    print(f'Missing {filename} — please upload it:')
    up = colab_files.upload()
    dst = os.path.join(DRIVE_DIR, filename)
    shutil.move(next(iter(up.keys())), dst)
    return dst

NARR_PATH  = resolve_asset(f'{PROJECT_SLUG}-narration.mp3', ['*narration*.mp3', '*.mp3'])
WORDS_PATH = resolve_asset(f'{PROJECT_SLUG}-word-timestamps.json', ['*timestamps*.json', '*.json'])
print(f'Ready: {PROJECT_TITLE} ({WIDTH}x{HEIGHT} @ {FPS}fps) | Engine={ENGINE_MODE} | FlowHybrid={IS_FLOW_HYBRID}')
`;

  const cell2 = `# Cell 2: Unlock NVIDIA GPU (Ubuntu 24.04 EGL + Blender/Manim/Playwright Dependencies)
import os, json, glob, shutil, subprocess

def run_cmd(cmd, check=True):
    return subprocess.run(cmd, check=check, text=True, capture_output=True)

smi = run_cmd(['nvidia-smi', '--query-gpu=name,memory.total', '--format=csv,noheader'], check=False) if shutil.which('nvidia-smi') else None
GPU_NAME = smi.stdout.strip().splitlines()[0] if (smi and smi.returncode == 0 and smi.stdout.strip()) else 'CPU'
print('Detected GPU:', GPU_NAME)

egl_libs = sorted(set(glob.glob('/usr/**/libEGL_nvidia.so*', recursive=True) + glob.glob('/lib/**/libEGL_nvidia.so*', recursive=True)), key=len)
icd_path = '/usr/share/glvnd/egl_vendor.d/10_nvidia.json'
if egl_libs:
    os.makedirs('/usr/share/glvnd/egl_vendor.d', exist_ok=True)
    json.dump({'file_format_version': '1.0.0', 'ICD': {'library_path': egl_libs[0]}}, open(icd_path, 'w'), indent=2)
    os.environ['__EGL_VENDOR_LIBRARY_FILENAMES'] = icd_path
    os.environ['__NV_PRIME_RENDER_OFFLOAD'] = '1'
    os.environ['__GLX_VENDOR_LIBRARY_NAME'] = 'nvidia'
    print('NVIDIA EGL registered ->', egl_libs[0])

run_cmd(['apt-get', '-qq', 'update'], check=False)
run_cmd(['apt-get', '-qq', 'install', '-y', 'ffmpeg', 'fonts-noto-core', 'libegl1', 'libgl1', 'libgles2', 'libgbm1', 'libnss3', 'libatk-bridge2.0-0', 'libxkbcommon0', 'libgtk-3-0'], check=False)
run_cmd(['pip', 'install', '-q', 'playwright', 'pillow', 'numpy'])
run_cmd(['playwright', 'install', 'chromium'])
run_cmd(['playwright', 'install-deps', 'chromium'], check=False)

if ENGINE_MODE == 'blender':
    run_cmd(['apt-get', '-qq', 'install', '-y', 'blender'], check=False)
    print('Blender version:', run_cmd(['blender', '--version'], check=False).stdout.splitlines()[:1])
elif ENGINE_MODE == 'manim':
    run_cmd(['apt-get', '-qq', 'install', '-y', 'libcairo2-dev', 'libpango1.0-dev'], check=False)
    run_cmd(['pip', 'install', '-q', 'manim'], check=False)

HAS_NVENC = 'h264_nvenc' in run_cmd(['ffmpeg', '-hide_banner', '-encoders'], check=False).stdout and GPU_NAME != 'CPU'
ACTIVE_WORKERS = 6 if 'A100' in GPU_NAME.upper() else (4 if 'L4' in GPU_NAME.upper() else (3 if 'T4' in GPU_NAME.upper() else 2))
print(f'NVENC={HAS_NVENC} | Workers={ACTIVE_WORKERS}')
`;

  const cell3 = `# Cell 3: Cache Three.js r165, Designer Fonts & Process Google Flow Hero Clips into 6x6 GPU Atlases
import os, glob, json, shutil, time, urllib.request, subprocess

THREE_VER = '0.165.0'
THREE_FILES = [
    'build/three.module.js', 'examples/jsm/postprocessing/EffectComposer.js', 'examples/jsm/postprocessing/RenderPass.js',
    'examples/jsm/postprocessing/ShaderPass.js', 'examples/jsm/postprocessing/MaskPass.js', 'examples/jsm/postprocessing/Pass.js',
    'examples/jsm/postprocessing/UnrealBloomPass.js', 'examples/jsm/postprocessing/OutputPass.js',
    'examples/jsm/shaders/CopyShader.js', 'examples/jsm/shaders/LuminosityHighPassShader.js', 'examples/jsm/shaders/OutputShader.js',
]
GF = 'https://github.com/google/fonts/raw/main/ofl/'
FONTS = {
    'CormorantGaramond.ttf': GF + 'cormorantgaramond/CormorantGaramond%5Bwght%5D.ttf',
    'CormorantGaramond-Italic.ttf': GF + 'cormorantgaramond/CormorantGaramond-Italic%5Bwght%5D.ttf',
    'Inter.ttf': GF + 'inter/Inter%5Bopsz,wght%5D.ttf',
    'JetBrainsMono.ttf': GF + 'jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf',
    'NotoSansDevanagari.ttf': GF + 'notosansdevanagari/NotoSansDevanagari%5Bwdth%2Cwght%5D.ttf',
}

def _dl(url):
    for k in range(4):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'NotebookVideos/1.0'}), timeout=60).read()
        except Exception:
            time.sleep(3 * (k + 1))
    raise RuntimeError('Failed: ' + url)

for f in THREE_FILES:
    dst = os.path.join(WORK_DIR, f.replace('build/', 'lib/').replace('examples/jsm/', 'lib/addons/'))
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if not (os.path.exists(dst) and os.path.getsize(dst) > 200):
        open(dst, 'wb').write(_dl(f'https://unpkg.com/three@{THREE_VER}/{f}'))

fdir = os.path.join(WORK_DIR, 'fonts'); os.makedirs(fdir, exist_ok=True)
for name, url in FONTS.items():
    dst = os.path.join(fdir, name)
    if not (os.path.exists(dst) and os.path.getsize(dst) > 50000):
        open(dst, 'wb').write(_dl(url))

# Process Google Flow 3-10s AI video clips (DRIVE_DIR/flow_clips/*.mp4) into crisp 8x8 GPU atlases (-an strips Flow audio!)
FLOW_ATLAS_MAP = {}
FLOW_ATLAS_META = {}
flow_src_dir = os.path.join(DRIVE_DIR, 'flow_clips')
atlas_dir = os.path.join(WORK_DIR, 'flow_atlases'); os.makedirs(atlas_dir, exist_ok=True)
if os.path.exists(flow_src_dir):
    for mp4 in sorted(glob.glob(os.path.join(flow_src_dir, '*.mp4'))):
        stem = os.path.splitext(os.path.basename(mp4))[0]
        out_jpg = os.path.join(atlas_dir, f'{stem}_atlas.jpg')
        probe = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', mp4], capture_output=True, text=True)
        clip_dur = max(3.0, min(12.0, float(probe.stdout.strip() or '6.0'))) if probe.returncode == 0 else 6.0
        atlas_fps = round(64.0 / clip_dur, 3)
        subprocess.run([
            'ffmpeg', '-y', '-loglevel', 'error', '-an', '-i', mp4,
            '-vf', f'fps={atlas_fps},scale=512:288:force_original_aspect_ratio=increase,crop=512:288,tile=8x8',
            '-frames:v', '1', '-q:v', '2', out_jpg,
        ], check=True)
        FLOW_ATLAS_MAP[stem] = f'flow_atlases/{stem}_atlas.jpg'
        FLOW_ATLAS_META[stem] = {'url': f'flow_atlases/{stem}_atlas.jpg', 'duration': round(clip_dur, 2), 'cols': 8, 'rows': 8, 'frames': 64}
        print(f'  [FLOW ATLAS 8x8] {stem}.mp4 ({clip_dur:.1f}s @ {atlas_fps}fps) -> {out_jpg}')

print('Assets cached ✓ | Flow AI clips ready:', len(FLOW_ATLAS_MAP))
`;

  const cell4 = `# Cell 4: Audit Timestamps, Build Clean SRT & Compile Chapter Visual Spec
import json, re, os

PUA = re.compile('[\\ue000-\\uf8ff]')
CHAPTER_VISUALS = ${JSON.stringify(chList, null, 2)}
FLOW_CLIPS_PLAN = ${JSON.stringify(proj.flowClips || [], null, 2)}

raw = json.load(open(WORDS_PATH, encoding='utf-8'))
words = []
for w in raw.get('words', []):
    txt = PUA.sub('', str(w.get('word', ''))).strip()
    if txt:
        words.append({'word': txt, 'start': float(w['start']), 'end': float(w['end']), 'chapter': int(w.get('chapter', 1))})
for i, w in enumerate(words):
    if i and w['start'] < words[i - 1]['start']: w['start'] = words[i - 1]['start']
    if w['end'] - w['start'] < 0.06: w['end'] = w['start'] + 0.14

lines, cur = [], []
def _flush():
    if cur:
        lines.append({'s': cur[0]['start'], 'e': cur[-1]['end'], 'w': [[x['word'], round(x['start'], 3), round(x['end'], 3)] for x in cur]})
for w in words:
    if cur and (w['start'] - cur[-1]['end'] > 0.9 or len(' '.join(x['word'] for x in cur + [w])) > 46):
        _flush(); cur = []
    cur.append(w)
    if w['word'][-1:] in '.?!' and len(' '.join(x['word'] for x in cur)) > 18:
        _flush(); cur = []
_flush()
for i, ln in enumerate(lines):
    nxt = lines[i + 1]['s'] if i + 1 < len(lines) else ln['e'] + 1.0
    ln['e'] = round(min(nxt - 0.02, ln['e'] + 0.55), 3)

total = float(raw.get('totalDuration') or raw['chapters'][-1]['end'])
DOC_DATA = {
    'title': PROJECT_TITLE,
    'total': total,
    'chapters': raw['chapters'],
    'visuals': CHAPTER_VISUALS,
    'flowClips': FLOW_CLIPS_PLAN,
    'flowAtlases': FLOW_ATLAS_MAP,
    'flowAtlasMeta': FLOW_ATLAS_META,
    'captions': lines if CAPTIONS else [],
}
json.dump(DOC_DATA, open(os.path.join(WORK_DIR, 'data.json'), 'w', encoding='utf-8'), ensure_ascii=False)
DURATION_SEC = float(TEST_SECONDS) if TEST_SECONDS else total
TOTAL_FRAMES = int(round(DURATION_SEC * FPS))
print(f'Audited {len(words)} words | {len(raw["chapters"])} chapters | {DURATION_SEC:.2f}s ({TOTAL_FRAMES:,} frames)')
`;

  const engineHtml = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,">
<title>${proj.title}</title>
<style>
  @font-face { font-family: 'Cormorant'; src: url('fonts/CormorantGaramond.ttf'); font-weight: 300 700; }
  @font-face { font-family: 'Inter'; src: url('fonts/Inter.ttf'); font-weight: 100 900; }
  @font-face { font-family: 'JBMono'; src: url('fonts/JetBrainsMono.ttf'); font-weight: 100 800; }
  @font-face { font-family: 'NotoDeva'; src: url('fonts/NotoSansDevanagari.ttf'); font-weight: 100 900; }
  html, body { margin: 0; padding: 0; background: #000; overflow: hidden; }
  canvas { position: absolute; left: 0; top: 0; }
</style>
<script type="importmap">{ "imports": { "three": "./lib/three.module.js", "three/addons/": "./lib/addons/" } }</script>
</head><body><canvas id="gl"></canvas><canvas id="hud"></canvas>
<script>window.__ready=false;window.__initError=null;window.__noCaptions=false;</script>
<script src="bespoke_scenes.js"></script>
<script type="module" src="engine.js"></script></body></html>`;

  const engineJs = `import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const clamp = (x, a=0, b=1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const hex = h => [parseInt(h.slice(1,3),16)/255, parseInt(h.slice(3,5),16)/255, parseInt(h.slice(5,7),16)/255];

async function boot() {
  const params = new URLSearchParams(location.search);
  let W = parseInt(params.get('w') || '1920', 10), H = parseInt(params.get('h') || '1080', 10);
  if (params.get('nocaptions') === '1') window.__noCaptions = true;
  const glC = document.getElementById('gl'), hudC = document.getElementById('hud');
  const ctx = hudC.getContext('2d', { alpha: false });
  const renderer = new THREE.WebGLRenderer({ canvas: glC, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.AgXToneMapping;

  await Promise.allSettled(['600 48px "Cormorant"','600 32px "Inter"','600 28px "JBMono"','600 40px "NotoDeva"'].map(f => document.fonts.load(f)));
  const D = await fetch('data.json').then(r => r.json());

  // Load any Google Flow 6x6 video atlases
  const loader = new THREE.TextureLoader();
  const flowTex = {};
  await Promise.all(Object.entries(D.flowAtlases || {}).map(([k, u]) => new Promise(res => {
    loader.load(u, t => { t.colorSpace = THREE.SRGBColorSpace; flowTex[k] = t; res(); }, undefined, () => res());
  })));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, W / H, 0.1, 100);
  camera.position.set(0, 0, 10.5);
  const dirLight = new THREE.DirectionalLight('#FFF5E0', 2.2);
  dirLight.position.set(5, 7, 8);
  scene.add(new THREE.AmbientLight('#CBD5E1', 0.9), dirLight);

  // Volumetric FBM backdrop shader
  const bgScene = new THREE.Scene(), bgCam = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  const bgMat = new THREE.ShaderMaterial({
    depthWrite: false, depthTest: false,
    uniforms: { uTime:{value:0}, uDeep:{value:new THREE.Color('#05070D')}, uMid:{value:new THREE.Color('#121E33')}, uGlow:{value:new THREE.Color('#38BDF8')} },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.999,1.0); }',
    fragmentShader: 'precision highp float; varying vec2 vUv; uniform float uTime; uniform vec3 uDeep,uMid,uGlow; void main(){ vec2 p=vUv-0.5; float r=length(p); float w=0.5+0.5*sin(p.x*6.0+uTime*0.3)*cos(p.y*5.0-uTime*0.2); vec3 col=mix(uDeep,uMid,smoothstep(0.85,0.05,r)*(0.6+0.4*w))+uGlow*0.18*smoothstep(0.9,0.1,r)*w; gl_FragColor=vec4(col,1.0); }'
  });
  bgScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2), bgMat));

  // Hero 3D procedural sculpture + optional Bespoke Claude/Gemini Chapter Scenes + 3-10s Flow AI Clip Compositor
  const heroGroup = new THREE.Group(); scene.add(heroGroup);
  const fallbackGroup = new THREE.Group(); heroGroup.add(fallbackGroup);
  const torus = new THREE.Mesh(new THREE.TorusKnotGeometry(1.45, 0.36, 160, 28, 2, 3), new THREE.MeshStandardMaterial({ color: '#38BDF8', roughness: 0.25, metalness: 0.72, wireframe: true }));
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 1), new THREE.MeshStandardMaterial({ color: '#F59E0B', roughness: 0.3, metalness: 0.6 }));
  fallbackGroup.add(torus, core);
  fallbackGroup.position.set(-1.65, 0.2, 0);

  // Build bespoke per-chapter 3D scenes authored by Claude / Gemini Browser if present
  const bespokeChapters = {};
  window.__bespokeErrors = [];
  const bespokeApi = window.__BESPOKE_SCENES__;
  if (bespokeApi && typeof bespokeApi.build === 'function') {
    (D.chapters || []).forEach((_, idx) => {
      try {
        const g = new THREE.Group();
        g.visible = false;
        heroGroup.add(g);
        const vis = (D.visuals || [])[idx] || {};
        const st = bespokeApi.build(THREE, g, idx, vis) || {};
        bespokeChapters[idx] = { group: g, state: st };
      } catch (err) {
        window.__bespokeErrors.push('ch' + idx + ': ' + String(err));
        console.warn('Bespoke chapter build fallback', idx, err);
      }
    });
  }
  window.__bespokeCount = Object.keys(bespokeChapters).length;

  const flowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTex:{value:null}, uHas:{value:0}, uFrame:{value:0}, uOpacity:{value:0}, uCols:{value:8.0}, uRows:{value:8.0} },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'precision highp float; varying vec2 vUv; uniform sampler2D uTex; uniform float uHas,uFrame,uOpacity,uCols,uRows; void main(){ if(uHas<0.5||uOpacity<0.01) discard; float total=uCols*uRows; float i=clamp(floor(uFrame),0.0,total-1.0); float c=mod(i,uCols), r=(uRows-1.0)-floor(i/uCols); vec2 uv=vec2((c+vUv.x)/uCols,(r+vUv.y)/uRows); vec3 col=texture2D(uTex,uv).rgb; gl_FragColor=vec4(col,uOpacity); }'
  });
  const flowScreen = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 2.925), flowMat);
  flowScreen.position.set(-1.55, 0.22, 0.45);
  scene.add(flowScreen);

  const composer = new EffectComposer(renderer);
  const p0 = new RenderPass(bgScene, bgCam); p0.clear = true;
  const p1 = new RenderPass(scene, camera); p1.clear = false; p1.clearDepth = true;
  composer.addPass(p0); composer.addPass(p1);
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.30, 0.50, 0.80));
  composer.addPass(new OutputPass());
  hudC.width = W; hudC.height = H;

  window.getGPUInfo = () => { const gl=renderer.getContext(); const d=gl.getExtension('WEBGL_debug_renderer_info'); return { renderer: d?gl.getParameter(d.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER) }; };

  window.renderAtTime = (t) => {
    let chIdx = 0;
    for (let i = 0; i < D.chapters.length; i++) if (t >= D.chapters[i].start) chIdx = i;
    const chStart = D.chapters[chIdx]?.start || 0;
    const localT = Math.max(0, t - chStart);
    const vis = (D.visuals || [])[chIdx] || { palette:['#05070D','#121E33','#38BDF8'], kicker:'ACT', headline:D.title, bullets:[] };
    bgMat.uniforms.uTime.value = t;
    bgMat.uniforms.uDeep.value.setRGB(...hex(vis.palette[0]));
    bgMat.uniforms.uMid.value.setRGB(...hex(vis.palette[1]));
    bgMat.uniforms.uGlow.value.setRGB(...hex(vis.palette[2]));

    // Update bespoke 3D scene for active chapter (or fallback sculpture)
    const activeBespoke = bespokeChapters[chIdx];
    Object.entries(bespokeChapters).forEach(([k, entry]) => { entry.group.visible = (Number(k) === chIdx); });
    if (activeBespoke) {
      fallbackGroup.visible = false;
      try { bespokeApi.update?.(chIdx, t, localT, activeBespoke.state, camera); } catch {}
    } else {
      fallbackGroup.visible = true;
      torus.rotation.set(t * 0.25, t * 0.35, 0);
      core.rotation.set(-t * 0.3, t * 0.2, 0);
    }

    // Check if a 3-10s Google Flow AI video clip is scheduled at this exact moment in the chapter
    let activeClip = null, clipAlpha = 0, clipElapsed = 0, clipDur = 6.0;
    for (const fc of (D.flowClips || [])) {
      if (Number(fc.chapter) !== chIdx + 1 || !flowTex[fc.id]) continue;
      const meta = (D.flowAtlasMeta || {})[fc.id] || { duration: Number(fc.durationSec) || 6, cols: 8, rows: 8, frames: 64 };
      const startOff = Number(fc.startOffsetSec ?? 6);
      const dur = Math.max(3, Math.min(10, Number(fc.durationSec) || meta.duration || 6));
      if (localT >= startOff && localT <= startOff + dur) {
        activeClip = { fc, meta };
        clipElapsed = localT - startOff;
        clipDur = dur;
        const fade = 0.45;
        clipAlpha = Math.min(smooth(clipElapsed / fade), smooth((dur - clipElapsed) / fade));
        break;
      }
    }

    let hideDossierForFullBleed = false;
    if (activeClip && clipAlpha > 0.01) {
      const { fc, meta } = activeClip;
      const placement = fc.placement || 'full-bleed';
      flowMat.uniforms.uTex.value = flowTex[fc.id];
      flowMat.uniforms.uHas.value = 1;
      flowMat.uniforms.uCols.value = meta.cols || 8;
      flowMat.uniforms.uRows.value = meta.rows || 8;
      flowMat.uniforms.uFrame.value = clamp(clipElapsed / Math.max(0.1, clipDur), 0, 0.999) * ((meta.frames || 64) - 1);
      if (placement === 'full-bleed') {
        flowScreen.position.set(0, 0, 1.4);
        flowScreen.scale.set(2.55, 2.55, 1);
        flowMat.uniforms.uOpacity.value = 0.96 * clipAlpha;
        heroGroup.visible = clipAlpha < 0.85;
        hideDossierForFullBleed = clipAlpha > 0.55;
      } else if (placement === 'background-blend') {
        flowScreen.position.set(0, 0, -2.5);
        flowScreen.scale.set(3.2, 3.2, 1);
        flowMat.uniforms.uOpacity.value = 0.42 * clipAlpha;
        heroGroup.visible = true;
      } else if (placement === 'pip-left') {
        flowScreen.position.set(-2.35, -0.35, 1.1);
        flowScreen.scale.set(0.76, 0.76, 1);
        flowMat.uniforms.uOpacity.value = 0.96 * clipAlpha;
        heroGroup.visible = true;
      } else {
        // split-left
        flowScreen.position.set(-1.75, 0.15, 0.85);
        flowScreen.scale.set(1.02, 1.02, 1);
        flowMat.uniforms.uOpacity.value = 0.96 * clipAlpha;
        heroGroup.visible = clipAlpha < 0.7;
      }
    } else {
      flowMat.uniforms.uOpacity.value = 0;
      heroGroup.visible = true;
    }

    composer.render();
    ctx.drawImage(glC, 0, 0, W, H);
    const S = W / 3840;

    if (!window.__thumbMode) {
      // Top bar + Dossier card + Word-highlight captions (Latin + Devanagari Nepali font stack)
      ctx.fillStyle = vis.palette[2]; ctx.font = \`600 \${Math.round(25*S)}px "JBMono", "NotoDeva", sans-serif\`; ctx.textAlign='left'; ctx.textBaseline='middle';
      ctx.fillText(\`ACT \${chIdx+1} / \${D.chapters.length}  ·  \${D.chapters[chIdx].title.toUpperCase()}\`, 110*S, 74*S);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(110*S, 108*S, W-220*S, 3*S);
      ctx.fillStyle = vis.palette[2]; ctx.fillRect(110*S, 108*S, (W-220*S)*clamp(t/D.total), 3*S);

      if (!hideDossierForFullBleed) {
        const rx = W*0.54, ry = H*0.24, rw = W*0.40, rh = 440*S;
        ctx.fillStyle = 'rgba(8,11,20,0.86)'; ctx.fillRect(rx, ry, rw, rh);
        ctx.fillStyle = vis.palette[2]; ctx.fillRect(rx, ry, 7*S, rh);
        ctx.font = \`600 \${Math.round(26*S)}px "JBMono", "NotoDeva", sans-serif\`; ctx.fillText(vis.kicker || '', rx+44*S, ry+58*S);
        ctx.fillStyle = '#F4F0E8'; ctx.font = \`700 \${Math.round(62*S)}px "Cormorant", "NotoDeva", serif\`;
        ctx.fillText(vis.headline || D.title, rx+44*S, ry+142*S, rw-80*S);
        ctx.font = \`400 \${Math.round(29*S)}px "Inter", "NotoDeva", sans-serif\`; ctx.fillStyle = 'rgba(225,232,245,0.9)';
        (vis.bullets || []).slice(0,3).forEach((b, i) => ctx.fillText('◆  ' + b, rx+44*S, ry+230*S + i*64*S, rw-80*S));
      }

      if (!window.__noCaptions && D.captions) {
        const hit = D.captions.find(ln => t >= ln.s - 0.05 && t <= ln.e + 0.05);
        if (hit) {
          ctx.font = \`600 \${Math.round(52*S)}px "Inter", "NotoDeva", sans-serif\`;
          const full = hit.w.map(x => x[0]).join(' ');
          const tw = ctx.measureText(full).width;
          ctx.fillStyle = 'rgba(5,8,14,0.82)'; ctx.fillRect((W-tw)/2 - 38*S, H*0.84, tw+76*S, 94*S);
          let cx = (W-tw)/2;
          for (const [w, ws, we] of hit.w) {
            ctx.fillStyle = (t >= ws-0.03 && t <= we+0.08) ? '#FBBF24' : '#F4F0E8';
            ctx.fillText(w, cx, H*0.84 + 48*S);
            cx += ctx.measureText(w + ' ').width;
          }
        }
      }
    } else {
      ctx.fillStyle = 'rgba(4,6,12,0.72)'; ctx.fillRect(W*0.44, 0, W*0.56, H);
      ctx.fillStyle = '#FFFFFF'; ctx.font = \`700 \${Math.round(150*S)}px "Cormorant"\`; ctx.textAlign='left';
      ctx.fillText(D.title.slice(0, 28), W*0.47, H*0.48, W*0.48);
    }
  };
  window.captureFrameB64 = (t, q=0.92) => { window.renderAtTime(t); return hudC.toDataURL('image/jpeg', q).split(',')[1]; };
  window.renderThumbnailB64 = (v, sec) => { window.__thumbMode=v; window.__noCaptions=true; const b=window.captureFrameB64(sec,0.96); window.__thumbMode=0; window.__noCaptions=false; return b; };
  window.renderAtTime(5.0); window.__ready = true;
}
boot().catch(e => { window.__initError = String(e); });`;

  const cell5 = `# Cell 5: Write Dual-Canvas 4K Engine (Authored by Claude + Gemini Browser + SKILL.md Harness)
import hashlib, os

ENGINE_FILES = {
    'engine.html': ${JSON.stringify(engineHtml)},
    'engine.js': ${JSON.stringify(engineJs)},
    'bespoke_scenes.js': ${JSON.stringify(bespokeJs || '// Procedural fallback scenes active (no bespoke override)')},
}
GEMINI_EXTRA_CODE = ${JSON.stringify(geminiSpecRaw || '')}
if GEMINI_EXTRA_CODE and ENGINE_MODE in ('blender', 'manim'):
    open(os.path.join(WORK_DIR, 'gemini_visual_module.py'), 'w', encoding='utf-8').write(GEMINI_EXTRA_CODE)

h = hashlib.sha256()
for fn, txt in ENGINE_FILES.items():
    open(os.path.join(WORK_DIR, fn), 'w', encoding='utf-8').write(txt)
    h.update(txt.encode())
ENGINE_HASH = h.hexdigest()[:16]
print('Engine ready ✓ | Hash:', ENGINE_HASH)
`;

  const cell6 = `# Cell 6: Pre-Flight GPU Check & 6-Still Visual Verification Contact Sheet
import io, os, json, base64, threading, subprocess
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from IPython.display import display, Image as IPyImage

CHROMIUM_ARGS = [
    '--headless=new', '--use-gl=angle', '--use-angle=gl-egl', '--ozone-platform=headless',
    '--enable-webgl', '--enable-gpu-rasterization', '--ignore-gpu-blocklist',
    '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio',
]

class LocalHandler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw): super().__init__(*a, directory=WORK_DIR, **kw)
    def log_message(self, *a): pass

PREV_SCRIPT = '''
import io, os, sys, json, base64, asyncio
import numpy as np
from PIL import Image
from playwright.async_api import async_playwright
if os.path.exists('/usr/share/glvnd/egl_vendor.d/10_nvidia.json'):
    os.environ['__EGL_VENDOR_LIBRARY_FILENAMES'] = '/usr/share/glvnd/egl_vendor.d/10_nvidia.json'
port, drive_dir, args_j, times_j = int(sys.argv[1]), sys.argv[2], json.loads(sys.argv[3]), json.loads(sys.argv[4])
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, args=args_j)
        pg = await (await b.new_context(viewport={'width':1920,'height':1080})).new_page()
        await pg.goto(f'http://127.0.0.1:{port}/engine.html?w=1920&h=1080', wait_until='domcontentloaded', timeout=60000)
        await pg.wait_for_function('window.__ready===true || window.__initError!==null', timeout=60000)
        init_err = await pg.evaluate('window.__initError')
        if init_err: raise RuntimeError(f'Engine boot error: {init_err}')
        print('WebGL GPU:', await pg.evaluate('window.getGPUInfo()'), '| Bespoke 3D chapters:', await pg.evaluate('window.__bespokeCount || 0'), '| Errors:', await pg.evaluate('window.__bespokeErrors || []'), flush=True)
        imgs = []
        for idx, sec in enumerate(times_j):
            im = Image.open(io.BytesIO(base64.b64decode(await pg.evaluate(f'window.captureFrameB64({sec:.2f},0.94)')))).convert('RGB')
            std = float(np.asarray(im, dtype=np.float32).std())
            assert std > 5.0, f'Blank preview at t={sec}'
            imgs.append(im)
            print(f'  [OK] still {idx+1} t={sec:.1f}s std={std:.1f}', flush=True)
        await b.close()
    sheet = Image.new('RGB', (1920, 1620), (6,8,12))
    for i, im in enumerate(imgs[:6]):
        r, c = divmod(i, 2)
        sheet.paste(im.resize((960, 540)), (c*960, r*540))
    sheet.save(os.path.join(drive_dir, 'contact_sheet.jpg'), quality=92)
asyncio.run(run())
'''
prev_py = os.path.join(WORK_DIR, 'prev.py'); open(prev_py, 'w').write(PREV_SCRIPT)
times = [round(DURATION_SEC * f, 1) for f in [0.05, 0.22, 0.40, 0.58, 0.76, 0.92]]
srv = ThreadingHTTPServer(('127.0.0.1', 0), LocalHandler)
threading.Thread(target=srv.serve_forever, daemon=True).start()
try:
    pr = subprocess.Popen(['python3', prev_py, str(srv.server_address[1]), DRIVE_DIR, json.dumps(CHROMIUM_ARGS), json.dumps(times)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    for ln in pr.stdout: print(ln, end='', flush=True)
    if pr.wait() != 0: raise RuntimeError('Preview failed!')
finally:
    srv.shutdown(); srv.server_close()
display(IPyImage(filename=os.path.join(DRIVE_DIR, 'contact_sheet.jpg'), width=900))
`;

  const cell7 = `# Cell 7: Sidechain-Ducked -14 LUFS 384k Broadcast Audio Master + Parallel 4K Render & Auto 1080p FB Copy
import os, math, json, time, wave, shutil, threading, subprocess
import numpy as np
from http.server import ThreadingHTTPServer

# 1. Procedural ambient documentary score + FFmpeg sidechaincompress ducking
sr = 48000
n_samp = int((DURATION_SEC + 1.0) * sr)
t_arr = np.arange(n_samp, dtype=np.float32) / sr
pad = (0.35 * np.sin(2*np.pi*110*t_arr) + 0.22 * np.sin(2*np.pi*165*t_arr) + 0.16 * np.sin(2*np.pi*220*t_arr)) * (0.75 + 0.25*np.sin(2*np.pi*0.12*t_arr))
stereo = np.stack([pad, pad * 0.96], axis=1)
score_wav = os.path.join(WORK_DIR, 'score.wav')
with wave.open(score_wav, 'wb') as wf:
    wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(sr)
    wf.writeframes(np.clip(stereo * 24000, -32767, 32767).astype(np.int16).tobytes())

AUDIO_M4A = os.path.join(WORK_DIR, 'master_audio.m4a')
fc = '[0:a]aformat=sample_rates=48000:channel_layouts=stereo,highpass=f=65,apad=pad_dur=2,loudnorm=I=-15.5:TP=-1.5:LRA=10,asplit=2[v][sc];[1:a]volume=0.26[b];[b][sc]sidechaincompress=threshold=0.018:ratio=4.5:attack=35:release=650[d];[v][d]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.2:LRA=11[out]'
subprocess.run(['ffmpeg','-y','-loglevel','error','-i',NARR_PATH,'-i',score_wav,'-filter_complex',fc,'-map','[out]','-t',f'{DURATION_SEC:.3f}','-c:a','aac','-b:a','384k',AUDIO_M4A], check=True)

# 2. Resumable 24-segment parallel 4K BT.709 render
CACHE_DIR = os.path.join(DRIVE_DIR, 'render_cache'); os.makedirs(CACHE_DIR, exist_ok=True)
seg_size = math.ceil(TOTAL_FRAMES / NUM_SEGMENTS)
all_segs, todo = [], []
for sid in range(NUM_SEGMENTS):
    s, e = sid * seg_size, min(TOTAL_FRAMES, (sid + 1) * seg_size)
    if s >= e: break
    p = os.path.join(CACHE_DIR, f'seg_{sid:03d}.mp4')
    all_segs.append((sid, s, e, p))
    if not FORCE_RERENDER and os.path.exists(p) and os.path.getsize(p) > 8192:
        print(f'  [CACHE HIT] seg_{sid:03d}.mp4')
    else:
        todo.append((sid, s, e, p))

W_SCRIPT = '''
import os, sys, json, time, base64, shutil, asyncio, subprocess
from playwright.async_api import async_playwright
if os.path.exists('/usr/share/glvnd/egl_vendor.d/10_nvidia.json'):
    os.environ['__EGL_VENDOR_LIBRARY_FILENAMES'] = '/usr/share/glvnd/egl_vendor.d/10_nvidia.json'
wid, port, w, h, fps = map(int, sys.argv[1:6])
nv, cap = sys.argv[6]=='1', sys.argv[7]=='1'
args_j, tasks = json.loads(sys.argv[8]), json.loads(sys.argv[9])
bt = ['-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-pix_fmt','yuv420p']
vc = ['-c:v','h264_nvenc','-preset','p5','-rc','vbr','-cq','19','-maxrate','45M','-bufsize','90M','-g',str(fps*2)] if nv else ['-c:v','libx264','-preset','fast','-crf','19','-maxrate','45M','-bufsize','90M','-g',str(fps*2)]
async def run():
    async with async_playwright() as p:
        b = await p.chromium.launch(headless=True, args=args_j)
        pg = await (await b.new_context(viewport={'width':w,'height':h})).new_page()
        await pg.goto(f'http://127.0.0.1:{port}/engine.html?w={w}&h={h}&nocaptions={0 if cap else 1}', wait_until='domcontentloaded', timeout=90000)
        await pg.wait_for_function('window.__ready===true || window.__initError!==null', timeout=90000)
        init_err = await pg.evaluate('window.__initError')
        if init_err: raise RuntimeError(f'Engine boot error: {init_err}')
        for sid, s, e, fp_out in tasks:
            tmp = f'/content/tmp_w{wid}_s{sid:03d}.mp4'
            ff = subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','image2pipe','-vcodec','mjpeg','-r',str(fps),'-i','-',*bt,*vc,tmp], stdin=subprocess.PIPE)
            t0 = time.time()
            for i in range(e - s):
                b64 = await pg.evaluate(f'window.captureFrameB64({(s+i)/fps:.5f}, 0.92)')
                ff.stdin.write(base64.b64decode(b64))
            ff.stdin.close()
            if ff.wait() != 0: raise RuntimeError(f'FFmpeg fail seg {sid}')
            shutil.move(tmp, fp_out)
            print(f'[W{wid}] Cached seg_{sid:03d}.mp4 ({time.time()-t0:.1f}s)', flush=True)
        await b.close()
asyncio.run(run())
'''
wpy = os.path.join(WORK_DIR, 'worker.py'); open(wpy, 'w').write(W_SCRIPT)
if todo:
    srv = ThreadingHTTPServer(('127.0.0.1', 0), LocalHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        buckets = [[] for _ in range(ACTIVE_WORKERS)]
        for i, it in enumerate(todo): buckets[i % ACTIVE_WORKERS].append(it)
        procs = []
        for wid, bkt in enumerate(buckets):
            if not bkt: continue
            pr = subprocess.Popen(['python3', wpy, str(wid), str(srv.server_address[1]), str(WIDTH), str(HEIGHT), str(FPS), '1' if HAS_NVENC else '0', '1' if CAPTIONS else '0', json.dumps(CHROMIUM_ARGS), json.dumps(bkt)])
            procs.append((wid, pr)); time.sleep(1.0)
        for wid, pr in procs:
            if pr.wait() != 0: raise RuntimeError(f'Worker {wid} failed — re-run to resume from Drive cache!')
    finally:
        srv.shutdown(); srv.server_close()

concat_txt = os.path.join(WORK_DIR, 'concat.txt')
open(concat_txt, 'w').write('\\n'.join(f"file '{p}'" for _, _, _, p in all_segs) + '\\n')
OUT_MASTER = os.path.join(DRIVE_DIR, ${JSON.stringify(masterName)})
local_mux = os.path.join(WORK_DIR, ${JSON.stringify(masterName)})
subprocess.run(['ffmpeg','-y','-loglevel','error','-f','concat','-safe','0','-i',concat_txt,'-i',AUDIO_M4A,'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','copy','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-movflags','+faststart','-shortest',local_mux], check=True)
shutil.copy2(local_mux, OUT_MASTER)
print('Saved Final Master ->', OUT_MASTER)

if MAKE_FB_1080P and WIDTH == 3840:
    fb_local = os.path.join(WORK_DIR, ${JSON.stringify(fbName)})
    fb_drive = os.path.join(DRIVE_DIR, ${JSON.stringify(fbName)})
    has_sc = HAS_NVENC and ('scale_cuda' in subprocess.run(['ffmpeg','-hide_banner','-filters'], capture_output=True, text=True).stdout)
    hw_in = ['-hwaccel','cuda','-hwaccel_output_format','cuda'] if has_sc else (['-hwaccel','cuda'] if HAS_NVENC else [])
    vf = ['-vf','scale_cuda=-2:1080'] if has_sc else ['-vf','scale=-2:1080:flags=fast_bilinear']
    vc = ['-c:v','h264_nvenc','-preset','p2','-rc','vbr','-cq','20','-maxrate','14M','-bufsize','28M'] if HAS_NVENC else ['-c:v','libx264','-preset','superfast','-crf','20','-maxrate','14M','-bufsize','28M']
    subprocess.run(['ffmpeg','-y','-loglevel','error',*hw_in,'-i',local_mux,*vf,*vc,*([] if has_sc else ['-pix_fmt','yuv420p']),'-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-c:a','copy','-movflags','+faststart',fb_local], check=True)
    shutil.copy2(fb_local, fb_drive)
    print('Saved Facebook 1080p copy ->', fb_drive)
`;

  if (effectiveEngine === 'cinema-kinetics') {
    try { zipProjectCinemaImages(root, proj.id); } catch { /* ok if no stills yet */ }
  }
  const mainCells = effectiveEngine === 'cinema-kinetics'
    ? buildCinemaKineticsCells(proj, tpl, masterName, fbName, width, height, ytChan, fbPage)
    : [makeMdCell(mdBanner), makeCodeCell(cell1), makeCodeCell(cell2), makeCodeCell(cell3), makeCodeCell(cell4), makeCodeCell(cell5), makeCodeCell(cell6), makeCodeCell(cell7)];

  const mainNb = {
    nbformat: 4, nbformat_minor: 5,
    metadata: { colab: { provenance: [], gpuType: 'L4' }, accelerator: 'GPU', kernelspec: { name: 'python3', display_name: 'Python 3' }, language_info: { name: 'python' } },
    cells: mainCells,
  };
  validateNotebookPython(mainNb, `${proj.id}_main`);
  writeAtomic(path.join(dir, `${proj.id}_4K_Colab.ipynb`), JSON.stringify(mainNb, null, 1));

  // ---- PRE-CONFIGURED YOUTUBE UPLOADER (Wired to Selected YouTube Channel from Vault) ----
  const ytCell = `# Pre-Configured Direct Drive -> YouTube 4K Uploader (${ytChan ? ytChan.name : 'Default Channel'})
import os, time, urllib.parse, subprocess
subprocess.run(['pip', 'install', '-q', 'google-api-python-client', 'google-auth-oauthlib', 'google-auth-httplib2'], check=True)
from google.colab import drive
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import Request
from google_auth_oauthlib.flow import Flow
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload

if not os.path.ismount('/content/drive'): drive.mount('/content/drive')
CRED_DIR   = '/content/drive/MyDrive/${ytChan ? ytChan.driveTokenDir : 'TheSun4K'}'
VIDEO_PATH = '/content/drive/MyDrive/${proj.driveFolder}/${masterName}'
TITLE      = ${JSON.stringify(proj.title)}
DESCRIPTION = ${JSON.stringify(proj.notes || proj.topic)}
PRIVACY    = ${JSON.stringify(ytChan ? ytChan.defaultPrivacy : 'private')}
CATEGORY   = ${JSON.stringify(ytChan ? ytChan.categoryId : '27')}

CLIENT_SECRET = os.path.join(CRED_DIR, 'client_secret.json')
TOKEN_FILE    = os.path.join(CRED_DIR, 'yt_token_${ytChan ? ytChan.id : 'default'}.json')
if not os.path.exists(TOKEN_FILE) and os.path.exists(os.path.join(CRED_DIR, 'yt_token.json')):
    TOKEN_FILE = os.path.join(CRED_DIR, 'yt_token.json')
SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly']

creds = Credentials.from_authorized_user_file(TOKEN_FILE, SCOPES) if os.path.exists(TOKEN_FILE) else None
if not creds or not creds.valid:
    if creds and creds.expired and creds.refresh_token:
        creds.refresh(Request())
    else:
        flow = Flow.from_client_secrets_file(CLIENT_SECRET, scopes=SCOPES, redirect_uri='http://localhost')
        auth_url, _ = flow.authorization_url(access_type='offline', prompt='consent')
        print('Open URL and paste redirected localhost URL:\\n', auth_url)
        pasted = input('Paste redirect URL: ').strip()
        code = urllib.parse.parse_qs(urllib.parse.urlparse(pasted).query).get('code', [pasted])[0]
        flow.fetch_token(code=code); creds = flow.credentials
    open(TOKEN_FILE, 'w').write(creds.to_json())

yt = build('youtube', 'v3', credentials=creds)
media = MediaFileUpload(VIDEO_PATH, mimetype='video/mp4', chunksize=32*1024*1024, resumable=True)
req = yt.videos().insert(part='snippet,status', body={'snippet':{'title':TITLE,'description':DESCRIPTION,'categoryId':CATEGORY},'status':{'privacyStatus':PRIVACY,'selfDeclaredMadeForKids':False}}, media_body=media)
resp = None
while resp is None:
    st, resp = req.next_chunk()
    if st: print(f'  YouTube upload: {st.progress()*100:.1f}%', flush=True)
print('Uploaded to YouTube -> https://youtu.be/' + resp['id'])
`;
  const ytNb = { nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: 'python3', display_name: 'Python 3' } }, cells: [makeCodeCell(ytCell)] };
  validateNotebookPython(ytNb, `${proj.id}_yt`);
  writeAtomic(path.join(dir, `Upload_to_YouTube_${proj.id}.ipynb`), JSON.stringify(ytNb, null, 1));

  // ---- PRE-CONFIGURED FACEBOOK UPLOADER (Wired to Selected Facebook Page from Vault, PUBLISHED=True) ----
  const fbCell = `# Pre-Configured Direct Drive -> Facebook Page Uploader (${fbPage ? fbPage.name : 'Default Page'})
import os, json, time, requests
from google.colab import drive
if not os.path.ismount('/content/drive'): drive.mount('/content/drive')

VIDEO_PATH   = '/content/drive/MyDrive/${proj.driveFolder}/${fbName}'
if not os.path.exists(VIDEO_PATH): VIDEO_PATH = '/content/drive/MyDrive/${proj.driveFolder}/${masterName}'
PAGE_PROFILE = ${JSON.stringify(fbPage ? fbPage.profileKey : 'default')}
TITLE        = ${JSON.stringify(proj.title)}
DESCRIPTION  = ${JSON.stringify(proj.notes || proj.topic)}
PUBLISHED    = True

vault = json.load(open('/content/drive/MyDrive/TheSun4K/fb_credentials.json', encoding='utf-8'))
pg = (vault.get('pages') or {}).get(PAGE_PROFILE) or {}
PAGE_ID = str(pg.get('page_id') or ${JSON.stringify(fbPage ? fbPage.pageId : '')}).strip()
TOKEN   = str(pg.get('page_access_token') or '').strip()
assert PAGE_ID and TOKEN, f'Add profile "{PAGE_PROFILE}" to MyDrive/TheSun4K/fb_credentials.json'

ep = f'https://graph-video.facebook.com/v21.0/{PAGE_ID}/videos'
sz = os.path.getsize(VIDEO_PATH)
s = requests.post(ep, data={'access_token':TOKEN,'upload_phase':'start','file_size':str(sz)}, timeout=120).json()
sid, vid, off, end = s['upload_session_id'], s['video_id'], int(s['start_offset']), int(s['end_offset'])
with open(VIDEO_PATH, 'rb') as fp:
    while off < sz:
        fp.seek(off); chunk = fp.read(end - off)
        r = requests.post(ep, data={'access_token':TOKEN,'upload_phase':'transfer','upload_session_id':sid,'start_offset':str(off)}, files={'video_file_chunk':('c.mp4',chunk,'application/octet-stream')}, timeout=300).json()
        off, end = int(r['start_offset']), int(r['end_offset'])
        print(f'  Facebook upload: {off*100/sz:.1f}%', flush=True)
fin = requests.post(ep, data={'access_token':TOKEN,'upload_phase':'finish','upload_session_id':sid,'title':TITLE,'description':DESCRIPTION,'published':'true' if PUBLISHED else 'false'}, timeout=120).json()
print('Published to Facebook ->', f'https://www.facebook.com/{PAGE_ID}/videos/{vid}/', fin)
`;
  const fbNb = { nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: 'python3', display_name: 'Python 3' } }, cells: [makeCodeCell(fbCell)] };
  validateNotebookPython(fbNb, `${proj.id}_fb`);
  writeAtomic(path.join(dir, `Upload_to_Facebook_${proj.id}.ipynb`), JSON.stringify(fbNb, null, 1));

  // Export local vault sync helper (only if user configured credentials locally)
  const localVaultOut = path.join(dir, 'local_vault_export');
  fs.mkdirSync(localVaultOut, { recursive: true });
  if (vault.facebookPages.length) {
    const pagesMap = {};
    for (const pg of vault.facebookPages) {
      if (pg.pageId && pg.accessToken) {
        pagesMap[pg.profileKey || pg.id] = { page_id: pg.pageId, page_access_token: pg.accessToken };
      }
    }
    if (Object.keys(pagesMap).length) {
      writeAtomic(path.join(localVaultOut, 'fb_credentials.json'), JSON.stringify({ pages: pagesMap }, null, 2));
    }
  }
  if (ytChan && ytChan.clientSecretJson) {
    writeAtomic(path.join(localVaultOut, 'client_secret.json'), ytChan.clientSecretJson);
  }

  return loadNotebookProject(root, id);
}

// In-memory async job tracker for Claude Advisor, Gemini Browser Planner, TTS, Flow Clips & Notebook Builder
const nvJobs = new Map();
export function startNotebookJob(kind, fn) {
  const id = randomUUID();
  const job = { id, kind, status: 'running', logs: [], result: null, error: null, startedAt: new Date().toISOString() };
  nvJobs.set(id, job);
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
export function getNotebookJob(id) {
  return nvJobs.get(id) || null;
}
