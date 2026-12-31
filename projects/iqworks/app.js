(() => {
  const $ = id => document.getElementById(id);

  const TRIANGLE_COLORS = [
    '#e6194b', '#1f77ff', '#12a150', '#f57c00', '#8e24aa', '#00a3a3', '#d81bce',
    '#8d5524', '#6b8e00', '#283593', '#ff5c5c', '#c79400', '#00796b', '#5e35b1',
    '#c2185b', '#0288d1', '#388e3c', '#fbc02d', '#7b1fa2', '#0097a7',
  ];

  const LS_SPACE = 'iqworks_hf_space_url';
  const LS_TOKEN = 'iqworks_hf_token';
  const LS_GKEY = 'iqworks_gemini_key';
  const LS_LAST_JOB = 'iqworks_last_job_id';

  const LOKSEWA_FIREBASE_CONFIG = {
    apiKey: 'AIzaSyCRqsNzr1XREoqK_ch2LbGj-vCuBkxW_Vs',
    authDomain: 'loksewa-35bf8.firebaseapp.com',
    projectId: 'loksewa-35bf8',
    storageBucket: 'loksewa-35bf8.appspot.com',
    messagingSenderId: '1068654827700',
    appId: '1:1068654827700:web:fd1c3670321290fecedfe1',
  };

  let fbAuth = null;

  const state = {
    referenceJob: null,
    images: [],
    jobs: [],
    videos: [],
    selectedImage: '',
    activeFirestoreQId: '',
    currentJob: null,
    validation: null,
    lastEngine: 'gemini-api',
    previewIndex: -1,
    playTimer: null,
    activeVideo: null,
    firestoreBank: { syncedAt: null, sets: [], questions: [] },
    ttsCues: [],
    ttsAudio: null,
    ttsPlayingSeq: false,
  };

  function setStatus(id, msg, tone = '') {
    const el = $(id);
    if (!el) return;
    el.textContent = msg;
    el.style.color = tone === 'err' ? '#ff8a8a' : (tone === 'ok' ? '#4ade80' : '#efd9b4');
  }

  function flashSavedPill(text = 'Auto-saved') {
    const el = $('hdrSavePill');
    if (!el) return;
    el.textContent = `✓ ${text}`;
    el.className = 'pill ready';
    el.style.display = 'inline-block';
    clearTimeout(flashSavedPill._t);
    flashSavedPill._t = setTimeout(() => { el.style.display = 'none'; }, 2400);
  }

  function rememberLastJobId(id) {
    try {
      if (id) localStorage.setItem(LS_LAST_JOB, String(id));
    } catch {}
  }

  function getLastJobId() {
    try { return localStorage.getItem(LS_LAST_JOB) || ''; } catch { return ''; }
  }

  function loadLocalSettings() {
    try {
      let s = localStorage.getItem(LS_SPACE);
      let t = localStorage.getItem(LS_TOKEN);
      if (!t || !s) {
        const lkRaw = localStorage.getItem('loksewa_sheet_cfg_v1');
        if (lkRaw) {
          const lk = JSON.parse(lkRaw);
          if (!s && lk.spaceUrl) s = lk.spaceUrl;
          if (!t && lk.bearerToken) t = lk.bearerToken;
        }
      }
      if (s) $('hfSpaceUrl').value = s;
      if (t) $('hfToken').value = t;
      const k = localStorage.getItem(LS_GKEY);
      if (k) $('geminiApiKey').value = k;
    } catch {}
  }

  function saveLocalSettings() {
    try {
      localStorage.setItem(LS_SPACE, $('hfSpaceUrl').value.trim());
      localStorage.setItem(LS_TOKEN, $('hfToken').value.trim());
      localStorage.setItem(LS_GKEY, $('geminiApiKey').value.trim());
    } catch {}
  }

  function getSelectedPageId() {
    const val = $('fbPageSelect').value;
    if (val === '__custom__') return $('fbPageCustom').value.trim();
    return val.trim();
  }

  function buildCaption(job, val) {
    if (!job) return '';
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    const letter = val?.answer_letter || letters[job.answer_index] || 'A';
    const ans = val?.answer_value || job.options?.[job.answer_index] || '';
    return [
      `🧠 ${job.hook || 'CAN YOU SOLVE THIS IQ PROBLEM?'}`,
      `❓ ${job.question || 'How many triangles?'}`,
      '',
      `⏱️ Pause & try before the timer runs out!`,
      `✅ Answer: ${letter} (${ans})`,
      '',
      `👇 How fast did you solve it? Comment below!`,
      `👉 Follow ${job.brand || 'LOKSEWA AUTOMATIC'} for daily IQ & Loksewa brain teasers.`,
      '',
      '#IQ #IQTest #BrainTeaser #TrianglePuzzle #Loksewa #LoksewaNepal #MathPuzzle #Reels #Shorts',
    ].join('\n');
  }

  // ===========================================================================
  // Auto-Persist Job to Disk
  // ===========================================================================

  async function persistCurrentJobToDisk({ silent = false } = {}) {
    if (!state.currentJob || !state.currentJob.id) return;
    // Don't overwrite disk with the built-in untouched reference sample unless user explicitly saves
    if (state.currentJob.id === 'tri-ref-001' && silent) return;
    try {
      const payloadJob = {
        ...state.currentJob,
        sourceImage: state.selectedImage || state.currentJob.sourceImage || '',
        ...(state.activeFirestoreQId ? { firestoreQuestionId: state.activeFirestoreQId } : {}),
        verified: Boolean(state.validation?.ok),
        computedCount: state.validation?.computed_count ?? 0,
      };
      const r = await fetch('/api/iqworks/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ job: payloadJob }),
      });
      const d = await r.json();
      if (d.ok && d.job) {
        state.currentJob = d.job;
        rememberLastJobId(d.job.id);
        const idx = state.jobs.findIndex(j => j.id === d.job.id);
        if (idx >= 0) state.jobs[idx] = d.job;
        else state.jobs.unshift(d.job);
        renderSavedJobsList();
        renderFirestoreList();
        flashSavedPill('Saved');
      }
    } catch {}
  }

  // ===========================================================================
  // Canvas Interactive Preview
  // ===========================================================================

  function stopAutoPlay() {
    if (state.playTimer) {
      clearInterval(state.playTimer);
      state.playTimer = null;
      $('btnPlayTris').textContent = '▶ Play Count';
    }
  }

  function drawFigureCanvas() {
    const canvas = $('figCanvas');
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    const v = state.validation;
    if (!v) {
      ctx.fillStyle = '#888';
      ctx.font = 'bold 19px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No verified IQ job yet — extract with AI or paste JSON', W / 2, H / 2);
      $('triStepLabel').textContent = 'Preview';
      return;
    }

    // Non-triangle IQ previews (number_rows, factor_tree, series, matrix, mirror_water, step_explainer)
    if (v.type && v.type !== 'triangle_count') {
      const items = v.items || [];
      const curIdx = state.previewIndex;

      if (v.type === 'number_rows') {
        const rows = v.rows || [];
        const acc = ['#2364f0', '#f07800', '#8c32c8'];
        const ryBase = 95, ryGap = 118;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        rows.forEach((r, ri) => {
          const y = ryBase + ri * ryGap;
          const active = curIdx === ri;
          const dim = curIdx >= 0 && curIdx !== ri;
          const col = active ? acc[ri % 3] : (dim ? '#c8ccd6' : '#111');
          if (active) {
            ctx.fillStyle = `${acc[ri % 3]}18`;
            ctx.beginPath();
            ctx.roundRect ? ctx.roundRect(110, y - 48, 660, 96, 16) : ctx.rect(110, y - 48, 660, 96);
            ctx.fill();
          }
          const cw = 96, ch = 66, x0 = 155;
          r.cells.forEach((val, ci) => {
            const cx = x0 + ci * cw;
            ctx.fillStyle = '#fff';
            ctx.strokeStyle = col;
            ctx.lineWidth = active ? 4 : 3;
            ctx.fillRect(cx - cw / 2, y - ch / 2, cw, ch);
            ctx.strokeRect(cx - cw / 2, y - ch / 2, cw, ch);
            ctx.fillStyle = dim ? '#b0b5c0' : '#111';
            ctx.font = 'bold 28px Segoe UI, sans-serif';
            ctx.fillText(String(val), cx, y);
          });
          const tx = x0 + r.cells.length * cw + 54;
          const solved = r.is_missing && (curIdx < 0 || curIdx === ri);
          ctx.beginPath();
          ctx.moveTo(tx - 72, y + ch / 2);
          ctx.lineTo(tx, y - ch / 2 - 8);
          ctx.lineTo(tx + 72, y + ch / 2);
          ctx.closePath();
          ctx.fillStyle = solved ? '#dcfce7' : '#fff';
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.stroke();
          ctx.fillStyle = solved ? '#15803d' : (r.is_missing ? '#dc2626' : (dim ? '#b0b5c0' : '#111'));
          ctx.font = 'bold 26px Segoe UI, sans-serif';
          ctx.fillText(solved ? String(r.computed) : (r.is_missing ? '?' : String(r.result)), tx, y + 10);
        });
        ctx.fillStyle = '#374151';
        ctx.font = 'bold 18px Segoe UI, sans-serif';
        ctx.fillText(`Rule: ${v.rule?.text || v.rule?.expression || ''} (${v.rule?.expression || ''})`, W / 2, H - 32);
        $('triStepLabel').textContent = curIdx < 0 ? `Number Rows (${rows.length} rows · Verified)` : `Row ${curIdx + 1} highlighted`;
        return;
      }

      if (v.type === 'factor_tree') {
        const gs = v.tree_groups || [];
        const acc = ['#2364f0', '#f07800', '#8c32c8'];
        const cxs = [200, 440, 680];
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        gs.forEach((g, gi) => {
          const cx = cxs[gi % 3];
          const active = curIdx === gi;
          const dim = curIdx >= 0 && curIdx !== gi;
          const col = active ? acc[gi % 3] : (dim ? '#c8ccd6' : '#111');
          if (active) {
            ctx.fillStyle = `${acc[gi % 3]}18`;
            ctx.beginPath();
            ctx.roundRect ? ctx.roundRect(cx - 100, 55, 200, 290, 18) : ctx.rect(cx - 100, 55, 200, 290);
            ctx.fill();
          }
          const jx = cx, jy = 215;
          ctx.strokeStyle = col;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(cx, 290); ctx.lineTo(jx, jy);
          const ends = [[cx - 56, 135], [cx, 118], [cx + 56, 135]];
          g.top.slice(0, 3).forEach((val, idx) => {
            ctx.moveTo(jx, jy); ctx.lineTo(ends[idx][0], ends[idx][1]);
          });
          ctx.stroke();
          g.top.slice(0, 3).forEach((val, idx) => {
            ctx.fillStyle = dim ? '#b0b5c0' : '#111';
            ctx.font = 'bold 24px Segoe UI, sans-serif';
            ctx.fillText(String(val), ends[idx][0] + (idx - 1) * 10, ends[idx][1] - 24);
          });
          const solved = g.is_missing && (curIdx < 0 || curIdx === gi);
          ctx.fillStyle = solved ? '#15803d' : (g.is_missing ? '#dc2626' : (dim ? '#b0b5c0' : '#111'));
          ctx.font = 'bold 34px Segoe UI, sans-serif';
          ctx.fillText(solved ? String(g.hcf) : (g.is_missing ? '?' : String(g.result)), cx, 322);
        });
        ctx.fillStyle = '#15803d';
        ctx.font = 'bold 19px Segoe UI, sans-serif';
        ctx.fillText(`Rule: Highest Common Factor (HCF) → Answer ${v.answer_letter} (${v.answer_value})`, W / 2, H - 36);
        $('triStepLabel').textContent = curIdx < 0 ? `Factor Tree (${gs.length} groups · HCF Verified)` : `Group ${curIdx + 1}: HCF = ${gs[curIdx]?.hcf}`;
        return;
      }

      if (v.type === 'series') {
        const seq = v.sequence || [];
        const n = seq.length || 1;
        const tw = Math.min(100, Math.floor((W - 80) / n) - 10);
        const gap = 10;
        const startX = (W - (n * tw + (n - 1) * gap)) / 2;
        const ty = 210, th = 86;
        const centers = [];
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < n; i++) {
          const cx = startX + i * (tw + gap) + tw / 2;
          centers.push(cx);
          const isMiss = i === v.missing_index;
          const solved = isMiss && curIdx >= items.length - 1;
          ctx.fillStyle = solved ? '#dcfce7' : (isMiss ? '#fee2e2' : '#f3f4f6');
          ctx.strokeStyle = solved ? '#16a34a' : (isMiss ? '#dc2626' : '#111');
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.roundRect ? ctx.roundRect(cx - tw / 2, ty, tw, th, 12) : ctx.rect(cx - tw / 2, ty, tw, th);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = solved ? '#15803d' : (isMiss ? '#b91c1c' : '#111');
          ctx.font = 'bold 26px Segoe UI, sans-serif';
          ctx.fillText(solved ? v.answer_value : seq[i], cx, ty + th / 2);
        }
        const showN = curIdx < 0 ? items.length : curIdx + 1;
        for (let s = 0; s < showN && s < items.length; s++) {
          const st = items[s];
          const x1 = centers[Math.max(0, Math.min(n - 1, st.from_idx))];
          const x2 = centers[Math.max(0, Math.min(n - 1, st.to_idx))];
          const col = TRIANGLE_COLORS[s % TRIANGLE_COLORS.length];
          ctx.strokeStyle = col;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(x1, ty);
          ctx.quadraticCurveTo((x1 + x2) / 2, ty - 65, x2, ty);
          ctx.stroke();
          ctx.fillStyle = col;
          ctx.font = 'bold 16px Segoe UI, sans-serif';
          ctx.fillText(st.label, (x1 + x2) / 2, ty - 45);
        }
        ctx.fillStyle = '#374151';
        ctx.font = 'bold 18px Segoe UI, sans-serif';
        ctx.fillText(`Rule: ${v.rule || ''}`, W / 2, 375);
        $('triStepLabel').textContent = curIdx < 0 ? `Series (${items.length} steps)` : `Step ${curIdx + 1}/${items.length}: ${items[curIdx]?.label || ''}`;
        return;
      }

      if (v.type === 'matrix') {
        const activeRule = curIdx >= 0 ? v.rules?.[curIdx] : v.rules?.[0];
        if (v.figure && Array.isArray(v.figure.shapes) && v.figure.shapes.length) {
          const shapes = v.figure.shapes;
          const labels = Array.isArray(v.figure.labels) ? v.figure.labels : [];
          const xs = [], ys = [];
          for (const s of shapes) {
            if (s.type === 'circle') { xs.push(s.cx - s.r, s.cx + s.r); ys.push(s.cy - s.r, s.cy + s.r); }
            else if (s.type === 'ellipse' || s.type === 'arc') { xs.push(s.cx - s.rx, s.cx + s.rx); ys.push(s.cy - s.ry, s.cy + s.ry); }
            else if (s.type === 'rect') { xs.push(s.x, s.x + s.w); ys.push(s.y, s.y + s.h); }
            else if (s.type === 'curve' && Array.isArray(s.points)) { for (const p of s.points) { xs.push(p[0]); ys.push(p[1]); } }
          }
          for (const l of labels) { xs.push(l.x); ys.push(l.y); }
          const minX = Math.min(...xs), maxX = Math.max(...xs);
          const minY = Math.min(...ys), maxY = Math.max(...ys);
          const dx = Math.max(1, maxX - minX), dy = Math.max(1, maxY - minY);
          const pad = 54, bottomReserve = 70;
          const scale = Math.min((W - pad * 2) / dx, (H - bottomReserve - pad * 2) / dy);
          const ox = (W - dx * scale) / 2 - minX * scale;
          const oy = (H - bottomReserve - dy * scale) / 2 - minY * scale;
          const mapXY = (px, py) => [ox + px * scale, oy + py * scale];

          ctx.strokeStyle = '#141414';
          ctx.lineWidth = 3.2;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (const s of shapes) {
            ctx.beginPath();
            if (s.type === 'circle') {
              const [mx, my] = mapXY(s.cx, s.cy);
              ctx.arc(mx, my, s.r * scale, 0, Math.PI * 2);
              ctx.stroke();
            } else if (s.type === 'ellipse') {
              const [mx, my] = mapXY(s.cx, s.cy);
              ctx.ellipse(mx, my, s.rx * scale, s.ry * scale, 0, 0, Math.PI * 2);
              ctx.stroke();
            } else if (s.type === 'rect') {
              const [x1, y1] = mapXY(s.x, s.y);
              ctx.rect(x1, y1, s.w * scale, s.h * scale);
              ctx.stroke();
            } else if (s.type === 'curve' && Array.isArray(s.points) && s.points.length >= 2) {
              const cp = s.points.map(p => mapXY(p[0], p[1]));
              ctx.moveTo(cp[0][0], cp[0][1]);
              for (let i = 1; i < cp.length; i++) ctx.lineTo(cp[i][0], cp[i][1]);
              if (s.closed) ctx.closePath();
              ctx.stroke();
            }
          }

          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (const l of labels) {
            const [lx, ly] = mapXY(l.x, l.y);
            const isMiss = Boolean(l.is_missing || l.text === '?');
            const solved = isMiss && (curIdx < 0 || curIdx >= (v.rules?.length || 1) - 1);
            const activeGrp = curIdx >= 0 && l.group === curIdx;
            ctx.fillStyle = solved ? '#15803d' : (isMiss ? '#dc2626' : (activeGrp ? '#1d4ed8' : '#111'));
            ctx.font = `bold ${Math.max(18, Math.min(30, Math.round(24 * Math.min(1.2, scale))))}px Segoe UI, sans-serif`;
            ctx.fillText(solved ? v.answer_value : l.text, lx, ly);
          }
          ctx.fillStyle = '#1f2937';
          ctx.font = 'bold 18px Segoe UI, sans-serif';
          ctx.fillText(activeRule ? `${activeRule.title}: ${activeRule.detail}` : '', W / 2, H - 30);
          $('triStepLabel').textContent = curIdx < 0 ? `HD Vector Matrix (${labels.length} values)` : `${activeRule?.title || ''}`;
          return;
        }

        const grid = v.grid || [];
        const rows = grid.length, cols = grid[0]?.length || 1;
        const cw = Math.min(160, Math.floor(540 / cols)), ch = Math.min(95, Math.floor(300 / rows));
        const gx0 = (W - cols * cw) / 2, gy0 = 60;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let r = 0; r < rows; r++) {
          const activeRow = curIdx === r;
          for (let c = 0; c < grid[r].length; c++) {
            const isMiss = v.missing && v.missing[0] === r && v.missing[1] === c;
            const solved = isMiss && (curIdx < 0 || curIdx >= rows - 1);
            ctx.fillStyle = solved ? '#dcfce7' : (activeRow ? '#dbeafe' : (isMiss ? '#fee2e2' : '#f9fafb'));
            ctx.strokeStyle = solved ? '#16a34a' : (activeRow ? '#2563eb' : '#111');
            ctx.lineWidth = activeRow || solved ? 4 : 2.5;
            ctx.fillRect(gx0 + c * cw, gy0 + r * ch, cw, ch);
            ctx.strokeRect(gx0 + c * cw, gy0 + r * ch, cw, ch);
            ctx.fillStyle = solved ? '#15803d' : (isMiss ? '#dc2626' : '#111');
            ctx.font = 'bold 28px Segoe UI, sans-serif';
            ctx.fillText(solved ? v.answer_value : grid[r][c], gx0 + c * cw + cw / 2, gy0 + r * ch + ch / 2);
          }
        }
        ctx.fillStyle = '#1f2937';
        ctx.font = 'bold 18px Segoe UI, sans-serif';
        ctx.fillText(activeRule ? `${activeRule.title}: ${activeRule.detail}` : '', W / 2, gy0 + rows * ch + 55);
        $('triStepLabel').textContent = curIdx < 0 ? `Matrix (${rows}×${cols})` : `${activeRule?.title || ''}`;
        return;
      }

      // mirror_water / step_explainer preview
      ctx.fillStyle = '#111827';
      ctx.font = 'bold 22px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${v.type === 'mirror_water' ? `🪞 ${(v.subtype || 'mirror').toUpperCase()} IMAGE` : `🧠 ${v.category || 'IQ EXPLAINER'}`}`, W / 2, 55);
      const steps = v.steps || [];
      let y = 115;
      steps.forEach((st, idx) => {
        const hi = curIdx === idx;
        ctx.fillStyle = hi ? '#eff6ff' : '#f9fafb';
        ctx.strokeStyle = hi ? '#2563eb' : '#d1d5db';
        ctx.lineWidth = hi ? 3 : 1.5;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(60, y, W - 120, 74, 10) : ctx.rect(60, y, W - 120, 74);
        ctx.fill();
        ctx.stroke();
        ctx.textAlign = 'left';
        ctx.fillStyle = TRIANGLE_COLORS[idx % TRIANGLE_COLORS.length];
        ctx.font = 'bold 16px Segoe UI, sans-serif';
        ctx.fillText(`${idx + 1}. ${st.title}`, 82, y + 26);
        ctx.fillStyle = '#374151';
        ctx.font = '15px Segoe UI, sans-serif';
        ctx.fillText(String(st.detail || '').slice(0, 88), 82, y + 52);
        y += 88;
      });
      $('triStepLabel').textContent = curIdx < 0 ? `${steps.length} solution step(s)` : `Step ${curIdx + 1}/${steps.length}`;
      return;
    }

    if (!v.points || !Object.keys(v.points).length) {
      ctx.fillStyle = '#888';
      ctx.font = 'bold 20px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No figure geometry yet — extract with AI or paste JSON', W / 2, H / 2);
      $('triStepLabel').textContent = 'All segments';
      return;
    }

    const pts = v.points;
    const shapes = Array.isArray(v.shapes) && v.shapes.length
      ? v.shapes
      : (Array.isArray(v.circles) ? v.circles.map(c => ({ type: 'circle', ...c })) : []);
    const vals = Object.values(pts);
    const xs = vals.map(p => p[0]);
    const ys = vals.map(p => p[1]);
    for (const s of shapes) {
      if (s.type === 'circle') {
        xs.push(s.cx - s.r, s.cx + s.r);
        ys.push(s.cy - s.r, s.cy + s.r);
      } else if (s.type === 'ellipse' || s.type === 'arc') {
        xs.push(s.cx - s.rx, s.cx + s.rx);
        ys.push(s.cy - s.ry, s.cy + s.ry);
      } else if (s.type === 'rect') {
        xs.push(s.x, s.x + s.w);
        ys.push(s.y, s.y + s.h);
      } else if (s.type === 'curve' && Array.isArray(s.points)) {
        for (const p of s.points) { xs.push(p[0]); ys.push(p[1]); }
      }
    }
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const dx = Math.max(1, maxX - minX);
    const dy = Math.max(1, maxY - minY);
    const pad = 64;
    const scale = Math.min((W - pad * 2) / dx, (H - pad * 2) / dy);
    const ox = (W - dx * scale) / 2 - minX * scale;
    const oy = (H - dy * scale) / 2 - minY * scale;
    const mapXY = (px, py) => [ox + px * scale, oy + py * scale];
    const map = name => mapXY(pts[name][0], pts[name][1]);

    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of shapes) {
      ctx.beginPath();
      if (s.type === 'circle') {
        const [mx, my] = mapXY(s.cx, s.cy);
        ctx.arc(mx, my, s.r * scale, 0, Math.PI * 2);
        ctx.stroke();
      } else if (s.type === 'ellipse') {
        const [mx, my] = mapXY(s.cx, s.cy);
        ctx.ellipse(mx, my, s.rx * scale, s.ry * scale, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (s.type === 'arc') {
        const [mx, my] = mapXY(s.cx, s.cy);
        ctx.ellipse(mx, my, s.rx * scale, s.ry * scale, 0, (s.start * Math.PI) / 180, (s.end * Math.PI) / 180);
        ctx.stroke();
      } else if (s.type === 'rect') {
        const [x1, y1] = mapXY(s.x, s.y);
        const rw = s.w * scale;
        const rh = s.h * scale;
        const rad = (s.rx || 0) * scale;
        if (rad > 1 && ctx.roundRect) {
          ctx.roundRect(x1, y1, rw, rh, rad);
        } else {
          ctx.rect(x1, y1, rw, rh);
        }
        ctx.stroke();
      } else if (s.type === 'curve' && Array.isArray(s.points) && s.points.length >= 2) {
        const cp = s.points.map(p => mapXY(p[0], p[1]));
        ctx.moveTo(cp[0][0], cp[0][1]);
        if (!s.smooth || cp.length === 2) {
          for (let i = 1; i < cp.length; i++) ctx.lineTo(cp[i][0], cp[i][1]);
        } else if (cp.length === 3 && !s.closed) {
          ctx.quadraticCurveTo(cp[1][0], cp[1][1], cp[2][0], cp[2][1]);
        } else if (cp.length === 4 && !s.closed) {
          ctx.bezierCurveTo(cp[1][0], cp[1][1], cp[2][0], cp[2][1], cp[3][0], cp[3][1]);
        } else {
          for (let i = 1; i < cp.length - 1; i++) {
            const xc = (cp[i][0] + cp[i + 1][0]) / 2;
            const yc = (cp[i][1] + cp[i + 1][1]) / 2;
            ctx.quadraticCurveTo(cp[i][0], cp[i][1], xc, yc);
          }
          ctx.lineTo(cp[cp.length - 1][0], cp[cp.length - 1][1]);
        }
        if (s.closed) ctx.closePath();
        ctx.stroke();
      }
    }
    for (const seg of v.segments || []) {
      const [x1, y1] = map(seg[0]);
      const [x2, y2] = map(seg[1]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    const items = v.items || [];
    if (state.previewIndex >= 0 && state.previewIndex < items.length) {
      const it = items[state.previewIndex];
      const col = TRIANGLE_COLORS[state.previewIndex % TRIANGLE_COLORS.length];
      const triPts = it.vertices.map(map);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(triPts[0][0], triPts[0][1]);
      ctx.lineTo(triPts[1][0], triPts[1][1]);
      ctx.lineTo(triPts[2][0], triPts[2][1]);
      ctx.closePath();
      ctx.fillStyle = `${col}44`;
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 7;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      $('triStepLabel').textContent = `#${state.previewIndex + 1}/${items.length} · ${it.group} (${it.vertices.join('')})`;
    } else {
      $('triStepLabel').textContent = `All segments (${items.length} triangles)`;
    }

    ctx.font = 'bold 15px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [name] of Object.entries(pts)) {
      const [x, y] = map(name);
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#c81e28';
      ctx.fill();

      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.fillRect(x - 11, y - 26, 22, 17);
      ctx.fillStyle = '#111';
      ctx.fillText(name, x, y - 17);
    }
  }

  // ===========================================================================
  // Validation & Form Sync
  // ===========================================================================

  function syncFormFromJob(job) {
    if (!job) return;
    $('iqType').value = job.type || 'auto';
    $('iqBrand').value = job.brand || 'LOKSEWA AUTOMATIC';
    $('iqHook').value = job.hook || '97% GET THIS WRONG!';
    $('iqQuestion').value = job.question || 'How many triangles?';
    $('iqThinkSec').value = job.think_seconds || 15;
    const opts = Array.isArray(job.options) ? job.options : [];
    $('optA').value = opts[0] ?? '';
    $('optB').value = opts[1] ?? '';
    $('optC').value = opts[2] ?? '';
    $('optD').value = opts[3] ?? '';
    if (Number.isInteger(job.answer_index) && opts[job.answer_index] !== undefined) {
      $('iqAnswer').value = opts[job.answer_index];
    }
    state.activeFirestoreQId = job.firestoreQuestionId || '';
    selectImage(job.sourceImage || '');
  }

  function renderValidationUi() {
    const v = state.validation;
    const box = $('verifyBox');
    const title = $('verifyTitle');
    const detail = $('verifyDetail');
    const groupsEl = $('verifyGroups');
    const hdrPill = $('hdrVerifyPill');
    const renderBtn = $('btnRenderServer');
    const ttsBtn = $('btnPreviewTts');
    const fixBtn = $('btnAiFix');

    groupsEl.innerHTML = '';
    const isShortMode = $('reelModeSelect')?.value === 'challenge_short';
    const hasBasicDraft = Boolean(state.currentJob && (state.selectedImage || state.currentJob.question));
    if (!v) {
      box.className = 'verify-banner';
      title.textContent = isShortMode && hasBasicDraft ? '⚡ Ready for Instant 17s Challenge (No AI Needed!)' : 'No geometry yet';
      detail.textContent = isShortMode && hasBasicDraft
        ? 'You can click Render directly right now (0 AI calls, auto HD-sharpens & labels (X)/(1)-(4)), or extract with AI first.'
        : 'Pick a question from Firestore or upload an image, then click an AI button above.';
      hdrPill.className = isShortMode && hasBasicDraft ? 'pill ready' : 'pill';
      hdrPill.textContent = isShortMode && hasBasicDraft ? '⚡ Direct 17s' : 'Draft';
      renderBtn.disabled = !(isShortMode && hasBasicDraft);
      if (ttsBtn) ttsBtn.disabled = true;
      fixBtn.style.display = 'none';
      drawFigureCanvas();
      return;
    }

    if (v.ok) {
      box.className = 'verify-banner ok';
      if (v.type === 'triangle_count') {
        title.textContent = `✅ Verified: ${v.computed_count} triangles = Answer ${v.answer_letter} (${v.answer_value})`;
        detail.textContent = `${v.region_count} atomic region(s) across ${(v.segments || []).length} lines${(v.shapes || []).length ? ` + ${v.shapes.length} HD shape(s)` : ''}. Ready to render!`;
      } else {
        title.textContent = `✅ Ready (${v.type}): Answer ${v.answer_letter} (${v.answer_value})`;
        detail.textContent = `${(v.items || []).length} animated reveal step(s) prepared. Ready to render!`;
      }
      hdrPill.className = 'pill ready';
      hdrPill.textContent = v.type === 'triangle_count' ? `✅ Verified (${v.computed_count})` : `✅ ${v.type}`;
      renderBtn.disabled = false;
      if (ttsBtn) ttsBtn.disabled = false;
      fixBtn.style.display = 'none';
    } else {
      box.className = 'verify-banner err';
      title.textContent = '❌ Count Mismatch — Render Blocked';
      detail.textContent = v.error || 'Computed triangle count differs from marked answer.';
      hdrPill.className = 'pill err';
      hdrPill.textContent = `❌ ${v.computed_count ?? 0} ≠ ${v.expected_count ?? '?'}`;
      renderBtn.disabled = true;
      if (ttsBtn) ttsBtn.disabled = true;
      fixBtn.style.display = state.selectedImage ? 'inline-block' : 'none';
    }

    for (const g of v.groups || []) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.textContent = `${g.label}: ${g.count}`;
      groupsEl.appendChild(chip);
    }

    if (state.currentJob) {
      $('socialCaption').value = buildCaption(state.currentJob, v);
    }
    drawFigureCanvas();
  }

  async function setActiveJob(job, { updateEditor = true, syncForm = true, autoSave = false } = {}) {
    stopAutoPlay();
    stopTtsPreview();
    state.ttsCues = [];
    renderTtsPreviewBox();
    state.currentJob = job;
    state.previewIndex = -1;
    if (job?.id) rememberLastJobId(job.id);
    if (updateEditor) {
      $('jobJsonEditor').value = job ? JSON.stringify(job, null, 2) : '';
    }
    if (syncForm) syncFormFromJob(job);

    const hasContent = job && job.type !== 'auto' && (
      (job.type && job.type !== 'triangle_count')
      || (job.figure?.points && Object.keys(job.figure.points).length >= 3)
    );
    if (hasContent) {
      try {
        const r = await fetch('/api/iqworks/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ job }),
        });
        const d = await r.json();
        if (!d.ok) throw new Error(d.error || 'Validation error');
        state.validation = d.validation;
      } catch (err) {
        state.validation = { ok: false, error: err.message };
      }
    } else {
      state.validation = null;
    }

    renderValidationUi();
    renderSavedJobsList();
    if (autoSave) await persistCurrentJobToDisk({ silent: true });
  }

  // ===========================================================================
  // Image Upload / Paste
  // ===========================================================================

  function selectImage(name) {
    state.selectedImage = name || '';
    const img = $('sourcePreviewImg');
    const hint = $('dropzoneHint');
    if (name) {
      img.src = `/projects/iqworks/images/${encodeURIComponent(name)}?t=${Date.now()}`;
      img.style.display = 'block';
      hint.style.display = 'none';
      $('recentImagesSelect').value = name;
    } else {
      img.style.display = 'none';
      hint.style.display = 'block';
      $('recentImagesSelect').value = '';
    }
  }

  function fileToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Failed to read image'));
      reader.readAsDataURL(blob);
    });
  }

  async function uploadImageBlob(blob, filename = '') {
    if (!blob) return;
    setStatus('imgStatus', '⏳ Saving image…');
    try {
      const dataUrl = await fileToDataUrl(blob);
      const r = await fetch('/api/iqworks/upload-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, dataUrl }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Upload failed');
      await refreshState({ keepJob: true });
      selectImage(d.image.name);
      if (state.currentJob) {
        state.currentJob.sourceImage = d.image.name;
        await persistCurrentJobToDisk({ silent: true });
      }
      setStatus('imgStatus', `✅ Saved: ${d.image.name}`, 'ok');
    } catch (err) {
      setStatus('imgStatus', `❌ ${err.message}`, 'err');
    }
  }

  // ===========================================================================
  // Client-Side AI Extraction (Auto-saves to disk!)
  // ===========================================================================

  async function runAiExtraction(engine, { isFix = false } = {}) {
    const qType = $('iqType').value;
    if (!state.selectedImage && qType === 'triangle_count') {
      setStatus('aiStatus', '⚠️ Triangle Count requires an IQ diagram image!', 'err');
      return;
    }
    state.lastEngine = engine;
    const btns = [$('btnAiGeminiApi'), $('btnAiGeminiBrowser'), $('btnAiClaudeBrowser'), $('btnAiFix')];
    btns.forEach(b => { if (b) b.disabled = true; });

    const label = engine === 'claude-browser'
      ? 'Claude Browser'
      : (engine === 'gemini-browser' ? 'Gemini Browser' : 'Gemini API');
    setStatus('aiStatus', `✨ Asking ${label} to ${isFix ? 'fix geometry mismatch' : 'digitize diagram'}…`);

    try {
      const opts = [$('optA').value, $('optB').value, $('optC').value, $('optD').value]
        .map(s => s.trim())
        .filter(Boolean);
      const payload = {
        engine,
        imageFile: state.selectedImage,
        type: $('iqType').value,
        correctAnswer: $('iqAnswer').value.trim(),
        options: opts,
        brand: $('iqBrand').value.trim() || 'LOKSEWA AUTOMATIC',
        hook: $('iqHook').value.trim() || '97% GET THIS WRONG!',
        question: $('iqQuestion').value.trim() || 'How many triangles?',
        thinkSeconds: Number($('iqThinkSec').value) || 15,
        apiKey: $('geminiApiKey').value.trim(),
        firestoreQuestionId: state.activeFirestoreQId || undefined,
      };
      if (isFix && state.currentJob && state.validation?.error) {
        payload.previousJob = state.currentJob;
        payload.previousError = state.validation.error;
      }

      const r = await fetch('/api/iqworks/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'AI extraction failed');

      // Backend already auto-saved d.job to disk!
      state.currentJob = d.job;
      state.validation = d.validation;
      state.previewIndex = -1;
      rememberLastJobId(d.job.id);
      $('jobJsonEditor').value = JSON.stringify(d.job, null, 2);
      syncFormFromJob(d.job);
      renderValidationUi();
      await refreshState({ keepJob: true });
      flashSavedPill('Auto-saved');

      if (d.validation?.ok) {
        const unit = d.job.type === 'triangle_count' ? 'triangles' : 'step(s)';
        setStatus('aiStatus', `✅ ${label} verified ${d.validation.computed_count} ${unit} & auto-saved as "${d.job.id}"!`, 'ok');
      } else {
        setStatus('aiStatus', `⚠️ ${label} saved draft "${d.job.id}", but ${d.validation?.error || 'count mismatched'}. Click "Ask AI to Fix Mismatch".`, 'err');
      }
    } catch (err) {
      setStatus('aiStatus', `❌ ${label} error: ${err.message}`, 'err');
    } finally {
      btns.forEach(b => { if (b) b.disabled = false; });
    }
  }

  // ===========================================================================
  // Left Sidebar: Saved Jobs & Cached Firestore Bank
  // ===========================================================================

  function switchSidebarTab(tab) {
    const isJobs = tab === 'jobs';
    $('tabJobs').classList.toggle('active', isJobs);
    $('tabFirestore').classList.toggle('active', !isJobs);
    $('paneJobs').classList.toggle('active', isJobs);
    $('paneFirestore').classList.toggle('active', !isJobs);
  }

  function renderSavedJobsList() {
    $('jobsCount').textContent = String(state.jobs.length);
    const wrap = $('savedJobsList');
    wrap.innerHTML = '';
    if (!state.jobs.length) {
      wrap.innerHTML = '<div style="color:var(--mut); font-size:12px; padding:10px 4px;">No saved IQ jobs yet. Extract an image or load one from Firestore — it auto-saves here!</div>';
      return;
    }

    for (const j of state.jobs) {
      const card = document.createElement('div');
      card.className = `job-card ${state.currentJob?.id === j.id ? 'active' : ''}`;
      const ans = j.options?.[j.answer_index] ?? '?';
      const badge = j.renderedVideo
        ? '<span style="color:var(--ok);">🎬 Rendered</span>'
        : (j.verified ? '<span style="color:var(--blue);">✅ Verified</span>' : '<span style="color:var(--warn);">⚠️ Draft</span>');
      const thumb = j.sourceImage
        ? `<img class="job-thumb" src="/projects/iqworks/images/${encodeURIComponent(j.sourceImage)}" alt="">`
        : '<div class="job-thumb-empty">🔺</div>';
      card.innerHTML = `
        ${thumb}
        <div class="job-info">
          <div class="job-title">${j.id}</div>
          <div class="job-meta">
            <span>Ans: <b>${ans}</b></span>
            <span>${badge}</span>
          </div>
          <div class="job-meta">${(j.question || '').slice(0, 34)}</div>
        </div>
        <button type="button" class="danger sm" data-del="${j.id}" title="Delete job">✕</button>
      `;
      card.addEventListener('click', e => {
        if (e.target.dataset.del) return;
        setActiveJob(j);
      });
      card.querySelector('[data-del]').addEventListener('click', async e => {
        e.stopPropagation();
        await fetch(`/api/iqworks/jobs/${encodeURIComponent(j.id)}`, { method: 'DELETE' });
        if (state.currentJob?.id === j.id) state.currentJob = null;
        await refreshState({ keepJob: false });
      });
      wrap.appendChild(card);
    }
  }

  function initFirebaseAuth() {
    if (!window.firebase) return;
    try {
      if (!window.firebase.apps.length) {
        window.firebase.initializeApp(LOKSEWA_FIREBASE_CONFIG);
      }
      fbAuth = window.firebase.auth();
      fbAuth.onAuthStateChanged(user => {
        const row = $('fsAuthRow');
        const badge = $('fsUserBadge');
        if (user) {
          badge.textContent = user.email || user.displayName || 'Google Signed In';
          row.style.display = 'flex';
        } else {
          row.style.display = 'none';
        }
      });
    } catch {}
  }

  async function syncFirestoreWithGoogle() {
    if (location.hostname === '127.0.0.1') {
      location.href = `http://localhost:${location.port}${location.pathname}?autoGoogleSync=1`;
      return;
    }
    if (!fbAuth) {
      setStatus('fsStatus', '❌ Firebase SDK not loaded.', 'err');
      return;
    }
    const btn = $('btnFsGoogleSync');
    btn.disabled = true;
    try {
      let user = fbAuth.currentUser;
      if (!user) {
        setStatus('fsStatus', '🔐 Opening Google Sign-In…');
        const provider = new window.firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const cred = await fbAuth.signInWithPopup(provider);
        user = cred.user;
      }
      const idToken = await user.getIdToken(true);
      setStatus('fsStatus', '🔥 Downloading latest Aptitude Test sets from Firestore…');
      const r = await fetch('/api/iqworks/firestore-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, topic: 'Aptitude Test' }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Sync failed');
      state.firestoreBank = d.bank;
      renderFirestoreBank();
      setStatus('fsStatus', `✅ Cached ${d.bank.totalQuestions} IQ Qs (${d.bank.withImagesCount} with images)!`, 'ok');
    } catch (err) {
      setStatus('fsStatus', `❌ ${err.message}`, 'err');
    } finally {
      btn.disabled = false;
    }
  }

  function renderFirestoreBank() {
    const bank = state.firestoreBank || { sets: [], questions: [] };
    const qs = bank.questions || [];
    $('fsCount').textContent = String(qs.length);

    if (!qs.length) {
      $('fsCacheInfo').textContent = 'No cached questions yet';
      $('fsList').innerHTML = '<div style="color:var(--mut); font-size:12px;">Click <b>🔄 Sync from Firestore</b> once to cache all your Aptitude Test IQ questions locally.</div>';
      return;
    }

    const syncedStr = bank.syncedAt ? new Date(bank.syncedAt).toLocaleDateString() : 'cached';
    $('fsCacheInfo').textContent = `📦 Local cache (${qs.length} Qs · ${syncedStr})`;

    const sel = $('fsSetFilter');
    const prevSet = sel.value;
    sel.innerHTML = '<option value="">All Sets</option>';
    for (const s of bank.sets || []) {
      const opt = document.createElement('option');
      opt.value = s.label;
      opt.textContent = `${s.label} (${s.withImages}/${s.count})`;
      sel.appendChild(opt);
    }
    if (prevSet) sel.value = prevSet;

    renderFirestoreList();
  }

  function renderFirestoreList() {
    const bank = state.firestoreBank || { questions: [] };
    const setFilter = $('fsSetFilter').value;
    const search = ($('fsSearch').value || '').trim().toLowerCase();
    const onlyImg = $('fsOnlyImages').checked;
    const onlyTri = $('fsOnlyTriangles').checked;
    const hideDone = $('fsHideDone').checked;

    const jobByFsId = new Map();
    for (const j of state.jobs) {
      if (j.firestoreQuestionId) jobByFsId.set(j.firestoreQuestionId, j);
    }

    const filtered = (bank.questions || []).filter(q => {
      if (setFilter && q.setName !== setFilter) return false;
      if (onlyImg && !q.imageUrl) return false;
      if (onlyTri && !/triangle|त्रिभुज/i.test(`${q.text} ${q.setName}`)) return false;
      if (hideDone && jobByFsId.has(q.id)) return false;
      if (search && !`${q.text} ${q.setName} ${q.correctAnswer} ${(q.options || []).join(' ')}`.toLowerCase().includes(search)) return false;
      return true;
    });

    const wrap = $('fsList');
    wrap.innerHTML = '';
    if (!filtered.length) {
      wrap.innerHTML = '<div style="color:var(--mut); font-size:12px;">No matching cached questions.</div>';
      return;
    }

    for (const q of filtered.slice(0, 50)) {
      const existing = jobByFsId.get(q.id);
      const item = document.createElement('div');
      item.className = `fs-item ${existing ? 'done' : ''}`;
      const statusBadge = existing
        ? (existing.renderedVideo ? '🎬 Rendered' : '🧠 Saved Job')
        : '';
      item.innerHTML = `
        <div class="row between" style="font-size:11px; color:var(--mut);">
          <span>${q.setName || 'IQ'} #${q.index}</span>
          <span style="color:var(--ok); font-weight:700;">${statusBadge}</span>
        </div>
        ${q.imageUrl ? `<img src="${q.imageUrl.replace(/"/g, '&quot;')}" alt="" loading="lazy">` : ''}
        <div style="font-size:12px; line-height:1.3;">${(q.text || '(Image puzzle)').slice(0, 110)}</div>
        <div class="row between">
          <span style="font-size:11.5px; color:var(--ok); font-weight:700;">Ans: ${q.correctAnswer || '?'}</span>
          <button type="button" class="gold sm" data-load-fs="1">${existing ? 'Open Saved →' : 'Load →'}</button>
        </div>
      `;
      item.querySelector('[data-load-fs]').addEventListener('click', () => {
        if (existing) {
          setActiveJob(existing);
          switchSidebarTab('jobs');
        } else {
          loadFirestoreQuestionIntoStudio(q);
        }
      });
      wrap.appendChild(item);
    }
  }

  function detectIqTypeFromFirestoreQuestion(q) {
    const hay = `${q.setName || ''} ${q.text || ''}`.toLowerCase();
    if (/triangle|त्रिभुज|📐/.test(hay)) return { type: 'triangle_count' };
    if (/mirror|🪞/.test(hay)) return { type: 'mirror_water', subtype: 'mirror' };
    if (/water|💧/.test(hay)) return { type: 'mirror_water', subtype: 'water' };
    if (/fold/.test(hay)) return { type: 'mirror_water', subtype: 'folding' };
    if (/matrix|💭/.test(hay)) return { type: 'matrix' };
    if (/⏭|💀|\b\d+\s*,\s*\d+\s*,/.test(hay)) return { type: 'series' };
    return { type: 'step_explainer', category: q.setName || 'IQ Reasoning' };
  }

  async function loadFirestoreQuestionIntoStudio(q) {
    setStatus('fsStatus', `⬇️ Loading #${q.index}…`);
    try {
      let localImageName = '';
      if (q.imageUrl) {
        const r = await fetch('/api/iqworks/download-image-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageUrl: q.imageUrl, filename: q.id }),
        });
        const d = await r.json();
        if (!d.ok) throw new Error(d.error || 'Could not download image');
        localImageName = d.image.name;
        await refreshState({ keepJob: true });
      }

      const opts = [...(q.options || [])].slice(0, 4);
      while (opts.length < 4) opts.push('');
      for (let i = opts.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [opts[i], opts[j]] = [opts[j], opts[i]];
      }
      const ansIdx = Math.max(0, opts.indexOf(q.correctAnswer));
      const draftJob = {
        id: q.id,
        type: 'auto',
        brand: $('iqBrand').value.trim() || 'LOKSEWA AUTOMATIC',
        hook: $('iqHook').value.trim() || '97% GET THIS WRONG!',
        question: (q.text || 'Find the correct answer!').replace(/\?image_type\b[\s\S]*/i, '?').replace(/https?:\/\/\S+/gi, '').trim().slice(0, 140) || 'Find the correct answer!',
        options: opts,
        answer_index: ansIdx,
        think_seconds: Number($('iqThinkSec').value) || 15,
        sourceImage: localImageName,
        firestoreQuestionId: q.id,
      };

      await setActiveJob(draftJob, { autoSave: true });
      setStatus('fsStatus', `✅ Loaded (Auto AI Detect)!`, 'ok');
      setStatus('aiStatus', `📥 Loaded "${q.id}" (Ans: ${q.correctAnswer}). Type is set to ✨ Auto — click Gemini API / Gemini Browser / Claude Browser and AI will pick the best template from the image!`, 'ok');
    } catch (err) {
      setStatus('fsStatus', `❌ ${err.message}`, 'err');
    }
  }

  // ===========================================================================
  // Recent Images & Videos
  // ===========================================================================

  function renderRecentImages() {
    const sel = $('recentImagesSelect');
    const cur = state.selectedImage;
    sel.innerHTML = '<option value="">Recent images…</option>';
    for (const im of state.images) {
      const opt = document.createElement('option');
      opt.value = im.name;
      opt.textContent = `${im.name} (${Math.round(im.size / 1024)} KB)`;
      sel.appendChild(opt);
    }
    if (cur) sel.value = cur;
  }

  function loadVideoIntoPlayer(v) {
    state.activeVideo = v;
    const player = $('videoPlayer');
    const dl = $('btnDownloadMp4');
    if (v) {
      player.src = `${v.url}?t=${Date.now()}`;
      dl.href = v.url;
      dl.download = v.name;
      dl.style.display = 'inline-block';
      if (v.caption) $('socialCaption').value = v.caption;
    } else {
      player.removeAttribute('src');
      player.load();
      dl.style.display = 'none';
    }
    renderVideoList();
  }

  function renderVideoList() {
    $('vidCount').textContent = String(state.videos.length);
    const wrap = $('videoList');
    wrap.innerHTML = '';
    if (!state.videos.length) {
      wrap.innerHTML = '<div style="color:var(--mut); font-size:12px;">No rendered IQ reels yet.</div>';
      return;
    }
    for (const v of state.videos) {
      const row = document.createElement('div');
      row.className = `vid-row ${state.activeVideo?.name === v.name ? 'active' : ''}`;
      const mb = (v.size / (1024 * 1024)).toFixed(2);
      row.innerHTML = `
        <div style="min-width:0; flex:1; cursor:pointer;">
          <div style="font-weight:700; font-size:12.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">🎬 ${v.name}</div>
          <div style="font-size:11px; color:var(--mut);">${mb} MB · ${new Date(v.mtimeMs).toLocaleString()}</div>
        </div>
        <button type="button" class="danger sm" data-del-vid="${v.name}">🗑️</button>
      `;
      row.firstElementChild.addEventListener('click', () => loadVideoIntoPlayer(v));
      row.querySelector('[data-del-vid]').addEventListener('click', async () => {
        await fetch(`/api/iqworks/videos/${encodeURIComponent(v.name)}`, { method: 'DELETE' });
        if (state.activeVideo?.name === v.name) state.activeVideo = null;
        await refreshState({ keepJob: true });
      });
      wrap.appendChild(row);
    }
  }

  // ===========================================================================
  // Optional 1-Call Gemini TTS Preview (reused automatically on Render!)
  // ===========================================================================

  function stopTtsPreview() {
    state.ttsPlayingSeq = false;
    if (state.ttsAudio) {
      try { state.ttsAudio.pause(); } catch {}
      state.ttsAudio = null;
    }
    const btn = $('btnPlaySyncedTts');
    if (btn) btn.textContent = '▶ Play Audio + Visual Sync';
  }

  function mapCueToPreviewIndex(cueName) {
    if (cueName === 'intro' || cueName === 'time_up') return -1;
    const m = String(cueName).match(/^group_(\d+)$/);
    if (m) {
      const gNum = Number(m[1]);
      if (state.validation?.type === 'triangle_count') {
        const idx = (state.validation.items || []).findIndex(it => it.parts === gNum);
        return idx >= 0 ? idx : 0;
      }
      return Math.max(0, Math.min((state.validation?.items?.length || 1) - 1, gNum - 1));
    }
    if (cueName === 'answer') return Math.max(0, (state.validation?.items?.length || 1) - 1);
    return -1;
  }

  function playSingleTtsCue(cueObj) {
    stopTtsPreview();
    state.previewIndex = mapCueToPreviewIndex(cueObj.cue);
    drawFigureCanvas();
    $('ttsActiveScript').textContent = `[${cueObj.cue}] "${cueObj.text}"`;
    const audio = new Audio(`${cueObj.audioUrl}?t=${Date.now()}`);
    state.ttsAudio = audio;
    audio.play().catch(() => {});
  }

  async function playSyncedTtsSequence() {
    if (state.ttsPlayingSeq) {
      stopTtsPreview();
      return;
    }
    if (!state.ttsCues.length) return;
    stopAutoPlay();
    state.ttsPlayingSeq = true;
    $('btnPlaySyncedTts').textContent = '⏹ Stop Audio Sync';
    for (const cueObj of state.ttsCues) {
      if (!state.ttsPlayingSeq) break;
      state.previewIndex = mapCueToPreviewIndex(cueObj.cue);
      drawFigureCanvas();
      $('ttsActiveScript').textContent = `[${cueObj.cue}] "${cueObj.text}"`;
      await new Promise(resolve => {
        const audio = new Audio(`${cueObj.audioUrl}?t=${Date.now()}`);
        state.ttsAudio = audio;
        audio.onended = resolve;
        audio.onerror = resolve;
        audio.play().catch(resolve);
      });
    }
    stopTtsPreview();
  }

  function renderTtsPreviewBox() {
    const box = $('ttsPreviewBox');
    const chips = $('ttsCueChips');
    if (!box || !chips) return;
    if (!state.ttsCues.length) {
      box.style.display = 'none';
      chips.innerHTML = '';
      $('ttsActiveScript').textContent = '';
      return;
    }
    box.style.display = 'block';
    chips.innerHTML = '';
    for (const c of state.ttsCues) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sm';
      b.style.cssText = 'background:#fff; color:#111; border:1px solid #cbd5e1; font-size:11.5px;';
      b.textContent = `▶ ${c.cue}`;
      b.title = c.text;
      b.addEventListener('click', () => playSingleTtsCue(c));
      chips.appendChild(b);
    }
  }

  async function generateTtsPreview() {
    if (!state.currentJob || !state.validation?.ok) return;
    const btn = $('btnPreviewTts');
    btn.disabled = true;
    const orig = btn.textContent;
    btn.textContent = '⏳ Generating 1-Call TTS…';
    setStatus('renderStatus', '🎙️ Making 1 single Gemini TTS call & slicing cues for preview (will be reused on render)…');
    try {
      const r = await fetch('/api/iqworks/tts-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          job: state.currentJob,
          voice: $('ttsVoiceSelect').value,
        }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'TTS preview failed');
      state.ttsCues = d.cues || [];
      renderTtsPreviewBox();
      setStatus('renderStatus', `✅ Generated & cached ${state.ttsCues.length} TTS cues (${d.voice}) in 1 call! Click any cue or ▶ Play Audio + Visual Sync.`, 'ok');
    } catch (err) {
      setStatus('renderStatus', `❌ TTS preview error: ${err.message}`, 'err');
    } finally {
      btn.disabled = !state.validation?.ok;
      btn.textContent = orig;
    }
  }

  // ===========================================================================
  // Render & Social Publishing
  // ===========================================================================

  async function renderOnServer() {
    const reelMode = $('reelModeSelect')?.value || 'full';
    const isShort = reelMode === 'challenge_short';
    if (!state.currentJob || (!isShort && !state.validation?.ok)) {
      setStatus('renderStatus', '⚠️ Fix validation errors before rendering.', 'err');
      return;
    }
    saveLocalSettings();
    const btn = $('btnRenderServer');
    btn.disabled = true;
    const orig = btn.textContent;
    btn.textContent = '⏳ Rendering…';
    setStatus(
      'renderStatus',
      isShort
        ? `⚡ Rendering 17s Beat-Synced Challenge (${$('musicTrackSelect').value}, No AI / No TTS) on explanation-demo… (~15–25s)`
        : '🎙️ Generating Gemini TTS narration & rendering full solution reel on explanation-demo… (~45–90s)'
    );

    try {
      const jobToSend = (isShort && (!state.validation?.ok || state.currentJob.type === 'auto'))
        ? {
            ...state.currentJob,
            type: 'step_explainer',
            hook: $('iqHook').value.trim() || 'random',
            brand: $('iqBrand').value.trim() || 'LOKSEWA AUTOMATIC',
            question: $('iqQuestion').value.trim() || state.currentJob.question || 'Can you solve this?',
            sourceImage: state.selectedImage || state.currentJob.sourceImage || '',
            steps: [{ title: 'Challenge', detail: 'Solve before the timer ends.' }],
          }
        : state.currentJob;

      const r = await fetch('/api/iqworks/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spaceUrl: $('hfSpaceUrl').value.trim(),
          bearerToken: $('hfToken').value.trim(),
          job: jobToSend,
          reelMode,
          musicTrack: $('musicTrackSelect')?.value || '1.m4a',
          caption: $('socialCaption').value.trim(),
          enableTts: isShort ? false : $('chkEnableTts').checked,
          ttsVoice: $('ttsVoiceSelect').value,
          uploadToFacebook: $('chkUploadFb').checked,
          uploadToYoutube: $('chkUploadYt').checked,
          schedule: $('chkScheduleFb').checked,
          sendToTelegram: $('chkSendTgServer').checked,
          pageId: getSelectedPageId() || undefined,
        }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Server render failed');
      setStatus('renderStatus', `🎉 Rendered: ${d.filename} (${(d.size / (1024 * 1024)).toFixed(2)} MB)!`, 'ok');
      await refreshState({ keepJob: true });
      const rendered = state.videos.find(v => v.name === d.filename) || state.videos[0];
      if (rendered) loadVideoIntoPlayer(rendered);
    } catch (err) {
      setStatus('renderStatus', `❌ Render failed: ${err.message}`, 'err');
    } finally {
      btn.disabled = !state.validation?.ok;
      btn.textContent = orig;
    }
  }

  async function publishServerLast({ fb = false, yt = false }) {
    saveLocalSettings();
    const target = fb ? 'Facebook' : 'YouTube';
    setStatus('socialStatus', `🚀 Publishing latest server reel to ${target}…`);
    try {
      const r = await fetch('/api/iqworks/publish-server', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spaceUrl: $('hfSpaceUrl').value.trim(),
          bearerToken: $('hfToken').value.trim(),
          title: `${state.currentJob?.question || 'IQ Challenge'} | ${state.currentJob?.brand || 'LOKSEWA AUTOMATIC'}`,
          description: $('socialCaption').value.trim(),
          uploadToFacebook: fb,
          uploadToYoutube: yt,
          schedule: $('chkScheduleFb').checked,
          pageId: getSelectedPageId() || undefined,
        }),
      });
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Publish failed');
      setStatus('socialStatus', `✅ Server ${target}: ${JSON.stringify(d.result)}`, 'ok');
    } catch (err) {
      setStatus('socialStatus', `❌ ${target} failed: ${err.message}`, 'err');
    }
  }

  async function postLocalSocial(platform) {
    if (!state.activeVideo) {
      setStatus('socialStatus', '⚠️ Render or select a video first.', 'err');
      return;
    }
    const label = platform === 'tiktok' ? 'TikTok' : (platform === 'facebook' ? 'Facebook' : 'Telegram');
    setStatus('socialStatus', `🚀 Queueing ${state.activeVideo.name} for local ${label}…`);
    try {
      const r = await fetch(`/api/${platform}/posts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project: 'iqworks',
          video: state.activeVideo.name,
          context: $('socialCaption').value.trim(),
        }),
      });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || `${label} post failed`);
      setStatus('socialStatus', `✅ ${label} upload started (${d.id}).`, 'ok');
    } catch (err) {
      setStatus('socialStatus', `❌ Local ${label} error: ${err.message}`, 'err');
    }
  }

  // ===========================================================================
  // State Bootstrap (Restores last active job — never overwrites with sample!)
  // ===========================================================================

  async function refreshState({ keepJob = false } = {}) {
    try {
      const r = await fetch('/api/iqworks/state');
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'Failed to load state');
      state.referenceJob = d.referenceJob;
      state.images = d.images || [];
      state.jobs = d.jobs || [];
      state.videos = d.videos || [];
      state.firestoreBank = d.firestoreBank || { syncedAt: null, sets: [], questions: [] };

      if (d.hasSavedHfToken && !$('hfToken').value.trim()) {
        $('hfToken').placeholder = 'Saved on server (ready)';
      }

      const pill = $('hdrApiPill');
      pill.className = 'pill ready';
      pill.textContent = `Server OK · ${d.geminiKeyCount} Gemini Key(s)`;

      renderSavedJobsList();
      renderFirestoreBank();
      renderRecentImages();
      renderVideoList();

      if (!state.activeVideo && state.videos.length) {
        loadVideoIntoPlayer(state.videos[0]);
      }

      if (!keepJob && !state.currentJob) {
        // Restore last active saved job, or most recent saved job; only fall back to sample if zero saved jobs exist
        const lastId = getLastJobId();
        const restored = state.jobs.find(j => j.id === lastId) || state.jobs[0] || state.referenceJob;
        if (restored) {
          await setActiveJob(restored);
        }
      }
    } catch (err) {
      const pill = $('hdrApiPill');
      pill.className = 'pill err';
      pill.textContent = 'Server Offline';
      setStatus('aiStatus', `❌ ${err.message}`, 'err');
    }
  }

  // ===========================================================================
  // Event Bindings
  // ===========================================================================

  function bindEvents() {
    $('btnToggleSettings').addEventListener('click', () => $('settingsBar').classList.toggle('open'));
    ['hfSpaceUrl', 'hfToken', 'geminiApiKey'].forEach(id => $(id).addEventListener('change', saveLocalSettings));
    $('fbPageSelect').addEventListener('change', () => {
      $('fbPageCustom').style.display = $('fbPageSelect').value === '__custom__' ? 'inline-block' : 'none';
    });
    const syncReelModeUi = () => {
      const isShort = $('reelModeSelect')?.value === 'challenge_short';
      if ($('musicTrackSelect')) $('musicTrackSelect').style.display = isShort ? 'inline-block' : 'none';
      if ($('ttsToggleWrap')) $('ttsToggleWrap').style.display = isShort ? 'none' : 'inline-flex';
      if ($('ttsVoiceSelect')) $('ttsVoiceSelect').style.display = isShort ? 'none' : 'inline-block';
      if (state.currentJob && state.validation) {
        if (isShort) {
          const q = state.currentJob.question || 'Can you solve this?';
          const brand = state.currentJob.brand || 'LOKSEWA AUTOMATIC';
          $('socialCaption').value = [
            `🧠 ${q}`,
            `⏱️ Pause if you need more time.`,
            '',
            `Did you solve it? What did you get?`,
            `Follow ${brand} for daily IQ & Loksewa brain teasers.`,
            '',
            '#IQ #IQTest #BrainTeaser #Puzzle #Loksewa #Reels #Shorts',
          ].join('\n');
        } else {
          $('socialCaption').value = buildCaption(state.currentJob, state.validation);
        }
      }
    };
    $('reelModeSelect')?.addEventListener('change', () => {
      syncReelModeUi();
      renderValidationUi();
    });

    $('tabJobs').addEventListener('click', () => switchSidebarTab('jobs'));
    $('tabFirestore').addEventListener('click', () => switchSidebarTab('firestore'));

    $('btnFsGoogleSync').addEventListener('click', syncFirestoreWithGoogle);
    $('btnFsGoogleSignOut').addEventListener('click', async () => {
      if (fbAuth) await fbAuth.signOut();
      setStatus('fsStatus', 'Signed out of Google.');
    });
    ['fsSetFilter', 'fsSearch', 'fsOnlyImages', 'fsOnlyTriangles', 'fsHideDone'].forEach(id => {
      $(id).addEventListener(id === 'fsSearch' ? 'input' : 'change', renderFirestoreList);
    });

    $('btnNewBlank').addEventListener('click', () => {
      const id = `tri-${Date.now().toString(36).slice(-5)}`;
      setActiveJob({
        id,
        type: 'auto',
        brand: 'LOKSEWA AUTOMATIC',
        hook: '97% GET THIS WRONG!',
        question: 'Find the missing number!',
        options: ['', '', '', ''],
        answer_index: 0,
        think_seconds: 15,
        sourceImage: '',
      });
      setStatus('aiStatus', '✨ New blank job ready. Upload/paste an image or pick one from Firestore.');
    });

    document.querySelectorAll('#hookPresets [data-hook]').forEach(btn => {
      btn.addEventListener('click', () => {
        $('iqHook').value = btn.dataset.hook;
        if (state.currentJob) {
          state.currentJob.hook = btn.dataset.hook;
          $('jobJsonEditor').value = JSON.stringify(state.currentJob, null, 2);
          persistCurrentJobToDisk({ silent: true });
        }
      });
    });

    $('btnLoadSample').addEventListener('click', () => {
      if (state.referenceJob) {
        setActiveJob(JSON.parse(JSON.stringify(state.referenceJob)));
        setStatus('aiStatus', '🧪 Loaded Reference Sample (14 triangles).', 'ok');
      }
    });

    // Image upload / drag-drop / Ctrl+V
    const dz = $('dropzone');
    $('btnChooseImg').addEventListener('click', () => $('fileInput').click());
    dz.addEventListener('click', () => $('fileInput').click());
    $('fileInput').addEventListener('change', e => {
      const f = e.target.files?.[0];
      if (f) uploadImageBlob(f, f.name);
    });
    dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('drag'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
    dz.addEventListener('drop', e => {
      e.preventDefault();
      dz.classList.remove('drag');
      const f = e.dataTransfer?.files?.[0];
      if (f && f.type.startsWith('image/')) uploadImageBlob(f, f.name);
    });
    document.addEventListener('paste', e => {
      const items = e.clipboardData?.items || [];
      for (const it of items) {
        if (it.kind === 'file' && it.type.startsWith('image/')) {
          e.preventDefault();
          uploadImageBlob(it.getAsFile(), `pasted_${Date.now()}.png`);
          return;
        }
      }
    });
    $('recentImagesSelect').addEventListener('change', async e => {
      selectImage(e.target.value);
      if (state.currentJob) {
        state.currentJob.sourceImage = e.target.value;
        await persistCurrentJobToDisk({ silent: true });
      }
    });

    // AI buttons
    $('btnAiGeminiApi').addEventListener('click', () => runAiExtraction('gemini-api'));
    $('btnAiGeminiBrowser').addEventListener('click', () => runAiExtraction('gemini-browser'));
    $('btnAiClaudeBrowser').addEventListener('click', () => runAiExtraction('claude-browser'));
    $('btnAiFix').addEventListener('click', () => runAiExtraction(state.lastEngine, { isFix: true }));

    // HD Semantic SVG Upgrader (Image 2 -> Image 1) + Cloudinary + Safe Firestore Update
    const renderSvgPreviewFromCode = svgStr => {
      const host = $('svgPreviewHost');
      if (!host) return;
      host.innerHTML = svgStr || '';
      const svgEl = host.querySelector('svg');
      if (svgEl) {
        svgEl.style.maxWidth = '100%';
        svgEl.style.maxHeight = '280px';
        svgEl.style.height = 'auto';
      }
    };

    const runGenerateHdSvg = async () => {
      if (!state.selectedImage) {
        setStatus('aiStatus', '⚠️ Load a Firestore IQ question or upload an image first.', 'err');
        return;
      }
      const box = $('svgUpgradeBox');
      if (box) box.style.display = 'block';
      setStatus('svgUpgradeStatus', '✨ Generating razor-sharp Image-1 style semantic SVG with Gemini…');
      $('btnGenHdSvg').disabled = true;
      if ($('btnRegenSvg')) $('btnRegenSvg').disabled = true;
      try {
        const opts = [$('optA').value, $('optB').value, $('optC').value, $('optD').value].map(s => s.trim()).filter(Boolean);
        const r = await fetch('/api/iqworks/generate-svg', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageName: state.selectedImage,
            question: $('iqQuestion').value.trim(),
            options: opts,
            correctAnswer: $('iqAnswer').value.trim(),
          }),
        });
        const d = await r.json();
        if (!d.ok) throw new Error(d.error || 'SVG generation failed');
        $('svgCodeEditor').value = d.svg;
        renderSvgPreviewFromCode(d.svg);
        $('svgSizeBadge').textContent = `${(d.origBytes / 1024).toFixed(1)} KB PNG → ${(d.svgBytes / 1024).toFixed(1)} KB SVG`;
        setStatus('svgUpgradeStatus', '✅ Crisp HD SVG ready! Visually check it above, then click ☁️ Save SVG to Cloudinary & Update Firestore.', 'ok');
      } catch (err) {
        setStatus('svgUpgradeStatus', `❌ ${err.message}`, 'err');
      } finally {
        $('btnGenHdSvg').disabled = false;
        if ($('btnRegenSvg')) $('btnRegenSvg').disabled = false;
      }
    };

    $('btnGenHdSvg')?.addEventListener('click', runGenerateHdSvg);
    $('btnRegenSvg')?.addEventListener('click', runGenerateHdSvg);
    $('btnCloseSvgBox')?.addEventListener('click', () => {
      if ($('svgUpgradeBox')) $('svgUpgradeBox').style.display = 'none';
    });
    $('svgCodeEditor')?.addEventListener('input', e => renderSvgPreviewFromCode(e.target.value));

    $('btnApplySvgFirestore')?.addEventListener('click', async () => {
      const svg = ($('svgCodeEditor')?.value || '').trim();
      if (!svg.includes('<svg')) {
        setStatus('svgUpgradeStatus', '⚠️ Generate an SVG first.', 'err');
        return;
      }
      const btn = $('btnApplySvgFirestore');
      btn.disabled = true;
      try {
        if (!fbAuth) throw new Error('Firebase Auth SDK not ready.');
        let user = fbAuth.currentUser;
        if (!user) {
          setStatus('svgUpgradeStatus', '🔐 Opening Google Sign-In to authorize Firestore update…');
          const provider = new window.firebase.auth.GoogleAuthProvider();
          const cred = await fbAuth.signInWithPopup(provider);
          user = cred.user;
        }
        const idToken = await user.getIdToken(true);
        const qId = state.activeFirestoreQId || state.currentJob?.firestoreQuestionId || '';
        const qObj = (state.firestoreBank?.questions || []).find(q => q.id === qId);
        setStatus('svgUpgradeStatus', '☁️ Uploading .svg to Cloudinary & updating Firestore (original URL auto-backed up)…');
        const r = await fetch('/api/iqworks/apply-svg-firestore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            svg,
            questionId: qId,
            oldImageUrl: qObj?.imageUrl || '',
            idToken,
          }),
        });
        const d = await r.json();
        if (!d.ok) throw new Error(d.error || 'Firestore update failed');
        await refreshState({ keepJob: true });
        if (d.localImage?.name) {
          selectImage(d.localImage.name);
          if (state.currentJob) {
            state.currentJob.sourceImage = d.localImage.name;
            await persistCurrentJobToDisk({ silent: true });
          }
        }
        setStatus('svgUpgradeStatus', `🎉 Upgraded in Firestore (${d.setId})! Master SVG saved on Cloudinary & all app users now see the crisp HD figure.`, 'ok');
      } catch (err) {
        setStatus('svgUpgradeStatus', `❌ ${err.message}`, 'err');
      } finally {
        btn.disabled = false;
      }
    });

    // Pending HD SVG Batch Upgrades (1-click apply entire set to Firestore)
    async function loadPendingSvgBatches() {
      const wrap = $('pendingSvgBatchWrap');
      if (!wrap) return;
      try {
        const r = await fetch('/api/iqworks/pending-svg-upgrades');
        const d = await r.json();
        const batches = (d.batches || []).filter(b => !b.applied);
        if (!batches.length) {
          wrap.style.display = 'none';
          wrap.innerHTML = '';
          return;
        }
        wrap.style.display = 'flex';
        wrap.innerHTML = batches.map(b => `
          <div style="font-size:12px; font-weight:700; color:#86efac;">
            ✨ HD SVG Set Ready: ${b.setName || b.setId} (${b.count || b.items?.length || 0} Qs)
          </div>
          <div style="font-size:11px; color:#bbf7d0;">
            Crisp semantic SVGs already uploaded to Cloudinary. Original URLs auto-backup before update.
          </div>
          <button type="button" class="ok sm" data-apply-svg-batch="${b.setId}">
            🚀 Apply All ${b.count || b.items?.length || 0} to Firestore
          </button>
        `).join('');
        wrap.querySelectorAll('[data-apply-svg-batch]').forEach(btn => {
          btn.addEventListener('click', async () => {
            const setId = btn.getAttribute('data-apply-svg-batch');
            btn.disabled = true;
            try {
              if (!fbAuth) throw new Error('Firebase Auth SDK not ready.');
              let user = fbAuth.currentUser;
              if (!user) {
                setStatus('fsStatus', '🔐 Opening Google Sign-In to authorize Firestore batch upgrade…');
                const provider = new window.firebase.auth.GoogleAuthProvider();
                const cred = await fbAuth.signInWithPopup(provider);
                user = cred.user;
              }
              const idToken = await user.getIdToken(true);
              setStatus('fsStatus', `🚀 Applying HD SVG batch (${setId}) to Firestore…`);
              const res = await fetch('/api/iqworks/apply-svg-batch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ setId, idToken }),
              });
              const out = await res.json();
              if (!out.ok) throw new Error(out.error || 'Batch update failed');
              setStatus('fsStatus', `🎉 Upgraded ${out.replacedCount}/${out.total} questions in ${out.setName} (${out.setId})! Backed up originals safely.`, 'ok');
              await refreshState({ keepJob: true });
              await loadPendingSvgBatches();
            } catch (err) {
              setStatus('fsStatus', `❌ ${err.message}`, 'err');
              btn.disabled = false;
            }
          });
        });
      } catch {}
    }
    loadPendingSvgBatches();

    // JSON editor
    $('btnApplyJson').addEventListener('click', () => {
      try {
        const parsed = JSON.parse($('jobJsonEditor').value);
        setActiveJob(parsed, { updateEditor: false, syncForm: true, autoSave: true });
      } catch (err) {
        state.validation = { ok: false, error: `Invalid JSON: ${err.message}` };
        renderValidationUi();
      }
    });
    $('btnCopyJson').addEventListener('click', async () => {
      await navigator.clipboard.writeText($('jobJsonEditor').value);
      setStatus('aiStatus', '📋 Copied Job JSON.', 'ok');
    });

    // Auto-save form edits
    const syncFieldToJob = () => {
      if (!state.currentJob) return;
      state.currentJob.type = $('iqType').value;
      state.currentJob.brand = $('iqBrand').value.trim() || 'LOKSEWA AUTOMATIC';
      state.currentJob.hook = $('iqHook').value.trim() || 'CAN YOU SOLVE THIS IQ PROBLEM?';
      state.currentJob.question = $('iqQuestion').value.trim() || 'How many triangles?';
      state.currentJob.think_seconds = Number($('iqThinkSec').value) || 15;
      const opts = [$('optA').value, $('optB').value, $('optC').value, $('optD').value].map(s => s.trim());
      if (opts.some(Boolean)) {
        state.currentJob.options = opts;
        const ans = $('iqAnswer').value.trim();
        const idx = opts.findIndex(o => o === ans);
        if (idx >= 0) state.currentJob.answer_index = idx;
      }
      setActiveJob(state.currentJob, { updateEditor: true, syncForm: false, autoSave: true });
    };
    ['iqBrand', 'iqHook', 'iqQuestion', 'iqThinkSec', 'iqAnswer', 'optA', 'optB', 'optC', 'optD'].forEach(id => {
      $(id).addEventListener('change', syncFieldToJob);
    });

    $('btnSaveJob').addEventListener('click', () => persistCurrentJobToDisk({ silent: false }));
    $('btnPreviewTts')?.addEventListener('click', generateTtsPreview);
    $('btnPlaySyncedTts')?.addEventListener('click', playSyncedTtsSequence);

    // Stepper
    $('btnPrevTri').addEventListener('click', () => {
      stopAutoPlay();
      const n = state.validation?.items?.length || 0;
      if (!n) return;
      state.previewIndex = state.previewIndex <= 0 ? n - 1 : state.previewIndex - 1;
      drawFigureCanvas();
    });
    $('btnNextTri').addEventListener('click', () => {
      stopAutoPlay();
      const n = state.validation?.items?.length || 0;
      if (!n) return;
      state.previewIndex = (state.previewIndex + 1) % n;
      drawFigureCanvas();
    });
    $('btnResetTri').addEventListener('click', () => {
      stopAutoPlay();
      state.previewIndex = -1;
      drawFigureCanvas();
    });
    $('btnPlayTris').addEventListener('click', () => {
      const n = state.validation?.items?.length || 0;
      if (!n) return;
      if (state.playTimer) { stopAutoPlay(); return; }
      $('btnPlayTris').textContent = '⏸ Pause';
      state.previewIndex = 0;
      drawFigureCanvas();
      state.playTimer = setInterval(() => {
        if (state.previewIndex + 1 >= n) { stopAutoPlay(); return; }
        state.previewIndex++;
        drawFigureCanvas();
      }, 900);
    });

    // Render & social
    $('btnRenderServer').addEventListener('click', renderOnServer);
    $('btnPubServerFb').addEventListener('click', () => publishServerLast({ fb: true }));
    $('btnPubServerYt').addEventListener('click', () => publishServerLast({ yt: true }));
    $('btnLocalTikTok').addEventListener('click', () => postLocalSocial('tiktok'));
    $('btnLocalFb').addEventListener('click', () => postLocalSocial('facebook'));
    $('btnLocalTg').addEventListener('click', () => postLocalSocial('telegram'));
    $('btnCopyCaption').addEventListener('click', async () => {
      await navigator.clipboard.writeText($('socialCaption').value);
      setStatus('socialStatus', '📋 Copied caption.', 'ok');
    });
  }

  loadLocalSettings();
  initFirebaseAuth();
  bindEvents();
  refreshState();

  if (new URLSearchParams(location.search).get('autoGoogleSync') === '1') {
    history.replaceState({}, '', location.pathname);
    switchSidebarTab('firestore');
    setTimeout(() => syncFirestoreWithGoogle(), 500);
  }
})();
