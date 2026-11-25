/**
 * Political map: Natural Earth 1:50m countries.
 *  - Fill: 8-bit country-index raster (4096×2048) through a 256×1 palette (Natural Earth MAPCOLOR7, so neighbours
 *    never share a colour), draped on the ETOPO relief. The same raster answers clicks in O(1).
 *  - Borders: coverage-simplified rings as tangent-plane ribbons (one draw call). The selected country's outline
 *    glows and breathes; compare partners get their own accent. With the map off, only highlighted outlines draw.
 */
import {
  ClampToEdgeWrapping,
  DataTexture,
  DoubleSide,
  FrontSide,
  Group,
  Mesh,
  NearestFilter,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  SphereGeometry,
  Uniform,
  UnsignedByteType,
  Vector2,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { latLonToLocal } from '../../astro/astro';
import { CUT_GLSL, cutUniforms } from '../../globe/interior';
import { RELIEF_GLSL, relief } from '../../globe/relief';
import { getLang } from '../../ui/i18n';
import { type FrameCtx, toScreen } from '../types';
import { buildRibbons, RIBBON_VERT_GLSL } from '../physio/ribbons';
import type { Country, CountriesDoc } from './data';

const FILL_VERT = /* glsl */ `
  ${RELIEF_GLSL}
  uniform sampler2D heightMap;
  uniform float uClearance;
  varying vec3 vBody;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vec3 n = normalize(position);
    vec2 huv = eqUv(n);
    float h = max(max(textureLod(heightMap, huv, 1.0).r, 0.0), max(textureLod(heightMap, huv, 3.0).r, 0.0) * 0.92) * uReliefScale;
    vBody = n;
    vec4 wp = modelMatrix * vec4(n * (1.0 + h + uClearance), 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FILL_FRAG = /* glsl */ `
  ${RELIEF_GLSL}
  ${CUT_GLSL}
  uniform sampler2D uIndexMap;
  uniform sampler2D uPalette;
  uniform vec2 uTexel;
  uniform float uOpacity;
  uniform float uSelA;
  uniform float uSelB;
  uniform float uHover;
  uniform float uTime;
  uniform vec3 uSunDir;
  varying vec3 vBody;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  float readId(vec2 ruv) {
    return floor(texture2D(uIndexMap, vec2(ruv.x, clamp(ruv.y, 0.5 * uTexel.y, 1.0 - 0.5 * uTexel.y))).r * 255.0 + 0.5);
  }

  void main() {
    if (inCut(vBody)) discard;
    vec2 uv = eqUv(normalize(vBody));
    vec2 ruv = vec2(uv.x, 1.0 - uv.y);
    float id = readId(ruv);
    if (id < 0.5) discard;
    vec3 base = texture2D(uPalette, vec2((id + 0.5) / 256.0, 0.5)).rgb;

    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float limb = smoothstep(0.01, 0.16, max(dot(N, V), 0.0));
    if (limb < 0.005) discard;
    float day = smoothstep(-0.22, 0.25, dot(N, normalize(uSunDir)));

    float isA = abs(id - uSelA) < 0.5 ? 1.0 : 0.0;
    float isB = abs(id - uSelB) < 0.5 ? 1.0 : 0.0;
    float isH = abs(id - uHover) < 0.5 ? 1.0 : 0.0;
    float anySel = (uSelA > 0.5 || uSelB > 0.5) ? 1.0 : 0.0;
    float sel = max(isA, isB);
    float pulse = 0.5 + 0.5 * sin(uTime * 2.2);

    vec3 accent = isA > 0.5 ? vec3(0.42, 0.95, 1.0) : vec3(1.0, 0.72, 0.32);
    vec3 col = base * mix(0.48, 1.0, day);
    col = mix(col, accent * mix(0.75, 1.15, day), sel * (0.42 + 0.12 * pulse));
    col += vec3(0.10, 0.12, 0.14) * isH * (1.0 - sel);

    float alpha = uOpacity * limb * mix(0.5, 1.12, day);
    alpha *= mix(1.0, 0.55, anySel * (1.0 - sel));   // others recede gently while something is selected
    alpha = mix(alpha, min(0.9, alpha + 0.22), sel);
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const LINE_VERT = /* glsl */ `
  ${RELIEF_GLSL}
  ${RIBBON_VERT_GLSL}
  uniform float uSelA;
  uniform float uSelB;
  uniform float uHover;
  uniform float uAll;
  varying float vCross;
  varying float vKind; // 0 plain, 1 hover, 2 sel A, 3 sel B
  varying float vU;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    float isA = abs(aId - uSelA) < 0.5 ? 1.0 : 0.0;
    float isB = abs(aId - uSelB) < 0.5 ? 1.0 : 0.0;
    float isH = abs(aId - uHover) < 0.5 ? 1.0 : 0.0;
    vKind = isA > 0.5 ? 2.0 : isB > 0.5 ? 3.0 : isH > 0.5 ? 1.0 : 0.0;
    vCross = aCross;
    if (uAll < 0.5 && vKind < 1.5) {
      // Map off: only highlighted outlines draw — skip the relief fetches for everything else.
      vU = 0.0;
      vWorldPos = vec3(0.0);
      vWorldNormal = vec3(0.0, 1.0, 0.0);
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    vU = aDist;
    float w = vKind > 1.5 ? 3.4 : vKind > 0.5 ? 1.8 : 1.0;
    vec4 wp = ribbonWorld(w, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normalize(position));
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const LINE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform float uOpacity;
  varying float vCross;
  varying float vKind;
  varying float vU;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    float limb = smoothstep(0.02, 0.22, max(dot(N, V), 0.0));
    if (limb < 0.004) discard;
    float c = abs(vCross);
    float day = smoothstep(-0.2, 0.25, dot(N, normalize(uSunDir)));
    vec3 col;
    float a;
    if (vKind > 1.5) {
      vec3 accent = vKind > 2.5 ? vec3(1.0, 0.72, 0.32) : vec3(0.42, 0.95, 1.0);
      float core = exp(-c * c * 10.0);
      float halo = exp(-c * c * 1.6);
      // A bright spark runs round the outline; the whole line breathes.
      float run = pow(0.5 + 0.5 * sin(vU * 60.0 - uTime * 3.0), 6.0);
      float breathe = 0.82 + 0.18 * sin(uTime * 2.2);
      col = accent * (1.3 * core + 0.55 * halo) * breathe + vec3(1.0) * core * run * 0.8;
      a = (core + halo * 0.55) * limb;
    } else {
      float core = exp(-c * c * 6.0);
      col = mix(vec3(0.78, 0.84, 0.92), vec3(0.95, 0.97, 1.0), vKind) * mix(0.75, 1.0, day);
      a = core * limb * (vKind > 0.5 ? 0.95 : 0.62) * uOpacity;
    }
    if (a < 0.01) discard;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.98));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Minimum cos(angle from the sub-camera point) for a label: keeps names off the crowded horizon band. */
export function labelHorizon(camD: number) {
  return Math.min(0.93, Math.max(0.15, 1 / camD + 0.07));
}

/** 'CIDX' + u16 width + u16 height, then (value byte, LEB128 run length) pairs, row-major (scripts/build_human.py). */
function decodeRle(buf: ArrayBuffer) {
  const b = new Uint8Array(buf);
  if (b[0] !== 0x43 || b[1] !== 0x49 || b[2] !== 0x44 || b[3] !== 0x58) throw new Error('countries_index.rle: bad header');
  const w = b[4] | (b[5] << 8);
  const h = b[6] | (b[7] << 8);
  const idx = new Uint8Array(w * h);
  let o = 0;
  let i = 8;
  while (i < b.length) {
    const v = b[i++];
    let n = 0;
    let shift = 0;
    let c: number;
    do {
      c = b[i++];
      n |= (c & 0x7f) << shift;
      shift += 7;
    } while (c & 0x80);
    if (v) idx.fill(v, o, o + n);
    o += n;
  }
  if (o !== idx.length) throw new Error(`countries_index.rle: decoded ${o} of ${idx.length} cells`);
  return { idx, w, h };
}

export interface HumanLabel {
  key: string;
  cls: string;
  world: Vector3;
  text: string;
  color?: string;
}

const _w = new Vector3();
const _n = new Vector3();

export class PoliticalLayer {
  id = 'political';
  /** Map (fill + all borders) on. Outlines of selected countries draw even when off. */
  visible = false;
  group = new Group();
  status: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  error: string | null = null;
  opacity = 0.46;
  countries: Country[] = [];
  private grid: Uint8Array | null = null;
  private gridW = 0;
  private gridH = 0;
  private fillMat: ShaderMaterial;
  private lineMat: ShaderMaterial;
  private fill: Mesh;
  private lines: Mesh | null = null;
  private paletteTex: DataTexture;
  private labelDirs: Vector3[] = [];
  selA = 0;
  selB = 0;
  hoverId = 0;

  constructor() {
    this.group.visible = false;
    this.paletteTex = new DataTexture(new Uint8Array(256 * 4), 256, 1, RGBAFormat, UnsignedByteType);
    this.paletteTex.magFilter = this.paletteTex.minFilter = NearestFilter;
    this.paletteTex.colorSpace = SRGBColorSpace; // hex map colours are sRGB; sample them as linear
    const empty = new DataTexture(new Uint8Array(1), 1, 1, RedFormat, UnsignedByteType);
    empty.needsUpdate = true;
    this.fillMat = new ShaderMaterial({
      vertexShader: FILL_VERT,
      fragmentShader: FILL_FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
      side: FrontSide,
      uniforms: {
        ...relief.uniforms,
        ...cutUniforms,
        heightMap: new Uniform<DataTexture | null>(null),
        uIndexMap: new Uniform<DataTexture>(empty),
        uPalette: new Uniform(this.paletteTex),
        uTexel: new Uniform(new Vector2(1 / 4096, 1 / 2048)),
        uClearance: new Uniform(0.0014),
        uOpacity: new Uniform(this.opacity),
        uSelA: new Uniform(0),
        uSelB: new Uniform(0),
        uHover: new Uniform(0),
        uTime: new Uniform(0),
        uSunDir: new Uniform(new Vector3(1, 0, 0)),
      },
    });
    this.fill = new Mesh(new SphereGeometry(1, 256, 128), this.fillMat);
    this.fill.renderOrder = 3;
    this.fill.frustumCulled = false;
    this.fill.visible = false;
    this.lineMat = new ShaderMaterial({
      vertexShader: LINE_VERT,
      fragmentShader: LINE_FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: {
        ...relief.uniforms,
        heightMap: new Uniform<DataTexture | null>(null),
        uWidth: new Uniform(0.0012),
        uClearance: new Uniform(0.0009),
        uSelA: new Uniform(-1),
        uSelB: new Uniform(-1),
        uHover: new Uniform(-1),
        uAll: new Uniform(0),
        uTime: new Uniform(0),
        uOpacity: new Uniform(1),
        uSunDir: new Uniform(new Vector3(1, 0, 0)),
      },
    });
    this.group.add(this.fill);
  }

  setHeightMap(tex: DataTexture) {
    this.fillMat.uniforms.heightMap.value = tex;
    this.lineMat.uniforms.heightMap.value = tex;
  }

  /** Geometry + palette from the countries doc, then the index raster. */
  async load(doc: CountriesDoc) {
    // Start the raster download first so it overlaps the (synchronous) border-ribbon build.
    const rasterP = fetch('/assets/countries_index.rle').then((r) => {
      if (!r.ok) throw new Error(`${r.status} loading countries_index.rle`);
      return r.arrayBuffer();
    });
    this.countries = doc.countries;
    const buf = this.paletteTex.image.data as Uint8Array;
    for (const c of doc.countries) {
      const hex = parseInt(doc.meta.palette[(c.mapcolor - 1) % doc.meta.palette.length].slice(1), 16);
      buf.set([(hex >> 16) & 255, (hex >> 8) & 255, hex & 255, 255], c.i * 4);
    }
    this.paletteTex.needsUpdate = true;
    const lines = doc.countries.flatMap((c) => c.rings.map((pts) => ({ pts, id: c.i, closed: true })));
    const { geometry } = buildRibbons(lines, 1.0);
    if (this.lines) {
      // A retry after a failed raster load: drop the previous border mesh instead of stacking a second one.
      this.group.remove(this.lines);
      this.lines.geometry.dispose();
    }
    this.lines = new Mesh(geometry, this.lineMat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 8;
    this.group.add(this.lines);
    this.labelDirs = doc.countries.map((c) => latLonToLocal(c.label[1], c.label[0], 1));

    const { idx, w, h } = decodeRle(await rasterP);
    this.grid = idx;
    this.gridW = w;
    this.gridH = h;
    const tex = new DataTexture(idx, w, h, RedFormat, UnsignedByteType);
    tex.unpackAlignment = 1;
    tex.magFilter = tex.minFilter = NearestFilter;
    tex.wrapS = RepeatWrapping;
    tex.wrapT = ClampToEdgeWrapping;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    (this.fillMat.uniforms.uIndexMap.value as DataTexture).dispose(); // placeholder (or an earlier raster)
    this.fillMat.uniforms.uIndexMap.value = tex;
    (this.fillMat.uniforms.uTexel.value as Vector2).set(1 / w, 1 / h);
    this.status = 'ready';
    this.applyVisibility();
  }

  /** Country index (1..N) under a lat/lon, 0 for sea. */
  indexAt(lat: number, lon: number): number {
    if (!this.grid) return 0;
    const x = Math.max(0, Math.min(this.gridW - 1, Math.floor(((((lon + 180) % 360) + 360) % 360) / 360 * this.gridW)));
    const y = Math.max(0, Math.min(this.gridH - 1, Math.floor(((90 - lat) / 180) * this.gridH)));
    return this.grid[y * this.gridW + x];
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.applyVisibility();
  }

  setOpacity(v: number) {
    this.opacity = Math.max(0.1, Math.min(0.9, v));
    this.fillMat.uniforms.uOpacity.value = this.opacity;
  }

  setSelection(a: number, b: number) {
    this.selA = a;
    this.selB = b;
    this.fillMat.uniforms.uSelA.value = a;
    this.fillMat.uniforms.uSelB.value = b;
    this.lineMat.uniforms.uSelA.value = a || -1;
    this.lineMat.uniforms.uSelB.value = b || -1;
    this.applyVisibility();
  }

  setHover(i: number) {
    if (i === this.hoverId) return;
    this.hoverId = i;
    this.fillMat.uniforms.uHover.value = this.visible ? i : 0;
    this.lineMat.uniforms.uHover.value = this.visible && i ? i : -1;
  }

  /** Group shows when the map is on or an outline is highlighted. Sky / interior modes hide `group` directly. */
  applyVisibility() {
    const ready = this.status === 'ready';
    this.fill.visible = this.visible && ready;
    this.lineMat.uniforms.uAll.value = this.visible ? 1 : 0;
    this.group.visible = ready && (this.visible || this.selA > 0 || this.selB > 0);
  }

  update(ctx: FrameCtx) {
    if (!this.group.visible) return;
    const alt = Math.max(0.01, ctx.camera.position.length() - 1);
    for (const m of [this.fillMat, this.lineMat]) {
      m.uniforms.uTime.value = ctx.t;
      (m.uniforms.uSunDir.value as Vector3).copy(ctx.sunDir);
    }
    this.fillMat.uniforms.uClearance.value = Math.min(0.0028, 0.001 + alt * 0.00055);
    this.lineMat.uniforms.uWidth.value = Math.min(Math.max(alt * 0.00075, 0.00022), 0.003);
    this.lineMat.uniforms.uClearance.value = 0.0012 + Math.min(alt * 0.0006, 0.002);
  }

  worldOfLabel(i: number, ctx: FrameCtx, out = new Vector3()) {
    const c = this.countries[i];
    const v = this.labelDirs[i];
    return out.copy(v).multiplyScalar(relief.markerR(c.label[1], c.label[0], 1.004)).applyMatrix4(ctx.earthMatrix);
  }

  /** Decluttered country names: big countries first (Natural Earth label rank), more as the camera descends. */
  getLabels(ctx: FrameCtx): HumanLabel[] {
    if (!this.visible || this.status !== 'ready') return [];
    const camD = ctx.camera.position.length();
    if (camD > 9) return [];
    const maxRank = camD > 4 ? 2 : camD > 2.8 ? 3 : camD > 2 ? 4 : camD > 1.55 ? 5 : 7;
    const lang = getLang();
    const order = this.countries
      .map((c, i) => ({ c, i, prio: c.i === this.selA || c.i === this.selB ? -1 : c.labelrank }))
      .filter((o) => o.prio <= maxRank)
      .sort((a, b) => a.prio - b.prio);
    const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const out: HumanLabel[] = [];
    _w.copy(ctx.camera.position).normalize();
    const horizon = labelHorizon(camD);
    for (const { c, i, prio } of order) {
      _n.copy(this.labelDirs[i]).transformDirection(ctx.earthMatrix);
      if (_n.dot(_w) < (prio < 0 ? 0.05 : horizon)) continue;
      const w = this.worldOfLabel(i, ctx);
      const s = toScreen(w, ctx);
      if (!s) continue;
      const text = (lang === 'az' ? c.name.az : null) ?? c.name.en;
      const big = c.labelrank <= 2;
      const wpx = text.length * (big ? 7.6 : 6.4) + 8;
      const box = { x0: s.x - wpx / 2, y0: s.y - 9, x1: s.x + wpx / 2, y1: s.y + 9 };
      if (prio >= 0 && boxes.some((b) => b.x0 < box.x1 && b.x1 > box.x0 && b.y0 < box.y1 && b.y1 > box.y0)) continue;
      boxes.push(box);
      out.push({ key: `ctry-${c.a3}`, cls: `.ctry-lbl${big ? '.big' : ''}${prio < 0 ? '.sel' : ''}`, world: w, text });
      if (out.length > 70) break;
    }
    return out;
  }
}
