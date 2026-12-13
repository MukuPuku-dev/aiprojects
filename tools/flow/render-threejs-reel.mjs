import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { findFfmpegExe } from './fb-downloader-service.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OVERLAY_RENDER_PY = path.join(HERE, 'render_reel_overlay.py');

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

function resolveDimensions(aspectRatio) {
  if (aspectRatio === '16:9') return { width: 1920, height: 1080 };
  if (aspectRatio === '1:1') return { width: 1080, height: 1080 };
  return { width: 1080, height: 1920 };
}

function renderGlobalOverlayPng(spec) {
  if (!fs.existsSync(OVERLAY_RENDER_PY)) return false;
  execFileSync('python', [OVERLAY_RENDER_PY, JSON.stringify(spec)], {
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 20000,
    windowsHide: true,
  });
  return fs.existsSync(spec.outPath);
}

/**
 * Deterministic virtual-clock init script injected before the Three.js page runs.
 * - If the page exposes `window.renderFrame(tSec)` or `window.seekTo(tSec)`, we call it directly.
 * - Otherwise, we drive `requestAnimationFrame` + `performance.now()` + `Date.now()` at exact 1/fps steps!
 */
const VIRTUAL_CLOCK_INIT = `
(() => {
  const origPerfNow = performance.now.bind(performance);
  const origDateNow = Date.now.bind(Date);
  const startWall = origDateNow();
  let virtualMs = 0;
  let rafId = 1;
  let rafQueue = new Map();

  Object.defineProperty(window, '__VIRTUAL_CLOCK__', {
    value: {
      active: true,
      getMs: () => virtualMs,
      stepTo: (targetMs) => {
        virtualMs = targetMs;
        const cbs = Array.from(rafQueue.values());
        rafQueue.clear();
        for (const fn of cbs) {
          try { fn(virtualMs); } catch (e) { console.error('[threejs-frame]', e); }
        }
      },
      pendingCount: () => rafQueue.size,
    },
    configurable: true,
  });

  performance.now = () => virtualMs;
  Date.now = () => startWall + Math.floor(virtualMs);
  window.requestAnimationFrame = (cb) => {
    const id = rafId++;
    rafQueue.set(id, cb);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    rafQueue.delete(id);
  };
})();
`;

export async function renderThreeJsTemplateToMp4({
  templateUrl,
  outputPath,
  aspectRatio = '9:16',
  durationSec = 15,
  fps = 30,
  audioPath = '',
  globalOverlay = null,
  log = () => {},
}) {
  const { width, height } = resolveDimensions(aspectRatio);
  const safeFps = Math.max(24, Math.min(60, Math.round(Number(fps) || 30)));
  const safeDur = Math.max(2, Math.min(180, Number(durationSec) || 15));
  const totalFrames = Math.max(1, Math.round(safeDur * safeFps));
  const ff = findFfmpegExe() || 'ffmpeg';
  const executablePath = findBrowserExecutable();

  log(`Starting GPU Three.js render: ${width}x${height} @ ${safeFps}fps · ${safeDur}s (${totalFrames} frames)`);
  if (executablePath) log(`Browser: ${path.basename(executablePath)}`);

  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
    args: [
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--use-gl=angle',
      '--enable-accelerated-2d-canvas',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--hide-scrollbars',
      `--window-size=${width},${height}`,
    ],
  });

  let overlayPngPath = '';
  let ffProc = null;
  let ffStderr = '';

  try {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(String(err?.message || err)));
    page.on('console', msg => {
      if (msg.type() === 'error') pageErrors.push(msg.text());
    });

    await page.addInitScript(VIRTUAL_CLOCK_INIT);
    log(`Loading Three.js template: ${templateUrl}`);
    await page.goto(templateUrl, { waitUntil: 'networkidle', timeout: 45000 });

    // Give ES module imports / WebGL shader compilation a brief settle moment
    await page.waitForTimeout(900);

    // Warm up 2 frames so textures/shaders compile before frame 0
    await page.evaluate(() => {
      if (typeof window.renderFrame === 'function') window.renderFrame(0);
      else if (typeof window.seekTo === 'function') window.seekTo(0);
      else if (window.__VIRTUAL_CLOCK__) window.__VIRTUAL_CLOCK__.stepTo(0);
    });
    await page.waitForTimeout(250);

    const hasDirectHook = await page.evaluate(() =>
      typeof window.renderFrame === 'function' || typeof window.seekTo === 'function'
    );
    log(hasDirectHook
      ? 'Detected deterministic window.renderFrame(t) hook — stepping exact frame timestamps ✓'
      : 'Using virtual clock rAF stepping — stepping exact 1/fps frames ✓'
    );

    // Optional Global POV text overlay PNG
    if (globalOverlay?.enabled && String(globalOverlay.text || '').trim()) {
      overlayPngPath = path.join(path.dirname(outputPath), '_threejs_global_ov.png');
      try {
        renderGlobalOverlayPng({
          text: String(globalOverlay.text).trim(),
          width,
          height,
          position: globalOverlay.position || 'top',
          style: globalOverlay.style || 'white-box',
          fontSize: Number(globalOverlay.fontSize) || 52,
          outPath: overlayPngPath,
        });
        log(`Prepared Global POV text overlay ("${String(globalOverlay.text).trim().slice(0, 42)}") ✓`);
      } catch (ovErr) {
        log(`Note: Could not prepare POV overlay (${ovErr.message})`);
        overlayPngPath = '';
      }
    }

    // Build FFmpeg command accepting JPEG frames on stdin
    const ffArgs = [
      '-y', '-loglevel', 'error',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-framerate', String(safeFps),
      '-i', '-',
    ];

    const hasAudio = Boolean(audioPath && fs.existsSync(audioPath));
    const hasOverlay = Boolean(overlayPngPath && fs.existsSync(overlayPngPath));

    let nextInputIdx = 1;
    let audioIdx = -1;
    let ovIdx = -1;
    if (hasAudio) {
      ffArgs.push('-i', audioPath);
      audioIdx = nextInputIdx++;
    }
    if (hasOverlay) {
      ffArgs.push('-i', overlayPngPath);
      ovIdx = nextInputIdx++;
    }

    if (hasOverlay) {
      ffArgs.push('-filter_complex', `[0:v][${ovIdx}:v]overlay=0:0:format=auto[vout]`, '-map', '[vout]');
    } else {
      ffArgs.push('-map', '0:v:0');
    }

    if (hasAudio) {
      ffArgs.push('-map', `${audioIdx}:a:0`, '-c:a', 'aac', '-b:a', '192k', '-shortest');
    }

    ffArgs.push(
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      outputPath
    );

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    ffProc = spawn(ff, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    ffProc.stderr.on('data', d => { ffStderr += d.toString(); });
    const ffDone = new Promise((resolve, reject) => {
      ffProc.on('error', reject);
      ffProc.on('close', code => (code === 0 ? resolve() : reject(new Error(ffStderr || `ffmpeg exited ${code}`))));
    });

    const cdp = await context.newCDPSession(page);
    const t0 = Date.now();
    let lastLogAt = 0;

    for (let f = 0; f < totalFrames; f++) {
      const tSec = f / safeFps;
      const tMs = tSec * 1000;
      await page.evaluate(({ sec, ms }) => {
        if (typeof window.renderFrame === 'function') {
          window.renderFrame(sec);
        } else if (typeof window.seekTo === 'function') {
          window.seekTo(sec);
        } else if (window.__VIRTUAL_CLOCK__) {
          window.__VIRTUAL_CLOCK__.stepTo(ms);
        }
      }, { sec: tSec, ms: tMs });

      // Fast direct CDP screenshot (significantly faster than page.screenshot() per frame!)
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 92,
      });
      const buf = Buffer.from(data, 'base64');
      if (!ffProc.stdin.write(buf)) {
        await new Promise(r => ffProc.stdin.once('drain', r));
      }

      const now = Date.now();
      if (f === 0 || f === totalFrames - 1 || now - lastLogAt >= 1500) {
        lastLogAt = now;
        const pct = Math.round(((f + 1) / totalFrames) * 100);
        const elapsed = Math.max(0.1, (now - t0) / 1000);
        const capFps = ((f + 1) / elapsed).toFixed(1);
        log(`Rendering frame ${f + 1}/${totalFrames} (${pct}%) · ${capFps} fps capture`);
      }
    }

    ffProc.stdin.end();
    await ffDone;
    await cdp.detach().catch(() => {});

    if (pageErrors.length) {
      log(`Note (${pageErrors.length} page console warnings/errors): ${pageErrors[0].slice(0, 180)}`);
    }

    const sizeMb = (fs.statSync(outputPath).size / 1e6).toFixed(2);
    const totalSec = ((Date.now() - t0) / 1000).toFixed(1);
    log(`✓ Rendered Three.js MP4 -> ${path.basename(outputPath)} (${sizeMb} MB in ${totalSec}s${hasAudio ? ' + Original Audio' : ''})!`);
    return { outputPath, sizeMb: Number(sizeMb), totalFrames, renderSeconds: Number(totalSec) };
  } finally {
    if (overlayPngPath && fs.existsSync(overlayPngPath)) {
      try { fs.unlinkSync(overlayPngPath); } catch {}
    }
    await browser.close().catch(() => {});
  }
}
