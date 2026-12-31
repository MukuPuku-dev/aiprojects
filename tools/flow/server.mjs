import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateCharactersInFlow, generateFrameVideo, generateImage, generateImageBatch, generateVideo, generateVideoBatch } from './flow-video.mjs';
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
import { callClaudeInBrowser, readLatestClaudeResponse } from './claude-browser.mjs';
import { GEMINI_VIDEO_TEMPLATES, callGeminiInBrowser, generateVideoInGeminiBrowser, readLatestGeminiResponse } from './gemini-browser.mjs';
import {
  analyzeIqImageWithAI,
  deleteIqJob,
  deleteIqVideo,
  downloadIqImageFromUrl,
  fetchFirestoreIqQuestions,
  getIqworksState,
  previewIqTts,
  publishLastIqVideoOnServer,
  renderIqJobOnServer,
  saveIqImage,
  generateIqQuestionSvg,
  listPendingSvgUpgrades,
  applySvgBatchToFirestore,
  saveIqJob,
  uploadSvgAndUpdateFirestore,
  validateIqJob,
} from './iqworks-service.mjs';
import {
  addEnglishQuestionsToBank,
  buildEnglishMcqAiPrompt,
  deleteEnglishQuestion,
  extractEnglishQuestionsJson,
  getEnglishStudioState,
  loadEnglishBank,
  markEnglishQuestionsSent,
  unmarkEnglishQuestionsSent,
} from './loksewa-english-service.mjs';
import {
  addQuestionsToTopicBank,
  buildBatchMcqPrompt,
  buildSyllabusDiscoveryPrompt,
  createOrUpdateTopicBank,
  deleteTopicBank,
  deleteTopicQuestion,
  extractJsonArrayFromText,
  getTopicBankState,
  listTopicBanks,
  loadTopicMeta,
  markTopicQuestionsSent,
  parseManualSyllabus,
  slugifyBankName,
  unmarkTopicQuestionsSent,
} from './loksewa-topic-banks-service.mjs';
import {
  CLOUD_SCHEDULER_BASE,
  deleteCloudSchedule,
  fetchCloudSchedulerState,
  getLastCloudSync,
  getWindowsStartupStatus,
  runCloudScheduleNow,
  setWindowsStartupEnabled,
  startSchedulePostsTicker,
  syncAllTopicBanksWithCloud,
  syncEnglishWithCloud,
  upsertCloudSchedule,
} from './schedule-posts-service.mjs';
import { callChatGptInBrowser, openAiTabsInDebugChrome } from './chatgpt-browser.mjs';
import { buildAndSaveNepalColabNotebook, buildNepalMapStoryPrompt, buildNepalSocialCaptionPrompt, listNepalEpisodes, normalizeAndSaveNepalEpisode } from './nepal-map-studio-service.mjs';
import {
  buildAndSaveViralReelColabNotebook,
  buildViralReelFactCheckPrompt,
  buildViralReelPrompt,
  deleteViralReelEpisode,
  listViralReelEpisodes,
  parseAndNormalizeViralReel,
  parseViralReelFactCheckResponse,
  readViralReelEpisode,
  saveViralReelEpisode,
  setViralReelStatus,
  viralReelsRoot,
} from './loksewa-viral-reels-service.mjs';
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
  autoFetchAllRealCinemaImages,
  buildClaudeAdvicePrompt,
  buildGeminiPlanPrompt,
  buildGeminiVisualCodePrompt,
  deleteFacebookPage,
  deleteNotebookProject,
  deleteYouTubeChannel,
  downloadCinemaRealImage,
  extractBespokeJsFromText,
  extractJsonFromText,
  generateProjectNarration,
  getNotebookJob,
  getPublicVault,
  listNotebookProjects,
  listReferenceSources,
  loadNotebookProject,
  projectDir as nvProjectDir,
  saveNotebookProject,
  saveVaultSettings,
  startNotebookJob,
  upsertFacebookPage,
  upsertYouTubeChannel,
  zipProjectCinemaImages,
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
  convertExtractionToGkMcqs,
  deleteFbPdfItem,
  downloadFacebookToPdf,
  extractFromFbPdf,
  getFbPdfExtractionProgress,
  getPublicFbPdfConfig,
  readFbPdfLibrary,
  saveFbPdfConfig,
  saveUploadedPdfToLibrary,
} from './loksewa-fb-pdf-service.mjs';
import {
  getAgentRouterPublicState,
  markLoggedInTodayManually,
  openAgentRouterInDebugChrome,
  resetTodayCheckin,
  runAgentRouterCheckin,
  startAgentRouterAutoCheck,
  updateAgentRouterSettings,
} from './agent-router-service.mjs';
import {
  clearDownloadedTelegramLinks,
  deleteDownloadedVideo,
  deleteTelegramLink,
  getDownloadJob,
  getTelegramLinksState,
  getToolsStatus,
  listDownloadedVideos,
  openInDefaultPlayer,
  openInExplorer,
  resolveVideoFile,
  startFacebookDownload,
  syncTelegramLinks
} from './fb-downloader-service.mjs';
import {
  deleteHumanEvolutionClip,
  listHumanEvolutionState,
  stitchHumanEvolutionEpisode
} from './human-evolution-service.mjs';
import {
  autoFillRemixFromClips,
  buildReelStyleAnalysisPrompt,
  buildStyleRemixPrompt,
  deleteReelStyle,
  deleteStyleRemix,
  extractAudioTrack,
  extractStyleJsonFromText,
  getReelStyle,
  getStyleJob,
  getStyleRemix,
  listAllSavedClips,
  listReelStyles,
  listStyleRemixes,
  probeVideoMeta,
  remixesRoot as styleRemixesRoot,
  resolveRemixMediaPath,
  resolveStyleAudioPath,
  reuseClipForShot,
  saveReelStyle,
  saveRemixTemplateCode,
  saveStyleRemix,
  startStyleJob,
  stitchRemixReel,
  updateRemixOverlays,
} from './reel-style-service.mjs';
import { renderThreeJsTemplateToMp4 } from './render-threejs-reel.mjs';
import {
  COLOR_THEMES as MV_THEMES,
  VISUALIZER_STYLES as MV_STYLES,
  buildGeminiBeatMapPrompt,
  buildMusicVisualizerHtml,
  deleteMusicRender,
  deleteMusicTrack,
  extractGeminiJson,
  getTrackAnalysis,
  getTrackPaths,
  getVizJob,
  importMusicTrackFromBuffer,
  importMusicTrackFromFbStyle,
  listFbStyleAudios,
  listMusicRenders,
  listMusicTracks,
  rendersDir as mvRendersDir,
  saveTrackOnsets,
  snapGeminiBeatMapToAcousticPeaks,
  startVizJob,
  writePreviewHtml,
} from './music-visualizer-service.mjs';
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
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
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
  const allowedOrigins = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);
  if (!allowedOrigins.has(req.headers.origin) || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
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
        const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '192k', '-f', 'mp3', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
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
  const allowedOrigins = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);
  if (!allowedOrigins.has(req.headers.origin) || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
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


const loksewaSendJobs = new Map();
const viralReelRenderJobs = new Map();

async function handleLoksewaRoute(req, res, url) {
  try {
    // ---- Viral Quiz Reels Studio (Hook + 10 MCQ + Colab GPU Export) ----
    if (url.pathname === '/api/loksewa/viral-reels/episodes' && req.method === 'GET') {
      return send(res, 200, { ok: true, episodes: listViralReelEpisodes(ROOT) });
    }
    if (url.pathname === '/api/loksewa/viral-reels/episode' && req.method === 'GET') {
      const id = url.searchParams.get('id') || '';
      const ep = readViralReelEpisode(ROOT, id);
      if (!ep) return send(res, 404, { ok: false, error: 'Episode not found.' });
      return send(res, 200, { ok: true, episode: ep });
    }
    if (url.pathname === '/api/loksewa/viral-reels/save' && req.method === 'POST') {
      const body = await readBody(req, 5e6);
      const saved = saveViralReelEpisode(ROOT, body.episode || body);
      return send(res, 200, { ok: true, ...saved, episodes: listViralReelEpisodes(ROOT) });
    }
    if (url.pathname === '/api/loksewa/viral-reels/status' && req.method === 'POST') {
      const body = await readBody(req, 1e6);
      const updated = setViralReelStatus(ROOT, body.id, body.status);
      if (!updated) return send(res, 404, { ok: false, error: 'Episode not found.' });
      return send(res, 200, { ok: true, episode: updated, episodes: listViralReelEpisodes(ROOT) });
    }
    if (url.pathname === '/api/loksewa/viral-reels/delete' && req.method === 'POST') {
      const body = await readBody(req, 1e6);
      const deleted = deleteViralReelEpisode(ROOT, body.id);
      return send(res, 200, { ok: true, deleted, episodes: listViralReelEpisodes(ROOT) });
    }
    if (url.pathname === '/api/loksewa/viral-reels/generate' && req.method === 'POST') {
      const body = await readBody(req, 5e6);
      const provider = ['claude', 'gemini-browser', 'gemini-api'].includes(body.provider) ? body.provider : 'claude';
      const prompt = buildViralReelPrompt({
        topic: body.topic,
        seriesTag: body.seriesTag,
        brandName: body.brandName,
        lang: body.lang || 'ne',
        count: body.count,
        formatMode: body.formatMode,
        hookStyle: body.hookStyle,
        customQuestionsText: body.customQuestionsText,
        theme: body.theme,
      });
      let rawText = '';
      if (provider === 'claude') {
        const r = await queue.enqueue({
          mode: 'claude',
          prompt,
          log: m => console.log(`[viral-reel-claude] ${m}`),
        });
        rawText = r?.text || '';
      } else if (provider === 'gemini-browser') {
        const r = await queue.enqueue({
          mode: 'gemini-browser',
          prompt,
          log: m => console.log(`[viral-reel-gemini-browser] ${m}`),
        });
        rawText = r?.text || '';
      } else {
        rawText = await callGeminiText(prompt);
      }
      const existing = listViralReelEpisodes(ROOT);
      const nextNum = existing.reduce((mx, e) => Math.max(mx, Number(e.episode) || 0), 0) + 1;
      const episode = parseAndNormalizeViralReel(rawText, {
        episode: nextNum,
        lang: body.lang || 'ne',
        topic: body.topic,
        brandName: body.brandName || (body.lang === 'en' ? 'Quiz Mastery' : 'लोकसेवा अभ्यास'),
        theme: body.theme || 'himalayan-indigo',
      });
      const saved = saveViralReelEpisode(ROOT, episode);
      return send(res, 200, {
        ok: true,
        provider,
        ...saved,
        episodes: listViralReelEpisodes(ROOT),
      });
    }
    if (url.pathname === '/api/loksewa/viral-reels/fact-check' && req.method === 'POST') {
      const body = await readBody(req, 5e6);
      const provider = ['claude', 'gemini-browser', 'chatgpt-browser'].includes(body.provider) ? body.provider : 'claude';
      const ep = body.episode || (body.id ? readViralReelEpisode(ROOT, body.id) : null);
      if (!ep || !Array.isArray(ep.questions) || !ep.questions.length) {
        return send(res, 400, { ok: false, error: 'Episode with questions is required for fact-checking.' });
      }
      const prompt = buildViralReelFactCheckPrompt(ep);
      const r = await queue.enqueue({
        mode: provider,
        prompt,
        log: m => console.log(`[viral-reel-factcheck:${provider}] ${m}`),
      });
      const rawText = r?.text || '';
      const audit = parseViralReelFactCheckResponse(rawText, ep);
      return send(res, 200, {
        ok: true,
        provider,
        account: r?.account || '',
        audit,
        rawText,
      });
    }
    if (url.pathname === '/api/loksewa/viral-reels/create-colab' && req.method === 'POST') {
      const body = await readBody(req, 5e6);
      let ep = body.episode;
      if (ep && typeof ep === 'object' && Array.isArray(ep.questions)) {
        ep = saveViralReelEpisode(ROOT, ep).episode;
      } else if (body.id) {
        ep = readViralReelEpisode(ROOT, body.id);
      }
      if (!ep) return send(res, 404, { ok: false, error: 'Episode not found.' });
      const nb = buildAndSaveViralReelColabNotebook(ROOT, ep);
      let pushed = false;
      let pushNote = '';
      if (body.pushToGithub !== false) {
        const runGit = (gitArgs) => new Promise((resolve, reject) => {
          const child = spawn('git', gitArgs, { cwd: ROOT, windowsHide: true });
          let out = '';
          let err = '';
          child.stdout.on('data', d => { out += d.toString(); });
          child.stderr.on('data', d => { err += d.toString(); });
          child.on('error', reject);
          child.on('close', code => resolve({ code, out: out.trim(), err: err.trim() }));
        });
        try {
          await runGit([
            'add',
            'projects/loksewa-sheet/viral-reels/episodes',
            'projects/loksewa-sheet/viral-reels/notebooks',
            'projects/loksewa-sheet/viral-reels/player.html',
            'projects/loksewa-sheet/viral-reels/render_viral_reel.py',
          ]);
          const cRes = await runGit(['commit', '-m', `Update Loksewa Viral Reel Colab notebook for ${nb.episodeId}`]);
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
    if (url.pathname.startsWith('/api/loksewa/viral-reels/render-job/') && req.method === 'GET') {
      const jobId = decodeURIComponent(url.pathname.slice('/api/loksewa/viral-reels/render-job/'.length));
      const job = viralReelRenderJobs.get(jobId);
      if (!job) return send(res, 404, { ok: false, error: 'Render job not found.' });
      return send(res, 200, {
        ok: true,
        jobId,
        status: job.status,
        elapsedSec: Math.round(((job.finishedAt || Date.now()) - job.startedAt) / 1000),
        logs: job.logs.slice(-30),
        mp4Url: job.mp4Url || '',
        error: job.error || '',
      });
    }
    if (url.pathname === '/api/loksewa/viral-reels/render-local' && req.method === 'POST') {
      const body = await readBody(req, 5e6);
      let ep = body.episode;
      if (ep && typeof ep === 'object' && Array.isArray(ep.questions)) {
        ep = saveViralReelEpisode(ROOT, ep).episode;
      } else if (body.id) {
        ep = readViralReelEpisode(ROOT, body.id);
      }
      if (!ep) return send(res, 404, { ok: false, error: 'Episode not found.' });
      const fps = Number(body.fps) === 60 ? 60 : 30;
      const regenTts = Boolean(body.regenTts);
      const jobId = `vr_${ep.id}_${Date.now()}`;
      const reelsDir = viralReelsRoot(ROOT);
      const pyScript = path.join(reelsDir, 'render_viral_reel.py');
      const epRel = `episodes/${ep.id}.json`;
      const outMp4 = path.join(reelsDir, 'renders', ep.id, `${ep.id}.mp4`);
      const args = ['-u', pyScript, '--episode', epRel, '--out', outMp4, '--fps', String(fps)];
      if (regenTts) args.push('--regen-tts');
      const job = { status: 'running', startedAt: Date.now(), finishedAt: 0, logs: [], mp4Url: '', error: '' };
      viralReelRenderJobs.set(jobId, job);
      const child = spawn('python', args, {
        cwd: reelsDir,
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      });
      const pushLog = (chunk) => {
        const lines = chunk.toString().split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        job.logs.push(...lines);
        if (job.logs.length > 120) job.logs = job.logs.slice(-120);
      };
      child.stdout.on('data', pushLog);
      child.stderr.on('data', pushLog);
      child.on('error', err => {
        job.status = 'error';
        job.error = err.message;
        job.finishedAt = Date.now();
      });
      child.on('close', code => {
        job.finishedAt = Date.now();
        if (code === 0 && fs.existsSync(outMp4)) {
          job.status = 'done';
          job.mp4Url = `/projects/loksewa-sheet/viral-reels/renders/${ep.id}/${ep.id}.mp4?t=${Date.now()}`;
        } else {
          job.status = 'error';
          job.error = `Renderer exited with code ${code}`;
        }
      });
      return send(res, 200, { ok: true, jobId, episodeId: ep.id });
    }

    if (url.pathname.startsWith('/api/loksewa/send-to-server-job/') && req.method === 'GET') {
      const jobId = decodeURIComponent(url.pathname.slice('/api/loksewa/send-to-server-job/'.length));
      const job = loksewaSendJobs.get(jobId);
      if (!job) return send(res, 404, { ok: false, error: 'Send job not found.' });
      const elapsedSec = Math.round(((job.finishedAt || Date.now()) - job.startedAt) / 1000);
      if (job.status === 'done' || job.status === 'error') {
        // Keep briefly for retries, then auto-prune old finished jobs
        if (loksewaSendJobs.size > 40) loksewaSendJobs.delete(jobId);
      }
      return send(res, 200, {
        ok: true,
        jobId,
        status: job.status,
        elapsedSec,
        result: job.result,
        error: job.error,
      });
    }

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

    // ---- English Question Studio (US/Global & Nepal Officer MCQs) ----
    if (url.pathname === '/api/loksewa/english/state') {
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
      return send(res, 200, { ok: true, ...getEnglishStudioState(ROOT) });
    }

    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
    const maxBytes = url.pathname === '/api/loksewa/upload-image' ? 15e6 : 2e6;
    const body = await readBody(req, maxBytes);

    if (url.pathname === '/api/loksewa/english/mark-sent') {
      const ids = Array.isArray(body.ids) ? body.ids : (body.id ? [body.id] : []);
      const state = markEnglishQuestionsSent(ROOT, ids, { setName: body.setName || '', channel: body.channel || 'loksewa-main' });
      return send(res, 200, { ok: true, ...state });
    }

    if (url.pathname === '/api/loksewa/english/unmark-sent') {
      const ids = Array.isArray(body.ids) ? body.ids : (body.id ? [body.id] : []);
      const state = unmarkEnglishQuestionsSent(ROOT, ids, body.resetAll === true);
      return send(res, 200, { ok: true, ...state });
    }

    if (url.pathname === '/api/loksewa/english/add') {
      const incoming = Array.isArray(body.questions) ? body.questions : (body.question ? [body] : []);
      const out = addEnglishQuestionsToBank(ROOT, incoming);
      return send(res, 200, { ok: true, addedCount: out.addedCount, ...out.state });
    }

    if (url.pathname === '/api/loksewa/english/delete') {
      const state = deleteEnglishQuestion(ROOT, body.id);
      return send(res, 200, { ok: true, ...state });
    }

    if (url.pathname === '/api/loksewa/english/generate') {
      const provider = String(body.provider || 'gemini-api').toLowerCase();
      const existing = loadEnglishBank(ROOT);
      const prompt = buildEnglishMcqAiPrompt({
        topicId: body.topicId || 'mixed',
        count: body.count || 15,
        difficulty: body.difficulty || 'mixed',
        existingQuestions: existing,
      });
      let rawText = '';
      if (provider === 'claude-browser' || provider === 'claude') {
        const r = await queue.enqueue({ mode: 'claude', prompt, log: m => console.log(`[loksewa-en:claude] ${m}`) });
        rawText = typeof r === 'string' ? r : String(r?.text || '');
      } else if (provider === 'gemini-browser') {
        const r = await queue.enqueue({ mode: 'gemini-browser', prompt, log: m => console.log(`[loksewa-en:gemini-browser] ${m}`) });
        rawText = typeof r === 'string' ? r : String(r?.text || '');
      } else {
        rawText = await callGeminiText(prompt);
      }
      const parsed = extractEnglishQuestionsJson(rawText).map(item => ({
        ...item,
        provenance: provider === 'claude-browser' ? 'Claude AI Generated' : 'Gemini AI Generated',
      }));
      const out = addEnglishQuestionsToBank(ROOT, parsed);
      return send(res, 200, { ok: true, addedCount: out.addedCount, provider, ...out.state });
    }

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

    if (url.pathname === '/api/loksewa/hf-last-video') {
      const endpoint = resolveLoksewaEndpoint(body.spaceUrl, '/last-video-info');
      const headers = { Accept: 'application/json' };
      const tok = String(body.bearerToken || '').trim();
      if (tok) headers.Authorization = tok.toLowerCase().startsWith('bearer ') ? tok : `Bearer ${tok}`;
      const r = await fetch(endpoint, { method: 'GET', headers, signal: AbortSignal.timeout(30000) });
      const text = await r.text();
      let info;
      try { info = JSON.parse(text); } catch { throw new Error(`HF server returned non-JSON (HTTP ${r.status}): ${text.slice(0, 200)}`); }
      if (!r.ok) throw new Error(info?.detail || `HTTP ${r.status}`);
      return send(res, 200, { ok: true, endpoint, info });
    }

    if (url.pathname === '/api/loksewa/publish-last-video') {
      const endpoint = resolveLoksewaEndpoint(body.spaceUrl, '/publish-last-video');
      const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
      const tok = String(body.bearerToken || '').trim();
      if (tok) headers.Authorization = tok.toLowerCase().startsWith('bearer ') ? tok : `Bearer ${tok}`;
      const payload = {
        uploadToFacebook: body.uploadToFacebook !== undefined ? Boolean(body.uploadToFacebook) : true,
        uploadToYoutube: Boolean(body.uploadToYoutube),
        schedule: Boolean(body.schedule),
        pageId: body.pageId || null,
        title: body.title || null,
        description: body.description || null,
        tags: Array.isArray(body.tags) ? body.tags : null,
        expectedFile: body.expectedFile || null,
        expectedSizeBytes: body.expectedSizeBytes || null,
      };
      const r = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(300000),
      });
      const text = await r.text();
      let result;
      try { result = JSON.parse(text); } catch { throw new Error(`HF server returned non-JSON (HTTP ${r.status}): ${text.slice(0, 200)}`); }
      if (!r.ok) throw new Error(result?.detail || `HTTP ${r.status}`);
      return send(res, 200, { ok: true, endpoint, result });
    }

    if (url.pathname === '/api/loksewa/send-to-server') {
      const result = await sendLoksewaToServer(ROOT, body);
      return send(res, 200, result);
    }

    if (url.pathname === '/api/loksewa/send-to-server-job') {
      const jobId = `lks-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const job = { id: jobId, status: 'running', startedAt: Date.now(), result: null, error: null };
      loksewaSendJobs.set(jobId, job);
      sendLoksewaToServer(ROOT, body)
        .then(result => {
          job.status = 'done';
          job.result = result;
          job.finishedAt = Date.now();
        })
        .catch(err => {
          job.status = 'error';
          job.error = err?.message || String(err);
          job.finishedAt = Date.now();
          console.error(`[loksewa-job ${jobId}] failed:`, job.error);
        });
      return send(res, 200, { ok: true, jobId });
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


async function handleHumanEvolutionRoute(req, res, url) {
  try {
    if (url.pathname === '/api/human-evolution/status' && req.method === 'GET') {
      return send(res, 200, { ok: true, ...listHumanEvolutionState(ROOT) });
    }
    if (url.pathname === '/api/human-evolution/stitch' && req.method === 'POST') {
      const body = await readBody(req);
      const stitched = await stitchHumanEvolutionEpisode(ROOT, {
        episodeId: body.episodeId,
        aspect: body.aspect || '9:16',
        includeHud: body.includeHud !== false
      });
      return send(res, 200, { ok: true, stitched, ...listHumanEvolutionState(ROOT) });
    }
    if (url.pathname.startsWith('/api/human-evolution/clip/') && req.method === 'DELETE') {
      const day = Number(decodeURIComponent(url.pathname.slice('/api/human-evolution/clip/'.length)));
      const out = deleteHumanEvolutionClip(ROOT, day);
      return send(res, 200, { ok: true, ...out, ...listHumanEvolutionState(ROOT) });
    }
    return send(res, 404, { ok: false, error: 'Unknown human-evolution endpoint.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err?.message || String(err) });
  }
}

async function handleFbDownloaderRoute(req, res, url) {
  try {
    if (url.pathname === '/api/fb-downloader/status' && req.method === 'GET') {
      return send(res, 200, {
        ok: true,
        tools: getToolsStatus(),
        videos: listDownloadedVideos(),
        styles: listReelStyles(ROOT),
        remixes: listStyleRemixes(ROOT),
      });
    }
    // ---- VIRAL REEL STYLE ANALYZER, LIBRARY & GOOGLE FLOW REMIX STUDIO ----
    if (url.pathname === '/api/fb-downloader/styles' && req.method === 'GET') {
      return send(res, 200, { ok: true, styles: listReelStyles(ROOT), remixes: listStyleRemixes(ROOT) });
    }
    if (url.pathname === '/api/fb-downloader/styles' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
      const parsed = typeof body.rawJson === 'string' ? extractStyleJsonFromText(body.rawJson) : body;
      const sourceVideoName = String(body.sourceVideoName || parsed.sourceVideoName || '').trim();
      let meta = parsed.sourceVideoMeta || null;
      let videoPath = '';
      if (sourceVideoName) {
        try {
          videoPath = resolveVideoFile(sourceVideoName);
          if (fs.existsSync(videoPath)) meta = probeVideoMeta(videoPath);
        } catch {}
      }
      // Auto-detect if user pasted a Remix JSON (has shots[] instead of beats[])
      if (Array.isArray(parsed.shots) && !Array.isArray(parsed.beats)) {
        const style = getReelStyle(ROOT, body.styleId || parsed.styleId || '');
        const remix = saveStyleRemix(ROOT, {
          ...parsed,
          styleId: style?.id || body.styleId || parsed.styleId || '',
          styleName: style?.styleName || parsed.styleName || 'Imported Style',
          topic: String(body.topic || parsed.topic || parsed.remixTitle || 'Imported Remix').trim(),
          aspectRatio: String(body.aspectRatio || parsed.aspectRatio || style?.aspectRatio || '9:16'),
        });
        return send(res, 200, { ok: true, kind: 'remix', remix, remixes: listStyleRemixes(ROOT), styles: listReelStyles(ROOT) });
      }
      let saved = saveReelStyle(ROOT, {
        ...parsed,
        aspectRatio: parsed.aspectRatio || meta?.aspectRatio || '9:16',
        totalDurationSec: parsed.totalDurationSec || meta?.durationSec || 15,
        sourceVideoName,
        sourceVideoMeta: meta,
      });
      if (videoPath && meta?.hasAudio) {
        try {
          const aud = extractAudioTrack(ROOT, saved.id, videoPath);
          saved = saveReelStyle(ROOT, { id: saved.id, audioFile: aud.file });
        } catch {}
      }
      return send(res, 200, { ok: true, kind: 'style', style: saved, styles: listReelStyles(ROOT), remixes: listStyleRemixes(ROOT) });
    }
    if (url.pathname.startsWith('/api/fb-downloader/styles/') && req.method === 'DELETE') {
      const id = decodeURIComponent(url.pathname.slice('/api/fb-downloader/styles/'.length));
      deleteReelStyle(ROOT, id);
      return send(res, 200, { ok: true, deleted: id, styles: listReelStyles(ROOT) });
    }
    if (url.pathname.startsWith('/api/fb-downloader/style-jobs/') && req.method === 'GET') {
      const id = decodeURIComponent(url.pathname.slice('/api/fb-downloader/style-jobs/'.length));
      const job = getStyleJob(id);
      if (!job) return send(res, 404, { ok: false, error: 'Style job not found.' });
      return send(res, 200, { ok: true, job });
    }
    if (url.pathname === '/api/fb-downloader/styles/analyze' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const filename = String(body.filename || '').trim();
      const preferredEngine = String(body.preferredEngine || 'auto').trim();
      const videoPath = resolveVideoFile(filename);
      if (!fs.existsSync(videoPath)) return send(res, 404, { ok: false, error: `Video not found: ${filename}` });
      const job = startStyleJob('analyze-style', async (log) => {
        log(`Probing video metadata for "${filename}"...`);
        const meta = probeVideoMeta(videoPath);
        log(`Detected: ${meta.durationSec}s · ${meta.width}x${meta.height} (${meta.aspectRatio}) · ${meta.fps}fps · ${meta.sizeMb} MB · audio=${meta.hasAudio} · engine=${preferredEngine}`);
        const prompt = buildReelStyleAnalysisPrompt(meta, filename, { preferredEngine });
        log(`Opening Gemini Browser (mukesh.inaruwa@gmail.com), attaching video, and extracting Style Blueprint (engine=${preferredEngine})...`);
        const gRes = await callGeminiInBrowser({
          prompt,
          filePaths: [videoPath],
          reuseSession: false,
          timeoutMs: 90_000,
          log,
        });
        const rawText = typeof gRes === 'string' ? gRes : String(gRes?.text || '');
        const parsed = extractStyleJsonFromText(rawText);
        let style = saveReelStyle(ROOT, {
          ...parsed,
          preferredEngine,
          aspectRatio: parsed.aspectRatio || meta.aspectRatio,
          totalDurationSec: parsed.totalDurationSec || meta.durationSec,
          sourceVideoName: filename,
          sourceVideoMeta: meta,
          geminiSessionUrl: gRes?.url || '',
        });
        if (meta.hasAudio) {
          try {
            log(`Extracting reusable original audio track for style "${style.styleName}"...`);
            const aud = extractAudioTrack(ROOT, style.id, videoPath);
            style = saveReelStyle(ROOT, { id: style.id, audioFile: aud.file });
            log(`Saved original audio -> ${aud.file} (${aud.sizeKb} KB) ✓`);
          } catch (audErr) {
            log(`Note: Could not extract audio track (${audErr.message})`);
          }
        }
        log(`Saved Style Blueprint "${style.styleName}" (${style.beats.length} shots, ${style.totalDurationSec}s) ✓`);
        return { style, styles: listReelStyles(ROOT) };
      });
      return send(res, 202, { ok: true, jobId: job.id });
    }
    if (url.pathname === '/api/fb-downloader/styles/relook' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const filename = String(body.filename || '').trim();
      const job = startStyleJob('relook-style', async (log) => {
        log('Reading latest Gemini Browser response from open tab (no re-upload)...');
        const gRes = await readLatestGeminiResponse({ preserveCodeBlocks: true, log });
        const rawText = typeof gRes === 'string' ? gRes : String(gRes?.text || '');
        const parsed = extractStyleJsonFromText(rawText);
        // Auto-detect if the open Gemini tab contains a Remix Plan (shots[]) vs a Style Blueprint (beats[])
        if (Array.isArray(parsed.shots) && !Array.isArray(parsed.beats)) {
          const style = getReelStyle(ROOT, body.styleId || parsed.styleId || '');
          const remix = saveStyleRemix(ROOT, {
            ...parsed,
            styleId: style?.id || body.styleId || parsed.styleId || '',
            styleName: style?.styleName || parsed.styleName || 'Imported Style',
            topic: String(body.topic || parsed.topic || parsed.remixTitle || 'Imported Remix').trim(),
            aspectRatio: String(body.aspectRatio || parsed.aspectRatio || style?.aspectRatio || '9:16'),
            reuseOriginalAudio: body.reuseOriginalAudio !== false,
          });
          log(`Imported Remix "${remix.remixTitle}" (${remix.shots.length} Flow shots) from open Gemini tab ✓`);
          return { kind: 'remix', remix, remixes: listStyleRemixes(ROOT), styles: listReelStyles(ROOT) };
        }
        let meta = null;
        let videoPath = '';
        if (filename) {
          try {
            videoPath = resolveVideoFile(filename);
            if (fs.existsSync(videoPath)) meta = probeVideoMeta(videoPath);
          } catch {}
        }
        let style = saveReelStyle(ROOT, {
          ...parsed,
          aspectRatio: parsed.aspectRatio || meta?.aspectRatio || '9:16',
          totalDurationSec: parsed.totalDurationSec || meta?.durationSec || 15,
          sourceVideoName: filename,
          sourceVideoMeta: meta,
          geminiSessionUrl: gRes?.url || '',
        });
        if (videoPath && meta?.hasAudio) {
          try {
            const aud = extractAudioTrack(ROOT, style.id, videoPath);
            style = saveReelStyle(ROOT, { id: style.id, audioFile: aud.file });
          } catch {}
        }
        log(`Imported Style Blueprint "${style.styleName}" (${style.beats.length} shots) ✓`);
        return { kind: 'style', style, styles: listReelStyles(ROOT), remixes: listStyleRemixes(ROOT) };
      });
      return send(res, 202, { ok: true, jobId: job.id });
    }
    if (url.pathname === '/api/fb-downloader/styles/remix' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const style = getReelStyle(ROOT, body.styleId);
      if (!style) return send(res, 404, { ok: false, error: 'Selected style not found.' });
      const topic = String(body.topic || '').trim();
      if (!topic) return send(res, 400, { ok: false, error: 'Please enter a new topic to remix in this style.' });
      const aspectRatio = String(body.aspectRatio || style.aspectRatio || '9:16');
      const reuseOriginalAudio = body.reuseOriginalAudio !== false;
      const language = String(body.language || 'English').trim();
      const extraNotes = String(body.extraNotes || '').trim();
      const targetEngine = String(body.targetEngine || 'auto').trim();
      const job = startStyleJob('remix-style', async (log) => {
        const prompt = buildStyleRemixPrompt(style, { topic, aspectRatio, reuseOriginalAudio, language, extraNotes, targetEngine });
        log(`Generating "${style.styleName}" production plan (engine=${targetEngine}) for "${topic}" in Gemini Browser (90s timeout)...`);
        const gRes = await callGeminiInBrowser({ prompt, reuseSession: false, timeoutMs: 90_000, log });
        const rawText = typeof gRes === 'string' ? gRes : String(gRes?.text || '');
        const parsed = extractStyleJsonFromText(rawText);
        const remix = saveStyleRemix(ROOT, {
          ...parsed,
          targetEngine,
          styleId: style.id,
          styleName: style.styleName,
          topic,
          aspectRatio,
          reuseOriginalAudio,
        });
        log(`Created Remix "${remix.remixTitle}" (${remix.shots.length} exact-style Google Flow shots) ✓`);
        return { remix, remixes: listStyleRemixes(ROOT) };
      });
      return send(res, 202, { ok: true, jobId: job.id });
    }
    if (url.pathname === '/api/fb-downloader/remixes/generate-shot' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const remix = getStyleRemix(ROOT, body.remixId);
      if (!remix) return send(res, 404, { ok: false, error: 'Remix plan not found.' });
      const shot = (remix.shots || []).find(s => s.id === body.shotId);
      if (!shot) return send(res, 404, { ok: false, error: `Shot not found: ${body.shotId}` });
      const prompt = String(body.prompt || shot.flowPrompt || '').trim();
      if (!prompt) return send(res, 400, { ok: false, error: 'Shot Flow prompt is empty.' });
      const model = String(body.model || remix.recommendedFlowModel || 'Omni 1.2 Flash').trim();
      const isOmni = /^omni/i.test(model);
      const resolution = isOmni ? '360p' : '720p';
      const upscale = isOmni ? 'on' : 'off';
      const outDir = path.join(styleRemixesRoot(ROOT), remix.id);
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, `${shot.id}.mp4`);
      const job = startStyleJob('remix-flow-shot', async (log) => {
        const flowProject = `ReelStyle - ${remix.remixTitle.slice(0, 32)}`;
        log(`Generating ${shot.flowClipSec}s (${remix.aspectRatio}) ${shot.id} in Google Flow (${model})...`);
        await generateVideo({
          prompt,
          outFile,
          flowProject,
          project: 'download-facebook-videos',
          aspect: remix.aspectRatio === '16:9' ? '16:9' : '9:16',
          duration: `${shot.flowClipSec}s`,
          model,
          resolution,
          upscale,
          reuseExisting: body.force !== true,
          log,
        });
        log(`Saved ${shot.id}.mp4 ✓`);
        return { remix: getStyleRemix(ROOT, remix.id), remixes: listStyleRemixes(ROOT) };
      });
      return send(res, 202, { ok: true, jobId: job.id });
    }
    if (url.pathname === '/api/fb-downloader/remixes/generate-all-shots' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const remix = getStyleRemix(ROOT, body.remixId);
      if (!remix) return send(res, 404, { ok: false, error: 'Remix plan not found.' });
      const model = String(body.model || remix.recommendedFlowModel || 'Omni 1.2 Flash').trim();
      const isOmni = /^omni/i.test(model);
      const resolution = isOmni ? '360p' : '720p';
      const upscale = isOmni ? 'on' : 'off';
      const concurrency = Math.min(6, Math.max(1, Number(body.concurrency) || 5));
      const outDir = path.join(styleRemixesRoot(ROOT), remix.id);
      fs.mkdirSync(outDir, { recursive: true });
      const job = startStyleJob('remix-flow-all', async (log) => {
        const flowProject = `ReelStyle - ${remix.remixTitle.slice(0, 32)}`;
        const pending = (remix.shots || []).filter(s => {
          const fp = path.join(outDir, `${s.id}.mp4`);
          return s.flowPrompt && !(fs.existsSync(fp) && fs.statSync(fp).size > 16384);
        });
        if (!pending.length) {
          log('All shots for this remix already exist locally!');
          return { remix: getStyleRemix(ROOT, remix.id), remixes: listStyleRemixes(ROOT) };
        }
        log(`Starting parallel Google Flow video batch: ${pending.length} shots (${concurrency} at once, ${model}, ${remix.aspectRatio})...`);
        const items = pending.map(s => ({
          id: s.id,
          label: `${s.id} (Shot ${s.index})`,
          prompt: String(s.flowPrompt).trim(),
          duration: `${Math.min(10, Math.max(3, Number(s.flowClipSec) || 3))}s`,
          outFile: path.join(outDir, `${s.id}.mp4`),
        }));
        const res = await generateVideoBatch({
          items,
          model,
          aspect: remix.aspectRatio === '16:9' ? '16:9' : '9:16',
          duration: items[0].duration,
          resolution,
          upscale,
          flowProject,
          concurrency,
          log,
        });
        log(`Parallel video batch complete: ${res.saved?.length || 0}/${pending.length} shots saved ✓`);
        return { remix: getStyleRemix(ROOT, remix.id), remixes: listStyleRemixes(ROOT) };
      });
      return send(res, 202, { ok: true, jobId: job.id });
    }
    if (url.pathname === '/api/fb-downloader/clip-vault' && req.method === 'GET') {
      return send(res, 200, { ok: true, clips: listAllSavedClips(ROOT) });
    }
    if (url.pathname === '/api/fb-downloader/remixes/reuse-clip' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const out = reuseClipForShot(ROOT, {
        targetRemixId: body.targetRemixId,
        targetShotId: body.targetShotId,
        sourceRemixId: body.sourceRemixId,
        sourceShotId: body.sourceShotId,
      });
      return send(res, 200, { ok: true, ...out });
    }
    if (url.pathname === '/api/fb-downloader/remixes/auto-fill-clips' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const out = autoFillRemixFromClips(ROOT, {
        targetRemixId: body.targetRemixId,
        sourceRemixId: body.sourceRemixId || '__all__',
        mode: body.mode || 'smart',
        onlyMissing: body.onlyMissing !== false,
      });
      return send(res, 200, { ok: true, ...out });
    }
    if (url.pathname === '/api/fb-downloader/remixes/save-overlays' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const updated = updateRemixOverlays(ROOT, body.remixId, {
        textOverlays: body.textOverlays || null,
        shotTexts: body.shotTexts || null,
      });
      return send(res, 200, { ok: true, remix: updated, remixes: listStyleRemixes(ROOT) });
    }
    if (url.pathname === '/api/fb-downloader/remixes/save-template-code' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
      const updated = saveRemixTemplateCode(ROOT, body.remixId, {
        templateCode: body.templateCode,
        templateCodeFilename: body.templateCodeFilename,
        templateCodeLanguage: body.templateCodeLanguage,
      });
      return send(res, 200, { ok: true, remix: updated, remixes: listStyleRemixes(ROOT) });
    }
    if (url.pathname === '/api/fb-downloader/remixes/render-threejs' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
      const remixId = String(body.remixId || '').trim();
      let remix = getStyleRemix(ROOT, remixId);
      if (!remix) return send(res, 404, { ok: false, error: `Remix not found: ${remixId}` });
      if (typeof body.templateCode === 'string' && body.templateCode.trim()) {
        remix = saveRemixTemplateCode(ROOT, remix.id, {
          templateCode: body.templateCode,
          templateCodeLanguage: 'html',
          templateCodeFilename: remix.templateCodeFilename || 'reel_template.html',
        });
      }
      if (!String(remix.templateCode || '').trim()) {
        return send(res, 400, { ok: false, error: 'No Three.js HTML template code saved for this episode.' });
      }
      const style = getReelStyle(ROOT, remix.styleId);
      const fps = Number(body.fps) || 30;
      const durationSec = Number(body.durationSec) || Number(style?.totalDurationSec) || Number(remix.shots?.at(-1)?.endSec) || 15;
      const useOriginalAudio = body.useOriginalAudio !== false;
      const audioPath = (useOriginalAudio && style?.audioFile)
        ? resolveStyleAudioPath(ROOT, style.audioFile)
        : '';
      const ov = body.textOverlays || remix.textOverlays || {};
      const globalOverlay = ov.globalEnabled && String(ov.globalText || '').trim()
        ? {
            enabled: true,
            text: ov.globalText,
            position: ov.globalPosition || 'top',
            style: ov.globalStyle || 'white-box',
            fontSize: ov.globalFontSize || 52,
          }
        : null;

      const templateUrl = `http://127.0.0.1:${PORT}/api/fb-downloader/remix-media/${encodeURIComponent(remix.id)}/template.html`;
      const outputPath = path.join(styleRemixesRoot(ROOT), remix.id, 'final_reel.mp4');

      const job = startStyleJob('render-threejs', async (log) => {
        await renderThreeJsTemplateToMp4({
          templateUrl,
          outputPath,
          aspectRatio: remix.aspectRatio || style?.aspectRatio || '9:16',
          durationSec,
          fps,
          audioPath,
          globalOverlay,
          log,
        });
        return { remix: getStyleRemix(ROOT, remix.id), remixes: listStyleRemixes(ROOT) };
      });
      return send(res, 202, { ok: true, jobId: job.id });
    }
    if (url.pathname === '/api/fb-downloader/remixes/stitch' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const job = startStyleJob('remix-stitch', async (log) => {
        const remix = stitchRemixReel(ROOT, body.remixId, {
          useOriginalAudio: body.useOriginalAudio !== false,
          textOverlays: body.textOverlays || null,
          shotTexts: body.shotTexts || null,
        }, log);
        return { remix, remixes: listStyleRemixes(ROOT) };
      });
      return send(res, 202, { ok: true, jobId: job.id });
    }
    if (url.pathname.startsWith('/api/fb-downloader/remixes/') && req.method === 'DELETE') {
      const id = decodeURIComponent(url.pathname.slice('/api/fb-downloader/remixes/'.length));
      deleteStyleRemix(ROOT, id);
      return send(res, 200, { ok: true, deleted: id, remixes: listStyleRemixes(ROOT) });
    }
    if (url.pathname.startsWith('/api/fb-downloader/style-audio/') && req.method === 'GET') {
      const fname = decodeURIComponent(url.pathname.slice('/api/fb-downloader/style-audio/'.length));
      const full = resolveStyleAudioPath(ROOT, fname);
      const stat = fs.statSync(full);
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': stat.size, 'Cache-Control': 'no-store' });
      return fs.createReadStream(full).pipe(res);
    }
    if (url.pathname.startsWith('/api/fb-downloader/remix-media/') && req.method === 'GET') {
      const rest = url.pathname.slice('/api/fb-downloader/remix-media/'.length).split('/');
      const remixId = decodeURIComponent(rest[0] || '');
      const fname = decodeURIComponent(rest[1] || '');
      const full = resolveRemixMediaPath(ROOT, remixId, fname);
      const stat = fs.statSync(full);
      const ext = path.extname(full).toLowerCase();
      const ctype = ext === '.mp3' ? 'audio/mpeg'
        : ext === '.html' ? 'text/html; charset=utf-8'
        : ext === '.py' ? 'text/plain; charset=utf-8'
        : 'video/mp4';
      res.writeHead(200, {
        'Content-Type': ctype,
        'Content-Length': stat.size,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
      });
      return fs.createReadStream(full).pipe(res);
    }
    if (url.pathname === '/api/fb-downloader/telegram-links' && req.method === 'GET') {
      return send(res, 200, { ok: true, ...getTelegramLinksState() });
    }
    if (url.pathname === '/api/fb-downloader/telegram-links/sync' && req.method === 'POST') {
      const out = await syncTelegramLinks();
      return send(res, 200, { ok: true, ...out });
    }
    if (url.pathname === '/api/fb-downloader/telegram-links/clear-downloaded' && req.method === 'POST') {
      const out = clearDownloadedTelegramLinks();
      return send(res, 200, { ok: true, ...out });
    }
    if (url.pathname.startsWith('/api/fb-downloader/telegram-links/') && req.method === 'DELETE') {
      const id = decodeURIComponent(url.pathname.slice('/api/fb-downloader/telegram-links/'.length));
      const out = deleteTelegramLink(id);
      return send(res, 200, { ok: true, ...out });
    }
    if (url.pathname === '/api/fb-downloader/videos' && req.method === 'GET') {
      return send(res, 200, { ok: true, videos: listDownloadedVideos() });
    }
    if (url.pathname === '/api/fb-downloader/download' && req.method === 'POST') {
      const body = await readBody(req);
      const job = startFacebookDownload({
        url: body.url,
        quality: body.quality,
        telegramLinkId: body.telegramLinkId || ''
      });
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
      return send(res, 200, {
        ok: true,
        templates: NV_TEMPLATES,
        voices: NV_VOICES,
        vault: getPublicVault(),
        projects: listNotebookProjects(ROOT),
        references: listReferenceSources(ROOT),
      });
    }
    if (p === '/references' && req.method === 'GET') {
      return send(res, 200, { ok: true, references: listReferenceSources(ROOT) });
    }
    if (p === '/vault' && req.method === 'GET') {
      return send(res, 200, { ok: true, vault: getPublicVault() });
    }
    if (p === '/vault' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
      return send(res, 200, { ok: true, vault: saveVaultSettings(body) });
    }
    if (p === '/vault/youtube' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
      return send(res, 200, { ok: true, vault: upsertYouTubeChannel(body) });
    }
    if (p.startsWith('/vault/youtube/') && req.method === 'DELETE') {
      return send(res, 200, { ok: true, vault: deleteYouTubeChannel(decodeURIComponent(p.slice('/vault/youtube/'.length))) });
    }
    if (p === '/vault/facebook' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      return send(res, 200, { ok: true, vault: upsertFacebookPage(body) });
    }
    if (p.startsWith('/vault/facebook/') && req.method === 'DELETE') {
      return send(res, 200, { ok: true, vault: deleteFacebookPage(decodeURIComponent(p.slice('/vault/facebook/'.length))) });
    }
    if (p === '/projects' && req.method === 'GET') {
      return send(res, 200, { ok: true, projects: listNotebookProjects(ROOT) });
    }
    if (p === '/projects' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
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
    const unwrapAiText = (r) => (typeof r === 'string' ? r : String(r?.text || ''));
    // 1. Claude / Gemini Browser Strategic Path Advisor (reuses open session by default!)
    if (p === '/claude-advise' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const proj = saveNotebookProject(ROOT, body);
      const provider = body.provider === 'gemini-browser' ? 'gemini-browser' : 'claude-browser';
      const reuseSession = body.freshSession !== true;
      const job = startNotebookJob('claude-advise', async (log) => {
        const prompt = buildClaudeAdvicePrompt(proj, ROOT);
        log(`Using ${provider === 'gemini-browser' ? 'Gemini Browser' : 'Claude Browser'} (${reuseSession ? 'continuing open session' : 'fresh chat'}) with ${proj.selectedReferences?.length || 0} selected reference(s)...`);
        const rawRes = provider === 'gemini-browser'
          ? await callGeminiInBrowser({ prompt, reuseSession, sessionUrl: proj.geminiSessionUrl || '', log })
          : await callClaudeInBrowser({ prompt, reuseSession, sessionUrl: proj.claudeSessionUrl || '', log });
        const raw = unwrapAiText(rawRes);
        const advice = extractJsonFromText(raw);
        log(`Recommended: ${advice.recommendedTemplate} — "${advice.suggestedTitle}" (${advice.suggestedFlowClips?.length || 0} Flow AI clips)`);
        const sessionPatch = provider === 'gemini-browser'
          ? { geminiSessionUrl: rawRes?.url || proj.geminiSessionUrl || '' }
          : { claudeSessionUrl: rawRes?.url || proj.claudeSessionUrl || '' };
        return saveNotebookProject(ROOT, { id: proj.id, claudeAdvice: advice, ...sessionPatch });
      });
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    // 2. Gemini / Claude Browser: Script, Chapters & 3-10s Google Flow AI Video Clips Planner
    if (p === '/gemini-plan' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const proj = saveNotebookProject(ROOT, body);
      const provider = ['claude-browser', 'gemini-browser'].includes(body.provider) ? body.provider : (proj.scriptEngine || 'gemini-browser');
      const reuseSession = body.freshSession !== true;
      const job = startNotebookJob('gemini-plan', async (log) => {
        const prompt = buildGeminiPlanPrompt(proj, ROOT);
        log(`Using ${provider === 'claude-browser' ? 'Claude Browser' : 'Gemini Browser'} (${reuseSession ? 'continuing open session' : 'fresh chat'}) with ${proj.selectedReferences?.length || 0} reference(s)...`);
        const rawRes = provider === 'claude-browser'
          ? await callClaudeInBrowser({ prompt, reuseSession, sessionUrl: proj.claudeSessionUrl || '', log })
          : await callGeminiInBrowser({ prompt, reuseSession, sessionUrl: proj.geminiSessionUrl || '', log });
        const raw = unwrapAiText(rawRes);
        const plan = extractJsonFromText(raw);
        log(`Generated ${plan.chapters?.length || 0} chapters, ${plan.cinemaImages?.length || 0} documentary stills, and ${plan.flowClips?.length || 0} Google Flow AI clips.`);
        const sessionPatch = provider === 'claude-browser'
          ? { claudeSessionUrl: rawRes?.url || proj.claudeSessionUrl || '' }
          : { geminiSessionUrl: rawRes?.url || proj.geminiSessionUrl || '' };
        return saveNotebookProject(ROOT, {
          id: proj.id,
          title: plan.title || proj.title,
          notes: plan.description || proj.notes,
          chapters: Array.isArray(plan.chapters) ? plan.chapters : proj.chapters,
          flowClips: Array.isArray(plan.flowClips) ? plan.flowClips : proj.flowClips,
          cinemaImages: Array.isArray(plan.cinemaImages) ? plan.cinemaImages : proj.cinemaImages,
          archivalQueries: Array.isArray(plan.archivalQueries) ? plan.archivalQueries : proj.archivalQueries,
          ...sessionPatch,
        });
      });
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    // 3. Gemini TTS Narration + Word-Level Timestamps
    if (p === '/generate-narration' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
      const proj = saveNotebookProject(ROOT, body);
      const job = startNotebookJob('narration', async (log) => generateProjectNarration(ROOT, proj.id, log));
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    // 4. Generate Short 3-10s Google Flow AI Video Clip (Defaults to Omni 1.2 Flash, direct 720p save)
    if (p === '/generate-flow-clip' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const proj = loadNotebookProject(ROOT, body.projectId);
      if (!proj) return send(res, 404, { ok: false, error: 'Project not found.' });
      const clipId = String(body.clipId || 'clip_01').replace(/[^a-zA-Z0-9_-]/g, '');
      const prompt = String(body.prompt || '').trim();
      if (!prompt) return send(res, 400, { ok: false, error: 'Flow clip prompt is required.' });
      const outDir = path.join(nvProjectDir(ROOT, proj.id), 'flow_clips');
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, `${clipId}.mp4`);
      const durSec = Math.min(10, Math.max(3, Number(body.durationSec) || 6));
      const model = String(body.model || 'Omni 1.2 Flash').trim();
      const isOmni = /^omni/i.test(model);
      const resolution = isOmni ? '360p' : '720p';
      const upscale = isOmni ? 'on' : 'off';
      const job = startNotebookJob('flow-clip', async (log) => {
        if (body.force !== true && fs.existsSync(outFile) && fs.statSync(outFile).size > 16384) {
          log(`Clip flow_clips/${clipId}.mp4 already exists locally — skipping regeneration ✓`);
          return loadNotebookProject(ROOT, proj.id);
        }
        const flowProject = `NotebookVideos - ${proj.title.slice(0, 32)}`;
        log(`Generating ${durSec}s 16:9 Google Flow clip ${clipId} (${model}, ${resolution}${upscale === 'on' ? ' -> upscale 720p on download' : ''}) in "${flowProject}"...`);
        await generateVideo({
          prompt,
          outFile,
          flowProject,
          project: 'notebook-videos',
          aspect: '16:9',
          duration: `${durSec}s`,
          model,
          resolution,
          upscale,
          reuseExisting: body.force !== true,
          log,
        });
        log(`Saved Flow AI clip -> flow_clips/${clipId}.mp4`);
        return loadNotebookProject(ROOT, proj.id);
      });
      return send(res, 202, { ok: true, jobId: job.id });
    }
    // 4b. Batch Generate All Missing 3-10s Google Flow AI Video Clips (Resilient: 1 retry + continues on error)
    if (p === '/generate-all-flow-clips' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
      const proj = saveNotebookProject(ROOT, body);
      const outDir = path.join(nvProjectDir(ROOT, proj.id), 'flow_clips');
      fs.mkdirSync(outDir, { recursive: true });
      const model = String(body.model || 'Omni 1.2 Flash').trim();
      const isOmni = /^omni/i.test(model);
      const resolution = isOmni ? '360p' : '720p';
      const upscale = isOmni ? 'on' : 'off';
      const pending = (proj.flowClips || []).filter(cl => {
        const id = String(cl.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
        const fp = path.join(outDir, `${id}.mp4`);
        return id && String(cl.prompt || '').trim() && !(fs.existsSync(fp) && fs.statSync(fp).size > 16384);
      });
      const job = startNotebookJob('flow-clips-batch', async (log) => {
        if (!pending.length) {
          log('All planned Google Flow AI video clips already exist locally (or have empty prompts)!');
          return loadNotebookProject(ROOT, proj.id);
        }
        const flowProject = `NotebookVideos - ${proj.title.slice(0, 32)}`;
        const concurrency = Math.min(6, Math.max(1, Number(body.concurrency) || 5));
        log(`Starting parallel Google Flow video batch: ${pending.length} clip(s) (${concurrency} at once, ${model})...`);
        const items = pending.map(cl => {
          const clipId = String(cl.id).replace(/[^a-zA-Z0-9_-]/g, '');
          const durSec = Math.min(10, Math.max(3, Number(cl.durationSec) || 6));
          return {
            id: clipId,
            label: `${clipId} (Ch ${cl.chapter || 1})`,
            prompt: String(cl.prompt).trim(),
            duration: `${durSec}s`,
            outFile: path.join(outDir, `${clipId}.mp4`),
          };
        });
        const res = await generateVideoBatch({
          items,
          model,
          aspect: '16:9',
          duration: items[0].duration,
          resolution,
          upscale,
          flowProject,
          concurrency,
          log,
        });
        log(`Parallel batch complete: ${res.saved?.length || 0}/${pending.length} clips saved ✓`);
        return loadNotebookProject(ROOT, proj.id);
      });
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    // 4c. Search Real Archival / Public Photos (Wikimedia Commons / Wikipedia / Openverse) for a Cinema Still
    if (p === '/search-real-image' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const query = String(body.query || '').trim();
      const fallbackQuery = String(body.fallbackQuery || '').trim();
      if (!query && !fallbackQuery) return send(res, 400, { ok: false, error: 'Search query is required.' });
      const result = await searchPublicArchiveImages(query || fallbackQuery, {
        fallbackQuery,
        limit: Math.min(20, Math.max(4, Number(body.limit) || 12)),
      });
      return send(res, 200, { ok: true, ...result });
    }
    // 4d. Download & Save a Chosen Real Photo for a Cinema Still (+ auto-zip <slug>_images.zip)
    if (p === '/save-real-image' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const out = await downloadCinemaRealImage(ROOT, body.projectId, body.imgId, body.imageUrl, {
        attribution: body.attribution || body.source || 'Public Archive',
      });
      return send(res, 200, { ok: true, ...out });
    }
    // 4e. Auto-Fetch Best Real Archival Photos for All source="real" Cinema Stills (+ zip)
    if (p === '/fetch-all-real-images' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
      const proj = saveNotebookProject(ROOT, body);
      const job = startNotebookJob('fetch-real-images', async (log) =>
        autoFetchAllRealCinemaImages(ROOT, proj.id, log, { force: body.force === true })
      );
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    // 4f. Generate a Single 16:9 Google Flow AI Documentary Still (+ auto-zip)
    if (p === '/generate-flow-image' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const proj = loadNotebookProject(ROOT, body.projectId);
      if (!proj) return send(res, 404, { ok: false, error: 'Project not found.' });
      const imgId = String(body.imgId || 'img_01').replace(/[^a-zA-Z0-9_-]/g, '_');
      const prompt = String(body.prompt || '').trim();
      if (!prompt) return send(res, 400, { ok: false, error: 'Flow image prompt is required.' });
      const outDir = path.join(nvProjectDir(ROOT, proj.id), 'flow_images');
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, `${imgId}.jpg`);
      const job = startNotebookJob('flow-image', async (log) => {
        const flowProject = `NotebookVideos - ${proj.title.slice(0, 32)}`;
        const preferredAccount = typeof body.preferredAccount === 'string' && body.preferredAccount.trim()
          ? body.preferredAccount.trim()
          : 'mukesh.inaruwa@gmail.com';
        const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : 'Nano Banana 3';
        log(`Generating 16:9 Google Flow still ${imgId} in "${flowProject}" (${model}, ${preferredAccount})...`);
        await generateImage({
          prompt,
          outFile,
          flowProject,
          project: 'notebook-videos',
          model,
          aspect: '16:9',
          preferredAccount,
          log,
        });
        const zip = zipProjectCinemaImages(ROOT, proj.id);
        log(`Saved flow_images/${imgId}.jpg & updated ${zip.zipFile} (${zip.count} images, ${zip.sizeMb} MB)`);
        return loadNotebookProject(ROOT, proj.id);
      });
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    // 4g. Batch Generate All Missing source="flow" 16:9 Google Flow AI Documentary Stills (+ auto-zip)
    if (p === '/generate-all-flow-images' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
      const proj = saveNotebookProject(ROOT, body);
      const outDir = path.join(nvProjectDir(ROOT, proj.id), 'flow_images');
      fs.mkdirSync(outDir, { recursive: true });
      const existingStems = new Set(fs.readdirSync(outDir).map(f => path.parse(f).name));
      const pending = (proj.cinemaImages || []).filter(img => {
        if (img.source !== 'flow') return false;
        if (!String(img.prompt || '').trim()) return false;
        return body.force === true || !existingStems.has(img.id);
      });
      const job = startNotebookJob('flow-images-batch', async (log) => {
        if (!pending.length) {
          const zip = zipProjectCinemaImages(ROOT, proj.id);
          log(`All planned Google Flow AI stills already exist locally! Zip: ${zip.zipFile} (${zip.count} images, ${zip.sizeMb} MB)`);
          return loadNotebookProject(ROOT, proj.id);
        }
        const flowProject = `NotebookVideos - ${proj.title.slice(0, 32)}`;
        const preferredAccount = typeof body.preferredAccount === 'string' && body.preferredAccount.trim()
          ? body.preferredAccount.trim()
          : 'mukesh.inaruwa@gmail.com';
        const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : 'Nano Banana 3';
        log(`Batch generating ${pending.length} 16:9 Google Flow stills in "${flowProject}" (${model}, ${preferredAccount})...`);
        const items = pending.map(img => ({
          day: img.id,
          prompt: String(img.prompt).trim(),
          outFile: path.join(outDir, `${img.id}.jpg`),
        }));
        await generateImageBatch({
          items,
          flowProject,
          project: 'notebook-videos',
          model,
          aspect: '16:9',
          preferredAccount,
          log,
        });
        const zip = zipProjectCinemaImages(ROOT, proj.id);
        log(`Flow stills batch complete! Updated ${zip.zipFile} (${zip.count} images, ${zip.sizeMb} MB)`);
        return loadNotebookProject(ROOT, proj.id);
      });
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    // 4h. Manually Zip All Saved Documentary Stills into <slug>_images.zip for 1-file Google Drive Sync
    if (p === '/zip-images' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const zip = zipProjectCinemaImages(ROOT, body.projectId);
      return send(res, 200, { ok: true, zip, project: loadNotebookProject(ROOT, body.projectId) });
    }
    // 5. Claude + Gemini Browser: Build Bespoke 4K Colab Notebook + Pre-Configured YouTube & Facebook Uploaders
    if (p === '/gemini-build-notebook' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
      const proj = saveNotebookProject(ROOT, body);
      const pastedVisualCode = typeof body.pastedVisualCode === 'string' ? body.pastedVisualCode.trim() : '';
      const isCinemaKinetics = proj.templateId === 'cinema-kinetics-4k';
      const useBrowser = !isCinemaKinetics && !pastedVisualCode && body.skipGeminiVisualPass !== true;
      const reuseSession = body.freshSession !== true;
      const engine = ['hybrid', 'claude-browser', 'gemini-browser'].includes(body.builderEngine) ? body.builderEngine : (proj.builderEngine || 'hybrid');
      const job = startNotebookJob('build-notebook', async (log) => {
        let visualCode = pastedVisualCode || proj.geminiVisualCode || '';
        let bespokeJs = proj.bespokeSceneCode || '';
        let claudeSessionUrl = proj.claudeSessionUrl || '';
        let geminiSessionUrl = proj.geminiSessionUrl || '';
        if (pastedVisualCode) {
          log(`Importing pasted Claude/Gemini visual response (${pastedVisualCode.length} chars) — no browser AI re-run...`);
          const parsedJs = extractBespokeJsFromText(pastedVisualCode);
          if (parsedJs) {
            bespokeJs = parsedJs;
            log(`✓ Validated pasted bespoke Three.js scene module (${parsedJs.length} chars)`);
          } else {
            log('Parsed visual JSON spec from pasted response (no custom JS block or fallback used).');
          }
          saveNotebookProject(ROOT, { id: proj.id, geminiVisualCode: visualCode, bespokeSceneCode: bespokeJs });
        } else if (useBrowser) {
          const prompt = buildGeminiVisualCodePrompt(proj, ROOT);
          if (engine === 'claude-browser') {
            log(`Using Claude Browser (${reuseSession ? 'continuing open session' : 'fresh chat'}, ${proj.selectedReferences?.length || 0} ref(s)) to author bespoke 3D/GLSL scenes + visual spec...`);
            const cRes = await callClaudeInBrowser({ prompt, reuseSession, sessionUrl: claudeSessionUrl, preserveCodeBlocks: true, log });
            visualCode = unwrapAiText(cRes);
            if (cRes?.url) claudeSessionUrl = cRes.url;
          } else if (engine === 'gemini-browser') {
            log(`Using Gemini Browser (${reuseSession ? 'continuing open session' : 'fresh chat'}, ${proj.selectedReferences?.length || 0} ref(s)) to author bespoke 3D/GLSL scenes + visual spec...`);
            const gRes = await callGeminiInBrowser({ prompt, reuseSession, sessionUrl: geminiSessionUrl, log });
            visualCode = unwrapAiText(gRes);
            if (gRes?.url) geminiSessionUrl = gRes.url;
          } else {
            // Hybrid: Gemini Browser designs visual spec & chapter staging -> Claude Browser authors bespoke Three.js/GLSL code
            log(`Hybrid Pass 1/2: Using Gemini Browser (${reuseSession ? 'continuing open session' : 'fresh chat'}) for visual direction & chapter spec...`);
            const gRes = await callGeminiInBrowser({ prompt, reuseSession, sessionUrl: geminiSessionUrl, log });
            const geminiRaw = unwrapAiText(gRes);
            if (gRes?.url) geminiSessionUrl = gRes.url;
            log(`Hybrid Pass 2/2: Using Claude Browser (${reuseSession ? 'continuing open session' : 'fresh chat'}) to refine & author bespoke Three.js/GLSL chapter scenes...`);
            const claudeRefinePrompt = [
              prompt,
              '',
              '=== GEMINI BROWSER VISUAL DRAFT TO ENHANCE & CODE ===',
              geminiRaw.slice(0, 6000),
              '=== END DRAFT ===',
              'Preserve the best chapter palettes/bullets in the ```json``` block and write rich, bug-free bespoke 3D scene code in the ```javascript``` block.',
            ].join('\n');
            const cRes = await callClaudeInBrowser({ prompt: claudeRefinePrompt, reuseSession, sessionUrl: claudeSessionUrl, log });
            visualCode = unwrapAiText(cRes);
            if (cRes?.url) claudeSessionUrl = cRes.url;
          }
          const parsedJs = extractBespokeJsFromText(visualCode);
          if (parsedJs) {
            bespokeJs = parsedJs;
            log(`✓ Validated bespoke Three.js scene module (${parsedJs.length} chars)`);
          } else {
            log('Using structured visual spec + procedural 3D motifs (no custom JS override returned or syntax skipped).');
          }
          saveNotebookProject(ROOT, { id: proj.id, geminiVisualCode: visualCode, bespokeSceneCode: bespokeJs, claudeSessionUrl, geminiSessionUrl });
        }
        log('Assembling AST-validated 4K Colab notebook (with 3-10s Flow AI clip compositor) + YouTube & Facebook publishers...');
        const updated = assembleProjectNotebooks(ROOT, proj.id, visualCode);
        log(`Built: ${updated.assets.mainNotebookFile}, ${updated.assets.youtubeUploaderFile}, ${updated.assets.facebookUploaderFile}`);
        return updated;
      });
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    // 5b. Relook: read the latest finished response already standing on the open Claude/Gemini tab without re-sending!
    if (p === '/relook' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
      const proj = saveNotebookProject(ROOT, body);
      const mode = ['advise', 'plan', 'build'].includes(body.mode) ? body.mode : 'build';
      const provider = body.provider === 'gemini-browser' ? 'gemini-browser' : 'claude-browser';
      const job = startNotebookJob(`relook-${mode}`, async (log) => {
        log(`👁️ Relooking open ${provider === 'gemini-browser' ? 'Gemini' : 'Claude'} Chrome tab for ${mode} response...`);
        const res = provider === 'gemini-browser'
          ? await readLatestGeminiResponse({ sessionUrl: proj.geminiSessionUrl || '', preserveCodeBlocks: mode === 'build', log })
          : await readLatestClaudeResponse({ sessionUrl: proj.claudeSessionUrl || '', preserveCodeBlocks: mode === 'build', log });
        const raw = unwrapAiText(res);
        const sessionPatch = provider === 'gemini-browser'
          ? { geminiSessionUrl: res?.url || proj.geminiSessionUrl || '' }
          : { claudeSessionUrl: res?.url || proj.claudeSessionUrl || '' };
        if (mode === 'advise') {
          const advice = extractJsonFromText(raw);
          log(`✓ Relook imported Path Advice: "${advice.suggestedTitle || advice.recommendedTemplate}"`);
          return saveNotebookProject(ROOT, { id: proj.id, claudeAdvice: advice, ...sessionPatch });
        }
        if (mode === 'plan') {
          const plan = extractJsonFromText(raw);
          log(`✓ Relook imported ${plan.chapters?.length || 0} chapters, ${plan.cinemaImages?.length || 0} stills, and ${plan.flowClips?.length || 0} Flow AI clips.`);
          return saveNotebookProject(ROOT, {
            id: proj.id,
            title: plan.title || proj.title,
            notes: plan.description || proj.notes,
            chapters: Array.isArray(plan.chapters) ? plan.chapters : proj.chapters,
            flowClips: Array.isArray(plan.flowClips) ? plan.flowClips : proj.flowClips,
            cinemaImages: Array.isArray(plan.cinemaImages) ? plan.cinemaImages : proj.cinemaImages,
            archivalQueries: Array.isArray(plan.archivalQueries) ? plan.archivalQueries : proj.archivalQueries,
            ...sessionPatch,
          });
        }
        // mode === 'build'
        const parsedJs = extractBespokeJsFromText(raw);
        if (parsedJs) log(`✓ Validated bespoke Three.js scene module from open tab (${parsedJs.length} chars)`);
        saveNotebookProject(ROOT, { id: proj.id, geminiVisualCode: raw, bespokeSceneCode: parsedJs || proj.bespokeSceneCode || '', ...sessionPatch });
        const updated = assembleProjectNotebooks(ROOT, proj.id, raw);
        log(`✓ Relook built: ${updated.assets.mainNotebookFile}, ${updated.assets.youtubeUploaderFile}, ${updated.assets.facebookUploaderFile}`);
        return updated;
      });
      return send(res, 202, { ok: true, jobId: job.id, projectId: proj.id });
    }
    if (p === '/open-folder' && req.method === 'POST') {
      const body = (await readBody(req, 1e5)) || {};
      const dir = nvProjectDir(ROOT, body.id);
      openInExplorer(dir);
      return send(res, 200, { ok: true, dir });
    }
    // 6. Sync Project Folder (Notebooks + Audio + Captions + Flow Clips) to Google Drive
    if (p === '/sync-drive' && req.method === 'POST') {
      const body = (await readBody(req, 5e5)) || {};
      const projectId = String(body.id || body.projectId || '').trim();
      if (!projectId) return send(res, 400, { ok: false, error: 'Project id is required.' });
      const job = startNotebookJob('sync-drive', async (log) => syncProjectToDrive(ROOT, projectId, log));
      return send(res, 202, { ok: true, jobId: job.id, projectId });
    }
    // 7. Open & Run Colab Notebook in Chrome Debug Browser (CDP)
    if (p === '/colab/run' && req.method === 'POST') {
      const body = (await readBody(req, 5e5)) || {};
      const colabUrl = String(body.colabUrl || '').trim();
      const runtime = String(body.runtime || 'T4').trim();
      const autoRun = body.autoRun !== false;
      const changeRuntime = body.changeRuntime !== false;
      const job = startNotebookJob('colab-run', async (log) => openAndRunColabInDebugBrowser({ colabUrl, runtime, autoRun, changeRuntime, log }));
      return send(res, 202, { ok: true, jobId: job.id });
    }
    // 8. Live Colab Debug Browser Controls (focus, run_all, interrupt, disconnect, change_runtime)
    if (p === '/colab/control' && req.method === 'POST') {
      const body = (await readBody(req, 5e5)) || {};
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
      const body = (await readBody(req, 5e5)) || {};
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
      const body = (await readBody(req, 1e6)) || {};
      const out = upsertPlannerTopic(body);
      return send(res, 200, { ok: true, ...out });
    }
    if (p === '/topics/bulk' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const out = bulkAddTopics(body.channelId, body.topics, {
        aiProvider: body.aiProvider || 'manual',
        defaultStatus: body.defaultStatus || 'idea'
      });
      return send(res, 200, { ok: true, ...out });
    }
    if (p.startsWith('/topics/') && p.endsWith('/duplicate') && req.method === 'POST') {
      const id = decodeURIComponent(p.slice('/topics/'.length, -'/duplicate'.length));
      const body = (await readBody(req, 2e5)) || {};
      const out = duplicateTopicToChannel(id, body.targetChannelId);
      return send(res, 200, { ok: true, ...out });
    }
    if (p.startsWith('/topics/') && req.method === 'DELETE') {
      const id = decodeURIComponent(p.slice('/topics/'.length));
      const out = deletePlannerTopic(id);
      return send(res, 200, { ok: true, ...out });
    }
    if (p === '/browser/open' && req.method === 'POST') {
      const body = (await readBody(req, 2e5)) || {};
      const targets = Array.isArray(body.targets) ? body.targets : ['chatgpt', 'claude', 'gemini'];
      const out = await queue.enqueue({
        mode: 'open-ai-tabs',
        targets,
        log: m => console.log(`[topic-planner:open-tabs] ${m}`)
      });
      return send(res, 200, { ok: true, ...out });
    }
    if (p === '/ai/generate' && req.method === 'POST') {
      const body = (await readBody(req, 5e5)) || {};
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
      const body = (await readBody(req, 5e5)) || {};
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
      const body = (await readBody(req, 5e5)) || {};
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
      const body = (await readBody(req, 5e6)) || {};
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
    if (url.pathname === '/api/nepal-map-studio/s2/episodes') {
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Use GET.' });
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const s2Dir = path.resolve(studioRoot, 'stories_s2');
      fs.mkdirSync(s2Dir, { recursive: true });
      const files = fs.readdirSync(s2Dir).filter(f => f.endsWith('.json')).sort();
      const episodes = files.map((f, idx) => {
        try {
          const obj = JSON.parse(fs.readFileSync(path.join(s2Dir, f), 'utf8'));
          return {
            storyFile: `stories_s2/${f}`,
            id: obj.id || f.replace(/\.json$/, ''),
            episode: Number(obj.episode || idx + 1),
            title_ne: obj.title_ne || f,
            subtitle_en: obj.subtitle_en || '',
            beatCount: Array.isArray(obj.beats) ? obj.beats.length : 0,
          };
        } catch {
          return { storyFile: `stories_s2/${f}`, id: f.replace(/\.json$/, ''), episode: idx + 1, title_ne: f, beatCount: 0 };
        }
      }).sort((a, b) => a.episode - b.episode);
      return send(res, 200, { ok: true, episodes });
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
      const storiesS2Root = path.resolve(studioRoot, 'stories_s2');
      const targetPath = path.resolve(studioRoot, rawRel.replace(/^\/+/, ''));
      const inAllowedDir = targetPath.startsWith(storiesRoot + path.sep) || targetPath.startsWith(storiesS2Root + path.sep);
      if (!inAllowedDir || !targetPath.endsWith('.json')) {
        return send(res, 400, { ok: false, error: 'Invalid story file path.' });
      }
      if (!body.story || typeof body.story !== 'object' || !Array.isArray(body.story.beats)) {
        return send(res, 400, { ok: false, error: 'Story JSON must contain a beats array.' });
      }
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, JSON.stringify(body.story, null, 2) + '\n', 'utf8');
      return send(res, 200, { ok: true, saved: path.relative(studioRoot, targetPath).replace(/\\/g, '/') });
    }
    if (url.pathname === '/api/nepal-map-studio/search-photos') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 1e6);
      const query = String(body.query || '').trim();
      const lat = typeof body.lat === 'number' && Number.isFinite(body.lat) ? body.lat : null;
      const lon = typeof body.lon === 'number' && Number.isFinite(body.lon) ? body.lon : null;
      const mode = String(body.mode || 'auto').trim(); // 'auto' | 'text' | 'geo'
      const limit = Math.max(1, Math.min(20, Number(body.limit || 12)));
      const UA = 'NepalMapStudio/1.0 (https://github.com/nepal-map-studio; educational geography videos)';
      const BAD_RE = /(map|flag|coat[ _]of[ _]arms|emblem|seal|logo|icon|locator|diagram|chart|graph|location|administrative|district[s]?[ _]of|outline|svg|pdf|djvu|ogg|webm|mp4|wav|tif|tiff|signature|stamp|coin|banknote|route|blank|political|relief|topo|dem|elevation)/i;
      const stripHtml = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

      const formatPage = (p, sourceTag) => {
        const title = String(p.title || '');
        const info = (p.imageinfo || [])[0];
        if (!info) return null;
        const mime = String(info.mime || '').toLowerCase();
        if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mime)) return null;
        const w = Number(info.width || 0), h = Number(info.height || 0);
        if (w < 450 || h < 300) return null;
        const aspect = w / Math.max(1, h);
        if (aspect < 0.45 || aspect > 2.8) return null;
        if (BAD_RE.test(title)) return null;
        const meta = info.extmetadata || {};
        let artist = stripHtml(meta.Artist?.value || '');
        if (artist.length > 48) artist = artist.slice(0, 45).trim() + '...';
        const lic = stripHtml(meta.LicenseShortName?.value || '') || 'CC / Wikimedia';
        const credit = artist ? `${artist} (${lic})` : `Wikimedia Commons (${lic})`;
        const cleanTitle = title.replace(/^File:/, '').replace(/\.[a-zA-Z0-9]{2,5}$/, '').replace(/_/g, ' ').trim();
        const urlVal = info.thumburl || info.url;
        return { title: cleanTitle, thumbUrl: urlVal, url: urlVal, origUrl: info.url || urlVal, width: w, height: h, credit, license: lic, source: sourceTag };
      };

      const fetchCommons = async (paramsObj, sourceTag) => {
        try {
          const qs = new URLSearchParams({ action: 'query', format: 'json', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1200', ...paramsObj });
          const r = await fetch(`https://commons.wikimedia.org/w/api.php?${qs.toString()}`, { headers: { 'User-Agent': UA } });
          if (!r.ok) return [];
          const data = await r.json();
          const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index ?? 999) - (b.index ?? 999));
          return pages.map(p => formatPage(p, sourceTag)).filter(Boolean);
        } catch { return []; }
      };

      const out = [];
      const seen = new Set();
      const pushUnique = arr => {
        for (const it of arr) {
          if (!it?.url || seen.has(it.url)) continue;
          seen.add(it.url);
          out.push(it);
        }
      };

      if (mode !== 'geo' && query) {
        const qNepal = /nepal/i.test(query) ? query : `${query} Nepal`;
        pushUnique(await fetchCommons({ generator: 'search', gsrsearch: `filetype:bitmap ${qNepal}`, gsrnamespace: '6', gsrlimit: '24' }, 'wikimedia-search'));
        if (out.length < limit && qNepal !== query) {
          pushUnique(await fetchCommons({ generator: 'search', gsrsearch: `filetype:bitmap ${query}`, gsrnamespace: '6', gsrlimit: '18' }, 'wikimedia-search'));
        }
        // Optional Pexels / Unsplash if env keys are configured
        const pexelsKey = (process.env.PEXELS_API_KEY || '').trim();
        if (pexelsKey && out.length < limit) {
          try {
            const pr = await fetch(`https://api.pexels.com/v1/search?query=${encodeURIComponent(qNepal)}&per_page=6`, { headers: { Authorization: pexelsKey, 'User-Agent': UA } });
            if (pr.ok) {
              const pd = await pr.json();
              pushUnique((pd.photos || []).map(p => ({
                title: p.alt || query,
                thumbUrl: p.src?.medium || p.src?.large,
                url: p.src?.large2x || p.src?.large || p.src?.original,
                origUrl: p.src?.original || p.src?.large,
                width: Number(p.width || 1200),
                height: Number(p.height || 800),
                credit: `${p.photographer || 'Pexels'} (Pexels Free)`,
                license: 'Pexels License',
                source: 'pexels',
              })));
            }
          } catch {}
        }
        const unsplashKey = (process.env.UNSPLASH_ACCESS_KEY || '').trim();
        if (unsplashKey && out.length < limit) {
          try {
            const ur = await fetch(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(qNepal)}&per_page=6`, { headers: { Authorization: `Client-ID ${unsplashKey}`, 'User-Agent': UA } });
            if (ur.ok) {
              const ud = await ur.json();
              pushUnique((ud.results || []).map(p => ({
                title: p.alt_description || p.description || query,
                thumbUrl: p.urls?.small || p.urls?.regular,
                url: p.urls?.regular || p.urls?.full,
                origUrl: p.urls?.full || p.urls?.regular,
                width: Number(p.width || 1200),
                height: Number(p.height || 800),
                credit: `${p.user?.name || 'Unsplash'} (Unsplash Free)`,
                license: 'Unsplash License',
                source: 'unsplash',
              })));
            }
          } catch {}
        }
      }

      if (mode !== 'text' && lat !== null && lon !== null && (mode === 'geo' || out.length < limit)) {
        pushUnique(await fetchCommons({ generator: 'geosearch', ggscoord: `${lat.toFixed(5)}|${lon.toFixed(5)}`, ggsradius: '10000', ggsnamespace: '6', ggslimit: '24' }, 'wikimedia-geo'));
      }

      return send(res, 200, { ok: true, photos: out.slice(0, limit) });
    }
    if (url.pathname === '/api/nepal-map-studio/save-photo') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 15e6);
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const photosDir = path.resolve(studioRoot, 'photos');
      fs.mkdirSync(photosDir, { recursive: true });
      const safeSlug = String(body.filenameHint || 'place').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase().slice(0, 40) || 'place';

      if (typeof body.dataUrl === 'string' && body.dataUrl.startsWith('data:image/')) {
        const m = body.dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
        if (!m) return send(res, 400, { ok: false, error: 'Unsupported image format. Use PNG, JPG, or WebP.' });
        const ext = m[1].toLowerCase() === 'jpeg' ? '.jpg' : `.${m[1].toLowerCase()}`;
        const buf = Buffer.from(m[2], 'base64');
        const hash = createHash('sha1').update(buf).digest('hex').slice(0, 10);
        const fname = `${safeSlug}_${hash}${ext}`;
        fs.writeFileSync(path.join(photosDir, fname), buf);
        return send(res, 200, { ok: true, localUrl: `photos/${fname}` });
      }

      const remoteUrl = String(body.url || '').trim();
      if (!/^https?:\/\//i.test(remoteUrl)) {
        return send(res, 400, { ok: false, error: 'Provide a valid http(s) url or image dataUrl.' });
      }
      const UA = 'NepalMapStudio/1.0 (https://github.com/nepal-map-studio; educational geography videos)';
      const r = await fetch(remoteUrl, { headers: { 'User-Agent': UA } });
      if (!r.ok) return send(res, 502, { ok: false, error: `Failed to download image (${r.status}).` });
      const ct = String(r.headers.get('content-type') || '').toLowerCase();
      let ext = '.jpg';
      if (ct.includes('png')) ext = '.png';
      else if (ct.includes('webp')) ext = '.webp';
      const buf = Buffer.from(await r.arrayBuffer());
      const hash = createHash('sha1').update(remoteUrl).digest('hex').slice(0, 10);
      const fname = `${safeSlug}_${hash}${ext}`;
      fs.writeFileSync(path.join(photosDir, fname), buf);
      return send(res, 200, { ok: true, localUrl: `photos/${fname}` });
    }
    if (url.pathname === '/api/nepal-map-studio/auto-fetch-photos') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 5e6);
      const rawRel = typeof body.storyFile === 'string' ? body.storyFile.trim() : 'stories/geographical_nicknames.json';
      const overwrite = Boolean(body.overwrite);
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const storiesRoot = path.resolve(studioRoot, 'stories');
      const photosDir = path.resolve(studioRoot, 'photos');
      const targetPath = path.resolve(studioRoot, rawRel.replace(/^\/+/, ''));
      if (!targetPath.startsWith(storiesRoot + path.sep) || !targetPath.endsWith('.json')) {
        return send(res, 400, { ok: false, error: 'Invalid story file path.' });
      }
      const storyObj = (body.story && typeof body.story === 'object' && Array.isArray(body.story.beats))
        ? body.story
        : (fs.existsSync(targetPath) ? JSON.parse(fs.readFileSync(targetPath, 'utf8')) : null);
      if (!storyObj || !Array.isArray(storyObj.beats)) {
        return send(res, 400, { ok: false, error: 'Valid story JSON with beats is required.' });
      }

      // Collect target beats (skip hook/outro, and skip beats that already have photos unless overwrite=true)
      const targetBeats = [];
      storyObj.beats.forEach((b, idx) => {
        const kind = String(b.kind || '').toLowerCase();
        if (kind === 'hook' || kind === 'outro') return;
        if (!overwrite && Array.isArray(b.photos) && b.photos.length > 0) return;
        targetBeats.push({
          beatIndex: idx,
          id: b.id || `beat_${idx}`,
          nickname: b.nickname || b.headline || '',
          target: b.target || '',
          narration: String(b.narration || '').slice(0, 180),
          districts: b.highlight_districts || [],
          pins: (b.pins || []).slice(0, 2).map(p => ({ ne: p.ne, en: p.en, lat: p.lat, lon: p.lon })),
        });
      });

      if (!targetBeats.length) {
        return send(res, 200, { ok: true, story: storyObj, updatedCount: 0, skippedCount: storyObj.beats.length, aiUsed: false, message: 'All beats already have photos.' });
      }

      // 1 single Gemini API call to direct the best Wikimedia Commons photo query for every beat
      let aiDirectives = [];
      let aiUsed = false;
      const aiPrompt = [
        'You are the Visual Director for a Nepali geography map video ("Nepal Map Studio").',
        'For each beat below, decide the single BEST photographic English search query for Wikimedia Commons to find a real, iconic, scenic landmark or place photo of that exact Nepali location.',
        'Rules:',
        '- Return ONLY a valid JSON array (no markdown fences, no commentary).',
        '- Each item must have: {"beatIndex": number, "skip": boolean, "query": string, "fallbackQuery": string, "caption": string}',
        '- "query" must be 2-5 concise English words that work great on Wikimedia Commons (e.g. "Mustang Valley Nepal", "Phewa Lake Pokhara Nepal", "Janaki Mandir Janakpur", "Jiri Dolakha Nepal", "Rara Lake Nepal", "Koshi Tappu Nepal").',
        '- "fallbackQuery" must be a slightly broader English place name in Nepal in case the specific landmark has no photo (e.g. "Pokhara Nepal", "Dolakha Nepal").',
        '- "caption" must be ONLY the specific lake/place/landmark name in Nepali (2-4 words) — NEVER include the district name! (e.g. "रारा ताल", "तिलिचो ताल", "फेवा ताल" — NOT "रारा ताल, मुगु").',
        '- Set "skip": true ONLY if the beat is purely abstract numbers/stats with no real physical place to show.',
        '',
        `Episode Title: ${storyObj.title_ne || storyObj.title_en || storyObj.id || ''}`,
        'Beats:',
        JSON.stringify(targetBeats, null, 2),
      ].join('\n');

      try {
        const rawAi = await callGeminiText(aiPrompt);
        const cleaned = String(rawAi || '').replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
        const mArr = cleaned.match(/\[[\s\S]*\]/);
        const parsed = JSON.parse(mArr ? mArr[0] : cleaned);
        if (Array.isArray(parsed)) {
          aiDirectives = parsed;
          aiUsed = true;
        }
      } catch (e) {
        console.warn('[nepal-map-auto-photos] Gemini direction fallback:', e?.message || e);
      }

      const dirByIdx = new Map();
      for (const d of aiDirectives) {
        if (d && typeof d.beatIndex === 'number') dirByIdx.set(d.beatIndex, d);
      }

      const UA = 'NepalMapStudio/1.0 (https://github.com/nepal-map-studio; educational geography videos)';
      const BAD_RE = /(map|flag|coat[ _]of[ _]arms|emblem|seal|logo|icon|locator|diagram|chart|graph|location|administrative|district[s]?[ _]of|outline|svg|pdf|djvu|ogg|webm|mp4|wav|tif|tiff|signature|stamp|coin|banknote|route|blank|political|relief|topo|dem|elevation)/i;
      const stripHtml = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

      const searchCommonsFirst = async (paramsObj, sourceTag) => {
        try {
          const qs = new URLSearchParams({ action: 'query', format: 'json', prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1200', ...paramsObj });
          const r = await fetch(`https://commons.wikimedia.org/w/api.php?${qs.toString()}`, { headers: { 'User-Agent': UA } });
          if (!r.ok) return null;
          const data = await r.json();
          const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index ?? 999) - (b.index ?? 999));
          for (const p of pages) {
            const title = String(p.title || '');
            const info = (p.imageinfo || [])[0];
            if (!info) continue;
            const mime = String(info.mime || '').toLowerCase();
            if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mime)) continue;
            const w = Number(info.width || 0), h = Number(info.height || 0);
            if (w < 450 || h < 300) continue;
            const aspect = w / Math.max(1, h);
            if (aspect < 0.45 || aspect > 2.8) continue;
            if (BAD_RE.test(title)) continue;
            const meta = info.extmetadata || {};
            let artist = stripHtml(meta.Artist?.value || '');
            if (artist.length > 48) artist = artist.slice(0, 45).trim() + '...';
            const lic = stripHtml(meta.LicenseShortName?.value || '') || 'CC / Wikimedia';
            const credit = artist ? `${artist} (${lic})` : `Wikimedia Commons (${lic})`;
            const urlVal = info.thumburl || info.url;
            if (urlVal) return { url: urlVal, credit, source: sourceTag };
          }
        } catch {}
        return null;
      };

      fs.mkdirSync(photosDir, { recursive: true });
      let updatedCount = 0;
      let skippedCount = 0;
      const results = [];

      for (const tb of targetBeats) {
        const beat = storyObj.beats[tb.beatIndex];
        const dir = dirByIdx.get(tb.beatIndex) || {};
        if (dir.skip) {
          skippedCount++;
          results.push({ beatIndex: tb.beatIndex, id: beat.id, status: 'skipped' });
          continue;
        }
        const fallbackDist = (tb.districts || []).slice(0, 2).map(k => String(k).replace(/_/g, ' ')).join(' ');
        const primaryQ = String(dir.query || (fallbackDist ? `${fallbackDist} Nepal` : `${tb.target || 'Nepal'} Nepal`)).trim();
        const fallbackQ = String(dir.fallbackQuery || (fallbackDist ? `${fallbackDist} Nepal` : 'Nepal Himalayas')).trim();
        const caption = String(dir.caption || (beat.pins?.[0]?.ne || '') || beat.nickname || '').split(',')[0].trim();
        beat.photo_query = primaryQ;

        // Try primary AI query -> fallback AI query -> GPS geosearch
        let picked = await searchCommonsFirst({ generator: 'search', gsrsearch: `filetype:bitmap ${primaryQ}`, gsrnamespace: '6', gsrlimit: '15' }, 'wikimedia-ai');
        if (!picked && fallbackQ && fallbackQ.toLowerCase() !== primaryQ.toLowerCase()) {
          picked = await searchCommonsFirst({ generator: 'search', gsrsearch: `filetype:bitmap ${fallbackQ}`, gsrnamespace: '6', gsrlimit: '15' }, 'wikimedia-ai-fallback');
        }
        const p0 = (beat.pins || [])[0];
        const lat = typeof p0?.lat === 'number' ? p0.lat : (typeof beat.camera?.lat === 'number' ? beat.camera.lat : null);
        const lon = typeof p0?.lon === 'number' ? p0.lon : (typeof beat.camera?.lon === 'number' ? beat.camera.lon : null);
        if (!picked && lat !== null && lon !== null) {
          picked = await searchCommonsFirst({ generator: 'geosearch', ggscoord: `${lat.toFixed(5)}|${lon.toFixed(5)}`, ggsradius: '10000', ggsnamespace: '6', ggslimit: '15' }, 'wikimedia-geo');
        }

        if (!picked) {
          skippedCount++;
          results.push({ beatIndex: tb.beatIndex, id: beat.id, query: primaryQ, status: 'not_found' });
          continue;
        }

        try {
          const r = await fetch(picked.url, { headers: { 'User-Agent': UA } });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const ct = String(r.headers.get('content-type') || '').toLowerCase();
          let ext = '.jpg';
          if (ct.includes('png')) ext = '.png';
          else if (ct.includes('webp')) ext = '.webp';
          const buf = Buffer.from(await r.arrayBuffer());
          const safeSlug = String(`${beat.id || tb.beatIndex}_${primaryQ}`).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase().slice(0, 40) || 'place';
          const hash = createHash('sha1').update(picked.url).digest('hex').slice(0, 10);
          const fname = `${safeSlug}_${hash}${ext}`;
          fs.writeFileSync(path.join(photosDir, fname), buf);
          const localUrl = `photos/${fname}`;
          beat.photos = [{ url: localUrl, caption, credit: picked.credit, source: picked.source }];
          updatedCount++;
          results.push({ beatIndex: tb.beatIndex, id: beat.id, query: primaryQ, localUrl, status: 'ok' });
        } catch (e) {
          skippedCount++;
          results.push({ beatIndex: tb.beatIndex, id: beat.id, query: primaryQ, status: 'download_failed', error: String(e?.message || e) });
        }
      }

      if (updatedCount > 0) {
        storyObj.show_photos = true;
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, JSON.stringify(storyObj, null, 2) + '\n', 'utf8');
      }

      return send(res, 200, { ok: true, story: storyObj, updatedCount, skippedCount, aiUsed, results });
    }
    if (url.pathname === '/api/nepal-map-studio/generate-tts') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 5e6);
      const rawRel = typeof body.storyFile === 'string' ? body.storyFile.trim() : 'stories/geographical_nicknames.json';
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const storiesRoot = path.resolve(studioRoot, 'stories');
      const storiesS2Root = path.resolve(studioRoot, 'stories_s2');
      const targetPath = path.resolve(studioRoot, rawRel.replace(/^\/+/, ''));
      const inAllowedDir = targetPath.startsWith(storiesRoot + path.sep) || targetPath.startsWith(storiesS2Root + path.sep);
      if (!inAllowedDir || !targetPath.endsWith('.json')) {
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
        const child = spawn('python', args, { cwd: studioRoot, env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, windowsHide: true });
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
          const child = spawn('git', gitArgs, { cwd: ROOT, windowsHide: true });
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
        const child = spawn('python', args, { cwd: studioRoot, env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, windowsHide: true });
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
      const trimStart = Math.max(0, Number(url.searchParams.get('trimStart') || 0) || 0);
      const trimEnd = Math.max(0, Number(url.searchParams.get('trimEnd') || 0) || 0);
      const trimDur = trimEnd > trimStart + 0.1 ? (trimEnd - trimStart) : 0;
      const rawCuts = String(url.searchParams.get('cuts') || '').trim();
      const parsedCuts = rawCuts
        ? rawCuts.split(',').map(p => p.split('-').map(Number)).filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s + 0.05).map(([s, e]) => ({ start: s, end: e })).sort((a, b) => a.start - b.start)
        : [];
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

      // Compute kept audio segments inside [trimStart, trimEnd] after removing parsedCuts
      const computeKept = (startSec, endSec, cuts) => {
        let segs = [{ start: startSec, end: endSec }];
        for (const c of cuts) {
          const next = [];
          for (const s of segs) {
            if (c.end <= s.start || c.start >= s.end) next.push(s);
            else {
              if (c.start > s.start + 0.04) next.push({ start: s.start, end: c.start });
              if (c.end < s.end - 0.04) next.push({ start: c.end, end: s.end });
            }
          }
          segs = next;
        }
        return segs.length ? segs : [{ start: startSec, end: endSec }];
      };

      const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', tmpIn];
      if (hasVoice && parsedCuts.length > 0) {
        const endBound = trimEnd > trimStart + 0.1 ? trimEnd : 99999;
        const kept = computeKept(trimStart, endBound, parsedCuts);
        const filterParts = [];
        kept.forEach((seg, idx) => {
          const endPart = seg.end < 99990 ? `:end=${seg.end.toFixed(3)}` : '';
          filterParts.push(`[1:a]atrim=start=${seg.start.toFixed(3)}${endPart},asetpts=PTS-STARTPTS[va${idx}]`);
        });
        let voiceLabel = 'va0';
        if (kept.length > 1) {
          let cur = 'va0';
          for (let i = 1; i < kept.length; i++) {
            const outLbl = i === kept.length - 1 ? 'vcut' : `vm${i}`;
            filterParts.push(`[${cur}][va${i}]acrossfade=d=0.025:c1=tri:c2=tri[${outLbl}]`);
            cur = outLbl;
          }
          voiceLabel = 'vcut';
        }
        if (bgmPath) {
          filterParts.push(`[2:a]volume=0.12,afade=t=in:st=0:d=1.2[b]`);
          filterParts.push(`[${voiceLabel}][b]amix=inputs=2:duration=first[a]`);
          ffArgs.push('-i', voiceWav, '-stream_loop', '-1', '-i', bgmPath, '-filter_complex', filterParts.join(';'), '-map', '0:v:0', '-map', '[a]');
        } else {
          ffArgs.push('-i', voiceWav, '-filter_complex', filterParts.join(';'), '-map', '0:v:0', '-map', `[${voiceLabel}]`);
        }
      } else {
        const voiceTrimArgs = [];
        if (trimStart > 0.01) voiceTrimArgs.push('-ss', trimStart.toFixed(3));
        if (trimDur > 0.1) voiceTrimArgs.push('-t', trimDur.toFixed(3));

        if (hasVoice && bgmPath) {
          ffArgs.push(
            ...voiceTrimArgs, '-i', voiceWav,
            '-stream_loop', '-1', '-i', bgmPath,
            '-filter_complex', '[2:a]volume=0.12,afade=t=in:st=0:d=1.2[b];[1:a][b]amix=inputs=2:duration=first[a]',
            '-map', '0:v:0', '-map', '[a]'
          );
        } else if (hasVoice) {
          ffArgs.push(...voiceTrimArgs, '-i', voiceWav, '-map', '0:v:0', '-map', '1:a:0');
        } else if (bgmPath) {
          ffArgs.push('-stream_loop', '-1', '-i', bgmPath, '-map', '0:v:0', '-map', '1:a:0');
        } else {
          ffArgs.push('-map', '0:v:0', '-map', '0:a?');
        }
      }
      ffArgs.push(
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
        '-shortest', '-movflags', '+faststart',
        outMp4Abs
      );

      try {
        await new Promise((resolve, reject) => {
          const child = spawn('ffmpeg', ffArgs, { cwd: studioRoot, windowsHide: true });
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
    if (url.pathname === '/api/nepal-map-studio/cut-mp4') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 2e6);
      const epId = String(body.episodeId || '').trim();
      if (!epId || !/^[a-z0-9._-]+$/i.test(epId)) {
        return send(res, 400, { ok: false, error: 'Invalid episodeId.' });
      }
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const renderDir = path.resolve(studioRoot, 'renders', epId);
      const mp4Abs = path.join(renderDir, `${epId}.mp4`);
      if (!fs.existsSync(mp4Abs)) {
        return send(res, 404, { ok: false, error: `No rendered MP4 found at renders/${epId}/${epId}.mp4. Export MP4 first.` });
      }
      // Probe actual MP4 duration
      const probeDur = await new Promise((resolve, reject) => {
        const child = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', mp4Abs], { cwd: studioRoot, windowsHide: true });
        let out = '', err = '';
        child.stdout.on('data', d => { out += d.toString(); });
        child.stderr.on('data', d => { err += d.toString(); });
        child.on('error', reject);
        child.on('close', code => code === 0 ? resolve(Number(out.trim()) || 0) : reject(new Error(err.trim() || 'ffprobe failed')));
      });
      if (probeDur <= 0.2) {
        return send(res, 400, { ok: false, error: 'Could not read MP4 duration.' });
      }

      const trimStart = Math.max(0, Math.min(probeDur - 0.1, Number(body.trimStart) || 0));
      const rawTrimEnd = Number(body.trimEnd);
      const trimEnd = (Number.isFinite(rawTrimEnd) && rawTrimEnd > trimStart + 0.1) ? Math.min(probeDur, rawTrimEnd) : probeDur;
      const cuts = (Array.isArray(body.cuts) ? body.cuts : [])
        .map(c => ({ start: Math.max(0, Math.min(probeDur, Number(c?.start) || 0)), end: Math.max(0, Math.min(probeDur, Number(c?.end) || 0)) }))
        .filter(c => c.end > c.start + 0.05)
        .sort((a, b) => a.start - b.start);

      let segs = [{ start: trimStart, end: trimEnd }];
      for (const c of cuts) {
        const next = [];
        for (const s of segs) {
          if (c.end <= s.start || c.start >= s.end) next.push(s);
          else {
            if (c.start > s.start + 0.04) next.push({ start: s.start, end: c.start });
            if (c.end < s.end - 0.04) next.push({ start: c.end, end: s.end });
          }
        }
        segs = next;
      }
      if (!segs.length) {
        return send(res, 400, { ok: false, error: 'Cut ranges remove the entire video.' });
      }

      // Backup original MP4 once before modifying
      const backupAbs = path.join(renderDir, `${epId}_orig_backup.mp4`);
      if (!fs.existsSync(backupAbs)) {
        fs.copyFileSync(mp4Abs, backupAbs);
      }
      const tmpOut = path.join(renderDir, `${epId}.cut_${Date.now()}.mp4`);
      const filterParts = [];
      const vLabels = [];
      segs.forEach((seg, i) => {
        filterParts.push(`[0:v]trim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`);
        filterParts.push(`[0:a]atrim=start=${seg.start.toFixed(3)}:end=${seg.end.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
        vLabels.push(`[v${i}]`);
      });
      let vOut = 'v0';
      let aOut = 'a0';
      if (segs.length > 1) {
        filterParts.push(`${vLabels.join('')}concat=n=${segs.length}:v=1:a=0[vcat]`);
        vOut = 'vcat';
        let curA = 'a0';
        for (let i = 1; i < segs.length; i++) {
          const nxt = i === segs.length - 1 ? 'acat' : `am${i}`;
          filterParts.push(`[${curA}][a${i}]acrossfade=d=0.03:c1=tri:c2=tri[${nxt}]`);
          curA = nxt;
        }
        aOut = 'acat';
      }

      const ffArgs = [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-i', mp4Abs,
        '-filter_complex', filterParts.join(';'),
        '-map', `[${vOut}]`, '-map', `[${aOut}]`,
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
        '-movflags', '+faststart',
        tmpOut
      ];
      try {
        await new Promise((resolve, reject) => {
          const child = spawn('ffmpeg', ffArgs, { cwd: studioRoot, windowsHide: true });
          let err = '';
          child.stderr.on('data', d => { err += d.toString(); });
          child.on('error', reject);
          child.on('close', code => code === 0 ? resolve() : reject(new Error(err.trim() || `ffmpeg exited ${code}`)));
        });
        fs.renameSync(tmpOut, mp4Abs);
      } catch (e) {
        try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
        throw e;
      }

      const newDur = await new Promise(resolve => {
        const child = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', mp4Abs], { cwd: studioRoot, windowsHide: true });
        let out = '';
        child.stdout.on('data', d => { out += d.toString(); });
        child.on('close', () => resolve(Number((Number(out.trim()) || 0).toFixed(2))));
      });
      const sizeMB = Number((fs.statSync(mp4Abs).size / (1024 * 1024)).toFixed(2));
      return send(res, 200, { ok: true, mp4Url: `renders/${epId}/${epId}.mp4`, duration: newDur, sizeMB, backup: `renders/${epId}/${epId}_orig_backup.mp4` });
    }
    if (url.pathname === '/api/nepal-map-studio/generate-caption') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 5e6);
      const rawRel = typeof body.storyFile === 'string' ? body.storyFile.trim() : 'stories/geographical_nicknames.json';
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const targetPath = path.resolve(studioRoot, rawRel.replace(/^\/+/, ''));
      const storyObj = (body.story && typeof body.story === 'object')
        ? body.story
        : (fs.existsSync(targetPath) ? JSON.parse(fs.readFileSync(targetPath, 'utf8')) : null);
      if (!storyObj || !Array.isArray(storyObj.beats)) {
        return send(res, 400, { ok: false, error: 'Valid story data is required.' });
      }
      const prompt = buildNepalSocialCaptionPrompt(storyObj);
      const provider = String(body.provider || 'gemini-api').trim().toLowerCase();
      let captionText = '';
      if (provider === 'claude' || provider === 'claude-browser') {
        const claudeRes = await queue.enqueue({
          mode: 'claude',
          prompt,
          log: m => console.log(`[nepal-map-caption-claude] ${m}`)
        });
        captionText = claudeRes?.text || '';
      } else if (provider === 'gemini-browser') {
        const gemRes = await queue.enqueue({
          mode: 'gemini-browser',
          prompt,
          log: m => console.log(`[nepal-map-caption-gemini-browser] ${m}`)
        });
        captionText = gemRes?.text || '';
      } else {
        captionText = await callGeminiText(prompt);
      }
      captionText = String(captionText || '').replace(/^```[\w-]*\s*|\s*```$/g, '').trim();
      if (!captionText) throw new Error('AI returned an empty caption.');
      return send(res, 200, { ok: true, provider, caption: captionText });
    }
    if (url.pathname === '/api/nepal-map-studio/upload-youtube' || url.pathname === '/api/nepal-map-studio/upload-facebook' || url.pathname === '/api/nepal-map-studio/upload-telegram') {
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Use POST.' });
      const body = await readBody(req, 2e6);
      const rawRel = typeof body.storyFile === 'string' ? body.storyFile.trim() : 'stories/geographical_nicknames.json';
      const studioRoot = path.resolve(ROOT, 'projects', 'nepal-map-studio');
      const targetPath = path.resolve(studioRoot, rawRel.replace(/^\/+/, ''));
      const storyObj = fs.existsSync(targetPath) ? JSON.parse(fs.readFileSync(targetPath, 'utf8')) : (body.story || {});
      const epId = String(body.episodeId || storyObj.id || '').trim();
      const filePath = path.resolve(studioRoot, 'renders', epId, `${epId}.mp4`);
      if (!epId || !fs.existsSync(filePath)) {
        return send(res, 400, { ok: false, error: `Rendered MP4 not found at renders/${epId}/${epId}.mp4. Click "🎬 Export MP4" first.` });
      }
      const titleNe = String(body.title || storyObj.title_ne || epId);
      const caption = String(body.caption || `${titleNe}\n\n#Nepal #NepalGeography #Loksewa #NepalMap #Shorts #Reels`);
      if (url.pathname === '/api/nepal-map-studio/upload-telegram') {
        await uploadToTelegram({ file: filePath, caption });
        return send(res, 200, { ok: true, platform: 'telegram', filename: path.basename(filePath) });
      }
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


function streamMediaWithRanges(req, res, filePath, contentType) {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const range = req.headers.range;
  if (range) {
    const m = range.match(/bytes=(\d*)-(\d*)/);
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
      if (!Number.isNaN(start) && !Number.isNaN(end) && start <= end && start < total) {
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
        });
        if (req.method === 'HEAD') return res.end();
        return fs.createReadStream(filePath, { start, end }).pipe(res);
      }
    }
    res.writeHead(416, { 'Content-Range': `bytes */${total}` });
    return res.end();
  }
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': total,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') return res.end();
  return fs.createReadStream(filePath).pipe(res);
}

async function handleMusicVisualizerRoute(req, res, url) {
  const p = url.pathname.slice('/api/music-visualizer'.length);
  try {
    if (p === '/state' && req.method === 'GET') {
      return send(res, 200, {
        ok: true,
        styles: MV_STYLES,
        themes: MV_THEMES,
        tracks: listMusicTracks(ROOT),
        fbAudios: listFbStyleAudios(ROOT),
        renders: listMusicRenders(ROOT),
      });
    }
    if (p === '/upload-track' && req.method === 'POST') {
      const body = (await readBody(req, 45e6)) || {};
      const name = String(body.name || 'Track').trim();
      const ext = String(body.ext || '.mp3').trim();
      const b64 = String(body.base64 || '').replace(/^data:[^;]+;base64,/, '');
      if (!b64) return send(res, 400, { ok: false, error: 'Audio file data is required.' });
      const buffer = Buffer.from(b64, 'base64');
      const created = importMusicTrackFromBuffer(ROOT, { name, buffer, ext, source: 'upload' });
      return send(res, 200, { ok: true, track: created, tracks: listMusicTracks(ROOT) });
    }
    if (p === '/import-fb-audio' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const created = importMusicTrackFromFbStyle(ROOT, body.filename);
      return send(res, 200, { ok: true, track: created, tracks: listMusicTracks(ROOT) });
    }
    if (p.startsWith('/tracks/') && req.method === 'DELETE') {
      const id = decodeURIComponent(p.slice('/tracks/'.length));
      deleteMusicTrack(ROOT, id);
      return send(res, 200, { ok: true, deleted: id, tracks: listMusicTracks(ROOT) });
    }
    if (p.startsWith('/track-audio/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const id = decodeURIComponent(p.slice('/track-audio/'.length));
      const { mp3Path } = getTrackPaths(ROOT, id);
      return streamMediaWithRanges(req, res, mp3Path, 'audio/mpeg');
    }
    if (p.startsWith('/track-analysis/') && req.method === 'GET') {
      const id = decodeURIComponent(p.slice('/track-analysis/'.length));
      const analysis = getTrackAnalysis(ROOT, id);
      return send(res, 200, { ok: true, id, analysis });
    }
    if (p === '/save-onsets' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const analysis = saveTrackOnsets(ROOT, body.trackId, body.onsets);
      return send(res, 200, { ok: true, analysis, tracks: listMusicTracks(ROOT) });
    }
    if (p === '/analyze-gemini' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const trackId = String(body.trackId || '').trim();
      const { mp3Path, metaPath } = getTrackPaths(ROOT, trackId);
      const analysis = getTrackAnalysis(ROOT, trackId);
      let trackName = trackId;
      try { if (fs.existsSync(metaPath)) trackName = JSON.parse(fs.readFileSync(metaPath, 'utf8')).name || trackId; } catch {}

      const job = startVizJob('gemini-beat-map', async (log) => {
        const prompt = buildGeminiBeatMapPrompt(trackName, analysis);
        log(`Uploading "${trackName}.mp3" directly to Gemini Browser (listening to melody, fast runs & rail glides)...`);
        const gRes = await callGeminiInBrowser({
          prompt,
          filePaths: [mp3Path],
          reuseSession: false,
          timeoutMs: 90_000,
          log,
        });
        const rawText = typeof gRes === 'string' ? gRes : String(gRes?.text || '');
        const parsed = extractGeminiJson(rawText);
        const snapped = snapGeminiBeatMapToAcousticPeaks(parsed, analysis);
        log(`Gemini mapped ${snapped.aiSections.length} sections -> snapped ${snapped.onsets.length} hits to exact 10ms audio spikes ✓`);
        const updated = saveTrackOnsets(ROOT, trackId, snapped.onsets, {
          aiSections: snapped.aiSections,
          aiSummary: snapped.aiSummary,
        });
        return { analysis: updated, tracks: listMusicTracks(ROOT) };
      });
      return send(res, 202, { ok: true, jobId: job.id });
    }
    if (p === '/relook-gemini' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const trackId = String(body.trackId || '').trim();
      const analysis = getTrackAnalysis(ROOT, trackId);
      const job = startVizJob('gemini-beat-relook', async (log) => {
        log('Reading latest Gemini Browser beat map from open tab...');
        const gRes = await readLatestGeminiResponse({ preserveCodeBlocks: true, log });
        const rawText = typeof gRes === 'string' ? gRes : String(gRes?.text || '');
        const parsed = extractGeminiJson(rawText);
        const snapped = snapGeminiBeatMapToAcousticPeaks(parsed, analysis);
        log(`Imported Gemini map (${snapped.aiSections.length} sections -> ${snapped.onsets.length} snapped beats) ✓`);
        const updated = saveTrackOnsets(ROOT, trackId, snapped.onsets, {
          aiSections: snapped.aiSections,
          aiSummary: snapped.aiSummary,
        });
        return { analysis: updated, tracks: listMusicTracks(ROOT) };
      });
      return send(res, 202, { ok: true, jobId: job.id });
    }
    if (p === '/preview' && req.method === 'GET') {
      const trackId = url.searchParams.get('trackId') || '';
      const styleId = url.searchParams.get('styleId') || 'studio-marble-wall';
      const themeId = url.searchParams.get('themeId') || 'olive-studio';
      const title = url.searchParams.get('title') || '';
      const subtitle = url.searchParams.get('subtitle') || '';
      const aspectRatio = url.searchParams.get('aspectRatio') || '9:16';
      const interactive = url.searchParams.get('interactive') !== '0';
      const showBeatNumbers = url.searchParams.get('beatNumbers') === '1';
      const analysis = getTrackAnalysis(ROOT, trackId);
      const html = buildMusicVisualizerHtml({
        styleId,
        themeId,
        title,
        subtitle,
        aspectRatio,
        analysis,
        audioUrl: `/api/music-visualizer/track-audio/${encodeURIComponent(trackId)}`,
        interactive,
        showBeatNumbers,
      });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(html);
    }
    if (p === '/render' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const trackId = String(body.trackId || '').trim();
      const styleId = String(body.styleId || 'studio-marble-wall').trim();
      const themeId = String(body.themeId || 'olive-studio').trim();
      const aspectRatio = String(body.aspectRatio || '9:16').trim();
      const title = String(body.title || '').trim();
      const subtitle = String(body.subtitle || '').trim();
      const fps = Number(body.fps) || 30;

      const { mp3Path } = getTrackPaths(ROOT, trackId);
      const analysis = getTrackAnalysis(ROOT, trackId);
      const durationSec = Math.max(2, Math.min(Number(body.durationSec) || analysis.durationSec || 15, analysis.durationSec || 180));

      const html = buildMusicVisualizerHtml({
        styleId,
        themeId,
        title,
        subtitle,
        aspectRatio,
        analysis,
        audioUrl: '',
        interactive: false,
      });
      writePreviewHtml(ROOT, html);

      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const outName = `${trackId}_${styleId}_${stamp}.mp4`;
      const outputPath = path.join(mvRendersDir(ROOT), outName);
      const templateUrl = `http://127.0.0.1:${PORT}/projects/music-visualizer-studio/preview/live_preview.html`;

      const job = startVizJob('render-music-video', async (log) => {
        await renderThreeJsTemplateToMp4({
          templateUrl,
          outputPath,
          aspectRatio,
          durationSec,
          fps,
          audioPath: mp3Path,
          log,
        });
        return {
          filename: outName,
          url: `/api/music-visualizer/render-media/${encodeURIComponent(outName)}`,
          renders: listMusicRenders(ROOT),
        };
      });
      return send(res, 202, { ok: true, jobId: job.id });
    }
    if (p.startsWith('/jobs/') && req.method === 'GET') {
      const id = decodeURIComponent(p.slice('/jobs/'.length));
      const job = getVizJob(id);
      if (!job) return send(res, 404, { ok: false, error: 'Render job not found.' });
      return send(res, 200, { ok: true, job });
    }
    if (p.startsWith('/render-media/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const fname = path.basename(decodeURIComponent(p.slice('/render-media/'.length)));
      const full = path.join(mvRendersDir(ROOT), fname);
      if (!fs.existsSync(full)) return send(res, 404, { ok: false, error: 'Rendered video not found.' });
      return streamMediaWithRanges(req, res, full, 'video/mp4');
    }
    if (p.startsWith('/renders/') && req.method === 'DELETE') {
      const fname = decodeURIComponent(p.slice('/renders/'.length));
      deleteMusicRender(ROOT, fname);
      return send(res, 200, { ok: true, deleted: fname, renders: listMusicRenders(ROOT) });
    }
    return send(res, 404, { ok: false, error: 'Music Visualizer route not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}


async function handleSchedulePostsRoute(req, res, url) {
  const p = url.pathname.slice('/api/schedule-posts'.length);
  try {
    if (p === '/state' && req.method === 'GET') {
      const eng = getEnglishStudioState(ROOT);
      const localEnglishStats = {
        total: eng.stats?.total || 0,
        sentCount: eng.stats?.sent || 0,
        unsentCount: eng.stats?.unsent || 0,
        subjects: eng.topics || [],
      };
      // Build expandable posted question batches (grouped by date + setName) from sent.json + bank.json
      const englishPostedBatches = (() => {
        try {
          const engDir = path.join(ROOT, 'projects', 'loksewa-sheet', 'english');
          const sentPath = path.join(engDir, 'sent.json');
          const bankPath = path.join(engDir, 'bank.json');
          if (!fs.existsSync(sentPath) || !fs.existsSync(bankPath)) return [];
          const sentObj = JSON.parse(fs.readFileSync(sentPath, 'utf8'));
          const bankObj = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
          const byId = new Map();
          for (const q of (bankObj.questions || [])) {
            if (q?.id) byId.set(q.id, q);
          }
          const groups = new Map();
          for (const [qid, rec] of Object.entries(sentObj.records || {})) {
            const sentAt = String(rec?.sentAt || '');
            const dateStr = sentAt ? sentAt.slice(0, 10) : 'Unknown Date';
            const setName = String(rec?.setName || 'English MCQ Batch').trim();
            const gKey = `${dateStr}|${setName}`;
            if (!groups.has(gKey)) {
              groups.set(gKey, {
                key: gKey,
                date: dateStr,
                sentAt,
                setName,
                channel: rec?.channel || '',
                questions: [],
              });
            }
            const g = groups.get(gKey);
            if (sentAt > g.sentAt) g.sentAt = sentAt;
            const q = byId.get(qid);
            g.questions.push({
              id: qid,
              question: q?.question || `(Question ${qid})`,
              options: Array.isArray(q?.options) ? q.options : [],
              answer: q?.answer || '',
              topic: q?.topic || '',
              explanation: q?.explanation || '',
              sentAt,
            });
          }
          return Array.from(groups.values())
            .map(g => ({ ...g, count: g.questions.length }))
            .sort((a, b) => String(b.sentAt || b.date).localeCompare(String(a.sentAt || a.date)));
        } catch {
          return [];
        }
      })();
      const localTopicBankStats = {};
      const topicPostedBatches = {};
      try {
        for (const b of listTopicBanks(ROOT)) {
          const st = getTopicBankState(ROOT, b.slug);
          localTopicBankStats[b.slug] = {
            slug: b.slug,
            name: b.name,
            icon: b.icon,
            total: st.stats?.total || 0,
            sentCount: st.stats?.sent || 0,
            unsentCount: st.stats?.unsent || 0,
            subjects: st.topics || [],
          };
          const byId = new Map();
          for (const q of (st.questions || [])) {
            if (q?.id) byId.set(q.id, q);
          }
          const groups = new Map();
          for (const [qid, rec] of Object.entries(st.sentRecords || {})) {
            const sentAt = String(rec?.sentAt || '');
            const dateStr = sentAt ? sentAt.slice(0, 10) : 'Unknown Date';
            const setName = String(rec?.setName || `${b.name} GK Batch`).trim();
            const gKey = `${dateStr}|${setName}`;
            if (!groups.has(gKey)) {
              groups.set(gKey, { key: gKey, date: dateStr, sentAt, setName, channel: rec?.channel || '', questions: [] });
            }
            const g = groups.get(gKey);
            if (sentAt > g.sentAt) g.sentAt = sentAt;
            const q = byId.get(qid);
            g.questions.push({
              id: qid,
              question: q?.question || `(Question ${qid})`,
              options: Array.isArray(q?.options) ? q.options : [],
              answer: q?.answer || '',
              topic: q?.topic || '',
              explanation: q?.explanation || '',
              sentAt,
            });
          }
          topicPostedBatches[b.slug] = Array.from(groups.values())
            .map(g => ({ ...g, count: g.questions.length }))
            .sort((a, b2) => String(b2.sentAt || b2.date).localeCompare(String(a.sentAt || a.date)));
        }
      } catch {}
      try {
        const cloud = await fetchCloudSchedulerState();
        return send(res, 200, {
          ok: true,
          cloudOnline: true,
          cloudBase: CLOUD_SCHEDULER_BASE,
          nepalNow: cloud.nepalNow || null,
          storageDir: cloud.storageDir || '/data/schedule_posts',
          schedules: cloud.schedules || [],
          history: cloud.history || [],
          englishStats: cloud.englishStats || localEnglishStats,
          localEnglishStats,
          englishPostedBatches,
          topicBankStats: cloud.topicBankStats || localTopicBankStats,
          localTopicBankStats,
          topicPostedBatches,
          startup: getWindowsStartupStatus(),
          lastCloudSync: getLastCloudSync(),
        });
      } catch (cloudErr) {
        return send(res, 200, {
          ok: true,
          cloudOnline: false,
          cloudBase: CLOUD_SCHEDULER_BASE,
          cloudError: String(cloudErr?.message || cloudErr),
          nepalNow: null,
          schedules: [],
          history: [],
          englishStats: localEnglishStats,
          localEnglishStats,
          englishPostedBatches,
          topicBankStats: localTopicBankStats,
          localTopicBankStats,
          topicPostedBatches,
          startup: getWindowsStartupStatus(),
          lastCloudSync: getLastCloudSync(),
        });
      }
    }
    if (p === '/schedules' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const out = await upsertCloudSchedule(body);
      return send(res, 200, { ok: true, schedules: out.schedules || [] });
    }
    if (p.startsWith('/schedules/') && req.method === 'DELETE') {
      const id = decodeURIComponent(p.slice('/schedules/'.length));
      const out = await deleteCloudSchedule(id);
      return send(res, 200, { ok: true, deleted: id, schedules: out.schedules || [] });
    }
    if (p === '/run-now' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const id = String(body.id || '').trim();
      if (!id) return send(res, 400, { ok: false, error: 'Schedule id is required.' });
      const out = await runCloudScheduleNow(id);
      return send(res, 202, { ok: true, started: true, id, schedules: out.schedules || [] });
    }
    if (p === '/sync-cloud' && req.method === 'POST') {
      const sync = await syncEnglishWithCloud(ROOT);
      const topicSyncs = await syncAllTopicBanksWithCloud(ROOT);
      return send(res, 200, { ok: Boolean(sync.ok), sync, topicSyncs });
    }
    if (p === '/startup' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const startup = setWindowsStartupEnabled(ROOT, Boolean(body.enabled));
      return send(res, 200, { ok: true, startup });
    }
    return send(res, 404, { ok: false, error: 'Schedule Posts route not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

let topicBankGenJob = {
  running: false,
  stopRequested: false,
  slug: '',
  name: '',
  useDeepResearch: false,
  targetCount: 0,
  startingCount: 0,
  currentCount: 0,
  addedInRun: 0,
  phase: 'idle',
  currentChapter: '',
  batchIndex: 0,
  totalBatches: 0,
  startedAt: null,
  finishedAt: null,
  error: '',
  logs: [],
};

function pushTopicGenLog(msg) {
  const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
  topicBankGenJob.logs.push(line);
  if (topicBankGenJob.logs.length > 80) topicBankGenJob.logs = topicBankGenJob.logs.slice(-80);
  console.log(`[topic-bank-gen] ${msg}`);
}

async function runTopicBankGenerationLoop(opts) {
  const {
    slug,
    name,
    icon,
    userPrompt,
    examContext,
    language,
    targetCount,
    batchSize,
    useDeepResearch,
    geminiModel = 'hydrogen',
    syllabusMode,
    manualSyllabus,
  } = opts;

  let meta = createOrUpdateTopicBank(ROOT, {
    slug,
    name,
    icon,
    userPrompt,
    examContext,
    language,
    targetCount,
    useDeepResearch,
    geminiModel,
  });

  const initState = getTopicBankState(ROOT, meta.slug);
  topicBankGenJob = {
    running: true,
    stopRequested: false,
    slug: meta.slug,
    name: meta.name,
    useDeepResearch: Boolean(useDeepResearch),
    geminiModel: String(geminiModel || 'hydrogen').toLowerCase(),
    targetCount,
    startingCount: initState.stats.total,
    currentCount: initState.stats.total,
    addedInRun: 0,
    phase: 'syllabus',
    currentChapter: '',
    batchIndex: 0,
    totalBatches: Math.max(1, Math.ceil(Math.max(1, targetCount - initState.stats.total) / Math.max(10, batchSize))),
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: '',
    logs: [],
  };

  try {
    pushTopicGenLog(`Started Gemini Browser generator for "${meta.name}" (target: ${targetCount} MCQs, Model: ${geminiModel}, Deep Research: ${useDeepResearch ? 'ON' : 'OFF'}).`);

    // Step 1: Syllabus preparation — NEVER regenerate if chapters are already saved!
    let syllabus = Array.isArray(meta.syllabus) ? meta.syllabus : [];
    if (syllabusMode === 'manual' && String(manualSyllabus || '').trim()) {
      syllabus = parseManualSyllabus(manualSyllabus, targetCount);
      meta = createOrUpdateTopicBank(ROOT, { ...meta, syllabus });
      pushTopicGenLog(`Loaded manual syllabus with ${syllabus.length} chapter(s).`);
    } else if (syllabus.length > 0 && !opts.forceRefreshSyllabus) {
      pushTopicGenLog(`✓ Using existing saved syllabus (${syllabus.length} chapters) — jumping straight to MCQ generation!`);
    } else {
      pushTopicGenLog(`Step 1: Asking Gemini Browser${useDeepResearch ? ' (Deep Research ON)' : ''} to find & structure syllabus for "${meta.name}"...`);
      const sylPrompt = buildSyllabusDiscoveryPrompt({
        topicName: meta.name,
        userPrompt,
        examContext,
        language,
        targetCount,
      });
      const sylRes = await queue.enqueue({
        mode: 'gemini-browser',
        prompt: sylPrompt,
        deepResearch: Boolean(useDeepResearch),
        preferredModel: geminiModel,
        shouldStop: () => topicBankGenJob.stopRequested,
        timeoutMs: useDeepResearch ? 480_000 : 120_000,
        log: m => pushTopicGenLog(m),
      });
      let parsedSyl = extractJsonArrayFromText(sylRes?.text || '')
        .map(ch => ({
          id: slugifyBankName(ch?.id || ch?.name || ch?.title || 'chapter'),
          name: String(ch?.name || ch?.title || ch?.chapter || '').trim(),
          targetCount: Math.max(10, Number(ch?.targetCount || ch?.count || 40)),
        }))
        .filter(ch => ch.name);
      // If Deep Research returned a rich prose report instead of raw JSON, convert it in the same tab!
      if (!parsedSyl.length && sylRes?.url) {
        pushTopicGenLog('Converting Deep Research syllabus report into structured JSON in the same Gemini tab...');
        const convRes = await queue.enqueue({
          mode: 'gemini-browser',
          prompt: `Based on your research above, output ONLY a valid JSON array of chapters summing to ${targetCount} MCQs. Format: [{"id":"cell-biology","name":"Cell Biology","targetCount":100}]. No commentary.`,
          deepResearch: false,
          preferredModel: geminiModel,
          shouldStop: () => topicBankGenJob.stopRequested,
          reuseSession: true,
          sessionUrl: sylRes.url,
          timeoutMs: 90_000,
          log: m => pushTopicGenLog(m),
        });
        parsedSyl = extractJsonArrayFromText(convRes?.text || '')
          .map(ch => ({
            id: slugifyBankName(ch?.id || ch?.name || ch?.title || 'chapter'),
            name: String(ch?.name || ch?.title || ch?.chapter || '').trim(),
            targetCount: Math.max(10, Number(ch?.targetCount || ch?.count || 40)),
          }))
          .filter(ch => ch.name);
      }
      if (parsedSyl.length) {
        syllabus = parsedSyl;
        meta = createOrUpdateTopicBank(ROOT, { ...meta, syllabus });
        pushTopicGenLog(`✓ Discovered syllabus with ${syllabus.length} chapters: ${syllabus.slice(0, 5).map(s => s.name).join(', ')}${syllabus.length > 5 ? '…' : ''}`);
      } else {
        syllabus = [{ id: slugifyBankName(meta.name), name: meta.name, targetCount }];
        meta = createOrUpdateTopicBank(ROOT, { ...meta, syllabus });
        pushTopicGenLog(`⚠️ Could not parse syllabus JSON — proceeding with single broad topic "${meta.name}".`);
      }
    }

    if (topicBankGenJob.stopRequested) {
      topicBankGenJob.phase = 'stopped';
      pushTopicGenLog('Stopped by user after syllabus step.');
      return;
    }

    // Step 2: Chapter-by-chapter batched compact JSONL generation in Gemini Browser
    topicBankGenJob.phase = 'generating';
    let st = getTopicBankState(ROOT, meta.slug);
    let sessionUrl = '';
    let consecutiveEmpty = 0;
    const chapterRoundMap = new Map();

    while (!topicBankGenJob.stopRequested && st.stats.total < targetCount) {
      // Pick the syllabus chapter furthest behind its targetCount
      const countsByTopic = new Map();
      for (const t of st.topics) countsByTopic.set(t.id, t.total);
      let chosen = syllabus[0];
      let bestDeficit = -Infinity;
      for (const ch of syllabus) {
        const have = countsByTopic.get(ch.id) || 0;
        const deficit = (Number(ch.targetCount) || Math.ceil(targetCount / Math.max(1, syllabus.length))) - have;
        if (deficit > bestDeficit) {
          bestDeficit = deficit;
          chosen = ch;
        }
      }
      if (!chosen) chosen = { id: slugifyBankName(meta.name), name: meta.name, targetCount };

      const remaining = targetCount - st.stats.total;
      const askCount = Math.min(batchSize, Math.max(10, remaining));
      const chRound = chapterRoundMap.get(chosen.id) || 0;
      chapterRoundMap.set(chosen.id, chRound + 1);
      topicBankGenJob.batchIndex++;
      topicBankGenJob.currentChapter = chosen.name;
      pushTopicGenLog(`Batch #${topicBankGenJob.batchIndex}: Generating ${askCount} JSONL MCQs for "${chosen.name}" [Angle #${(chRound % 6) + 1}] (${st.stats.total}/${targetCount} saved)...`);

      const chapterQs = st.questions.filter(q => q.topicId === chosen.id);
      const existingStems = chapterQs.map(q => q.question).slice(-30);
      const existingAnswers = [...new Set(chapterQs.map(q => q.answer).filter(Boolean))].slice(-60);

      const batchPrompt = buildBatchMcqPrompt({
        topicName: meta.name,
        userPrompt,
        examContext,
        language,
        chapterName: chosen.name,
        batchCount: askCount,
        batchRound: chRound,
        existingStemsSample: existingStems,
        existingAnswersSample: existingAnswers,
      });

      // Use fresh chat every 2 batches to prevent Chrome tab bloat/crashes on large 2000-MCQ runs
      const shouldReuse = Boolean(sessionUrl && (topicBankGenJob.batchIndex % 2 === 0));
      const res = await queue.enqueue({
        mode: 'gemini-browser',
        prompt: batchPrompt,
        deepResearch: false,
        preferredModel: geminiModel,
        shouldStop: () => topicBankGenJob.stopRequested,
        reuseSession: shouldReuse,
        sessionUrl: shouldReuse ? sessionUrl : '',
        timeoutMs: 180_000,
        log: m => pushTopicGenLog(m),
      });
      if (res?.url) sessionUrl = res.url;

      const parsedQs = extractJsonArrayFromText(res?.text || '');
      if (!parsedQs.length) {
        consecutiveEmpty++;
        pushTopicGenLog(`⚠️ Batch #${topicBankGenJob.batchIndex} returned 0 parseable MCQs (retry count ${consecutiveEmpty}/3).`);
        sessionUrl = ''; // force fresh tab on next retry
        if (consecutiveEmpty >= 3) {
          throw new Error('Gemini Browser returned 3 empty/unparseable batches in a row. All previously generated MCQs are safely saved.');
        }
        continue;
      }
      consecutiveEmpty = 0;

      const addedRes = addQuestionsToTopicBank(ROOT, meta.slug, parsedQs, { id: chosen.id, name: chosen.name });
      st = addedRes.state;
      topicBankGenJob.currentCount = st.stats.total;
      topicBankGenJob.addedInRun += addedRes.addedCount;
      pushTopicGenLog(`✓ Batch #${topicBankGenJob.batchIndex}: +${addedRes.addedCount} unique MCQs saved (${addedRes.duplicatesSkipped || 0} dupes filtered) · Total: ${st.stats.total}/${targetCount}.`);
    }

    topicBankGenJob.phase = topicBankGenJob.stopRequested ? 'stopped' : 'done';
    pushTopicGenLog(topicBankGenJob.stopRequested
      ? `⏹ Stopped cleanly. Total saved in "${meta.name}": ${topicBankGenJob.currentCount} MCQs.`
      : `🎉 Completed! Total saved in "${meta.name}": ${topicBankGenJob.currentCount} MCQs.`);
  } catch (err) {
    topicBankGenJob.phase = 'error';
    topicBankGenJob.error = String(err?.message || err);
    pushTopicGenLog(`❌ Error: ${topicBankGenJob.error}`);
  } finally {
    topicBankGenJob.running = false;
    topicBankGenJob.finishedAt = new Date().toISOString();
  }
}

async function handleTopicBanksRoute(req, res, url) {
  const p = url.pathname.slice('/api/loksewa/topic-banks'.length) || '/';
  try {
    if ((p === '/' || p === '') && req.method === 'GET') {
      return send(res, 200, { ok: true, banks: listTopicBanks(ROOT), job: topicBankGenJob });
    }
    if ((p === '/' || p === '') && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      if (!body.name && !body.slug) return send(res, 400, { ok: false, error: 'Topic name is required.' });
      const meta = createOrUpdateTopicBank(ROOT, body);
      return send(res, 200, { ok: true, meta, banks: listTopicBanks(ROOT) });
    }
    if (p === '/generate/status' && req.method === 'GET') {
      return send(res, 200, { ok: true, job: topicBankGenJob, banks: listTopicBanks(ROOT) });
    }
    if (p === '/generate/stop' && req.method === 'POST') {
      if (topicBankGenJob.running) {
        topicBankGenJob.stopRequested = true;
        pushTopicGenLog('Stop requested — finishing current Gemini Browser turn & keeping all saved questions...');
      }
      return send(res, 200, { ok: true, job: topicBankGenJob });
    }
    if (p === '/relook' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const name = String(body.name || topicBankGenJob.name || '').trim();
      const slug = slugifyBankName(body.slug || topicBankGenJob.slug || name);
      if (!slug) return send(res, 400, { ok: false, error: 'Topic / Studio Name is required before relooking.' });
      let meta = loadTopicMeta(ROOT, slug);
      if (!meta) {
        meta = createOrUpdateTopicBank(ROOT, {
          slug,
          name: name || slug,
          icon: String(body.icon || '🧬').trim(),
          examContext: String(body.examContext || 'Competitive Entrance Exams').trim(),
          language: String(body.language || 'English').trim(),
          targetCount: Math.max(10, Math.min(5000, Number(body.targetCount) || 200)),
          userPrompt: String(body.userPrompt || '').trim(),
        });
      }
      const gRes = await readLatestGeminiResponse({ preserveCodeBlocks: true, log: m => pushTopicGenLog(m) });
      const items = extractJsonArrayFromText(gRes?.text || '');
      if (!items.length) {
        return send(res, 400, {
          ok: false,
          error: `Read ${(gRes?.text || '').length} chars from open Gemini tab, but found 0 JSON syllabus/MCQ objects. Make sure Gemini finished outputting JSON.`,
          preview: String(gRes?.text || '').slice(0, 300),
        });
      }
      // Auto-detect whether the open Gemini tab contains MCQs or a Syllabus array!
      const looksLikeMcq = items.some(it => (it?.question || it?.q) && Array.isArray(it?.options || it?.o));
      if (looksLikeMcq) {
        const chName = String(body.chapterName || topicBankGenJob.currentChapter || meta.name || 'General').trim();
        const addedRes = addQuestionsToTopicBank(ROOT, meta.slug, items, { id: slugifyBankName(chName), name: chName });
        topicBankGenJob.slug = meta.slug;
        topicBankGenJob.name = meta.name;
        topicBankGenJob.currentCount = addedRes.state.stats.total;
        topicBankGenJob.phase = 'done';
        topicBankGenJob.error = '';
        pushTopicGenLog(`👁️ Relook imported +${addedRes.addedCount} unique MCQs (${addedRes.duplicatesSkipped || 0} dupes filtered) into "${meta.name}" (Total: ${addedRes.state.stats.total}).`);
        return send(res, 200, {
          ok: true,
          importedType: 'mcqs',
          addedCount: addedRes.addedCount,
          duplicatesSkipped: addedRes.duplicatesSkipped || 0,
          slug: meta.slug,
          state: addedRes.state,
          banks: listTopicBanks(ROOT),
          job: topicBankGenJob,
        });
      }
      // Otherwise treat as Syllabus array
      const parsedSyl = items
        .map(ch => ({
          id: slugifyBankName(ch?.id || ch?.name || ch?.title || 'chapter'),
          name: String(ch?.name || ch?.title || ch?.chapter || '').trim(),
          targetCount: Math.max(10, Number(ch?.targetCount || ch?.count || 40)),
        }))
        .filter(ch => ch.name);
      if (!parsedSyl.length) {
        return send(res, 400, { ok: false, error: 'Parsed JSON from open Gemini tab did not match MCQs or syllabus chapters.' });
      }
      meta = createOrUpdateTopicBank(ROOT, { ...meta, syllabus: parsedSyl });
      topicBankGenJob.slug = meta.slug;
      topicBankGenJob.name = meta.name;
      topicBankGenJob.phase = 'done';
      topicBankGenJob.error = '';
      pushTopicGenLog(`👁️ Relook saved syllabus with ${parsedSyl.length} chapters into "${meta.name}"!`);
      return send(res, 200, {
        ok: true,
        importedType: 'syllabus',
        chapterCount: parsedSyl.length,
        syllabus: parsedSyl,
        slug: meta.slug,
        banks: listTopicBanks(ROOT),
        job: topicBankGenJob,
      });
    }
    if (p === '/generate/start' && req.method === 'POST') {
      if (topicBankGenJob.running) {
        return send(res, 409, { ok: false, error: `A generation job is already running for "${topicBankGenJob.name}". Stop it first or wait.` });
      }
      const body = (await readBody(req, 2e6)) || {};
      const name = String(body.name || '').trim();
      if (!name) return send(res, 400, { ok: false, error: 'Topic / Studio Name is required (e.g. Biology Entrance).' });
      const opts = {
        slug: slugifyBankName(body.slug || name),
        name,
        icon: String(body.icon || '🧬').trim(),
        userPrompt: String(body.userPrompt || '').trim(),
        examContext: String(body.examContext || 'Competitive Entrance Exams').trim(),
        language: String(body.language || 'English').trim(),
        targetCount: Math.max(10, Math.min(5000, Number(body.targetCount) || 200)),
        batchSize: Math.max(10, Math.min(200, Number(body.batchSize) || 100)),
        useDeepResearch: Boolean(body.useDeepResearch),
        geminiModel: ['hydrogen', 'neon', 'auto', 'keep'].includes(String(body.geminiModel || '').toLowerCase())
          ? String(body.geminiModel).toLowerCase()
          : 'hydrogen',
        syllabusMode: body.syllabusMode === 'manual' ? 'manual' : 'auto',
        manualSyllabus: String(body.manualSyllabus || '').trim(),
      };
      // Fire asynchronously so UI can poll live batch-by-batch progress
      runTopicBankGenerationLoop(opts);
      return send(res, 202, { ok: true, started: true, slug: opts.slug, job: topicBankGenJob });
    }

    const segs = p.replace(/^\/+/, '').split('/');
    const slug = decodeURIComponent(segs[0] || '');
    const action = segs[1] || '';
    if (!slug) return send(res, 404, { ok: false, error: 'Topic bank slug required.' });

    if (action === 'state' && req.method === 'GET') {
      return send(res, 200, { ok: true, ...getTopicBankState(ROOT, slug) });
    }
    if (action === 'mark-sent' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const st = markTopicQuestionsSent(ROOT, slug, body.ids || [], { setName: body.setName, channel: body.channel });
      return send(res, 200, { ok: true, ...st });
    }
    if (action === 'unmark-sent' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const st = unmarkTopicQuestionsSent(ROOT, slug, body.ids || [], Boolean(body.resetAll));
      return send(res, 200, { ok: true, ...st });
    }
    if (action === 'add' && req.method === 'POST') {
      const body = (await readBody(req, 5e6)) || {};
      const resAdd = addQuestionsToTopicBank(ROOT, slug, body.questions || [], body.fallbackTopic);
      return send(res, 200, { ok: true, addedCount: resAdd.addedCount, ...resAdd.state });
    }
    if (action === 'delete-question' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const st = deleteTopicQuestion(ROOT, slug, body.id);
      return send(res, 200, { ok: true, ...st });
    }
    if (!action && req.method === 'DELETE') {
      const out = deleteTopicBank(ROOT, slug);
      return send(res, 200, { ok: true, ...out, banks: listTopicBanks(ROOT) });
    }
    return send(res, 404, { ok: false, error: 'Topic Banks route not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err.message });
  }
}

async function handleAgentRouterRoute(req, res, url) {
  const sub = url.pathname.slice('/api/agent-router/'.length);
  try {
    if (sub === 'state' && req.method === 'GET') {
      return send(res, 200, { ok: true, state: getAgentRouterPublicState(ROOT) });
    }
    if (sub === 'check-now' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const force = Boolean(body.force);
      const trigger = force ? 'manual-force' : 'manual';
      const out = await runAgentRouterCheckin(ROOT, { force, trigger });
      return send(res, 200, { ok: Boolean(out.ok), ...out });
    }
    if (sub === 'settings' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const state = updateAgentRouterSettings(ROOT, body);
      return send(res, 200, { ok: true, state });
    }
    if (sub === 'open-browser' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const out = await openAgentRouterInDebugChrome(body.target || 'console');
      return send(res, 200, { ok: true, ...out });
    }
    if (sub === 'reset-today' && req.method === 'POST') {
      const state = resetTodayCheckin(ROOT);
      return send(res, 200, { ok: true, state });
    }
    if (sub === 'mark-today' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const state = markLoggedInTodayManually(ROOT, {
        account: body.account || null,
        note: body.note || 'Marked manually by user',
      });
      return send(res, 200, { ok: true, state });
    }
    return send(res, 404, { ok: false, error: 'Agent Router route not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err?.message || String(err) });
  }
}

async function handleLoksewaFbPdfRoute(req, res, url) {
  const sub = url.pathname.slice('/api/loksewa/fb-pdf'.length).replace(/^\/+/, '');
  try {
    if ((sub === '' || sub === 'state') && req.method === 'GET') {
      return send(res, 200, {
        ok: true,
        config: getPublicFbPdfConfig(ROOT),
        library: readFbPdfLibrary(ROOT),
      });
    }
    if (sub === 'config' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const config = saveFbPdfConfig(ROOT, body);
      return send(res, 200, { ok: true, config });
    }
    if (sub === 'download' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const out = await downloadFacebookToPdf(ROOT, {
        url: body.url,
        title: body.title,
        addLinks: Boolean(body.addLinks),
        cookiesFromBrowser: body.cookiesFromBrowser || '',
      });
      return send(res, 200, { ...out, config: getPublicFbPdfConfig(ROOT) });
    }
    if (sub === 'upload' && req.method === 'POST') {
      const body = (await readBody(req, 65e6)) || {};
      const out = saveUploadedPdfToLibrary(ROOT, {
        filename: body.filename,
        base64: body.base64,
        title: body.title,
      });
      return send(res, 200, { ...out, config: getPublicFbPdfConfig(ROOT) });
    }
    if (sub === 'progress' && req.method === 'GET') {
      const itemId = url.searchParams.get('itemId') || '';
      return send(res, 200, { ok: true, progress: getFbPdfExtractionProgress(itemId) });
    }
    if (sub === 'extract' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const out = await extractFromFbPdf(ROOT, {
        itemId: body.itemId,
        engine: body.engine || 'gemini-api',
        contentType: body.contentType || 'auto',
        language: body.language || 'auto',
        customInstruction: body.customInstruction || '',
        model: body.model || '',
        apiKey: body.apiKey || '',
        pagesPerBatch: body.pagesPerBatch,
      });
      return send(res, 200, { ...out, config: getPublicFbPdfConfig(ROOT) });
    }
    if (sub === 'convert-to-gk' && req.method === 'POST') {
      const body = (await readBody(req, 2e6)) || {};
      const out = await convertExtractionToGkMcqs(ROOT, {
        itemId: body.itemId,
        count: body.count,
        engine: body.engine || 'gemini-api',
        model: body.model || '',
        apiKey: body.apiKey || '',
      });
      return send(res, 200, out);
    }
    if (sub.startsWith('item/') && req.method === 'DELETE') {
      const id = decodeURIComponent(sub.slice('item/'.length));
      const library = deleteFbPdfItem(ROOT, id);
      return send(res, 200, { ok: true, library });
    }
    return send(res, 404, { ok: false, error: 'Loksewa FB-PDF route not found.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err?.message || String(err) });
  }
}

const photoExplorerRenderJobs = new Map();

async function handlePhotoExplorerRoute(req, res, url) {
  const sub = url.pathname.slice('/api/photo-explorer/'.length);
  try {
    // Frame-exact deterministic 60fps MP4 renderer (pipes JPEG frames directly into FFmpeg stdin — zero stutter!)
    if (sub === 'render/start' && req.method === 'POST') {
      const body = (await readBody(req, 1e6)) || {};
      const fps = Math.max(24, Math.min(60, Number(body.fps) || 60));
      const rawName = String(body.name || 'photo-explorer').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 80) || 'photo-explorer';
      const rawAudio = String(body.audio || '').replace(/[^a-zA-Z0-9._-]+/g, '');
      const audioFile = rawAudio
        ? path.join(ROOT, 'projects', 'photo-explorer', 'assets', 'everest-25d', path.basename(rawAudio))
        : '';
      const hasAudio = Boolean(audioFile && fs.existsSync(audioFile));

      const rendersDir = path.join(ROOT, 'projects', 'photo-explorer', 'renders');
      fs.mkdirSync(rendersDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const outMp4 = path.join(rendersDir, `${rawName}-${stamp}.mp4`);

      const bin = findFfmpegBinary();
      const args = [
        '-y',
        '-f', 'image2pipe',
        '-vcodec', 'mjpeg',
        '-framerate', String(fps),
        '-i', 'pipe:0',
        ...(hasAudio ? ['-i', audioFile] : []),
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-crf', '17',
        '-pix_fmt', 'yuv420p',
        '-r', String(fps),
        ...(hasAudio ? ['-c:a', 'aac', '-b:a', '192k', '-shortest'] : ['-an']),
        '-movflags', '+faststart',
        outMp4,
      ];

      const child = spawn(bin, args, { stdio: ['pipe', 'ignore', 'pipe'] });
      let errText = '';
      child.stderr.on('data', d => { errText += d.toString(); });
      const donePromise = new Promise((resolve, reject) => {
        child.on('error', reject);
        child.on('close', code => (code === 0 ? resolve() : reject(new Error(errText || `ffmpeg exited ${code}`))));
      });

      const jobId = `pe-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      photoExplorerRenderJobs.set(jobId, { child, outMp4, donePromise, frames: 0, createdAt: Date.now() });
      return send(res, 200, { ok: true, jobId, fps, hasAudio });
    }

    if (sub === 'render/frames' && req.method === 'POST') {
      const jobId = String(url.searchParams.get('jobId') || '');
      const job = photoExplorerRenderJobs.get(jobId);
      if (!job) return send(res, 404, { ok: false, error: 'Render job not found.' });

      const chunks = [];
      let total = 0;
      const limit = 80 * 1024 * 1024;
      for await (const chunk of req) {
        total += chunk.length;
        if (total > limit) return send(res, 413, { ok: false, error: 'Frame batch too large.' });
        chunks.push(chunk);
      }
      const batchBuf = Buffer.concat(chunks);
      // Concatenated raw JPEG buffers work directly with FFmpeg image2pipe mjpeg demuxer!
      if (batchBuf.length) {
        if (!job.child.stdin.write(batchBuf)) {
          await new Promise(resolve => job.child.stdin.once('drain', resolve));
        }
        job.frames += Number(url.searchParams.get('count') || 1);
      }
      return send(res, 200, { ok: true, frames: job.frames });
    }

    if (sub === 'render/finish' && req.method === 'POST') {
      const jobId = String(url.searchParams.get('jobId') || '');
      const job = photoExplorerRenderJobs.get(jobId);
      if (!job) return send(res, 404, { ok: false, error: 'Render job not found.' });
      photoExplorerRenderJobs.delete(jobId);

      job.child.stdin.end();
      await job.donePromise;
      const mp4Buf = fs.readFileSync(job.outMp4);
      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Content-Length': mp4Buf.length,
        'X-Saved-File': path.relative(ROOT, job.outMp4).replace(/\\/g, '/'),
      });
      return res.end(mp4Buf);
    }

    if (sub === 'render/abort' && req.method === 'POST') {
      const jobId = String(url.searchParams.get('jobId') || '');
      const job = photoExplorerRenderJobs.get(jobId);
      if (job) {
        photoExplorerRenderJobs.delete(jobId);
        try { job.child.kill('SIGKILL'); } catch {}
        fs.rmSync(job.outMp4, { force: true });
      }
      return send(res, 200, { ok: true });
    }

    if (sub === 'proxy-image' && req.method === 'GET') {
      const target = String(url.searchParams.get('url') || '').trim();
      if (!/^https?:\/\//i.test(target)) {
        return send(res, 400, { ok: false, error: 'Provide an http:// or https:// image URL.' });
      }
      const upstream = await fetch(target, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36' },
        redirect: 'follow',
      });
      if (!upstream.ok) {
        return send(res, 502, { ok: false, error: `Upstream image returned HTTP ${upstream.status}` });
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!/^image\//i.test(contentType)) {
        return send(res, 400, { ok: false, error: `URL did not return an image (${contentType}).` });
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length > 45 * 1024 * 1024) {
        return send(res, 413, { ok: false, error: 'Image exceeds 45 MB limit.' });
      }
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': buf.length,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      return res.end(buf);
    }

    if (sub === 'export-mp4' && req.method === 'POST') {
      const rawName = String(url.searchParams.get('name') || 'photo-explorer').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 80) || 'photo-explorer';
      const rawAudio = String(url.searchParams.get('audio') || '').replace(/[^a-zA-Z0-9._-]+/g, '');
      const audioFile = rawAudio
        ? path.join(ROOT, 'projects', 'photo-explorer', 'assets', 'everest-25d', path.basename(rawAudio))
        : '';
      const hasAudio = Boolean(audioFile && fs.existsSync(audioFile));
      const chunks = [];
      let total = 0;
      const limit = 250 * 1024 * 1024;
      for await (const chunk of req) {
        total += chunk.length;
        if (total > limit) return send(res, 413, { ok: false, error: 'Recording too large.' });
        chunks.push(chunk);
      }
      const webmBuf = Buffer.concat(chunks);
      if (!webmBuf.length) return send(res, 400, { ok: false, error: 'Empty video payload.' });

      const rendersDir = path.join(ROOT, 'projects', 'photo-explorer', 'renders');
      fs.mkdirSync(rendersDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const inWebm = path.join(rendersDir, `${rawName}-${stamp}.tmp.webm`);
      const outMp4 = path.join(rendersDir, `${rawName}-${stamp}.mp4`);
      fs.writeFileSync(inWebm, webmBuf);
      try {
        const bin = findFfmpegBinary();
        const args = hasAudio
          ? [
              '-y', '-i', inWebm, '-i', audioFile,
              '-c:v', 'libx264', '-preset', 'fast', '-crf', '18',
              '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
              '-shortest', '-movflags', '+faststart', outMp4,
            ]
          : [
              '-y', '-i', inWebm,
              '-c:v', 'libx264', '-preset', 'fast', '-crf', '18',
              '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
              '-an', outMp4,
            ];
        await runFfmpegArgs(bin, args);
      } finally {
        fs.rmSync(inWebm, { force: true });
      }
      const mp4Buf = fs.readFileSync(outMp4);
      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Content-Length': mp4Buf.length,
        'X-Saved-File': path.relative(ROOT, outMp4).replace(/\\/g, '/'),
      });
      return res.end(mp4Buf);
    }

    return send(res, 404, { ok: false, error: 'Unknown photo-explorer endpoint.' });
  } catch (err) {
    return send(res, 500, { ok: false, error: err?.message || String(err) });
  }
}

async function handleIqworksRoute(req, res, url) {
  const p = url.pathname.slice('/api/iqworks'.length);
  try {
    if (p === '/state' && req.method === 'GET') {
      return send(res, 200, getIqworksState(ROOT));
    }
    if (p === '/upload-image' && req.method === 'POST') {
      const body = await readBody(req, 25 * 1024 * 1024);
      const saved = saveIqImage(ROOT, body || {});
      return send(res, 200, { ok: true, image: saved });
    }
    if (p === '/download-image-url' && req.method === 'POST') {
      const body = await readBody(req, 2 * 1024 * 1024);
      const saved = await downloadIqImageFromUrl(ROOT, body || {});
      return send(res, 200, { ok: true, image: saved });
    }
    if (p === '/firestore-import' && req.method === 'POST') {
      const body = await readBody(req, 5 * 1024 * 1024);
      const out = await fetchFirestoreIqQuestions(ROOT, body || {});
      return send(res, 200, out);
    }
    if (p === '/validate' && req.method === 'POST') {
      const body = await readBody(req, 5 * 1024 * 1024);
      const job = body?.job || body;
      const validation = validateIqJob(job);
      return send(res, 200, { ok: true, validation });
    }
    if (p === '/tts-preview' && req.method === 'POST') {
      const body = await readBody(req, 5 * 1024 * 1024);
      const out = await previewIqTts(ROOT, body || {});
      return send(res, 200, out);
    }
    if (p === '/generate-svg' && req.method === 'POST') {
      const body = await readBody(req, 5 * 1024 * 1024);
      const out = await generateIqQuestionSvg(ROOT, body || {});
      return send(res, 200, out);
    }
    if (p === '/apply-svg-firestore' && req.method === 'POST') {
      const body = await readBody(req, 5 * 1024 * 1024);
      const out = await uploadSvgAndUpdateFirestore(ROOT, body || {});
      return send(res, 200, out);
    }
    if (p === '/pending-svg-upgrades' && req.method === 'GET') {
      return send(res, 200, { ok: true, batches: listPendingSvgUpgrades(ROOT) });
    }
    if (p === '/apply-svg-batch' && req.method === 'POST') {
      const body = await readBody(req, 5 * 1024 * 1024);
      const out = await applySvgBatchToFirestore(ROOT, body || {});
      return send(res, 200, out);
    }
    if (p === '/analyze' && req.method === 'POST') {
      const body = await readBody(req, 10 * 1024 * 1024);
      const result = await analyzeIqImageWithAI(ROOT, {
        ...(body || {}),
        log: msg => console.log(`[iqworks] ${msg}`),
      });
      return send(res, 200, result);
    }
    if (p === '/jobs' && req.method === 'POST') {
      const body = await readBody(req, 5 * 1024 * 1024);
      const saved = saveIqJob(ROOT, body?.job || body);
      return send(res, 200, { ok: true, job: saved });
    }
    if (p.startsWith('/jobs/') && req.method === 'DELETE') {
      const id = decodeURIComponent(p.slice('/jobs/'.length));
      return send(res, 200, deleteIqJob(ROOT, id));
    }
    if (p === '/render' && req.method === 'POST') {
      const body = await readBody(req, 10 * 1024 * 1024);
      const out = await renderIqJobOnServer(ROOT, body || {});
      return send(res, 200, out);
    }
    if (p === '/publish-server' && req.method === 'POST') {
      const body = await readBody(req, 2 * 1024 * 1024);
      const out = await publishLastIqVideoOnServer(ROOT, body || {});
      return send(res, 200, out);
    }
    if (p.startsWith('/videos/') && req.method === 'DELETE') {
      const fname = decodeURIComponent(p.slice('/videos/'.length));
      return send(res, 200, deleteIqVideo(ROOT, fname));
    }
    return send(res, 404, { ok: false, error: 'Unknown iqworks endpoint.' });
  } catch (err) {
    return send(res, 400, { ok: false, error: err?.message || String(err) });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === '/api/health') return send(res, 200, { ok: true, service: 'aiprojects-flow', root: ROOT, jobApi: 1, tiktokApi: 1, facebookApi: 1, telegramApi: 1, flowProjectApi: 1, serverApi: 1, explainerApi: 1, csvImagesApi: 1, loksewaApi: 1, purplestickApi: 1, cringyClipsApi: 1, fbDownloaderApi: 1, liveHostApi: 1, live4QuestionsApi: 1, videoStudioApi: 1, notebookVideosApi: 1, topicPlannerApi: 1, nepalMapStudioApi: 1, schedulePostsApi: 1, agentRouterApi: 1, loksewaFbPdfApi: 1, photoExplorerApi: 1, iqworksApi: 1, busy: queue.busy() || tiktok.busy() || facebook.busy() || telegram.busy(), models: VIDEO_MODELS, durations: DURATIONS, aspects: ASPECTS });
  if (url.pathname === '/api/server') return handleServerControl(req, res);
  if (url.pathname.startsWith('/api/iqworks/')) return handleIqworksRoute(req, res, url);
  if (url.pathname.startsWith('/api/photo-explorer/')) return handlePhotoExplorerRoute(req, res, url);
  if (url.pathname.startsWith('/api/agent-router/')) return handleAgentRouterRoute(req, res, url);
  if (url.pathname.startsWith('/api/music-visualizer/')) return handleMusicVisualizerRoute(req, res, url);
  if (url.pathname.startsWith('/api/schedule-posts/')) return handleSchedulePostsRoute(req, res, url);
  if (url.pathname.startsWith('/api/loksewa/fb-pdf')) return handleLoksewaFbPdfRoute(req, res, url);
  if (url.pathname.startsWith('/api/loksewa/topic-banks')) return handleTopicBanksRoute(req, res, url);
  if (url.pathname.startsWith('/api/nepal-map-studio/')) return handleNepalMapStudioRoute(req, res, url);
  if (url.pathname.startsWith('/api/topic-planner/')) return handleTopicPlannerRoute(req, res, url);
  if (url.pathname.startsWith('/api/notebook-videos/')) return handleNotebookVideosRoute(req, res, url);
  if (url.pathname.startsWith('/api/video-studio/')) return handleVideoStudioRoute(req, res, url);
  if (url.pathname.startsWith('/api/live4-questions/')) return handleLive4QuestionsRoute(req, res, url);
  if (url.pathname.startsWith('/api/live-host/')) return handleLiveHostRoute(req, res, url);
  if (url.pathname.startsWith('/api/fb-downloader/')) return handleFbDownloaderRoute(req, res, url);
  if (url.pathname.startsWith('/api/human-evolution/')) return handleHumanEvolutionRoute(req, res, url);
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

// Disable Node's 5-minute default requestTimeout so long HF video renders & uploads never drop.
server.requestTimeout = 0;
server.headersTimeout = 0;
server.keepAliveTimeout = 600_000;

// Retries briefly so a restart can take over the port the previous copy just released.
let listenAttempts = 0;
server.on('error', err => {
  if (err.code === 'EADDRINUSE' && ++listenAttempts < 20) return setTimeout(() => server.listen(PORT, '127.0.0.1'), 250);
  console.error(err.message);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`aiprojects running at http://127.0.0.1:${PORT}/projects/daily-motivations/`);
  startSchedulePostsTicker(ROOT);
  startAgentRouterAutoCheck(ROOT);
});
