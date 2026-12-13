import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ENGLISH_TOPICS, SEED_ENGLISH_QUESTIONS } from './loksewa-english-seed.mjs';

export { ENGLISH_TOPICS };

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXTRA_SEEDS_DIR = path.join(HERE, 'english-seeds');

function loadAllSeedQuestions() {
  const all = [...SEED_ENGLISH_QUESTIONS];
  if (fs.existsSync(EXTRA_SEEDS_DIR)) {
    const files = fs.readdirSync(EXTRA_SEEDS_DIR).filter(f => f.endsWith('.json')).sort();
    for (const f of files) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(EXTRA_SEEDS_DIR, f), 'utf-8'));
        const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.questions) ? parsed.questions : []);
        list.forEach((item, idx) => {
          all.push({
            ...item,
            id: item.id || `en-${f.replace(/\.json$/i, '')}-${String(idx + 1).padStart(3, '0')}`,
          });
        });
      } catch { /* ignore incomplete/invalid seed file */ }
    }
  }
  return all;
}

const TOPIC_MAP = Object.fromEntries(ENGLISH_TOPICS.map(t => [t.id, t]));

const TOPIC_IMAGE_PROMPTS = {
  'synonyms-antonyms': 'Ultra-realistic DSLR editorial photograph of a vintage open leather-bound English dictionary beside a gleaming brass fountain pen and warm reading lamp on an oak desk, crisp sharp focus, shallow depth of field, centered subject, no text, no letters, no watermark',
  'one-word': 'Ultra-realistic DSLR editorial photograph of a classic wooden library desk with stacked hardcover books, magnifying glass, and warm golden sunlight streaming through tall windows, shallow depth of field, centered subject, no text, no letters, no watermark',
  'derivatives-spelling': 'Ultra-realistic DSLR close-up photograph of vintage ivory typewriter keys and a fountain pen on warm cream paper under soft studio light, shallow depth of field, centered subject, no text, no letters, no watermark',
  'homophones': 'Ultra-realistic DSLR editorial photograph of two identical crystal hourglasses and a brass balance scale on a dark slate surface with warm rim lighting, sharp focus, centered subject, no text, no letters, no watermark',
  'subject-verb': 'Ultra-realistic DSLR editorial photograph of polished brass balance weights and precision gears arranged neatly on a dark wooden studio table, warm golden side lighting, centered subject, no text, no letters, no watermark',
  'tense-aspect': 'Ultra-realistic DSLR macro photograph of an antique gold pocket watch beside a glowing sand hourglass on rich dark wood, dramatic warm bokeh lighting, centered subject, no text, no letters, no watermark',
  'prepositions-conj': 'Ultra-realistic DSLR editorial photograph of an architectural compass, glowing brass bridge miniature, and wooden desk globe in warm afternoon light, crisp focus, centered subject, no text, no letters, no watermark',
  'articles': 'Ultra-realistic DSLR editorial photograph of a stately historic university lecture hall podium with warm brass desk lamp and leather notebooks, shallow depth of field, centered subject, no text, no letters, no watermark',
  'conditionals-causative': 'Ultra-realistic DSLR editorial photograph of two sunlit wooden pathways diverging in an autumn forest with dramatic golden light rays, cinematic bokeh, centered subject, no text, no letters, no watermark',
  'voice-narration': 'Ultra-realistic DSLR editorial photograph of a classic studio condenser microphone and warm amber desk lamp in an upscale broadcast booth, crisp sharp focus, centered subject, no text, no letters, no watermark',
  'question-tags': 'Ultra-realistic DSLR editorial photograph of a sleek chess knight piece standing spotlighted on a polished marble chessboard, moody studio lighting, centered subject, no text, no letters, no watermark',
  'phrasal-idioms': 'Ultra-realistic DSLR editorial photograph of a glowing brass oil lamp beside open study notebooks at midnight under warm golden candlelight, rich cinematic contrast, centered subject, no text, no letters, no watermark',
  'modifiers-usage': 'Ultra-realistic DSLR editorial photograph of a polished gold fountain pen nib resting on crisp parchment beside brass eyeglasses in warm sunlight, shallow depth of field, centered subject, no text, no letters, no watermark',
};

function englishDir(root) {
  const dir = path.join(root, 'projects', 'loksewa-sheet', 'english');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function bankFile(root) {
  return path.join(englishDir(root), 'bank.json');
}

function sentFile(root) {
  return path.join(englishDir(root), 'sent.json');
}

function writeAtomic(fp, data) {
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  const tmp = `${fp}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, fp);
}

export function normalizeQuestionKey(q) {
  return String(q || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function defaultImagePromptForTopic(topicId) {
  return TOPIC_IMAGE_PROMPTS[topicId] || TOPIC_IMAGE_PROMPTS['synonyms-antonyms'];
}

function hydrateQuestion(raw, fallbackId) {
  const topicId = TOPIC_MAP[raw?.topicId] ? raw.topicId : (
    ENGLISH_TOPICS.find(t => t.label.toLowerCase() === String(raw?.topic || '').toLowerCase())?.id || 'subject-verb'
  );
  const tMeta = TOPIC_MAP[topicId];
  const opts = Array.isArray(raw?.options)
    ? raw.options.map(o => String(o ?? '').trim()).filter(Boolean).slice(0, 4)
    : (raw?.options && typeof raw.options === 'object'
        ? ['A', 'B', 'C', 'D'].map(k => String(raw.options[k] ?? '').trim()).filter(Boolean)
        : []);
  let answer = String(raw?.answer || '').trim();
  if (!answer && raw?.correct_option && raw?.options && !Array.isArray(raw.options)) {
    answer = String(raw.options[String(raw.correct_option).trim().toUpperCase()] || '').trim();
  }
  if (!answer && raw?.correct_option && opts.length) {
    const idx = ['A', 'B', 'C', 'D'].indexOf(String(raw.correct_option).trim().toUpperCase());
    if (idx >= 0 && opts[idx]) answer = opts[idx];
  }
  if (opts.length && !opts.includes(answer)) {
    const ci = opts.findIndex(o => o.toLowerCase() === answer.toLowerCase());
    answer = ci >= 0 ? opts[ci] : opts[0];
  }
  const question = String(raw?.question || '').trim();
  return {
    id: String(raw?.id || fallbackId || `en-${randomUUID().slice(0, 8)}`),
    topicId,
    topic: tMeta.label,
    section: tMeta.section,
    question_type: question.includes('_______') ? 'fill_in_the_blank' : 'mcq',
    difficulty: ['easy', 'medium', 'hard'].includes(String(raw?.difficulty || '').toLowerCase())
      ? String(raw.difficulty).toLowerCase()
      : 'medium',
    provenance: String(raw?.provenance || 'AI Generated').trim(),
    question,
    options: opts,
    answer,
    explanation: String(raw?.explanation || '').trim(),
    imagePrompt: String(raw?.imagePrompt || '').trim() || defaultImagePromptForTopic(topicId),
  };
}

export function loadEnglishBank(root) {
  const fp = bankFile(root);
  let stored = [];
  if (fs.existsSync(fp)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf-8'));
      stored = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.questions) ? parsed.questions : []);
    } catch {
      stored = [];
    }
  }
  const byId = new Map();
  const byKey = new Set();
  const merged = [];

  const pushItem = (item) => {
    const h = hydrateQuestion(item);
    if (!h.question || h.options.length < 2) return;
    const key = normalizeQuestionKey(h.question);
    if (byId.has(h.id) || byKey.has(key)) return;
    byId.set(h.id, h);
    byKey.add(key);
    merged.push(h);
  };

  for (const s of stored) pushItem(s);
  let addedSeed = false;
  for (const seed of loadAllSeedQuestions()) {
    const key = normalizeQuestionKey(seed.question);
    if (!byId.has(seed.id) && !byKey.has(key)) {
      pushItem(seed);
      addedSeed = true;
    }
  }

  if (!fs.existsSync(fp) || addedSeed) {
    writeAtomic(fp, { updatedAt: new Date().toISOString(), questions: merged });
  }
  return merged;
}

export function loadSentMap(root) {
  const fp = sentFile(root);
  if (!fs.existsSync(fp)) return { records: {}, history: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf-8'));
    return {
      records: parsed?.records && typeof parsed.records === 'object' ? parsed.records : {},
      history: Array.isArray(parsed?.history) ? parsed.history : [],
    };
  } catch {
    return { records: {}, history: [] };
  }
}

export function getEnglishStudioState(root) {
  const questions = loadEnglishBank(root);
  const sent = loadSentMap(root);
  const sentIds = new Set(Object.keys(sent.records));
  const sentCount = questions.filter(q => sentIds.has(q.id)).length;
  const topicCounts = {};
  for (const t of ENGLISH_TOPICS) topicCounts[t.id] = { total: 0, unsent: 0, sent: 0 };
  for (const q of questions) {
    if (!topicCounts[q.topicId]) topicCounts[q.topicId] = { total: 0, unsent: 0, sent: 0 };
    topicCounts[q.topicId].total++;
    if (sentIds.has(q.id)) topicCounts[q.topicId].sent++;
    else topicCounts[q.topicId].unsent++;
  }
  return {
    topics: ENGLISH_TOPICS.map(t => ({ ...t, ...(topicCounts[t.id] || { total: 0, unsent: 0, sent: 0 }) })),
    stats: {
      total: questions.length,
      sent: sentCount,
      unsent: questions.length - sentCount,
      batchesSent: sent.history.length,
    },
    questions,
    sentRecords: sent.records,
    sentHistory: sent.history.slice(0, 40),
  };
}

export function markEnglishQuestionsSent(root, ids = [], { setName = '', channel = 'loksewa-main' } = {}) {
  const sent = loadSentMap(root);
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean))];
  if (!cleanIds.length) return getEnglishStudioState(root);
  const now = new Date().toISOString();
  for (const id of cleanIds) {
    const prev = sent.records[id];
    sent.records[id] = {
      sentAt: now,
      setName: String(setName || prev?.setName || 'English MCQ Set').trim(),
      channel: String(channel || 'loksewa-main'),
      count: (prev?.count || 0) + 1,
    };
  }
  sent.history.unshift({
    id: `batch-${Date.now().toString(36)}`,
    sentAt: now,
    setName: String(setName || 'English MCQ Set').trim(),
    channel: String(channel || 'loksewa-main'),
    count: cleanIds.length,
    questionIds: cleanIds,
  });
  if (sent.history.length > 100) sent.history = sent.history.slice(0, 100);
  writeAtomic(sentFile(root), sent);
  return getEnglishStudioState(root);
}

export function unmarkEnglishQuestionsSent(root, ids = [], resetAll = false) {
  const sent = loadSentMap(root);
  if (resetAll) {
    sent.records = {};
  } else {
    for (const id of (Array.isArray(ids) ? ids : [])) {
      delete sent.records[String(id)];
    }
  }
  writeAtomic(sentFile(root), sent);
  return getEnglishStudioState(root);
}

export function addEnglishQuestionsToBank(root, incoming = []) {
  const existing = loadEnglishBank(root);
  const byKey = new Set(existing.map(q => normalizeQuestionKey(q.question)));
  const added = [];
  for (const raw of (Array.isArray(incoming) ? incoming : [incoming])) {
    const h = hydrateQuestion(raw, `en-ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
    if (!h.question || h.options.length < 4) continue;
    const key = normalizeQuestionKey(h.question);
    if (byKey.has(key)) continue;
    byKey.add(key);
    existing.unshift(h);
    added.push(h);
  }
  if (added.length) {
    writeAtomic(bankFile(root), { updatedAt: new Date().toISOString(), questions: existing });
  }
  return { addedCount: added.length, added, state: getEnglishStudioState(root) };
}

export function deleteEnglishQuestion(root, id) {
  const existing = loadEnglishBank(root);
  const next = existing.filter(q => q.id !== String(id));
  writeAtomic(bankFile(root), { updatedAt: new Date().toISOString(), questions: next });
  return getEnglishStudioState(root);
}

export function buildEnglishMcqAiPrompt({ topicId = 'mixed', count = 15, difficulty = 'mixed', existingQuestions = [] } = {}) {
  const n = Math.max(5, Math.min(30, Number(count) || 15));
  const topicObj = TOPIC_MAP[topicId];
  const topicInstruction = topicObj
    ? `Focus ALL ${n} questions on topic "${topicObj.label}" (topicId: "${topicObj.id}").`
    : `Generate a balanced mix across all 13 topics (35% Vocabulary, 40% Core Grammar & Syntax, 25% Transformations & Usage). Valid topicId values: ${ENGLISH_TOPICS.map(t => `"${t.id}"`).join(', ')}.`;

  const avoidSample = existingQuestions.slice(0, 35).map(q => `- ${q.question}`).join('\n');

  return [
    'You are an expert English competitive-exam & viral US/global quiz writer creating high-engagement 4-option MCQs and Fill-in-the-Blanks.',
    'STRICT CONSTRAINTS (NEVER VIOLATE):',
    '1. ONLY standalone 1-sentence 4-option MCQs or single-sentence Fill-in-the-Blanks (use _______ for blanks, max 25 words per question).',
    '2. NEVER generate reading comprehension passages, paragraphs, essays, letters, summaries, or translations.',
    '3. Target BOTH US/global English-quiz audiences (tricky viral grammar/homophone/idiom traps that spark comments) AND Nepal PSC Officer / Police / Army competitive exam standards.',
    '4. Every question must have EXACTLY ONE unambiguously correct answer and 3 plausible distractors.',
    '5. Include a crisp 1-sentence grammar/vocabulary rule in "explanation".',
    '',
    topicInstruction,
    `Difficulty: ${difficulty === 'mixed' ? 'mix of easy (30%), medium (50%), and hard (20%)' : difficulty}.`,
    avoidSample ? `\nDO NOT REPEAT any of these existing questions:\n${avoidSample}\n` : '',
    'Return ONLY valid JSON wrapped in ```json ... ``` with this exact schema:',
    '{',
    '  "questions": [',
    '    {',
    '      "topicId": "subject-verb",',
    '      "difficulty": "medium",',
    '      "question": "Neither the captain nor the sailors _______ aware of the reef.",',
    '      "options": ["was", "were", "is", "has been"],',
    '      "answer": "were",',
    '      "explanation": "With neither...nor, the verb agrees with the closest subject (sailors -> plural were)."',
    '    }',
    '  ]',
    '}',
  ].filter(Boolean).join('\n');
}

export function extractEnglishQuestionsJson(raw) {
  const txt = String(raw || '').trim();
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : txt;
  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first >= 0 && last > first) {
    const parsed = JSON.parse(candidate.slice(first, last + 1));
    if (Array.isArray(parsed.questions)) return parsed.questions;
  }
  const aFirst = candidate.indexOf('[');
  const aLast = candidate.lastIndexOf(']');
  if (aFirst >= 0 && aLast > aFirst) {
    return JSON.parse(candidate.slice(aFirst, aLast + 1));
  }
  throw new Error('AI response did not contain a valid JSON questions array.');
}
