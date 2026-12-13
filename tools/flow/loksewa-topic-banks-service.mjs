import fs from 'node:fs';
import path from 'node:path';

function banksRoot(root) {
  return path.join(root, 'projects', 'loksewa-sheet', 'banks');
}

export function slugifyBankName(name) {
  const s = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return s || `topic-${Date.now().toString(36)}`;
}

function bankDir(root, slug) {
  const safe = slugifyBankName(slug);
  return path.join(banksRoot(root), safe);
}

function metaFile(root, slug) { return path.join(bankDir(root, slug), 'meta.json'); }
function bankFile(root, slug) { return path.join(bankDir(root, slug), 'bank.json'); }
function sentFile(root, slug) { return path.join(bankDir(root, slug), 'sent.json'); }

function writeAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

export function normalizeQuestionKey(q) {
  return String(q || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const DEDUP_STOPWORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'of', 'in', 'to', 'for', 'on', 'at', 'by', 'from', 'with',
  'a', 'an', 'and', 'or', 'as', 'that', 'this', 'which', 'what', 'who', 'where', 'when', 'how',
  'following', 'correct', 'statement', 'about', 'known', 'called', 'not', 'true', 'false',
]);

function questionTokenSet(q) {
  const norm = normalizeQuestionKey(q);
  const toks = norm.split(' ').filter(w => w.length >= 2 && !DEDUP_STOPWORDS.has(w));
  return new Set(toks);
}

export function isNearDuplicateQuestion(qText, ansText, existingEntries) {
  const normKey = normalizeQuestionKey(qText);
  if (!normKey) return true;
  const tokA = questionTokenSet(qText);
  const ansA = normalizeQuestionKey(ansText);
  for (const ex of existingEntries) {
    if (ex.key === normKey) return true;
    if (tokA.size >= 3 && ex.tokens.size >= 3) {
      let inter = 0;
      for (const t of tokA) if (ex.tokens.has(t)) inter++;
      const union = tokA.size + ex.tokens.size - inter;
      const jaccard = union > 0 ? inter / union : 0;
      if (jaccard >= 0.72) return true;
      if (ansA && ex.ansKey === ansA && jaccard >= 0.52) return true;
    }
  }
  return false;
}

function hydrateQuestion(raw, fallbackId, fallbackTopic = { id: 'general', name: 'General' }) {
  const rawOpts = raw?.options ?? raw?.o;
  const options = Array.isArray(rawOpts)
    ? rawOpts.map(o => String(o ?? '').trim()).filter(Boolean).slice(0, 4)
    : [];
  let answer = String(raw?.answer ?? raw?.a ?? '').trim();
  const letterIdx = { a: 0, b: 1, c: 2, d: 3 }[answer.toLowerCase().replace(/[^a-d]/g, '')];
  if (options.length && answer.length <= 2 && letterIdx !== undefined && options[letterIdx]) {
    answer = options[letterIdx];
  } else if (options.length && !options.some(o => o.toLowerCase() === answer.toLowerCase())) {
    if (typeof raw?.correct_idx === 'number' && options[raw.correct_idx]) {
      answer = options[raw.correct_idx];
    } else if (typeof raw?.answerIndex === 'number' && options[raw.answerIndex]) {
      answer = options[raw.answerIndex];
    } else {
      answer = options[0] || answer;
    }
  }
  const topicName = String(raw?.topic || raw?.t || fallbackTopic.name || 'General').trim();
  const topicId = slugifyBankName(raw?.topicId || topicName || fallbackTopic.id || 'general');
  const diffRaw = String(raw?.difficulty || raw?.d || '').toLowerCase();
  return {
    id: String(raw?.id || fallbackId),
    topicId,
    topic: topicName,
    section: String(raw?.section || topicName).trim(),
    difficulty: ['easy', 'medium', 'hard'].includes(diffRaw) ? diffRaw : 'medium',
    provenance: String(raw?.provenance || 'Gemini Browser Generated').trim(),
    question: String(raw?.question ?? raw?.q ?? '').trim(),
    options,
    answer,
    explanation: String(raw?.explanation ?? raw?.e ?? '').trim(),
  };
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

export function loadTopicMeta(root, slug) {
  const safe = slugifyBankName(slug);
  const raw = readJsonSafe(metaFile(root, safe), null);
  if (!raw) return null;
  return {
    slug: safe,
    name: String(raw.name || safe).trim(),
    icon: String(raw.icon || '📚').trim(),
    description: String(raw.description || '').trim(),
    examContext: String(raw.examContext || '').trim(),
    language: String(raw.language || 'english').trim(),
    userPrompt: String(raw.userPrompt || '').trim(),
    targetCount: Number(raw.targetCount || 100),
    useDeepResearch: Boolean(raw.useDeepResearch),
    geminiModel: String(raw.geminiModel || 'hydrogen').trim().toLowerCase(),
    syllabus: Array.isArray(raw.syllabus) ? raw.syllabus : [],
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

export function createOrUpdateTopicBank(root, payload = {}) {
  const slug = slugifyBankName(payload.slug || payload.name);
  const prev = loadTopicMeta(root, slug);
  const now = new Date().toISOString();
  const meta = {
    slug,
    name: String(payload.name || prev?.name || slug).trim(),
    icon: String(payload.icon || prev?.icon || '🧬').trim(),
    description: String(payload.description ?? prev?.description ?? '').trim(),
    examContext: String(payload.examContext ?? prev?.examContext ?? '').trim(),
    language: String(payload.language || prev?.language || 'english').trim(),
    userPrompt: String(payload.userPrompt ?? prev?.userPrompt ?? '').trim(),
    targetCount: Math.max(5, Math.min(5000, Number(payload.targetCount || prev?.targetCount || 200))),
    useDeepResearch: payload.useDeepResearch !== undefined ? Boolean(payload.useDeepResearch) : Boolean(prev?.useDeepResearch),
    geminiModel: String(payload.geminiModel || prev?.geminiModel || 'hydrogen').trim().toLowerCase(),
    syllabus: Array.isArray(payload.syllabus) ? payload.syllabus : (prev?.syllabus || []),
    createdAt: prev?.createdAt || now,
    updatedAt: now,
  };
  writeAtomic(metaFile(root, slug), meta);
  if (!fs.existsSync(bankFile(root, slug))) {
    writeAtomic(bankFile(root, slug), { updatedAt: now, questions: [] });
  }
  if (!fs.existsSync(sentFile(root, slug))) {
    writeAtomic(sentFile(root, slug), { records: {}, history: [] });
  }
  return meta;
}

export function listTopicBanks(root) {
  const dir = banksRoot(root);
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory());
  const out = [];
  for (const ent of entries) {
    const slug = ent.name;
    const meta = loadTopicMeta(root, slug);
    if (!meta) continue;
    const bank = readJsonSafe(bankFile(root, slug), { questions: [] });
    const sent = readJsonSafe(sentFile(root, slug), { records: {}, history: [] });
    const qs = Array.isArray(bank.questions) ? bank.questions : [];
    const sentIds = new Set(Object.keys(sent.records || {}));
    const sentCount = qs.filter(q => sentIds.has(q.id)).length;
    out.push({
      ...meta,
      stats: {
        total: qs.length,
        sent: sentCount,
        unsent: Math.max(0, qs.length - sentCount),
        batchesSent: Array.isArray(sent.history) ? sent.history.length : 0,
      },
    });
  }
  return out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

export function getTopicBankState(root, slug) {
  const safe = slugifyBankName(slug);
  const meta = loadTopicMeta(root, safe);
  if (!meta) throw new Error(`Topic bank "${safe}" not found.`);
  const bank = readJsonSafe(bankFile(root, safe), { questions: [] });
  const sent = readJsonSafe(sentFile(root, safe), { records: {}, history: [] });
  const questions = Array.isArray(bank.questions) ? bank.questions : [];
  const sentRecords = sent.records && typeof sent.records === 'object' ? sent.records : {};
  const sentHistory = Array.isArray(sent.history) ? sent.history : [];
  const sentIds = new Set(Object.keys(sentRecords));

  const topicMap = new Map();
  for (const ch of (meta.syllabus || [])) {
    const tid = slugifyBankName(ch.id || ch.name);
    topicMap.set(tid, { id: tid, label: ch.name || tid, targetCount: Number(ch.targetCount || 0), total: 0, unsent: 0, sent: 0 });
  }
  let sentCount = 0;
  for (const q of questions) {
    const tid = slugifyBankName(q.topicId || q.topic || 'general');
    if (!topicMap.has(tid)) {
      topicMap.set(tid, { id: tid, label: q.topic || tid, targetCount: 0, total: 0, unsent: 0, sent: 0 });
    }
    const row = topicMap.get(tid);
    row.total++;
    if (sentIds.has(q.id)) {
      row.sent++;
      sentCount++;
    } else {
      row.unsent++;
    }
  }
  return {
    meta,
    topics: Array.from(topicMap.values()),
    stats: {
      total: questions.length,
      sent: sentCount,
      unsent: Math.max(0, questions.length - sentCount),
      batchesSent: sentHistory.length,
    },
    questions,
    sentRecords,
    sentHistory: sentHistory.slice(0, 50),
  };
}

export function addQuestionsToTopicBank(root, slug, incoming = [], fallbackTopic = { id: 'general', name: 'General' }) {
  const safe = slugifyBankName(slug);
  const meta = loadTopicMeta(root, safe);
  if (!meta) throw new Error(`Topic bank "${safe}" not found.`);
  const bank = readJsonSafe(bankFile(root, safe), { questions: [] });
  const existing = Array.isArray(bank.questions) ? bank.questions : [];
  const existingIndex = existing.map(q => ({
    key: normalizeQuestionKey(q.question),
    tokens: questionTokenSet(q.question),
    ansKey: normalizeQuestionKey(q.answer),
  }));
  const added = [];
  let duplicatesSkipped = 0;
  for (const raw of (Array.isArray(incoming) ? incoming : [incoming])) {
    const fid = `${safe}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const h = hydrateQuestion(raw, fid, fallbackTopic);
    if (!h.question || h.options.length < 3) continue;
    if (isNearDuplicateQuestion(h.question, h.answer, existingIndex)) {
      duplicatesSkipped++;
      continue;
    }
    existingIndex.push({
      key: normalizeQuestionKey(h.question),
      tokens: questionTokenSet(h.question),
      ansKey: normalizeQuestionKey(h.answer),
    });
    existing.push(h);
    added.push(h);
  }
  if (added.length) {
    const now = new Date().toISOString();
    writeAtomic(bankFile(root, safe), { updatedAt: now, questions: existing });
    meta.updatedAt = now;
    writeAtomic(metaFile(root, safe), meta);
  }
  return { addedCount: added.length, duplicatesSkipped, added, state: getTopicBankState(root, safe) };
}

export function markTopicQuestionsSent(root, slug, ids = [], { setName = '', channel = 'loksewa-main' } = {}) {
  const safe = slugifyBankName(slug);
  const sent = readJsonSafe(sentFile(root, safe), { records: {}, history: [] });
  if (!sent.records) sent.records = {};
  if (!Array.isArray(sent.history)) sent.history = [];
  const cleanIds = [...new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean))];
  if (!cleanIds.length) return getTopicBankState(root, safe);
  const now = new Date().toISOString();
  for (const id of cleanIds) {
    const prev = sent.records[id];
    sent.records[id] = {
      sentAt: now,
      setName: String(setName || prev?.setName || `${safe} MCQ Set`).trim(),
      channel: String(channel || 'loksewa-main'),
      count: (prev?.count || 0) + 1,
    };
  }
  sent.history.unshift({
    id: `batch-${Date.now().toString(36)}`,
    sentAt: now,
    setName: String(setName || `${safe} MCQ Set`).trim(),
    channel: String(channel || 'loksewa-main'),
    count: cleanIds.length,
    questionIds: cleanIds,
  });
  if (sent.history.length > 100) sent.history = sent.history.slice(0, 100);
  writeAtomic(sentFile(root, safe), sent);
  return getTopicBankState(root, safe);
}

export function unmarkTopicQuestionsSent(root, slug, ids = [], resetAll = false) {
  const safe = slugifyBankName(slug);
  const sent = readJsonSafe(sentFile(root, safe), { records: {}, history: [] });
  if (!sent.records) sent.records = {};
  if (resetAll) {
    sent.records = {};
  } else {
    for (const id of (Array.isArray(ids) ? ids : [])) {
      delete sent.records[String(id)];
    }
  }
  writeAtomic(sentFile(root, safe), sent);
  return getTopicBankState(root, safe);
}

export function deleteTopicQuestion(root, slug, id) {
  const safe = slugifyBankName(slug);
  const bank = readJsonSafe(bankFile(root, safe), { questions: [] });
  const next = (bank.questions || []).filter(q => q.id !== String(id));
  writeAtomic(bankFile(root, safe), { updatedAt: new Date().toISOString(), questions: next });
  return getTopicBankState(root, safe);
}

export function deleteTopicBank(root, slug) {
  const safe = slugifyBankName(slug);
  const dir = bankDir(root, safe);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { deleted: safe };
}

export function parseManualSyllabus(rawText, targetCount = 200) {
  const lines = String(rawText || '')
    .split(/\r?\n|,/)
    .map(l => l.replace(/^[\s\-*•\d.)]+/, '').trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const per = Math.max(5, Math.ceil(targetCount / lines.length));
  return lines.map(name => ({
    id: slugifyBankName(name),
    name,
    targetCount: per,
  }));
}

export function buildSyllabusDiscoveryPrompt({ topicName, userPrompt, examContext, language, targetCount }) {
  const chapterCount = targetCount >= 1000 ? '18 to 25' : (targetCount >= 300 ? '12 to 18' : '6 to 12');
  return [
    `You are an expert competitive entrance exam curriculum researcher and question-bank architect.`,
    `Topic / Subject: ${topicName}`,
    examContext ? `Exam Focus: ${examContext}` : '',
    `Language for MCQs: ${language || 'English'}`,
    `Total Target MCQ Count: ${targetCount}`,
    userPrompt ? `User Research & Generation Goal: ${userPrompt}` : '',
    ``,
    `TASK: Research and design the most comprehensive, high-yield syllabus breakdown for "${topicName}" covering previously asked competitive exam questions and most likely upcoming exam topics.`,
    `Create ${chapterCount} distinct chapters/subtopics whose "targetCount" values add up to approximately ${targetCount}.`,
    ``,
    `OUTPUT FORMAT: Return ONLY a valid JSON array (no markdown fences, no intro text, no commentary):`,
    `[`,
    `  { "id": "cell-biology", "name": "Cell Biology & Organelles", "targetCount": 100 }`,
    `]`,
  ].filter(Boolean).join('\n');
}

const BATCH_ANGLES = [
  'Core fundamentals, definitions, and classic high-frequency past exam questions',
  'Mechanisms, processes, pathways, and cause-and-effect relationships',
  'Exceptions, edge cases, tricky distractor traps, and commonly confused pairs',
  'Applied, clinical, experimental, and quantitative/numerical scenarios',
  'Classification, structural differences, comparisons, and hierarchy',
  'Historical discoveries, scientists, laws, principles, and landmark examples',
];

export function buildBatchMcqPrompt({
  topicName,
  userPrompt,
  examContext,
  language,
  chapterName,
  batchCount,
  batchRound = 0,
  existingStemsSample = [],
  existingAnswersSample = [],
}) {
  const angle = BATCH_ANGLES[batchRound % BATCH_ANGLES.length];
  const avoidAnswers = existingAnswersSample.length
    ? `\nALREADY COVERED ANSWERS/CONCEPTS IN THIS CHAPTER (DO NOT test these same facts again):\n${existingAnswersSample.slice(-60).join(', ')}\n`
    : '';
  const avoidStems = existingStemsSample.length
    ? `\nRECENT QUESTIONS ALREADY GENERATED (DO NOT repeat or reword any of these):\n- ${existingStemsSample.slice(-30).join('\n- ')}\n`
    : '';
  return [
    `You are an elite competitive entrance exam question-bank author.`,
    `Subject: ${topicName}`,
    `Chapter: ${chapterName}`,
    `Specific Sub-Focus for THIS Batch: ${angle}`,
    examContext ? `Exam Focus: ${examContext}` : '',
    `Language: ${language || 'English'}`,
    userPrompt ? `User Instruction: ${userPrompt}` : '',
    ``,
    `TASK: Generate EXACTLY ${batchCount} UNIQUE, standalone multiple-choice questions (MCQs) for "${chapterName}" focused on "${angle}".`,
    `STRICT RULES:`,
    `- Every question must test a DIFFERENT concept/fact (zero duplicates or reworded versions of previous questions!).`,
    `- Keep questions concise & standalone (NO long passages).`,
    `- 4 crisp options per question; "a" MUST match one option verbatim.`,
    `- Keep "e" (explanation) under 14 words so output stays compact and fast.`,
    avoidAnswers,
    avoidStems,
    `OUTPUT FORMAT: Output ONLY JSON Lines (NDJSON) inside ONE \`\`\`json code block — ONE compact JSON object per line, NO array brackets, NO commentary:`,
    '```json',
    '{"q":"...","o":["Opt1","Opt2","Opt3","Opt4"],"a":"Opt2","e":"Short reason.","d":"medium"}',
    '{"q":"...","o":["Opt1","Opt2","Opt3","Opt4"],"a":"Opt1","e":"Short reason.","d":"hard"}',
    '```',
  ].filter(Boolean).join('\n');
}

export function extractJsonArrayFromText(rawText) {
  const s = String(rawText || '').trim();
  if (!s) return [];
  const cleaned = s
    .replace(/^```(?:json|jsonl|ndjson)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const tryParseArray = candidate => {
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.questions)) return parsed.questions;
      if (parsed && Array.isArray(parsed.syllabus)) return parsed.syllabus;
    } catch {}
    return null;
  };

  // 1. Try direct JSON array
  let hit = tryParseArray(cleaned);
  if (hit && hit.length) return hit;

  // 2. Try extracting largest [...] JSON array
  const firstBracket = cleaned.indexOf('[');
  const lastBracket = cleaned.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    const slice = cleaned.slice(firstBracket, lastBracket + 1);
    hit = tryParseArray(slice) || tryParseArray(slice.replace(/,\s*([}\]])/g, '$1'));
    if (hit && hit.length) return hit;
  }

  // 3. Crash-proof NDJSON / JSON-Lines & partial-response object recovery!
  //    Even if Gemini truncates mid-response, every complete {...} line is rescued!
  const recovered = [];
  const lines = s.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim().replace(/,$/, '');
    if (!line.startsWith('{') || !line.endsWith('}')) continue;
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj === 'object') recovered.push(obj);
    } catch {}
  }
  if (recovered.length) return recovered;

  // 4. Fallback: scan balanced {...} blocks across the entire response
  let depth = 0;
  let start = -1;
  let inStr = false;
  let escCh = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (escCh) { escCh = false; continue; }
      if (ch === '\\') { escCh = true; continue; }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0 && start !== -1) {
        try {
          const obj = JSON.parse(s.slice(start, i + 1));
          if (obj && typeof obj === 'object') recovered.push(obj);
        } catch {}
        start = -1;
      }
    }
  }
  return recovered;
}
