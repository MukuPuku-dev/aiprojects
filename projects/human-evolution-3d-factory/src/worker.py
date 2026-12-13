"""Standalone Headless GPU WebGL -> NVENC Worker Process.

Runs outside Jupyter's event loop as an isolated OS subprocess (proven pattern
from The Solar System 4K Colab L4 pipeline). Captures frames directly from the
WebGL+HUD composite canvas via toDataURL('image/jpeg') (zero page.screenshot()
hangs) and pipes MJPEG straight into FFmpeg h264_nvenc.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import os
import subprocess
import time
from pathlib import Path

from playwright.async_api import async_playwright


if os.path.exists("/usr/share/glvnd/egl_vendor.d/10_nvidia.json"):
    os.environ["__EGL_VENDOR_LIBRARY_FILENAMES"] = "/usr/share/glvnd/egl_vendor.d/10_nvidia.json"


async def run_worker(args: argparse.Namespace) -> None:
    episode = json.loads(Path(args.episode_json).read_text(encoding="utf-8"))
    if args.software:
        chrome_args = [
            "--headless=new",
            "--use-gl=angle",
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
            "--enable-webgl",
            "--ignore-gpu-blocklist",
            "--no-sandbox",
            "--disable-dev-shm-usage",
        ]
    else:
        chrome_args = [
            "--headless=new",
            "--use-gl=angle",
            "--use-angle=gl-egl",
            "--ozone-platform=headless",
            "--enable-webgl",
            "--ignore-gpu-blocklist",
            "--no-sandbox",
            "--disable-dev-shm-usage",
        ]

    ff_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "image2pipe", "-vcodec", "mjpeg",
        "-framerate", str(args.fps),
        "-i", "pipe:0",
    ]
    if args.nvenc:
        ff_cmd += [
            "-c:v", "h264_nvenc",
            "-preset", "p4",
            "-rc", "vbr",
            "-cq", "19",
            "-b:v", "0",
        ]
    else:
        ff_cmd += [
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-crf", "18",
        ]
    ff_cmd += [
        "-pix_fmt", "yuv420p",
        "-color_primaries", "bt709",
        "-color_trc", "bt709",
        "-colorspace", "bt709",
        "-an",
        args.out_mp4,
    ]

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=chrome_args)
        page = await browser.new_page(viewport={"width": 640, "height": 360})

        errors = []
        page.on("pageerror", lambda e: errors.append(f"PAGEERROR: {e}"))
        page.on("console", lambda m: errors.append(f"CONSOLE {m.type}: {m.text}") if m.type == "error" else None)

        await page.goto(f"http://127.0.0.1:{args.port}/engine_template.html", wait_until="domcontentloaded", timeout=30000)
        await page.wait_for_function("window.__ready === true", timeout=30000)

        init_res = await page.evaluate(
            "([cfg, w, h, dur]) => window.initEpisode(cfg, w, h, dur)",
            [episode, args.width, args.height, float(args.duration_per_era)],
        )
        if not init_res or not init_res.get("ok"):
            raise RuntimeError(f"initEpisode failed on worker {args.wid}: {init_res} | {errors}")

        gl_name = str(init_res.get("webglRenderer") or "unknown").replace("\n", " ")
        print(f"GL|{args.wid}|{gl_name}", flush=True)

        ff = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
        assert ff.stdin is not None
        t0 = time.time()
        done = 0
        total_slice = args.frame_end - args.frame_start

        try:
            for f_idx in range(args.frame_start, args.frame_end):
                b64 = await page.evaluate(
                    "([i, fps, q]) => window.renderFrame(i, fps, q)",
                    [f_idx, args.fps, float(args.q)],
                )
                ff.stdin.write(base64.b64decode(b64))
                done += 1
                if done % 10 == 0 or done == total_slice:
                    print(f"PROG|{args.wid}|{done}", flush=True)
            ff.stdin.close()
            err_txt = ff.stderr.read().decode("utf-8", errors="replace") if ff.stderr else ""
            if ff.wait() != 0:
                raise RuntimeError(f"FFmpeg failed on worker {args.wid}: {err_txt}")
        except Exception:
            if ff.poll() is None:
                try:
                    ff.stdin.close()
                    ff.kill()
                except Exception:
                    pass
            raise
        finally:
            await browser.close()

        elapsed = max(0.1, time.time() - t0)
        print(f"DONE|{args.wid}|{done}|{elapsed:.2f}", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--episode_json", required=True)
    ap.add_argument("--port", type=int, required=True)
    ap.add_argument("--out_mp4", required=True)
    ap.add_argument("--frame_start", type=int, required=True)
    ap.add_argument("--frame_end", type=int, required=True)
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--width", type=int, default=720)
    ap.add_argument("--height", type=int, default=1280)
    ap.add_argument("--duration_per_era", type=float, default=10.0)
    ap.add_argument("--q", type=float, default=0.92)
    ap.add_argument("--wid", type=int, default=0)
    ap.add_argument("--nvenc", action="store_true")
    ap.add_argument("--software", action="store_true")
    asyncio.run(run_worker(ap.parse_args()))


if __name__ == "__main__":
    main()
