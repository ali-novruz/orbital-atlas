/**
 * Device profile, decided once at boot.
 * "lite" (phones, tablets, ≤4 cores or ≤4 GB RAM, GPUs without 8K textures) skips the 8K surface maps, the 3′
 * elevation grid and the 1′ mountain patches (~30 MB) and caps the pixel ratio; "full" streams everything in.
 * Override with ?lite or ?full.
 */
export type DeviceProfile = 'full' | 'lite';

function detect(): DeviceProfile {
  const p = new URLSearchParams(location.search);
  if (p.has('full')) return 'full';
  if (p.has('lite')) return 'lite';
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const coarse = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
  const fewCores = (nav.hardwareConcurrency ?? 8) <= 4;
  const lowMem = nav.deviceMemory !== undefined && nav.deviceMemory <= 4;
  const saveData = nav.connection?.saveData === true;
  return coarse || fewCores || lowMem || saveData ? 'lite' : 'full';
}

export const deviceProfile: DeviceProfile = detect();
export const lite = deviceProfile === 'lite';

/** WebGL availability, checked on a throwaway canvas before three.js is asked for a context. */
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
