import assert from 'node:assert/strict';
import path from 'node:path';
import {
  VIDEO_TEMPLATES,
  assembleProjectNotebooks,
  buildClaudeAdvicePrompt,
  buildGeminiPlanPrompt,
  deleteNotebookProject,
  saveNotebookProject,
} from './notebook-videos-service.mjs';

const ROOT = path.resolve('.');
assert.equal(VIDEO_TEMPLATES.length, 9, 'Expected 9 video generation templates');
assert.ok(VIDEO_TEMPLATES.some(t => t.id === 'flow-to-blender-remake' && t.usesFlowClips), 'Flow-to-Blender 3D Remake template present');
assert.ok(VIDEO_TEMPLATES.some(t => t.id === 'flow-hybrid-cinema' && t.usesFlowClips), 'Flow Hybrid template present');

const testId = '__smoke-test-notebook-video__';
try {
  const proj = saveNotebookProject(ROOT, {
    id: testId,
    topic: 'How the Library of Alexandria Actually Fell',
    title: 'The Library of Alexandria — What We Actually Lost',
    desiredMinutes: 12,
    templateId: 'flow-hybrid-cinema',
    hybridEngine: 'threejs',
    resolution: '4K',
    chapters: [
      { chapter: 1, title: '1. Cold Open', visualPlan: '3D Alexandria Harbor', keyMetric: '500,000 Scrolls', text: 'Two thousand years ago, a library tried to collect every book on Earth.' },
    ],
    flowClips: [
      { id: 'clip_01', chapter: 1, durationSec: 6, placement: 'full-bleed', purpose: 'Ancient scholars in torchlight', prompt: 'Cinematic 16:9 shot of ancient scholars walking through marble columns of the Library of Alexandria at dusk' },
    ],
  });
  assert.ok(buildClaudeAdvicePrompt(proj).includes('flow-hybrid-cinema'));
  assert.ok(buildGeminiPlanPrompt(proj).includes('flowClips'));

  // Generates & AST-validates all 3 notebooks (Main 4K Colab + YouTube Uploader + Facebook Uploader)!
  const built = assembleProjectNotebooks(ROOT, testId, JSON.stringify({
    accent: '#F59E0B',
    chapters: [{ chapter: 1, palette: ['#070504', '#22170C', '#F59E0B'], motif: 'orbit', kicker: 'ACT I', headline: '500,000 Scrolls', bullets: ['Ptolemaic Alexandria', 'Not one single fire', 'Herculaneum AI reading'] }],
  }));
  assert.equal(built.assets.hasMainNotebook, true);
  assert.equal(built.assets.hasYouTubeUploader, true);
  assert.equal(built.assets.hasFacebookUploader, true);
  console.log('ALL NOTEBOOK VIDEOS TESTS PASSED ✓');
} finally {
  deleteNotebookProject(ROOT, testId);
}
