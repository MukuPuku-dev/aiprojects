"""Colab Pro L4/T4 True 4K (3840x2160, 30fps, BT.709, h264_nvenc) Multi-Animation Pipeline
for '2026: The Year AI Changed Everything (And What Happens Next) — 4K Documentary'.
"""
import asyncio
import functools
import glob
import http.server
import json
import os
import shutil
import subprocess
import threading
import time
import urllib.request
import wave
import numpy as np

WORK = "/content/ai2026"
DATA_DIR = os.path.join(WORK, "data")
LIB_DIR = os.path.join(WORK, "lib")
FONT_DIR = os.path.join(WORK, "fonts")
OUT_DIR = os.path.join(WORK, "out")
CREDS_DIR = os.path.join(WORK, "creds")
for d in (WORK, DATA_DIR, LIB_DIR, FONT_DIR, OUT_DIR, CREDS_DIR):
    os.makedirs(d, exist_ok=True)


def unlock_nvidia_egl():
    hits = sorted(glob.glob("/usr/**/libEGL_nvidia.so*", recursive=True))
    if not hits:
        raise RuntimeError("libEGL_nvidia.so* not found on Colab!")
    icd_dir = "/usr/share/glvnd/egl_vendor.d"
    os.makedirs(icd_dir, exist_ok=True)
    icd_path = os.path.join(icd_dir, "10_nvidia.json")
    with open(icd_path, "w", encoding="utf-8") as f:
        json.dump({"file_format_version": "1.0.0", "ICD": {"library_path": hits[0]}}, f)
    os.environ["__EGL_VENDOR_LIBRARY_FILENAMES"] = icd_path
    print(f"⚡ Unlocked NVIDIA EGL ICD -> {hits[0]}", flush=True)


def download_if_missing(url, dst):
    if os.path.exists(dst) and os.path.getsize(dst) > 1000:
        return
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=25) as r, open(dst, "wb") as f:
        shutil.copyfileobj(r, f)


def prepare_assets():
    print("📦 Caching Three.js r165 & Inter / JetBrains Mono fonts locally...", flush=True)
    download_if_missing("https://unpkg.com/three@0.165.0/build/three.module.js", os.path.join(LIB_DIR, "three.module.js"))
    download_if_missing("https://github.com/google/fonts/raw/main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf", os.path.join(FONT_DIR, "Inter.ttf"))
    download_if_missing("https://github.com/google/fonts/raw/main/ofl/jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf", os.path.join(FONT_DIR, "JetBrainsMono.ttf"))


def build_cinematic_audio(narration_mp3, timeline, out_m4a):
    print("🎵 Synthesizing 8-Act futuristic synth-orchestral score + sidechain ducking...", flush=True)
    dur = float(timeline["duration"])
    sr = 48000
    n = int(dur * sr)
    t = np.linspace(0.0, dur, n, endpoint=False, dtype=np.float32)

    act_freqs = [65.41, 73.42, 82.41, 87.31, 98.00, 73.42, 61.74, 65.41]
    acts = timeline.get("acts") or []
    score_l = np.zeros(n, dtype=np.float32)
    score_r = np.zeros(n, dtype=np.float32)

    for i, a in enumerate(acts):
        s0 = max(0, int(float(a["start"]) * sr))
        s1 = min(n, int(float(a["end"]) * sr))
        if s1 <= s0:
            continue
        f0 = act_freqs[i % len(act_freqs)]
        tt = t[s0:s1] - float(a["start"])
        env = np.minimum(1.0, tt / 2.2) * np.minimum(1.0, np.maximum(0.0, (float(a["end"]) - float(a["start"]) - tt) / 2.0))
        pulse = 0.78 + 0.22 * np.sin(2.0 * np.pi * 1.5 * tt)
        pad = (
            0.38 * np.sin(2.0 * np.pi * f0 * tt)
            + 0.22 * np.sin(2.0 * np.pi * (f0 * 1.5) * tt + 0.4)
            + 0.14 * np.sin(2.0 * np.pi * (f0 * 2.0) * tt) * pulse
            + 0.08 * np.sin(2.0 * np.pi * (f0 * 3.0) * tt + 0.9) * pulse
        )
        sh_l = 0.05 * np.sin(2.0 * np.pi * (f0 * 4.0) * tt) * (0.5 + 0.5 * np.sin(2.0 * np.pi * 0.18 * tt))
        sh_r = 0.05 * np.sin(2.0 * np.pi * (f0 * 4.01) * tt + 1.2) * (0.5 + 0.5 * np.cos(2.0 * np.pi * 0.18 * tt))
        score_l[s0:s1] += (pad + sh_l) * env * 0.24
        score_r[s0:s1] += (pad + sh_r) * env * 0.24

    boom_n = min(n, int(2.2 * sr))
    tb = t[:boom_n]
    boom = 0.42 * np.sin(2.0 * np.pi * (60.0 - 24.0 * tb / 2.2) * tb) * np.exp(-tb * 1.9)
    score_l[:boom_n] += boom
    score_r[:boom_n] += boom

    stereo = np.stack([np.clip(score_l, -0.95, 0.95), np.clip(score_r, -0.95, 0.95)], axis=1)
    pcm16 = (stereo * 32767.0).astype(np.int16)
    score_wav = os.path.join(WORK, "score.wav")
    with wave.open(score_wav, "wb") as wf:
        wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(sr)
        wf.writeframes(pcm16.tobytes())

    flt = (
        "[0:a]asplit=2[vo][vsc];"
        "[1:a][vsc]sidechaincompress=threshold=0.025:ratio=6:attack=25:release=350[duck];"
        "[vo][duck]amix=inputs=2:duration=first:normalize=0,"
        "loudnorm=I=-14:TP=-1.5:LRA=11[out]"
    )
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", narration_mp3, "-i", score_wav,
            "-filter_complex", flt, "-map", "[out]",
            "-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-ac", "2",
            out_m4a,
        ],
        check=True,
    )
    print(f"✅ Mastered 48kHz 320k audio ready: {out_m4a}", flush=True)


async def render_stills_and_thumbnails(port, timeline):
    from playwright.async_api import async_playwright
    from PIL import Image, ImageDraw, ImageFont

    print("🖼️ Rendering 8-act contact sheet & crisp high-CTR 1080p thumbnails...", flush=True)
    async with async_playwright() as p:
        b = await p.chromium.launch(
            headless=True,
            args=["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--ignore-gpu-blocklist", "--enable-webgl", "--use-gl=angle", "--use-angle=gl-egl", "--ozone-platform=headless"],
        )
        pg = await b.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
        await pg.goto(f"http://127.0.0.1:{port}/ai_2026_4k_stage.html", wait_until="load", timeout=60000)
        await pg.wait_for_function("() => window.__STAGE_READY__ === true", timeout=30000)

        gl_name = await pg.evaluate("""() => {
            const c = document.createElement('canvas');
            const gl = c.getContext('webgl2') || c.getContext('webgl');
            const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
            return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
        }""")
        print(f"🔥 ACTIVE COLAB 4K WEBGL GPU -> {gl_name}", flush=True)

        acts = timeline.get("acts") or []
        imgs = []
        for idx, a in enumerate(acts[:8]):
            st = float(a["start"]) + 12.0
            await pg.evaluate(f"window.renderAt({st:.2f})")
            raw = await pg.screenshot(type="jpeg", quality=90)
            p_still = os.path.join(OUT_DIR, f"still_{idx}.jpg")
            with open(p_still, "wb") as f: f.write(raw)
            imgs.append(Image.open(p_still).resize((480, 270)))
        sheet = Image.new("RGB", (1920, 540))
        for i, im in enumerate(imgs):
            sheet.paste(im, ((i % 4) * 480, (i // 4) * 270))
        sheet.save(os.path.join(OUT_DIR, "contact_sheet_8.jpg"), quality=92)

        await pg.evaluate("window.__noCaptions = true")
        font_p = os.path.join(FONT_DIR, "Inter.ttf")
        f_big = ImageFont.truetype(font_p, 128)
        f_sub = ImageFont.truetype(font_p, 58)
        await pg.evaluate("window.renderAt(14.0)")
        raw = await pg.screenshot(type="jpeg", quality=95)
        tp = os.path.join(OUT_DIR, "thumbnail_1_ai_2026.jpg")
        with open(tp, "wb") as f: f.write(raw)
        im = Image.open(tp).convert("RGB")
        dr = ImageDraw.Draw(im)
        dr.text((78, 76), "AI IN 2026", font=f_big, fill=(0, 0, 0))
        dr.text((72, 70), "AI IN 2026", font=f_big, fill=(255, 255, 255))
        dr.text((78, 224), "THE YEAR EVERYTHING CHANGED", font=f_sub, fill=(0, 0, 0))
        dr.text((74, 220), "THE YEAR EVERYTHING CHANGED", font=f_sub, fill=(245, 184, 46))
        im.save(tp, quality=95)
        await b.close()
    print("✅ Contact sheet & thumbnail ready!", flush=True)


async def render_4k_chunk(port, worker_id, f0, f1, fps, chunk_mp4):
    from playwright.async_api import async_playwright

    n_frames = f1 - f0
    ffmpeg_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "image2pipe", "-vcodec", "mjpeg", "-r", str(fps), "-i", "-",
        "-c:v", "h264_nvenc", "-preset", "p4", "-cq", "24",
        "-vf", "scale=in_range=full:out_range=tv:out_color_matrix=bt709",
        "-pix_fmt", "yuv420p",
        "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
        chunk_mp4,
    ]
    proc = subprocess.Popen(ffmpeg_cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    t0 = time.time()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(
                headless=True,
                args=["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--ignore-gpu-blocklist", "--enable-webgl", "--use-gl=angle", "--use-angle=gl-egl", "--ozone-platform=headless"],
            )
            pg = await b.new_page(viewport={"width": 3840, "height": 2160}, device_scale_factor=1)
            await pg.goto(f"http://127.0.0.1:{port}/ai_2026_4k_stage.html", wait_until="load", timeout=60000)
            await pg.wait_for_function("() => window.__STAGE_READY__ === true", timeout=30000)

            for i, fi in enumerate(range(f0, f1)):
                t_sec = fi / float(fps)
                await pg.evaluate(f"window.renderAt({t_sec:.4f})")
                jpg = await pg.screenshot(type="jpeg", quality=88)
                proc.stdin.write(jpg)
                if i > 0 and i % 400 == 0:
                    el = time.time() - t0
                    print(f"  [4K-W{worker_id}] {i}/{n_frames} ({i/max(0.1,el):.1f} FPS, elapsed {el:.0f}s)", flush=True)
            await b.close()
    finally:
        if proc.stdin: proc.stdin.close()
        _, err = proc.communicate()
        if proc.returncode != 0:
            raise RuntimeError(f"4K chunk {worker_id} ffmpeg error: {err.decode('utf-8','ignore')[-600:]}")
    print(f"  ✅ [4K-W{worker_id}] DONE {n_frames} 4K frames in {time.time()-t0:.1f}s ({n_frames/max(0.1,time.time()-t0):.1f} FPS)", flush=True)
    return chunk_mp4


async def main():
    t_all = time.time()
    unlock_nvidia_egl()
    prepare_assets()

    timeline = json.load(open(os.path.join(DATA_DIR, "ai-2026-word-timestamps.json"), encoding="utf-8"))
    dur = float(timeline["duration"])
    narration_mp3 = os.path.join(DATA_DIR, "ai-2026-narration.mp3")
    master_m4a = os.path.join(WORK, "master_audio.m4a")
    build_cinematic_audio(narration_mp3, timeline, master_m4a)

    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=WORK)
    h.log_message = lambda *a, **k: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), h)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    await render_stills_and_thumbnails(port, timeline)

    gpu_name = subprocess.run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"], capture_output=True, text=True).stdout.strip()
    workers = 4 if ("L4" in gpu_name or "A100" in gpu_name) else 3
    fps = 30
    total_frames = int(round(dur * fps))
    print(f"🚀 TRUE 4K (3840x2160) RENDER | GPU={gpu_name} | {workers} parallel GPU workers | {fps}fps | {total_frames} frames ({dur/60:.2f} min)", flush=True)

    chunk_size = (total_frames + workers - 1) // workers
    tasks, chunk_paths = [], []
    for w in range(workers):
        f0 = w * chunk_size
        f1 = min(total_frames, f0 + chunk_size)
        if f0 < f1:
            cp = os.path.join(WORK, f"chunk4k_{w}.mp4")
            chunk_paths.append(cp)
            tasks.append(render_4k_chunk(port, w, f0, f1, fps, cp))

    await asyncio.gather(*tasks)
    srv.shutdown()

    concat_txt = os.path.join(WORK, "concat4k.txt")
    with open(concat_txt, "w", encoding="utf-8") as f:
        for cp in chunk_paths: f.write(f"file '{cp}'\n")

    master_4k = os.path.join(OUT_DIR, "ai_2026_future_4K_master.mp4")
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concat_txt, "-i", master_m4a, "-c:v", "copy", "-c:a", "copy", "-shortest", "-movflags", "+faststart", master_4k],
        check=True,
    )
    print(f"🎉 TRUE 4K AI 2026 MASTER READY in {(time.time()-t_all)/60:.1f} min -> {master_4k} ({os.path.getsize(master_4k)/(1024*1024):.1f} MB)", flush=True)


await main()
