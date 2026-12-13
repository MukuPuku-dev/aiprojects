(() => {
  const $ = id => document.getElementById(id);

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let enState = {
    topics: [],
    stats: { total: 0, sent: 0, unsent: 0, batchesSent: 0 },
    questions: [],
    sentRecords: {},
    sentHistory: [],
  };
  let selectedIds = new Set();
  let loaded = false;

  function setStatus(msg) {
    const el = $('enStatus');
    if (el) el.textContent = msg;
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
    });
    const j = await res.json();
    if (!res.ok || j.ok === false) throw new Error(j.error || `HTTP ${res.status}`);
    return j;
  }

  function applyState(data) {
    enState = {
      topics: data.topics || [],
      stats: data.stats || { total: 0, sent: 0, unsent: 0, batchesSent: 0 },
      questions: data.questions || [],
      sentRecords: data.sentRecords || {},
      sentHistory: data.sentHistory || [],
    };
    // Drop any selected IDs that no longer exist
    const validIds = new Set(enState.questions.map(q => q.id));
    selectedIds = new Set([...selectedIds].filter(id => validIds.has(id)));
    // Auto-suggest next Part number
    const partInp = $('enPartLabel');
    if (partInp && !partInp.dataset.userEdited) {
      partInp.value = `Part ${(enState.stats.batchesSent || 0) + 1}`;
    }
    renderAll();
  }

  async function refreshEnglishState() {
    setStatus('Loading English MCQ bank & sent records...');
    try {
      const data = await api('/api/loksewa/english/state');
      loaded = true;
      applyState(data);
      setStatus(`✓ Loaded ${enState.stats.total} English MCQs (${enState.stats.unsent} unsent ready to post, ${enState.stats.sent} already sent).`);
    } catch (err) {
      setStatus(`❌ Failed to load English bank: ${err.message}`);
    }
  }

  function getFilteredQuestions() {
    const statusFilter = $('enFilterStatus')?.value || 'unsent';
    const topicFilter = $('enFilterTopic')?.value || 'all';
    const diffFilter = $('enFilterDiff')?.value || 'all';
    const query = ($('enSearch')?.value || '').trim().toLowerCase();

    return enState.questions.filter(q => {
      const isSent = Boolean(enState.sentRecords[q.id]);
      if (statusFilter === 'unsent' && isSent) return false;
      if (statusFilter === 'sent' && !isSent) return false;
      if (topicFilter !== 'all' && q.topicId !== topicFilter) return false;
      if (diffFilter !== 'all' && q.difficulty !== diffFilter) return false;
      if (query) {
        const hay = `${q.question} ${q.topic} ${q.answer} ${q.explanation} ${(q.options || []).join(' ')}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }

  function shuffleArray(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function getQuickCount() {
    return Math.max(1, Math.min(100, Number($('enQuickCount')?.value) || 15));
  }

  function syncQuickButtonLabels() {
    const n = getQuickCount();
    if ($('btnEnAutoSendNow')) $('btnEnAutoSendNow').textContent = `🚀 Pick ${n} Random & Send Straight to Main Studio`;
    if ($('btnEnPreviewRandom')) $('btnEnPreviewRandom').textContent = `🎲 Preview ${n} Random First`;
    if ($('btnEnAutoCopyFb')) $('btnEnAutoCopyFb').textContent = `📋 Random ${n} → Copy FB Text Post`;
    document.querySelectorAll('.en-count-chip').forEach(btn => {
      const active = Number(btn.dataset.n) === n;
      btn.classList.toggle('primary', active);
      btn.classList.toggle('ghost', !active);
    });
  }

  function buildRandomUnsentSelection() {
    const count = getQuickCount();
    const topicSel = $('enQuickTopic')?.value || 'all-balanced';
    const diffSel = $('enQuickDiff')?.value || 'all';

    let pool = enState.questions.filter(q => !enState.sentRecords[q.id]);
    if (diffSel !== 'all') pool = pool.filter(q => q.difficulty === diffSel);

    if (topicSel !== 'all-balanced') {
      pool = pool.filter(q => q.topicId === topicSel);
      return shuffleArray(pool).slice(0, count);
    }

    // Balanced random mix across ALL 13 topics (35% Vocab, 40% Core Grammar, 25% Usage) with round-robin topic diversity!
    const bySection = {
      Vocabulary: shuffleArray(pool.filter(q => q.section === 'Vocabulary')),
      'Core Grammar & Syntax': shuffleArray(pool.filter(q => q.section === 'Core Grammar & Syntax')),
      'Transformations & Usage': shuffleArray(pool.filter(q => q.section === 'Transformations & Usage')),
    };
    const pickDiverse = (list, target) => {
      const buckets = new Map();
      for (const q of list) {
        if (!buckets.has(q.topicId)) buckets.set(q.topicId, []);
        buckets.get(q.topicId).push(q);
      }
      const keys = shuffleArray([...buckets.keys()]);
      const out = [];
      let guard = 0;
      while (out.length < target && guard < 200) {
        guard++;
        let addedAny = false;
        for (const k of keys) {
          if (out.length >= target) break;
          const b = buckets.get(k);
          if (b && b.length) { out.push(b.shift()); addedAny = true; }
        }
        if (!addedAny) break;
      }
      return out;
    };

    const nVocab = Math.round(count * 0.35);
    const nGram = Math.round(count * 0.40);
    const nUsage = Math.max(0, count - nVocab - nGram);

    const chosen = [
      ...pickDiverse(bySection.Vocabulary, nVocab),
      ...pickDiverse(bySection['Core Grammar & Syntax'], nGram),
      ...pickDiverse(bySection['Transformations & Usage'], nUsage),
    ];
    const usedIds = new Set(chosen.map(q => q.id));
    if (chosen.length < count) {
      for (const q of shuffleArray(pool)) {
        if (chosen.length >= count) break;
        if (!usedIds.has(q.id)) { chosen.push(q); usedIds.add(q.id); }
      }
    }
    return shuffleArray(chosen);
  }

  function renderStatsAndFilters() {
    if ($('enStatTotal')) $('enStatTotal').textContent = String(enState.stats.total || 0);
    if ($('enStatUnsent')) $('enStatUnsent').textContent = String(enState.stats.unsent || 0);
    if ($('enStatSent')) $('enStatSent').textContent = String(enState.stats.sent || 0);
    if ($('enStatSelected')) $('enStatSelected').textContent = String(selectedIds.size);

    const selTopic = $('enFilterTopic');
    const quickTopic = $('enQuickTopic');
    const aiTopic = $('enAiTopic');
    if (selTopic && enState.topics.length) {
      const curVal = selTopic.value || 'all';
      selTopic.innerHTML = `<option value="all">All 13 Topics (${enState.stats.unsent} unsent / ${enState.stats.total})</option>` +
        enState.topics.map(t => `<option value="${esc(t.id)}">${esc(t.label)} (${t.unsent}/${t.total})</option>`).join('');
      selTopic.value = curVal;
    }
    if (quickTopic && enState.topics.length) {
      const curQ = quickTopic.value || 'all-balanced';
      quickTopic.innerHTML = `<option value="all-balanced">🎲 All 13 Topics — Balanced Random Mix (${enState.stats.unsent} unsent)</option>` +
        enState.topics.map(t => `<option value="${esc(t.id)}">${esc(t.label)} (${t.unsent} unsent / ${t.total})</option>`).join('');
      quickTopic.value = curQ;
    }
    if (aiTopic && enState.topics.length && aiTopic.options.length <= 1) {
      aiTopic.innerHTML = `<option value="mixed">Balanced Mix (35% Vocab · 40% Grammar · 25% Usage)</option>` +
        enState.topics.map(t => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join('');
    }

    syncQuickButtonLabels();

    const hasSel = selectedIds.size > 0;
    if ($('btnEnSendNew')) {
      $('btnEnSendNew').disabled = !hasSel;
      $('btnEnSendNew').textContent = `Send Selected (${selectedIds.size})`;
    }
    if ($('btnEnSendAppend')) $('btnEnSendAppend').disabled = !hasSel;
    if ($('btnEnCopyFb')) $('btnEnCopyFb').disabled = !hasSel;
    if ($('btnEnMarkSentOnly')) $('btnEnMarkSentOnly').disabled = !hasSel;
  }

  function renderQuestionsList() {
    const box = $('enQuestionsGrid');
    if (!box) return;
    const list = getFilteredQuestions();
    if ($('enFilterCount')) $('enFilterCount').textContent = `Showing ${list.length} question(s)`;

    if (!list.length) {
      box.innerHTML = `<div style="padding:18px;color:var(--muted);text-align:center;border:1px dashed var(--line);border-radius:12px">No questions match this filter. Try switching to <strong>All</strong> or generate more questions with AI below.</div>`;
      return;
    }

    const letters = ['A', 'B', 'C', 'D'];
    box.innerHTML = list.map(q => {
      const rec = enState.sentRecords[q.id];
      const isChecked = selectedIds.has(q.id);
      const sentBadge = rec
        ? `<span style="background:rgba(34,197,94,.16);color:#4ade80;border:1px solid rgba(34,197,94,.35);padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700" title="Sent on ${esc(rec.sentAt)} to ${esc(rec.setName)}">✓ SENT (${esc(rec.setName || 'Main')})</span>`
        : `<span style="background:rgba(56,189,248,.14);color:#38bdf8;border:1px solid rgba(56,189,248,.3);padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700">NEW · UNSENT</span>`;
      const diffColor = q.difficulty === 'hard' ? '#f87171' : (q.difficulty === 'easy' ? '#4ade80' : '#fbbf24');
      return `
        <div class="en-q-card" data-qid="${esc(q.id)}" style="background:${isChecked ? 'rgba(56,189,248,.10)' : 'rgba(15,23,42,.68)'};border:1px solid ${isChecked ? '#38bdf8' : 'rgba(255,255,255,.10)'};border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:8px;cursor:pointer">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12px;color:var(--muted)">
              <input type="checkbox" class="en-q-cb" data-qid="${esc(q.id)}" ${isChecked ? 'checked' : ''} />
              <strong style="color:#f8fafc">${esc(q.topic)}</strong>
              <span>·</span>
              <span style="color:${diffColor};text-transform:uppercase;font-weight:700;font-size:10.5px">${esc(q.difficulty)}</span>
              <span>·</span>
              <span>${esc(q.provenance || '')}</span>
            </label>
            <div style="display:flex;align-items:center;gap:6px">
              ${sentBadge}
              <button type="button" class="ghost sm en-toggle-sent" data-qid="${esc(q.id)}" style="padding:3px 8px;font-size:11px">${rec ? '↺ Mark Unsent' : '✓ Mark Sent'}</button>
            </div>
          </div>
          <div style="font-size:14.5px;font-weight:600;color:#f8fafc;line-height:1.4">${esc(q.question)}</div>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px">
            ${(q.options || []).map((opt, idx) => {
              const isAns = opt === q.answer;
              return `<div style="font-size:12.5px;padding:6px 9px;border-radius:8px;background:${isAns ? 'rgba(34,197,94,.16)' : 'rgba(255,255,255,.04)'};border:1px solid ${isAns ? 'rgba(34,197,94,.45)' : 'rgba(255,255,255,.07)'};color:${isAns ? '#86efac' : '#cbd5e1'}"><strong>${letters[idx] || idx + 1})</strong> ${esc(opt)}${isAns ? ' ✓' : ''}</div>`;
            }).join('')}
          </div>
          ${q.explanation ? `<div style="font-size:12px;color:#94a3b8;line-height:1.35">💡 ${esc(q.explanation)}</div>` : ''}
        </div>
      `;
    }).join('');

    box.querySelectorAll('.en-q-cb').forEach(cb => {
      cb.addEventListener('click', e => e.stopPropagation());
      cb.addEventListener('change', () => {
        if (cb.checked) selectedIds.add(cb.dataset.qid);
        else selectedIds.delete(cb.dataset.qid);
        renderAll();
      });
    });

    box.querySelectorAll('.en-q-card').forEach(card => {
      card.addEventListener('click', e => {
        if (e.target.closest('button, input, label')) return;
        const id = card.dataset.qid;
        if (selectedIds.has(id)) selectedIds.delete(id);
        else selectedIds.add(id);
        renderAll();
      });
    });

    box.querySelectorAll('.en-toggle-sent').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        const id = btn.dataset.qid;
        const isSent = Boolean(enState.sentRecords[id]);
        try {
          const data = await api(isSent ? '/api/loksewa/english/unmark-sent' : '/api/loksewa/english/mark-sent', {
            method: 'POST',
            body: JSON.stringify({ ids: [id], setName: 'Manual Mark' }),
          });
          applyState(data);
        } catch (err) {
          setStatus(`Error updating sent record: ${err.message}`);
        }
      });
    });
  }

  function renderSentHistory() {
    const box = $('enSentHistory');
    if (!box) return;
    const hist = enState.sentHistory || [];
    if (!hist.length) {
      box.innerHTML = `<div style="font-size:12.5px;color:var(--muted)">No English batches sent yet. Select questions above and click <strong>Send Selected to Loksewa Main Studio</strong> to start posting!</div>`;
      return;
    }
    box.innerHTML = hist.map(h => {
      const dt = new Date(h.sentAt).toLocaleString();
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07);font-size:12.5px;flex-wrap:wrap">
          <div>
            <strong>${esc(h.setName || 'English Set')}</strong>
            <span style="color:var(--muted)"> · ${h.count} Qs · ${esc(h.channel)} · ${esc(dt)}</span>
          </div>
          <button type="button" class="ghost sm en-unmark-batch" data-ids="${esc((h.questionIds || []).join(','))}" style="font-size:11px;padding:3px 8px">↺ Unmark Batch</button>
        </div>
      `;
    }).join('');

    box.querySelectorAll('.en-unmark-batch').forEach(btn => {
      btn.addEventListener('click', async () => {
        const ids = (btn.dataset.ids || '').split(',').filter(Boolean);
        if (!ids.length) return;
        try {
          const data = await api('/api/loksewa/english/unmark-sent', {
            method: 'POST',
            body: JSON.stringify({ ids }),
          });
          applyState(data);
          setStatus(`Unmarked ${ids.length} question(s) — available again as unsent.`);
        } catch (err) {
          setStatus(`Unmark error: ${err.message}`);
        }
      });
    });
  }

  function renderAll() {
    renderStatsAndFilters();
    renderQuestionsList();
    renderSentHistory();
  }

  function pickNextUnsent(count) {
    const pool = getFilteredQuestions().filter(q => !enState.sentRecords[q.id]);
    const fallbackPool = pool.length >= count ? pool : enState.questions.filter(q => !enState.sentRecords[q.id]);
    selectedIds = new Set(fallbackPool.slice(0, count).map(q => q.id));
    renderAll();
    setStatus(`Selected ${selectedIds.size} unsent English question(s). Ready to send to Loksewa Main Studio!`);
  }

  function pickBalancedUnsent(totalCount = 10) {
    // Follows Knowledge Base weightage: 35% Vocabulary, 40% Core Grammar & Syntax, 25% Transformations & Usage
    const unsent = enState.questions.filter(q => !enState.sentRecords[q.id]);
    const vocab = unsent.filter(q => q.section === 'Vocabulary');
    const gram = unsent.filter(q => q.section === 'Core Grammar & Syntax');
    const usage = unsent.filter(q => q.section === 'Transformations & Usage');
    const nVocab = Math.round(totalCount * 0.35);
    const nGram = Math.round(totalCount * 0.40);
    const nUsage = Math.max(1, totalCount - nVocab - nGram);
    const picked = [
      ...vocab.slice(0, nVocab),
      ...gram.slice(0, nGram),
      ...usage.slice(0, nUsage),
    ];
    const pickedSet = new Set(picked.map(q => q.id));
    for (const q of unsent) {
      if (pickedSet.size >= totalCount) break;
      pickedSet.add(q.id);
    }
    selectedIds = pickedSet;
    renderAll();
    setStatus(`🎯 Picked balanced ${selectedIds.size}-Q unsent mix (35% Vocab · 40% Grammar · 25% Usage)!`);
  }

  function getSelectedQuestionObjects() {
    const byId = new Map(enState.questions.map(q => [q.id, q]));
    return [...selectedIds].map(id => byId.get(id)).filter(Boolean);
  }

  async function sendSelectedToMainStudio(appendToActive = false) {
    const items = getSelectedQuestionObjects();
    if (!items.length) return setStatus('Select at least 1 English question first.');
    if (typeof window.__loksewaImportQuestions !== 'function') {
      return setStatus('Main studio importer not found. Refresh the page.');
    }
    const title = ($('enSetTitle')?.value || '').trim() || 'English GK';
    const partLabel = ($('enPartLabel')?.value || '').trim() || `Part ${(enState.stats.batchesSent || 0) + 1}`;
    const voice = $('enVoice')?.value || 'Charon';

    const formatted = items.map(q => ({
      question: q.question,
      options: (q.options || []).slice(0, 4),
      answer: q.answer,
      imagePrompt: q.imagePrompt || '',
      explanation: q.explanation || '',
    }));

    try {
      const data = await api('/api/loksewa/english/mark-sent', {
        method: 'POST',
        body: JSON.stringify({
          ids: items.map(q => q.id),
          setName: `${title} (${partLabel})`,
          channel: appendToActive ? 'loksewa-main-append' : 'loksewa-main',
        }),
      });
      selectedIds.clear();
      if ($('enPartLabel')) delete $('enPartLabel').dataset.userEdited;
      applyState(data);

      await window.__loksewaImportQuestions({
        name: `🇬🇧 ${title} · ${partLabel}`,
        bannerTitle: title,
        lang: 'English',
        partLabel,
        voice,
        questions: formatted,
        appendToActive,
      });
    } catch (err) {
      setStatus(`❌ Failed to send to Main Studio: ${err.message}`);
    }
  }

  async function copyAsFacebookPost() {
    const items = getSelectedQuestionObjects();
    if (!items.length) return setStatus('Select at least 1 English question first.');
    const letters = ['A', 'B', 'C', 'D'];
    const lines = [
      items.length === 1
        ? '🧠 9 out of 10 people get this English question WRONG! Can you solve it? 👇'
        : `🧠 English Challenge (${items.length} Questions) — Can you score ${items.length}/${items.length}? 👇`,
      '',
    ];
    items.forEach((q, idx) => {
      lines.push(items.length > 1 ? `Q${idx + 1}. ${q.question}` : `❓ ${q.question}`);
      (q.options || []).forEach((opt, oi) => lines.push(`${letters[oi]}) ${opt}`));
      lines.push('');
    });
    lines.push('💬 Drop your answer(s) in the comments! (Answer key pinned below 👇)');
    lines.push('');
    lines.push('#EnglishGrammar #EnglishQuiz #Vocabulary #GrammarTest #BrainTeaser #LearnEnglish #QuizTime');
    lines.push('');
    lines.push('--- PINNED COMMENT (ANSWERS) ---');
    items.forEach((q, idx) => {
      const ansIdx = (q.options || []).indexOf(q.answer);
      const ansLetter = ansIdx >= 0 ? letters[ansIdx] : '';
      lines.push(`${items.length > 1 ? `Q${idx + 1}` : 'Answer'}: ${ansLetter}) ${q.answer} — ${q.explanation || ''}`);
    });

    await navigator.clipboard.writeText(lines.join('\n'));
    const mark = window.confirm(`Copied ${items.length} English question(s) + pinned answer comment to clipboard!\n\nMark these ${items.length} question(s) as SENT so you don't post them again?`);
    if (mark) {
      const title = ($('enSetTitle')?.value || '').trim() || 'Facebook Text Post';
      const data = await api('/api/loksewa/english/mark-sent', {
        method: 'POST',
        body: JSON.stringify({ ids: items.map(q => q.id), setName: `FB Post: ${title}`, channel: 'facebook-text' }),
      });
      selectedIds.clear();
      applyState(data);
    }
    setStatus(`📋 Copied ${items.length} question(s) formatted for Facebook + pinned answer comment ✓`);
  }

  async function generateMoreWithAi() {
    const btn = $('btnEnAiGenerate');
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳ Generating English MCQs...';
    const provider = $('enAiProvider')?.value || 'gemini-api';
    const topicId = $('enAiTopic')?.value || 'mixed';
    const count = Number($('enAiCount')?.value) || 15;
    const difficulty = $('enAiDiff')?.value || 'mixed';
    setStatus(`Generating ${count} brand-new zero-passage English MCQs via ${provider}...`);
    try {
      const data = await api('/api/loksewa/english/generate', {
        method: 'POST',
        body: JSON.stringify({ provider, topicId, count, difficulty }),
      });
      applyState(data);
      setStatus(`✓ Added ${data.addedCount} brand-new English MCQs to your bank! Total: ${enState.stats.total} (${enState.stats.unsent} unsent).`);
    } catch (err) {
      setStatus(`❌ AI Generation error: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }

  function wireEvents() {
    $('enFilterStatus')?.addEventListener('change', renderAll);
    $('enFilterTopic')?.addEventListener('change', renderAll);
    $('enFilterDiff')?.addEventListener('change', renderAll);
    $('enSearch')?.addEventListener('input', renderAll);
    $('enPartLabel')?.addEventListener('input', e => { e.target.dataset.userEdited = '1'; });
    $('enQuickCount')?.addEventListener('input', syncQuickButtonLabels);
    document.querySelectorAll('.en-count-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        if ($('enQuickCount')) $('enQuickCount').value = btn.dataset.n;
        syncQuickButtonLabels();
      });
    });

    $('btnEnPreviewRandom')?.addEventListener('click', () => {
      const picked = buildRandomUnsentSelection();
      if (!picked.length) return setStatus('⚠️ No unsent questions match that topic/difficulty filter!');
      selectedIds = new Set(picked.map(q => q.id));
      renderAll();
      setStatus(`🎲 Randomly picked ${picked.length} unsent question(s). Review below or click "Send Selected (${picked.length})"!`);
    });

    $('btnEnAutoSendNow')?.addEventListener('click', async () => {
      const picked = buildRandomUnsentSelection();
      if (!picked.length) return setStatus('⚠️ No unsent questions left for that filter! Expand the bank with AI or reset sent records.');
      selectedIds = new Set(picked.map(q => q.id));
      await sendSelectedToMainStudio(false);
    });

    $('btnEnAutoCopyFb')?.addEventListener('click', async () => {
      const picked = buildRandomUnsentSelection();
      if (!picked.length) return setStatus('⚠️ No unsent questions left for that filter!');
      selectedIds = new Set(picked.map(q => q.id));
      renderAll();
      await copyAsFacebookPost();
    });

    $('btnEnClearSel')?.addEventListener('click', () => { selectedIds.clear(); renderAll(); });

    $('btnEnSendNew')?.addEventListener('click', () => sendSelectedToMainStudio(false));
    $('btnEnSendAppend')?.addEventListener('click', () => sendSelectedToMainStudio(true));
    $('btnEnCopyFb')?.addEventListener('click', copyAsFacebookPost);
    $('btnEnMarkSentOnly')?.addEventListener('click', async () => {
      const items = getSelectedQuestionObjects();
      if (!items.length) return;
      const data = await api('/api/loksewa/english/mark-sent', {
        method: 'POST',
        body: JSON.stringify({ ids: items.map(q => q.id), setName: ($('enSetTitle')?.value || 'Manual Batch').trim(), channel: 'manual' }),
      });
      selectedIds.clear();
      applyState(data);
      setStatus(`✓ Marked ${items.length} question(s) as sent.`);
    });

    $('btnEnAiGenerate')?.addEventListener('click', generateMoreWithAi);
    $('btnEnRefresh')?.addEventListener('click', refreshEnglishState);
    $('btnEnResetSentAll')?.addEventListener('click', async () => {
      if (!window.confirm('Reset ALL sent records so every English question becomes Unsent again?')) return;
      const data = await api('/api/loksewa/english/unmark-sent', {
        method: 'POST',
        body: JSON.stringify({ resetAll: true }),
      });
      applyState(data);
      setStatus('↺ All sent records cleared.');
    });
  }

  window.__englishStudioOnTabOpen = () => {
    if (!loaded) refreshEnglishState();
    else renderAll();
  };

  window.initEnglishQuestionStudio = () => {
    wireEvents();
  };
})();
