import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { getEnglishStudioState, markEnglishQuestionsSent } from './loksewa-english-service.mjs';
import { getTopicBankState, listTopicBanks, markTopicQuestionsSent } from './loksewa-topic-banks-service.mjs';
import { sendLoksewaToServer } from './loksewa-service.mjs';

const STARTUP_VBS_NAME = 'StoryStudioAutoStart.vbs';
export const CLOUD_SCHEDULER_BASE = 'https://mukeshpokharel-testing.hf.space/api/cloud-scheduler';
const runningScheduleIds = new Set();
let tickerStarted = false;
let lastCloudSync = { at: null, ok: null, addedQuestions: 0, mergedFromPc: 0, mergedToPc: 0, message: 'Not synced yet' };

export function getLastCloudSync() {
  return { ...lastCloudSync };
}

async function cloudFetchJson(subPath, opts = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${CLOUD_SCHEDULER_BASE}${subPath}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      signal: controller.signal,
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 300) }; }
    if (!res.ok || data.ok === false) {
      throw new Error(data.detail || data.error || `Cloud HTTP ${res.status}: ${text.slice(0, 180)}`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchCloudSchedulerState() {
  return cloudFetchJson('/state', { method: 'GET' }, 15000);
}

export async function upsertCloudSchedule(payload) {
  return cloudFetchJson('/schedules', { method: 'POST', body: JSON.stringify(payload || {}) }, 20000);
}

export async function deleteCloudSchedule(id) {
  return cloudFetchJson(`/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' }, 15000);
}

export async function runCloudScheduleNow(id) {
  return cloudFetchJson('/run-now', { method: 'POST', body: JSON.stringify({ id }) }, 20000);
}

export async function syncEnglishWithCloud(root) {
  try {
    const eng = getEnglishStudioState(root);
    const localSent = eng.sentRecords || {};
    const payload = {
      topics: eng.topics || [],
      questions: eng.questions || [],
      sentRecords: localSent,
    };
    const res = await cloudFetchJson('/sync-english', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, 30000);

    const cloudSent = (res && typeof res.sentRecords === 'object' && res.sentRecords) ? res.sentRecords : {};
    const newFromCloud = Object.keys(cloudSent).filter(qid => !localSent[qid]);
    if (newFromCloud.length) {
      markEnglishQuestionsSent(root, newFromCloud, {
        setTitle: 'Auto-Posted by 24/7 Cloud Scheduler',
      });
    }

    lastCloudSync = {
      at: new Date().toISOString(),
      ok: true,
      addedQuestions: Number(res.addedQuestions || 0),
      mergedFromPc: Number(res.mergedSentFromPc || 0),
      mergedToPc: newFromCloud.length,
      message: `Synced OK (+${res.addedQuestions || 0} Qs to Cloud, +${res.mergedSentFromPc || 0} sent→Cloud, +${newFromCloud.length} sent→PC)`,
    };
    console.log(`[scheduler] ☁️ ${lastCloudSync.message}`);
    return { ok: true, ...lastCloudSync, englishStats: res.englishStats };
  } catch (err) {
    lastCloudSync = {
      at: new Date().toISOString(),
      ok: false,
      addedQuestions: 0,
      mergedFromPc: 0,
      mergedToPc: 0,
      message: `Cloud sync failed: ${err?.message || err}`,
    };
    console.warn(`[scheduler] ⚠️ ${lastCloudSync.message}`);
    return { ok: false, ...lastCloudSync };
  }
}

export async function syncTopicBankWithCloud(root, slug) {
  try {
    const st = getTopicBankState(root, slug);
    const localSent = st.sentRecords || {};
    const payload = {
      topics: st.topics || [],
      questions: st.questions || [],
      sentRecords: localSent,
    };
    const res = await cloudFetchJson(`/sync-bank/${encodeURIComponent(slug)}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, 30000);

    const cloudSent = (res && typeof res.sentRecords === 'object' && res.sentRecords) ? res.sentRecords : {};
    const newFromCloud = Object.keys(cloudSent).filter(qid => !localSent[qid]);
    if (newFromCloud.length) {
      markTopicQuestionsSent(root, slug, newFromCloud, {
        setName: `${st.meta?.name || slug} GK (Auto-Posted by 24/7 Cloud Scheduler)`,
        channel: `topic-${slug}`,
      });
    }
    console.log(`[scheduler] ☁️ Topic bank "${slug}" synced OK (+${res.addedQuestions || 0} Qs→Cloud, +${res.mergedSentFromPc || 0} sent→Cloud, +${newFromCloud.length} sent→PC)`);
    return {
      ok: true,
      slug,
      addedQuestions: Number(res.addedQuestions || 0),
      mergedFromPc: Number(res.mergedSentFromPc || 0),
      mergedToPc: newFromCloud.length,
      bankStats: res.bankStats,
    };
  } catch (err) {
    console.warn(`[scheduler] ⚠️ Topic bank "${slug}" cloud sync failed: ${err?.message || err}`);
    return { ok: false, slug, message: String(err?.message || err) };
  }
}

export async function syncAllTopicBanksWithCloud(root) {
  const banks = listTopicBanks(root);
  const results = [];
  for (const b of banks) {
    results.push(await syncTopicBankWithCloud(root, b.slug));
  }
  return results;
}

function scheduleDir(root) {
  const dir = path.resolve(root, 'projects', 'schedule-posts');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function schedulesFile(root) {
  return path.join(scheduleDir(root), 'schedules.json');
}

function historyFile(root) {
  return path.join(scheduleDir(root), 'history.json');
}

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, filePath);
}

function sanitizeId(raw, fallback = 'sched') {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return s || fallback;
}

// ============================================================================
// WINDOWS STARTUP AUTO-LAUNCH MANAGER
// ============================================================================
export function getStartupShortcutPath() {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', STARTUP_VBS_NAME);
}

export function getWindowsStartupStatus() {
  const vbsPath = getStartupShortcutPath();
  return {
    enabled: fs.existsSync(vbsPath),
    path: vbsPath,
  };
}

export function setWindowsStartupEnabled(root, enabled) {
  const vbsPath = getStartupShortcutPath();
  if (enabled) {
    fs.mkdirSync(path.dirname(vbsPath), { recursive: true });
    const ps1Path = path.resolve(root, 'tools', 'flow', 'start-studio.ps1');
    const vbs = [
      'Option Explicit',
      'Dim shell',
      'Set shell = CreateObject("WScript.Shell")',
      `shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File """ & "${ps1Path.replace(/"/g, '""')}" & """ -NoBrowser", 0, False`,
    ].join('\r\n') + '\r\n';
    fs.writeFileSync(vbsPath, vbs, 'utf8');
  } else if (fs.existsSync(vbsPath)) {
    fs.unlinkSync(vbsPath);
  }
  return getWindowsStartupStatus();
}

// ============================================================================
// SCHEDULES & RUN HISTORY CRUD
// ============================================================================
function createDefaultSchedules() {
  const now = Date.now();
  const next24h = new Date(now + 24 * 3600 * 1000).toISOString();
  return [
    {
      id: 'loksewa-english-daily',
      name: '🇬🇧 English MCQ Quiz — Auto-Post (Every 24h)',
      workspace: 'loksewa-english',
      enabled: true,
      intervalHours: 24,
      lastRunAt: new Date(now).toISOString(),
      nextRunAt: next24h,
      nextPartNumber: 2,
      lastStatus: 'scheduled',
      lastSummary: 'Already posted today — next post automatically scheduled in 24 hours (or on next PC boot after 24h).',
      config: {
        questionCount: 15,
        subjectFilter: 'all',
        spaceUrl: 'https://huggingface.co/spaces/mukeshpokharel/explanation-demo',
        bearerToken: '',
        endpointPath: '/texttovideo-marker-quiz',
        title: 'English Grammar & Vocab Challenge',
        voice: 'Charon',
        countdown_seconds: 3,
        playback_speed: 1.2,
        timer_effect: 'chicken_egg',
        use_cloudflare_images: true,
        uploadToFacebook: true,
        uploadToYoutube: true,
        pageId: '',
      },
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    },
  ];
}

export function listSchedules(root) {
  const fp = schedulesFile(root);
  if (!fs.existsSync(fp)) {
    const defaults = createDefaultSchedules();
    writeAtomic(fp, JSON.stringify(defaults, null, 2) + '\n');
    return defaults;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getPublicSchedules(root) {
  return listSchedules(root).map(s => ({
    ...s,
    running: runningScheduleIds.has(s.id),
    config: {
      ...(s.config || {}),
      hasBearerToken: Boolean(s.config?.bearerToken && String(s.config.bearerToken).trim()),
      bearerTokenPreview: s.config?.bearerToken
        ? `••••${String(s.config.bearerToken).trim().slice(-4)}`
        : '',
      // Never leak raw secret back unless needed; UI sends new token only when updated
      bearerToken: '',
    },
  }));
}

export function upsertSchedule(root, input) {
  const list = listSchedules(root);
  const now = new Date().toISOString();
  const id = sanitizeId(input.id || input.name, `sched-${Date.now()}`);
  const idx = list.findIndex(s => s.id === id);
  const existing = idx >= 0 ? list[idx] : {};
  const existingCfg = existing.config || {};
  const inCfg = (input.config && typeof input.config === 'object') ? input.config : {};

  const intervalHours = Math.max(1, Math.min(720, Number(input.intervalHours ?? existing.intervalHours ?? 24)));
  const incomingToken = typeof inCfg.bearerToken === 'string' && inCfg.bearerToken.trim()
    ? inCfg.bearerToken.trim()
    : (existingCfg.bearerToken || '');

  const nextRunAt = typeof input.nextRunAt === 'string' && input.nextRunAt.trim() && !Number.isNaN(Date.parse(input.nextRunAt))
    ? new Date(input.nextRunAt).toISOString()
    : (existing.nextRunAt || new Date(Date.now() + intervalHours * 3600 * 1000).toISOString());

  const entry = {
    id,
    name: String(input.name ?? existing.name ?? 'Scheduled Auto-Post').trim(),
    workspace: String(input.workspace ?? existing.workspace ?? 'loksewa-english').trim(),
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : (existing.enabled ?? true),
    intervalHours,
    lastRunAt: input.lastRunAt !== undefined ? input.lastRunAt : (existing.lastRunAt || null),
    nextRunAt,
    nextPartNumber: Math.max(1, Math.floor(Number(input.nextPartNumber ?? existing.nextPartNumber ?? 1))),
    lastStatus: input.lastStatus ?? existing.lastStatus ?? 'scheduled',
    lastSummary: input.lastSummary ?? existing.lastSummary ?? '',
    config: {
      questionCount: Math.max(3, Math.min(30, Number(inCfg.questionCount ?? existingCfg.questionCount ?? 15))),
      subjectFilter: String(inCfg.subjectFilter ?? existingCfg.subjectFilter ?? 'all').trim() || 'all',
      spaceUrl: String(inCfg.spaceUrl ?? existingCfg.spaceUrl ?? 'https://huggingface.co/spaces/mukeshpokharel/explanation-demo').trim(),
      bearerToken: incomingToken,
      endpointPath: String(inCfg.endpointPath ?? existingCfg.endpointPath ?? '/texttovideo-marker-quiz').trim(),
      title: String(inCfg.title ?? existingCfg.title ?? 'English Grammar & Vocab Challenge').trim(),
      voice: String(inCfg.voice ?? existingCfg.voice ?? 'Charon').trim(),
      countdown_seconds: Math.max(1, Math.min(10, Number(inCfg.countdown_seconds ?? existingCfg.countdown_seconds ?? 3))),
      playback_speed: Math.max(0.8, Math.min(1.6, Number(inCfg.playback_speed ?? existingCfg.playback_speed ?? 1.2))),
      timer_effect: String(inCfg.timer_effect ?? existingCfg.timer_effect ?? 'chicken_egg').trim(),
      use_cloudflare_images: inCfg.use_cloudflare_images !== undefined ? Boolean(inCfg.use_cloudflare_images) : (existingCfg.use_cloudflare_images ?? true),
      uploadToFacebook: inCfg.uploadToFacebook !== undefined ? Boolean(inCfg.uploadToFacebook) : (existingCfg.uploadToFacebook ?? true),
      uploadToYoutube: inCfg.uploadToYoutube !== undefined ? Boolean(inCfg.uploadToYoutube) : (existingCfg.uploadToYoutube ?? true),
      pageId: String(inCfg.pageId ?? existingCfg.pageId ?? '').trim(),
    },
    createdAt: existing.createdAt || now,
    updatedAt: now,
  };

  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  writeAtomic(schedulesFile(root), JSON.stringify(list, null, 2) + '\n');
  return entry;
}

export function deleteSchedule(root, id) {
  const list = listSchedules(root).filter(s => s.id !== id);
  writeAtomic(schedulesFile(root), JSON.stringify(list, null, 2) + '\n');
  return { deleted: id };
}

export function listScheduleHistory(root) {
  const fp = historyFile(root);
  if (!fs.existsSync(fp)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(fp, 'utf8'));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function appendHistory(root, record) {
  const list = listScheduleHistory(root);
  list.unshift({ id: randomUUID(), ...record });
  if (list.length > 100) list.length = 100;
  writeAtomic(historyFile(root), JSON.stringify(list, null, 2) + '\n');
}

// ============================================================================
// RANDOM BALANCED QUESTION PICKER (FOR LOKSEWA ENGLISH STUDIO)
// ============================================================================
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pickBalancedEnglishQuestions(root, { count = 15, subjectFilter = 'all' } = {}) {
  const st = getEnglishStudioState(root);
  const sentSet = new Set(Object.keys(st.sentRecords || {}));
  let pool = (st.questions || []).filter(q => !sentSet.has(q.id));
  if (subjectFilter && subjectFilter !== 'all') {
    pool = pool.filter(q => q.subject === subjectFilter || q.topic === subjectFilter);
  }
  if (!pool.length) {
    throw new Error('All English questions in this filter have already been sent! Add more questions or reset sent history in Loksewa Studio.');
  }

  // Group by subject and pick round-robin shuffled so every video has a balanced mix
  const bySub = new Map();
  for (const q of shuffle(pool)) {
    const key = q.subject || 'general';
    if (!bySub.has(key)) bySub.set(key, []);
    bySub.get(key).push(q);
  }
  const picked = [];
  const subKeys = shuffle([...bySub.keys()]);
  while (picked.length < count && subKeys.length) {
    for (let i = subKeys.length - 1; i >= 0; i--) {
      const arr = bySub.get(subKeys[i]);
      if (!arr || !arr.length) {
        subKeys.splice(i, 1);
        continue;
      }
      picked.push(arr.pop());
      if (picked.length >= count) break;
    }
  }
  return picked;
}

// ============================================================================
// SCHEDULE EXECUTION ENGINE (UNATTENDED AUTO-POST + CATCH-UP)
// ============================================================================
export async function runScheduleById(root, id, { trigger = 'auto' } = {}) {
  const list = listSchedules(root);
  const sched = list.find(s => s.id === id);
  if (!sched) throw new Error(`Schedule not found: ${id}`);
  if (runningScheduleIds.has(id)) {
    return { skipped: true, reason: 'Already running' };
  }

  runningScheduleIds.add(id);
  const startedAt = new Date().toISOString();
  console.log(`[scheduler] ▶ Running "${sched.name}" (${sched.id}, trigger=${trigger})...`);

  try {
    const cfg = sched.config || {};
    if (sched.workspace === 'loksewa-english') {
      const picked = pickBalancedEnglishQuestions(root, {
        count: Number(cfg.questionCount) || 15,
        subjectFilter: cfg.subjectFilter || 'all',
      });
      const partNum = Math.max(1, Number(sched.nextPartNumber) || 1);
      const partLabel = `Part ${partNum}`;
      const setId = `auto_en_part_${partNum}`;
      const extraParams = {};
      if (cfg.timer_style || cfg.timer_effect) extraParams.timer_style = cfg.timer_style || cfg.timer_effect;

      const result = await sendLoksewaToServer(root, {
        spaceUrl: cfg.spaceUrl,
        bearerToken: cfg.bearerToken,
        endpointPath: cfg.endpointPath || '/texttovideo-marker-quiz',
        setId,
        outputPrefix: 'auto_english_quiz',
        title: cfg.title || 'English Grammar & Vocab Challenge',
        part_label: partLabel,
        countdown_seconds: Number(cfg.countdown_seconds) || 3,
        playback_speed: Number(cfg.playback_speed) || 1.2,
        voice: cfg.voice || 'Charon',
        use_cloudflare_images: cfg.use_cloudflare_images !== false,
        extraParams,
        uploadToFacebook: Boolean(cfg.uploadToFacebook),
        uploadToYoutube: Boolean(cfg.uploadToYoutube),
        pageId: cfg.pageId || undefined,
        questions: picked.map(q => ({
          question: q.question,
          options: q.options,
          answer: q.answer,
        })),
      });

      // Mark these exact English questions as sent so they are never repeated!
      markEnglishQuestionsSent(root, picked.map(q => q.id), {
        setTitle: `${cfg.title || 'English Quiz'} (${partLabel} · Auto-Posted)`,
      });

      const finishedAt = new Date().toISOString();
      const nextRunAt = new Date(Date.now() + Math.max(1, Number(sched.intervalHours) || 24) * 3600 * 1000).toISOString();
      const summary = `Posted ${partLabel} (${picked.length} English Qs -> ${result.name || 'video.mp4'}, FB=${Boolean(cfg.uploadToFacebook)}, YT=${Boolean(cfg.uploadToYoutube)})`;

      upsertSchedule(root, {
        id: sched.id,
        lastRunAt: finishedAt,
        nextRunAt,
        nextPartNumber: partNum + 1,
        lastStatus: 'ok',
        lastSummary: summary,
      });

      appendHistory(root, {
        scheduleId: sched.id,
        scheduleName: sched.name,
        workspace: sched.workspace,
        trigger,
        status: 'ok',
        startedAt,
        finishedAt,
        partLabel,
        questionCount: picked.length,
        videoFile: result.name || '',
        videoUrl: result.url || '',
        summary,
      });
      console.log(`[scheduler] ✓ Completed "${sched.name}": ${summary}`);
      return { ok: true, summary, videoFile: result.name, nextRunAt };
    }

    throw new Error(`Unsupported workspace type: ${sched.workspace}`);
  } catch (err) {
    const errMsg = String(err?.message || err);
    const finishedAt = new Date().toISOString();
    // On auto-run failure (e.g. PC just woke up without internet yet), retry in 15 min!
    const retryAt = trigger === 'auto'
      ? new Date(Date.now() + 15 * 60 * 1000).toISOString()
      : sched.nextRunAt;

    upsertSchedule(root, {
      id: sched.id,
      lastStatus: 'error',
      lastSummary: `Failed: ${errMsg}${trigger === 'auto' ? ' (auto-retry in 15 min)' : ''}`,
      nextRunAt: retryAt,
    });

    appendHistory(root, {
      scheduleId: sched.id,
      scheduleName: sched.name,
      workspace: sched.workspace,
      trigger,
      status: 'error',
      startedAt,
      finishedAt,
      summary: errMsg,
    });
    console.error(`[scheduler] ✕ Failed "${sched.name}": ${errMsg}`);
    throw err;
  } finally {
    runningScheduleIds.delete(id);
  }
}

export async function checkDueSchedules(root) {
  const list = listSchedules(root);
  const now = Date.now();
  for (const sched of list) {
    if (!sched.enabled) continue;
    // loksewa-english is owned by the 24/7 Cloud Scheduler on mukeshpokharel-testing.hf.space (never double-post locally)
    if (sched.workspace === 'loksewa-english') continue;
    if (runningScheduleIds.has(sched.id)) continue;
    const dueMs = Date.parse(sched.nextRunAt || '');
    if (!Number.isFinite(dueMs) || now < dueMs) continue;
    runScheduleById(root, sched.id, { trigger: 'auto' }).catch(() => {});
  }
}

export function startSchedulePostsTicker(root) {
  if (tickerStarted) return;
  tickerStarted = true;
  // Auto 2-way Cloud Sync 15 seconds after Windows boot / server startup, then every 15 minutes
  setTimeout(() => {
    syncEnglishWithCloud(root).catch(() => {});
    syncAllTopicBanksWithCloud(root).catch(() => {});
  }, 15_000);
  setInterval(() => {
    syncEnglishWithCloud(root).catch(() => {});
    syncAllTopicBanksWithCloud(root).catch(() => {});
  }, 15 * 60_000);
  // Local-only schedules (for future PC/browser-only workflows)
  setTimeout(() => { checkDueSchedules(root).catch(() => {}); }, 20_000);
  setInterval(() => { checkDueSchedules(root).catch(() => {}); }, 60_000);
  console.log('[scheduler] ☁️ 2-way Cloud Sync active (PC <-> mukeshpokharel-testing.hf.space every 15m).');
}
