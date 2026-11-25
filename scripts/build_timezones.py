"""Build compact Natural Earth 10m time zones GeoJSON asset for ORBITAL ATLAS.

Source: Natural Earth 1:10m Time Zones (public domain)
  https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_time_zones.geojson

Usage:
  python scripts/build_timezones.py [out_path]
Default out_path: public/assets/timezones.json

Output schema:
  {
    "source": "Natural Earth 10m Time Zones (Public Domain)",
    "zones": [
      {
        "z": 4,                  // UTC offset in hours (float, e.g. 4, 5.5, -3.5)
        "n": "UTC+04:00",        // canonical offset label
        "p": "Baku, Dubai, ...", // key places / countries string
        "b": [minLon, minLat, maxLon, maxLat],
        "r": [                   // array of polygon outer rings [[lon, lat], ...]
          [[lon, lat], ...]
        ]
      }
    ]
  }
"""
import json
import math
import os
import sys
import urllib.request

URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_time_zones.geojson"
UA = "OrbitalAtlas/1.0"


def fetch_json(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def perp_dist(pt, a, b):
    dx = b[0] - a[0]
    dy = b[1] - a[1]
    if dx == 0.0 and dy == 0.0:
        return math.hypot(pt[0] - a[0], pt[1] - a[1])
    t = ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    return math.hypot(pt[0] - (a[0] + t * dx), pt[1] - (a[1] + t * dy))


def rdp(pts, eps: float):
    """Iterative Douglas-Peucker simplification for a polyline/ring."""
    n = len(pts)
    if n <= 3:
        return pts
    keep = [False] * n
    keep[0] = True
    keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        i0, i1 = stack.pop()
        if i1 <= i0 + 1:
            continue
        a, b = pts[i0], pts[i1]
        max_d = -1.0
        idx = -1
        for i in range(i0 + 1, i1):
            d = perp_dist(pts[i], a, b)
            if d > max_d:
                max_d = d
                idx = i
        if max_d > eps and idx >= 0:
            keep[idx] = True
            stack.append((i0, idx))
            stack.append((idx, i1))
    return [pts[i] for i in range(n) if keep[i]]


def ring_area(ring):
    """Approximate shoelace area in deg^2."""
    s = 0.0
    n = len(ring)
    for i in range(n - 1):
        s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
    return abs(s) * 0.5


def simplify_ring(ring, eps=0.22):
    if len(ring) < 4:
        return None
    # Keep tiny islands/enclaves only if they have meaningful area (>0.08 deg^2)
    area = ring_area(ring)
    if area < 0.08:
        return None
    # Split closed ring at farthest point from start so RDP preserves closure cleanly
    start = ring[0]
    far_i = max(range(1, len(ring) - 1), key=lambda i: (ring[i][0] - start[0]) ** 2 + (ring[i][1] - start[1]) ** 2)
    p1 = rdp(ring[: far_i + 1], eps)
    p2 = rdp(ring[far_i:], eps)
    merged = p1[:-1] + p2
    if len(merged) < 4:
        return None
    out = [[round(p[0], 2), round(p[1], 2)] for p in merged]
    # Deduplicate consecutive identical points
    clean = [out[0]]
    for pt in out[1:]:
        if pt[0] != clean[-1][0] or pt[1] != clean[-1][1]:
            clean.append(pt)
    if clean[0] != clean[-1]:
        clean.append(clean[0])
    if len(clean) < 4:
        return None
    return clean


def fmt_utc(z: float) -> str:
    sign = "+" if z >= 0 else "-"
    az = abs(z)
    h = int(az)
    m = int(round((az - h) * 60))
    if m == 60:
        h += 1
        m = 0
    return f"UTC{sign}{h:02d}:{m:02d}"


def main():
    out_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join("public", "assets", "timezones.json")
    print("Fetching Natural Earth 10m Time Zones GeoJSON...")
    raw = fetch_json(URL)
    feats = raw.get("features", [])
    print(f"Downloaded {len(feats)} features.")

    zones = []
    total_rings = 0
    total_pts = 0

    for f in feats:
        props = f.get("properties") or {}
        geom = f.get("geometry")
        if not geom:
            continue
        z = props.get("zone")
        if z is None:
            continue
        z = float(z)
        places = str(props.get("places") or "").strip()
        # Normalize label
        name = fmt_utc(z)

        gtype = geom.get("type")
        polys = []
        if gtype == "Polygon":
            polys = [geom["coordinates"]]
        elif gtype == "MultiPolygon":
            polys = geom["coordinates"]
        else:
            continue

        rings = []
        min_lon, min_lat = 180.0, 90.0
        max_lon, max_lat = -180.0, -90.0

        for poly in polys:
            if not poly:
                continue
            outer = simplify_ring(poly[0], eps=0.10)
            if not outer:
                continue
            rings.append(outer)
            for lon, lat in outer:
                if lon < min_lon:
                    min_lon = lon
                if lon > max_lon:
                    max_lon = lon
                if lat < min_lat:
                    min_lat = lat
                if lat > max_lat:
                    max_lat = lat
            total_rings += 1
            total_pts += len(outer)

        if not rings:
            continue

        zones.append({
            "z": round(z, 2) if z % 1 != 0 else int(z),
            "n": name,
            "p": places,
            "b": [round(min_lon, 2), round(min_lat, 2), round(max_lon, 2), round(max_lat, 2)],
            "r": rings,
        })

    payload = {
        "source": "Natural Earth 10m Time Zones (Public Domain)",
        "zones": zones,
    }
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as fp:
        json.dump(payload, fp, separators=(",", ":"))
    sz = os.path.getsize(out_path)
    print(f"Wrote {out_path} ({sz/1024:.1f} KB): {len(zones)} features, {total_rings} rings, {total_pts} vertices")


if __name__ == "__main__":
    main()
