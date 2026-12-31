"""Generate 12-minute 6-Act Gemini TTS narration + exact word-level timestamps + SRT
for 'Black Holes: The Universe's Ultimate Paradox (4K)'.
"""
import base64
import json
import os
import re
import subprocess
import time
from difflib import SequenceMatcher
import requests

OUT_DIR = os.path.dirname(os.path.abspath(__file__))
CH_DIR = os.path.join(OUT_DIR, "chunks_audio")
os.makedirs(CH_DIR, exist_ok=True)

GEMINI_TTS_URL = os.environ.get("GEMINI_TTS_URL", "https://mukeshpokharel-testing.hf.space/geminitts").strip()
VOICE = "Charon"
PAUSE_SEC = 0.70

# 6 Acts, 18 Scenes (~1,800 words -> ~11.5 to 12.5 minutes at measured documentary pace)
ACTS = [
    (
        "act1_cold_open",
        "Act I: The Edge of Forever",
        [
            (
                "s01_hook_paradox",
                "Right now, twenty-six thousand light-years from where you sit, an invisible object four million times heavier than our Sun is bending the fabric of space and time itself. Nothing can escape it. Not starlight. Not radio signals. Not even time as we know it. Yet according to Stephen Hawking, these monsters are not eternal prisons — they slowly evaporate into nothingness. And when they vanish, they threaten to break the deepest law of physics in the entire universe.",
            ),
            (
                "s02_hook_stakes",
                "This is not science fiction. In twenty nineteen, humanity photographed the glowing shadow of a black hole fifty-five million light-years away. In twenty fifteen, we heard two black holes collide a billion light-years across the cosmos, sending ripples through space-time itself. Today, we are going to fall inside a black hole — not through Hollywood fantasy, but through Einstein's real equations — to uncover why black holes are the universe's ultimate paradox.",
            ),
            (
                "s03_what_is_bh",
                "To understand a black hole, forget the idea of a cosmic vacuum cleaner. A black hole does not suck everything in from across the galaxy. If you replaced our Sun right now with a black hole of the exact same mass, Earth would not fall in. We would keep orbiting in total darkness on the exact same path. What makes a black hole extraordinary is not its mass — it is how impossibly small a space that mass is crushed into.",
            ),
        ],
    ),
    (
        "act2_gravity_breaks",
        "Act II: How Gravity Breaks Reality",
        [
            (
                "s04_star_death",
                "Every massive star lives on a razor's edge. For millions of years, nuclear fusion in its core blasts outward, holding up billions of trillions of tons of stellar plasma against the relentless crush of gravity. Hydrogen fuses into helium. Helium into carbon, oxygen, neon, and silicon. Until finally, the core forges iron. Iron refuses to yield energy when fused. In less than a single second, the outward pressure vanishes — and gravity wins completely.",
            ),
            (
                "s05_supernova_tov",
                "The star's outer layers slam inward at a quarter the speed of light and rebound in a cataclysmic supernova, briefly outshining an entire galaxy. Left behind is the crushed core. If that core weighs less than roughly two to three times the mass of our Sun — the Tolman-Oppenheimer-Volkoff limit — quantum degeneracy pressure halts the collapse, creating a city-sized neutron star. Above that threshold, no known force in nature can stop gravity. Collapse becomes total.",
            ),
            (
                "s06_schwarzschild",
                "In nineteen sixteen, while serving on the Russian front during World War One, German physicist Karl Schwarzschild solved Einstein's brand-new field equations of general relativity. His formula gave a critical boundary: the Schwarzschild radius, equal to two times the gravitational constant times mass, divided by the speed of light squared. Compress our Sun to just three kilometers wide — or crush the entire Earth down to the size of a marble — and its escape velocity exceeds the speed of light. An event horizon is born.",
            ),
        ],
    ),
    (
        "act3_falling_in",
        "Act III: Falling Across the Event Horizon",
        [
            (
                "s07_photon_sphere",
                "Now imagine piloting a spacecraft straight toward a supermassive black hole. Before you ever reach the event horizon, at exactly one point five times the Schwarzschild radius, you cross the photon sphere. Here, gravity is so extreme that light itself can orbit in unstable circles. If you look sideways at the photon sphere, you could literally see the back of your own head, carried around the black hole by looped beams of light.",
            ),
            (
                "s08_time_dilation",
                "To a friend watching you from a safe distance, something eerie begins to happen. According to general relativity, gravity slows time. The closer you fall toward the horizon, the slower your clock ticks relative to theirs. Your radio signals stretch into lower and lower frequencies, shifting from blue to red to invisible infrared. From your friend's perspective, you slow down, fade away, and freeze forever like a photograph painted onto the edge of the event horizon.",
            ),
            (
                "s09_crossing_spaghetti",
                "Yet from your own perspective, nothing freezes at all. Your wristwatch ticks normally, and for a supermassive black hole, you glide right across the event horizon without even feeling a jolt. Inside, space and time trade roles. The center is no longer a place in space you can steer away from — it is an unavoidable moment in your future, just like tomorrow. As you plunge deeper, gravity pulls violently harder on your feet than your head, stretching you into a single-atom strand in a process physicists literally call spaghettification.",
            ),
        ],
    ),
    (
        "act4_spinning_monsters",
        "Act IV: Spinning Monsters & Relativistic Jets",
        [
            (
                "s10_kerr_ergosphere",
                "Real black holes in our universe are not static spheres — they spin at mind-bending speeds. In nineteen sixty-three, New Zealand mathematician Roy Kerr discovered the exact solution for rotating black holes. A spinning black hole drags the very fabric of space-time around with it, like honey whipped by a blender. Around its event horizon sits a flattened region called the ergosphere, where nothing in the universe can stand still — space itself is forced to rotate faster than light.",
            ),
            (
                "s11_penrose_jets",
                "In nineteen sixty-nine, Roger Penrose realized you could steal rotational energy straight out of the ergosphere. Nature does this on a cosmic scale. Magnetic fields twisted by a spinning supermassive black hole launch twin relativistic jets of plasma at ninety-nine point nine percent the speed of light. These cosmic blowtorches shoot millions of light-years into intergalactic space, shaping the birth and death of entire galaxies.",
            ),
            (
                "s12_scale_monsters",
                "The scale of these objects defies human intuition. Sagittarius A-star at the heart of our Milky Way weighs four point three million Suns. M87-star, the first black hole ever imaged by the Event Horizon Telescope, weighs six point five billion Suns — its shadow could swallow our entire Solar System several times over. And then there is TON six eighteen, an ultramassive quasar tipping the scales at forty billion Suns — a single gravitational titan heavier than entire small galaxies.",
            ),
        ],
    ),
    (
        "act5_hawking_paradox",
        "Act V: Hawking Radiation & The Information Paradox",
        [
            (
                "s13_quantum_vacuum",
                "For half a century, physicists believed black holes were completely black — forever silent, forever growing. Then in nineteen seventy-four, Stephen Hawking combined Einstein's curved space-time with quantum field theory and shocked the world. Empty space is never truly empty. Quantum fields constantly jitter with fluctuating energy, creating fleeting pairs of virtual particles and antiparticles that pop into existence and annihilate in a fraction of a second.",
            ),
            (
                "s14_hawking_radiation",
                "Right at the razor edge of an event horizon, those pairs can be torn apart. One partner falls inward with negative energy relative to the outside universe, while the other escapes into deep space as real radiation. To conserve total energy, the black hole loses a tiny fraction of its mass. This faint thermal glow is Hawking radiation. Its temperature is inversely proportional to mass: giant black holes are colder than deep space, while microscopic black holes blaze hotter than any star before exploding in a flash of gamma rays.",
            ),
            (
                "s15_information_paradox",
                "And here lies the ultimate paradox. In quantum mechanics, information can never be truly destroyed. Burn a book to ashes, and in principle, every photon of smoke and heat still encodes every word on every page. Yet Hawking's calculation suggested his radiation is purely random thermal noise — carrying zero memory of what fell in. If a black hole swallows a library, a planet, or a star and then completely evaporates over trillions of trillions of years, where did the quantum information go?",
            ),
        ],
    ),
    (
        "act6_quantum_gravity",
        "Act VI: The Rosetta Stone of Quantum Gravity",
        [
            (
                "s16_bekenstein_hologram",
                "A breathtaking clue came from Jacob Bekenstein and Stephen Hawking's entropy formula. Normally, the amount of information you can pack into a room scales with its three-dimensional volume. Yet for a black hole, its entropy — its maximum information capacity — is proportional not to its volume, but to the two-dimensional surface area of its event horizon, measured in tiny Planck-sized pixels. This astonishing discovery birthed the holographic principle: the idea that everything inside a three-dimensional volume of space might be completely encoded on its two-dimensional boundary.",
            ),
            (
                "s17_page_curve",
                "Over the past decade, a breakthrough in theoretical physics began to crack the paradox open. By applying quantum entanglement and subtle spacetime geometries called quantum extremal islands, physicists derived the Page curve — showing that information does escape, hidden inside delicate quantum correlations woven into Hawking radiation over immense timescales. A stellar black hole takes ten to the sixty-seven years to evaporate; a supermassive giant takes ten to the one hundred years — far longer than the current age of the cosmos.",
            ),
            (
                "s18_outro",
                "Black holes are not merely cosmic graveyards. They are nature's ultimate laboratory, the one place in the universe where Einstein's smooth geometry of gravity collides head-on with the discrete, probabilistic world of quantum mechanics. Solving their secrets may finally hand us a unified theory of quantum gravity. Which mystery of black holes fascinates you the most — time dilation, the holographic universe, or what lies beyond the singularity? Share your thoughts in the comments, and subscribe for more four-K journeys to the frontiers of science.",
            ),
        ],
    ),
]


def norm_tok(w):
    return re.sub(r"[^a-z0-9]+", "", str(w or "").lower())


def probe_dur(path):
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", path],
        capture_output=True, text=True, check=True,
    )
    return float(r.stdout.strip())


def align_words(script_words, api_ts, total_dur):
    n_s = len(script_words)
    if n_s == 0:
        return []
    if api_ts and len(api_ts) >= 2:
        norm_s = [norm_tok(w) for w in script_words]
        norm_a = [norm_tok(it.get("word") or it.get("text") or "") for it in api_ts]
        assigned = [None] * n_s
        sm = SequenceMatcher(None, norm_s, norm_a, autojunk=False)
        for i_s, i_a, size in sm.get_matching_blocks():
            for k in range(size):
                it = api_ts[i_a + k]
                s = max(0.0, float(it.get("start", 0.0)))
                e = max(s + 0.05, float(it.get("end", s + 0.22)))
                assigned[i_s + k] = (s, e)
        t_min = max(0.0, float(api_ts[0].get("start", 0.0)))
        t_max = min(total_dur, max(t_min + 0.5, float(api_ts[-1].get("end", total_dur - 0.2))))
        idx = 0
        while idx < n_s:
            if assigned[idx] is not None:
                idx += 1
                continue
            j = idx
            while j < n_s and assigned[j] is None:
                j += 1
            t0 = assigned[idx - 1][1] if idx > 0 and assigned[idx - 1] is not None else t_min
            t1 = assigned[j][0] if j < n_s and assigned[j] is not None else t_max
            if t1 <= t0 + 0.04:
                t1 = min(total_dur, t0 + max(0.08 * (j - idx), 0.12))
            weights = [max(2.0, float(len(norm_tok(script_words[k])))) for k in range(idx, j)]
            tot_w = sum(weights) or 1.0
            cur = t0
            for off, wt in enumerate(weights):
                wd = (t1 - t0) * (wt / tot_w)
                assigned[idx + off] = (cur, max(cur + 0.05, cur + wd))
                cur += wd
            idx = j
        out, prev = [], 0.0
        for sw, pair in zip(script_words, assigned):
            s, e = pair if pair else (prev, prev + 0.25)
            out.append({"word": sw, "start": round(max(0.0, s), 3), "end": round(max(s + 0.05, e), 3)})
            prev = e
        return out
    weights = [max(2.0, float(len(norm_tok(w)))) for w in script_words]
    tot_w = sum(weights) or 1.0
    speech_dur = max(1.0, total_dur - 0.4)
    cur, out = 0.1, []
    for sw, wt in zip(script_words, weights):
        wd = speech_dur * (wt / tot_w)
        out.append({"word": sw, "start": round(cur, 3), "end": round(cur + wd, 3)})
        cur += wd
    return out


def synth_act(act_idx, act_id, act_title, scenes):
    wav_path = os.path.join(CH_DIR, f"act_{act_idx:02d}.wav")
    ts_path = os.path.join(CH_DIR, f"act_{act_idx:02d}.json")
    script_words = []
    scene_ranges = []
    for sid, txt in scenes:
        w0 = len(script_words)
        toks = txt.strip().split()
        script_words.extend(toks)
        scene_ranges.append((sid, w0, len(script_words)))

    if os.path.exists(wav_path) and os.path.exists(ts_path) and os.path.getsize(wav_path) > 40000:
        meta = json.load(open(ts_path, encoding="utf-8"))
        print(f"[CACHE] Act {act_idx} ({act_title}): {meta['duration']:.2f}s, {len(meta['words'])} words", flush=True)
        return wav_path, meta, scene_ranges

    full_text = " ".join(s[1].strip() for s in scenes)
    prompt = f"[Warm, clear, resonant documentary narrator at a steady natural pace, full voice] {full_text}"

    for attempt in range(1, 5):
        try:
            print(f"[TTS] Act {act_idx}/6 ({len(script_words)} words, attempt {attempt})...", flush=True)
            r = requests.post(
                GEMINI_TTS_URL,
                json={"prompt": prompt, "voice": VOICE, "timestamps": True, "language": "en"},
                timeout=240,
            )
            if r.status_code == 200:
                data = r.json()
                b64 = data.get("audioBase64") or data.get("audio")
                if b64:
                    mime = str(data.get("mimeType") or "audio/pcm;rate=24000").lower()
                    raw_bytes = base64.b64decode(b64)
                    if "pcm" in mime or "l16" in mime:
                        m = re.search(r"rate=(\d+)", mime)
                        rate = int(m.group(1)) if m else 24000
                        raw_pcm = os.path.join(CH_DIR, f"act_{act_idx:02d}_raw.pcm")
                        with open(raw_pcm, "wb") as f:
                            f.write(raw_bytes)
                        subprocess.run(
                            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "s16le", "-ar", str(rate), "-ac", "1", "-i", raw_pcm, "-ar", "48000", "-ac", "2", wav_path],
                            check=True,
                        )
                    else:
                        ext = ".mp3" if ("mp3" in mime or "mpeg" in mime) else ".wav"
                        raw_p = os.path.join(CH_DIR, f"act_{act_idx:02d}_raw{ext}")
                        with open(raw_p, "wb") as f:
                            f.write(raw_bytes)
                        subprocess.run(
                            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", raw_p, "-ar", "48000", "-ac", "2", wav_path],
                            check=True,
                        )
                    dur = probe_dur(wav_path)
                    raw_ts = data.get("timestamps") or data.get("wordTimestamps") or []
                    api_ts = [
                        {"word": str(it.get("word") or it.get("text") or "").strip(), "start": float(it.get("start", 0.0)), "end": float(it.get("end", 0.25))}
                        for it in raw_ts if str(it.get("word") or it.get("text") or "").strip()
                    ]
                    aligned = align_words(script_words, api_ts, dur)
                    meta = {"act_id": act_id, "act_title": act_title, "duration": round(dur, 3), "words": aligned, "exact_ts": bool(api_ts)}
                    with open(ts_path, "w", encoding="utf-8") as f:
                        json.dump(meta, f, ensure_ascii=False, indent=2)
                    print(f"  ✅ Act {act_idx} ready: {dur:.2f}s (exact_ts={bool(api_ts)})", flush=True)
                    return wav_path, meta, scene_ranges
            print(f"  ⚠️ HTTP {r.status_code}: {r.text[:200]}", flush=True)
        except Exception as exc:
            print(f"  ⚠️ Attempt {attempt} error: {exc}", flush=True)
        time.sleep(3 * attempt)
    raise RuntimeError(f"Failed TTS for Act {act_idx}")


def fmt_srt_time(sec):
    ms = int(round(max(0.0, sec) * 1000))
    h, rem = divmod(ms, 3600000)
    m, rem = divmod(rem, 60000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def main():
    all_words = []
    all_scenes = []
    all_acts = []
    concat_parts = []
    silence_wav = os.path.join(CH_DIR, "silence_pause.wav")
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", f"{PAUSE_SEC:.3f}", silence_wav],
        check=True,
    )

    offset = 0.0
    for idx, (act_id, act_title, scenes) in enumerate(ACTS, start=1):
        wav_path, meta, scene_ranges = synth_act(idx, act_id, act_title, scenes)
        act_start = offset
        act_dur = float(meta["duration"])
        words = meta["words"]
        shifted_words = [
            {"word": w["word"], "start": round(w["start"] + offset, 3), "end": round(w["end"] + offset, 3)}
            for w in words
        ]
        all_words.extend(shifted_words)

        for si, (sid, w0, w1) in enumerate(scene_ranges):
            sw = shifted_words[w0:w1]
            s_start = act_start if si == 0 else all_scenes[-1]["end"]
            if si == len(scene_ranges) - 1:
                s_end = act_start + act_dur
            else:
                cur_e = sw[-1]["end"] if sw else s_start + 15.0
                nxt_s = shifted_words[scene_ranges[si + 1][1]]["start"] if scene_ranges[si + 1][1] < len(shifted_words) else cur_e
                s_end = 0.5 * (cur_e + nxt_s) if nxt_s > cur_e else cur_e
            all_scenes.append({
                "id": sid,
                "act": idx,
                "act_title": act_title,
                "start": round(s_start, 3),
                "end": round(s_end, 3),
                "duration": round(s_end - s_start, 3),
            })

        all_acts.append({"act": idx, "id": act_id, "title": act_title, "start": round(act_start, 3), "end": round(act_start + act_dur, 3)})
        concat_parts.append(wav_path)
        offset += act_dur
        if idx < len(ACTS):
            concat_parts.append(silence_wav)
            offset += PAUSE_SEC

    concat_txt = os.path.join(CH_DIR, "concat.txt")
    with open(concat_txt, "w", encoding="utf-8") as f:
        for p in concat_parts:
            f.write(f"file '{p.replace(chr(92), '/')}'\n")

    master_mp3 = os.path.join(OUT_DIR, "black-holes-narration.mp3")
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concat_txt, "-c:a", "libmp3lame", "-b:a", "192k", "-ar", "48000", "-ac", "2", master_mp3],
        check=True,
    )
    total_dur = probe_dur(master_mp3)

    ts_out = os.path.join(OUT_DIR, "black-holes-word-timestamps.json")
    with open(ts_out, "w", encoding="utf-8") as f:
        json.dump({"duration": round(total_dur, 3), "acts": all_acts, "scenes": all_scenes, "words": all_words}, f, ensure_ascii=False, indent=2)

    # Clean 7-word SRT captions
    srt_out = os.path.join(OUT_DIR, "black-holes-captions.srt")
    lines = []
    idx_c = 1
    for i in range(0, len(all_words), 7):
        chunk = all_words[i:i + 7]
        if not chunk:
            continue
        lines.append(f"{idx_c}\n{fmt_srt_time(chunk[0]['start'])} --> {fmt_srt_time(chunk[-1]['end'])}\n{' '.join(w['word'] for w in chunk)}\n")
        idx_c += 1
    with open(srt_out, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    print(f"\n🎉 MASTER NARRATION READY: {total_dur/60:.2f} min ({total_dur:.1f}s) | {len(all_words)} words | {len(all_scenes)} scenes")
    for a in all_acts:
        m, s = divmod(int(a["start"]), 60)
        print(f"  {m:02d}:{s:02d}  {a['title']}")


if __name__ == "__main__":
    main()
