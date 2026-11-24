/**
 * Shared terrain relief state: elevation texture loading, vertical exaggeration, and the "lift" that keeps
 * markers, tracks and clouds above the displaced mountains.
 *
 * Data: NOAA NCEI ETOPO 2022 (60" surface elevation incl. bathymetry), sampled every 3' (scripts/build_terrain.py).
 *  - earth_height_{hi,lo}.bin  signed metres, gzip + row-delta int16 → R16F texture with a CPU-built mip chain
 *  - earth_lift.png            land height max-dilated (~120 km) + blurred, 0..9000 m in 8 bits
 *
 * Units: 1 scene unit = 6371 km. `scale` = scene units per metre of elevation (exaggeration / 6 371 000).
 */
import {
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Material,
  RedFormat,
  RepeatWrapping,
  ClampToEdgeWrapping,
  type Texture,
  Uniform,
  Vector3,
  Vector4,
} from 'three';

export const EARTH_M = 6371000;
export const LIFT_MAX_M = 9000;
export const RELIEF_MIN = 1;
export const RELIEF_MAX = 12;
const STORAGE_KEY = 'orbital-atlas-relief';

/** GLSL shared by every shader that needs to sit on (or above) the terrain. Body-fixed unit direction n. */
export const RELIEF_GLSL = /* glsl */ `
  uniform sampler2D uLiftMap;
  uniform float uReliefScale; // scene units per metre
  uniform float uMarkerK;     // 0..1: how much of a marker's nominal hover height to keep (shrinks near the ground)
  vec2 eqUv(vec3 n) {
    return vec2(atan(-n.z, n.x) * 0.15915494 + 0.5, asin(clamp(n.y, -1.0, 1.0)) * 0.31830989 + 0.5);
  }
  float terrainLift(vec3 n) {
    return textureLod(uLiftMap, eqUv(n), 0.0).r * ${LIFT_MAX_M.toFixed(1)} * uReliefScale;
  }
  /** Radius for a marker nominally drawn at radius 'base' over the unit sphere. */
  float markerR(vec3 n, float base) {
    return 1.0 + (base - 1.0) * uMarkerK + terrainLift(n);
  }
`;

class Relief {
  exaggeration = 4;
  /** 0..1, eased to 0 while standing on the ground in sky-watch mode (the observer frame is spherical). */
  blend = 1;
  uniforms = {
    uLiftMap: new Uniform<Texture | null>(null),
    uReliefScale: new Uniform(4 / EARTH_M),
    uMarkerK: new Uniform(1),
  };
  private lift: Uint8Array | null = null;
  private liftW = 0;
  private liftH = 0;
  onChange: (() => void) | null = null;

  constructor() {
    try {
      const p = new URLSearchParams(location.search).get('relief');
      const saved = p ?? localStorage.getItem(STORAGE_KEY);
      const v = saved == null ? NaN : Number(saved);
      if (isFinite(v)) this.exaggeration = Math.min(RELIEF_MAX, Math.max(RELIEF_MIN, v));
    } catch {
      // storage unavailable (private mode): keep the default
    }
    this.apply();
  }

  get scale() {
    return this.uniforms.uReliefScale.value;
  }

  setExaggeration(v: number) {
    this.exaggeration = Math.min(RELIEF_MAX, Math.max(RELIEF_MIN, v));
    try {
      localStorage.setItem(STORAGE_KEY, String(this.exaggeration));
    } catch {
      // storage unavailable: setting just won't persist
    }
    this.apply();
  }

  setBlend(b: number) {
    if (Math.abs(b - this.blend) < 1e-4) return;
    this.blend = b;
    this.apply();
  }

  private apply() {
    this.uniforms.uReliefScale.value = (this.exaggeration * this.blend) / EARTH_M;
    this.onChange?.();
  }

  private ground: Int16Array | null = null;
  private groundW = 0;
  private groundH = 0;

  /** CPU copy of the elevation, max-pooled (cells never lower than any summit inside them); row 0 = south. */
  setGround(grid: Int16Array, w: number, h: number) {
    this.ground = grid;
    this.groundW = w;
    this.groundH = h;
  }

  /** Max-merge a full-resolution patch (atlas rows from y, row 0 = south) into the CPU ground grid. */
  raiseGround(atlas: Int16Array, aw: number, x0: number, y0: number, w: number, h: number, g: Vector4) {
    if (!this.ground) throw new Error('relief ground grid not loaded');
    const G = this.ground;
    const GW = this.groundW;
    const GH = this.groundH;
    for (let j = 0; j < h; j++) {
      const lat = g.y + ((j + 0.5) / h) * (g.w - g.y);
      const gy = Math.min(GH - 1, Math.floor(((lat + 90) / 180) * GH));
      for (let i = 0; i < w; i++) {
        const lon = g.x + ((i + 0.5) / w) * (g.z - g.x);
        const gx = Math.min(GW - 1, Math.floor(((lon + 180) / 360) * GW));
        const v = atlas[(y0 + j) * aw + x0 + i];
        if (v > G[gy * GW + gx]) G[gy * GW + gx] = v;
      }
    }
  }

  /** Exaggerated terrain height (scene units, ≥ 0) under a body-fixed direction; conservative (max-pooled). */
  groundAtLocal(v: Vector3) {
    if (!this.ground) throw new Error('relief ground grid not loaded');
    const r = v.length();
    const lat = Math.asin(v.y / r);
    const lon = Math.atan2(-v.z, v.x);
    const W = this.groundW;
    const H = this.groundH;
    const x = ((lon / (2 * Math.PI) + 0.5) * W - 0.5 + W) % W;
    const y = Math.max(0, Math.min(H - 1, (lat / Math.PI + 0.5) * H - 0.5));
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = (x0 + 1) % W;
    const y1 = Math.min(H - 1, y0 + 1);
    const G = this.ground;
    // Max of the four neighbours: never interpolate the camera into a peak.
    const m = Math.max(G[y0 * W + x0], G[y0 * W + x1], G[y1 * W + x0], G[y1 * W + x1], 0);
    return m * this.scale;
  }

  /** Marker hover heights shrink as the camera gets low, so pins sit on the ground instead of above the camera. */
  setCameraAltitude(alt: number) {
    this.uniforms.uMarkerK.value = Math.min(1, Math.max(0.05, alt / 0.09));
  }

  setLift(tex: Texture) {
    tex.wrapS = RepeatWrapping;
    tex.wrapT = ClampToEdgeWrapping;
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.generateMipmaps = false;
    this.uniforms.uLiftMap.value = tex;
    const img = tex.image as HTMLImageElement;
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    const rgba = g.getImageData(0, 0, img.width, img.height).data;
    this.lift = new Uint8Array(img.width * img.height);
    for (let i = 0; i < this.lift.length; i++) this.lift[i] = rgba[i * 4];
    this.liftW = img.width;
    this.liftH = img.height;
  }

  /** Lifted terrain height (scene units, exaggerated) at a body-fixed lat/lon; bilinear like the GPU. */
  liftAt(latDeg: number, lonDeg: number) {
    if (!this.lift) throw new Error('relief lift map not loaded');
    const W = this.liftW;
    const H = this.liftH;
    const x = ((((lonDeg + 180) / 360) % 1) + 1) % 1 * W - 0.5;
    const y = ((90 - latDeg) / 180) * H - 0.5; // image row 0 = north
    const x0 = Math.floor(x);
    const y0 = Math.max(0, Math.min(H - 1, Math.floor(y)));
    const y1 = Math.min(H - 1, y0 + 1);
    const fx = x - x0;
    const fy = Math.max(0, Math.min(1, y - y0));
    const xa = ((x0 % W) + W) % W;
    const xb = (xa + 1) % W;
    const L = this.lift;
    const v = (L[y0 * W + xa] * (1 - fx) + L[y0 * W + xb] * fx) * (1 - fy) + (L[y1 * W + xa] * (1 - fx) + L[y1 * W + xb] * fx) * fy;
    return (v / 255) * LIFT_MAX_M * this.scale;
  }

  liftAtLocal(v: Vector3) {
    const r = v.length();
    return this.liftAt((Math.asin(v.y / r) * 180) / Math.PI, (Math.atan2(-v.z, v.x) * 180) / Math.PI);
  }

  /** CPU twin of GLSL markerR(): radius for a marker nominally at 'base'. */
  markerR(latDeg: number, lonDeg: number, base: number) {
    return 1 + (base - 1) * this.uniforms.uMarkerK.value + this.liftAt(latDeg, lonDeg);
  }

  markerRLocal(v: Vector3, base: number) {
    return 1 + (base - 1) * this.uniforms.uMarkerK.value + this.liftAtLocal(v);
  }

  /**
   * Patch a built-in material (lines) whose body-fixed vertices sit at some radius above the unit sphere:
   * they follow the terrain lift and the camera-dependent hover height like the instanced markers.
   */
  liftMaterial<M extends Material>(mat: M): M {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = RELIEF_GLSL + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        { vec3 rn = normalize(position); transformed = rn * markerR(rn, length(position)); }`,
      );
    };
    mat.customProgramCacheKey = () => 'relief-lift';
    return mat;
  }
}

export const relief = new Relief();

export interface HeightPatches {
  tex: DataTexture;
  /** Inner rect per patch in atlas UV (x0, y0, x1, y1). */
  rects: Vector4[];
  /** Geographic cell-edge bounds per patch in degrees (lon0, lat0, lon1, lat1). */
  geos: Vector4[];
}

/**
 * Full-resolution (1 arc-min ≈ 1.8 km) ETOPO 2022 atlas for the Himalaya-Tibet, Caucasus, Alps and Andes.
 * Also raises the CPU ground grid to these summits (camera clamp / near plane).
 */
export async function loadHeightPatches(url: string): Promise<HeightPatches> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`Could not load ${url} (${r.status})`);
  const buf = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== 'ETPP') throw new Error(`${url}: not an ETPP patch atlas`);
  const W = dv.getUint16(4, true);
  const H = dv.getUint16(6, true);
  const n = dv.getUint32(8, true);
  const rects: Vector4[] = [];
  const geos: Vector4[] = [];
  const cells: { x: number; y: number; w: number; h: number; g: Vector4 }[] = [];
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 24;
    const x = dv.getUint16(o, true);
    const y = dv.getUint16(o + 2, true);
    const w = dv.getUint16(o + 4, true);
    const h = dv.getUint16(o + 6, true);
    const g = new Vector4(dv.getFloat32(o + 8, true), dv.getFloat32(o + 12, true), dv.getFloat32(o + 16, true), dv.getFloat32(o + 20, true));
    rects.push(new Vector4(x / W, y / H, (x + w) / W, (y + h) / H));
    geos.push(g);
    cells.push({ x, y, w, h, g });
  }
  const delta = new Int16Array(buf, 12 + n * 24, W * H);
  const m = new Int16Array(W * H);
  for (let y = 0; y < H; y++) {
    let acc = 0;
    const o = y * W;
    for (let x = 0; x < W; x++) {
      acc += delta[o + x];
      m[o + x] = acc;
    }
  }
  for (const c of cells) relief.raiseGround(m, W, c.x, c.y, c.w, c.h, c.g);
  const lut = halfLut();
  const half = new Uint16Array(W * H);
  for (let i = 0; i < half.length; i++) half[i] = lut[m[i] + 32768];
  const tex = new DataTexture(half, W, H, RedFormat, HalfFloatType);
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.unpackAlignment = 2;
  tex.flipY = false;
  tex.needsUpdate = true;
  return { tex, rects, geos };
}

/** Elevation texture: signed metres in R16F with an explicit (CPU) mip chain. Row 0 = south (v = 0). */
export async function loadHeightTexture(url: string): Promise<DataTexture> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`Could not load ${url} (${r.status})`);
  const buf = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const head = new DataView(buf, 0, 12);
  const magic = String.fromCharCode(head.getUint8(0), head.getUint8(1), head.getUint8(2), head.getUint8(3));
  if (magic !== 'ETP1') throw new Error(`${url}: not an ETP1 height file`);
  const w = head.getUint16(4, true);
  const h = head.getUint16(6, true);
  const delta = new Int16Array(buf, 12, w * h);
  // Undo row-delta coding.
  const m = new Int16Array(w * h);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    const o = y * w;
    for (let x = 0; x < w; x++) {
      acc += delta[o + x];
      m[o + x] = acc;
    }
  }
  // Max-pooled CPU grid (4×4 cells) for camera / near-plane decisions.
  const gw = Math.floor(w / 4);
  const gh = Math.floor(h / 4);
  const grid = new Int16Array(gw * gh);
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) {
      let mx = -32768;
      for (let j = 0; j < 4; j++) {
        const o = (y * 4 + j) * w + x * 4;
        for (let i = 0; i < 4; i++) if (m[o + i] > mx) mx = m[o + i];
      }
      grid[y * gw + x] = mx;
    }
  relief.setGround(grid, gw, gh);
  const lut = halfLut();
  const toHalf = (src: Int16Array) => {
    const out = new Uint16Array(src.length);
    for (let i = 0; i < src.length; i++) out[i] = lut[src[i] + 32768];
    return out;
  };
  const mipmaps: { data: Uint16Array; width: number; height: number }[] = [{ data: toHalf(m), width: w, height: h }];
  let cur = m;
  let cw = w;
  let ch = h;
  while (cw > 1 || ch > 1) {
    const nw = Math.max(1, cw >> 1);
    const nh = Math.max(1, ch >> 1);
    const nxt = new Int16Array(nw * nh);
    for (let y = 0; y < nh; y++) {
      const y0 = Math.min(ch - 1, y * 2);
      const y1 = Math.min(ch - 1, y * 2 + 1);
      for (let x = 0; x < nw; x++) {
        const x0 = Math.min(cw - 1, x * 2);
        const x1 = Math.min(cw - 1, x * 2 + 1);
        nxt[y * nw + x] = (cur[y0 * cw + x0] + cur[y0 * cw + x1] + cur[y1 * cw + x0] + cur[y1 * cw + x1]) >> 2;
      }
    }
    mipmaps.push({ data: toHalf(nxt), width: nw, height: nh });
    cur = nxt;
    cw = nw;
    ch = nh;
  }
  const tex = new DataTexture(mipmaps[0].data, w, h, RedFormat, HalfFloatType);
  tex.mipmaps = mipmaps as unknown as DataTexture['mipmaps'];
  tex.generateMipmaps = false;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.unpackAlignment = 2;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

let _lut: Uint16Array | null = null;
function halfLut() {
  if (_lut) return _lut;
  _lut = new Uint16Array(65536);
  for (let i = 0; i < 65536; i++) _lut[i] = DataUtils.toHalfFloat(i - 32768);
  return _lut;
}
