import ast
import base64
import json
import os
import re
import subprocess
import sys
import time
from difflib import SequenceMatcher
import requests

NB_SRC = r"C:/Users/ai genius/.gemini/antigravity/brain/c8f8f6ee-1c8e-4a20-96b4-2f9756382771/.user_uploaded/media_1796217193212_e2dc5065.ipynb"
OUT_DIR = r"c:/Users/ai genius/Documents/aiprojects/projects/colab-4k-documentary/the-solar-system"
CH_DIR = os.path.join(OUT_DIR, "chunks_audio")
os.makedirs(CH_DIR, exist_ok=True)

GEMINI_TTS_URL = os.environ.get("GEMINI_TTS_URL", "https://mukeshpokharel-testing.hf.space/geminitts").strip()
VOICE = "Charon"
PAUSE_SEC = 0.65

# 5 chunks (~3 minutes / ~490 words each)
CHUNK_RANGES = [(0, 5), (5, 10), (10, 15), (15, 20), (20, 24)]


def norm_tok(w):
    return re.sub(r"[^a-z0-9]+", "", str(w or "").lower())


def probe_dur(path):
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", path],
        capture_output=True, text=True, check=True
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

        out = []
        prev = 0.0
        for sw, pair in zip(script_words, assigned):
            s, e = pair if pair else (prev, prev + 0.25)
            out.append({"word": sw, "start": round(max(0.0, s), 3), "end": round(max(s + 0.05, e), 3)})
            prev = e
        return out

    # Proportional fallback
    weights = [max(2.0, float(len(norm_tok(w)))) for w in script_words]
    tot_w = sum(weights) or 1.0
    speech_dur = max(1.0, total_dur - 0.5)
    cur = 0.1
    out = []
    for sw, wt in zip(script_words, weights):
        wd = speech_dur * (wt / tot_w)
        out.append({"word": sw, "start": round(cur, 3), "end": round(cur + wd, 3)})
        cur += wd
    return out


def synth_chunk(chunk_idx, scenes_slice):
    wav_path = os.path.join(CH_DIR, f"chunk_{chunk_idx:02d}.wav")
    ts_path = os.path.join(CH_DIR, f"chunk_{chunk_idx:02d}.json")

    script_words = []
    scene_word_ranges = []
    for sid, _dur, text in scenes_slice:
        w0 = len(script_words)
        toks = text.strip().split()
        script_words.extend(toks)
        scene_word_ranges.append((sid, w0, len(script_words)))

    if os.path.exists(wav_path) and os.path.exists(ts_path) and os.path.getsize(wav_path) > 40000:
        meta = json.load(open(ts_path, encoding="utf-8"))
        print(f"[CACHE] Chunk {chunk_idx}: {meta['duration']:.2f}s, {len(meta['words'])} words", flush=True)
        return wav_path, meta, scene_word_ranges

    full_text = " ".join(s[2].strip() for s in scenes_slice)
    prompt = f"[Warm, awe-inspiring, measured documentary narration, clear pacing] {full_text}"

    for attempt in range(1, 5):
        try:
            print(f"[TTS] Chunk {chunk_idx}/5 ({len(scenes_slice)} scenes, {len(script_words)} words, attempt {attempt})...", flush=True)
            r = requests.post(
                GEMINI_TTS_URL,
                json={"prompt": prompt, "voice": VOICE, "timestamps": True, "language": "en"},
                timeout=300,
            )
            data = r.json()
            b64 = data.get("audioBase64") or data.get("audio")
            if r.status_code != 200 or not b64:
                raise RuntimeError(data.get("detail") or f"HTTP {r.status_code}")

            mime = str(data.get("mimeType") or "audio/pcm;rate=24000").lower()
            raw_bytes = base64.b64decode(b64)
            if "pcm" in mime or "l16" in mime:
                m = re.search(r"rate=(\d+)", mime)
                rate = int(m.group(1)) if m else 24000
                raw_pcm = os.path.join(CH_DIR, f"chunk_{chunk_idx:02d}.pcm")
                with open(raw_pcm, "wb") as f:
                    f.write(raw_bytes)
                subprocess.run(
                    ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "s16le", "-ar", str(rate), "-ac", "1", "-i", raw_pcm, "-ar", "48000", "-ac", "1", wav_path],
                    check=True,
                )
            else:
                ext = ".mp3" if "mp3" in mime or "mpeg" in mime else ".wav"
                raw_f = os.path.join(CH_DIR, f"chunk_{chunk_idx:02d}_raw{ext}")
                with open(raw_f, "wb") as f:
                    f.write(raw_bytes)
                subprocess.run(
                    ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", raw_f, "-ar", "48000", "-ac", "1", wav_path],
                    check=True,
                )

            dur = probe_dur(wav_path)
            raw_ts = data.get("timestamps") or data.get("wordTimestamps") or []
            # Strip any leading directive tokens in brackets
            clean_api_ts = []
            in_b = False
            for it in raw_ts:
                w = str(it.get("word") or it.get("text") or "").strip()
                if not w:
                    continue
                if w.startswith("["):
                    in_b = True
                if in_b:
                    if w.endswith("]"):
                        in_b = False
                    continue
                clean_api_ts.append({"word": w, "start": float(it.get("start", 0.0)), "end": float(it.get("end", 0.25))})

            aligned = align_words(script_words, clean_api_ts, dur)
            meta = {"duration": round(dur, 3), "words": aligned, "exact_ts": bool(clean_api_ts)}
            with open(ts_path, "w", encoding="utf-8") as f:
                json.dump(meta, f, indent=2)
            print(f"  [OK] Chunk {chunk_idx}: {dur:.2f}s ({dur/60:.2f} min), {len(aligned)} words (ts={'exact' if clean_api_ts else 'est'})", flush=True)
            return wav_path, meta, scene_word_ranges
        except Exception as e:
            print(f"  [ERR] Chunk {chunk_idx} attempt {attempt}: {e}", flush=True)
            if attempt == 4:
                raise
            time.sleep(6 * attempt)


def fmt_srt(sec):
    ms = int(round(max(0.0, sec) * 1000))
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def main():
    nb = json.load(open(NB_SRC, encoding="utf-8"))
    src4 = "".join(nb["cells"][4]["source"])
    tree = ast.parse(src4)
    scenes = None
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", "") == "SCRIPT_SCENES" for t in node.targets):
            scenes = ast.literal_eval(node.value)
            break
    assert scenes and len(scenes) == 24, f"Expected 24 scenes, got {len(scenes) if scenes else 0}"

    results = []
    for ci, (a, b) in enumerate(CHUNK_RANGES, start=1):
        results.append(synth_chunk(ci, scenes[a:b]))

    # Create silence spacer
    sil_wav = os.path.join(CH_DIR, "pause.wav")
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", f"anullsrc=r=48000:cl=mono", "-t", str(PAUSE_SEC), sil_wav],
        check=True,
    )

    concat_txt = os.path.join(CH_DIR, "concat.txt")
    concat_lines = []
    all_words = []
    scene_bounds = []
    cursor = 0.0

    for idx, (wav_path, meta, scene_ranges) in enumerate(results):
        ch_dur = float(meta["duration"])
        ch_words = meta["words"]
        for w in ch_words:
            all_words.append({
                "word": w["word"],
                "start": round(cursor + float(w["start"]), 3),
                "end": round(cursor + float(w["end"]), 3),
            })

        # Compute exact scene_bounds for each scene in this chunk
        n_sc = len(scene_ranges)
        for si, (sid, w0, w1) in enumerate(scene_ranges):
            s_start = cursor if si == 0 else scene_bounds[-1][2]
            if si == n_sc - 1:
                s_end = cursor + ch_dur
            else:
                cur_w_end = cursor + float(ch_words[w1 - 1]["end"]) if w1 > w0 else s_start + 5.0
                nxt_w_start = cursor + float(ch_words[w1]["start"]) if w1 < len(ch_words) else cur_w_end
                s_end = 0.5 * (cur_w_end + nxt_w_start) if nxt_w_start > cur_w_end else cur_w_end
            scene_bounds.append([sid, round(s_start, 3), round(max(s_start + 1.0, s_end), 3)])

        concat_lines.append(f"file '{wav_path.replace(chr(92), '/')}'\n")
        cursor += ch_dur
        if idx < len(results) - 1:
            concat_lines.append(f"file '{sil_wav.replace(chr(92), '/')}'\n")
            cursor += PAUSE_SEC

    with open(concat_txt, "w", encoding="utf-8") as f:
        f.writelines(concat_lines)

    mp3_path = os.path.join(OUT_DIR, "the-solar-system.mp3")
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concat_txt, "-c:a", "libmp3lame", "-b:a", "192k", "-ar", "48000", "-ac", "1", mp3_path],
        check=True,
    )
    final_dur = probe_dur(mp3_path)
    # Snap final scene_bound end to exact MP3 duration
    if scene_bounds:
        scene_bounds[-1][2] = round(final_dur, 3)

    ts_out = os.path.join(OUT_DIR, "the-solar-system-word-timestamps.json")
    with open(ts_out, "w", encoding="utf-8") as f:
        json.dump({
            "episodeId": "the-solar-system",
            "title": "The Solar System: A 15-Billion-Kilometer Voyage",
            "voice": VOICE,
            "totalDuration": round(final_dur, 3),
            "scene_bounds": scene_bounds,
            "words": all_words,
        }, f, ensure_ascii=False, indent=2)

    srt_out = os.path.join(OUT_DIR, "the-solar-system-captions.srt")
    srt_lines = []
    ci = 1
    for i in range(0, len(all_words), 7):
        grp = all_words[i:i+7]
        srt_lines.append(f"{ci}\n{fmt_srt(grp[0]['start'])} --> {fmt_srt(max(grp[0]['start'] + 0.4, grp[-1]['end']))}\n{' '.join(x['word'] for x in grp)}\n")
        ci += 1
    with open(srt_out, "w", encoding="utf-8") as f:
        f.write("\n".join(srt_lines))

    print(f"\n🎉 DONE! Final MP3: {mp3_path} ({final_dur:.2f}s / {final_dur/60:.2f} min), {len(all_words)} words, {len(scene_bounds)} scene_bounds", flush=True)


if __name__ == "__main__":
    main()
