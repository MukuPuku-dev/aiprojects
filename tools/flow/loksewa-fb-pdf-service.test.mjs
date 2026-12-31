import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildPdfExtractionPrompt,
  deleteFbPdfItem,
  extractJsonObjectFromText,
  getPublicFbPdfConfig,
  mergeExtractionPayloads,
  normalizeExtractionPayload,
  readFbPdfLibrary,
  saveFbPdfConfig,
  saveUploadedPdfToLibrary,
} from './loksewa-fb-pdf-service.mjs';

function mkTmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'loksewa-fb-pdf-test-'));
}

test('extractJsonObjectFromText handles fenced JSON, raw JSON, and plain text fallback', () => {
  const fenced = 'Here is the result:\n```json\n{"detectedType":"gk","title":"Test Set","gkQuestions":[{"question":"Q1?","options":["A","B","C","D"],"correctIndex":1}]}\n```';
  const p1 = extractJsonObjectFromText(fenced);
  assert.equal(p1.detectedType, 'gk');
  assert.equal(p1.gkQuestions.length, 1);

  const plain = 'Point one\nPoint two';
  const p2 = extractJsonObjectFromText(plain);
  assert.equal(p2.detectedType, 'info');
  assert.equal(p2.rawFallback, true);
  assert.equal(p2.sections[0].bullets.length, 2);
});

test('normalizeExtractionPayload normalizes GK MCQs, subjective Q&As, and study notes', () => {
  const norm = normalizeExtractionPayload({
    detectedType: 'mixed',
    title: 'नेपालको संविधान',
    language: 'Nepali',
    summary: 'Important constitutional notes',
    gkQuestions: [
      {
        question: 'नेपालको संविधान कहिले जारी भयो?',
        options: ['२०७२ असोज ३', '२०७२ असोज १'],
        answerText: '२०७२ असोज ३',
        extraInfo: 'Constituent Assembly II',
      },
    ],
    subjectiveQas: [
      {
        question: 'सुशासनका प्रमुख तत्वहरू उल्लेख गर्नुहोस्।',
        marksHint: '5 Marks',
        answerPoints: ['पारदर्शिता', 'जवाफदेहिता'],
        fullAnswer: 'सुशासनका तत्वहरूमा पारदर्शिता र जवाफदेहिता पर्दछन्।',
        keyTerms: ['पारदर्शिता'],
      },
    ],
    keyFacts: ['२०७२ असोज ३'],
  });

  assert.equal(norm.detectedType, 'mixed');
  assert.equal(norm.gkQuestions.length, 1);
  assert.equal(norm.gkQuestions[0].options.length, 4);
  assert.equal(norm.gkQuestions[0].correctIndex, 0);
  assert.equal(norm.subjectiveQas.length, 1);
  assert.equal(norm.subjectiveQas[0].answerPoints.length, 2);
  assert.equal(norm.keyFacts.length, 1);
});

test('config defaults to gemini-api, masks saved API key, and persists engine/model', () => {
  const root = mkTmpRoot();
  try {
    const init = getPublicFbPdfConfig(root);
    assert.equal(init.defaultEngine, 'gemini-api');
    assert.equal(init.defaultModel, 'gemini-3.5-flash-lite');

    const saved = saveFbPdfConfig(root, {
      geminiApiKey: 'AIzaSyTestKey1234567890',
      defaultEngine: 'gemini-browser',
      defaultModel: 'gemini-3.5-flash',
    });
    assert.equal(saved.hasApiKey, true);
    assert.match(saved.maskedKey, /^AIzaSy.*7890$/);
    assert.equal(saved.defaultEngine, 'gemini-browser');
    assert.equal(saved.defaultModel, 'gemini-3.5-flash');

    const cleared = saveFbPdfConfig(root, { clearApiKey: true, defaultEngine: 'gemini-api' });
    assert.equal(cleared.defaultEngine, 'gemini-api');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('saveUploadedPdfToLibrary and deleteFbPdfItem manage PDF files cleanly', () => {
  const root = mkTmpRoot();
  try {
    const fakePdf = Buffer.from('%PDF-1.4\n' + '0'.repeat(200) + '\n%%EOF', 'ascii').toString('base64');
    const res = saveUploadedPdfToLibrary(root, {
      filename: 'loksewa-notes.pdf',
      title: 'Loksewa Governance Notes',
      base64: `data:application/pdf;base64,${fakePdf}`,
    });
    assert.equal(res.ok, true);
    assert.equal(res.item.pdfExists, true);
    assert.equal(readFbPdfLibrary(root).length, 1);

    const afterDel = deleteFbPdfItem(root, res.item.id);
    assert.equal(afterDel.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('buildPdfExtractionPrompt covers auto, gk, subjective, info modes and pageRangeLabel', () => {
  assert.match(buildPdfExtractionPrompt({ contentType: 'auto' }), /detectedType/);
  assert.match(buildPdfExtractionPrompt({ contentType: 'gk' }), /gkQuestions/);
  assert.match(buildPdfExtractionPrompt({ contentType: 'subjective' }), /subjectiveQas/);
  assert.match(buildPdfExtractionPrompt({ contentType: 'info' }), /sections/);
  assert.match(buildPdfExtractionPrompt({ contentType: 'gk', pageRangeLabel: 'Pages 3–4 of 20' }), /Pages 3–4 of 20/);
});

test('mergeExtractionPayloads combines multi-batch questions and deduplicates repeats', () => {
  const merged = mergeExtractionPayloads([
    {
      detectedType: 'gk',
      title: 'Loksewa 300 GK',
      language: 'Nepali',
      summary: 'Batch 1 summary',
      gkQuestions: [
        { question: 'Q1?', options: ['A', 'B', 'C', 'D'], correctIndex: 0 },
        { question: 'Q2?', options: ['A', 'B', 'C', 'D'], correctIndex: 1 },
      ],
    },
    {
      detectedType: 'gk',
      title: 'Batch 2',
      language: 'Nepali',
      gkQuestions: [
        { question: 'Q2?', options: ['A', 'B', 'C', 'D'], correctIndex: 1 }, // duplicate
        { question: 'Q3?', options: ['A', 'B', 'C', 'D'], correctIndex: 2 },
      ],
    },
  ]);
  assert.equal(merged.title, 'Loksewa 300 GK');
  assert.equal(merged.gkQuestions.length, 3);
  assert.deepEqual(merged.gkQuestions.map(q => q.question), ['Q1?', 'Q2?', 'Q3?']);
});

test('config supports claude-browser engine alongside gemini-api and gemini-browser', () => {
  const root = mkTmpRoot();
  try {
    const saved = saveFbPdfConfig(root, { defaultEngine: 'claude-browser' });
    assert.equal(saved.defaultEngine, 'claude-browser');
    assert.ok(saved.engines.includes('claude-browser'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
