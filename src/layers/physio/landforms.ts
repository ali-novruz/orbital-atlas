/**
 * Landforms & marine geography markers: continents, oceans, seas, straits, canals, deserts, plains, plateaus,
 * mountain ranges, summits and ocean trenches. One GL_POINTS draw call with a per-category SDF glyph; markers sit on
 * the displaced ETOPO relief (sea features on the sea surface). Labels are DOM, decluttered in screen space.
 */
import { BufferAttribute, BufferGeometry, DataTexture, Group, Points, ShaderMaterial, Uniform, Vector3 } from 'three';
import { latLonToLocal } from '../../astro/astro';
import { RELIEF_GLSL, relief } from '../../globe/relief';
import { getLang } from '../../ui/i18n';
import { type FrameCtx, type Layer, type Pick, toScreen } from '../types';
import { LAND_CATS, type LandCat, type Landform, type PhysioData } from './data';

export const CAT_STYLE: Record<LandCat, { color: string; glyph: number; marine: boolean }> = {
  continent: { color: '#e9eef5', glyph: 0, marine: false },
  ocean: { color: '#5aa6ff', glyph: 0, marine: true },
  sea: { color: '#6cc4ff', glyph: 1, marine: true },
  strait: { color: '#5fe1d6', glyph: 2, marine: true },
  canal: { color: '#6ff0a8', glyph: 3, marine: false },
  desert: { color: '#f2c46d', glyph: 4, marine: false },
  plain: { color: '#a6d96a', glyph: 5, marine: false },
  plateau: { color: '#d8a074', glyph: 6, marine: false },
  range: { color: '#e0b48f', glyph: 7, marine: false },
  peak: { color: '#f6f3ec', glyph: 8, marine: false },
  trench: { color: '#4d86ff', glyph: 9, marine: true },
};

const VERT = /* glsl */ `
  ${RELIEF_GLSL}
  uniform sampler2D heightMap;
  uniform float uCatVis[${LAND_CATS.length}];
  uniform float uPx;
  uniform float uSel;
  uniform float uHover;
  attribute float aCat;
  attribute float aRank;
  attribute float aId;
  attribute float aMarine;
  attribute vec3 aColor;
  attribute float aGlyph;
  varying vec3 vColor;
  varying float vGlyph;
  varying float vHi;
  varying float vFade;
  void main() {
    int ci = clamp(int(aCat + 0.5), 0, ${LAND_CATS.length - 1});
    float vis = uCatVis[ci];
    vec3 n = normalize(position);
    vec2 huv = eqUv(n);
    float h = aMarine > 0.5 ? 0.0 : max(max(textureLod(heightMap, huv, 0.0).r, textureLod(heightMap, huv, 1.5).r), 0.0) * uReliefScale;
    vec4 wp = modelMatrix * vec4(n * (1.0 + h + 0.0012), 1.0);
    vec3 N = normalize(mat3(modelMatrix) * n);
    vec3 V = normalize(cameraPosition - wp.xyz);
    vFade = smoothstep(0.02, 0.22, dot(N, V));
    float sel = abs(aId - uSel) < 0.5 ? 1.0 : 0.0;
    float hov = abs(aId - uHover) < 0.5 ? 1.0 : 0.0;
    vHi = max(sel, hov * 0.7);
    vColor = aColor;
    vGlyph = aGlyph;
    float size = (aRank < 1.5 ? 15.0 : 11.0) * (1.0 + 0.45 * vHi) * uPx;
    gl_PointSize = vis > 0.5 ? size : 1.0; // hidden ones are moved outside the clip volume below
    gl_Position = vis > 0.5 ? projectionMatrix * viewMatrix * wp : vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

const FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vGlyph;
  varying float vHi;
  varying float vFade;
  float sdTri(vec2 p, float r) {
    const float k = 1.7320508;
    p.x = abs(p.x) - r;
    p.y = p.y + r / k;
    if (p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0;
    p.x -= clamp(p.x, -2.0 * r, 0.0);
    return -length(p) * sign(p.y);
  }
  float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
  float sdHex(vec2 p, float r) {
    const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
    p = abs(p);
    p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
    p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
    return length(p) * sign(p.y);
  }
  void main() {
    if (vFade < 0.01) discard;
    vec2 p = (gl_PointCoord - 0.5) * vec2(2.0, -2.0); // -1..1, y up
    float g = vGlyph;
    float d;      // signed distance of the glyph body (negative inside)
    float ring = 0.0; // 1 = draw as outline only
    if (g < 0.5) { d = abs(length(p) - 0.62) - 0.12; }                      // continent / ocean: ring
    else if (g < 1.5) { d = abs(length(p) - 0.5) - 0.13; }                  // sea: thin ring
    else if (g < 2.5) { d = (abs(p.x) + abs(p.y)) * 0.7071 - 0.5; }         // strait: diamond
    else if (g < 3.5) { d = min((abs(p.x) + abs(p.y)) * 0.7071 - 0.5, sdBox(p, vec2(0.9, 0.08))); } // canal
    else if (g < 4.5) { d = min(abs(length(p) - 0.62) - 0.14, length(p) - 0.2); }                     // desert: sun disc
    else if (g < 5.5) { d = sdBox(p, vec2(0.62, 0.42)); }                    // plain
    else if (g < 6.5) { d = sdHex(p, 0.6); }                                 // plateau
    else if (g < 7.5) { d = min(sdTri(p - vec2(-0.32, -0.08), 0.5), sdTri(p - vec2(0.3, 0.02), 0.62)); } // range
    else if (g < 8.5) { d = sdTri(p - vec2(0.0, 0.08), 0.78); }              // peak
    else { d = sdTri(vec2(p.x, -p.y) - vec2(0.0, 0.08), 0.78); }             // trench: inverted
    float aa = 0.09;
    float body = 1.0 - smoothstep(-aa, aa, d);
    float edge = 1.0 - smoothstep(-aa, aa, d - 0.16);
    float glow = exp(-max(d, 0.0) * 5.0) * 0.35 * (0.6 + vHi);
    vec3 col = vColor * (0.92 + 0.5 * vHi);
    // Dark keyline under the glyph so it reads over bright snow, deserts and clouds.
    vec3 outCol = mix(vec3(0.02, 0.03, 0.05), col, body);
    float a = max(edge * 0.85, glow) * vFade;
    if (a < 0.01) discard;
    gl_FragColor = vec4(outCol * (body > 0.5 ? 1.15 : 1.0) + col * glow * (1.0 - edge), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface PhysioLabel {
  key: string;
  cls: string;
  world: Vector3;
  text: string;
  color?: string;
}

const _w = new Vector3();
const _n = new Vector3();

export class LandformLayer implements Layer {
  id = 'landforms';
  visible = false;
  group = new Group();
  features: Landform[] = [];
  catVisible: Record<LandCat, boolean> = Object.fromEntries(LAND_CATS.map((c) => [c, true])) as Record<LandCat, boolean>;
  private dirs: Vector3[] = [];
  private mat: ShaderMaterial;
  private points: Points | null = null;
  private selId: string | null = null;
  private hoverId: string | null = null;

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
        uCatVis: new Uniform(LAND_CATS.map(() => 1)),
        uPx: new Uniform(pixelRatio),
        uSel: new Uniform(-1),
        uHover: new Uniform(-1),
      },
    });
  }

  setHeightMap(tex: DataTexture) {
    this.mat.uniforms.heightMap.value = tex;
  }

  setData(d: PhysioData) {
    this.features = d.features;
    const n = d.features.length;
    const pos = new Float32Array(n * 3);
    const cat = new Float32Array(n);
    const rank = new Float32Array(n);
    const id = new Float32Array(n);
    const marine = new Float32Array(n);
    const color = new Float32Array(n * 3);
    const glyph = new Float32Array(n);
    this.dirs = [];
    d.features.forEach((f, i) => {
      const v = latLonToLocal(f.lat, f.lon, 1);
      this.dirs.push(v);
      pos.set([v.x, v.y, v.z], i * 3);
      const st = CAT_STYLE[f.cat];
      cat[i] = LAND_CATS.indexOf(f.cat);
      rank[i] = f.rank;
      id[i] = i;
      marine[i] = st.marine ? 1 : 0;
      glyph[i] = st.glyph;
      const hex = parseInt(st.color.slice(1), 16);
      // Linear-ish colour for the HDR pipeline (sRGB → linear approximation)
      color.set([((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255].map((c) => Math.pow(c, 2.2)), i * 3);
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aCat', new BufferAttribute(cat, 1));
    g.setAttribute('aRank', new BufferAttribute(rank, 1));
    g.setAttribute('aId', new BufferAttribute(id, 1));
    g.setAttribute('aMarine', new BufferAttribute(marine, 1));
    g.setAttribute('aColor', new BufferAttribute(color, 3));
    g.setAttribute('aGlyph', new BufferAttribute(glyph, 1));
    if (this.points) {
      this.group.remove(this.points);
      this.points.geometry.dispose();
    }
    this.points = new Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 11;
    this.group.add(this.points);
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.group.visible = v;
  }

  setCatVisible(c: LandCat, v: boolean) {
    this.catVisible[c] = v;
    this.mat.uniforms.uCatVis.value = LAND_CATS.map((k) => (this.catVisible[k] ? 1 : 0));
  }

  select(id: string | null) {
    this.selId = id;
    this.mat.uniforms.uSel.value = id ? this.features.findIndex((f) => f.id === id) : -1;
  }

  hover(id: string | null) {
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.mat.uniforms.uHover.value = id ? this.features.findIndex((f) => f.id === id) : -1;
  }

  update(_ctx: FrameCtx) {}

  /** World position of feature i on the displaced surface (CPU twin of the vertex shader, near enough for labels). */
  worldOfIndex(i: number, ctx: FrameCtx, out = new Vector3()) {
    const f = this.features[i];
    const v = this.dirs[i];
    const h = CAT_STYLE[f.cat].marine ? 0 : Math.max(relief.elevationAt(f.lat, f.lon), 0) * relief.scale;
    return out.copy(v).multiplyScalar(1 + h + 0.0012).applyMatrix4(ctx.earthMatrix);
  }

  pick(x: number, y: number, ctx: FrameCtx, maxPx: number): { pick: Pick; px: number } | null {
    if (!this.visible) return null;
    let best: { i: number; px: number } | null = null;
    for (let i = 0; i < this.features.length; i++) {
      const f = this.features[i];
      if (!this.catVisible[f.cat]) continue;
      if (!this.facing(i, ctx)) continue;
      const s = toScreen(this.worldOfIndex(i, ctx, _w), ctx);
      if (!s) continue;
      const d = Math.hypot(s.x - x, s.y - y) - (f.rank === 1 ? 6 : 4);
      if (d < maxPx && (!best || d < best.px)) best = { i, px: Math.max(d, 0) };
    }
    return best ? { pick: this.featurePick(this.features[best.i]), px: best.px } : null;
  }

  private facing(i: number, ctx: FrameCtx) {
    _n.copy(this.dirs[i]).transformDirection(ctx.earthMatrix);
    _w.copy(ctx.camera.position).normalize();
    return _n.dot(_w) > 0.05;
  }

  featurePick(f: Landform): Pick {
    const i = this.features.indexOf(f);
    return { kind: 'physio', id: `landform:${f.id}`, data: { kind: 'landform', item: f }, world: () => this.worldOfIndex(i, this.ctxNow()) };
  }

  /** Set by the app: the current frame context. */
  ctxNow: () => FrameCtx = () => {
    throw new Error('LandformLayer.ctxNow not wired');
  };

  /**
   * Decluttered DOM labels: continents and oceans first, then headline (rank 1) items, then the rest when close.
   * Greedy screen-space rejection keeps them from piling up.
   */
  getLabels(ctx: FrameCtx): PhysioLabel[] {
    if (!this.visible) return [];
    const camD = ctx.camera.position.length();
    if (camD > 14) return [];
    const lang = getLang();
    const order: { i: number; prio: number }[] = [];
    for (let i = 0; i < this.features.length; i++) {
      const f = this.features[i];
      if (!this.catVisible[f.cat]) continue;
      const big = f.cat === 'continent' || f.cat === 'ocean';
      const isSel = f.id === this.selId || f.id === this.hoverId;
      if (!isSel) {
        if (!big && f.rank === 2 && camD > 2.1) continue;
        if (!big && camD > 3.6) continue;
        if (big && camD < 1.35) continue;
      }
      order.push({ i, prio: isSel ? 0 : big ? 1 : f.rank === 1 ? 2 : 3 });
    }
    order.sort((a, b) => a.prio - b.prio);
    const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const out: PhysioLabel[] = [];
    for (const { i, prio } of order) {
      if (!this.facing(i, ctx)) continue;
      const f = this.features[i];
      const w = this.worldOfIndex(i, ctx);
      const s = toScreen(w, ctx);
      if (!s) continue;
      const text = f.name[lang];
      const big = prio === 1;
      const wpx = text.length * (big ? 8.6 : 6.6) + 10;
      const hpx = big ? 20 : 16;
      const box = { x0: s.x - wpx / 2, y0: s.y - hpx - 12, x1: s.x + wpx / 2, y1: s.y - 8 };
      if (prio > 0 && boxes.some((b) => b.x0 < box.x1 && b.x1 > box.x0 && b.y0 < box.y1 && b.y1 > box.y0)) continue;
      boxes.push(box);
      out.push({
        key: `pf-${f.id}`,
        cls: big ? `.physio-lbl.big.${f.cat}` : '.physio-lbl',
        world: w,
        text,
        color: big ? undefined : CAT_STYLE[f.cat].color,
      });
      if (out.length > 60) break;
    }
    return out;
  }
}
