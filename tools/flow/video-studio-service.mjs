import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import {
  GEMINI_TTS_URL,
  alignBeatsToTimestamps,
  parseSampleRate,
  pcmToWav,
  wavDurationSeconds
} from './explainer-service.mjs';
import { findFfprobeBin, findFfmpegBin, transcribeVideoAudio } from './purplestick-outro.mjs';

export const VIDEO_FORMATS = [
  {
    id: 'explainer_story',
    label: 'Universal Story & Explainer',
    shortLabel: 'Story / Explainer',
    description: 'Illustrated or photo-backed narration with Ken Burns motion, single or 2-speaker conversation TTS, auto-ducked BGM, and word-pop captions.'
  },
  {
    id: 'kinetic_reel',
    label: 'Viral Kinetic Typography Reel',
    shortLabel: 'Kinetic Reel',
    description: 'High-retention typography reel rendered locally with Quick Sync or remotely via explanation-demo /texttovideo-kinetic.'
  },
  {
    id: 'mcq_quiz',
    label: 'Loksewa & GK 4-Option Quiz',
    shortLabel: 'MCQ Quiz',
    description: 'Routes to your synced explanation-demo endpoints (/texttovideo-loksewa, /texttovideo-loksewa-kinetic, /texttovideo-viral).'
  },
  {
    id: 'flow_cinema',
    label: 'Multi-Clip Flow Cinema Stitcher',
    shortLabel: 'Cinema Stitcher',
    description: 'Combine Flow MP4 clips from any workspace with crossfade transitions, optional voiceover, auto-ducked BGM, and loudness mastering.'
  },
  {
    id: 'remix_polish',
    label: 'Post-Production Polish & Reframe',
    shortLabel: 'Polish & Reframe',
    description: 'Take any existing MP4 from any project: burn word-synced captions, add auto-ducked BGM, normalize to -14 LUFS, or reframe 16:9 ↔ 9:16.'
  }
];

export const SUBTITLE_PRESETS = [
  { id: 'hormozi_pop', label: 'Hormozi Word-Pop (Bold Yellow Highlight)' },
  { id: 'clean_cinema', label: 'Clean Cinema (Soft Gold Highlight)' },
  { id: 'nepali_gold', label: 'Nepali Editorial Gold (Devanagari Tuned)' },
  { id: 'none', label: 'No Burned-in Subtitles' }
];

export const BGM_PRESETS = [
  { id: 'none', label: 'No Background Music', file: null },
  { id: 'warm_pad', label: 'Warm Storytelling Pad (Ambient)', file: 'warm_pad.wav' },
  { id: 'curious_pulse', label: 'Curious Explainer Pulse', file: 'curious_pulse.wav' },
  { id: 'cinematic_drone', label: 'Deep Cinematic Drone', file: 'cinematic_drone.wav' },
  { id: 'upbeat_tick', label: 'Crisp Quiz / Fact Tick', file: 'upbeat_tick.wav' }
];

export const VOICE_CATALOG = {
  geminiSingle: ['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede', 'Zephyr'],
  edgeSingle: [
    { id: 'ne-NP-HemkalaNeural', label: 'Nepali · Hemkala (Female)', lang: 'ne' },
    { id: 'ne-NP-SagarNeural', label: 'Nepali · Sagar (Male)', lang: 'ne' },
    { id: 'en-US-AndrewMultilingualNeural', label: 'English · Andrew (Warm Male)', lang: 'en' },
    { id: 'en-US-AvaMultilingualNeural', label: 'English · Ava (Expressive Female)', lang: 'en' },
    { id: 'en-US-BrianNeural', label: 'English · Brian (Documentary Male)', lang: 'en' },
    { id: 'en-US-EmmaMultilingualNeural', label: 'English · Emma (Clear Female)', lang: 'en' },
    { id: 'en-GB-RyanNeural', label: 'English UK · Ryan (Male)', lang: 'en' },
    { id: 'en-GB-SoniaNeural', label: 'English UK · Sonia (Female)', lang: 'en' },
    { id: 'hi-IN-SwaraNeural', label: 'Hindi · Swara (Female)', lang: 'hi' },
    { id: 'hi-IN-MadhurNeural', label: 'Hindi · Madhur (Male)', lang: 'hi' }
  ]
};

let cachedEncoderInfo = null;

export function studioRoot(root) {
  return path.join(root, 'projects', 'video-studio');
}

export function studioRendersDir(root) {
  return path.join(studioRoot(root), 'renders');
}

export function studioImagesDir(root, projectId = 'default') {
  return path.join(studioRoot(root), 'images', sanitizeId(projectId, 'default'));
}

export function saveStudioSceneImage(root, projectId, filename, dataUrl) {
  const safeProj = sanitizeId(projectId, 'default');
  const safeBase = path.basename(String(filename || 'scene-01.png')).replace(/[^A-Za-z0-9._-]+/g, '_');
  const raw = String(dataUrl || '').trim();
  const match = raw.match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/i);
  const b64 = match ? match[2] : raw;
  const buf = Buffer.from(b64, 'base64');
  if (!buf || buf.length < 64) throw new Error('Invalid image data.');
  const dir = studioImagesDir(root, safeProj);
  fs.mkdirSync(dir, { recursive: true });
  const outPath = path.join(dir, safeBase);
  fs.writeFileSync(outPath, buf);
  const relPath = `projects/video-studio/images/${safeProj}/${safeBase}`;
  return { name: safeBase, relPath, url: `/${relPath}?t=${Date.now()}`, size: buf.length };
}

export function studioAudioAssetsDir(root) {
  return path.join(studioRoot(root), 'assets', 'audio');
}

export function studioProjectsFile(root) {
  return path.join(studioRoot(root), 'studio-projects.json');
}

export function sanitizeId(raw, fallback = 'untitled') {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function runProcess(bin, args, { stdinText = null, timeoutMs = 600000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      stdio: [stdinText !== null ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = timeoutMs > 0
      ? setTimeout(() => {
        if (settled) return;
        settled = true;
        try { child.kill('SIGKILL'); } catch {}
        reject(new Error(`${path.basename(bin)} timed out after ${Math.round(timeoutMs / 1000)}s`));
      }, timeoutMs)
      : null;

    child.stdout.on('data', d => {
      stdout += d.toString();
      if (stdout.length > 250000) stdout = stdout.slice(-250000);
    });
    child.stderr.on('data', d => {
      stderr += d.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on('error', err => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      reject(err);
    });
    child.on('close', code => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(stderr.trim() || stdout.trim() || `${path.basename(bin)} exited with code ${code}`));
    });
    if (stdinText !== null) {
      child.stdin.write(stdinText);
      child.stdin.end();
    }
  });
}

function readWavPcmAndDuration(wavBuffer) {
  const buf = Buffer.isBuffer(wavBuffer) ? wavBuffer : Buffer.from(wavBuffer || []);
  if (buf.length < 44 || buf.subarray(0, 4).toString('ascii') !== 'RIFF') {
    return { pcm: buf, duration: 0, sampleRate: 24000 };
  }
  let offset = 12;
  let byteRate = buf.readUInt32LE(28) || 48000;
  let sampleRate = buf.readUInt32LE(24) || 24000;
  while (offset + 8 <= buf.length) {
    const id = buf.subarray(offset, offset + 4).toString('ascii');
    const size = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    if (id === 'fmt ' && size >= 16 && dataStart + 12 <= buf.length) {
      sampleRate = buf.readUInt32LE(dataStart + 4) || sampleRate;
      byteRate = buf.readUInt32LE(dataStart + 8) || byteRate;
    } else if (id === 'data') {
      const pcm = buf.subarray(dataStart, Math.min(buf.length, dataStart + size));
      const duration = byteRate > 0 ? Math.round((pcm.length / byteRate) * 1000) / 1000 : 0;
      return { pcm, duration, sampleRate };
    }
    offset = dataStart + size + (size % 2);
  }
  const pcm = buf.subarray(44);
  const duration = byteRate > 0 ? Math.round((pcm.length / byteRate) * 1000) / 1000 : 0;
  return { pcm, duration, sampleRate };
}

function escapeFilterPath(filePath) {
  return String(filePath).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

/**
 * Tests Intel Quick Sync (`h264_qsv`) once on this machine and caches the result.
 * On Intel Core i3-4030U (HD Graphics 4400), QSV offloads H.264 encoding from the 2-core CPU.
 */
export async function detectHardwareEncoder(ffmpegBin = findFfmpegBin()) {
  if (cachedEncoderInfo) return cachedEncoderInfo;
  const tmpOut = path.join(os.tmpdir(), `vs_qsv_probe_${process.pid}.mp4`);
  try {
    await runProcess(ffmpegBin, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=black:s=320x240:r=24:d=0.4',
      '-c:v', 'h264_qsv', '-global_quality', '24', '-pix_fmt', 'nv12',
      tmpOut
    ], { timeoutMs: 15000 });
    if (fs.existsSync(tmpOut) && fs.statSync(tmpOut).size > 200) {
      cachedEncoderInfo = {
        encoder: 'h264_qsv',
        qsvAvailable: true,
        label: 'Intel Quick Sync (h264_qsv)'
      };
      return cachedEncoderInfo;
    }
  } catch {
    // Fallback to low-CPU software preset
  } finally {
    try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
  }
  cachedEncoderInfo = {
    encoder: 'libx264',
    qsvAvailable: false,
    label: 'Software x264 (veryfast · 2 threads)'
  };
  return cachedEncoderInfo;
}

function videoEncodeArgs(useQsv) {
  if (useQsv) {
    return ['-c:v', 'h264_qsv', '-global_quality', '22', '-look_ahead', '0', '-pix_fmt', 'nv12'];
  }
  return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-threads', '2', '-pix_fmt', 'yuv420p'];
}

export async function probeMedia(filePath, ffmpegBin = findFfmpegBin()) {
  const ffprobe = findFfprobeBin(ffmpegBin);
  const { stdout } = await runProcess(ffprobe, [
    '-v', 'error',
    '-show_entries', 'stream=codec_type,width,height:format=duration',
    '-of', 'json',
    filePath
  ], { timeoutMs: 20000 });
  const info = JSON.parse(stdout || '{}');
  const streams = Array.isArray(info.streams) ? info.streams : [];
  const v = streams.find(s => s.codec_type === 'video') || {};
  const hasAudio = streams.some(s => s.codec_type === 'audio');
  const width = Number(v.width) > 0 ? Number(v.width) : 0;
  const height = Number(v.height) > 0 ? Number(v.height) : 0;
  const duration = Math.max(0.2, Number(info.format?.duration) || 0);
  return { width, height, hasAudio, duration };
}

/**
 * Synthesizes lightweight procedural BGM loops & transition SFX WAVs using pure Node math.
 * Zero external asset packs or RAM-heavy libraries required.
 */
export function ensureProceduralAudioAssets(root) {
  const dir = studioAudioAssetsDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const sampleRate = 24000;

  const writeMonoWav = (filename, samplesFloat) => {
    const outPath = path.join(dir, filename);
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 44) return outPath;
    const pcm = Buffer.alloc(samplesFloat.length * 2);
    for (let i = 0; i < samplesFloat.length; i++) {
      const clamped = Math.max(-0.98, Math.min(0.98, samplesFloat[i]));
      pcm.writeInt16LE(Math.round(clamped * 32767), i * 2);
    }
    fs.writeFileSync(outPath, pcmToWav(pcm, sampleRate, 1, 16));
    return outPath;
  };

  // 1. Warm Storytelling Pad (12s seamless loop: Cmaj9 -> Amin9 soft sines + gentle LFO)
  const loopDur = 12;
  const nLoop = sampleRate * loopDur;
  const makeLoop = fn => {
    const arr = new Float32Array(nLoop);
    for (let i = 0; i < nLoop; i++) {
      const t = i / sampleRate;
      // Smooth loop edge crossfade (0.15s) to prevent clicks
      const edge = Math.min(1, Math.min(t / 0.15, (loopDur - t) / 0.15));
      arr[i] = fn(t) * edge;
    }
    return arr;
  };

  writeMonoWav('warm_pad.wav', makeLoop(t => {
    const lfo = 0.72 + 0.28 * Math.sin(2 * Math.PI * (t / 6));
    const freqs = [130.81, 196.0, 246.94, 293.66]; // C3 G3 B3 D4
    let v = 0;
    for (let k = 0; k < freqs.length; k++) {
      v += Math.sin(2 * Math.PI * freqs[k] * t) * (0.14 / (k * 0.4 + 1));
    }
    return v * lfo * 0.65;
  }));

  // 2. Curious Explainer Pulse (plucked soft marimba-like pattern at 120 BPM)
  writeMonoWav('curious_pulse.wav', makeLoop(t => {
    const step = Math.floor(t * 2); // 0.5s beats
    const localT = t - step * 0.5;
    const scale = [261.63, 329.63, 392.0, 493.88, 392.0, 329.63, 293.66, 392.0];
    const f = scale[step % scale.length];
    const env = Math.exp(-localT * 8.5);
    const pad = Math.sin(2 * Math.PI * 130.81 * t) * 0.08;
    const pluck = (Math.sin(2 * Math.PI * f * localT) + 0.25 * Math.sin(4 * Math.PI * f * localT)) * env * 0.24;
    return pad + pluck;
  }));

  // 3. Deep Cinematic Drone
  writeMonoWav('cinematic_drone.wav', makeLoop(t => {
    const swell = 0.65 + 0.35 * Math.sin(2 * Math.PI * (t / 12));
    return (
      Math.sin(2 * Math.PI * 73.42 * t) * 0.20 +
      Math.sin(2 * Math.PI * 110.0 * t) * 0.12 +
      Math.sin(2 * Math.PI * 220.0 * t) * 0.05
    ) * swell;
  }));

  // 4. Crisp Quiz / Fact Tick (steady 1-sec soft clock pulse + airy pad)
  writeMonoWav('upbeat_tick.wav', makeLoop(t => {
    const localT = t - Math.floor(t);
    const tick = Math.sin(2 * Math.PI * 980 * localT) * Math.exp(-localT * 42) * 0.18;
    const bed = Math.sin(2 * Math.PI * 164.81 * t) * 0.07 + Math.sin(2 * Math.PI * 246.94 * t) * 0.05;
    return tick + bed;
  }));

  // 5. Transition Whoosh SFX (0.32s)
  const whooshLen = Math.round(sampleRate * 0.32);
  const whoosh = new Float32Array(whooshLen);
  let lastNoise = 0;
  for (let i = 0; i < whooshLen; i++) {
    const t = i / sampleRate;
    const env = Math.sin(Math.PI * (t / 0.32)) ** 1.4;
    const rawNoise = Math.random() * 2 - 1;
    lastNoise = lastNoise * 0.72 + rawNoise * 0.28;
    const sweep = Math.sin(2 * Math.PI * (240 + 620 * (t / 0.32)) * t) * 0.14;
    whoosh[i] = (lastNoise * 0.22 + sweep) * env;
  }
  writeMonoWav('whoosh.wav', whoosh);

  // 6. Soft Pop SFX (0.10s)
  const popLen = Math.round(sampleRate * 0.10);
  const pop = new Float32Array(popLen);
  for (let i = 0; i < popLen; i++) {
    const t = i / sampleRate;
    pop[i] = Math.sin(2 * Math.PI * (760 - 260 * (t / 0.10)) * t) * Math.exp(-t * 38) * 0.35;
  }
  writeMonoWav('pop.wav', pop);

  // 7. Reveal Ding SFX (0.45s)
  const dingLen = Math.round(sampleRate * 0.45);
  const ding = new Float32Array(dingLen);
  for (let i = 0; i < dingLen; i++) {
    const t = i / sampleRate;
    ding[i] = (
      Math.sin(2 * Math.PI * 659.25 * t) * Math.exp(-t * 7.5) * 0.22 +
      Math.sin(2 * Math.PI * 1318.5 * t) * Math.exp(-t * 10.5) * 0.14
    );
  }
  writeMonoWav('ding.wav', ding);

  return dir;
}

/**
 * Generates neural TTS via local Python `edge-tts` with `WordBoundary` timestamps.
 * Falls back to proportional word splitting when a voice only emits `SentenceBoundary`.
 */
export async function synthesizeEdgeTts({
  text,
  voice = 'en-US-AndrewMultilingualNeural',
  rate = '+0%',
  pitch = '+0Hz',
  outWavPath = null,
  ffmpegBin = findFfmpegBin()
}) {
  const cleanText = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleanText) throw new Error('Text is required for Edge-TTS.');

  const tmpBase = path.join(os.tmpdir(), `vs_etts_${randomUUID()}`);
  const mp3Path = `${tmpBase}.mp3`;
  const wavPath = outWavPath || `${tmpBase}.wav`;

  const pyScript = [
    'import asyncio, json, sys, edge_tts',
    'cfg = json.loads(sys.stdin.read())',
    'async def attempt(boundary):',
    '    comm = edge_tts.Communicate(cfg["text"], cfg["voice"], rate=cfg.get("rate","+0%"), pitch=cfg.get("pitch","+0Hz"), boundary=boundary)',
    '    events = []',
    '    audio_chunks = []',
    '    async for ch in comm.stream():',
    '        if ch["type"] == "audio":',
    '            audio_chunks.append(ch["data"])',
    '        elif ch["type"] in ("WordBoundary", "SentenceBoundary"):',
    '            events.append({"type": ch["type"], "text": ch.get("text",""), "start": round(ch["offset"]/1e7, 3), "end": round((ch["offset"]+ch["duration"])/1e7, 3)})',
    '    return b"".join(audio_chunks), events',
    'async def run():',
    '    last_err = None',
    '    for boundary in ("WordBoundary", "WordBoundary", "SentenceBoundary"):',
    '        try:',
    '            audio_bytes, events = await attempt(boundary)',
    '            if audio_bytes:',
    '                with open(cfg["mp3"], "wb") as f:',
    '                    f.write(audio_bytes)',
    '                print(json.dumps(events, ensure_ascii=False))',
    '                return',
    '        except Exception as e:',
    '            last_err = e',
    '            await asyncio.sleep(0.5)',
    '    raise last_err or RuntimeError("Edge-TTS failed")',
    'asyncio.run(run())'
  ].join('\n');

  try {
    const { stdout } = await runProcess(
      'python',
      ['-c', pyScript],
      {
        stdinText: JSON.stringify({
          text: cleanText,
          voice: String(voice || 'en-US-AndrewMultilingualNeural').trim(),
          rate: String(rate || '+0%'),
          pitch: String(pitch || '+0Hz'),
          mp3: mp3Path
        }),
        timeoutMs: 120000
      }
    );

    if (!fs.existsSync(mp3Path) || !fs.statSync(mp3Path).size) {
      throw new Error('Edge-TTS returned an empty audio stream.');
    }

    fs.mkdirSync(path.dirname(wavPath), { recursive: true });
    await runProcess(ffmpegBin, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', mp3Path, '-map_metadata', '-1', '-fflags', '+bitexact',
      '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', wavPath
    ], { timeoutMs: 30000 });

    const rawWavBytes = fs.readFileSync(wavPath);
    const { pcm, duration } = readWavPcmAndDuration(rawWavBytes);
    const wavBytes = pcmToWav(pcm, 24000, 1, 16);
    if (outWavPath) fs.writeFileSync(wavPath, wavBytes);

    let events = [];
    try { events = JSON.parse(stdout.trim().split(/\r?\n/).pop() || '[]'); } catch {}

    const wordEvents = events.filter(e => e.type === 'WordBoundary' && String(e.text || '').trim());
    let timestamps = [];
    if (wordEvents.length > 0) {
      timestamps = wordEvents.map(e => ({
        word: String(e.text).trim(),
        start: Math.max(0, Number(e.start) || 0),
        end: Math.max(Number(e.start) + 0.05, Number(e.end) || 0.05),
        status: 'matched'
      }));
    } else {
      // Split sentence boundaries (or full text) cleanly into proportional per-word timestamps
      const sentEvents = events.filter(e => String(e.text || '').trim());
      if (sentEvents.length > 0) {
        for (const ev of sentEvents) {
          const ws = String(ev.text).trim().split(/\s+/).filter(Boolean);
          const span = Math.max(0.15, (Number(ev.end) || duration) - (Number(ev.start) || 0));
          const chars = ws.reduce((acc, w) => acc + Math.max(1, w.length), 0);
          let cur = Number(ev.start) || 0;
          for (const w of ws) {
            const d = (Math.max(1, w.length) / Math.max(1, chars)) * span;
            timestamps.push({
              word: w,
              start: Math.round(cur * 1000) / 1000,
              end: Math.round((cur + d) * 1000) / 1000,
              status: 'estimated'
            });
            cur += d;
          }
        }
      } else {
        const ws = cleanText.split(/\s+/).filter(Boolean);
        const step = duration / Math.max(1, ws.length);
        timestamps = ws.map((w, i) => ({
          word: w,
          start: Math.round(i * step * 1000) / 1000,
          end: Math.round((i + 1) * step * 1000) / 1000,
          status: 'estimated'
        }));
      }
    }

    return { wavPath, wavBytes, duration, timestamps, voice };
  } finally {
    try { if (fs.existsSync(mp3Path)) fs.unlinkSync(mp3Path); } catch {}
    if (!outWavPath) {
      try { if (fs.existsSync(wavPath)) fs.unlinkSync(wavPath); } catch {}
    }
  }
}

/**
 * Generates a 2-speaker conversation using local Edge-TTS voices by synthesizing each turn
 * cleanly, inserting a brief 0.16s conversational pause, and stitching WAV + shifted word timestamps.
 */
export async function synthesizeEdgeConversationTts({
  turns = [],
  speakers = [],
  rate = '+0%',
  outWavPath = null,
  ffmpegBin = findFfmpegBin()
}) {
  const cleanSpeakers = (Array.isArray(speakers) && speakers.length >= 2)
    ? speakers
    : [
      { speaker: 'Host', voice: 'en-US-AndrewMultilingualNeural' },
      { speaker: 'Guest', voice: 'en-US-AvaMultilingualNeural' }
    ];
  const voiceBySpeaker = new Map(cleanSpeakers.map(s => [s.speaker.toLowerCase(), s.voice]));

  const cleanTurns = (Array.isArray(turns) ? turns : [])
    .map((t, idx) => {
      const fallbackSpk = cleanSpeakers[idx % cleanSpeakers.length].speaker;
      const spk = String(t?.speaker || fallbackSpk).trim() || fallbackSpk;
      const txt = String(t?.text || t?.narration || '').replace(new RegExp(`^\\s*${spk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*`, 'i'), '').trim();
      return {
        speaker: spk,
        voice: voiceBySpeaker.get(spk.toLowerCase()) || cleanSpeakers[idx % cleanSpeakers.length].voice,
        text: txt
      };
    })
    .filter(t => t.text);

  if (!cleanTurns.length) throw new Error('At least one dialogue line is required.');

  const pauseSamples = new Float32Array(Math.round(24000 * 0.16)); // 0.16s gap @ 24kHz
  const pausePcm = Buffer.alloc(pauseSamples.length * 2);

  const pcmChunks = [];
  const allTimestamps = [];
  let cursorSec = 0;

  for (let i = 0; i < cleanTurns.length; i++) {
    const turn = cleanTurns[i];
    const res = await synthesizeEdgeTts({
      text: turn.text,
      voice: turn.voice,
      rate,
      ffmpegBin
    });
    const { pcm: pcmData } = readWavPcmAndDuration(res.wavBytes);
    pcmChunks.push(pcmData);
    for (const ts of res.timestamps) {
      allTimestamps.push({
        ...ts,
        speaker: turn.speaker,
        start: Math.round((cursorSec + ts.start) * 1000) / 1000,
        end: Math.round((cursorSec + ts.end) * 1000) / 1000
      });
    }
    cursorSec += res.duration;
    if (i < cleanTurns.length - 1) {
      pcmChunks.push(pausePcm);
      cursorSec += 0.16;
    }
  }

  const wavBytes = pcmToWav(Buffer.concat(pcmChunks), 24000, 1, 16);
  const duration = wavDurationSeconds(wavBytes);
  if (outWavPath) {
    fs.mkdirSync(path.dirname(outWavPath), { recursive: true });
    fs.writeFileSync(outWavPath, wavBytes);
  }
  return {
    wavPath: outWavPath,
    wavBytes,
    duration,
    timestamps: allTimestamps,
    voice: cleanSpeakers.map(s => `${s.speaker}:${s.voice}`).join(' + ')
  };
}

/**
 * Calls your `/geminitts` endpoint (supports both single-speaker and 2-speaker `speakers` config)
 * and returns normalized 24 kHz WAV bytes + exact word-level timestamps.
 */
export async function synthesizeGeminiTts({
  prompt,
  voice = 'Kore',
  language = 'en',
  speakers = null,
  timestamps = true,
  fetchImpl = fetch
}) {
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) throw new Error('Narration prompt is required.');

  const cleanSpeakers = Array.isArray(speakers) && speakers.length >= 2
    ? speakers
      .filter(s => s && String(s.speaker || '').trim())
      .map(s => ({ speaker: String(s.speaker).trim(), voice: String(s.voice || 'Kore').trim() || 'Kore' }))
    : null;

  const payload = {
    prompt: cleanPrompt,
    voice: String(voice || 'Kore').trim() || 'Kore',
    timestamps: Boolean(timestamps),
    language: String(language || 'en').trim() || 'en',
    ...(cleanSpeakers && cleanSpeakers.length >= 2 ? { speakers: cleanSpeakers } : {})
  };

  const response = await fetchImpl(GEMINI_TTS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(180000)
  });

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof body?.detail === 'string' ? body.detail : `Gemini TTS failed (HTTP ${response.status}).`);
  }
  if (typeof body?.audioBase64 !== 'string' || !body.audioBase64) {
    throw new Error('Gemini TTS returned no audioBase64.');
  }

  const rawBytes = Buffer.from(body.audioBase64, 'base64');
  const sampleRate = parseSampleRate(body.mimeType || 'audio/pcm;rate=24000');
  const wavBytes = pcmToWav(rawBytes, sampleRate);
  const duration = wavDurationSeconds(wavBytes);
  const wordTimestamps = Array.isArray(body.timestamps) ? body.timestamps : [];

  return {
    wavBytes,
    duration,
    timestamps: wordTimestamps,
    voice: cleanSpeakers ? cleanSpeakers.map(s => `${s.speaker}:${s.voice}`).join(' + ') : payload.voice
  };
}

function fmtAssTime(sec) {
  const totalCs = Math.max(0, Math.round((Number(sec) || 0) * 100));
  const h = Math.floor(totalCs / 360000);
  const m = Math.floor((totalCs % 360000) / 6000);
  const s = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text) {
  return String(text || '').replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}').replace(/\r?\n/g, '\\N');
}

/**
 * Converts word-level timestamps into viral ASS subtitles with active-word highlight
 * tuned for 16:9 or 9:16 and English or Nepali Devanagari scripts.
 */
export function buildAssSubtitles(timestamps = [], {
  width = 1280,
  height = 720,
  duration = 10,
  stylePreset = 'hormozi_pop',
  language = 'en'
} = {}) {
  if (stylePreset === 'none') return null;

  const isPortrait = height > width;
  const isNepali = String(language || 'en').toLowerCase().startsWith('ne');
  const words = (Array.isArray(timestamps) ? timestamps : [])
    .filter(w => w && String(w.word ?? w.expected ?? '').trim())
    .map(w => {
      const txt = String(w.word ?? w.expected).trim();
      if (/^\[.*\]$/.test(txt)) return null;
      return {
        word: (!isNepali && stylePreset === 'hormozi_pop') ? txt.toUpperCase() : txt,
        start: Math.max(0, Number(w.start) || 0),
        end: Math.max(0, Number(w.end) || 0)
      };
    })
    .filter(Boolean);

  if (!words.length) return null;

  // Group words into 4-6 word high-retention chunks
  const chunks = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    const start = cur[0].start;
    const end = Math.max(start + 0.15, cur[cur.length - 1].end);
    chunks.push({ words: cur, start, end });
    cur = [];
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = cur.length ? cur[cur.length - 1] : null;
    if (prev && (w.start - prev.end) >= 0.45) flush();
    cur.push(w);
    const joinedLen = cur.map(x => x.word).join(' ').length;
    if ((/[.!?।]$/.test(w.word) && cur.length >= 2) || cur.length >= 5 || joinedLen >= 30) {
      flush();
    }
  }
  flush();

  for (let i = 0; i < chunks.length; i++) {
    const next = chunks[i + 1];
    if (next && next.start > chunks[i].end && next.start - chunks[i].end < 0.22) {
      chunks[i].end = next.start;
    } else if (!next) {
      chunks[i].end = Math.min(duration || chunks[i].end + 0.3, chunks[i].end + 0.25);
    }
  }

  let fontName = isNepali ? 'Nirmala UI' : 'Poppins';
  let fontSize = isPortrait ? (isNepali ? 54 : 60) : (isNepali ? 46 : 50);
  let marginV = isPortrait ? 200 : 54;
  let outline = 5;
  let activeColor = '&H0000EAFF&'; // bright yellow in ASS BGR
  let activeScale = '\\fscx110\\fscy110';

  if (stylePreset === 'clean_cinema') {
    fontName = isNepali ? 'Nirmala UI' : 'Noto Serif';
    fontSize = isPortrait ? 48 : 42;
    marginV = isPortrait ? 180 : 48;
    outline = 3;
    activeColor = '&H00B7D7EA&'; // soft gold
    activeScale = '';
  } else if (stylePreset === 'nepali_gold') {
    fontName = 'Nirmala UI';
    fontSize = isPortrait ? 54 : 46;
    marginV = isPortrait ? 195 : 52;
    outline = 5;
    activeColor = '&H004DB8FF&'; // warm saffron-gold
    activeScale = '\\fscx108\\fscy108';
  }

  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Cap,${fontName},${fontSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H90000000,-1,0,0,0,100,100,0,0,1,${outline},2,2,40,40,${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
  ];

  for (const chunk of chunks) {
    const ws = chunk.words;
    for (let k = 0; k < ws.length; k++) {
      const wStart = k === 0 ? chunk.start : Math.max(chunk.start, ws[k].start);
      const nextWordStart = ws[k + 1] ? ws[k + 1].start : chunk.end;
      const wEnd = Math.max(wStart + 0.05, Math.min(chunk.end, Math.max(ws[k].end, nextWordStart)));
      const text = ws.map((w, idx) => {
        const safe = escapeAssText(w.word);
        return idx === k
          ? `{${activeScale}\\c${activeColor}}${safe}{\\fscx100\\fscy100\\c&H00FFFFFF&}`
          : safe;
      }).join(' ');
      lines.push(`Dialogue: 1,${fmtAssTime(wStart)},${fmtAssTime(wEnd)},Cap,,0,0,0,,${text}`);
    }
  }

  return lines.join('\n') + '\n';
}

/**
 * Discovers existing MP4 videos, WAV/MP3 audio, and images across all Story Studio workspaces
 * so Video Studio can pull, stitch, or polish assets from any project.
 */
export function discoverWorkspaceAssets(root) {
  const projectsDir = path.join(root, 'projects');
  if (!fs.existsSync(projectsDir)) return { videos: [], images: [], audio: [] };

  const videos = [];
  const images = [];
  const audio = [];

  const walk = (dir, projId, depth = 0) => {
    if (depth > 3) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === 'node_modules') continue;
        walk(full, projId, depth + 1);
      } else if (ent.isFile()) {
        const rel = path.relative(root, full).replace(/\\/g, '/');
        const ext = path.extname(ent.name).toLowerCase();
        const st = fs.statSync(full);
        if (ext === '.mp4' || ext === '.webm') {
          if (videos.length < 180) {
            videos.push({ project: projId, name: ent.name, relPath: rel, url: `/${rel}`, size: st.size, mtimeMs: st.mtimeMs });
          }
        } else if (ext === '.png' || ext === '.jpg' || ext === '.jpeg' || ext === '.webp') {
          if (images.length < 180) {
            images.push({ project: projId, name: ent.name, relPath: rel, url: `/${rel}`, size: st.size, mtimeMs: st.mtimeMs });
          }
        } else if (ext === '.wav' || ext === '.mp3' || ext === '.m4a') {
          if (audio.length < 120) {
            audio.push({ project: projId, name: ent.name, relPath: rel, url: `/${rel}`, size: st.size, mtimeMs: st.mtimeMs });
          }
        }
      }
    }
  };

  for (const entry of fs.readdirSync(projectsDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      walk(path.join(projectsDir, entry.name), entry.name, 0);
    }
  }

  videos.sort((a, b) => b.mtimeMs - a.mtimeMs);
  images.sort((a, b) => b.mtimeMs - a.mtimeMs);
  audio.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return { videos, images, audio };
}

export function listStudioRenders(root) {
  const dir = studioRendersDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && /\.mp4$/i.test(e.name))
    .map(e => {
      const full = path.join(dir, e.name);
      const st = fs.statSync(full);
      const capPath = `${full}.caption.txt`;
      let caption = '';
      if (fs.existsSync(capPath)) {
        try { caption = fs.readFileSync(capPath, 'utf8').trim(); } catch {}
      }
      return {
        name: e.name,
        relPath: `projects/video-studio/renders/${e.name}`,
        url: `/projects/video-studio/renders/${encodeURIComponent(e.name)}`,
        size: st.size,
        mtimeMs: st.mtimeMs,
        caption
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export function deleteStudioRender(root, filename) {
  const base = path.basename(String(filename || '').trim());
  if (!base || !/\.mp4$/i.test(base) || base.includes('..')) {
    throw new Error('A valid .mp4 filename is required.');
  }
  const full = path.join(studioRendersDir(root), base);
  if (fs.existsSync(full)) {
    fs.unlinkSync(full);
    const capPath = `${full}.caption.txt`;
    if (fs.existsSync(capPath)) { try { fs.unlinkSync(capPath); } catch {} }
    return { deleted: true, name: base };
  }
  return { deleted: false, name: base };
}

export function listStudioProjects(root) {
  const file = studioProjectsFile(root);
  if (!fs.existsSync(file)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export function saveStudioProject(root, proj) {
  if (!proj || typeof proj !== 'object') throw new Error('Project payload is required.');
  const id = sanitizeId(proj.id || proj.title || `proj-${Date.now()}`);
  const list = listStudioProjects(root).filter(p => p.id !== id);
  const record = {
    ...proj,
    id,
    updatedAt: new Date().toISOString()
  };
  list.unshift(record);
  const file = studioProjectsFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(list.slice(0, 50), null, 2), 'utf8');
  return record;
}

export function deleteStudioProject(root, id) {
  const safeId = sanitizeId(id);
  const list = listStudioProjects(root);
  const next = list.filter(p => p.id !== safeId);
  const file = studioProjectsFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next, null, 2), 'utf8');
  return { deleted: next.length < list.length, id: safeId };
}

export function generateUniversalScriptPrompt({
  topic,
  format = 'explainer_story',
  language = 'en',
  sceneCount = 6,
  speakerMode = 'single',
  speaker1 = 'Host',
  speaker2 = 'Guest',
  visualStyle = 'Storybook gouache and warm editorial illustration, no stickmen'
}) {
  const cleanTopic = String(topic || '').trim();
  if (cleanTopic.length < 2) throw new Error('Enter a topic first.');
  const count = Math.max(3, Math.min(20, Number(sceneCount) || 6));
  const langLabel = language === 'ne'
    ? 'Nepali (Devanagari script)'
    : (language === 'bilingual' ? 'Mixed Nepali (Devanagari) and English' : 'English');
  const isConv = speakerMode === 'conversation';

  const dialogueInstruction = isConv
    ? `- Write an engaging 2-speaker conversation alternating naturally between "${speaker1}" and "${speaker2}". Each scene has "speaker": "${speaker1}" or "${speaker2}" and "narration" WITHOUT repeating the speaker prefix inside narration.`
    : `- Write crisp, punchy single-narrator lines in "narration" (10-20 words per scene) for voiceover.`;

  return [
    `You are an elite short-form & YouTube documentary video director.`,
    `Create a ${count}-scene video script on: "${cleanTopic}" (format: ${format}).`,
    `Language: ${langLabel}.`,
    `Visual style for prompts: ${visualStyle}.`,
    `Rules:`,
    dialogueInstruction,
    `- "title": catchy video title (max 50 chars).`,
    `- "hook": strong 1-sentence opening hook.`,
    `- "caption": ready-to-post TikTok/Reels/YouTube description with 4-6 hashtags.`,
    `- "scenes": array of exactly ${count} objects, each with:`,
    `  - "index": 1..${count}`,
    `  - "speaker": "${isConv ? `${speaker1} or ${speaker2}` : 'Narrator'}"`,
    `  - "narration": spoken line for this scene`,
    `  - "highlightText": 2-4 key words for kinetic cards`,
    `  - "visualPrompt": 14-24 word English image/scene generation prompt in the visual style (${visualStyle}), no text, no watermark`,
    `  - "durationSec": estimated seconds (2.5 to 5.5)`,
    `Return ONLY valid compact JSON (no markdown fences, no commentary):`,
    `{"title":"...","hook":"...","caption":"...","scenes":[{"index":1,"speaker":"...","narration":"...","highlightText":"...","visualPrompt":"...","durationSec":3.5}]}`
  ].join('\n');
}

export function parseUniversalScriptJson(rawText, fallbackTopic = 'Untitled Video') {
  const cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .trim();
  const m = cleaned.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse((m ? m[0] : cleaned).replace(/,\s*([}\]])/g, '$1'));
  const rawScenes = Array.isArray(parsed?.scenes) ? parsed.scenes : [];
  if (!rawScenes.length) throw new Error('AI returned no scenes.');

  const scenes = rawScenes.map((s, idx) => ({
    index: idx + 1,
    speaker: String(s?.speaker || 'Narrator').trim() || 'Narrator',
    narration: String(s?.narration || '').trim(),
    highlightText: String(s?.highlightText || '').trim(),
    visualPrompt: String(s?.visualPrompt || '').trim() || `Editorial illustration of ${fallbackTopic}, scene ${idx + 1}, cinematic lighting, no text`,
    durationSec: Math.max(1.5, Math.min(12, Number(s?.durationSec) || 3.5))
  })).filter(s => s.narration || s.visualPrompt);

  return {
    title: String(parsed?.title || fallbackTopic).trim(),
    hook: String(parsed?.hook || '').trim(),
    caption: String(parsed?.caption || '').trim(),
    scenes
  };
}

function resolveProjectRelativePath(root, relOrAbs) {
  if (!relOrAbs) return null;
  const raw = String(relOrAbs).trim();
  if (!raw) return null;
  const candidate = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(root, raw.replace(/^\/+/, ''));
  const rootResolved = path.resolve(root);
  if (!candidate.toLowerCase().startsWith(rootResolved.toLowerCase())) {
    throw new Error('Media path must stay inside the workspace.');
  }
  return fs.existsSync(candidate) ? candidate : null;
}

function dimsForAspect(aspect = '9:16') {
  return aspect === '16:9' ? { width: 1280, height: 720 } : { width: 720, height: 1280 };
}

/**
 * Generates an audio voiceover track (and word timestamps) from the chosen engine:
 * - `gemini_single` | `gemini_conversation`
 * - `edge_single` | `edge_conversation`
 */
export async function generateStudioVoiceover({
  scenes = [],
  voiceEngine = 'gemini_single',
  voice = 'Kore',
  edgeVoice = 'en-US-AndrewMultilingualNeural',
  speakers = null,
  language = 'en',
  ffmpegBin = findFfmpegBin()
}) {
  const cleanScenes = (Array.isArray(scenes) ? scenes : []).filter(s => s && String(s.narration || '').trim());
  if (!cleanScenes.length) throw new Error('At least one scene with narration is required.');

  const isConv = voiceEngine === 'gemini_conversation' || voiceEngine === 'edge_conversation';
  const cleanSpeakers = (Array.isArray(speakers) && speakers.length >= 2)
    ? speakers.map(s => ({ speaker: String(s.speaker || 'Host').trim(), voice: String(s.voice || 'Kore').trim() }))
    : (voiceEngine === 'edge_conversation'
      ? [
        { speaker: 'Host', voice: language === 'ne' ? 'ne-NP-SagarNeural' : 'en-US-AndrewMultilingualNeural' },
        { speaker: 'Guest', voice: language === 'ne' ? 'ne-NP-HemkalaNeural' : 'en-US-AvaMultilingualNeural' }
      ]
      : [
        { speaker: 'Host', voice: 'Puck' },
        { speaker: 'Guest', voice: 'Kore' }
      ]);

  const beats = cleanScenes.map((s, idx) => ({
    beat: idx + 1,
    speaker: String(s.speaker || cleanSpeakers[idx % cleanSpeakers.length].speaker).trim(),
    narration: String(s.narration).trim()
  }));

  let ttsResult;
  if (voiceEngine === 'edge_conversation') {
    ttsResult = await synthesizeEdgeConversationTts({
      turns: beats.map(b => ({ speaker: b.speaker, text: b.narration })),
      speakers: cleanSpeakers,
      ffmpegBin
    });
  } else if (voiceEngine === 'edge_single') {
    const fullText = beats.map(b => b.narration).join(' ');
    ttsResult = await synthesizeEdgeTts({
      text: fullText,
      voice: edgeVoice,
      ffmpegBin
    });
  } else if (voiceEngine === 'gemini_conversation') {
    const prompt = beats.map((b, idx) => {
      const spk = cleanSpeakers.some(s => s.speaker.toLowerCase() === b.speaker.toLowerCase())
        ? b.speaker
        : cleanSpeakers[idx % cleanSpeakers.length].speaker;
      return `${spk}: ${b.narration}`;
    }).join('\n');
    ttsResult = await synthesizeGeminiTts({
      prompt,
      voice,
      language,
      speakers: cleanSpeakers,
      timestamps: true
    });
  } else {
    const fullText = beats.map(b => b.narration).join(' ');
    ttsResult = await synthesizeGeminiTts({
      prompt: fullText,
      voice,
      language,
      timestamps: true
    });
  }

  const timings = alignBeatsToTimestamps(beats, ttsResult.timestamps, ttsResult.duration);
  return {
    ...ttsResult,
    timings,
    isConversation: isConv
  };
}

/**
 * Renders any studio format into a polished MP4 with Intel Quick Sync (`h264_qsv` / fallback `libx264`),
 * optional auto-ducked BGM (`sidechaincompress`), EBU R128 loudness mastering (`loudnorm`),
 * and burned-in ASS word-pop subtitles.
 */
export async function renderStudioProjectMp4(root, payload = {}, log = console.log) {
  const ffmpeg = findFfmpegBin();
  const enc = await detectHardwareEncoder(ffmpeg);
  ensureProceduralAudioAssets(root);

  const format = String(payload.format || 'explainer_story');
  const aspect = payload.aspect === '16:9' ? '16:9' : '9:16';
  const { width: W, height: H } = dimsForAspect(aspect);
  const title = String(payload.title || 'Story Studio Video').trim();
  const language = String(payload.language || 'en').trim() || 'en';
  const bgmId = String(payload.bgm || 'warm_pad');
  const bgmVol = Math.max(0.03, Math.min(0.45, Number(payload.bgmVolume ?? 0.16)));
  const duckBgm = payload.duckBgm !== false;
  const normalizeAudio = payload.normalizeAudio !== false;
  const subtitlePreset = String(payload.subtitlePreset || 'hormozi_pop');
  const transitionSfx = Boolean(payload.transitionSfx);
  const projectId = sanitizeId(payload.id || title);

  const rendersDir = studioRendersDir(root);
  fs.mkdirSync(rendersDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outName = `${projectId}_${stamp}.mp4`;
  const outPath = path.join(rendersDir, outName);

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vs_render_'));
  log(`[video-studio] Rendering (${format}, ${W}x${H}, encoder=${enc.label})...`);

  const runEncodeWithFallback = async (buildArgs) => {
    if (enc.qsvAvailable) {
      try {
        await runProcess(ffmpeg, buildArgs(true), { timeoutMs: 600000 });
        return 'h264_qsv';
      } catch (qsvErr) {
        log(`[video-studio] QSV fallback to libx264 (${qsvErr.message.slice(0, 120)})`);
      }
    }
    await runProcess(ffmpeg, buildArgs(false), { timeoutMs: 600000 });
    return 'libx264';
  };

  try {
    let rawVisualMp4 = null;
    let voiceWavPath = null;
    let voiceDuration = 0;
    let wordTimestamps = [];

    if (format === 'remix_polish') {
      const srcFile = resolveProjectRelativePath(root, payload.sourceVideoPath);
      if (!srcFile) throw new Error('Source video file not found.');
      const probe = await probeMedia(srcFile, ffmpeg);
      voiceDuration = probe.duration;

      if (probe.hasAudio && subtitlePreset !== 'none') {
        try {
          wordTimestamps = await transcribeVideoAudio(srcFile, {
            ffmpegBin: ffmpeg,
            expectedText: String(payload.expectedTranscript || ''),
            duration: probe.duration,
            language: language.startsWith('ne') ? 'ne-NP' : 'en-US',
            log
          });
        } catch (err) {
          log(`[video-studio] Subtitle transcribe skipped: ${err.message}`);
        }
      }

      if (probe.hasAudio) {
        voiceWavPath = path.join(workDir, 'extracted_voice.wav');
        await runProcess(ffmpeg, [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', srcFile, '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', voiceWavPath
        ]);
      }

      // Smart reframe: blurred background fill + crisp centered foreground
      rawVisualMp4 = path.join(workDir, 'reframed.mp4');
      const reframeMode = String(payload.reframeMode || 'blur_pad');
      const vf = reframeMode === 'crop'
        ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=24`
        : `split[bg][fg];[bg]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=20:3[bgb];[fg]scale=${W}:${H}:force_original_aspect_ratio=decrease[fgb];[bgb][fgb]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=24`;
      await runEncodeWithFallback(useQsv => [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-i', srcFile, '-an', '-filter_complex', vf,
        ...videoEncodeArgs(useQsv), rawVisualMp4
      ]);
    } else if (format === 'flow_cinema') {
      const rawClips = Array.isArray(payload.clipPaths) ? payload.clipPaths : [];
      const clipFiles = rawClips.map(p => resolveProjectRelativePath(root, p)).filter(Boolean);
      if (!clipFiles.length) throw new Error('Select at least one video clip to stitch.');

      const hasVoiceNarration = Array.isArray(payload.scenes) && payload.scenes.some(s => String(s?.narration || '').trim());
      if (hasVoiceNarration) {
        const vo = await generateStudioVoiceover({
          scenes: payload.scenes,
          voiceEngine: payload.voiceEngine || 'gemini_single',
          voice: payload.voice || 'Kore',
          edgeVoice: payload.edgeVoice || 'en-US-AndrewMultilingualNeural',
          speakers: payload.speakers,
          language,
          ffmpegBin: ffmpeg
        });
        voiceWavPath = path.join(workDir, 'voiceover.wav');
        fs.writeFileSync(voiceWavPath, vo.wavBytes);
        voiceDuration = vo.duration;
        wordTimestamps = vo.timestamps || [];
      }

      const normClips = [];
      let totalClipDur = 0;
      for (let i = 0; i < clipFiles.length; i++) {
        const pInfo = await probeMedia(clipFiles[i], ffmpeg);
        totalClipDur += pInfo.duration;
        const normPath = path.join(workDir, `clip_${i}.mp4`);
        const vf = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=24`;
        await runEncodeWithFallback(useQsv => [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', clipFiles[i], '-vf', vf,
          '-c:a', 'aac', '-ar', '44100', '-ac', '2',
          ...videoEncodeArgs(useQsv), normPath
        ]);
        normClips.push({ path: normPath, duration: pInfo.duration, hasAudio: pInfo.hasAudio });
      }

      rawVisualMp4 = path.join(workDir, 'stitched.mp4');
      if (normClips.length === 1) {
        fs.copyFileSync(normClips[0].path, rawVisualMp4);
      } else {
        const concatTxt = path.join(workDir, 'concat.txt');
        fs.writeFileSync(concatTxt, normClips.map(c => `file '${c.path.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
        await runProcess(ffmpeg, [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'concat', '-safe', '0', '-i', concatTxt,
          '-c', 'copy', rawVisualMp4
        ]);
      }

      if (!voiceWavPath) {
        const stProbe = await probeMedia(rawVisualMp4, ffmpeg);
        voiceDuration = stProbe.duration;
        if (stProbe.hasAudio) {
          voiceWavPath = path.join(workDir, 'clip_audio.wav');
          await runProcess(ffmpeg, [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-i', rawVisualMp4, '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', voiceWavPath
          ]);
        }
      } else if (totalClipDur < voiceDuration) {
        // Loop stitched visual slightly if voiceover is longer than source clips
        const looped = path.join(workDir, 'stitched_loop.mp4');
        await runProcess(ffmpeg, [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-stream_loop', '-1', '-i', rawVisualMp4,
          '-t', voiceDuration.toFixed(3), '-c', 'copy', looped
        ]);
        rawVisualMp4 = looped;
      }
    } else {
      // explainer_story or local kinetic_reel
      const scenes = Array.isArray(payload.scenes) ? payload.scenes : [];
      if (!scenes.length) throw new Error('Add at least one scene before rendering.');

      const vo = await generateStudioVoiceover({
        scenes,
        voiceEngine: payload.voiceEngine || 'gemini_single',
        voice: payload.voice || 'Kore',
        edgeVoice: payload.edgeVoice || 'en-US-AndrewMultilingualNeural',
        speakers: payload.speakers,
        language,
        ffmpegBin: ffmpeg
      });
      voiceWavPath = path.join(workDir, 'voiceover.wav');
      fs.writeFileSync(voiceWavPath, vo.wavBytes);
      voiceDuration = vo.duration;
      wordTimestamps = vo.timestamps || [];

      const segPaths = [];
      const fps = 24;
      for (let i = 0; i < scenes.length; i++) {
        const sc = scenes[i];
        const segDur = Math.max(0.6, vo.timings[i]?.durationSec || sc.durationSec || 3.0);
        const frames = Math.max(12, Math.round(segDur * fps));
        const segOut = path.join(workDir, `seg_${String(i).padStart(2, '0')}.mp4`);
        const vidPath = resolveProjectRelativePath(root, sc.videoPath);
        const imgPath = resolveProjectRelativePath(root, sc.imagePath);

        if (vidPath) {
          // Use AI-generated video clip (e.g. Gemini Pro Veo or Flow clip), looping smoothly if shorter than segDur
          const clipProbe = await probeMedia(vidPath, ffmpeg);
          const vf = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${fps}`;
          const loopArgs = clipProbe.duration < segDur ? ['-stream_loop', '-1'] : [];
          await runEncodeWithFallback(useQsv => [
            '-y', '-hide_banner', '-loglevel', 'error',
            ...loopArgs, '-i', vidPath,
            '-vf', vf, '-t', segDur.toFixed(3), '-an',
            ...videoEncodeArgs(useQsv), segOut
          ]);
        } else if (imgPath) {
          // Gentle hardware-friendly Ken Burns alternating zoom-in / zoom-out
          const zoomExpr = i % 2 === 0
            ? `min(zoom+0.0012,1.12)`
            : `if(eq(on,1),1.12,max(1.0,zoom-0.0012))`;
          const vf = `scale=${W * 2}:${H * 2}:force_original_aspect_ratio=increase,crop=${W * 2}:${H * 2},zoompan=z='${zoomExpr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=${fps},setsar=1`;
          await runEncodeWithFallback(useQsv => [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-loop', '1', '-i', imgPath,
            '-vf', vf, '-t', segDur.toFixed(3), '-an',
            ...videoEncodeArgs(useQsv), segOut
          ]);
        } else {
          // Clean dark studio gradient card when scene has no image (great for kinetic reels)
          const palette = ['#12131f', '#191326', '#111d24', '#221519', '#141c17'];
          const bgHex = palette[i % palette.length];
          await runEncodeWithFallback(useQsv => [
            '-y', '-hide_banner', '-loglevel', 'error',
            '-f', 'lavfi', '-i', `color=c=${bgHex}:s=${W}x${H}:r=${fps}:d=${segDur.toFixed(3)}`,
            '-an', ...videoEncodeArgs(useQsv), segOut
          ]);
        }
        segPaths.push(segOut);
      }

      const concatTxt = path.join(workDir, 'seg_concat.txt');
      fs.writeFileSync(concatTxt, segPaths.map(p => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
      rawVisualMp4 = path.join(workDir, 'scenes_joined.mp4');
      await runProcess(ffmpeg, [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'concat', '-safe', '0', '-i', concatTxt,
        '-c', 'copy', rawVisualMp4
      ]);
    }

    // Build ASS subtitles if enabled & timestamps exist
    let assPath = null;
    if (subtitlePreset !== 'none' && wordTimestamps.length > 0) {
      const assText = buildAssSubtitles(wordTimestamps, {
        width: W,
        height: H,
        duration: voiceDuration || 10,
        stylePreset: subtitlePreset,
        language
      });
      if (assText) {
        assPath = path.join(workDir, 'captions.ass');
        fs.writeFileSync(assPath, assText, 'utf8');
      }
    }

    // Mix final audio: Voiceover + Auto-Ducked BGM + Transition SFX + EBU R128 loudnorm
    const bgmEntry = BGM_PRESETS.find(b => b.id === bgmId);
    const bgmPath = bgmEntry?.file ? path.join(studioAudioAssetsDir(root), bgmEntry.file) : null;
    const whooshPath = transitionSfx ? path.join(studioAudioAssetsDir(root), 'whoosh.wav') : null;

    const finalInputs = ['-i', rawVisualMp4];
    let nextInputIdx = 1;
    let voiceIdx = -1;
    let bgmIdx = -1;
    let sfxIdx = -1;

    if (voiceWavPath && fs.existsSync(voiceWavPath)) {
      finalInputs.push('-i', voiceWavPath);
      voiceIdx = nextInputIdx++;
    }
    if (bgmPath && fs.existsSync(bgmPath)) {
      finalInputs.push('-stream_loop', '-1', '-i', bgmPath);
      bgmIdx = nextInputIdx++;
    }
    if (whooshPath && fs.existsSync(whooshPath) && voiceDuration > 1.5) {
      finalInputs.push('-i', whooshPath);
      sfxIdx = nextInputIdx++;
    }

    const filterParts = [];
    const fontsDirEsc = escapeFilterPath(root);
    const vFilter = assPath
      ? `[0:v]ass='${escapeFilterPath(assPath)}':fontsdir='${fontsDirEsc}'[vout]`
      : `[0:v]null[vout]`;
    filterParts.push(vFilter);

    let audioLabel = null;
    if (voiceIdx >= 0 && bgmIdx >= 0) {
      filterParts.push(`[${voiceIdx}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[va]`);
      filterParts.push(`[${bgmIdx}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=${bgmVol.toFixed(2)}[ba]`);
      if (duckBgm) {
        filterParts.push(`[va]asplit=2[va1][va2]`);
        filterParts.push(`[ba][va1]sidechaincompress=threshold=0.025:ratio=6:attack=40:release=320[ducked]`);
        filterParts.push(`[va2][ducked]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amix0]`);
      } else {
        filterParts.push(`[va][ba]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amix0]`);
      }
      audioLabel = '[amix0]';
    } else if (voiceIdx >= 0) {
      filterParts.push(`[${voiceIdx}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[amix0]`);
      audioLabel = '[amix0]';
    } else if (bgmIdx >= 0) {
      filterParts.push(`[${bgmIdx}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=${bgmVol.toFixed(2)}[amix0]`);
      audioLabel = '[amix0]';
    }

    if (sfxIdx >= 0 && audioLabel) {
      filterParts.push(`[${sfxIdx}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=0.35[sfx]`);
      filterParts.push(`${audioLabel}[sfx]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[amix1]`);
      audioLabel = '[amix1]';
    }

    if (audioLabel && normalizeAudio) {
      filterParts.push(`${audioLabel}loudnorm=I=-14:TP=-1.5:LRA=11[aout]`);
      audioLabel = '[aout]';
    }

    let usedEncoder = 'copy';
    const needsVideoReencode = Boolean(assPath);
    if (!needsVideoReencode && !audioLabel) {
      fs.copyFileSync(rawVisualMp4, outPath);
    } else {
      usedEncoder = await runEncodeWithFallback(useQsv => {
        const args = [
          '-y', '-hide_banner', '-loglevel', 'error',
          ...finalInputs,
          '-filter_complex', filterParts.join(';'),
          '-map', '[vout]'
        ];
        if (audioLabel) {
          args.push('-map', audioLabel, '-c:a', 'aac', '-b:a', '160k', '-shortest');
        } else {
          args.push('-an');
        }
        if (needsVideoReencode) {
          args.push(...videoEncodeArgs(useQsv));
        } else {
          args.push('-c:v', 'copy');
        }
        args.push('-movflags', '+faststart', outPath);
        return args;
      });
    }

    const st = fs.statSync(outPath);
    const captionText = String(payload.caption || `${title}\n\n${payload.hook || ''}`).trim();
    if (captionText) {
      try { fs.writeFileSync(`${outPath}.caption.txt`, captionText, 'utf8'); } catch {}
    }

    log(`[video-studio] Render ready: ${outName} (${(st.size / (1024 * 1024)).toFixed(2)} MB via ${usedEncoder})`);
    return {
      ok: true,
      filename: outName,
      relPath: `projects/video-studio/renders/${outName}`,
      videoUrl: `/projects/video-studio/renders/${encodeURIComponent(outName)}`,
      size: st.size,
      duration: voiceDuration,
      encoder: usedEncoder,
      wordCount: wordTimestamps.length,
      caption: captionText
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}
