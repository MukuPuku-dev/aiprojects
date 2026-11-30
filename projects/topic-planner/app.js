(() => {
  const $ = sel => document.querySelector(sel);
  const $$ = sel => [...document.querySelectorAll(sel)];

  const STATE = {
    statuses: [],
    formatPresets: { youtube: [], facebook: [] },
    channels: [],
    topics: [],
    platformFilter: 'all',
    selectedChannelId: '',
    activeTab: 'generator',
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),
    previewCandidates: [],
    previewChannelId: '',
    previewProvider: 'gemini-api',
    previewMode: 'batch'
  };

  const KANBAN_STATUSES = ['idea', 'planned', 'scripting', 'production', 'ready', 'published'];

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function log(msg) {
    const box = $('#activityLog');
    if (!box) return;
    const t = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    box.textContent = `[${t}] ${msg}\n${box.textContent}`.slice(0, 8000);
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3400);
  }

  async function api(path, opts = {}) {
    const res = await fetch(`/api/topic-planner${path}`, {
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts
    });
    const json = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!res.ok || json.ok === false) {
      throw new Error(json.error || `Request failed (${res.status})`);
    }
    return json;
  }

  function getChannel(id) {
    return STATE.channels.find(c => c.id === id) || null;
  }

  function filteredChannels() {
    if (STATE.platformFilter === 'all') return STATE.channels;
    return STATE.channels.filter(c => c.platform === STATE.platformFilter);
  }

  function scopedTopics() {
    let list = STATE.topics.filter(t => t.status !== 'archived');
    if (STATE.selectedChannelId) {
      list = list.filter(t => t.channelId === STATE.selectedChannelId);
    } else if (STATE.platformFilter !== 'all') {
      const allowed = new Set(filteredChannels().map(c => c.id));
      list = list.filter(t => allowed.has(t.channelId));
    }
    return list;
  }

  function checklistCount(t) {
    const c = t.checklist || {};
    return ['hookLocked', 'scriptDone', 'visualsReady', 'thumbnailReady', 'captionReady', 'uploaded']
      .filter(k => Boolean(c[k])).length;
  }

  function todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // ============================================================================
  // RENDERING
  // ============================================================================
  function renderAll() {
    renderSidebar();
    renderKpis();
    renderChannelBanner();
    renderGeneratorControls();
    renderBoardFilters();
    renderKanban();
    renderCalendar();
    renderTable();
  }

  function renderSidebar() {
    const list = filteredChannels();
    $('#channelCountBadge').textContent = STATE.channels.length;
    $('#allTopicsCount').textContent = STATE.topics.filter(t => t.status !== 'archived').length;
    $('#btnSelectAllChannels').classList.toggle('active', !STATE.selectedChannelId);

    const container = $('#channelList');
    if (!list.length) {
      container.innerHTML = `<div class="empty-hint">No ${STATE.platformFilter === 'all' ? 'channels or pages' : STATE.platformFilter} added yet.<br>Click <strong>+ Add YouTube / Facebook</strong> below.</div>`;
      return;
    }

    container.innerHTML = list.map(ch => {
      const count = STATE.topics.filter(t => t.channelId === ch.id && t.status !== 'archived').length;
      const active = STATE.selectedChannelId === ch.id ? ' active' : '';
      const badge = ch.platform === 'youtube' ? '▶ YT' : 'f FB';
      return `
        <div class="channel-item${active}" data-ch-id="${esc(ch.id)}">
          <span class="ch-dot" style="background:${esc(ch.color || (ch.platform === 'youtube' ? '#ef4444' : '#3b82f6'))}"></span>
          <div class="ch-meta">
            <strong>${esc(ch.name)}</strong>
            <small>${badge} · ${esc(ch.niche || ch.handle || ch.language || 'General')}</small>
          </div>
          <span class="count-pill">${count}</span>
          <button type="button" class="ch-edit-mini" data-edit-ch="${esc(ch.id)}" title="Edit channel profile">✎</button>
        </div>
      `;
    }).join('');
  }

  function renderKpis() {
    const topics = scopedTopics();
    $('#kpiChannels').textContent = STATE.selectedChannelId ? '1' : filteredChannels().length;
    $('#kpiIdeas').textContent = topics.filter(t => t.status === 'idea').length;
    $('#kpiScheduled').textContent = topics.filter(t => Boolean(t.scheduledDate) && t.status !== 'published').length;
    $('#kpiProduction').textContent = topics.filter(t => ['scripting', 'production', 'ready'].includes(t.status)).length;
    $('#kpiPublished').textContent = topics.filter(t => t.status === 'published').length;
  }

  function renderChannelBanner() {
    const banner = $('#channelBanner');
    const ch = getChannel(STATE.selectedChannelId);
    if (!ch) {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    const tag = $('#cbPlatform');
    tag.textContent = ch.platform === 'youtube' ? '▶ YOUTUBE CHANNEL' : 'f FACEBOOK PAGE';
    tag.className = `platform-tag ${ch.platform}`;
    $('#cbName').textContent = ch.name + (ch.handle ? ` (${ch.handle})` : '');
    $('#cbMeta').textContent = [ch.niche, ch.language, ch.cadence, ch.postingDays?.length ? ch.postingDays.join('/') : '']
      .filter(Boolean).join(' · ');
    $('#cbPillars').innerHTML = (ch.pillars || []).map(p => `<span class="pillar-chip">${esc(p)}</span>`).join('');
    const wsLink = $('#cbWorkspaceLink');
    if (ch.linkedWorkspace) {
      wsLink.href = `../${encodeURIComponent(ch.linkedWorkspace)}/index.html`;
      wsLink.hidden = false;
    } else {
      wsLink.hidden = true;
    }
  }

  function renderGeneratorControls() {
    const sel = $('#genChannel');
    const prev = sel.value || STATE.selectedChannelId;
    if (!STATE.channels.length) {
      sel.innerHTML = `<option value="">— Add a Channel or Page first —</option>`;
    } else {
      sel.innerHTML = STATE.channels.map(ch =>
        `<option value="${esc(ch.id)}">${ch.platform === 'youtube' ? '▶' : 'f'} ${esc(ch.name)}</option>`
      ).join('');
      if (STATE.selectedChannelId && getChannel(STATE.selectedChannelId)) {
        sel.value = STATE.selectedChannelId;
      } else if (prev && getChannel(prev)) {
        sel.value = prev;
      }
    }
    updateGeneratorDatalists();
  }

  function updateGeneratorDatalists() {
    const ch = getChannel($('#genChannel').value);
    const pillars = ch?.pillars || [];
    const formats = ch ? [...new Set([...(ch.formats || []), ...(STATE.formatPresets[ch.platform] || [])])] : [];
    $('#pillarDatalist').innerHTML = pillars.map(p => `<option value="${esc(p)}"></option>`).join('');
    $('#formatDatalist').innerHTML = formats.map(f => `<option value="${esc(f)}"></option>`).join('');
  }

  function renderBoardFilters() {
    const topics = scopedTopics();
    const pillars = [...new Set(topics.map(t => t.pillar).filter(Boolean))].sort();
    const sel = $('#filterPillar');
    const cur = sel.value;
    sel.innerHTML = `<option value="">All Pillars</option>` + pillars.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
    if (pillars.includes(cur)) sel.value = cur;

    const tblStatus = $('#tableStatusFilter');
    if (tblStatus && tblStatus.options.length <= 1) {
      tblStatus.innerHTML = `<option value="">All Statuses</option>` + STATE.statuses.map(s =>
        `<option value="${esc(s.id)}">${s.emoji} ${esc(s.label)}</option>`
      ).join('');
    }
  }

  function getBoardFilteredTopics() {
    const q = ($('#filterSearch')?.value || '').trim().toLowerCase();
    const prio = $('#filterPriority')?.value || '';
    const pillar = $('#filterPillar')?.value || '';
    const prov = $('#filterProvider')?.value || '';
    return scopedTopics().filter(t => {
      if (prio && t.priority !== prio) return false;
      if (pillar && t.pillar !== pillar) return false;
      if (prov && t.aiProvider !== prov) return false;
      if (q) {
        const hay = `${t.title} ${t.hook} ${t.angle} ${t.pillar} ${t.format} ${(t.hashtags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderKanban() {
    const board = $('#kanbanBoard');
    const topics = getBoardFilteredTopics();
    board.innerHTML = KANBAN_STATUSES.map((stId, colIdx) => {
      const st = STATE.statuses.find(s => s.id === stId) || { id: stId, label: stId, emoji: '•' };
      const colTopics = topics.filter(t => t.status === stId);
      const cards = colTopics.map(t => {
        const ch = getChannel(t.channelId);
        const color = ch?.color || (ch?.platform === 'youtube' ? '#ef4444' : '#3b82f6');
        const plat = ch?.platform === 'youtube' ? '▶' : 'f';
        const checks = checklistCount(t);
        return `
          <article class="topic-card" style="border-left-color:${esc(color)}" data-open-topic="${esc(t.id)}">
            <div class="tc-head">
              <span>${plat} ${esc(ch?.name || 'Channel')}</span>
              <span>${t.viralScore ? `🔥 ${t.viralScore}` : ''}</span>
            </div>
            <h4 class="tc-title">${esc(t.title)}</h4>
            ${t.hook ? `<p class="tc-hook">${esc(t.hook)}</p>` : ''}
            <div class="tc-tags">
              ${t.scheduledDate ? `<span class="mini-tag date">📅 ${esc(t.scheduledDate)}</span>` : ''}
              ${t.pillar ? `<span class="mini-tag">${esc(t.pillar)}</span>` : ''}
              ${t.priority === 'high' ? `<span class="mini-tag high">HIGH</span>` : ''}
            </div>
            <div class="tc-foot">
              <span>✓ ${checks}/6 · ${esc(t.aiProvider || 'manual')}</span>
              <div class="tc-move">
                ${colIdx > 0 ? `<button type="button" data-move-topic="${esc(t.id)}" data-move-to="${KANBAN_STATUSES[colIdx - 1]}" title="Move left">←</button>` : ''}
                ${colIdx < KANBAN_STATUSES.length - 1 ? `<button type="button" data-move-topic="${esc(t.id)}" data-move-to="${KANBAN_STATUSES[colIdx + 1]}" title="Move right">→</button>` : ''}
              </div>
            </div>
          </article>
        `;
      }).join('');
      return `
        <div class="kanban-col">
          <div class="kanban-col-head">
            <span>${st.emoji} ${esc(st.label)}</span>
            <span class="badge">${colTopics.length}</span>
          </div>
          ${cards || `<div class="empty-hint" style="padding:16px 8px;font-size:12px;">No topics</div>`}
        </div>
      `;
    }).join('');
  }

  function renderCalendar() {
    const year = STATE.calYear;
    const month = STATE.calMonth;
    const first = new Date(year, month, 1);
    const label = first.toLocaleString('en-US', { month: 'long', year: 'numeric' });
    $('#calMonthLabel').textContent = label;

    // Start grid on Monday
    const startWeekday = (first.getDay() + 6) % 7;
    const gridStart = new Date(year, month, 1 - startWeekday);
    const topics = scopedTopics();
    const byDate = new Map();
    for (const t of topics) {
      if (!t.scheduledDate) continue;
      if (!byDate.has(t.scheduledDate)) byDate.set(t.scheduledDate, []);
      byDate.get(t.scheduledDate).push(t);
    }

    const today = todayIso();
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const other = d.getMonth() !== month ? ' other-month' : '';
      const isToday = iso === today ? ' today' : '';
      const items = byDate.get(iso) || [];
      const pills = items.map(t => {
        const ch = getChannel(t.channelId);
        const color = ch?.color || (ch?.platform === 'youtube' ? '#ef4444' : '#3b82f6');
        const icon = ch?.platform === 'youtube' ? '▶' : 'f';
        return `<div class="cal-pill" style="border-left-color:${esc(color)}" data-open-topic="${esc(t.id)}" title="${esc(t.title)} (${esc(ch?.name || '')})">${icon} ${esc(t.title)}</div>`;
      }).join('');
      cells.push(`
        <div class="cal-cell${other}${isToday}">
          <div class="cal-day-head">
            <span>${d.getDate()}</span>
            <button type="button" class="cal-add-btn" data-cal-add="${iso}" title="Add topic on ${iso}">+</button>
          </div>
          ${pills}
        </div>
      `);
    }
    $('#calendarGrid').innerHTML = cells.join('');

    const unsched = topics.filter(t => !t.scheduledDate && t.status !== 'published');
    $('#unscheduledCount').textContent = unsched.length;
    $('#unscheduledList').innerHTML = unsched.length
      ? unsched.map(t => {
          const ch = getChannel(t.channelId);
          return `
            <div class="unsched-item">
              <strong data-open-topic="${esc(t.id)}">${esc(t.title)}</strong>
              <small class="muted">${ch?.platform === 'youtube' ? '▶' : 'f'} ${esc(ch?.name || '')} · ${esc(t.pillar || t.status)}</small>
              <input type="date" data-quick-schedule="${esc(t.id)}" title="Pick a date to schedule" />
            </div>
          `;
        }).join('')
      : `<div class="empty-hint">All active topics are scheduled!</div>`;
  }

  function renderTable() {
    const q = ($('#tableSearch')?.value || '').trim().toLowerCase();
    const stFilter = $('#tableStatusFilter')?.value || '';
    let rows = STATE.topics.filter(t => {
      if (STATE.selectedChannelId && t.channelId !== STATE.selectedChannelId) return false;
      if (!STATE.selectedChannelId && STATE.platformFilter !== 'all') {
        const ch = getChannel(t.channelId);
        if (!ch || ch.platform !== STATE.platformFilter) return false;
      }
      if (stFilter && t.status !== stFilter) return false;
      if (q) {
        const hay = `${t.title} ${t.hook} ${t.pillar} ${t.format}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    $('#tableCount').textContent = rows.length;
    const tbody = $('#topicsTableBody');
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8"><div class="empty-hint">No topics match this filter yet.</div></td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map(t => {
      const ch = getChannel(t.channelId);
      const statusOpts = STATE.statuses.map(s =>
        `<option value="${esc(s.id)}"${s.id === t.status ? ' selected' : ''}>${s.emoji} ${esc(s.label)}</option>`
      ).join('');
      return `
        <tr>
          <td>
            <span class="platform-tag ${esc(ch?.platform || 'youtube')}">${ch?.platform === 'facebook' ? 'FB' : 'YT'}</span>
            <div style="margin-top:4px;font-weight:600;font-size:12px;">${esc(ch?.name || '—')}</div>
          </td>
          <td>
            <strong style="cursor:pointer" data-open-topic="${esc(t.id)}">${esc(t.title)}</strong>
            ${t.hook ? `<div class="muted small">${esc(t.hook.slice(0, 110))}</div>` : ''}
          </td>
          <td>
            <div>${esc(t.pillar || '—')}</div>
            <small class="muted">${esc(t.format || '')}</small>
          </td>
          <td><select data-inline-status="${esc(t.id)}">${statusOpts}</select></td>
          <td><input type="date" value="${esc(t.scheduledDate || '')}" data-inline-date="${esc(t.id)}" /></td>
          <td><strong>${t.viralScore || '—'}</strong></td>
          <td><small class="muted">${esc(t.aiProvider || 'manual')}</small></td>
          <td>
            <div class="inline-row">
              <button type="button" class="btn btn-secondary btn-sm" data-open-topic="${esc(t.id)}">Edit</button>
              <button type="button" class="btn btn-danger btn-sm" data-del-topic="${esc(t.id)}">✕</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderPreviewCandidates() {
    const card = $('#previewCard');
    const list = STATE.previewCandidates;
    if (!list.length) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    $('#previewCount').textContent = list.length;
    $('#previewList').innerHTML = list.map((item, idx) => `
      <div class="preview-item selected" data-prev-idx="${idx}">
        <div class="preview-top">
          <label>
            <input type="checkbox" class="prev-check" data-idx="${idx}" checked />
            <span>${esc(item.title)}</span>
          </label>
          <span class="score-badge">🔥 ${item.viralScore || 75}</span>
        </div>
        <div class="preview-meta">
          ${item.scheduledDate ? `<span class="mini-tag date">📅 ${esc(item.scheduledDate)}</span>` : ''}
          ${item.pillar ? `<span class="mini-tag">${esc(item.pillar)}</span>` : ''}
          ${item.format ? `<span class="mini-tag">${esc(item.format)}</span>` : ''}
          <span class="mini-tag">${esc(item.priority || 'medium').toUpperCase()}</span>
        </div>
        ${item.hook ? `<p class="preview-hook"><strong>Hook:</strong> ${esc(item.hook)}</p>` : ''}
        ${item.angle ? `<p class="preview-sub"><strong>Angle:</strong> ${esc(item.angle)}</p>` : ''}
        ${item.thumbnailConcept ? `<p class="preview-sub"><strong>Thumb:</strong> ${esc(item.thumbnailConcept)}</p>` : ''}
      </div>
    `).join('');
  }

  // ============================================================================
  // CHANNEL MODAL
  // ============================================================================
  function openChannelModal(channelId = '') {
    const ch = channelId ? getChannel(channelId) : null;
    $('#channelModalTitle').textContent = ch ? `Edit ${ch.name}` : 'Add YouTube Channel or Facebook Page';
    $('#chId').value = ch?.id || '';
    $('#chPlatform').value = ch?.platform || (STATE.platformFilter === 'facebook' ? 'facebook' : 'youtube');
    $('#chColor').value = ch?.color || ($('#chPlatform').value === 'youtube' ? '#ef4444' : '#3b82f6');
    $('#chName').value = ch?.name || '';
    $('#chHandle').value = ch?.handle || '';
    $('#chUrl').value = ch?.url || '';
    $('#chNiche').value = ch?.niche || '';
    $('#chAudience').value = ch?.audience || '';
    $('#chLanguage').value = ch?.language || 'Nepali / English';
    $('#chTone').value = ch?.tone || 'Engaging, clear, high-retention';
    $('#chPillars').value = (ch?.pillars || []).join(', ');
    $('#chFormats').value = (ch?.formats || STATE.formatPresets[$('#chPlatform').value]?.slice(0, 2) || []).join(', ');
    $('#chCadence').value = ch?.cadence || '3x per week';
    $('#chDefaultTime').value = ch?.defaultTime || '18:00';
    $('#chLinkedWorkspace').value = ch?.linkedWorkspace || '';
    $('#chBrandRules').value = ch?.brandRules || '';

    const days = new Set(ch?.postingDays || ['Mon', 'Wed', 'Fri']);
    $$('#chDays input[type="checkbox"]').forEach(cb => { cb.checked = days.has(cb.value); });
    $('#btnDeleteChannel').hidden = !ch;
    $('#channelModal').hidden = false;
  }

  // ============================================================================
  // TOPIC DRAWER
  // ============================================================================
  function openTopicDrawer(topicId = '', presetDate = '') {
    if (!STATE.channels.length) {
      showToast('Add a YouTube Channel or Facebook Page first!');
      openChannelModal();
      return;
    }
    const topic = topicId ? STATE.topics.find(t => t.id === topicId) : null;
    $('#topicDrawerTitle').textContent = topic ? 'Edit Topic Brief' : 'New Planned Topic';
    $('#topicDrawerSub').textContent = topic ? `Created ${topic.createdAt.slice(0, 10)} · Source: ${topic.aiProvider}` : 'Plan a single topic manually or expand it with AI';

    $('#tpChannel').innerHTML = STATE.channels.map(ch =>
      `<option value="${esc(ch.id)}">${ch.platform === 'youtube' ? '▶' : 'f'} ${esc(ch.name)}</option>`
    ).join('');
    $('#tpStatus').innerHTML = STATE.statuses.map(s =>
      `<option value="${esc(s.id)}">${s.emoji} ${esc(s.label)}</option>`
    ).join('');

    $('#tpId').value = topic?.id || '';
    $('#tpChannel').value = topic?.channelId || STATE.selectedChannelId || STATE.channels[0].id;
    $('#tpStatus').value = topic?.status || (presetDate ? 'planned' : 'idea');
    $('#tpTitle').value = topic?.title || '';
    $('#tpAltTitles').value = (topic?.altTitles || []).join('\n');
    $('#tpPriority').value = topic?.priority || 'medium';
    $('#tpViralScore').value = topic?.viralScore ?? 75;
    $('#tpDate').value = topic?.scheduledDate || presetDate || '';
    $('#tpTime').value = topic?.scheduledTime || getChannel($('#tpChannel').value)?.defaultTime || '18:00';
    $('#tpPillar').value = topic?.pillar || '';
    $('#tpFormat').value = topic?.format || getChannel($('#tpChannel').value)?.formats?.[0] || '';
    $('#tpHook').value = topic?.hook || '';
    $('#tpAngle').value = topic?.angle || '';
    $('#tpThumbnail').value = topic?.thumbnailConcept || '';
    $('#tpOutline').value = topic?.outline || '';
    $('#tpCaption').value = topic?.caption || '';
    $('#tpHashtags').value = (topic?.hashtags || []).join(', ');
    $('#tpKeywords').value = (topic?.keywords || []).join(', ');
    $('#tpCta').value = topic?.cta || '';
    $('#tpRefs').value = (topic?.referenceUrls || []).join('\n');
    $('#tpNotes').value = topic?.notes || '';

    const chk = topic?.checklist || {};
    $('#chkHook').checked = Boolean(chk.hookLocked);
    $('#chkScript').checked = Boolean(chk.scriptDone);
    $('#chkVisuals').checked = Boolean(chk.visualsReady);
    $('#chkThumb').checked = Boolean(chk.thumbnailReady);
    $('#chkCaption').checked = Boolean(chk.captionReady);
    $('#chkUploaded').checked = Boolean(chk.uploaded);

    const critBox = $('#drawerCritiqueBox');
    if (topic?.aiCritique) {
      critBox.textContent = topic.aiCritique;
      critBox.hidden = false;
    } else {
      critBox.hidden = true;
    }

    $('#topicAiBar').hidden = !topic;
    $('#btnDeleteTopic').hidden = !topic;

    const otherChannels = STATE.channels.filter(c => c.id !== $('#tpChannel').value);
    const crossBox = $('#crossPostBox');
    if (topic && otherChannels.length) {
      $('#tpDuplicateTarget').innerHTML = otherChannels.map(ch =>
        `<option value="${esc(ch.id)}">${ch.platform === 'youtube' ? '▶' : 'f'} ${esc(ch.name)}</option>`
      ).join('');
      crossBox.hidden = false;
    } else {
      crossBox.hidden = true;
    }

    $('#topicDrawerBackdrop').hidden = false;
  }

  function closeTopicDrawer() {
    $('#topicDrawerBackdrop').hidden = true;
  }

  // ============================================================================
  // EVENT WIRING
  // ============================================================================
  async function loadState() {
    try {
      const res = await api('/state');
      STATE.statuses = res.statuses || [];
      STATE.formatPresets = res.formatPresets || { youtube: [], facebook: [] };
      STATE.channels = res.data?.channels || [];
      STATE.topics = res.data?.topics || [];
      renderAll();
      log(`Loaded ${STATE.channels.length} channel(s) & ${STATE.topics.length} topic(s).`);
    } catch (err) {
      log(`Error loading state: ${err.message}`);
      showToast(`Load failed: ${err.message}`);
    }
  }

  function bindEvents() {
    $('#genStartDate').value = todayIso();

    // Tabs
    $$('.step-tabs .tab').forEach(btn => {
      btn.addEventListener('click', () => {
        STATE.activeTab = btn.dataset.tab;
        $$('.step-tabs .tab').forEach(b => b.classList.toggle('active', b === btn));
        $$('.panel').forEach(p => p.classList.toggle('active', p.id === `tab-${STATE.activeTab}`));
      });
    });

    // Platform filter pills
    $$('.platform-pills .pill').forEach(btn => {
      btn.addEventListener('click', () => {
        STATE.platformFilter = btn.dataset.platform;
        if (STATE.selectedChannelId) {
          const ch = getChannel(STATE.selectedChannelId);
          if (ch && STATE.platformFilter !== 'all' && ch.platform !== STATE.platformFilter) {
            STATE.selectedChannelId = '';
          }
        }
        $$('.platform-pills .pill').forEach(b => b.classList.toggle('active', b === btn));
        renderAll();
      });
    });

    $('#btnSelectAllChannels').addEventListener('click', () => {
      STATE.selectedChannelId = '';
      renderAll();
    });

    $('#channelList').addEventListener('click', e => {
      const editBtn = e.target.closest('[data-edit-ch]');
      if (editBtn) {
        e.stopPropagation();
        openChannelModal(editBtn.dataset.editCh);
        return;
      }
      const item = e.target.closest('[data-ch-id]');
      if (item) {
        STATE.selectedChannelId = item.dataset.chId;
        renderAll();
      }
    });

    $('#btnEditActiveChannel').addEventListener('click', () => {
      if (STATE.selectedChannelId) openChannelModal(STATE.selectedChannelId);
    });

    // Channel modal triggers
    $('#btnAddChannelTop').addEventListener('click', () => openChannelModal());
    $('#btnAddChannelSide').addEventListener('click', () => openChannelModal());
    $('#chPlatform').addEventListener('change', () => {
      const p = $('#chPlatform').value;
      if (!$('#chId').value) {
        $('#chColor').value = p === 'youtube' ? '#ef4444' : '#3b82f6';
        $('#chFormats').value = (STATE.formatPresets[p] || []).slice(0, 2).join(', ');
      }
    });
    $$('[data-close-modal]').forEach(btn => {
      btn.addEventListener('click', () => {
        $(`#${btn.dataset.closeModal}`).hidden = true;
      });
    });

    $('#channelForm').addEventListener('submit', async e => {
      e.preventDefault();
      const postingDays = $$('#chDays input:checked').map(cb => cb.value);
      const payload = {
        id: $('#chId').value || undefined,
        platform: $('#chPlatform').value,
        color: $('#chColor').value,
        name: $('#chName').value,
        handle: $('#chHandle').value,
        url: $('#chUrl').value,
        niche: $('#chNiche').value,
        audience: $('#chAudience').value,
        language: $('#chLanguage').value,
        tone: $('#chTone').value,
        pillars: $('#chPillars').value,
        formats: $('#chFormats').value,
        cadence: $('#chCadence').value,
        defaultTime: $('#chDefaultTime').value,
        postingDays,
        linkedWorkspace: $('#chLinkedWorkspace').value,
        brandRules: $('#chBrandRules').value
      };
      try {
        const res = await api('/channels', { method: 'POST', body: JSON.stringify(payload) });
        STATE.channels = res.data.channels;
        STATE.topics = res.data.topics;
        STATE.selectedChannelId = res.channel.id;
        $('#channelModal').hidden = true;
        renderAll();
        log(`Saved ${res.channel.platform.toUpperCase()} profile: ${res.channel.name}`);
        showToast(`Saved "${res.channel.name}"`);
      } catch (err) {
        showToast(err.message);
      }
    });

    $('#btnDeleteChannel').addEventListener('click', async () => {
      const id = $('#chId').value;
      if (!id) return;
      const ch = getChannel(id);
      if (!confirm(`Delete "${ch?.name}" and its planned topics?`)) return;
      try {
        const res = await api(`/channels/${encodeURIComponent(id)}?deleteTopics=1`, { method: 'DELETE' });
        STATE.channels = res.data.channels;
        STATE.topics = res.data.topics;
        if (STATE.selectedChannelId === id) STATE.selectedChannelId = '';
        $('#channelModal').hidden = true;
        renderAll();
        showToast('Channel deleted.');
      } catch (err) {
        showToast(err.message);
      }
    });

    // Import from Notebook Videos Vault
    $('#btnImportVault').addEventListener('click', async () => {
      try {
        const res = await api('/import-vault', { method: 'POST', body: '{}' });
        STATE.channels = res.data.channels;
        STATE.topics = res.data.topics;
        renderAll();
        log(res.message);
        showToast(res.message);
      } catch (err) {
        showToast(err.message);
      }
    });

    // Open AI Chrome Tabs (debug Chrome persistent profile)
    async function openChromeTabs(targets) {
      log(`Opening ${targets.join(', ')} in persistent debug Chrome...`);
      showToast('Opening debug Chrome tabs...');
      try {
        const res = await api('/browser/open', { method: 'POST', body: JSON.stringify({ targets }) });
        log(`Opened ${(res.opened || []).map(o => o.key).join(', ')} in debug Chrome.`);
        showToast('Debug Chrome ready! Log in once and your session stays saved.');
      } catch (err) {
        log(`Debug Chrome error: ${err.message}`);
        showToast(err.message);
      }
    }
    $('#btnOpenChrome').addEventListener('click', () => openChromeTabs(['chatgpt', 'claude', 'gemini']));
    $$('[data-open-tab]').forEach(btn => {
      btn.addEventListener('click', () => openChromeTabs([btn.dataset.openTab]));
    });

    // Provider radio cards
    $$('#providerGrid .provider-card').forEach(card => {
      card.addEventListener('click', () => {
        $$('#providerGrid .provider-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        card.querySelector('input').checked = true;
      });
    });

    $('#genChannel').addEventListener('change', updateGeneratorDatalists);
    $$('.quick-chips .chip').forEach(btn => {
      btn.addEventListener('click', () => { $('#genCount').value = btn.dataset.count; });
    });

    // Run AI Topic Generation
    $('#btnRunGenerate').addEventListener('click', async () => {
      const channelId = $('#genChannel').value;
      if (!channelId) {
        showToast('Please add and select a YouTube Channel or Facebook Page first.');
        openChannelModal();
        return;
      }
      const provider = $('input[name="aiProvider"]:checked')?.value || 'gemini-api';
      const mode = $('#genMode').value;
      const count = Number($('#genCount').value) || 8;
      const autoSave = $('#genAutoSave').checked;
      const btn = $('#btnRunGenerate');
      btn.disabled = true;
      btn.textContent = `⏳ Generating with ${provider}…`;
      log(`Generating ${count} topics (${mode}) via ${provider} for ${getChannel(channelId)?.name}...`);

      try {
        const res = await api('/ai/generate', {
          method: 'POST',
          body: JSON.stringify({
            channelId,
            provider,
            mode,
            count,
            startDate: $('#genStartDate').value,
            pillar: $('#genPillar').value,
            format: $('#genFormat').value,
            focus: $('#genFocus').value,
            autoSave
          })
        });
        log(`Received ${res.topics.length} topic(s) from ${res.provider}${res.account ? ` (${res.account})` : ''}.`);
        if (autoSave && res.data) {
          STATE.channels = res.data.channels;
          STATE.topics = res.data.topics;
          STATE.previewCandidates = [];
          renderPreviewCandidates();
          renderAll();
          showToast(`Saved ${res.savedCount} generated topics to Planner!`);
        } else {
          STATE.previewCandidates = res.topics || [];
          STATE.previewChannelId = channelId;
          STATE.previewProvider = res.provider;
          STATE.previewMode = mode;
          $('#previewStrategyNote').textContent = res.strategyNote || 'Select the topics you want to add to your planner.';
          renderPreviewCandidates();
          showToast(`Generated ${res.topics.length} topic candidates — review & save below!`);
        }
      } catch (err) {
        log(`AI Generation failed: ${err.message}`);
        showToast(`Generation failed: ${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = '✨ Generate Topics with AI';
      }
    });

    $('#previewList').addEventListener('change', e => {
      if (e.target.classList.contains('prev-check')) {
        e.target.closest('.preview-item')?.classList.toggle('selected', e.target.checked);
      }
    });

    $('#btnSelectAllPreview').addEventListener('click', () => {
      const checks = $$('.prev-check');
      const allChecked = checks.every(c => c.checked);
      checks.forEach(c => {
        c.checked = !allChecked;
        c.closest('.preview-item')?.classList.toggle('selected', c.checked);
      });
    });

    $('#btnSaveSelectedPreview').addEventListener('click', async () => {
      const selected = $$('.prev-check:checked').map(c => STATE.previewCandidates[Number(c.dataset.idx)]).filter(Boolean);
      if (!selected.length) return showToast('Select at least one topic to save.');
      try {
        const res = await api('/topics/bulk', {
          method: 'POST',
          body: JSON.stringify({
            channelId: STATE.previewChannelId,
            topics: selected,
            aiProvider: STATE.previewProvider,
            defaultStatus: STATE.previewMode === 'calendar' ? 'planned' : 'idea'
          })
        });
        STATE.channels = res.data.channels;
        STATE.topics = res.data.topics;
        STATE.previewCandidates = [];
        renderPreviewCandidates();
        renderAll();
        log(`Saved ${res.added.length} topic(s) into planner.`);
        showToast(`Added ${res.added.length} topic(s) to your Planner!`);
      } catch (err) {
        showToast(err.message);
      }
    });

    // New Topic button
    $('#btnNewTopicTop').addEventListener('click', () => openTopicDrawer());

    // Board filters
    ['#filterSearch', '#filterPriority', '#filterPillar', '#filterProvider'].forEach(sel => {
      $(sel)?.addEventListener('input', renderKanban);
      $(sel)?.addEventListener('change', renderKanban);
    });
    $('#btnResetFilters').addEventListener('click', () => {
      $('#filterSearch').value = '';
      $('#filterPriority').value = '';
      $('#filterPillar').value = '';
      $('#filterProvider').value = '';
      renderKanban();
    });

    // Kanban & Calendar & Table delegated clicks
    document.body.addEventListener('click', async e => {
      const moveBtn = e.target.closest('[data-move-topic]');
      if (moveBtn) {
        e.stopPropagation();
        const topic = STATE.topics.find(t => t.id === moveBtn.dataset.moveTopic);
        if (!topic) return;
        try {
          const res = await api('/topics', {
            method: 'POST',
            body: JSON.stringify({ ...topic, status: moveBtn.dataset.moveTo })
          });
          STATE.topics = res.data.topics;
          renderAll();
        } catch (err) { showToast(err.message); }
        return;
      }

      const delBtn = e.target.closest('[data-del-topic]');
      if (delBtn) {
        e.stopPropagation();
        if (!confirm('Delete this topic?')) return;
        try {
          const res = await api(`/topics/${encodeURIComponent(delBtn.dataset.delTopic)}`, { method: 'DELETE' });
          STATE.topics = res.data.topics;
          renderAll();
          showToast('Topic deleted.');
        } catch (err) { showToast(err.message); }
        return;
      }

      const calAdd = e.target.closest('[data-cal-add]');
      if (calAdd) {
        openTopicDrawer('', calAdd.dataset.calAdd);
        return;
      }

      const openEl = e.target.closest('[data-open-topic]');
      if (openEl) {
        openTopicDrawer(openEl.dataset.openTopic);
      }
    });

    // Quick schedule from unscheduled list & inline table edits
    document.body.addEventListener('change', async e => {
      if (e.target.dataset.quickSchedule) {
        const topic = STATE.topics.find(t => t.id === e.target.dataset.quickSchedule);
        if (!topic || !e.target.value) return;
        const res = await api('/topics', {
          method: 'POST',
          body: JSON.stringify({ ...topic, scheduledDate: e.target.value, status: topic.status === 'idea' ? 'planned' : topic.status })
        });
        STATE.topics = res.data.topics;
        renderAll();
        showToast(`Scheduled "${topic.title}" for ${e.target.value}`);
      }
      if (e.target.dataset.inlineStatus) {
        const topic = STATE.topics.find(t => t.id === e.target.dataset.inlineStatus);
        if (!topic) return;
        const res = await api('/topics', { method: 'POST', body: JSON.stringify({ ...topic, status: e.target.value }) });
        STATE.topics = res.data.topics;
        renderAll();
      }
      if (e.target.dataset.inlineDate) {
        const topic = STATE.topics.find(t => t.id === e.target.dataset.inlineDate);
        if (!topic) return;
        const res = await api('/topics', { method: 'POST', body: JSON.stringify({ ...topic, scheduledDate: e.target.value }) });
        STATE.topics = res.data.topics;
        renderAll();
      }
    });

    // Calendar navigation
    $('#btnPrevMonth').addEventListener('click', () => {
      STATE.calMonth -= 1;
      if (STATE.calMonth < 0) { STATE.calMonth = 11; STATE.calYear -= 1; }
      renderCalendar();
    });
    $('#btnNextMonth').addEventListener('click', () => {
      STATE.calMonth += 1;
      if (STATE.calMonth > 11) { STATE.calMonth = 0; STATE.calYear += 1; }
      renderCalendar();
    });
    $('#btnTodayMonth').addEventListener('click', () => {
      const now = new Date();
      STATE.calYear = now.getFullYear();
      STATE.calMonth = now.getMonth();
      renderCalendar();
    });

    // Table filters
    $('#tableSearch')?.addEventListener('input', renderTable);
    $('#tableStatusFilter')?.addEventListener('change', renderTable);

    // Drawer form save / close / delete / duplicate
    $('#btnCloseDrawer').addEventListener('click', closeTopicDrawer);
    $('#btnCancelDrawer').addEventListener('click', closeTopicDrawer);

    $('#topicForm').addEventListener('submit', async e => {
      e.preventDefault();
      const payload = {
        id: $('#tpId').value || undefined,
        channelId: $('#tpChannel').value,
        status: $('#tpStatus').value,
        title: $('#tpTitle').value,
        altTitles: $('#tpAltTitles').value.split('\n').map(s => s.trim()).filter(Boolean),
        priority: $('#tpPriority').value,
        viralScore: Number($('#tpViralScore').value) || 0,
        scheduledDate: $('#tpDate').value,
        scheduledTime: $('#tpTime').value,
        pillar: $('#tpPillar').value,
        format: $('#tpFormat').value,
        hook: $('#tpHook').value,
        angle: $('#tpAngle').value,
        thumbnailConcept: $('#tpThumbnail').value,
        outline: $('#tpOutline').value,
        caption: $('#tpCaption').value,
        hashtags: $('#tpHashtags').value.split(/[\s,]+/).filter(Boolean),
        keywords: $('#tpKeywords').value.split(',').map(s => s.trim()).filter(Boolean),
        cta: $('#tpCta').value,
        referenceUrls: $('#tpRefs').value.split('\n').map(s => s.trim()).filter(Boolean),
        notes: $('#tpNotes').value,
        checklist: {
          hookLocked: $('#chkHook').checked,
          scriptDone: $('#chkScript').checked,
          visualsReady: $('#chkVisuals').checked,
          thumbnailReady: $('#chkThumb').checked,
          captionReady: $('#chkCaption').checked,
          uploaded: $('#chkUploaded').checked
        }
      };
      try {
        const res = await api('/topics', { method: 'POST', body: JSON.stringify(payload) });
        STATE.topics = res.data.topics;
        renderAll();
        closeTopicDrawer();
        showToast(`Saved "${res.topic.title}"`);
      } catch (err) {
        showToast(err.message);
      }
    });

    $('#btnDeleteTopic').addEventListener('click', async () => {
      const id = $('#tpId').value;
      if (!id || !confirm('Delete this topic permanently?')) return;
      try {
        const res = await api(`/topics/${encodeURIComponent(id)}`, { method: 'DELETE' });
        STATE.topics = res.data.topics;
        renderAll();
        closeTopicDrawer();
        showToast('Topic deleted.');
      } catch (err) {
        showToast(err.message);
      }
    });

    $('#btnDuplicateTopic').addEventListener('click', async () => {
      const id = $('#tpId').value;
      const targetChannelId = $('#tpDuplicateTarget').value;
      if (!id || !targetChannelId) return;
      try {
        const res = await api(`/topics/${encodeURIComponent(id)}/duplicate`, {
          method: 'POST',
          body: JSON.stringify({ targetChannelId })
        });
        STATE.topics = res.data.topics;
        renderAll();
        showToast(`Duplicated copy to ${getChannel(targetChannelId)?.name}!`);
      } catch (err) {
        showToast(err.message);
      }
    });

    // In-Drawer AI Expand & Critique
    $('#btnAiExpandTopic').addEventListener('click', async () => {
      const topicId = $('#tpId').value;
      if (!topicId) return;
      const provider = $('#drawerAiProvider').value;
      const btn = $('#btnAiExpandTopic');
      btn.disabled = true;
      btn.textContent = '⏳ Expanding brief…';
      log(`Expanding topic brief via ${provider}...`);
      try {
        const res = await api('/ai/expand', {
          method: 'POST',
          body: JSON.stringify({ topicId, provider })
        });
        STATE.topics = res.data.topics;
        renderAll();
        openTopicDrawer(res.topic.id);
        log(`Expanded brief for "${res.topic.title}" via ${res.provider}.`);
        showToast('Full production brief generated!');
      } catch (err) {
        log(`Expand failed: ${err.message}`);
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = '✨ Expand Full Production Brief';
      }
    });

    $('#btnAiCritiqueTopic').addEventListener('click', async () => {
      const topicId = $('#tpId').value;
      if (!topicId) return;
      const provider = $('#drawerAiProvider').value;
      const applyUpgrades = $('#chkApplyCritique').checked;
      const btn = $('#btnAiCritiqueTopic');
      btn.disabled = true;
      btn.textContent = '⏳ Critiquing…';
      log(`Running AI critique via ${provider}...`);
      try {
        const res = await api('/ai/critique', {
          method: 'POST',
          body: JSON.stringify({ topicId, provider, applyUpgrades })
        });
        STATE.topics = res.data.topics;
        renderAll();
        openTopicDrawer(res.topic.id);
        log(`Critique received from ${res.provider}.`);
        showToast(applyUpgrades ? 'Critique saved & upgrades applied!' : 'Critique saved!');
      } catch (err) {
        log(`Critique failed: ${err.message}`);
        showToast(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = '🎯 Critique & Upgrade Hook/Title';
      }
    });

    // Export / Import dropdown
    $('#btnExportMenu').addEventListener('click', e => {
      e.stopPropagation();
      $('#exportMenu').hidden = !$('#exportMenu').hidden;
    });
    document.addEventListener('click', () => { $('#exportMenu').hidden = true; });
    $$('[data-export]').forEach(btn => {
      btn.addEventListener('click', () => {
        const fmt = btn.dataset.export;
        const ch = STATE.selectedChannelId ? `&channelId=${encodeURIComponent(STATE.selectedChannelId)}` : '';
        window.location.href = `/api/topic-planner/export?format=${fmt}${ch}`;
      });
    });

    $('#inImportJson').addEventListener('change', async e => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!confirm(`Restore ${parsed.channels?.length || 0} channel(s) and ${parsed.topics?.length || 0} topic(s)? This replaces current planner data.`)) return;
        const res = await api('/import-json', { method: 'POST', body: text });
        STATE.channels = res.data.channels;
        STATE.topics = res.data.topics;
        renderAll();
        showToast('Backup restored!');
      } catch (err) {
        showToast(`Import failed: ${err.message}`);
      } finally {
        e.target.value = '';
      }
    });

    $('#btnClearLog').addEventListener('click', () => { $('#activityLog').textContent = 'Log cleared.'; });
  }

  bindEvents();
  loadState();
})();
