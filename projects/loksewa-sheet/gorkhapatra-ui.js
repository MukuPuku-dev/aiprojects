(() => {
  const STORAGE_BASE_URL_KEY = 'loksewa_gorkhapatra_base_url_v1';
  const STORAGE_SELECTION_KEY = 'loksewa_gorkhapatra_selection_v1';
  const DEFAULT_BASE_URL = 'https://mukeshpokharel-testing.hf.space';
  const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const $ = id => document.getElementById(id);

  function toIsoDateUTC(dt) {
    return dt.toISOString().slice(0, 10);
  }

  function parseIsoDateUTC(str) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || '').trim());
    if (!m) return null;
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (Number.isNaN(dt.getTime()) || toIsoDateUTC(dt) !== m[0]) return null;
    return dt;
  }

  function getLatestWednesdayIso(refDate = new Date()) {
    const dt = new Date(Date.UTC(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()));
    const diff = (dt.getUTCDay() - 3 + 7) % 7;
    dt.setUTCDate(dt.getUTCDate() - diff);
    return toIsoDateUTC(dt);
  }

  function enforceWednesdayInput({ announce = true } = {}) {
    const inp = $('gpCustomDate');
    if (!inp) return '';
    const maxWed = getLatestWednesdayIso();
    inp.max = maxWed;
    const raw = (inp.value || '').trim();
    if (!raw) {
      inp.value = maxWed;
      return maxWed;
    }
    const dt = parseIsoDateUTC(raw);
    if (!dt) {
      inp.value = maxWed;
      if (announce) setStatus(`⚠️ Invalid date — reset to latest Wednesday (${maxWed}).`);
      return maxWed;
    }
    const day = dt.getUTCDay();
    if (day !== 3) {
      const diff = (day - 3 + 7) % 7;
      dt.setUTCDate(dt.getUTCDate() - diff);
      let snapped = toIsoDateUTC(dt);
      if (snapped > maxWed) snapped = maxWed;
      inp.value = snapped;
      if (announce) {
        setStatus(`⚠️ ${raw} is a ${WEEKDAY_NAMES[day]} — only Wednesdays are allowed. Snapped to Wednesday ${snapped}.`);
      }
      return snapped;
    }
    if (raw > maxWed) {
      inp.value = maxWed;
      if (announce) setStatus(`⚠️ Future date not allowed — reset to latest Wednesday (${maxWed}).`);
      return maxWed;
    }
    return raw;
  }

  function stepWednesday(deltaWeeks) {
    const inp = $('gpCustomDate');
    if (!inp) return;
    const cur = enforceWednesdayInput({ announce: false });
    const dt = parseIsoDateUTC(cur);
    if (!dt) return;
    dt.setUTCDate(dt.getUTCDate() + deltaWeeks * 7);
    const nextIso = toIsoDateUTC(dt);
    const maxWed = getLatestWednesdayIso();
    if (nextIso > maxWed) {
      inp.value = maxWed;
      setStatus(`📅 Already on the latest Wednesday (${maxWed}).`);
      return;
    }
    if (nextIso < '2020-01-01') return;
    inp.value = nextIso;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let datesList = []; // [{ date, nepali_date, count, saved, online, source, downloadedAt }]
  let usedMap = {};   // uid -> { usedAt, setName }
  let activeDate = null;
  let activeRecord = null; // { date, nepali_date, questions: [...] }
  let globalSearchResults = null; // null when viewing a single date, or array when searching all dates
  let selectedList = loadSelection(); // [{ uid, source_date, number, question, answer, detail }]
  let onlineChecked = false;
  let busy = false;

  function loadSelection() {
    try {
      const raw = localStorage.getItem(STORAGE_SELECTION_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(q => q && q.uid && q.question) : [];
    } catch {
      return [];
    }
  }

  function persistSelection() {
    try {
      localStorage.setItem(STORAGE_SELECTION_KEY, JSON.stringify(selectedList));
    } catch { /* ignore quota */ }
  }

  function getBaseUrl() {
    const val = ($('gpBaseUrl')?.value || '').trim();
    return val || DEFAULT_BASE_URL;
  }

  function saveBaseUrl() {
    try {
      localStorage.setItem(STORAGE_BASE_URL_KEY, getBaseUrl());
    } catch { /* ignore */ }
  }

  function setStatus(msg) {
    const el = $('gpStatus');
    if (el) el.textContent = msg;
  }

  function setBusy(flag) {
    busy = flag;
    const ids = [
      'btnGpCheckOnline',
      'btnGpSyncPool',
      'btnGpDownloadLatest',
      'btnGpDownloadCustomDate',
      'btnGpSendAi',
      'btnGpSendDirect'
    ];
    for (const id of ids) {
      const el = $(id);
      if (el) el.disabled = flag;
    }
    updateSendButtons();
  }

  function isSelected(uid) {
    return selectedList.some(item => item.uid === uid);
  }

  function toggleQuestionSelection(q) {
    const idx = selectedList.findIndex(item => item.uid === q.uid);
    if (idx >= 0) {
      selectedList.splice(idx, 1);
    } else {
      selectedList.push({
        uid: q.uid,
        source_date: q.source_date || activeDate || '',
        number: q.number || '',
        question: q.question,
        answer: q.answer || '',
        detail: q.detail || ''
      });
    }
    persistSelection();
    renderDatesList();
    renderQuestionsPane();
    renderBasket();
  }

  function countSelectedForDate(dateStr) {
    let c = 0;
    for (const item of selectedList) {
      if (item.source_date === dateStr) c += 1;
    }
    return c;
  }

  function updateStatsPills(poolStatus = null) {
    const savedCount = datesList.filter(d => d.saved).length;
    const onlineCount = datesList.filter(d => d.online).length;
    const pill = $('gpStatsPill');
    if (pill) {
      if (onlineChecked) {
        pill.textContent = `💾 ${savedCount} saved · ☁️ ${onlineCount} online${poolStatus?.total ? ` · ${poolStatus.total} pool Qs` : ''}`;
      } else {
        pill.textContent = `💾 ${savedCount} date(s) saved locally`;
      }
      pill.className = `pill ${savedCount > 0 ? 'ready' : 'warn'}`;
    }
    const selPill = $('gpSelectedPill');
    if (selPill) {
      const uniqDates = new Set(selectedList.map(s => s.source_date).filter(Boolean)).size;
      selPill.textContent = `${selectedList.length} picked (${uniqDates} date${uniqDates === 1 ? '' : 's'})`;
      selPill.className = `pill ${selectedList.length > 0 ? 'ready' : ''}`;
    }
  }

  function updateSendButtons() {
    const hasSel = selectedList.length > 0 && !busy;
    if ($('btnGpSendAi')) $('btnGpSendAi').disabled = !hasSel;
    if ($('btnGpSendDirect')) $('btnGpSendDirect').disabled = !hasSel;
    if ($('btnGpCopySelection')) $('btnGpCopySelection').disabled = selectedList.length === 0;
    if ($('btnGpTabularize')) $('btnGpTabularize').disabled = !hasSel;
    if ($('btnGpClearSelection')) $('btnGpClearSelection').disabled = selectedList.length === 0;
    if ($('btnGpUnselectAllTop')) {
      $('btnGpUnselectAllTop').disabled = selectedList.length === 0;
      $('btnGpUnselectAllTop').textContent = `☐ Unselect All (${selectedList.length})`;
    }
    if ($('btnGpShuffleSelection')) $('btnGpShuffleSelection').disabled = selectedList.length < 2;
  }

  function renderDatesList() {
    const wrap = $('gpDateList');
    if (!wrap) return;
    const filterMode = $('gpDateFilter')?.value || 'all';
    const filterText = ($('gpDateSearch')?.value || '').trim().toLowerCase();

    const filtered = datesList.filter(d => {
      if (filterMode === 'saved' && !d.saved) return false;
      if (filterMode === 'online' && d.saved) return false;
      if (filterText) {
        const hay = `${d.date} ${d.nepali_date || ''}`.toLowerCase();
        if (!hay.includes(filterText)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      wrap.innerHTML = `<div class="panel-sub" style="padding:12px;">${
        datesList.length
          ? 'No dates match this filter.'
          : 'No saved dates yet. Click <strong>Check Online Dates</strong> or <strong>Sync All QA Pool (JSON)</strong> above.'
      }</div>`;
      updateStatsPills();
      return;
    }

    wrap.innerHTML = '';
    for (const item of filtered) {
      const picked = countSelectedForDate(item.date);
      const row = document.createElement('div');
      row.className = `gp-date-row ${!globalSearchResults && activeDate === item.date ? 'active' : ''} ${item.saved ? 'saved' : 'online-only'}`;

      const info = document.createElement('button');
      info.type = 'button';
      info.className = 'gp-date-main';
      info.innerHTML = `
        <div class="gp-date-top">
          <strong>${escapeHtml(item.date)}</strong>
          ${picked > 0 ? `<span class="gp-picked-badge">${picked} picked</span>` : ''}
        </div>
        <div class="gp-date-meta">
          ${item.saved
            ? `<span class="gp-tag saved">✓ Saved · ${item.count ?? 0} Qs</span>`
            : `<span class="gp-tag online">☁ Online</span>`}
          ${item.nepali_date ? `<small>${escapeHtml(item.nepali_date)}</small>` : ''}
        </div>
      `;
      info.addEventListener('click', () => openDate(item.date, !item.saved));

      const acts = document.createElement('div');
      acts.className = 'gp-date-acts';
      if (item.saved) {
        const refBtn = document.createElement('button');
        refBtn.type = 'button';
        refBtn.className = 'ghost sm';
        refBtn.title = 'Re-download this Wednesday from online API';
        refBtn.textContent = '↻';
        refBtn.addEventListener('click', e => {
          e.stopPropagation();
          downloadDates([item.date], true);
        });
        acts.appendChild(refBtn);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'danger sm';
        delBtn.title = 'Delete local saved file for this date';
        delBtn.textContent = '✕';
        delBtn.addEventListener('click', e => {
          e.stopPropagation();
          deleteDate(item.date);
        });
        acts.appendChild(delBtn);
      } else {
        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'primary sm';
        dlBtn.title = 'Download & save this Wednesday locally';
        dlBtn.textContent = '⬇';
        dlBtn.addEventListener('click', e => {
          e.stopPropagation();
          downloadDates([item.date], false);
        });
        acts.appendChild(dlBtn);
      }

      row.appendChild(info);
      row.appendChild(acts);
      wrap.appendChild(row);
    }

    updateStatsPills();
  }

  function parseSearchTerms() {
    const raw = ($('gpQuestionSearch')?.value || '').trim();
    if (!raw) return [];
    return raw.split(/[,|]+/).map(s => s.trim()).filter(Boolean);
  }

  function highlightText(text, terms) {
    const safe = escapeHtml(text || '');
    if (!terms || !terms.length) return safe;
    const escapedTerms = terms
      .map(t => escapeHtml(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .filter(Boolean);
    if (!escapedTerms.length) return safe;
    const re = new RegExp(`(${escapedTerms.join('|')})`, 'gi');
    return safe.replace(re, '<mark class="gp-hl">$1</mark>');
  }

  function getVisibleQuestions() {
    const hideUsed = Boolean($('gpHideUsed')?.checked);
    const qOnly = Boolean($('gpSearchQuestionOnly')?.checked);
    const terms = parseSearchTerms().map(t => t.toLowerCase());
    const list = globalSearchResults !== null
      ? globalSearchResults
      : (Array.isArray(activeRecord?.questions) ? activeRecord.questions : []);

    return list.filter(q => {
      if (hideUsed && usedMap[q.uid]) return false;
      if (terms.length) {
        const hay = (qOnly
          ? `${q.question || ''}`
          : `${q.question || ''} ${q.answer || ''} ${q.detail || ''}`).toLowerCase();
        if (!terms.some(t => hay.includes(t))) return false;
      }
      return true;
    });
  }

  function updateQuickSelectButtons(visibleCount) {
    const selVisBtn = $('btnGpSelectAllVisible');
    const selAllBtn = $('btnGpSelectEntireDate');
    const terms = parseSearchTerms();
    if (selVisBtn) {
      selVisBtn.textContent = terms.length
        ? `☑ Select All ${visibleCount} Match${visibleCount === 1 ? '' : 'es'}`
        : `☑ Select All (${visibleCount})`;
      selVisBtn.disabled = visibleCount === 0;
    }
    if (selAllBtn) {
      const total = Array.isArray(activeRecord?.questions) ? activeRecord.questions.length : 0;
      selAllBtn.textContent = total ? `☑ Entire Paper (${total})` : '☑ Entire Paper';
      selAllBtn.disabled = total === 0;
    }
  }

  function renderQuestionsPane() {
    const titleEl = $('gpActiveDateTitle');
    const subEl = $('gpActiveDateSub');
    const listEl = $('gpQuestionList');
    if (!listEl) return;

    if (globalSearchResults !== null) {
      const qTerm = ($('gpQuestionSearch')?.value || '').trim();
      titleEl.textContent = `🔍 Search across all saved dates: "${qTerm}"`;
      const visible = getVisibleQuestions();
      subEl.textContent = `${visible.length} matching question(s). Click "Select All Matches" or pick individually.`;
      updateQuickSelectButtons(visible.length);
      renderQuestionItems(listEl, visible, true);
      return;
    }

    if (!activeRecord) {
      titleEl.textContent = 'Select a Wednesday date on the left';
      subEl.textContent = 'Click any saved date to browse its Q&A, or click an online date to download & save it locally.';
      updateQuickSelectButtons(0);
      listEl.innerHTML = `<div class="panel-sub" style="padding:18px; text-align:center;">No date selected yet.</div>`;
      return;
    }

    const visible = getVisibleQuestions();
    const terms = parseSearchTerms();
    titleEl.textContent = `📅 ${activeRecord.date}${activeRecord.nepali_date ? ` · ${activeRecord.nepali_date}` : ''}`;
    subEl.textContent = terms.length
      ? `🔍 ${visible.length} of ${activeRecord.questions.length} question(s) match "${terms.join(', ')}"`
      : `${visible.length} of ${activeRecord.questions.length} question(s) shown · Source: ${activeRecord.source || 'local'}`;
    updateQuickSelectButtons(visible.length);
    renderQuestionItems(listEl, visible, false);
  }

  function renderQuestionItems(container, items, showDateTag) {
    if (!items.length) {
      container.innerHTML = `<div class="panel-sub" style="padding:16px;">No questions match the current filter.</div>`;
      return;
    }
    const terms = parseSearchTerms();
    container.innerHTML = '';
    for (const q of items) {
      const checked = isSelected(q.uid);
      const usedInfo = usedMap[q.uid];

      const card = document.createElement('label');
      card.className = `gp-q-item ${checked ? 'selected' : ''} ${usedInfo ? 'used' : ''}`;

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = checked;
      cb.addEventListener('change', () => toggleQuestionSelection(q));

      const body = document.createElement('div');
      body.className = 'gp-q-body';

      const metaBits = [];
      metaBits.push(`<span class="gp-q-num">#${escapeHtml(q.number_nepali || q.number || '')}</span>`);
      if (showDateTag && q.source_date) {
        metaBits.push(`<span class="gp-tag saved">${escapeHtml(q.source_date)}</span>`);
      }
      if (usedInfo) {
        metaBits.push(`<span class="gp-tag used" title="Previously sent to: ${escapeHtml(usedInfo.setName || 'Video Studio')}">✓ Used</span>`);
      }

      body.innerHTML = `
        <div class="gp-q-top">${metaBits.join(' ')}</div>
        <div class="gp-q-text">${highlightText(q.question, terms)}</div>
        <div class="gp-q-ans"><strong>उत्तर:</strong> ${highlightText(q.answer || '(no answer parsed)', terms)}</div>
        ${q.detail ? `<div class="gp-q-detail">${highlightText(q.detail, terms)}</div>` : ''}
      `;

      card.appendChild(cb);
      card.appendChild(body);
      container.appendChild(card);
    }
  }

  function renderBasket() {
    const countEl = $('gpBasketCount');
    const listEl = $('gpBasketList');
    const nameInp = $('gpBasketSetName');
    const uniqDates = [...new Set(selectedList.map(s => s.source_date).filter(Boolean))];

    if (countEl) {
      countEl.textContent = `${selectedList.length} question(s) selected from ${uniqDates.length} date(s)`;
    }

    if (nameInp && !nameInp.dataset.userEdited) {
      if (!selectedList.length) {
        nameInp.value = '';
      } else if (uniqDates.length === 1) {
        nameInp.value = `गोरखापत्र ${uniqDates[0]}`;
      } else {
        nameInp.value = `गोरखापत्र संकलन (${uniqDates[0]} +${uniqDates.length - 1} dates)`;
      }
    }

    if (listEl) {
      if (!selectedList.length) {
        listEl.innerHTML = `<div class="panel-sub" style="padding:8px 0;">Check questions from any date(s) above to build your custom video batch.</div>`;
      } else {
        listEl.innerHTML = '';
        selectedList.forEach((item, idx) => {
          const row = document.createElement('div');
          row.className = 'gp-basket-row';
          row.innerHTML = `
            <span class="gp-q-num">${idx + 1}</span>
            <span class="gp-tag saved">${escapeHtml(item.source_date || 'N/A')}</span>
            <div class="gp-basket-text">
              <strong>${escapeHtml(item.question)}</strong>
              <small>उत्तर: ${escapeHtml(item.answer)}</small>
            </div>
            <div class="row" style="gap:4px; flex-shrink:0;">
              <button type="button" class="ghost sm" data-act="up" ${idx === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="ghost sm" data-act="down" ${idx === selectedList.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="danger sm" data-act="rm">✕</button>
            </div>
          `;
          row.querySelector('[data-act="up"]').addEventListener('click', () => {
            if (idx > 0) {
              [selectedList[idx - 1], selectedList[idx]] = [selectedList[idx], selectedList[idx - 1]];
              persistSelection();
              renderBasket();
            }
          });
          row.querySelector('[data-act="down"]').addEventListener('click', () => {
            if (idx < selectedList.length - 1) {
              [selectedList[idx + 1], selectedList[idx]] = [selectedList[idx], selectedList[idx + 1]];
              persistSelection();
              renderBasket();
            }
          });
          row.querySelector('[data-act="rm"]').addEventListener('click', () => {
            selectedList.splice(idx, 1);
            persistSelection();
            renderDatesList();
            renderQuestionsPane();
            renderBasket();
          });
          listEl.appendChild(row);
        });
      }
    }

    updateStatsPills();
    updateSendButtons();
  }

  async function loadDates({ online = false } = {}) {
    saveBaseUrl();
    setBusy(true);
    setStatus(online ? '🔄 Checking online Gorkhapatra dates & QA pool status...' : '📂 Loading saved Gorkhapatra dates...');
    try {
      const qs = new URLSearchParams();
      if (online) qs.set('online', '1');
      qs.set('baseUrl', getBaseUrl());
      const res = await fetch(`/api/loksewa/gorkhapatra/dates?${qs.toString()}`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not load Gorkhapatra dates.');

      datesList = Array.isArray(data.dates) ? data.dates : [];
      usedMap = data.usedMap || {};
      if (online) onlineChecked = true;
      updateStatsPills(data.poolStatus || null);
      renderDatesList();

      if (online) {
        setStatus(`✅ Found ${data.totalOnline ?? datesList.length} online Wednesday date(s) · ${data.totalSaved ?? 0} already saved locally.`);
      } else {
        setStatus(`📂 Loaded ${datesList.length} locally saved date(s). Click "Check Online Dates" or "Sync All QA Pool" to fetch more.`);
      }

      // Auto-open the newest saved date if nothing is active yet
      if (!activeDate) {
        const firstSaved = datesList.find(d => d.saved);
        if (firstSaved) {
          await openDate(firstSaved.date, false);
        }
      }
    } catch (err) {
      setStatus(`❌ ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function openDate(dateStr, autoDownload = false) {
    globalSearchResults = null;
    if ($('gpSearchAllDates')) $('gpSearchAllDates').checked = false;
    activeDate = dateStr;
    renderDatesList();

    if (autoDownload) {
      await downloadDates([dateStr], false);
      return;
    }

    try {
      const res = await fetch(`/api/loksewa/gorkhapatra/date?date=${encodeURIComponent(dateStr)}`);
      const data = await res.json();
      if (!data.ok) {
        if (res.status === 404) {
          await downloadDates([dateStr], false);
          return;
        }
        throw new Error(data.error || `Could not open ${dateStr}`);
      }
      activeRecord = data.record;
      usedMap = data.usedMap || usedMap;
      renderQuestionsPane();
    } catch (err) {
      setStatus(`❌ ${err.message}`);
    }
  }

  async function downloadDates(dates, overwrite = false) {
    saveBaseUrl();
    setBusy(true);
    setStatus(`⬇️ Downloading ${dates.length} Wednesday date(s) (${dates.slice(0, 3).join(', ')}${dates.length > 3 ? '...' : ''})...`);
    try {
      const res = await fetch('/api/loksewa/gorkhapatra/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: getBaseUrl(),
          dates,
          overwrite
        })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Download failed.');

      usedMap = data.usedMap || usedMap;
      mergeSavedDatesIntoList(data.savedDates || []);

      const dlCount = data.downloaded?.length || 0;
      const skCount = data.skipped?.length || 0;
      const errCount = data.errors?.length || 0;
      const errHint = errCount ? ` (${data.errors[0].date}: ${data.errors[0].error})` : '';
      setStatus(`✅ Downloaded ${dlCount} date(s), skipped ${skCount} cached${errCount ? `, ${errCount} failed${errHint}` : ''}.`);

      const openTarget = data.downloaded?.[0]?.date || dates[0];
      if (openTarget && !errCount) {
        activeDate = openTarget;
        if (data.downloaded?.[0]?.record) {
          activeRecord = data.downloaded[0].record;
          globalSearchResults = null;
          renderDatesList();
          renderQuestionsPane();
        } else {
          await openDate(openTarget, false);
        }
      } else {
        renderDatesList();
      }
    } catch (err) {
      setStatus(`❌ Download error: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  function mergeSavedDatesIntoList(savedDates) {
    const savedMap = new Map(savedDates.map(d => [d.date, d]));
    const existingMap = new Map(datesList.map(d => [d.date, d]));

    for (const [date, s] of savedMap.entries()) {
      const prev = existingMap.get(date);
      existingMap.set(date, {
        ...s,
        saved: true,
        online: prev ? Boolean(prev.online) : true
      });
    }
    for (const [date, prev] of existingMap.entries()) {
      if (!savedMap.has(date)) {
        if (prev.online) {
          existingMap.set(date, { ...prev, saved: false, count: null, downloadedAt: null });
        } else {
          existingMap.delete(date);
        }
      }
    }
    datesList = Array.from(existingMap.values()).sort((a, b) => b.date.localeCompare(a.date));
  }

  async function syncAllQuestionPool() {
    saveBaseUrl();
    setBusy(true);
    setStatus('📥 Syncing all Q&A JSON from /api/question-pool/questions and saving datewise...');
    try {
      const res = await fetch('/api/loksewa/gorkhapatra/sync-pool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: getBaseUrl(),
          overwrite: false
        })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Sync failed.');

      usedMap = data.usedMap || usedMap;
      mergeSavedDatesIntoList(data.savedDates || []);
      renderDatesList();
      setStatus(`✅ Synced ${data.totalFetched} Q&A items across ${data.totalDatesInPool} dates (${data.datesSaved} newly saved, ${data.datesSkipped} already cached)!`);

      if (!activeDate && datesList.length) {
        const firstSaved = datesList.find(d => d.saved);
        if (firstSaved) await openDate(firstSaved.date, false);
      }
    } catch (err) {
      setStatus(`❌ QA Pool sync error: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function downloadLatestMissing() {
    if (!onlineChecked) {
      await loadDates({ online: true });
    }
    const missing = datesList.filter(d => d.online && !d.saved).slice(0, 5).map(d => d.date);
    if (!missing.length) {
      setStatus('✅ All online dates are already downloaded and saved locally!');
      return;
    }
    await downloadDates(missing, false);
  }

  async function deleteDate(dateStr) {
    if (!confirm(`Delete locally saved Gorkhapatra questions for ${dateStr}?`)) return;
    try {
      const res = await fetch('/api/loksewa/gorkhapatra/delete-date', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: dateStr })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Delete failed.');
      mergeSavedDatesIntoList(data.savedDates || []);
      if (activeDate === dateStr) {
        activeDate = null;
        activeRecord = null;
      }
      renderDatesList();
      renderQuestionsPane();
      setStatus(`🗑 Deleted local cache for ${dateStr}.`);
    } catch (err) {
      setStatus(`❌ ${err.message}`);
    }
  }

  async function runGlobalSearch() {
    const query = ($('gpQuestionSearch')?.value || '').trim();
    const searchAll = Boolean($('gpSearchAllDates')?.checked);
    if (!searchAll) {
      globalSearchResults = null;
      renderQuestionsPane();
      return;
    }
    try {
      const res = await fetch(`/api/loksewa/gorkhapatra/search?q=${encodeURIComponent(query)}&limit=150`);
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Search failed.');
      globalSearchResults = Array.isArray(data.questions) ? data.questions : [];
      usedMap = data.usedMap || usedMap;
      renderQuestionsPane();
    } catch (err) {
      setStatus(`❌ Search error: ${err.message}`);
    }
  }

  async function markSelectedAsUsed(uids, setName) {
    try {
      const res = await fetch('/api/loksewa/gorkhapatra/mark-used', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uids, setName })
      });
      const data = await res.json();
      if (data.ok && data.usedMap) {
        usedMap = data.usedMap;
      }
    } catch { /* non-fatal */ }
  }

  async function sendSelectionToStudio(withAiOptions = false) {
    if (!selectedList.length) return;
    if (typeof window.__loksewaImportQuestions !== 'function') {
      setStatus('❌ Video Studio import hook is not ready.');
      return;
    }

    const customName = ($('gpBasketSetName')?.value || '').trim() || `गोरखापत्र संकलन (${selectedList.length} Qs)`;
    const appendToActive = Boolean($('gpAppendToActive')?.checked);
    const uids = selectedList.map(q => q.uid);

    if (!withAiOptions) {
      const directQuestions = selectedList.map((q, idx) => ({
        question: q.question,
        options: [q.answer || '', '', '', ''],
        answer: q.answer || '',
        imagePrompt: `Ultra-realistic DSLR editorial photograph representing Nepal current affairs Loksewa quiz item ${idx + 1}, natural lighting, crisp sharp focus, shallow depth of field, centered subject, no text, no letters, no numbers, no watermark`
      }));

      await markSelectedAsUsed(uids, customName);
      await window.__loksewaImportQuestions({
        name: `📰 ${customName}`,
        bannerTitle: customName.slice(0, 38),
        lang: 'Nepali',
        partLabel: 'भाग-१',
        voice: 'Kore',
        questions: directQuestions,
        appendToActive
      });

      setStatus(`✅ Sent ${directQuestions.length} Gorkhapatra question(s) directly to Video Studio!`);
      renderQuestionsPane();
      return;
    }

    const provider = $('gpEnrichProvider')?.value || 'gemini-api';
    setBusy(true);
    setStatus(`✨ Generating 3 realistic distractors + Google Flow photo prompts for ${selectedList.length} Gorkhapatra question(s) via ${provider}...`);
    try {
      const res = await fetch('/api/loksewa/gorkhapatra/enrich-mcq', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          questions: selectedList.map(q => ({
            question: q.question,
            answer: q.answer,
            source_date: q.source_date
          }))
        })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'AI option generation failed.');

      await markSelectedAsUsed(uids, customName);
      await window.__loksewaImportQuestions({
        name: `📰 ${customName}`,
        bannerTitle: data.bannerTitle || customName.slice(0, 38),
        lang: 'Nepali',
        partLabel: 'भाग-१',
        voice: 'Kore',
        questions: data.questions,
        appendToActive
      });

      setStatus(`✅ Enriched & sent ${data.questions.length} Gorkhapatra MCQ(s) to Video Studio!`);
      renderQuestionsPane();
    } catch (err) {
      setStatus(`❌ AI enrichment error: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  function initGorkhapatraManager() {
    if (!$('modeGorkhapatra')) return;

    const savedUrl = localStorage.getItem(STORAGE_BASE_URL_KEY);
    if ($('gpBaseUrl')) {
      $('gpBaseUrl').value = savedUrl || DEFAULT_BASE_URL;
      $('gpBaseUrl').addEventListener('change', saveBaseUrl);
    }

    $('btnGpCheckOnline')?.addEventListener('click', () => loadDates({ online: true }));
    $('btnGpSyncPool')?.addEventListener('click', syncAllQuestionPool);
    $('btnGpDownloadLatest')?.addEventListener('click', downloadLatestMissing);

    if ($('gpCustomDate')) {
      const latestWed = getLatestWednesdayIso();
      $('gpCustomDate').max = latestWed;
      $('gpCustomDate').value = latestWed;
      $('gpCustomDate').addEventListener('change', () => enforceWednesdayInput({ announce: true }));
    }
    $('btnGpPrevWed')?.addEventListener('click', () => stepWednesday(-1));
    $('btnGpNextWed')?.addEventListener('click', () => stepWednesday(1));
    $('btnGpDownloadCustomDate')?.addEventListener('click', () => {
      const wed = enforceWednesdayInput({ announce: true });
      if (!wed) return;
      downloadDates([wed], false);
    });

    $('gpDateFilter')?.addEventListener('change', renderDatesList);
    $('gpDateSearch')?.addEventListener('input', renderDatesList);
    $('gpHideUsed')?.addEventListener('change', renderQuestionsPane);

    let searchTimer = null;
    $('gpQuestionSearch')?.addEventListener('input', () => {
      if ($('gpSearchAllDates')?.checked) {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(runGlobalSearch, 250);
      } else {
        renderQuestionsPane();
      }
    });
    $('gpSearchAllDates')?.addEventListener('change', runGlobalSearch);

    $('btnGpSelectAllVisible')?.addEventListener('click', () => {
      const visible = getVisibleQuestions();
      for (const q of visible) {
        if (!isSelected(q.uid)) {
          selectedList.push({
            uid: q.uid,
            source_date: q.source_date || activeDate || '',
            number: q.number || '',
            question: q.question,
            answer: q.answer || '',
            detail: q.detail || ''
          });
        }
      }
      persistSelection();
      renderDatesList();
      renderQuestionsPane();
      renderBasket();
    });

    $('btnGpClearSearch')?.addEventListener('click', () => {
      if ($('gpQuestionSearch')) $('gpQuestionSearch').value = '';
      globalSearchResults = null;
      renderQuestionsPane();
    });

    $('gpSearchQuestionOnly')?.addEventListener('change', renderQuestionsPane);

    $('btnGpSelectEntireDate')?.addEventListener('click', () => {
      const allQs = Array.isArray(activeRecord?.questions) ? activeRecord.questions : [];
      if (!allQs.length) return;
      const hideUsed = Boolean($('gpHideUsed')?.checked);
      let added = 0;
      for (const q of allQs) {
        if (hideUsed && usedMap[q.uid]) continue;
        if (!isSelected(q.uid)) {
          selectedList.push({
            uid: q.uid,
            source_date: q.source_date,
            number: q.number,
            number_nepali: q.number_nepali || '',
            question: q.question,
            answer: q.answer,
            detail: q.detail || ''
          });
          added += 1;
        }
      }
      persistSelection();
      renderDatesList();
      renderQuestionsPane();
      renderBasket();
      setStatus(`☑ Selected entire paper (${activeRecord.date}): +${added} question(s) added. Uncheck any you want to remove.`);
    });

    $('btnGpDeselectAllVisible')?.addEventListener('click', () => {
      const visibleUids = new Set(getVisibleQuestions().map(q => q.uid));
      selectedList = selectedList.filter(item => !visibleUids.has(item.uid));
      persistSelection();
      renderDatesList();
      renderQuestionsPane();
      renderBasket();
    });

    $('gpBasketSetName')?.addEventListener('input', () => {
      $('gpBasketSetName').dataset.userEdited = '1';
    });

    $('btnGpShuffleSelection')?.addEventListener('click', () => {
      if (selectedList.length < 2) return;
      const firstUid = selectedList[0].uid;
      for (let i = selectedList.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [selectedList[i], selectedList[j]] = [selectedList[j], selectedList[i]];
      }
      if (selectedList[0].uid === firstUid) {
        const swapIdx = 1 + Math.floor(Math.random() * (selectedList.length - 1));
        [selectedList[0], selectedList[swapIdx]] = [selectedList[swapIdx], selectedList[0]];
      }
      persistSelection();
      renderBasket();
      setStatus(`🔀 Shuffled ${selectedList.length} selected questions.`);
    });

    function clearAllSelection() {
      if (!selectedList.length) return;
      const count = selectedList.length;
      selectedList = [];
      if ($('gpBasketSetName')) delete $('gpBasketSetName').dataset.userEdited;
      persistSelection();
      renderDatesList();
      renderQuestionsPane();
      renderBasket();
      setStatus(`☐ Unselected all ${count} picked question(s) across all dates.`);
    }

    $('btnGpClearSelection')?.addEventListener('click', clearAllSelection);
    $('btnGpUnselectAllTop')?.addEventListener('click', clearAllSelection);

    $('btnGpCopySelection')?.addEventListener('click', async () => {
      if (!selectedList.length || !window.LoksewaTabular) return;
      const customName = ($('gpBasketSetName')?.value || '').trim() || `गोरखापत्र संकलन (${selectedList.length} Qs)`;
      const res = await window.LoksewaTabular.copyQaText(selectedList, customName);
      if (res.ok) setStatus(`📋 Copied ${res.count} selected Gorkhapatra Q&A item(s) to clipboard!`);
    });

    $('btnGpTabularize')?.addEventListener('click', () => {
      if (!selectedList.length || !window.LoksewaTabular) return;
      const customName = ($('gpBasketSetName')?.value || '').trim() || `गोरखापत्र तालिका (${selectedList.length} Qs)`;
      const provider = $('gpEnrichProvider')?.value || 'gemini-api';
      window.LoksewaTabular.open({
        items: selectedList,
        title: customName,
        provider,
        autoGenerate: false
      });
    });

    $('btnGpSendAi')?.addEventListener('click', () => sendSelectionToStudio(true));
    $('btnGpSendDirect')?.addEventListener('click', () => sendSelectionToStudio(false));

    renderBasket();
    loadDates({ online: false });
  }

  window.initGorkhapatraManager = initGorkhapatraManager;
  window.__gorkhapatraOnTabOpen = () => {
    if (!onlineChecked && datesList.length === 0) {
      loadDates({ online: true });
    }
  };
})();
