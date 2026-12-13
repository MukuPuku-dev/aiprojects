import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { connect } from './flow-video.mjs';
import { loadNotebookProject, projectDir as nvProjectDir, saveNotebookProject } from './notebook-videos-service.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const RUNTIME_LABELS = {
  CPU: ['CPU', 'None'],
  T4: ['T4 GPU', 'T4'],
  L4: ['L4 GPU', 'L4'],
  A100: ['A100 GPU', 'A100'],
};

function runGdrive(args) {
  return execFileSync('gdrive', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();
}

function parseDriveId(output) {
  const m = String(output || '').match(/ID:\s*([A-Za-z0-9_-]+)/);
  return m ? m[1] : '';
}

function uploadOrUpdateFile(localPath, parentId, existingId, isColab = false) {
  if (existingId) {
    try {
      runGdrive(['mutate', 'update', existingId, localPath]);
      return existingId;
    } catch {
      // Fall through to fresh upload if existing file was trashed/moved
    }
  }
  const args = ['mutate', 'upload', localPath, '--parent', parentId];
  if (isColab) args.push('--mime-type', 'application/vnd.google.colaboratory');
  const out = runGdrive(args);
  return parseDriveId(out);
}

/**
 * Syncs a Notebook Videos project folder (notebooks + narration + timestamps + srt + flow clips)
 * to Google Drive and persists Drive IDs + 1-click Colab URLs on the project JSON.
 */
export async function syncProjectToDrive(root, projectId, log = () => {}) {
  const proj = loadNotebookProject(root, projectId);
  if (!proj) throw new Error(`Project not found: ${projectId}`);
  const dir = nvProjectDir(root, proj.id);
  const driveState = { ...(proj.driveSync || {}) };
  const folderName = String(proj.driveFolder || proj.id || 'NotebookVideos4K').replace(/[\\/:*?"<>|]/g, '_');

  let folderId = driveState.folderId || '';
  if (!folderId) {
    log(`Creating Google Drive folder "${folderName}"...`);
    const out = runGdrive(['mutate', 'mkdir', folderName]);
    folderId = parseDriveId(out);
    if (!folderId) throw new Error(`Could not parse Drive folder ID from: ${out}`);
    driveState.folderId = folderId;
    driveState.folderName = folderName;
  } else {
    log(`Using existing Google Drive folder "${folderName}" (${folderId})...`);
  }

  driveState.files = { ...(driveState.files || {}) };
  driveState.colabUrls = { ...(driveState.colabUrls || {}) };

  const assets = proj.assets || {};
  const nbKeys = [
    ['main', assets.mainNotebookFile],
    ['youtube', assets.youtubeUploaderFile],
    ['facebook', assets.facebookUploaderFile],
  ];

  for (const [key, fname] of nbKeys) {
    if (!fname) continue;
    const fp = path.join(dir, fname);
    if (!fs.existsSync(fp)) continue;
    log(`Syncing Colab notebook: ${fname}...`);
    const id = uploadOrUpdateFile(fp, folderId, driveState.files[fname], true);
    if (id) {
      driveState.files[fname] = id;
      driveState.colabUrls[key] = `https://colab.research.google.com/drive/${id}`;
    }
  }

  // Sync supporting media files (narration, timestamps, srt, metadata, thumbnails)
  const extraExts = new Set(['.mp3', '.wav', '.m4a', '.json', '.srt', '.txt', '.jpg', '.png', '.zip']);
  const entries = fs.readdirSync(dir);
  for (const name of entries) {
    if (name === 'project.json' || name.endsWith('.ipynb')) continue;
    const ext = path.extname(name).toLowerCase();
    if (!extraExts.has(ext)) continue;
    const fp = path.join(dir, name);
    if (!fs.statSync(fp).isFile()) continue;
    log(`Syncing asset: ${name}...`);
    const id = uploadOrUpdateFile(fp, folderId, driveState.files[name], false);
    if (id) driveState.files[name] = id;
  }

  // Sync any Google Flow hero clips in flow_clips/
  const clipsDir = path.join(dir, 'flow_clips');
  if (fs.existsSync(clipsDir)) {
    const mp4s = fs.readdirSync(clipsDir).filter((f) => f.toLowerCase().endsWith('.mp4'));
    if (mp4s.length) {
      let clipsFolderId = driveState.clipsFolderId || '';
      if (!clipsFolderId) {
        const out = runGdrive(['mutate', 'mkdir', 'flow_clips', '--parent', folderId]);
        clipsFolderId = parseDriveId(out);
        driveState.clipsFolderId = clipsFolderId;
      }
      for (const mp4 of mp4s) {
        log(`Syncing Flow hero clip: flow_clips/${mp4}...`);
        const id = uploadOrUpdateFile(path.join(clipsDir, mp4), clipsFolderId, driveState.files[`flow_clips/${mp4}`], false);
        if (id) driveState.files[`flow_clips/${mp4}`] = id;
      }
    }
  }

  driveState.lastSyncedAt = new Date().toISOString();
  log('Google Drive sync complete!');
  return saveNotebookProject(root, { id: proj.id, driveSync: driveState });
}

function normalizeColabMatchKey(colabUrl) {
  const m = String(colabUrl || '').match(/\/drive\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : String(colabUrl || '').trim();
}

async function findOrOpenColabPage(browser, colabUrl, openIfMissing = true, log = () => {}) {
  const key = normalizeColabMatchKey(colabUrl);
  const contexts = browser.contexts();
  const pages = contexts.flatMap((c) => c.pages());
  let page = key
    ? pages.find((p) => p.url().includes('colab.research.google.com') && p.url().includes(key))
    : pages.find((p) => p.url().includes('colab.research.google.com'));

  if (!page && openIfMissing) {
    if (!colabUrl) throw new Error('A Colab URL is required to open a new tab.');
    const ctx = contexts[0] || (await browser.newContext());
    page = await ctx.newPage();
    log(`Opening Colab in Debug Browser: ${colabUrl}`);
    await page.goto(colabUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  }
  if (page) {
    try { await page.bringToFront(); } catch {}
  }
  return page;
}

async function waitForColabLoaded(page, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = await page.evaluate(() => {
      const hasRuntimeMenu = !!document.querySelector('#runtime-menu-button, [command="runall"], colab-toolbar');
      const hasCells = document.querySelectorAll('.cell, colab-cell, .codecell-input-output').length > 0;
      return hasRuntimeMenu || hasCells;
    }).catch(() => false);
    if (ready) return true;
    await sleep(700);
  }
  return false;
}

async function dismissColabRunAnywayDialog(page, log = () => {}) {
  // Handle Google Colab's "Warning: This notebook was not authored by Google" dialog
  for (let i = 0; i < 6; i++) {
    const clicked = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('md-text-button, mwc-button, button, paper-button'));
      for (const b of btns) {
        const txt = (b.innerText || b.textContent || '').trim().toLowerCase();
        if (txt === 'run anyway' || txt === 'yes' || txt === 'continue') {
          b.click();
          return txt;
        }
      }
      return '';
    }).catch(() => '');
    if (clicked) {
      log(`Confirmed Colab dialog: "${clicked}"`);
      await sleep(600);
      return true;
    }
    await sleep(500);
  }
  return false;
}

async function selectColabRuntime(page, runtimeKey, log = () => {}) {
  const labels = RUNTIME_LABELS[String(runtimeKey || 'T4').toUpperCase()] || RUNTIME_LABELS.T4;
  log(`Setting Colab runtime to ${labels[0]}...`);

  // Open Runtime menu -> Change runtime type
  const openedMenu = await page.evaluate(() => {
    const rt = document.querySelector('#runtime-menu-button') ||
      Array.from(document.querySelectorAll('div[role="menuitem"], .goog-menu-button, button')).find(
        (el) => (el.textContent || '').trim().toLowerCase() === 'runtime'
      );
    if (rt) { rt.click(); return true; }
    return false;
  }).catch(() => false);

  if (!openedMenu) {
    log('Could not locate Runtime menu button — skipping runtime switch.');
    return false;
  }
  await sleep(600);

  const clickedChange = await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll('div[role="menuitem"], .goog-menuitem, [command]'));
    const target = items.find((el) => /change runtime type/i.test(el.textContent || ''));
    if (target) { target.click(); return true; }
    return false;
  }).catch(() => false);

  if (!clickedChange) {
    await page.keyboard.press('Escape').catch(() => {});
    log('Could not locate "Change runtime type" menu item — keeping current runtime.');
    return false;
  }
  await sleep(1000);

  // Select matching accelerator radio/option inside the dialog and click Save
  const selected = await page.evaluate((wantedLabels) => {
    const candidates = Array.from(document.querySelectorAll('label, md-radio, mwc-formfield, input[type="radio"], span, div'));
    for (const want of wantedLabels) {
      const rx = new RegExp(`^\\s*${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');
      const match = candidates.find((el) => rx.test((el.textContent || '').trim()));
      if (match) {
        match.click();
        return want;
      }
    }
    return '';
  }, labels).catch(() => '');

  await sleep(500);
  const saved = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('md-text-button, mwc-button, button, paper-button'));
    const saveBtn = btns.find((b) => /^\s*save\s*$/i.test((b.innerText || b.textContent || '').trim()));
    if (saveBtn) { saveBtn.click(); return true; }
    return false;
  }).catch(() => false);

  if (saved) {
    log(`Runtime saved (${selected || labels[0]}).`);
    await sleep(1000);
    return true;
  }
  await page.keyboard.press('Escape').catch(() => {});
  return false;
}

async function triggerRunAll(page, log = () => {}) {
  log('Triggering Colab "Run all" (Ctrl+F9)...');
  // Try menu click first, then Ctrl+F9 shortcut
  const clicked = await page.evaluate(() => {
    const rt = document.querySelector('#runtime-menu-button');
    if (rt) rt.click();
    return !!rt;
  }).catch(() => false);

  if (clicked) {
    await sleep(500);
    const ran = await page.evaluate(() => {
      const items = Array.from(document.querySelectorAll('div[role="menuitem"], .goog-menuitem, [command="runall"]'));
      const item = items.find((el) => /run all/i.test(el.textContent || ''));
      if (item) { item.click(); return true; }
      return false;
    }).catch(() => false);
    if (!ran) {
      await page.keyboard.press('Escape').catch(() => {});
      await page.keyboard.press('Control+F9').catch(() => {});
    }
  } else {
    await page.keyboard.press('Control+F9').catch(() => {});
  }

  await sleep(1000);
  await dismissColabRunAnywayDialog(page, log);
  log('Colab "Run all" dispatched! Watch live progress below or in your Chrome Debug window.');
}

/**
 * Opens a Colab notebook in the Chrome Debug Browser (CDP), optionally selects GPU/CPU runtime,
 * and triggers Run All.
 */
export async function openAndRunColabInDebugBrowser({ colabUrl, runtime = 'T4', autoRun = true, changeRuntime = true, log = () => {} }) {
  if (!colabUrl || !colabUrl.includes('colab.research.google.com')) {
    throw new Error('Provide a valid Google Colab URL (https://colab.research.google.com/drive/...).');
  }
  const browser = await connect(log);
  const page = await findOrOpenColabPage(browser, colabUrl, true, log);
  const loaded = await waitForColabLoaded(page, 45000);
  if (!loaded) {
    log('Colab page opened — if prompted to sign in to Google, complete sign-in in the Debug Browser window.');
    return { ok: true, colabUrl: page.url(), runtime, state: 'awaiting_login' };
  }

  if (changeRuntime && runtime) {
    await selectColabRuntime(page, runtime, log);
  }
  if (autoRun) {
    await triggerRunAll(page, log);
  }
  const status = await readColabPageStatus(page);
  return { ok: true, colabUrl: page.url(), runtime, ...status };
}

async function readColabPageStatus(page) {
  return await page.evaluate(() => {
    const title = document.title || 'Colab Notebook';
    const url = location.href;
    const cells = Array.from(document.querySelectorAll('.cell.code, colab-cell.code, .codecell-input-output'));
    let runningCells = 0;
    let errorCells = 0;
    let completedCells = 0;
    const outputSnippets = [];

    for (const c of cells) {
      const cls = c.className || '';
      const isRunning = cls.includes('running') || !!c.querySelector('.running, .pending, colab-run-button[running]');
      const hasError = cls.includes('error') || !!c.querySelector('.output_error, .traceback');
      if (isRunning) runningCells++;
      if (hasError) errorCells++;
      const outEl = c.querySelector('.output_area, .output-content, .output_text, pre');
      const txt = (outEl?.innerText || outEl?.textContent || '').trim();
      if (txt) {
        if (!isRunning && !hasError) completedCells++;
        outputSnippets.push(txt);
      }
    }

    const connectText = (
      document.querySelector('colab-connect-button')?.innerText ||
      document.querySelector('#top-toolbar')?.innerText ||
      ''
    ).trim();

    const lastRaw = outputSnippets.length ? outputSnippets[outputSnippets.length - 1] : '';
    const lastOutput = lastRaw.split(/\r?\n/).filter(Boolean).slice(-12).join('\n');

    let state = 'idle';
    if (runningCells > 0) state = 'running';
    else if (/connecting|initializing|allocating/i.test(connectText)) state = 'connecting';
    else if (errorCells > 0) state = 'error';

    return {
      open: true,
      title,
      url,
      state,
      totalCells: cells.length,
      runningCells,
      completedCells,
      errorCells,
      runtimeBadge: connectText.split(/\r?\n/).filter(Boolean).slice(0, 3).join(' · '),
      lastOutput,
    };
  }).catch((err) => ({ open: false, state: 'unreachable', error: err.message }));
}

export async function getColabStatusInDebugBrowser({ colabUrl = '' } = {}) {
  const browser = await connect(() => {});
  const page = await findOrOpenColabPage(browser, colabUrl, false);
  if (!page) {
    return { ok: true, open: false, state: 'closed', message: 'No matching Colab tab is currently open in the Debug Browser.' };
  }
  const status = await readColabPageStatus(page);
  return { ok: true, ...status };
}

export async function controlColabInDebugBrowser({ colabUrl = '', action = 'focus', runtime = 'T4', log = () => {} } = {}) {
  const browser = await connect(log);
  const page = await findOrOpenColabPage(browser, colabUrl, action === 'focus' || action === 'run_all', log);
  if (!page) throw new Error('No matching Colab tab found in Debug Browser.');

  await waitForColabLoaded(page, 25000);

  if (action === 'focus') {
    await page.bringToFront();
  } else if (action === 'run_all') {
    await triggerRunAll(page, log);
  } else if (action === 'change_runtime') {
    await selectColabRuntime(page, runtime, log);
  } else if (action === 'interrupt') {
    log('Interrupting Colab execution...');
    await page.keyboard.press('Control+m');
    await sleep(150);
    await page.keyboard.press('i');
  } else if (action === 'disconnect') {
    log('Disconnecting Colab runtime...');
    const clicked = await page.evaluate(() => {
      const rt = document.querySelector('#runtime-menu-button');
      if (rt) rt.click();
      return !!rt;
    }).catch(() => false);
    if (clicked) {
      await sleep(500);
      await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('div[role="menuitem"], .goog-menuitem'));
        const disc = items.find((el) => /disconnect and delete runtime/i.test(el.textContent || ''));
        if (disc) disc.click();
      }).catch(() => {});
      await sleep(600);
      await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('md-text-button, mwc-button, button'));
        const yes = btns.find((b) => /^\s*(yes|ok|confirm)\s*$/i.test((b.innerText || b.textContent || '').trim()));
        if (yes) yes.click();
      }).catch(() => {});
    }
  } else {
    throw new Error(`Unknown Colab control action: ${action}`);
  }

  const status = await readColabPageStatus(page);
  return { ok: true, action, ...status };
}
