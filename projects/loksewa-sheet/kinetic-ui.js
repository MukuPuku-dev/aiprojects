(() => {
  const KINETIC_STORAGE_KEY = 'loksewa_kinetic_scripts_v1';
  const $ = id => document.getElementById(id);

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  let scripts = loadScripts();
  let activeId = scripts[0]?.id || 'kinetic-nepal-5';
  let imgMap = new Map();
  let uploadTargetFile = null;
  let pasteTargetIdx = null;
  let activeJobId = null;
  let pollTimer = null;
  const archiveStateByIdx = new Map(); // idx -> { open, loading, query, fallbackQuery, results, error }

  function loadScripts() {
    const defaults = clone(window.KINETIC_SAMPLE_SCRIPTS || []);
    try {
      const raw = localStorage.getItem(KINETIC_STORAGE_KEY);
      if (!raw) return defaults;
      const saved = JSON.parse(raw);
      if (!Array.isArray(saved) || !saved.length) return defaults;
      const byId = new Map(saved.map(s => [s.id, s]));
      for (const d of defaults) if (!byId.has(d.id)) saved.push(d);
      return saved;
    } catch { return defaults; }
  }

  function persistScripts() {
    try { localStorage.setItem(KINETIC_STORAGE_KEY, JSON.stringify(scripts)); } catch {}
  }

  function getActive() {
    return scripts.find(s => s.id === activeId) || scripts[0];
  }

  function slideFile(idx) {
    return `slide_${String(idx + 1).padStart(2, '0')}.jpg`;
  }

  function blobToJpegDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const readRaw = () => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Failed to read image data'));
        reader.readAsDataURL(blob);
      };
      if (blob.type === 'image/jpeg') {
        readRaw();
        return;
      }
      const objUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || img.width;
          canvas.height = img.naturalHeight || img.height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#0c0c10';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
          URL.revokeObjectURL(objUrl);
          resolve(dataUrl);
        } catch {
          URL.revokeObjectURL(objUrl);
          readRaw();
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        readRaw();
      };
      img.src = objUrl;
    });
  }

  async function uploadSlideImageBlob(idx, blob, label = 'Uploaded') {
    const s = getActive();
    if (!s || !blob) return;
    const fname = slideFile(idx);
    $('kinStatus').textContent = `⏳ Saving photo for Slide ${idx + 1}...`;
    try {
      const dataUrl = await blobToJpegDataUrl(blob);
      const r = await fetch('/api/loksewa/upload-image', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setId: s.id, filename: fname, dataUrl })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Upload failed');
      pasteTargetIdx = null;
      $('kinStatus').textContent = `✅ ${label} photo for Slide ${idx + 1} (${fname}).`;
      await refreshImages();
    } catch (err) {
      $('kinStatus').textContent = `❌ Photo save failed: ${err.message}`;
    }
  }

  function extractImageFromDataTransfer(dt) {
    if (!dt) return null;
    if (dt.files && dt.files.length) {
      for (const f of dt.files) {
        if (f && f.type && f.type.startsWith('image/')) return f;
      }
    }
    if (dt.items && dt.items.length) {
      for (const item of dt.items) {
        if (item.kind === 'file' && item.type && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) return f;
        }
      }
    }
    return null;
  }

  function armSlideForPaste(idx) {
    pasteTargetIdx = idx;
    const list = $('kinSlideList');
    if (!list) return;
    list.querySelectorAll('.img-frame.paste-ready').forEach(el => el.classList.remove('paste-ready'));
    const frame = list.querySelector(`.q-card[data-slide-idx="${idx}"] .img-frame`);
    if (frame) {
      frame.classList.add('paste-ready');
      frame.focus();
    }
    $('kinStatus').textContent = `📋 Slide ${idx + 1} ready — press Ctrl+V now to paste a photo.`;
  }

  async function pasteFromClipboardForSlide(idx) {
    if (navigator.clipboard && typeof navigator.clipboard.read === 'function') {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const preferred = ['image/png', 'image/jpeg', 'image/webp'];
          const imgType = preferred.find(t => item.types.includes(t))
            || item.types.find(t => t.startsWith('image/') && t !== 'image/svg+xml');
          if (imgType) {
            const blob = await item.getType(imgType);
            await uploadSlideImageBlob(idx, blob, 'Pasted');
            return;
          }
        }
        $('kinStatus').textContent = '⚠️ No photo found in clipboard. Copy an image or take a screenshot first, then click Paste or press Ctrl+V.';
        return;
      } catch {
        // Permission denied or clipboard.read() blocked in this context — fall back to Ctrl+V
      }
    }
    armSlideForPaste(idx);
  }

  function renderTabs() {
    const wrap = $('kinScriptTabs');
    if (!wrap) return;
    wrap.innerHTML = '';
    for (const s of scripts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `set-tab ${s.id === activeId ? 'active' : ''}`;
      const lc = s.lang === 'English' ? 'en' : (s.lang === 'Nepali' ? 'ne' : 'custom');
      btn.innerHTML = `
        <div class="set-tab-top">
          <span class="lang-tag ${lc}">${esc(s.lang || 'Custom')}</span>
          <small>${s.slides.length} slides</small>
        </div>
        <strong>${esc(s.name)}</strong>
        <small>${esc(s.title || '')}</small>
      `;
      btn.addEventListener('click', () => selectScript(s.id));
      wrap.appendChild(btn);
    }
  }

  function syncMeta() {
    const s = getActive();
    if (!s) return;
    $('kinTitle').value = s.title || '';
    $('kinHook').value = s.hook || '';
    $('kinOutro').value = s.outro || '';
    $('kinTheme').value = s.theme || 'random';
    $('kinVoice').value = s.voice || 'Kore';
  }

  function renderSlides() {
    const s = getActive();
    const list = $('kinSlideList');
    if (!s || !list) return;
    list.innerHTML = '';

    s.slides.forEach((sl, idx) => {
      const fname = slideFile(idx);
      const saved = imgMap.get(fname);
      const card = document.createElement('div');
      card.className = `q-card ${saved ? 'has-img' : ''}`;
      card.dataset.slideIdx = String(idx);

      const left = document.createElement('div');
      left.innerHTML = `
        <div class="q-head">
          <span class="q-num">Slide ${idx + 1}</span>
          <input type="text" data-k="tag" value="${esc(sl.tag || String(idx + 1).padStart(2, '0'))}" style="width:74px; padding:3px 7px; font-size:12px;" title="Badge tag">
          <select data-k="layout" style="padding:3px 7px; font-size:12px;" title="Scene layout">
            <option value="auto" ${(!sl.layout || sl.layout === 'auto') ? 'selected' : ''}>Layout: Auto (Smart Topic Mix)</option>
            <option value="hero_pill" ${sl.layout === 'hero_pill' ? 'selected' : ''}>Hero Pill Headline</option>
            <option value="punch_strike" ${sl.layout === 'punch_strike' ? 'selected' : ''}>Punch Strike Reveal</option>
            <option value="vs_compare" ${sl.layout === 'vs_compare' ? 'selected' : ''}>VS Split Compare</option>
            <option value="checklist_numbered" ${sl.layout === 'checklist_numbered' ? 'selected' : ''}>Numbered Checklist Card</option>
            <option value="checklist_green" ${sl.layout === 'checklist_green' ? 'selected' : ''}>Green Checkmark List</option>
            <option value="key_quote" ${sl.layout === 'key_quote' ? 'selected' : ''}>Key Quote Spotlight</option>
            <option value="flow_steps" ${sl.layout === 'flow_steps' ? 'selected' : ''}>Connected Flow Steps</option>
            <option value="folder_tree" ${sl.layout === 'folder_tree' ? 'selected' : ''}>Folder Tree (Tech)</option>
            <option value="terminal_typing" ${sl.layout === 'terminal_typing' ? 'selected' : ''}>Terminal Typing (Tech)</option>
          </select>
          <div class="row" style="margin-left:auto; gap:5px;">
            <button type="button" class="ghost sm" data-act="up" ${idx === 0 ? 'disabled' : ''}>↑</button>
            <button type="button" class="ghost sm" data-act="down" ${idx === s.slides.length - 1 ? 'disabled' : ''}>↓</button>
            <button type="button" class="danger sm" data-act="del" ${s.slides.length <= 1 ? 'disabled' : ''}>✕</button>
          </div>
        </div>
        <input type="text" class="q-input" data-k="heading" value="${esc(sl.heading)}" placeholder="Bold headline (3-7 words)...">
        <textarea class="prompt-input" data-k="narration" style="min-height:58px; margin-bottom:8px; color:#fff; font-size:13.5px;" placeholder="Spoken narration for this point...">${esc(sl.narration)}</textarea>
        <div class="row" style="gap:8px; margin-bottom:8px;">
          <label class="field" style="flex:1;">
            Highlight Power Word(s) (accented in gold/coral)
            <input type="text" data-k="highlight" value="${esc(sl.highlight || '')}" placeholder="e.g. Mount Everest">
          </label>
        </div>
        <span class="prompt-label">Optional Google Flow Photo Prompt (leave image empty for pure kinetic text):</span>
        <textarea class="prompt-input" data-k="imagePrompt" placeholder="Optional realistic photo prompt...">${esc(sl.imagePrompt || '')}</textarea>
      `;

      left.querySelectorAll('[data-k]').forEach(el => {
        el.addEventListener('input', () => {
          sl[el.dataset.k] = el.value;
          persistScripts();
        });
        el.addEventListener('change', () => {
          sl[el.dataset.k] = el.value;
          persistScripts();
        });
      });

      left.querySelector('[data-act="up"]').addEventListener('click', () => {
        if (idx > 0) { [s.slides[idx - 1], s.slides[idx]] = [s.slides[idx], s.slides[idx - 1]]; persistScripts(); renderSlides(); }
      });
      left.querySelector('[data-act="down"]').addEventListener('click', () => {
        if (idx < s.slides.length - 1) { [s.slides[idx + 1], s.slides[idx]] = [s.slides[idx], s.slides[idx + 1]]; persistScripts(); renderSlides(); }
      });
      left.querySelector('[data-act="del"]').addEventListener('click', () => {
        if (s.slides.length <= 1) return;
        s.slides.splice(idx, 1); persistScripts(); renderTabs(); renderSlides();
      });

      const right = document.createElement('div');
      right.className = 'img-col';
      const frame = document.createElement('div');
      frame.className = `img-frame${pasteTargetIdx === idx ? ' paste-ready' : ''}`;
      frame.style.borderRadius = '14px';
      frame.tabIndex = 0;
      frame.title = 'Click & press Ctrl+V to paste a photo, or drag & drop an image here';
      if (saved) {
        frame.innerHTML = `<img src="${saved.url}?t=${saved.mtimeMs}" alt="Slide ${idx + 1}"><span class="img-badge">✓ Photo</span>`;
      } else {
        frame.innerHTML = `<div class="img-empty">Optional photo<br><small>Click &amp; Ctrl+V to paste,<br>or drag &amp; drop</small></div>`;
      }
      frame.addEventListener('click', () => armSlideForPaste(idx));
      frame.addEventListener('dragover', e => {
        e.preventDefault();
        frame.classList.add('drag-over');
      });
      frame.addEventListener('dragleave', () => frame.classList.remove('drag-over'));
      frame.addEventListener('drop', e => {
        e.preventDefault();
        frame.classList.remove('drag-over');
        const imgFile = extractImageFromDataTransfer(e.dataTransfer);
        if (imgFile) uploadSlideImageBlob(idx, imgFile, 'Dropped');
      });
      right.appendChild(frame);

      const acts = document.createElement('div');
      acts.className = 'img-actions';
      const archBtn = document.createElement('button');
      archBtn.type = 'button';
      archBtn.className = 'gold sm';
      archBtn.textContent = '🏛 Archive';
      archBtn.title = 'Search real public-archive photos (Wikimedia Commons, Wikipedia, Openverse)';
      archBtn.addEventListener('click', () => openArchiveSearchForSlide(idx));

      const gImgBtn = document.createElement('button');
      gImgBtn.type = 'button';
      gImgBtn.className = 'ok sm';
      gImgBtn.textContent = '🌐 Google';
      gImgBtn.title = 'Auto-fetch a real photo from Google Images (debug Chrome)';
      gImgBtn.addEventListener('click', () => googleSearchSingleSlide(idx));

      const genBtn = document.createElement('button');
      genBtn.type = 'button';
      genBtn.className = saved ? 'ghost sm' : 'primary sm';
      genBtn.textContent = saved ? '🔄 Flow' : '🎨 Flow';
      genBtn.title = 'Generate an AI photo in Google Flow';
      genBtn.addEventListener('click', () => generateSingleSlideImage(idx));

      const pasteBtn = document.createElement('button');
      pasteBtn.type = 'button';
      pasteBtn.className = 'ghost sm';
      pasteBtn.textContent = '📋 Paste';
      pasteBtn.title = 'Paste photo from clipboard into this slide (or click preview + Ctrl+V)';
      pasteBtn.addEventListener('click', () => pasteFromClipboardForSlide(idx));

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'ghost sm';
      upBtn.textContent = '📁 Upload';
      upBtn.addEventListener('click', () => {
        uploadTargetFile = fname;
        $('kinFileInput').value = '';
        $('kinFileInput').click();
      });
      acts.appendChild(archBtn);
      acts.appendChild(gImgBtn);
      acts.appendChild(genBtn);
      acts.appendChild(pasteBtn);
      acts.appendChild(upBtn);

      if (saved) {
        const clr = document.createElement('button');
        clr.type = 'button';
        clr.className = 'danger sm';
        clr.textContent = '🗑';
        clr.addEventListener('click', async () => {
          await fetch('/api/loksewa/delete-image', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ setId: s.id, filename: fname })
          });
          await refreshImages();
        });
        acts.appendChild(clr);
      }

      right.appendChild(acts);

      const archState = archiveStateByIdx.get(idx);
      if (archState && archState.open) {
        const drawer = document.createElement('div');
        drawer.className = 'archive-drawer';
        drawer.style.gridColumn = '1 / -1';

        const bar = document.createElement('div');
        bar.className = 'row';
        bar.style.gap = '6px';

        const qInp = document.createElement('input');
        qInp.type = 'text';
        qInp.value = archState.query || '';
        qInp.placeholder = 'Public archive search query (e.g. Sankhadhar Sakhwa statue Kathmandu)...';
        qInp.style.flex = '1';
        qInp.style.fontSize = '12.5px';
        qInp.addEventListener('input', () => {
          archState.query = qInp.value;
          sl.searchQuery = qInp.value;
          persistScripts();
        });
        qInp.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            runArchiveSearchForSlide(idx, qInp.value, archState.fallbackQuery || '');
          }
        });

        const searchBtn = document.createElement('button');
        searchBtn.type = 'button';
        searchBtn.className = 'gold sm';
        searchBtn.textContent = '🔍 Search';
        searchBtn.addEventListener('click', () => runArchiveSearchForSlide(idx, qInp.value, archState.fallbackQuery || ''));

        const gFetchBtn = document.createElement('button');
        gFetchBtn.type = 'button';
        gFetchBtn.className = 'ok sm';
        gFetchBtn.textContent = '🌐 Auto Google';
        gFetchBtn.title = 'Download top Google Image for this query via debug Chrome';
        gFetchBtn.addEventListener('click', () => googleSearchSingleSlide(idx, qInp.value));

        const gOpenBtn = document.createElement('button');
        gOpenBtn.type = 'button';
        gOpenBtn.className = 'ghost sm';
        gOpenBtn.textContent = '↗ Google Tab';
        gOpenBtn.title = 'Open Google Images in a new tab so you can copy & Ctrl+V paste';
        gOpenBtn.addEventListener('click', () => {
          const q = (qInp.value || sl.heading || s.title || '').trim();
          if (q) window.open(`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}`, '_blank', 'noopener,noreferrer');
        });

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'ghost sm';
        closeBtn.textContent = '✕';
        closeBtn.addEventListener('click', () => {
          archState.open = false;
          renderSlides();
        });

        bar.appendChild(qInp);
        bar.appendChild(searchBtn);
        bar.appendChild(gFetchBtn);
        bar.appendChild(gOpenBtn);
        bar.appendChild(closeBtn);
        drawer.appendChild(bar);

        if (archState.loading) {
          const msg = document.createElement('div');
          msg.className = 'panel-sub';
          msg.textContent = '⏳ Searching Wikimedia Commons, Wikipedia & Openverse...';
          drawer.appendChild(msg);
        } else if (archState.error) {
          const msg = document.createElement('div');
          msg.className = 'panel-sub';
          msg.style.color = '#ff9a9d';
          msg.textContent = `❌ ${archState.error}`;
          drawer.appendChild(msg);
        } else if (!archState.results || !archState.results.length) {
          const msg = document.createElement('div');
          msg.className = 'panel-sub';
          msg.textContent = 'No public archive photos found for this query. Try simpler English keywords, click "🌐 Auto Google", or use "🎨 Flow".';
          drawer.appendChild(msg);
        } else {
          const grid = document.createElement('div');
          grid.className = 'archive-grid';
          for (const item of archState.results) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'archive-thumb';
            btn.title = `${item.title}\nSource: ${item.source} (${item.license || 'CC'})\nClick to save to Slide ${idx + 1}`;
            btn.innerHTML = `
              <img src="${esc(item.thumbUrl)}" alt="${esc(item.title)}" loading="lazy" referrerpolicy="no-referrer">
              <div class="archive-thumb-meta">
                <span class="archive-src">${esc(item.source)}</span>
                <span>${item.width && item.height ? `${item.width}×${item.height}` : ''}</span>
              </div>
            `;
            btn.addEventListener('click', () => pickArchiveImageForSlide(idx, item));
            grid.appendChild(btn);
          }
          drawer.appendChild(grid);
        }

        card.appendChild(left);
        card.appendChild(right);
        card.appendChild(drawer);
      } else {
        card.appendChild(left);
        card.appendChild(right);
      }
      list.appendChild(card);
    });
  }

  async function refreshImages() {
    const s = getActive();
    if (!s) return;
    try {
      const r = await fetch(`/api/loksewa/state?setId=${encodeURIComponent(s.id)}`);
      const d = await r.json();
      if (!d.ok) return;
      imgMap = new Map((d.images || []).map(im => [im.name, im]));
      renderSlides();
    } catch {}
  }

  async function selectScript(id) {
    activeId = id;
    pasteTargetIdx = null;
    archiveStateByIdx.clear();
    renderTabs();
    syncMeta();
    await refreshImages();
  }

  async function ensureSearchQueriesForSlides(indices = null) {
    const s = getActive();
    if (!s || !s.slides.length) return [];
    const targetIndices = Array.isArray(indices) ? indices : s.slides.map((_, i) => i);
    const missing = targetIndices.filter(i => !(s.slides[i]?.searchQuery || '').trim());
    if (missing.length) {
      $('kinStatus').textContent = `✨ Asking Gemini API for real-world archive search terms (${missing.length} slide(s))...`;
      try {
        const r = await fetch('/api/loksewa/archive-suggest-queries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: s.title || s.name || '',
            slides: missing.map(i => s.slides[i])
          })
        });
        const d = await r.json();
        if (d.ok && Array.isArray(d.queries)) {
          missing.forEach((slideIdx, pos) => {
            const q = d.queries[pos];
            if (q?.query) s.slides[slideIdx].searchQuery = q.query;
            if (q?.fallbackQuery) s.slides[slideIdx].fallbackQuery = q.fallbackQuery;
          });
          persistScripts();
        }
      } catch { /* fall back to slide heading */ }
    }
    return targetIndices.map(i => ({
      idx: i,
      query: (s.slides[i]?.searchQuery || s.slides[i]?.heading || s.title || '').trim(),
      fallbackQuery: (s.slides[i]?.fallbackQuery || s.title || '').trim()
    }));
  }

  async function runArchiveSearchForSlide(idx, query, fallbackQuery = '') {
    const q = String(query || '').trim();
    archiveStateByIdx.set(idx, {
      open: true,
      loading: true,
      query: q,
      fallbackQuery,
      results: [],
      error: ''
    });
    renderSlides();
    try {
      const r = await fetch('/api/loksewa/archive-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, fallbackQuery, limit: 12 })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Archive search failed.');
      archiveStateByIdx.set(idx, {
        open: true,
        loading: false,
        query: d.query || q,
        fallbackQuery: d.fallbackQuery || fallbackQuery,
        results: d.results || [],
        error: ''
      });
      $('kinStatus').textContent = `🏛 Found ${(d.results || []).length} real archive photo(s) for Slide ${idx + 1} ("${d.query || q}"). Click any thumbnail to save.`;
    } catch (err) {
      archiveStateByIdx.set(idx, {
        open: true,
        loading: false,
        query: q,
        fallbackQuery,
        results: [],
        error: err.message
      });
    }
    renderSlides();
  }

  async function openArchiveSearchForSlide(idx) {
    const [info] = await ensureSearchQueriesForSlides([idx]);
    if (!info) return;
    await runArchiveSearchForSlide(idx, info.query, info.fallbackQuery);
  }

  async function findRealArchivesForAllSlides() {
    const s = getActive();
    if (!s || !s.slides.length) return;
    const btn = $('btnKinFindArchives');
    if (btn) btn.disabled = true;
    try {
      const list = await ensureSearchQueriesForSlides();
      $('kinStatus').textContent = `🏛 Searching Wikimedia Commons, Wikipedia & Openverse for all ${list.length} slide(s)...`;
      await Promise.all(list.map(it => runArchiveSearchForSlide(it.idx, it.query, it.fallbackQuery)));
      $('kinStatus').textContent = `✅ Real archive photo pickers loaded for all ${list.length} slide(s)! Click any photo to use it, or click 🎨 Flow for custom visuals.`;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function pickArchiveImageForSlide(idx, item) {
    const s = getActive();
    if (!s || !item) return;
    const fname = slideFile(idx);
    $('kinStatus').textContent = `⬇️ Downloading real ${item.source} photo for Slide ${idx + 1}...`;
    try {
      const r = await fetch('/api/loksewa/save-image-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          setId: s.id,
          filename: fname,
          imageUrl: item.fullUrl || item.thumbUrl
        })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Could not save archive image.');
      $('kinStatus').textContent = `✅ Saved real ${item.source} photo for Slide ${idx + 1} (${fname})!`;
      await refreshImages();
    } catch (err) {
      // Retry with thumbUrl if fullUrl failed
      if (item.thumbUrl && item.thumbUrl !== item.fullUrl) {
        try {
          const r2 = await fetch('/api/loksewa/save-image-url', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ setId: s.id, filename: fname, imageUrl: item.thumbUrl })
          });
          const d2 = await r2.json();
          if (d2.ok) {
            $('kinStatus').textContent = `✅ Saved real ${item.source} photo for Slide ${idx + 1} (${fname})!`;
            await refreshImages();
            return;
          }
        } catch {}
      }
      $('kinStatus').textContent = `❌ Could not download photo: ${err.message}`;
    }
  }

  async function googleSearchSingleSlide(idx, customQuery = '') {
    const s = getActive();
    if (!s) return;
    let query = String(customQuery || '').trim();
    if (!query) {
      const [info] = await ensureSearchQueriesForSlides([idx]);
      query = info?.query || s.slides[idx]?.heading || s.title || '';
    }
    if (!query) {
      $('kinStatus').textContent = '⚠️ Enter a slide heading or search query first.';
      return;
    }
    const fname = slideFile(idx);
    $('kinStatus').textContent = `🌐 Searching Google Images in debug Chrome for Slide ${idx + 1}: "${query}"...`;
    try {
      const r = await fetch('/api/loksewa/google-search-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setId: s.id, filename: fname, query, day: idx + 1 })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Google Images search failed.');
      pollJob(d.id, 1);
    } catch (err) {
      $('kinStatus').textContent = `❌ Google Images error: ${err.message}`;
    }
  }

  async function googleSearchBatchMissing() {
    const s = getActive();
    if (!s || !s.slides.length) return;
    const btn = $('btnKinGoogleBatch');
    if (btn) btn.disabled = true;
    try {
      const queries = await ensureSearchQueriesForSlides();
      const items = queries.map(q => ({
        filename: slideFile(q.idx),
        query: q.query
      }));
      $('kinStatus').textContent = `🌐 Auto-fetching real Google Images in debug Chrome for missing slides...`;
      const r = await fetch('/api/loksewa/google-search-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setId: s.id, overwrite: false, items })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Google Images batch failed.');
      if (d.alreadyComplete) {
        $('kinStatus').textContent = '✅ All slides already have photos!';
        return;
      }
      pollJob(d.id, d.total || items.length);
    } catch (err) {
      $('kinStatus').textContent = `❌ Google Images batch error: ${err.message}`;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function pollJob(jobId, total) {
    activeJobId = jobId;
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      try {
        const r = await fetch(`/api/generation-jobs/${encodeURIComponent(jobId)}`);
        const job = await r.json();
        if (!job?.ok) return;
        const p = job.progress || {};
        const done = (p.skipped || 0) + (p.savedCount || 0);
        if (p.lastSavedFile) await refreshImages();
        if (job.status === 'running' || job.status === 'queued') {
          $('kinStatus').textContent = `🎨 Flow generating optional slide photos... ${done} / ${p.total || total}`;
        } else if (job.status === 'completed' || job.status === 'done') {
          clearInterval(pollTimer); pollTimer = null; activeJobId = null;
          await refreshImages();
          $('kinStatus').textContent = `✅ Slide photo generation complete!`;
        } else if (job.status === 'failed' || job.status === 'error') {
          clearInterval(pollTimer); pollTimer = null; activeJobId = null;
          $('kinStatus').textContent = `❌ Flow error: ${job.error || 'Failed'}`;
        }
      } catch {}
    }, 1800);
  }

  async function generateSingleSlideImage(idx) {
    const s = getActive();
    const sl = s.slides[idx];
    const fname = slideFile(idx);
    const prompt = (sl.imagePrompt || '').trim() ||
      `Ultra-realistic DSLR editorial photograph representing ${sl.heading || s.title}, natural lighting, crisp sharp focus, no text, no watermark`;
    $('kinStatus').textContent = `🎨 Queueing Flow photo for Slide ${idx + 1}...`;
    try {
      const r = await fetch('/api/loksewa/generate-image', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setId: s.id, filename: fname, prompt, aspect: '16:9', day: idx + 1 })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Failed to start Flow image');
      pollJob(d.id, 1);
    } catch (err) { $('kinStatus').textContent = `❌ ${err.message}`; }
  }

  async function generateAllSlideImages() {
    const s = getActive();
    const items = s.slides.map((sl, idx) => ({
      rowId: String(idx + 1),
      filename: slideFile(idx),
      prompt: (sl.imagePrompt || '').trim() ||
        `Ultra-realistic DSLR editorial photograph representing ${sl.heading || s.title}, natural lighting, crisp sharp focus, no text, no watermark`
    }));
    $('kinStatus').textContent = `🚀 Generating ${items.length} optional slide photo(s) in Google Flow...`;
    try {
      const r = await fetch('/api/loksewa/generate-batch', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setId: s.id, overwrite: false, aspect: '16:9', concurrency: 4, items })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Batch failed');
      if (d.alreadyComplete) { $('kinStatus').textContent = `✅ All slide photos are already generated!`; return; }
      pollJob(d.id, items.length);
    } catch (err) { $('kinStatus').textContent = `❌ ${err.message}`; }
  }

  async function generateScriptAI(mode) {
    const topic = $('kinAiTopic').value.trim();
    if (!topic) { $('kinAiStatus').textContent = '⚠️ Enter a topic first (e.g. "5 Beautiful Things About Nepal").'; $('kinAiTopic').focus(); return; }
    const language = $('kinAiLang').value;
    const count = Number($('kinAiCount').value) || 5;
    const ep = mode === 'claude' ? '/api/loksewa/kinetic-claude-generate' : (mode === 'gemini-browser' ? '/api/loksewa/kinetic-gemini-browser-generate' : '/api/loksewa/kinetic-gemini-generate');
    const lbl = mode === 'claude' ? 'Claude' : (mode === 'gemini-browser' ? 'Gemini (Browser)' : 'Gemini API');
    const btns = [$('btnKinGenClaude'), $('btnKinGenGemBrowser'), $('btnKinGenGemApi')];
    btns.forEach(b => { b.disabled = true; });
    $('kinAiStatus').textContent = `✨ Asking ${lbl} to craft a viral ${count}-point kinetic script on "${topic}"...`;
    try {
      const r = await fetch(ep, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, language, count })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Script generation failed');
      const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'viral';
      const newId = `kin-${slug}-${Date.now().toString(36).slice(-4)}`;
      scripts.unshift({
        id: newId,
        name: `⚡ ${d.title || topic}`,
        lang: language === 'nepali' ? 'Nepali' : (language === 'bilingual' ? 'Bilingual' : 'English'),
        title: d.title || topic,
        hook: d.hook || '',
        outro: d.outro || '',
        theme: 'random',
        voice: language === 'nepali' ? 'Kore' : 'Puck',
        slides: d.slides || []
      });
      persistScripts();
      $('kinAiStatus').textContent = `✅ ${lbl} created "${d.title || topic}" (${(d.slides || []).length} slides)!`;
      await selectScript(newId);
    } catch (err) {
      $('kinAiStatus').textContent = `❌ ${lbl} error: ${err.message}`;
    } finally {
      btns.forEach(b => { b.disabled = false; });
    }
  }

  async function renderKineticVideo() {
    const s = getActive();
    const spaceUrl = $('hfSpaceUrl').value.trim();
    const bearerToken = $('hfToken').value.trim();
    const btn = $('btnSendKinetic');
    btn.disabled = true;
    const orig = btn.textContent;
    btn.textContent = '⏳ Rendering Viral Kinetic Video...';
    $('kinStatus').textContent = '🚀 Sending kinetic script + optional photos to your HF Space (/texttovideo-kinetic)...';

    try {
      const slidesPayload = s.slides.map((sl, idx) => ({
        tag: sl.tag,
        heading: sl.heading,
        narration: sl.narration,
        highlight: sl.highlight,
        layout: sl.layout || 'auto',
        imageFile: imgMap.has(slideFile(idx)) ? slideFile(idx) : undefined
      }));
      const r = await fetch('/api/loksewa/send-kinetic', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spaceUrl,
          bearerToken,
          setId: s.id,
          title: $('kinTitle').value.trim() || s.title,
          hook: $('kinHook').value.trim(),
          outro: $('kinOutro').value.trim(),
          theme: $('kinTheme').value,
          voice: $('kinVoice').value,
          playback_speed: Number($('kinSpeed').value) || 1.05,
          uploadToYoutube: $('kinUploadYt').checked,
          uploadToFacebook: $('kinUploadFb').checked,
          pageId: ($('kinFbPage').value === '__custom__' ? $('kinFbPageCustom').value.trim() : $('kinFbPage').value.trim()) || undefined,
          slides: slidesPayload
        })
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Kinetic render failed');
      $('kinStatus').textContent = `🎉 Viral Kinetic Video ready! (${d.totalSlides} slides, ${d.clientImagesSent} photos) → ${d.filename}`;
      if (typeof window.__loksewaOnVideoRendered === 'function') {
        await window.__loksewaOnVideoRendered(d.videoUrl, d.filename, d.size, d.caption);
      }
    } catch (err) {
      $('kinStatus').textContent = `❌ Render error: ${err.message}`;
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }

  window.initKineticStudio = () => {
    $('btnKinGenClaude').addEventListener('click', () => generateScriptAI('claude'));
    $('btnKinGenGemBrowser').addEventListener('click', () => generateScriptAI('gemini-browser'));
    $('btnKinGenGemApi').addEventListener('click', () => generateScriptAI('gemini-api'));
    $('btnKinAddSlide').addEventListener('click', () => {
      const s = getActive();
      s.slides.push({
        tag: String(s.slides.length + 1).padStart(2, '0'),
        heading: '', narration: '', highlight: '', layout: 'auto', imagePrompt: ''
      });
      persistScripts(); renderTabs(); renderSlides();
    });
    $('btnKinFindArchives')?.addEventListener('click', findRealArchivesForAllSlides);
    $('btnKinGoogleBatch')?.addEventListener('click', googleSearchBatchMissing);
    $('btnKinGenAllPhotos').addEventListener('click', generateAllSlideImages);
    $('btnSendKinetic').addEventListener('click', renderKineticVideo);
    $('kinFbPage').addEventListener('change', () => {
      $('kinFbPageCustom').style.display = $('kinFbPage').value === '__custom__' ? 'inline-block' : 'none';
    });

    ['kinTitle', 'kinHook', 'kinOutro', 'kinTheme', 'kinVoice'].forEach(id => {
      const mapKey = { kinTitle: 'title', kinHook: 'hook', kinOutro: 'outro', kinTheme: 'theme', kinVoice: 'voice' }[id];
      $(id).addEventListener('input', () => { getActive()[mapKey] = $(id).value; persistScripts(); });
      $(id).addEventListener('change', () => { getActive()[mapKey] = $(id).value; persistScripts(); });
    });

    $('kinFileInput').addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (!file || !uploadTargetFile) return;
      const reader = new FileReader();
      reader.onload = async () => {
        const s = getActive();
        const r = await fetch('/api/loksewa/upload-image', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ setId: s.id, filename: uploadTargetFile, dataUrl: reader.result })
        });
        const d = await r.json();
        if (d.ok) { $('kinStatus').textContent = `✅ Uploaded photo for ${uploadTargetFile}.`; await refreshImages(); }
      };
      reader.readAsDataURL(file);
    });

    document.addEventListener('paste', e => {
      const modeEl = $('modeKinetic');
      if (!modeEl || !modeEl.classList.contains('active')) return;
      const imgFile = extractImageFromDataTransfer(e.clipboardData);
      if (!imgFile) return;

      const s = getActive();
      if (!s || !s.slides.length) return;
      e.preventDefault();

      let targetIdx = null;
      const cardEl = e.target?.closest?.('#kinSlideList .q-card[data-slide-idx]');
      if (cardEl) {
        const parsed = Number(cardEl.dataset.slideIdx);
        if (Number.isInteger(parsed) && parsed >= 0 && parsed < s.slides.length) {
          targetIdx = parsed;
        }
      }
      if (targetIdx === null && Number.isInteger(pasteTargetIdx) && pasteTargetIdx >= 0 && pasteTargetIdx < s.slides.length) {
        targetIdx = pasteTargetIdx;
      }
      if (targetIdx === null) {
        const firstEmpty = s.slides.findIndex((_, i) => !imgMap.has(slideFile(i)));
        targetIdx = firstEmpty >= 0 ? firstEmpty : 0;
      }
      uploadSlideImageBlob(targetIdx, imgFile, 'Pasted');
    });

    renderTabs();
    syncMeta();
    refreshImages();
  };
})();
