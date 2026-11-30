"""
nepal_studio/build_nepal_data.py

Builds the reusable master Nepal geographical dataset inside `nepal_studio/nepal_data/`:
  1. nepal_districts_enriched.geojson  — all 77 districts with Nepali/English names,
     province_id, belt (himal/pahad/terai), touches_china, touches_india, touches_both,
     centroid [lon, lat], and normalized `key`.
  2. nepal_provinces.geojson           — all 7 provinces with Nepali names & jewel colors.
  3. nepal_mountains.json              — 14 iconic Nepal peaks (all eight 8000m+ peaks + classics).
  4. nepal_places.json                 — major cities, towns, landmarks (Jiri, Birgunj, Dharan,
     Ridi, Koshi Tappu, Namche, Pokhara, Kathmandu, Lumbini, etc.) + Koshi River polyline.
  5. nepal_extremes.json               — border & geographic superlatives (China+India districts,
     northernmost/southernmost/easternmost/westernmost, largest/smallest).

Run once:
    python nepal_studio/build_nepal_data.py
"""

import json
import os
import re
import sys
from typing import Any, Dict, List, Tuple

import requests

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "nepal_data")
os.makedirs(DATA_DIR, exist_ok=True)

DISTRICTS_URLS = [
    "https://raw.githubusercontent.com/mesaugat/geoJSON-Nepal/master/nepal-districts-new.geojson",
    "https://raw.githubusercontent.com/Acesmndr/nepal-geojson/master/generated-geojson/nepal-with-districts-acesmndr.geojson",
]
PROVINCES_URLS = [
    "https://raw.githubusercontent.com/mesaugat/geoJSON-Nepal/master/nepal-states.geojson",
]

# Official 15 districts bordering China (Tibet Autonomous Region)
CHINA_BORDER_DISTRICTS = {
    "taplejung", "sankhuwasabha", "solukhumbu", "dolakha", "sindhupalchok",
    "rasuwa", "dhading", "gorkha", "manang", "mustang",
    "dolpa", "mugu", "humla", "bajhang", "darchula",
}

# Official 27 districts bordering India
INDIA_BORDER_DISTRICTS = {
    "taplejung", "panchthar", "ilam", "jhapa", "morang", "sunsari",
    "saptari", "siraha", "dhanusha", "mahottari", "sarlahi", "rautahat", "bara", "parsa",
    "chitwan", "nawalparasi_east", "nawalparasi_west", "rupandehi", "kapilvastu",
    "dang", "banke", "bardiya", "kailali", "kanchanpur", "dadeldhura", "baitadi", "darchula",
}

# Only 2 districts in Nepal border BOTH China and India!
BOTH_CHINA_INDIA = CHINA_BORDER_DISTRICTS & INDIA_BORDER_DISTRICTS  # taplejung, darchula

# Ecological belts
HIMAL_DISTRICTS = {
    "taplejung", "sankhuwasabha", "solukhumbu", "dolakha", "sindhupalchok", "rasuwa",
    "gorkha", "manang", "mustang", "dolpa", "jumla", "kalikot", "mugu", "humla",
    "bajura", "bajhang", "darchula", "rukum_east", "myagdi", "dhading", "ramechhap",
}
TERAI_DISTRICTS = {
    "jhapa", "morang", "sunsari", "saptari", "siraha", "dhanusha", "mahottari",
    "sarlahi", "rautahat", "bara", "parsa", "chitwan", "nawalparasi_east",
    "nawalparasi_west", "rupandehi", "kapilvastu", "dang", "banke", "bardiya",
    "kailali", "kanchanpur",
}

# Canonical key aliases matching GeoJSON DISTRICT names across sources
KEY_ALIASES = {
    "nawalparasi_w": "nawalparasi_west",
    "nawalparasiwest": "nawalparasi_west",
    "nawalparasi_west": "nawalparasi_west",
    "parasi": "nawalparasi_west",
    "nawalparasi_e": "nawalparasi_east",
    "nawalparasieast": "nawalparasi_east",
    "nawalparasi_east": "nawalparasi_east",
    "nawalpur": "nawalparasi_east",
    "rukum_e": "rukum_east",
    "rukumeast": "rukum_east",
    "eastern_rukum": "rukum_east",
    "rukum_w": "rukum_west",
    "rukumwest": "rukum_west",
    "western_rukum": "rukum_west",
    "kavrepalanchowk": "kavrepalanchok",
    "kavre": "kavrepalanchok",
    "sindhupalchowk": "sindhupalchok",
    "makawanpur": "makwanpur",
    "terhathum": "terhathum",
    "tehrathum": "terhathum",
    "dhanusa": "dhanusha",
    "kapilbastu": "kapilvastu",
    "tanahu": "tanahun",
    "illam": "ilam",
    "sankhuwasava": "sankhuwasabha",
    "pachthar": "panchthar",
    "chitawan": "chitwan",
    "rauthat": "rautahat",
    "mahotari": "mahottari",
    "udaypur": "udayapur",
    "okhaldunga": "okhaldhunga",
    "khotang": "khotang",
    "bhojpur": "bhojpur",
    "dhankuta": "dhankuta",
    "solukhumbu": "solukhumbu",
    "lalitpur": "lalitpur",
    "bhaktapur": "bhaktapur",
    "kathmandu": "kathmandu",
    "nuwakot": "nuwakot",
    "dhading": "dhading",
    "sindhuli": "sindhuli",
    "ramechhap": "ramechhap",
    "dolakha": "dolakha",
    "rasuwa": "rasuwa",
    "kaski": "kaski",
    "lamjung": "lamjung",
    "syangja": "syangja",
    "gorkha": "gorkha",
    "manang": "manang",
    "mustang": "mustang",
    "myagdi": "myagdi",
    "baglung": "baglung",
    "parbat": "parbat",
    "palpa": "palpa",
    "gulmi": "gulmi",
    "arghakhanchi": "arghakhanchi",
    "pyuthan": "pyuthan",
    "rolpa": "rolpa",
    "salyan": "salyan",
    "surkhet": "surkhet",
    "dailekh": "dailekh",
    "jajarkot": "jajarkot",
    "dolpa": "dolpa",
    "jumla": "jumla",
    "kalikot": "kalikot",
    "mugu": "mugu",
    "humla": "humla",
    "bajura": "bajura",
    "bajhang": "bajhang",
    "achham": "achham",
    "doti": "doti",
    "kailali": "kailali",
    "kanchanpur": "kanchanpur",
    "dadeldhura": "dadeldhura",
    "baitadi": "baitadi",
    "darchula": "darchula",
}


def _norm_key(raw: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", (raw or "").strip().lower()).strip("_")
    return KEY_ALIASES.get(s, s)


def _fetch_json(urls: List[str], label: str) -> Dict[str, Any]:
    last_err = None
    for url in urls:
        try:
            print(f"🌐 Downloading {label} from {url} ...")
            r = requests.get(url, timeout=45)
            r.raise_for_status()
            return r.json()
        except Exception as e:
            last_err = e
    raise RuntimeError(f"Failed to download {label}: {last_err}")


def _compute_geometry_centroid(geom: Dict[str, Any]) -> Tuple[float, float]:
    gtype = geom.get("type")
    coords = geom.get("coordinates") or []
    pts: List[Tuple[float, float]] = []
    if gtype == "Polygon":
        if coords:
            pts = [(float(p[0]), float(p[1])) for p in coords[0]]
    elif gtype == "MultiPolygon":
        # Use largest outer ring for centroid
        best_ring: List[Tuple[float, float]] = []
        for poly in coords:
            if poly and len(poly[0]) > len(best_ring):
                best_ring = [(float(p[0]), float(p[1])) for p in poly[0]]
        pts = best_ring
    if not pts:
        return (84.12, 28.39)
    lon = sum(p[0] for p in pts) / len(pts)
    lat = sum(p[1] for p in pts) / len(pts)
    return (round(lon, 5), round(lat, 5))


def _load_nepalmap_metadata() -> Dict[str, Dict[str, Any]]:
    """Pulls clean Nepali names & province IDs from existing nepalmap.py PROVINCES_SPEC."""
    parent = os.path.dirname(BASE_DIR)
    if parent not in sys.path:
        sys.path.insert(0, parent)
    import nepalmap

    lookup: Dict[str, Dict[str, Any]] = {}
    for prov in nepalmap.PROVINCES_SPEC:
        pid = prov["id"]
        pname_ne = prov["name_ne"]
        for d in prov["districts"]:
            lookup[d["key"]] = {
                "key": d["key"],
                "ne": d["ne"],
                "province_id": pid,
                "province_ne": pname_ne,
                "fill_rgb": prov["fill_rgb"],
            }
    return lookup


def build_all():
    dist_meta = _load_nepalmap_metadata()

    # 1. Enriched 77 Districts GeoJSON
    raw_dist = _fetch_json(DISTRICTS_URLS, "Nepal 77 Districts GeoJSON")
    enriched_features = []
    matched_keys = set()
    for feat in raw_dist.get("features", []):
        props = dict(feat.get("properties") or {})
        raw_name = (
            props.get("DISTRICT")
            or props.get("DIST_EN")
            or props.get("name")
            or props.get("NAME")
            or ""
        )
        key = _norm_key(str(raw_name))
        meta = dist_meta.get(key, {})
        clon, clat = _compute_geometry_centroid(feat.get("geometry") or {})
        belt = "himal" if key in HIMAL_DISTRICTS else ("terai" if key in TERAI_DISTRICTS else "pahad")
        touches_china = key in CHINA_BORDER_DISTRICTS
        touches_india = key in INDIA_BORDER_DISTRICTS
        enriched_props = {
            "key": key,
            "en": str(raw_name).title(),
            "ne": meta.get("ne") or str(raw_name).title(),
            "province_id": int(meta.get("province_id") or props.get("PROVINCE") or 0),
            "province_ne": meta.get("province_ne") or "",
            "belt": belt,
            "touches_china": touches_china,
            "touches_india": touches_india,
            "touches_both": (touches_china and touches_india),
            "centroid_lon": clon,
            "centroid_lat": clat,
        }
        enriched_features.append({
            "type": "Feature",
            "properties": enriched_props,
            "geometry": feat["geometry"],
        })
        matched_keys.add(key)

    out_dist = os.path.join(DATA_DIR, "nepal_districts_enriched.geojson")
    with open(out_dist, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": enriched_features}, f, ensure_ascii=False)
    print(f"✅ Saved {len(enriched_features)} enriched districts -> {out_dist}")

    # 2. Provinces GeoJSON
    raw_prov = _fetch_json(PROVINCES_URLS, "Nepal 7 Provinces GeoJSON")
    out_prov = os.path.join(DATA_DIR, "nepal_provinces.geojson")
    with open(out_prov, "w", encoding="utf-8") as f:
        json.dump(raw_prov, f, ensure_ascii=False)
    print(f"✅ Saved {len(raw_prov.get('features', []))} provinces -> {out_prov}")

    # 3. Iconic Nepal Mountains (14 peaks including all eight 8,000m+ peaks!)
    mountains = [
        {"key": "everest", "ne": "सगरमाथा", "en": "Mount Everest", "elev_m": 8848.86, "lon": 86.9250, "lat": 27.9881, "district": "solukhumbu"},
        {"key": "kanchenjunga", "ne": "कञ्चनजङ्घा", "en": "Kanchenjunga", "elev_m": 8586, "lon": 88.1475, "lat": 27.7025, "district": "taplejung"},
        {"key": "lhotse", "ne": "ल्होत्से", "en": "Lhotse", "elev_m": 8516, "lon": 86.9336, "lat": 27.9617, "district": "solukhumbu"},
        {"key": "makalu", "ne": "मकालु", "en": "Makalu", "elev_m": 8485, "lon": 87.0889, "lat": 27.8897, "district": "sankhuwasabha"},
        {"key": "cho_oyu", "ne": "चो ओयु", "en": "Cho Oyu", "elev_m": 8188, "lon": 86.6608, "lat": 28.0942, "district": "solukhumbu"},
        {"key": "dhaulagiri", "ne": "धौलागिरि", "en": "Dhaulagiri I", "elev_m": 8167, "lon": 83.4931, "lat": 28.6967, "district": "myagdi"},
        {"key": "manaslu", "ne": "मनास्लु", "en": "Manaslu", "elev_m": 8163, "lon": 84.5597, "lat": 28.5497, "district": "gorkha"},
        {"key": "annapurna", "ne": "अन्नपूर्ण", "en": "Annapurna I", "elev_m": 8091, "lon": 83.8203, "lat": 28.5961, "district": "kaski"},
        {"key": "machhapuchhre", "ne": "माछापुच्छ्रे", "en": "Machhapuchhre", "elev_m": 6993, "lon": 83.9492, "lat": 28.4950, "district": "kaski"},
        {"key": "ama_dablam", "ne": "आमा दब्लम", "en": "Ama Dablam", "elev_m": 6812, "lon": 86.8611, "lat": 27.8611, "district": "solukhumbu"},
        {"key": "langtang_lirung", "ne": "लाङटाङ लिरुङ", "en": "Langtang Lirung", "elev_m": 7227, "lon": 85.5158, "lat": 28.2572, "district": "rasuwa"},
        {"key": "api", "ne": "अपी हिमाल", "en": "Api Himal", "elev_m": 7132, "lon": 80.9292, "lat": 30.0042, "district": "darchula"},
        {"key": "saipal", "ne": "सैपाल हिमाल", "en": "Saipal", "elev_m": 7031, "lon": 81.4950, "lat": 29.8908, "district": "bajhang"},
        {"key": "gaurishankar", "ne": "गौरीशङ्कर", "en": "Gaurishankar", "elev_m": 7134, "lon": 86.3358, "lat": 27.9533, "district": "dolakha"},
    ]
    out_mtn = os.path.join(DATA_DIR, "nepal_mountains.json")
    with open(out_mtn, "w", encoding="utf-8") as f:
        json.dump(mountains, f, ensure_ascii=False, indent=2)
    print(f"✅ Saved {len(mountains)} mountains -> {out_mtn}")

    # 4. Key Cities, Towns, Landmarks & Rivers (used for pins & river overlays!)
    places = {
        "cities_and_landmarks": [
            {"key": "kathmandu", "ne": "काठमाडौँ", "en": "Kathmandu", "lon": 85.3240, "lat": 27.7172, "district": "kathmandu"},
            {"key": "pokhara", "ne": "पोखरा", "en": "Pokhara", "lon": 83.9856, "lat": 28.2096, "district": "kaski"},
            {"key": "jiri", "ne": "जिरी", "en": "Jiri", "lon": 86.2305, "lat": 27.6305, "district": "dolakha"},
            {"key": "birgunj", "ne": "वीरगञ्ज", "en": "Birgunj", "lon": 84.8808, "lat": 27.0104, "district": "parsa"},
            {"key": "dharan", "ne": "धरान", "en": "Dharan", "lon": 87.2846, "lat": 26.8126, "district": "sunsari"},
            {"key": "ridi", "ne": "रिडी", "en": "Ridi (Ruru Kshetra)", "lon": 83.4439, "lat": 27.9436, "district": "gulmi"},
            {"key": "koshi_tappu", "ne": "कोशी टप्पु", "en": "Koshi Tappu", "lon": 87.0014, "lat": 26.6478, "district": "sunsari"},
            {"key": "namche", "ne": "नाम्चे बजार", "en": "Namche Bazaar", "lon": 86.7140, "lat": 27.8069, "district": "solukhumbu"},
            {"key": "lumbini", "ne": "लुम्बिनी", "en": "Lumbini", "lon": 83.2757, "lat": 27.4698, "district": "rupandehi"},
            {"key": "janakpur", "ne": "जनकपुर", "en": "Janakpur", "lon": 85.9263, "lat": 26.7288, "district": "dhanusha"},
            {"key": "biratnagar", "ne": "विराटनगर", "en": "Biratnagar", "lon": 87.2718, "lat": 26.4525, "district": "morang"},
            {"key": "bharatpur", "ne": "भरतपुर", "en": "Bharatpur", "lon": 84.4297, "lat": 27.6833, "district": "chitwan"},
            {"key": "nepalgunj", "ne": "नेपालगञ्ज", "en": "Nepalgunj", "lon": 81.6167, "lat": 28.0500, "district": "banke"},
            {"key": "dhangadhi", "ne": "धनगढी", "en": "Dhangadhi", "lon": 80.5898, "lat": 28.6852, "district": "kailali"},
        ],
        "rivers": {
            "koshi": {
                "ne": "कोशी नदी",
                "en": "Saptakoshi River",
                "coordinates": [
                    [87.152, 26.912],
                    [87.155, 26.865],
                    [87.140, 26.815],
                    [87.105, 26.760],
                    [87.055, 26.705],
                    [87.005, 26.645],
                    [86.955, 26.585],
                    [86.925, 26.525],
                    [86.910, 26.460],
                ],
            }
        },
    }
    out_places = os.path.join(DATA_DIR, "nepal_places.json")
    with open(out_places, "w", encoding="utf-8") as f:
        json.dump(places, f, ensure_ascii=False, indent=2)
    print(f"✅ Saved {len(places['cities_and_landmarks'])} places + rivers -> {out_places}")

    # 5. Geographic Superlatives / Extremes (reusable across future Nepal videos!)
    extremes = {
        "border_both_china_and_india": sorted(BOTH_CHINA_INDIA),
        "border_china_only": sorted(CHINA_BORDER_DISTRICTS - BOTH_CHINA_INDIA),
        "border_india_only": sorted(INDIA_BORDER_DISTRICTS - BOTH_CHINA_INDIA),
        "largest_district": {"key": "dolpa", "ne": "डोल्पा", "area_km2": 7889},
        "smallest_district": {"key": "bhaktapur", "ne": "भक्तपुर", "area_km2": 119},
        "northernmost": {"ne": "च्याङ्ला भञ्ज्याङ (हुम्ला)", "district": "humla", "lon": 81.90, "lat": 30.44},
        "southernmost": {"ne": "लोदाबारी (झापा)", "district": "jhapa", "lon": 87.92, "lat": 26.35},
        "easternmost": {"ne": "ओलाङ्चुङ्गोला / च्याङ्थापु (ताप्लेजुङ)", "district": "taplejung", "lon": 88.20, "lat": 27.68},
        "westernmost": {"ne": "दोधारा चाँदनी (कञ्चनपुर)", "district": "kanchanpur", "lon": 80.06, "lat": 28.92},
        "lowest_point": {"ne": "केचना कवल (झापा)", "elev_m": 60, "district": "jhapa", "lon": 87.98, "lat": 26.40},
        "highest_point": {"ne": "सगरमाथा (सोलुखुम्बु)", "elev_m": 8848.86, "district": "solukhumbu", "lon": 86.925, "lat": 27.9881},
    }
    out_ext = os.path.join(DATA_DIR, "nepal_extremes.json")
    with open(out_ext, "w", encoding="utf-8") as f:
        json.dump(extremes, f, ensure_ascii=False, indent=2)
    print(f"✅ Saved geographic extremes -> {out_ext}")


if __name__ == "__main__":
    build_all()
