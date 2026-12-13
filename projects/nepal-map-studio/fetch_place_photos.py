"""
projects/nepal-map-studio/fetch_place_photos.py

Free, video-safe place photo auto-fetcher for Nepal Map Studio.
Queries Wikimedia Commons (by place name AND GPS coordinates) plus optional
Pexels/Unsplash APIs, downloads selected photos locally into `photos/`, and
attaches them to beats in a story JSON file with proper CC attribution.

Usage:
  # Auto-fetch 1-2 photos per beat for a story:
  python projects/nepal-map-studio/fetch_place_photos.py --story stories/geographical_nicknames.json --per-beat 2

  # Search only (JSON output, no file writes):
  python projects/nepal-map-studio/fetch_place_photos.py --query "Pokhara Nepal" --lat 28.2096 --lon 83.9856 --limit 8
"""

import argparse
import hashlib
import json
import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import requests

STUDIO_DIR = Path(__file__).resolve().parent
PHOTOS_DIR = STUDIO_DIR / "photos"
DATA_DIR = STUDIO_DIR / "nepal_data"

USER_AGENT = "NepalMapStudio/1.0 (https://github.com/nepal-map-studio; educational geography videos)"
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
WIKI_API = "https://en.wikipedia.org/w/api.php"

BAD_TITLE_PATTERNS = re.compile(
    r"(map|flag|coat[ _]of[ _]arms|emblem|seal|logo|icon|locator|diagram|chart|graph|location|"
    r"administrative|district[s]?[ _]of|outline|svg|pdf|djvu|ogg|webm|mp4|wav|tif|tiff|"
    r"signature|stamp|coin|banknote|route|blank|political|relief|topo|dem|elevation)",
    re.IGNORECASE,
)


def _strip_html(raw: str) -> str:
    txt = re.sub(r"<[^>]+>", "", str(raw or ""))
    txt = re.sub(r"\s+", " ", txt).strip()
    return txt


def _safe_slug(text: str, max_len: int = 42) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "_", str(text or "place")).strip("_").lower()
    return (s[:max_len] or "place")


def _load_district_map() -> Dict[str, Dict[str, Any]]:
    out: Dict[str, Dict[str, Any]] = {}
    geo_path = DATA_DIR / "nepal_districts_enriched.geojson"
    if not geo_path.exists():
        return out
    try:
        data = json.loads(geo_path.read_text(encoding="utf-8"))
        for feat in data.get("features", []):
            props = feat.get("properties", {})
            key = str(props.get("key") or props.get("DISTRICT") or "").strip().lower()
            if key:
                out[key] = {
                    "en": props.get("en") or props.get("name_en") or props.get("DISTRICT") or key.title(),
                    "ne": props.get("ne") or props.get("name_ne") or "",
                }
    except Exception:
        pass
    return out


def _is_good_photo(title: str, info: Dict[str, Any]) -> bool:
    mime = str(info.get("mime") or "").lower()
    if mime not in ("image/jpeg", "image/jpg", "image/png", "image/webp"):
        return False
    w = int(info.get("width") or 0)
    h = int(info.get("height") or 0)
    if w < 500 or h < 320:
        return False
    aspect = w / max(1, h)
    if aspect < 0.45 or aspect > 2.8:
        return False
    if BAD_TITLE_PATTERNS.search(title):
        return False
    return True


def _format_commons_page(page: Dict[str, Any], source_tag: str = "wikimedia") -> Optional[Dict[str, Any]]:
    title = str(page.get("title") or "")
    infos = page.get("imageinfo") or []
    if not infos:
        return None
    info = infos[0]
    if not _is_good_photo(title, info):
        return None
    meta = info.get("extmetadata") or {}
    artist = _strip_html((meta.get("Artist") or {}).get("value", ""))
    if len(artist) > 48:
        artist = artist[:45].rstrip() + "..."
    lic = _strip_html((meta.get("LicenseShortName") or {}).get("value", "")) or "CC / Wikimedia"
    credit = f"{artist} ({lic})" if artist else f"Wikimedia Commons ({lic})"
    thumb_url = info.get("thumburl") or info.get("url")
    full_url = info.get("thumburl") or info.get("url")
    # Prefer a crisp ~1280px URL if thumburl is smaller, or keep thumburl if >= 900px
    orig_url = info.get("url") or thumb_url
    clean_title = re.sub(r"^File:", "", title)
    clean_title = re.sub(r"\.[a-zA-Z0-9]{2,5}$", "", clean_title).replace("_", " ").strip()
    return {
        "title": clean_title,
        "thumbUrl": thumb_url,
        "url": full_url,
        "origUrl": orig_url,
        "width": int(info.get("width") or 0),
        "height": int(info.get("height") or 0),
        "credit": credit,
        "license": lic,
        "source": source_tag,
    }


def search_wikimedia_text(query: str, limit: int = 8) -> List[Dict[str, Any]]:
    if not query.strip():
        return []
    params = {
        "action": "query",
        "format": "json",
        "generator": "search",
        "gsrsearch": f"filetype:bitmap {query}",
        "gsrnamespace": "6",
        "gsrlimit": str(min(25, max(8, limit * 3))),
        "prop": "imageinfo",
        "iiprop": "url|size|mime|extmetadata",
        "iiurlwidth": "1200",
    }
    try:
        r = requests.get(COMMONS_API, params=params, headers={"User-Agent": USER_AGENT}, timeout=12)
        r.raise_for_status()
        pages = (r.json().get("query") or {}).get("pages") or {}
    except Exception:
        return []
    results = []
    # Sort by search index if available
    ordered = sorted(pages.values(), key=lambda p: p.get("index", 999))
    for p in ordered:
        item = _format_commons_page(p, "wikimedia-search")
        if item:
            results.append(item)
            if len(results) >= limit:
                break
    return results


def search_wikimedia_geo(lat: float, lon: float, radius_m: int = 10000, limit: int = 8) -> List[Dict[str, Any]]:
    params = {
        "action": "query",
        "format": "json",
        "generator": "geosearch",
        "ggscoord": f"{lat:.5f}|{lon:.5f}",
        "ggsradius": str(min(10000, max(500, int(radius_m)))),
        "ggsnamespace": "6",
        "ggslimit": str(min(25, max(8, limit * 3))),
        "prop": "imageinfo",
        "iiprop": "url|size|mime|extmetadata",
        "iiurlwidth": "1200",
    }
    try:
        r = requests.get(COMMONS_API, params=params, headers={"User-Agent": USER_AGENT}, timeout=12)
        r.raise_for_status()
        pages = (r.json().get("query") or {}).get("pages") or {}
    except Exception:
        return []
    results = []
    for p in pages.values():
        item = _format_commons_page(p, "wikimedia-geo")
        if item:
            results.append(item)
            if len(results) >= limit:
                break
    return results


def search_pexels(query: str, limit: int = 6) -> List[Dict[str, Any]]:
    api_key = os.environ.get("PEXELS_API_KEY", "").strip()
    if not api_key or not query.strip():
        return []
    try:
        r = requests.get(
            "https://api.pexels.com/v1/search",
            params={"query": query, "per_page": min(15, limit)},
            headers={"Authorization": api_key, "User-Agent": USER_AGENT},
            timeout=10,
        )
        r.raise_for_status()
        photos = r.json().get("photos") or []
    except Exception:
        return []
    out = []
    for p in photos:
        src = p.get("src") or {}
        url = src.get("large2x") or src.get("large") or src.get("original")
        thumb = src.get("medium") or url
        if not url:
            continue
        out.append({
            "title": p.get("alt") or query,
            "thumbUrl": thumb,
            "url": url,
            "origUrl": src.get("original") or url,
            "width": int(p.get("width") or 1200),
            "height": int(p.get("height") or 800),
            "credit": f"{p.get('photographer') or 'Pexels'} (Pexels Free)",
            "license": "Pexels License",
            "source": "pexels",
        })
    return out


def search_unsplash(query: str, limit: int = 6) -> List[Dict[str, Any]]:
    api_key = os.environ.get("UNSPLASH_ACCESS_KEY", "").strip()
    if not api_key or not query.strip():
        return []
    try:
        r = requests.get(
            "https://api.unsplash.com/search/photos",
            params={"query": query, "per_page": min(15, limit)},
            headers={"Authorization": f"Client-ID {api_key}", "User-Agent": USER_AGENT},
            timeout=10,
        )
        r.raise_for_status()
        items = r.json().get("results") or []
    except Exception:
        return []
    out = []
    for p in items:
        urls = p.get("urls") or {}
        url = urls.get("regular") or urls.get("full")
        thumb = urls.get("small") or url
        if not url:
            continue
        user = (p.get("user") or {}).get("name") or "Unsplash"
        out.append({
            "title": p.get("alt_description") or p.get("description") or query,
            "thumbUrl": thumb,
            "url": url,
            "origUrl": urls.get("full") or url,
            "width": int(p.get("width") or 1200),
            "height": int(p.get("height") or 800),
            "credit": f"{user} (Unsplash Free)",
            "license": "Unsplash License",
            "source": "unsplash",
        })
    return out


def search_place_photos(
    query: str = "",
    lat: Optional[float] = None,
    lon: Optional[float] = None,
    limit: int = 10,
) -> List[Dict[str, Any]]:
    combined: List[Dict[str, Any]] = []
    seen = set()

    def _add(items: List[Dict[str, Any]]):
        for it in items:
            u = it.get("url") or ""
            if not u or u in seen:
                continue
            seen.add(u)
            combined.append(it)

    if query.strip():
        q = query.strip()
        if "nepal" not in q.lower():
            _add(search_wikimedia_text(f"{q} Nepal", limit=limit))
        if len(combined) < limit:
            _add(search_wikimedia_text(q, limit=limit))
        _add(search_pexels(f"{q} Nepal" if "nepal" not in q.lower() else q, limit=4))
        _add(search_unsplash(f"{q} Nepal" if "nepal" not in q.lower() else q, limit=4))

    if lat is not None and lon is not None:
        _add(search_wikimedia_geo(lat, lon, radius_m=10000, limit=limit))

    return combined[:limit]


def download_photo(url: str, filename_hint: str = "place") -> str:
    PHOTOS_DIR.mkdir(parents=True, exist_ok=True)
    h = hashlib.sha1(url.encode("utf-8")).hexdigest()[:10]
    ext = os.path.splitext(urlparse(url).path)[1].lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        ext = ".jpg"
    fname = f"{_safe_slug(filename_hint)}_{h}{ext}"
    dest = PHOTOS_DIR / fname
    if not dest.exists() or dest.stat().st_size < 1024:
        r = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=20)
        r.raise_for_status()
        dest.write_bytes(r.content)
    return f"photos/{fname}"


def infer_beat_query(beat: Dict[str, Any], district_map: Dict[str, Dict[str, Any]]) -> str:
    # 1. Explicit search query if provided
    if beat.get("photo_query"):
        return str(beat["photo_query"]).strip()
    # 2. Highlighted districts (English names work best on Wikimedia)
    dists = beat.get("highlight_districts") or []
    if dists:
        en_names = []
        for k in dists[:2]:
            info = district_map.get(str(k).lower())
            en_names.append(info["en"] if info else str(k).replace("_", " ").title())
        return " ".join(en_names) + " Nepal"
    # 3. Pins
    pins = beat.get("pins") or []
    if pins:
        p0 = pins[0]
        if p0.get("en"):
            return f"{p0['en']} Nepal"
        if p0.get("ne"):
            return f"{p0['ne']} Nepal"
    # 4. Fallback to target / nickname
    return str(beat.get("target") or beat.get("headline") or "Nepal Himalayas").strip()


def populate_story_photos(story_path: Path, per_beat: int = 1, overwrite: bool = False) -> None:
    story = json.loads(story_path.read_text(encoding="utf-8"))
    district_map = _load_district_map()
    updated = 0

    for idx, beat in enumerate(story.get("beats", [])):
        kind = beat.get("kind") or ""
        if kind in ("hook", "outro"):
            continue
        if beat.get("photos") and not overwrite:
            print(f"  [skip] Beat {idx} ({beat.get('id')}): already has {len(beat['photos'])} photo(s)")
            continue

        query = infer_beat_query(beat, district_map)
        pins = beat.get("pins") or []
        cam = beat.get("camera") or {}
        lat = pins[0].get("lat") if pins else cam.get("lat")
        lon = pins[0].get("lon") if pins else cam.get("lon")

        print(f"  [search] Beat {idx} ({beat.get('id')}): query='{query}' coord=({lat}, {lon})")
        candidates = search_place_photos(query=query, lat=lat, lon=lon, limit=max(6, per_beat * 3))
        picked = []
        for cand in candidates[:per_beat]:
            try:
                local_url = download_photo(cand["url"], filename_hint=f"{beat.get('id', idx)}_{query[:20]}")
                caption = beat.get("target") or (pins[0].get("ne") if pins else "") or cand["title"][:32]
                picked.append({
                    "url": local_url,
                    "caption": caption,
                    "credit": cand["credit"],
                    "source": cand["source"],
                })
                time.sleep(0.2)
            except Exception as e:
                print(f"    [warn] download failed: {e}")
        if picked:
            beat["photos"] = picked
            updated += 1
            print(f"    [ok] attached {len(picked)} photo(s): {[p['url'] for p in picked]}")
        else:
            print(f"    [none] no suitable photo found")

    if updated:
        story_path.write_text(json.dumps(story, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"\nSaved {updated} updated beat(s) to {story_path}")
    else:
        print("\nNo beats updated.")


def main():
    ap = argparse.ArgumentParser(description="Fetch free, video-safe place photos for Nepal Map Studio.")
    ap.add_argument("--story", help="Path to story JSON (relative to nepal-map-studio or absolute)")
    ap.add_argument("--per-beat", type=int, default=1, help="Photos to attach per beat (default: 1)")
    ap.add_argument("--overwrite", action="store_true", help="Replace existing beat photos")
    ap.add_argument("--query", help="Standalone search query (prints JSON results)")
    ap.add_argument("--lat", type=float, default=None, help="Optional latitude for GPS geosearch")
    ap.add_argument("--lon", type=float, default=None, help="Optional longitude for GPS geosearch")
    ap.add_argument("--limit", type=int, default=10, help="Max results for standalone search")
    args = ap.parse_args()

    if args.query or (args.lat is not None and args.lon is not None):
        res = search_place_photos(query=args.query or "", lat=args.lat, lon=args.lon, limit=args.limit)
        print(json.dumps({"ok": True, "photos": res}, ensure_ascii=False, indent=2))
        return

    if not args.story:
        ap.error("Provide --story <path> or --query <text>")

    story_path = Path(args.story)
    if not story_path.is_absolute():
        story_path = STUDIO_DIR / story_path
    if not story_path.exists():
        print(f"Story file not found: {story_path}", file=sys.stderr)
        sys.exit(1)

    populate_story_photos(story_path, per_beat=max(1, args.per_beat), overwrite=args.overwrite)


if __name__ == "__main__":
    main()
