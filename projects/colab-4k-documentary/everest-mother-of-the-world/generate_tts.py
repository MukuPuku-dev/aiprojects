"""Generate 1-shot Gemini TTS audio + exact word-level timestamps JSON + SRT
for 'Everest: Mother of the World'.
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
GEMINI_TTS_URL = os.environ.get("GEMINI_TTS_URL", "https://mukeshpokharel-testing.hf.space/geminitts").strip()
VOICE = "Charon"

PARAGRAPHS = [
    (
        "s01_intro",
        "Intro: The Highest Point",
        "There is a place where the earth stops rising and the sky begins. Where every breath is a struggle, and every step is a decision. At 8,848.86 metres, this is the highest point above sea level on our planet. This is Everest.",
    ),
    (
        "s02_ancient_sea",
        "Risen from an Ancient Sea",
        "The story begins not in the sky, but under the ocean. Millions of years ago, the rock that now crowns Everest lay on the floor of an ancient sea. Then the Indian plate, drifting north, collided with Asia around 50 million years ago. The seabed buckled, folded and climbed. Today, the limestone near the summit still holds the remains of marine life. And the mountain is not finished. The forces that built it are still at work.",
    ),
    (
        "s03_names",
        "Sagarmatha & Chomolungma",
        "To the people of Nepal, it is Sagarmatha. To Tibetans and Sherpas, Chomolungma, often translated as Mother Goddess of the World. To British surveyors, it was at first simply Peak XV. In the 1850s, their calculations, led in part by the Indian mathematician Radhanath Sikdar, showed it to be the highest mountain measured. In 1865, it was named after George Everest, a former Surveyor General of India. But for those who live in its shadow, it had never needed a new name.",
    ),
    (
        "s04_pioneers",
        "The First Ascents",
        "For decades, the summit defeated everyone who tried. In 1924, George Mallory and Andrew Irvine disappeared high on the mountain. Whether they reached the top remains a mystery. Then, on the 29th of May, 1953, two men stepped where no one was known to have stood: Tenzing Norgay, a Sherpa mountaineer, and Edmund Hillary, a beekeeper from New Zealand. Others followed and pushed the limits further. In 1975, Junko Tabei of Japan became the first woman to reach the summit. In 1978, Reinhold Messner and Peter Habeler climbed it without bottled oxygen.",
    ),
    (
        "s05_death_zone",
        "The Death Zone & Sherpas",
        "Everest does not forgive easily. In the Khumbu Icefall, towers of ice can collapse without warning. Above 8,000 metres lies the death zone, where each breath delivers only about a third of the oxygen available at sea level. The body begins to fail. Judgment fades. Here, the Sherpas carry the heaviest burden. They fix the ropes, haul the loads and guide others upward, often crossing the most dangerous ground again and again. Behind many a summit photograph stands someone whose name the world may never learn.",
    ),
    (
        "s06_modern_challenge",
        "Crowds, Climate & Care",
        "Once the dream of a few, Everest now draws climbers from around the world. They bring income and livelihoods. They also bring crowds, waste and hard questions. Meanwhile, a warming climate is thinning the glaciers that help feed rivers far below. Cleanup teams carry rubbish down, load by load. The challenge is no longer only how to climb the mountain, but how to care for it.",
    ),
    (
        "s07_outro",
        "Something to Protect",
        "People speak of conquering Everest. But no one stays. We arrive, we stand for a few brief minutes, and we turn back. The mountain remains: risen from an ancient sea, still reaching for the sky. Perhaps Everest was never something to conquer. Perhaps it is something to protect.",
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


def fmt_srt(sec):
    ms = int(round(max(0.0, sec) * 1000))
    h, rem = divmod(ms, 3600000)
    m, rem = divmod(rem, 60000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def main():
    script_words = []
    para_ranges = []
    for sid, title, txt in PARAGRAPHS:
        w0 = len(script_words)
        toks = txt.strip().split()
        script_words.extend(toks)
        para_ranges.append((sid, title, w0, len(script_words)))

    full_text = "\n\n".join(p[2].strip() for p in PARAGRAPHS)
    prompt = f"[Warm, clear, resonant documentary narrator at a steady natural pace, full voice] {full_text}"

    wav_path = os.path.join(OUT_DIR, "everest-mother-of-the-world.wav")
    mp3_path = os.path.join(OUT_DIR, "everest-mother-of-the-world.mp3")
    ts_path = os.path.join(OUT_DIR, "everest-mother-of-the-world-word-timestamps.json")
    srt_path = os.path.join(OUT_DIR, "everest-mother-of-the-world-captions.srt")

    api_ts = None
    for attempt in range(1, 5):
        print(f"🎙️ Calling 1-shot /geminitts ({len(script_words)} words, voice={VOICE}, attempt {attempt})...", flush=True)
        try:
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
                        raw_pcm = os.path.join(OUT_DIR, "_raw_tts.pcm")
                        with open(raw_pcm, "wb") as f:
                            f.write(raw_bytes)
                        subprocess.run(
                            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "s16le", "-ar", str(rate), "-ac", "1", "-i", raw_pcm, "-ar", "48000", "-ac", "2", wav_path],
                            check=True,
                        )
                        try:
                            os.unlink(raw_pcm)
                        except Exception:
                            pass
                    else:
                        ext = ".mp3" if ("mp3" in mime or "mpeg" in mime) else ".wav"
                        raw_p = os.path.join(OUT_DIR, f"_raw_tts{ext}")
                        with open(raw_p, "wb") as f:
                            f.write(raw_bytes)
                        subprocess.run(
                            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", raw_p, "-ar", "48000", "-ac", "2", wav_path],
                            check=True,
                        )
                        try:
                            os.unlink(raw_p)
                        except Exception:
                            pass

                    subprocess.run(
                        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", wav_path, "-c:a", "libmp3lame", "-b:a", "192k", "-ar", "48000", "-ac", "2", mp3_path],
                        check=True,
                    )
                    raw_ts = data.get("timestamps") or data.get("wordTimestamps") or []
                    api_ts = [
                        {"word": str(it.get("word") or it.get("text") or "").strip(), "start": float(it.get("start", 0.0)), "end": float(it.get("end", 0.25))}
                        for it in raw_ts if str(it.get("word") or it.get("text") or "").strip()
                    ]
                    break
            print(f"  ⚠️ HTTP {r.status_code}: {r.text[:200]}", flush=True)
        except Exception as exc:
            print(f"  ⚠️ Attempt {attempt} error: {exc}", flush=True)
        time.sleep(3 * attempt)

    if not os.path.exists(mp3_path):
        raise RuntimeError("TTS generation failed.")

    dur = probe_dur(mp3_path)
    words = align_words(script_words, api_ts, dur)
    scenes = []
    for i, (sid, title, w0, w1) in enumerate(para_ranges):
        sw = words[w0:w1]
        st = 0.0 if i == 0 else scenes[-1]["end"]
        if i == len(para_ranges) - 1:
            en = dur
        else:
            cur_e = sw[-1]["end"] if sw else st + 15.0
            nxt_s = words[para_ranges[i + 1][2]]["start"] if para_ranges[i + 1][2] < len(words) else cur_e
            en = 0.5 * (cur_e + nxt_s) if nxt_s > cur_e else cur_e
        scenes.append({"id": sid, "title": title, "start": round(st, 3), "end": round(en, 3), "duration": round(en - st, 3)})

    with open(ts_path, "w", encoding="utf-8") as f:
        json.dump({
            "title": "Everest: Mother of the World",
            "voice": VOICE,
            "duration": round(dur, 3),
            "exact_timestamps": bool(api_ts),
            "word_count": len(words),
            "scenes": scenes,
            "words": words,
        }, f, ensure_ascii=False, indent=2)

    lines, idx_c = [], 1
    for i in range(0, len(words), 7):
        chunk = words[i:i + 7]
        if chunk:
            lines.append(f"{idx_c}\n{fmt_srt(chunk[0]['start'])} --> {fmt_srt(chunk[-1]['end'])}\n{' '.join(w['word'] for w in chunk)}\n")
            idx_c += 1
    with open(srt_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    print(f"✅ DONE: {dur:.2f}s ({dur/60:.2f} min) | {len(words)} words | exact_ts={bool(api_ts)}")
    for sc in scenes:
        m, s = divmod(int(sc["start"]), 60)
        print(f"  {m:02d}:{s:02d}–{int(sc['end'])//60:02d}:{int(sc['end'])%60:02d}  {sc['title']}")


if __name__ == "__main__":
    main()
