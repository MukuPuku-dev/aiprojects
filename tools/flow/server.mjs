import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateCharactersInFlow, generateFrameVideo, generateImage, generateImageBatch, generateVideo } from './flow-video.mjs';
import { loadWorkspaceCharacters, resolveRequiredCharacters, saveWorkspaceCharacter } from './flow-characters.mjs';
import { createGenerationQueue } from './generation-queue.mjs';
import { createTikTokService, uploadToTikTok } from './tiktok.mjs';
import { createFacebookService, uploadToFacebook } from './facebook.mjs';
import { createTelegramService, uploadToTelegram } from './telegram.mjs';
import { ASPECTS, DURATIONS, FLOW_OPTIONS, PROJECT_ID, RESOLUTIONS, UPSCALE_MODES, VIDEO_MODELS, effectiveSettings, listProjects, readSettings, saveSettings, studioProjectName } from './flow-settings.mjs';
import { callGeminiText, deleteBeatImage, deleteBeatTransition, episodeFlowProjectName, generateAndSaveBlockTts, generateAndSaveMultiBlockTts, generateAndSaveTts, listExplainerAssets, loadEpisode, saveBeatImage, saveCustomBlockAudio, saveCustomStory, saveEpisode, shiftEpisodeBeatAssets } from './explainer-service.mjs';
import { deleteVideoExtraction, extractAudioAndSrtFromVideo, extractionsRootDir, listVideoExtractions, reprocessSavedExtraction } from './audio-srt-extractor.mjs';
import { compressImageToJpeg, csvImagesDir, deleteCsvImage, listCsvImages, mapAspectToFlow, sanitizeFileName, sanitizeFolderName } from './csv-images-service.mjs';
import { searchAndSaveImageBatchInBrowser, searchAndSaveImageInBrowser } from './csv-web-search.mjs';
import { callClaudeInBrowser } from './claude-browser.mjs';
import { GEMINI_VIDEO_TEMPLATES, callGeminiInBrowser, generateVideoInGeminiBrowser } from './gemini-browser.mjs';
import { callChatGptInBrowser, openAiTabsInDebugChrome } from './chatgpt-browser.mjs';
import { buildAndSaveNepalColabNotebook, buildNepalMapStoryPrompt, listNepalEpisodes, normalizeAndSaveNepalEpisode } from './nepal-map-studio-service.mjs';
import {
  FORMAT_PRESETS as TP_FORMAT_PRESETS,
  STATUSES as TP_STATUSES,
  buildCritiqueTopicPrompt,
  buildExpandTopicPrompt,
  buildGenerateTopicsPrompt,
  bulkAddTopics,
  deleteChannel as deletePlannerChannel,
  deleteTopic as deletePlannerTopic,
  duplicateTopicToChannel,
  exportTopicsToCsv,
  exportTopicsToMarkdown,
  importChannelsFromNotebookVault,
  parseCritiqueResponse,
  parseExpandedBriefResponse,
  parseGeneratedTopicsResponse,
  readPlannerData,
  savePlannerData,
  upsertChannel as upsertPlannerChannel,
  upsertTopic as upsertPlannerTopic
} from './topic-planner-service.mjs';
import {
  VIDEO_TEMPLATES as NV_TEMPLATES,
  VOICE_OPTIONS as NV_VOICES,
  assembleProjectNotebooks,
  buildClaudeAdvicePrompt,
  buildGeminiPlanPrompt,
  buildGeminiVisualCodePrompt,
  deleteFacebookPage,
  deleteNotebookProject,
  deleteYouTubeChannel,
  extractJsonFromText,
  generateProjectNarration,
  getNotebookJob,
  getPublicVault,
  listNotebookProjects,
  loadNotebookProject,
  projectDir as nvProjectDir,
  saveNotebookProject,
  saveVaultSettings,
  startNotebookJob,
  upsertFacebookPage,
  upsertYouTubeChannel,
} from './notebook-videos-service.mjs';
import {
  controlColabInDebugBrowser,
  getColabStatusInDebugBrowser,
  openAndRunColabInDebugBrowser,
  syncProjectToDrive,
} from './colab-browser-driver.mjs';
import { uploadToYouTube } from './youtube.mjs';
import { appendPurpleStickOutro } from './purplestick-outro.mjs';
import { buildPurpleStickConceptPrompt, parsePurpleStickConcepts } from './purplestick-concepts.mjs';
import {
  deleteDownloadedVideo,
  getDownloadJob,
  getToolsStatus,
  listDownloadedVideos,
  openInDefaultPlayer,
  openInExplorer,
  resolveVideoFile,
  startFacebookDownload
} from './fb-downloader-service.mjs';
import {
  buildClaudeVerifyPrompt,
  buildKineticScriptPrompt,
  buildLoksewaGeneratePrompt,
  buildTabularizePrompt,
  deleteAllLoksewaVideos,
  deleteLoksewaImage,
  deleteLoksewaTable,
  deleteLoksewaVideo,
  fetchLoksewaManifest,
  generateKineticScriptWithGemini,
  generateLoksewaQuestionsWithGemini,
  listLoksewaImages,
  listLoksewaVideos,
  listSavedLoksewaTables,
  loksewaImagesDir,
  loksewaVideosDir,
  normalizeGeneratedKineticScript,
  normalizeGeneratedLoksewaQuestions,
  normalizeTabularizeResponse,
  parseClaudeVerifyResponse,
  resolveLoksewaEndpoint,
  sanitizeImageFile,
  sanitizeSetId,
  saveLoksewaTable,
  saveUploadedLoksewaImage,
  sendKineticToServer,
  sendLoksewaToServer,
  tabularizeQuestionsWithGemini
} from './loksewa-service.mjs';
import {
  DEFAULT_GORKHAPATRA_BASE_URL,
  buildGorkhapatraEnrichPrompt,
  deleteSavedGorkhapatraDate,
  downloadGorkhapatraDates,
  enrichGorkhapatraQuestionsWithGemini,
  fetchOnlineGorkhapatraIndex,
  listSavedGorkhapatraDates,
  markGorkhapatraUsed,
  normalizeEnrichedGorkhapatraQuestions,
  readSavedGorkhapatraDate,
  readUsedMap,
  searchSavedGorkhapatraQuestions,
  syncGorkhapatraQuestionPool
} from './gorkhapatra-service.mjs';
import {
  downloadAndSaveLoksewaImageUrl,
  searchPublicArchiveImages,
  suggestRealImageQueries
} from './real-images-service.mjs';
import {
  HOST_GRID_SPECS,
  HOST_VIDEO_SPECS,
  buildAnchorFocusPrompt,
  buildGridPrompt,
  exportHostPackToQuizApp,
  exportHostVideosToQuizApp,
  findMasterImage,
  getHostStatus,
  hostAnchorPath,
  hostGridsDir,
  hostProfileDir,
  hostVideosDir,
  loadHostConfig,
  sanitizeHostId,
  saveHostConfig,
  saveUploadedHostFile,
  sliceAllGrids,
  sliceAndCompressGrid
} from './live-host-service.mjs';
import {
  LIVE4_DOC_PATH,
  FIRESTORE_PROJECT_ID,
  fetchLive4Bank,
  saveLive4Bank,
  parseRawQuestionsText,
  buildLive4GeneratePrompt,
  buildLive4FormatPrompt,
  parseLive4GeneratedResponse,
  buildLive4VerifyPrompt,
  parseLive4VerifyResponse
} from './live4-questions-service.mjs';
import {
  BGM_PRESETS,
  SUBTITLE_PRESETS,
  VIDEO_FORMATS,
  VOICE_CATALOG,
  deleteStudioProject,
  deleteStudioRender,
  detectHardwareEncoder,
  discoverWorkspaceAssets,
  ensureProceduralAudioAssets,
  generateStudioVoiceover,
  generateUniversalScriptPrompt,
  listStudioProjects,
  listStudioRenders,
  parseUniversalScriptJson,
  renderStudioProjectMp4,
  sanitizeId as sanitizeStudioId,
  saveStudioProject,
  saveStudioSceneImage,
  studioImagesDir,
  studioRendersDir
} from './video-studio-service.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const PORT = Number(process.env.AIPROJECTS_PORT || 8787);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.webm': 'video/webm' };

function findFfmpegBinary() {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
  if (fs.existsSync('C:\\ffmpeg\\bin\\ffmpeg.exe')) return 'C:\\ffmpeg\\bin\\ffmpeg.exe';
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const extDir = path.join(home, '.vscode', 'extensions');
  if (fs.existsSync(extDir)) {
    for (const entry of fs.readdirSync(extDir)) {
      const candidate = path.join(extDir, entry, 'bin', 'ffmpeg.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return 'ffmpeg';
}

function runFfmpegArgs(bin, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let errText = '';
    child.stderr.on('data', d => { errText += d.toString(); if (errText.length > 4000) errText = errText.slice(-4000); });
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve() : reject(new Error(errText || `ffmpeg exited ${code}`))));
  });
}

async function finalizeMp4WithFfmpeg(inputPath, outputMp4Path) {
  const bin = findFfmpegBinary();
  try {
    await runFfmpegArgs(bin, ['-y', '-i', inputPath, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputMp4Path]);
  } catch {
    await runFfmpegArgs(bin, ['-y', '-i', inputPath, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', outputMp4Path]);
  }
}

const queue = createGenerationQueue(async job => {
  if (job.mode === 'youtube') return uploadToYouTube(job);
  if (job.mode === 'facebook-direct') return uploadToFacebook({ file: job.filePath, caption: job.caption || '', beforePost: () => {} });
  if (job.mode === 'tiktok-direct') return uploadToTikTok({ file: job.filePath, caption: job.caption || '', beforePost: () => {} });
  if (job.mode === 'characters') return generateCharactersInFlow(job);
  if (job.mode === 'image-batch' || job.mode === 'video-studio-image-batch') return generateImageBatch(job);
  if (job.mode === 'frames') return generateFrameVideo(job);
  if (job.mode === 'frames-batch') return job.run();
  if (job.mode === 'csv-image-batch') return job.run();
  if (job.mode === 'loksewa-image' || job.mode === 'loksewa-image-batch') return job.run();
  if (job.mode === 'live-host-batch') return job.run();
  if (job.mode === 'claude') return callClaudeInBrowser(job);
  if (job.mode === 'gemini-browser') return callGeminiInBrowser(job);
  if (job.mode === 'chatgpt-browser') return callChatGptInBrowser(job);
  if (job.mode === 'open-ai-tabs') return openAiTabsInDebugChrome(job);
  if (job.mode === 'gemini-video') return generateVideoInGeminiBrowser(job);
  if (job.mode === 'gemini-video-batch') return job.run();
  if (job.mode === 'image') return generateImage(job);
  if (job.project === 'cringy-clips' && job.outFile && fs.existsSync(job.outFile)) {
    archiveCringyClipTake(job.day);
  }
  const result = await generateVideo(job);
  if (job.project === 'purplestick' && job.outFile && fs.existsSync(job.outFile)) {
    await appendPurpleStickOutro(job.outFile, {
      root: ROOT,
      prompt: job.prompt,
      dialogueText: job.dialogueText || '',
      language: job.language || 'en',
      burnSubtitles: job.burnSubtitles !== false,
      log: job.log
    });
  }
  return result;
});
const tiktok = createTikTokService(ROOT);
const facebook = createFacebookService(ROOT);
const telegram = createTelegramService(ROOT);
const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

function readBody(req, maxBytes = 1e6) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > maxBytes) reject(new Error('Request too large.')); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { reject(new Error('Body must be JSON.')); } });
    req.on('error', reject);
  });
}

function validate(body) {
  const day = Number(body.day);
  if (!Number.isInteger(day) || day < 1 || day > 365) throw new Error('day must be an integer from 1 to 365.');
  if (typeof body.prompt !== 'string' || body.prompt.trim().length < 20) throw new Error('prompt is required.');
  const project = body.project || 'daily-motivations';
  if (!PROJECT_ID.test(project)) throw new Error('project must use lowercase letters, digits and dashes.');
  const flowProject = studioProjectName(project);
  if (!flowProject) throw new Error(`No studio card name found for project ${project}.`);
  const effective = effectiveSettings(readSettings(), project);
  const useCringyChars = project === 'cringy-clips' && Array.isArray(body.characters) && body.characters.length > 0;
  const characterConsistency = useCringyChars || Boolean(effective.characters?.consistency);
  const requiredCharacters = characterConsistency
    ? resolveRequiredCharacters(ROOT, project, body.characters)
    : [];
  const mode = body.mode === 'image' || project === 'maya-photos' || project === 'jindagi-kitaab' || project === 'ink-explainer' ? 'image' : 'video';
  if (mode === 'image') {
    const model = typeof body.model === 'string' ? body.model.trim() : effective.image.model;
    if (model.length > 80) throw new Error('Image model name must be 80 characters or fewer.');
    const aspect = body.aspect || effective.image.aspect;
    if (!ASPECTS.includes(aspect)) throw new Error('Unknown aspect: ' + aspect);
    const episode = typeof body.episode === 'string' && body.episode.trim() ? body.episode.trim() : '';
    if (episode && !PROJECT_ID.test(episode)) throw new Error('episode must use lowercase letters, digits and dashes.');
    const targetFlowProject = project === 'ink-explainer' && episode
      ? episodeFlowProjectName(ROOT, project, episode, flowProject)
      : flowProject;
    const charProject = project === 'ink-explainer' && episode
      ? `${project}/episodes/${episode}`
      : project;
    const useBeatChars = project === 'ink-explainer' && Array.isArray(body.characters) && body.characters.length > 0;
    const effCharConsistency = useBeatChars ? true : characterConsistency;
    const effRequiredChars = useBeatChars
      ? resolveRequiredCharacters(ROOT, charProject, body.characters)
      : requiredCharacters;
    const outFile = project === 'ink-explainer' && episode
      ? path.join(ROOT, 'projects', project, 'episodes', episode, 'images', `beat-${String(day).padStart(2, '0')}.png`)
      : path.join(ROOT, 'projects', project, 'videos', `day-${String(day).padStart(2, '0')}.png`);
    return { mode: 'image', day, prompt: body.prompt, model, aspect, outFile, flowProject: targetFlowProject, project, charProject, characterConsistency: effCharConsistency, requiredCharacters: effRequiredChars };
  }
  const model = body.model || effective.video.model;
  const aspect = body.aspect || effective.video.aspect;
  const duration = body.duration || effective.video.duration;
  const resolution = body.resolution || effective.video.resolution || '360p';
  const upscale = body.upscale ?? effective.video.upscale ?? 'auto';
  if (!VIDEO_MODELS.includes(model)) throw new Error('Unknown model: ' + model);
  if (!ASPECTS.includes(aspect)) throw new Error('Unknown aspect: ' + aspect);
  if (!DURATIONS.includes(duration)) throw new Error('Unknown duration: ' + duration);
  if (!RESOLUTIONS.includes(resolution)) throw new Error('Unknown resolution: ' + resolution);
  if (typeof upscale !== 'boolean' && !UPSCALE_MODES.includes(upscale)) throw new Error('Unknown upscale mode: ' + upscale);
  const outFile = path.join(ROOT, 'projects', project, 'videos', `day-${String(day).padStart(2, '0')}.mp4`);
  const burnSubtitles = body.burnSubtitles === undefined ? true : Boolean(body.burnSubtitles);
  const dialogueText = typeof body.dialogueText === 'string' ? body.dialogueText : '';
  const language = typeof body.language === 'string' && body.language.trim() ? body.language.trim() : 'en';
  return { mode: 'video', day, prompt: body.prompt, model, aspect, duration, resolution, upscale, outFile, flowProject, project, characterConsistency, requiredCharacters, burnSubtitles, dialogueText, language };
}

async function handleGenerate(req, res) {
  let job;
  try { job = validate(await readBody(req)); }
  catch (err) { return send(res, 400, { ok: false, error: err.message }); }

  try {
    const result = await queue.enqueue({ ...job, log: m => console.log(`[day ${job.day}] ${m}`) });
    send(res, 200, { ok: true, day: job.day, file: path.relative(ROOT, result.file).split(path.sep).join('/'), width: result.width, height: result.height });
  } catch (err) {
    console.error(`[day ${job.day}] failed: ${err.message}`);
    send(res, 500, { ok: false, error: err.message });
  }
}

async function handleGenerationJob(req, res) {
  let body, job;
  try {
    body = await readBody(req);
    if (typeof body.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.id)) throw new Error('A valid job ID is required.');
    job = validate(body);
    if (queue.get(body.id)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
  const tracked = queue.submit(body.id, { ...job, log: m => console.log(`[day ${job.day}] ${m}`) });
  send(res, 202, { ok: true, id: tracked.id, day: tracked.day, status: tracked.status });
}

function handleJobStatus(res, id) {
  const job = queue.get(id);
  if (!job) return send(res, 404, { ok: false, error: 'Job not found. The generator may have restarted.' });
  const body = { ok: true, id: job.id, day: job.day, status: job.status };
  if (job.progress) body.progress = job.progress;
  if (job.result) {
    if (job.result.file) body.file = path.relative(ROOT, job.result.file).split(path.sep).join('/');
    if (job.result.width) body.width = job.result.width;
    if (job.result.height) body.height = job.result.height;
    if (Array.isArray(job.result.saved)) body.savedCount = job.result.saved.length;
    if (job.result.videoUrl) body.videoUrl = job.result.videoUrl;
  }
  if (job.error) body.error = job.error;
  send(res, 200, body);
}

function serveStatic(req, res, pathname) {
  const rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  let file = path.resolve(ROOT, '.' + rel);
  if (!file.startsWith(ROOT + path.sep) && file !== ROOT) { res.writeHead(403); return res.end('Forbidden'); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
  const ext = path.extname(file).toLowerCase();
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
  if (['.html', '.js', '.mjs', '.css', '.json'].includes(ext)) {
    headers['Cache-Control'] = 'no-store';
  }
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
}

async function handleSettings(req, res, url) {
  try {
    if (req.method === 'GET') {
      const settings = readSettings();
      const body = { ok: true, settings, options: FLOW_OPTIONS, projects: listProjects() };
      const project = url.searchParams.get('project');
      if (project) {
        if (!PROJECT_ID.test(project)) throw new Error('project must use lowercase letters, digits and dashes.');
        body.project = project;
        body.effective = effectiveSettings(settings, project);
      }
      return send(res, 200, body);
    }
    if (req.method === 'PUT') {
      const settings = saveSettings(await readBody(req));
      return send(res, 200, { ok: true, settings });
    }
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
  send(res, 405, { ok: false, error: 'Use GET or PUT.' });
}

// Stops this server, and for "restart" starts a fresh copy (hidden, detached) that picks up code changes.
async function handleServerControl(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
  if (req.headers.origin !== `http://127.0.0.1:${PORT}` || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
    return send(res, 403, { ok: false, error: 'Requests must originate from the local studio.' });
  }
  let body;
  try { body = await readBody(req); } catch (err) { return send(res, 400, { ok: false, error: err.message }); }
  if (!['restart', 'stop'].includes(body.action)) return send(res, 400, { ok: false, error: 'action must be "restart" or "stop".' });
  if ((queue.busy() || tiktok.busy() || facebook.busy() || telegram.busy()) && body.force !== true) {
    return send(res, 409, { ok: false, busy: true, error: 'A Flow generation or social upload is still running.' });
  }
  send(res, 202, { ok: true, action: body.action });
  console.log(`Server ${body.action} requested from the studio.`);
  setTimeout(() => {
    server.close(() => {
      if (body.action === 'restart') {
        spawn(process.execPath, process.argv.slice(1), { cwd: ROOT, env: process.env, detached: true, stdio: 'ignore', windowsHide: true }).unref();
      }
      process.exit(0);
    });
    server.closeAllConnections();
  }, 200);
}

async function handleSocialRoute(req, res, url, base, service, label) {
  if (url.pathname === `${base}/videos`) {
    if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
    try { return send(res, 200, { ok: true, videos: service.list(url.searchParams.get('project')) }); }
    catch (err) { return send(res, 400, { ok: false, error: err.message }); }
  }
  if (url.pathname === `${base}/posts` || url.pathname === `${base}/resolve`) {
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
    if (req.headers.origin !== `http://127.0.0.1:${PORT}` || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
      return send(res, 403, { ok: false, error: 'Requests must originate from the local studio.' });
    }
    try {
      const body = await readBody(req);
      if (url.pathname === `${base}/resolve`) {
        service.resolve(body.project, body.file ?? body.day, body.posted);
        return send(res, 200, { ok: true });
      }
      const job = service.start(body.project, body.file ?? body.day, body.context, { force: Boolean(body.force) });
      return send(res, 202, { ok: true, id: job.id });
    } catch (err) { return send(res, 400, { ok: false, error: err.message }); }
  }
  if (url.pathname.startsWith(`${base}/posts/`)) {
    if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
    const job = service.get(url.pathname.slice(`${base}/posts/`.length));
    if (!job) return send(res, 404, { ok: false, error: `${label} job not found. Check the video status before retrying.` });
    return send(res, 200, { ok: true, ...job });
  }
  return send(res, 404, { ok: false, error: 'Not found.' });
}

async function handleExplainerRoute(req, res, url) {
  if (url.pathname === '/api/explainer/assets') {
    if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
    try {
      return send(res, 200, listExplainerAssets(
        ROOT,
        url.searchParams.get('project') || 'ink-explainer',
        url.searchParams.get('episode') || 'ancient-humans-day'
      ));
    } catch (err) { return send(res, 400, { ok: false, error: err.message }); }
  }
  if (url.pathname === '/api/explainer/music') {
    if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
    try {
      const project = url.searchParams.get('project') || 'ink-explainer';
      if (!PROJECT_ID.test(project)) throw new Error('Invalid project.');
      const musicDir = path.join(ROOT, 'projects', project, 'music');
      fs.mkdirSync(musicDir, { recursive: true });
      const tracks = fs.readdirSync(musicDir)
        .filter(f => /\.(mp3|wav|ogg|m4a)$/i.test(f))
        .sort((a, b) => a.localeCompare(b))
        .map(f => {
          const stat = fs.statSync(path.join(musicDir, f));
          return {
            file: f,
            label: f.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim(),
            size: stat.size,
            url: `/projects/${project}/music/${encodeURIComponent(f)}?t=${Math.floor(stat.mtimeMs)}`
          };
        });
      return send(res, 200, { ok: true, tracks });
    } catch (err) { return send(res, 400, { ok: false, error: err.message }); }
  }
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
  if (url.pathname === '/api/explainer/upload-music') {
    if (req.headers.origin !== `http://127.0.0.1:${PORT}`) {
      return send(res, 403, { ok: false, error: 'Requests must originate from the local studio.' });
    }
    try {
      const project = url.searchParams.get('project') || 'ink-explainer';
      if (!PROJECT_ID.test(project)) throw new Error('Invalid project.');
      const rawName = path.basename(String(url.searchParams.get('file') || 'track.mp3'));
      const extMatch = rawName.match(/\.(mp3|wav|ogg|m4a)$/i);
      const ext = extMatch ? extMatch[0].toLowerCase() : '.mp3';
      const stem = rawName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'track';
      const safeName = `${stem}${ext}`;
      const musicDir = path.join(ROOT, 'projects', project, 'music');
      fs.mkdirSync(musicDir, { recursive: true });
      const outPath = path.join(musicDir, safeName);
      const tmpPath = `${outPath}.${process.pid}.${Date.now()}.tmp`;
      const ws = fs.createWriteStream(tmpPath);
      await new Promise((resolve, reject) => {
        req.pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
        req.on('error', reject);
      });
      fs.renameSync(tmpPath, outPath);
      const stat = fs.statSync(outPath);
      return send(res, 200, {
        ok: true,
        track: {
          file: safeName,
          label: safeName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim(),
          size: stat.size,
          url: `/projects/${project}/music/${encodeURIComponent(safeName)}?t=${Math.floor(stat.mtimeMs)}`
        }
      });
    } catch (err) {
      return send(res, 400, { ok: false, error: err.message });
    }
  }
  if (url.pathname === '/api/explainer/apply-bgm-file') {
    if (req.headers.origin !== `http://127.0.0.1:${PORT}`) {
      return send(res, 403, { ok: false, error: 'Requests must originate from the local studio.' });
    }
    let inTmp = '';
    let outTmp = '';
    try {
      const project = url.searchParams.get('project') || 'ink-explainer';
      if (!PROJECT_ID.test(project)) throw new Error('Invalid project.');
      const bgmFile = path.basename(String(url.searchParams.get('bgmTrack') || '').trim());
      if (!bgmFile || !/\.(mp3|wav|ogg|m4a)$/i.test(bgmFile)) throw new Error('Select a background music track first.');
      const musicDir = path.join(ROOT, 'projects', project, 'music');
      const bgmPath = path.join(musicDir, bgmFile);
      if (!fs.existsSync(bgmPath)) throw new Error(`Music track not found: ${bgmFile}`);

      const rawName = path.basename(String(url.searchParams.get('file') || 'video.mp4'));
      const inExtMatch = rawName.match(/\.(mp4|webm|mov|mkv)$/i);
      const inExt = inExtMatch ? inExtMatch[0].toLowerCase() : '.mp4';
      const outExt = inExt === '.webm' ? '.webm' : '.mp4';
      const stem = rawName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'video';
      const outName = `${stem}-bgm${outExt}`;

      const volPct = Math.max(0, Math.min(100, Number(url.searchParams.get('bgmVolume') ?? 16)));
      const vol = (Number.isFinite(volPct) ? volPct : 16) / 100;

      const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      inTmp = path.join(musicDir, `.tmp-in-${stamp}${inExt}`);
      outTmp = path.join(musicDir, `.tmp-out-${stamp}${outExt}`);

      const ws = fs.createWriteStream(inTmp);
      await new Promise((resolve, reject) => {
        req.pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
        req.on('error', reject);
      });

      const bin = findFfmpegBinary();
      const audioArgs = outExt === '.webm'
        ? ['-c:a', 'libopus', '-b:a', '160k']
        : ['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];

      try {
        await runFfmpegArgs(bin, [
          '-y',
          '-i', inTmp,
          '-stream_loop', '-1', '-i', bgmPath,
          '-filter_complex', `[1:a]volume=${vol.toFixed(3)}[bgm];[0:a][bgm]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]`,
          '-map', '0:v:0',
          '-map', '[aout]',
          '-c:v', 'copy',
          ...audioArgs,
          '-shortest',
          outTmp
        ]);
      } catch {
        // Fallback if input video has no audio stream or codec needs H.264 re-encode for mp4 container
        await runFfmpegArgs(bin, [
          '-y',
          '-i', inTmp,
          '-stream_loop', '-1', '-i', bgmPath,
          '-filter_complex', `[1:a]volume=${vol.toFixed(3)}[bgm]`,
          '-map', '0:v:0',
          '-map', '[bgm]',
          '-c:v', 'copy',
          ...audioArgs,
          '-shortest',
          outTmp
        ]);
      }

      const stat = fs.statSync(outTmp);
      res.writeHead(200, {
        'Content-Type': outExt === '.webm' ? 'video/webm' : 'video/mp4',
        'Content-Length': stat.size,
        'Content-Disposition': `attachment; filename="${outName}"`,
        'X-Output-Filename': outName
      });
      await new Promise((resolve, reject) => {
        const rs = fs.createReadStream(outTmp);
        rs.pipe(res);
        rs.on('end', resolve);
        rs.on('error', reject);
        res.on('error', reject);
      });
      return;
    } catch (err) {
      if (!res.headersSent) return send(res, 400, { ok: false, error: err.message });
    } finally {
      try { if (inTmp && fs.existsSync(inTmp)) fs.unlinkSync(inTmp); } catch {}
      try { if (outTmp && fs.existsSync(outTmp)) fs.unlinkSync(outTmp); } catch {}
    }
  }
  if (url.pathname === '/api/explainer/compare-upload') {
    if (req.headers.origin !== `http://127.0.0.1:${PORT}`) {
      return send(res, 403, { ok: false, error: 'Requests must originate from the local studio.' });
    }
    try {
      const project = url.searchParams.get('project') || 'ink-explainer';
      const session = String(url.searchParams.get('session') || '').trim();
      const slot = String(url.searchParams.get('slot') || '').trim();
      if (!PROJECT_ID.test(project)) throw new Error('Invalid project.');
      if (!/^[a-z0-9_-]{6,64}$/i.test(session)) throw new Error('Invalid comparison session ID.');
      if (!['v1', 'v2', 'v3', 'audio'].includes(slot)) throw new Error('Invalid comparison slot.');
      const rawName = path.basename(String(url.searchParams.get('file') || (slot === 'audio' ? 'audio.mp3' : 'video.mp4')));
      const extMatch = rawName.match(/\.(mp4|webm|mov|mkv|mp3|wav|ogg|m4a)$/i);
      const ext = extMatch ? extMatch[0].toLowerCase() : (slot === 'audio' ? '.mp3' : '.mp4');
      const sessDir = path.join(ROOT, 'projects', project, '.compare-tmp', session);
      fs.mkdirSync(sessDir, { recursive: true });
      // Remove any previous upload for this slot
      for (const existing of fs.readdirSync(sessDir)) {
        if (existing.startsWith(`${slot}.`)) {
          try { fs.unlinkSync(path.join(sessDir, existing)); } catch {}
        }
      }
      const outPath = path.join(sessDir, `${slot}${ext}`);
      const ws = fs.createWriteStream(outPath);
      await new Promise((resolve, reject) => {
        req.pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
        req.on('error', reject);
      });
      const stat = fs.statSync(outPath);
      return send(res, 200, { ok: true, slot, size: stat.size });
    } catch (err) {
      return send(res, 400, { ok: false, error: err.message });
    }
  }
  if (url.pathname === '/api/explainer/save-export') {
    if (req.headers.origin !== `http://127.0.0.1:${PORT}`) {
      return send(res, 403, { ok: false, error: 'Requests must originate from the local studio.' });
    }
    try {
      const project = url.searchParams.get('project') || 'ink-explainer';
      const episode = url.searchParams.get('episode') || 'ancient-humans-day';
      const rawFile = url.searchParams.get('file') || 'episode.webm';
      if (!PROJECT_ID.test(project) || !PROJECT_ID.test(episode)) throw new Error('Invalid project or episode.');
      if (!/^[a-z0-9._-]+\.(webm|mp4)$/i.test(rawFile)) throw new Error('Invalid export filename.');
      const outPath = path.join(ROOT, 'projects', project, 'episodes', episode, rawFile);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      const tmpPath = `${outPath}.${process.pid}.${Date.now()}.tmp`;
      const ws = fs.createWriteStream(tmpPath);
      await new Promise((resolve, reject) => {
        req.pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
        req.on('error', reject);
      });
      if (/\.mp4$/i.test(rawFile)) {
        const fixedPath = `${outPath}.${process.pid}.${Date.now()}.fixed.mp4`;
        try {
          await finalizeMp4WithFfmpeg(tmpPath, fixedPath);
          if (fs.existsSync(fixedPath) && fs.statSync(fixedPath).size > 0) {
            fs.unlinkSync(tmpPath);
            fs.renameSync(fixedPath, outPath);
          } else {
            fs.renameSync(tmpPath, outPath);
          }
        } catch (ffErr) {
          console.warn('[save-export ffmpeg fallback]', ffErr.message);
          try { if (fs.existsSync(fixedPath)) fs.unlinkSync(fixedPath); } catch {}
          fs.renameSync(tmpPath, outPath);
        }
      } else {
        fs.renameSync(tmpPath, outPath);
      }
      const stat = fs.statSync(outPath);
      const staleBackup = outPath.replace(/\.(mp4|webm)$/i, '.nobgm.$1');
      try { if (fs.existsSync(staleBackup)) fs.unlinkSync(staleBackup); } catch {}
      return send(res, 200, { ok: true, fileName: rawFile, size: stat.size, url: `/projects/${project}/episodes/${episode}/${rawFile}?t=${Math.floor(stat.mtimeMs)}` });
    } catch (err) {
      return send(res, 400, { ok: false, error: err.message });
    }
  }
  if (url.pathname === '/api/explainer/upload-beat-image') {
    if (req.headers.origin !== `http://127.0.0.1:${PORT}`) {
      return send(res, 403, { ok: false, error: 'Requests must originate from the local studio.' });
    }
    try {
      const project = url.searchParams.get('project') || 'ink-explainer';
      const episode = url.searchParams.get('episode') || 'ancient-humans-day';
      const beat = Number(url.searchParams.get('beat'));
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      const ext = ct.includes('jpeg') || ct.includes('jpg') ? '.jpg' : ct.includes('webp') ? '.webp' : '.png';
      const chunks = [];
      let total = 0;
      await new Promise((resolve, reject) => {
        req.on('data', c => {
          total += c.length;
          if (total > 25 * 1024 * 1024) { reject(new Error('Image too large (max 25MB).')); return; }
          chunks.push(c);
        });
        req.on('end', resolve);
        req.on('error', reject);
      });
      const result = saveBeatImage(ROOT, project, episode, beat, Buffer.concat(chunks), ext);
      return send(res, 200, result);
    } catch (err) {
      return send(res, 400, { ok: false, error: err.message });
    }
  }
  if (url.pathname === '/api/explainer/upload-character-image') {
    if (req.headers.origin !== `http://127.0.0.1:${PORT}`) {
      return send(res, 403, { ok: false, error: 'Requests must originate from the local studio.' });
    }
    try {
      const project = url.searchParams.get('project') || 'ink-explainer';
      const episode = url.searchParams.get('episode') || 'ancient-humans-day';
      const code = String(url.searchParams.get('code') || '').trim();
      const name = String(url.searchParams.get('name') || code).trim();
      const refPrompt = String(url.searchParams.get('refPrompt') || '').trim();
      if (!PROJECT_ID.test(project) || !PROJECT_ID.test(episode)) throw new Error('Invalid project or episode.');
      if (!code) throw new Error('Character code is required.');
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      const ext = ct.includes('jpeg') || ct.includes('jpg') ? '.jpg' : ct.includes('webp') ? '.webp' : '.png';
      const chunks = [];
      let total = 0;
      await new Promise((resolve, reject) => {
        req.on('data', c => {
          total += c.length;
          if (total > 25 * 1024 * 1024) { reject(new Error('Image too large (max 25MB).')); return; }
          chunks.push(c);
        });
        req.on('end', resolve);
        req.on('error', reject);
      });
      const buf = Buffer.concat(chunks);
      if (!buf.length) throw new Error('Image file is empty.');
      const charScope = `${project}/episodes/${episode}`;
      const saved = saveWorkspaceCharacter(ROOT, charScope, { code, name, refPrompt, imageBuffer: buf, ext });
      const fileName = saved.imageFile ? path.basename(saved.imageFile) : '';
      return send(res, 200, {
        ok: true,
        code: saved.code,
        url: fileName ? `/projects/${project}/episodes/${episode}/characters/${fileName}?t=${Date.now()}` : ''
      });
    } catch (err) {
      return send(res, 400, { ok: false, error: err.message });
    }
  }
  if (url.pathname === '/api/explainer/wav-to-mp3') {
    if (req.headers.origin !== `http://127.0.0.1:${PORT}`) {
      return send(res, 403, { ok: false, error: 'Requests must originate from the local studio.' });
    }
    try {
      const chunks = [];
      let total = 0;
      await new Promise((resolve, reject) => {
        req.on('data', c => {
          total += c.length;
          if (total > 150 * 1024 * 1024) { reject(new Error('Audio file too large (max 150MB).')); return; }
          chunks.push(c);
        });
        req.on('end', resolve);
        req.on('error', reject);
      });
      const wavBuf = Buffer.concat(chunks);
      if (wavBuf.length < 44) throw new Error('Empty WAV payload.');
      const mp3Buf = await new Promise((resolve, reject) => {
        const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'] });
        const out = [];
        let errTxt = '';
        ff.stdout.on('data', d => out.push(d));
        ff.stderr.on('data', d => { errTxt += d.toString(); });
        ff.on('error', reject);
        ff.on('close', code => code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(errTxt || `ffmpeg exited ${code}`)));
        ff.stdin.end(wavBuf);
      });
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': String(mp3Buf.length), 'Cache-Control': 'no-store' });
      res.end(mp3Buf);
      return;
    } catch (err) {
      return send(res, 400, { ok: false, error: err.message });
    }
  }

  if (url.pathname === '/api/explainer/upload-block-audio') {
    if (req.headers.origin !== `http://127.0.0.1:${PORT}`) {
      return send(res, 403, { ok: false, error: 'Requests must originate from the local studio.' });
    }
    try {
      const project = url.searchParams.get('project') || 'ink-explainer';
      const episode = url.searchParams.get('episode') || 'ancient-humans-day';
      const blockId = Number(url.searchParams.get('block'));
      const sourceFileName = String(url.searchParams.get('filename') || 'custom-audio.wav').trim();
      const language = String(url.searchParams.get('language') || 'en').trim();
      if (!PROJECT_ID.test(project) || !PROJECT_ID.test(episode)) throw new Error('Invalid project or episode.');
      if (!Number.isInteger(blockId) || blockId < 1 || blockId > 100) throw new Error('Invalid block number.');

      const chunks = [];
      let total = 0;
      await new Promise((resolve, reject) => {
        req.on('data', c => {
          total += c.length;
          if (total > 100 * 1024 * 1024) { reject(new Error('Audio file too large (max 100MB).')); return; }
          chunks.push(c);
        });
        req.on('end', resolve);
        req.on('error', reject);
      });
      const rawBuf = Buffer.concat(chunks);
      if (!rawBuf.length) throw new Error('Uploaded audio file is empty.');

      const isPcm16Wav = (b) => {
        if (b.length < 44) return false;
        if (b.subarray(0, 4).toString('ascii') !== 'RIFF' || b.subarray(8, 12).toString('ascii') !== 'WAVE') return false;
        let off = 12;
        while (off + 8 <= b.length) {
          const id = b.subarray(off, off + 4).toString('ascii');
          const sz = b.readUInt32LE(off + 4);
          if (id === 'fmt ' && off + 24 <= b.length) {
            return b.readUInt16LE(off + 8) === 1 && b.readUInt16LE(off + 22) === 16;
          }
          off += 8 + sz + (sz & 1);
        }
        return false;
      };

      let wavBytes = rawBuf;
      if (!isPcm16Wav(rawBuf)) {
        const audioDir = path.join(ROOT, 'projects', project, 'episodes', episode, 'audio');
        fs.mkdirSync(audioDir, { recursive: true });
        const ext = path.extname(sourceFileName).replace(/[^a-z0-9.]/gi, '').slice(0, 8) || '.bin';
        const tmpIn = path.join(audioDir, `.upload-${process.pid}-${Date.now()}${ext}`);
        const tmpOut = path.join(audioDir, `.upload-${process.pid}-${Date.now()}.wav`);
        try {
          fs.writeFileSync(tmpIn, rawBuf);
          const bin = findFfmpegBinary();
          await runFfmpegArgs(bin, ['-y', '-i', tmpIn, '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', tmpOut]);
          wavBytes = fs.readFileSync(tmpOut);
        } catch (ffErr) {
          throw new Error(`Could not convert audio to WAV via ffmpeg (upload a 16-bit WAV or install ffmpeg): ${ffErr.message}`);
        } finally {
          try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch {}
          try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
        }
      }

      const ep = loadEpisode(ROOT, project, episode);
      const blk = Array.isArray(ep?.blocks) ? ep.blocks.find(b => Number(b.blockId) === blockId) : null;
      const expectedText = req.headers['x-expected-text']
        ? decodeURIComponent(String(req.headers['x-expected-text']))
        : '';
      const result = await saveCustomBlockAudio({
        root: ROOT,
        project,
        episodeId: episode,
        blockId,
        wavBytes,
        beats: blk?.beats || [],
        expectedText,
        sourceFileName,
        language,
        transcribe: url.searchParams.get('transcribe') !== '0'
      });
      return send(res, 200, result);
    } catch (err) {
      return send(res, 400, { ok: false, error: err.message });
    }
  }
  if (req.headers.origin !== `http://127.0.0.1:${PORT}` || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
    return send(res, 403, { ok: false, error: 'Requests must originate from the local studio.' });
  }
  try {
    const body = await readBody(req);
    if (url.pathname === '/api/explainer/compare-render') {
      const project = body.project || 'ink-explainer';
      const session = String(body.session || '').trim();
      if (!PROJECT_ID.test(project)) throw new Error('Invalid project.');
      if (!/^[a-z0-9_-]{6,64}$/i.test(session)) throw new Error('Invalid comparison session ID.');
      const sessDir = path.join(ROOT, 'projects', project, '.compare-tmp', session);
      if (!fs.existsSync(sessDir)) throw new Error('Comparison upload session not found. Please re-select your videos.');

      const findSlot = slot => {
        const match = fs.readdirSync(sessDir).find(f => f.startsWith(`${slot}.`));
        return match ? path.join(sessDir, match) : null;
      };
      const v1 = findSlot('v1');
      const v2 = findSlot('v2');
      const v3 = findSlot('v3');
      const customAudio = findSlot('audio');
      const videos = [
        { slot: 'v1', path: v1, label: String(body.labels?.[0] || 'Blender + FFmpeg').trim() },
        { slot: 'v2', path: v2, label: String(body.labels?.[1] || 'Three.js Browser').trim() },
        ...(v3 ? [{ slot: 'v3', path: v3, label: String(body.labels?.[2] || 'Google Flow').trim() }] : [])
      ];
      if (!v1 || !v2) throw new Error('Upload at least Video 1 and Video 2 to compare.');

      const bgmFile = path.basename(String(body.bgmTrack || '').trim());
      const bgmPath = bgmFile && /\.(mp3|wav|ogg|m4a)$/i.test(bgmFile)
        ? path.join(ROOT, 'projects', project, 'music', bgmFile)
        : null;
      if (bgmPath && !fs.existsSync(bgmPath)) throw new Error(`Music track not found: ${bgmFile}`);

      const count = videos.length;
      let layout = String(body.layout || 'auto');
      if (layout === 'auto') layout = count === 3 ? 'grid-16x9' : 'side-by-side';
      const audioMode = String(body.audioMode || 'v1');
      const volPct = Math.max(0, Math.min(100, Number(body.bgmVolume ?? 16)));
      const bgmVol = (Number.isFinite(volPct) ? volPct : 16) / 100;

      const fontPath = path.join(ROOT, 'Poppins-Bold.ttf');
      const fontOpt = fs.existsSync(fontPath)
        ? `fontfile='${fontPath.replace(/\\/g, '/').replace(/:/g, '\\:')}':`
        : '';
      const escDrawText = s => String(s || '')
        .replace(/\\/g, '\\\\')
        .replace(/:/g, '\\:')
        .replace(/'/g, "\\'")
        .replace(/%/g, '\\%');

      const panelSpec = (idx, pw, ph, label) => {
        const fontSize = Math.max(24, Math.min(40, Math.round(ph * 0.045)));
        const draw = label
          ? `,drawtext=${fontOpt}text='${escDrawText(label)}':fontcolor=white:fontsize=${fontSize}:x=(w-text_w)/2:y=20:box=1:boxcolor=black@0.68:boxborderw=12`
          : '';
        return `[${idx}:v]fps=30,scale=${pw}:${ph}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${pw}:${ph}:(ow-iw)/2:(oh-ih)/2:color=#0b0d13,setsar=1${draw}[p${idx}]`;
      };

      const filterParts = [];
      if (count === 2) {
        if (layout === 'stacked-9x16') {
          filterParts.push(panelSpec(0, 1080, 960, videos[0].label));
          filterParts.push(panelSpec(1, 1080, 960, videos[1].label));
          filterParts.push(`[p0][p1]vstack=inputs=2:shortest=1[vout]`);
        } else if (layout === 'stacked-16x9') {
          filterParts.push(panelSpec(0, 1920, 540, videos[0].label));
          filterParts.push(panelSpec(1, 1920, 540, videos[1].label));
          filterParts.push(`[p0][p1]vstack=inputs=2:shortest=1[vout]`);
        } else {
          // side-by-side 1920x1080
          filterParts.push(panelSpec(0, 960, 1080, videos[0].label));
          filterParts.push(panelSpec(1, 960, 1080, videos[1].label));
          filterParts.push(`[p0][p1]hstack=inputs=2:shortest=1[vout]`);
        }
      } else {
        if (layout === 'stacked-9x16') {
          filterParts.push(panelSpec(0, 1080, 640, videos[0].label));
          filterParts.push(panelSpec(1, 1080, 640, videos[1].label));
          filterParts.push(panelSpec(2, 1080, 640, videos[2].label));
          filterParts.push(`[p0][p1][p2]vstack=inputs=3:shortest=1[vout]`);
        } else if (layout === 'side-by-side') {
          filterParts.push(panelSpec(0, 640, 1080, videos[0].label));
          filterParts.push(panelSpec(1, 640, 1080, videos[1].label));
          filterParts.push(panelSpec(2, 640, 1080, videos[2].label));
          filterParts.push(`[p0][p1][p2]hstack=inputs=3:shortest=1[vout]`);
        } else {
          // grid-16x9 (2 on top 960x540, 1 centered on bottom 960x540 -> crisp 1920x1080 with exact 16:9 panels!)
          filterParts.push(panelSpec(0, 960, 540, videos[0].label));
          filterParts.push(panelSpec(1, 960, 540, videos[1].label));
          filterParts.push(panelSpec(2, 960, 540, videos[2].label));
          filterParts.push(`[p0][p1]hstack=inputs=2:shortest=1[toprow]`);
          filterParts.push(`[p2]pad=1920:540:480:0:color=#0b0d13[botrow]`);
          filterParts.push(`[toprow][botrow]vstack=inputs=2:shortest=1[vout]`);
        }
      }

      const inputs = [];
      for (const v of videos) inputs.push('-i', v.path);
      let customAudioIdx = -1;
      if (customAudio) {
        customAudioIdx = videos.length;
        inputs.push('-i', customAudio);
      }
      let bgmIdx = -1;
      if (bgmPath) {
        bgmIdx = videos.length + (customAudio ? 1 : 0);
        inputs.push('-stream_loop', '-1', '-i', bgmPath);
      }

      // Decide primary audio source: customAudio overrides video audio; otherwise audioMode selects v1/v2/v3 or none
      let primaryAudioIdx = -1;
      if (customAudioIdx >= 0) {
        primaryAudioIdx = customAudioIdx;
      } else if (audioMode === 'v1') {
        primaryAudioIdx = 0;
      } else if (audioMode === 'v2') {
        primaryAudioIdx = 1;
      } else if (audioMode === 'v3' && count === 3) {
        primaryAudioIdx = 2;
      }

      const buildAudioFilter = usePrimary => {
        const parts = [...filterParts];
        let mapArgs = [];
        if (usePrimary && primaryAudioIdx >= 0 && bgmIdx >= 0) {
          parts.push(`[${bgmIdx}:a]volume=${bgmVol.toFixed(3)}[bgm]`);
          parts.push(`[${primaryAudioIdx}:a][bgm]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]`);
          mapArgs = ['-map', '[vout]', '-map', '[aout]', '-c:a', 'aac', '-b:a', '192k'];
        } else if (usePrimary && primaryAudioIdx >= 0) {
          mapArgs = ['-map', '[vout]', '-map', `${primaryAudioIdx}:a`, '-c:a', 'aac', '-b:a', '192k'];
        } else if (bgmIdx >= 0) {
          parts.push(`[${bgmIdx}:a]volume=${bgmVol.toFixed(3)}[bgm]`);
          mapArgs = ['-map', '[vout]', '-map', '[bgm]', '-c:a', 'aac', '-b:a', '192k'];
        } else {
          mapArgs = ['-map', '[vout]', '-an'];
        }
        return { filter: parts.join(';'), mapArgs };
      };

      const outPath = path.join(sessDir, 'comparison-1080p.mp4');
      const bin = findFfmpegBinary();
      const runCompare = async usePrimary => {
        const { filter, mapArgs } = buildAudioFilter(usePrimary);
        await runFfmpegArgs(bin, [
          '-y',
          ...inputs,
          '-filter_complex', filter,
          ...mapArgs,
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-crf', '20',
          '-pix_fmt', 'yuv420p',
          '-movflags', '+faststart',
          '-shortest',
          outPath
        ]);
      };

      try {
        try {
          await runCompare(true);
        } catch (err) {
          // If the selected video had no audio stream, retry gracefully without it (keeping BGM if selected)
          if (primaryAudioIdx >= 0 && customAudioIdx < 0) {
            await runCompare(false);
          } else {
            throw err;
          }
        }
        const stat = fs.statSync(outPath);
        const outName = `comparison-${count}way-${layout}.mp4`;
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Length': stat.size,
          'Content-Disposition': `attachment; filename="${outName}"`,
          'X-Output-Filename': outName
        });
        await new Promise((resolve, reject) => {
          const rs = fs.createReadStream(outPath);
          rs.pipe(res);
          rs.on('end', resolve);
          rs.on('error', reject);
          res.on('error', reject);
        });
        return;
      } finally {
        try { fs.rmSync(sessDir, { recursive: true, force: true }); } catch {}
      }
    }
    if (url.pathname === '/api/explainer/apply-bgm') {
      const project = body.project || 'ink-explainer';
      const episode = typeof body.episode === 'string' && body.episode.trim() ? body.episode.trim() : 'ancient-humans-day';
      if (!PROJECT_ID.test(project) || !PROJECT_ID.test(episode)) throw new Error('Invalid project or episode.');
      const bgmFile = path.basename(String(body.bgmTrack || '').trim());
      if (!bgmFile || !/\.(mp3|wav|ogg|m4a)$/i.test(bgmFile)) throw new Error('Select a background music track first.');
      const bgmPath = path.join(ROOT, 'projects', project, 'music', bgmFile);
      if (!fs.existsSync(bgmPath)) throw new Error(`Music track not found: ${bgmFile}`);

      const epDir = path.join(ROOT, 'projects', project, 'episodes', episode);
      let fileName = typeof body.fileName === 'string' && /^[a-z0-9._-]+\.(webm|mp4)$/i.test(body.fileName.trim())
        ? body.fileName.trim()
        : 'episode.mp4';
      let targetPath = path.join(epDir, fileName);
      if (!fs.existsSync(targetPath)) {
        const candidates = [fileName.replace(/\.webm$/i, '.mp4'), 'episode.mp4', 'episode.webm'];
        if (fs.existsSync(epDir)) {
          const allVids = fs.readdirSync(epDir)
            .filter(f => /\.(mp4|webm)$/i.test(f) && !/\.nobgm\./i.test(f))
            .sort((a, b) => fs.statSync(path.join(epDir, b)).mtimeMs - fs.statSync(path.join(epDir, a)).mtimeMs);
          candidates.push(...allVids);
        }
        const found = candidates.find(f => fs.existsSync(path.join(epDir, f)));
        if (found) {
          fileName = found;
          targetPath = path.join(epDir, found);
        }
      }
      if (!fs.existsSync(targetPath)) {
        throw new Error(`Exported video (${fileName}) not found. Export the video first.`);
      }

      // Preserve a clean narration-only backup so re-applying BGM (new track or volume) never double-mixes music.
      const baseStem = fileName.replace(/\.(mp4|webm)$/i, '').replace(/-bgm(?:-\d+)?$/i, '');
      const ext = path.extname(fileName).toLowerCase();
      const backupPath = path.join(epDir, `${baseStem}.nobgm${ext}`);
      if (!fs.existsSync(backupPath)) {
        fs.copyFileSync(targetPath, backupPath);
      }
      const sourcePath = backupPath;
      const volPct = Math.max(0, Math.min(100, Number(body.bgmVolume ?? 16)));
      const vol = (Number.isFinite(volPct) ? volPct : 16) / 100;
      const outTmp = `${targetPath}.${process.pid}.${Date.now()}.bgm${ext}`;
      const bin = findFfmpegBinary();
      const audioArgs = ext === '.webm'
        ? ['-c:a', 'libopus', '-b:a', '160k']
        : ['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];

      let finalFileName = fileName;
      let finalPath = targetPath;
      try {
        try {
          await runFfmpegArgs(bin, [
            '-y',
            '-i', sourcePath,
            '-stream_loop', '-1', '-i', bgmPath,
            '-filter_complex', `[1:a]volume=${vol.toFixed(3)}[bgm];[0:a][bgm]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]`,
            '-map', '0:v:0',
            '-map', '[aout]',
            '-c:v', 'copy',
            ...audioArgs,
            '-shortest',
            outTmp
          ]);
        } catch {
          // Fallback if the source video has no audio track
          await runFfmpegArgs(bin, [
            '-y',
            '-i', sourcePath,
            '-stream_loop', '-1', '-i', bgmPath,
            '-filter_complex', `[1:a]volume=${vol.toFixed(3)}[bgm]`,
            '-map', '0:v:0',
            '-map', '[bgm]',
            '-c:v', 'copy',
            ...audioArgs,
            '-shortest',
            outTmp
          ]);
        }

        // On Windows, renaming over targetPath throws EPERM/EBUSY if a browser tab or media player has it open.
        // Retry briefly, then fall back cleanly to a fresh non-locked filename (e.g. episode-bgm.mp4).
        let moved = false;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            fs.renameSync(outTmp, finalPath);
            moved = true;
            break;
          } catch (renErr) {
            if (!['EPERM', 'EBUSY', 'EACCES'].includes(renErr?.code)) throw renErr;
            await new Promise(r => setTimeout(r, 150));
          }
        }
        if (!moved) {
          let n = 1;
          while (n < 50) {
            const altName = n === 1 ? `${baseStem}-bgm${ext}` : `${baseStem}-bgm-${n}${ext}`;
            const altPath = path.join(epDir, altName);
            try {
              fs.renameSync(outTmp, altPath);
              finalFileName = altName;
              finalPath = altPath;
              moved = true;
              break;
            } catch (altErr) {
              if (!['EPERM', 'EBUSY', 'EACCES'].includes(altErr?.code)) throw altErr;
              n++;
            }
          }
          if (!moved) throw new Error('Target video file is locked by another app/tab. Close the open video tab and retry.');
        }
      } catch (err) {
        try { if (fs.existsSync(outTmp)) fs.unlinkSync(outTmp); } catch {}
        throw new Error(`FFmpeg BGM mix failed: ${err.message}`);
      }

      const stat = fs.statSync(finalPath);
      return send(res, 200, {
        ok: true,
        fileName: finalFileName,
        bgmTrack: bgmFile,
        bgmVolume: Math.round(vol * 100),
        size: stat.size,
        url: `/projects/${project}/episodes/${episode}/${finalFileName}?t=${Math.floor(stat.mtimeMs)}`
      });
    }
    if (url.pathname === '/api/explainer/gemini') {
      const text = await callGeminiText(body.prompt);
      return send(res, 200, { ok: true, text });
    }
    if (url.pathname === '/api/explainer/claude') {
      const result = await queue.enqueue({
        mode: 'claude',
        prompt: body.prompt,
        log: m => console.log(`[claude-browser] ${m}`)
      });
      return send(res, 200, { ok: true, text: result.text, account: result.account || '' });
    }
    if (url.pathname === '/api/explainer/tts') {
      const result = await generateAndSaveTts({
        root: ROOT,
        project: body.project || 'ink-explainer',
        scene: body.scene,
        prompt: body.prompt,
        voice: body.voice || 'Kore',
        timestamps: body.timestamps !== false,
        language: body.language || 'en',
        speakers: Array.isArray(body.speakers) ? body.speakers : null
      });
      return send(res, 200, result);
    }
    if (url.pathname === '/api/explainer/block-tts') {
      const result = await generateAndSaveBlockTts({
        root: ROOT,
        project: body.project || 'ink-explainer',
        episodeId: body.episode || body.episodeId || 'ancient-humans-day',
        blockId: body.blockId,
        beats: Array.isArray(body.beats) ? body.beats : [],
        prompt: body.prompt,
        voice: body.voice || 'Kore',
        emotionMode: body.emotionMode || 'auto',
        language: body.language || 'en',
        speakers: Array.isArray(body.speakers) ? body.speakers : null
      });
      return send(res, 200, result);
    }
    if (url.pathname === '/api/explainer/multi-block-tts') {
      const result = await generateAndSaveMultiBlockTts({
        root: ROOT,
        project: body.project || 'ink-explainer',
        episodeId: body.episode || body.episodeId || 'ancient-humans-day',
        blocks: Array.isArray(body.blocks) ? body.blocks : [],
        voice: body.voice || 'Kore',
        emotionMode: body.emotionMode || 'auto',
        language: body.language || 'en',
        speakers: Array.isArray(body.speakers) ? body.speakers : null
      });
      return send(res, 200, result);
    }
    if (url.pathname === '/api/explainer/update-block-timings') {
      const project = body.project || 'ink-explainer';
      const episode = typeof body.episode === 'string' && body.episode.trim() ? body.episode.trim() : 'ancient-humans-day';
      const blockId = Number(body.blockId);
      if (!PROJECT_ID.test(project) || !PROJECT_ID.test(episode) || !Number.isInteger(blockId) || blockId < 1 || blockId > 100) {
        throw new Error('Invalid project, episode, or blockId.');
      }
      const metaPath = path.join(ROOT, 'projects', project, 'episodes', episode, 'audio', `block-${String(blockId).padStart(2, '0')}.json`);
      if (!fs.existsSync(metaPath)) throw new Error(`Block ${blockId} audio metadata not found.`);
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      meta.beatTimings = Array.isArray(body.beatTimings) ? body.beatTimings : [];
      meta.updatedAt = new Date().toISOString();
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
      return send(res, 200, { ok: true, blockId, count: meta.beatTimings.length });
    }
    if (url.pathname === '/api/explainer/align-block-audio') {
      const project = body.project || 'ink-explainer';
      const episode = typeof body.episode === 'string' && body.episode.trim() ? body.episode.trim() : 'ancient-humans-day';
      const blockId = Number(body.blockId);
      if (!PROJECT_ID.test(project) || !PROJECT_ID.test(episode) || !Number.isInteger(blockId) || blockId < 1 || blockId > 100) {
        throw new Error('Invalid project, episode, or blockId.');
      }
      const wavPath = path.join(ROOT, 'projects', project, 'episodes', episode, 'audio', `block-${String(blockId).padStart(2, '0')}.wav`);
      if (!fs.existsSync(wavPath)) throw new Error(`Block ${blockId} WAV audio not found.`);
      const wavBytes = fs.readFileSync(wavPath);
      const ep = loadEpisode(ROOT, project, episode);
      const epBlk = Array.isArray(ep?.blocks) ? ep.blocks.find(b => Number(b.blockId) === blockId) : null;
      const useBeats = Array.isArray(body.beats) && body.beats.length ? body.beats : (epBlk?.beats || []);
      const result = await saveCustomBlockAudio({
        root: ROOT,
        project,
        episodeId: episode,
        blockId,
        wavBytes,
        beats: useBeats,
        sourceFileName: `block-${String(blockId).padStart(2, '0')}.wav`,
        language: body.language || 'en',
        transcribe: true
      });
      return send(res, 200, result);
    }
    if (url.pathname === '/api/explainer/episode') {
      const episode = saveEpisode(ROOT, body.project || 'ink-explainer', body.delete ? { delete: true, id: body.id } : (body.episode || body));
      return send(res, 200, { ok: true, episode });
    }
    if (url.pathname === '/api/explainer/story') {
      const story = saveCustomStory(ROOT, body.project || 'ink-explainer', body.reset ? { reset: true } : (body.story || body));
      return send(res, 200, { ok: true, story });
    }
    if (url.pathname === '/api/explainer/generate-characters') {
      const project = body.project || 'ink-explainer';
      if (!PROJECT_ID.test(project)) throw new Error('Invalid project.');
      const episode = typeof body.episode === 'string' && body.episode.trim() ? body.episode.trim() : 'ancient-humans-day';
      if (!PROJECT_ID.test(episode)) throw new Error('Invalid episode.');
      const baseFlowProject = studioProjectName(project);
      if (!baseFlowProject) throw new Error(`No studio card name found for project ${project}.`);
      const flowProject = episodeFlowProjectName(ROOT, project, episode, baseFlowProject);
      const charProject = `${project}/episodes/${episode}`;
      const rawChars = Array.isArray(body.characters) ? body.characters : [];
      if (!rawChars.length) throw new Error('characters array is required.');
      const resolvedChars = resolveRequiredCharacters(ROOT, charProject, rawChars);
      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });
      const tracked = queue.submit(jobId, {
        mode: 'characters',
        day: 1,
        flowProject,
        charProject,
        characters: resolvedChars,
        log: m => console.log(`[ink-chars ${episode}] ${m}`)
      });
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status });
    }
    if (url.pathname === '/api/explainer/generate-batch') {
      const project = body.project || 'ink-explainer';
      if (!PROJECT_ID.test(project)) throw new Error('Invalid project.');
      const episode = typeof body.episode === 'string' && body.episode.trim() ? body.episode.trim() : 'ancient-humans-day';
      if (!PROJECT_ID.test(episode)) throw new Error('Invalid episode.');
      const baseFlowProject = studioProjectName(project);
      if (!baseFlowProject) throw new Error(`No studio card name found for project ${project}.`);
      const flowProject = episodeFlowProjectName(ROOT, project, episode, baseFlowProject);
      const charProject = `${project}/episodes/${episode}`;
      const effective = effectiveSettings(readSettings(), project);
      const aspect = body.aspect || effective.image.aspect || '16:9';
      if (!ASPECTS.includes(aspect)) throw new Error('Unknown aspect: ' + aspect);
      const model = typeof body.model === 'string' ? body.model.trim() : effective.image.model;
      const concurrency = Math.max(1, Math.min(12, Number(body.concurrency) || 10));
      const rawCast = Array.isArray(body.characters) ? body.characters : [];
      const castList = rawCast.length ? resolveRequiredCharacters(ROOT, charProject, rawCast) : [];
      const castByCode = new Map(castList.map(c => [c.code, c]));
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (!rawItems.length) throw new Error('items array is required.');
      const mapped = rawItems.map(it => {
        const day = Number(it.day);
        if (!Number.isInteger(day) || day < 1 || day > 365) throw new Error('Each item requires an integer day 1..365.');
        if (typeof it.prompt !== 'string' || it.prompt.trim().length < 20) throw new Error(`Beat ${day} prompt is too short.`);
        const outFile = path.join(ROOT, 'projects', project, 'episodes', episode, 'images', `beat-${String(day).padStart(2, '0')}.png`);
        const beatChars = Array.isArray(it.characters) && it.characters.length
          ? it.characters.map(c => castByCode.get(String(c || '').trim().toUpperCase()) || resolveRequiredCharacters(ROOT, charProject, [c])[0]).filter(Boolean)
          : [];
        return { day, prompt: it.prompt.trim(), outFile, characters: beatChars };
      });
      const pending = mapped.filter(it => !fs.existsSync(it.outFile));
      if (!pending.length) {
        return send(res, 200, { ok: true, alreadyComplete: true, total: mapped.length, skipped: mapped.length });
      }
      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });
      let tracked;
      tracked = queue.submit(jobId, {
        mode: 'image-batch',
        day: pending[0].day,
        items: pending,
        model,
        aspect,
        flowProject,
        charProject,
        characters: castList,
        concurrency,
        shouldStop: () => Boolean(tracked?.stopRequested),
        onProgress: p => {
          tracked.progress = {
            ...(tracked.progress || {}),
            total: mapped.length,
            skipped: mapped.length - pending.length,
            ...p
          };
        },
        onItemSaved: entry => {
          const prevDays = tracked.progress?.savedDays || [];
          tracked.progress = {
            ...(tracked.progress || {}),
            total: mapped.length,
            skipped: mapped.length - pending.length,
            lastSavedDay: entry.day,
            savedDays: prevDays.includes(entry.day) ? prevDays : [...prevDays, entry.day]
          };
        },
        log: m => console.log(`[ink-batch ${episode}] ${m}`)
      });
      tracked.progress = {
        total: mapped.length,
        skipped: mapped.length - pending.length,
        savedCount: 0,
        inFlight: 0,
        remaining: pending.length,
        savedDays: []
      };
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, progress: tracked.progress });
    }
    if (url.pathname === '/api/explainer/stop-batch') {
      const job = queue.get(body.id);
      if (!job) return send(res, 404, { ok: false, error: 'Batch job not found.' });
      job.stopRequested = true;
      return send(res, 200, { ok: true, stopping: true });
    }
    if (url.pathname === '/api/explainer/delete-beat-image') {
      const resDel = deleteBeatImage(
        ROOT,
        body.project || 'ink-explainer',
        body.episode || 'ancient-humans-day',
        body.beat
      );
      return send(res, 200, resDel);
    }
    if (url.pathname === '/api/explainer/delete-frame-pair') {
      const resDel = deleteBeatTransition(
        ROOT,
        body.project || 'ink-explainer',
        body.episode || 'ancient-humans-day',
        body.fromBeat
      );
      return send(res, 200, resDel);
    }
    if (url.pathname === '/api/explainer/shift-beat-assets') {
      const resShift = shiftEpisodeBeatAssets(
        ROOT,
        body.project || 'ink-explainer',
        body.episode || 'ancient-humans-day',
        body.delta
      );
      return send(res, 200, resShift);
    }
    if (url.pathname === '/api/explainer/generate-frame-pair') {
      const project = body.project || 'ink-explainer';
      if (!PROJECT_ID.test(project)) throw new Error('Invalid project.');
      const episode = typeof body.episode === 'string' && body.episode.trim() ? body.episode.trim() : 'ancient-humans-day';
      if (!PROJECT_ID.test(episode)) throw new Error('Invalid episode.');
      const fromBeat = Number(body.fromBeat);
      const toBeat = Number(body.toBeat || (fromBeat + 1));
      if (!Number.isInteger(fromBeat) || fromBeat < 1 || toBeat !== fromBeat + 1) {
        throw new Error('Requires two consecutive beats (fromBeat and toBeat = fromBeat + 1).');
      }
      const imgDir = path.join(ROOT, 'projects', project, 'episodes', episode, 'images');
      const findBeatImg = num => {
        const stem = `beat-${String(num).padStart(2, '0')}`;
        for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
          const p = path.join(imgDir, `${stem}${ext}`);
          if (fs.existsSync(p)) return p;
        }
        return '';
      };
      const startFile = findBeatImg(fromBeat);
      const endFile = findBeatImg(toBeat);
      if (!startFile || !endFile) {
        throw new Error(`Generate or upload both Beat ${fromBeat} and Beat ${toBeat} images first.`);
      }
      const baseFlowProject = studioProjectName(project);
      if (!baseFlowProject) throw new Error(`No studio card name found for project ${project}.`);
      const flowProject = episodeFlowProjectName(ROOT, project, episode, baseFlowProject);
      const effective = effectiveSettings(readSettings(), project);
      const model = body.model || effective.video.model || 'Omni 1.1 Flash';
      const aspect = body.aspect || effective.image.aspect || '16:9';
      const duration = body.duration || '4s';
      if (!VIDEO_MODELS.includes(model)) throw new Error('Unknown model: ' + model);
      if (!ASPECTS.includes(aspect)) throw new Error('Unknown aspect: ' + aspect);
      if (!DURATIONS.includes(duration)) throw new Error('Unknown duration: ' + duration);
      const prompt = String(body.prompt || `Smooth continuous 2D ink-explainer animation transitioning naturally from the first frame to the end frame.`).trim();
      const outFile = path.join(ROOT, 'projects', project, 'episodes', episode, 'transitions', `pair-${String(fromBeat).padStart(2, '0')}-${String(toBeat).padStart(2, '0')}.mp4`);
      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });
      const tracked = queue.submit(jobId, {
        mode: 'frames',
        day: fromBeat,
        prompt,
        outFile,
        model,
        aspect,
        duration,
        startFile,
        endFile,
        flowProject,
        log: m => console.log(`[ink-frames ${episode} ${fromBeat}->${toBeat}] ${m}`)
      });
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status });
    }
    if (url.pathname === '/api/explainer/generate-frames-batch') {
      const project = body.project || 'ink-explainer';
      if (!PROJECT_ID.test(project)) throw new Error('Invalid project.');
      const episode = typeof body.episode === 'string' && body.episode.trim() ? body.episode.trim() : 'ancient-humans-day';
      if (!PROJECT_ID.test(episode)) throw new Error('Invalid episode.');
      const rawPairs = Array.isArray(body.pairs) ? body.pairs : [];
      if (!rawPairs.length) throw new Error('pairs array is required.');
      const baseFlowProject = studioProjectName(project);
      if (!baseFlowProject) throw new Error(`No studio card name found for project ${project}.`);
      const flowProject = episodeFlowProjectName(ROOT, project, episode, baseFlowProject);
      const effective = effectiveSettings(readSettings(), project);
      const model = body.model || effective.video.model || 'Omni 1.1 Flash';
      const aspect = body.aspect || effective.image.aspect || '16:9';
      const duration = body.duration || '4s';
      if (!VIDEO_MODELS.includes(model)) throw new Error('Unknown model: ' + model);
      if (!ASPECTS.includes(aspect)) throw new Error('Unknown aspect: ' + aspect);
      if (!DURATIONS.includes(duration)) throw new Error('Unknown duration: ' + duration);
      const imgDir = path.join(ROOT, 'projects', project, 'episodes', episode, 'images');
      const transDir = path.join(ROOT, 'projects', project, 'episodes', episode, 'transitions');
      const findBeatImg = num => {
        const stem = `beat-${String(num).padStart(2, '0')}`;
        for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
          const p = path.join(imgDir, `${stem}${ext}`);
          if (fs.existsSync(p)) return p;
        }
        return '';
      };
      const items = rawPairs.map(p => {
        const fromBeat = Number(p.fromBeat);
        const toBeat = Number(p.toBeat || (fromBeat + 1));
        if (!Number.isInteger(fromBeat) || fromBeat < 1 || toBeat !== fromBeat + 1) {
          throw new Error(`Invalid beat pair: ${p.fromBeat}->${p.toBeat}`);
        }
        const startFile = findBeatImg(fromBeat);
        const endFile = findBeatImg(toBeat);
        const outFile = path.join(transDir, `pair-${String(fromBeat).padStart(2, '0')}-${String(toBeat).padStart(2, '0')}.mp4`);
        return {
          fromBeat,
          toBeat,
          startFile,
          endFile,
          outFile,
          prompt: String(p.prompt || 'Smooth continuous 2D ink-explainer animation transitioning naturally from the first frame to the end frame.').trim()
        };
      });
      const pending = items.filter(it => it.startFile && it.endFile && !fs.existsSync(it.outFile));
      const missingImages = items.filter(it => !it.startFile || !it.endFile).map(it => `${it.fromBeat}→${it.toBeat}`);
      if (!pending.length) {
        return send(res, 200, { ok: true, alreadyComplete: true, total: items.length, skipped: items.length - missingImages.length, missingImages });
      }
      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });
      let tracked;
      tracked = queue.submit(jobId, {
        mode: 'frames-batch',
        day: pending[0].fromBeat,
        run: async () => {
          const savedPairs = [];
          for (let i = 0; i < pending.length; i++) {
            if (tracked.stopRequested) break;
            const item = pending[i];
            tracked.progress = {
              total: items.length,
              skipped: items.length - pending.length - missingImages.length,
              completedCount: savedPairs.length,
              currentPair: `${item.fromBeat}→${item.toBeat}`,
              remaining: pending.length - i,
              savedPairs: [...savedPairs],
              missingImages
            };
            await generateFrameVideo({
              prompt: item.prompt,
              outFile: item.outFile,
              model,
              aspect,
              duration,
              startFile: item.startFile,
              endFile: item.endFile,
              flowProject,
              log: m => console.log(`[ink-frames-batch ${episode} ${item.fromBeat}->${item.toBeat}] ${m}`)
            });
            savedPairs.push(item.fromBeat);
            tracked.progress = {
              total: items.length,
              skipped: items.length - pending.length - missingImages.length,
              completedCount: savedPairs.length,
              currentPair: '',
              remaining: pending.length - i - 1,
              savedPairs: [...savedPairs],
              missingImages
            };
          }
          return { savedPairs, stopped: Boolean(tracked.stopRequested) };
        }
      });
      tracked.progress = {
        total: items.length,
        skipped: items.length - pending.length - missingImages.length,
        completedCount: 0,
        currentPair: `${pending[0].fromBeat}→${pending[0].toBeat}`,
        remaining: pending.length,
        savedPairs: [],
        missingImages
      };
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, progress: tracked.progress });
    }
    if (url.pathname === '/api/explainer/upload-youtube' || url.pathname === '/api/explainer/upload-facebook' || url.pathname === '/api/explainer/send-telegram') {
      const project = body.project || 'ink-explainer';
      const episode = typeof body.episode === 'string' && body.episode.trim() ? body.episode.trim() : 'ancient-humans-day';
      if (!PROJECT_ID.test(project) || !PROJECT_ID.test(episode)) throw new Error('Invalid project or episode.');
      const epDir = path.join(ROOT, 'projects', project, 'episodes', episode);
      let fileName = typeof body.fileName === 'string' && /^[a-z0-9._-]+\.(webm|mp4)$/i.test(body.fileName.trim())
        ? body.fileName.trim()
        : 'episode.mp4';
      let filePath = path.join(epDir, fileName);
      if (!fs.existsSync(filePath)) {
        const mp4Alt = fileName.replace(/\.webm$/i, '.mp4');
        const candidates = [mp4Alt, 'episode.mp4', 'episode.webm'];
        if (fs.existsSync(epDir)) {
          const allVids = fs.readdirSync(epDir)
            .filter(f => /\.(mp4|webm)$/i.test(f))
            .sort((a, b) => fs.statSync(path.join(epDir, b)).mtimeMs - fs.statSync(path.join(epDir, a)).mtimeMs);
          candidates.push(...allVids);
        }
        const found = candidates.find(f => fs.existsSync(path.join(epDir, f)));
        if (found) {
          fileName = found;
          filePath = path.join(epDir, found);
        }
      }
      if (!fs.existsSync(filePath)) {
        throw new Error(`Exported video (${fileName}) not found. Export the video first.`);
      }
      if (url.pathname === '/api/explainer/upload-youtube') {
        const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
        if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });
        const tracked = queue.submit(jobId, {
          mode: 'youtube',
          day: 1,
          filePath,
          title: body.title || 'Ink Explainer Episode',
          description: body.description || '',
          visibility: body.visibility || 'unlisted',
          channelUrl: typeof body.channelUrl === 'string' ? body.channelUrl.trim() : '',
          log: m => console.log(`[youtube ${episode}] ${m}`)
        });
        return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, fileName });
      }
      if (url.pathname === '/api/explainer/upload-facebook') {
        const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
        if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });
        const tracked = queue.submit(jobId, {
          mode: 'facebook-direct',
          day: 1,
          filePath,
          caption: typeof body.caption === 'string' ? body.caption : '',
          log: m => console.log(`[facebook ${episode}] ${m}`)
        });
        return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, fileName });
      }
      await uploadToTelegram({
        file: filePath,
        caption: typeof body.caption === 'string' ? body.caption : ''
      });
      return send(res, 200, { ok: true, fileName });
    }
    return send(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

async function handleCsvImagesRoute(req, res, url) {
  try {
    if (url.pathname === '/api/csv-images/list') {
      const folder = url.searchParams.get('folder') || 'default';
      return send(res, 200, { ok: true, ...listCsvImages(ROOT, folder) });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
    const body = await readBody(req);
    const project = 'images-from-csv';
    const flowProject = studioProjectName(project) || 'Images from CSV';
    const effective = effectiveSettings(readSettings(), project);

    if (url.pathname === '/api/csv-images/delete') {
      const result = deleteCsvImage(ROOT, body.folder, body.filename);
      return send(res, 200, { ok: true, ...result });
    }

    if (url.pathname === '/api/csv-images/delete-batch') {
      const filenames = Array.isArray(body.filenames) ? body.filenames : [];
      if (!filenames.length) throw new Error('filenames array is required.');
      let deletedCount = 0;
      for (const fname of filenames) {
        const resDel = deleteCsvImage(ROOT, body.folder, fname);
        if (resDel.deleted) deletedCount++;
      }
      return send(res, 200, { ok: true, deletedCount });
    }

    if (url.pathname === '/api/csv-images/compress-batch') {
      const folder = sanitizeFolderName(body.folder);
      const outDir = csvImagesDir(ROOT, folder);
      const filenames = Array.isArray(body.filenames) ? body.filenames : [];
      if (!filenames.length) throw new Error('filenames array is required.');
      const quality = Number(body.quality) || 85;
      let compressedCount = 0;
      let savedBytes = 0;
      for (const fname of filenames) {
        const safe = sanitizeFileName(fname);
        const full = path.join(outDir, safe);
        if (fs.existsSync(full)) {
          const info = await compressImageToJpeg(full, quality);
          if (info) {
            compressedCount++;
            savedBytes += Math.max(0, info.originalSize - info.compressedSize);
          }
        }
      }
      return send(res, 200, { ok: true, compressedCount, savedBytes });
    }

    if (url.pathname === '/api/csv-images/stop-batch') {
      const job = queue.get(body.id);
      if (!job) return send(res, 404, { ok: false, error: 'Batch job not found.' });
      job.stopRequested = true;
      return send(res, 200, { ok: true, stopping: true });
    }

    if (url.pathname === '/api/csv-images/search-browser') {
      const query = typeof body.query === 'string' ? body.query.trim() : '';
      if (query.length < 2) throw new Error('Search query is required.');
      const folder = sanitizeFolderName(body.folder);
      const filename = sanitizeFileName(body.filename);
      const outDir = csvImagesDir(ROOT, folder);
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, filename);
      const day = Math.max(1, Number(body.day) || 1);
      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });
      const tracked = queue.submit(jobId, {
        mode: 'csv-image-batch',
        day,
        log: m => console.log(`[csv-search ${folder}/${filename}] ${m}`),
        run: () => searchAndSaveImageInBrowser({
          query,
          outFile,
          log: m => console.log(`[csv-search ${folder}/${filename}] ${m}`)
        })
      });
      return send(res, 202, {
        ok: true,
        id: tracked.id,
        status: tracked.status,
        file: path.relative(ROOT, outFile).split(path.sep).join('/')
      });
    }

    if (url.pathname === '/api/csv-images/search-browser-batch') {
      const folder = sanitizeFolderName(body.folder);
      const outDir = csvImagesDir(ROOT, folder);
      fs.mkdirSync(outDir, { recursive: true });
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (!rawItems.length) throw new Error('items array is required.');
      const overwrite = Boolean(body.overwrite);
      const mapped = rawItems.map((it, idx) => {
        const query = typeof it.query === 'string' ? it.query.trim() : '';
        if (query.length < 2) throw new Error(`Row ${it.rowId || idx + 1} search query is too short.`);
        const filename = sanitizeFileName(it.filename);
        const outFile = path.join(outDir, filename);
        return {
          day: Number.isInteger(Number(it.day)) && Number(it.day) > 0 ? Number(it.day) : idx + 1,
          rowId: String(it.rowId || idx + 1),
          filename,
          query,
          outFile
        };
      });
      const pending = overwrite ? mapped : mapped.filter(it => !fs.existsSync(it.outFile));
      if (!pending.length) {
        return send(res, 200, { ok: true, alreadyComplete: true, total: mapped.length, skipped: mapped.length });
      }
      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });

      let tracked;
      const savedFiles = [];
      tracked = queue.submit(jobId, {
        mode: 'csv-image-batch',
        day: pending[0].day,
        log: m => console.log(`[csv-search-batch ${folder}] ${m}`),
        run: () => searchAndSaveImageBatchInBrowser({
          items: pending,
          shouldStop: () => Boolean(tracked?.stopRequested),
          onProgress: p => {
            tracked.progress = {
              ...(tracked.progress || {}),
              total: mapped.length,
              skipped: mapped.length - pending.length,
              savedCount: savedFiles.length,
              inFlight: p.inFlight ?? 0,
              remaining: p.remaining ?? Math.max(0, pending.length - savedFiles.length),
              lastQuery: p.lastQuery || '',
              savedFiles: [...savedFiles]
            };
          },
          onItemSaved: entry => {
            if (entry.filename && !savedFiles.includes(entry.filename)) savedFiles.push(entry.filename);
            tracked.progress = {
              ...(tracked.progress || {}),
              total: mapped.length,
              skipped: mapped.length - pending.length,
              savedCount: savedFiles.length,
              lastSavedFile: entry.filename,
              savedFiles: [...savedFiles]
            };
          },
          log: m => console.log(`[csv-search-batch ${folder}] ${m}`)
        })
      });
      tracked.progress = {
        total: mapped.length,
        skipped: mapped.length - pending.length,
        savedCount: 0,
        inFlight: 0,
        remaining: pending.length,
        savedFiles: []
      };
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, progress: tracked.progress });
    }

    if (url.pathname === '/api/csv-images/generate') {
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      if (prompt.length < 10) throw new Error('Prompt must be at least 10 characters.');
      const folder = sanitizeFolderName(body.folder);
      const filename = sanitizeFileName(body.filename);
      const outDir = csvImagesDir(ROOT, folder);
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, filename);
      const model = typeof body.model === 'string' ? body.model.trim() : effective.image.model;
      const aspect = mapAspectToFlow(body.aspect || effective.image.aspect);
      const day = Math.max(1, Number(body.day) || 1);
      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });
      const tracked = queue.submit(jobId, {
        mode: 'csv-image-batch',
        day,
        log: m => console.log(`[csv-img ${folder}/${filename}] ${m}`),
        run: async () => {
          const resImg = await generateImage({
            prompt,
            outFile,
            model,
            aspect,
            flowProject,
            project,
            log: m => console.log(`[csv-img ${folder}/${filename}] ${m}`)
          });
          await compressImageToJpeg(resImg.file || outFile, 85).catch(err => {
            console.warn(`[csv-img] JPEG compression skipped for ${filename}: ${err.message}`);
          });
          return resImg;
        }
      });
      return send(res, 202, {
        ok: true,
        id: tracked.id,
        status: tracked.status,
        file: path.relative(ROOT, outFile).split(path.sep).join('/')
      });
    }

    if (url.pathname === '/api/csv-images/generate-batch') {
      const folder = sanitizeFolderName(body.folder);
      const outDir = csvImagesDir(ROOT, folder);
      fs.mkdirSync(outDir, { recursive: true });
      const model = typeof body.model === 'string' ? body.model.trim() : effective.image.model;
      const concurrency = Math.max(1, Math.min(12, Number(body.concurrency) || 10));
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (!rawItems.length) throw new Error('items array is required.');
      const overwrite = Boolean(body.overwrite);
      const mapped = rawItems.map((it, idx) => {
        const prompt = typeof it.prompt === 'string' ? it.prompt.trim() : '';
        if (prompt.length < 10) throw new Error(`Row ${it.rowId || idx + 1} prompt is too short.`);
        const filename = sanitizeFileName(it.filename);
        const outFile = path.join(outDir, filename);
        const aspect = body.aspectOverride ? mapAspectToFlow(body.aspectOverride) : mapAspectToFlow(it.aspect);
        return {
          day: Number.isInteger(Number(it.day)) && Number(it.day) > 0 ? Number(it.day) : idx + 1,
          rowId: String(it.rowId || idx + 1),
          filename,
          prompt,
          outFile,
          aspect
        };
      });
      const pending = overwrite ? mapped : mapped.filter(it => !fs.existsSync(it.outFile));
      if (!pending.length) {
        return send(res, 200, { ok: true, alreadyComplete: true, total: mapped.length, skipped: mapped.length });
      }
      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });

      let tracked;
      const savedFiles = [];
      tracked = queue.submit(jobId, {
        mode: 'csv-image-batch',
        day: pending[0].day,
        log: m => console.log(`[csv-batch ${folder}] ${m}`),
        run: async () => {
          const groups = new Map();
          for (const item of pending) {
            if (!groups.has(item.aspect)) groups.set(item.aspect, []);
            groups.get(item.aspect).push(item);
          }
          const compressionTasks = [];
          for (const [aspect, groupItems] of groups.entries()) {
            if (tracked?.stopRequested) break;
            await generateImageBatch({
              items: groupItems,
              model,
              aspect,
              flowProject,
              concurrency,
              shouldStop: () => Boolean(tracked?.stopRequested),
              onProgress: p => {
                tracked.progress = {
                  ...(tracked.progress || {}),
                  total: mapped.length,
                  skipped: mapped.length - pending.length,
                  savedCount: savedFiles.length,
                  inFlight: p.inFlight ?? 0,
                  remaining: Math.max(0, pending.length - savedFiles.length),
                  savedFiles: [...savedFiles]
                };
              },
              onItemSaved: entry => {
                compressionTasks.push(
                  compressImageToJpeg(entry.file || entry.outFile, 85).catch(err => {
                    console.warn(`[csv-batch] JPEG compression skipped for ${entry.filename}: ${err.message}`);
                  })
                );
                if (entry.filename && !savedFiles.includes(entry.filename)) savedFiles.push(entry.filename);
                tracked.progress = {
                  ...(tracked.progress || {}),
                  total: mapped.length,
                  skipped: mapped.length - pending.length,
                  savedCount: savedFiles.length,
                  lastSavedFile: entry.filename,
                  savedFiles: [...savedFiles]
                };
              },
              log: m => console.log(`[csv-batch ${folder} ${aspect}] ${m}`)
            });
          }
          await Promise.all(compressionTasks);
          return { saved: savedFiles, file: pending[0].outFile };
        }
      });
      tracked.progress = {
        total: mapped.length,
        skipped: mapped.length - pending.length,
        savedCount: 0,
        inFlight: 0,
        remaining: pending.length,
        savedFiles: []
      };
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, progress: tracked.progress });
    }

    return send(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

async function handleLoksewaRoute(req, res, url) {
  try {
    if (url.pathname === '/api/loksewa/state') {
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
      const setId = sanitizeSetId(url.searchParams.get('setId') || 'nepali-awards');
      return send(res, 200, {
        ok: true,
        setId,
        images: listLoksewaImages(ROOT, setId),
        videos: listLoksewaVideos(ROOT)
      });
    }

    // ---- Gorkhapatra Online & Datewise Question Manager ----
    if (url.pathname === '/api/loksewa/gorkhapatra/dates') {
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
      const includeOnline = url.searchParams.get('online') === '1';
      const baseUrl = url.searchParams.get('baseUrl') || DEFAULT_GORKHAPATRA_BASE_URL;
      const usedMap = readUsedMap(ROOT);
      if (includeOnline) {
        const index = await fetchOnlineGorkhapatraIndex(ROOT, baseUrl);
        return send(res, 200, { ok: true, ...index, usedMap });
      }
      const dates = listSavedGorkhapatraDates(ROOT);
      return send(res, 200, {
        ok: true,
        baseUrl: DEFAULT_GORKHAPATRA_BASE_URL,
        dates,
        totalSaved: dates.length,
        usedMap
      });
    }

    if (url.pathname === '/api/loksewa/gorkhapatra/date') {
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
      const dateStr = url.searchParams.get('date') || '';
      const record = readSavedGorkhapatraDate(ROOT, dateStr);
      if (!record) {
        return send(res, 404, { ok: false, error: `Date ${dateStr} is not saved locally yet.` });
      }
      return send(res, 200, { ok: true, record, usedMap: readUsedMap(ROOT) });
    }

    if (url.pathname === '/api/loksewa/gorkhapatra/search') {
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
      const q = url.searchParams.get('q') || '';
      const limit = Math.max(1, Math.min(300, Number(url.searchParams.get('limit')) || 150));
      const questions = searchSavedGorkhapatraQuestions(ROOT, q, limit);
      return send(res, 200, { ok: true, query: q, count: questions.length, questions, usedMap: readUsedMap(ROOT) });
    }

    if (url.pathname === '/api/loksewa/tables') {
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
      const tables = listSavedLoksewaTables(ROOT);
      return send(res, 200, { ok: true, tables });
    }

    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
    const maxBytes = url.pathname === '/api/loksewa/upload-image' ? 15e6 : 2e6;
    const body = await readBody(req, maxBytes);

    if (url.pathname === '/api/loksewa/gorkhapatra/download') {
      const dates = Array.isArray(body.dates) ? body.dates : (body.date ? [body.date] : []);
      const result = await downloadGorkhapatraDates(ROOT, {
        baseUrl: body.baseUrl || DEFAULT_GORKHAPATRA_BASE_URL,
        dates,
        overwrite: Boolean(body.overwrite)
      });
      return send(res, 200, { ok: true, ...result, usedMap: readUsedMap(ROOT) });
    }

    if (url.pathname === '/api/loksewa/gorkhapatra/sync-pool') {
      const result = await syncGorkhapatraQuestionPool(ROOT, {
        baseUrl: body.baseUrl || DEFAULT_GORKHAPATRA_BASE_URL,
        overwrite: Boolean(body.overwrite)
      });
      return send(res, 200, { ok: true, ...result, usedMap: readUsedMap(ROOT) });
    }

    if (url.pathname === '/api/loksewa/gorkhapatra/delete-date') {
      const result = deleteSavedGorkhapatraDate(ROOT, body.date);
      return send(res, 200, { ok: true, ...result, savedDates: listSavedGorkhapatraDates(ROOT) });
    }

    if (url.pathname === '/api/loksewa/gorkhapatra/mark-used') {
      const usedMap = markGorkhapatraUsed(ROOT, body.uids || [], body.setName || '', Boolean(body.unmark));
      return send(res, 200, { ok: true, usedMap });
    }

    if (url.pathname === '/api/loksewa/gorkhapatra/enrich-mcq') {
      const qaList = Array.isArray(body.questions) ? body.questions : [];
      const provider = String(body.provider || 'gemini-api').trim().toLowerCase();
      if (provider === 'claude') {
        const prompt = buildGorkhapatraEnrichPrompt(qaList);
        const claudeRes = await queue.enqueue({
          mode: 'claude',
          prompt,
          log: m => console.log(`[gorkhapatra-claude-enrich] ${m}`)
        });
        const enriched = normalizeEnrichedGorkhapatraQuestions(claudeRes?.text || '', qaList);
        return send(res, 200, { ok: true, provider: 'claude', ...enriched });
      }
      if (provider === 'gemini-browser') {
        const prompt = buildGorkhapatraEnrichPrompt(qaList);
        const gemRes = await queue.enqueue({
          mode: 'gemini-browser',
          prompt,
          log: m => console.log(`[gorkhapatra-gemini-browser-enrich] ${m}`)
        });
        const enriched = normalizeEnrichedGorkhapatraQuestions(gemRes?.text || '', qaList);
        return send(res, 200, { ok: true, provider: 'gemini-browser', ...enriched });
      }
      const enriched = await enrichGorkhapatraQuestionsWithGemini(qaList);
      return send(res, 200, { ok: true, provider: 'gemini-api', ...enriched });
    }

    if (url.pathname === '/api/loksewa/tabularize') {
      const items = Array.isArray(body.items) ? body.items : (Array.isArray(body.questions) ? body.questions : []);
      const title = String(body.title || '').trim();
      const focusHint = String(body.focusHint || '').trim();
      const userDemand = String(body.userDemand || '').trim();
      const provider = String(body.provider || 'gemini-api').trim().toLowerCase();
      if (provider === 'claude') {
        const prompt = buildTabularizePrompt({ items, title, focusHint, userDemand });
        const claudeRes = await queue.enqueue({
          mode: 'claude',
          prompt,
          log: m => console.log(`[loksewa-claude-tabularize] ${m}`)
        });
        const table = normalizeTabularizeResponse(claudeRes?.text || '', items, title);
        return send(res, 200, { ok: true, provider: 'claude', ...table });
      }
      if (provider === 'gemini-browser') {
        const prompt = buildTabularizePrompt({ items, title, focusHint, userDemand });
        const gemRes = await queue.enqueue({
          mode: 'gemini-browser',
          prompt,
          log: m => console.log(`[loksewa-gemini-browser-tabularize] ${m}`)
        });
        const table = normalizeTabularizeResponse(gemRes?.text || '', items, title);
        return send(res, 200, { ok: true, provider: 'gemini-browser', ...table });
      }
      const table = await tabularizeQuestionsWithGemini({ items, title, focusHint, userDemand });
      return send(res, 200, { ok: true, provider: 'gemini-api', ...table });
    }

    if (url.pathname === '/api/loksewa/tables/save') {
      const saved = saveLoksewaTable(ROOT, body || {});
      return send(res, 200, { ok: true, ...saved });
    }

    if (url.pathname === '/api/loksewa/tables/delete') {
      const result = deleteLoksewaTable(ROOT, body?.id);
      return send(res, 200, { ok: true, ...result });
    }

    if (url.pathname === '/api/loksewa/upload-image') {
      const saved = saveUploadedLoksewaImage(ROOT, body.setId, body.filename, body.dataUrl);
      return send(res, 200, { ok: true, image: saved });
    }

    if (url.pathname === '/api/loksewa/archive-suggest-queries') {
      const queries = await suggestRealImageQueries({
        title: body.title,
        slides: body.slides
      });
      return send(res, 200, { ok: true, queries });
    }

    if (url.pathname === '/api/loksewa/archive-search') {
      const result = await searchPublicArchiveImages(body.query, {
        fallbackQuery: body.fallbackQuery || '',
        limit: Math.max(1, Math.min(20, Number(body.limit) || 12))
      });
      return send(res, 200, { ok: true, ...result });
    }

    if (url.pathname === '/api/loksewa/save-image-url') {
      const saved = await downloadAndSaveLoksewaImageUrl(ROOT, body.setId, body.filename, body.imageUrl);
      return send(res, 200, { ok: true, image: saved });
    }

    if (url.pathname === '/api/loksewa/google-search-image') {
      const safeSet = sanitizeSetId(body.setId);
      const safeFile = sanitizeImageFile(body.filename);
      const query = String(body.query || '').trim();
      if (!query) throw new Error('A search query is required for Google Images.');
      const outDir = loksewaImagesDir(ROOT, safeSet);
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, safeFile);

      const tracked = startTrackedJob({
        project: 'loksewa-sheet',
        day: Number(body.day) || 1,
        mode: 'loksewa-image',
        label: `Google Images: ${query}`,
        outFile,
        run: () => searchAndSaveImageInBrowser({
          query,
          outFile,
          log: m => console.log(`[loksewa-gimg ${safeSet}/${safeFile}] ${m}`)
        })
      });
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, filename: safeFile });
    }

    if (url.pathname === '/api/loksewa/google-search-batch') {
      const safeSet = sanitizeSetId(body.setId);
      const overwrite = Boolean(body.overwrite);
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (!rawItems.length) throw new Error('At least one slide item is required.');
      const outDir = loksewaImagesDir(ROOT, safeSet);
      fs.mkdirSync(outDir, { recursive: true });

      const pending = [];
      for (let i = 0; i < rawItems.length; i += 1) {
        const it = rawItems[i];
        const safeFile = sanitizeImageFile(it?.filename || `slide_${String(i + 1).padStart(2, '0')}.jpg`);
        const query = String(it?.query || '').trim();
        if (!query) continue;
        const outFile = path.join(outDir, safeFile);
        if (!overwrite && fs.existsSync(outFile)) continue;
        if (overwrite && fs.existsSync(outFile)) {
          try { fs.unlinkSync(outFile); } catch {}
        }
        pending.push({ filename: safeFile, query, outFile });
      }

      if (!pending.length) {
        return send(res, 200, { ok: true, alreadyComplete: true, total: rawItems.length });
      }

      let tracked = null;
      tracked = startTrackedJob({
        project: 'loksewa-sheet',
        day: 1,
        mode: 'loksewa-image-batch',
        label: `Google Images batch (${pending.length} slides)`,
        total: pending.length,
        run: () => searchAndSaveImageBatchInBrowser({
          items: pending,
          shouldStop: () => Boolean(tracked?.stopRequested),
          onProgress: p => {
            if (!tracked) return;
            tracked.progress = p;
            tracked.completed = p.savedCount || 0;
          },
          log: m => console.log(`[loksewa-gimg-batch ${safeSet}] ${m}`)
        })
      });
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, total: pending.length });
    }

    if (url.pathname === '/api/loksewa/delete-image') {
      const result = deleteLoksewaImage(ROOT, body.setId, body.filename);
      return send(res, 200, { ok: true, ...result });
    }

    if (url.pathname === '/api/loksewa/delete-video') {
      const result = deleteLoksewaVideo(ROOT, body.filename);
      return send(res, 200, { ok: true, ...result });
    }

    if (url.pathname === '/api/loksewa/delete-all-videos') {
      const result = deleteAllLoksewaVideos(ROOT);
      return send(res, 200, { ok: true, ...result });
    }

    if (url.pathname === '/api/loksewa/send-telegram') {
      const base = path.basename(String(body.filename || '').trim());
      if (!base || !/\.mp4$/i.test(base) || base.includes('..')) {
        throw new Error('A valid .mp4 filename is required.');
      }
      const fullPath = path.join(loksewaVideosDir(ROOT), base);
      if (!fs.existsSync(fullPath)) {
        throw new Error(`Saved video not found: ${base}`);
      }
      const caption = typeof body.caption === 'string' ? body.caption.trim() : '';
      // Also persist any edited caption back to the sidecar file
      if (caption) {
        try { fs.writeFileSync(`${fullPath}.caption.txt`, caption, 'utf8'); } catch {}
      }
      await uploadToTelegram({ file: fullPath, caption });
      return send(res, 200, { ok: true, filename: base });
    }

    if (url.pathname === '/api/loksewa/gemini-generate') {
      const generated = await generateLoksewaQuestionsWithGemini({
        topic: body.topic,
        language: body.language,
        count: body.count,
        difficulty: body.difficulty,
        includeRelated: Boolean(body.includeRelated)
      });
      return send(res, 200, { ok: true, provider: 'gemini-api', ...generated });
    }

    if (url.pathname === '/api/loksewa/claude-generate') {
      const prompt = buildLoksewaGeneratePrompt({
        topic: body.topic,
        language: body.language,
        count: body.count,
        difficulty: body.difficulty,
        includeRelated: Boolean(body.includeRelated)
      });
      const claudeRes = await queue.enqueue({
        mode: 'claude',
        prompt,
        log: m => console.log(`[loksewa-claude-gen] ${m}`)
      });
      const generated = normalizeGeneratedLoksewaQuestions(claudeRes?.text || '', {
        topic: body.topic,
        language: body.language,
        count: body.count
      });
      return send(res, 200, { ok: true, provider: 'claude-browser', account: claudeRes?.account || '', ...generated });
    }

    if (url.pathname === '/api/loksewa/gemini-browser-generate') {
      const prompt = buildLoksewaGeneratePrompt({
        topic: body.topic,
        language: body.language,
        count: body.count,
        difficulty: body.difficulty,
        includeRelated: Boolean(body.includeRelated)
      });
      const gemRes = await queue.enqueue({
        mode: 'gemini-browser',
        prompt,
        log: m => console.log(`[loksewa-gemini-browser-gen] ${m}`)
      });
      const generated = normalizeGeneratedLoksewaQuestions(gemRes?.text || '', {
        topic: body.topic,
        language: body.language,
        count: body.count
      });
      return send(res, 200, { ok: true, provider: 'gemini-browser', account: gemRes?.account || '', ...generated });
    }

    if (url.pathname === '/api/loksewa/verify-claude') {
      const rawQuestions = Array.isArray(body.questions) ? body.questions : [];
      const prompt = buildClaudeVerifyPrompt(rawQuestions);
      const claudeRes = await queue.enqueue({
        mode: 'claude',
        prompt,
        log: m => console.log(`[loksewa-claude] ${m}`)
      });
      const parsed = parseClaudeVerifyResponse(claudeRes?.text || '', rawQuestions);
      return send(res, 200, {
        ok: true,
        provider: 'Claude',
        account: claudeRes?.account || '',
        ...parsed
      });
    }

    if (url.pathname === '/api/loksewa/verify-gemini-browser') {
      const rawQuestions = Array.isArray(body.questions) ? body.questions : [];
      const prompt = buildClaudeVerifyPrompt(rawQuestions);
      const gemRes = await queue.enqueue({
        mode: 'gemini-browser',
        prompt,
        log: m => console.log(`[loksewa-gemini-verify] ${m}`)
      });
      const parsed = parseClaudeVerifyResponse(gemRes?.text || '', rawQuestions);
      return send(res, 200, {
        ok: true,
        provider: 'Gemini (Browser)',
        account: gemRes?.account || '',
        ...parsed
      });
    }

    if (url.pathname === '/api/loksewa/resolve-endpoint') {
      const endpointPath = body.endpointPath || (body.endpointMode === 'kinetic' ? '/texttovideo-loksewa-kinetic' : '/texttovideo-loksewa');
      const endpoint = resolveLoksewaEndpoint(body.spaceUrl, endpointPath);
      return send(res, 200, { ok: true, endpoint });
    }

    if (url.pathname === '/api/loksewa/fetch-manifest') {
      const result = await fetchLoksewaManifest(body.spaceUrl, body.bearerToken);
      return send(res, 200, result);
    }

    if (url.pathname === '/api/loksewa/send-to-server') {
      const result = await sendLoksewaToServer(ROOT, body);
      return send(res, 200, result);
    }

    if (url.pathname === '/api/loksewa/kinetic-claude-generate') {
      const prompt = buildKineticScriptPrompt({ topic: body.topic, language: body.language, count: body.count });
      const claudeRes = await queue.enqueue({
        mode: 'claude',
        prompt,
        log: m => console.log(`[kinetic-claude-gen] ${m}`)
      });
      const script = normalizeGeneratedKineticScript(claudeRes?.text || '', {
        topic: body.topic,
        language: body.language,
        count: body.count
      });
      return send(res, 200, { ok: true, provider: 'Claude', ...script });
    }

    if (url.pathname === '/api/loksewa/kinetic-gemini-browser-generate') {
      const prompt = buildKineticScriptPrompt({ topic: body.topic, language: body.language, count: body.count });
      const gemRes = await queue.enqueue({
        mode: 'gemini-browser',
        prompt,
        log: m => console.log(`[kinetic-gemini-browser-gen] ${m}`)
      });
      const script = normalizeGeneratedKineticScript(gemRes?.text || '', {
        topic: body.topic,
        language: body.language,
        count: body.count
      });
      return send(res, 200, { ok: true, provider: 'Gemini (Browser)', ...script });
    }

    if (url.pathname === '/api/loksewa/kinetic-gemini-generate') {
      const script = await generateKineticScriptWithGemini({
        topic: body.topic,
        language: body.language,
        count: body.count
      });
      return send(res, 200, { ok: true, provider: 'Gemini API', ...script });
    }

    if (url.pathname === '/api/loksewa/send-kinetic') {
      const result = await sendKineticToServer(ROOT, body);
      return send(res, 200, result);
    }

    if (url.pathname === '/api/loksewa/stop-batch') {
      const jobId = typeof body.jobId === 'string' ? body.jobId.trim() : '';
      const job = jobId ? queue.get(jobId) : null;
      if (!job) return send(res, 404, { ok: false, error: 'Job not found.' });
      job.stopRequested = true;
      return send(res, 200, { ok: true, id: jobId, stopping: true });
    }

    const project = 'loksewa-sheet';
    const settings = readSettings();
    const effective = effectiveSettings(settings, project);
    const setId = sanitizeSetId(body.setId || 'nepali-awards');
    const flowProject = `Loksewa Sheet - ${setId}`;

    if (url.pathname === '/api/loksewa/generate-image') {
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      if (prompt.length < 10) throw new Error('Image prompt must be at least 10 characters.');
      const filename = sanitizeImageFile(body.filename || 'q01.jpg');
      const outDir = loksewaImagesDir(ROOT, setId);
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, filename);
      const model = typeof body.model === 'string' ? body.model.trim() : effective.image.model;
      const aspect = mapAspectToFlow(body.aspect || '16:9');
      const day = Math.max(1, Number(body.day) || 1);
      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });
      const tracked = queue.submit(jobId, {
        mode: 'loksewa-image',
        day,
        log: m => console.log(`[loksewa-img ${setId}/${filename}] ${m}`),
        run: async () => {
          const resImg = await generateImage({
            prompt,
            outFile,
            model,
            aspect,
            flowProject,
            project,
            log: m => console.log(`[loksewa-img ${setId}/${filename}] ${m}`)
          });
          await compressImageToJpeg(resImg.file || outFile, 85).catch(err => {
            console.warn(`[loksewa-img] JPEG compression skipped for ${filename}: ${err.message}`);
          });
          return resImg;
        }
      });
      return send(res, 202, {
        ok: true,
        id: tracked.id,
        status: tracked.status,
        file: path.relative(ROOT, outFile).split(path.sep).join('/')
      });
    }

    if (url.pathname === '/api/loksewa/generate-batch') {
      const outDir = loksewaImagesDir(ROOT, setId);
      fs.mkdirSync(outDir, { recursive: true });
      const model = typeof body.model === 'string' ? body.model.trim() : effective.image.model;
      const aspect = mapAspectToFlow(body.aspect || '16:9');
      const concurrency = Math.max(1, Math.min(8, Number(body.concurrency) || 4));
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (!rawItems.length) throw new Error('items array is required.');
      const overwrite = Boolean(body.overwrite);
      const mapped = rawItems.map((it, idx) => {
        const prompt = typeof it.prompt === 'string' ? it.prompt.trim() : '';
        if (prompt.length < 10) throw new Error(`Question ${idx + 1} image prompt is too short.`);
        const filename = sanitizeImageFile(it.filename || `q${String(idx + 1).padStart(2, '0')}.jpg`);
        const outFile = path.join(outDir, filename);
        return {
          day: idx + 1,
          rowId: String(it.rowId || idx + 1),
          filename,
          prompt,
          outFile,
          aspect
        };
      });
      const pending = overwrite ? mapped : mapped.filter(it => !fs.existsSync(it.outFile));
      if (!pending.length) {
        return send(res, 200, { ok: true, alreadyComplete: true, total: mapped.length, skipped: mapped.length });
      }
      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });

      let tracked;
      const savedFiles = [];
      tracked = queue.submit(jobId, {
        mode: 'loksewa-image-batch',
        day: 1,
        log: m => console.log(`[loksewa-batch ${setId}] ${m}`),
        run: async () => {
          const compressionTasks = [];
          await generateImageBatch({
            items: pending,
            model,
            aspect,
            flowProject,
            concurrency,
            shouldStop: () => Boolean(tracked?.stopRequested),
            onProgress: p => {
              tracked.progress = {
                ...(tracked.progress || {}),
                total: mapped.length,
                skipped: mapped.length - pending.length,
                savedCount: savedFiles.length,
                inFlight: p.inFlight ?? 0,
                remaining: Math.max(0, pending.length - savedFiles.length),
                savedFiles: [...savedFiles]
              };
            },
            onItemSaved: entry => {
              compressionTasks.push(
                compressImageToJpeg(entry.file || entry.outFile, 85).catch(err => {
                  console.warn(`[loksewa-batch] JPEG compression skipped for ${entry.filename}: ${err.message}`);
                })
              );
              if (entry.filename && !savedFiles.includes(entry.filename)) savedFiles.push(entry.filename);
              tracked.progress = {
                ...(tracked.progress || {}),
                total: mapped.length,
                skipped: mapped.length - pending.length,
                savedCount: savedFiles.length,
                lastSavedFile: entry.filename,
                savedFiles: [...savedFiles]
              };
            },
            log: m => console.log(`[loksewa-batch ${setId}] ${m}`)
          });
          await Promise.all(compressionTasks);
          return { saved: savedFiles, file: pending[0].outFile };
        }
      });
      tracked.progress = {
        total: mapped.length,
        skipped: mapped.length - pending.length,
        savedCount: 0,
        inFlight: 0,
        remaining: pending.length,
        savedFiles: []
      };
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, progress: tracked.progress });
    }

    return send(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

async function handlePurpleStickRoute(req, res, url) {
  try {
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
    const body = await readBody(req, 2e6);

    if (url.pathname === '/api/purplestick/generate-concepts') {
      const provider = ['claude', 'gemini-browser', 'gemini-api'].includes(body.provider) ? body.provider : 'gemini-api';
      const language = typeof body.language === 'string' && body.language.trim() ? body.language.trim().toLowerCase() : 'en';
      const prompt = buildPurpleStickConceptPrompt({
        theme: body.theme || '',
        category: body.category || 'all',
        language,
        seriesMode: body.seriesMode === 'ongoing' ? 'ongoing' : 'standalone',
        seriesTitle: body.seriesTitle || '',
        count: body.count || 3,
        existingTitles: Array.isArray(body.existingTitles) ? body.existingTitles : [],
        previousBeats: Array.isArray(body.previousBeats) ? body.previousBeats : []
      });
      let rawText = '';
      let account = '';
      if (provider === 'claude') {
        const out = await queue.enqueue({
          mode: 'claude',
          prompt,
          log: m => console.log(`[purplestick-claude] ${m}`)
        });
        rawText = out?.text || '';
        account = out?.account || '';
      } else if (provider === 'gemini-browser') {
        const out = await queue.enqueue({
          mode: 'gemini-browser',
          prompt,
          log: m => console.log(`[purplestick-gemini-browser] ${m}`)
        });
        rawText = out?.text || '';
        account = out?.account || '';
      } else {
        rawText = await callGeminiText(prompt);
      }
      const concepts = parsePurpleStickConcepts(rawText, { fallbackCategory: body.category || 'couple', language });
      return send(res, 200, { ok: true, provider, account, language, concepts });
    }

    return send(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

function buildCringyClipsStoryboardPrompt({ country, count, theme, backdrop }) {
  const n = Math.max(1, Math.min(12, Number(count) || 5));
  return [
    `Generate ${n} distinct, stylish, platform-safe 9:16 vertical studio fashion lookbook video storyboard clips for a fashion channel.`,
    `Target country / model diversity: ${country || 'Mix of countries (North Indian, Nepali, Korean, Brazilian, Italian, French, Thai, Turkish)'}.`,
    `Fashion vibe / theme: ${theme || 'Bold, glamorous, figure-flattering fashion lookbook outfits (crop tops, off-shoulder bodycon, slit dresses, Indo-Western co-ords, resort wear) that remain tasteful and fully compliant with YouTube/TikTok/Google Flow content policies.'}`,
    `Studio lighting & backdrop rule: ${backdrop || 'bright soft even studio lighting against a solid matte olive-green wall and beige tiled floor. Complete silence. No music, no speech, no footsteps, no ambient audio.'}`,
    `Each clip MUST vary the dress/outfit, hairstyle, shoes, and jewellery (including removing jewellery on some looks for minimal styling).`,
    `Return ONLY a valid JSON array (no markdown fences, no commentary) of ${n} objects with these exact string fields:`,
    `[`,
    `  {`,
    `    "title": "Short catchy look name",`,
    `    "country": "e.g. North Indian / Korean / Brazilian / Nepali / Italian",`,
    `    "look": "A young <Country> woman with <complexion & natural styling>",`,
    `    "dress": "Detailed outfit description (top, bottoms or dress, fabric, color, cut)",`,
    `    "hair": "Hairstyle description",`,
    `    "shoes": "Footwear description",`,
    `    "jewellery": "Jewellery description or empty string for no jewellery",`,
    `    "set": "bright soft even studio lighting against a solid matte olive-green wall and beige tiled floor",`,
    `    "pose": "walks in from the left, pauses centered with one hand on her hip, smiles warmly, then turns smoothly 180 degrees",`,
    `    "audio": "Complete silence. No music, no speech, no footsteps, no ambient audio.",`,
    `    "tags": ["StyleTag1", "StyleTag2"]`,
    `  }`,
    `]`
  ].join('\n');
}

function parseCringyClipsStoryboard(rawText) {
  const text = String(rawText || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  const start = candidate.indexOf('[');
  const end = candidate.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('AI response did not contain a JSON array of clips.');
  }
  const parsed = JSON.parse(candidate.slice(start, end + 1));
  if (!Array.isArray(parsed)) throw new Error('Expected a JSON array of clips.');
  return parsed.filter(c => c && typeof c === 'object').map((c, idx) => ({
    title: String(c.title || `Studio Look #${idx + 1}`).trim(),
    country: String(c.country || 'Global').trim(),
    look: String(c.look || `A young ${c.country || 'North Indian'} woman`).trim(),
    dress: String(c.dress || c.outfit || '').trim(),
    hair: String(c.hair || c.hairstyle || '').trim(),
    shoes: String(c.shoes || c.footwear || '').trim(),
    jewellery: String(c.jewellery ?? c.jewelry ?? '').trim(),
    set: String(c.set || 'bright soft even studio lighting against a solid matte olive-green wall and beige tiled floor').trim(),
    pose: String(c.pose || 'walks in from the left, pauses centered with one hand on her hip, smiles warmly, then turns smoothly 180 degrees').trim(),
    audio: String(c.audio || 'Complete silence. No music, no speech, no footsteps, no ambient audio.').trim(),
    tags: Array.isArray(c.tags) ? c.tags.map(t => String(t).trim()).filter(Boolean).slice(0, 3) : ['AI Lookbook']
  })).filter(c => c.dress || c.look);
}

function cringyVideosDir() {
  return path.join(ROOT, 'projects', 'cringy-clips', 'videos');
}
function cringyTakesDir() {
  return path.join(cringyVideosDir(), 'takes');
}
function archiveCringyClipTake(day) {
  const num = Number(day);
  if (!Number.isInteger(num) || num < 1 || num > 365) return null;
  const pad = String(num).padStart(2, '0');
  const activeFile = path.join(cringyVideosDir(), `day-${pad}.mp4`);
  if (!fs.existsSync(activeFile)) return null;
  const takesDir = cringyTakesDir();
  fs.mkdirSync(takesDir, { recursive: true });
  const prefix = `day-${pad}-take-`;
  let maxN = 0;
  for (const f of fs.readdirSync(takesDir)) {
    const m = f.match(new RegExp(`^day-${pad}-take-(\\d+)\\.mp4$`, 'i'));
    if (m) maxN = Math.max(maxN, Number(m[1]));
  }
  const nextName = `${prefix}${maxN + 1}.mp4`;
  const dest = path.join(takesDir, nextName);
  fs.renameSync(activeFile, dest);
  return { name: nextName, file: dest };
}
function listCringyVideos() {
  const vDir = cringyVideosDir();
  const tDir = cringyTakesDir();
  const byDay = {};
  if (fs.existsSync(vDir)) {
    for (const f of fs.readdirSync(vDir)) {
      const m = f.match(/^day-(\d+)\.mp4$/i);
      if (!m) continue;
      const day = Number(m[1]);
      const st = fs.statSync(path.join(vDir, f));
      byDay[day] = byDay[day] || { active: null, takes: [] };
      byDay[day].active = {
        name: f,
        url: `/projects/cringy-clips/videos/${f}?t=${Math.round(st.mtimeMs)}`,
        mtimeMs: Math.round(st.mtimeMs),
        size: st.size
      };
    }
  }
  if (fs.existsSync(tDir)) {
    for (const f of fs.readdirSync(tDir)) {
      const m = f.match(/^day-(\d+)-take-(\d+)\.mp4$/i);
      if (!m) continue;
      const day = Number(m[1]);
      const takeNum = Number(m[2]);
      const st = fs.statSync(path.join(tDir, f));
      byDay[day] = byDay[day] || { active: null, takes: [] };
      byDay[day].takes.push({
        name: f,
        takeNum,
        url: `/projects/cringy-clips/videos/takes/${f}?t=${Math.round(st.mtimeMs)}`,
        mtimeMs: Math.round(st.mtimeMs),
        size: st.size
      });
    }
  }
  for (const entry of Object.values(byDay)) {
    entry.takes.sort((a, b) => b.takeNum - a.takeNum);
  }
  return byDay;
}

async function handleCringyClipsRoute(req, res, url) {
  try {
    if (url.pathname === '/api/cringy-clips/videos' && req.method === 'GET') {
      return send(res, 200, { ok: true, videos: listCringyVideos() });
    }

    if (url.pathname === '/api/cringy-clips/characters' && req.method === 'GET') {
      const stored = loadWorkspaceCharacters(ROOT, 'cringy-clips');
      const characters = Object.values(stored).map(c => {
        const fileName = c.imageFile ? path.basename(c.imageFile) : '';
        return {
          code: c.code,
          name: c.name,
          refPrompt: c.refPrompt || '',
          updatedAt: c.updatedAt || '',
          url: fileName ? `/projects/cringy-clips/characters/${fileName}?t=${Date.now()}` : ''
        };
      });
      return send(res, 200, { ok: true, characters });
    }

    if (url.pathname === '/api/cringy-clips/upload-character' && req.method === 'POST') {
      const rawName = String(url.searchParams.get('name') || '').trim();
      const rawCode = String(url.searchParams.get('code') || rawName || '').trim();
      const refPrompt = String(url.searchParams.get('refPrompt') || '').trim();
      if (!rawCode) throw new Error('Model name or code is required.');
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      const ext = ct.includes('jpeg') || ct.includes('jpg') ? '.jpg' : ct.includes('webp') ? '.webp' : '.png';
      const chunks = [];
      let total = 0;
      await new Promise((resolve, reject) => {
        req.on('data', c => {
          total += c.length;
          if (total > 25 * 1024 * 1024) { reject(new Error('Image too large (max 25MB).')); return; }
          chunks.push(c);
        });
        req.on('end', resolve);
        req.on('error', reject);
      });
      const buf = Buffer.concat(chunks);
      if (!buf.length) throw new Error('Image file is empty.');
      const saved = saveWorkspaceCharacter(ROOT, 'cringy-clips', {
        code: rawCode,
        name: rawName || rawCode,
        refPrompt,
        imageBuffer: buf,
        ext
      });
      const fileName = saved.imageFile ? path.basename(saved.imageFile) : '';
      return send(res, 200, {
        ok: true,
        character: {
          code: saved.code,
          name: saved.name,
          refPrompt: saved.refPrompt || '',
          url: fileName ? `/projects/cringy-clips/characters/${fileName}?t=${Date.now()}` : ''
        }
      });
    }

    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
    const body = await readBody(req, 2e6);

    if (url.pathname === '/api/cringy-clips/delete-video') {
      const day = Number(body.day);
      if (!Number.isInteger(day) || day < 1 || day > 365) throw new Error('Invalid day.');
      const pad = String(day).padStart(2, '0');
      if (body.take) {
        const safeTake = path.basename(String(body.take));
        if (!new RegExp(`^day-${pad}-take-\\d+\\.mp4$`, 'i').test(safeTake)) throw new Error('Invalid take filename.');
        const target = path.join(cringyTakesDir(), safeTake);
        if (fs.existsSync(target)) fs.unlinkSync(target);
        return send(res, 200, { ok: true, deleted: safeTake, videos: listCringyVideos() });
      }
      const activeFile = path.join(cringyVideosDir(), `day-${pad}.mp4`);
      if (fs.existsSync(activeFile)) fs.unlinkSync(activeFile);
      return send(res, 200, { ok: true, deleted: `day-${pad}.mp4`, videos: listCringyVideos() });
    }

    if (url.pathname === '/api/cringy-clips/select-take') {
      const day = Number(body.day);
      if (!Number.isInteger(day) || day < 1 || day > 365) throw new Error('Invalid day.');
      const pad = String(day).padStart(2, '0');
      const safeTake = path.basename(String(body.take || ''));
      if (!new RegExp(`^day-${pad}-take-\\d+\\.mp4$`, 'i').test(safeTake)) throw new Error('Invalid take filename.');
      const takePath = path.join(cringyTakesDir(), safeTake);
      if (!fs.existsSync(takePath)) throw new Error('Take file not found.');
      const activeFile = path.join(cringyVideosDir(), `day-${pad}.mp4`);
      if (fs.existsSync(activeFile)) {
        archiveCringyClipTake(day);
      }
      fs.mkdirSync(cringyVideosDir(), { recursive: true });
      fs.renameSync(takePath, activeFile);
      return send(res, 200, { ok: true, active: `day-${pad}.mp4`, videos: listCringyVideos() });
    }

    if (url.pathname === '/api/cringy-clips/delete-character') {
      const cleanCode = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '_');
      if (!cleanCode) throw new Error('Character code is required.');
      const dir = path.join(ROOT, 'projects', 'cringy-clips', 'characters');
      for (const ext of ['.png', '.jpg', '.jpeg', '.webp']) {
        const f = path.join(dir, `${cleanCode}${ext}`);
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
      const metaPath = path.join(dir, 'characters.json');
      if (fs.existsSync(metaPath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) || {};
          delete meta[cleanCode];
          fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n');
        } catch {}
      }
      return send(res, 200, { ok: true, deleted: cleanCode });
    }

    if (url.pathname === '/api/cringy-clips/generate-storyboard') {
      const provider = ['claude', 'gemini-browser', 'gemini-api'].includes(body.provider) ? body.provider : 'gemini-api';
      const prompt = buildCringyClipsStoryboardPrompt({
        country: body.country || '',
        count: body.count || 5,
        theme: body.theme || '',
        backdrop: body.backdrop || ''
      });
      let rawText = '';
      let account = '';
      if (provider === 'claude') {
        const out = await queue.enqueue({
          mode: 'claude',
          prompt,
          log: m => console.log(`[cringy-clips-claude] ${m}`)
        });
        rawText = out?.text || '';
        account = out?.account || '';
      } else if (provider === 'gemini-browser') {
        const out = await queue.enqueue({
          mode: 'gemini-browser',
          prompt,
          log: m => console.log(`[cringy-clips-gemini-browser] ${m}`)
        });
        rawText = out?.text || '';
        account = out?.account || '';
      } else {
        rawText = await callGeminiText(prompt);
      }
      const clips = parseCringyClipsStoryboard(rawText);
      return send(res, 200, { ok: true, provider, account, clips });
    }

    return send(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

async function handleFbDownloaderRoute(req, res, url) {
  try {
    if (url.pathname === '/api/fb-downloader/status' && req.method === 'GET') {
      return send(res, 200, { ok: true, tools: getToolsStatus(), videos: listDownloadedVideos() });
    }
    if (url.pathname === '/api/fb-downloader/videos' && req.method === 'GET') {
      return send(res, 200, { ok: true, videos: listDownloadedVideos() });
    }
    if (url.pathname === '/api/fb-downloader/download' && req.method === 'POST') {
      const body = await readBody(req);
      const job = startFacebookDownload({ url: body.url, quality: body.quality });
      return send(res, 202, { ok: true, job });
    }
    if (url.pathname.startsWith('/api/fb-downloader/jobs/') && req.method === 'GET') {
      const id = decodeURIComponent(url.pathname.slice('/api/fb-downloader/jobs/'.length));
      const job = getDownloadJob(id);
      if (!job) return send(res, 404, { ok: false, error: 'Download job not found.' });
      return send(res, 200, { ok: true, job });
    }
    if (url.pathname === '/api/fb-downloader/open-folder' && req.method === 'POST') {
      const body = await readBody(req);
      const out = openInExplorer(body.filename || '');
      return send(res, 200, { ok: true, ...out });
    }
    if (url.pathname === '/api/fb-downloader/open-player' && req.method === 'POST') {
      const body = await readBody(req);
      const out = openInDefaultPlayer(body.filename || '');
      return send(res, 200, { ok: true, ...out });
    }
    if (url.pathname.startsWith('/api/fb-downloader/videos/') && req.method === 'DELETE') {
      const filename = decodeURIComponent(url.pathname.slice('/api/fb-downloader/videos/'.length));
      const out = deleteDownloadedVideo(filename);
      return send(res, 200, { ok: true, ...out });
    }
    if (url.pathname.startsWith('/api/fb-downloader/video/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const filename = decodeURIComponent(url.pathname.slice('/api/fb-downloader/video/'.length));
      const filePath = resolveVideoFile(filename);
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404);
        return res.end('Video not found');
      }
      const stat = fs.statSync(filePath);
      const total = stat.size;
      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME[ext] || (ext === '.mkv' ? 'video/x-matroska' : ext === '.mov' ? 'video/quicktime' : 'video/mp4');
      const range = req.headers.range;
      if (range) {
        const match = range.match(/bytes=(\d*)-(\d*)/);
        if (!match) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          return res.end();
        }
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
        if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          return res.end();
        }
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Content-Type': contentType,
          'Cache-Control': 'no-store'
        });
        if (req.method === 'HEAD') return res.end();
        return fs.createReadStream(filePath, { start, end }).pipe(res);
      }
      res.writeHead(200, {
        'Content-Length': total,
        'Accept-Ranges': 'bytes',
        'Content-Type': contentType,
        'Cache-Control': 'no-store'
      });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(filePath).pipe(res);
    }
    return send(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

async function handleLiveHostRoute(req, res, url) {
  try {
    if (url.pathname === '/api/live-host/status' && req.method === 'GET') {
      const hostId = url.searchParams.get('hostId') || 'default-host';
      return send(res, 200, { ok: true, ...getHostStatus(ROOT, hostId) });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
    const body = await readBody(req);
    const hostId = sanitizeHostId(body.hostId || 'default-host');
    const charProject = `live-host-studio-${hostId}`;
    const flowProject = `Live Host White - ${hostId}`;
    const effective = effectiveSettings(readSettings(), 'live-host-studio');

    if (url.pathname === '/api/live-host/save-config') {
      const config = saveHostConfig(ROOT, hostId, {
        presetId: body.presetId,
        name: body.name,
        masterPrompt: body.masterPrompt,
        jpegQuality: Number(body.jpegQuality) || 82,
        frameSize: Number(body.frameSize) || 384,
        edgeTrimPercent: Number(body.edgeTrimPercent) ?? 3.5,
        exportTargetDir: body.exportTargetDir
      });
      return send(res, 200, { ok: true, config });
    }

    if (url.pathname === '/api/live-host/upload') {
      const saved = saveUploadedHostFile(ROOT, hostId, body.kind || 'grid', body.gridId || '', body.dataUrl);
      let sliceResult = null;
      if ((body.kind || 'grid') === 'grid' && body.autoSlice !== false) {
        const cfg = loadHostConfig(ROOT, hostId);
        sliceResult = await sliceAndCompressGrid(ROOT, hostId, body.gridId, {
          jpegQuality: cfg.jpegQuality,
          frameSize: cfg.frameSize,
          edgeTrimPercent: cfg.edgeTrimPercent
        });
      }
      return send(res, 200, { ok: true, ...saved, sliceResult });
    }

    if (url.pathname === '/api/live-host/generate-master') {
      const cfg = saveHostConfig(ROOT, hostId, {
        ...(body.name ? { name: body.name } : {}),
        ...(body.masterPrompt ? { masterPrompt: body.masterPrompt } : {})
      });
      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });
      const tracked = queue.submit(jobId, {
        mode: 'characters',
        flowProject,
        charProject,
        characters: [{ code: 'HOST', name: cfg.name || 'Live Host', refPrompt: cfg.masterPrompt }],
        log: m => console.log(`[live-host master ${hostId}] ${m}`)
      });
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status });
    }

    if (url.pathname === '/api/live-host/redevelop-white') {
      const cfg = loadHostConfig(ROOT, hostId);
      const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : effective.image.model;
      const aspect = body.aspect === '9:16' ? '9:16' : '16:9';
      const rawRefProject = `live-host-raw-${hostId}`;
      const charDir = path.join(ROOT, 'projects', charProject, 'characters');
      const rawDir = path.join(ROOT, 'projects', rawRefProject, 'characters');
      fs.mkdirSync(charDir, { recursive: true });
      fs.mkdirSync(rawDir, { recursive: true });

      // Preserve the original uploaded sheet as RAW_REF if not already preserved
      let rawRefFile = null;
      for (const ext of ['.jpg', '.png', '.jpeg', '.webp']) {
        const p = path.join(rawDir, `RAW_REF${ext}`);
        if (fs.existsSync(p)) { rawRefFile = p; break; }
      }
      if (!rawRefFile) {
        const existingMaster = findMasterImage(ROOT, hostId);
        if (!existingMaster) throw new Error(`No reference image found for ${hostId}.`);
        const ext = path.extname(existingMaster) || '.jpg';
        rawRefFile = path.join(rawDir, `RAW_REF${ext}`);
        fs.copyFileSync(existingMaster, rawRefFile);
      }

      const cleanMasterOut = path.join(charDir, 'HOST.png');
      const whiteMasterPrompt = [
        `Ultra-realistic single chest-up studio portrait photograph of the EXACT same person @RAW_REF (preserve their exact face, eyes, hair, smile, and clothing).`,
        `STRIP AND REMOVE ALL BACKGROUND COMPLETELY — place the subject on a 100% PURE SOLID SEAMLESS BRIGHT WHITE STUDIO BACKGROUND (#FFFFFF).`,
        `NO mountains, NO trees, NO sky, NO outdoor scenery, NO horizontal lines, NO multiple views, NO collage, NO text labels, NO watermark.`,
        `Single front-facing portrait seated facing a 4K webcam straight-on, soft even studio lighting, centered head and shoulders with generous white headroom around the head for circular cropping.`,
        cfg.masterPrompt || ''
      ].join(' ');

      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });

      const chainGrids = body.chainGrids !== false;
      const tracked = queue.submit(jobId, {
        mode: 'live-host-batch',
        run: async () => {
          // Step 1: Generate the clean pure-white Master Portrait using @RAW_REF
          tracked.progress = { phase: 'master-white', total: chainGrids ? 9 : 1, savedCount: 0, remaining: chainGrids ? 9 : 1 };
          await generateImage({
            prompt: whiteMasterPrompt,
            outFile: cleanMasterOut,
            model,
            aspect: '16:9',
            flowProject: `Live Host MasterWhite - ${hostId}`,
            project: 'live-host-studio',
            charProject: rawRefProject,
            characterConsistency: true,
            requiredCharacters: [{ code: 'RAW_REF', name: `${cfg.name || hostId} Raw`, refPrompt: cfg.masterPrompt }],
            log: m => console.log(`[live-host white-master ${hostId}] ${m}`)
          });

          // Remove any old non-png HOST.jpg so Flow always picks the brand-new pure-white HOST.png
          for (const oldExt of ['.jpg', '.jpeg', '.webp']) {
            const oldPath = path.join(charDir, `HOST${oldExt}`);
            if (fs.existsSync(oldPath)) {
              try { fs.unlinkSync(oldPath); } catch {}
            }
          }

          if (!chainGrids) return { master: cleanMasterOut };

          // Step 2: Generate all 8x 3x3 expression grids locked to the brand-new pure-white @HOST
          const gridsDir = hostGridsDir(ROOT, hostId);
          fs.mkdirSync(gridsDir, { recursive: true });
          const items = HOST_GRID_SPECS.map((spec, idx) => ({
            day: idx + 1,
            gridId: spec.id,
            prompt: buildGridPrompt(spec, cfg.masterPrompt),
            outFile: path.join(gridsDir, `${spec.id}.png`),
            characters: [{ code: 'HOST', name: cfg.name || 'Live Host', refPrompt: cfg.masterPrompt }]
          }));

          return generateImageBatch({
            flowProject,
            charProject,
            characters: [{ code: 'HOST', name: cfg.name || 'Live Host', refPrompt: cfg.masterPrompt }],
            items,
            model,
            aspect,
            maxInFlight: Number(body.maxInFlight) || 2,
            onProgress: p => {
              tracked.progress = {
                ...(tracked.progress || {}),
                ...p,
                phase: 'grids',
                total: 9,
                savedCount: 1 + (p.savedCount || 0)
              };
            },
            onItemSaved: async entry => {
              try {
                await sliceAndCompressGrid(ROOT, hostId, entry.gridId, {
                  jpegQuality: cfg.jpegQuality,
                  frameSize: cfg.frameSize,
                  edgeTrimPercent: cfg.edgeTrimPercent
                });
              } catch (err) {
                console.warn(`[live-host slice ${entry.gridId}] ${err.message}`);
              }
            },
            log: m => console.log(`[live-host white-grids ${hostId}] ${m}`)
          });
        }
      });
      tracked.progress = { phase: 'queued', total: chainGrids ? 9 : 1, savedCount: 0, remaining: chainGrids ? 9 : 1 };
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, progress: tracked.progress });
    }

    if (url.pathname === '/api/live-host/generate-grids') {
      const cfg = loadHostConfig(ROOT, hostId);
      const requestedIds = Array.isArray(body.gridIds) && body.gridIds.length
        ? new Set(body.gridIds.map(String))
        : null;
      const overwrite = Boolean(body.overwrite);
      const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : effective.image.model;
      const aspect = body.aspect === '9:16' ? '9:16' : '16:9';
      const gridsDir = hostGridsDir(ROOT, hostId);
      fs.mkdirSync(gridsDir, { recursive: true });

      const specs = HOST_GRID_SPECS.filter(s => !requestedIds || requestedIds.has(s.id) || requestedIds.has(s.state));
      const items = specs.map((spec, idx) => {
        const outFile = path.join(gridsDir, `${spec.id}.png`);
        return {
          day: idx + 1,
          gridId: spec.id,
          prompt: buildGridPrompt(spec, cfg.masterPrompt),
          outFile,
          characters: [{ code: 'HOST', name: cfg.name || 'Live Host', refPrompt: cfg.masterPrompt }]
        };
      });
      const pending = overwrite ? items : items.filter(it => !fs.existsSync(it.outFile));
      if (!pending.length) {
        return send(res, 200, { ok: true, alreadyComplete: true, total: items.length });
      }

      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });

      const tracked = queue.submit(jobId, {
        mode: 'live-host-batch',
        run: async () => {
          const result = await generateImageBatch({
            flowProject,
            charProject,
            characters: [{ code: 'HOST', name: cfg.name || 'Live Host', refPrompt: cfg.masterPrompt }],
            items: pending,
            model,
            aspect,
            maxInFlight: Number(body.maxInFlight) || 2,
            onProgress: p => { tracked.progress = { ...(tracked.progress || {}), ...p, total: pending.length }; },
            onItemSaved: async entry => {
              try {
                await sliceAndCompressGrid(ROOT, hostId, entry.gridId, {
                  jpegQuality: cfg.jpegQuality,
                  frameSize: cfg.frameSize,
                  edgeTrimPercent: cfg.edgeTrimPercent
                });
              } catch (err) {
                console.warn(`[live-host slice ${entry.gridId}] ${err.message}`);
              }
            },
            log: m => console.log(`[live-host batch ${hostId}] ${m}`)
          });
          return result;
        }
      });
      tracked.progress = { total: pending.length, savedCount: 0, inFlight: 0, remaining: pending.length };
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, progress: tracked.progress });
    }

    if (url.pathname === '/api/live-host/slice') {
      const cfg = loadHostConfig(ROOT, hostId);
      const opts = {
        jpegQuality: Number(body.jpegQuality) || cfg.jpegQuality,
        frameSize: Number(body.frameSize) || cfg.frameSize,
        edgeTrimPercent: body.edgeTrimPercent !== undefined ? Number(body.edgeTrimPercent) : cfg.edgeTrimPercent
      };
      if (body.gridId) {
        const resSlice = await sliceAndCompressGrid(ROOT, hostId, body.gridId, opts);
        return send(res, 200, { ok: true, results: [resSlice] });
      }
      const results = await sliceAllGrids(ROOT, hostId, opts);
      return send(res, 200, { ok: true, results });
    }

    if (url.pathname === '/api/live-host/export') {
      const cfg = loadHostConfig(ROOT, hostId);
      const targetDir = body.exportTargetDir || cfg.exportTargetDir;
      const result = exportHostPackToQuizApp(ROOT, hostId, targetDir);
      return send(res, 200, { ok: true, ...result });
    }

    if (url.pathname === '/api/live-host/generate-videos') {
      const cfg = loadHostConfig(ROOT, hostId);
      const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : 'Omni 1.2 Flash';
      const imageModel = effective.image.model;
      const aspect = body.aspect === '9:16' ? '9:16' : '16:9';
      const resolution = typeof body.resolution === 'string' && body.resolution.trim() ? body.resolution.trim() : '360p';
      const preferredAccount = typeof body.preferredAccount === 'string' && body.preferredAccount.trim()
        ? body.preferredAccount.trim()
        : 'mukesh.inaruwa@gmail.com';
      const overwrite = Boolean(body.overwrite);
      const regenerateAnchor = Boolean(body.regenerateAnchor);
      const requested = Array.isArray(body.clipIds) && body.clipIds.length ? new Set(body.clipIds.map(String)) : null;

      const anchorFile = hostAnchorPath(ROOT, hostId);
      const anchorSqFile = path.join(hostProfileDir(ROOT, hostId), 'anchor_focus_sq.jpg');
      const rawRefProject = `live-host-raw-${hostId}`;
      const outDir = hostVideosDir(ROOT, hostId);
      fs.mkdirSync(outDir, { recursive: true });
      const specs = HOST_VIDEO_SPECS.filter(s => !requested || requested.has(s.id));

      const jobId = (typeof body.id === 'string' && body.id.trim()) ? body.id.trim() : randomUUID();
      if (queue.get(jobId)) return send(res, 409, { ok: false, error: 'Job ID already exists.' });

      const videoFlowProject = `Live Operator Study - ${hostId}`;
      const tracked = queue.submit(jobId, {
        mode: 'live-host-batch',
        run: async () => {
          const bin = findFfmpegBinary();
          const needAnchor = regenerateAnchor || !fs.existsSync(anchorFile);
          const pending = overwrite
            ? specs
            : specs.filter(s => !fs.existsSync(path.join(outDir, `${s.id}.mp4`)));
          const totalSteps = (needAnchor ? 1 : 0) + pending.length;
          let done = 0;

          // Step 1: Generate serious off-axis Neutral Study Room ANCHOR_FOCUS.png
          if (needAnchor) {
            tracked.progress = { phase: 'anchor_focus', total: totalSteps, savedCount: 0, remaining: totalSteps };
            await generateImage({
              prompt: buildAnchorFocusPrompt(cfg),
              outFile: anchorFile,
              model: imageModel,
              aspect: '16:9',
              flowProject: videoFlowProject,
              project: 'live-host-studio',
              charProject: rawRefProject,
              characterConsistency: true,
              requiredCharacters: [{ code: 'RAW_REF', name: `${cfg.name || hostId} Raw`, refPrompt: cfg.masterPrompt }],
              log: m => console.log(`[live-operator anchor ${hostId}] ${m}`)
            });
            // Crop square anchor still for instant fallback
            try {
              await runFfmpegArgs(bin, [
                '-y', '-i', anchorFile,
                '-vf', 'crop=min(iw\\,ih):min(iw\\,ih):(iw-min(iw\\,ih))/2:0,scale=480:480:flags=lanczos',
                '-q:v', '3',
                anchorSqFile
              ]);
            } catch (e) {
              console.warn(`[live-operator anchor crop] ${e.message}`);
            }
            done++;
            exportHostVideosToQuizApp(ROOT, hostId, cfg.exportTargetDir);
          }

          // Step 2: Generate all 6 continuous 6s-8s Omni 1.2 Flash clips anchored to ANCHOR_FOCUS.png
          for (const spec of pending) {
            tracked.progress = { phase: spec.id, total: totalSteps, savedCount: done, remaining: totalSteps - done };
            const rawOut = path.join(outDir, `${spec.id}.mp4`);
            await generateFrameVideo({
              prompt: spec.prompt,
              outFile: rawOut,
              model,
              aspect,
              duration: spec.duration || '6s',
              resolution,
              upscale: 'off',
              preferredAccount,
              minCredits: 6,
              startFile: anchorFile,
              endFile: anchorFile,
              flowProject: videoFlowProject,
              log: m => console.log(`[live-operator ${hostId}/${spec.id}] ${m}`)
            });

            // Center-crop 16:9 360p clip to a crisp square 360x360 muted faststart MP4
            const sqOut = path.join(outDir, `${spec.id}_sq.mp4`);
            try {
              await runFfmpegArgs(bin, [
                '-y', '-i', rawOut,
                '-vf', 'crop=min(iw\\,ih):min(iw\\,ih):(iw-min(iw\\,ih))/2:0,scale=360:360:flags=lanczos',
                '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22',
                '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
                sqOut
              ]);
            } catch (cropErr) {
              console.warn(`[live-operator crop ${spec.id}] ${cropErr.message}`);
            }

            done++;
            tracked.progress = { phase: spec.id, total: totalSteps, savedCount: done, remaining: totalSteps - done };
            exportHostVideosToQuizApp(ROOT, hostId, cfg.exportTargetDir);
          }
          return exportHostVideosToQuizApp(ROOT, hostId, cfg.exportTargetDir);
        }
      });
      tracked.progress = { phase: 'queued', total: specs.length + 1, savedCount: 0, remaining: specs.length + 1 };
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, progress: tracked.progress });
    }

    return send(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

async function handleLive4QuestionsRoute(req, res, url) {
  try {
    if (req.method === 'GET' && url.pathname === '/api/live4-questions/queue') {
      const bank = await fetchLive4Bank();
      return send(res, 200, {
        ok: true,
        projectId: FIRESTORE_PROJECT_ID,
        docPath: LIVE4_DOC_PATH,
        ...bank
      });
    }

    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
    const body = await readBody(req, 6e6);

    if (url.pathname === '/api/live4-questions/save') {
      const saved = await saveLive4Bank({
        questions: Array.isArray(body.questions) ? body.questions : [],
        topicText: typeof body.topicText === 'string' ? body.topicText : undefined
      });
      return send(res, 200, {
        ok: true,
        projectId: FIRESTORE_PROJECT_ID,
        docPath: LIVE4_DOC_PATH,
        ...saved
      });
    }

    if (url.pathname === '/api/live4-questions/parse') {
      const parsed = parseRawQuestionsText(body.text || '', {
        category: body.category || 'सामान्य ज्ञान',
        difficulty: body.difficulty || 'Medium'
      });
      return send(res, 200, { ok: true, ...parsed });
    }

    if (url.pathname === '/api/live4-questions/format-claude' || url.pathname === '/api/live4-questions/format-gemini-browser') {
      const mode = url.pathname.endsWith('format-claude') ? 'claude' : 'gemini-browser';
      const prompt = buildLive4FormatPrompt(body.text || '', {
        language: body.language || 'Nepali',
        category: body.category || 'सामान्य ज्ञान',
        difficulty: body.difficulty || 'Medium'
      });
      const aiRes = await queue.enqueue({
        mode,
        prompt,
        log: m => console.log(`[live4-${mode}-format] ${m}`)
      });
      const generated = parseLive4GeneratedResponse(aiRes?.text || '', {
        category: body.category || 'सामान्य ज्ञान',
        difficulty: body.difficulty || 'Medium'
      });
      return send(res, 200, {
        ok: true,
        provider: mode === 'claude' ? 'Claude Browser' : 'Gemini Browser',
        account: aiRes?.account || '',
        ...generated
      });
    }

    if (url.pathname === '/api/live4-questions/generate-claude' || url.pathname === '/api/live4-questions/generate-gemini-browser') {
      const mode = url.pathname.endsWith('generate-claude') ? 'claude' : 'gemini-browser';
      const prompt = buildLive4GeneratePrompt({
        topic: body.topic,
        language: body.language,
        count: body.count,
        difficulty: body.difficulty,
        typeCounts: body.typeCounts && typeof body.typeCounts === 'object' ? body.typeCounts : null,
        diverseFields: body.diverseFields !== false,
        seedContent: typeof body.seedContent === 'string' ? body.seedContent : '',
        existingQuestions: Array.isArray(body.existingQuestions) ? body.existingQuestions : []
      });
      const aiRes = await queue.enqueue({
        mode,
        prompt,
        log: m => console.log(`[live4-${mode}-gen] ${m}`)
      });
      const generated = parseLive4GeneratedResponse(aiRes?.text || '', {
        category: body.category || 'सामान्य ज्ञान',
        difficulty: body.difficulty || 'Medium'
      });
      return send(res, 200, {
        ok: true,
        provider: mode === 'claude' ? 'Claude Browser' : 'Gemini Browser',
        account: aiRes?.account || '',
        ...generated
      });
    }

    if (url.pathname === '/api/live4-questions/verify-claude' || url.pathname === '/api/live4-questions/verify-gemini-browser') {
      const mode = url.pathname.endsWith('verify-claude') ? 'claude' : 'gemini-browser';
      const rawQuestions = Array.isArray(body.questions) ? body.questions : [];
      if (!rawQuestions.length) throw new Error('No questions provided to fact-check.');
      const prompt = buildLive4VerifyPrompt(rawQuestions);
      const aiRes = await queue.enqueue({
        mode,
        prompt,
        log: m => console.log(`[live4-${mode}-verify] ${m}`)
      });
      const verified = parseLive4VerifyResponse(aiRes?.text || '', rawQuestions);
      return send(res, 200, {
        ok: true,
        provider: mode === 'claude' ? 'Claude Browser' : 'Gemini Browser',
        account: aiRes?.account || '',
        ...verified
      });
    }

    return send(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

async function handleVideoStudioRoute(req, res, url) {
  try {
    if (req.method === 'GET' && url.pathname === '/api/video-studio/state') {
      ensureProceduralAudioAssets(ROOT);
      const encoder = await detectHardwareEncoder();
      return send(res, 200, {
        ok: true,
        encoder,
        formats: VIDEO_FORMATS,
        subtitlePresets: SUBTITLE_PRESETS,
        bgmPresets: BGM_PRESETS,
        voices: VOICE_CATALOG,
        geminiVideoTemplates: GEMINI_VIDEO_TEMPLATES,
        projects: listStudioProjects(ROOT),
        renders: listStudioRenders(ROOT),
        extractions: listVideoExtractions(ROOT),
        assets: discoverWorkspaceAssets(ROOT)
      });
    }

    if (req.method === 'GET' && url.pathname === '/api/video-studio/extractions') {
      return send(res, 200, { ok: true, extractions: listVideoExtractions(ROOT) });
    }

    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });

    // Stream raw video binary directly to disk (supports large MP4/MOV/MKV/WebM files without base64 bloat)
    if (url.pathname === '/api/video-studio/extract-audio-srt') {
      req.setTimeout(0);
      res.setTimeout(0);
      const originalFilename = decodeURIComponent(url.searchParams.get('filename') || 'video.mp4');
      const language = (url.searchParams.get('language') || 'en-US').trim();
      const maxWords = Number(url.searchParams.get('maxWords') || 6);
      const expectedText = decodeURIComponent(url.searchParams.get('expectedText') || '');
      const ext = path.extname(originalFilename) || '.mp4';
      const tmpDir = path.join(extractionsRootDir(ROOT), '_tmp');
      fs.mkdirSync(tmpDir, { recursive: true });
      const tmpVideoPath = path.join(tmpDir, `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
      try {
        await new Promise((resolve, reject) => {
          const ws = fs.createWriteStream(tmpVideoPath);
          let bytes = 0;
          const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
          req.on('data', chunk => {
            bytes += chunk.length;
            if (bytes > MAX_VIDEO_BYTES) {
              req.destroy();
              ws.destroy();
              reject(new Error('Video exceeds 2 GB upload limit.'));
            }
          });
          req.on('aborted', () => { ws.destroy(); reject(new Error('Upload aborted.')); });
          req.on('error', err => { ws.destroy(); reject(err); });
          ws.on('error', reject);
          ws.on('finish', () => {
            if (bytes < 1024) reject(new Error('Uploaded video file is empty.'));
            else resolve();
          });
          req.pipe(ws);
        });
        const extracted = await extractAudioAndSrtFromVideo({
          root: ROOT,
          videoPath: tmpVideoPath,
          originalFilename,
          language,
          maxWords,
          expectedText,
          log: m => console.log(`[audio-srt] ${m}`)
        });
        return send(res, 200, { ...extracted, extractions: listVideoExtractions(ROOT) });
      } finally {
        try { if (fs.existsSync(tmpVideoPath)) fs.unlinkSync(tmpVideoPath); } catch {}
      }
    }

    const maxBytes = url.pathname === '/api/video-studio/upload-image' ? 15e6 : 4e6;
    const body = await readBody(req, maxBytes);

    if (url.pathname === '/api/video-studio/delete-extraction') {
      const result = deleteVideoExtraction(ROOT, body.id);
      return send(res, 200, { ok: true, ...result, extractions: listVideoExtractions(ROOT) });
    }

    if (url.pathname === '/api/video-studio/reprocess-extraction') {
      req.setTimeout(0);
      res.setTimeout(0);
      const updated = await reprocessSavedExtraction({
        root: ROOT,
        id: body.id,
        language: body.language,
        maxWords: body.maxWords,
        expectedText: body.expectedText || '',
        reTranscribe: Boolean(body.reTranscribe),
        log: m => console.log(`[audio-srt] ${m}`)
      });
      return send(res, 200, { ...updated, extractions: listVideoExtractions(ROOT) });
    }

    if (url.pathname === '/api/video-studio/save-project') {
      const saved = saveStudioProject(ROOT, body.project || body);
      return send(res, 200, { ok: true, project: saved, projects: listStudioProjects(ROOT) });
    }

    if (url.pathname === '/api/video-studio/delete-project') {
      const result = deleteStudioProject(ROOT, body.id);
      return send(res, 200, { ok: true, ...result, projects: listStudioProjects(ROOT) });
    }

    if (url.pathname === '/api/video-studio/upload-image') {
      const saved = saveStudioSceneImage(ROOT, body.projectId, body.filename, body.dataUrl);
      return send(res, 200, { ok: true, ...saved });
    }

    if (url.pathname === '/api/video-studio/ai-script') {
      const provider = String(body.provider || 'claude').trim().toLowerCase();
      const prompt = generateUniversalScriptPrompt({
        topic: body.topic,
        format: body.format || 'explainer_story',
        language: body.language || 'en',
        sceneCount: body.sceneCount || 6,
        speakerMode: body.speakerMode || 'single',
        speaker1: body.speaker1 || 'Host',
        speaker2: body.speaker2 || 'Guest',
        visualStyle: body.visualStyle || 'Storybook gouache and warm editorial illustration, no stickmen'
      });
      let rawText = '';
      if (provider === 'gemini-api') {
        rawText = await callGeminiText(prompt);
      } else if (provider === 'gemini-browser') {
        const resAi = await queue.enqueue({
          mode: 'gemini-browser',
          prompt,
          log: m => console.log(`[video-studio-gemini] ${m}`)
        });
        rawText = resAi?.text || '';
      } else {
        const resAi = await queue.enqueue({
          mode: 'claude',
          prompt,
          log: m => console.log(`[video-studio-claude] ${m}`)
        });
        rawText = resAi?.text || '';
      }
      const script = parseUniversalScriptJson(rawText, body.topic);
      return send(res, 200, { ok: true, provider, ...script });
    }

    if (url.pathname === '/api/video-studio/tts-preview') {
      const vo = await generateStudioVoiceover({
        scenes: Array.isArray(body.scenes) ? body.scenes : [{ narration: body.text || '' }],
        voiceEngine: body.voiceEngine || 'gemini_single',
        voice: body.voice || 'Kore',
        edgeVoice: body.edgeVoice || 'en-US-AndrewMultilingualNeural',
        speakers: Array.isArray(body.speakers) ? body.speakers : null,
        language: body.language || 'en'
      });
      return send(res, 200, {
        ok: true,
        audioBase64: vo.wavBytes.toString('base64'),
        mimeType: 'audio/wav',
        duration: vo.duration,
        voice: vo.voice,
        wordCount: (vo.timestamps || []).length,
        timestamps: vo.timestamps || [],
        timings: vo.timings || []
      });
    }

    if (url.pathname === '/api/video-studio/generate-images') {
      const projectId = sanitizeStudioId(body.projectId || 'default');
      const aspect = ASPECTS.includes(body.aspect) ? body.aspect : '9:16';
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (!rawItems.length) throw new Error('items array is required.');
      const imgDir = studioImagesDir(ROOT, projectId);
      fs.mkdirSync(imgDir, { recursive: true });
      const mapped = rawItems.map((it, idx) => {
        const num = Number(it.index || idx + 1);
        const filename = `scene-${String(num).padStart(2, '0')}.png`;
        return {
          day: num,
          filename,
          relPath: `projects/video-studio/images/${projectId}/${filename}`,
          prompt: String(it.prompt || '').trim(),
          outFile: path.join(imgDir, filename)
        };
      }).filter(it => it.prompt.length >= 10);
      if (!mapped.length) throw new Error('No valid scene prompts provided.');
      const pending = body.overwrite ? mapped : mapped.filter(it => !fs.existsSync(it.outFile));
      if (!pending.length) {
        return send(res, 200, {
          ok: true,
          alreadyComplete: true,
          total: mapped.length,
          images: mapped.map(m => ({ day: m.day, relPath: m.relPath, url: `/${m.relPath}?t=${Date.now()}` }))
        });
      }
      if (body.overwrite) {
        for (const p of pending) {
          try { if (fs.existsSync(p.outFile)) fs.unlinkSync(p.outFile); } catch {}
        }
      }
      const jobId = randomUUID();
      let tracked;
      tracked = queue.submit(jobId, {
        mode: 'video-studio-image-batch',
        day: pending[0].day,
        items: pending,
        model: String(body.model || '').trim(),
        aspect,
        flowProject: `Video Studio - ${projectId}`,
        charProject: '',
        characters: [],
        concurrency: Math.max(1, Math.min(8, Number(body.concurrency) || 4)),
        shouldStop: () => Boolean(tracked?.stopRequested),
        onProgress: p => {
          tracked.progress = { ...(tracked.progress || {}), total: mapped.length, skipped: mapped.length - pending.length, ...p };
        },
        onItemSaved: entry => {
          const prev = tracked.progress?.savedItems || [];
          const relPath = `projects/video-studio/images/${projectId}/${entry.filename}`;
          tracked.progress = {
            ...(tracked.progress || {}),
            total: mapped.length,
            skipped: mapped.length - pending.length,
            lastSavedDay: entry.day,
            savedItems: [...prev, { day: entry.day, relPath, url: `/${relPath}?t=${Date.now()}` }]
          };
        },
        log: m => console.log(`[video-studio-img ${projectId}] ${m}`)
      });
      tracked.progress = { total: mapped.length, skipped: mapped.length - pending.length, savedCount: 0, inFlight: 0, remaining: pending.length, savedItems: [] };
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, progress: tracked.progress });
    }

    if (url.pathname === '/api/video-studio/generate-gemini-video') {
      const projectId = sanitizeStudioId(body.projectId || 'default');
      const aspect = ASPECTS.includes(body.aspect) ? body.aspect : '9:16';
      const template = String(body.template || '').trim();
      const rawItems = Array.isArray(body.items)
        ? body.items
        : (body.prompt ? [{ index: body.index || 1, prompt: body.prompt, imagePath: body.imagePath || '' }] : []);
      const items = rawItems
        .map((it, idx) => {
          const num = Number(it.index || idx + 1);
          const prompt = String(it.prompt || '').trim();
          const imgRel = String(it.imagePath || '').trim().replace(/^\/+/, '');
          const imagePath = imgRel ? path.resolve(ROOT, imgRel) : '';
          return { day: num, prompt, imagePath: (imagePath && fs.existsSync(imagePath)) ? imagePath : '' };
        })
        .filter(it => it.prompt.length >= 10);
      if (!items.length) throw new Error('At least one scene prompt (10+ chars) is required.');

      const rendersDir = studioRendersDir(ROOT);
      fs.mkdirSync(rendersDir, { recursive: true });
      const jobId = randomUUID();
      let tracked;
      tracked = queue.submit(jobId, {
        mode: 'gemini-video-batch',
        day: items[0].day,
        shouldStop: () => Boolean(tracked?.stopRequested),
        run: async () => {
          const savedItems = [];
          for (let i = 0; i < items.length; i++) {
            if (tracked.stopRequested) break;
            const it = items[i];
            const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            const filename = `gemini_${projectId}_scene-${String(it.day).padStart(2, '0')}_${stamp}.mp4`;
            const outFile = path.join(rendersDir, filename);
            tracked.progress = {
              total: items.length,
              completedCount: savedItems.length,
              currentScene: it.day,
              savedItems: [...savedItems]
            };
            await generateVideoInGeminiBrowser({
              prompt: it.prompt,
              outFile,
              aspect,
              template,
              imagePath: it.imagePath,
              log: m => console.log(`[gemini-video ${projectId} s${it.day}] ${m}`)
            });
            const relPath = `projects/video-studio/renders/${filename}`;
            savedItems.push({ day: it.day, filename, relPath, url: `/${relPath}?t=${Date.now()}` });
            tracked.progress = {
              total: items.length,
              completedCount: savedItems.length,
              currentScene: it.day,
              savedItems: [...savedItems]
            };
          }
          return { ok: true, savedItems };
        }
      });
      tracked.progress = { total: items.length, completedCount: 0, currentScene: items[0].day, savedItems: [] };
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, progress: tracked.progress });
    }

    if (url.pathname === '/api/video-studio/render') {
      const result = await renderStudioProjectMp4(ROOT, body, m => console.log(m));
      return send(res, 200, result);
    }

    if (url.pathname === '/api/video-studio/delete-render') {
      const result = deleteStudioRender(ROOT, body.filename);
      return send(res, 200, { ok: true, ...result, renders: listStudioRenders(ROOT) });
    }

    if (url.pathname === '/api/video-studio/publish') {
      const platform = String(body.platform || '').trim().toLowerCase();
      const base = path.basename(String(body.filename || '').trim());
      if (!base || !/\.mp4$/i.test(base)) throw new Error('Valid rendered filename is required.');
      const filePath = path.join(studioRendersDir(ROOT), base);
      if (!fs.existsSync(filePath)) throw new Error(`Rendered file not found: ${base}`);
      const caption = String(body.caption || '').trim();
      const title = String(body.title || base.replace(/\.mp4$/i, '')).trim();

      if (platform === 'telegram') {
        await uploadToTelegram({ file: filePath, caption });
        return send(res, 200, { ok: true, platform: 'telegram', filename: base });
      }
      if (platform === 'youtube') {
        const jobId = randomUUID();
        const tracked = queue.submit(jobId, {
          mode: 'youtube',
          day: 1,
          filePath,
          title,
          description: caption,
          visibility: body.visibility || 'unlisted',
          log: m => console.log(`[vs-youtube] ${m}`)
        });
        return send(res, 202, { ok: true, platform: 'youtube', id: tracked.id, status: tracked.status });
      }
      if (platform === 'facebook') {
        const jobId = randomUUID();
        const tracked = queue.submit(jobId, {
          mode: 'facebook-direct',
          day: 1,
          filePath,
          caption,
          log: m => console.log(`[vs-facebook] ${m}`)
        });
        return send(res, 202, { ok: true, platform: 'facebook', id: tracked.id, status: tracked.status });
      }
      if (platform === 'tiktok') {
        const jobId = randomUUID();
        const tracked = queue.submit(jobId, {
          mode: 'tiktok-direct',
          day: 1,
          filePath,
          caption,
          log: m => console.log(`[vs-tiktok] ${m}`)
        });
        return send(res, 202, { ok: true, platform: 'tiktok', id: tracked.id, status: tracked.status });
      }
      throw new Error(`Unknown publish platform: ${platform}`);
    }

    return send(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

async function handleNotebookVideosRoute(req, res, url) {
  const p = url.pathname.slice('/api/notebook-videos'.length);
  try {
    if (p === '/meta' && req.method === 'GET') {
      return send(res, 200, { ok: true, templates: NV_TEMPLATES, voices: NV_VOICES, vault: getPublicVault(), projects: listNotebookProjects(ROOT) });
    }
    if (p === '/vault' && req.method === 'GET') {
      return send(res, 200, { ok: true, vault: getPublicVault() });
    }
    if (p === '/vault' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e6) || '{}');
      return send(res, 200, { ok: true, vault: saveVaultSettings(body) });
    }
    if (p === '/vault/youtube' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e6) || '{}');
      return send(res, 200, { ok: true, vault: upsertYouTubeChannel(body) });
    }
    if (p.startsWith('/vault/youtube/') && req.method === 'DELETE') {
      return send(res, 200, { ok: true, vault: deleteYouTubeChannel(decodeURIComponent(p.slice('/vault/youtube/'.length))) });
    }
    if (p === '/vault/facebook' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 2e6) || '{}');
      return send(res, 200, { ok: true, vault: upsertFacebookPage(body) });
    }
    if (p.startsWith('/vault/facebook/') && req.method === 'DELETE') {
      return send(res, 200, { ok: true, vault: deleteFacebookPage(decodeURIComponent(p.slice('/vault/facebook/'.length))) });
    }
    if (p === '/projects' && req.method === 'GET') {
      return send(res, 200, { ok: true, projects: listNotebookProjects(ROOT) });
    }
    if (p === '/projects' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e6) || '{}');
      return send(res, 200, { ok: true, project: saveNotebookProject(ROOT, body) });
    }
    if (p.startsWith('/projects/') && req.method === 'GET') {
      const id = decodeURIComponent(p.slice('/projects/'.length));
      const proj = loadNotebookProject(ROOT, id);
      if (!proj) return send(res, 404, { ok: false, error: 'Project not found.' });
      return send(res, 200, { ok: true, project: proj });
    }
    if (p.startsWith('/projects/') && req.method === 'DELETE') {
      const id = decodeURIComponent(p.slice('/projects/'.length));
      return send(res, 200, { ok: true, ...deleteNotebookProject(ROOT, id) });
    }
    if (p.startsWith('/jobs/') && req.method === 'GET') {
      const job = getNotebookJob(decodeURIComponent(p.slice('/jobs/'.length)));
      if (!job) return send(res, 404, { ok: false, error: 'Job not found.' });
      return send(res, 200, { ok: true, job });
    }
    // 1. Claude Browser Strategic Path Advisor ONLY
    if (p === '/claude-advise' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 2e6) || '{}');
      const proj = saveNotebookProject(ROOT, body);
      const job = startNotebookJob('claude-advise', async (log) => {
        log('Opening Claude Browser to analyze best video generation path...');
        const raw = await callClaudeInBrowser({ prompt: buildClaudeAdvicePrompt(proj), log });
        const advice = extractJsonFromText(raw);
        log(`Claude recommended: ${advice.recommendedTemplate} — "${advice.suggestedTitle}"`);
        return saveNotebookProject(ROOT, { id: proj.id, claudeAdvice: advice });
      });
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    // 2. Gemini Browser ONLY: Script, Chapters & Flow Hero Clips Planner
    if (p === '/gemini-plan' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 2e6) || '{}');
      const proj = saveNotebookProject(ROOT, body);
      const job = startNotebookJob('gemini-plan', async (log) => {
        log('Opening Gemini Browser (exclusive main notebook engine) to research & write script...');
        const raw = await callGeminiInBrowser({ prompt: buildGeminiPlanPrompt(proj), log });
        const plan = extractJsonFromText(raw);
        log(`Gemini generated ${plan.chapters?.length || 0} chapters and ${plan.flowClips?.length || 0} Flow hero clips.`);
        return saveNotebookProject(ROOT, {
          id: proj.id,
          title: plan.title || proj.title,
          notes: plan.description || proj.notes,
          chapters: Array.isArray(plan.chapters) ? plan.chapters : proj.chapters,
          flowClips: Array.isArray(plan.flowClips) ? plan.flowClips : proj.flowClips,
          archivalQueries: Array.isArray(plan.archivalQueries) ? plan.archivalQueries : proj.archivalQueries,
        });
      });
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    // 3. Gemini TTS Narration + Word-Level Timestamps
    if (p === '/generate-narration' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e6) || '{}');
      const proj = saveNotebookProject(ROOT, body);
      const job = startNotebookJob('narration', async (log) => generateProjectNarration(ROOT, proj.id, log));
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    // 4. Generate Essential Short Flow Hero Clip (for Flow + Blender/Three.js Hybrid)
    if (p === '/generate-flow-clip' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 2e6) || '{}');
      const proj = loadNotebookProject(ROOT, body.projectId);
      if (!proj) return send(res, 404, { ok: false, error: 'Project not found.' });
      const clipId = String(body.clipId || 'clip_01').replace(/[^a-zA-Z0-9_-]/g, '');
      const prompt = String(body.prompt || '').trim();
      if (!prompt) return send(res, 400, { ok: false, error: 'Flow clip prompt is required.' });
      const outDir = path.join(nvProjectDir(ROOT, proj.id), 'flow_clips');
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, `${clipId}.mp4`);
      const job = startNotebookJob('flow-clip', async (log) => {
        log(`Generating 16:9 Google Flow hero clip ${clipId}...`);
        const eff = effectiveSettings(readSettings(), 'notebook-videos');
        await generateVideo({
          prompt,
          outFile,
          projectName: `NotebookVideos - ${proj.title.slice(0, 32)}`,
          aspect: '16:9',
          duration: `${Math.min(10, Math.max(4, Number(body.durationSec) || 6))}s`,
          model: eff.videoModel || 'Veo 3.1 - Fast',
          log,
        });
        log(`Saved Flow hero clip -> flow_clips/${clipId}.mp4`);
        return loadNotebookProject(ROOT, proj.id);
      });
      return send(res, 202, { ok: true, jobId: job.id });
    }
    // 5. Gemini Browser ONLY: Main 4K Colab Notebook + Pre-Configured YouTube & Facebook Uploaders
    if (p === '/gemini-build-notebook' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e6) || '{}');
      const proj = saveNotebookProject(ROOT, body);
      const useBrowser = body.skipGeminiVisualPass !== true;
      const job = startNotebookJob('build-notebook', async (log) => {
        let visualCode = proj.geminiVisualCode || '';
        if (useBrowser) {
          log('Opening Gemini Browser to author bespoke 3D / Blender / Manim visual specification...');
          visualCode = await callGeminiInBrowser({ prompt: buildGeminiVisualCodePrompt(proj), log });
          saveNotebookProject(ROOT, { id: proj.id, geminiVisualCode: visualCode });
        }
        log('Assembling AST-validated 4K Colab notebook + YouTube & Facebook publisher notebooks...');
        const updated = assembleProjectNotebooks(ROOT, proj.id, visualCode);
        log(`Built: ${updated.assets.mainNotebookFile}, ${updated.assets.youtubeUploaderFile}, ${updated.assets.facebookUploaderFile}`);
        return updated;
      });
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    if (p === '/open-folder' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 1e5) || '{}');
      const dir = nvProjectDir(ROOT, body.id);
      openInExplorer(dir);
      return send(res, 200, { ok: true, dir });
    }
    // 6. Sync Project Folder (Notebooks + Audio + Captions + Flow Clips) to Google Drive
    if (p === '/sync-drive' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e5) || '{}');
      const projectId = String(body.id || body.projectId || '').trim();
      if (!projectId) return send(res, 400, { ok: false, error: 'Project id is required.' });
      const job = startNotebookJob('sync-drive', async (log) => syncProjectToDrive(ROOT, projectId, log));
      return send(res, 202, { ok: true, jobId: job.id, projectId });
    }
    // 7. Open & Run Colab Notebook in Chrome Debug Browser (CDP)
    if (p === '/colab/run' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e5) || '{}');
      const colabUrl = String(body.colabUrl || '').trim();
      const runtime = String(body.runtime || 'T4').trim();
      const autoRun = body.autoRun !== false;
      const changeRuntime = body.changeRuntime !== false;
      const job = startNotebookJob('colab-run', async (log) => openAndRunColabInDebugBrowser({ colabUrl, runtime, autoRun, changeRuntime, log }));
      return send(res, 202, { ok: true, jobId: job.id });
    }
    // 8. Live Colab Debug Browser Controls (focus, run_all, interrupt, disconnect, change_runtime)
    if (p === '/colab/control' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e5) || '{}');
      const out = await controlColabInDebugBrowser({
        colabUrl: String(body.colabUrl || '').trim(),
        action: String(body.action || 'focus').trim(),
        runtime: String(body.runtime || 'T4').trim(),
      });
      return send(res, 200, out);
    }
    // 9. Poll Live Colab Tab Status & Output Tail from Chrome Debug Browser
    if (p === '/colab/status' && req.method === 'GET') {
      const colabUrl = url.searchParams.get('url') || '';
      const out = await getColabStatusInDebugBrowser({ colabUrl });
      return send(res, 200, out);
    }
    if (p.startsWith('/download/') && req.method === 'GET') {
      const parts = p.slice('/download/'.length).split('/').map(decodeURIComponent);
      if (parts.length < 2) return send(res, 400, { ok: false, error: 'Invalid download path.' });
      const dir = nvProjectDir(ROOT, parts[0]);
      const target = path.resolve(dir, parts.slice(1).join(path.sep));
      if (!target.startsWith(dir) || !fs.existsSync(target)) return send(res, 404, { ok: false, error: 'File not found.' });
      res.writeHead(200, {
        'Content-Type': target.endsWith('.ipynb') ? 'application/json' : 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${path.basename(target)}"`,
      });
      return fs.createReadStream(target).pipe(res);
    }
    return send(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

async function runTopicPlannerAi(provider, prompt, tag = 'topic-planner') {
  const p = String(provider || 'gemini-api').toLowerCase();
  if (p === 'gemini-api') {
    const text = await callGeminiText(prompt);
    return { text, provider: 'gemini-api', account: '' };
  }
  if (p === 'gemini-browser') {
    const res = await queue.enqueue({
      mode: 'gemini-browser',
      prompt,
      log: m => console.log(`[${tag}:gemini-browser] ${m}`)
    });
    return { text: res?.text || '', provider: 'gemini-browser', account: res?.account || '' };
  }
  if (p === 'claude-browser' || p === 'claude') {
    const res = await queue.enqueue({
      mode: 'claude',
      prompt,
      log: m => console.log(`[${tag}:claude-browser] ${m}`)
    });
    return { text: res?.text || '', provider: 'claude-browser', account: res?.account || '' };
  }
  if (p === 'chatgpt-browser' || p === 'chatgpt') {
    const res = await queue.enqueue({
      mode: 'chatgpt-browser',
      prompt,
      log: m => console.log(`[${tag}:chatgpt-browser] ${m}`)
    });
    return { text: res?.text || '', provider: 'chatgpt-browser', account: '' };
  }
  throw new Error(`Unsupported AI provider: ${provider}`);
}

async function handleTopicPlannerRoute(req, res, url) {
  const p = url.pathname.slice('/api/topic-planner'.length);
  try {
    if (p === '/state' && req.method === 'GET') {
      return send(res, 200, {
        ok: true,
        statuses: TP_STATUSES,
        formatPresets: TP_FORMAT_PRESETS,
        data: readPlannerData()
      });
    }
    if (p === '/channels' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e5) || '{}');
      const out = upsertPlannerChannel(body);
      return send(res, 200, { ok: true, ...out });
    }
    if (p.startsWith('/channels/') && req.method === 'DELETE') {
      const id = decodeURIComponent(p.slice('/channels/'.length));
      const deleteTopics = url.searchParams.get('deleteTopics') === '1';
      const out = deletePlannerChannel(id, { deleteTopics });
      return send(res, 200, { ok: true, ...out });
    }
    if (p === '/import-vault' && req.method === 'POST') {
      const out = importChannelsFromNotebookVault();
      return send(res, 200, { ok: true, ...out });
    }
    if (p === '/topics' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 1e6) || '{}');
      const out = upsertPlannerTopic(body);
      return send(res, 200, { ok: true, ...out });
    }
    if (p === '/topics/bulk' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 2e6) || '{}');
      const out = bulkAddTopics(body.channelId, body.topics, {
        aiProvider: body.aiProvider || 'manual',
        defaultStatus: body.defaultStatus || 'idea'
      });
      return send(res, 200, { ok: true, ...out });
    }
    if (p.startsWith('/topics/') && p.endsWith('/duplicate') && req.method === 'POST') {
      const id = decodeURIComponent(p.slice('/topics/'.length, -'/duplicate'.length));
      const body = JSON.parse(await readBody(req, 2e5) || '{}');
      const out = duplicateTopicToChannel(id, body.targetChannelId);
      return send(res, 200, { ok: true, ...out });
    }
    if (p.startsWith('/topics/') && req.method === 'DELETE') {
      const id = decodeURIComponent(p.slice('/topics/'.length));
      const out = deletePlannerTopic(id);
      return send(res, 200, { ok: true, ...out });
    }
    if (p === '/browser/open' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 2e5) || '{}');
      const targets = Array.isArray(body.targets) ? body.targets : ['chatgpt', 'claude', 'gemini'];
      const out = await queue.enqueue({
        mode: 'open-ai-tabs',
        targets,
        log: m => console.log(`[topic-planner:open-tabs] ${m}`)
      });
      return send(res, 200, { ok: true, ...out });
    }
    if (p === '/ai/generate' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e5) || '{}');
      const data = readPlannerData();
      const channel = data.channels.find(c => c.id === body.channelId);
      if (!channel) return send(res, 400, { ok: false, error: 'Please select a channel or page first.' });
      const prompt = buildGenerateTopicsPrompt(channel, body, data.topics);
      const aiRes = await runTopicPlannerAi(body.provider || 'gemini-api', prompt, 'tp-gen');
      const parsed = parseGeneratedTopicsResponse(aiRes.text);
      let saved = null;
      if (body.autoSave) {
        saved = bulkAddTopics(channel.id, parsed.topics, {
          aiProvider: aiRes.provider,
          defaultStatus: body.mode === 'calendar' ? 'planned' : 'idea'
        });
      }
      return send(res, 200, {
        ok: true,
        provider: aiRes.provider,
        account: aiRes.account,
        strategyNote: parsed.strategyNote,
        topics: parsed.topics,
        savedCount: saved ? saved.added.length : 0,
        data: saved ? saved.data : undefined
      });
    }
    if (p === '/ai/expand' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e5) || '{}');
      const data = readPlannerData();
      const topic = data.topics.find(t => t.id === body.topicId);
      if (!topic) return send(res, 404, { ok: false, error: 'Topic not found.' });
      const channel = data.channels.find(c => c.id === topic.channelId);
      if (!channel) return send(res, 404, { ok: false, error: 'Channel not found.' });
      const prompt = buildExpandTopicPrompt(channel, topic, body.extraNotes || '');
      const aiRes = await runTopicPlannerAi(body.provider || 'gemini-api', prompt, 'tp-expand');
      const expanded = parseExpandedBriefResponse(aiRes.text);
      const merged = upsertPlannerTopic({
        ...topic,
        title: expanded.title || topic.title,
        altTitles: expanded.altTitles?.length ? expanded.altTitles : topic.altTitles,
        hook: expanded.hook || topic.hook,
        angle: expanded.angle || topic.angle,
        outline: expanded.outline || topic.outline,
        thumbnailConcept: expanded.thumbnailConcept || topic.thumbnailConcept,
        caption: expanded.caption || topic.caption,
        hashtags: expanded.hashtags?.length ? expanded.hashtags : topic.hashtags,
        keywords: expanded.keywords?.length ? expanded.keywords : topic.keywords,
        cta: expanded.cta || topic.cta,
        whyItWorks: expanded.whyItWorks || topic.whyItWorks,
        viralScore: expanded.viralScore ?? topic.viralScore,
        aiProvider: aiRes.provider
      });
      return send(res, 200, { ok: true, provider: aiRes.provider, account: aiRes.account, ...merged });
    }
    if (p === '/ai/critique' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e5) || '{}');
      const data = readPlannerData();
      const topic = data.topics.find(t => t.id === body.topicId);
      if (!topic) return send(res, 404, { ok: false, error: 'Topic not found.' });
      const channel = data.channels.find(c => c.id === topic.channelId);
      if (!channel) return send(res, 404, { ok: false, error: 'Channel not found.' });
      const prompt = buildCritiqueTopicPrompt(channel, topic, body.focus || '');
      const aiRes = await runTopicPlannerAi(body.provider || 'claude-browser', prompt, 'tp-critique');
      const critique = parseCritiqueResponse(aiRes.text);
      const apply = Boolean(body.applyUpgrades);
      const updated = upsertPlannerTopic({
        ...topic,
        aiCritique: `[${aiRes.provider}] ${critique.critique}`,
        viralScore: critique.viralScore ?? topic.viralScore,
        title: apply && critique.upgradedTitle ? critique.upgradedTitle : topic.title,
        altTitles: critique.altTitles?.length ? [...new Set([...(topic.altTitles || []), ...critique.altTitles])] : topic.altTitles,
        hook: apply && critique.upgradedHook ? critique.upgradedHook : topic.hook,
        thumbnailConcept: apply && critique.upgradedThumbnail ? critique.upgradedThumbnail : topic.thumbnailConcept,
        angle: apply && critique.upgradedAngle ? critique.upgradedAngle : topic.angle
      });
      return send(res, 200, { ok: true, provider: aiRes.provider, account: aiRes.account, critique, ...updated });
    }
    if (p === '/export' && req.method === 'GET') {
      const format = (url.searchParams.get('format') || 'csv').toLowerCase();
      const channelId = url.searchParams.get('channelId') || '';
      const data = readPlannerData();
      if (format === 'json') {
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="topic-planner-backup.json"'
        });
        return res.end(JSON.stringify(data, null, 2));
      }
      if (format === 'md' || format === 'markdown') {
        const md = exportTopicsToMarkdown(data, channelId);
        res.writeHead(200, {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': 'attachment; filename="topic-planner-export.md"'
        });
        return res.end(md);
      }
      const csv = exportTopicsToCsv(data, channelId);
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="topic-planner-export.csv"'
      });
      return res.end('\uFEFF' + csv);
    }
    if (p === '/import-json' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req, 5e6) || '{}');
      if (!Array.isArray(body.channels) || !Array.isArray(body.topics)) {
        return send(res, 400, { ok: false, error: 'Backup JSON must contain channels and topics arrays.' });
      }
      const saved = savePlannerData(body);
      return send(res, 200, { ok: true, data: saved });
    }
    return send(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

async function handleNepalMapStudioRoute(req, res, url) {
  try {
    if (url.pathname === '/api/nepal-map-studio/episodes') {
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
      return send(res, 200, { ok: true, ...listNepalEpisodes(ROOT) });
    }
    if (url.pathname === '/api/nepal-map-studio/preview-prompt') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 5e6);
      const { nextEpisode } = listNepalEpisodes(ROOT);
      const episodeNumber = Number(body.episodeNumber) > 0 ? Math.floor(Number(body.episodeNumber)) : nextEpisode;
      const prompt = buildNepalMapStoryPrompt(ROOT, {
        topic: String(body.topic || '').trim(),
        rawData: String(body.rawData || '').trim(),
        episodeNumber,
        beatCount: Number(body.beatCount) || 0,
        styleHint: String(body.styleHint || '').trim()
      });
      return send(res, 200, { ok: true, episodeNumber, prompt });
    }
    if (url.pathname === '/api/nepal-map-studio/generate-episode') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 5e6);
      const topic = String(body.topic || '').trim();
      const rawData = String(body.rawData || '').trim();
      if (!topic && !rawData) {
        return send(res, 400, { ok: false, error: 'Please provide a topic or data to generate a new episode.' });
      }
      const { nextEpisode } = listNepalEpisodes(ROOT);
      const episodeNumber = Number(body.episodeNumber) > 0 ? Math.floor(Number(body.episodeNumber)) : nextEpisode;
      const provider = String(body.provider || 'gemini-api').trim().toLowerCase();
      const prompt = buildNepalMapStoryPrompt(ROOT, {
        topic,
        rawData,
        episodeNumber,
        beatCount: Number(body.beatCount) || 0,
        styleHint: String(body.styleHint || '').trim()
      });

      let aiText = '';
      let usedProvider = provider;
      if (provider === 'claude' || provider === 'claude-browser') {
        usedProvider = 'claude';
        const claudeRes = await queue.enqueue({
          mode: 'claude',
          prompt,
          log: m => console.log(`[nepal-map-claude] ${m}`)
        });
        aiText = claudeRes?.text || '';
      } else if (provider === 'gemini-browser') {
        usedProvider = 'gemini-browser';
        const gemRes = await queue.enqueue({
          mode: 'gemini-browser',
          prompt,
          log: m => console.log(`[nepal-map-gemini-browser] ${m}`)
        });
        aiText = gemRes?.text || '';
      } else {
        usedProvider = 'gemini-api';
        aiText = await callGeminiText(prompt);
      }

      const created = normalizeAndSaveNepalEpisode(ROOT, aiText, { episodeNumber, topic });
      const listing = listNepalEpisodes(ROOT);
      return send(res, 200, { ok: true, provider: usedProvider, ...created, ...listing });
    }
    if (url.pathname === '/api/nepal-map-studio/save-story') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 5e6);
      const rawRel = typeof body.storyFile === 'string' ? body.storyFile.trim() : 'stories/geographical_nicknames.json';
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const storiesRoot = path.resolve(studioRoot, 'stories');
      const targetPath = path.resolve(studioRoot, rawRel.replace(/^\/+/, ''));
      if (!targetPath.startsWith(storiesRoot + path.sep) || !targetPath.endsWith('.json')) {
        return send(res, 400, { ok: false, error: 'Invalid story file path.' });
      }
      if (!body.story || typeof body.story !== 'object' || !Array.isArray(body.story.beats)) {
        return send(res, 400, { ok: false, error: 'Story JSON must contain a beats array.' });
      }
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, JSON.stringify(body.story, null, 2) + '\n', 'utf8');
      return send(res, 200, { ok: true, saved: path.relative(studioRoot, targetPath).replace(/\\/g, '/') });
    }
    if (url.pathname === '/api/nepal-map-studio/generate-tts') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 5e6);
      const rawRel = typeof body.storyFile === 'string' ? body.storyFile.trim() : 'stories/geographical_nicknames.json';
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const storiesRoot = path.resolve(studioRoot, 'stories');
      const targetPath = path.resolve(studioRoot, rawRel.replace(/^\/+/, ''));
      if (!targetPath.startsWith(storiesRoot + path.sep) || !targetPath.endsWith('.json')) {
        return send(res, 400, { ok: false, error: 'Invalid story file path.' });
      }
      if (body.story && typeof body.story === 'object' && Array.isArray(body.story.beats)) {
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, JSON.stringify(body.story, null, 2) + '\n', 'utf8');
      }
      if (!fs.existsSync(targetPath)) {
        return send(res, 404, { ok: false, error: 'Story file not found.' });
      }
      const storyRel = path.relative(studioRoot, targetPath).replace(/\\/g, '/');
      const args = [path.join(studioRoot, 'render_video.py'), '--story', storyRel, '--tts-only'];
      if (body.regen !== false) args.push('--regen-tts');

      const result = await new Promise((resolve, reject) => {
        const child = spawn('python', args, { cwd: studioRoot, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
        let out = '';
        let err = '';
        child.stdout.on('data', d => { out += d.toString(); });
        child.stderr.on('data', d => { err += d.toString(); });
        child.on('error', reject);
        child.on('close', code => {
          if (code !== 0) return reject(new Error((err || out || `python exited with code ${code}`).trim().slice(-600)));
          const lines = out.trim().split(/\r?\n/).filter(Boolean);
          for (let i = lines.length - 1; i >= 0; i--) {
            try {
              const parsed = JSON.parse(lines[i]);
              if (parsed && parsed.ok) return resolve(parsed);
            } catch {}
          }
          reject(new Error('TTS completed but could not parse timeline summary.'));
        });
      });

      return send(res, 200, {
        ok: true,
        timelineFile: result.timeline_rel,
        audioUrl: result.audio_rel,
        totalDuration: result.total_duration,
        beatCount: result.beat_count
      });
    }
    if (url.pathname === '/api/nepal-map-studio/create-colab') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 5e6);
      const rawRel = typeof body.storyFile === 'string' ? body.storyFile.trim() : 'stories/geographical_nicknames.json';
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const storiesRoot = path.resolve(studioRoot, 'stories');
      const targetPath = path.resolve(studioRoot, rawRel.replace(/^\/+/, ''));
      if (!targetPath.startsWith(storiesRoot + path.sep) || !targetPath.endsWith('.json')) {
        return send(res, 400, { ok: false, error: 'Invalid story file path.' });
      }
      let storyObj = body.story;
      if (storyObj && typeof storyObj === 'object' && Array.isArray(storyObj.beats)) {
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, JSON.stringify(storyObj, null, 2) + '\n', 'utf8');
      } else if (fs.existsSync(targetPath)) {
        storyObj = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
      } else {
        return send(res, 404, { ok: false, error: 'Story file not found.' });
      }
      const storyRel = path.relative(studioRoot, targetPath).replace(/\\/g, '/');
      const nb = buildAndSaveNepalColabNotebook(ROOT, storyRel, storyObj);

      // Push latest nepal-map-studio changes + notebook to GitHub so Colab opens the exact latest version!
      let pushed = false;
      let pushNote = '';
      if (body.pushToGithub !== false) {
        const runGit = (gitArgs) => new Promise((resolve, reject) => {
          const child = spawn('git', gitArgs, { cwd: ROOT });
          let out = '';
          let err = '';
          child.stdout.on('data', d => { out += d.toString(); });
          child.stderr.on('data', d => { err += d.toString(); });
          child.on('error', reject);
          child.on('close', code => resolve({ code, out: out.trim(), err: err.trim() }));
        });
        try {
          await runGit(['add', 'projects/nepal-map-studio/stories', 'projects/nepal-map-studio/notebooks', 'projects/nepal-map-studio/index.html', 'projects/nepal-map-studio/studio.html', 'projects/nepal-map-studio/render_video.py', 'projects/nepal-map-studio/nepal_data']);
          const cRes = await runGit(['commit', '-m', `Update Nepal Map Studio Colab notebook for ${nb.episodeId}`]);
          const pRes = await runGit(['push', 'origin', 'main']);
          if (pRes.code === 0) {
            pushed = true;
            pushNote = cRes.code === 0 ? 'Committed & pushed to GitHub.' : 'Already up-to-date on GitHub.';
          } else {
            pushNote = pRes.err || 'Could not push to GitHub.';
          }
        } catch (err) {
          pushNote = err.message;
        }
      }
      return send(res, 200, { ok: true, ...nb, pushed, pushNote });
    }
    if (url.pathname === '/api/nepal-map-studio/render-mp4') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 5e6);
      const rawRel = typeof body.storyFile === 'string' ? body.storyFile.trim() : 'stories/geographical_nicknames.json';
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const storiesRoot = path.resolve(studioRoot, 'stories');
      const targetPath = path.resolve(studioRoot, rawRel.replace(/^\/+/, ''));
      if (!targetPath.startsWith(storiesRoot + path.sep) || !targetPath.endsWith('.json')) {
        return send(res, 400, { ok: false, error: 'Invalid story file path.' });
      }
      let storyObj = body.story;
      if (storyObj && typeof storyObj === 'object' && Array.isArray(storyObj.beats)) {
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, JSON.stringify(storyObj, null, 2) + '\n', 'utf8');
      } else {
        storyObj = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
      }
      const storyRel = path.relative(studioRoot, targetPath).replace(/\\/g, '/');
      const outMp4Rel = `renders/${storyObj.id}/${storyObj.id}.mp4`;
      const outMp4Abs = path.resolve(studioRoot, outMp4Rel);
      const args = [path.join(studioRoot, 'render_video.py'), '--story', storyRel, '--out', outMp4Abs];
      if (body.regenTts) args.push('--regen-tts');
      await new Promise((resolve, reject) => {
        const child = spawn('python', args, { cwd: studioRoot, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
        let out = '';
        let err = '';
        child.stdout.on('data', d => { out += d.toString(); });
        child.stderr.on('data', d => { err += d.toString(); });
        child.on('error', reject);
        child.on('close', code => {
          if (code !== 0) return reject(new Error((err || out || `render_video.py exited ${code}`).trim().slice(-600)));
          resolve();
        });
      });
      const sizeMB = fs.existsSync(outMp4Abs) ? Number((fs.statSync(outMp4Abs).size / (1024 * 1024)).toFixed(2)) : 0;
      return send(res, 200, { ok: true, mp4Url: outMp4Rel, sizeMB });
    }
    if (url.pathname === '/api/nepal-map-studio/save-export') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const epId = String(url.searchParams.get('episodeId') || '').trim();
      const rawExt = String(url.searchParams.get('ext') || 'webm').toLowerCase() === 'mp4' ? 'mp4' : 'webm';
      const useBgm = url.searchParams.get('bgm') !== '0';
      if (!epId || !/^[a-z0-9._-]+$/i.test(epId)) {
        return send(res, 400, { ok: false, error: 'Invalid episodeId.' });
      }
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const renderDir = path.resolve(studioRoot, 'renders', epId);
      fs.mkdirSync(renderDir, { recursive: true });
      const tmpIn = path.join(renderDir, `browser_capture.${Date.now()}.${rawExt}`);
      const outMp4Abs = path.join(renderDir, `${epId}.mp4`);
      const outMp4Rel = `renders/${epId}/${epId}.mp4`;

      const ws = fs.createWriteStream(tmpIn);
      await new Promise((resolve, reject) => {
        req.pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
        req.on('error', reject);
      });

      const voiceWav = path.join(renderDir, 'master_voice.wav');
      const hasVoice = fs.existsSync(voiceWav) && fs.statSync(voiceWav).size > 1000;
      let bgmPath = '';
      if (useBgm) {
        const musicDir = path.join(studioRoot, 'music');
        if (fs.existsSync(musicDir)) {
          const tracks = fs.readdirSync(musicDir).filter(f => /\.(mp3|m4a|wav)$/i.test(f)).sort();
          if (tracks.length) bgmPath = path.join(musicDir, tracks[0]);
        }
      }

      const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', tmpIn];
      if (hasVoice && bgmPath) {
        ffArgs.push(
          '-i', voiceWav,
          '-stream_loop', '-1', '-i', bgmPath,
          '-filter_complex', '[2:a]volume=0.12,afade=t=in:st=0:d=1.2[b];[1:a][b]amix=inputs=2:duration=first[a]',
          '-map', '0:v:0', '-map', '[a]'
        );
      } else if (hasVoice) {
        ffArgs.push('-i', voiceWav, '-map', '0:v:0', '-map', '1:a:0');
      } else if (bgmPath) {
        ffArgs.push('-stream_loop', '-1', '-i', bgmPath, '-map', '0:v:0', '-map', '1:a:0');
      } else {
        ffArgs.push('-map', '0:v:0', '-map', '0:a?');
      }
      ffArgs.push(
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
        '-shortest', '-movflags', '+faststart',
        outMp4Abs
      );

      try {
        await new Promise((resolve, reject) => {
          const child = spawn('ffmpeg', ffArgs, { cwd: studioRoot });
          let err = '';
          child.stderr.on('data', d => { err += d.toString(); });
          child.on('error', reject);
          child.on('close', code => code === 0 ? resolve() : reject(new Error(err.trim() || `ffmpeg exited ${code}`)));
        });
      } finally {
        try { fs.unlinkSync(tmpIn); } catch {}
      }

      const sizeMB = fs.existsSync(outMp4Abs) ? Number((fs.statSync(outMp4Abs).size / (1024 * 1024)).toFixed(2)) : 0;
      return send(res, 200, { ok: true, mp4Url: outMp4Rel, sizeMB });
    }
    if (url.pathname === '/api/nepal-map-studio/upload-youtube' || url.pathname === '/api/nepal-map-studio/upload-facebook') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 2e6);
      const rawRel = typeof body.storyFile === 'string' ? body.storyFile.trim() : 'stories/geographical_nicknames.json';
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const targetPath = path.resolve(studioRoot, rawRel.replace(/^\/+/, ''));
      const storyObj = fs.existsSync(targetPath) ? JSON.parse(fs.readFileSync(targetPath, 'utf8')) : (body.story || {});
      const epId = String(body.episodeId || storyObj.id || '').trim();
      const filePath = path.resolve(studioRoot, 'renders', epId, `${epId}.mp4`);
      if (!epId || !fs.existsSync(filePath)) {
        return send(res, 400, { ok: false, error: `Rendered MP4 not found at renders/${epId}/${epId}.mp4. Click "🎬 Render MP4" first (or render in Colab).` });
      }
      const titleNe = String(body.title || storyObj.title_ne || epId);
      const caption = String(body.caption || `${titleNe}\n\n#Nepal #NepalGeography #Loksewa #NepalMap #Shorts #Reels`);
      const jobId = randomUUID();
      if (url.pathname === '/api/nepal-map-studio/upload-youtube') {
        const tracked = queue.submit(jobId, {
          mode: 'youtube',
          day: 1,
          filePath,
          title: titleNe,
          description: caption,
          visibility: body.visibility || 'public',
          channelUrl: typeof body.channelUrl === 'string' ? body.channelUrl.trim() : '',
          log: m => console.log(`[nepal-map-youtube ${epId}] ${m}`)
        });
        return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, platform: 'youtube' });
      }
      const tracked = queue.submit(jobId, {
        mode: 'facebook-direct',
        day: 1,
        filePath,
        caption,
        log: m => console.log(`[nepal-map-facebook ${epId}] ${m}`)
      });
      return send(res, 202, { ok: true, id: tracked.id, status: tracked.status, platform: 'facebook' });
    }
    return send(res, 404, { ok: false, error: 'Not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === '/api/health') return send(res, 200, { ok: true, service: 'aiprojects-flow', root: ROOT, jobApi: 1, tiktokApi: 1, facebookApi: 1, telegramApi: 1, flowProjectApi: 1, serverApi: 1, explainerApi: 1, csvImagesApi: 1, loksewaApi: 1, purplestickApi: 1, cringyClipsApi: 1, fbDownloaderApi: 1, liveHostApi: 1, live4QuestionsApi: 1, videoStudioApi: 1, notebookVideosApi: 1, topicPlannerApi: 1, nepalMapStudioApi: 1, busy: queue.busy() || tiktok.busy() || facebook.busy() || telegram.busy(), models: VIDEO_MODELS, durations: DURATIONS, aspects: ASPECTS });
  if (url.pathname === '/api/server') return handleServerControl(req, res);
  if (url.pathname.startsWith('/api/nepal-map-studio/')) return handleNepalMapStudioRoute(req, res, url);
  if (url.pathname.startsWith('/api/topic-planner/')) return handleTopicPlannerRoute(req, res, url);
  if (url.pathname.startsWith('/api/notebook-videos/')) return handleNotebookVideosRoute(req, res, url);
  if (url.pathname.startsWith('/api/video-studio/')) return handleVideoStudioRoute(req, res, url);
  if (url.pathname.startsWith('/api/live4-questions/')) return handleLive4QuestionsRoute(req, res, url);
  if (url.pathname.startsWith('/api/live-host/')) return handleLiveHostRoute(req, res, url);
  if (url.pathname.startsWith('/api/fb-downloader/')) return handleFbDownloaderRoute(req, res, url);
  if (url.pathname.startsWith('/api/purplestick/')) return handlePurpleStickRoute(req, res, url);
  if (url.pathname.startsWith('/api/cringy-clips/')) return handleCringyClipsRoute(req, res, url);
  if (url.pathname.startsWith('/api/loksewa/')) return handleLoksewaRoute(req, res, url);
  if (url.pathname.startsWith('/api/csv-images/')) return handleCsvImagesRoute(req, res, url);
  if (url.pathname.startsWith('/api/explainer/')) return handleExplainerRoute(req, res, url);
  if (url.pathname.startsWith('/api/tiktok/')) return handleSocialRoute(req, res, url, '/api/tiktok', tiktok, 'TikTok');
  if (url.pathname.startsWith('/api/facebook/')) return handleSocialRoute(req, res, url, '/api/facebook', facebook, 'Facebook');
  if (url.pathname.startsWith('/api/telegram/')) return handleSocialRoute(req, res, url, '/api/telegram', telegram, 'Telegram');
  if (url.pathname === '/api/flow-settings') return handleSettings(req, res, url);
  if (url.pathname === '/api/generate') {
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
    return handleGenerate(req, res);
  }
  if (url.pathname === '/api/generation-jobs') {
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
    return handleGenerationJob(req, res);
  }
  if (url.pathname.startsWith('/api/generation-jobs/')) {
    if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
    return handleJobStatus(res, url.pathname.slice('/api/generation-jobs/'.length));
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  serveStatic(req, res, url.pathname);
});

// Retries briefly so a restart can take over the port the previous copy just released.
let listenAttempts = 0;
server.on('error', err => {
  if (err.code === 'EADDRINUSE' && ++listenAttempts < 20) return setTimeout(() => server.listen(PORT, '127.0.0.1'), 250);
  console.error(err.message);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`aiprojects running at http://127.0.0.1:${PORT}/projects/daily-motivations/`);
});
