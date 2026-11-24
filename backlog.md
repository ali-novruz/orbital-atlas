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

## Remaining / ideas
- Sky watch: brightness (magnitude) estimates for passes are not shown — no reliable key-less source for standard magnitudes.
- Infrared cloud map cannot tell cold land from cloud; over land poleward of ~35° clouds are drawn faint. A visible-band daily mosaic (GIBS VIIRS) could replace it on the day side.
- Aircraft: OpenSky anonymous quota is 400 credits/day (~100 global calls). The 15-min TTL keeps a day's session inside it.
- Bundle is a single 720 kB chunk; three.js could be split.

## Watch out
- Don't delete `.cache/tle.*` casually: CelesTrak blocks re-downloads for 2 h.
- `open-notify.org/astros.json` is stale (2024 crew) — deliberately not used.
