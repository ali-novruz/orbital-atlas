/**
 * Release QA: every verification suite in sequence, against the current dist/ build (npm run qa builds first).
 * Each suite starts its own server on an isolated copy of .cache/ (ERA5 normals are shared with .cache/era5;
 * tle.* and the other feeds are never written). Exit code 1 if any suite fails.
 * Usage: node scripts/qa.mjs [suite …]   (suites: server, e2e, studio, human, climate, physio, p0, p1, solar, labdata, lab, solar-studio, portfolio)
 */
import { spawnSync } from 'node:child_process';

const SUITES = {
  server: ['scripts/verify_server.mjs'],
  e2e: ['scripts/qa_e2e.mjs', 'shots/qa'],
  studio: ['scripts/verify_studio.mjs'],
  human: ['scripts/verify_human.mjs'],
  climate: ['scripts/verify_climate.mjs'],
  physio: ['scripts/verify_physio.mjs', 'auto', 'shots/physio'],
  p0: ['scripts/verify_p0.mjs', 'shots/p0'],
  p1: ['scripts/verify_p1.mjs', 'shots/p1'],
  solar: ['scripts/verify_solar.mjs', 'shots/solar'],
  labdata: ['node_modules/tsx/dist/cli.mjs', 'scripts/verify_lab_data.ts'],
  lab: ['scripts/verify_lab.mjs', 'shots/lab'],
  'solar-studio': ['scripts/verify_solar_studio.mjs', 'shots/solar-studio'],
  portfolio: ['scripts/verify_portfolio.mjs', 'shots/portfolio'],
};
const pick = process.argv.slice(2);
for (const p of pick) if (!(p in SUITES)) throw new Error(`unknown suite "${p}" (have: ${Object.keys(SUITES).join(', ')})`);
const run = pick.length ? pick : Object.keys(SUITES);
const out = [];
for (const name of run) {
  const t0 = Date.now();
  console.log(`\n=== ${name}: node ${SUITES[name].join(' ')}`);
  const r = spawnSync(process.execPath, SUITES[name], { stdio: 'inherit' });
  out.push({ name, ok: r.status === 0, s: ((Date.now() - t0) / 1000).toFixed(0), code: r.status });
}
console.log('\n=== QA summary');
for (const r of out) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(8)} ${r.s} s${r.ok ? '' : `  (exit ${r.code})`}`);
process.exit(out.every((r) => r.ok) ? 0 : 1);
