(() => {
  const $ = id => document.getElementById(id);

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTopicGkTitle(name) {
    const base = String(name || 'General')
      .replace(/\b(entrance|challenge|competitive|bank|quiz|gk)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    return `${base || 'General'} GK`;
  }

  const PRESETS = [
    {
      label: '🧬 Biology GK (2000)',
      name: 'Biology',
      icon: '🧬',
      examContext: 'Competitive Medical & Science Entrance Exams (CEE / NEET / MBBS)',
      language: 'English',
      targetCount: 2000,
      batchSize: 100,
      useDeepResearch: true,
      syllabusMode: 'auto',
      userPrompt: 'Do a research and generate 2000 MCQs that are likely to be asked in competitive entrance exams from Biology that have been asked previously and can be asked again or high-yield important questions.',
    },
    {
      label: '⚛️ Physics GK (1000)',
      name: 'Physics',
      icon: '⚛️',
      examContext: 'Competitive Engineering & Medical Entrance Exams (IOE / CEE / JEE)',
      language: 'English',
      targetCount: 1000,
      batchSize: 100,
      useDeepResearch: true,
      syllabusMode: 'auto',
      userPrompt: 'Do a research and generate 1000 high-yield conceptual and formula-based Physics MCQs frequently asked in competitive entrance exams.',
    },
    {
      label: '🧪 Chemistry GK (1000)',
      name: 'Chemistry',
      icon: '🧪',
      examContext: 'Competitive Science & Medical Entrance Exams (CEE / IOE / NEET)',
      language: 'English',
      targetCount: 1000,
      batchSize: 100,
      useDeepResearch: true,
      syllabusMode: 'auto',
      userPrompt: 'Do a research and generate 1000 high-yield Organic, Inorganic, and Physical Chemistry MCQs frequently asked in competitive entrance exams.',
    },
    {
      label: '🇬🇧 English GK (500)',
      name: 'English',
      icon: '🇬🇧',
      examContext: 'PSC / Officer / Competitive English Grammar & Vocab',
      language: 'English',
      targetCount: 500,
      batchSize: 100,
      useDeepResearch: false,
      syllabusMode: 'auto',
      userPrompt: 'Generate 500 crisp, zero-passage standalone English Grammar, Vocabulary, Prepositions, Idioms, and Voice/Narration MCQs for competitive exams.',
    },
    {
      label: '🌍 World GK (500)',
      name: 'World',
      icon: '🌍',
      examContext: 'General Knowledge & Competitive Quiz Shorts',
      language: 'English',
      targetCount: 500,
      batchSize: 100,
      useDeepResearch: false,
      syllabusMode: 'auto',
      userPrompt: 'Generate 500 viral, high-yield General Knowledge MCQs covering World Geography, History, Science, Space, and Awards.',
    },
  ];

  let banks = [];
  let activeSlug = '';
  let activeState = null;
  let selectedIds = new Set();
  let pollTimer = null;
  let lastJob = null;

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.ok === false) throw new Error(j.error || `HTTP ${res.status}`);
    return j;
  }

  function setGenStatus(msg) {
    const el = $('tbGenStatus');
    if (el) el.textContent = msg;
  }

  function setStudioStatus(msg) {
    const el = $('tbStudioStatus');
    if (el) el.textContent = msg;
  }

  function shuffleArray(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function renderPresets() {
    const row = $('tbPresetRow');
    if (!row) return;
    row.innerHTML = PRESETS.map((p, i) =>
      `<button type="button" class="ghost sm tb-preset-btn" data-pidx="${i}">${esc(p.label)}</button>`
    ).join('');
    row.querySelectorAll('.tb-preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = PRESETS[Number(btn.dataset.pidx)];
        if (!p) return;
        $('tbName').value = p.name;
        $('tbIcon').value = p.icon;
        $('tbExamContext').value = p.examContext;
        $('tbLanguage').value = p.language;
        $('tbTargetCount').value = String(p.targetCount);
        $('tbBatchSize').value = String(p.batchSize);
        $('tbDeepResearch').checked = Boolean(p.useDeepResearch);
        $('tbSyllabusMode').value = p.syllabusMode;
        $('tbUserPrompt').value = p.userPrompt;
        syncSyllabusBox();
        setGenStatus(`✓ Loaded "${p.name}" preset. Click 🚀 Start Generating in Gemini Browser when ready!`);
      });
    });
  }

  function syncSyllabusBox() {
    const box = $('tbManualSyllabusWrap');
    if (!box) return;
    box.style.display = $('tbSyllabusMode')?.value === 'manual' ? '' : 'none';
  }

  function renderJobProgress(job) {
    lastJob = job || null;
    const panel = $('tbJobPanel');
    const startBtn = $('btnTbStartGen');
    const stopBtn = $('btnTbStopGen');
    if (startBtn) startBtn.disabled = Boolean(job?.running);
    if (stopBtn) stopBtn.style.display = job?.running ? '' : 'none';
    if (!panel) return;
    if (!job || (job.phase === 'idle' && !job.logs?.length)) {
      panel.style.display = 'none';
      return;
    }
    panel.style.display = '';
    const pct = job.targetCount > 0 ? Math.min(100, Math.round((job.currentCount / job.targetCount) * 100)) : 0;
    $('tbJobTitle').textContent = `${job.running ? '⏳ Generating' : (job.phase === 'done' ? '✅ Completed' : (job.phase === 'error' ? '❌ Error' : '⏹ Stopped'))}: ${job.name || job.slug} (${job.geminiModel ? job.geminiModel.toUpperCase() : 'AUTO'} · ${job.useDeepResearch ? 'Deep Research ON' : 'Standard'})`;
    $('tbJobCounts').textContent = `${job.currentCount || 0} / ${job.targetCount || 0} MCQs (${pct}%) · +${job.addedInRun || 0} this run`;
    $('tbJobChapter').textContent = job.currentChapter ? `Current Chapter: ${job.currentChapter} (Batch #${job.batchIndex || 0})` : `Phase: ${job.phase}`;
    $('tbJobBar').style.width = `${pct}%`;
    $('tbJobLogs').textContent = (job.logs || []).slice(-18).join('\n') || 'Waiting for Gemini Browser...';
  }

  function renderBanksList() {
    const grid = $('tbBanksGrid');
    if (!grid) return;
    if (!banks.length) {
      grid.innerHTML = `<div style="padding:18px;color:var(--muted);text-align:center;border:1px dashed var(--line);border-radius:12px">No custom Topic Studios yet. Use the <strong>Gemini Browser Question Generator</strong> above (e.g. click 🧬 Biology or ⚛️ Physics) to create your first Topic Studio!</div>`;
      return;
    }
    grid.innerHTML = banks.map(b => {
      const st = b.stats || { total: 0, sent: 0, unsent: 0, batchesSent: 0 };
      const pct = b.targetCount ? Math.min(100, Math.round((st.total / b.targetCount) * 100)) : 100;
      const isAct = activeSlug === b.slug;
      return `
        <div class="tb-bank-card" style="background:rgba(15,23,42,0.55);border:1.5px solid ${isAct ? 'var(--gold)' : 'var(--line)'};border-radius:12px;padding:13px;display:flex;flex-direction:column;gap:8px;cursor:pointer" data-slug="${esc(b.slug)}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <strong style="font-size:15px">${esc(b.icon || '📚')} ${esc(b.name)}</strong>
            <span class="pill" style="font-size:11px">${esc(b.language || 'English')}</span>
          </div>
          <div style="font-size:12px;color:var(--muted)">${esc(b.examContext || 'Competitive Exam Bank')}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;font-size:12px">
            <span class="pill" style="color:var(--gold)"><strong>${st.total}</strong> / ${b.targetCount || st.total} MCQs (${pct}%)</span>
            <span class="pill" style="color:#5ee39a"><strong>${st.unsent}</strong> unsent</span>
            <span class="pill"><strong>${st.sent}</strong> sent</span>
            <span class="pill">${(b.syllabus || []).length} chapters</span>
          </div>
          <div style="display:flex;gap:6px;margin-top:4px">
            <button type="button" class="primary sm tb-open-studio" data-slug="${esc(b.slug)}" style="flex:1">📂 Open Studio</button>
            <button type="button" class="ghost sm tb-resume-gen" data-slug="${esc(b.slug)}" title="Continue generating more MCQs for this topic in Gemini Browser">➕ More</button>
            <button type="button" class="danger sm tb-del-bank" data-slug="${esc(b.slug)}" title="Delete this topic studio">🗑️</button>
          </div>
        </div>
      `;
    }).join('');

    grid.querySelectorAll('.tb-open-studio').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        openTopicStudio(btn.dataset.slug);
      });
    });
    grid.querySelectorAll('.tb-bank-card').forEach(card => {
      card.addEventListener('click', () => openTopicStudio(card.dataset.slug));
    });
    grid.querySelectorAll('.tb-resume-gen').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        const b = banks.find(x => x.slug === btn.dataset.slug);
        if (!b) return;
        $('tbName').value = b.name;
        $('tbIcon').value = b.icon || '📚';
        $('tbExamContext').value = b.examContext || '';
        $('tbLanguage').value = b.language || 'English';
        $('tbTargetCount').value = String(Math.max(b.targetCount || 200, (b.stats?.total || 0) + 100));
        if ($('tbModel') && b.geminiModel) $('tbModel').value = b.geminiModel;
        $('tbDeepResearch').checked = Boolean(b.useDeepResearch);
        $('tbUserPrompt').value = b.userPrompt || '';
        $('tbSyllabusMode').value = (b.syllabus || []).length ? 'manual' : 'auto';
        if ((b.syllabus || []).length) {
          $('tbManualSyllabus').value = b.syllabus.map(s => s.name).join('\n');
        }
        syncSyllabusBox();
        $('tbGenCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setGenStatus(`✓ Loaded "${b.name}" into generator (${b.stats?.total || 0} saved so far). Click 🚀 Start Generating to add more!`);
      });
    });
    grid.querySelectorAll('.tb-del-bank').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        const sl = btn.dataset.slug;
        if (!confirm(`Delete Topic Studio "${sl}" and all its saved MCQs permanently?`)) return;
        await api(`/api/loksewa/topic-banks/${encodeURIComponent(sl)}`, { method: 'DELETE' });
        if (activeSlug === sl) closeTopicStudio();
        await refreshBanksList();
      });
    });
  }

  function closeTopicStudio() {
    activeSlug = '';
    activeState = null;
    selectedIds.clear();
    const wrap = $('tbActiveStudioWrap');
    if (wrap) wrap.style.display = 'none';
    renderBanksList();
  }

  async function openTopicStudio(slug) {
    activeSlug = slug;
    selectedIds.clear();
    renderBanksList();
    const wrap = $('tbActiveStudioWrap');
    if (wrap) wrap.style.display = '';
    setStudioStatus(`Loading "${slug}" studio...`);
    try {
      const data = await api(`/api/loksewa/topic-banks/${encodeURIComponent(slug)}/state`);
      activeState = data;
      const meta = data.meta || {};
      $('tbStudioHeading').textContent = `${meta.icon || '📚'} ${formatTopicGkTitle(meta.name || slug)} — Question Studio`;
      $('tbSetTitle').value = formatTopicGkTitle(meta.name || slug);
      const partInp = $('tbPartLabel');
      if (partInp) partInp.value = `Part ${(data.stats?.batchesSent || 0) + 1}`;
      renderActiveStudio();
      setStudioStatus(`✓ Loaded ${data.stats.total} MCQs (${data.stats.unsent} unsent, ${data.stats.sent} sent).`);
      wrap?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      setStudioStatus(`❌ Failed to load studio: ${err.message}`);
    }
  }

  function getFilteredQuestions() {
    if (!activeState) return [];
    const statusF = $('tbFilterStatus')?.value || 'unsent';
    const topicF = $('tbFilterTopic')?.value || 'all';
    const diffF = $('tbFilterDiff')?.value || 'all';
    const qStr = ($('tbSearch')?.value || '').trim().toLowerCase();
    return (activeState.questions || []).filter(q => {
      const isSent = Boolean(activeState.sentRecords?.[q.id]);
      if (statusF === 'unsent' && isSent) return false;
      if (statusF === 'sent' && !isSent) return false;
      if (topicF !== 'all' && q.topicId !== topicF) return false;
      if (diffF !== 'all' && q.difficulty !== diffF) return false;
      if (qStr) {
        const hay = `${q.question} ${q.topic} ${q.answer} ${q.explanation} ${(q.options || []).join(' ')}`.toLowerCase();
        if (!hay.includes(qStr)) return false;
      }
      return true;
    });
  }

  function renderActiveStudio() {
    if (!activeState) return;
    const st = activeState.stats || { total: 0, unsent: 0, sent: 0 };
    $('tbStatTotal').textContent = String(st.total);
    $('tbStatUnsent').textContent = String(st.unsent);
    $('tbStatSent').textContent = String(st.sent);
    $('tbStatSelected').textContent = String(selectedIds.size);

    const topics = activeState.topics || [];
    const selTopic = $('tbFilterTopic');
    if (selTopic) {
      const cur = selTopic.value || 'all';
      selTopic.innerHTML = `<option value="all">All Chapters (${st.unsent} unsent / ${st.total})</option>` +
        topics.map(t => `<option value="${esc(t.id)}">${esc(t.label)} (${t.unsent}/${t.total})</option>`).join('');
      if ([...selTopic.options].some(o => o.value === cur)) selTopic.value = cur;
    }

    const qCount = Math.max(1, Math.min(100, Number($('tbQuickCount')?.value) || 15));
    if ($('btnTbQuickSend')) $('btnTbQuickSend').textContent = `🚀 Pick ${qCount} Random Unsent → Main Studio`;
    if ($('btnTbSendSelected')) {
      $('btnTbSendSelected').disabled = selectedIds.size === 0;
      $('btnTbSendSelected').textContent = `Send Selected (${selectedIds.size})`;
    }
    if ($('btnTbMarkSentOnly')) $('btnTbMarkSentOnly').disabled = selectedIds.size === 0;

    const list = getFilteredQuestions();
    $('tbFilterCount').textContent = `Showing ${list.length} question(s)`;
    const grid = $('tbQuestionsGrid');
    if (!grid) return;
    if (!list.length) {
      grid.innerHTML = `<div style="padding:18px;color:var(--muted);text-align:center;border:1px dashed var(--line);border-radius:12px">No questions match this filter.</div>`;
      return;
    }
    const letters = ['A', 'B', 'C', 'D'];
    grid.innerHTML = list.slice(0, 200).map((q, idx) => {
      const rec = activeState.sentRecords?.[q.id];
      const isChecked = selectedIds.has(q.id);
      const ansNorm = String(q.answer || '').trim().toLowerCase();
      return `
        <div style="background:rgba(15,23,42,0.45);border:1px solid ${isChecked ? 'var(--gold)' : 'var(--line)'};border-radius:10px;padding:10px 12px;display:flex;gap:10px;align-items:flex-start">
          <input type="checkbox" class="tb-q-chk" data-qid="${esc(q.id)}" ${isChecked ? 'checked' : ''} style="margin-top:4px;accent-color:var(--gold)" />
          <div style="flex:1;min-width:0">
            <div style="font-weight:700;font-size:13.5px;margin-bottom:4px">${idx + 1}. ${esc(q.question)}</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:5px">
              ${(q.options || []).map((opt, oi) => {
                const isAns = ansNorm && String(opt).trim().toLowerCase() === ansNorm;
                return `<span style="font-size:12px;padding:2px 8px;border-radius:6px;background:${isAns ? 'rgba(94,227,154,0.16)' : 'rgba(255,255,255,0.05)'};border:1px solid ${isAns ? 'rgba(94,227,154,0.5)' : 'var(--line)'};color:${isAns ? '#5ee39a' : 'var(--muted)'}">${letters[oi] || ''}) ${isAns ? '✓ ' : ''}${esc(opt)}</span>`;
              }).join('')}
            </div>
            ${q.explanation ? `<div style="font-size:11.5px;color:var(--muted);margin-bottom:4px">💡 ${esc(q.explanation)}</div>` : ''}
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:11px">
              <span class="pill">${esc(q.topic || 'General')}</span>
              <span class="pill">${esc(q.difficulty || 'medium')}</span>
              ${rec ? `<span class="pill" style="color:#5ee39a">✓ Sent (${esc(rec.setName || '')})</span>` : `<span class="pill" style="color:var(--gold)">● Unsent</span>`}
              <button type="button" class="danger sm tb-del-q" data-qid="${esc(q.id)}" style="margin-left:auto;padding:2px 7px;font-size:11px">✕</button>
            </div>
          </div>
        </div>
      `;
    }).join('') + (list.length > 200 ? `<div style="text-align:center;color:var(--muted);font-size:12px;padding:8px">Showing first 200 of ${list.length} matching questions — use chapter filter or search to narrow down.</div>` : '');

    grid.querySelectorAll('.tb-q-chk').forEach(chk => {
      chk.addEventListener('change', () => {
        if (chk.checked) selectedIds.add(chk.dataset.qid);
        else selectedIds.delete(chk.dataset.qid);
        renderActiveStudio();
      });
    });
    grid.querySelectorAll('.tb-del-q').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this question from the bank?')) return;
        activeState = await api(`/api/loksewa/topic-banks/${encodeURIComponent(activeSlug)}/delete-question`, {
          method: 'POST',
          body: JSON.stringify({ id: btn.dataset.qid }),
        });
        selectedIds.delete(btn.dataset.qid);
        renderActiveStudio();
        await refreshBanksList();
      });
    });
  }

  function pickBalancedUnsent(count) {
    if (!activeState) return [];
    const topicF = $('tbFilterTopic')?.value || 'all';
    let pool = (activeState.questions || []).filter(q => !activeState.sentRecords?.[q.id]);
    if (topicF !== 'all') pool = pool.filter(q => q.topicId === topicF);
    if (!pool.length) return [];
    // Group by chapter for balanced sampling
    const byTopic = new Map();
    for (const q of shuffleArray(pool)) {
      const k = q.topicId || 'general';
      if (!byTopic.has(k)) byTopic.set(k, []);
      byTopic.get(k).push(q);
    }
    const keys = shuffleArray([...byTopic.keys()]);
    const picked = [];
    let guard = 0;
    while (picked.length < count && guard < count * 5) {
      guard++;
      let progressed = false;
      for (const k of keys) {
        const arr = byTopic.get(k);
        if (arr && arr.length && picked.length < count) {
          picked.push(arr.shift());
          progressed = true;
        }
      }
      if (!progressed) break;
    }
    return picked;
  }

  async function sendQuestionsToMainStudio(qs) {
    if (!qs.length || !activeState) {
      setStudioStatus('⚠️ No unsent questions selected/available.');
      return;
    }
    const meta = activeState.meta || {};
    const bannerTitle = ($('tbSetTitle')?.value || formatTopicGkTitle(meta.name || activeSlug)).trim();
    const partLabel = ($('tbPartLabel')?.value || 'Part 1').trim();
    const setName = `${bannerTitle} (${partLabel})`;
    const voice = $('tbVoice')?.value || 'Charon';
    const lang = meta.language || 'English';

    const mapped = qs.map(q => ({
      question: q.question,
      options: q.options,
      answer: q.answer,
      explanation: q.explanation || '',
    }));

    if ($('tbAutoMarkSent')?.checked !== false) {
      activeState = await api(`/api/loksewa/topic-banks/${encodeURIComponent(activeSlug)}/mark-sent`, {
        method: 'POST',
        body: JSON.stringify({ ids: qs.map(q => q.id), setName, channel: `topic-${activeSlug}` }),
      });
      renderActiveStudio();
      refreshBanksList();
    }

    if (typeof window.__loksewaImportQuestions === 'function') {
      await window.__loksewaImportQuestions({
        name: setName,
        bannerTitle,
        lang,
        partLabel,
        voice,
        questions: mapped,
        appendToActive: false,
      });
    } else {
      setStudioStatus('⚠️ Main Studio import bridge not found.');
    }
  }

  async function refreshBanksList() {
    try {
      const data = await api('/api/loksewa/topic-banks');
      banks = data.banks || [];
      renderBanksList();
      renderJobProgress(data.job);
      if (data.job?.running) startPolling();
    } catch (err) {
      setGenStatus(`❌ Could not load topic studios: ${err.message}`);
    }
  }

  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(async () => {
      try {
        const data = await api('/api/loksewa/topic-banks/generate/status');
        banks = data.banks || banks;
        renderBanksList();
        renderJobProgress(data.job);
        if (activeSlug && data.job?.slug === activeSlug && data.job?.addedInRun > 0) {
          const st = await api(`/api/loksewa/topic-banks/${encodeURIComponent(activeSlug)}/state`).catch(() => null);
          if (st) { activeState = st; renderActiveStudio(); }
        }
        if (!data.job?.running) {
          clearInterval(pollTimer);
          pollTimer = null;
          if (data.job?.slug && !activeSlug && data.job.currentCount > 0) {
            openTopicStudio(data.job.slug);
          }
        }
      } catch {}
    }, 3000);
  }

  function wireEvents() {
    renderPresets();
    $('tbSyllabusMode')?.addEventListener('change', syncSyllabusBox);

    $('btnTbStartGen')?.addEventListener('click', async () => {
      const name = ($('tbName')?.value || '').trim();
      if (!name) {
        setGenStatus('⚠️ Please enter a Topic / Studio Name first (e.g. Biology Entrance).');
        return;
      }
      const payload = {
        name,
        icon: ($('tbIcon')?.value || '🧬').trim(),
        examContext: ($('tbExamContext')?.value || '').trim(),
        language: $('tbLanguage')?.value || 'English',
        targetCount: Number($('tbTargetCount')?.value) || 200,
        batchSize: Number($('tbBatchSize')?.value) || 40,
        geminiModel: $('tbModel')?.value || 'hydrogen',
        useDeepResearch: Boolean($('tbDeepResearch')?.checked),
        syllabusMode: $('tbSyllabusMode')?.value || 'auto',
        manualSyllabus: ($('tbManualSyllabus')?.value || '').trim(),
        userPrompt: ($('tbUserPrompt')?.value || '').trim(),
      };
      setGenStatus(`🚀 Launching Gemini Browser (${payload.useDeepResearch ? 'Deep Research ON' : 'Standard Mode'}) for "${name}"...`);
      try {
        const res = await api('/api/loksewa/topic-banks/generate/start', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        renderJobProgress(res.job);
        startPolling();
        setGenStatus(`⏳ Running in Gemini Browser! Watch live progress & saved batches below.`);
      } catch (err) {
        setGenStatus(`❌ ${err.message}`);
      }
    });

    $('btnTbStopGen')?.addEventListener('click', async () => {
      await api('/api/loksewa/topic-banks/generate/stop', { method: 'POST', body: '{}' });
      setGenStatus('⏹ Stop requested — finishing current Gemini Browser turn and keeping all saved MCQs.');
    });

    $('btnTbRelook')?.addEventListener('click', async () => {
      const btn = $('btnTbRelook');
      const name = ($('tbName')?.value || lastJob?.name || '').trim();
      if (!name) {
        setGenStatus('⚠️ Enter the Topic / Studio Name (e.g. Biology Entrance) so Relook knows which studio to save into.');
        return;
      }
      if (btn) btn.disabled = true;
      setGenStatus('👁️ Reading latest response already open in Gemini Chrome tab...');
      try {
        const res = await api('/api/loksewa/topic-banks/relook', {
          method: 'POST',
          body: JSON.stringify({
            name,
            icon: ($('tbIcon')?.value || '🧬').trim(),
            examContext: ($('tbExamContext')?.value || '').trim(),
            language: $('tbLanguage')?.value || 'English',
            targetCount: Number($('tbTargetCount')?.value) || 200,
            userPrompt: ($('tbUserPrompt')?.value || '').trim(),
          }),
        });
        banks = res.banks || banks;
        renderBanksList();
        renderJobProgress(res.job);
        if (res.importedType === 'mcqs') {
          setGenStatus(`✅ Relook imported +${res.addedCount} unique MCQs (${res.duplicatesSkipped || 0} dupes skipped) into "${name}"!`);
          if (res.slug) await openTopicStudio(res.slug);
        } else if (res.importedType === 'syllabus') {
          if (Array.isArray(res.syllabus) && res.syllabus.length) {
            $('tbSyllabusMode').value = 'manual';
            $('tbManualSyllabus').value = res.syllabus.map(s => s.name).join('\n');
            syncSyllabusBox();
          }
          setGenStatus(`✅ Relook saved syllabus (${res.chapterCount} chapters) into "${name}"! Click 🚀 Start Generating to begin MCQ batches.`);
        }
      } catch (err) {
        setGenStatus(`❌ Relook failed: ${err.message}`);
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    $('btnTbCloseStudio')?.addEventListener('click', closeTopicStudio);
    $('tbFilterStatus')?.addEventListener('change', renderActiveStudio);
    $('tbFilterTopic')?.addEventListener('change', renderActiveStudio);
    $('tbFilterDiff')?.addEventListener('change', renderActiveStudio);
    $('tbSearch')?.addEventListener('input', renderActiveStudio);
    $('tbQuickCount')?.addEventListener('input', renderActiveStudio);

    $('btnTbQuickSend')?.addEventListener('click', async () => {
      const n = Math.max(1, Math.min(100, Number($('tbQuickCount')?.value) || 15));
      const picked = pickBalancedUnsent(n);
      await sendQuestionsToMainStudio(picked);
    });

    $('btnTbSendSelected')?.addEventListener('click', async () => {
      if (!activeState) return;
      const qs = (activeState.questions || []).filter(q => selectedIds.has(q.id));
      await sendQuestionsToMainStudio(qs);
    });

    $('btnTbMarkSentOnly')?.addEventListener('click', async () => {
      if (!activeState || !selectedIds.size) return;
      const setName = `${($('tbSetTitle')?.value || activeSlug).trim()} (${($('tbPartLabel')?.value || 'Part 1').trim()})`;
      activeState = await api(`/api/loksewa/topic-banks/${encodeURIComponent(activeSlug)}/mark-sent`, {
        method: 'POST',
        body: JSON.stringify({ ids: [...selectedIds], setName, channel: `topic-${activeSlug}` }),
      });
      selectedIds.clear();
      renderActiveStudio();
      refreshBanksList();
      setStudioStatus('✓ Marked selected questions as sent.');
    });

    $('btnTbResetSent')?.addEventListener('click', async () => {
      if (!activeSlug || !confirm('Reset ALL sent statuses in this Topic Studio back to Unsent?')) return;
      activeState = await api(`/api/loksewa/topic-banks/${encodeURIComponent(activeSlug)}/unmark-sent`, {
        method: 'POST',
        body: JSON.stringify({ resetAll: true }),
      });
      renderActiveStudio();
      refreshBanksList();
      setStudioStatus('↺ Reset all questions to Unsent.');
    });

    $('btnTbCopyFb')?.addEventListener('click', async () => {
      const n = Math.max(1, Math.min(50, Number($('tbQuickCount')?.value) || 10));
      const qs = selectedIds.size
        ? (activeState?.questions || []).filter(q => selectedIds.has(q.id))
        : pickBalancedUnsent(n);
      if (!qs.length) return setStudioStatus('⚠️ No questions available to copy.');
      const meta = activeState?.meta || {};
      const lines = [`${meta.icon || '📚'} ${meta.name || activeSlug} — Quick Practice Quiz!\n`];
      qs.forEach((q, i) => {
        lines.push(`${i + 1}. ${q.question}`);
        (q.options || []).forEach((o, oi) => lines.push(`   ${['A', 'B', 'C', 'D'][oi]}) ${o}`));
        lines.push('');
      });
      lines.push('👇 Comment your score below! Answers:');
      qs.forEach((q, i) => lines.push(`${i + 1}. ${q.answer}`));
      await navigator.clipboard.writeText(lines.join('\n'));
      setStudioStatus(`📋 Copied ${qs.length} MCQs formatted for Facebook!`);
    });
  }

  window.__topicBanksOnTabOpen = () => {
    refreshBanksList();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireEvents);
  } else {
    wireEvents();
  }
})();
