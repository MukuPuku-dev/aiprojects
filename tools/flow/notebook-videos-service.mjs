import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GEMINI_TTS_URL, parseSampleRate, pcmToWav, wavDurationSeconds } from './explainer-service.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const VAULT_FILE = path.join(HERE, 'notebook-videos-vault.json');

export const VIDEO_TEMPLATES = [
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
  const proj = {
    id,
    topic: String(input.topic ?? existing.topic ?? '').trim(),
    title: String(input.title ?? existing.title ?? input.topic ?? 'Untitled Documentary').trim(),
    desiredMinutes: Math.max(1, Math.min(45, Number(input.desiredMinutes ?? existing.desiredMinutes ?? 12))),
    templateId: VIDEO_TEMPLATES.some(t => t.id === input.templateId) ? input.templateId : (existing.templateId || 'threejs-editorial-4k'),
    hybridEngine: ['threejs', 'blender'].includes(input.hybridEngine) ? input.hybridEngine : (existing.hybridEngine || 'threejs'),
    resolution: input.resolution === '1080p' ? '1080p' : (input.resolution === '4K' ? '4K' : (existing.resolution || vault.defaultResolution || '4K')),
    voice: String(input.voice || existing.voice || vault.defaultVoice || 'Charon'),
    captions: input.captions !== undefined ? Boolean(input.captions) : (existing.captions ?? true),
    useArchivalMedia: input.useArchivalMedia !== undefined ? Boolean(input.useArchivalMedia) : (existing.useArchivalMedia ?? true),
    driveFolder: String(input.driveFolder || existing.driveFolder || `${id.replace(/-/g, '_')}_4K`).replace(/[^a-zA-Z0-9_-]/g, ''),
    youtubeChannelId: String(input.youtubeChannelId ?? existing.youtubeChannelId ?? (vault.youtubeChannels[0]?.id || '')),
    facebookPageId: String(input.facebookPageId ?? existing.facebookPageId ?? (vault.facebookPages[0]?.id || '')),
    notes: String(input.notes ?? existing.notes ?? ''),
    claudeAdvice: input.claudeAdvice !== undefined ? input.claudeAdvice : (existing.claudeAdvice || null),
    chapters: Array.isArray(input.chapters) ? input.chapters : (existing.chapters || []),
    flowClips: Array.isArray(input.flowClips) ? input.flowClips : (existing.flowClips || []),
    archivalQueries: Array.isArray(input.archivalQueries) ? input.archivalQueries : (existing.archivalQueries || []),
    geminiVisualCode: typeof input.geminiVisualCode === 'string' ? input.geminiVisualCode : (existing.geminiVisualCode || ''),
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
// JSON EXTRACTION HELPER FOR BROWSER AI RESPONSES
// ============================================================================
export function extractJsonFromText(raw) {
  const txt = String(raw || '').trim();
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : txt;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace < 0 || lastBrace <= firstBrace) {
    throw new Error('AI response did not contain a valid JSON object.');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}

// ============================================================================
// 1. CLAUDE BROWSER: STRATEGIC PATH ADVISOR (Advisory Only — Never Main Builder)
// ============================================================================
export function buildClaudeAdvicePrompt(proj) {
  const catalog = VIDEO_TEMPLATES.map(t => `- "${t.id}": ${t.name} (${t.bestFor})`).join('\n');
  return [
    'You are a Veritasium / Quanta Magazine / Johnny Harris executive documentary producer advising on the BEST production path for a viral Google Colab video project.',
    'Note: Your role is ONLY strategic creative direction. The main Colab notebook and code will be built by Gemini Browser.',
    '',
    `TOPIC: ${proj.topic}`,
    `DESIRED LENGTH: ${proj.desiredMinutes} minutes`,
    `EXTRA NOTES: ${proj.notes || '(none)'}`,
    '',
    'AVAILABLE VIDEO GENERATION PATHS:',
    catalog,
    '',
    'Recommend the SINGLE BEST path (or "flow-hybrid-cinema" if short 4-8s Google Flow cinematic hero shots combined with Three.js or Blender 3D diagrams will maximize retention).',
    'Return ONLY valid JSON (no markdown commentary outside the JSON block) with this exact schema:',
    '{',
    '  "recommendedTemplate": "<one of the template ids above>",',
    '  "hybridEngine": "threejs" | "blender",',
    '  "suggestedTitle": "<high-CTR viral documentary title>",',
    '  "viralHook": "<2-sentence opening 20-second visual + narrative hook>",',
    '  "whyThisPath": "<concise explanation of why this engine/path beats alternatives for this topic>",',
    '  "thumbnailConcept": "<bold high-CTR thumbnail composition & 3-5 word text>",',
    '  "suggestedFlowClips": [',
    '    { "id": "clip_01", "chapter": 1, "durationSec": 6, "placement": "full-bleed", "purpose": "...", "prompt": "<detailed 16:9 Google Flow video prompt, no on-screen text>" }',
    '  ],',
    '  "chapterOutline": [',
    '    { "chapter": 1, "title": "1. Cold Open: ...", "visualIdea": "..." }',
    '  ]',
    '}',
  ].join('\n');
}

// ============================================================================
// 2. GEMINI BROWSER ONLY: RESEARCHED SCRIPT + CHAPTERS + FLOW CLIPS PLANNER
// ============================================================================
export function buildGeminiPlanPrompt(proj) {
  const tpl = VIDEO_TEMPLATES.find(t => t.id === proj.templateId) || VIDEO_TEMPLATES[0];
  const targetWords = Math.round(proj.desiredMinutes * 150);
  const numChapters = Math.max(4, Math.min(10, Math.round(proj.desiredMinutes / 1.65)));
  const wordsPerChapter = Math.round(targetWords / numChapters);
  const includeFlow = tpl.usesFlowClips || proj.templateId === 'flow-hybrid-cinema';

  return [
    'You are the lead documentary writer, historian/scientist, and technical director for a native 4K Google Colab documentary.',
    'STRICT FACTUAL ACCURACY: Every date, statistic, name, and event MUST be historically/scientifically verified. Never fabricate quotes or numbers.',
    'STRICT GEMINI TTS RULES:',
    '- Put NO [brackets] anywhere inside chapter text (delivery directive goes in its own "directive" field).',
    '- NEVER use "hushed" or "whisper" in directives; use clear, full-voice resonant documentary cues.',
    '',
    `TOPIC: ${proj.topic}`,
    `WORKING TITLE: ${proj.title}`,
    `VIDEO STYLE: ${tpl.name} (${tpl.id}) — Engine: ${tpl.engine === 'hybrid' ? `Google Flow Clips + ${proj.hybridEngine}` : tpl.engine}`,
    `TARGET LENGTH: ${proj.desiredMinutes} minutes (~${targetWords} spoken words total across ${numChapters} chapters, ~${wordsPerChapter} words per chapter).`,
    proj.claudeAdvice ? `CREATIVE DIRECTION TO HONOR: ${proj.claudeAdvice.whyThisPath} | Hook: ${proj.claudeAdvice.viralHook}` : '',
    `USER NOTES: ${proj.notes || '(none)'}`,
    '',
    'Return ONLY valid JSON with this exact schema:',
    '{',
    '  "title": "<compelling viral documentary title>",',
    '  "description": "<YouTube/Facebook description paragraph>",',
    '  "tags": ["tag1", "tag2", "..."],',
    '  "archivalQueries": ["<Wikimedia Commons public-domain photo/video search query 1>", "..."],',
    includeFlow
      ? '  "flowClips": [ { "id": "clip_01", "chapter": 1, "durationSec": 6, "placement": "full-bleed" | "pip-left", "purpose": "...", "prompt": "<cinematic 16:9 Google Flow prompt, zero on-screen text>" } ],'
      : '  "flowClips": [],',
    '  "chapters": [',
    '    {',
    '      "chapter": 1,',
    '      "title": "1. Cold Open: ...",',
    '      "directive": "clear, resonant, authoritative documentary narrator at a steady gripping pace, full natural voice",',
    '      "visualPlan": "<exact 3D Three.js / Blender / Manim scene + data callouts for this chapter>",',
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

    log(`[TTS] Synthesizing Chapter ${num}/${proj.chapters.length} (${cleanText.split(/\s+/).length} words, voice=${proj.voice})...`);
    const resp = await fetch(GEMINI_TTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: `[${safeDir}] ${cleanText}`, voice: proj.voice || 'Charon', timestamps: true, language: 'en' }),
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
  ]);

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
// 4. GEMINI BROWSER MAIN NOTEBOOK BUILDER (Three.js / Blender / Manim / Flow Hybrid)
// ============================================================================
export function buildGeminiVisualCodePrompt(proj) {
  const tpl = VIDEO_TEMPLATES.find(t => t.id === proj.templateId) || VIDEO_TEMPLATES[0];
  const effectiveEngine = tpl.engine === 'hybrid' ? proj.hybridEngine : tpl.engine;
  const chapterSummary = (proj.chapters || []).map(c =>
    `Ch ${c.chapter} (${c.title}): visual="${c.visualPlan || ''}" | metric="${c.keyMetric || ''}"`
  ).join('\n');

  if (effectiveEngine === 'blender') {
    return [
      'You are a senior Blender 4.x Python (bpy) technical director building a headless GPU Colab 4K cinematic documentary.',
      `TITLE: ${proj.title}`,
      `TOPIC: ${proj.topic}`,
      `STYLE: ${tpl.name}`,
      'CHAPTERS:\n' + chapterSummary,
      '',
      'Write a clean, self-contained Python Blender `bpy` script function `build_chapter_scene(ch_idx, title, metric)` wrapped in ```python ... ``` that configures Cycles GPU lighting, camera animation, volumetric atmosphere, and procedural 3D geometry tailored to each chapter of this topic.',
      'Return ONLY the Python code block.',
    ].join('\n');
  }
  if (effectiveEngine === 'manim') {
    return [
      'You are a 3Blue1Brown-level Manim Community Python visual director.',
      `TITLE: ${proj.title}`,
      `TOPIC: ${proj.topic}`,
      'CHAPTERS:\n' + chapterSummary,
      '',
      'Write clean Manim Community Python scene classes wrapped in ```python ... ``` that animate the core concepts, formulas, diagrams, and timelines for each chapter in crisp 4K dark-editorial style.',
      'Return ONLY the Python code block.',
    ].join('\n');
  }
  return [
    'You are a Veritasium / Quanta Magazine Three.js r165 & GLSL creative director.',
    `TITLE: ${proj.title}`,
    `TOPIC: ${proj.topic}`,
    `STYLE: ${tpl.name}`,
    'CHAPTERS:\n' + chapterSummary,
    '',
    'Return ONLY a compact JSON object wrapped in ```json ... ``` defining custom color palettes, per-chapter 3D visual motifs (sphere/globe, monument/bars, orbital/network, wave/field, dissection/grid), and punchy 3-line HUD dossier bullets for every chapter:',
    '{ "accent": "#38BDF8", "chapters": [ { "chapter": 1, "palette": ["#04060B","#121D33","#38BDF8"], "motif": "globe"|"bars"|"orbit"|"wave"|"grid", "kicker": "...", "headline": "...", "bullets": ["...", "...", "..."] } ] }',
  ].join('\n');
}

function makeCodeCell(src) {
  return { cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source: src.split('\n').map((l, i, arr) => i < arr.length - 1 ? l + '\n' : l) };
}
function makeMdCell(src) {
  return { cell_type: 'markdown', metadata: {}, source: src.split('\n').map((l, i, arr) => i < arr.length - 1 ? l + '\n' : l) };
}

function validateNotebookPython(nb, label) {
  const codeCells = nb.cells.filter(c => c.cell_type === 'code').map(c => c.source.join(''));
  const script = `import ast, json, sys\ncells = json.loads(sys.stdin.read())\nfor i, s in enumerate(cells):\n    ast.parse(s, filename=f'${label}_cell_{i}.py')\nprint('AST_OK', len(cells))\n`;
  execFileSync('python', ['-c', script], { input: JSON.stringify(codeCells), stdio: ['pipe', 'pipe', 'pipe'] });
}

export function assembleProjectNotebooks(root, id, geminiSpecRaw = '') {
  const proj = loadNotebookProject(root, id);
  if (!proj) throw new Error('Project not found.');
  const dir = projectDir(root, id);
  const vault = readVault();
  const tpl = VIDEO_TEMPLATES.find(t => t.id === proj.templateId) || VIDEO_TEMPLATES[0];
  const effectiveEngine = tpl.engine === 'hybrid' ? proj.hybridEngine : tpl.engine;
  const isHybridFlow = tpl.usesFlowClips || (proj.flowClips && proj.flowClips.length > 0);

  // Parse Gemini's visual design spec (graceful fallback if raw text)
  let visualSpec = { accent: '#38BDF8', chapters: [] };
  if (geminiSpecRaw && effectiveEngine === 'threejs') {
    try { visualSpec = extractJsonFromText(geminiSpecRaw); } catch { /* fallback below */ }
  }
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
import os, json, glob, subprocess

def run_cmd(cmd, check=True):
    return subprocess.run(cmd, check=check, text=True, capture_output=True)

smi = run_cmd(['nvidia-smi', '--query-gpu=name,memory.total', '--format=csv,noheader'], check=False)
GPU_NAME = smi.stdout.strip().splitlines()[0] if smi.returncode == 0 and smi.stdout.strip() else 'CPU'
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
run_cmd(['apt-get', '-qq', 'install', '-y', 'ffmpeg', 'libegl1', 'libgl1', 'libgles2', 'libgbm1', 'libnss3', 'libatk-bridge2.0-0', 'libxkbcommon0', 'libgtk-3-0'], check=False)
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

# Process Google Flow hero clips (DRIVE_DIR/flow_clips/*.mp4) into deterministic 6x6 WebGL atlases (-an strips Flow audio!)
FLOW_ATLAS_MAP = {}
flow_src_dir = os.path.join(DRIVE_DIR, 'flow_clips')
atlas_dir = os.path.join(WORK_DIR, 'flow_atlases'); os.makedirs(atlas_dir, exist_ok=True)
if os.path.exists(flow_src_dir):
    for mp4 in sorted(glob.glob(os.path.join(flow_src_dir, '*.mp4'))):
        stem = os.path.splitext(os.path.basename(mp4))[0]
        out_jpg = os.path.join(atlas_dir, f'{stem}_atlas.jpg')
        subprocess.run([
            'ffmpeg', '-y', '-loglevel', 'error', '-an', '-i', mp4,
            '-vf', 'fps=6,scale=480:270:force_original_aspect_ratio=increase,crop=480:270,tile=6x6',
            '-frames:v', '1', '-q:v', '3', out_jpg,
        ], check=True)
        FLOW_ATLAS_MAP[stem] = f'flow_atlases/{stem}_atlas.jpg'
        print(f'  [FLOW ATLAS] {stem}.mp4 -> {out_jpg}')

print('Assets cached ✓ | Flow hero clips ready:', len(FLOW_ATLAS_MAP))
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
  html, body { margin: 0; padding: 0; background: #000; overflow: hidden; }
  canvas { position: absolute; left: 0; top: 0; }
</style>
<script type="importmap">{ "imports": { "three": "./lib/three.module.js", "three/addons/": "./lib/addons/" } }</script>
</head><body><canvas id="gl"></canvas><canvas id="hud"></canvas>
<script>window.__ready=false;window.__initError=null;window.__noCaptions=false;</script>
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

  await Promise.allSettled(['600 48px "Cormorant"','600 32px "Inter"','600 28px "JBMono"'].map(f => document.fonts.load(f)));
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
  scene.add(new THREE.AmbientLight('#CBD5E1', 0.9), Object.assign(new THREE.DirectionalLight('#FFF5E0', 2.2), { position: new THREE.Vector3(5,7,8) }));

  // Volumetric FBM backdrop shader
  const bgScene = new THREE.Scene(), bgCam = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  const bgMat = new THREE.ShaderMaterial({
    depthWrite: false, depthTest: false,
    uniforms: { uTime:{value:0}, uDeep:{value:new THREE.Color('#05070D')}, uMid:{value:new THREE.Color('#121E33')}, uGlow:{value:new THREE.Color('#38BDF8')} },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.999,1.0); }',
    fragmentShader: 'precision highp float; varying vec2 vUv; uniform float uTime; uniform vec3 uDeep,uMid,uGlow; void main(){ vec2 p=vUv-0.5; float r=length(p); float w=0.5+0.5*sin(p.x*6.0+uTime*0.3)*cos(p.y*5.0-uTime*0.2); vec3 col=mix(uDeep,uMid,smoothstep(0.85,0.05,r)*(0.6+0.4*w))+uGlow*0.18*smoothstep(0.9,0.1,r)*w; gl_FragColor=vec4(col,1.0); }'
  });
  bgScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2), bgMat));

  // Hero 3D procedural sculpture + Flow Hybrid Cinema Screen
  const heroGroup = new THREE.Group(); scene.add(heroGroup);
  const torus = new THREE.Mesh(new THREE.TorusKnotGeometry(1.45, 0.36, 160, 28, 2, 3), new THREE.MeshStandardMaterial({ color: '#38BDF8', roughness: 0.25, metalness: 0.72, wireframe: true }));
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 1), new THREE.MeshStandardMaterial({ color: '#F59E0B', roughness: 0.3, metalness: 0.6 }));
  heroGroup.add(torus, core);
  heroGroup.position.set(-1.65, 0.2, 0);

  const flowMat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { uTex:{value:null}, uHas:{value:0}, uFrame:{value:0}, uOpacity:{value:0} },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'precision highp float; varying vec2 vUv; uniform sampler2D uTex; uniform float uHas,uFrame,uOpacity; void main(){ if(uHas<0.5||uOpacity<0.01) discard; float i=floor(mod(uFrame,36.0)); float c=mod(i,6.0), r=5.0-floor(i/6.0); vec2 uv=vec2((c+vUv.x)/6.0,(r+vUv.y)/6.0); gl_FragColor=vec4(texture2D(uTex,uv).rgb,uOpacity); }'
  });
  const flowScreen = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 2.7), flowMat);
  flowScreen.position.set(-1.55, 0.22, 0.35);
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
    const vis = (D.visuals || [])[chIdx] || { palette:['#05070D','#121E33','#38BDF8'], kicker:'ACT', headline:D.title, bullets:[] };
    bgMat.uniforms.uTime.value = t;
    bgMat.uniforms.uDeep.value.setRGB(...hex(vis.palette[0]));
    bgMat.uniforms.uMid.value.setRGB(...hex(vis.palette[1]));
    bgMat.uniforms.uGlow.value.setRGB(...hex(vis.palette[2]));

    // Show matching Google Flow hero clip for this chapter if present!
    const clip = (D.flowClips || []).find(fc => Number(fc.chapter) === chIdx + 1 && flowTex[fc.id]);
    if (clip) {
      flowMat.uniforms.uTex.value = flowTex[clip.id];
      flowMat.uniforms.uHas.value = 1;
      flowMat.uniforms.uFrame.value = (t - D.chapters[chIdx].start) * 6.0;
      flowMat.uniforms.uOpacity.value = 0.96;
      heroGroup.visible = false;
    } else {
      flowMat.uniforms.uOpacity.value = 0;
      heroGroup.visible = true;
      torus.rotation.set(t * 0.25, t * 0.35, 0);
      core.rotation.set(-t * 0.3, t * 0.2, 0);
    }

    composer.render();
    ctx.drawImage(glC, 0, 0, W, H);
    const S = W / 3840;

    if (!window.__thumbMode) {
      // Top bar + Dossier card + Word-highlight captions
      ctx.fillStyle = vis.palette[2]; ctx.font = \`600 \${Math.round(25*S)}px "JBMono"\`; ctx.textAlign='left'; ctx.textBaseline='middle';
      ctx.fillText(\`ACT \${chIdx+1} / \${D.chapters.length}  ·  \${D.chapters[chIdx].title.toUpperCase()}\`, 110*S, 74*S);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(110*S, 108*S, W-220*S, 3*S);
      ctx.fillStyle = vis.palette[2]; ctx.fillRect(110*S, 108*S, (W-220*S)*clamp(t/D.total), 3*S);

      const rx = W*0.54, ry = H*0.24, rw = W*0.40, rh = 440*S;
      ctx.fillStyle = 'rgba(8,11,20,0.86)'; ctx.fillRect(rx, ry, rw, rh);
      ctx.fillStyle = vis.palette[2]; ctx.fillRect(rx, ry, 7*S, rh);
      ctx.font = \`600 \${Math.round(26*S)}px "JBMono"\`; ctx.fillText(vis.kicker || '', rx+44*S, ry+58*S);
      ctx.fillStyle = '#F4F0E8'; ctx.font = \`700 \${Math.round(62*S)}px "Cormorant"\`;
      ctx.fillText(vis.headline || D.title, rx+44*S, ry+142*S, rw-80*S);
      ctx.font = \`400 \${Math.round(29*S)}px "Inter"\`; ctx.fillStyle = 'rgba(225,232,245,0.9)';
      (vis.bullets || []).slice(0,3).forEach((b, i) => ctx.fillText('◆  ' + b, rx+44*S, ry+230*S + i*64*S, rw-80*S));

      if (!window.__noCaptions && D.captions) {
        const hit = D.captions.find(ln => t >= ln.s - 0.05 && t <= ln.e + 0.05);
        if (hit) {
          ctx.font = \`600 \${Math.round(52*S)}px "Inter"\`;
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

  const cell5 = `# Cell 5: Write Dual-Canvas 4K Engine (Generated by Gemini Browser + SKILL.md Harness)
import hashlib, os

ENGINE_FILES = {
    'engine.html': ${JSON.stringify(engineHtml)},
    'engine.js': ${JSON.stringify(engineJs)},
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
        print('WebGL GPU:', await pg.evaluate('window.getGPUInfo()'), flush=True)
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

  const mainNb = {
    nbformat: 4, nbformat_minor: 5,
    metadata: { colab: { provenance: [], gpuType: 'L4' }, accelerator: 'GPU', kernelspec: { name: 'python3', display_name: 'Python 3' }, language_info: { name: 'python' } },
    cells: [makeMdCell(mdBanner), makeCodeCell(cell1), makeCodeCell(cell2), makeCodeCell(cell3), makeCodeCell(cell4), makeCodeCell(cell5), makeCodeCell(cell6), makeCodeCell(cell7)],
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
