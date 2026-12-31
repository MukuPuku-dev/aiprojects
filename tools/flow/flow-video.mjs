import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { FLOW_URL, SELECTORS as S } from './selectors.mjs';
import { ensureAccount, ensureCredits, readAccountList } from './flow-accounts.mjs';
import { PRO_UPSCALE_ACCOUNTS } from './flow-settings.mjs';
import { attachCharactersToPrompt, ensureCharactersInFlow } from './flow-characters.mjs';
import { ensureFlowProject } from './flow-project.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const LOG_DIR = path.join(HERE, 'logs');
const CHROME = process.env.FLOW_CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.FLOW_DEBUG_PORT || 9222);
const ENDPOINT = process.env.FLOW_CDP_URL || `http://127.0.0.1:${PORT}`;
const SIBLING_PROFILE = path.resolve(ROOT, '..', 'katahari-books', '.flow-profile');
const PROFILE = process.env.FLOW_PROFILE_DIR
  || (fs.existsSync(SIBLING_PROFILE) ? SIBLING_PROFILE : path.join(ROOT, '.flow-profile'));

const sleep = ms => new Promise(r => setTimeout(r, ms));
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

export async function connect(log) {
  try { return await chromium.connectOverCDP(ENDPOINT, { timeout: 5000 }); } catch {}
  if (!fs.existsSync(CHROME)) throw new Error(`Chrome not found at ${CHROME}. Set FLOW_CHROME_PATH.`);
  fs.mkdirSync(PROFILE, { recursive: true });
  log(`Starting Chrome with the Flow profile (${PROFILE})...`);
  spawn(CHROME, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', FLOW_URL],
    { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    try { return await chromium.connectOverCDP(ENDPOINT, { timeout: 3000 }); } catch {}
  }
  throw new Error('Chrome started but the debug port did not open. Close other Chrome windows that use this profile and retry.');
}

async function findFlowPage(browser) {
  const pages = browser.contexts().flatMap(c => c.pages());
  let page = pages.find(p => S.pageUrl.test(p.url()));
  if (!page) {
    page = await browser.contexts()[0].newPage();
    await page.goto(FLOW_URL, { waitUntil: 'domcontentloaded' });
  }
  if (/accounts\.google\./.test(page.url())) throw new Error('Google sign-in is showing. Sign in in the Flow Chrome window, then retry.');
  try {
    const cdp = await page.context().newCDPSession(page);
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
    await cdp.detach().catch(() => {});
  } catch {}
  await page.bringToFront().catch(() => {});
  return page;
}

async function setRadio(page, locator, label) {
  const radio = locator.first();
  await radio.waitFor({ state: 'visible', timeout: 10000 }).catch(() => { throw new Error(`Flow setting not found: ${label}.`); });
  if ((await radio.getAttribute('aria-checked')) !== 'true') {
    await radio.click();
    await page.waitForTimeout(400);
  }
  if ((await radio.getAttribute('aria-checked')) !== 'true') throw new Error(`Flow did not select ${label}.`);
}

async function ensureDirectPromptMode(page) {
  const agentClose = page.locator('flow-agent-panel button[aria-label="Close"], flow-agent-panel button[aria-label*="Close" i], flow-agent-panel button[aria-label*="Collapse" i], flow-agent-panel button:has-text("right_panel_close")').first();
  if (await agentClose.isVisible().catch(() => false)) {
    await agentClose.click().catch(() => {});
    await page.waitForTimeout(300);
  }
  const activeAgentSwitch = page.locator('flow-prompt-box flow-agent-mode-switch button[aria-pressed="true"], button[aria-label="Flow agent" i][aria-pressed="true"]').first();
  if (await activeAgentSwitch.isVisible().catch(() => false)) {
    await activeAgentSwitch.click().catch(() => {});
    await page.waitForTimeout(300);
  }
  const trigger = page.locator(`flow-prompt-box ${S.settingsTrigger}`).first();
  if (!(await trigger.isVisible().catch(() => false))) {
    const agentChip = page.locator(S.agentModeSwitch).first();
    if (await agentChip.isVisible().catch(() => false)) {
      await agentChip.click().catch(() => {});
      await page.waitForTimeout(300);
    }
  }
}

async function openSettingsPanel(page) {
  await ensureDirectPromptMode(page);
  const modelButton = page.locator(S.modelFamilyButton).first();
  if (!(await modelButton.isVisible().catch(() => false))) {
    const trigger = page.locator(`flow-prompt-box ${S.settingsTrigger}, ${S.settingsTrigger}`).filter({ visible: true }).first();
    await trigger.click();
  }
  await modelButton.waitFor({ state: 'visible', timeout: 15000 });
  return modelButton;
}

function normalizeModelLabel(text) {
  return String(text || '')
    .split(/\r?\n/)[0]
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function selectModel(page, modelButton, model, { fallbackPattern = null, log = console.log } = {}) {
  if (!model) return;
  const targetLower = model.trim().toLowerCase();
  const effectiveFallback = fallbackPattern
    || (/nano\s*banana/i.test(model) ? /nano\s*banana/i : null)
    || (/omni\s*1\.\d+\s*flash/i.test(model) ? /omni.*flash/i : null);
  const matchesTarget = label => normalizeModelLabel(label).toLowerCase().startsWith(targetLower);
  const matchesAny = label => matchesTarget(label) || (effectiveFallback ? effectiveFallback.test(normalizeModelLabel(label)) : false);

  const currentLabel = await modelButton.innerText().catch(() => '');
  if (matchesTarget(currentLabel)) return;

  await modelButton.click();
  const preferredItem = page.getByRole('menuitem', { name: S.modelMenuItem(model) }).first();
  if (await preferredItem.isVisible({ timeout: 2500 }).catch(() => false)) {
    await preferredItem.click();
    await page.waitForTimeout(500);
    if (matchesTarget(await modelButton.innerText().catch(() => ''))) return;
  }

  if (effectiveFallback) {
    const items = page.getByRole('menuitem');
    await items.first().waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    const count = await items.count().catch(() => 0);
    const candidates = [];
    for (let i = 0; i < count; i++) {
      const loc = items.nth(i);
      if (!(await loc.isVisible().catch(() => false))) continue;
      const ariaDisabled = (await loc.getAttribute('aria-disabled').catch(() => null)) === 'true';
      if (ariaDisabled) continue;
      const text = await loc.innerText().catch(() => '');
      const clean = normalizeModelLabel(text);
      if (effectiveFallback.test(clean)) candidates.push({ loc, clean });
    }
    if (candidates.length) {
      // Prefer the last matching item (Flow lists newer Nano Banana versions last, e.g. 2 Lite -> 2.1 -> 3).
      const chosen = candidates.find(c => c.clean.toLowerCase().startsWith(targetLower)) || candidates[candidates.length - 1];
      log(`Selecting Flow model "${chosen.clean}" (preferred: ${model})...`);
      await chosen.loc.click();
      await page.waitForTimeout(500);
      if (matchesAny(await modelButton.innerText().catch(() => ''))) return;
    }
  }

  await page.keyboard.press('Escape').catch(() => {});
  throw new Error(`Flow did not select model ${model}.`);
}

async function setAspect(page, aspect, log = console.log) {
  const escaped = String(aspect || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exactRe = new RegExp(`\\b${escaped}\\b`);

  // New Flow UI (Dec 2026+): <flow-aspect-ratio-menu> dropdown button opening [role="menuitemradio"] items.
  const trigger = page.locator(S.aspectMenuTrigger).filter({ visible: true }).first();
  if (await trigger.isVisible({ timeout: 1500 }).catch(() => false)) {
    const readCurrent = async () => {
      const aria = (await trigger.getAttribute('aria-label').catch(() => '')) || '';
      const txt = (await trigger.innerText().catch(() => '')) || '';
      return `${aria} ${txt}`;
    };
    if (exactRe.test(await readCurrent())) {
      log(`Flow aspect ratio already ${aspect}.`);
      return;
    }
    await trigger.click();
    const menuItem = page.locator('.cdk-overlay-container [role="menuitemradio"], .cdk-overlay-container [role="menuitem"]')
      .filter({ hasText: S.aspectMenuItem(aspect) })
      .filter({ visible: true })
      .first();
    await menuItem.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {
      throw new Error(`Flow setting not found: aspect ${aspect}.`);
    });
    await menuItem.click();
    await page.waitForTimeout(350);
    if (!exactRe.test(await readCurrent())) {
      throw new Error(`Flow did not select aspect ${aspect}.`);
    }
    log(`Flow aspect ratio set to ${aspect}.`);
    return;
  }

  // Legacy Flow UI: inline [role="radio"] buttons for 16:9 / 9:16.
  await setRadio(page, page.getByRole('radio', { name: S.aspectRadio(aspect) }), `aspect ${aspect}`);
}

async function setDuration(page, duration, log = console.log) {
  const radio = page.getByRole('radio', { name: S.durationRadio(duration) }).first();
  if (await radio.isVisible({ timeout: 1200 }).catch(() => false)) {
    await setRadio(page, radio, `duration ${duration}`);
    return;
  }

  // Omni 1.2 Flash uses a Material slider (.duration-slider-section) whose <input type="range">
  // uses a 0-based index (e.g. min=0..max=7 mapping to 3 sec..10 sec). Always derive the offset
  // dynamically from the displayed `.duration-slider-value` ("7 sec") vs input.value (4).
  const slider = page.locator(
    '.cdk-overlay-container .duration-slider input[type="range"], .cdk-overlay-container input[type="range"][aria-label="Length"], .cdk-overlay-container input[type="range"], .cdk-overlay-container [role="slider"]'
  ).first();
  const hasSlider = (await slider.count().catch(() => 0)) > 0;
  if (!hasSlider) {
    // Model has a fixed duration with no radio or slider control.
    return;
  }

  const targetSec = parseInt(String(duration), 10) || 8;
  const readSliderState = async () => page.evaluate(() => {
    const overlay = document.querySelector('.cdk-overlay-container') || document.body;
    const section = overlay.querySelector('.duration-slider-section') || overlay;
    const el = section.querySelector('input[type="range"], [role="slider"]')
      || overlay.querySelector('input[type="range"], [role="slider"]');
    if (!el) return null;
    const parseNum = v => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
    const rawVal = parseNum(el.value) ?? parseNum(el.getAttribute('aria-valuenow'));
    const rawMin = parseNum(el.min) ?? parseNum(el.getAttribute('aria-valuemin')) ?? 0;
    const rawMax = parseNum(el.max) ?? parseNum(el.getAttribute('aria-valuemax')) ?? 7;
    const valEl = section.querySelector('.duration-slider-value');
    const valText = valEl ? valEl.innerText : (section.innerText || '');
    const secMatch = valText.match(/(\d+)\s*sec/i);
    const displayedSec = secMatch ? Number(secMatch[1]) : null;
    const offset = (displayedSec !== null && rawVal !== null) ? (displayedSec - rawVal) : 0;
    return {
      rawVal,
      rawMin,
      rawMax,
      displayedSec,
      offset,
      minSec: rawMin + offset,
      maxSec: rawMax + offset,
      tag: el.tagName
    };
  });

  let state = await readSliderState();
  if (!state) return;
  const clampedSec = Math.max(state.minSec, Math.min(state.maxSec, targetSec));
  const targetRaw = Math.max(state.rawMin, Math.min(state.rawMax, clampedSec - state.offset));
  if (state.displayedSec === clampedSec) {
    log(`Flow Length slider already at ${clampedSec} sec.`);
    return;
  }

  // Strategy A: Native HTMLInputElement value setter + input/change events using the exact slider index
  if (state.tag === 'INPUT') {
    await page.evaluate(nextRaw => {
      const overlay = document.querySelector('.cdk-overlay-container') || document.body;
      const input = overlay.querySelector('.duration-slider input[type="range"], input[type="range"][aria-label="Length"], input[type="range"]');
      if (!input) return;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(input, String(nextRaw));
      else input.value = String(nextRaw);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, targetRaw);
    await page.waitForTimeout(250);
    state = await readSliderState();
    if (state?.displayedSec === clampedSec) {
      log(`Flow Length slider set to ${clampedSec} sec (index ${targetRaw}).`);
      return;
    }
  }

  // Strategy B: Focus slider and step with ArrowRight / ArrowLeft until displayedSec matches clampedSec
  await slider.focus().catch(async () => { await slider.click({ force: true }).catch(() => {}); });
  for (let step = 0; step < 20; step++) {
    state = await readSliderState();
    if (!state || state.displayedSec === null || state.displayedSec === clampedSec) break;
    await page.keyboard.press(state.displayedSec < clampedSec ? 'ArrowRight' : 'ArrowLeft');
    await page.waitForTimeout(150);
  }
  state = await readSliderState();
  if (state?.displayedSec === clampedSec) {
    log(`Flow Length slider set to ${clampedSec} sec (keyboard).`);
    return;
  }

  // Strategy C: Direct click on the mat-slider track at the exact index ratio
  const track = page.locator('.cdk-overlay-container .duration-slider, .cdk-overlay-container mat-slider').first();
  const box = await track.boundingBox().catch(() => null);
  if (box && box.width > 10 && state && state.rawMax > state.rawMin) {
    const ratio = (targetRaw - state.rawMin) / (state.rawMax - state.rawMin);
    const clickX = box.x + Math.max(2, Math.min(box.width - 2, box.width * ratio));
    const clickY = box.y + box.height / 2;
    await page.mouse.click(clickX, clickY);
    await page.waitForTimeout(250);
    state = await readSliderState();
  }

  if (state?.displayedSec !== clampedSec) {
    throw new Error(`Flow Length slider stayed at ${state?.displayedSec ?? 'unknown'} sec instead of ${clampedSec} sec.`);
  }
  log(`Flow Length slider set to ${clampedSec} sec (track click).`);
}

export function shouldUpscaleForAccount(upscale = 'auto', accountEmail = '') {
  if (upscale === true || upscale === 'on') return true;
  if (upscale === false || upscale === 'off') return false;
  const email = String(accountEmail || '').trim().toLowerCase();
  return PRO_UPSCALE_ACCOUNTS.includes(email);
}

async function setResolution(page, resolution, log = console.log) {
  if (!resolution) return;
  const radio = page.getByRole('radio', { name: new RegExp('^' + resolution.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i') }).first();
  if (!(await radio.isVisible({ timeout: 1200 }).catch(() => false))) return;
  await setRadio(page, radio, `resolution ${resolution}`);
  log(`Flow resolution set to ${resolution}.`);
}

async function configure(page, { model, aspect, duration, resolution }, log = console.log) {
  const modelButton = await openSettingsPanel(page);
  await setRadio(page, page.getByRole('radio', { name: S.videoModeRadio }), 'Video mode');
  await selectModel(page, modelButton, model, { log });
  const ingRadio = page.getByRole('radio', { name: S.ingredientsRadio }).first();
  if (await ingRadio.isVisible({ timeout: 1000 }).catch(() => false)) {
    await setRadio(page, ingRadio, 'Ingredients mode');
  }
  await setAspect(page, aspect, log);
  await setResolution(page, resolution, log);
  await setDuration(page, duration, log);
  await setRadio(page, page.getByRole('radio', { name: S.singleRadio }), 'x1 output count');
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(200);
}

async function configureImage(page, { model, aspect }, log = console.log) {
  const modelButton = await openSettingsPanel(page);
  await setRadio(page, page.getByRole('radio', { name: S.imageModeRadio }), 'Image mode');
  await selectModel(page, modelButton, model, { log });
  await setAspect(page, aspect, log);
  await setRadio(page, page.getByRole('radio', { name: S.singleRadio }), 'x1 output count');
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(200);
}

async function downloadVideo(page, src) {
  try {
    const base64 = await page.evaluate(async url => {
      const response = await fetch(url);
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const bytes = new Uint8Array(await (await response.blob()).arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(binary);
    }, src);
    return Buffer.from(base64, 'base64');
  } catch {
    const response = await page.context().request.get(src, { timeout: 180000 });
    if (!response.ok()) throw new Error('Video download failed with HTTP ' + response.status());
    return await response.body();
  }
}

function checkAspect(width, height, aspect) {
  const [w, h] = aspect.split(':').map(Number);
  if (Math.abs(width / height - w / h) / (w / h) > 0.08) {
    throw new Error(`Flow returned ${width}x${height}, expected ${aspect}.`);
  }
}

async function saveViaVideoElement(page, outFile, aspect, log) {
  const handle = await page.waitForFunction(selector => {
    const video = document.querySelector(selector);
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight || !video.currentSrc) return false;
    return { src: video.currentSrc, width: video.videoWidth, height: video.videoHeight };
  }, S.videoPlayer, { timeout: 60000 });
  const result = await handle.jsonValue();
  await handle.dispose();

  checkAspect(result.width, result.height, aspect);
  const bytes = await downloadVideo(page, result.src);
  if (!bytes.length) throw new Error('Flow returned an empty video.');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, bytes);
  log(`Saved ${outFile} (${result.width}x${result.height}).`);
  return { file: outFile, width: result.width, height: result.height };
}

async function readElementDims(page, selector, wProp, hProp) {
  return page.evaluate(({ selector, wProp, hProp }) => {
    const el = document.querySelector(selector);
    const width = el?.[wProp];
    const height = el?.[hProp];
    return width && height ? { width, height } : null;
  }, { selector, wProp, hProp }).catch(() => null);
}

async function pickDownloadMenuItem(page, { wantUpscale = false, preferTargetRes = '720p', log = console.log } = {}) {
  const items = page.getByRole('menuitem');
  await items.first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  const count = await items.count().catch(() => 0);
  if (!count) return { clicked: false, upscaled: false, label: '' };

  const entries = [];
  for (let i = 0; i < count; i++) {
    const loc = items.nth(i);
    if (!(await loc.isVisible().catch(() => false))) continue;
    const text = ((await loc.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    const ariaDisabled = (await loc.getAttribute('aria-disabled').catch(() => null)) === 'true';
    const hasUpgrade = /\bUpgrade\b/i.test(text);
    const isUpscaled = /\bUpscaled\b/i.test(text);
    const isOriginal = S.downloadOriginalItem.test(text);
    entries.push({ i, loc, text, disabled: ariaDisabled || hasUpgrade, isUpscaled, isOriginal });
  }

  if (wantUpscale) {
    const unlockedUpscaled = entries.filter(e => e.isUpscaled && !e.disabled);
    if (unlockedUpscaled.length) {
      // Prefer 720p Upscaled when generated at 360p (or 1080p Upscaled if that's what's unlocked)
      const preferred = unlockedUpscaled.find(e => new RegExp(preferTargetRes, 'i').test(e.text))
        || unlockedUpscaled.find(e => /1080p/i.test(e.text))
        || unlockedUpscaled[0];
      log(`Pro upscale available — clicking "${preferred.text}" before downloading…`);
      await preferred.loc.click();
      return { clicked: true, upscaled: true, label: preferred.text };
    }
    log('No unlocked Upscaled option in Download menu (non-Pro account or already max); downloading Original size.');
  }

  const orig = entries.find(e => e.isOriginal && !e.disabled) || entries.find(e => !e.disabled && !/GIF/i.test(e.text));
  if (orig) {
    await orig.loc.click();
    return { clicked: true, upscaled: false, label: orig.text };
  }
  return { clicked: false, upscaled: false, label: '' };
}

async function fetchBytesInPage(page, url) {
  if (!url) return null;
  // 1. Try Playwright's APIRequestContext (shares browser cookies) for http(s) URLs
  if (/^https?:\/\//i.test(url)) {
    try {
      const res = await page.request.get(url, { timeout: 30000 });
      if (res.ok()) {
        const buf = await res.body();
        if (buf && buf.length > 0) return buf;
      }
    } catch {}
  }
  // 2. Try in-page fetch (works for blob: URLs and same-origin authenticated media)
  try {
    const b64 = await page.evaluate(async targetUrl => {
      const r = await fetch(targetUrl, { credentials: 'include' });
      if (!r.ok) return null;
      const blob = await r.blob();
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const s = String(reader.result || '');
          const idx = s.indexOf(',');
          resolve(idx >= 0 ? s.slice(idx + 1) : s);
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    }, url);
    if (b64) {
      const buf = Buffer.from(b64, 'base64');
      if (buf.length > 0) return buf;
    }
  } catch {}
  return null;
}

async function saveDownloadResiliently(page, dl, outFile, log, fallbackSelector = '') {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  try {
    await dl.saveAs(outFile);
    if (fs.existsSync(outFile) && fs.statSync(outFile).size > 0) return;
  } catch (saveErr) {
    log(`download.saveAs failed (${saveErr.message}); recovering media via fallback...`);
  }

  // Fallback 1: fetch directly from download URL (handles CDP temp-artifact ENOENT)
  const dlUrl = (() => { try { return dl.url(); } catch { return ''; } })();
  let buf = await fetchBytesInPage(page, dlUrl);

  // Fallback 2: read directly from the visible media preview element (e.g. Flow image preview)
  if ((!buf || !buf.length) && fallbackSelector) {
    const src = await page.locator(fallbackSelector).first()
      .evaluate(el => el.currentSrc || el.src || '')
      .catch(() => '');
    buf = await fetchBytesInPage(page, src);
  }

  if (buf && buf.length > 0) {
    fs.writeFileSync(outFile, buf);
    log(`Recovered download via direct media fetch (${buf.length} bytes).`);
    return;
  }

  // Fallback 3: check Chrome's default Downloads folder if another CDP client reset download behavior
  const suggested = (() => { try { return dl.suggestedFilename(); } catch { return ''; } })();
  if (suggested) {
    const candidate = path.join(os.homedir(), 'Downloads', path.basename(suggested));
    try {
      if (fs.existsSync(candidate)) {
        const st = fs.statSync(candidate);
        if (st.size > 0 && (Date.now() - st.mtimeMs) < 120000) {
          fs.copyFileSync(candidate, outFile);
          log(`Recovered download from Downloads folder: ${candidate}`);
          return;
        }
      }
    } catch {}
  }

  // Final retry of saveAs to surface a clean error if all fallbacks failed
  await dl.saveAs(outFile);
}

async function downloadViaMenu(page, outFile, aspect, dims, emptyMessage, log, { wantUpscale = false, resolution = '360p', fallbackSelector = '' } = {}) {
  if (dims) checkAspect(dims.width, dims.height, aspect);

  const timeoutMs = wantUpscale ? 240000 : 60000;
  const downloadPromise = page.waitForEvent('download', { timeout: timeoutMs });
  await page.locator(S.downloadMediaButton).first().click();

  const preferTargetRes = resolution === '360p' ? '720p' : '1080p';
  const dl = await Promise.race([
    downloadPromise,
    pickDownloadMenuItem(page, { wantUpscale, preferTargetRes, log }).then(() => downloadPromise)
  ]);

  await saveDownloadResiliently(page, dl, outFile, log, fallbackSelector);
  if (!fs.existsSync(outFile) || !fs.statSync(outFile).size) {
    throw new Error(emptyMessage);
  }
  const sizeLabel = dims ? ` (${dims.width}x${dims.height})` : '';
  log(`Saved ${outFile}${sizeLabel}.`);
  return { file: outFile, width: dims?.width ?? null, height: dims?.height ?? null };
}

export async function saveOpenedVideo(page, outFile, aspect, log = console.log, { wantUpscale = false, resolution = '360p' } = {}) {
  const player = page.locator(S.videoPlayer).first();
  const downloadBtn = page.locator(S.downloadMediaButton).first();
  await Promise.any([
    player.waitFor({ state: 'attached', timeout: 30000 }),
    downloadBtn.waitFor({ state: 'visible', timeout: 30000 })
  ]).catch(() => {
    throw new Error('Timed out waiting for the generated video player or download button.');
  });

  // When upscaling is requested and Download media button is visible, use the Download menu so Flow upscales first!
  if (wantUpscale && await downloadBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    const dims = await readElementDims(page, S.editorCanvas, 'width', 'height');
    try {
      return await downloadViaMenu(page, outFile, aspect, dims, 'Flow returned an empty video.', log, { wantUpscale: true, resolution });
    } catch (upErr) {
      log(`Upscale download failed (${upErr.message}); falling back to direct video save...`);
      await page.keyboard.press('Escape').catch(() => {});
      if (await player.count() > 0) return saveViaVideoElement(page, outFile, aspect, log);
      throw upErr;
    }
  }

  // New Flow video editor renders <video aria-label="Video preview"> without a direct currentSrc (MSE/canvas);
  // prefer direct video element only when it already exposes a direct src, otherwise use the Download media menu immediately.
  const hasDirectVideoSrc = await page.evaluate(selector => {
    const v = document.querySelector(selector);
    return Boolean(v && v.currentSrc && !v.currentSrc.startsWith('blob:'));
  }, S.videoPlayer).catch(() => false);

  if (hasDirectVideoSrc) {
    try {
      return await saveViaVideoElement(page, outFile, aspect, log);
    } catch (directErr) {
      if (!(await downloadBtn.isVisible().catch(() => false))) throw directErr;
      log(`Direct video read failed (${directErr.message}); falling back to Download media menu...`);
    }
  }
  const dims = await readElementDims(page, S.editorCanvas, 'width', 'height');
  return downloadViaMenu(page, outFile, aspect, dims, 'Flow returned an empty video.', log, { wantUpscale, resolution });
}

export async function saveOpenedImage(page, outFile, aspect, log = console.log) {
  const downloadBtn = page.locator(S.downloadMediaButton).first();
  await downloadBtn.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {
    throw new Error('Timed out waiting for the generated image download button.');
  });
  const dims = await readElementDims(page, S.imagePreview, 'naturalWidth', 'naturalHeight');
  return downloadViaMenu(page, outFile, aspect, dims, 'Flow returned an empty image.', log, { fallbackSelector: S.imagePreview });
}

const normalizePrompt = text => text.replace(/\s+/g, ' ').trim();

function promptsMatch(openedText, targetPrompt) {
  const a = normalizePrompt(openedText);
  const b = normalizePrompt(targetPrompt);
  if (!a || !b) return false;
  if (a === b) return true;
  // Handle Flow UI truncation or minor trailing formatting differences on long prompts
  const cleanA = a.replace(/\.{3}$|…$/, '').trim();
  if (cleanA.length >= 48 && b.startsWith(cleanA)) return true;
  if (a.length >= 100 && b.length >= 100 && a.slice(0, 100) === b.slice(0, 100)) return true;
  return false;
}

async function readOpenedPrompt(page, promptElement) {
  let txt = await promptElement.innerText().catch(() => '');
  if (!txt || txt.trim().endsWith('...') || txt.trim().endsWith('…')) {
    const expandBtn = page.locator(S.expandPromptButton).first();
    if (await expandBtn.isVisible().catch(() => false)) {
      await expandBtn.click().catch(() => {});
      await page.waitForTimeout(250);
      txt = await promptElement.innerText().catch(() => txt);
    }
  }
  return txt;
}

async function openNewMedia(page, thumbnailSelector, previousThumbnails, prompt, label, timeout) {
  const seen = new Set(previousThumbnails);
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const handle = await page.waitForFunction(({ selector, seen }) => {
      const image = [...document.querySelectorAll(selector)].find(el =>
        el.src && !seen.includes(el.src) && el.getClientRects().length > 0
      );
      return image ? image.src : false;
    }, { selector: thumbnailSelector, seen: [...seen] }, { timeout: Math.max(1, deadline - Date.now()), polling: 2000 });
    const src = await handle.jsonValue();
    await handle.dispose();
    seen.add(src);
    const thumbnail = page.locator(thumbnailSelector).filter({ visible: true });
    const idx = await thumbnail.evaluateAll((els, target) => els.findIndex(el => el.src === target), src).catch(() => -1);
    if (idx < 0) continue;
    const clicked = await thumbnail.nth(idx).click({ timeout: 5000 }).then(() => true, () => false);
    if (!clicked) continue;
    const promptElement = page.locator(S.videoPrompt).first();
    await promptElement.waitFor({ state: 'visible', timeout: 30000 });
    if (promptsMatch(await readOpenedPrompt(page, promptElement), prompt)) return;
    await page.goBack({ waitUntil: 'domcontentloaded' });
  }
  throw new Error(`Timed out waiting for the generated Flow ${label}.`);
}

export function openNewVideo(page, previousThumbnails, prompt, timeout = 900000) {
  return openNewMedia(page, S.videoThumbnail, previousThumbnails, prompt, 'video', timeout);
}

export function openNewImage(page, previousThumbnails, prompt, timeout = 300000) {
  return openNewMedia(page, S.imageThumbnail, previousThumbnails, prompt, 'image', timeout);
}

async function diagnose(page, label, error) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  const base = path.join(LOG_DIR, `${stamp()}-${label}`);
  await page.screenshot({ path: base + '.png' }).catch(() => {});
  const info = await page.evaluate(() => ({
    url: location.href,
    videos: document.querySelectorAll('video').length,
    flowTags: [...new Set([...document.querySelectorAll('*')].map(e => e.tagName.toLowerCase()).filter(t => t.startsWith('flow-')))]
  })).catch(() => ({}));
  fs.writeFileSync(base + '.json', JSON.stringify({ error: String(error && error.message || error), ...info }, null, 2));
  return base;
}

async function findExistingMatchingMedia(page, thumbnailSelector, prompt, log) {
  const target = normalizePrompt(prompt);
  if (!target) return false;
  const thumbs = page.locator(thumbnailSelector).filter({ visible: true });
  const count = Math.min(15, await thumbs.count().catch(() => 0));
  if (!count) return false;
  log(`Checking ${count} existing clip(s) in this Flow project before regenerating...`);
  for (let i = 0; i < count; i++) {
    const clicked = await thumbs.nth(i).click({ timeout: 5000 }).then(() => true, () => false);
    if (!clicked) continue;
    const promptEl = page.locator(S.videoPrompt).first();
    const visible = await promptEl.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false);
    if (visible) {
      const txt = await readOpenedPrompt(page, promptEl);
      if (promptsMatch(txt, prompt)) {
        log('Found already-generated matching clip in Flow — downloading without regenerating ✓');
        return true;
      }
    }
    await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(400);
  }
  return false;
}

async function runGeneration({ checkCredits, preferredAccount = '', minCredits, configurePage, thumbnailSelector, waitOpen, saveOpened, summary, prompt, flowProject, project = '', charProject = '', characterConsistency = false, requiredCharacters = [], reuseExisting = false, log }) {
  const browser = await connect(log);
  let page;
  try {
    page = await findFlowPage(browser);
    let activeAccount = null;
    if (checkCredits) activeAccount = await ensureCredits(page, { accounts: readAccountList(), preferredAccount, ...(minCredits ? { minCredits } : {}), log });
    else if (preferredAccount) activeAccount = await ensureAccount(page, { preferredAccount, log });
    await ensureFlowProject(page, flowProject, { log });
    await ensureDirectPromptMode(page);
    if (reuseExisting) {
      const reused = await findExistingMatchingMedia(page, thumbnailSelector, prompt, log);
      if (reused) {
        const result = await saveOpened(page, activeAccount);
        await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
        return result;
      }
    }
    await configurePage(page);
    if (characterConsistency && requiredCharacters.length) {
      await ensureCharactersInFlow(page, { root: ROOT, project: charProject || project, characters: requiredCharacters, log });
      await configurePage(page);
    }
    if (characterConsistency && requiredCharacters.length) {
      await attachCharactersToPrompt(page, { characters: requiredCharacters, log });
    }

    const box = page.locator(S.promptBox).first();
    await box.waitFor({ state: 'visible', timeout: 15000 });
    await box.fill(prompt);

    const before = await page.locator(thumbnailSelector).evaluateAll(images => images.map(image => image.src).filter(Boolean));
    const submit = page.locator(S.submitButton).first();
    await submit.waitFor({ state: 'visible', timeout: 15000 });
    if (await submit.isDisabled()) throw new Error('Start generation is disabled after filling the prompt. Check Flow settings.');

    log(`Submitting to Flow (${summary})...`);
    await submit.click();

    await waitOpen(page, before);
    const result = await saveOpened(page, activeAccount);
    await page.goBack({ waitUntil: 'domcontentloaded' });
    return result;
  } catch (err) {
    if (page) {
      const base = await diagnose(page, 'failure', err);
      err.message += ` Diagnostics: ${base}`;
    }
    throw err;
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * Generates one video in Flow (or directly via Gemini Pro Veo in debug Chrome when selected
 * or when all Google Flow accounts are out of daily credits) and saves it to outFile.
 */
export async function generateVideo({ prompt, outFile, model, aspect, duration, resolution = '360p', upscale = 'auto', flowProject, project = '', characterConsistency = false, requiredCharacters = [], preferredAccount = '', reuseExisting = false, log = console.log }) {
  if (model === 'Gemini Pro (Browser Veo)') {
    const { generateVideoInGeminiBrowser } = await import('./gemini-browser.mjs');
    return generateVideoInGeminiBrowser({ prompt, outFile, aspect, preferredAccount, log });
  }
  try {
    return await runGeneration({
      checkCredits: true,
      preferredAccount,
      configurePage: page => configure(page, { model, aspect, duration, resolution }, log),
      thumbnailSelector: S.videoThumbnail,
      waitOpen: (page, before) => openNewVideo(page, before, prompt),
      saveOpened: (page, activeAccount) => {
        const wantUpscale = shouldUpscaleForAccount(upscale, activeAccount?.email || '');
        return saveOpenedVideo(page, outFile, aspect, log, { wantUpscale, resolution });
      },
      summary: `${model}, ${aspect}, ${duration}, ${resolution}${upscale !== 'off' ? ` (upscale:${upscale})` : ''}`,
      prompt, flowProject, project, characterConsistency, requiredCharacters, reuseExisting, log
    });
  } catch (err) {
    if (/No Flow account has at least \d+ credits/i.test(err.message)) {
      log('Flow daily credits exhausted — automatically falling back to Gemini Pro (Browser Veo)...');
      const { generateVideoInGeminiBrowser } = await import('./gemini-browser.mjs');
      return generateVideoInGeminiBrowser({ prompt, outFile, aspect, preferredAccount, log });
    }
    throw err;
  }
}

/**
 * Generates one image in Flow and saves it to outFile without checking credits or switching accounts.
 */
export function generateImage({ prompt, outFile, model = '', aspect = '9:16', flowProject, project = '', charProject = '', characterConsistency = false, requiredCharacters = [], preferredAccount = '', log = console.log }) {
  return runGeneration({
    checkCredits: false,
    preferredAccount,
    configurePage: page => configureImage(page, { model, aspect }, log),
    thumbnailSelector: S.imageThumbnail,
    waitOpen: (page, before) => openNewImage(page, before, prompt),
    saveOpened: page => saveOpenedImage(page, outFile, aspect, log),
    summary: `Image${model ? `, ${model}` : ''}, ${aspect}`,
    prompt, flowProject, project, charProject, characterConsistency, requiredCharacters, log
  });
}

/**
 * Generates/syncs episode cast characters in Flow and saves them to the episode's workspace.
 */
export async function generateCharactersInFlow({ flowProject, charProject, characters = [], log = console.log }) {
  if (!characters.length) return { count: 0 };
  const browser = await connect(log);
  let page;
  try {
    page = await findFlowPage(browser);
    await ensureFlowProject(page, flowProject, { log });
    await ensureDirectPromptMode(page);
    await ensureCharactersInFlow(page, { root: ROOT, project: charProject, characters, log });
    return { count: characters.length };
  } catch (err) {
    if (page) {
      const base = await diagnose(page, 'char-failure', err);
      err.message += ` Diagnostics: ${base}`;
    }
    throw err;
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * Generates multiple Flow images in parallel by keeping up to `concurrency` (default 10, max 12) prompts
 * in flight simultaneously and saving each image as soon as its tile completes.
 */
export async function generateImageBatch({
  items = [],
  model = '',
  aspect = '16:9',
  flowProject,
  preferredAccount = '',
  charProject = '',
  characters = [],
  concurrency = 10,
  shouldStop = () => false,
  onProgress = () => {},
  onItemSaved = () => {},
  log = console.log
}) {
  const pending = (Array.isArray(items) ? items : []).filter(it => it && it.prompt && it.outFile && !fs.existsSync(it.outFile));
  if (!pending.length) {
    return { saved: [], skipped: items.length, file: items[0]?.outFile || '' };
  }

  const maxParallel = Math.max(1, Math.min(12, Number(concurrency) || 10));
  const browser = await connect(log);
  let page;
  const saved = [];

  try {
    page = await findFlowPage(browser);
    if (preferredAccount) {
      await ensureAccount(page, { preferredAccount, log });
    }
    await ensureFlowProject(page, flowProject, { log });
    await ensureDirectPromptMode(page);
    await configureImage(page, { model, aspect }, log);
    if (characters.length && charProject) {
      onProgress({ phase: 'characters', inFlight: 0, remaining: pending.length, savedCount: 0 });
      await ensureCharactersInFlow(page, { root: ROOT, project: charProject, characters, log });
      await configureImage(page, { model, aspect }, log);
    }

    const before = await page.locator(S.imageThumbnail).evaluateAll(imgs => imgs.map(i => i.src).filter(Boolean));
    const seen = new Set(before);
    const inFlight = new Map();
    const inFlightCount = () => {
      let n = 0;
      for (const arr of inFlight.values()) n += arr.length;
      return n;
    };

    let deadline = Date.now() + 300000;

    while ((pending.length > 0 && !shouldStop()) || inFlightCount() > 0) {
      // 1. Top up Flow's active queue up to `maxParallel` simultaneous image prompts.
      while (!shouldStop() && pending.length > 0 && inFlightCount() < maxParallel) {
        const next = pending[0];
        if (Array.isArray(next.characters) && next.characters.length > 0) {
          await attachCharactersToPrompt(page, { characters: next.characters, log });
        }
        const box = page.locator(S.promptBox).first();
        await box.waitFor({ state: 'visible', timeout: 15000 });
        await box.fill(next.prompt);

        const submit = page.locator(S.submitButton).first();
        await submit.waitFor({ state: 'visible', timeout: 10000 });
        if (await submit.isDisabled()) {
          await sleep(900);
          if (await submit.isDisabled()) {
            if (inFlightCount() > 0) break;
            throw new Error('Start generation is disabled after filling the prompt. Check Flow settings.');
          }
        }

        pending.shift();
        const key = normalizePrompt(next.prompt);
        if (!inFlight.has(key)) inFlight.set(key, []);
        inFlight.get(key).push(next);

        log(`Submitting beat ${next.day} to Flow (${inFlightCount()}/${maxParallel} parallel, ${pending.length} queued)...`);
        await submit.click();
        deadline = Date.now() + 300000;
        onProgress({ phase: 'generating', inFlight: inFlightCount(), remaining: pending.length, savedCount: saved.length, lastDay: next.day });
        await sleep(750);
      }

      if (inFlightCount() === 0) break;

      // 2. Wait for the next newly finished image thumbnail, match its prompt, and save immediately.
      while (inFlightCount() > 0) {
        if (Date.now() >= deadline) {
          throw new Error(`Timed out waiting for ${inFlightCount()} in-flight Flow image(s).`);
        }
        const handle = await page.waitForFunction(({ selector, seenList }) => {
          const image = [...document.querySelectorAll(selector)].find(el =>
            el.src && !seenList.includes(el.src) && el.getClientRects().length > 0
          );
          return image ? image.src : false;
        }, { selector: S.imageThumbnail, seenList: [...seen] }, { timeout: Math.max(1000, deadline - Date.now()), polling: 1500 });

        const src = await handle.jsonValue();
        await handle.dispose();
        seen.add(src);

        const thumbnail = page.locator(S.imageThumbnail).filter({ visible: true });
        const idx = await thumbnail.evaluateAll((els, target) => els.findIndex(el => el.src === target), src).catch(() => -1);
        if (idx < 0) continue;

        const clicked = await thumbnail.nth(idx).click({ timeout: 5000 }).then(() => true, () => false);
        if (!clicked) continue;

        const promptElement = page.locator(S.videoPrompt).first();
        await promptElement.waitFor({ state: 'visible', timeout: 30000 });
        const norm = normalizePrompt(await promptElement.innerText());
        const queueForPrompt = inFlight.get(norm);

        if (queueForPrompt && queueForPrompt.length > 0) {
          const matched = queueForPrompt.shift();
          if (queueForPrompt.length === 0) inFlight.delete(norm);
          const result = await saveOpenedImage(page, matched.outFile, aspect, log);
          const entry = { ...matched, ...result };
          saved.push(entry);
          deadline = Date.now() + 300000;
          onItemSaved(entry);
          onProgress({ phase: 'generating', inFlight: inFlightCount(), remaining: pending.length, savedCount: saved.length, lastDay: matched.day });
        }

        await page.goBack({ waitUntil: 'domcontentloaded' });
        await page.locator(S.promptBox).first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});

        // Immediately top up the Flow queue if more items are waiting.
        if (!shouldStop() && pending.length > 0 && inFlightCount() < maxParallel) break;
      }
    }

    return { saved, file: saved[saved.length - 1]?.file || items[0]?.outFile || '' };
  } catch (err) {
    if (page) {
      const base = await diagnose(page, 'batch-failure', err);
      err.message += ` Diagnostics: ${base}`;
    }
    throw err;
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * Generates multiple Flow video clips in parallel by keeping up to `concurrency` (default 5, max 6)
 * video prompts in flight simultaneously and downloading/saving each clip as soon as its tile finishes.
 */
export async function generateVideoBatch({
  items = [],
  model = 'Omni 1.2 Flash',
  aspect = '9:16',
  duration = '3s',
  resolution = '360p',
  upscale = 'auto',
  flowProject,
  preferredAccount = '',
  concurrency = 5,
  shouldStop = () => false,
  onItemSaved = () => {},
  log = console.log
}) {
  const pending = (Array.isArray(items) ? items : []).filter(it =>
    it && it.prompt && it.outFile && !(fs.existsSync(it.outFile) && fs.statSync(it.outFile).size > 16384)
  );
  if (!pending.length) {
    return { saved: [], skipped: items.length, file: items[0]?.outFile || '' };
  }

  const maxParallel = Math.max(1, Math.min(6, Number(concurrency) || 5));
  const browser = await connect(log);
  let page;
  const saved = [];

  try {
    page = await findFlowPage(browser);
    const activeAccount = await ensureCredits(page, { accounts: readAccountList(), preferredAccount, log });
    await ensureFlowProject(page, flowProject, { log });
    await ensureDirectPromptMode(page);

    const firstDur = String(pending[0].duration || duration || '3s');
    let configuredDur = firstDur;
    await configure(page, { model, aspect, duration: firstDur, resolution }, log);

    const before = await page.locator(S.videoThumbnail).evaluateAll(els => els.map(el => el.src).filter(Boolean));
    const seen = new Set(before);
    const inFlight = new Map(); // normPrompt -> Array<item>
    const inFlightCount = () => {
      let n = 0;
      for (const arr of inFlight.values()) n += arr.length;
      return n;
    };

    const matchInFlight = (normText) => {
      const exact = inFlight.get(normText);
      if (exact && exact.length > 0) {
        const hit = exact.shift();
        if (exact.length === 0) inFlight.delete(normText);
        return hit;
      }
      // Prefix fallback if Flow truncates or slightly reformats long prompts
      const pref = normText.slice(0, 48);
      if (pref.length >= 20) {
        for (const [k, arr] of inFlight.entries()) {
          if (arr.length > 0 && (k.startsWith(pref) || normText.startsWith(k.slice(0, 48)))) {
            const hit = arr.shift();
            if (arr.length === 0) inFlight.delete(k);
            return hit;
          }
        }
      }
      return null;
    };

    const wantUpscale = shouldUpscaleForAccount(upscale, activeAccount?.email || '');
    let deadline = Date.now() + 420_000;

    while ((pending.length > 0 && !shouldStop()) || inFlightCount() > 0) {
      // 1. Top up Flow's active video queue up to `maxParallel` (default 5) simultaneous prompts.
      while (!shouldStop() && pending.length > 0 && inFlightCount() < maxParallel) {
        const next = pending[0];
        const nextDur = String(next.duration || duration || '3s');
        if (nextDur !== configuredDur) {
          await configure(page, { model, aspect, duration: nextDur, resolution }, log);
          configuredDur = nextDur;
        }

        const box = page.locator(S.promptBox).first();
        await box.waitFor({ state: 'visible', timeout: 15000 });
        await box.fill(next.prompt);

        const submit = page.locator(S.submitButton).first();
        await submit.waitFor({ state: 'visible', timeout: 10000 });
        if (await submit.isDisabled()) {
          await sleep(1200);
          if (await submit.isDisabled()) {
            // Flow's own concurrent-video slot limit reached — wait for one to finish first!
            if (inFlightCount() > 0) {
              log(`Flow active queue full at ${inFlightCount()} parallel videos — waiting for a clip to finish...`);
              break;
            }
            throw new Error('Start generation is disabled after filling the video prompt. Check Flow settings/credits.');
          }
        }

        pending.shift();
        const key = normalizePrompt(next.prompt);
        if (!inFlight.has(key)) inFlight.set(key, []);
        inFlight.get(key).push(next);

        const label = next.label || next.id || path.basename(next.outFile);
        log(`🎬 Queued ${label} (${nextDur}, ${model}) — ${inFlightCount()}/${maxParallel} running in parallel, ${pending.length} waiting...`);
        await submit.click();
        deadline = Date.now() + 420_000;
        // Wait 3.5–4.3s between video prompt submissions to avoid Google Flow burst-detection failures
        await sleep(3500 + Math.floor(Math.random() * 800));
      }

      if (inFlightCount() === 0) break;

      // 2. Wait for the next newly finished video tile, match its prompt, and save immediately!
      while (inFlightCount() > 0) {
        if (Date.now() >= deadline) {
          throw new Error(`Timed out waiting for ${inFlightCount()} in-flight Flow video(s).`);
        }

        const handle = await page.waitForFunction(({ selector, seenList }) => {
          const tile = [...document.querySelectorAll(selector)].find(el =>
            el.src && !seenList.includes(el.src) && el.getClientRects().length > 0
          );
          return tile ? tile.src : false;
        }, { selector: S.videoThumbnail, seenList: [...seen] }, { timeout: Math.max(1500, deadline - Date.now()), polling: 2000 });

        const src = await handle.jsonValue();
        await handle.dispose();
        seen.add(src);

        const thumbnail = page.locator(S.videoThumbnail).filter({ visible: true });
        const idx = await thumbnail.evaluateAll((els, target) => els.findIndex(el => el.src === target), src).catch(() => -1);
        if (idx < 0) continue;

        const clicked = await thumbnail.nth(idx).click({ timeout: 6000 }).then(() => true, () => false);
        if (!clicked) continue;

        const promptElement = page.locator(S.videoPrompt).first();
        await promptElement.waitFor({ state: 'visible', timeout: 30000 });
        const norm = normalizePrompt(await promptElement.innerText());
        const matched = matchInFlight(norm);

        if (matched) {
          const result = await saveOpenedVideo(page, matched.outFile, aspect, log, { wantUpscale, resolution });
          const entry = { ...matched, ...result };
          saved.push(entry);
          deadline = Date.now() + 420_000;
          const label = matched.label || matched.id || path.basename(matched.outFile);
          log(`✓ Saved ${label} (${saved.length} done, ${inFlightCount()} still running, ${pending.length} queued)`);
          onItemSaved(entry);
        }

        await page.goBack({ waitUntil: 'domcontentloaded' });
        await page.locator(S.promptBox).first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});

        // Immediately top up the parallel video queue if more clips are waiting!
        if (!shouldStop() && pending.length > 0 && inFlightCount() < maxParallel) break;
      }
    }

    return { saved, file: saved[saved.length - 1]?.file || items[0]?.outFile || '' };
  } catch (err) {
    if (page) {
      const base = await diagnose(page, 'video-batch-failure', err);
      err.message += ` Diagnostics: ${base}`;
    }
    throw err;
  } finally {
    await browser.close().catch(() => {});
  }
}


/* ---------- Frames mode (Start frame + End frame -> video) ---------- */

async function clickConfirmIfShown(page) {
  const confirm = page.getByRole('button', { name: S.frameConfirmButton }).filter({ visible: true }).first();
  if (await confirm.waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false)) {
    await page.waitForFunction(re => {
      const btn = [...document.querySelectorAll('.cdk-overlay-container button')].find(b => re.test(b.innerText.trim()));
      return btn && !btn.disabled;
    }, S.frameConfirmButton, { timeout: 15000 }).catch(() => {});
    await confirm.click().catch(() => {});
    await confirm.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
  }
}

/** Puts a local image into the Start or End tile of Flow's Frames mode. */
async function attachFrame(page, label, file, log) {
  if (!file || !fs.existsSync(file)) throw new Error(`${label} frame file is missing: ${file}`);
  const beforeImgCount = await page.locator('flow-prompt-box img').count().catch(() => 0);
  const tile = page.locator(S.frameTile(label)).filter({ visible: true }).first();
  await tile.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {
    throw new Error(`Flow ${label} frame tile not found. Is Frames mode selected? Update selectors.mjs (frameTile).`);
  });
  let chooser = null;
  let chooserWait = page.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null);
  await tile.click();
  chooser = await chooserWait;
  if (!chooser) {
    // The tile opened a menu/dialog: click its Upload entry.
    const upload = page.locator('.cdk-overlay-container button, .cdk-overlay-container [role="menuitem"]').filter({ hasText: S.frameUploadItem }).filter({ visible: true }).first();
    if (await upload.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false)) {
      chooserWait = page.waitForEvent('filechooser', { timeout: 8000 }).catch(() => null);
      await upload.click();
      chooser = await chooserWait;
    }
  }
  const baseName = path.basename(file);
  if (chooser) await chooser.setFiles(file);
  else {
    const input = page.locator('input[type="file"]').first();
    await input.waitFor({ state: 'attached', timeout: 5000 }).catch(() => {
      throw new Error(`Could not upload the ${label} frame (no file chooser). Update selectors.mjs (frameTile/frameUploadItem).`);
    });
    await input.setInputFiles(file);
  }
  // Wait for Flow to list the newly uploaded file at the top of the frame picker and explicitly select it
  const hasTopAsset = await page.waitForFunction(name => {
    const first = document.querySelector('.cdk-overlay-container button.asset-item');
    const title = first?.querySelector('.asset-title')?.textContent?.trim() || first?.innerText?.trim() || '';
    return title.includes(name);
  }, baseName, { timeout: 15000 }).then(() => true, () => false);
  if (hasTopAsset) {
    await page.waitForTimeout(1500);
    await page.locator('.cdk-overlay-container button.asset-item').first().click().catch(() => {});
    await page.waitForTimeout(400);
  }
  await clickConfirmIfShown(page);
  await page.waitForFunction(prev => {
    const imgs = [...document.querySelectorAll('flow-prompt-box img')];
    return imgs.length > prev && imgs.every(i => i.complete && i.naturalWidth > 0);
  }, beforeImgCount, { timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(500);
  log(`${label} frame attached (${path.basename(file)}).`);
}

async function configureFrames(page, { model, aspect, duration, resolution = '360p', startFile, endFile, log }) {
  const modelButton = await openSettingsPanel(page);
  await setRadio(page, page.getByRole('radio', { name: S.videoModeRadio }), 'Video mode');
  await selectModel(page, modelButton, model, { log });
  await setRadio(page, page.getByRole('radio', { name: S.framesRadio }), 'Frames mode');
  await setAspect(page, aspect, log);
  await setResolution(page, resolution, log);
  await setDuration(page, duration, log);
  await setRadio(page, page.getByRole('radio', { name: S.singleRadio }), 'x1 output count');
  await page.keyboard.press('Escape').catch(() => {}); // close the settings popup so the tiles are clickable
  await page.waitForTimeout(300);
  for (let i = 0; i < 4; i++) {
    const chip = page.locator('flow-prompt-box button.chip-container').first();
    if (!(await chip.isVisible().catch(() => false))) break;
    await chip.click().catch(() => {});
    await page.waitForTimeout(250);
  }
  await attachFrame(page, 'Start', startFile, log);
  await attachFrame(page, 'End', endFile, log);
  if (path.resolve(startFile) !== path.resolve(endFile)) {
    const frameSrcs = await page.locator('flow-prompt-box img').evaluateAll(els => els.map(i => i.src).filter(Boolean));
    if (frameSrcs.length < 2) {
      throw new Error(`Expected 2 attached frames in Flow prompt box, found ${frameSrcs.length}.`);
    }
    if (frameSrcs[0] === frameSrcs[1]) {
      throw new Error('Flow attached the same image for both Start and End frames. Aborting before submission.');
    }
  }
}

/**
 * Generates one Flow video from a Start frame and an End frame and saves it to outFile.
 * Credits are checked like normal video jobs. Does not resubmit on its own.
 */
export function generateFrameVideo({ prompt, outFile, model, aspect, duration, resolution = '360p', upscale = 'off', preferredAccount = '', minCredits = 4, startFile, endFile, flowProject, log = console.log }) {
  return runGeneration({
    checkCredits: true,
    preferredAccount,
    minCredits,
    configurePage: page => configureFrames(page, { model, aspect, duration, resolution, startFile, endFile, log }),
    thumbnailSelector: S.videoThumbnail,
    waitOpen: (page, before) => openNewVideo(page, before, prompt),
    saveOpened: (page, activeAccount) => saveOpenedVideo(page, outFile, aspect, log, {
      wantUpscale: shouldUpscaleForAccount(upscale, activeAccount?.email),
      resolution
    }),
    summary: `Frames, ${model}, ${aspect}, ${resolution}, ${duration}`,
    prompt, flowProject, log
  });
}
