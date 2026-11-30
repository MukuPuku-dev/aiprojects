(() => {
  const $ = id => document.getElementById(id);

  const STORAGE_DEMAND_KEY = 'loksewa_tabular_user_demand_v1';
  const STORAGE_PNG_CFG_KEY = 'loksewa_tabular_png_cfg_v1';
  const STORAGE_SAVED_TABLES_KEY = 'loksewa_tabular_saved_tables_v1';

  const ASPECT_PRESETS = {
    '9:16': { w: 1080, h: 1920, label: '9:16 Mobile' },
    '4:5': { w: 1080, h: 1350, label: '4:5 Portrait' },
    '1:1': { w: 1080, h: 1080, label: '1:1 Square' },
    '16:9': { w: 1920, h: 1080, label: '16:9 Landscape' },
    'auto': { w: 1080, h: 0, label: 'Auto Tall' }
  };

  let currentItems = [];
  let currentTitle = '';
  let currentTable = null;
  let activeSavedTableId = null;
  let savedTables = [];
  let autoSaveTimer = null;
  let busy = false;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatQaText(items = [], title = '') {
    const clean = (Array.isArray(items) ? items : [])
      .map(it => ({
        question: String(it?.question || '').trim(),
        answer: String(it?.answer || '').trim(),
        detail: String(it?.detail || '').trim(),
        source_date: String(it?.source_date || '').trim()
      }))
      .filter(it => it.question || it.answer);

    const lines = [];
    if (title) {
      lines.push(String(title).trim());
      lines.push('='.repeat(Math.min(50, Math.max(12, String(title).trim().length))));
      lines.push('');
    }
    clean.forEach((it, idx) => {
      const dateTag = it.source_date ? ` [${it.source_date}]` : '';
      lines.push(`${idx + 1}. ${it.question}${dateTag}`);
      if (it.answer) lines.push(`उत्तर: ${it.answer}`);
      if (it.detail) lines.push(`विवरण: ${it.detail}`);
      lines.push('');
    });
    return lines.join('\n').trim();
  }

  async function writeClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }

  async function copyQaText(items = [], title = '') {
    const text = formatQaText(items, title);
    if (!text) return { ok: false, count: 0, text: '' };
    await writeClipboard(text);
    return { ok: true, count: items.length, text };
  }

  function setStatus(msg) {
    const el = $('tabStatus');
    if (el) el.textContent = msg;
  }

  function setBusy(flag) {
    busy = Boolean(flag);
    if ($('btnTabGenerate')) $('btnTabGenerate').disabled = busy || currentItems.length === 0;
    if ($('tabProvider')) $('tabProvider').disabled = busy;
  }

  function readTableFromDom() {
    const tableEl = $('tabPreviewTable');
    if (!tableEl) return currentTable;
    const headers = Array.from(tableEl.querySelectorAll('thead th'))
      .map(th => th.innerText.replace(/\s+/g, ' ').trim());
    const rows = Array.from(tableEl.querySelectorAll('tbody tr')).map(tr =>
      Array.from(tr.querySelectorAll('td')).map(td => td.innerText.replace(/\s+/g, ' ').trim())
    ).filter(r => r.some(Boolean));
    const title = ($('tabResultTitle')?.innerText || currentTable?.title || currentTitle || 'Study Table').trim();
    const subtitle = ($('tabResultSub')?.innerText || currentTable?.subtitle || '').trim();
    const notes = ($('tabResultNotes')?.innerText || currentTable?.notes || '').trim();
    return { title, subtitle, headers, rows, notes };
  }

  function toMarkdown(tbl) {
    if (!tbl || !tbl.headers?.length) return '';
    const esc = s => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
    const lines = [];
    if (tbl.title) lines.push(`### ${tbl.title}`, '');
    if (tbl.subtitle) lines.push(`_${tbl.subtitle}_`, '');
    lines.push(`| ${tbl.headers.map(esc).join(' | ')} |`);
    lines.push(`| ${tbl.headers.map(() => '---').join(' | ')} |`);
    for (const row of tbl.rows || []) {
      lines.push(`| ${row.map(esc).join(' | ')} |`);
    }
    if (tbl.notes) lines.push('', `> 💡 ${tbl.notes}`);
    return lines.join('\n');
  }

  function toTsv(tbl) {
    if (!tbl || !tbl.headers?.length) return '';
    const esc = s => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim();
    const lines = [tbl.headers.map(esc).join('\t')];
    for (const row of tbl.rows || []) {
      lines.push(row.map(esc).join('\t'));
    }
    return lines.join('\n');
  }

  function toCsv(tbl) {
    if (!tbl || !tbl.headers?.length) return '';
    const esc = s => {
      const v = String(s ?? '').replace(/\r?\n/g, ' ').trim();
      return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    };
    const lines = [tbl.headers.map(esc).join(',')];
    for (const row of tbl.rows || []) {
      lines.push(row.map(esc).join(','));
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  function toPlainText(tbl) {
    if (!tbl || !tbl.headers?.length) return '';
    const lines = [];
    if (tbl.title) {
      lines.push(`📊 ${tbl.title}`);
      if (tbl.subtitle) lines.push(tbl.subtitle);
      lines.push('');
    }
    (tbl.rows || []).forEach((row, idx) => {
      const parts = tbl.headers.map((h, ci) => `${h}: ${row[ci] || '—'}`);
      lines.push(`${idx + 1}. ${parts.join(' | ')}`);
    });
    if (tbl.notes) {
      lines.push('', `💡 ${tbl.notes}`);
    }
    return lines.join('\n');
  }

  function setExportButtonsEnabled(enabled) {
    ['btnTabPreviewPng', 'btnTabDownloadPng', 'btnTabCopyMd', 'btnTabCopyTsv', 'btnTabCopyPlain', 'btnTabDownloadCsv', 'btnTabAddRow'].forEach(id => {
      if ($(id)) $(id).disabled = !enabled;
    });
    if (!enabled) {
      const strip = $('tabPngPreviewStrip');
      if (strip) { strip.classList.remove('open'); strip.innerHTML = ''; }
    }
  }

  function getPngSettings() {
    const aspect = $('tabAspectRatio')?.value || '9:16';
    const theme = $('tabThemeStyle')?.value || 'copy-blue';
    const fontScale = Math.max(0.75, Math.min(1.5, Number($('tabFontScale')?.value || 1) || 1));
    const rowsRaw = $('tabRowsPerPage')?.value || 'auto';
    const rowsPerPage = rowsRaw === 'auto' ? 0 : Math.max(1, parseInt(rowsRaw, 10) || 0);
    const watermark = ($('tabWatermark')?.value || '').trim();
    const showStamp = $('tabShowStamp') ? Boolean($('tabShowStamp').checked) : true;
    return { aspect, theme, fontScale, rowsPerPage, watermark, showStamp };
  }

  function savePngSettings() {
    try { localStorage.setItem(STORAGE_PNG_CFG_KEY, JSON.stringify(getPngSettings())); } catch { /* ignore */ }
  }

  function loadPngSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_PNG_CFG_KEY);
      if (!raw) return;
      const cfg = JSON.parse(raw);
      if (cfg.aspect && $('tabAspectRatio')) $('tabAspectRatio').value = cfg.aspect;
      if (cfg.theme && $('tabThemeStyle')) $('tabThemeStyle').value = cfg.theme;
      if (cfg.fontScale && $('tabFontScale')) $('tabFontScale').value = String(cfg.fontScale);
      if (cfg.rowsPerPage !== undefined && $('tabRowsPerPage')) {
        $('tabRowsPerPage').value = cfg.rowsPerPage ? String(cfg.rowsPerPage) : 'auto';
      }
      if (typeof cfg.watermark === 'string' && $('tabWatermark')) $('tabWatermark').value = cfg.watermark;
      if (typeof cfg.showStamp === 'boolean' && $('tabShowStamp')) $('tabShowStamp').checked = cfg.showStamp;
    } catch { /* ignore */ }
  }

  function getActiveTheme() {
    return $('tabThemeStyle')?.value || 'copy-blue';
  }

  function formatTodayStamp() {
    try {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } catch {
      return '';
    }
  }

  function renderTablePreview(tbl) {
    currentTable = tbl;
    const wrap = $('tabPreviewWrap');
    if (!wrap) return;
    if (!tbl || !tbl.headers?.length) {
      wrap.innerHTML = `<div class="panel-sub" style="padding:20px; text-align:center;">Click <strong>✨ Convert to Table with AI</strong> to organize your selected Q&amp;As into a handwritten copy-style study table.</div>`;
      setExportButtonsEnabled(false);
      return;
    }

    const theme = getActiveTheme();
    const isNotebook = theme === 'copy-blue' || theme === 'copy-black';
    const headCells = tbl.headers
      .map(h => `<th contenteditable="true" spellcheck="false">${escapeHtml(h)}</th>`)
      .join('');
    const bodyRows = (tbl.rows || [])
      .map(row => `<tr>${row.map(c => `<td contenteditable="true" spellcheck="false">${escapeHtml(c)}</td>`).join('')}</tr>`)
      .join('');

    if (isNotebook) {
      const inkClass = theme === 'copy-black' ? 'ink-black' : '';
      const today = formatTodayStamp();
      wrap.innerHTML = `
        <div class="tab-notebook-sheet ${inkClass}">
          <div class="tab-notebook-meta">
            <div>
              <div id="tabResultTitle" class="tab-result-title" contenteditable="true" spellcheck="false">${escapeHtml(tbl.title || 'लोकसेवा नोट्स तालिका')}</div>
              ${tbl.subtitle ? `<div id="tabResultSub" class="tab-result-sub" contenteditable="true" spellcheck="false">${escapeHtml(tbl.subtitle)}</div>` : ''}
            </div>
            <div class="tab-copy-stamp">
              <div><strong>Date:</strong> ${escapeHtml(today)}</div>
              <div><strong>Note:</strong> Loksewa GK</div>
            </div>
          </div>
          <div class="tab-table-scroll">
            <table id="tabPreviewTable" class="tab-study-table">
              <thead><tr>${headCells}</tr></thead>
              <tbody>${bodyRows}</tbody>
            </table>
          </div>
          ${tbl.notes ? `<div class="tab-notes">✏️ <span id="tabResultNotes" contenteditable="true" spellcheck="false">${escapeHtml(tbl.notes)}</span></div>` : ''}
          <div class="tab-edit-tip">Tip: Click any heading or cell to edit directly — then click <strong>📸 Save Copy PNG</strong> or copy as Markdown / Excel.</div>
        </div>
      `;
    } else {
      wrap.innerHTML = `
        <div class="tab-result-head">
          <div id="tabResultTitle" class="tab-result-title" contenteditable="true" spellcheck="false">${escapeHtml(tbl.title || 'लोकसेवा तालिका')}</div>
          ${tbl.subtitle ? `<div id="tabResultSub" class="panel-sub" contenteditable="true" spellcheck="false">${escapeHtml(tbl.subtitle)}</div>` : ''}
        </div>
        <div class="tab-table-scroll">
          <table id="tabPreviewTable" class="tab-study-table">
            <thead><tr>${headCells}</tr></thead>
            <tbody>${bodyRows}</tbody>
          </table>
        </div>
        ${tbl.notes ? `<div class="tab-notes">💡 <span id="tabResultNotes" contenteditable="true" spellcheck="false">${escapeHtml(tbl.notes)}</span></div>` : ''}
        <div class="panel-sub" style="margin-top:6px;">Tip: Click any header or cell to edit directly before copying or downloading.</div>
      `;
    }
    setExportButtonsEnabled(true);
  }

  function wrapCanvasText(ctx, text, maxWidth) {
    const words = String(text || '—').split(/\s+/).filter(Boolean);
    if (!words.length) return ['—'];
    const lines = [];
    let current = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const test = `${current} ${words[i]}`;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
    return lines;
  }

  function drawHandLine(ctx, x1, y1, x2, y2, seed = 1) {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const wobble = ((Math.sin(seed * 12.9898) * 43758.5453) % 1 - 0.5) * 1.4;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(mx + (y1 === y2 ? 0 : wobble), my + (x1 === x2 ? 0 : wobble), x2, y2);
    ctx.stroke();
  }

  async function buildTablePngPages() {
    const tbl = readTableFromDom();
    if (!tbl || !tbl.headers?.length) return [];
    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch { /* ignore */ }
    }

    const cfg = getPngSettings();
    const preset = ASPECT_PRESETS[cfg.aspect] || ASPECT_PRESETS['9:16'];
    const isDark = cfg.theme === 'dark';
    const isBlackInk = cfg.theme === 'copy-black';
    const isWide = preset.w > 1200;
    const fontFamily = isDark
      ? '"Noto Sans Devanagari", "Mukta", sans-serif'
      : '"Kalam", "Noto Sans Devanagari", cursive, sans-serif';

    const W = preset.w;
    const fixedH = preset.h; // 0 for 'auto'
    const padLeft = isDark ? (isWide ? 64 : 44) : (isWide ? 112 : 84);
    const padRight = isWide ? 64 : 36;
    const padTop = isWide ? 42 : 52;
    const padBottom = 30;
    const footerReserve = 50;
    const contentW = W - padLeft - padRight;

    const measureCanvas = document.createElement('canvas');
    const mctx = measureCanvas.getContext('2d');

    const colCount = tbl.headers.length;
    const colWeights = tbl.headers.map((h, ci) => {
      let maxLen = String(h).length;
      for (const r of tbl.rows || []) {
        maxLen = Math.max(maxLen, String(r[ci] || '').length);
      }
      return Math.min(34, Math.max(7, maxLen));
    });
    const weightSum = colWeights.reduce((a, b) => a + b, 0) || colCount;
    const minColW = Math.min(140, Math.floor(contentW / colCount));
    const colWidths = colWeights.map(w => Math.max(minColW, Math.floor((w / weightSum) * contentW)));
    const widthDiff = contentW - colWidths.reduce((a, b) => a + b, 0);
    colWidths[0] += widthDiff;

    function measureLayoutForRows(rawRows, s, includeNotes) {
      const titleSize = Math.round(38 * s);
      const titleLineH = Math.round(titleSize * 1.22);
      const subSize = Math.round(22 * s);
      const subLineH = Math.round(subSize * 1.3);
      const headSize = Math.round(25 * s);
      const bodySize = Math.round(24 * s);
      const lineH = Math.round(bodySize * 1.35);
      const cellPadX = Math.round(14 * Math.min(1.35, s));
      const cellPadY = Math.round(12 * Math.min(1.4, s));
      const notesSize = Math.round(21 * s);
      const notesLineH = Math.round(notesSize * 1.32);

      const headFont = `700 ${headSize}px ${fontFamily}`;
      const bodyFont = `400 ${bodySize}px ${fontFamily}`;
      const bodyBoldFont = `700 ${bodySize}px ${fontFamily}`;

      mctx.font = headFont;
      const headerLines = tbl.headers.map((h, ci) => wrapCanvasText(mctx, h, Math.max(40, colWidths[ci] - cellPadX * 2)));
      const headerRowH = Math.max(Math.round(54 * s), Math.max(...headerLines.map(l => l.length)) * lineH + cellPadY * 2);

      const rowLayouts = rawRows.map(row => {
        const cells = tbl.headers.map((_, ci) => {
          mctx.font = ci === 1 ? bodyBoldFont : bodyFont;
          return wrapCanvasText(mctx, row[ci] || '—', Math.max(40, colWidths[ci] - cellPadX * 2));
        });
        const maxLines = Math.max(1, ...cells.map(l => l.length));
        return { cells, h: Math.max(Math.round(50 * s), maxLines * lineH + cellPadY * 2) };
      });

      const stampReserve = (!isDark && cfg.showStamp) ? 185 : 0;
      mctx.font = `700 ${titleSize}px ${fontFamily}`;
      const titleLines = wrapCanvasText(mctx, tbl.title || 'लोकसेवा नोट्स तालिका', Math.max(180, contentW - stampReserve));
      mctx.font = `400 ${subSize}px ${fontFamily}`;
      const subLines = tbl.subtitle ? wrapCanvasText(mctx, tbl.subtitle, Math.max(180, contentW - stampReserve)) : [];
      mctx.font = `700 ${notesSize}px ${fontFamily}`;
      const notesLines = (includeNotes && tbl.notes) ? wrapCanvasText(mctx, `✏️ ${tbl.notes}`, contentW - 32) : [];

      const titleBlockH = titleLines.length * titleLineH + (subLines.length ? subLines.length * subLineH + 8 : 0) + 24;
      const notesBlockH = notesLines.length ? notesLines.length * notesLineH + 34 : 0;
      const tableH = headerRowH + rowLayouts.reduce((sum, r) => sum + r.h, 0);
      const totalH = titleBlockH + tableH + notesBlockH;

      return {
        s, titleSize, titleLineH, subSize, subLineH, headSize, bodySize, lineH,
        cellPadX, cellPadY, notesSize, notesLineH, headFont, bodyFont, bodyBoldFont,
        headerLines, headerRowH, rowLayouts, titleLines, subLines, notesLines,
        titleBlockH, notesBlockH, tableH, totalH
      };
    }

    // Step 1: Paginate raw rows using the user's base scale
    const baseS = cfg.fontScale * (isWide ? 1.06 : (cfg.aspect === '9:16' ? 1.12 : 1.02));
    const allRawRows = Array.isArray(tbl.rows) ? tbl.rows : [];
    const baseLayout = measureLayoutForRows(allRawRows, baseS, true);

    const pagesRawRows = [];
    if (cfg.rowsPerPage > 0) {
      for (let i = 0; i < allRawRows.length; i += cfg.rowsPerPage) {
        pagesRawRows.push(allRawRows.slice(i, i + cfg.rowsPerPage));
      }
    } else if (fixedH > 0) {
      const maxBodyH = Math.max(200, fixedH - padTop - baseLayout.titleBlockH - baseLayout.headerRowH - padBottom - footerReserve);
      let bucket = [];
      let usedH = 0;
      allRawRows.forEach((rawRow, idx) => {
        const rh = baseLayout.rowLayouts[idx]?.h || 60;
        if (bucket.length > 0 && usedH + rh > maxBodyH) {
          pagesRawRows.push(bucket);
          bucket = [rawRow];
          usedH = rh;
        } else {
          bucket.push(rawRow);
          usedH += rh;
        }
      });
      if (bucket.length) pagesRawRows.push(bucket);
      if (baseLayout.notesBlockH > 0 && pagesRawRows.length > 0) {
        const last = pagesRawRows[pagesRawRows.length - 1];
        const lastLayout = measureLayoutForRows(last, baseS, true);
        if (lastLayout.totalH > fixedH - padTop - padBottom - footerReserve && last.length > 1) {
          const moved = last.pop();
          pagesRawRows.push([moved]);
        }
      }
    } else {
      pagesRawRows.push(allRawRows);
    }
    if (!pagesRawRows.length) pagesRawRows.push([]);

    const totalPages = pagesRawRows.length;
    const safeBase = (tbl.title || 'loksewa-copy-table')
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 44) || 'loksewa-copy-table';

    const results = [];
    const today = formatTodayStamp();

    for (let pi = 0; pi < totalPages; pi += 1) {
      const rawPageRows = pagesRawRows[pi];
      const isLastPage = pi === totalPages - 1;

      // Step 2: For fixed aspect ratios, auto-scale typography UP to fill the frame cleanly (no half-blank page!)
      let lay = measureLayoutForRows(rawPageRows, baseS, isLastPage);
      if (fixedH > 0) {
        const availableH = fixedH - padTop - padBottom - footerReserve;
        // Scale UP if content is smaller than available height
        if (lay.totalH < availableH * 0.9) {
          const maxScale = Math.min(2.25, baseS * 1.9);
          let best = lay;
          for (let testS = baseS + 0.08; testS <= maxScale; testS += 0.08) {
            const cand = measureLayoutForRows(rawPageRows, testS, isLastPage);
            if (cand.totalH <= availableH * 0.94) {
              best = cand;
            } else {
              break;
            }
          }
          lay = best;
        } else if (lay.totalH > availableH) {
          // If manual rowsPerPage overflowed, gently scale DOWN so nothing is clipped
          for (let testS = baseS - 0.06; testS >= 0.62; testS -= 0.06) {
            const cand = measureLayoutForRows(rawPageRows, testS, isLastPage);
            lay = cand;
            if (cand.totalH <= availableH) break;
          }
        }

        // Step 3: Distribute remaining vertical space evenly across rows so the table fills the full photo cleanly
        const remainingH = availableH - lay.totalH;
        if (remainingH > 12 && lay.rowLayouts.length > 0) {
          const headBoost = Math.min(24, Math.round(remainingH * 0.08));
          lay.headerRowH += headBoost;
          const rowExtraTotal = remainingH - headBoost;
          const perRowExtra = Math.floor(rowExtraTotal / lay.rowLayouts.length);
          const leftover = rowExtraTotal - perRowExtra * lay.rowLayouts.length;
          lay.rowLayouts.forEach((rl, idx) => {
            rl.h += perRowExtra + (idx < leftover ? 1 : 0);
          });
        }
      }

      const pageTableH = lay.headerRowH + lay.rowLayouts.reduce((sum, r) => sum + r.h, 0);
      const H = fixedH > 0
        ? fixedH
        : Math.max(560, padTop + lay.titleBlockH + pageTableH + lay.notesBlockH + padBottom + footerReserve);

      const scale = isWide ? 1.5 : 2;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(W * scale);
      canvas.height = Math.round(H * scale);
      const ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);

      if (isDark) {
        ctx.fillStyle = '#121218';
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.fillStyle = '#fcf8ec';
        ctx.fillRect(0, 0, W, H);

        // Subtle left binding shadow
        const bindGrad = ctx.createLinearGradient(0, 0, 34, 0);
        bindGrad.addColorStop(0, 'rgba(110, 88, 55, 0.24)');
        bindGrad.addColorStop(1, 'rgba(110, 88, 55, 0)');
        ctx.fillStyle = bindGrad;
        ctx.fillRect(0, 0, 34, H);

        // Horizontal ruled blue notebook lines
        const ruleStep = Math.max(34, Math.round(lay.lineH));
        ctx.strokeStyle = 'rgba(59, 130, 246, 0.16)';
        ctx.lineWidth = 1.1;
        for (let ry = padTop + 36; ry < H - 20; ry += ruleStep) {
          ctx.beginPath();
          ctx.moveTo(0, ry);
          ctx.lineTo(W, ry);
          ctx.stroke();
        }

        // Double red vertical margin line
        const marginX = isWide ? 82 : 58;
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.45)';
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(marginX, 0); ctx.lineTo(marginX, H); ctx.stroke();
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(marginX + 6, 0); ctx.lineTo(marginX + 6, H); ctx.stroke();
      }

      // Title block
      let y = padTop;
      ctx.textBaseline = 'top';
      ctx.font = `700 ${lay.titleSize}px ${fontFamily}`;
      lay.titleLines.forEach(line => {
        const tw = ctx.measureText(line).width;
        if (!isDark) {
          ctx.fillStyle = 'rgba(254, 240, 138, 0.72)';
          ctx.fillRect(padLeft - 4, y + Math.round(lay.titleSize * 0.52), tw + 12, Math.round(lay.titleSize * 0.52));
        }
        ctx.fillStyle = isDark ? '#ead7b7' : (isBlackInk ? '#111827' : '#b91c1c');
        ctx.fillText(line, padLeft, y);
        y += lay.titleLineH;
      });

      if (lay.subLines.length) {
        ctx.font = `400 ${lay.subSize}px ${fontFamily}`;
        ctx.fillStyle = isDark ? '#a3a0b0' : '#475569';
        lay.subLines.forEach(line => {
          ctx.fillText(line, padLeft, y);
          y += lay.subLineH;
        });
        y += 6;
      }

      // Notebook Date & Page No. stamp
      if (!isDark && cfg.showStamp) {
        const boxW = 168;
        const boxH = 58;
        const bx = W - padRight - boxW;
        const by = padTop - 4;
        ctx.fillStyle = 'rgba(255, 252, 242, 0.9)';
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.5)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, 8);
        ctx.fill();
        ctx.stroke();
        ctx.font = `700 16px ${fontFamily}`;
        ctx.fillStyle = '#991b1b';
        ctx.fillText(`Date: ${today}`, bx + 11, by + 9);
        ctx.fillText(`Page: ${pi + 1} / ${totalPages}`, bx + 11, by + 31);
      }

      if (!isDark) {
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.42)';
        ctx.lineWidth = 2.1;
        drawHandLine(ctx, padLeft, y + 6, W - padRight, y + 6, 2 + pi);
      }

      y += 18;
      const tableTop = y;

      // Table header background
      ctx.fillStyle = isDark ? '#1d1b28' : 'rgba(254, 240, 138, 0.55)';
      ctx.fillRect(padLeft, tableTop, contentW, lay.headerRowH);

      // Header text (vertically centered)
      ctx.font = lay.headFont;
      ctx.fillStyle = isDark ? '#ead7b7' : (isBlackInk ? '#0f172a' : '#991b1b');
      let cx = padLeft;
      lay.headerLines.forEach((lines, ci) => {
        const blockH = lines.length * lay.lineH;
        let ty = tableTop + Math.max(lay.cellPadY, Math.round((lay.headerRowH - blockH) / 2));
        lines.forEach(line => {
          ctx.fillText(line, cx + lay.cellPadX, ty);
          ty += lay.lineH;
        });
        cx += colWidths[ci];
      });

      // Body rows (vertically centered inside each cell)
      let ry = tableTop + lay.headerRowH;
      lay.rowLayouts.forEach((rl, ri) => {
        if (ri % 2 === 1) {
          ctx.fillStyle = isDark ? 'rgba(255,255,255,0.03)' : 'rgba(254, 249, 195, 0.24)';
          ctx.fillRect(padLeft, ry, contentW, rl.h);
        } else if (!isDark) {
          ctx.fillStyle = 'rgba(255, 253, 246, 0.36)';
          ctx.fillRect(padLeft, ry, contentW, rl.h);
        }

        let x = padLeft;
        rl.cells.forEach((lines, ci) => {
          ctx.font = ci === 1 ? lay.bodyBoldFont : lay.bodyFont;
          ctx.fillStyle = isDark
            ? (ci === 1 ? '#ffffff' : '#e5e7eb')
            : (isBlackInk ? (ci === 1 ? '#111827' : '#1f242d') : (ci === 1 ? '#0f2a60' : '#1a3a7a'));
          const blockH = lines.length * lay.lineH;
          let ty = ry + Math.max(lay.cellPadY, Math.round((rl.h - blockH) / 2));
          lines.forEach(line => {
            ctx.fillText(line, x + lay.cellPadX, ty);
            ty += lay.lineH;
          });
          x += colWidths[ci];
        });
        ry += rl.h;
      });

      const tableBottom = ry;
      ctx.strokeStyle = isDark
        ? '#3a3750'
        : (isBlackInk ? 'rgba(31, 36, 45, 0.54)' : 'rgba(26, 58, 122, 0.54)');
      ctx.lineWidth = isDark ? 1.4 : 2.0;

      drawHandLine(ctx, padLeft, tableTop, padLeft + contentW, tableTop, 11 + pi);
      drawHandLine(ctx, padLeft, tableBottom, padLeft + contentW, tableBottom, 12 + pi);
      drawHandLine(ctx, padLeft, tableTop, padLeft, tableBottom, 13 + pi);
      drawHandLine(ctx, padLeft + contentW, tableTop, padLeft + contentW, tableBottom, 14 + pi);
      drawHandLine(ctx, padLeft, tableTop + lay.headerRowH, padLeft + contentW, tableTop + lay.headerRowH, 21 + pi);

      ctx.lineWidth = isDark ? 1 : 1.5;
      let gy = tableTop + lay.headerRowH;
      lay.rowLayouts.forEach((rl, ri) => {
        gy += rl.h;
        if (ri < lay.rowLayouts.length - 1) {
          drawHandLine(ctx, padLeft, gy, padLeft + contentW, gy, 30 + ri + pi * 10);
        }
      });

      let gx = padLeft;
      for (let ci = 0; ci < colCount - 1; ci += 1) {
        gx += colWidths[ci];
        drawHandLine(ctx, gx, tableTop, gx, tableBottom, 60 + ci + pi * 5);
      }

      // Notes box on final page
      if (isLastPage && lay.notesLines.length) {
        const ny = tableBottom + 14;
        const nh = lay.notesLines.length * lay.notesLineH + 20;
        if (ny + nh < H - 36) {
          ctx.fillStyle = isDark ? '#171923' : 'rgba(254, 240, 138, 0.44)';
          ctx.strokeStyle = isDark ? '#2e3348' : 'rgba(185, 28, 28, 0.48)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.roundRect(padLeft, ny, contentW, nh, 8);
          ctx.fill();
          ctx.stroke();

          ctx.font = `700 ${lay.notesSize}px ${fontFamily}`;
          ctx.fillStyle = isDark ? '#dbeafe' : '#7f1d1d';
          lay.notesLines.forEach((line, li) => {
            ctx.fillText(line, padLeft + 14, ny + 10 + li * lay.notesLineH);
          });
        }
      }

      // Footer bar: optional watermark on left + swipe / page cue on right
      const footerY = H - 40;
      ctx.font = `700 18px ${fontFamily}`;
      if (cfg.watermark) {
        ctx.fillStyle = isDark ? 'rgba(234, 215, 183, 0.72)' : 'rgba(127, 29, 29, 0.62)';
        ctx.fillText(cfg.watermark, padLeft, footerY);
      }
      if (!isLastPage) {
        const cue = `👉 बाँकी अर्को पेजमा... (${pi + 1}/${totalPages}) →`;
        const cw = ctx.measureText(cue).width;
        ctx.fillStyle = isDark ? '#ead7b7' : '#b91c1c';
        ctx.fillText(cue, W - padRight - cw, footerY);
      } else if (totalPages > 1) {
        const doneCue = `Page ${pi + 1} / ${totalPages}`;
        const cw = ctx.measureText(doneCue).width;
        ctx.fillStyle = isDark ? '#a3a0b0' : '#475569';
        ctx.fillText(doneCue, W - padRight - cw, footerY);
      }

      const suffix = totalPages > 1 ? `_page${pi + 1}` : '';
      results.push({
        pageNum: pi + 1,
        totalPages,
        width: W,
        height: H,
        filename: `${safeBase}_${cfg.aspect.replace(':', 'x')}${suffix}.png`,
        dataUrl: canvas.toDataURL('image/png')
      });
    }

    return results;
  }

  function triggerDataUrlDownload(dataUrl, filename) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function renderPngPreviewStrip() {
    const strip = $('tabPngPreviewStrip');
    if (!strip) return;
    const pages = await buildTablePngPages();
    if (!pages.length) return;
    strip.innerHTML = '';
    pages.forEach(p => {
      const card = document.createElement('div');
      card.className = 'tab-png-card';
      card.innerHTML = `
        <img src="${p.dataUrl}" alt="Page ${p.pageNum}">
        <div class="row between" style="width:100%; gap:6px;">
          <span style="font-size:11.5px; color:var(--mut);">Page ${p.pageNum}/${p.totalPages} · ${p.width}×${p.height}</span>
          <button type="button" class="ghost sm" style="padding:3px 7px; font-size:11px;">⬇ Save</button>
        </div>
      `;
      card.querySelector('img')?.addEventListener('click', () => {
        const w = window.open();
        if (w) {
          w.document.write(`<title>${escapeHtml(p.filename)}</title><body style="margin:0;background:#111;display:flex;justify-content:center;align-items:center;min-height:100vh;"><img src="${p.dataUrl}" style="max-width:100%;height:auto;box-shadow:0 12px 40px #000;"></body>`);
        }
      });
      card.querySelector('button')?.addEventListener('click', () => {
        triggerDataUrlDownload(p.dataUrl, p.filename);
        setStatus(`📸 Saved ${p.filename}`);
      });
      strip.appendChild(card);
    });
    strip.classList.add('open');
    strip.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    setStatus(`👁 Previewing ${pages.length} mobile PNG page${pages.length === 1 ? '' : 's'} (${pages[0].width}×${pages[0].height}). Click any image to zoom full-size!`);
  }

  async function downloadTablePng() {
    const pages = await buildTablePngPages();
    if (!pages.length) return;
    pages.forEach((p, idx) => {
      setTimeout(() => triggerDataUrlDownload(p.dataUrl, p.filename), idx * 240);
    });
    setStatus(
      pages.length === 1
        ? `📸 Saved handwritten copy image: ${pages[0].filename} (${pages[0].width}×${pages[0].height})`
        : `📸 Saved ${pages.length} handwritten copy images (${pages[0].width}×${pages[0].height}): ${pages.map(p => p.filename).join(', ')}`
    );
  }

  function mirrorSavedTablesLocal(list) {
    try { localStorage.setItem(STORAGE_SAVED_TABLES_KEY, JSON.stringify(list)); } catch { /* ignore */ }
  }

  function readSavedTablesLocal() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_SAVED_TABLES_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function updateSaveBadge(state = '') {
    const badge = $('tabSaveBadge');
    const delBtn = $('btnTabDeleteCurrent');
    if (delBtn) delBtn.style.display = activeSavedTableId ? '' : 'none';
    if (!badge) return;
    if (!activeSavedTableId && !state) {
      badge.style.display = 'none';
      return;
    }
    badge.style.display = '';
    if (state === 'saving') {
      badge.textContent = '💾 Saving...';
      badge.className = 'pill warn';
    } else if (state === 'error') {
      badge.textContent = '💾 Saved (Browser)';
      badge.className = 'pill warn';
    } else {
      badge.textContent = '✓ Saved';
      badge.className = 'pill ready';
    }
  }

  function updateSavedCountButtons() {
    const n = savedTables.length;
    if ($('tabSavedCount')) $('tabSavedCount').textContent = `(${n})`;
    if ($('btnGkSavedTables')) $('btnGkSavedTables').textContent = `📊 Saved Tables (${n})`;
    if ($('btnGpSavedTables')) $('btnGpSavedTables').textContent = `📊 Saved Tables (${n})`;
  }

  function renderSavedTablesBar() {
    updateSavedCountButtons();
    updateSaveBadge();
    const listEl = $('tabSavedList');
    if (!listEl) return;
    if (!savedTables.length) {
      listEl.innerHTML = `<span class="panel-sub" style="font-size:12px;">No saved tables yet. Generate one below and it will be saved automatically!</span>`;
      return;
    }
    listEl.innerHTML = '';
    savedTables.forEach(tbl => {
      const chip = document.createElement('div');
      chip.className = `tab-saved-chip ${tbl.id === activeSavedTableId ? 'active' : ''}`;
      const rowCount = Array.isArray(tbl.rows) ? tbl.rows.length : 0;
      const label = document.createElement('span');
      label.textContent = `${tbl.title || 'Untitled'} (${rowCount})`;
      label.title = `Open "${tbl.title || 'Untitled'}" (${rowCount} rows)`;
      label.addEventListener('click', () => loadSavedTableById(tbl.id));

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'chip-del';
      del.textContent = '✕';
      del.title = 'Delete this saved table';
      del.addEventListener('click', e => {
        e.stopPropagation();
        deleteSavedTableById(tbl.id);
      });

      chip.appendChild(label);
      chip.appendChild(del);
      listEl.appendChild(chip);
    });
  }

  async function fetchSavedTables() {
    try {
      const res = await fetch('/api/loksewa/tables');
      const data = await res.json();
      if (data.ok && Array.isArray(data.tables)) {
        savedTables = data.tables;
        mirrorSavedTablesLocal(savedTables);
        renderSavedTablesBar();
        return savedTables;
      }
    } catch { /* fallback to local */ }
    savedTables = readSavedTablesLocal();
    renderSavedTablesBar();
    return savedTables;
  }

  async function persistCurrentTable({ createNew = false, explicitTable = null } = {}) {
    const tbl = explicitTable || readTableFromDom();
    if (!tbl || !tbl.headers?.length) return null;
    updateSaveBadge('saving');
    const payload = {
      id: createNew ? '' : (activeSavedTableId || ''),
      title: tbl.title || currentTitle || 'लोकसेवा तालिका',
      subtitle: tbl.subtitle || '',
      headers: tbl.headers,
      rows: tbl.rows || [],
      notes: tbl.notes || '',
      focusHint: ($('tabFocusHint')?.value || '').trim(),
      userDemand: ($('tabUserDemand')?.value || '').trim(),
      sourceItems: currentItems
    };
    try {
      const res = await fetch('/api/loksewa/tables/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!data.ok || !data.table) throw new Error(data.error || 'Save failed');
      activeSavedTableId = data.table.id;
      savedTables = Array.isArray(data.tables) ? data.tables : savedTables;
      mirrorSavedTablesLocal(savedTables);
      renderSavedTablesBar();
      updateSaveBadge('saved');
      return data.table;
    } catch {
      const now = Date.now();
      const id = payload.id || `tbl_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const localRec = { ...payload, id, createdAt: now, updatedAt: now };
      activeSavedTableId = id;
      savedTables = [localRec, ...savedTables.filter(t => t.id !== id)];
      mirrorSavedTablesLocal(savedTables);
      renderSavedTablesBar();
      updateSaveBadge('error');
      return localRec;
    }
  }

  function scheduleAutoSave() {
    if (!currentTable) return;
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      persistCurrentTable({ createNew: false });
    }, 450);
  }

  function loadSavedTableById(id) {
    const found = savedTables.find(t => t.id === id);
    if (!found) return;
    activeSavedTableId = found.id;
    currentItems = Array.isArray(found.sourceItems) ? found.sourceItems : [];
    currentTitle = found.title || '';
    if ($('tabFocusHint')) $('tabFocusHint').value = found.focusHint || '';
    if ($('tabUserDemand') && found.userDemand) $('tabUserDemand').value = found.userDemand;
    if ($('tabInputSummary')) {
      $('tabInputSummary').textContent = currentItems.length
        ? `Saved table · ${found.rows?.length || 0} rows · ${currentItems.length} source Q&A(s)`
        : `Saved table · ${found.rows?.length || 0} rows`;
    }
    if ($('btnTabCopyRaw')) $('btnTabCopyRaw').disabled = currentItems.length === 0;
    if ($('btnTabGenerate')) $('btnTabGenerate').disabled = busy || currentItems.length === 0;
    renderTablePreview({
      title: found.title,
      subtitle: found.subtitle,
      headers: found.headers,
      rows: found.rows,
      notes: found.notes
    });
    renderSavedTablesBar();
    setStatus(`📚 Loaded saved table "${found.title}". Any edits you make are auto-saved.`);
    if ($('tabPngPreviewStrip')?.classList.contains('open')) {
      renderPngPreviewStrip();
    }
  }

  async function deleteSavedTableById(id) {
    const target = savedTables.find(t => t.id === id);
    if (!target) return;
    const ok = window.confirm(`Delete saved table "${target.title || 'Untitled'}" permanently?`);
    if (!ok) return;
    try {
      const res = await fetch('/api/loksewa/tables/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      });
      const data = await res.json();
      if (data.ok && Array.isArray(data.tables)) {
        savedTables = data.tables;
      } else {
        savedTables = savedTables.filter(t => t.id !== id);
      }
    } catch {
      savedTables = savedTables.filter(t => t.id !== id);
    }
    mirrorSavedTablesLocal(savedTables);
    if (activeSavedTableId === id) {
      activeSavedTableId = null;
      if (savedTables.length) {
        loadSavedTableById(savedTables[0].id);
      } else {
        renderTablePreview(null);
        renderSavedTablesBar();
      }
    } else {
      renderSavedTablesBar();
    }
    setStatus(`🗑 Deleted saved table "${target.title || 'Untitled'}".`);
  }

  async function generateTable() {
    if (!currentItems.length || busy) return;
    const provider = $('tabProvider')?.value || 'gemini-api';
    const focusHint = ($('tabFocusHint')?.value || '').trim();
    const userDemand = ($('tabUserDemand')?.value || '').trim();
    try { localStorage.setItem(STORAGE_DEMAND_KEY, userDemand); } catch { /* ignore */ }
    setBusy(true);
    setStatus(`✨ Converting ${currentItems.length} Q&A item(s) into a study table via ${provider}...`);
    try {
      const res = await fetch('/api/loksewa/tabularize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          title: currentTitle,
          focusHint,
          userDemand,
          items: currentItems
        })
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'AI table conversion failed.');
      const nextTable = {
        title: data.title,
        subtitle: data.subtitle,
        headers: data.headers,
        rows: data.rows,
        notes: data.notes
      };
      renderTablePreview(nextTable);
      await persistCurrentTable({ createNew: !activeSavedTableId, explicitTable: nextTable });
      setStatus(
        data.fallbackUsed
          ? `⚠️ AI output was not structured JSON — saved fallback Q&A table (${data.rows.length} rows). Try another AI provider or click Convert again.`
          : `✅ Generated & saved ${data.headers.length}-column × ${data.rows.length}-row study table via ${data.provider}!`
      );
    } catch (err) {
      setStatus(`❌ Table conversion error: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  function open({ items = [], title = '', provider = '', autoGenerate = false } = {}) {
    const clean = (Array.isArray(items) ? items : [])
      .map(it => ({
        question: String(it?.question || '').trim(),
        answer: String(it?.answer || '').trim(),
        detail: String(it?.detail || '').trim(),
        source_date: String(it?.source_date || '').trim()
      }))
      .filter(it => it.question || it.answer);

    if (!clean.length) return;
    currentItems = clean;
    currentTitle = String(title || '').trim();
    currentTable = null;
    activeSavedTableId = null;

    const modal = $('tabularModal');
    if (!modal) return;
    if (provider && $('tabProvider')) {
      $('tabProvider').value = provider;
    }
    if ($('tabInputSummary')) {
      $('tabInputSummary').textContent = `${clean.length} Q&A item(s) loaded${currentTitle ? ` · ${currentTitle}` : ''}`;
    }
    if ($('btnTabCopyRaw')) $('btnTabCopyRaw').disabled = false;
    renderTablePreview(null);
    renderSavedTablesBar();
    setStatus(`Loaded ${clean.length} Q&A item(s). Choose an AI provider (or pick a saved table above) and click Convert.`);
    setBusy(false);
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';

    if (autoGenerate) {
      generateTable();
    }
  }

  async function openSaved() {
    const modal = $('tabularModal');
    if (!modal) return;
    await fetchSavedTables();
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
    if (savedTables.length) {
      loadSavedTableById(savedTables[0].id);
    } else {
      currentItems = [];
      currentTitle = '';
      currentTable = null;
      activeSavedTableId = null;
      if ($('tabInputSummary')) $('tabInputSummary').textContent = 'No saved tables yet';
      if ($('btnTabCopyRaw')) $('btnTabCopyRaw').disabled = true;
      if ($('btnTabGenerate')) $('btnTabGenerate').disabled = true;
      renderTablePreview(null);
      renderSavedTablesBar();
      setStatus('No saved tables yet. Select Q&As in GK List Setup or Gorkhapatra and click "Turn into Table (AI)".');
    }
  }

  function close() {
    const modal = $('tabularModal');
    if (modal) modal.classList.remove('open');
    document.body.style.overflow = '';
  }

  function initTabularStudio() {
    const modal = $('tabularModal');
    if (!modal) return;

    $('btnTabClose')?.addEventListener('click', close);
    modal.addEventListener('click', e => {
      if (e.target === modal) close();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && modal.classList.contains('open')) close();
    });

    modal.querySelectorAll('[data-tab-hint]').forEach(btn => {
      btn.addEventListener('click', () => {
        if ($('tabFocusHint')) $('tabFocusHint').value = btn.dataset.tabHint || '';
      });
    });

    const demandEl = $('tabUserDemand');
    if (demandEl) {
      try {
        const savedDemand = localStorage.getItem(STORAGE_DEMAND_KEY);
        if (savedDemand) demandEl.value = savedDemand;
      } catch { /* ignore */ }
      demandEl.addEventListener('input', () => {
        try { localStorage.setItem(STORAGE_DEMAND_KEY, demandEl.value); } catch { /* ignore */ }
      });
    }
    $('btnTabClearDemand')?.addEventListener('click', () => {
      if (demandEl) demandEl.value = '';
      try { localStorage.removeItem(STORAGE_DEMAND_KEY); } catch { /* ignore */ }
    });

    $('btnTabGenerate')?.addEventListener('click', generateTable);

    loadPngSettings();

    const onPngSettingChange = (reRenderHtml = false) => {
      savePngSettings();
      if (reRenderHtml && currentTable) {
        renderTablePreview(readTableFromDom());
      }
      if ($('tabPngPreviewStrip')?.classList.contains('open') && currentTable) {
        renderPngPreviewStrip();
      }
    };

    $('tabThemeStyle')?.addEventListener('change', () => onPngSettingChange(true));
    $('tabAspectRatio')?.addEventListener('change', () => onPngSettingChange(false));
    $('tabFontScale')?.addEventListener('change', () => onPngSettingChange(false));
    $('tabRowsPerPage')?.addEventListener('change', () => onPngSettingChange(false));
    $('tabShowStamp')?.addEventListener('change', () => onPngSettingChange(false));
    $('tabWatermark')?.addEventListener('input', () => onPngSettingChange(false));

    $('btnTabPreviewPng')?.addEventListener('click', renderPngPreviewStrip);
    $('btnTabDownloadPng')?.addEventListener('click', downloadTablePng);

    $('btnTabAddRow')?.addEventListener('click', () => {
      const tbody = $('tabPreviewTable')?.querySelector('tbody');
      const colCount = $('tabPreviewTable')?.querySelectorAll('thead th').length || 0;
      if (!tbody || !colCount) return;
      const tr = document.createElement('tr');
      for (let i = 0; i < colCount; i += 1) {
        const td = document.createElement('td');
        td.contentEditable = 'true';
        td.spellcheck = false;
        td.textContent = '—';
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
      tr.querySelector('td')?.focus();
      scheduleAutoSave();
    });

    $('tabPreviewWrap')?.addEventListener('input', () => {
      scheduleAutoSave();
    });

    $('btnTabDeleteCurrent')?.addEventListener('click', () => {
      if (activeSavedTableId) deleteSavedTableById(activeSavedTableId);
    });

    $('btnGkSavedTables')?.addEventListener('click', openSaved);
    $('btnGpSavedTables')?.addEventListener('click', openSaved);

    fetchSavedTables();

    $('btnTabCopyMd')?.addEventListener('click', async () => {
      const md = toMarkdown(readTableFromDom());
      if (!md) return;
      await writeClipboard(md);
      setStatus('📋 Copied Markdown table to clipboard!');
    });

    $('btnTabCopyTsv')?.addEventListener('click', async () => {
      const tsv = toTsv(readTableFromDom());
      if (!tsv) return;
      await writeClipboard(tsv);
      setStatus('📊 Copied tab-separated table — paste directly into Excel, Google Sheets, or Word!');
    });

    $('btnTabCopyPlain')?.addEventListener('click', async () => {
      const txt = toPlainText(readTableFromDom());
      if (!txt) return;
      await writeClipboard(txt);
      setStatus('📝 Copied clean plain-text table to clipboard!');
    });

    $('btnTabDownloadCsv')?.addEventListener('click', () => {
      const tbl = readTableFromDom();
      const csv = toCsv(tbl);
      if (!csv) return;
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeName = (tbl.title || 'loksewa-table')
        .replace(/[\\/:*?"<>|]+/g, '')
        .replace(/\s+/g, '_')
        .slice(0, 48) || 'loksewa-table';
      a.href = url;
      a.download = `${safeName}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`💾 Downloaded ${safeName}.csv (UTF-8 for Excel/Sheets).`);
    });

    $('btnTabCopyRaw')?.addEventListener('click', async () => {
      const res = await copyQaText(currentItems, currentTitle);
      if (res.ok) setStatus(`📋 Copied ${res.count} raw Q&A item(s) to clipboard!`);
    });
  }

  window.LoksewaTabular = {
    formatQaText,
    copyQaText,
    open,
    openSaved,
    close,
    init: initTabularStudio
  };
})();
