/**
 * Print visible passes computed by src/sky/passes.ts.
 * Usage: npx tsx scripts/passes_cli.ts <tle-file> <ISO start> <lat> <lon> [hours]
 * Compare with scripts/verify_passes.py (Skyfield reference) on the same TLE file and start time.
 */
import { readFileSync } from 'node:fs';
import { twoline2satrec } from 'satellite.js';
import { findPasses } from '../src/sky/passes';

const [tleFile, start, lat, lon, hours = '72'] = process.argv.slice(2);
const L = readFileSync(tleFile, 'utf8').split(/\r?\n/).filter(Boolean);
const sats = [];
for (let i = 0; i + 2 < L.length + 1; i += 3) {
  const rec = twoline2satrec(L[i + 1], L[i + 2]);
  sats.push({ id: Number(rec.satnum), name: L[i].trim(), rec });
}
const iso = (ms: number) => new Date(ms).toISOString().slice(5, 19);
for (const p of findPasses(sats, { lat: Number(lat), lon: Number(lon), heightKm: 0 }, Date.parse(start), Number(hours)))
  console.log(p.name.padEnd(12), iso(p.start.t), iso(p.max.t).slice(6), iso(p.end.t).slice(6), 'max', p.max.el.toFixed(1), 'az', p.start.az.toFixed(0), '->', p.end.az.toFixed(0));
