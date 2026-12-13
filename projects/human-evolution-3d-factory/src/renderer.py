"""GPU-Accelerated Parallel Subprocess Renderer for Human Evolution 3D Videos.

Launches N isolated `worker.py` OS processes (zero Jupyter asyncio deadlocks),
each driving NVIDIA L4 GPU WebGL (EGL) -> fast canvas JPEG capture -> FFmpeg
h264_nvenc, then stream-copy concatenating segments + 48kHz stereo WAV audio.
"""

from __future__ import annotations

import functools
import glob
import http.server
import json
import queue
import socketserver
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from audio_gen import synthesize_episode_audio
from episodes import get_episode


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return


class _ThreadingServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def start_local_server(directory: str | Path) -> Tuple[_ThreadingServer, int]:
    """Bind an ephemeral free port (port=0) so re-runs never collide."""
    handler = functools.partial(_QuietHandler, directory=str(directory))
    srv = _ThreadingServer(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    return srv, port


def query_gpu_stats() -> str:
    """Return compact live GPU utilization & VRAM string (or empty on CPU)."""
    try:
        out = subprocess.check_output(
            [
                "nvidia-smi",
                "--query-gpu=name,utilization.gpu,memory.used,memory.total",
                "--format=csv,noheader,nounits",
            ],
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=2,
        ).strip()
        if not out:
            return ""
        parts = [p.strip() for p in out.splitlines()[0].split(",")]
        if len(parts) >= 4:
            name, util, used, total = parts[0], parts[1], float(parts[2]) / 1024.0, float(parts[3]) / 1024.0
            return f"{name} · Util {util}% · VRAM {used:.1f}/{total:.1f} GB"
    except Exception:
        pass
    return ""


_CACHED_NVENC: Optional[bool] = None
_CACHED_GL_ARGS: Optional[Tuple[List[str], str, bool]] = None


def detect_nvenc() -> bool:
    """Verify whether FFmpeg h264_nvenc hardware encoder works on this GPU (cached)."""
    global _CACHED_NVENC
    if _CACHED_NVENC is not None:
        return _CACHED_NVENC
    try:
        res = subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "color=c=black:s=64x64:d=0.1",
                "-c:v", "h264_nvenc", "-f", "null", "-",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=8,
        )
        _CACHED_NVENC = res.returncode == 0
    except Exception:
        _CACHED_NVENC = False
    return _CACHED_NVENC


def detect_chromium_webgl_args() -> Tuple[List[str], str, bool]:
    """Auto-detect NVIDIA EGL on Colab GPU runtimes, falling back safely to SwiftShader (cached)."""
    global _CACHED_GL_ARGS
    if _CACHED_GL_ARGS is not None:
        return _CACHED_GL_ARGS
    fast_paths = [
        "/usr/share/glvnd/egl_vendor.d/10_nvidia.json",
        "/usr/lib64-nvidia/libEGL_nvidia.so.0",
        "/usr/lib/x86_64-linux-gnu/libEGL_nvidia.so.0",
    ]
    has_nvidia_egl = any(Path(p).exists() for p in fast_paths) or bool(
        glob.glob("/usr/lib*/**/libEGL_nvidia.so*", recursive=True)
    )
    has_gpu = bool(query_gpu_stats())

    if has_gpu and has_nvidia_egl:
        _CACHED_GL_ARGS = (
            ["--headless=new", "--use-gl=angle", "--use-angle=gl-egl", "--ozone-platform=headless"],
            "NVIDIA GPU EGL",
            True,
        )
    else:
        _CACHED_GL_ARGS = (
            ["--headless=new", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
            "ANGLE SwiftShader (CPU)",
            False,
        )
    return _CACHED_GL_ARGS


def resolve_resolution(aspect_ratio: str, quality_preset: str) -> Tuple[int, int, int]:
    """Return (width, height, fps) for the chosen aspect ratio & quality preset."""
    is_shorts = "9:16" in aspect_ratio
    is_prod = "Production" in quality_preset or "60" in quality_preset
    if is_shorts:
        return (1080, 1920, 60) if is_prod else (720, 1280, 30)
    return (1920, 1080, 60) if is_prod else (1280, 720, 30)


def format_eta(seconds: float) -> str:
    if seconds <= 0 or seconds > 86400:
        return "--"
    s = int(round(seconds))
    m, sec = divmod(s, 60)
    h, m = divmod(m, 60)
    if h > 0:
        return f"{h}h {m:02d}m {sec:02d}s"
    if m > 0:
        return f"{m}m {sec:02d}s"
    return f"{sec}s"


ProgressCallback = Optional[Callable[[Dict[str, Any]], None]]


def render_episode(
    episode_id: int,
    work_dir: str | Path = "/content/human_evolution",
    output_dir: str | Path = "/content/drive/MyDrive/HumanEvolutionVideos",
    aspect_ratio: str = "9:16 Shorts (1080x1920)",
    quality_preset: str = "Production (60fps, Full HD)",
    duration_per_era: float = 10.0,
    workers: Optional[int] = None,
    on_progress: ProgressCallback = None,
) -> Path:
    """Render a full episode MP4 using parallel worker.py GPU subprocesses + NVENC."""
    episode = get_episode(episode_id)
    work_path = Path(work_dir)
    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    width, height, fps = resolve_resolution(aspect_ratio, quality_preset)
    num_eras = len(episode["eras"])
    total_frames = int(round(num_eras * duration_per_era * fps))
    tag = "9x16" if height > width else "16x9"
    base_name = f"{episode['slug']}_{tag}_{fps}fps"
    wav_path = work_path / f"{base_name}.wav"
    mp4_path = out_dir / f"{base_name}.mp4"
    seg_dir = work_path / f"_segs_{base_name}"
    seg_dir.mkdir(parents=True, exist_ok=True)

    ep_json_path = seg_dir / "episode.json"
    ep_json_path.write_text(json.dumps(episode), encoding="utf-8")

    _, gl_mode, is_gpu = detect_chromium_webgl_args()
    use_nvenc = is_gpu and detect_nvenc()
    encoder_label = "h264_nvenc (L4 GPU)" if use_nvenc else "libx264 (CPU)"
    num_workers = workers if workers is not None else (4 if is_gpu else 2)
    num_workers = max(1, min(num_workers, 6, total_frames))

    state: Dict[str, Any] = {
        "stage": "Starting",
        "current": 0,
        "total": total_frames,
        "fps": 0.0,
        "eta_sec": 0.0,
        "elapsed_sec": 0.0,
        "webgl_renderer": gl_mode,
        "encoder": encoder_label,
        "workers": num_workers,
        "gpu_stats": query_gpu_stats(),
        "message": "",
    }
    lock = threading.Lock()

    def emit(stage: str, msg: str, cur: Optional[int] = None, fps_val: Optional[float] = None, eta_val: Optional[float] = None) -> None:
        with lock:
            state["stage"] = stage
            state["message"] = msg
            if cur is not None:
                state["current"] = cur
            if fps_val is not None:
                state["fps"] = fps_val
            if eta_val is not None:
                state["eta_sec"] = eta_val
            snap = dict(state)
        if on_progress:
            on_progress(snap)
        else:
            print(f"[{stage}] {snap['current']}/{total_frames} | {msg}", flush=True)

    # Step 1: Procedural Audio Synthesis
    emit("Synthesizing Audio", f"Generating 48kHz stereo track ({num_eras * duration_per_era:.0f}s)...", cur=0)
    synthesize_episode_audio(episode, duration_per_era=float(duration_per_era), output_wav_path=wav_path)

    # Step 2: Start local HTTP server on dynamic free port
    srv, port = start_local_server(work_path)

    chunk_size = (total_frames + num_workers - 1) // num_workers
    slices: List[Tuple[int, int, int, Path]] = []
    for w_idx in range(num_workers):
        f_start = w_idx * chunk_size
        f_end = min(total_frames, f_start + chunk_size)
        if f_start < f_end:
            slices.append((w_idx, f_start, f_end, seg_dir / f"seg_{w_idx:02d}.mp4"))

    emit(
        "Launching GPU",
        f"Spawning {len(slices)} parallel GPU Chromium processes ({gl_mode} + {encoder_label})...",
        cur=0,
    )

    worker_done: Dict[int, int] = {w_idx: 0 for w_idx, _, _, _ in slices}
    worker_logs: List[str] = []
    t_render_start = time.time()
    last_emit = 0.0
    last_gpu_poll = 0.0
    event_q: "queue.Queue[Tuple[int, str]]" = queue.Queue()

    def pump_worker(proc: subprocess.Popen[str], wid: int) -> None:
        assert proc.stdout is not None
        for raw_line in iter(proc.stdout.readline, ""):
            line = raw_line.strip()
            if line:
                event_q.put((wid, line))

    procs: List[Tuple[int, subprocess.Popen[str]]] = []
    threads: List[threading.Thread] = []
    try:
        worker_script = str(work_path / "worker.py")
        for w_idx, f_start, f_end, seg_path in slices:
            cmd = [
                sys.executable,
                worker_script,
                "--episode_json", str(ep_json_path),
                "--port", str(port),
                "--out_mp4", str(seg_path),
                "--frame_start", str(f_start),
                "--frame_end", str(f_end),
                "--fps", str(fps),
                "--width", str(width),
                "--height", str(height),
                "--duration_per_era", str(float(duration_per_era)),
                "--q", "0.92",
                "--wid", str(w_idx),
            ]
            if use_nvenc:
                cmd.append("--nvenc")
            if not is_gpu:
                cmd.append("--software")

            p = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
            )
            t = threading.Thread(target=pump_worker, args=(p, w_idx), daemon=True)
            t.start()
            procs.append((w_idx, p))
            threads.append(t)

        # Drain worker events strictly on the MAIN thread so Colab ipywidgets update live!
        while any(p.poll() is None for _, p in procs) or not event_q.empty():
            try:
                wid, line = event_q.get(timeout=0.15)
            except queue.Empty:
                continue

            if line.startswith("GL|"):
                parts = line.split("|", 2)
                if len(parts) == 3:
                    state["webgl_renderer"] = parts[2]
                    emit("Rendering GPU", f"WebGL active: {parts[2]}", cur=sum(worker_done.values()))
            elif line.startswith("PROG|"):
                parts = line.split("|")
                if len(parts) >= 3:
                    worker_done[wid] = int(parts[2])
                    now = time.time()
                    total_done = sum(worker_done.values())
                    if now - last_emit >= 0.35 or total_done >= total_frames:
                        last_emit = now
                        elapsed = max(1e-3, now - t_render_start)
                        cur_fps = total_done / elapsed
                        eta_s = (total_frames - total_done) / max(1e-3, cur_fps)
                        if now - last_gpu_poll >= 2.0:
                            last_gpu_poll = now
                            state["gpu_stats"] = query_gpu_stats()
                        emit(
                            "Rendering GPU",
                            f"Frame {total_done}/{total_frames} · {cur_fps:.1f} fps · ETA {format_eta(eta_s)}",
                            cur=total_done,
                            fps_val=cur_fps,
                            eta_val=eta_s,
                        )
            elif not line.startswith("DONE|"):
                worker_logs.append(f"[W{wid}] {line}")

        failed = []
        for w_idx, p in procs:
            rc = p.wait()
            if rc != 0:
                failed.append((w_idx, rc))
        for t in threads:
            t.join(timeout=5)

        if failed:
            tail = "\n".join(worker_logs[-12:])
            raise RuntimeError(f"Render worker(s) failed: {failed}\n{tail}")

        # Step 3: Stream-copy concat + AAC audio mux
        emit("Muxing MP4", "Combining GPU segments + 48kHz stereo audio (stream copy)...", cur=total_frames, eta_val=1.0)
        concat_file = seg_dir / "concat.txt"
        concat_file.write_text(
            "\n".join(f"file '{sp.resolve().as_posix()}'" for _, _, _, sp in slices) + "\n",
            encoding="utf-8",
        )
        mux_cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "concat", "-safe", "0", "-i", str(concat_file),
            "-i", str(wav_path),
            "-c:v", "copy",
            "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart",
            "-shortest",
            str(mp4_path),
        ]
        res = subprocess.run(mux_cmd, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"FFmpeg concat/mux failed: {res.stderr}")

        # Cleanup temp segments
        for _, _, _, sp in slices:
            sp.unlink(missing_ok=True)
        concat_file.unlink(missing_ok=True)
        ep_json_path.unlink(missing_ok=True)
        try:
            seg_dir.rmdir()
        except OSError:
            pass

        total_elapsed = time.time() - t_render_start
        size_mb = mp4_path.stat().st_size / (1024 * 1024)
        emit(
            "Saved to Drive",
            f"Done in {format_eta(total_elapsed)}! {mp4_path.name} ({size_mb:.2f} MB) -> {out_dir}",
            cur=total_frames,
            fps_val=total_frames / max(1e-3, total_elapsed),
            eta_val=0.0,
        )
        return mp4_path
    finally:
        for _, p in procs:
            if p.poll() is None:
                try:
                    p.kill()
                except Exception:
                    pass
        srv.shutdown()
        srv.server_close()
