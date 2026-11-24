"""Skyfield reference for visible passes (same criteria as src/sky/passes.ts).

Usage (in a venv with `pip install skyfield`):
    python -I scripts/verify_passes.py <tle-file> <ISO start> <lat> <lon> [hours]
Visible = elevation >= 10 deg, satellite sunlit (DE421), Sun <= -6 deg at the observer. 2 s sampling.
"""
import sys
from datetime import datetime, timedelta

import numpy as np
from skyfield.api import EarthSatellite, load, wgs84

tle_file, start, lat, lon = sys.argv[1:5]
hours = float(sys.argv[5]) if len(sys.argv) > 5 else 72
ts = load.timescale()
eph = load('de421.bsp')
lines = [l.rstrip() for l in open(tle_file) if l.strip()]
t0 = datetime.fromisoformat(start.replace('Z', '+00:00'))
obs = wgs84.latlon(float(lat), float(lon), 0)
secs = np.arange(0, int(hours * 3600), 2)
t = ts.utc(t0.year, t0.month, t0.day, t0.hour, t0.minute, t0.second + secs)
sun_alt = (eph['earth'] + obs).at(t).observe(eph['sun']).apparent().altaz()[0].degrees
rows = []
for i in range(0, len(lines), 3):
    sat = EarthSatellite(lines[i + 1], lines[i + 2], lines[i].strip(), ts)
    alt, az, _ = (sat - obs).at(t).altaz()
    vis = (alt.degrees >= 10) & sat.at(t).is_sunlit(eph) & (sun_alt <= -6)
    d = np.diff(vis.astype(int))
    starts = list(np.where(d == 1)[0] + 1)
    ends = list(np.where(d == -1)[0])
    if vis[0]:
        starts = [0] + starts
    if vis[-1]:
        ends = ends + [len(vis) - 1]
    fmt = lambda k: (t0 + timedelta(seconds=int(secs[k]))).strftime('%m-%dT%H:%M:%S')
    for a, b in zip(starts, ends):
        m = a + int(np.argmax(alt.degrees[a:b + 1]))
        rows.append((secs[a], f'{sat.name:12s} {fmt(a)} {fmt(m)[6:]} {fmt(b)[6:]} max {alt.degrees[m]:.1f} az {az.degrees[a]:.0f} -> {az.degrees[b]:.0f}'))
for _, r in sorted(rows):
    print(r)
