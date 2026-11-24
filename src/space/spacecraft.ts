/**
 * Real 3D NASA spacecraft & launch vehicle manager with lazy loading, smart distance LOD,
 * physically based solar lighting, Earthshine bounce, true Earth eclipse shadows (umbra +
 * atmospheric penumbra sunset tint), and realistic orbital attitude.
 *
 * Models (all public-domain NASA 3D Resources, optimized to GLB):
 *  - iss.glb      : International Space Station (NASA JSC IGOAL, LOD3 meshopt + KTX2)
 *  - hubble.glb   : Hubble Space Telescope (NASA 3D Resources A, Draco + WebP)
 *  - jwst.glb     : James Webb Space Telescope (NASA 3D Resources B, Draco + WebP)
 *  - landsat8.glb : Landsat 8 Earth-observing satellite (generic LEO spacecraft)
 *  - tdrs.glb     : TDRS-D communications satellite (generic MEO/GEO/GNSS/HEO spacecraft)
 *  - rocket.glb   : Saturn V launch vehicle (standing vertically on approached launch pads)
 *
 * Zero bytes of 3D assets or decoders are fetched at initial boot: loaders, decoders,
 * procedural space PMREM environment and individual GLBs are initialized lazily on demand.
 */
import {
  AdditiveBlending,
  BackSide,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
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
} from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { KM, latLonToLocal } from '../astro/astro';
import { relief } from '../globe/relief';
import type { PadGroup } from '../layers/launches';
import type { SatMeta } from '../layers/sat.worker';
import type { FrameCtx } from '../layers/types';

export type ModelId = 'iss' | 'hubble' | 'jwst' | 'landsat8' | 'tdrs' | 'rocket';

export const NORAD_ISS = 25544;
export const NORAD_HUBBLE = 20580;
export const NORAD_TIANGONG = 48274;

/** Sun-Earth L2 nominal distance (km) and halo orbit parameters for JWST. */
export const JWST_L2_KM = 1_500_000;
const JWST_HALO_IN_KM = 260_000;
const JWST_HALO_OUT_KM = 115_000;
const JWST_HALO_PERIOD_MS = 168 * 86_400_000; // ~5.5-month L2 halo period

interface ModelSpec {
  url: string;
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
  /** Anchor bottom of bounding box at y=0 (true for rockets on pads). */
  anchorBottom?: boolean;
  /** Canonical alignment rotation applied inside the normalized pivot. */
  alignEuler?: [number, number, number];
}

export const MODEL_SPECS: Record<ModelId, ModelSpec> = {
  iss: {
    url: '/assets/models/iss.glb',
    targetSize: 0.017,
    fadeStart: 0.24,
    fadeFull: 0.09,
    rideDist: 0.036,
    minDist: 0.007,
    alignEuler: [0, 0, 0],
  },
  hubble: {
    url: '/assets/models/hubble.glb',
    targetSize: 0.0105,
    fadeStart: 0.16,
    fadeFull: 0.055,
    rideDist: 0.025,
    minDist: 0.005,
    alignEuler: [0, 0, 0],
  },
  jwst: {
    url: '/assets/models/jwst.glb',
    targetSize: 0.0155,
    fadeStart: 2.2,
    fadeFull: 0.18,
    rideDist: 0.034,
    minDist: 0.007,
    alignEuler: [0, 0, 0],
  },
  landsat8: {
    url: '/assets/models/landsat8.glb',
    targetSize: 0.010,
    fadeStart: 0.15,
    fadeFull: 0.05,
    rideDist: 0.024,
    minDist: 0.005,
    alignEuler: [Math.PI * 0.5, 0, 0],
  },
  tdrs: {
    url: '/assets/models/tdrs.glb',
    targetSize: 0.011,
    fadeStart: 0.18,
    fadeFull: 0.06,
    rideDist: 0.026,
    minDist: 0.005,
    alignEuler: [0, 0, 0],
  },
  rocket: {
    url: '/assets/models/rocket.glb',
    targetSize: 0.0085,
    fadeStart: 0.36,
    fadeFull: 0.13,
    rideDist: 0.020,
    minDist: 0.006,
    anchorBottom: true,
    alignEuler: [0, 0, 0],
  },
};

/** Choose the appropriate NASA 3D model for any catalog satellite. */
export function modelForSatellite(meta: SatMeta): ModelId {
  if (meta.id === NORAD_ISS) return 'iss';
  if (meta.id === NORAD_HUBBLE) return 'hubble';
  if (meta.cat === 'geo' || meta.cat === 'meo' || meta.cat === 'gnss' || meta.cat === 'heo') return 'tdrs';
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
    // Sun angular radius = 0.2666 deg (0.004653 rad). Add a thin atmospheric refraction penumbra band.
    const sunAng = 0.004653;
    const halfBand = Math.max(0.012, d * sunAng);
    const rUmbra = 1.0 - halfBand;
    const rPenumbra = 1.0 + halfBand;
    if (rUmbra > 0) {
      sunFactor = MathUtils.smoothstep(perp, rUmbra, rPenumbra);
    } else if (perp < rPenumbra) {
      // Beyond Earth's umbra apex (~1.38M km): annular grazing at most.
      sunFactor = MathUtils.lerp(0.65, 1.0, MathUtils.clamp(perp / rPenumbra, 0, 1));
    }
  }

  // Peak sunset redness in the middle of the penumbra transition.
  const penumbra = 4 * sunFactor * (1 - sunFactor);

  // Earthshine: blue light reflected upward from the daylit side of Earth beneath the spacecraft.
  const subSun = ps / r; // dot(radial, sunDir)
  const earthDay = MathUtils.smoothstep(subSun, -0.22, 0.42);
  // Solid angle of Earth scales roughly with 1 / r² (strong in LEO, weak in GEO, ~0 at L2).
  const solidAngle = Math.min(1, 1 / (r * r));
  const earthshine = earthDay * solidAngle;

  return { sunFactor, penumbra, earthshine };
}

/** Compute JWST's physical position in a halo orbit around Sun-Earth L2 (scene units, Earth radii). */
export function jwstPosition(nowMs: number, sunDir: Vector3, out = new Vector3()): Vector3 {
  // Anti-Sun direction (Earth -> L2)
  const antiSun = _tmpA.copy(sunDir).negate().normalize();
  const ref = Math.abs(antiSun.y) < 0.9 ? _Y : _X;
  const u = _tmpB.crossVectors(ref, antiSun).normalize();
  const v = _tmpC.crossVectors(antiSun, u).normalize();

  // Deterministic Lissajous/halo phase around L2 so JWST stays well outside Earth's shadow cone.
  const phase = ((nowMs - Date.UTC(2022, 0, 24)) / JWST_HALO_PERIOD_MS) * Math.PI * 2;
  const distL2 = JWST_L2_KM * KM;
  return out
    .copy(antiSun)
    .multiplyScalar(distL2)
    .addScaledVector(u, Math.cos(phase) * JWST_HALO_IN_KM * KM)
    .addScaledVector(v, Math.sin(phase) * JWST_HALO_OUT_KM * KM);
}

/** Smooth 3D LOD fade weight (0 = point only, 1 = full 3D model) for camera distance. */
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
  /** Current smoothed LOD alpha (0..1). */
  alpha: number;
  /** Target LOD alpha (0..1). */
  targetAlpha: number;
  /** Cached last lighting state for debugging / HUD inspection. */
  lighting: EclipseLighting;
  /** Last distance from camera (scene units). */
  camDist: number;
  /** Whether touched during this frame. */
  activeThisFrame: boolean;
  /** Satellite catalog index if orbital satellite, else -1. */
  satIndex: number;
  /** Loading status. */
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
  /** Current JWST world position (Earth radii, updated every frame). */
  jwstPos = new Vector3();
  /** Closest visible 3D craft distance to camera (for dynamic near-plane protection). */
  closestCraftDist = Infinity;
  /** Current lighting of the primary hero spacecraft (useful for verification/inspection). */
  primaryLighting: EclipseLighting = { sunFactor: 1, penumbra: 0, earthshine: 0 };
  /** Active visible 3D craft keys (for diagnostics). */
  activeModels: { key: string; modelId: ModelId; alpha: number; camDist: number; sunFactor: number; earthshine: number }[] = [];

  private renderer: WebGLRenderer;
  private gltfLoader: GLTFLoader | null = null;
  private loadersReady: Promise<GLTFLoader> | null = null;
  private dracoLoader: DRACOLoader | null = null;
  private ktx2Loader: KTX2Loader | null = null;
  private envMap: Texture | null = null;

  // Dedicated space lighting rig (affects PBR spacecraft meshes only; globe/sky use ShaderMaterials).
  private sunLight: DirectionalLight;
  private sunTarget = new Object3D();
  private earthLight: DirectionalLight;
  private earthTarget = new Object3D();
  private spaceAmbient: HemisphereLight;

  // Distant point marker for JWST at L2.
  private jwstMarker: Points;
  private jwstMarkerGeo: BufferGeometry;
  private jwstMarkerMat: ShaderMaterial;

  // Lazy caches & active instance map (bounded small pool).
  private templateCache = new Map<ModelId, Promise<LoadedTemplate>>();
  private instances = new Map<string, CraftInstance>();
  private lastNearestScan = 0;
  private cachedNearestSat = -1;

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
    this.group.name = 'spacecraft-3d';

    // Lights start at 0 intensity and stay dormant until a 3D craft is visible.
    this.sunLight = new DirectionalLight(0xfffaf0, 0);
    this.sunLight.target = this.sunTarget;
    this.earthLight = new DirectionalLight(0x5faaff, 0);
    this.earthLight.target = this.earthTarget;
    this.spaceAmbient = new HemisphereLight(0x283a5c, 0x0b1526, 0);

    this.group.add(this.sunLight, this.sunTarget, this.earthLight, this.earthTarget, this.spaceAmbient);

    // Subtle distant marker for JWST at Sun-Earth L2.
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

  /** Lazily code-split & initialize GLTF + Draco + KTX2 + Meshopt loaders and procedural space PBR environment. */
  private ensureLoaders(): Promise<GLTFLoader> {
    if (this.gltfLoader) return Promise.resolve(this.gltfLoader);
    if (this.loadersReady) return this.loadersReady;
    this.loadersReady = Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three/examples/jsm/loaders/DRACOLoader.js'),
      import('three/examples/jsm/loaders/KTX2Loader.js'),
      import('three/examples/jsm/libs/meshopt_decoder.module.js'),
    ]).then(([{ GLTFLoader }, { DRACOLoader }, { KTX2Loader }, { MeshoptDecoder }]) => {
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

      this.envMap = this.buildSpaceEnvMap();
      return loader;
    });
    return this.loadersReady;
  }

  /**
   * Lightweight procedural space environment map for metallic PBR surfaces (gold mirror,
   * Kapton foil, solar cells, aluminum trusses). Intensity is scaled dynamically per craft
   * by sunFactor & earthshine so shadowed craft genuinely go dark in Earth's eclipse.
   */
  private buildSpaceEnvMap(): Texture {
    const pmrem = new PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new Scene();
    envScene.background = new Color(0x04070e);

    // Subtle deep-space starlight dome
    const dome = new Mesh(
      new SphereGeometry(10, 24, 16),
      new MeshBasicMaterial({ color: 0x0a1120, side: BackSide }),
    );
    envScene.add(dome);

    // Lower hemisphere: soft ocean-blue Earthshine reflection bounce
    const earthGlow = new Mesh(
      new SphereGeometry(6, 24, 12, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48),
      new MeshBasicMaterial({ color: 0x2a66b8, side: BackSide }),
    );
    envScene.add(earthGlow);

    // Crisp bright solar specular reflector patches so gold/chrome/solar arrays catch authentic gleams
    const sunSpec = new Mesh(new SphereGeometry(1.1, 16, 12), new MeshBasicMaterial({ color: 0xfff6e5 }));
    sunSpec.position.set(5.5, 4.2, 4.0);
    envScene.add(sunSpec);

    const rimSpec = new Mesh(new SphereGeometry(0.9, 12, 10), new MeshBasicMaterial({ color: 0x8bc2ff }));
    rimSpec.position.set(-4.5, -5.0, -3.5);
    envScene.add(rimSpec);

    const rt = pmrem.fromScene(envScene, 0.04);
    dome.geometry.dispose();
    (dome.material as MeshBasicMaterial).dispose();
    earthGlow.geometry.dispose();
    (earthGlow.material as MeshBasicMaterial).dispose();
    sunSpec.geometry.dispose();
    (sunSpec.material as MeshBasicMaterial).dispose();
    rimSpec.geometry.dispose();
    (rimSpec.material as MeshBasicMaterial).dispose();
    pmrem.dispose();
    return rt.texture;
  }

  /** Load, normalize, center and cache a NASA GLB model on first demand. */
  private loadTemplate(modelId: ModelId): Promise<LoadedTemplate> {
    const existing = this.templateCache.get(modelId);
    if (existing) return existing;
    const spec = MODEL_SPECS[modelId];
    const p = this.ensureLoaders()
      .then((loader) => loader.loadAsync(spec.url))
      .then((gltf) => {
      const raw = gltf.scene;
      raw.updateMatrixWorld(true);

      const box = new Box3().setFromObject(raw);
      const size = box.getSize(new Vector3());
      const center = box.getCenter(new Vector3());
      const maxDim = Math.max(size.x, size.y, size.z, 1e-6);
      const scale = 1 / maxDim;

      // Normalize to unit max dimension and center (or anchor bottom at y=0 for rockets).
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

      const materials: MeshStandardMaterial[] = [];
      pivot.traverse((obj) => {
        if ((obj as Mesh).isMesh) {
          const mesh = obj as Mesh;
          mesh.frustumCulled = false;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (let i = 0; i < mats.length; i++) {
            const m = mats[i];
            if (m && (m as MeshStandardMaterial).isMeshStandardMaterial) {
              const std = m as MeshStandardMaterial;
              std.envMap = this.envMap;
              std.envMapIntensity = 0.65;
              // Prevent pitch-black mirror/metallic facets when roughness is extreme
              if (std.metalness > 0.85 && std.roughness < 0.12) std.roughness = 0.18;
              std.needsUpdate = true;
              materials.push(std);
            }
          }
        }
      });

      return { scene: pivot, materials };
    });
    p.catch((err) => {
      console.warn(`[spacecraft] failed to load ${modelId} (${spec.url}):`, err);
      this.templateCache.delete(modelId);
    });
    this.templateCache.set(modelId, p);
    return p;
  }

  /** Get or create a live 3D instance slot, lazily triggering GLB download if needed. */
  private acquire(key: string, modelId: ModelId, satIndex: number): CraftInstance {
    let inst = this.instances.get(key);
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
        // Clone scene graph & shallow-clone materials so each slot can modulate envMapIntensity independently.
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
      .catch(() => {
        // Error already logged in loadTemplate; keep slot clean.
      });

    return inst;
  }

  /** Orient an orbital spacecraft using realistic LVLH or observatory attitude. */
  private orientOrbital(inst: CraftInstance, pos: Vector3, vel: Vector3, sunDir: Vector3) {
    const radial = _tmpA.copy(pos).normalize(); // Zenith (+Y)

    if (inst.modelId === 'hubble') {
      // Hubble points away from Earth and ~90° off the Sun (astronomical inertial observation attitude)
      // while turning its solar panels toward sunlight.
      const sunPerp = _tmpB.copy(sunDir).addScaledVector(radial, -sunDir.dot(radial));
      if (sunPerp.lengthSq() < 1e-6) sunPerp.set(1, 0, 0);
      sunPerp.normalize();
      // Point telescope axis slightly above horizon & away from Sun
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

    // LVLH (Local Vertical Local Horizontal):
    // +X = prograde horizontal velocity, +Y = radial zenith (Earth is -Y nadir), +Z = cross-track normal
    let fwd = _tmpB.copy(vel);
    fwd.addScaledVector(radial, -fwd.dot(radial));
    if (fwd.lengthSq() < 1e-10) {
      fwd.crossVectors(Math.abs(radial.y) < 0.9 ? _Y : _X, radial);
    }
    fwd.normalize();
    const side = _tmpC.crossVectors(fwd, radial).normalize(); // right-handed: X x Y = Z
    _tmpMat.makeBasis(fwd, radial, side);
    inst.root.quaternion.setFromRotationMatrix(_tmpMat);
  }

  /** Orient JWST at L2: 5-layer Kapton sunshield (-Y) shields mirror (+Y) from Sun & Earth (+sunDir). */
  private orientJwst(inst: CraftInstance, sunDir: Vector3) {
    // Cold mirror (+Y) faces away from Sun (-sunDir) with a realistic ~16° operational pitch tilt
    // within JWST's field of regard so both sunshield and golden hexagonal mirror read clearly.
    const antiSun = _tmpA.copy(sunDir).negate().normalize();
    const ref = Math.abs(antiSun.y) < 0.9 ? _Y : _X;
    const xAxis = _tmpB.crossVectors(ref, antiSun).normalize();
    const zAxis = _tmpC.crossVectors(xAxis, antiSun).normalize();
    // Tilt +Y by 16° toward zAxis (still well inside JWST's -5°..+45° pitch range)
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

  /** Main per-frame update: selects LOD candidates, updates transforms, lighting, and point-sprite hides. */
  update(input: SpacecraftUpdateInput) {
    const { ctx, sats, selectedSatIndex, followedSatIndex, pads, launchesVisible, selectedPadKey, jwstSelected, skyMode } = input;
    const camPos = ctx.camera.position;

    // 1. Always update JWST's physical L2 position & distant marker.
    jwstPosition(ctx.now, ctx.sunDir, this.jwstPos);
    const jPosAttr = this.jwstMarkerGeo.getAttribute('position') as BufferAttribute;
    jPosAttr.setXYZ(0, this.jwstPos.x, this.jwstPos.y, this.jwstPos.z);
    jPosAttr.needsUpdate = true;
    this.jwstMarker.visible = !skyMode;

    // Mark all current slots untouched before scanning this frame's candidates.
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
      forceWarm?: boolean;
      kind: 'orbital' | 'jwst' | 'rocket';
    }[] = [];

    if (!skyMode) {
      // 2. Orbital satellites: O(1) hero + selected/followed check + throttled close-proximity scan.
      if (sats.ready && sats.visible) {
        const satIdxSet = new Set<number>();
        if (followedSatIndex >= 0 && sats.isGroupVisible(followedSatIndex)) satIdxSet.add(followedSatIndex);
        if (selectedSatIndex >= 0 && sats.isGroupVisible(selectedSatIndex)) satIdxSet.add(selectedSatIndex);

        // Hero spacecraft always eligible for seamless proximity LOD when flying near them.
        for (const id of [NORAD_ISS, NORAD_HUBBLE]) {
          const idx = sats.indexOf(id);
          if (idx >= 0 && sats.isGroupVisible(idx)) satIdxSet.add(idx);
        }

        // Only scan random background satellites when NOT actively riding along with a hero craft
        // (prevents an unrelated satellite 200 km away from popping up oversized behind ISS/Hubble).
        const camAlt = camPos.length() - 1;
        if (followedSatIndex < 0 && !selectedPadKey && !jwstSelected && camAlt < 4.0) {
          if (ctx.t - this.lastNearestScan > 0.25) {
            this.lastNearestScan = ctx.t;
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
          // Pre-warm lazy load slightly outside fadeStart when selected/followed so model is ready on arrival!
          const triggerDist = isFollowed ? spec.fadeStart * 8 : isSelected ? spec.fadeStart * 2.2 : spec.fadeStart * 1.15;
          if (camDist < triggerDist || isFollowed) {
            const vel = sats.velWorldOf(idx, new Vector3());
            candidates.push({
              key: `sat-${meta.id}`,
              modelId,
              pos,
              vel,
              satIndex: idx,
              forceWarm: isFollowed,
              kind: 'orbital',
            });
          }
        }
      }

      // 3. JWST at Sun-Earth L2.
      const jwstCamDist = camPos.distanceTo(this.jwstPos);
      if (jwstSelected || jwstCamDist < MODEL_SPECS.jwst.fadeStart * 1.5) {
        candidates.push({
          key: 'jwst',
          modelId: 'jwst',
          pos: this.jwstPos.clone(),
          satIndex: -1,
          forceWarm: jwstSelected,
          kind: 'jwst',
        });
      }

      // 4. Launch pads (Saturn V rocket standing on approached/selected launch sites).
      if (launchesVisible && pads.length > 0 && camPos.length() < 1.55) {
        const rocketSpec = MODEL_SPECS.rocket;
        let padCount = 0;
        for (const pad of pads) {
          const localDir = latLonToLocal(pad.lat, pad.lon, 1, _tmpA);
          const surfaceR = relief.markerR(pad.lat, pad.lon, 1.0005);
          const worldPos = localDir.clone().multiplyScalar(surfaceR).applyMatrix4(ctx.earthMatrix);
          const camDist = camPos.distanceTo(worldPos);
          const isSel = pad.key === selectedPadKey;
          if (camDist < (isSel ? rocketSpec.fadeStart * 1.6 : rocketSpec.fadeStart) && padCount < 2) {
            padCount++;
            candidates.push({
              key: `pad-${pad.key}`,
              modelId: 'rocket',
              pos: worldPos,
              satIndex: -1,
              kind: 'rocket',
            });
          }
        }
      }
    }

    // 5. Update active instances & compute LOD / orientation / eclipse state.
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
        // Surface sunlight + subtle blue sky bounce on the pad.
        const radial = _tmpA.copy(c.pos).normalize();
        const mu = radial.dot(ctx.sunDir);
        const sunFactor = MathUtils.smoothstep(mu, -0.04, 0.14);
        const penumbra = MathUtils.smoothstep(mu, -0.05, 0.04) * (1 - MathUtils.smoothstep(mu, 0.08, 0.24));
        const earthshine = MathUtils.smoothstep(mu, -0.1, 0.35) * 0.55;
        inst.lighting = { sunFactor, penumbra, earthshine };
      }
    }

    // Step alpha damping, visibility, scale, per-craft envMapIntensity, and find primary lit craft.
    // Prioritize followed/selected craft for primary lighting so passing craft never steal lights.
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
        // Cubic ease-out scale from inside the fading star-point core: zero transparency sorting artifacts.
        const eased = 1 - Math.pow(1 - inst.alpha, 3);
        const s = spec.targetSize * (0.04 + 0.96 * eased);
        inst.root.scale.setScalar(s);

        // Modulate metallic PBR reflections by actual sun + earthshine illumination so eclipses go genuinely dark,
        // while keeping a subtle moonlight/airglow silhouette floor (~0.13) so craft remain readable in Earth's shadow.
        const l = inst.lighting;
        const envI = inst.modelId === 'jwst'
          ? 0.52
          : MathUtils.clamp(0.13 + 0.72 * l.sunFactor + 0.36 * l.earthshine, 0.13, 1.05);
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

    // Closest actual distance (for near-plane protection) across all visible 3D craft.
    this.closestCraftDist = this.activeModels.reduce((m, x) => Math.min(m, x.camDist), Infinity);
    this.jwstMarkerMat.uniforms.uFade.value = MathUtils.smoothstep(jwstAlpha, 0.12, 0.78);

    // Notify SatelliteLayer to crossfade out the point sprites replaced by 3D models.
    sats.setModelHides(hideSatIdx, hideSatFade);

    // 6. Position & tune the space lighting rig on the closest visible 3D spacecraft.
    if (primaryInst) {
      const p = primaryInst.root.position;
      const l = primaryInst.lighting;
      this.primaryLighting = l;

      // Primary sunlight from exact astronomical sunDir, tinted warm amber during orbital penumbra sunset.
      this.sunTarget.position.copy(p);
      this.sunLight.position.copy(p).addScaledVector(ctx.sunDir, 2.0);
      this.sunLight.color.copy(_sunWhite).lerp(_sunSunset, l.penumbra * 0.85);
      this.sunLight.intensity = primaryInst.modelId === 'jwst' ? 3.2 : 3.6 * l.sunFactor;

      // Earthshine bounce light coming UP from the sub-spacecraft Earth surface (nadir -> spacecraft).
      const radial = _tmpA.copy(p).normalize();
      this.earthTarget.position.copy(p);
      if (primaryInst.modelId === 'jwst') {
        // At L2 (1.5M km away), no Earthshine — just a gentle neutral starlight rim fill on the cold mirror side
        // so the golden hexagonal mirror and metallic Kapton shield layers read naturally without blue tint.
        this.earthLight.position.copy(p).addScaledVector(ctx.sunDir, -2.0);
        this.earthLight.color.setHex(0xd4e2f4);
        this.earthLight.intensity = 0.42;
        this.spaceAmbient.intensity = 0.24;
      } else if (primaryInst.modelId === 'rocket') {
        // On a launch pad: sky hemisphere fill on day side, soft pad glow on night side.
        this.earthLight.position.copy(p).addScaledVector(radial, 1.5);
        this.earthLight.color.copy(_earthBlue).lerp(_nightBlue, 1 - l.sunFactor);
        this.earthLight.intensity = 0.28 + 0.9 * l.earthshine;
        this.spaceAmbient.intensity = 0.20 + 0.25 * l.sunFactor;
      } else {
        // Orbital spacecraft: earthLight sits BELOW the craft (toward Earth center) shining UP onto the belly!
        // In Earth's shadow (earthshine ~ 0), fall back to a very dim cool-slate moonlight/airglow floor
        // so the station darkens dramatically (~10x dimmer) yet keeps a legible silhouette against the stars.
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
