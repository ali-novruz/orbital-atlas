/**
 * Off-main-thread decoding of the ETOPO 2022 elevation files (gzip + row-delta int16):
 *  - ETP1 global grid → R16F mip chain + a 4×4 max-pooled CPU grid
 *  - ETPP 1' patch atlas → R16F atlas + int16 heights for raising the CPU grid
 * Everything comes back as transferable buffers so the main thread only wraps them in textures.
 */
import { toHalfFloat } from 'three/src/extras/DataUtils.js';

export type HeightRequest = { id: number; kind: 'global' | 'patches'; url: string };
export interface GlobalResult {
  kind: 'global';
  w: number;
  h: number;
  mips: { data: Uint16Array; width: number; height: number }[];
  grid: Int16Array;
  gw: number;
  gh: number;
}
export interface PatchCell {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Geographic cell-edge bounds in degrees (lon0, lat0, lon1, lat1). */
  g: [number, number, number, number];
}
export interface PatchResult {
  kind: 'patches';
  W: number;
  H: number;
  half: Uint16Array;
  heights: Int16Array;
  cells: PatchCell[];
}
export type HeightResponse = { id: number; ok: true; result: GlobalResult | PatchResult } | { id: number; ok: false; error: string };

let lut: Uint16Array | null = null;
function toHalf(src: Int16Array) {
  if (!lut) {
    lut = new Uint16Array(65536);
    for (let i = 0; i < 65536; i++) lut[i] = toHalfFloat(i - 32768);
  }
  const out = new Uint16Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = lut[src[i] + 32768];
  return out;
}

async function fetchGunzip(url: string) {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`Could not load ${url} (${r.status})`);
  return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

function undoDelta(delta: Int16Array, w: number, h: number) {
  const m = new Int16Array(w * h);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    const o = y * w;
    for (let x = 0; x < w; x++) {
      acc += delta[o + x];
      m[o + x] = acc;
    }
  }
  return m;
}

async function decodeGlobal(url: string): Promise<GlobalResult> {
  const buf = await fetchGunzip(url);
  const head = new DataView(buf, 0, 12);
  const magic = String.fromCharCode(head.getUint8(0), head.getUint8(1), head.getUint8(2), head.getUint8(3));
  if (magic !== 'ETP1') throw new Error(`${url}: not an ETP1 height file`);
  const w = head.getUint16(4, true);
  const h = head.getUint16(6, true);
  const m = undoDelta(new Int16Array(buf, 12, w * h), w, h);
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
  const mips = [{ data: toHalf(m), width: w, height: h }];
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
    mips.push({ data: toHalf(nxt), width: nw, height: nh });
    cur = nxt;
    cw = nw;
    ch = nh;
  }
  return { kind: 'global', w, h, mips, grid, gw, gh };
}

async function decodePatches(url: string): Promise<PatchResult> {
  const buf = await fetchGunzip(url);
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  if (magic !== 'ETPP') throw new Error(`${url}: not an ETPP patch atlas`);
  const W = dv.getUint16(4, true);
  const H = dv.getUint16(6, true);
  const n = dv.getUint32(8, true);
  const cells: PatchCell[] = [];
  for (let i = 0; i < n; i++) {
    const o = 12 + i * 24;
    cells.push({
      x: dv.getUint16(o, true),
      y: dv.getUint16(o + 2, true),
      w: dv.getUint16(o + 4, true),
      h: dv.getUint16(o + 6, true),
      g: [dv.getFloat32(o + 8, true), dv.getFloat32(o + 12, true), dv.getFloat32(o + 16, true), dv.getFloat32(o + 20, true)],
    });
  }
  const heights = undoDelta(new Int16Array(buf, 12 + n * 24, W * H), W, H);
  return { kind: 'patches', W, H, half: toHalf(heights), heights, cells };
}

self.onmessage = async (e: MessageEvent<HeightRequest>) => {
  const { id, kind, url } = e.data;
  try {
    const result = kind === 'global' ? await decodeGlobal(url) : await decodePatches(url);
    const transfer =
      result.kind === 'global' ? [...result.mips.map((m) => m.data.buffer), result.grid.buffer] : [result.half.buffer, result.heights.buffer];
    (self as unknown as Worker).postMessage({ id, ok: true, result } satisfies HeightResponse, transfer as Transferable[]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies HeightResponse);
  }
};
