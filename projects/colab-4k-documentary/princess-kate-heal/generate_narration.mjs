import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { GEMINI_TTS_URL, parseSampleRate, pcmToWav, wavDurationSeconds } from '../../../tools/flow/explainer-service.mjs';

const DIR = path.resolve('c:/Users/ai genius/Documents/aiprojects/projects/colab-4k-documentary/princess-kate-heal');
const CH_DIR = path.join(DIR, 'chapters_audio');
fs.mkdirSync(CH_DIR, { recursive: true });

const script = JSON.parse(fs.readFileSync(path.join(DIR, 'script.json'), 'utf-8'));
const VOICE = script.voice || 'Kore';
const PAUSE_SEC = 0.60;

function stripDirectiveWords(words) {
  // Remove any leading bracketed [directive ...] tokens if the aligner included them
  let inBracket = false;
  const clean = [];
  for (const w of words) {
    const t = String(w.word || '').trim();
    if (!t) continue;
    if (t.startsWith('[')) inBracket = true;
    if (inBracket) {
      if (t.endsWith(']')) inBracket = false;
      continue;
    }
    clean.push(w);
  }
  return clean;
}

async function synthesizeChapter(ch) {
  const wavPath = path.join(CH_DIR, `ch_${String(ch.chapter).padStart(2, '0')}.wav`);
  const tsPath = path.join(CH_DIR, `ch_${String(ch.chapter).padStart(2, '0')}.json`);
  if (fs.existsSync(wavPath) && fs.existsSync(tsPath) && fs.statSync(wavPath).size > 20000) {
    const cached = JSON.parse(fs.readFileSync(tsPath, 'utf-8'));
    console.log(`[CACHE] Ch ${ch.chapter} (${cached.duration.toFixed(2)}s, ${cached.words.length} words)`);
    return { wavPath, ...cached };
  }
  const prompt = `[${ch.directive}] ${ch.text}`;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      console.log(`[TTS] Ch ${ch.chapter} (${ch.text.split(/\s+/).length} words, attempt ${attempt})...`);
      const res = await fetch(GEMINI_TTS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, voice: VOICE, timestamps: true, language: 'en' }),
        signal: AbortSignal.timeout(240000),
      });
      const body = await res.json();
      if (!res.ok || !body.audioBase64) throw new Error(body.detail || `HTTP ${res.status}`);
      const sr = parseSampleRate(body.mimeType || 'audio/pcm;rate=24000');
      const wav = pcmToWav(Buffer.from(body.audioBase64, 'base64'), sr);
      const dur = wavDurationSeconds(wav);
      const words = stripDirectiveWords(Array.isArray(body.timestamps) ? body.timestamps : []);
      fs.writeFileSync(wavPath, wav);
      const meta = { duration: dur, sampleRate: sr, words };
      fs.writeFileSync(tsPath, JSON.stringify(meta, null, 2));
      console.log(`  [OK] Ch ${ch.chapter}: ${dur.toFixed(2)}s, ${words.length} words`);
      return { wavPath, ...meta };
    } catch (e) {
      console.error(`  [ERR] Ch ${ch.chapter} attempt ${attempt}:`, e.message);
      if (attempt === 4) throw e;
      await new Promise(r => setTimeout(r, 5000 * attempt));
    }
  }
}

function fmtSrt(sec) {
  const ms = Math.round(Math.max(0, sec) * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
}

async function main() {
  const results = [];
  for (const ch of script.chapters) {
    results.push({ ch, ...(await synthesizeChapter(ch)) });
  }

  const sr = results[0].sampleRate || 24000;
  const silPath = path.join(CH_DIR, 'pause.wav');
  fs.writeFileSync(silPath, pcmToWav(Buffer.alloc(Math.round(PAUSE_SEC * sr) * 2), sr));

  const concatTxt = path.join(CH_DIR, 'concat.txt');
  const concatLines = [];
  const chaptersOut = [];
  const allWords = [];
  let cursor = 0;

  for (let i = 0; i < results.length; i++) {
    const { ch, wavPath, duration, words } = results[i];
    const start = Math.round(cursor * 1000) / 1000;
    const end = Math.round((cursor + duration) * 1000) / 1000;
    chaptersOut.push({ chapter: ch.chapter, title: ch.title, start, end, duration: Math.round(duration * 1000) / 1000 });
    for (const w of words) {
      allWords.push({
        word: String(w.word || '').trim(),
        start: Math.round((cursor + Number(w.start || 0)) * 1000) / 1000,
        end: Math.round((cursor + Number(w.end || 0)) * 1000) / 1000,
        chapter: ch.chapter,
      });
    }
    concatLines.push(`file '${wavPath.replace(/\\/g, '/')}'`);
    cursor += duration;
    if (i < results.length - 1) {
      concatLines.push(`file '${silPath.replace(/\\/g, '/')}'`);
      cursor += PAUSE_SEC;
    }
  }
  fs.writeFileSync(concatTxt, concatLines.join('\n') + '\n');

  const mp3Path = path.join(DIR, 'kate-heal-narration.mp3');
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concatTxt,
    '-c:a', 'libmp3lame', '-b:a', '160k', '-ar', String(sr), '-ac', '1', mp3Path,
  ], { stdio: 'inherit' });

  const totalDuration = Math.round(cursor * 1000) / 1000;
  const jsonPath = path.join(DIR, 'kate-heal-word-timestamps.json');
  fs.writeFileSync(jsonPath, JSON.stringify({
    episodeId: script.episodeId,
    title: script.title,
    voice: VOICE,
    totalDuration,
    chapters: chaptersOut,
    words: allWords,
  }, null, 2));

  // Build clean 7-word SRT cues
  const srtLines = [];
  let idx = 1;
  for (let i = 0; i < allWords.length; i += 7) {
    const chunk = allWords.slice(i, i + 7);
    const st = chunk[0].start;
    const en = Math.max(st + 0.4, chunk[chunk.length - 1].end);
    srtLines.push(`${idx++}\n${fmtSrt(st)} --> ${fmtSrt(en)}\n${chunk.map(x => x.word).join(' ')}\n`);
  }
  fs.writeFileSync(path.join(DIR, 'kate-heal-captions.srt'), srtLines.join('\n'), 'utf-8');
  console.log(`\nDONE! Total duration: ${(totalDuration / 60).toFixed(2)} min (${totalDuration.toFixed(1)}s), ${allWords.length} words -> ${mp3Path}`);
}

main().catch(err => { console.error(err); process.exit(1); });
