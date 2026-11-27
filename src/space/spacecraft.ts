/**
 * Real 3D spacecraft & launch vehicle manager with lazy loading, smart distance LOD,
 * physically based solar lighting, Earthshine bounce, true Earth eclipse shadows (umbra +
 * atmospheric penumbra sunset tint), and realistic orbital attitude.
 *
 * 18 optimized GLB models (official NASA 3D Resources + MIT Tiangong):
 *  - iss, tiangong, hubble, jwst, chandra, fermi, sdo, goes, aqua, aura,
 *    landsat8, sentinel6, suomi, gpm, icesat2, tdrs, cubesat, rocket (Saturn V)
 *
 * 8 engineering-accurate procedural PBR models (SpaceX/constellation/active launchers):
 *  - starlink (10,500+ LEO), broadband (OneWeb/Kuiper), gnss (GPS/Galileo/GLONASS/BeiDou),
 *    falcon9, soyuz, longmarch, ariane, electron
 *
 * Zero bytes of 3D models or decoders are loaded at initial boot: loaders, decoders,
 * procedural space PMREM environment and models initialize lazily on demand.
 */
import {
  AdditiveBlending,
  BackSide,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Euler,
  Group,
  HemisphereLight,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PMREMGenerator,
  Points,
  Quaternion,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Texture,
  Uniform,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { KM, latLonToLocal } from '../astro/astro';
import { relief } from '../globe/relief';
import type { PadGroup } from '../layers/launches';
import type { SatMeta } from '../layers/sat.worker';
import type { FrameCtx } from '../layers/types';
import type { ProceduralId } from './procedural';

type ProceduralModule = typeof import('./procedural');
let proceduralP: Promise<ProceduralModule> | null = null;
/** Procedural craft builders + NASA PBR tweaks: code-split, fetched with the first 3D model. */
const loadProcedural = () => (proceduralP ??= import('./procedural'));

export type GlbModelId =
  | 'iss'
  | 'tiangong'
  | 'hubble'
  | 'jwst'
  | 'chandra'
  | 'fermi'
  | 'sdo'
  | 'goes'
  | 'aqua'
  | 'aura'
  | 'landsat8'
  | 'sentinel6'
  | 'suomi'
  | 'gpm'
  | 'icesat2'
  | 'tdrs'
  | 'cubesat'
  | 'rocket';

export type ModelId = GlbModelId | ProceduralId;

export const NORAD_ISS = 25544;
export const NORAD_HUBBLE = 20580;
export const NORAD_TIANGONG = 48274;
export const NORAD_CHANDRA = 25867;
export const NORAD_FERMI = 33053;
export const NORAD_SDO = 36395;

/** Sun-Earth L2 nominal distance (km) and halo orbit parameters for JWST. */
export const JWST_L2_KM = 1_500_000;
const JWST_HALO_IN_KM = 260_000;
const JWST_HALO_OUT_KM = 115_000;
const JWST_HALO_PERIOD_MS = 168 * 86_400_000; // ~5.5-month L2 halo period

interface ModelSpec {
  /** GLB asset URL (mutually exclusive with procedural). */
  url?: string;
  /** Procedural PBR generator id (mutually exclusive with url). */
  procedural?: ProceduralId;
  /** Target maximum bounding dimension in scene units (Earth radii). */
  targetSize: number;
  /** Distance from camera where 3D LOD begins appearing (Earth radii). */
  fadeStart: number;
  /** Distance from camera where 3D LOD reaches full size (Earth radii). */
  fadeFull: number;
  /** Recommended Ride-Along / close-up camera distance (Earth radii). */
  rideDist: number;
  /** Closest allowed zoom distance (Earth radii). */
  minDist: number;
  /** Anchor bottom of bounding box at y=0 (true for launch pad rockets). */
  anchorBottom?: boolean;
  /** Canonical alignment rotation applied inside the normalized pivot. */
  alignEuler?: [number, number, number];
}

const ROCKET_BASE = {
  targetSize: 0.0085,
  fadeStart: 0.36,
  fadeFull: 0.13,
  rideDist: 0.020,
  minDist: 0.006,
  anchorBottom: true,
} as const;

const SAT_BASE = {
  targetSize: 0.0105,
  fadeStart: 0.16,
  fadeFull: 0.055,
  rideDist: 0.025,
  minDist: 0.005,
} as const;

export const MODEL_SPECS: Record<ModelId, ModelSpec> = {
  // Crewed stations
  iss: {
    url: '/assets/models/iss.glb',
    targetSize: 0.017,
    fadeStart: 0.24,
    fadeFull: 0.09,
    rideDist: 0.036,
    minDist: 0.007,
  },
  tiangong: {
    url: '/assets/models/tiangong.glb',
    targetSize: 0.0145,
    fadeStart: 0.22,
    fadeFull: 0.08,
    rideDist: 0.031,
    minDist: 0.006,
  },

  // Space telescopes & solar/astrophysics observatories
  hubble: {
    url: '/assets/models/hubble.glb',
    targetSize: 0.0105,
    fadeStart: 0.16,
    fadeFull: 0.055,
    rideDist: 0.025,
    minDist: 0.005,
  },
  jwst: {
    url: '/assets/models/jwst.glb',
    targetSize: 0.0155,
    fadeStart: 2.2,
    fadeFull: 0.18,
    rideDist: 0.034,
    minDist: 0.007,
  },
  chandra: { url: '/assets/models/chandra.glb', ...SAT_BASE, targetSize: 0.011, rideDist: 0.026 },
  fermi: { url: '/assets/models/fermi.glb', ...SAT_BASE, targetSize: 0.0105, rideDist: 0.025 },
  sdo: { url: '/assets/models/sdo.glb', ...SAT_BASE, targetSize: 0.0105, rideDist: 0.025 },

  // Exact Earth-observation, weather & relay spacecraft
  goes: { url: '/assets/models/goes.glb', ...SAT_BASE, targetSize: 0.011, fadeStart: 0.18, rideDist: 0.026 },
  tdrs: { url: '/assets/models/tdrs.glb', ...SAT_BASE, targetSize: 0.011, fadeStart: 0.18, rideDist: 0.026 },
  landsat8: { url: '/assets/models/landsat8.glb', ...SAT_BASE, alignEuler: [Math.PI * 0.5, 0, 0] },
  aqua: { url: '/assets/models/aqua.glb', ...SAT_BASE },
  aura: { url: '/assets/models/aura.glb', ...SAT_BASE },
  sentinel6: { url: '/assets/models/sentinel6.glb', ...SAT_BASE },
  suomi: { url: '/assets/models/suomi.glb', ...SAT_BASE },
  gpm: { url: '/assets/models/gpm.glb', ...SAT_BASE },
  icesat2: { url: '/assets/models/icesat2.glb', ...SAT_BASE },
  cubesat: { url: '/assets/models/cubesat.glb', targetSize: 0.0075, fadeStart: 0.14, fadeFull: 0.045, rideDist: 0.019, minDist: 0.004 },

  // Engineering-accurate mega-constellation & GNSS spacecraft
  starlink: { procedural: 'starlink', targetSize: 0.0105, fadeStart: 0.15, fadeFull: 0.05, rideDist: 0.024, minDist: 0.005 },
  broadband: { procedural: 'broadband', targetSize: 0.0095, fadeStart: 0.15, fadeFull: 0.05, rideDist: 0.023, minDist: 0.005 },
  gnss: { procedural: 'gnss', targetSize: 0.011, fadeStart: 0.18, fadeFull: 0.06, rideDist: 0.026, minDist: 0.005 },

  // Active launch vehicles on launch pads
  rocket: { url: '/assets/models/rocket.glb', ...ROCKET_BASE },
  falcon9: { procedural: 'falcon9', ...ROCKET_BASE },
  soyuz: { procedural: 'soyuz', ...ROCKET_BASE },
  longmarch: { procedural: 'longmarch', ...ROCKET_BASE },
  ariane: { procedural: 'ariane', ...ROCKET_BASE },
  electron: { procedural: 'electron', ...ROCKET_BASE },
};

function isRocketModel(id: ModelId): boolean {
  return id === 'rocket' || id === 'falcon9' || id === 'soyuz' || id === 'longmarch' || id === 'ariane' || id === 'electron';
}

/**
 * Match every live catalog satellite to its true real-world 3D model (or closest architectural family).
 */
export function modelForSatellite(meta: SatMeta): ModelId {
  // 1. Exact NORAD ID matches for famous spacecraft
  if (meta.id === NORAD_ISS) return 'iss';
  if (meta.id === NORAD_TIANGONG) return 'tiangong';
  if (meta.id === NORAD_HUBBLE) return 'hubble';
  if (meta.id === NORAD_CHANDRA) return 'chandra';
  if (meta.id === NORAD_FERMI) return 'fermi';
  if (meta.id === NORAD_SDO) return 'sdo';

  const n = meta.name.toUpperCase();

  // 2. Named crewed stations & exact NASA/NOAA/ESA missions
  if (/^ISS \(/.test(n)) return 'iss';
  if (/^CSS \(|TIANHE|TIANGONG|WENTIAN|MENGTIAN/.test(n)) return 'tiangong';
  if (/^LANDSAT/.test(n)) return 'landsat8';
  if (/^AQUA$|^TERRA$|^TERRA\b/.test(n)) return 'aqua';
  if (/^AURA$/.test(n)) return 'aura';
  if (/^GPM/.test(n)) return 'gpm';
  if (/^ICESAT/.test(n)) return 'icesat2';
  if (/^SUOMI|^NOAA \d|^JPSS|^METOP/.test(n)) return 'suomi';
  if (/^SENTINEL|^JASON/.test(n)) return 'sentinel6';
  if (/\bGOES[\s-]\d|^METEOSAT|^HIMAWARI|^FENGYUN|^FY-[24]|^ELEKTRO|^GEO-KOMPSAT/.test(n)) return 'goes';
  if (/^TDRS/.test(n)) return 'tdrs';
  if (/^CXO$|CHANDRA/.test(n)) return 'chandra';
  if (/^FGRST|FERMI|GLAST/.test(n)) return 'fermi';
  if (/^SDO$/.test(n)) return 'sdo';

  // 3. Mega-constellations (Starlink = 10,592 live sats; OneWeb + Kuiper = 1,042 live sats)
  if (meta.cat === 'starlink' || n.startsWith('STARLINK')) return 'starlink';
  if (meta.cat === 'oneweb' || meta.cat === 'kuiper' || n.startsWith('ONEWEB') || n.includes('KUIPER') || n.startsWith('IRIDIUM') || n.startsWith('GLOBALSTAR')) {
    return 'broadband';
  }

  // 4. Navigation constellations (GPS/NAVSTAR, Galileo, GLONASS, BeiDou, QZSS, IRNSS)
  if (meta.cat === 'gnss' || meta.cat === 'meo' || /NAVSTAR|GPS |GALILEO|GSAT0|GLONASS|BEIDOU|IRNSS|QZS/.test(n)) {
    return 'gnss';
  }

  // 5. CubeSats & nanosatellites (Flock/Dove, Lemur, Spire, Planet, etc.)
  if (/CUBESAT|FLOCK|DOVE|LEMUR|SPIRE|NANOSAT|SWARM|SPACEBEE|ICEYE|HAWK|CAPELLA|SKYSAT|1U|2U|3U|6U/.test(n)) {
    return 'cubesat';
  }

  // 6. Geostationary & HEO communications / relay satellites
  if (meta.cat === 'geo' || meta.cat === 'heo') return 'tdrs';

  // 7. Other LEO Earth-observation / science spacecraft
  return 'landsat8';
}

export interface EclipseLighting {
  /** 0 = deep Earth umbra shadow, 1 = full direct sunlight. */
  sunFactor: number;
  /** 0..1 warm reddish-amber atmospheric sunset/sunrise glow in Earth's penumbra. */
  penumbra: number;
  /** 0..1 blue reflected albedo light from the sunlit Earth directly below. */
  earthshine: number;
}

/**
 * Physical Earth shadow (umbra + penumbra) and Earthshine calculation at a world position.
 * Earth is a unit sphere (R = 1) at the origin.
 */
export function computeEclipseLighting(pos: Vector3, sunDir: Vector3): EclipseLighting {
  const r = pos.length();
  if (r < 1e-4) return { sunFactor: 1, penumbra: 0, earthshine: 0 };

  const ps = pos.dot(sunDir);
  let sunFactor = 1;
  if (ps < 0) {
    const d = -ps;
    const perp = Math.sqrt(Math.max(0, r * r - ps * ps));
    const sunAng = 0.004653;
    const halfBand = Math.max(0.012, d * sunAng);
    const rUmbra = 1.0 - halfBand;
    const rPenumbra = 1.0 + halfBand;
    if (rUmbra > 0) {
      sunFactor = MathUtils.smoothstep(perp, rUmbra, rPenumbra);
    } else if (perp < rPenumbra) {
      sunFactor = MathUtils.lerp(0.65, 1.0, MathUtils.clamp(perp / rPenumbra, 0, 1));
    }
  }

  const penumbra = 4 * sunFactor * (1 - sunFactor);
  const subSun = ps / r;
  const earthDay = MathUtils.smoothstep(subSun, -0.22, 0.42);
  const solidAngle = Math.min(1, 1 / (r * r));
  const earthshine = earthDay * solidAngle;

  return { sunFactor, penumbra, earthshine };
}

/** Compute JWST's physical position in a halo orbit around Sun-Earth L2 (scene units, Earth radii). */
export function jwstPosition(nowMs: number, sunDir: Vector3, out = new Vector3()): Vector3 {
  const antiSun = _tmpA.copy(sunDir).negate().normalize();
  const ref = Math.abs(antiSun.y) < 0.9 ? _Y : _X;
  const u = _tmpB.crossVectors(ref, antiSun).normalize();
  const v = _tmpC.crossVectors(antiSun, u).normalize();

  const phase = ((nowMs - Date.UTC(2022, 0, 24)) / JWST_HALO_PERIOD_MS) * Math.PI * 2;
  const distL2 = JWST_L2_KM * KM;
  return out
    .copy(antiSun)
    .multiplyScalar(distL2)
    .addScaledVector(u, Math.cos(phase) * JWST_HALO_IN_KM * KM)
    .addScaledVector(v, Math.sin(phase) * JWST_HALO_OUT_KM * KM);
}

function lodWeight(camDist: number, spec: ModelSpec): number {
  return 1 - MathUtils.smoothstep(camDist, spec.fadeFull, spec.fadeStart);
}

const _Y = new Vector3(0, 1, 0);
const _X = new Vector3(1, 0, 0);
const _tmpA = new Vector3();
const _tmpB = new Vector3();
const _tmpC = new Vector3();
const _tmpD = new Vector3();
const _tmpE = new Vector3();
const _tmpMat = new Matrix4();
const _tmpQuat = new Quaternion();
const _sunWhite = new Color(0xfffaf0);
const _sunSunset = new Color(0xff6b2b);
const _earthBlue = new Color(0x5faaff);
const _nightBlue = new Color(0x22385c);

const JWST_MARKER_VERT = /* glsl */ `
  uniform float uPixelRatio;
  uniform float uFade;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float dist = max(-mv.z, 0.001);
    gl_PointSize = (1.0 - uFade) * 9.0 * uPixelRatio * clamp(20.0 / dist, 0.7, 1.8);
    gl_Position = projectionMatrix * mv;
  }
`;
const JWST_MARKER_FRAG = /* glsl */ `
  uniform float uFade;
  void main() {
    if (uFade > 0.98) discard;
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(q, q);
    if (r2 > 1.0) discard;
    float core = exp(-r2 * 10.0);
    float halo = exp(-r2 * 2.5) * 0.35;
    vec3 col = vec3(1.0, 0.84, 0.42) * (core * 1.8 + halo) * (1.0 - uFade);
    gl_FragColor = vec4(col, 1.0);
  }
`;

interface LoadedTemplate {
  scene: Group;
  materials: MeshStandardMaterial[];
}

interface CraftInstance {
  key: string;
  modelId: ModelId;
  root: Group;
  materials: MeshStandardMaterial[];
  alpha: number;
  targetAlpha: number;
  lighting: EclipseLighting;
  camDist: number;
  activeThisFrame: boolean;
  satIndex: number;
  ready: boolean;
}

export interface SatProxy {
  ready: boolean;
  visible: boolean;
  metas: SatMeta[];
  groupVisible: boolean[];
  worldOf(index: number, out?: Vector3): Vector3;
  velWorldOf(index: number, out?: Vector3): Vector3;
  indexOf(noradId: number): number;
  isGroupVisible(index: number): boolean;
  setModelHides(indices: number[], fades: number[]): void;
  nearestWithin(camPos: Vector3, maxDist: number): number;
}

export interface SpacecraftUpdateInput {
  ctx: FrameCtx;
  sats: SatProxy;
  selectedSatIndex: number;
  followedSatIndex: number;
  pads: PadGroup[];
  launchesVisible: boolean;
  selectedPadKey: string | null;
  jwstSelected: boolean;
  skyMode: boolean;
}

export class SpacecraftManager {
  group = new Group();
  jwstPos = new Vector3();
  closestCraftDist = Infinity;
  primaryLighting: EclipseLighting = { sunFactor: 1, penumbra: 0, earthshine: 0 };
  activeModels: { key: string; modelId: ModelId; alpha: number; camDist: number; sunFactor: number; earthshine: number }[] = [];

  private renderer: WebGLRenderer;
  private gltfLoader: GLTFLoader | null = null;
  private loadersReady: Promise<GLTFLoader> | null = null;
  private dracoLoader: DRACOLoader | null = null;
  private ktx2Loader: KTX2Loader | null = null;
  private envMap: Texture | null = null;
  private envRT: WebGLRenderTarget | null = null;

  private sunLight: DirectionalLight;
  private sunTarget = new Object3D();
  private earthLight: DirectionalLight;
  private earthTarget = new Object3D();
  private spaceAmbient: HemisphereLight;

  private jwstMarker: Points;
  private jwstMarkerGeo: BufferGeometry;
  private jwstMarkerMat: ShaderMaterial;

  private templateCache = new Map<ModelId, Promise<LoadedTemplate>>();
  private instances = new Map<string, CraftInstance>();
  private lastNearestScan = 0;
  private cachedNearestSat = -1;

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
    this.group.name = 'spacecraft-3d';
    // A render target's pixels die with the WebGL context (bitmap textures are re-uploaded by core/textures).
    renderer.domElement.addEventListener('webglcontextrestored', () => this.rebuildEnvMap());

    this.sunLight = new DirectionalLight(0xfffaf0, 0);
    this.sunLight.target = this.sunTarget;
    this.earthLight = new DirectionalLight(0x5faaff, 0);
    this.earthLight.target = this.earthTarget;
    this.spaceAmbient = new HemisphereLight(0x283a5c, 0x0b1526, 0);

    this.group.add(this.sunLight, this.sunTarget, this.earthLight, this.earthTarget, this.spaceAmbient);

    this.jwstMarkerGeo = new BufferGeometry();
    this.jwstMarkerGeo.setAttribute('position', new BufferAttribute(new Float32Array(3), 3));
    this.jwstMarkerMat = new ShaderMaterial({
      vertexShader: JWST_MARKER_VERT,
      fragmentShader: JWST_MARKER_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uPixelRatio: new Uniform(Math.min(devicePixelRatio, 2)),
        uFade: new Uniform(0),
      },
    });
    this.jwstMarker = new Points(this.jwstMarkerGeo, this.jwstMarkerMat);
    this.jwstMarker.frustumCulled = false;
    this.jwstMarker.renderOrder = 20;
    this.group.add(this.jwstMarker);
  }

  /** Lazily build the lightweight procedural space PBR environment map once on first 3D craft load. */
  private proc: ProceduralModule | null = null;
  private ensureEnvMap(): Texture {
    if (this.envMap) return this.envMap;
    this.envRT = this.renderEnvMap();
    this.envMap = this.envRT.texture;
    return this.envMap;
  }

  /** After a context restore: render the environment again and hand it to every material that used the old one. */
  private rebuildEnvMap() {
    if (!this.envRT) return;
    const old = this.envRT;
    this.envRT = this.renderEnvMap();
    this.envMap = this.envRT.texture;
    let n = 0;
    const swap = (m: unknown) => {
      const std = m as MeshStandardMaterial;
      if (std?.isMeshStandardMaterial && std.envMap === old.texture) {
        std.envMap = this.envMap;
        std.needsUpdate = true;
        n++;
      }
    };
    const walk = (root: Object3D) =>
      root.traverse((o) => {
        const mat = (o as Mesh).material;
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach(swap);
      });
    walk(this.group);
    for (const p of this.templateCache.values()) void p.then((tpl) => walk(tpl.scene)).catch(() => {});
    old.dispose();
    console.info(`[spacecraft] WebGL context restored: environment map rebuilt (${n} live materials)`);
  }

  private renderEnvMap(): WebGLRenderTarget {
    const pmrem = new PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new Scene();
    envScene.background = new Color(0x05080f);

    const dome = new Mesh(new SphereGeometry(10, 24, 16), new MeshBasicMaterial({ color: 0x0b1220, side: BackSide }));
    envScene.add(dome);

    // Subtle ocean-blue Earthshine reflection hemisphere below
    const earthGlow = new Mesh(
      new SphereGeometry(6, 24, 12, 0, Math.PI * 2, Math.PI * 0.54, Math.PI * 0.46),
      new MeshBasicMaterial({ color: 0x265ea6, side: BackSide }),
    );
    envScene.add(earthGlow);

    // Warm crisp solar reflection lobes so gold mirrors, Kapton foil & copper solar arrays gleam naturally
    const sunSpec = new Mesh(new SphereGeometry(1.3, 16, 12), new MeshBasicMaterial({ color: 0xfff4dd }));
    sunSpec.position.set(5.5, 4.2, 4.0);
    envScene.add(sunSpec);

    const warmFill = new Mesh(new SphereGeometry(1.1, 14, 10), new MeshBasicMaterial({ color: 0xffe4b8 }));
    warmFill.position.set(-4.0, 3.8, -4.2);
    envScene.add(warmFill);

    const rimSpec = new Mesh(new SphereGeometry(0.9, 12, 10), new MeshBasicMaterial({ color: 0x9ac6ff }));
    rimSpec.position.set(-4.5, -5.0, -3.5);
    envScene.add(rimSpec);

    const rt = pmrem.fromScene(envScene, 0.04);
    for (const mesh of [dome, earthGlow, sunSpec, warmFill, rimSpec]) {
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
    }
    pmrem.dispose();
    return rt;
  }

  /** Lazily code-split & initialize GLTF + Draco + KTX2 + Meshopt loaders only when a GLB is requested. */
  private ensureLoaders(): Promise<GLTFLoader> {
    if (this.gltfLoader) return Promise.resolve(this.gltfLoader);
    if (this.loadersReady) return this.loadersReady;
    this.ensureEnvMap();
    this.loadersReady = Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three/examples/jsm/loaders/DRACOLoader.js'),
      import('three/examples/jsm/loaders/KTX2Loader.js'),
      import('three/examples/jsm/libs/meshopt_decoder.module.js'),
      loadProcedural(),
    ]).then(([{ GLTFLoader }, { DRACOLoader }, { KTX2Loader }, { MeshoptDecoder }, proc]) => {
      this.proc = proc;
      this.dracoLoader = new DRACOLoader();
      this.dracoLoader.setDecoderPath('/assets/draco/');

      this.ktx2Loader = new KTX2Loader();
      this.ktx2Loader.setTranscoderPath('/assets/basis/');
      this.ktx2Loader.detectSupport(this.renderer);

      const loader = new GLTFLoader();
      loader.setDRACOLoader(this.dracoLoader);
      loader.setKTX2Loader(this.ktx2Loader);
      loader.setMeshoptDecoder(MeshoptDecoder);
      this.gltfLoader = loader;
      return loader;
    });
    return this.loadersReady;
  }

  /** Normalize any raw Object3D (GLB or procedural) into a unit-sized, centered/bottom-anchored pivot. */
  private normalizeRaw(modelId: ModelId, raw: Object3D, spec: ModelSpec): LoadedTemplate {
    raw.updateMatrixWorld(true);
    const box = new Box3().setFromObject(raw);
    const size = box.getSize(new Vector3());
    const center = box.getCenter(new Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 1e-6);
    const scale = 1 / maxDim;

    const inner = new Group();
    raw.scale.multiplyScalar(scale);
    raw.position.set(
      -center.x * scale,
      spec.anchorBottom ? -box.min.y * scale : -center.y * scale,
      -center.z * scale,
    );
    inner.add(raw);
    if (spec.alignEuler) {
      inner.rotation.copy(new Euler(spec.alignEuler[0], spec.alignEuler[1], spec.alignEuler[2]));
    }

    const pivot = new Group();
    pivot.add(inner);

    const env = this.ensureEnvMap();
    const materials: MeshStandardMaterial[] = [];
    pivot.traverse((obj) => {
      if ((obj as Mesh).isMesh) {
        const mesh = obj as Mesh;
        mesh.frustumCulled = false;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && (m as MeshStandardMaterial).isMeshStandardMaterial) {
            const std = m as MeshStandardMaterial;
            if (spec.url) {
              if (!this.proc) throw new Error('procedural module not loaded before a GLB model');
              this.proc.enhanceNasaPbrMaterial(modelId, std);
            }
            std.envMap = env;
            std.envMapIntensity = 0.7;
            // NASA GLBs mark most parts alphaMode BLEND + doubleSided. three.js draws transparent double-sided
            // meshes in two passes and flags `needsUpdate` for each, re-deriving the shader program per mesh per
            // frame (~1,100 times a frame for the ISS: 28 fps). One pass keeps the look and the program cached.
            if (std.transparent && std.side === DoubleSide) std.forceSinglePass = true;
            if (std.metalness > 0.88 && std.roughness < 0.12) std.roughness = 0.16;
            std.needsUpdate = true;
            materials.push(std);
          }
        }
      }
    });

    return { scene: pivot, materials };
  }

  /** Load or build, normalize, and cache a spacecraft/rocket model on first demand. */
  private loadTemplate(modelId: ModelId): Promise<LoadedTemplate> {
    const existing = this.templateCache.get(modelId);
    if (existing) return existing;
    const spec = MODEL_SPECS[modelId];

    let p: Promise<LoadedTemplate>;
    if (spec.procedural) {
      const id = spec.procedural;
      p = loadProcedural().then((proc) => {
        this.proc = proc;
        return this.normalizeRaw(modelId, proc.buildProceduralCraft(id, this.ensureEnvMap()), spec);
      });
    } else if (spec.url) {
      p = this.ensureLoaders()
        .then((loader) => loader.loadAsync(spec.url!))
        .then((gltf) => this.normalizeRaw(modelId, gltf.scene, spec));
    } else {
      return Promise.reject(new Error(`No asset source for ${modelId}`));
    }

    p.catch((err) => {
      console.warn(`[spacecraft] failed to load ${modelId}:`, err);
      this.templateCache.delete(modelId);
    });
    this.templateCache.set(modelId, p);
    return p;
  }

  /** Get or create a live 3D instance slot, lazily triggering GLB/procedural creation if needed. */
  private acquire(key: string, modelId: ModelId, satIndex: number): CraftInstance {
    let inst = this.instances.get(key);
    // If a launch pad's upcoming rocket changed model family, rebuild its slot cleanly.
    if (inst && inst.modelId !== modelId) {
      this.group.remove(inst.root);
      this.instances.delete(key);
      inst = undefined;
    }
    if (inst) {
      inst.satIndex = satIndex;
      inst.activeThisFrame = true;
      return inst;
    }
    const root = new Group();
    root.name = `craft-${key}`;
    root.visible = false;
    this.group.add(root);
    inst = {
      key,
      modelId,
      root,
      materials: [],
      alpha: 0,
      targetAlpha: 0,
      lighting: { sunFactor: 1, penumbra: 0, earthshine: 0 },
      camDist: Infinity,
      activeThisFrame: true,
      satIndex,
      ready: false,
    };
    this.instances.set(key, inst);

    this.loadTemplate(modelId)
      .then((tpl) => {
        const clone = tpl.scene.clone(true);
        const clonedMats: MeshStandardMaterial[] = [];
        const matMap = new Map<MeshStandardMaterial, MeshStandardMaterial>();
        clone.traverse((obj) => {
          if (!(obj as Mesh).isMesh) return;
          const mesh = obj as Mesh;
          const swap = (m: any) => {
            if (!m?.isMeshStandardMaterial) return m;
            const std = m as MeshStandardMaterial;
            let c = matMap.get(std);
            if (!c) {
              const cloned = std.clone();
              cloned.envMap = this.envMap;
              matMap.set(std, cloned);
              clonedMats.push(cloned);
              c = cloned;
            }
            return c;
          };
          mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
        });
        inst!.root.add(clone);
        inst!.materials = clonedMats;
        inst!.ready = true;
      })
      .catch(() => {});

    return inst;
  }

  /** Orient an orbital spacecraft using realistic LVLH, Sun-pointing, or astronomical observatory attitude. */
  private orientOrbital(inst: CraftInstance, pos: Vector3, vel: Vector3, sunDir: Vector3) {
    const radial = _tmpA.copy(pos).normalize(); // Zenith (+Y)

    if (inst.modelId === 'hubble' || inst.modelId === 'chandra' || inst.modelId === 'fermi') {
      // Space telescopes point away from Earth and ~90° off the Sun to keep optics shaded.
      const sunPerp = _tmpB.copy(sunDir).addScaledVector(radial, -sunDir.dot(radial));
      if (sunPerp.lengthSq() < 1e-6) sunPerp.set(1, 0, 0);
      sunPerp.normalize();
      const side = _tmpC.crossVectors(radial, sunPerp).normalize();
      const bore = _tmpD.copy(radial).multiplyScalar(0.55).addScaledVector(side, 0.835).normalize();
      const right = _tmpE.crossVectors(bore, sunDir);
      if (right.lengthSq() < 1e-6) right.copy(radial);
      right.normalize();
      const up = _tmpC.crossVectors(right, bore).normalize();
      _tmpMat.makeBasis(right, up, bore);
      inst.root.quaternion.setFromRotationMatrix(_tmpMat);
      return;
    }

    if (inst.modelId === 'sdo') {
      // Solar Dynamics Observatory keeps its instruments locked directly onto the Sun!
      const fwd = _tmpB.copy(sunDir).normalize();
      const ref = Math.abs(fwd.y) < 0.9 ? _Y : _X;
      const right = _tmpC.crossVectors(ref, fwd).normalize();
      const up = _tmpD.crossVectors(fwd, right).normalize();
      _tmpMat.makeBasis(right, up, fwd);
      inst.root.quaternion.setFromRotationMatrix(_tmpMat);
      return;
    }

    // LVLH (Local Vertical Local Horizontal):
    // +X = prograde horizontal velocity, +Y = radial zenith (Earth is -Y nadir), +Z = cross-track normal
    const fwd = _tmpB.copy(vel);
    fwd.addScaledVector(radial, -fwd.dot(radial));
    if (fwd.lengthSq() < 1e-10) {
      fwd.crossVectors(Math.abs(radial.y) < 0.9 ? _Y : _X, radial);
    }
    fwd.normalize();
    const side = _tmpC.crossVectors(fwd, radial).normalize();
    _tmpMat.makeBasis(fwd, radial, side);
    inst.root.quaternion.setFromRotationMatrix(_tmpMat);
  }

  /** Orient JWST at L2: 5-layer Kapton sunshield (-Y) shields gold mirror (+Y) from Sun & Earth (+sunDir). */
  private orientJwst(inst: CraftInstance, sunDir: Vector3) {
    const antiSun = _tmpA.copy(sunDir).negate().normalize();
    const ref = Math.abs(antiSun.y) < 0.9 ? _Y : _X;
    const xAxis = _tmpB.crossVectors(ref, antiSun).normalize();
    const zAxis = _tmpC.crossVectors(xAxis, antiSun).normalize();
    const mirrorUp = _tmpD.copy(antiSun).multiplyScalar(Math.cos(0.28)).addScaledVector(zAxis, Math.sin(0.28)).normalize();
    const zFinal = _tmpC.crossVectors(xAxis, mirrorUp).normalize();
    _tmpMat.makeBasis(xAxis, mirrorUp, zFinal);
    inst.root.quaternion.setFromRotationMatrix(_tmpMat);
  }

  /** Orient a launch vehicle standing vertically on the Earth's terrain surface. */
  private orientRocket(inst: CraftInstance, worldPos: Vector3) {
    const up = _tmpA.copy(worldPos).normalize();
    _tmpQuat.setFromUnitVectors(_Y, up);
    inst.root.quaternion.copy(_tmpQuat);
  }

  update(input: SpacecraftUpdateInput) {
    const { ctx, sats, selectedSatIndex, followedSatIndex, pads, launchesVisible, selectedPadKey, jwstSelected, skyMode } = input;
    const camPos = ctx.camera.position;

    // jwstPos is owned by the app (JPL Horizons ephemeris, or the modelled halo when that isn't available).
    const jPosAttr = this.jwstMarkerGeo.getAttribute('position') as BufferAttribute;
    jPosAttr.setXYZ(0, this.jwstPos.x, this.jwstPos.y, this.jwstPos.z);
    jPosAttr.needsUpdate = true;
    this.jwstMarker.visible = !skyMode;

    for (const inst of this.instances.values()) {
      inst.activeThisFrame = false;
      inst.targetAlpha = 0;
    }

    const candidates: {
      key: string;
      modelId: ModelId;
      pos: Vector3;
      vel?: Vector3;
      satIndex: number;
      kind: 'orbital' | 'jwst' | 'rocket';
    }[] = [];

    if (!skyMode) {
      if (sats.ready && sats.visible) {
        const satIdxSet = new Set<number>();
        if (followedSatIndex >= 0 && sats.isGroupVisible(followedSatIndex)) satIdxSet.add(followedSatIndex);
        if (selectedSatIndex >= 0 && sats.isGroupVisible(selectedSatIndex)) satIdxSet.add(selectedSatIndex);

        // Hero spacecraft always eligible for seamless proximity LOD when flying near them.
        for (const id of [NORAD_ISS, NORAD_TIANGONG, NORAD_HUBBLE]) {
          const idx = sats.indexOf(id);
          if (idx >= 0 && sats.isGroupVisible(idx)) satIdxSet.add(idx);
        }

        // Only scan random background satellites when NOT actively riding along with a hero craft
        // (prevents an unrelated satellite 200 km away from popping up oversized behind ISS/Hubble).
        const camAlt = camPos.length() - 1;
        if (followedSatIndex < 0 && !selectedPadKey && !jwstSelected && camAlt < 4.0) {
          const wallSec = performance.now() * 0.001;
          if (wallSec - this.lastNearestScan > 0.25) {
            this.lastNearestScan = wallSec;
            this.cachedNearestSat = sats.nearestWithin(camPos, 0.11);
          }
          if (this.cachedNearestSat >= 0 && sats.isGroupVisible(this.cachedNearestSat)) {
            satIdxSet.add(this.cachedNearestSat);
          }
        } else {
          this.cachedNearestSat = -1;
        }

        for (const idx of satIdxSet) {
          const meta = sats.metas[idx];
          if (!meta) continue;
          const pos = sats.worldOf(idx, new Vector3());
          if (pos.lengthSq() < 0.25) continue;
          const modelId = modelForSatellite(meta);
          const spec = MODEL_SPECS[modelId];
          const camDist = camPos.distanceTo(pos);
          const isFollowed = idx === followedSatIndex;
          const isSelected = idx === selectedSatIndex;
          const triggerDist = isFollowed ? spec.fadeStart * 8 : isSelected ? spec.fadeStart * 2.2 : spec.fadeStart * 1.15;
          if (camDist < triggerDist || isFollowed) {
            const vel = sats.velWorldOf(idx, new Vector3());
            candidates.push({
              key: `sat-${meta.id}`,
              modelId,
              pos,
              vel,
              satIndex: idx,
              kind: 'orbital',
            });
          }
        }
      }

      // JWST at Sun-Earth L2
      const jwstCamDist = camPos.distanceTo(this.jwstPos);
      if (jwstSelected || jwstCamDist < MODEL_SPECS.jwst.fadeStart * 1.5) {
        candidates.push({
          key: 'jwst',
          modelId: 'jwst',
          pos: this.jwstPos.clone(),
          satIndex: -1,
          kind: 'jwst',
        });
      }

      // Launch pads: match the real active rocket family launching on each pad!
      if (launchesVisible && pads.length > 0 && camPos.length() < 1.55) {
        let padCount = 0;
        for (const pad of pads) {
          const localDir = latLonToLocal(pad.lat, pad.lon, 1, _tmpA);
          const surfaceR = relief.markerR(pad.lat, pad.lon, 1.0005);
          const worldPos = localDir.clone().multiplyScalar(surfaceR).applyMatrix4(ctx.earthMatrix);
          const camDist = camPos.distanceTo(worldPos);
          const isSel = pad.key === selectedPadKey;
          const rocketModel = modelForRocket(pad.launches[0]?.rocket);
          const rocketSpec = MODEL_SPECS[rocketModel];
          if (camDist < (isSel ? rocketSpec.fadeStart * 1.6 : rocketSpec.fadeStart) && padCount < 2) {
            padCount++;
            candidates.push({
              key: `pad-${pad.key}`,
              modelId: rocketModel,
              pos: worldPos,
              satIndex: -1,
              kind: 'rocket',
            });
          }
        }
      }
    }

    const damp = 1 - Math.exp(-ctx.dt * 7.5);
    let primaryInst: CraftInstance | null = null;
    let primaryDist = Infinity;
    let jwstAlpha = 0;

    const hideSatIdx: number[] = [];
    const hideSatFade: number[] = [];

    for (const c of candidates) {
      const inst = this.acquire(c.key, c.modelId, c.satIndex);
      const spec = MODEL_SPECS[c.modelId];
      const camDist = camPos.distanceTo(c.pos);
      inst.camDist = camDist;
      const w = lodWeight(camDist, spec);
      inst.targetAlpha = inst.ready ? w : 0;
      inst.root.position.copy(c.pos);

      if (c.kind === 'orbital' && c.vel) {
        this.orientOrbital(inst, c.pos, c.vel, ctx.sunDir);
        inst.lighting = computeEclipseLighting(c.pos, ctx.sunDir);
      } else if (c.kind === 'jwst') {
        this.orientJwst(inst, ctx.sunDir);
        inst.lighting = { sunFactor: 1, penumbra: 0, earthshine: 0 };
      } else {
        this.orientRocket(inst, c.pos);
        const radial = _tmpA.copy(c.pos).normalize();
        const mu = radial.dot(ctx.sunDir);
        const sunFactor = MathUtils.smoothstep(mu, -0.04, 0.14);
        const penumbra = MathUtils.smoothstep(mu, -0.05, 0.04) * (1 - MathUtils.smoothstep(mu, 0.08, 0.24));
        const earthshine = MathUtils.smoothstep(mu, -0.1, 0.35) * 0.55;
        inst.lighting = { sunFactor, penumbra, earthshine };
      }
    }

    const preferredKey =
      followedSatIndex >= 0 && sats.metas[followedSatIndex]
        ? `sat-${sats.metas[followedSatIndex].id}`
        : jwstSelected
          ? 'jwst'
          : selectedPadKey
            ? `pad-${selectedPadKey}`
            : selectedSatIndex >= 0 && sats.metas[selectedSatIndex]
              ? `sat-${sats.metas[selectedSatIndex].id}`
              : null;

    this.activeModels = [];
    for (const inst of this.instances.values()) {
      inst.alpha += (inst.targetAlpha - inst.alpha) * damp;
      if (inst.alpha < 0.004 && inst.targetAlpha === 0) inst.alpha = 0;

      const visible = inst.ready && inst.alpha > 0.004;
      inst.root.visible = visible;
      if (visible) {
        const spec = MODEL_SPECS[inst.modelId];
        const eased = 1 - Math.pow(1 - inst.alpha, 3);
        const s = spec.targetSize * (0.04 + 0.96 * eased);
        inst.root.scale.setScalar(s);

        const l = inst.lighting;
        const envI = inst.modelId === 'jwst'
          ? 0.95
          : MathUtils.clamp(0.13 + 0.78 * l.sunFactor + 0.36 * l.earthshine, 0.13, 1.15);
        for (const m of inst.materials) {
          m.envMapIntensity = envI;
        }

        if (inst.key === 'jwst') jwstAlpha = inst.alpha;

        if (inst.satIndex >= 0 && hideSatIdx.length < 4) {
          hideSatIdx.push(inst.satIndex);
          hideSatFade.push(MathUtils.smoothstep(inst.alpha, 0.12, 0.78));
        }

        if (inst.key === preferredKey) {
          primaryInst = inst;
          primaryDist = -1;
        } else if (primaryDist >= 0 && inst.camDist < primaryDist) {
          primaryDist = inst.camDist;
          primaryInst = inst;
        }

        this.activeModels.push({
          key: inst.key,
          modelId: inst.modelId,
          alpha: inst.alpha,
          camDist: inst.camDist,
          sunFactor: l.sunFactor,
          earthshine: l.earthshine,
        });
      }
    }

    this.closestCraftDist = this.activeModels.reduce((m, x) => Math.min(m, x.camDist), Infinity);
    this.jwstMarkerMat.uniforms.uFade.value = MathUtils.smoothstep(jwstAlpha, 0.12, 0.78);
    sats.setModelHides(hideSatIdx, hideSatFade);

    if (primaryInst) {
      const p = primaryInst.root.position;
      const l = primaryInst.lighting;
      this.primaryLighting = l;

      this.sunTarget.position.copy(p);
      this.sunLight.position.copy(p).addScaledVector(ctx.sunDir, 2.0);
      this.sunLight.color.copy(_sunWhite).lerp(_sunSunset, l.penumbra * 0.85);
      this.sunLight.intensity = primaryInst.modelId === 'jwst' ? 3.4 : 3.6 * l.sunFactor;

      const radial = _tmpA.copy(p).normalize();
      this.earthTarget.position.copy(p);
      if (primaryInst.modelId === 'jwst') {
        // Warm-neutral grazing fill on the cold mirror side so the 24k gold beryllium primary mirror
        // gleams warm gold (never olive-green) while the silver Kapton sunshield stays crisp metallic.
        this.earthLight.position.copy(p).addScaledVector(ctx.sunDir, -2.0);
        this.earthLight.color.setHex(0xfff1dc);
        this.earthLight.intensity = 1.05;
        this.spaceAmbient.intensity = 0.28;
      } else if (isRocketModel(primaryInst.modelId)) {
        this.earthLight.position.copy(p).addScaledVector(radial, 1.5);
        this.earthLight.color.copy(_earthBlue).lerp(_nightBlue, 1 - l.sunFactor);
        this.earthLight.intensity = 0.28 + 0.9 * l.earthshine;
        this.spaceAmbient.intensity = 0.22 + 0.25 * l.sunFactor;
      } else {
        this.earthLight.position.copy(p).addScaledVector(radial, -1.0);
        this.earthLight.color.copy(_nightBlue).lerp(_earthBlue, Math.min(1, l.earthshine * 2.5));
        this.earthLight.intensity = 0.14 + 1.25 * l.earthshine;
        this.spaceAmbient.intensity = 0.14 + 0.08 * l.sunFactor + 0.08 * l.earthshine;
      }
    } else {
      this.sunLight.intensity = 0;
      this.earthLight.intensity = 0;
      this.spaceAmbient.intensity = 0;
    }
  }
}

/** Match live Launch Library 2 rocket name to its real launch vehicle 3D model. */
export function modelForRocket(rocketName: string | undefined): ProceduralId | 'rocket' {
  const r = (rocketName ?? '').toLowerCase();
  if (/falcon/.test(r)) return 'falcon9';
  if (/soyuz/.test(r)) return 'soyuz';
  if (/long march|cz-|chang zheng|kinetica|kuaizhou|ceres|zhuque|jielong/.test(r)) return 'longmarch';
  if (/electron/.test(r)) return 'electron';
  if (/ariane|vega|lvm3|gslv|pslv|vulcan|atlas|h3|h-ii|new glenn/.test(r)) return 'ariane';
  if (/sls|saturn|artemis/.test(r)) return 'rocket';
  return 'falcon9';
}
