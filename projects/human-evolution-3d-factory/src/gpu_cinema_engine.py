"""Photorealistic L4 GPU 2.5D Depth-Parallax Cinema Engine.

Zero Playwright / Zero Browser / 100% Pure PyTorch CUDA + Diffusers + Depth-Anything-V2 + NVENC:
1. Generates 6 ultra-photorealistic human-in-action stills per episode via RealVisXL V4.0 (FP16 on L4 GPU)
   and caches them in Google Drive so re-renders are instant & users can swap any image.
2. Computes crisp 3D depth maps via Depth-Anything-V2-Large-hf (FP16 on L4 GPU).
3. Warps frames in GPU batches via torch.nn.functional.grid_sample() for true 3D cinema parallax,
   cross-dissolve era morphs, vignette, and crisp alpha-composited game-style HUD.
4. Streams raw RGB frames via an async writer thread directly into FFmpeg h264_nvenc + 48kHz stereo WAV.
"""

from __future__ import annotations

import gc
import math
import queue
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image, ImageDraw, ImageFont

from audio_gen import synthesize_episode_audio
from episodes import NEGATIVE_PROMPT, STYLE_SUFFIX, get_episode

ProgressCallback = Optional[Callable[[Dict[str, Any]], None]]

_SDXL_PIPE = None
_DEPTH_PROCESSOR = None
_DEPTH_MODEL = None
_CACHED_NVENC: Optional[bool] = None


def query_gpu_stats() -> str:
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
        if out:
            parts = [p.strip() for p in out.splitlines()[0].split(",")]
            if len(parts) >= 4:
                name, util, used, total = parts[0], parts[1], float(parts[2]) / 1024.0, float(parts[3]) / 1024.0
                return f"{name} · Util {util}% · VRAM {used:.1f}/{total:.1f} GB"
    except Exception:
        pass
    return "CUDA GPU" if torch.cuda.is_available() else "CPU"


def detect_nvenc() -> bool:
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


def resolve_resolution(aspect_ratio: str, quality_preset: str) -> Tuple[int, int, int]:
    is_shorts = "9:16" in aspect_ratio
    is_prod = "Production" in quality_preset or "60" in quality_preset
    if is_shorts:
        return (1080, 1920, 60) if is_prod else (720, 1280, 30)
    return (1920, 1080, 60) if is_prod else (1280, 720, 30)


def _load_sdxl_pipeline():
    global _SDXL_PIPE
    if _SDXL_PIPE is not None:
        return _SDXL_PIPE
    from diffusers import DPMSolverMultistepScheduler, StableDiffusionXLPipeline

    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32
    model_id = "SG161222/RealVisXL_V4.0"
    try:
        pipe = StableDiffusionXLPipeline.from_pretrained(
            model_id,
            torch_dtype=dtype,
            variant="fp16" if device == "cuda" else None,
            use_safetensors=True,
        )
    except Exception:
        pipe = StableDiffusionXLPipeline.from_pretrained(
            "stabilityai/stable-diffusion-xl-base-1.0",
            torch_dtype=dtype,
            variant="fp16" if device == "cuda" else None,
            use_safetensors=True,
        )
    pipe.scheduler = DPMSolverMultistepScheduler.from_config(
        pipe.scheduler.config,
        use_karras_sigmas=True,
        algorithm_type="dpmsolver++",
    )
    pipe = pipe.to(device)
    if hasattr(pipe, "enable_vae_slicing"):
        pipe.enable_vae_slicing()
    pipe.set_progress_bar_config(disable=True)
    _SDXL_PIPE = pipe
    return _SDXL_PIPE


def _unload_sdxl_if_needed() -> None:
    global _SDXL_PIPE
    if _SDXL_PIPE is not None:
        del _SDXL_PIPE
        _SDXL_PIPE = None
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()


def _load_depth_model():
    global _DEPTH_PROCESSOR, _DEPTH_MODEL
    if _DEPTH_MODEL is not None:
        return _DEPTH_PROCESSOR, _DEPTH_MODEL
    from transformers import AutoImageProcessor, AutoModelForDepthEstimation

    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float16 if device == "cuda" else torch.float32
    model_id = "depth-anything/Depth-Anything-V2-Large-hf"
    try:
        proc = AutoImageProcessor.from_pretrained(model_id)
        model = AutoModelForDepthEstimation.from_pretrained(model_id, torch_dtype=dtype).to(device).eval()
    except Exception:
        fallback = "depth-anything/Depth-Anything-V2-Small-hf"
        proc = AutoImageProcessor.from_pretrained(fallback)
        model = AutoModelForDepthEstimation.from_pretrained(fallback, torch_dtype=dtype).to(device).eval()
    _DEPTH_PROCESSOR, _DEPTH_MODEL = proc, model
    return _DEPTH_PROCESSOR, _DEPTH_MODEL


def _find_font(size: int, mono: bool = False) -> ImageFont.FreeTypeFont:
    candidates = (
        [
            "/content/human_evolution/fonts/JetBrainsMono-Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf",
        ]
        if mono
        else [
            "/content/human_evolution/fonts/Inter-Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        ]
    )
    for path in candidates:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()


def _hex_to_rgb(hex_str: str) -> Tuple[int, int, int]:
    h = hex_str.lstrip("#")
    if len(h) == 6:
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
    return (56, 189, 248)


def _format_year(y: float) -> str:
    r = int(round(y))
    if r < 0:
        return f"{abs(r):,} BCE"
    return f"{r} CE"


def _format_metric(val: float, unit: str, decimals: int) -> str:
    if decimals > 0 and val < 100:
        return f"{val:.{decimals}f}{unit}"
    return f"{int(round(val)):,}{unit}"


def _smoothstep(x: float) -> float:
    t = max(0.0, min(1.0, x))
    return t * t * (3.0 - 2.0 * t)


def _render_hud_rgba(
    W: int,
    H: int,
    episode: Dict[str, Any],
    cur_era: Dict[str, Any],
    era_idx: int,
    era_p: float,
    fonts: Dict[str, ImageFont.FreeTypeFont],
) -> np.ndarray:
    """Render minimalist game-style HUD onto transparent RGBA array."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    is_portrait = H > W
    s = min(W, H) / 1080.0
    accent = _hex_to_rgb(episode.get("accent_color", "#38bdf8"))
    accent_rgba = (*accent, 255)

    pad_x = int(W * (0.045 if is_portrait else 0.032))
    pad_top = int(H * (0.048 if is_portrait else 0.04))
    pad_bot = int(H * (0.06 if is_portrait else 0.042))

    def glass_box(x0: int, y0: int, x1: int, y1: int, radius: int) -> None:
        draw.rounded_rectangle(
            (x0, y0, x1, y1),
            radius=radius,
            fill=(8, 12, 22, 188),
            outline=(255, 255, 255, 58),
            width=max(1, int(2 * s)),
        )

    year_val = cur_era["year_start"] + (cur_era["year_end"] - cur_era["year_start"]) * _smoothstep(era_p)
    metric_val = cur_era["metric_start"] + (cur_era["metric_end"] - cur_era["metric_start"]) * _smoothstep(era_p)
    bar_frac = cur_era["bar_start"] + (cur_era["bar_end"] - cur_era["bar_start"]) * _smoothstep(era_p)

    year_str = _format_year(year_val)
    metric_str = _format_metric(metric_val, episode.get("metric_unit", ""), int(episode.get("metric_decimals", 0)))
    ep_kicker = str(episode.get("short_title") or episode.get("title") or "EVOLUTION").upper()

    rad = int(18 * s)
    if is_portrait:
        card_h = int(116 * s)
        glass_box(pad_x, pad_top, W - pad_x, pad_top + card_h, rad)
        draw.text((pad_x + int(24 * s), pad_top + int(16 * s)), cur_era["era_name"], font=fonts["badge"], fill=accent_rgba)
        draw.text((pad_x + int(24 * s), pad_top + int(48 * s)), year_str, font=fonts["year"], fill=(255, 255, 255, 255))

        y2 = pad_top + card_h + int(14 * s)
        card2_h = int(100 * s)
        glass_box(pad_x, y2, W - pad_x, y2 + card2_h, rad)
        draw.text((pad_x + int(24 * s), y2 + int(14 * s)), ep_kicker, font=fonts["kicker"], fill=(226, 232, 240, 190))
        draw.text((pad_x + int(24 * s), y2 + int(44 * s)), cur_era["tech_name"], font=fonts["tech"], fill=(255, 255, 255, 255))
    else:
        card_h = int(114 * s)
        left_w = int(470 * s)
        glass_box(pad_x, pad_top, pad_x + left_w, pad_top + card_h, rad)
        draw.text((pad_x + int(24 * s), pad_top + int(16 * s)), cur_era["era_name"], font=fonts["badge"], fill=accent_rgba)
        draw.text((pad_x + int(24 * s), pad_top + int(46 * s)), year_str, font=fonts["year"], fill=(255, 255, 255, 255))

        right_w = int(510 * s)
        rx0 = W - pad_x - right_w
        glass_box(rx0, pad_top, W - pad_x, pad_top + card_h, rad)
        draw.text((W - pad_x - int(24 * s), pad_top + int(16 * s)), ep_kicker, font=fonts["kicker"], fill=(226, 232, 240, 190), anchor="ra")
        draw.text((W - pad_x - int(24 * s), pad_top + int(48 * s)), cur_era["tech_name"], font=fonts["tech"], fill=(255, 255, 255, 255), anchor="ra")

    # Bottom Efficiency / Output Bar + Era Pips
    bot_w = (W - pad_x * 2) if is_portrait else min(W - pad_x * 2, int(940 * s))
    bx0 = (W - bot_w) // 2
    bot_h = int(116 * s)
    by0 = H - pad_bot - bot_h

    num_eras = len(episode["eras"])
    pip_w = int(52 * s)
    pip_h = max(4, int(8 * s))
    pip_gap = int(10 * s)
    tot_pip_w = num_eras * pip_w + (num_eras - 1) * pip_gap
    px = (W - tot_pip_w) // 2
    py = by0 - int(22 * s)
    for i in range(num_eras):
        draw.rounded_rectangle((px, py, px + pip_w, py + pip_h), radius=pip_h // 2, fill=(255, 255, 255, 65))
        frac = 1.0 if i < era_idx else (era_p if i == era_idx else 0.0)
        if frac > 0.02:
            fw = max(pip_h, int(pip_w * frac))
            draw.rounded_rectangle((px, py, px + fw, py + pip_h), radius=pip_h // 2, fill=accent_rgba)
        px += pip_w + pip_gap

    glass_box(bx0, by0, bx0 + bot_w, by0 + bot_h, int(20 * s))
    draw.text((bx0 + int(26 * s), by0 + int(20 * s)), episode.get("metric_label", "EFFICIENCY"), font=fonts["label"], fill=(226, 232, 240, 230))
    draw.text((bx0 + bot_w - int(26 * s), by0 + int(14 * s)), metric_str, font=fonts["metric"], fill=accent_rgba, anchor="ra")

    trx0 = bx0 + int(26 * s)
    try0 = by0 + int(66 * s)
    trw = bot_w - int(52 * s)
    trh = max(10, int(24 * s))
    draw.rounded_rectangle((trx0, try0, trx0 + trw, try0 + trh), radius=trh // 2, fill=(255, 255, 255, 42))
    fill_w = max(trh, int(trw * max(0.03, min(1.0, bar_frac))))
    draw.rounded_rectangle((trx0, try0, trx0 + fill_w, try0 + trh), radius=trh // 2, fill=accent_rgba)

    return np.asarray(img, dtype=np.uint8)


def _compute_camera_params(motion: str, era_p: float) -> Tuple[float, float, float]:
    """Return (zoom, shift_x, shift_y) for smooth 2.5D cinema dolly parallax."""
    eased = _smoothstep(era_p)
    sway = math.sin(era_p * math.pi)
    if motion == "pan_right":
        return 1.08 + 0.05 * eased, -0.022 + 0.044 * eased, -0.008 * sway
    if motion == "pan_left":
        return 1.08 + 0.05 * eased, 0.022 - 0.044 * eased, 0.008 * sway
    if motion == "orbit_lift":
        return 1.05 + 0.11 * eased, 0.020 * math.sin(era_p * math.pi * 1.2), -0.022 * eased
    # Default: dramatic cinema push_in
    return 1.04 + 0.12 * eased, 0.012 * sway, -0.010 * eased


@torch.no_grad()
def _warp_batch_cuda(
    img_chw: torch.Tensor,
    depth_hw: torch.Tensor,
    base_y: torch.Tensor,
    base_x: torch.Tensor,
    params: List[Tuple[float, float, float]],
) -> torch.Tensor:
    """Warp a batch of frames in VRAM using Depth-Anything-V2 2.5D parallax."""
    B = len(params)
    device = img_chw.device
    dtype = img_chw.dtype

    zooms = torch.tensor([p[0] for p in params], device=device, dtype=dtype).view(B, 1, 1)
    sxs = torch.tensor([p[1] for p in params], device=device, dtype=dtype).view(B, 1, 1)
    sys = torch.tensor([p[2] for p in params], device=device, dtype=dtype).view(B, 1, 1)

    # Foreground (high depth) moves more than background (low depth)
    d = (depth_hw.unsqueeze(0) - 0.35)  # (1, H, W)
    gx = (base_x.unsqueeze(0) / zooms) - sxs * (0.45 + 1.15 * d)
    gy = (base_y.unsqueeze(0) / zooms) - sys * (0.45 + 1.15 * d)

    grid = torch.stack([gx, gy], dim=-1)  # (B, H, W, 2)
    imgs = img_chw.unsqueeze(0).expand(B, -1, -1, -1)
    warped = F.grid_sample(imgs, grid, mode="bilinear", padding_mode="border", align_corners=True)
    return warped  # (B, 3, H, W) float16/32 in [0, 1]


def render_episode(
    episode_id: int,
    work_dir: str | Path = "/content/human_evolution",
    output_dir: str | Path = "/content/drive/MyDrive/HumanEvolutionVideos",
    aspect_ratio: str = "9:16 Shorts (1080x1920)",
    quality_preset: str = "Production (60fps, Full HD)",
    duration_per_era: float = 10.0,
    regenerate_images: bool = False,
    on_progress: ProgressCallback = None,
) -> Tuple[Path, List[Path]]:
    """Generate photorealistic stills + 3D depth maps + 2.5D CUDA parallax MP4 on L4 GPU."""
    episode = get_episode(episode_id)
    work_path = Path(work_dir)
    out_dir = Path(output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    width, height, fps = resolve_resolution(aspect_ratio, quality_preset)
    is_shorts = height > width
    tag = "9x16" if is_shorts else "16x9"
    base_name = f"{episode['slug']}_{tag}_{fps}fps"
    assets_dir = out_dir / "assets" / f"{episode['slug']}_{tag}"
    assets_dir.mkdir(parents=True, exist_ok=True)
    wav_path = work_path / f"{base_name}.wav"
    mp4_path = out_dir / f"{base_name}.mp4"

    device = "cuda" if torch.cuda.is_available() else "cpu"
    use_nvenc = (device == "cuda") and detect_nvenc()
    encoder_label = "h264_nvenc (L4 GPU)" if use_nvenc else "libx264 (CPU)"

    eras = episode["eras"]
    num_eras = len(eras)
    frames_per_era = int(round(duration_per_era * fps))
    total_frames = num_eras * frames_per_era

    state: Dict[str, Any] = {
        "stage": "Starting",
        "current": 0,
        "total": total_frames,
        "fps": 0.0,
        "eta_sec": 0.0,
        "encoder": encoder_label,
        "gpu_stats": query_gpu_stats(),
        "message": "",
    }

    def emit(stage: str, msg: str, cur: int = 0, tot: Optional[int] = None, fps_val: float = 0.0, eta_val: float = 0.0) -> None:
        state["stage"] = stage
        state["message"] = msg
        state["current"] = cur
        if tot is not None:
            state["total"] = tot
        state["fps"] = fps_val
        state["eta_sec"] = eta_val
        if on_progress:
            on_progress(dict(state))
        else:
            print(f"[{stage}] {cur}/{state['total']} | {msg}", flush=True)

    # ------------------------------------------------------------------
    # STEP 1: Generate / Load 6 Photorealistic Human-in-Action Stills (L4 GPU)
    # ------------------------------------------------------------------
    gen_w, gen_h = (768, 1344) if is_shorts else (1344, 768)
    image_paths: List[Path] = []
    missing_indices = []
    for idx in range(num_eras):
        p = assets_dir / f"era_{idx:02d}.jpg"
        image_paths.append(p)
        if regenerate_images or not p.exists():
            missing_indices.append(idx)

    if missing_indices:
        emit("Loading RealVisXL", "Loading Photorealistic SDXL model onto L4 GPU (cached after 1st run)...", cur=0, tot=len(missing_indices))
        pipe = _load_sdxl_pipeline()
        t_gen = time.time()
        for done_i, idx in enumerate(missing_indices):
            era = eras[idx]
            state["gpu_stats"] = query_gpu_stats()
            emit(
                "Generating Photos",
                f"Photorealistic Era {idx + 1}/6: {era['era_name']} — {era['tech_name']} ({gen_w}x{gen_h})...",
                cur=done_i,
                tot=len(missing_indices),
                eta_val=((time.time() - t_gen) / max(1, done_i)) * (len(missing_indices) - done_i) if done_i > 0 else len(missing_indices) * 4.5,
            )
            prompt = era["image_prompt"] + STYLE_SUFFIX
            gen = torch.Generator(device=device).manual_seed(episode["id"] * 1000 + idx * 37 + 7)
            result = pipe(
                prompt=prompt,
                negative_prompt=NEGATIVE_PROMPT,
                width=gen_w,
                height=gen_h,
                num_inference_steps=26,
                guidance_scale=5.5,
                generator=gen,
            ).images[0]
            result.save(image_paths[idx], quality=95)
        emit("Generating Photos", f"All {num_eras} photorealistic scenes ready in {format_eta(time.time() - t_gen)}!", cur=len(missing_indices), tot=len(missing_indices))
        _unload_sdxl_if_needed()
    else:
        emit("Assets Cached", f"Using {num_eras} cached photorealistic scenes from Drive.", cur=num_eras, tot=num_eras)

    # ------------------------------------------------------------------
    # STEP 2: Procedural 48kHz Stereo Audio
    # ------------------------------------------------------------------
    emit("Synthesizing Audio", f"Synthesizing 48kHz stereo soundscape ({num_eras * duration_per_era:.0f}s)...", cur=0, tot=total_frames)
    synthesize_episode_audio(episode, duration_per_era=float(duration_per_era), output_wav_path=wav_path)

    # ------------------------------------------------------------------
    # STEP 3: Depth-Anything-V2-Large 3D Depth Maps on L4 GPU
    # ------------------------------------------------------------------
    emit("3D Depth Maps", "Computing Depth-Anything-V2 3D depth maps on L4 GPU...", cur=0, tot=num_eras)
    depth_proc, depth_model = _load_depth_model()
    pil_images = [Image.open(p).convert("RGB").resize((width, height), Image.Resampling.LANCZOS) for p in image_paths]

    img_tensors: List[torch.Tensor] = []
    depth_tensors: List[torch.Tensor] = []
    dtype = torch.float16 if device == "cuda" else torch.float32

    with torch.no_grad():
        for idx, pil_img in enumerate(pil_images):
            inputs = depth_proc(images=pil_img, return_tensors="pt").to(device)
            if device == "cuda":
                inputs = {k: v.to(dtype=dtype) if v.is_floating_point() else v for k, v in inputs.items()}
            pred = depth_model(**inputs).predicted_depth  # (1, h, w)
            d_up = F.interpolate(pred.unsqueeze(1).float(), size=(height, width), mode="bicubic", align_corners=False)
            # Smooth depth map slightly to eliminate harsh parallax tear lines
            d_up = F.avg_pool2d(d_up, kernel_size=11, stride=1, padding=5)
            d_min = d_up.amin()
            d_max = d_up.amax()
            d_norm = ((d_up - d_min) / (d_max - d_min + 1e-6)).squeeze(0).squeeze(0).to(dtype=dtype)
            depth_tensors.append(d_norm)

            arr = np.asarray(pil_img, dtype=np.float32) / 255.0
            t_img = torch.from_numpy(arr).permute(2, 0, 1).to(device=device, dtype=dtype)
            img_tensors.append(t_img)
            emit("3D Depth Maps", f"Computed depth map {idx + 1}/{num_eras}", cur=idx + 1, tot=num_eras)

    # Precompute base sampling grid & subtle cinematic vignette on GPU
    ys = torch.linspace(-1.0, 1.0, height, device=device, dtype=dtype)
    xs = torch.linspace(-1.0, 1.0, width, device=device, dtype=dtype)
    base_y, base_x = torch.meshgrid(ys, xs, indexing="ij")
    vignette = (1.0 - 0.24 * (base_x * base_x + base_y * base_y)).clamp(0.68, 1.0).view(1, 1, height, width)

    # Fonts for crisp HUD
    s_scale = min(width, height) / 1080.0
    fonts = {
        "badge": _find_font(max(12, int(22 * s_scale)), mono=False),
        "year": _find_font(max(18, int(44 * s_scale)), mono=True),
        "kicker": _find_font(max(11, int(17 * s_scale)), mono=False),
        "tech": _find_font(max(16, int(34 * s_scale)), mono=False),
        "label": _find_font(max(12, int(20 * s_scale)), mono=False),
        "metric": _find_font(max(16, int(34 * s_scale)), mono=True),
    }

    # ------------------------------------------------------------------
    # STEP 4: Batched CUDA 2.5D Parallax Render -> Async Pipe -> h264_nvenc
    # ------------------------------------------------------------------
    ff_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{width}x{height}",
        "-r", str(fps),
        "-i", "pipe:0",
        "-i", str(wav_path),
    ]
    if use_nvenc:
        ff_cmd += ["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", "-cq", "18", "-b:v", "0"]
    else:
        ff_cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18"]
    ff_cmd += [
        "-pix_fmt", "yuv420p",
        "-color_primaries", "bt709",
        "-color_trc", "bt709",
        "-colorspace", "bt709",
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart",
        "-shortest",
        str(mp4_path),
    ]

    ff_proc = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert ff_proc.stdin is not None
    write_q: "queue.Queue[Optional[bytes]]" = queue.Queue(maxsize=24)
    writer_err: List[BaseException] = []

    def _writer_loop() -> None:
        try:
            while True:
                chunk = write_q.get()
                if chunk is None:
                    break
                ff_proc.stdin.write(chunk)
        except BaseException as exc:
            writer_err.append(exc)

    writer_thread = threading.Thread(target=_writer_loop, daemon=True)
    writer_thread.start()

    batch_size = 8 if device == "cuda" else 4
    xfade_frames = max(1, int(round(0.85 * fps)))
    t_render = time.time()
    last_emit = 0.0
    last_gpu_poll = 0.0

    state["gpu_stats"] = query_gpu_stats()
    emit("Rendering GPU", f"Streaming {total_frames} frames ({width}x{height} @ {fps}fps) via CUDA 2.5D + {encoder_label}...", cur=0, tot=total_frames)

    try:
        for start_f in range(0, total_frames, batch_size):
            end_f = min(total_frames, start_f + batch_size)
            f_indices = list(range(start_f, end_f))
            B = len(f_indices)

            # Group frames by era for clean batched CUDA warping
            out_batch = torch.empty((B, 3, height, width), device=device, dtype=dtype)
            hud_rgba_list: List[np.ndarray] = []

            for local_b, f_idx in enumerate(f_indices):
                era_idx = min(num_eras - 1, f_idx // frames_per_era)
                local_f = f_idx - era_idx * frames_per_era
                era_p = local_f / max(1, frames_per_era - 1)
                cur_era = eras[era_idx]

                # Warp current era frame on CUDA
                cam_cur = _compute_camera_params(cur_era.get("motion", "push_in"), era_p)
                cur_frame = _warp_batch_cuda(img_tensors[era_idx], depth_tensors[era_idx], base_y, base_x, [cam_cur])[0]

                # Smooth cross-dissolve from previous era across first 0.85s
                if era_idx > 0 and local_f < xfade_frames:
                    alpha = _smoothstep(local_f / xfade_frames)
                    prev_era = eras[era_idx - 1]
                    cam_prev = _compute_camera_params(prev_era.get("motion", "push_in"), 1.0)
                    prev_frame = _warp_batch_cuda(img_tensors[era_idx - 1], depth_tensors[era_idx - 1], base_y, base_x, [cam_prev])[0]
                    cur_frame = prev_frame * (1.0 - alpha) + cur_frame * alpha

                out_batch[local_b] = cur_frame
                hud_rgba_list.append(_render_hud_rgba(width, height, episode, cur_era, era_idx, era_p, fonts))

            # Apply cinematic vignette + GPU alpha-composite HUD
            out_batch = (out_batch * vignette).clamp(0.0, 1.0)
            hud_np = np.stack(hud_rgba_list, axis=0)  # (B, H, W, 4) uint8
            hud_t = torch.from_numpy(hud_np).to(device=device, dtype=dtype) / 255.0
            hud_rgb = hud_t[..., :3].permute(0, 3, 1, 2)
            hud_a = hud_t[..., 3:4].permute(0, 3, 1, 2)
            comp = (out_batch * (1.0 - hud_a) + hud_rgb * hud_a).clamp(0.0, 1.0)

            rgb_u8 = (comp.permute(0, 2, 3, 1) * 255.0).to(torch.uint8).cpu().numpy()
            write_q.put(rgb_u8.tobytes())

            if writer_err:
                raise RuntimeError(f"FFmpeg pipe write failed: {writer_err[0]}")

            now = time.time()
            if now - last_emit >= 0.4 or end_f == total_frames:
                last_emit = now
                elapsed = max(1e-3, now - t_render)
                cur_fps = end_f / elapsed
                eta_s = (total_frames - end_f) / max(1e-3, cur_fps)
                if now - last_gpu_poll >= 2.0:
                    last_gpu_poll = now
                    state["gpu_stats"] = query_gpu_stats()
                emit(
                    "Rendering GPU",
                    f"Frame {end_f}/{total_frames} · {cur_fps:.1f} fps · ETA {format_eta(eta_s)}",
                    cur=end_f,
                    tot=total_frames,
                    fps_val=cur_fps,
                    eta_val=eta_s,
                )

        write_q.put(None)
        writer_thread.join()
        ff_proc.stdin.close()
        stderr_txt = ff_proc.stderr.read().decode("utf-8", errors="replace") if ff_proc.stderr else ""
        if ff_proc.wait() != 0:
            raise RuntimeError(f"FFmpeg failed: {stderr_txt}")

        total_elapsed = time.time() - t_render
        size_mb = mp4_path.stat().st_size / (1024 * 1024)
        emit(
            "Saved to Drive",
            f"Done in {format_eta(total_elapsed)}! {mp4_path.name} ({size_mb:.2f} MB) -> {out_dir}",
            cur=total_frames,
            tot=total_frames,
            fps_val=total_frames / max(1e-3, total_elapsed),
            eta_val=0.0,
        )
        return mp4_path, image_paths
    except Exception:
        write_q.put(None)
        if ff_proc.poll() is None:
            try:
                ff_proc.stdin.close()
                ff_proc.kill()
            except Exception:
                pass
        raise
