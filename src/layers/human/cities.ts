/**
 * Cities & megacities: capitals, every agglomeration ≥ 1 M, megacities (≥ 10 M) and the Caucasus region.
 * One GL_POINTS draw call; marker area ∝ population. Glyphs: capital = ring + dot, megacity = haloed disc,
 * other = dot. Labels are DOM, decluttered by population.
 */
import { BufferAttribute, BufferGeometry, DataTexture, Group, Points, ShaderMaterial, Uniform, Vector3 } from 'three';
import { latLonToLocal } from '../../astro/astro';
import { RELIEF_GLSL, relief } from '../../globe/relief';
import { getLang } from '../../ui/i18n';
import { type FrameCtx, type Layer, type Pick, toScreen } from '../types';
import type { City } from './data';
import { type HumanLabel, labelHorizon } from './political';

export type CityFilter = 'capitals' | 'mega' | 'large' | 'caucasus';
export const CITY_FILTERS: CityFilter[] = ['capitals', 'mega', 'large', 'caucasus'];
export const CITY_COLORS = { capital: '#ffd27a', mega: '#ff7ab8', city: '#9fe7ff', caucasus: '#7dffb0' };

const VERT = /* glsl */ `
  ${RELIEF_GLSL}
  uniform sampler2D heightMap;
  uniform float uPx;
  uniform float uSel;
  uniform float uSelB;
  uniform float uHover;
  uniform float uZoom;
  attribute float aSize;
  attribute float aGlyph;
  attribute float aVis;
  attribute float aId;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vGlyph;
  varying float vHi;
  varying float vFade;
  void main() {
    vec3 n = normalize(position);
    vec2 huv = eqUv(n);
    float h = max(max(textureLod(heightMap, huv, 0.0).r, textureLod(heightMap, huv, 1.5).r), 0.0) * uReliefScale;
    vec4 wp = modelMatrix * vec4(n * (1.0 + h + 0.0016), 1.0);
    vec3 N = normalize(mat3(modelMatrix) * n);
    vec3 V = normalize(cameraPosition - wp.xyz);
    vFade = smoothstep(0.02, 0.2, dot(N, V));
    float sel = (abs(aId - uSel) < 0.5 || abs(aId - uSelB) < 0.5) ? 1.0 : 0.0;
    float hov = abs(aId - uHover) < 0.5 ? 1.0 : 0.0;
    vHi = max(sel, hov * 0.7);
    vColor = aColor;
    vGlyph = aGlyph;
    float size = aSize * uZoom * (1.0 + 0.5 * vHi) * uPx;
    bool vis = aVis > 0.5 || sel > 0.5;
    gl_PointSize = vis ? size : 1.0;
    gl_Position = vis ? projectionMatrix * viewMatrix * wp : vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  varying vec3 vColor;
  varying float vGlyph;
  varying float vHi;
  varying float vFade;
  void main() {
    if (vFade < 0.01) discard;
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    float aa = 0.08;
    float body;
    if (vGlyph < 0.5) {                      // city: dot
      body = 1.0 - smoothstep(0.5 - aa, 0.5 + aa, r);
    } else if (vGlyph < 1.5) {               // capital: ring + dot
      body = max(1.0 - smoothstep(0.13 - aa, 0.13 + aa, abs(r - 0.62)), 1.0 - smoothstep(0.26 - aa, 0.26 + aa, r));
    } else {                                 // megacity: disc + breathing halo ring
      float halo = 1.0 - smoothstep(0.05, 0.12, abs(r - (0.78 + 0.08 * sin(uTime * 1.6))));
      body = max(1.0 - smoothstep(0.46 - aa, 0.46 + aa, r), halo * 0.75);
    }
    float glow = exp(-r * 3.2) * 0.45 * (0.5 + vHi);
    float key = 1.0 - smoothstep(0.62, 0.95, r); // dark keyline so markers read over bright ground
    vec3 col = vColor * (1.0 + 0.6 * vHi);
    vec3 outCol = mix(vec3(0.02, 0.03, 0.05), col, body);
    float a = max(max(body, key * 0.35 * (1.0 - body)), glow) * vFade;
    if (a < 0.01) discard;
    gl_FragColor = vec4(outCol + col * glow * (1.0 - body), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const _w = new Vector3();
const _n = new Vector3();

export function cityKind(c: City): keyof typeof CITY_COLORS {
  return c.cap === 1 ? 'capital' : c.mega ? 'mega' : c.cauc ? 'caucasus' : 'city';
}

export class CityLayer implements Layer {
  id = 'cities';
  visible = false;
  group = new Group();
  cities: City[] = [];
  filters: Record<CityFilter, boolean> = { capitals: true, mega: true, large: true, caucasus: true };
  private dirs: Vector3[] = [];
  private mat: ShaderMaterial;
  private points: Points | null = null;
  private visAttr: BufferAttribute | null = null;
  selId: number | null = null;
  selB: number | null = null;
  private hoverId: number | null = null;

  constructor(pixelRatio: number) {
    this.group.visible = false;
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        ...relief.uniforms,
        heightMap: new Uniform<DataTexture | null>(null),
        uPx: new Uniform(pixelRatio),
        uSel: new Uniform(-1),
        uSelB: new Uniform(-1),
        uHover: new Uniform(-1),
        uZoom: new Uniform(1),
        uTime: new Uniform(0),
      },
    });
  }

  setHeightMap(tex: DataTexture) {
    this.mat.uniforms.heightMap.value = tex;
  }

  setData(cities: City[]) {
    this.cities = cities;
    const n = cities.length;
    const pos = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const glyph = new Float32Array(n);
    const id = new Float32Array(n);
    const color = new Float32Array(n * 3);
    this.dirs = cities.map((c, i) => {
      const v = latLonToLocal(c.lat, c.lon, 1);
      pos.set([v.x, v.y, v.z], i * 3);
      // Marker area ∝ population: 4 px for small towns … ~19 px for Tokyo
      size[i] = Math.max(4, Math.min(19, 3.2 + 2.6 * Math.sqrt(c.pop / 1e6)));
      const k = cityKind(c);
      glyph[i] = k === 'capital' ? 1 : k === 'mega' ? 2 : 0;
      if (k === 'capital') size[i] = Math.max(size[i], 8);
      id[i] = i;
      const hex = parseInt(CITY_COLORS[k].slice(1), 16);
      color.set([(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((x) => Math.pow(x / 255, 2.2)), i * 3);
      return v;
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aSize', new BufferAttribute(size, 1));
    g.setAttribute('aGlyph', new BufferAttribute(glyph, 1));
    g.setAttribute('aId', new BufferAttribute(id, 1));
    g.setAttribute('aColor', new BufferAttribute(color, 3));
    this.visAttr = new BufferAttribute(new Float32Array(n), 1);
    g.setAttribute('aVis', this.visAttr);
    if (this.points) {
      this.group.remove(this.points);
      this.points.geometry.dispose();
    }
    this.points = new Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 12;
    this.group.add(this.points);
    this.applyFilters();
  }

  passes(c: City) {
    const f = this.filters;
    return (f.capitals && c.cap > 0) || (f.mega && c.mega) || (f.large && c.pop >= 1_000_000) || (f.caucasus && c.cauc);
  }

  setFilter(k: CityFilter, on: boolean) {
    this.filters[k] = on;
    this.applyFilters();
  }

  private applyFilters() {
    if (!this.visAttr) return;
    const a = this.visAttr.array as Float32Array;
    this.cities.forEach((c, i) => (a[i] = this.passes(c) ? 1 : 0));
    this.visAttr.needsUpdate = true;
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  select(id: number | null, b: number | null = null) {
    this.selId = id;
    this.selB = b;
    const ia = id === null ? -1 : this.cities.findIndex((c) => c.id === id);
    const ib = b === null ? -1 : this.cities.findIndex((c) => c.id === b);
    this.mat.uniforms.uSel.value = ia;
    this.mat.uniforms.uSelB.value = ib;
  }

  hover(id: number | null) {
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.mat.uniforms.uHover.value = id === null ? -1 : this.cities.findIndex((c) => c.id === id);
  }

  update(ctx: FrameCtx) {
    if (!this.group.visible) return;
    const camD = ctx.camera.position.length();
    this.mat.uniforms.uZoom.value = Math.max(0.62, Math.min(1.25, 1.35 - (camD - 1.4) * 0.12));
    this.mat.uniforms.uTime.value = ctx.t;
  }

  worldOf(c: City, ctx: FrameCtx, out = new Vector3()) {
    return latLonToLocal(c.lat, c.lon, 1, out)
      .multiplyScalar(1 + Math.max(relief.elevationAt(c.lat, c.lon), 0) * relief.scale + 0.0016)
      .applyMatrix4(ctx.earthMatrix);
  }

  private facing(i: number, ctx: FrameCtx, min = 0.05) {
    _n.copy(this.dirs[i]).transformDirection(ctx.earthMatrix);
    _w.copy(ctx.camera.position).normalize();
    return _n.dot(_w) > min;
  }

  pick(x: number, y: number, ctx: FrameCtx, maxPx: number): { pick: Pick; px: number } | null {
    if (!this.visible) return null;
    let best: { i: number; px: number } | null = null;
    for (let i = 0; i < this.cities.length; i++) {
      const c = this.cities[i];
      if (!this.passes(c) || !this.facing(i, ctx)) continue;
      const s = toScreen(this.worldOf(c, ctx, _w), ctx);
      if (!s) continue;
      const d = Math.hypot(s.x - x, s.y - y) - 3;
      if (d < maxPx && (!best || d < best.px)) best = { i, px: Math.max(0, d) };
    }
    return best ? { pick: this.cityPick(this.cities[best.i]), px: best.px } : null;
  }

  cityPick(c: City): Pick {
    return { kind: 'city', id: `city:${c.id}`, data: c, world: () => this.worldOf(c, this.ctxNow()) };
  }

  /** Set by the app. */
  ctxNow: () => FrameCtx = () => {
    throw new Error('CityLayer.ctxNow not wired');
  };

  getLabels(ctx: FrameCtx): HumanLabel[] {
    if (!this.visible) return [];
    const camD = ctx.camera.position.length();
    if (camD > 8) return [];
    const minPop = camD > 4 ? 12e6 : camD > 2.6 ? 5e6 : camD > 1.8 ? 1.5e6 : camD > 1.35 ? 2e5 : 0;
    const lang = getLang();
    const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const out: HumanLabel[] = [];
    // cities are sorted by population (largest first); selected / hovered go first
    const order: number[] = [];
    this.cities.forEach((c, i) => {
      if (c.id === this.selId || c.id === this.selB || c.id === this.hoverId) order.unshift(i);
      else if (this.passes(c) && (c.pop >= minPop || (c.cap === 1 && camD < 2.2))) order.push(i);
    });
    const horizon = labelHorizon(camD);
    for (const i of order) {
      const c = this.cities[i];
      const hotC = c.id === this.selId || c.id === this.selB || c.id === this.hoverId;
      if (!this.facing(i, ctx, hotC ? 0.05 : horizon)) continue;
      const w = this.worldOf(c, ctx);
      const s = toScreen(w, ctx);
      if (!s) continue;
      const hot = c.id === this.selId || c.id === this.selB || c.id === this.hoverId;
      const text = (lang === 'az' ? c.name.az : null) ?? c.name.en;
      const wpx = text.length * 6.4 + 10;
      const box = { x0: s.x + 6, y0: s.y - 8, x1: s.x + 6 + wpx, y1: s.y + 8 };
      if (!hot && boxes.some((b) => b.x0 < box.x1 && b.x1 > box.x0 && b.y0 < box.y1 && b.y1 > box.y0)) continue;
      boxes.push(box);
      out.push({ key: `city-${c.id}`, cls: `.city-lbl${hot ? '.sel' : ''}${c.mega ? '.mega' : ''}`, world: w, text, color: CITY_COLORS[cityKind(c)] });
      if (out.length > 160) break;
    }
    return out;
  }
}
