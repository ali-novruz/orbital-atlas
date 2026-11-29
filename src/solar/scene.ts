/**
 * Solar System 3D scene: its own canvas and WebGL context (logarithmic depth for the 10⁻³ … 10⁷ unit range),
 * created when the mode opens and destroyed — context included — when it closes, so nothing it allocated
 * survives a round trip. The Earth renderer is parked (not rendered) while this one runs.
 *
 * Layers:
 *  - Sun (animated 3D plasma/convection shader + volumetric corona streamers + live NASA SDO disc projection)
 *  - 8 planets, 5 dwarf planets, 11 major moons (real ephemerides, IAU spin, rings, shadows)
 *  - GPU-instanced small-body belts from 7,500 real JPL SBDB objects (Main Belt, Jupiter Trojans, Kuiper Belt)
 *  - Real comets (1P/Halley, 2P/Encke, 67P + live active JPL SBDB comets) with physical anti-solar ion & dust tails
 *  - 9 active deep-space probes (Voyager 1/2, New Horizons, Parker, Juno, Europa Clipper, Psyche, Juice, JWST)
 *    with real JPL Horizons heliocentric state vectors, historical mission trajectories, and NASA GLB / PBR models
 *  - Asymmetric Heliosphere (Termination Shock & Heliopause oriented along the interstellar wind apex)
 */
import * as A from 'astronomy-engine-solar';
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  AmbientLight,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Texture,
  Uniform,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three';
import { SolarBelts, type BeltKind } from './belts';
import { CompareView, type CompareSource } from './compare';
import { aimCutaway, cutUniforms, disposeInteriorShared, facePoint, makeCutawayFaces, type CutawayFaces } from './interior';
import { LAB, type InteriorLayer } from './lab-data';
import { BODIES } from './catalog';
import { FrameGovernor, quality, tierPixelRatio } from '../core/device';
import {
  BASELINE_COMETS,
  cometOrbitPath,
  createCometVisual,
  disposeCometSharedAssets,
  disposeCometVisual,
  updateCometVisual,
  type CometRecord,
  type CometVisual,
} from './comets';
import { daysJ2000, orbitPath, orientation, relativePosition } from './ephem';
import { HeliosphereLayer } from './heliosphere';
import { LOOK, type BodyLook } from './look';
import { disposeObject3D, SolarModelManager } from './models';
import { AxialAxisOverlay, BELT_AU_RANGES, BeltHighlightOverlay, HabitableZoneOverlay } from './overlays';
import {
  PROBE_BY_ID,
  PROBES_CATALOG,
  sampleHelioTrack,
  sampleMissionTraj,
  type LiveProbeData,
  type ProbeCatalogEntry,
  type ProbeId,
  type SolarProbesResponse,
} from './probes';
import { easeInOut, helioDistAt, moonDistAt, radiusAt } from './scale';
import {
  CORONA_FS,
  CORONA_VS,
  MARKER_FS,
  MARKER_VS,
  PLANET_FS,
  PLANET_VS,
  RING_FS,
  RING_VS,
  SKY_FS,
  SKY_VS,
  SUN_FS,
} from './shaders';
import { EARTH_CLOUDS, SATURN_RING, SKY_MAP, TEX, TexLoader, uranusRingTexture } from './textures';
import type { BodyDef, BodyId } from './types';

const AU_KM = 149_597_870.7;
const DEG = Math.PI / 180;
const DAY_MS = 86_400_000;
const TDB_MINUS_UTC_MS = 69_184;

export type SdoChannelId = 'photo' | '0171' | '0193' | '0304' | '0131' | 'HMIIC' | 'HMIB';
export type SolarLayerKey = BeltKind | 'comets' | 'probes' | 'heliosphere' | 'orbits' | 'habitableZone';
export type FocusId = BodyId | ProbeId | `comet-${string}` | 'system';
export type SolarPickId = Exclude<FocusId, 'system'> | BeltKind;
export type SolarCameraPreset = 'system' | 'system-inner' | 'system-hz' | 'system-outer' | 'kuiper-view' | 'heliosphere-view';

export interface SdoChannelStatus {
  channel: SdoChannelId;
  loading: boolean;
  ok: boolean;
  stale: boolean;
  fetchedAt: number | null;
  error: string | null;
  previewUrl: string | null;
}

const SDO_CORONA_TINTS: Record<SdoChannelId, [number, number, number]> = {
  photo: [1.0, 0.52, 0.14],
  '0171': [1.0, 0.72, 0.2],
  '0193': [0.95, 0.56, 0.22],
  '0304': [1.0, 0.26, 0.08],
  '0131': [0.22, 0.85, 0.92],
  HMIIC: [1.0, 0.65, 0.25],
  HMIB: [0.68, 0.78, 0.95],
};

interface BodyNode {
  def: BodyDef;
  look: BodyLook;
  group: Group;
  tilt: Group;
  mesh: Mesh;
  mat: ShaderMaterial;
  clouds?: Mesh;
  ring?: Mesh;
  ringMat?: ShaderMaterial;
  orbit?: Line;
  orbitMat?: LineBasicMaterial;
  orbitKm: Vector3[];
  orbitBuiltMs: number;
  orbitBuiltS: number;
  relKm: Vector3;
  world: Vector3;
  /** Mean radius in scene units at the current scale. */
  R: number;
  spin: number;
  tiltM: Matrix4;
  base: Texture | null;
  hi: Texture | null;
  baseState: 'none' | 'loading' | 'ready' | 'failed';
  hiState: 'none' | 'loading' | 'ready' | 'failed';
  hiUsedAt: number;
  label: HTMLButtonElement;
  sx: number;
  sy: number;
  depth: number;
  rpx: number;
  onScreen: boolean;
}

export interface ProbeNode {
  spec: ProbeCatalogEntry;
  live: LiveProbeData | null;
  group: Group;
  modelRoot: Group | null;
  glbState: 'none' | 'loading' | 'ready' | 'failed';
  trajLine: Line | null;
  trajMat: LineBasicMaterial | null;
  trajBuiltS: number;
  posKm: Vector3;
  velKmS: Vector3;
  world: Vector3;
  inCoverage: boolean;
  inLiveTrack: boolean;
  label: HTMLButtonElement;
  sx: number;
  sy: number;
  depth: number;
  rpx: number;
  onScreen: boolean;
}

interface Flight {
  from: FocusId | null;
  fromPoint: Vector3 | null;
  to: FocusId;
  t: number;
  dur: number;
  d0k: number;
  zoomK: number;
  az0: number;
  el0: number;
  az1: number;
  el1: number;
  hump: number;
}

export interface SolarSceneHooks {
  onFocus(id: FocusId): void;
  onError(what: string, message: string): void;
  labelText(id: Exclude<FocusId, 'system'>): string;
  heliosphereLabels(): { heliopause: string; shock: string; habitableZone: string };
  onSdoStatus?(status: SdoChannelStatus): void;
  /** Cutaway layer label text (current language). */
  layerLabel(layer: InteriorLayer): string;
  /** Comparison view: body name and its size line under the body. */
  compareLabel(id: BodyId): { name: string; size: string };
  /** The time machine hit the supported date range and stopped. */
  onTimeLimit?(edge: 'past' | 'future'): void;
}

/**
 * Supported time-machine range. astronomy-engine planets are good for millennia, but dwarf planets and most moons
 * are two-body extrapolations of 2026 osculating elements, so the range is kept to a few centuries.
 */
export const SIM_MIN_MS = Date.UTC(1800, 0, 1);
export const SIM_MAX_MS = Date.UTC(2300, 0, 1);
/** Signed log transform: the rate eases smoothly through zero and across 7 orders of magnitude. */
const rateToU = (r: number) => Math.sign(r) * Math.log10(1 + Math.abs(r));
const uToRate = (u: number) => Math.sign(u) * (Math.pow(10, Math.abs(u)) - 1);

export const solarStats = { contexts: 0, live: 0 };

const vTmp = new Vector3();
const vTmp2 = new Vector3();
const vTmp3 = new Vector3();
const vTmp4 = new Vector3();
const mTmp = new Matrix4();
const mInv = new Matrix4();

export class SolarScene {
  readonly canvas: HTMLCanvasElement;
  readonly labelsEl: HTMLElement;
  renderer: WebGLRenderer;
  scene = new Scene();
  camera: PerspectiveCamera;
  nodes = new Map<BodyId, BodyNode>();
  probeNodes = new Map<ProbeId, ProbeNode>();
  cometNodes = new Map<string, CometVisual>();
  belts: SolarBelts;
  heliosphere: HeliosphereLayer;
  habitableZone: HabitableZoneOverlay;
  axialAxis: AxialAxisOverlay;
  beltHighlight: BeltHighlightOverlay;
  axialBodyId: BodyId | null = null;
  models: SolarModelManager;
  readonly layers: Record<SolarLayerKey, boolean> = {
    mainBelt: true,
    trojans: true,
    kuiper: true,
    comets: true,
    probes: true,
    heliosphere: true,
    orbits: true,
    habitableZone: false,
  };
  /** 0 = visual scale … 1 = true scale (eased). */
  s = 0;
  private sFrom = 0;
  private sTo = 0;
  private sT = 1;
  private sCamK = 0;
  scaleTarget: 0 | 1 = 0;
  /** Simulated time (ms) and its rate (sim seconds per real second). */
  simMs: number;
  rate = 1;
  /** Rate the time machine is easing toward (sim s per real s). */
  rateTarget = 1;
  focus: FocusId = 'system';
  /** Body shown with its interior cutaway, if any. */
  cut: { id: BodyId; faces: CutawayFaces; labels: HTMLDivElement[]; hi: number } | null = null;
  compare: CompareView | null = null;
  private cmpAz0 = 0;
  private cmpEl0 = 0;
  private cutLabelsEl: HTMLDivElement;
  private az = 0.6;
  private el = 0.55;
  private dist = 1;
  private flight: Flight | null = null;
  private curTarget = new Vector3();
  private loader: TexLoader;
  private sphere = new SphereGeometry(1, 96, 48);
  private sky!: Mesh;
  private glow!: Sprite;
  private corona!: Mesh;
  private coronaMat!: ShaderMaterial;
  private probeLight!: DirectionalLight;
  private probeAmb!: AmbientLight;
  private markers!: Points;
  private markerOrder: BodyNode[] = [];
  private probeMarkers!: Points;
  private probeOrder: ProbeNode[] = [];
  private helioLabelEl!: HTMLDivElement;
  private shockLabelEl!: HTMLDivElement;
  private hzLabelEl!: HTMLDivElement;
  private quizOverlayEl: HTMLDivElement;
  private quizTargetEl: HTMLDivElement;
  private quizGuessEl: HTMLDivElement;
  private quizFeedback: { target: SolarPickId | null; guess?: SolarPickId | null; color?: string; targetLabel?: string; guessLabel?: string } | null = null;
  quizBlind = false;
  pickIncludeBelts = false;
  pickInterceptor: ((id: SolarPickId | null, x: number, y: number) => boolean) | null = null;
  private raf = 0;
  private last = performance.now();
  private elapsedSec = 0;
  private disposed = false;
  private offs: (() => void)[] = [];
  private orbitCursor = 0;
  private lastOrbitS = -1;
  private hiMax: number;
  private reduced: boolean;
  private errorsShown = new Set<string>();
  private sdoChannel: SdoChannelId = 'photo';
  private sdoTextures = new Map<SdoChannelId, Texture>();
  private sdoBlobUrls = new Map<SdoChannelId, string>();
  private sdoAbort: AbortController | null = null;
  selected: Exclude<FocusId, 'system'> | null = null;
  blockers: DOMRect[] = [];
  insets = { top: 0, bottom: 0, left: 0, right: 0 };
  private ins = { top: 0, bottom: 0, left: 0, right: 0 };
  private shiftX = 0;
  private shiftY = 0;
  /** Smoothed FPS estimate for QA/telemetry. */
  fps = 60;

  constructor(
    host: HTMLElement,
    private hooks: SolarSceneHooks,
    opts: { startMs: number; lite: boolean; reducedMotion: boolean },
  ) {
    this.simMs = opts.startMs;
    this.reduced = opts.reducedMotion;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'solar-canvas';
    this.labelsEl = document.createElement('div');
    this.labelsEl.className = 'solar-labels';
    this.cutLabelsEl = document.createElement('div');
    this.cutLabelsEl.className = 'solar-cut-labels';
    this.quizOverlayEl = document.createElement('div');
    this.quizOverlayEl.className = 'solar-quiz-overlay';
    this.quizTargetEl = document.createElement('div');
    this.quizTargetEl.className = 'solar-quiz-reticle target';
    this.quizTargetEl.hidden = true;
    this.quizGuessEl = document.createElement('div');
    this.quizGuessEl.className = 'solar-quiz-reticle guess';
    this.quizGuessEl.hidden = true;
    this.quizOverlayEl.append(this.quizGuessEl, this.quizTargetEl);
    host.append(this.canvas, this.labelsEl, this.cutLabelsEl, this.quizOverlayEl);
    try {
      this.renderer = new WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        logarithmicDepthBuffer: true,
        powerPreference: 'high-performance',
        alpha: false,
        stencil: false,
      });
    } catch (e) {
      this.canvas.remove();
      this.labelsEl.remove();
      this.cutLabelsEl.remove();
      this.quizOverlayEl.remove();
      throw e;
    }
    solarStats.contexts++;
    solarStats.live++;
    this.renderer.setPixelRatio(tierPixelRatio());
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setClearColor(0x000000, 1);
    this.camera = new PerspectiveCamera(40, 1, 0.01, 1e9);
    this.loader = new TexLoader(this.renderer, quality.solar.texMax);
    this.hiMax = quality.solar.hiMax;
    this.belts = new SolarBelts(quality.solar.beltStride > 1, undefined, (msg) => this.fail('belts', new Error(msg)));
    this.heliosphere = new HeliosphereLayer();
    this.habitableZone = new HabitableZoneOverlay();
    this.axialAxis = new AxialAxisOverlay();
    this.beltHighlight = new BeltHighlightOverlay();
    this.models = new SolarModelManager(this.renderer);
    this.build();
    this.resize();
    this.bindInput();
    this.dist = this.frameDist('system');
    this.el = 0.95;
    this.az = 0.9;
  }

  // ------------------------------------------------------------ building ----
  private build() {
    // Starry background: NASA SVS Deep Star Maps (already in the HTTP cache from the Earth view).
    const skyMat = new ShaderMaterial({
      vertexShader: SKY_VS,
      fragmentShader: SKY_FS,
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: { map: new Uniform(null), gain: new Uniform(0.5) },
    });
    this.sky = new Mesh(new SphereGeometry(1e7, 64, 32), skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.sky.visible = false;
    this.scene.add(this.sky);
    this.loader.load(SKY_MAP).then(
      (t) => {
        if (this.disposed) return;
        skyMat.uniforms.map.value = t;
        this.sky.visible = true;
      },
      (e) => this.fail('sky', e),
    );

    // Subtle PBR lights for 3D spacecraft models and comet nuclei (planets use custom ShaderMaterial)
    this.probeLight = new DirectionalLight(0xfff5e4, 2.8);
    this.probeAmb = new AmbientLight(0x3a4d6e, 0.85);
    this.scene.add(this.probeLight, this.probeAmb);

    for (const def of BODIES) this.addBody(def);

    // Animated volumetric Solar Corona billboard (streamers + plasma halo)
    this.coronaMat = new ShaderMaterial({
      vertexShader: CORONA_VS,
      fragmentShader: CORONA_FS,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        time: new Uniform(0),
        tint: new Uniform(new Color(1.0, 0.56, 0.18)),
        intensity: new Uniform(1.0),
      },
    });
    this.corona = new Mesh(new PlaneGeometry(2, 2), this.coronaMat);
    this.corona.frustumCulled = false;
    this.corona.renderOrder = 4;
    this.scene.add(this.corona);

    // Distant star glow (additive sprite so the Sun stays visible as a star at true scale).
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grd.addColorStop(0, 'rgba(255,240,215,0.95)');
    grd.addColorStop(0.14, 'rgba(255,214,150,0.45)');
    grd.addColorStop(0.38, 'rgba(255,170,90,0.10)');
    grd.addColorStop(1, 'rgba(255,150,70,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    const gt = new CanvasTexture(c);
    gt.colorSpace = SRGBColorSpace;
    this.glow = new Sprite(new SpriteMaterial({ map: gt, blending: AdditiveBlending, depthWrite: false, transparent: true, color: new Color(1.3, 1.15, 1.0) }));
    this.glow.renderOrder = 5;
    this.scene.add(this.glow);

    // GPU-instanced small-body belts, Heliosphere & educational overlays
    this.scene.add(this.belts.group);
    this.belts.startLoad();
    this.scene.add(this.heliosphere.group);
    this.scene.add(this.habitableZone.mesh, this.beltHighlight.mesh, this.axialAxis.group);

    // Heliosphere & Habitable Zone annotation labels
    this.helioLabelEl = document.createElement('div');
    this.helioLabelEl.className = 'solar-helio-lbl';
    this.helioLabelEl.hidden = true;
    this.shockLabelEl = document.createElement('div');
    this.shockLabelEl.className = 'solar-helio-lbl shock';
    this.shockLabelEl.hidden = true;
    this.hzLabelEl = document.createElement('div');
    this.hzLabelEl.className = 'solar-helio-lbl hz';
    this.hzLabelEl.hidden = true;
    this.labelsEl.append(this.helioLabelEl, this.shockLabelEl, this.hzLabelEl);

    // Baseline featured comets (Halley, Encke, 67P); refreshed + expanded when /api/solar-comets arrives
    this.setCometsData(BASELINE_COMETS);

    // All 9 deep-space probes (trajectories & positions arrive from /api/solar-probes)
    for (const spec of PROBES_CATALOG) this.addProbe(spec);

    // Body screen-space dots
    this.markerOrder = [...this.nodes.values()].filter((n) => n.def.kind !== 'star');
    const m = this.markerOrder.length;
    const mg = new BufferGeometry();
    mg.setAttribute('position', new BufferAttribute(new Float32Array(m * 3), 3));
    const col = new Float32Array(m * 3);
    const size = new Float32Array(m);
    this.markerOrder.forEach((n, i) => {
      const col3 = new Color(n.look.swatch);
      col.set([col3.r, col3.g, col3.b], i * 3);
      size[i] = n.def.kind === 'planet' ? 5.5 : n.def.kind === 'dwarf' ? 4.2 : 3.4;
    });
    mg.setAttribute('color', new BufferAttribute(col, 3));
    mg.setAttribute('size', new BufferAttribute(size, 1));
    mg.setAttribute('alpha', new BufferAttribute(new Float32Array(m), 1));
    this.markers = new Points(
      mg,
      new ShaderMaterial({
        vertexShader: MARKER_VS,
        fragmentShader: MARKER_FS,
        transparent: true,
        depthWrite: false,
        uniforms: { pixelRatio: new Uniform(this.renderer.getPixelRatio()) },
      }),
    );
    this.markers.frustumCulled = false;
    this.markers.renderOrder = 4;
    this.scene.add(this.markers);

    // Deep-space probe beacon dots
    this.probeOrder = [...this.probeNodes.values()];
    const pm = this.probeOrder.length;
    const pg = new BufferGeometry();
    pg.setAttribute('position', new BufferAttribute(new Float32Array(pm * 3), 3));
    const pcol = new Float32Array(pm * 3);
    const psize = new Float32Array(pm);
    this.probeOrder.forEach((p, i) => {
      const col3 = new Color(p.spec.swatch);
      pcol.set([col3.r, col3.g, col3.b], i * 3);
      psize[i] = 6.2;
    });
    pg.setAttribute('color', new BufferAttribute(pcol, 3));
    pg.setAttribute('size', new BufferAttribute(psize, 1));
    pg.setAttribute('alpha', new BufferAttribute(new Float32Array(pm), 1));
    this.probeMarkers = new Points(
      pg,
      new ShaderMaterial({
        vertexShader: MARKER_VS,
        fragmentShader: MARKER_FS,
        transparent: true,
        depthWrite: false,
        uniforms: { pixelRatio: new Uniform(this.renderer.getPixelRatio()) },
      }),
    );
    this.probeMarkers.frustumCulled = false;
    this.probeMarkers.renderOrder = 6;
    this.scene.add(this.probeMarkers);
  }

  private addProbe(spec: ProbeCatalogEntry) {
    const group = new Group();
    group.name = `probe-${spec.id}`;
    group.visible = false;
    this.scene.add(group);
    const label = this.makeGenericLabel(spec.id, 'probe', spec.swatch);
    const node: ProbeNode = {
      spec,
      live: null,
      group,
      modelRoot: null,
      glbState: 'none',
      trajLine: null,
      trajMat: null,
      trajBuiltS: -1,
      posKm: new Vector3(),
      velKmS: new Vector3(),
      world: new Vector3(),
      inCoverage: false,
      inLiveTrack: false,
      label,
      sx: 0,
      sy: 0,
      depth: 0,
      rpx: 0,
      onScreen: false,
    };
    this.probeNodes.set(spec.id, node);
  }

  /** Populate live JPL Horizons ephemerides & mission trajectories for all 9 probes. */
  setProbesData(data: SolarProbesResponse) {
    if (this.disposed) return;
    for (const live of data.probes) {
      const node = this.probeNodes.get(live.id);
      if (!node) continue;
      node.live = live;
      // Rebuild mission trajectory line
      if (node.trajLine) {
        this.scene.remove(node.trajLine);
        node.trajLine.geometry.dispose();
        node.trajMat?.dispose();
        node.trajLine = null;
        node.trajMat = null;
      }
      if (live.traj && live.traj.t.length >= 2) {
        const n = live.traj.t.length;
        const geo = new BufferGeometry();
        geo.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3));
        const mat = new LineBasicMaterial({
          color: node.spec.trajColor,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        });
        const line = new Line(geo, mat);
        line.frustumCulled = false;
        this.scene.add(line);
        node.trajLine = line;
        node.trajMat = mat;
        node.trajBuiltS = -1;
      }
    }
    this.updateProbes();
  }

  /** Populate / refresh comets (1P/Halley, 2P/Encke, 67P + live active JPL SBDB comets). */
  setCometsData(records: CometRecord[]) {
    if (this.disposed) return;
    const incomingIds = new Set(records.map((r) => r.id));
    // Remove comets no longer in set (unless currently focused)
    for (const [id, cv] of this.cometNodes) {
      if (!incomingIds.has(id) && id !== this.selected) {
        this.scene.remove(cv.group, cv.orbit);
        disposeCometVisual(cv);
        this.cometNodes.delete(id);
      }
    }
    for (const rec of records) {
      const existing = this.cometNodes.get(rec.id);
      if (existing) {
        existing.rec = rec;
        existing.orbitKm = cometOrbitPath(rec, 260);
        existing.orbitBuiltS = -1;
        existing.label.querySelector('span')!.textContent = this.hooks.labelText(rec.id as `comet-${string}`);
        continue;
      }
      const label = this.makeGenericLabel(rec.id as `comet-${string}`, 'comet', rec.featured ? '#7ce0ff' : '#8bc4e0');
      const cv = createCometVisual(rec, label);
      this.scene.add(cv.group, cv.orbit);
      this.cometNodes.set(rec.id, cv);
    }
    this.updateComets();
  }

  /** Switch the Sun's live NASA SDO wavelength channel ('photo' = natural photosphere + plasma). */
  setSunSdoChannel(ch: SdoChannelId) {
    if (this.disposed) return;
    this.sdoChannel = ch;
    const sun = this.nodes.get('sun')!;
    const tint = SDO_CORONA_TINTS[ch];
    (sun.mat.uniforms.coronaTint.value as Vector3).set(tint[0], tint[1], tint[2]);
    (this.coronaMat.uniforms.tint.value as Color).setRGB(tint[0], tint[1], tint[2]);

    this.sdoAbort?.abort();
    this.sdoAbort = null;

    if (ch === 'photo') {
      sun.mat.uniforms.hasSdo.value = 0;
      this.hooks.onSdoStatus?.({ channel: ch, loading: false, ok: true, stale: false, fetchedAt: null, error: null, previewUrl: null });
      return;
    }

    const cached = this.sdoTextures.get(ch);
    if (cached) {
      sun.mat.uniforms.sdoMap.value = cached;
      sun.mat.uniforms.hasSdo.value = 1;
    }

    const ctrl = new AbortController();
    this.sdoAbort = ctrl;
    const url = `/api/sun-${ch}`;
    const existingPreview = this.sdoBlobUrls.get(ch) ?? null;
    this.hooks.onSdoStatus?.({ channel: ch, loading: true, ok: !!cached, stale: false, fetchedAt: null, error: null, previewUrl: existingPreview });

    void (async () => {
      try {
        const r = await fetch(url, { signal: ctrl.signal });
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error ?? `HTTP ${r.status}`);
        }
        const fetchedAt = Number(r.headers.get('X-Fetched-At')) || null;
        const stale = r.headers.get('X-Stale') === '1';
        const upErr = r.headers.get('X-Upstream-Error');
        const errText = upErr ? decodeURIComponent(upErr) : null;
        const blob = await r.blob();
        const bmp = await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        if (this.disposed || ctrl.signal.aborted) {
          bmp.close();
          return;
        }
        const tex = new Texture(bmp as unknown as HTMLImageElement);
        tex.flipY = false;
        tex.colorSpace = SRGBColorSpace;
        tex.needsUpdate = true;
        this.renderer.initTexture(tex);
        bmp.close();
        const prev = this.sdoTextures.get(ch);
        if (prev) prev.dispose();
        this.sdoTextures.set(ch, tex);
        const prevUrl = this.sdoBlobUrls.get(ch);
        if (prevUrl) URL.revokeObjectURL(prevUrl);
        const objUrl = URL.createObjectURL(blob);
        this.sdoBlobUrls.set(ch, objUrl);
        if (this.sdoChannel === ch) {
          sun.mat.uniforms.sdoMap.value = tex;
          sun.mat.uniforms.hasSdo.value = 1;
          this.hooks.onSdoStatus?.({ channel: ch, loading: false, ok: true, stale, fetchedAt, error: errText, previewUrl: objUrl });
        }
      } catch (e: any) {
        if (this.disposed || e?.name === 'AbortError') return;
        const msg = String(e?.message ?? e);
        if (this.sdoChannel === ch) {
          if (!this.sdoTextures.has(ch)) sun.mat.uniforms.hasSdo.value = 0;
          this.hooks.onSdoStatus?.({ channel: ch, loading: false, ok: false, stale: false, fetchedAt: null, error: msg, previewUrl: this.sdoBlobUrls.get(ch) ?? null });
        }
      }
    })();
  }

  get sunSdoChannel(): SdoChannelId {
    return this.sdoChannel;
  }

  setLayer(key: SolarLayerKey, on: boolean) {
    this.layers[key] = on;
    if (key === 'mainBelt' || key === 'trojans' || key === 'kuiper') this.belts.setVisible(key, on);
    if (key === 'heliosphere') this.heliosphere.enabled = on;
    if (key === 'habitableZone') this.habitableZone.setVisible(on);
  }

  setAxialAxis(id: BodyId | null) {
    this.axialBodyId = id;
    if (!id) this.axialAxis.hide();
  }

  setQuizBlind(blind: boolean) {
    this.quizBlind = blind;
    this.labelsEl.classList.toggle('quiz-blind', blind);
  }

  setQuizFeedback(fb: { target: SolarPickId | null; guess?: SolarPickId | null; color?: string; targetLabel?: string; guessLabel?: string } | null) {
    this.quizFeedback = fb;
    const isBelt = (id: SolarPickId | null | undefined): id is BeltKind => id === 'mainBelt' || id === 'trojans' || id === 'kuiper';
    if (fb && isBelt(fb.target)) {
      this.beltHighlight.set(fb.target, fb.color ?? '#6ff0a8');
    } else {
      this.beltHighlight.set(null);
    }
    if (!fb || !fb.target) {
      this.quizTargetEl.hidden = true;
      this.quizGuessEl.hidden = true;
    } else {
      this.quizTargetEl.style.setProperty('--qc', fb.color ?? '#6ff0a8');
      this.quizTargetEl.dataset.label = fb.targetLabel ?? '';
      this.quizGuessEl.dataset.label = fb.guessLabel ?? '';
    }
  }

  private ensureProbeModel(p: ProbeNode) {
    if (p.modelRoot) return;
    // Always show crisp engineering procedural model immediately
    p.modelRoot = this.models.buildProcedural(p.spec.id);
    p.group.add(p.modelRoot);
    // Stream official NASA GLB if available
    if (p.spec.glbUrl && p.glbState === 'none') {
      p.glbState = 'loading';
      this.models.loadGlb(p.spec.id).then(
        (glb) => {
          if (this.disposed || !glb) return;
          if (p.modelRoot) {
            p.group.remove(p.modelRoot);
            disposeObject3D(p.modelRoot);
          }
          p.modelRoot = glb;
          p.group.add(glb);
          p.glbState = 'ready';
        },
        (e) => {
          p.glbState = 'failed';
          console.warn(`[solar] GLB for ${p.spec.id} fell back to procedural:`, e);
        },
      );
    }
  }

  /** Dots fade out as a body's own disc grows past a few pixels. */
  private updateMarkers() {
    const g = this.markers.geometry;
    const pos = g.getAttribute('position') as BufferAttribute;
    const al = g.getAttribute('alpha') as BufferAttribute;
    this.markerOrder.forEach((n, i) => {
      pos.setXYZ(i, n.world.x, n.world.y, n.world.z);
      const fade = 1 - Math.min(1, Math.max(0, (n.rpx - 1.5) / 3));
      let a = fade * (n.def.id === this.selected ? 1 : 0.9);
      if (n.def.kind === 'moon' && n.label.hidden && n.def.id !== this.selected) a = 0;
      al.setX(i, a);
    });
    pos.needsUpdate = true;
    al.needsUpdate = true;

    const pg = this.probeMarkers.geometry;
    const ppos = pg.getAttribute('position') as BufferAttribute;
    const pal = pg.getAttribute('alpha') as BufferAttribute;
    this.probeOrder.forEach((p, i) => {
      ppos.setXYZ(i, p.world.x, p.world.y, p.world.z);
      const showDot = this.layers.probes && p.inCoverage && (p.spec.id !== this.selected || !p.modelRoot);
      pal.setX(i, showDot ? (p.spec.id === this.selected ? 1 : 0.92) : 0);
    });
    ppos.needsUpdate = true;
    pal.needsUpdate = true;
  }

  private addBody(def: BodyDef) {
    const look = LOOK[def.id];
    const group = new Group();
    const tilt = new Group();
    tilt.matrixAutoUpdate = false;
    group.add(tilt);
    const isSun = def.id === 'sun';
    const mat = new ShaderMaterial({
      vertexShader: PLANET_VS,
      fragmentShader: isSun ? SUN_FS : PLANET_FS,
      uniforms: {
        map: new Uniform(null),
        hasMap: new Uniform(0),
        baseColor: new Uniform(new Color(look.color)),
        sunV: new Uniform(new Vector3()),
        ambient: new Uniform(0.006),
        atmoColor: new Uniform(new Vector3(...(look.atmo?.slice(0, 3) ?? [0, 0, 0]))),
        atmo: new Uniform(look.atmo?.[3] ?? 0),
        hasRing: new Uniform(0),
        ringMap: new Uniform(null),
        ringC: new Uniform(new Vector3()),
        ringN: new Uniform(new Vector3()),
        ringIn: new Uniform(0),
        ringOut: new Uniform(0),
        occluder: new Uniform(new Vector4()),
        cloudMode: new Uniform(0),
        time: new Uniform(0),
        // Sun live SDO + corona uniforms
        sdoMap: new Uniform(null),
        hasSdo: new Uniform(0),
        sdoRight: new Uniform(new Vector3(1, 0, 0)),
        sdoUp: new Uniform(new Vector3(0, 1, 0)),
        sdoFwd: new Uniform(new Vector3(0, 0, 1)),
        coronaTint: new Uniform(new Vector3(1.0, 0.52, 0.14)),
        ...cutUniforms(),
      },
    });
    const mesh = new Mesh(this.sphere, mat);
    mesh.name = def.id;
    tilt.add(mesh);
    this.scene.add(group);

    const node: BodyNode = {
      def,
      look,
      group,
      tilt,
      mesh,
      mat,
      orbitKm: [],
      orbitBuiltMs: Number.NaN,
      orbitBuiltS: -1,
      relKm: new Vector3(),
      world: new Vector3(),
      R: 1,
      spin: 0,
      tiltM: new Matrix4(),
      base: null,
      hi: null,
      baseState: 'none',
      hiState: 'none',
      hiUsedAt: 0,
      label: this.makeGenericLabel(def.id, def.kind, look.swatch),
      sx: 0,
      sy: 0,
      depth: 0,
      rpx: 0,
      onScreen: false,
    };

    if (look.ring) {
      const rs = look.ring;
      const Rk = def.phys.radiusKm;
      const geo = new RingGeometry(rs.innerKm / Rk, rs.outerKm / Rk, 256, 1);
      geo.rotateX(-Math.PI / 2);
      const ringTex = rs.source === 'uranus' ? uranusRingTexture(rs.innerKm, rs.outerKm) : null;
      const rmat = new ShaderMaterial({
        vertexShader: RING_VS,
        fragmentShader: RING_FS,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        uniforms: {
          map: new Uniform(ringTex),
          rIn: new Uniform(rs.innerKm / Rk),
          rOut: new Uniform(rs.outerKm / Rk),
          sunV: new Uniform(new Vector3()),
          ringN: new Uniform(new Vector3()),
          planetC: new Uniform(new Vector3()),
          planetR: new Uniform(1),
          gain: new Uniform(rs.source === 'uranus' ? 0.55 : 1.0),
        },
      });
      const ring = new Mesh(geo, rmat);
      ring.visible = rs.source === 'uranus';
      tilt.add(ring);
      node.ring = ring;
      node.ringMat = rmat;
      if (ringTex) {
        mat.uniforms.ringMap.value = ringTex;
        mat.uniforms.hasRing.value = 1;
        mat.uniforms.ringIn.value = rs.innerKm;
        mat.uniforms.ringOut.value = rs.outerKm;
      } else {
        this.loader.load(SATURN_RING, { clamp: true }).then(
          (t) => {
            if (this.disposed) return;
            rmat.uniforms.map.value = t;
            mat.uniforms.ringMap.value = t;
            mat.uniforms.hasRing.value = 1;
            ring.visible = true;
          },
          (e) => this.fail('saturn ring', e),
        );
      }
    }

    if (look.clouds) {
      const cmat = new ShaderMaterial({
        vertexShader: PLANET_VS,
        fragmentShader: PLANET_FS,
        transparent: true,
        depthWrite: false,
        uniforms: { ...mat.uniforms, map: new Uniform(null), hasMap: new Uniform(1), cloudMode: new Uniform(1), atmo: new Uniform(0), hasRing: new Uniform(0) },
      });
      const clouds = new Mesh(this.sphere, cmat);
      clouds.scale.setScalar(1.008);
      clouds.visible = false;
      mesh.add(clouds);
      node.clouds = clouds;
    }

    if (!isSun) {
      const orbitMat = new LineBasicMaterial({
        color: def.kind === 'moon' ? 0x8fa2bd : def.kind === 'dwarf' ? 0x9c8f7a : 0xa9b6c8,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      });
      const n = def.kind === 'moon' ? 180 : 360;
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(new Float32Array((n + 1) * 3), 3));
      const orbit = new Line(geo, orbitMat);
      orbit.frustumCulled = false;
      this.scene.add(orbit);
      node.orbit = orbit;
      node.orbitMat = orbitMat;
    }
    this.nodes.set(def.id, node);
  }

  private makeGenericLabel(id: Exclude<FocusId, 'system'>, kind: string, swatch: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `solar-lbl k-${kind}`;
    b.dataset.body = id;
    b.style.setProperty('--c', swatch);
    b.innerHTML = '<i></i><span></span>';
    b.querySelector('span')!.textContent = this.hooks.labelText(id);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.pickInterceptor && this.pickInterceptor(id, e.clientX, e.clientY)) return;
      this.flyTo(id);
      this.hooks.onFocus(id);
    });
    this.labelsEl.append(b);
    return b;
  }

  relabel() {
    this.relabelCutaway();
    this.compare?.relabel();
    for (const n of this.nodes.values()) n.label.querySelector('span')!.textContent = this.hooks.labelText(n.def.id);
    for (const p of this.probeNodes.values()) p.label.querySelector('span')!.textContent = this.hooks.labelText(p.spec.id);
    for (const c of this.cometNodes.values()) c.label.querySelector('span')!.textContent = this.hooks.labelText(c.rec.id as `comet-${string}`);
    const hl = this.hooks.heliosphereLabels();
    this.helioLabelEl.textContent = hl.heliopause;
    this.shockLabelEl.textContent = hl.shock;
    this.hzLabelEl.textContent = hl.habitableZone;
    this.hzLabelW = 0;
  }

  private fail(what: string, e: unknown) {
    if (this.disposed || (e as Error)?.name === 'AbortError') return;
    const msg = String((e as Error)?.message ?? e);
    console.error('[solar]', what, msg);
    if (!this.errorsShown.has(what)) {
      this.errorsShown.add(what);
      this.hooks.onError(what, msg);
    }
  }

  // ------------------------------------------------------------ textures ----
  private wantTextures() {
    const minPx = Math.min(this.vw, this.vh);
    const now = performance.now();
    for (const n of this.nodes.values()) {
      const id = n.def.id;
      const inCmp = !!this.compare?.has(id);
      const rpx = inCmp ? Math.max(n.rpx, this.compare!.rpx(id)) : n.rpx;
      const need = rpx > 2.5 || id === 'sun' || id === this.focus || id === this.selected || inCmp;
      if (need && n.baseState === 'none') {
        n.baseState = 'loading';
        this.loader.load(TEX[id].base).then(
          (t) => {
            if (this.disposed) return;
            n.base = t;
            n.baseState = 'ready';
            if (!n.hi) this.setMap(n, t);
          },
          (e) => {
            n.baseState = 'failed';
            this.fail(id, e);
          },
        );
        if (n.clouds) {
          this.loader.load(EARTH_CLOUDS).then(
            (t) => {
              if (this.disposed) return;
              (n.clouds!.material as ShaderMaterial).uniforms.map.value = t;
              n.clouds!.visible = true;
            },
            (e) => this.fail(`${id} clouds`, e),
          );
        }
      }
      const hiUrl = TEX[id].hi;
      if (!hiUrl || this.hiMax === 0) continue;
      if (rpx > Math.min(300, minPx * 0.34)) {
        n.hiUsedAt = now;
        if (n.hiState === 'none') {
          n.hiState = 'loading';
          this.evictHi(n);
          this.loader.load(hiUrl).then(
            (t) => {
              if (this.disposed) return;
              if (n.hiState !== 'loading') {
                this.loader.release(t);
                return;
              }
              n.hi = t;
              n.hiState = 'ready';
              this.setMap(n, t);
            },
            (e) => {
              n.hiState = 'failed';
              this.fail(`${id} (4K)`, e);
            },
          );
        }
      } else if (n.hiState === 'ready' && rpx < Math.min(160, minPx * 0.18) && now - n.hiUsedAt > 4000) {
        this.dropHi(n);
      }
    }
  }

  private evictHi(keep: BodyNode) {
    const resident = [...this.nodes.values()].filter((m) => m !== keep && (m.hiState === 'ready' || m.hiState === 'loading')).sort((a, b) => a.hiUsedAt - b.hiUsedAt);
    while (resident.length >= this.hiMax) {
      const m = resident.shift()!;
      if (m.hiState === 'ready') this.dropHi(m);
      else m.hiState = 'none';
    }
  }

  private dropHi(n: BodyNode) {
    if (n.base) this.setMap(n, n.base);
    else n.mat.uniforms.hasMap.value = 0;
    this.loader.release(n.hi);
    n.hi = null;
    n.hiState = 'none';
  }

  private setMap(n: BodyNode, t: Texture) {
    n.mat.uniforms.map.value = t;
    n.mat.uniforms.hasMap.value = 1;
  }

  // ------------------------------------------------------------- scaling ----
  setScale(target: 0 | 1, animate = true) {
    if (target === this.scaleTarget && (this.sT >= 1 || !animate)) return;
    this.scaleTarget = target;
    this.sFrom = this.s;
    this.sTo = target;
    this.sT = animate && !this.reduced ? 0 : 1;
    this.sCamK = this.dist / this.camRef(this.focus, this.s);
    if (!animate || this.reduced) {
      this.s = target;
      this.dist = this.sCamK * this.camRef(this.focus, this.s);
    }
  }

  private isProbeId(id: FocusId): id is ProbeId {
    return PROBE_BY_ID.has(id as ProbeId);
  }
  private isCometId(id: FocusId): id is `comet-${string}` {
    return typeof id === 'string' && id.startsWith('comet-');
  }

  private camRef(id: FocusId, s: number): number {
    if (id === 'system') return helioDistAt(31 * AU_KM, s);
    if (this.isProbeId(id)) return 1.0;
    if (this.isCometId(id)) return 12.0 * (1 + s * 4);
    const n = this.nodes.get(id as BodyId);
    return n ? radiusAt(n.def.phys.radiusKm, s) : helioDistAt(31 * AU_KM, s);
  }

  frameDist(id: FocusId): number {
    const w = this.vw;
    const h = this.vh;
    const t = Math.tan((this.camera.fov * DEG) / 2);
    const visH = Math.max(140, h - this.insets.top - this.insets.bottom);
    const visW = Math.max(140, w - this.insets.left - this.insets.right);
    const tan = Math.min((t * visH) / h, (t * visW) / h);
    if (id === 'system') return (helioDistAt(31 * AU_KM, this.s) * 0.75) / tan;
    if (this.isProbeId(id)) return 2.8 / tan;
    if (this.isCometId(id)) {
      const cv = this.cometNodes.get(id);
      const rAu = cv ? cv.posKm.length() / AU_KM : 1.5;
      const tailSpan = Math.max(18, helioDistAt((rAu + 0.36) * AU_KM, this.s) - helioDistAt(rAu * AU_KM, this.s));
      return (tailSpan * 0.65) / tan;
    }
    const R = radiusAt(this.nodes.get(id as BodyId)!.def.phys.radiusKm, this.s);
    const k = id === 'saturn' ? 2.1 : id === 'uranus' ? 1.65 : id === 'sun' ? 1.55 : 1.25;
    return (R * k) / tan;
  }

  // ------------------------------------------------------------- camera ----
  flyTo(id: FocusId) {
    this.selected = id === 'system' ? null : id;
    if (this.isProbeId(id)) {
      const p = this.probeNodes.get(id);
      if (p) this.ensureProbeModel(p);
    }
    const midAir = !!this.flight;
    const from: FocusId | null = midAir ? null : this.focus;
    const p0 = midAir ? vTmp2.copy(this.curTarget) : this.focusPoint(this.focus, vTmp2.set(0, 0, 0));
    const p1 = this.focusPoint(id, vTmp3.set(0, 0, 0));
    const d0 = this.dist;
    const d1 = this.frameDist(id);
    const sep = p0.distanceTo(p1);
    const hump = from === id ? 0 : Math.max(0, Math.log(Math.max(1e-3, sep / Math.max(d0, d1)))) * 0.45;
    const [az1, el1] = this.arrivalAngles(id);
    let dAz = az1 - this.az;
    dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
    const dur = this.reduced ? 0.001 : 2.1 + 0.4 * Math.min(4, Math.abs(Math.log(Math.max(1e-4, d1 / d0))) / 3 + hump);
    this.flight = {
      from,
      fromPoint: midAir ? p0.clone() : null,
      to: id,
      t: 0,
      dur,
      d0k: from ? d0 / this.camRef(from, this.s) : d0,
      zoomK: 1,
      az0: this.az,
      el0: this.el,
      az1: this.az + dAz,
      el1,
      hump,
    };
  }

  /** Jump camera to a wide interstellar view framing the Heliopause & Voyager 1/2. */
  viewHeliosphere() {
    this.layers.heliosphere = true;
    this.heliosphere.enabled = true;
    this.flyTo('system');
    if (this.flight) {
      this.flight.zoomK = 4.6;
      this.flight.el1 = 0.58;
    }
  }

  /** Jump camera to frame the Kuiper Belt (30–55 AU) cleanly. */
  viewKuiperBelt() {
    this.layers.kuiper = true;
    this.belts.setVisible('kuiper', true);
    this.flyTo('system');
    if (this.flight) {
      this.flight.zoomK = 1.78;
      this.flight.el1 = 0.88;
    }
  }

  /** Fly to a body/probe/comet with an explicit framing multiplier and elevation (ideal for moon systems & lessons). */
  flyToWithZoom(id: FocusId, zoomK = 1, el?: number) {
    this.flyTo(id);
    if (this.flight) {
      this.flight.zoomK = zoomK;
      if (el != null) this.flight.el1 = el;
    }
  }

  /** Named camera presets for curriculum lessons and Solar System 3D quizzes. */
  focusPreset(preset: SolarCameraPreset) {
    if (preset === 'kuiper-view') return this.viewKuiperBelt();
    if (preset === 'heliosphere-view') return this.viewHeliosphere();
    this.flyTo('system');
    if (!this.flight) return;
    if (preset === 'system-hz') {
      this.flight.zoomK = 0.24;
      this.flight.el1 = 0.96;
    } else if (preset === 'system-inner') {
      this.flight.zoomK = 0.36;
      this.flight.el1 = 0.88;
    } else if (preset === 'system-outer') {
      this.flight.zoomK = 1.05;
      this.flight.el1 = 0.86;
    } else {
      this.flight.zoomK = 1.0;
      this.flight.el1 = 0.92;
    }
  }

  private arrivalAngles(id: FocusId): [number, number] {
    if (id === 'system') return [this.az, 0.95];
    if (id === 'sun') return [this.az, 0.22];
    if (this.isProbeId(id)) {
      const p = this.probeNodes.get(id)!;
      if (p.world.lengthSq() > 1e-4) {
        const toSun = vTmp.copy(p.world).negate().normalize();
        const c = Math.cos(38 * DEG), s = Math.sin(38 * DEG);
        const dir = vTmp2.set(toSun.x * c + toSun.z * s, 0.26, -toSun.x * s + toSun.z * c).normalize();
        return [Math.atan2(dir.x, dir.z), Math.asin(Math.max(-1, Math.min(1, dir.y)))];
      }
      return [0.7, 0.3];
    }
    if (this.isCometId(id)) {
      const cv = this.cometNodes.get(id);
      if (cv && cv.world.lengthSq() > 1e-4) {
        // Arrive ~72° off the Sun–comet line so the anti-solar ion & dust tails sweep broadside across the screen!
        const anti = vTmp.copy(cv.world).normalize();
        const c = Math.cos(72 * DEG), s = Math.sin(72 * DEG);
        const dir = vTmp2.set(anti.x * c + anti.z * s, 0.36, -anti.x * s + anti.z * c).normalize();
        return [Math.atan2(dir.x, dir.z), Math.asin(Math.max(-1, Math.min(1, dir.y)))];
      }
      return [0.8, 0.45];
    }
    const n = this.nodes.get(id as BodyId)!;
    const toSun = vTmp.copy(n.world).negate().normalize();
    const c = Math.cos(40 * DEG), s = Math.sin(40 * DEG);
    const dir = vTmp2.set(toSun.x * c + toSun.z * s, 0, -toSun.x * s + toSun.z * c).normalize();
    if (n.ring) {
      const pole = vTmp3.set(0, 1, 0).applyMatrix4(mTmp.extractRotation(n.tiltM)).normalize();
      const side = Math.sign(pole.dot(toSun)) || 1;
      dir.multiplyScalar(Math.cos(24 * DEG)).addScaledVector(pole, side * Math.sin(24 * DEG)).normalize();
    } else {
      dir.multiplyScalar(Math.cos(14 * DEG)).setY(Math.sin(14 * DEG)).normalize();
    }
    return [Math.atan2(dir.x, dir.z), Math.asin(Math.max(-1, Math.min(1, dir.y)))];
  }

  private focusPoint(id: FocusId, out: Vector3): Vector3 {
    if (id === 'system') return out.set(0, 0, 0);
    if (this.isProbeId(id)) {
      const p = this.probeNodes.get(id);
      return p && p.inCoverage ? out.copy(p.world) : out.set(0, 0, 0);
    }
    if (this.isCometId(id)) {
      const c = this.cometNodes.get(id);
      return c ? out.copy(c.world) : out.set(0, 0, 0);
    }
    return out.copy(this.nodes.get(id as BodyId)!.world);
  }

  private minDist(): number {
    if (this.focus === 'system') return radiusAt(696_000, this.s) * 1.6;
    if (this.isProbeId(this.focus)) return 0.9;
    if (this.isCometId(this.focus)) return 1.2;
    const n = this.nodes.get(this.focus as BodyId)!;
    const k = n.def.phys.axesKm ? n.def.phys.axesKm[0] / n.def.phys.radiusKm : 1;
    return n.R * 1.12 * k;
  }

  private maxDist(): number {
    return helioDistAt(460 * AU_KM, this.s) * 3.2;
  }

  private updateCamera(dt: number) {
    const cam = this.camera;
    const target = vTmp;
    let d = this.dist;
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.dur);
      const e = easeInOut(f.t);
      const a = f.fromPoint ? vTmp2.copy(f.fromPoint) : this.focusPoint(f.from!, vTmp2.set(0, 0, 0));
      const b = this.focusPoint(f.to, vTmp3.set(0, 0, 0));
      target.copy(a).lerp(b, e);
      const d0 = f.from ? f.d0k * this.camRef(f.from, this.s) : f.d0k;
      const d1 = this.frameDist(f.to) * f.zoomK;
      d = Math.exp(Math.log(Math.max(1e-4, d0)) + (Math.log(Math.max(1e-4, d1)) - Math.log(Math.max(1e-4, d0))) * e + f.hump * Math.sin(Math.PI * e));
      this.az = f.az0 + (f.az1 - f.az0) * e;
      this.el = f.el0 + (f.el1 - f.el0) * e;
      this.dist = d;
      if (f.t >= 1) {
        this.focus = f.to;
        this.dist = d1;
        this.flight = null;
        if (this.sT < 1) this.sCamK = this.dist / this.camRef(this.focus, this.s);
      }
    } else {
      this.focusPoint(this.focus, target);
      if (this.sT < 1) this.dist = this.sCamK * this.camRef(this.focus, this.s);
      this.dist = Math.min(this.maxDist(), Math.max(this.minDist(), this.dist));
      d = this.dist;
    }
    this.curTarget.copy(target);
    const ce = Math.cos(this.el);
    cam.position.set(target.x + d * ce * Math.sin(this.az), target.y + d * Math.sin(this.el), target.z + d * ce * Math.cos(this.az));
    cam.up.set(0, 1, 0);
    cam.lookAt(target);
    let near = d;
    for (const n of this.nodes.values()) {
      const gap = cam.position.distanceTo(n.world) - n.R * 1.2;
      if (gap < near) near = gap;
    }
    cam.near = Math.min(10, Math.max(1e-5, near * 0.25));
    cam.far = 1e9;
    const ke = 1 - Math.exp(-dt * 5);
    for (const k of ['top', 'bottom', 'left', 'right'] as const) this.ins[k] += (this.insets[k] - this.ins[k]) * (dt > 0 ? ke : 1);
    this.shiftX = (this.ins.left - this.ins.right) / 2;
    this.shiftY = (this.ins.top - this.ins.bottom) / 2;
    cam.setViewOffset(this.vw, this.vh, -this.shiftX, -this.shiftY, this.vw, this.vh);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  // ------------------------------------------------------------- update ----
  /** Idle frame cap + dynamic resolution, same rules as the Earth loop (core/device.ts). */
  private governor = new FrameGovernor((pr) => {
    this.renderer.setPixelRatio(pr);
    this.resize();
    this.scene.traverse((o) => {
      const u = (o as Mesh).material && ((o as Mesh).material as ShaderMaterial).uniforms;
      if (u?.pixelRatio) u.pixelRatio.value = pr;
    });
  });
  /** Last pointer / wheel / key input on the canvas (performance.now()). */
  private lastInput = 0;
  private startedAt = performance.now();
  /** Something moves on screen because of the user or an animation: render at the display rate. */
  private active(now: number): boolean {
    return (
      now - this.lastInput < 2000 ||
      !!this.flight ||
      this.sT < 1 ||
      this.rate !== this.rateTarget ||
      Math.abs(this.rate) > 86_400 || // faster than a day per second: orbits visibly move
      !!this.compare ||
      now - this.startedAt < 3000
    );
  }

  private frame = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const now = performance.now();
    if (!this.governor.shouldRender(now, this.active(now))) return;
    const rawDt = Math.max(0.001, (now - this.last) / 1000);
    this.fps = this.fps * 0.9 + Math.min(240, 1 / rawDt) * 0.1;
    const dt = Math.min(0.1, rawDt);
    this.last = now;
    if (!this.reduced) this.elapsedSec += dt;
    this.easeRate(dt);
    this.simMs += dt * 1000 * this.rate;
    if (this.simMs < SIM_MIN_MS || this.simMs > SIM_MAX_MS) {
      const edge = this.simMs < SIM_MIN_MS ? 'past' : 'future';
      this.simMs = Math.min(SIM_MAX_MS, Math.max(SIM_MIN_MS, this.simMs));
      this.rate = this.rateTarget = 0;
      this.hooks.onTimeLimit?.(edge);
    }
    if (this.sT < 1) {
      this.sT = Math.min(1, this.sT + dt / 2.6);
      this.s = this.sFrom + (this.sTo - this.sFrom) * easeInOut(this.sT);
    }
    const d = this.updateBodies();
    this.updateProbes();
    this.updateComets();
    this.updateCamera(dt);
    this.updateUniforms(d);
    if (this.compare) {
      const cmp = this.compare;
      cmp.update(dt, this.az - this.cmpAz0, this.el - this.cmpEl0, { w: this.vw, h: this.vh, ...this.ins });
      this.wantTextures();
      const sky = cmp.scene.getObjectByName('cmp-sky');
      if (sky) sky.position.copy(cmp.camera.position);
      cmp.render(this.renderer);
      return;
    }
    this.updateCutaway();
    this.updateEducationalOverlays();
    this.updateLabels();
    this.updateQuizReticles();
    this.updateMarkers();
    this.wantTextures();
    this.sky.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  };

  // ------------------------------------------------------- time machine ----
  /** Ease the rate toward rateTarget in signed-log space (~0.45 s time constant): 1 yr/s -> -1 yr/s glides through 0. */
  private easeRate(dt: number) {
    if (this.rate === this.rateTarget) return;
    if (this.reduced) {
      this.rate = this.rateTarget;
      return;
    }
    const u0 = rateToU(this.rate);
    const u1 = rateToU(this.rateTarget);
    const u = u0 + (u1 - u0) * (1 - Math.exp(-dt / 0.45));
    this.rate = Math.abs(u - u1) < 0.01 ? this.rateTarget : uToRate(u);
  }

  /** Set the time rate; `smooth` eases there (the time machine), otherwise jumps. */
  setRate(r: number, smooth = true) {
    this.rateTarget = r;
    if (!smooth) this.rate = r;
  }

  /** Jump to a date (clamped to the supported range); orbit lines are rebuilt for the new epoch. */
  setTime(ms: number) {
    if (!Number.isFinite(ms)) throw new Error(`solar: bad time ${ms}`);
    this.simMs = Math.min(SIM_MAX_MS, Math.max(SIM_MIN_MS, ms));
    for (const n of this.nodes.values()) n.orbitBuiltMs = Number.NaN;
  }

  // ------------------------------------------------------------ cutaway ----
  /** Open (or close, with null) the interior cutaway of a body. Returns false when it has no interior model. */
  setCutaway(id: BodyId | null): boolean {
    if (this.cut && this.cut.id === id) return true;
    if (this.cut) {
      const old = this.nodes.get(this.cut.id)!;
      old.mesh.remove(this.cut.faces.mesh);
      this.cut.faces.mat.dispose();
      old.mat.uniforms.cutOn.value = 0;
      for (const l of this.cut.labels) l.remove();
      this.cut = null;
    }
    if (!id) return true;
    const lab = LAB[id];
    const n = this.nodes.get(id);
    if (!lab.interior || !n) return false;
    const faces = makeCutawayFaces(lab.interior.layers, n.def.phys.radiusKm);
    n.mesh.add(faces.mesh);
    n.mat.uniforms.cutOn.value = 1;
    const labels = lab.interior.layers.map((l, i) => {
      const el = document.createElement('div');
      el.className = 'solar-cut-label';
      el.dataset.layer = l.id;
      el.style.setProperty('--c', l.color);
      el.textContent = this.hooks.layerLabel(l);
      el.addEventListener('pointerenter', () => this.highlightLayer(i));
      el.addEventListener('pointerleave', () => this.highlightLayer(-1));
      this.cutLabelsEl.append(el);
      return el;
    });
    this.cut = { id, faces, labels, hi: -1 };
    return true;
  }

  highlightLayer(i: number) {
    if (!this.cut) return;
    this.cut.hi = i;
    this.cut.faces.mat.uniforms.hiLayer.value = i;
    this.cut.labels.forEach((l, k) => l.classList.toggle('hi', k === i));
  }

  private relabelCutaway() {
    if (!this.cut) return;
    const layers = this.cut.faces.layers;
    this.cut.labels.forEach((el, i) => (el.textContent = this.hooks.layerLabel(layers[i])));
  }

  /** QA: screen-space info for the cutaway labels. */
  cutStats() {
    if (!this.cut) return null;
    return { id: this.cut.id, layers: this.cut.faces.layers.length, labelsShown: this.cut.labels.filter((l) => !l.hidden).length, cutDir: this.nodes.get(this.cut.id)!.mat.uniforms.cutDir.value.toArray() };
  }

  private updateCutaway() {
    this.cutLabelsEl.hidden = !this.cut;
    if (!this.cut) return;
    const n = this.nodes.get(this.cut.id)!;
    const f = this.cut.faces;
    n.group.updateMatrixWorld(true);
    const camLocal = n.mesh.worldToLocal(vTmp.copy(this.camera.position));
    aimCutaway(f.mesh, [n.mat.uniforms, ...(n.clouds ? [(n.clouds.material as ShaderMaterial).uniforms] : [])], camLocal);
    f.mesh.updateMatrixWorld(true);
    f.mat.uniforms.sunV.value.copy(vTmp2.set(0, 0, 0).applyMatrix4(this.camera.matrixWorldInverse));
    f.mat.uniforms.time.value = this.elapsedSec;
    // One label per layer at its mid radius; hidden when the layer is under 9 px thick or would overlap the previous.
    const layers = f.layers;
    const W = this.vw;
    const H = this.vh;
    const R = n.def.phys.radiusKm;
    const dist = this.camera.position.distanceTo(n.world);
    const fy = H / 2 / Math.tan((this.camera.fov * DEG) / 2);
    const pxPerR = (n.R / dist) * fy;
    const visible = n.onScreen && pxPerR > 40;
    let lastY = -1e9;
    layers.forEach((l, i) => {
      const el = this.cut!.labels[i];
      const outer = l.outerKm / R;
      const inner = i + 1 < layers.length ? layers[i + 1].outerKm / R : 0;
      const thickPx = (outer - inner) * pxPerR;
      // On the shared edge of the two faces (the spin axis, upper half): the labels stack along it, one per layer.
      const p = facePoint((outer + inner) / 2, Math.PI / 2, 1, vTmp3).applyMatrix4(f.mesh.matrixWorld).project(this.camera);
      const x = (p.x * 0.5 + 0.5) * W;
      const y = (-p.y * 0.5 + 0.5) * H;
      const show = visible && p.z < 1 && (thickPx >= 9 || i === this.cut!.hi) && Math.abs(y - lastY) > 15;
      el.hidden = !show;
      if (show) {
        lastY = y;
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(10px, -50%)`;
      }
    });
  }

  // --------------------------------------------------------- comparison ----
  private compareSource(id: BodyId): CompareSource {
    const n = this.nodes.get(id);
    if (!n) throw new Error(`solar: unknown body ${id}`);
    return { def: n.def, look: n.look, mat: n.mat, clouds: n.clouds, ring: n.ring, ringMat: n.ringMat };
  }

  openCompare(a: BodyId, b: BodyId, cut = false) {
    this.closeCompare();
    this.cmpAz0 = this.az;
    this.cmpEl0 = this.el;
    this.compare = new CompareView(
      a,
      b,
      (id) => this.compareSource(id),
      this.sphere,
      this.sky.visible ? this.sky : null,
      this.labelsEl.parentElement!,
      (id) => this.hooks.compareLabel(id).name,
      (id) => this.hooks.compareLabel(id).size,
    );
    this.compare.relabel();
    this.compare.setCut(cut);
    this.labelsEl.hidden = true;
    this.cutLabelsEl.hidden = true;
    this.canvas.classList.add('comparing');
  }

  closeCompare() {
    if (!this.compare) return;
    this.compare.dispose();
    this.compare = null;
    this.az = this.cmpAz0;
    this.el = this.cmpEl0;
    this.labelsEl.hidden = false;
    this.canvas.classList.remove('comparing');
  }

  start() {
    this.last = performance.now();
    this.relabel();
    const d = this.updateBodies();
    this.updateProbes();
    this.updateComets();
    this.updateCamera(0);
    this.updateUniforms(d);
    // Link every program (compile() collects hidden objects' materials too) in parallel before the first frame:
    // compiling them on first use stalled the main thread for 0.4–1.3 s when the mode opened.
    const go = () => {
      if (this.disposed) return;
      this.last = performance.now(); // the wait for the driver is not simulated time
      this.frame();
    };
    this.renderer.compileAsync(this.scene, this.camera).then(go, (e) => {
      this.fail('shaders', e);
      go();
    });
  }

  private updateBodies(): number {
    const date = new Date(this.simMs);
    const d = daysJ2000(date);
    const jm = A.JupiterMoons(date);
    const s = this.s;
    for (const pass of [0, 1]) {
      for (const n of this.nodes.values()) {
        const def = n.def;
        if ((def.kind === 'moon') !== (pass === 1)) continue;
        relativePosition(def, date, d, jm, n.relKm);
        const km = n.relKm.length();
        if (def.kind === 'moon') {
          const parent = this.nodes.get(def.parent!)!;
          const r = moonDistAt(km, parent.def.phys.radiusKm, s);
          n.world.copy(parent.world).addScaledVector(n.relKm, km > 0 ? r / km : 0);
        } else {
          const r = helioDistAt(km, s);
          n.world.copy(n.relKm).multiplyScalar(km > 0 ? r / km : 0);
        }
        n.group.position.copy(n.world);
        n.R = radiusAt(def.phys.radiusKm, s);
        n.spin = orientation(def, date, d, n.tiltM);
        n.tilt.matrix.copy(n.tiltM);
        n.tilt.matrixWorldNeedsUpdate = true;
        n.mesh.rotation.y = n.spin;
        const ax = def.phys.axesKm;
        if (ax) {
          const k = n.R / def.phys.radiusKm;
          n.mesh.scale.set(ax[0] * k, ax[2] * k, ax[1] * k);
        } else {
          const f = n.look.flattening ?? 0;
          const eq = n.R * Math.pow(1 - f, -1 / 3);
          n.mesh.scale.set(eq, n.R * Math.pow(1 - f, 2 / 3), eq);
        }
        if (n.ring) n.ring.scale.setScalar(n.R);
      }
    }
    this.updateOrbits(date, d);
    return d;
  }

  private updateProbes() {
    const s = this.s;
    const earth = this.nodes.get('earth');
    const showLayer = this.layers.probes;
    for (const p of this.probeNodes.values()) {
      let ok = false;
      let inLive = false;
      if (p.live) {
        if (sampleHelioTrack(p.live.track, this.simMs, p.posKm, p.velKmS)) {
          ok = true;
          inLive = true;
        } else if (sampleMissionTraj(p.live.traj, this.simMs, p.posKm, p.velKmS)) {
          ok = true;
          inLive = false;
        }
      }
      p.inCoverage = ok;
      p.inLiveTrack = inLive;
      if (ok) {
        const km = p.posKm.length();
        const r = helioDistAt(km, s);
        p.world.copy(p.posKm).multiplyScalar(km > 0 ? r / km : 0);
        p.group.position.copy(p.world);
      }

      const isFocused = this.selected === p.spec.id || this.focus === p.spec.id;
      const showModel = showLayer && ok && isFocused && !!p.modelRoot;
      p.group.visible = showModel;
      if (showModel) {
        // Keep 3D spacecraft clearly visible (~1.8 scene units in close-up) and oriented realistically
        const dCam = this.camera.position.distanceTo(p.world);
        p.group.scale.setScalar(Math.min(1.6, Math.max(0.45, dCam * 0.22)));
        if (p.spec.id === 'parker' || p.spec.id === 'jwst') {
          // Heat shield / sunshield points toward Sun
          p.group.lookAt(0, 0, 0);
        } else if (earth) {
          // High-gain antenna dish points toward Earth
          p.group.lookAt(earth.world);
        }
      }

      // Mission trajectory line
      if (p.trajLine && p.trajMat && p.live?.traj) {
        if (p.trajBuiltS !== s) {
          const pts = p.live.traj.p;
          const n = p.live.traj.t.length;
          const attr = p.trajLine.geometry.getAttribute('position') as BufferAttribute;
          const arr = attr.array as Float32Array;
          for (let i = 0; i < n && i < attr.count; i++) {
            const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
            // ECLIPJ2000 -> scene (x, z, -y)
            const sx = x, sy = z, sz = -y;
            const km = Math.hypot(sx, sy, sz);
            const r = helioDistAt(km, s);
            const k = km > 0 ? r / km : 0;
            arr[i * 3] = sx * k;
            arr[i * 3 + 1] = sy * k;
            arr[i * 3 + 2] = sz * k;
          }
          attr.needsUpdate = true;
          p.trajBuiltS = s;
        }
        const sel = this.selected === p.spec.id;
        p.trajLine.visible = showLayer && (sel || this.layers.orbits);
        p.trajMat.opacity = sel ? 0.9 : 0.36;
      }
    }
  }

  private updateComets() {
    const jd = (this.simMs + TDB_MINUS_UTC_MS) / DAY_MS + 2440587.5;
    const show = this.layers.comets;
    for (const cv of this.cometNodes.values()) {
      const sel = this.selected === cv.rec.id;
      cv.group.visible = show || sel;
      cv.orbit.visible = (show && this.layers.orbits) || sel;
      if (!cv.group.visible && !cv.orbit.visible) continue;
      const dCam = this.camera.position.distanceTo(cv.world);
      updateCometVisual(cv, jd, this.s, this.elapsedSec, sel, dCam);
    }
  }

  private updateOrbits(date: Date, d: number) {
    const list = [...this.nodes.values()].filter((n) => n.orbit);
    const sMoved = this.s !== this.lastOrbitS;
    this.lastOrbitS = this.s;
    // New orbit lines are built inside a per-frame time slice (each is a few hundred ephemeris samples): opening the
    // mode built all ~25 in its first frame, a 0.4–0.7 s stall on a phone. Unbuilt lines stay empty until their turn.
    const t0 = performance.now();
    for (let k = 0; k < list.length; k++) {
      const n = list[(this.orbitCursor + k) % list.length];
      const P = (n.def.phys.orbitalPeriodD ?? 1) * 86400e3;
      const stale = Number.isNaN(n.orbitBuiltMs) || Math.abs(this.simMs - n.orbitBuiltMs) > Math.max(P * (n.def.kind === 'moon' ? 0.5 : 0.25), 2 * 86400e3);
      if (!stale) continue;
      const fresh = Number.isNaN(n.orbitBuiltMs);
      n.orbitKm = orbitPath(n.def, date, d, n.orbit!.geometry.getAttribute('position').count - 1);
      n.orbitBuiltMs = this.simMs;
      n.orbitBuiltS = -1;
      if (!fresh || performance.now() - t0 > 6) {
        this.orbitCursor = (this.orbitCursor + k + 1) % list.length;
        break;
      }
    }
    for (const n of list) {
      if (n.orbitBuiltS === this.s && !sMoved) continue;
      const attr = n.orbit!.geometry.getAttribute('position') as BufferAttribute;
      const arr = attr.array as Float32Array;
      const moon = n.def.kind === 'moon';
      const pR = moon ? this.nodes.get(n.def.parent!)!.def.phys.radiusKm : 0;
      for (let i = 0; i < n.orbitKm.length && i < attr.count; i++) {
        const p = n.orbitKm[i];
        const km = p.length();
        const r = moon ? moonDistAt(km, pR, this.s) : helioDistAt(km, this.s);
        const k = km > 0 ? r / km : 0;
        arr[i * 3] = p.x * k;
        arr[i * 3 + 1] = p.y * k;
        arr[i * 3 + 2] = p.z * k;
      }
      attr.needsUpdate = true;
      n.orbitBuiltS = this.s;
    }
    for (const n of list) if (n.def.kind === 'moon') n.orbit!.position.copy(this.nodes.get(n.def.parent!)!.world);
  }

  private updateUniforms(daysSinceJ2000: number) {
    const view = this.camera.matrixWorldInverse;
    const sunV = vTmp.set(0, 0, 0).applyMatrix4(view);
    const camPos = this.camera.position;

    for (const n of this.nodes.values()) {
      const u = n.mat.uniforms;
      u.sunV.value.copy(sunV);
      if (n.def.id === 'sun') {
        u.time.value = this.elapsedSec;
        // Compute SDO projection basis (Sun -> Earth direction in Sun's local mesh frame)
        const earth = this.nodes.get('earth');
        if (earth) {
          mTmp.copy(n.tiltM);
          mInv.makeRotationY(n.spin);
          mTmp.multiply(mInv);
          mInv.copy(mTmp).invert();
          const fwd = vTmp2.copy(earth.relKm).normalize().applyMatrix4(mInv).normalize();
          const up = vTmp3.set(0, 1, 0);
          const right = vTmp4.crossVectors(up, fwd).normalize();
          up.crossVectors(fwd, right).normalize();
          (u.sdoFwd.value as Vector3).copy(fwd);
          (u.sdoRight.value as Vector3).copy(right);
          (u.sdoUp.value as Vector3).copy(up);
        }
      }
      const centerV = vTmp2.copy(n.world).applyMatrix4(view);
      const poleV = vTmp3.set(0, 1, 0).applyMatrix4(mTmp.extractRotation(n.tiltM)).transformDirection(view);
      if (n.ring && u.hasRing.value) {
        const k = n.R / n.def.phys.radiusKm;
        u.ringC.value.copy(centerV);
        u.ringN.value.copy(poleV);
        u.ringIn.value = n.look.ring!.innerKm * k;
        u.ringOut.value = n.look.ring!.outerKm * k;
      }
      if (n.ringMat) {
        const ru = n.ringMat.uniforms;
        ru.sunV.value.copy(sunV);
        ru.ringN.value.copy(poleV);
        ru.planetC.value.copy(centerV);
        ru.planetR.value = n.R * Math.pow(1 - (n.look.flattening ?? 0), -1 / 3);
      }
      if (n.def.kind === 'moon') {
        const p = this.nodes.get(n.def.parent!)!;
        const pv = vTmp2.copy(p.world).applyMatrix4(view);
        u.occluder.value.set(pv.x, pv.y, pv.z, p.R);
      }
      if (n.clouds) (n.clouds.material as ShaderMaterial).uniforms.sunV.value.copy(sunV);
      if (n.orbitMat) {
        const dCam = camPos.distanceTo(n.world);
        const near = Math.min(1, Math.max(0, (dCam / n.R - 14) / 40));
        const sel = n.def.id === this.selected;
        const parentFocus = n.def.kind === 'moon' && (this.selected === n.def.parent || this.selected === n.def.id);
        const base = n.def.kind === 'moon' ? (parentFocus ? 0.42 : 0.16) : n.def.kind === 'dwarf' ? 0.22 : 0.32;
        n.orbitMat.opacity = (sel ? 0.85 : base) * near;
        n.orbitMat.color.setHex(sel ? 0xe0a64b : n.def.kind === 'moon' ? 0x8fa2bd : n.def.kind === 'dwarf' ? 0x9c8f7a : 0xa9b6c8);
        n.orbit!.visible = (this.layers.orbits || sel) && n.orbitMat.opacity > 0.004;
      }
    }

    const sun = this.nodes.get('sun')!;
    const dSun = camPos.distanceTo(sun.world);
    // Volumetric corona billboard around the Sun
    this.corona.position.copy(sun.world);
    this.corona.scale.setScalar(Math.max(sun.R * 3.6, dSun * 0.032));
    this.coronaMat.uniforms.time.value = this.elapsedSec;
    this.coronaMat.uniforms.intensity.value = this.selected === 'sun' ? 1.15 : 0.92;

    this.glow.position.copy(sun.world);
    this.glow.scale.setScalar(Math.max(sun.R * 6.5, dSun * 0.048));

    // Align PBR directional light from Sun toward current focused probe/comet
    if (this.selected && (this.isProbeId(this.selected) || this.isCometId(this.selected))) {
      const targetPos = this.focusPoint(this.selected, vTmp2);
      if (targetPos.lengthSq() > 1e-4) {
        this.probeLight.position.copy(targetPos).negate().normalize().multiplyScalar(100);
        this.probeLight.target.position.set(0, 0, 0);
      }
    }

    // GPU-instanced small-body belts
    const focusedBody = this.selected && this.nodes.has(this.selected as BodyId) ? this.nodes.get(this.selected as BodyId)! : null;
    const beltFade = focusedBody && focusedBody.def.id !== 'sun'
      ? Math.min(1, Math.max(0.18, (camPos.distanceTo(focusedBody.world) / focusedBody.R - 6) / 25))
      : 1;
    this.belts.update(daysSinceJ2000, this.s, this.elapsedSec, dSun, sunV, beltFade);

    // Heliosphere (Termination Shock + Heliopause)
    const helioRef = helioDistAt(121 * AU_KM, this.s);
    const forceHelio = this.selected === 'voyager1' || this.selected === 'voyager2' || this.selected === 'newhorizons';
    this.heliosphere.update(this.s, this.elapsedSec, dSun, helioRef, forceHelio);
  }

  // ------------------------------------------------------------- labels ----
  private updateLabels() {
    const w = this.vw;
    const h = this.vh;
    const cam = this.camera;
    const fy = h / 2 / Math.tan((cam.fov * DEG) / 2);

    type LabelItem = {
      id: Exclude<FocusId, 'system'>;
      kind: string;
      world: Vector3;
      R: number;
      parentId?: BodyId | null;
      label: HTMLButtonElement;
      sx: number;
      sy: number;
      depth: number;
      rpx: number;
      onScreen: boolean;
      visibleLayer: boolean;
      applyBack: (sx: number, sy: number, depth: number, rpx: number, on: boolean) => void;
    };

    const items: LabelItem[] = [];
    for (const n of this.nodes.values()) {
      items.push({
        id: n.def.id,
        kind: n.def.kind,
        world: n.world,
        R: n.R,
        parentId: n.def.parent,
        label: n.label,
        sx: 0, sy: 0, depth: 0, rpx: 0, onScreen: false,
        visibleLayer: true,
        applyBack: (sx, sy, depth, rpx, on) => { n.sx = sx; n.sy = sy; n.depth = depth; n.rpx = rpx; n.onScreen = on; },
      });
    }
    for (const p of this.probeNodes.values()) {
      items.push({
        id: p.spec.id,
        kind: 'probe',
        world: p.world,
        R: 0.4,
        label: p.label,
        sx: 0, sy: 0, depth: 0, rpx: 0, onScreen: false,
        visibleLayer: this.layers.probes && p.inCoverage,
        applyBack: (sx, sy, depth, rpx, on) => { p.sx = sx; p.sy = sy; p.depth = depth; p.rpx = rpx; p.onScreen = on; },
      });
    }
    for (const c of this.cometNodes.values()) {
      items.push({
        id: c.rec.id as `comet-${string}`,
        kind: c.rec.featured ? 'comet-feat' : 'comet',
        world: c.world,
        R: 0.4,
        label: c.label,
        sx: 0, sy: 0, depth: 0, rpx: 0, onScreen: false,
        visibleLayer: this.layers.comets || this.selected === c.rec.id,
        applyBack: (sx, sy, depth, rpx, on) => { c.sx = sx; c.sy = sy; c.depth = depth; c.rpx = rpx; c.onScreen = on; },
      });
    }

    for (const it of items) {
      const v = vTmp.copy(it.world).applyMatrix4(cam.matrixWorldInverse);
      it.depth = -v.z;
      it.onScreen = it.depth > 0 && it.visibleLayer;
      if (!it.onScreen) {
        it.rpx = 0;
        it.applyBack(0, 0, it.depth, 0, false);
        continue;
      }
      it.sx = w / 2 + (v.x / it.depth) * fy + this.shiftX;
      it.sy = h / 2 - (v.y / it.depth) * fy + this.shiftY;
      it.rpx = (it.R / it.depth) * fy;
      if (it.sx + it.rpx < 0 || it.sx - it.rpx > w || it.sy + it.rpx < 0 || it.sy - it.rpx > h) {
        it.onScreen = false;
        it.rpx = 0;
      }
      it.applyBack(it.sx, it.sy, it.depth, it.rpx, it.onScreen);
    }

    const placed: [number, number, number, number][] = [];
    const prio = (it: LabelItem) =>
      it.id === this.selected ? 0 :
      it.kind === 'star' ? 1 :
      it.kind === 'planet' ? 2 :
      it.kind === 'probe' ? 3 :
      it.kind === 'comet-feat' ? 4 :
      it.kind === 'dwarf' ? 5 :
      it.kind === 'comet' ? 6 : 7;

    items.sort((a, b) => prio(a) - prio(b) || b.rpx - a.rpx);

    for (const it of items) {
      let show = it.onScreen && it.sx > -40 && it.sx < w + 40 && it.sy > -20 && it.sy < h + 40;
      if (show && it.kind === 'moon' && it.id !== this.selected && it.parentId) {
        const p = this.nodes.get(it.parentId)!;
        show = p.onScreen && Math.hypot(it.sx - p.sx, it.sy - p.sy) > Math.max(26, p.rpx + 14);
      }
      // Hide behind a nearer planet/star disc
      if (show) {
        for (const o of this.nodes.values()) {
          if (o.def.id === it.id || !o.onScreen || o.rpx < 4 || o.depth >= it.depth) continue;
          if (Math.hypot(it.sx - o.sx, it.sy - o.sy) < o.rpx * 0.98) {
            show = false;
            break;
          }
        }
      }
      const lw = (it.label.textContent?.length ?? 6) * (it.kind === 'moon' || it.kind === 'probe' || it.kind.startsWith('comet') ? 7.4 : 8.4) + 18;
      const r0 = Math.max(0, it.rpx);
      const g = r0 + 4;
      const slots: [number, number, string, string, [number, number, number, number]][] = [
        [it.sx, it.sy - r0 - 2, '-50%, -100%', '', [it.sx - lw / 2, it.sy - r0 - 22, it.sx + lw / 2, it.sy - r0 - 2]],
        [it.sx, it.sy + r0 + 2, '-50%, 0', 'below', [it.sx - lw / 2, it.sy + r0 + 2, it.sx + lw / 2, it.sy + r0 + 22]],
        [it.sx + g, it.sy, '0, -50%', 'right', [it.sx + g, it.sy - 9, it.sx + g + lw, it.sy + 9]],
        [it.sx - g, it.sy, '-100%, -50%', 'left', [it.sx - g - lw, it.sy - 9, it.sx - g, it.sy + 9]],
        [it.sx, it.sy - r0 - 2, '-50%, -100%', 'far', [it.sx - lw / 2, it.sy - r0 - 42, it.sx + lw / 2, it.sy - r0 - 24]],
        [it.sx, it.sy + r0 + 2, '-50%, 0', 'below far', [it.sx - lw / 2, it.sy + r0 + 24, it.sx + lw / 2, it.sy + r0 + 42]],
      ];
      let slot: (typeof slots)[number] | null = null;
      if (show) {
        for (const sl of slots) {
          const box = sl[4];
          if (box[0] < 2 || box[2] > w - 2 || box[1] < 2 || box[3] > h - 2) continue;
          if (this.blockers.some((r) => box[2] > r.left - 4 && box[0] < r.right + 4 && box[3] > r.top - 4 && box[1] < r.bottom + 4)) continue;
          if (it.id !== this.selected && placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
          slot = sl;
          placed.push(box);
          break;
        }
        if (!slot) show = false;
      }
      if (show && slot) {
        it.label.style.transform = `translate3d(${slot[0].toFixed(1)}px, ${slot[1].toFixed(1)}px, 0) translate(${slot[2]})`;
        if (it.label.dataset.slot !== slot[3]) {
          it.label.dataset.slot = slot[3];
          it.label.classList.toggle('below', slot[3].startsWith('below'));
          it.label.classList.toggle('far', slot[3].endsWith('far'));
          it.label.classList.toggle('side', slot[3] === 'left' || slot[3] === 'right');
        }
        if (it.label.hidden) it.label.hidden = false;
      } else if (!it.label.hidden) it.label.hidden = true;
      it.label.classList.toggle('sel', it.id === this.selected);
    }

    // Heliosphere / Termination Shock labels
    const placeHelioLabel = (el: HTMLDivElement, worldPos: Vector3, minAlpha: number) => {
      if (this.heliosphere.alpha < minAlpha) {
        el.hidden = true;
        return;
      }
      const v = vTmp.copy(worldPos).applyMatrix4(cam.matrixWorldInverse);
      const depth = -v.z;
      if (depth <= 0) {
        el.hidden = true;
        return;
      }
      const sx = w / 2 + (v.x / depth) * fy + this.shiftX;
      const sy = h / 2 - (v.y / depth) * fy + this.shiftY;
      if (sx < 40 || sx > w - 40 || sy < 40 || sy > h - 40) {
        el.hidden = true;
        return;
      }
      if (this.blockers.some((r) => sx + 70 > r.left && sx - 70 < r.right && sy + 12 > r.top && sy - 12 < r.bottom)) {
        el.hidden = true;
        return;
      }
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.opacity = String(Math.min(1, (this.heliosphere.alpha - minAlpha) / 0.35));
      el.hidden = false;
    };
    placeHelioLabel(this.helioLabelEl, this.heliosphere.noseWorld, 0.22);
    placeHelioLabel(this.shockLabelEl, this.heliosphere.shockWorld, 0.32);

    // Habitable Zone floating label (when layer active and not quiz-blind)
    if (this.layers.habitableZone && !this.quizBlind) {
      const v = vTmp.copy(this.habitableZone.labelWorld).applyMatrix4(cam.matrixWorldInverse);
      const depth = -v.z;
      const rawSx = depth > 0 ? w / 2 + (v.x / depth) * fy + this.shiftX : -999;
      const sy = depth > 0 ? h / 2 - (v.y / depth) * fy + this.shiftY : -999;
      // Measured once per text / resize (an offsetWidth read every frame forced a layout).
      if (!this.hzLabelW && !this.hzLabelEl.hidden) this.hzLabelW = this.hzLabelEl.offsetWidth;
      const halfW = Math.max(96, (this.hzLabelW || 210) * 0.5 + 10);
      const sx = Math.max(halfW, Math.min(w - halfW, rawSx));
      const blocked = this.blockers.some((r) => sx + halfW > r.left && sx - halfW < r.right && sy + 16 > r.top && sy - 16 < r.bottom);
      if (depth > 0 && sy > 54 && sy < h - 54 && !blocked) {
        this.hzLabelEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
        this.hzLabelEl.hidden = false;
      } else {
        this.hzLabelEl.hidden = true;
      }
    } else {
      this.hzLabelEl.hidden = true;
    }
  }

  private updateEducationalOverlays() {
    this.habitableZone.update(this.s, this.elapsedSec);
    const jup = this.nodes.get('jupiter');
    const jupLon = jup ? Math.atan2(-jup.world.z, jup.world.x) : 0;
    this.beltHighlight.update(this.s, this.elapsedSec, jupLon);
    if (this.axialBodyId) {
      const n = this.nodes.get(this.axialBodyId);
      if (n) this.axialAxis.update(n.world, n.R, n.tiltM);
      else this.axialAxis.hide();
    } else {
      this.axialAxis.hide();
    }
  }

  private updateQuizReticles() {
    const fb = this.quizFeedback;
    if (!fb || !fb.target) {
      this.quizTargetEl.hidden = true;
      this.quizGuessEl.hidden = true;
      return;
    }
    const isBelt = (id: SolarPickId | null | undefined) => id === 'mainBelt' || id === 'trojans' || id === 'kuiper';
    const maxR = Math.min(this.vw, this.vh) * 0.36;
    const place = (el: HTMLDivElement, id: SolarPickId | null | undefined, minR: number) => {
      if (!id || isBelt(id)) {
        el.hidden = true;
        return;
      }
      const pt = this.getScreenPoint(id);
      if (!pt || !pt.visible) {
        el.hidden = true;
        return;
      }
      const r = Math.max(minR, Math.min(maxR, (pt.rpx ?? 18) + 10));
      el.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0)`;
      el.style.setProperty('--qr', `${r.toFixed(1)}px`);
      el.hidden = false;
      // Suppress duplicate body label while quiz reticle displays its pill cleanly
      const bodyNode = this.nodes.get(id as BodyId);
      if (bodyNode) bodyNode.label.hidden = true;
    };
    place(this.quizTargetEl, fb.target, 22);
    place(this.quizGuessEl, fb.guess && fb.guess !== fb.target ? fb.guess : null, 18);
  }

  /** Project a body, probe, comet, or belt representative point to viewport CSS pixels. */
  getScreenPoint(id: SolarPickId): { x: number; y: number; visible: boolean; rpx?: number } | null {
    const w = this.vw;
    const h = this.vh;
    const fy = h / 2 / Math.tan((this.camera.fov * DEG) / 2);
    const projectWorld = (world: Vector3, rpx = 18) => {
      const v = vTmp.copy(world).applyMatrix4(this.camera.matrixWorldInverse);
      const depth = -v.z;
      if (depth <= 0) return { x: 0, y: 0, visible: false, rpx: 0 };
      const x = w / 2 + (v.x / depth) * fy + this.shiftX;
      const y = h / 2 - (v.y / depth) * fy + this.shiftY;
      const visible = x >= 8 && x <= w - 8 && y >= 8 && y <= h - 8;
      return { x, y, visible, rpx };
    };
    if (id === 'mainBelt' || id === 'trojans' || id === 'kuiper') {
      const [aIn, aOut] = BELT_AU_RANGES[id];
      const r = helioDistAt(((aIn + aOut) * 0.5) * AU_KM, this.s);
      let angle = 0.7;
      if (id === 'trojans') {
        const jup = this.nodes.get('jupiter');
        angle = (jup ? Math.atan2(-jup.world.z, jup.world.x) : 0) + Math.PI / 3;
      }
      // Try candidate angles to find one clearly on-screen and not blocked by UI
      const candidates = id === 'trojans' ? [angle, angle - (2 * Math.PI) / 3] : [0.7, 2.3, -0.8, -2.3, 0, Math.PI];
      for (const a of candidates) {
        const pt = projectWorld(vTmp2.set(Math.cos(a) * r, 0, -Math.sin(a) * r), 24);
        const blocked = this.blockers.some((b) => pt.x > b.left && pt.x < b.right && pt.y > b.top && pt.y < b.bottom);
        if (pt.visible && !blocked) return pt;
      }
      return projectWorld(vTmp2.set(Math.cos(angle) * r, 0, -Math.sin(angle) * r), 24);
    }
    const body = this.nodes.get(id as BodyId);
    if (body) return { x: body.sx, y: body.sy, visible: body.onScreen, rpx: body.rpx };
    const probe = this.probeNodes.get(id as ProbeId);
    if (probe) return { x: probe.sx, y: probe.sy, visible: probe.onScreen && probe.inCoverage, rpx: Math.max(14, probe.rpx) };
    const comet = this.cometNodes.get(id);
    if (comet) return { x: comet.sx, y: comet.sy, visible: comet.onScreen, rpx: Math.max(14, comet.rpx) };
    return null;
  }

  // -------------------------------------------------------------- input ----
  private bindInput() {
    const c = this.canvas;
    const ptrs = new Map<number, { x: number; y: number }>();
    let downAt = { x: 0, y: 0, t: 0 };
    let moved = false;
    let pinch = 0;
    const on = <K extends keyof HTMLElementEventMap>(el: EventTarget, type: K, fn: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
      el.addEventListener(type, fn as EventListener, o);
      this.offs.push(() => el.removeEventListener(type, fn as EventListener, o));
    };
    const touch = () => (this.lastInput = performance.now());
    on(c, 'pointerdown', touch);
    on(c, 'pointermove', touch);
    on(c, 'wheel', touch, { passive: true });
    on(window, 'keydown', touch);
    on(c, 'pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 1) {
        downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
        moved = false;
      }
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
      c.classList.add('grabbing');
    });
    on(c, 'pointermove', (e) => {
      const p = ptrs.get(e.pointerId);
      if (!p) {
        this.hover(e.clientX, e.clientY);
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) moved = true;
      if (!moved) return;
      if (ptrs.size === 1) {
        const f = this.flight;
        if (f) {
          f.az0 -= dx * 0.005;
          f.az1 -= dx * 0.005;
          f.el0 = Math.max(-1.45, Math.min(1.45, f.el0 + dy * 0.005));
          f.el1 = Math.max(-1.45, Math.min(1.45, f.el1 + dy * 0.005));
        } else {
          this.az -= dx * 0.005;
          this.el = Math.max(-1.45, Math.min(1.45, this.el + dy * 0.005));
        }
      } else if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const dd = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0 && dd > 0) this.zoom(pinch / dd);
        pinch = dd;
      }
    });
    const up = (e: PointerEvent) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = 0;
      if (ptrs.size === 0) c.classList.remove('grabbing');
      if (e.type === 'pointerup' && ptrs.size === 0 && !moved && performance.now() - downAt.t < 600) this.click(e.clientX, e.clientY);
    };
    on(c, 'pointerup', up);
    on(c, 'pointercancel', up);
    on(
      c,
      'wheel',
      (e) => {
        e.preventDefault();
        const k = e.deltaMode === 1 ? 0.05 : 0.0016;
        this.zoom(Math.exp(e.deltaY * k));
      },
      { passive: false },
    );
    on(window, 'resize', () => this.resize());
  }

  private zoom(f: number) {
    if (this.compare) {
      this.compare.zoomK = Math.min(4, Math.max(0.15, this.compare.zoomK * f));
      return;
    }
    if (this.flight) {
      this.flight.zoomK = Math.min(20, Math.max(0.3, this.flight.zoomK * f));
      return;
    }
    this.dist = Math.min(this.maxDist(), Math.max(this.minDist(), this.dist * f));
    if (this.sT < 1) this.sCamK = this.dist / this.camRef(this.focus, this.s);
  }

  pickAt(x: number, y: number, includeBelts = this.pickIncludeBelts): SolarPickId | null {
    let best: SolarPickId | null = null;
    let bestScore = Infinity;
    for (const n of this.nodes.values()) {
      if (!n.onScreen) continue;
      if (n.def.kind === 'moon' && !this.quizBlind && n.label.hidden && n.def.id !== this.selected && n.rpx < 4) continue;
      if (n.def.kind === 'moon' && this.quizBlind && n.def.parent) {
        const p = this.nodes.get(n.def.parent);
        if (p && p.onScreen && Math.hypot(n.sx - p.sx, n.sy - p.sy) < Math.max(8, p.rpx * 0.7) && n.rpx < 2) continue;
      }
      const d = Math.hypot(x - n.sx, y - n.sy);
      const r = Math.max(n.rpx, this.quizBlind ? 22 : 16);
      if (d > r) continue;
      // In blind quiz mode, prioritize a directly-clicked moon over its large parent planet disc behind it
      const score = this.quizBlind
        ? n.def.kind === 'moon'
          ? d * 0.5
          : n.rpx >= 16
            ? 12 + n.depth * 1e-9
            : 14 + d
        : n.rpx >= 16
          ? n.depth * 1e-9
          : 1 + d;
      if (score < bestScore) {
        bestScore = score;
        best = n.def.id;
      }
    }
    if (this.layers.probes) {
      for (const p of this.probeNodes.values()) {
        if (!p.onScreen || !p.inCoverage) continue;
        const d = Math.hypot(x - p.sx, y - p.sy);
        if (d > (this.quizBlind ? 24 : 18)) continue;
        const score = 1.5 + d;
        if (score < bestScore) {
          bestScore = score;
          best = p.spec.id;
        }
      }
    }
    if (this.layers.comets) {
      for (const c of this.cometNodes.values()) {
        if (!c.onScreen) continue;
        const d = Math.hypot(x - c.sx, y - c.sy);
        if (d > 18) continue;
        const score = 1.8 + d;
        if (score < bestScore) {
          bestScore = score;
          best = c.rec.id as `comet-${string}`;
        }
      }
    }
    if (!best && includeBelts) {
      const beltHit = this.pickBeltAt(x, y);
      if (beltHit) return beltHit;
    }
    return best;
  }

  private pickBeltAt(x: number, y: number): BeltKind | null {
    const w = this.vw;
    const h = this.vh;
    if (w <= 0 || h <= 0) return null;
    const ndcX = (x / w) * 2 - 1;
    const ndcY = -(y / h) * 2 + 1;
    const origin = vTmp.copy(this.camera.position);
    const farPt = vTmp2.set(ndcX, ndcY, 0.5).unproject(this.camera);
    const dir = farPt.sub(origin).normalize();
    if (Math.abs(dir.y) < 1e-5) return null;
    const t = -origin.y / dir.y;
    if (t <= 0) return null;
    const hx = origin.x + dir.x * t;
    const hz = origin.z + dir.z * t;
    const r = Math.hypot(hx, hz);
    const inBand = (minAu: number, maxAu: number) => r >= helioDistAt(minAu * AU_KM, this.s) && r <= helioDistAt(maxAu * AU_KM, this.s);
    if (this.layers.mainBelt && inBand(1.95, 3.55)) return 'mainBelt';
    if (this.layers.trojans && inBand(4.5, 6.0)) {
      const jup = this.nodes.get('jupiter');
      if (jup) {
        const hitLon = Math.atan2(-hz, hx);
        const jupLon = Math.atan2(-jup.world.z, jup.world.x);
        const diff = Math.abs(Math.atan2(Math.sin(hitLon - jupLon), Math.cos(hitLon - jupLon))) / DEG;
        if (diff >= 20 && diff <= 110) return 'trojans';
      }
    }
    if (this.layers.kuiper && inBand(25.5, 68.0)) return 'kuiper';
    return null;
  }

  private click(x: number, y: number) {
    if (this.compare) return;
    const id = this.pickAt(x, y);
    if (this.pickInterceptor && this.pickInterceptor(id, x, y)) return;
    if (!id || id === 'mainBelt' || id === 'trojans' || id === 'kuiper') return;
    this.flyTo(id);
    this.hooks.onFocus(id);
  }

  private hover(x: number, y: number) {
    this.canvas.classList.toggle('pointing', !this.compare && (!!this.pickInterceptor || !!this.pickAt(x, y)));
  }

  /** Viewport size, read once per resize: per-frame this.vw reads after the label writes forced a layout. */
  private hzLabelW = 0;
  private vw = innerWidth;
  private vh = innerHeight;
  resize() {
    this.vw = innerWidth;
    this.vh = innerHeight;
    this.hzLabelW = 0;
    const w = this.vw;
    const h = this.vh;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ teardown ----
  dispose(): { geometries: number; textures: number; programs: number } {
    if (this.disposed) return { geometries: 0, textures: 0, programs: 0 };
    const before = {
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      programs: this.renderer.info.programs?.length ?? 0,
    };
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.sdoAbort?.abort();
    this.sdoAbort = null;
    for (const off of this.offs) off();
    this.offs = [];

    this.closeCompare();
    if (this.cut) {
      this.cut.faces.mat.dispose();
      for (const l of this.cut.labels) l.remove();
      this.cut = null;
    }
    this.belts.dispose();
    this.heliosphere.dispose();
    this.habitableZone.dispose();
    this.beltHighlight.dispose();
    this.axialAxis.dispose();
    for (const c of this.cometNodes.values()) disposeCometVisual(c);
    this.cometNodes.clear();
    disposeCometSharedAssets();

    for (const p of this.probeNodes.values()) {
      if (p.modelRoot) disposeObject3D(p.modelRoot);
      p.trajLine?.geometry.dispose();
      p.trajMat?.dispose();
      p.label.remove();
    }
    this.probeNodes.clear();
    this.models.dispose();

    for (const t of this.sdoTextures.values()) t.dispose();
    this.sdoTextures.clear();
    for (const u of this.sdoBlobUrls.values()) URL.revokeObjectURL(u);
    this.sdoBlobUrls.clear();

    this.scene.traverse((o) => {
      const m = o as Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mat of mats) {
        for (const v of Object.values((mat as ShaderMaterial).uniforms ?? {})) {
          const t = (v as Uniform).value as Texture | null;
          if (t && (t as Texture).isTexture) t.dispose();
        }
        const map = (mat as SpriteMaterial).map;
        if (map) map.dispose();
        mat.dispose();
      }
    });
    this.loader.dispose();
    this.sphere.dispose();
    this.scene.clear();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    disposeInteriorShared();
    this.canvas.remove();
    this.labelsEl.remove();
    this.cutLabelsEl.remove();
    this.quizOverlayEl.remove();
    this.nodes.clear();
    solarStats.live--;
    return before;
  }

  get isDisposed() {
    return this.disposed;
  }

  helioKm(id: BodyId): number {
    const n = this.nodes.get(id)!;
    if (n.def.kind !== 'moon') return n.relKm.length();
    return vTmp.copy(n.relKm).add(this.nodes.get(n.def.parent!)!.relKm).length();
  }

  trueHelio(id: BodyId, out: Vector3): Vector3 {
    const n = this.nodes.get(id)!;
    out.copy(n.relKm);
    if (n.def.kind === 'moon') out.add(this.nodes.get(n.def.parent!)!.relKm);
    return out;
  }

  /** True instantaneous heliocentric velocity of Earth (km/s, scene axes) via symmetric ±1 h central difference. */
  earthVelKmS(out: Vector3): Vector3 {
    const earth = this.nodes.get('earth')!.def;
    const dtMs = 3_600_000;
    const p1 = relativePosition(earth, new Date(this.simMs - dtMs), 0, null, vTmp3);
    const p2 = relativePosition(earth, new Date(this.simMs + dtMs), 0, null, vTmp4);
    return out.copy(p2).sub(p1).divideScalar((2 * dtMs) / 1000);
  }
}
