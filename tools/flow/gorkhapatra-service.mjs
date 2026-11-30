import fs from 'node:fs';
import path from 'node:path';
import { callGeminiText } from './explainer-service.mjs';
import { loksewaRoot } from './loksewa-service.mjs';

export const DEFAULT_GORKHAPATRA_BASE_URL = 'https://mukeshpokharel-testing.hf.space';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const QUESTION_NUMBER_RE = /^\s*[०-९0-9]+\s*[.\।\)]\s*/;
const ANSWER_MARKER_RE = /\?[ \t\r\n]*[\uf040][ \t]*/;
const EXTRA_DETAIL_SEPARATOR_RE = /\s+[–—]\s+/;

export function normalizeGorkhapatraBaseUrl(rawUrl) {
  let s = String(rawUrl || '').trim();
  if (!s) s = DEFAULT_GORKHAPATRA_BASE_URL;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  const u = new URL(s);
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

export function sanitizeDateStr(raw) {
  const s = String(raw || '').trim();
  if (!DATE_RE.test(s)) {
    throw new Error(`Invalid date "${raw}". Expected YYYY-MM-DD.`);
  }
  return s;
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function isWednesdayDate(raw) {
  const s = sanitizeDateStr(raw);
  const dt = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== s) {
    return false;
  }
  return dt.getUTCDay() === 3;
}

export function assertWednesdayDate(raw) {
  const s = sanitizeDateStr(raw);
  const dt = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== s) {
    throw new Error(`Invalid calendar date "${raw}".`);
  }
  const day = dt.getUTCDay();
  if (day !== 3) {
    throw new Error(`Date ${s} is a ${WEEKDAY_NAMES[day]}. Only Wednesdays are allowed for Gorkhapatra Loksewa.`);
  }
  return s;
}

export function gorkhapatraDir(root) {
  return path.join(loksewaRoot(root), 'gorkhapatra');
}

function dateFilePath(root, dateStr) {
  return path.join(gorkhapatraDir(root), `${sanitizeDateStr(dateStr)}.json`);
}

function usedFilePath(root) {
  return path.join(gorkhapatraDir(root), '_used.json');
}

/**
 * Splits a raw Gorkhapatra Vastugat question text into { question, answer, detail }
 * using the same parsing rules as testing/question_pool.py.
 */
export function splitGorkhapatraQA(rawText) {
  const text = String(rawText || '').trim();
  const match = ANSWER_MARKER_RE.exec(text);

  let question = '';
  let answerText = '';
  if (match) {
    question = `${text.slice(0, match.index)}?`;
    answerText = text.slice(match.index + match[0].length);
  } else {
    const qEnd = text.indexOf('?\n');
    if (qEnd === -1) {
      question = text;
      answerText = '';
    } else {
      question = text.slice(0, qEnd + 1);
      answerText = text.slice(qEnd + 2);
    }
  }

  question = question.replace(QUESTION_NUMBER_RE, '').trim();
  const lines = answerText ? answerText.split(/\r?\n/) : [];
  const firstLine = (lines[0] || '').trim();
  const restLines = lines.slice(1).join('\n').trim();
  const parts = firstLine.split(EXTRA_DETAIL_SEPARATOR_RE);
  const answer = (parts[0] || '').trim();
  const inlineDetail = parts.slice(1).join(' – ').trim();
  const detail = [inlineDetail, restLines].filter(Boolean).join('\n').trim();

  return { question, answer, detail };
}

export function readUsedMap(root) {
  const fp = usedFilePath(root);
  if (!fs.existsSync(fp)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function markGorkhapatraUsed(root, uids = [], setName = '', unmark = false) {
  const dir = gorkhapatraDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const map = readUsedMap(root);
  const now = new Date().toISOString();
  for (const rawUid of Array.isArray(uids) ? uids : []) {
    const uid = String(rawUid || '').trim();
    if (!uid) continue;
    if (unmark) {
      delete map[uid];
    } else {
      map[uid] = { usedAt: now, setName: String(setName || '').trim() };
    }
  }
  fs.writeFileSync(usedFilePath(root), JSON.stringify(map, null, 2), 'utf8');
  return map;
}

export function listSavedGorkhapatraDates(root) {
  const dir = gorkhapatraDir(root);
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && DATE_RE.test(e.name.replace(/\.json$/i, '')) && /\.json$/i.test(e.name));

  const out = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    try {
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
      const date = parsed?.date || entry.name.replace(/\.json$/i, '');
      const questions = Array.isArray(parsed?.questions) ? parsed.questions : [];
      out.push({
        date,
        nepali_date: String(parsed?.nepali_date || '').trim(),
        count: questions.length,
        source: String(parsed?.source || 'local'),
        downloadedAt: parsed?.downloadedAt || null,
        saved: true
      });
    } catch {
      // Skip unreadable file
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

export function readSavedGorkhapatraDate(root, dateStr) {
  const fp = dateFilePath(root, dateStr);
  if (!fs.existsSync(fp)) return null;
  const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
  return parsed;
}

export function saveGorkhapatraDate(root, payload) {
  const date = sanitizeDateStr(payload.date);
  const dir = gorkhapatraDir(root);
  fs.mkdirSync(dir, { recursive: true });

  const existing = readSavedGorkhapatraDate(root, date);
  const existingByNum = new Map();
  if (existing && Array.isArray(existing.questions)) {
    for (const q of existing.questions) {
      existingByNum.set(String(q.number ?? q.uid), q);
    }
  }

  const questions = (Array.isArray(payload.questions) ? payload.questions : [])
    .map((q, idx) => {
      const num = q.number ?? (idx + 1);
      const prev = existingByNum.get(String(num));
      const uid = q.uid || `${date}#${num}`;
      return {
        uid,
        poolId: q.poolId ?? prev?.poolId ?? null,
        number: Number.isFinite(Number(num)) ? Number(num) : (idx + 1),
        number_nepali: String(q.number_nepali || prev?.number_nepali || '').trim(),
        question: String(q.question || '').trim(),
        answer: String(q.answer || '').trim(),
        detail: String(q.detail || prev?.detail || '').trim(),
        source_date: date
      };
    })
    .filter(q => q.question);

  const record = {
    date,
    nepali_date: String(payload.nepali_date || existing?.nepali_date || '').trim(),
    source: String(payload.source || existing?.source || 'wednesday-api'),
    downloadedAt: new Date().toISOString(),
    questions
  };

  fs.writeFileSync(dateFilePath(root, date), JSON.stringify(record, null, 2), 'utf8');
  return record;
}

export function deleteSavedGorkhapatraDate(root, dateStr) {
  const fp = dateFilePath(root, dateStr);
  if (fs.existsSync(fp)) {
    fs.unlinkSync(fp);
    return { deleted: true, date: sanitizeDateStr(dateStr) };
  }
  return { deleted: false, date: sanitizeDateStr(dateStr) };
}

export function searchSavedGorkhapatraQuestions(root, query = '', limit = 150) {
  const needle = String(query || '').trim().toLowerCase();
  const savedDates = listSavedGorkhapatraDates(root);
  const results = [];
  for (const meta of savedDates) {
    const rec = readSavedGorkhapatraDate(root, meta.date);
    if (!rec || !Array.isArray(rec.questions)) continue;
    for (const q of rec.questions) {
      if (!needle ||
        q.question.toLowerCase().includes(needle) ||
        q.answer.toLowerCase().includes(needle) ||
        (q.detail || '').toLowerCase().includes(needle) ||
        meta.date.includes(needle) ||
        (rec.nepali_date || '').toLowerCase().includes(needle)) {
        results.push({
          ...q,
          nepali_date: rec.nepali_date || ''
        });
        if (results.length >= limit) return results;
      }
    }
  }
  return results;
}

async function fetchJsonWithTimeout(url, timeoutMs = 45000) {
  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await res.text().catch(() => '');
  let data = null;
  try { data = JSON.parse(text); } catch { /* non-json */ }
  if (!res.ok) {
    const msg = data?.message || data?.detail || text.slice(0, 260) || res.statusText;
    throw new Error(`HTTP ${res.status} from ${url}: ${msg}`);
  }
  if (!data) {
    throw new Error(`Invalid JSON from ${url}`);
  }
  return data;
}

/**
 * Fetches online history dates & question-pool status from the Gorkhapatra API
 * and merges them with locally saved dates.
 */
export async function fetchOnlineGorkhapatraIndex(root, baseUrl = DEFAULT_GORKHAPATRA_BASE_URL) {
  const base = normalizeGorkhapatraBaseUrl(baseUrl);
  const [history, poolStatus] = await Promise.all([
    fetchJsonWithTimeout(`${base}/api/history`, 30000),
    fetchJsonWithTimeout(`${base}/api/question-pool/status`, 30000).catch(() => null)
  ]);

  const localDates = listSavedGorkhapatraDates(root);
  const localByDate = new Map(localDates.map(d => [d.date, d]));
  const onlineDates = Array.isArray(history?.dates) ? history.dates : [];

  const mergedMap = new Map();
  for (const d of onlineDates) {
    if (!DATE_RE.test(String(d))) continue;
    const local = localByDate.get(d);
    mergedMap.set(d, {
      date: d,
      nepali_date: local?.nepali_date || '',
      count: local?.count ?? null,
      source: local?.source || 'online',
      downloadedAt: local?.downloadedAt || null,
      saved: Boolean(local),
      online: true
    });
  }
  for (const local of localDates) {
    if (!mergedMap.has(local.date)) {
      mergedMap.set(local.date, { ...local, online: false });
    }
  }

  const dates = Array.from(mergedMap.values()).sort((a, b) => b.date.localeCompare(a.date));
  return {
    baseUrl: base,
    dates,
    totalOnline: onlineDates.length,
    totalSaved: localDates.length,
    poolStatus
  };
}

/**
 * Downloads one or more Wednesday dates from `/api/wednesday/{date}` and saves them datewise.
 */
export async function downloadGorkhapatraDates(root, { baseUrl = DEFAULT_GORKHAPATRA_BASE_URL, dates = [], overwrite = false } = {}) {
  const base = normalizeGorkhapatraBaseUrl(baseUrl);
  const cleanDates = [...new Set((Array.isArray(dates) ? dates : [dates]).filter(Boolean).map(assertWednesdayDate))];
  if (!cleanDates.length) {
    throw new Error('At least one Wednesday date (YYYY-MM-DD) is required.');
  }

  const downloaded = [];
  const skipped = [];
  const errors = [];

  for (const date of cleanDates) {
    const existing = readSavedGorkhapatraDate(root, date);
    if (existing && !overwrite) {
      skipped.push({ date, count: existing.questions?.length || 0, reason: 'already_saved' });
      continue;
    }
    try {
      const data = await fetchJsonWithTimeout(`${base}/api/wednesday/${encodeURIComponent(date)}`, 90000);
      const rawList = Array.isArray(data?.vastugat?.questions) ? data.vastugat.questions : [];
      const questions = rawList.map((item, idx) => {
        const parsed = splitGorkhapatraQA(item?.text || '');
        const num = item?.number ?? (idx + 1);
        return {
          uid: `${date}#${num}`,
          number: num,
          number_nepali: String(item?.number_nepali || '').trim(),
          question: parsed.question,
          answer: parsed.answer,
          detail: parsed.detail,
          source_date: date
        };
      }).filter(q => q.question && q.answer);

      const nepaliDate = String(data?.source?.nepali_date || data?.nepali_date || '').trim();
      const saved = saveGorkhapatraDate(root, {
        date,
        nepali_date: nepaliDate,
        source: 'wednesday-api',
        questions
      });
      downloaded.push({
        date: saved.date,
        nepali_date: saved.nepali_date,
        count: saved.questions.length,
        record: saved
      });
    } catch (err) {
      errors.push({ date, error: err?.message || String(err) });
    }
  }

  return {
    baseUrl: base,
    downloaded,
    skipped,
    errors,
    savedDates: listSavedGorkhapatraDates(root)
  };
}

/**
 * Syncs all Q&A items from the QA JSON Question Pool (`/api/question-pool/questions`)
 * and saves them datewise on disk.
 */
export async function syncGorkhapatraQuestionPool(root, { baseUrl = DEFAULT_GORKHAPATRA_BASE_URL, overwrite = false } = {}) {
  const base = normalizeGorkhapatraBaseUrl(baseUrl);
  const limit = 100;
  let offset = 0;
  let total = Infinity;
  const byDate = new Map();
  let fetched = 0;

  while (offset < total) {
    const page = await fetchJsonWithTimeout(
      `${base}/api/question-pool/questions?limit=${limit}&offset=${offset}`,
      45000
    );
    total = Number(page?.total) || 0;
    const rows = Array.isArray(page?.questions) ? page.questions : [];
    if (!rows.length) break;

    for (const row of rows) {
      const d = String(row?.source_date || '').trim();
      if (!DATE_RE.test(d)) continue;
      if (!byDate.has(d)) byDate.set(d, []);
      const numVal = Number(row?.source_number);
      const num = Number.isFinite(numVal) && numVal > 0 ? numVal : (byDate.get(d).length + 1);
      byDate.get(d).push({
        uid: `${d}#${num}`,
        poolId: row?.id ?? null,
        number: num,
        number_nepali: '',
        question: String(row?.question || '').trim(),
        answer: String(row?.answer || '').trim(),
        detail: '',
        source_date: d
      });
      fetched += 1;
    }

    offset += rows.length;
    if (rows.length < limit) break;
  }

  let datesSaved = 0;
  let datesSkipped = 0;
  for (const [date, items] of byDate.entries()) {
    const existing = readSavedGorkhapatraDate(root, date);
    if (existing && !overwrite) {
      datesSkipped += 1;
      continue;
    }
    items.sort((a, b) => (a.number - b.number) || ((a.poolId || 0) - (b.poolId || 0)));
    saveGorkhapatraDate(root, {
      date,
      source: 'question-pool',
      questions: items
    });
    datesSaved += 1;
  }

  return {
    baseUrl: base,
    totalFetched: fetched,
    totalDatesInPool: byDate.size,
    datesSaved,
    datesSkipped,
    savedDates: listSavedGorkhapatraDates(root)
  };
}

/**
 * Builds an AI prompt that takes exact Gorkhapatra Q&A pairs and generates
 * 3 plausible distractors + a realistic English Google Flow imagePrompt for each,
 * while strictly preserving the original question and official answer.
 */
export function buildGorkhapatraEnrichPrompt(qaList = []) {
  const items = (Array.isArray(qaList) ? qaList : [])
    .map((q, i) => ({
      index: i + 1,
      question: String(q?.question || '').trim(),
      answer: String(q?.answer || '').trim()
    }))
    .filter(q => q.question && q.answer);

  if (!items.length) {
    throw new Error('At least one Gorkhapatra question with an answer is required.');
  }

  return [
    `You are an expert Loksewa (Nepal Public Service Commission) exam editor.`,
    `Below are ${items.length} official Gorkhapatra Vastugat Q&A items in Nepali.`,
    `For EACH item, generate:`,
    `1. "distractors": an array of EXACTLY 3 realistic, plausible, concise wrong options in the SAME language/style as the official answer (none of them may equal the official answer).`,
    `2. "imagePrompt": a short English visual scene description (8-16 words only, NO boilerplate) for a realistic DSLR photograph representing the question topic without any text, letters, or numbers.`,
    `Also generate a short Nepali "bannerTitle" (max 36 characters) summarizing the set.`,
    `Rules:`,
    `- Do NOT rewrite or alter the question or the official answer.`,
    `- Keep every distractor short, believable for Loksewa exams, and clearly distinct from the official answer.`,
    `- Do NOT put double quotes inside values; use single quotes if needed.`,
    `Return ONLY compact valid JSON (no markdown fences, no commentary):`,
    `{"bannerTitle":"...","items":[{"index":1,"distractors":["...","...","..."],"imagePrompt":"..."}]}`,
    ``,
    `Input Q&A list:`,
    JSON.stringify(items)
  ].join('\n');
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function normalizeEnrichedGorkhapatraQuestions(rawText, originalQaList = []) {
  const cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .trim();

  let parsed = null;
  const objMatch = cleaned.match(/\{[\s\S]*\}/);
  for (const cand of [objMatch ? objMatch[0] : cleaned, cleaned]) {
    try {
      parsed = JSON.parse(cand.replace(/,\s*([}\]])/g, '$1'));
      if (parsed) break;
    } catch { /* try next */ }
  }

  const aiItems = Array.isArray(parsed?.items)
    ? parsed.items
    : (Array.isArray(parsed) ? parsed : []);

  const byIndex = new Map();
  aiItems.forEach((it, idx) => {
    const k = Number(it?.index) || (idx + 1);
    byIndex.set(k, it);
  });

  const questions = originalQaList.map((orig, idx) => {
    const ai = byIndex.get(idx + 1) || aiItems[idx] || {};
    const officialAnswer = String(orig.answer || '').trim();
    const rawDistractors = Array.isArray(ai.distractors) ? ai.distractors : [];
    const uniqueDistractors = [];
    for (const d of rawDistractors) {
      const s = String(d || '').replace(/^[A-Da-d1-4][\)\.\:\-\s]+/, '').trim();
      if (s && s.toLowerCase() !== officialAnswer.toLowerCase() && !uniqueDistractors.some(x => x.toLowerCase() === s.toLowerCase())) {
        uniqueDistractors.push(s);
      }
      if (uniqueDistractors.length === 3) break;
    }
    while (uniqueDistractors.length < 3) {
      uniqueDistractors.push(`विकल्प ${uniqueDistractors.length + 2}`);
    }
    const options = shuffleArray([officialAnswer, ...uniqueDistractors]);
    const rawVisual = String(ai.imagePrompt || '').trim();
    const imagePrompt = rawVisual
      ? (/ultra-realistic|photograph/i.test(rawVisual)
        ? rawVisual
        : `Ultra-realistic DSLR editorial photograph of ${rawVisual.replace(/\.$/, '')}, natural lighting, crisp sharp focus, shallow depth of field, centered subject, no text, no letters, no numbers, no watermark`)
      : `Ultra-realistic DSLR editorial photograph representing Nepal current affairs Loksewa quiz item ${idx + 1}, natural lighting, crisp sharp focus, shallow depth of field, centered subject, no text, no letters, no numbers, no watermark`;

    return {
      question: String(orig.question || '').trim(),
      options,
      answer: officialAnswer,
      imagePrompt,
      source_date: orig.source_date || ''
    };
  });

  return {
    bannerTitle: String(parsed?.bannerTitle || '').trim() || 'गोरखापत्र लोकसेवा सामान्यज्ञान',
    questions
  };
}

export async function enrichGorkhapatraQuestionsWithGemini(qaList = []) {
  const prompt = buildGorkhapatraEnrichPrompt(qaList);
  const rawText = await callGeminiText(prompt);
  return normalizeEnrichedGorkhapatraQuestions(rawText, qaList);
}
