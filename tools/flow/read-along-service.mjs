// "Read-along" video maker: a static text image + a silent, looping teacher cut-out.
//
// Layers (9:16, 1080x1920):
//   1. blurred copy of the text image (background)
//   2. the ORIGINAL text image, untouched, with a highlight bar that steps down line by line
//   3. a looping green-screen teacher clip, keyed out, standing under the image
// The teacher never speaks; the text is never touched by AI, so it stays 100% readable.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
export const READ_ALONG_PROJECT = 'read-along';
export const TEACHER_CODE = 'TEACHER';

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'buffer', maxBuffer: 1 << 28, ...opts });
  if (r.status !== 0) {
    throw new Error(`${cmd} failed: ${(r.stderr || Buffer.alloc(0)).toString().split('\n').slice(-12).join('\n')}`);
  }
  return r.stdout;
}

export function probeSize(file) {
  const out = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,duration', '-of', 'json', file]).toString();
  const s = JSON.parse(out).streams[0];
  return { width: s.width, height: s.height, duration: Number(s.duration) || 0 };
}

/** Pure function: groups per-row "ink" counts into text lines [{y0,y1}] (inclusive). */
export function groupLines(rowInk, { minInk = 2, maxGap = 7, minHeight = 12, skipTop = 6 } = {}) {
  const lines = [];
  let cur = null;
  let gap = 0;
  for (let y = skipTop; y < rowInk.length; y++) {
    if (rowInk[y] >= minInk) {
      if (!cur) cur = { y0: y, y1: y };
      cur.y1 = y;
      gap = 0;
    } else if (cur && ++gap > maxGap) {
      lines.push(cur);
      cur = null;
      gap = 0;
    }
  }
  if (cur) lines.push(cur);
  return lines.filter(l => l.y1 - l.y0 + 1 >= minHeight);
}

/** Finds text lines of a text image by looking for dark pixels (coloured watermarks are ignored). */
export function detectTextLines(imageFile) {
  const { width, height } = probeSize(imageFile);
  const raw = run('ffmpeg', ['-v', 'error', '-i', imageFile, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  const rowInk = new Array(height).fill(0);
  for (let y = 0; y < height; y++) {
    let n = 0;
    const base = y * width * 3;
    for (let x = 0; x < width; x++) {
      const i = base + x * 3;
      if (raw[i] < 110 && raw[i + 1] < 110 && raw[i + 2] < 110) n++;
    }
    rowInk[y] = n;
  }
  return { width, height, lines: groupLines(rowInk) };
}

/** Reads the top-left pixel of a clip's first frame; that is the green-screen colour. */
export function sampleKeyColor(videoFile) {
  const raw = run('ffmpeg', ['-v', 'error', '-i', videoFile, '-frames:v', '1', '-vf', 'crop=8:8:4:4,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  return '0x' + [...raw.subarray(0, 3)].map(v => v.toString(16).padStart(2, '0')).join('');
}

/** Auto-trims frozen/static frames at the start and end of a Flow clip, then cross-fades tail into head. */
export function makeLoopable(inFile, outFile, seam = 0.35, { trimStart = null, trimEnd = null } = {}) {
  const { duration } = probeSize(inFile);
  let startSec = trimStart;
  let endSec = trimEnd !== null ? Math.max(1.5, duration - trimEnd) : null;

  // Auto-detect static head/tail by sampling low-res 4fps grayscale frames and measuring frame-to-frame diff.
  if (startSec === null || endSec === null) {
    const sampleFps = 4, sw = 64, sh = 112, frameBytes = sw * sh;
    const raw = run('ffmpeg', ['-v', 'error', '-i', inFile, '-vf', `fps=${sampleFps},scale=${sw}:${sh},format=gray`, '-f', 'rawvideo', '-']);
    const nFrames = Math.floor(raw.length / frameBytes);
    const diffs = [];
    for (let i = 1; i < nFrames; i++) {
      let sum = 0;
      const a = (i - 1) * frameBytes, b = i * frameBytes;
      for (let p = 0; p < frameBytes; p++) sum += Math.abs(raw[a + p] - raw[b + p]);
      diffs.push(sum / frameBytes);
    }
    const maxDiff = Math.max(...diffs, 0.001);
    const thresh = Math.max(0.45, maxDiff * 0.22);
    let firstActive = diffs.findIndex(d => d >= thresh);
    let lastActive = diffs.length - 1;
    while (lastActive > firstActive && diffs[lastActive] < thresh) lastActive--;
    if (firstActive < 0) { firstActive = 0; lastActive = diffs.length - 1; }
    if (startSec === null) startSec = Math.max(0, firstActive / sampleFps);
    if (endSec === null) endSec = Math.min(duration, (lastActive + 1.5) / sampleFps);
  }

  const active = Math.max(1.5, endSec - startSec);
  const f = Math.min(seam, active / 4);
  const s0 = startSec;
  const s1 = startSec + f;
  const s2 = startSec + active - f;
  const s3 = startSec + active;
  const graph = [
    `[0:v]split=3[h][m][t]`,
    `[h]trim=${f2(s0)}:${f2(s1)},setpts=PTS-STARTPTS[h1]`,
    `[m]trim=${f2(s1)}:${f2(s2)},setpts=PTS-STARTPTS[m1]`,
    `[t]trim=${f2(s2)}:${f2(s3)},setpts=PTS-STARTPTS[t1]`,
    `[t1][h1]xfade=transition=fade:duration=${f2(f)}:offset=0[bl]`,
    `[bl][m1]concat=n=2:v=1:a=0[v]`
  ].join(';');
  run('ffmpeg', ['-y', '-v', 'error', '-i', inFile, '-filter_complex', graph, '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', '24', outFile]);
  return { file: outFile, startSec, endSec, loopDuration: active - f };
}

/** Renders each calm caption as a crisp transparent PNG using Chrome so Devanagari shapes perfectly and auto-fits width. */
async function renderCaptionPngs(captions, width, height, workDir) {
  const { chromium } = await import('playwright-core');
  const chrome = process.env.FLOW_CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
      html,body{margin:0;padding:0;width:${width}px;height:${height}px;background:transparent;
        display:flex;align-items:center;justify-content:center;overflow:hidden;}
      .cap{font-family:'Noto Sans Devanagari','Nirmala UI','Mangal',sans-serif;
        font-size:44px;font-weight:700;color:#FFFDF5;text-align:center;white-space:nowrap;
        padding:0 24px;text-shadow:0 3px 10px rgba(0,0,0,0.88), 0 0 3px rgba(0,0,0,0.95);}
    </style></head><body><div class="cap" id="c"></div></body></html>`);
    const files = [];
    for (let i = 0; i < captions.length; i++) {
      await page.evaluate(({ msg, maxW }) => {
        const el = document.getElementById('c');
        el.textContent = msg;
        let size = 44;
        el.style.fontSize = size + 'px';
        while (el.scrollWidth > maxW && size > 24) {
          size -= 2;
          el.style.fontSize = size + 'px';
        }
      }, { msg: captions[i], maxW: width - 36 });
      const outPng = path.join(workDir, `cap_${i}.png`);
      await page.screenshot({ path: outPng, omitBackground: true });
      files.push(outPng);
    }
    return files;
  } finally {
    await browser.close();
  }
}

/** Highlight schedule: one [start,end] window per line. */
export function buildSchedule(lineCount, { intro = 1.2, perLine = 1.5, outro = 1.2 } = {}) {
  const windows = [];
  for (let i = 0; i < lineCount; i++) windows.push([intro + i * perLine, intro + (i + 1) * perLine]);
  return { windows, total: intro + lineCount * perLine + outro };
}

const f2 = n => Number(n).toFixed(3);

export async function composeReadAlong({
  textImage, teacherVideo, outFile,
  width = 1080, height = 1920,
  textWidth = 1000, textTop = 28,
  teacherHeight = 720, teacherShiftX = 0,
  duration = 0, perCaption = 1.8,
  captions = [],
  music = '', seam = 0.35, trimStart = null, trimEnd = null,
  keyColor = '', similarity = 0.16, blend = 0.07,
  log = console.log
}) {
  if (!fs.existsSync(textImage)) throw new Error(`Text image not found: ${textImage}`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'read-along-'));
  try {
    const { width: iw, height: ih } = probeSize(textImage);
    const scale = textWidth / iw;
    const textHeight = Math.round(ih * scale);

    let loopClip = teacherVideo;
    let teacherSec = Number(duration) || 25;
    if (teacherVideo) {
      if (seam > 0) {
        const res = makeLoopable(teacherVideo, path.join(work, 'teacher_loop.mp4'), seam, { trimStart, trimEnd });
        loopClip = res.file;
        log(`Teacher active motion auto-trimmed to ${res.startSec.toFixed(2)}s–${res.endSec.toFixed(2)}s (${res.loopDuration.toFixed(2)}s continuous loop, frozen ends removed).`);
      }
      teacherSec = probeSize(loopClip).duration || 3.4;
    }
    const key = keyColor || (teacherVideo ? sampleKeyColor(teacherVideo) : '0x00ff00');
    log(`Green-screen key colour ${key}.`);

    const capList = Array.isArray(captions)
      ? captions.map(s => String(s || '').trim()).filter(Boolean)
      : String(captions || '').split('|').map(s => s.trim()).filter(Boolean);
    const capHeight = 84;
    const gapTop = textTop + textHeight;
    const teacherTop = height - teacherHeight;
    const capY = Math.round(gapTop + Math.max(4, (teacherTop - gapTop - capHeight) / 2));

    let capPngs = [];
    if (capList.length) {
      capPngs = await renderCaptionPngs(capList, width, capHeight, work);
      log(`Rendered ${capPngs.length} fact captions from image.`);
    }

    // Pre-render the static composite (blurred background + sharp untouched text card) ONCE.
    const baseBmp = path.join(work, 'base.bmp');
    const padX = Math.round((width - textWidth) / 2);
    run('ffmpeg', [
      '-y', '-v', 'error', '-i', textImage,
      '-filter_complex',
      `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},gblur=sigma=45,eq=brightness=-0.18:saturation=1.15[bg];` +
      `[0:v]scale=${textWidth}:${textHeight}[txt];` +
      `[bg][txt]overlay=${padX}:${textTop}[out]`,
      '-map', '[out]', '-frames:v', '1', baseBmp
    ]);

    // Step 1: Render ONE seamless teacher cycle (base + keyed teacher, ~3.8s).
    const fps = 24;
    const cycleFrames = Math.max(1, Math.ceil(teacherSec * fps));
    const cycleMp4 = path.join(work, 'cycle.mp4');
    const cycleArgs = ['-y', '-v', 'error', '-i', baseBmp];
    const cycleParts = [`[0:v]loop=loop=${cycleFrames}:size=1:start=0,setpts=N/(${fps}*TB),format=yuv420p[l1]`];
    let cLast = 'l1';
    if (loopClip) {
      cycleArgs.push('-i', loopClip);
      cycleParts.push(`[1:v]chromakey=${key}:${similarity}:${blend},despill=type=green:mix=0.6:expand=0,scale=-2:${teacherHeight}[tea]`);
      cycleParts.push(`[${cLast}][tea]overlay=x=(W-w)/2+${teacherShiftX}:y=H-h:shortest=1[l2]`);
      cLast = 'l2';
    }
    cycleParts.push(`[${cLast}]format=yuv420p[vout]`);
    cycleArgs.push(
      '-filter_complex', cycleParts.join(';'), '-map', '[vout]',
      '-t', f2(teacherSec), '-r', String(fps), '-an',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '19', '-pix_fmt', 'yuv420p',
      cycleMp4
    );
    log(`Rendering seamless ${teacherSec.toFixed(2)}s teacher cycle...`);
    run('ffmpeg', cycleArgs, { cwd: work });

    // Step 2: Stream-copy repeat teacher cycle to cover all captions (or target duration).
    const neededSec = capPngs.length ? Math.max(Number(duration) || 0, capPngs.length * (Number(perCaption) || 1.8)) : (Number(duration) || 25);
    const repeats = Math.max(1, Math.ceil(neededSec / teacherSec));
    const total = repeats * teacherSec;
    const listFile = path.join(work, 'concat.txt');
    fs.writeFileSync(listFile, Array.from({ length: repeats }, () => `file '${cycleMp4.replace(/\\/g, '/')}'`).join('\n') + '\n');
    const loopedMp4 = path.join(work, 'looped.mp4');
    run('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listFile, '-c:v', 'copy', loopedMp4], { cwd: work });

    // Step 3: Build a lightweight 24fps caption-strip video from the PNGs (only 1080x84!), then overlay once onto loopedMp4.
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    if (capPngs.length) {
      const slotSec = total / capPngs.length;
      const capListFile = path.join(work, 'caps.txt');
      const capLines = [];
      for (const p of capPngs) {
        capLines.push(`file '${p.replace(/\\/g, '/')}'`);
        capLines.push(`duration ${f2(slotSec)}`);
      }
      capLines.push(`file '${capPngs[capPngs.length - 1].replace(/\\/g, '/')}'`);
      fs.writeFileSync(capListFile, capLines.join('\n') + '\n');

      const finalArgs = ['-y', '-v', 'error', '-i', loopedMp4, '-f', 'concat', '-safe', '0', '-i', capListFile];
      if (music) finalArgs.push('-stream_loop', '-1', '-i', music);
      else finalArgs.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo');
      finalArgs.push(
        '-filter_complex', `[0:v][1:v]overlay=0:${capY}:shortest=1,format=yuv420p[vout]`,
        '-map', '[vout]', '-map', '2:a:0',
        '-t', f2(total), '-r', String(fps),
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '19', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart',
        path.resolve(outFile)
      );
      log(`Overlaying ${capPngs.length} fact lines (${slotSec.toFixed(2)}s each, total ${total.toFixed(1)}s)...`);
      run('ffmpeg', finalArgs, { cwd: work });
    } else {
      const finalArgs = ['-y', '-v', 'error', '-i', loopedMp4];
      if (music) finalArgs.push('-stream_loop', '-1', '-i', music);
      else finalArgs.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo');
      finalArgs.push(
        '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k',
        '-t', f2(total), '-shortest', '-movflags', '+faststart',
        path.resolve(outFile)
      );
      run('ffmpeg', finalArgs, { cwd: work });
    }

    log(`Saved ${outFile} (${(fs.statSync(outFile).size / 1e6).toFixed(1)} MB, ${total.toFixed(1)}s, ${repeats}x pause-free loop).`);
    return { file: outFile, seconds: total, repeats };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

export const TEACHER_STILL_PROMPT = [
  'The same teacher from the reference image, shown waist-up and facing the camera, standing straight.',
  'Her RIGHT hand is raised and pointing upward toward the top of the frame, her left hand relaxed.',
  'Warm, gentle closed-mouth smile, looking at the camera.',
  'Plain flat solid chroma-key green background (#00B140), perfectly uniform, no shadows on the background, no classroom, no props.',
  'Even soft studio lighting, sharp focus, full head and hands inside the frame, vertical 9:16 composition.'
].join(' ');

export const TEACHER_LOOP_PROMPT = [
  'Locked-off static camera, no zoom, no pan, solid flat green background stays unchanged.',
  'The teacher stays in place, gently points upward toward the top of the frame with her right hand, then looks into the camera,',
  'gives a warm closed-mouth smile with a slow encouraging nod, then returns exactly to the starting pose.',
  'Subtle natural breathing and blinking only. Her mouth stays closed. She does not speak. No audio, no text, no other people.'
].join(' ');

/**
 * Uses Flow to make the green-screen still and the looping teacher clip.
 * Returns { still, loop } file paths inside outDir.
 */
export async function generateTeacherLoop({
  teacherImage, outDir, flowProject = 'Read Along Teacher', preferredAccount = 'mukesh.inaruwa@gmail.com',
  videoModel = 'Omni 1.2 Flash', duration = '6s', resolution = '720p', log = console.log
}) {
  const { generateImage, generateFrameVideo } = await import('./flow-video.mjs');
  const { saveWorkspaceCharacter, resolveRequiredCharacters } = await import('./flow-characters.mjs');
  fs.mkdirSync(outDir, { recursive: true });

  saveWorkspaceCharacter(ROOT, READ_ALONG_PROJECT, {
    code: TEACHER_CODE, name: 'Teacher',
    refPrompt: 'Young Nepali woman teacher with long dark hair, pink embroidered kurta with white dupatta.',
    imageBuffer: fs.readFileSync(teacherImage), ext: path.extname(teacherImage) || '.jpg'
  });
  const requiredCharacters = resolveRequiredCharacters(ROOT, READ_ALONG_PROJECT, [TEACHER_CODE]);

  const still = path.join(outDir, 'teacher_green_still.jpg');
  if (!fs.existsSync(still)) {
    log('Generating green-screen teacher still in Flow (Nano Banana 3)...');
    await generateImage({
      prompt: TEACHER_STILL_PROMPT, outFile: still, model: 'Nano Banana 3', aspect: '9:16',
      flowProject, project: READ_ALONG_PROJECT, charProject: READ_ALONG_PROJECT,
      characterConsistency: true, requiredCharacters, preferredAccount, log
    });
  } else log(`Reusing existing still ${still}`);

  const loop = path.join(outDir, 'teacher_loop_raw.mp4');
  if (!fs.existsSync(loop)) {
    log('Generating looping teacher clip in Flow (Frames mode, start frame = end frame)...');
    await generateFrameVideo({
      prompt: TEACHER_LOOP_PROMPT, outFile: loop, model: videoModel, aspect: '9:16', duration, resolution,
      upscale: 'off', preferredAccount, startFile: still, endFile: still, flowProject, log
    });
  } else log(`Reusing existing clip ${loop}`);
  return { still, loop };
}
