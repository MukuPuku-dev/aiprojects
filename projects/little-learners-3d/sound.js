// Playful Web Audio API sound effects + bilingual SpeechSynthesis for a 4-year-old

let audioCtx = null;
let muted = false;

function getCtx() {
  if (muted) return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function setMuted(val) {
  muted = Boolean(val);
  if (muted && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function isMuted() {
  return muted;
}

function playTone(freq, startOffset, duration, type = 'sine', peakGain = 0.18, endFreq = null) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
  }
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(peakGain, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playTapChime(index = 0) {
  // Pentatonic xylophone scale so every tap sounds musical and joyful
  const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
  const f = scale[Math.abs(index) % scale.length];
  playTone(f, 0, 0.24, 'triangle', 0.2);
  playTone(f * 2, 0, 0.14, 'sine', 0.07);
}

export function playCelebrateFanfare() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((f, i) => {
    playTone(f, i * 0.085, 0.34, 'triangle', 0.22);
    playTone(f * 1.5, i * 0.085 + 0.02, 0.18, 'sine', 0.08);
  });
}

export function playGentleBoing() {
  // Soft friendly rubbery boing — never harsh or scary for a 4-year-old
  playTone(320, 0, 0.16, 'sine', 0.15, 220);
  playTone(230, 0.13, 0.18, 'sine', 0.12, 270);
}

export function playAnimalSound(animalId) {
  switch (animalId) {
    case 'bird':
      playTone(1350, 0, 0.09, 'sine', 0.16, 1850);
      playTone(1500, 0.12, 0.11, 'sine', 0.16, 2100);
      break;
    case 'pig':
      playTone(190, 0, 0.12, 'sawtooth', 0.09, 270);
      playTone(180, 0.15, 0.14, 'sawtooth', 0.09, 250);
      break;
    case 'cat':
      playTone(620, 0, 0.18, 'triangle', 0.15, 860);
      playTone(860, 0.18, 0.22, 'triangle', 0.13, 520);
      break;
    case 'bear':
      playTone(170, 0, 0.24, 'triangle', 0.16, 130);
      playTone(150, 0.2, 0.2, 'sine', 0.12, 185);
      break;
    case 'tiger':
      playTone(240, 0, 0.22, 'sawtooth', 0.09, 145);
      playTone(190, 0.18, 0.24, 'triangle', 0.14, 120);
      break;
    case 'lion':
      playTone(210, 0, 0.28, 'sawtooth', 0.1, 120);
      playTone(165, 0.2, 0.3, 'triangle', 0.15, 105);
      break;
    case 'mouse':
      playTone(1600, 0, 0.07, 'sine', 0.14, 2300);
      playTone(1700, 0.1, 0.07, 'sine', 0.14, 2400);
      break;
    default:
      playTapChime(2);
  }
}

export function speakText(text, lang = 'en') {
  if (muted || !('speechSynthesis' in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(String(text));
    const voices = window.speechSynthesis.getVoices() || [];
    if (lang === 'ne') {
      const neVoice = voices.find(v => /^ne\b/i.test(v.lang))
        || voices.find(v => /^hi\b/i.test(v.lang))
        || voices.find(v => /nepali|hindi|india/i.test(v.name));
      if (neVoice) utter.voice = neVoice;
      utter.lang = neVoice?.lang || 'ne-NP';
      utter.rate = 0.88;
      utter.pitch = 1.15;
    } else {
      const enVoice = voices.find(v => /^en-US/i.test(v.lang) && /female|zira|samantha|google/i.test(v.name))
        || voices.find(v => /^en/i.test(v.lang));
      if (enVoice) utter.voice = enVoice;
      utter.lang = enVoice?.lang || 'en-US';
      utter.rate = 0.9;
      utter.pitch = 1.18;
    }
    window.speechSynthesis.speak(utter);
  } catch {}
}
