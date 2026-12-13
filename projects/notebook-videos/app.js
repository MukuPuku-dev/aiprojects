const state = {
  templates: [],
  voices: [],
  references: [],
  vault: { youtubeChannels: [], facebookPages: [], driveRootFolder: 'NotebookVideos4K', defaultResolution: '4K' },
  projects: [],
  current: null,
};

const $ = (id) => document.getElementById(id);
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json();
  if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function setLog(lines) {
  const box = $('jobLog');
  box.textContent = Array.isArray(lines) ? lines.join('\n') : String(lines || '');
  box.scrollTop = box.scrollHeight;
}

async function pollJob(jobId) {
  while (true) {
    const { job } = await api(`/api/notebook-videos/jobs/${encodeURIComponent(jobId)}`);
    setLog(job.logs.length ? job.logs : [`[${job.kind}] ${job.status}...`]);
    if (job.status === 'done') return job.result;
    if (job.status === 'error') throw new Error(job.error || 'Job failed');
    await new Promise(r => setTimeout(r, 1500));
  }
}

function updateImageMixUI() {
  const mode = $('inImageSourceMode')?.value || 'mix';
  const realEl = $('inRealImageCount');
  const flowEl = $('inFlowImageCount');
  if (realEl && flowEl) {
    if (mode === 'real-only') {
      flowEl.value = '0';
      flowEl.disabled = true;
      realEl.disabled = false;
    } else if (mode === 'flow-only') {
      realEl.value = '0';
      realEl.disabled = true;
      flowEl.disabled = false;
    } else {
      realEl.disabled = false;
      flowEl.disabled = false;
    }
    const r = Math.max(0, Number(realEl.value) || 0);
    const f = Math.max(0, Number(flowEl.value) || 0);
    const badge = $('imageMixTotalBadge');
    if (badge) badge.textContent = `${r + f} stills (${r} Real + ${f} Flow)`;
  }
}

function collectBriefForm() {
  const base = state.current || {};
  const imageSourceMode = $('inImageSourceMode')?.value || base.imageSourceMode || 'mix';
  const realImageCount = imageSourceMode === 'flow-only' ? 0 : Math.max(0, Math.min(40, Number($('inRealImageCount')?.value ?? base.realImageCount ?? 14)));
  const flowImageCount = imageSourceMode === 'real-only' ? 0 : Math.max(0, Math.min(40, Number($('inFlowImageCount')?.value ?? base.flowImageCount ?? 10)));
  return {
    id: base.id || undefined,
    topic: $('inTopic').value.trim(),
    title: $('inTitle').value.trim() || $('inTopic').value.trim(),
    desiredMinutes: Number($('inMinutes').value) || 15,
    resolution: $('inResolution').value,
    language: $('inLanguage')?.value || 'en',
    voice: $('inVoice').value,
    driveFolder: $('inDriveFolder').value.trim(),
    youtubeChannelId: $('inYouTubeChannel').value,
    facebookPageId: $('inFacebookPage').value,
    captions: $('inCaptions').checked,
    useArchivalMedia: $('inArchival').checked,
    imageSourceMode,
    realImageCount,
    flowImageCount,
    includeFlowClips: $('inIncludeFlow')?.checked !== false,
    flowClipCount: Math.max(0, Math.min(12, Number($('inFlowClipCount')?.value ?? 4))),
    builderEngine: $('inBuilderEngine')?.value || base.builderEngine || 'hybrid',
    selectedReferences: Array.isArray(base.selectedReferences) ? base.selectedReferences : ['ref-mt-everest-4k-cinema-kinetics', 'skill-colab-4k-documentary'],
    customReferences: Array.isArray(base.customReferences) ? base.customReferences : [],
    notes: $('inNotes').value.trim(),
    templateId: base.templateId || 'cinema-kinetics-4k',
    hybridEngine: $('inHybridEngine').value || 'threejs',
    chapters: base.chapters || [],
    flowClips: base.flowClips || [],
    cinemaImages: base.cinemaImages || [],
    claudeAdvice: base.claudeAdvice || null,
    bespokeSceneCode: base.bespokeSceneCode || '',
    claudeSessionUrl: base.claudeSessionUrl || '',
    geminiSessionUrl: base.geminiSessionUrl || '',
    driveSync: base.driveSync || null,
  };
}

function renderReferences() {
  const grid = $('referenceGrid');
  const customBox = $('customRefList');
  if (!grid || !customBox) return;
  const selected = new Set(state.current?.selectedReferences || ['skill-colab-4k-documentary']);
  grid.innerHTML = state.references.map(r => {
    const isChecked = selected.has(r.id);
    return `
      <label class="ref-item ${isChecked ? 'checked' : ''}" data-ref-id="${escapeHtml(r.id)}">
        <input type="checkbox" ${isChecked ? 'checked' : ''} />
        <div class="ref-item-body">
          <div class="ref-item-name">${escapeHtml(r.name)}</div>
          <div class="ref-item-meta">${escapeHtml(r.source)} · ${r.cells ? `${r.cells} cells · ` : ''}${r.sizeKb} KB</div>
          <div class="ref-item-sum">${escapeHtml(r.summary || '')}</div>
        </div>
      </label>
    `;
  }).join('') || `<p class="muted">No local reference notebooks detected yet.</p>`;

  grid.querySelectorAll('.ref-item input[type="checkbox"]').forEach(cb => {
    cb.addEventListener('change', () => {
      if (!state.current) state.current = collectBriefForm();
      const refId = cb.closest('.ref-item').dataset.refId;
      const set = new Set(state.current.selectedReferences || []);
      if (cb.checked) set.add(refId); else set.delete(refId);
      state.current.selectedReferences = [...set];
      cb.closest('.ref-item').classList.toggle('checked', cb.checked);
    });
  });

  const customRefs = state.current?.customReferences || [];
  customBox.innerHTML = customRefs.map((cr, idx) => `
    <div class="custom-ref-row" data-cref-idx="${idx}">
      <input type="text" class="cref-label" value="${escapeHtml(cr.label || '')}" placeholder="Label (e.g. Style Note / Paper)" />
      <input type="text" class="cref-val" value="${escapeHtml(cr.value || '')}" placeholder="Local .ipynb/.md path, URL, or style instructions..." />
      <button type="button" class="btn btn-danger cref-del">✕</button>
    </div>
  `).join('');

  customBox.querySelectorAll('.custom-ref-row').forEach(row => {
    const idx = Number(row.dataset.crefIdx);
    row.querySelector('.cref-label').addEventListener('change', e => { state.current.customReferences[idx].label = e.target.value; });
    row.querySelector('.cref-val').addEventListener('change', e => { state.current.customReferences[idx].value = e.target.value; });
    row.querySelector('.cref-del').addEventListener('click', () => {
      state.current.customReferences.splice(idx, 1);
      renderReferences();
    });
  });
}

function renderVaultDropdowns() {
  const ytSel = $('inYouTubeChannel');
  ytSel.innerHTML = `<option value="">(None / Configure in Vault)</option>` +
    state.vault.youtubeChannels.map(c => `<option value="${c.id}">${c.name} (${c.defaultPrivacy})</option>`).join('');
  const fbSel = $('inFacebookPage');
  fbSel.innerHTML = `<option value="">(None / Configure in Vault)</option>` +
    state.vault.facebookPages.map(p => `<option value="${p.id}">${p.name} (ID: ${p.pageId})</option>`).join('');
  if (state.current) {
    ytSel.value = state.current.youtubeChannelId || '';
    fbSel.value = state.current.facebookPageId || '';
  }
}

function renderTemplates() {
  const selectedId = state.current?.templateId || 'threejs-editorial-4k';
  $('hybridEngineWrap').classList.toggle('hidden', selectedId !== 'flow-hybrid-cinema');
  $('templateGrid').innerHTML = state.templates.map(t => `
    <div class="tpl-card ${t.id === selectedId ? 'selected' : ''}" data-id="${t.id}" data-engine="${t.engine}">
      <div class="tpl-top">
        <span class="tpl-badge">${t.badge}</span>
        <span class="muted">${t.colabRuntime}</span>
      </div>
      <div class="tpl-name">${t.name}</div>
      <div class="tpl-desc">${t.bestFor}</div>
    </div>
  `).join('');
  $('templateGrid').querySelectorAll('.tpl-card').forEach(el => {
    el.addEventListener('click', () => {
      if (!state.current) state.current = collectBriefForm();
      state.current.templateId = el.dataset.id;
      renderTemplates();
    });
  });
}

function renderClaudeAdvice() {
  const box = $('claudeAdviceBox');
  const adv = state.current?.claudeAdvice;
  if (!adv) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const tpl = state.templates.find(t => t.id === adv.recommendedTemplate);
  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div><strong>Recommended Path:</strong> <span style="color:var(--gold)">${tpl ? tpl.name : adv.recommendedTemplate}</span> ${adv.hybridEngine ? `(${adv.hybridEngine})` : ''}</div>
      <button id="btnApplyClaude" class="btn btn-gold">✨ Apply Claude's Path</button>
    </div>
    <div><strong>Suggested Title:</strong> ${adv.suggestedTitle || ''}</div>
    <div><strong>Why This Path:</strong> ${adv.whyThisPath || ''}</div>
    <div><strong>Opening Hook:</strong> ${adv.viralHook || ''}</div>
    <div><strong>Thumbnail Concept:</strong> ${adv.thumbnailConcept || ''}</div>
    ${Array.isArray(adv.suggestedFlowClips) && adv.suggestedFlowClips.length ? `<div><strong>Suggested Flow Hero Clips:</strong> ${adv.suggestedFlowClips.length} clips ready to apply</div>` : ''}
  `;
  $('btnApplyClaude').addEventListener('click', async () => {
    state.current.templateId = adv.recommendedTemplate || state.current.templateId;
    if (adv.hybridEngine) $('inHybridEngine').value = adv.hybridEngine;
    if (adv.suggestedTitle) $('inTitle').value = adv.suggestedTitle;
    if (Array.isArray(adv.suggestedFlowClips) && adv.suggestedFlowClips.length) {
      state.current.flowClips = adv.suggestedFlowClips;
    }
    const { project } = await api('/api/notebook-videos/projects', { method: 'POST', body: JSON.stringify(collectBriefForm()) });
    loadIntoUI(project);
    setLog('Applied Claude Browser recommendation! Next: open Tab 2 to generate the full script in Gemini Browser.');
  });
}

function renderChapters() {
  const box = $('chaptersContainer');
  const chs = state.current?.chapters || [];
  const status = $('narrationStatus');
  if (state.current?.assets?.hasNarration) {
    status.classList.remove('hidden');
    status.textContent = `✓ Narration MP3 ready (${state.current.assets.narrationSizeMb} MB) + Word Timestamps JSON + Clean SRT saved in project folder.`;
  } else {
    status.classList.add('hidden');
  }
  if (!chs.length) {
    box.innerHTML = `<p class="muted">No chapters yet. Click <strong>⚡ Generate Script in Gemini Browser</strong> above to research and write the full documentary script.</p>`;
    return;
  }
  box.innerHTML = chs.map((c, idx) => `
    <div class="chapter-card">
      <div style="display:flex;justify-content:space-between;gap:10px">
        <strong>${c.title || `Chapter ${idx + 1}`}</strong>
        <span class="muted">${(c.text || '').split(/\s+/).filter(Boolean).length} words · ${c.keyMetric || ''}</span>
      </div>
      <div class="muted"><strong>3D / Visual Plan:</strong> ${c.visualPlan || '(auto)'}</div>
      <textarea data-ch-idx="${idx}" rows="4">${c.text || ''}</textarea>
    </div>
  `).join('');
  box.querySelectorAll('textarea').forEach(ta => {
    ta.addEventListener('change', () => {
      state.current.chapters[Number(ta.dataset.chIdx)].text = ta.value;
    });
  });
}

const MOTION_OPTIONS = ['zoom-in', 'zoom-out', 'pan-right', 'pan-left', 'tilt-up', 'drift-zoom', 'punch-in', 'archival-zoom'];

function renderCinemaImages() {
  const box = $('cinemaImagesContainer');
  const status = $('cinemaImagesStatus');
  if (!box) return;
  const imgs = state.current?.cinemaImages || [];
  const fileList = state.current?.assets?.cinemaImageFiles || [];
  const fileByStem = new Map();
  for (const f of fileList) {
    const stem = f.replace(/\.[^.]+$/, '');
    fileByStem.set(stem, f);
  }
  const savedCount = imgs.filter(im => fileByStem.has(im.id)).length;
  const realCount = imgs.filter(im => im.source !== 'flow').length;
  const flowCount = imgs.length - realCount;

  if (status) {
    if (imgs.length || state.current?.assets?.hasImagesZip) {
      status.classList.remove('hidden');
      const zipTxt = state.current?.assets?.hasImagesZip
        ? ` · 📦 ${state.current.assets.imagesZipFile} (${state.current.assets.imagesZipSizeMb} MB) ready for Drive sync`
        : ' · Click "Zip Images for Drive" when ready';
      status.textContent = `🖼️ ${savedCount}/${imgs.length} stills saved (${realCount} Real + ${flowCount} Flow AI)${zipTxt}`;
    } else {
      status.classList.add('hidden');
    }
  }

  if (!imgs.length) {
    box.innerHTML = `<p class="muted">No documentary stills planned yet. Select <strong>4K Documentary Cinema Kinetics</strong> on Tab 1, pick your Real vs. Flow AI count, and click <strong>Write Script</strong> on Tab 2 — or click <strong>+ Add Still Beat</strong> above.</p>`;
    return;
  }

  const projIdEnc = encodeURIComponent(state.current?.id || '');
  box.innerHTML = imgs.map((im, idx) => {
    const savedFile = fileByStem.get(im.id);
    const thumbUrl = savedFile ? `/projects/notebook-videos/episodes/${projIdEnc}/flow_images/${encodeURIComponent(savedFile)}?v=${Date.now()}` : '';
    const isFlow = im.source === 'flow';
    return `
      <div class="still-card" data-still-idx="${idx}">
        <div>
          <div class="still-thumb-wrap">
            ${thumbUrl ? `<img src="${thumbUrl}" alt="${escapeHtml(im.id)}" />` : `<span>Not saved yet<br/>(${escapeHtml(im.id)})</span>`}
            <span class="still-source-pill ${isFlow ? 'flow' : 'real'}">${isFlow ? 'FLOW AI' : 'REAL PHOTO'}</span>
          </div>
          ${im.attribution ? `<div class="muted" style="font-size:10.5px;margin-top:4px;word-break:break-word">${escapeHtml(im.attribution)}</div>` : ''}
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
            <strong>${escapeHtml(im.id)} · Ch ${im.chapter || 1}</strong>
            <div class="btn-group">
              <button type="button" class="btn btn-primary btn-pick-real" data-idx="${idx}">🔍 Pick Real Photo</button>
              <button type="button" class="btn btn-gold btn-gen-still-flow" data-idx="${idx}">🎨 Generate in Flow</button>
              <button type="button" class="btn btn-danger btn-del-still" data-idx="${idx}" title="Remove still">✕</button>
            </div>
          </div>
          <div class="clip-meta-grid">
            <label><span>Source</span>
              <select class="still-src">
                <option value="real" ${!isFlow ? 'selected' : ''}>🌍 Real Photo</option>
                <option value="flow" ${isFlow ? 'selected' : ''}>🎨 Flow AI</option>
              </select>
            </label>
            <label><span>Chapter #</span><input type="number" min="1" max="20" class="still-ch" value="${im.chapter || 1}" /></label>
            <label><span>Camera Kinetics</span>
              <select class="still-motion">
                ${MOTION_OPTIONS.map(m => `<option value="${m}" ${(im.motion || 'zoom-in') === m ? 'selected' : ''}>${m}</option>`).join('')}
              </select>
            </label>
            <label><span>Optional Fact Badge</span><input type="text" class="still-badge" value="${escapeHtml(im.badge || '')}" placeholder="e.g. SOUTH COL · 7,906 m" /></label>
          </div>
          <input type="text" class="still-query" value="${escapeHtml(im.searchQuery || '')}" placeholder="Real photo search query (Wikimedia Commons / Wikipedia / Openverse)..." style="width:100%;margin-bottom:6px" />
          <textarea class="still-prompt" rows="2" placeholder="16:9 Google Flow AI image prompt (used when Source = Flow AI or if you click Generate in Flow)...">${escapeHtml(im.prompt || '')}</textarea>
          <div class="real-picker-wrap"></div>
        </div>
      </div>
    `;
  }).join('');

  box.querySelectorAll('.still-card').forEach(card => {
    const idx = Number(card.dataset.stillIdx);
    const im = state.current.cinemaImages[idx];
    card.querySelector('.still-src').addEventListener('change', e => { im.source = e.target.value; renderCinemaImages(); });
    card.querySelector('.still-ch').addEventListener('change', e => { im.chapter = Math.max(1, Number(e.target.value) || 1); });
    card.querySelector('.still-motion').addEventListener('change', e => { im.motion = e.target.value; });
    card.querySelector('.still-badge').addEventListener('change', e => { im.badge = e.target.value; });
    card.querySelector('.still-query').addEventListener('change', e => { im.searchQuery = e.target.value; });
    card.querySelector('.still-prompt').addEventListener('change', e => { im.prompt = e.target.value; });
  });

  box.querySelectorAll('.btn-del-still').forEach(btn => {
    btn.addEventListener('click', () => {
      state.current.cinemaImages.splice(Number(btn.dataset.idx), 1);
      renderCinemaImages();
    });
  });

  box.querySelectorAll('.btn-pick-real').forEach(btn => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.idx);
      const im = state.current.cinemaImages[idx];
      const card = btn.closest('.still-card');
      const wrap = card.querySelector('.real-picker-wrap');
      const query = (im.searchQuery || im.fallbackQuery || state.current?.topic || '').trim();
      if (!query) return setLog('Enter a real photo search query first.');
      btn.disabled = true;
      wrap.innerHTML = `<div class="muted" style="margin-top:8px">🔍 Searching Wikimedia Commons, Wikipedia &amp; Openverse for "${escapeHtml(query)}"...</div>`;
      try {
        await api('/api/notebook-videos/projects', { method: 'POST', body: JSON.stringify(collectBriefForm()) });
        const data = await api('/api/notebook-videos/search-real-image', {
          method: 'POST',
          body: JSON.stringify({ query, fallbackQuery: im.fallbackQuery || state.current?.topic || '', limit: 12 }),
        });
        const results = data.results || [];
        if (!results.length) {
          wrap.innerHTML = `<div class="muted" style="margin-top:8px">No real photos found for "${escapeHtml(query)}". Try broadening the query or click <strong>Generate in Flow</strong>.</div>`;
          return;
        }
        wrap.innerHTML = `<div class="real-picker-grid">${results.map((r, rIdx) => `
          <div class="real-cand" data-ridx="${rIdx}" title="Click to download &amp; save as ${escapeHtml(im.id)}">
            <img src="${escapeHtml(r.thumbUrl)}" loading="lazy" />
            <div class="real-cand-meta"><strong>${escapeHtml(r.source)}</strong> · ${r.width || '?'}×${r.height || '?'}<br/>${escapeHtml((r.title || '').slice(0, 42))}</div>
          </div>
        `).join('')}</div>`;
        wrap.querySelectorAll('.real-cand').forEach(el => {
          el.addEventListener('click', async () => {
            const picked = results[Number(el.dataset.ridx)];
            wrap.innerHTML = `<div class="muted" style="margin-top:8px">⬇️ Downloading high-res real photo from ${escapeHtml(picked.source)} &amp; updating zip...</div>`;
            try {
              const saved = await api('/api/notebook-videos/save-real-image', {
                method: 'POST',
                body: JSON.stringify({
                  projectId: state.current.id,
                  imgId: im.id,
                  imageUrl: picked.fullUrl,
                  attribution: `${picked.source}${picked.license ? ` (${picked.license})` : ''}`,
                }),
              });
              loadIntoUI(saved.project);
              setLog(`Saved real photo ${im.id} (${saved.sizeKb} KB) & updated ${saved.zip.zipFile}`);
            } catch (err) {
              wrap.innerHTML = `<div style="color:var(--red);margin-top:8px">Download failed: ${escapeHtml(err.message)}</div>`;
            }
          });
        });
      } catch (e) {
        wrap.innerHTML = `<div style="color:var(--red);margin-top:8px">Search error: ${escapeHtml(e.message)}</div>`;
      } finally {
        btn.disabled = false;
      }
    });
  });

  box.querySelectorAll('.btn-gen-still-flow').forEach(btn => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.idx);
      const im = state.current.cinemaImages[idx];
      const prompt = (im.prompt || im.searchQuery || '').trim();
      if (!prompt) return setLog('Enter a Google Flow image prompt first.');
      btn.disabled = true;
      try {
        await api('/api/notebook-videos/projects', { method: 'POST', body: JSON.stringify(collectBriefForm()) });
        const { jobId } = await api('/api/notebook-videos/generate-flow-image', {
          method: 'POST',
          body: JSON.stringify({ projectId: state.current.id, imgId: im.id, prompt }),
        });
        const updated = await pollJob(jobId);
        loadIntoUI(updated);
      } catch (e) { setLog('Flow image error: ' + e.message); }
      finally { btn.disabled = false; }
    });
  });
}

function renderFlowClips() {
  const box = $('flowClipsContainer');
  const clips = state.current?.flowClips || [];
  const existingFiles = new Set(state.current?.assets?.flowClipFiles || []);
  if (!clips.length) {
    box.innerHTML = `<p class="muted">No 3–10s Google Flow AI clips planned yet. Write your script on Tab 2 (with "Integrate 3–10s Google Flow AI video clips" checked) or click <strong>+ Add 3–10s Flow Clip</strong> above.</p>`;
    return;
  }
  box.innerHTML = clips.map((cl, idx) => {
    const fileReady = existingFiles.has(`${cl.id}.mp4`);
    const placement = cl.placement || 'full-bleed';
    return `
      <div class="clip-card" data-clip-idx="${idx}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <strong>${escapeHtml(cl.id)} · Ch ${cl.chapter || 1} @ +${cl.startOffsetSec ?? 8}s · ${cl.durationSec || 6}s (${escapeHtml(placement)})</strong>
          <div class="btn-group">
            ${fileReady ? `<span style="color:var(--green);font-size:12px;font-weight:700">✓ ${escapeHtml(cl.id)}.mp4 ready</span>` : ''}
            <button class="btn btn-gold btn-gen-clip" data-idx="${idx}">🎬 Generate in Google Flow</button>
            <button class="btn btn-danger btn-del-clip" data-idx="${idx}" title="Remove clip">✕</button>
          </div>
        </div>
        <div class="clip-meta-grid">
          <label><span>Chapter #</span><input type="number" min="1" max="20" class="clip-ch" value="${cl.chapter || 1}" /></label>
          <label><span>Start Offset (s)</span><input type="number" min="0" max="600" class="clip-offset" value="${cl.startOffsetSec ?? 8}" /></label>
          <label><span>Duration (3–10s)</span><input type="number" min="3" max="10" class="clip-dur" value="${Math.min(10, Math.max(3, Number(cl.durationSec) || 6))}" /></label>
          <label><span>Placement</span>
            <select class="clip-place">
              <option value="full-bleed" ${placement === 'full-bleed' ? 'selected' : ''}>full-bleed (Cinematic Cutaway)</option>
              <option value="split-left" ${placement === 'split-left' ? 'selected' : ''}>split-left (Next to Dossier)</option>
              <option value="pip-left" ${placement === 'pip-left' ? 'selected' : ''}>pip-left (Picture-in-Picture)</option>
              <option value="background-blend" ${placement === 'background-blend' ? 'selected' : ''}>background-blend (Behind 3D)</option>
            </select>
          </label>
        </div>
        <input type="text" class="clip-purpose" value="${escapeHtml(cl.purpose || '')}" placeholder="Why this AI video elevates this moment..." style="margin-bottom:6px;width:100%" />
        <textarea class="clip-prompt" data-idx="${idx}" rows="2" placeholder="Detailed 16:9 Google Flow prompt (no on-screen text)...">${escapeHtml(cl.prompt || '')}</textarea>
      </div>
    `;
  }).join('');
  box.querySelectorAll('.clip-card').forEach(card => {
    const idx = Number(card.dataset.clipIdx);
    const cl = state.current.flowClips[idx];
    card.querySelector('.clip-ch').addEventListener('change', e => { cl.chapter = Math.max(1, Number(e.target.value) || 1); });
    card.querySelector('.clip-offset').addEventListener('change', e => { cl.startOffsetSec = Math.max(0, Number(e.target.value) || 0); });
    card.querySelector('.clip-dur').addEventListener('change', e => { cl.durationSec = Math.min(10, Math.max(3, Number(e.target.value) || 6)); });
    card.querySelector('.clip-place').addEventListener('change', e => { cl.placement = e.target.value; });
    card.querySelector('.clip-purpose').addEventListener('change', e => { cl.purpose = e.target.value; });
    card.querySelector('.clip-prompt').addEventListener('change', e => { cl.prompt = e.target.value; });
  });
  box.querySelectorAll('.btn-del-clip').forEach(btn => {
    btn.addEventListener('click', () => {
      state.current.flowClips.splice(Number(btn.dataset.idx), 1);
      renderFlowClips();
    });
  });
  box.querySelectorAll('.btn-gen-clip').forEach(btn => {
    btn.addEventListener('click', async () => {
      const cl = state.current.flowClips[Number(btn.dataset.idx)];
      btn.disabled = true;
      try {
        await api('/api/notebook-videos/projects', { method: 'POST', body: JSON.stringify(collectBriefForm()) });
        const { jobId } = await api('/api/notebook-videos/generate-flow-clip', {
          method: 'POST',
          body: JSON.stringify({
            projectId: state.current.id,
            clipId: cl.id,
            prompt: cl.prompt,
            durationSec: Math.min(10, Math.max(3, Number(cl.durationSec) || 6)),
            model: $('inFlowModel')?.value || 'Omni 1.2 Flash',
          }),
        });
        const updated = await pollJob(jobId);
        loadIntoUI(updated);
      } catch (e) { setLog('Flow clip error: ' + e.message); }
      finally { btn.disabled = false; }
    });
  });
}

function renderDeliverables() {
  const box = $('deliverablesBox');
  const a = state.current?.assets;
  if (!a || !a.hasMainNotebook) {
    box.innerHTML = `<p class="muted">Click <strong>🚀 Build Notebook (Gemini Browser)</strong> to generate your AST-validated 4K Colab notebook plus pre-configured YouTube &amp; Facebook publisher notebooks.</p>`;
    return;
  }
  const id = encodeURIComponent(state.current.id);
  box.innerHTML = `
    <div class="deliv-card">
      <h3>📓 Main 4K Colab Notebook</h3>
      <div class="muted">${a.mainNotebookFile}</div>
      <a class="btn btn-primary" href="/api/notebook-videos/download/${id}/${encodeURIComponent(a.mainNotebookFile)}">⬇ Download .ipynb</a>
    </div>
    <div class="deliv-card">
      <h3>📺 Pre-Configured YouTube Uploader</h3>
      <div class="muted">${a.youtubeUploaderFile}</div>
      <a class="btn btn-secondary" href="/api/notebook-videos/download/${id}/${encodeURIComponent(a.youtubeUploaderFile)}">⬇ Download .ipynb</a>
    </div>
    <div class="deliv-card">
      <h3>📘 Pre-Configured Facebook Uploader</h3>
      <div class="muted">${a.facebookUploaderFile} (PUBLISHED=True, 1080p GPU)</div>
      <a class="btn btn-secondary" href="/api/notebook-videos/download/${id}/${encodeURIComponent(a.facebookUploaderFile)}">⬇ Download .ipynb</a>
    </div>
    <div class="deliv-card">
      <h3>📁 Local Project &amp; Flow Clips Folder</h3>
      <div class="muted">${a.projectDir}</div>
      <button id="btnOpenExplorer" class="btn btn-gold">📂 Open Folder in Explorer</button>
    </div>
  `;
  $('btnOpenExplorer')?.addEventListener('click', () => {
    api('/api/notebook-videos/open-folder', { method: 'POST', body: JSON.stringify({ id: state.current.id }) });
  });
}

function renderProjectList() {
  $('projectCount').textContent = String(state.projects.length);
  $('projectList').innerHTML = state.projects.map(p => `
    <div class="proj-item ${state.current?.id === p.id ? 'active' : ''}" data-id="${p.id}">
      <div class="proj-item-title">${p.title || p.topic || p.id}</div>
      <div class="proj-item-meta"><span>${p.templateId}</span><span>${p.desiredMinutes || 12}m · ${p.resolution || '4K'}</span></div>
    </div>
  `).join('') || `<p class="muted">No saved projects yet.</p>`;
  $('projectList').querySelectorAll('.proj-item').forEach(el => {
    el.addEventListener('click', async () => {
      const { project } = await api(`/api/notebook-videos/projects/${encodeURIComponent(el.dataset.id)}`);
      loadIntoUI(project);
    });
  });
}

function loadIntoUI(proj) {
  state.current = proj;
  $('inTopic').value = proj.topic || '';
  $('inTitle').value = proj.title || '';
  $('inMinutes').value = proj.desiredMinutes || 15;
  $('inResolution').value = proj.resolution || '4K';
  if ($('inLanguage')) $('inLanguage').value = proj.language || 'en';
  $('inVoice').value = proj.voice || 'Charon';
  $('inDriveFolder').value = proj.driveFolder || '';
  $('inCaptions').checked = proj.captions !== false;
  $('inArchival').checked = proj.useArchivalMedia !== false;
  if ($('inImageSourceMode')) $('inImageSourceMode').value = proj.imageSourceMode || 'mix';
  if ($('inRealImageCount')) $('inRealImageCount').value = proj.realImageCount ?? 14;
  if ($('inFlowImageCount')) $('inFlowImageCount').value = proj.flowImageCount ?? 10;
  updateImageMixUI();
  if ($('inIncludeFlow')) $('inIncludeFlow').checked = proj.includeFlowClips !== false;
  if ($('inFlowClipCount')) $('inFlowClipCount').value = proj.flowClipCount ?? 4;
  if ($('inBuilderEngine')) $('inBuilderEngine').value = proj.builderEngine || 'hybrid';
  $('inNotes').value = proj.notes || '';
  $('inHybridEngine').value = proj.hybridEngine || 'threejs';
  renderVaultDropdowns();
  renderReferences();
  renderTemplates();
  renderClaudeAdvice();
  renderChapters();
  renderCinemaImages();
  renderFlowClips();
  renderDeliverables();
  renderProjectList();
  renderDriveSyncUI();
}

function renderVaultModal() {
  $('vDriveRoot').value = state.vault.driveRootFolder || 'NotebookVideos4K';
  $('vRes').value = state.vault.defaultResolution || '4K';
  $('ytChannelList').innerHTML = state.vault.youtubeChannels.map(c => `
    <div class="vault-row">
      <div><strong>${c.name}</strong> <span class="muted">· Cat ${c.categoryId} · ${c.defaultPrivacy} · Token dir: ${c.driveTokenDir} ${c.hasClientSecret ? '· Secret saved ✓' : ''}</span></div>
      <button class="btn btn-danger" data-del-yt="${c.id}">Remove</button>
    </div>
  `).join('') || `<p class="muted">No YouTube channels saved yet.</p>`;
  $('fbPageList').innerHTML = state.vault.facebookPages.map(p => `
    <div class="vault-row">
      <div><strong>${p.name}</strong> <span class="muted">· Page ID: ${p.pageId} · Profile: ${p.profileKey} · ${p.maxHeight}p ${p.hasToken ? `· Token ${p.tokenPreview} ✓` : ''}</span></div>
      <button class="btn btn-danger" data-del-fb="${p.id}">Remove</button>
    </div>
  `).join('') || `<p class="muted">No Facebook Pages saved yet.</p>`;

  $('ytChannelList').querySelectorAll('[data-del-yt]').forEach(b => b.addEventListener('click', async () => {
    const { vault } = await api(`/api/notebook-videos/vault/youtube/${encodeURIComponent(b.dataset.delYt)}`, { method: 'DELETE' });
    state.vault = vault; renderVaultModal(); renderVaultDropdowns();
  }));
  $('fbPageList').querySelectorAll('[data-del-fb]').forEach(b => b.addEventListener('click', async () => {
    const { vault } = await api(`/api/notebook-videos/vault/facebook/${encodeURIComponent(b.dataset.delFb)}`, { method: 'DELETE' });
    state.vault = vault; renderVaultModal(); renderVaultDropdowns();
  }));
}

async function refreshMeta() {
  const meta = await api('/api/notebook-videos/meta');
  state.templates = meta.templates;
  state.voices = meta.voices;
  state.references = meta.references || [];
  state.vault = meta.vault;
  state.projects = meta.projects;
  $('inVoice').innerHTML = state.voices.map(v => `<option value="${v.id}">${v.label}</option>`).join('');
  renderVaultDropdowns();
  renderReferences();
  renderTemplates();
  renderProjectList();
  if (state.projects.length && !state.current) {
    const { project } = await api(`/api/notebook-videos/projects/${encodeURIComponent(state.projects[0].id)}`);
    loadIntoUI(project);
  }
}

// Wire Tabs & Events
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    $(`tab-${btn.dataset.tab}`).classList.add('active');
  });
});
document.querySelectorAll('.chip[data-min]').forEach(c => c.addEventListener('click', () => { $('inMinutes').value = c.dataset.min; }));

$('btnRestartServer')?.addEventListener('click', async () => {
  const btn = $('btnRestartServer');
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Restarting...';
  setLog('Requesting local Studio server restart...');
  try {
    let res = await fetch('/api/server', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'restart' }),
    });
    if (res.status === 409) {
      const ok = window.confirm('A background generation/upload is running. Force restart the Studio server anyway?');
      if (!ok) { btn.disabled = false; btn.textContent = orig; return; }
      res = await fetch('/api/server', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restart', force: true }),
      });
    }
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || `HTTP ${res.status}`);
    }
    setLog('Server restarting... waiting for it to come back online...');
    await new Promise(r => setTimeout(r, 900));
    let up = false;
    for (let i = 0; i < 25; i++) {
      try {
        const ping = await fetch('/api/notebook-videos/meta', { cache: 'no-store' });
        if (ping.ok) { up = true; break; }
      } catch {}
      await new Promise(r => setTimeout(r, 600));
    }
    if (!up) throw new Error('Server did not come back within 15s.');
    await refreshMeta();
    btn.textContent = '✓ Restarted';
    setLog('Local Studio server restarted and back online ✓');
    setTimeout(() => { btn.textContent = orig; }, 2000);
  } catch (e) {
    setLog('Restart error: ' + e.message);
    btn.textContent = orig;
  } finally {
    btn.disabled = false;
  }
});

$('inImageSourceMode')?.addEventListener('change', updateImageMixUI);
$('inRealImageCount')?.addEventListener('input', updateImageMixUI);
$('inFlowImageCount')?.addEventListener('input', updateImageMixUI);
document.querySelectorAll('.chip-mix').forEach(btn => {
  btn.addEventListener('click', () => {
    if ($('inImageSourceMode')) $('inImageSourceMode').value = btn.dataset.mode || 'mix';
    if ($('inRealImageCount')) $('inRealImageCount').value = btn.dataset.real || '14';
    if ($('inFlowImageCount')) $('inFlowImageCount').value = btn.dataset.flow || '10';
    updateImageMixUI();
  });
});

$('btnAddCinemaImage')?.addEventListener('click', () => {
  if (!state.current) state.current = collectBriefForm();
  const n = (state.current.cinemaImages?.length || 0) + 1;
  const mode = $('inImageSourceMode')?.value || 'mix';
  state.current.cinemaImages = [...(state.current.cinemaImages || []), {
    id: `img_${String(n).padStart(2, '0')}`,
    chapter: Math.min(n, Math.max(1, state.current.chapters?.length || 1)),
    source: mode === 'flow-only' ? 'flow' : 'real',
    motion: MOTION_OPTIONS[(n - 1) % MOTION_OPTIONS.length],
    searchQuery: state.current.topic || '',
    fallbackQuery: state.current.topic || '',
    prompt: '',
    badge: '',
  }];
  renderCinemaImages();
});

$('btnFetchAllRealImages')?.addEventListener('click', async () => {
  const form = collectBriefForm();
  if (!form.cinemaImages?.some(im => im.source !== 'flow')) return setLog('No "Real Photo" stills in list yet.');
  const btn = $('btnFetchAllRealImages');
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Fetching Real Photos...';
  try {
    const { jobId } = await api('/api/notebook-videos/fetch-all-real-images', { method: 'POST', body: JSON.stringify(form) });
    const updated = await pollJob(jobId);
    loadIntoUI(updated);
  } catch (e) { setLog('Real photo batch error: ' + e.message); }
  finally { btn.disabled = false; btn.textContent = orig; }
});

$('btnGenAllFlowImages')?.addEventListener('click', async () => {
  const form = collectBriefForm();
  if (!form.cinemaImages?.some(im => im.source === 'flow')) return setLog('No "Flow AI" stills in list yet.');
  const btn = $('btnGenAllFlowImages');
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Generating Flow Stills...';
  try {
    const { jobId } = await api('/api/notebook-videos/generate-all-flow-images', { method: 'POST', body: JSON.stringify(form) });
    const updated = await pollJob(jobId);
    loadIntoUI(updated);
  } catch (e) { setLog('Flow stills batch error: ' + e.message); }
  finally { btn.disabled = false; btn.textContent = orig; }
});

$('btnZipCinemaImages')?.addEventListener('click', async () => {
  if (!state.current?.id) return setLog('Save project first.');
  try {
    const res = await api('/api/notebook-videos/zip-images', { method: 'POST', body: JSON.stringify({ projectId: state.current.id }) });
    loadIntoUI(res.project);
    setLog(`Zipped ${res.zip.count} stills -> ${res.zip.zipFile} (${res.zip.sizeMb} MB) ✓`);
  } catch (e) { setLog('Zip error: ' + e.message); }
});

$('btnNewProject').addEventListener('click', () => {
  loadIntoUI({
    templateId: 'cinema-kinetics-4k',
    desiredMinutes: 10,
    resolution: state.vault.defaultResolution || '4K',
    voice: state.vault.defaultVoice || 'Charon',
    captions: true,
    useArchivalMedia: true,
    imageSourceMode: 'mix',
    realImageCount: 14,
    flowImageCount: 10,
    includeFlowClips: true,
    flowClipCount: 6,
    builderEngine: 'hybrid',
    selectedReferences: ['ref-mt-everest-4k-cinema-kinetics', 'skill-colab-4k-documentary'],
    customReferences: [],
    chapters: [],
    flowClips: [],
    cinemaImages: [],
  });
  setLog('Started new 4K Documentary Cinema Kinetics project draft.');
});

$('btnAddCustomRef')?.addEventListener('click', () => {
  if (!state.current) state.current = collectBriefForm();
  state.current.customReferences = [...(state.current.customReferences || []), { id: `cref_${Date.now()}`, label: '', value: '', enabled: true }];
  renderReferences();
});

$('btnSaveBrief').addEventListener('click', async () => {
  const form = collectBriefForm();
  if (!form.topic) return setLog('Please enter a Video Topic first.');
  const { project } = await api('/api/notebook-videos/projects', { method: 'POST', body: JSON.stringify(form) });
  await refreshMeta();
  loadIntoUI(project);
  setLog(`Saved project "${project.title}" (${project.id}).`);
});

async function runAdvise(provider) {
  const form = collectBriefForm();
  const box = $('claudeAdviceBox');
  const label = provider === 'gemini-browser' ? 'Gemini Browser' : 'Claude Browser';
  if (!form.topic) {
    setLog(`Enter a Video Topic first so ${label} can recommend the best path.`);
    if (box) {
      box.classList.remove('hidden');
      box.innerHTML = `<div style="color:var(--gold)">⚠️ Please type a <strong>Video Topic / Core Question</strong> at the top of Tab 1 first, then click <strong>Ask ${label}</strong>.</div>`;
    }
    $('inTopic')?.focus();
    $('inTopic')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  $('btnClaudeAdvise').disabled = true;
  if ($('btnGeminiAdvise')) $('btnGeminiAdvise').disabled = true;
  if (box) {
    box.classList.remove('hidden');
    box.innerHTML = `<div style="color:var(--accent)">⏳ Opening <strong>${label}</strong> with ${form.selectedReferences?.length || 0} selected reference(s)... check the Live Activity Log on the left.</div>`;
  }
  setLog(`Starting ${label} Path Advisor for "${form.topic}"...`);
  try {
    const { jobId } = await api('/api/notebook-videos/claude-advise', { method: 'POST', body: JSON.stringify({ ...form, provider }) });
    const updated = await pollJob(jobId);
    await refreshMeta(); loadIntoUI(updated);
  } catch (e) {
    setLog('Path Advisor error: ' + e.message);
    if (box) {
      box.classList.remove('hidden');
      box.innerHTML = `<div style="color:var(--red)">❌ <strong>${label} error:</strong> ${escapeHtml(e.message)}</div>`;
    }
  }
  finally {
    $('btnClaudeAdvise').disabled = false;
    if ($('btnGeminiAdvise')) $('btnGeminiAdvise').disabled = false;
  }
}
$('btnClaudeAdvise').addEventListener('click', () => runAdvise('claude-browser'));
$('btnGeminiAdvise')?.addEventListener('click', () => runAdvise('gemini-browser'));

async function runPlan(provider) {
  const form = collectBriefForm();
  if (!form.topic) return setLog('Enter a Video Topic on Tab 1 first.');
  $('btnGeminiPlan').disabled = true;
  if ($('btnClaudePlan')) $('btnClaudePlan').disabled = true;
  try {
    const { jobId } = await api('/api/notebook-videos/gemini-plan', { method: 'POST', body: JSON.stringify({ ...form, provider }) });
    const updated = await pollJob(jobId);
    await refreshMeta(); loadIntoUI(updated);
  } catch (e) { setLog('Script Planner error: ' + e.message); }
  finally {
    $('btnGeminiPlan').disabled = false;
    if ($('btnClaudePlan')) $('btnClaudePlan').disabled = false;
  }
}
$('btnGeminiPlan').addEventListener('click', () => runPlan('gemini-browser'));
$('btnClaudePlan')?.addEventListener('click', () => runPlan('claude-browser'));

$('btnGenNarration').addEventListener('click', async () => {
  const form = collectBriefForm();
  if (!form.chapters?.length) return setLog('Generate or add chapters first.');
  $('btnGenNarration').disabled = true;
  try {
    const { jobId } = await api('/api/notebook-videos/generate-narration', { method: 'POST', body: JSON.stringify(form) });
    const updated = await pollJob(jobId);
    loadIntoUI(updated);
  } catch (e) { setLog('Narration error: ' + e.message); }
  finally { $('btnGenNarration').disabled = false; }
});

$('btnAddFlowClip').addEventListener('click', () => {
  if (!state.current) state.current = collectBriefForm();
  const n = (state.current.flowClips?.length || 0) + 1;
  state.current.flowClips = [...(state.current.flowClips || []), { id: `clip_${String(n).padStart(2, '0')}`, chapter: Math.min(n, Math.max(1, state.current.chapters?.length || 1)), startOffsetSec: 8, durationSec: 6, placement: 'full-bleed', purpose: 'Cinematic AI cutaway', prompt: '' }];
  renderFlowClips();
});

$('btnGenAllFlowClips')?.addEventListener('click', async () => {
  const form = collectBriefForm();
  if (!form.flowClips?.length) return setLog('Add or plan at least one 3–10s Google Flow clip first.');
  const btn = $('btnGenAllFlowClips');
  const orig = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Generating in Google Flow...';
  setLog(`Starting batch Google Flow generation for ${form.flowClips.length} clip(s)...`);
  try {
    const { jobId } = await api('/api/notebook-videos/generate-all-flow-clips', {
      method: 'POST',
      body: JSON.stringify({ ...form, model: $('inFlowModel')?.value || 'Omni 1.2 Flash' }),
    });
    const updated = await pollJob(jobId);
    loadIntoUI(updated);
  } catch (e) { setLog('Batch Flow clips error: ' + e.message); }
  finally { btn.disabled = false; btn.textContent = orig; }
});

async function runBuild(skipGeminiVisualPass, pastedVisualCode = '') {
  const form = collectBriefForm();
  if (!form.topic) return setLog('Enter a Video Topic first.');
  $('btnGeminiBuild').disabled = true; $('btnQuickAssemble').disabled = true;
  if ($('btnImportVisualResponse')) $('btnImportVisualResponse').disabled = true;
  try {
    const { jobId } = await api('/api/notebook-videos/gemini-build-notebook', {
      method: 'POST',
      body: JSON.stringify({ ...form, skipGeminiVisualPass, pastedVisualCode, builderEngine: $('inBuilderEngine')?.value || 'hybrid' }),
    });
    const updated = await pollJob(jobId);
    await refreshMeta(); loadIntoUI(updated);
    if (pastedVisualCode && $('inPastedVisualResponse')) $('inPastedVisualResponse').value = '';
  } catch (e) { setLog('Build error: ' + e.message); }
  finally {
    $('btnGeminiBuild').disabled = false; $('btnQuickAssemble').disabled = false;
    if ($('btnImportVisualResponse')) $('btnImportVisualResponse').disabled = false;
  }
}
$('btnGeminiBuild').addEventListener('click', () => runBuild(false));
$('btnQuickAssemble').addEventListener('click', () => runBuild(true));
$('btnImportVisualResponse')?.addEventListener('click', () => {
  const pasted = ($('inPastedVisualResponse')?.value || '').trim();
  if (!pasted) return setLog('Paste Claude or Gemini response into the box first.');
  runBuild(true, pasted);
});

async function runRelook(mode, provider, btnEl) {
  const form = collectBriefForm();
  if (!form.topic) return setLog('Enter a Video Topic first.');
  const orig = btnEl?.textContent || '';
  if (btnEl) { btnEl.disabled = true; btnEl.textContent = '👁️ Reading tab...'; }
  setLog(`Relooking open ${provider === 'gemini-browser' ? 'Gemini' : 'Claude'} tab for ${mode} response...`);
  try {
    const { jobId } = await api('/api/notebook-videos/relook', {
      method: 'POST',
      body: JSON.stringify({ ...form, mode, provider }),
    });
    const updated = await pollJob(jobId);
    await refreshMeta(); loadIntoUI(updated);
  } catch (e) { setLog('Relook error: ' + e.message); }
  finally { if (btnEl) { btnEl.disabled = false; btnEl.textContent = orig; } }
}
$('btnRelookAdvise')?.addEventListener('click', e => runRelook('advise', 'claude-browser', e.currentTarget));
$('btnRelookPlan')?.addEventListener('click', e => runRelook('plan', state.current?.claudeSessionUrl ? 'claude-browser' : 'gemini-browser', e.currentTarget));
$('btnRelookBuildClaude')?.addEventListener('click', e => runRelook('build', 'claude-browser', e.currentTarget));
$('btnRelookBuildGemini')?.addEventListener('click', e => runRelook('build', 'gemini-browser', e.currentTarget));

// Vault Modal Controls
$('btnVault').addEventListener('click', () => { renderVaultModal(); $('vaultModal').classList.remove('hidden'); });
$('btnCloseVault').addEventListener('click', () => $('vaultModal').classList.add('hidden'));
$('btnSaveVaultDefaults').addEventListener('click', async () => {
  const { vault } = await api('/api/notebook-videos/vault', { method: 'POST', body: JSON.stringify({ driveRootFolder: $('vDriveRoot').value, defaultResolution: $('vRes').value }) });
  state.vault = vault; renderVaultModal(); renderVaultDropdowns(); setLog('Saved Vault defaults.');
});
$('btnAddYt').addEventListener('click', async () => {
  if (!$('vYtName').value.trim()) return;
  const { vault } = await api('/api/notebook-videos/vault/youtube', {
    method: 'POST',
    body: JSON.stringify({ name: $('vYtName').value, driveTokenDir: $('vYtTokenDir').value, categoryId: $('vYtCat').value, defaultPrivacy: $('vYtPrivacy').value, clientSecretJson: $('vYtSecret').value }),
  });
  state.vault = vault; $('vYtName').value = ''; $('vYtSecret').value = ''; renderVaultModal(); renderVaultDropdowns();
});
$('btnAddFb').addEventListener('click', async () => {
  if (!$('vFbName').value.trim() || !$('vFbPageId').value.trim()) return;
  const { vault } = await api('/api/notebook-videos/vault/facebook', {
    method: 'POST',
    body: JSON.stringify({ name: $('vFbName').value, profileKey: $('vFbKey').value, pageId: $('vFbPageId').value, maxHeight: Number($('vFbMaxH').value), accessToken: $('vFbToken').value }),
  });
  state.vault = vault; $('vFbName').value = ''; $('vFbPageId').value = ''; $('vFbToken').value = ''; renderVaultModal(); renderVaultDropdowns();
});

// ============================================================================
// COLAB DEBUG BROWSER RUNNER & GOOGLE DRIVE SYNC
// ============================================================================
let colabPollTimer = null;

function renderDriveSyncUI() {
  const ds = state.current?.driveSync || {};
  const urls = ds.colabUrls || {};
  const strip = $('driveSyncStrip');
  if (ds.folderId) {
    strip.classList.remove('hidden');
    strip.innerHTML = `☁️ Synced to Google Drive <code>MyDrive/${escapeHtml(ds.folderName || '')}</code> (Folder ID: <code>${escapeHtml(ds.folderId)}</code>) · Last synced: ${escapeHtml(ds.lastSyncedAt || '')}`;
  } else {
    strip.classList.add('hidden');
  }
  if (urls.main && !$('inColabUrl').value.trim()) $('inColabUrl').value = urls.main;
  $('btnColabRunMain').classList.toggle('hidden', !urls.main);
  $('btnColabRunYt').classList.toggle('hidden', !urls.youtube);
  $('btnColabRunFb').classList.toggle('hidden', !urls.facebook);
}

function updateColabLiveBox(data) {
  const box = $('colabLiveBox');
  box.classList.remove('hidden');
  const st = data.state || 'idle';
  $('colabLiveBadge').textContent = st.toUpperCase();
  $('colabLiveMeta').textContent = data.open
    ? `${data.title || 'Colab'} · Cells: ${data.completedCells || 0}/${data.totalCells || 0} (running: ${data.runningCells || 0}, errors: ${data.errorCells || 0}) ${data.runtimeBadge ? '· ' + data.runtimeBadge : ''}`
    : (data.message || 'No matching Colab tab open in Debug Browser.');
  $('colabLiveOutput').textContent = data.lastOutput || '(No cell output yet)';
}

async function pollColabStatusOnce() {
  try {
    const u = $('inColabUrl').value.trim();
    const res = await api(`/api/notebook-videos/colab/status?url=${encodeURIComponent(u)}`);
    updateColabLiveBox(res);
  } catch (e) {
    setLog('Colab status check error: ' + e.message);
  }
}

function ensureColabPolling() {
  if (colabPollTimer) clearInterval(colabPollTimer);
  colabPollTimer = setInterval(() => {
    if ($('inColabAutoPoll')?.checked && !$('colabLiveBox').classList.contains('hidden')) {
      pollColabStatusOnce();
    }
  }, 5000);
}

async function launchColabInDebugBrowser(colabUrl, runtimeOverride) {
  const targetUrl = (colabUrl || $('inColabUrl').value || '').trim();
  if (!targetUrl) return setLog('Sync project to Drive first or paste a Colab URL.');
  $('inColabUrl').value = targetUrl;
  const runtime = runtimeOverride || $('inColabRuntime').value;
  const autoRun = $('inColabAutoRun').checked;
  setLog(`Opening Colab in Debug Browser (${runtime})...`);
  try {
    const { jobId } = await api('/api/notebook-videos/colab/run', {
      method: 'POST',
      body: JSON.stringify({ colabUrl: targetUrl, runtime, autoRun, changeRuntime: true }),
    });
    const res = await pollJob(jobId);
    if (res) updateColabLiveBox(res);
    ensureColabPolling();
  } catch (e) {
    setLog('Colab launch error: ' + e.message);
  }
}

async function sendColabControl(action) {
  const colabUrl = $('inColabUrl').value.trim();
  try {
    const res = await api('/api/notebook-videos/colab/control', {
      method: 'POST',
      body: JSON.stringify({ colabUrl, action, runtime: $('inColabRuntime').value }),
    });
    updateColabLiveBox(res);
    setLog(`Colab action "${action}" sent.`);
  } catch (e) {
    setLog(`Colab ${action} error: ` + e.message);
  }
}

$('btnSyncDrive').addEventListener('click', async () => {
  if (!state.current?.id) return setLog('Save or build a project first.');
  $('btnSyncDrive').disabled = true;
  try {
    const { jobId } = await api('/api/notebook-videos/sync-drive', {
      method: 'POST',
      body: JSON.stringify({ id: state.current.id }),
    });
    const updated = await pollJob(jobId);
    if (updated) {
      state.current = updated;
      renderDriveSyncUI();
      if (updated.driveSync?.colabUrls?.main) $('inColabUrl').value = updated.driveSync.colabUrls.main;
    }
  } catch (e) { setLog('Drive sync error: ' + e.message); }
  finally { $('btnSyncDrive').disabled = false; }
});

$('btnColabRunUrl').addEventListener('click', () => launchColabInDebugBrowser($('inColabUrl').value.trim()));
$('btnColabRunMain').addEventListener('click', () => launchColabInDebugBrowser(state.current?.driveSync?.colabUrls?.main, $('inColabRuntime').value));
$('btnColabRunYt').addEventListener('click', () => launchColabInDebugBrowser(state.current?.driveSync?.colabUrls?.youtube, 'CPU'));
$('btnColabRunFb').addEventListener('click', () => launchColabInDebugBrowser(state.current?.driveSync?.colabUrls?.facebook, 'CPU'));
$('btnColabStatus').addEventListener('click', () => { pollColabStatusOnce(); ensureColabPolling(); });
$('btnColabFocus').addEventListener('click', () => sendColabControl('focus'));
$('btnColabInterrupt').addEventListener('click', () => sendColabControl('interrupt'));
$('btnColabDisconnect').addEventListener('click', () => sendColabControl('disconnect'));

refreshMeta().catch(e => setLog('Init error: ' + e.message));
