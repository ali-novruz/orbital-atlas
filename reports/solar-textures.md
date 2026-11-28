# Solar System maps — sources, licences, processing

Built by `.work/solar-tex/build.cjs <rawDir> <repo>` (downloads kept outside the repo). Every output is
equirectangular 2:1, north up, **0° longitude at the image centre, east longitude increasing to the right**
(sources with 0° at the left edge were rolled 180°). JPG q85 (mozjpeg). Contact sheet: `solar-textures-sheet.jpg`.
Total `public/assets/solar/`: 7.5 MB. Loaded only while the Solar System mode is open (per body, on demand).

| Body | File(s) | Source product | Licence | Processing |
|---|---|---|---|---|
| Sun | `sun.jpg` 2048 | Solar System Scope `8k_sun` | CC BY 4.0 | downscale |
| Mercury | `mercury.jpg` 1024 | Solar System Scope `8k_mercury` (MESSENGER-based) | CC BY 4.0 | downscale |
| Venus | `venus.jpg` 2048, `venus_hi.jpg` 4096 | Solar System Scope `4k_venus_atmosphere` (cloud tops) | CC BY 4.0 | downscale |
| Earth | `earth.jpg` 2048, `earth_hi.jpg` 4096 | NASA Blue Marble Next Generation (repo `earth_day_8k.jpg`) | NASA, public domain | downscale |
| Earth clouds | `earth_clouds.jpg` 2048 | Solar System Scope `8k_earth_clouds` | CC BY 4.0 | greyscale |
| Mars | `mars.jpg` 2048, `mars_hi.jpg` 4096 | Solar System Scope `8k_mars` (Viking / MGS-based) | CC BY 4.0 | downscale |
| Jupiter | `jupiter.jpg` 2048, `jupiter_hi.jpg` 4096 | Solar System Scope `8k_jupiter` (Cassini-based) | CC BY 4.0 | downscale |
| Saturn | `saturn.jpg` 2048, `saturn_hi.jpg` 4096 | Solar System Scope `8k_saturn` | CC BY 4.0 | downscale |
| Saturn rings | `saturn_ring.png` 2048×64 RGBA | Solar System Scope `8k_saturn_ring_alpha` | CC BY 4.0 | rows averaged to one radial profile |
| Uranus | `uranus.jpg` 2048 | Solar System Scope `2k_uranus` | CC BY 4.0 | — |
| Neptune | `neptune.jpg` 2048 | Solar System Scope `2k_neptune` | CC BY 4.0 | — |
| Moon | `moon.jpg` 2048, `moon_hi.jpg` 4096 | NASA SVS CGI Moon Kit, LROC colour (repo `moon_4k.jpg`) | NASA, public domain | downscale |
| Pluto | `pluto.jpg` 2048 | USGS Astrogeology, *Pluto New Horizons Global Mosaic 300 m (Jul 2017)* | NASA / USGS, public domain | rolled 180°, no-data filled, greyscale → approximate colour tint |
| Ceres | `ceres.jpg` 2048 | USGS Astrogeology, *Ceres Dawn FC DLR global 20 ppd (Oct 2015)* | NASA / USGS, public domain | rolled 180° |
| Titan | `titan.jpg` 2048 | USGS Astrogeology, *Titan ISS P19658 Mosaic Global 4 km* (Cassini near-IR surface) | NASA / USGS, public domain | rolled 180°, greyscale → approximate haze tint |
| Io | `io.jpg` 1024 | USGS Astrogeology, *Io Galileo SSI–Voyager Global Mosaic ClrMerge 1 km* | NASA / USGS, public domain | downscale |
| Europa | `europa.jpg` 1024 | USGS Astrogeology, *Europa Voyager–Galileo SSI global mosaic 500 m* | NASA / USGS, public domain | rolled 180°, no-data filled |
| Ganymede | `ganymede.jpg` 1024 | USGS Astrogeology, *Ganymede Voyager–Galileo SSI global mosaic 1 km* | NASA / USGS, public domain | rolled 180°, no-data filled |
| Callisto | `callisto.jpg` 1024 | USGS Astrogeology, *Callisto Voyager–Galileo SSI global mosaic 1 km* | NASA / USGS, public domain | rolled 180°, no-data filled |
| Enceladus | `enceladus.jpg` 1024 | USGS Astrogeology, *Enceladus Cassini ISS Global Mosaic 100 m HPF* | NASA / USGS, public domain | rolled 180° |
| Phobos | `phobos.jpg` 1024 | USGS Astrogeology, *Phobos Viking Mosaic 40 ppd (DLR control)* | NASA / USGS, public domain | downscale |
| Deimos | `deimos.jpg` 1024 | USGS Astrogeology map service (Viking) | NASA / USGS, public domain | greyscale |
| Triton | `triton.jpg` 1024 | USGS Astrogeology, *Triton Voyager 2 ClrMosaic GlobalFill 600 m* | NASA / USGS, public domain | no-data filled |
| Charon | `charon.jpg` 1024 | USGS Astrogeology, *Charon New Horizons Global Mosaic 300 m (Jul 2017)* | NASA / USGS, public domain | no-data filled, greyscale → approximate tint |
| Eris, Haumea, Makemake | `eris.jpg`, `haumea.jpg`, `makemake.jpg` 1024 | Solar System Scope `*_fictional` | CC BY 4.0 | **artist's concept** — no spacecraft has imaged them; the dossier says so |

**Honesty notes.** Pluto, Charon and Titan sources are greyscale; their colour is an approximate tint (said in the
dossier credit). Unimaged regions (Europa, Ganymede, Callisto, Triton, Charon, Pluto's south) are filled with a
smooth neutral blend of the real data around them — no invented features. Orientation was checked numerically for
the Moon: the scene's sub-Earth point matches astronomy-engine's libration to 0.03° (`scripts/verify_solar.mjs`).

**Saturn ring strip extent** (no published mapping for the SSS strip; fitted to its own features):
C-ring inner edge 74 658 km at px 112, Cassini Division inner edge 117 580 km at px 1368, A-ring outer edge
136 775 km at px 1928 → 34.2 km/px, strip = **70 800 – 140 900 km**; the Encke gap (133 590 km) then lands at
133 220 km (−0.3 %).

**Uranus rings** are not an image: drawn from the NSSDC Uranian ring fact sheet (10 rings, radius / width /
optical depth, `src/solar/look.ts`).
