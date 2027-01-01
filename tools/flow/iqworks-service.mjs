import fs from 'node:fs';
import path from 'node:path';
import { createSign, randomUUID } from 'node:crypto';
import { callGeminiInBrowser } from './gemini-browser.mjs';
import { callClaudeInBrowser } from './claude-browser.mjs';
import { discoverGeminiApiKeys, GEMINI_MODELS } from './loksewa-fb-pdf-service.mjs';
import { resolveLoksewaEndpoint } from './loksewa-service.mjs';
import { GEMINI_TTS_URL, parseSampleRate, pcmToWav } from './explainer-service.mjs';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com';
const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export const VALID_IQ_ENGINES = ['gemini-api', 'gemini-browser', 'claude-browser'];
export const DEFAULT_HF_SPACE_URL = 'https://huggingface.co/spaces/mukeshpokharel/explanation-demo';

export const REFERENCE_TRIANGLE_JOB = {
  id: 'tri-ref-001',
  type: 'triangle_count',
  brand: 'LOKSEWA AUTOMATIC',
  hook: 'CAN YOU SOLVE THIS IQ PROBLEM?',
  question: 'How many triangles?',
  options: ['12', '14', '10', '8'],
  answer_index: 1,
  think_seconds: 15,
  figure: {
    points: {
      A: [200, 430],
      B: [383, 430],
      M: [565, 430],
      C: [743, 430],
      D: [880, 430],
      P: [383, 167],
      Q: [565, 167],
      R: [745, 167],
      X: [504, 255],
      Y: [624, 343],
    },
    lines: [
      ['A', 'B', 'M', 'C', 'D'],
      ['P', 'Q', 'R'],
      ['A', 'P'],
      ['R', 'D'],
      ['P', 'B'],
      ['R', 'C'],
      ['P', 'X', 'Y', 'C'],
      ['B', 'X', 'Q'],
      ['M', 'Y', 'R'],
    ],
  },
};

export function iqworksRoot(root) {
  return path.join(root, 'projects', 'iqworks');
}

export function iqworksImagesDir(root) {
  return path.join(iqworksRoot(root), 'images');
}

export function iqworksJobsDir(root) {
  return path.join(iqworksRoot(root), 'jobs');
}

export function iqworksVideosDir(root) {
  return path.join(iqworksRoot(root), 'videos');
}

export function iqworksAudioDir(root, jobId) {
  return path.join(iqworksRoot(root), 'audio', sanitizeId(jobId || 'iq-job'));
}

export function sanitizeId(raw, fallback = 'iq-job') {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || fallback;
}

export function sanitizeFileName(raw) {
  const base = path.basename(String(raw || '').trim());
  if (!base || !/^[a-zA-Z0-9._-]+$/.test(base)) {
    throw new Error('Invalid filename.');
  }
  return base;
}

// =============================================================================
// Mathematical Triangle & Region Validator (mirrors iq_reel_generator.py)
// =============================================================================

function cross(o, a, b) {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function pointInTriangle(pt, a, b, c, eps = 1e-6) {
  const c1 = cross(a, b, pt);
  const c2 = cross(b, c, pt);
  const c3 = cross(c, a, pt);
  const hasNeg = c1 < -eps || c2 < -eps || c3 < -eps;
  const hasPos = c1 > eps || c2 > eps || c3 > eps;
  return !(hasNeg && hasPos);
}

function polygonAreaSigned(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    s += x1 * y2 - x2 * y1;
  }
  return 0.5 * s;
}

function polygonCentroid(poly) {
  const n = poly.length;
  if (!n) return [0, 0];
  const a = polygonAreaSigned(poly);
  if (Math.abs(a) < 1e-9) {
    return [
      poly.reduce((s, p) => s + p[0], 0) / n,
      poly.reduce((s, p) => s + p[1], 0) / n,
    ];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % n];
    const f = x1 * y2 - x2 * y1;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

function segmentIntersection(p1, p2, p3, p4, eps = 1e-6) {
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  const [x3, y3] = p3;
  const [x4, y4] = p4;
  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < eps) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;
  if (t > eps && t < 1 - eps && u > eps && u < 1 - eps) {
    return [x1 + t * (x2 - x1), y1 + t * (y2 - y1), t, u];
  }
  return null;
}

function computeBoundedFaces(points, lines) {
  const pts = {};
  for (const [k, v] of Object.entries(points)) {
    pts[k] = [Number(v[0]), Number(v[1])];
  }
  const vals = Object.values(pts);
  const xs = vals.map(p => p[0]);
  const ys = vals.map(p => p[1]);
  const diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
  const snapTol = diag * 0.008;

  const rawEdges = [];
  const seenE = new Set();
  for (const line of lines) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      if (a === b || !pts[a] || !pts[b]) continue;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (!seenE.has(key)) {
        seenE.add(key);
        rawEdges.push([a, b]);
      }
    }
  }

  const splits = rawEdges.map(() => []);
  let autoIdx = 0;
  const findOrAddPt = (ix, iy) => {
    for (const [name, [px, py]] of Object.entries(pts)) {
      if (Math.hypot(px - ix, py - iy) <= snapTol) return name;
    }
    const name = `_X${autoIdx++}`;
    pts[name] = [ix, iy];
    return name;
  };

  for (let i = 0; i < rawEdges.length; i++) {
    const [a, b] = rawEdges[i];
    for (let j = i + 1; j < rawEdges.length; j++) {
      const [c, d] = rawEdges[j];
      if (new Set([a, b, c, d]).size < 4) continue;
      const hit = segmentIntersection(pts[a], pts[b], pts[c], pts[d]);
      if (hit) {
        const [ix, iy, t, u] = hit;
        const vid = findOrAddPt(ix, iy);
        if (vid !== a && vid !== b) splits[i].push([t, vid]);
        if (vid !== c && vid !== d) splits[j].push([u, vid]);
      }
    }
  }

  const edges = new Set();
  for (let i = 0; i < rawEdges.length; i++) {
    const [a, b] = rawEdges[i];
    const mid = splits[i].sort((x, y) => x[0] - y[0]).map(x => x[1]);
    const chain = [a, ...mid, b];
    for (let k = 0; k < chain.length - 1; k++) {
      const u = chain[k];
      const v = chain[k + 1];
      if (u !== v) edges.add(u < v ? `${u}|${v}` : `${v}|${u}`);
    }
  }

  const adj = {};
  for (const key of edges) {
    const [u, v] = key.split('|');
    (adj[u] ||= []).push(v);
    (adj[v] ||= []).push(u);
  }
  for (const [u, nbrs] of Object.entries(adj)) {
    const [ux, uy] = pts[u];
    nbrs.sort((v1, v2) => Math.atan2(pts[v1][1] - uy, pts[v1][0] - ux) - Math.atan2(pts[v2][1] - uy, pts[v2][0] - ux));
  }

  const visitedHe = new Set();
  const faces = [];
  const maxSteps = edges.size * 2 + 5;
  for (const [u, nbrs] of Object.entries(adj)) {
    for (const v of nbrs) {
      const startKey = `${u}->${v}`;
      if (visitedHe.has(startKey)) continue;
      const cycle = [];
      let cu = u;
      let cv = v;
      let steps = 0;
      while (!visitedHe.has(`${cu}->${cv}`) && steps < maxSteps) {
        visitedHe.add(`${cu}->${cv}`);
        cycle.push(cu);
        const vNbrs = adj[cv];
        const idx = vNbrs.indexOf(cu);
        const nxt = vNbrs[(idx - 1 + vNbrs.length) % vNbrs.length];
        cu = cv;
        cv = nxt;
        steps++;
      }
      if (cycle.length >= 3 && cu === u && cv === v) {
        const poly = cycle.map(k => pts[k]);
        if (polygonAreaSigned(poly) > 1e-3) faces.push(poly);
      }
    }
  }
  return faces;
}

function parseIntOption(opt) {
  if (typeof opt === 'number' && Number.isFinite(opt)) return Math.round(opt);
  const m = String(opt ?? '').match(/-?\d+/);
  return m ? Number(m[0]) : null;
}

function normalizeCircles(fig, points) {
  const raw = Array.isArray(fig?.circles) ? fig.circles : [];
  const out = [];
  for (const item of raw) {
    let cx = null;
    let cy = null;
    let r = null;
    if (Array.isArray(item) && item.length >= 3) {
      cx = Number(item[0]);
      cy = Number(item[1]);
      r = Number(item[2]);
    } else if (item && typeof item === 'object') {
      if (typeof item.center === 'string' && points[item.center.trim()]) {
        [cx, cy] = points[item.center.trim()];
      } else if (Array.isArray(item.center) && item.center.length >= 2) {
        cx = Number(item.center[0]);
        cy = Number(item.center[1]);
      } else if (item.cx !== undefined && item.cy !== undefined) {
        cx = Number(item.cx);
        cy = Number(item.cy);
      }
      const rawR = item.radius !== undefined ? item.radius : item.r;
      if (rawR !== undefined) {
        r = Number(rawR);
      } else if (Number.isFinite(cx) && Number.isFinite(cy) && typeof item.through === 'string' && points[item.through.trim()]) {
        const [tx, ty] = points[item.through.trim()];
        r = Math.hypot(tx - cx, ty - cy);
      }
    }
    if (Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(r) && r > 0.5) {
      out.push({ cx: Math.round(cx * 100) / 100, cy: Math.round(cy * 100) / 100, r: Math.round(r * 100) / 100 });
    }
  }
  return out;
}

function resolvePointRef(val, points) {
  if (typeof val === 'string' && points[val.trim()]) return points[val.trim()];
  if (Array.isArray(val) && val.length >= 2 && Number.isFinite(Number(val[0])) && Number.isFinite(Number(val[1]))) {
    return [Number(val[0]), Number(val[1])];
  }
  return null;
}

function normalizeShapes(fig, points) {
  const out = [];
  for (const c of normalizeCircles(fig, points)) {
    out.push({ type: 'circle', cx: c.cx, cy: c.cy, r: c.r });
  }
  const raw = Array.isArray(fig?.shapes) ? fig.shapes : [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const st = String(item.type || '').trim().toLowerCase();
    if (st === 'circle') {
      const cPt = resolvePointRef(item.center, points)
        || (item.cx !== undefined && item.cy !== undefined ? [Number(item.cx), Number(item.cy)] : null);
      let r = item.radius !== undefined ? Number(item.radius) : (item.r !== undefined ? Number(item.r) : null);
      if (r === null && cPt && typeof item.through === 'string') {
        const tp = resolvePointRef(item.through, points);
        if (tp) r = Math.hypot(tp[0] - cPt[0], tp[1] - cPt[1]);
      }
      if (cPt && Number.isFinite(cPt[0]) && Number.isFinite(cPt[1]) && Number.isFinite(r) && r > 0.5) {
        out.push({ type: 'circle', cx: Math.round(cPt[0] * 100) / 100, cy: Math.round(cPt[1] * 100) / 100, r: Math.round(r * 100) / 100 });
      }
    } else if (st === 'ellipse') {
      const cPt = resolvePointRef(item.center, points)
        || (item.cx !== undefined && item.cy !== undefined ? [Number(item.cx), Number(item.cy)] : null);
      const rx = Number(item.rx !== undefined ? item.rx : item.radius);
      const ry = Number(item.ry !== undefined ? item.ry : rx);
      if (cPt && Number.isFinite(cPt[0]) && Number.isFinite(cPt[1]) && Number.isFinite(rx) && Number.isFinite(ry) && rx > 0.5 && ry > 0.5) {
        out.push({ type: 'ellipse', cx: Math.round(cPt[0] * 100) / 100, cy: Math.round(cPt[1] * 100) / 100, rx: Math.round(rx * 100) / 100, ry: Math.round(ry * 100) / 100 });
      }
    } else if (st === 'arc') {
      const cPt = resolvePointRef(item.center, points)
        || (item.cx !== undefined && item.cy !== undefined ? [Number(item.cx), Number(item.cy)] : null);
      const rx = Number(item.rx !== undefined ? item.rx : (item.radius !== undefined ? item.radius : item.r));
      const ry = Number(item.ry !== undefined ? item.ry : rx);
      const start = Number(item.start ?? 0);
      const end = Number(item.end ?? 180);
      if (cPt && Number.isFinite(rx) && Number.isFinite(ry) && rx > 0.5 && ry > 0.5 && Number.isFinite(start) && Number.isFinite(end)) {
        out.push({ type: 'arc', cx: Math.round(cPt[0] * 100) / 100, cy: Math.round(cPt[1] * 100) / 100, rx: Math.round(rx * 100) / 100, ry: Math.round(ry * 100) / 100, start, end });
      }
    } else if (['rect', 'rectangle', 'square', 'box'].includes(st)) {
      const x = Number(item.x);
      const y = Number(item.y);
      const w = Number(item.w !== undefined ? item.w : (item.width !== undefined ? item.width : item.size));
      const h = Number(item.h !== undefined ? item.h : (item.height !== undefined ? item.height : (st === 'square' ? w : undefined)));
      const rx = Math.max(0, Number(item.rx !== undefined ? item.rx : (item.radius ?? 0)) || 0);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h) && w > 0.5 && h > 0.5) {
        out.push({ type: 'rect', x, y, w, h, rx });
      }
    } else if (['curve', 'polyline', 'polygon', 'path', 'triangle', 'diamond', 'pentagon', 'hexagon', 'line', 'segment', 'arrow'].includes(st)) {
      let rawPts = Array.isArray(item.points) ? item.points : null;
      if (!rawPts && item.x1 !== undefined && item.y1 !== undefined && item.x2 !== undefined && item.y2 !== undefined) {
        rawPts = [[Number(item.x1), Number(item.y1)], [Number(item.x2), Number(item.y2)]];
      } else if (!rawPts && item.from !== undefined && item.to !== undefined) {
        rawPts = [item.from, item.to];
      } else if (!rawPts && item.start !== undefined && item.end !== undefined) {
        rawPts = [item.start, item.end];
      }
      if (Array.isArray(rawPts)) {
        const ctrl = rawPts.map(p => resolvePointRef(p, points)).filter(Boolean);
        const isClosedShape = ['polygon', 'triangle', 'diamond', 'pentagon', 'hexagon'].includes(st);
        if (ctrl.length >= 2) {
          out.push({
            type: 'curve',
            points: ctrl.map(p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]),
            smooth: item.smooth !== undefined ? Boolean(item.smooth) : st === 'curve',
            closed: item.closed !== undefined ? Boolean(item.closed) : isClosedShape,
          });
        }
      }
    }
  }
  return out;
}

function gcd2(a, b) {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y) { const t = x % y; x = y; y = t; }
  return x;
}

function gcdList(nums) {
  return nums.reduce((acc, v) => gcd2(acc, v), nums[0] || 0);
}

/** Safe recursive-descent arithmetic evaluator (no eval/Function). Supports +, -, *, /, ^, (), a..f */
function safeEvalRuleJs(expr, cells) {
  const s = String(expr || '').replace(/×/g, '*').replace(/÷/g, '/').replace(/\s+/g, '');
  if (!s || s.length > 120) throw new Error(`Invalid rule expression: "${expr}"`);
  let pos = 0;
  const peek = () => s[pos] || '';
  const parseExpr = () => {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = s[pos++];
      const r = parseTerm();
      val = op === '+' ? val + r : val - r;
    }
    return val;
  };
  const parseTerm = () => {
    let val = parsePow();
    while (peek() === '*' || peek() === '/') {
      const op = s[pos++];
      const r = parsePow();
      if (op === '/' && Math.abs(r) < 1e-12) throw new Error('Division by zero in rule.');
      val = op === '*' ? val * r : val / r;
    }
    return val;
  };
  const parsePow = () => {
    let val = parseUnary();
    if (peek() === '^' || (peek() === '*' && s[pos + 1] === '*')) {
      pos += peek() === '^' ? 1 : 2;
      const exp = parseUnary();
      if (Math.abs(exp) > 10) throw new Error('Exponent too large.');
      val = Math.pow(val, exp);
    }
    return val;
  };
  const parseUnary = () => {
    if (peek() === '+') { pos++; return parseUnary(); }
    if (peek() === '-') { pos++; return -parseUnary(); }
    return parsePrimary();
  };
  const parsePrimary = () => {
    if (peek() === '(') {
      pos++;
      const v = parseExpr();
      if (peek() !== ')') throw new Error('Unclosed parenthesis in rule.');
      pos++;
      return v;
    }
    const numMatch = s.slice(pos).match(/^\d+(?:\.\d+)?/);
    if (numMatch) {
      pos += numMatch[0].length;
      return Number(numMatch[0]);
    }
    const ch = peek();
    if (ch >= 'a' && ch <= 'h') {
      pos++;
      const idx = ch.charCodeAt(0) - 97;
      if (idx < cells.length) return Number(cells[idx]);
      throw new Error(`Unknown variable "${ch}" for ${cells.length}-cell row.`);
    }
    throw new Error(`Unexpected token "${ch}" at position ${pos} in rule "${expr}".`);
  };
  const out = parseExpr();
  if (pos !== s.length || !Number.isFinite(out)) throw new Error(`Invalid rule expression: "${expr}"`);
  return out;
}

function fmtNumJs(v) {
  return Math.abs(v - Math.round(v)) < 1e-6 ? String(Math.round(v)) : Number(v.toFixed(2)).toString();
}

export function validateIqJob(job) {
  if (!job || typeof job !== 'object') {
    return { ok: false, error: 'Job must be a JSON object.' };
  }
  const type = String(job.type || 'triangle_count').trim().toLowerCase();
  const options = Array.isArray(job.options) ? job.options.map(String) : [];
  const answerIndex = Number.isInteger(job.answer_index) ? job.answer_index : -1;
  const answerLetter = answerIndex >= 0 && answerIndex < OPTION_LETTERS.length ? OPTION_LETTERS[answerIndex] : '?';
  const answerValue = answerIndex >= 0 && answerIndex < options.length ? options[answerIndex] : '';

  if (type === 'number_rows') {
    if (options.length < 2 || answerIndex < 0 || answerIndex >= options.length) {
      return { ok: false, error: 'Valid options and answer_index are required.' };
    }
    const expectedNum = parseIntOption(answerValue);
    const expr = String(job.rule?.expression || job.expression || '').trim();
    const ruleText = String(job.rule?.text || job.rule_text || expr).trim();
    if (!expr) return { ok: false, error: 'number_rows requires rule.expression (e.g. "(a+b+c)/2").' };
    if (!Array.isArray(job.rows) || job.rows.length < 2) {
      return { ok: false, error: 'number_rows requires "rows" array with at least 2 rows.' };
    }
    const rows = [];
    let missRow = -1;
    try {
      for (let i = 0; i < job.rows.length; i++) {
        const r = job.rows[i];
        const cells = Array.isArray(r?.cells) ? r.cells.map(Number) : [];
        if (cells.length < 2 || cells.some(n => !Number.isFinite(n))) {
          return { ok: false, error: `rows[${i}].cells must be an array of numbers.` };
        }
        const computed = safeEvalRuleJs(expr, cells);
        const isMiss = r.result === null || r.result === undefined || String(r.result).trim() === '' || String(r.result).trim() === '?';
        if (isMiss) {
          missRow = i;
          if (expectedNum !== null && Math.abs(computed - expectedNum) > 1e-4) {
            return { ok: false, error: `Rule "${expr}" on missing row ${i + 1} gives ${fmtNumJs(computed)}, but marked answer ${answerLetter} is ${expectedNum}.` };
          }
          rows.push({ cells, result: null, computed, is_missing: true });
        } else {
          const given = Number(r.result);
          if (Math.abs(computed - given) > 1e-4) {
            return { ok: false, error: `Rule "${expr}" failed on row ${i + 1}: computed ${fmtNumJs(computed)} != given ${fmtNumJs(given)}.` };
          }
          rows.push({ cells, result: given, computed, is_missing: false });
        }
      }
    } catch (err) {
      return { ok: false, error: err.message };
    }
    if (missRow < 0) missRow = rows.length - 1;
    return {
      ok: true,
      type: 'number_rows',
      computed_count: rows.length,
      expected_count: rows.length,
      answer_letter: answerLetter,
      answer_value: answerValue,
      rows,
      missing_row_index: missRow,
      rule: { expression: expr, text: ruleText },
      groups: rows.map((_, i) => ({ parts: i + 1, label: `Row ${i + 1}`, count: 1 })),
      items: rows,
    };
  }

  if (type === 'factor_tree') {
    if (options.length < 2 || answerIndex < 0 || answerIndex >= options.length) {
      return { ok: false, error: 'Valid options and answer_index are required.' };
    }
    const expectedNum = parseIntOption(answerValue);
    if (!Array.isArray(job.groups) || job.groups.length < 2) {
      return { ok: false, error: 'factor_tree requires "groups" array with at least 2 groups.' };
    }
    const treeGroups = [];
    let missG = -1;
    for (let i = 0; i < job.groups.length; i++) {
      const g = job.groups[i];
      const top = Array.isArray(g?.top) ? g.top.map(n => Math.round(Number(n))) : [];
      if (top.length < 2 || top.some(n => !Number.isFinite(n))) {
        return { ok: false, error: `groups[${i}].top must be an array of integers.` };
      }
      const hcf = gcdList(top);
      const isMiss = g.result === null || g.result === undefined || String(g.result).trim() === '' || String(g.result).trim() === '?';
      if (isMiss) {
        missG = i;
        if (expectedNum !== null && hcf !== expectedNum) {
          return { ok: false, error: `HCF of [${top.join(', ')}] is ${hcf}, but marked answer ${answerLetter} is ${expectedNum}.` };
        }
        treeGroups.push({ top, result: null, hcf, is_missing: true });
      } else {
        const given = Math.round(Number(g.result));
        if (hcf !== given) {
          return { ok: false, error: `HCF mismatch on group ${i + 1}: gcd(${top.join(', ')}) = ${hcf} != given ${given}.` };
        }
        treeGroups.push({ top, result: given, hcf, is_missing: false });
      }
    }
    if (missG < 0) missG = treeGroups.length - 1;
    return {
      ok: true,
      type: 'factor_tree',
      computed_count: treeGroups.length,
      expected_count: treeGroups.length,
      answer_letter: answerLetter,
      answer_value: answerValue,
      tree_groups: treeGroups,
      missing_group_index: missG,
      rule: { name: 'hcf', text: 'highest common factor (HCF)' },
      groups: treeGroups.map((_, i) => ({ parts: i + 1, label: `Group ${i + 1}`, count: 1 })),
      items: treeGroups,
    };
  }

  if (type === 'pattern_grid') {
    if (options.length < 2 || answerIndex < 0 || answerIndex >= options.length) {
      return { ok: false, error: 'Valid options and answer_index are required.' };
    }
    if (!Array.isArray(job.grid) || job.grid.length !== 4 || job.grid.some(r => !Array.isArray(r) || r.length !== 4)) {
      return { ok: false, error: 'pattern_grid requires a 4x4 "grid" array of symbols.' };
    }
    return {
      ok: true,
      type: 'pattern_grid',
      computed_count: 2,
      expected_count: 2,
      answer_letter: answerLetter,
      answer_value: answerValue,
      grid: job.grid,
      rule: job.rule || { mirror: 'vertical', invert_colors: false },
      choices: Array.isArray(job.choices) ? job.choices : [],
      groups: [
        { parts: 1, label: 'Example Half', count: 1 },
        { parts: 2, label: 'Missing Piece', count: 1 },
      ],
      items: [
        { step: 'example', label: 'Example Half' },
        { step: 'missing', label: 'Missing Piece' },
      ],
    };
  }

  if (type === 'series') {
    if (options.length < 2 || answerIndex < 0 || answerIndex >= options.length) {
      return { ok: false, error: 'Valid options and answer_index are required.' };
    }
    const seq = Array.isArray(job.sequence) && job.sequence.length >= 3
      ? job.sequence.map(x => String(x).trim()).filter(Boolean)
      : String(job.question || '').split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
    if (seq.length < 3) return { ok: false, error: 'Series requires "sequence" array with at least 3 items.' };
    const missIdx = Number.isInteger(job.missing_index) && job.missing_index >= 0 && job.missing_index < seq.length
      ? job.missing_index
      : Math.max(0, seq.findIndex(s => s.includes('?') || s === '_'));
    const steps = Array.isArray(job.steps) && job.steps.length
      ? job.steps.map((st, i) => typeof st === 'string'
          ? { from_idx: i, to_idx: i + 1, label: st }
          : { from_idx: Number(st.from_idx ?? i), to_idx: Number(st.to_idx ?? i + 1), label: String(st.label || st.op || `Step ${i + 1}`) })
      : seq.slice(0, -1).map((_, i) => ({ from_idx: i, to_idx: i + 1, label: `Step ${i + 1}` }));
    return {
      ok: true,
      type: 'series',
      computed_count: steps.length,
      expected_count: steps.length,
      answer_letter: answerLetter,
      answer_value: answerValue,
      sequence: seq,
      missing_index: missIdx < 0 ? seq.length - 1 : missIdx,
      steps,
      rule: String(job.rule || 'Follow the step pattern between consecutive terms'),
      groups: steps.map((s, i) => ({ parts: i + 1, label: s.label, count: 1 })),
      items: steps,
    };
  }

  if (type === 'matrix') {
    if (options.length < 2 || answerIndex < 0 || answerIndex >= options.length) {
      return { ok: false, error: 'Valid options and answer_index are required.' };
    }
    const grid = Array.isArray(job.grid) ? job.grid.map(r => (Array.isArray(r) ? r.map(c => String(c).trim()) : [])).filter(r => r.length) : [];
    const fig = job.figure && typeof job.figure === 'object' ? job.figure : null;
    const rawPts = fig?.points && typeof fig.points === 'object' ? fig.points : {};
    const figPts = {};
    for (const [k, v] of Object.entries(rawPts)) {
      if (Array.isArray(v) && v.length >= 2) figPts[k] = [Number(v[0]), Number(v[1])];
    }
    const figShapes = fig ? normalizeShapes(fig, figPts) : [];
    const figLabels = Array.isArray(fig?.labels)
      ? fig.labels
          .filter(l => l && l.text !== undefined && Number.isFinite(Number(l.x)) && Number.isFinite(Number(l.y)))
          .map(l => ({
            text: String(l.text).trim(),
            x: Number(l.x),
            y: Number(l.y),
            group: Number.isInteger(l.group) ? l.group : 0,
            is_missing: Boolean(l.is_missing || String(l.text).trim() === '?'),
          }))
      : [];
    // Auto-assign label groups by nearest shape centroid if AI omitted "group" on multi-shape diagrams
    if (figShapes.length >= 2 && figLabels.length > 0 && figLabels.every(l => l.group === 0)) {
      const shapeCenters = figShapes.map(s => {
        if (s.type === 'circle' || s.type === 'ellipse' || s.type === 'arc') return [s.cx, s.cy];
        if (s.type === 'rect') return [s.x + s.w / 2, s.y + s.h / 2];
        if (s.type === 'curve' && Array.isArray(s.points) && s.points.length) {
          const sx = s.points.reduce((a, p) => a + p[0], 0) / s.points.length;
          const sy = s.points.reduce((a, p) => a + p[1], 0) / s.points.length;
          return [sx, sy];
        }
        return [0, 0];
      });
      if (shapeCenters.length <= 6) {
        for (const l of figLabels) {
          let bestIdx = 0;
          let bestDist = Infinity;
          for (let si = 0; si < shapeCenters.length; si++) {
            const d = Math.hypot(l.x - shapeCenters[si][0], l.y - shapeCenters[si][1]);
            if (d < bestDist) { bestDist = d; bestIdx = si; }
          }
          l.group = bestIdx;
        }
      }
    }
    const hasCustomFigure = figShapes.length > 0 && figLabels.length > 0;

    if (!hasCustomFigure && (grid.length < 2 || !grid[0].length)) {
      return { ok: false, error: 'Matrix requires either "figure" (shapes + labels) or "grid" (e.g. 3x3 2D array).' };
    }
    let missing = Array.isArray(job.missing) && job.missing.length === 2 ? job.missing.map(Number) : (grid.length ? [grid.length - 1, grid[grid.length - 1].length - 1] : [0, 0]);
    const rules = (Array.isArray(job.row_rules) && job.row_rules.length ? job.row_rules : (Array.isArray(job.steps) ? job.steps : []))
      .map((r, i) => typeof r === 'string' ? { title: `Row ${i + 1}`, detail: r } : { title: String(r.title || `Row ${i + 1}`), detail: String(r.detail || r.rule || '') });
    const minRules = hasCustomFigure ? Math.max(1, ...figLabels.map(l => l.group + 1)) : grid.length;
    while (rules.length < minRules) rules.push({ title: `Pattern ${rules.length + 1}`, detail: 'Apply the same pattern' });
    return {
      ok: true,
      type: 'matrix',
      computed_count: rules.length,
      expected_count: rules.length,
      answer_letter: answerLetter,
      answer_value: answerValue,
      grid,
      missing,
      ...(hasCustomFigure ? { figure: { shapes: figShapes, labels: figLabels } } : {}),
      rules,
      groups: rules.map((r, i) => ({ parts: i + 1, label: r.title, count: 1 })),
      items: rules,
    };
  }

  if (type === 'mirror_water' || type === 'step_explainer') {
    if (options.length < 2 || answerIndex < 0 || answerIndex >= options.length) {
      return { ok: false, error: 'Valid options and answer_index are required.' };
    }
    const steps = (Array.isArray(job.steps) && job.steps.length ? job.steps : [
      { title: 'Step 1', detail: 'Observe the key pattern in the question' },
      { title: 'Match Answer', detail: `Option ${answerLetter} (${answerValue}) matches the rule` },
    ]).map((s, i) => typeof s === 'string'
      ? { title: `Step ${i + 1}`, detail: s }
      : {
          title: String(s.title || s.heading || `Step ${i + 1}`),
          detail: String(s.detail || s.description || s.explanation || s.text || s.content || s.reason || s.rule || s.body || ''),
        });
    return {
      ok: true,
      type,
      subtype: String(job.subtype || 'mirror').toLowerCase(),
      category: String(job.category || 'IQ Reasoning'),
      computed_count: steps.length,
      expected_count: steps.length,
      answer_letter: answerLetter,
      answer_value: answerValue,
      steps,
      groups: steps.map((s, i) => ({ parts: i + 1, label: s.title, count: 1 })),
      items: steps,
    };
  }

  if (type !== 'triangle_count') {
    return { ok: false, error: `Unsupported IQ type "${type}". Supported: triangle_count, series, matrix, mirror_water, step_explainer.` };
  }
  const fig = job.figure;
  if (!fig || typeof fig !== 'object' || !fig.points || !Array.isArray(fig.lines)) {
    return { ok: false, error: 'figure.points (object) and figure.lines (array) are required.' };
  }

  const points = {};
  for (const [k, v] of Object.entries(fig.points)) {
    const name = String(k).trim();
    if (!name || !Array.isArray(v) || v.length < 2 || !Number.isFinite(Number(v[0])) || !Number.isFinite(Number(v[1]))) {
      return { ok: false, error: `Invalid coordinate for point "${k}".` };
    }
    points[name] = [Number(v[0]), Number(v[1])];
  }
  const ptNames = Object.keys(points);
  if (ptNames.length < 3) {
    return { ok: false, error: 'At least 3 points are required in figure.points.' };
  }

  const lines = [];
  for (let idx = 0; idx < fig.lines.length; idx++) {
    let rawLn = fig.lines[idx];
    if (typeof rawLn === 'string') rawLn = rawLn.trim().split('');
    if (!Array.isArray(rawLn) || rawLn.length < 2) {
      return { ok: false, error: `figure.lines[${idx}] must have at least 2 points.` };
    }
    const clean = [];
    for (const p of rawLn) {
      const pn = String(p).trim();
      if (!points[pn]) return { ok: false, error: `figure.lines[${idx}] references unknown point "${pn}".` };
      if (!clean.length || clean[clean.length - 1] !== pn) clean.push(pn);
    }
    if (clean.length >= 2) lines.push(clean);
  }
  if (lines.length < 3) {
    return { ok: false, error: 'At least 3 lines are required in figure.lines.' };
  }

  const pairLines = new Map();
  lines.forEach((ln, li) => {
    for (let i = 0; i < ln.length; i++) {
      for (let j = i + 1; j < ln.length; j++) {
        const a = ln[i];
        const b = ln[j];
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (!pairLines.has(key)) pairLines.set(key, new Set());
        pairLines.get(key).add(li);
      }
    }
  });

  const xs = ptNames.map(k => points[k][0]);
  const ys = ptNames.map(k => points[k][1]);
  const minArea = Math.max(1e-3, (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) * 1e-4);

  const triangles = [];
  for (let i = 0; i < ptNames.length; i++) {
    for (let j = i + 1; j < ptNames.length; j++) {
      for (let k = j + 1; k < ptNames.length; k++) {
        const a = ptNames[i];
        const b = ptNames[j];
        const c = ptNames[k];
        const sAB = pairLines.get(a < b ? `${a}|${b}` : `${b}|${a}`);
        const sBC = pairLines.get(b < c ? `${b}|${c}` : `${c}|${b}`);
        const sAC = pairLines.get(a < c ? `${a}|${c}` : `${c}|${a}`);
        if (!sAB || !sBC || !sAC) continue;
        let collinear = false;
        for (const li of sAB) {
          if (sBC.has(li) && sAC.has(li)) {
            collinear = true;
            break;
          }
        }
        if (collinear) continue;
        const area = Math.abs(cross(points[a], points[b], points[c])) * 0.5;
        if (area <= minArea) continue;
        triangles.push([a, b, c]);
      }
    }
  }

  const faces = computeBoundedFaces(points, lines);
  const faceCentroids = faces.map(polygonCentroid);

  const triEntries = triangles.map(([a, b, c]) => {
    const pa = points[a];
    const pb = points[b];
    const pc = points[c];
    let parts = 0;
    for (const fc of faceCentroids) {
      if (pointInTriangle(fc, pa, pb, pc)) parts++;
    }
    if (parts === 0) parts = 1;
    const cx = (pa[0] + pb[0] + pc[0]) / 3;
    const cy = (pa[1] + pb[1] + pc[1]) / 3;
    return {
      vertices: [a, b, c],
      parts,
      centroid: [Math.round(cx * 100) / 100, Math.round(cy * 100) / 100],
    };
  });

  const groupsMap = new Map();
  for (const e of triEntries) {
    if (!groupsMap.has(e.parts)) groupsMap.set(e.parts, []);
    groupsMap.get(e.parts).push(e);
  }

  const groups = [];
  const items = [];
  for (const partNum of [...groupsMap.keys()].sort((a, b) => a - b)) {
    const grp = groupsMap.get(partNum).sort((u, v) => {
      const dx = Math.round(u.centroid[0] * 10) - Math.round(v.centroid[0] * 10);
      if (dx !== 0) return dx;
      return Math.round(u.centroid[1] * 10) - Math.round(v.centroid[1] * 10);
    });
    const label = partNum === 1 ? '1 part' : `${partNum} parts`;
    groups.push({ parts: partNum, label, count: grp.length, triangles: grp.map(t => t.vertices) });
    for (const t of grp) {
      items.push({ group: label, parts: partNum, vertices: t.vertices, centroid: t.centroid });
    }
  }

  const expectedCount = answerIndex >= 0 && answerIndex < options.length ? parseIntOption(options[answerIndex]) : null;
  const computedCount = triangles.length;
  const segments = lines.map(ln => [ln[0], ln[ln.length - 1]]);
  const circles = normalizeCircles(fig, points);
  const shapes = normalizeShapes(fig, points);

  let ok = true;
  let error = '';
  if (computedCount === 0) {
    ok = false;
    error = 'No valid triangles computed from figure.points and figure.lines.';
  } else if (expectedCount === null) {
    ok = false;
    error = 'Valid numeric options and answer_index are required.';
  } else if (computedCount !== expectedCount) {
    ok = false;
    error = `Count mismatch: geometry has ${computedCount} triangle(s), but marked answer ${answerLetter} is ${expectedCount}.`;
  }

  return {
    ok,
    mismatch: expectedCount !== null && computedCount !== expectedCount,
    error,
    computed_count: computedCount,
    expected_count: expectedCount,
    answer_letter: answerLetter,
    answer_value: options[answerIndex] ?? '',
    points,
    lines,
    segments,
    circles,
    shapes,
    region_count: faces.length,
    groups,
    items,
  };
}

// =============================================================================
// Storage: Images, Jobs, Videos
// =============================================================================

export function listIqImages(root) {
  const dir = iqworksImagesDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && /\.(png|jpe?g|webp)$/i.test(e.name))
    .map(e => {
      const full = path.join(dir, e.name);
      const st = fs.statSync(full);
      return {
        name: e.name,
        url: `/projects/iqworks/images/${encodeURIComponent(e.name)}`,
        size: st.size,
        mtimeMs: st.mtimeMs,
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export function saveIqImage(root, { filename = '', dataUrl = '' }) {
  const raw = String(dataUrl || '').trim();
  const match = raw.match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/i);
  const ext = match ? (match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase()) : 'png';
  const b64 = match ? match[2] : raw;
  const buf = Buffer.from(b64, 'base64');
  if (!buf || buf.length < 64) throw new Error('Uploaded image data is empty or invalid.');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeBase = filename
    ? sanitizeId(filename.replace(/\.[^.]+$/, ''), 'iq-img')
    : `iq_${stamp}_${randomUUID().slice(0, 4)}`;
  const finalName = `${safeBase}.${ext}`;
  const dir = iqworksImagesDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const outPath = path.join(dir, finalName);
  fs.writeFileSync(outPath, buf);
  return {
    name: finalName,
    url: `/projects/iqworks/images/${encodeURIComponent(finalName)}`,
    absPath: outPath,
    size: buf.length,
    mtimeMs: Date.now(),
  };
}

export function listIqJobs(root) {
  const dir = iqworksJobsDir(root);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith('.json')) continue;
    try {
      const data = JSON.parse(fs.readFileSync(path.join(dir, e.name), 'utf8'));
      out.push(data);
    } catch {}
  }
  return out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function saveIqJob(root, jobData) {
  const id = sanitizeId(jobData?.id || `tri-${Date.now().toString(36)}`, `tri-${Date.now().toString(36)}`);
  const dir = iqworksJobsDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const record = {
    ...jobData,
    id,
    updatedAt: Date.now(),
  };
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(record, null, 2) + '\n', 'utf8');
  return record;
}

export function deleteIqJob(root, id) {
  const safe = sanitizeId(id, '');
  if (!safe) throw new Error('Job ID is required.');
  const filePath = path.join(iqworksJobsDir(root), `${safe}.json`);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  return { ok: true, id: safe };
}

const IQ_HOOK_POOL = [
  '97% GET THIS WRONG!',
  'HOW QUICK IS YOUR BRAIN?',
  'SPOT THE PATTERN?',
  'TEST YOUR LOGIC!',
  'GENIUS LEVEL PUZZLE!',
  'CAN YOU SOLVE THIS?',
  'THINK FAST!',
  'ONLY SHARP MINDS SEE THIS!',
  'TAKE THE 10s TEST!',
  'BEAT THE CLOCK!',
  'IQ CHECK — READY?',
  'ARE YOU IN THE TOP 3%?',
  'CAN YOUR EYES CATCH IT?',
  'ONE MINUTE CHALLENGE!',
  'BRAIN WARM-UP!',
  'SOLVE BEFORE TIME RUNS OUT!',
  'LOOK CLOSELY!',
  'MOST PEOPLE MISS THIS!',
  'TRAIN YOUR BRAIN!',
  'PATTERN MASTER TEST!',
  'READY FOR A CHALLENGE?',
  'DON’T BLINK — SOLVE IT!',
  'CRACK THE CODE!',
  'FASTEST SOLVER WINS!',
  'HOW SHARP ARE YOU?',
  'LOKSEWA IQ CHALLENGE!',
  'TRY THIS WITHOUT PAUSING!',
  'CAN YOU SPOT THE RULE?',
  'SMARTEST MIND TEST!',
  'LOGIC CHECK!',
  'THINK OUTSIDE THE BOX!',
  'PUZZLE OF THE DAY!',
  'VISUAL IQ TEST!',
  'ONLY 1 IN 10 GETS THIS!',
  'PROVE YOUR IQ!',
  'FOCUS AND SOLVE!',
];

function resolveIqHook(rawHook) {
  const s = String(rawHook || '').trim();
  if (!s || /^(random|auto|rotate)$/i.test(s)) {
    return IQ_HOOK_POOL[Math.floor(Math.random() * IQ_HOOK_POOL.length)];
  }
  return s;
}

function isFigureChoiceOptionsJs(options) {
  if (!Array.isArray(options) || options.length < 3) return false;
  const cleaned = new Set(options.map(o => String(o || '').trim().replace(/[()]/g, '').toUpperCase()));
  const numSet = new Set(['1', '2', '3', '4']);
  const alphaSet = new Set(['A', 'B', 'C', 'D']);
  return cleaned.size >= 3 && ([...cleaned].every(x => numSet.has(x)) || [...cleaned].every(x => alphaSet.has(x)));
}

export function buildIqSocialCaption(job, validation) {
  const hook = resolveIqHook(job?.hook);
  const question = String(job?.question || 'How many triangles?').trim();
  const ansLetter = validation?.answer_letter || OPTION_LETTERS[job?.answer_index ?? 0] || 'A';
  const ansVal = validation?.answer_value || job?.options?.[job?.answer_index ?? 0] || '';
  const brand = String(job?.brand || 'LOKSEWA AUTOMATIC').trim();
  return [
    `🧠 ${hook}`,
    `❓ ${question}`,
    '',
    `⏱️ Pause & try before the timer runs out!`,
    `✅ Answer: ${ansLetter} (${ansVal})`,
    '',
    `👇 How fast did you solve it? Comment below!`,
    `👉 Follow ${brand} for daily IQ & Loksewa brain teasers.`,
    '',
    '#IQ #IQTest #BrainTeaser #TrianglePuzzle #Loksewa #LoksewaNepal #MathPuzzle #Reels #Shorts',
  ].join('\n');
}

export function listIqVideos(root) {
  const dir = iqworksVideosDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && /\.mp4$/i.test(e.name))
    .map(e => {
      const full = path.join(dir, e.name);
      const st = fs.statSync(full);
      const capPath = `${full}.caption.txt`;
      let caption = '';
      if (fs.existsSync(capPath)) {
        try { caption = fs.readFileSync(capPath, 'utf8').trim(); } catch {}
      }
      return {
        name: e.name,
        url: `/projects/iqworks/videos/${encodeURIComponent(e.name)}`,
        size: st.size,
        mtimeMs: st.mtimeMs,
        caption,
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export function deleteIqVideo(root, filename) {
  const safe = sanitizeFileName(filename);
  const full = path.join(iqworksVideosDir(root), safe);
  if (fs.existsSync(full)) fs.unlinkSync(full);
  if (fs.existsSync(`${full}.caption.txt`)) fs.unlinkSync(`${full}.caption.txt`);
  return { ok: true, filename: safe };
}

// =============================================================================
// AI Prompting & Multimodal Extraction (Gemini API | Gemini Browser | Claude Browser)
// =============================================================================

export function buildIqExtractionPrompt({
  type = 'triangle_count',
  correctAnswer = '',
  options = [],
  brand = 'LOKSEWA AUTOMATIC',
  hook = '97% GET THIS WRONG!',
  question = 'How many triangles?',
  thinkSeconds = 15,
  previousJob = null,
  previousError = '',
}) {
  const cleanOpts = Array.isArray(options) && options.length >= 2
    ? options.map(o => String(o).trim()).filter(Boolean)
    : [];
  const optsLine = cleanOpts.length
    ? `Use these exact options: ${JSON.stringify(cleanOpts)}.`
    : `Read the 4 multiple-choice options from the image (or if none are shown, create 4 plausible integer options including ${correctAnswer || 'the correct answer'}).`;

  const fixSection = previousJob && previousError
    ? `
PREVIOUS EXTRACTION HAD A GEOMETRY MISMATCH — PLEASE FIX IT:
Previous validation error: ${previousError}
Previous JSON you produced:
${JSON.stringify(previousJob, null, 2)}

Inspect the image again very carefully! Check for:
- Any missing intersection vertex where two lines cross (add that point to "points" AND include it in order on BOTH lines in "lines").
- Any missing straight line segment or extra non-existent segment.
- Any 3+ points that are collinear in the image — they MUST all appear together in order inside a single entry of "lines".
`
    : '';

  if (type === 'auto') {
    return `You are a precision IQ video-explainer designer. Inspect the attached IQ question (image and/or text) directly — DO NOT rely on any category name — and choose the SINGLE BEST animated video template below!
- Question: ${cleanQuestionText(question) || 'Find the correct answer'}
- Confirmed correct answer: ${correctAnswer}
- ${optsLine}
- Brand: ${brand} | Hook: ${hook} | Think seconds: ${thinkSeconds}
${fixSection}

PICK EXACTLY ONE TEMPLATE "type":
1. "triangle_count" — ONLY if the question asks to count triangles in a geometric figure.
   Output: {"id":"tri-001","type":"triangle_count","brand":"${brand}","hook":"${hook}","question":"How many triangles?","figure":{"points":{"A":[x,y],...},"lines":[["A","B",...],...],"shapes":[optional circles/arcs/rects]},"options":[...],"answer_index":0,"think_seconds":${thinkSeconds}}
   (Every line intersection MUST be a named point on BOTH lines; total triangles MUST equal ${correctAnswer}.)

2. "number_rows" — If the image shows horizontal rows of boxed numbers leading to a triangle/result (like [5][4][7] -> Δ8).
   Output: {"id":"nr-001","type":"number_rows","brand":"${brand}","hook":"${hook}","question":"Find the missing number","rows":[{"cells":[5,4,7],"result":8},{"cells":[6,9,5],"result":10},{"cells":[3,7,2],"result":null}],"rule":{"expression":"(a+b+c)/2","text":"add the row, then halve it"},"options":[...],"answer_index":0,"think_seconds":${thinkSeconds}}

3. "factor_tree" — If the image shows 3-prong branch trees or groups where the bottom/result number is the HCF/GCD of the top numbers.
   Output: {"id":"ft-001","type":"factor_tree","brand":"${brand}","hook":"${hook}","question":"Find the missing number","groups":[{"top":[12,18,30],"result":6},{"top":[16,24,40],"result":8},{"top":[45,18,27],"result":null}],"rule":{"name":"hcf"},"options":[...],"answer_index":0,"think_seconds":${thinkSeconds}}

4. "pattern_grid" — PREFERRED whenever the image is a 4x4 symbol grid (2x2 quadrants made of black/white circle, square, triangle, diamond, plus, cross, or star) with one missing 2x2 "?" quadrant and 4 choices (1)(2)(3)(4) following mirror/rotation + optional black/white swap!
   Output: {"id":"pg-001","type":"pattern_grid","brand":"${brand}","hook":"${hook}","question":"Which piece completes it?","grid":[["black_circle","white_square","black_square","white_circle"],["black_triangle","white_diamond","black_diamond","white_triangle"],["white_triangle","black_diamond",null,null],["white_square","black_circle",null,null]],"rule":{"mirror":"vertical","invert_colors":true},"choices":[[["white_diamond","black_triangle"],["white_circle","black_square"]], ...4 choices...],"options":[...],"answer_index":0,"think_seconds":${thinkSeconds}}
   (mirror: "vertical" | "horizontal" | "rotate_180"; use null for the 4 missing cells!)

5. "series" — If it is a number or letter sequence with a missing term (e.g. 2, 6, 12, 20, ?).
   Output: {"id":"ser-001","type":"series","brand":"${brand}","hook":"${hook}","question":"Find the missing number","sequence":["2","6","12","20","?"],"missing_index":4,"steps":[{"from_idx":0,"to_idx":1,"label":"+4"},...],"rule":"Short rule","options":[...],"answer_index":0,"think_seconds":${thinkSeconds}}

6. "matrix" — ONLY for pure number/letter puzzles: either a 3x3 numeric/alphanumeric table ("grid" with SHORT values <=4 chars like "12", "K8", "?" — NEVER descriptive words like "circle_black" or "None"!) OR custom geometric number-puzzle figures like triangles/circles/arrows with numbers around them ("figure": {"shapes":[...], "labels":[{"text":"5","x":140,"y":275,"group":0},...]} in x:100..900, y:100..500).
   - Use shape types: "polygon"/"triangle" (points:[[x,y],...], closed:true), "circle" (cx,cy,r), "rect" (x,y,w,h), "line"/"curve" (points:[[x,y],...]).
   - Tag every label with "group": 0, 1, 2 for each sub-figure, and "is_missing": true on "?".
   - Keep "row_rules": [{"title":"Figure 1","detail":"5 × 3 + 4 = 19"}, ...] SHORT & VISUAL (pure math formula, max 35 chars, NO paragraphs!).

7. "mirror_water" — If it is a mirror image, water image, or paper folding visual question (set "subtype": "mirror" | "water" | "folding" and 3 crisp "steps").

8. "step_explainer" — REQUIRED for intricate line-art 2x2 Pattern Completion (lines/diagonals/curves where options are 1,2,3,4), Embedded Figures, Odd One Out, Dice, Figure Series, and verbal IQ.
   Keep every "detail" SHORT & SIMPLE (MAX 18 WORDS) AND attach a "visual" object!
   For 2x2 line-art symmetry puzzles, use live real-quadrant flipping: "visual":{"transform":"quad_mirror_v"|"quad_mirror_h"|"quad_rotate_180","source_quad":"tl"|"tr"|"bl"|"br","target_quad":"tl"|"tr"|"bl"|"br"} on Steps 1 & 2, and "visual":{"drop_in_box":[0.5,0.5,1,1]} (adjust box to missing corner!) on Step 3!
   Example:
   {"id":"se-001","type":"step_explainer","category":"Pattern Completion","options":[...],"answer_index":0,"steps":[
     {"title":"Mirror Rule","detail":"Top-left mirrors across the middle to form top-right!","visual":{"transform":"quad_mirror_v","source_quad":"tl","target_quad":"tr"}},
     {"title":"Apply to Missing Corner","detail":"Mirror bottom-left across the middle — only Figure 3 matches!","visual":{"transform":"quad_mirror_v","source_quad":"bl","target_quad":"br"}},
     {"title":"Exact Match","detail":"Figure 3 snaps right into the missing corner!","visual":{"drop_in_box":[0.5,0.5,1,1]}}
   ]}
   STRICTLY FORBIDDEN: Never leave "detail" empty or write vague filler!

Return ONLY valid JSON with "answer_index" pointing to "${correctAnswer}" in "options".`;
  }

  if (type === 'number_rows') {
    return `You are an IQ puzzle digitizer. Extract this horizontal Number-Rows puzzle (rows of boxed numbers leading to a triangle result) into minimal verified JSON. Do NOT output coordinates or shapes — the server draws the HD animated template!
- Question: ${cleanQuestionText(question) || 'Find the missing number'}
- Confirmed correct answer: ${correctAnswer}
- ${optsLine}
- Brand: ${brand} | Hook: ${hook} | Think seconds: ${thinkSeconds}

RULES:
1. "rows": list every row as {"cells": [a, b, c], "result": number_or_null}. Use null for the "?" row.
2. "rule": {"expression": "(a+b+c)/2", "text": "add the row, then halve it"} using variables a, b, c (for cells[0], cells[1], cells[2]). Make sure the expression evaluates to the EXACT result on EVERY complete row AND equals ${correctAnswer} on the missing row!

Return ONLY valid JSON:
{
  "id": "nr-001",
  "type": "number_rows",
  "brand": "${brand}",
  "hook": "${hook}",
  "question": "Find the missing number",
  "rows": [
    {"cells": [5, 4, 7], "result": 8},
    {"cells": [6, 9, 5], "result": 10},
    {"cells": [3, 7, 2], "result": null}
  ],
  "rule": {"expression": "(a+b+c)/2", "text": "add the row, then halve it"},
  "options": ["6", "4", "1", "3"],
  "answer_index": 0,
  "think_seconds": ${thinkSeconds}
}`;
  }

  if (type === 'factor_tree') {
    return `You are an IQ puzzle digitizer. Extract this Factor-Tree / HCF puzzle (3-prong branches with numbers on top and their HCF/result at the bottom) into minimal verified JSON. Do NOT output coordinates or shapes — the server draws the HD animated template!
- Question: ${cleanQuestionText(question) || 'Find the missing number'}
- Confirmed correct answer: ${correctAnswer}
- ${optsLine}
- Brand: ${brand} | Hook: ${hook} | Think seconds: ${thinkSeconds}

Return ONLY valid JSON:
{
  "id": "ft-001",
  "type": "factor_tree",
  "brand": "${brand}",
  "hook": "${hook}",
  "question": "Find the missing number",
  "groups": [
    {"top": [12, 18, 30], "result": 6},
    {"top": [16, 24, 40], "result": 8},
    {"top": [45, 18, 27], "result": null}
  ],
  "rule": {"name": "hcf"},
  "options": ["3", "9", "6", "8"],
  "answer_index": 1,
  "think_seconds": ${thinkSeconds}
}`;
  }

  if (type === 'pattern_grid') {
    if (options.length < 2 || answerIndex < 0 || answerIndex >= options.length) {
      return { ok: false, error: 'Valid options and answer_index are required.' };
    }
    if (!Array.isArray(job.grid) || job.grid.length !== 4 || job.grid.some(r => !Array.isArray(r) || r.length !== 4)) {
      return { ok: false, error: 'pattern_grid requires a 4x4 "grid" array of symbols.' };
    }
    return {
      ok: true,
      type: 'pattern_grid',
      computed_count: 2,
      expected_count: 2,
      answer_letter: answerLetter,
      answer_value: answerValue,
      grid: job.grid,
      rule: job.rule || { mirror: 'vertical', invert_colors: false },
      choices: Array.isArray(job.choices) ? job.choices : [],
      groups: [
        { parts: 1, label: 'Example Half', count: 1 },
        { parts: 2, label: 'Missing Piece', count: 1 },
      ],
      items: [
        { step: 'example', label: 'Example Half' },
        { step: 'missing', label: 'Missing Piece' },
      ],
    };
  }

  if (type === 'series') {
    return `You are an IQ puzzle video script designer. Convert this Number/Letter Series question into JSON for an animated 1080x1920 explainer reel.
- Question: ${question}
- Confirmed correct answer: ${correctAnswer}
- ${optsLine}
- Brand: ${brand} | Hook: ${hook} | Think seconds: ${thinkSeconds}

Return ONLY valid JSON:
{
  "id": "ser-001",
  "type": "series",
  "brand": "${brand}",
  "hook": "${hook}",
  "question": "Find the missing number!",
  "sequence": ["1", "1", "2", "6", "24", "?", "720"],
  "missing_index": 5,
  "options": ["120", "100", "104", "108"],
  "answer_index": 0,
  "think_seconds": ${thinkSeconds},
  "steps": [
    {"from_idx": 0, "to_idx": 1, "label": "×1"},
    {"from_idx": 1, "to_idx": 2, "label": "×2"}
  ],
  "rule": "Short clear summary of the series rule"
}`;
  }

  if (type === 'matrix') {
    return `You are a precision IQ video-explainer designer. Inspect the attached Matrix / Missing-Number Diagram IQ image and pick the BEST animated template — NEVER write textbook paragraphs!
- Question: ${cleanQuestionText(question) || 'Find the missing number'}
- Confirmed correct answer: ${correctAnswer}
- ${optsLine}
- Brand: ${brand} | Hook: ${hook} | Think seconds: ${thinkSeconds}

CHOOSE THE EXACT TEMPLATE TYPE BASED ON THE IMAGE:
1. If the image shows horizontal rows of boxed numbers leading to a triangle result (like [5][4][7] -> Δ8):
   Return "type": "number_rows" with ONLY:
   {"id":"nr-001","type":"number_rows","brand":"${brand}","hook":"${hook}","question":"Find the missing number","rows":[{"cells":[5,4,7],"result":8},{"cells":[6,9,5],"result":10},{"cells":[3,7,2],"result":null}],"rule":{"expression":"(a+b+c)/2","text":"add the row, then halve it"},"options":${JSON.stringify(cleanOpts.length >= 2 ? cleanOpts : [correctAnswer])},"answer_index":0,"think_seconds":${thinkSeconds}}
   (Verify that rule.expression evaluates to EVERY row's result and equals ${correctAnswer} on the null row!)

2. If the image shows 3-prong / branch trees or groups where the bottom/result number is the HCF / GCD of the top numbers (like 12, 18, 30 -> 6):
   Return "type": "factor_tree" with ONLY:
   {"id":"ft-001","type":"factor_tree","brand":"${brand}","hook":"${hook}","question":"Find the missing number","groups":[{"top":[12,18,30],"result":6},{"top":[16,24,40],"result":8},{"top":[45,18,27],"result":null}],"rule":{"name":"hcf"},"options":${JSON.stringify(cleanOpts.length >= 2 ? cleanOpts : [correctAnswer])},"answer_index":0,"think_seconds":${thinkSeconds}}
   (Verify that gcd(top) equals EVERY group's result and equals ${correctAnswer} on the null group!)

3. Otherwise (plain 3x3 table or other custom geometric diagram):
   Return "type": "matrix" using "grid" (ONLY for plain rectangular tables) OR "figure" (shapes + labels in x:100..900, y:100..500).
   Keep each row_rules[].detail SHORT & VISUAL (pure math formula like "5 + 4 + 7 = 16 → ÷ 2 = 8", max 35 chars, NO textbook sentences!).

Return ONLY valid JSON with "answer_index" pointing to "${correctAnswer}" in "options".`;
  }

  if (type === 'mirror_water') {
    return `You are an IQ puzzle video script designer. Analyze this Mirror Image / Water Image / Paper Folding IQ question and return 3 crisp visual reasoning steps explaining why "${correctAnswer}" is correct.
- Question: ${question}
- Confirmed correct answer: ${correctAnswer}
- ${optsLine}
- Brand: ${brand} | Hook: ${hook} | Think seconds: ${thinkSeconds}

Set "subtype" to "mirror", "water", or "folding".
Return ONLY valid JSON:
{
  "id": "mir-001",
  "type": "mirror_water",
  "subtype": "mirror",
  "brand": "${brand}",
  "hook": "${hook}",
  "question": "${question}",
  "options": ["1", "2", "3", "4"],
  "answer_index": 0,
  "think_seconds": ${thinkSeconds},
  "steps": [
    {"title": "Step 1: Flip Direction", "detail": "Short visual explanation"},
    {"title": "Step 2: Eliminate Wrong Options", "detail": "Why other options fail"},
    {"title": "Step 3: Exact Match", "detail": "Why option ${correctAnswer} matches"}
  ]
}`;
  }

  if (type === 'pattern_grid') {
    return `You are an IQ puzzle digitizer. Extract this 4x4 Pattern-Grid symmetry puzzle (2x2 quadrants of black/white circle, square, triangle, diamond, plus, cross, or star with one missing 2x2 "?" quadrant and 4 choices) into minimal verified JSON. Do NOT write paragraphs — the server draws the full animated mirror & color-swap reel!
- Question: ${cleanQuestionText(question) || 'Which piece completes it?'}
- Confirmed correct answer: ${correctAnswer}
- ${optsLine}
- Brand: ${brand} | Hook: ${hook} | Think seconds: ${thinkSeconds}

RULES:
1. "grid": 4x4 array of strings ("black_circle", "white_square", "black_triangle", "white_diamond", etc.) with null for the 4 cells of the missing "?" quadrant.
2. "rule": {"mirror": "vertical" | "horizontal" | "rotate_180", "invert_colors": true | false}.
3. "choices": array of 4 2x2 arrays representing figures (1), (2), (3), (4) in order.

Return ONLY valid JSON:
{
  "id": "pg-001",
  "type": "pattern_grid",
  "brand": "${brand}",
  "hook": "${hook}",
  "question": "Which piece completes it?",
  "grid": [
    ["black_circle", "white_square", "black_square", "white_circle"],
    ["black_triangle", "white_diamond", "black_diamond", "white_triangle"],
    ["white_triangle", "black_diamond", null, null],
    ["white_square", "black_circle", null, null]
  ],
  "rule": {"mirror": "vertical", "invert_colors": true},
  "choices": [
    [["white_diamond", "black_triangle"], ["white_circle", "black_square"]],
    [["white_diamond", "black_circle"], ["white_triangle", "black_square"]],
    [["black_diamond", "white_triangle"], ["black_circle", "white_square"]],
    [["white_square", "black_circle"], ["white_diamond", "black_triangle"]]
  ],
  "options": ${JSON.stringify(cleanOpts.length >= 2 ? cleanOpts : ['1', '2', '3', '4'])},
  "answer_index": 0,
  "think_seconds": ${thinkSeconds}
}`;
  }

  if (type === 'step_explainer') {
    return `You are a precision IQ visual video-explainer designer.
- Question: ${cleanQuestionText(question) || 'Find the correct answer'}
- Confirmed correct answer: ${correctAnswer}
- ${optsLine}
- Brand: ${brand} | Hook: ${hook} | Think seconds: ${thinkSeconds}

IMPORTANT:
1. If the image is a 4x4 symbol grid (black/white circles, squares, triangles, diamonds with a missing 2x2 "?" quadrant), return "type": "pattern_grid" with "grid" (4x4, null for "?"), "rule": {"mirror":"vertical"|"horizontal"|"rotate_180","invert_colors":true|false}, and "choices" (4 2x2 blocks)!
2. Otherwise return "type": "step_explainer" with EXACTLY 3 SHORT, SIMPLE visual steps (MAX 18 WORDS per "detail" — NO long textbook paragraphs!) AND attach a "visual" object on every step so the server animates the proof visually:
   - For 2x2 line-art Pattern Completion: use "visual":{"transform":"quad_mirror_v"|"quad_mirror_h"|"quad_rotate_180","source_quad":"tl"|"tr"|"bl"|"br","target_quad":"tl"|"tr"|"bl"|"br"} on Steps 1 & 2, and "visual":{"drop_in_box":[0.5,0.5,1,1]} on Step 3!
   - Or use "visual":{"regions":[[x0,y0,x1,y1],...],"arrow":[[x1,y1],[x2,y2]],"pairs":[{"from":"black_circle","to":"black_square"}]}.

Return ONLY valid JSON (use the same language as the question, English or Nepali):
{
  "id": "iq-001",
  "type": "step_explainer",
  "category": "Pattern Completion",
  "brand": "${brand}",
  "hook": "${hook}",
  "question": "${question}",
  "options": ["A", "B", "C", "D"],
  "answer_index": 0,
  "think_seconds": ${thinkSeconds},
  "steps": [
    {"title": "Step 1", "detail": "Clear step explanation"},
    {"title": "Step 2", "detail": "Clear final derivation -> ${correctAnswer}"}
  ]
}`;
  }

  return `You are a precision geometric diagram digitizer for an IQ quiz video generator.
Analyze the attached IQ puzzle image and convert the geometric figure into an exact JSON job specification.

TASK DETAILS:
- Question type: ${type}
- Confirmed correct answer: ${correctAnswer || '(determine from image)'}
- ${optsLine}
- Brand: ${brand}
- Hook: ${hook}
- Question: ${question}
- Think seconds: ${thinkSeconds}
${fixSection}
CRITICAL GEOMETRY RULES FOR "figure":
1. "points": Map every distinct vertex AND every interior line-intersection point to a short uppercase label ("A", "B", "C", ...) with [x, y] integer coordinates matching the image proportions (x in 150..850, y in 150..480, y increases downward).
2. "lines": List EVERY maximal straight line segment in the figure. Each line MUST list EVERY point lying on that straight line IN GEOMETRIC ORDER from one endpoint to the other!
   Example: if points A, B, M, C, D lie along the bottom edge from left to right, include ["A", "B", "M", "C", "D"] as ONE line (do not split collinear segments into separate lines).
3. If two segments cross at an interior point X, you MUST include X in "points" AND include X in order inside BOTH crossing lines in "lines"!
4. PRESERVE ORIGINAL VISUAL LOOK WITH "shapes" (IMPORTANT): If the original image has ANY non-triangle visual elements — enclosing circles, ovals/ellipses, arcs, rounded boxes, wavy/curved lines, borders, or decorative outlines — include them in "figure.shapes" so the redrawn HD vector figure looks faithful to the original image! Supported shape objects:
   - {"type": "circle", "center": [cx, cy], "radius": r}
   - {"type": "ellipse", "center": [cx, cy], "rx": rx, "ry": ry}
   - {"type": "arc", "center": [cx, cy], "rx": rx, "ry": ry, "start": deg, "end": deg}
   - {"type": "rect", "x": x, "y": y, "w": w, "h": h, "rx": corner_radius}
   - {"type": "curve", "points": [[x0,y0],[x1,y1],[x2,y2]], "smooth": true, "closed": false}
   Shapes are drawn visually in HD and do NOT change the straight-line triangle count. Omit "shapes" (or use []) if the figure only has straight triangle lines.
5. Our server mathematically counts ALL triangles formed by triples of points whose 3 pairs each lie on a line (and are not all 3 on the same line). Make 100% sure your points and lines produce EXACTLY ${correctAnswer || 'the correct number of'} triangles!
6. Set "answer_index" (0-based integer) to the index of "${correctAnswer || 'the correct answer'}" in "options".

Return ONLY valid JSON (no markdown commentary outside the JSON) matching this exact schema:
{
  "id": "tri-001",
  "type": "${type}",
  "brand": "${brand}",
  "hook": "${hook}",
  "question": "${question}",
  "options": ["12", "14", "10", "8"],
  "answer_index": 1,
  "think_seconds": ${thinkSeconds},
  "figure": {
    "points": { "A": [200, 430], "B": [383, 430] },
    "lines": [["A", "B"]],
    "shapes": []
  }
}`;
}

export function extractJsonFromAiText(rawText) {
  const text = String(rawText || '').trim();
  if (!text) throw new Error('AI returned an empty response.');

  // 1. Try fenced ```json ... ``` blocks (preferring last valid block with figure/options)
  const fenceMatches = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  let fallbackParsed = null;
  for (let i = fenceMatches.length - 1; i >= 0; i--) {
    try {
      const obj = JSON.parse(fenceMatches[i][1].trim());
      if (obj && typeof obj === 'object') {
        if (obj.figure || obj.points || obj.options) return obj;
        if (!fallbackParsed) fallbackParsed = obj;
      }
    } catch {}
  }

  // 2. Scan balanced { ... } substrings (handles Claude thinking summary prefixes that contain stray "{")
  const candidates = [];
  for (let start = 0; start < text.length; start++) {
    if (text[start] !== '{') continue;
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (esc) {
          esc = false;
        } else if (ch === '\\') {
          esc = true;
        } else if (ch === '"') {
          inStr = false;
        }
        continue;
      }
      if (ch === '"') {
        inStr = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          const slice = text.slice(start, i + 1);
          try {
            const obj = JSON.parse(slice);
            if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
              candidates.push(obj);
              start = i; // skip past this valid balanced object
            }
          } catch {}
          break;
        }
      }
    }
  }

  for (let i = candidates.length - 1; i >= 0; i--) {
    if (candidates[i].figure || candidates[i].points || candidates[i].options) {
      return candidates[i];
    }
  }
  if (candidates.length) return candidates[candidates.length - 1];
  if (fallbackParsed) return fallbackParsed;

  throw new Error(`Could not parse JSON from AI response. Preview: ${text.slice(0, 260)}`);
}

const PUBLIC_GEMINI_VISION_URL = 'https://mukeshpokharel-testing.hf.space/gemini-vision';

async function callGeminiApiWithImage({ root, imageAbsPath, prompt, customApiKey = '' }) {
  let imgB64 = null;
  let mime = 'image/png';
  if (imageAbsPath && fs.existsSync(imageAbsPath)) {
    const ext = path.extname(imageAbsPath).toLowerCase();
    mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : (ext === '.webp' ? 'image/webp' : 'image/png');
    imgB64 = fs.readFileSync(imageAbsPath).toString('base64');
  }

  // Primary: call public testing server (/gemini-vision) which handles smart model selection & key rotation
  if (!customApiKey || !customApiKey.trim()) {
    try {
      const res = await fetch(PUBLIC_GEMINI_VISION_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          ...(imgB64 ? { image_base64: imgB64, mime_type: mime } : {}),
          response_mime_type: 'application/json',
          temperature: 0.15,
        }),
        signal: AbortSignal.timeout(120_000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && typeof data?.text === 'string' && data.text.trim()) {
        return { text: data.text.trim(), model: 'testing/gemini-vision' };
      }
      throw new Error(data?.detail || `HTTP ${res.status}`);
    } catch (err) {
      console.warn(`[iqworks] Public testing /gemini-vision failed (${err.message}), trying local keys fallback...`);
    }
  }

  const discovered = discoverGeminiApiKeys(root);
  const keys = [];
  if (customApiKey && customApiKey.trim()) keys.push(customApiKey.trim());
  for (const k of discovered.keys || []) {
    if (!keys.includes(k)) keys.push(k);
  }
  if (!keys.length) {
    throw new Error('Public testing /gemini-vision failed and no local Gemini API key is configured. Try Gemini Browser or Claude Browser.');
  }

  const reqParts = [];
  if (imgB64) {
    reqParts.push({ inline_data: { mime_type: mime, data: imgB64 } });
  }
  reqParts.push({ text: prompt });

  const models = [...new Set(['gemini-2.5-pro', 'gemini-2.5-flash', ...GEMINI_MODELS])];
  const errors = [];

  for (let ki = 0; ki < keys.length; ki++) {
    const apiKey = keys[ki];
    for (const model of models) {
      try {
        const endpoint = `${GEMINI_API_BASE}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: reqParts }],
            generationConfig: {
              temperature: 0.15,
              maxOutputTokens: 16384,
              responseMimeType: 'application/json',
            },
          }),
          signal: AbortSignal.timeout(120_000),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error?.message || `HTTP ${res.status}`);
        }
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const text = parts.map(p => p?.text || '').join('\n').trim();
        if (!text) throw new Error('Empty response from Gemini API');
        return { text, model };
      } catch (err) {
        errors.push(`key#${ki + 1}/${model}: ${err.message}`);
      }
    }
  }
  throw new Error(`All Gemini API attempts failed: ${errors.slice(0, 4).join(' | ')}`);
}

export async function analyzeIqImageWithAI(root, {
  engine = 'gemini-api',
  imageFile = '',
  type = 'triangle_count',
  correctAnswer = '',
  options = [],
  brand = 'LOKSEWA AUTOMATIC',
  hook = 'CAN YOU SOLVE THIS IQ PROBLEM?',
  question = 'How many triangles?',
  thinkSeconds = 15,
  apiKey = '',
  previousJob = null,
  previousError = '',
  log = console.log,
}) {
  const safeEngine = VALID_IQ_ENGINES.includes(String(engine || '').toLowerCase())
    ? String(engine).toLowerCase()
    : 'gemini-api';
  const safeType = String(type || 'triangle_count').trim().toLowerCase();
  let safeImg = '';
  let imageAbsPath = '';
  if (imageFile && String(imageFile).trim()) {
    safeImg = sanitizeFileName(imageFile);
    imageAbsPath = path.join(iqworksImagesDir(root), safeImg);
    if (!fs.existsSync(imageAbsPath)) {
      throw new Error(`Source image not found: ${safeImg}`);
    }
  } else if (safeType === 'triangle_count') {
    throw new Error('Triangle Count requires a source diagram image.');
  }

  const prompt = buildIqExtractionPrompt({
    type: safeType,
    correctAnswer,
    options,
    brand,
    hook,
    question,
    thinkSeconds,
    previousJob,
    previousError,
  });

  let rawText = '';
  let modelUsed = safeEngine;
  const filePaths = imageAbsPath ? [imageAbsPath] : [];

  if (safeEngine === 'gemini-api') {
    const out = await callGeminiApiWithImage({ root, imageAbsPath, prompt, customApiKey: apiKey });
    rawText = out.text;
    modelUsed = out.model;
  } else if (safeEngine === 'gemini-browser') {
    const out = await callGeminiInBrowser({
      prompt,
      filePaths,
      timeoutMs: 120_000,
      log,
    });
    rawText = out.text;
    modelUsed = `gemini-browser (${out.account || 'chrome'})`;
  } else if (safeEngine === 'claude-browser') {
    const out = await callClaudeInBrowser({
      prompt,
      filePaths,
      preserveCodeBlocks: true,
      log,
    });
    rawText = out.text;
    modelUsed = `claude-browser (${out.account || 'chrome'})`;
  }

  const parsed = extractJsonFromAiText(rawText);
  const resolvedType = String(parsed.type || safeType || 'triangle_count').trim().toLowerCase();
  const baseId = payloadIdOrSlug(parsed.id, safeImg || `${resolvedType}_${Date.now().toString(36).slice(-4)}`);
  const normalizedJob = {
    ...parsed,
    id: baseId,
    type: resolvedType,
    brand: String(parsed.brand || brand || 'LOKSEWA AUTOMATIC').trim(),
    hook: String(parsed.hook || hook || 'CAN YOU SOLVE THIS IQ PROBLEM?').trim(),
    question: cleanQuestionText(parsed.question || question || 'Find the missing number') || 'Find the missing number',
    options: Array.isArray(parsed.options) && parsed.options.length >= 2
      ? parsed.options.map(String)
      : (Array.isArray(options) && options.length >= 2 ? options.map(String) : [String(correctAnswer || '14')]),
    answer_index: Number.isInteger(parsed.answer_index) ? parsed.answer_index : 0,
    think_seconds: Number(parsed.think_seconds) || Number(thinkSeconds) || 15,
    ...(resolvedType === 'triangle_count' ? { figure: parsed.figure || { points: {}, lines: [] } } : {}),
    sourceImage: safeImg,
    ...(arguments[1]?.firestoreQuestionId ? { firestoreQuestionId: String(arguments[1].firestoreQuestionId) } : {}),
  };

  // If user specified correctAnswer and options contain it, ensure answer_index points to it
  if (String(correctAnswer || '').trim()) {
    const cleanAns = String(correctAnswer).trim().toLowerCase();
    let idxMatch = normalizedJob.options.findIndex(o => String(o).trim().toLowerCase() === cleanAns);
    if (idxMatch < 0) {
      const targetNum = parseIntOption(correctAnswer);
      if (targetNum !== null) idxMatch = normalizedJob.options.findIndex(o => parseIntOption(o) === targetNum);
    }
    if (idxMatch >= 0) normalizedJob.answer_index = idxMatch;
  }

  const validation = validateIqJob(normalizedJob);
  // Auto-save every extracted job immediately so data is never lost on reload
  const savedJob = saveIqJob(root, {
    ...normalizedJob,
    verified: Boolean(validation.ok),
    computedCount: validation.computed_count ?? 0,
    lastEngine: safeEngine,
  });
  return {
    ok: true,
    engine: safeEngine,
    model: modelUsed,
    job: savedJob,
    validation,
    rawText,
  };
}

function payloadIdOrSlug(parsedId, safeImg) {
  const cleanParsed = String(parsedId || '').trim().toLowerCase();
  const placeholders = new Set(['tri-001', 'nr-001', 'ft-001', 'mat-001', 'ser-001', 'mir-001', 'iq-001', 'iq-job']);
  if (cleanParsed && !placeholders.has(cleanParsed)) {
    return sanitizeId(cleanParsed);
  }
  const imgStem = String(safeImg || '').replace(/\.[^.]+$/, '');
  if (imgStem) return sanitizeId(`iq-${imgStem}`);
  return sanitizeId(`tri-${Date.now().toString(36).slice(-5)}`);
}

// =============================================================================
// Server Rendering & Social Publishing (explanation-demo)
// =============================================================================

function hfConfigPath(root) {
  return path.join(iqworksRoot(root), '.hf-config.json');
}

function discoverSavedScheduleHfToken(root) {
  try {
    const p = path.join(root, 'projects', 'schedule-posts', 'schedules.json');
    if (!fs.existsSync(p)) return '';
    const arr = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!Array.isArray(arr)) return '';
    for (const s of arr) {
      const tok = String(s?.config?.bearerToken || '').trim();
      if (tok) return tok;
    }
  } catch {}
  return '';
}

function loadSavedHfConfig(root) {
  const p = hfConfigPath(root);
  let spaceUrl = DEFAULT_HF_SPACE_URL;
  let bearerToken = '';
  if (fs.existsSync(p)) {
    try {
      const d = JSON.parse(fs.readFileSync(p, 'utf8'));
      spaceUrl = String(d.spaceUrl || DEFAULT_HF_SPACE_URL).trim();
      bearerToken = String(d.bearerToken || '').trim();
    } catch {}
  }
  if (!bearerToken) {
    bearerToken = discoverSavedScheduleHfToken(root) || String(process.env.HF_TOKEN || '').trim();
  }
  return { spaceUrl, bearerToken };
}

function saveHfConfig(root, { spaceUrl, bearerToken }) {
  const prev = loadSavedHfConfig(root);
  const next = {
    spaceUrl: String(spaceUrl || prev.spaceUrl || DEFAULT_HF_SPACE_URL).trim(),
    bearerToken: String(bearerToken || prev.bearerToken || '').trim(),
  };
  if (next.bearerToken || next.spaceUrl !== DEFAULT_HF_SPACE_URL) {
    fs.mkdirSync(iqworksRoot(root), { recursive: true });
    fs.writeFileSync(hfConfigPath(root), JSON.stringify(next, null, 2), 'utf8');
  }
  return next;
}

function cleanQuestionText(raw) {
  return String(raw || '')
    .replace(/image_type[\s\S]*?image_end/gi, ' ')
    .replace(/image_type\s*https?:\/\/\S+/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bimage_type\b/gi, ' ')
    .replace(/\bimage_end\b/gi, ' ')
    .replace(/(?:\(\s*[xX1-4]\s*\)\s*){2,}$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildIqNarrationScripts(job, validation) {
  const qtype = validation?.type || job?.type || 'triangle_count';
  const hook = cleanQuestionText(resolveIqHook(job?.hook)) || 'Can you solve this IQ problem?';
  let question = cleanQuestionText(job?.question || 'How many triangles?') || 'How many triangles?';
  const qLow = `${question} ${job?.category || ''} ${job?.id || ''}`.toLowerCase();
  const isEmbedded = qtype === 'step_explainer' && (qLow.includes('contains') || qLow.includes('embedded') || qLow.includes('figure as a part'));
  if (isEmbedded) {
    question = 'Which figure contains X?';
  }
  const think = Number(job?.think_seconds) || 15;
  const groups = validation?.groups || [];
  const ansLetter = validation?.answer_letter || 'B';
  const ansVal = validation?.answer_value || String(validation?.computed_count || '');
  const isFigChoice = isFigureChoiceOptionsJs(job?.options);
  const ansSpoken = isFigChoice ? `Option ${ansVal}` : `${ansLetter}, ${ansVal}`;

  const cues = [
    { cue: 'intro', text: `${hook} ${question} Pause the video if you need more time!` },
    { cue: 'time_up', text: isEmbedded ? `Time's up! Watch closely.` : (qtype === 'triangle_count' ? `Time's up! Let's count them, size by size.` : `Time's up! Let's solve it step by step.`) },
  ];

  if (qtype === 'pattern_grid') {
    const mirror = String(validation?.rule?.mirror || job?.rule?.mirror || 'vertical').toLowerCase();
    const inv = Boolean(validation?.rule?.invert_colors ?? job?.rule?.invert_colors);
    const step1 = mirror === 'rotate_180' ? 'Rotate it 180 degrees.' : 'Mirror it across the middle.';
    const swap = inv ? ' Swap black and white.' : '';
    cues.push({ cue: 'group_1', text: `${step1}${swap} It matches!` });
    cues.push({ cue: 'group_2', text: `Your turn, same rule! ${step1}${swap} This is the missing piece!` });
    cues.push({ cue: 'answer', text: `Answer: ${ansVal}! Did you get it right? Thank you!` });
  } else if (qtype === 'triangle_count') {
    groups.forEach((g, idx) => {
      const n = g.count;
      const triWord = n === 1 ? 'triangle' : 'triangles';
      let text;
      if (idx === 0) text = `First, ${g.label} ${triWord}. There ${n === 1 ? 'is' : 'are'} ${n}.`;
      else if (idx === groups.length - 1 && groups.length > 1) text = `And ${n} large ${triWord} made of ${g.label}.`;
      else text = `Next, ${g.label} ${triWord}: ${n} more.`;
      cues.push({ cue: `group_${g.parts}`, text });
    });
    cues.push({
      cue: 'answer',
      text: `The correct answer is ${ansLetter}, ${ansVal} triangles! Did you get it right? Thank you for watching!`,
    });
  } else if (qtype === 'number_rows') {
    (validation.rows || []).forEach((r, idx) => {
      const numsTxt = r.cells.map(fmtNumJs).join(', ');
      const resS = fmtNumJs(r.computed);
      cues.push({
        cue: `group_${idx + 1}`,
        text: r.is_missing
          ? `Your turn, same rule! Row ${idx + 1}: ${numsTxt} gives ${resS}.`
          : `Row ${idx + 1}: ${numsTxt} gives ${resS}.`,
      });
    });
    cues.push({
      cue: 'answer',
      text: `The answer is ${ansLetter}, ${ansVal}! Rule: ${validation.rule?.text || ''}. How fast were you? Comment below, and thank you!`,
    });
  } else if (qtype === 'factor_tree') {
    (validation.tree_groups || []).forEach((g, idx) => {
      const numsTxt = g.top.join(', ');
      cues.push({
        cue: `group_${idx + 1}`,
        text: g.is_missing
          ? `Your turn, same rule! Highest common factor of ${numsTxt} is ${g.hcf}.`
          : `Group ${idx + 1}: highest common factor of ${numsTxt} is ${g.hcf}.`,
      });
    });
    cues.push({
      cue: 'answer',
      text: `The answer is ${ansLetter}, ${ansVal}! Rule: highest common factor. How fast were you? Comment below, and thank you!`,
    });
  } else if (qtype === 'series') {
    (validation.steps || []).forEach((s, idx) => cues.push({ cue: `group_${idx + 1}`, text: s.label }));
    cues.push({
      cue: 'answer',
      text: `${validation.rule || ''}. So the answer is ${ansLetter}, ${ansVal}! How fast were you? Comment below, and thank you!`,
    });
  } else if (qtype === 'matrix') {
    (validation.rules || []).forEach((r, idx) => cues.push({ cue: `group_${idx + 1}`, text: `${r.title}: ${r.detail}` }));
    cues.push({
      cue: 'answer',
      text: `The missing value is ${ansLetter}, ${ansVal}! How fast were you? Comment below, and thank you!`,
    });
  } else if (isEmbedded) {
    // Embedded Figures: NO boring "Step 1 / Step 2" guide — jump straight to the single X-Ray reveal!
    const lastStep = (validation.steps || []).slice(-1)[0];
    const proofTxt = lastStep?.detail
      ? lastStep.detail
      : `The hidden shape fits right inside ${ansSpoken}!`;
    cues.push({ cue: 'group_1', text: proofTxt });
    cues.push({
      cue: 'answer',
      text: `The correct answer is ${ansSpoken}! Did you get it right? Thank you for watching!`,
    });
  } else {
    (validation.steps || []).forEach((s, idx) => cues.push({ cue: `group_${idx + 1}`, text: `${s.title}. ${s.detail}` }));
    cues.push({
      cue: 'answer',
      text: `The correct answer is ${ansSpoken}! Did you get it right? Thank you for watching!`,
    });
  }
  return cues;
}

function normalizeWordToken(w) {
  return String(w || '').toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, '');
}

/**
 * Slices a 16-bit mono PCM buffer between [startSec, endSec] with 10ms edge fades
 * to prevent clicks, and wraps it in a RIFF/WAVE header.
 */
function slicePcmToWav(pcmBuf, sampleRate, startSec, endSec) {
  const bytesPerSample = 2;
  const totalSamples = Math.floor(pcmBuf.length / bytesPerSample);
  const sIdx = Math.max(0, Math.min(totalSamples - 1, Math.floor(startSec * sampleRate)));
  const eIdx = Math.max(sIdx + 1, Math.min(totalSamples, Math.ceil(endSec * sampleRate)));
  const slice = Buffer.from(pcmBuf.subarray(sIdx * bytesPerSample, eIdx * bytesPerSample));

  // Apply 10ms linear fade-in & fade-out to avoid boundary clicks
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.01), Math.floor((eIdx - sIdx) / 4));
  for (let i = 0; i < fadeSamples; i++) {
    const gain = i / fadeSamples;
    const vIn = slice.readInt16LE(i * 2);
    slice.writeInt16LE(Math.round(vIn * gain), i * 2);
    const tailPos = (eIdx - sIdx - 1 - i) * 2;
    const vOut = slice.readInt16LE(tailPos);
    slice.writeInt16LE(Math.round(vOut * gain), tailPos);
  }
  return pcmToWav(slice, sampleRate);
}

function findAnchorInTimestamps(ts, startCursor, anchorWords) {
  const clean = (anchorWords || []).map(normalizeWordToken).filter(Boolean);
  if (!clean.length || startCursor >= ts.length) return -1;
  // Try exact 2-word (or 3-word) phrase match first
  if (clean.length >= 2) {
    for (let i = startCursor; i < ts.length - 1; i++) {
      if (ts[i].norm === clean[0] && ts[i + 1].norm === clean[1]) return i;
    }
  }
  // Fallback: single distinctive anchor word (>= 4 chars)
  const w0 = clean[0];
  if (w0 && w0.length >= 4) {
    for (let i = startCursor; i < ts.length; i++) {
      if (ts[i].norm === w0) return i;
    }
  }
  return -1;
}

/**
 * Aligns sequential cue texts to word-level timestamps from ONE single Gemini TTS call.
 * Uses exact phrase-anchor matching (e.g. "Time's up", "Row 1", "The correct answer")
 * so math symbols or URLs can NEVER drift cue boundaries.
 */
function alignCuesToWordTimestamps(cues, rawTimestamps, totalDurationSec) {
  const ts = (Array.isArray(rawTimestamps) ? rawTimestamps : [])
    .filter(t => t && Number.isFinite(Number(t.start)) && Number.isFinite(Number(t.end)))
    .map(t => ({
      word: String(t.word || ''),
      norm: normalizeWordToken(t.word),
      start: Number(t.start),
      end: Number(t.end),
    }));

  const cueWordCounts = cues.map(c =>
    String(c.text || '').split(/\s+/).map(normalizeWordToken).filter(Boolean)
  );
  const totalScriptWords = cueWordCounts.reduce((s, arr) => s + arr.length, 0) || 1;

  if (!ts.length) {
    let cur = 0;
    return cues.map((c, idx) => {
      const share = (cueWordCounts[idx].length / totalScriptWords) * totalDurationSec;
      const start = cur;
      const end = idx === cues.length - 1 ? totalDurationSec : cur + share;
      cur = end;
      return { cue: c.cue, start, end };
    });
  }

  // Locate exact start index of each cue in `ts` using its opening 2-word anchor
  const startIndices = new Array(cues.length).fill(-1);
  startIndices[0] = 0;
  let searchFrom = 1;
  for (let idx = 1; idx < cues.length; idx++) {
    const words = cueWordCounts[idx];
    const hit = findAnchorInTimestamps(ts, searchFrom, words.slice(0, 3));
    if (hit > searchFrom - 1) {
      startIndices[idx] = hit;
      searchFrom = hit + 1;
    }
  }

  // Fill any unmatched cue indices proportionally between known anchors
  for (let idx = 1; idx < cues.length; idx++) {
    if (startIndices[idx] !== -1) continue;
    let prevIdx = idx - 1;
    while (prevIdx > 0 && startIndices[prevIdx] === -1) prevIdx--;
    let nextIdx = idx + 1;
    while (nextIdx < cues.length && startIndices[nextIdx] === -1) nextIdx++;
    const spanStart = startIndices[prevIdx];
    const spanEnd = nextIdx < cues.length ? startIndices[nextIdx] : ts.length;
    const frac = (idx - prevIdx) / (nextIdx - prevIdx);
    startIndices[idx] = Math.min(ts.length - 1, Math.max(spanStart + 1, Math.round(spanStart + frac * (spanEnd - spanStart))));
  }

  const out = [];
  for (let i = 0; i < cues.length; i++) {
    const sIdx = Math.max(0, Math.min(ts.length - 1, startIndices[i]));
    const nextStartIdx = i + 1 < cues.length ? Math.max(sIdx + 1, startIndices[i + 1]) : ts.length;
    const eIdx = Math.min(ts.length - 1, Math.max(sIdx, nextStartIdx - 1));
    const start = i === 0 ? Math.max(0, ts[sIdx].start - 0.04) : out[i - 1].end;
    let end;
    if (i === cues.length - 1) {
      end = Math.min(totalDurationSec, Math.max(ts[eIdx].end + 0.12, totalDurationSec));
    } else if (nextStartIdx < ts.length) {
      end = (ts[eIdx].end + ts[nextStartIdx].start) / 2;
    } else {
      end = Math.min(totalDurationSec, ts[eIdx].end + 0.06);
    }
    out.push({ cue: cues[i].cue, start, end: Math.max(start + 0.15, end) });
  }
  return out;
}

/**
 * Generates ALL narration cues for the IQ reel in ONE SINGLE Gemini TTS request,
 * then splits the returned PCM audio into per-cue WAVs using word-level timestamps.
 */
export async function generateIqNarrationTracks(job, validation, { voice = 'Kore', language = 'en' } = {}) {
  const cues = buildIqNarrationScripts(job, validation);
  const fullPrompt = cues.map(c => c.text).join(' ');
  console.log(`[iqworks] Generating 1 single Gemini TTS track (${cues.length} cues) via ${GEMINI_TTS_URL} (voice=${voice})...`);

  const res = await fetch(GEMINI_TTS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: fullPrompt,
      voice,
      timestamps: true,
      language,
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || typeof body?.audioBase64 !== 'string' || !body.audioBase64) {
    throw new Error(body?.detail || `Gemini TTS failed (HTTP ${res.status})`);
  }

  const rawBytes = Buffer.from(body.audioBase64, 'base64');
  // Strip 44-byte WAV header if server returned WAV instead of raw PCM
  const isWav = rawBytes.length >= 44 && rawBytes.subarray(0, 4).toString('ascii') === 'RIFF';
  const pcmBuf = isWav ? rawBytes.subarray(44) : rawBytes;
  const sampleRate = isWav ? rawBytes.readUInt32LE(24) : parseSampleRate(body.mimeType || 'audio/pcm;rate=24000');
  const totalDurSec = pcmBuf.length / (sampleRate * 2);

  const aligned = alignCuesToWordTimestamps(cues, body.timestamps, totalDurSec);
  return aligned.map((seg, idx) => {
    const wavBuf = slicePcmToWav(pcmBuf, sampleRate, seg.start, seg.end);
    return {
      cue: seg.cue,
      text: cues[idx]?.text || '',
      startSec: Math.round(seg.start * 1000) / 1000,
      endSec: Math.round(seg.end * 1000) / 1000,
      audio_base64: wavBuf.toString('base64'),
    };
  });
}

/**
 * Optional 1-call Gemini TTS preview: generates once, caches WAV slices under
 * projects/iqworks/audio/<jobId>/, and returns playable URLs + cue texts.
 * Reused automatically by renderIqJobOnServer so zero duplicate TTS calls are made.
 */
export async function previewIqTts(root, { job, voice = 'Kore', language = 'en' } = {}) {
  const validation = validateIqJob(job);
  if (!validation.ok) {
    throw new Error(validation.error || 'Validate the IQ job before generating TTS preview.');
  }
  const safeId = sanitizeId(job.id || 'iq-job');
  const cleanVoice = String(voice || 'Kore').trim() || 'Kore';
  const tracks = await generateIqNarrationTracks(job, validation, { voice: cleanVoice, language });
  const dir = iqworksAudioDir(root, safeId);
  fs.mkdirSync(dir, { recursive: true });

  const savedCues = [];
  for (const t of tracks) {
    const fname = `${sanitizeId(t.cue, 'cue')}.wav`;
    const wavBuf = Buffer.from(t.audio_base64, 'base64');
    fs.writeFileSync(path.join(dir, fname), wavBuf);
    savedCues.push({
      cue: t.cue,
      text: t.text,
      startSec: t.startSec,
      endSec: t.endSec,
      filename: fname,
      audioUrl: `/projects/iqworks/audio/${encodeURIComponent(safeId)}/${encodeURIComponent(fname)}`,
    });
  }
  const manifest = {
    jobId: safeId,
    voice: cleanVoice,
    createdAt: Date.now(),
    cues: savedCues,
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return { ok: true, ...manifest };
}

function loadCachedTtsNarration(root, jobId, voice) {
  try {
    const dir = iqworksAudioDir(root, jobId);
    const mPath = path.join(dir, 'manifest.json');
    if (!fs.existsSync(mPath)) return null;
    const m = JSON.parse(fs.readFileSync(mPath, 'utf8'));
    if (!m || !Array.isArray(m.cues) || !m.cues.length) return null;
    if (voice && m.voice && String(m.voice).toLowerCase() !== String(voice).toLowerCase()) return null;
    const out = [];
    for (const c of m.cues) {
      const fp = path.join(dir, c.filename);
      if (!fs.existsSync(fp)) return null;
      out.push({ cue: c.cue, audio_base64: fs.readFileSync(fp).toString('base64') });
    }
    return out;
  } catch {
    return null;
  }
}

export async function renderIqJobOnServer(root, payload) {
  const job = payload?.job && typeof payload.job === 'object' ? payload.job : payload;
  const validation = validateIqJob(job);
  if (!validation.ok) {
    throw new Error(validation.error || 'IQ job failed validation.');
  }

  const savedCfg = loadSavedHfConfig(root);
  const spaceUrl = String(payload?.spaceUrl || savedCfg.spaceUrl || DEFAULT_HF_SPACE_URL).trim();
  const bearerToken = String(payload?.bearerToken || savedCfg.bearerToken || process.env.HF_TOKEN || '').trim();
  if (payload?.bearerToken) saveHfConfig(root, { spaceUrl, bearerToken });
  const endpoint = resolveLoksewaEndpoint(spaceUrl, '/texttovideo-iq');

  const reelMode = String(payload?.reelMode || job.reel_mode || 'full').trim().toLowerCase();
  const musicTrack = String(payload?.musicTrack || job.music_track || '1.m4a').trim() || '1.m4a';
  const isShort = reelMode === 'challenge_short';

  // Resolve "random" / "auto" hook ONCE before TTS & server render so narration, visual hook, and caption always match!
  const resolvedHook = resolveIqHook(job.hook);
  const jobWithHook = { ...job, hook: resolvedHook };

  // Reuse cached TTS preview clips if available for this job & voice; skip TTS completely for challenge_short
  const enableTts = !isShort && payload?.enableTts !== false;
  const ttsVoice = String(payload?.ttsVoice || job.ttsVoice || 'Kore').trim() || 'Kore';
  let narration = Array.isArray(job.narration) && job.narration.length ? job.narration : [];
  if (enableTts && !narration.length) {
    const cached = loadCachedTtsNarration(root, job.id || 'iq-job', ttsVoice);
    if (cached && cached.length) {
      console.log(`[iqworks] Reusing ${cached.length} cached TTS preview clip(s) for "${job.id}" (0 extra TTS calls)`);
      narration = cached;
    } else {
      narration = await generateIqNarrationTracks(jobWithHook, validation, { voice: ttsVoice, language: 'en' });
    }
  }

  // Embed local sourceImage as base64 for visual non-triangle types (mirror_water / step_explainer)
  let sourceImageBase64 = job.source_image_base64 || undefined;
  if (!sourceImageBase64 && job.sourceImage && job.type !== 'triangle_count') {
    try {
      const p = path.join(iqworksImagesDir(root), sanitizeFileName(job.sourceImage));
      if (fs.existsSync(p)) {
        const ext = path.extname(p).toLowerCase();
        const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : (ext === '.webp' ? 'image/webp' : 'image/png');
        sourceImageBase64 = `data:${mime};base64,${fs.readFileSync(p).toString('base64')}`;
      }
    } catch {}
  }

  const caption = String(payload?.caption || '').trim() || buildIqSocialCaption(jobWithHook, validation);
  const reqBody = {
    ...jobWithHook,
    id: sanitizeId(job.id || 'iq-job'),
    type: job.type || 'triangle_count',
    brand: job.brand || 'LOKSEWA AUTOMATIC',
    hook: resolvedHook,
    question: cleanQuestionText(job.question || 'How many triangles?') || 'How many triangles?',
    options: job.options,
    answer_index: job.answer_index,
    think_seconds: Number(job.think_seconds) || 15,
    reel_mode: isShort ? 'challenge_short' : 'full',
    music_track: musicTrack,
    ...(job.figure ? { figure: job.figure } : {}),
    ...(sourceImageBase64 ? { source_image_base64: sourceImageBase64 } : {}),
    ...(narration.length ? { narration } : {}),
    caption,
    uploadToFacebook: Boolean(payload?.uploadToFacebook),
    uploadToYoutube: Boolean(payload?.uploadToYoutube),
    schedule: Boolean(payload?.schedule),
    sendToTelegram: Boolean(payload?.sendToTelegram),
    ...(payload?.pageId ? { pageId: String(payload.pageId).trim() } : {}),
  };

  const headers = { 'Content-Type': 'application/json' };
  if (bearerToken) {
    headers.Authorization = bearerToken.toLowerCase().startsWith('bearer ') ? bearerToken : `Bearer ${bearerToken}`;
  }

  console.log(`[iqworks] POST ${endpoint} (id=${reqBody.id}, count=${validation.computed_count}, fb=${reqBody.uploadToFacebook}, yt=${reqBody.uploadToYoutube})`);
  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(reqBody),
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });

  const contentType = response.headers.get('content-type') || '';
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    if ((response.status === 404 || response.status === 401) && /<!doctype html|<html/i.test(errText) && /huggingface|hf\.space/i.test(endpoint)) {
      throw new Error(
        `Hugging Face Space returned HTTP ${response.status} (Space is private or sleeping). Enter your Hugging Face Bearer Token (hf_...) in ⚙️ Server & AI Settings above (same token used in Loksewa Sheet Studio).`
      );
    }
    let detail = errText.slice(0, 500);
    try {
      const parsedErr = JSON.parse(errText);
      if (parsedErr?.detail) detail = typeof parsedErr.detail === 'string' ? parsedErr.detail : JSON.stringify(parsedErr.detail);
    } catch {}
    throw new Error(`Server returned HTTP ${response.status}: ${detail || response.statusText}`);
  }

  const buf = Buffer.from(await response.arrayBuffer());
  if (buf.length < 1024 || (!contentType.includes('video') && !contentType.includes('octet-stream'))) {
    throw new Error(`Unexpected non-video response (${contentType || 'unknown'}).`);
  }

  const outDir = iqworksVideosDir(root);
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outName = `iq_${reqBody.id}_${stamp}.mp4`;
  const outPath = path.join(outDir, outName);
  fs.writeFileSync(outPath, buf);
  try {
    fs.writeFileSync(`${outPath}.caption.txt`, caption, 'utf8');
  } catch {}

  // Persist rendered status onto the job record on disk
  try {
    saveIqJob(root, {
      ...job,
      id: reqBody.id,
      verified: true,
      computedCount: validation.computed_count,
      renderedVideo: outName,
      renderedAt: Date.now(),
    });
  } catch {}

  return {
    ok: true,
    endpoint,
    filename: outName,
    videoUrl: `/projects/iqworks/videos/${encodeURIComponent(outName)}`,
    size: buf.length,
    caption,
    validation,
  };
}

export async function publishLastIqVideoOnServer(root, {
  spaceUrl = '',
  bearerToken = '',
  title = '',
  description = '',
  uploadToFacebook = false,
  uploadToYoutube = false,
  schedule = false,
  pageId = '',
}) {
  const savedCfg = loadSavedHfConfig(root);
  const resolvedSpace = String(spaceUrl || savedCfg.spaceUrl || DEFAULT_HF_SPACE_URL).trim();
  const token = String(bearerToken || savedCfg.bearerToken || process.env.HF_TOKEN || '').trim();
  if (bearerToken) saveHfConfig(root, { spaceUrl: resolvedSpace, bearerToken: token });
  const endpoint = resolveLoksewaEndpoint(resolvedSpace, '/publish-last-video');
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = token.toLowerCase().startsWith('bearer ') ? token : `Bearer ${token}`;
  }
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      title: String(title || '').trim() || undefined,
      description: String(description || '').trim() || undefined,
      uploadToFacebook: Boolean(uploadToFacebook),
      uploadToYoutube: Boolean(uploadToYoutube),
      schedule: Boolean(schedule),
      pageId: String(pageId || '').trim() || undefined,
      tags: ['iq', 'iq test', 'puzzle', 'brain teaser', 'loksewa', 'triangles', 'shorts'],
    }),
    signal: AbortSignal.timeout(5 * 60 * 1000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.detail || `Publish failed (HTTP ${res.status})`);
  }
  return { ok: true, endpoint, result: data };
}

export function getIqworksState(root) {
  const keyInfo = discoverGeminiApiKeys(root);
  const bank = loadCachedFirestoreIqBank(root);
  const savedHf = loadSavedHfConfig(root);
  return {
    ok: true,
    defaultSpaceUrl: savedHf.spaceUrl || DEFAULT_HF_SPACE_URL,
    hasSavedHfToken: Boolean(savedHf.bearerToken),
    engines: VALID_IQ_ENGINES,
    geminiKeyCount: (keyInfo.keys || []).length,
    referenceJob: REFERENCE_TRIANGLE_JOB,
    images: listIqImages(root),
    jobs: listIqJobs(root),
    videos: listIqVideos(root),
    firestoreBank: bank,
    hasSavedServiceAccount: fs.existsSync(firestoreServiceAccountPath(root)),
  };
}

// =============================================================================
// Loksewa Firestore IQ Importer (loksewa-35bf8 -> Topics/Aptitude Test/sets)
// =============================================================================

const LOKSEWA_FIREBASE_PROJECT = 'loksewa-35bf8';
const LOKSEWA_WEB_API_KEY = 'AIzaSyCRqsNzr1XREoqK_ch2LbGj-vCuBkxW_Vs';

function firestoreServiceAccountPath(root) {
  return path.join(iqworksRoot(root), '.firebase-sa.json');
}

function firestoreBankCachePath(root) {
  return path.join(iqworksRoot(root), 'firestore-iq-bank.json');
}

export function loadCachedFirestoreIqBank(root) {
  const p = firestoreBankCachePath(root);
  if (!fs.existsSync(p)) return { syncedAt: null, topic: 'Aptitude Test', sets: [], questions: [] };
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return { syncedAt: null, topic: 'Aptitude Test', sets: [], questions: [] };
  }
}

/**
 * Exact port of ImageGeneratorPage.parseQuestions() + Question constructor
 * from the Loksewa Flutter app (`loksewa-35bf8`).
 */
export function parseLoksewaQuestions(rawString, setName = '') {
  if (!rawString || typeof rawString !== 'string') return [];
  const chunks = rawString.split('question_');
  chunks.shift(); // remove leading text before first question_
  const results = [];

  for (let idx = 0; idx < chunks.length; idx++) {
    const chunk = chunks[idx];
    const parts = chunk.split('A_');
    if (parts.length < 2) continue;

    let text = parts[0].trim();
    const rawOpts = parts[1].split(/B_|C_|D_|E_/).map(o => o.trim());
    if (!rawOpts.length) continue;

    // Strip Classification_start ... Classification_end
    if (text.includes('Classification_start') && text.includes('Classification_end')) {
      const s = text.indexOf('Classification_start');
      const e = text.indexOf('Classification_end') + 'Classification_end'.length;
      text = (text.slice(0, s) + text.slice(e)).trim();
    }

    // Extract Explanation_ from last option
    let explanation = '';
    let explanationImageUrl = '';
    const lastIdx = rawOpts.length - 1;
    if (rawOpts[lastIdx].includes('Explanation_')) {
      const expIdx = rawOpts[lastIdx].indexOf('Explanation_');
      explanation = rawOpts[lastIdx].slice(expIdx + 'Explanation_'.length).trim();
      rawOpts[lastIdx] = rawOpts[lastIdx].slice(0, expIdx).trim();
      if (explanation.includes('image_type') && explanation.includes('image_end')) {
        const s = explanation.indexOf('image_type') + 'image_type'.length;
        const e = explanation.indexOf('image_end');
        if (e > s) {
          explanationImageUrl = explanation.slice(s, e).trim();
          explanation = explanation.replace(`image_type${explanationImageUrl}image_end`, '').trim();
        }
      }
      if (explanation.includes('data_type') && explanation.includes('data_end')) {
        const s = explanation.indexOf('data_type');
        const e = explanation.indexOf('data_end') + 'data_end'.length;
        explanation = (explanation.slice(0, s) + explanation.slice(e)).trim();
      }
    }

    // Extract image_type<URL>image_end (or image_type <URL> without image_end) from question text
    let imageUrl = '';
    if (text.includes('image_type') && text.includes('image_end')) {
      const s = text.indexOf('image_type') + 'image_type'.length;
      const e = text.indexOf('image_end');
      if (e > s) {
        imageUrl = text.slice(s, e).trim();
        text = text.replace(`image_type${imageUrl}image_end`, '').replace(/image_end/g, '').trim();
      }
    } else if (text.includes('image_type')) {
      const m = text.match(/image_type\s*(https?:\/\/\S+)/i);
      if (m) {
        imageUrl = m[1].trim();
        text = text.replace(m[0], '').trim();
      }
    }

    const correctAnswer = rawOpts[0] || '';
    const options = rawOpts.slice(0, 4).filter(Boolean);
    if (!options.length) continue;

    results.push({
      id: `${sanitizeId(setName || 'set', 'set')}_q${idx + 1}`,
      setName,
      index: idx + 1,
      text,
      imageUrl,
      options,
      correctAnswer,
      explanation,
      explanationImageUrl,
    });
  }
  return results;
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function getAccessTokenFromServiceAccount(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  }));
  const unsigned = `${header}.${claim}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  const sig = base64UrlEncode(signer.sign(sa.private_key));
  const jwt = `${unsigned}.${sig}`;

  const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(jwt)}`,
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || `Service account OAuth failed (HTTP ${res.status})`);
  }
  return data.access_token;
}

async function signInWithEmailPassword(email, password) {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(LOKSEWA_WEB_API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: String(email).trim(), password: String(password), returnSecureToken: true }),
      signal: AbortSignal.timeout(20_000),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.idToken) {
    throw new Error(data?.error?.message || `Firebase sign-in failed (HTTP ${res.status})`);
  }
  return data.idToken;
}

export async function fetchFirestoreIqQuestions(root, {
  serviceAccountJson = '',
  email = '',
  password = '',
  idToken = '',
  topic = 'Aptitude Test',
} = {}) {
  let bearer = String(idToken || '').trim();
  const saPath = firestoreServiceAccountPath(root);

  if (!bearer) {
    if (serviceAccountJson && String(serviceAccountJson).trim()) {
      const sa = typeof serviceAccountJson === 'string' ? JSON.parse(serviceAccountJson) : serviceAccountJson;
      if (!sa.client_email || !sa.private_key) {
        throw new Error('Invalid Firebase Service Account JSON (missing client_email or private_key).');
      }
      fs.mkdirSync(path.dirname(saPath), { recursive: true });
      fs.writeFileSync(saPath, JSON.stringify(sa, null, 2), 'utf8');
      bearer = await getAccessTokenFromServiceAccount(sa);
    } else if (email && password) {
      bearer = await signInWithEmailPassword(email, password);
    } else if (fs.existsSync(saPath)) {
      const sa = JSON.parse(fs.readFileSync(saPath, 'utf8'));
      bearer = await getAccessTokenFromServiceAccount(sa);
    } else {
      throw new Error('Provide either a Firebase Service Account JSON or your Loksewa app Email & Password to read Firestore.');
    }
  }

  const baseUrl = `https://firestore.googleapis.com/v1/projects/${LOKSEWA_FIREBASE_PROJECT}/databases/(default)/documents/Topics/${encodeURIComponent(topic)}/sets`;
  const allDocs = [];
  let pageToken = '';

  for (let page = 0; page < 30; page++) {
    const url = `${baseUrl}?pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${bearer}` },
      signal: AbortSignal.timeout(30_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `Firestore read failed (HTTP ${res.status})`);
    }
    if (Array.isArray(data.documents)) allDocs.push(...data.documents);
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  const sets = [];
  const questions = [];
  for (const doc of allDocs) {
    const docId = decodeURIComponent(String(doc.name || '').split('/').pop() || '');
    const fields = doc.fields || {};
    const role = fields.role?.stringValue || '';
    if (docId === 'अवर्गीकृत प्रश्नहरू' || role === 'holding') continue;
    const rawQ = fields.question?.stringValue || '';
    if (!rawQ) continue;
    const label = (fields.label?.stringValue || '').trim() || docId;
    const parsed = parseLoksewaQuestions(rawQ, label);
    if (parsed.length) {
      sets.push({ id: docId, label, count: parsed.length, withImages: parsed.filter(q => q.imageUrl).length });
      questions.push(...parsed);
    }
  }

  const bank = {
    syncedAt: new Date().toISOString(),
    topic,
    totalSets: sets.length,
    totalQuestions: questions.length,
    withImagesCount: questions.filter(q => q.imageUrl).length,
    sets,
    questions,
  };
  fs.mkdirSync(iqworksRoot(root), { recursive: true });
  fs.writeFileSync(firestoreBankCachePath(root), JSON.stringify(bank, null, 2), 'utf8');
  return { ok: true, bank };
}

export async function downloadIqImageFromUrl(root, { imageUrl = '', filename = '' }) {
  const urlStr = String(imageUrl || '').trim();
  if (!/^https?:\/\//i.test(urlStr)) {
    throw new Error('A valid http(s) imageUrl is required.');
  }
  const res = await fetch(urlStr, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) {
    throw new Error(`Failed to download image (HTTP ${res.status})`);
  }
  const ct = String(res.headers.get('content-type') || '').toLowerCase();
  const ext = ct.includes('jpeg') || ct.includes('jpg') ? 'jpg' : (ct.includes('webp') ? 'webp' : 'png');
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf || buf.length < 64) throw new Error('Downloaded image is empty.');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeBase = filename
    ? sanitizeId(filename.replace(/\.[^.]+$/, ''), 'fs-iq')
    : `fs_${stamp}_${randomUUID().slice(0, 4)}`;
  const finalName = `${safeBase}.${ext}`;
  const dir = iqworksImagesDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const outPath = path.join(dir, finalName);
  fs.writeFileSync(outPath, buf);
  return {
    name: finalName,
    url: `/projects/iqworks/images/${encodeURIComponent(finalName)}`,
    absPath: outPath,
    size: buf.length,
    mtimeMs: Date.now(),
  };
}

// =============================================================================
// HD Semantic SVG Upgrader (Image 2 -> Image 1) + Cloudinary + Safe Firestore Patch
// =============================================================================

const CLOUDINARY_CLOUD_NAME = 'dyhu4m36r';
const CLOUDINARY_UPLOAD_PRESET = 'flutter_migration';

function extractCleanSvg(rawText) {
  const s = String(rawText || '').trim();
  const match = s.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) throw new Error('AI response did not contain a valid <svg>...</svg> block.');
  let svg = match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*["'][^"']*["']/gi, '');
  if (!/xmlns\s*=/i.test(svg)) {
    svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg.trim();
}

export async function generateIqQuestionSvg(root, { imageName = '', question = '', options = [], correctAnswer = '' }) {
  const safeImg = sanitizeFileName(imageName || '');
  const imgPath = path.join(iqworksImagesDir(root), safeImg);
  if (!safeImg || !fs.existsSync(imgPath)) {
    throw new Error('Select or load a question image first.');
  }
  const origSize = fs.statSync(imgPath).size;
  const cleanQ = cleanQuestionText(question || '');
  const optList = Array.isArray(options) ? options.map(o => String(o).trim()).filter(Boolean) : [];
  const optSet = new Set(optList.map(o => o.replace(/[()]/g, '').toUpperCase()));
  const isChoiceStrip = (optSet.size >= 3 && [...optSet].every(x => ['1', '2', '3', '4'].includes(x)))
    || (optSet.size >= 3 && [...optSet].every(x => ['A', 'B', 'C', 'D'].includes(x)));

  const layoutGuidance = isChoiceStrip
    ? `LAYOUT (CRITICAL — 2-ROW IMAGE-1 STYLE):
- If the source image has a Problem Figure + 4 candidate choices (horizontal strip OR vertical layout):
  - Use viewBox="0 0 600 620" with a solid white <rect width="600" height="620" fill="#ffffff"/> background.
  - TOP ROW (centered, large & super crisp, e.g. x=150..450, y=25..325): redraw the Problem Figure with clean geometric primitives, crisp #111111 strokes (stroke-width="3.5"), and a bold crimson #e5242e "?" inside the missing box!
  - BOTTOM ROW (4 equally spaced square choice cards at y=385..535, width=124 each, x=30, 174, 318, 462): redraw choices (1), (2), (3), (4) in EXACT left-to-right order from the original image, with bold sans-serif numbers "1", "2", "3", "4" centered cleanly below each card at y=580 (font-size="28" font-weight="800" fill="#111111").
- If the source image has ONLY 4 choice figures (e.g. Odd One Out):
  - Use viewBox="0 0 600 240", draw the 4 crisp cards side-by-side with bold "1", "2", "3", "4" centered below each.`
    : `LAYOUT (SINGLE CRISP DIAGRAM):
- Use viewBox="0 0 600 440" with a solid white <rect width="600" height="440" fill="#ffffff"/> background.
- Center the entire geometric figure cleanly with generous margins (~40px), crisp #111111 strokes (stroke-width="3.5"), sharp geometric shapes (<line>, <rect>, <circle>, <polygon>, <path>), clean bold sans-serif numbers/letters, and a bold crimson #e5242e "?" if there is a missing value.`;

  const prompt = `You are a precision vector-graphics illustrator for an educational IQ app.
Redraw the attached low-resolution IQ question image as a RAZOR-SHARP, minimal, pure semantic <svg> (target 1–4 KB).

CONTEXT:
- Question: ${cleanQ || 'IQ visual puzzle'}
- Options: ${JSON.stringify(optList)} | Confirmed Answer: ${correctAnswer}

${layoutGuidance}

STRICT ACCURACY RULES:
1. Preserve EVERY SINGLE geometric detail, line, shading (black #111111 vs white #ffffff), dot, arrow, and number from the original image with 100% accuracy — NEVER invent, mirror, or swap any shape!
2. Use ONLY clean SVG primitives (<rect>, <circle>, <ellipse>, <polygon>, <line>, <path>, <text>, <g>). Use font-family="Arial, Helvetica, sans-serif".
3. Do NOT include any external images, scripts, filters, or markdown commentary.

Return ONLY the raw <svg xmlns="http://www.w3.org/2000/svg" ...>...</svg> markup.`;

  const rawText = await callGeminiApiWithImage(root, { prompt, imagePath: imgPath });
  const svg = extractCleanSvg(rawText);
  const svgBytes = Buffer.byteLength(svg, 'utf8');

  const svgDir = path.join(iqworksRoot(root), 'svgs');
  fs.mkdirSync(svgDir, { recursive: true });
  const base = sanitizeId(safeImg.replace(/\.[^.]+$/, ''), 'iq-svg');
  fs.writeFileSync(path.join(svgDir, `${base}.svg`), svg, 'utf8');

  return {
    ok: true,
    svg,
    svgBytes,
    origBytes: origSize,
    filename: `${base}.svg`,
  };
}

export async function uploadSvgAndUpdateFirestore(root, {
  svg = '',
  questionId = '',
  oldImageUrl = '',
  idToken = '',
  topic = 'Aptitude Test',
}) {
  const cleanSvg = extractCleanSvg(svg);
  const token = String(idToken || '').trim();
  if (!token) throw new Error('Google Sign-In token required. Click "Sync from Firestore" once to sign in.');

  // 1. Locate setId & oldImageUrl from local cached Firestore bank
  const bank = loadCachedFirestoreBank(root);
  const qEntry = (bank.questions || []).find(
    q => (questionId && q.id === questionId) || (oldImageUrl && q.imageUrl === oldImageUrl)
  );
  const targetOldUrl = String(oldImageUrl || qEntry?.imageUrl || '').trim();
  if (!targetOldUrl) {
    throw new Error('Original Firestore image URL not found for this question.');
  }
  const setObj = (bank.sets || []).find(s => s.label === qEntry?.setName || s.id === qEntry?.setName);
  const setId = setObj?.id || qEntry?.setName || '';
  if (!setId) {
    throw new Error('Could not resolve Firestore set document ID for this question.');
  }

  // 2. Upload crisp .svg to Cloudinary (unsigned preset flutter_migration)
  const form = new FormData();
  form.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
  const fname = `iq_hd_${sanitizeId(questionId || 'q')}_${Date.now().toString(36)}.svg`;
  form.append('file', new Blob([cleanSvg], { type: 'image/svg+xml' }), fname);

  const upRes = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(30_000),
  });
  const upData = await upRes.json().catch(() => ({}));
  if (!upRes.ok || !upData.secure_url) {
    throw new Error(`Cloudinary SVG upload failed: ${upData?.error?.message || upRes.status}`);
  }
  const svgUrl = String(upData.secure_url);
  // Backward-compatible 900px HD PNG rendered on-the-fly by Cloudinary from our master SVG!
  // Works on 100% of existing Play Store Android/iOS apps + Web + explanation-demo immediately.
  const hdPngUrl = svgUrl.replace('/upload/', '/upload/w_900,f_png/').replace(/\.svg$/i, '.png');

  // 3. Save local rollback backup BEFORE modifying Firestore
  const backupPath = path.join(iqworksRoot(root), 'svg-backups.json');
  let backups = [];
  if (fs.existsSync(backupPath)) {
    try { backups = JSON.parse(fs.readFileSync(backupPath, 'utf8')); } catch {}
  }
  backups.unshift({
    questionId: questionId || qEntry?.id || '',
    setId,
    setName: qEntry?.setName || setId,
    oldImageUrl: targetOldUrl,
    newImageUrl: hdPngUrl,
    svgUrl,
    svgBytes: Buffer.byteLength(cleanSvg, 'utf8'),
    updatedAt: new Date().toISOString(),
  });
  fs.writeFileSync(backupPath, JSON.stringify(backups, null, 2), 'utf8');

  // 4. Fetch Firestore set doc & replace ONLY this exact oldImageUrl inside fields.question.stringValue
  const docUrl = `https://firestore.googleapis.com/v1/projects/${LOKSEWA_FIREBASE_PROJECT_ID}/databases/(default)/documents/Topics/${encodeURIComponent(topic)}/sets/${encodeURIComponent(setId)}`;
  const getRes = await fetch(docUrl, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(25_000),
  });
  const docData = await getRes.json().catch(() => ({}));
  if (!getRes.ok || !docData?.fields?.question?.stringValue) {
    throw new Error(docData?.error?.message || `Could not read Firestore set "${setId}" (HTTP ${getRes.status})`);
  }
  const rawQuestionStr = docData.fields.question.stringValue;
  if (!rawQuestionStr.includes(targetOldUrl)) {
    throw new Error(`Original URL was not found in Firestore set "${setId}" (it may already have been updated).`);
  }
  const updatedQuestionStr = rawQuestionStr.split(targetOldUrl).join(hdPngUrl);

  const patchRes = await fetch(`${docUrl}?updateMask.fieldPaths=question`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        question: { stringValue: updatedQuestionStr },
      },
    }),
    signal: AbortSignal.timeout(25_000),
  });
  const patchData = await patchRes.json().catch(() => ({}));
  if (!patchRes.ok) {
    throw new Error(patchData?.error?.message || `Firestore update failed (HTTP ${patchRes.status})`);
  }

  // 5. Update local cached Firestore bank & re-download crisp HD image locally
  for (const q of bank.questions || []) {
    if (q.imageUrl === targetOldUrl) q.imageUrl = hdPngUrl;
  }
  fs.writeFileSync(firestoreBankCachePath(root), JSON.stringify(bank, null, 2), 'utf8');

  let localImage = null;
  try {
    localImage = await downloadIqImageFromUrl(root, { imageUrl: hdPngUrl, filename: questionId || qEntry?.id || 'iq_hd' });
  } catch {}

  return {
    ok: true,
    setId,
    svgUrl,
    hdPngUrl,
    oldImageUrl: targetOldUrl,
    localImage,
  };
}

export function listPendingSvgUpgrades(root) {
  const p = path.join(iqworksRoot(root), 'pending-svg-upgrades.json');
  if (!fs.existsSync(p)) return [];
  try {
    const arr = JSON.parse(fs.readFileSync(p, 'utf8'));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export async function applySvgBatchToFirestore(root, { setId = '', idToken = '' }) {
  const token = String(idToken || '').trim();
  if (!token) throw new Error('Google Sign-In token required.');
  const pendingPath = path.join(iqworksRoot(root), 'pending-svg-upgrades.json');
  const pending = listPendingSvgUpgrades(root);
  const batch = pending.find(b => b.setId === setId);
  if (!batch || !Array.isArray(batch.items) || !batch.items.length) {
    throw new Error(`No pending SVG upgrade batch found for "${setId}".`);
  }
  const topic = batch.topic || 'Aptitude Test';

  // 1. Fetch Firestore set document
  const docUrl = `https://firestore.googleapis.com/v1/projects/${LOKSEWA_FIREBASE_PROJECT_ID}/databases/(default)/documents/Topics/${encodeURIComponent(topic)}/sets/${encodeURIComponent(setId)}`;
  const getRes = await fetch(docUrl, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(25_000),
  });
  const docData = await getRes.json().catch(() => ({}));
  if (!getRes.ok || !docData?.fields?.question?.stringValue) {
    throw new Error(docData?.error?.message || `Could not read Firestore set "${setId}" (HTTP ${getRes.status})`);
  }

  let updatedQuestionStr = docData.fields.question.stringValue;
  const backupPath = path.join(iqworksRoot(root), 'svg-backups.json');
  let backups = [];
  if (fs.existsSync(backupPath)) {
    try { backups = JSON.parse(fs.readFileSync(backupPath, 'utf8')); } catch {}
  }

  let replacedCount = 0;
  let alreadyDoneCount = 0;
  const nowIso = new Date().toISOString();
  for (const item of batch.items) {
    const oldUrl = String(item.oldImageUrl || '').trim();
    const newUrl = String(item.newImageUrl || '').trim();
    if (!oldUrl || !newUrl) continue;
    if (updatedQuestionStr.includes(oldUrl)) {
      updatedQuestionStr = updatedQuestionStr.split(oldUrl).join(newUrl);
      replacedCount += 1;
      backups.unshift({
        questionId: item.questionId || '',
        setId,
        setName: batch.setName || setId,
        oldImageUrl: oldUrl,
        newImageUrl: newUrl,
        svgUrl: item.svgUrl || '',
        svgBytes: item.svgBytes || 0,
        updatedAt: nowIso,
      });
    } else if (updatedQuestionStr.includes(newUrl)) {
      alreadyDoneCount += 1;
    }
  }

  if (replacedCount === 0 && alreadyDoneCount === 0) {
    throw new Error(`None of the ${batch.items.length} original URLs were found in Firestore set "${setId}".`);
  }

  // 2. Save automatic rollback backup BEFORE patching Firestore
  fs.writeFileSync(backupPath, JSON.stringify(backups, null, 2), 'utf8');

  // 3. Patch Firestore once for the entire set
  if (replacedCount > 0) {
    const patchRes = await fetch(`${docUrl}?updateMask.fieldPaths=question`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          question: { stringValue: updatedQuestionStr },
        },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const patchData = await patchRes.json().catch(() => ({}));
    if (!patchRes.ok) {
      throw new Error(patchData?.error?.message || `Firestore batch update failed (HTTP ${patchRes.status})`);
    }
  }

  // 4. Update local cached Firestore bank & mark batch applied
  const urlMap = new Map(batch.items.map(it => [String(it.oldImageUrl || '').trim(), String(it.newImageUrl || '').trim()]));
  const bank = loadCachedFirestoreBank(root);
  for (const q of bank.questions || []) {
    if (urlMap.has(q.imageUrl)) {
      q.imageUrl = urlMap.get(q.imageUrl);
    }
  }
  fs.writeFileSync(firestoreBankCachePath(root), JSON.stringify(bank, null, 2), 'utf8');

  batch.applied = true;
  batch.appliedAt = nowIso;
  fs.writeFileSync(pendingPath, JSON.stringify(pending, null, 2), 'utf8');

  return {
    ok: true,
    setId,
    setName: batch.setName || setId,
    replacedCount,
    alreadyDoneCount,
    total: batch.items.length,
  };
}
