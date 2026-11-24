"""Build compact PB2002 tectonic plate boundaries asset for ORBITAL ATLAS.

Source: Peter Bird (2003), "An updated digital model of plate boundaries",
Geochemistry, Geophysics, Geosystems, 4(3), 1027 (PB2002), distributed as GeoJSON
via https://github.com/fraxen/tectonicplates (ODC-By).

Usage:
  python scripts/build_tectonics.py [out_path]
Default out_path: public/assets/tectonics.json

Output schema:
  {
    "source": "PB2002 (Peter Bird, 2003)",
    "plateCount": 52,
    "types": ["convergent", "divergent", "transform"],
    "polylines": [
      { "t": 0|1|2, "b": "PA-NA", "c": [[lon, lat], ...] },
      ...
    ]
  }
"""
import json
import math
import os
import sys
import urllib.request

STEPS_URL = "https://raw.githubusercontent.com/fraxen/tectonicplates/master/GeoJSON/PB2002_steps.json"
PLATES_URL = "https://raw.githubusercontent.com/fraxen/tectonicplates/master/GeoJSON/PB2002_plates.json"
UA = "OrbitalAtlas/1.0"

# PB2002 STEPCLASS -> 0: convergent/subduction, 1: divergent/ridge-rift, 2: transform
CLASS_MAP = {
    "SUB": 0,  # Subduction zone
    "CCB": 0,  # Continental convergent boundary
    "OCB": 0,  # Oceanic convergent boundary
    "OSR": 1,  # Oceanic spreading ridge
    "CRB": 1,  # Continental rift boundary
    "OTF": 2,  # Oceanic transform fault
    "CTF": 2,  # Continental transform fault
}


def fetch_json(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))


def ang_dist_deg(a, b):
    """Approximate angular distance in degrees on the sphere (antimeridian-safe)."""
    dlon = abs(a[0] - b[0])
    if dlon > 180.0:
        dlon = 360.0 - dlon
    dlat = abs(a[1] - b[1])
    mlat = math.radians(0.5 * (a[1] + b[1]))
    return math.hypot(dlon * math.cos(mlat), dlat)


def main():
    out_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join("public", "assets", "tectonics.json")
    print("Fetching PB2002 plates & steps...")
    plates = fetch_json(PLATES_URL)
    steps = fetch_json(STEPS_URL)

    plate_codes = {f["properties"].get("Code") for f in plates.get("features", []) if f["properties"].get("Code")}
    feats = steps.get("features", [])
    # Sort by SEQNUM so consecutive steps along a boundary stay ordered
    feats.sort(key=lambda f: float(f["properties"].get("SEQNUM", 0)))

    polylines = []
    cur_t = None
    cur_b = None
    cur_pts = []

    def flush():
        nonlocal cur_pts
        if len(cur_pts) >= 2:
            # Round to 3 decimal degrees (~110 m) for compact size with sub-km precision
            rounded = [[round(p[0], 3), round(p[1], 3)] for p in cur_pts]
            polylines.append({"t": cur_t, "b": cur_b, "c": rounded})
        cur_pts = []

    for f in feats:
        p = f["properties"]
        t = CLASS_MAP.get(p.get("STEPCLASS"), 2)
        b = str(p.get("PLATEBOUND") or "")
        a = [float(p["STARTLONG"]), float(p["STARTLAT"])]
        z = [float(p["FINALLONG"]), float(p["FINALLAT"])]
        # Stitch consecutive segments that share the same boundary & class and meet within 0.08 deg (~9 km)
        if cur_pts and cur_t == t and cur_b == b and ang_dist_deg(cur_pts[-1], a) < 0.08:
            cur_pts.append(z)
        else:
            flush()
            cur_t = t
            cur_b = b
            cur_pts = [a, z]
    flush()

    counts = [0, 0, 0]
    total_pts = 0
    for pl in polylines:
        counts[pl["t"]] += 1
        total_pts += len(pl["c"])

    payload = {
        "source": "PB2002 (Peter Bird, 2003)",
        "plateCount": len(plate_codes),
        "types": ["convergent", "divergent", "transform"],
        "polylines": polylines,
    }
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as fp:
        json.dump(payload, fp, separators=(",", ":"))
    sz = os.path.getsize(out_path)
    print(
        f"Wrote {out_path} ({sz/1024:.1f} KB): {len(plate_codes)} plates, "
        f"{len(polylines)} polylines ({total_pts} vertices), "
        f"conv={counts[0]} div={counts[1]} trans={counts[2]}"
    )


if __name__ == "__main__":
    main()
