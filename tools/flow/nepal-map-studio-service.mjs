import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_NEPAL_MOTION = {
  zoom_out_hop: true,
  hop_zoom: 5.95,
  hop_pitch: 36,
  hop_center_pull: 0.65,
  fly_duration_sec: 1.25,
  fly_duration_direct_sec: 1.05,
  fly_ratio: 0.38,
  hold_zoom_delta: 0.16,
  hold_pitch_delta: 2.5,
  hold_bearing_delta: 4.5,
  hook_lon_drift: 0.18,
  hook_zoom_drift: 0.22,
  hook_pitch_drift: 4,
  hook_bearing_drift: 5,
  terrain_exaggeration: 2.0,
  show_nepal_border: true,
  border_color: '#FDE047',
  border_glow_color: '#FACC15',
  border_width: 3.2,
  card_anim_style: 'pop', // 'pop' | 'slide' | 'zoom' | 'fade'
  caption_chunk_size: 5,
  mist_opacity: 0.22
};

let cachedDistrictIndex = null;

function studioDir(root) {
  return path.resolve(root, 'projects', 'nepal-map-studio');
}

function storiesDir(root) {
  return path.resolve(studioDir(root), 'stories');
}

function getDistrictReferenceList(root) {
  if (cachedDistrictIndex) return cachedDistrictIndex;
  try {
    const geoPath = path.resolve(studioDir(root), 'nepal_data', 'nepal_districts_enriched.geojson');
    const raw = JSON.parse(fs.readFileSync(geoPath, 'utf8'));
    const list = [];
    for (const f of raw.features || []) {
      const p = f.properties || {};
      if (!p.key) continue;
      const c = Array.isArray(p.centroid) ? p.centroid : [84.15, 28.32];
      list.push({
        key: String(p.key),
        ne: String(p.name_ne || p.district || p.key),
        lon: Number(Number(c[0]).toFixed(3)),
        lat: Number(Number(c[1]).toFixed(3)),
        belt: p.belt || '',
        china: Boolean(p.touches_china),
        india: Boolean(p.touches_india)
      });
    }
    list.sort((a, b) => a.key.localeCompare(b.key));
    cachedDistrictIndex = list;
    return list;
  } catch {
    return [];
  }
}

export function listNepalEpisodes(root) {
  const dir = storiesDir(root);
  if (!fs.existsSync(dir)) return { episodes: [], nextEpisode: 1 };
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
  const episodes = [];
  for (const fname of files) {
    try {
      const full = path.join(dir, fname);
      const data = JSON.parse(fs.readFileSync(full, 'utf8'));
      const epNum = Number.isFinite(Number(data.episode)) && Number(data.episode) > 0
        ? Math.floor(Number(data.episode))
        : (fname === 'geographical_nicknames.json' ? 1 : 999);
      episodes.push({
        episode: epNum,
        id: String(data.id || fname.replace(/\.json$/i, '')),
        title_ne: String(data.title_ne || data.title_en || fname),
        title_en: String(data.title_en || ''),
        brand_pill: String(data.brand_pill || 'नेपाल चिनौं • भूगोल'),
        beatCount: Array.isArray(data.beats) ? data.beats.length : 0,
        storyFile: `stories/${fname}`
      });
    } catch {
      // Skip malformed JSON files
    }
  }
  episodes.sort((a, b) => (a.episode - b.episode) || a.storyFile.localeCompare(b.storyFile));
  const maxEp = episodes.reduce((mx, e) => (e.episode < 900 ? Math.max(mx, e.episode) : mx), 0);
  return { episodes, nextEpisode: maxEp + 1 };
}

export function buildNepalMapStoryPrompt(root, {
  topic = '',
  rawData = '',
  episodeNumber = 2,
  beatCount = 0,
  styleHint = ''
} = {}) {
  const districts = getDistrictReferenceList(root);
  const districtLines = districts.map(d => {
    const flags = [d.belt, d.china ? 'china' : '', d.india ? 'india' : ''].filter(Boolean).join('/');
    return `${d.key} (${d.ne}) [${d.lon},${d.lat}]${flags ? ` {${flags}}` : ''}`;
  }).join('; ');

  const countInstruction = Number(beatCount) > 0
    ? `Create approximately ${Math.max(3, Math.min(25, Number(beatCount)))} main location beats (plus 1 "hook" beat at the start and 1 "outro" beat at the end).`
    : 'Include 1 "hook" beat at the start, all main location beats derived from the provided data/topic (typically 8–18 beats), and 1 "outro" beat at the end.';

  return `You are the Creative Director & Cartographer for "2.5D Nepal Map Video Studio", a vertical 9:16 (720x1280) WebGL 3D Himalayan Terrain video studio.

TASK:
Create a complete, ready-to-render Episode ${episodeNumber} story JSON in Nepali (Devanagari script) for the following project:
- Episode Number: ${episodeNumber}
- Topic / Title: ${topic || '(derive a catchy Nepali title from the provided data)'}
${styleHint ? `- Requested Motion / Style Direction: ${styleHint}` : ''}
${rawData ? `\nPROVIDED DATA / SOURCE FACTS (prioritize these facts accurately):\n"""\n${rawData}\n"""` : ''}

${countInstruction}

====================================================================
DIRECTOR'S MANUAL: HOW TO CONTROL CAMERA MOTIONS, COLORS & KINETICS
====================================================================

1. GLOBAL MOTION & STYLE OBJECT ("motion" at root of JSON):
   You can customize any of these defaults to match the episode's mood:
   - "zoom_out_hop": true/false (default true) — quickly zooms out to whole yellow-bordered Nepal and dives into the next location between consecutive beats.
   - "hop_zoom": 5.6 to 6.3 (default 5.95) — overview zoom level at the peak of the zoom-out hop.
   - "hop_pitch": 25 to 45 (default 36) — tilt angle at the peak of the hop.
   - "hop_center_pull": 0.0 to 1.0 (default 0.65) — how strongly the hop centers on Nepal [84.15, 28.32].
   - "fly_duration_sec": 0.7 to 2.0 (default 1.25) — flight duration when hop is on.
   - "fly_duration_direct_sec": 0.6 to 1.8 (default 1.05) — flight duration when hop is off.
   - "fly_ratio": 0.25 to 0.50 (default 0.38) — max fraction of beat duration spent flying.
   - "hold_zoom_delta": -0.2 to +0.4 (default 0.16) — slow cinematic zoom-in while holding on a district.
   - "hold_pitch_delta": -5 to +6 (default 2.5) — slow 3D tilt during hold.
   - "hold_bearing_delta": -10 to +10 (default 4.5) — slow 2.5D compass orbit during hold.
   - "hook_lon_drift": 0.18, "hook_zoom_drift": 0.22, "hook_pitch_drift": 4, "hook_bearing_drift": 5 — gentle drift during Hook.
   - "terrain_exaggeration": 1.2 to 2.8 (default 2.0) — 3D Himalayan mountain elevation multiplier.
   - "show_nepal_border": true (default true), "border_color": "#FDE047", "border_glow_color": "#FACC15", "border_width": 3.2 — glowing yellow national outline of Nepal.
   - "card_anim_style": "pop" | "slide" | "zoom" | "fade" (default "pop") — kinetic entrance animation for title/question cards.
   - "caption_chunk_size": 3 to 7 (default 5) — words shown per rolling karaoke caption bar.
   - "mist_opacity": 0.0 to 0.40 (default 0.22) — foreground atmospheric parallax mist.

2. PER-BEAT CAMERA, COLOR & MOTION CONTROLS:
   Each beat in "beats" has:
   - "camera": { "lon": number, "lat": number, "zoom": number, "pitch": number, "bearing": number }
     * Whole Nepal overview (hook/outro): lon 84.15, lat 28.32, zoom 5.85, pitch 42–46, bearing -8 to 0
     * Multi-district region: zoom 7.2–8.2, pitch 46–54
     * Single district closeup: zoom 8.6–9.4, pitch 46–58, alternate bearing between -16 and +18 for dynamic 3D parallax!
   - "accent": Vivid hex color per beat (e.g. "#38BDF8" Himalayan cyan, "#F59E0B" amber, "#10B981" emerald, "#F43F5E" crimson, "#A855F7" purple, "#F5B82E" gold, "#22C55E" green, "#06B6D4" teal, "#F97316" orange, "#EC4899" pink). Vary colors across consecutive beats!
   - "motion" (OPTIONAL per-beat override object): You can override any motion setting on a specific dramatic beat! E.g. {"zoom_out_hop": false, "hold_bearing_delta": -7, "card_anim_style": "zoom"} for adjacent districts or dramatic reveals.
   - "highlight_districts": Array of EXACT valid district keys from the list below.
   - "pins": Array of { "ne": "Nepali Pin Label", "lon": number, "lat": number }.
   - "show_river": optional "koshi" (only when featuring Koshi River / Koshi Tappu).

3. DISPLAY OPTIONS & TEXT KINETICS:
   - "show_fact_chip": false (default false unless fact subtitles are specifically requested; still fill a concise "fact_chip" string for optional toggling).
   - "show_captions": true (default true — bottom word-synced karaoke captions driven by "narration").
   - "narration": Natural, punchy, spoken Nepali sentence for TTS (spell out numbers in Nepali words or standard Devanagari so TTS reads clearly, e.g. "पहिलो, ..."). Keep each beat's narration crisp (3.2s to 5.2s estimated duration).

4. VALID 77 NEPAL DISTRICT KEYS & CENTROIDS (USE ONLY THESE EXACT KEYS):
${districtLines}

====================================================================
OUTPUT FORMAT (STRICT JSON ONLY — NO EXTRA TEXT OUTSIDE JSON)
====================================================================
Return ONLY a single valid JSON object matching this exact structure:
{
  "episode": ${episodeNumber},
  "id": "ep${String(episodeNumber).padStart(2, '0')}_short_snake_slug",
  "title_ne": "नेपाली शीर्षक",
  "title_en": "English short title",
  "brand_pill": "नेपाल चिनौं • भूगोल",
  "voice": "Charon",
  "playback_speed": 1.05,
  "fps": 24,
  "show_fact_chip": false,
  "show_captions": true,
  "motion": {
    "zoom_out_hop": true,
    "hop_zoom": 5.95,
    "hop_pitch": 36,
    "hop_center_pull": 0.65,
    "fly_duration_sec": 1.25,
    "fly_duration_direct_sec": 1.05,
    "fly_ratio": 0.38,
    "hold_zoom_delta": 0.16,
    "hold_pitch_delta": 2.5,
    "hold_bearing_delta": 4.5,
    "hook_lon_drift": 0.18,
    "hook_zoom_drift": 0.22,
    "hook_pitch_drift": 4,
    "hook_bearing_drift": 5,
    "terrain_exaggeration": 2.0,
    "show_nepal_border": true,
    "border_color": "#FDE047",
    "border_glow_color": "#FACC15",
    "border_width": 3.2,
    "card_anim_style": "pop",
    "caption_chunk_size": 5,
    "mist_opacity": 0.22
  },
  "beats": [
    {
      "id": "00_hook",
      "kind": "hook",
      "badge": "लोकसेवा विशेष • एपिसोड ${episodeNumber}",
      "headline": "आकर्षक प्रश्न वा हुक?",
      "subline": "नक्सामै हेरौँ!",
      "narration": "हुकको नेपाली न्यारेसन...",
      "camera": { "lon": 84.15, "lat": 28.32, "zoom": 5.85, "pitch": 46, "bearing": -8 },
      "highlight_districts": [],
      "accent": "#F5B82E",
      "duration_est": 5.2
    },
    {
      "id": "01_slug",
      "kind": "nickname",
      "index": 1,
      "tag": "भौगोलिक तथ्य",
      "nickname": "प्रश्न वा शीर्षक",
      "target": "सही उत्तर / स्थान",
      "fact_chip": "छोटो अतिरिक्त तथ्य",
      "narration": "पहिलो, ...",
      "camera": { "lon": 84.02, "lat": 28.86, "zoom": 8.6, "pitch": 52, "bearing": -14 },
      "highlight_districts": ["manang"],
      "pins": [{ "ne": "मनाङ", "lon": 84.24, "lat": 28.67 }],
      "accent": "#38BDF8",
      "duration_est": 3.8
    },
    {
      "id": "99_outro",
      "kind": "outro",
      "badge": "कमेन्टमा लेख्नुहोस्!",
      "headline": "अर्को कुन विषयमा भिडियो बनाऔँ?",
      "subline": "फलो र सेभ गर्नुहोस् 🇳🇵",
      "narration": "तपाईंलाई यो भिडियो कस्तो लाग्यो? कमेन्टमा लेख्नुहोला र यस्तै नक्सा भिडियोको लागि फलो गर्नुहोस्!",
      "camera": { "lon": 84.15, "lat": 28.32, "zoom": 5.95, "pitch": 42, "bearing": 0 },
      "highlight_districts": [],
      "accent": "#F5B82E",
      "duration_est": 4.8
    }
  ]
}`;
}

function extractJsonObject(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) throw new Error('AI returned empty response.');
  // Strip ```json ... ``` fences if present
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : txt;
  try {
    return JSON.parse(candidate);
  } catch {
    const first = candidate.indexOf('{');
    const last = candidate.lastIndexOf('}');
    if (first >= 0 && last > first) {
      return JSON.parse(candidate.slice(first, last + 1));
    }
    throw new Error('Could not parse valid JSON from AI response.');
  }
}

function slugifyId(text, fallback) {
  const s = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42);
  return s || fallback;
}

export function normalizeAndSaveNepalEpisode(root, rawAiText, { episodeNumber = 2, topic = '' } = {}) {
  const parsed = extractJsonObject(rawAiText);
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.beats) || !parsed.beats.length) {
    throw new Error('Generated JSON must contain a non-empty beats array.');
  }

  const epNum = Math.max(1, Math.floor(Number(episodeNumber || parsed.episode || 2)));
  const districts = getDistrictReferenceList(root);
  const validKeys = new Set(districts.map(d => d.key));
  const centroidMap = new Map(districts.map(d => [d.key, [d.lon, d.lat]]));

  const epPrefix = `ep${String(epNum).padStart(2, '0')}`;
  const baseSlug = slugifyId(parsed.id || parsed.title_en || topic, `${epPrefix}_nepal_map`);
  const cleanId = baseSlug.startsWith('ep') ? baseSlug : `${epPrefix}_${baseSlug}`;

  const motion = { ...DEFAULT_NEPAL_MOTION, ...(parsed.motion && typeof parsed.motion === 'object' ? parsed.motion : {}) };
  if (parsed.zoom_out_between_beats !== undefined && parsed.motion?.zoom_out_hop === undefined) {
    motion.zoom_out_hop = Boolean(parsed.zoom_out_between_beats);
  }

  let nickIdx = 0;
  const beats = parsed.beats.map((b, i) => {
    const kind = (b.kind === 'hook' || b.kind === 'outro') ? b.kind : 'nickname';
    if (kind === 'nickname') nickIdx += 1;
    const rawKeys = Array.isArray(b.highlight_districts) ? b.highlight_districts : [];
    const hlKeys = validKeys.size
      ? rawKeys.map(k => String(k || '').trim().toLowerCase()).filter(k => validKeys.has(k))
      : rawKeys.map(k => String(k || '').trim().toLowerCase()).filter(Boolean);

    const firstCentroid = hlKeys.length && centroidMap.has(hlKeys[0]) ? centroidMap.get(hlKeys[0]) : [84.15, 28.32];
    const cam = b.camera && typeof b.camera === 'object' ? b.camera : {};
    const camera = {
      lon: Number.isFinite(Number(cam.lon)) ? Number(cam.lon) : firstCentroid[0],
      lat: Number.isFinite(Number(cam.lat)) ? Number(cam.lat) : firstCentroid[1],
      zoom: Number.isFinite(Number(cam.zoom)) ? Number(cam.zoom) : (kind === 'nickname' ? 8.8 : 5.85),
      pitch: Number.isFinite(Number(cam.pitch)) ? Number(cam.pitch) : (kind === 'nickname' ? 50 : 44),
      bearing: Number.isFinite(Number(cam.bearing)) ? Number(cam.bearing) : (i % 2 === 0 ? -10 : 12)
    };

    const pins = Array.isArray(b.pins)
      ? b.pins
          .filter(p => p && p.ne)
          .map(p => ({
            ne: String(p.ne),
            lon: Number.isFinite(Number(p.lon)) ? Number(p.lon) : camera.lon,
            lat: Number.isFinite(Number(p.lat)) ? Number(p.lat) : camera.lat
          }))
      : [];

    const outBeat = {
      id: String(b.id || `${String(i).padStart(2, '0')}_${kind}`),
      kind,
      ...(kind === 'nickname' ? {
        index: Number.isFinite(Number(b.index)) ? Number(b.index) : nickIdx,
        tag: String(b.tag || 'भौगोलिक तथ्य'),
        nickname: String(b.nickname || ''),
        target: String(b.target || ''),
        fact_chip: String(b.fact_chip || '')
      } : {
        badge: String(b.badge || ''),
        headline: String(b.headline || ''),
        subline: String(b.subline || '')
      }),
      narration: String(b.narration || ''),
      camera,
      highlight_districts: hlKeys,
      ...(pins.length ? { pins } : {}),
      ...(b.show_river ? { show_river: String(b.show_river) } : {}),
      ...(b.motion && typeof b.motion === 'object' ? { motion: b.motion } : {}),
      accent: String(b.accent || '#F5B82E'),
      duration_est: Number.isFinite(Number(b.duration_est)) ? Number(b.duration_est) : (kind === 'nickname' ? 3.8 : 5.0)
    };
    return outBeat;
  });

  const story = {
    episode: epNum,
    id: cleanId,
    title_ne: String(parsed.title_ne || topic || `एपिसोड ${epNum}`),
    title_en: String(parsed.title_en || topic || `Episode ${epNum}`),
    brand_pill: String(parsed.brand_pill || 'नेपाल चिनौं • भूगोल'),
    voice: String(parsed.voice || 'Charon'),
    playback_speed: Number.isFinite(Number(parsed.playback_speed)) ? Number(parsed.playback_speed) : 1.05,
    fps: Number.isFinite(Number(parsed.fps)) ? Number(parsed.fps) : 24,
    show_fact_chip: parsed.show_fact_chip === true,
    show_captions: parsed.show_captions !== false,
    zoom_out_between_beats: motion.zoom_out_hop !== false,
    motion,
    beats
  };

  const dir = storiesDir(root);
  fs.mkdirSync(dir, { recursive: true });
  let fname = `${cleanId}.json`;
  let fullPath = path.join(dir, fname);
  let suffix = 2;
  while (fs.existsSync(fullPath)) {
    fname = `${cleanId}_${suffix}.json`;
    fullPath = path.join(dir, fname);
    suffix += 1;
  }
  fs.writeFileSync(fullPath, JSON.stringify(story, null, 2) + '\n', 'utf8');

  return {
    story,
    episode: epNum,
    storyFile: `stories/${fname}`
  };
}

function nbCell(cellType, lines) {
  const source = lines.map((line, i) => (i < lines.length - 1 ? `${line}\n` : line));
  if (cellType === 'markdown') {
    return { cell_type: 'markdown', metadata: {}, source };
  }
  return { cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source };
}

export function buildAndSaveNepalColabNotebook(root, storyRel, story) {
  const cleanId = slugifyId(story?.id || path.basename(storyRel, '.json'), 'nepal_episode');
  const epNum = Number(story?.episode) > 0 ? Math.floor(Number(story.episode)) : 1;
  const titleNe = String(story?.title_ne || cleanId);
  const titleEn = String(story?.title_en || titleNe);
  const hashtags = '#Nepal #NepalGeography #Loksewa #NepalMap #Shorts #Reels #GK';
  const caption = `${titleNe}\n\n${titleEn}\n${hashtags}`;
  const relStory = String(storyRel || 'stories/geographical_nicknames.json').replace(/\\/g, '/').replace(/^\/+/, '');
  const nbRel = `notebooks/${cleanId}.ipynb`;
  const nbAbs = path.resolve(studioDir(root), nbRel);

  const notebook = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      colab: {
        name: `${cleanId}.ipynb`,
        provenance: [],
        gpuType: 'T4'
      },
      kernelspec: {
        name: 'python3',
        display_name: 'Python 3'
      },
      language_info: {
        name: 'python'
      },
      accelerator: 'GPU'
    },
    cells: [
      nbCell('markdown', [
        `# 🎬 2.5D Nepal Map Video Studio — Episode ${epNum}`,
        `## ${titleNe}`,
        '',
        'Click **Runtime → Run all** (with **T4 / L4 GPU** enabled) to:',
        '1. Sync the latest `aiprojects` repo & install Playwright Chromium',
        '2. Generate **1-Shot Gemini TTS** with word-level timestamps & render the **9:16 2.5D Map MP4** on GPU (`h264_nvenc`)',
        '3. Save the finished MP4 to **Google Drive** and preview/download it for **YouTube Shorts & Facebook Reels**'
      ]),
      nbCell('code', [
        '#@title 1. Clone / Pull Repo & Install Dependencies (Run once per session)',
        'import os, subprocess',
        '',
        'REPO_URL = "https://github.com/MukuPuku-dev/aiprojects.git"',
        'REPO_DIR = "/content/aiprojects"',
        'if not os.path.exists(REPO_DIR):',
        '    subprocess.run(["git", "clone", "--depth", "1", REPO_URL, REPO_DIR], check=True)',
        'else:',
        '    subprocess.run(["git", "-C", REPO_DIR, "pull", "--ff-only"], check=True)',
        '',
        'subprocess.run(["pip", "install", "-q", "playwright", "requests", "gtts"], check=True)',
        'subprocess.run(["playwright", "install", "chromium"], check=True)',
        'subprocess.run(["playwright", "install-deps", "chromium"], check=False)',
        'print("✅ Environment ready!")'
      ]),
      nbCell('code', [
        `#@title 2. Generate 1-Shot TTS + Render 2.5D Nepal Map MP4 on GPU (Episode ${epNum})`,
        'import os, subprocess',
        '',
        `STORY_REL = ${JSON.stringify(relStory)}`,
        `EPISODE_ID = ${JSON.stringify(cleanId)}`,
        'FPS = 24 #@param {type:"integer"}',
        'REGEN_TTS = True #@param {type:"boolean"}',
        'ENABLE_MUSIC = True #@param {type:"boolean"}',
        '',
        'STUDIO_DIR = "/content/aiprojects/projects/nepal-map-studio"',
        'OUT_MP4 = f"{STUDIO_DIR}/renders/{EPISODE_ID}/{EPISODE_ID}.mp4"',
        'cmd = ["python", f"{STUDIO_DIR}/render_video.py", "--story", STORY_REL, "--out", OUT_MP4, "--fps", str(FPS)]',
        'if REGEN_TTS: cmd.append("--regen-tts")',
        'if not ENABLE_MUSIC: cmd.append("--no-music")',
        '',
        'print("🚀 Running:", " ".join(cmd))',
        'subprocess.run(cmd, check=True)',
        'print(f"🎉 Finished MP4: {OUT_MP4} ({os.path.getsize(OUT_MP4)/(1024*1024):.1f} MB)")'
      ]),
      nbCell('code', [
        '#@title 3. Save MP4 to Google Drive + Preview / Download',
        'import os, shutil',
        'from google.colab import drive, files',
        'from IPython.display import HTML, display',
        'import base64',
        '',
        'drive.mount("/content/drive")',
        'DRIVE_DIR = "/content/drive/MyDrive/NepalMapStudio"',
        'os.makedirs(DRIVE_DIR, exist_ok=True)',
        `DRIVE_MP4 = os.path.join(DRIVE_DIR, f"${cleanId}.mp4")`,
        'shutil.copy2(OUT_MP4, DRIVE_MP4)',
        'print(f"☁️ Saved to Google Drive: {DRIVE_MP4}")',
        '',
        '# Ready-to-copy YouTube Shorts / Facebook Reels metadata:',
        `VIDEO_TITLE = ${JSON.stringify(titleNe)}`,
        `VIDEO_CAPTION = ${JSON.stringify(caption)}`,
        'print("\\n📋 Title:\\n", VIDEO_TITLE)',
        'print("\\n📋 Caption / Description:\\n", VIDEO_CAPTION)',
        '',
        'AUTO_DOWNLOAD = False #@param {type:"boolean"}',
        'if AUTO_DOWNLOAD:',
        '    files.download(OUT_MP4)'
      ])
    ]
  };

  fs.mkdirSync(path.dirname(nbAbs), { recursive: true });
  fs.writeFileSync(nbAbs, JSON.stringify(notebook, null, 2) + '\n', 'utf8');

  const githubRepo = 'MukuPuku-dev/aiprojects';
  const colabUrl = `https://colab.research.google.com/github/${githubRepo}/blob/main/projects/nepal-map-studio/${nbRel}`;
  return {
    notebookRel: nbRel,
    notebookAbs: nbAbs,
    colabUrl,
    episodeId: cleanId
  };
}
