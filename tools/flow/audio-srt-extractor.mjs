import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { findFfmpegBin, TRANSCRIBE_URL } from './purplestick-outro.mjs';
import { wavDurationSeconds } from './explainer-service.mjs';

export function extractionsRootDir(root) {
  return path.join(root, 'projects', 'video-studio', 'extractions');
}

function sanitizeSlug(raw, fallback = 'video') {
  const base = path.basename(String(raw || ''), path.extname(String(raw || '')));
  const cleaned = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 54);
  return cleaned || fallback;
}

function runBin(bin, args, { timeoutMs = 600000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    let stderr = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      reject(new Error(`${path.basename(bin)} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    child.stderr.on('data', d => {
      stderr += d.toString();
      if (stderr.length > 16000) stderr = stderr.slice(-16000);
    });
    child.on('error', err => { clearTimeout(timer); reject(err); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve({ stderr });
      else reject(new Error(`${path.basename(bin)} exited ${code}: ${stderr.slice(-600)}`));
    });
  });
}

export function fmtSrtTime(sec) {
  const ms = Math.round(Math.max(0, Number(sec) || 0) * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rem = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rem).padStart(3, '0')}`;
}

export function buildSrtFromWords(words = [], maxWords = 6) {
  const cap = Math.max(2, Math.min(14, Number(maxWords) || 6));
  const entries = [];
  let i = 0;
  while (i < words.length) {
    const chunk = [];
    while (i < words.length && chunk.length < cap) {
      const w = words[i++];
      chunk.push(w);
      if (/[.!?।]$/.test(w.word) && chunk.length >= 2) break;
      if (i < words.length && (words[i].start - w.end) > 0.65 && chunk.length >= 2) break;
    }
    if (!chunk.length) continue;
    const start = chunk[0].start;
    const end = Math.max(start + 0.15, chunk[chunk.length - 1].end);
    entries.push(`${entries.length + 1}\n${fmtSrtTime(start)} --> ${fmtSrtTime(end)}\n${chunk.map(c => c.word).join(' ')}\n`);
  }
  return entries.join('\n');
}

function normalizeWords(rawWords = [], offsetSec = 0) {
  const out = [];
  for (const item of (Array.isArray(rawWords) ? rawWords : [])) {
    if (!item) continue;
    const w = String(item.word ?? item.expected ?? '').replace(/[\uE000-\uF8FF]/g, '').trim();
    if (!w) continue;
    const s = Number(item.start);
    const e = Number(item.end);
    if (!Number.isFinite(s) || !Number.isFinite(e)) continue;
    const start = Math.round((Math.max(0, s) + offsetSec) * 1000) / 1000;
    const end = Math.round((Math.max(e, s + 0.04) + offsetSec) * 1000) / 1000;
    out.push({ word: w, start, end });
  }
  return out;
}

async function transcribeChunkWav(wavPath, { language = 'en-US', expectedText = '', duration = 0, fetchImpl = fetch } = {}) {
  const audioBase64 = fs.readFileSync(wavPath).toString('base64');
  const response = await fetchImpl(TRANSCRIBE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64,
      mimeType: 'audio/wav',
      language: language || 'en-US',
      text: expectedText ? expectedText : null,
      duration: duration > 0 ? duration : null
    }),
    signal: AbortSignal.timeout(180000)
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.ok) {
    throw new Error(body?.detail || `Transcribe HTTP ${response.status}`);
  }
  const aligned = Array.isArray(body.timestamps) ? body.timestamps : [];
  const heard = Array.isArray(body.heard) ? body.heard : [];
  if (aligned.length && heard.length) {
    const matched = aligned.filter(w => w.status && w.status !== 'estimated').length;
    if (matched / aligned.length >= 0.45) return aligned;
    return heard;
  }
  return aligned.length ? aligned : heard;
}

/**
 * Extracts MP3 + WAV audio and word-level SRT/JSON subtitles from any video file.
 * Automatically chunks audio > 3 min so long videos transcribe reliably without timeouts.
 */
export async function extractAudioAndSrtFromVideo({
  root,
  videoPath,
  originalFilename = 'video.mp4',
  language = 'en-US',
  maxWords = 6,
  expectedText = '',
  log = null,
  fetchImpl = fetch
}) {
  if (!videoPath || !fs.existsSync(videoPath)) {
    throw new Error('Uploaded video file not found.');
  }
  const ffmpeg = findFfmpegBin();
  const slug = sanitizeSlug(originalFilename, 'video');
  const jobId = `${slug}-${Date.now().toString(36)}`;
  const outDir = path.join(extractionsRootDir(root), jobId);
  fs.mkdirSync(outDir, { recursive: true });

  const mp3File = `${slug}.mp3`;
  const wavFile = `${slug}.wav`;
  const srtFile = `${slug}.srt`;
  const jsonFile = `${slug}-word-timestamps.json`;
  const txtFile = `${slug}-transcript.txt`;

  const mp3Path = path.join(outDir, mp3File);
  const wavPath = path.join(outDir, wavFile);
  const sttWavPath = path.join(outDir, '_stt_16k.wav');
  const srtPath = path.join(outDir, srtFile);
  const jsonPath = path.join(outDir, jsonFile);
  const txtPath = path.join(outDir, txtFile);
  const metaPath = path.join(outDir, 'meta.json');

  try {
    log?.(`Extracting MP3 & WAV audio from ${originalFilename}…`);
    await runBin(ffmpeg, ['-y', '-i', videoPath, '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '48000', mp3Path]);
    await runBin(ffmpeg, ['-y', '-i', videoPath, '-vn', '-c:a', 'pcm_s16le', '-ar', '24000', '-ac', '1', wavPath]);
    await runBin(ffmpeg, ['-y', '-i', videoPath, '-vn', '-c:a', 'pcm_s16le', '-ar', '16000', '-ac', '1', sttWavPath]);

    const duration = wavDurationSeconds(fs.readFileSync(wavPath));
    if (!duration || duration <= 0) {
      throw new Error('No audio track found in the uploaded video.');
    }

    const CHUNK_SEC = 180;
    const allWords = [];
    if (duration <= CHUNK_SEC + 15) {
      log?.(`Transcribing audio (${duration.toFixed(1)}s) via /transcribe…`);
      const raw = await transcribeChunkWav(sttWavPath, { language, expectedText: expectedText.trim(), duration, fetchImpl });
      allWords.push(...normalizeWords(raw, 0));
    } else {
      const totalChunks = Math.ceil(duration / CHUNK_SEC);
      for (let idx = 0; idx < totalChunks; idx++) {
        const startSec = idx * CHUNK_SEC;
        const segDur = Math.min(CHUNK_SEC, duration - startSec);
        if (segDur < 0.25) break;
        const chunkPath = path.join(outDir, `_chunk_${idx}.wav`);
        try {
          await runBin(ffmpeg, ['-y', '-ss', String(startSec), '-t', String(segDur), '-i', sttWavPath, '-c:a', 'pcm_s16le', chunkPath]);
          log?.(`Transcribing chunk ${idx + 1}/${totalChunks} (${startSec}s–${(startSec + segDur).toFixed(0)}s)…`);
          const raw = await transcribeChunkWav(chunkPath, { language, expectedText: '', duration: segDur, fetchImpl });
          allWords.push(...normalizeWords(raw, startSec));
        } finally {
          try { if (fs.existsSync(chunkPath)) fs.unlinkSync(chunkPath); } catch {}
        }
      }
    }

    const srtText = buildSrtFromWords(allWords, maxWords);
    const transcriptText = allWords.map(w => w.word).join(' ').trim();

    fs.writeFileSync(srtPath, srtText, 'utf8');
    fs.writeFileSync(txtPath, transcriptText + '\n', 'utf8');
    fs.writeFileSync(jsonPath, JSON.stringify({
      title: slug,
      sourceFilename: originalFilename,
      language,
      duration,
      wordCount: allWords.length,
      words: allWords
    }, null, 2), 'utf8');

    const sourceFileSize = fs.statSync(videoPath).size;
    const baseUrl = `/projects/video-studio/extractions/${jobId}`;
    const result = {
      ok: true,
      id: jobId,
      slug,
      sourceFilename: originalFilename,
      sourceFileSize,
      language,
      maxWords: Math.max(2, Math.min(14, Number(maxWords) || 6)),
      duration,
      wordCount: allWords.length,
      createdAt: new Date().toISOString(),
      audioMp3Url: `${baseUrl}/${mp3File}`,
      audioWavUrl: `${baseUrl}/${wavFile}`,
      srtUrl: `${baseUrl}/${srtFile}`,
      jsonUrl: `${baseUrl}/${jsonFile}`,
      txtUrl: `${baseUrl}/${txtFile}`,
      mp3SizeBytes: fs.statSync(mp3Path).size,
      wavSizeBytes: fs.statSync(wavPath).size
    };
    fs.writeFileSync(metaPath, JSON.stringify(result, null, 2), 'utf8');

    return {
      ...result,
      srtText,
      transcriptText,
      words: allWords
    };
  } finally {
    try { if (fs.existsSync(sttWavPath)) fs.unlinkSync(sttWavPath); } catch {}
  }
}

/**
 * Re-formats SRT (instant) or re-transcribes / re-aligns using the already-saved local WAV audio,
 * so the user never has to re-upload the video file.
 */
export async function reprocessSavedExtraction({
  root,
  id,
  language = '',
  maxWords = 6,
  expectedText = '',
  reTranscribe = false,
  log = null,
  fetchImpl = fetch
}) {
  const safeId = path.basename(String(id || '').trim());
  if (!safeId || !/^[a-z0-9-]+$/i.test(safeId)) {
    throw new Error('Invalid extraction id.');
  }
  const outDir = path.join(extractionsRootDir(root), safeId);
  const metaPath = path.join(outDir, 'meta.json');
  if (!fs.existsSync(metaPath)) {
    throw new Error('Saved extraction not found.');
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const slug = meta.slug || 'video';
  const wavPath = path.join(outDir, `${slug}.wav`);
  const srtPath = path.join(outDir, `${slug}.srt`);
  const jsonPath = path.join(outDir, `${slug}-word-timestamps.json`);
  const txtPath = path.join(outDir, `${slug}-transcript.txt`);

  const nextLang = (language || meta.language || 'en-US').trim();
  const nextMaxWords = Math.max(2, Math.min(14, Number(maxWords) || meta.maxWords || 6));
  let allWords = [];

  if (reTranscribe) {
    if (!fs.existsSync(wavPath)) {
      throw new Error('Saved WAV audio not found for this extraction.');
    }
    const ffmpeg = findFfmpegBin();
    const sttWavPath = path.join(outDir, '_stt_16k.wav');
    try {
      log?.(`Preparing saved audio (${slug}.wav) for re-transcription…`);
      await runBin(ffmpeg, ['-y', '-i', wavPath, '-vn', '-c:a', 'pcm_s16le', '-ar', '16000', '-ac', '1', sttWavPath]);
      const duration = meta.duration || wavDurationSeconds(fs.readFileSync(wavPath));
      const CHUNK_SEC = 180;
      if (duration <= CHUNK_SEC + 15) {
        log?.(`Re-transcribing saved audio (${duration.toFixed(1)}s) via /transcribe…`);
        const raw = await transcribeChunkWav(sttWavPath, { language: nextLang, expectedText: String(expectedText || '').trim(), duration, fetchImpl });
        allWords.push(...normalizeWords(raw, 0));
      } else {
        const totalChunks = Math.ceil(duration / CHUNK_SEC);
        for (let idx = 0; idx < totalChunks; idx++) {
          const startSec = idx * CHUNK_SEC;
          const segDur = Math.min(CHUNK_SEC, duration - startSec);
          if (segDur < 0.25) break;
          const chunkPath = path.join(outDir, `_chunk_${idx}.wav`);
          try {
            await runBin(ffmpeg, ['-y', '-ss', String(startSec), '-t', String(segDur), '-i', sttWavPath, '-c:a', 'pcm_s16le', chunkPath]);
            log?.(`Re-transcribing chunk ${idx + 1}/${totalChunks} (${startSec}s–${(startSec + segDur).toFixed(0)}s)…`);
            const raw = await transcribeChunkWav(chunkPath, { language: nextLang, expectedText: '', duration: segDur, fetchImpl });
            allWords.push(...normalizeWords(raw, startSec));
          } finally {
            try { if (fs.existsSync(chunkPath)) fs.unlinkSync(chunkPath); } catch {}
          }
        }
      }
    } finally {
      try { if (fs.existsSync(sttWavPath)) fs.unlinkSync(sttWavPath); } catch {}
    }
  } else {
    if (!fs.existsSync(jsonPath)) {
      throw new Error('Saved word timestamps JSON not found.');
    }
    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    allWords = Array.isArray(parsed?.words) ? parsed.words : [];
  }

  const srtText = buildSrtFromWords(allWords, nextMaxWords);
  const transcriptText = allWords.map(w => w.word).join(' ').trim();

  fs.writeFileSync(srtPath, srtText, 'utf8');
  fs.writeFileSync(txtPath, transcriptText + '\n', 'utf8');
  fs.writeFileSync(jsonPath, JSON.stringify({
    title: slug,
    sourceFilename: meta.sourceFilename || slug,
    language: nextLang,
    duration: meta.duration || 0,
    wordCount: allWords.length,
    words: allWords
  }, null, 2), 'utf8');

  const updated = {
    ...meta,
    language: nextLang,
    maxWords: nextMaxWords,
    wordCount: allWords.length,
    updatedAt: new Date().toISOString()
  };
  fs.writeFileSync(metaPath, JSON.stringify(updated, null, 2), 'utf8');

  return {
    ...updated,
    ok: true,
    srtText,
    transcriptText,
    words: allWords
  };
}

export function listVideoExtractions(root) {
  const dir = extractionsRootDir(root);
  if (!fs.existsSync(dir)) return [];
  const items = [];
  for (const name of fs.readdirSync(dir)) {
    const metaPath = path.join(dir, name, 'meta.json');
    if (!fs.existsSync(metaPath)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (m && m.id) items.push(m);
    } catch {}
  }
  return items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export function deleteVideoExtraction(root, id) {
  const safeId = path.basename(String(id || '').trim());
  if (!safeId || !/^[a-z0-9-]+$/i.test(safeId)) {
    throw new Error('Invalid extraction id.');
  }
  const target = path.join(extractionsRootDir(root), safeId);
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
  }
  return { deleted: safeId };
}
