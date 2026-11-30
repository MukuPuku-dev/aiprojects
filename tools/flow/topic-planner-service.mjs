import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DATA_FILE = path.join(HERE, 'topic-planner-data.json');
export const NOTEBOOK_VAULT_FILE = path.join(HERE, 'notebook-videos-vault.json');

export const PLATFORMS = ['youtube', 'facebook'];

export const STATUSES = [
  { id: 'idea', label: 'Ideas Bank', emoji: '💡' },
  { id: 'planned', label: 'Planned', emoji: '📅' },
  { id: 'scripting', label: 'Scripting', emoji: '✍️' },
  { id: 'production', label: 'In Production', emoji: '🎬' },
  { id: 'ready', label: 'Ready to Post', emoji: '✅' },
  { id: 'published', label: 'Published', emoji: '🚀' },
  { id: 'archived', label: 'Archived', emoji: '🗄️' }
];

export const VALID_STATUS_IDS = new Set(STATUSES.map(s => s.id));
export const VALID_PRIORITIES = new Set(['high', 'medium', 'low']);
export const VALID_PROVIDERS = new Set(['gemini-api', 'gemini-browser', 'claude-browser', 'chatgpt-browser', 'manual']);

export const FORMAT_PRESETS = {
  youtube: [
    'YouTube Long-Form (16:9)',
    'YouTube Shorts (9:16)',
    '4K Documentary / Explainer',
    'Live Stream / Q&A',
    'Community Post / Poll'
  ],
  facebook: [
    'Facebook Reel (9:16)',
    'Facebook Video (16:9 / 1:1)',
    'Photo / Quote Card Post',
    'Carousel / Story Series',
    'Facebook Live'
  ]
};

export const DEFAULT_CHECKLIST = {
  hookLocked: false,
  scriptDone: false,
  visualsReady: false,
  thumbnailReady: false,
  captionReady: false,
  uploaded: false
};

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, 'utf-8');
  fs.renameSync(tmp, filePath);
}

function nowIso() {
  return new Date().toISOString();
}

function cleanString(v, max = 4000) {
  return String(v ?? '').trim().slice(0, max);
}

function cleanList(v, maxItems = 25, maxLen = 120) {
  const arr = Array.isArray(v)
    ? v
    : typeof v === 'string'
      ? v.split(/[\n,]+/)
      : [];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const s = cleanString(item, maxLen);
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeDate(v) {
  const s = String(v ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function sanitizeTime(v) {
  const s = String(v ?? '').trim();
  return /^\d{2}:\d{2}$/.test(s) ? s : '';
}

function normalizeChecklist(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    hookLocked: Boolean(src.hookLocked),
    scriptDone: Boolean(src.scriptDone),
    visualsReady: Boolean(src.visualsReady),
    thumbnailReady: Boolean(src.thumbnailReady),
    captionReady: Boolean(src.captionReady),
    uploaded: Boolean(src.uploaded)
  };
}

export function normalizeChannel(input = {}, existing = null) {
  const platform = PLATFORMS.includes(String(input.platform || existing?.platform || '').toLowerCase())
    ? String(input.platform || existing?.platform).toLowerCase()
    : 'youtube';
  const name = cleanString(input.name ?? existing?.name, 120);
  if (!name) throw new Error('Channel or Page name is required.');
  const defaultColor = platform === 'youtube' ? '#ef4444' : '#3b82f6';
  const ts = nowIso();
  return {
    id: cleanString(input.id || existing?.id, 80) || `ch_${randomUUID().slice(0, 8)}`,
    platform,
    name,
    handle: cleanString(input.handle ?? existing?.handle, 120),
    url: cleanString(input.url ?? existing?.url, 400),
    niche: cleanString(input.niche ?? existing?.niche, 240),
    audience: cleanString(input.audience ?? existing?.audience, 300),
    language: cleanString(input.language ?? existing?.language ?? 'Nepali / English', 80),
    tone: cleanString(input.tone ?? existing?.tone ?? 'Engaging, clear, high-retention', 200),
    formats: cleanList(input.formats ?? existing?.formats ?? [FORMAT_PRESETS[platform][0]], 10, 80),
    pillars: cleanList(input.pillars ?? existing?.pillars, 12, 80),
    cadence: cleanString(input.cadence ?? existing?.cadence ?? '3x per week', 80),
    postingDays: cleanList(input.postingDays ?? existing?.postingDays ?? ['Mon', 'Wed', 'Fri'], 7, 16),
    defaultTime: sanitizeTime(input.defaultTime ?? existing?.defaultTime) || '18:00',
    linkedWorkspace: cleanString(input.linkedWorkspace ?? existing?.linkedWorkspace, 80),
    brandRules: cleanString(input.brandRules ?? existing?.brandRules, 1500),
    color: /^#[0-9a-f]{6}$/i.test(String(input.color || existing?.color || ''))
      ? String(input.color || existing?.color)
      : defaultColor,
    createdAt: existing?.createdAt || ts,
    updatedAt: ts
  };
}

export function normalizeTopic(input = {}, existing = null) {
  const title = cleanString(input.title ?? existing?.title, 260);
  if (!title) throw new Error('Topic title is required.');
  const channelId = cleanString(input.channelId ?? existing?.channelId, 80);
  if (!channelId) throw new Error('channelId is required.');

  const statusRaw = String(input.status ?? existing?.status ?? 'idea').toLowerCase();
  const status = VALID_STATUS_IDS.has(statusRaw) ? statusRaw : 'idea';

  const prioRaw = String(input.priority ?? existing?.priority ?? 'medium').toLowerCase();
  const priority = VALID_PRIORITIES.has(prioRaw) ? prioRaw : 'medium';

  const provRaw = String(input.aiProvider ?? existing?.aiProvider ?? 'manual').toLowerCase();
  const aiProvider = VALID_PROVIDERS.has(provRaw) ? provRaw : 'manual';

  const scoreNum = Number(input.viralScore ?? existing?.viralScore ?? 0);
  const viralScore = Number.isFinite(scoreNum) ? Math.max(0, Math.min(100, Math.round(scoreNum))) : 0;

  const ts = nowIso();
  return {
    id: cleanString(input.id || existing?.id, 80) || `tp_${randomUUID().slice(0, 10)}`,
    channelId,
    title,
    altTitles: cleanList(input.altTitles ?? existing?.altTitles, 8, 220),
    hook: cleanString(input.hook ?? existing?.hook, 600),
    angle: cleanString(input.angle ?? existing?.angle, 600),
    pillar: cleanString(input.pillar ?? existing?.pillar, 80),
    format: cleanString(input.format ?? existing?.format, 80),
    status,
    priority,
    viralScore,
    scheduledDate: sanitizeDate(input.scheduledDate ?? existing?.scheduledDate),
    scheduledTime: sanitizeTime(input.scheduledTime ?? existing?.scheduledTime),
    outline: cleanString(input.outline ?? existing?.outline, 6000),
    thumbnailConcept: cleanString(input.thumbnailConcept ?? existing?.thumbnailConcept, 800),
    caption: cleanString(input.caption ?? existing?.caption, 3000),
    hashtags: cleanList(input.hashtags ?? existing?.hashtags, 30, 60),
    keywords: cleanList(input.keywords ?? existing?.keywords, 25, 80),
    cta: cleanString(input.cta ?? existing?.cta, 400),
    whyItWorks: cleanString(input.whyItWorks ?? existing?.whyItWorks, 800),
    referenceUrls: cleanList(input.referenceUrls ?? existing?.referenceUrls, 10, 300),
    notes: cleanString(input.notes ?? existing?.notes, 4000),
    aiProvider,
    aiCritique: cleanString(input.aiCritique ?? existing?.aiCritique, 3000),
    checklist: normalizeChecklist(input.checklist ?? existing?.checklist),
    createdAt: existing?.createdAt || ts,
    updatedAt: ts
  };
}

export function readPlannerData(dataFile = DEFAULT_DATA_FILE) {
  const empty = {
    version: 1,
    channels: [],
    topics: [],
    updatedAt: nowIso()
  };
  try {
    if (!fs.existsSync(dataFile)) return empty;
    const parsed = JSON.parse(fs.readFileSync(dataFile, 'utf-8'));
    if (!parsed || typeof parsed !== 'object') return empty;
    return {
      version: 1,
      channels: Array.isArray(parsed.channels) ? parsed.channels : [],
      topics: Array.isArray(parsed.topics) ? parsed.topics : [],
      updatedAt: parsed.updatedAt || nowIso()
    };
  } catch {
    return empty;
  }
}

export function savePlannerData(data, dataFile = DEFAULT_DATA_FILE) {
  const payload = {
    version: 1,
    channels: Array.isArray(data.channels) ? data.channels : [],
    topics: Array.isArray(data.topics) ? data.topics : [],
    updatedAt: nowIso()
  };
  writeAtomic(dataFile, JSON.stringify(payload, null, 2) + '\n');
  return payload;
}

export function upsertChannel(input, dataFile = DEFAULT_DATA_FILE) {
  const data = readPlannerData(dataFile);
  const idx = input?.id ? data.channels.findIndex(c => c.id === input.id) : -1;
  const existing = idx >= 0 ? data.channels[idx] : null;
  const channel = normalizeChannel(input, existing);
  if (idx >= 0) data.channels[idx] = channel;
  else data.channels.push(channel);
  savePlannerData(data, dataFile);
  return { channel, data };
}

export function deleteChannel(channelId, { deleteTopics = false } = {}, dataFile = DEFAULT_DATA_FILE) {
  const data = readPlannerData(dataFile);
  const before = data.channels.length;
  data.channels = data.channels.filter(c => c.id !== channelId);
  if (data.channels.length === before) throw new Error('Channel not found.');
  if (deleteTopics) {
    data.topics = data.topics.filter(t => t.channelId !== channelId);
  }
  savePlannerData(data, dataFile);
  return { deleted: channelId, data };
}

export function upsertTopic(input, dataFile = DEFAULT_DATA_FILE) {
  const data = readPlannerData(dataFile);
  const idx = input?.id ? data.topics.findIndex(t => t.id === input.id) : -1;
  const existing = idx >= 0 ? data.topics[idx] : null;
  const topic = normalizeTopic(input, existing);
  if (!data.channels.some(c => c.id === topic.channelId)) {
    throw new Error('Selected channel/page does not exist.');
  }
  if (idx >= 0) data.topics[idx] = topic;
  else data.topics.unshift(topic);
  savePlannerData(data, dataFile);
  return { topic, data };
}

export function bulkAddTopics(channelId, items, { aiProvider = 'manual', defaultStatus = 'idea' } = {}, dataFile = DEFAULT_DATA_FILE) {
  const data = readPlannerData(dataFile);
  const channel = data.channels.find(c => c.id === channelId);
  if (!channel) throw new Error('Selected channel/page does not exist.');
  const added = [];
  for (const raw of Array.isArray(items) ? items : []) {
    if (!raw || !cleanString(raw.title)) continue;
    const topic = normalizeTopic({
      ...raw,
      channelId,
      format: raw.format || channel.formats?.[0] || FORMAT_PRESETS[channel.platform][0],
      scheduledTime: raw.scheduledTime || (raw.scheduledDate ? channel.defaultTime : ''),
      status: raw.status || (raw.scheduledDate ? 'planned' : defaultStatus),
      aiProvider: raw.aiProvider || aiProvider
    });
    data.topics.unshift(topic);
    added.push(topic);
  }
  savePlannerData(data, dataFile);
  return { added, data };
}

export function deleteTopic(topicId, dataFile = DEFAULT_DATA_FILE) {
  const data = readPlannerData(dataFile);
  const before = data.topics.length;
  data.topics = data.topics.filter(t => t.id !== topicId);
  if (data.topics.length === before) throw new Error('Topic not found.');
  savePlannerData(data, dataFile);
  return { deleted: topicId, data };
}

export function duplicateTopicToChannel(topicId, targetChannelId, dataFile = DEFAULT_DATA_FILE) {
  const data = readPlannerData(dataFile);
  const src = data.topics.find(t => t.id === topicId);
  if (!src) throw new Error('Source topic not found.');
  const target = data.channels.find(c => c.id === targetChannelId);
  if (!target) throw new Error('Target channel/page not found.');
  const copy = normalizeTopic({
    ...src,
    id: '',
    channelId: target.id,
    format: target.formats?.[0] || FORMAT_PRESETS[target.platform][0],
    status: 'idea',
    scheduledDate: '',
    checklist: { ...DEFAULT_CHECKLIST },
    notes: `${src.notes ? `${src.notes}\n\n` : ''}Adapted from "${src.title}".`
  });
  data.topics.unshift(copy);
  savePlannerData(data, dataFile);
  return { topic: copy, data };
}

export function importChannelsFromNotebookVault(dataFile = DEFAULT_DATA_FILE, vaultFile = NOTEBOOK_VAULT_FILE) {
  if (!fs.existsSync(vaultFile)) {
    return { imported: 0, message: 'No Notebook Videos vault file found yet.', data: readPlannerData(dataFile) };
  }
  const vault = JSON.parse(fs.readFileSync(vaultFile, 'utf-8'));
  const data = readPlannerData(dataFile);
  const existingKeys = new Set(data.channels.map(c => `${c.platform}:${c.name.toLowerCase()}`));
  let imported = 0;

  for (const yt of Array.isArray(vault.youtubeChannels) ? vault.youtubeChannels : []) {
    const name = cleanString(yt.name || yt.channelName, 120);
    if (!name || existingKeys.has(`youtube:${name.toLowerCase()}`)) continue;
    data.channels.push(normalizeChannel({
      platform: 'youtube',
      name,
      handle: yt.handle || '',
      url: yt.channelId ? `https://youtube.com/channel/${yt.channelId}` : '',
      niche: yt.niche || 'YouTube Documentary / Explainer',
      linkedWorkspace: 'notebook-videos'
    }));
    existingKeys.add(`youtube:${name.toLowerCase()}`);
    imported += 1;
  }

  for (const fb of Array.isArray(vault.facebookPages) ? vault.facebookPages : []) {
    const name = cleanString(fb.name || fb.pageName, 120);
    if (!name || existingKeys.has(`facebook:${name.toLowerCase()}`)) continue;
    data.channels.push(normalizeChannel({
      platform: 'facebook',
      name,
      url: fb.pageId ? `https://facebook.com/${fb.pageId}` : '',
      niche: fb.niche || 'Facebook Video & Reels',
      linkedWorkspace: 'notebook-videos'
    }));
    existingKeys.add(`facebook:${name.toLowerCase()}`);
    imported += 1;
  }

  if (imported > 0) savePlannerData(data, dataFile);
  return {
    imported,
    message: imported ? `Imported ${imported} channel/page profile(s) from Notebook Videos Vault.` : 'All vault channels/pages are already in your planner.',
    data
  };
}

// ============================================================================
// AI PROMPT BUILDERS (Gemini API, Gemini Browser, Claude Browser, ChatGPT Browser)
// ============================================================================
export function buildGenerateTopicsPrompt(channel, options = {}, existingTopics = []) {
  const mode = ['batch', 'calendar', 'series'].includes(options.mode) ? options.mode : 'batch';
  const count = Math.max(1, Math.min(30, Number(options.count) || (mode === 'calendar' ? 7 : 8)));
  const startDate = sanitizeDate(options.startDate) || new Date().toISOString().slice(0, 10);
  const focus = cleanString(options.focus, 1200);
  const targetPillar = cleanString(options.pillar, 80);
  const targetFormat = cleanString(options.format, 80) || channel.formats?.[0] || FORMAT_PRESETS[channel.platform][0];
  const recentTitles = (Array.isArray(existingTopics) ? existingTopics : [])
    .filter(t => t.channelId === channel.id)
    .slice(0, 60)
    .map(t => `- ${t.title}`)
    .join('\n');

  const modeInstruction = mode === 'calendar'
    ? `Create a ${count}-post publishing calendar starting on ${startDate}. Assign realistic "scheduledDate" values (YYYY-MM-DD) matching the posting days (${(channel.postingDays || []).join(', ') || 'spread evenly'}) and balance topics across the content pillars.`
    : mode === 'series'
      ? `Create a tightly connected ${count}-part episodic series arc where each episode builds curiosity for the next (Part 1 to Part ${count}). Leave "scheduledDate" as "" unless a schedule is obvious.`
      : `Generate ${count} distinct, high-retention, click-worthy topic ideas. Leave "scheduledDate" as "" (unless dates are specifically requested in the focus).`;

  return `You are an elite YouTube & Facebook content strategist and viral packaging expert.
Generate fresh, high-performing content topics for the following ${channel.platform === 'youtube' ? 'YouTube Channel' : 'Facebook Page'}:

CHANNEL / PAGE PROFILE:
- Platform: ${channel.platform.toUpperCase()}
- Name: ${channel.name}${channel.handle ? ` (${channel.handle})` : ''}
- Niche: ${channel.niche || 'General'}
- Target Audience: ${channel.audience || 'Broad audience'}
- Language: ${channel.language || 'English'}
- Tone & Style: ${channel.tone || 'Engaging'}
- Target Format: ${targetFormat}
- Content Pillars: ${(channel.pillars || []).join(', ') || 'Mix of educational, emotional, trending, and evergreen'}
- Posting Cadence: ${channel.cadence || 'Consistent'} (Days: ${(channel.postingDays || []).join(', ') || 'Flexible'})
- Brand Rules / Do's & Don'ts: ${channel.brandRules || 'None specified'}

TASK:
${modeInstruction}
${targetPillar ? `- Focus primarily on pillar: ${targetPillar}` : ''}
${focus ? `- Special user direction / theme / trend: ${focus}` : ''}

ALREADY PLANNED OR PUBLISHED TOPICS (DO NOT REPEAT OR DUPLICATE THESE):
${recentTitles || '(None yet)'}

OUTPUT RULES (STRICT):
Return ONLY valid JSON — no prose before or after, no markdown commentary outside a single JSON object.
Use this exact schema:
{
  "strategyNote": "1-2 sentence strategic rationale for this batch",
  "topics": [
    {
      "title": "Scroll-stopping title in the channel's language",
      "altTitles": ["Alternate title option 1", "Alternate title option 2"],
      "hook": "Exact first 3-second spoken/visual hook",
      "angle": "Unique angle or emotional/curiosity gap that makes this stand out",
      "pillar": "Content pillar name",
      "format": "${targetFormat}",
      "priority": "high | medium | low",
      "viralScore": 85,
      "scheduledDate": "YYYY-MM-DD or empty string",
      "thumbnailConcept": "Concrete visual composition + 2-4 word thumbnail text",
      "caption": "Ready-to-use short post caption or video description intro",
      "hashtags": ["#tag1", "#tag2", "#tag3"],
      "keywords": ["seo keyword 1", "seo keyword 2"],
      "cta": "Engagement prompt / call to action",
      "whyItWorks": "Brief psychological/algorithmic reason this topic will perform"
    }
  ]
}`;
}

export function buildExpandTopicPrompt(channel, topic, extraNotes = '') {
  return `You are an elite viral content producer and script architect for ${channel.platform === 'youtube' ? 'YouTube' : 'Facebook'}.
Expand this planned topic into a complete, production-ready content brief.

CHANNEL / PAGE:
- Platform: ${channel.platform.toUpperCase()}
- Name: ${channel.name}
- Niche: ${channel.niche || 'General'}
- Audience: ${channel.audience || 'General'}
- Language: ${channel.language || 'English'}
- Tone: ${channel.tone || 'Engaging'}
- Brand Rules: ${channel.brandRules || 'None'}

TOPIC TO EXPAND:
- Title: ${topic.title}
- Format: ${topic.format || FORMAT_PRESETS[channel.platform][0]}
- Pillar: ${topic.pillar || 'General'}
- Current Hook: ${topic.hook || '(none)'}
- Angle: ${topic.angle || '(none)'}
- Existing Notes: ${topic.notes || '(none)'}
${extraNotes ? `- Extra User Instructions: ${cleanString(extraNotes, 800)}` : ''}

OUTPUT RULES (STRICT):
Return ONLY valid JSON with this exact schema:
{
  "title": "Best refined title",
  "altTitles": ["A/B Title 1", "A/B Title 2", "A/B Title 3", "A/B Title 4"],
  "hook": "Exact word-for-word 0-5 second hook + opening visual",
  "angle": "Sharpened core angle",
  "outline": "Detailed beat-by-beat production outline / script structure with timestamps or scene beats",
  "thumbnailConcept": "Specific visual layout, focal expression/object, lighting, and bold 2-4 word text overlay",
  "caption": "Full ready-to-paste description or Facebook post caption",
  "hashtags": ["#tag1", "#tag2", "#tag3", "#tag4", "#tag5"],
  "keywords": ["keyword1", "keyword2", "keyword3", "keyword4"],
  "cta": "High-converting comment/share/subscribe CTA",
  "whyItWorks": "Why retention and CTR will be high",
  "viralScore": 88
}`;
}

export function buildCritiqueTopicPrompt(channel, topic, focus = '') {
  return `You are a brutally honest, high-performing YouTube & Facebook growth strategist.
Critique and upgrade the following planned topic so it achieves higher CTR, stronger 3-second retention, and more shares/comments.

CHANNEL / PAGE:
- Platform: ${channel.platform.toUpperCase()} | Name: ${channel.name}
- Niche: ${channel.niche || 'General'} | Language: ${channel.language || 'English'}
- Audience: ${channel.audience || 'General'} | Tone: ${channel.tone || 'Engaging'}

TOPIC TO CRITIQUE:
- Title: ${topic.title}
- Format: ${topic.format || ''}
- Hook: ${topic.hook || '(missing)'}
- Angle: ${topic.angle || '(missing)'}
- Thumbnail Concept: ${topic.thumbnailConcept || '(missing)'}
- Outline: ${(topic.outline || '').slice(0, 1200) || '(none)'}
${focus ? `- Specific critique focus: ${cleanString(focus, 500)}` : ''}

OUTPUT RULES (STRICT):
Return ONLY valid JSON:
{
  "viralScore": 86,
  "critique": "Concise bullet-point critique: Strengths, Weaknesses / Drop-off Risks, and Specific Fixes",
  "upgradedTitle": "Stronger curiosity-gap title",
  "altTitles": ["Alt 1", "Alt 2", "Alt 3"],
  "upgradedHook": "Sharper 3-second opening hook",
  "upgradedThumbnail": "Higher-contrast thumbnail concept",
  "upgradedAngle": "More compelling angle"
}`;
}

// ============================================================================
// ROBUST JSON EXTRACTION & RESPONSE PARSERS
// ============================================================================
export function extractJsonLoose(rawText) {
  const s = String(rawText || '').trim().replace(/[\u201C\u201D]/g, '"');
  if (!s) throw new Error('AI returned empty text.');

  const tryParse = candidate => {
    try { return JSON.parse(candidate); } catch { return null; }
  };

  // 1. Direct parse
  let parsed = tryParse(s);
  if (parsed) return parsed;

  // 2. Fenced ```json ... ``` blocks
  const fences = [...s.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map(m => m[1].trim());
  for (const block of fences.sort((a, b) => b.length - a.length)) {
    parsed = tryParse(block);
    if (parsed) return parsed;
  }

  // 3. Balanced outer { ... } or [ ... ]
  const firstBrace = s.indexOf('{');
  const lastBrace = s.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    parsed = tryParse(s.slice(firstBrace, lastBrace + 1));
    if (parsed) return parsed;
  }
  const firstBracket = s.indexOf('[');
  const lastBracket = s.lastIndexOf(']');
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    parsed = tryParse(s.slice(firstBracket, lastBracket + 1));
    if (parsed) return parsed;
  }

  throw new Error('Could not parse structured JSON from AI response.');
}

export function parseGeneratedTopicsResponse(rawText) {
  const parsed = extractJsonLoose(rawText);
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.topics)
      ? parsed.topics
      : Array.isArray(parsed?.ideas)
        ? parsed.ideas
        : [];
  if (!list.length) {
    throw new Error('AI response JSON did not contain any topics.');
  }
  return {
    strategyNote: cleanString(parsed?.strategyNote || '', 600),
    topics: list
      .filter(item => item && typeof item === 'object' && cleanString(item.title))
      .map(item => ({
        title: cleanString(item.title, 260),
        altTitles: cleanList(item.altTitles, 6, 220),
        hook: cleanString(item.hook, 600),
        angle: cleanString(item.angle, 600),
        pillar: cleanString(item.pillar, 80),
        format: cleanString(item.format, 80),
        priority: VALID_PRIORITIES.has(String(item.priority || '').toLowerCase())
          ? String(item.priority).toLowerCase()
          : 'medium',
        viralScore: Number.isFinite(Number(item.viralScore))
          ? Math.max(0, Math.min(100, Math.round(Number(item.viralScore))))
          : 75,
        scheduledDate: sanitizeDate(item.scheduledDate),
        thumbnailConcept: cleanString(item.thumbnailConcept, 800),
        caption: cleanString(item.caption, 3000),
        hashtags: cleanList(item.hashtags, 20, 60),
        keywords: cleanList(item.keywords, 15, 80),
        cta: cleanString(item.cta, 400),
        whyItWorks: cleanString(item.whyItWorks, 800)
      }))
  };
}

export function parseExpandedBriefResponse(rawText) {
  const p = extractJsonLoose(rawText);
  if (!p || typeof p !== 'object' || Array.isArray(p)) {
    throw new Error('Expected a JSON object for expanded topic brief.');
  }
  return {
    title: cleanString(p.title, 260),
    altTitles: cleanList(p.altTitles, 8, 220),
    hook: cleanString(p.hook, 600),
    angle: cleanString(p.angle, 600),
    outline: cleanString(p.outline, 6000),
    thumbnailConcept: cleanString(p.thumbnailConcept, 800),
    caption: cleanString(p.caption, 3000),
    hashtags: cleanList(p.hashtags, 30, 60),
    keywords: cleanList(p.keywords, 25, 80),
    cta: cleanString(p.cta, 400),
    whyItWorks: cleanString(p.whyItWorks, 800),
    viralScore: Number.isFinite(Number(p.viralScore))
      ? Math.max(0, Math.min(100, Math.round(Number(p.viralScore))))
      : undefined
  };
}

export function parseCritiqueResponse(rawText) {
  const p = extractJsonLoose(rawText);
  if (!p || typeof p !== 'object' || Array.isArray(p)) {
    throw new Error('Expected a JSON object for AI critique.');
  }
  return {
    viralScore: Number.isFinite(Number(p.viralScore))
      ? Math.max(0, Math.min(100, Math.round(Number(p.viralScore))))
      : undefined,
    critique: cleanString(p.critique, 3000),
    upgradedTitle: cleanString(p.upgradedTitle, 260),
    altTitles: cleanList(p.altTitles, 6, 220),
    upgradedHook: cleanString(p.upgradedHook, 600),
    upgradedThumbnail: cleanString(p.upgradedThumbnail, 800),
    upgradedAngle: cleanString(p.upgradedAngle, 600)
  };
}

// ============================================================================
// EXPORTS (CSV & MARKDOWN)
// ============================================================================
function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportTopicsToCsv(data, channelId = '') {
  const channelMap = new Map((data.channels || []).map(c => [c.id, c]));
  const rows = (data.topics || []).filter(t => !channelId || t.channelId === channelId);
  const headers = [
    'Platform', 'Channel/Page', 'Status', 'Scheduled Date', 'Scheduled Time',
    'Priority', 'Viral Score', 'Pillar', 'Format', 'Title', 'Hook', 'Angle',
    'Thumbnail Concept', 'Caption', 'Hashtags', 'Keywords', 'CTA', 'AI Source'
  ];
  const lines = [headers.map(csvEscape).join(',')];
  for (const t of rows) {
    const ch = channelMap.get(t.channelId);
    lines.push([
      ch?.platform || '',
      ch?.name || '',
      t.status,
      t.scheduledDate,
      t.scheduledTime,
      t.priority,
      t.viralScore,
      t.pillar,
      t.format,
      t.title,
      t.hook,
      t.angle,
      t.thumbnailConcept,
      t.caption,
      (t.hashtags || []).join(' '),
      (t.keywords || []).join(', '),
      t.cta,
      t.aiProvider
    ].map(csvEscape).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

export function exportTopicsToMarkdown(data, channelId = '') {
  const channelMap = new Map((data.channels || []).map(c => [c.id, c]));
  const rows = (data.topics || []).filter(t => !channelId || t.channelId === channelId);
  const parts = ['# Topic Generator & Planner Export\n'];
  for (const t of rows) {
    const ch = channelMap.get(t.channelId);
    parts.push(`## ${t.title}`);
    parts.push(`- **Channel/Page:** ${ch ? `${ch.name} (${ch.platform.toUpperCase()})` : t.channelId}`);
    parts.push(`- **Status:** ${t.status} | **Priority:** ${t.priority} | **Score:** ${t.viralScore}/100`);
    if (t.scheduledDate) parts.push(`- **Scheduled:** ${t.scheduledDate}${t.scheduledTime ? ` at ${t.scheduledTime}` : ''}`);
    if (t.pillar || t.format) parts.push(`- **Pillar / Format:** ${t.pillar || '—'} · ${t.format || '—'}`);
    if (t.hook) parts.push(`- **Hook:** ${t.hook}`);
    if (t.angle) parts.push(`- **Angle:** ${t.angle}`);
    if (t.thumbnailConcept) parts.push(`- **Thumbnail:** ${t.thumbnailConcept}`);
    if (t.outline) parts.push(`\n### Outline\n${t.outline}\n`);
    if (t.caption) parts.push(`\n### Caption\n${t.caption}\n`);
    if (t.hashtags?.length) parts.push(`**Hashtags:** ${t.hashtags.join(' ')}`);
    parts.push('\n---\n');
  }
  return parts.join('\n');
}
