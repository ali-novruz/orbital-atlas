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
| 3D terrain + sea floor | NOAA NCEI ETOPO 2022 (3′ global, 1′ over Himalaya-Tibet, Caucasus, Alps, Andes), vertex-displaced, 1×–12× exaggeration | static |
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
| This week's flyby trajectories (±7 d, ≤ 0.05 au) | NASA JPL SBDB CAD + JPL Horizons vectors | 6 h |
| SOHO, DSCOVR, JWST orbits | NASA JPL Horizons (within each published ephemeris window) | 12 h |
| Moon's path, Sun–Earth L1/L2 | astronomy-engine ephemeris + restricted three-body solution | every frame |
| Aircraft in flight (off by default) | OpenSky Network | 15 min |
| News | Spaceflight News API | 5 min |

The **Data sources** button (top bar) shows every feed with its last fetch time and any error.

## Near space (cislunar view)

Zoom out (mouse wheel, or **Near space** under the globe) and the globe hands over to a true-scale near-space
scene (1 unit = 6,371 km, nothing scaled except marker sizes):

- **The Moon's real path** over ±14 days, and lunar-distance rings (1, 5, 10, 20 LD) in the ecliptic plane.
- **Sun–Earth L1 and L2**, solved from the restricted three-body problem for the Sun and the Earth–Moon
  barycentre at today's distance (within 5–6 km of JPL Horizons' own L1/L2 points), with the Sun–Earth line.
- **SOHO and DSCOVR at L1, JWST at L2** on their JPL Horizons ephemerides. Their orbits are drawn in the rotating
  Sun–Earth frame (as halo orbits are usually shown); the markers are the true positions now. JWST's 3D model sits
  on its Horizons position; when the ephemeris doesn't cover the time, its dossier says it falls back to a modelled
  halo and why.
- **This week's asteroid flybys** (JPL CAD, within 0.05 au, ±7 days) on their real JPL Horizons trajectories
  (hourly, 10-minute samples near closest approach for the ones inside 0.005 au), with live positions.
  Line brightness peaks at closest approach; the already-flown part is dimmer.

Click an asteroid, L1/L2, SOHO or DSCOVR (or a row in *This week's flybys in 3D* in the Now tab) and the camera
flies there; the dossier shows the closest-approach distance (LD and km, with the 3σ range), time and its
uncertainty, speed relative to Earth and v∞, diameter (measured, or the H-magnitude range), plus live distance
and speed. **Esc** goes back to the near-space overview; **Back to Earth** flies home. Far out, the camera stops
co-rotating with the Earth so the scene holds still against the stars.

Deep links: `?near`, `?neo=2026 WD`, `?l1`, `?l2`, `?jwst`.

Accuracy check: `npx tsx scripts/deepspace_probe.ts <out>` then `npx tsx scripts/verify_deepspace.ts <out>.flybys.json`
— each Horizons trajectory's closest approach matches the JPL CAD distance to < 1 km and time to ≤ 2 s; L1/L2 match
Horizons IDs 31/32 within 6 km; the Moon matches Horizons 301 within ~14 km.

## Look up from the ground (sky watch)

Pick a place: search a city (Open-Meteo geocoding), **double-click anywhere on the globe**, or use
*Use my location* in the Now tab. The place gets:

- **Visible passes of the ISS, Tiangong and Hubble for the next 72 h** — only real naked-eye passes:
  satellite ≥ 10° up, in sunlight (Earth's shadow cone), and the observer's Sun ≤ −6° (dark sky).
  Computed in the browser's worker with SGP4 on the current CelesTrak elements; each pass lists where it
  appears, peaks and disappears (and why: horizon, Earth's shadow or dawn), local times, and the hourly
  cloud-cover forecast (Open-Meteo) for that moment.
- Each pass drawn in 3D along the satellite's real path, plus the ring inside which the ISS is ≥ 10° up.
- **Look up from here**: the camera lands on the spot and raises its head. You see the real sky above that
  place right now — stars, constellation figures, the Moon, the planets (astronomy-engine), daylight/twilight
  scattering, the live satellites crossing — with a compass horizon ring, 30°/60° altitude circles and each
  pass arc labelled with local times. Drag to look around, scroll to zoom, **Esc** to fly back.
- **Watch this pass** jumps time to just before the pass and runs it at 10× in the sky view.

Deep link: `?obs=40.38,49.89&sky` (optionally `&az=…&el=…`, `&t=<ISO time>`).

Accuracy check: `scripts/passes_cli.ts` vs `scripts/verify_passes.py` (Skyfield + JPL DE421) on the same TLEs
agree to 1–3 s and ≤ 0.5° (Baku, Istanbul, Reykjavik, Quito, 72 h).

## Controls

| Key / action | Does |
|---|---|
| Drag, wheel, pinch | Orbit and zoom (the camera tilts toward the horizon as you descend) |
| Click | Select a satellite, quake, event, launch site, aircraft or the Moon |
| `/` | Search satellites, places, events, launches |
| `T` | Guided tour of what is happening right now |
| `B` | Mission Broadcast / Ambient mode (panels hidden, cinematic rotation across live events, `?ambient` / `?broadcast`) |
| `P` / `Shift+P` | High-res PNG Snapshot / Poster (`P`: telemetry poster, `Shift+P`: pure 3D frame) |
| `←` / `→` / `F` | Previous / next stop and fullscreen while in Broadcast mode |
| `1`–`8` | Toggle layers |
| `Space` | Pause / resume time |
| `L` | Back to live time |
| `M` | Generative sound on/off |
| `H` | Hide the interface |
| `Esc` | Leave the ground sky view / clear selection / leave ride-along |
| Double-click globe | Make that spot your sky-watch point |
| Timeline | Drag to replay the last 7 days; quakes reappear in order |

Satellite dossier → **Ride along** follows the satellite in space.

## Architecture

- `server/api.ts` — live-data gateway: one route per feed, TTL + atomic disk cache, upstream back-off,
  payload trimming. Upstream failures are reported, never papered over.
- `src/astro/` — reference frames (true equator & equinox of date), sidereal time, Sun/Moon.
- `src/globe/` — displaced terrain (camera-centred log-polar grid, ETOPO heights, DEM normals, sun self-shadowing,
  alpenglow), single-scattering atmosphere (the terrain integrates in-scatter to the real surface so peaks cut
  silhouettes into the limb), `relief.ts` lifts markers / tracks / clouds over the exaggerated mountains.
- `src/layers/` — instanced GPU layers; satellites are propagated with SGP4 in a worker and extrapolated
  on the GPU with two-body gravity between updates.
- `src/ui/` — panel, timeline, charts. `src/audio/` — WebAudio synthesis, no samples.
- Loading: progressive boot (4K maps + 6′ elevation first, 8K / 3′ / 1′ patches stream in after the first frame),
  images decoded with `createImageBitmap` and elevation in `globe/height.worker.ts` (off the main thread), one GPU
  upload per frame, single-channel masks as R8/RG8, shaders linked in parallel (`Renderer.compileAsync`). Vendor
  chunks (`three`, `three-fx`, `astro`); Broadcast, Snapshot, procedural craft and the GLTF/Draco/KTX2 loaders load
  on demand. `server/serve.ts` serves brotli/gzip, immutable caching for hashed files, ETag revalidation.
- `scripts/perf/` — real-Chrome probes on the hardware GPU (they run the gateway on a temp copy of `.cache/`):
  `boot.mjs` (cold start), `load.mjs` (all layers + leak cycles, WebGL memory accounting), `jank.mjs`
  (dropped frames at display rate), `regress.mjs` (feature regression suite). Set `ATLAS_APP_ROOT` to probe another
  checkout. Results land in `reports/perf/`.
- `scripts/build_assets.py` — rebuilds `public/assets/` from the raw NASA/HYG sources (see header).
- `scripts/build_terrain.py` — builds the elevation assets from NOAA ETOPO 2022 OPeNDAP blocks and checks them
  (Everest, Elbrus, Mont Blanc, Aconcagua, Mariana Trench, Baku).

Texture credits: NASA Earth Observatory / GIBS, NASA SVS, NASA LRO, NOAA NCEI ETOPO 2022,
HYG Database, d3-celestial (BSD-3).
