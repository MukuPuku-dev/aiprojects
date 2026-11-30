import { connect } from './flow-video.mjs';

const CHATGPT_URL = 'https://chatgpt.com/';
const LIMIT_RE = /you['’]?ve reached|usage limit|message limit|limit reached|too many requests|try again later|rate limit|free plan limit/i;

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function bringPageToFront(page) {
  try {
    const cdp = await page.context().newCDPSession(page);
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
    await cdp.detach().catch(() => {});
  } catch {}
  await page.bringToFront().catch(() => {});
}

async function findOrOpenChatGptPage(browser) {
  const ctx = browser.contexts()[0];
  let page = ctx.pages().find(p => /chatgpt\.com|chat\.openai\.com/i.test(p.url()));
  if (!page) {
    page = await ctx.newPage();
  }
  await bringPageToFront(page);
  await page.goto(CHATGPT_URL, { waitUntil: 'domcontentloaded', timeout: 35000 });
  await page.waitForTimeout(2500);
  return page;
}

async function locatePromptInput(page) {
  const selectors = [
    '#prompt-textarea',
    'div.ProseMirror[contenteditable="true"]',
    'div[id="prompt-textarea"][contenteditable="true"]',
    'textarea[data-id="root"]',
    'textarea[placeholder*="Ask" i]',
    'textarea[placeholder*="Message" i]',
    'div[role="textbox"][contenteditable="true"]',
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

async function isLoginRequired(page) {
  const url = page.url();
  if (/auth\.openai\.com|\/auth\/login/i.test(url)) return true;
  const inputVisible = await page.locator('#prompt-textarea, div.ProseMirror[contenteditable="true"]').first().isVisible().catch(() => false);
  if (inputVisible) return false;
  const loginBtn = page.locator('button[data-testid="login-button"], button:has-text("Log in")').first();
  return loginBtn.isVisible().catch(() => false);
}

async function dismissBlockingModals(page) {
  const dismissSelectors = [
    'button:has-text("Stay logged out")',
    'button:has-text("Maybe later")',
    'button:has-text("Dismiss")',
    'button[aria-label="Close"]'
  ];
  for (const sel of dismissSelectors) {
    const btn = page.locator(sel).filter({ visible: true }).first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.click().catch(() => {});
      await page.waitForTimeout(300);
    }
  }
}

async function extractLatestChatGptResponse(page) {
  return page.evaluate(() => {
    const msgs = [
      ...document.querySelectorAll('[data-message-author-role="assistant"]'),
      ...document.querySelectorAll('article[data-testid^="conversation-turn-"] .markdown')
    ];
    const assistantNodes = [...document.querySelectorAll('[data-message-author-role="assistant"]')];
    const last = assistantNodes.length ? assistantNodes[assistantNodes.length - 1] : msgs[msgs.length - 1];
    if (!last) return '';

    const normalize = raw => {
      let s = String(raw || '').trim();
      if ((s.includes('{') && s.includes('}')) || (s.includes('[') && s.includes(']'))) {
        s = s.replace(/[\u201C\u201D]/g, '"');
      }
      return s;
    };

    const codeBlocks = [...last.querySelectorAll('pre code, pre')]
      .map(el => normalize(el.innerText || el.textContent || ''))
      .filter(Boolean);
    const jsonBlock = codeBlocks
      .filter(txt => (txt.includes('{') && txt.includes('}')) || (txt.includes('[') && txt.includes(']')))
      .sort((a, b) => b.length - a.length)[0];
    if (jsonBlock) return jsonBlock;

    const md = last.querySelector('.markdown, .prose');
    if (md) {
      const txt = normalize(md.innerText || md.textContent || '');
      if (txt) return txt;
    }

    return normalize(last.innerText || last.textContent || '');
  });
}

async function submitAndWaitChatGptResponse(page, prompt, log) {
  await dismissBlockingModals(page);

  if (await isLoginRequired(page)) {
    throw new Error('ChatGPT sign-in is required. Click "Open Debug Chrome" to sign into chatgpt.com once in the persistent profile, then retry.');
  }

  const input = await locatePromptInput(page);
  await input.click();
  await page.waitForTimeout(250);

  // Fill ProseMirror / textarea cleanly
  const isTextarea = await input.evaluate(el => el.tagName === 'TEXTAREA').catch(() => false);
  if (isTextarea) {
    await input.fill(prompt);
  } else {
    const filled = await input.fill(prompt).then(() => true, () => false);
    if (!filled) {
      await page.keyboard.press('Control+A').catch(() => {});
      await page.keyboard.press('Backspace').catch(() => {});
      await page.keyboard.insertText(prompt);
    }
  }
  await page.waitForTimeout(450);

  const beforeCount = await page.locator('[data-message-author-role="assistant"]').count().catch(() => 0);
  log('Submitting prompt to ChatGPT in local debug Chrome...');

  const sendBtn = page.locator(
    'button[data-testid="send-button"], button#composer-submit-button, button[aria-label*="Send prompt" i], button[aria-label="Send message"]'
  ).filter({ visible: true }).first();

  if (await sendBtn.isVisible().catch(() => false)) {
    const disabled = await sendBtn.isDisabled().catch(() => false);
    if (!disabled) {
      await sendBtn.click();
    } else {
      await page.keyboard.press('Enter');
    }
  } else {
    await page.keyboard.press('Enter');
  }

  const deadline = Date.now() + 240_000;
  let stableText = '';
  let stableSince = 0;

  while (Date.now() < deadline) {
    await sleep(1200);

    const state = await page.evaluate((prevCount, limitSource) => {
      const re = new RegExp(limitSource, 'i');
      const msgs = [...document.querySelectorAll('[data-message-author-role="assistant"]')];
      const stopBtn = Boolean(
        document.querySelector('button[data-testid="stop-button"], button[aria-label*="Stop streaming" i], button[aria-label*="Stop generating" i]')
      );
      const alertEl = document.querySelector('[role="alert"], .text-token-text-error');
      const alertText = alertEl ? (alertEl.innerText || '').trim() : '';
      const rateLimited = alertText && re.test(alertText) ? alertText.slice(0, 200) : '';

      if (msgs.length <= prevCount) {
        return { ready: false, streaming: true, hasActions: false, rateLimited };
      }

      const last = msgs[msgs.length - 1];
      const streamingClass = Boolean(last.querySelector('.result-streaming, [data-is-streaming="true"]'));
      const turn = last.closest('article') || last.parentElement;
      const hasActions = Boolean(
        turn?.querySelector('button[data-testid="copy-turn-action-button"], button[aria-label*="Copy" i]')
      );

      return {
        ready: true,
        streaming: stopBtn || streamingClass,
        hasActions,
        rateLimited
      };
    }, beforeCount, LIMIT_RE.source);

    if (state.rateLimited) {
      throw new Error(`ChatGPT limit/error: ${state.rateLimited}`);
    }

    if (state.ready && !state.streaming) {
      const text = await extractLatestChatGptResponse(page);
      if (text && text.length >= 15) {
        if (state.hasActions && text === stableText && Date.now() - stableSince >= 1500) {
          log(`ChatGPT browser response received (${text.length} chars).`);
          return text;
        }
        if (text === stableText && Date.now() - stableSince >= 2800) {
          log(`ChatGPT browser response received (${text.length} chars).`);
          return text;
        }
        if (text !== stableText) {
          stableText = text;
          stableSince = Date.now();
        }
      }
    }
  }

  throw new Error('Timed out waiting for ChatGPT browser response in debug Chrome.');
}

/**
 * Runs a prompt through chatgpt.com in the persistent Flow debug Chrome browser.
 */
export async function callChatGptInBrowser({ prompt, log = console.log }) {
  if (!prompt || !String(prompt).trim()) throw new Error('prompt is required.');
  const browser = await connect(log);
  try {
    const page = await findOrOpenChatGptPage(browser);
    const text = await submitAndWaitChatGptResponse(page, prompt, log);
    return { text };
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * Opens one or more AI web tabs (ChatGPT, Claude, Gemini) in the persistent debug Chrome
 * so the user can inspect or verify logins once without hassle.
 */
export async function openAiTabsInDebugChrome({ targets = ['chatgpt', 'claude', 'gemini'], log = console.log } = {}) {
  const URL_MAP = {
    chatgpt: { url: 'https://chatgpt.com/', match: /chatgpt\.com|chat\.openai\.com/i },
    claude: { url: 'https://claude.ai/new', match: /claude\.ai/i },
    gemini: { url: 'https://gemini.google.com/app', match: /gemini\.google\.com/i }
  };
  const browser = await connect(log);
  const opened = [];
  try {
    const ctx = browser.contexts()[0];
    const list = Array.isArray(targets) && targets.length ? targets : ['chatgpt', 'claude', 'gemini'];
    for (const key of list) {
      const spec = URL_MAP[String(key || '').toLowerCase()];
      if (!spec) continue;
      let page = ctx.pages().find(p => spec.match.test(p.url()));
      if (!page) {
        page = await ctx.newPage();
        await page.goto(spec.url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      }
      await bringPageToFront(page);
      opened.push({ key, url: page.url() });
    }
    return { opened };
  } finally {
    await browser.close().catch(() => {});
  }
}
