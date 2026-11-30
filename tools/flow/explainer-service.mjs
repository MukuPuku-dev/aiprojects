import fs from 'node:fs';
import path from 'node:path';
import { loadWorkspaceCharacters } from './flow-characters.mjs';

export const GEMINI_TEXT_URL = 'https://mukeshpokharel-testing.hf.space/gemini';
export const GEMINI_TTS_URL = 'https://mukeshpokharel-testing.hf.space/geminitts';
export const GEMINI_TRANSCRIBE_URL = 'https://mukeshpokharel-testing.hf.space/transcribe';

const PROJECT_ID = /^[a-z0-9-]+$/;
const VALID_CARD_TYPES = new Set(['whiteboard-prop', 'split-compare', 'red-x', 'map-diagram', 'flat-scene']);

/** Parses sample rate from mimeType like "audio/pcm;rate=24000", defaulting to 24000 Hz. */
export function parseSampleRate(mimeType = '') {
  const m = String(mimeType).match(/rate=(\d+)/i);
  const rate = m ? Number(m[1]) : 24000;
  return Number.isFinite(rate) && rate >= 8000 && rate <= 192000 ? rate : 24000;
}

/** Wraps raw linear PCM (16-bit signed LE) bytes in a standard 44-byte RIFF/WAVE header. */
export function pcmToWav(pcmBuffer, sampleRate = 24000, channels = 1, bitDepth = 16) {
  const buf = Buffer.isBuffer(pcmBuffer) ? pcmBuffer : Buffer.from(pcmBuffer);
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
    return buf;
  }
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * (bitDepth / 8);
  const blockAlign = channels * (bitDepth / 8);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + buf.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write('data', 36);
  header.writeUInt32LE(buf.length, 40);
  return Buffer.concat([header, buf]);
}

/** Reads approximate playback duration in seconds from a RIFF/WAVE buffer. */
export function wavDurationSeconds(wavBuffer) {
  if (!Buffer.isBuffer(wavBuffer) || wavBuffer.length < 44) return 0;
  if (wavBuffer.subarray(0, 4).toString('ascii') === 'RIFF' && wavBuffer.subarray(8, 12).toString('ascii') === 'WAVE') {
    let offset = 12;
    let byteRate = 0;
    let dataSize = 0;
    while (offset + 8 <= wavBuffer.length) {
      const id = wavBuffer.subarray(offset, offset + 4).toString('ascii');
      const size = wavBuffer.readUInt32LE(offset + 4);
      if (id === 'fmt ' && offset + 20 <= wavBuffer.length) {
        byteRate = wavBuffer.readUInt32LE(offset + 16);
      } else if (id === 'data') {
        dataSize = Math.min(size, Math.max(0, wavBuffer.length - (offset + 8)));
        break;
      }
      offset += 8 + size + (size & 1);
    }
    if (byteRate > 0 && dataSize > 0) {
      return Math.round((dataSize / byteRate) * 1000) / 1000;
    }
  }
  const byteRate = wavBuffer.readUInt32LE(28);
  if (!byteRate) return 0;
  const dataSize = wavBuffer.readUInt32LE(40) || Math.max(0, wavBuffer.length - 44);
  return Math.round((dataSize / byteRate) * 1000) / 1000;
}

function writeAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, filePath);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function validateId(value, label = 'identifier') {
  if (typeof value !== 'string' || !PROJECT_ID.test(value)) {
    throw new Error(`Invalid ${label}.`);
  }
  return value;
}

function sanitizeSlug(raw, fallback = 'custom-episode') {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function roundSec(val) {
  return Math.round(Math.max(0, Number(val) || 0) * 1000) / 1000;
}

function stripEmotionTags(text) {
  return String(text || '').replace(/\[[^\]]+\]/g, ' ').replace(/\s+/g, ' ').trim();
}

export const EMOTION_PRESETS = {
  'space-doc': 'like a resonant, articulate science documentary narrator with clear full voice, steady engaging pace, and grounded cosmic awe, never whispering',
  'science-explainer': 'clearly, thoughtfully, and engagingly like a science explainer narrator',
  'cosmic-wonder': 'with warm, resonant cosmic wonder and crisp, natural documentary pacing',
  'deep-mystery': 'with intriguing, clear, resonant suspense and steady documentary pacing, full natural voice',
  'nature-doc': 'calmly, warmly, and observantly like a classic nature documentary',
  documentary: 'curious and conversational',
  romantic: 'warmly and tenderly',
  dramatic: 'dramatic and expressive'
};

/**
 * Formats a block's beats with Gemini TTS inline emotion/delivery tags (e.g. [warmly], [whispering])
 * so the narrator expresses natural emotion while keeping beat texts clean.
 */
export function buildExpressiveBlockPrompt(beats = [], emotionMode = 'auto') {
  const list = Array.isArray(beats) ? beats : [];
  if (!list.length) return '';
  if (emotionMode === 'none') {
    return list.map(b => stripEmotionTags(b?.narration || '')).filter(Boolean).join(' ');
  }
  const presetTag = EMOTION_PRESETS[emotionMode] || '';
  let lastTag = '';
  return list
    .map((b, i) => {
      const narr = String(b?.narration || '').trim();
      if (!narr) return '';
      const explicit = String(b?.emotion || '').trim().replace(/^\[|\]$/g, '');
      const tag = emotionMode === 'auto'
        ? (explicit || (i === 0 ? 'warmly and expressively' : ''))
        : (presetTag ? (i === 0 ? presetTag : '') : (i === 0 ? (explicit || 'expressively and naturally') : explicit));
      if (tag && tag !== lastTag) {
        lastTag = tag;
        return `[${tag}] ${narr}`;
      }
      return narr;
    })
    .filter(Boolean)
    .join(' ');
}

/**
 * Aligns rapid visual beats (1.5-2.5s clauses) against word-level timestamps from /geminitts
 * so voiceover plays continuously across the block while beat images snap at exact clause boundaries.
 */
export function alignBeatsToTimestamps(beats, timestamps = [], totalDuration = 0) {
  const list = Array.isArray(beats) ? beats : [];
  if (list.length === 0) return [];

  const counts = list.map(b => {
    const words = stripEmotionTags(b?.narration || '').split(/\s+/).filter(Boolean);
    return Math.max(1, words.length);
  });
  const totalWords = counts.reduce((sum, n) => sum + n, 0);
  const ts = [];
  let inBracket = false;
  for (const t of (Array.isArray(timestamps) ? timestamps : [])) {
    if (!t) continue;
    const txt = String(t.word ?? t.expected ?? '').trim();
    if (!txt) continue;
    if (inBracket) {
      if (txt.includes(']')) inBracket = false;
      continue;
    }
    if (txt.startsWith('[')) {
      if (!txt.includes(']')) inBracket = true;
      continue;
    }
    if (txt.endsWith(']') || /^\[.*\]$/.test(txt)) continue;
    if (t.start === null || t.start === undefined || t.end === null || t.end === undefined) continue;
    if (!Number.isFinite(Number(t.start)) || !Number.isFinite(Number(t.end))) continue;
    ts.push(t);
  }
  const lastTsEnd = ts.length ? Number(ts[ts.length - 1].end) : 0;
  const dur = Math.max(Number(totalDuration) || 0, lastTsEnd);

  // If word timestamps match well enough (>= 60% of expected word count), align directly on word slots.
  const canUseWords = ts.length >= Math.max(list.length, Math.floor(totalWords * 0.6));
  const timings = [];

  if (canUseWords) {
    let cursor = 0;
    for (let i = 0; i < list.length; i++) {
      const remainingBeats = list.length - i - 1;
      const remainingTotalWords = counts.slice(i).reduce((a, b) => a + b, 0);
      const remainingTs = Math.max(0, ts.length - cursor);
      let take = i === list.length - 1
        ? remainingTs
        : Math.max(1, Math.round((counts[i] / Math.max(1, remainingTotalWords)) * remainingTs));
      take = Math.min(take, Math.max(1, remainingTs - remainingBeats));

      const slice = ts.slice(cursor, cursor + take);
      cursor += slice.length;

      const startSec = i === 0
        ? 0
        : timings[i - 1].endSec;
      let endSec;
      if (i === list.length - 1) {
        endSec = Math.max(startSec + 0.25, dur || (slice[slice.length - 1]?.end ?? startSec + 2));
      } else if (slice.length > 0 && ts[cursor]) {
        // Split right in the pause midpoint between the last word of this beat and first word of next beat.
        const aEnd = Number(slice[slice.length - 1].end);
        const bStart = Number(ts[cursor].start);
        endSec = Math.max(startSec + 0.25, (aEnd + Math.max(aEnd, bStart)) / 2);
      } else {
        endSec = startSec + ((dur || totalWords * 0.4) * (counts[i] / Math.max(1, totalWords)));
      }

      timings.push({
        beat: Number(list[i]?.beat || i + 1),
        startSec: roundSec(startSec),
        endSec: roundSec(endSec),
        durationSec: roundSec(Math.max(0.25, endSec - startSec))
      });
    }
    return timings;
  }

  // Fallback proportional word-count weighting across continuous block duration.
  const fallbackTotal = dur > 0 ? dur : Math.max(list.length * 2, totalWords * 0.42);
  let tCursor = 0;
  for (let i = 0; i < list.length; i++) {
    const startSec = i === 0 ? 0 : timings[i - 1].endSec;
    const share = (counts[i] / Math.max(1, totalWords)) * fallbackTotal;
    const endSec = i === list.length - 1 ? fallbackTotal : startSec + share;
    tCursor = endSec;
    timings.push({
      beat: Number(list[i]?.beat || i + 1),
      startSec: roundSec(startSec),
      endSec: roundSec(Math.max(startSec + 0.25, tCursor)),
      durationSec: roundSec(Math.max(0.25, endSec - startSec))
    });
  }
  return timings;
}

/** Calls the configured Gemini text endpoint to generate structured English episodes/scripts. */
export async function callGeminiText(prompt, fetchImpl = fetch) {
  if (typeof prompt !== 'string' || prompt.trim().length < 10) {
    throw new Error('Story prompt is too short.');
  }
  const response = await fetchImpl(GEMINI_TEXT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: prompt.trim() }),
    signal: AbortSignal.timeout(120000)
  });
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(`Gemini returned invalid JSON (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    throw new Error(typeof body?.detail === 'string' ? body.detail : `Gemini failed (HTTP ${response.status}).`);
  }
  if (typeof body?.text !== 'string' || !body.text.trim()) {
    throw new Error('Gemini returned empty text.');
  }
  return body.text.trim();
}

function normalizeSpeakers(speakers) {
  if (!Array.isArray(speakers)) return null;
  const clean = speakers
    .filter(s => s && typeof s.speaker === 'string' && s.speaker.trim())
    .map(s => ({
      speaker: s.speaker.trim(),
      voice: (typeof s.voice === 'string' && s.voice.trim()) ? s.voice.trim() : 'Kore'
    }));
  return clean.length >= 2 ? clean : null;
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSpeakerLabelRegex(speakers) {
  const names = (speakers || []).map(s => escapeRegExp(s.speaker)).filter(Boolean);
  if (!names.length) return null;
  return new RegExp(`^\\s*(?:${names.join('|')})\\s*:\\s*`, 'i');
}

export function buildConversationalBlockPrompt(beats = [], speakers = [], emotionMode = 'auto') {
  const cleanSpeakers = normalizeSpeakers(speakers);
  if (!cleanSpeakers) return buildExpressiveBlockPrompt(beats, emotionMode);
  const labelRe = buildSpeakerLabelRegex(cleanSpeakers);
  const lines = [];
  for (let i = 0; i < beats.length; i++) {
    const raw = String(beats[i]?.narration || '').trim();
    if (!raw) continue;
    if (labelRe && labelRe.test(raw)) {
      lines.push(raw);
    } else {
      const sp = cleanSpeakers[i % cleanSpeakers.length].speaker;
      lines.push(`${sp}: ${raw}`);
    }
  }
  return lines.join('\n');
}

function stripSpeakerLabelsForAlignment(beats = [], speakers = null) {
  const labelRe = buildSpeakerLabelRegex(speakers);
  if (!labelRe) return beats;
  return beats.map(b => ({
    ...b,
    narration: String(b?.narration || '')
      .split(/\r?\n/)
      .map(line => line.replace(labelRe, '').trim())
      .filter(Boolean)
      .join(' ')
  }));
}

async function fetchTtsAudio({ prompt, voice = 'Kore', timestamps = true, language = 'en', speakers = null, fetchImpl = fetch }) {
  if (typeof prompt !== 'string' || !prompt.trim()) {
    throw new Error('Narration text (prompt) is required.');
  }
  const cleanSpeakers = normalizeSpeakers(speakers);
  const selectedVoice = cleanSpeakers
    ? cleanSpeakers.map(s => `${s.speaker}:${s.voice}`).join(' + ')
    : (typeof voice === 'string' && voice.trim() ? voice.trim() : 'Kore');
  const payload = {
    prompt: prompt.trim(),
    voice: typeof voice === 'string' && voice.trim() ? voice.trim() : 'Kore',
    timestamps: Boolean(timestamps),
    language: typeof language === 'string' && language.trim() ? language.trim() : 'en',
    ...(cleanSpeakers ? { speakers: cleanSpeakers } : {})
  };

  const response = await fetchImpl(GEMINI_TTS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(180000)
  });

  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(`Gemini TTS returned invalid JSON (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    throw new Error(typeof body?.detail === 'string' ? body.detail : `Gemini TTS failed (HTTP ${response.status}).`);
  }
  if (typeof body?.audioBase64 !== 'string' || !body.audioBase64) {
    throw new Error('Gemini TTS did not return audioBase64.');
  }

  const rawBytes = Buffer.from(body.audioBase64, 'base64');
  const sampleRate = parseSampleRate(body.mimeType || 'audio/pcm;rate=24000');
  const wavBytes = pcmToWav(rawBytes, sampleRate);
  const duration = wavDurationSeconds(wavBytes);
  const wordTimestamps = Array.isArray(body.timestamps) ? body.timestamps : [];

  return {
    selectedVoice,
    language: payload.language,
    prompt: payload.prompt,
    wavBytes,
    duration,
    wordTimestamps
  };
}

/** Legacy per-scene TTS saver (preserved for compatibility). */
export async function generateAndSaveTts({
  root,
  project = 'ink-explainer',
  scene,
  prompt,
  voice = 'Kore',
  timestamps = true,
  language = 'en',
  speakers = null,
  fetchImpl = fetch
}) {
  const proj = validateId(project, 'project identifier');
  const sceneNum = Number(scene);
  if (!Number.isInteger(sceneNum) || sceneNum < 1 || sceneNum > 365) {
    throw new Error('scene must be an integer from 1 to 365.');
  }

  const tts = await fetchTtsAudio({ prompt, voice, timestamps, language, speakers, fetchImpl });
  const audioDir = path.join(root, 'projects', proj, 'audio');
  const num = pad2(sceneNum);
  const wavFile = path.join(audioDir, `scene-${num}.wav`);
  const metaFile = path.join(audioDir, `scene-${num}.json`);

  writeAtomic(wavFile, tts.wavBytes);
  const meta = {
    scene: sceneNum,
    voice: tts.selectedVoice,
    language: tts.language,
    mimeType: 'audio/wav',
    duration: tts.duration,
    timestamps: tts.wordTimestamps,
    prompt: tts.prompt,
    updatedAt: new Date().toISOString()
  };
  writeAtomic(metaFile, JSON.stringify(meta, null, 2));

  return {
    ok: true,
    scene: sceneNum,
    audioUrl: `/projects/${proj}/audio/scene-${num}.wav`,
    duration: tts.duration,
    timestamps: tts.wordTimestamps,
    voice: tts.selectedVoice
  };
}

/** Synthesizes continuous voiceover for a narration block and aligns all its 1.5-2.5s visual beats. */
export async function generateAndSaveBlockTts({
  root,
  project = 'ink-explainer',
  episodeId = 'ancient-humans-day',
  blockId,
  beats = [],
  prompt,
  voice = 'Kore',
  emotionMode = 'auto',
  language = 'en',
  speakers = null,
  fetchImpl = fetch
}) {
  const proj = validateId(project, 'project identifier');
  const epId = validateId(episodeId, 'episode identifier');
  const blkNum = Number(blockId);
  if (!Number.isInteger(blkNum) || blkNum < 1 || blkNum > 100) {
    throw new Error('blockId must be an integer from 1 to 100.');
  }
  const cleanSpeakers = normalizeSpeakers(speakers);
  const spokenText = (typeof prompt === 'string' && prompt.trim())
    ? prompt.trim()
    : (cleanSpeakers
      ? buildConversationalBlockPrompt(beats, cleanSpeakers, emotionMode)
      : buildExpressiveBlockPrompt(beats, emotionMode));

  const tts = await fetchTtsAudio({ prompt: spokenText, voice, timestamps: true, language, speakers: cleanSpeakers, fetchImpl });
  const alignBeats = stripSpeakerLabelsForAlignment(beats, cleanSpeakers);
  const beatTimings = alignBeatsToTimestamps(alignBeats, tts.wordTimestamps, tts.duration);

  const audioDir = path.join(root, 'projects', proj, 'episodes', epId, 'audio');
  const num = pad2(blkNum);
  const wavFile = path.join(audioDir, `block-${num}.wav`);
  const metaFile = path.join(audioDir, `block-${num}.json`);

  writeAtomic(wavFile, tts.wavBytes);
  const meta = {
    episodeId: epId,
    blockId: blkNum,
    voice: tts.selectedVoice,
    language: tts.language,
    mimeType: 'audio/wav',
    duration: tts.duration,
    timestamps: tts.wordTimestamps,
    beatTimings,
    prompt: tts.prompt,
    updatedAt: new Date().toISOString()
  };
  writeAtomic(metaFile, JSON.stringify(meta, null, 2));

  return {
    ok: true,
    episodeId: epId,
    blockId: blkNum,
    audioUrl: `/projects/${proj}/episodes/${epId}/audio/block-${num}.wav`,
    duration: tts.duration,
    timestamps: tts.wordTimestamps,
    beatTimings,
    voice: tts.selectedVoice
  };
}

/** Calls the testing service /transcribe endpoint to get exact word-level timestamps for any WAV audio. */
export async function transcribeAudioForTimestamps({
  wavBytes,
  text = '',
  language = 'en',
  duration = 0,
  fetchImpl = fetch
}) {
  const buf = Buffer.isBuffer(wavBytes) ? wavBytes : Buffer.from(wavBytes || []);
  if (buf.length < 44) return { timestamps: [], source: 'empty' };
  const langCode = String(language || 'en').trim().toLowerCase().startsWith('ne') ? 'ne-NP' : 'en-US';
  const payload = {
    audioBase64: buf.toString('base64'),
    mimeType: 'audio/wav',
    language: langCode,
    ...(text && String(text).trim() ? { text: stripEmotionTags(text) } : {}),
    ...(duration > 0 ? { duration } : {})
  };
  const resp = await fetchImpl(GEMINI_TRANSCRIBE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(body.detail || body.error || `Transcribe failed with HTTP ${resp.status}.`);
  }
  const ts = Array.isArray(body.timestamps) ? body.timestamps : [];
  return { timestamps: ts, heard: Array.isArray(body.heard) ? body.heard : [], source: 'transcribe' };
}

/** Saves a user-uploaded WAV file for a narration block and generates aligned beat/word timings (using /transcribe when available). */
export async function saveCustomBlockAudio({
  root,
  project = 'ink-explainer',
  episodeId = 'ancient-humans-day',
  blockId,
  wavBytes,
  beats = [],
  expectedText = '',
  sourceFileName = 'custom-audio.wav',
  language = 'en',
  transcribe = true,
  fetchImpl = fetch
}) {
  const proj = validateId(project, 'project identifier');
  const epId = validateId(episodeId, 'episode identifier');
  const blkNum = Number(blockId);
  if (!Number.isInteger(blkNum) || blkNum < 1 || blkNum > 100) {
    throw new Error('blockId must be an integer from 1 to 100.');
  }
  const buf = Buffer.isBuffer(wavBytes) ? wavBytes : Buffer.from(wavBytes || []);
  if (buf.length < 44) {
    throw new Error('Uploaded audio file is empty or invalid.');
  }
  const duration = wavDurationSeconds(buf);
  const cleanBeats = Array.isArray(beats) ? beats : [];
  const joinedBeatText = cleanBeats.map(b => stripEmotionTags(b?.narration || '')).filter(Boolean).join(' ');
  const alignText = String(expectedText || '').trim() || joinedBeatText;

  let wordTimestamps = [];
  let timestampsSource = 'estimated';
  let timestampsWarning = '';

  if (transcribe) {
    try {
      const tr = await transcribeAudioForTimestamps({
        wavBytes: buf,
        text: alignText,
        language,
        duration,
        fetchImpl
      });
      if (Array.isArray(tr.timestamps) && tr.timestamps.length > 0) {
        wordTimestamps = tr.timestamps;
        timestampsSource = 'transcribe';
      }
    } catch (err) {
      timestampsWarning = err?.message || 'Word transcription unavailable; used estimated timings.';
    }
  }

  const beatTimings = alignBeatsToTimestamps(cleanBeats, wordTimestamps, duration);

  // Fallback: if /transcribe returned no words or failed, distribute words proportionally across beats
  if (!wordTimestamps.length && cleanBeats.length) {
    cleanBeats.forEach((b, idx) => {
      const bt = beatTimings[idx];
      if (!bt) return;
      const words = stripEmotionTags(b?.narration || '').split(/\s+/).filter(Boolean);
      if (!words.length) return;
      const span = Math.max(0.05, Number(bt.endSec) - Number(bt.startSec));
      const step = span / words.length;
      words.forEach((w, wi) => {
        const st = roundSec(Number(bt.startSec) + wi * step);
        const en = roundSec(wi === words.length - 1 ? Number(bt.endSec) : Number(bt.startSec) + (wi + 1) * step);
        wordTimestamps.push({ word: w, start: st, end: Math.max(st, en), status: 'estimated' });
      });
    });
  }

  const audioDir = path.join(root, 'projects', proj, 'episodes', epId, 'audio');
  const num = pad2(blkNum);
  const wavFile = path.join(audioDir, `block-${num}.wav`);
  const metaFile = path.join(audioDir, `block-${num}.json`);

  writeAtomic(wavFile, buf);
  const meta = {
    episodeId: epId,
    blockId: blkNum,
    voice: 'custom-upload',
    customSource: String(sourceFileName || 'custom-audio.wav').slice(0, 120),
    language: typeof language === 'string' && language.trim() ? language.trim() : 'en',
    mimeType: 'audio/wav',
    duration,
    timestamps: wordTimestamps,
    timestampsSource,
    beatTimings,
    updatedAt: new Date().toISOString()
  };
  writeAtomic(metaFile, JSON.stringify(meta, null, 2));

  return {
    ok: true,
    episodeId: epId,
    blockId: blkNum,
    audioUrl: `/projects/${proj}/episodes/${epId}/audio/block-${num}.wav`,
    duration,
    timestamps: wordTimestamps,
    timestampsSource,
    ...(timestampsWarning ? { timestampsWarning } : {}),
    beatTimings,
    voice: 'custom-upload'
  };
}

/** Slices a 16-bit PCM WAV buffer cleanly between startSec and endSec. */
export function sliceWavPcm16(wavBuffer, startSec, endSec) {
  const buf = Buffer.isBuffer(wavBuffer) ? wavBuffer : Buffer.from(wavBuffer || []);
  if (buf.length < 44) return buf;
  const channels = buf.readUInt16LE(22) || 1;
  const sampleRate = buf.readUInt32LE(24) || 24000;
  const bitsPerSample = buf.readUInt16LE(34) || 16;
  const bytesPerFrame = channels * (bitsPerSample / 8);
  const dataOffset = 44;
  const dataLen = Math.max(0, buf.length - dataOffset);
  const totalFrames = Math.floor(dataLen / bytesPerFrame);
  const sFrame = Math.max(0, Math.min(totalFrames, Math.floor((Number(startSec) || 0) * sampleRate)));
  const eFrame = Math.max(sFrame + 1, Math.min(totalFrames, Math.ceil((Number(endSec) || 0) * sampleRate)));
  const pcmSlice = buf.subarray(dataOffset + sFrame * bytesPerFrame, dataOffset + eFrame * bytesPerFrame);
  return pcmToWav(pcmSlice, sampleRate, channels, bitsPerSample);
}

/**
 * Generates voiceover for multiple consecutive blocks in ONE Gemini TTS call,
 * aligns word-level timestamps across all beats, and slices the returned WAV
 * cleanly into individual block-XX.wav and block-XX.json files.
 */
export async function generateAndSaveMultiBlockTts({
  root,
  project = 'ink-explainer',
  episodeId = 'ancient-humans-day',
  blocks = [],
  voice = 'Kore',
  emotionMode = 'auto',
  language = 'en',
  speakers = null,
  fetchImpl = fetch
}) {
  const proj = validateId(project, 'project identifier');
  const epId = validateId(episodeId, 'episode identifier');
  const cleanSpeakers = normalizeSpeakers(speakers);
  const cleanBlocks = (Array.isArray(blocks) ? blocks : []).filter(b => b && Number.isInteger(Number(b.blockId)) && Array.isArray(b.beats) && b.beats.length > 0);
  if (!cleanBlocks.length) throw new Error('blocks array with beats is required.');
  if (cleanBlocks.length === 1) {
    const one = await generateAndSaveBlockTts({
      root, project: proj, episodeId: epId,
      blockId: cleanBlocks[0].blockId, beats: cleanBlocks[0].beats,
      voice, emotionMode, language, speakers: cleanSpeakers, fetchImpl
    });
    return { ok: true, blocks: [one] };
  }

  const combinedBeats = [];
  const ranges = [];
  for (const blk of cleanBlocks) {
    const startIdx = combinedBeats.length;
    for (const b of blk.beats) combinedBeats.push(b);
    ranges.push({ blockId: Number(blk.blockId), beats: blk.beats, startIdx, endIdx: combinedBeats.length });
  }

  const spokenText = cleanSpeakers
    ? buildConversationalBlockPrompt(combinedBeats, cleanSpeakers, emotionMode)
    : buildExpressiveBlockPrompt(combinedBeats, emotionMode);
  const tts = await fetchTtsAudio({ prompt: spokenText, voice, timestamps: true, language, speakers: cleanSpeakers, fetchImpl });
  const allTimings = alignBeatsToTimestamps(
    stripSpeakerLabelsForAlignment(combinedBeats, cleanSpeakers),
    tts.wordTimestamps,
    tts.duration
  );
  const audioDir = path.join(root, 'projects', proj, 'episodes', epId, 'audio');
  const results = [];

  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    const sliceTimings = allTimings.slice(r.startIdx, r.endIdx);
    const blkStart = i === 0 ? 0 : (sliceTimings[0]?.startSec ?? 0);
    const blkEnd = i === ranges.length - 1 ? tts.duration : (sliceTimings[sliceTimings.length - 1]?.endSec ?? tts.duration);
    const blkWav = sliceWavPcm16(tts.wavBytes, blkStart, blkEnd);
    const blkDur = wavDurationSeconds(blkWav) || Math.max(0.2, blkEnd - blkStart);

    const blkTimestamps = (tts.wordTimestamps || [])
      .filter(ts => ts && ts.start != null && ts.end != null && Number(ts.end) >= blkStart - 0.04 && Number(ts.start) <= blkEnd + 0.04)
      .map(ts => ({
        ...ts,
        start: Math.round(Math.max(0, Math.min(blkDur, Number(ts.start) - blkStart)) * 1000) / 1000,
        end: Math.round(Math.max(0, Math.min(blkDur, Number(ts.end) - blkStart)) * 1000) / 1000
      }));

    const blkBeatTimings = sliceTimings.map((bt, idx) => {
      const s = idx === 0 ? 0 : Math.max(0, Math.min(blkDur, bt.startSec - blkStart));
      const e = idx === sliceTimings.length - 1 ? blkDur : Math.max(s + 0.05, Math.min(blkDur, bt.endSec - blkStart));
      return {
        ...bt,
        startSec: Math.round(s * 100) / 100,
        endSec: Math.round(e * 100) / 100,
        durationSec: Math.round((e - s) * 100) / 100
      };
    });

    const num = pad2(r.blockId);
    const wavFile = path.join(audioDir, `block-${num}.wav`);
    const metaFile = path.join(audioDir, `block-${num}.json`);
    writeAtomic(wavFile, blkWav);
    const meta = {
      episodeId: epId,
      blockId: r.blockId,
      voice: tts.selectedVoice,
      language: tts.language,
      mimeType: 'audio/wav',
      duration: blkDur,
      timestamps: blkTimestamps,
      beatTimings: blkBeatTimings,
      prompt: buildExpressiveBlockPrompt(r.beats, emotionMode),
      updatedAt: new Date().toISOString()
    };
    writeAtomic(metaFile, JSON.stringify(meta, null, 2));
    results.push({
      ok: true,
      episodeId: epId,
      blockId: r.blockId,
      audioUrl: `/projects/${proj}/episodes/${epId}/audio/block-${num}.wav`,
      duration: blkDur,
      timestamps: blkTimestamps,
      beatTimings: blkBeatTimings,
      voice: tts.selectedVoice
    });
  }

  return { ok: true, blocks: results };
}

/** Saves or deletes a rapid-beat episode under projects/<project>/episodes/<episodeId>/episode.json. */
export function saveEpisode(root, project = 'ink-explainer', episode) {
  const proj = validateId(project, 'project identifier');
  if (episode?.delete && episode?.id) {
    const epId = validateId(episode.id, 'episode identifier');
    const dir = path.join(root, 'projects', proj, 'episodes', epId);
    if (epId !== 'ancient-humans-day' && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    return null;
  }
  if (!episode || typeof episode !== 'object' || !Array.isArray(episode.blocks) || episode.blocks.length === 0) {
    throw new Error('Episode must contain a non-empty blocks array.');
  }

  const epId = sanitizeSlug(episode.id || episode.title);
  let globalBeat = 0;
  const cleanBlocks = episode.blocks.map((blk, bIdx) => {
    const bId = bIdx + 1;
    const rawBeats = Array.isArray(blk?.beats) ? blk.beats : [];
    const beats = rawBeats.map(b => {
      globalBeat += 1;
      const cardType = VALID_CARD_TYPES.has(b?.cardType) ? b.cardType : 'flat-scene';
      return {
        beat: globalBeat,
        cardType,
        label: String(b?.label || '').trim(),
        emotion: String(b?.emotion || '').trim(),
        characters: Array.isArray(b?.characters) ? b.characters.map(c => String(c || '').trim().toUpperCase()).filter(Boolean) : [],
        narration: String(b?.narration || '').trim(),
        visual: String(b?.visual || '').trim(),
        dynamic: Boolean(b?.dynamic),
        motionPrompt: String(b?.motionPrompt || '').trim()
      };
    });
    return {
      blockId: bId,
      title: String(blk?.title || `Block ${bId}`).trim(),
      beats
    };
  });

  if (globalBeat === 0) {
    throw new Error('Episode must contain at least one beat.');
  }

  const clean = {
    id: epId,
    title: String(episode.title || 'Untitled Explainer Episode').trim(),
    subtitle: String(episode.subtitle || 'Rapid-Beat Explainer').trim(),
    hook: String(episode.hook || '').trim(),
    niche: String(episode.niche || 'History & Human Curiosity').trim(),
    language: String(episode.language || 'en').trim() === 'ne' ? 'ne' : 'en',
    characters: Array.isArray(episode.characters)
      ? episode.characters
          .filter(c => c && (c.code || c.name))
          .map(c => ({
            code: String(c.code || c.name).trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '_'),
            name: String(c.name || c.code).trim(),
            role: String(c.role || '').trim(),
            refPrompt: String(c.refPrompt || '').trim()
          }))
      : [],
    blocks: cleanBlocks,
    updatedAt: new Date().toISOString()
  };

  const file = path.join(root, 'projects', proj, 'episodes', epId, 'episode.json');
  writeAtomic(file, JSON.stringify(clean, null, 2));
  return clean;
}

/** Loads an episode JSON if saved on disk. */
export function loadEpisode(root, project = 'ink-explainer', episodeId = 'ancient-humans-day') {
  const proj = validateId(project, 'project identifier');
  const epId = validateId(episodeId, 'episode identifier');
  const file = path.join(root, 'projects', proj, 'episodes', epId, 'episode.json');
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && Array.isArray(parsed.blocks) ? parsed : null;
  } catch {
    return null;
  }
}

/** Lists available saved episodes under projects/<project>/episodes/. */
export function listEpisodes(root, project = 'ink-explainer') {
  const proj = validateId(project, 'project identifier');
  const episodesDir = path.join(root, 'projects', proj, 'episodes');
  const items = [];
  let hasDefault = false;

  if (fs.existsSync(episodesDir)) {
    for (const entry of fs.readdirSync(episodesDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !PROJECT_ID.test(entry.name)) continue;
      const ep = loadEpisode(root, proj, entry.name);
      if (!ep) continue;
      if (ep.id === 'ancient-humans-day') hasDefault = true;
      const totalBeats = ep.blocks.reduce((n, b) => n + (Array.isArray(b.beats) ? b.beats.length : 0), 0);
      items.push({
        id: ep.id,
        title: ep.title,
        subtitle: ep.subtitle || '',
        totalBlocks: ep.blocks.length,
        totalBeats,
        updatedAt: ep.updatedAt || '',
        isDefault: ep.id === 'ancient-humans-day'
      });
    }
  }

  if (!hasDefault) {
    items.unshift({
      id: 'ancient-humans-day',
      title: 'What Did Ancient Humans Actually Do All Day?',
      subtitle: '32 Rapid Visual Beats · Built-in Default Episode',
      totalBlocks: 4,
      totalBeats: 32,
      updatedAt: '',
      isDefault: true
    });
  }
  return items;
}

/** Saves or resets custom-story.json (legacy single-story API preserved). */
export function saveCustomStory(root, project = 'ink-explainer', story) {
  const proj = validateId(project, 'project identifier');
  const file = path.join(root, 'projects', proj, 'custom-story.json');
  if (!story || story.reset) {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    return null;
  }
  if (typeof story !== 'object' || !Array.isArray(story.scenes) || story.scenes.length === 0) {
    throw new Error('Story must contain a non-empty scenes array.');
  }
  const clean = {
    title: String(story.title || 'Untitled Explainer').trim(),
    subtitle: String(story.subtitle || 'English Narrated Illustrated Story').trim(),
    hook: String(story.hook || '').trim(),
    niche: String(story.niche || 'History & Human Curiosity').trim(),
    scenes: story.scenes.map((s, idx) => ({
      scene: idx + 1,
      chapter: String(s.chapter || `Part ${idx + 1}`).trim(),
      title: String(s.title || `Scene ${idx + 1}`).trim(),
      narration: String(s.narration || '').trim(),
      visual: String(s.visual || '').trim(),
      kenBurns: ['zoom-in', 'zoom-out', 'pan-left', 'pan-right'].includes(s.kenBurns) ? s.kenBurns : 'zoom-in'
    })),
    updatedAt: new Date().toISOString()
  };
  writeAtomic(file, JSON.stringify(clean, null, 2));
  return clean;
}

/** Loads custom-story.json if present. */
export function loadCustomStory(root, project = 'ink-explainer') {
  const proj = validateId(project, 'project identifier');
  const file = path.join(root, 'projects', proj, 'custom-story.json');
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && Array.isArray(parsed.scenes) ? parsed : null;
  } catch {
    return null;
  }
}

/** Deletes a single generated beat image from disk so batch generation will regenerate only missing beats. */
export function deleteBeatImage(root, project = 'ink-explainer', episodeId = 'ancient-humans-day', beatNum) {
  const proj = validateId(project, 'project identifier');
  const epId = validateId(episodeId, 'episode identifier');
  const num = Number(beatNum);
  if (!Number.isInteger(num) || num < 1 || num > 365) {
    throw new Error('beat must be an integer from 1 to 365.');
  }
  const dir = path.join(root, 'projects', proj, 'episodes', epId, 'images');
  const stem = `beat-${pad2(num)}`;
  let deleted = false;
  for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
    const file = path.join(dir, `${stem}${ext}`);
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
      deleted = true;
    }
  }
  return { ok: true, deleted, beat: num };
}

/** Deletes a generated Flow Frames transition video starting at fromBeat. */
export function deleteBeatTransition(root, project = 'ink-explainer', episodeId = 'ancient-humans-day', fromBeat) {
  const proj = validateId(project, 'project identifier');
  const epId = validateId(episodeId, 'episode identifier');
  const num = Number(fromBeat);
  if (!Number.isInteger(num) || num < 1 || num > 365) {
    throw new Error('fromBeat must be an integer from 1 to 365.');
  }
  const dir = path.join(root, 'projects', proj, 'episodes', epId, 'transitions');
  const prefix = `pair-${pad2(num)}-`;
  let deleted = false;
  if (fs.existsSync(dir)) {
    for (const entry of fs.readdirSync(dir)) {
      if (entry.toLowerCase().startsWith(prefix)) {
        fs.unlinkSync(path.join(dir, entry));
        deleted = true;
      }
    }
  }
  return { ok: true, deleted, fromBeat: num };
}

/**
 * Shifts beat-XX.* images and pair-XX-YY.* transition clips on disk by `delta`
 * (e.g. +2 when prepending 2 hook beats, -2 when removing them) so existing images stay aligned.
 */
export function shiftEpisodeBeatAssets(root, project = 'ink-explainer', episodeId = 'ancient-humans-day', delta = 2) {
  const proj = validateId(project, 'project identifier');
  const epId = validateId(episodeId, 'episode identifier');
  const shift = Number(delta);
  if (!Number.isInteger(shift) || shift === 0 || Math.abs(shift) > 20) {
    throw new Error('delta must be a non-zero integer between -20 and 20.');
  }
  const imgDir = path.join(root, 'projects', proj, 'episodes', epId, 'images');
  const transDir = path.join(root, 'projects', proj, 'episodes', epId, 'transitions');

  if (fs.existsSync(imgDir)) {
    const entries = fs.readdirSync(imgDir)
      .map(name => {
        const m = name.match(/^beat-(\d+)(\.(?:png|jpe?g|webp))$/i);
        return m ? { name, num: Number(m[1]), ext: m[2].toLowerCase() } : null;
      })
      .filter(Boolean)
      .sort((a, b) => (shift > 0 ? b.num - a.num : a.num - b.num));

    for (const it of entries) {
      const targetNum = it.num + shift;
      const oldPath = path.join(imgDir, it.name);
      if (targetNum < 1) {
        fs.unlinkSync(oldPath);
      } else {
        const newPath = path.join(imgDir, `beat-${pad2(targetNum)}${it.ext}`);
        fs.renameSync(oldPath, newPath);
      }
    }
  }

  if (fs.existsSync(transDir)) {
    const entries = fs.readdirSync(transDir)
      .map(name => {
        const m = name.match(/^pair-(\d+)-(\d+)(\.(?:mp4|webm))$/i);
        return m ? { name, from: Number(m[1]), to: Number(m[2]), ext: m[3].toLowerCase() } : null;
      })
      .filter(Boolean)
      .sort((a, b) => (shift > 0 ? b.from - a.from : a.from - b.from));

    for (const it of entries) {
      const targetFrom = it.from + shift;
      const targetTo = it.to + shift;
      const oldPath = path.join(transDir, it.name);
      if (targetFrom < 1) {
        fs.unlinkSync(oldPath);
      } else {
        const newPath = path.join(transDir, `pair-${pad2(targetFrom)}-${pad2(targetTo)}${it.ext}`);
        fs.renameSync(oldPath, newPath);
      }
    }
  }

  return { ok: true, shiftedBy: shift };
}

/** Saves a manually pasted/uploaded beat image to disk so it is used immediately and skipped by Batch Flow. */
export function saveBeatImage(root, project = 'ink-explainer', episodeId = 'ancient-humans-day', beatNum, imageBuffer, ext = '.png') {
  const proj = validateId(project, 'project identifier');
  const epId = validateId(episodeId, 'episode identifier');
  const num = Number(beatNum);
  if (!Number.isInteger(num) || num < 1 || num > 365) {
    throw new Error('beat must be an integer from 1 to 365.');
  }
  const buf = Buffer.isBuffer(imageBuffer) ? imageBuffer : Buffer.from(imageBuffer || []);
  if (!buf.length) throw new Error('Image file is empty.');
  const cleanExt = ['.png', '.jpg', '.jpeg', '.webp'].includes(String(ext || '').toLowerCase())
    ? String(ext).toLowerCase()
    : '.png';
  deleteBeatImage(root, proj, epId, num);
  const fileName = `beat-${pad2(num)}${cleanExt}`;
  const outPath = path.join(root, 'projects', proj, 'episodes', epId, 'images', fileName);
  writeAtomic(outPath, buf);
  return { ok: true, beat: num, url: `/projects/${proj}/episodes/${epId}/images/${fileName}` };
}

/** Builds a dedicated, concise Google Flow project name per Ink Explainer episode. */
export function episodeFlowProjectName(root, project = 'ink-explainer', episodeId = '', baseFlowProject = 'Ink Explainer') {
  const base = String(baseFlowProject || 'Ink Explainer').trim();
  const epId = typeof episodeId === 'string' ? episodeId.trim() : '';
  if (!epId) return base.slice(0, 48).trim();
  const ep = loadEpisode(root, project, epId);
  const rawTitle = ep?.title || (epId === 'ancient-humans-day' ? 'Ancient Humans All Day' : epId);
  const prefix = `${base} · `;
  const maxTitleLen = Math.max(8, 48 - prefix.length);
  const shortTitle = rawTitle.replace(/\s+/g, ' ').trim().slice(0, maxTitleLen).trim();
  return shortTitle ? `${prefix}${shortTitle}`.slice(0, 48).trim() : base.slice(0, 48).trim();
}

/** Lists local beat images, continuous block audio tracks, and episode metadata. */
export function listExplainerAssets(root, project = 'ink-explainer', episodeId = 'ancient-humans-day') {
  const proj = validateId(project, 'project identifier');
  const epId = validateId(episodeId || 'ancient-humans-day', 'episode identifier');
  const videosDir = path.join(root, 'projects', proj, 'videos');
  const audioDir = path.join(root, 'projects', proj, 'audio');
  const epImagesDir = path.join(root, 'projects', proj, 'episodes', epId, 'images');
  const epAudioDir = path.join(root, 'projects', proj, 'episodes', epId, 'audio');
  const epTransitionsDir = path.join(root, 'projects', proj, 'episodes', epId, 'transitions');

  const images = {};
  const audio = {};
  const beatImages = {};
  const beatTransitions = {};
  const blockAudio = {};

  if (fs.existsSync(videosDir)) {
    for (const entry of fs.readdirSync(videosDir)) {
      const m = entry.match(/^day-(\d+)\.(png|jpe?g|webp)$/i);
      if (m) {
        const idx = Number(m[1]);
        const stat = fs.statSync(path.join(videosDir, entry));
        images[idx] = { url: `/projects/${proj}/videos/${entry}?t=${Math.floor(stat.mtimeMs)}`, file: entry };
      }
    }
  }

  if (fs.existsSync(audioDir)) {
    for (const entry of fs.readdirSync(audioDir)) {
      const m = entry.match(/^scene-(\d+)\.wav$/i);
      if (!m) continue;
      const idx = Number(m[1]);
      const stat = fs.statSync(path.join(audioDir, entry));
      const metaPath = path.join(audioDir, `scene-${m[1]}.json`);
      let meta = {};
      if (fs.existsSync(metaPath)) {
        try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {}
      }
      audio[idx] = {
        url: `/projects/${proj}/audio/${entry}?t=${Math.floor(stat.mtimeMs)}`,
        duration: Number(meta.duration || 0),
        timestamps: Array.isArray(meta.timestamps) ? meta.timestamps : [],
        voice: meta.voice || 'Kore',
        prompt: meta.prompt || ''
      };
    }
  }

  if (fs.existsSync(epImagesDir)) {
    for (const entry of fs.readdirSync(epImagesDir)) {
      const m = entry.match(/^beat-(\d+)\.(png|jpe?g|webp)$/i);
      if (m) {
        const idx = Number(m[1]);
        const stat = fs.statSync(path.join(epImagesDir, entry));
        beatImages[idx] = { url: `/projects/${proj}/episodes/${epId}/images/${entry}?t=${Math.floor(stat.mtimeMs)}`, file: entry };
      }
    }
  }

  if (fs.existsSync(epAudioDir)) {
    for (const entry of fs.readdirSync(epAudioDir)) {
      const m = entry.match(/^block-(\d+)\.wav$/i);
      if (!m) continue;
      const blkId = Number(m[1]);
      const stat = fs.statSync(path.join(epAudioDir, entry));
      const metaPath = path.join(epAudioDir, `block-${m[1]}.json`);
      let meta = {};
      if (fs.existsSync(metaPath)) {
        try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {}
      }
      blockAudio[blkId] = {
        url: `/projects/${proj}/episodes/${epId}/audio/${entry}?t=${Math.floor(stat.mtimeMs)}`,
        duration: Number(meta.duration || 0),
        timestamps: Array.isArray(meta.timestamps) ? meta.timestamps : [],
        beatTimings: Array.isArray(meta.beatTimings) ? meta.beatTimings : [],
        voice: meta.voice || 'Kore',
        prompt: meta.prompt || ''
      };
    }
  }

  if (fs.existsSync(epTransitionsDir)) {
    for (const entry of fs.readdirSync(epTransitionsDir)) {
      const m = entry.match(/^pair-(\d+)-(\d+)\.(mp4|webm)$/i);
      if (m) {
        const fromBeat = Number(m[1]);
        const toBeat = Number(m[2]);
        const stat = fs.statSync(path.join(epTransitionsDir, entry));
        beatTransitions[fromBeat] = {
          fromBeat,
          toBeat,
          url: `/projects/${proj}/episodes/${epId}/transitions/${entry}?t=${Math.floor(stat.mtimeMs)}`,
          file: entry
        };
      }
    }
  }

  const charScope = `${proj}/episodes/${epId}`;
  const storedChars = loadWorkspaceCharacters(root, charScope);
  const episodeCharacters = {};
  for (const [code, entry] of Object.entries(storedChars)) {
    const fileName = entry.imageFile ? path.basename(entry.imageFile) : '';
    let imageUrl = '';
    if (fileName && fs.existsSync(entry.imageFile)) {
      const stat = fs.statSync(entry.imageFile);
      imageUrl = `/projects/${proj}/episodes/${epId}/characters/${fileName}?t=${Math.floor(stat.mtimeMs)}`;
    }
    episodeCharacters[code] = {
      code,
      name: entry.name || code,
      refPrompt: entry.refPrompt || '',
      imageUrl
    };
  }

  const epRootDir = path.join(root, 'projects', proj, 'episodes', epId);
  let exportedVideoUrl = '';
  let exportedVideoFile = '';
  if (fs.existsSync(epRootDir)) {
    const candidates = fs.readdirSync(epRootDir)
      .filter(f => /\.(mp4|webm)$/i.test(f))
      .map(f => {
        const st = fs.statSync(path.join(epRootDir, f));
        const isMp4 = /\.mp4$/i.test(f) ? 1 : 0;
        return { file: f, mtimeMs: st.mtimeMs, isMp4 };
      })
      .sort((a, b) => (b.mtimeMs - a.mtimeMs) || (b.isMp4 - a.isMp4));
    if (candidates.length) {
      exportedVideoFile = candidates[0].file;
      exportedVideoUrl = `/projects/${proj}/episodes/${epId}/${exportedVideoFile}?t=${Math.floor(candidates[0].mtimeMs)}`;
    }
  }

  return {
    ok: true,
    project: proj,
    activeEpisodeId: epId,
    flowProject: episodeFlowProjectName(root, proj, epId),
    exportedVideoUrl,
    exportedVideoFile,
    episodes: listEpisodes(root, proj),
    episode: loadEpisode(root, proj, epId),
    episodeCharacters,
    beatImages,
    beatTransitions,
    blockAudio,
    images,
    audio,
    story: loadCustomStory(root, proj)
  };
}
