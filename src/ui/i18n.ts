/**
 * Lightweight bilingual localization (English & Azerbaijani).
 * Persists user choice in localStorage, supports ?lang=az|en, and notifies UI views reactively.
 */
import type { FeedName } from '../data/feeds';

export type Lang = 'en' | 'az';

const STORAGE_KEY = 'orbital-atlas-lang';

function detectInitialLang(): Lang {
  try {
    const p = new URLSearchParams(location.search).get('lang')?.toLowerCase();
    if (p === 'az' || p === 'en') return p;
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'az' || saved === 'en') return saved;
    if (navigator.language?.toLowerCase().startsWith('az')) return 'az';
  } catch {
    // ignore storage/location errors
  }
  return 'en';
}

let currentLang: Lang = detectInitialLang();
const listeners = new Set<(lang: Lang) => void>();

export function getLang(): Lang {
  return currentLang;
}

export function setLang(lang: Lang) {
  if (lang === currentLang) return;
  currentLang = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // ignore storage errors
  }
  applyDocumentMeta();
  for (const fn of listeners) fn(lang);
}

export function onLangChange(fn: (lang: Lang) => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function applyDocumentMeta() {
  const s = tr();
  document.documentElement.lang = currentLang;
  document.title = s.docTitle;
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', s.docDescription);
  const canvas = document.getElementById('scene');
  if (canvas) canvas.setAttribute('aria-label', s.canvasAria);
}

export type MoonPhaseKey =
  | 'new'
  | 'full'
  | 'firstQuarter'
  | 'lastQuarter'
  | 'waxingCrescent'
  | 'waningCrescent'
  | 'waxingGibbous'
  | 'waningGibbous';

export interface Translations {
  docTitle: string;
  docDescription: string;
  canvasAria: string;
  bootSubtitle: string;
  fatalStart: (msg: string) => string;
  webglTitle: string;
  webglBody: string;
  webglSteps: string[];
  webglRetry: string;
  assetUpgradeFailed: string;

  // Top bar
  brandSubtitle: string;
  searchPlaceholder: string;
  searchAria: string;
  searchEmpty: string;
  searchKindBody: string;
  searchKindObservatory: string;
  searchKindSatellite: (id: number) => string;
  searchKindEarthquake: string;
  searchKindEvent: string;
  searchKindLaunch: string;
  btnSoundAria: string;
  btnSoundTitle: string;
  btnTourAria: string;
  btnTourTitle: string;
  btnAtlasLightAria: string;
  btnAtlasLightOnTitle: string;
  btnAtlasLightOffTitle: string;
  btnSourcesAria: string;
  btnSourcesTitle: string;
  btnHideAria: string;
  btnHideTitle: string;
  btnLayersAria: string;
  btnLayersTitle: string;
  langSwitchAria: string;

  // Live indicator
  statusLive: string;
  statusPaused: string;
  statusAhead: string;
  statusReplay: string;
  /** Feeds showing their last good copy (upstream failed) / failing with nothing to show. */
  statusStale: (n: number) => string;
  statusDown: (n: number) => string;
  statusStaleTitle: (names: string) => string;
  statusDownTitle: (names: string) => string;

  // Left rail / layers
  layersHeading: string;
  layersAria: string;
  toggleLayerKey: (key: string) => string;
  metaUnavailable: string;
  metaLoading: string;
  metaOff: string;
  metaLive: string;
  metaMaxPct: (pct: number) => string;
  layerSatellites: string;
  showGroups: string;
  hideGroups: string;
  layerQuakes: string;
  layerTectonics: string;
  tectonicTypes: Record<string, string>;
  layerEvents: string;
  layerAurora: string;
  layerLaunches: string;
  layerAircraft: string;
  layerClouds: string;
  layerConstellations: string;
  layerRelief: string;
  reliefTrue: string;
  reliefAria: string;
  reliefHint: string;
  qualityLabel: string;
  qualityAria: string;
  qualityHint: string;
  qualityNames: Record<'auto' | 'high' | 'medium' | 'low', string>;
  qualityAutoNow: (tier: string) => string;

  satGroups: Record<string, string>;
  eventCategories: Record<string, string>;
  feeds: Record<FeedName, { label: string; source: string }>;

  // Sources dialog
  sourcesTitle: string;
  sourcesAria: string;
  btnCloseAria: string;
  sourceOffUntilEnabled: string;
  sourceError: string;
  sourceStale: (age: string) => string;
  sourcesAttribution: string;

  // Panel tabs & common
  panelAria: string;
  briefingAria: string;
  tabs: { now: string; sun: string; launches: string; news: string };
  feedUnavailable: (label: string, err: string) => string;
  serverOffline: string;
  serverOfflineShort: string;
  feedNoAnswer: string;
  feedSourceDown: string;
  feedLoadingNamed: (label: string) => string;
  loadingEllipsis: string;
  unknownLocation: string;
  backToBriefing: string;

  // Now tab
  nextLaunch: string;
  showLaunchSite: string;
  noLaunchesScheduled: string;
  earthRightNow: string;
  strongestQuake24h: string;
  kmDeep: (depth: string) => string;
  noQuakes24h: string;
  quakes24h: string;
  activeStorms: string;
  noneReported: string;
  wildfiresTracked: string;
  volcanoReportsYear: string;
  auroraChanceMax: string;
  auroraNS: (n: number, s: number) => string;
  moonLabel: string;
  moonLit: (phase: string, pct: number) => string;
  spaceWeather: string;
  kpIndex: string;
  kpStorm: (g: number) => string;
  kpActive: string;
  kpQuiet: string;
  solarWind: string;
  imfBz: string;
  southward: string;
  xrayFlux: string;
  flareClassLabel: (cls: string) => string;
  noaaScales: string;
  openTheSun: string;
  peopleInSpaceCount: (n: number) => string;
  peopleInSpace: string;
  asteroidApproaches: string;
  asteroidFootnote: string;

  // Sun tab
  theSunNow: string;
  sdoKicker: string;
  sdoImgAlt: string;
  sdoUnavailable: string;
  wavelengthAria: string;
  sdoChannels: Record<string, string>;
  sdoInfo: Record<string, string>;
  xrayFluxGoes: string;
  flareEvent: (cls: string) => string;
  recentFlares: string;
  geomagneticKp: string;
  solarWindSpeed: string;
  interplanetaryBz: string;
  l1Footnote: string;

  // Charts
  chart24hAgo: string;
  chart7Days: string;
  chart6hAgo: string;
  chartNow: string;

  // Launches & News tabs
  upcomingLaunches: string;
  launchesKicker: string;
  launchNet: (date: string) => string;
  spaceflightNews: string;
  newsKicker: string;

  // Dossiers
  satAltSpeedLive: string;
  satGroundPoint: string;
  satSunlight: string;
  satInShadow: string;
  satSunlit: string;
  satMeanOrbit: string;
  satInclination: string;
  satPeriod: string;
  satOrbitsPerDay: string;
  satElementsEpoch: string;
  satRideAlong: string;
  satCatalogueRecord: string;
  satFootnote: string;
  unitHours: (v: string) => string;
  unitMinutes: (v: string) => string;

  quakeDepth: string;
  quakeShallow: string;
  quakeDeep: string;
  quakeLocation: string;
  quakeFeltReports: string;
  quakePagerAlert: string;
  quakeTsunamiFlag: string;
  quakeTsunamiYes: string;
  quakeTsunamiNo: string;
  quakeSignificance: string;
  quakeEnergyReleased: string;
  quakeUsgsPage: string;
  quakeFootnote: string;
  quakeToastTitle: (mag: string) => string;

  eventLastObserved: string;
  eventFirstObserved: string;
  eventLocation: string;
  eventMaxWind: string;
  eventMagnitude: string;
  eventTrackPoints: string;
  eventVolcanoFootnote: string;
  eventSourceReport: string;

  padTargetTime: string;
  padStatus: string;
  padOrbit: string;
  padMissionType: string;
  padWeatherGo: string;
  padCloseUp: string;

  jwstTitle: string;
  jwstShort: string;
  jwstKicker: string;
  jwstDistance: string;
  jwstOrbit: string;
  jwstOrbitVal: string;
  jwstSunshield: string;
  jwstSunshieldVal: string;
  jwstFootnote: string;

  aircraftRegisteredIn: (icao: string, country: string) => string;
  aircraftAltitude: string;
  aircraftGroundSpeed: string;
  aircraftTrack: string;
  aircraftVerticalRate: string;
  aircraftReport: string;
  aircraftFootnote: string;
  aircraftAdsbBtn: string;
  unitKmh: (v: string) => string;

  theMoon: string;
  moonShort: string;
  moonKicker: string;
  moonDistance: string;
  moonPhase: string;
  moonIlluminated: string;
  moonAway: (dist: string) => string;
  moonPhases: Record<MoonPhaseKey, string>;

  // Tour
  tourIssTitle: string;
  tourIssBody: (alt: string, spd: string) => string;
  tourStormBody: (mag: string, unit: string, agoText: string) => string;
  tourAuroraTitle: (north: boolean) => string;
  tourAuroraBody: (pct: number) => string;
  tourSwarmTitle: string;
  tourSwarmBody: (count: string) => string;

  // Timeline
  timelineAria: string;
  timelineLiveTitle: string;
  timeSpeedAria: string;
  warpPause: string;
  warpPauseTitle: string;
  warp1hPerSec: string;
  warpRunAtTitle: (label: string) => string;
  /** `count` is already formatted, or "—" while the earthquake feed has no data. */
  timelineLiveSummary: (count: string) => string;
  timelineOffsetLabel: (stamp: string, sign: string, rel: string, rate: number) => string;
  timelineUnitH: (v: string) => string;
  timelineUnitD: (v: string) => string;
}

const EN: Translations = {
  docTitle: 'Orbital Atlas',
  docDescription:
    'Orbital Atlas — a live 3D view of Earth, every tracked satellite, earthquakes, storms, fires, aurora and space weather, updated from public scientific feeds.',
  canvasAria: '3D view of Earth and near space',
  bootSubtitle: 'Connecting to live Earth and space feeds',
  assetUpgradeFailed: 'Full-resolution data failed to load — showing the lower-resolution version',
  fatalStart: (msg) => `Orbital Atlas could not start: ${msg}. Reload the page; if it keeps happening, try another browser.`,
  webglTitle: '3D graphics are not available',
  webglBody: 'Orbital Atlas draws the Earth with WebGL 2, and this browser or device did not provide it, so the globe cannot be shown.',
  webglSteps: [
    'Turn on hardware acceleration in the browser settings and restart the browser.',
    'Update the browser and the graphics driver, or open the page in a current Chrome, Edge, Firefox or Safari.',
    'On a work computer, WebGL may be blocked by policy: ask your administrator.',
  ],
  webglRetry: 'Try again',

  brandSubtitle: 'Earth and near space, live',
  searchPlaceholder: 'Search satellites, quakes, places…',
  searchAria: 'Search',
  searchEmpty: 'Nothing matches that.',
  searchKindBody: 'Body',
  searchKindObservatory: 'Space observatory',
  searchKindSatellite: (id) => `Satellite ${id}`,
  searchKindEarthquake: 'Earthquake',
  searchKindEvent: 'Event',
  searchKindLaunch: 'Launch',
  btnSoundAria: 'Sound',
  btnSoundTitle: 'Sound (M)',
  btnTourAria: 'Guided tour of live events',
  btnTourTitle: 'Tour live events (T)',
  btnAtlasLightAria: 'Atlas light (always day)',
  btnAtlasLightOnTitle: 'Atlas light: the whole globe evenly lit, always day (D). Click for the live Sun and day/night line.',
  btnAtlasLightOffTitle: 'Live Sun: real-time day/night line (D). Click for Atlas light, always day.',
  btnSourcesAria: 'Data sources',
  btnSourcesTitle: 'Data sources and freshness',
  btnHideAria: 'Hide interface',
  btnHideTitle: 'Hide interface (H)',
  btnLayersAria: 'Layers and search',
  btnLayersTitle: 'Layers',
  langSwitchAria: 'Language',

  statusLive: 'Live',
  statusPaused: 'Paused',
  statusAhead: 'Ahead',
  statusReplay: 'Replay',
  statusStale: (n) => `${n} stale`,
  statusDown: (n) => `${n} down`,
  statusStaleTitle: (names) => `Upstream unreachable, showing the last good copy: ${names}`,
  statusDownTitle: (names) => `No data (upstream failed): ${names}`,

  layersHeading: 'Layers',
  layersAria: 'Layers',
  toggleLayerKey: (k) => `Toggle (${k})`,
  metaUnavailable: 'unavailable',
  metaLoading: 'loading',
  metaOff: 'off',
  metaLive: 'live',
  metaMaxPct: (pct) => `${pct}% max`,
  layerSatellites: 'Satellites',
  showGroups: 'Show groups',
  hideGroups: 'Hide groups',
  layerQuakes: 'Earthquakes, 7 days',
  layerTectonics: 'Tectonic plates',
  tectonicTypes: {
    convergent: 'Subduction / convergent',
    divergent: 'Spreading ridge / rift',
    transform: 'Transform fault',
  },
  layerEvents: 'Fires, storms, volcanoes',
  layerAurora: 'Aurora forecast',
  layerLaunches: 'Launch sites',
  layerAircraft: 'Aircraft',
  layerClouds: 'Clouds',
  layerConstellations: 'Constellations',
  layerRelief: 'Terrain relief',
  reliefTrue: 'true scale',
  reliefAria: 'Terrain relief exaggeration',
  reliefHint: 'Vertical exaggeration of mountains (NOAA ETOPO 2022 elevation). Right-drag or Q / E turns the view.',
  qualityLabel: 'Graphics',
  qualityAria: 'Graphics quality',
  qualityHint: 'High: 8K maps, finest relief, full frame rate. Medium and Low keep every layer and feature but use lighter meshes, 4K maps and 30 fps while nothing moves, for laptops, tablets and phones. Changing it reloads the page.',
  qualityNames: { auto: 'Auto', high: 'High', medium: 'Medium', low: 'Low' },
  qualityAutoNow: (tier) => `Auto (${tier})`,

  satGroups: {
    station: 'Crewed stations',
    starlink: 'Starlink',
    broadband: 'OneWeb & Kuiper',
    leo: 'Other low orbit',
    gnss: 'Navigation (GPS, Galileo…)',
    geo: 'Geostationary',
    heo: 'Highly elliptical',
  },
  eventCategories: {
    wildfires: 'Wildfire',
    volcanoes: 'Volcano',
    severeStorms: 'Severe storm',
    seaLakeIce: 'Sea & lake ice',
    floods: 'Flood',
    dustHaze: 'Dust & haze',
    drought: 'Drought',
    earthquakes: 'Earthquake',
    landslides: 'Landslide',
    manmade: 'Manmade',
    snow: 'Snow',
    tempExtremes: 'Temperature extreme',
    waterColor: 'Water colour',
  },
  feeds: {
    tle: { label: 'Satellite orbits', source: 'CelesTrak GP · active' },
    quakes: { label: 'Earthquakes', source: 'USGS · M2.5+ past 7 days' },
    events: { label: 'Natural events', source: 'NASA EONET' },
    aurora: { label: 'Aurora forecast', source: 'NOAA SWPC · OVATION' },
    kp: { label: 'Planetary K-index', source: 'NOAA SWPC' },
    wind: { label: 'Solar wind plasma', source: 'NOAA SWPC · RTSW' },
    mag: { label: 'Interplanetary field', source: 'NOAA SWPC · RTSW' },
    xrays: { label: 'Solar X-ray flux', source: 'NOAA GOES' },
    flares: { label: 'Solar flares (7 d)', source: 'NOAA GOES' },
    scales: { label: 'NOAA space weather scales', source: 'NOAA SWPC' },
    news: { label: 'Spaceflight news', source: 'Spaceflight News API' },
    launches: { label: 'Upcoming launches', source: 'The Space Devs · LL2' },
    crew: { label: 'People in space', source: 'The Space Devs · LL2' },
    neo: { label: 'Asteroid close approaches', source: 'NASA JPL SBDB' },
    flybys: { label: 'Asteroid flyby trajectories', source: 'NASA JPL SBDB CAD + Horizons' },
    deep: { label: 'SOHO · DSCOVR · JWST orbits', source: 'NASA JPL Horizons' },
    aircraft: { label: 'Aircraft in flight', source: 'OpenSky Network' },
  },

  sourcesTitle: 'Live data sources',
  sourcesAria: 'Data sources',
  btnCloseAria: 'Close',
  sourceOffUntilEnabled: 'off until enabled',
  sourceError: 'error',
  sourceStale: (age) => `stale · ${age}`,
  sourcesAttribution:
    'Imagery: NASA Blue Marble NG and Black Marble (GIBS), NASA SVS Deep Star Maps 2020, NASA LRO Moon. 3D spacecraft models: NASA 3D Resources. Terrain and sea-floor relief: NOAA NCEI ETOPO 2022 (1 arc-min, shown with adjustable vertical exaggeration). Tectonic plate boundaries: PB2002 (Peter Bird, 2003). Stars: HYG database. Live clouds: NASA GIBS VIIRS (NOAA-20) daily visible-band Cloud Optical Thickness on the day side, blended smoothly across the terminator with clouds.matteason.co.uk (3 h geostationary infrared composite) on the night side.',

  panelAria: 'Briefing and details',
  briefingAria: 'Briefing',
  tabs: { now: 'Now', sun: 'Sun', launches: 'Launches', news: 'News' },
  feedUnavailable: (label, err) => `${label} unavailable — ${err}`,
  serverOffline: 'Can’t reach the live-data service right now. Live layers show “—” until it answers again; they reload by themselves.',
  serverOfflineShort: 'live-data service unreachable',
  feedNoAnswer: 'no answer from this source',
  feedSourceDown: 'source not responding',
  feedLoadingNamed: (label) => `Loading ${label.toLowerCase()}…`,
  loadingEllipsis: 'Loading…',
  unknownLocation: 'Unknown location',
  backToBriefing: 'Back to briefing',

  nextLaunch: 'Next launch',
  showLaunchSite: 'Show launch site',
  noLaunchesScheduled: 'No launches scheduled in the feed.',
  earthRightNow: 'Earth right now',
  strongestQuake24h: 'Strongest earthquake, 24 h',
  kmDeep: (depth) => `${depth} km deep`,
  noQuakes24h: 'No M2.5+ earthquakes in the last 24 hours.',
  quakes24h: 'Earthquakes, 24 h',
  activeStorms: 'Active storms',
  noneReported: 'None reported',
  wildfiresTracked: 'Wildfires tracked',
  volcanoReportsYear: 'Volcano reports, past year',
  auroraChanceMax: 'Aurora chance (max)',
  auroraNS: (n, s) => `N ${n}% · S ${s}%`,
  moonLabel: 'Moon',
  moonLit: (phase, pct) => `${phase}, ${pct}% lit`,
  spaceWeather: 'Space weather',
  kpIndex: 'Kp index',
  kpStorm: (g) => `G${g} storm`,
  kpActive: 'Active',
  kpQuiet: 'Quiet',
  solarWind: 'Solar wind',
  imfBz: 'IMF Bz',
  southward: ' (southward)',
  xrayFlux: 'X-ray flux',
  flareClassLabel: (cls) => `${cls} class`,
  noaaScales: 'NOAA scales',
  openTheSun: 'Open the Sun',
  peopleInSpaceCount: (n) => `${n} people in space`,
  peopleInSpace: 'People in space',
  asteroidApproaches: 'Asteroid close approaches',
  asteroidFootnote: 'Within 0.05 au over the next 60 days. 1 LD = average Earth–Moon distance.',

  theSunNow: 'The Sun, now',
  sdoKicker: 'NASA Solar Dynamics Observatory · refreshed every 15 min',
  sdoImgAlt: 'Latest NASA SDO image of the Sun',
  sdoUnavailable: 'SDO image unavailable right now.',
  wavelengthAria: 'Wavelength',
  sdoChannels: {
    '0193': '193 Å',
    '0171': '171 Å',
    '0304': '304 Å',
    '0131': '131 Å',
    HMIIC: 'Visible',
    HMIB: 'Magnetic',
  },
  sdoInfo: {
    '0193': 'Extreme UV at 193 Å: the corona at ~1.2 million K and hot flare plasma. Dark patches are coronal holes, the source of fast solar wind.',
    '0171': 'Extreme UV at 171 Å: quiet corona and coronal loops at ~600,000 K, tracing magnetic field lines.',
    '0304': 'Extreme UV at 304 Å: the chromosphere and transition region, where prominences and filaments live.',
    '0131': 'Extreme UV at 131 Å: the hottest flaring plasma, around 10 million K.',
    HMIIC: 'Visible-light intensitygram: the photosphere as your eye would see it through a filter. Dark spots are sunspots.',
    HMIB: 'Line-of-sight magnetogram: white and black are opposite magnetic polarities.',
  },
  xrayFluxGoes: 'X-ray flux (GOES)',
  flareEvent: (cls) => `${cls} flare`,
  recentFlares: 'Recent flares',
  geomagneticKp: 'Geomagnetic activity (Kp)',
  solarWindSpeed: 'Solar wind speed',
  interplanetaryBz: 'Interplanetary field Bz',
  l1Footnote: 'Measured at L1, ~1.5 million km sunward. A strongly negative Bz with fast wind drives aurora.',

  chart24hAgo: '24 h ago',
  chart7Days: '7 days',
  chart6hAgo: '6 h ago',
  chartNow: 'now',

  upcomingLaunches: 'Upcoming launches',
  launchesKicker: 'The Space Devs · Launch Library 2',
  launchNet: (date) => `NET ${date}`,
  spaceflightNews: 'Spaceflight news',
  newsKicker: 'Spaceflight News API · newest first',

  satAltSpeedLive: 'Altitude and speed, live',
  satGroundPoint: 'Ground point',
  satSunlight: 'Sunlight',
  satInShadow: 'In Earth’s shadow',
  satSunlit: 'Sunlit',
  satMeanOrbit: 'Mean orbit (perigee × apogee)',
  satInclination: 'Inclination',
  satPeriod: 'Period',
  satOrbitsPerDay: 'Orbits per day',
  satElementsEpoch: 'Elements epoch',
  satRideAlong: 'Ride along',
  satCatalogueRecord: 'Catalogue record',
  satFootnote:
    'Position computed in your browser with SGP4 from the latest CelesTrak elements. The bright line is one full orbit; the trail on the ground is its track.',
  unitHours: (v) => `${v} h`,
  unitMinutes: (v) => `${v} min`,

  quakeDepth: 'Depth',
  quakeShallow: ' (shallow)',
  quakeDeep: ' (deep)',
  quakeLocation: 'Location',
  quakeFeltReports: 'Felt reports',
  quakePagerAlert: 'PAGER alert',
  quakeTsunamiFlag: 'Tsunami flag',
  quakeTsunamiYes: 'Yes — check official warnings',
  quakeTsunamiNo: 'No',
  quakeSignificance: 'Significance',
  quakeEnergyReleased: 'Energy released',
  quakeUsgsPage: 'USGS event page',
  quakeFootnote: 'Energy from the Gutenberg–Richter relation log E = 1.5M + 4.8 (joules).',
  quakeToastTitle: (mag) => `M${mag} earthquake`,

  eventLastObserved: 'Last observed',
  eventFirstObserved: 'First observed',
  eventLocation: 'Location',
  eventMaxWind: 'Max wind',
  eventMagnitude: 'Magnitude',
  eventTrackPoints: 'Track points',
  eventVolcanoFootnote: 'Volcanic events stay open in NASA EONET while activity continues; the date is the latest report.',
  eventSourceReport: 'Source report',

  padTargetTime: 'Target time',
  padStatus: 'Status',
  padOrbit: 'Orbit',
  padMissionType: 'Mission type',
  padWeatherGo: 'Weather go',
  padCloseUp: 'Pad close-up',

  jwstTitle: 'James Webb Space Telescope',
  jwstShort: 'JWST',
  jwstKicker: 'NASA · ESA · CSA · Sun–Earth L2 halo orbit',
  jwstDistance: 'Distance from Earth',
  jwstOrbit: 'Station',
  jwstOrbitVal: 'Sun–Earth L2 (~1.5M km)',
  jwstSunshield: 'Sunshield orientation',
  jwstSunshieldVal: 'Facing Sun & Earth',
  jwstFootnote:
    'Orbits the Sun–Earth L2 point ~1.5 million km beyond Earth’s night side. Its five-layer Kapton sunshield permanently faces the Sun and Earth to keep the gold primary mirror at ~40 K.',

  aircraftRegisteredIn: (icao, country) => `ICAO ${icao} · registered in ${country}`,
  aircraftAltitude: 'Altitude',
  aircraftGroundSpeed: 'Ground speed',
  aircraftTrack: 'Track',
  aircraftVerticalRate: 'Vertical rate',
  aircraftReport: 'Report',
  aircraftFootnote:
    'OpenSky Network anonymous state vector. Between reports the position is advanced along its reported track and speed; altitude is drawn exaggerated.',
  aircraftAdsbBtn: 'Open in ADS-B Exchange',
  unitKmh: (v) => `${v} km/h`,

  theMoon: 'The Moon',
  moonShort: 'Moon',
  moonKicker: 'Position from the astronomy-engine ephemeris',
  moonDistance: 'Distance',
  moonPhase: 'Phase',
  moonIlluminated: 'Illuminated',
  moonAway: (dist) => `${dist} km away`,
  moonPhases: {
    new: 'New moon',
    full: 'Full moon',
    firstQuarter: 'First quarter',
    lastQuarter: 'Last quarter',
    waxingCrescent: 'Waxing crescent',
    waningCrescent: 'Waning crescent',
    waxingGibbous: 'Waxing gibbous',
    waningGibbous: 'Waning gibbous',
  },

  tourIssTitle: 'International Space Station',
  tourIssBody: (alt, spd) => `${alt} km up, ${spd} km/s`,
  tourStormBody: (mag, unit, agoText) => `${mag} ${unit} · last fix ${agoText}`.trim(),
  tourAuroraTitle: (north) => `Aurora oval, ${north ? 'north' : 'south'}`,
  tourAuroraBody: (pct) => `NOAA OVATION nowcast · up to ${pct}% chance`,
  tourSwarmTitle: 'Starlink and the low-orbit swarm',
  tourSwarmBody: (count) => `${count} active satellites, propagated live`,

  timelineAria: 'Timeline of the last 7 days. Drag to move through time.',
  timelineLiveTitle: 'Return to live time (L)',
  timeSpeedAria: 'Time speed',
  warpPause: 'Pause',
  warpPauseTitle: 'Pause time',
  warp1hPerSec: '1 h/s',
  warpRunAtTitle: (label) => `Run time at ${label}`,
  timelineLiveSummary: (count) => `Live · ${count} earthquakes M2.5+ in the last 7 days`,
  timelineOffsetLabel: (stamp, sign, rel, rate) =>
    `${stamp} · ${sign}${rel} from now${rate !== 1 ? ` · ${rate === 0 ? 'paused' : `${rate}× speed`}` : ''}`,
  timelineUnitH: (v) => `${v} h`,
  timelineUnitD: (v) => `${v} d`,
};

const AZ: Translations = {
  docTitle: 'Orbital Atlas',
  docDescription:
    'Orbital Atlas — Yer kürəsi, izlənilən bütün peyklər, zəlzələlər, qasırğalar, yanğınlar, qütb parıltısı və kosmik havanın açıq elmi mənbələrdən canlı 3D görüntüsü.',
  canvasAria: 'Yer kürəsi və yaxın kosmosun 3D görüntüsü',
  bootSubtitle: 'Canlı Yer və kosmos məlumat axınlarına qoşulur',
  assetUpgradeFailed: 'Tam ayırdetmə məlumatı yüklənmədi — aşağı ayırdetməli versiya göstərilir',
  fatalStart: (msg) => `Orbital Atlas işə düşə bilmədi: ${msg}. Səhifəni yeniləyin; təkrarlanarsa, başqa brauzerdə yoxlayın.`,
  webglTitle: '3D qrafika əlçatan deyil',
  webglBody: 'Orbital Atlas Yer kürəsini WebGL 2 ilə çəkir; bu brauzer və ya cihaz onu təqdim etmədi, ona görə kürə göstərilə bilmir.',
  webglSteps: [
    'Brauzer ayarlarında aparat sürətləndirməsini (hardware acceleration) aktiv edin və brauzeri yenidən başladın.',
    'Brauzeri və qrafik drayverini yeniləyin və ya səhifəni müasir Chrome, Edge, Firefox ya da Safari ilə açın.',
    'İş kompüterində WebGL siyasətlə bloklana bilər: sistem administratorunuza müraciət edin.',
  ],
  webglRetry: 'Yenidən cəhd edin',

  brandSubtitle: 'Yer və yaxın kosmos, canlı',
  searchPlaceholder: 'Peyk, zəlzələ, məkan axtar…',
  searchAria: 'Axtarış',
  searchEmpty: 'Uyğun nəticə tapılmadı.',
  searchKindBody: 'Səma cismi',
  searchKindObservatory: 'Kosmik rəsədxana',
  searchKindSatellite: (id) => `Peyk ${id}`,
  searchKindEarthquake: 'Zəlzələ',
  searchKindEvent: 'Hadisə',
  searchKindLaunch: 'Buraxılış',
  btnSoundAria: 'Səs',
  btnSoundTitle: 'Səs (M)',
  btnTourAria: 'Canlı hadisələr üzrə bələdçi turu',
  btnTourTitle: 'Canlı hadisələr turu (T)',
  btnAtlasLightAria: 'Atlas işığı (həmişə gündüz)',
  btnAtlasLightOnTitle: 'Atlas işığı: bütün kürə bərabər işıqlı, həmişə gündüz (D). Canlı Günəş və gecə-gündüz xətti üçün klikləyin.',
  btnAtlasLightOffTitle: 'Canlı Günəş: real vaxtda gecə-gündüz xətti (D). Həmişə gündüz olan Atlas işığı üçün klikləyin.',
  btnSourcesAria: 'Məlumat mənbələri',
  btnSourcesTitle: 'Məlumat mənbələri və yenilik',
  btnHideAria: 'İnterfeysi gizlət',
  btnHideTitle: 'İnterfeysi gizlət (H)',
  btnLayersAria: 'Qatlar və axtarış',
  btnLayersTitle: 'Qatlar',
  langSwitchAria: 'Dil',

  statusLive: 'Canlı',
  statusPaused: 'Fasilə',
  statusAhead: 'İrəli',
  statusReplay: 'Təkrar',
  statusStale: (n) => `${n} bayat`,
  statusDown: (n) => `${n} əlçatmaz`,
  statusStaleTitle: (names) => `Mənbə əlçatan deyil, son etibarlı nüsxə göstərilir: ${names}`,
  statusDownTitle: (names) => `Məlumat yoxdur (mənbə cavab vermədi): ${names}`,

  layersHeading: 'Qatlar',
  layersAria: 'Qatlar',
  toggleLayerKey: (k) => `Aktiv/deaktiv et (${k})`,
  metaUnavailable: 'əlçatmaz',
  metaLoading: 'yüklənir',
  metaOff: 'sönülü',
  metaLive: 'canlı',
  metaMaxPct: (pct) => `maks. ${pct}%`,
  layerSatellites: 'Peyklər',
  showGroups: 'Qrupları göstər',
  hideGroups: 'Qrupları gizlət',
  layerQuakes: 'Zəlzələlər, 7 gün',
  layerTectonics: 'Tektonik lövhələr',
  tectonicTypes: {
    convergent: 'Subduksiya / toqquşma',
    divergent: 'Ayrılma / rift',
    transform: 'Transform qırılma',
  },
  layerEvents: 'Yanğınlar, qasırğalar, vulkanlar',
  layerAurora: 'Qütb parıltısı proqnozu',
  layerLaunches: 'Buraxılış meydançaları',
  layerAircraft: 'Təyyarələr',
  layerClouds: 'Buludlar',
  layerConstellations: 'Bürclər',
  layerRelief: 'Yer relyefi',
  reliefTrue: 'real miqyas',
  reliefAria: 'Relyefin şaquli şişirdilməsi',
  reliefHint: 'Dağların şaquli şişirdilməsi (NOAA ETOPO 2022 hündürlük məlumatı). Sağ düymə ilə sürüşdürmə və ya Q / E görünüşü döndərir.',
  qualityLabel: 'Qrafika',
  qualityAria: 'Qrafika keyfiyyəti',
  qualityHint: 'Yüksək: 8K xəritələr, ən incə relyef, tam kadr tezliyi. Orta və Aşağı bütün qatları və funksiyaları saxlayır, lakin noutbuk, planşet və telefonlar üçün daha yüngül şəbəkə, 4K xəritələr və hərəkət olmayanda 30 kadr/s istifadə edir. Dəyişiklik səhifəni yenidən yükləyir.',
  qualityNames: { auto: 'Avto', high: 'Yüksək', medium: 'Orta', low: 'Aşağı' },
  qualityAutoNow: (tier) => `Avto (${tier})`,

  satGroups: {
    station: 'Ekipajlı stansiyalar',
    starlink: 'Starlink',
    broadband: 'OneWeb və Kuiper',
    leo: 'Digər alçaq orbit',
    gnss: 'Naviqasiya (GPS, Galileo…)',
    geo: 'Geostasionar',
    heo: 'Yüksək elliptik',
  },
  eventCategories: {
    wildfires: 'Meşə yanğını',
    volcanoes: 'Vulkan',
    severeStorms: 'Güclü qasırğa',
    seaLakeIce: 'Dəniz və göl buzu',
    floods: 'Daşqın',
    dustHaze: 'Toz və duman',
    drought: 'Quraqlıq',
    earthquakes: 'Zəlzələ',
    landslides: 'Torpaq sürüşməsi',
    manmade: 'Texnogen',
    snow: 'Qar',
    tempExtremes: 'Ekstremal temperatur',
    waterColor: 'Su rəngi dəyişməsi',
  },
  feeds: {
    tle: { label: 'Peyk orbitləri', source: 'CelesTrak GP · aktiv' },
    quakes: { label: 'Zəlzələlər', source: 'USGS · M2,5+ son 7 gün' },
    events: { label: 'Təbii hadisələr', source: 'NASA EONET' },
    aurora: { label: 'Qütb parıltısı proqnozu', source: 'NOAA SWPC · OVATION' },
    kp: { label: 'Planetar K-indeksi', source: 'NOAA SWPC' },
    wind: { label: 'Günəş küləyi plazması', source: 'NOAA SWPC · RTSW' },
    mag: { label: 'Planetlərarası maqnit sahəsi', source: 'NOAA SWPC · RTSW' },
    xrays: { label: 'Günəş rentgen axını', source: 'NOAA GOES' },
    flares: { label: 'Günəş alışmaları (7 g)', source: 'NOAA GOES' },
    scales: { label: 'NOAA kosmik hava şkalaları', source: 'NOAA SWPC' },
    news: { label: 'Kosmos xəbərləri', source: 'Spaceflight News API' },
    launches: { label: 'Gələcək buraxılışlar', source: 'The Space Devs · LL2' },
    crew: { label: 'Kosmosdakı insanlar', source: 'The Space Devs · LL2' },
    neo: { label: 'Asteroid yaxınlaşmaları', source: 'NASA JPL SBDB' },
    flybys: { label: 'Asteroid keçid trayektoriyaları', source: 'NASA JPL SBDB CAD + Horizons' },
    deep: { label: 'SOHO · DSCOVR · JWST orbitləri', source: 'NASA JPL Horizons' },
    aircraft: { label: 'Uçuşdakı təyyarələr', source: 'OpenSky Network' },
  },

  sourcesTitle: 'Canlı məlumat mənbələri',
  sourcesAria: 'Məlumat mənbələri',
  btnCloseAria: 'Bağla',
  sourceOffUntilEnabled: 'aktiv edilənədək sönülü',
  sourceError: 'xəta',
  sourceStale: (age) => `köhnəlmiş · ${age}`,
  sourcesAttribution:
    'Təsvirlər: NASA Blue Marble NG və Black Marble (GIBS), NASA SVS Deep Star Maps 2020, NASA LRO Ay. 3D kosmik aparat modelləri: NASA 3D Resources. Quru və okean dibi relyefi: NOAA NCEI ETOPO 2022 (1 qövs dəqiqəsi, tənzimlənən şaquli şişirtmə ilə). Tektonik lövhə sərhədləri: PB2002 (Peter Bird, 2003). Ulduzlar: HYG bazası. Canlı buludlar: gündüz tərəfində NASA GIBS VIIRS (NOAA-20) günlük görünən diapazonlu bulud optik qalınlığı, gecə tərəfində isə terminator boyunca hamar qarışdırılan clouds.matteason.co.uk (3 saatlıq geostasionar infraqırmızı kompozit).',

  panelAria: 'İcmal və təfərrüatlar',
  briefingAria: 'İcmal',
  tabs: { now: 'İndi', sun: 'Günəş', launches: 'Buraxılışlar', news: 'Xəbərlər' },
  feedUnavailable: (label, err) => `${label} əlçatmazdır — ${err}`,
  serverOffline: 'Canlı məlumat xidmətinə hazırda qoşulmaq mümkün deyil. Canlı qatlar yenidən cavab gələnədək “—” göstərir və özləri yenilənəcək.',
  serverOfflineShort: 'canlı məlumat xidməti əlçatmazdır',
  feedNoAnswer: 'bu mənbədən cavab gəlmir',
  feedSourceDown: 'mənbə cavab vermir',
  feedLoadingNamed: (label) => `${label} yüklənir…`,
  loadingEllipsis: 'Yüklənir…',
  unknownLocation: 'Naməlum məkan',
  backToBriefing: 'İcmala qayıt',

  nextLaunch: 'Növbəti buraxılış',
  showLaunchSite: 'Buraxılış meydançasını göstər',
  noLaunchesScheduled: 'Axında planlaşdırılmış buraxılış yoxdur.',
  earthRightNow: 'Yer kürəsi hazırda',
  strongestQuake24h: 'Ən güclü zəlzələ, 24 saat',
  kmDeep: (depth) => `${depth} km dərinlik`,
  noQuakes24h: 'Son 24 saatda M2,5+ zəlzələ qeydə alınmayıb.',
  quakes24h: 'Zəlzələlər, 24 saat',
  activeStorms: 'Aktiv qasırğalar',
  noneReported: 'Qeydə alınmayıb',
  wildfiresTracked: 'İzlənilən meşə yanğınları',
  volcanoReportsYear: 'Vulkan hesabatları, son 1 il',
  auroraChanceMax: 'Qütb parıltısı ehtimalı (maks.)',
  auroraNS: (n, s) => `Şm ${n}% · C ${s}%`,
  moonLabel: 'Ay',
  moonLit: (phase, pct) => `${phase}, ${pct}% işıqlı`,
  spaceWeather: 'Kosmik hava',
  kpIndex: 'Kp indeksi',
  kpStorm: (g) => `G${g} fırtına`,
  kpActive: 'Aktiv',
  kpQuiet: 'Sakit',
  solarWind: 'Günəş küləyi',
  imfBz: 'IMF Bz',
  southward: ' (cənuba yönəlmiş)',
  xrayFlux: 'Rentgen axını',
  flareClassLabel: (cls) => `${cls} sinfi`,
  noaaScales: 'NOAA şkalaları',
  openTheSun: 'Günəşi aç',
  peopleInSpaceCount: (n) => `Kosmosda ${n} nəfər`,
  peopleInSpace: 'Kosmosdakı insanlar',
  asteroidApproaches: 'Asteroid yaxınlaşmaları',
  asteroidFootnote: 'Növbəti 60 gün ərzində 0,05 AV daxilində. 1 LD = orta Yer–Ay məsafəsi.',

  theSunNow: 'Günəş, hazırda',
  sdoKicker: 'NASA Günəş Dinamikası Rəsədxanası (SDO) · hər 15 dəq. yenilənir',
  sdoImgAlt: 'Günəşin ən son NASA SDO təsviri',
  sdoUnavailable: 'SDO təsviri hazırda əlçatmazdır.',
  wavelengthAria: 'Dalğa uzunluğu',
  sdoChannels: {
    '0193': '193 Å',
    '0171': '171 Å',
    '0304': '304 Å',
    '0131': '131 Å',
    HMIIC: 'Görünən',
    HMIB: 'Maqnit',
  },
  sdoInfo: {
    '0193': '193 Å ekstremal UB: ~1,2 milyon K temperaturda Günəş tacı və isti alışma plazması. Tünd sahələr sürətli Günəş küləyinin mənbəyi olan tac dəlikləridir.',
    '0171': '171 Å ekstremal UB: ~600 000 K temperaturda sakit tac və maqnit sahəsi xətlərini göstərən tac ilgəkləri.',
    '0304': '304 Å ekstremal UB: protuberansların və filamentlərin yerləşdiyi xromosfer və keçid təbəqəsi.',
    '0131': '131 Å ekstremal UB: təxminən 10 milyon K temperaturda ən isti alışma plazması.',
    HMIIC: 'Görünən işıq intensiqramı: fotosferin filtrdən gözə göründüyü şəkli. Tünd ləkələr Günəş ləkələridir.',
    HMIB: 'Baxış xətti maqnetoqramı: ağ və qara sahələr əks maqnit qütblərini göstərir.',
  },
  xrayFluxGoes: 'Rentgen axını (GOES)',
  flareEvent: (cls) => `${cls} alışması`,
  recentFlares: 'Son alışmalar',
  geomagneticKp: 'Geomaqnit aktivlik (Kp)',
  solarWindSpeed: 'Günəş küləyinin sürəti',
  interplanetaryBz: 'Planetlərarası sahə Bz',
  l1Footnote: 'Günəş istiqamətində ~1,5 milyon km məsafədə, L1 nöqtəsində ölçülür. Güclü mənfi Bz və sürətli külək qütb parıltısını yaradır.',

  chart24hAgo: '24 saat əvvəl',
  chart7Days: '7 gün',
  chart6hAgo: '6 saat əvvəl',
  chartNow: 'indi',

  upcomingLaunches: 'Gələcək buraxılışlar',
  launchesKicker: 'The Space Devs · Launch Library 2',
  launchNet: (date) => `Ən tezi ${date}`,
  spaceflightNews: 'Kosmos xəbərləri',
  newsKicker: 'Spaceflight News API · ən yenilər üstə',

  satAltSpeedLive: 'Hündürlük və sürət, canlı',
  satGroundPoint: 'Yerüstü proyeksiya',
  satSunlight: 'Günəş işığı',
  satInShadow: 'Yerin kölgəsində',
  satSunlit: 'Günəş işığında',
  satMeanOrbit: 'Orta orbit (perigey × apogey)',
  satInclination: 'Meyillilik',
  satPeriod: 'Dövr müddəti',
  satOrbitsPerDay: 'Günlük dövrlər',
  satElementsEpoch: 'Elementlər epoxası',
  satRideAlong: 'Peyki izlə',
  satCatalogueRecord: 'Kataloq qeydi',
  satFootnote:
    'Mövqe son CelesTrak elementləri əsasında brauzerinizdə SGP4 modeli ilə hesablanır. Parlaq xətt bir tam orbiti, yer üzərindəki iz isə trayektoriyanı göstərir.',
  unitHours: (v) => `${v} saat`,
  unitMinutes: (v) => `${v} dəq`,

  quakeDepth: 'Dərinlik',
  quakeShallow: ' (dayaz)',
  quakeDeep: ' (dərin)',
  quakeLocation: 'Koordinatlar',
  quakeFeltReports: 'Hiss olunma bildirişləri',
  quakePagerAlert: 'PAGER xəbərdarlığı',
  quakeTsunamiFlag: 'Sunami xəbərdarlığı',
  quakeTsunamiYes: 'Bəli — rəsmi xəbərdarlıqları yoxlayın',
  quakeTsunamiNo: 'Xeyr',
  quakeSignificance: 'Əhəmiyyətlilik',
  quakeEnergyReleased: 'Ayrılan enerji',
  quakeUsgsPage: 'USGS hadisə səhifəsi',
  quakeFootnote: 'Enerji Qutenberq–Rixter düsturu ilə hesablanır: log E = 1,5M + 4,8 (coul).',
  quakeToastTitle: (mag) => `M${mag} zəlzələ`,

  eventLastObserved: 'Son müşahidə',
  eventFirstObserved: 'İlk müşahidə',
  eventLocation: 'Koordinatlar',
  eventMaxWind: 'Maks. külək',
  eventMagnitude: 'Maqnituda',
  eventTrackPoints: 'Trayektoriya nöqtələri',
  eventVolcanoFootnote: 'Vulkanik hadisələr fəallıq davam etdikcə NASA EONET-də açıq qalır; tarix ən son hesabatı göstərir.',
  eventSourceReport: 'Mənbə hesabatı',

  padTargetTime: 'Planlanan vaxt',
  padStatus: 'Status',
  padOrbit: 'Orbit',
  padMissionType: 'Missiya növü',
  padWeatherGo: 'Hava uyğunluğu',
  padCloseUp: 'Meydançaya yaxınlaş',

  jwstTitle: 'Ceyms Uebb Kosmik Teleskopu',
  jwstShort: 'JWST',
  jwstKicker: 'NASA · ESA · CSA · Günəş–Yer L2 halo orbiti',
  jwstDistance: 'Yerdən məsafə',
  jwstOrbit: 'Mövqe',
  jwstOrbitVal: 'Günəş–Yer L2 (~1,5 mln km)',
  jwstSunshield: 'Günəş qalxanı istiqaməti',
  jwstSunshieldVal: 'Günəş və Yerə tərəf',
  jwstFootnote:
    'Yerin gecə tərəfindən ~1,5 milyon km uzaqlıqda, Günəş–Yer L2 nöqtəsi ətrafında dövr edir. Beşqatlı Kapton günəş qalxanı qızıl əsas güzgünü ~40 K temperaturda saxlamaq üçün daim Günəşə və Yerə yönəlir.',

  aircraftRegisteredIn: (icao, country) => `ICAO ${icao} · qeydiyyat: ${country}`,
  aircraftAltitude: 'Hündürlük',
  aircraftGroundSpeed: 'Yer sürəti',
  aircraftTrack: 'Kurs',
  aircraftVerticalRate: 'Şaquli sürət',
  aircraftReport: 'Hesabat',
  aircraftFootnote:
    'OpenSky Network anonim vəziyyət vektoru. Hesabatlar arasında mövqe bildirilmiş kurs və sürət üzrə irəlilədilir; hündürlük vizual olaraq böyüdülmüş göstərilir.',
  aircraftAdsbBtn: 'ADS-B Exchange-də aç',
  unitKmh: (v) => `${v} km/saat`,

  theMoon: 'Ay',
  moonShort: 'Ay',
  moonKicker: 'Mövqe astronomy-engine efemeridasından hesablanır',
  moonDistance: 'Məsafə',
  moonPhase: 'Faza',
  moonIlluminated: 'İşıqlanma',
  moonAway: (dist) => `${dist} km məsafədə`,
  moonPhases: {
    new: 'Yeni Ay',
    full: 'Bədirlənmiş Ay',
    firstQuarter: 'Birinci rüb',
    lastQuarter: 'Sonuncu rüb',
    waxingCrescent: 'Böyüyən hilal',
    waningCrescent: 'Kiçilən hilal',
    waxingGibbous: 'Böyüyən Ay',
    waningGibbous: 'Kiçilən Ay',
  },

  tourIssTitle: 'Beynəlxalq Kosmik Stansiya',
  tourIssBody: (alt, spd) => `${alt} km hündürlükdə, ${spd} km/s`,
  tourStormBody: (mag, unit, agoText) => `${mag} ${unit} · son qeyd ${agoText}`.trim(),
  tourAuroraTitle: (north) => `Qütb parıltısı ovalı, ${north ? 'şimal' : 'cənub'}`,
  tourAuroraBody: (pct) => `NOAA OVATION proqnozu · ${pct}%-dək ehtimal`,
  tourSwarmTitle: 'Starlink və alçaq orbit şəbəkəsi',
  tourSwarmBody: (count) => `${count} aktiv peyk, canlı hesablanır`,

  timelineAria: 'Son 7 günün zaman xətti. Zamanda hərəkət etmək üçün sürüşdürün.',
  timelineLiveTitle: 'Canlı vaxta qayıt (L)',
  timeSpeedAria: 'Zaman sürəti',
  warpPause: 'Fasilə',
  warpPauseTitle: 'Vaxtı dayandır',
  warp1hPerSec: '1 s/san',
  warpRunAtTitle: (label) => `Vaxtı ${label} sürətilə oynat`,
  timelineLiveSummary: (count) => `Canlı · son 7 gündə ${count} M2,5+ zəlzələ`,
  timelineOffsetLabel: (stamp, sign, rel, rate) =>
    `${stamp} · indidən ${sign}${rel}${rate !== 1 ? ` · ${rate === 0 ? 'fasilə' : `${rate}× sürət`}` : ''}`,
  timelineUnitH: (v) => `${v} saat`,
  timelineUnitD: (v) => `${v} gün`,
};

const DICT: Record<Lang, Translations> = { en: EN, az: AZ };

export function tr(): Translations {
  return DICT[currentLang];
}

export function satGroupLabel(id: string, fallback = id): string {
  return tr().satGroups[id] ?? fallback;
}

export function eventCategoryLabel(category: string, fallback?: string): string {
  return tr().eventCategories[category] ?? fallback ?? tr().searchKindEvent;
}

export function feedInfo(name: FeedName) {
  return tr().feeds[name];
}

const LAUNCH_STATUS_AZ: Record<string, string> = {
  'Go for Launch': 'Buraxılışa hazır',
  'To Be Determined': 'Dəqiqləşdirilir',
  'To Be Confirmed': 'Təsdiqlənməyib',
  'Launch Successful': 'Uğurlu buraxılış',
  'Launch in Flight': 'Uçuşda',
  'In Flight': 'Uçuşda',
  'On Hold': 'Gözləmədə',
  'Launch Failure': 'Uğursuz buraxılış',
  'Partial Failure': 'Qismən uğursuz',
};

export function launchStatusLabel(statusName: string): string {
  return currentLang === 'az' ? (LAUNCH_STATUS_AZ[statusName] ?? statusName) : statusName;
}

/**
 * Display name of a launch (mission, else "Rocket | Payload"). Launch Library 2 writes "Unknown Payload" for
 * undisclosed payloads; it is shown in the active language.
 */
export function launchTitle(l: { mission: string | null; name: string }): string {
  return (l.mission ?? l.name).replace(/Unknown Payload/gi, getLang() === 'az' ? 'Naməlum faydalı yük' : 'Unknown payload');
}
