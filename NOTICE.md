# Third-Party Data, Assets, and License Notice

Orbital Atlas combines real-time public scientific feeds, published geospatial reference datasets, 3D spacecraft models, typefaces, and open-source software libraries. This file documents their sources, licenses, and **usage restrictions** honestly.

> **Important commercial-use warning:** Several upstream datasets and feeds used by Orbital Atlas — notably **TeleGeography Submarine Cable Map (CC BY-NC-SA 3.0)**, **OpenSky Network**, and **Open-Meteo** — carry **non-commercial** restrictions on their free/public tiers. If you deploy Orbital Atlas for commercial or monetized use, you **must** either obtain commercial licenses from those providers or disable/replace those layers and endpoints.

---

## 1. Datasets & Feeds with Non-Commercial Restrictions

| Dataset / Service | Usage in Orbital Atlas | License / Terms | Restriction & Action for Commercial Use |
|---|---|---|---|
| **TeleGeography Submarine Cable Map** (`submarinecablemap.com`, `public/assets/cables.json`, `/api/cable`) | 714 submarine cable paths, 1,929 landing stations, and live cable detail dossiers | **CC BY-NC-SA 3.0** (Attribution-NonCommercial-ShareAlike 3.0 Unported) | **Non-commercial only.** Share-alike applies to derivative cable datasets. Commercial deployments require a separate commercial license from TeleGeography or removal of the submarine cables layer and `/api/cable` route. |
| **OpenSky Network** (`opensky-network.org/api/states/all`, `/api/aircraft`) | Optional live aircraft traffic layer (off by default, 15 min cache TTL) | **OpenSky Network Terms of Use** (non-commercial / research / educational use; anonymous quota 400 credits/day) | **Non-commercial / non-profit research and education only** on the public feed. Commercial use requires an OpenSky commercial agreement or disabling the aircraft layer. |
| **Open-Meteo** (`api.open-meteo.com`, `archive-api.open-meteo.com`, `geocoding-api.open-meteo.com`, `/api/climate`, `/api/geocode`, `/api/sitewx`) | Live current weather, 2015–2024 ERA5 12-month climate normals (*Contains modified Copernicus Climate Change Service information [2015–2024]*, ECMWF), city geocoding (backed by **GeoNames**, CC BY 4.0), and sky-watch cloud cover forecast | **CC BY 4.0** for **non-commercial use** (free API tier, subject to daily/hourly per-IP quotas) | Commercial deployments require an Open-Meteo commercial API subscription and API key, while retaining Copernicus C3S/ECMWF and GeoNames attributions. |

---

## 2. Public Domain & Permissive Scientific Imagery / Telemetry

| Source | Usage in Orbital Atlas | License / Terms |
|---|---|---|
| **NASA Earth Observatory / GIBS** | Earth day map (Blue Marble Next Generation), night city lights (Black Marble VIIRS), daily visible-band Cloud Optical Thickness (VIIRS NOAA-20 / MODIS Terra via `/api/clouds-day`) | U.S. Government / NASA Media Usage Guidelines (public domain; attribution requested; no NASA endorsement implied) |
| **NASA Scientific Visualization Studio (SVS)** | Deep Star Maps 2020 background (`sky_4k.jpg`, `sky_8k.jpg`) | NASA Media Usage Guidelines (public domain; credit NASA/Goddard Space Flight Center SVS) |
| **NASA LRO (Lunar Reconnaissance Orbiter)** | Moon surface map (`moon_4k.jpg`) | NASA Media Usage Guidelines (public domain) |
| **NASA SDO (Solar Dynamics Observatory)** | Live solar imagery in 6 wavelengths (`/api/sun-*`) | NASA Media Usage Guidelines (public domain) |
| **NASA EONET** | Open natural events: storms, wildfires, volcanoes, sea/lake ice (`/api/events`) | NASA Open Data / Public Domain |
| **NASA JPL Solar System Dynamics (SBDB CAD & Horizons)** | Near-Earth asteroid close approaches (`/api/neo`, `/api/flybys`) and SOHO/DSCOVR/JWST ephemerides (`/api/deep`) | NASA/JPL Public Data (attribution requested) |
| **NASA 3D Resources** | 3D GLB spacecraft & rocket models in `public/assets/models/` (ISS, Hubble, JWST, GOES, Chandra, Fermi, SDO, Aqua, Aura, Landsat 8, Sentinel-6, Suomi NPP, GPM, ICESat-2, TDRS, CubeSat, Saturn V) | NASA Media Usage Guidelines (public domain; no endorsement implied) |
| **MIT / Open-Source Tiangong Model** | Tiangong space station GLB (`public/assets/models/tiangong.glb`) | MIT License |
| **NOAA NCEI ETOPO 2022** | Global 3′ and regional 1′ elevation & bathymetry grids (`earth_height_*.bin`, `earth_lift.png`) | U.S. Government / NOAA Public Domain |
| **NOAA SWPC & GOES** | OVATION aurora nowcast, Kp index & forecast, DSCOVR RTSW solar wind & IMF, GOES X-ray flux & flares, NOAA space-weather scales (`/api/aurora`, `/api/kp*`, `/api/wind`, `/api/mag`, `/api/xrays`, `/api/flares`, `/api/scales`) | U.S. Government / NOAA Public Domain |
| **NOAA Ocean Service & Tomczak/Godfrey** | Schematic warm/cold ocean current paths (`public/assets/physio.json`) | Public domain / published oceanographic reference schematics |
| **USGS Earthquake Hazards Program** | Past 7 days M2.5+ earthquake feed (`/api/quakes`) | U.S. Government / USGS Public Domain |
| **USGS Astrogeology Science Center** (NASA mission mosaics: New Horizons, Dawn, Cassini, Galileo/Voyager, Viking) | Solar System mode maps of Pluto, Charon, Ceres, Titan, Enceladus, Io, Europa, Ganymede, Callisto, Triton, Phobos, Deimos (`public/assets/solar/`; details in `reports/solar-textures.md`) | U.S. Government / NASA & USGS Public Domain |
| **Solar System Scope** (solarsystemscope.com/textures) | Solar System mode maps of the Sun, Mercury, Venus (cloud tops), Mars, Jupiter, Saturn + ring strip, Uranus, Neptune, Earth clouds, and the artist's-concept maps of Eris, Haumea, Makemake (`public/assets/solar/`) | **CC BY 4.0** — attribution: "Solar System Scope" (shown in each body's dossier) |
| **NASA JPL Solar System Dynamics** (Horizons, SBDB, satellite mean elements, physical parameters) & **NASA NSSDC fact sheets** | Solar System mode: osculating elements of dwarf planets, moons, 1P/Halley, 2P/Encke, 67P (`src/solar/catalog.ts`, `comets.ts`), 7,500 real Main Belt / Jupiter Trojan / Kuiper Belt small bodies (`public/assets/solar/belts.bin`), live active comets (`/api/solar-comets`), and live heliocentric state vectors & trajectories for Voyager 1/2, New Horizons, Parker Solar Probe, Juno, Europa Clipper, Psyche, ESA Juice, and JWST (`/api/solar-probes`) | NASA/JPL & NASA NSSDC public data (attribution requested) |
| **NASA 3D Resources** (Solar System probes) & **Orbital Atlas procedural PBR models** | 3D GLB models in `public/assets/solar/models/` (Voyager Probe, Parker Solar Probe, Juno) and `public/assets/models/jwst.glb`, plus original procedural Three.js PBR models (`src/solar/models.ts`) for New Horizons, Europa Clipper, Psyche, and ESA Juice | NASA Media Usage Guidelines (public domain; no endorsement implied) / Project source |
| **IAU WGCCRE 2015** (Archinal et al. 2018) | Pole and prime-meridian models of the moons and Ceres (`src/solar/catalog.ts`) | Published scientific reference |
| **Planetary Interior & Heliosphere Scientific References** (PREM, Stähler et al. 2021 / InSight, Wahl et al. 2017 / Juno, Mankovich & Fuller 2021 / Cassini, Nettelmann et al. 2013, Voyager 1 & 2 heliosphere crossings, Kopparapu et al. 2013 conservative Habitable Zone 0.95–1.67 AU) | Solar Science Lab 3D interior cutaway models (`src/solar/lab-data.ts`, `src/solar/interior.ts`), asymmetric Heliosphere Termination Shock (~90 AU) & Heliopause (~121 AU) (`src/solar/heliosphere.ts`), and 3D Habitable Zone ring & curriculum lessons (`src/solar/overlays.ts`, `src/studio/solar-lessons.ts`) | Published peer-reviewed scientific literature (cited inside each body's dossier and lesson) |

---

## 3. Geospatial, Climate & Socioeconomic Reference Datasets

| Source | Usage in Orbital Atlas | License / Terms |
|---|---|---|
| **Natural Earth** (1:10m & 1:50m) | Country polygons (`countries.json`, `countries_index.rle`), time zones (`timezones.json`), rivers & lakes (`physio.json`), populated places (`cities.json`), quiz outlines (`quiz_regions.json`) | **Public Domain** (CC0-equivalent) |
| **Beck et al. (2023)**, *Scientific Data* 10:724 | Köppen-Geiger climate classification 1991–2020 (`public/assets/koppen_1991_2020.png`) | **CC BY 4.0** — attribution required |
| **RESOLVE Ecoregions 2017** (Dinerstein et al., *BioScience*) | Terrestrial biomes (`public/assets/biomes_2017.png`) | **CC BY 4.0** — attribution required |
| **PB2002** (Peter Bird, 2003, *Geochemistry, Geophysics, Geosystems*) | 52 tectonic plates and 1,579 classified plate boundaries (`public/assets/tectonics.json`) | Open scientific dataset — cite Bird, P. (2003), *G³* 4(3), 1027 |
| **PREM** (Dziewonski & Anderson, 1981) | Earth interior radii, densities, seismic velocities & discontinuities | Published scientific reference model |
| **Wikidata** | Azerbaijani & English place/feature names, QIDs, currency/language labels, river/mountain reference facts | **CC0 1.0** (Public Domain Dedication) |
| **mledoze/countries** | Static country metadata (capitals, currencies, languages, calling codes, TLDs, UN membership) | **ODbL 1.0** (Open Database License) |
| **World Bank Open Data (WDI)** | Live population, GDP, GDP per capita, growth, density, urban share, life expectancy, surface area (`/api/worldbank`) | **CC BY 4.0** — attribution required |
| **UN World Urbanization Prospects 2018** | Urban agglomeration population estimates (`public/assets/cities.json`) | **CC BY 3.0 IGO** |
| **Eurostat SeaRoute & EIA / SCA / ACP figures** | Representative maritime trade corridors and strategic chokepoint figures (`public/assets/trade.json`) | European Commission Reuse Notice (CC BY 4.0 / EUPL) & public agency reports |
| **HYG Star Database (v4.1)** | 8,920 catalogued stars with B−V colour (`public/assets/stars.json`) | **CC BY-SA 4.0** |
| **d3-celestial** | 88 constellation line figures (`public/assets/constellations.json`) | **BSD-3-Clause** |

---

## 4. Other Live Community & Third-Party APIs

| Service | Usage in Orbital Atlas | Terms / Notes |
|---|---|---|
| **CelesTrak** (`celestrak.org`, `/api/tle`) | Active satellite GP/TLE orbital elements (2 h+ cache TTL) | CelesTrak Terms of Use — respect caching rules (no polling faster than 2 hours) and attribute CelesTrak |
| **The Space Devs — Launch Library 2** (`ll.thespacedevs.com`, `/api/launches`, `/api/crew`) | Upcoming rocket launches and astronauts currently in space | Public community API (anonymous rate limit 15 req/h); attribute The Space Devs; commercial use requires checking their API terms |
| **Spaceflight News API** (`api.spaceflightnewsapi.net`, `/api/news`) | Spaceflight news ticker and panel feed; article thumbnails proxied via `/api/img` | Public community API; article text/images remain copyright of their respective publishers |
| **clouds.matteason.co.uk** (`/api/clouds`) | Night-side 3-hourly geostationary IR cloud composite (EUMETSAT / NOAA / JMA imagery) | Attribution to Matt Eason & source meteorological agencies; verify terms for high-traffic or commercial deployment |
| **BigDataCloud** (`/api/reverse`) | Reverse geocoding for clicked observer coordinates | Free `reverse-geocode-client` tier is intended by BigDataCloud TOS for direct browser/client-side calls only; server-side proxying in public/commercial deployments requires a BigDataCloud server-side API license or replacing `/api/reverse` with a server-permitted geocoder. |
| **FlagCDN / Flagpedia** (`flagcdn.com`, `/api/flag`) | Country flag PNGs (7 d cache TTL) | Public flag CDN; national flags are generally public domain, service subject to FlagCDN usage terms |

---

## 5. Fonts & Open-Source Software Libraries

- **IBM Plex Sans** & **IBM Plex Mono** (`@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono`) — **SIL Open Font License 1.1**
- **Source Serif 4** (`@fontsource-variable/source-serif-4`) — **SIL Open Font License 1.1**
- **Three.js** — **MIT License**
- **Draco** & **Basis Universal** WebAssembly transcoders (`public/assets/draco/`, `public/assets/basis/`) — **Apache License 2.0**
- **satellite.js** — **MIT License**
- **astronomy-engine** — **MIT License**
- **sharp** (runtime image decoding/encoding for `/api/clouds-day`) — **Apache License 2.0** (bundles libvips under **LGPL-3.0-or-later**)
