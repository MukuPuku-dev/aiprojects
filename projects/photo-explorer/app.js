import {
  ASPECT_PRESETS,
  DEFAULT_EVEREST_PHOTO,
  TEMPLATES,
  detectSmartWaypoints,
} from './templates.js';
import { renderPhotoFrame } from './renderer.js';
import { loadEverest25DPack, renderLiving25DFrame } from './living25d.js';

const $ = (id) => document.getElementById(id);

const canvas = $('stageCanvas');
const dropzone = $('dropzone');
const fileInput = $('fileInput');
const urlInput = $('urlInput');
const minimapEditor = $('minimapEditor');
const minimapImg = $('minimapImg');
const minimapSvg = $('minimapSvg');
const waypointLayer = $('waypointLayer');
const waypointHint = $('waypointHint');
const pathStopList = $('pathStopList');
const btnAddStopMode = $('btnAddStopMode');
const btnUseCustomPath = $('btnUseCustomPath');
const btnTwoPointReset = $('btnTwoPointReset');
const pathEasingSelect = $('pathEasingSelect');
const templateGrid = $('templateGrid');
const scrubber = $('scrubber');
const timecode = $('timecode');
const statusToast = $('statusToast');
const photoDimsPill = $('photoDimsPill');
const photoNameSub = $('photoNameSub');
const zoomSlider = $('zoomSlider');
const zoomValue = $('zoomValue');
const vignetteToggle = $('vignetteToggle');
const btnPlayPause = $('btnPlayPause');
const btnLoop = $('btnLoop');
const btnExportMp4 = $('btnExportMp4');
const btnExportWebm = $('btnExportWebm');
const activeDurationLabel = $('activeDurationLabel');
const living25dCard = $('living25dCard');
const parallaxSlider = $('parallaxSlider');
const parallaxValue = $('parallaxValue');
const cloudsToggle = $('cloudsToggle');
const plumeToggle = $('plumeToggle');
const sunriseToggle = $('sunriseToggle');
const soundToggle = $('soundToggle');
const endTextInput = $('endTextInput');

const scoreAudio = new Audio();
scoreAudio.preload = 'auto';
let loadedAudioDuration = null;

const state = {
  img: null,
  everest25d: null,
  photoName: DEFAULT_EVEREST_PHOTO.name,
  templateId: TEMPLATES[0].id,
  durationSec: 15,
  aspect: '9:16',
  hudMode: 'clean',
  zoomMultiplier: 1.0,
  vignette: false,
  living: {
    parallaxStrength: 1.0,
    cloudsOn: true,
    plumeOn: true,
    sunriseOn: true,
    soundOn: true,
    endText: '8,848.86 m',
  },
  waypoints: structuredClone(DEFAULT_EVEREST_PHOTO.waypoints).map(w => ({ ...w, zoom: 'pan', hold: 0 })),
  pathEasing: 'smooth',
  addPointMode: false,
  selectedWaypoint: 0,
  playing: true,
  loop: true,
  progress: 0,
  lastTickMs: performance.now(),
  exporting: false,
};

let toastTimer = null;
function showToast(msg, { error = false, sticky = false } = {}) {
  clearTimeout(toastTimer);
  statusToast.textContent = msg;
  statusToast.classList.toggle('error', Boolean(error));
  statusToast.classList.add('show');
  if (!sticky) {
    toastTimer = setTimeout(() => statusToast.classList.remove('show'), 3200);
  }
}
function hideToast() {
  clearTimeout(toastTimer);
  statusToast.classList.remove('show');
}

function activeTemplate() {
  return TEMPLATES.find(t => t.id === state.templateId) || TEMPLATES[0];
}

function applyCanvasAspect() {
  const preset = ASPECT_PRESETS[state.aspect] || ASPECT_PRESETS['9:16'];
  canvas.width = preset.width;
  canvas.height = preset.height;
}

function renderTemplateCards() {
  templateGrid.innerHTML = '';
  for (const tpl of TEMPLATES) {
    const btn = document.createElement('button');
    btn.className = `template-card${tpl.id === state.templateId ? ' active' : ''}`;
    btn.type = 'button';
    btn.dataset.templateId = tpl.id;
    btn.innerHTML = `
      <div class="tpl-icon">${tpl.icon}</div>
      <div class="tpl-body">
        <div class="tpl-head">
          <span class="tpl-name">${tpl.name}</span>
          <span class="tpl-badge">${tpl.badge}</span>
        </div>
        <div class="tpl-desc">${tpl.description}</div>
      </div>
    `;
    btn.addEventListener('click', () => {
      state.templateId = tpl.id;
      state.progress = 0;
      state.playing = true;
      updatePlayButton();
      renderTemplateCards();
      drawCurrentFrame();
      syncLivingAudio(true);
    });
    templateGrid.appendChild(btn);
  }
}

function getMinimapImageBox() {
  const boxW = minimapEditor.clientWidth;
  const boxH = minimapImg.clientHeight;
  const imgAspect = state.img.naturalWidth / state.img.naturalHeight;
  const boxAspect = boxW / Math.max(1, boxH);
  let drawW = boxW;
  let drawH = boxH;
  if (imgAspect > boxAspect) drawH = boxW / imgAspect;
  else drawW = boxH * imgAspect;
  return { boxW, boxH, drawW, drawH, offsetX: (boxW - drawW) / 2, offsetY: (boxH - drawH) / 2 };
}

function activateCustomPath(restart = false) {
  if (state.templateId !== 'pan-custom-path') {
    state.templateId = 'pan-custom-path';
    renderTemplateCards();
  }
  if (restart) {
    state.progress = 0;
    state.playing = true;
    state.lastTickMs = performance.now();
    updatePlayButton();
  }
  drawCurrentFrame();
}

function renderStopList() {
  pathStopList.innerHTML = '';
  state.waypoints.forEach((wp, idx) => {
    const row = document.createElement('div');
    row.className = `path-stop-row${idx === state.selectedWaypoint ? ' selected' : ''}`;
    row.innerHTML = `
      <span class="stop-badge">${idx + 1}</span>
      <span class="stop-coords">${Math.round(wp.x * 100)}%, ${Math.round(wp.y * 100)}%</span>
      <select class="stop-select" data-field="zoom" title="Zoom at Point ${idx + 1}">
        <option value="pan"${(wp.zoom || 'pan') === 'pan' ? ' selected' : ''}>1:1 Pan</option>
        <option value="fit"${wp.zoom === 'fit' ? ' selected' : ''}>Full Fit</option>
        <option value="1.4"${String(wp.zoom) === '1.4' ? ' selected' : ''}>1.4× Close</option>
        <option value="1.8"${String(wp.zoom) === '1.8' ? ' selected' : ''}>1.8× Macro</option>
        <option value="2.2"${String(wp.zoom) === '2.2' ? ' selected' : ''}>2.2× Deep</option>
      </select>
      <select class="stop-select" data-field="hold" title="Pause at Point ${idx + 1}">
        <option value="0"${Number(wp.hold || 0) === 0 ? ' selected' : ''}>No pause</option>
        <option value="1"${Number(wp.hold) === 1 ? ' selected' : ''}>Pause 1</option>
        <option value="2"${Number(wp.hold) === 2 ? ' selected' : ''}>Pause 2</option>
      </select>
      ${state.waypoints.length > 2 ? `<button type="button" class="stop-del" title="Remove Point ${idx + 1}">×</button>` : ''}
    `;
    row.addEventListener('click', (e) => {
      if (e.target.closest('select, button')) return;
      state.selectedWaypoint = idx;
      renderWaypoints();
    });
    row.querySelector('[data-field="zoom"]').addEventListener('change', (e) => {
      wp.zoom = e.target.value;
      activateCustomPath(false);
    });
    row.querySelector('[data-field="hold"]').addEventListener('change', (e) => {
      wp.hold = Number(e.target.value);
      activateCustomPath(false);
    });
    const delBtn = row.querySelector('.stop-del');
    if (delBtn) {
      delBtn.addEventListener('click', () => {
        if (state.waypoints.length <= 2) return;
        state.waypoints.splice(idx, 1);
        state.selectedWaypoint = Math.min(state.selectedWaypoint, state.waypoints.length - 1);
        renderWaypoints();
        activateCustomPath(false);
      });
    }
    pathStopList.appendChild(row);
  });
}

let draggingPinIndex = -1;
let didDragPin = false;

function renderWaypoints() {
  waypointLayer.innerHTML = '';
  minimapSvg.innerHTML = '';
  if (!state.img || !minimapImg.clientWidth) return;

  const { boxW, boxH, drawW, drawH, offsetX, offsetY } = getMinimapImageBox();
  minimapSvg.setAttribute('viewBox', `0 0 ${boxW} ${boxH}`);

  // Draw glowing trajectory path connecting Point 1 -> 2 -> 3 ...
  if (state.waypoints.length >= 2) {
    const ptsAttr = state.waypoints
      .map(wp => `${(offsetX + wp.x * drawW).toFixed(1)},${(offsetY + wp.y * drawH).toFixed(1)}`)
      .join(' ');
    minimapSvg.innerHTML = `
      <polyline points="${ptsAttr}" fill="none" stroke="rgba(56,189,248,0.85)" stroke-width="2.4" stroke-dasharray="6 4" stroke-linecap="round" stroke-linejoin="round" />
    `;
  }

  state.waypoints.forEach((wp, idx) => {
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = `waypoint-pin${idx === state.selectedWaypoint ? ' selected' : ''}`;
    pin.textContent = String(idx + 1);
    pin.title = `Point ${idx + 1}: drag to move`;
    pin.style.left = `${offsetX + wp.x * drawW}px`;
    pin.style.top = `${offsetY + wp.y * drawH}px`;

    pin.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      draggingPinIndex = idx;
      didDragPin = false;
      state.selectedWaypoint = idx;
      pin.setPointerCapture?.(e.pointerId);
      renderStopList();
    });

    pin.addEventListener('pointermove', (e) => {
      if (draggingPinIndex !== idx) return;
      didDragPin = true;
      const rect = minimapEditor.getBoundingClientRect();
      const box = getMinimapImageBox();
      const nx = Math.max(0.03, Math.min(0.97, (e.clientX - rect.left - box.offsetX) / box.drawW));
      const ny = Math.max(0.03, Math.min(0.97, (e.clientY - rect.top - box.offsetY) / box.drawH));
      wp.x = Number(nx.toFixed(3));
      wp.y = Number(ny.toFixed(3));
      pin.style.left = `${box.offsetX + wp.x * box.drawW}px`;
      pin.style.top = `${box.offsetY + wp.y * box.drawH}px`;
      const ptsAttr = state.waypoints
        .map(w => `${(box.offsetX + w.x * box.drawW).toFixed(1)},${(box.offsetY + w.y * box.drawH).toFixed(1)}`)
        .join(' ');
      minimapSvg.innerHTML = `<polyline points="${ptsAttr}" fill="none" stroke="rgba(56,189,248,0.85)" stroke-width="2.4" stroke-dasharray="6 4" stroke-linecap="round" stroke-linejoin="round" />`;
      drawCurrentFrame();
    });

    pin.addEventListener('pointerup', (e) => {
      if (draggingPinIndex === idx) {
        draggingPinIndex = -1;
        pin.releasePointerCapture?.(e.pointerId);
        renderWaypoints();
        if (didDragPin) activateCustomPath(false);
      }
    });

    pin.addEventListener('click', (e) => {
      e.stopPropagation();
      if (didDragPin) { didDragPin = false; return; }
      state.selectedWaypoint = idx;
      renderWaypoints();
      waypointHint.textContent = `Selected Point #${idx + 1}. Drag it or click anywhere on the photo to move it.`;
    });

    waypointLayer.appendChild(pin);
  });

  renderStopList();
}

minimapEditor.addEventListener('click', (e) => {
  if (!state.img || didDragPin) return;
  const rect = minimapEditor.getBoundingClientRect();
  const { drawW, drawH, offsetX, offsetY } = getMinimapImageBox();
  const nx = Math.max(0.03, Math.min(0.97, (e.clientX - rect.left - offsetX) / drawW));
  const ny = Math.max(0.03, Math.min(0.97, (e.clientY - rect.top - offsetY) / drawH));

  if (state.addPointMode) {
    if (state.waypoints.length >= 12) {
      showToast('Maximum 12 custom path points reached.', { error: true });
      return;
    }
    const nextIdx = state.waypoints.length;
    state.waypoints.push({
      x: Number(nx.toFixed(3)),
      y: Number(ny.toFixed(3)),
      zoom: 'pan',
      hold: 0,
      label: `Point ${nextIdx + 1}`,
    });
    state.selectedWaypoint = nextIdx;
    renderWaypoints();
    activateCustomPath(true);
    showToast(`Added Point #${nextIdx + 1} to your custom path!`);
    return;
  }

  const wp = state.waypoints[state.selectedWaypoint];
  if (wp) {
    wp.x = Number(nx.toFixed(3));
    wp.y = Number(ny.toFixed(3));
    renderWaypoints();
    activateCustomPath(false);
    showToast(`Moved Point #${state.selectedWaypoint + 1} to (${Math.round(nx * 100)}%, ${Math.round(ny * 100)}%)`);
  }
});

function updatePlayButton() {
  btnPlayPause.textContent = state.playing ? '⏸ Pause' : '▶ Play';
}

function updateTimecode() {
  const cur = (state.progress * state.durationSec).toFixed(1).padStart(4, '0');
  const tot = state.durationSec.toFixed(1);
  timecode.textContent = `${cur}s / ${tot}s`;
  scrubber.value = String(Math.round(state.progress * 1000));
}

function syncLivingAudio(forceSeek = false) {
  const isLiving = activeTemplate().mode === 'living25d';
  living25dCard.style.borderColor = isLiving ? 'rgba(245, 158, 11, 0.55)' : '';
  if (!isLiving || !state.living.soundOn || state.exporting || !state.playing) {
    if (!scoreAudio.paused) scoreAudio.pause();
    return;
  }
  if (loadedAudioDuration !== state.durationSec) {
    loadedAudioDuration = state.durationSec;
    scoreAudio.src = `./assets/everest-25d/everest-score-${state.durationSec}s.wav`;
    scoreAudio.load();
    forceSeek = true;
  }
  const targetTime = state.progress * state.durationSec;
  if (forceSeek || Math.abs((scoreAudio.currentTime || 0) - targetTime) > 0.35) {
    try { scoreAudio.currentTime = Math.max(0, Math.min(state.durationSec - 0.05, targetTime)); } catch {}
  }
  if (scoreAudio.paused) {
    scoreAudio.play().catch(() => {});
  }
}

function drawCurrentFrame() {
  const tpl = activeTemplate();
  if (tpl.mode === 'living25d' && state.everest25d) {
    renderLiving25DFrame(canvas, state.everest25d, {
      progress: state.progress,
      durationSec: state.durationSec,
      variant: tpl.variant || 'climb',
      zoomMultiplier: state.zoomMultiplier,
      parallaxStrength: state.living.parallaxStrength,
      cloudsOn: state.living.cloudsOn,
      plumeOn: state.living.plumeOn,
      sunriseOn: state.living.sunriseOn,
      endText: state.living.endText,
      vignette: true,
    });
    updateTimecode();
    return;
  }
  if (!state.img) return;
  renderPhotoFrame(canvas, {
    img: state.img,
    template: tpl,
    progress: state.progress,
    durationSec: state.durationSec,
    waypoints: state.waypoints,
    customPath: { points: state.waypoints, easing: state.pathEasing },
    zoomMultiplier: state.zoomMultiplier,
    hudMode: state.hudMode,
    vignette: state.vignette,
  });
  updateTimecode();
}

function loadImageElement(src, { name = 'Custom Photo', presetWaypoints = null } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      state.img = img;
      state.photoName = name;
      photoNameSub.textContent = name;
      const mp = ((img.naturalWidth * img.naturalHeight) / 1e6).toFixed(1);
      photoDimsPill.textContent = `${img.naturalWidth} × ${img.naturalHeight} px · ${mp} MP`;
      minimapImg.src = src;
      state.waypoints = (presetWaypoints
        ? structuredClone(presetWaypoints)
        : detectSmartWaypoints(img)
      ).map(w => ({ zoom: 'pan', hold: 0, ...w }));
      state.selectedWaypoint = 0;
      state.progress = 0;
      state.playing = true;
      updatePlayButton();
      minimapImg.onload = () => renderWaypoints();
      setTimeout(renderWaypoints, 80);
      drawCurrentFrame();
      resolve(img);
    };
    img.onerror = () => reject(new Error('Could not decode image. Check the file or URL.'));
    img.src = src;
  });
}

async function handleFileUpload(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('Please select a valid image file (JPG, PNG, WebP).', { error: true });
    return;
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    await loadImageElement(objectUrl, { name: file.name });
    showToast(`Loaded "${file.name}" with 5 auto-detected focal points!`);
  } catch (err) {
    showToast(err.message, { error: true });
  }
}

async function handleUrlLoad(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(clean)) {
    showToast('Enter a valid http:// or https:// image URL.', { error: true });
    return;
  }
  showToast('Fetching photo via local proxy…', { sticky: true });
  const proxyUrl = `/api/photo-explorer/proxy-image?url=${encodeURIComponent(clean)}`;
  const shortName = (() => {
    try {
      const u = new URL(clean);
      return decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || u.hostname);
    } catch {
      return 'Linked Photo';
    }
  })();

  try {
    await loadImageElement(proxyUrl, { name: shortName });
    showToast(`Loaded "${shortName}" from URL!`);
  } catch {
    // Fallback to direct load if running without Story Studio server
    try {
      await loadImageElement(clean, { name: shortName });
      showToast(`Loaded "${shortName}" directly!`);
    } catch {
      showToast('Failed to load image URL. Make sure it points directly to an image.', { error: true });
    }
  }
}

function canvasToJpegBlob(targetCanvas, quality = 0.94) {
  return new Promise((resolve, reject) => {
    targetCanvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('Canvas frame capture failed'))),
      'image/jpeg',
      quality
    );
  });
}

// --- Frame-Exact Deterministic 60fps MP4 Export (Zero Stutter, Zero Dropped Frames!) ---
async function exportExactMp4({ fps = 60 } = {}) {
  if ((!state.img && !state.everest25d) || state.exporting) return;
  state.exporting = true;
  const wasPlaying = state.playing;
  state.playing = false;
  updatePlayButton();
  syncLivingAudio(false);
  btnExportMp4.disabled = true;
  btnExportWebm.disabled = true;

  const tpl = activeTemplate();
  const durSec = state.durationSec;
  const totalFrames = Math.round(durSec * fps);
  const safeBase = `photo-explorer-${tpl.id}-${durSec}s-${fps}fps-${state.aspect.replace(':', 'x')}`;
  const audioFile = (tpl.mode === 'living25d' && state.living.soundOn)
    ? `everest-score-${durSec}s.wav`
    : '';

  let jobId = null;
  try {
    showToast(`Starting frame-exact ${fps}fps MP4 render (${totalFrames} frames)…`, { sticky: true });
    const startRes = await fetch('/api/photo-explorer/render/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: safeBase, fps, audio: audioFile }),
    });
    if (!startRes.ok) throw new Error(`Render start failed (HTTP ${startRes.status})`);
    const started = await startRes.json();
    jobId = started.jobId;

    const BATCH_SIZE = 12;
    let batch = [];
    const flushBatch = async () => {
      if (!batch.length) return;
      const count = batch.length;
      const payload = new Blob(batch, { type: 'application/octet-stream' });
      batch = [];
      const fRes = await fetch(`/api/photo-explorer/render/frames?jobId=${encodeURIComponent(jobId)}&count=${count}`, {
        method: 'POST',
        body: payload,
      });
      if (!fRes.ok) throw new Error(`Frame upload failed (HTTP ${fRes.status})`);
    };

    for (let i = 0; i < totalFrames; i++) {
      // Exact mathematical timestamp for frame i — guaranteed smooth 60fps regardless of CPU speed!
      state.progress = totalFrames > 1 ? i / (totalFrames - 1) : 0;
      drawCurrentFrame();
      const jpegBlob = await canvasToJpegBlob(canvas, 0.94);
      batch.push(jpegBlob);
      if (batch.length >= BATCH_SIZE || i === totalFrames - 1) {
        await flushBatch();
        const pct = Math.round(((i + 1) / totalFrames) * 100);
        showToast(`Rendering ${fps}fps MP4: frame ${i + 1} / ${totalFrames} (${pct}%)…`, { sticky: true });
      }
    }

    showToast('Finalizing H.264 MP4 + audio…', { sticky: true });
    const finRes = await fetch(`/api/photo-explorer/render/finish?jobId=${encodeURIComponent(jobId)}`, {
      method: 'POST',
    });
    if (!finRes.ok) throw new Error(`MP4 finalize failed (HTTP ${finRes.status})`);
    const mp4Blob = await finRes.blob();
    const savedPath = finRes.headers.get('X-Saved-File') || '';
    jobId = null;
    triggerDownload(mp4Blob, `${safeBase}.mp4`);
    showToast(savedPath ? `✓ Butter-smooth ${fps}fps MP4 saved to ${savedPath}!` : `✓ Downloaded ${safeBase}.mp4!`);
  } catch (err) {
    if (jobId) {
      fetch(`/api/photo-explorer/render/abort?jobId=${encodeURIComponent(jobId)}`, { method: 'POST' }).catch(() => {});
    }
    showToast(`Export failed: ${err.message}`, { error: true });
  } finally {
    state.exporting = false;
    state.playing = wasPlaying;
    state.lastTickMs = performance.now();
    updatePlayButton();
    syncLivingAudio(true);
    btnExportMp4.disabled = false;
    btnExportWebm.disabled = false;
  }
}

// --- Export (WebM real-time fallback or Frame-Exact 60fps MP4) ---
async function exportVideo({ format = 'mp4' } = {}) {
  if (format === 'mp4') {
    return exportExactMp4({ fps: 60 });
  }
  if (!state.img || state.exporting) return;
  state.exporting = true;
  const wasPlaying = state.playing;
  state.playing = false;
  updatePlayButton();
  btnExportMp4.disabled = true;
  btnExportWebm.disabled = true;

  const tpl = activeTemplate();
  const durSec = state.durationSec;
  const safeBase = `photo-explorer-${tpl.id}-${durSec}s-${state.aspect.replace(':', 'x')}`;

  try {
    const stream = canvas.captureStream(30);
    const mimeCandidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mimeType = mimeCandidates.find(m => MediaRecorder.isTypeSupported(m)) || 'video/webm';
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 14_000_000,
    });

    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const stopped = new Promise((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    });

    state.progress = 0;
    drawCurrentFrame();
    recorder.start(250);

    const startWall = performance.now();
    await new Promise((resolve) => {
      function step(now) {
        const elapsed = (now - startWall) / 1000;
        state.progress = Math.min(1, elapsed / durSec);
        drawCurrentFrame();
        const pct = Math.round(state.progress * 100);
        showToast(`Recording ${tpl.name} (${durSec}s)… ${pct}%`, { sticky: true });
        if (elapsed < durSec) {
          requestAnimationFrame(step);
        } else {
          setTimeout(resolve, 120);
        }
      }
      requestAnimationFrame(step);
    });

    recorder.stop();
    const webmBlob = await stopped;

    if (format === 'mp4') {
      showToast('Converting WebM → crisp H.264 MP4 via FFmpeg…', { sticky: true });
      try {
        const audioParam = (tpl.mode === 'living25d' && state.living.soundOn)
          ? `&audio=${encodeURIComponent(`everest-score-${durSec}s.wav`)}`
          : '';
        const res = await fetch(`/api/photo-explorer/export-mp4?name=${encodeURIComponent(safeBase)}${audioParam}`, {
          method: 'POST',
          headers: { 'Content-Type': 'video/webm' },
          body: webmBlob,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const mp4Blob = await res.blob();
        const savedPath = res.headers.get('X-Saved-File') || '';
        triggerDownload(mp4Blob, `${safeBase}.mp4`);
        showToast(savedPath ? `Saved MP4 to ${savedPath} & downloaded!` : `Downloaded ${safeBase}.mp4!`);
      } catch (err) {
        console.warn('MP4 transcode unavailable, falling back to WebM:', err);
        triggerDownload(webmBlob, `${safeBase}.webm`);
        showToast('Server FFmpeg unavailable — downloaded WebM instead.', { error: false });
      }
    } else {
      triggerDownload(webmBlob, `${safeBase}.webm`);
      showToast(`Downloaded ${safeBase}.webm!`);
    }
  } catch (err) {
    showToast(`Export failed: ${err.message}`, { error: true });
  } finally {
    state.exporting = false;
    state.playing = wasPlaying;
    updatePlayButton();
    btnExportMp4.disabled = false;
    btnExportWebm.disabled = false;
  }
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// --- Bind UI events ---
fileInput.addEventListener('change', (e) => {
  if (e.target.files?.[0]) handleFileUpload(e.target.files[0]);
  fileInput.value = '';
});

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  if (e.dataTransfer?.files?.[0]) handleFileUpload(e.dataTransfer.files[0]);
});

$('btnLoadUrl').addEventListener('click', () => handleUrlLoad(urlInput.value));
urlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleUrlLoad(urlInput.value);
});

$('btnLoadSample').addEventListener('click', () => {
  loadImageElement(DEFAULT_EVEREST_PHOTO.url, {
    name: DEFAULT_EVEREST_PHOTO.name,
    presetWaypoints: DEFAULT_EVEREST_PHOTO.waypoints,
  }).then(() => showToast('Loaded Mount Everest sample photo!'));
});

$('btnAutoWaypoints').addEventListener('click', () => {
  if (!state.img) return;
  state.waypoints = detectSmartWaypoints(state.img).map(w => ({ ...w, zoom: 'pan', hold: 0 }));
  state.selectedWaypoint = 0;
  renderWaypoints();
  drawCurrentFrame();
  showToast('Auto-detected 5 high-detail focal points!');
});

btnUseCustomPath.addEventListener('click', () => {
  activateCustomPath(true);
  showToast(`Playing your ${state.waypoints.length}-point custom animation!`);
});

btnAddStopMode.addEventListener('click', () => {
  state.addPointMode = !state.addPointMode;
  btnAddStopMode.classList.toggle('active-mode', state.addPointMode);
  btnAddStopMode.textContent = state.addPointMode ? '✓ Clicking Adds Point' : '+ Add Point';
  waypointHint.innerHTML = state.addPointMode
    ? 'Click anywhere on the photo above to drop the next point in your animation path.'
    : 'Drag any numbered pin on the photo (or click <strong>+ Add Point</strong>) to build your own point-to-point animation.';
});

btnTwoPointReset.addEventListener('click', () => {
  state.waypoints = [
    { x: 0.50, y: 0.25, zoom: 'pan', hold: 0, label: 'Start (1)' },
    { x: 0.50, y: 0.78, zoom: 'pan', hold: 0, label: 'End (2)' },
  ];
  state.selectedWaypoint = 0;
  renderWaypoints();
  activateCustomPath(true);
  showToast('Reset to 2-point path (Start #1 → End #2). Drag pins anywhere!');
});

pathEasingSelect.addEventListener('change', () => {
  state.pathEasing = pathEasingSelect.value;
  activateCustomPath(true);
});

$('durationGroup').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-duration]');
  if (!btn) return;
  state.durationSec = Number(btn.dataset.duration);
  activeDurationLabel.textContent = `${state.durationSec}s`;
  for (const b of $('durationGroup').querySelectorAll('.pill')) {
    b.classList.toggle('active', b === btn);
  }
  state.progress = 0;
  drawCurrentFrame();
  syncLivingAudio(true);
});

$('aspectGroup').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-aspect]');
  if (!btn) return;
  state.aspect = btn.dataset.aspect;
  for (const b of $('aspectGroup').querySelectorAll('.pill')) {
    b.classList.toggle('active', b === btn);
  }
  applyCanvasAspect();
  drawCurrentFrame();
});

$('hudGroup').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-hud]');
  if (!btn) return;
  state.hudMode = btn.dataset.hud;
  for (const b of $('hudGroup').querySelectorAll('.pill')) {
    b.classList.toggle('active', b === btn);
  }
  drawCurrentFrame();
});

zoomSlider.addEventListener('input', () => {
  state.zoomMultiplier = Number(zoomSlider.value);
  zoomValue.textContent = `${state.zoomMultiplier.toFixed(2)}×`;
  drawCurrentFrame();
});

vignetteToggle.addEventListener('change', () => {
  state.vignette = vignetteToggle.checked;
  drawCurrentFrame();
});

parallaxSlider.addEventListener('input', () => {
  state.living.parallaxStrength = Number(parallaxSlider.value);
  parallaxValue.textContent = `${state.living.parallaxStrength.toFixed(2)}×`;
  drawCurrentFrame();
});
cloudsToggle.addEventListener('change', () => {
  state.living.cloudsOn = cloudsToggle.checked;
  drawCurrentFrame();
});
plumeToggle.addEventListener('change', () => {
  state.living.plumeOn = plumeToggle.checked;
  drawCurrentFrame();
});
sunriseToggle.addEventListener('change', () => {
  state.living.sunriseOn = sunriseToggle.checked;
  drawCurrentFrame();
});
soundToggle.addEventListener('change', () => {
  state.living.soundOn = soundToggle.checked;
  syncLivingAudio(true);
});
endTextInput.addEventListener('input', () => {
  state.living.endText = endTextInput.value;
  drawCurrentFrame();
});

btnPlayPause.addEventListener('click', () => {
  if (state.exporting) return;
  if (!state.playing && state.progress >= 1) state.progress = 0;
  state.playing = !state.playing;
  state.lastTickMs = performance.now();
  updatePlayButton();
  syncLivingAudio(true);
});

$('btnRestart').addEventListener('click', () => {
  if (state.exporting) return;
  state.progress = 0;
  state.playing = true;
  state.lastTickMs = performance.now();
  updatePlayButton();
  drawCurrentFrame();
  syncLivingAudio(true);
});

btnLoop.addEventListener('click', () => {
  state.loop = !state.loop;
  btnLoop.textContent = `🔁 Loop: ${state.loop ? 'On' : 'Off'}`;
});

scrubber.addEventListener('input', () => {
  if (state.exporting) return;
  state.progress = Number(scrubber.value) / 1000;
  drawCurrentFrame();
  syncLivingAudio(true);
});

// Unlock Web/HTML5 audio cleanly on first user interaction
window.addEventListener('pointerdown', () => syncLivingAudio(false), { passive: true });

btnExportMp4.addEventListener('click', () => exportVideo({ format: 'mp4' }));
btnExportWebm.addEventListener('click', () => exportVideo({ format: 'webm' }));

window.addEventListener('resize', renderWaypoints);

// --- Animation loop ---
function animate(now) {
  const dt = Math.min(0.1, Math.max(0, (now - state.lastTickMs) / 1000));
  state.lastTickMs = now;

  if (state.playing && !state.exporting && state.img) {
    state.progress += dt / state.durationSec;
    if (state.progress >= 1) {
      if (state.loop) {
        state.progress = state.progress % 1;
        syncLivingAudio(true);
      } else {
        state.progress = 1;
        state.playing = false;
        updatePlayButton();
        syncLivingAudio(false);
      }
    }
    drawCurrentFrame();
  }
  requestAnimationFrame(animate);
}

// --- Boot ---
applyCanvasAspect();
renderTemplateCards();
loadEverest25DPack('./assets/everest-25d')
  .then((pack) => {
    state.everest25d = pack;
    drawCurrentFrame();
    syncLivingAudio(true);
  })
  .catch((err) => console.warn('Could not load Everest 2.5D pack:', err));
loadImageElement(DEFAULT_EVEREST_PHOTO.url, {
  name: DEFAULT_EVEREST_PHOTO.name,
  presetWaypoints: DEFAULT_EVEREST_PHOTO.waypoints,
}).catch((err) => showToast(err.message, { error: true }));
requestAnimationFrame(animate);
