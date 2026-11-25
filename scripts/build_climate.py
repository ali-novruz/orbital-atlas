"""
Build real scientific raster assets for the Climatology & Biogeography layers:
  1. public/assets/koppen_1991_2020.png  (3600 x 1800, 8-bit indexed: 0=ocean, 1..30=Beck et al. 2023 Köppen-Geiger)
  2. public/assets/biomes_2017.png       (1800 x 900, 8-bit indexed: 0=ocean/water, 1..14=RESOLVE 2017 WWF Biomes, 15=Polar Ice/Rock)

Sources (both CC BY 4.0, downloaded to %TEMP%/orbital_climate_raw — never touches .cache/):
  - Beck et al. (2023), Scientific Data 10, 724: High-resolution (1 km) Köppen-Geiger maps for 1901–2099
    https://figshare.com/articles/dataset/koppen_geiger_tif_zip/21937571
  - Dinerstein et al. (2017), BioScience 67(6): RESOLVE Ecoregions 2017 (WWF Terrestrial Biomes)
    https://storage.googleapis.com/teow2016/Ecoregions2017.zip

Run: python -P -E scripts/build_climate.py
"""
from __future__ import annotations

import io
import os
import struct
import tempfile
import urllib.request
import zipfile
import numpy as np
from PIL import Image, ImageDraw

RAW_DIR = os.path.join(tempfile.gettempdir(), "orbital_climate_raw")
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "assets")

KOPPEN_URL = "https://ndownloader.figshare.com/files/42602809"
ECOREGIONS_URL = "https://storage.googleapis.com/teow2016/Ecoregions2017.zip"

KOPPEN_CODES = {
    0: "Ocean",
    1: "Af", 2: "Am", 3: "Aw",
    4: "BWh", 5: "BWk", 6: "BSh", 7: "BSk",
    8: "Csa", 9: "Csb", 10: "Csc",
    11: "Cwa", 12: "Cwb", 13: "Cwc",
    14: "Cfa", 15: "Cfb", 16: "Cfc",
    17: "Dsa", 18: "Dsb", 19: "Dsc", 20: "Dsd",
    21: "Dwa", 22: "Dwb", 23: "Dwc", 24: "Dwd",
    25: "Dfa", 26: "Dfb", 27: "Dfc", 28: "Dfd",
    29: "ET", 30: "EF",
}

BIOME_NAMES = {
    0: "Ocean / Water",
    1: "Tropical Moist Forest",
    2: "Tropical Dry Forest",
    3: "Tropical Conifer Forest",
    4: "Temperate Broadleaf & Mixed Forest",
    5: "Temperate Conifer Forest",
    6: "Boreal Forest / Taiga",
    7: "Tropical Savanna & Grasslands",
    8: "Temperate Steppe & Grasslands",
    9: "Flooded Grasslands & Wetlands",
    10: "Montane / Alpine",
    11: "Tundra",
    12: "Mediterranean",
    13: "Desert & Xeric Shrubland",
    14: "Mangroves",
    15: "Polar Ice & Glacial Rock",
}


def ensure_download(filename: str, url: str) -> str:
    os.makedirs(RAW_DIR, exist_ok=True)
    dst = os.path.join(RAW_DIR, filename)
    if os.path.exists(dst) and os.path.getsize(dst) > 10_000_000:
        return dst
    print(f"Downloading {filename} ...")
    req = urllib.request.Request(url, headers={"User-Agent": "OrbitalAtlas/1.0"})
    with urllib.request.urlopen(req, timeout=180) as r, open(dst, "wb") as f:
        while True:
            chunk = r.read(1024 * 1024)
            if not chunk:
                break
            f.write(chunk)
    return dst


def build_koppen() -> np.ndarray:
    zpath = ensure_download("koppen_geiger_tif.zip", KOPPEN_URL)
    with zipfile.ZipFile(zpath) as z:
        tif_bytes = z.read("1991_2020/koppen_geiger_0p1.tif")
    img = Image.open(io.BytesIO(tif_bytes))
    arr = np.array(img, dtype=np.uint8)
    assert arr.shape == (1800, 3600), f"Unexpected Koppen shape: {arr.shape}"
    # Clamp any unexpected values > 30 to 0
    arr = np.where(arr <= 30, arr, 0).astype(np.uint8)
    out_path = os.path.join(OUT_DIR, "koppen_1991_2020.png")
    Image.fromarray(arr, mode="L").save(out_path, format="PNG", optimize=True, compress_level=9)
    print(f"Wrote {out_path} ({os.path.getsize(out_path):,} bytes), unique classes: {len(np.unique(arr)) - 1}")
    return arr


def ring_signed_area(pts: list[tuple[float, float]]) -> float:
    """Shoelace area in geographic (lon, lat). In ESRI Shapefiles, CW (area < 0) = outer shell, CCW (area > 0) = hole."""
    s = 0.0
    n = len(pts)
    for i in range(n - 1):
        x1, y1 = pts[i]
        x2, y2 = pts[i + 1]
        s += x1 * y2 - x2 * y1
    return 0.5 * s


def build_biomes(koppen_arr: np.ndarray) -> np.ndarray:
    zpath = ensure_download("Ecoregions2017.zip", ECOREGIONS_URL)
    W, H = 1800, 900  # 0.2 deg equirectangular grid
    out = np.zeros((H, W), dtype=np.uint8)

    with zipfile.ZipFile(zpath) as z:
        dbf = z.read("Ecoregions2017.dbf")
        shp = z.read("Ecoregions2017.shp")

    # Parse DBF biome numbers
    nrec, hdr_len, rec_len = struct.unpack("<IHH", dbf[4:12])
    fields = []
    pos = 32
    while dbf[pos] != 0x0D:
        name = dbf[pos : pos + 11].split(b"\x00")[0].decode("ascii", "replace")
        ftype = chr(dbf[pos + 11])
        flen = dbf[pos + 16]
        fields.append((name, ftype, flen))
        pos += 32

    rec_biomes: list[int] = []
    rec_names: list[str] = []
    for i in range(nrec):
        off = hdr_len + i * rec_len + 1
        row = {}
        for name, _, flen in fields:
            row[name] = dbf[off : off + flen].decode("utf-8", "replace").strip()
            off += flen
        bn_raw = float(row["BIOME_NUM"]) if row.get("BIOME_NUM") else 0.0
        bn = int(round(bn_raw))
        if bn in (98, 99):
            bn = 15  # Rock & Ice / Inland water handled below
        elif bn < 1 or bn > 14:
            bn = 0
        rec_biomes.append(bn)
        rec_names.append(row.get("ECO_NAME", ""))

    # Parse SHP polygons (header is 100 bytes)
    offset = 100
    shp_len = len(shp)
    rec_idx = 0
    drawn = 0
    # Draw larger biomes first, then smaller/mangroves/montane on top so narrow coastal/mountain zones survive at 0.2 deg.
    features: list[tuple[float, int, list[list[tuple[float, float]]], tuple[float, float, float, float]]] = []

    while offset < shp_len:
        _rec_num, content_words = struct.unpack(">II", shp[offset : offset + 8])
        offset += 8
        rec_end = offset + content_words * 2
        shape_type = struct.unpack("<I", shp[offset : offset + 4])[0]
        biome_id = rec_biomes[rec_idx] if rec_idx < len(rec_biomes) else 0
        eco_name = rec_names[rec_idx] if rec_idx < len(rec_names) else ""
        rec_idx += 1

        if shape_type == 5 and biome_id > 0:  # Polygon
            xmin, ymin, xmax, ymax, num_parts, num_points = struct.unpack("<ddddII", shp[offset + 4 : offset + 44])
            parts = list(struct.unpack(f"<{num_parts}I", shp[offset + 44 : offset + 44 + 4 * num_parts]))
            pts_off = offset + 44 + 4 * num_parts
            raw_pts = struct.unpack(f"<{num_points * 2}d", shp[pts_off : pts_off + 16 * num_points])
            rings: list[list[tuple[float, float]]] = []
            for p_i in range(num_parts):
                start = parts[p_i]
                end = parts[p_i + 1] if p_i + 1 < num_parts else num_points
                ring = [(raw_pts[2 * k], raw_pts[2 * k + 1]) for k in range(start, end)]
                if len(ring) >= 3:
                    rings.append(ring)
            # Mark Rock & Ice explicitly if eco_name mentions Rock and Ice
            if "rock and ice" in eco_name.lower() or "ice sheet" in eco_name.lower():
                biome_id = 15
            bbox_area = max(0.0, (xmax - xmin) * (ymax - ymin))
            # Priority: draw broad biomes first, narrow specialized biomes (mangroves=14, flooded=9, montane=10) slightly later
            prio = bbox_area * (0.05 if biome_id in (14, 9) else 0.35 if biome_id == 10 else 1.0)
            features.append((prio, biome_id, rings, (xmin, ymin, xmax, ymax)))
        offset = rec_end

    # Sort descending by priority area so small/montane/mangrove polygons aren't overwritten by surrounding broad biomes
    features.sort(key=lambda x: -x[0])

    for _, biome_id, rings, (xmin, ymin, xmax, ymax) in features:
        x0 = max(0, int(np.floor((xmin + 180.0) / 360.0 * W)) - 1)
        x1 = min(W, int(np.ceil((xmax + 180.0) / 360.0 * W)) + 1)
        y0 = max(0, int(np.floor((90.0 - ymax) / 180.0 * H)) - 1)
        y1 = min(H, int(np.ceil((90.0 - ymin) / 180.0 * H)) + 1)
        bw, bh = x1 - x0, y1 - y0
        if bw <= 0 or bh <= 0:
            continue
        mask_img = Image.new("L", (bw, bh), 0)
        draw = ImageDraw.Draw(mask_img)
        outers = []
        holes = []
        for ring in rings:
            a = ring_signed_area(ring)
            if a <= 0:
                outers.append(ring)
            else:
                holes.append(ring)
        for ring in outers:
            px = [((lon + 180.0) / 360.0 * W - x0, (90.0 - lat) / 180.0 * H - y0) for lon, lat in ring]
            draw.polygon(px, fill=255)
        for ring in holes:
            px = [((lon + 180.0) / 360.0 * W - x0, (90.0 - lat) / 180.0 * H - y0) for lon, lat in ring]
            draw.polygon(px, fill=0)
        m = np.array(mask_img, dtype=np.uint8) > 127
        sub = out[y0:y1, x0:x1]
        sub[m] = biome_id
        drawn += 1

    # Fill Polar Ice (15) for Greenland / Antarctica where Köppen EF (30) is land but RESOLVE has 0 (Rock & Ice omitted)
    kop_lo = koppen_arr[::2, ::2]
    ice_fill = (out == 0) & (kop_lo == 30)
    out[ice_fill] = 15
    # Also fill tiny coastal tundra/glacier cells where Koppen ET=29 is land & out==0
    tundra_fill = (out == 0) & (kop_lo == 29)
    out[tundra_fill] = 11

    out_path = os.path.join(OUT_DIR, "biomes_2017.png")
    Image.fromarray(out, mode="L").save(out_path, format="PNG", optimize=True, compress_level=9)
    vals, counts = np.unique(out, return_counts=True)
    print(f"Wrote {out_path} ({os.path.getsize(out_path):,} bytes), drawn {drawn} ecoregions")
    for v, c in zip(vals, counts):
        print(f"  biome {v:2d} ({BIOME_NAMES.get(int(v), '?'):35s}): {c:7d} px")
    return out


def sample(arr: np.ndarray, lat: float, lon: float) -> int:
    h, w = arr.shape
    x = int(np.clip((lon + 180.0) / 360.0 * w, 0, w - 1))
    y = int(np.clip((90.0 - lat) / 180.0 * h, 0, h - 1))
    return int(arr[y, x])


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    kop = build_koppen()
    bio = build_biomes(kop)
    spots = [
        ("Baku (AZ)", 40.41, 49.87),
        ("Manaus / Amazon", -3.12, -60.02),
        ("Tamanrasset / Sahara", 22.79, 5.53),
        ("Rome / Mediterranean", 41.90, 12.50),
        ("Mumbai / Monsoon", 19.08, 72.88),
        ("Nairobi / Savanna", -1.29, 36.82),
        ("Astana / Steppe", 51.16, 71.47),
        ("Yakutsk / Taiga", 62.03, 129.73),
        ("Utqiagvik / Tundra", 71.29, -156.79),
        ("Lhasa / Alpine Tibet", 29.65, 91.10),
        ("Summit Camp / Greenland", 72.58, -38.46),
        ("London / Oceanic", 51.51, -0.13),
    ]
    print("\nSpot-check verification:")
    for name, lat, lon in spots:
        k = sample(kop, lat, lon)
        b = sample(bio, lat, lon)
        print(f"  {name:26s} ({lat:6.2f}, {lon:7.2f}) -> Koppen={KOPPEN_CODES[k]:4s} ({k:2d}) | Biome={BIOME_NAMES[b]} ({b})")


if __name__ == "__main__":
    main()
