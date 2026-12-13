import fs from 'node:fs';
import path from 'node:path';
import { connect } from './flow-video.mjs';

export const AGENT_ROUTER_LOGIN_URL = 'https://agentrouter.org/login';
export const AGENT_ROUTER_CONSOLE_URL = 'https://agentrouter.org/console';
export const GITHUB_LOGIN_URL = 'https://github.com/login';

const MAX_HISTORY = 120;
const MAX_LOGS = 80;

let activeRunPromise = null;
let tickerStarted = false;
const liveLogs = [];

function pushLog(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  liveLogs.unshift(line);
  if (liveLogs.length > MAX_LOGS) liveLogs.length = MAX_LOGS;
  console.log(`[agent-router] ${msg}`);
}

export function getCurrentUtcDate(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  return d.toISOString().slice(0, 10); // YYYY-MM-DD in UTC
}

export function getNextUtcMidnightIso(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0));
  return next.toISOString();
}

export function stateFilePath(root) {
  return path.join(root, 'projects', 'agent-router-checkin', 'state.json');
}

function defaultState() {
  return {
    version: 1,
    settings: {
      autoCheckOnStart: true,
      forceFreshLogin: true,
      closeTabAfterLogin: false,
      dailyCreditUsd: 25,
    },
    lastLoginUtcDate: null,
    lastLoginAt: null,
    lastAutoAttemptUtcDate: null,
    lastAccount: null,
    lastBalanceText: null,
    lastAttemptAt: null,
    lastStatus: 'never', // 'never' | 'ok' | 'needs-github-auth' | 'error'
    lastMessage: 'Not checked in yet.',
    history: [],
  };
}

export function readAgentRouterState(root) {
  const file = stateFilePath(root);
  const base = defaultState();
  try {
    if (!fs.existsSync(file)) return base;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object') return base;
    return {
      ...base,
      ...raw,
      settings: {
        ...base.settings,
        ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
      },
      history: Array.isArray(raw.history) ? raw.history : [],
    };
  } catch {
    return base;
  }
}

export function writeAgentRouterState(root, state) {
  const file = stateFilePath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return state;
}

export function isNewUtcDay(state, now = new Date()) {
  const todayUtc = getCurrentUtcDate(now);
  return !state?.lastLoginUtcDate || state.lastLoginUtcDate !== todayUtc;
}

export function computeCheckinStats(history = [], dailyCreditUsd = 25, now = new Date()) {
  const okDates = [...new Set(
    (Array.isArray(history) ? history : [])
      .filter(h => h && h.status === 'ok' && typeof h.utcDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h.utcDate))
      .map(h => h.utcDate)
  )].sort();

  const totalDays = okDates.length;
  const totalEstimatedUsd = totalDays * (Number(dailyCreditUsd) || 25);

  // Calculate current UTC streak (counting today or yesterday if today not yet logged in)
  let streak = 0;
  if (okDates.length) {
    const dateSet = new Set(okDates);
    const todayUtc = getCurrentUtcDate(now);
    const d = new Date(`${todayUtc}T00:00:00.000Z`);
    if (!dateSet.has(todayUtc)) {
      d.setUTCDate(d.getUTCDate() - 1);
    }
    while (dateSet.has(d.toISOString().slice(0, 10))) {
      streak++;
      d.setUTCDate(d.getUTCDate() - 1);
    }
  }

  return { totalDays, totalEstimatedUsd, streak };
}

export function getAgentRouterPublicState(root, now = new Date()) {
  const state = readAgentRouterState(root);
  const todayUtc = getCurrentUtcDate(now);
  const loggedInToday = state.lastLoginUtcDate === todayUtc;
  const stats = computeCheckinStats(state.history, state.settings.dailyCreditUsd, now);
  return {
    ...state,
    todayUtc,
    nextUtcMidnight: getNextUtcMidnightIso(now),
    loggedInToday,
    needsCheckinToday: !loggedInToday,
    running: Boolean(activeRunPromise),
    stats,
    logs: [...liveLogs],
  };
}

export function updateAgentRouterSettings(root, patch = {}) {
  const state = readAgentRouterState(root);
  const nextSettings = { ...state.settings };
  if (typeof patch.autoCheckOnStart === 'boolean') nextSettings.autoCheckOnStart = patch.autoCheckOnStart;
  if (typeof patch.forceFreshLogin === 'boolean') nextSettings.forceFreshLogin = patch.forceFreshLogin;
  if (typeof patch.closeTabAfterLogin === 'boolean') nextSettings.closeTabAfterLogin = patch.closeTabAfterLogin;
  if (patch.dailyCreditUsd !== undefined) {
    const num = Number(patch.dailyCreditUsd);
    if (Number.isFinite(num) && num >= 0 && num <= 10000) nextSettings.dailyCreditUsd = num;
  }
  state.settings = nextSettings;
  writeAgentRouterState(root, state);
  return getAgentRouterPublicState(root);
}

function appendHistoryEntry(state, entry) {
  const next = [entry, ...(Array.isArray(state.history) ? state.history : [])];
  if (next.length > MAX_HISTORY) next.length = MAX_HISTORY;
  state.history = next;
}

export function markLoggedInTodayManually(root, { account = null, note = 'Marked manually by user' } = {}, now = new Date()) {
  const state = readAgentRouterState(root);
  const todayUtc = getCurrentUtcDate(now);
  const iso = (now instanceof Date ? now : new Date(now)).toISOString();
  state.lastLoginUtcDate = todayUtc;
  state.lastLoginAt = iso;
  state.lastAttemptAt = iso;
  state.lastStatus = 'ok';
  state.lastMessage = note;
  if (account) state.lastAccount = String(account).trim();
  appendHistoryEntry(state, {
    utcDate: todayUtc,
    at: iso,
    trigger: 'manual-mark',
    status: 'ok',
    account: state.lastAccount,
    message: note,
  });
  writeAgentRouterState(root, state);
  return getAgentRouterPublicState(root, now);
}

export function resetTodayCheckin(root, now = new Date()) {
  const state = readAgentRouterState(root);
  const todayUtc = getCurrentUtcDate(now);
  if (state.lastLoginUtcDate === todayUtc) {
    // Roll back to previous successful UTC date if any
    const prevOk = (state.history || []).find(h => h.status === 'ok' && h.utcDate && h.utcDate !== todayUtc);
    state.lastLoginUtcDate = prevOk ? prevOk.utcDate : null;
    state.lastLoginAt = prevOk ? prevOk.at : null;
  }
  if (state.lastAutoAttemptUtcDate === todayUtc) {
    state.lastAutoAttemptUtcDate = null;
  }
  state.history = (state.history || []).filter(h => !(h.utcDate === todayUtc && h.status === 'ok'));
  state.lastStatus = 'never';
  state.lastMessage = `Reset today's (${todayUtc} UTC) record. Ready to log in again.`;
  writeAgentRouterState(root, state);
  return getAgentRouterPublicState(root, now);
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

async function isConsoleAuthenticated(page) {
  const url = page.url();
  if (!/agentrouter\.org/i.test(url)) return false;
  // First check Agent Router's own session API (works even if SPA stayed on /login after popup OAuth!)
  const apiAuthed = await page.evaluate(async () => {
    try {
      const r = await fetch('/api/user/self', { credentials: 'include' });
      if (!r.ok) return false;
      const d = await r.json().catch(() => null);
      return Boolean(d && d.success && d.data && (d.data.username || d.data.id));
    } catch {
      return false;
    }
  }).catch(() => false);
  if (apiAuthed) return true;

  if (/\/login\b|\/register\b/i.test(url)) return false;
  return page.evaluate(() => {
    const bodyText = document.body?.innerText || '';
    if ((/Continue with GitHub/i.test(bodyText) || /使用\s*GitHub/i.test(bodyText)) && (/Sign in with Email/i.test(bodyText) || /邮箱|用户名/i.test(bodyText))) {
      return false;
    }
    // Console pages show sidebar items or user handle in top right (English or Chinese)
    const hasConsoleNav = /Dashboard|API Token|Usage log|Model Status|Wallet|Personal Setting|当前余额|账户数据|令牌|钱包|个人设置|退出/i.test(bodyText);
    const hasUserHandle = /\bgithub_[a-zA-Z0-9_-]+\b/.test(bodyText);
    return location.pathname.startsWith('/console') && (hasConsoleNav || hasUserHandle);
  }).catch(() => false);
}

async function extractAccountInfo(page) {
  return page.evaluate(() => {
    const text = document.body?.innerText || '';
    // Look for github_XXXXXX or top-right header dropdown button text
    let account = null;
    const ghMatch = text.match(/\bgithub_[a-zA-Z0-9_-]+\b/);
    if (ghMatch) {
      account = ghMatch[0];
    } else {
      const header = document.querySelector('header, nav, .semi-navigation-header');
      if (header) {
        const candidates = [...header.querySelectorAll('button, a, span')]
          .map(el => (el.innerText || '').trim())
          .filter(t => t.length >= 3 && t.length <= 40 && !/^(Agent Router|Home|Console|Pricing|QQ|Discord|Docs|Sign in|Sign up|English|中文)$/i.test(t));
        if (candidates.length) account = candidates[candidates.length - 1];
      }
    }

    // Prefer the exact "Current balance" / "当前余额" figure from Account Data card
    let balanceText = null;
    const currentBalMatch = text.match(/(?:Current\s+balance|当前余额|剩余额度)[^\$\d]{0,30}(\$[\d,]+(?:\.\d{1,4})?)/i);
    if (currentBalMatch) {
      balanceText = currentBalMatch[1];
    } else {
      const balMatch = text.match(/\$[\d,]+(?:\.\d{1,4})?/);
      if (balMatch) balanceText = balMatch[0];
    }

    return { account, balanceText };
  }).catch(() => ({ account: null, balanceText: null }));
}

function parseUsd(text) {
  if (!text) return null;
  const n = Number(String(text).replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

async function clickContinueWithGithub(page) {
  const selectors = [
    'button:has-text("Continue with GitHub")',
    'a:has-text("Continue with GitHub")',
    '[role="button"]:has-text("Continue with GitHub")',
    'button:has-text("使用 GitHub 继续")',
    'button:has-text("GitHub 登录")',
    'button:has-text("GitHub")',
    'a[href*="github"]',
  ];
  for (const sel of selectors) {
    const loc = page.locator(sel).filter({ visible: true }).first();
    if (await loc.isVisible().catch(() => false)) {
      await loc.click({ timeout: 10000 });
      return sel;
    }
  }
  return null;
}

async function logoutFromAgentRouter(context, page, log = pushLog) {
  log('Currently logged in — logging out of Agent Router first so a fresh GitHub login claims the $25 credit...');

  let uiLoggedOut = false;

  // Step 1: Try clicking the top-right user dropdown (e.g. "github_723181 v") and then "Quit" / "退出"
  try {
    const triggerSelectors = [
      'header button:has-text("github_")',
      'header [role="button"]:has-text("github_")',
      'nav button:has-text("github_")',
      'button:has-text("github_")',
      'header .semi-dropdown-trigger',
      'header [class*="avatar"]',
      '.semi-navigation-footer .semi-dropdown-trigger',
    ];

    let openedMenu = false;
    for (const sel of triggerSelectors) {
      const trigger = page.locator(sel).filter({ visible: true }).first();
      if (await trigger.isVisible().catch(() => false)) {
        await trigger.click({ timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(700);
        openedMenu = true;
        break;
      }
    }

    if (openedMenu) {
      const logoutSelectors = [
        '[role="menuitem"]:has-text("Quit")',
        'li:has-text("Quit")',
        'button:has-text("Quit")',
        '[role="menuitem"]:has-text("退出")',
        'li:has-text("退出")',
        'button:has-text("退出")',
        '[role="menuitem"]:has-text("Logout")',
        '[role="menuitem"]:has-text("Log out")',
        '[role="menuitem"]:has-text("Sign out")',
        'li:has-text("Logout")',
        'li:has-text("Log out")',
        'li:has-text("Sign out")',
      ];
      for (const sel of logoutSelectors) {
        const item = page.locator(sel).filter({ visible: true }).first();
        if (await item.isVisible().catch(() => false)) {
          log(`Clicking logout menu item (${sel})...`);
          await item.click({ timeout: 5000 }).catch(() => {});
          await page.waitForTimeout(1800);
          uiLoggedOut = true;
          break;
        }
      }
    }
  } catch {}

  // Step 2: Also hit Agent Router's server-side logout API (One-API / New-API standard) as a safeguard
  if (!uiLoggedOut || (await isConsoleAuthenticated(page))) {
    try {
      await page.evaluate(async () => {
        for (const ep of ['/api/user/logout', '/api/logout']) {
          try { await fetch(ep, { method: 'GET', credentials: 'include' }); } catch {}
          try { await fetch(ep, { method: 'POST', credentials: 'include' }); } catch {}
        }
      });
    } catch {}
  }

  // Step 3: Clear ONLY agentrouter.org cookies & storage (never touches github.com!)
  await clearAgentRouterSessionOnly(context, page);
  await page.goto(AGENT_ROUTER_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 35000 });
  await page.waitForTimeout(1500);
}

async function clearAgentRouterSessionOnly(context, page) {
  // Clears ONLY agentrouter.org cookies/storage while keeping github.com session intact!
  try {
    await context.clearCookies({ domain: 'agentrouter.org' });
  } catch {
    // Fallback for older Playwright versions that don't support domain filter on clearCookies
    try {
      const all = await context.cookies();
      const nonAgentRouter = all.filter(c => !/agentrouter\.org$/i.test(String(c.domain || '').replace(/^\./, '')));
      if (nonAgentRouter.length !== all.length) {
        await context.clearCookies();
        if (nonAgentRouter.length) await context.addCookies(nonAgentRouter);
      }
    } catch {}
  }
  try {
    if (/agentrouter\.org/i.test(page.url())) {
      await page.evaluate(() => {
        try { localStorage.clear(); } catch {}
        try { sessionStorage.clear(); } catch {}
      });
    }
  } catch {}
}

async function performBrowserLogin({ forceFreshLogin = true, closeTabAfterLogin = false, log = pushLog } = {}) {
  const browser = await connect(log);
  let page = null;
  let createdNewTab = false;

  try {
    const ctx = browser.contexts()[0];
    if (!ctx) throw new Error('No browser context available in debug Chrome.');

    page = ctx.pages().find(p => /agentrouter\.org/i.test(p.url()));
    if (!page) {
      page = await ctx.newPage();
      createdNewTab = true;
    }

    log('Opening Agent Router console to check current session...');
    await page.goto(AGENT_ROUTER_CONSOLE_URL, { waitUntil: 'domcontentloaded', timeout: 35000 });
    await page.waitForTimeout(2200);

    let balanceBefore = null;
    let alreadyLoggedIn = await isConsoleAuthenticated(page);

    if (alreadyLoggedIn) {
      const beforeInfo = await extractAccountInfo(page);
      balanceBefore = beforeInfo.balanceText;
      if (balanceBefore) log(`Balance before re-login: ${balanceBefore}`);

      if (forceFreshLogin) {
        await logoutFromAgentRouter(ctx, page, log);
        alreadyLoggedIn = await isConsoleAuthenticated(page);
      }
    }

    // If not authenticated (or we just logged out), click "Continue with GitHub"
    if (!alreadyLoggedIn) {
      if (!/\/login\b/i.test(page.url())) {
        await page.goto(AGENT_ROUTER_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 35000 });
        await page.waitForTimeout(1500);
      }

      const clickedSel = await clickContinueWithGithub(page);
      if (!clickedSel) {
        // Double-check in case page auto-redirected to console while waiting
        if (!(await isConsoleAuthenticated(page))) {
          throw new Error('Could not find the "Continue with GitHub" button on agentrouter.org/login.');
        }
      } else {
        log(`Clicked "Continue with GitHub" (${clickedSel}). Waiting for GitHub OAuth redirect...`);
      }

      const deadline = Date.now() + 90_000;
      let promptedUserForGithub = false;
      let activeOauthPage = page;

      while (Date.now() < deadline) {
        await page.waitForTimeout(1500);

        // Watch ALL open tabs in case clicking "Continue with GitHub" opened a popup/new tab
        const allPages = ctx.pages().filter(p => !p.isClosed());
        const arPages = allPages.filter(p => /agentrouter\.org/i.test(p.url()));
        const ghPage = allPages.find(p => /github\.com/i.test(p.url()));

        // Check if ANY agentrouter.org tab is now authenticated (via /api/user/self or /console UI)
        let authedPage = null;
        for (const p of arPages) {
          if (await isConsoleAuthenticated(p)) {
            authedPage = p;
            break;
          }
        }
        if (authedPage) {
          page = authedPage;
          log(`Reached authenticated Agent Router session (${page.url()}).`);
          break;
        }

        // Handle GitHub OAuth authorize or login on either the main page or popup tab
        const targetGh = ghPage || (/github\.com/i.test(activeOauthPage.url()) ? activeOauthPage : null);
        if (targetGh) {
          const ghUrl = targetGh.url();
          if (/github\.com\/login\/oauth\/authorize/i.test(ghUrl)) {
            const authBtn = targetGh.locator('button[name="authorize"], #js-oauth-authorize-btn, button:has-text("Authorize")').filter({ visible: true }).first();
            if (await authBtn.isVisible().catch(() => false)) {
              log('GitHub OAuth authorize prompt detected — clicking Authorize...');
              await authBtn.click().catch(() => {});
              await targetGh.waitForTimeout(2000);
              continue;
            }
          }
          if (/github\.com\/(login|session|sessions\/two-factor)/i.test(ghUrl)) {
            if (!promptedUserForGithub) {
              promptedUserForGithub = true;
              await bringPageToFront(targetGh);
              log('GitHub sign-in / 2FA is required in the debug Chrome window. Waiting up to 90s for you to sign in...');
            }
            continue;
          }
        }

        const curUrl = page.url();
        // If we landed on agentrouter.org root after OAuth callback, navigate to /console
        if (/^https?:\/\/(?:www\.)?agentrouter\.org\/?(\?.*)?$/i.test(curUrl)) {
          await page.goto(AGENT_ROUTER_CONSOLE_URL, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
        }
      }

      if (!(await isConsoleAuthenticated(page))) {
        const finalUrl = page.url();
        if (/github\.com/i.test(finalUrl)) {
          return {
            ok: false,
            status: 'needs-github-auth',
            message: 'GitHub sign-in is required in the Flow debug Chrome window. Sign into GitHub once there, then click "Login Now".',
            url: finalUrl,
          };
        }
        throw new Error(`Timed out waiting for Agent Router console after GitHub OAuth (stuck at ${finalUrl}).`);
      }
    } else {
      log('Agent Router session is already active in debug Chrome.');
    }

    // Visit /console dashboard to make sure daily login/check-in triggers and read account info
    if (!/agentrouter\.org\/console/i.test(page.url())) {
      await page.goto(AGENT_ROUTER_CONSOLE_URL, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
    }
    await page.waitForTimeout(2500);
    const info = await extractAccountInfo(page);
    let balanceDeltaNote = '';
    const beforeNum = parseUsd(balanceBefore);
    const afterNum = parseUsd(info.balanceText);
    if (beforeNum !== null && afterNum !== null) {
      const delta = afterNum - beforeNum;
      const sign = delta >= 0 ? '+' : '-';
      balanceDeltaNote = ` (${balanceBefore} → ${info.balanceText}, ${sign}$${Math.abs(delta).toFixed(2)})`;
    } else if (info.balanceText) {
      balanceDeltaNote = ` (balance: ${info.balanceText})`;
    }
    log(`Logged in to Agent Router${info.account ? ` as ${info.account}` : ''}${balanceDeltaNote}.`);

    if (closeTabAfterLogin && createdNewTab && page && !page.isClosed()) {
      await page.close().catch(() => {});
    }

    return {
      ok: true,
      status: 'ok',
      account: info.account,
      balanceText: info.balanceText,
      balanceBefore,
      url: page.isClosed() ? AGENT_ROUTER_CONSOLE_URL : page.url(),
      message: `Signed in via GitHub${info.account ? ` (${info.account})` : ''}${balanceDeltaNote}.`,
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

export async function runAgentRouterCheckin(root, { force = false, trigger = 'manual' } = {}) {
  if (activeRunPromise) {
    return activeRunPromise;
  }

  activeRunPromise = (async () => {
    const state = readAgentRouterState(root);
    const now = new Date();
    const todayUtc = getCurrentUtcDate(now);

    if (!force && !isNewUtcDay(state, now)) {
      pushLog(`Already logged in for UTC day ${todayUtc} (last login: ${state.lastLoginAt}). Skipping.`);
      return {
        ok: true,
        skipped: true,
        reason: 'already-logged-in-today',
        state: getAgentRouterPublicState(root),
      };
    }

    const isAutoTrigger = trigger === 'server-start' || trigger === 'utc-ticker';
    if (!force && isAutoTrigger && state.lastAutoAttemptUtcDate === todayUtc) {
      pushLog(`Auto-login already attempted once today (${todayUtc} UTC). Skipping further auto-runs until next UTC day.`);
      return {
        ok: state.lastStatus === 'ok',
        skipped: true,
        reason: 'already-attempted-today',
        state: getAgentRouterPublicState(root),
      };
    }

    pushLog(`Starting Agent Router daily GitHub login (UTC day: ${todayUtc}, trigger: ${trigger}, force: ${force})...`);
    state.lastAttemptAt = now.toISOString();
    if (isAutoTrigger) {
      state.lastAutoAttemptUtcDate = todayUtc;
    }
    writeAgentRouterState(root, state);

    try {
      const result = await performBrowserLogin({
        forceFreshLogin: Boolean(state.settings.forceFreshLogin),
        closeTabAfterLogin: Boolean(state.settings.closeTabAfterLogin),
        log: pushLog,
      });

      const finishedAt = new Date().toISOString();
      const freshState = readAgentRouterState(root);
      freshState.lastAttemptAt = finishedAt;

      if (result.ok) {
        freshState.lastLoginUtcDate = todayUtc;
        freshState.lastLoginAt = finishedAt;
        if (result.account) freshState.lastAccount = result.account;
        if (result.balanceText) freshState.lastBalanceText = result.balanceText;
        freshState.lastStatus = 'ok';
        freshState.lastMessage = result.message;
        appendHistoryEntry(freshState, {
          utcDate: todayUtc,
          at: finishedAt,
          trigger,
          status: 'ok',
          account: result.account || freshState.lastAccount,
          balanceText: result.balanceText || null,
          message: result.message,
        });
        writeAgentRouterState(root, freshState);
        return {
          ok: true,
          skipped: false,
          result,
          state: getAgentRouterPublicState(root),
        };
      }

      // e.g. needs-github-auth
      freshState.lastStatus = result.status || 'error';
      freshState.lastMessage = result.message || 'Login did not complete.';
      appendHistoryEntry(freshState, {
        utcDate: todayUtc,
        at: finishedAt,
        trigger,
        status: freshState.lastStatus,
        account: freshState.lastAccount,
        message: freshState.lastMessage,
      });
      writeAgentRouterState(root, freshState);
      return {
        ok: false,
        skipped: false,
        result,
        state: getAgentRouterPublicState(root),
      };
    } catch (err) {
      const finishedAt = new Date().toISOString();
      const errMsg = String(err?.message || err);
      pushLog(`Login failed: ${errMsg}`);
      const freshState = readAgentRouterState(root);
      freshState.lastAttemptAt = finishedAt;
      freshState.lastStatus = 'error';
      freshState.lastMessage = errMsg;
      appendHistoryEntry(freshState, {
        utcDate: todayUtc,
        at: finishedAt,
        trigger,
        status: 'error',
        account: freshState.lastAccount,
        message: errMsg,
      });
      writeAgentRouterState(root, freshState);
      return {
        ok: false,
        skipped: false,
        error: errMsg,
        state: getAgentRouterPublicState(root),
      };
    }
  })().finally(() => {
    activeRunPromise = null;
  });

  return activeRunPromise;
}

export async function openAgentRouterInDebugChrome(target = 'console') {
  const urlMap = {
    console: AGENT_ROUTER_CONSOLE_URL,
    login: AGENT_ROUTER_LOGIN_URL,
    github: GITHUB_LOGIN_URL,
  };
  const targetUrl = urlMap[String(target || 'console').toLowerCase()] || AGENT_ROUTER_CONSOLE_URL;
  const browser = await connect(pushLog);
  try {
    const ctx = browser.contexts()[0];
    let page = ctx.pages().find(p =>
      target === 'github' ? /github\.com/i.test(p.url()) : /agentrouter\.org/i.test(p.url())
    );
    if (!page) {
      page = await ctx.newPage();
    }
    await bringPageToFront(page);
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    return { ok: true, url: page.url() };
  } finally {
    await browser.close().catch(() => {});
  }
}

export function startAgentRouterAutoCheck(root) {
  if (tickerStarted) return;
  tickerStarted = true;

  const checkIfDue = (trigger) => {
    const state = readAgentRouterState(root);
    if (!state.settings.autoCheckOnStart) return;
    if (!isNewUtcDay(state)) return;
    // Strict once-per-UTC-day guard: never auto-run more than once per UTC day even if an attempt fails or server restarts!
    const todayUtc = getCurrentUtcDate();
    if (state.lastAutoAttemptUtcDate === todayUtc) return;
    if (activeRunPromise) return;
    runAgentRouterCheckin(root, { force: false, trigger }).catch(() => {});
  };

  // Check shortly after server startup
  setTimeout(() => checkIfDue('server-start'), 6_000);
  // Also check every 5 minutes in case the server stays running past 00:00 UTC
  setInterval(() => checkIfDue('utc-ticker'), 5 * 60_000);

  const st = readAgentRouterState(root);
  const todayUtc = getCurrentUtcDate();
  if (st.lastLoginUtcDate === todayUtc) {
    pushLog(`Daily UTC check-in already complete for ${todayUtc}. Next auto-login at 00:00 UTC.`);
  } else if (st.lastAutoAttemptUtcDate === todayUtc) {
    pushLog(`Auto-login already attempted once for ${todayUtc} UTC. Use "Login Now" in the UI to retry manually.`);
  } else if (st.settings.autoCheckOnStart) {
    pushLog(`New UTC day (${todayUtc}) detected — scheduled automatic GitHub login in 6s.`);
  }
}
