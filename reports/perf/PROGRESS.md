# Performance pass — 2026-11-25

Real Chrome 150, NVIDIA RTX 5060 Laptop (D3D11), 165 Hz panel. Baseline = commit ee8a66d built in a temporary
worktree; final = this commit. Raw numbers: `boot-*.json`, `load-*.json`, `jank-*.json`, `regress-*.json`.
Screenshots (`*.png`) and logs are written by the probes but not committed.

## Cold start (`scripts/perf/boot.mjs`, cache disabled, median of 3, `?nointro`)
| | baseline | final |
|---|---|---|
| Ready, local | 6449 ms | 657 ms |
| Ready, 50 Mbit/s · 30 ms RTT | 12830 ms | 2433 ms |
| Bytes before ready (50 Mbit run) | 43.5 MB | 6.4 MB |
| JS before ready | 1031 kB (1 app chunk 774 kB) | 269 kB (app 229 kB + `three` 580 kB raw → br) |

## Full load (`load.mjs`, 1920×1080, vsync off): 15,830 satellites, 10,710 aircraft (real OpenSky snapshot, opened at its time), 3D relief, NASA 3D models, quakes, plates, events, aurora, clouds, launch sites
| fps (uncapped) | baseline | final |
|---|---|---|
| Global | 427 | 607 |
| Himalaya 3D relief | 374 | 553 |
| ISS 3D follow | 49 | 251 |
| Near space | 297 | 732 |
| WebGL textures (tracked) | 1044 MB | 673 MB |
| Windows GPU process memory | ~1410 MB | ~970 MB |

At the 165 Hz display rate (`jank.mjs`, 10 s each): final drops 0 frames on global, Himalaya and ISS follow
(baseline ISS follow ran at 47 fps).

Leaks: 3 cycles of all layers off/on, near space, ground sky view, ISS 3D follow, Broadcast, poster export →
textures, buffers, programs, geometries and JS heap flat (one launch-site rocket model loads lazily in cycle 3, same in
baseline).

## Regressions (`regress.mjs`): 20/20
Boot + full-res upgrade, AZ/EN, search (satellite + place), ground sky view, Mission Broadcast, snapshot menu +
poster/pure PNG, timeline (warp, scrub, live), WebGL context loss → restore, every rail layer, near space + ISS 3D,
lazy Broadcast cancel, deep links (`?near ?jwst ?plates ?l2 ?obs&sky ?ambient`), data-server loss → banner →
recovery, mobile 390×844 touch, zero console errors. Baseline passes the same suite except the new full-res marker.

## Audit (agy-bridge, Gemini 4 Neon)
Fixed: malformed URL crashed the server process; If-None-Match lists/weak tags; Vary on 304; `br;q=0`; immutable
cache from Vite's manifest instead of a filename regex; failed compressions stuck in the memo; bitmaps lost on WebGL
context restore; height worker hang after a crash; upgrade errors skipping the 1′ patches; render target restore
without `finally`; second `B` not cancelling a loading Broadcast; failed chunk import cached forever; hidden lights
warmed into wrong shader variants. Rejected: `setLift`/clone paths (unused), symlinks in `dist/`.
