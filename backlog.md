# Backlog

## Done
- Globe: 8K NASA textures, physical sun position, terminator, sunset tint, ocean glint, relief, live clouds + shadows, city lights, single-scattering atmosphere, airglow.
- Sky: NASA deep star map + 8,920 HYG stars with B−V colours, precessed to date; constellations overlay.
- Sun billboard with diffraction spikes; Moon at true ephemeris position with phase lighting.
- Live layers: 15,860 satellites (SGP4 worker + GPU extrapolation, eclipse dimming, orbit + ground track), USGS quakes with ripples/pillars, EONET events + storm tracks, OVATION aurora shells, LL2 launch sites, OpenSky aircraft.
- UI: layers rail, briefing panel (Now / Sun / Launches / News), dossiers, search, 7-day replay timeline with time warp, guided tour, toasts, generative audio, sources sheet, mobile layout.
- Gateway: TTL + atomic disk cache, negative cache/back-off, CelesTrak 403 handling, payload trimming.
- Reviews by Antigravity applied: shader (pole NaN, tangent frame, planet shadow), gateway (path traversal, cache corruption, null payloads), satellites/rig (stale worker epochs, NaN guards, Newton step clamp).

- Sky watch: observer points (search / double-click / geolocation), visible ISS·Tiangong·Hubble passes (SGP4, shadow cone, twilight; verified vs Skyfield), 3D pass arcs, ground sky view with horizon ring, planets, daylight scattering, cloud forecast, EN/AZ.
- Sky watch audit (2026-11-24, Antigravity Gemini 4 Neon + runtime checks): pass search hardened (null samples, decayed sats, one pass per visible window, edge-aware max, reason from the bisection bracket); Baku 12/12 and Istanbul 13/13 passes match Skyfield within ±2 s / ≤0.6°. In-browser: stars ≤0.3′, Moon 0.0′ (topocentric parallax), planets/Sun ≤0.2′, live ISS/Tiangong/Hubble ≤0.002° vs astronomy-engine / satellite.js. Full Moon now reads as a bright disc with an aureole from the ground; no idle globe drift while a sky-watch point is open; portrait phones enter the sky view low enough to show the horizon ring and compass.

- Terrain: real 3D relief from NOAA ETOPO 2022 (vertex displacement on a camera-centred grid, 1' patches over the big ranges), DEM normals, sun self-shadowing, alpenglow, peaks silhouetted against the atmosphere, 1×–12× exaggeration slider (EN/AZ), markers / tracks / clouds lifted over the mountains, low-altitude sky.

- 3D spacecraft & rockets: 26 real-world spacecraft & launcher models — 18 optimized GLBs (NASA 3D Resources ISS IGOAL, Hubble, JWST at L2, GOES, Chandra, Fermi, SDO, Aqua, Aura, Landsat 8, Sentinel-6, Suomi NPP, GPM, ICESat-2, TDRS-D, CubeSat, Saturn V + MIT T-shaped Tiangong) plus 8 engineering-accurate PBR models matched to live orbits & launches (SpaceX Starlink flat-panel shark-fin, OneWeb/Kuiper broadband, GPS/Galileo/GLONASS/BeiDou GNSS, Falcon 9 Block 5, Soyuz 2.1b, Long March, Ariane 6/Vega-C, Electron) — lazy-loaded on demand with distance LOD, sun/earthshine/eclipse lighting, realistic attitude, and EN/AZ UI.

- Clouds (day/night hybrid): NASA GIBS VIIRS (NOAA-20) daily visible-band Cloud Optical Thickness (`/api/clouds-day`, decoded from NASA's official 252-entry ice/liquid COT palette via Beer–Lambert opacity with smooth polar sunlit validity) blended seamlessly across the terminator with the 3-hourly geostationary IR composite on the night side; northern hemisphere landmasses (>35°) and high plateaus (Tibet) stay crisp and un-muddied while real cyclones and fronts stand out clearly.

- Tectonic plates: real PB2002 plate boundaries (Peter Bird, 2003; 52 plates, 1,579 classified polylines — subduction/convergent, spreading ridge/rift, transform fault) rendered in a single draw call as luminous tangent-plane ribbons conforming to the 3D ETOPO 2022 relief (1×–12×), harmonizing visually with live USGS earthquakes, with sub-type toggles, `?plates` deep link, sky-mode handling, and EN/AZ UI.

- Near space (2026-11-24): true-scale cislunar scene on zoom-out — Moon's real path, LD rings, Sun–Earth L1/L2 (CR3BP, ±6 km vs Horizons), SOHO/DSCOVR/JWST on JPL Horizons ephemerides (halo orbits in the rotating frame; JWST 3D model now on its real position), this week's JPL CAD flybys on real Horizons trajectories (CA matches CAD < 1 km, ≤ 2 s on 33/33), click-to-focus flights (log-radius, gaze slerp), dossiers, scale bar, inertial camera far out, EN/AZ. Math audited by Antigravity (Gemini 4 Neon); its `CAP;NOFRAG` suggestion broke asteroid lookups and was restricted to comet designations.

- Mission Broadcast / Ambient Mode & Snapshot / Poster PNG (2026-11-25): full-screen-friendly ambient space broadcast (`B`, `?ambient` / `?broadcast`) hiding all chrome except a refined lower-left mission telemetry card with slow cinematic camera glides across real live events (ISS orbital pass/sunrise, sunlit 1′ ETOPO 2022 3D mountain ridges, latest major USGS earthquake, active NASA EONET cyclone & volcano, NOAA OVATION night-side aurora peak, and live 3D Sun + Earth crescent limb with NASA SDO AIA 193 Å inset), live AZ/EN switching and controls (`←`/`→`/`Space`/`F`/`Esc`); plus high-res up-to-4K synchronous PNG capture (`P` / `Shift+P` and popover from topbar or broadcast bar) in Pure 3D or Telemetry Poster mode (date, UTC clock, focus subject, coordinates, source). Audited with `claude_code` MCP and verified in real Chromium (AZ & EN, zero console/page errors).

- Performance pass (2026-11-25): progressive boot (4K + 6' ETOPO first, 8K / 3' / 1' streamed after the first frame), createImageBitmap + height worker off the main thread, R8/RG8 masks, parallel shader linking, vendor + on-demand chunks, brotli/immutable server caching. Cold start 6.4 → 2.3 s locally, 12.8 → 3.2 s at 50 Mbit/s; data before first view 43.5 → 7.4 MB; JS 1.03 → 0.27 MB. Full load (15.8k sats + 10.7k aircraft + relief + 3D models + quakes + plates + aurora + clouds): uncapped fps 427 → 577 global, 374 → 541 Himalaya, 49 → 155 ISS 3D follow; zero dropped frames at 165 Hz on globe / relief; WebGL texture memory 1044 → 673 MB; no leaks over layer / view / broadcast / poster cycles. ISS: transparent double-sided GLB parts re-derived their shader program every frame (forceSinglePass). Context loss now rebuilds textures. Audited by Antigravity (Gemini 4 Neon): server (crash on malformed URL, ETag/Vary/q=0, immutable via manifest), context restore, worker crash handling fixed. Probes: `scripts/perf/`, results `reports/perf/`.

## Remaining / ideas
- Near space: asteroid markers are fixed-size glyphs (real bodies are 3–50 m); no 3D rock models.
- Near space: DSCOVR/SOHO Horizons predicts end ~2–3 weeks ahead; past that their markers hide and the dossier shows the coverage window.
- Near space: the 60-day list in the Now tab only links rows that are also in this week's 3D set.
- Terrain: 1' detail only over Himalaya-Tibet, Caucasus, Alps, Andes; elsewhere 3' (~5.5 km). Rockies, East Africa, etc. could get patches too (each adds a few MB).
- Terrain: MSAA isn't used (a multisampled composer target rendered black); distant ridge silhouettes can shimmer slightly in motion.
- Sky watch: brightness (magnitude) estimates for passes are not shown — no reliable key-less source for standard magnitudes.
- Aircraft: OpenSky anonymous quota is 400 credits/day (~100 global calls). The 15-min TTL keeps a day's session inside it.

- ISS 3D follow still has ~900 draw calls (862 meshes): most parts are transparent `depthWrite:false` (glTF BLEND), so merging by material would break their back-to-front order. Re-exporting the GLB with opaque materials would allow merging.
- Mobile: the opened layer rail is translucent over the briefing panel (pre-existing).
- After a WebGL context restore the spacecraft PMREM environment map is not rebuilt (pre-existing).

## Watch out
- Don't delete `.cache/tle.*` casually: CelesTrak blocks re-downloads for 2 h.
- `open-notify.org/astros.json` is stale (2024 crew) — deliberately not used.
