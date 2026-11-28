/**
 * Solar System 3D scene: its own canvas and WebGL context (logarithmic depth for the 10⁻³ … 10⁷ unit range),
 * created when the mode opens and destroyed — context included — when it closes, so nothing it allocated
 * survives a round trip. The Earth renderer is parked (not rendered) while this one runs.
 */
import * as A from 'astronomy-engine-solar';
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Points,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  type Texture,
  Uniform,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three';
import { BODIES } from './catalog';
import { daysJ2000, orbitPath, orientation, relativePosition } from './ephem';
import { LOOK, type BodyLook } from './look';
import { easeInOut, helioDistAt, moonDistAt, radiusAt } from './scale';
import { MARKER_FS, MARKER_VS, PLANET_FS, PLANET_VS, RING_FS, RING_VS, SKY_FS, SKY_VS, SUN_FS } from './shaders';
import { EARTH_CLOUDS, SATURN_RING, SKY_MAP, TEX, TexLoader, uranusRingTexture } from './textures';
import type { BodyDef, BodyId } from './types';

const AU_KM = 149_597_870.7;
const DEG = Math.PI / 180;
export type FocusId = BodyId | 'system';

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

interface Flight {
  /** Start body, or null when the flight was re-aimed mid-air (then it starts from `fromPoint`). */
  from: FocusId | null;
  fromPoint: Vector3 | null;
  to: FocusId;
  t: number;
  dur: number;
  /** Start distance: relative to the start body's reference length (so a scale change keeps it), or absolute. */
  d0k: number;
  /** Wheel / pinch during the flight scales the whole approach. */
  zoomK: number;
  az0: number;
  el0: number;
  az1: number;
  el1: number;
  hump: number;
}

export interface SolarSceneHooks {
  /** A body was picked (click / list) or the camera arrived at one. */
  onFocus(id: FocusId): void;
  /** `what` = body id, optionally + ' ring' / ' clouds' / ' (4K)'; or 'sky'. */
  onError(what: string, message: string): void;
  labelText(id: BodyId): string;
}

export const solarStats = { contexts: 0, live: 0 };

const vTmp = new Vector3();
const vTmp2 = new Vector3();
const vTmp3 = new Vector3();
const mTmp = new Matrix4();

export class SolarScene {
  readonly canvas: HTMLCanvasElement;
  readonly labelsEl: HTMLElement;
  renderer: WebGLRenderer;
  scene = new Scene();
  camera: PerspectiveCamera;
  nodes = new Map<BodyId, BodyNode>();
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
  focus: FocusId = 'system';
  private az = 0.6;
  private el = 0.55;
  private dist = 1;
  private flight: Flight | null = null;
  /** Where the camera is looking this frame (a body, or a point between two during a flight). */
  private curTarget = new Vector3();
  private loader: TexLoader;
  private sphere = new SphereGeometry(1, 96, 48);
  private sky!: Mesh;
  private glow!: Sprite;
  /** Screen-space dots so bodies smaller than a few pixels (most of them, at true scale) stay visible. */
  private markers!: Points;
  private markerOrder: BodyNode[] = [];
  private raf = 0;
  private last = performance.now();
  private disposed = false;
  private offs: (() => void)[] = [];
  private orbitCursor = 0;
  private lastOrbitS = -1;
  private hiMax: number;
  private reduced: boolean;
  private errorsShown = new Set<string>();
  selected: BodyId | null = null;
  /** Screen rects of the UI panels (labels never sit under them); set by mode.ts. */
  blockers: DOMRect[] = [];
  /** Pixels of each screen edge covered by UI: bodies are centred and fitted in the rest (eased view offset). */
  insets = { top: 0, bottom: 0, left: 0, right: 0 };
  private ins = { top: 0, bottom: 0, left: 0, right: 0 };
  private shiftX = 0;
  private shiftY = 0;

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
    host.append(this.canvas, this.labelsEl);
    try {
      this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance', alpha: false, stencil: false });
    } catch (e) {
      this.canvas.remove();
      this.labelsEl.remove();
      throw e;
    }
    solarStats.contexts++;
    solarStats.live++;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, opts.lite ? 1.5 : 2));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setClearColor(0x000000, 1);
    this.camera = new PerspectiveCamera(40, 1, 0.01, 1e9);
    this.loader = new TexLoader(this.renderer, opts.lite ? 2048 : 4096);
    this.hiMax = opts.lite ? 0 : 2;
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
    const skyMat = new ShaderMaterial({ vertexShader: SKY_VS, fragmentShader: SKY_FS, side: BackSide, depthWrite: false, depthTest: false, uniforms: { map: new Uniform(null), gain: new Uniform(0.5) } });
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

    for (const def of BODIES) this.addBody(def);

    // Sun glow (additive sprite; never smaller than a few % of the view so the Sun stays a star at true scale).
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grd.addColorStop(0, 'rgba(255,240,215,1)');
    grd.addColorStop(0.12, 'rgba(255,214,150,0.55)');
    grd.addColorStop(0.35, 'rgba(255,170,90,0.12)');
    grd.addColorStop(1, 'rgba(255,150,70,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    const gt = new CanvasTexture(c);
    gt.colorSpace = SRGBColorSpace;
    this.glow = new Sprite(new SpriteMaterial({ map: gt, blending: AdditiveBlending, depthWrite: false, transparent: true, color: new Color(1.6, 1.4, 1.2) }));
    this.glow.renderOrder = 5;
    this.scene.add(this.glow);

    this.markerOrder = [...this.nodes.values()].filter((n) => n.def.kind !== 'star');
    const m = this.markerOrder.length;
    const mg = new BufferGeometry();
    mg.setAttribute('position', new BufferAttribute(new Float32Array(m * 3), 3));
    const col = new Float32Array(m * 3);
    const size = new Float32Array(m);
    this.markerOrder.forEach((n, i) => {
      const c = new Color(n.look.swatch);
      col.set([c.r, c.g, c.b], i * 3);
      size[i] = n.def.kind === 'planet' ? 5.5 : n.def.kind === 'dwarf' ? 4.2 : 3.4;
    });
    mg.setAttribute('color', new BufferAttribute(col, 3));
    mg.setAttribute('size', new BufferAttribute(size, 1));
    mg.setAttribute('alpha', new BufferAttribute(new Float32Array(m), 1));
    this.markers = new Points(mg, new ShaderMaterial({ vertexShader: MARKER_VS, fragmentShader: MARKER_FS, transparent: true, depthWrite: false, uniforms: { pixelRatio: new Uniform(this.renderer.getPixelRatio()) } }));
    this.markers.frustumCulled = false;
    this.markers.renderOrder = 4;
    this.scene.add(this.markers);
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
      if (n.def.kind === 'moon' && n.label.hidden && n.def.id !== this.selected) a = 0; // folded into its planet
      al.setX(i, a);
    });
    pos.needsUpdate = true;
    al.needsUpdate = true;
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
      label: this.makeLabel(def),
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
      const cmat = new ShaderMaterial({ vertexShader: PLANET_VS, fragmentShader: PLANET_FS, transparent: true, depthWrite: false, uniforms: { ...mat.uniforms, map: new Uniform(null), hasMap: new Uniform(1), cloudMode: new Uniform(1), atmo: new Uniform(0), hasRing: new Uniform(0) } });
      const clouds = new Mesh(this.sphere, cmat);
      clouds.scale.setScalar(1.008);
      clouds.visible = false;
      mesh.add(clouds);
      node.clouds = clouds;
    }

    if (!isSun) {
      const orbitMat = new LineBasicMaterial({ color: def.kind === 'moon' ? 0x8fa2bd : def.kind === 'dwarf' ? 0x9c8f7a : 0xa9b6c8, transparent: true, opacity: 0.3, depthWrite: false });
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

  private makeLabel(def: BodyDef): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `solar-lbl k-${def.kind}`;
    b.dataset.body = def.id;
    b.style.setProperty('--c', LOOK[def.id].swatch);
    b.innerHTML = '<i></i><span></span>';
    b.querySelector('span')!.textContent = this.hooks.labelText(def.id);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      this.flyTo(def.id);
      this.hooks.onFocus(def.id);
    });
    this.labelsEl.append(b);
    return b;
  }

  relabel() {
    for (const n of this.nodes.values()) n.label.querySelector('span')!.textContent = this.hooks.labelText(n.def.id);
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
    const minPx = Math.min(innerWidth, innerHeight);
    const now = performance.now();
    for (const n of this.nodes.values()) {
      const id = n.def.id;
      const need = n.rpx > 2.5 || id === 'sun' || id === this.focus || id === this.selected;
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
      // A 2K map covers the visible hemisphere at ≥ 1 texel / pixel until the disc is ~2 × 300 px wide.
      if (n.rpx > Math.min(300, minPx * 0.34)) {
        n.hiUsedAt = now;
        if (n.hiState === 'none') {
          n.hiState = 'loading';
          this.evictHi(n);
          this.loader.load(hiUrl).then(
            (t) => {
              if (this.disposed) return;
              if (n.hiState !== 'loading') {
                this.loader.release(t); // evicted while it was on its way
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
      } else if (n.hiState === 'ready' && n.rpx < Math.min(160, minPx * 0.18) && now - n.hiUsedAt > 4000) {
        this.dropHi(n);
      }
    }
  }

  private evictHi(keep: BodyNode) {
    // loading ones count too, so two quick close-ups can't overshoot the budget
    const resident = [...this.nodes.values()].filter((m) => m !== keep && (m.hiState === 'ready' || m.hiState === 'loading')).sort((a, b) => a.hiUsedAt - b.hiUsedAt);
    while (resident.length >= this.hiMax) {
      const m = resident.shift()!;
      if (m.hiState === 'ready') this.dropHi(m);
      else m.hiState = 'none'; // its load still lands: see the hiState check in wantTextures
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

  /** Length the camera distance is measured in, so a scale change keeps the same framing. */
  private camRef(id: FocusId, s: number): number {
    if (id === 'system') return helioDistAt(31 * AU_KM, s);
    return radiusAt(this.nodes.get(id)!.def.phys.radiusKm, s);
  }

  /** Camera distance that fits the body (rings included) — or Neptune's orbit — in the part of the screen the UI leaves free. */
  frameDist(id: FocusId): number {
    const w = innerWidth;
    const h = innerHeight;
    const t = Math.tan((this.camera.fov * DEG) / 2);
    const visH = Math.max(140, h - this.insets.top - this.insets.bottom);
    const visW = Math.max(140, w - this.insets.left - this.insets.right);
    const tan = Math.min((t * visH) / h, (t * visW) / h);
    if (id === 'system') return (helioDistAt(31 * AU_KM, this.s) * 0.75) / tan;
    const R = radiusAt(this.nodes.get(id)!.def.phys.radiusKm, this.s);
    const k = id === 'saturn' ? 2.1 : id === 'uranus' ? 1.65 : id === 'sun' ? 1.35 : 1.25;
    return (R * k) / tan;
  }

  // ------------------------------------------------------------- camera ----
  /** Cinematic flight to a body (or the whole-system view). */
  flyTo(id: FocusId) {
    this.selected = id === 'system' ? null : id;
    // Re-aimed mid-flight: start from exactly where the camera is looking now, so nothing jumps.
    const midAir = !!this.flight;
    const from: FocusId | null = midAir ? null : this.focus;
    const p0 = midAir ? vTmp2.copy(this.curTarget) : this.focusPoint(this.focus, vTmp2.set(0, 0, 0));
    const p1 = this.focusPoint(id, vTmp3.set(0, 0, 0));
    const d0 = this.dist;
    const d1 = this.frameDist(id);
    const sep = p0.distanceTo(p1);
    const hump = from === id ? 0 : Math.max(0, Math.log(sep / Math.max(d0, d1))) * 0.55;
    const [az1, el1] = this.arrivalAngles(id);
    let dAz = az1 - this.az;
    dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
    const dur = this.reduced ? 0.001 : 2.2 + 0.45 * Math.min(4, Math.abs(Math.log(d1 / d0)) / 3 + hump);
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

  /** Arrive ~40° off the Sun line, a little above the equator (rings: above the sunlit face of the ring plane). */
  private arrivalAngles(id: FocusId): [number, number] {
    if (id === 'system') return [this.az, 0.95];
    if (id === 'sun') return [this.az, 0.2];
    const n = this.nodes.get(id)!;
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
    return id === 'system' ? out.set(0, 0, 0) : out.copy(this.nodes.get(id)!.world);
  }

  private minDist(): number {
    if (this.focus === 'system') return radiusAt(696_000, this.s) * 1.6;
    const n = this.nodes.get(this.focus)!;
    const k = n.def.phys.axesKm ? n.def.phys.axesKm[0] / n.def.phys.radiusKm : 1;
    return n.R * 1.12 * k;
  }

  private maxDist(): number {
    return helioDistAt(110 * AU_KM, this.s) * 3;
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
      d = Math.exp(Math.log(d0) + (Math.log(d1) - Math.log(d0)) * e + f.hump * Math.sin(Math.PI * e));
      this.az = f.az0 + (f.az1 - f.az0) * e;
      this.el = f.el0 + (f.el1 - f.el0) * e;
      this.dist = d;
      if (f.t >= 1) {
        this.focus = f.to;
        this.dist = d1;
        this.flight = null;
        // a scale blend still running keeps this framing, measured against the body we arrived at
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
    // Near plane: a fraction of the distance to the closest surface (log depth handles the rest).
    let near = d;
    for (const n of this.nodes.values()) {
      const gap = cam.position.distanceTo(n.world) - n.R * 1.2;
      if (gap < near) near = gap;
    }
    cam.near = Math.min(10, Math.max(1e-5, near * 0.25));
    cam.far = 1e9;
    // centre the view in the free part of the screen (eased so a panel opening glides the scene over)
    const ke = 1 - Math.exp(-dt * 5);
    for (const k of ['top', 'bottom', 'left', 'right'] as const) this.ins[k] += (this.insets[k] - this.ins[k]) * (dt > 0 ? ke : 1);
    this.shiftX = (this.ins.left - this.ins.right) / 2;
    this.shiftY = (this.ins.top - this.ins.bottom) / 2;
    cam.setViewOffset(innerWidth, innerHeight, -this.shiftX, -this.shiftY, innerWidth, innerHeight);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  // ------------------------------------------------------------- update ----
  private frame = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.simMs += dt * 1000 * this.rate;
    if (this.sT < 1) {
      this.sT = Math.min(1, this.sT + dt / 2.6);
      this.s = this.sFrom + (this.sTo - this.sFrom) * easeInOut(this.sT);
    }
    this.updateBodies();
    this.updateCamera(dt);
    this.updateUniforms();
    this.updateLabels();
    this.updateMarkers();
    this.wantTextures();
    this.sky.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  };

  start() {
    this.last = performance.now();
    this.updateBodies();
    this.updateCamera(0);
    this.frame();
  }

  private updateBodies() {
    const date = new Date(this.simMs);
    const d = daysJ2000(date);
    const jm = A.JupiterMoons(date);
    const s = this.s;
    // Sun-centred bodies first, then moons (they hang off their parent's position).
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
  }

  /** Orbit paths: re-sampled now and then (round-robin, one per frame), re-mapped whenever the scale moves. */
  private updateOrbits(date: Date, d: number) {
    const list = [...this.nodes.values()].filter((n) => n.orbit);
    const sMoved = this.s !== this.lastOrbitS;
    this.lastOrbitS = this.s;
    // initial build: everything; later: one stale path per frame
    for (let k = 0; k < list.length; k++) {
      const n = list[(this.orbitCursor + k) % list.length];
      const P = (n.def.phys.orbitalPeriodD ?? 1) * 86400e3;
      const stale = Number.isNaN(n.orbitBuiltMs) || Math.abs(this.simMs - n.orbitBuiltMs) > Math.max(P * (n.def.kind === 'moon' ? 0.5 : 0.25), 2 * 86400e3);
      if (!stale) continue;
      const fresh = Number.isNaN(n.orbitBuiltMs);
      n.orbitKm = orbitPath(n.def, date, d, (n.orbit!.geometry.getAttribute('position').count - 1));
      n.orbitBuiltMs = this.simMs;
      n.orbitBuiltS = -1;
      if (!fresh) {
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

  private updateUniforms() {
    const view = this.camera.matrixWorldInverse;
    const sunV = vTmp.set(0, 0, 0).applyMatrix4(view);
    const camPos = this.camera.position;
    for (const n of this.nodes.values()) {
      const u = n.mat.uniforms;
      u.sunV.value.copy(sunV);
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
      // Orbit lines: highlight the selected body, fade a body's own orbit in close-up (it would cut through it).
      if (n.orbitMat) {
        const dCam = camPos.distanceTo(n.world);
        const near = Math.min(1, Math.max(0, (dCam / n.R - 14) / 40));
        const sel = n.def.id === this.selected;
        const parentFocus = n.def.kind === 'moon' && (this.selected === n.def.parent || this.selected === n.def.id);
        const base = n.def.kind === 'moon' ? (parentFocus ? 0.42 : 0.16) : n.def.kind === 'dwarf' ? 0.22 : 0.32;
        n.orbitMat.opacity = (sel ? 0.85 : base) * near;
        n.orbitMat.color.setHex(sel ? 0xe0a64b : n.def.kind === 'moon' ? 0x8fa2bd : n.def.kind === 'dwarf' ? 0x9c8f7a : 0xa9b6c8);
        n.orbit!.visible = n.orbitMat.opacity > 0.004;
      }
    }
    const sun = this.nodes.get('sun')!;
    const dSun = camPos.distanceTo(sun.world);
    this.glow.position.copy(sun.world);
    this.glow.scale.setScalar(Math.max(sun.R * 7, dSun * 0.05));
  }

  // ------------------------------------------------------------- labels ----
  private updateLabels() {
    const w = innerWidth;
    const h = innerHeight;
    const cam = this.camera;
    const fy = h / 2 / Math.tan((cam.fov * DEG) / 2);
    const list = [...this.nodes.values()];
    for (const n of list) {
      const v = vTmp.copy(n.world).applyMatrix4(cam.matrixWorldInverse);
      n.depth = -v.z;
      n.onScreen = n.depth > 0;
      if (!n.onScreen) {
        // behind the camera: no size (a stale one would keep requesting, and evicting, its close-up map)
        n.rpx = 0;
        continue;
      }
      n.sx = w / 2 + (v.x / n.depth) * fy + this.shiftX;
      n.sy = h / 2 - (v.y / n.depth) * fy + this.shiftY;
      n.rpx = (n.R / n.depth) * fy;
      // a disc entirely outside the viewport doesn't need its maps either
      if (n.sx + n.rpx < 0 || n.sx - n.rpx > w || n.sy + n.rpx < 0 || n.sy - n.rpx > h) {
        n.onScreen = false;
        n.rpx = 0;
      }
    }
    const placed: [number, number, number, number][] = [];
    const prio = (n: BodyNode) => (n.def.id === this.selected ? 0 : n.def.kind === 'star' ? 1 : n.def.kind === 'planet' ? 2 : n.def.kind === 'dwarf' ? 3 : 4);
    list.sort((a, b) => prio(a) - prio(b) || b.rpx - a.rpx);
    for (const n of list) {
      let show = n.onScreen && n.sx > -40 && n.sx < w + 40 && n.sy > -20 && n.sy < h + 40;
      if (show && n.def.kind === 'moon' && n.def.id !== this.selected) {
        const p = this.nodes.get(n.def.parent!)!;
        show = p.onScreen && Math.hypot(n.sx - p.sx, n.sy - p.sy) > Math.max(26, p.rpx + 14);
      }
      // hidden behind a nearer body's disc
      if (show) {
        for (const o of list) {
          if (o === n || !o.onScreen || o.rpx < 4 || o.depth >= n.depth) continue;
          if (Math.hypot(n.sx - o.sx, n.sy - o.sy) < o.rpx * 0.98) {
            show = false;
            break;
          }
        }
      }
      // Above the body if there is room, else below it; hidden if both collide (or sit under a UI panel).
      // Width is estimated from the text: reading offsetWidth here would force a layout per label per frame.
      const lw = (n.label.textContent?.length ?? 6) * (n.def.kind === 'moon' ? 6.4 : 7.6) + 10;
      const r0 = Math.max(0, n.rpx);
      // candidate slots: [anchor x, anchor y, css translate, class, box]
      const g = r0 + 4;
      const slots: [number, number, string, string, [number, number, number, number]][] = [
        [n.sx, n.sy - r0 - 2, '-50%, -100%', '', [n.sx - lw / 2, n.sy - r0 - 22, n.sx + lw / 2, n.sy - r0 - 2]],
        [n.sx, n.sy + r0 + 2, '-50%, 0', 'below', [n.sx - lw / 2, n.sy + r0 + 2, n.sx + lw / 2, n.sy + r0 + 22]],
        [n.sx + g, n.sy, '0, -50%', 'right', [n.sx + g, n.sy - 9, n.sx + g + lw, n.sy + 9]],
        [n.sx - g, n.sy, '-100%, -50%', 'left', [n.sx - g - lw, n.sy - 9, n.sx - g, n.sy + 9]],
        // crowded: the same above / below with a longer leader tick
        [n.sx, n.sy - r0 - 2, '-50%, -100%', 'far', [n.sx - lw / 2, n.sy - r0 - 42, n.sx + lw / 2, n.sy - r0 - 24]],
        [n.sx, n.sy + r0 + 2, '-50%, 0', 'below far', [n.sx - lw / 2, n.sy + r0 + 24, n.sx + lw / 2, n.sy + r0 + 42]],
      ];
      let slot: (typeof slots)[number] | null = null;
      if (show) {
        for (const sl of slots) {
          const box = sl[4];
          if (box[0] < 2 || box[2] > w - 2 || box[1] < 2 || box[3] > h - 2) continue; // never cut by the screen edge
          if (this.blockers.some((r) => box[2] > r.left - 4 && box[0] < r.right + 4 && box[3] > r.top - 4 && box[1] < r.bottom + 4)) continue;
          if (n.def.id !== this.selected && placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
          slot = sl;
          placed.push(box);
          break;
        }
        if (!slot) show = false;
      }
      if (show && slot) {
        n.label.style.transform = `translate3d(${slot[0].toFixed(1)}px, ${slot[1].toFixed(1)}px, 0) translate(${slot[2]})`;
        if (n.label.dataset.slot !== slot[3]) {
          n.label.dataset.slot = slot[3];
          n.label.classList.toggle('below', slot[3].startsWith('below'));
          n.label.classList.toggle('far', slot[3].endsWith('far'));
          n.label.classList.toggle('side', slot[3] === 'left' || slot[3] === 'right');
        }
        if (n.label.hidden) n.label.hidden = false;
      } else if (!n.label.hidden) n.label.hidden = true;
      n.label.classList.toggle('sel', n.def.id === this.selected);
    }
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
          // steer the approach instead of cancelling it (no jump in where the camera looks)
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
    if (this.flight) {
      this.flight.zoomK = Math.min(20, Math.max(0.3, this.flight.zoomK * f));
      return;
    }
    this.dist = Math.min(this.maxDist(), Math.max(this.minDist(), this.dist * f));
    if (this.sT < 1) this.sCamK = this.dist / this.camRef(this.focus, this.s);
  }

  /** Body under a screen point: inside its disc, or within 16 px of a body too small to hit. */
  pickAt(x: number, y: number): BodyNode | null {
    let best: BodyNode | null = null;
    let bestScore = Infinity;
    for (const n of this.nodes.values()) {
      if (!n.onScreen) continue;
      // a moon folded into its planet's dot (no label, no marker) is not something the user can see or aim at
      if (n.def.kind === 'moon' && n.label.hidden && n.def.id !== this.selected && n.rpx < 4) continue;
      const d = Math.hypot(x - n.sx, y - n.sy);
      const r = Math.max(n.rpx, 16);
      if (d > r) continue;
      const score = n.rpx >= 16 ? n.depth * 1e-9 : 1 + d; // a disc under the cursor wins; else the closest marker
      if (score < bestScore) {
        bestScore = score;
        best = n;
      }
    }
    return best;
  }

  private click(x: number, y: number) {
    const n = this.pickAt(x, y);
    if (!n) return;
    this.flyTo(n.def.id);
    this.hooks.onFocus(n.def.id);
  }

  private hover(x: number, y: number) {
    this.canvas.classList.toggle('pointing', !!this.pickAt(x, y));
  }

  resize() {
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ teardown ----
  /** Everything this scene created on the GPU and in the DOM goes; the WebGL context itself is released. */
  dispose(): { geometries: number; textures: number; programs: number } {
    if (this.disposed) return { geometries: 0, textures: 0, programs: 0 };
    const before = { geometries: this.renderer.info.memory.geometries, textures: this.renderer.info.memory.textures, programs: this.renderer.info.programs?.length ?? 0 };
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    for (const off of this.offs) off();
    this.offs = [];
    this.scene.traverse((o) => {
      const m = o as Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mat of mats) {
        for (const v of Object.values((mat as ShaderMaterial).uniforms ?? {})) {
          const t = (v as Uniform).value as Texture | null;
          if (t && (t as Texture).isTexture) t.dispose(); // idempotent; the loader's own textures included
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
    this.canvas.remove();
    this.labelsEl.remove();
    this.nodes.clear();
    solarStats.live--;
    return before;
  }

  get isDisposed() {
    return this.disposed;
  }

  /** Live distance helpers for the dossier (true values, km). */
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
}
