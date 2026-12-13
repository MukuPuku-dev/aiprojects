import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './flow-video.mjs';
import { PRO_UPSCALE_ACCOUNTS } from './flow-settings.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GEMINI_PRO_STATE_FILE = path.join(HERE, 'gemini-pro-state.json');
const GEMINI_APP_URL = 'https://gemini.google.com/app';
const sleep = ms => new Promise(r => setTimeout(r, ms));

export const GEMINI_VIDEO_TEMPLATES = [
  'None',
  'Talking pets',
  'Comic book',
  'Science concept',
  'Chaotic vlog',
  'Indie pastel',
  'Origami',
  'Anime',
  'Storybook',
  'Noir',
  '8-bit adventure',
  'Product showcase',
  'Step into history',
  'Vintage film',
  'Cut paper',
  'Tiny world',
  'Montage',
  'Walkthrough'
];

function readGeminiProState() {
  try {
    if (fs.existsSync(GEMINI_PRO_STATE_FILE)) {
      const data = JSON.parse(fs.readFileSync(GEMINI_PRO_STATE_FILE, 'utf8'));
      if (data && typeof data === 'object') return data;
    }
  } catch {}
  return { lastProIndex: 6, lastProEmail: 'mukesh.inaruwa@gmail.com', exhaustedByDate: {} };
}

function saveGeminiProState(state) {
  try {
    fs.writeFileSync(GEMINI_PRO_STATE_FILE, JSON.stringify(state, null, 2) + '\n', 'utf8');
  } catch {}
}

function todayUtcKey() {
  return new Date().toISOString().slice(0, 10);
}

async function bringPageToFront(page) {
  try {
    const cdp = await page.context().newCDPSession(page);
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
    await cdp.detach().catch(() => {});
  } catch {}
  await page.bringToFront().catch(() => {});
}

function geminiFreshUrl(currentUrl) {
  const m = String(currentUrl || '').match(/^https:\/\/gemini\.google\.com(\/u\/\d+)?/i);
  return m ? `${m[0]}/app` : GEMINI_APP_URL;
}

async function findOrOpenGeminiPage(browser, { reuseSession = false, sessionUrl = '' } = {}) {
  const ctx = browser.contexts()[0];
  let page = null;
  if (sessionUrl) {
    page = ctx.pages().find(p => p.url() === sessionUrl || p.url().startsWith(sessionUrl));
  }
  if (!page) {
    page = ctx.pages().find(p => /gemini\.google\.com/i.test(p.url()));
  }
  const created = !page;
  if (!page) {
    page = await ctx.newPage();
  }
  await bringPageToFront(page);
  const curUrl = page.url();
  if (reuseSession) {
    if (sessionUrl && curUrl !== sessionUrl) {
      await page.goto(sessionUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2000);
    } else if (created || !/gemini\.google\.com/i.test(curUrl)) {
      const targetUrl = geminiFreshUrl(curUrl);
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(2500);
    }
    // Otherwise stay right in the open Gemini chat session without refreshing!
  } else {
    const targetUrl = geminiFreshUrl(curUrl);
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(2500);
  }
  return page;
}

async function locatePromptInput(page) {
  const selectors = [
    'rich-textarea .ql-editor[contenteditable="true"]',
    'div.ql-editor[contenteditable="true"]',
    'div[role="textbox"][contenteditable="true"]',
    'rich-textarea textarea',
    'textarea'
  ];
  for (const sel of selectors) {
    const loc = page.locator(sel).filter({ visible: true }).first();
    if (await loc.isVisible().catch(() => false)) return loc;
  }
  const combined = page.locator(selectors.join(', ')).filter({ visible: true }).first();
  await combined.waitFor({ state: 'visible', timeout: 25000 });
  return combined;
}

async function extractLatestGeminiResponse(page) {
  return page.evaluate(() => {
    const nodes = [
      ...document.querySelectorAll('model-response message-content, model-response .model-response-text, model-response .markdown, model-response')
    ];
    const last = nodes[nodes.length - 1];
    if (!last) return '';

    const codeBlocks = [...last.querySelectorAll('pre code, pre')].map(el => (el.innerText || '').trim()).filter(Boolean);
    for (let i = codeBlocks.length - 1; i >= 0; i -= 1) {
      const normalized = codeBlocks[i].replace(/[\u201C\u201D]/g, '"');
      if (normalized.includes('{') || normalized.includes('[')) {
        return normalized;
      }
    }

    const raw = (last.innerText || '').trim().replace(/[\u201C\u201D]/g, '"');
    return raw;
  });
}

async function attachFilesToGeminiChat(page, filePaths, log = console.log) {
  const files = (Array.isArray(filePaths) ? filePaths : [filePaths])
    .map(p => String(p || '').trim())
    .filter(p => p && fs.existsSync(p))
    .map(p => path.resolve(p));
  if (!files.length) return;

  log(`Attaching ${files.length} file(s) to Gemini Browser: ${files.map(f => path.basename(f)).join(', ')}...`);

  // Try clicking Upload & tools -> Upload files (with filechooser interception)
  let uploaded = false;
  const uploadMenuBtn = page.locator(
    'button[aria-label="Upload & tools"], button[aria-label*="Add files" i], button[aria-label*="Upload" i], button.upload-card-button'
  ).filter({ visible: true }).first();

  if (await uploadMenuBtn.isVisible({ timeout: 12000 }).catch(() => false)) {
    await uploadMenuBtn.click({ force: true });
    await sleep(700);
    const uploadFilesItem = page.locator(
      '.cdk-overlay-container gem-menu-item[aria-label*="Upload files" i], .cdk-overlay-container [role="menuitem"], .cdk-overlay-container button'
    ).filter({ hasText: /Upload files/i }).filter({ visible: true }).first();

    if (await uploadFilesItem.isVisible({ timeout: 6000 }).catch(() => false)) {
      const [fileChooser] = await Promise.all([
        page.waitForEvent('filechooser', { timeout: 15000 }),
        uploadFilesItem.click({ force: true })
      ]);
      await fileChooser.setFiles(files);
      uploaded = true;
    } else {
      await page.keyboard.press('Escape').catch(() => {});
    }
  }

  if (!uploaded) {
    // Fallback: direct hidden file input in DOM
    const fileInput = page.locator('input[type="file"]').first();
    if (await fileInput.count().catch(() => 0)) {
      await fileInput.setInputFiles(files);
      uploaded = true;
    }
  }

  if (!uploaded) {
    throw new Error('Could not locate Gemini "Upload files" button in the chat composer.');
  }

  // Wait for attachment chip/preview to appear and finish uploading (videos can take 10–45s)
  const attachDeadline = Date.now() + 90_000;
  let sawChip = false;
  while (Date.now() < attachDeadline) {
    await sleep(1000);
    const st = await page.evaluate(() => {
      const chip = Boolean(document.querySelector(
        'uploader-file-preview, .file-preview, img.gem-attachment-style-img, button[aria-label*="Remove file" i], button[aria-label="close attachment"], button[aria-label*="Cancel upload" i], [data-test-id*="file-preview"]'
      ));
      const uploading = Boolean(document.querySelector(
        'uploader-file-preview mat-progress-spinner, uploader-file-preview .progress, .file-preview mat-progress-spinner, button[aria-label*="Cancel upload" i]'
      ));
      return { chip, uploading };
    }).catch(() => ({ chip: false, uploading: false }));

    if (st.chip) sawChip = true;
    if (sawChip && !st.uploading) {
      await sleep(1500);
      log(`Attached ${files.map(f => path.basename(f)).join(', ')} to Gemini ✓`);
      return;
    }
  }
  log('Attachment wait reached timeout — proceeding with prompt submission...');
}

async function tryEnableDeepResearch(page, log) {
  try {
    await bringPageToFront(page);
    await sleep(400);

    const isDeepResearchActive = async () => page.evaluate(() => {
      const els = [...document.querySelectorAll('button, [role="button"], mat-chip, .toolbox-drawer-item, .selected-tool, .input-area-container button')];
      return els.some(el => {
        const txt = (el.innerText || el.getAttribute('aria-label') || '').trim();
        if (!/deep\s*research/i.test(txt)) return false;
        const pressed = el.getAttribute('aria-pressed') === 'true'
          || el.getAttribute('aria-selected') === 'true'
          || el.classList.contains('selected')
          || el.classList.contains('active')
          || Boolean(el.closest('.selected-tool, .active-tool, mat-chip'));
        // Also detect removable chip ("Deselect Deep Research" / close icon next to Deep Research)
        const isDeselect = /deselect|remove|clear|close/i.test(el.getAttribute('aria-label') || '')
          || Boolean(el.querySelector('mat-icon[fonticon="close"], mat-icon[data-mat-icon-name="close"]'));
        return pressed || isDeselect;
      });
    }).catch(() => false);

    if (await isDeepResearchActive()) {
      log('✓ Deep Research mode already active in Gemini Browser.');
      return true;
    }

    // 1. Try clicking a directly visible "Deep Research" button/chip in the composer
    const directCandidates = [
      page.locator('button, [role="button"]').filter({ hasText: /deep\s*research/i }).filter({ visible: true }).first(),
      page.getByRole('button', { name: /deep\s*research/i }).first(),
    ];
    for (const loc of directCandidates) {
      if (await loc.isVisible().catch(() => false)) {
        await loc.click({ force: true }).catch(() => {});
        await sleep(700);
        if (await isDeepResearchActive()) {
          log('✓ Enabled Deep Research directly in Gemini composer.');
          return true;
        }
      }
    }

    // 2. Open the "Tools" drawer/menu in the composer (tries multiple current Gemini UI selectors)
    const toolsSelectors = [
      'toolbox-drawer button',
      'button[aria-label*="Tools" i]',
      'button[aria-label*="Toolbox" i]',
      'button:has-text("Tools")',
      'button:has(mat-icon[fonticon="page_info"])',
      'button:has(mat-icon[fonticon="tune"])',
      'button:has(mat-icon[fonticon="build"])',
      'button:has(mat-icon[data-mat-icon-name="page_info"])',
    ];
    let openedTools = false;
    for (const sel of toolsSelectors) {
      const btn = page.locator(sel).filter({ visible: true }).first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click({ force: true }).catch(() => {});
        await sleep(850);
        openedTools = true;
        log(`Opened Gemini Tools menu via selector: ${sel}`);
        break;
      }
    }

    // 3. Click "Deep Research" inside the opened menu/popover (expanding "More tools" if present!)
    if (openedTools) {
      const tryClickDeepResearchItem = async () => {
        const drMenuLocators = [
          page.locator('[role="menuitem"], [role="option"], mat-list-item, button, .toolbox-drawer-item-list-button').filter({ hasText: /deep\s*research/i }).filter({ visible: true }).first(),
          page.getByText(/deep\s*research/i).filter({ visible: true }).first(),
        ];
        for (const dr of drMenuLocators) {
          if (await dr.isVisible().catch(() => false)) {
            await dr.click({ force: true }).catch(() => {});
            await sleep(800);
            log('✓ Selected "Deep Research" from Gemini Tools menu!');
            return true;
          }
        }
        return false;
      };

      if (await tryClickDeepResearchItem()) return true;

      // If Gemini tucked Deep Research under "More tools", click "More tools" first!
      const moreToolsBtn = page.locator('[role="menuitem"], [role="option"], mat-list-item, button').filter({ hasText: /more\s*tools/i }).filter({ visible: true }).first();
      if (await moreToolsBtn.isVisible().catch(() => false)) {
        log('Expanding "More tools" in Gemini menu to locate Deep Research...');
        await moreToolsBtn.click({ force: true }).catch(() => {});
        await sleep(850);
        if (await tryClickDeepResearchItem()) return true;
      }

      // Log visible menu items to help diagnose if Gemini renamed the button
      const visibleMenuTexts = await page.evaluate(() => {
        return [...document.querySelectorAll('[role="menuitem"], [role="option"], mat-list-item, .cdk-overlay-container button')]
          .map(e => (e.innerText || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim())
          .filter(Boolean)
          .slice(0, 14);
      }).catch(() => []);
      log(`⚠️ Tools menu opened but "Deep Research" item not matched. Visible items: ${JSON.stringify(visibleMenuTexts)}`);
      await page.keyboard.press('Escape').catch(() => {});
    } else {
      log('⚠️ Could not locate Gemini Tools button in composer — proceeding with research-directed prompt.');
    }
  } catch (err) {
    log(`Deep Research toggle warning: ${err?.message || err}`);
  }
  return false;
}

async function ensurePreferredGeminiModel(page, log, preferredModel = 'auto') {
  try {
    const mode = String(preferredModel || 'auto').trim().toLowerCase();
    if (mode === 'keep' || mode === 'current' || mode === 'none') {
      log('ℹ️ Keeping current Gemini Browser model selection.');
      return;
    }

    await bringPageToFront(page);
    await sleep(300);

    // 1. Locate the exact mode picker button ("Open mode picker, currently Hydrogen/Neon")
    const switcher = page.locator(
      'button.input-area-switch, button[aria-label*="Open mode picker" i], bard-mode-switcher button'
    ).filter({ visible: true }).first();
    if (!(await switcher.isVisible().catch(() => false))) {
      log('⚠️ Gemini model switcher button not visible on page.');
      return;
    }

    const currentAria = (await switcher.getAttribute('aria-label').catch(() => '')) || '';
    const currentText = (await switcher.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    const currentLabel = `${currentAria} ${currentText}`.trim();

    if (mode === 'hydrogen' && /\bhydrogen\b|everyday\s*help|\bfast\b/i.test(currentLabel)) {
      log(`✓ Gemini Browser model already set to Hydrogen (${currentText || currentAria}).`);
      return;
    }
    if ((mode === 'neon' || mode === 'auto') && /\bneon\b|deeper\s*analysis/i.test(currentLabel)) {
      log(`✓ Gemini Browser model already set to Neon (${currentText || currentAria}).`);
      return;
    }

    // 2. Open the mode picker popover (only if not already expanded)
    if ((await switcher.getAttribute('aria-expanded').catch(() => '')) !== 'true') {
      await switcher.click().catch(() => {});
      await sleep(700);
    }
    if ((await switcher.getAttribute('aria-expanded').catch(() => '')) !== 'true') {
      await switcher.click({ force: true }).catch(() => {});
      await sleep(700);
    }

    // 3. Inspect gem-menu-item[role="menuitemradio"] items
    const tryPickModel = async (pattern, labelName) => {
      const items = page.locator('gem-menu-item[role="menuitemradio"], [role="menuitemradio"], [role="menuitem"]');
      const count = await items.count().catch(() => 0);
      for (let i = 0; i < count; i++) {
        const item = items.nth(i);
        if (!(await item.isVisible().catch(() => false))) continue;
        const meta = await item.evaluate(el => {
          const text = (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
          const disabled = el.getAttribute('aria-disabled') === 'true'
            || el.hasAttribute('disabled')
            || el.classList.contains('disabled');
          const icons = [...el.querySelectorAll('mat-icon')].map(ic =>
            (ic.getAttribute('fonticon') || ic.getAttribute('data-mat-icon-name') || ic.innerText || '').trim().toLowerCase()
          );
          const hasLock = icons.some(n => n.includes('lock'));
          return { text, disabled, hasLock };
        }).catch(() => ({ text: '', disabled: true, hasLock: true }));

        if (pattern.test(meta.text)) {
          if (meta.disabled || meta.hasLock) {
            log(`ℹ️ Gemini model "${labelName}" is locked/unavailable.`);
            return false;
          }
          await item.click({ force: true }).catch(() => {});
          await sleep(500);
          const afterText = (await switcher.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
          log(`✓ Switched Gemini Browser model: "${currentText}" → "${afterText || labelName}"`);
          return true;
        }
      }
      return false;
    };

    if (mode === 'hydrogen') {
      const pickedHyd = await tryPickModel(/\bhydrogen\b|everyday\s*help|\bfast\b/i, 'Hydrogen');
      if (!pickedHyd) await page.keyboard.press('Escape').catch(() => {});
      return;
    }

    // Default ('auto' or 'neon'): prefer Neon if unlocked, else Hydrogen
    const pickedNeon = await tryPickModel(/\bneon\b|deeper\s*analysis/i, 'Neon');
    if (!pickedNeon) {
      if (!/\bhydrogen\b|everyday\s*help|\bfast\b/i.test(currentLabel)) {
        const pickedHyd = await tryPickModel(/\bhydrogen\b|everyday\s*help|\bfast\b/i, 'Hydrogen');
        if (!pickedHyd) await page.keyboard.press('Escape').catch(() => {});
      } else {
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
  } catch (err) {
    log(`Model selection check warning: ${err?.message || err}`);
    await page.keyboard.press('Escape').catch(() => {});
  }
}

async function submitAndWaitGeminiResponse(
  page,
  prompt,
  log,
  {
    filePaths = [],
    timeoutMs = 90_000,
    maxWaitMs = 0,
    deepResearch = false,
    preferredModel = 'auto',
    shouldStop = null,
  } = {}
) {
  if (/accounts\.google\./i.test(page.url())) {
    throw new Error('Google sign-in is required on gemini.google.com. Sign in once in the debug Chrome window, then retry.');
  }

  await ensurePreferredGeminiModel(page, log, preferredModel);

  if (deepResearch) {
    await tryEnableDeepResearch(page, log);
  }

  if (filePaths && (Array.isArray(filePaths) ? filePaths.length : String(filePaths).trim())) {
    await attachFilesToGeminiChat(page, filePaths, log);
  }

  const input = await locatePromptInput(page);
  await input.click();
  await page.waitForTimeout(250);

  // Use fill first; fall back to clipboard/insertText for Quill rich-textarea editors
  const filled = await input.fill(prompt).then(() => true, () => false);
  if (!filled) {
    await page.keyboard.press('Control+A').catch(() => {});
    await page.keyboard.press('Backspace').catch(() => {});
    await page.keyboard.insertText(prompt);
  }
  await page.waitForTimeout(550);

  const beforeCount = await page.locator('model-response').count().catch(() => 0);
  log('Submitting prompt to Gemini in local debug Chrome...');

  const sendBtn = page.locator(
    'button.send-button, button[aria-label="Send message"], button[aria-label*="Send" i][mat-icon-button], button[aria-label*="Submit" i]'
  ).filter({ visible: true }).first();

  // If a large video is still finishing upload, wait briefly for Send button to become enabled
  const sendReadyDeadline = Date.now() + 45_000;
  while (Date.now() < sendReadyDeadline) {
    const disabled = await sendBtn.isDisabled().catch(() => false);
    if (!disabled) break;
    await sleep(800);
  }

  if (await sendBtn.isVisible().catch(() => false)) {
    await sendBtn.click();
  } else {
    await page.keyboard.press('Enter');
  }

  // Activity-based waiting: keep waiting as long as Gemini is visibly thinking or streaming!
  // Only time out if Gemini becomes completely stalled/idle for idleTimeoutMs, or hits hardCapMs.
  const idleTimeoutMs = Math.max(deepResearch ? 300_000 : 90_000, Number(timeoutMs) || (deepResearch ? 480_000 : 120_000));
  const hardCapMs = Math.max(
    idleTimeoutMs * 2,
    Number(maxWaitMs) || (deepResearch ? 35 * 60_000 : 25 * 60_000)
  );
  const startedAt = Date.now();
  let lastActivityAt = startedAt;
  let lastHeartbeatAt = startedAt;
  let lastRawSignature = '';
  let stableText = '';
  let stableSince = 0;
  let clickedStartResearch = false;

  while (Date.now() - startedAt < hardCapMs) {
    if (typeof shouldStop === 'function' && shouldStop()) {
      throw new Error('Stopped by user while waiting for Gemini response.');
    }
    await sleep(1200);

    // If Deep Research displays a "Start research" confirmation button, click it automatically
    if (deepResearch && !clickedStartResearch) {
      const startResBtn = page.locator('button, [role="button"]').filter({ hasText: /start research/i }).filter({ visible: true }).first();
      if (await startResBtn.isVisible().catch(() => false)) {
        log('Clicking "Start research" in Gemini Deep Research...');
        await startResBtn.click().catch(() => {});
        clickedStartResearch = true;
        lastActivityAt = Date.now();
        stableText = '';
        stableSince = 0;
        await sleep(3000);
        continue;
      }
    }

    const state = await page.evaluate(prevCount => {
      const isVisible = el => {
        if (!el) return false;
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };

      const stopBtn = [...document.querySelectorAll('button[aria-label*="Stop" i], button.stop-button, mat-icon[fonticon="stop"]')]
        .some(isVisible);

      // Detect "Answer now" button shown while Neon/Thinking model is reasoning
      const answerNowBtn = [...document.querySelectorAll('button, [role="button"]')]
        .some(el => isVisible(el) && /\banswer\s*now\b/i.test((el.innerText || el.getAttribute('aria-label') || '').trim()));

      const responses = [...document.querySelectorAll('model-response')];
      if (responses.length <= prevCount) {
        const globalThinking = [...document.querySelectorAll(
          'mat-progress-spinner, .thinking-indicator, .loading-indicator, [aria-busy="true"], .pending-response, .response-pending'
        )].some(isVisible);
        return {
          ready: false,
          streaming: true,
          thinking: stopBtn || answerNowBtn || globalThinking,
          hasActions: false,
          rawLen: 0,
          thinkingText: '',
        };
      }

      const last = responses[responses.length - 1];
      const spinner = [...last.querySelectorAll(
        'mat-progress-spinner, .thinking-indicator, .loading-indicator, [aria-busy="true"], [class*="thinking" i], [class*="loading" i], .pending-response'
      )].some(isVisible);

      const hasActions = [...last.querySelectorAll(
        'button[aria-label*="Copy" i], button[data-test-id="copy-button"], message-actions, button[aria-label*="Good response" i]'
      )].some(isVisible);

      // Grab short thinking status line if visible (e.g. "Drafting questions about global superlatives")
      let thinkingText = '';
      const thoughtEl = last.querySelector(
        'model-thoughts, .thoughts-header, .thinking-header, [class*="thought" i] button, [class*="thinking" i]'
      );
      if (thoughtEl && isVisible(thoughtEl)) {
        thinkingText = (thoughtEl.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 90);
      }

      const rawLen = (last.innerText || '').trim().length;
      const isThinking = (stopBtn || answerNowBtn || spinner) && !hasActions;
      return {
        ready: true,
        streaming: isThinking,
        thinking: isThinking,
        answerNowBtn,
        hasActions,
        rawLen,
        thinkingText,
      };
    }, beforeCount);

    const sig = `${state.rawLen}|${state.thinkingText}`;
    if (sig !== lastRawSignature) {
      lastRawSignature = sig;
      lastActivityAt = Date.now();
    }
    if (state.thinking || state.streaming || state.answerNowBtn) {
      lastActivityAt = Date.now();
    }

    // Periodic heartbeat every 30s so user sees Gemini is still actively thinking/generating
    const now = Date.now();
    if ((state.thinking || state.streaming) && now - lastHeartbeatAt >= 30_000) {
      lastHeartbeatAt = now;
      const elapsedSec = Math.round((now - startedAt) / 1000);
      const statusDetail = state.thinkingText
        ? `"${state.thinkingText}"`
        : (state.answerNowBtn ? 'reasoning ("Answer now" visible)' : `${state.rawLen} chars streamed`);
      log(`⏳ Gemini is still thinking/generating (${elapsedSec}s elapsed · ${statusDetail})...`);
    }

    if (state.ready && !state.streaming) {
      const text = await extractLatestGeminiResponse(page);
      if (text && text.length >= 20) {
        if (text === stableText && Date.now() - stableSince >= 2200) {
          log(`Gemini (browser) response received (${text.length} chars).`);
          return text;
        }
        if (text !== stableText) {
          stableText = text;
          stableSince = Date.now();
          lastActivityAt = Date.now();
        }
      }
    }

    if (Date.now() - lastActivityAt >= idleTimeoutMs) {
      throw new Error(`Timed out: Gemini showed no thinking or streaming activity for ${Math.round(idleTimeoutMs / 1000)}s.`);
    }
  }

  throw new Error(`Timed out after reaching max wait cap (${Math.round(hardCapMs / 60_000)} min) in local debug Chrome.`);
}

/**
 * Runs a prompt through gemini.google.com in the Flow debug Chrome browser.
 */
export async function callGeminiInBrowser({
  prompt,
  filePaths = [],
  reuseSession = false,
  sessionUrl = '',
  deepResearch = false,
  preferredModel = 'auto',
  preferredAccount = 'mukesh.inaruwa@gmail.com',
  timeoutMs = 90_000,
  maxWaitMs = 0,
  shouldStop = null,
  log = console.log
}) {
  if (!prompt || !String(prompt).trim()) throw new Error('prompt is required.');
  const browser = await connect(log);
  try {
    const page = await findOrOpenGeminiPage(browser, { reuseSession, sessionUrl });
    const targetEmail = String(preferredAccount || 'mukesh.inaruwa@gmail.com').trim().toLowerCase();
    let meta = await readGeminiAccountMeta(page);
    if (meta.email !== targetEmail) {
      log(`Gemini tab is on "${meta.email || 'unknown'}" — switching to required account ${targetEmail}...`);
      const st = readGeminiProState();
      const slots = [...new Set([Number.isInteger(st.lastProIndex) ? st.lastProIndex : 6, 6, 0, 1, 2, 3, 4, 5, 7, 8])];
      let switched = false;
      for (const idx of slots) {
        await page.goto(`https://gemini.google.com/u/${idx}/app`, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await sleep(2500);
        if (/accounts\.google\./i.test(page.url())) continue;
        meta = await readGeminiAccountMeta(page);
        if (meta.email === targetEmail) {
          st.lastProIndex = idx;
          st.lastProEmail = targetEmail;
          saveGeminiProState(st);
          log(`✓ Switched Gemini Browser to ${targetEmail} (/u/${idx})`);
          switched = true;
          break;
        }
      }
      if (!switched) {
        throw new Error(`Could not find signed-in Gemini account ${targetEmail} in Debug Chrome. Sign into ${targetEmail} on gemini.google.com and retry.`);
      }
    } else {
      log(`Verified Gemini Browser account: ${meta.email}`);
    }
    const text = await submitAndWaitGeminiResponse(page, prompt, log, {
      filePaths,
      timeoutMs,
      maxWaitMs,
      deepResearch,
      preferredModel,
      shouldStop,
    });
    return { text, account: meta.email || targetEmail, url: page.url() };
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * Relook: reads the latest Gemini response already visible in the open Gemini Chrome tab
 * without refreshing or submitting a new prompt.
 */
export async function readLatestGeminiResponse({ sessionUrl = '', preserveCodeBlocks = true, log = console.log } = {}) {
  const browser = await connect(log);
  try {
    const ctx = browser.contexts()[0];
    let page = sessionUrl ? ctx.pages().find(p => p.url() === sessionUrl || p.url().startsWith(sessionUrl)) : null;
    if (!page) page = ctx.pages().find(p => /gemini\.google\.com/i.test(p.url()));
    if (!page) throw new Error('No open gemini.google.com tab found in Debug Chrome.');
    await bringPageToFront(page);
    await page.waitForTimeout(300);
    const text = preserveCodeBlocks
      ? await page.evaluate(() => {
          const nodes = [...document.querySelectorAll('model-response message-content, model-response .markdown, model-response')];
          const last = nodes[nodes.length - 1];
          if (!last) return '';
          const pres = [...last.querySelectorAll('pre')];
          if (pres.length) {
            const parts = pres.map(pre => {
              const code = pre.querySelector('code') || pre;
              const cls = (code.className || '') + ' ' + (pre.className || '');
              let lang = (cls.match(/language-([a-z0-9]+)/i)?.[1] || '').toLowerCase();
              const body = (code.innerText || code.textContent || '').trim().replace(/[\u201C\u201D]/g, '"');
              if (!lang) {
                if (/^\s*\{[\s\S]*\}\s*$/.test(body)) lang = 'json';
                else if (/__BESPOKE_SCENES__|THREE\.|function\s+|const\s+/.test(body)) lang = 'javascript';
              }
              return body ? '```' + lang + '\n' + body + '\n```' : '';
            }).filter(Boolean);
            if (parts.length) return parts.join('\n\n');
          }
          return (last.innerText || '').trim().replace(/[\u201C\u201D]/g, '"');
        })
      : await extractLatestGeminiResponse(page);
    if (!text) throw new Error('No Gemini response found on the open tab.');
    log(`Relooked open Gemini tab (${text.length} chars read).`);
    return { text, url: page.url() };
  } finally {
    await browser.close().catch(() => {});
  }
}

async function readGeminiAccountMeta(page) {
  return page.evaluate(() => {
    const el = document.querySelector('a[aria-label*="Google Account"], button[aria-label*="Google Account"], [aria-label*="@gmail.com"]');
    const aria = (el?.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
    const emailMatch = aria.match(/[^\s@()]+@[^\s@()]+\.[^\s@()]+/);
    const email = emailMatch ? emailMatch[0].toLowerCase() : '';
    const uMatch = location.pathname.match(/^\/u\/(\d+)/);
    const index = uMatch ? Number(uMatch[1]) : 0;
    const hasMembership = /google membership|google ai pro|advanced/i.test(aria);
    return { email, index, hasMembership, aria, url: location.href };
  }).catch(() => ({ email: '', index: 0, hasMembership: false, aria: '', url: '' }));
}

function isProCandidate(meta, preferredAccount = '') {
  if (!meta?.email) return false;
  if (preferredAccount && meta.email === preferredAccount.trim().toLowerCase()) return true;
  if (meta.hasMembership) return true;
  return PRO_UPSCALE_ACCOUNTS.some(e => e.toLowerCase() === meta.email);
}

/**
 * Ensures the Gemini tab is signed into a Google AI Pro account (preferring `preferredAccount`
 * or cached Pro `/u/<idx>`, e.g. `/u/6` for `mukesh.inaruwa@gmail.com`), skipping any
 * account marked quota-exhausted today.
 */
export async function ensureGeminiProAccount(page, { preferredAccount = '', log = console.log } = {}) {
  const state = readGeminiProState();
  const today = todayUtcKey();
  const exhausted = new Set(Array.isArray(state.exhaustedByDate?.[today]) ? state.exhaustedByDate[today] : []);
  const prefEmail = String(preferredAccount || state.lastProEmail || PRO_UPSCALE_ACCOUNTS[0] || '').trim().toLowerCase();

  let meta = await readGeminiAccountMeta(page);
  if (meta.email && isProCandidate(meta, prefEmail) && !exhausted.has(meta.email)) {
    state.lastProIndex = meta.index;
    state.lastProEmail = meta.email;
    saveGeminiProState(state);
    return meta;
  }

  const candidateIndices = [];
  if (Number.isInteger(state.lastProIndex)) candidateIndices.push(state.lastProIndex);
  for (const idx of [6, 0, 1, 2, 3, 4, 5, 7, 8]) {
    if (!candidateIndices.includes(idx)) candidateIndices.push(idx);
  }

  const seenEmails = new Set(meta.email ? [meta.email] : []);
  for (const idx of candidateIndices) {
    const targetUrl = `https://gemini.google.com/u/${idx}/app`;
    log(`Checking Gemini account slot /u/${idx} for Pro Video access...`);
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await sleep(3000);
    if (/accounts\.google\./i.test(page.url())) continue;

    meta = await readGeminiAccountMeta(page);
    if (!meta.email || exhausted.has(meta.email)) continue;
    if (seenEmails.has(meta.email) && idx !== state.lastProIndex) continue;
    seenEmails.add(meta.email);

    if (isProCandidate(meta, prefEmail)) {
      log(`Using Gemini Pro account: ${meta.email} (/u/${meta.index}).`);
      state.lastProIndex = meta.index;
      state.lastProEmail = meta.email;
      saveGeminiProState(state);
      return meta;
    }
  }

  // Fallback: stay on cached slot if reachable
  if (meta?.email && !exhausted.has(meta.email)) return meta;
  throw new Error('No signed-in Google AI Pro account found on gemini.google.com in the Flow debug Chrome browser.');
}

/**
 * Switches Gemini into "Videos" generation mode (`Upload & tools` -> `More tools` -> `Create video`),
 * selects optional template card, sets Landscape (16:9) or Portrait (9:16), and optionally attaches an image.
 */
export async function activateGeminiCreateVideoMode(page, { aspect = '9:16', template = '', imagePath = '', log = console.log } = {}) {
  if (/accounts\.google\./i.test(page.url())) {
    throw new Error('Google sign-in is required on gemini.google.com. Sign in once in the debug Chrome window, then retry.');
  }

  const deselectBtn = page.locator('button[aria-label="Deselect Videos"]').first();
  if (!(await deselectBtn.isVisible().catch(() => false))) {
    const toolsBtn = page.locator('button[aria-label="Upload & tools"], button[aria-label*="tools" i]').filter({ visible: true }).first();
    await toolsBtn.waitFor({ state: 'visible', timeout: 20000 });
    await toolsBtn.click({ force: true });
    await sleep(900);

    let createVid = page.locator('gem-menu-item, [role="menuitem"]').filter({ hasText: /^Create video$/i }).filter({ visible: true }).first();
    if (!(await createVid.isVisible().catch(() => false))) {
      const moreTools = page.locator('gem-menu-item, [role="menuitem"]').filter({ hasText: /More tools/i }).filter({ visible: true }).first();
      if (await moreTools.isVisible().catch(() => false)) {
        await moreTools.click({ force: true });
        await sleep(900);
      }
      createVid = page.locator('gem-menu-item, [role="menuitem"]').filter({ hasText: /^Create video$/i }).filter({ visible: true }).first();
    }

    if (!(await createVid.isVisible().catch(() => false))) {
      await page.keyboard.press('Escape').catch(() => {});
      throw new Error('Could not find "Create video" in Gemini tools menu (verify this account has Gemini Pro video access).');
    }
    await createVid.click({ force: true });
    await deselectBtn.waitFor({ state: 'visible', timeout: 12000 });
    await sleep(800);
  }

  const cleanTpl = String(template || '').trim();
  if (cleanTpl && cleanTpl.toLowerCase() !== 'none') {
    const tplCard = page.locator('media-gen-template-card').filter({ hasText: new RegExp(`^${cleanTpl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }).first();
    if (await tplCard.isVisible().catch(() => false)) {
      log(`Selecting Gemini video template: ${cleanTpl}`);
      await tplCard.click({ force: true });
      await sleep(600);
    }
  }

  const wantLandscape = String(aspect || '9:16').trim() === '16:9';
  const arBtn = page.locator('button[aria-label*="Aspect ratio" i]').filter({ visible: true }).first();
  if (await arBtn.isVisible().catch(() => false)) {
    const curAria = (await arBtn.getAttribute('aria-label').catch(() => '')) || '';
    const alreadyOk = wantLandscape ? /Landscape|16:9/i.test(curAria) : /Portrait|9:16/i.test(curAria);
    if (!alreadyOk) {
      await arBtn.click({ force: true });
      await sleep(800);
      const targetRegex = wantLandscape ? /Landscape\s*\(16:9\)|16:9/i : /Portrait\s*\(9:16\)|9:16/i;
      const arItem = page.locator('.cdk-overlay-container [role="menuitemradio"], .cdk-overlay-container input-companion-item, .cdk-overlay-container .mat-mdc-menu-item, .cdk-overlay-container [role="menuitem"], .cdk-overlay-container [role="option"], .cdk-overlay-container gem-menu-item, .cdk-overlay-container button')
        .filter({ hasText: targetRegex })
        .filter({ visible: true })
        .first();
      if (await arItem.isVisible().catch(() => false)) {
        await arItem.click({ force: true });
        await sleep(600);
      } else {
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
  }

  const filesToAttach = (Array.isArray(imagePath) ? imagePath : [imagePath])
    .map(p => String(p || '').trim())
    .filter(p => p && fs.existsSync(p))
    .map(p => path.resolve(p));
  if (filesToAttach.length > 0) {
    log(`Attaching reference frame(s) to Gemini video prompt: ${filesToAttach.map(p => path.basename(p)).join(', ')}`);
    const uploadMenuBtn = page.locator('button[aria-label="Upload & tools"], button[aria-label*="Upload" i]').filter({ visible: true }).first();
    await uploadMenuBtn.waitFor({ state: 'visible', timeout: 15000 });
    await uploadMenuBtn.click({ force: true });
    await sleep(800);
    const uploadFilesItem = page.locator('.cdk-overlay-container gem-menu-item[aria-label*="Upload files" i], .cdk-overlay-container [role="menuitem"]')
      .filter({ hasText: /Upload files/i })
      .filter({ visible: true })
      .first();
    await uploadFilesItem.waitFor({ state: 'visible', timeout: 10000 });
    const [fileChooser] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: 15000 }),
      uploadFilesItem.click({ force: true })
    ]);
    await fileChooser.setFiles(filesToAttach);
    await page.locator('img.gem-attachment-style-img, button[aria-label="close attachment"]').first().waitFor({ state: 'visible', timeout: 20000 });
    await sleep(2000);
  }
}

async function fetchGeminiVideoBuffer(page, videoSrc) {
  if (!videoSrc) return null;
  if (/^https?:\/\//i.test(videoSrc)) {
    try {
      const res = await page.request.get(videoSrc, { timeout: 120000 });
      if (res.ok()) {
        const buf = await res.body();
        if (buf && buf.length > 8192) return buf;
      }
    } catch {}
  }
  try {
    const b64 = await page.evaluate(async url => {
      const r = await fetch(url, { credentials: 'include' });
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
    }, videoSrc);
    if (b64) {
      const buf = Buffer.from(b64, 'base64');
      if (buf.length > 8192) return buf;
    }
  } catch {}
  return null;
}

/**
 * Generates a Veo video inside Gemini Pro (`gemini.google.com`) via the local debug Chrome browser
 * and saves the resulting MP4 cleanly to `outFile`. Automatically switches Pro accounts on daily limit.
 */
export async function generateVideoInGeminiBrowser({
  prompt,
  outFile,
  aspect = '9:16',
  template = '',
  imagePath = '',
  preferredAccount = '',
  log = console.log
}) {
  if (!prompt || !String(prompt).trim()) throw new Error('prompt is required.');
  if (!outFile) throw new Error('outFile is required.');

  const browser = await connect(log);
  try {
    const ctx = browser.contexts()[0];
    let page = ctx.pages().find(p => /gemini\.google\.com/i.test(p.url()));
    if (!page) page = await ctx.newPage();
    await bringPageToFront(page);

    for (let accountAttempt = 0; accountAttempt < 2; accountAttempt++) {
      const account = await ensureGeminiProAccount(page, { preferredAccount, log });
      const freshUrl = `https://gemini.google.com/u/${account.index}/app`;
      if (!page.url().startsWith(freshUrl)) {
        await page.goto(freshUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await sleep(3000);
      } else {
        await page.goto(freshUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await sleep(2500);
      }

      await activateGeminiCreateVideoMode(page, { aspect, template, imagePath, log });

      const input = await locatePromptInput(page);
      await input.click();
      await sleep(250);
      const filled = await input.fill(String(prompt).trim()).then(() => true, () => false);
      if (!filled) {
        await page.keyboard.press('Control+A').catch(() => {});
        await page.keyboard.press('Backspace').catch(() => {});
        await page.keyboard.insertText(String(prompt).trim());
      }
      await sleep(500);

      let beforeCount = await page.locator('model-response').count().catch(() => 0);
      log(`Submitting Veo video prompt to Gemini Pro (${account.email}, ${aspect})...`);

      const sendBtn = page.locator(
        'button.send-button, button[aria-label="Send message"], button[aria-label*="Send" i][mat-icon-button], button[aria-label*="Submit" i]'
      ).filter({ visible: true }).first();
      const sendReadyDeadline = Date.now() + 15_000;
      while (Date.now() < sendReadyDeadline) {
        const isVis = await sendBtn.isVisible().catch(() => false);
        const isDisabled = isVis ? await sendBtn.evaluate(b => b.disabled || b.getAttribute('aria-disabled') === 'true').catch(() => true) : true;
        if (isVis && !isDisabled) break;
        await sleep(400);
      }
      if (await sendBtn.isVisible().catch(() => false)) {
        await sendBtn.click();
      } else {
        await page.keyboard.press('Enter');
      }

      const deadline = Date.now() + 720_000;
      let readyVideoSrc = '';
      let quotaExceeded = false;
      let textError = '';
      let continueRetries = 0;

      while (Date.now() < deadline) {
        await sleep(2500);
        const state = await page.evaluate(prevCount => {
          const responses = [...document.querySelectorAll('model-response')];
          if (responses.length <= prevCount) return { ready: false };
          const last = responses[responses.length - 1];
          const vid = last.querySelector('generated-video video, video-player video, video');
          const src = vid ? (vid.currentSrc || vid.src || '') : '';
          const dlVisible = Boolean(last.querySelector('button[aria-label="Download video"], button[aria-label*="Download" i]'));
          const stopBtn = Boolean(document.querySelector('button[aria-label*="Stop" i], button.stop-button, mat-icon[fonticon="stop"]'));
          const spinner = Boolean(last.querySelector('mat-progress-spinner, .thinking-indicator, .loading-indicator'));
          const text = (last.innerText || '').replace(/\s+/g, ' ').trim();
          return { ready: true, src, dlVisible, streaming: stopBtn || spinner, text };
        }, beforeCount);

        if (!state.ready) continue;
        if (state.src && (/^https?:/i.test(state.src) || /^blob:/i.test(state.src))) {
          readyVideoSrc = state.src;
          break;
        }
        if (state.dlVisible && !state.streaming) {
          break;
        }
        if (!state.streaming && state.text && state.text.length > 15 && !/generating|creating your video|check back|video is ready/i.test(state.text)) {
          if (/limit|quota|try again tomorrow|reached.*limit|more videos|too many/i.test(state.text)) {
            quotaExceeded = true;
            textError = state.text;
            break;
          }
          // Wait briefly in case video element mounts right after text intro finishes streaming
          await sleep(4000);
          const recheckSrc = await page.evaluate(() => {
            const responses = [...document.querySelectorAll('model-response')];
            const last = responses[responses.length - 1];
            const v = last?.querySelector('generated-video video, video-player video, video');
            return v ? (v.currentSrc || v.src || '') : '';
          }).catch(() => '');
          if (recheckSrc) {
            readyVideoSrc = recheckSrc;
            break;
          }
          if (continueRetries < 2 && /having a hard time|can i help you with something else|something went wrong|encountered an error|try your request again/i.test(state.text)) {
            continueRetries++;
            const redoBtn = page.locator('model-response').last().locator('button[aria-label="Redo"]').filter({ visible: true }).first();
            if (await redoBtn.isVisible().catch(() => false)) {
              log(`Transient Gemini error detected — clicking "Redo" in the same chat (retry ${continueRetries}/2)...`);
              beforeCount = Math.max(0, (await page.locator('model-response').count().catch(() => beforeCount + 1)) - 1);
              await redoBtn.click({ force: true });
              await sleep(5000);
            } else {
              log(`Transient Gemini refusal detected — sending "continue" in the same chat (retry ${continueRetries}/2)...`);
              beforeCount = await page.locator('model-response').count().catch(() => beforeCount + 1);
              const retryInput = await locatePromptInput(page);
              await retryInput.click();
              await sleep(250);
              const retryFilled = await retryInput.fill('continue').then(() => true, () => false);
              if (!retryFilled) {
                await page.keyboard.insertText('continue');
              }
              await sleep(400);
              if (await sendBtn.isVisible().catch(() => false)) {
                await sendBtn.click();
              } else {
                await page.keyboard.press('Enter');
              }
            }
            continue;
          }
          textError = state.text;
          break;
        }
      }

      if (quotaExceeded) {
        log(`Gemini Pro video quota reached for ${account.email}; marking exhausted for today and checking next account...`);
        const st = readGeminiProState();
        const today = todayUtcKey();
        if (!st.exhaustedByDate || typeof st.exhaustedByDate !== 'object') st.exhaustedByDate = {};
        const list = Array.isArray(st.exhaustedByDate[today]) ? st.exhaustedByDate[today] : [];
        if (!list.includes(account.email)) list.push(account.email);
        st.exhaustedByDate[today] = list;
        saveGeminiProState(st);
        continue;
      }

      if (!readyVideoSrc) {
        const lastDlBtn = page.locator('model-response').last().locator('button[aria-label="Download video"]').first();
        if (!(await lastDlBtn.isVisible().catch(() => false))) {
          throw new Error(textError ? `Gemini Pro refused/failed video: ${textError.slice(0, 240)}` : 'Timed out waiting for Gemini Pro video.');
        }
      }

      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      const tmpOut = `${outFile}.${process.pid}.${Date.now()}.tmp.mp4`;
      let saved = false;

      if (readyVideoSrc) {
        log('Downloading generated MP4 from Gemini Pro video player...');
        const buf = await fetchGeminiVideoBuffer(page, readyVideoSrc);
        if (buf && buf.length > 8192) {
          fs.writeFileSync(tmpOut, buf);
          fs.renameSync(tmpOut, outFile);
          saved = true;
        }
      }

      if (!saved) {
        const lastDlBtn = page.locator('model-response').last().locator('button[aria-label="Download video"]').first();
        await lastDlBtn.waitFor({ state: 'visible', timeout: 15000 });
        const dlDir = path.join(process.env.USERPROFILE || process.env.HOME || '', 'Downloads');
        const beforeDlFiles = new Set(fs.existsSync(dlDir) ? fs.readdirSync(dlDir) : []);
        const dlPromise = page.waitForEvent('download', { timeout: 120000 }).catch(() => null);
        await lastDlBtn.click({ force: true });
        const dl = await dlPromise;
        if (dl) {
          try {
            await dl.saveAs(tmpOut);
            if (fs.existsSync(tmpOut) && fs.statSync(tmpOut).size > 8192) {
              fs.renameSync(tmpOut, outFile);
              saved = true;
            }
          } catch {
            // Playwright CDP download.saveAs can throw ENOENT on Windows when Chrome writes directly to Downloads
          }
          if (!saved && dl.url() && /^https?:/i.test(dl.url())) {
            const buf = await fetchGeminiVideoBuffer(page, dl.url());
            if (buf && buf.length > 8192) {
              fs.writeFileSync(tmpOut, buf);
              fs.renameSync(tmpOut, outFile);
              saved = true;
            }
          }
        }
        if (!saved && fs.existsSync(dlDir)) {
          const suggested = dl?.suggestedFilename?.() || '';
          for (let w = 0; w < 20; w++) {
            const candidates = fs.readdirSync(dlDir)
              .filter(n => (!beforeDlFiles.has(n) || (suggested && n === suggested)) && /\.mp4$/i.test(n) && !/\.crdownload$/i.test(n))
              .map(n => ({ p: path.join(dlDir, n), mt: fs.statSync(path.join(dlDir, n)).mtimeMs, sz: fs.statSync(path.join(dlDir, n)).size }))
              .filter(x => x.sz > 8192)
              .sort((a, b) => b.mt - a.mt);
            if (candidates.length > 0) {
              fs.copyFileSync(candidates[0].p, tmpOut);
              fs.renameSync(tmpOut, outFile);
              saved = true;
              break;
            }
            await sleep(500);
          }
        }
      }

      if (!saved || !fs.existsSync(outFile)) {
        throw new Error('Failed to download the generated Gemini Pro MP4 video.');
      }

      const szMb = (fs.statSync(outFile).size / (1024 * 1024)).toFixed(2);
      log(`Saved Gemini Pro video (${szMb} MB) to ${outFile}`);
      return {
        file: outFile,
        account: account.email,
        url: page.url(),
        source: 'gemini-pro-browser'
      };
    }

    throw new Error('All available Gemini Pro accounts have reached today’s video generation quota.');
  } finally {
    await browser.close().catch(() => {});
  }
}
