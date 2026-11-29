/**
 * Device-aware quality, decided once at boot (changing it reloads the page: grid sizes, texture tiers and the
 * Solar System renderer are built for one tier).
 *
 *  high    desktops / strong laptops: 8K maps, 3′ + 1′ relief, pixel ratio ≤ 2, full bloom, render at the display rate.
 *  medium  ≤ 4 cores, ≤ 4 GB RAM, tablets, GPUs without 8K textures: 4K maps, 6′ relief, pixel ratio ≤ 1.5, a lighter
 *          globe mesh, dynamic resolution when frames run long, 30 fps at rest.
 *  low     phones, ≤ 2 GB RAM, Data Saver: as medium plus 2K sky / Moon maps, 2K live cloud maps and the lightest
 *          globe mesh.
 *
 * Auto picks from the hardware; the user can force a tier (Layers rail → Graphics), stored in localStorage.
 * URL overrides: ?quality=high|medium|low, and the older ?full (= high) / ?lite (= low).
 */
export type QualityTier = 'high' | 'medium' | 'low';
export type QualityChoice = 'auto' | QualityTier;

export interface QualitySettings {
  tier: QualityTier;
  /** Upper bound for the canvas pixel ratio (devicePixelRatio is clamped to it). */
  maxPixelRatio: number;
  /** Dynamic resolution may lower the pixel ratio down to this when frames run long (= maxPixelRatio: off). */
  minPixelRatio: number;
  /** Camera-centred log-polar globe grid. */
  earthGrid: { rings: number; segs: number };
  /** 8K surface maps, 3′ elevation grid and 1′ mountain patches (also needs an 8K-capable GPU). */
  hiRes: boolean;
  /** Width cap for the decoded star map and Moon map in GPU memory. */
  skyMaxWidth: number;
  /** Live cloud maps are requested at most this wide (the gateway scales the 8192 / 4096 px originals; 0 = original). */
  cloudWidth: number;
  /** Frame rate while nothing moves on screen because of the user (0 = display rate). */
  idleFps: number;
  /** Solar System: decoded map width cap, close-up (4K) maps allowed at once, belt sampling stride. */
  solar: { texMax: number; hiMax: number; beltStride: number };
}

const KEY = 'orbital-atlas-quality';

const SETTINGS: Record<QualityTier, Omit<QualitySettings, 'tier'>> = {
  high: {
    maxPixelRatio: 2,
    minPixelRatio: 2,
    earthGrid: { rings: 480, segs: 960 },
    hiRes: true,
    skyMaxWidth: 8192,
    cloudWidth: 0,
    idleFps: 0,
    solar: { texMax: 4096, hiMax: 2, beltStride: 1 },
  },
  medium: {
    maxPixelRatio: 1.5,
    minPixelRatio: 1,
    earthGrid: { rings: 360, segs: 720 },
    hiRes: false,
    skyMaxWidth: 4096,
    cloudWidth: 4096,
    idleFps: 30,
    solar: { texMax: 2048, hiMax: 0, beltStride: 2 },
  },
  low: {
    maxPixelRatio: 1.5,
    minPixelRatio: 1,
    earthGrid: { rings: 240, segs: 480 },
    hiRes: false,
    skyMaxWidth: 2048,
    cloudWidth: 2048,
    idleFps: 30,
    solar: { texMax: 2048, hiMax: 0, beltStride: 2 },
  },
};

function isTier(v: string | null): v is QualityTier {
  return v === 'high' || v === 'medium' || v === 'low';
}

/** What the hardware suggests (the "Auto" choice). */
export function autoTier(): QualityTier {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const coarse = matchMedia('(pointer: coarse)').matches;
  const phone = coarse && Math.min(screen.width, screen.height) < 600;
  const cores = nav.hardwareConcurrency ?? 8;
  const mem = nav.deviceMemory;
  if (phone || nav.connection?.saveData === true || (mem !== undefined && mem <= 2) || cores <= 2) return 'low';
  if (coarse || cores <= 4 || (mem !== undefined && mem <= 4)) return 'medium';
  return 'high';
}

export function storedChoice(): QualityChoice {
  const v = localStorage.getItem(KEY);
  return isTier(v) ? v : 'auto';
}

/** Save the user's choice; the caller reloads (see the module comment). */
export function storeChoice(c: QualityChoice) {
  if (c === 'auto') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, c);
}

function detect(): QualityTier {
  const p = new URLSearchParams(location.search);
  const q = p.get('quality');
  if (isTier(q)) return q;
  if (p.has('full')) return 'high';
  if (p.has('lite')) return 'low';
  const c = storedChoice();
  return c === 'auto' ? autoTier() : c;
}

const tier = detect();
export const quality: QualitySettings = { tier, ...SETTINGS[tier] };
/** Anything below high: no 8K maps / fine relief (the old "lite" profile). */
export const lite = tier !== 'high';

/** Canvas pixel ratio for this tier. */
export function tierPixelRatio(): number {
  return Math.min(window.devicePixelRatio || 1, quality.maxPixelRatio);
}

/** WebGL availability, checked on a throwaway canvas before three.js asks for a context. */
export function webglSupport(): 'webgl2' | 'webgl' | null {
  try {
    const c = document.createElement('canvas');
    const gl2 = c.getContext('webgl2');
    if (gl2) {
      gl2.getExtension('WEBGL_lose_context')?.loseContext(); // give the context back before three.js asks for one
      return 'webgl2';
    }
    if (c.getContext('webgl') || c.getContext('experimental-webgl')) return 'webgl';
  } catch {
    /* fall through: a throwing getContext means no WebGL */
  }
  return null;
}

/** requestIdleCallback where it exists (Safari has none): otherwise a short timeout after the current task. */
export function whenIdle(fn: () => void, timeout = 2000) {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout });
  else setTimeout(fn, 200);
}

/**
 * Frame-rate governor shared by the Earth and Solar System loops: full display rate while the user interacts or
 * the camera is on the move, `idleFps` otherwise (saves GPU time, heat and battery on phones and laptops).
 * Dynamic resolution: when the recent p90 frame interval stays over budget at full rate, the pixel ratio steps
 * down towards minPixelRatio; with headroom again it steps back up.
 */
export class FrameGovernor {
  private last = 0;
  private lastWasActive = false;
  private samples: number[] = [];
  private lastAdjust = 0;
  private goodWindows = 0;
  /** After a step up had to be undone, stay below that ratio for a minute (no up / down every two seconds). */
  private ceiling = Infinity;
  private ceilingUntil = 0;
  private lastUpAt = -Infinity;
  pixelRatio: number;
  constructor(private onPixelRatio: (pr: number) => void) {
    this.pixelRatio = tierPixelRatio();
  }

  /** True when this rAF tick should render. `active` = the scene is moving because of the user / an animation. */
  shouldRender(now: number, active: boolean): boolean {
    const idle = quality.idleFps;
    if (active || idle <= 0 || now - this.last >= 1000 / idle - 2) {
      // Only intervals between two full-rate frames say anything about frame cost (not the idle cap's gaps).
      if (active && this.lastWasActive) this.sample(now - this.last, now);
      this.lastWasActive = active;
      this.last = now;
      return true;
    }
    // A skipped tick: the next active frame's interval would include this idle gap.
    this.lastWasActive = false;
    return false;
  }

  private sample(dt: number, now: number) {
    if (quality.minPixelRatio >= quality.maxPixelRatio || dt > 250) return; // off, or a stall (tab switch, GC)
    this.samples.push(dt);
    if (this.samples.length < 90 || now - this.lastAdjust < 2000) return;
    const s = [...this.samples].sort((a, b) => a - b);
    const p10 = s[Math.floor(s.length * 0.1)];
    const p90 = s[Math.floor(s.length * 0.9)];
    this.samples.length = 0;
    const top = Math.min(tierPixelRatio(), now < this.ceilingUntil ? this.ceiling : Infinity);
    let next = this.pixelRatio;
    // Dropped frames = slow intervals well above the steady ones. A display that simply runs at 30 Hz (iOS Low
    // Power Mode) has p90 close to p10 and is left alone.
    // Dropped frames: slow intervals well above the steady ones, or a steady rate below 25 fps (GPU overload).
    if (p90 > 40 || p90 > Math.max(26, p10 * 1.6)) {
      this.goodWindows = 0;
      next = Math.max(Math.min(quality.minPixelRatio, tierPixelRatio()), this.pixelRatio - 0.25);
      if (now - this.lastUpAt < 15_000) {
        this.ceiling = next;
        this.ceilingUntil = now + 60_000;
      }
    } else if (p90 >= 18) {
      this.goodWindows = 0;
    } else if (++this.goodWindows >= 3) {
      this.goodWindows = 0;
      next = Math.min(top, this.pixelRatio + 0.25);
      if (next > this.pixelRatio) this.lastUpAt = now;
    }
    if (next !== this.pixelRatio) {
      this.pixelRatio = next;
      this.lastAdjust = now;
      this.onPixelRatio(next);
    }
  }
}
