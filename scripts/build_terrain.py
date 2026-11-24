"""Build the terrain (elevation + bathymetry) assets from NOAA NCEI ETOPO 2022.

Usage:  python -I scripts/build_terrain.py <chunk_dir> <out_dir>

<chunk_dir> holds c00.bin … c39.bin, OPeNDAP binary (.dods) responses of
  https://www.ngdc.noaa.gov/thredds/dodsC/global/ETOPO2022/60s/60s_surface_elev_netcdf/ETOPO_2022_v1_60s_N90W180_surface.nc
  z.z[s:3:s+267][1:3:21598] with s = 1 + 270 k   (every 3rd 60" cell = 3 arc-min, 7200 x 3600, south row first)
fetched with:  .dods?z.z%5B<s>:3:<s+267>%5D%5B1:3:21598%5D

Writes:
  earth_height_hi.bin  7200x3600   gzip( 'ETP1' u16 w, u16 h, u32 0 | int16 metres, row-delta coded ), south row first
  earth_height_lo.bin  3600x1800   same format (for GPUs with MAX_TEXTURE_SIZE < 8192)
  earth_height_patches.bin        full-resolution (1 arc-min) atlas for the high ranges people fly over:
                                   Himalaya-Tibet, Caucasus, Alps, Andes ('ETPP' header, see write_patches)
  earth_lift.png       1024x512    8-bit, max-dilated + blurred land height (0..9000 m), north row first:
                                   marker / cloud lift so nothing sinks into the exaggerated mountains

<chunk_dir>/patch/<name>_NNN.bin  1-arc-min OPeNDAP blocks z.z[r:1:r+119][c0:1:c1-1] for each PATCHES entry
"""
import gzip
import os
import struct
import sys

import numpy as np
from PIL import Image, ImageFilter

src, out = sys.argv[1], sys.argv[2]
W, H = 7200, 3600

rows = []
for k in range(40):
    raw = open(os.path.join(src, f"c{k:02d}.bin"), "rb").read()
    i = raw.index(b"\nData:\n") + len(b"\nData:\n")
    n1, n2 = struct.unpack(">II", raw[i : i + 8])
    assert n1 == n2 == 90 * W, (k, n1, n2)
    a = np.frombuffer(raw, dtype=">f4", count=n1, offset=i + 8).reshape(90, W)
    rows.append(a.astype(np.float32))
z = np.concatenate(rows, 0)  # (3600, 7200), row 0 = southernmost (lat -89.975), col 0 = lon -179.975
assert z.shape == (H, W)
assert np.isfinite(z).all()


def at(lat, lon):
    r = int(round((lat + 89.975) / 0.05))
    c = int(round((lon + 179.975) / 0.05))
    return z[r, c]


def box(lat0, lat1, lon0, lon1):
    r0, r1 = int((lat0 + 90) / 0.05), int((lat1 + 90) / 0.05)
    c0, c1 = int((lon0 + 180) / 0.05), int((lon1 + 180) / 0.05)
    return z[r0:r1, c0:c1]


print(f"range {z.min():.0f} .. {z.max():.0f} m, land {100 * (z > 0).mean():.1f}%")
checks = {
    "Everest region max (27.5-28.5N, 86-88E)": box(27.5, 28.5, 86, 88).max(),
    "Elbrus region max (43-43.7N, 42-43E)": box(43, 43.7, 42, 43).max(),
    "Mont Blanc region max (45.6-46N, 6.6-7.2E)": box(45.6, 46, 6.6, 7.2).max(),
    "Aconcagua region max (32.4-32.9S, 70.2-69.8W)": box(-32.9, -32.4, -70.2, -69.8).max(),
    "Mariana Trench min (10.5-12.5N, 141-143.5E)": box(10.5, 12.5, 141, 143.5).min(),
    "Caspian Sea surface (Baku offshore 40.0N 50.5E)": at(40.0, 50.5),
    "Mid-Pacific (0N 160W)": at(0.0, -160.0),
    "Baku (40.41N 49.87E)": at(40.41, 49.87),
}
for k, v in checks.items():
    print(f"  {k}: {v:.0f} m")
# 3-arc-minute point samples undershoot single summits (Everest 8849 m -> ~7.7 km cell), so the bounds are loose
# but still pin the geography (wrong axis order / flipped rows would fail every one of these).
assert 7300 < checks["Everest region max (27.5-28.5N, 86-88E)"] < 8900
assert 3800 < checks["Elbrus region max (43-43.7N, 42-43E)"] < 5700
assert 3600 < checks["Mont Blanc region max (45.6-46N, 6.6-7.2E)"] < 4850
assert 5300 < checks["Aconcagua region max (32.4-32.9S, 70.2-69.8W)"] < 7000
assert checks["Mariana Trench min (10.5-12.5N, 141-143.5E)"] < -9500
assert 0 < checks["Baku (40.41N 49.87E)"] < 200
assert checks["Mid-Pacific (0N 160W)"] < -3000

# int16 metres; ocean floor quantised to 50 m (only used for shallow-water tint) to help compression.
q = np.where(z < 0, np.round(z / 50) * 50, np.round(z)).astype(np.int32)
q = np.clip(q, -32768, 32767).astype(np.int16)


def write_height(a: np.ndarray, name: str):
    h, w = a.shape
    d = a.astype(np.int32)
    delta = np.empty_like(d)
    delta[:, 0] = d[:, 0]
    delta[:, 1:] = d[:, 1:] - d[:, :-1]
    payload = struct.pack("<4sHHI", b"ETP1", w, h, 0) + delta.astype(np.int16).tobytes()
    with open(os.path.join(out, name), "wb") as f:
        f.write(gzip.compress(payload, 9))
    print(f"wrote {name} {w}x{h} {os.path.getsize(os.path.join(out, name)) / 1e6:.1f} MB")


write_height(q, "earth_height_hi.bin")
lo = z.reshape(H // 2, 2, W // 2, 2).mean(axis=(1, 3))
qlo = np.where(lo < 0, np.round(lo / 50) * 50, np.round(lo)).astype(np.int16)
write_height(qlo, "earth_height_lo.bin")

# --- 1-arc-min patches -------------------------------------------------
# name: (row0, row1, col0, col1) in ETOPO 2022 60" cell indices (lat = -90 + (row + 0.5) / 60, lon likewise)
PATCHES = {
    "and": (2040, 6060, 5880, 7080),    # Andes        56S..11N, 82W..62W
    "him": (6960, 7800, 15000, 16800),  # Himalaya-Tibet 26N..40N, 70E..100E
    "cau": (7740, 8100, 13020, 13830),  # Caucasus     39N..45N, 37E..50.5E
    "alp": (7980, 8310, 11040, 11820),  # Alps         43N..48.5N, 4E..17E
}
MARK = bytes([10]) + b"Data:" + bytes([10])
PAD = 2  # edge-replicated gutter so bilinear / B-spline taps never bleed between patches


def read_patch(name, r0, r1, c0, c1):
    parts = []
    k = 0
    while True:
        f = os.path.join(src, "patch", f"{name}_{k:03d}.bin")
        if not os.path.exists(f):
            break
        raw = open(f, "rb").read()
        i = raw.index(MARK) + len(MARK)
        n1, n2 = struct.unpack(">II", raw[i : i + 8])
        rows = n1 // (c1 - c0)
        assert n1 == n2 == rows * (c1 - c0), (f, n1)
        parts.append(np.frombuffer(raw, dtype=">f4", count=n1, offset=i + 8).reshape(rows, c1 - c0).astype(np.float32))
        k += 1
    a = np.concatenate(parts, 0)
    assert a.shape == (r1 - r0, c1 - c0), (name, a.shape)
    assert np.isfinite(a).all()
    return a


patches = {n: read_patch(n, *rc) for n, rc in PATCHES.items()}
pk = {
    "Everest (him)": patches["him"].max(),
    "Elbrus (cau)": patches["cau"].max(),
    "Mont Blanc (alp)": patches["alp"].max(),
    "Aconcagua (and)": patches["and"].max(),
}
for k, v in pk.items():
    print(f"  1' patch max {k}: {v:.0f} m")
# ETOPO 60" cells are ~1.8 km means: single summits read a few hundred m low (Everest cell ~8.16 km).
assert 7900 < pk["Everest (him)"] < 8900
assert 5000 < pk["Elbrus (cau)"] < 5700
assert 4000 < pk["Mont Blanc (alp)"] < 4850
assert 6300 < pk["Aconcagua (and)"] < 7000

# Atlas: Andes (tall) on the left, the other three stacked on the right.
slots = {}
sh = {n: (a.shape[0] + 2 * PAD, a.shape[1] + 2 * PAD) for n, a in patches.items()}
x_right = sh["and"][1]
slots["and"] = (0, 0)
slots["him"] = (x_right, 0)
slots["cau"] = (x_right, sh["him"][0])
slots["alp"] = (x_right + sh["cau"][1], sh["him"][0])
AW = x_right + sh["him"][1]
AH = max(sh["and"][0], sh["him"][0] + max(sh["cau"][0], sh["alp"][0]))
atlas = np.zeros((AH, AW), np.int16)
meta = []
for n, a in patches.items():
    x, y = slots[n]
    q1 = np.round(np.clip(a, -32768, 32767)).astype(np.int16)
    atlas[y : y + sh[n][0], x : x + sh[n][1]] = np.pad(q1, PAD, mode="edge")
    r0, r1, c0, c1 = PATCHES[n]
    # inner rect (atlas texels) and geographic cell-edge bounds (deg)
    meta.append((x + PAD, y + PAD, a.shape[1], a.shape[0], -180 + c0 / 60, -90 + r0 / 60, -180 + c1 / 60, -90 + r1 / 60))


def write_patches(name):
    d = atlas.astype(np.int32)
    delta = np.empty_like(d)
    delta[:, 0] = d[:, 0]
    delta[:, 1:] = d[:, 1:] - d[:, :-1]
    head = struct.pack("<4sHHI", b"ETPP", AW, AH, len(meta))
    for m in meta:
        head += struct.pack("<4H4f", *m[:4], *m[4:])
    with open(os.path.join(out, name), "wb") as f:
        f.write(gzip.compress(head + delta.astype(np.int16).tobytes(), 9))
    print(f"wrote {name} atlas {AW}x{AH}, {len(meta)} patches, {os.path.getsize(os.path.join(out, name)) / 1e6:.1f} MB")


write_patches("earth_height_patches.bin")

# Lift map: land height, max-dilated (~3 lift texels ≈ 120 km) then blurred, north row first.
land = np.clip(z, 0, None)
# Fold the 1' summits in (3' point samples undershoot them) so lifted markers / clouds clear the real peaks.
for n, a in patches.items():
    r0, r1, c0, c1 = PATCHES[n]
    a3 = np.clip(a, 0, None)
    h3, w3 = a3.shape[0] // 3, a3.shape[1] // 3
    blk3 = a3[: h3 * 3, : w3 * 3].reshape(h3, 3, w3, 3).max(axis=(1, 3))
    R0, C0 = r0 // 3, c0 // 3
    land[R0 : R0 + h3, C0 : C0 + w3] = np.maximum(land[R0 : R0 + h3, C0 : C0 + w3], blk3)
LW, LH = 1024, 512
# Block max to 1024x512 (exact 7200/1024 isn't integral: sample by index ranges).
ci = (np.arange(LW + 1) * W / LW).astype(int)
ri = (np.arange(LH + 1) * H / LH).astype(int)
colmax = np.maximum.reduceat(land, ci[:-1], axis=1)
blk = np.maximum.reduceat(colmax, ri[:-1], axis=0)
img = Image.fromarray(np.clip(blk[::-1] / 9000 * 255 + 0.999, 0, 255).astype(np.uint8), "L")
img = img.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(2))
img = Image.fromarray(np.maximum(np.asarray(img), np.asarray(Image.fromarray(np.clip(blk[::-1] / 9000 * 255 + 0.999, 0, 255).astype(np.uint8)))))
img.save(os.path.join(out, "earth_lift.png"), optimize=True)
print("wrote earth_lift.png", img.size)
