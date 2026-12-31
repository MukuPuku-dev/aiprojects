"""Fetch Nepal national park boundary polygons from OpenStreetMap (Nominatim)
and save them to nepal_data/nepal_national_parks.geojson.

Each feature gets a `key` property matching the beat `highlight_parks` values
used in story JSONs (e.g. stories/ep07_national_parks_districts.json).

Usage:  python tools_fetch_national_parks.py
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "nepal_data", "nepal_national_parks.geojson")
UA = "nepal-map-studio/1.0 (personal educational video project)"

# key -> list of search queries to try (first hit with polygon geometry wins)
PARKS = {
    "makalu_barun": ["Makalu Barun National Park"],
    "sagarmatha": ["Sagarmatha National Park"],
    "langtang": ["Langtang National Park"],
    "shivapuri_nagarjun": ["Shivapuri Nagarjun National Park", "Shivapuri National Park"],
    "parsa": ["Parsa National Park", "Parsa Wildlife Reserve"],
    "chitwan": ["Chitwan National Park"],
    "shey_phoksundo": ["Shey Phoksundo National Park"],
    # chhayanath: not in OSM yet (declared 2082 B.S.) -> derived below as the
    # Mugu-district part of Shey Phoksundo; Shey Phoksundo keeps the rest.
    "rara": ["Rara National Park"],
    "banke": ["Banke National Park"],
    "bardiya": ["Bardiya National Park", "Bardia National Park"],
    "khaptad": ["Khaptad National Park"],
    "shuklaphanta": ["शुक्लाफाँटा", "Shuklaphanta National Park", "Suklaphanta National Park"],
}


def search(q):
    params = {
        "q": q,
        "countrycodes": "np",
        "format": "jsonv2",
        "polygon_geojson": "1",
        "polygon_threshold": "0.0004",  # light simplification (~40 m)
        "limit": "5",
    }
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def main():
    features, missing = [], []
    for key, queries in PARKS.items():
        hit = None
        for q in queries:
            try:
                res = search(q)
            except Exception as e:  # noqa
                print(f"  ! {q}: {e}")
                res = []
            time.sleep(1.1)  # Nominatim usage policy: max 1 req/sec
            for r in res:
                g = r.get("geojson") or {}
                ok_cat = r.get("category") in ("boundary", "leisure") and r.get("type") in (
                    "national_park", "protected_area", "nature_reserve")
                if ok_cat and g.get("type") in ("Polygon", "MultiPolygon"):
                    hit = (q, r)
                    break
            if hit:
                break
        if not hit:
            print(f"[MISSING] {key}")
            missing.append(key)
            continue
        q, r = hit
        print(f"[OK] {key:20s} <- {r.get('display_name')} ({r.get('category')}/{r.get('type')}, {r['geojson']['type']})")
        features.append({
            "type": "Feature",
            "properties": {"key": key, "name": r.get("name") or q, "osm_id": f"{r.get('osm_type')}/{r.get('osm_id')}"},
            "geometry": r["geojson"],
        })
    # --- Derive Chhayanath = Shey Phoksundo ∩ Mugu district (needs shapely) ---
    try:
        from shapely.geometry import shape, mapping
        with open(os.path.join(HERE, "nepal_data", "nepal_districts_enriched.geojson"), encoding="utf-8") as f:
            dist = json.load(f)
        mugu = next(shape(d["geometry"]) for d in dist["features"] if d["properties"].get("key") == "mugu").buffer(0)
        shey = next(ft for ft in features if ft["properties"]["key"] == "shey_phoksundo")
        shey_geom = shape(shey["geometry"]).buffer(0)
        chh = shey_geom.intersection(mugu)
        if chh.area > 0.001:
            # drop sliver artefacts from boundary mismatches
            rest = shey_geom.difference(mugu)
            if rest.geom_type == "MultiPolygon":
                rest = max(rest.geoms, key=lambda g: g.area)
            if chh.geom_type == "MultiPolygon":
                chh = max(chh.geoms, key=lambda g: g.area)
            elif chh.geom_type == "GeometryCollection":
                chh = max((g for g in chh.geoms if g.area > 0), key=lambda g: g.area)
            shey["geometry"] = mapping(rest)
            features.append({
                "type": "Feature",
                "properties": {"key": "chhayanath", "name": "Chhayanath National Park (derived: Shey Phoksundo ∩ Mugu)"},
                "geometry": mapping(chh),
            })
            print(f"[DERIVED] chhayanath (area {chh.area:.4f} deg²), shey_phoksundo trimmed")
            if "chhayanath" in missing:
                missing.remove("chhayanath")
        else:
            print("[WARN] Shey Phoksundo does not overlap Mugu; chhayanath not derived")
    except Exception as e:  # noqa
        print(f"[WARN] chhayanath derivation failed: {e}")

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": features}, f, ensure_ascii=False)
    print(f"\nSaved {len(features)} parks -> {OUT}")
    if missing:
        print("Missing:", ", ".join(missing))
    return 0


if __name__ == "__main__":
    sys.exit(main())
