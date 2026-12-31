"""
nepal_studio/render_video.py

1-Shot TTS + GPU-Accelerated 2.5D MapLibre WebGL Video Exporter.
Works for ANY Nepal story JSON (e.g. `stories/geographical_nicknames.json`,
`stories/china_india_border.json`, etc.) on both Colab Pro (T4/L4 GPU with h264_nvenc!)
and local PC.

Usage:
  # Full GPU MP4 export (makes 1 single /geminitts call, caches audio + timeline):
  python nepal_studio/render_video.py --story stories/geographical_nicknames.json

  # Instant 60fps live preview server in browser (generates 1-shot TTS + timeline, no wait):
  python nepal_studio/render_video.py --story stories/geographical_nicknames.json --preview
"""

import argparse
import base64
import functools
import http.server
import json
import os
import re
import shutil
import socketserver
import subprocess
import sys
import threading
import time
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Tuple

import requests

STUDIO_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(STUDIO_DIR)
GEMINI_TTS_URL = os.environ.get(
    "GEMINI_TTS_URL",
    "https://mukeshpokharel-testing.hf.space/geminitts",
).strip()


def _has_nvenc() -> bool:
    """Detects whether NVIDIA GPU hardware encoder (h264_nvenc) is available (e.g. Colab T4/L4)."""
    try:
        r = subprocess.run(
            ["ffmpeg", "-hide_banner", "-encoders"],
            capture_output=True,
            text=True,
            timeout=10,
        )
        if "h264_nvenc" not in (r.stdout or ""):
            return False
        # Verify an NVIDIA GPU is actually attached
        nv = subprocess.run(["nvidia-smi"], capture_output=True, timeout=5)
        return nv.returncode == 0
    except Exception:
        return False


def _probe_duration(path: str, default: float = 60.0) -> float:
    try:
        r = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                path,
            ],
            capture_output=True,
            text=True,
            timeout=15,
        )
        return max(1.0, float((r.stdout or "").strip()))
    except Exception:
        return default


def _norm_tok(tok: str) -> str:
    return re.sub(r"[^\w\u0900-\u0963\u0966-\u097F]+", "", str(tok or "")).strip().lower()


def _align_script_words(
    script_words: List[str],
    api_ts: Optional[List[Dict[str, Any]]],
    total_dur: float,
) -> List[Dict[str, Any]]:
    """Anchor-locked SequenceMatcher alignment (handles Nepali danda & ASR splits without drift)."""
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
                e = max(s + 0.06, float(it.get("end", s + 0.22)))
                assigned[i_s + k] = (s, e)

        t_min = max(0.0, float(api_ts[0].get("start", 0.0)))
        t_max = min(total_dur, max(t_min + 0.5, float(api_ts[-1].get("end", total_dur - 0.3))))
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
                t1 = min(total_dur, t0 + max(0.10 * (j - idx), 0.15))
            weights = [max(2.0, float(len(_norm_tok(script_words[k])))) for k in range(idx, j)]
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

    # Proportional fallback when timestamps unavailable
    weights = [max(2.0, float(len(_norm_tok(w)))) for w in script_words]
    tot_w = sum(weights) or 1.0
    speech_dur = max(1.0, total_dur - 0.8)
    cur = 0.1
    out = []
    for sw, wt in zip(script_words, weights):
        wd = speech_dur * (wt / tot_w)
        out.append({"word": sw, "start": round(cur, 3), "end": round(cur + wd, 3)})
        cur += wd
    return out


def synthesize_story_audio_and_timeline(
    story: Dict[str, Any],
    render_dir: str,
    regen_tts: bool = False,
) -> Tuple[str, str, Dict[str, Any]]:
    """
    Makes 1 single /geminitts request for the entire story, aligns all beats & words,
    and saves `master_voice.wav` + `timeline.json` inside `render_dir`.
    """
    os.makedirs(render_dir, exist_ok=True)
    voice_wav = os.path.join(render_dir, "master_voice.wav")
    timeline_json = os.path.join(render_dir, "timeline.json")

    if not regen_tts and os.path.exists(voice_wav) and os.path.exists(timeline_json):
        print(f"♻️ Reusing cached 1-shot TTS & timeline in {render_dir}")
        with open(timeline_json, "r", encoding="utf-8") as f:
            return voice_wav, timeline_json, json.load(f)

    beats = story["beats"]
    all_words: List[str] = []
    beat_ranges: List[Tuple[int, int]] = []
    for b in beats:
        w0 = len(all_words)
        txt = str(b.get("narration") or b.get("narration_ne") or "").strip()
        toks = txt.split()
        all_words.extend(toks)
        beat_ranges.append((w0, len(all_words)))

    full_prompt = " ".join(
        str(b.get("narration") or b.get("narration_ne") or "").strip()
        for b in beats
        if str(b.get("narration") or b.get("narration_ne") or "").strip()
    )
    voice = story.get("voice", "Charon")
    lang = str(story.get("language") or "ne").strip().lower()
    atempo = max(0.80, min(1.45, float(story.get("playback_speed", 1.05))))

    print(f"🎙️ Requesting 1 single /geminitts call ({len(beats)} beats, {len(all_words)} words, voice={voice}, lang={lang})...")
    api_ts = None
    raw_audio = None
    try:
        r = requests.post(
            GEMINI_TTS_URL,
            json={"prompt": full_prompt, "voice": voice, "timestamps": True, "language": lang},
            timeout=180,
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
                    raw_pcm = os.path.join(render_dir, "raw_tts.pcm")
                    with open(raw_pcm, "wb") as f:
                        f.write(raw_bytes)
                    raw_audio = os.path.join(render_dir, "raw_tts.wav")
                    subprocess.run(
                        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "s16le", "-ar", str(rate), "-ac", "1", "-i", raw_pcm, raw_audio],
                        check=True,
                    )
                else:
                    ext = ".mp3" if "mp3" in mime or "mpeg" in mime else ".wav"
                    raw_audio = os.path.join(render_dir, f"raw_tts{ext}")
                    with open(raw_audio, "wb") as f:
                        f.write(raw_bytes)

                raw_ts = data.get("timestamps") or data.get("wordTimestamps")
                if isinstance(raw_ts, list) and raw_ts:
                    api_ts = [
                        {
                            "word": str(it.get("word") or it.get("text") or "").strip(),
                            "start": float(it.get("start", 0.0)) / atempo,
                            "end": float(it.get("end", 0.25)) / atempo,
                        }
                        for it in raw_ts
                        if str(it.get("word") or it.get("text") or "").strip()
                    ]
    except Exception as e:
        print(f"⚠️ Remote /geminitts failed ({e}), falling back to gTTS...")

    if not raw_audio:
        from gtts import gTTS

        raw_audio = os.path.join(render_dir, "raw_gtts.mp3")
        gTTS(text=full_prompt, lang="ne", slow=False).save(raw_audio)

    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", raw_audio,
            "-filter:a", f"atempo={atempo:.3f},apad=pad_dur=0.90",
            "-ar", "48000", "-ac", "2",
            voice_wav,
        ],
        check=True,
    )
    total_dur = _probe_duration(voice_wav, default=75.0)
    aligned_words = _align_script_words(all_words, api_ts, total_dur)

    tl_beats = []
    n_b = len(beats)
    for i, (b, (w0, w1)) in enumerate(zip(beats, beat_ranges)):
        bw = aligned_words[w0:w1]
        st = 0.0 if i == 0 else tl_beats[-1]["end"]
        if i == n_b - 1:
            en = total_dur
        else:
            cur_end = bw[-1]["end"] if bw else st + 2.0
            nw0 = beat_ranges[i + 1][0]
            nxt_start = aligned_words[nw0]["start"] if nw0 < len(aligned_words) else cur_end
            en = 0.5 * (cur_end + nxt_start) if nxt_start > cur_end else max(st + 0.5, cur_end)
        en = min(total_dur, max(st + 0.5, en))
        tl_beats.append({**b, "start": round(st, 3), "end": round(en, 3), "duration": round(en - st, 3), "words": bw})

    rel_audio = os.path.relpath(voice_wav, STUDIO_DIR).replace("\\", "/")
    tl_obj = {"id": story["id"], "total_duration": round(total_dur, 3), "audio_url": rel_audio, "beats": tl_beats}
    with open(timeline_json, "w", encoding="utf-8") as f:
        json.dump(tl_obj, f, ensure_ascii=False, indent=2)
    print(f"✅ 1-shot TTS ready: {total_dur:.2f}s ({len(tl_beats)} beats synced, timestamps={'exact' if api_ts else 'estimated'})")
    return voice_wav, timeline_json, tl_obj


def _start_static_server(directory: str, port: int = 0, capture_dir: str = "", capture_holder: Optional[Dict[str, Any]] = None):
    stories_root = os.path.abspath(os.path.join(directory, "stories"))

    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=directory, **kwargs)

        def log_message(self, format, *args):
            pass

        def do_GET(self):
            if self.path.split("?", 1)[0] == "/api/nepal-map-studio/episodes":
                eps = []
                if os.path.isdir(stories_root):
                    for fn in sorted(os.listdir(stories_root)):
                        if not fn.endswith(".json"):
                            continue
                        try:
                            with open(os.path.join(stories_root, fn), "r", encoding="utf-8") as f:
                                d = json.load(f)
                            ep_num = int(d.get("episode") or (1 if fn == "geographical_nicknames.json" else 999))
                            eps.append({
                                "episode": ep_num,
                                "id": d.get("id") or fn[:-5],
                                "title_ne": d.get("title_ne") or d.get("title_en") or fn,
                                "title_en": d.get("title_en") or "",
                                "beatCount": len(d.get("beats") or []),
                                "storyFile": f"stories/{fn}",
                            })
                        except Exception:
                            pass
                eps.sort(key=lambda x: (x["episode"], x["storyFile"]))
                mx = max((e["episode"] for e in eps if e["episode"] < 900), default=0)
                resp = json.dumps({"ok": True, "episodes": eps, "nextEpisode": mx + 1}, ensure_ascii=False).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(resp)))
                self.end_headers()
                self.wfile.write(resp)
                return
            super().do_GET()

        def do_POST(self):
            path_only = self.path.split("?", 1)[0]
            if path_only == "/api/nepal-map-studio/upload-capture" and capture_dir:
                try:
                    qs = self.path.split("?", 1)[1] if "?" in self.path else ""
                    ext = "mp4" if "ext=mp4" in qs else "webm"
                    length = int(self.headers.get("Content-Length", "0"))
                    raw = self.rfile.read(length)
                    os.makedirs(capture_dir, exist_ok=True)
                    out_p = os.path.join(capture_dir, f"fast_capture.{ext}")
                    with open(out_p, "wb") as f:
                        f.write(raw)
                    if capture_holder is not None:
                        capture_holder["path"] = out_p
                    resp = json.dumps({"ok": True, "bytes": len(raw)}).encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(resp)))
                    self.end_headers()
                    self.wfile.write(resp)
                except Exception as exc:
                    resp = json.dumps({"ok": False, "error": str(exc)}).encode("utf-8")
                    self.send_response(400)
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(resp)))
                    self.end_headers()
                    self.wfile.write(resp)
                return
            if path_only == "/api/nepal-map-studio/save-story":
                try:
                    length = int(self.headers.get("Content-Length", "0"))
                    raw = self.rfile.read(length)
                    payload = json.loads(raw.decode("utf-8"))
                    rel = str(payload.get("storyFile") or "stories/geographical_nicknames.json").lstrip("/\\")
                    target = os.path.abspath(os.path.join(directory, rel))
                    if not target.startswith(stories_root + os.sep) or not target.endswith(".json"):
                        raise ValueError("Invalid story file path.")
                    story_obj = payload.get("story")
                    if not isinstance(story_obj, dict) or not isinstance(story_obj.get("beats"), list):
                        raise ValueError("Story JSON must contain a beats array.")
                    os.makedirs(os.path.dirname(target), exist_ok=True)
                    with open(target, "w", encoding="utf-8") as f:
                        json.dump(story_obj, f, ensure_ascii=False, indent=2)
                        f.write("\n")
                    resp = json.dumps({"ok": True, "saved": os.path.relpath(target, directory).replace("\\", "/")}).encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(resp)))
                    self.end_headers()
                    self.wfile.write(resp)
                except Exception as exc:
                    resp = json.dumps({"ok": False, "error": str(exc)}).encode("utf-8")
                    self.send_response(400)
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(resp)))
                    self.end_headers()
                    self.wfile.write(resp)
                return
            self.send_response(404)
            self.end_headers()

    httpd = socketserver.TCPServer(("127.0.0.1", port), QuietHandler)
    actual_port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, actual_port


def _find_bgm(preferred: str = "") -> Optional[str]:
    music_dir = os.path.join(STUDIO_DIR, "music")
    if preferred:
        pref_path = os.path.join(music_dir, preferred) if not os.path.isabs(preferred) else preferred
        if os.path.exists(pref_path) and os.path.getsize(pref_path) > 1000:
            return pref_path
    if os.path.isdir(music_dir):
        for fn in sorted(os.listdir(music_dir)):
            if fn.lower().endswith((".mp3", ".m4a", ".wav")):
                p = os.path.join(music_dir, fn)
                if os.path.getsize(p) > 1000:
                    return p
    for cand in (
        os.path.join(REPO_ROOT, "assets", "music", "music1.m4a"),
        os.path.join(REPO_ROOT, "musics", "1.m4a"),
        os.path.join(REPO_ROOT, "background_music.m4a"),
    ):
        if os.path.exists(cand) and os.path.getsize(cand) > 1000:
            return cand
    return None


def _unlock_colab_nvidia_egl() -> None:
    """Register /usr/lib64-nvidia/libEGL_nvidia.so* for GLVND on Google Colab Linux so Chromium uses real NVIDIA GPU WebGL."""
    if not sys.platform.startswith("linux"):
        return
    import glob
    hits = sorted(glob.glob("/usr/**/libEGL_nvidia.so*", recursive=True))
    if not hits:
        return
    icd_dir = "/usr/share/glvnd/egl_vendor.d"
    icd_path = os.path.join(icd_dir, "10_nvidia.json")
    try:
        os.makedirs(icd_dir, exist_ok=True)
        with open(icd_path, "w", encoding="utf-8") as f:
            json.dump({"file_format_version": "1.0.0", "ICD": {"library_path": hits[0]}}, f)
        os.environ["__EGL_VENDOR_LIBRARY_FILENAMES"] = icd_path
        print(f"⚡ Unlocked NVIDIA EGL ICD -> {hits[0]}", flush=True)
    except Exception as exc:
        print(f"⚠️ Could not register NVIDIA EGL ICD: {exc}", flush=True)


def _launch_chromium(p):
    launch_args = [
        "--enable-webgl",
        "--ignore-gpu-blocklist",
        "--no-sandbox",
        "--disable-dev-shm-usage",
    ]
    if sys.platform.startswith("linux"):
        if _has_nvenc():
            _unlock_colab_nvidia_egl()
            # Use real NVIDIA GPU hardware EGL WebGL on Colab T4/L4/A100!
            launch_args.extend(["--headless=new", "--use-gl=angle", "--use-angle=gl-egl", "--ozone-platform=headless"])
            print("⚡ Launching Chromium with NVIDIA Hardware GPU EGL WebGL", flush=True)
        else:
            launch_args.extend(["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    else:
        launch_args.append("--use-gl=angle")
    # Prefer system Chrome/Edge on Windows/Mac (full GPU WebGL, no extra Playwright download needed),
    # then fall back to bundled Playwright Chromium (e.g. Google Colab Linux).
    for ch in ("chrome", "msedge", None):
        try:
            kwargs = {"headless": True, "args": launch_args}
            if ch:
                kwargs["channel"] = ch
            return p.chromium.launch(**kwargs)
        except Exception:
            continue
    return p.chromium.launch(headless=True, args=launch_args)


def export_mp4_gpu(
    story_rel: str,
    timeline_rel: str,
    voice_wav: str,
    total_dur: float,
    out_mp4: str,
    fps: int = 30,
    enable_music: bool = True,
    trim_start: float = 0.0,
    trim_end: float = 0.0,
):
    from playwright.sync_api import sync_playwright

    t_start = max(0.0, float(trim_start or 0.0))
    t_end = float(trim_end) if (trim_end and float(trim_end) > t_start + 0.2) else float(total_dur)
    t_end = min(float(total_dur), t_end)
    eff_dur = max(0.5, t_end - t_start)

    # Trim & optionally mix subtle BGM
    final_audio = voice_wav
    bgm = _find_bgm() if enable_music else None
    trimmed_audio = os.path.join(os.path.dirname(voice_wav), "final_audio_mixed.wav")
    if bgm:
        fade_out = max(0.0, eff_dur - 2.4)
        flt = f"[1:a]volume=0.12,afade=t=in:st=0:d=1.2,afade=t=out:st={fade_out:.2f}:d=2.2[b];[0:a][b]amix=inputs=2:duration=first[a]"
        r = subprocess.run(
            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{t_start:.3f}", "-t", f"{eff_dur:.3f}", "-i", voice_wav, "-stream_loop", "-1", "-i", bgm, "-filter_complex", flt, "-map", "[a]", "-ar", "48000", "-ac", "2", trimmed_audio]
        )
        if r.returncode == 0 and os.path.exists(trimmed_audio):
            final_audio = trimmed_audio
    elif t_start > 0.01 or t_end < total_dur - 0.05:
        r = subprocess.run(
            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-ss", f"{t_start:.3f}", "-t", f"{eff_dur:.3f}", "-i", voice_wav, "-ar", "48000", "-ac", "2", trimmed_audio]
        )
        if r.returncode == 0 and os.path.exists(trimmed_audio):
            final_audio = trimmed_audio

    use_nvenc = _has_nvenc()
    vcodec_args = (
        ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "23"]
        if use_nvenc
        else ["-c:v", "libx264", "-preset", "veryfast", "-crf", "22"]
    )
    print(f"🚀 Encoder: {'NVIDIA GPU (h264_nvenc)' if use_nvenc else 'CPU (libx264 veryfast)'} | {fps}fps | {t_start:.2f}s→{t_end:.2f}s ({eff_dur:.1f}s)")

    httpd, port = _start_static_server(STUDIO_DIR)
    url = f"http://127.0.0.1:{port}/index.html?render=1&story={story_rel}&timeline={timeline_rel}"
    err_log = os.path.join(os.path.dirname(voice_wav), "ffmpeg_export_stderr.log")
    total_frames = max(1, int(round(eff_dur * fps)))

    os.makedirs(os.path.dirname(os.path.abspath(out_mp4)) or ".", exist_ok=True)
    ffmpeg_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "image2pipe", "-vcodec", "mjpeg", "-r", str(fps), "-i", "-",
        "-i", final_audio,
        *vcodec_args,
        "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-shortest", "-movflags", "+faststart",
        out_mp4,
    ]

    err_f = open(err_log, "wb")
    proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=err_f)
    t0 = time.time()

    try:
        with sync_playwright() as p:
            browser = _launch_chromium(p)
            page = browser.new_page(viewport={"width": 720, "height": 1280}, device_scale_factor=1)
            page.goto(url, wait_until="networkidle", timeout=90000)
            page.wait_for_function("() => window.__STUDIO_READY__ === true", timeout=60000)
            # Pre-warm satellite & terrain tiles across all beats so zero frames render blurry!
            beat_mids = page.evaluate("() => (timelineBeats || []).map(b => (b.start + b.end) * 0.5)")
            for bt in (beat_mids or []):
                page.evaluate(f"window.seekTo({float(bt):.3f})")
                page.wait_for_timeout(450)
            page.evaluate(f"window.seekTo({t_start:.4f})")
            page.wait_for_timeout(900)

            assert proc.stdin is not None
            for fi in range(total_frames):
                t_sec = t_start + (fi / float(fps))
                page.evaluate(f"window.seekTo({t_sec:.4f})")
                jpg_bytes = page.screenshot(type="jpeg", quality=88)
                proc.stdin.write(jpg_bytes)
                if fi > 0 and fi % max(30, fps * 2) == 0:
                    el = time.time() - t0
                    pct = (fi / total_frames) * 100.0
                    eta = (total_frames - fi) / max(0.1, fi / max(0.1, el))
                    print(f"   🎬 {pct:5.1f}% ({fi}/{total_frames} frames, {fi/max(0.1,el):.1f} FPS, elapsed {el:.0f}s, ETA {eta:.0f}s)", flush=True)

            browser.close()
    finally:
        if proc.stdin:
            proc.stdin.close()
        ret = proc.wait()
        err_f.close()
        httpd.shutdown()
        if ret != 0:
            msg = open(err_log, "rb").read().decode("utf-8", errors="ignore")
            raise RuntimeError(f"FFmpeg failed ({ret}): {msg[-1200:]}")

    print(f"🎉 Video exported in {time.time() - t0:.1f}s -> {out_mp4}")


def export_mp4_fast_html(
    story_rel: str,
    timeline_rel: str,
    voice_wav: str,
    total_dur: float,
    out_mp4: str,
    fps: int = 24,
    enable_music: bool = True,
):
    """Fast 1x HTML Canvas MediaRecorder capture + FFmpeg GPU/CPU muxing (works in Colab & locally)."""
    from playwright.sync_api import sync_playwright

    render_dir = os.path.dirname(voice_wav)
    final_audio = voice_wav
    bgm = _find_bgm() if enable_music else None
    if bgm:
        mixed = os.path.join(render_dir, "final_audio_mixed.wav")
        fade_out = max(0.0, total_dur - 2.4)
        flt = f"[1:a]volume=0.12,afade=t=in:st=0:d=1.2,afade=t=out:st={fade_out:.2f}:d=2.2[b];[0:a][b]amix=inputs=2:duration=first[a]"
        r = subprocess.run(
            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", voice_wav, "-stream_loop", "-1", "-i", bgm, "-filter_complex", flt, "-map", "[a]", "-ar", "48000", "-ac", "2", mixed]
        )
        if r.returncode == 0 and os.path.exists(mixed):
            final_audio = mixed

    use_nvenc = _has_nvenc()
    vcodec_args = (
        ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "23"]
        if use_nvenc
        else ["-c:v", "libx264", "-preset", "veryfast", "-crf", "22"]
    )
    print(f"🚀 Fast HTML MediaRecorder + FFmpeg ({'NVIDIA h264_nvenc' if use_nvenc else 'CPU libx264'}) | {fps}fps | {total_dur:.1f}s", flush=True)

    holder: Dict[str, Any] = {}
    httpd, port = _start_static_server(STUDIO_DIR, capture_dir=render_dir, capture_holder=holder)
    url = f"http://127.0.0.1:{port}/studio.html?render=1&story={story_rel}&timeline={timeline_rel}"
    t0 = time.time()

    try:
        with sync_playwright() as p:
            browser = _launch_chromium(p)
            page = browser.new_page(viewport={"width": 720, "height": 1280}, device_scale_factor=1)
            page.on("console", lambda msg: print("  ", msg.text, flush=True) if "[FAST_REC]" in msg.text else None)
            page.goto(url, wait_until="domcontentloaded", timeout=90000)
            page.wait_for_function("() => window.__STUDIO_READY__ === true", timeout=90000)
            # Warm initial satellite & terrain tiles briefly
            page.wait_for_timeout(1500)
            # Run real-time HTML canvas MediaRecorder & upload blob to local server
            timeout_ms = int(max(120, total_dur * 3.5) * 1000)
            page.set_default_timeout(timeout_ms)
            res = page.evaluate(f"window.recordFastBlob('/api/nepal-map-studio/upload-capture', {int(fps)})")
            print(f"✅ Captured HTML stream: {res}", flush=True)
            browser.close()
    finally:
        httpd.shutdown()

    cap_path = holder.get("path")
    if not cap_path or not os.path.exists(cap_path):
        raise RuntimeError("HTML MediaRecorder capture did not produce a video file.")

    os.makedirs(os.path.dirname(os.path.abspath(out_mp4)) or ".", exist_ok=True)
    ffmpeg_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", cap_path,
        "-i", final_audio,
        "-map", "0:v:0", "-map", "1:a:0",
        *vcodec_args,
        "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-shortest", "-movflags", "+faststart",
        out_mp4,
    ]
    r = subprocess.run(ffmpeg_cmd, capture_output=True, text=True)
    try:
        os.unlink(cap_path)
    except Exception:
        pass
    if r.returncode != 0:
        raise RuntimeError(f"FFmpeg mux failed ({r.returncode}): {(r.stderr or '')[-1200:]}")
    print(f"🎉 Video exported in {time.time() - t0:.1f}s -> {out_mp4}", flush=True)


def main():
    ap = argparse.ArgumentParser(description="Nepal 2.5D Map Video Studio Exporter")
    ap.add_argument("--story", default="stories/geographical_nicknames.json")
    ap.add_argument("--out", default="")
    ap.add_argument("--fps", type=int, default=24)
    ap.add_argument("--regen-tts", action="store_true")
    ap.add_argument("--tts-only", action="store_true", help="Generate 1-shot TTS + word-synced timeline.json only (no MP4 export)")
    ap.add_argument("--frame-by-frame", action="store_true", help="Use legacy frame-by-frame screenshot mode instead of fast HTML MediaRecorder")
    ap.add_argument("--no-music", action="store_true")
    ap.add_argument("--preview", action="store_true", help="Start live 60fps browser preview instead of exporting MP4")
    args = ap.parse_args()

    story_path = os.path.join(STUDIO_DIR, args.story) if not os.path.isabs(args.story) else args.story
    with open(story_path, "r", encoding="utf-8") as f:
        story = json.load(f)

    render_dir = os.path.join(STUDIO_DIR, "renders", story["id"])
    voice_wav, timeline_json, tl_obj = synthesize_story_audio_and_timeline(story, render_dir, regen_tts=args.regen_tts)

    story_rel = os.path.relpath(story_path, STUDIO_DIR).replace("\\", "/")
    timeline_rel = os.path.relpath(timeline_json, STUDIO_DIR).replace("\\", "/")

    if args.tts_only:
        print(json.dumps({
            "ok": True,
            "story_id": story["id"],
            "timeline_rel": timeline_rel,
            "audio_rel": tl_obj.get("audio_url", ""),
            "total_duration": tl_obj.get("total_duration", 0),
            "beat_count": len(tl_obj.get("beats") or []),
        }, ensure_ascii=False))
        return

    if args.preview:
        httpd, port = _start_static_server(STUDIO_DIR, port=8765)
        preview_url = f"http://127.0.0.1:{port}/studio.html?story={story_rel}&timeline={timeline_rel}"
        print(f"\n🌐 Live 2.5D Nepal Studio ready! Open in browser:\n   {preview_url}\nPress Ctrl+C to stop.")
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            httpd.shutdown()
        return

    out_mp4 = args.out or os.path.join(render_dir, f"{story['id']}.mp4")
    if args.frame_by_frame:
        export_mp4_gpu(
            story_rel=story_rel,
            timeline_rel=timeline_rel,
            voice_wav=voice_wav,
            total_dur=float(tl_obj["total_duration"]),
            out_mp4=out_mp4,
            fps=args.fps,
            enable_music=not args.no_music,
            trim_start=float(story.get("trim_start") or 0.0),
            trim_end=float(story.get("trim_end") or 0.0),
        )
    else:
        export_mp4_fast_html(
            story_rel=story_rel,
            timeline_rel=timeline_rel,
            voice_wav=voice_wav,
            total_dur=float(tl_obj["total_duration"]),
            out_mp4=out_mp4,
            fps=args.fps,
            enable_music=not args.no_music,
        )


if __name__ == "__main__":
    main()
