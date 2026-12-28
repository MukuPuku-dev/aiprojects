import fs from 'node:fs';
import path from 'node:path';

export function viralReelsRoot(root) {
  return path.join(root, 'projects', 'loksewa-sheet', 'viral-reels');
}

export function viralReelsEpisodesDir(root) {
  return path.join(viralReelsRoot(root), 'episodes');
}

export function viralReelsNotebooksDir(root) {
  return path.join(viralReelsRoot(root), 'notebooks');
}

export function viralReelsRendersDir(root) {
  return path.join(viralReelsRoot(root), 'renders');
}

export function slugifyEpisodeId(raw, fallback = 'viral_reel_ep') {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return s || `${fallback}_${Date.now()}`;
}

export function listViralReelEpisodes(root) {
  const dir = viralReelsEpisodesDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
  const out = [];
  for (const f of files) {
    try {
      const full = path.join(dir, f);
      const data = JSON.parse(fs.readFileSync(full, 'utf8'));
      const id = data.id || path.basename(f, '.json');
      const mp4Path = path.join(viralReelsRendersDir(root), id, `${id}.mp4`);
      const nbPath = path.join(viralReelsNotebooksDir(root), `${id}.ipynb`);
      out.push({
        id,
        file: `episodes/${f}`,
        lang: String(data.lang || 'ne').toLowerCase().startsWith('en') ? 'en' : 'ne',
        episode: Number(data.episode) || 0,
        title: data.title || id,
        seriesTag: data.seriesTag || '',
        brandName: data.brandName || 'लोकसेवा अभ्यास',
        theme: data.theme || 'himalayan-indigo',
        questionCount: Array.isArray(data.questions) ? data.questions.length : 0,
        hasPivot: Boolean(data.pivot && data.pivot.afterQuestion),
        status: data.status === 'made' ? 'made' : 'draft',
        madeAt: String(data.madeAt || ''),
        hasLocalMp4: fs.existsSync(mp4Path),
        localMp4Url: fs.existsSync(mp4Path) ? `/projects/loksewa-sheet/viral-reels/renders/${id}/${id}.mp4` : '',
        hasNotebook: fs.existsSync(nbPath),
      });
    } catch {
      // skip malformed file
    }
  }
  out.sort((a, b) => (a.episode || 999) - (b.episode || 999) || a.id.localeCompare(b.id));
  return out;
}

export function readViralReelEpisode(root, id) {
  const cleanId = slugifyEpisodeId(id);
  const full = path.join(viralReelsEpisodesDir(root), `${cleanId}.json`);
  if (!fs.existsSync(full)) return null;
  return JSON.parse(fs.readFileSync(full, 'utf8'));
}

export function saveViralReelEpisode(root, episode) {
  const dir = viralReelsEpisodesDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const cleanId = slugifyEpisodeId(episode?.id || episode?.title, 'ep_custom');
  const normalized = normalizeEpisodeObject({ ...episode, id: cleanId });
  const full = path.join(dir, `${cleanId}.json`);
  fs.writeFileSync(full, JSON.stringify(normalized, null, 2) + '\n', 'utf8');
  return {
    id: cleanId,
    file: `episodes/${cleanId}.json`,
    absPath: full,
    episode: normalized,
  };
}

export function setViralReelStatus(root, id, status) {
  const ep = readViralReelEpisode(root, id);
  if (!ep) return null;
  ep.status = status === 'made' ? 'made' : 'draft';
  ep.madeAt = ep.status === 'made' ? new Date().toISOString().slice(0, 10) : '';
  return saveViralReelEpisode(root, ep).episode;
}

export function deleteViralReelEpisode(root, id) {
  const cleanId = slugifyEpisodeId(id);
  const full = path.join(viralReelsEpisodesDir(root), `${cleanId}.json`);
  if (!fs.existsSync(full)) return false;
  fs.unlinkSync(full);
  return true;
}

export function normalizeEpisodeObject(ep = {}) {
  const questions = Array.isArray(ep.questions) ? ep.questions : [];
  const normQs = questions.map((q, idx) => {
    const opts = Array.isArray(q.options) ? q.options.map(o => String(o || '').trim()).filter(Boolean) : [];
    while (opts.length < 4) opts.push(`विकल्प ${opts.length + 1}`);
    const ci = Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < 4 ? q.correctIndex : 0;
    const rem = Array.isArray(q.remember)
      ? q.remember.map(r => String(r || '').trim()).filter(Boolean)
      : (q.remember ? [String(q.remember).trim()] : []);
    return {
      num: Number(q.num) || idx + 1,
      subtopic: String(q.subtopic || '').trim(),
      examTag: String(q.examTag || '').trim(),
      question: String(q.question || '').trim(),
      options: opts.slice(0, 4),
      correctIndex: ci,
      answerDisplay: String(q.answerDisplay || opts[ci] || '').trim(),
      remember: rem.length ? rem : ['यो प्रश्न लोकसेवा परीक्षाका लागि अत्यन्त महत्त्वपूर्ण छ।'],
    };
  });

  const brandName = String(ep.brandName || 'लोकसेवा अभ्यास').trim();
  const seriesTag = String(ep.seriesTag || ep.title || 'लोकसेवा अभ्यास · भाग १').trim();
  const hookCards = Array.isArray(ep.hook?.cards) && ep.hook.cards.length
    ? ep.hook.cards.map((c, idx) => ({
        role: c.role || (idx === 0 ? 'question' : idx === 1 ? 'context' : idx === 2 ? 'promise' : 'launch'),
        text: String(c.text || '').trim(),
        narration: String(c.narration || String(c.text || '').replace(/==/g, '')).trim(),
      }))
    : [
        { role: 'question', text: `==${seriesTag}== का सबैभन्दा झुक्याउने प्रश्न के हुन्?`, narration: `${seriesTag} का सबैभन्दा झुक्याउने प्रश्न के हुन्?` },
        { role: 'context', text: 'धेरै परीक्षार्थीले ==परीक्षा हलमा यहीँ गल्ती== गर्छन्।', narration: 'धेरै परीक्षार्थीले परीक्षा हलमा यहीँ गल्ती गर्छन्।' },
        { role: 'promise', text: `आज ==${normQs.length} महत्त्वपूर्ण लोकसेवा प्रश्न== अभ्यास गरौँ।`, narration: `आज ${normQs.length} महत्त्वपूर्ण लोकसेवा प्रश्न अभ्यास गरौँ।` },
        { role: 'launch', text: 'ल, सुरु गरौँ।', narration: 'ल, सुरु गरौँ।' },
      ];

  const outroCards = Array.isArray(ep.outro?.cards) && ep.outro.cards.length
    ? ep.outro.cards.map((c, idx) => ({
        role: c.role || (idx === 0 ? 'score' : idx === 1 ? 'comment' : idx === 2 ? 'follow' : 'thanks'),
        text: String(c.text || '').trim(),
        narration: String(c.narration || String(c.text || '').replace(/==/g, '')).trim(),
        ...(c.showChannelPill ? { showChannelPill: true } : {}),
      }))
    : [
        { role: 'score', text: `${normQs.length} मा ==कति सही भयो?==`, narration: `${normQs.length} मा कति सही भयो?` },
        { role: 'comment', text: 'आफ्नो स्कोर ==कमेन्टमा== लेख्नुहोला।', narration: 'आफ्नो स्कोर कमेन्टमा लेख्नुहोला।' },
        { role: 'follow', text: 'अर्को भिडियोमा अझै महत्त्वपूर्ण लोकसेवा प्रश्न लिएर आउनेछौँ, पेज ==फलो== गर्नुहोस्।', narration: 'अर्को भिडियोमा अझै महत्त्वपूर्ण लोकसेवा प्रश्न लिएर आउनेछौँ, पेज फलो गर्नुहोस्।', showChannelPill: true },
        { role: 'thanks', text: 'धन्यवाद।', narration: 'धन्यवाद।' },
      ];

  const pivot = ep.pivot && Number(ep.pivot.afterQuestion) > 0 && Array.isArray(ep.pivot.cards) && ep.pivot.cards.length
    ? {
        afterQuestion: Number(ep.pivot.afterQuestion),
        pill: String(ep.pivot.pill || 'लोकसेवामा सोधिएका प्रश्न').trim(),
        cards: ep.pivot.cards.map(c => ({
          text: String(c.text || '').trim(),
          narration: String(c.narration || String(c.text || '').replace(/==/g, '')).trim(),
          ...(c.badge ? { badge: String(c.badge).trim() } : {}),
        })),
      }
    : null;

  const validThemes = ['royal-cobalt', 'emerald-ivory', 'midnight-indigo', 'royal-plum', 'sunset-terracotta', 'graphite-mono', 'himalayan-indigo', 'editorial-sage', 'midnight-amber', 'classic-paper'];
  const lang = String(ep.lang || 'ne').toLowerCase().startsWith('en') ? 'en' : 'ne';
  return {
    id: slugifyEpisodeId(ep.id || ep.title, 'ep_custom'),
    lang,
    episode: Number(ep.episode) || 0,
    status: ep.status === 'made' ? 'made' : 'draft',
    madeAt: ep.status === 'made' ? String(ep.madeAt || '') : '',
    title: String(ep.title || seriesTag).trim(),
    brandName: String(ep.brandName || 'General Knowledge').trim(),
    seriesTag,
    theme: validThemes.includes(ep.theme) ? ep.theme : 'royal-cobalt',
    progressStyle: ep.progressStyle === 'dots' ? 'dots' : 'counter',
    voice: String(ep.voice || (lang === 'en' ? 'Aoede' : 'Kore')).trim(),
    playbackSpeed: Math.max(0.85, Math.min(1.35, Number(ep.playbackSpeed) || 1.04)),
    thinkingSeconds: Math.max(1.2, Math.min(5.0, Number(ep.thinkingSeconds) || 2.4)),
    ctaAction: String(ep.ctaAction || (lang === 'en' ? 'Follow' : 'फलो')).trim(),
    hook: {
      pill: String(ep.hook?.pill || `${brandName} · ${seriesTag}`).trim(),
      cards: hookCards,
    },
    pivot,
    questions: normQs,
    outro: {
      pill: String(ep.outro?.pill || `${seriesTag} · ${normQs.length} / ${normQs.length}`).trim(),
      cards: outroCards,
    },
  };
}

export function buildViralReelPrompt({
  topic = '',
  seriesTag = '',
  brandName = '',
  lang = 'ne',
  count = 10,
  formatMode = 'hybrid',
  hookStyle = 'binary-trap',
  customQuestionsText = '',
  theme = 'himalayan-indigo',
} = {}) {
  const isEn = String(lang || 'ne').toLowerCase().startsWith('en');
  const effBrand = brandName || (isEn ? 'Quiz Mastery' : 'लोकसेवा अभ्यास');
  const n = Math.max(3, Math.min(15, Number(count) || 10));
  const practiceCount = formatMode === 'hybrid' ? Math.max(1, Math.floor(n / 2)) : n;
  const examCount = formatMode === 'hybrid' ? n - practiceCount : 0;

  if (isEn) {
    const enHookGuide = {
      'binary-trap': 'Card 1: A binary trap question from one of the MCQs ("Which is X, ==A or B?=="). Card 2: Shocking trap warning ("==90% of people== pick the wrong one on the first try.").',
      'misconception': 'Card 1: A sharp direct question ("Who / Which actually ==does X?=="). Card 2: Instant ego-challenge ("If you said Y, ==you are wrong.==").',
      'negative-marking': 'Card 1: A 3-way confusion question ("Which one is X — ==A, B, or C?=="). Card 2: High-stakes hook ("One mix-up here costs you ==the whole point.==").',
      'series-callback': 'Card 1: A binary curiosity trap ("==A or B?=="). Card 2: Series callback ("Part 1 is already live on our page — don\'t miss it.").',
    }[hookStyle] || 'Card 1: High-curiosity trap question. Card 2: Misconception callout.';

    const enSource = customQuestionsText && customQuestionsText.trim()
      ? `\nUSE THESE EXACT USER-PROVIDED QUESTIONS:\n"""\n${customQuestionsText.trim()}\n"""\n`
      : `\nGENERATE ${n} 100% FACTUALLY VERIFIED VIRAL GLOBAL QUIZ MCQs ON TOPIC: "${topic || 'World Geography & General Knowledge'}".\n`;

    const enPivot = formatMode === 'hybrid'
      ? `\nHYBRID FORMAT:\n- Questions 1..${practiceCount}: Warm-up round (examTag: "").\n- Include "pivot": { "afterQuestion": ${practiceCount}, "pill": "Hard Mode · Q${practiceCount + 1} – Q${n}", "cards": [ { "text": "Warm-up done.", "narration": "Warm-up done." }, { "text": "Now the ==real brain-busters== that stump 90% of players.", "narration": "Now the real brain-busters that stump 90 percent of players." }, { "text": "Watch the ==difficulty tag== on screen.", "narration": "Watch the difficulty tag on screen.", "badge": "📌 Hard Mode" } ] }.\n- Questions ${practiceCount + 1}..${n}: Harder questions with crisp "examTag" (e.g. "Hard Mode", "Pro Level", "Expert Trap").\n`
      : `\nPURE QUIZ FORMAT: Set "pivot": null and "examTag": "" for all questions.\n`;

    return `You are an elite viral YouTube Shorts & Facebook Reels quiz scriptwriter for a global English audience.
Create ONE complete JSON episode for our 9:16 Viral Quiz Reel Studio.
${enSource}
SERIES TAG: "${seriesTag || topic || 'Brain Test · Part 1'}"
BRAND NAME: "${effBrand}"
THEME: "${theme}"
${enPivot}
VIRAL HOOK FORMULA (4 staggered cards):
- ${enHookGuide}
- Card 3: Clear value promise mentioning the exact count ("${n} rapid-fire questions in 3 minutes${examCount > 0 ? ` — ${practiceCount} warm-ups and ${examCount} hard traps` : ''}.").
- Card 4: "Let's begin."

HIGHLIGHTING RULE:
- Wrap the single most important phrase/number/fact in ==double equals== (e.g. "==longest river==" or "==206 bones==").
- Every question MUST have a crisp 1-2 sentence "remember" array teaching an unforgettable takeaway fact.
- Verify 100% factual accuracy and correctIndex (0..3).

RETURN ONLY RAW VALID JSON matching this exact schema:
{
  "id": "en_short_slug",
  "lang": "en",
  "title": "Episode Title",
  "brandName": "${effBrand}",
  "seriesTag": "${seriesTag || topic || 'Brain Test · Part 1'}",
  "theme": "${theme}",
  "progressStyle": "${formatMode === 'hybrid' ? 'dots' : 'counter'}",
  "voice": "Aoede",
  "playbackSpeed": 1.05,
  "thinkingSeconds": 2.3,
  "ctaAction": "Follow",
  "hook": { "pill": "${effBrand} · ${seriesTag || topic}", "cards": [ { "role": "question", "text": "...", "narration": "..." }, { "role": "context", "text": "...", "narration": "..." }, { "role": "promise", "text": "...", "narration": "..." }, { "role": "launch", "text": "Let's begin.", "narration": "Let's begin." } ] },
  "pivot": null,
  "questions": [ { "num": 1, "subtopic": "Short Tag", "examTag": "", "question": "Question with ==highlighted phrase==?", "options": ["Opt A", "Opt B", "Opt C", "Opt D"], "correctIndex": 0, "answerDisplay": "Opt A", "remember": ["Memorable fact with ==key highlight==."] } ],
  "outro": { "pill": "${seriesTag || topic} · ${n} / ${n}", "cards": [ { "role": "score", "text": "How many out of ${n} ==did you get?==", "narration": "How many out of ${n} did you get?" }, { "role": "comment", "text": "Drop your score ==in the comments.==", "narration": "Drop your score in the comments." }, { "role": "follow", "text": "Follow for the next ==daily brain challenge.==", "narration": "Follow for the next daily brain challenge.", "showChannelPill": true }, { "role": "thanks", "text": "Thank you!", "narration": "Thank you!" } ] }
}`;
  }

  brandName = effBrand;

  const hookGuide = {
    'binary-trap': 'Card 1: A binary trap question from one of the MCQs ("X कुन हो, ==A कि B?=="). Card 2: Exam-hall trap warning ("==शाखा अधिकृत / खरिदारको प्रश्नमा== यही विकल्पले झुक्याएको थियो।").',
    'misconception': 'Card 1: A crisp direct question ("X कसले गर्छ?"). Card 2: Instant misconception callout ("Y भन्नुभयो भने ==गलत==।").',
    'negative-marking': 'Card 1: A 3-way confusion question ("X कसको अधिकार हो, ==A, B कि C?=="). Card 2: Negative marking fear ("==तथ्य== याद छैन भने नम्बर गयो, अनि माथिबाट ==नेगेटिभ== पनि।").',
    'series-callback': 'Card 1: A binary curiosity question ("==A कि B?=="). Card 2: Friendly series callback ("यस शृङ्खलाको अघिल्लो भाग आइसकेको छ, हाम्रो पेजमा गएर हेर्न नभुल्नुहोला।").',
  }[hookStyle] || 'Card 1: High-curiosity trap question. Card 2: Misconception or exam-hall trap warning.';

  const sourceBlock = customQuestionsText && customQuestionsText.trim()
    ? `\nUSE THESE EXACT USER-PROVIDED QUESTIONS (preserve their facts, clean into crisp Nepali MCQ format, add ==highlights== and exam-gold 'remember' notes):\n"""\n${customQuestionsText.trim()}\n"""\n`
    : `\nGENERATE ${n} 100% FACTUALLY VERIFIED NEPAL LOKSEWA MCQs ON TOPIC: "${topic || 'नेपालको संविधान र सामान्य ज्ञान'}".\n`;

  const pivotBlock = formatMode === 'hybrid'
    ? `\nHYBRID FORMAT:\n- Questions 1..${practiceCount}: Practice questions (examTag: "").\n- Include a "pivot" object with afterQuestion: ${practiceCount}, pill: "लोकसेवामा सोधिएका प्रश्न · ${practiceCount + 1} – ${n}", and 3 cards: "अभ्यास सकियो।", "अब पालो लोकसेवाले ==परीक्षा हलमा== सोधेका प्रश्नहरूको।", "स्क्रिनमा ==तह र साल== हेर्नुहोस् है।" (with badge: "📌 तह · साल").\n- Questions ${practiceCount + 1}..${n}: Real past Nepal Loksewa exam questions with accurate "examTag" (e.g. "खरिदार २०८०", "नायब सुब्बा २०७९", "शाखा अधिकृत २०८०", "लुम्बिनी प्रदेश लोक सेवा आयोग २०८३").\n`
    : `\nPURE PRACTICE FORMAT:\n- Set "pivot": null.\n- Set "examTag": "" for all questions.\n`;

  return `You are an elite Nepal Loksewa viral Reels/Shorts scriptwriter.
Create ONE complete JSON episode for our 9:16 Viral Loksewa Quiz Reel Studio.
${sourceBlock}
SERIES TAG: "${seriesTag || topic || 'लोकसेवा अभ्यास · भाग १'}"
BRAND NAME: "${brandName}"
THEME: "${theme}"
${pivotBlock}
VIRAL HOOK FORMULA (CRITICAL — 4 staggered cards):
- ${hookGuide}
- Card 3: Clear value promise mentioning the exact count (${n} प्रश्न${examCount > 0 ? `, सुरुका ${practiceCount} अभ्यासका र बाँकी ${examCount} लोकसेवाले सोधिसकेका` : ''}).
- Card 4: "ल, सुरु गरौँ।"

HIGHLIGHTING RULE:
- Wrap the single most important phrase/keyword/date/article in ==double equals== (e.g. "==धारा ७१==" or "==कुन साल सुरु==").
- Use Nepali Devanagari script and Devanagari numerals (१, २, ३...) everywhere in display text!
- Every question MUST have a crisp, factual 1-2 sentence "remember" array ("याद राख्नुहोस्") teaching an extra exam-gold fact or comparison.
- Double-check EVERY date, constitutional article, and correctIndex (0..3) so there are ZERO factual errors!

RETURN ONLY RAW VALID JSON (no markdown fences, no commentary) matching this exact schema:
{
  "id": "ep_short_english_slug",
  "title": "Nepali Episode Title",
  "brandName": "${brandName}",
  "seriesTag": "${seriesTag || topic || 'लोकसेवा अभ्यास · भाग १'}",
  "theme": "${theme}",
  "progressStyle": "${formatMode === 'hybrid' ? 'dots' : 'counter'}",
  "voice": "Kore",
  "playbackSpeed": 1.04,
  "thinkingSeconds": 2.4,
  "ctaAction": "फलो",
  "hook": {
    "pill": "${brandName} · ${seriesTag || topic}",
    "cards": [
      { "role": "question", "text": "...", "narration": "..." },
      { "role": "context", "text": "...", "narration": "..." },
      { "role": "promise", "text": "...", "narration": "..." },
      { "role": "launch", "text": "ल, सुरु गरौँ।", "narration": "ल, सुरु गरौँ।" }
    ]
  },
  "pivot": ${formatMode === 'hybrid' ? `{ "afterQuestion": ${practiceCount}, "pill": "...", "cards": [ { "text": "...", "narration": "..." }, { "text": "...", "narration": "..." }, { "text": "...", "narration": "...", "badge": "📌 तह · साल" } ] }` : 'null'},
  "questions": [
    {
      "num": 1,
      "subtopic": "२-३ शब्दको उपशीर्षक",
      "examTag": "",
      "question": "प्रश्न ==मुख्य वाक्यांश== सहित?",
      "options": ["विकल्प १", "विकल्प २", "विकल्प ३", "विकल्प ४"],
      "correctIndex": 0,
      "answerDisplay": "विकल्प १",
      "remember": ["==मुख्य तथ्य== सहित याद राख्नुहोस् नोट।"]
    }
  ],
  "outro": {
    "pill": "${seriesTag || topic} · ${n} / ${n}",
    "cards": [
      { "role": "score", "text": "${n} मा ==कति सही भयो?==", "narration": "${n} मा कति सही भयो?" },
      { "role": "comment", "text": "आफ्नो स्कोर ==कमेन्टमा== लेख्नुहोला।", "narration": "आफ्नो स्कोर कमेन्टमा लेख्नुहोला।" },
      { "role": "follow", "text": "अर्को भिडियोमा अझै महत्त्वपूर्ण लोकसेवा प्रश्न लिएर आउनेछौँ, पेज ==फलो== गर्नुहोस्।", "narration": "अर्को भिडियोमा अझै महत्त्वपूर्ण लोकसेवा प्रश्न लिएर आउनेछौँ, पेज फलो गर्नुहोस्।", "showChannelPill": true },
      { "role": "thanks", "text": "धन्यवाद।", "narration": "धन्यवाद।" }
    ]
  }
}`;
}

export function extractJsonFromText(raw) {
  const s = String(raw || '').trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : s;
  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first === -1 || last === -1 || last <= first) {
    throw new Error('AI response did not contain a valid JSON object.');
  }
  return JSON.parse(candidate.slice(first, last + 1));
}

export function parseAndNormalizeViralReel(rawText, defaults = {}) {
  const parsed = typeof rawText === 'string' ? extractJsonFromText(rawText) : rawText;
  if (!parsed || !Array.isArray(parsed.questions) || !parsed.questions.length) {
    throw new Error('Generated JSON is missing a non-empty questions array.');
  }
  return normalizeEpisodeObject({
    ...defaults,
    ...parsed,
    id: parsed.id || defaults.id || slugifyEpisodeId(defaults.topic || parsed.title, 'ep_viral'),
  });
}

export function buildViralReelFactCheckPrompt(episode = {}) {
  const isEn = String(episode?.lang || 'ne').toLowerCase().startsWith('en');
  const keys = isEn ? ['A', 'B', 'C', 'D'] : ['क', 'ख', 'ग', 'घ'];
  const hookLines = (episode?.hook?.cards || []).map((c, i) => `  Hook ${i + 1}: ${String(c.text || '').replace(/==/g, '')}`).join('\n');
  const qLines = (episode?.questions || []).map((q, idx) => {
    const opts = (q.options || []).map((o, oi) => `${keys[oi] || oi}) ${o}`).join(' | ');
    const ansKey = keys[q.correctIndex] || '0';
    const rem = (q.remember || []).join(' ').replace(/==/g, '');
    return `Q${q.num || idx + 1}${q.examTag ? ` [${q.examTag}]` : ''}: ${String(q.question || '').replace(/==/g, '')}
  Options: ${opts}
  Marked Answer: ${ansKey}) ${q.answerDisplay || (q.options || [])[q.correctIndex] || ''}
  Remember Note: ${rem}`;
  }).join('\n\n');

  return `You are a strict, authoritative fact-checker for ${isEn ? 'global general knowledge quizzes' : 'Nepal Loksewa (Public Service Commission) exam quizzes'}.
Audit EVERY claim below: Hook cards, Question text, Options, Marked Answer (correctIndex 0..3), dates, constitutional articles, official measurements (e.g. DHM Nepal surveys, Constitution of Nepal 2072), and Remember notes.

EPISODE: ${episode.title || episode.id || 'Untitled'}
HOOK:
${hookLines}

QUESTIONS:
${qLines}

INSTRUCTIONS:
- Be rigorous! Flag ANY factual error, wrong correctIndex, outdated textbook number, wrong constitutional article, or misleading Remember note.
- Keep language matching the episode (${isEn ? 'English' : 'Nepali Devanagari for corrected text, concise Nepali or English for reason'}).
- When status is NOT "correct", provide the exact corrected fields (using ==highlight== markup for key phrases).
- RETURN ONLY RAW VALID JSON (no markdown fences, no extra prose):
{
  "overallStatus": "verified" | "issues_found",
  "summary": "1-2 sentence audit summary",
  "hookCheck": { "ok": true, "issue": "", "suggestedFix": "" },
  "results": [
    {
      "num": 1,
      "status": "correct" | "wrong" | "outdated" | "ambiguous",
      "reason": "Short factual verification or explanation of error",
      "correctedIndex": 0,
      "correctedQuestion": "",
      "correctedOptions": [],
      "correctedAnswerDisplay": "",
      "correctedRemember": []
    }
  ]
}`;
}

export function parseViralReelFactCheckResponse(rawText, episode = {}) {
  try {
    const parsed = extractJsonFromText(rawText);
    const results = Array.isArray(parsed.results) ? parsed.results : [];
    const issues = results.filter(r => String(r.status || 'correct').toLowerCase() !== 'correct');
    const hookIssue = parsed.hookCheck && parsed.hookCheck.ok === false;
    return {
      parsedOk: true,
      overallStatus: issues.length || hookIssue ? 'issues_found' : (parsed.overallStatus || 'verified'),
      summary: String(parsed.summary || (issues.length ? `Found ${issues.length} item(s) needing review.` : 'All questions verified.')).trim(),
      hookCheck: parsed.hookCheck || { ok: true, issue: '', suggestedFix: '' },
      results: results.map((r, i) => ({
        num: Number(r.num) || i + 1,
        status: String(r.status || 'correct').toLowerCase(),
        reason: String(r.reason || '').trim(),
        correctedIndex: Number.isInteger(r.correctedIndex) ? r.correctedIndex : null,
        correctedQuestion: String(r.correctedQuestion || '').trim(),
        correctedOptions: Array.isArray(r.correctedOptions) && r.correctedOptions.length === 4 ? r.correctedOptions.map(x => String(x || '').trim()) : [],
        correctedAnswerDisplay: String(r.correctedAnswerDisplay || '').trim(),
        correctedRemember: Array.isArray(r.correctedRemember) ? r.correctedRemember.map(x => String(x || '').trim()).filter(Boolean) : [],
      })),
    };
  } catch {
    return {
      parsedOk: false,
      overallStatus: 'review',
      summary: 'AI replied in plain text (see full report below).',
      hookCheck: { ok: true, issue: '', suggestedFix: '' },
      results: [],
      rawText: String(rawText || '').trim(),
    };
  }
}

export function buildAndSaveViralReelColabNotebook(root, episode) {
  const cleanId = slugifyEpisodeId(episode?.id, 'viral_reel');
  const titleNe = String(episode?.title || cleanId);
  const seriesTag = String(episode?.seriesTag || titleNe);
  const epRel = `episodes/${cleanId}.json`;
  const nbRel = `notebooks/${cleanId}.ipynb`;
  const nbDir = viralReelsNotebooksDir(root);
  fs.mkdirSync(nbDir, { recursive: true });
  const nbAbs = path.join(nbDir, `${cleanId}.ipynb`);

  const isEn = String(episode?.lang || 'ne').toLowerCase().startsWith('en');
  const cleanC = (s) => String(s || '').replace(/==/g, '').replace(/^[•·]\s*/, '').replace(/\s+/g, ' ').trim();
  const hook1 = cleanC(episode?.hook?.cards?.[0]?.text || titleNe);
  const hook2 = cleanC(episode?.hook?.cards?.[1]?.text || '');
  const qCount = Array.isArray(episode?.questions) ? episode.questions.length : 10;
  const brand = cleanC(episode?.brandName || 'General Knowledge');
  const caption = isEn
    ? `🔥 ${hook1}\n${hook2}\n\n🎯 ${seriesTag} — ${qCount} Rapid-Fire Questions!\n👇 How many out of ${qCount} did you get? Drop your score in the comments!\n👉 Follow ${brand} for daily quizzes.\n\n#GeneralKnowledge #QuizTime #Trivia #BrainTeaser #DidYouKnow #FacebookReels #Shorts`
    : `🔥 ${hook1}\n${hook2}\n\n🎯 ${seriesTag} — ${qCount} महत्त्वपूर्ण लोकसेवा प्रश्न!\n👇 ${qCount} मध्ये कति सही भयो? आफ्नो स्कोर कमेन्टमा लेख्नुहोला!\n👉 दैनिक लोकसेवा अभ्यासका लागि ${brand} पेज फलो गर्नुहोस्।\n\n#Loksewa #LoksewaNepal #LoksewaPreparation #NepalGK #Kharidar #Nasu #Adhikrit #GeneralKnowledge #FacebookReels`;

  const notebook = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      colab: {
        name: `${cleanId}.ipynb`,
        provenance: [],
        gpuType: 'T4',
      },
      kernelspec: {
        name: 'python3',
        display_name: 'Python 3',
      },
      language_info: { name: 'python' },
      accelerator: 'GPU',
    },
    cells: [
      {
        cell_type: 'markdown',
        metadata: {},
        source: [
          `# 🎯 Loksewa Viral Quiz Reel Studio — ${seriesTag}\n`,
          `## ${titleNe}\n\n`,
          'Click **Runtime → Run all** (with **T4 / L4 GPU** enabled) to:\n',
          '1. Pull the latest `aiprojects` repo & install Playwright Chromium + TTS fallback\n',
          '2. Synthesize **1-Shot Gemini TTS** (1 single API call for the entire episode) + procedural SFX & render **1080×1920 @ 60fps MP4** on GPU (`h264_nvenc`)\n',
          '3. Directly publish to your **Facebook Page (`Loksewa Automatic`)** via `MyDrive/TheSun4K/fb_credentials.json`, send to **Telegram**, and save to **Google Drive** (`/MyDrive/LoksewaViralReels/`)'
        ],
      },
      {
        cell_type: 'code',
        execution_count: null,
        metadata: {},
        outputs: [],
        source: [
          '#@title 1. Clone / Pull Repo & Install Dependencies (Run once per session)\n',
          'import os, subprocess\n\n',
          'REPO_URL = "https://github.com/MukuPuku-dev/aiprojects.git"\n',
          'REPO_DIR = "/content/aiprojects"\n',
          'if not os.path.exists(REPO_DIR):\n',
          '    subprocess.run(["git", "clone", "--depth", "1", REPO_URL, REPO_DIR], check=True)\n',
          'else:\n',
          '    subprocess.run(["git", "-C", REPO_DIR, "pull", "--ff-only"], check=True)\n\n',
          'subprocess.run(["pip", "install", "-q", "playwright", "requests", "edge-tts", "gtts"], check=True)\n',
          'subprocess.run(["playwright", "install", "chromium"], check=True)\n',
          'subprocess.run(["playwright", "install-deps", "chromium"], check=False)\n',
          'print("✅ Environment ready!")'
        ],
      },
      {
        cell_type: 'code',
        execution_count: null,
        metadata: {},
        outputs: [],
        source: [
          `#@title 2. Synthesize TTS + Render 1080×1920 60fps GPU MP4 (${cleanId})\n`,
          'import os, subprocess\n\n',
          `EPISODE_REL = "${epRel}"\n`,
          `EPISODE_ID = "${cleanId}"\n`,
          'FPS = 60 #@param {type:"integer"}\n',
          'REGEN_TTS = False #@param {type:"boolean"}\n\n',
          'REELS_DIR = "/content/aiprojects/projects/loksewa-sheet/viral-reels"\n',
          'OUT_MP4 = f"{REELS_DIR}/renders/{EPISODE_ID}/{EPISODE_ID}.mp4"\n',
          'cmd = ["python", "-u", f"{REELS_DIR}/render_viral_reel.py", "--episode", EPISODE_REL, "--out", OUT_MP4, "--fps", str(FPS)]\n',
          'if REGEN_TTS: cmd.append("--regen-tts")\n\n',
          'print("🚀 Running:", " ".join(cmd), flush=True)\n',
          'proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)\n',
          'for line in proc.stdout:\n',
          '    print(line, end="", flush=True)\n',
          'if proc.wait() != 0:\n',
          '    raise RuntimeError(f"render_viral_reel.py failed with exit code {proc.returncode}")\n',
          'print(f"🎉 Finished MP4: {OUT_MP4} ({os.path.getsize(OUT_MP4)/(1024*1024):.1f} MB)", flush=True)'
        ],
      },
      {
        cell_type: 'code',
        execution_count: null,
        metadata: {},
        outputs: [],
        source: [
          '#@title 3. Publish Directly to Facebook Page (Loksewa Automatic) + Save to Drive + Telegram\n',
          'import os, json, time, shutil, requests\n',
          'from google.colab import drive, files, userdata\n\n',
          'POST_TO_FACEBOOK = True #@param {type:"boolean"}\n',
          'FB_PAGE_MATCH = "Loksewa Automatic" #@param {type:"string"}\n',
          'FB_PAGE_PROFILE = "auto" #@param ["auto", "default", "page2"]\n',
          'FB_PUBLISHED = True #@param {type:"boolean"}\n',
          'SAVE_TO_DRIVE = True #@param {type:"boolean"}\n',
          'SEND_TO_TELEGRAM = True #@param {type:"boolean"}\n',
          'AUTO_DOWNLOAD = False #@param {type:"boolean"}\n\n',
          `VIDEO_TITLE = ${JSON.stringify(titleNe)}\n`,
          `VIDEO_CAPTION = ${JSON.stringify(caption)}\n`,
          'GRAPH_API_VERSION = "v21.0"\n',
          'CREDS_FILE = "/content/drive/MyDrive/TheSun4K/fb_credentials.json"\n\n',
          'if SAVE_TO_DRIVE or POST_TO_FACEBOOK:\n',
          '    if not os.path.ismount("/content/drive"):\n',
          '        drive.mount("/content/drive")\n\n',
          'if SAVE_TO_DRIVE:\n',
          '    DRIVE_DIR = "/content/drive/MyDrive/LoksewaViralReels"\n',
          '    os.makedirs(DRIVE_DIR, exist_ok=True)\n',
          `    DRIVE_MP4 = os.path.join(DRIVE_DIR, "${cleanId}.mp4")\n`,
          '    shutil.copy2(OUT_MP4, DRIVE_MP4)\n',
          '    print(f"☁️ Saved to Google Drive: {DRIVE_MP4}")\n\n',
          'if POST_TO_FACEBOOK:\n',
          '    assert os.path.exists(CREDS_FILE), f"Facebook credentials vault not found: {CREDS_FILE}"\n',
          '    raw_vault = json.load(open(CREDS_FILE, encoding="utf-8"))\n',
          '    pages = raw_vault.get("pages", {}) if isinstance(raw_vault.get("pages"), dict) else {"default": raw_vault}\n',
          '    chosen_key = None\n',
          '    chosen_name = ""\n',
          '    page_names = {}\n',
          '    target_norm = FB_PAGE_MATCH.strip().lower()\n',
          '    for pk, info in pages.items():\n',
          '        pid = str(info.get("page_id") or "").strip()\n',
          '        tok = str(info.get("page_access_token") or "").strip()\n',
          '        pname = str(info.get("name") or info.get("page_name") or "").strip()\n',
          '        if not pname and pid and tok:\n',
          '            try:\n',
          '                meta = requests.get(f"https://graph.facebook.com/{GRAPH_API_VERSION}/{pid}", params={"fields": "name", "access_token": tok}, timeout=15).json()\n',
          '                pname = str(meta.get("name") or "").strip()\n',
          '            except Exception:\n',
          '                pass\n',
          '        page_names[pk] = f"{pname or \'Unknown\'} ({pid})"\n',
          '        if FB_PAGE_PROFILE == "auto" and target_norm and target_norm in pname.lower():\n',
          '            chosen_key, chosen_name = pk, pname\n',
          '    print("📘 Pages in vault:", page_names)\n',
          '    if not chosen_key:\n',
          '        if FB_PAGE_PROFILE != "auto" and FB_PAGE_PROFILE in pages:\n',
          '            chosen_key = FB_PAGE_PROFILE\n',
          '            chosen_name = page_names.get(chosen_key, chosen_key)\n',
          '        else:\n',
          '            raise RuntimeError(f"Could not auto-match page \\"{FB_PAGE_MATCH}\\". Set FB_PAGE_PROFILE explicitly to one of: {list(pages.keys())}")\n',
          '    PAGE_ID = str(pages[chosen_key]["page_id"]).strip()\n',
          '    PAGE_ACCESS_TOKEN = str(pages[chosen_key]["page_access_token"]).strip()\n',
          '    print(f"📘 Publishing to Facebook Page \\"{chosen_name}\\" (profile={chosen_key}, id={PAGE_ID})...")\n',
          '    ENDPOINT = f"https://graph-video.facebook.com/{GRAPH_API_VERSION}/{PAGE_ID}/videos"\n',
          '    FILE_SIZE = os.path.getsize(OUT_MP4)\n',
          '    def fb_post(data, files_obj=None, retries=5):\n',
          '        for attempt in range(1, retries + 1):\n',
          '            try:\n',
          '                r = requests.post(ENDPOINT, data=data, files=files_obj, timeout=300)\n',
          '                j = r.json()\n',
          '                if r.ok and "error" not in j:\n',
          '                    return j\n',
          '                err = j.get("error", j)\n',
          '                print(f"  [Attempt {attempt}/{retries}] API error: {err}")\n',
          '                if isinstance(err, dict) and err.get("code") in (190, 200, 10):\n',
          '                    raise RuntimeError(f"Auth/Permission error: {err}")\n',
          '            except RuntimeError:\n',
          '                raise\n',
          '            except Exception as e:\n',
          '                print(f"  [Attempt {attempt}/{retries}] Network error: {e}")\n',
          '            if attempt == retries:\n',
          '                raise RuntimeError("Facebook upload failed after max retries.")\n',
          '            time.sleep(3 * attempt)\n',
          '    start_res = fb_post({"access_token": PAGE_ACCESS_TOKEN, "upload_phase": "start", "file_size": str(FILE_SIZE)})\n',
          '    sid = start_res["upload_session_id"]\n',
          '    fb_vid = start_res["video_id"]\n',
          '    off, end = int(start_res["start_offset"]), int(start_res["end_offset"])\n',
          '    with open(OUT_MP4, "rb") as fp:\n',
          '        chunk_i = 0\n',
          '        while off < FILE_SIZE:\n',
          '            chunk_i += 1\n',
          '            fp.seek(off)\n',
          '            chunk_bytes = fp.read(end - off)\n',
          '            res = fb_post({"access_token": PAGE_ACCESS_TOKEN, "upload_phase": "transfer", "upload_session_id": sid, "start_offset": str(off)}, files_obj={"video_file_chunk": ("chunk.mp4", chunk_bytes, "application/octet-stream")})\n',
          '            off, end = int(res["start_offset"]), int(res["end_offset"])\n',
          '            print(f"  [FB] Uploaded {(off * 100 / FILE_SIZE):5.1f}% (chunk {chunk_i})", flush=True)\n',
          '    fb_post({"access_token": PAGE_ACCESS_TOKEN, "upload_phase": "finish", "upload_session_id": sid, "title": VIDEO_TITLE, "description": VIDEO_CAPTION, "published": "true" if FB_PUBLISHED else "false"})\n',
          '    print(f"🎉 [FACEBOOK PUBLISHED] Video ID: {fb_vid}")\n',
          '    print(f"🔗 URL: https://www.facebook.com/{PAGE_ID}/videos/{fb_vid}/")\n',
          '    for chk in range(1, 12):\n',
          '        st = requests.get(f"https://graph.facebook.com/{GRAPH_API_VERSION}/{fb_vid}", params={"fields": "status,published,permalink_url", "access_token": PAGE_ACCESS_TOKEN}, timeout=30).json()\n',
          '        vstat = (st.get("status") or {}).get("video_status", "unknown")\n',
          '        print(f"  [Check {chk:02d}] video_status={vstat} | published={st.get(\'published\')}", flush=True)\n',
          '        if vstat in ("ready", "error"):\n',
          '            if st.get("permalink_url"):\n',
          '                print("  🔗 Live Permalink: https://www.facebook.com" + st["permalink_url"])\n',
          '            break\n',
          '        time.sleep(8)\n\n',
          'if SEND_TO_TELEGRAM:\n',
          '    tg_token = os.environ.get("TELEGRAM_BOT_TOKEN") or ""\n',
          '    tg_chat = os.environ.get("TELEGRAM_CHAT_ID") or ""\n',
          '    try:\n',
          '        if not tg_token: tg_token = userdata.get("TELEGRAM_BOT_TOKEN") or ""\n',
          '        if not tg_chat: tg_chat = userdata.get("TELEGRAM_CHAT_ID") or ""\n',
          '    except Exception:\n',
          '        pass\n',
          '    if tg_token and tg_chat:\n',
          '        print("✈️ Sending MP4 directly to Telegram...")\n',
          '        with open(OUT_MP4, "rb") as vf:\n',
          '            r = requests.post(\n',
          '                f"https://api.telegram.org/bot{tg_token}/sendVideo",\n',
          '                data={"chat_id": tg_chat, "caption": VIDEO_CAPTION[:1024], "supports_streaming": True},\n',
          '                files={"video": (os.path.basename(OUT_MP4), vf, "video/mp4")},\n',
          '                timeout=300,\n',
          '            )\n',
          '        print("✈️ Telegram response:", r.status_code, r.text[:300])\n',
          '    else:\n',
          '        print("⚠️ Add TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID in Colab Secrets (🔑 left sidebar) to auto-send.")\n\n',
          'print("\\n📋 Title:\\n", VIDEO_TITLE)\n',
          'print("\\n📋 Caption:\\n", VIDEO_CAPTION)\n',
          'if AUTO_DOWNLOAD:\n',
          '    files.download(OUT_MP4)'
        ],
      },
    ],
  };

  fs.writeFileSync(nbAbs, JSON.stringify(notebook, null, 2) + '\n', 'utf8');
  const githubRepo = 'MukuPuku-dev/aiprojects';
  const colabUrl = `https://colab.research.google.com/github/${githubRepo}/blob/main/projects/loksewa-sheet/viral-reels/${nbRel}`;
  return {
    notebookRel: nbRel,
    notebookAbs: nbAbs,
    colabUrl,
    episodeId: cleanId,
  };
}
