/**
 * Solar System maps: fetched only while the mode is open, decoded off the main thread, uploaded, and the decoded
 * bitmap closed straight away. Each body starts with its flat colour; the base map is requested once the body is
 * a few pixels across, the 4K close-up map only when it fills a good part of the screen (and is dropped again
 * when it doesn't), so the overview never holds 25 maps it can't show. Sources & licences: NOTICE.md.
 */
import { ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, Texture, type WebGLRenderer } from 'three';
import { quality } from '../core/device';
import { URANUS_RINGS } from './look';
import type { BodyId } from './types';

export interface TexEntry {
  base: string;
  hi?: string;
  /** No spacecraft imagery exists: the map is an artist's concept (said in the dossier). */
  concept?: boolean;
  credit: string;
}

const P = '/assets/solar/';
const SSS = 'Solar System Scope (CC BY 4.0)';

/** Sources & processing: reports/solar-textures.md (built by .work/solar-tex/build.cjs). */
export const TEX: Record<BodyId, TexEntry> = {
  sun: { base: `${P}sun.jpg`, credit: SSS },
  mercury: { base: `${P}mercury.jpg`, credit: SSS },
  venus: { base: `${P}venus.jpg`, hi: `${P}venus_hi.jpg`, credit: `${SSS}, cloud tops` },
  earth: { base: `${P}earth.jpg`, hi: `${P}earth_hi.jpg`, credit: 'NASA Blue Marble Next Generation; clouds: Solar System Scope (CC BY 4.0)' },
  mars: { base: `${P}mars.jpg`, hi: `${P}mars_hi.jpg`, credit: SSS },
  jupiter: { base: `${P}jupiter.jpg`, hi: `${P}jupiter_hi.jpg`, credit: SSS },
  saturn: { base: `${P}saturn.jpg`, hi: `${P}saturn_hi.jpg`, credit: SSS },
  uranus: { base: `${P}uranus.jpg`, credit: SSS },
  neptune: { base: `${P}neptune.jpg`, credit: SSS },
  pluto: { base: `${P}pluto.jpg`, credit: 'NASA / JHUAPL / SwRI, New Horizons global mosaic via USGS Astrogeology (greyscale; colour tint approximate)' },
  ceres: { base: `${P}ceres.jpg`, credit: 'NASA / JPL-Caltech / UCLA / MPS / DLR / IDA, Dawn FC global mosaic via USGS Astrogeology' },
  eris: { base: `${P}eris.jpg`, concept: true, credit: SSS },
  haumea: { base: `${P}haumea.jpg`, concept: true, credit: SSS },
  makemake: { base: `${P}makemake.jpg`, concept: true, credit: SSS },
  moon: { base: `${P}moon.jpg`, hi: `${P}moon_hi.jpg`, credit: 'NASA SVS CGI Moon Kit (LRO LROC)' },
  io: { base: `${P}io.jpg`, credit: 'NASA / JPL / USGS Astrogeology, Galileo SSI + Voyager colour mosaic' },
  europa: { base: `${P}europa.jpg`, credit: 'NASA / JPL / USGS Astrogeology, Voyager + Galileo SSI mosaic' },
  ganymede: { base: `${P}ganymede.jpg`, credit: 'NASA / JPL / USGS Astrogeology, Voyager + Galileo SSI mosaic' },
  callisto: { base: `${P}callisto.jpg`, credit: 'NASA / JPL / USGS Astrogeology, Voyager + Galileo SSI mosaic' },
  titan: { base: `${P}titan.jpg`, credit: 'NASA / JPL / SSI, Cassini ISS near-IR surface mosaic via USGS Astrogeology (greyscale; haze tint approximate)' },
  enceladus: { base: `${P}enceladus.jpg`, credit: 'NASA / JPL / SSI, Cassini ISS global mosaic via USGS Astrogeology' },
  phobos: { base: `${P}phobos.jpg`, credit: 'NASA / USGS Astrogeology, Viking Orbiter mosaic (DLR control)' },
  deimos: { base: `${P}deimos.jpg`, credit: 'NASA / USGS Astrogeology, Viking Orbiter mosaic' },
  triton: { base: `${P}triton.jpg`, credit: 'NASA / JPL / USGS Astrogeology, Voyager 2 colour mosaic (unimaged areas filled)' },
  charon: { base: `${P}charon.jpg`, credit: 'NASA / JHUAPL / SwRI, New Horizons global mosaic via USGS Astrogeology (greyscale; tint approximate; unimaged areas filled)' },
};

export const EARTH_CLOUDS = `${P}earth_clouds.jpg`;
export const SATURN_RING = `${P}saturn_ring.png`;
/** Medium / low tiers decode the star map to 2048 px anyway: fetch the 2K file. */
export const SKY_MAP = quality.solar.texMax <= 2048 ? '/assets/sky_2k.jpg' : '/assets/sky_4k.jpg';

/** Live texture bookkeeping, read by the QA suite through window.__solar. */
export const texStats = { requested: 0, loaded: 0, failed: 0, disposed: 0 };

export class TexLoader {
  private abort = new AbortController();
  private live = new Set<Texture>();
  constructor(
    private renderer: WebGLRenderer,
    private maxWidth: number,
  ) {}

  async load(url: string, opts: { srgb?: boolean; clamp?: boolean } = {}): Promise<Texture> {
    texStats.requested++;
    try {
      const r = await fetch(url, { signal: this.abort.signal });
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
      const blob = await r.blob();
      // Lite devices cap the width: an oversized map is decoded once to read its size, closed, then decoded again
      // straight to the capped size (only the 4096-px star map exceeds the lite cap).
      const probe = await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      let bmp = probe;
      if (probe.width > this.maxWidth) {
        const h = Math.round((probe.height * this.maxWidth) / probe.width);
        probe.close();
        bmp = await createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none', resizeWidth: this.maxWidth, resizeHeight: h, resizeQuality: 'high' });
      }
      if (this.abort.signal.aborted) {
        bmp.close();
        throw new DOMException('aborted', 'AbortError');
      }
      const t = new Texture(bmp as unknown as HTMLImageElement);
      t.flipY = false;
      if (opts.srgb !== false) t.colorSpace = SRGBColorSpace;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
      t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      if (opts.clamp) t.wrapS = t.wrapT = ClampToEdgeWrapping;
      t.needsUpdate = true;
      this.renderer.initTexture(t);
      bmp.close(); // the GPU copy is all we need
      this.live.add(t);
      texStats.loaded++;
      return t;
    } catch (e) {
      if ((e as Error).name !== 'AbortError') texStats.failed++;
      throw e;
    }
  }

  release(t: Texture | null | undefined) {
    if (!t || !this.live.has(t)) return;
    this.live.delete(t);
    t.dispose();
    texStats.disposed++;
  }

  get liveCount() {
    return this.live.size;
  }

  dispose() {
    this.abort.abort();
    for (const t of this.live) {
      t.dispose();
      texStats.disposed++;
    }
    this.live.clear();
  }
}

/** Uranus' ring strip drawn from the measured radii, widths and optical depths (look.ts). 2048 × 1 RGBA. */
export function uranusRingTexture(innerKm: number, outerKm: number): DataTexture {
  const W = 2048;
  const data = new Uint8Array(W * 4);
  const kmPx = (outerKm - innerKm) / W;
  for (const [, r, w, tau] of URANUS_RINGS) {
    const a = Math.min(0.92, 1 - Math.exp(-tau * 1.6));
    const c0 = (r - w / 2 - innerKm) / kmPx;
    const c1 = (r + w / 2 - innerKm) / kmPx;
    for (let x = Math.floor(c0); x <= Math.max(Math.floor(c0), Math.ceil(c1) - 1); x++) {
      if (x < 0 || x >= W) continue;
      const cover = Math.min(1, Math.max(Math.min(x + 1, c1) - Math.max(x, c0), 0.55)); // ≥ ~½ texel so it stays visible
      const i = x * 4;
      const al = Math.min(255, data[i + 3] + a * cover * 255);
      // dark, slightly grey-blue ring material (geometric albedo ≈ 0.03–0.05)
      data[i] = 120;
      data[i + 1] = 124;
      data[i + 2] = 130;
      data[i + 3] = al;
    }
  }
  const t = new DataTexture(data, W, 1, RGBAFormat);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearFilter;
  t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}
