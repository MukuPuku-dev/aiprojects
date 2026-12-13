import assert from 'node:assert/strict';
import path from 'node:path';
import {
  VIDEO_TEMPLATES,
  assembleProjectNotebooks,
  buildClaudeAdvicePrompt,
  buildGeminiPlanPrompt,
  buildGeminiVisualCodePrompt,
  buildSelectedReferencesBlock,
  deleteNotebookProject,
  extractBespokeJsFromText,
  listReferenceSources,
  saveNotebookProject,
} from './notebook-videos-service.mjs';

const ROOT = path.resolve('.');
assert.equal(VIDEO_TEMPLATES.length, 10, 'Expected 10 video generation templates');
assert.equal(VIDEO_TEMPLATES[0].id, 'cinema-kinetics-4k', 'Expected cinema-kinetics-4k as flagship #1 template');
assert.ok(VIDEO_TEMPLATES.some(t => t.id === 'flow-to-blender-remake' && t.usesFlowClips), 'Flow-to-Blender 3D Remake template present');
assert.ok(VIDEO_TEMPLATES.some(t => t.id === 'flow-hybrid-cinema' && t.usesFlowClips), 'Flow Hybrid template present');

const refs = listReferenceSources(ROOT);
assert.ok(refs.length >= 2, `Expected auto-discovered reference notebooks/playbooks, got ${refs.length}`);
assert.ok(refs.some(r => r.id === 'ref-mt-everest-4k-cinema-kinetics'), 'Expected Mt. Everest 4K Cinema Kinetics flagship reference');
assert.ok(refs.some(r => r.id === 'skill-colab-4k-documentary'), 'Expected 4K Documentary Playbook reference');
assert.ok(extractBespokeJsFromText('```javascript\nwindow.__BESPOKE_SCENES__ = { build(THREE, g){ return {}; }, update(){} };\n```').includes('__BESPOKE_SCENES__'));
assert.equal(extractBespokeJsFromText('```javascript\nfunction broken( { \n```'), '', 'Broken JS should be rejected safely');

const testId = '__smoke-test-notebook-video__';
try {
  const proj = saveNotebookProject(ROOT, {
    id: testId,
    topic: 'How the Library of Alexandria Actually Fell',
    title: 'The Library of Alexandria — What We Actually Lost',
    desiredMinutes: 12,
    templateId: 'threejs-editorial-4k',
    hybridEngine: 'threejs',
    resolution: '4K',
    includeFlowClips: true,
    flowClipCount: 4,
    builderEngine: 'hybrid',
    selectedReferences: [refs[0].id, refs[1].id],
    customReferences: [{ id: 'c1', label: 'Style Note', value: 'Use warm candlelit amber highlights and volumetric dust.' }],
    chapters: [
      { chapter: 1, title: '1. Cold Open', visualPlan: '3D Alexandria Harbor', keyMetric: '500,000 Scrolls', text: 'Two thousand years ago, a library tried to collect every book on Earth.' },
    ],
    flowClips: [
      { id: 'clip_01', chapter: 1, startOffsetSec: 6, durationSec: 5, placement: 'split-left', purpose: 'Ancient scholars in torchlight', prompt: 'Cinematic 16:9 shot of ancient scholars walking through marble columns of the Library of Alexandria at dusk' },
    ],
  });
  const refBlock = buildSelectedReferencesBlock(ROOT, proj);
  assert.ok(refBlock.includes('SELECTED REFERENCE NOTEBOOKS'), 'Reference block header missing');
  assert.ok(refBlock.includes('warm candlelit amber highlights'), 'Custom reference missing');
  assert.ok(buildClaudeAdvicePrompt(proj, ROOT).includes('3–10s'));
  assert.ok(buildGeminiPlanPrompt(proj, ROOT).includes('startOffsetSec'));
  assert.ok(buildGeminiVisualCodePrompt(proj, ROOT).includes('__BESPOKE_SCENES__'));

  // Generates & AST-validates all 3 notebooks with bespoke Three.js JS + 8x8 Flow clip compositor!
  const mockAiResponse = [
    '```json',
    JSON.stringify({
      accent: '#F59E0B',
      chapters: [{ chapter: 1, palette: ['#070504', '#22170C', '#F59E0B'], motif: 'orbit', kicker: 'ACT I', headline: '500,000 Scrolls', bullets: ['Ptolemaic Alexandria', 'Not one single fire', 'Herculaneum AI reading'] }],
    }),
    '```',
    '```javascript',
    'window.__BESPOKE_SCENES__ = { build(THREE, parent) { const m = new THREE.Mesh(new THREE.BoxGeometry(1,1,1), new THREE.MeshStandardMaterial({color:0xf59e0b})); parent.add(m); return { m }; }, update(ch, t, lt, st) { if (st.m) st.m.rotation.y = t * 0.4; } };',
    '```',
  ].join('\n');

  const built = assembleProjectNotebooks(ROOT, testId, mockAiResponse);
  assert.equal(built.assets.hasMainNotebook, true);
  assert.equal(built.assets.hasYouTubeUploader, true);
  assert.equal(built.assets.hasFacebookUploader, true);

  // Also verify AST-validated 4K Documentary Cinema Kinetics notebook (Real Photos + Flow AI Mix)
  const cinemaProj = saveNotebookProject(ROOT, {
    id: testId,
    templateId: 'cinema-kinetics-4k',
    imageSourceMode: 'mix',
    realImageCount: 14,
    flowImageCount: 10,
    cinemaImages: [
      { id: 'img_01', chapter: 1, source: 'real', motion: 'zoom-in', searchQuery: 'Bibliotheca Alexandrina Egypt', fallbackQuery: 'Alexandria Egypt', prompt: 'Ancient marble library interior', badge: 'ALEXANDRIA · 283 BCE' },
      { id: 'img_02', chapter: 1, source: 'flow', motion: 'pan-right', searchQuery: '', fallbackQuery: '', prompt: 'Ultra-realistic 16:9 IMAX shot of papyrus scrolls glowing in amber torchlight', badge: '' },
    ],
  });
  const cinemaPlanPrompt = buildGeminiPlanPrompt(cinemaProj, ROOT);
  assert.ok(cinemaPlanPrompt.includes('14 stills with "source": "real"'), 'Real photo count prompt missing');
  assert.ok(cinemaPlanPrompt.includes('10 stills with "source": "flow"'), 'Flow image count prompt missing');
  const builtCinema = assembleProjectNotebooks(ROOT, testId, '');
  assert.equal(builtCinema.assets.hasMainNotebook, true);
  console.log(`ALL NOTEBOOK VIDEOS TESTS PASSED ✓ (${refs.length} references discovered, Cinema Kinetics AST-verified)`);
} finally {
  deleteNotebookProject(ROOT, testId);
}
