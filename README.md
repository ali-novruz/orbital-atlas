# Orbital Atlas

A live 3D view of Earth and near space in the browser, plus a geography atlas and classroom studio on the same
globe. Everything on screen comes from public, key-less scientific feeds, published reference datasets, or is
computed from physics in your browser. Nothing is simulated or made up: when a feed is down the interface says so.
English and Azerbaijani throughout (`AZ | EN` in the top bar, or `?lang=az`).

## Run

```bash
npm install
npm start          # builds, then serves on http://localhost:5173 (this computer only)
```

The server listens on `127.0.0.1` only: the gateway fetches the internet on your behalf, so it is not offered to
the local network by default. To open it to other devices on purpose: `HOST=0.0.0.0 npm run serve`
(PowerShell: `$env:HOST='0.0.0.0'; npm run serve`). `PORT` changes the port. The same `HOST` applies to `npm run dev`.

On Windows you can also double-click **`start.cmd`**: it installs, builds, opens the browser and keeps the
server running in its window. The live data comes through this local server, so keep it running; if it
stops, the page shows a banner and reloads every feed by itself once the server is back.

Development with hot reload: `npm run dev` (same port; the live-data gateway runs inside Vite).

Node 20+ is required. The first start downloads the satellite catalogue from CelesTrak and caches it in
`.cache/`. CelesTrak allows one download per catalogue every two hours, so keep `.cache/` between runs.
ERA5 climate normals (2015–2024, a closed period) are kept in `.cache/era5/` without expiry: each 0.05° cell is
fetched from Open-Meteo's archive once, ever. The archive has a daily per-IP quota; when it is used up, places
already in `.cache/era5/` still open, and new ones say so in plain language (AZ / EN) until the quota resets
(00:00 UTC).

## Live deployment

- **Site:** https://orbital-atlas-live.vercel.app — Vercel serves the static build (`vercel.json`); every push to
  `main` redeploys it. `/api/*` is rewritten to the gateway by `middleware.ts`, so the page stays same-origin (no CORS).
- **Gateway:** https://orbital-api.alinovruz.tech — `docker-compose.vps.yml` in `/docker/orbital-atlas` on the VPS,
  behind the Traefik already running there (no host port). `.cache/` is a bind mount and survives rebuilds.
  `middleware.ts` (Vercel) adds the visitor IP and a shared `ATLAS_EDGE_KEY` (Vercel env + VPS `.env`); the gateway
  trusts that IP only with the key, so direct hits on the origin cannot dodge the rate limit.
- **Update the gateway:**
  `ssh root@89.116.236.208 'cd /docker/orbital-atlas && git pull && docker compose -f docker-compose.vps.yml up -d --build'`
- **Check the live site:** `QA_BASE=https://orbital-atlas-live.vercel.app node scripts/qa_e2e.mjs shots/live`

## Graphics quality

Three tiers, picked from the hardware at boot and changeable in the Layers rail (**Graphics**: Auto / High / Medium /
Low, stored per browser; the page reloads). URL override: `?quality=high|medium|low` (`?full` = high, `?lite` = low).

| | High (desktops) | Medium (≤ 4 cores / ≤ 4 GB, tablets) | Low (phones, ≤ 2 GB, Data Saver) |
|---|---|---|---|
| Pixel ratio | ≤ 2 | ≤ 1.5, dynamic down to 1 | ≤ 1.5, dynamic down to 1 |
| Earth maps / relief | 8K, 3′ + 1′ patches | 4K, 6′ | 4K, 6′; 2K sky + Moon |
| Live clouds | 8192 px | 4096 px | 2048 px |
| Globe mesh | 480 × 960 | 360 × 720 | 240 × 480 |
| Solar System maps | 4K close-ups | 2K | 2K |
| At rest | display rate | 30 fps | 30 fps |

Every tier keeps every layer, mode and language. Large maps upload in time-budgeted strips, shaders link in parallel
before a mode's first frame, and background tabs neither render nor poll. Measure with
`npm run perf:devices -- <label>` (desktop, CPU-throttled laptop, Android and iPhone emulation on slow 4G);
`node scripts/perf/devices-table.mjs before1.json,before2.json after1.json,after2.json` prints the median comparison.
Measured before / after: `reports/perf/devices-table.md` (runs interleaved on one machine; raw runs in
`reports/perf/devices/`).

## Release QA

```bash
npm run typecheck
npm run build
npm run qa          # builds, then every suite below in real Chrome; exit code 1 on any failure
```

`npm run qa` runs `scripts/qa.mjs`: `server` (gateway without the internet: loopback-only bind, ERA5 disk cache
across a restart, 429 quota handling), `e2e` (`qa_e2e.mjs`), `studio`, `human`, `climate`, `physio`, `p0`, `p1`,
`solar` (`verify_solar.mjs`: lazy loading, orientation vs astronomy-engine, Saturn close-up, scales, URL, memory
round trips, AZ/EN, phone). One suite:
`node scripts/qa.mjs human` or `npm run qa:human`. Each suite starts its own production server on a temp copy of
`.cache/` (ERA5 normals are shared with `.cache/era5/`; `tle.*` and the other feeds are never written).
`scripts/verify_release.mjs` re-checks the release fixes with screenshots in `shots/release/` (compare framing,
lesson pins, stale badge, ERA5 disk cache / quota message, EN + AZ).

## Workspaces

The switcher in the top bar (`Space | Geography | Lessons & Quiz | Solar System`, AZ: `Kosmos | Coğrafiya |
Dərs / Quiz | Günəş Sistemi`) keeps the worlds apart:

- **Space** — satellites, launches, aurora, aircraft, near space, sky watch, Broadcast.
- **Geography** — cartography, physical, climate and political / human / economic geography. Space traffic is
  hidden while you are here.
- **Lessons & Quiz** — guided 3D lesson tours and a map quiz built on the geography layers.
- **Solar System** — leave Earth: the Sun, 8 planets, 5 dwarf planets and 11 major moons in 3D at their real
  positions right now (see below). Its own scene and WebGL context; the Earth stops rendering meanwhile and comes
  back exactly as it was left.

Switching is clean in both directions: leaving Geography switches every geography layer off (and closes its
cutaway, probe, docks, highlights and dossiers) and remembers which ones were on; coming back restores exactly
those, including layers that were still loading when you left. Space layers are stashed and restored the same
way, and the sky view, Broadcast and the tour end when you leave Space. Picking a geography result from the search
while in Space opens Geography (and a satellite picked elsewhere goes back to Space), so nothing is ever selected
on a hidden layer.

## What you see

| On screen | Source | Refresh |
|---|---|---|
| Earth day side | NASA Blue Marble Next Generation (GIBS), 8K | static |
| City lights | NASA Black Marble (VIIRS), warm emitters only | static |
| 3D terrain + sea floor | NOAA NCEI ETOPO 2022 (3′ global, 1′ over Himalaya-Tibet, Caucasus, Alps, Andes), vertex-displaced, 1×–12× exaggeration | static |
| Clouds, day side | NASA GIBS VIIRS (NOAA-20) daily cloud optical thickness, decoded from NASA's palette | daily |
| Clouds, night side | clouds.matteason.co.uk geostationary IR composite (updated every 3 h upstream) | polled hourly |
| Tectonic plates | PB2002 (Bird 2003): 52 plates, 1,579 boundaries (subduction, ridge / rift, transform) | static |
| 3D spacecraft & rockets | NASA 3D Resources GLBs + engineered PBR models, on live orbits / launches | on demand |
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
| News | Spaceflight News API (pictures through the gateway, see Architecture) | 5 min |

Geography (each dataset is fetched only when its layer is first switched on):

| On screen | Source | Refresh |
|---|---|---|
| Graticule, 24 time zones, seasons / 23.5° tilt, distance & elevation profile | Natural Earth 1:10m time zones; astronomy-engine; NOAA ETOPO 2022 | static / live clock |
| 33 rivers, 19 lakes | Natural Earth 1:10m; lengths / discharge from Wikidata (QIDs) + reference values | static |
| 131 landforms & marine features (continents, oceans, seas, straits, canals, deserts, plains, plateaus, ranges, 22 summits, 12 trenches) | Natural Earth + Wikidata, ETOPO cell values | static |
| 23 warm / cold ocean currents | NOAA Ocean Service + Tomczak & Godfrey schematics, checked offshore | static |
| Earth's interior cutaway | PREM (Dziewonski & Anderson 1981) | static |
| Köppen-Geiger climate zones (1991–2020, 30 classes) | Beck et al. 2023, *Scientific Data* 10:724 (CC BY 4.0) | static |
| Biomes / natural zones | RESOLVE Ecoregions 2017 (Dinerstein et al.) | static |
| Winds, pressure belts, monsoons, Hadley / Ferrel / polar cells, ITCZ | climatological model by month | static |
| Live weather + 12-month climatogram at any point | Open-Meteo forecast + ERA5 archive 2015–2024 | 15 min / on disk, no expiry |
| 242 countries (fill, borders, dossiers) | Natural Earth 1:50m; facts from mledoze/countries (ODbL); Azerbaijani names from Wikidata | static |
| Population, GDP, GDP per person, growth, density, urban share, life expectancy | World Bank WDI (latest year per country) | 12 h |
| 761 cities incl. 24 megacities and 54 Caucasus places | Natural Earth populated places + UN WUP 2018 | static |
| 714 submarine cables, 1,929 landing stations | TeleGeography (CC BY-NC-SA 3.0); cable details live | 24 h |
| Sea-trade corridors, Middle Corridor, 7 chokepoints | Eurostat SeaRoute network; EIA, SCA, ACP figures | static |
| Flags | flagcdn.com through the gateway | 7 d |

The **Data sources** button (top bar) shows every feed with its last fetch time and any error. The badge under
the clock reads plain `Live` only while every running feed is fresh; otherwise it counts them, e.g.
`Live · 1 stale` / `Canlı · 1 bayat` (the gateway is serving a feed's last good copy) or `· 1 down` / `· 1 əlçatmaz`
(nothing to show), with the feed names on hover.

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

## Solar System

One click on **Solar System / Günəş Sistemi** leaves Earth for the whole Solar System in real time:

- **Bodies:** the Sun (animated 3D plasma/convection shader + volumetric corona streamers + live NASA SDO projection across 6 wavelengths + natural photosphere); Mercury, Venus, Earth, Mars, Jupiter, Saturn, Uranus, Neptune; the dwarf planets Pluto, Ceres, Eris, Haumea (drawn as its measured triaxial ellipsoid) and Makemake; the Moon, Io, Europa, Ganymede, Callisto, Titan, Enceladus, Phobos, Deimos, Triton and Charon.
- **Small-body belts, comets, deep-space probes & Heliosphere:**
  - **7,500 real JPL SBDB small bodies** rendered in 3 GPU-instanced draw calls (`public/assets/solar/belts.bin`): 4,000 Main Asteroid Belt objects (2.15–3.20 AU with Kirkwood gaps), 1,500 Jupiter Trojans (L4/L5), and 2,000 Kuiper Belt objects (30–64 AU).
  - **Comets (`/api/solar-comets`):** 1P/Halley, 2P/Encke, 67P/Churyumov-Gerasimenko plus live active JPL SBDB comets with physical anti-solar cyan ion tails and curved golden dust tails.
  - **9 Deep Space Probes (`/api/solar-probes`):** Voyager 1, Voyager 2, New Horizons, Parker Solar Probe, Juno, Europa Clipper, Psyche, ESA Juice, and JWST with real JPL Horizons heliocentric state vectors, historical cruise trajectories, and NASA 3D GLB / procedural PBR models.
  - **Asymmetric Heliosphere & Habitable Zone:** Termination Shock (~90 AU) & Heliopause (~121 AU nose, ~265 AU heliotail) oriented to the LISM inflow apex, plus a toggleable conservative Habitable Zone ring (0.95–1.67 AU, Kopparapu et al. 2013) and 3D planetary spin-axis overlays.
- **Solar Science Lab:**
  - **3D Interior Cutaways** for 17 bodies (Sun, all 8 planets, Pluto, Ceres, Moon, Io, Europa, Ganymede, Titan, Enceladus) with camera-tracking procedural cross-sections and interactive 3D layer labels.
  - **Side-by-Side True-Scale 3D Comparison** (`?cmp=earth,jupiter&cmpcut=1`) comparing any two worlds at exact relative diameter with live spin, axial tilt, optional dual interior cutaways, and a 16-row physical/orbital table.
  - **Time Machine & Kepler Orrery (1800–2299)** (`?tm=1`) with bidirectional signed-log rate easing (`−10 yr/s … +10 yr/s`), date jumps, live 2D SVG top-down orrery, vis-viva orbital speeds (`km/s`), and elapsed orbit counters.
  - **Enriched Dossiers:** atmospheric composition bars, surface pressure, NSSDC solar day vs sidereal rotation, light-time from the Sun, interactive Earth weight calculator, and spacecraft mission timelines.
- **Positions & Spin:** planets, Pluto, Moon and Galilean moons from astronomy-engine (VSOP87 / JPL-fitted models); dwarf planets and remaining moons from JPL Horizons osculating elements (2026-11-28) with precession; IAU WGCCRE 2015 poles and prime meridians (retrograde Venus / Uranus / Triton).
- **Maps & Licenses:** real spacecraft mosaics (NASA / USGS Astrogeology / JHUAPL Public Domain; Solar System Scope **CC BY 4.0** for the Sun, major planets, Saturn rings, Earth clouds, and artist's-concept maps of Eris, Haumea and Makemake — full provenance in `reports/solar-textures.md` and `NOTICE.md`).
- **Two scales, blended smoothly:** *Visual* (radii ∝ √R, distances compressed, so every orbit fits) and *True scale* (every size and distance 1:1 real).
- **Lazy & leak-free:** the solar code, its CSS and its maps are a separate chunk fetched only when Solar System mode or a Solar lesson/quiz opens (Earth cold boot loads zero solar bytes); 4K maps stream in close-up and evict afterward; leaving the mode disposes every geometry, material, texture, and WebGL context.

Deep links: `?mode=solar`, `?mode=solar&body=saturn&cut=1`, `?mode=solar&body=voyager1`, `?mode=solar&cmp=earth,jupiter&cmpcut=1`, `?mode=solar&tm=1`, `?mode=solar&body=jupiter&scale=real` (Back / Forward follow the flights). Keys: `Esc` close compare / whole system, `Space` pause, `T` Time Machine, `V` visual / true scale.
Checks: `node scripts/verify_solar.mjs shots/solar` and `node scripts/verify_lab.mjs shots/lab` (also part of `npm run qa`).

## 3D spacecraft & rockets

Zoom close to a tracked craft and its real 3D model appears on its live SGP4 position with realistic attitude,
sunlight, earthshine and eclipse lighting: 18 optimized NASA GLBs (ISS, Hubble, JWST at L2, GOES, Chandra, Fermi,
SDO, Aqua, Aura, Landsat 8, Sentinel-6, Suomi NPP, GPM, ICESat-2, TDRS, CubeSat, Saturn V, Tiangong) and 8
engineered PBR models matched to constellations and launch vehicles (Starlink, OneWeb / Kuiper, GPS / Galileo /
GLONASS / BeiDou, Falcon 9, Soyuz 2.1b, Long March, Ariane 6 / Vega-C, Electron). Models and their decoders (GLTF /
Draco / KTX2 / meshopt) load on demand with distance LOD; nothing 3D is fetched at start-up.

## Geography

### Cartography & mathematical geography
Graticule with the equator, tropics, polar circles, prime meridian and date line; the 24 real time zones (click one
for its local time and offset); a seasons simulator for the 23.5° tilt (solstices, equinoxes, day length by
latitude); and a measure tool — great-circle distance between clicked points with the ETOPO 2022 elevation profile.
Pins read `ETOPO ~` values from the 1′ grid (a cell averages its slopes, so sharp summits read a few hundred metres
low); the preset cross-sections name their summits and show the surveyed heights the lessons quote (Bazardüzü
4,466 m, Elbrus 5,642 m, Everest 8,849 m, Aconcagua 6,961 m).

### Physical geography atlas
Rivers (oriented downstream, widening toward the mouth) and lakes draped on the relief; 131 searchable landform and
marine markers in 11 categories; 23 animated warm / cold ocean currents; and a true-scale cutaway of Earth's interior
(click a layer for depth, density, pressure, temperature, Vp / Vs). Unknown values are shown as "—", never estimated.

### Climatology & biogeography
Köppen-Geiger zones and biomes as surface overlays with filters; 3D winds, pressure centres, monsoons and the three
atmospheric cells by month; click anywhere for live weather and a 12-month climatogram (ERA5 normals).

### Political, human & economic geography
Click a country for its dossier (flag, capital and local time, area, World Bank indicators with their year, currency,
languages, neighbours, live capital weather). Cities, submarine cables (live details), sea-trade corridors and
chokepoints. **Compare** two countries or two cities side by side with a great-circle arc, distance and flight time;
the camera frames both places and the whole arc in the screen area the panels leave free (e.g. Azerbaijan–Japan).

### Lessons & Quiz (Earth & Solar System)
Ten guided 3D curriculum lesson tours in AZ & EN with grade/curriculum badges — **6 Earth & Geography tours** (37 stops: seasons & time zones; plate tectonics & the Ring of Fire; climate, winds & ocean currents; rivers, lakes & landforms; straits, canals & global trade; **Azerbaijan & the Caucasus**) plus **4 interactive 3D Solar System tours** (24 stops + 16 end-of-lesson multiple-choice concept checks):
1. **Solar System Architecture** (`solar-architecture`) — frost line, inner rocky planets vs outer gas & ice giants, 3D interior cutaways, Earth–Jupiter true-scale comparison, and 1:1 cosmic scale.
2. **Why Is Earth Habitable?** (`solar-habitable-zone`) — 3D conservative Habitable Zone ring (0.95–1.67 AU), Venus vs Earth vs Mars comparison, magnetosphere, and icy ocean moon Europa.
3. **Kepler's Laws, Orbital Speeds, Axial Tilt & Eclipses** (`solar-kepler-eclipses`) — live Time Machine Kepler orrery & vis-viva speeds, 3D spin axes on Earth (23.4°) and Uranus (97.8°), and the real 2026 Total Solar & Lunar Eclipses.
4. **Belts, Comets & Humanity's Farthest Voyagers** (`solar-belts-voyagers`) — Main Asteroid Belt & Ceres, Jupiter Trojans (L4/L5), Kuiper Belt, Comet 1P/Halley (2061 perihelion), Voyager 1–2, and the Heliopause.

The **3D Quiz** spans both **Earth/Geography** (61 questions across 5 categories + Mixed Atlas with real polygon/polyline scoring) and **Solar System** (`solar-all`, `solar-planets`, `solar-moons`, `solar-concepts` — 24 3D identification questions covering planets, dwarf planets, major moons, Asteroid/Trojan/Kuiper belts, and Voyager 1, plus 20 conceptual MCQs). **Teacher & Classroom Tools:** deterministic seeded teacher links (`?mode=studio&quiz=<cat>&len=<5|10>&seed=<SEED>`, `?mode=studio&lesson=<id>&step=<N>`), tamper-evident copyable **Student Result Codes** (`OA1|...`), Excel-safe UTF-8 BOM **CSV copy/download**, and a built-in **Teacher Result Code Collector** that verifies pasted student codes and exports a single class CSV. `A+` activates large-text projector mode; leaving any lesson or quiz restores the previous scene cleanly.

Deep links: `?mode=geo`, `?mode=studio`, `?lesson=azerbaijan-caucasus&step=1`, `?lesson=solar-habitable-zone&step=1` (also `solar-architecture`, `solar-kepler-eclipses`, `solar-belts-voyagers`, `seasons-time`, `tectonics-fire`, `climate-oceans`, `rivers-landforms`, `trade-chokepoints`), `?quiz=countries|capitals|mountains-rivers|straits-seas|climate-biomes|all|solar-all|solar-planets|solar-moons|solar-concepts&len=5&seed=CLASS7`, `?geo=grid,tz,seasons,measure`, `?physio=hydro,landforms,currents,interior`, `?climate=koppen|biomes,winds,probe&month=7`, `?probe=40.4,49.9`, `?human=political,cities,cables,trade`, `?country=AZE`, `?compare=AZE,JPN` or `?compare=city:Baku,city:London`.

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
| `←` / `→`, `Space` | Lessons: previous / next stop, auto-play |
| `Space` / `Enter`, `H`, `1`–`4` | Quiz: next question, hint, MCQ choice selection |
| `V` / `T` in Solar System | Toggle Visual ↔ True 1:1 scale / open Time Machine & Kepler Orrery |
| `Esc` in Lessons & Quiz | End the lesson or quiz; the globe returns to what it was before |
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
- `src/layers/geo|physio|climate|human/` — geography layers; `src/studio/` — Earth & Solar lesson tours (`lessons.ts`, `solar-lessons.ts`), 3D Earth/Solar & MCQ quiz (`quiz-data.ts`, `quiz-geom.ts`, `solar-quiz.ts`), seeded classroom links, result codes & CSV export (`share.ts`), and `controller.ts` (own lazy chunk).
- `src/solar/` — Solar System mode (own lazy chunk + CSS): `catalog.ts` (25 bodies), `ephem.ts` (ECLIPJ2000 positions & IAU spin), `scale.ts` (visual ↔ 1:1 scale), `belts.ts` (7,500 GPU-instanced JPL small bodies), `comets.ts` (anti-solar ion & dust tails), `probes.ts` & `models.ts` (9 deep-space probes + GLB/PBR models), `heliosphere.ts` (Termination Shock & Heliopause), `overlays.ts` (Habitable Zone ring, 3D axial tilt axis, quiz belt highlight), `interior.ts` & `lab-data.ts` (17 interior cutaways, atmospheres, missions), `compare.ts` (side-by-side true-scale 3D comparison), `scene.ts` (dedicated logarithmic-depth WebGL2 renderer & full teardown), `mode.ts` (UI, Time Machine / Kepler orrery, Studio-hosted bridge, URL sync).
- `server/solar.ts` — `/api/solar-probes` (JPL Horizons) & `/api/solar-comets` (JPL SBDB) cached gateways.
- `server/human.ts`, `server/climate.ts`, `server/place.ts` — World Bank / cable / flag, Open-Meteo and geocoding
  gateways (memory cache, back-off, byte caps; ERA5 normals also on disk in `.cache/era5/`, override with
  `ATLAS_ERA5_DIR`). Upstream failures carry a code (`quota` / `unreachable` / `upstream`) and, for quotas, the time
  they end, so the UI explains them in the user's language (`src/ui/upstream-msg.ts`). `server/media.ts` — `/api/img`, the same-origin proxy for the
  news / launch / crew pictures: only URLs from the current feeds; every redirect hop and the address actually
  connected must be public (no SSRF, no DNS rebinding); real image bytes only, ≤ 8 MB, 6 downloads at a time,
  64 MB LRU. A picture that can't be fetched is a 204 and the panel shows its "no picture" tile, so publishers'
  hot-link protection and dead links no longer cause failed requests.
- `src/ui/` — panel, timeline, charts, i18n (`i18n-*.ts` per feature). `src/audio/` — WebAudio synthesis, no samples.
- Globe labels from all layers share one declutter pass (most important first: lesson / compare / measure pins,
  selection, countries and big landforms, other landforms and chokepoints, cities, grid ticks) and never sit under
  the UI panels. On phones each sheet (layers, briefing panel, tool dock, lesson card) has its own space below the
  three-row top bar.
- Loading: progressive boot (4K maps + 6′ elevation first, 8K / 3′ / 1′ patches stream in after the first frame),
  images decoded with `createImageBitmap` and elevation in `globe/height.worker.ts` (off the main thread), one GPU
  upload per frame, single-channel masks as R8/RG8, shaders linked in parallel (`Renderer.compileAsync`). Vendor
  chunks (`three`, `three-fx`, `astro`); Broadcast, Snapshot, Lessons & Quiz, procedural craft and the GLTF / Draco /
  KTX2 loaders load on demand. Geography data (countries + index raster, cities, cables, trade, rivers / landforms,
  time zones, Köppen, biomes) and 3D models are fetched only when their layer is first switched on.
  `server/serve.ts` serves brotli/gzip, immutable caching for hashed files, ETag revalidation.
- `scripts/perf/` — real-Chrome probes on the hardware GPU (they run the gateway on a temp copy of `.cache/`):
  `boot.mjs` (cold start), `load.mjs` (all layers + leak cycles, WebGL memory accounting), `jank.mjs`
  (dropped frames at display rate), `regress.mjs` (feature regression suite). Set `ATLAS_APP_ROOT` to probe another
  checkout. Results land in `reports/perf/`. `modes.mjs` checks that start-up fetches no geography / 3D payload,
  runs load races (layers still loading when you leave Geography; fast mode round trips), then cycles Space →
  Geography (every layer, a dossier, a compare) → Lessons & Quiz → Space and records GPU geometries / textures /
  programs, DOM nodes, labels, listeners and JS heap after GC — they must stay flat.
- `scripts/qa_e2e.mjs` — end-to-end QA in real Chrome: EN + AZ × desktop + phone × all three workspaces (19 steps
  each): console errors, failed / ≥ 400 requests, broken images, overlapping UI text, UI panels overlapping each
  other, overlapping globe labels, labels under the UI, geography left over in Space.
- `scripts/verify_studio.mjs`, `verify_human.mjs`, `verify_climate.mjs`, `verify_physio.mjs`, `verify_solar.mjs`, `verify_lab.mjs`, `verify_solar_studio.mjs` — feature checks with real pointer clicks. All probes run the gateway on a temp copy of `.cache/`. `verify_server.mjs` checks the gateway against a local stand-in for Open-Meteo; `qa.mjs` runs them all (`npm run qa`).
- Build: a small Vite plugin points three's Draco / KTX2 default decoder URLs at `public/assets/draco|basis/`
  (the copies the loaders actually use), so no unused hashed decoder copies (~1.9 MB) land in `dist/`.
- `scripts/build_assets.py` — rebuilds `public/assets/` from the raw NASA/HYG sources (see header).
- `scripts/build_terrain.py` — builds the elevation assets from NOAA ETOPO 2022 OPeNDAP blocks and checks them
  (Everest, Elbrus, Mont Blanc, Aconcagua, Mariana Trench, Baku).

Texture & data credits: NASA Earth Observatory / GIBS, NASA SVS, NASA LRO, NASA SDO, USGS Astrogeology Science Center (public domain mosaics), Solar System Scope (**CC BY 4.0**), NASA JPL Horizons / SBDB & NSSDC, IAU WGCCRE 2015, Kopparapu et al. 2013 (Habitable Zone), NOAA NCEI ETOPO 2022, HYG Database (CC BY-SA 4.0), d3-celestial (BSD-3). Geography: Natural Earth (public domain), Wikidata (CC0), Beck et al. 2023 (CC BY 4.0), RESOLVE Ecoregions 2017 (CC BY 4.0), PB2002 (Bird 2003), PREM, TeleGeography (CC BY-NC-SA 3.0), mledoze/countries (ODbL), World Bank WDI (CC BY 4.0), UN WUP 2018, Eurostat SeaRoute, Open-Meteo (CC BY 4.0), flagcdn. 3D models: NASA 3D Resources (public domain) & MIT Tiangong. Full license table in [`NOTICE.md`](NOTICE.md) and [`reports/solar-textures.md`](reports/solar-textures.md).
