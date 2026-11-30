const state = {
  templates: [],
  voices: [],
  vault: { youtubeChannels: [], facebookPages: [], driveRootFolder: 'NotebookVideos4K', defaultResolution: '4K' },
  projects: [],
  current: null,
};

const $ = (id) => document.getElementById(id);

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

function collectBriefForm() {
  const base = state.current || {};
  return {
    id: base.id || undefined,
    topic: $('inTopic').value.trim(),
    title: $('inTitle').value.trim() || $('inTopic').value.trim(),
    desiredMinutes: Number($('inMinutes').value) || 15,
    resolution: $('inResolution').value,
    voice: $('inVoice').value,
    driveFolder: $('inDriveFolder').value.trim(),
    youtubeChannelId: $('inYouTubeChannel').value,
    facebookPageId: $('inFacebookPage').value,
    captions: $('inCaptions').checked,
    useArchivalMedia: $('inArchival').checked,
    notes: $('inNotes').value.trim(),
    templateId: base.templateId || 'threejs-editorial-4k',
    hybridEngine: $('inHybridEngine').value || 'threejs',
    chapters: base.chapters || [],
    flowClips: base.flowClips || [],
    claudeAdvice: base.claudeAdvice || null,
  };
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

function renderFlowClips() {
  const box = $('flowClipsContainer');
  const clips = state.current?.flowClips || [];
  const existingFiles = new Set(state.current?.assets?.flowClipFiles || []);
  if (!clips.length) {
    box.innerHTML = `<p class="muted">No Flow hero clips planned yet. Pick <strong>Flow AI Clips + Three.js / Blender 3D Hybrid</strong> (or click <strong>+ Add Flow Clip</strong>) to plan 4–8s cinematic shots generated in Google Flow and composited inside Colab.</p>`;
    return;
  }
  box.innerHTML = clips.map((cl, idx) => {
    const fileReady = existingFiles.has(`${cl.id}.mp4`);
    return `
      <div class="clip-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <strong>${cl.id} · Chapter ${cl.chapter || 1} · ${cl.durationSec || 6}s (${cl.placement || 'full-bleed'})</strong>
          <div class="btn-group">
            ${fileReady ? `<span style="color:var(--green);font-size:12px;font-weight:700">✓ ${cl.id}.mp4 ready</span>` : ''}
            <button class="btn btn-gold btn-gen-clip" data-idx="${idx}">🎬 Generate in Google Flow</button>
          </div>
        </div>
        <div class="muted">${cl.purpose || ''}</div>
        <textarea class="clip-prompt" data-idx="${idx}" rows="2">${cl.prompt || ''}</textarea>
      </div>
    `;
  }).join('');
  box.querySelectorAll('.clip-prompt').forEach(ta => {
    ta.addEventListener('change', () => { state.current.flowClips[Number(ta.dataset.idx)].prompt = ta.value; });
  });
  box.querySelectorAll('.btn-gen-clip').forEach(btn => {
    btn.addEventListener('click', async () => {
      const cl = state.current.flowClips[Number(btn.dataset.idx)];
      btn.disabled = true;
      try {
        await api('/api/notebook-videos/projects', { method: 'POST', body: JSON.stringify(collectBriefForm()) });
        const { jobId } = await api('/api/notebook-videos/generate-flow-clip', {
          method: 'POST',
          body: JSON.stringify({ projectId: state.current.id, clipId: cl.id, prompt: cl.prompt, durationSec: cl.durationSec || 6 }),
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
  $('inVoice').value = proj.voice || 'Charon';
  $('inDriveFolder').value = proj.driveFolder || '';
  $('inCaptions').checked = proj.captions !== false;
  $('inArchival').checked = proj.useArchivalMedia !== false;
  $('inNotes').value = proj.notes || '';
  $('inHybridEngine').value = proj.hybridEngine || 'threejs';
  renderVaultDropdowns();
  renderTemplates();
  renderClaudeAdvice();
  renderChapters();
  renderFlowClips();
  renderDeliverables();
  renderProjectList();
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
  state.vault = meta.vault;
  state.projects = meta.projects;
  $('inVoice').innerHTML = state.voices.map(v => `<option value="${v.id}">${v.label}</option>`).join('');
  renderVaultDropdowns();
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

$('btnNewProject').addEventListener('click', () => {
  loadIntoUI({ templateId: 'threejs-editorial-4k', desiredMinutes: 15, resolution: state.vault.defaultResolution || '4K', voice: state.vault.defaultVoice || 'Charon', captions: true, useArchivalMedia: true, chapters: [], flowClips: [] });
  setLog('Started new Notebook Video project draft.');
});

$('btnSaveBrief').addEventListener('click', async () => {
  const form = collectBriefForm();
  if (!form.topic) return setLog('Please enter a Video Topic first.');
  const { project } = await api('/api/notebook-videos/projects', { method: 'POST', body: JSON.stringify(form) });
  await refreshMeta();
  loadIntoUI(project);
  setLog(`Saved project "${project.title}" (${project.id}).`);
});

$('btnClaudeAdvise').addEventListener('click', async () => {
  const form = collectBriefForm();
  if (!form.topic) return setLog('Enter a Video Topic first so Claude Browser can recommend the best path.');
  $('btnClaudeAdvise').disabled = true;
  try {
    const { jobId } = await api('/api/notebook-videos/claude-advise', { method: 'POST', body: JSON.stringify(form) });
    const updated = await pollJob(jobId);
    await refreshMeta(); loadIntoUI(updated);
  } catch (e) { setLog('Claude Advisor error: ' + e.message); }
  finally { $('btnClaudeAdvise').disabled = false; }
});

$('btnGeminiPlan').addEventListener('click', async () => {
  const form = collectBriefForm();
  if (!form.topic) return setLog('Enter a Video Topic on Tab 1 first.');
  $('btnGeminiPlan').disabled = true;
  try {
    const { jobId } = await api('/api/notebook-videos/gemini-plan', { method: 'POST', body: JSON.stringify(form) });
    const updated = await pollJob(jobId);
    await refreshMeta(); loadIntoUI(updated);
  } catch (e) { setLog('Gemini Browser Planner error: ' + e.message); }
  finally { $('btnGeminiPlan').disabled = false; }
});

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
  state.current.flowClips = [...(state.current.flowClips || []), { id: `clip_${String(n).padStart(2, '0')}`, chapter: Math.min(n, Math.max(1, state.current.chapters?.length || 1)), durationSec: 6, placement: 'full-bleed', purpose: 'Cinematic hero cutaway', prompt: '' }];
  renderFlowClips();
});

async function runBuild(skipGeminiVisualPass) {
  const form = collectBriefForm();
  if (!form.topic) return setLog('Enter a Video Topic first.');
  $('btnGeminiBuild').disabled = true; $('btnQuickAssemble').disabled = true;
  try {
    const { jobId } = await api('/api/notebook-videos/gemini-build-notebook', {
      method: 'POST', body: JSON.stringify({ ...form, skipGeminiVisualPass }),
    });
    const updated = await pollJob(jobId);
    await refreshMeta(); loadIntoUI(updated);
  } catch (e) { setLog('Build error: ' + e.message); }
  finally { $('btnGeminiBuild').disabled = false; $('btnQuickAssemble').disabled = false; }
}
$('btnGeminiBuild').addEventListener('click', () => runBuild(false));
$('btnQuickAssemble').addEventListener('click', () => runBuild(true));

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
  const ds = state.project?.driveSync || {};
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
  if (!state.project?.id) return setLog('Save or build a project first.');
  $('btnSyncDrive').disabled = true;
  try {
    const { jobId } = await api('/api/notebook-videos/sync-drive', {
      method: 'POST',
      body: JSON.stringify({ id: state.project.id }),
    });
    const updated = await pollJob(jobId);
    if (updated) {
      state.project = updated;
      renderDriveSyncUI();
      if (updated.driveSync?.colabUrls?.main) $('inColabUrl').value = updated.driveSync.colabUrls.main;
    }
  } catch (e) { setLog('Drive sync error: ' + e.message); }
  finally { $('btnSyncDrive').disabled = false; }
});

$('btnColabRunUrl').addEventListener('click', () => launchColabInDebugBrowser($('inColabUrl').value.trim()));
$('btnColabRunMain').addEventListener('click', () => launchColabInDebugBrowser(state.project?.driveSync?.colabUrls?.main, $('inColabRuntime').value));
$('btnColabRunYt').addEventListener('click', () => launchColabInDebugBrowser(state.project?.driveSync?.colabUrls?.youtube, 'CPU'));
$('btnColabRunFb').addEventListener('click', () => launchColabInDebugBrowser(state.project?.driveSync?.colabUrls?.facebook, 'CPU'));
$('btnColabStatus').addEventListener('click', () => { pollColabStatusOnce(); ensureColabPolling(); });
$('btnColabFocus').addEventListener('click', () => sendColabControl('focus'));
$('btnColabInterrupt').addEventListener('click', () => sendColabControl('interrupt'));
$('btnColabDisconnect').addEventListener('click', () => sendColabControl('disconnect'));

// Hook Drive sync UI update into loadIntoUI
const _origLoadIntoUI = loadIntoUI;
loadIntoUI = function(proj) {
  _origLoadIntoUI(proj);
  renderDriveSyncUI();
};

refreshMeta().catch(e => setLog('Init error: ' + e.message));
