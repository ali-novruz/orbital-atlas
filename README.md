# Orbital Atlas

A live 3D view of Earth and near space in the browser. Everything on screen comes from public, key-less
scientific feeds or is computed from physics in your browser. Nothing is simulated or made up: when a
feed is down the interface says so.

## Run

```bash
npm install
npm start          # builds, then serves on http://localhost:5173
```

On Windows you can also double-click **`start.cmd`**: it installs, builds, opens the browser and keeps the
server running in its window. The live data comes through this local server, so keep it running; if it
stops, the page shows a banner and reloads every feed by itself once the server is back.

Development with hot reload: `npm run dev` (same port; the live-data gateway runs inside Vite).

Node 20+ is required. The first start downloads the satellite catalogue from CelesTrak and caches it in
`.cache/`. CelesTrak allows one download per catalogue every two hours, so keep `.cache/` between runs.

## What you see

| On screen | Source | Refresh |
|---|---|---|
| Earth day side | NASA Blue Marble Next Generation (GIBS), 8K | static |
| City lights | NASA Black Marble (VIIRS), warm emitters only | static |
| Clouds | clouds.matteason.co.uk geostationary IR composite (updated every 3 h upstream) | polled hourly |
| Sun position, terminator, Moon | astronomy-engine ephemeris (real time) | every frame |
| Stars & Milky Way | NASA SVS Deep Star Maps 2020, HYG v4.1 catalogue | static |
| 15,000+ satellites | CelesTrak GP elements, SGP4 in a Web Worker | 2 h |
| Earthquakes (7 days, M2.5+) | USGS | 1 min |
| Wildfires (last 21 d), volcano reports (last year), storms, ice | NASA EONET | 10 min |
| Aurora oval | NOAA SWPC OVATION nowcast | 5 min |
| Kp, solar wind, IMF Bz, X-ray flux, flares, NOAA scales | NOAA SWPC / GOES | 1–10 min |
| Live Sun images (6 channels) | NASA SDO | 15 min |
| Upcoming launches, people in space | The Space Devs Launch Library 2 | 30–60 min |
| Asteroid close approaches | NASA JPL SBDB | 1 h |
| Aircraft in flight (off by default) | OpenSky Network | 15 min |
| News | Spaceflight News API | 5 min |

The **Data sources** button (top bar) shows every feed with its last fetch time and any error.

## Controls

| Key / action | Does |
|---|---|
| Drag, wheel, pinch | Orbit and zoom (the camera tilts toward the horizon as you descend) |
| Click | Select a satellite, quake, event, launch site, aircraft or the Moon |
| `/` | Search satellites, places, events, launches |
| `T` | Guided tour of what is happening right now |
| `1`–`8` | Toggle layers |
| `Space` | Pause / resume time |
| `L` | Back to live time |
| `M` | Generative sound on/off |
| `H` | Hide the interface |
| `Esc` | Clear selection / leave ride-along |
| Timeline | Drag to replay the last 7 days; quakes reappear in order |

Satellite dossier → **Ride along** follows the satellite in space.

## Architecture

- `server/api.ts` — live-data gateway: one route per feed, TTL + atomic disk cache, upstream back-off,
  payload trimming. Upstream failures are reported, never papered over.
- `src/astro/` — reference frames (true equator & equinox of date), sidereal time, Sun/Moon.
- `src/globe/` — Earth shader (day/night, ocean glint, relief, cloud shadows) and single-scattering atmosphere.
- `src/layers/` — instanced GPU layers; satellites are propagated with SGP4 in a worker and extrapolated
  on the GPU with two-body gravity between updates.
- `src/ui/` — panel, timeline, charts. `src/audio/` — WebAudio synthesis, no samples.
- `scripts/build_assets.py` — rebuilds `public/assets/` from the raw NASA/HYG sources (see header).

Texture credits: NASA Earth Observatory / GIBS, NASA SVS, NASA LRO, Solar System Scope (CC BY 4.0),
HYG Database, d3-celestial (BSD-3).
