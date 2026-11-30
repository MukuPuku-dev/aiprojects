"""
repace_audio.py  --  re-edit TTS narration using word-level timestamps.

Cuts the narration into sentences, trims TTS dead air, then rebuilds the
track with a pacing plan (tight inside a peak, a deliberate beat before each
rank card, a longer breath before the finale). Outputs:
  narration_edited.wav          new audio (24 kHz mono)
  timeline.json                 sentences + words remapped to NEW time, plus
                                the 'cards' list (rank cards) the renderer uses
"""
import json, re, sys
import numpy as np
from scipy.io import wavfile

WAV = sys.argv[1] if len(sys.argv) > 1 else "fourteen-eight-thousanders-narration.wav"
JSN = sys.argv[2] if len(sys.argv) > 2 else "fourteen-eight-thousanders-word-timestamps.json"
OUT_WAV, OUT_JSON = "narration_edited.wav", "timeline.json"

PAD_IN, PAD_OUT = 0.04, 0.10      # keep a little room around each cut
FADE = 0.012                      # 12 ms de-click fades
SPEED = {"hook": 1.00, "fact": 1.05, "rank": 1.00, "outro": 1.00}   # tempo (pitch-safe via ffmpeg later if wanted)

sr, audio = wavfile.read(WAV)
audio = audio.astype(np.float32) / 32768.0
d = json.load(open(JSN))
words = d["words"]

# ---------- 1. sentences ----------
sents, cur = [], []
for w in words:
    cur.append(w)
    if re.search(r"[.?!…]+$", w["word"]) and not re.match(r"^\d+:$", w["word"]):
        sents.append(cur); cur = []
if cur: sents.append(cur)

RANK = re.compile(r"^(\d{1,2}):$")
def kind(i, s):
    t = s[0]["word"]
    if RANK.match(t): return "rank"
    if s[0]["start"] > 238 or i >= len(sents) - 4: return "outro"
    if s[0]["start"] < 38.5: return "hook"
    return "fact"

# ---------- 2. pacing plan: gap BEFORE each sentence (seconds) ----------
def gap_before(prev_kind, k, text, idx):
    if idx == 0: return 0.25
    if k == "rank": return 0.75 if text.startswith("1:") is False else 1.4   # beat for the card + whoosh; bigger for Everest
    if prev_kind == "rank": return 0.20                                     # fact follows the title tightly
    if text.endswith("..."): return 0.30
    if k == "hook": return 0.38
    if k == "outro": return 0.45
    return 0.22

# ---------- 3. assemble ----------
out, t_cursor = [], 0.0
timeline, cards = [], []
prev_k = None
sil = lambda sec: np.zeros(int(sec * sr), dtype=np.float32)

def fade(x):
    n = min(int(FADE * sr), len(x) // 2)
    x[:n] *= np.linspace(0, 1, n); x[-n:] *= np.linspace(1, 0, n); return x

for i, s in enumerate(sents):
    k = kind(i, s)
    text = " ".join(w["word"] for w in s)
    g = gap_before(prev_k, k, text, i)
    out.append(sil(g)); t_cursor += g

    a = max(0, s[0]["start"] - PAD_IN); b = min(len(audio) / sr, s[-1]["end"] + PAD_OUT)
    seg = fade(audio[int(a * sr):int(b * sr)].copy())
    off = s[0]["start"] - a                       # where the first word sits inside the segment
    ratio = 1.0
    if SPEED[k] != 1.0:                           # fast & clean tempo change (no pitch shift) via phase-vocoder-free OLA
        import subprocess, tempfile, os
        with tempfile.TemporaryDirectory() as td:
            wavfile.write(f"{td}/i.wav", sr, (seg * 32767).astype(np.int16))
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", f"{td}/i.wav",
                            "-filter:a", f"atempo={SPEED[k]}", f"{td}/o.wav"], check=True)
            _, seg2 = wavfile.read(f"{td}/o.wav"); seg = seg2.astype(np.float32) / 32768.0
        ratio = 1.0 / SPEED[k]
    out.append(seg)

    ws = [{"word": w["word"],
           "start": round(t_cursor + (off + (w["start"] - s[0]["start"])) * ratio, 3),
           "end":   round(t_cursor + (off + (w["end"]   - s[0]["start"])) * ratio, 3)} for w in s]
    entry = {"i": i, "kind": k, "text": text, "start": ws[0]["start"], "end": ws[-1]["end"], "words": ws}
    timeline.append(entry)
    m = RANK.match(s[0]["word"])
    if m:
        cards.append({"rank": int(m.group(1)), "t": ws[0]["start"] - 0.35, "sentence": i})
    t_cursor += len(seg) / sr
    prev_k = k

out.append(sil(0.8)); t_cursor += 0.8
mix = np.concatenate(out)
mix = mix / max(1e-6, np.abs(mix).max()) * 0.97
wavfile.write(OUT_WAV, sr, (mix * 32767).astype(np.int16))
json.dump({"duration": round(len(mix) / sr, 3), "sr": sr, "sentences": timeline, "cards": cards},
          open(OUT_JSON, "w"), ensure_ascii=False, indent=1)
print(f"original {len(audio)/sr:.1f}s -> edited {len(mix)/sr:.1f}s | {len(timeline)} sentences | {len(cards)} rank cards")
