/**
 * Build public/assets/solar/belts.bin from real NASA/JPL Small-Body Database (SBDB) orbital elements:
 *  - Main Asteroid Belt (sb-class=MBA, a ∈ [2.05, 3.35] AU, e < 0.45): 4,000 real asteroids
 *  - Jupiter Trojans    (sb-class=TJN, a ∈ [5.0, 5.45] AU, e < 0.30): 1,500 real L4/L5 Trojans
 *  - Kuiper Belt / TNOs (sb-class=TNO, a ∈ [29.5, 65.0] AU, e < 0.55): 2,000 real KBOs/Plutinos/SDOs
 *
 * Every body's mean anomaly is propagated from its SBDB epoch to the common reference epoch (JD 2461372.5 =
 * 2026-11-28 00:00 TDB) using its real mean motion n, so the GPU vertex shader only needs a single dt uniform.
 *
 * Usage: node scripts/build_solar_belts.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SBDB = 'https://ssd-api.jpl.nasa.gov/sbdb_query.api';
const UA = 'OrbitalAtlas/1.0 (solar belts dataset builder)';
const EPOCH_JD = 2461372.5; // 2026-11-28 00:00 TDB
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

async function fetchBelt(label, sbClass, cdata, limit) {
  const url = `${SBDB}?fields=pdes,e,a,i,om,w,ma,n,epoch,H&sb-class=${sbClass}&sb-cdata=${encodeURIComponent(JSON.stringify(cdata))}&limit=${limit}`;
  console.log(`Fetching ${label} (${sbClass})...`);
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`${label}: HTTP ${r.status}`);
  const j = await r.json();
  const rows = [];
  for (const d of j.data ?? []) {
    const e = Number(d[1]);
    const a = Number(d[2]);
    const i = Number(d[3]);
    const om = Number(d[4]);
    const w = Number(d[5]);
    const ma = Number(d[6]);
    const n = Number(d[7]);
    const epoch = Number(d[8]);
    const H = d[9] != null && d[9] !== '' ? Number(d[9]) : 14;
    if (![e, a, i, om, w, ma, n, epoch].every(Number.isFinite)) continue;
    if (a <= 0 || e < 0 || e >= 0.65 || n <= 0) continue;
    const mDeg = (((ma + n * (EPOCH_JD - epoch)) % 360) + 360) % 360;
    rows.push({
      pdes: String(d[0]),
      a,
      e,
      i: i * DEG,
      om: om * DEG,
      w: w * DEG,
      M0: mDeg * DEG,
      n: n * DEG,
      H: Number.isFinite(H) ? H : 14,
    });
  }
  console.log(`  ${label}: ${j.count} matching in SBDB, parsed ${rows.length} valid rows`);
  return rows;
}

/** Deterministic evenly-spaced subsample (preserves true distribution without bias). */
function pickUniform(rows, target) {
  if (rows.length <= target) return rows;
  const out = [];
  const step = rows.length / target;
  for (let k = 0; k < target; k++) out.push(rows[Math.floor(k * step)]);
  return out;
}

const [mbaRaw, tjnRaw, kboRaw] = await Promise.all([
  fetchBelt('Main Asteroid Belt', 'MBA', { AND: ['a|GE|2.05', 'a|LE|3.35', 'e|LT|0.42', 'H|LT|13.8'] }, 12000),
  fetchBelt('Jupiter Trojans', 'TJN', { AND: ['a|GE|5.0', 'a|LE|5.45', 'e|LT|0.30', 'H|LT|13.8'] }, 5000),
  fetchBelt('Kuiper Belt', 'TNO', { AND: ['a|GE|29.5', 'a|LE|65.0', 'e|LT|0.55', 'q|GE|24.0'] }, 8000),
]);

const mba = pickUniform(mbaRaw, 4000);
const tjn = pickUniform(tjnRaw, 1500);
const kbo = pickUniform(kboRaw, 2000);
const total = mba.length + tjn.length + kbo.length;

const buf = new ArrayBuffer(32 + total * 32);
const dv = new DataView(buf);
// Header
dv.setUint8(0, 0x42); // 'B'
dv.setUint8(1, 0x45); // 'E'
dv.setUint8(2, 0x4c); // 'L'
dv.setUint8(3, 0x54); // 'T'
dv.setUint32(4, 1, true);
dv.setFloat64(8, EPOCH_JD, true);
dv.setUint32(16, mba.length, true);
dv.setUint32(20, tjn.length, true);
dv.setUint32(24, kbo.length, true);
dv.setUint32(28, 0, true);

const f32 = new Float32Array(buf, 32);
let off = 0;
for (const group of [mba, tjn, kbo]) {
  for (const r of group) {
    f32[off++] = r.a;
    f32[off++] = r.e;
    f32[off++] = r.i;
    f32[off++] = r.om;
    f32[off++] = r.w;
    f32[off++] = ((r.M0 % TAU) + TAU) % TAU;
    f32[off++] = r.n;
    f32[off++] = r.H;
  }
}

const outPath = path.resolve('public/assets/solar/belts.bin');
mkdirSync(path.dirname(outPath), { recursive: true });
writeFileSync(outPath, Buffer.from(buf));

// Quick sanity check on orbital ranges
const stat = (name, arr) => {
  const as = arr.map((r) => r.a).sort((x, y) => x - y);
  const inc = arr.map((r) => r.i / DEG).sort((x, y) => x - y);
  console.log(`  ${name}: n=${arr.length}, a=[${as[0].toFixed(2)}, med ${as[Math.floor(as.length / 2)].toFixed(2)}, ${as.at(-1).toFixed(2)}] AU, i_med=${inc[Math.floor(inc.length / 2)].toFixed(1)}°`);
};
console.log(`\nWrote ${outPath} (${buf.byteLength} bytes, ${total} real JPL SBDB objects):`);
stat('MBA', mba);
stat('TJN', tjn);
stat('KBO', kbo);
