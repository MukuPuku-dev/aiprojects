import fs from 'node:fs';
import path from 'node:path';
import { callGeminiText } from './explainer-service.mjs';
import { loksewaImagesDir, sanitizeImageFile, sanitizeSetId } from './loksewa-service.mjs';

const UA = 'StoryStudioLoksewa/1.0 (https://github.com/mukeshpokharel; educational video studio)';

function cleanQuery(raw) {
  return String(raw || '')
    .replace(/["'`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

/**
 * Uses Gemini API to convert Nepali/English slide headings & narration into crisp
 * real-world public-archive / Google Images search queries.
 */
export async function suggestRealImageQueries({ title = '', slides = [] } = {}) {
  const list = (Array.isArray(slides) ? slides : []).map((sl, i) => ({
    index: i + 1,
    heading: String(sl?.heading || sl?.question || '').trim(),
    narration: String(sl?.narration || sl?.answer || '').trim().slice(0, 220),
    imagePrompt: String(sl?.imagePrompt || '').trim().slice(0, 140)
  }));

  if (!list.length) {
    throw new Error('At least one slide is required to suggest image search queries.');
  }

  const prompt = [
    `You help find REAL documentary/historical/editorial photographs from Wikimedia Commons, Wikipedia, Openverse, and Google Images for a short educational video.`,
    `Video Title: "${String(title || '').trim()}"`,
    `For EACH slide below, return:`,
    `- "query": a short, specific English search query (2 to 6 words) naming the real person, statue, temple, river, place, monument, coin, or historical subject to search in public archives (e.g. "Sankhadhar Sakhwa statue Kathmandu", "Bishnumati River Kathmandu Nepal", "Pashupatinath Temple Kathmandu").`,
    `- "fallbackQuery": a slightly broader 2-4 word real-world English query if the specific one has few results (e.g. "Kathmandu Durbar Square", "Nepal Sambat festival").`,
    `Rules:`,
    `- Use real proper nouns and real photographic subjects (NO AI prompt words like "ultra-realistic", "DSLR", "cinematic", "bokeh").`,
    `- Keep queries clean ASCII English so Wikimedia Commons and Openverse return rich results.`,
    `Return ONLY valid compact JSON (no markdown fences):`,
    `{"queries":[{"index":1,"query":"...","fallbackQuery":"..."}]}`,
    ``,
    `Slides:`,
    JSON.stringify(list)
  ].join('\n');

  const raw = await callGeminiText(prompt);
  const cleaned = String(raw || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/[\u201C\u201D]/g, '"')
    .trim();

  let parsed = null;
  const objMatch = cleaned.match(/\{[\s\S]*\}/);
  for (const cand of [objMatch ? objMatch[0] : cleaned, cleaned]) {
    try {
      parsed = JSON.parse(cand.replace(/,\s*([}\]])/g, '$1'));
      if (parsed) break;
    } catch { /* try next */ }
  }

  const aiList = Array.isArray(parsed?.queries)
    ? parsed.queries
    : (Array.isArray(parsed) ? parsed : []);

  const byIdx = new Map();
  aiList.forEach((it, i) => {
    byIdx.set(Number(it?.index) || (i + 1), it);
  });

  return list.map((sl, i) => {
    const found = byIdx.get(i + 1) || aiList[i] || {};
    const fallbackBase = cleanQuery(sl.heading || title || 'Nepal heritage');
    return {
      index: i + 1,
      query: cleanQuery(found.query) || fallbackBase,
      fallbackQuery: cleanQuery(found.fallbackQuery) || cleanQuery(title) || 'Nepal heritage'
    };
  });
}

async function fetchJsonSafe(url, timeoutMs = 15000) {
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': UA
      },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function searchWikimediaCommons(query, limit = 8) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${Math.min(15, limit * 2)}&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=480&format=json&origin=*`;
  const data = await fetchJsonSafe(url);
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
  const out = [];
  for (const p of pages) {
    const info = Array.isArray(p?.imageinfo) ? p.imageinfo[0] : null;
    if (!info) continue;
    const mime = String(info.mime || '').toLowerCase();
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(mime)) continue;
    const w = Number(info.width) || 0;
    const h = Number(info.height) || 0;
    if (w < 280 || h < 200) continue;
    const thumbUrl = info.thumburl || info.url;
    const fullUrl = info.url || thumbUrl;
    if (!thumbUrl || !fullUrl) continue;
    const license = info.extmetadata?.LicenseShortName?.value || 'Wikimedia Commons';
    out.push({
      source: 'Wikimedia',
      title: String(p.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, ''),
      thumbUrl,
      fullUrl,
      pageUrl: info.descriptionurl || '',
      width: w,
      height: h,
      license: String(license).replace(/<[^>]+>/g, '').trim()
    });
    if (out.length >= limit) break;
  }
  return out;
}

async function searchWikipediaImages(query, lang = 'en', limit = 5) {
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${Math.min(10, limit * 2)}&prop=pageimages&piprop=thumbnail|original&pithumbsize=480&format=json&origin=*`;
  const data = await fetchJsonSafe(url);
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
  const out = [];
  for (const p of pages) {
    const thumb = p?.thumbnail?.source;
    const orig = p?.original?.source || thumb;
    if (!thumb || !orig) continue;
    if (/\.svg(\?|$)/i.test(orig)) continue;
    const w = Number(p?.original?.width || p?.thumbnail?.width) || 0;
    const h = Number(p?.original?.height || p?.thumbnail?.height) || 0;
    if (w < 240 || h < 180) continue;
    out.push({
      source: lang === 'ne' ? 'Nepali Wiki' : 'Wikipedia',
      title: String(p.title || ''),
      thumbUrl: thumb,
      fullUrl: orig,
      pageUrl: `https://${lang}.wikipedia.org/?curid=${p.pageid}`,
      width: w,
      height: h,
      license: 'Wikipedia / CC'
    });
    if (out.length >= limit) break;
  }
  return out;
}

async function searchOpenverse(query, limit = 6) {
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=${Math.min(12, limit * 2)}`;
  const data = await fetchJsonSafe(url, 12000);
  const rows = Array.isArray(data?.results) ? data.results : [];
  const out = [];
  for (const r of rows) {
    const thumbUrl = r?.thumbnail || r?.url;
    const fullUrl = r?.url || thumbUrl;
    if (!thumbUrl || !fullUrl) continue;
    const w = Number(r?.width) || 0;
    const h = Number(r?.height) || 0;
    if (w && h && (w < 280 || h < 200)) continue;
    out.push({
      source: 'Openverse',
      title: String(r?.title || query),
      thumbUrl,
      fullUrl,
      pageUrl: r?.foreign_landing_url || '',
      width: w,
      height: h,
      license: String(r?.license || 'CC').toUpperCase()
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Searches Wikimedia Commons, English & Nepali Wikipedia, and Openverse in parallel
 * and returns deduplicated real, verified image candidates.
 */
export async function searchPublicArchiveImages(query, { fallbackQuery = '', limit = 12 } = {}) {
  const q1 = cleanQuery(query);
  const q2 = cleanQuery(fallbackQuery);
  if (!q1 && !q2) {
    throw new Error('A search query is required.');
  }

  const primary = q1 || q2;
  const [wikiEn, wikiNe, commons, openverse] = await Promise.all([
    searchWikipediaImages(primary, 'en', 4),
    searchWikipediaImages(primary, 'ne', 3),
    searchWikimediaCommons(primary, 8),
    searchOpenverse(primary, 6)
  ]);

  let combined = [...wikiEn, ...wikiNe, ...commons, ...openverse];

  // If primary query returned fewer than 4 results and we have a broader fallback, query fallback too
  if (combined.length < 4 && q2 && q2.toLowerCase() !== primary.toLowerCase()) {
    const [fbWiki, fbCommons, fbOpen] = await Promise.all([
      searchWikipediaImages(q2, 'en', 3),
      searchWikimediaCommons(q2, 6),
      searchOpenverse(q2, 4)
    ]);
    combined = [...combined, ...fbWiki, ...fbCommons, ...fbOpen];
  }

  const seen = new Set();
  const deduped = [];
  for (const item of combined) {
    const key = (item.fullUrl || item.thumbUrl || '').split('?')[0].toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
    if (deduped.length >= limit) break;
  }

  return {
    query: primary,
    fallbackQuery: q2,
    count: deduped.length,
    results: deduped
  };
}

/**
 * Downloads a verified remote image URL server-side (no CORS issues) and saves it
 * into `projects/loksewa-sheet/images/<setId>/<filename>`.
 */
export async function downloadAndSaveLoksewaImageUrl(root, setId, filename, imageUrl) {
  const safeSet = sanitizeSetId(setId);
  const safeFile = sanitizeImageFile(filename);
  const url = String(imageUrl || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    throw new Error('A valid http(s) image URL is required.');
  }

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': UA,
      Accept: 'image/avif,image/webp,image/apng,image/jpeg,image/png,*/*;q=0.8'
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(30000)
  });

  if (!res.ok) {
    throw new Error(`Could not download image (HTTP ${res.status}).`);
  }

  const ct = String(res.headers.get('content-type') || '').toLowerCase();
  if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) {
    throw new Error(`URL did not return an image (${ct}).`);
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf || buf.length < 1024) {
    throw new Error('Downloaded image is too small or empty.');
  }

  const dir = loksewaImagesDir(root, safeSet);
  fs.mkdirSync(dir, { recursive: true });
  const outPath = path.join(dir, safeFile);
  fs.writeFileSync(outPath, buf);

  return {
    name: safeFile,
    url: `/projects/loksewa-sheet/images/${encodeURIComponent(safeSet)}/${encodeURIComponent(safeFile)}`,
    size: buf.length,
    mtimeMs: Date.now()
  };
}
