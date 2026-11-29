/**
 * Every active satellite (CelesTrak GP catalogue), propagated with SGP4 in a worker.
 *
 * The worker returns positions + velocities at time t0 as fast as it can; the vertex shader advances each
 * point with p + v·Δt + ½·a·Δt² (two-body gravity), so motion stays smooth at 60 fps between updates and
 * at high time-warp. Selecting a satellite draws its inertial orbit and its ground track.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Line,
  LineBasicMaterial,
  Points,
  ShaderMaterial,
  Uniform,
  Vector3,
  Vector4,
} from 'three';
import { KM, latLonToLocal } from '../astro/astro';
import { toScreen, type FrameCtx, type Layer, type Pick } from './types';
import type { SatCategory, SatMeta } from './sat.worker';
import type { Pass } from '../sky/passes';
import SatWorker from './sat.worker?worker';
import { relief } from '../globe/relief';

export const SAT_GROUPS: { id: string; label: string; color: string; cats: SatCategory[] }[] = [
  { id: 'station', label: 'Crewed stations', color: '#ffd27a', cats: ['station'] },
  { id: 'starlink', label: 'Starlink', color: '#a9d8ff', cats: ['starlink'] },
  { id: 'broadband', label: 'OneWeb & Kuiper', color: '#7fe6d2', cats: ['oneweb', 'kuiper'] },
  { id: 'leo', label: 'Other low orbit', color: '#eef3ff', cats: ['leo'] },
  { id: 'gnss', label: 'Navigation (GPS, Galileo…)', color: '#c3a4ff', cats: ['gnss', 'meo'] },
  { id: 'geo', label: 'Geostationary', color: '#ffb36b', cats: ['geo'] },
  { id: 'heo', label: 'Highly elliptical', color: '#ff8fb8', cats: ['heo'] },
];
const groupOf: Record<SatCategory, number> = {} as any;
SAT_GROUPS.forEach((g, i) => g.cats.forEach((c) => (groupOf[c] = i)));

const MU_SCENE = 398600.4418 * KM * KM * KM; // scene units³ / s²

const VERT = /* glsl */ `
  attribute vec3 aVel;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aOn;
  uniform float uDt;
  uniform float uPixelRatio;
  uniform float uSel;
  uniform float uHover;
  uniform float uMu;
  uniform vec3 uSunDir;
  uniform vec4 uHideIdx;
  uniform vec4 uHideFade;
  varying vec3 vColor;
  varying float vSel;
  varying float vOn;
  varying float vFade;
  void main() {
    vec3 p = position;
    float r = length(p);
    vec3 a = r < 0.5 ? vec3(0.0) : -uMu * p / (r * r * r); // decayed objects sit at the origin
    p += aVel * uDt + 0.5 * a * uDt * uDt;
    float id = float(gl_VertexID);
    vSel = abs(id - uSel) < 0.5 ? 1.0 : (abs(id - uHover) < 0.5 ? 0.6 : 0.0);
    // Smoothly fade out point sprite when replaced by a close-up 3D NASA spacecraft model.
    float hide = 0.0;
    if (abs(id - uHideIdx.x) < 0.5) hide = uHideFade.x;
    else if (abs(id - uHideIdx.y) < 0.5) hide = uHideFade.y;
    else if (abs(id - uHideIdx.z) < 0.5) hide = uHideFade.z;
    else if (abs(id - uHideIdx.w) < 0.5) hide = uHideFade.w;
    vFade = 1.0 - hide;
    // In Earth's shadow (cylinder model) a satellite is unlit: draw it dim.
    float ps = dot(p, uSunDir);
    float eclipsed = (ps < 0.0 && length(p - ps * uSunDir) < 1.0) ? 1.0 : 0.0;
    vColor = aColor * mix(1.0, 0.28, eclipsed);
    vOn = aOn * step(0.5, r) * step(0.01, vFade);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float dist = -mv.z;
    float px = aSize * uPixelRatio * clamp(3.2 / dist, 0.55, 1.5);
    gl_PointSize = vOn < 0.5 ? 0.0 : px * (1.0 + vSel * 2.2) * mix(0.35, 1.0, vFade);
    gl_Position = projectionMatrix * mv;
  }
`;
const FRAG = /* glsl */ `
  uniform float uGain;
  varying vec3 vColor;
  varying float vSel;
  varying float vOn;
  varying float vFade;
  void main() {
    if (vOn < 0.5) discard;
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(q, q);
    if (r2 > 1.0) discard;
    float core = exp(-r2 * 9.0);
    float halo = exp(-r2 * 2.5) * 0.25;
    float ring = vSel * smoothstep(0.12, 0.0, abs(sqrt(r2) - 0.8)) * 1.5;
    vec3 c = ((vColor * (core * 1.6 + halo)) * uGain + vec3(1.0) * ring) * vFade;
    gl_FragColor = vec4(c, 1.0);
  }
`;

export interface SatState {
  meta: SatMeta;
  index: number;
}

export class SatelliteLayer implements Layer {
  id = 'satellites';
  visible = true;
  group = new Group();
  metas: SatMeta[] = [];
  ready = false;
  groupVisible = SAT_GROUPS.map(() => true);
  counts = SAT_GROUPS.map(() => 0);
  onReady: () => void = () => {};

  private worker: Worker;
  private points: Points | null = null;
  private geo = new BufferGeometry();
  mat: ShaderMaterial;
  private pos = new Float32Array(0); // scene units at stateTime
  private vel = new Float32Array(0); // scene units / s
  private stateTime = 0;
  private pending = false;
  /** Incremented on every clock jump / rate change so stale worker results can be discarded. */
  private epoch = 0;
  private nowFn: () => number = () => Date.now();
  private selected = -1;
  private orbitLine: Line | null = null;
  private trackLine: Line | null = null;
  earthGroup: Group | null = null;
  private tmp = new Vector3();

  constructor() {
    this.worker = new SatWorker();
    this.worker.onmessage = (e) => this.onMessage(e.data);
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uDt: new Uniform(0),
        uPixelRatio: new Uniform(Math.min(devicePixelRatio, 2)),
        uSel: new Uniform(-1),
        uHover: new Uniform(-1),
        uMu: new Uniform(MU_SCENE),
        uSunDir: new Uniform(new Vector3(1, 0, 0)),
        uGain: new Uniform(1),
        uHideIdx: new Uniform(new Vector4(-1, -1, -1, -1)),
        uHideFade: new Uniform(new Vector4(0, 0, 0, 0)),
      },
    });
  }

  /** Call when simulated time jumps or changes rate. */
  invalidate() {
    this.epoch++;
  }

  load(tle: string, now: () => number) {
    this.nowFn = now;
    this.worker.postMessage({ type: 'init', tle });
  }

  private passReq = 0;
  private passCb: ((passes: Pass[], found: number[]) => void) | null = null;

  /** Ask the worker for visible passes of the given NORAD ids over an observer (latest request wins). */
  requestPasses(obs: { lat: number; lon: number; heightKm: number }, ids: number[], time: number, hours: number, cb: (passes: Pass[], found: number[]) => void) {
    this.passReq++;
    this.passCb = cb;
    this.worker.postMessage({ type: 'passes', req: this.passReq, ids, time, hours, ...obs });
  }

  private onMessage(m: any) {
    if (m.type === 'passes') {
      if (m.req === this.passReq) this.passCb?.(m.passes, m.found);
      return;
    }
    if (m.type === 'meta') {
      this.metas = m.metas;
      this.build();
      this.requestTick();
    } else if (m.type === 'state') {
      const n = this.metas.length;
      this.pending = false;
      // Drop states computed before a clock jump; ask again for the new time.
      if (this.pos.length !== n * 3 || m.epoch !== this.epoch) return this.requestTick();
      const p = m.pos as Float32Array;
      const v = m.vel as Float32Array;
      for (let i = 0; i < n * 3; i++) {
        this.pos[i] = p[i] * KM;
        this.vel[i] = v[i] * KM;
      }
      this.stateTime = m.time;
      (this.geo.getAttribute('position') as BufferAttribute).needsUpdate = true;
      (this.geo.getAttribute('aVel') as BufferAttribute).needsUpdate = true;
      if (!this.ready) {
        this.ready = true;
        this.onReady();
      }
    } else if (m.type === 'orbit') {
      if (m.index !== this.selected) return;
      this.drawOrbit(m.path, m.track);
    }
  }

  private lastEpochAsked = -1;
  private requestTick() {
    if (this.pending) return;
    this.pending = true;
    this.lastEpochAsked = this.epoch;
    this.worker.postMessage({ type: 'tick', time: this.nowFn(), epoch: this.epoch });
  }

  private build() {
    const n = this.metas.length;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    const color = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const on = new Float32Array(n);
    const c = new Color();
    this.counts = SAT_GROUPS.map(() => 0);
    this.metas.forEach((m, i) => {
      const g = groupOf[m.cat];
      this.counts[g]++;
      c.set(SAT_GROUPS[g].color).convertSRGBToLinear();
      color.set([c.r, c.g, c.b], i * 3);
      size[i] = m.cat === 'station' ? 9 : m.cat === 'geo' || m.cat === 'gnss' ? 4.2 : 3.2;
      on[i] = 1;
    });
    this.geo = new BufferGeometry();
    this.geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aVel', new BufferAttribute(this.vel, 3));
    this.geo.setAttribute('aColor', new BufferAttribute(color, 3));
    this.geo.setAttribute('aSize', new BufferAttribute(size, 1));
    this.geo.setAttribute('aOn', new BufferAttribute(on, 1));
    if (this.points) this.group.remove(this.points);
    this.points = new Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
    this.group.add(this.points);
    this.applyGroupVisibility();
  }

  setGroupVisible(g: number, v: boolean) {
    this.groupVisible[g] = v;
    this.applyGroupVisibility();
  }

  private applyGroupVisibility() {
    const attr = this.geo.getAttribute('aOn') as BufferAttribute | undefined;
    if (!attr) return;
    this.metas.forEach((m, i) => (attr.array[i] = this.groupVisible[groupOf[m.cat]] ? 1 : 0));
    attr.needsUpdate = true;
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
    if (this.orbitLine) this.orbitLine.visible = v;
    if (this.trackLine) this.trackLine.visible = v;
  }

  /** Current world position of satellite i (extrapolated like the shader). */
  worldOf(i: number, out = new Vector3()) {
    return this.worldAt(i, (this.nowFn() - this.stateTime) / 1000, out);
  }

  /** worldOf with the extrapolation time already known (loops over every satellite read the clock once). */
  private worldAt(i: number, dt: number, out: Vector3) {
    const k = i * 3;
    out.set(this.pos[k], this.pos[k + 1], this.pos[k + 2]);
    const r = out.length();
    if (r < 0.5) return out;
    const f = (-MU_SCENE / (r * r * r)) * 0.5 * dt * dt;
    out.x += this.vel[k] * dt + out.x * f;
    out.y += this.vel[k + 1] * dt + out.y * f;
    out.z += this.vel[k + 2] * dt + out.z * f;
    return out;
  }

  velocityOf(i: number) {
    const k = i * 3;
    return Math.hypot(this.vel[k], this.vel[k + 1], this.vel[k + 2]) / KM; // km/s
  }

  /** Extrapolated world velocity vector of satellite i (scene units / s). */
  velWorldOf(i: number, out = new Vector3()) {
    const dt = (this.nowFn() - this.stateTime) / 1000;
    const k = i * 3;
    const px = this.pos[k];
    const py = this.pos[k + 1];
    const pz = this.pos[k + 2];
    const r = Math.hypot(px, py, pz);
    if (r < 0.5) return out.set(this.vel[k], this.vel[k + 1], this.vel[k + 2]);
    const f = (-MU_SCENE / (r * r * r)) * dt;
    return out.set(this.vel[k] + px * f, this.vel[k + 1] + py * f, this.vel[k + 2] + pz * f);
  }

  isGroupVisible(i: number) {
    const m = this.metas[i];
    return !!m && !!this.groupVisible[groupOf[m.cat]];
  }

  /** Smoothly hide up to 4 point sprites currently rendered as 3D spacecraft models. */
  setModelHides(indices: number[], fades: number[]) {
    const idx = this.mat.uniforms.uHideIdx.value as Vector4;
    const fd = this.mat.uniforms.uHideFade.value as Vector4;
    idx.set(indices[0] ?? -1, indices[1] ?? -1, indices[2] ?? -1, indices[3] ?? -1);
    fd.set(fades[0] ?? 0, fades[1] ?? 0, fades[2] ?? 0, fades[3] ?? 0);
  }

  /** Find the single closest visible satellite within maxDist (Earth radii) of camPos. */
  nearestWithin(camPos: Vector3, maxDist: number) {
    if (!this.visible || !this.ready) return -1;
    let bestI = -1;
    let bestD2 = maxDist * maxDist;
    const w = this.tmp;
    const dt = (this.nowFn() - this.stateTime) / 1000;
    for (let i = 0; i < this.metas.length; i++) {
      if (!this.groupVisible[groupOf[this.metas[i].cat]]) continue;
      this.worldAt(i, dt, w);
      if (w.lengthSq() < 0.25) continue;
      const d2 = w.distanceToSquared(camPos);
      if (d2 < bestD2) {
        bestD2 = d2;
        bestI = i;
      }
    }
    return bestI;
  }

  indexOf(id: number) {
    return this.metas.findIndex((m) => m.id === id);
  }

  findByName(q: string, limit = 8) {
    const s = q.trim().toUpperCase();
    if (!s) return [];
    const scored: { meta: SatMeta; index: number; score: number }[] = [];
    const wantsHubble = 'HUBBLE SPACE TELESCOPE'.includes(s) && s.length >= 3;
    const wantsTiangong = 'TIANGONG'.includes(s) && s.length >= 3;
    const wantsChandra = 'CHANDRA'.includes(s) && s.length >= 3;
    const wantsFermi = 'FERMI'.includes(s) && s.length >= 3;
    for (let i = 0; i < this.metas.length; i++) {
      const m = this.metas[i];
      const n = m.name.toUpperCase();
      let score = -1;
      if (String(m.id) === s) score = 0;
      else if (m.id === 20580 && wantsHubble) score = 0.2;
      else if (m.id === 48274 && wantsTiangong) score = 0.2;
      else if (m.id === 25867 && wantsChandra) score = 0.2;
      else if (m.id === 33053 && wantsFermi) score = 0.2;
      else if (n === s || n.startsWith(`${s} (`)) score = 1;
      else if (n.startsWith(s)) score = 2;
      else if (n.split(/[^A-Z0-9]+/).some((w) => w.startsWith(s))) score = 3;
      else if (n.includes(s)) score = 4;
      if (score >= 0) scored.push({ meta: m, index: i, score: score + (m.cat === 'station' ? -0.5 : 0) });
    }
    return scored
      .sort((a, b) => a.score - b.score || a.meta.name.length - b.meta.name.length)
      .slice(0, limit)
      .map(({ meta, index }) => ({ meta, index }));
  }

  select(index: number) {
    this.selected = index;
    this.mat.uniforms.uSel.value = index;
    this.clearOrbit();
    if (index >= 0) this.worker.postMessage({ type: 'orbit', index, time: this.nowFn() });
  }

  hover(index: number) {
    this.mat.uniforms.uHover.value = index;
  }

  private clearOrbit() {
    for (const l of [this.orbitLine, this.trackLine]) {
      if (!l) continue;
      l.parent?.remove(l);
      l.geometry.dispose();
    }
    this.orbitLine = this.trackLine = null;
  }

  private drawOrbit(path: Float32Array, track: Float32Array) {
    this.clearOrbit();
    const meta = this.metas[this.selected];
    const col = new Color(SAT_GROUPS[groupOf[meta.cat]].color);
    // Inertial orbit, fading toward the end of the revolution.
    const n = path.length / 3;
    const p = new Float32Array(path.length);
    const c = new Float32Array(path.length);
    for (let i = 0; i < n; i++) {
      p[i * 3] = path[i * 3] * KM;
      p[i * 3 + 1] = path[i * 3 + 1] * KM;
      p[i * 3 + 2] = path[i * 3 + 2] * KM;
      const k = 1 - i / n;
      c.set([col.r * (0.25 + 0.75 * k), col.g * (0.25 + 0.75 * k), col.b * (0.25 + 0.75 * k)], i * 3);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(p, 3));
    g.setAttribute('color', new BufferAttribute(c, 3));
    this.orbitLine = new Line(
      g,
      new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false }),
    );
    this.orbitLine.renderOrder = 19;
    this.orbitLine.frustumCulled = false;
    this.group.add(this.orbitLine);

    // Ground track on the body-fixed Earth; break the line at the antimeridian.
    if (!this.earthGroup) return;
    const m = track.length / 2;
    const tp: number[] = [];
    const tc: number[] = [];
    const v = new Vector3();
    for (let i = 0; i < m; i++) {
      const lat = track[i * 2];
      const lon = track[i * 2 + 1];
      latLonToLocal(lat, lon, 1.0076, v);
      tp.push(v.x, v.y, v.z);
      const past = i < m / 4;
      const k = past ? 0.25 : 0.9 - 0.6 * ((i - m / 4) / (m * 0.75));
      tc.push(col.r * k, col.g * k, col.b * k);
    }
    const tg = new BufferGeometry();
    tg.setAttribute('position', new BufferAttribute(new Float32Array(tp), 3));
    tg.setAttribute('color', new BufferAttribute(new Float32Array(tc), 3));
    this.trackLine = new Line(
      tg,
      relief.liftMaterial(new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false })),
    );
    this.trackLine.renderOrder = 19;
    this.trackLine.frustumCulled = false;
    this.earthGroup.add(this.trackLine);
  }

  update(ctx: FrameCtx) {
    if (!this.ready && this.metas.length === 0) return;
    const dt = (ctx.now - this.stateTime) / 1000;
    // Taylor extrapolation is excellent for minutes but meaningless across a large jump (scrubbing days):
    // hold the last state until the worker answers for the new time (typically one frame later).
    this.mat.uniforms.uDt.value = Math.abs(dt) > 900 ? 0 : dt;
    this.mat.uniforms.uSunDir.value.copy(ctx.sunDir);
    // The shader extrapolates every point from its velocity, which stays sub-pixel for well over a second of
    // simulated time: re-propagate (SGP4 for ~10k objects) only when the state is that old, far less often while
    // the layer is hidden (Geography, sky-watch bookkeeping), never in a background tab or after a clock jump wait.
    const maxAgeMs = this.visible ? 1500 : 20_000;
    const epochStale = this.lastEpochAsked !== this.epoch;
    if (!document.hidden && (epochStale || Math.abs(ctx.now - this.stateTime) > maxAgeMs)) this.requestTick();
    // Refresh the selected orbit occasionally (perturbations / time warp).
    const wallSec = performance.now() * 0.001;
    if (this.selected >= 0 && Math.abs(dt) < 5 && wallSec % 20 < ctx.dt) {
      this.worker.postMessage({ type: 'orbit', index: this.selected, time: ctx.now });
    }
  }

  pick(x: number, y: number, ctx: FrameCtx, maxPx: number) {
    if (!this.visible || !this.ready) return null;
    let bestI = -1;
    let bestD = maxPx;
    const s = { x: 0, y: 0 };
    const dt = (this.nowFn() - this.stateTime) / 1000;
    for (let i = 0; i < this.metas.length; i++) {
      if (!this.groupVisible[groupOf[this.metas[i].cat]]) continue;
      const w = this.worldAt(i, dt, this.tmp);
      if (w.lengthSq() < 0.25) continue;
      if (!toScreen(w, ctx, s)) continue;
      const d = Math.hypot(s.x - x, s.y - y) - (this.metas[i].cat === 'station' ? 6 : 0);
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    if (bestI < 0) return null;
    const idx = bestI;
    const pick: Pick = {
      kind: 'satellite',
      id: String(this.metas[idx].id),
      data: { meta: this.metas[idx], index: idx } satisfies SatState,
      world: () => this.worldOf(idx),
    };
    return { pick, px: bestD };
  }
}
