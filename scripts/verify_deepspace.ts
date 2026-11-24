/**
 * Audit of the near-space geometry against JPL:
 *  1. Each flyby track (Horizons) → Hermite closest approach vs the JPL CAD distance and time.
 *  2. Sun–Earth L1/L2 from our CR3BP solution vs Horizons "SEMB-L1" (31) / "SEMB-L2" (32).
 *  3. Moon path (astronomy-engine) vs Horizons Moon (301), geocentric ICRF.
 *  4. Hermite mid-interval error: drop every other sample, interpolate, compare with the dropped sample.
 * Usage: npx tsx scripts/verify_deepspace.ts <probe>.flybys.json
 */
import { readFile } from 'node:fs/promises';
import * as A from 'astronomy-engine';
import { AU, closestApproach, hermiteKm, LD_KM, sunEarthLagrange, type Track } from '../src/space/ephem';

const file = process.argv[2];
const fj = JSON.parse(await readFile(file, 'utf8'));
let worstKm = 0;
let worstS = 0;
console.log('des            CAD km      track km    Δkm    ΔCA s   LD');
for (const o of fj.objects) {
  if (!o.track) continue;
  const ca = closestApproach(o.track);
  const cadKm = o.distAu * AU;
  const dKm = ca.km - cadKm;
  const dS = (ca.t - o.ca) / 1000;
  worstKm = Math.max(worstKm, Math.abs(dKm) / cadKm);
  worstS = Math.max(worstS, Math.abs(dS));
  console.log(`${o.des.padEnd(12)} ${cadKm.toFixed(0).padStart(10)} ${ca.km.toFixed(0).padStart(11)} ${dKm.toFixed(1).padStart(7)} ${dS.toFixed(0).padStart(7)} ${(cadKm / LD_KM).toFixed(2).padStart(6)}  σt=${o.caSigma}`);
}
console.log(`worst |Δdist|/dist = ${(worstKm * 100).toFixed(4)} %, worst |ΔCA| = ${worstS.toFixed(0)} s (CAD times are rounded to the minute)`);

// Hermite check on the closest object
const closest = fj.objects.filter((o: any) => o.track).sort((a: any, b: any) => a.distAu - b.distAu)[0];
{
  const tr: Track = closest.track;
  const half: Track = { t: [], pv: [] };
  for (let i = 0; i < tr.t.length; i += 2) {
    half.t.push(tr.t[i]);
    half.pv.push(...tr.pv.slice(i * 6, i * 6 + 6));
  }
  let worst = 0;
  const out = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  for (let i = 1; i < tr.t.length - 1; i += 2) {
    const k = hermiteKm(half, tr.t[i], out);
    if (!k) continue;
    worst = Math.max(worst, Math.hypot(k.x - tr.pv[i * 6], k.y - tr.pv[i * 6 + 1], k.z - tr.pv[i * 6 + 2]));
  }
  console.log(`Hermite at doubled step on ${closest.des} (${(closest.distAu * AU / LD_KM).toFixed(2)} LD): worst ${worst.toFixed(2)} km`);
}

async function horizons(cmd: string, t: Date) {
  const jd = t.getTime() / 86400000 + 2440587.5 + 69.184 / 86400;
  const q = new URLSearchParams({ format: 'json', COMMAND: `'${cmd}'`, OBJ_DATA: 'NO', MAKE_EPHEM: 'YES', EPHEM_TYPE: 'VECTORS', CENTER: "'500@399'", REF_PLANE: 'FRAME', REF_SYSTEM: 'ICRF', VEC_TABLE: '1', VEC_CORR: 'NONE', OUT_UNITS: 'KM-S', CSV_FORMAT: 'YES', TLIST: `'${jd.toFixed(8)}'` });
  const j = await (await fetch(`https://ssd.jpl.nasa.gov/api/horizons.api?${q}`)).json();
  const r: string = j.result;
  const row = r.slice(r.indexOf('$$SOE') + 5, r.indexOf('$$EOE')).trim().split(',');
  return [Number(row[2]), Number(row[3]), Number(row[4])];
}
const times = [new Date(), new Date(Date.now() - 5 * 86400000), new Date(Date.now() + 2 * 86400000)];
for (const t of times) {
  const L = sunEarthLagrange(t);
  const h1 = await horizons('31', t);
  const h2 = await horizons('32', t);
  const m = A.GeoMoon(t);
  const hm = await horizons('301', t);
  const d = (a: readonly number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const mk = [m.x * AU, m.y * AU, m.z * AU];
  console.log(
    `${t.toISOString().slice(0, 16)}  L1 ${L.l1Km.toFixed(0)} km (Horizons ${Math.hypot(...h1).toFixed(0)}, Δ ${d(L.l1IcrfKm, h1).toFixed(0)} km)` +
      `  L2 ${L.l2Km.toFixed(0)} km (Δ ${d(L.l2IcrfKm, h2).toFixed(0)} km)  Moon Δ ${d(mk, hm).toFixed(1)} km`,
  );
}
