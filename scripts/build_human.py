"""
Political, human & economic geography assets for ORBITAL ATLAS.

Outputs (public/assets/):
  countries.json       242 Natural Earth 1:50m admin-0 units: coverage-simplified border rings (0.01° ints), label
                       points, map colours, + mledoze/countries facts (capital, region, area, currencies, languages,
                       borders, calling code, TLD) + Wikidata en/az labels + capital point & IANA zone (NE places).
  countries_index.rle  4096×2048 8-bit equirectangular country-index raster (run-length encoded) (0 = no country) for GPU fill/highlight
                       and O(1) click lookup.
  cities.json          Capitals, every agglomeration ≥ 1 M, megacities (≥ 10 M) and the Caucasus region
                       (NE 1:10m populated places; UN WUP 2018 2025 estimate where NE carries one, else NE POP_MAX).
  cables.json          TeleGeography Submarine Cable Map routes + landing points (open data, CC BY-NC-SA 3.0).
  trade.json           Main sea-trade corridors routed on the Eurostat SeaRoute maritime network (searoute), the
                       Middle Corridor (TITR, rail legs via real junction cities) and strategic chokepoints with
                       sourced figures (EIA, Suez Canal Authority, Panama Canal Authority; unknown → null).

Live values (population, GDP, density …) are NOT baked here: the gateway serves them from the World Bank API.

Run:  python -P -E scripts/build_human.py      (raw downloads cached in %TEMP%/orbital_human_raw)
Needs shapely ≥ 2.1 (coverage_simplify), numpy, pillow, searoute.
"""
import json
import math
import os
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

import numpy as np
import shapely
from PIL import Image, ImageDraw
from shapely.geometry import MultiPolygon, Point, Polygon, shape
from shapely.strtree import STRtree

import searoute as sr

UA = "OrbitalAtlas-build/1.0 (human geography asset builder)"
NE_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/{}.geojson"
MLEDOZE_URL = "https://raw.githubusercontent.com/mledoze/countries/master/countries.json"
CABLE_GEO = "https://www.submarinecablemap.com/api/v3/cable/cable-geo.json"
LANDING_GEO = "https://www.submarinecablemap.com/api/v3/landing-point/landing-point-geo.json"
WD_API = "https://www.wikidata.org/w/api.php"
RAW = os.path.join(tempfile.gettempdir(), "orbital_human_raw")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "assets")
RASTER_W, RASTER_H = 4096, 2048
EARTH_R_KM = 6371.0088


# ----------------------------------------------------------------------------- helpers
def fetch(url, retries=6):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 and e.code < 500:
                raise
            wait = int(e.headers.get("Retry-After") or 0) or 10 * (attempt + 1)
            print(f"  HTTP {e.code}, retrying in {wait}s ...")
            time.sleep(wait)
    raise RuntimeError(f"giving up on {url}")


def cached(name, url):
    path = os.path.join(RAW, name)
    if not os.path.exists(path):
        os.makedirs(RAW, exist_ok=True)
        print(f"Downloading {url} ...")
        data = fetch(url)
        with open(path, "wb") as f:
            f.write(data)
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def wd_labels(qids):
    """{qid: {'en': str|None, 'az': str|None}} via wbgetentities (cached per QID)."""
    cdir = os.path.join(RAW, "wd")
    os.makedirs(cdir, exist_ok=True)
    out, missing = {}, []
    for q in qids:
        fn = os.path.join(cdir, f"{q}.json")
        if os.path.exists(fn):
            with open(fn, encoding="utf-8") as f:
                out[q] = json.load(f)
        else:
            missing.append(q)
    for i in range(0, len(missing), 50):
        chunk = missing[i:i + 50]
        url = WD_API + "?" + urllib.parse.urlencode(
            {"action": "wbgetentities", "ids": "|".join(chunk), "props": "labels", "languages": "en|az", "format": "json"})
        d = json.loads(fetch(url).decode("utf-8"))
        if "entities" not in d:
            raise RuntimeError(f"Wikidata error: {d}")
        for q, e in d["entities"].items():
            lab = e.get("labels", {})
            rec = {"en": lab.get("en", {}).get("value"), "az": lab.get("az", {}).get("value")}
            out[q] = rec
            with open(os.path.join(cdir, f"{q}.json"), "w", encoding="utf-8") as f:
                json.dump(rec, f, ensure_ascii=False)
        print(f"  Wikidata labels {min(i + 50, len(missing))}/{len(missing)}")
        time.sleep(0.4)
    return out


def wd_sparql_az(prop, codes):
    """{code: az label} for items whose `prop` (P220 ISO 639-3 / P498 ISO 4217) is in `codes` (Wikidata SPARQL)."""
    cache = os.path.join(RAW, f"sparql_{prop}.json")
    if os.path.exists(cache):
        with open(cache, encoding="utf-8") as f:
            got = json.load(f)
        if set(codes) <= set(got["asked"]):
            return got["labels"]
    vals = " ".join(f'"{c}"' for c in sorted(codes))
    q = f"""SELECT ?code ?az WHERE {{ VALUES ?code {{ {vals} }} ?i wdt:{prop} ?code . ?i rdfs:label ?az FILTER(LANG(?az) = "az") }}"""
    url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": q, "format": "json"})
    d = json.loads(fetch(url).decode("utf-8"))
    labels = {}
    for b in d["results"]["bindings"]:
        labels.setdefault(b["code"]["value"], b["az"]["value"])
    with open(cache, "w", encoding="utf-8") as f:
        json.dump({"asked": sorted(codes), "labels": labels}, f, ensure_ascii=False)
    return labels


def hav_km(a, b):
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_R_KM * math.asin(min(1.0, math.sqrt(h)))


def q2(v):
    return int(round(float(v) * 100))


def flat_ring(coords):
    out = []
    for x, y in coords:
        out += [q2(x), q2(y)]
    # drop consecutive duplicates after quantisation
    ded = out[:2]
    for i in range(2, len(out), 2):
        if out[i] != ded[-2] or out[i + 1] != ded[-1]:
            ded += [out[i], out[i + 1]]
    return ded


def write_rle(arr, path):
    """Row-major run-length encoding of the 8-bit index raster: 'CIDX' + u16 w + u16 h, then per run one value byte and a
    LEB128 run length. Decodes with a single fill() loop in the browser (no canvas readback)."""
    flat = arr.reshape(-1)
    edges = np.flatnonzero(np.diff(flat)) + 1
    starts = np.concatenate(([0], edges))
    lens = np.diff(np.concatenate((starts, [flat.size])))
    out = bytearray(b"CIDX")
    out += int(arr.shape[1]).to_bytes(2, "little") + int(arr.shape[0]).to_bytes(2, "little")
    for v, n in zip(flat[starts].tolist(), lens.tolist()):
        out.append(v)
        while True:
            b = n & 0x7F
            n >>= 7
            out.append(b | (0x80 if n else 0))
            if not n:
                break
    with open(path, "wb") as f:
        f.write(out)


def delta(flat):
    """Delta-encode a flat [x0,y0,x1,y1,…] int list (first pair absolute) — small numbers compress far better."""
    out = flat[:2]
    for i in range(2, len(flat), 2):
        out += [flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]]
    return out


def polys_of(g):
    if isinstance(g, Polygon):
        return [g]
    if isinstance(g, MultiPolygon):
        return list(g.geoms)
    if g.is_empty:
        return []
    return [p for p in getattr(g, "geoms", []) if isinstance(p, Polygon)]


def az_label(rec, fallback=None):
    return (rec or {}).get("az") or fallback


# ----------------------------------------------------------------------------- countries
# Wikidata az labels that are missing for the NE unit's QID (checked by hand)
AZ_NAME_FIX = {"AUS": "Avstraliya", "KAS": "Siaçen buzlağı"}
# Natural Earth 1:50m generalisation / attribute slips for individual places (verified against official sources)
CITY_A3_FIX = {"Kapan": "ARM"}
NE_FIX_A3 = {"KOS": "XKX", "SOL": "SOL", "CYN": "CYN", "KAS": "KAS"}  # NE units without ISO_A3_EH
MLEDOZE_ALIAS = {"XKX": "UNK"}  # mledoze uses UNK for Kosovo
# Seven muted political-map colours (indexed by NE MAPCOLOR7: neighbours never share one)
MAP7 = ["#7a8fb3", "#c39a6b", "#6fa58a", "#b07a9a", "#a3a86a", "#6c9db8", "#b8876d"]


def build_countries(places):
    feats = cached("ne_50m_admin_0_countries.geojson", NE_URL.format("ne_50m_admin_0_countries"))["features"]
    mled = {c["cca3"]: c for c in cached("countries_mledoze.json", MLEDOZE_URL)}
    wb = {c["id"]: c for c in cached("wb_countries.json", "https://api.worldbank.org/v2/country?format=json&per_page=400")[1]}

    rows = []
    for f in feats:
        p = f["properties"]
        a3 = p["ISO_A3_EH"] if p["ISO_A3_EH"] != "-99" else NE_FIX_A3.get(p["ADM0_A3"], p["ADM0_A3"])
        geom = shape(f["geometry"])
        if not geom.is_valid:
            geom = shapely.make_valid(geom)
        rows.append({"p": p, "a3": a3, "geom": geom})
    rows.sort(key=lambda r: r["p"]["NAME_EN"])
    if len(rows) > 255:
        raise RuntimeError("more than 255 countries cannot fit the 8-bit index raster")

    # --- coverage-consistent simplification (shared borders stay identical) ----
    simp = shapely.coverage_simplify(np.array([r["geom"] for r in rows], dtype=object), tolerance=0.035, simplify_boundary=True)

    # --- index raster: large countries first so enclaves (Lesotho, San Marino …) paint on top ----
    img = Image.new("L", (RASTER_W, RASTER_H), 0)
    dr = ImageDraw.Draw(img)
    sx, sy = RASTER_W / 360.0, RASTER_H / 180.0

    def px(coords):
        return [((x + 180.0) * sx, (90.0 - y) * sy) for x, y in coords]

    order = sorted(range(len(rows)), key=lambda i: -rows[i]["geom"].area)
    for i in order:
        idx = i + 1
        for poly in polys_of(rows[i]["geom"]):
            dr.polygon(px(poly.exterior.coords), fill=idx)
            for hole in poly.interiors:
                dr.polygon(px(hole.coords), fill=0)
    # Second pass: re-paint every country that is fully inside another's hole (enclaves) after all holes are cut.
    for i in order:  # descending area → the smallest end up on top
        g = rows[i]["geom"]
        if g.area < 2.0:
            for poly in polys_of(g):
                dr.polygon(px(poly.exterior.coords), fill=i + 1)
    # Tiny states (< 1 raster cell) get at least their label pixel so a click can find them.
    arr = np.array(img)
    for i, r in enumerate(rows):
        if not (arr == i + 1).any():
            lx, ly = r["p"]["LABEL_X"], r["p"]["LABEL_Y"]
            cx = min(RASTER_W - 1, int((lx + 180) * sx))
            cy = min(RASTER_H - 1, int((90 - ly) * sy))
            arr[max(0, cy - 1):cy + 2, max(0, cx - 1):cx + 2] = i + 1
    write_rle(arr, os.path.join(OUT, "countries_index.rle"))

    # --- capitals from NE populated places ----
    caps = {}
    for pl in places:
        q = pl["properties"]
        if q["FEATURECLA"] in ("Admin-0 capital", "Admin-0 capital alt"):
            caps.setdefault(q["ADM0_A3"], []).append(q)

    qids = [r["p"]["WIKIDATAID"] for r in rows if r["p"].get("WIKIDATAID")]
    cap_qids = [c["WIKIDATAID"] for lst in caps.values() for c in lst if c.get("WIKIDATAID")]
    labels = wd_labels(sorted(set(qids + cap_qids)))

    out = []
    total_pts = 0
    for i, r in enumerate(rows):
        p, a3 = r["p"], r["a3"]
        m = mled.get(MLEDOZE_ALIAS.get(a3, a3))
        rings = []
        for poly in polys_of(simp[i]):
            ring = flat_ring(poly.exterior.coords)
            if len(ring) >= 8:
                rings.append(delta(ring))
            for hole in poly.interiors:
                hr = flat_ring(hole.coords)
                if len(hr) >= 8:
                    rings.append(delta(hr))
        total_pts += sum(len(x) // 2 for x in rings)
        minx, miny, maxx, maxy = r["geom"].bounds

        # capital point: match mledoze capital name, else NE primary capital
        cap = None
        cands = caps.get(p["ADM0_A3"], []) + (caps.get(a3, []) if a3 != p["ADM0_A3"] else [])
        if cands:
            want = (m or {}).get("capital", [None])[0] if m else None
            cap = next((c for c in cands if want and (c["NAME"] == want or c["NAME_EN"] == want or c["NAMEASCII"] == want)), None)
            cap = cap or next((c for c in cands if c["FEATURECLA"] == "Admin-0 capital"), cands[0])
        capital = None
        if cap:
            lab = labels.get(cap.get("WIKIDATAID") or "", {})
            capital = {
                "en": (m or {}).get("capital", [None])[0] or cap["NAME_EN"] or cap["NAME"],
                "az": az_label(lab, None),
                "lat": round(cap["LATITUDE"], 3),
                "lon": round(cap["LONGITUDE"], 3),
                "tz": cap.get("TIMEZONE") or None,
                "qid": cap.get("WIKIDATAID") or None,
            }
        elif a3 in wb and wb[a3].get("capitalCity") and wb[a3].get("latitude"):
            w = wb[a3]
            capital = {"en": (m or {}).get("capital", [w["capitalCity"]])[0], "az": None, "lat": round(float(w["latitude"]), 3),
                       "lon": round(float(w["longitude"]), 3), "tz": None, "qid": None, "src": "World Bank"}
        elif m and m.get("capital"):
            capital = {"en": m["capital"][0], "az": None, "lat": None, "lon": None, "tz": None, "qid": None}

        lab = labels.get(p.get("WIKIDATAID") or "", {})
        rec = {
            "i": i + 1,
            "a3": a3,
            "a2": (m or {}).get("cca2") or (p["ISO_A2_EH"] if p["ISO_A2_EH"] != "-99" else None),
            "name": {"en": (m or {}).get("name", {}).get("common") or p["NAME_EN"], "az": az_label(lab, None) or AZ_NAME_FIX.get(a3)},
            "official": (m or {}).get("name", {}).get("official") or p["FORMAL_EN"] or None,
            "native": next(iter((m or {}).get("name", {}).get("native", {}).values()), {}).get("common") if m else None,
            "type": p["TYPE"],
            "sov": p["SOV_A3"] if p["SOV_A3"] != p["ADM0_A3"] else None,
            "continent": p["CONTINENT"],
            "region": (m or {}).get("region") or p["REGION_UN"],
            "subregion": (m or {}).get("subregion") or p["SUBREGION"],
            "areaKm2": (m or {}).get("area"),
            "currencies": [{"code": k, "name": v.get("name"), "symbol": v.get("symbol")} for k, v in ((m or {}).get("currencies") or {}).items()],
            "languages": [{"code": k, "name": v} for k, v in ((m or {}).get("languages") or {}).items()],
            "borders": [("XKX" if b == "UNK" else b) for b in ((m or {}).get("borders") or [])],
            "landlocked": (m or {}).get("landlocked"),
            "unMember": (m or {}).get("unMember"),
            "independent": (m or {}).get("independent"),
            "idd": ((m["idd"].get("root") or "") + (m["idd"]["suffixes"][0] if len(m["idd"].get("suffixes") or []) == 1 else "")) if m and m.get("idd", {}).get("root") else None,
            "tld": ((m or {}).get("tld") or [None])[0],
            "drive": None,
            "capital": capital,
            "mapcolor": int(p["MAPCOLOR7"]),
            "label": [round(p["LABEL_X"], 2), round(p["LABEL_Y"], 2)],
            "labelrank": int(p["LABELRANK"]),
            "bbox": [round(minx, 2), round(miny, 2), round(maxx, 2), round(maxy, 2)],
            "qid": p.get("WIKIDATAID") or None,
            "rings": rings,
        }
        if not m:
            print(f"  note: no mledoze record for {a3} {p['NAME_EN']} (facts stay null)")
        out.append(rec)
    lang_codes = sorted({l["code"] for c in out for l in c["languages"]})
    cur_codes = sorted({x["code"] for c in out for x in c["currencies"]})
    lang_az = wd_sparql_az("P220", lang_codes)
    cur_az = wd_sparql_az("P498", cur_codes)
    print(f"  az names: {len(lang_az)}/{len(lang_codes)} languages, {len(cur_az)}/{len(cur_codes)} currencies")
    for c in out:
        for l in c["languages"]:
            l["az"] = lang_az.get(l["code"])
        for x in c["currencies"]:
            x["az"] = cur_az.get(x["code"])
    neighbours = {c["a3"] for c in out}
    for c in out:
        c["borders"] = [b for b in c["borders"] if b in neighbours]
    doc = {
        "meta": {
            "geometry": "Natural Earth 1:50m Admin 0 – Countries v5 (public domain), coverage-simplified",
            "facts": "mledoze/countries (ODbL) — the open dataset behind REST Countries",
            "labels": "Wikidata (CC0)",
            "raster": {"w": RASTER_W, "h": RASTER_H},
            "encoding": "rings: delta-encoded [lon,lat]×100 ints",
            "palette": MAP7,
        },
        "countries": out,
    }
    with open(os.path.join(OUT, "countries.json"), "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"countries: {len(out)} units, {total_pts} border vertices")
    return rows, out


# ----------------------------------------------------------------------------- cities
CAUCASUS = {"AZE", "GEO", "ARM"}
CAUC_BOX = (38.0, 38.3, 50.6, 45.5)  # lon0, lat0, lon1, lat1 — North Caucasus, eastern Anatolia, Iranian Azerbaijan


def build_cities(places, rows, countries):
    tree = STRtree([r["geom"] for r in rows])
    a3_of = [c["a3"] for c in countries]
    picked = []
    for pl in places:
        q = pl["properties"]
        pop_ne = int(q["POP_MAX"] or 0)
        pop_un = int(q.get("POP2025") or 0) * 1000  # UN WUP figures are in thousands
        pop = pop_un if pop_un > 0 else pop_ne
        lon, lat = q["LONGITUDE"], q["LATITUDE"]
        pt = Point(lon, lat)
        hits = tree.query(pt, predicate="intersects")
        if len(hits):
            a3 = a3_of[int(hits[0])]
        else:
            near = tree.nearest(pt)
            a3 = a3_of[int(near)] if rows[int(near)]["geom"].distance(pt) < 0.35 else None
        a3 = CITY_A3_FIX.get(q["NAME_EN"] or q["NAME"], a3)
        cap = 1 if q["FEATURECLA"] == "Admin-0 capital" else 2 if q["FEATURECLA"] == "Admin-0 capital alt" else 0
        cauc = a3 in CAUCASUS or (CAUC_BOX[0] <= lon <= CAUC_BOX[2] and CAUC_BOX[1] <= lat <= CAUC_BOX[3])
        keep = cap > 0 or pop >= 1_000_000 or (a3 in CAUCASUS and pop >= 5_000) or (cauc and pop >= 100_000)
        if not keep or q["FEATURECLA"] in ("Historic place", "Scientific station", "Meteorological Station"):
            continue
        if pop <= 0 and cap == 0:
            continue
        picked.append({
            "q": q, "a3": a3, "pop": pop, "popSrc": "un2025" if pop_un > 0 else "ne",
            "cap": cap, "cauc": bool(cauc),
        })
    labels = wd_labels(sorted({c["q"]["WIKIDATAID"] for c in picked if c["q"].get("WIKIDATAID")}))
    out = []
    for c in sorted(picked, key=lambda c: -c["pop"]):
        q = c["q"]
        lab = labels.get(q.get("WIKIDATAID") or "", {})
        en = lab.get("en") or q["NAME_EN"] or q["NAME"]
        out.append({
            "id": int(q["NE_ID"]),
            "name": {"en": en, "az": az_label(lab, None)},
            "a3": c["a3"],
            "lat": round(q["LATITUDE"], 4),
            "lon": round(q["LONGITUDE"], 4),
            "pop": c["pop"],
            "popSrc": c["popSrc"],
            "cap": c["cap"],
            "mega": c["pop"] >= 10_000_000,
            "cauc": c["cauc"],
            "tz": q.get("TIMEZONE") or None,
            # Natural Earth urban-extent area (LandScan-derived built-up polygon, km²); null when NE has none
            "areaKm2": int(q["MAX_AREAKM"]) if (q.get("MAX_AREAKM") or 0) > 0 else None,
            "qid": q.get("WIKIDATAID") or None,
        })
    doc = {
        "meta": {
            "source": "Natural Earth 1:10m Populated Places v5 (public domain); population = UN World Urbanization Prospects 2018 estimate for 2025 where available (urban agglomeration), else Natural Earth POP_MAX",
            "labels": "Wikidata (CC0)",
        },
        "cities": out,
    }
    with open(os.path.join(OUT, "cities.json"), "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"cities: {len(out)} (capitals {sum(1 for c in out if c['cap'])}, megacities {sum(1 for c in out if c['mega'])}, Caucasus {sum(1 for c in out if c['cauc'])})")


# ----------------------------------------------------------------------------- cables
def build_cables():
    geo = cached("cable-geo.json", CABLE_GEO)["features"]
    land = cached("landing-point-geo.json", LANDING_GEO)["features"]
    cables = {}
    for f in geo:
        p = f["properties"]
        g = f["geometry"]
        parts = g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]
        c = cables.setdefault(p["id"], {"id": p["id"], "name": p["name"], "color": p.get("color") or "#7fd4ff", "lines": []})
        for line in parts:
            ls = shapely.LineString(line)
            if ls.length > 0.2:
                ls = ls.simplify(0.02, preserve_topology=False)
            fl = flat_ring(ls.coords)
            if len(fl) >= 4:
                c["lines"].append(delta(fl))
    out = [c for c in cables.values() if c["lines"]]
    out.sort(key=lambda c: c["name"].lower())
    lp = []
    for f in land:
        x, y = f["geometry"]["coordinates"]
        lp.append({"id": f["properties"]["id"], "name": f["properties"]["name"], "x": q2(x), "y": q2(y)})
    doc = {
        "meta": {"source": "TeleGeography Submarine Cable Map — open data (CC BY-NC-SA 3.0), routes are schematic",
                 "fetched": time.strftime("%Y-%m-%d"), "encoding": "lines: delta-encoded [lon,lat]×100 ints"},
        "cables": out,
        "landings": lp,
    }
    with open(os.path.join(OUT, "cables.json"), "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"cables: {len(out)} systems, {sum(len(l) // 2 for c in out for l in c['lines'])} vertices, {len(lp)} landing points")


# ----------------------------------------------------------------------------- trade
PORT = {
    "shanghai": (121.85, 31.25), "singapore": (103.83, 1.25), "rotterdam": (4.05, 51.95), "losangeles": (-118.26, 33.73),
    "newyork": (-74.04, 40.67), "rastanura": (50.17, 26.65), "ningbo": (121.9, 29.9), "novorossiysk": (37.8, 44.7),
    "piraeus": (23.6, 37.94), "tubarao": (-40.24, -20.29), "qingdao": (120.3, 36.07), "porthedland": (118.6, -20.3),
    "aktau": (51.17, 43.65), "alat": (49.41, 39.95),
}
NO_ARCTIC = ["northwest", "bering"]

CORRIDORS = [
    {"id": "asia-europe", "kind": "container", "legs": [("shanghai", "singapore"), ("singapore", "rotterdam")],
     "name": {"en": "Asia – Europe (Suez route)", "az": "Asiya – Avropa (Süveyş marşrutu)"},
     "desc": {"en": "The busiest container lane on Earth: Chinese and Southeast-Asian ports through Malacca, Bab el-Mandeb, the Suez Canal and Gibraltar to North-European hubs.",
              "az": "Dünyanın ən sıx konteyner xətti: Çin və Cənub-Şərqi Asiya limanlarından Malakka, Babül-Məndəb, Süveyş kanalı və Cəbəllütariq vasitəsilə Şimali Avropa mərkəzlərinə."}},
    {"id": "cape-route", "kind": "container", "legs": [("singapore", "rotterdam")], "avoid": ["suez", "babalmandab"],
     "name": {"en": "Cape of Good Hope diversion", "az": "Ümid burnu ətrafı alternativ yol"},
     "desc": {"en": "The long way round Africa — the route most Asia–Europe services took after Red Sea attacks began in late 2023.",
              "az": "Afrikanın ətrafından uzun yol — 2023-cü ilin sonunda Qırmızı dənizdə hücumlar başlayandan sonra Asiya–Avropa reyslərinin çoxu bu yolu seçdi."}},
    {"id": "transpacific", "kind": "container", "legs": [("shanghai", "losangeles")],
     "name": {"en": "Trans-Pacific", "az": "Trans-Sakit okean"},
     "desc": {"en": "East Asia to the US West Coast (Los Angeles / Long Beach), on the great-circle track across the North Pacific.",
              "az": "Şərqi Asiyadan ABŞ-ın qərb sahilinə (Los-Anceles / Long-Biç), Şimali Sakit okeandan keçən böyük dairə üzrə."}},
    {"id": "transatlantic", "kind": "container", "legs": [("rotterdam", "newyork")],
     "name": {"en": "Trans-Atlantic", "az": "Trans-Atlantik"},
     "desc": {"en": "Northern Europe to the US East Coast through the English Channel.",
              "az": "Şimali Avropadan La-Manş vasitəsilə ABŞ-ın şərq sahilinə."}},
    {"id": "asia-useast", "kind": "container", "legs": [("shanghai", "newyork")],
     "name": {"en": "Asia – US East Coast (Panama)", "az": "Asiya – ABŞ şərq sahili (Panama)"},
     "desc": {"en": "All-water route from East Asia to New York through the Panama Canal.",
              "az": "Şərqi Asiyadan Panama kanalı vasitəsilə Nyu-Yorka tam su yolu."}},
    {"id": "gulf-asia", "kind": "oil", "legs": [("rastanura", "ningbo")],
     "name": {"en": "Persian Gulf – East Asia (crude)", "az": "Fars körfəzi – Şərqi Asiya (xam neft)"},
     "desc": {"en": "Tanker lane from the Gulf through Hormuz and Malacca to Chinese, Korean and Japanese refineries.",
              "az": "Körfəzdən Hörmüz və Malakka vasitəsilə Çin, Koreya və Yaponiya emal zavodlarına tanker xətti."}},
    {"id": "gulf-europe", "kind": "oil", "legs": [("rastanura", "rotterdam")],
     "name": {"en": "Persian Gulf – Europe (crude)", "az": "Fars körfəzi – Avropa (xam neft)"},
     "desc": {"en": "Gulf crude and products through Hormuz, Bab el-Mandeb and Suez (or the SUMED pipeline) to Europe.",
              "az": "Körfəz nefti və neft məhsulları Hörmüz, Babül-Məndəb və Süveyş (və ya SUMED boru kəməri) ilə Avropaya."}},
    {"id": "black-sea", "kind": "bulk", "legs": [("novorossiysk", "piraeus")],
     "name": {"en": "Black Sea – Mediterranean", "az": "Qara dəniz – Aralıq dənizi"},
     "desc": {"en": "Grain, oil and steel from Black Sea ports through the Bosphorus (Istanbul) and the Dardanelles.",
              "az": "Qara dəniz limanlarından taxıl, neft və polad İstanbul (Bosfor) və Çanaqqala boğazları vasitəsilə."}},
    {"id": "brazil-china", "kind": "bulk", "legs": [("tubarao", "qingdao")],
     "name": {"en": "Brazil – China (iron ore)", "az": "Braziliya – Çin (dəmir filizi)"},
     "desc": {"en": "Very large ore carriers from Brazil's Espírito Santo coast round the Cape of Good Hope to northern China.",
              "az": "Braziliyanın Espiritu-Santu sahilindən Ümid burnu ətrafından Şimali Çinə nəhəng filiz daşıyıcıları."}},
    {"id": "australia-china", "kind": "bulk", "legs": [("porthedland", "qingdao")],
     "name": {"en": "Australia – China (iron ore)", "az": "Avstraliya – Çin (dəmir filizi)"},
     "desc": {"en": "Pilbara iron ore from Port Hedland north through the Indonesian archipelago to Chinese steel mills.",
              "az": "Port-Hedlenddən Pilbara dəmir filizi İndoneziya arxipelaqı vasitəsilə Çin polad zavodlarına."}},
]

# Middle Corridor / Trans-Caspian International Transport Route: rail legs through the real junction cities (schematic),
# Caspian ferry leg routed on the maritime network.
MIDDLE = {
    "id": "middle-corridor", "kind": "multimodal",
    "name": {"en": "Middle Corridor (Trans-Caspian route)", "az": "Orta Dəhliz (Transxəzər marşrutu)"},
    "desc": {"en": "China – Europe overland alternative: rail across Kazakhstan to Aktau, ferry over the Caspian to Alat (Baku), then the Baku–Tbilisi–Kars railway to Türkiye. Rail legs are drawn through the junction cities.",
             "az": "Çin – Avropa quru alternativi: Qazaxıstandan Aktaya dəmir yolu, Xəzərdən Ələtə (Bakı) bərə, sonra Bakı–Tbilisi–Qars dəmir yolu ilə Türkiyəyə. Dəmir yolu hissələri qovşaq şəhərlərindən keçməklə çəkilib."},
    "rail1": [(80.42, 44.21), (76.95, 43.25), (73.76, 43.6), (68.79, 42.42), (65.51, 44.85), (61.67, 45.86), (55.2, 45.32), (51.17, 43.65)],
    "rail2": [(49.41, 39.95), (48.42, 40.02), (47.15, 40.62), (46.36, 40.68), (45.34, 40.99), (44.79, 41.72), (43.48, 41.4), (43.09, 40.6),
              (41.27, 39.9), (39.49, 39.75), (37.02, 39.75), (32.85, 39.93), (30.4, 40.77), (29.0, 41.0)],
}

CHOKEPOINTS = [
    {"id": "suez", "kind": "canal", "lat": 30.6, "lon": 32.34,
     "name": {"en": "Suez Canal", "az": "Süveyş kanalı"},
     "facts": {"lengthKm": 193.3, "opened": 1869, "transits": {"v": 26434, "year": 2023, "unit": "ships"},
               "oilMbd": {"v": 8.8, "year": 2023, "note": "incl. SUMED pipeline"}, "oilMbdRecent": {"v": 4.9, "year": "1H 2025"}},
     "desc": {"en": "Sea-level canal joining the Mediterranean and the Red Sea; saves ~8,900 km versus the Cape route between the Gulf and London. Red Sea attacks halved traffic from 2024.",
              "az": "Aralıq və Qırmızı dənizləri birləşdirən dəniz səviyyəsində kanal. 2024-cü ildən Qırmızı dənizdəki hücumlar trafiki təxminən yarıya endirdi."},
     "sources": ["Suez Canal Authority (via Britannica / SIS Egypt)", "US EIA World Oil Transit Chokepoints (2026 update)"]},
    {"id": "panama", "kind": "canal", "lat": 9.08, "lon": -79.68,
     "name": {"en": "Panama Canal", "az": "Panama kanalı"},
     "facts": {"lengthKm": 82, "opened": 1914, "transits": {"v": 9944, "year": "FY2024", "unit": "deep-draft ships"}, "maxDraftM": 15.2},
     "desc": {"en": "Lock canal over the isthmus, lifting ships 26 m to Gatun Lake. The 2023–24 drought cut daily transits sharply; Neopanamax locks opened in 2016.",
              "az": "Gəmiləri 26 m yüksəkliyə, Qatun gölünə qaldıran şlüzlü kanal. 2023–24 quraqlığı gündəlik keçidləri kəskin azaltdı; Neopanamaks şlüzləri 2016-da açıldı."},
     "sources": ["Panama Canal Authority FY2024 report", "Panama Canal Authority — Neopanamax locks (50 ft TFW draft)"]},
    {"id": "hormuz", "kind": "strait", "lat": 26.57, "lon": 56.45,
     "name": {"en": "Strait of Hormuz", "az": "Hörmüz boğazı"},
     "facts": {"minWidthKm": 33, "oilMbd": {"v": 20.9, "year": 2023}, "oilMbdRecent": {"v": 20.9, "year": "1H 2025"}},
     "desc": {"en": "The only sea exit of the Persian Gulf — the world's most important oil chokepoint by share of crude exports.",
              "az": "Fars körfəzinin dənizə yeganə çıxışı — xam neft ixracındakı payına görə dünyanın ən vacib neft darboğazı."},
     "sources": ["US EIA World Oil Transit Chokepoints (2026 update)"]},
    {"id": "malacca", "kind": "strait", "lat": 2.9, "lon": 100.9,
     "name": {"en": "Strait of Malacca", "az": "Malakka boğazı"},
     "facts": {"lengthKm": 900, "minWidthKm": 2.7, "oilMbd": {"v": 23.7, "year": 2023}, "oilMbdRecent": {"v": 23.2, "year": "1H 2025"}},
     "desc": {"en": "Between Sumatra and the Malay Peninsula; the shortest sea link between the Indian Ocean and the Pacific. Narrowest at the Phillips Channel in the Singapore Strait.",
              "az": "Sumatra ilə Malakka yarımadası arasında; Hind və Sakit okeanlar arasında ən qısa dəniz yolu. Ən dar yeri Sinqapur boğazındakı Fillips kanalıdır."},
     "sources": ["US EIA World Oil Transit Chokepoints (2026 update)"]},
    {"id": "bosphorus", "kind": "strait", "lat": 41.12, "lon": 29.06,
     "name": {"en": "Bosphorus (Istanbul Strait)", "az": "Bosfor (İstanbul boğazı)"},
     "facts": {"lengthKm": 31, "minWidthKm": 0.7},
     "desc": {"en": "Winding strait through Istanbul that, with the Dardanelles, is the Black Sea's only link to the oceans; transit governed by the 1936 Montreux Convention.",
              "az": "İstanbulun içindən keçən dolanbac boğaz; Çanaqqala ilə birlikdə Qara dənizin okeanlara yeganə çıxışıdır. Keçid 1936 Montrö konvensiyası ilə tənzimlənir."},
     "sources": ["Encyclopaedia Britannica — Bosporus"]},
    {"id": "babelmandeb", "kind": "strait", "lat": 12.58, "lon": 43.33,
     "name": {"en": "Bab el-Mandeb", "az": "Babül-Məndəb boğazı"},
     "facts": {"minWidthKm": 29, "oilMbd": {"v": 9.3, "year": 2023}, "oilMbdRecent": {"v": 4.2, "year": "1H 2025"}},
     "desc": {"en": "Southern gate of the Red Sea between Yemen and Djibouti; every Suez transit also passes here.",
              "az": "Yəmən ilə Cibuti arasında Qırmızı dənizin cənub qapısı; Süveyşdən keçən hər gəmi buradan da keçir."},
     "sources": ["US EIA World Oil Transit Chokepoints (2026 update)"]},
    {"id": "gibraltar", "kind": "strait", "lat": 35.96, "lon": -5.6,
     "name": {"en": "Strait of Gibraltar", "az": "Cəbəllütariq boğazı"},
     "facts": {"lengthKm": 58, "minWidthKm": 13},
     "desc": {"en": "Atlantic gateway of the Mediterranean between Spain and Morocco.",
              "az": "İspaniya ilə Mərakeş arasında Aralıq dənizinin Atlantikaya qapısı."},
     "sources": ["Encyclopaedia Britannica — Strait of Gibraltar"]},
]


def route(a, b, avoid=()):
    r = sr.searoute(list(PORT[a]) if isinstance(a, str) else list(a), list(PORT[b]) if isinstance(b, str) else list(b),
                    units="km", append_orig_dest=True, restrictions=NO_ARCTIC + list(avoid), return_passages=True)
    return r["geometry"]["coordinates"], float(r["properties"]["length"]), r["properties"].get("traversed_passages", [])


def simplify_line(coords, tol=0.05):
    ls = shapely.LineString(coords)
    return [[round(x, 3), round(y, 3)] for x, y in ls.simplify(tol, preserve_topology=False).coords]


def line_km(pts):
    return sum(hav_km(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def build_trade():
    corridors = []
    for c in CORRIDORS:
        legs, km, passages = [], 0.0, []
        coords = []
        for a, b in c["legs"]:
            pts, L, ps = route(a, b, c.get("avoid", ()))
            km += L
            passages += [p for p in ps if p not in passages]
            coords += pts if not coords else pts[1:]
        if "avoid" in c and any(p in passages for p in c["avoid"]):
            raise RuntimeError(f"{c['id']} still traverses {passages}")
        legs.append({"mode": "sea", "pts": simplify_line(coords)})
        corridors.append({"id": c["id"], "kind": c["kind"], "name": c["name"], "desc": c["desc"],
                          "lengthKm": round(km), "passages": passages, "legs": legs})
        print(f"  {c['id']}: {round(km)} km via {passages}")
    # Middle Corridor
    sea, Ls, _ = route("aktau", "alat")
    legs = [
        {"mode": "rail", "pts": [list(p) for p in MIDDLE["rail1"]]},
        {"mode": "sea", "pts": simplify_line(sea, 0.02)},
        {"mode": "rail", "pts": [list(p) for p in MIDDLE["rail2"]]},
    ]
    km = line_km(MIDDLE["rail1"]) + Ls + line_km(MIDDLE["rail2"])
    corridors.append({"id": MIDDLE["id"], "kind": MIDDLE["kind"], "name": MIDDLE["name"], "desc": MIDDLE["desc"],
                      "lengthKm": round(km), "lengthApprox": True, "passages": [], "legs": legs})
    print(f"  middle-corridor: ~{round(km)} km (rail legs as straight hops between junctions)")
    doc = {
        "meta": {"routing": "searoute (Eurostat SeaRoute / MARNET maritime network, EUPL)",
                 "chokepoints": "US EIA World Oil Transit Chokepoints (rev. 2026-03), Suez Canal Authority, Panama Canal Authority, Britannica"},
        "corridors": corridors,
        "chokepoints": CHOKEPOINTS,
    }
    with open(os.path.join(OUT, "trade.json"), "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"trade: {len(corridors)} corridors, {len(CHOKEPOINTS)} chokepoints")


def main():
    os.makedirs(OUT, exist_ok=True)
    places = cached("ne_10m_populated_places.geojson", NE_URL.format("ne_10m_populated_places"))["features"]
    rows, countries = build_countries(places)
    build_cities(places, rows, countries)
    build_cables()
    build_trade()
    for fn in ("countries.json", "countries_index.rle", "cities.json", "cables.json", "trade.json"):
        print(f"  {fn}: {os.path.getsize(os.path.join(OUT, fn)) / 1024:.0f} KB")


if __name__ == "__main__":
    sys.exit(main())
