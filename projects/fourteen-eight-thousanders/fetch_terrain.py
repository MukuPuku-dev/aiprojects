"""Download Copernicus GLO-30 DEM (AWS open data, no login) + Sentinel-2 L2A true colour
(Earth Search STAC, no login) for a ~24 km square around each peak -> terrain/<rank>.npz"""
import sys, math, numpy as np, rasterio, requests
from rasterio.merge import merge
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from peaks import PEAKS

HALF_KM, N = 12, 768                     # 24 km box, 768x768 mesh (~31 m/vertex)

def tile_url(lat, lon):
    la, lo = math.floor(lat), math.floor(lon)
    n = f"Copernicus_DSM_COG_10_{'N' if la>=0 else 'S'}{abs(la):02d}_00_{'E' if lo>=0 else 'W'}{abs(lo):03d}_00_DEM"
    return f"https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif"

def bbox(lat, lon):
    dlat = HALF_KM / 111.0; dlon = HALF_KM / (111.0 * math.cos(math.radians(lat)))
    return lon - dlon, lat - dlat, lon + dlon, lat + dlat

def get_dem(lat, lon):
    w, s, e, n = bbox(lat, lon)
    tiles = {tile_url(la, lo) for la in (math.floor(s), math.floor(n)) for lo in (math.floor(w), math.floor(e))}
    srcs = [rasterio.open(u) for u in tiles]
    arr, tr = merge(srcs, bounds=(w, s, e, n), res=(n - s) / N, resampling=Resampling.bilinear)
    return arr[0][:N, :N].astype("float32")

def get_s2(lat, lon):
    w, s, e, n = bbox(lat, lon)
    q = {"collections": ["sentinel-2-l2a"], "bbox": [lon-.01, lat-.01, lon+.01, lat+.01], "limit": 12,
         "query": {"eo:cloud_cover": {"lt": 8}}, "sortby": [{"field": "properties.eo:cloud_cover", "direction": "asc"}]}
    r = requests.post("https://earth-search.aws.element84.com/v1/search", json=q, timeout=60).json()
    for f in r.get("features", []):
        try:
            with rasterio.open(f["assets"]["visual"]["href"]) as src, \
                 WarpedVRT(src, crs="EPSG:4326", resampling=Resampling.bilinear) as v:
                win = rasterio.windows.from_bounds(w, s, e, n, v.transform)
                img = v.read([1, 2, 3], window=win, out_shape=(3, 2048, 2048), resampling=Resampling.bilinear)
            if img.mean() > 5: return np.moveaxis(img, 0, -1).astype("uint8"), f["id"]
        except Exception as ex: print("  skip scene", f["id"], ex)
    return None, None

if __name__ == "__main__":
    import os; os.makedirs("terrain", exist_ok=True)
    for rank, (name, lat, lon, *_ ) in PEAKS.items():
        print(rank, name)
        dem = get_dem(lat, lon); rgb, sid = get_s2(lat, lon)
        np.savez_compressed(f"terrain/{rank}.npz", dem=dem, rgb=rgb if rgb is not None else np.zeros((1,1,3),"uint8"),
                            km=2*HALF_KM, scene=str(sid))
