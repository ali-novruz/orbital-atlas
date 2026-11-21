"""Build ORBITAL ATLAS static assets from raw upstream sources.

Usage:  python -I scripts/build_assets.py <raw_dir> <out_dir>

<raw_dir> must contain (see scripts/fetch_raw.sh):
  day_8k.jpg        NASA GIBS BlueMarble_NextGeneration (8192x4096, EPSG:4326)
  night_8k.jpg      NASA GIBS VIIRS_Black_Marble (8192x4096)
  land_8k.png       NASA GIBS OSM_Land_Water_Map (8192x4096; 75=land, 128=water)
  normal_8k.tif     Solar System Scope 8k_earth_normal_map (CC BY 4.0)
  starmap.raw       NASA SVS Deep Star Maps 2020 8k EXR decoded by ffmpeg to gbrpf32le
  moon_4k.tif       NASA SVS CGI Moon Kit lroc_color_poles_4k
  hyg.csv           HYG database v4.1
  const_lines.json  d3-celestial constellation lines (BSD-3)
  const_names.json  d3-celestial constellation names (BSD-3)
"""
import csv
import json
import math
import os
import sys

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None

raw, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)


def save_pair(im: Image.Image, name: str, quality: int = 90) -> None:
    """Save 8k and 4k variants (renderer picks by MAX_TEXTURE_SIZE)."""
    im.save(os.path.join(out, f"{name}_8k.jpg"), quality=quality, optimize=True, progressive=True)
    im.resize((4096, 2048), Image.LANCZOS).save(
        os.path.join(out, f"{name}_4k.jpg"), quality=quality, optimize=True, progressive=True
    )
    print("wrote", name)


# --- Earth day / night ---------------------------------------------------
save_pair(Image.open(os.path.join(raw, "day_8k.jpg")).convert("RGB"), "earth_day", 92)
# City lights: Black Marble also contains moonlit terrain/snow, which is blue-shifted; artificial light
# (sodium / LED) is warm. Keep only the warm excess so deserts and ice sheets don't glow.
nt = np.asarray(Image.open(os.path.join(raw, "night_8k.jpg")).convert("RGB")).astype(np.float32) / 255.0
warm = np.clip((nt[..., 0] - 0.9 * nt[..., 2]) / 0.2, 0, 1) * nt[..., 0]
lights = Image.fromarray((np.clip(warm, 0, 1) * 255 + 0.5).astype(np.uint8), "L")
save_pair(lights, "earth_lights", 92)

# --- Normal map (Solar System Scope; blue channel is constant, re-normalise) ---
n = np.asarray(Image.open(os.path.join(raw, "normal_8k.tif")).convert("RGB")).astype(np.float32) / 255.0
nx, ny = n[..., 0] * 2 - 1, n[..., 1] * 2 - 1
nz = np.ones_like(nx)
ln = np.sqrt(nx * nx + ny * ny + nz * nz)
nn = np.stack([nx / ln, ny / ln, nz / ln], -1) * 0.5 + 0.5
save_pair(Image.fromarray((nn * 255 + 0.5).astype(np.uint8)), "earth_normal", 92)

# --- Ocean mask (1 = water) ---------------------------------------------
land = np.asarray(Image.open(os.path.join(raw, "land_8k.png")).convert("L")).astype(np.float32)
water = np.clip((land - 75.0) / 53.0, 0, 1)
mask = Image.fromarray((water * 255 + 0.5).astype(np.uint8), "L")
mask.save(os.path.join(out, "earth_ocean_8k.png"), optimize=True)
mask.resize((4096, 2048), Image.LANCZOS).save(os.path.join(out, "earth_ocean_4k.png"), optimize=True)
print("wrote earth_ocean")
# Soft land fraction (for fading the IR cloud deck over cold land without coastline-shaped edges)
from PIL import ImageFilter
soft = Image.eval(mask.resize((2048, 1024), Image.LANCZOS), lambda v: 255 - v).filter(ImageFilter.GaussianBlur(10))
soft.save(os.path.join(out, "earth_landsoft.png"), optimize=True)

# --- Sky (NASA SVS Deep Star Maps 2020, linear float -> sRGB 8-bit) ------
sky = np.fromfile(os.path.join(raw, "starmap.raw"), dtype=np.float32).reshape(3, 4096, 8192)
g, b, r = sky[0], sky[1], sky[2]  # gbrp plane order
rgb = np.stack([r, g, b], -1)
rgb = np.clip(rgb, 0, 1) ** (1 / 2.2)
save_pair(Image.fromarray((rgb * 255 + 0.5).astype(np.uint8)), "sky", 90)

# --- Moon ----------------------------------------------------------------
moon = Image.open(os.path.join(raw, "moon_4k.tif")).convert("RGB")
moon.save(os.path.join(out, "moon_4k.jpg"), quality=90, optimize=True, progressive=True)
print("wrote moon")

# --- Stars (HYG, naked eye) ---------------------------------------------
stars = []
with open(os.path.join(raw, "hyg.csv"), newline="", encoding="utf-8") as f:
    for row in csv.DictReader(f):
        if row["id"] == "0":  # the Sun
            continue
        mag = float(row["mag"])
        if mag > 6.5:
            continue
        ci = float(row["ci"]) if row["ci"] else 0.65
        stars.append(
            [round(float(row["ra"]), 5), round(float(row["dec"]), 4), round(mag, 2), round(ci, 2), row["proper"] or ""]
        )
stars.sort(key=lambda s: s[2])
with open(os.path.join(out, "stars.json"), "w", encoding="utf-8") as f:
    json.dump({"fields": ["raHours", "decDeg", "mag", "bv", "name"], "stars": stars}, f, separators=(",", ":"))
print("wrote stars", len(stars))

# --- Constellations -----------------------------------------------------
lines = json.load(open(os.path.join(raw, "const_lines.json"), encoding="utf-8"))
names = json.load(open(os.path.join(raw, "const_names.json"), encoding="utf-8"))
name_by_id = {ft["id"]: ft["properties"].get("name", ft["id"]) for ft in names["features"]}
pos_by_id = {ft["id"]: ft["geometry"]["coordinates"] for ft in names["features"]}
consts = []
for ft in lines["features"]:
    cid = ft["id"]
    consts.append({
        "id": cid,
        "name": name_by_id.get(cid, cid),
        "label": pos_by_id.get(cid),  # [raDeg(-180..180), decDeg]
        "lines": ft["geometry"]["coordinates"],  # [[ [raDeg, decDeg], ...], ...]
    })
with open(os.path.join(out, "constellations.json"), "w", encoding="utf-8") as f:
    json.dump(consts, f, separators=(",", ":"))
print("wrote constellations", len(consts))
