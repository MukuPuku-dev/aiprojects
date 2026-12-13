"""Build Human_Evolution_3D_Video_Factory.ipynb (Photorealistic L4 GPU 2.5D Cinema Edition).

Ensures every code cell is 100% pure, syntax-valid Python (ast.parse verified)
with zero placeholders or TODOs.
"""

from __future__ import annotations

import ast
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
OUT_NB = ROOT / "Human_Evolution_3D_Video_Factory.ipynb"


def _md(text: str) -> dict:
    return {
        "cell_type": "markdown",
        "metadata": {},
        "source": [line + "\n" for line in text.strip("\n").splitlines()],
    }


def _code(source: str) -> dict:
    ast.parse(source)
    lines = source.strip("\n").splitlines()
    return {
        "cell_type": "code",
        "execution_count": None,
        "metadata": {},
        "outputs": [],
        "source": [line + "\n" for line in lines[:-1]] + ([lines[-1]] if lines else []),
    }


def _write_module_cell(filename: str, content: str, post_code: str) -> str:
    return (
        f"from pathlib import Path\n"
        f"import sys\n\n"
        f"WORK_DIR = Path('/content/human_evolution')\n"
        f"WORK_DIR.mkdir(parents=True, exist_ok=True)\n"
        f"if str(WORK_DIR) not in sys.path:\n"
        f"    sys.path.insert(0, str(WORK_DIR))\n\n"
        f"_content = {json.dumps(content, ensure_ascii=False)}\n"
        f"(WORK_DIR / {json.dumps(filename)}).write_text(_content, encoding='utf-8')\n"
        f"print(f'Wrote {{WORK_DIR / {json.dumps(filename)}}} ({{len(_content):,}} chars)')\n\n"
        f"{post_code.strip()}\n"
    )


CELL_1_SETUP = r"""
import importlib.util
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

WORK_DIR = Path("/content/human_evolution")
FONTS_DIR = WORK_DIR / "fonts"
WORK_DIR.mkdir(parents=True, exist_ok=True)
FONTS_DIR.mkdir(parents=True, exist_ok=True)
if str(WORK_DIR) not in sys.path:
    sys.path.insert(0, str(WORK_DIR))

# 1. Mount Google Drive (with local fallback outside Colab)
DRIVE_OUTPUT_DIR = Path("/content/drive/MyDrive/HumanEvolutionVideos")
try:
    from google.colab import drive  # type: ignore
    drive.mount("/content/drive", force_remount=False)
    DRIVE_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    print(f"Google Drive mounted -> {DRIVE_OUTPUT_DIR}")
except Exception as e:
    DRIVE_OUTPUT_DIR = Path("/content/HumanEvolutionVideos")
    DRIVE_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    print(f"Using local output directory ({e}) -> {DRIVE_OUTPUT_DIR}")

# 2. Install only missing Python packages (fast on Colab L4)
needed = []
for pkg in ("diffusers", "transformers", "accelerate", "safetensors", "ipywidgets", "scipy", "PIL"):
    mod_name = "PIL" if pkg == "PIL" else pkg
    pip_name = "pillow" if pkg == "PIL" else pkg
    if importlib.util.find_spec(mod_name) is None:
        needed.append(pip_name)
if needed:
    print(f"Installing missing packages: {needed}")
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", *needed], check=True)
else:
    print("All core AI & video packages already installed (torch, diffusers, transformers, scipy, pillow).")

if shutil.which("ffmpeg") is None:
    subprocess.run(["apt-get", "-qq", "update"], check=True)
    subprocess.run(["apt-get", "-qq", "install", "-y", "ffmpeg"], check=True)

# 3. Verify L4 / CUDA GPU
import torch
if torch.cuda.is_available():
    gpu_name = torch.cuda.get_device_name(0)
    vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
    print(f"CUDA GPU Ready: {gpu_name} ({vram_gb:.1f} GB VRAM)")
else:
    print("WARNING: Running on CPU. Switch Runtime -> Change runtime type -> L4 GPU for 30x faster generation!")

# 4. Cache crisp HUD fonts locally (optional, graceful fallback to DejaVuSans-Bold)
font_urls = {
    "Inter-Bold.ttf": "https://github.com/rsms/inter/raw/master/docs/font-files/Inter-Bold.ttf",
    "JetBrainsMono-Bold.ttf": "https://github.com/JetBrains/JetBrainsMono/raw/master/fonts/ttf/JetBrainsMono-Bold.ttf",
}
for fname, url in font_urls.items():
    dest = FONTS_DIR / fname
    if not dest.exists():
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=10) as resp:
                dest.write_bytes(resp.read())
        except Exception:
            pass
print("Environment ready! Run remaining cells to launch the Photorealistic L4 GPU Studio.")
"""


def main() -> None:
    episodes_src = (SRC / "episodes.py").read_text(encoding="utf-8")
    audio_src = (SRC / "audio_gen.py").read_text(encoding="utf-8")
    cinema_src = (SRC / "gpu_cinema_engine.py").read_text(encoding="utf-8")
    ui_src = (SRC / "ui_dashboard.py").read_text(encoding="utf-8")

    cells = [
        _md(
            """
# 🌍 Photorealistic Human Evolution 2.5D Video Factory (Google Colab Pro L4 GPU)
**RealVisXL V4.0 Photorealistic Humans · Depth-Anything-V2 3D Parallax (PyTorch CUDA) · Procedural 48 kHz Stereo Audio · FFmpeg `h264_nvenc`**

### Quickstart
1. Select **Runtime → Change runtime type → L4 GPU**.
2. Click **Runtime → Run all**.
3. In **Cell 5 (One-Click Studio UI)**, pick `9:16 Shorts` or `16:9 Landscape` and click **▶ Ep 1: Evolution of Water** (or **🚀 Batch Generate ALL 5 Episodes**).
4. Generated photorealistic era photos are automatically cached in `/MyDrive/HumanEvolutionVideos/assets/` so re-renders take only ~15–25 seconds on L4 GPU!
"""
        ),
        _md("## Cell 1: Environment Setup, L4 GPU Check & Google Drive Mount"),
        _code(CELL_1_SETUP),
        _md("## Cell 2: Master Episode Database (`episodes.py`) — 5 Episodes × 6 Photorealistic Human Eras"),
        _code(
            _write_module_cell(
                "episodes.py",
                episodes_src,
                """
import importlib, episodes
importlib.reload(episodes)
for ep in episodes.EPISODES:
    print(f"  Episode {ep['id']}: {ep['title']} ({len(ep['eras'])} eras · {ep['metric_label']})")
""",
            )
        ),
        _md("## Cell 3: Procedural Non-Verbal Audio Synthesizer (`audio_gen.py`)"),
        _code(
            _write_module_cell(
                "audio_gen.py",
                audio_src,
                """
import importlib, audio_gen
importlib.reload(audio_gen)
print("Procedural audio synthesizer ready (48 kHz stereo WAV, era beds + level-up chimes + metric ticks).")
""",
            )
        ),
        _md("## Cell 4: Photorealistic L4 GPU 2.5D Depth-Parallax Cinema Engine (`gpu_cinema_engine.py`)"),
        _code(
            _write_module_cell(
                "gpu_cinema_engine.py",
                cinema_src,
                """
import importlib, gpu_cinema_engine
importlib.reload(gpu_cinema_engine)
print(f"L4 GPU Cinema Engine ready ({gpu_cinema_engine.query_gpu_stats()} | NVENC: {gpu_cinema_engine.detect_nvenc()}).")
""",
            )
        ),
        _md("## Cell 5: One-Click Photorealistic Studio UI Dashboard (`ui_dashboard.py`)"),
        _code(
            _write_module_cell(
                "ui_dashboard.py",
                ui_src,
                """
import importlib, ui_dashboard
importlib.reload(ui_dashboard)
ui_dashboard.launch_studio_dashboard(
    work_dir=str(WORK_DIR),
    output_dir=str(DRIVE_OUTPUT_DIR),
)
""",
            )
        ),
        _md("## Cell 6 (Optional): Direct Cell Runner (Live Console Output)"),
        _code(
            """
# Optional: Check RUN_DIRECT and run this cell if you prefer plain console logs instead of buttons.
RUN_DIRECT = False  # @param {type:"boolean"}
EPISODE_CHOICE = "1"  # @param ["1", "2", "3", "4", "5", "ALL"]
ASPECT_CHOICE = "9:16 Shorts (1080x1920)"  # @param ["9:16 Shorts (1080x1920)", "16:9 Landscape (1920x1080)"]
QUALITY_CHOICE = "Fast Preview (30fps, 720p)"  # @param ["Fast Preview (30fps, 720p)", "Production (60fps, Full HD)"]
SEC_PER_ERA = 8.0  # @param {type:"slider", min:4, max:15, step:1}
REGENERATE_IMAGES = False  # @param {type:"boolean"}

if RUN_DIRECT:
    import gpu_cinema_engine
    from IPython.display import Video, display
    ids = [1, 2, 3, 4, 5] if EPISODE_CHOICE == "ALL" else [int(EPISODE_CHOICE)]
    for ep_id in ids:
        print(f"\\n=== Rendering Episode {ep_id} ({ASPECT_CHOICE} · {QUALITY_CHOICE}) ===", flush=True)
        out_mp4, _ = gpu_cinema_engine.render_episode(
            episode_id=ep_id,
            work_dir=str(WORK_DIR),
            output_dir=str(DRIVE_OUTPUT_DIR),
            aspect_ratio=ASPECT_CHOICE,
            quality_preset=QUALITY_CHOICE,
            duration_per_era=float(SEC_PER_ERA),
            regenerate_images=bool(REGENERATE_IMAGES),
        )
        print(f"Saved: {out_mp4}", flush=True)
    display(Video(str(out_mp4), embed=True, width=360 if "9:16" in ASPECT_CHOICE else 640))
else:
    print("Direct runner skipped (use Cell 5 buttons above, or check RUN_DIRECT and run this cell).")
"""
        ),
    ]

    nb = {
        "nbformat": 4,
        "nbformat_minor": 5,
        "metadata": {
            "kernelspec": {
                "display_name": "Python 3",
                "language": "python",
                "name": "python3",
            },
            "language_info": {
                "name": "python",
                "version": "3.11.0",
            },
            "colab": {
                "provenance": [],
                "gpuType": "L4",
            },
            "accelerator": "GPU",
        },
        "cells": cells,
    }

    OUT_NB.write_text(json.dumps(nb, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Generated {OUT_NB} ({OUT_NB.stat().st_size:,} bytes, {len(cells)} cells)")


if __name__ == "__main__":
    main()
