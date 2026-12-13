import json
import os
import re
import sys
from PIL import Image, ImageDraw, ImageFont

DEVA_RE = re.compile(r"[\u0900-\u097F]")

def pick_font(text, size):
    is_deva = bool(DEVA_RE.search(text or ""))
    candidates = (
        ["C:/Windows/Fonts/NirmalaB.ttf", "C:/Windows/Fonts/Nirmala.ttf", "C:/Windows/Fonts/arialbd.ttf"]
        if is_deva
        else ["C:/Windows/Fonts/segoeuib.ttf", "C:/Windows/Fonts/arialbd.ttf", "C:/Windows/Fonts/NirmalaB.ttf"]
    )
    for fp in candidates:
        if os.path.exists(fp):
            try:
                return ImageFont.truetype(fp, int(size))
            except Exception:
                pass
    return ImageFont.load_default()

def wrap_lines(draw, text, font, max_w):
    raw_lines = [ln.strip() for ln in str(text or "").replace("\r", "").split("\n") if ln.strip()]
    out = []
    for raw in raw_lines:
        words = raw.split()
        cur = ""
        for w in words:
            test = f"{cur} {w}".strip()
            bbox = draw.textbbox((0, 0), test, font=font)
            if cur and (bbox[2] - bbox[0]) > max_w:
                out.append(cur)
                cur = w
            else:
                cur = test
        if cur:
            out.append(cur)
    return out

def draw_block(img, draw, cfg, W, H):
    text = str(cfg.get("text") or "").strip()
    if not text or not cfg.get("enabled"):
        return

    scale = W / 1080.0
    font_size = max(24, min(110, int(round(float(cfg.get("fontSize") or 54) * scale))))
    font = pick_font(text, font_size)
    max_w = int(W * 0.84)
    lines = wrap_lines(draw, text, font, max_w)
    if not lines:
        return

    style = str(cfg.get("style") or "bold-outline")
    pos = str(cfg.get("position") or "top")
    stroke_w = max(2, int(round(font_size * 0.09))) if style == "bold-outline" else 0

    line_metrics = []
    max_line_w = 0
    total_h = 0
    line_gap = int(round(font_size * 0.24))
    for ln in lines:
        bb = draw.textbbox((0, 0), ln, font=font, stroke_width=stroke_w)
        lw = bb[2] - bb[0]
        lh = bb[3] - bb[1]
        line_metrics.append((ln, lw, lh, bb[1]))
        max_line_w = max(max_line_w, lw)
        total_h += lh
    total_h += line_gap * max(0, len(lines) - 1)

    if pos == "center":
        cy = int(H * 0.48)
    elif pos == "bottom":
        cy = int(H * 0.78)
    else:
        cy = int(H * 0.145)

    top_y = max(int(H * 0.05), min(int(H * 0.90) - total_h, cy - total_h // 2))
    pad_x = int(round(34 * scale))
    pad_y = int(round(20 * scale))
    radius = int(round(24 * scale))

    if style == "gold-pill":
        x0 = (W - max_line_w) // 2 - pad_x
        y0 = top_y - pad_y
        x1 = (W + max_line_w) // 2 + pad_x
        y1 = top_y + total_h + pad_y
        draw.rounded_rectangle([x0, y0, x1, y1], radius=radius, fill=(8, 10, 18, 212), outline=(251, 191, 36, 240), width=max(2, int(round(4 * scale))))
    elif style == "white-box":
        x0 = (W - max_line_w) // 2 - pad_x
        y0 = top_y - pad_y
        x1 = (W + max_line_w) // 2 + pad_x
        y1 = top_y + total_h + pad_y
        draw.rounded_rectangle([x0 + 4, y0 + 6, x1 + 4, y1 + 6], radius=radius, fill=(0, 0, 0, 110))
        draw.rounded_rectangle([x0, y0, x1, y1], radius=radius, fill=(255, 255, 255, 242))

    y = top_y
    for ln, lw, lh, y_off in line_metrics:
        x = (W - lw) // 2
        ty = y - y_off
        if style == "bold-outline":
            # Soft drop shadow
            draw.text((x + int(4 * scale), ty + int(5 * scale)), ln, font=font, fill=(0, 0, 0, 185), stroke_width=stroke_w, stroke_fill=(0, 0, 0, 185))
            draw.text((x, ty), ln, font=font, fill=(255, 255, 255, 255), stroke_width=stroke_w, stroke_fill=(10, 12, 18, 255))
        elif style == "gold-pill":
            draw.text((x, ty), ln, font=font, fill=(254, 243, 199, 255))
        elif style == "white-box":
            draw.text((x, ty), ln, font=font, fill=(11, 13, 20, 255))
        else:
            draw.text((x, ty), ln, font=font, fill=(255, 255, 255, 255), stroke_width=3, stroke_fill=(0, 0, 0, 255))
        y += lh + line_gap

def main():
    spec = json.loads(sys.stdin.read())
    W = int(spec.get("width") or 1080)
    H = int(spec.get("height") or 1920)
    out_png = spec["outPng"]

    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    if spec.get("global"):
        draw_block(img, draw, spec["global"], W, H)
    if spec.get("clip"):
        draw_block(img, draw, spec["clip"], W, H)

    os.makedirs(os.path.dirname(os.path.abspath(out_png)), exist_ok=True)
    img.save(out_png, "PNG")

if __name__ == "__main__":
    main()
