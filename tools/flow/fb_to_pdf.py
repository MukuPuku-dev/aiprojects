import argparse
import glob
import json
import os
import shutil
import subprocess
import sys
import tempfile
from PIL import Image

try:
    from reportlab.pdfgen import canvas as rl_canvas
    HAS_REPORTLAB = True
except Exception:
    HAS_REPORTLAB = False


def normalize_fb_url(raw_url: str) -> str:
    url = (raw_url or "").strip()
    if "set=pcb." in url:
        try:
            pcb_id = url.split("set=pcb.")[1].split("&")[0]
            return f"https://www.facebook.com/permalink.php?story_fbid={pcb_id}&id="
        except Exception:
            pass
    return url


def parse_gallery_dl_metadata(stdout_text: str):
    try:
        parsed = json.loads(stdout_text) if stdout_text else []
    except json.JSONDecodeError:
        parsed = []

    entries = []
    for entry in parsed:
        meta = None
        if isinstance(entry, dict):
            meta = entry
        elif isinstance(entry, list):
            for item in entry:
                if isinstance(item, dict):
                    meta = item
                    break
        if meta:
            entries.append(meta)

    num_to_url = {}
    positional_links = []
    for meta in entries:
        photo_id = meta.get("id") or meta.get("fbid") or meta.get("photo_id")
        if photo_id:
            page_url = f"https://www.facebook.com/photo/?fbid={photo_id}"
        elif meta.get("url") and "facebook.com" in str(meta.get("url", "")):
            page_url = meta["url"]
        elif meta.get("webpage_url"):
            page_url = meta["webpage_url"]
        else:
            page_url = None

        if page_url:
            positional_links.append(page_url)
            num = meta.get("num")
            if num is not None:
                try:
                    num_to_url[int(num)] = page_url
                except (TypeError, ValueError):
                    pass

    return num_to_url, positional_links


def compile_images_to_pdf(files, output_pdf, raw_url="", add_links=False, num_to_url=None, positional_links=None):
    num_to_url = num_to_url or {}
    positional_links = positional_links or []
    os.makedirs(os.path.dirname(os.path.abspath(output_pdf)), exist_ok=True)

    used_links = False
    if add_links and HAS_REPORTLAB:
        c = rl_canvas.Canvas(output_pdf)
        total_files = len(files)
        for idx, f in enumerate(files):
            with Image.open(f) as img:
                w, h = img.size
            c.setPageSize((w, h))
            c.drawImage(f, 0, 0, width=w, height=h)
            font_size = max(12, int(h * 0.015))
            base_no_ext = os.path.splitext(os.path.basename(f))[0]
            page_url = None
            try:
                page_url = num_to_url.get(int(base_no_ext))
            except ValueError:
                pass
            if page_url is None:
                page_url = positional_links[idx] if idx < len(positional_links) else raw_url

            link_text = f"Image {idx + 1} of {total_files}: {page_url}"
            c.setFont("Helvetica-Oblique", font_size)
            c.setFillColorRGB(0, 0, 0.8)
            x_pos = int(w * 0.02)
            y_pos = int(h * 0.02)
            c.drawString(x_pos, y_pos, link_text)
            text_width = c.stringWidth(link_text, "Helvetica-Oblique", font_size)
            if page_url:
                c.linkURL(
                    page_url,
                    (x_pos, y_pos - 2, x_pos + text_width, y_pos + font_size + 2),
                    relative=0,
                )
            c.showPage()
        c.save()
        used_links = True
    else:
        imgs = []
        try:
            for f in files:
                im = Image.open(f)
                if im.mode != "RGB":
                    im = im.convert("RGB")
                imgs.append(im)
            imgs[0].save(output_pdf, save_all=True, append_images=imgs[1:], quality=92)
        finally:
            for im in imgs:
                try:
                    im.close()
                except Exception:
                    pass

    return used_links


def main():
    parser = argparse.ArgumentParser(description="Download Facebook post images via gallery-dl and combine into a PDF.")
    parser.add_argument("--url", required=True, help="Facebook post or photo URL")
    parser.add_argument("--output", required=True, help="Destination PDF path")
    parser.add_argument("--add-links", action="store_true", help="Add clickable source URL footer if reportlab is installed")
    parser.add_argument("--cookies-from-browser", default="", help="Optional browser name for gallery-dl cookies (e.g. chrome)")
    args = parser.parse_args()

    raw_url = args.url.strip()
    norm_url = normalize_fb_url(raw_url)
    output_pdf = os.path.abspath(args.output)
    temp_dir = tempfile.mkdtemp(prefix="loksewa_fb2pdf_")
    creation_flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0

    try:
        cmd_download = [
            "gallery-dl",
            "--filename", "{num:>04}.{extension}",
            "--dest", temp_dir,
        ]
        if args.cookies_from_browser:
            cmd_download.extend(["--cookies-from-browser", args.cookies_from_browser])
        cmd_download.append(norm_url)

        result = subprocess.run(
            cmd_download,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=creation_flags,
        )

        files = sorted(
            glob.glob(os.path.join(temp_dir, "**", "*.jpg"), recursive=True)
            + glob.glob(os.path.join(temp_dir, "**", "*.jpeg"), recursive=True)
            + glob.glob(os.path.join(temp_dir, "**", "*.png"), recursive=True)
            + glob.glob(os.path.join(temp_dir, "**", "*.webp"), recursive=True)
        )

        if not files:
            detail = (result.stderr or result.stdout or "").strip()
            print(json.dumps({
                "ok": False,
                "error": "No images could be downloaded from this Facebook URL. The post may be private, invalid, or require login cookies.",
                "detail": detail[:1500],
            }, ensure_ascii=False))
            sys.exit(1)

        num_to_url = {}
        positional_links = []
        metadata_path = None

        if args.add_links:
            cmd_json = ["gallery-dl", "--dump-json"]
            if args.cookies_from_browser:
                cmd_json.extend(["--cookies-from-browser", args.cookies_from_browser])
            cmd_json.append(norm_url)
            json_result = subprocess.run(
                cmd_json,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                creationflags=creation_flags,
            )
            metadata_path = os.path.splitext(output_pdf)[0] + "_metadata.json"
            try:
                with open(metadata_path, "w", encoding="utf-8") as dbg:
                    dbg.write(json_result.stdout or "")
            except Exception:
                metadata_path = None
            num_to_url, positional_links = parse_gallery_dl_metadata(json_result.stdout or "")

        used_links = compile_images_to_pdf(
            files,
            output_pdf,
            raw_url=raw_url,
            add_links=args.add_links,
            num_to_url=num_to_url,
            positional_links=positional_links,
        )

        size_bytes = os.path.getsize(output_pdf)
        print(json.dumps({
            "ok": True,
            "pdfPath": output_pdf,
            "imageCount": len(files),
            "sizeBytes": size_bytes,
            "usedLinks": used_links,
            "hasReportlab": HAS_REPORTLAB,
            "metadataPath": metadata_path,
            "normalizedUrl": norm_url,
        }, ensure_ascii=False))
    except FileNotFoundError as exc:
        print(json.dumps({
            "ok": False,
            "error": f"Required tool not found on PATH: {exc}. Make sure gallery-dl is installed.",
        }, ensure_ascii=False))
        sys.exit(1)
    except Exception as exc:
        print(json.dumps({
            "ok": False,
            "error": str(exc),
        }, ensure_ascii=False))
        sys.exit(1)
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
