/**
 * ORBITAL ATLAS application: wires renderer, sky, Earth, live layers, camera, UI and sound.
 */
import { LineBasicMaterial, MathUtils, Matrix4, Quaternion, Ray, ShaderMaterial, Texture, TextureLoader, Timer, Vector3 } from 'three';
import { AU_KM, DEG, EARTH_RADIUS_KM, localToLatLon, nadirLatLonOf, moonState, precessionMatrix, siderealAngle, subSolarPoint, sunVector } from './astro/astro';
import { sound } from './audio/sound';
import { clock } from './core/clock';
import { Renderer } from './core/renderer';
import { CameraRig, type View } from './core/rig';
import { feeds, server, statusBus, whenVisible, type EonetEvent, type FeedName, type Quake } from './data/feeds';
import { Atmosphere } from './globe/atmosphere';
import { Earth } from './globe/earth';
import { emptyHeightPatches, loadHeightPatches, loadHeightTexture, relief, RELIEF_MAX, RELIEF_MIN } from './globe/relief';
import { BOOT_STRIPS, loadBitmapTexture, nextFrame, restoreBitmapsOnContextLoss, uploadInStrips } from './core/textures';
import { AircraftLayer } from './layers/aircraft';
import { AuroraLayer } from './layers/aurora';
import { EventLayer } from './layers/events';
import { LaunchLayer, type PadGroup } from './layers/launches';
import { QuakeLayer } from './layers/quakes';
import { TECTONIC_TYPES, TectonicLayer, type TectonicData } from './layers/tectonics';
import { GraticuleLayer, type GeoLabelItem } from './layers/geo/graticule';
import { TimeZoneLayer } from './layers/geo/timezones';
import { SeasonsLayer } from './layers/geo/seasons';
import { MeasureLayer } from './layers/geo/measure';
import { PhysioAtlas } from './layers/physio/atlas';
import type { PhysioItem } from './layers/physio/data';
import { ClimateAtlas } from './layers/climate/atlas';
import { INTERIOR, type LayerId } from './globe/interior';
import { SAT_GROUPS, SatelliteLayer, type SatState } from './layers/satellites';
import type { FrameCtx, GeoLayerState, Layer, Pick, PickKind } from './layers/types';
import { toScreen } from './layers/types';
import { Moon, Sun } from './space/bodies';
import { Sky, type Constellation, type StarCatalog } from './space/sky';
import { jwstPosition, MODEL_SPECS, modelForSatellite, NORAD_CHANDRA, NORAD_FERMI, NORAD_HUBBLE, NORAD_TIANGONG, SpacecraftManager } from './space/spacecraft';
import { h, ICONS, isInteractiveTarget, isTextInputTarget, moveFocus, setText, svgIcon } from './ui/dom';
import { fmtFixed, ago, dur, latLon, nf0, utcClock, utcDate } from './ui/format';
import { eventCategoryLabel, feedInfo, getLang, launchTitle, onLangChange, satGroupLabel, setLang, tr, type Lang } from './ui/i18n';
import { trg } from './ui/i18n-geo';
import { GeoDock, type GeoToolTab } from './ui/geo-panel';
import { trp } from './ui/i18n-physio';
import { atlasTab, headline, interiorDossier, kindLabel, physioDossier, searchPhysio, type PhysioUiHooks } from './ui/physio-panel';
import { trc } from './ui/i18n-climate';
import { ClimateDock, climateDossier, type ClimateDockTab } from './ui/climate-panel';
import { type CompareItem, HumanAtlas, itemPoint, placeName } from './layers/human/atlas';
import type { Cable, Chokepoint, City, Corridor, Country } from './layers/human/data';
import { haversineKm } from './layers/human/data';
import { AuthorCard } from './ui/author';
import { autoTier, FrameGovernor, lite, quality, storeChoice, storedChoice, type QualityChoice, whenIdle } from './core/device';
import { prefersReducedMotion } from './core/motion';
import { trh } from './ui/i18n-human';
import { cableDossier, cityDossier, compareDossier, countryDist, countryDossier, fmtBig, tradeDossier, worldTab, type HumanUiHooks } from './ui/human-panel';
import { trb } from './ui/i18n-broadcast';
import type { BroadcastDirector } from './ui/broadcast';
import type { SnapshotController, SnapshotTelemetry } from './ui/snapshot';
import { Panel, titleCase } from './ui/panel';
import { Timeline } from './ui/timeline';
import { Planets, PLANETS } from './sky/planets';
import type { Pass } from './sky/passes';
import { azElDir, PASS_COLORS } from './sky/scene';
import { SkyWatch, WATCH_IDS, type Place } from './sky/watch';
import { placeDossier } from './ui/place-panel';
import { compassPoint, darkness, trs } from './ui/i18n-sky';
import { CislunarLayer, LD_RINGS, type CraftEntry, type FlybyEntry, type LPointId } from './space/cislunar';
import { LD_KM, trackScene } from './space/ephem';
import { flybyDossier, lpointDossier, probeDossier, weekSection, type DeepHooks } from './ui/deep-panel';
import { trd } from './ui/i18n-deep';
import { StudioOverlayLayer } from './layers/quiz-marker';
import type { StudioController } from './studio/controller';
import type { SolarMode } from './solar/mode';
import { trst, type AppMode, type QuizCategoryId } from './ui/i18n-studio';

function loadTex(loader: TextureLoader, url: string): Promise<Texture> {
  return new Promise((resolve, reject) => loader.load(url, resolve, undefined, () => reject(new Error(`Could not load ${url}`))));
}
async function loadJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
  return r.json();
}

export const VALID_QUIZ_CATS: QuizCategoryId[] = [
  'all',
  'countries',
  'capitals',
  'mountains-rivers',
  'straits-seas',
  'climate-biomes',
  'solar-all',
  'solar-planets',
  'solar-moons',
  'solar-concepts',
];

function parseQuizParams(params: URLSearchParams, fallbackLen: number): { cat: QuizCategoryId; len: number; seed?: string } {
  const rawCat = params.get('quiz') ?? '';
  const cat = VALID_QUIZ_CATS.includes(rawCat as QuizCategoryId) ? (rawCat as QuizCategoryId) : 'all';
  const rawLen = Number(params.get('len'));
  const len = rawLen === 5 || rawLen === 10 ? rawLen : fallbackLen;
  const seed = params.get('seed') ?? undefined;
  return { cat, len, seed };
}

export class App {
  R: Renderer;
  rig: CameraRig;
  earth!: Earth;
  atmosphere!: Atmosphere;
  sky!: Sky;
  sun!: Sun;
  moon!: Moon;
  spacecraft!: SpacecraftManager;
  cis!: CislunarLayer;
  /** Why JWST is on its modelled halo instead of the JPL ephemeris (null = real JPL position). */
  private jwstModelWhy: string | null = 'loading';
  private precM = new Matrix4();
  private deepState = { all: false };
  private deepHud = h('div.deephud.glass', { hidden: true });
  private deepBtn = h('button.btn') as HTMLButtonElement;
  private scaleBar = h('div.scalebar', {}, h('i'), h('span.num'));
  private pendingNeo: string | null = null;
  private pendingQuake: string | null = null;
  private pendingEvent: string | null = null;
  private pendingPad: string | null = null;
  private urlSyncSuspended = true;
  private navSeq = 0;
  private srcBtn!: HTMLButtonElement;
  quakes = new QuakeLayer();
  tectonics = new TectonicLayer();
  graticule = new GraticuleLayer();
  timezones = new TimeZoneLayer();
  seasons = new SeasonsLayer();
  measure = new MeasureLayer();
  physio!: PhysioAtlas;
  climate = new ClimateAtlas();
  events = new EventLayer();
  aurora = new AuroraLayer();
  launches = new LaunchLayer();
  sats = new SatelliteLayer();
  aircraft = new AircraftLayer();
  studioOverlay = new StudioOverlayLayer();
  layers: Layer[] = [];
  panel!: Panel;
  geoDock!: GeoDock;
  climateDock!: ClimateDock;
  human!: HumanAtlas;
  humanUi!: HumanUiHooks;
  /** Lessons & Quiz: its code (lesson tours, 61 quiz questions) is a separate chunk, fetched when Studio first opens. */
  studio?: StudioController;
  private studioP: Promise<StudioController> | null = null;
  /** Geography layers that were on when the app last left for Space (put back when Geography / Studio opens). */
  private savedGeoLayers: GeoLayerState | null = null;
  mode: AppMode = 'space';
  /** Solar System workspace: its own chunk, scene and WebGL context, created on entry and destroyed on exit. */
  solar: SolarMode | null = null;
  private solarModP: Promise<typeof import('./solar/mode')> | null = null;
  private solarOpenP: Promise<SolarMode | null> | null = null;
  private solarSeq = 0;
  /** The workspace the Solar System was entered from (Earth comes back exactly as it was left). */
  private beforeSolar: Exclude<AppMode, 'solar'> = 'space';
  private modeSwitchEl!: HTMLElement;
  private modeBtns = new Map<AppMode, HTMLButtonElement>();
  private savedSpaceLayers: { sats: boolean; aurora: boolean; launches: boolean; aircraft: boolean; constellations: boolean; cis: boolean } | null = null;
  timeline = new Timeline();
  selection: Pick | null = null;
  following: Pick | null = null;
  ctx: FrameCtx;
  private timer = new Timer();
  private sunDir = new Vector3(1, 0, 0);
  private moonPos = new Vector3();
  private ui = document.getElementById('ui')!;
  /** Author & portfolio badge and card (ui/author.ts). */
  private author = new AuthorCard();
  private labelsEl = h('div.labels');
  /** Measured screen size of each label (by key and text) for decluttering. */
  private labelSize = new Map<string, { text: string; cls: string; w: number; h: number }>();
  private tooltip = h('div.tooltip.glass');
  private toasts = h('div.toasts', { 'aria-live': 'polite' });
  private clockT = h('span.num');
  private clockD = h('span.num');
  private liveDot = h('span.live-dot', {}, tr().statusLive);
  private ticker = h('a.ticker', { target: '_blank', rel: 'noopener' });
  private sources = h('div.sources.glass', { role: 'dialog', 'aria-label': tr().sourcesAria });
  private rail = h('nav.rail.glass', { 'aria-label': tr().layersAria });
  private labelPool = new Map<string, HTMLElement>();
  private seenQuakes = new Set<string>();
  private lastHover = 0;
  private constellationsOn = false;
  private cloudsUserOff = false;
  private touring = false;
  private tourTimer = 0;
  private tourBtn!: HTMLButtonElement;
  private broadcastBtn!: HTMLButtonElement;
  private snapBtn!: HTMLButtonElement;
  private soundBtn!: HTMLButtonElement;
  private lightBtn!: HTMLButtonElement;
  /** Geography / Studio "Atlas light" (always day). On by default; the choice is remembered. */
  private atlasLightOn = localStorage.getItem(ATLAS_LIGHT_KEY) !== 'sun';
  /** 0 = live Sun … 1 = atlas light; eased every frame so switching mode or toggling is a smooth sweep. */
  private atlasMix = 0;
  /** Light direction actually given to the globe, clouds and atmosphere (the live Sun, or the atlas headlight). */
  private globeLight = new Vector3(1, 0, 0);
  private tmpHead = new Vector3();
  private tmpUp = new Vector3();
  private tmpRight = new Vector3();
  private tmpQ = new Quaternion();
  private tmpQ0 = new Quaternion();
  private broadcastSatIndex = -1;
  private chromeWasHidden = false;
  /** Mission Broadcast and Snapshot/Poster are code-split: loaded on first use (and prefetched when idle). */
  broadcast: BroadcastDirector | null = null;
  snapshot: SnapshotController | null = null;
  private broadcastP: Promise<BroadcastDirector> | null = null;
  private snapshotP: Promise<SnapshotController> | null = null;
  private toggleSound!: () => Promise<boolean>;
  private broadcastWanted = false;
  private currentNewsItem: { title: string; site: string; published: string; url: string } | null = null;
  private bootEl!: HTMLElement;
  private bootSub!: HTMLElement;
  private bootFeeds = h('div.feeds');
  private bootBar = h('i');
  watch!: SkyWatch;
  planets!: Planets;
  skyMode = false;
  private skyHud = h('div.skyhud.glass', { hidden: true, role: 'region' });
  private skyNext = h('button.skynext.glass', { hidden: true });
  private lastClick = { t: 0, x: 0, y: 0 };
  private skyOffTimer = 0;
  private leavingSky = false;
  private firstFrame = false;
  private stationIdx: number[] = [];
  private stationIdxFor: unknown = null;
  private hiRes = false;

  constructor(canvas: HTMLCanvasElement) {
    this.R = new Renderer(canvas);
    restoreBitmapsOnContextLoss(this.R.renderer, (s) => (this.R.suspended = s));
    this.rig = new CameraRig(this.R.camera, canvas);
    this.ctx = {
      date: new Date(),
      now: Date.now(),
      t: 0,
      dt: 0,
      camera: this.R.camera,
      earthMatrix: new Matrix4(),
      sunDir: this.sunDir,
      width: innerWidth,
      height: innerHeight,
    };
  }

  // ---------------------------------------------------------------- boot ----
  async start() {
    this.buildBoot();
    // Progressive boot: the opening shot only needs 4K maps and the 6' elevation grid (~11 MB, decoded off the
    // main thread). 8K maps, the 3' grid and the 1' mountain patches stream in after the first frame.
    // Lite profile (phones, low-end hardware): stay on the 4K maps and the 6′ grid; see core/device.ts.
    this.hiRes = quality.hiRes && this.R.maxTexture >= 8192;
    let done = 0;
    const total = 11;
    const step = <T>(p: Promise<T>) =>
      p.then((v) => {
        done++;
        this.bootBar.style.width = `${(done / total) * 60}%`;
        return v;
      });
    const [day, lights, heightMap, lift, ocean, landSoft, skyTex, moonTex, stars, consts, tectonicsData] = await Promise.all([
      step(loadBitmapTexture('/assets/earth_day_4k.jpg', { srgb: true })),
      step(loadBitmapTexture('/assets/earth_lights_4k.jpg', { channels: 'r' })),
      // NOAA ETOPO 2022 elevation + bathymetry, 3600×1800 first (7200×3600 follows when 8K textures are supported)
      step(loadHeightTexture('/assets/earth_height_lo.bin')),
      step(loadTex(new TextureLoader(), '/assets/earth_lift.png')),
      step(loadBitmapTexture('/assets/earth_ocean_4k.png', { channels: 'r' })),
      step(loadBitmapTexture('/assets/earth_landsoft.png', { channels: 'r' })),
      // Low tier: 2K star / Moon maps (a quarter of the download and of the GPU memory).
      step(loadBitmapTexture(quality.skyMaxWidth <= 2048 ? '/assets/sky_2k.jpg' : '/assets/sky_4k.jpg', { srgb: true, maxWidth: quality.skyMaxWidth })),
      step(loadBitmapTexture(quality.skyMaxWidth <= 2048 ? '/assets/moon_2k.jpg' : '/assets/moon_4k.jpg', { srgb: true, maxWidth: quality.skyMaxWidth })),
      step(loadJson<StarCatalog>('/assets/stars.json')),
      step(loadJson<Constellation[]>('/assets/constellations.json')),
      step(loadJson<TectonicData>('/assets/tectonics.json')),
    ]);

    performance.mark('atlas:assets');
    relief.setLift(lift);
    heightMap.applyGround();
    const height = heightMap.tex;
    const patches = emptyHeightPatches();
    this.rig.groundAt = (n) => relief.groundAtLocal(n);
    this.atmosphere = new Atmosphere();
    this.earth = new Earth({ day, lights, ocean, landSoft, height, patches }, this.R.renderer, this.atmosphere.scatterUniforms);
    this.tectonics.setHeightMap(height);
    this.tectonics.setData(tectonicsData);
    this.sky = new Sky(skyTex, stars, consts, this.R.renderer.getPixelRatio());
    this.sun = new Sun();
    this.moon = new Moon(moonTex);
    this.spacecraft = new SpacecraftManager(this.R.renderer);
    this.cis = new CislunarLayer(this.R.renderer.getPixelRatio());
    this.physio = new PhysioAtlas(this.R.renderer.getPixelRatio());
    this.physio.setHeightMap(height);
    this.physio.onData = () => {
      this.refreshRail();
      if (!this.panel.current && this.panel.currentTab === 'atlas') this.panel.refresh();
      if (this.physio.status === 'error') this.toast(trp().loadError, this.physio.error ?? '');
    };
    this.physio.interior.onClosed = () => this.onInteriorClosed();
    this.climate.setHeightMap(height);
    this.climate.onChange = () => {
      this.refreshRail();
      this.climateDock?.render();
      if (this.selection?.kind === 'climate') this.panel.refresh();
    };
    this.human = new HumanAtlas(this.R.renderer.getPixelRatio());
    this.human.setHeightMap(height);
    this.human.ctxNow = () => this.ctx;
    this.human.cities.ctxNow = () => this.ctx;
    this.human.cables.ctxNow = () => this.ctx;
    this.human.trade.ctxNow = () => this.ctx;
    this.human.onChange = () => {
      this.refreshRail();
      this.refreshHumanPanel();
      // A new complete pair (not a swap) frames both places and the arc, once the dossier has laid out.
      const { a, b } = this.human.compare;
      const pa = a && itemPoint(a);
      const pb = b && itemPoint(b);
      const key = this.human.compareOpen && pa && pb ? [`${pa.lat},${pa.lon}`, `${pb.lat},${pb.lon}`].sort().join('|') : null;
      if (key && key !== this.compareFramed) requestAnimationFrame(() => requestAnimationFrame(() => this.frameCompare()));
      this.compareFramed = key;
      if (this.human.compareOpen) this.syncUrl('replace');
    };
    this.humanUi = this.makeHumanUi();
    this.earth.group.add(...this.physio.groups, ...this.climate.groups, ...this.human.groups);
    this.earth.group.add(
      this.quakes.group,
      this.tectonics.group,
      this.graticule.group,
      this.timezones.group,
      this.seasons.group,
      this.measure.group,
      this.events.group,
      this.aurora.group,
      this.launches.group,
      this.aircraft.group,
      this.studioOverlay.group,
    );
    this.sats.earthGroup = this.earth.group;
    this.R.scene.add(this.sky.group, this.sun.mesh, this.earth.group, this.atmosphere.mesh, this.moon.group, this.sats.group, this.spacecraft.group, this.cis.group);
    this.layers = [this.quakes, this.tectonics, this.graticule, this.timezones, this.seasons, this.measure, ...this.physio.layers, ...this.climate.layers, ...this.human.layers, this.studioOverlay, this.events, this.aurora, this.launches, this.aircraft, this.sats];
    relief.onElevationChange = () => {
      if (this.measure.points.length) this.measure.rebuild();
      this.human.onReliefChange();
      this.studioOverlay.rebuild();
    };
    this.watch = new SkyWatch(this.sats, () => clock.now());
    this.watch.onChange = () => this.onWatchChange();
    this.earth.group.add(this.watch.scene.globe, this.watch.scene.local);
    this.planets = new Planets(this.R.renderer.getPixelRatio());
    this.sky.group.add(this.planets.points);

    performance.mark('atlas:scene');
    this.wireFeeds();
    this.buildUI();
    this.bindInput();
    performance.mark('atlas:ui');
    // Upload the boot textures in time-budgeted strips and link the visible shaders in parallel
    // (KHR_parallel_shader_compile) so neither the boot screen nor the first rendered frame stalls on upload / link.
    for (const t of [day, lights, ocean, landSoft, skyTex, moonTex]) await uploadInStrips(this.R.renderer, t, BOOT_STRIPS);
    this.R.renderer.initTexture(height); // DataTexture: keeps its data, nothing to release
    await nextFrame();
    await this.R.compileAsync();
    performance.mark('atlas:compiled');

    const params = new URLSearchParams(location.search);
    if (params.has('plates') || params.has('tectonics')) {
      this.tectonics.setVisible(true);
      this.refreshRail();
    }
    const physioParam = params.get('physio');
    if (physioParam !== null) {
      const tk = (physioParam || 'hydro,landforms,currents').split(',').map((x) => x.trim().toLowerCase());
      void this.setPhysioLayers({
        hydro: tk.includes('hydro') || tk.includes('rivers'),
        landforms: tk.includes('landforms') || tk.includes('land'),
        currents: tk.includes('currents'),
      });
    }
    const geoParam = params.get('geo');
    if (geoParam) {
      const tokens = geoParam.split(',').map((x) => x.trim().toLowerCase());
      if (tokens.includes('grid')) this.graticule.setVisible(true);
      if (tokens.includes('tz') || tokens.includes('timezones')) this.toggleGeoTool('timezones', true);
      if (tokens.includes('seasons')) this.toggleGeoTool('seasons', true);
      if (tokens.includes('measure')) this.toggleGeoTool('measure', true);
      this.refreshRail();
    }
    const climateParam = params.get('climate');
    if (climateParam !== null) {
      const tk = (climateParam || 'koppen').split(',').map((x) => x.trim().toLowerCase());
      if (params.has('month')) {
        const m = Number(params.get('month'));
        if (Number.isFinite(m) && m >= 1 && m <= 12) this.climate.winds.setMonth(m);
      }
      if (tk.includes('koppen')) void this.toggleClimateLayer('koppen', true);
      else if (tk.includes('biomes') || tk.includes('biome')) void this.toggleClimateLayer('biomes', true);
      if (tk.includes('winds') || tk.includes('wind')) void this.toggleClimateLayer('winds', true);
      if (tk.includes('probe')) this.toggleClimateProbe(true);
    }
    const humanParam = params.get('human');
    if (humanParam !== null) {
      const tk = (humanParam || 'political').split(',').map((x) => x.trim().toLowerCase());
      if (tk.includes('political') || tk.includes('countries')) void this.toggleHumanLayer('political', true);
      if (tk.includes('cities')) void this.toggleHumanLayer('cities', true);
      if (tk.includes('cables')) void this.toggleHumanLayer('cables', true);
      if (tk.includes('trade')) void this.toggleHumanLayer('trade', true);
    }
    const countryParam = params.get('country');
    // ?country=AZE: the opening shot itself lands on the country (selecting it before the intro flight would be
    // overridden by that flight), so wait for the outlines here; they load in parallel with the shader compile.
    const deepCountry = countryParam
      ? await this.human.ensureCountries().then(
          () => this.human.byA3.get(countryParam.toUpperCase()) ?? null,
          (e) => {
            console.error('[deep link] country outlines failed to load', e);
            return null;
          },
        )
      : null;
    if (countryParam && !deepCountry) console.warn(`[deep link] unknown country code "${countryParam}"`);
    const compareParam = params.get('compare');
    if (compareParam) {
      const cmpBootSeq = this.navSeq;
      void Promise.all([this.human.ensureCountries(), this.human.ensureCities()]).then(() => {
        if (this.navSeq !== cmpBootSeq) return;
        const items = compareParam.split(',').map((tok) => this.resolveCompareToken(tok.trim()));
        if (items.some((x) => x?.kind === 'city')) this.human.setCompareMode('city');
        if (items[0]) this.human.setCompare('a', items[0]);
        if (items[1]) this.human.setCompare('b', items[1]);
        this.openCompare(undefined, { historyMode: 'replace', focus: false });
      });
    }
    const probeParam = params.get('probe');
    if (probeParam) {
      const [pla, plo] = probeParam.split(',').map(Number);
      if (isFinite(pla) && isFinite(plo)) {
        void this.probeClimatePoint(pla, plo, undefined, false, undefined, { historyMode: 'replace', focus: false });
      }
    }
    if (params.has('t')) clock.jumpTo(Date.parse(params.get('t')!));
    const ss = subSolarPoint(clock.date());
    // Opening shot: start far out over the day/night line, then descend.
    const startView: View = { kind: 'globe', lat: 16, lon: ss.lon + 58, dist: 4.5 };
    if (deepCountry) {
      startView.lat = deepCountry.label[1];
      startView.lon = deepCountry.label[0];
      startView.dist = countryDist(deepCountry);
    } else if (params.has('lat')) {
      startView.lat = Number(params.get('lat'));
      startView.lon = Number(params.get('lon'));
      startView.dist = Number(params.get('dist') ?? 3.2);
      if (params.has('hdg')) startView.hdg = Number(params.get('hdg'));
    }
    const intro = !prefersReducedMotion() && !params.has('nointro');
    this.rig.set(intro ? { ...startView, dist: 30, lon: startView.lon - 55 } : { ...startView });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || !this.loopParked || this.solar) return;
      this.loopParked = false;
      this.timer.reset();
      requestAnimationFrame(this.loop);
    });
    this.loop();

    this.bootBar.style.width = '100%';
    await new Promise((r) => setTimeout(r, intro ? 700 : 0));
    this.bootEl.classList.add('done');
    performance.mark('atlas:ready');
    if (intro) {
      this.rig.flyTo(startView, 7);
      setTimeout(() => document.body.classList.remove('hide-ui'), 4200);
    } else document.body.classList.remove('hide-ui');
    setTimeout(() => this.bootEl.remove(), 1600);
    (window as any).__atlas = this;
    if (deepCountry) this.select(this.human.countryPick(deepCountry), false); // the camera is already on its way
    void this.warmHiddenShaders()
      .then(() => this.upgradeAssets())
      .then(() => {
        // Warm the code-split feature chunks while idle so Broadcast / Snapshot open instantly.
        whenIdle(() => void Promise.all([import('./ui/broadcast'), import('./ui/snapshot')]));
      });
    const bootSeq = this.navSeq;
    const bootAlive = () => this.navSeq === bootSeq;
    const bootSelectOpts = { historyMode: 'replace' as const, focus: false };
    // Deep link: ?physio=…,interior opens the Earth's-interior cutaway.
    if (params.get('physio')?.toLowerCase().includes('interior')) this.toggleInterior(true);
    // Deep links for shareable geography & space objects (?city, ?cable, ?choke, ?corridor, ?physio_item, ?moon, ?craft, ?quake, ?event, ?pad)
    const cityParam = params.get('city');
    if (cityParam) {
      void this.human.ensureCities().then(() => {
        if (!bootAlive()) return;
        const c = this.findCityByToken(cityParam);
        if (c) void this.selectCity(c, bootAlive, bootSelectOpts);
      });
    }
    const cableParam = params.get('cable');
    if (cableParam) {
      void this.toggleHumanLayer('cables', true).then(() => {
        if (!bootAlive()) return;
        const c = this.human.cables.cables.find((x) => x.id === cableParam);
        if (c) this.select(this.human.cables.cablePick(c), true, bootSelectOpts);
      });
    }
    const chokeParam = params.get('choke');
    if (chokeParam) void this.selectTrade('choke', chokeParam, bootAlive, bootSelectOpts);
    const corridorParam = params.get('corridor');
    if (corridorParam) void this.selectTrade('corridor', corridorParam, bootAlive, bootSelectOpts);
    const physioItemParam = params.get('physio_item');
    if (physioItemParam) void this.selectPhysioByToken(physioItemParam, true, bootAlive, bootSelectOpts);
    if (params.has('moon')) this.select(this.moonPick());
    if (params.has('quake')) this.pendingQuake = params.get('quake');
    if (params.has('event')) this.pendingEvent = params.get('event');
    if (params.has('pad')) this.pendingPad = params.get('pad');
    // Deep link: ?jwst opens the James Webb Space Telescope at Sun-Earth L2.
    if (params.has('jwst')) {
      jwstPosition(clock.now(), sunVector(clock.date(), this.sunDir).dir, this.spacecraft.jwstPos);
      this.select(this.jwstPick());
    }
    // Deep links into near space: ?near (overview), ?neo=<designation>, ?l1 / ?l2, ?craft=<id>.
    if (params.has('near')) this.flyNearSpace();
    if (params.has('neo')) this.pendingNeo = params.get('neo');
    if (params.has('l1') || params.has('l2')) this.select(this.cis.lPick(params.has('l1') ? 'L1' : 'L2'));
    const craftParam = params.get('craft');
    if (craftParam) {
      const c = this.cis.craft(craftParam as CraftEntry['c']['id']);
      if (c) this.select(this.cis.craftPick(c));
    }
    // Deep link: ?obs=lat,lon[&sky] opens a sky-watch point (and optionally the ground view).
    const obs = params.get('obs');
    if (obs) {
      const [la, lo] = obs.split(',').map(Number);
      if (isFinite(la) && isFinite(lo)) {
        this.setPlace({ name: null, sub: null, lat: la, lon: lo, elevM: 0, timezone: null, source: 'click' }, !params.has('sky'));
        if (params.has('sky')) this.enterSky(params.has('az') ? Number(params.get('az')) : undefined, params.has('el') ? Number(params.get('el')) : undefined, params.has('nointro') ? 0.01 : 4.5);
      }
    }
    // Deep link: ?ambient or ?broadcast enters Mission Broadcast / Ambient Mode (optional &stop=<id>).
    if (params.has('ambient') || params.has('broadcast')) {
      const stopId = params.get('stop') ?? undefined;
      const delay = intro ? 2600 : 120;
      setTimeout(() => this.mode !== 'solar' && this.startBroadcast(stopId).catch(() => {}), delay); // failure reported by chunkFailed
    }
    // Deep links for Top Mode Switcher & Geography Studio (?mode=space|geo|studio, ?lesson=<id>&step=<1..N>, ?quiz=<cat>)
    const modeParam = params.get('mode')?.toLowerCase();
    const lessonParam = params.get('lesson');
    const stepParam = params.get('step');
    const quizParam = params.get('quiz');
    const hasGeoDeepLink =
      geoParam !== null ||
      physioParam !== null ||
      climateParam !== null ||
      humanParam !== null ||
      countryParam !== null ||
      cityParam !== null ||
      cableParam !== null ||
      chokeParam !== null ||
      corridorParam !== null ||
      physioItemParam !== null ||
      compareParam !== null ||
      probeParam !== null;
    if (modeParam === 'solar') {
      this.setMode('solar', true);
      void this.solarOpenP?.then((sol) => {
        sol?.applyParams(params, false);
        this.urlSyncSuspended = false;
        this.syncUrl('replace');
      });
    } else if (lessonParam || quizParam !== null || modeParam === 'studio') {
      this.setMode('studio', true);
      void this.ensureStudio().then(async (st) => {
        try {
          if (this.mode !== 'studio') return;
          if (lessonParam) {
            const parsedStep = stepParam ? Math.max(0, parseInt(stepParam, 10) - 1) : 0;
            const stepIdx = Number.isFinite(parsedStep) ? parsedStep : 0;
            await st.startLesson(lessonParam, stepIdx, { fromUrl: true });
          } else if (quizParam !== null) {
            const { cat, len, seed } = parseQuizParams(params, st.quizRoundSize);
            await st.startQuiz(cat, len, true, seed);
          }
        } finally {
          this.urlSyncSuspended = false;
          this.syncUrl('replace');
        }
      });
    } else if (modeParam === 'geo' || (!modeParam && hasGeoDeepLink)) {
      this.setMode('geo', true);
      this.urlSyncSuspended = false;
    } else {
      this.urlSyncSuspended = false;
    }
    window.addEventListener('popstate', () => void this.applyUrlFromHistory());
  }

  /** Link the programs of layers that start hidden (aircraft, plates, sky watch, near space…) so toggling them later doesn't hitch. */
  private async warmHiddenShaders() {
    const hidden: { visible: boolean }[] = [];
    this.R.scene.traverse((o) => {
      // Lights stay as they are: they are part of every program's key (NUM_*_LIGHTS).
      if (!o.visible && !(o as { isLight?: boolean }).isLight) {
        o.visible = true;
        hidden.push(o);
      }
    });
    const ready = this.R.compileAsync();
    for (const o of hidden) o.visible = false;
    await ready;
    performance.mark('atlas:shaders-warm');
  }

  /** Stream in the full-resolution maps after the first frame; each GPU upload gets its own frame. */
  private async upgradeAssets() {
    const R = this.R.renderer;
    const fail = (what: string) => (e: Error) => {
      console.error(`[assets] ${what} failed to load; staying on the lower-resolution data`, e);
      this.toast(tr().assetUpgradeFailed, `${what}: ${e.message}`);
    };
    // The 1′ mountain patches (~8 MB) only pay off with the full-resolution maps.
    const patchesP = lite ? null : loadHeightPatches('/assets/earth_height_patches.bin');
    if (this.hiRes) {
      const heightP = loadHeightTexture('/assets/earth_height_hi.bin');
      const maps = [
        loadBitmapTexture('/assets/earth_day_8k.jpg', { srgb: true }).then(async (t) => {
          t.anisotropy = R.capabilities.getMaxAnisotropy();
          await uploadInStrips(R, t);
          this.earth.setSurfaceMaps({ day: t }, R);
        }).catch(fail('8K day map')),
        loadBitmapTexture('/assets/earth_lights_8k.jpg', { channels: 'r' }).then(async (t) => {
          t.anisotropy = R.capabilities.getMaxAnisotropy();
          await uploadInStrips(R, t);
          this.earth.setSurfaceMaps({ lights: t }, R);
        }).catch(fail('8K city lights')),
        loadBitmapTexture('/assets/earth_ocean_8k.png', { channels: 'r' }).then(async (t) => {
          t.anisotropy = R.capabilities.getMaxAnisotropy();
          await uploadInStrips(R, t);
          this.earth.setSurfaceMaps({ ocean: t }, R);
        }).catch(fail('8K ocean mask')),
        loadBitmapTexture('/assets/sky_8k.jpg', { srgb: true }).then(async (t) => {
          await uploadInStrips(R, t);
          this.sky.setMap(t);
        }).catch(fail('8K star map')),
      ];
      try {
        const hm = await heightP;
        await nextFrame();
        hm.applyGround();
        this.earth.setHeight(hm.tex, R);
        this.tectonics.setHeightMap(hm.tex);
        this.physio.setHeightMap(hm.tex);
        this.climate.setHeightMap(hm.tex);
        this.human.setHeightMap(hm.tex);
        R.initTexture(hm.tex);
        performance.mark('atlas:height-hi');
      } catch (e) {
        fail('ETOPO 3′ elevation')(e as Error);
      }
      await Promise.all(maps);
    }
    if (patchesP) {
      try {
        const p = await patchesP;
        await nextFrame();
        R.initTexture(p.tex);
        p.raiseGround();
        this.earth.setPatches(p);
        performance.mark('atlas:patches');
      } catch (e) {
        fail('ETOPO 1′ mountain patches')(e as Error);
      }
    }
    performance.mark('atlas:full-res');
  }

  private buildBoot() {
    document.body.classList.add('hide-ui');
    this.bootSub = h('p', {}, tr().bootSubtitle);
    this.bootEl = h(
      'div.boot',
      { role: 'status' },
      h(
        'div.inner',
        {},
        h('h1', {}, 'Orbital Atlas'),
        this.bootSub,
        h('div.bar', {}, this.bootBar),
        this.bootFeeds,
      ),
    );
    document.body.append(this.bootEl);
    const draw = () => {
      if (!this.bootEl.isConnected) return;
      this.bootSub.textContent = tr().bootSubtitle;
      this.bootFeeds.replaceChildren(
        ...Object.values(feeds)
          .filter((f) => f.name !== 'aircraft')
          .map((f) => {
            const s = f.status;
            const cls = s.ok ? 'ok' : s.error ? 'bad' : 'wait';
            return h(`span.${cls}`, { title: s.error ?? '' }, feedInfo(f.name as FeedName).label);
          }),
      );
    };
    statusBus.on(draw);
    onLangChange(draw);
    draw();
  }

  // ---------------------------------------------------------------- data ----
  private wireFeeds() {
    feeds.quakes.on((d) => {
      this.quakes.setData(d.features);
      this.timeline.quakes = this.quakes.quakes;
      this.announceQuakes(d.features);
      if (this.pendingQuake) {
        const q = this.quakes.quakes.find((x) => x.id === this.pendingQuake);
        this.pendingQuake = null;
        if (q) this.selectQuake(q, { historyMode: 'replace', focus: false });
      }
      this.refreshRail();
    });
    feeds.events.on((d) => {
      this.events.setData(d.events);
      if (this.pendingEvent) {
        const ev = this.events.events.find((x) => x.id === this.pendingEvent);
        this.pendingEvent = null;
        if (ev) this.selectEvent(ev, { historyMode: 'replace', focus: false });
      }
      this.refreshRail();
    });
    feeds.aurora.on((d) => {
      this.aurora.setData(d);
      this.refreshRail();
    });
    feeds.launches.on((d) => {
      this.launches.setData(d, Date.now());
      this.timeline.launches = d;
      if (this.pendingPad) {
        const pad = this.launches.pads.find((p) => p.key === this.pendingPad);
        this.pendingPad = null;
        if (pad) this.select(this.padPick(pad), true, { historyMode: 'replace', focus: false });
      }
      this.refreshRail();
    });
    feeds.tle.on((txt) => {
      if (this.sats.metas.length === 0) this.sats.load(txt, () => clock.now());
    });
    this.sats.onReady = () => {
      this.refreshRail();
      this.watch.tick();
      const satParam = new URLSearchParams(location.search).get('sat');
      if (satParam) {
        const idx = this.sats.indexOf(Number(satParam));
        if (idx >= 0) {
          const p = this.satPick(idx);
          this.select(p, false);
          if (new URLSearchParams(location.search).has('ride')) this.toggleFollow(p);
        }
      }
    };
    clock.on(() => this.sats.invalidate());
    feeds.aircraft.on((d) => {
      this.aircraft.setData(d);
      this.refreshRail();
    });
    feeds.news.on((d) => this.setTicker(d));
    feeds.flybys.on((d) => {
      const sel = this.selection?.kind === 'asteroid' ? (this.selection.data as FlybyEntry).f.des : null;
      this.cis.setFlybys(d.objects);
      this.refreshRail();
      // Keep an open flyby dossier pointing at the refreshed entry.
      if (sel) {
        const e = this.cis.flyby(sel);
        if (e) this.select(this.cis.flybyPick(e), false);
      }
      if (this.pendingNeo) {
        const e = this.cis.flyby(this.pendingNeo);
        this.pendingNeo = null;
        if (e) this.select(this.cis.flybyPick(e), true, { historyMode: 'replace', focus: false });
      }
    });
    feeds.deep.on((d) => {
      this.cis.setCrafts(d.crafts);
      // An open L-point / spacecraft / JWST dossier was built before (or with older) ephemerides: rebuild it.
      const sel = this.selection;
      if (sel?.kind === 'lpoint' || sel?.kind === 'jwst') this.panel.show(sel);
      else if (sel?.kind === 'probe') {
        const c = this.cis.craft(sel.id as CraftEntry['c']['id']);
        if (c) this.select(this.cis.craftPick(c), false);
      }
    });
    feeds.wind.on((d) => d[0] && sound.setSolarWind(d[0].speed));
    statusBus.on(() => this.refreshSources());
    statusBus.on(() => this.refreshFeedHealth());

    // Geography / Studio only draw quakes and natural events; the other space feeds start the first time Space opens.
    for (const n of GEO_FEEDS) feeds[n].start();
    if (bootMode() === 'space') this.startSpaceFeeds();
    // Clouds: live 3-hourly IR composite (night/fallback) + NASA GIBS VIIRS daily visible COT (day side).
    // Decoded off the main thread and uploaded on their own frame (4096×2048 maps would otherwise stall a frame).
    const loadClouds = () =>
      loadBitmapTexture(`/api/clouds?ts=${Date.now()}${quality.cloudWidth ? `&w=${quality.cloudWidth}` : ''}`, { channels: 'r' }).then(
        async (t) => {
          // Sampler first (wrap / anisotropy are baked in at upload), pixels in strips, then onto the globe.
          Earth.cloudSampler(t, this.R.renderer);
          await uploadInStrips(this.R.renderer, t);
          const wasOff = this.cloudsUserOff;
          this.earth.setClouds(t, this.R.renderer);
          if (wasOff || this.skyMode) this.earth.setCloudsVisible(false);
          this.refreshRail();
        },
        (e) => console.warn('[clouds] live IR cloud map unavailable', e),
      );
    const loadDayClouds = () =>
      loadBitmapTexture(`/api/clouds-day?ts=${Date.now()}${quality.cloudWidth && quality.cloudWidth < 4096 ? `&w=${quality.cloudWidth}` : ''}`, { channels: 'rg' }).then(
        async (t) => {
          Earth.cloudSampler(t, this.R.renderer);
          await uploadInStrips(this.R.renderer, t);
          const wasOff = this.cloudsUserOff;
          this.earth.setDayClouds(t, this.R.renderer);
          if (wasOff || this.skyMode) this.earth.setCloudsVisible(false);
          this.refreshRail();
        },
        (e) => console.warn('[clouds] NASA GIBS VIIRS day cloud map unavailable; using IR fallback', e),
      );
    loadClouds();
    loadDayClouds();
    setInterval(whenVisible(loadClouds), 60 * 60_000);
    setInterval(whenVisible(loadDayClouds), 6 * 60 * 60_000);
    // If the data server was down, pick up clouds again as soon as it answers.
    server.on((up) => {
      if (!up) return;
      if (!this.earth.cloudMaterial.uniforms.cloudMap.value) loadClouds();
      if (!this.earth.cloudMaterial.uniforms.cloudDayMap.value) loadDayClouds();
    });
  }

  setAtlasLight(on: boolean) {
    this.atlasLightOn = on;
    localStorage.setItem(ATLAS_LIGHT_KEY, on ? 'atlas' : 'sun');
    this.syncLightBtn();
    sound.tick();
  }

  private syncLightBtn() {
    if (!this.lightBtn) return;
    const s = tr();
    this.lightBtn.setAttribute('aria-pressed', String(this.atlasLightOn));
    this.lightBtn.setAttribute('aria-label', s.btnAtlasLightAria);
    this.lightBtn.title = this.atlasLightOn ? s.btnAtlasLightOnTitle : s.btnAtlasLightOffTitle;
  }

  /**
   * Atlas light for Geography / Studio: a headlight from the upper left of the view (classic north-west hillshade)
   * instead of the real Sun, eased in and out. Space, the sky view and the Seasons tool always use the real Sun.
   */
  private updateGlobeLight(dt: number) {
    const want = this.atlasLightOn && this.mode !== 'space' && !this.skyMode && !this.seasons.visible ? 1 : 0;
    this.atlasMix = prefersReducedMotion() ? want : this.atlasMix + (want - this.atlasMix) * (1 - Math.exp(-dt * 2.2));
    if (Math.abs(want - this.atlasMix) < 1e-3) this.atlasMix = want;
    if (this.atlasMix === 0) {
      this.globeLight.copy(this.sunDir);
    } else {
      const cam = this.R.camera;
      this.tmpUp.set(0, 1, 0).applyQuaternion(cam.quaternion);
      this.tmpRight.set(1, 0, 0).applyQuaternion(cam.quaternion);
      const head = this.tmpHead.copy(cam.position).normalize().addScaledVector(this.tmpUp, 0.55).addScaledVector(this.tmpRight, -0.45).normalize();
      // Rotate the real Sun toward the headlight along the great circle between them.
      this.tmpQ.setFromUnitVectors(this.sunDir, head);
      this.tmpQ0.identity().slerp(this.tmpQ, this.atlasMix);
      this.globeLight.copy(this.sunDir).applyQuaternion(this.tmpQ0).normalize();
    }
    this.earth.material.uniforms.atlasLight.value = this.atlasMix;
  }

  private spaceFeedsStarted = false;
  private startSpaceFeeds() {
    if (this.spaceFeedsStarted) return;
    this.spaceFeedsStarted = true;
    for (const f of Object.values(feeds)) if (f.name !== 'aircraft' && !GEO_FEEDS.includes(f.name as FeedName)) f.start();
  }

  private announceQuakes(list: Quake[]) {
    const first = this.seenQuakes.size === 0;
    const fresh = list.filter((q) => !this.seenQuakes.has(q.id));
    for (const q of list) this.seenQuakes.add(q.id);
    if (first || !clock.live) return;
    for (const q of fresh.sort((a, b) => a.time - b.time)) {
      if (Date.now() - q.time > 3 * 3600_000) continue;
      sound.quake(q.mag);
      if (q.mag >= 4.5) this.toast(tr().quakeToastTitle(fmtFixed(q.mag, 1)), q.place ?? '', () => this.selectQuake(q));
    }
  }

  private setTicker(items: { title: string; site: string; published: string; url: string }[]) {
    let i = 0;
    const show = () => {
      const a = items[i % items.length];
      if (!a) return;
      this.currentNewsItem = a;
      this.ticker.replaceChildren(h('b', {}, a.site), ` · ${a.title}`);
      this.ticker.title = `${a.title} — ${ago(Date.parse(a.published))}`;
      (this.ticker as HTMLAnchorElement).href = a.url;
      i++;
    };
    show();
    clearInterval((this as any)._tick);
    (this as any)._tick = setInterval(show, 12_000);
  }

  // ------------------------------------------------------------------ UI ----
  private buildUI() {
    const input = h('input', {
      type: 'search',
      autocomplete: 'off',
      spellcheck: 'false',
    }) as HTMLInputElement;
    const results = h('div.results.glass', { role: 'listbox' });
    let active = 0;
    let items: SearchItem[] = [];
    const renderResults = () => {
      results.replaceChildren(
        ...(items.length
          ? items.map((it, i) =>
              h(
                `button${i === active ? '.active' : ''}`,
                {
                  role: 'option',
                  onclick: () => {
                    it.go();
                    input.value = '';
                    results.classList.remove('open');
                    input.blur();
                  },
                },
                h('span', {}, it.label),
                // A result that lives in the other workspace says so, so picking it never switches mode by surprise.
                h('span.k', {}, it.opens && it.opens !== this.mode ? `${it.kind} → ${trst().modes[it.opens]}` : it.kind),
              ),
            )
          : [h('div.empty', {}, input.value ? tr().searchEmpty : '')]),
      );
      results.classList.toggle('open', input.value.length > 0);
    };
    let geoTimer = 0;
    input.addEventListener('input', () => {
      items = this.search(input.value);
      active = 0;
      renderResults();
      clearTimeout(geoTimer);
      const q = input.value.trim();
      if (q.length < 2) return;
      geoTimer = window.setTimeout(async () => {
        const places = await this.searchPlaces(q);
        if (input.value.trim() !== q) return;
        const sync = this.search(q);
        // One row per real place: a geocoder hit within 30 km of an atlas city / country result is the same place.
        const near = (a: SearchItem, b: SearchItem) => a.lat != null && b.lat != null && haversineKm(a.lat, a.lon!, b.lat, b.lon!) < 30;
        const fresh = places.filter((p) => !sync.some((x) => near(x, p)));
        items = sync.length ? [...sync.slice(0, 6), ...fresh, ...sync.slice(6)] : fresh;
        renderResults();
      }, 220);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') active = Math.min(active + 1, items.length - 1);
      else if (e.key === 'ArrowUp') active = Math.max(active - 1, 0);
      else if (e.key === 'Enter' && items[active]) {
        items[active].go();
        input.value = '';
        input.blur();
      } else if (e.key === 'Escape') input.blur();
      else return;
      e.preventDefault();
      renderResults();
    });
    // Phones: the search field is a sheet opened from the top-bar button; it closes when focus leaves it.
    input.addEventListener('blur', () =>
      setTimeout(() => {
        results.classList.remove('open');
        document.body.classList.remove('show-search');
      }, 150),
    );
    const search = h('div.search', {}, svgIcon(ICONS.search), input, h('kbd', {}, '/'), results);

    this.soundBtn = h('button.iconbtn', { 'aria-pressed': 'false' }, svgIcon(ICONS.mute, 16)) as HTMLButtonElement;
    const toggleSound = async () => {
      const on = await sound.toggle();
      this.soundBtn.setAttribute('aria-pressed', String(on));
      this.soundBtn.replaceChildren(svgIcon(on ? ICONS.sound : ICONS.mute, 16));
      this.broadcast?.syncSoundButton();
      return on;
    };
    this.soundBtn.onclick = () => void toggleSound();
    this.tourBtn = h('button.iconbtn.tour-btn', { 'aria-pressed': 'false' }, svgIcon(ICONS.tour, 16)) as HTMLButtonElement;
    this.lightBtn = h('button.iconbtn.light-btn', { 'aria-pressed': String(this.atlasLightOn), onclick: () => this.setAtlasLight(!this.atlasLightOn) }, svgIcon(ICONS.sun, 16)) as HTMLButtonElement;
    this.tourBtn.onclick = () => (this.touring ? this.stopTour() : this.startTour());
    this.broadcastBtn = h('button.iconbtn.broadcast-btn', { 'aria-pressed': 'false' }, svgIcon(ICONS.broadcast, 16)) as HTMLButtonElement;
    this.broadcastBtn.onclick = () => this.toggleBroadcast();
    this.snapBtn = h('button.iconbtn.snap-btn', {}, svgIcon(ICONS.camera, 16)) as HTMLButtonElement;
    this.snapBtn.onclick = () => void this.ensureSnapshot().then((sn) => sn.toggleMenu(this.snapBtn));
    const srcBtn = h('button.iconbtn.src-btn', {}, svgIcon(ICONS.sources, 16)) as HTMLButtonElement;
    this.srcBtn = srcBtn;
    srcBtn.onclick = () => this.setSourcesOpen(!this.sources.classList.contains('open'));
    const hideBtn = h('button.iconbtn.hide-btn', {}, svgIcon(ICONS.hide, 16)) as HTMLButtonElement;
    const layersBtn = h('button.iconbtn.mobile-only', {}, svgIcon(ICONS.layers, 16)) as HTMLButtonElement;
    layersBtn.onclick = () => {
      document.body.classList.remove('show-search');
      const opened = document.body.classList.toggle('show-rail');
      if (opened) moveFocus(this.rail.querySelector<HTMLElement>('button.layer'));
    };
    const searchBtn = h('button.iconbtn.mobile-only', {}, svgIcon(ICONS.search, 16)) as HTMLButtonElement;
    searchBtn.onclick = () => {
      document.body.classList.remove('show-rail');
      document.body.classList.add('show-search');
      input.focus();
    };
    hideBtn.onclick = () => this.toggleChrome();

    this.toggleSound = toggleSound;

    const langBtns: [Lang, HTMLButtonElement][] = (['az', 'en'] as const).map((code) => {
      const b = h('button', {
        type: 'button',
        'aria-pressed': String(getLang() === code),
        onclick: () => {
          setLang(code);
          sound.tick();
        },
      }, code.toUpperCase()) as HTMLButtonElement;
      return [code, b];
    });
    const langSwitch = h('div.lang-switch', { role: 'group' }, ...langBtns.map(([, b]) => b));

    const modeSpecs: { id: AppMode; icon: string }[] = [
      { id: 'space', icon: ICONS.orbit },
      { id: 'geo', icon: ICONS.globe },
      { id: 'solar', icon: ICONS.solar },
      { id: 'studio', icon: ICONS.studio },
    ];
    this.modeSwitchEl = h('nav.mode-switch.glass', { role: 'group' });
    for (const m of modeSpecs) {
      const btn = h(
        'button.mode-btn',
        {
          type: 'button',
          'data-mode-btn': m.id,
          'aria-pressed': String(this.mode === m.id),
          onclick: () => {
            this.setMode(m.id);
            sound.tick();
          },
        },
        svgIcon(m.icon, 14),
        h('span.mode-lbl'),
      ) as HTMLButtonElement;
      this.modeBtns.set(m.id, btn);
      this.modeSwitchEl.append(btn);
    }

    const brandSub = h('p');
    const applyLocale = () => {
      const s = tr();
      const sst = trst();
      brandSub.textContent = s.brandSubtitle;
      this.modeSwitchEl.setAttribute('aria-label', sst.modeSwitcherAria);
      for (const [id, b] of this.modeBtns) {
        b.setAttribute('aria-pressed', String(this.mode === id));
        b.title = sst.modeHints[id];
        const lbl = b.querySelector('.mode-lbl');
        if (lbl) lbl.textContent = sst.modes[id];
      }
      input.placeholder = s.searchPlaceholder;
      input.setAttribute('aria-label', s.searchAria);
      this.soundBtn.setAttribute('aria-label', s.btnSoundAria);
      this.soundBtn.title = s.btnSoundTitle;
      this.tourBtn.setAttribute('aria-label', s.btnTourAria);
      this.tourBtn.title = s.btnTourTitle;
      this.syncLightBtn();
      const sb = trb();
      this.broadcastBtn.setAttribute('aria-label', sb.btnBroadcastAria);
      this.broadcastBtn.title = sb.btnBroadcastTitle;
      this.snapBtn.setAttribute('aria-label', sb.btnSnapAria);
      this.snapBtn.title = sb.btnSnapTitle;
      srcBtn.setAttribute('aria-label', s.btnSourcesAria);
      srcBtn.title = s.btnSourcesTitle;
      hideBtn.setAttribute('aria-label', s.btnHideAria);
      hideBtn.title = s.btnHideTitle;
      layersBtn.setAttribute('aria-label', s.btnLayersAria);
      layersBtn.title = s.btnLayersTitle;
      searchBtn.setAttribute('aria-label', s.searchAria);
      searchBtn.title = s.searchAria;
      langSwitch.setAttribute('aria-label', s.langSwitchAria);
      for (const [code, b] of langBtns) b.setAttribute('aria-pressed', String(getLang() === code));
      this.rail.setAttribute('aria-label', s.layersAria);
      this.sources.setAttribute('aria-label', s.sourcesAria);
      if (this.currentNewsItem) this.ticker.title = `${this.currentNewsItem.title} — ${ago(Date.parse(this.currentNewsItem.published))}`;
      if (input.value) {
        items = this.search(input.value);
        renderResults();
      }
      for (const el of this.labelPool.values()) el.remove();
      this.labelPool.clear();
      this.refreshRail();
      this.refreshSources();
    };

    const toolCluster = h(
      'div.tool-cluster',
      {},
      searchBtn,
      layersBtn,
      this.lightBtn,
      this.tourBtn,
      this.broadcastBtn,
      this.snapBtn,
      this.soundBtn,
      srcBtn,
      hideBtn,
    );
    const topTools = h('div.top-tools', {}, toolCluster, langSwitch);

    const top = h(
      'header.topbar',
      {},
      h('div.mark', {}, h('h1', {}, 'Orbital ', h('b', {}, 'Atlas')), brandSub, this.author.badge),
      this.modeSwitchEl,
      h('div.spacer'),
      search,
      topTools,
      h('div.clock', {}, h('div.t.num', {}, this.clockT, h('small', {}, 'UTC')), h('div.d', {}, this.clockD, this.liveDot)),
    );

    this.panel = new Panel({
      flyToLatLon: (lat, lon, dist) => this.flyToLatLon(lat, lon, dist),
      follow: (p) => this.toggleFollow(p),
      isFollowing: (p) => this.following?.id === p.id,
      clearSelection: () => this.select(null),
      selectLaunchPad: (key) => {
        const pad = this.launches.pads.find((p) => p.key === key);
        if (pad) this.select(this.padPick(pad));
      },
      satWorld: (i) => this.sats.worldOf(i),
      satSpeed: (i) => this.sats.velocityOf(i),
      quakeById: (id) => this.quakes.quakes.find((q) => q.id === id),
      selectQuake: (q) => this.selectQuake(q),
      selectSatelliteById: (id) => {
        const i = this.sats.indexOf(id);
        if (i >= 0) this.select(this.satPick(i));
        return i >= 0;
      },
      aurora: () => ({ north: this.aurora.maxNorth, south: this.aurora.maxSouth, observed: this.aurora.data?.observed ?? null }),
      sunDir: () => this.sunDir,
      jwstPos: () => this.spacecraft.jwstPos,
      jwstSource: () => (this.jwstModelWhy ? trd().jwstSourceModel(this.jwstModelWhy) : trd().jwstSourceReal),
      deepDossier: (p, live) => this.deepDossier(p, live),
      flybySection: (_live, rerender) => weekSection(this.cis, this.deepHooks, this.deepState, rerender),
      selectFlyby: (des) => {
        const e = this.cis.flyby(des);
        if (e) this.select(this.cis.flybyPick(e));
        return !!e;
      },
      hasFlyby: (des) => !!this.cis.flyby(des)?.track,
      placeDossier: (live) =>
        placeDossier(
          this.watch,
          {
            lookUp: () => this.enterSky(),
            watch: (p) => this.watchPass(p),
            focus: (p) => this.watch.setFocus(this.watch.focus === p ? null : p),
            inSky: () => this.skyMode && !this.leavingSky,
            exitSky: () => this.exitSky(),
            now: () => clock.now(),
          },
          live,
        ),
      skySection: (live) => this.skySection(live),
      atlasTab: (rerender) => {
        if (this.physio.status === 'idle') void this.physio.ensure().catch(() => {});
        return atlasTab(this.physioUi, rerender);
      },
      physioDossier: (p) =>
        p.kind === 'interior'
          ? interiorDossier((p.data as LayerId | null) ?? null, {
              selectLayer: (id) => this.select(this.physio.interiorPick(id), false),
              close: () => this.toggleInterior(false),
            })
          : physioDossier(p.data as PhysioItem, this.physioUi),
      worldTab: () => worldTab(this.humanUi),
      humanDossier: (p, live) => this.humanDossier(p, live),
      climateDossier: () =>
        climateDossier(this.climate, {
          probePoint: (lat, lon, label) => void this.probeClimatePoint(lat, lon, label, false),
          flyTo: (lat, lon, dist) => this.rig.flyTo({ kind: 'globe', lat, lon, dist: dist ?? 2.1 }, 2.2),
          showKoppen: (classId) => {
            void this.toggleClimateLayer('koppen', true).then(() => {
              if (classId !== undefined) this.climate.setKoppenFilter(null, classId);
            });
          },
          showBiomes: (biomeId) => {
            void this.toggleClimateLayer('biomes', true).then(() => {
              if (biomeId !== undefined) this.climate.setBiomeFilter(biomeId);
            });
          },
        }),
    });

    this.timeline.onPickQuake = (q) => this.selectQuake(q);
    this.timeline.onScrub = () => this.stopTour();

    this.timeline.slot.replaceWith(this.ticker);
    const offline = h('div.offline-banner.glass', { role: 'alert', hidden: true });
    const syncOffline = (up: boolean) => {
      offline.hidden = up;
      offline.textContent = tr().serverOffline;
    };
    server.on(syncOffline);
    syncOffline(server.reachable);
    this.deepBtn.onclick = () => {
      sound.tick();
      if (this.R.camera.position.length() > 40) this.flyHome();
      else this.flyNearSpace();
    };
    this.geoDock = new GeoDock({
      timezones: this.timezones,
      seasons: this.seasons,
      measure: this.measure,
      flyToLatLon: (lat, lon, dist, dur) => this.rig.flyTo({ kind: 'globe', lat, lon, dist: dist ?? 1.8 }, dur ?? 1.8),
      onToolClose: (tab) => {
        this.toggleGeoTool(tab, false);
        sound.tick();
      },
      onRailSync: () => this.refreshRail(),
      onTickSound: () => sound.tick(),
    });
    this.climateDock = new ClimateDock({
      atlas: this.climate,
      onCloseTab: (tab) => {
        void this.toggleClimateLayer(tab, false);
        sound.tick();
      },
      onRailSync: () => this.refreshRail(),
      onTickSound: () => sound.tick(),
    });
    this.deepHud.append(this.deepBtn, this.scaleBar);
    this.ui.append(
      top,
      this.rail,
      this.panel.el,
      this.timeline.el,
      this.toasts,
      this.sources,
      offline,
      this.skyHud,
      this.skyNext,
      this.deepHud,
      this.geoDock.el,
      this.climateDock.el,
    );
    this.setMode(this.mode, true);
    this.watchUiBlockers([top, this.author.badge, search, this.rail, this.panel.el, this.timeline.el, this.geoDock.el, this.climateDock.el, this.deepHud, this.skyHud]);
    this.skyNext.onclick = () => {
      const p = this.watch.upcoming()[0];
      if (p) this.watchPass(p);
    };
    document.body.append(this.labelsEl, this.physio.labelsEl, this.tooltip);
    applyLocale();
    onLangChange(applyLocale);
    setInterval(() => {
      this.panel.tick();
      this.watch.tick();
      this.updateSkyHud();
      this.broadcast?.tick();
      this.geoDock.tick();
    }, 1000);
    onLangChange(() => {
      this.updateSkyHud();
      if (this.watch.place && this.watch.place.source !== 'search') this.watch.nameIt(this.watch.place);
      if (new URLSearchParams(location.search).has('lang')) this.syncUrl('replace');
    });
  }

  private railState = {
    satsOpen: false,
  };

  /**
   * Switch top workspace mode: Space | Geography | Lessons & Quiz (Studio).
   * Leaving Space hides its traffic (satellites, aurora, launches, aircraft, constellations, near space); leaving for
   * Space switches every geography layer off, closes the cutaway / probe / docks / geography dossiers and keeps
   * aside which layers were on, so each workspace comes back exactly as it was left and nothing from one is drawn,
   * labelled or picked in the other.
   */
  setMode(next: AppMode, silent = false): void {
    if (next === 'solar' || this.mode === 'solar') {
      if (next === this.mode) return;
      if (next === 'solar') return this.enterSolar(silent);
      // Leaving the Solar System: back to the Earth workspace it was entered from, then on to `next` if different.
      this.leaveSolar();
      const back = this.beforeSolar;
      this.mode = back;
      document.body.dataset.mode = back;
      if (next !== back) return this.setMode(next, silent);
      // Studio's chunk may have landed while the Solar System was up (its open was skipped then): open it now.
      if (back === 'studio') void this.ensureStudio().then((st) => this.mode === 'studio' && st.setOpen(true), () => {});
      for (const [id, b] of this.modeBtns) b.setAttribute('aria-pressed', String(id === next));
      if (!silent) {
        this.clearPendingDeepLinks();
        this.navSeq++;
        this.syncUrl('push');
      }
      this.refreshRail();
      return;
    }
    const prev = this.mode;
    this.mode = next;
    document.body.dataset.mode = next;
    for (const [id, b] of this.modeBtns) b.setAttribute('aria-pressed', String(id === next));

    let studioGeo: GeoLayerState | null = null;
    if (prev === 'studio' && next !== 'studio' && this.studio) {
      // Close Studio first so its synchronous layer snapshot restores before the Space / Geography state below.
      // Its geography part only matters when Studio was entered from Geography (nothing stashed yet).
      studioGeo = this.studio.setOpen(false, next !== 'space');
    }

    if (prev === 'space' && next !== 'space') {
      // Sky view, Mission Broadcast and the guided tour are Space features.
      if (this.broadcast?.active) this.broadcast.stop();
      if (this.skyMode) this.exitSky(false, false);
      this.stopTour();
      this.savedSpaceLayers = {
        sats: this.sats.visible,
        aurora: this.aurora.visible,
        launches: this.launches.visible,
        aircraft: this.aircraft.visible,
        constellations: this.constellationsOn,
        cis: this.cis.visible,
      };
      this.sats.setVisible(false);
      this.aurora.setVisible(false);
      this.launches.setVisible(false);
      this.aircraft.setVisible(false);
      this.cis.setVisible(false);
      this.constellationsOn = false;
      this.sky.constellations.visible = false;
      if (this.selection && SPACE_ONLY.has(this.selection.kind)) this.select(null, false);
    } else if (next === 'space' && prev !== 'space') {
      // Studio entered from Space: the stash is still the one taken when Geography was last left.
      if (!this.savedGeoLayers) this.savedGeoLayers = studioGeo ?? this.geoLayerState();
      this.clearGeography();
      const sv = this.savedSpaceLayers;
      this.savedSpaceLayers = null;
      if (sv) {
        this.sats.setVisible(sv.sats);
        this.aurora.setVisible(sv.aurora);
        this.launches.setVisible(sv.launches);
        this.aircraft.setVisible(sv.aircraft);
        this.cis.setVisible(sv.cis);
        this.constellationsOn = sv.constellations;
        this.sky.constellations.visible = sv.constellations || this.skyMode;
      }
    }
    // Geography itself opens: put back what was on when it was last left (Studio keeps its own lesson layers).
    if (next === 'geo' && this.savedGeoLayers) {
      const geo = this.savedGeoLayers;
      this.savedGeoLayers = null;
      this.applyGeoLayers(geo);
    }

    if (this.panel) {
      if (next === 'space') this.panel.setAllowedTabs(['now', 'sun', 'launches', 'news']);
      else this.panel.setAllowedTabs(['world', 'atlas']);
    }

    // (buildUI's silent space→space call at boot must not start them: a Geography deep link would then load them all)
    if (next === 'space' && (prev !== 'space' || !silent)) this.startSpaceFeeds();
    if (next === 'studio')
      this.ensureStudio().then(
        (st) => this.mode === 'studio' && st.setOpen(true),
        () => this.mode === 'studio' && this.setMode(prev === 'studio' ? 'space' : prev), // chunkFailed already said why
      );
    if (!silent) document.body.classList.remove('show-rail');
    if (!silent && prev !== next) {
      this.clearPendingDeepLinks();
      this.navSeq++;
      this.syncUrl('push');
    }
    this.refreshRail();
  }

  /**
   * Open the Solar System: Earth's Space-only activities stop (Broadcast, tour, sky view, lesson autoplay), the
   * Earth render loop parks once the solar scene is up, and the solar chunk + maps load now, never before.
   */
  private enterSolar(silent: boolean) {
    const prev = this.mode as Exclude<AppMode, 'solar'>;
    this.beforeSolar = prev;
    if (this.solarHosted || this.solarHostedP || this.studio?.usesSolarStage) {
      this.studio?.stopLesson(false, true);
      this.studio?.stopQuiz(false, true);
      this.releaseSolarStage();
    }
    this.broadcastWanted = false;
    if (this.broadcast?.active) this.broadcast.stop();
    this.stopTour();
    if (this.skyMode) this.exitSky(false, false);
    this.studio?.stopAutoPlay();
    this.tooltip.classList.remove('on');
    this.mode = 'solar';
    document.body.dataset.mode = 'solar';
    for (const [id, b] of this.modeBtns) b.setAttribute('aria-pressed', String(id === 'solar'));
    document.body.classList.remove('show-rail');
    const seq = ++this.solarSeq;
    this.solarOpenP = this.openSolar(seq);
    if (!silent) {
      this.clearPendingDeepLinks();
      this.navSeq++;
      this.syncUrl('push');
    }
  }

  private solarHosted = false;
  private solarHostedP: Promise<SolarMode | null> | null = null;

  /** Lazily mount a hosted SolarMode stage behind Studio for Solar lessons & 3D Solar quizzes. */
  private async ensureSolarStage(): Promise<SolarMode | null> {
    if (this.solar && this.solarHosted) return this.solar;
    if (this.solarHostedP) return this.solarHostedP;
    if (this.solar) this.leaveSolar();
    const seq = ++this.solarSeq;
    let p: Promise<SolarMode | null> | null = null;
    p = (async (): Promise<SolarMode | null> => {
      let mod: typeof import('./solar/mode') | null = null;
      try {
        mod = await (this.solarModP ??= import('./solar/mode'));
        if (seq !== this.solarSeq || this.mode !== 'studio') return null;
        this.solar = new mod.SolarMode({
          ui: this.ui,
          startMs: clock.now(),
          lite,
          reducedMotion: prefersReducedMotion(),
          hosted: true,
          onUrlChange: () => {},
          toast: (title, body) => this.toast(title, body),
        });
        this.solarHosted = true;
        document.body.classList.add('solar-ready');
        document.body.classList.remove('hide-ui');
        return this.solar;
      } catch (e) {
        console.error('[solar] could not open Studio Solar stage', e);
        if (!mod) {
          this.solarModP = null;
          this.toast(trst().modes.solar, tr().fatalStart((e as Error).message));
        } else this.toast(trst().modes.solar, (e as Error).message);
        return null;
      } finally {
        if (this.solarHostedP === p) this.solarHostedP = null;
      }
    })();
    this.solarHostedP = p;
    return p;
  }

  /** Dispose the Studio-hosted SolarMode stage and wake the Earth renderer cleanly. */
  private releaseSolarStage() {
    if (!this.solarHosted && !this.solarHostedP) return;
    this.solarHosted = false;
    this.solarHostedP = null;
    document.body.classList.remove('studio-solar');
    this.leaveSolar();
  }

  private async openSolar(seq: number): Promise<SolarMode | null> {
    let mod: typeof import('./solar/mode') | null = null;
    try {
      mod = await (this.solarModP ??= import('./solar/mode'));
      if (seq !== this.solarSeq || this.mode !== 'solar') return null;
      this.solar = new mod.SolarMode({
        ui: this.ui,
        startMs: clock.now(),
        lite,
        reducedMotion: prefersReducedMotion(),
        onUrlChange: (m) => this.syncUrl(m),
        toast: (title, body) => this.toast(title, body),
      });
      document.body.classList.add('solar-ready');
      document.body.classList.remove('hide-ui'); // a ?mode=solar deep link doesn't wait for the Earth intro
      return this.solar;
    } catch (e) {
      console.error('[solar] could not open the Solar System', e);
      if (!mod) {
        this.solarModP = null; // chunk download failed: fetch it again next time
        this.toast(trst().modes.solar, tr().fatalStart((e as Error).message));
      } else this.toast(trst().modes.solar, (e as Error).message); // already localized by the solar module
      if (seq === this.solarSeq && this.mode === 'solar') {
        this.setMode(this.beforeSolar, true);
        this.syncUrl('replace');
      }
      return null;
    }
  }

  /** Tear the solar scene down (GPU context included) and wake the Earth loop. */
  private leaveSolar() {
    this.solarSeq++;
    this.solarOpenP = null;
    document.body.classList.remove('solar-ready');
    if (this.solar) {
      this.lastSolarTeardown = this.solar.dispose();
      this.solar = null;
    }
    if (this.loopParked && !document.hidden) {
      this.loopParked = false;
      this.timer.reset();
      requestAnimationFrame(this.loop);
    }
  }
  /** What the last solar teardown released (read by the QA suite). */
  lastSolarTeardown: ReturnType<SolarMode['dispose']> | null = null;

  private clearPendingDeepLinks() {
    this.pendingQuake = null;
    this.pendingEvent = null;
    this.pendingPad = null;
    this.pendingNeo = null;
  }

  // ------------------------------------------------ shareable URL & history ----
  private setSourcesOpen(open: boolean) {
    const wasOpen = this.sources.classList.contains('open');
    this.sources.classList.toggle('open', open);
    if (open && !wasOpen) {
      moveFocus(this.sources.querySelector<HTMLElement>('button.iconbtn') ?? this.sources);
    } else if (!open && wasOpen) {
      moveFocus(this.srcBtn);
    }
  }

  private findCityByToken(tok: string): City | null {
    const numId = Number(tok);
    if (Number.isInteger(numId)) {
      const byId = this.human.cityList.find((c) => c.id === numId);
      if (byId) return byId;
    }
    const low = tok.toLowerCase();
    return this.human.cityList.find((c) => c.name.en.toLowerCase() === low || (c.name.az ?? '').toLowerCase() === low) ?? null;
  }

  private async selectPhysioByToken(tok: string, fly = true, alive?: () => boolean, opts?: { historyMode?: 'push' | 'replace' | 'none'; focus?: boolean }) {
    const [kind, id] = tok.split(':');
    if (!kind || !id) return;
    await this.physio.ensure().catch(() => {});
    if (alive && !alive()) return;
    const d = this.physio.data;
    if (!d) return;
    let it: PhysioItem | null = null;
    if (kind === 'river') {
      const r = d.rivers.find((x) => x.id === id);
      if (r) it = { kind: 'river', item: r };
    } else if (kind === 'lake') {
      const l = d.lakes.find((x) => x.id === id);
      if (l) it = { kind: 'lake', item: l };
    } else if (kind === 'landform') {
      const f = d.features.find((x) => x.id === id);
      if (f) it = { kind: 'landform', item: f };
    } else if (kind === 'current') {
      const c = d.currents.find((x) => x.id === id);
      if (c) it = { kind: 'current', item: c };
    }
    if (it) {
      if (it.kind === 'river' || it.kind === 'lake') await this.setPhysioLayers({ hydro: true }, false);
      else if (it.kind === 'current') await this.setPhysioLayers({ currents: true }, false);
      else await this.setPhysioLayers({ landforms: true }, false);
      if (alive && !alive()) return;
      this.select(this.physio.pickOf(it), fly, opts);
    }
  }

  /** Sync active workspace mode, selection, and lesson/step state into the browser URL. */
  syncUrl(historyMode: 'push' | 'replace' = 'replace') {
    if (this.urlSyncSuspended) return;
    const cur = new URLSearchParams(location.search);
    const p = new URLSearchParams();
    for (const k of ['nointro', 'lite', 'full', 'quality', 'relief', 't']) {
      if (cur.has(k)) p.set(k, cur.get(k) ?? '');
    }
    if (cur.has('lang')) p.set('lang', getLang());

    if (this.mode === 'solar') {
      if (this.solar) this.solar.writeParams(p);
      else {
        // chunk still loading: keep the requested body / scale / lab params
        p.set('mode', 'solar');
        for (const k of ['body', 'scale', 'cut', 'cmp', 'cmpcut', 'tm']) if (cur.has(k)) p.set(k, cur.get(k)!);
      }
    } else if (this.mode === 'studio') {
      p.set('mode', 'studio');
      if (this.studio?.activeLesson) {
        p.set('lesson', this.studio.activeLesson.id);
        p.set('step', String(this.studio.lessonStep + 1));
      } else if (this.studio?.quizActive) {
        p.set('quiz', this.studio.quizCategory);
        if (this.studio.quizRoundSize !== 10) p.set('len', String(this.studio.quizRoundSize));
        if (this.studio.quizSeed) p.set('seed', this.studio.quizSeed);
      }
    } else if (this.mode === 'geo') {
      p.set('mode', 'geo');
      const sel = this.selection;
      if (this.physio.interior.active && !this.physio.interior.closing) {
        p.set('physio', 'interior');
      } else if (sel?.kind === 'country') {
        p.set('country', (sel.data as Country).a3);
      } else if (sel?.kind === 'city') {
        p.set('city', String((sel.data as City).id));
      } else if (sel?.kind === 'compare') {
        const tok = (it: CompareItem | null) => (!it ? '' : it.kind === 'country' ? it.c.a3 : `city:${it.c.id}`);
        const vals = [tok(this.human.compare.a), tok(this.human.compare.b)].filter(Boolean);
        p.set('compare', vals.join(','));
      } else if (sel?.kind === 'cable') {
        p.set('cable', (sel.data as Cable).id);
      } else if (sel?.kind === 'trade') {
        const td = sel.data as { kind: 'corridor' | 'choke'; item: { id: string } };
        p.set(td.kind, td.item.id);
      } else if (sel?.kind === 'physio') {
        const it = sel.data as PhysioItem;
        p.set('physio_item', `${it.kind}:${it.item.id}`);
      } else if (sel?.kind === 'climate' && this.climate.probe) {
        p.set('probe', `${this.climate.probe.lat.toFixed(3)},${this.climate.probe.lon.toFixed(3)}`);
      }
    } else {
      const sel = this.selection;
      if (sel?.kind === 'satellite') {
        p.set('sat', sel.id);
        if (this.following?.id === sel.id) p.set('ride', '1');
      } else if (sel?.kind === 'quake') {
        p.set('quake', sel.id);
      } else if (sel?.kind === 'event') {
        p.set('event', sel.id);
      } else if (sel?.kind === 'launch') {
        p.set('pad', sel.id);
      } else if (sel?.kind === 'moon') {
        p.set('moon', '1');
      } else if (sel?.kind === 'jwst') {
        p.set('jwst', '1');
      } else if (sel?.kind === 'lpoint') {
        p.set(sel.id.toLowerCase(), '1');
      } else if (sel?.kind === 'probe') {
        p.set('craft', sel.id);
      } else if (sel?.kind === 'asteroid') {
        p.set('neo', (sel.data as FlybyEntry).f.des);
      } else if (sel?.kind === 'place' && this.watch.place) {
        p.set('obs', `${this.watch.place.lat.toFixed(3)},${this.watch.place.lon.toFixed(3)}`);
        if (this.skyMode && !this.leavingSky) p.set('sky', '1');
      }
    }

    const qs = p
      .toString()
      .replace(/\b(nointro|lite|full)=($|&)/g, '$1$2');
    const nextSearch = qs ? `?${qs}` : '';
    if (nextSearch === location.search) return;
    const nextUrl = `${location.pathname}${nextSearch}${location.hash}`;
    if (historyMode === 'push') history.pushState(null, '', nextUrl);
    else history.replaceState(null, '', nextUrl);
  }

  /** Restore workspace mode, lesson/step, or selected object when the user navigates Back / Forward. */
  private async applyUrlFromHistory() {
    const seq = ++this.navSeq;
    const alive = () => seq === this.navSeq;
    this.clearPendingDeepLinks();
    this.urlSyncSuspended = true;
    try {
      const params = new URLSearchParams(location.search);
      const targetMode = modeFromParams(params);
      if (this.mode !== targetMode) this.setMode(targetMode, true);

      if (targetMode === 'solar') {
        const sol = await this.solarOpenP;
        if (!alive() || !sol) return;
        sol.applyParams(params, true);
        return;
      }

      if (targetMode === 'studio') {
        const st = await this.ensureStudio();
        if (!alive()) return;
        st.setOpen(true);
        const lessonParam = params.get('lesson');
        const stepParam = params.get('step');
        const quizParam = params.get('quiz');
        if (lessonParam) {
          const parsedStep = stepParam ? Math.max(0, parseInt(stepParam, 10) - 1) : 0;
          const stepIdx = Number.isFinite(parsedStep) ? parsedStep : 0;
          if (st.activeLesson?.id === lessonParam) {
            const clampedStep = Math.min(Math.max(0, st.activeLesson.stops.length - 1), stepIdx);
            if (st.lessonStep !== clampedStep || st.lessonCompleted) await st.goToLessonStep(clampedStep, { fromUrl: true });
          } else {
            await st.startLesson(lessonParam, stepIdx, { fromUrl: true });
          }
        } else if (quizParam !== null) {
          const { cat, len, seed } = parseQuizParams(params, st.quizRoundSize);
          if (!st.quizActive || st.quizCategory !== cat || st.quizRoundSize !== len || (seed && st.quizSeed !== seed.toUpperCase())) {
            await st.startQuiz(cat, len, true, seed);
          }
        } else {
          if (st.activeLesson) st.stopLesson(true, true);
          if (st.quizActive) st.stopQuiz(true, true);
        }
        return;
      }

      if (targetMode === 'geo') {
        const wantInterior = params.get('physio')?.toLowerCase().includes('interior') ?? false;
        if (wantInterior) {
          if (!this.physio.interior.active || this.physio.interior.closing) this.toggleInterior(true);
          return;
        }
        if (this.physio.interior.active) this.toggleInterior(false);

        const countryParam = params.get('country');
        const cityParam = params.get('city');
        const compareParam = params.get('compare');
        const cableParam = params.get('cable');
        const chokeParam = params.get('choke');
        const corridorParam = params.get('corridor');
        const physioItemParam = params.get('physio_item');
        const probeParam = params.get('probe');

        if (countryParam) {
          await this.human.ensureCountries().catch(() => {});
          if (!alive()) return;
          const c = this.human.byA3.get(countryParam.toUpperCase());
          if (c) this.select(this.human.countryPick(c), true);
        } else if (cityParam) {
          await this.human.ensureCities().catch(() => {});
          if (!alive()) return;
          const c = this.findCityByToken(cityParam);
          if (c) await this.selectCity(c, alive);
        } else if (compareParam !== null) {
          await Promise.all([this.human.ensureCountries(), this.human.ensureCities()]).catch(() => {});
          if (!alive()) return;
          const items = compareParam ? compareParam.split(',').map((tok) => this.resolveCompareToken(tok.trim())) : [];
          this.human.setCompareMode(items.some((x) => x?.kind === 'city') ? 'city' : 'country');
          this.human.setCompare('a', items[0] ?? null);
          this.human.setCompare('b', items[1] ?? null);
          this.openCompare();
        } else if (cableParam) {
          await this.toggleHumanLayer('cables', true);
          if (!alive()) return;
          const c = this.human.cables.cables.find((x) => x.id === cableParam);
          if (c) this.select(this.human.cables.cablePick(c));
        } else if (chokeParam) {
          await this.selectTrade('choke', chokeParam, alive);
        } else if (corridorParam) {
          await this.selectTrade('corridor', corridorParam, alive);
        } else if (physioItemParam) {
          await this.selectPhysioByToken(physioItemParam, true, alive);
        } else if (probeParam) {
          const [pla, plo] = probeParam.split(',').map(Number);
          if (isFinite(pla) && isFinite(plo)) await this.probeClimatePoint(pla, plo, undefined, true, alive);
        } else {
          this.select(null, false);
        }
        return;
      }

      // Space mode
      const satParam = params.get('sat');
      const quakeParam = params.get('quake');
      const eventParam = params.get('event');
      const padParam = params.get('pad');
      const craftParam = params.get('craft');
      const neoParam = params.get('neo');
      const obsParam = params.get('obs');
      if (!obsParam && this.skyMode) this.exitSky(false, false);

      if (satParam) {
        const idx = this.sats.indexOf(Number(satParam));
        if (idx >= 0) {
          const p = this.satPick(idx);
          this.select(p, !params.has('ride'));
          if (params.has('ride') && this.following?.id !== p.id) this.toggleFollow(p);
        }
      } else if (quakeParam) {
        const q = this.quakes.quakes.find((x) => x.id === quakeParam);
        if (q) this.selectQuake(q);
      } else if (eventParam) {
        const ev = this.events.events.find((x) => x.id === eventParam);
        if (ev) this.selectEvent(ev);
      } else if (padParam) {
        const pad = this.launches.pads.find((p) => p.key === padParam);
        if (pad) this.select(this.padPick(pad));
      } else if (params.has('moon')) {
        this.select(this.moonPick());
      } else if (params.has('jwst')) {
        this.select(this.jwstPick());
      } else if (params.has('l1') || params.has('l2')) {
        this.select(this.cis.lPick(params.has('l1') ? 'L1' : 'L2'));
      } else if (craftParam) {
        const c = this.cis.craft(craftParam as CraftEntry['c']['id']);
        if (c) this.select(this.cis.craftPick(c));
      } else if (neoParam) {
        const e = this.cis.flyby(neoParam);
        if (e) this.select(this.cis.flybyPick(e));
      } else if (obsParam) {
        const [la, lo] = obsParam.split(',').map(Number);
        if (isFinite(la) && isFinite(lo)) {
          this.setPlace({ name: null, sub: null, lat: la, lon: lo, elevM: 0, timezone: null, source: 'click' }, !params.has('sky'));
          if (params.has('sky') && !this.skyMode) this.enterSky();
          else if (!params.has('sky') && this.skyMode) this.exitSky(false, false);
        }
      } else {
        this.select(null, false);
      }
    } finally {
      if (alive()) this.urlSyncSuspended = false;
    }
  }

  /** What the user has asked for (a layer still loading counts as on), not just what is drawn right now. */
  private geoLayerState(): GeoLayerState {
    const hw = this.human.want;
    const cw = this.climate.want;
    const pw = this.physioWant;
    return {
      graticule: this.graticule.visible,
      timezones: this.timezones.visible,
      seasons: this.seasons.visible,
      measure: this.measure.visible,
      hydro: pw.hydro || this.physio.hydro.visible,
      landforms: pw.landforms || this.physio.landforms.visible,
      currents: pw.currents || this.physio.currents.visible,
      koppen: cw.koppen || this.climate.koppen.visible,
      biomes: cw.biomes || this.climate.biomes.visible,
      winds: this.climate.winds.visible,
      political: hw.political || this.human.political.visible,
      cities: hw.cities || this.human.cities.visible,
      trade: hw.trade || this.human.trade.visible,
      cables: hw.cables || this.human.cables.visible,
    };
  }

  /** A geography layer whose data arrived after the app left for Space: remember it as on for Geography. */
  private stashLateGeo(k: keyof GeoLayerState) {
    this.savedGeoLayers ??= { ...this.geoLayerState(), [k]: false };
    this.savedGeoLayers[k] = true;
  }

  private applyGeoLayers(g: GeoLayerState) {
    this.graticule.setVisible(g.graticule);
    if (g.timezones) this.toggleGeoTool('timezones', true, false);
    if (g.seasons) this.toggleGeoTool('seasons', true, false);
    if (g.measure) this.toggleGeoTool('measure', true, false);
    if (g.hydro || g.landforms || g.currents) void this.setPhysioLayers({ hydro: g.hydro, landforms: g.landforms, currents: g.currents }, false);
    if (g.koppen) void this.toggleClimateLayer('koppen', true, false);
    if (g.biomes) void this.toggleClimateLayer('biomes', true, false);
    if (g.winds) void this.toggleClimateLayer('winds', true, false);
    for (const k of ['political', 'cities', 'trade', 'cables'] as const) if (g[k]) void this.toggleHumanLayer(k, true);
  }

  /** Space mode: every geography layer, label, highlight, dock, probe and dossier off (state kept in savedGeoLayers). */
  private clearGeography() {
    if (this.physio.interior.active) this.toggleInterior(false);
    if (this.selection && GEO_ONLY.has(this.selection.kind)) this.select(null, false);
    this.climate.clearProbe();
    this.climate.probeMode = false;
    this.human.compare = { mode: this.human.compare.mode, a: null, b: null };
    this.human.setCompareOpen(false);
    this.human.selectCountry(null);
    this.physio.select(null);
    this.studioOverlay.clearAll();
    this.graticule.setVisible(false);
    for (const t of ['timezones', 'seasons', 'measure'] as const) this.toggleGeoTool(t, false, false);
    void this.setPhysioLayers({ hydro: false, landforms: false, currents: false }, false);
    for (const t of ['koppen', 'biomes', 'winds'] as const) void this.toggleClimateLayer(t, false, false);
    for (const k of ['political', 'cities', 'trade', 'cables'] as const) void this.toggleHumanLayer(k, false);
  }

  refreshRail() {
    if (!this.panel) return;
    const s = tr();
    const isSpace = this.mode === 'space';
    const rows: HTMLElement[] = [];
    const layerRow = (opts: {
      label: string;
      color: string;
      on: boolean;
      meta: string;
      err?: string | null;
      toggle: () => void;
      key?: string;
      expand?: () => void;
    }) => {
      const wideMeta = !opts.err && opts.meta.length > 13;
      const b = h(
        `button.layer${wideMeta ? '.wide-meta' : ''}`,
        { 'aria-pressed': String(opts.on), style: `--c:${opts.color}`, title: opts.err ?? (opts.key ? s.toggleLayerKey(opts.key) : '') },
        h('span.sw'),
        h('span.name', {}, opts.label),
        h(`span.meta${wideMeta ? '' : '.num'}${opts.err ? '.err' : ''}`, {}, opts.err ? s.metaUnavailable : opts.meta),
      );
      b.onclick = (e) => {
        if (opts.expand && (e as MouseEvent).altKey) return opts.expand();
        opts.toggle();
        sound.tick();
        this.refreshRail();
      };
      return b;
    };
    const st = (n: keyof typeof feeds) => (feeds[n].data ? null : feeds[n].status.error);
    const qn = this.quakes.quakes.length;
    const en = this.events.events.length;

    const addTectonicsRows = (target: HTMLElement[], key?: string) => {
      target.push(
        layerRow({
          label: s.layerTectonics,
          color: '#ff7a4d',
          on: this.tectonics.visible,
          meta: this.tectonics.plateCount ? String(this.tectonics.plateCount) : 'PB2002',
          key,
          toggle: () => this.tectonics.setVisible(!this.tectonics.visible),
        }),
      );
      if (this.tectonics.visible) {
        const sub = h('div.sub.open');
        TECTONIC_TYPES.forEach((tt, i) => {
          const b = h(
            'button.layer',
            { 'aria-pressed': String(this.tectonics.typeVisible[i]), style: `--c:${tt.color}` },
            h('span.sw'),
            h('span.name', {}, s.tectonicTypes[tt.id] ?? tt.id),
            h('span.meta'),
          );
          b.onclick = () => {
            this.tectonics.setTypeVisible(i, !this.tectonics.typeVisible[i]);
            sound.tick();
            this.refreshRail();
          };
          sub.append(b);
        });
        target.push(sub);
      }
    };

    if (isSpace) {
      rows.push(h('h2', {}, s.layersHeading));
      const satCount = this.sats.metas.length;
      rows.push(
        layerRow({
          label: s.layerSatellites,
          color: '#a9d8ff',
          on: this.sats.visible,
          meta: satCount ? nf0.format(satCount) : '…',
          err: st('tle'),
          key: '1',
          toggle: () => this.sats.setVisible(!this.sats.visible),
        }),
      );
      if (satCount) {
        const sub = h(`div.sub${this.railState.satsOpen ? '.open' : ''}`);
        SAT_GROUPS.forEach((g, i) => {
          if (!this.sats.counts[i]) return;
          const b = h(
            'button.layer',
            { 'aria-pressed': String(this.sats.groupVisible[i]), style: `--c:${g.color}` },
            h('span.sw'),
            h('span.name', {}, satGroupLabel(g.id, g.label)),
            h('span.meta.num', {}, nf0.format(this.sats.counts[i])),
          );
          b.onclick = () => {
            this.sats.setGroupVisible(i, !this.sats.groupVisible[i]);
            this.refreshRail();
          };
          sub.append(b);
        });
        const more = h('button.sub-toggle', { 'aria-expanded': String(this.railState.satsOpen) }, this.railState.satsOpen ? s.hideGroups : s.showGroups);
        more.onclick = () => {
          this.railState.satsOpen = !this.railState.satsOpen;
          this.refreshRail();
        };
        rows.push(more, sub);
      }
      rows.push(
        layerRow({ label: s.layerQuakes, color: '#ff6a3d', on: this.quakes.visible, meta: qn ? nf0.format(qn) : '…', err: st('quakes'), key: '2', toggle: () => this.quakes.setVisible(!this.quakes.visible) }),
      );
      addTectonicsRows(rows, '3');
      rows.push(
        layerRow({ label: s.layerEvents, color: '#ff8a3d', on: this.events.visible, meta: en ? nf0.format(en) : '…', err: st('events'), key: '4', toggle: () => this.events.setVisible(!this.events.visible) }),
      );
      rows.push(
        layerRow({
          label: s.layerAurora,
          color: '#6ff0a8',
          on: this.aurora.visible,
          meta: this.aurora.data ? s.metaMaxPct(Math.max(this.aurora.maxNorth, this.aurora.maxSouth)) : '…',
          err: st('aurora'),
          key: '5',
          toggle: () => this.aurora.setVisible(!this.aurora.visible),
        }),
      );
      rows.push(
        layerRow({ label: s.layerLaunches, color: '#f2b45a', on: this.launches.visible, meta: this.launches.pads.length ? String(this.launches.pads.length) : '…', err: st('launches'), key: '6', toggle: () => this.launches.setVisible(!this.launches.visible) }),
      );
      rows.push(
        layerRow({
          label: s.layerAircraft,
          color: '#8ff0d8',
          on: this.aircraft.visible,
          meta: this.aircraft.rows.length ? nf0.format(this.aircraft.rows.length) : feeds.aircraft.status.loading ? s.metaLoading : s.metaOff,
          err: this.aircraft.visible ? st('aircraft') : null,
          key: '7',
          toggle: () => {
            const v = !this.aircraft.visible;
            this.aircraft.setVisible(v);
            if (v && !feeds.aircraft.data) feeds.aircraft.start();
          },
        }),
      );
      rows.push(
        layerRow({
          label: s.layerClouds,
          color: '#e6eef8',
          on: this.earth.cloudsOn,
          meta: s.metaLive,
          key: '8',
          toggle: () => {
            this.cloudsUserOff = this.earth.cloudsOn;
            this.earth.setCloudsVisible(!this.earth.cloudsOn);
          },
        }),
      );
      rows.push(
        layerRow({
          label: s.layerConstellations,
          color: '#7f9ccc',
          on: this.constellationsOn,
          meta: '88',
          key: '9',
          toggle: () => {
            this.constellationsOn = !this.constellationsOn;
            this.sky.constellations.visible = this.constellationsOn;
          },
        }),
      );
      rows.push(
        layerRow({
          label: trd().layer,
          color: '#ffb45a',
          on: this.cis.visible,
          meta: this.cis.flybys.length ? `${this.cis.flybys.length} NEO` : feeds.flybys.status.loading ? s.metaLoading : '…',
          err: st('flybys'),
          key: '0',
          toggle: () => this.cis.setVisible(!this.cis.visible),
        }),
      );
    } else {
      // Geography & Studio modes: surface every geography layer cleanly without space-traffic clutter
      const sg = trg();
      const geoGroup = h(
        'div.rail-group.first',
        { 'data-group': 'geography' },
        h('h2', {}, sg.sectionTitle),
        layerRow({
          label: sg.layerGrid,
          color: '#f5c15d',
          on: this.graticule.visible,
          meta: sg.metaGrid,
          toggle: () => this.graticule.setVisible(!this.graticule.visible),
        }),
        layerRow({
          label: sg.layerTimezones,
          color: '#7ec8ff',
          on: this.timezones.visible,
          meta: this.timezones.loading ? s.metaLoading : sg.metaTz,
          toggle: () => this.toggleGeoTool('timezones', !this.timezones.visible),
        }),
        layerRow({
          label: sg.layerSeasons,
          color: '#ffab5e',
          on: this.seasons.visible,
          meta: sg.metaSeasons,
          toggle: () => this.toggleGeoTool('seasons', !this.seasons.visible),
        }),
        layerRow({
          label: sg.layerMeasure,
          color: '#6ff0a8',
          on: this.measure.visible,
          meta: this.measure.points.length ? sg.metaMeasurePts(this.measure.points.length) : this.measure.visible ? '0' : sg.metaMeasureOff,
          toggle: () => this.toggleGeoTool('measure', !this.measure.visible),
        }),
      );
      rows.push(geoGroup);
      rows.push(this.physioRailGroup(layerRow));
      rows.push(this.climateRailGroup(layerRow));
      rows.push(this.humanRailGroup(layerRow));

      const dynamicChildren: HTMLElement[] = [h('h2', {}, s.layersHeading)];
      addTectonicsRows(dynamicChildren);
      dynamicChildren.push(
        layerRow({ label: s.layerQuakes, color: '#ff6a3d', on: this.quakes.visible, meta: qn ? nf0.format(qn) : '…', err: st('quakes'), toggle: () => this.quakes.setVisible(!this.quakes.visible) }),
        layerRow({ label: s.layerEvents, color: '#ff8a3d', on: this.events.visible, meta: en ? nf0.format(en) : '…', err: st('events'), toggle: () => this.events.setVisible(!this.events.visible) }),
        layerRow({
          label: s.layerClouds,
          color: '#e6eef8',
          on: this.earth.cloudsOn,
          meta: s.metaLive,
          toggle: () => {
            this.cloudsUserOff = this.earth.cloudsOn;
            this.earth.setCloudsVisible(!this.earth.cloudsOn);
          },
        }),
      );
      rows.push(h('div.rail-group', { 'data-group': 'earth-live' }, ...dynamicChildren));
    }

    rows.push(this.reliefRow(), this.qualityRow());
    this.rail.replaceChildren(...rows);
    this.R.renderer.domElement.classList.toggle('measuring', this.measure.visible);
    this.R.renderer.domElement.classList.toggle('probing', this.climate.probeMode);
    this.R.renderer.domElement.classList.toggle('quiz-aim', !!this.studio?.awaitingQuizClick);
  }

  // ------------------------------------------------------ physical geography ----
  private physioUi: PhysioUiHooks = {
    data: () => this.physio.data,
    status: () => this.physio.status,
    select: (it) => this.selectPhysio(it),
    flyTo: (lat, lon, dist) => this.rig.flyTo({ kind: 'globe', lat, lon, dist }, 2.4),
    catOn: (c) => this.physio.landforms.catVisible[c],
    setCat: (c, on) => {
      this.physio.landforms.setCatVisible(c, on);
      if (on && !this.physio.landforms.visible) void this.setPhysioLayers({ landforms: true });
      this.refreshRail();
    },
    riversOn: () => this.physio.hydro.showRivers,
    lakesOn: () => this.physio.hydro.showLakes,
    setHydro: (r, l) => {
      this.physio.hydro.setParts(r, l);
      if ((r || l) && !this.physio.hydro.visible) void this.setPhysioLayers({ hydro: true });
      this.refreshRail();
    },
    warmOn: () => this.physio.currents.showWarm,
    coldOn: () => this.physio.currents.showCold,
    setCurrents: (w, c) => {
      this.physio.currents.setKinds(w, c);
      if ((w || c) && !this.physio.currents.visible) void this.setPhysioLayers({ currents: true });
      this.refreshRail();
    },
    layersOn: () => ({ hydro: this.physio.hydro.visible, landforms: this.physio.landforms.visible, currents: this.physio.currents.visible }),
    showAll: () => void this.setPhysioLayers({ hydro: true, landforms: true, currents: true }),
    elevationAt: (lat, lon) => (relief.hasElevation ? relief.elevationAt(lat, lon) : null),
  };

  /** Turn physical-geography layers on/off (loads the atlas on first use). */
  private physioWant = { hydro: false, landforms: false, currents: false };
  private async setPhysioLayers(on: { hydro?: boolean; landforms?: boolean; currents?: boolean }, openTab = true) {
    const keys = (['hydro', 'landforms', 'currents'] as const).filter((k) => on[k] !== undefined);
    for (const k of keys) this.physioWant[k] = on[k]!;
    const want = keys.some((k) => on[k]);
    if (want) {
      try {
        await this.physio.ensure();
      } catch {
        this.refreshRail();
        return;
      }
    }
    for (const k of keys) {
      if (this.physioWant[k] !== on[k]) continue; // a newer toggle of this layer won
      if (on[k] && this.mode === 'space') this.stashLateGeo(k);
      else this.physio[k].setVisible(on[k]!);
    }
    if (want && this.mode === 'space') return void this.refreshRail();
    if (this.skyMode || this.physio.interior.active) for (const g of [this.physio.hydro.group, this.physio.currents.group, this.physio.landforms.group]) g.visible = false;
    if (openTab && want && !this.panel.current && this.panel.currentTab !== 'atlas') this.panel.setTab('atlas');
    else if (!this.panel.current && this.panel.currentTab === 'atlas') this.panel.refresh();
    this.refreshRail();
  }

  private selectPhysio(it: PhysioItem) {
    if (it.kind === 'river' || it.kind === 'lake') {
      const hy = this.physio.hydro;
      hy.setParts(it.kind === 'river' ? true : hy.showRivers, it.kind === 'lake' ? true : hy.showLakes);
      if (!hy.visible) void this.setPhysioLayers({ hydro: true });
    } else if (it.kind === 'current') {
      const c = this.physio.currents;
      c.setKinds(it.item.warm ? true : c.showWarm, it.item.warm ? c.showCold : true);
      if (!c.visible) void this.setPhysioLayers({ currents: true });
    } else {
      this.physio.landforms.setCatVisible(it.item.cat, true);
      if (!this.physio.landforms.visible) void this.setPhysioLayers({ landforms: true });
    }
    if (this.physio.interior.active) this.toggleInterior(false);
    this.select(this.physio.pickOf(it));
  }

  private physioRailGroup(layerRow: (o: { label: string; color: string; on: boolean; meta: string; err?: string | null; toggle: () => void }) => HTMLElement) {
    const sp = trp();
    const d = this.physio.data;
    const err = this.physio.status === 'error' ? this.physio.error : null;
    const meta = (fn: () => string) => (d ? fn() : this.physio.status === 'loading' ? sp.metaLoading : '');
    const iv = this.physio.interior;
    const cutOn = iv.active && !iv.closing;
    return h(
      'div.rail-group',
      { 'data-group': 'physio' },
      h('h2', {}, sp.sectionTitle),
      layerRow({
        label: sp.layerHydro,
        color: '#5ec8ff',
        on: this.physio.hydro.visible,
        meta: meta(() => sp.metaHydro(d!.rivers.length, d!.lakes.length)),
        err,
        toggle: () => void this.setPhysioLayers({ hydro: !this.physio.hydro.visible }),
      }),
      layerRow({
        label: sp.layerLandforms,
        color: '#e0b48f',
        on: this.physio.landforms.visible,
        meta: meta(() => sp.metaLandforms(d!.features.filter((f) => this.physio.landforms.catVisible[f.cat]).length)),
        err,
        toggle: () => void this.setPhysioLayers({ landforms: !this.physio.landforms.visible }),
      }),
      layerRow({
        label: sp.layerCurrents,
        color: '#ff8a4c',
        on: this.physio.currents.visible,
        meta: meta(() => sp.metaCurrents(d!.currents.filter((c) => c.warm).length, d!.currents.filter((c) => !c.warm).length)),
        err,
        toggle: () => void this.setPhysioLayers({ currents: !this.physio.currents.visible }),
      }),
      layerRow({
        label: sp.layerInterior,
        color: '#ff9a2e',
        on: cutOn,
        meta: cutOn ? sp.metaInteriorOn : sp.metaInterior,
        toggle: () => this.toggleInterior(!cutOn),
      }),
    );
  }

  // ------------------------------------------------------ climatology & biomes ----
  private climateRailGroup(layerRow: (o: { label: string; color: string; on: boolean; meta: string; err?: string | null; toggle: () => void }) => HTMLElement) {
    const sc = trc();
    const k = this.climate.koppen;
    const b = this.climate.biomes;
    const w = this.climate.winds;
    return h(
      'div.rail-group',
      { 'data-group': 'climate' },
      h('h2', {}, sc.sectionTitle),
      layerRow({
        label: sc.layerKoppen,
        color: '#4fa8ff',
        on: k.visible,
        meta: k.status === 'loading' ? sc.metaLoading : sc.metaKoppen,
        err: k.status === 'error' ? k.error : null,
        toggle: () => void this.toggleClimateLayer('koppen', !k.visible),
      }),
      layerRow({
        label: sc.layerBiomes,
        color: '#58c97a',
        on: b.visible,
        meta: b.status === 'loading' ? sc.metaLoading : sc.metaBiomes,
        err: b.status === 'error' ? b.error : null,
        toggle: () => void this.toggleClimateLayer('biomes', !b.visible),
      }),
      layerRow({
        label: sc.layerWinds,
        color: '#ffb95e',
        on: w.visible,
        meta: sc.metaWinds,
        toggle: () => void this.toggleClimateLayer('winds', !w.visible),
      }),
      layerRow({
        label: sc.layerProbe,
        color: '#7ef5ff',
        on: this.climate.probeMode,
        meta: this.climate.probeMode ? sc.metaProbeOn : sc.metaProbe,
        toggle: () => this.toggleClimateProbe(!this.climate.probeMode),
      }),
    );
  }

  async toggleClimateLayer(tab: ClimateDockTab, on: boolean, showDock = true) {
    try {
      if (tab === 'koppen') await this.climate.setKoppenVisible(on);
      else if (tab === 'biomes') await this.climate.setBiomesVisible(on);
      else this.climate.setWindsVisible(on);
    } catch (e) {
      this.toast(trc().metaError, String((e as Error)?.message ?? e));
      this.refreshRail();
      return;
    }
    if (on && this.mode === 'space') {
      // Its data arrived after the app left for Space. Still wanted (not superseded by a newer toggle, e.g. a
      // lesson that ended): keep it for Geography instead of drawing it here.
      if (tab === 'winds' || this.climate.want[tab]) {
        this.stashLateGeo(tab);
        void this.toggleClimateLayer(tab, false, false);
      }
      return;
    }
    if (this.skyMode || this.physio.interior.active) {
      for (const g of [this.climate.koppen.group, this.climate.biomes.group, this.climate.winds.group]) g.visible = false;
    }
    if (on && showDock) {
      if (this.geoDock && !this.geoDock.el.hidden) {
        this.geoDock.collapsed = true;
        this.geoDock.render();
      }
      this.climateDock.focusTab(tab, !this.studio?.inStage && !this.urlSyncSuspended);
    } else if (!on) {
      this.climateDock.syncVisibility();
    }
    this.refreshRail();
  }

  toggleClimateProbe(on: boolean) {
    this.climate.probeMode = on;
    if (on) {
      const sc = trc();
      this.toast(sc.probeToastTitle, sc.probeToastSub);
      if (!this.climate.probe) {
        this.select({ kind: 'climate', id: 'climate:idle', data: null, world: () => new Vector3(1, 0, 0) }, false);
      } else {
        const pk = this.climate.probePick();
        if (pk) this.select(pk, false);
      }
    } else if (this.selection?.kind === 'climate' && !this.climate.probe) {
      this.select(null, false);
    }
    this.refreshRail();
  }

  async probeClimatePoint(
    lat: number,
    lon: number,
    label?: { name: string; sub?: string },
    fly = false,
    alive?: () => boolean,
    opts?: { historyMode?: 'push' | 'replace' | 'none'; focus?: boolean },
  ) {
    if (alive && !alive()) return;
    if (this.physio.interior.active) this.toggleInterior(false);
    const p = this.climate.probePoint(lat, lon, label);
    const pk = this.climate.probePick();
    if (pk) this.select(pk, fly, opts);
    return p;
  }

  // ------------------------------------------------ political, human & economic geography ----
  private humanRailGroup(layerRow: (o: { label: string; color: string; on: boolean; meta: string; err?: string | null; toggle: () => void }) => HTMLElement) {
    const s = trh();
    const a = this.human;
    const meta = (k: 'countries' | 'cities' | 'cables' | 'trade', ready: () => string, idle: string) =>
      a.status[k] === 'loading' ? s.metaLoading : a.status[k] === 'ready' ? ready() : idle;
    return h(
      'div.rail-group',
      { 'data-group': 'human' },
      h('h2', {}, s.sectionTitle),
      layerRow({
        label: s.layerPolitical,
        color: '#9fb6d8',
        on: a.political.visible,
        meta: meta('countries', () => s.metaPolitical(a.countries.length), s.metaPolitical(242)),
        err: a.status.countries === 'error' ? a.errors.countries : null,
        toggle: () => void this.toggleHumanLayer('political', !a.political.visible),
      }),
      layerRow({
        label: s.layerCities,
        color: '#ffd27a',
        on: a.cities.visible,
        meta: meta('cities', () => s.metaCities(a.cityList.filter((c) => a.cities.passes(c)).length), s.metaCities(761)),
        err: a.status.cities === 'error' ? a.errors.cities : null,
        toggle: () => void this.toggleHumanLayer('cities', !a.cities.visible),
      }),
      layerRow({
        label: s.layerCables,
        color: '#5fd4ff',
        on: a.cables.visible,
        meta: meta('cables', () => s.metaCables(a.cables.cables.length), s.metaCables(714)),
        err: a.status.cables === 'error' ? a.errors.cables : null,
        toggle: () => void this.toggleHumanLayer('cables', !a.cables.visible),
      }),
      layerRow({
        label: s.layerTrade,
        color: '#ff5d5d',
        on: a.trade.visible,
        meta: meta('trade', () => s.metaTrade(a.trade.corridors.length, a.trade.chokepoints.length), s.metaTrade(11, 7)),
        err: a.status.trade === 'error' ? a.errors.trade : null,
        toggle: () => void this.toggleHumanLayer('trade', !a.trade.visible),
      }),
      layerRow({
        label: s.layerCompare,
        color: '#6cf2ff',
        on: a.compareOpen,
        meta: a.compareOpen ? s.metaCompareOn : s.metaCompare,
        toggle: () => (a.compareOpen ? this.select(null, false) : this.openCompare()),
      }),
    );
  }

  async toggleHumanLayer(k: 'political' | 'cities' | 'cables' | 'trade', on: boolean) {
    const a = this.human;
    try {
      if (k === 'political') await a.setPoliticalVisible(on);
      else if (k === 'cities') await a.setCitiesVisible(on);
      else if (k === 'cables') await a.setCablesVisible(on);
      else await a.setTradeVisible(on);
    } catch (e) {
      this.toast(trh().loadError, String((e as Error)?.message ?? e));
    }
    if (on && this.mode === 'space') {
      if (a.want[k]) {
        this.stashLateGeo(k);
        void this.toggleHumanLayer(k, false);
      }
      return;
    }
    if (this.skyMode || this.physio.interior.active) for (const g of a.groups) g.visible = false;
    this.refreshRail();
    this.refreshHumanPanel();
  }

  /** Re-render the panel when it shows human-geography content; waits while the user is typing in it. */
  private refreshHumanPanel() {
    if (!this.panel) return;
    const k = this.selection?.kind;
    const relevant = k === 'country' || k === 'city' || k === 'cable' || k === 'trade' || k === 'compare' || (!this.panel.current && this.panel.currentTab === 'world');
    if (!relevant) return;
    const act = document.activeElement as HTMLElement | null;
    if (act && act.tagName === 'INPUT' && this.panel.el.contains(act)) {
      if (!this.humanRefreshPending) {
        this.humanRefreshPending = true;
        act.addEventListener(
          'blur',
          () => {
            this.humanRefreshPending = false;
            setTimeout(() => this.refreshHumanPanel(), 0);
          },
          { once: true },
        );
      }
      return;
    }
    this.panel.refresh();
  }
  private humanRefreshPending = false;
  /**
   * Screen rects of the UI chrome (top bar, rail, panel, timeline, docks, Studio cards…) that globe labels must not
   * sit under. Maintained by ResizeObserver + layout-class changes on <body>, so no per-frame layout reads.
   */
  private uiBlockers: DOMRect[] = [];
  private blockerEls: HTMLElement[] = [];
  private blockerRO: ResizeObserver | null = null;
  private updateUiBlockers = () => {
    this.uiBlockers = this.blockerEls
      .filter((e) => e.checkVisibility({ visibilityProperty: true }))
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
  };
  watchUiBlockers(els: HTMLElement[]) {
    if (!this.blockerRO) {
      this.blockerRO = new ResizeObserver(this.updateUiBlockers);
      addEventListener('resize', this.updateUiBlockers);
      new MutationObserver(() => requestAnimationFrame(this.updateUiBlockers)).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-mode'] });
      // Cards that slide / fade in move without resizing: re-read when their transition or animation ends.
      document.addEventListener('transitionend', this.updateUiBlockers, true);
      document.addEventListener('animationend', this.updateUiBlockers, true);
    }
    for (const e of els) {
      this.blockerEls.push(e);
      this.blockerRO.observe(e);
    }
    this.updateUiBlockers();
  }

  private compareFramed: string | null = null;

  /**
   * Fly so both compare places and the whole lifted arc between them fit inside the screen area the UI leaves free
   * (rail, briefing panel, top bar, timeline, docks), centred in it. Exact: candidate poses come from the rig itself
   * and every arc sample is projected and tested against the globe for occlusion.
   */
  private frameCompare() {
    const local = this.human.arc.framePoints(32);
    if (!local.length) return;
    this.updateUiBlockers();
    const W = innerWidth;
    const H = innerHeight;
    let x0 = 0;
    let y0 = 0;
    let x1 = W;
    let y1 = H;
    for (const r of this.uiBlockers) {
      const cx = (r.left + r.right) / 2;
      const cy = (r.top + r.bottom) / 2;
      // A side column hugs one half of the screen (rail, briefing panel); anything spanning the middle (top bar,
      // timeline, centred docks) is a top or bottom band.
      const side = r.height > H * 0.25 && (r.right <= W / 2 || r.left >= W / 2);
      if (side && cx > W / 2) x1 = Math.min(x1, r.left);
      else if (side) x0 = Math.max(x0, r.right);
      else if (cy < H / 2) y0 = Math.max(y0, r.bottom);
      else y1 = Math.min(y1, r.top);
    }
    if (x1 - x0 < W * 0.35) [x0, x1] = [0, W];
    if (y1 - y0 < H * 0.35) [y0, y1] = [0, H];
    // Side margin leaves room for the centred A / B tags at the arc ends (~110 px wide), within 15% of the area.
    const mx = Math.max((x1 - x0) * 0.07, Math.min(56, (x1 - x0) * 0.15));
    const my = (y1 - y0) * 0.07;
    const f = { x0: x0 + mx, x1: x1 - mx, y0: y0 + my, y1: y1 - my };

    const world = local.map((p) => p.clone().applyMatrix4(this.ctx.earthMatrix));
    const cam = this.R.camera.clone();
    // Project with the lens the rig settles on for globe views (a flight back from the ground view still has a wide one).
    cam.fov = this.rig.baseFov;
    cam.updateProjectionMatrix();
    const d = new Vector3();
    const v = new Vector3();
    /** Screen bounding box of the arc for a globe view, or null if any sample is behind the camera or the globe. */
    const bbox = (lat: number, lon: number, dist: number) => {
      const pose = this.rig.pose({ kind: 'globe', lat, lon, dist });
      cam.position.copy(pose.pos);
      cam.up.copy(pose.up);
      cam.lookAt(pose.look);
      cam.updateMatrixWorld(true);
      const C = cam.position;
      const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const P of world) {
        d.copy(P).sub(C);
        const qa = d.dot(d);
        const qb = 2 * C.dot(d);
        const disc = qb * qb - 4 * qa * (C.dot(C) - 0.995 * 0.995);
        if (disc > 0 && (-qb - Math.sqrt(disc)) / (2 * qa) < 1) return null; // the globe is in the way
        v.copy(P).project(cam);
        if (v.z > 1) return null;
        const sx = ((v.x + 1) / 2) * W;
        const sy = ((1 - v.y) / 2) * H;
        box.x0 = Math.min(box.x0, sx);
        box.x1 = Math.max(box.x1, sx);
        box.y0 = Math.min(box.y0, sy);
        box.y1 = Math.max(box.y1, sy);
      }
      return box;
    };
    const fits = (b: ReturnType<typeof bbox>) => !!b && b.x0 >= f.x0 && b.x1 <= f.x1 && b.y0 >= f.y0 && b.y1 <= f.y1;
    const DISTS: number[] = [];
    for (let k = 1.3; k <= 9; k *= 1.035) DISTS.push(k);
    const fitDist = (lat: number, lon: number) => DISTS.find((k) => fits(bbox(lat, lon, k))) ?? null;

    let look = localToLatLon(local[local.length >> 1]);
    let dist = fitDist(look.lat, look.lon) ?? DISTS[DISTS.length - 1];
    // Best verified pose so far: only a pose whose whole arc fits is ever flown to (if none fits, the farthest view).
    let best = fits(bbox(look.lat, look.lon, dist)) ? { ...look, dist } : null;
    // Centre the arc in the free area (Newton steps on a numeric Jacobian), keeping a step only if a fitting view exists.
    for (let it = 0; it < 4; it++) {
      const b = bbox(look.lat, look.lon, dist);
      if (!b) break;
      const ex = (b.x0 + b.x1) / 2 - (f.x0 + f.x1) / 2;
      const ey = (b.y0 + b.y1) / 2 - (f.y0 + f.y1) / 2;
      if (Math.hypot(ex, ey) < 4) break;
      const e = 0.5;
      const bE = bbox(look.lat, look.lon + e, dist);
      const bN = bbox(look.lat + e, look.lon, dist);
      if (!bE || !bN) break;
      const cx = (q: NonNullable<typeof b>) => (q.x0 + q.x1) / 2;
      const cy = (q: NonNullable<typeof b>) => (q.y0 + q.y1) / 2;
      const j11 = (cx(bE) - cx(b)) / e;
      const j12 = (cx(bN) - cx(b)) / e;
      const j21 = (cy(bE) - cy(b)) / e;
      const j22 = (cy(bN) - cy(b)) / e;
      const det = j11 * j22 - j12 * j21;
      if (Math.abs(det) < 1e-6) break;
      const dLon = (-ex * j22 + ey * j12) / det;
      const dLat = (-ey * j11 + ex * j21) / det;
      let accepted = false;
      for (let k = 1; k >= 0.25 && !accepted; k /= 2) {
        const next = { lat: MathUtils.clamp(look.lat + dLat * k, -80, 80), lon: ((((look.lon + dLon * k + 180) % 360) + 360) % 360) - 180 };
        const nd = fitDist(next.lat, next.lon);
        if (nd === null) continue;
        look = next;
        dist = nd;
        best = { ...look, dist };
        accepted = true;
      }
      if (!accepted) break;
    }
    const v0 = best ?? { ...look, dist };
    this.rig.flyTo({ kind: 'globe', lat: v0.lat, lon: v0.lon, dist: v0.dist }, 2.6);
  }

  private makeHumanUi(): HumanUiHooks {
    return {
      atlas: this.human,
      frameCompare: () => this.frameCompare(),
      flyTo: (lat, lon, dist) => this.rig.flyTo({ kind: 'globe', lat, lon, dist: dist ?? 2 }, 2.4),
      selectCountry: (c) => this.select(this.human.countryPick(c)),
      selectCity: (c) => void this.selectCity(c),
      selectCable: (c) => this.select(this.human.cables.cablePick(c)),
      selectTrade: (kind, id) => void this.selectTrade(kind, id),
      openCompare: (seed) => this.openCompare(seed),
      layerOn: (k) => (k === 'political' ? this.human.political.visible : this.human[k].visible),
      setLayer: (k, on) => void this.toggleHumanLayer(k, on),
      rerender: () => this.refreshHumanPanel(),
    };
  }

  private humanDossier(p: Pick, live: (fn: () => void) => void): HTMLElement {
    if (p.kind === 'country') return countryDossier(p.data as Country, this.humanUi, live);
    if (p.kind === 'city') return cityDossier(p.data as City, this.humanUi, live);
    if (p.kind === 'cable') return cableDossier(p.data as Cable, this.humanUi);
    if (p.kind === 'trade') return tradeDossier(p.data as { kind: 'corridor'; item: Corridor } | { kind: 'choke'; item: Chokepoint }, this.humanUi);
    return compareDossier(this.humanUi, live);
  }

  private async selectCity(c: City, alive?: () => boolean, opts?: { historyMode?: 'push' | 'replace' | 'none'; focus?: boolean }) {
    if (!this.human.cities.visible) await this.toggleHumanLayer('cities', true);
    if (alive && !alive()) return;
    this.select(this.human.cities.cityPick(c), true, opts);
  }

  private async selectTrade(kind: 'corridor' | 'choke', id: string, alive?: () => boolean, opts?: { historyMode?: 'push' | 'replace' | 'none'; focus?: boolean }) {
    if (!this.human.trade.visible) await this.toggleHumanLayer('trade', true);
    if (alive && !alive()) return;
    const t = this.human.trade;
    if (kind === 'choke') {
      const c = t.chokepoints.find((x) => x.id === id);
      if (c) this.select(t.chokePick(c), true, opts);
    } else {
      const c = t.corridors.find((x) => x.id === id);
      if (c) {
        this.select(t.corridorPick(c), false, opts);
        const leg = c.legs.reduce((a, b) => (b.pts.length > a.pts.length ? b : a), c.legs[0]);
        const [lon, lat] = leg.pts[Math.floor(leg.pts.length / 2)];
        this.rig.flyTo({ kind: 'globe', lat, lon, dist: Math.min(3.4, 1.6 + c.lengthKm / 9000) }, 2.6);
      }
    }
  }

  openCompare(seed?: CompareItem, opts?: { historyMode?: 'push' | 'replace' | 'none'; focus?: boolean }) {
    void Promise.all([this.human.ensureCountries(), this.human.ensureCities()]).catch((e) => this.toast(trh().loadError, String(e?.message ?? e)));
    if (seed) {
      const cmp = this.human.compare;
      const same = (x: CompareItem | null) => !!x && x.kind === seed.kind && x.c === seed.c;
      if (!same(cmp.a) && !same(cmp.b)) {
        if (cmp.mode !== seed.kind) this.human.setCompareMode(seed.kind);
        this.human.setCompare('a', seed);
      }
    }
    this.human.setCompareOpen(true);
    this.select(this.human.comparePick(), false, opts);
  }

  /** Item for a globe click in compare mode: the country under the point, or the nearest city within 400 km. */
  private compareItemAt(lat: number, lon: number): CompareItem | null {
    if (this.human.compare.mode === 'country') {
      const c = this.human.countryAt(lat, lon);
      return c ? { kind: 'country', c } : null;
    }
    let best: City | null = null;
    let bd = 400;
    for (const c of this.human.cityList) {
      if (this.human.cities.visible && !this.human.cities.passes(c)) continue;
      const d = haversineKm(lat, lon, c.lat, c.lon);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best ? { kind: 'city', c: best } : null;
  }

  /** "AZE" → country, "city:123" or "city:Baku" → city (deep links). */
  private resolveCompareToken(tok: string): CompareItem | null {
    if (/^city:/i.test(tok)) {
      const raw = tok.slice(5);
      const c = this.findCityByToken(raw);
      return c ? { kind: 'city', c } : null;
    }
    const c = this.human.byA3.get(tok.toUpperCase());
    return c ? { kind: 'country', c } : null;
  }

  private syncHumanSelection(p: Pick | null, prev: Pick | null) {
    const a = this.human;
    if (p?.kind !== 'compare' && a.compareOpen) a.setCompareOpen(false);
    a.selectCountry(p?.kind === 'country' ? (p.data as Country) : null);
    if (p?.kind !== 'compare') a.cities.select(p?.kind === 'city' ? (p.data as City).id : null);
    a.cables.select(p?.kind === 'cable' ? (p.data as Cable).id : null);
    const td = p?.kind === 'trade' ? (p.data as { kind: 'corridor' | 'choke'; item: { id: string } }) : null;
    a.trade.select(td?.kind ?? null, td?.item.id ?? null);
    if (p?.kind === 'country') void a.ensureWorldBank();
    // Selection highlights re-show the political group: keep it hidden under the sky view / interior cutaway.
    if (this.skyMode || this.physio.interior.active) for (const g of a.groups) g.visible = false;
    if (prev?.kind === 'compare' && p?.kind !== 'compare') this.refreshRail();
  }

  private humanTooltip(p: Pick): (HTMLElement | string)[] {
    const s = trh();
    if (p.kind === 'country') {
      const c = p.data as Country;
      const pop = this.human.wb?.data[c.a3]?.pop;
      const cap = c.capital ? placeName(c.capital) : null;
      return [h('div.tt', {}, placeName(c.name)), h('div.dim.num', {}, [cap ? `${s.capital}: ${cap}` : null, pop ? fmtBig(pop[0], 1) : null].filter(Boolean).join(' · ') || s.kindCountry)];
    }
    if (p.kind === 'city') {
      const c = p.data as City;
      return [h('div.tt', {}, placeName(c.name)), h('div.dim.num', {}, `${s.kindCity} · ${fmtBig(c.pop, 1)}`)];
    }
    if (p.kind === 'cable') return [h('div.tt', {}, (p.data as Cable).name), h('div.dim', {}, s.kindCable)];
    const t = p.data as { kind: 'corridor'; item: Corridor } | { kind: 'choke'; item: Chokepoint };
    return [h('div.tt', {}, t.item.name[getLang()]), h('div.dim', {}, t.kind === 'choke' ? s.kindChoke : `${s.kindCorridor} · ${s.corridorKinds[t.item.kind]}`)];
  }

  /** A / B tags at both ends of the compare arc. */
  private compareLabels(items: { key: string; cls: string; world: Vector3; text: string; color?: string }[]) {
    const a = this.human;
    if (!a.compareOpen || !a.arc.active || this.skyMode) return;
    for (const slot of ['a', 'b'] as const) {
      const it = a.compare[slot];
      if (!it) continue;
      const pt = itemPoint(it)!;
      const w = latLonWorld(pt.lat, pt.lon, relief.markerR(pt.lat, pt.lon, 1.004), this.ctx.earthMatrix);
      items.push({ key: `cmp-${slot}-${pt.lat},${pt.lon}`, cls: `.cmp-lbl.${slot}`, world: w, text: `${slot.toUpperCase()} · ${placeName(it.c.name)}` });
    }
  }

  /** World-space pick ray through a screen point. */
  private rayAt(x: number, y: number) {
    const cam = this.R.camera;
    const d = new Vector3((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1, 0.5).unproject(cam).sub(cam.position).normalize();
    return new Ray(cam.position.clone(), d);
  }

  /** Open / close the cinematic Earth's-interior cutaway. */
  toggleInterior(on: boolean) {
    const iv = this.physio.interior;
    if (on) {
      if (this.skyMode) this.exitSky();
      this.stopTour();
      const nadir = this.latLonOfWorld(this.R.camera.position.clone().normalize());
      // Wedge centred a little west of the camera so the 3/4 view shows both meridional faces and the equatorial one.
      iv.start(nadir.lon - 14);
      this.hideForCut(true);
      this.rig.flyTo({ kind: 'globe', lat: 30, lon: nadir.lon, dist: 4.1 }, 2.6);
      this.select(this.physio.interiorPick(null), false);
      if (!this.studio?.inStage) {
        const sp = trp();
        this.toast(sp.interiorToast, sp.interiorToastSub);
      }
    } else if (iv.active) {
      iv.close();
      if (this.selection?.kind === 'interior') this.select(null, false);
    }
    this.refreshRail();
  }

  private onInteriorClosed() {
    this.hideForCut(false);
    this.refreshRail();
  }

  /** While the cutaway is open, surface overlays and satellites would float over the hole: hide them. */
  private hideForCut(on: boolean) {
    const overlays: { group: { visible: boolean }; visible: boolean; setVisible(v: boolean): void }[] = [
      this.quakes,
      this.tectonics,
      this.graticule,
      this.timezones,
      this.seasons,
      this.measure,
      this.physio.hydro,
      this.physio.currents,
      this.physio.landforms,
      this.climate.koppen,
      this.human.political,
      this.human.cities,
      this.human.cables,
      this.human.trade,
      this.climate.biomes,
      this.climate.winds,
      this.studioOverlay,
      this.events,
      this.aurora,
      this.launches,
      this.aircraft,
      this.sats,
    ];
    if (on) {
      for (const l of overlays) l.group.visible = false;
      this.climate.pinGroup.visible = false;
      this.human.arc.group.visible = false;
    } else if (!this.skyMode) {
      for (const l of overlays) l.setVisible(l.visible);
      if (this.climate.probe) this.climate.pinGroup.visible = true;
      this.human.arc.group.visible = this.human.arc.active;
    }
  }

  private toggleGeoTool(tab: GeoToolTab, on: boolean, showDock = true) {
    if (tab === 'timezones') {
      this.timezones.setVisible(on);
      if (!on) this.timezones.clearSelection();
    } else if (tab === 'seasons') {
      this.seasons.setVisible(on);
    } else if (tab === 'measure') {
      this.measure.setVisible(on);
      if (on && showDock && !this.measure.points.length && !this.studio?.inStage) {
        const sg = trg();
        this.toast(sg.measureModeActiveToast, sg.measureModeActiveSub);
      }
    }
    this.R.renderer.domElement.classList.toggle('measuring', this.measure.visible);
    if (on && showDock) {
      if (this.climateDock && !this.climateDock.el.hidden) {
        this.climateDock.collapsed = true;
        this.climateDock.render();
      }
      this.geoDock.focusTab(tab, !this.studio?.inStage && !this.urlSyncSuspended);
    } else if (!on) this.geoDock.syncVisibility();
    this.refreshRail();
  }

  /** Vertical exaggeration of the terrain: 1× (true scale) … 12× (dramatic), logarithmic slider. */
  private reliefRow() {
    const s = tr();
    const toT = (x: number) => Math.log(x / RELIEF_MIN) / Math.log(RELIEF_MAX / RELIEF_MIN);
    const fromT = (t: number) => RELIEF_MIN * Math.pow(RELIEF_MAX / RELIEF_MIN, t);
    const fmt = (x: number) => (x < 1.05 ? s.reliefTrue : `${x < 10 ? fmtFixed(x, 1).replace(/[.,]0$/, '') : x.toFixed(0)}×`);
    const val = h('span.meta.num', {}, fmt(relief.exaggeration));
    const input = h('input', {
      type: 'range',
      min: '0',
      max: '1',
      step: '0.001',
      value: String(toT(relief.exaggeration)),
      'aria-label': s.reliefAria,
      // Screen readers announce the exaggeration ("4×"), not the slider's internal 0…1 position.
      'aria-valuetext': fmt(relief.exaggeration),
    }) as HTMLInputElement;
    input.oninput = () => {
      const x = fromT(Number(input.value));
      // Snap to true scale at the left end.
      relief.setExaggeration(x < 1.05 ? 1 : x);
      val.textContent = fmt(relief.exaggeration);
      input.setAttribute('aria-valuetext', val.textContent);
    };
    return h('div.relief', { title: s.reliefHint }, h('div.rl', {}, h('span.name', {}, s.layerRelief), val), input);
  }

  /** Graphics quality (core/device.ts): Auto / High / Medium / Low; a change is stored and the page reloads. */
  private qualityRow() {
    const s = tr();
    const choice = storedChoice();
    const forced = /[?&](quality=|lite|full)/.test(location.search);
    const select = h(
      'select.quality-select',
      { 'aria-label': s.qualityAria },
      ...(['auto', 'high', 'medium', 'low'] as const).map((c) =>
        h('option', { value: c }, c === 'auto' ? s.qualityAutoNow(s.qualityNames[autoTier()]) : s.qualityNames[c]),
      ),
    ) as HTMLSelectElement;
    select.value = forced ? quality.tier : choice;
    select.onchange = () => {
      storeChoice(select.value as QualityChoice);
      // The URL override would win over the stored choice: drop it, keep the rest of the view state.
      const u = new URL(location.href);
      for (const k of ['quality', 'lite', 'full']) u.searchParams.delete(k);
      location.replace(u.toString());
    };
    return h('div.relief.quality', { title: s.qualityHint }, h('div.rl', {}, h('span.name', {}, s.qualityLabel), h('span.meta', {}, s.qualityNames[quality.tier])), select);
  }

  private refreshSources() {
    const t = tr();
    const rows = Object.values(feeds).map((f) => {
      const s = f.status;
      const fi = feedInfo(f.name as FeedName);
      const color = s.ok ? (s.stale || s.error ? '#f2b45a' : '#6ff0a8') : s.error ? '#ff6a5a' : '#6b7a90';
      const age = s.fetchedAt ? ago(s.fetchedAt) : s.loading ? t.metaLoading : f.name === 'aircraft' && !f.data ? t.sourceOffUntilEnabled : '—';
      return h(
        'tr',
        {},
        h('td', {}, h('span.dot', { style: `background:${color}` }), h('span', {}, fi.label), h('div.muted', { style: 'font-size:11px;margin-left:15px' }, fi.source)),
        h('td.num', { title: s.error ?? '' }, s.error && !s.ok ? t.sourceError : s.stale ? t.sourceStale(age) : age),
      );
    });
    this.sources.replaceChildren(
      h('div.row', {}, h('p.title.sm', { style: 'margin:0 0 8px' }, t.sourcesTitle), h('button.iconbtn', { 'aria-label': t.btnCloseAria, style: 'width:28px;height:28px', onclick: () => this.setSourcesOpen(false) }, svgIcon(ICONS.close))),
      h('table', {}, h('tbody', {}, ...rows)),
      h('p.muted', { style: 'font-size:11.5px;margin:10px 0 0' }, t.sourcesAttribution),
    );
  }

  /** Feeds behind the "Live" badge: showing a stale copy (upstream failed) or failing with nothing to show. */
  private feedHealth: { stale: FeedName[]; down: FeedName[] } = { stale: [], down: [] };
  private refreshFeedHealth() {
    const stale: FeedName[] = [];
    const down: FeedName[] = [];
    for (const f of Object.values(feeds)) {
      const s = f.status;
      if (s.ok && (s.stale || s.error)) stale.push(f.name as FeedName);
      else if (!s.ok && s.error) down.push(f.name as FeedName); // also while it retries: the error stands until data arrives
    }
    this.feedHealth = { stale, down };
  }

  private toast(title: string, body: string, onClick?: () => void) {
    const t = h('div.toast.glass', { role: 'status' }, h('span.tt', {}, title), h('span.dim', {}, body));
    if (onClick) {
      t.style.cursor = 'pointer';
      t.onclick = onClick;
    }
    this.toasts.prepend(t);
    while (this.toasts.childElementCount > 3) this.toasts.lastElementChild!.remove();
    setTimeout(() => {
      t.classList.add('out');
      setTimeout(() => t.remove(), 450);
    }, 7000);
  }

  private toggleChrome() {
    this.ui.style.opacity = this.ui.style.opacity === '0' ? '' : '0';
    this.ui.style.pointerEvents = this.ui.style.opacity === '0' ? 'none' : '';
    this.labelsEl.style.opacity = this.ui.style.opacity;
    document.body.classList.toggle('chrome-off', this.ui.style.opacity === '0'); // solar labels follow (solar.css)
  }

  // ------------------------------------------------------------- search ----
  private search(q: string): SearchItem[] {
    const t = tr();
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const out: SearchItem[] = [];
    if ('moon'.startsWith(s) || 'ay'.startsWith(s)) out.push({ label: t.theMoon, kind: t.searchKindBody, go: () => this.select(this.moonPick()) });
    if (
      'jwst'.startsWith(s) ||
      'james webb'.includes(s) ||
      'webb'.startsWith(s) ||
      'ceyms uebb'.includes(s) ||
      'uebb'.startsWith(s) ||
      s === 'l2'
    ) {
      out.push({ label: t.jwstTitle, kind: t.searchKindObservatory, opens: 'space', go: () => this.select(this.jwstPick()) });
    }
    const d = trd();
    if (s === 'l1' || 'lagrange'.startsWith(s) || 'laqranj'.startsWith(s)) out.push({ label: d.l1Title, kind: d.searchKindLagrange, opens: 'space', go: () => this.select(this.cis.lPick('L1')) });
    if (s === 'l2' || 'lagrange'.startsWith(s) || 'laqranj'.startsWith(s)) out.push({ label: d.l2Title, kind: d.searchKindLagrange, opens: 'space', go: () => this.select(this.cis.lPick('L2')) });
    for (const c of this.cis.crafts) {
      if (c.c.id !== 'jwst' && (c.c.id.startsWith(s) || d.craftTitle[c.c.id].toLowerCase().startsWith(s)))
        out.push({ label: d.craftTitle[c.c.id], kind: t.searchKindObservatory, opens: 'space', go: () => this.select(this.cis.craftPick(c)) });
    }
    for (const e of this.cis.flybys) {
      if (out.length > 8) break;
      const n = e.f.name.toLowerCase();
      if (n.includes(s) || e.f.des.toLowerCase().replace(/\s+/g, '').includes(s.replace(/\s+/g, '')))
        out.push({ label: `${e.f.name} · ${fmtFixed(((e.f.distAu * AU_KM) / LD_KM), 2)} LD`, kind: d.searchKindAsteroid, opens: 'space', go: () => this.select(this.cis.flybyPick(e)) });
    }
    for (const r of this.sats.findByName(s, 6)) {
      const lbl =
        r.meta.id === NORAD_HUBBLE
          ? 'Hubble Space Telescope (HST)'
          : r.meta.id === NORAD_TIANGONG
            ? 'Tiangong · CSS (Tianhe)'
            : r.meta.id === NORAD_CHANDRA
              ? 'Chandra X-ray Observatory (CXO)'
              : r.meta.id === NORAD_FERMI
                ? 'Fermi Space Telescope (GLAST)'
                : r.meta.name;
      out.push({ label: lbl, kind: t.searchKindSatellite(r.meta.id), opens: 'space', go: () => this.select(this.satPick(r.index)) });
    }
    const words = (txt: string) => txt.toLowerCase().split(/[^a-z0-9]+/);
    const hit = (txt: string) => words(txt).some((w) => w.startsWith(s)) || (s.includes(' ') && txt.toLowerCase().includes(s));
    const quakes = this.quakes.quakes.filter((qk) => qk.place && hit(qk.place)).sort((a, b) => b.mag - a.mag);
    for (const qk of quakes.slice(0, 5)) out.push({ label: `M${fmtFixed(qk.mag, 1)} · ${qk.place}`, kind: t.searchKindEarthquake, go: () => this.selectQuake(qk) });
    for (const e of this.events.events) {
      if (out.length > 14) break;
      if (hit(e.title)) out.push({ label: e.title, kind: eventCategoryLabel(e.category), go: () => this.selectEvent(e) });
    }
    if (this.physio.status === 'idle' && s.length >= 2) void this.physio.ensure().catch(() => {});
    if (s.length >= 2) {
      if (this.human.status.countries === 'idle') void this.human.ensureCountries().catch(() => {});
      if (this.human.status.cities === 'idle') void this.human.ensureCities().catch(() => {});
      const sh = trh();
      for (const it of this.human.search(q, 6)) {
        if (it.kind === 'country') {
          const c = it.c;
          out.push({ label: placeName(c.name), kind: sh.kindCountry, opens: 'geo', lat: c.label[1], lon: c.label[0], go: () => this.select(this.human.countryPick(c)) });
        } else {
          const city = it.c;
          const ctry = city.a3 ? this.human.byA3.get(city.a3) : null;
          const label = [placeName(city.name), ctry ? placeName(ctry.name) : null].filter(Boolean).join(', ');
          // In Space a city is a place to watch the sky from (no mode switch); in Geography it opens the city dossier.
          if (this.mode === 'space')
            out.push({
              label,
              kind: trs().searchKindPlace,
              lat: city.lat,
              lon: city.lon,
              go: () => this.setPlace({ name: placeName(city.name), sub: ctry ? placeName(ctry.name) : null, lat: city.lat, lon: city.lon, elevM: 0, timezone: null, source: 'search' }),
            });
          else out.push({ label, kind: sh.kindCity, lat: city.lat, lon: city.lon, go: () => void this.selectCity(city) });
        }
      }
    }
    for (const it of searchPhysio(this.physio.data, s, 6)) {
      out.push({ label: it.item.name[getLang()], kind: kindLabel(it), opens: 'geo', go: () => this.selectPhysio(it) });
    }
    for (const p of this.launches.pads) {
      if (out.length > 16) break;
      const l = p.launches[0];
      if ([l.name, l.location, l.mission ?? ''].some((x) => x.toLowerCase().includes(s)))
        out.push({ label: launchTitle(l), kind: t.searchKindLaunch, opens: 'space', go: () => this.select(this.padPick(p)) });
    }
    return out;
  }

  // ----------------------------------------------------------- selection ----
  private satPick(index: number): Pick {
    return { kind: 'satellite', id: String(this.sats.metas[index].id), data: { meta: this.sats.metas[index], index } satisfies SatState, world: () => this.sats.worldOf(index) };
  }

  private padPick(p: PadGroup): Pick {
    const ctx = this.ctx;
    return {
      kind: 'launch',
      id: p.key,
      data: p,
      world: () => latLonWorld(p.lat, p.lon, relief.markerR(p.lat, p.lon, 1.0079), ctx.earthMatrix),
    };
  }

  private moonPick(): Pick {
    return { kind: 'moon', id: 'moon', data: null, world: () => this.moonPos.clone() };
  }

  private jwstPick(): Pick {
    return { kind: 'jwst', id: 'jwst', data: null, world: () => this.spacecraft.jwstPos.clone() };
  }

  selectQuake(q: Quake, opts?: { historyMode?: 'push' | 'replace' | 'none'; focus?: boolean }) {
    this.select({ kind: 'quake', id: q.id, data: q, world: () => latLonWorld(q.lat, q.lon, relief.markerR(q.lat, q.lon, 1.0072), this.ctx.earthMatrix) }, true, opts);
  }

  selectEvent(e: EonetEvent, opts?: { historyMode?: 'push' | 'replace' | 'none'; focus?: boolean }) {
    const g = e.geometry[e.geometry.length - 1];
    this.select({ kind: 'event', id: e.id, data: e, world: () => latLonWorld(g.lat, g.lon, relief.markerR(g.lat, g.lon, 1.0078), this.ctx.earthMatrix) }, true, opts);
  }

  select(p: Pick | null, fly = true, opts?: { historyMode?: 'push' | 'replace' | 'none'; focus?: boolean }) {
    // A geography result picked from Space (global search) opens Geography, and a satellite / launch / near-space
    // result picked in Geography goes back to Space, so a selection is never made on a layer that is hidden.
    if (p && this.mode === 'space' && GEO_ONLY.has(p.kind)) this.setMode('geo', true);
    else if (p && this.mode !== 'space' && SPACE_ONLY.has(p.kind)) this.setMode('space', true);
    const prev = this.selection;
    this.selection = p;
    const deep = isDeep(p);
    this.cis.focused = deep;
    this.cis.selectedId = deep ? p!.id : null;
    this.quakes.select(p?.kind === 'quake' ? p.id : null);
    this.events.select(p?.kind === 'event' ? p.id : null);
    this.launches.select(p?.kind === 'launch' ? p.id : null);
    this.aircraft.select(p?.kind === 'aircraft' ? p.id : null);
    this.sats.select(p?.kind === 'satellite' ? (p.data as SatState).index : -1);
    this.physio.select(p);
    this.syncHumanSelection(p, prev);
    if (!p && prev?.kind === 'climate') {
      this.climate.clearProbe();
      this.climate.probeMode = false;
      this.refreshRail();
    }
    if (this.following && (!p || p.id !== this.following.id)) this.following = null;
    const selChanged = prev?.kind !== p?.kind || prev?.id !== p?.id;
    const histMode = opts?.historyMode ?? 'push';
    if (selChanged && !this.urlSyncSuspended && histMode === 'push') {
      this.clearPendingDeepLinks();
      this.navSeq++;
    }
    const movePanelFocus = opts?.focus ?? (!this.urlSyncSuspended && !this.studio?.inStage && selChanged);
    this.panel.show(p, movePanelFocus);
    this.tooltip.classList.remove('on');
    if (selChanged && histMode !== 'none') this.syncUrl(histMode);
    if (p) sound.select();
    if (!p && this.rig.view.kind === 'target' && isDeep(prev)) {
      // Leaving a near-space object: pull back to the near-space overview, not all the way home.
      this.flyNearSpace(Math.min(Math.max(this.R.camera.position.length() * 1.5, 420), 1400), 3.6, true);
      return;
    }
    if (!p && this.rig.view.kind === 'target') {
      // Leaving a close-up (Moon / ride-along): come home to the globe.
      const ss = subSolarPoint(clock.date());
      this.rig.flyTo({ kind: 'globe', lat: 16, lon: ss.lon + 58, dist: 3.4 }, 3.5);
      return;
    }
    if (!p || !fly) return;
    if (p.kind === 'satellite') {
      const w = p.world();
      const alt = w.length() - 1;
      if (alt > 2) this.rig.flyTo({ kind: 'globe', ...this.latLonOfWorld(w), dist: Math.min(w.length() * 1.6, 40) });
      else this.rig.flyTo({ kind: 'globe', ...this.latLonOfWorld(w), dist: Math.max(1.6, 1 + alt * 6) });
    } else if (p.kind === 'moon') {
      this.rig.flyTo({ kind: 'target', get: () => this.moonPos, az: 0.4, el: -1.2, dist: 1.25, minDist: 0.4, maxDist: 20 }, 4.5);
    } else if (p.kind === 'interior' || p.kind === 'climate') {
      if (p.kind === 'climate' && this.climate.probe) {
        this.rig.flyTo({ kind: 'globe', lat: this.climate.probe.lat, lon: this.climate.probe.lon, dist: 2.2 }, 2.2);
      }
      return;
    } else if (p.kind === 'country') {
      const c = p.data as Country;
      this.rig.flyTo({ kind: 'globe', lat: c.label[1], lon: c.label[0], dist: countryDist(c) }, 2.6);
    } else if (p.kind === 'compare') {
      return;
    } else if (p.kind === 'city') {
      const c = p.data as City;
      this.rig.flyTo({ kind: 'globe', lat: c.lat, lon: c.lon, dist: 1.45 }, 2.4);
    } else if (p.kind === 'physio') {
      const v = this.physio.viewOf(p.data as PhysioItem);
      this.rig.flyTo({ kind: 'globe', lat: v.lat, lon: v.lon, dist: v.dist }, 2.6);
    } else if (p.kind === 'asteroid' || p.kind === 'lpoint' || p.kind === 'probe') {
      this.rig.flyTo(this.deepView(p), 4.2);
    } else if (p.kind === 'jwst') {
      // Frame JWST from a dramatic 3/4 angle showing both the sunlit Kapton sunshield and the golden hexagonal mirror.
      const spec = MODEL_SPECS.jwst;
      const az = this.sunlitAzimuth(this.spacecraft.jwstPos) + 1.22;
      this.rig.flyTo(
        { kind: 'target', get: () => this.spacecraft.jwstPos, az, el: 0.16, dist: spec.rideDist, minDist: spec.minDist, maxDist: 4, label: 'jwst' },
        3.6,
      );
    } else {
      const ll = this.latLonOfWorld(p.world());
      this.rig.flyTo({ kind: 'globe', lat: ll.lat, lon: ll.lon, dist: p.kind === 'aircraft' ? 1.25 : p.kind === 'launch' ? 1.24 : 1.75 });
    }
  }

  /** Compute a camera azimuth in the target's radial frame that lands on the sunlit 3/4 side. */
  private sunlitAzimuth(targetPos: Vector3) {
    const radial = targetPos.clone().normalize();
    if (radial.lengthSq() < 1e-6) return 0.78;
    const invQ = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), radial).invert();
    const sunLocal = this.sunDir.clone().applyQuaternion(invQ);
    const sunAz = Math.atan2(-sunLocal.z, sunLocal.x);
    return sunAz + 0.62; // ~35 deg off-Sun for crisp 3/4 key-light modeling and shadowed relief
  }

  // ----------------------------------------------------------- near space ----
  private deepHooks: DeepHooks = {
    now: () => clock.now(),
    selectFlyby: (des) => {
      const e = this.cis.flyby(des);
      if (e) this.select(this.cis.flybyPick(e));
    },
    selectCraft: (id) => {
      if (id === 'jwst') return this.select(this.jwstPick());
      const c = this.cis.craft(id);
      if (c) this.select(this.cis.craftPick(c));
    },
    selectL: (id) => this.select(this.cis.lPick(id)),
    overview: () => this.flyNearSpace(),
  };

  private deepDossier(p: Pick, live: (fn: () => void) => void) {
    if (p.kind === 'asteroid') return flybyDossier(p.data as FlybyEntry, this.deepHooks, live);
    if (p.kind === 'lpoint') return lpointDossier(p.data as LPointId, this.cis, this.deepHooks, live);
    return probeDossier(p.data as CraftEntry, this.cis, this.deepHooks, live);
  }

  /** Camera framing for a near-space object: the object in front, the Earth in the same frame for scale. */
  private deepView(p: Pick): View {
    const w = p.world();
    const r = Math.max(w.length(), 1);
    if (p.kind === 'lpoint') {
      // Wide enough for the spacecraft orbits around the point (SOHO's halo spans ~±650,000 km).
      return { kind: 'target', get: () => p.world(), az: this.sunlitAzimuth(w) + 1.3, el: 0.62, dist: 240, minDist: 4, maxDist: 900, label: p.id };
    }
    if (p.kind === 'probe') {
      return { kind: 'target', get: () => p.world(), az: this.sunlitAzimuth(w) + 1.3, el: 0.62, dist: 42, minDist: 0.5, maxDist: 900, label: p.id };
    }
    // Asteroid: looking back toward the Earth past the object; the trajectory and the Earth stay in frame.
    return { kind: 'target', get: () => p.world(), az: 0.7, el: 1.25, dist: MathUtils.clamp(r * 0.9, 6, 900), minDist: 0.05, maxDist: Math.max(60, r * 4), label: p.id };
  }

  /** Pull out to a view of the Moon's orbit, the Sun–Earth line with L1/L2 and this week's flybys. */
  flyNearSpace(dist = 900, dur = 4.6, keepSelection = false) {
    if (!keepSelection) {
      this.stopTour();
      if (this.selection) this.select(null, false);
    }
    // Look from ~35° above the equator, side-on to the Sun–Earth line so L1 and L2 spread across the screen.
    const Yv = new Vector3(0, 1, 0);
    const side = new Vector3().crossVectors(Yv, this.sunDir).normalize();
    const dir = side.multiplyScalar(Math.cos(35 * DEG)).addScaledVector(Yv, Math.sin(35 * DEG));
    const ll = this.latLonOfWorld(dir);
    this.rig.flyTo({ kind: 'globe', lat: ll.lat, lon: ll.lon, dist }, dur);
  }

  private flyHome() {
    this.stopTour();
    if (this.selection) this.select(null, false);
    const ss = subSolarPoint(clock.date());
    this.rig.flyTo({ kind: 'globe', lat: 16, lon: ss.lon + 58, dist: 3.4 }, 4.6);
  }

  /** JWST: JPL Horizons ephemeris when it covers the sim time, otherwise the modelled halo (and the dossier says why). */
  private updateJwst(now: number, date: Date) {
    const c = this.cis?.craft('jwst');
    if (c?.c.track) {
      precessionMatrix(date, this.precM);
      if (trackScene(c.c.track, now, this.spacecraft.jwstPos)) {
        this.spacecraft.jwstPos.applyMatrix4(this.precM);
        this.jwstModelWhy = null;
        return;
      }
    }
    jwstPosition(now, this.sunDir, this.spacecraft.jwstPos);
    const st = feeds.deep.status;
    this.jwstModelWhy =
      c?.c.track && c.c.coverage
        ? trd().outsideCoverage(utcDate(c.c.coverage[0]), utcDate(c.c.coverage[1]))
        : (c?.c.error ?? st.error ?? tr().metaLoading);
  }

  private lastDeepHud = '';
  private updateDeepHud() {
    const cam = this.R.camera;
    const camD = cam.position.length();
    const geoOpen = this.geoDock && !this.geoDock.el.hidden;
    const climateOpen = this.climateDock && !this.climateDock.el.hidden;
    const show = !this.skyMode && !geoOpen && !climateOpen && this.cis.visible && (camD > 5 || isDeep(this.selection));
    const d = trd();
    const far = camD > 40;
    const key = `${show}|${far}|${d.layer}`;
    if (key !== this.lastDeepHud) {
      this.lastDeepHud = key;
      this.deepHud.hidden = !show;
      this.deepBtn.replaceChildren(svgIcon(far ? ICONS.back : ICONS.layers, 14), h('span', {}, far ? d.backToEarth : d.nearSpace));
      this.deepBtn.title = far ? '' : d.nearSpaceTitle;
    }
    // The spacecraft models are enlarged for visibility: a km scale next to one would mislead, so no bar in close-ups.
    const focusD0 = this.rig.view.kind === 'target' ? cam.position.distanceTo(this.rig.look) : camD;
    this.scaleBar.hidden = focusD0 < 1.5;
    if (!show || this.scaleBar.hidden) return;
    // Scale bar: a round distance that spans 60–150 px at the distance of what we're looking at.
    const focusD = this.rig.view.kind === 'target' ? cam.position.distanceTo(this.rig.look) : camD;
    const pxPerUnit = innerHeight / 2 / Math.tan((cam.fov * DEG) / 2) / Math.max(focusD, 1e-3);
    const pxPerKm = pxPerUnit / EARTH_RADIUS_KM;
    const steps = [1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5, 2e5];
    const ldSteps = [1, 2, 5, 10, 20, 50, 100];
    let km: number;
    let txt: string;
    const ldPick = ldSteps.find((n) => n * LD_KM * pxPerKm >= 60);
    if (300_000 * pxPerKm < 150 && ldPick) {
      km = ldPick * LD_KM;
      txt = `${ldPick} LD · ${nf0.format(km)} km`;
    } else {
      km = steps.find((x) => x * pxPerKm >= 60) ?? steps[steps.length - 1];
      txt = `${nf0.format(km)} km`;
    }
    const bar = this.scaleBar.firstElementChild as HTMLElement;
    bar.style.width = `${Math.min(220, km * pxPerKm).toFixed(1)}px`;
    (this.scaleBar.lastElementChild as HTMLElement).textContent = txt;
  }

  /** Labels for Earth, L1/L2, SOHO/DSCOVR, LD rings, the Sun direction and the most relevant asteroids. */
  private deepLabels(place: (key: string, cls: string, world: Vector3, content: () => (HTMLElement | string)[]) => void) {
    const cis = this.cis;
    if (cis.fade < 0.25) return;
    const d = trd();
    const cam = this.R.camera.position;
    const camD = cam.length();
    const sel = this.selection;
    // Fixed labels, dropped when they'd sit on top of each other (wide zoom-outs squeeze L1–Earth–L2 together).
    const fixedTaken: { x: number; y: number }[] = [];
    const fixed = (key: string, cls: string, world: Vector3, minPx: number, content: () => (HTMLElement | string)[]) => {
      const sc = toScreen(world, this.ctx);
      if (!sc || fixedTaken.some((t) => Math.hypot(t.x - sc.x, t.y - sc.y) < minPx)) return;
      fixedTaken.push({ x: sc.x, y: sc.y });
      place(key, cls, world, content);
    };
    const wide = camD > 1300;
    fixed('d-L1', '.deep.lp', cis.l1.world, 40, () => [h('span.lt', {}, 'L1'), h('span.ls', {}, 'SOHO · DSCOVR')]);
    fixed('d-L2', '.deep.lp', cis.l2.world, 40, () => [h('span.lt', {}, 'L2'), h('span.ls', {}, 'JWST')]);
    if (camD > 30) fixed('d-earth', '.deep.earth', new Vector3(0, 0, 0), 60, () => [h('span.lt', {}, d.earth)]);
    if (!wide) fixed('d-sun', '.deep.sun', cis.l1.world.clone().multiplyScalar(1.6), 120, () => [h('span.ls', {}, `→ ${d.toSun}`)]);
    // Spacecraft names only when the L point is close enough to tell them apart.
    for (const c of cis.crafts) {
      if (!c.live || c.c.id === 'jwst') continue;
      const L = c.c.point === 'L1' ? cis.l1.world : cis.l2.world;
      if (cam.distanceTo(L) < 520 || sel?.id === c.c.id) place(`d-${c.c.id}`, '.deep.craft', c.world, () => [h('span.lt', {}, d.craftTitle[c.c.id])]);
    }
    // Ring labels on the side facing the camera.
    const pole = new Vector3(0, 1, 0).transformDirection(cis.frame);
    const toward = cam.clone().addScaledVector(pole, -cam.dot(pole));
    if (toward.lengthSq() > 1e-6) {
      toward.normalize().applyAxisAngle(pole, 0.5);
      for (const n of LD_RINGS) {
        const rr = (n * LD_KM) / EARTH_RADIUS_KM;
        const rel = rr / Math.max(camD, 1e-3);
        if (rel > 0.12 && rel < 1.8) place(`d-ring-${n}`, '.deep.ring', toward.clone().multiplyScalar(rr), () => [d.ldRing(n)]);
      }
    }
    // Asteroids: selected / hovered always; otherwise the closest flybys, decluttered on screen.
    const taken: { x: number; y: number }[] = [...fixedTaken];
    let shown = 0;
    for (const e of cis.flybys) {
      if (!e.live) continue;
      const id = `neo-${e.f.des}`;
      const must = sel?.id === id || cis.hoverId === id;
      const sc = toScreen(e.world, this.ctx);
      if (!sc) continue;
      if (!must && (shown >= 10 || taken.some((t) => Math.abs(t.x - sc.x) < 110 && Math.abs(t.y - sc.y) < 26))) continue;
      taken.push({ x: sc.x, y: sc.y });
      shown++;
      const ld = (e.f.distAu * AU_KM) / LD_KM;
      place(`d-${id}`, `.deep.neo${must ? '.sel' : ''}`, e.world, () => [h('span.lt', {}, e.f.name), h('span.ls', { style: `color:#${e.color.getHexString()}` }, `${fmtFixed(ld, 2)} LD`)]);
    }
  }

  toggleFollow(p: Pick) {
    if (this.following?.id === p.id) {
      this.following = null;
      const ll = this.latLonOfWorld(p.world());
      this.rig.flyTo({ kind: 'globe', lat: ll.lat, lon: ll.lon, dist: 2.2 }, 2.5);
      this.syncUrl('replace');
      return;
    }
    this.following = p;
    const w = p.world();
    const alt = Math.max(0.05, w.length() - 1);
    const spec = p.kind === 'satellite' ? MODEL_SPECS[modelForSatellite((p.data as SatState).meta)] : MODEL_SPECS.jwst;
    const az = this.sunlitAzimuth(w);
    this.rig.flyTo(
      { kind: 'target', get: () => p.world(), az, el: 0.26, dist: spec.rideDist, minDist: spec.minDist, maxDist: Math.max(6, alt * 1.5), label: p.id },
      3.0,
    );
    this.syncUrl('replace');
  }

  private latLonOfWorld(w: Vector3) {
    const theta = siderealAngle(clock.date());
    return localToLatLon(w.clone().applyAxisAngle(new Vector3(0, 1, 0), -theta));
  }

  flyToLatLon(lat: number, lon: number, dist = 1.8) {
    this.rig.flyTo({ kind: 'globe', lat, lon, dist });
  }

  // ---------------------------------------------------------------- tour ----
  private startTour() {
    const stops: { title: () => string; body: () => string; go: () => void; hold: number }[] = [];
    const iss = this.sats.metas.findIndex((m) => m.id === 25544);
    if (iss >= 0) {
      stops.push({
        title: () => tr().tourIssTitle,
        body: () => tr().tourIssBody(nf0.format((this.sats.worldOf(iss).length() - 1) * 6371), fmtFixed(this.sats.velocityOf(iss), 2)),
        go: () => {
          const p = this.satPick(iss);
          this.select(p, false);
          this.toggleFollow(p);
        },
        hold: 16,
      });
    }
    const day = this.quakes.quakes.filter((q) => Date.now() - q.time < 86400_000).sort((a, b) => b.mag - a.mag)[0];
    if (day) stops.push({ title: () => tr().quakeToastTitle(fmtFixed(day.mag, 1)), body: () => `${day.place} · ${ago(day.time)}`, go: () => this.selectQuake(day), hold: 11 });
    for (const st of this.events.events.filter((e) => e.category === 'severeStorms').slice(0, 2)) {
      const g = st.geometry[st.geometry.length - 1];
      stops.push({ title: () => st.title, body: () => tr().tourStormBody(String(g.magnitude ?? ''), g.unit ?? '', ago(Date.parse(g.date))), go: () => this.selectEvent(st), hold: 11 });
    }
    if (this.aurora.data) {
      const north = this.aurora.maxNorth >= this.aurora.maxSouth;
      const ss = subSolarPoint(clock.date());
      stops.push({
        title: () => tr().tourAuroraTitle(north),
        body: () => tr().tourAuroraBody(Math.max(this.aurora.maxNorth, this.aurora.maxSouth)),
        go: () => {
          this.select(null, false);
          this.rig.flyTo({ kind: 'globe', lat: north ? 58 : -60, lon: ss.lon + 180, dist: 1.9 }, 4);
        },
        hold: 12,
      });
    }
    const pad = this.launches.pads.slice().sort((a, b) => Date.parse(a.launches[0].net) - Date.parse(b.launches[0].net))[0];
    if (pad) stops.push({ title: () => launchTitle(pad.launches[0]), body: () => `${pad.launches[0].location}`, go: () => this.select(this.padPick(pad)), hold: 10 });
    stops.push({
      title: () => tr().tourSwarmTitle,
      body: () => tr().tourSwarmBody(nf0.format(this.sats.metas.length)),
      go: () => {
        this.select(null, false);
        this.rig.flyTo({ kind: 'globe', lat: 30, lon: subSolarPoint(clock.date()).lon + 75, dist: 4.6 }, 4);
      },
      hold: 10,
    });
    if (!stops.length) return;
    this.touring = true;
    this.tourBtn.setAttribute('aria-pressed', 'true');
    this.tourBtn.replaceChildren(svgIcon(ICONS.stop, 16));
    let i = 0;
    const next = () => {
      if (!this.touring) return;
      const s = stops[i % stops.length];
      this.following = null;
      s.go();
      this.toast(s.title(), s.body());
      i++;
      this.tourTimer = window.setTimeout(next, s.hold * 1000);
    };
    next();
  }

  private stopTour() {
    if (!this.touring) return;
    this.touring = false;
    clearTimeout(this.tourTimer);
    this.tourBtn.setAttribute('aria-pressed', 'false');
    this.tourBtn.replaceChildren(svgIcon(ICONS.tour, 16));
  }

  /** A failed chunk download is reported and forgotten, so the next attempt fetches it again. */
  private chunkFailed(what: string, reset: () => void) {
    return (e: Error) => {
      reset();
      console.error(`[chunk] ${what} failed to load`, e);
      this.toast(tr().fatalStart(`${what}: ${e.message}`), '');
      throw e;
    };
  }

  /** Load the Lessons & Quiz chunk on first use and mount its workspace. */
  ensureStudio(): Promise<StudioController> {
    this.studioP ??= import('./studio/controller').then(({ StudioController }) => {
      const st = new StudioController({
        rig: this.rig,
        overlay: this.studioOverlay,
        sats: this.sats,
        quakes: this.quakes,
        tectonics: this.tectonics,
        events: this.events,
        graticule: this.graticule,
        timezones: this.timezones,
        seasons: this.seasons,
        measure: this.measure,
        physio: this.physio,
        climate: this.climate,
        human: this.human,
        setCloudsVisible: (on) => {
          this.cloudsUserOff = !on;
          this.earth.setCloudsVisible(on);
        },
        getCloudsVisible: () => this.earth.cloudsOn,
        setInterior: (on) => this.toggleInterior(on),
        setGeoTool: (tab, on, showDock = true) => this.toggleGeoTool(tab, on, showDock),
        setClimateLayer: (tab, on, showDock = true) => this.toggleClimateLayer(tab, on, showDock),
        setPhysioLayers: (on, openTab = false) => this.setPhysioLayers(on, openTab),
        setHumanLayer: (k, on) => this.toggleHumanLayer(k, on),
        geoState: () => this.geoLayerState(),
      collapseDocks: () => {
          if (this.geoDock && !this.geoDock.el.hidden) {
            this.geoDock.collapsed = true;
            this.geoDock.render();
          }
          if (this.climateDock && !this.climateDock.el.hidden) {
            this.climateDock.collapsed = true;
            this.climateDock.render();
          }
        },
        clearSelection: () => this.select(null, false),
        selectPick: (p, fly = false) => this.select(p, fly),
        refreshRail: () => this.refreshRail(),
        onStateChange: () => {
          this.R.renderer.domElement.classList.toggle('quiz-aim', st.awaitingQuizClick);
          this.refreshRail();
        },
        onUrlChange: (mode) => this.syncUrl(mode),
        ensureSolarStage: () => this.ensureSolarStage(),
        releaseSolarStage: () => this.releaseSolarStage(),
        getSolarStage: () => (this.solarHosted ? this.solar : null),
      });
      this.ui.append(st.el);
      this.watchUiBlockers([...st.el.children] as HTMLElement[]);
      this.studio = st;
      return st;
    }, this.chunkFailed('Lessons & Quiz', () => (this.studioP = null)));
    return this.studioP;
  }

  private ensureBroadcast(): Promise<BroadcastDirector> {
    this.broadcastP ??= import('./ui/broadcast').then(({ BroadcastDirector }) => {
      const b = new BroadcastDirector({
        rig: this.rig,
        sats: this.sats,
        quakes: this.quakes,
        events: this.events,
        aurora: this.aurora,
        getSunDir: () => this.sunDir,
        getCloudsVisible: () => this.earth.cloudsOn,
        setCloudsVisible: (v) => this.earth.setCloudsVisible(v),
        latLonOfWorld: (w) => this.latLonOfWorld(w),
        sunlitAzimuth: (p) => this.sunlitAzimuth(p),
        setBroadcastSatIndex: (idx) => {
          this.broadcastSatIndex = idx;
        },
        setHighlights: ({ quakeId = null, eventId = null, satIndex = -1 }) => {
          this.quakes.select(quakeId);
          this.events.select(eventId);
          this.sats.select(satIndex);
        },
        isSoundOn: () => this.soundBtn.getAttribute('aria-pressed') === 'true',
        toggleSound: this.toggleSound,
        openSnapshotMenu: (anchor) => void this.ensureSnapshot().then((sn) => sn.toggleMenu(anchor)),
        onStateChange: (active) => {
          this.broadcastBtn.setAttribute('aria-pressed', String(active));
          if (active) {
            this.chromeWasHidden = this.ui.style.opacity === '0';
            this.sources.classList.remove('open');
            this.snapshot?.close();
            document.body.classList.remove('show-rail');
            this.ui.style.opacity = '';
            this.ui.style.pointerEvents = '';
            this.labelsEl.style.opacity = '';
            this.tooltip.classList.remove('on');
          } else {
            if (this.chromeWasHidden) {
              this.ui.style.opacity = '0';
              this.ui.style.pointerEvents = 'none';
              this.labelsEl.style.opacity = '0';
              this.chromeWasHidden = false;
            }
            this.refreshRail();
          }
        },
      });
      this.ui.append(b.el);
      this.broadcast = b;
      return b;
    }, this.chunkFailed('Mission Broadcast', () => (this.broadcastP = null)));
    return this.broadcastP;
  }

  private ensureSnapshot(): Promise<SnapshotController> {
    this.snapshotP ??= import('./ui/snapshot').then(({ SnapshotController }) => {
      const sn = new SnapshotController({
        captureCanvas: (scale) => this.R.captureFrame(this.ctx.t, scale, (pr) => this.setShaderPixelRatio(pr)),
        getCaptureSize: (scale) => this.R.captureDimensions(scale),
        getTelemetry: () => this.getSnapshotTelemetry(),
        toast: (title, body) => this.toast(title, body),
        tickSound: () => sound.tick(),
      });
      this.ui.append(sn.menu);
      document.body.append(sn.flashEl);
      this.snapshot = sn;
      return sn;
    }, this.chunkFailed('Snapshot', () => (this.snapshotP = null)));
    return this.snapshotP;
  }

  startBroadcast(stopId?: string) {
    this.broadcastWanted = true;
    return this.ensureBroadcast().then((b) => {
      // Cancelled (second B / Esc) while the chunk was still loading.
      if (b.active || !this.broadcastWanted) return;
      this.stopTour();
      if (this.skyMode) this.exitSky(false);
      this.following = null;
      this.selection = null;
      b.start(stopId);
    });
  }

  toggleBroadcast() {
    if (this.broadcast?.active) {
      this.broadcast.stop();
      return;
    }
    if (this.broadcastP && !this.broadcast && this.broadcastWanted) {
      this.broadcastWanted = false; // still loading: a second press cancels
      return;
    }
    this.startBroadcast().catch(() => {}); // failure already reported by chunkFailed
  }

  private setShaderPixelRatio(pr: number) {
    this.R.scene.traverse((obj: any) => {
      const m = obj?.material;
      if (m instanceof ShaderMaterial && m.uniforms) {
        if (m.uniforms.uPixelRatio) m.uniforms.uPixelRatio.value = pr;
        if (m.uniforms.pixelRatio) m.uniforms.pixelRatio.value = pr;
      }
    });
  }

  private getSnapshotTelemetry(): SnapshotTelemetry {
    const sb = trb();
    const s = tr();
    const d = trd();
    const now = clock.now();
    const live = clock.live;
    const statusTag = live
      ? sb.brandTagLive
      : clock.rate === 0
        ? sb.brandTagPaused
        : sb.brandTagReplay;

    // 1. Active Mission Broadcast stop
    const bc = this.broadcast?.currentInfo();
    if (bc) {
      return {
        title: bc.title,
        coords: bc.coords,
        metric: bc.altOrDist,
        source: bc.source,
        timestampMs: now,
        statusTag,
        live,
        slug: bc.id,
      };
    }

    // 2. Ground Sky Watch mode
    if (this.skyMode && this.watch.place) {
      const p = this.watch.place;
      const view = this.rig.view;
      const metric = view.kind === 'ground' ? `${compassPoint(view.az / DEG, true)} · ${(view.el / DEG).toFixed(0)}°` : undefined;
      return {
        title: sb.snapFocusSky(this.watch.label()),
        coords: latLon(p.lat, p.lon),
        metric,
        source: 'SGP4 · ASTRONOMY-ENGINE',
        timestampMs: now,
        statusTag,
        live,
        slug: 'sky-watch',
      };
    }

    // 3. Active selection dossier
    const sel = this.selection;
    if (sel) {
      if (sel.kind === 'satellite') {
        const { meta, index } = sel.data as SatState;
        const w = this.sats.worldOf(index);
        const ll = this.latLonOfWorld(w);
        const alt = Math.max(0, (w.length() - 1) * EARTH_RADIUS_KM);
        return {
          title: titleCase(meta.name),
          coords: latLon(ll.lat, ll.lon),
          metric: `${sb.snapAltLabel} ${nf0.format(alt)} km · ${fmtFixed(this.sats.velocityOf(index), 2)} km/s`,
          source: 'CELESTRAK SGP4',
          timestampMs: now,
          statusTag,
          live,
          slug: meta.name,
        };
      }
      if (sel.kind === 'quake') {
        const q = sel.data as Quake;
        return {
          title: `M${fmtFixed(q.mag, 1)} — ${q.place || s.unknownLocation}`,
          coords: latLon(q.lat, q.lon),
          metric: s.kmDeep(nf0.format(q.depth)),
          source: 'USGS SEISMIC',
          timestampMs: now,
          statusTag,
          live,
          slug: `quake-m${q.mag.toFixed(1)}`,
        };
      }
      if (sel.kind === 'event') {
        const e = sel.data as EonetEvent;
        const g = e.geometry[e.geometry.length - 1];
        return {
          title: e.title,
          coords: latLon(g.lat, g.lon),
          metric: eventCategoryLabel(e.category, e.categoryTitle),
          source: 'NASA EONET',
          timestampMs: now,
          statusTag,
          live,
          slug: e.category,
        };
      }
      if (sel.kind === 'launch') {
        const pad = sel.data as PadGroup;
        const l = pad.launches[0];
        return {
          title: launchTitle(l),
          coords: latLon(pad.lat, pad.lon),
          metric: l.location,
          source: 'LAUNCH LIBRARY 2',
          timestampMs: now,
          statusTag,
          live,
          slug: 'launch',
        };
      }
      if (sel.kind === 'moon') {
        const m = moonState(clock.date());
        return {
          title: s.theMoon,
          coords: `${sb.snapDistLabel} ${nf0.format(m.distanceKm)} km`,
          metric: `${Math.round(m.fraction * 100)}%`,
          source: 'NASA LRO · EPHEMERIS',
          timestampMs: now,
          statusTag,
          live,
          slug: 'moon',
        };
      }
      if (sel.kind === 'jwst') {
        const km = this.spacecraft.jwstPos.length() * EARTH_RADIUS_KM;
        return {
          title: s.jwstTitle,
          coords: `${sb.snapDistLabel} ${nf0.format(km)} km`,
          metric: s.jwstOrbitVal,
          source: 'JPL HORIZONS · L2',
          timestampMs: now,
          statusTag,
          live,
          slug: 'jwst',
        };
      }
      if (sel.kind === 'asteroid') {
        const e = sel.data as FlybyEntry;
        const ld = (e.f.distAu * AU_KM) / LD_KM;
        return {
          title: e.f.name,
          coords: `${fmtFixed(ld, 2)} LD · ${fmtFixed(e.f.vRel, 1)} km/s`,
          source: 'NASA JPL HORIZONS',
          timestampMs: now,
          statusTag,
          live,
          slug: e.f.des,
        };
      }
      if (sel.kind === 'lpoint') {
        const L = sel.id === 'L1' ? this.cis.l1 : this.cis.l2;
        return {
          title: sel.id === 'L1' ? d.l1Title : d.l2Title,
          coords: `${nf0.format(L.km)} km · ${fmtFixed((L.km / LD_KM), 2)} LD`,
          source: 'CR3BP · JPL HORIZONS',
          timestampMs: now,
          statusTag,
          live,
          slug: sel.id,
        };
      }
      if (sel.kind === 'probe') {
        const c = sel.data as CraftEntry;
        return {
          title: d.craftTitle[c.c.id],
          coords: `${c.c.point} · ${nf0.format(c.world.length() * EARTH_RADIUS_KM)} km`,
          source: 'NASA JPL HORIZONS',
          timestampMs: now,
          statusTag,
          live,
          slug: c.c.id,
        };
      }
      if (sel.kind === 'place' && this.watch.place) {
        return {
          title: this.watch.label(),
          coords: latLon(this.watch.place.lat, this.watch.place.lon),
          source: 'ORBITAL ATLAS · SKY WATCH',
          timestampMs: now,
          statusTag,
          live,
          slug: 'observer',
        };
      }
      if (sel.kind === 'climate' && this.climate.probe) {
        const cp = this.climate.probe;
        const tC = cp.api?.current?.temperatureC;
        return {
          title: cp.placeName || latLon(cp.lat, cp.lon),
          coords: latLon(cp.lat, cp.lon),
          metric: [cp.koppen?.code, tC != null ? `${fmtFixed(tC, 1)}°C` : null].filter(Boolean).join(' · ') || undefined,
          source: 'OPEN-METEO · BECK 2023 · RESOLVE 2017',
          timestampMs: now,
          statusTag,
          live,
          slug: 'climate',
        };
      }
      if (sel.kind === 'aircraft') {
        const { row } = sel.data as { row: any[] };
        return {
          title: String(row[1] || row[0]),
          coords: latLon(row[4], row[3]),
          metric: `${nf0.format(row[5])} m`,
          source: 'OPENSKY NETWORK',
          timestampMs: now,
          statusTag,
          live,
          slug: 'aircraft',
        };
      }
    }

    // 4. Default camera framing (Near Space vs Earth orbital view)
    const camPos = this.R.camera.position;
    const camD = camPos.length();
    if (camD > 20) {
      const km = camD * EARTH_RADIUS_KM;
      return {
        title: sb.snapFocusNearSpace,
        coords: `${sb.snapDistLabel} ${fmtFixed((km / LD_KM), 2)} LD · ${nf0.format(km)} km`,
        source: 'JPL HORIZONS · EPHEMERIS',
        timestampMs: now,
        statusTag,
        live,
        slug: 'near-space',
      };
    }
    const ll = nadirLatLonOf(camPos, this.rig.earthAngle);
    const altKm = Math.max(0, (camD - 1) * EARTH_RADIUS_KM);
    return {
      title: sb.snapFocusEarth,
      coords: latLon(ll.lat, ll.lon),
      metric: `${sb.snapAltLabel} ${nf0.format(altKm)} km`,
      source: sb.snapSourceDefault,
      timestampMs: now,
      statusTag,
      live,
      slug: 'earth',
    };
  }

  // --------------------------------------------------------------- input ----
  private bindInput() {
    const canvas = this.R.renderer.domElement;
    this.rig.onUserInput = () => {
      if (this.touring) this.stopTour();
      if (this.broadcast?.active) this.broadcast.onUserInteract();
      if (this.following && this.rig.view.kind !== 'target') this.following = null;
    };
    this.rig.onClick = (x, y) => {
      if (this.broadcast?.active) return;
      if (this.skyMode) {
        const hit = this.pickAt(x, y, 16);
        if (hit?.kind === 'satellite') this.select(hit, false);
        return;
      }
      // 3D Map Quiz captures globe surface clicks directly so nothing steals or spoils answers
      if (this.studio?.awaitingQuizClick) {
        const ll = this.surfaceAt(x, y);
        if (ll) this.studio.handleQuizClick(ll.lat, ll.lon);
        return;
      }
      // Interior cutaway: the cut faces take the click first.
      if (this.physio.interior.active) {
        const ih = this.physio.interior.pick(this.rayAt(x, y), this.ctx.earthMatrix);
        if (ih) {
          this.select(this.physio.interiorPick(ih.layer), false);
          return;
        }
      }
      // Interactive Geography tools capture globe surface clicks directly so 15k satellites don't steal clicks
      if (!this.geoDock.el.hidden && !this.geoDock.collapsed) {
        const tab = this.geoDock.activeTab;
        if (tab === 'measure' && this.measure.visible) {
          const ll = this.surfaceAt(x, y);
          if (ll) {
            this.measure.addPoint(ll.lat, ll.lon);
            sound.tick();
            this.refreshRail();
            return;
          }
        }
        if (tab === 'timezones' && this.timezones.visible) {
          const ll = this.surfaceAt(x, y);
          if (ll) {
            this.timezones.selectPoint(ll.lat, ll.lon);
            sound.tick();
            return;
          }
        }
        if (tab === 'seasons' && this.seasons.visible) {
          const ll = this.surfaceAt(x, y);
          if (ll) {
            this.seasons.setCustomPoint(ll.lat, ll.lon);
            sound.tick();
            return;
          }
        }
      }
      // Compare mode: clicks on the globe fill the empty slot (country under the cursor / nearest city).
      if (this.human.compareOpen && (!this.human.compare.a || !this.human.compare.b)) {
        const ll = this.surfaceAt(x, y);
        const it = ll ? this.compareItemAt(ll.lat, ll.lon) : null;
        if (it) {
          this.human.addCompare(it);
          sound.tick();
          return;
        }
      }
      // Explicit Climate Probe mode or open Climate Dock captures globe clicks directly so 15k satellites don't steal clicks
      if (this.climate.probeMode || (this.climateDock && !this.climateDock.el.hidden && !this.climateDock.collapsed)) {
        const ll = this.surfaceAt(x, y);
        if (ll) {
          void this.probeClimatePoint(ll.lat, ll.lon, undefined, false);
          return;
        }
      }
      const now = performance.now();
      const dbl = now - this.lastClick.t < 400 && Math.hypot(x - this.lastClick.x, y - this.lastClick.y) < 16;
      this.lastClick = { t: dbl ? 0 : now, x, y };
      if (dbl) {
        const ll = this.surfaceAt(x, y);
        if (ll) {
          this.setPlace({ name: null, sub: null, lat: ll.lat, lon: ll.lon, elevM: 0, timezone: null, source: 'click' });
          return;
        }
      }
      let hit = this.pickAt(x, y, 14);
      // With the political map on, a click on a country beats a satellite flying over it.
      if (hit?.kind === 'satellite' && this.human.political.visible) {
        const sll = this.surfaceAt(x, y);
        const sc = sll ? this.human.countryAt(sll.lat, sll.lon) : null;
        if (sc) hit = this.human.countryPick(sc);
      }
      if (hit) {
        if (hit.kind === 'satellite') this.select(hit, false);
        else this.select(hit);
        return;
      }
      // Political map: the country under the cursor
      if (this.human.political.visible) {
        const pll = this.surfaceAt(x, y);
        const pc = pll ? this.human.countryAt(pll.lat, pll.lon) : null;
        if (pc) {
          this.select(this.human.countryPick(pc), false);
          return;
        }
      }
      // Open water of a great lake
      const wll = this.physio.hydro.visible ? this.surfaceAt(x, y) : null;
      const lake = wll ? this.physio.hydro.lakeAt(wll.lat, wll.lon) : null;
      if (lake) {
        this.select(this.physio.hydro.lakePick(lake), false);
        return;
      }
      // Single click anywhere on Earth probes live weather + 12-month climatogram when idle, probing, or viewing climate layers
      const cll = this.surfaceAt(x, y);
      if (cll && (!this.selection || this.selection.kind === 'climate' || this.climate.anyOverlayVisible)) {
        void this.probeClimatePoint(cll.lat, cll.lon, undefined, false);
        return;
      }
      if (this.selection) this.select(null, false);
    };
    this.rig.onHover = (x, y) => {
      if (this.broadcast?.active) return;
      if (this.studio?.hideAnswerLabels) {
        this.human.political.setHover(0);
        this.tooltip.classList.remove('on');
        canvas.classList.remove('pointing');
        return;
      }
      const now = performance.now();
      if (now - this.lastHover < 40) return;
      this.lastHover = now;
      let hit = this.pickAt(x, y, 10);
      if (this.physio.interior.active) {
        const ih = this.physio.interior.pick(this.rayAt(x, y), this.ctx.earthMatrix);
        this.physio.interior.hover(ih?.layer ?? null);
        if (ih) hit = this.physio.interiorPick(ih.layer);
      }
      this.physio.hover(hit);
      this.human.cities.hover(hit?.kind === 'city' ? (hit.data as City).id : null);
      this.human.cables.hover(hit?.kind === 'cable' ? (hit.data as Cable).id : null);
      this.human.trade.hover(
        hit?.kind === 'trade' ? (hit.data as { kind: 'corridor' | 'choke' }).kind : null,
        hit?.kind === 'trade' ? (hit.data as { item: { id: string } }).item.id : null,
      );
      if (this.human.political.visible && (!hit || hit.kind === 'satellite')) {
        const hll = this.surfaceAt(x, y);
        const hc = hll ? this.human.countryAt(hll.lat, hll.lon) : null;
        this.human.political.setHover(hc?.i ?? 0);
        if (hc) hit = this.human.countryPick(hc);
      } else this.human.political.setHover(0);
      this.sats.hover(hit?.kind === 'satellite' ? (hit.data as SatState).index : -1);
      this.cis.hoverId = hit?.kind === 'asteroid' ? hit.id : null;
      canvas.classList.toggle('pointing', !!hit);
      if (hit) {
        this.tooltip.replaceChildren(...this.tooltipFor(hit));
        this.tooltip.style.left = `${x}px`;
        this.tooltip.style.top = `${y}px`;
        this.tooltip.classList.add('on');
      } else this.tooltip.classList.remove('on');
    };
    canvas.addEventListener('pointerdown', () => canvas.classList.add('grabbing'));
    window.addEventListener('pointerup', () => canvas.classList.remove('grabbing'));
    canvas.addEventListener('pointerleave', () => this.tooltip.classList.remove('on'));

    window.addEventListener('keydown', (e) => {
      this.tooltip.classList.remove('on');
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTextInputTarget(e.target)) return;
      const k = e.key.toLowerCase();
      const onControl = isInteractiveTarget(e.target);
      // Never intercept Space or Enter when focus is on a button/link/tab so native activation works cleanly.
      if ((k === ' ' || k === 'enter') && onControl) return;
      if (this.mode === 'solar') {
        // Earth shortcuts (search, Broadcast, snapshot, tour...) don't apply here; sound and hide-chrome do.
        if (this.solar?.handleKey(e)) return;
        if (k === 'm') this.soundBtn.click();
        else if (k === 'h') this.toggleChrome();
        return;
      }
      if (!this.broadcast?.active && this.studio?.handleKeydown(e)) return;
      if (this.solarHosted || this.studio?.usesSolarStage) {
        // Block Earth-only shortcuts (Broadcast, tour, search, layers) while a Solar lesson/quiz is active
        if (k === 'm') this.soundBtn.click();
        else if (k === 'h' && !this.studio?.quizActive) this.toggleChrome();
        return;
      }
      if (k === '/') {
        if (this.broadcast?.active) return;
        e.preventDefault();
        (document.querySelector('.search input') as HTMLInputElement)?.focus();
      } else if (k === 'escape') {
        if (this.snapshot?.isOpen) {
          this.snapshot.close(true);
          return;
        }
        this.broadcastWanted = false; // also cancels a Broadcast whose chunk is still loading
        if (this.broadcast?.active) {
          this.broadcast.stop();
          return;
        }
        if (this.sources.classList.contains('open')) {
          this.setSourcesOpen(false);
          return;
        }
        this.stopTour();
        if (this.skyMode) {
          this.exitSky();
          return;
        }
        if (this.physio.interior.active && !this.physio.interior.closing) {
          this.toggleInterior(false);
          return;
        }
        if (this.following) this.toggleFollow(this.following);
        else this.select(null, false);
      } else if (k === 'b') this.toggleBroadcast();
      else if (k === 'p') {
        e.preventDefault();
        const mode = e.shiftKey ? 'clean' : 'poster';
        void this.ensureSnapshot().then((sn) => sn.capture(mode));
      } else if (k === 'f' && this.broadcast?.active) {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
        else void document.documentElement.requestFullscreen?.().catch(() => {});
      } else if (k === 'arrowright' && this.broadcast?.active) {
        e.preventDefault();
        this.broadcast.step(1);
      } else if (k === 'arrowleft' && this.broadcast?.active) {
        e.preventDefault();
        this.broadcast.step(-1);
      } else if (k === 'l') clock.goLive();
      else if (k === 't') this.tourBtn.click();
      else if (k === 'd' && this.mode !== 'space') this.setAtlasLight(!this.atlasLightOn);
      else if (k === 'm') this.soundBtn.click();
      else if (k === 'h' && !this.broadcast?.active) this.toggleChrome();
      else if (k === ' ') {
        e.preventDefault();
        if (this.broadcast?.active) this.broadcast.togglePause();
        else clock.setRate(clock.rate === 0 ? 1 : 0);
      } else if (k >= '0' && k <= '9' && !this.broadcast?.active) {
        const btns = this.rail.querySelectorAll<HTMLButtonElement>(':scope > button.layer');
        btns[k === '0' ? btns.length - 1 : Number(k) - 1]?.click();
      } else if (k === 'q') this.rig.rotateBy(-15);
      else if (k === 'e') this.rig.rotateBy(15);
      else if (k === '+' || k === '=') this.rig.zoomBy(0.8);
      else if (k === '-') this.rig.zoomBy(1.25);
    });
  }

  private pickAt(x: number, y: number, maxPx: number): Pick | null {
    let best: { pick: Pick; px: number } | null = null;
    // From near space the Earth is a few pixels wide: its satellites, quakes and pads would steal every click.
    const nearEarth = this.R.camera.position.length() < 30;
    for (const l of nearEarth ? this.layers : []) {
      const r = l.pick?.(x, y, this.ctx, maxPx);
      if (r && (!best || r.px < best.px)) best = r;
    }
    // The Moon is a disc: pick within its apparent radius.
    const ms = toScreen(this.moonPos, this.ctx);
    if (ms) {
      const d = Math.hypot(ms.x - x, ms.y - y);
      const rPx = (Moon.RADIUS / this.moonPos.distanceTo(this.R.camera.position)) * (innerHeight / 2) / Math.tan((this.R.camera.fov * DEG) / 2);
      if (d < Math.max(rPx, 8) && (!best || d - rPx < best.px)) best = { pick: this.moonPick(), px: d - rPx };
    }
    // Near space: asteroid flybys, L1/L2, SOHO/DSCOVR
    if (!this.skyMode) {
      const r = this.cis.pick(x, y, this.ctx, maxPx);
      if (r && (!best || r.px < best.px)) best = r;
    }
    // JWST at Sun-Earth L2
    if (!this.skyMode && this.spacecraft) {
      const js = toScreen(this.spacecraft.jwstPos, this.ctx);
      if (js) {
        const d = Math.hypot(js.x - x, js.y - y) - 6;
        if (d < maxPx && (!best || d < best.px)) best = { pick: this.jwstPick(), px: d };
      }
    }
    // Sky-watch pin
    if (this.watch.place && !this.skyMode) {
      const ps = toScreen(this.placePick().world(), this.ctx);
      if (ps) {
        const d = Math.hypot(ps.x - x, ps.y - y) - 6;
        if (d < maxPx && (!best || d < best.px)) best = { pick: this.placePick(), px: d };
      }
    }
    return best?.pick ?? null;
  }

  private tooltipFor(p: Pick): (HTMLElement | string)[] {
    const s = tr();
    if (p.kind === 'satellite') {
      const { meta, index } = p.data as SatState;
      const alt = (this.sats.worldOf(index).length() - 1) * 6371;
      const grp = SAT_GROUPS.find((g) => g.cats.includes(meta.cat))!;
      return [h('div.tt', {}, meta.name), h('div.dim.num', {}, `${satGroupLabel(grp.id, grp.label)} · ${nf0.format(alt)} km`)];
    }
    if (p.kind === 'quake') {
      const q = p.data as Quake;
      return [h('div.tt', {}, `M${fmtFixed(q.mag, 1)} · ${q.place ?? ''}`), h('div.dim', {}, `${ago(q.time)} · ${s.kmDeep(nf0.format(q.depth))}`)];
    }
    if (p.kind === 'event') {
      const e = p.data as EonetEvent;
      return [h('div.tt', {}, e.title), h('div.dim', {}, `${eventCategoryLabel(e.category, e.categoryTitle)} · ${ago(Date.parse(e.geometry[e.geometry.length - 1].date))}`)];
    }
    if (p.kind === 'launch') {
      const pad = p.data as PadGroup;
      const l = pad.launches[0];
      return [h('div.tt', {}, launchTitle(l)), h('div.dim', {}, `${l.location} · ${ago(Date.parse(l.net))}`)];
    }
    if (p.kind === 'aircraft') {
      const { row } = p.data as { row: any[] };
      return [h('div.tt', {}, row[1] || row[0]), h('div.dim.num', {}, `${row[2]} · ${nf0.format(row[5])} m · ${s.unitKmh(nf0.format(row[6] * 3.6))}`)];
    }
    if (p.kind === 'place') return [h('div.tt', {}, this.watch.label()), h('div.dim', {}, trs().observerPinTitle)];
    if (p.kind === 'physio') {
      const it = p.data as PhysioItem;
      const hl = headline(it);
      return [h('div.tt', {}, it.item.name[getLang()]), h('div.dim.num', {}, hl ? `${kindLabel(it)} · ${hl}` : kindLabel(it))];
    }
    if (p.kind === 'country' || p.kind === 'city' || p.kind === 'cable' || p.kind === 'trade') return this.humanTooltip(p);
    if (p.kind === 'interior') {
      const l = INTERIOR.find((x) => x.id === p.data)!;
      return [h('div.tt', {}, l.name[getLang()]), h('div.dim.num', {}, `${l.top}–${l.bottom} km · ${l.state[getLang()]}`)];
    }
    if (p.kind === 'moon') {
      const m = moonState(clock.date());
      return [h('div.tt', {}, s.theMoon), h('div.dim.num', {}, s.moonAway(nf0.format(m.distanceKm)))];
    }
    if (p.kind === 'asteroid') {
      const e = p.data as FlybyEntry;
      const ld = (e.f.distAu * AU_KM) / LD_KM;
      return [h('div.tt', {}, e.f.name), h('div.dim.num', {}, `${trd().caTitle}: ${fmtFixed(ld, 2)} LD · ${utcDate(e.f.ca)} · ${fmtFixed(e.f.vRel, 1)} km/s`)];
    }
    if (p.kind === 'lpoint') {
      const L = p.id === 'L1' ? this.cis.l1 : this.cis.l2;
      return [h('div.tt', {}, p.id === 'L1' ? trd().l1Title : trd().l2Title), h('div.dim.num', {}, `${nf0.format(L.km)} km · ${fmtFixed((L.km / LD_KM), 2)} LD`)];
    }
    if (p.kind === 'probe') {
      const c = p.data as CraftEntry;
      return [h('div.tt', {}, trd().craftTitle[c.c.id]), h('div.dim.num', {}, `${c.c.point} · ${nf0.format(c.world.length() * EARTH_RADIUS_KM)} km`)];
    }
    if (p.kind === 'jwst') {
      return [h('div.tt', {}, s.jwstTitle), h('div.dim.num', {}, `${s.jwstOrbitVal} · ${nf0.format(this.spacecraft.jwstPos.length() * EARTH_RADIUS_KM)} km`)];
    }
    return [];
  }

  // ---------------------------------------------------------------- labels ----
  /** Last transform written to each pooled label. */
  private labelTf = new WeakMap<HTMLElement, string>();
  private label(key: string, cls: string, html: () => (HTMLElement | string)[]) {
    let el = this.labelPool.get(key);
    if (!el) {
      el = h(`div.label${cls}`, { 'data-k': key });
      el.append(...html());
      this.labelsEl.append(el);
      this.labelPool.set(key, el);
    }
    return el;
  }

  private updateLabels() {
    const used = new Set<string>();
    if (this.broadcast?.active) {
      this.pruneLabels(used);
      return;
    }
    // Every placed label reserves its screen box. Geography labels come from several layers (countries, landforms,
    // cities, chokepoints, grid, lessons…) that each declutter only among themselves: `declutter` drops one that
    // would land on a label already placed, and any that would sit under the UI chrome (translucent panels).
    type Box = { x0: number; y0: number; x1: number; y1: number };
    const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
    // Placed boxes bucketed in a 96-px screen grid: a declutter test looks at its own cells only (it scanned every
    // placed box, O(n²) per frame with hundreds of city / country / landform labels).
    const grid = new Map<number, Box[]>();
    const cells = (b: Box, fn: (k: number) => boolean | void) => {
      for (let cx = Math.floor(b.x0 / 96); cx <= Math.floor(b.x1 / 96); cx++)
        for (let cy = Math.floor(b.y0 / 96); cy <= Math.floor(b.y1 / 96); cy++) if (fn((cx + 4096) * 8192 + cy + 4096)) return true;
      return false;
    };
    const hits = (b: Box) => cells(b, (k) => grid.get(k)?.some((q) => overlaps(q, b)));
    const reserve = (b: Box) =>
      void cells(b, (k) => {
        const l = grid.get(k);
        if (l) l.push(b);
        else grid.set(k, [b]);
      });
    /** Placed labels in priority order (a box guessed from the text until the label has been measured). */
    const placed: { key: string; cls: string; el: HTMLElement; box: Box; sx: number; sy: number; declutter: boolean; fresh: boolean }[] = [];
    const place = (key: string, cls: string, world: Vector3, content: () => (HTMLElement | string)[], text?: string, declutter = false) => {
      const s = toScreen(world, this.ctx);
      if (!s) return;
      const sz = this.labelSize.get(key);
      const known = sz && (text === undefined || sz.text === text);
      const w = known ? sz.w : (text ?? '').length * 7 + 14;
      const ht = known ? sz.h : 32; // one line + the default pin gap, until measured
      const box = { x0: s.x - w / 2, y0: s.y - ht, x1: s.x + w / 2, y1: s.y };
      if (this.uiBlockers.some((r) => box.x0 < r.right && box.x1 > r.left && box.y0 < r.bottom && box.y1 > r.top)) return;
      if (declutter && hits(box)) return;
      reserve(box);
      // A label re-created after being pruned may carry another class (e.g. `.sel`, larger type): measure it again.
      const isNew = !this.labelPool.has(key);
      const el = this.label(key, cls, content);
      // Only write a transform that changed: unchanged labels (camera at rest) cost no style recalculation.
      const tf = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
      if (this.labelTf.get(el) !== tf) {
        el.style.transform = tf;
        this.labelTf.set(el, tf);
      }
      used.add(key);
      // A label re-created after being pruned (it left the screen during a drag) keeps its measured size when its class
      // and text are unchanged: re-measuring every returning label forced a layout per frame while dragging.
      const remeasure = !known || (isNew && (sz.cls !== cls || sz.text !== el.textContent));
      placed.push({ key, cls, el, box, sx: s.x, sy: s.y, declutter, fresh: remeasure });
    };
    const finish = () => {
      // Measure new / re-texted labels once, after all writes (one layout read).
      if (placed.some((p) => p.fresh)) {
        for (const p of placed) {
          if (!p.fresh) continue;
          const w = p.el.offsetWidth;
          const ht = p.el.offsetHeight;
          this.labelSize.set(p.key, { text: p.el.textContent ?? '', cls: p.cls, w, h: ht });
          p.box = { x0: p.sx - w / 2, y0: p.sy - ht, x1: p.sx + w / 2, y1: p.sy };
        }
        // A guessed size may have let a label through: re-check this frame with the real sizes, in priority order.
        const kept: Box[] = [];
        for (const p of placed) {
          const blocked = this.uiBlockers.some((r) => p.box.x0 < r.right && p.box.x1 > r.left && p.box.y0 < r.bottom && p.box.y1 > r.top);
          if ((p.declutter && kept.some((q) => overlaps(q, p.box))) || (p.fresh && blocked)) used.delete(p.key);
          else kept.push(p.box);
        }
      }
      this.pruneLabels(used);
    };
    if (this.skyMode) return this.updateSkyLabels(used, place);
    // During an unanswered 3D Map Quiz question, hide globe place/country labels so answers aren't given away
    if (this.studio?.hideAnswerLabels) {
      for (const item of this.studioOverlay.getLabels(this.ctx)) {
        place(item.key, item.cls, item.world, () => [item.text], item.text);
        const el = this.labelPool.get(item.key);
        if (el) {
          setText(el, item.text);
          if (item.color) el.style.color = item.color;
        }
      }
      finish();
      return;
    }
    // Crewed stations (hide label when riding right alongside the 3D station)
    const camPos = this.R.camera.position;
    if (this.sats.visible && this.sats.ready && this.sats.groupVisible[0] && !this.physio.interior.active) {
      // The two crewed stations' indices, found once per catalogue (was a 15.8k-entry scan every frame).
      if (this.stationIdxFor !== this.sats.metas) {
        this.stationIdxFor = this.sats.metas;
        this.stationIdx = [];
        this.sats.metas.forEach((m, i) => {
          if (m.cat === 'station' && /ISS \(ZARYA\)|CSS \(TIANHE\)/.test(m.name)) this.stationIdx.push(i);
        });
      }
      this.stationIdx.forEach((i) => {
        const m = this.sats.metas[i];
        const w = this.sats.worldOf(i);
        if (this.rig.view.kind === 'target' && camPos.distanceTo(w) < 0.14) return;
        if (camPos.length() > 25) return; // near space: they sit on top of the Earth label
        const short = m.name.startsWith('ISS') ? 'ISS' : 'Tiangong';
        place(`st-${m.id}`, '', w, () => [h('span.lt', {}, short)]);
      });
    }
    // Selection
    const sel = this.selection;
    if (
      sel &&
      sel.kind !== 'satellite' &&
      sel.kind !== 'place' &&
      !(sel.kind === 'moon' && this.rig.view.kind === 'target') &&
      !(sel.kind === 'jwst' && this.rig.view.kind === 'target') &&
      !isDeep(sel) &&
      sel.kind !== 'physio' &&
      sel.kind !== 'interior' &&
      sel.kind !== 'climate' &&
      sel.kind !== 'country' &&
      sel.kind !== 'city' &&
      sel.kind !== 'compare' &&
      !sel.id.startsWith('choke:')
    ) {
      const title =
        sel.kind === 'quake'
          ? `M${fmtFixed((sel.data as Quake).mag, 1)}`
          : sel.kind === 'event'
            ? (sel.data as EonetEvent).title
            : sel.kind === 'launch'
              ? (sel.data as PadGroup).launches[0].location
              : sel.kind === 'moon'
                ? tr().theMoon
                : sel.kind === 'jwst'
                  ? tr().jwstShort
                  : sel.kind === 'cable'
                    ? (sel.data as Cable).name
                    : sel.kind === 'trade'
                      ? (sel.data as { item: Corridor }).item.name[getLang()]
                      : String((sel.data as any)?.row?.[1] || sel.id);
      if (!(sel.kind === 'launch' && camPos.distanceTo(sel.world()) < 0.14)) {
        place(`sel-${sel.id}`, '.sel', sel.world(), () => [h('span.lt', {}, title)]);
      }
    } else if (sel?.kind === 'satellite') {
      const { meta } = sel.data as SatState;
      const w = sel.world();
      if (!/ISS \(ZARYA\)|CSS \(TIANHE\)/.test(meta.name) && !(this.rig.view.kind === 'target' && camPos.distanceTo(w) < 0.12)) {
        place(`sel-${sel.id}`, '.sel', w, () => [h('span.lt', {}, titleCase(meta.name))]);
      }
    }
    // Sky-watch pin
    if (this.watch.place) place(`obs-${this.watch.label()}`, '.obs', this.placePick().world(), () => [h('span.lt', {}, this.watch.label())]);
    // Climate probe pin label
    if (this.climate.probe && !this.physio.interior.active && camPos.length() < 12) {
      const cp = this.climate.probe;
      const pk = this.climate.probePick();
      if (pk) {
        const tC = cp.api?.current?.temperatureC;
        const lbl = [cp.placeName || latLon(cp.lat, cp.lon), tC != null ? `${fmtFixed(tC, 1)}°C` : null, cp.koppen?.code].filter(Boolean).join(' · ');
        place(`clim-pin-${lbl}`, '.obs', pk.world(), () => [h('span.lt', {}, lbl)]);
      }
    }
    // Global Winds pressure centers (H / L), clipped cleanly clear of top bar & bottom timeline
    if (this.climate.winds.visible && this.climate.winds.showPressure && !this.physio.interior.active && camPos.length() < 10) {
      const pLabels = trc().pressureLabels;
      for (const b of this.climate.winds.pressureBadges()) {
        const w = latLonWorld(b.lat, b.lon, 1.016, this.ctx.earthMatrix);
        const sc = toScreen(w, this.ctx);
        if (!sc || sc.y < 68 || sc.y > this.ctx.height - 110) continue;
        place(`pres-${b.key}-${b.kind}`, b.isLow ? '.pres-l' : '.pres-h', w, () => [h('span.lt', {}, pLabels[b.kind])]);
      }
    }
    this.deepLabels(place);
    // Moon & JWST labels when far away
    if (this.rig.view.kind === 'globe' || isDeep(sel)) {
      place('moon', '', this.moonPos.clone().add(new Vector3(0, Moon.RADIUS * 1.6, 0)), () => [h('span.lt', {}, tr().moonShort)]);
      if (this.spacecraft && this.cis.fade < 0.5) place('jwst', '', this.spacecraft.jwstPos, () => [h('span.lt', {}, tr().jwstShort)]);
    }
    // Constellation names
    if (this.constellationsOn) {
      const m = this.sky.group.matrixWorld;
      for (const c of this.sky.constellationLabels) {
        const w = c.pos.clone().applyMatrix4(m);
        place(`c-${c.name}`, '.const', w, () => [c.name]);
      }
    }
    // Cartography & Mathematical Geography floating labels
    const geoItems: GeoLabelItem[] = [
      ...this.graticule.getLabels(camPos, this.ctx.earthMatrix, this.rig.earthAngle),
      ...this.timezones.getLabels(camPos, this.ctx.earthMatrix, this.rig.earthAngle),
      ...this.seasons.getLabels(camPos, this.ctx.earthMatrix),
      ...this.measure.getLabels(camPos, this.ctx.earthMatrix),
      ...this.studioOverlay.getLabels(this.ctx),
    ];
    // Physical geography: landform / sea labels, and the selected river / lake / current
    if (!this.physio.interior.active) {
      geoItems.push(...this.physio.landforms.getLabels(this.ctx));
      const humanItems = [...this.human.political.getLabels(this.ctx), ...this.human.trade.getLabels(this.ctx), ...this.human.cities.getLabels(this.ctx)];
      // Keep globe names from sliding under the layer rail, the panel and the timeline.
      // Country names (centred) reserve their box first; city / chokepoint names that would overlap one are dropped.
      const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
      for (const it of humanItems) {
        const sp = toScreen(it.world, this.ctx);
        if (!sp || this.uiBlockers.some((r) => sp.x > r.left - 8 && sp.x < r.right + 8 && sp.y > r.top - 4 && sp.y < r.bottom + 18)) continue;
        const ctry = it.cls.startsWith('.ctry-lbl');
        const hot = it.cls.includes('.sel');
        const w = it.text.length * (ctry ? 8 : 6.5) + 6;
        const box = ctry ? { x0: sp.x - w / 2, y0: sp.y - 22, x1: sp.x + w / 2, y1: sp.y - 4 } : { x0: sp.x - w / 2, y0: sp.y - 24, x1: sp.x + w / 2, y1: sp.y - 6 };
        if (!ctry && !hot && boxes.some((q) => q.x0 < box.x1 && q.x1 > box.x0 && q.y0 < box.y1 && q.y1 > box.y0)) continue;
        boxes.push(box);
        geoItems.push(it);
      }
      this.compareLabels(geoItems);
      if (sel?.kind === 'physio' && !sel.id.startsWith('landform:')) {
        const it = sel.data as PhysioItem;
        geoItems.push({ key: `psel-${sel.id}`, cls: '.sel.physio-lbl', world: sel.world(), text: it.item.name[getLang()] });
      }
    }
    // Most important first: lesson / quiz, compare, measure / seasons / time-zone pins, then the selection, countries
    // and big landforms, chokepoints and other landforms, cities, and the grid / time-zone ticks last.
    const rank = (it: GeoLabelItem) =>
      /^(st|cmp|msr|sea|tz-sel)-/.test(it.key)
        ? 0
        : it.cls.includes('.sel') || it.key.startsWith('psel-')
          ? 1
          : it.key.startsWith('ctry-') || it.cls.includes('.big')
            ? 2
            : it.key.startsWith('pf-') || it.key.startsWith('choke-')
              ? 3
              : it.key.startsWith('city-')
                ? 4
                : 5;
    const ranked = geoItems.map((it, i) => ({ it, r: rank(it), i })).sort((a, b) => a.r - b.r || a.i - b.i);
    for (const { it: item } of ranked) {
      place(item.key, item.cls, item.world, () => [item.text], item.text, true);
      const el = this.labelPool.get(item.key);
      if (el && used.has(item.key)) {
        setText(el, item.text);
        if (item.color) el.style.color = item.color;
      }
    }
    finish();
  }

  private pruneLabels(used: Set<string>) {
    for (const [k, el] of this.labelPool) {
      if (!used.has(k)) {
        el.remove();
        this.labelPool.delete(k);
      }
    }
    if (this.labelSize.size > 4000) this.labelSize.clear(); // sizes of labels seen once (all cities, all landforms…)
  }


  // ------------------------------------------------------------ sky watch ----
  placePick(): Pick {
    const w = this.watch;
    return {
      kind: 'place',
      id: 'place',
      data: w.place,
      world: () => latLonWorld(w.place!.lat, w.place!.lon, relief.markerR(w.place!.lat, w.place!.lon, 1.0012), this.ctx.earthMatrix),
    };
  }

  setPlace(place: Place, fly = true) {
    if (this.skyMode) this.exitSky(false);
    this.watch.set(place);
    this.select(this.placePick(), false);
    if (fly) this.rig.flyTo({ kind: 'globe', lat: place.lat, lon: place.lon, dist: 1.62 }, 3.2);
  }

  private onWatchChange() {
    const cur = this.panel?.current;
    if (!cur || cur.kind === 'place') this.panel.refresh();
    this.updateSkyHud();
  }

  private async searchPlaces(q: string) {
    try {
      const r = await fetch(`/api/geocode?q=${encodeURIComponent(q)}&lang=${getLang()}`);
      if (!r.ok) throw new Error(String(r.status));
      const list = (await r.json()) as { name: string; admin: string | null; country: string | null; lat: number; lon: number; elevation: number; timezone: string | null }[];
      return list.map((g): SearchItem => ({
        label: [g.name, g.admin && g.admin !== g.name ? g.admin : null, g.country].filter(Boolean).join(', '),
        kind: trs().searchKindPlace,
        lat: g.lat,
        lon: g.lon,
        go: () =>
          this.setPlace({
            name: g.name,
            sub: [g.admin && g.admin !== g.name ? g.admin : null, g.country].filter(Boolean).join(', ') || null,
            lat: g.lat,
            lon: g.lon,
            elevM: Math.max(0, g.elevation ?? 0),
            timezone: g.timezone,
            source: 'search',
          }),
      }));
    } catch (e) {
      console.warn(`[sky] place search failed: ${(e as Error).message}`);
      return [];
    }
  }

  /** Geodetic lat/lon under a screen point on the globe, or null if the ray misses the Earth. */
  private surfaceAt(x: number, y: number) {
    const cam = this.R.camera;
    const d = new Vector3((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1, 0.5).unproject(cam).sub(cam.position).normalize();
    const o = cam.position;
    const b = o.dot(d);
    const c = o.lengthSq() - 1;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t < 0) return null;
    return this.latLonOfWorld(o.clone().addScaledVector(d, t));
  }

  private useMyLocation(btn: HTMLButtonElement) {
    const s = trs();
    if (!navigator.geolocation) return this.toast(s.myLocationDenied, '');
    btn.disabled = true;
    btn.textContent = s.myLocationBusy;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        btn.disabled = false;
        this.setPlace({
          name: null,
          sub: null,
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          elevM: Math.max(0, pos.coords.altitude ?? 0),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null,
          source: 'geo',
        });
      },
      () => {
        btn.disabled = false;
        btn.textContent = s.myLocation;
        this.toast(s.myLocationDenied, '');
      },
      { timeout: 12000, maximumAge: 600000 },
    );
  }

  private skySection(live: (fn: () => void) => void) {
    const s = trs();
    const sec = h('section.sky-section');
    sec.append(h('h2', { style: 'margin:0 0 6px' }, s.skyWatchTitle));
    const w = this.watch;
    if (w.place) {
      const next = h('span.dim.num');
      live(() => {
        const p = w.upcoming()[0];
        const now = clock.now();
        next.textContent =
          w.status !== 'ready'
            ? w.status === 'waiting'
              ? s.passesWaitingTle
              : s.passesLoading
            : p
              ? `${s.nextVisible}: ${s.satShort[p.satId] ?? p.name} · ${p.start.t <= now ? s.passNow : s.passIn(dur(p.start.t - now))}`
              : s.noneSoon;
      });
      sec.append(
        h('button.place-chip', { onclick: () => this.select(this.placePick()) }, svgIcon(ICONS.pin, 15), h('span', {}, h('b', {}, w.label()), next)),
        h('div.actions', {}, h('button.btn.primary', { onclick: () => this.enterSky() }, svgIcon(ICONS.sky), s.lookUp)),
      );
    } else {
      sec.append(h('p.muted', { style: 'margin:0 0 8px;font-size:12.5px' }, s.skyWatchHint));
      const b = h('button.btn', {}, svgIcon(ICONS.pin), s.myLocation) as HTMLButtonElement;
      b.onclick = () => this.useMyLocation(b);
      sec.append(h('div.actions', { style: 'margin-top:6px' }, b));
    }
    return sec;
  }

  enterSky(azDeg?: number, elDeg?: number, duration = 4.5) {
    const w = this.watch;
    if (!w.place) return;
    if (this.physio.interior.active) this.toggleInterior(false);
    clearTimeout(this.skyOffTimer);
    this.leavingSky = false;
    this.stopTour();
    this.following = null;
    const sc = w.scene;
    // Eye ~150 m above the ellipsoid: the camera sits at the observer's true WGS-84 position.
    const pos = sc.pos.clone().addScaledVector(sc.basis.up, 0.15 / 6371);
    const next = w.upcoming().find((p) => p.start.t - clock.now() < 12 * 3600_000);
    const az = azDeg ?? (next ? next.max.az : w.place.lat >= 0 ? 180 : 0);
    // Portrait phones: keep the horizon ring and compass above the bottom bars.
    const elCap = innerHeight > innerWidth ? 25 : 90;
    const el = elDeg ?? Math.min(next ? Math.min(Math.max(next.max.el * 0.7, 22), 55) : 35, elCap);
    this.rig.flyTo({ kind: 'ground', pos, east: sc.basis.east, north: sc.basis.north, up: sc.basis.up, az: az * DEG, el: el * DEG, fov: 78, dist: pos.length() }, duration);
    if (this.selection?.kind !== 'place') this.select(this.placePick(), false);
    this.setSkyMode(true);
    this.syncUrl('push');
  }

  exitSky(fly = true, syncHistory = true) {
    if (!this.skyMode || this.leavingSky) return;
    const p = this.watch.place;
    this.leavingSky = true;
    document.body.classList.remove('sky-mode');
    if (fly && p) this.rig.flyTo({ kind: 'globe', lat: p.lat, lon: p.lon, dist: 1.62 }, 3.6);
    if (syncHistory) this.syncUrl('push');
    // Keep the ground and sky dressing until the camera has lifted off; snap synchronously when not flying or reduced motion.
    if (fly && !prefersReducedMotion()) {
      this.skyOffTimer = window.setTimeout(() => {
        this.setSkyMode(false);
      }, 900);
    } else {
      this.setSkyMode(false);
    }
    this.updateSkyHud();
  }

  private setSkyMode(on: boolean) {
    this.skyMode = on;
    this.leavingSky = false;
    document.body.classList.toggle('sky-mode', on);
    this.sky.constellations.visible = on || this.constellationsOn;
    this.planets.points.visible = on;
    if (on) this.earth.setCloudsVisible(false);
    else {
      this.earth.setCloudsVisible(!this.cloudsUserOff);
      for (const l of [this.quakes, this.tectonics, this.graticule, this.timezones, this.seasons, this.measure, ...this.physio.layers, ...this.climate.layers, this.human.political, ...this.human.layers, this.studioOverlay, this.events, this.aurora, this.launches, this.aircraft])
        l.setVisible(l.visible);
      this.human.arc.group.visible = this.human.arc.active;
      if (this.climate.probe) this.climate.pinGroup.visible = true;
    }
    this.tooltip.classList.remove('on');
    this.updateSkyHud();
    this.panel.refresh();
  }

  watchPass(p: Pass) {
    this.watch.setFocus(p);
    clock.jumpTo(p.start.t - 40_000);
    clock.setRate(10);
    const s = trs();
    this.toast(s.watchToast(s.satShort[p.satId] ?? p.name, '10×'), '');
    this.enterSky(p.max.az, Math.min(Math.max(p.max.el * 0.75, 20), 60, innerHeight > innerWidth ? 32 : 90), this.skyMode ? 2.2 : 4.5);
  }

  /** Per-frame: hide globe-only layers while standing on the ground; ground shader lighting. */
  private updateSkyScene(t: number) {
    const w = this.watch;
    // Keep a chosen sky-watch point or active Studio lesson/quiz steady: no idle drift while teaching or answering.
    // Idle drift would slide a framed comparison off screen: hold still while comparing.
    this.rig.autoRotate = !(w.place && this.selection?.kind === 'place') && !this.studio?.inStage && !(this.human.compareOpen && this.human.arc.active);
    if (!w.place) {
      this.moon.setGround(false);
      return;
    }
    const sc = w.scene;
    const camPos = this.R.camera.position;
    const obsWorld = sc.pos.clone().applyMatrix4(this.ctx.earthMatrix);
    const onGround = this.skyMode && camPos.distanceTo(obsWorld) < 0.002;
    sc.local.visible = onGround;
    sc.globe.visible = !this.skyMode;
    if (this.skyMode) {
      for (const g of [this.quakes.group, this.tectonics.group, this.graticule.group, this.timezones.group, this.seasons.group, this.measure.group, this.physio.hydro.group, this.physio.currents.group, this.physio.landforms.group, ...this.climate.groups, ...this.human.groups, this.studioOverlay.group, this.events.group, this.aurora.group, this.launches.group, this.aircraft.group])
        g.visible = false;
      this.planets.update(this.ctx.date);
    }
    // Sun in the observer's local (East, Up, South) frame.
    const theta = this.rig.earthAngle;
    const sunE = this.sunDir.clone().applyAxisAngle(new Vector3(0, 1, 0), -theta);
    const { east, up, north } = sc.basis;
    const sunLocal = new Vector3(sunE.dot(east), sunE.dot(up), -sunE.dot(north));
    const sunAltDeg = Math.asin(Math.max(-1, Math.min(1, sunLocal.y))) / DEG;
    sc.update(t, camPos.length(), sunLocal, sunAltDeg);
    // From the ground the sky is seen through the whole atmosphere: physically it is far brighter than the thin
    // limb seen from orbit, and it drowns the stars in daylight. Ease both with the Sun's altitude.
    const ground = sc.local.visible;
    const dayness = ground ? Math.min(1, Math.max(0, (sunAltDeg + 12) / 16)) : 0;
    this.moon.setGround(ground, 1 - 0.85 * dayness);
    this.atmosphere.material.uniforms.sunIntensity.value = ground ? 5 * 2 : 5;
    this.labelsEl.classList.toggle('sky-day', ground && dayness > 0.55);
    this.sky.starMaterial.uniforms.uGain.value = 1 - 0.97 * dayness;
    this.sats.mat.uniforms.uGain.value = 1 - 0.95 * dayness;
    this.sky.skyMaterial.uniforms.gain.value = 0.55 * (1 - 0.98 * dayness);
    (this.sky.constellations.material as LineBasicMaterial).opacity = 0.22 * (1 - 0.6 * dayness);
  }

  private upWorld() {
    return this.watch.scene.basis.up.clone().applyAxisAngle(new Vector3(0, 1, 0), this.rig.earthAngle);
  }

  private updateSkyLabels(used: Set<string>, place: (key: string, cls: string, world: Vector3, content: () => (HTMLElement | string)[]) => void) {
    const s = trs();
    const sc = this.watch.scene;
    const cam = this.R.camera.position;
    const up = this.upWorld();
    const above = (wp: Vector3, minEl = 0) => wp.clone().sub(cam).normalize().dot(up) > Math.sin(minEl * DEG);
    const em = this.ctx.earthMatrix;
    // Compass and altitude marks
    for (let i = 0; i < 8; i++) {
      const wp = sc.domePointWorld(azElDir(i * 45, 0.6), em);
      place(`cmp-${i}`, i % 2 ? '.compass.minor' : '.compass', wp, () => [s.compass[i]]);
    }
    for (const alt of [30, 60]) {
      const view = this.rig.view;
      const az = view.kind === 'ground' ? view.az / DEG : 180;
      place(`alt-${alt}`, '.altmark', sc.domePointWorld(azElDir(az, alt), em), () => [`${alt}°`]);
    }
    place('zenith', '.altmark', sc.domePointWorld(azElDir(0, 89.9), em), () => [s.zenith]);
    // Stars, constellations, planets (sky group is centred on the camera)
    const m = this.sky.group.matrixWorld;
    for (const st of this.sky.named) {
      const wp = st.pos.clone().applyMatrix4(m);
      if (above(wp, 1)) place(`s-${st.name}`, '.star', wp, () => [st.name]);
    }
    for (const c of this.sky.constellationLabels) {
      const wp = c.pos.clone().applyMatrix4(m);
      if (above(wp, 2)) place(`c-${c.name}`, '.const', wp, () => [c.name]);
    }
    PLANETS.forEach((pl, i) => {
      const wp = this.planets.positions[i].clone().applyMatrix4(m);
      if (above(wp, 0.5)) place(`pl-${pl.key}`, '.planet', wp, () => [h('span.lt', {}, s.planets[pl.key]), h('span.ls.num', {}, `${fmtFixed(this.planets.mags[i], 1)}m`)]);
    });
    // Moon and Sun
    if (above(this.moonPos)) place('moon', '.planet', this.moonPos, () => [h('span.lt', {}, tr().moonShort)]);
    const sunW = this.sunDir.clone().multiplyScalar(2000).add(cam);
    if (above(sunW)) place('sun', '.planet', sunW, () => [h('span.lt', {}, trs().placeSun)]);
    // Watched stations, live
    if (this.sats.ready) {
      for (const id of WATCH_IDS) {
        const i = this.sats.indexOf(id);
        if (i < 0) continue;
        const wp = this.sats.worldOf(i);
        if (!above(wp)) continue;
        const el = Math.asin(wp.clone().sub(cam).normalize().dot(up)) / DEG;
        place(`ws-${id}`, '.satlbl', wp, () => {
          const n = h('span.ls.num');
          n.dataset.el = '1';
          return [h('span.lt', { style: `color:${PASS_COLORS[id]}` }, s.satShort[id]), n];
        });
        const el2 = this.labelPool.get(`ws-${id}`)?.querySelector<HTMLElement>('[data-el]');
        if (el2) el2.textContent = `${el.toFixed(0)}°`;
      }
    }
    // Pass arcs: where each appears, peaks and vanishes
    for (const a of sc.arcs) {
      const name = s.satShort[a.pass.satId] ?? a.pass.name;
      const tm = (ms: number) => this.watch.localTime(ms, 'hm');
      const col = PASS_COLORS[a.pass.satId] ?? '#fff';
      const key = `${a.pass.satId}-${a.pass.start.t}`;
      place(`pa-${key}`, '.passlbl', sc.domePointWorld(a.start, em), () => [h('span.lt', { style: `color:${col}` }, `${name} ${tm(a.pass.start.t)}`)]);
      if (a.max.angleTo(a.start) > 8 * DEG && a.max.angleTo(a.end) > 8 * DEG)
        place(`pm-${key}`, '.passlbl.peak', sc.domePointWorld(a.max, em), () => [h('span.ls.num', {}, `↑ ${Math.round(a.pass.max.el)}° · ${tm(a.pass.max.t)}`)]);
      place(`pe-${key}`, '.passlbl', sc.domePointWorld(a.end, em), () => [h('span.ls.num', {}, `${tm(a.pass.end.t)} ⟶`)]);
    }
    this.pruneLabels(used);
  }

  private updateSkyHud() {
    const s = trs();
    const w = this.watch;
    this.skyHud.hidden = !this.skyMode || this.leavingSky || !w.place;
    this.skyNext.hidden = this.skyHud.hidden;
    if (this.skyHud.hidden) return;
    const now = clock.now();
    const alt = w.sunAlt(now);
    const view = this.rig.view;
    const title = s.skyOver(w.label());
    const zone = w.zoneLabel(now);
    const line = `${w.localTime(now, 'hms')}${zone === 'UTC' ? '' : ` ${zone}`} · ${trs().placeSun} ${alt.toFixed(0)}° · ${s.dark[darkness(alt)]}${view.kind === 'ground' ? ` · ${compassPoint(view.az / DEG, true)} · ${s.skyFov(this.R.camera.fov.toFixed(0))}` : ''}`;
    if (!this.skyHud.firstChild) {
      const back = h('button.btn', { onclick: () => this.exitSky() }, svgIcon(ICONS.back), h('span.bt'));
      this.skyHud.append(h('div.ht', {}, h('b'), h('span.hl.num'), h('span.hh')), back);
    }
    this.skyHud.querySelector('b')!.textContent = title;
    this.skyHud.querySelector('.hl')!.textContent = line;
    this.skyHud.querySelector('.hh')!.textContent = s.skyHelp;
    this.skyHud.querySelector('.bt')!.textContent = s.backToGlobe;
    const p = w.upcoming(now)[0];
    if (!p) {
      this.skyNext.textContent = w.status === 'ready' ? s.noneSoon : w.status === 'waiting' ? s.passesWaitingTle : s.passesLoading;
      return;
    }
    const nm = s.satShort[p.satId] ?? p.name;
    const when = p.start.t <= now ? s.passNow : p.start.t - now < 60_000 ? s.passIn(s.seconds(Math.ceil((p.start.t - now) / 1000))) : s.passIn(dur(p.start.t - now));
    this.skyNext.replaceChildren(
      h('i', { style: `background:${PASS_COLORS[p.satId]}` }),
      h('span', {}, h('b', {}, `${s.nextVisible}: ${nm}`), h('span.num', {}, ` ${when} · ${compassPoint(p.start.az)} → ${compassPoint(p.end.az)} · ↑${Math.round(p.max.el)}°`)),
      h('span.go', {}, s.watchPass),
    );
  }

  /** Terrain follows the camera; standing on the ground (sky watch) flattens it — the observer frame is spherical. */
  private updateRelief(dt: number) {
    const cam = this.R.camera;
    const target = this.skyMode ? 0 : 1;
    relief.setBlend(prefersReducedMotion() ? target : relief.blend + (target - relief.blend) * (1 - Math.exp(-dt * 3)));
    const alt = cam.position.length() - 1;
    relief.setCameraAltitude(alt);
    this.earth.update(this.globeLight, this.ctx.t, cam.position);
    // Near plane follows the height above ground AND any close-up 3D spacecraft so nothing clips while keeping depth precision.
    const nadir = this.tmpNadir.copy(cam.position).applyAxisAngle(new Vector3(0, 1, 0), -this.rig.earthAngle).normalize();
    const above = Math.max(alt - relief.groundAtLocal(nadir), 0);
    const craftNear = this.spacecraft && this.spacecraft.closestCraftDist < Infinity ? Math.max(4e-4, this.spacecraft.closestCraftDist * 0.12) : 0.002;
    // Out in near space nothing is close to the camera: let the near plane grow with the distance to the nearest
    // solid body (Earth, Moon, a focused object) so the depth buffer keeps its precision over 10^7 km scenes.
    const moonGap = this.moonPos.distanceTo(cam.position) - Moon.RADIUS;
    const focusGap = isDeep(this.selection) && this.rig.view.kind === 'target' ? cam.position.distanceTo(this.selection!.world()) : Infinity;
    const deepNear = Math.min(above, moonGap, focusGap, this.spacecraft.closestCraftDist) * 0.05;
    const baseNear = Math.min(0.002, craftNear, Math.max(2e-5, above * 0.3));
    // Only out in near space (> 20 Earth radii); close to the globe the established near plane stays as it was.
    const near = cam.position.length() > 20 ? Math.max(baseNear, Math.min(deepNear, 2)) : baseNear;
    const far = Math.max(6000, cam.position.length() * 2.2 + 3000);
    if (Math.abs(near - cam.near) > cam.near * 0.02 || Math.abs(far - cam.far) > cam.far * 0.02) {
      cam.near = near;
      cam.far = far;
      cam.updateProjectionMatrix();
    }
  }
  private tmpNadir = new Vector3();

  /**
   * Flying low inside the atmosphere in daylight: the sky is the bright scattering column, not black space.
   * Same treatment as the ground view (brighter scattering, stars and satellites washed out), eased in below
   * ~190 km and with the Sun's altitude under the camera.
   */
  private updateLowSky() {
    if (this.watch?.scene.local.visible) return; // ground view handles its own sky
    const cam = this.R.camera.position;
    const alt = cam.length() - 1;
    const low = 1 - Math.min(1, Math.max(0, (alt - 0.004) / 0.026));
    const sunAlt = Math.asin(Math.max(-1, Math.min(1, this.tmpNadir.copy(cam).normalize().dot(this.sunDir)))) / DEG;
    const d = low * Math.min(1, Math.max(0, (sunAlt + 12) / 10));
    this.atmosphere.material.uniforms.sunIntensity.value = 5 * (1 + low);
    if (d <= 0 && !this.lowSkyActive) return;
    this.lowSkyActive = d > 0;
    this.sky.starMaterial.uniforms.uGain.value = 1 - 0.97 * d;
    this.sats.mat.uniforms.uGain.value = 1 - 0.95 * d;
    this.sky.skyMaterial.uniforms.gain.value = 0.55 * (1 - 0.98 * d);
  }
  private lowSkyActive = false;

  /**
   * From near space the 15,000 satellites collapse into one over-bright blob around the Earth (their markers have a
   * fixed pixel size): fade them out beyond ~20 Earth radii. The ones selected or followed stay visible.
   */
  private updateFarSats() {
    const camD = this.R.camera.position.length();
    const g = 1 - 0.97 * MathUtils.smoothstep(camD, 18, 80);
    if (g >= 0.999 && !this.farSatsActive) return;
    this.farSatsActive = g < 0.999;
    if (!this.lowSkyActive) this.sats.mat.uniforms.uGain.value = g;
  }
  private farSatsActive = false;

  // ------------------------------------------------------------------ loop ----
  /** Rendering stops while the tab is in the background and resumes on the next visible frame. */
  private loopParked = false;
  /** Idle frame cap + dynamic resolution (core/device.ts). */
  private governor = new FrameGovernor((pr) => {
    this.R.setPixelRatio(pr);
    this.setShaderPixelRatio(pr);
  });
  /** Anything on screen moving because of the user or an animation: render at the full display rate. */
  private sceneActive(): boolean {
    return (
      !this.firstFrame ||
      this.rig.idleSeconds < 2 ||
      this.rig.moving ||
      !!this.broadcast?.active ||
      this.touring ||
      Math.abs(clock.rate) > 1
    );
  }
  private loop = () => {
    // Hidden tab, or the Solar System has the screen (its own renderer runs): no Earth frames at all.
    if (document.hidden || this.solar) {
      this.loopParked = true;
      return;
    }
    requestAnimationFrame(this.loop);
    if (!this.governor.shouldRender(performance.now(), this.sceneActive())) return;
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    const ctx = this.ctx;
    ctx.dt = dt;
    if (!prefersReducedMotion()) ctx.t += dt;
    ctx.now = clock.now();
    ctx.date = new Date(ctx.now);
    ctx.width = innerWidth;
    ctx.height = innerHeight;

    const theta = siderealAngle(ctx.date);
    this.earth.group.rotation.y = theta;
    this.earth.group.updateMatrixWorld();
    ctx.earthMatrix.copy(this.earth.group.matrixWorld);
    this.rig.earthAngle = theta;
    sunVector(ctx.date, this.sunDir);
    moonState(ctx.date, this.moonPos);
    this.updateJwst(ctx.now, ctx.date);
    precessionMatrix(ctx.date, this.sky.group.matrix);
    this.sky.group.position.copy(this.R.camera.position);
    this.sky.group.matrix.setPosition(this.R.camera.position);
    this.sky.group.matrixWorldNeedsUpdate = true;

    this.updateGlobeLight(dt);
    this.atmosphere.update(this.globeLight);
    this.moon.update(this.moonPos, this.sunDir);
    this.sky.update(ctx.t);
    this.physio.update(ctx);
    this.climate.update(ctx);
    this.human.update(ctx);
    this.climateDock?.syncPlayingMonth();
    for (const l of this.layers) l.update(ctx);
    this.cis.update(ctx, this.moonPos, this.skyMode);
    this.broadcast?.update(dt);
    this.rig.update(dt);
    this.spacecraft.update({
      ctx,
      sats: this.sats,
      selectedSatIndex: this.selection?.kind === 'satellite' ? (this.selection.data as SatState).index : -1,
      followedSatIndex:
        this.broadcastSatIndex >= 0
          ? this.broadcastSatIndex
          : this.following?.kind === 'satellite'
            ? (this.following.data as SatState).index
            : -1,
      pads: this.launches.pads,
      launchesVisible: this.launches.visible,
      selectedPadKey: this.selection?.kind === 'launch' ? this.selection.id : null,
      jwstSelected: this.selection?.kind === 'jwst',
      skyMode: this.skyMode,
    });
    this.updateSkyScene(ctx.t);
    this.updateRelief(dt);
    this.updateLowSky();
    this.updateFarSats();
    this.sun.update(this.sunDir, ctx.t, this.R.camera.position);
    // Close to the surface the bloom radius covers whole cities: ease it off with altitude.
    const alt = this.R.camera.position.length() - 1;
    this.R.bloom.strength = this.watch?.scene.local.visible ? 0.12 : 0.25 + 0.45 * Math.min(1, Math.max(0, (alt - 0.1) / 1.2));
    this.earth.material.uniforms.nightGain.value = 1.6 + 0.8 * Math.min(1, alt / 1.5);
    this.R.render(ctx.t);
    if (!this.firstFrame) {
      this.firstFrame = true;
      performance.mark('atlas:first-frame');
    }

    this.updateLabels();
    this.physio.updateCoreLabels(this.R.camera, ctx.width, ctx.height, !!this.broadcast?.active || this.skyMode);
    this.updateDeepHud();
    this.timeline.draw();
    // Only touch the DOM when the text changes: per-frame writes force style recalc every frame.
    setText(this.clockT, utcClock(ctx.now));
    setText(this.clockD, utcDate(ctx.now));
    const live = clock.live;
    const t = tr();
    // Honest badge: "Live" alone only while every running feed is fresh.
    const { stale, down } = this.feedHealth;
    const degraded = stale.length + down.length > 0;
    const dotCls = `live-dot${live ? '' : ' off'}${degraded ? ' stale' : ''}`;
    if (this.liveDot.className !== dotCls) this.liveDot.className = dotCls;
    const base = live ? t.statusLive : clock.rate === 0 ? t.statusPaused : clock.rate !== 1 ? `${clock.rate}×` : clock.offset() > 0 ? t.statusAhead : t.statusReplay;
    setText(this.liveDot, [base, stale.length ? t.statusStale(stale.length) : '', down.length ? t.statusDown(down.length) : ''].filter(Boolean).join(' · '));
    const names = (l: FeedName[]) => l.map((n) => feedInfo(n).label).join(', ');
    const title = [stale.length ? t.statusStaleTitle(names(stale)) : '', down.length ? t.statusDownTitle(names(down)) : ''].filter(Boolean).join(' · ');
    if (this.liveDot.title !== title) this.liveDot.title = title;
  };
}

/** Picks that only exist in one workspace: selecting one from the other switches mode first (see select). */
const ATLAS_LIGHT_KEY = 'orbital-atlas-light';

/** A search result row. `opens` = the workspace picking it switches to; lat/lon lets duplicates be merged. */
interface SearchItem {
  label: string;
  kind: string;
  go: () => void;
  opens?: AppMode;
  lat?: number;
  lon?: number;
}

/** Feeds Geography / Studio draw; everything else in `feeds` is Space-only and starts lazily. */
const GEO_FEEDS: FeedName[] = ['quakes', 'events'];

/** Resolve workspace mode from a URLSearchParams object (shared by boot and popstate history restore). */
function modeFromParams(p: URLSearchParams): AppMode {
  const mode = p.get('mode')?.toLowerCase();
  if (mode === 'solar') return 'solar';
  if (p.get('lesson') || p.has('quiz') || mode === 'studio') return 'studio';
  const geoLink = ['geo', 'physio', 'physio_item', 'climate', 'human', 'country', 'city', 'cable', 'choke', 'corridor', 'compare', 'probe'].some((k) => p.has(k));
  if (mode === 'geo' || (!mode && geoLink)) return 'geo';
  return 'space';
}

/** The mode the URL opens in (same rules as the deep-link block at the end of App.start). */
function bootMode(): AppMode {
  return modeFromParams(new URLSearchParams(location.search));
}

const GEO_ONLY = new Set<PickKind>(['physio', 'interior', 'climate', 'country', 'city', 'cable', 'trade', 'compare']);
const SPACE_ONLY = new Set<PickKind>(['satellite', 'launch', 'aircraft', 'jwst', 'asteroid', 'lpoint', 'probe']);

function isDeep(p: Pick | null | undefined): boolean {
  return !!p && (p.kind === 'asteroid' || p.kind === 'lpoint' || p.kind === 'probe');
}

function latLonWorld(lat: number, lon: number, r: number, m: Matrix4) {
  const la = lat * DEG;
  const lo = lon * DEG;
  return new Vector3(r * Math.cos(la) * Math.cos(lo), r * Math.sin(la), -r * Math.cos(la) * Math.sin(lo)).applyMatrix4(m);
}
