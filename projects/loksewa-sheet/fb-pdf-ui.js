(() => {
  const API = '/api/loksewa/fb-pdf';
  const LETTERS = ['A', 'B', 'C', 'D'];
  const $ = id => document.getElementById(id);

  let state = {
    config: null,
    library: [],
    activeItemId: null,
    busy: false,
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtSize(bytes) {
    const n = Number(bytes || 0);
    if (!n) return '—';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  async function api(subPath, opts = {}) {
    const res = await fetch(`${API}${subPath}`, {
      headers: { 'Content-Type': 'application/json' },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function setStatus(id, msg, isErr = false) {
    const el = $(id);
    if (!el) return;
    el.textContent = msg || '';
    el.style.color = isErr ? '#ff8e8b' : 'var(--gold)';
  }

  function renderConfig() {
    const cfg = state.config || {};
    const badge = $('fbPdfKeyBadge');
    if (badge) {
      if (cfg.hasApiKey) {
        badge.className = 'pill ready';
        const countLabel = cfg.keyCount > 1 ? `${cfg.keyCount} keys auto-loaded` : 'Key auto-loaded';
        badge.textContent = `✓ Gemini API Ready (${countLabel} · ${cfg.keySource})`;
      } else {
        badge.className = 'pill warn';
        badge.textContent = 'No local Gemini keys found (use Gemini Browser)';
      }
    }
    if ($('fbPdfEngine') && cfg.defaultEngine) {
      $('fbPdfEngine').value = cfg.defaultEngine;
    }
    if ($('fbPdfModel') && cfg.defaultModel) {
      $('fbPdfModel').value = cfg.defaultModel;
    }
  }

  function renderLibrary() {
    const listEl = $('fbPdfLibraryList');
    if (!listEl) return;
    if (!state.library.length) {
      listEl.innerHTML = '<div class="panel-sub">No PDFs yet. Paste a Facebook post URL or upload an existing PDF above.</div>';
      return;
    }

    listEl.innerHTML = state.library.map(item => {
      const ext = item.extraction;
      const isSelected = item.id === state.activeItemId;
      const gkCount = ext?.gkQuestions?.length || 0;
      const subjCount = ext?.subjectiveQas?.length || 0;
      const factCount = ext?.keyFacts?.length || 0;
      const secCount = ext?.sections?.length || 0;

      const badges = [];
      if (item.imageCount) badges.push(`<span class="pill">${item.imageCount} imgs</span>`);
      badges.push(`<span class="pill">${fmtSize(item.sizeBytes)}</span>`);
      if (ext) {
        badges.push(`<span class="pill ready">✓ ${esc(ext.detectedType || 'extracted')}</span>`);
        if (gkCount) badges.push(`<span class="pill ready">${gkCount} GK MCQs</span>`);
        if (subjCount) badges.push(`<span class="pill">${subjCount} Subjective</span>`);
        if (factCount || secCount) badges.push(`<span class="pill">${factCount} facts · ${secCount} sections</span>`);
      }

      return `
        <div class="set-tab ${isSelected ? 'active' : ''}" style="cursor:default; gap:8px; padding:12px 14px;">
          <div class="row between">
            <div style="min-width:0;">
              <strong style="font-size:14.5px;">📄 ${esc(item.title)}</strong>
              <div class="row" style="gap:6px; margin-top:4px;">
                ${badges.join('')}
                <small>${esc(fmtDate(item.createdAt))}</small>
              </div>
              ${item.sourceUrl ? `<small style="display:block; margin-top:3px; word-break:break-all; color:var(--blue);">${esc(item.sourceUrl)}</small>` : ''}
            </div>
            <div class="row" style="gap:6px;">
              ${item.pdfUrl ? `<a href="${esc(item.pdfUrl)}" target="_blank" rel="noopener" style="text-decoration:none;"><button type="button" class="ghost sm">👁 Open PDF</button></a>` : ''}
              ${item.pdfUrl ? `<a href="${esc(item.pdfUrl)}" download="${esc(item.pdfFile || 'document.pdf')}" style="text-decoration:none;"><button type="button" class="ghost sm">⬇ Save PDF</button></a>` : ''}
              <button type="button" class="primary sm" data-fb-action="extract" data-id="${esc(item.id)}" ${state.busy ? 'disabled' : ''}>🤖 ${ext ? 'Re-Extract' : 'Extract with Gemini'}</button>
              ${ext ? `<button type="button" class="gold sm" data-fb-action="view" data-id="${esc(item.id)}">📋 View Extracted</button>` : ''}
              <button type="button" class="danger sm" data-fb-action="delete" data-id="${esc(item.id)}" ${state.busy ? 'disabled' : ''}>🗑</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  function buildMarkdownFromExtraction(item) {
    const ext = item?.extraction;
    if (!ext) return '';
    const lines = [];
    lines.push(`# ${ext.title || item.title || 'Extracted Study Material'}`);
    if (item.sourceUrl) lines.push(`> Source: ${item.sourceUrl}`);
    lines.push('');
    if (ext.summary) {
      lines.push(`## Summary`);
      lines.push(ext.summary);
      lines.push('');
    }
    if (ext.gkQuestions?.length) {
      lines.push(`## GK / Objective Questions (${ext.gkQuestions.length})`);
      ext.gkQuestions.forEach((q, idx) => {
        lines.push(`### ${idx + 1}. ${q.question}`);
        (q.options || []).forEach((opt, i) => {
          const mark = i === q.correctIndex ? ' ✅' : '';
          lines.push(`- **${LETTERS[i] || i + 1}.** ${opt}${mark}`);
        });
        if (q.extraInfo) lines.push(`- *Note:* ${q.extraInfo}`);
        lines.push('');
      });
    }
    if (ext.subjectiveQas?.length) {
      lines.push(`## Subjective Questions & Answers (${ext.subjectiveQas.length})`);
      ext.subjectiveQas.forEach((qa, idx) => {
        const marks = qa.marksHint ? ` (${qa.marksHint})` : '';
        lines.push(`### ${idx + 1}. ${qa.question}${marks}`);
        if (qa.answerPoints?.length) {
          qa.answerPoints.forEach(p => lines.push(`- ${p}`));
          lines.push('');
        }
        if (qa.fullAnswer) {
          lines.push(qa.fullAnswer);
          lines.push('');
        }
        if (qa.keyTerms?.length) {
          lines.push(`**Key Terms:** ${qa.keyTerms.join(', ')}`);
          lines.push('');
        }
      });
    }
    if (ext.keyFacts?.length) {
      lines.push(`## Key Memorizable Facts`);
      ext.keyFacts.forEach(f => lines.push(`- ${f}`));
      lines.push('');
    }
    if (ext.sections?.length) {
      ext.sections.forEach(sec => {
        lines.push(`## ${sec.heading}`);
        (sec.bullets || []).forEach(b => lines.push(`- ${b}`));
        lines.push('');
      });
    }
    if (ext.tables?.length) {
      ext.tables.forEach(t => {
        lines.push(`## ${t.title || 'Table'}`);
        if (t.headers?.length) {
          lines.push(`| ${t.headers.join(' | ')} |`);
          lines.push(`| ${t.headers.map(() => '---').join(' | ')} |`);
          (t.rows || []).forEach(r => lines.push(`| ${r.join(' | ')} |`));
          lines.push('');
        }
      });
    }
    return lines.join('\n').trim();
  }

  function renderActiveExtraction() {
    const panel = $('fbPdfResultPanel');
    const body = $('fbPdfResultBody');
    if (!panel || !body) return;

    const item = state.library.find(i => i.id === state.activeItemId);
    const ext = item?.extraction;
    if (!item || !ext) {
      panel.style.display = 'none';
      return;
    }

    panel.style.display = 'block';
    $('fbPdfResultTitle').textContent = `✨ ${ext.title || item.title}`;
    $('fbPdfResultMeta').textContent = `Detected: ${(ext.detectedType || 'info').toUpperCase()} · Engine: ${ext.engine || 'gemini-api'} (${ext.model || ''}) · Extracted: ${fmtDate(ext.extractedAt)}`;

    const hasGk = Array.isArray(ext.gkQuestions) && ext.gkQuestions.length > 0;
    const hasNotesOrSubj = (ext.subjectiveQas?.length || 0) > 0 || (ext.sections?.length || 0) > 0 || (ext.keyFacts?.length || 0) > 0;

    if ($('fbPdfChunkWrap')) $('fbPdfChunkWrap').style.display = hasGk ? 'inline-flex' : 'none';
    if ($('btnFbSendPartsToGk')) $('btnFbSendPartsToGk').style.display = hasGk ? 'inline-flex' : 'none';
    $('btnFbSendToGk').style.display = hasGk ? 'inline-flex' : 'none';
    $('btnFbAppendToGk').style.display = hasGk ? 'inline-flex' : 'none';
    $('btnFbConvertToGk').style.display = hasNotesOrSubj ? 'inline-flex' : 'none';
    updateSplitButtonLabel(ext.gkQuestions?.length || 0);

    const blocks = [];

    if (ext.summary) {
      blocks.push(`
        <div style="background:#121219; border:1px solid var(--line); border-radius:11px; padding:12px 14px;">
          <strong style="color:var(--gold); font-size:12.5px; text-transform:uppercase; letter-spacing:.08em;">Summary</strong>
          <p style="margin:6px 0 0;">${esc(ext.summary)}</p>
        </div>
      `);
    }

    if (hasGk) {
      const cards = ext.gkQuestions.map((q, idx) => {
        const optsHtml = (q.options || []).map((opt, i) => {
          const isRight = i === q.correctIndex;
          return `<div style="padding:5px 9px; border-radius:7px; border:1px solid ${isRight ? '#2f7d54' : 'var(--line)'}; background:${isRight ? '#133524' : '#181822'}; color:${isRight ? 'var(--ok)' : 'var(--ink)'}; font-size:13px;">
            <strong>${LETTERS[i] || i + 1}.</strong> ${esc(opt)} ${isRight ? '✓' : ''}
          </div>`;
        }).join('');
        return `
          <div style="background:#121219; border:1px solid var(--line); border-radius:11px; padding:12px 14px;">
            <div style="font-weight:700; margin-bottom:8px;"><span class="q-num">Q${idx + 1}</span> ${esc(q.question)}</div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:7px;">${optsHtml}</div>
            ${q.extraInfo ? `<div style="margin-top:7px; font-size:12.5px; color:var(--gold);">💡 ${esc(q.extraInfo)}</div>` : ''}
          </div>
        `;
      }).join('');
      blocks.push(`
        <div>
          <h3 style="margin:0 0 8px; font-size:14.5px; color:var(--ok);">📝 Extracted GK / Objective Questions (${ext.gkQuestions.length})</h3>
          <div style="display:flex; flex-direction:column; gap:9px;">${cards}</div>
        </div>
      `);
    }

    if (ext.subjectiveQas?.length) {
      const cards = ext.subjectiveQas.map((qa, idx) => `
        <div style="background:#121219; border:1px solid var(--line); border-radius:11px; padding:13px 15px;">
          <div class="row between" style="margin-bottom:6px;">
            <strong style="font-size:14.5px; color:var(--gold);">${idx + 1}. ${esc(qa.question)}</strong>
            ${qa.marksHint ? `<span class="pill">${esc(qa.marksHint)}</span>` : ''}
          </div>
          ${qa.answerPoints?.length ? `<ul style="margin:6px 0 8px 18px; padding:0;">${qa.answerPoints.map(p => `<li style="margin-bottom:4px;">${esc(p)}</li>`).join('')}</ul>` : ''}
          ${qa.fullAnswer ? `<div style="white-space:pre-wrap; font-size:13.5px; color:#e4e3ec; background:#171720; padding:10px 12px; border-radius:8px; border:1px solid var(--line);">${esc(qa.fullAnswer)}</div>` : ''}
          ${qa.keyTerms?.length ? `<div class="row" style="gap:6px; margin-top:8px;">${qa.keyTerms.map(t => `<span class="pill">${esc(t)}</span>`).join('')}</div>` : ''}
        </div>
      `).join('');
      blocks.push(`
        <div>
          <h3 style="margin:0 0 8px; font-size:14.5px; color:var(--blue);">📖 Subjective Questions &amp; Answers (${ext.subjectiveQas.length})</h3>
          <div style="display:flex; flex-direction:column; gap:10px;">${cards}</div>
        </div>
      `);
    }

    if (ext.keyFacts?.length) {
      blocks.push(`
        <div style="background:#121219; border:1px solid var(--line); border-radius:11px; padding:12px 14px;">
          <strong style="color:var(--gold); font-size:13px;">⭐ High-Yield Key Facts (${ext.keyFacts.length})</strong>
          <ul style="margin:8px 0 0 18px; padding:0;">
            ${ext.keyFacts.map(f => `<li style="margin-bottom:4px;">${esc(f)}</li>`).join('')}
          </ul>
        </div>
      `);
    }

    if (ext.sections?.length) {
      const secHtml = ext.sections.map(sec => `
        <div style="background:#121219; border:1px solid var(--line); border-radius:11px; padding:12px 14px;">
          <strong style="color:var(--ink); font-size:14px;">${esc(sec.heading)}</strong>
          <ul style="margin:6px 0 0 18px; padding:0;">
            ${(sec.bullets || []).map(b => `<li style="margin-bottom:4px;">${esc(b)}</li>`).join('')}
          </ul>
        </div>
      `).join('');
      blocks.push(`
        <div>
          <h3 style="margin:0 0 8px; font-size:14.5px; color:var(--gold);">📚 Structured Study Notes (${ext.sections.length} sections)</h3>
          <div style="display:flex; flex-direction:column; gap:9px;">${secHtml}</div>
        </div>
      `);
    }

    if (ext.tables?.length) {
      const tblHtml = ext.tables.map(t => `
        <div style="background:#121219; border:1px solid var(--line); border-radius:11px; padding:12px 14px; overflow:auto;">
          <strong style="color:var(--gold); display:block; margin-bottom:8px;">📊 ${esc(t.title || 'Table')}</strong>
          <table class="tab-study-table" style="width:100%; border-collapse:collapse;">
            <thead><tr>${(t.headers || []).map(h => `<th style="text-align:left; padding:7px 9px; border:1px solid var(--line); background:#1d1d29;">${esc(h)}</th>`).join('')}</tr></thead>
            <tbody>${(t.rows || []).map(r => `<tr>${r.map(c => `<td style="padding:7px 9px; border:1px solid var(--line);">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
          </table>
        </div>
      `).join('');
      blocks.push(tblHtml);
    }

    body.innerHTML = blocks.join('') || '<div class="panel-sub">No structured items were extracted.</div>';
  }

  async function loadState() {
    try {
      const data = await api('/state');
      state.config = data.config;
      state.library = data.library || [];
      if (!state.activeItemId && state.library.length) {
        const withExt = state.library.find(i => i.extraction);
        if (withExt) state.activeItemId = withExt.id;
      }
      renderConfig();
      renderLibrary();
      renderActiveExtraction();
    } catch (err) {
      setStatus('fbPdfDownloadStatus', `Failed to load FB-PDF studio: ${err.message}`, true);
    }
  }

  async function handleDownloadFbPdf() {
    const url = ($('fbPdfUrl')?.value || '').trim();
    if (!url) {
      setStatus('fbPdfDownloadStatus', 'Please paste a Facebook post or photo album URL first.', true);
      return;
    }
    state.busy = true;
    $('btnFbDownloadPdf').disabled = true;
    renderLibrary();
    setStatus('fbPdfDownloadStatus', '⏳ Downloading Facebook images via gallery-dl and compiling PDF…');
    try {
      const data = await api('/download', {
        method: 'POST',
        body: JSON.stringify({
          url,
          title: ($('fbPdfTitle')?.value || '').trim(),
          addLinks: Boolean($('fbPdfAddLinks')?.checked),
          cookiesFromBrowser: $('fbPdfCookies')?.value || '',
        }),
      });
      state.library = data.library || [];
      state.activeItemId = data.item?.id || null;
      $('fbPdfUrl').value = '';
      $('fbPdfTitle').value = '';
      setStatus('fbPdfDownloadStatus', `✓ PDF created (${data.item?.imageCount || 0} images, ${fmtSize(data.item?.sizeBytes)}). Click "Extract with Gemini" below!`);
      renderLibrary();
      renderActiveExtraction();
    } catch (err) {
      setStatus('fbPdfDownloadStatus', `✕ Download failed: ${err.message}`, true);
    } finally {
      state.busy = false;
      $('btnFbDownloadPdf').disabled = false;
      renderLibrary();
    }
  }

  async function handleUploadPdfFile(file) {
    if (!file) return;
    state.busy = true;
    setStatus('fbPdfDownloadStatus', `⏳ Uploading ${file.name}…`);
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const data = await api('/upload', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          title: ($('fbPdfTitle')?.value || '').trim() || file.name.replace(/\.pdf$/i, ''),
          base64,
        }),
      });
      state.library = data.library || [];
      state.activeItemId = data.item?.id || null;
      setStatus('fbPdfDownloadStatus', `✓ Uploaded "${data.item?.title}" (${fmtSize(data.item?.sizeBytes)}). Click "Extract with Gemini" below!`);
      renderLibrary();
      renderActiveExtraction();
    } catch (err) {
      setStatus('fbPdfDownloadStatus', `✕ Upload failed: ${err.message}`, true);
    } finally {
      state.busy = false;
      $('fbPdfUploadInput').value = '';
      renderLibrary();
    }
  }

  async function handleExtract(itemId) {
    const engine = $('fbPdfEngine')?.value || 'gemini-api';
    const model = $('fbPdfModel')?.value || 'gemini-3.5-flash-lite';
    const contentType = $('fbPdfContentType')?.value || 'auto';
    const language = $('fbPdfLang')?.value || 'auto';
    const customInstruction = ($('fbPdfCustomNote')?.value || '').trim();
    const apiKey = ($('fbPdfApiKey')?.value || '').trim();

    state.busy = true;
    state.activeItemId = itemId;
    renderLibrary();
    const label = engine === 'gemini-browser' ? 'Gemini Browser (Debug Chrome)' : `Gemini API (${model})`;
    setStatus('fbPdfDownloadStatus', `⏳ Extracting content using ${label}… this may take 15–60 seconds for multi-page PDFs.`);
    setStatus('fbPdfExtractStatus', `⏳ Running ${label}…`);

    try {
      const data = await api('/extract', {
        method: 'POST',
        body: JSON.stringify({
          itemId,
          engine,
          model,
          contentType,
          language,
          customInstruction,
          apiKey,
        }),
      });
      state.library = data.library || [];
      state.activeItemId = itemId;
      const ext = data.extraction;
      const summary = [
        ext?.gkQuestions?.length ? `${ext.gkQuestions.length} GK MCQs` : '',
        ext?.subjectiveQas?.length ? `${ext.subjectiveQas.length} Subjective Q&As` : '',
        ext?.sections?.length ? `${ext.sections.length} Note Sections` : '',
        ext?.keyFacts?.length ? `${ext.keyFacts.length} Key Facts` : '',
      ].filter(Boolean).join(', ') || 'Content extracted';
      setStatus('fbPdfDownloadStatus', `✓ Extracted: ${summary}!`);
      setStatus('fbPdfExtractStatus', `✓ Extraction complete (${summary}).`);
      renderLibrary();
      renderActiveExtraction();
      $('fbPdfResultPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      setStatus('fbPdfDownloadStatus', `✕ Extraction failed: ${err.message}`, true);
      setStatus('fbPdfExtractStatus', `✕ Extraction failed: ${err.message}`, true);
    } finally {
      state.busy = false;
      renderLibrary();
    }
  }

  async function handleConvertToGk() {
    const item = state.library.find(i => i.id === state.activeItemId);
    if (!item) return;
    state.busy = true;
    $('btnFbConvertToGk').disabled = true;
    setStatus('fbPdfExtractStatus', '⏳ Converting extracted notes/subjective answers into Loksewa GK MCQs…');
    try {
      const data = await api('/convert-to-gk', {
        method: 'POST',
        body: JSON.stringify({
          itemId: item.id,
          count: 15,
          engine: $('fbPdfEngine')?.value || 'gemini-api',
          model: $('fbPdfModel')?.value || 'gemini-3.5-flash-lite',
          apiKey: ($('fbPdfApiKey')?.value || '').trim(),
        }),
      });
      state.library = data.library || [];
      setStatus('fbPdfExtractStatus', `✓ Generated ${data.gkQuestions?.length || 0} GK MCQs! Click "Send GK Questions to Video Studio" to use them.`);
      renderLibrary();
      renderActiveExtraction();
    } catch (err) {
      setStatus('fbPdfExtractStatus', `✕ Conversion failed: ${err.message}`, true);
    } finally {
      state.busy = false;
      $('btnFbConvertToGk').disabled = false;
    }
  }

  function toNepaliDigits(num) {
    const map = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
    return String(num).replace(/\d/g, d => map[Number(d)]);
  }

  function updateSplitButtonLabel(totalCount) {
    const btn = $('btnFbSendPartsToGk');
    if (!btn) return;
    const perPart = Math.max(1, Math.min(100, Number($('fbPdfChunkSize')?.value) || 10));
    const parts = Math.max(1, Math.ceil((totalCount || 0) / perPart));
    btn.textContent = `🚀 Send as ${parts} Part${parts === 1 ? '' : 's'} (${perPart} each)`;
  }

  function detectLangAndTitle(item, ext) {
    const sampleText = (ext.gkQuestions || []).slice(0, 5).map(q => q.question || '').join(' ');
    const isNepali = /[\u0900-\u097f]/.test(sampleText) || (!/english/i.test(ext.language || '') && /[\u0900-\u097f]/.test(item?.title || ''));
    const lang = isNepali ? 'Nepali' : 'English';
    // Prefer Nepali PDF title when questions are Nepali
    const baseTitle = (isNepali && /[\u0900-\u097f]/.test(item?.title || ''))
      ? item.title.trim()
      : (ext.title || item?.title || (isNepali ? 'सामान्यज्ञान महत्वपूर्ण प्रश्नोत्तर' : 'FB PDF GK Set')).trim();
    return { lang, isNepali, baseTitle };
  }

  function mapGkQuestionsForStudio(gkList) {
    return (gkList || []).map((q, idx) => {
      const options = Array.isArray(q.options) ? q.options.slice(0, 4).map(o => String(o ?? '').trim()) : [];
      const correctIdx = Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < options.length
        ? q.correctIndex
        : 0;
      const answer = String(q.answer || q.answerText || options[correctIdx] || options[0] || '').trim();
      return {
        question: String(q.question || '').trim(),
        options,
        answer,
        explanation: String(q.explanation || q.extraInfo || '').trim(),
        imagePrompt: String(q.imagePrompt || '').trim()
          || `Ultra-realistic DSLR editorial photograph representing Nepal Loksewa general knowledge topic ${idx + 1}, natural lighting, crisp sharp focus, centered subject, no text, no letters, no numbers, no watermark`,
      };
    });
  }

  async function sendExtractedGkToStudio(appendToActive = false) {
    const item = state.library.find(i => i.id === state.activeItemId);
    const ext = item?.extraction;
    if (!ext?.gkQuestions?.length) return;
    if (typeof window.__loksewaImportQuestions !== 'function') {
      setStatus('fbPdfExtractStatus', 'Main GK Studio import hook is not ready.', true);
      return;
    }
    const questions = mapGkQuestionsForStudio(ext.gkQuestions);
    const { lang, isNepali, baseTitle } = detectLangAndTitle(item, ext);
    await window.__loksewaImportQuestions({
      name: baseTitle,
      bannerTitle: baseTitle,
      lang,
      partLabel: isNepali ? 'भाग-१' : 'Part-1',
      voice: 'Kore',
      questions,
      appendToActive,
    });
  }

  async function sendExtractedGkSplitParts() {
    const item = state.library.find(i => i.id === state.activeItemId);
    const ext = item?.extraction;
    if (!ext?.gkQuestions?.length) return;
    if (typeof window.__loksewaImportQuestions !== 'function') {
      setStatus('fbPdfExtractStatus', 'Main GK Studio import hook is not ready.', true);
      return;
    }
    const perPart = Math.max(1, Math.min(100, Number($('fbPdfChunkSize')?.value) || 10));
    const allQs = mapGkQuestionsForStudio(ext.gkQuestions);
    const chunks = [];
    for (let i = 0; i < allQs.length; i += perPart) {
      chunks.push(allQs.slice(i, i + perPart));
    }
    const { lang, isNepali, baseTitle } = detectLangAndTitle(item, ext);

    // Import in reverse order silently so Part 1 ends up at the very top of Question Sets, then open Part 1!
    for (let idx = chunks.length - 1; idx >= 0; idx--) {
      const partNum = idx + 1;
      const partLabel = isNepali ? `भाग-${toNepaliDigits(partNum)}` : `Part-${partNum}`;
      const isFirst = idx === 0;
      await window.__loksewaImportQuestions({
        name: `${baseTitle} (${partLabel})`,
        bannerTitle: baseTitle,
        lang,
        partLabel,
        voice: 'Kore',
        questions: chunks[idx],
        appendToActive: false,
        silent: !isFirst,
      });
    }
  }

  async function saveConfig(patch) {
    try {
      const data = await api('/config', {
        method: 'POST',
        body: JSON.stringify(patch),
      });
      state.config = data.config;
      renderConfig();
      setStatus('fbPdfDownloadStatus', '✓ Gemini settings saved locally.');
    } catch (err) {
      setStatus('fbPdfDownloadStatus', `✕ Could not save settings: ${err.message}`, true);
    }
  }

  function wireEvents() {
    $('btnFbDownloadPdf')?.addEventListener('click', handleDownloadFbPdf);
    $('btnFbUploadPdf')?.addEventListener('click', () => $('fbPdfUploadInput')?.click());
    $('fbPdfUploadInput')?.addEventListener('change', e => handleUploadPdfFile(e.target.files?.[0]));
    $('btnFbRefreshLib')?.addEventListener('click', loadState);

    $('btnFbSaveKey')?.addEventListener('click', () => {
      const key = ($('fbPdfApiKey')?.value || '').trim();
      if (!key) return setStatus('fbPdfDownloadStatus', 'Paste a Gemini API key first.', true);
      saveConfig({
        geminiApiKey: key,
        defaultEngine: $('fbPdfEngine')?.value || 'gemini-api',
        defaultModel: $('fbPdfModel')?.value || 'gemini-2.5-flash',
      }).then(() => { $('fbPdfApiKey').value = ''; });
    });

    $('btnFbClearKey')?.addEventListener('click', () => {
      $('fbPdfApiKey').value = '';
      saveConfig({ clearApiKey: true });
    });

    $('fbPdfEngine')?.addEventListener('change', () => saveConfig({ defaultEngine: $('fbPdfEngine').value }));
    $('fbPdfModel')?.addEventListener('change', () => saveConfig({ defaultModel: $('fbPdfModel').value }));

    $('fbPdfLibraryList')?.addEventListener('click', async e => {
      const btn = e.target.closest('button[data-fb-action]');
      if (!btn) return;
      const action = btn.dataset.fbAction;
      const id = btn.dataset.id;
      if (action === 'extract') {
        await handleExtract(id);
      } else if (action === 'view') {
        state.activeItemId = id;
        renderLibrary();
        renderActiveExtraction();
        $('fbPdfResultPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (action === 'delete') {
        if (!confirm('Delete this PDF and its extracted notes from the library?')) return;
        try {
          const data = await api(`/item/${encodeURIComponent(id)}`, { method: 'DELETE' });
          state.library = data.library || [];
          if (state.activeItemId === id) state.activeItemId = null;
          renderLibrary();
          renderActiveExtraction();
        } catch (err) {
          setStatus('fbPdfDownloadStatus', `✕ Delete failed: ${err.message}`, true);
        }
      }
    });

    $('fbPdfChunkSize')?.addEventListener('input', () => {
      const item = state.library.find(i => i.id === state.activeItemId);
      updateSplitButtonLabel(item?.extraction?.gkQuestions?.length || 0);
    });
    $('btnFbSendPartsToGk')?.addEventListener('click', sendExtractedGkSplitParts);
    $('btnFbSendToGk')?.addEventListener('click', () => sendExtractedGkToStudio(false));
    $('btnFbAppendToGk')?.addEventListener('click', () => sendExtractedGkToStudio(true));
    $('btnFbConvertToGk')?.addEventListener('click', handleConvertToGk);

    $('btnFbCopyMd')?.addEventListener('click', async () => {
      const item = state.library.find(i => i.id === state.activeItemId);
      const md = buildMarkdownFromExtraction(item);
      if (!md) return;
      await navigator.clipboard.writeText(md);
      setStatus('fbPdfExtractStatus', '✓ Copied clean Markdown study notes to clipboard.');
    });

    $('btnFbDownloadMd')?.addEventListener('click', () => {
      const item = state.library.find(i => i.id === state.activeItemId);
      const md = buildMarkdownFromExtraction(item);
      if (!md) return;
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(item?.title || 'extracted-notes').replace(/[^a-zA-Z0-9_-]+/g, '-')}.md`;
      a.click();
      URL.revokeObjectURL(a.href);
    });

    $('btnFbCopyJson')?.addEventListener('click', async () => {
      const item = state.library.find(i => i.id === state.activeItemId);
      if (!item?.extraction) return;
      await navigator.clipboard.writeText(JSON.stringify(item.extraction, null, 2));
      setStatus('fbPdfExtractStatus', '✓ Copied structured JSON to clipboard.');
    });
  }

  wireEvents();
  window.__fbPdfOnTabOpen = () => loadState();
})();
