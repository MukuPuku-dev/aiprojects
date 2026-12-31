import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { callGeminiInBrowser } from './gemini-browser.mjs';
import { callClaudeInBrowser } from './claude-browser.mjs';
import { callGeminiText } from './explainer-service.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PY_SCRIPT = path.join(HERE, 'fb_to_pdf.py');
const PY_SPLIT_SCRIPT = path.join(HERE, 'pdf_split.py');
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com';
const INLINE_PDF_MAX_BYTES = 16 * 1024 * 1024; // 16 MB inline threshold; larger PDFs use Gemini Files API

export const VALID_ENGINES = ['gemini-api', 'gemini-browser', 'claude-browser'];
export const DEFAULT_PAGES_PER_BATCH = 2;
const liveExtractionProgress = new Map();

export function getFbPdfExtractionProgress(itemId) {
  return liveExtractionProgress.get(String(itemId || '')) || null;
}

function normalizeEngine(engine) {
  const clean = String(engine || '').trim().toLowerCase();
  return VALID_ENGINES.includes(clean) ? clean : 'gemini-api';
}

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite',
];

const KEY_ENV_NAMES = [
  'GEMINIKEYS',
  'GEMINIKEY',
  'GOOGLEAPIKEY',
  'GEMINI_API_KEYS',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
];

// Track rate-limited/failed (key + model) pairs for the current UTC day, matching testing/gemini_service.py
const failedKeyModelByUtcDay = new Map();

function parseDotEnvForGeminiKeys(envPath) {
  try {
    if (!fs.existsSync(envPath)) return [];
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    const keys = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const name = trimmed.slice(0, eq).trim();
      if (!KEY_ENV_NAMES.includes(name)) continue;
      const rawVal = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      for (const k of rawVal.split(',')) {
        const clean = k.trim();
        if (clean) keys.push(clean);
      }
    }
    return keys;
  } catch {
    return [];
  }
}

export function discoverGeminiApiKeys(root) {
  const seen = new Set();
  const keys = [];
  const sources = [];
  const addList = (list, label) => {
    let added = 0;
    for (const k of list) {
      const clean = String(k || '').trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        keys.push(clean);
        added++;
      }
    }
    if (added > 0) sources.push(`${label} (${added})`);
  };

  // 1. Environment variables
  const envKeys = [];
  for (const name of KEY_ENV_NAMES) {
    const val = String(process.env[name] || '').trim();
    if (val) {
      for (const k of val.split(',')) {
        if (k.trim()) envKeys.push(k.trim());
      }
    }
  }
  addList(envKeys, 'env');

  // 2. Local project .env and sibling ../testing/.env (existing shared Gemini key pool)
  const localEnv = path.join(root, '.env');
  addList(parseDotEnvForGeminiKeys(localEnv), '.env');

  const siblingTestingEnv = path.resolve(root, '..', 'testing', '.env');
  addList(parseDotEnvForGeminiKeys(siblingTestingEnv), '../testing/.env');

  return { keys, sources };
}

export function fbPdfRootDir(root) {
  return path.join(root, 'projects', 'loksewa-sheet', 'fb-pdf');
}

export function fbPdfFilesDir(root) {
  return path.join(fbPdfRootDir(root), 'pdfs');
}

function libraryFilePath(root) {
  return path.join(fbPdfRootDir(root), 'library.json');
}

function configFilePath(root) {
  return path.join(fbPdfRootDir(root), 'config.json');
}

function ensureDirs(root) {
  fs.mkdirSync(fbPdfFilesDir(root), { recursive: true });
}

export function slugifyPdfName(raw, fallback = 'fb-post') {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  // Keep ASCII-safe filename for URLs and Windows paths
  const ascii = s.replace(/[^\x20-\x7e]+/g, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return ascii || fallback;
}

export function readFbPdfConfig(root) {
  const file = configFilePath(root);
  const base = {
    geminiApiKey: '',
    defaultEngine: 'gemini-api',
    defaultModel: DEFAULT_GEMINI_MODEL,
    addLinksByDefault: false,
  };
  try {
    if (fs.existsSync(file)) {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (raw && typeof raw === 'object') Object.assign(base, raw);
    }
  } catch {}

  const discovered = discoverGeminiApiKeys(root);
  const allKeys = [];
  const seen = new Set();
  const pushKey = k => {
    const clean = String(k || '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      allKeys.push(clean);
    }
  };
  if (base.geminiApiKey) {
    for (const k of String(base.geminiApiKey).split(',')) pushKey(k);
  }
  for (const k of discovered.keys) pushKey(k);

  const keySource = base.geminiApiKey
    ? `saved + ${discovered.sources.join(', ') || 'local'}`
    : (discovered.sources.join(', ') || 'none');

  return {
    ...base,
    apiKeys: allKeys,
    effectiveApiKey: allKeys[0] || '',
    keyCount: allKeys.length,
    hasApiKey: allKeys.length > 0,
    keySource,
  };
}

export function getPublicFbPdfConfig(root) {
  const cfg = readFbPdfConfig(root);
  const key = cfg.effectiveApiKey;
  const maskedKey = key ? `${key.slice(0, 6)}••••${key.slice(-4)}` : '';
  return {
    hasApiKey: cfg.hasApiKey,
    keyCount: cfg.keyCount,
    keySource: cfg.keySource,
    maskedKey,
    defaultEngine: normalizeEngine(cfg.defaultEngine),
    defaultModel: GEMINI_MODELS.includes(cfg.defaultModel) ? cfg.defaultModel : DEFAULT_GEMINI_MODEL,
    addLinksByDefault: Boolean(cfg.addLinksByDefault),
    models: GEMINI_MODELS,
    engines: VALID_ENGINES,
  };
}

export function saveFbPdfConfig(root, patch = {}) {
  ensureDirs(root);
  const current = readFbPdfConfig(root);
  const next = {
    geminiApiKey: current.geminiApiKey || '',
    defaultEngine: current.defaultEngine || 'gemini-api',
    defaultModel: current.defaultModel || DEFAULT_GEMINI_MODEL,
    addLinksByDefault: Boolean(current.addLinksByDefault),
  };
  if (typeof patch.geminiApiKey === 'string') {
    next.geminiApiKey = patch.geminiApiKey.trim();
  }
  if (patch.clearApiKey === true) {
    next.geminiApiKey = '';
  }
  if (VALID_ENGINES.includes(patch.defaultEngine)) {
    next.defaultEngine = patch.defaultEngine;
  }
  if (typeof patch.defaultModel === 'string' && GEMINI_MODELS.includes(patch.defaultModel)) {
    next.defaultModel = patch.defaultModel;
  }
  if (typeof patch.addLinksByDefault === 'boolean') {
    next.addLinksByDefault = patch.addLinksByDefault;
  }
  fs.writeFileSync(configFilePath(root), JSON.stringify(next, null, 2), 'utf8');
  return getPublicFbPdfConfig(root);
}

export function readFbPdfLibrary(root) {
  const file = libraryFilePath(root);
  try {
    if (!fs.existsSync(file)) return [];
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(raw)) return [];
    return raw.map(item => {
      const absPdf = item?.pdfFile ? path.join(fbPdfFilesDir(root), path.basename(item.pdfFile)) : '';
      return {
        ...item,
        pdfExists: Boolean(absPdf && fs.existsSync(absPdf)),
        pdfUrl: item?.pdfFile ? `/projects/loksewa-sheet/fb-pdf/pdfs/${encodeURIComponent(path.basename(item.pdfFile))}` : null,
      };
    });
  } catch {
    return [];
  }
}

export function writeFbPdfLibrary(root, items) {
  ensureDirs(root);
  const file = libraryFilePath(root);
  const clean = (Array.isArray(items) ? items : []).map(({ pdfExists, ...rest }) => rest);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return readFbPdfLibrary(root);
}

export function deleteFbPdfItem(root, id) {
  const items = readFbPdfLibrary(root);
  const target = items.find(i => i.id === id);
  if (!target) throw new Error('PDF item not found.');
  if (target.pdfFile) {
    const abs = path.join(fbPdfFilesDir(root), path.basename(target.pdfFile));
    if (fs.existsSync(abs)) {
      try { fs.unlinkSync(abs); } catch {}
    }
    const metaAbs = abs.replace(/\.pdf$/i, '_metadata.json');
    if (fs.existsSync(metaAbs)) {
      try { fs.unlinkSync(metaAbs); } catch {}
    }
  }
  const remaining = items.filter(i => i.id !== id);
  return writeFbPdfLibrary(root, remaining);
}

function runPythonFb2Pdf({ url, outputPdf, addLinks = false, cookiesFromBrowser = '' }) {
  return new Promise((resolve, reject) => {
    const args = [PY_SCRIPT, '--url', url, '--output', outputPdf];
    if (addLinks) args.push('--add-links');
    if (cookiesFromBrowser) args.push('--cookies-from-browser', cookiesFromBrowser);

    const proc = spawn('python', args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
    proc.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
    proc.on('error', err => reject(new Error(`Failed to start Python: ${err.message}`)));
    proc.on('close', code => {
      const trimmed = stdout.trim();
      let parsed = null;
      try {
        const lastLine = trimmed.split(/\r?\n/).filter(Boolean).pop() || '';
        parsed = JSON.parse(lastLine);
      } catch {}
      if (code === 0 && parsed?.ok) {
        return resolve(parsed);
      }
      const msg = parsed?.error || stderr.trim() || trimmed || `fb_to_pdf.py exited with code ${code}`;
      const detail = parsed?.detail ? `\n${parsed.detail}` : '';
      reject(new Error(`${msg}${detail}`));
    });
  });
}

export async function downloadFacebookToPdf(root, { url, title = '', addLinks = false, cookiesFromBrowser = '' } = {}) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Please paste a valid Facebook post or photo URL starting with http:// or https://');
  }
  ensureDirs(root);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const label = String(title || '').trim() || `Facebook Post ${stamp.slice(0, 10)}`;
  const pdfFile = `${slugifyPdfName(label, 'fb-post')}-${stamp}.pdf`;
  const pdfAbs = path.join(fbPdfFilesDir(root), pdfFile);

  const pyRes = await runPythonFb2Pdf({
    url: cleanUrl,
    outputPdf: pdfAbs,
    addLinks: Boolean(addLinks),
    cookiesFromBrowser: String(cookiesFromBrowser || '').trim(),
  });

  const item = {
    id: randomUUID(),
    title: label,
    sourceType: 'facebook-url',
    sourceUrl: cleanUrl,
    pdfFile,
    pdfUrl: `/projects/loksewa-sheet/fb-pdf/pdfs/${encodeURIComponent(pdfFile)}`,
    imageCount: Number(pyRes.imageCount || 0),
    sizeBytes: Number(pyRes.sizeBytes || 0),
    usedLinks: Boolean(pyRes.usedLinks),
    createdAt: new Date().toISOString(),
    extraction: null,
  };

  const items = readFbPdfLibrary(root);
  items.unshift(item);
  writeFbPdfLibrary(root, items);
  return {
    ok: true,
    item: readFbPdfLibrary(root).find(i => i.id === item.id),
    library: readFbPdfLibrary(root),
  };
}

export function saveUploadedPdfToLibrary(root, { filename = 'document.pdf', base64 = '', title = '' } = {}) {
  if (!base64 || typeof base64 !== 'string') {
    throw new Error('PDF file data (base64) is required.');
  }
  ensureDirs(root);
  const rawBase64 = base64.replace(/^data:application\/pdf;base64,/i, '').trim();
  const buf = Buffer.from(rawBase64, 'base64');
  if (buf.length < 100 || buf.subarray(0, 4).toString('ascii') !== '%PDF') {
    throw new Error('Uploaded file does not appear to be a valid PDF.');
  }

  const baseTitle = String(title || '').trim() || path.basename(String(filename || 'document.pdf'), path.extname(String(filename || 'document.pdf')));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const pdfFile = `${slugifyPdfName(baseTitle, 'uploaded-pdf')}-${stamp}.pdf`;
  const pdfAbs = path.join(fbPdfFilesDir(root), pdfFile);
  fs.writeFileSync(pdfAbs, buf);

  const item = {
    id: randomUUID(),
    title: baseTitle || 'Uploaded PDF',
    sourceType: 'uploaded-pdf',
    sourceUrl: '',
    pdfFile,
    pdfUrl: `/projects/loksewa-sheet/fb-pdf/pdfs/${encodeURIComponent(pdfFile)}`,
    imageCount: 0,
    sizeBytes: buf.length,
    usedLinks: false,
    createdAt: new Date().toISOString(),
    extraction: null,
  };

  const items = readFbPdfLibrary(root);
  items.unshift(item);
  writeFbPdfLibrary(root, items);
  return {
    ok: true,
    item: readFbPdfLibrary(root).find(i => i.id === item.id),
    library: readFbPdfLibrary(root),
  };
}

export function buildPdfExtractionPrompt({ contentType = 'auto', language = 'auto', customInstruction = '', pageRangeLabel = '' } = {}) {
  const langRule = language === 'Nepali'
    ? 'Output all extracted questions, answers, headings, and notes in clean Nepali (Devanagari script).'
    : language === 'English'
      ? 'Output all extracted questions, answers, headings, and notes in clear English.'
      : 'Preserve the original language of the PDF (Nepali Devanagari if the document is in Nepali, English if in English, or bilingual if mixed).';

  const pageScopeNote = pageRangeLabel
    ? `\nCRITICAL COMPLETENESS RULE: This attachment contains ${pageRangeLabel} of a larger study PDF. Extract EVERY SINGLE question, answer, and fact visible on these pages from top to bottom. Do NOT summarize, do NOT sample, and do NOT stop after 15–20 questions if more are shown on these pages.`
    : '\nCRITICAL COMPLETENESS RULE: Extract EVERY SINGLE question, answer, and fact visible across all pages from top to bottom. Do NOT summarize, do NOT sample, and do NOT stop early.';

  const extra = (String(customInstruction || '').trim()
    ? `\nAdditional user instruction: ${String(customInstruction).trim()}`
    : '') + pageScopeNote;

  if (contentType === 'gk') {
    return `You are an expert Nepal Loksewa Aayog & GK content extractor.
Read EVERY page of the attached PDF carefully (including handwritten notes, scanned pages, screenshots, or Facebook study slides).
Extract ALL GK / objective questions and answers from the PDF.
${langRule}

Rules for GK extraction:
- Extract every single question present across all pages without skipping.
- Each question MUST have 4 concise options ("options": [A, B, C, D]) and "correctIndex" (0-3).
- If the PDF only shows Question + Answer (without 4 options), keep the exact answer as one option and generate 3 realistic, exam-grade Loksewa distractors so it is ready for MCQ video/quiz use.
- Include a short "extraInfo" (1 concise exam fact/explanation) and a short English "imagePrompt" (visual scene/object description for illustrating the question).
- Return ONLY valid JSON (no markdown fences needed, or a single \`\`\`json block) matching this exact schema:
{
  "detectedType": "gk",
  "title": "Short descriptive title of this question set",
  "language": "Nepali or English",
  "summary": "1-2 sentence overview of what the PDF covers",
  "gkQuestions": [
    {
      "question": "Question text",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "answerText": "Exact correct option text",
      "extraInfo": "Short exam tip or extra fact",
      "imagePrompt": "Clean visual illustration prompt in English"
    }
  ],
  "subjectiveQas": [],
  "keyFacts": [],
  "sections": [],
  "tables": []
}${extra}`;
  }

  if (contentType === 'subjective') {
    return `You are an expert Nepal Loksewa Aayog subjective (लिखित परीक्षा) note extractor.
Read EVERY page of the attached PDF carefully (including scanned notes, screenshots, or Facebook study slides).
Extract ALL subjective / descriptive / short-answer / long-answer questions and their answers cleanly and accurately.
${langRule}

Return ONLY valid JSON matching this exact schema:
{
  "detectedType": "subjective",
  "title": "Short descriptive title of this study material",
  "language": "Nepali or English",
  "summary": "2-3 sentence overview of the topic covered",
  "gkQuestions": [],
  "subjectiveQas": [
    {
      "question": "Full subjective question",
      "marksHint": "e.g. 5 Marks / 10 Marks / Short Note (or empty string if not shown)",
      "answerPoints": ["Clean exam-ready bullet point 1", "Bullet point 2"],
      "fullAnswer": "Complete well-structured answer preserving all important facts, acts, articles, and dates from the PDF",
      "keyTerms": ["Key term or act/article 1", "Key term 2"]
    }
  ],
  "keyFacts": ["Important date, constitutional article, act, or fact worth memorizing"],
  "sections": [],
  "tables": []
}${extra}`;
  }

  if (contentType === 'info') {
    return `You are an expert Loksewa & competitive exam study-note extractor.
Read EVERY page of the attached PDF carefully and extract ALL useful information, facts, dates, acts, lists, and tables into clean structured study notes.
${langRule}

Return ONLY valid JSON matching this exact schema:
{
  "detectedType": "info",
  "title": "Short descriptive title of this study material",
  "language": "Nepali or English",
  "summary": "2-3 sentence summary of the entire document",
  "gkQuestions": [],
  "subjectiveQas": [],
  "keyFacts": ["High-yield memorizable fact 1", "High-yield fact 2"],
  "sections": [
    {
      "heading": "Section heading",
      "bullets": ["Clean bullet point 1", "Clean bullet point 2"]
    }
  ],
  "tables": [
    {
      "title": "Table title",
      "headers": ["Col 1", "Col 2"],
      "rows": [["Val 1", "Val 2"]]
    }
  ]
}${extra}`;
  }

  // Default: 'auto' — smart auto-detection!
  return `You are an expert Nepal Loksewa Aayog & study-material AI extractor.
Read EVERY page of the attached PDF carefully (screenshots, scanned pages, Facebook slides, or notes).
First detect what kind of content the PDF contains:
- "gk": Objective / GK / MCQ questions & answers
- "subjective": Descriptive / written exam questions & answers (लिखित प्रश्नोत्तर)
- "info": General study notes, lists, tables, acts, current affairs, or reference info
- "mixed": Contains both GK questions and subjective/notes content
${langRule}

Extraction rules:
- If there are GK / objective Q&As, populate "gkQuestions" (always provide 4 options + correctIndex 0-3; if the PDF only has Q&A without 4 options, generate 3 realistic distractors + a short English imagePrompt).
- If there are subjective / descriptive Q&As, populate "subjectiveQas" with clean exam-ready points and full answers.
- Always populate "summary" and "keyFacts" (important dates/facts/articles) and "sections" / "tables" when informational notes or tables are present.
- Return ONLY valid JSON matching this exact schema:
{
  "detectedType": "gk | subjective | info | mixed",
  "title": "Short descriptive title",
  "language": "Nepali or English",
  "summary": "2-3 sentence overview",
  "gkQuestions": [
    {
      "question": "Question text",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "answerText": "Correct answer text",
      "extraInfo": "Short explanation or extra fact",
      "imagePrompt": "Visual scene prompt in English"
    }
  ],
  "subjectiveQas": [
    {
      "question": "Subjective question",
      "marksHint": "",
      "answerPoints": ["Point 1", "Point 2"],
      "fullAnswer": "Complete structured answer",
      "keyTerms": ["Term 1"]
    }
  ],
  "keyFacts": ["Key memorizable fact 1"],
  "sections": [
    { "heading": "Heading", "bullets": ["Point 1"] }
  ],
  "tables": [
    { "title": "Table title", "headers": ["Col 1", "Col 2"], "rows": [["A", "B"]] }
  ]
}${extra}`;
}

export function extractJsonObjectFromText(rawText) {
  const s = String(rawText || '').trim();
  if (!s) throw new Error('AI returned an empty response.');

  // 1. Try fenced ```json ... ``` block first
  const fenceMatches = [...s.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (const m of fenceMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {}
  }

  // 2. Try raw parse
  try {
    const parsed = JSON.parse(s);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {}

  // 3. Try outermost { ... } slice
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first >= 0 && last > first) {
    try {
      const parsed = JSON.parse(s.slice(first, last + 1));
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {}
  }

  // 4. Fallback: wrap plain text as general study notes so the user never loses the response
  return {
    detectedType: 'info',
    title: 'Extracted Notes',
    language: 'auto',
    summary: s.slice(0, 300),
    gkQuestions: [],
    subjectiveQas: [],
    keyFacts: [],
    sections: [{ heading: 'Extracted Content', bullets: s.split(/\r?\n/).map(l => l.trim()).filter(Boolean) }],
    tables: [],
    rawFallback: true,
  };
}

export function normalizeExtractionPayload(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};

  const gkQuestions = (Array.isArray(obj.gkQuestions) ? obj.gkQuestions : [])
    .filter(q => q && typeof q.question === 'string' && q.question.trim())
    .map(q => {
      let opts = Array.isArray(q.options) ? q.options.map(o => String(o ?? '').trim()).filter(Boolean) : [];
      const ansText = String(q.answerText || q.answer || '').trim();
      let correctIndex = Number.isInteger(q.correctIndex) ? q.correctIndex : Number(q.correctIndex);
      if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= opts.length) {
        const idx = ansText ? opts.findIndex(o => o.toLowerCase() === ansText.toLowerCase()) : -1;
        correctIndex = idx >= 0 ? idx : 0;
      }
      while (opts.length < 4) {
        opts.push(`Option ${String.fromCharCode(65 + opts.length)}`);
      }
      opts = opts.slice(0, 4);
      const resolvedAnswer = ansText || opts[correctIndex] || opts[0];
      return {
        question: q.question.trim(),
        options: opts,
        correctIndex,
        answerText: resolvedAnswer,
        extraInfo: String(q.extraInfo || '').trim(),
        imagePrompt: String(q.imagePrompt || '').trim(),
      };
    });

  const subjectiveQas = (Array.isArray(obj.subjectiveQas) ? obj.subjectiveQas : [])
    .filter(s => s && typeof s.question === 'string' && s.question.trim())
    .map(s => ({
      question: s.question.trim(),
      marksHint: String(s.marksHint || '').trim(),
      answerPoints: Array.isArray(s.answerPoints) ? s.answerPoints.map(p => String(p ?? '').trim()).filter(Boolean) : [],
      fullAnswer: String(s.fullAnswer || '').trim(),
      keyTerms: Array.isArray(s.keyTerms) ? s.keyTerms.map(t => String(t ?? '').trim()).filter(Boolean) : [],
    }));

  const keyFacts = (Array.isArray(obj.keyFacts) ? obj.keyFacts : [])
    .map(f => String(f ?? '').trim())
    .filter(Boolean);

  const sections = (Array.isArray(obj.sections) ? obj.sections : [])
    .filter(sec => sec && (sec.heading || (Array.isArray(sec.bullets) && sec.bullets.length)))
    .map(sec => ({
      heading: String(sec.heading || 'Notes').trim(),
      bullets: Array.isArray(sec.bullets) ? sec.bullets.map(b => String(b ?? '').trim()).filter(Boolean) : [],
    }));

  const tables = (Array.isArray(obj.tables) ? obj.tables : [])
    .filter(t => t && Array.isArray(t.headers) && Array.isArray(t.rows))
    .map(t => ({
      title: String(t.title || 'Table').trim(),
      headers: t.headers.map(h => String(h ?? '').trim()),
      rows: t.rows.map(r => (Array.isArray(r) ? r.map(c => String(c ?? '').trim()) : [])),
    }));

  let detectedType = String(obj.detectedType || 'info').toLowerCase();
  if (!['gk', 'subjective', 'info', 'mixed'].includes(detectedType)) {
    if (gkQuestions.length && (subjectiveQas.length || sections.length)) detectedType = 'mixed';
    else if (gkQuestions.length) detectedType = 'gk';
    else if (subjectiveQas.length) detectedType = 'subjective';
    else detectedType = 'info';
  }

  return {
    detectedType,
    title: String(obj.title || 'Extracted Study Material').trim(),
    language: String(obj.language || 'Nepali').trim(),
    summary: String(obj.summary || '').trim(),
    gkQuestions,
    subjectiveQas,
    keyFacts,
    sections,
    tables,
    rawFallback: Boolean(obj.rawFallback),
  };
}

async function uploadPdfToGeminiFilesApi(pdfAbsPath, apiKey, fetchImpl = fetch) {
  const buf = fs.readFileSync(pdfAbsPath);
  const uploadUrl = `${GEMINI_API_BASE}/upload/v1beta/files?uploadType=media&key=${encodeURIComponent(apiKey)}`;
  const res = await fetchImpl(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/pdf',
      'X-Goog-Upload-Protocol': 'raw',
    },
    body: buf,
    signal: AbortSignal.timeout(120_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.file?.uri) {
    throw new Error(data?.error?.message || `Gemini Files API upload failed (HTTP ${res.status}).`);
  }
  const fileName = data.file.name;
  let state = data.file.state;
  const deadline = Date.now() + 90_000;
  while (state === 'PROCESSING' && Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 2000));
    const stRes = await fetchImpl(`${GEMINI_API_BASE}/v1beta/${fileName}?key=${encodeURIComponent(apiKey)}`);
    const stData = await stRes.json().catch(() => ({}));
    state = stData?.state || 'ACTIVE';
    if (state === 'FAILED') throw new Error('Gemini Files API failed to process this PDF.');
  }
  return { fileUri: data.file.uri, fileName };
}

async function deleteGeminiUploadedFile(fileName, apiKey, fetchImpl = fetch) {
  if (!fileName) return;
  try {
    await fetchImpl(`${GEMINI_API_BASE}/v1beta/${fileName}?key=${encodeURIComponent(apiKey)}`, { method: 'DELETE' });
  } catch {}
}

async function callSingleGeminiApiWithPdf({ pdfAbsPath, prompt, apiKey, model, fetchImpl = fetch }) {
  const stat = fs.statSync(pdfAbsPath);
  let uploaded = null;
  let pdfPart;

  try {
    if (stat.size <= INLINE_PDF_MAX_BYTES) {
      const b64 = fs.readFileSync(pdfAbsPath).toString('base64');
      pdfPart = {
        inline_data: {
          mime_type: 'application/pdf',
          data: b64,
        },
      };
    } else {
      uploaded = await uploadPdfToGeminiFilesApi(pdfAbsPath, apiKey, fetchImpl);
      pdfPart = {
        file_data: {
          mime_type: 'application/pdf',
          file_uri: uploaded.fileUri,
        },
      };
    }

    const endpoint = `${GEMINI_API_BASE}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [pdfPart, { text: prompt }],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 65536,
          responseMimeType: 'application/json',
        },
      }),
      signal: AbortSignal.timeout(180_000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `Gemini API error (HTTP ${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map(p => p?.text || '').join('\n').trim();
    if (!text) {
      const blockReason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason || 'empty response';
      throw new Error(`Gemini API returned no text (${blockReason}).`);
    }
    return text;
  } finally {
    if (uploaded?.fileName) {
      await deleteGeminiUploadedFile(uploaded.fileName, apiKey, fetchImpl);
    }
  }
}

export async function callGeminiApiWithPdf({ pdfAbsPath, prompt, apiKey, apiKeys = [], model = DEFAULT_GEMINI_MODEL, fetchImpl = fetch }) {
  const keys = [];
  const seen = new Set();
  for (const k of [apiKey, ...(Array.isArray(apiKeys) ? apiKeys : [])]) {
    const clean = String(k || '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      keys.push(clean);
    }
  }
  if (!keys.length) {
    throw new Error('No Gemini API keys found (checked env, .env, and ../testing/.env). Switch Engine to "Gemini Browser" to run without an API key.');
  }

  const preferredModel = GEMINI_MODELS.includes(model) ? model : DEFAULT_GEMINI_MODEL;
  const modelsToTry = [preferredModel, ...GEMINI_MODELS.filter(m => m !== preferredModel)];
  const utcDay = new Date().toISOString().slice(0, 10);
  let lastErr = null;

  for (const currentModel of modelsToTry) {
    let modelUnavailableGlobally = false;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const cacheKey = `${key.slice(-8)}|${currentModel}`;
      if (failedKeyModelByUtcDay.get(cacheKey) === utcDay) continue;

      try {
        const text = await callSingleGeminiApiWithPdf({ pdfAbsPath, prompt, apiKey: key, model: currentModel, fetchImpl });
        return { text, modelUsed: currentModel };
      } catch (err) {
        lastErr = err;
        const status = Number(err?.status || 0);
        const msg = String(err?.message || '');
        const isDeprecatedOrMissing = status === 404 || /no longer available|not found|not supported for generateContent/i.test(msg);
        const isQuotaOrAuth = status === 429 || status === 403 || status === 503 || status === 400 || /quota|rate limit|resource_exhausted|api key|overloaded/i.test(msg);
        if (isDeprecatedOrMissing) {
          failedKeyModelByUtcDay.set(cacheKey, utcDay);
          console.warn(`[fb-pdf:gemini-api] Model ${currentModel} unavailable on key ${i + 1}/${keys.length}: ${msg.slice(0, 120)} — trying next key/model...`);
          // If it's a 404 on first key, still try next key only if other keys might have access; otherwise move on quickly
          if (i >= 2) { modelUnavailableGlobally = true; break; }
          continue;
        }
        if (isQuotaOrAuth) {
          failedKeyModelByUtcDay.set(cacheKey, utcDay);
          console.warn(`[fb-pdf:gemini-api] Key ${i + 1}/${keys.length} (${currentModel}) failed (${status || 'quota'}): ${msg.slice(0, 120)} — rotating...`);
          continue;
        }
        throw err;
      }
    }
    if (modelUnavailableGlobally) continue;
  }

  throw lastErr || new Error('All configured Gemini API keys/models failed today. Try switching Engine to "Gemini Browser".');
}

function runPythonSplitPdf(pdfAbsPath, outDir, pagesPerChunk = DEFAULT_PAGES_PER_BATCH) {
  return new Promise((resolve, reject) => {
    const args = [PY_SPLIT_SCRIPT, '--input', pdfAbsPath, '--out-dir', outDir, '--pages-per-chunk', String(pagesPerChunk)];
    const proc = spawn('python', args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', d => { stdout += d.toString('utf8'); });
    proc.stderr.on('data', d => { stderr += d.toString('utf8'); });
    proc.on('error', err => reject(err));
    proc.on('close', code => {
      const lastLine = stdout.trim().split(/\r?\n/).filter(Boolean).pop() || '';
      try {
        const parsed = JSON.parse(lastLine);
        if (code === 0 && parsed?.ok && Array.isArray(parsed.chunks)) return resolve(parsed);
        return reject(new Error(parsed?.error || stderr.trim() || `pdf_split.py exited ${code}`));
      } catch {
        return reject(new Error(stderr.trim() || stdout.trim() || `pdf_split.py exited ${code}`));
      }
    });
  });
}

function normKey(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, ' ')
    .trim();
}

export function mergeExtractionPayloads(payloads = [], fallbackTitle = 'Extracted Study Material') {
  const list = (Array.isArray(payloads) ? payloads : []).filter(Boolean);
  if (!list.length) return normalizeExtractionPayload({ title: fallbackTitle });
  if (list.length === 1) return normalizeExtractionPayload(list[0]);

  const gkQuestions = [];
  const seenGk = new Set();
  const subjectiveQas = [];
  const seenSubj = new Set();
  const keyFacts = [];
  const seenFacts = new Set();
  const sections = [];
  const tables = [];
  const summaries = [];
  let title = '';
  let language = '';

  for (const raw of list) {
    const p = normalizeExtractionPayload(raw);
    if (!title && p.title && p.title !== 'Extracted Study Material' && p.title !== 'Extracted Notes') {
      title = p.title;
    }
    if (!language && p.language && p.language !== 'auto') {
      language = p.language;
    }
    if (p.summary && !summaries.includes(p.summary)) {
      summaries.push(p.summary);
    }
    for (const q of p.gkQuestions || []) {
      const k = normKey(q.question);
      if (k && !seenGk.has(k)) {
        seenGk.add(k);
        gkQuestions.push(q);
      }
    }
    for (const qa of p.subjectiveQas || []) {
      const k = normKey(qa.question);
      if (k && !seenSubj.has(k)) {
        seenSubj.add(k);
        subjectiveQas.push(qa);
      }
    }
    for (const f of p.keyFacts || []) {
      const k = normKey(f);
      if (k && !seenFacts.has(k)) {
        seenFacts.add(k);
        keyFacts.push(f);
      }
    }
    for (const sec of p.sections || []) sections.push(sec);
    for (const tbl of p.tables || []) tables.push(tbl);
  }

  let detectedType = 'info';
  if (gkQuestions.length && (subjectiveQas.length || sections.length)) detectedType = 'mixed';
  else if (gkQuestions.length) detectedType = 'gk';
  else if (subjectiveQas.length) detectedType = 'subjective';

  return {
    detectedType,
    title: title || fallbackTitle,
    language: language || 'Nepali',
    summary: summaries[0] || '',
    gkQuestions,
    subjectiveQas,
    keyFacts,
    sections,
    tables,
    rawFallback: false,
  };
}

export async function extractFromFbPdf(root, {
  itemId,
  engine = 'gemini-api',
  contentType = 'auto',
  language = 'auto',
  customInstruction = '',
  model = '',
  apiKey = '',
  pagesPerBatch = DEFAULT_PAGES_PER_BATCH,
} = {}) {
  const items = readFbPdfLibrary(root);
  const idx = items.findIndex(i => i.id === itemId);
  if (idx < 0) throw new Error('PDF item not found in library.');
  const item = items[idx];
  const pdfAbsPath = path.join(fbPdfFilesDir(root), path.basename(item.pdfFile));
  if (!fs.existsSync(pdfAbsPath)) {
    throw new Error('PDF file is missing on disk.');
  }

  const cfg = readFbPdfConfig(root);
  const chosenEngine = normalizeEngine(engine);
  const chosenModel = GEMINI_MODELS.includes(model) ? model : cfg.defaultModel;
  const batchSize = Number(pagesPerBatch);
  const useChunking = Number.isFinite(batchSize) ? batchSize > 0 : true;
  const effectiveBatchPages = useChunking ? Math.max(1, Math.min(10, batchSize || DEFAULT_PAGES_PER_BATCH)) : 0;

  let tmpDir = null;
  let chunks = [{ index: 0, startPage: 1, endPage: item.imageCount || 1, path: pdfAbsPath }];
  let totalPages = item.imageCount || 1;

  try {
    if (useChunking) {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'loksewa-pdf-chunks-'));
      try {
        const splitRes = await runPythonSplitPdf(pdfAbsPath, tmpDir, effectiveBatchPages);
        if (splitRes.chunks?.length > 1) {
          chunks = splitRes.chunks;
          totalPages = splitRes.totalPages;
        } else {
          totalPages = splitRes.totalPages || totalPages;
        }
      } catch (splitErr) {
        console.warn(`[fb-pdf] PDF split unavailable (${splitErr.message}); falling back to single-shot PDF extraction.`);
      }
    }

    const totalChunks = chunks.length;
    const chunkResults = [];
    const chunkErrors = [];
    let modelUsed = chosenEngine === 'gemini-api' ? chosenModel : chosenEngine;

    liveExtractionProgress.set(itemId, {
      running: true,
      engine: chosenEngine,
      currentBatch: 0,
      totalBatches: totalChunks,
      totalPages,
      gkCount: 0,
      subjectiveCount: 0,
      statusText: totalChunks > 1
        ? `Splitting ${totalPages}-page PDF into ${totalChunks} batches (${effectiveBatchPages} pages/batch)…`
        : `Extracting with ${chosenEngine}…`,
    });

    for (let c = 0; c < totalChunks; c++) {
      const ch = chunks[c];
      const pageRangeLabel = totalChunks > 1
        ? `Pages ${ch.startPage}–${ch.endPage} of ${totalPages} (Batch ${c + 1}/${totalChunks})`
        : '';
      const prompt = buildPdfExtractionPrompt({ contentType, language, customInstruction, pageRangeLabel });

      const currentMergedPreview = mergeExtractionPayloads(chunkResults, item.title);
      liveExtractionProgress.set(itemId, {
        running: true,
        engine: chosenEngine,
        currentBatch: c + 1,
        totalBatches: totalChunks,
        totalPages,
        gkCount: currentMergedPreview.gkQuestions.length,
        subjectiveCount: currentMergedPreview.subjectiveQas.length,
        statusText: totalChunks > 1
          ? `Batch ${c + 1}/${totalChunks} (Pages ${ch.startPage}–${ch.endPage} of ${totalPages}) · ${currentMergedPreview.gkQuestions.length} GK MCQs so far…`
          : `Extracting with ${chosenEngine}…`,
      });

      try {
        let rawText = '';
        if (chosenEngine === 'gemini-browser') {
          const out = await callGeminiInBrowser({
            prompt,
            filePaths: [ch.path],
            log: msg => console.log(`[fb-pdf:gemini-browser ${c + 1}/${totalChunks}] ${msg}`),
          });
          rawText = out?.text || '';
        } else if (chosenEngine === 'claude-browser') {
          const out = await callClaudeInBrowser({
            prompt,
            filePaths: [ch.path],
            log: msg => console.log(`[fb-pdf:claude-browser ${c + 1}/${totalChunks}] ${msg}`),
          });
          rawText = out?.text || '';
        } else {
          const apiOut = await callGeminiApiWithPdf({
            pdfAbsPath: ch.path,
            prompt,
            apiKey: String(apiKey || '').trim(),
            apiKeys: cfg.apiKeys,
            model: chosenModel,
          });
          rawText = apiOut.text;
          modelUsed = apiOut.modelUsed || chosenModel;
        }

        const parsed = extractJsonObjectFromText(rawText);
        const norm = normalizeExtractionPayload(parsed);
        chunkResults.push(norm);

        // Save incremental progress so partial batches are never lost
        const mergedSoFar = mergeExtractionPayloads(chunkResults, item.title);
        const partialRecord = {
          ...mergedSoFar,
          engine: chosenEngine,
          model: modelUsed,
          contentTypeRequested: contentType,
          totalPages,
          batchesCompleted: chunkResults.length,
          totalBatches: totalChunks,
          extractedAt: new Date().toISOString(),
        };
        const latestLib = readFbPdfLibrary(root);
        const latestIdx = latestLib.findIndex(i => i.id === itemId);
        if (latestIdx >= 0) {
          latestLib[latestIdx] = { ...latestLib[latestIdx], extraction: partialRecord };
          writeFbPdfLibrary(root, latestLib);
        }
        console.log(`[fb-pdf] Batch ${c + 1}/${totalChunks} (Pages ${ch.startPage}–${ch.endPage}): +${norm.gkQuestions.length} GK MCQs (total: ${mergedSoFar.gkQuestions.length})`);
      } catch (batchErr) {
        chunkErrors.push(`Pages ${ch.startPage}–${ch.endPage}: ${batchErr.message}`);
        console.warn(`[fb-pdf] Batch ${c + 1}/${totalChunks} failed: ${batchErr.message}`);
        if (totalChunks === 1 || chunkResults.length === 0) {
          throw batchErr;
        }
      }
    }

    const merged = mergeExtractionPayloads(chunkResults, item.title);
    const extractionRecord = {
      ...merged,
      engine: chosenEngine,
      model: modelUsed,
      contentTypeRequested: contentType,
      totalPages,
      batchesCompleted: chunkResults.length,
      totalBatches: totalChunks,
      ...(chunkErrors.length ? { batchWarnings: chunkErrors } : {}),
      extractedAt: new Date().toISOString(),
    };

    const finalLib = readFbPdfLibrary(root);
    const finalIdx = finalLib.findIndex(i => i.id === itemId);
    if (finalIdx >= 0) {
      finalLib[finalIdx] = { ...finalLib[finalIdx], extraction: extractionRecord };
      writeFbPdfLibrary(root, finalLib);
    }

    return {
      ok: true,
      item: readFbPdfLibrary(root).find(i => i.id === itemId),
      extraction: extractionRecord,
      library: readFbPdfLibrary(root),
    };
  } finally {
    liveExtractionProgress.delete(itemId);
    if (tmpDir) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  }
}

export async function convertExtractionToGkMcqs(root, {
  itemId,
  count = 15,
  engine = 'gemini-api',
  model = '',
  apiKey = '',
} = {}) {
  const items = readFbPdfLibrary(root);
  const idx = items.findIndex(i => i.id === itemId);
  if (idx < 0) throw new Error('PDF item not found.');
  const ext = items[idx].extraction;
  if (!ext) throw new Error('Extract content from this PDF first before converting to GK MCQs.');

  const sourceParts = [];
  if (ext.summary) sourceParts.push(`Summary:\n${ext.summary}`);
  if (ext.keyFacts?.length) sourceParts.push(`Key Facts:\n- ${ext.keyFacts.join('\n- ')}`);
  if (ext.subjectiveQas?.length) {
    sourceParts.push(`Subjective Q&As:\n${ext.subjectiveQas.map((q, i) => `${i + 1}. Q: ${q.question}\nA: ${q.fullAnswer || q.answerPoints.join('; ')}`).join('\n\n')}`);
  }
  if (ext.sections?.length) {
    sourceParts.push(`Study Notes:\n${ext.sections.map(s => `## ${s.heading}\n- ${s.bullets.join('\n- ')}`).join('\n\n')}`);
  }

  const material = sourceParts.join('\n\n').slice(0, 28000);
  if (!material.trim()) throw new Error('No extracted notes or subjective Q&As found to convert.');

  const n = Math.max(3, Math.min(40, Number(count) || 15));
  const prompt = `Convert the following Loksewa study notes / subjective answers into ${n} high-yield Loksewa GK multiple-choice questions (MCQs).
Preserve the language of the notes (${ext.language || 'Nepali'}).
Return ONLY valid JSON:
{
  "gkQuestions": [
    {
      "question": "Question text",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "answerText": "Correct option text",
      "extraInfo": "Short exam tip",
      "imagePrompt": "Clean visual illustration prompt in English"
    }
  ]
}

SOURCE MATERIAL:
${material}`;

  const cfg = readFbPdfConfig(root);
  const chosenEngine = normalizeEngine(engine);
  const effectiveKey = String(apiKey || cfg.effectiveApiKey || '').trim();
  const chosenModel = GEMINI_MODELS.includes(model) ? model : cfg.defaultModel;

  let rawText = '';
  if (chosenEngine === 'gemini-browser') {
    const out = await callGeminiInBrowser({ prompt, log: msg => console.log(`[fb-pdf:convert] ${msg}`) });
    rawText = out?.text || '';
  } else if (chosenEngine === 'claude-browser') {
    const out = await callClaudeInBrowser({ prompt, log: msg => console.log(`[fb-pdf:convert-claude] ${msg}`) });
    rawText = out?.text || '';
  } else if (effectiveKey) {
    const endpoint = `${GEMINI_API_BASE}/v1beta/models/${encodeURIComponent(chosenModel)}:generateContent?key=${encodeURIComponent(effectiveKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.25, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(120_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || `Gemini API error (HTTP ${res.status})`);
    rawText = (data?.candidates?.[0]?.content?.parts || []).map(p => p?.text || '').join('\n').trim();
  } else {
    // Fallback to existing text Gemini endpoint if no personal API key is set
    rawText = await callGeminiText(prompt);
  }

  const parsed = extractJsonObjectFromText(rawText);
  const norm = normalizeExtractionPayload({ ...ext, gkQuestions: parsed.gkQuestions || [] });
  if (!norm.gkQuestions.length) throw new Error('Could not generate GK MCQs from the extracted content.');

  items[idx] = {
    ...items[idx],
    extraction: {
      ...ext,
      gkQuestions: norm.gkQuestions,
      convertedToGkAt: new Date().toISOString(),
    },
  };
  writeFbPdfLibrary(root, items);

  return {
    ok: true,
    gkQuestions: norm.gkQuestions,
    item: readFbPdfLibrary(root).find(i => i.id === itemId),
    library: readFbPdfLibrary(root),
  };
}
