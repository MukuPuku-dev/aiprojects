import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildAutoMergeFormatSelector,
  clearDownloadedTelegramLinks,
  deleteTelegramLink,
  extractLinksFromTelegramMessage,
  getTelegramLinksState,
  markTelegramLinkDownloaded,
  normalizeQualityMode,
  resolveVideoFile,
  sanitizeVideoBaseName,
  syncTelegramLinks,
  uniqueFilePath
} from './fb-downloader-service.mjs';

const FIXED_DATE = new Date(2026, 10, 23, 8, 30, 5);

test('sanitizeVideoBaseName cleans fullwidth chars, middots, ellipsis, hashtags, and replacement chars', () => {
  const input = '2.3M views · 79K reactions ｜ WAIT... WHY DID HE TAKE THE BLENDER？ #marriagejokea [1473945621335961]';
  const cleaned = sanitizeVideoBaseName(input, { now: FIXED_DATE });
  assert.equal(
    cleaned,
    '2.3M views 79K reactions WAIT WHY DID HE TAKE THE BLENDER marriagejokea [1473945621335961]'
  );
  assert.ok(!cleaned.includes('..'));
  assert.ok(!/[<>:"/\\|?*#·｜？\uFFFD]/.test(cleaned));
});

test('sanitizeVideoBaseName falls back to valid timestamped name for invalid or empty titles', () => {
  assert.equal(sanitizeVideoBaseName('', { now: FIXED_DATE }), 'Facebook_Reel_20261123_083005');
  assert.equal(sanitizeVideoBaseName('   ...   ', { now: FIXED_DATE }), 'Facebook_Reel_20261123_083005');
  assert.equal(sanitizeVideoBaseName('😂😂🔥🔥', { now: FIXED_DATE }), 'Facebook_Reel_20261123_083005');
  assert.equal(sanitizeVideoBaseName('CON', { now: FIXED_DATE }), 'Facebook_Reel_20261123_083005');
  assert.equal(
    sanitizeVideoBaseName('???  [1473945621335961]', { now: FIXED_DATE }),
    'Facebook_Reel_20261123_083005 [1473945621335961]'
  );
});

test('sanitizeVideoBaseName preserves Unicode letters and combining marks (e.g. Nepali)', () => {
  const cleaned = sanitizeVideoBaseName('नेपाली कथा... 😂 [987654321]', { now: FIXED_DATE });
  assert.equal(cleaned, 'नेपाली कथा [987654321]');
});

test('resolveVideoFile allows ellipsis inside a filename but blocks path traversal', () => {
  const validName = '2.3M views · 79K reactions ｜ WAIT... WHY DID HE TAKE THE BLENDER？ #marriagejokea [1473945621335961].mp4';
  const resolved = resolveVideoFile(validName);
  assert.ok(resolved.endsWith(path.join('FacebookReels', validName)));

  for (const bad of ['', '   ', '.', '..', '../secret.mp4', '..\\secret.mp4', 'a/b.mp4', 'a\\b.mp4', 'bad\0.mp4']) {
    assert.throws(() => resolveVideoFile(bad), /Invalid filename/);
  }
});

test('uniqueFilePath deduplicates sanitized names inside a directory', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-dl-test-'));
  try {
    const first = uniqueFilePath(tmpDir, 'WAIT... WHY？ [123456]', '.mp4');
    assert.equal(path.basename(first), 'WAIT WHY [123456].mp4');
    fs.writeFileSync(first, 'dummy');

    const second = uniqueFilePath(tmpDir, 'WAIT... WHY？ [123456]', '.mp4');
    assert.equal(path.basename(second), 'WAIT WHY [123456] (2).mp4');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('normalizeQualityMode and buildAutoMergeFormatSelector support 360p, 720p, and 1080p', () => {
  assert.equal(normalizeQualityMode('360p'), '360p');
  assert.equal(normalizeQualityMode('360P'), '360p');
  assert.equal(normalizeQualityMode('720p'), '720p');
  assert.equal(normalizeQualityMode('1080p'), '1080p');
  assert.equal(normalizeQualityMode('unknown'), '720p');
  assert.equal(
    buildAutoMergeFormatSelector('360p'),
    'bv*[height<=360]+ba/bv*[width<=360]+ba/b[height<=360]/b[width<=360]/bv*+ba/b'
  );
  assert.equal(
    buildAutoMergeFormatSelector('720p'),
    'bv*[height<=720]+ba/bv*[width<=720]+ba/b[height<=720]/b[width<=720]/bv*+ba/b'
  );
});

test('extractLinksFromTelegramMessage extracts URLs from text, captions, and text_link entities', () => {
  const msg = {
    message_id: 42,
    date: 1733920000,
    chat: { id: 7223190114 },
    text: 'Check this reel https://www.facebook.com/reel/123456789/! And watch here',
    entities: [
      { type: 'url', offset: 16, length: 40 },
      { type: 'text_link', offset: 67, length: 4, url: 'https://fb.watch/abcDEF/' }
    ]
  };
  const links = extractLinksFromTelegramMessage(msg);
  assert.equal(links.length, 2);
  assert.equal(links[0].url, 'https://www.facebook.com/reel/123456789/');
  assert.equal(links[1].url, 'https://fb.watch/abcDEF/');
  assert.equal(links[0].label, 'Check this reel ! And watch here');
  assert.equal(links[0].chatId, '7223190114');
});

test('syncTelegramLinks fetches, filters by chatId, deduplicates, marks downloaded, and clears', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-tg-test-'));
  const storePath = path.join(tmpDir, 'telegram-fb-links.json');
  try {
    const calls = [];
    const mockFetch = async (url) => {
      calls.push(url);
      if (url.includes('/getMe')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, result: { id: 999, username: 'MyTestReelBot', first_name: 'Reel Bot' } })
        };
      }
      if (url.includes('/getUpdates')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            result: [
              {
                update_id: 100,
                message: {
                  message_id: 1,
                  date: 1733920100,
                  chat: { id: 7223190114 },
                  text: 'Funny clip https://www.facebook.com/reel/111111/'
                }
              },
              {
                update_id: 101,
                message: {
                  message_id: 2,
                  date: 1733920200,
                  chat: { id: 999999999 }, // different chat -> should be ignored
                  text: 'https://www.facebook.com/reel/222222/'
                }
              },
              {
                update_id: 102,
                message: {
                  message_id: 3,
                  date: 1733920300,
                  chat: { id: 7223190114 },
                  caption: 'Forwarded reel https://fb.watch/xyz123/'
                }
              }
            ]
          })
        };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const synced = await syncTelegramLinks({
      storePath,
      fetchImpl: mockFetch,
      botToken: '123:TESTTOKEN',
      chatId: '7223190114'
    });

    assert.equal(synced.addedCount, 2);
    assert.equal(synced.botInfo.username, 'MyTestReelBot');
    assert.equal(synced.links.length, 2);
    assert.equal(synced.links[0].url, 'https://fb.watch/xyz123/');
    assert.equal(synced.links[1].url, 'https://www.facebook.com/reel/111111/');

    // Mark first link downloaded
    const marked = markTelegramLinkDownloaded({
      id: synced.links[0].id,
      filename: 'Funny_Reel.mp4',
      storePath
    });
    assert.equal(marked.updated, true);
    assert.equal(marked.link.downloadedFile, 'Funny_Reel.mp4');

    // Clear downloaded should leave 1 link
    const cleared = clearDownloadedTelegramLinks({ storePath });
    assert.equal(cleared.removed, 1);
    assert.equal(cleared.links.length, 1);

    // Delete remaining link
    const del = deleteTelegramLink(cleared.links[0].id, { storePath });
    assert.equal(del.deleted, true);
    assert.equal(getTelegramLinksState({ storePath, botToken: '123:TESTTOKEN', chatId: '7223190114' }).links.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
