// Dedicated Multi-Episode Viral Style & Google Flow Remix Studio (style-studio.html)
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  const ENGINE_META = {
    'google-flow': { label: '🎬 Google Flow', color: 'var(--gold)' },
    threejs: { label: '🌐 Three.js + GLSL', color: 'var(--blue)' },
    blender: { label: '🧊 Blender 3D (bpy)', color: '#ff9e64' },
    manim: { label: '📐 Manim (Python)', color: '#c084fc' },
    'python-motion': { label: '🐍 Python Motion', color: 'var(--ok)' },
    hybrid: { label: '🔀 Hybrid Multi-Engine', color: '#38bdf8' },
    auto: { label: '🤖 Auto', color: 'var(--mut)' },
  };
  function enginePill(id) {
    const m = ENGINE_META[id] || { label: id || '🎬 Google Flow', color: 'var(--gold)' };
    return `<span class="pill" style="border-color:${m.color};color:${m.color}">${esc(m.label)}</span>`;
  }

  const urlParams = new URLSearchParams(location.search);
  const state = {
    styles: [],
    remixes: [],
    videos: [],
    clipVault: [],
    selectedStyleId: urlParams.get('style') || '',
    selectedRemixId: urlParams.get('remix') || '',
    activeTab: urlParams.get('tab') || 'remix',
  };

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('active', p.id === `pane-${tab}`));
  }

  function showLog(title, lines, cls = '') {
    const box = $('style-job-box');
    const st = $('style-job-stage');
    const pre = $('style-job-log');
    if (!box) return;
    box.hidden = false;
    st.textContent = title;
    st.className = 'stage-text' + (cls ? ` ${cls}` : '');
    pre.textContent = Array.isArray(lines) ? lines.join('\n') : String(lines || '');
    pre.scrollTop = pre.scrollHeight;
  }

  async function pollJob(jobId, label) {
    let lastLiveCheck = 0;
    let lastSavedSig = '';
    while (true) {
      const { job } = await api(`/api/fb-downloader/style-jobs/${encodeURIComponent(jobId)}`);
      showLog(
        job.status === 'done' ? `✓ ${label} complete` : (job.status === 'error' ? `✕ ${label} failed` : `⏳ ${label}...`),
        job.logs?.length ? job.logs : [`[${job.kind}] ${job.status}...`],
        job.status === 'done' ? 'ok' : (job.status === 'error' ? 'err' : '')
      );
      if (job.status === 'done') return job.result;
      if (job.status === 'error') throw new Error(job.error || `${label} failed`);

      // Live-update finished clips in the UI every ~4s while a batch is running (without interrupting playback unless a new clip landed!)
      if (Date.now() - lastLiveCheck >= 4000) {
        lastLiveCheck = Date.now();
        try {
          const live = await api('/api/fb-downloader/styles');
          const sig = (live.remixes || []).map(r => `${r.id}:${(r.savedShots || []).length}:${r.hasFinalReel ? 1 : 0}`).join('|');
          if (sig && sig !== lastSavedSig) {
            lastSavedSig = sig;
            state.styles = live.styles || state.styles;
            state.remixes = live.remixes || state.remixes;
            renderAll();
          }
        } catch {}
      }
      await new Promise(r => setTimeout(r, 1400));
    }
  }

  function renderSidebar() {
    $('style-count').textContent = String(state.styles.length);
    $('remix-count').textContent = String(state.remixes.length);

    if (state.styles.length && !state.styles.some(s => s.id === state.selectedStyleId)) {
      state.selectedStyleId = state.styles[0].id;
    }
    if (state.remixes.length && !state.remixes.some(r => r.id === state.selectedRemixId)) {
      state.selectedRemixId = state.remixes[0].id;
    }

    const sList = $('side-styles-list');
    if (!state.styles.length) {
      sList.innerHTML = `<div class="empty-lib" style="padding:14px">No styles yet.<br/>Extract one from <a href="index.html" style="color:var(--gold)">Download Facebook Videos</a>.</div>`;
    } else {
      sList.innerHTML = state.styles.map(st => {
        const active = st.id === state.selectedStyleId;
        const swatches = (st.visualDna?.colorPalette || []).slice(0, 4).map(h =>
          `<span class="swatch" style="background:${esc(h)}"></span>`
        ).join('');
        return `
          <div class="side-item ${active ? 'active' : ''}" data-pick-style="${esc(st.id)}">
            <div style="display:flex;justify-content:space-between;gap:6px;align-items:center">
              <div class="side-item-title">${esc(st.styleName)}</div>
              <div class="swatch-row">${swatches}</div>
            </div>
            <div class="side-item-meta">
              <span>${st.beats?.length || 0} shots · ${st.totalDurationSec || '?'}s</span>
              ${st.productionStrategy?.primaryEngine ? `<span>${esc((ENGINE_META[st.productionStrategy.primaryEngine] || {}).label || st.productionStrategy.primaryEngine)}</span>` : ''}
              ${st.hasAudioFile ? `<span style="color:var(--ok)">🎵 .mp3</span>` : ''}
            </div>
          </div>
        `;
      }).join('');
    }

    const rList = $('side-remixes-list');
    if (!state.remixes.length) {
      rList.innerHTML = `<div class="empty-lib" style="padding:14px">No remix episodes yet.<br/>Pick a style &amp; enter a topic →</div>`;
    } else {
      rList.innerHTML = state.remixes.map(rx => {
        const active = rx.id === state.selectedRemixId;
        return `
          <div class="side-item ${active ? 'active' : ''}" data-pick-remix="${esc(rx.id)}">
            <div class="side-item-title">${esc(rx.remixTitle || rx.topic)}</div>
            <div class="side-item-meta">
              <span>${rx.savedShots?.length || 0}/${rx.shots?.length || 0} clips</span>
              ${rx.hasFinalReel ? `<span style="color:var(--ok)">✓ Final Reel</span>` : ''}
            </div>
          </div>
        `;
      }).join('');
    }
  }

  function renderStyleDropdown() {
    const sel = $('remix-style-select');
    if (!sel) return;
    if (!state.styles.length) {
      sel.innerHTML = `<option value="">(Extract a style first from Download Facebook Videos)</option>`;
      $('remix-audio-hint').textContent = '';
      return;
    }
    sel.innerHTML = state.styles.map(s =>
      `<option value="${esc(s.id)}" ${s.id === state.selectedStyleId ? 'selected' : ''}>${esc(s.styleName)} (${s.beats?.length || 0} shots · ${s.totalDurationSec || '?'}s · ${esc(s.aspectRatio || '9:16')})</option>`
    ).join('');

    const st = state.styles.find(s => s.id === state.selectedStyleId);
    if (st) {
      $('remix-audio-hint').innerHTML = st.hasAudioFile
        ? `🎵 Reusable original audio ready (<code>${esc(st.audioFile)}</code>) · ${esc(st.audioDna?.type || 'Audio')} ${st.audioDna?.bpmEstimate ? `· ${esc(st.audioDna.bpmEstimate)}` : ''}`
        : `ℹ️ ${esc(st.audioDna?.type || 'No extracted audio file')}`;
    }
  }

  function renderBlueprintTab() {
    const box = $('style-inspector-box');
    const st = state.styles.find(s => s.id === state.selectedStyleId);
    if (!st) {
      box.innerHTML = `<div class="empty-lib">Select a saved style from the left sidebar (or extract one from <a href="index.html" style="color:var(--gold)">Download Facebook Videos</a>).</div>`;
      return;
    }
    const dna = st.visualDna || {};
    const aud = st.audioDna || {};
    const ps = st.productionStrategy || {};
    const swatches = (dna.colorPalette || []).map(h => `<span class="swatch" style="background:${esc(h)}" title="${esc(h)}"></span>`).join('');
    box.innerHTML = `
      <div class="remix-result-head">
        <div>
          <p class="eyebrow">SOURCE: ${esc(st.sourceVideoName || 'Imported JSON')} · ${esc(st.category || 'Viral Reel')}</p>
          <h2 style="margin:0 0 4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">${esc(st.styleName)} ${enginePill(ps.primaryEngine || 'google-flow')}</h2>
          <div class="video-meta">${st.beats?.length || 0} shots · ${st.totalDurationSec || '?'}s · ${esc(st.aspectRatio || '9:16')} · Flow Fallback: ${esc(st.recommendedFlowModel || 'Omni 1.2 Flash')}</div>
        </div>
        <div class="btn-group-inline">
          <div class="swatch-row">${swatches}</div>
          <button type="button" id="btn-use-this-style" class="gold btn-sm">🚀 Create Episode in This Style</button>
          <button type="button" id="btn-delete-style" class="danger btn-sm">✕ Delete Style</button>
        </div>
      </div>

      ${st.summary ? `<p style="margin:10px 0 0;color:#d6d4df">${esc(st.summary)}</p>` : ''}

      ${(ps.rationale || ps.reusableTemplateArchitecture || ps.starterCodeOutline) ? `
        <div class="tips-box" style="border-color:rgba(122,184,255,0.4);background:rgba(79,140,255,0.06)">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
            <strong>🎯 Gemini's Recommended Production Strategy:</strong>
            ${enginePill(ps.primaryEngine || 'google-flow')}
            ${(ps.secondaryEngines || []).map(e => enginePill(e)).join('')}
          </div>
          ${ps.rationale ? `<div style="margin-bottom:6px;color:#e6e4f0"><strong>Why this engine:</strong> ${esc(ps.rationale)}</div>` : ''}
          ${ps.reusableTemplateArchitecture ? `<div style="margin-bottom:6px;color:#d8d6e3"><strong>Reusable Template Architecture:</strong> ${esc(ps.reusableTemplateArchitecture)}</div>` : ''}
          ${ps.starterCodeOutline ? `<div style="color:#c7d7ff"><strong>Tech Stack / Starter Outline:</strong> ${esc(ps.starterCodeOutline)}</div>` : ''}
        </div>
      ` : ''}

      ${st.hasAudioFile ? `
        <div class="style-audio-bar">
          <span class="pill ok">🎵 Original Audio</span>
          <audio controls preload="none" src="${esc(st.audioUrl)}"></audio>
          <a class="btn-link btn-sm" href="${esc(st.audioUrl)}" download="${esc(st.audioFile)}">⬇ Download .mp3</a>
        </div>
      ` : ''}

      <div class="dna-grid">
        <div class="dna-item"><strong>🎨 Color Grade</strong><div>${esc(dna.colorGrade || '—')}</div></div>
        <div class="dna-item"><strong>💡 Lighting</strong><div>${esc(dna.lighting || '—')}</div></div>
        <div class="dna-item"><strong>📷 Camera &amp; Lens</strong><div>${esc(dna.cameraAndLens || '—')}</div></div>
        <div class="dna-item"><strong>🎥 Motion Signature</strong><div>${esc(dna.motionStyle || '—')}</div></div>
        <div class="dna-item"><strong>🎞️ Pacing &amp; Transitions</strong><div>${esc(dna.pacingAndTransitions || '—')}</div></div>
        <div class="dna-item"><strong>🎵 Audio Sync DNA</strong><div>${esc(aud.mood || '')} ${aud.beatDropSec != null ? `(Beat Drop @ ${aud.beatDropSec}s)` : ''} ${aud.audioSyncNotes ? `— ${esc(aud.audioSyncNotes)}` : ''}</div></div>
      </div>

      ${(st.flowTips || []).length ? `
        <div class="tips-box">
          <strong>💡 Production Tips &amp; Hints</strong>
          <ul>${st.flowTips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
        </div>
      ` : ''}

      <div style="margin-top:14px">
        <strong>⏱️ Shot-by-Shot Beat Timing Blueprint (${st.beats?.length || 0} shots)</strong>
        <div class="beat-rows">
          ${(st.beats || []).map(b => `
            <div class="beat-row">
              <div class="beat-row-head">
                <span class="pill ok">Beat ${b.index} · ${b.startSec}s–${b.endSec}s (${b.durationSec}s)</span>
                ${b.recommendedEngine ? enginePill(b.recommendedEngine) : ''}
                <span class="pill">${esc(b.shotType)}</span>
                ${b.visualRole ? `<span class="pill">${esc(b.visualRole)}</span>` : ''}
                ${b.transitionOut ? `<span class="pill">→ ${esc(b.transitionOut)}</span>` : ''}
              </div>
              <div class="beat-row-meta">
                <span><strong>Angle:</strong> ${esc(b.cameraAngle || '—')}</span> ·
                <span><strong>Motion:</strong> ${esc(b.cameraMotion || '—')}</span> ·
                <span><strong>Color/Light:</strong> ${esc(b.lightingAndColor || '—')}</span>
              </div>
              <div class="beat-template"><strong>Template Spec:</strong> ${esc(b.buildTemplate || b.flowPromptTemplate || '')}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    $('btn-use-this-style')?.addEventListener('click', () => {
      switchTab('remix');
      $('remix-topic-input')?.focus();
    });
    $('btn-delete-style')?.addEventListener('click', async () => {
      if (!confirm(`Delete saved style "${st.styleName}"?`)) return;
      const res = await api(`/api/fb-downloader/styles/${encodeURIComponent(st.id)}`, { method: 'DELETE' });
      state.styles = res.styles || [];
      state.selectedStyleId = state.styles[0]?.id || '';
      renderAll();
    });
  }

  function renderRemixOutput() {
    const out = $('remix-output-box');
    const remix = state.remixes.find(r => r.id === state.selectedRemixId);
    if (!remix) {
      out.innerHTML = `<div class="empty-lib">No remix episode selected yet. Enter a new topic above and click <strong>🚀 Generate Flow Prompts</strong> (or pick a saved episode from the left sidebar).</div>`;
      return;
    }
    const savedSet = new Set(remix.savedShots || []);
    const style = state.styles.find(s => s.id === remix.styleId);
    const otherEpisodesWithClips = state.remixes.filter(r => r.id !== remix.id && (r.savedShots?.length || 0) > 0);
    const totalOtherClips = state.clipVault.filter(c => c.remixId !== remix.id).length;
    const copyAllText = (remix.shots || []).map(s =>
      `Shot ${s.index} [${s.startSec}s-${s.endSec}s | Beat: ${s.durationSec}s | Flow Length: ${s.flowClipSec}s | ${s.shotType}]\n${s.flowPrompt}`
    ).join('\n\n');

    out.innerHTML = `
      <div class="remix-result-head">
        <div>
          <p class="eyebrow">EPISODE BLUEPRINT · STYLE: ${esc(remix.styleName)}</p>
          <h2 style="margin:0 0 4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">${esc(remix.remixTitle)} ${enginePill(remix.productionEngine || 'google-flow')}</h2>
          <div class="video-meta">Topic: ${esc(remix.topic)} · Aspect: ${esc(remix.aspectRatio)} · ${savedSet.size}/${remix.shots?.length || 0} Flow clips ready</div>
        </div>
        <div class="btn-group-inline">
          <select id="remix-flow-model" class="btn-sm" title="Google Flow Video Model">
            <option value="Omni 1.2 Flash" ${(remix.recommendedFlowModel || '').includes('1.2') ? 'selected' : ''}>Omni 1.2 Flash (3–10s)</option>
            <option value="Veo 3.1 - Fast" ${(remix.recommendedFlowModel || '').includes('Fast') ? 'selected' : ''}>Veo 3.1 - Fast</option>
            <option value="Veo 3.1 - Quality" ${(remix.recommendedFlowModel || '').includes('Quality') ? 'selected' : ''}>Veo 3.1 - Quality</option>
          </select>
          <select id="remix-flow-concurrency" class="btn-sm" title="How many videos to generate in Google Flow simultaneously">
            <option value="5" selected>⚡ 5 at once</option>
            <option value="6">⚡ 6 at once</option>
            <option value="4">4 at once</option>
            <option value="3">3 at once</option>
            <option value="1">1 by 1</option>
          </select>
          <button type="button" id="btn-copy-all-prompts" class="btn-sm">📋 Copy All Prompts</button>
          <button type="button" id="btn-gen-all-remix-shots" class="gold btn-sm">🎬 Generate All Shots in Flow</button>
          <button type="button" id="btn-stitch-remix" class="primary btn-sm">🎞️ Stitch Clips${style?.hasAudioFile ? ' + Original Audio' : ''}</button>
          <button type="button" id="btn-del-remix" class="danger btn-sm" title="Delete episode">✕</button>
        </div>
      </div>

      ${totalOtherClips > 0 ? `
        <div class="reuse-bar">
          <strong style="font-size:12.5px;color:var(--blue)">♻️ Reuse Existing Clips (${totalOtherClips} in vault):</strong>
          <select id="reuse-source-episode" class="btn-sm">
            <option value="__all__">All Other Episodes (${totalOtherClips} clips)</option>
            ${otherEpisodesWithClips.map(ep => `<option value="${esc(ep.id)}">${esc(ep.remixTitle)} (${ep.savedShots.length} clips)</option>`).join('')}
          </select>
          <select id="reuse-fill-mode" class="btn-sm">
            <option value="smart">Smart Match Shot Types</option>
            <option value="sequential">In Order (1 → N)</option>
            <option value="shuffle">Shuffle Mix</option>
          </select>
          <label style="display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer">
            <input type="checkbox" id="reuse-only-missing" checked style="accent-color:var(--ok)" />
            <span>Only fill empty shots</span>
          </label>
          <button type="button" id="btn-auto-fill-clips" class="btn-gemini btn-sm">♻️ Auto-Fill Shots</button>
        </div>
      ` : ''}

      ${(() => {
        const ov = remix.textOverlays || {};
        return `
        <details class="tips-box" style="margin-top:10px" ${(ov.globalEnabled || ov.perClipEnabled) ? 'open' : ''}>
          <summary style="cursor:pointer;font-weight:700;color:var(--gold);user-select:none">✍️ Optional Text Overlays (POV / Hook Throughout Video &amp; Per-Clip Captions — Burned on Stitch)</summary>
          <div style="margin-top:10px;display:flex;flex-direction:column;gap:10px">
            <div style="background:#0f1018;border:1px solid var(--line);border-radius:9px;padding:10px;display:flex;flex-direction:column;gap:8px">
              <div class="url-row">
                <label style="display:flex;align-items:center;gap:6px;font-weight:700;font-size:12.5px;cursor:pointer">
                  <input type="checkbox" id="ov-global-enabled" ${ov.globalEnabled ? 'checked' : ''} style="accent-color:var(--ok)" />
                  <span>📌 Global POV / Title Overlay (Throughout Entire Video)</span>
                </label>
                <select id="ov-global-pos" class="btn-sm" title="Position">
                  <option value="top" ${(ov.globalPosition || 'top') === 'top' ? 'selected' : ''}>Top Safe (Reels)</option>
                  <option value="center" ${ov.globalPosition === 'center' ? 'selected' : ''}>Center Impact</option>
                  <option value="bottom" ${ov.globalPosition === 'bottom' ? 'selected' : ''}>Bottom Safe</option>
                </select>
                <select id="ov-global-style" class="btn-sm" title="Visual Style">
                  <option value="white-box" ${(ov.globalStyle || 'white-box') === 'white-box' ? 'selected' : ''}>White POV Box</option>
                  <option value="bold-outline" ${ov.globalStyle === 'bold-outline' ? 'selected' : ''}>Bold White + Black Outline</option>
                  <option value="gold-pill" ${ov.globalStyle === 'gold-pill' ? 'selected' : ''}>Gold &amp; Black Cinematic Pill</option>
                </select>
                <label style="font-size:11.5px;color:var(--mut);display:flex;align-items:center;gap:4px">
                  Size <input type="number" id="ov-global-size" min="28" max="92" value="${ov.globalFontSize || 52}" style="width:64px;padding:5px 7px" />
                </label>
              </div>
              <input type="text" id="ov-global-text" value="${esc(ov.globalText || remix.viralHookText || '')}" placeholder="e.g. POV: You finally visit Nepal · or · You, Me &amp; NEPAL" style="width:100%" />
            </div>

            <div style="background:#0f1018;border:1px solid var(--line);border-radius:9px;padding:10px;display:flex;flex-direction:column;gap:8px">
              <div class="url-row">
                <label style="display:flex;align-items:center;gap:6px;font-weight:700;font-size:12.5px;cursor:pointer">
                  <input type="checkbox" id="ov-clip-enabled" ${ov.perClipEnabled ? 'checked' : ''} style="accent-color:var(--ok)" />
                  <span>💬 Per-Clip Text Overlays (Edit text on any shot card below)</span>
                </label>
                <select id="ov-clip-pos" class="btn-sm" title="Per-Clip Position">
                  <option value="bottom" ${(ov.perClipPosition || 'bottom') === 'bottom' ? 'selected' : ''}>Bottom Safe</option>
                  <option value="center" ${ov.perClipPosition === 'center' ? 'selected' : ''}>Center Impact</option>
                  <option value="top" ${ov.perClipPosition === 'top' ? 'selected' : ''}>Top Safe</option>
                </select>
                <select id="ov-clip-style" class="btn-sm" title="Per-Clip Style">
                  <option value="bold-outline" ${(ov.perClipStyle || 'bold-outline') === 'bold-outline' ? 'selected' : ''}>Bold White + Black Outline</option>
                  <option value="gold-pill" ${ov.perClipStyle === 'gold-pill' ? 'selected' : ''}>Gold &amp; Black Cinematic Pill</option>
                  <option value="white-box" ${ov.perClipStyle === 'white-box' ? 'selected' : ''}>White POV Box</option>
                </select>
                <label style="font-size:11.5px;color:var(--mut);display:flex;align-items:center;gap:4px">
                  Size <input type="number" id="ov-clip-size" min="28" max="92" value="${ov.perClipFontSize || 48}" style="width:64px;padding:5px 7px" />
                </label>
                <button type="button" id="btn-save-overlays" class="gold btn-sm" style="margin-left:auto">💾 Save Overlay Settings</button>
              </div>
            </div>
          </div>
        </details>`;
      })()}

      ${remix.hasFinalReel ? `
        <div class="final-reel-box">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
            <strong>🎉 Stitched Final Reel Ready (${esc(remix.remixTitle)})</strong>
            <a class="btn-link btn-sm" href="${esc(remix.finalReelUrl)}?t=${Date.now()}" download="${esc(remix.id)}_final_reel.mp4">⬇ Download Final Reel MP4</a>
          </div>
          <video controls playsinline style="max-height:420px;width:100%;background:#000;border-radius:10px" src="${esc(remix.finalReelUrl)}?t=${Date.now()}"></video>
        </div>
      ` : ''}

      <div class="dna-grid">
        <div class="dna-item"><strong>🪝 Viral Hook Text</strong><div>${esc(remix.viralHookText || '—')}</div></div>
        <div class="dna-item"><strong>🎵 Music &amp; Beat Sync Plan</strong><div>${esc(remix.musicPlan || '—')}</div></div>
        <div class="dna-item" style="grid-column:1 / -1">
          <strong>📝 Post Caption &amp; Hashtags</strong>
          <div>${esc(remix.captionIdea || '')} <span style="color:var(--blue)">${esc((remix.hashtags || []).join(' '))}</span></div>
        </div>
      </div>

      ${remix.engineRationale ? `
        <div class="tips-box" style="margin-top:10px;border-color:rgba(122,184,255,0.35);background:rgba(79,140,255,0.06)">
          <strong>🎯 Production Engine Rationale:</strong> ${esc(remix.engineRationale)}
        </div>
      ` : ''}

      ${(() => {
        const isHtml = remix.templateCodeLanguage === 'html'
          || /\.html?$/i.test(remix.templateCodeFilename || '')
          || remix.productionEngine === 'threejs'
          || /^\s*<!doctype\s+html|<html[\s>]/i.test(remix.templateCode || '');
        const defaultDur = Number(style?.totalDurationSec) || Number(remix.shots?.at(-1)?.endSec) || 15;
        if (!remix.templateCode && remix.productionEngine !== 'threejs') return '';
        return `
        <div class="tips-box" style="margin-top:10px;border-color:rgba(98,217,154,0.45);background:rgba(98,217,154,0.06)">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
            <strong>💻 Parameterized Template Code (${esc(remix.templateCodeFilename || (isHtml ? 'reel_template.html' : 'template.py'))})</strong>
            <div class="btn-group-inline">
              <button type="button" id="btn-save-template-code" class="btn-sm">💾 Save Code</button>
              <button type="button" id="btn-copy-template-code" class="btn-sm">📋 Copy</button>
              <button type="button" id="btn-download-template-code" class="btn-sm">⬇ Download</button>
              ${isHtml ? `
                <button type="button" id="btn-preview-threejs" class="btn-gemini btn-sm">👁️ Live Preview</button>
                <select id="threejs-render-fps" class="btn-sm" title="Render Frame Rate">
                  <option value="30" selected>30 fps (Fast)</option>
                  <option value="60">60 fps (Ultra Smooth)</option>
                </select>
                <label style="font-size:11.5px;color:var(--mut);display:flex;align-items:center;gap:4px">
                  Sec <input type="number" id="threejs-render-dur" min="2" max="180" step="0.5" value="${defaultDur}" style="width:62px;padding:5px 7px" />
                </label>
                <button type="button" id="btn-render-threejs-mp4" class="primary btn-sm">🎬 Render Three.js → MP4 (Local GPU)</button>
              ` : ''}
            </div>
          </div>
          ${remix.codeRunInstructions ? `<div class="video-meta" style="margin-bottom:8px;color:var(--ok)"><strong>▶ Run / Render Command:</strong> <code>${esc(remix.codeRunInstructions)}</code></div>` : ''}
          <textarea id="template-code-editor" class="shot-prompt-area" rows="12" style="font-family:ui-monospace,Consolas,monospace;font-size:12px" placeholder="Paste or edit your Three.js HTML / Python / Manim / Blender template code here...">${esc(remix.templateCode || '')}</textarea>
        </div>`;
      })()}

      ${(remix.assemblyTips || []).length ? `
        <div class="tips-box">
          <strong>🛠️ Beat-Sync Assembly Guide</strong>
          <ul>${remix.assemblyTips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
        </div>
      ` : ''}

      <div class="shots-list">
        ${(remix.shots || []).map(s => {
          const hasClip = savedSet.has(`${s.id}.mp4`);
          const clipUrl = hasClip ? `/api/fb-downloader/remix-media/${encodeURIComponent(remix.id)}/${encodeURIComponent(`${s.id}.mp4`)}?t=${Date.now()}` : '';
          return `
            <div class="shot-card" data-shot-id="${esc(s.id)}">
              <div class="shot-card-head">
                <div class="beat-row-head">
                  <span class="pill ok">Shot ${s.index} · ${s.startSec}s–${s.endSec}s (Beat ${s.durationSec}s)</span>
                  ${s.engine ? enginePill(s.engine) : ''}
                  <span class="pill" style="color:var(--gold)">🎬 Clip: ${s.flowClipSec}s</span>
                  <span class="pill">${esc(s.shotType || 'Shot')}</span>
                  ${hasClip ? `<span class="pill ok">✓ ${esc(s.id)}.mp4 ready</span>` : ''}
                </div>
                <div class="btn-group-inline">
                  <button type="button" class="btn-sm btn-copy-shot">📋 Copy</button>
                  <button type="button" class="btn-sm btn-reuse-shot" title="Pick any already-generated clip from your Clip Vault">♻️ Reuse Clip</button>
                  <button type="button" class="gold btn-sm btn-gen-shot">${hasClip ? '↻ Regen in Flow' : '🎬 Generate in Flow'}</button>
                </div>
              </div>
              <div class="beat-row-meta">
                <span><strong>Angle:</strong> ${esc(s.cameraAngle || '—')}</span> ·
                <span><strong>Motion:</strong> ${esc(s.cameraMotion || '—')}</span> ·
                <span><strong>Color/Light:</strong> ${esc(s.colorAndLighting || '—')}</span> ·
                <span><strong>Cut:</strong> ${esc(s.transitionOut || '—')}</span>
              </div>
              <div class="beat-row-meta">
                <span><strong>Trim/Sync:</strong> ${esc(s.trimHint || '')}</span>
              </div>
              <input type="text" class="shot-overlay-input" value="${esc(s.onScreenText || '')}" placeholder="💬 Optional per-clip overlay text (shown when Per-Clip Overlays is checked)..." style="width:100%;padding:6px 9px;font-size:12.5px;background:#0e0f17" />
              <textarea class="shot-prompt-area" rows="3">${esc(s.flowPrompt || '')}</textarea>
              <div class="vault-picker-slot"></div>
              ${hasClip ? `<video controls muted loop playsinline class="shot-mini-video" src="${esc(clipUrl)}"></video>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;

    $('btn-save-template-code')?.addEventListener('click', async () => {
      const code = $('template-code-editor')?.value || '';
      try {
        const res = await api('/api/fb-downloader/remixes/save-template-code', {
          method: 'POST',
          body: JSON.stringify({ remixId: remix.id, templateCode: code }),
        });
        state.remixes = res.remixes || state.remixes;
        showLog('Saved template code to disk ✓', `Saved ${code.length} chars for "${remix.remixTitle}"`, 'ok');
      } catch (err) {
        showLog(`✕ Save code failed: ${err.message}`, err.message, 'err');
      }
    });

    $('btn-preview-threejs')?.addEventListener('click', async () => {
      const code = $('template-code-editor')?.value || '';
      try {
        if (code.trim()) {
          await api('/api/fb-downloader/remixes/save-template-code', {
            method: 'POST',
            body: JSON.stringify({ remixId: remix.id, templateCode: code, templateCodeLanguage: 'html' }),
          });
        }
        window.open(`/api/fb-downloader/remix-media/${encodeURIComponent(remix.id)}/template.html?t=${Date.now()}`, '_blank');
      } catch (err) {
        showLog(`✕ Preview failed: ${err.message}`, err.message, 'err');
      }
    });

    $('btn-render-threejs-mp4')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const code = ($('template-code-editor')?.value || '').trim();
      if (!code) return alert('Paste or generate Three.js HTML code first.');
      btn.disabled = true;
      const fps = Number($('threejs-render-fps')?.value || 30);
      const durationSec = Number($('threejs-render-dur')?.value || style?.totalDurationSec || 15);
      const textOverlays = {
        globalEnabled: Boolean($('ov-global-enabled')?.checked),
        globalText: ($('ov-global-text')?.value || '').trim(),
        globalPosition: $('ov-global-pos')?.value || 'top',
        globalStyle: $('ov-global-style')?.value || 'white-box',
        globalFontSize: Number($('ov-global-size')?.value || 52),
      };
      try {
        const { jobId } = await api('/api/fb-downloader/remixes/render-threejs', {
          method: 'POST',
          body: JSON.stringify({
            remixId: remix.id,
            templateCode: code,
            fps,
            durationSec,
            useOriginalAudio: $('remix-reuse-audio')?.checked !== false,
            textOverlays,
          }),
        });
        const res = await pollJob(jobId, `Local GPU Three.js Render (${fps}fps · ${durationSec}s)`);
        state.remixes = res.remixes || state.remixes;
        renderAll();
      } catch (err) {
        showLog(`✕ Three.js render failed: ${err.message}`, err.message, 'err');
      } finally {
        btn.disabled = false;
      }
    });

    $('btn-copy-template-code')?.addEventListener('click', async () => {
      try {
        const code = $('template-code-editor')?.value ?? remix.templateCode ?? '';
        await navigator.clipboard.writeText(code);
        showLog(`Copied ${remix.templateCodeFilename || 'template code'} to clipboard ✓`, code.slice(0, 500), 'ok');
      } catch {}
    });

    $('btn-download-template-code')?.addEventListener('click', () => {
      const code = $('template-code-editor')?.value ?? remix.templateCode ?? '';
      const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = remix.templateCodeFilename || 'viral_template.py';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    });

    $('btn-copy-all-prompts')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(copyAllText);
        showLog('Copied all Google Flow prompts to clipboard ✓', copyAllText.slice(0, 600), 'ok');
      } catch {}
    });

    $('btn-del-remix')?.addEventListener('click', async () => {
      if (!confirm(`Delete episode "${remix.remixTitle}" and its generated clips?`)) return;
      const res = await api(`/api/fb-downloader/remixes/${encodeURIComponent(remix.id)}`, { method: 'DELETE' });
      state.remixes = res.remixes || [];
      state.selectedRemixId = state.remixes[0]?.id || '';
      renderAll();
    });

    $('btn-gen-all-remix-shots')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      const model = $('remix-flow-model')?.value || 'Omni 1.2 Flash';
      const concurrency = Number($('remix-flow-concurrency')?.value || 5);
      try {
        const { jobId } = await api('/api/fb-downloader/remixes/generate-all-shots', {
          method: 'POST',
          body: JSON.stringify({ remixId: remix.id, model, concurrency }),
        });
        const res = await pollJob(jobId, 'Google Flow Batch Generation');
        state.remixes = res.remixes || state.remixes;
        state.selectedRemixId = res.remix?.id || remix.id;
        renderAll();
      } catch (err) {
        showLog(`✕ Batch Flow failed: ${err.message}`, err.message, 'err');
      } finally {
        btn.disabled = false;
      }
    });

    function collectOverlayPayload() {
      const textOverlays = {
        globalEnabled: Boolean($('ov-global-enabled')?.checked),
        globalText: ($('ov-global-text')?.value || '').trim(),
        globalPosition: $('ov-global-pos')?.value || 'top',
        globalStyle: $('ov-global-style')?.value || 'white-box',
        globalFontSize: Number($('ov-global-size')?.value || 52),
        perClipEnabled: Boolean($('ov-clip-enabled')?.checked),
        perClipPosition: $('ov-clip-pos')?.value || 'bottom',
        perClipStyle: $('ov-clip-style')?.value || 'bold-outline',
        perClipFontSize: Number($('ov-clip-size')?.value || 48),
      };
      const shotTexts = {};
      out.querySelectorAll('.shot-card').forEach(card => {
        const sid = card.dataset.shotId;
        const inp = card.querySelector('.shot-overlay-input');
        if (sid && inp) shotTexts[sid] = inp.value.trim();
      });
      return { textOverlays, shotTexts };
    }

    $('btn-save-overlays')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const { textOverlays, shotTexts } = collectOverlayPayload();
        const res = await api('/api/fb-downloader/remixes/save-overlays', {
          method: 'POST',
          body: JSON.stringify({ remixId: remix.id, textOverlays, shotTexts }),
        });
        state.remixes = res.remixes || state.remixes;
        showLog('✓ Saved Text Overlay settings (Global POV + Per-Clip texts)!', ['Click 🎞️ Stitch Clips + Original Audio to burn them into final_reel.mp4 ✓'], 'ok');
      } catch (err) {
        showLog(`✕ Save overlays failed: ${err.message}`, err.message, 'err');
      } finally {
        btn.disabled = false;
      }
    });

    $('btn-stitch-remix')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const { textOverlays, shotTexts } = collectOverlayPayload();
        const { jobId } = await api('/api/fb-downloader/remixes/stitch', {
          method: 'POST',
          body: JSON.stringify({
            remixId: remix.id,
            useOriginalAudio: $('remix-reuse-audio')?.checked !== false,
            textOverlays,
            shotTexts,
          }),
        });
        const res = await pollJob(jobId, 'Stitching Final Reel');
        state.remixes = res.remixes || state.remixes;
        state.selectedRemixId = res.remix?.id || remix.id;
        renderAll();
      } catch (err) {
        showLog(`✕ Stitch failed: ${err.message}`, err.message, 'err');
      } finally {
        btn.disabled = false;
      }
    });

    $('btn-auto-fill-clips')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const res = await api('/api/fb-downloader/remixes/auto-fill-clips', {
          method: 'POST',
          body: JSON.stringify({
            targetRemixId: remix.id,
            sourceRemixId: $('reuse-source-episode')?.value || '__all__',
            mode: $('reuse-fill-mode')?.value || 'smart',
            onlyMissing: $('reuse-only-missing')?.checked !== false,
          }),
        });
        state.remixes = res.remixes || state.remixes;
        await refreshClipVault();
        renderAll();
        showLog(`✓ Auto-filled ${res.copied} shot(s) from Clip Vault (${res.skipped} already filled skipped)!`, ['Ready to preview or stitch with the new style audio ✓'], 'ok');
      } catch (err) {
        showLog(`✕ Auto-fill failed: ${err.message}`, err.message, 'err');
      } finally {
        btn.disabled = false;
      }
    });

    out.querySelectorAll('.shot-card').forEach(card => {
      const shotId = card.dataset.shotId;
      const ta = card.querySelector('.shot-prompt-area');
      const vaultSlot = card.querySelector('.vault-picker-slot');
      card.querySelector('.btn-copy-shot')?.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(ta.value);
          showLog(`Copied ${shotId} prompt ✓`, ta.value, 'ok');
        } catch {}
      });
      card.querySelector('.btn-reuse-shot')?.addEventListener('click', async () => {
        if (vaultSlot.innerHTML.trim()) {
          vaultSlot.innerHTML = '';
          return;
        }
        await refreshClipVault();
        const available = state.clipVault.filter(c => !(c.remixId === remix.id && c.shotId === shotId));
        if (!available.length) {
          vaultSlot.innerHTML = `<div class="vault-picker video-meta">No other generated clips in your Clip Vault yet.</div>`;
          return;
        }
        const renderPickerItems = (epFilter, q) => {
          const term = String(q || '').trim().toLowerCase();
          const list = available.filter(c =>
            (!epFilter || c.remixId === epFilter) &&
            (!term || `${c.shotType} ${c.prompt} ${c.remixTitle} ${c.shotId}`.toLowerCase().includes(term))
          );
          const grid = vaultSlot.querySelector('.vault-picker-grid');
          if (!grid) return;
          grid.innerHTML = list.map((c, idx) => `
            <div class="vault-clip-card">
              <video controls muted loop playsinline preload="metadata" src="${esc(c.url)}"></video>
              <div class="vault-clip-meta">
                <strong>${esc(c.shotId)} · ${esc(c.shotType.slice(0, 28))}</strong>
                <span>${esc(c.remixTitle.slice(0, 32))}</span>
                <button type="button" class="gold btn-sm btn-pick-vault" data-sremix="${esc(c.remixId)}" data-sshot="${esc(c.shotId)}">✓ Use for ${esc(shotId)}</button>
              </div>
            </div>
          `).join('') || `<div class="video-meta" style="padding:10px">No matching clips.</div>`;
          grid.querySelectorAll('.btn-pick-vault').forEach(b => {
            b.addEventListener('click', async () => {
              b.disabled = true;
              try {
                const res = await api('/api/fb-downloader/remixes/reuse-clip', {
                  method: 'POST',
                  body: JSON.stringify({
                    targetRemixId: remix.id,
                    targetShotId: shotId,
                    sourceRemixId: b.dataset.sremix,
                    sourceShotId: b.dataset.sshot,
                  }),
                });
                state.remixes = res.remixes || state.remixes;
                await refreshClipVault();
                renderAll();
                showLog(`✓ Reused ${b.dataset.sremix}/${b.dataset.sshot} -> ${shotId}!`, ['Clip copied into this episode cleanly ✓'], 'ok');
              } catch (err) {
                showLog(`✕ Reuse failed: ${err.message}`, err.message, 'err');
                b.disabled = false;
              }
            });
          });
        };
        const epOptions = [...new Map(available.map(c => [c.remixId, c.remixTitle])).entries()];
        vaultSlot.innerHTML = `
          <div class="vault-picker">
            <div class="url-row">
              <strong style="font-size:12px;color:var(--blue)">♻️ Pick a Saved Clip for ${esc(shotId)}</strong>
              <select class="btn-sm vp-ep">
                <option value="">All Episodes (${available.length})</option>
                ${epOptions.map(([id, title]) => `<option value="${esc(id)}">${esc(title)}</option>`).join('')}
              </select>
              <input type="search" class="btn-sm vp-search" placeholder="Filter by shot type or keyword..." style="flex:1 1 160px" />
              <button type="button" class="btn-sm vp-close">✕</button>
            </div>
            <div class="vault-picker-grid"></div>
          </div>
        `;
        const epSel = vaultSlot.querySelector('.vp-ep');
        const srch = vaultSlot.querySelector('.vp-search');
        epSel.addEventListener('change', () => renderPickerItems(epSel.value, srch.value));
        srch.addEventListener('input', () => renderPickerItems(epSel.value, srch.value));
        vaultSlot.querySelector('.vp-close').addEventListener('click', () => { vaultSlot.innerHTML = ''; });
        renderPickerItems('', '');
      });
      card.querySelector('.btn-gen-shot')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        const model = $('remix-flow-model')?.value || 'Omni 1.2 Flash';
        try {
          const { jobId } = await api('/api/fb-downloader/remixes/generate-shot', {
            method: 'POST',
            body: JSON.stringify({
              remixId: remix.id,
              shotId,
              prompt: ta.value,
              model,
              force: savedSet.has(`${shotId}.mp4`),
            }),
          });
          const res = await pollJob(jobId, `Generating ${shotId} in Google Flow`);
          state.remixes = res.remixes || state.remixes;
          state.selectedRemixId = res.remix?.id || remix.id;
          renderAll();
        } catch (err) {
          showLog(`✕ Flow error on ${shotId}: ${err.message}`, err.message, 'err');
        } finally {
          btn.disabled = false;
        }
      });
    });
  }

  function populatePasteVideos() {
    const sel = $('paste-source-video-select');
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = `<option value="">(None — save JSON without audio extraction)</option>` +
      (state.videos || []).map(v => `<option value="${esc(v.name)}">${esc(v.name)}</option>`).join('');
    if (prev && state.videos.some(v => v.name === prev)) sel.value = prev;
    else if (state.videos.length) sel.value = state.videos[0].name;
  }

  function renderAll() {
    renderSidebar();
    renderStyleDropdown();
    renderBlueprintTab();
    renderRemixOutput();
    populatePasteVideos();
  }

  async function refreshClipVault() {
    try {
      const v = await api('/api/fb-downloader/clip-vault');
      state.clipVault = v.clips || [];
    } catch {}
  }

  async function refreshAll() {
    try {
      const [data, vault] = await Promise.all([
        api('/api/fb-downloader/status'),
        api('/api/fb-downloader/clip-vault').catch(() => ({ clips: [] })),
      ]);
      state.styles = data.styles || [];
      state.remixes = data.remixes || [];
      state.videos = data.videos || [];
      state.clipVault = vault.clips || [];
      renderAll();
    } catch (err) {
      showLog(`✕ Could not load studio data: ${err.message}`, err.message, 'err');
    }
  }

  // Event listeners
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  $('btn-refresh-studio')?.addEventListener('click', refreshAll);

  $('side-styles-list')?.addEventListener('click', (e) => {
    const item = e.target.closest('[data-pick-style]');
    if (!item) return;
    state.selectedStyleId = item.dataset.pickStyle;
    renderAll();
  });

  $('side-remixes-list')?.addEventListener('click', (e) => {
    const item = e.target.closest('[data-pick-remix]');
    if (!item) return;
    state.selectedRemixId = item.dataset.pickRemix;
    switchTab('remix');
    renderAll();
  });

  $('btn-new-remix-episode')?.addEventListener('click', () => {
    switchTab('remix');
    $('remix-topic-input')?.focus();
    $('remix-topic-input')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  $('remix-style-select')?.addEventListener('change', (e) => {
    state.selectedStyleId = e.target.value;
    renderAll();
  });

  $('btn-generate-remix')?.addEventListener('click', async (e) => {
    const styleId = $('remix-style-select')?.value || state.selectedStyleId;
    const topic = ($('remix-topic-input')?.value || '').trim();
    if (!styleId) return alert('Select a saved Video Style first.');
    if (!topic) { $('remix-topic-input')?.focus(); return alert('Enter a topic for your new episode.'); }
    const btn = e.currentTarget;
    btn.disabled = true;
    const targetEngine = $('remix-engine-select')?.value || 'auto';
    showLog(`⏳ Generating exact-style production plan (${targetEngine}) for "${topic}" (90s timeout)...`, ['Sending Style Blueprint + new topic to Gemini Browser...']);
    try {
      const { jobId } = await api('/api/fb-downloader/styles/remix', {
        method: 'POST',
        body: JSON.stringify({
          styleId,
          topic,
          targetEngine,
          aspectRatio: $('remix-aspect-select')?.value || '',
          language: $('remix-lang-select')?.value || 'English',
          reuseOriginalAudio: $('remix-reuse-audio')?.checked !== false,
          extraNotes: ($('remix-extra-notes')?.value || '').trim(),
        }),
      });
      const res = await pollJob(jobId, `Style Remix (${topic})`);
      state.remixes = res.remixes || state.remixes;
      if (res.remix?.id) state.selectedRemixId = res.remix.id;
      renderAll();
    } catch (err) {
      showLog(`✕ Remix timed out or failed: ${err.message}`, `${err.message}\n\nTip: If Gemini finished in Chrome, click 👁️ Relook Gemini or 📥 Paste JSON!`, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  $('btn-relook-remix')?.addEventListener('click', async () => {
    showLog('⏳ Reading latest response from open Gemini Browser tab...', ['Checking open Gemini tab...']);
    try {
      const { jobId } = await api('/api/fb-downloader/styles/relook', {
        method: 'POST',
        body: JSON.stringify({
          styleId: $('remix-style-select')?.value || state.selectedStyleId,
          topic: ($('remix-topic-input')?.value || '').trim(),
          aspectRatio: $('remix-aspect-select')?.value || '',
          reuseOriginalAudio: $('remix-reuse-audio')?.checked !== false,
        }),
      });
      const res = await pollJob(jobId, 'Relook Gemini');
      state.styles = res.styles || state.styles;
      state.remixes = res.remixes || state.remixes;
      if (res.kind === 'remix' && res.remix) {
        state.selectedRemixId = res.remix.id;
        switchTab('remix');
      } else if (res.style) {
        state.selectedStyleId = res.style.id;
        switchTab('blueprint');
      }
      renderAll();
    } catch (err) {
      showLog(`✕ Relook failed: ${err.message}`, err.message, 'err');
    }
  });

  $('btn-open-paste-remix')?.addEventListener('click', () => {
    switchTab('paste');
    $('paste-gemini-json')?.focus();
  });

  $('btn-paste-clipboard-json')?.addEventListener('click', async () => {
    try {
      const txt = await navigator.clipboard.readText();
      if (txt && $('paste-gemini-json')) {
        $('paste-gemini-json').value = txt;
        $('paste-gemini-json').focus();
      }
    } catch { $('paste-gemini-json')?.focus(); }
  });

  $('btn-import-pasted-json')?.addEventListener('click', async (e) => {
    const rawJson = ($('paste-gemini-json')?.value || '').trim();
    if (!rawJson) return alert('Paste Gemini\'s JSON response first.');
    const btn = e.currentTarget;
    btn.disabled = true;
    showLog('⏳ Importing pasted Gemini JSON...', ['Parsing JSON...']);
    try {
      const res = await api('/api/fb-downloader/styles', {
        method: 'POST',
        body: JSON.stringify({
          rawJson,
          sourceVideoName: $('paste-source-video-select')?.value || '',
          styleId: $('remix-style-select')?.value || state.selectedStyleId,
          topic: ($('remix-topic-input')?.value || '').trim(),
        }),
      });
      state.styles = res.styles || state.styles;
      state.remixes = res.remixes || state.remixes;
      if (res.kind === 'remix' && res.remix) {
        state.selectedRemixId = res.remix.id;
        switchTab('remix');
        showLog(`✓ Imported Remix "${res.remix.remixTitle}" (${res.remix.shots?.length || 0} shots)!`, ['Saved to Remix Episodes ✓'], 'ok');
      } else if (res.style) {
        state.selectedStyleId = res.style.id;
        switchTab('blueprint');
        showLog(`✓ Imported Style "${res.style.styleName}" (${res.style.beats?.length || 0} shots)!`, ['Saved to Style Library ✓'], 'ok');
      }
      $('paste-gemini-json').value = '';
      renderAll();
    } catch (err) {
      showLog(`✕ Import failed: ${err.message}`, err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  switchTab(state.activeTab);
  refreshAll();
})();
