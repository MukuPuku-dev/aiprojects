"""
Generates 5 seamlessly inpainted 2.5D parallax RGBA layers + snow-light mask
for the Mount Everest & Khumbu Glacier photo, plus a clean depth preview.

Layers (back -> front):
  0: layer-0-sky.png        (Sky & cirrus, inpainted down behind far peaks)
  1: layer-1-far-peaks.png  (Distant 8,000m Himalayan horizon)
  2: layer-2-mid-ranges.png (Intermediate blue-grey ridges & cloud basin)
  3: layer-3-main-peak.png  (Mount Everest pyramid, Lhotse, Western Cwm, Khumbu Glacier)
  4: layer-4-foreground.png (Closest jagged foreground flanks & bottom ridges)
  +: snow-light-mask.png    (Soft sunlit-snow mask so warm sunrise light hits snow, not shadows)
"""

import json
import os
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "assets", "everest-himalayas.jpg")
OUT_DIR = os.path.join(HERE, "assets", "everest-25d")
os.makedirs(OUT_DIR, exist_ok=True)


def smooth_mask(mask_f: np.ndarray, radius: float = 3.0) -> np.ndarray:
    img = Image.fromarray(np.clip(mask_f * 255.0, 0, 255).astype(np.uint8), mode="L")
    if radius > 0:
        img = img.filter(ImageFilter.GaussianBlur(radius=radius))
    return np.asarray(img, dtype=np.float32) / 255.0


def polyline_y(xs: np.ndarray, pts: list[tuple[float, float]], w: int, h: int) -> np.ndarray:
    px = np.array([p[0] * w for p in pts], dtype=np.float32)
    py = np.array([p[1] * h for p in pts], dtype=np.float32)
    return np.interp(xs, px, py)


def detect_sky_boundary(rgb: np.ndarray) -> np.ndarray:
    """Finds the exact pixel-accurate horizon between blue sky and sunlit distant peaks."""
    h, w, _ = rgb.shape
    r = rgb[:, :, 0].astype(np.float32)
    g = rgb[:, :, 1].astype(np.float32)
    b = rgb[:, :, 2].astype(np.float32)
    # Sky has high blue relative to red and low vertical texture
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    gy = np.abs(np.diff(lum, axis=0, prepend=lum[:1, :]))
    gx = np.abs(np.diff(lum, axis=1, prepend=lum[:, :1]))
    grad = gy + gx

    y_horizon = np.full(w, int(h * 0.23), dtype=np.float32)
    for x in range(w):
        # Scan from y=16% to y=30% for first strong mountain edge or non-sky brightness shift
        y0 = int(h * 0.18)
        y1 = int(h * 0.30)
        col_grad = grad[y0:y1, x]
        col_b_minus_r = (b[y0:y1, x] - r[y0:y1, x])
        # Mountain ridge starts where gradient spikes or blue-red sky dominance drops sharply
        hits = np.where((col_grad > 14.0) | (col_b_minus_r < 8.0))[0]
        if len(hits) > 0:
            y_horizon[x] = y0 + hits[0]
    # Smooth lightly to remove 1-px noise while keeping sharp peak tips
    kernel = np.array([1, 2, 3, 2, 1], dtype=np.float32)
    kernel /= kernel.sum()
    y_horizon = np.convolve(np.pad(y_horizon, 2, mode="edge"), kernel, mode="valid")
    return y_horizon


def inpaint_downward(rgb: np.ndarray, boundary_y: np.ndarray, extra_px: int = 90) -> np.ndarray:
    """Seamlessly extends background texture downward behind an occluding nearer layer."""
    h, w, _ = rgb.shape
    out = rgb.copy().astype(np.float32)
    for x in range(w):
        by = int(np.clip(boundary_y[x], 8, h - 2))
        # Sample a clean band just above the boundary
        top = max(0, by - 14)
        sample_band = out[top:by, x, :]
        if len(sample_band) == 0:
            continue
        # Gently blend reflected + mean color downward so parallax shift never reveals gaps
        mean_col = sample_band.mean(axis=0)
        y_end = min(h, by + extra_px)
        for dy, y in enumerate(range(by, y_end)):
            ref_idx = max(0, by - 1 - (dy % max(1, len(sample_band))))
            t = min(1.0, dy / max(1.0, extra_px * 0.65))
            out[y, x, :] = out[ref_idx, x, :] * (1.0 - t * 0.55) + mean_col * (t * 0.55)
    # Soft blur only in the newly inpainted region below boundary
    blurred = np.asarray(Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius=4)), dtype=np.float32)
    yy = np.arange(h)[:, None]
    mask = np.clip((yy - boundary_y[None, :]) / 12.0, 0.0, 1.0)[:, :, None]
    blended = out * (1.0 - mask * 0.65) + blurred * (mask * 0.65)
    return np.clip(blended, 0, 255).astype(np.uint8)


def save_rgba(rgb: np.ndarray, alpha_f: np.ndarray, filename: str):
    a = np.clip(alpha_f * 255.0, 0, 255).astype(np.uint8)
    rgba = np.dstack([rgb, a])
    Image.fromarray(rgba, mode="RGBA").save(os.path.join(OUT_DIR, filename), optimize=True)


def main():
    img = Image.open(SRC).convert("RGB")
    rgb = np.asarray(img, dtype=np.uint8)
    h, w, _ = rgb.shape
    xs = np.arange(w, dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)

    # 1. Exact sky-to-far-peaks horizon
    y_sky_end = detect_sky_boundary(rgb)

    # 2. Far peaks -> Middle ranges boundary
    y_mid_start = polyline_y(xs, [
        (0.00, 0.285), (0.14, 0.295), (0.28, 0.275), (0.42, 0.305),
        (0.55, 0.295), (0.72, 0.285), (0.86, 0.305), (1.00, 0.295)
    ], w, h)

    # 3. Main Peak (Mount Everest Pyramid + Lhotse + West Shoulder) silhouette!
    # Traced directly to the uploaded Everest photograph so clouds pass BEHIND the pyramid!
    y_main_peak = polyline_y(xs, [
        (0.00, 0.490),
        (0.08, 0.462),
        (0.16, 0.485),
        (0.24, 0.445),
        (0.32, 0.415),
        (0.40, 0.388),
        (0.455, 0.366),
        (0.495, 0.346),  # <-- Exact Everest Summit Pyramid Tip!
        (0.545, 0.376),
        (0.605, 0.420),
        (0.665, 0.406),
        (0.735, 0.388),  # <-- Lhotse Peak
        (0.795, 0.425),
        (0.875, 0.442),
        (0.945, 0.465),
        (1.00, 0.480),
    ], w, h)

    # 4. Foreground Ridges (Left rocky flank, Right snow/ice wall, Bottom foreground rim)
    y_fg_start = polyline_y(xs, [
        (0.00, 0.575),
        (0.11, 0.645),
        (0.21, 0.725),
        (0.30, 0.845),
        (0.42, 0.915),
        (0.54, 0.925),
        (0.66, 0.830),
        (0.76, 0.690),
        (0.86, 0.580),
        (0.94, 0.535),
        (1.00, 0.515),
    ], w, h)

    # --- Build Layer 0: Sky (inpainted downward behind distant peaks) ---
    sky_rgb = inpaint_downward(rgb, y_sky_end - 2, extra_px=150)
    sky_alpha = np.ones((h, w), dtype=np.float32)
    save_rgba(sky_rgb, sky_alpha, "layer-0-sky.png")

    # --- Build Layer 1: Far Peaks (inpainted downward behind middle ranges) ---
    far_rgb = inpaint_downward(rgb, y_mid_start - 2, extra_px=130)
    far_mask = smooth_mask((yy >= (y_sky_end[None, :] - 1.5)).astype(np.float32), radius=1.6)
    save_rgba(far_rgb, far_mask, "layer-1-far-peaks.png")

    # --- Build Layer 2: Middle Ranges (inpainted downward behind Everest) ---
    mid_rgb = inpaint_downward(rgb, y_main_peak - 3, extra_px=170)
    mid_mask = smooth_mask((yy >= (y_mid_start[None, :] - 2.0)).astype(np.float32), radius=3.5)
    save_rgba(mid_rgb, mid_mask, "layer-2-mid-ranges.png")

    # --- Build Layer 3: Main Peak (Everest + Lhotse + Khumbu Glacier, inpainted behind foreground) ---
    main_rgb = inpaint_downward(rgb, y_fg_start - 2, extra_px=120)
    # Tight crisp edge around the summit pyramid so clouds behind it look razor-sharp
    main_mask = smooth_mask((yy >= (y_main_peak[None, :] - 1.0)).astype(np.float32), radius=2.2)
    save_rgba(main_rgb, main_mask, "layer-3-main-peak.png")

    # --- Build Layer 4: Foreground Ridges (closest flanks & bottom ridge) ---
    fg_mask = smooth_mask((yy >= (y_fg_start[None, :] - 2.0)).astype(np.float32), radius=4.5)
    save_rgba(rgb, fg_mask, "layer-4-foreground.png")

    # --- Build Snow-Light Mask (isolates sunlit snow from cool dark rock shadows & blue sky) ---
    r = rgb[:, :, 0].astype(np.float32) / 255.0
    g = rgb[:, :, 1].astype(np.float32) / 255.0
    b = rgb[:, :, 2].astype(np.float32) / 255.0
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    max_c = np.maximum(np.maximum(r, g), b)
    min_c = np.minimum(np.minimum(r, g), b)
    sat = (max_c - min_c) / np.maximum(max_c, 1e-4)
    # Snow = bright (lum > 0.52) and low saturation (sat < 0.28), excluding top blue sky
    not_sky = smooth_mask((yy >= (y_sky_end[None, :] - 4.0)).astype(np.float32), radius=4.0)
    snow_bright = np.clip((lum - 0.48) / 0.36, 0.0, 1.0)
    snow_neutral = np.clip((0.34 - sat) / 0.22, 0.0, 1.0)
    snow_mask = smooth_mask(snow_bright * snow_neutral * not_sky, radius=3.5)
    Image.fromarray(np.clip(snow_mask * 255.0, 0, 255).astype(np.uint8), mode="L").save(
        os.path.join(OUT_DIR, "snow-light-mask.png"), optimize=True
    )

    manifest = {
        "width": w,
        "height": h,
        "summit": {"x": 0.495, "y": 0.348},
        "glacier": {"x": 0.430, "y": 0.800},
        "endText": "8,848.86 m",
        "layers": [
            {"id": "sky", "file": "layer-0-sky.png", "parallax": 0.06, "zoomRate": 0.02},
            {"id": "far-peaks", "file": "layer-1-far-peaks.png", "parallax": 0.20, "zoomRate": 0.05},
            {"id": "mid-ranges", "file": "layer-2-mid-ranges.png", "parallax": 0.42, "zoomRate": 0.09},
            {"id": "main-peak", "file": "layer-3-main-peak.png", "parallax": 0.72, "zoomRate": 0.14},
            {"id": "foreground", "file": "layer-4-foreground.png", "parallax": 1.18, "zoomRate": 0.22},
        ],
        "snowMask": "snow-light-mask.png",
    }
    with open(os.path.join(OUT_DIR, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    print(f"Generated 5 parallax layers + snow mask in {OUT_DIR} ({w}x{h})")


if __name__ == "__main__":
    main()
