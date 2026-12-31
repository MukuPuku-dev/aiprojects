import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SELECTORS as S } from './selectors.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const MIN_CREDITS = 15;
export const ACCOUNTS_FILE = path.join(HERE, 'flow-accounts.json');
const EMAIL = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const SIGNED_OUT_RE = /\bsigned out\b/i;

// Local, gitignored list of Google accounts in the order to try them: {"accounts": ["a@x.com", "b@x.com"]}.
export function readAccountList() {
  if (!fs.existsSync(ACCOUNTS_FILE)) return [];
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8')); }
  catch { throw new Error(`flow-accounts.json is not valid JSON: ${ACCOUNTS_FILE}`); }
  const list = Array.isArray(parsed?.accounts) ? parsed.accounts : null;
  if (!list || !list.every(e => typeof e === 'string' && EMAIL.test(e.trim()))) {
    throw new Error('flow-accounts.json must look like {"accounts": ["name@example.com"]}.');
  }
  return list.map(e => e.trim().toLowerCase());
}

function saveAccountList(emails) {
  try {
    const unique = [...new Set(emails.map(e => String(e || '').trim().toLowerCase()).filter(e => EMAIL.test(e)))];
    if (!unique.length) return;
    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify({ accounts: unique }, null, 2) + '\n');
  } catch {}
}

// Reads the text of Flow's account menu, e.g. "5 Google Flow credits" and "Credits refresh daily at 21:52".
export function parseAccountMenu(text) {
  const email = text.match(EMAIL)?.[0].toLowerCase() ?? null;
  const credits = text.match(/(\d[\d,]*)\s+Google Flow credits/i);
  const refresh = text.match(/Credits refresh[^\n]*?\bat\s+([^\n]+)/i);
  return {
    email,
    credits: credits ? Number(credits[1].replace(/,/g, '')) : null,
    refresh: refresh ? refresh[1].trim() : null
  };
}

/**
 * Extracts signed-in account emails from Google Account Chooser DOM entries ({ identifier, text }).
 * Skips any entry marked "Signed out" so automation never stalls on a password screen.
 */
export function parseChooserEntries(entries = []) {
  const result = [];
  const seen = new Set();
  for (const entry of entries) {
    const text = String(entry?.text || '');
    if (SIGNED_OUT_RE.test(text)) continue;
    const raw = String(entry?.identifier || '').trim() || (text.match(EMAIL)?.[0] || '');
    const email = raw.trim().toLowerCase();
    if (!email || !EMAIL.test(email) || seen.has(email)) continue;
    seen.add(email);
    result.push(email);
  }
  return result;
}

const describe = info => `${info.email ?? 'unknown account'}: ${info.credits ?? 'not shown'} credits (refresh at ${info.refresh ?? 'unknown'})`;

async function closeAccountPanel(page) {
  const close = page.locator(S.closeAccountPanel).first();
  if (!(await close.isVisible().catch(() => false))) return;
  await close.click();
  await close.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
}

async function readOneBarAccount(page) {
  const oneBar = page.locator('flow-header-user-icon a[aria-label^="Google Account:"], a[aria-label^="Google Account:"]').first();
  if (!(await oneBar.isVisible().catch(() => false))) return null;
  const aria = (await oneBar.getAttribute('aria-label').catch(() => '')) || '';
  const email = aria.match(EMAIL)?.[0]?.toLowerCase() ?? null;
  // Also check if credits appear anywhere visible on the page (e.g. inside a project)
  const pageText = await page.evaluate(() => (document.body?.innerText || '').slice(0, 4000)).catch(() => '');
  const parsed = parseAccountMenu(pageText);
  return { email: email || parsed.email, credits: parsed.credits, refresh: parsed.refresh, oneBar: true };
}

async function openAccountPanel(page) {
  await closeAccountPanel(page);
  const btn = page.locator('[aria-label="Account details"]').first();
  if (!(await btn.isVisible().catch(() => false))) {
    await page.keyboard.press('Escape').catch(() => {});
    await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
    await page.waitForTimeout(300);
  }
  if (!(await btn.isVisible().catch(() => false))) {
    // If the new Google OneBar account icon is visible, do NOT reload/loop looking for legacy Account details
    const oneBar = page.locator('flow-header-user-icon a[aria-label^="Google Account:"], a[aria-label^="Google Account:"]').first();
    if (await oneBar.isVisible().catch(() => false)) return null;
    const home = page.url().match(/^https:\/\/flow\.google\.com\/(u\/\d+\/)?/)?.[0] || 'https://flow.google.com/';
    await page.goto(home, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    if (await oneBar.isVisible().catch(() => false)) return null;
  }
  await btn.waitFor({ state: 'visible', timeout: 15000 });
  await btn.click({ timeout: 15000 });
  const panel = page.locator(S.menuPanel).filter({ hasText: S.switchAccountText }).first();
  await panel.waitFor({ state: 'visible', timeout: 10000 });
  return panel;
}

async function openAnyProjectForCredits(page) {
  if (/\/project\//.test(page.url())) return false;
  const projectsTab = page.getByRole('tab', { name: S.projectsTab }).first();
  if (await projectsTab.isVisible({ timeout: 4000 }).catch(() => false)) {
    const selected = await projectsTab.getAttribute('aria-selected').catch(() => null);
    if (selected !== 'true') {
      await projectsTab.click().catch(() => {});
    }
  }
  const firstLink = page.locator(S.projectLink).first();
  if (!(await firstLink.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false))) {
    return false;
  }
  await firstLink.click();
  await page.waitForURL(/\/project\//, { timeout: 20000 }).catch(() => {});
  await page.locator('[aria-label="Account details"]').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  return await page.locator('[aria-label="Account details"]').first().isVisible().catch(() => false);
}

async function readMenu(page, { requireCredits = false } = {}) {
  let panel = await openAccountPanel(page);
  if (!panel && requireCredits) {
    // On the new Flow Home page, only Google OneBar is shown (no credits). Opening any project
    // exposes the project header's [aria-label="Account details"] panel with real daily credits.
    if (await openAnyProjectForCredits(page)) {
      panel = await openAccountPanel(page);
    }
  }
  if (!panel) {
    const ob = await readOneBarAccount(page);
    if (ob) return ob;
    throw new Error('Could not find Google Flow account button.');
  }
  const info = parseAccountMenu(await panel.innerText());
  await closeAccountPanel(page);
  return info;
}

async function openAccountChooser(page) {
  if (S.googleAccountsUrl.test(page.url())) return;
  const panel = await openAccountPanel(page);
  if (panel) {
    const link = panel.getByText(S.switchAccountText, { exact: true }).first();
    await link.waitFor({ state: 'visible', timeout: 10000 });
    await link.evaluate(el => el.click());
    await page.waitForURL(url => S.googleAccountsUrl.test(url), { timeout: 20000 });
  } else {
    // OneBar header does not open the legacy Flow account panel; go directly to Google's Account Chooser.
    const chooserUrl = 'https://accounts.google.com/AccountChooser?continue=' + encodeURIComponent('https://flow.google.com/');
    await page.goto(chooserUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForURL(url => S.googleAccountsUrl.test(url) || S.pageUrl.test(url), { timeout: 20000 });
  }
  // Give the chooser list a brief moment to finish rendering all signed-in accounts
  await page.locator('[data-identifier], [data-email]').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
}

async function discoverChooserAccounts(page) {
  const entries = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('[data-identifier], [data-email]')];
    if (nodes.length) {
      return nodes.map(el => ({
        identifier: el.getAttribute('data-identifier') || el.getAttribute('data-email') || '',
        text: (el.closest('li, [role="link"], [role="button"], div') || el).innerText || el.innerText || ''
      }));
    }
    return [...document.querySelectorAll('li, [role="link"], [role="button"]')].map(el => ({
      identifier: '',
      text: el.innerText || ''
    }));
  }).catch(() => []);
  return parseChooserEntries(entries);
}

async function pickChooserAccount(page, email) {
  const byAttr = page.locator(`[data-identifier="${email}" i], [data-email="${email}" i]`).first();
  const option = (await byAttr.isVisible().catch(() => false))
    ? byAttr
    : page.getByText(email, { exact: true }).first();
  await option.waitFor({ state: 'visible', timeout: 15000 })
    .catch(() => { throw new Error(`Google did not list ${email} in the account chooser.`); });
  await option.click();

  await page.waitForURL(url => !S.googleAccountsUrl.test(url) && S.pageUrl.test(url), { timeout: 60000 });
  await page.locator(S.accountButton).first().waitFor({ state: 'visible', timeout: 30000 });
}

/**
 * Ensures the active Flow account matches `preferredAccount` without requiring video credit checks.
 * Used by image generation jobs (e.g. Notebook Videos) that must run under a specific Google account.
 */
export async function ensureAccount(page, { preferredAccount = '', log = console.log } = {}) {
  const pref = String(preferredAccount || '').trim().toLowerCase();
  let active = await readMenu(page);
  log(`Flow account ${describe(active)}.`);
  if (!pref || !EMAIL.test(pref) || active.email === pref) return active;

  log(`Switching to preferred Flow account ${pref}...`);
  await openAccountChooser(page);
  if (S.googleAccountsUrl.test(page.url())) {
    await pickChooserAccount(page, pref);
  }
  active = await readMenu(page);
  log(`Flow account ${describe(active)}.`);
  if (active.email !== pref) {
    throw new Error(`Could not switch Flow to ${pref} (active account is ${active.email || 'unknown'}).`);
  }
  return active;
}

/**
 * Makes sure the active Flow account has at least MIN_CREDITS, automatically discovering and
 * switching through ALL signed-in Google accounts (plus any configured in `accounts`).
 * Throws when no account has enough credits. Returns the account that will generate the video.
 */
export async function ensureCredits(page, { accounts = [], preferredAccount = '', minCredits = MIN_CREDITS, log = console.log } = {}) {
  let active = await readMenu(page, { requireCredits: true });
  log(`Flow account ${describe(active)}.`);

  const pref = String(preferredAccount || '').trim().toLowerCase();
  if (pref && EMAIL.test(pref) && active.email !== pref) {
    try {
      log(`Switching to preferred Flow account ${pref}...`);
      await openAccountChooser(page);
      await pickChooserAccount(page, pref);
      active = await readMenu(page, { requireCredits: true });
      log(`Flow account ${describe(active)}.`);
    } catch (err) {
      log(`Could not switch to preferred account ${pref}: ${err.message}`);
    }
  }

  if (active.credits >= minCredits) return active;
  if (active.oneBar && active.credits === null) {
    log(`Flow OneBar header detected (${active.email || 'signed in'}); proceeding directly to Flow project.`);
    return active;
  }

  const checked = new Set(active.email ? [active.email] : []);
  const queue = [];
  const enqueue = list => {
    for (const raw of list) {
      const email = String(raw || '').trim().toLowerCase();
      if (email && EMAIL.test(email) && !checked.has(email) && !queue.includes(email)) {
        queue.push(email);
      }
    }
  };
  enqueue(accounts);

  const report = [active];
  let discovered = false;

  while (true) {
    if (!discovered) {
      log(`Credits below ${minCredits}. Opening Google Account Chooser to check all signed-in accounts...`);
      await openAccountChooser(page);
      const found = await discoverChooserAccounts(page);
      discovered = true;
      if (found.length) {
        log(`Found ${found.length} signed-in Google account(s): ${found.join(', ')}.`);
        enqueue(found);
        saveAccountList([active.email, ...accounts, ...found]);
      }
    }

    const email = queue.shift();
    if (!email) break;
    checked.add(email);

    try {
      await openAccountChooser(page);
      log(`Credits below ${minCredits}. Switching to ${email}...`);
      await pickChooserAccount(page, email);
      const info = await readMenu(page, { requireCredits: true });
      log(`Flow account ${describe(info)}.`);
      report.push(info);
      if (info.email) checked.add(info.email);
      if (info.credits >= minCredits) return info;
    } catch (err) {
      log(`Skipping ${email}: ${err.message}`);
      report.push({ email, credits: null, refresh: `error: ${err.message}` });
      // Return to Flow home if we got stranded on an error/consent page before trying the next account
      if (!S.googleAccountsUrl.test(page.url()) && !S.pageUrl.test(page.url())) {
        await page.goto('https://flow.google.com/', { waitUntil: 'domcontentloaded' }).catch(() => {});
      }
    }
  }

  throw new Error(`No Flow account has at least ${minCredits} credits. ${report.map(describe).join('; ')}.`);
}
