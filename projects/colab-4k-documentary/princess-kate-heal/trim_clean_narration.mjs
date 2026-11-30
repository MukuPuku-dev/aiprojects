import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pcmToWav } from '../../../tools/flow/explainer-service.mjs';

const DIR = path.resolve('c:/Users/ai genius/Documents/aiprojects/projects/colab-4k-documentary/princess-kate-heal');
const CH_DIR = path.join(DIR, 'chapters_audio');
const script = JSON.parse(fs.readFileSync(path.join(DIR, 'script.json'), 'utf-8'));
const PAUSE_SEC = 0.55;

function fmtSrt(sec) {
  const ms = Math.round(Math.max(0, sec) * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
}

const silPath = path.join(CH_DIR, 'pause_trim.wav');
fs.writeFileSync(silPath, pcmToWav(Buffer.alloc(Math.round(PAUSE_SEC * 24000) * 2), 24000));

const concatLines = [];
const chaptersOut = [];
const allWords = [];
let cursor = 0;

for (let i = 0; i < script.chapters.length; i++) {
  const ch = script.chapters[i];
  const rawWav = path.join(CH_DIR, `ch_${String(ch.chapter).padStart(2, '0')}.wav`);
  const trimWav = path.join(CH_DIR, `ch_${String(ch.chapter).padStart(2, '0')}_clean.wav`);
  const meta = JSON.parse(fs.readFileSync(path.join(CH_DIR, `ch_${String(ch.chapter).padStart(2, '0')}.json`), 'utf-8'));
  const firstStart = meta.words.length ? Number(meta.words[0].start || 0) : 0;
  const trimSec = Math.max(0, firstStart - 0.12);
  console.log(`Ch ${ch.chapter}: first word "${meta.words[0]?.word}" at ${firstStart.toFixed(2)}s -> trimming ${trimSec.toFixed(2)}s`);

  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-ss', trimSec.toFixed(3), '-i', rawWav,
    '-ar', '24000', '-ac', '1', trimWav,
  ]);
  const newDur = Math.max(1.0, meta.duration - trimSec);
  const start = Math.round(cursor * 1000) / 1000;
  const end = Math.round((cursor + newDur) * 1000) / 1000;
  chaptersOut.push({ chapter: ch.chapter, title: ch.title, start, end, duration: Math.round(newDur * 1000) / 1000 });

  for (const w of meta.words) {
    const ws = Math.max(0, Number(w.start || 0) - trimSec);
    const we = Math.max(ws + 0.04, Number(w.end || 0) - trimSec);
    allWords.push({
      word: String(w.word || '').trim(),
      start: Math.round((cursor + ws) * 1000) / 1000,
      end: Math.round((cursor + we) * 1000) / 1000,
      chapter: ch.chapter,
    });
  }
  concatLines.push(`file '${trimWav.replace(/\\/g, '/')}'`);
  cursor += newDur;
  if (i < script.chapters.length - 1) {
    concatLines.push(`file '${silPath.replace(/\\/g, '/')}'`);
    cursor += PAUSE_SEC;
  }
}

const concatTxt = path.join(CH_DIR, 'concat_clean.txt');
fs.writeFileSync(concatTxt, concatLines.join('\n') + '\n');
const mp3Path = path.join(DIR, 'kate-heal-narration.mp3');
execFileSync('ffmpeg', [
  '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concatTxt,
  '-c:a', 'libmp3lame', '-b:a', '160k', '-ar', '24000', '-ac', '1', mp3Path,
]);

const totalDuration = Math.round(cursor * 1000) / 1000;
fs.writeFileSync(path.join(DIR, 'kate-heal-word-timestamps.json'), JSON.stringify({
  episodeId: script.episodeId,
  title: script.title,
  voice: script.voice,
  totalDuration,
  chapters: chaptersOut,
  words: allWords,
}, null, 2));

const srtLines = [];
let idx = 1;
for (let i = 0; i < allWords.length; i += 7) {
  const chunk = allWords.slice(i, i + 7);
  const st = chunk[0].start;
  const en = Math.max(st + 0.4, chunk[chunk.length - 1].end);
  srtLines.push(`${idx++}\n${fmtSrt(st)} --> ${fmtSrt(en)}\n${chunk.map(x => x.word).join(' ')}\n`);
}
fs.writeFileSync(path.join(DIR, 'kate-heal-captions.srt'), srtLines.join('\n'), 'utf-8');
console.log(`\nCLEAN MASTER NARRATION READY: ${(totalDuration/60).toFixed(2)} min (${totalDuration.toFixed(1)}s), ${allWords.length} words!`);
for (const c of chaptersOut) {
  const m = Math.floor(c.start / 60);
  const s = Math.floor(c.start % 60);
  console.log(`  ${m}:${String(s).padStart(2,'0')} ${c.title} (${c.duration.toFixed(1)}s)`);
}
