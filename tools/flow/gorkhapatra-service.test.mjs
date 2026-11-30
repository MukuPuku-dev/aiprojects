import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  assertWednesdayDate,
  deleteSavedGorkhapatraDate,
  downloadGorkhapatraDates,
  fetchOnlineGorkhapatraIndex,
  listSavedGorkhapatraDates,
  markGorkhapatraUsed,
  normalizeEnrichedGorkhapatraQuestions,
  readSavedGorkhapatraDate,
  readUsedMap,
  saveGorkhapatraDate,
  searchSavedGorkhapatraQuestions,
  splitGorkhapatraQA
} from './gorkhapatra-service.mjs';

test('assertWednesdayDate accepts Wednesdays and rejects other weekdays', () => {
  assert.equal(assertWednesdayDate('2026-11-18'), '2026-11-18');
  assert.throws(() => assertWednesdayDate('2026-11-19'), /Thursday.*Only Wednesdays/);
  assert.throws(() => assertWednesdayDate('2026-11-24'), /Tuesday.*Only Wednesdays/);
});

test('splitGorkhapatraQA parses Devanagari number, answer marker, and extra detail', () => {
  const raw = '१. ४९ औँ आसियान शिखर सम्मेलन कहिले र कहाँ सम्पन्न भएको हो ?\n\uf040 सन् २०२६ नोभेम्बर १५–१७, मनिला, फिलिपिन्स – उद्घाटन : फिलिपिन्सका राष्ट्रपतिद्वारा';
  const parsed = splitGorkhapatraQA(raw);
  assert.equal(parsed.question, '४९ औँ आसियान शिखर सम्मेलन कहिले र कहाँ सम्पन्न भएको हो ?');
  assert.equal(parsed.answer, 'सन् २०२६ नोभेम्बर १५–१७, मनिला, फिलिपिन्स');
  assert.ok(parsed.detail.includes('उद्घाटन'));
});

test('datewise storage, cross-date search, used tracking, and deletion', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gp-test-'));
  try {
    saveGorkhapatraDate(tmpRoot, {
      date: '2026-11-18',
      nepali_date: '२०८३ मंसिर २',
      source: 'wednesday-api',
      questions: [
        { number: 1, question: 'नेपालको राजधानी कुन हो ?', answer: 'काठमाडौँ', detail: 'बागमती प्रदेश' },
        { number: 2, question: 'सगरमाथाको उचाइ कति छ ?', answer: '८८४८.८६ मिटर', detail: '' }
      ]
    });
    saveGorkhapatraDate(tmpRoot, {
      date: '2026-10-28',
      nepali_date: '२०८३ कार्तिक ११',
      source: 'question-pool',
      questions: [
        { number: 1, question: 'विश्व भोकमरी सूचकाङ्क २०२६ मा नेपाल कति औँ स्थानमा छ ?', answer: '७२ औँ' }
      ]
    });

    const dates = listSavedGorkhapatraDates(tmpRoot);
    assert.equal(dates.length, 2);
    assert.equal(dates[0].date, '2026-11-18');
    assert.equal(dates[0].count, 2);

    const rec = readSavedGorkhapatraDate(tmpRoot, '2026-11-18');
    assert.equal(rec.questions.length, 2);
    assert.equal(rec.questions[0].uid, '2026-11-18#1');

    const hits = searchSavedGorkhapatraQuestions(tmpRoot, 'भोकमरी');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].source_date, '2026-10-28');

    markGorkhapatraUsed(tmpRoot, ['2026-11-18#1'], 'Test Set');
    const used = readUsedMap(tmpRoot);
    assert.equal(used['2026-11-18#1'].setName, 'Test Set');

    const del = deleteSavedGorkhapatraDate(tmpRoot, '2026-10-28');
    assert.equal(del.deleted, true);
    assert.equal(listSavedGorkhapatraDates(tmpRoot).length, 1);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('normalizeEnrichedGorkhapatraQuestions preserves official answer and builds 4 options', () => {
  const orig = [
    { question: 'विश्व भोकमरी सूचकाङ्क २०२६ मा नेपाल कति औँ स्थानमा छ ?', answer: '७२ औँ', source_date: '2026-10-28' }
  ];
  const aiJson = JSON.stringify({
    bannerTitle: 'गोरखापत्र समसामयिक',
    items: [
      { index: 1, distractors: ['६५ औँ', '७८ औँ', '८१ औँ'], imagePrompt: 'world hunger report globe and grain bowls' }
    ]
  });
  const res = normalizeEnrichedGorkhapatraQuestions(aiJson, orig);
  assert.equal(res.bannerTitle, 'गोरखापत्र समसामयिक');
  assert.equal(res.questions.length, 1);
  assert.equal(res.questions[0].answer, '७२ औँ');
  assert.equal(res.questions[0].options.length, 4);
  assert.ok(res.questions[0].options.includes('७२ औँ'));
  assert.ok(res.questions[0].imagePrompt.includes('world hunger report'));
});

test('live Gorkhapatra API index and single-date download into temp dir', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gp-live-'));
  try {
    const idx = await fetchOnlineGorkhapatraIndex(tmpRoot);
    assert.ok(idx.dates.length > 0, 'Expected online Wednesday dates');
    const newest = idx.dates[0].date;

    const dl = await downloadGorkhapatraDates(tmpRoot, { dates: [newest] });
    assert.equal(dl.downloaded.length, 1);
    assert.ok(dl.downloaded[0].count > 0, 'Expected parsed QA items');

    // Second call without overwrite should skip network & use cache
    const dl2 = await downloadGorkhapatraDates(tmpRoot, { dates: [newest] });
    assert.equal(dl2.downloaded.length, 0);
    assert.equal(dl2.skipped.length, 1);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
