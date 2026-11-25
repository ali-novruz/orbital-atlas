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
import type { GlobalResult, HeightRequest, HeightResponse, PatchCell, PatchResult } from './height.worker';
import HeightWorker from './height.worker?worker';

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
  private elevHalf: Uint16Array | null = null;
  private elevW = 0;
  private elevH = 0;
  private patchHalf: Uint16Array | null = null;
  private patchW = 0;
  private patchCells: PatchCell[] = [];
  onElevationChange: (() => void) | null = null;

  /** CPU copy of the elevation, max-pooled (cells never lower than any summit inside them); row 0 = south. */
  setGround(grid: Int16Array, w: number, h: number) {
    this.ground = grid;
    this.groundW = w;
    this.groundH = h;
  }

  /** Store a reference to the global ETOPO 2022 R16F height buffer (zero extra RAM) for exact elevation sampling. */
  setGlobalElevation(half: Uint16Array, w: number, h: number) {
    this.elevHalf = half;
    this.elevW = w;
    this.elevH = h;
    this.onElevationChange?.();
  }

  /** Store a reference to the 1-arc-min mountain patch atlas (Caucasus, Himalaya, Alps, Andes) for exact profiles. */
  setPatchElevation(half: Uint16Array, W: number, _H: number, cells: PatchCell[]) {
    this.patchHalf = half;
    this.patchW = W;
    this.patchCells = cells;
    this.onElevationChange?.();
  }

  /** True once at least the global elevation grid is decoded. */
  get hasElevation() {
    return this.elevHalf !== null;
  }

  /**
   * Exact signed elevation / bathymetry in metres at (latDeg, lonDeg) from ETOPO 2022.
   * Uses the 1-arc-min mountain patches (1 m precision, e.g. Caspian -28 m → Caucasus +5600 m → Black Sea)
   * whenever the point falls inside a patch, and bilinearly falls back to the global 3'/6' grid elsewhere.
   */
  elevationAt(latDeg: number, lonDeg: number): number {
    const lon = ((((lonDeg + 180) % 360) + 360) % 360) - 180;
    const lat = Math.max(-90, Math.min(90, latDeg));

    // 1. Check 1-arc-min patches first (Himalaya-Tibet, Caucasus, Alps, Andes).
    if (this.patchHalf && this.patchCells.length) {
      const H = this.patchHalf;
      const W = this.patchW;
      for (let i = 0; i < this.patchCells.length; i++) {
        const c = this.patchCells[i];
        const [lon0, lat0, lon1, lat1] = c.g;
        if (lon >= lon0 && lon <= lon1 && lat >= lat0 && lat <= lat1) {
          const u = ((lon - lon0) / (lon1 - lon0)) * c.w - 0.5;
          const v = ((lat - lat0) / (lat1 - lat0)) * c.h - 0.5;
          const x0 = Math.max(0, Math.min(c.w - 1, Math.floor(u)));
          const y0 = Math.max(0, Math.min(c.h - 1, Math.floor(v)));
          const x1 = Math.min(c.w - 1, x0 + 1);
          const y1 = Math.min(c.h - 1, y0 + 1);
          const fx = Math.max(0, Math.min(1, u - x0));
          const fy = Math.max(0, Math.min(1, v - y0));
          const r0 = (c.y + y0) * W + c.x;
          const r1 = (c.y + y1) * W + c.x;
          const h00 = DataUtils.fromHalfFloat(H[r0 + x0]);
          const h10 = DataUtils.fromHalfFloat(H[r0 + x1]);
          const h01 = DataUtils.fromHalfFloat(H[r1 + x0]);
          const h11 = DataUtils.fromHalfFloat(H[r1 + x1]);
          return (h00 * (1 - fx) + h10 * fx) * (1 - fy) + (h01 * (1 - fx) + h11 * fx) * fy;
        }
      }
    }

    // 2. Global 3' / 6' ETOPO 2022 grid (row 0 = south).
    if (!this.elevHalf) return 0;
    const W = this.elevW;
    const H = this.elevH;
    const x = ((((lon + 180) / 360) % 1 + 1) % 1) * W - 0.5;
    const y = ((lat + 90) / 180) * H - 0.5;
    const x0 = Math.floor(x);
    const y0 = Math.max(0, Math.min(H - 1, Math.floor(y)));
    const y1 = Math.min(H - 1, y0 + 1);
    const fx = x - x0;
    const fy = Math.max(0, Math.min(1, y - y0));
    const xa = ((x0 % W) + W) % W;
    const xb = (xa + 1) % W;
    const E = this.elevHalf;
    const h00 = DataUtils.fromHalfFloat(E[y0 * W + xa]);
    const h10 = DataUtils.fromHalfFloat(E[y0 * W + xb]);
    const h01 = DataUtils.fromHalfFloat(E[y1 * W + xa]);
    const h11 = DataUtils.fromHalfFloat(E[y1 * W + xb]);
    return (h00 * (1 - fx) + h10 * fx) * (1 - fy) + (h01 * (1 - fx) + h11 * fx) * fy;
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
  /** Raises the CPU ground grid to the patch summits; call after the global grid it applies to is in place. */
  raiseGround(): void;
}

let heightWorker: Worker | null = null;
let heightReq = 0;
const heightPending = new Map<number, { resolve: (r: GlobalResult | PatchResult) => void; reject: (e: Error) => void }>();
function decodeHeight(kind: HeightRequest['kind'], url: string): Promise<GlobalResult | PatchResult> {
  if (!heightWorker) {
    heightWorker = new HeightWorker();
    heightWorker.onmessage = (e: MessageEvent<HeightResponse>) => {
      const p = heightPending.get(e.data.id);
      if (!p) throw new Error(`height worker: unknown request ${e.data.id}`);
      heightPending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.result);
      else p.reject(new Error(e.data.error));
    };
    // A crashed worker fails every request in flight and is replaced on the next call.
    const fail = (why: string) => {
      const err = new Error(`height worker failed: ${why}`);
      heightWorker?.terminate();
      heightWorker = null;
      for (const p of heightPending.values()) p.reject(err);
      heightPending.clear();
    };
    heightWorker.onerror = (e) => fail(e.message);
    heightWorker.onmessageerror = () => fail('undecodable message');
  }
  const id = ++heightReq;
  return new Promise((resolve, reject) => {
    heightPending.set(id, { resolve, reject });
    heightWorker!.postMessage({ id, kind, url } satisfies HeightRequest);
  });
}

/**
 * Full-resolution (1 arc-min ≈ 1.8 km) ETOPO 2022 atlas for the Himalaya-Tibet, Caucasus, Alps and Andes.
 * Decoded in a worker.
 */
export async function loadHeightPatches(url: string): Promise<HeightPatches> {
  const r = (await decodeHeight('patches', url)) as PatchResult;
  const { W, H } = r;
  const rects = r.cells.map((c) => new Vector4(c.x / W, c.y / H, (c.x + c.w) / W, (c.y + c.h) / H));
  const geos = r.cells.map((c) => new Vector4(...c.g));
  let heights: Int16Array | null = r.heights;
  const tex = new DataTexture(r.half, W, H, RedFormat, HalfFloatType);
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.unpackAlignment = 2;
  tex.flipY = false;
  tex.needsUpdate = true;
  return {
    tex,
    rects,
    geos,
    raiseGround() {
      if (!heights) throw new Error('patch heights already applied');
      for (let i = 0; i < r.cells.length; i++) {
        const c = r.cells[i];
        relief.raiseGround(heights, W, c.x, c.y, c.w, c.h, geos[i]);
      }
      relief.setPatchElevation(r.half, W, H, r.cells);
      heights = null; // 24 MB: only needed once
    },
  };
}

/** Placeholder until the 1' patches stream in: no patch covers any point (pGeo has zero area). */
export function emptyHeightPatches(): HeightPatches {
  const tex = new DataTexture(new Uint16Array(1), 1, 1, RedFormat, HalfFloatType);
  tex.needsUpdate = true;
  const zero = () => [0, 1, 2, 3].map(() => new Vector4(0, 0, 0, 0));
  return { tex, rects: zero(), geos: zero(), raiseGround() {} };
}

export interface HeightMap {
  tex: DataTexture;
  /** Installs this grid's max-pooled CPU copy as the camera / near-plane ground. */
  applyGround(): void;
}

/** Elevation texture: signed metres in R16F with an explicit mip chain (decoded in a worker). Row 0 = south (v = 0). */
export async function loadHeightTexture(url: string): Promise<HeightMap> {
  const r = (await decodeHeight('global', url)) as GlobalResult;
  const tex = new DataTexture(r.mips[0].data, r.w, r.h, RedFormat, HalfFloatType);
  tex.mipmaps = r.mips as unknown as DataTexture['mipmaps'];
  tex.generateMipmaps = false;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = RepeatWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.unpackAlignment = 2;
  tex.flipY = false;
  tex.needsUpdate = true;
  return {
    tex,
    applyGround: () => {
      relief.setGround(r.grid, r.gw, r.gh);
      relief.setGlobalElevation(r.mips[0].data, r.w, r.h);
    },
  };
}
