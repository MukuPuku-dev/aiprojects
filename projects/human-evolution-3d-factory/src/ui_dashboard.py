"""One-Click ipywidgets Studio Dashboard for Photorealistic Human Evolution 2.5D Videos.

Runs strictly on Colab's main kernel thread (all heavy work executes on L4 CUDA GPU
+ async FFmpeg NVENC pipe) so live progress bars, FPS, ETA, GPU Util/VRAM, 6-era
photorealistic contact sheets, and inline MP4 previews update smoothly.
"""

from __future__ import annotations

import time
import traceback
from pathlib import Path
from typing import Any, Dict, List

import ipywidgets as widgets
from IPython.display import HTML, Video, clear_output, display
from PIL import Image

from episodes import EPISODES
from gpu_cinema_engine import detect_nvenc, format_eta, query_gpu_stats, render_episode


def _make_contact_sheet(image_paths: List[Path], thumb_w: int = 220) -> Image.Image:
    imgs = [Image.open(p).convert("RGB") for p in image_paths if p.exists()]
    if not imgs:
        return Image.new("RGB", (600, 200), (15, 23, 42))
    aspect = imgs[0].height / max(1, imgs[0].width)
    thumb_h = int(round(thumb_w * aspect))
    cols = 3
    rows = (len(imgs) + cols - 1) // cols
    pad = 8
    sheet = Image.new("RGB", (cols * thumb_w + (cols + 1) * pad, rows * thumb_h + (rows + 1) * pad), (15, 23, 42))
    for i, im in enumerate(imgs):
        r, c = divmod(i, cols)
        resized = im.resize((thumb_w, thumb_h), Image.Resampling.LANCZOS)
        sheet.paste(resized, (pad + c * (thumb_w + pad), pad + r * (thumb_h + pad)))
    return sheet


def launch_studio_dashboard(
    work_dir: str = "/content/human_evolution",
    output_dir: str = "/content/drive/MyDrive/HumanEvolutionVideos",
) -> widgets.VBox:
    """Build and display the Photorealistic L4 GPU Video Factory dashboard."""
    gpu_info = query_gpu_stats()
    has_nvenc = detect_nvenc()
    hw_badge = f"⚡ {gpu_info} · RealVisXL V4.0 + Depth-Anything-V2 + {'h264_nvenc' if has_nvenc else 'libx264'}"

    header = widgets.HTML(
        f"""
        <div style="background:linear-gradient(135deg,#0f172a,#1e293b);border:1px solid #334155;
                    border-radius:14px;padding:16px 20px;color:#f8fafc;font-family:system-ui,sans-serif;">
          <div style="font-size:11px;letter-spacing:0.15em;text-transform:uppercase;color:#38bdf8;font-weight:700;">
            PHOTOREALISTIC HUMAN EVOLUTION · L4 GPU 2.5D DEPTH-PARALLAX CINEMA FACTORY
          </div>
          <h2 style="margin:4px 0 6px;font-size:21px;color:#ffffff;">🌍 Photorealistic Human Evolution Video Studio</h2>
          <div style="font-size:12.5px;color:#bae6fd;background:rgba(14,165,233,0.14);border:1px solid rgba(56,189,248,0.35);
                      border-radius:8px;padding:6px 10px;display:inline-block;margin-top:2px;">
            {hw_badge}
          </div>
        </div>
        """
    )

    aspect_toggle = widgets.ToggleButtons(
        options=["9:16 Shorts (1080x1920)", "16:9 Landscape (1920x1080)"],
        value="9:16 Shorts (1080x1920)",
        description="Aspect:",
        style={"description_width": "80px", "button_width": "230px"},
    )

    quality_toggle = widgets.ToggleButtons(
        options=["Fast Preview (30fps, 720p)", "Production (60fps, Full HD)"],
        value="Fast Preview (30fps, 720p)",
        description="Quality:",
        style={"description_width": "80px", "button_width": "230px"},
    )

    era_duration_slider = widgets.FloatSlider(
        value=8.0,
        min=4.0,
        max=15.0,
        step=1.0,
        description="Sec / Era:",
        readout_format=".0f",
        style={"description_width": "80px"},
        layout=widgets.Layout(width="430px"),
    )

    regen_checkbox = widgets.Checkbox(
        value=False,
        description="Regenerate AI Photos (otherwise uses cached photorealistic Drive images)",
        indent=False,
        layout=widgets.Layout(width="100%"),
    )

    progress_bar = widgets.IntProgress(
        value=0,
        min=0,
        max=100,
        description="Ready:",
        bar_style="info",
        style={"description_width": "120px"},
        layout=widgets.Layout(width="100%"),
    )

    def _render_status_box(title: str, detail: str, meta: str = "", accent: str = "#38bdf8") -> str:
        return (
            f"<div style='background:#0f172a;color:#f8fafc;border:1px solid #334155;border-left:4px solid {accent};"
            f"border-radius:10px;padding:12px 14px;font-family:ui-monospace,Consolas,monospace;font-size:12.5px;line-height:1.55;'>"
            f"<div style='font-weight:700;color:{accent};font-size:13.5px;'>{title}</div>"
            f"<div style='color:#f1f5f9;margin-top:2px;'>{detail}</div>"
            + (f"<div style='color:#94a3b8;font-size:11.5px;margin-top:4px;'>{meta}</div>" if meta else "")
            + "</div>"
        )

    status_html = widgets.HTML(
        value=_render_status_box(
            "Idle — Ready to Generate Photorealistic Cinema",
            "Click any Episode button below (or Batch Generate ALL 5 Episodes).",
            f"Output & cached photos folder: {output_dir}",
        )
    )

    preview_out = widgets.Output(layout=widgets.Layout(margin="10px 0 0 0"))
    all_buttons: List[widgets.Button] = []
    busy_flag = {"running": False}

    def set_buttons_disabled(disabled: bool) -> None:
        for b in all_buttons:
            b.disabled = disabled

    def _run_jobs(episode_ids: List[int]) -> None:
        rendered_files: List[Path] = []
        last_images: List[Path] = []
        ep_durations: List[float] = []
        batch_start = time.time()

        try:
            total_eps = len(episode_ids)
            for idx, ep_id in enumerate(episode_ids):
                ep_start = time.time()
                ep_label = f"Episode {ep_id}"
                batch_prefix = f"[{idx + 1}/{total_eps}] " if total_eps > 1 else ""

                def on_prog(info: Dict[str, Any]) -> None:
                    stage = info.get("stage", "Working")
                    cur = int(info.get("current", 0))
                    tot = max(1, int(info.get("total", 1)))
                    fps_val = float(info.get("fps", 0.0))
                    ep_eta = float(info.get("eta_sec", 0.0))
                    pct = (cur / tot) * 100.0

                    progress_bar.max = tot
                    progress_bar.value = min(cur, tot)
                    progress_bar.description = f"{stage[:14]}:"
                    progress_bar.bar_style = "success" if stage == "Saved to Drive" else "info"

                    remaining_after = total_eps - (idx + 1)
                    if remaining_after > 0:
                        avg_ep = (sum(ep_durations) / len(ep_durations)) if ep_durations else max(25.0, ep_eta * 1.3)
                        batch_eta_s = ep_eta + remaining_after * avg_ep
                        eta_text = f"Episode ETA: <b>{format_eta(ep_eta)}</b> · Total Batch ETA: <b>{format_eta(batch_eta_s)}</b>"
                    else:
                        eta_text = f"Estimated Time Left: <b>{format_eta(ep_eta)}</b>"

                    title = f"{batch_prefix}{ep_label} · {stage} ({pct:.1f}%)"
                    detail = f"{info.get('message', '')} &nbsp;|&nbsp; {eta_text}"
                    meta_parts = [f"Encoder: {info.get('encoder', '')}"]
                    if info.get("gpu_stats"):
                        meta_parts.append(info["gpu_stats"])
                    accent = "#34d399" if stage == "Saved to Drive" else "#38bdf8"
                    status_html.value = _render_status_box(title, detail, " · ".join(meta_parts), accent=accent)

                mp4_path, img_paths = render_episode(
                    episode_id=ep_id,
                    work_dir=work_dir,
                    output_dir=output_dir,
                    aspect_ratio=aspect_toggle.value,
                    quality_preset=quality_toggle.value,
                    duration_per_era=float(era_duration_slider.value),
                    regenerate_images=bool(regen_checkbox.value),
                    on_progress=on_prog,
                )
                rendered_files.append(mp4_path)
                last_images = img_paths
                ep_durations.append(time.time() - ep_start)

            total_time = time.time() - batch_start
            status_html.value = _render_status_box(
                f"✓ All Done! ({len(rendered_files)} photorealistic video(s) rendered in {format_eta(total_time)})",
                f"Latest file: {rendered_files[-1].name}",
                f"Saved to Google Drive: {output_dir}",
                accent="#34d399",
            )

            with preview_out:
                clear_output(wait=True)
                last_mp4 = rendered_files[-1]
                dl_btn = widgets.Button(
                    description=f"⬇ Download {last_mp4.name}",
                    button_style="success",
                    layout=widgets.Layout(width="380px", margin="0 0 10px 0"),
                )

                def _trigger_download(_: Any) -> None:
                    try:
                        from google.colab import files  # type: ignore
                        files.download(str(last_mp4))
                    except Exception as ex:
                        print(f"Direct Colab download unavailable ({ex}). File saved at: {last_mp4}")

                dl_btn.on_click(_trigger_download)
                display(dl_btn)
                vid_w = 340 if "9:16" in aspect_toggle.value else 640
                display(Video(str(last_mp4), embed=True, width=vid_w))
                if last_images:
                    display(HTML("<div style='font-weight:700;margin:12px 0 6px;'>Generated 6-Era Photorealistic Scenes (cached in Drive):</div>"))
                    display(_make_contact_sheet(last_images, thumb_w=190))
        except Exception as exc:
            progress_bar.bar_style = "danger"
            progress_bar.description = "Error:"
            tb = traceback.format_exc()
            status_html.value = _render_status_box("✕ Render Failed", str(exc), "See traceback below.", accent="#f87171")
            with preview_out:
                clear_output(wait=True)
                print(tb)
        finally:
            busy_flag["running"] = False
            set_buttons_disabled(False)

    def make_handler(ep_ids: List[int]):
        def _on_click(_: Any) -> None:
            if busy_flag["running"]:
                return
            busy_flag["running"] = True
            set_buttons_disabled(True)
            progress_bar.bar_style = "info"
            progress_bar.description = "Starting:"
            progress_bar.value = 0
            label = f"Batch ({len(ep_ids)} episodes)" if len(ep_ids) > 1 else f"Episode {ep_ids[0]}"
            status_html.value = _render_status_box(
                f"Starting {label}...",
                "Generating photorealistic human scenes on L4 GPU + Depth-Anything-V2 3D parallax...",
                f"{aspect_toggle.value} · {quality_toggle.value} · {query_gpu_stats()}",
            )
            _run_jobs(ep_ids)
        return _on_click

    ep_buttons: List[widgets.Button] = []
    for ep in EPISODES:
        btn = widgets.Button(
            description=f"▶ Ep {ep['id']}: {ep['short_title']}",
            button_style="primary",
            layout=widgets.Layout(width="100%", height="42px"),
        )
        btn.on_click(make_handler([ep["id"]]))
        ep_buttons.append(btn)
        all_buttons.append(btn)

    batch_btn = widgets.Button(
        description="🚀 Batch Generate ALL 5 Photorealistic Episodes (L4 GPU + NVENC)",
        button_style="warning",
        layout=widgets.Layout(width="100%", height="44px", margin="8px 0 0 0"),
    )
    batch_btn.on_click(make_handler([ep["id"] for ep in EPISODES]))
    all_buttons.append(batch_btn)

    grid = widgets.GridBox(
        children=ep_buttons,
        layout=widgets.Layout(
            width="100%",
            grid_template_columns="repeat(2, minmax(0, 1fr))",
            grid_gap="8px 10px",
        ),
    )

    dashboard = widgets.VBox(
        [
            header,
            widgets.VBox(
                [aspect_toggle, quality_toggle, era_duration_slider, regen_checkbox],
                layout=widgets.Layout(margin="10px 0"),
            ),
            grid,
            batch_btn,
            widgets.VBox([progress_bar, status_html], layout=widgets.Layout(margin="12px 0 0 0")),
            preview_out,
        ],
        layout=widgets.Layout(width="100%", max_width="920px"),
    )
    display(dashboard)
    return dashboard
