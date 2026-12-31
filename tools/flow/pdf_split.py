import argparse
import json
import os
import sys
from pypdf import PdfReader, PdfWriter


def split_pdf(input_pdf: str, out_dir: str, pages_per_chunk: int = 2):
    if not os.path.isfile(input_pdf):
        raise FileNotFoundError(f"PDF not found: {input_pdf}")
    reader = PdfReader(input_pdf)
    total_pages = len(reader.pages)
    if total_pages == 0:
        raise ValueError("PDF has 0 pages.")

    os.makedirs(out_dir, exist_ok=True)
    step = max(1, int(pages_per_chunk or 2))
    chunks = []

    idx = 0
    for start in range(0, total_pages, step):
        end = min(total_pages, start + step)
        writer = PdfWriter()
        for p in range(start, end):
            writer.add_page(reader.pages[p])
        chunk_name = f"chunk-{idx + 1:03d}-p{start + 1}-{end}.pdf"
        chunk_path = os.path.join(out_dir, chunk_name)
        with open(chunk_path, "wb") as f:
            writer.write(f)
        chunks.append({
            "index": idx,
            "startPage": start + 1,
            "endPage": end,
            "pageCount": end - start,
            "path": chunk_path,
        })
        idx += 1

    return {
        "ok": True,
        "totalPages": total_pages,
        "pagesPerChunk": step,
        "chunks": chunks,
    }


def main():
    parser = argparse.ArgumentParser(description="Split a multi-page PDF into small page chunks.")
    parser.add_argument("--input", required=True, help="Path to source PDF")
    parser.add_argument("--out-dir", required=True, help="Directory to write chunk PDFs")
    parser.add_argument("--pages-per-chunk", type=int, default=2, help="Pages per chunk (default: 2)")
    args = parser.parse_args()
    try:
        result = split_pdf(args.input, args.out_dir, args.pages_per_chunk)
        print(json.dumps(result))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
