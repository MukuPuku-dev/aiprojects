(() => {
  const $ = (id) => document.getElementById(id);

  const state = {
    episodes: [],
    current: null,
    dirty: false,
    playing: false,
    currentTime: 0,
    totalDuration: 0,
    scenes: [],
    renderPollTimer: null,
    playerReady: false,
  };

  function setStatus(elId, text, tone = '') {
    const el = $(elId);
    if (!el) return;
    el.textContent = text;
    el.style.color = tone === 'err' ? '#ff8a8a' : (tone === 'ok' ? '#5be097' : '#ead7b7');
  }

  function postToPlayer(msg) {
    const iframe = $('vrPlayerFrame');
    if (iframe && iframe.contentWindow) {
      iframe.contentWindow.postMessage(msg, '*');
    }
  }

  function buildFacebookCaption(ep) {
    if (!ep) return '';
    const isEn = String(ep.lang || 'ne').toLowerCase().startsWith('en');
    const clean = (s) => String(s || '').replace(/==/g, '').replace(/^[•·]\s*/, '').replace(/\s+/g, ' ').trim();
    const hook1 = clean(ep.hook?.cards?.[0]?.text || ep.title || '');
    const hook2 = clean(ep.hook?.cards?.[1]?.text || '');
    const qCount = (ep.questions || []).length || 10;
    const series = clean(ep.seriesTag || ep.title || '');
    const topics = (ep.questions || []).map(q => clean(q.subtopic)).filter(Boolean).slice(0, 5);
    const topicLine = topics.length ? (isEn ? `📌 Topics: ${topics.join(' • ')}` : `📌 विषयहरू: ${topics.join(' • ')}`) : '';

    if (isEn) {
      return [
        `🔥 ${hook1}`,
        hook2 ? `${hook2}` : '',
        '',
        `🎯 ${series} — ${qCount} Rapid-Fire Questions!`,
        topicLine,
        '',
        `👇 How many out of ${qCount} did you get right? Drop your score in the comments!`,
        `👉 Follow ${ep.brandName || 'General Knowledge'} for daily brain challenges.`,
        '',
        '#GeneralKnowledge #QuizTime #Trivia #BrainTeaser #DidYouKnow #WorldFacts #Reels #FacebookReels',
      ].filter((v, i, arr) => v !== '' || (i > 0 && arr[i - 1] !== '')).join('\n');
    }

    return [
      `🔥 ${hook1}`,
      hook2 ? `${hook2}` : '',
      '',
      `🎯 ${series} — ${qCount} महत्त्वपूर्ण लोकसेवा प्रश्न!`,
      topicLine,
      '',
      `👇 ${qCount} मध्ये कति सही भयो? आफ्नो स्कोर कमेन्टमा लेख्नुहोला!`,
      `👉 दैनिक लोकसेवा अभ्यासका लागि ${ep.brandName || 'General Knowledge'} पेज फलो गर्नुहोस्।`,
      '',
      '#Loksewa #LoksewaNepal #LoksewaPreparation #NepalGK #Kharidar #Nasu #Adhikrit #GeneralKnowledge #FacebookReels',
    ].filter((v, i, arr) => v !== '' || (i > 0 && arr[i - 1] !== '')).join('\n');
  }

  function updateCaptionBox() {
    const el = $('vrFbCaption');
    if (el && state.current) {
      el.value = buildFacebookCaption(state.current);
    }
  }

  function syncPreview() {
    if (!state.current) return;
    postToPlayer({ type: 'LOAD_EPISODE', episode: state.current });
    updateCaptionBox();
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  const BUILTIN_FALLBACK_IDS = [
    'ep01_arthatantra_yojana_bhag2',
    'ep02_sambidhan_adalat_pradesh_bhag4',
    'ep03_sambidhan_bhag5_3min',
    'ep04_sambidhan_bhag3_sanghiya',
    'ep05_nepal_bhugol_himal_nadi',
    'ep06_nepal_itihas_shasan',
    'ep07_maulik_hak_bhag3',
    'ep08_vigyan_pravidhi_swasthya',
    'en01_world_geography_traps',
    'en02_science_body_myths',
    'en03_world_history_inventions',
    'en04_english_grammar_traps',
    'ep13_nepal_prashasan_sansad_janaganana',
  ];

  function getVisibleEpisodes() {
    const aud = $('vrAudienceFilter')?.value || 'all';
    const st = $('vrStatusFilter')?.value || 'todo';
    const q = ($('vrSearch')?.value || '').trim().toLowerCase();
    return state.episodes.filter(ep => {
      if (aud !== 'all' && (ep.lang || 'ne') !== aud) return false;
      const made = ep.status === 'made';
      if (st === 'todo' && made) return false;
      if (st === 'made' && !made) return false;
      if (q && !`${ep.title} ${ep.seriesTag} ${ep.id}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function updateMadeButton() {
    const btn = $('btnVrToggleMade');
    if (!btn || !state.current) return;
    const made = state.current.status === 'made';
    btn.textContent = made ? '↩ Mark as To Make' : '✅ Mark as Made';
    btn.className = (made ? 'ghost' : 'primary') + ' sm';
  }

  async function toggleMade() {
    if (!state.current) return;
    const next = state.current.status === 'made' ? 'draft' : 'made';
    try {
      const res = await fetch('/api/loksewa/viral-reels/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: state.current.id, status: next }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Status update failed');
      state.current.status = data.episode.status;
      state.current.madeAt = data.episode.madeAt;
      state.episodes = data.episodes || state.episodes;
      renderEpisodeList();
      updateMadeButton();
      setStatus('vrExportStatus', next === 'made' ? `✅ Marked as Made (${data.episode.madeAt}). Hidden from "To Make" list.` : '↩ Moved back to "To Make".', 'ok');
    } catch (err) {
      setStatus('vrExportStatus', `⚠️ ${err.message} (restart server if this is new)`, 'err');
    }
  }

  async function refreshEpisodes(selectId = null) {
    try {
      const res = await fetch('/api/loksewa/viral-reels/episodes');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Failed to list episodes');
      state.episodes = data.episodes || [];
    } catch (err) {
      // Static fallback if server hasn't been restarted yet
      const loaded = [];
      for (const id of BUILTIN_FALLBACK_IDS) {
        try {
          const r = await fetch(`viral-reels/episodes/${id}.json`);
          if (!r.ok) continue;
          const d = await r.json();
          loaded.push({
            id: d.id || id,
            lang: String(d.lang || 'ne').toLowerCase().startsWith('en') ? 'en' : 'ne',
            episode: Number(d.episode) || 0,
            title: d.title || id,
            seriesTag: d.seriesTag || '',
            theme: d.theme || 'himalayan-indigo',
            questionCount: Array.isArray(d.questions) ? d.questions.length : 0,
            hasPivot: Boolean(d.pivot && d.pivot.afterQuestion),
            status: d.status === 'made' ? 'made' : 'draft',
            madeAt: d.madeAt || '',
          });
        } catch (_) {}
      }
      state.episodes = loaded;
      if (!loaded.length) {
        setStatus('vrGenStatus', `⚠️ Could not load episodes (${err.message}). Restart Story Studio server.`, 'err');
      }
    }
    renderEpisodeList();
    const visible = getVisibleEpisodes();
    const targetId = selectId || state.current?.id || visible[0]?.id || state.episodes[0]?.id;
    if (targetId) {
      await loadEpisodeById(targetId);
    }
  }

  function renderEpisodeList() {
    const wrap = $('vrEpisodeList');
    if (!wrap) return;
    const filtered = getVisibleEpisodes();
    const nMade = state.episodes.filter(e => e.status === 'made').length;
    const counts = $('vrEpisodeCounts');
    if (counts) counts.textContent = `🕒 ${state.episodes.length - nMade} to make · ✅ ${nMade} made · showing ${filtered.length}`;
    if (!filtered.length) {
      wrap.innerHTML = '<div style="color:var(--mut);font-size:12.5px;">Nothing here with these filters. Change status to "All Status" or generate a new episode.</div>';
      return;
    }
    wrap.innerHTML = filtered.map(ep => {
      const active = state.current && state.current.id === ep.id;
      const isEn = ep.lang === 'en';
      const badge = isEn ? '🌍 Global EN' : (ep.hasPivot ? '🇳🇵 Hybrid' : '🇳🇵 Practice');
      const themeDot = {
        'royal-cobalt': '#1d4ed8',
        'himalayan-indigo': '#1d4ed8',
        'emerald-ivory': '#0f4c3a',
        'editorial-sage': '#0f4c3a',
        'midnight-indigo': '#38bdf8',
        'midnight-amber': '#38bdf8',
        'royal-plum': '#7c3aed',
        'sunset-terracotta': '#c2410c',
        'graphite-mono': '#2563eb',
        'classic-paper': '#2563eb',
      }[ep.theme] || '#1d4ed8';
      return `
        <button type="button" class="set-tab ${active ? 'active' : ''}" data-vr-ep="${ep.id}" style="position:relative;">
          <div class="set-tab-top">
            <span class="lang-tag ${isEn ? 'en' : (ep.hasPivot ? 'custom' : 'ne')}">${badge}</span>
            ${ep.status === 'made' ? '<span class="pill ready" style="padding:1px 7px;font-size:10.5px;">✅ Made</span>' : ''}
            <span style="display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--mut);">
              <span style="width:9px;height:9px;border-radius:50%;background:${themeDot};display:inline-block;"></span>
              ${ep.questionCount} Qs
            </span>
          </div>
          <strong>${escapeHtml(ep.title)}</strong>
          <small>${escapeHtml(ep.seriesTag || ep.id)}${ep.hasLocalMp4 ? ' · 🎬 MP4' : ''}${ep.hasNotebook ? ' · 📓 Colab' : ''}</small>
        </button>
      `;
    }).join('');
    wrap.querySelectorAll('[data-vr-ep]').forEach(btn => {
      btn.addEventListener('click', () => loadEpisodeById(btn.dataset.vrEp));
    });
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function loadEpisodeById(id) {
    try {
      let ep = null;
      try {
        const res = await fetch(`/api/loksewa/viral-reels/episode?id=${encodeURIComponent(id)}`);
        if (res.ok) {
          const data = await res.json();
          if (data.ok && data.episode) ep = data.episode;
        }
      } catch (_) {}
      if (!ep) {
        const r2 = await fetch(`viral-reels/episodes/${encodeURIComponent(id)}.json`);
        if (!r2.ok) throw new Error('Episode not found');
        ep = await r2.json();
      }
      state.current = ep;
      state.dirty = false;
      renderEpisodeList();
      populateSettingsForm();
      renderEditor();
      syncPreview();
      updateMadeButton();
      const meta = state.episodes.find(e => e.id === id);
      updateLocalVideoBox(meta?.localMp4Url || '');
    } catch (err) {
      setStatus('vrExportStatus', `⚠️ ${err.message}`, 'err');
    }
  }

  function populateSettingsForm() {
    const ep = state.current;
    if (!ep) return;
    $('vrEpTitle').value = ep.title || '';
    $('vrBrandName').value = ep.brandName || 'General Knowledge';
    $('vrSeriesTag').value = ep.seriesTag || '';
    const legacyMap = { 'himalayan-indigo': 'royal-cobalt', 'editorial-sage': 'emerald-ivory', 'midnight-amber': 'midnight-indigo', 'classic-paper': 'graphite-mono' };
    $('vrTheme').value = legacyMap[ep.theme] || ep.theme || 'royal-cobalt';
    $('vrProgressStyle').value = ep.progressStyle || 'counter';
    $('vrCtaAction').value = ep.ctaAction || 'फलो';
    $('vrVoice').value = ep.voice || 'Kore';
    $('vrSpeed').value = String(ep.playbackSpeed || 1.04);
    $('vrThinkSec').value = String(ep.thinkingSeconds || 2.4);
  }

  function readSettingsForm() {
    if (!state.current) return;
    state.current.title = $('vrEpTitle').value.trim() || state.current.id;
    state.current.brandName = $('vrBrandName').value.trim() || 'General Knowledge';
    state.current.seriesTag = $('vrSeriesTag').value.trim() || state.current.title;
    state.current.theme = $('vrTheme').value;
    state.current.progressStyle = $('vrProgressStyle').value;
    state.current.ctaAction = $('vrCtaAction').value;
    state.current.voice = $('vrVoice').value;
    state.current.playbackSpeed = Number($('vrSpeed').value) || 1.04;
    state.current.thinkingSeconds = Number($('vrThinkSec').value) || 2.4;
    if (state.current.hook) {
      state.current.hook.pill = `${state.current.brandName} · ${state.current.seriesTag}`;
    }
    state.dirty = true;
    syncPreview();
  }

  function renderEditor() {
    const ep = state.current;
    if (!ep) return;

    // 1. Hook Editor
    const hookWrap = $('vrHookEditor');
    if (hookWrap) {
      const cards = ep.hook?.cards || [];
      hookWrap.innerHTML = cards.map((c, idx) => `
        <div style="display:flex;flex-direction:column;gap:4px;background:#131319;border:1px solid var(--line);border-radius:10px;padding:10px;">
          <div class="row between">
            <span style="font-size:11.5px;font-weight:800;color:var(--gold);">Hook Card ${idx + 1} (${c.role || 'card'})</span>
            <span style="font-size:11px;color:var(--mut);">Use ==text== to highlight</span>
          </div>
          <textarea rows="2" data-vr-hook-text="${idx}" style="width:100%;font-size:13px;">${escapeHtml(c.text)}</textarea>
        </div>
      `).join('');
      hookWrap.querySelectorAll('[data-vr-hook-text]').forEach(ta => {
        ta.addEventListener('input', () => {
          const i = Number(ta.dataset.vrHookText);
          ep.hook.cards[i].text = ta.value;
          ep.hook.cards[i].narration = ta.value.replace(/==/g, '').replace(/^[•·]\s*/, '').trim();
          state.dirty = true;
          syncPreview();
        });
      });
    }

    // 2. Pivot Toggle & Editor
    const pivotEnable = $('vrPivotEnable');
    const pivotBox = $('vrPivotFields');
    if (pivotEnable && pivotBox) {
      const hasPivot = Boolean(ep.pivot && ep.pivot.afterQuestion);
      pivotEnable.checked = hasPivot;
      pivotBox.style.display = hasPivot ? 'grid' : 'none';
      if (hasPivot) {
        $('vrPivotAfter').value = String(ep.pivot.afterQuestion || 5);
        $('vrPivotPill').value = ep.pivot.pill || 'लोकसेवामा सोधिएका प्रश्न';
      }
    }

    // 3. Questions Editor
    const qWrap = $('vrQuestionsEditor');
    if (qWrap) {
      const keys = ['क', 'ख', 'ग', 'घ'];
      qWrap.innerHTML = (ep.questions || []).map((q, qi) => `
        <div style="background:#131319;border:1px solid var(--line);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:9px;">
          <div class="row between">
            <div class="row" style="gap:8px;">
              <span class="q-num">Q${qi + 1}</span>
              <input type="text" data-vr-q-sub="${qi}" value="${escapeHtml(q.subtopic || '')}" placeholder="Subtopic (e.g. पञ्चवर्षीय योजना)" style="width:190px;padding:4px 8px;font-size:12.5px;">
              <input type="text" data-vr-q-exam="${qi}" value="${escapeHtml(q.examTag || '')}" placeholder="📌 Past Exam Tag (optional)" style="width:230px;padding:4px 8px;font-size:12.5px;border-color:${q.examTag ? '#e8b931' : 'var(--line)'};">
            </div>
            <div class="row" style="gap:6px;">
              <button type="button" class="ghost sm" data-vr-q-jump="${qi}">▶ Preview Q${qi + 1}</button>
              <button type="button" class="danger sm" data-vr-q-del="${qi}">✕</button>
            </div>
          </div>
          <textarea rows="2" data-vr-q-text="${qi}" placeholder="Question text (use ==phrase== to underline & highlight)" style="width:100%;font-size:13.5px;font-weight:600;">${escapeHtml(q.question || '')}</textarea>
          <div class="opts-grid">
            ${(q.options || ['', '', '', '']).map((opt, oi) => `
              <div class="opt-item ${q.correctIndex === oi ? 'correct' : ''}">
                <button type="button" class="opt-letter" data-vr-q-correct="${qi}:${oi}" title="Click to mark correct answer">${keys[oi] || oi + 1}</button>
                <input type="text" data-vr-q-opt="${qi}:${oi}" value="${escapeHtml(opt)}">
              </div>
            `).join('')}
          </div>
          <label class="field">
            💡 याद राख्नुहोस् (Remember Fact Card — 1 line per bullet, use ==text== to highlight)
            <textarea rows="2" data-vr-q-rem="${qi}" style="font-size:12.5px;">${escapeHtml((q.remember || []).join('\n'))}</textarea>
          </label>
        </div>
      `).join('');

      qWrap.querySelectorAll('[data-vr-q-sub]').forEach(inp => {
        inp.addEventListener('input', () => {
          ep.questions[Number(inp.dataset.vrQSub)].subtopic = inp.value;
          state.dirty = true;
          syncPreview();
        });
      });
      qWrap.querySelectorAll('[data-vr-q-exam]').forEach(inp => {
        inp.addEventListener('input', () => {
          ep.questions[Number(inp.dataset.vrQExam)].examTag = inp.value;
          state.dirty = true;
          syncPreview();
        });
      });
      qWrap.querySelectorAll('[data-vr-q-text]').forEach(ta => {
        ta.addEventListener('input', () => {
          ep.questions[Number(ta.dataset.vrQText)].question = ta.value;
          state.dirty = true;
          syncPreview();
        });
      });
      qWrap.querySelectorAll('[data-vr-q-opt]').forEach(inp => {
        inp.addEventListener('input', () => {
          const [qi, oi] = inp.dataset.vrQOpt.split(':').map(Number);
          ep.questions[qi].options[oi] = inp.value;
          if (ep.questions[qi].correctIndex === oi) {
            ep.questions[qi].answerDisplay = inp.value;
          }
          state.dirty = true;
          syncPreview();
        });
      });
      qWrap.querySelectorAll('[data-vr-q-correct]').forEach(btn => {
        btn.addEventListener('click', () => {
          const [qi, oi] = btn.dataset.vrQCorrect.split(':').map(Number);
          ep.questions[qi].correctIndex = oi;
          ep.questions[qi].answerDisplay = ep.questions[qi].options[oi] || '';
          state.dirty = true;
          renderEditor();
          syncPreview();
        });
      });
      qWrap.querySelectorAll('[data-vr-q-rem]').forEach(ta => {
        ta.addEventListener('input', () => {
          const qi = Number(ta.dataset.vrQRem);
          ep.questions[qi].remember = ta.value.split('\n').map(s => s.trim()).filter(Boolean);
          state.dirty = true;
          syncPreview();
        });
      });
      qWrap.querySelectorAll('[data-vr-q-jump]').forEach(btn => {
        btn.addEventListener('click', () => {
          const qi = Number(btn.dataset.vrQJump);
          const idx = state.scenes.findIndex(s => s.type === 'question' && s.index === qi);
          if (idx >= 0) postToPlayer({ type: 'JUMP_SCENE', sceneIdx: idx });
        });
      });
      qWrap.querySelectorAll('[data-vr-q-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          const qi = Number(btn.dataset.vrQDel);
          if (ep.questions.length <= 1) return;
          ep.questions.splice(qi, 1);
          ep.questions.forEach((x, i) => { x.num = i + 1; });
          state.dirty = true;
          renderEditor();
          syncPreview();
        });
      });
    }
  }

  function renderSceneJumpPills() {
    const bar = $('vrScenePills');
    if (!bar) return;
    bar.innerHTML = state.scenes.map((sc, idx) => {
      const label = sc.type === 'hook' ? '🎣 Hook'
        : sc.type === 'pivot' ? '📌 Pivot'
        : sc.type === 'outro' ? '🏁 Outro'
        : `Q${sc.index + 1}`;
      return `<button type="button" class="ghost sm" data-vr-jump="${idx}" style="padding:3px 8px;font-size:11.5px;">${label}</button>`;
    }).join('');
    bar.querySelectorAll('[data-vr-jump]').forEach(btn => {
      btn.addEventListener('click', () => {
        postToPlayer({ type: 'JUMP_SCENE', sceneIdx: Number(btn.dataset.vrJump) });
      });
    });
  }

  async function saveCurrentEpisode(silent = false) {
    if (!state.current) return null;
    readSettingsForm();
    if (!silent) setStatus('vrExportStatus', '💾 Saving episode...');
    const res = await fetch('/api/loksewa/viral-reels/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ episode: state.current }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Save failed');
    state.current = data.episode;
    state.episodes = data.episodes || state.episodes;
    state.dirty = false;
    renderEpisodeList();
    if (!silent) setStatus('vrExportStatus', `✅ Saved episodes/${data.id}.json`, 'ok');
    return data;
  }

  async function generateEpisodeWithAi() {
    const topic = $('vrAiTopic').value.trim();
    const customQuestionsText = $('vrAiRawQuestions').value.trim();
    if (!topic && !customQuestionsText) {
      setStatus('vrGenStatus', '⚠️ Enter a topic OR paste a list of questions first.', 'err');
      return;
    }
    const provider = $('vrAiProvider').value;
    const lang = $('vrAiLang')?.value || 'ne';
    const count = Number($('vrAiCount').value) || 10;
    const formatMode = $('vrAiFormat').value;
    const hookStyle = $('vrAiHookStyle').value;
    const seriesTag = $('vrAiSeriesTag').value.trim() || topic || (lang === 'en' ? 'Brain Test · Part 1' : 'लोकसेवा अभ्यास');
    const theme = $('vrTheme')?.value || 'royal-cobalt';
    const brandName = $('vrBrandName')?.value?.trim() || 'General Knowledge';

    const btn = $('btnVrGenerateAi');
    btn.disabled = true;
    const provLabel = provider === 'claude' ? 'Claude Browser' : (provider === 'gemini-browser' ? 'Gemini Browser' : 'Gemini API');
    setStatus('vrGenStatus', `✨ Generating Viral Quiz Reel with ${provLabel} (exact hook + ${count} MCQs + याद राख्नुहोस्)...`);

    try {
      const res = await fetch('/api/loksewa/viral-reels/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          lang,
          topic,
          seriesTag,
          brandName,
          count,
          formatMode,
          hookStyle,
          customQuestionsText,
          theme,
        }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Generation failed');
      state.episodes = data.episodes || state.episodes;
      state.current = data.episode;
      renderEpisodeList();
      populateSettingsForm();
      renderEditor();
      syncPreview();
      setStatus('vrGenStatus', `✅ Generated & saved "${data.episode.title}" via ${provLabel}!`, 'ok');
    } catch (err) {
      setStatus('vrGenStatus', `⚠️ ${err.message}`, 'err');
    } finally {
      btn.disabled = false;
    }
  }

  async function openInColab() {
    if (!state.current) return;
    const btn = $('btnVrOpenColab');
    btn.disabled = true;
    setStatus('vrExportStatus', '⏳ Saving episode, generating 60fps GPU Colab notebook & pushing to GitHub...');
    try {
      await saveCurrentEpisode(true);
      const res = await fetch('/api/loksewa/viral-reels/create-colab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ episode: state.current, pushToGithub: true }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Colab creation failed');
      if (data.colabUrl) window.open(data.colabUrl, '_blank', 'noopener');
      setStatus('vrExportStatus', `✅ Colab notebook ready (${data.notebookRel}). ${data.pushNote || ''} Opened Google Colab!`, 'ok');
      refreshEpisodes(state.current.id);
    } catch (err) {
      setStatus('vrExportStatus', `⚠️ Colab failed: ${err.message}`, 'err');
    } finally {
      btn.disabled = false;
    }
  }

  function updateLocalVideoBox(mp4Url) {
    const box = $('vrLocalVideoBox');
    const vid = $('vrLocalVideo');
    const dl = $('vrLocalDownload');
    if (!box || !vid || !dl) return;
    if (mp4Url) {
      box.style.display = 'block';
      vid.src = mp4Url;
      dl.href = mp4Url;
    } else {
      box.style.display = 'none';
      vid.removeAttribute('src');
    }
  }

  async function renderLocalMp4() {
    if (!state.current) return;
    const btn = $('btnVrRenderLocal');
    btn.disabled = true;
    const fps = Number($('vrLocalFps')?.value) === 60 ? 60 : 30;
    setStatus('vrExportStatus', `🎬 Starting local ${fps}fps MP4 render (TTS + SFX + Playwright 1080×1920)...`);
    const logEl = $('vrRenderLog');
    if (logEl) { logEl.style.display = 'block'; logEl.textContent = 'Launching render_viral_reel.py...'; }

    try {
      await saveCurrentEpisode(true);
      const res = await fetch('/api/loksewa/viral-reels/render-local', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ episode: state.current, fps }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Render failed to start');

      clearInterval(state.renderPollTimer);
      state.renderPollTimer = setInterval(async () => {
        try {
          const jr = await fetch(`/api/loksewa/viral-reels/render-job/${encodeURIComponent(data.jobId)}`);
          const jd = await jr.json();
          if (logEl && Array.isArray(jd.logs)) {
            logEl.textContent = jd.logs.join('\n') || 'Rendering...';
            logEl.scrollTop = logEl.scrollHeight;
          }
          if (jd.status === 'done') {
            clearInterval(state.renderPollTimer);
            btn.disabled = false;
            setStatus('vrExportStatus', `✅ Local MP4 ready (${jd.elapsedSec}s)!`, 'ok');
            updateLocalVideoBox(jd.mp4Url);
            refreshEpisodes(state.current.id);
          } else if (jd.status === 'error') {
            clearInterval(state.renderPollTimer);
            btn.disabled = false;
            setStatus('vrExportStatus', `⚠️ Render failed: ${jd.error}`, 'err');
          } else {
            setStatus('vrExportStatus', `🎬 Rendering locally... (${jd.elapsedSec}s elapsed)`);
          }
        } catch (err) {
          clearInterval(state.renderPollTimer);
          btn.disabled = false;
          setStatus('vrExportStatus', `⚠️ Poll error: ${err.message}`, 'err');
        }
      }, 2000);
    } catch (err) {
      btn.disabled = false;
      setStatus('vrExportStatus', `⚠️ ${err.message}`, 'err');
    }
  }

  function bindEvents() {
    window.addEventListener('message', (ev) => {
      const msg = ev.data;
      if (!msg || msg.source !== 'viral-reel-player') return;
      state.currentTime = msg.currentTime || 0;
      state.totalDuration = msg.totalDuration || 0;
      state.playing = Boolean(msg.playing);
      if (Array.isArray(msg.scenes) && msg.scenes.length) {
        const sig = msg.scenes.map(s => s.type).join(',');
        if (sig !== state.scenes.map(s => s.type).join(',')) {
          state.scenes = msg.scenes;
          renderSceneJumpPills();
        }
      }
      const scrub = $('vrScrub');
      if (scrub && state.totalDuration > 0) {
        scrub.max = String(state.totalDuration.toFixed(2));
        scrub.value = String(state.currentTime.toFixed(2));
      }
      const tm = $('vrTimeLabel');
      if (tm) tm.textContent = `${fmtTime(state.currentTime)} / ${fmtTime(state.totalDuration)}`;
      const pbtn = $('btnVrPlayPause');
      if (pbtn) pbtn.textContent = state.playing ? '⏸ Pause' : '▶ Play';
    });

    $('vrPlayerFrame')?.addEventListener('load', () => {
      state.playerReady = true;
      syncPreview();
    });

    $('btnVrPlayPause')?.addEventListener('click', () => {
      postToPlayer({ type: state.playing ? 'PAUSE' : 'PLAY' });
    });
    $('vrScrub')?.addEventListener('input', (e) => {
      postToPlayer({ type: 'SEEK', time: Number(e.target.value) });
    });

    ['vrEpTitle', 'vrBrandName', 'vrSeriesTag', 'vrTheme', 'vrProgressStyle', 'vrCtaAction', 'vrVoice', 'vrSpeed', 'vrThinkSec'].forEach(id => {
      $(id)?.addEventListener('input', readSettingsForm);
      $(id)?.addEventListener('change', readSettingsForm);
    });

    $('vrPivotEnable')?.addEventListener('change', () => {
      if (!state.current) return;
      if ($('vrPivotEnable').checked) {
        const afterQ = Number($('vrPivotAfter').value) || 5;
        state.current.pivot = {
          afterQuestion: afterQ,
          pill: $('vrPivotPill').value.trim() || `लोकसेवामा सोधिएका प्रश्न · ${afterQ + 1} – ${state.current.questions.length}`,
          cards: [
            { text: 'अभ्यास सकियो।', narration: 'अभ्यास सकियो।' },
            { text: 'अब पालो लोकसेवाले ==परीक्षा हलमा== सोधेका प्रश्नहरूको।', narration: 'अब पालो लोकसेवाले परीक्षा हलमा सोधेका प्रश्नहरूको।' },
            { text: 'स्क्रिनमा ==तह र साल== हेर्नुहोस् है।', narration: 'स्क्रिनमा तह र साल हेर्नुहोस् है।', badge: '📌 तह · साल' },
          ],
        };
      } else {
        state.current.pivot = null;
      }
      state.dirty = true;
      renderEditor();
      syncPreview();
    });
    $('vrPivotAfter')?.addEventListener('change', () => {
      if (state.current?.pivot) {
        state.current.pivot.afterQuestion = Number($('vrPivotAfter').value) || 5;
        state.dirty = true;
        syncPreview();
      }
    });
    $('vrPivotPill')?.addEventListener('input', () => {
      if (state.current?.pivot) {
        state.current.pivot.pill = $('vrPivotPill').value;
        state.dirty = true;
        syncPreview();
      }
    });

    $('btnVrAddQuestion')?.addEventListener('click', () => {
      if (!state.current) return;
      const n = state.current.questions.length + 1;
      state.current.questions.push({
        num: n,
        subtopic: 'नयाँ विषय',
        examTag: '',
        question: 'नयाँ प्रश्न ==मुख्य शब्द== सहित?',
        options: ['विकल्प १', 'विकल्प २', 'विकल्प ३', 'विकल्प ४'],
        correctIndex: 0,
        answerDisplay: 'विकल्प १',
        remember: ['==महत्त्वपूर्ण तथ्य== यहाँ लेख्नुहोस्।'],
      });
      state.dirty = true;
      renderEditor();
      syncPreview();
    });

    $('btnVrNewEpisode')?.addEventListener('click', async () => {
      const nextNum = state.episodes.reduce((mx, e) => Math.max(mx, Number(e.episode) || 0), 0) + 1;
      const id = `ep${String(nextNum).padStart(2, '0')}_custom_${Date.now().toString().slice(-4)}`;
      state.current = {
        id,
        episode: nextNum,
        title: `नयाँ लोकसेवा एपिसोड · भाग ${nextNum}`,
        brandName: $('vrBrandName')?.value?.trim() || 'लोकसेवा अभ्यास',
        seriesTag: `लोकसेवा अभ्यास · भाग ${nextNum}`,
        theme: 'himalayan-indigo',
        progressStyle: 'counter',
        voice: 'Kore',
        playbackSpeed: 1.04,
        thinkingSeconds: 2.4,
        ctaAction: 'फलो',
        hook: {
          pill: `लोकसेवा अभ्यास · भाग ${nextNum}`,
          cards: [
            { role: 'question', text: 'यो प्रश्नमा ==९०% परीक्षार्थी झुकिए== — तपाईंलाई थाहा छ?', narration: 'यो प्रश्नमा ९० प्रतिशत परीक्षार्थी झुकिए, तपाईंलाई थाहा छ?' },
            { role: 'context', text: '==शाखा अधिकृत र खरिदार== परीक्षामा बारम्बार सोधिने प्रश्न।', narration: 'शाखा अधिकृत र खरिदार परीक्षामा बारम्बार सोधिने प्रश्न।' },
            { role: 'promise', text: 'आज ==१० महत्त्वपूर्ण लोकसेवा प्रश्न== अभ्यास गरौँ।', narration: 'आज १० महत्त्वपूर्ण लोकसेवा प्रश्न अभ्यास गरौँ।' },
            { role: 'launch', text: 'ल, सुरु गरौँ।', narration: 'ल, सुरु गरौँ।' },
          ],
        },
        pivot: null,
        questions: [
          {
            num: 1,
            subtopic: 'सामान्य ज्ञान',
            examTag: '',
            question: 'नेपालको ==सबैभन्दा ठूलो ताल== कुन हो?',
            options: ['रारा ताल', 'फेवा ताल', 'फोक्सुन्डो ताल', 'तिलिचो ताल'],
            correctIndex: 0,
            answerDisplay: 'रारा ताल',
            remember: ['रारा ताल मुगु जिल्लामा पर्छ भने ==फोक्सुन्डो== नेपालको सबैभन्दा गहिरो ताल हो।'],
          },
        ],
        outro: {
          pill: `लोकसेवा अभ्यास · भाग ${nextNum}`,
          cards: [
            { role: 'score', text: 'तपाईंको ==कति सही भयो?==', narration: 'तपाईंको कति सही भयो?' },
            { role: 'comment', text: 'आफ्नो स्कोर ==कमेन्टमा== लेख्नुहोला।', narration: 'आफ्नो स्कोर कमेन्टमा लेख्नुहोला।' },
            { role: 'follow', text: 'अर्को भिडियोमा अझै महत्त्वपूर्ण लोकसेवा प्रश्न लिएर आउनेछौँ, पेज ==फलो== गर्नुहोस्।', narration: 'अर्को भिडियोमा अझै महत्त्वपूर्ण लोकसेवा प्रश्न लिएर आउनेछौँ, पेज फलो गर्नुहोस्।', showChannelPill: true },
            { role: 'thanks', text: 'धन्यवाद।', narration: 'धन्यवाद।' },
          ],
        },
      };
      await saveCurrentEpisode();
      populateSettingsForm();
      renderEditor();
      syncPreview();
    });

    $('btnVrDeleteEpisode')?.addEventListener('click', async () => {
      if (!state.current) return;
      if (!confirm(`Delete episode "${state.current.title}"?`)) return;
      const res = await fetch('/api/loksewa/viral-reels/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: state.current.id }),
      });
      const data = await res.json();
      if (data.ok) {
        state.current = null;
        refreshEpisodes();
      }
    });

    $('btnVrSave')?.addEventListener('click', () => saveCurrentEpisode(false));
    $('btnVrGenerateAi')?.addEventListener('click', generateEpisodeWithAi);
    $('btnVrOpenColab')?.addEventListener('click', openInColab);
    $('btnVrRenderLocal')?.addEventListener('click', renderLocalMp4);
    $('vrAudienceFilter')?.addEventListener('change', renderEpisodeList);
    $('vrStatusFilter')?.addEventListener('change', renderEpisodeList);
    $('vrSearch')?.addEventListener('input', renderEpisodeList);
    $('btnVrToggleMade')?.addEventListener('click', toggleMade);
    $('btnVrFactCheck')?.addEventListener('click', factCheckCurrentEpisode);
    $('btnVrCopyCaption')?.addEventListener('click', async () => {
      const txt = $('vrFbCaption')?.value || '';
      if (!txt) return;
      try {
        await navigator.clipboard.writeText(txt);
        const btn = $('btnVrCopyCaption');
        const old = btn.textContent;
        btn.textContent = '✅ Copied!';
        setTimeout(() => { btn.textContent = old; }, 1600);
      } catch (_) {
        $('vrFbCaption')?.select();
        document.execCommand('copy');
      }
    });
  }

  function applyFactCheckFix(item) {
    const ep = state.current;
    if (!ep || !item) return false;
    const qi = (ep.questions || []).findIndex((q, idx) => (Number(q.num) || idx + 1) === Number(item.num));
    if (qi < 0) return false;
    const q = ep.questions[qi];
    if (item.correctedQuestion) q.question = item.correctedQuestion;
    if (Array.isArray(item.correctedOptions) && item.correctedOptions.length === 4) {
      q.options = item.correctedOptions.slice();
    }
    if (Number.isInteger(item.correctedIndex) && item.correctedIndex >= 0 && item.correctedIndex < 4) {
      q.correctIndex = item.correctedIndex;
    }
    if (item.correctedAnswerDisplay) {
      q.answerDisplay = item.correctedAnswerDisplay;
    } else if (q.options && q.options[q.correctIndex]) {
      q.answerDisplay = q.options[q.correctIndex];
    }
    if (Array.isArray(item.correctedRemember) && item.correctedRemember.length) {
      q.remember = item.correctedRemember.slice();
    }
    state.dirty = true;
    return true;
  }

  function renderFactCheckReport(audit, providerLabel) {
    const box = $('vrFactCheckReport');
    if (!box) return;
    box.style.display = 'block';
    if (!audit.parsedOk) {
      box.innerHTML = `
        <div class="row between" style="margin-bottom:8px;">
          <strong style="color:var(--gold);">🛡️ Fact-Check Result (${escapeHtml(providerLabel)})</strong>
          <button type="button" class="ghost sm" id="btnVrCloseFc">✕ Close</button>
        </div>
        <pre style="white-space:pre-wrap;font-size:12px;color:#e2e8f0;max-height:280px;overflow:auto;margin:0;">${escapeHtml(audit.rawText || audit.summary)}</pre>
      `;
      $('btnVrCloseFc')?.addEventListener('click', () => { box.style.display = 'none'; });
      return;
    }

    const results = audit.results || [];
    const flagged = results.filter(r => r.status !== 'correct');
    const overallBadge = flagged.length === 0 && audit.hookCheck?.ok !== false
      ? '<span class="pill ready">✅ All Facts Verified</span>'
      : `<span class="pill warn">⚠️ ${flagged.length} Issue(s) Found</span>`;

    const hookHtml = audit.hookCheck && audit.hookCheck.ok === false
      ? `<div style="margin:8px 0;padding:8px 10px;border-radius:8px;background:#2a1919;border:1px solid #7f2929;font-size:12.5px;">
           <strong style="color:#ff9a9d;">🎣 Hook Issue:</strong> ${escapeHtml(audit.hookCheck.issue)}
           ${audit.hookCheck.suggestedFix ? `<div style="margin-top:4px;color:#fde68a;">Suggested: ${escapeHtml(audit.hookCheck.suggestedFix)}</div>` : ''}
         </div>`
      : '';

    const rowsHtml = results.map((r, idx) => {
      const ok = r.status === 'correct';
      const color = ok ? '#5be097' : (r.status === 'wrong' ? '#ff8a8a' : '#ffb84d');
      const icon = ok ? '✅' : (r.status === 'wrong' ? '❌' : '⚠️');
      const hasFix = !ok && (r.correctedQuestion || r.correctedAnswerDisplay || r.correctedRemember?.length || Number.isInteger(r.correctedIndex));
      return `
        <div style="padding:7px 9px;border-radius:8px;background:${ok ? '#11221a' : '#25181b'};border:1px solid ${ok ? '#214d36' : '#5e2c34'};display:flex;justify-content:space-between;align-items:flex-start;gap:10px;font-size:12.5px;">
          <div>
            <strong style="color:${color};">${icon} Q${r.num} (${escapeHtml(r.status.toUpperCase())})</strong>
            <span style="color:#e2e8f0;margin-left:6px;">${escapeHtml(r.reason)}</span>
            ${hasFix && r.correctedAnswerDisplay ? `<div style="margin-top:3px;color:#fde68a;font-size:12px;">→ Suggested answer: ${escapeHtml(r.correctedAnswerDisplay)}</div>` : ''}
          </div>
          ${hasFix ? `<button type="button" class="gold sm" data-vr-apply-fix="${idx}" style="flex-shrink:0;">✨ Apply Fix</button>` : ''}
        </div>
      `;
    }).join('');

    box.innerHTML = `
      <div class="row between" style="margin-bottom:8px;">
        <div class="row" style="gap:8px;">
          <strong style="color:var(--gold);">🛡️ Fact-Check (${escapeHtml(providerLabel)})</strong>
          ${overallBadge}
        </div>
        <div class="row" style="gap:6px;">
          ${flagged.length ? '<button type="button" class="gold sm" id="btnVrApplyAllFixes">✨ Apply All Fixes</button>' : ''}
          <button type="button" class="ghost sm" id="btnVrCloseFc">✕ Close</button>
        </div>
      </div>
      <div style="font-size:12.5px;color:#cbd5e1;margin-bottom:8px;">${escapeHtml(audit.summary)}</div>
      ${hookHtml}
      <div style="display:flex;flex-direction:column;gap:6px;max-height:320px;overflow:auto;">${rowsHtml}</div>
    `;

    $('btnVrCloseFc')?.addEventListener('click', () => { box.style.display = 'none'; });
    $('btnVrApplyAllFixes')?.addEventListener('click', () => {
      let applied = 0;
      flagged.forEach(item => { if (applyFactCheckFix(item)) applied++; });
      renderEditor();
      syncPreview();
      setStatus('vrFactCheckStatus', `✅ Applied ${applied} fix(es). Click 💾 Save Episode to persist!`, 'ok');
    });
    box.querySelectorAll('[data-vr-apply-fix]').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = results[Number(btn.dataset.vrApplyFix)];
        if (applyFactCheckFix(item)) {
          btn.textContent = '✓ Applied';
          btn.disabled = true;
          renderEditor();
          syncPreview();
          setStatus('vrFactCheckStatus', `✅ Applied fix for Q${item.num}. Click 💾 Save Episode to persist!`, 'ok');
        }
      });
    });
  }

  async function factCheckCurrentEpisode() {
    if (!state.current) return;
    readSettingsForm();
    const provider = $('vrFactCheckProvider')?.value || 'claude';
    const provLabel = provider === 'claude' ? 'Claude Browser' : (provider === 'gemini-browser' ? 'Gemini Browser' : 'ChatGPT Browser');
    const btn = $('btnVrFactCheck');
    btn.disabled = true;
    setStatus('vrFactCheckStatus', `🛡️ Fact-checking all ${state.current.questions?.length || 0} questions via ${provLabel}...`);
    try {
      const res = await fetch('/api/loksewa/viral-reels/fact-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, episode: state.current }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Fact-check failed');
      renderFactCheckReport(data.audit, provLabel);
      setStatus('vrFactCheckStatus', `✅ Fact-check complete via ${provLabel}!`, 'ok');
    } catch (err) {
      setStatus('vrFactCheckStatus', `⚠️ Fact-check failed: ${err.message}`, 'err');
    } finally {
      btn.disabled = false;
    }
  }

  let initialized = false;
  window.__viralReelsOnTabOpen = () => {
    if (!initialized) {
      initialized = true;
      bindEvents();
    }
    refreshEpisodes();
  };
  window.__viralReelsSelectEpisode = (id) => {
    if (!initialized) {
      initialized = true;
      bindEvents();
    }
    return refreshEpisodes(id);
  };
})();
