/**
 * Near-space (cislunar) scene, revealed as the camera pulls away from Earth:
 *  - the Moon's real path (astronomy-engine ephemeris, ±14 days),
 *  - lunar-distance rings in the ecliptic plane for scale,
 *  - the Sun–Earth line with the L1 / L2 Lagrange points (CR3BP, checked against JPL Horizons),
 *  - SOHO, DSCOVR and JWST on their real JPL Horizons trajectories,
 *  - this week's asteroid flybys (JPL CAD) on their real Horizons trajectories, with live positions.
 *
 * Group frame: J2000/ICRF scene axes; `update` applies the J2000 → of-date precession like the star sky.
 * Everything is true scale (1 unit = 6371 km); only the markers are drawn at a fixed pixel size.
 */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Group, MathUtils, Matrix4, Points, ShaderMaterial, Uniform, Vector3 } from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { precessionMatrix } from '../astro/astro';
import type { DeepCraft, Flyby } from '../data/feeds';
import type { FrameCtx, Pick } from '../layers/types';
import { toScreen } from '../layers/types';
import { AU, EARTH_R_KM, eclipticPole, LD_KM, moonPath, sunEarthFrame, sunEarthLagrange, trackPolyline, trackScene, type Track } from './ephem';

const DAY = 86_400_000;
const LD = LD_KM / EARTH_R_KM; // scene units
export const LD_RINGS = [1, 5, 10, 20] as const;

/** Colour by closest-approach distance: inside the Moon's orbit / within 5 LD / farther. */
export function flybyColor(distAu: number) {
  const ld = (distAu * AU) / LD_KM;
  return ld < 1 ? '#ff6a4a' : ld < 5 ? '#ffb45a' : '#8fd8ff';
}
export const CRAFT_COLOR: Record<DeepCraft['id'], string> = { soho: '#ffcf6a', dscovr: '#7af0d0', jwst: '#ffd98a' };

export interface FlybyEntry {
  f: Flyby;
  track: Track | null;
  color: Color;
  local: Vector3;
  world: Vector3;
  caLocal: Vector3;
  caWorld: Vector3;
  /** Position known at the current sim time. */
  live: boolean;
}
export interface CraftEntry {
  c: DeepCraft;
  local: Vector3;
  world: Vector3;
  live: boolean;
}
export type LPointId = 'L1' | 'L2';

const MARK_VERT = /* glsl */ `
  attribute vec3 color;
  attribute float size;
  attribute float glyph;
  attribute float alpha;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vGlyph;
  varying float vAlpha;
  void main() {
    vColor = color;
    vGlyph = glyph;
    vAlpha = alpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * uPixelRatio;
    if (alpha < 0.003) gl_PointSize = 0.0;
  }
`;
const MARK_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vGlyph;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = length(p);
    float a;
    if (vGlyph < 0.5) {
      // asteroid / body: bright core + soft halo
      a = smoothstep(0.34, 0.16, r) + 0.45 * exp(-r * r * 7.0);
    } else if (vGlyph < 1.5) {
      // Lagrange point: thin ring + small cross
      float ring = smoothstep(0.1, 0.0, abs(r - 0.72));
      float cross = (step(abs(p.x), 0.07) + step(abs(p.y), 0.07)) * step(r, 0.36);
      a = ring + min(cross, 1.0) * 0.9;
    } else if (vGlyph < 2.5) {
      // spacecraft: diamond outline + core
      float d = abs(p.x) + abs(p.y);
      a = smoothstep(0.1, 0.0, abs(d - 0.66)) + smoothstep(0.3, 0.12, d);
    } else {
      // closest-approach tick: hollow small ring
      a = smoothstep(0.16, 0.0, abs(r - 0.6)) * 0.9;
    }
    a *= vAlpha * smoothstep(1.0, 0.9, r);
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor * a * 1.6, a);
  }
`;

function lineMat(color: string | number, width: number, opts: Partial<{ dashed: boolean; vertexColors: boolean; dash: number; gap: number }> = {}) {
  const m = new LineMaterial({
    color: opts.vertexColors ? 0xffffff : new Color(color).getHex(),
    linewidth: width,
    vertexColors: !!opts.vertexColors,
    dashed: !!opts.dashed,
    dashSize: opts.dash ?? 1,
    gapSize: opts.gap ?? 1,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    worldUnits: false,
  });
  return m;
}

export class CislunarLayer {
  id = 'cislunar';
  visible = true;
  group = new Group();
  /** 0 near the globe … 1 out in near space (camera-distance driven; forced to 1 while a deep object is focused). */
  fade = 0;
  moonFade = 0;
  focused = false;
  flybys: FlybyEntry[] = [];
  crafts: CraftEntry[] = [];
  l1 = { local: new Vector3(), world: new Vector3(), km: 0 };
  l2 = { local: new Vector3(), world: new Vector3(), km: 0 };
  selectedId: string | null = null;
  hoverId: string | null = null;
  frame = new Matrix4();

  private moonLine: Line2;
  private moonMat: LineMaterial;
  private moonCenter = NaN;
  private rings: { line: Line2; mat: LineMaterial; r: number }[] = [];
  private axis: Line2;
  private axisMat: LineMaterial;
  private craftLines = new Map<string, { line: Line2; mat: LineMaterial }>();
  private neoLines: LineSegments2 | null = null;
  private neoMat: LineMaterial;
  private neoSegTimes: Float64Array = new Float64Array(0);
  private neoSegOwner: Uint16Array = new Uint16Array(0);
  private neoColorNow = NaN;
  private hiLine: Line2 | null = null;
  private hiMat: LineMaterial;
  private hiKey = '';
  private marks: Points;
  private markGeo = new BufferGeometry();
  private markMat: ShaderMaterial;
  private markCap = 0;
  private lastAxisDay = NaN;
  private craftPaths: { id: DeepCraft['id']; rot: Float64Array; times: number[] }[] = [];
  private craftFrameNow = NaN;
  private pole = eclipticPole();
  private e1 = new Vector3(1, 0, 0);
  private e2 = new Vector3();

  constructor(pixelRatio: number) {
    this.group.matrixAutoUpdate = false;
    this.group.renderOrder = 6;
    this.e2.crossVectors(this.pole, this.e1).normalize();
    // Moon's path
    this.moonMat = lineMat(0xffffff, 1.5, { vertexColors: true });
    this.moonLine = new Line2(new LineGeometry(), this.moonMat);
    this.moonLine.frustumCulled = false;
    this.group.add(this.moonLine);
    // Lunar-distance rings in the ecliptic plane
    for (const n of LD_RINGS) {
      const r = n * LD;
      const pts: number[] = [];
      for (let i = 0; i <= 256; i++) {
        const a = (i / 256) * Math.PI * 2;
        const v = this.e1.clone().multiplyScalar(Math.cos(a) * r).addScaledVector(this.e2, Math.sin(a) * r);
        pts.push(v.x, v.y, v.z);
      }
      const g = new LineGeometry();
      g.setPositions(pts);
      const mat = lineMat(0x6f8fb8, 1, { dashed: n !== 1, dash: r * 0.012, gap: r * 0.018 });
      const line = new Line2(g, mat);
      line.computeLineDistances();
      line.frustumCulled = false;
      this.rings.push({ line, mat, r });
      this.group.add(line);
    }
    // Sun–Earth line through L2, Earth, L1
    this.axisMat = lineMat(0xf2b45a, 1, { dashed: true, dash: 4, gap: 5 });
    this.axis = new Line2(new LineGeometry(), this.axisMat);
    this.axis.frustumCulled = false;
    this.group.add(this.axis);
    // Trajectories
    this.neoMat = lineMat(0xffffff, 1.15, { vertexColors: true });
    this.hiMat = lineMat(0xffffff, 2.4, { vertexColors: true });
    // Markers
    this.markMat = new ShaderMaterial({
      vertexShader: MARK_VERT,
      fragmentShader: MARK_FRAG,
      uniforms: { uPixelRatio: new Uniform(pixelRatio) },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.marks = new Points(this.markGeo, this.markMat);
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 22;
    this.group.add(this.marks);
  }

  setVisible(v: boolean) {
    this.visible = v;
  }

  // ------------------------------------------------------------ data ----
  setFlybys(objects: Flyby[]) {
    this.flybys = objects
      .slice()
      .sort((a, b) => a.distAu - b.distAu)
      .map((f) => ({
        f,
        track: f.track,
        color: new Color(flybyColor(f.distAu)),
        local: new Vector3(),
        world: new Vector3(),
        caLocal: f.track ? (trackScene(f.track, f.ca) ?? new Vector3()) : new Vector3(),
        caWorld: new Vector3(),
        live: false,
      }));
    // One merged segment buffer for every trajectory (one draw call).
    const pos: number[] = [];
    const times: number[] = [];
    const owner: number[] = [];
    this.flybys.forEach((e, i) => {
      if (!e.track) return;
      const pl = trackPolyline(e.track, -Infinity, Infinity, 2);
      for (let k = 0; k < pl.times.length - 1; k++) {
        pos.push(pl.pos[k * 3], pl.pos[k * 3 + 1], pl.pos[k * 3 + 2], pl.pos[k * 3 + 3], pl.pos[k * 3 + 4], pl.pos[k * 3 + 5]);
        times.push(pl.times[k], pl.times[k + 1]);
        owner.push(i);
      }
    });
    if (this.neoLines) {
      this.group.remove(this.neoLines);
      this.neoLines.geometry.dispose();
    }
    const g = new LineSegmentsGeometry();
    g.setPositions(pos);
    g.setColors(new Float32Array(pos.length));
    this.neoLines = new LineSegments2(g, this.neoMat);
    this.neoLines.frustumCulled = false;
    this.group.add(this.neoLines);
    this.neoSegTimes = Float64Array.from(times);
    this.neoSegOwner = Uint16Array.from(owner);
    this.neoColorNow = NaN;
    this.hiKey = '';
    this.resizeMarks();
  }

  setCrafts(crafts: DeepCraft[]) {
    for (const { line } of this.craftLines.values()) {
      this.group.remove(line);
      line.geometry.dispose();
    }
    this.craftLines.clear();
    this.crafts = crafts.map((c) => ({ c, local: new Vector3(), world: new Vector3(), live: false }));
    this.craftPaths = [];
    for (const c of crafts) {
      if (!c.track) continue;
      const pl = trackPolyline(c.track, -Infinity, Infinity, 2);
      // Coordinates in the Sun–Earth rotating frame of each sample's own time (fixed once).
      const rot = new Float64Array(pl.pos.length);
      const fx = new Vector3();
      const fy = new Vector3();
      const fz = new Vector3();
      for (let i = 0; i < pl.times.length; i++) {
        sunEarthFrame(new Date(pl.times[i]), fx, fy, fz);
        const px = pl.pos[i * 3];
        const py = pl.pos[i * 3 + 1];
        const pz = pl.pos[i * 3 + 2];
        rot[i * 3] = px * fx.x + py * fx.y + pz * fx.z;
        rot[i * 3 + 1] = px * fy.x + py * fy.y + pz * fy.z;
        rot[i * 3 + 2] = px * fz.x + py * fz.y + pz * fz.z;
      }
      const mat = lineMat(0xffffff, 1.2, { vertexColors: true });
      const line = new Line2(new LineGeometry(), mat);
      line.frustumCulled = false;
      this.craftLines.set(c.id, { line, mat });
      this.craftPaths.push({ id: c.id, rot, times: pl.times });
      this.group.add(line);
    }
    this.craftFrameNow = NaN;
    this.resizeMarks();
  }

  craft(id: DeepCraft['id']) {
    return this.crafts.find((c) => c.c.id === id) ?? null;
  }

  flyby(des: string) {
    return this.flybys.find((e) => e.f.des === des) ?? null;
  }

  // ------------------------------------------------------------ markers ----
  /** Marker slots: Earth, Moon, L1, L2, crafts (SOHO, DSCOVR), asteroids, CA ticks. */
  private resizeMarks() {
    const n = 4 + this.crafts.length + this.flybys.length * 2;
    this.markCap = n;
    this.markGeo.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3));
    this.markGeo.setAttribute('color', new BufferAttribute(new Float32Array(n * 3), 3));
    this.markGeo.setAttribute('size', new BufferAttribute(new Float32Array(n), 1));
    this.markGeo.setAttribute('glyph', new BufferAttribute(new Float32Array(n), 1));
    this.markGeo.setAttribute('alpha', new BufferAttribute(new Float32Array(n), 1));
  }

  // ------------------------------------------------------------ frame ----
  update(ctx: FrameCtx, moonWorld: Vector3, skyMode: boolean) {
    const camD = ctx.camera.position.length();
    const show = this.visible && !skyMode;
    const goal = show ? (this.focused ? 1 : MathUtils.smoothstep(camD, 16, 70)) : 0;
    const goalMoon = show ? (this.focused ? 1 : MathUtils.smoothstep(camD, 6, 22)) : 0;
    const k = 1 - Math.exp(-ctx.dt * 6);
    this.fade += (goal - this.fade) * k;
    this.moonFade += (goalMoon - this.moonFade) * k;
    this.group.visible = this.moonFade > 0.002 || this.fade > 0.002;
    if (!this.group.visible) return;

    precessionMatrix(ctx.date, this.frame);
    this.group.matrix.copy(this.frame);
    this.group.matrixWorldNeedsUpdate = true;
    const w = ctx.width;
    const hgt = ctx.height;
    for (const m of [this.moonMat, this.axisMat, this.neoMat, this.hiMat, ...this.rings.map((r) => r.mat), ...[...this.craftLines.values()].map((c) => c.mat)]) {
      m.resolution.set(w, hgt);
    }

    // Moon path: ±14 days around the sim time, rebuilt every 12 simulated hours.
    if (!(Math.abs(ctx.now - this.moonCenter) < DAY / 2)) {
      this.moonCenter = ctx.now;
      const p = moonPath(ctx.now - 14 * DAY, ctx.now + 14 * DAY, 3 * 3_600_000);
      const cols: number[] = [];
      for (const t of p.times) {
        // Brighter just behind the Moon (where it has been), dimmer far ahead.
        const dt = (t - ctx.now) / DAY;
        const kk = dt < 0 ? 0.35 + 0.65 * Math.exp(dt / 6) : 0.35 + 0.4 * Math.exp(-dt / 2);
        cols.push(0.78 * kk, 0.84 * kk, 0.95 * kk);
      }
      const g = new LineGeometry();
      g.setPositions(p.pos);
      g.setColors(cols);
      this.moonLine.geometry.dispose();
      this.moonLine.geometry = g;
    }
    // At the widest zoom the inner system shrinks to ~100 px: thin the overlapping lines so it doesn't bloom into a blob.
    const farDim = 1 - 0.65 * MathUtils.smoothstep(camD, 900, 3000);
    this.moonMat.opacity = this.moonFade * 0.9 * farDim;

    // Scale rings: each visible while it reads at a sensible size on screen.
    for (const r of this.rings) {
      const rel = r.r / Math.max(camD, 1e-3);
      r.mat.opacity = Math.max(this.moonFade * 0.6, this.fade) * MathUtils.smoothstep(rel, 0.05, 0.16) * (1 - MathUtils.smoothstep(rel, 1.6, 4)) * (r.r === LD ? 0.32 : 0.45) * (r.r <= 5 * LD ? farDim : 1);
    }

    // Lagrange points + Sun line (recomputed every simulated hour; they move ~1°/day with the Earth).
    const hour = Math.floor(ctx.now / 3_600_000);
    if (hour !== this.lastAxisDay) {
      this.lastAxisDay = hour;
      const L = sunEarthLagrange(ctx.date, this.l1.local, this.l2.local);
      this.l1.km = L.l1Km;
      this.l2.km = L.l2Km;
      const a = this.l2.local.clone().multiplyScalar(1.18);
      const b = this.l1.local.clone().multiplyScalar(1.6);
      const g = new LineGeometry();
      g.setPositions([a.x, a.y, a.z, 0, 0, 0, b.x, b.y, b.z]);
      this.axis.geometry.dispose();
      this.axis.geometry = g;
      this.axis.computeLineDistances();
    }
    this.l1.world.copy(this.l1.local).applyMatrix4(this.frame);
    this.l2.world.copy(this.l2.local).applyMatrix4(this.frame);
    this.axisMat.opacity = this.fade * 0.55 * farDim;

    this.updateCraftPaths(ctx.now);
    for (const c of this.crafts) {
      c.live = !!c.c.track && trackScene(c.c.track, ctx.now, c.local) !== null;
      if (c.live) c.world.copy(c.local).applyMatrix4(this.frame);
      const cl = this.craftLines.get(c.c.id);
      if (cl) cl.mat.opacity = this.fade * (this.selectedId === c.c.id || this.selectedId === c.c.point ? 1 : 0.7 * farDim);
    }
    for (const e of this.flybys) {
      e.live = !!e.track && trackScene(e.track, ctx.now, e.local) !== null;
      if (e.live) e.world.copy(e.local).applyMatrix4(this.frame);
      e.caWorld.copy(e.caLocal).applyMatrix4(this.frame);
    }

    this.updateNeoColors(ctx.now);
    this.neoMat.opacity = this.fade * (this.selectedId ? 0.45 : 0.75);
    this.updateHighlight();
    this.hiMat.opacity = this.fade;
    this.writeMarks(moonWorld);
  }

  /** Re-project the L1/L2 orbits from the rotating frame onto today's Sun–Earth line (every 6 simulated hours). */
  private updateCraftPaths(now: number) {
    if (Math.abs(now - this.craftFrameNow) < 6 * 3_600_000) return;
    this.craftFrameNow = now;
    const { x, y, z } = sunEarthFrame(new Date(now));
    for (const p of this.craftPaths) {
      const cl = this.craftLines.get(p.id);
      if (!cl) continue;
      const col = new Color(CRAFT_COLOR[p.id]);
      const pos: number[] = [];
      const cols: number[] = [];
      for (let i = 0; i < p.times.length; i++) {
        const a = p.rot[i * 3];
        const b = p.rot[i * 3 + 1];
        const c = p.rot[i * 3 + 2];
        pos.push(a * x.x + b * y.x + c * z.x, a * x.y + b * y.y + c * z.y, a * x.z + b * y.z + c * z.z);
        // Brightest around now; the loop fades out ±2 months away so its direction of travel reads.
        const k = 0.18 + 0.82 * Math.exp(-Math.abs(p.times[i] - now) / (40 * DAY));
        cols.push(col.r * k, col.g * k, col.b * k);
      }
      const g = new LineGeometry();
      g.setPositions(pos);
      g.setColors(cols);
      cl.line.geometry.dispose();
      cl.line.geometry = g;
    }
  }

  private updateNeoColors(now: number) {
    if (!this.neoLines || Math.abs(now - this.neoColorNow) < 15 * 60_000) return;
    this.neoColorNow = now;
    const attr = this.neoLines.geometry.getAttribute('instanceColorStart') as any;
    const arr: Float32Array = attr.data.array;
    const n = this.neoSegOwner.length;
    for (let s = 0; s < n; s++) {
      const e = this.flybys[this.neoSegOwner[s]];
      for (let j = 0; j < 2; j++) {
        const t = this.neoSegTimes[s * 2 + j];
        arr[s * 6 + j * 3] = e.color.r * this.trailGain(t, e.f.ca, now);
        arr[s * 6 + j * 3 + 1] = e.color.g * this.trailGain(t, e.f.ca, now);
        arr[s * 6 + j * 3 + 2] = e.color.b * this.trailGain(t, e.f.ca, now);
      }
    }
    attr.data.needsUpdate = true;
  }

  /** Brightness along a flyby path: peaks at closest approach, already-flown part dimmer, faint far away. */
  private trailGain(t: number, ca: number, now: number) {
    // ±1.6 days around closest approach carry the line; the rest is a faint thread to the live marker.
    const x = (t - ca) / (1.6 * DAY);
    const g = 0.05 + 0.95 * Math.exp(-x * x);
    return g * (t <= now ? 0.45 : 1);
  }

  private updateHighlight() {
    const id = this.selectedId ?? this.hoverId;
    const e = id ? this.flybys.find((f) => `neo-${f.f.des}` === id) : null;
    const key = e ? e.f.des : '';
    if (key === this.hiKey) {
      if (this.hiLine) this.hiLine.visible = !!e;
      return;
    }
    this.hiKey = key;
    if (this.hiLine) {
      this.group.remove(this.hiLine);
      this.hiLine.geometry.dispose();
      this.hiLine = null;
    }
    if (!e?.track) return;
    const pl = trackPolyline(e.track, -Infinity, Infinity, 3);
    const g = new LineGeometry();
    g.setPositions(pl.pos);
    const cols: number[] = [];
    for (const t of pl.times) {
      const kk = this.trailGain(t, e.f.ca, Date.now()) * 1.1;
      cols.push(e.color.r * kk, e.color.g * kk, e.color.b * kk);
    }
    g.setColors(cols);
    this.hiLine = new Line2(g, this.hiMat);
    this.hiLine.frustumCulled = false;
    this.group.add(this.hiLine);
  }

  private writeMarks(moonWorld: Vector3) {
    if (!this.markCap) this.resizeMarks();
    const P = this.markGeo.getAttribute('position') as BufferAttribute;
    const C = this.markGeo.getAttribute('color') as BufferAttribute;
    const S = this.markGeo.getAttribute('size') as BufferAttribute;
    const G = this.markGeo.getAttribute('glyph') as BufferAttribute;
    const A = this.markGeo.getAttribute('alpha') as BufferAttribute;
    let i = 0;
    const inv = _inv.copy(this.frame).invert();
    const put = (local: Vector3, col: Color, size: number, glyph: number, alpha: number) => {
      P.setXYZ(i, local.x, local.y, local.z);
      C.setXYZ(i, col.r, col.g, col.b);
      S.setX(i, size);
      G.setX(i, glyph);
      A.setX(i, alpha);
      i++;
    };
    put(_zero, _earthCol, 11, 0, this.fade * 0.9);
    put(_tmp.copy(moonWorld).applyMatrix4(inv), _moonCol, 9, 0, this.fade * 0.85);
    put(this.l1.local, _lCol, this.selectedId === 'L1' ? 26 : 20, 1, this.fade);
    put(this.l2.local, _lCol, this.selectedId === 'L2' ? 26 : 20, 1, this.fade);
    for (const c of this.crafts) {
      // JWST's own marker / 3D model come from the spacecraft manager.
      const sel = this.selectedId === c.c.id;
      put(c.local, _tmpC.set(CRAFT_COLOR[c.c.id]), sel ? 15 : 11, 2, c.live && c.c.id !== 'jwst' ? this.fade : 0);
    }
    for (const e of this.flybys) {
      const id = `neo-${e.f.des}`;
      const sel = this.selectedId === id || this.hoverId === id;
      const base = 7 + Math.min(5, Math.max(0, (26 - (e.f.h ?? 26)) * 0.9));
      put(e.local, e.color, sel ? base + 6 : base, 0, e.live ? this.fade : 0);
    }
    for (const e of this.flybys) put(e.caLocal, e.color, 9, 3, e.track ? this.fade * 0.75 : 0);
    for (; i < this.markCap; i++) A.setX(i, 0);
    for (const a of [P, C, S, G, A]) a.needsUpdate = true;
  }

  // ------------------------------------------------------------ picking ----
  pick(x: number, y: number, ctx: FrameCtx, maxPx: number): { pick: Pick; px: number } | null {
    if (this.fade < 0.35) return null;
    let best: { pick: Pick; px: number } | null = null;
    const consider = (world: Vector3, slack: number, make: () => Pick) => {
      const s = toScreen(world, ctx);
      if (!s) return;
      const d = Math.hypot(s.x - x, s.y - y) - slack;
      if (d < maxPx && (!best || d < best.px)) best = { pick: make(), px: d };
    };
    for (const e of this.flybys) if (e.live) consider(e.world, 3, () => this.flybyPick(e));
    for (const c of this.crafts) if (c.live && c.c.id !== 'jwst') consider(c.world, 4, () => this.craftPick(c));
    consider(this.l1.world, 7, () => this.lPick('L1'));
    consider(this.l2.world, 7, () => this.lPick('L2'));
    return best;
  }

  flybyPick(e: FlybyEntry): Pick {
    return { kind: 'asteroid', id: `neo-${e.f.des}`, data: e, world: () => (e.live ? e.world.clone() : e.caWorld.clone()) };
  }
  craftPick(c: CraftEntry): Pick {
    return { kind: 'probe', id: c.c.id, data: c, world: () => c.world.clone() };
  }
  lPick(id: LPointId): Pick {
    const p = id === 'L1' ? this.l1 : this.l2;
    return { kind: 'lpoint', id, data: id, world: () => p.world.clone() };
  }
}

const _zero = new Vector3();
const _tmp = new Vector3();
const _inv = new Matrix4();
const _tmpC = new Color();
const _earthCol = new Color('#8fc8ff');
const _moonCol = new Color('#d8dde8');
const _lCol = new Color('#f2c27a');

