"""compose.py <aspect 4x5|16x9>
Needs: timeline.json, narration_edited.wav, frames/<rank>/f_*.png (from blender_scene.py),
       optional music.mp3 (any royalty-free track) and intro/ stock clips.
Makes: whoosh SFX, word-highlight captions + rank cards (ASS), ducked music, final mp4."""
import json, sys, subprocess, numpy as np, os
from scipy.io import wavfile
from peaks import PEAKS
A = sys.argv[1]; W, H = {"16x9": (1920, 1080), "4x5": (1080, 1350)}[A]
T = json.load(open("timeline.json")); D = T["duration"]; FPS = 24
cards = sorted(T["cards"], key=lambda c: c["t"])

# ---- clip schedule: peak N plays from its card to the next card; hook before 14; Everest to the end ----
sched = [(0, "hook", 0.0, cards[0]["t"])] + [(c["rank"], "peak", c["t"], (cards[i+1]["t"] if i+1 < len(cards) else D)) for i, c in enumerate(cards)]
json.dump(sched, open(f"schedule_{A}.json", "w"), indent=1)   # blender clip lengths = end-start (render those, in this order)

# ---- SFX: whoosh at each card + low boom on Everest ----
sr = 24000; sfx = np.zeros(int(D * sr), "float32")
def whoosh(t, dur=.7, g=.5):
    n = int(dur * sr); x = np.random.randn(n).astype("float32")
    from scipy.signal import butter, lfilter
    env = np.sin(np.linspace(0, np.pi, n)) ** 2
    for i in range(0, n, 512):                          # sweeping low-pass
        f = 300 + 5000 * (i / n); b, a = butter(2, f / (sr / 2)); x[i:i+512] = lfilter(b, a, x[i:i+512])
    s = int(t * sr); sfx[s:s+n] += (x * env * g)[:len(sfx) - s]
for c in cards: whoosh(max(0, c["t"] - .05), g=.6 if c["rank"] != 1 else .9)
wavfile.write("sfx.wav", sr, (np.clip(sfx, -1, 1) * 32767).astype("int16"))

# ---- ASS: karaoke-style word captions + rank cards ----
def ts(t): h, r = divmod(t, 3600); m, s = divmod(r, 60); return f"{int(h)}:{int(m):02d}:{s:05.2f}"
cap_y = int(H * (0.80 if A == "16x9" else 0.74)); fs = 64 if A == "16x9" else 74
ass = [f"[Script Info]\nPlayResX: {W}\nPlayResY: {H}\nScaledBorderAndShadow: yes\n[V4+ Styles]\n"
       "Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n"
       f"Style: Cap,DejaVu Sans,{fs},&H00FFFFFF,&H0000C8FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,5,2,2,60,60,{H-cap_y},1\n"
       f"Style: Num,DejaVu Sans,{int(H*.20)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,6,3,7,60,0,0,1\n"
       f"Style: Name,DejaVu Sans,{int(H*.062)},&H0000C8FF,&H0000C8FF,&H00000000,&H00000000,-1,0,0,0,100,100,2,0,1,4,2,7,70,0,0,1\n"
       f"Style: Sub,DejaVu Sans,{int(H*.032)},&H00E6E6E6,&H00E6E6E6,&H00000000,&H00000000,0,0,0,0,100,100,1,0,1,3,1,7,72,0,0,1\n"
       "[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text"]
for s in T["sentences"]:
    ws = s["words"]
    for k in range(0, len(ws), 4):                       # 4-word chunks, current word pops in yellow
        ch = ws[k:k+4]; end = (ws[k+4]["start"] if k+4 < len(ws) else ch[-1]["end"] + .15)
        txt = "".join("{\\kf%d}%s " % (max(1, round((w["end"] - w["start"]) * 100)), w["word"].upper()) for w in ch)
        ass.append(f"Dialogue: 0,{ts(ch[0]['start'])},{ts(end)},Cap,,0,0,0,,{{\\fad(80,60)\\t(0,120,\\fscx108\\fscy108)\\t(120,240,\\fscx100\\fscy100)}}{txt.strip()}")
for c in cards:
    n, lat_n, *_ = PEAKS[c["rank"]][0], 0
    name, _, _, hgt, yr, where, _ = PEAKS[c["rank"]]; t0, t1 = c["t"] + .35, c["t"] + 5.2
    x = int(W * .06); y = int(H * .08)
    ass.append(f"Dialogue: 1,{ts(t0)},{ts(t1)},Num,,0,0,0,,{{\\pos({x},{y})\\fad(150,400)\\t(0,350,\\fscx100)\\move({x-80},{y},{x},{y},0,350)}}#{c['rank']}")
    ass.append(f"Dialogue: 1,{ts(t0+.1)},{ts(t1)},Name,,0,0,0,,{{\\pos({x+8},{y+int(H*.19)})\\fad(150,400)}}{name.upper()}")
    ass.append(f"Dialogue: 1,{ts(t0+.2)},{ts(t1)},Sub,,0,0,0,,{{\\pos({x+8},{y+int(H*.27)})\\fad(150,400)}}{hgt:,} m  •  {where}  •  first climbed {yr}")
open(f"cap_{A}.ass", "w").write("\n".join(ass))

# ---- video: concat Blender frame sequences (supports fast JPG or PNG, auto-scales to WxH) ----
inputs, parts = [], []
for i, (rank, kind, a, b) in enumerate(sched):
    src = f"frames/{rank}"; dur = b - a
    ext = "jpg" if os.path.exists(f"{src}/f_0001.jpg") else "png"
    inputs += ["-framerate", str(FPS), "-i", f"{src}/f_%04d.{ext}"]
    parts.append(f"[{i}:v]hqdn3d=1.5:1.5:4:4,scale={W}:{H}:flags=lanczos,trim=duration={dur:.3f},setpts=PTS-STARTPTS,fade=in:0:8,fade=out:st={dur-.25:.3f}:d=0.25[v{i}]")
fc = ";".join(parts) + ";" + "".join(f"[v{i}]" for i in range(len(sched))) + f"concat=n={len(sched)}:v=1:a=0,format=yuv420p[vp];[vp]ass=cap_{A}.ass[vv]"
# audio: voice + sfx + (optional) music ducked under the voice
ai = ["-i", "narration_edited.wav", "-i", "sfx.wav"]; idx = len(sched)
if os.path.exists("music.mp3"):
    ai += ["-stream_loop", "-1", "-i", "music.mp3"]
    af = f"[{idx+2}:a]volume=0.22,atrim=0:{D}[m];[m][{idx}:a]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[md];[{idx}:a][{idx+1}:a][md]amix=inputs=3:duration=first:normalize=0[aa]"
else:
    af = f"[{idx}:a][{idx+1}:a]amix=inputs=2:duration=first:normalize=0[aa]"

out_mp4 = f"fourteen_8000ers_{A}.mp4"
try:
    subprocess.run(["ffmpeg", "-y", *inputs, *ai, "-filter_complex", fc + ";" + af, "-map", "[vv]", "-map", "[aa]",
                    "-c:v", "h264_nvenc", "-preset", "p4", "-cq", "19", "-c:a", "aac", "-b:a", "192k",
                    out_mp4], check=True)
except subprocess.CalledProcessError:
    subprocess.run(["ffmpeg", "-y", *inputs, *ai, "-filter_complex", fc + ";" + af, "-map", "[vv]", "-map", "[aa]",
                    "-c:v", "libx264", "-crf", "18", "-preset", "veryfast", "-c:a", "aac", "-b:a", "192k",
                    out_mp4], check=True)
