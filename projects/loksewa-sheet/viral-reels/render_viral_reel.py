"""
projects/loksewa-sheet/viral-reels/render_viral_reel.py

1-Shot Gemini TTS + GPU-Accelerated 1080x1920 Viral Quiz Reel Renderer (Nepali & Global English).
- Makes EXACTLY ONE SINGLE /geminitts API call for the entire episode (with word-level timestamps).
- Aligns every word via anchor-locked SequenceMatcher, then splices exact thinking-countdown pauses
  (e.g. 2.4s with 4 clock ticks) and clean scene breaths between speech blocks with 0.000s drift.
- Synthesizes procedural broadcast SFX (pop, clock tick-tock, reveal chime) & mixes at exact ms offsets.
- Renders deterministic 1080x1920 frames via Playwright Chromium/Chrome piped directly into FFmpeg
  (h264_nvenc on Colab T4/L4 GPU, libx264 on CPU).

Usage:
  python render_viral_reel.py --episode episodes/ep01_arthatantra_yojana_bhag2.json --fps 60
  python render_viral_reel.py --episode episodes/en01_world_geography_traps.json --fps 60
"""

import argparse
import base64
import functools
import hashlib
import http.server
import json
import math
import os
import re
import shutil
import socketserver
import struct
import subprocess
import sys
import threading
import time
import wave
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Tuple

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

import requests

REELS_DIR = os.path.dirname(os.path.abspath(__file__))
GEMINI_TTS_URL = os.environ.get(
    "GEMINI_TTS_URL",
    "https://mukeshpokharel-testing.hf.space/geminitts",
).strip()

NEPALI_NUM_WORDS = {
    1: "एक", 2: "दुई", 3: "तीन", 4: "चार", 5: "पाँच",
    6: "छ", 7: "सात", 8: "आठ", 9: "नौ", 10: "दस",
    11: "एघार", 12: "बाह्र", 13: "तेह्र", 14: "चौध", 15: "पन्ध्र",
}
NE_OPT_KEYS = ["क", "ख", "ग", "घ"]
EN_OPT_KEYS = ["A", "B", "C", "D"]


def strip_markup(text: str) -> str:
    s = re.sub(r"==", "", str(text or ""))
    s = re.sub(r"^[•·\-–—]\s*", "", s.strip())
    s = re.sub(r"\s+", " ", s)
    return s.strip()


def _norm_tok(tok: str) -> str:
    return re.sub(r"[^\w\u0900-\u0963\u0966-\u097F]+", "", str(tok or "")).strip().lower()


def _has_nvenc() -> bool:
    try:
        r = subprocess.run(["ffmpeg", "-hide_banner", "-encoders"], capture_output=True, text=True, timeout=10)
        if "h264_nvenc" not in (r.stdout or ""):
            return False
        nv = subprocess.run(["nvidia-smi"], capture_output=True, timeout=5)
        return nv.returncode == 0
    except Exception:
        return False


def _probe_duration(path: str, default: float = 2.0) -> float:
    try:
        r = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", path],
            capture_output=True, text=True, timeout=15,
        )
        return max(0.15, float((r.stdout or "").strip()))
    except Exception:
        return default


def _align_words(script_words: List[str], api_ts: Optional[List[Dict[str, Any]]], total_dur: float) -> List[Tuple[float, float]]:
    n_s = len(script_words)
    if n_s == 0:
        return []
    if api_ts and len(api_ts) >= 2:
        norm_s = [_norm_tok(w) for w in script_words]
        norm_a = [_norm_tok(it.get("word") or it.get("text") or "") for it in api_ts]
        assigned: List[Optional[Tuple[float, float]]] = [None] * n_s
        sm = SequenceMatcher(None, norm_s, norm_a, autojunk=False)
        for i_s, i_a, size in sm.get_matching_blocks():
            for k in range(size):
                it = api_ts[i_a + k]
                s = max(0.0, float(it.get("start", 0.0)))
                e = max(s + 0.05, float(it.get("end", s + 0.2)))
                assigned[i_s + k] = (s, e)
        t_min = max(0.0, float(api_ts[0].get("start", 0.0)))
        t_max = min(total_dur, max(t_min + 0.2, float(api_ts[-1].get("end", total_dur))))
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
            if t1 <= t0 + 0.03:
                t1 = min(total_dur, t0 + max(0.08 * (j - idx), 0.12))
            weights = [max(2.0, float(len(_norm_tok(script_words[k])))) for k in range(idx, j)]
            tot_w = sum(weights) or 1.0
            cur = t0
            for off, wt in enumerate(weights):
                wd = (t1 - t0) * (wt / tot_w)
                assigned[idx + off] = (cur, max(cur + 0.04, cur + wd))
                cur += wd
            idx = j
        return [pair if pair else (0.0, 0.2) for pair in assigned]

    # Proportional character-weighted fallback
    weights = [max(2.0, float(len(_norm_tok(w)))) for w in script_words]
    tot_w = sum(weights) or 1.0
    speech_dur = max(0.5, total_dur - 0.3)
    cur = 0.08
    out = []
    for wt in weights:
        wd = speech_dur * (wt / tot_w)
        out.append((cur, cur + wd))
        cur += wd
    return out


def synthesize_one_shot_tts(
    full_prompt: str,
    render_dir: str,
    lang: str = "ne",
    voice: str = "Kore",
    atempo: float = 1.04,
    regen_tts: bool = False,
) -> Dict[str, Any]:
    """Makes EXACTLY ONE SINGLE /geminitts API call for the entire episode and caches the WAV + timestamps."""
    os.makedirs(render_dir, exist_ok=True)
    sig = hashlib.sha1(f"{lang}|{voice}|{atempo:.3f}|{full_prompt}".encode("utf-8")).hexdigest()[:16]
    wav_path = os.path.join(render_dir, f"one_shot_{sig}.wav")
    meta_path = os.path.join(render_dir, f"one_shot_{sig}.json")

    if not regen_tts and os.path.exists(wav_path) and os.path.exists(meta_path):
        print(f"♻️ Reusing cached 1-shot TTS ({wav_path})", flush=True)
        with open(meta_path, "r", encoding="utf-8") as f:
            meta = json.load(f)
        meta["wav"] = wav_path
        return meta

    word_count = len(full_prompt.split())
    print(f"🎙️ Making 1 SINGLE /geminitts request for entire episode ({word_count} words, lang={lang}, voice={voice}, speed={atempo:.2f}x)...", flush=True)
    api_ts = None
    raw_audio = None
    try:
        r = requests.post(
            GEMINI_TTS_URL,
            json={"prompt": full_prompt, "voice": voice, "timestamps": True, "language": lang},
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
                    raw_pcm = os.path.join(render_dir, "one_shot_raw.pcm")
                    with open(raw_pcm, "wb") as f:
                        f.write(raw_bytes)
                    raw_audio = os.path.join(render_dir, "one_shot_raw.wav")
                    subprocess.run(
                        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "s16le", "-ar", str(rate), "-ac", "1", "-i", raw_pcm, raw_audio],
                        check=True,
                    )
                else:
                    ext = ".mp3" if "mp3" in mime or "mpeg" in mime else ".wav"
                    raw_audio = os.path.join(render_dir, f"one_shot_raw{ext}")
                    with open(raw_audio, "wb") as f:
                        f.write(raw_bytes)
                raw_ts = data.get("timestamps") or data.get("wordTimestamps")
                if isinstance(raw_ts, list) and raw_ts:
                    api_ts = [
                        {
                            "word": str(it.get("word") or it.get("text") or "").strip(),
                            "start": float(it.get("start", 0.0)) / atempo,
                            "end": float(it.get("end", 0.2)) / atempo,
                        }
                        for it in raw_ts
                        if str(it.get("word") or it.get("text") or "").strip()
                    ]
                print(f"✅ 1-Shot /geminitts succeeded ({len(api_ts or [])} word timestamps)!", flush=True)
    except Exception as e:
        print(f"⚠️ Remote 1-shot /geminitts failed ({e}), falling back to 1-shot edge-tts/gTTS...", flush=True)

    if not raw_audio:
        try:
            import asyncio
            import edge_tts

            edge_voice = "en-US-JennyNeural" if lang == "en" else "ne-NP-HemkalaNeural"
            raw_audio = os.path.join(render_dir, "one_shot_edge.mp3")
            async def _run_edge():
                comm = edge_tts.Communicate(full_prompt, edge_voice)
                await comm.save(raw_audio)
            asyncio.run(_run_edge())
            print(f"✅ 1-Shot edge-tts succeeded ({edge_voice})", flush=True)
        except Exception:
            raw_audio = None

    if not raw_audio:
        from gtts import gTTS
        raw_audio = os.path.join(render_dir, "one_shot_gtts.mp3")
        gTTS(text=full_prompt, lang=("en" if lang == "en" else "ne"), slow=False).save(raw_audio)
        print("✅ 1-Shot gTTS fallback succeeded", flush=True)

    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", raw_audio,
            "-filter:a", f"atempo={atempo:.3f}",
            "-ar", "48000", "-ac", "2",
            wav_path,
        ],
        check=True,
    )
    dur = _probe_duration(wav_path, 30.0)
    meta = {"wav": wav_path, "duration": dur, "timestamps": api_ts, "lang": lang}
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False)
    return meta


def generate_sfx_files(sfx_dir: str) -> Dict[str, str]:
    os.makedirs(sfx_dir, exist_ok=True)
    sr = 48000

    def write_wav(name: str, samples: List[float]) -> str:
        p = os.path.join(sfx_dir, f"{name}.wav")
        with wave.open(p, "w") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            frames = bytearray()
            for s in samples:
                v = int(max(-1.0, min(1.0, s)) * 32767)
                frames.extend(struct.pack("<hh", v, v))
            wf.writeframes(frames)
        return p

    # 1. Crisp clock tick
    tick_n = int(sr * 0.065)
    tick_s = [0.32 * math.exp(-(i / sr) * 68.0) * math.sin(2 * math.pi * (1150.0 - 650.0 * (i / tick_n)) * (i / sr)) for i in range(tick_n)]

    # 2. Bright pleasant chime (E5 -> B5)
    chime_n = int(sr * 0.52)
    chime_s = []
    for i in range(chime_n):
        t = i / sr
        v = 0.0
        if t < 0.35:
            v += 0.28 * math.exp(-t * 9.5) * math.sin(2 * math.pi * 659.25 * t)
        if t >= 0.075:
            t2 = t - 0.075
            v += 0.30 * math.exp(-t2 * 7.5) * math.sin(2 * math.pi * 987.77 * t2)
            v += 0.10 * math.exp(-t2 * 11.0) * math.sin(2 * math.pi * 1975.53 * t2)
        chime_s.append(v)

    # 3. Soft UI pop
    pop_n = int(sr * 0.075)
    pop_s = [0.16 * math.exp(-(i / sr) * 48.0) * math.sin(2 * math.pi * (360.0 + 280.0 * (i / pop_n)) * (i / sr)) for i in range(pop_n)]

    return {
        "tick": write_wav("tick", tick_s),
        "chime": write_wav("chime", chime_s),
        "pop": write_wav("pop", pop_s),
    }


def make_silence_wav(path: str, dur: float) -> str:
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", f"{max(0.05, dur):.3f}", path],
        check=True,
    )
    return path


def slice_wav(src_wav: str, out_wav: str, start_s: float, end_s: float) -> float:
    dur = max(0.12, end_s - start_s)
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-ss", f"{max(0.0, start_s):.3f}", "-t", f"{dur:.3f}",
            "-i", src_wav,
            "-af", "afade=t=in:d=0.015,afade=t=out:st=" + f"{max(0.0, dur - 0.02):.3f}:d=0.02",
            "-ar", "48000", "-ac", "2",
            out_wav,
        ],
        check=True,
    )
    return _probe_duration(out_wav, dur)


def build_audio_and_timeline(
    episode: Dict[str, Any],
    render_dir: str,
    regen_tts: bool = False,
) -> Tuple[str, Dict[str, Any]]:
    slices_dir = os.path.join(render_dir, "slices")
    sfx_dir = os.path.join(render_dir, "sfx")
    os.makedirs(slices_dir, exist_ok=True)

    lang = "en" if str(episode.get("lang") or "ne").lower().startswith("en") else "ne"
    opt_keys = EN_OPT_KEYS if lang == "en" else NE_OPT_KEYS
    voice = str(episode.get("voice") or ("Aoede" if lang == "en" else "Kore"))
    atempo = max(0.85, min(1.35, float(episode.get("playbackSpeed") or 1.04)))
    think_dur = max(1.2, float(episode.get("thinkingSeconds") or 2.4))

    # 1. Build ordered logical blocks (each block has parts[] -> word ranges inside the 1-shot script)
    blocks: List[Dict[str, Any]] = []
    all_words: List[str] = []

    def add_block(key: str, kind: str, parts: List[str], gap_after: float, extra: Optional[Dict[str, Any]] = None):
        b_start_w = len(all_words)
        part_w_starts = []
        for p in parts:
            part_w_starts.append(len(all_words))
            all_words.extend(p.split())
        b_end_w = len(all_words)
        blocks.append({
            "key": key,
            "kind": kind,
            "parts": parts,
            "wStart": b_start_w,
            "wEnd": b_end_w,
            "partWStarts": part_w_starts,
            "gapAfter": gap_after,
            **(extra or {}),
        })

    # Hook block
    hook_cards = (episode.get("hook") or {}).get("cards") or []
    if hook_cards:
        parts = [strip_markup(c.get("narration") or c.get("text") or "") for c in hook_cards]
        add_block("hook", "hook", parts, gap_after=0.45)

    # Questions + optional Pivot
    pivot = episode.get("pivot")
    pivot_after = int(pivot.get("afterQuestion", -1)) if isinstance(pivot, dict) else -1
    questions = episode.get("questions") or []
    for qi, q in enumerate(questions):
        num = int(q.get("num") or qi + 1)
        is_last = qi == len(questions) - 1 and len(questions) >= 5
        if lang == "en":
            prefix = "Final question. " if is_last else ""
            exam_part = f"From {strip_markup(q.get('examTag'))}. " if q.get("examTag") else ""
            hdr = f"{prefix}Question {num}. {exam_part}".strip()
        else:
            num_w = NEPALI_NUM_WORDS.get(num, str(num))
            prefix = "अन्तिम, " if is_last else ""
            exam_part = f"{strip_markup(q.get('examTag'))} बाट।" if q.get("examTag") else ""
            hdr = f"{prefix}प्रश्न नम्बर {num_w}। {exam_part}".strip()

        q_txt = strip_markup(q.get("question") or "")
        opts = q.get("options") or []
        opt_parts = []
        for oi, ot in enumerate(opts):
            k = opt_keys[oi] if oi < 4 else str(oi + 1)
            if lang == "en":
                conj = "or " if oi == len(opts) - 1 else ""
                opt_parts.append(f"{conj}{k}, {strip_markup(ot)}.")
            else:
                conj = "र " if oi == len(opts) - 1 else ""
                opt_parts.append(f"{conj}{k}, {strip_markup(ot)}।")
        add_block(f"q{qi}_ask", "q_ask", [hdr, q_txt] + opt_parts, gap_after=think_dur, extra={"qi": qi})

        ci = int(q.get("correctIndex") or 0)
        ck = opt_keys[ci] if 0 <= ci < 4 else opt_keys[0]
        ans_disp = strip_markup(q.get("answerDisplay") or (opts[ci] if ci < len(opts) else ""))
        rev_head = "Correct answer is," if lang == "en" else "सही उत्तर हो,"
        rev_ans = f"{ck}, {ans_disp}." if lang == "en" else f"{ck}, {ans_disp}।"
        rem_lines = [strip_markup(x) for x in (q.get("remember") or []) if strip_markup(x)]
        add_block(f"q{qi}_ans", "q_ans", [rev_head, rev_ans] + rem_lines, gap_after=0.55, extra={"qi": qi})

        if pivot_after == qi + 1 and isinstance(pivot, dict) and pivot.get("cards"):
            p_parts = [strip_markup(c.get("narration") or c.get("text") or "") for c in pivot["cards"]]
            add_block("pivot", "pivot", p_parts, gap_after=0.45)

    # Outro block
    outro_cards = (episode.get("outro") or {}).get("cards") or []
    if outro_cards:
        parts = [strip_markup(c.get("narration") or c.get("text") or "") for c in outro_cards]
        add_block("outro", "outro", parts, gap_after=0.85)

    # 2. Make EXACTLY ONE SINGLE /geminitts call for the entire episode!
    full_prompt = " ".join(all_words)
    one_shot = synthesize_one_shot_tts(full_prompt, render_dir, lang=lang, voice=voice, atempo=atempo, regen_tts=regen_tts)
    aligned = _align_words(all_words, one_shot.get("timestamps"), one_shot["duration"])

    # 3. Slice 1-shot WAV at exact block boundaries & splice exact thinking pauses + breath gaps
    concat_wavs: List[str] = []
    sfx_events: List[Tuple[str, float]] = []
    scenes: List[Dict[str, Any]] = []
    cur_t = 0.0
    q_scene_map: Dict[int, Dict[str, Any]] = {}

    for bi, blk in enumerate(blocks):
        w0, w1 = blk["wStart"], blk["wEnd"]
        if w0 >= len(aligned) or w1 <= w0:
            continue
        raw_s = max(0.0, aligned[w0][0] - (0.04 if bi > 0 else 0.0))
        raw_e = min(one_shot["duration"], aligned[w1 - 1][1] + 0.06)
        if bi + 1 < len(blocks) and blocks[bi + 1]["wStart"] < len(aligned):
            next_s = aligned[blocks[bi + 1]["wStart"]][0]
            if next_s > raw_s + 0.15:
                raw_e = min(raw_e, (aligned[w1 - 1][1] + next_s) / 2.0)

        sl_path = os.path.join(slices_dir, f"blk_{bi:02d}_{blk['key']}.wav")
        sl_dur = slice_wav(one_shot["wav"], sl_path, raw_s, raw_e)
        blk_t0 = cur_t
        concat_wavs.append(sl_path)

        # Map each part's start time into the spliced master timeline
        part_times = []
        for pw in blk["partWStarts"]:
            if pw < len(aligned):
                rel = max(0.0, min(sl_dur, aligned[pw][0] - raw_s))
                part_times.append(round(blk_t0 + rel, 3))
            else:
                part_times.append(round(blk_t0 + sl_dur, 3))

        cur_t += sl_dur
        gap = blk["gapAfter"]

        if blk["kind"] == "hook":
            for ci, c_time in enumerate(part_times):
                sfx_events.append(("chime" if ci == len(part_times) - 1 else "pop", c_time))
            sil_p = make_silence_wav(os.path.join(slices_dir, f"gap_{bi:02d}.wav"), gap)
            concat_wavs.append(sil_p)
            cur_t += gap
            scenes.append({"type": "hook", "start": round(blk_t0, 3), "end": round(cur_t, 3), "cardTimes": part_times})

        elif blk["kind"] == "pivot":
            for c_time in part_times:
                sfx_events.append(("pop", c_time))
            sil_p = make_silence_wav(os.path.join(slices_dir, f"gap_{bi:02d}.wav"), gap)
            concat_wavs.append(sil_p)
            cur_t += gap
            scenes.append({"type": "pivot", "start": round(blk_t0, 3), "end": round(cur_t, 3), "cardTimes": part_times})

        elif blk["kind"] == "q_ask":
            qi = blk["qi"]
            q_text_start = part_times[1] if len(part_times) > 1 else round(blk_t0 + 0.8, 3)
            opt_starts = part_times[2:] if len(part_times) > 2 else []
            for ot in opt_starts:
                sfx_events.append(("pop", ot))
            think_start = cur_t
            for ti in range(4):
                sfx_events.append(("tick", think_start + ti * (gap / 4.0) + 0.08))
            sil_p = make_silence_wav(os.path.join(slices_dir, f"gap_{bi:02d}_think.wav"), gap)
            concat_wavs.append(sil_p)
            cur_t += gap
            q_scene_map[qi] = {
                "type": "question",
                "index": qi,
                "start": round(blk_t0, 3),
                "qTextStart": q_text_start,
                "optStarts": opt_starts,
                "thinkStart": round(think_start, 3),
                "thinkEnd": round(cur_t, 3),
            }

        elif blk["kind"] == "q_ans":
            qi = blk["qi"]
            q_sc = q_scene_map.get(qi, {"type": "question", "index": qi, "start": round(blk_t0, 3)})
            reveal_prep = part_times[0] if len(part_times) > 0 else round(blk_t0, 3)
            reveal_start = part_times[1] if len(part_times) > 1 else round(blk_t0 + 0.55, 3)
            sfx_events.append(("chime", reveal_start))
            rem_times = part_times[2:] if len(part_times) > 2 else [round(blk_t0 + sl_dur * 0.45, 3)]
            remember_start = max(reveal_start + 1.15, rem_times[0] - 0.12)
            sil_p = make_silence_wav(os.path.join(slices_dir, f"gap_{bi:02d}.wav"), gap)
            concat_wavs.append(sil_p)
            cur_t += gap
            q_sc.update({
                "end": round(cur_t, 3),
                "revealPrepStart": round(reveal_prep, 3),
                "revealStart": round(reveal_start, 3),
                "rememberStart": round(remember_start, 3),
                "remTimes": rem_times,
            })
            scenes.append(q_sc)

        elif blk["kind"] == "outro":
            for ci, c_time in enumerate(part_times):
                sfx_events.append(("chime" if ci == len(part_times) - 1 else "pop", c_time))
            sil_p = make_silence_wav(os.path.join(slices_dir, f"gap_{bi:02d}.wav"), gap)
            concat_wavs.append(sil_p)
            cur_t += gap
            scenes.append({"type": "outro", "start": round(blk_t0, 3), "end": round(cur_t, 3), "cardTimes": part_times})

    # 4. Concatenate spliced voice track
    concat_txt = os.path.join(render_dir, "concat.txt")
    with open(concat_txt, "w", encoding="utf-8") as f:
        for wp in concat_wavs:
            safe_p = os.path.abspath(wp).replace("\\", "/").replace("'", "'\\''")
            f.write(f"file '{safe_p}'\n")
    voice_wav = os.path.join(render_dir, "master_voice.wav")
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concat_txt, "-ar", "48000", "-ac", "2", voice_wav],
        check=True,
    )
    total_dur = _probe_duration(voice_wav, cur_t)

    # 5. Mix procedural SFX into master_audio.wav
    sfx_files = generate_sfx_files(sfx_dir)
    master_audio = os.path.join(render_dir, "master_audio.wav")
    if sfx_events:
        cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", voice_wav]
        filter_parts = ["[0:a]volume=1.0[v0]"]
        mix_labels = ["[v0]"]
        for idx, (kind, ts_s) in enumerate(sfx_events, start=1):
            cmd.extend(["-i", sfx_files[kind]])
            ms = max(0, int(round(ts_s * 1000)))
            vol = "0.55" if kind == "tick" else ("0.65" if kind == "chime" else "0.40")
            filter_parts.append(f"[{idx}:a]adelay={ms}|{ms},volume={vol}[s{idx}]")
            mix_labels.append(f"[s{idx}]")
        filter_parts.append(f"{''.join(mix_labels)}amix=inputs={len(mix_labels)}:duration=first:normalize=0,alimiter=limit=0.95[aout]")
        cmd.extend(["-filter_complex", ";".join(filter_parts), "-map", "[aout]", "-ar", "48000", "-ac", "2", master_audio])
        subprocess.run(cmd, check=True)
    else:
        shutil.copy2(voice_wav, master_audio)

    timeline = {"totalDuration": round(total_dur, 3), "scenes": scenes}
    with open(os.path.join(render_dir, "timeline.json"), "w", encoding="utf-8") as f:
        json.dump(timeline, f, ensure_ascii=False, indent=2)
    return master_audio, timeline


def _build_slide_segments(timeline: Dict[str, Any]) -> List[Dict[str, Any]]:
    """
    Converts the timeline into ~100 discrete visual state segments (instead of 7,400+ frames!).
    Playwright captures ONLY ~100 crisp 1080x1920 PNGs (~4 seconds total), and FFmpeg natively
    composites them at 30/60fps with smooth animated countdown & global progress bars (~8 seconds!).
    """
    segs: List[Dict[str, Any]] = []
    total_dur = float(timeline.get("totalDuration") or 1.0)

    def add_seg(t0: float, t1: float, sample_t: float, think: bool = False):
        a = max(0.0, min(total_dur, float(t0)))
        b = max(a, min(total_dur, float(t1)))
        if b - a < 0.03:
            return
        # Always sample strictly inside [a, b) with settled opacity whenever possible
        st_clamped = max(a + 0.005, min(b - 0.005, float(sample_t)))
        segs.append({"start": a, "end": b, "dur": b - a, "sample_t": st_clamped, "think": think})

    for sc in timeline.get("scenes") or []:
        t_type = sc.get("type")
        s0 = float(sc.get("start", 0.0))
        s1 = float(sc.get("end", s0))
        if t_type in ("hook", "pivot", "outro"):
            cts = [float(x) for x in (sc.get("cardTimes") or [])]
            if not cts:
                add_seg(s0, s1, s0 + 0.35)
                continue
            if cts[0] > s0 + 0.05:
                add_seg(s0, cts[0], s0 + 0.30)
            for i, ct in enumerate(cts):
                nxt = cts[i + 1] if i + 1 < len(cts) else s1
                # Sample at ct + 0.35 (clamped before nxt) so card is 100% settled
                samp = min(nxt - 0.01, ct + 0.35) if nxt > ct + 0.05 else ct + 0.35
                add_seg(ct, nxt, samp)
        elif t_type == "question":
            qt = float(sc.get("qTextStart", s0 + 0.8))
            opts = [float(x) for x in (sc.get("optStarts") or [])]
            ts = float(sc.get("thinkStart", qt + 2.0))
            te = float(sc.get("thinkEnd", ts + 2.4))
            rp = float(sc.get("revealPrepStart", te))
            rs = float(sc.get("revealStart", rp + 0.6))
            rem_s = float(sc.get("rememberStart", rs + 1.5))
            rem_ts = [float(x) for x in (sc.get("remTimes") or [])]

            # Header -> Question -> Options 0..3
            add_seg(s0, qt, min(qt - 0.01, s0 + 0.35))
            first_opt = opts[0] if opts else ts
            add_seg(qt, first_opt, min(first_opt - 0.01, qt + 0.35))
            for oi, ot in enumerate(opts):
                nxt = opts[oi + 1] if oi + 1 < len(opts) else ts
                add_seg(ot, nxt, min(nxt - 0.01, ot + 0.30))

            # Thinking countdown: 6 crisp progress-bar steps synced to clock ticks (zero FFmpeg filter overhead!)
            t_steps = 6
            step_d = max(0.08, (te - ts) / t_steps)
            for si_t in range(t_steps):
                sa = ts + si_t * step_d
                sb = ts + (si_t + 1) * step_d if si_t < t_steps - 1 else te
                add_seg(sa, sb, sa + step_d * 0.55)
            # Reveal prep ("सही उत्तर...") -> Revealed correct answer
            if rs > rp + 0.04:
                add_seg(rp, rs, rp + 0.05)
            add_seg(rs, rem_s, min(rem_s - 0.01, rs + 0.35))

            # Remember card(s)
            if len(rem_ts) <= 1:
                add_seg(rem_s, s1, min(s1 - 0.01, rem_s + 0.40))
            else:
                if rem_ts[0] > rem_s + 0.05:
                    add_seg(rem_s, rem_ts[0], rem_s + 0.30)
                for ri, rt in enumerate(rem_ts):
                    nxt = rem_ts[ri + 1] if ri + 1 < len(rem_ts) else s1
                    add_seg(rt, nxt, min(nxt - 0.01, rt + 0.35))

    # Ensure gapless coverage from 0 -> total_dur
    if segs:
        segs[0]["start"] = 0.0
        for i in range(len(segs) - 1):
            segs[i]["end"] = segs[i + 1]["start"]
            segs[i]["dur"] = max(0.03, segs[i]["end"] - segs[i]["start"])
        segs[-1]["end"] = total_dur
        segs[-1]["dur"] = max(0.05, total_dur - segs[-1]["start"])
    return segs


def render_mp4(
    episode_path: str,
    out_mp4: str,
    fps: int = 60,
    regen_tts: bool = False,
    max_questions: int = 0,
):
    with open(episode_path, "r", encoding="utf-8") as f:
        episode = json.load(f)

    if max_questions > 0 and isinstance(episode.get("questions"), list):
        episode["questions"] = episode["questions"][:max_questions]

    ep_id = str(episode.get("id") or os.path.splitext(os.path.basename(episode_path))[0])
    render_dir = os.path.join(REELS_DIR, "renders", ep_id)
    slides_dir = os.path.join(render_dir, "slides")
    os.makedirs(slides_dir, exist_ok=True)
    os.makedirs(os.path.dirname(os.path.abspath(out_mp4)), exist_ok=True)

    master_audio, timeline = build_audio_and_timeline(episode, render_dir, regen_tts=regen_tts)
    total_dur = float(timeline["totalDuration"])
    segs = _build_slide_segments(timeline)

    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=REELS_DIR)
    class QuietServer(socketserver.TCPServer):
        allow_reuse_address = True
    httpd = QuietServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    srv_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    srv_thread.start()

    theme_colors = {
        "royal-cobalt": ("0x1D4ED8", "0x2563EB"),
        "himalayan-indigo": ("0x1D4ED8", "0x2563EB"),
        "emerald-ivory": ("0x0F4C3A", "0xD97706"),
        "editorial-sage": ("0x0F4C3A", "0xD97706"),
        "midnight-indigo": ("0x38BDF8", "0x38BDF8"),
        "midnight-amber": ("0x38BDF8", "0x38BDF8"),
        "royal-plum": ("0x7C3AED", "0x9333EA"),
        "sunset-terracotta": ("0xC2410C", "0xC2410C"),
        "graphite-mono": ("0x2563EB", "0x2563EB"),
        "classic-paper": ("0x2563EB", "0x2563EB"),
    }
    bar_color, think_color = theme_colors.get(str(episode.get("theme") or "royal-cobalt"), ("0x1D4ED8", "0x2563EB"))

    print(f"⚡ Ultra-Fast Slide Engine: capturing only {len(segs)} crisp 1080x1920 states (instead of {int(total_dur * fps)} frames!)...", flush=True)
    t0 = time.time()
    think_overlays: List[str] = []
    slide_files: List[Tuple[str, float]] = []

    from playwright.sync_api import sync_playwright
    try:
        with sync_playwright() as p:
            launch_args = ["--no-sandbox", "--disable-dev-shm-usage"]
            browser = None
            last_err = None
            for opts in (
                {"headless": True, "args": launch_args},
                {"headless": True, "channel": "chrome", "args": launch_args},
                {"headless": True, "channel": "msedge", "args": launch_args},
            ):
                try:
                    browser = p.chromium.launch(**opts)
                    break
                except Exception as exc:
                    last_err = exc
            if browser is None:
                raise RuntimeError(f"Could not launch Chromium/Chrome/Edge via Playwright: {last_err}")

            page = browser.new_page(viewport={"width": 1080, "height": 1920}, device_scale_factor=1)
            page.goto(f"http://127.0.0.1:{port}/player.html?render=1", wait_until="networkidle")
            page.evaluate("() => document.fonts ? document.fonts.ready : Promise.resolve()")
            page.evaluate("([ep, tl]) => window.__loadForRender(ep, tl)", [episode, timeline])

            for si, seg in enumerate(segs):
                page.evaluate("t => window.__seekToTime(t)", seg["sample_t"])
                img_path = os.path.join(slides_dir, f"slide_{si:03d}.jpg")
                page.screenshot(path=img_path, type="jpeg", quality=94)
                slide_files.append((img_path, seg["dur"]))
                if (si + 1) % 25 == 0 or si == len(segs) - 1:
                    print(f"  [slides] {si + 1}/{len(segs)} states captured ({time.time() - t0:.1f}s)", flush=True)
            browser.close()
    finally:
        httpd.shutdown()
        httpd.server_close()

    # Write FFmpeg concat demuxer file with exact per-slide durations
    # Use a 24fps CFR output (NO sparse VFR + NO drawbox filters!) so h264_nvenc, libx264,
    # Facebook Reels, YouTube Shorts, and mobile players NEVER drop or delay any slide.
    out_fps = 24 if _has_nvenc() else min(24, max(12, int(fps)))
    slides_txt = os.path.join(render_dir, "slides_concat.txt")
    with open(slides_txt, "w", encoding="utf-8") as f:
        for img_p, dur in slide_files:
            safe_p = os.path.abspath(img_p).replace("\\", "/").replace("'", "'\\''")
            f.write(f"file '{safe_p}'\n")
            f.write(f"duration {dur:.4f}\n")
        if slide_files:
            last_p = os.path.abspath(slide_files[-1][0]).replace("\\", "/").replace("'", "'\\''")
            f.write(f"file '{last_p}'\n")

    use_nvenc = _has_nvenc()
    t_enc = time.time()
    if use_nvenc:
        # On Colab GPU (T4/L4): rock-solid 24fps CFR hardware NVENC (no VFR slide drops, ~8-12s for 5 min!)
        vcodec = [
            "-vf", f"fps={out_fps},format=yuv420p",
            "-fps_mode", "cfr", "-r", str(out_fps),
            "-c:v", "h264_nvenc", "-preset", "p4", "-cq", "18",
            "-bf", "0", "-g", str(out_fps * 2),
        ]
        print(f"🚀 Encoding {total_dur:.1f}s ({len(slide_files)} slides → {out_fps}fps CFR) on GPU (h264_nvenc)...", flush=True)
    else:
        # On Local PC CPU: rock-solid CFR encoding with tune stillimage (~20-35s for 4 min, zero slide drops!)
        vcodec = [
            "-vf", f"fps={out_fps},format=yuv420p",
            "-fps_mode", "cfr", "-r", str(out_fps),
            "-c:v", "libx264", "-preset", "ultrafast", "-tune", "stillimage", "-crf", "18",
            "-bf", "0", "-g", str(out_fps * 2),
        ]
        print(f"🚀 Encoding {total_dur:.1f}s ({len(slide_files)} slides → {out_fps}fps CFR) in FFmpeg CPU...", flush=True)

    ff_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", slides_txt,
        "-i", master_audio,
        *vcodec,
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        "-shortest",
        out_mp4,
    ]
    subprocess.run(ff_cmd, check=True)
    mb = os.path.getsize(out_mp4) / (1024 * 1024)
    print(f"✅ Exported MP4: {out_mp4} ({mb:.1f} MB, {total_dur:.1f}s) in {time.time() - t0:.1f}s total (FFmpeg: {time.time() - t_enc:.1f}s)!", flush=True)


def main():
    ap = argparse.ArgumentParser(description="Render 1080x1920 Viral Quiz Reel MP4 (1-Shot Gemini TTS)")
    ap.add_argument("--episode", required=True, help="Relative or absolute path to episode JSON")
    ap.add_argument("--out", default="", help="Output MP4 path")
    ap.add_argument("--fps", type=int, default=60, help="Frames per second (60 for Colab GPU, 30 for fast local)")
    ap.add_argument("--regen-tts", action="store_true", help="Force regenerate 1-shot TTS audio")
    ap.add_argument("--max-questions", type=int, default=0, help="Limit questions for quick test render")
    args = ap.parse_args()

    ep_path = args.episode if os.path.isabs(args.episode) else os.path.join(REELS_DIR, args.episode)
    if not os.path.exists(ep_path):
        raise FileNotFoundError(f"Episode JSON not found: {ep_path}")
    ep_id = os.path.splitext(os.path.basename(ep_path))[0]
    out_mp4 = args.out or os.path.join(REELS_DIR, "renders", ep_id, f"{ep_id}.mp4")
    render_mp4(ep_path, out_mp4, fps=args.fps, regen_tts=args.regen_tts, max_questions=args.max_questions)


if __name__ == "__main__":
    main()
