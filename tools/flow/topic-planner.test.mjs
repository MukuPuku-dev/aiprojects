import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildCritiqueTopicPrompt,
  buildExpandTopicPrompt,
  buildGenerateTopicsPrompt,
  bulkAddTopics,
  deleteChannel,
  deleteTopic,
  duplicateTopicToChannel,
  exportTopicsToCsv,
  exportTopicsToMarkdown,
  parseCritiqueResponse,
  parseExpandedBriefResponse,
  parseGeneratedTopicsResponse,
  readPlannerData,
  upsertChannel,
  upsertTopic
} from './topic-planner-service.mjs';

function makeTempDataFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-test-'));
  return path.join(dir, 'topic-planner-data.json');
}

test('channel & topic CRUD + cross-channel duplication + exports', () => {
  const file = makeTempDataFile();

  const { channel: yt } = upsertChannel({
    platform: 'youtube',
    name: 'Mystery Archives',
    handle: '@mysteryarchives',
    niche: 'History & Science Mysteries',
    language: 'English',
    pillars: ['Ancient Mysteries', 'Lost Cities', 'Science'],
    postingDays: ['Mon', 'Thu']
  }, file);

  const { channel: fb } = upsertChannel({
    platform: 'facebook',
    name: 'Daily Facts Nepal',
    niche: 'Quick Viral Facts',
    language: 'Nepali'
  }, file);

  assert.equal(readPlannerData(file).channels.length, 2);

  const { topic: t1 } = upsertTopic({
    channelId: yt.id,
    title: 'The Library That Vanished Overnight',
    hook: 'What if the greatest library in history was never burned?',
    pillar: 'Ancient Mysteries',
    status: 'planned',
    scheduledDate: '2026-12-03',
    viralScore: 91,
    hashtags: ['#history', '#mystery']
  }, file);

  assert.equal(t1.status, 'planned');
  assert.equal(t1.viralScore, 91);

  const { added } = bulkAddTopics(yt.id, [
    { title: 'Why Concrete From Rome Still Self-Heals', pillar: 'Science', viralScore: 88 },
    { title: 'The City Buried Under Sahara Sand', pillar: 'Lost Cities', scheduledDate: '2026-12-07' }
  ], { aiProvider: 'chatgpt-browser' }, file);
  assert.equal(added.length, 2);
  assert.equal(added[1].status, 'planned');

  const { topic: adapted } = duplicateTopicToChannel(t1.id, fb.id, file);
  assert.equal(adapted.channelId, fb.id);
  assert.equal(adapted.status, 'idea');
  assert.notEqual(adapted.id, t1.id);

  const data = readPlannerData(file);
  const csv = exportTopicsToCsv(data);
  assert.match(csv, /Mystery Archives/);
  assert.match(csv, /The Library That Vanished Overnight/);

  const md = exportTopicsToMarkdown(data, yt.id);
  assert.match(md, /## The Library That Vanished Overnight/);
  assert.doesNotMatch(md, /Daily Facts Nepal/);

  deleteTopic(adapted.id, file);
  assert.equal(readPlannerData(file).topics.length, 3);

  deleteChannel(yt.id, { deleteTopics: true }, file);
  assert.equal(readPlannerData(file).channels.length, 1);
  assert.equal(readPlannerData(file).topics.length, 0);
});

test('prompt builders include anti-duplicate context and parsers handle fenced JSON', () => {
  const ch = {
    id: 'ch_1',
    platform: 'youtube',
    name: 'Deep Space Stories',
    niche: 'Space & Astronomy',
    language: 'English',
    pillars: ['Black Holes', 'Mars'],
    postingDays: ['Mon', 'Wed', 'Fri'],
    formats: ['YouTube Long-Form (16:9)']
  };

  const prompt = buildGenerateTopicsPrompt(ch, { mode: 'calendar', count: 5, startDate: '2026-12-01' }, [
    { channelId: 'ch_1', title: 'Inside Ton 618 Black Hole' }
  ]);
  assert.match(prompt, /Inside Ton 618 Black Hole/);
  assert.match(prompt, /2026-12-01/);

  const rawGen = 'Here you go:\n```json\n{"strategyNote":"Mix awe and mystery","topics":[{"title":"Why Voyager 1 Is Still Calling Home","hook":"47 years later, a whisper arrived.","viralScore":92,"priority":"high","scheduledDate":"2026-12-02"}]}\n```';
  const parsed = parseGeneratedTopicsResponse(rawGen);
  assert.equal(parsed.topics.length, 1);
  assert.equal(parsed.topics[0].viralScore, 92);

  const expandPrompt = buildExpandTopicPrompt(ch, parsed.topics[0]);
  assert.match(expandPrompt, /Voyager 1/);
  const expanded = parseExpandedBriefResponse('{"title":"Voyager 1 Final Signal","altTitles":["Alt 1","Alt 2"],"outline":"0:00 Hook\\n0:20 Signal","viralScore":95}');
  assert.equal(expanded.altTitles.length, 2);
  assert.equal(expanded.viralScore, 95);

  const critPrompt = buildCritiqueTopicPrompt(ch, parsed.topics[0]);
  assert.match(critPrompt, /Critique and upgrade/);
  const crit = parseCritiqueResponse('{"viralScore":94,"critique":"Strong curiosity gap.","upgradedTitle":"NASA Just Heard From 15 Billion Miles Away","upgradedHook":"Nobody expected a reply."}');
  assert.equal(crit.viralScore, 94);
  assert.match(crit.upgradedTitle, /NASA/);
});
