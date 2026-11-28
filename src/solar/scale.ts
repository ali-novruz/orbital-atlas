/**
 * The two viewing scales and the smooth blend between them. Scene unit = one Earth radius (6371 km) in both.
 *
 *  real (s = 1): every size and distance true to scale (1 AU ≈ 23 481 units, Neptune ≈ 705 000).
 *  visual (s = 0): radii 2·√(R/R⊕) (Sun 20.9, Jupiter 6.7, Earth 2, Phobos 0.08); heliocentric distance 100·AU^0.571
 *    (Mercury 58 … Neptune 698); a moon's distance from its planet 1 + 1.25·ln(a/R) planet radii, so the order of
 *    the moons, and Enceladus outside Saturn's rings, are kept.
 *
 * Every quantity is blended geometrically, v(s) = v_vis·(v_real / v_vis)^s, so ratios that are > 1 at both ends
 * (moon outside its planet, planet outside the Sun) stay > 1 throughout the transition. Directions never change:
 * the orbital planes and today's positions are the real ones at every scale.
 */
export const UNIT_KM = 6371;
const AU_KM = 149_597_870.7;

const lerpLog = (a: number, b: number, s: number) => a * Math.pow(b / a, s);

export function radiusAt(radiusKm: number, s: number): number {
  const real = radiusKm / UNIT_KM;
  return lerpLog(2 * Math.sqrt(real), real, s);
}

/** Heliocentric distance (km) → scene units. */
export function helioDistAt(km: number, s: number): number {
  if (km <= 0) return 0;
  const vis = 100 * Math.pow(km / AU_KM, 0.571);
  return lerpLog(vis, km / UNIT_KM, s);
}

/** Distance of a moon from its planet (km) → scene units. */
export function moonDistAt(km: number, parentRadiusKm: number, s: number): number {
  const x = Math.max(km / parentRadiusKm, 1.0001);
  const vis = radiusAt(parentRadiusKm, 0) * (1 + 1.25 * Math.log(x));
  return lerpLog(vis, km / UNIT_KM, s);
}

/** Smooth 0…1 ease used by the scale blend and camera flights. */
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
