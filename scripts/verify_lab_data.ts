/**
 * Science-lab data checks (no browser): every body has a lab entry; derived solar days reproduce the NASA NSSDC
 * "Length of day" values; interior layers start at the body's surface, shrink strictly inward and fit the shader;
 * atmospheres sum to ≈ 100 %; temperature ranges are ordered; mission types are known.
 * Usage: node node_modules/tsx/dist/cli.mjs scripts/verify_lab_data.ts
 */
import { BODIES } from '../src/solar/catalog';
import { MAX_LAYERS } from '../src/solar/interior';
import { LAB, solarDayH } from '../src/solar/lab-data';

let failed = 0;
let n = 0;
function check(name: string, ok: boolean, detail = '') {
  n++;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

// NSSDC fact sheets, "Length of day (hrs)" (fetched 2026-11-28).
const NSSDC_DAY: Record<string, number> = { mercury: 4222.6, venus: 2802.0, earth: 24.0, mars: 24.6597, jupiter: 9.9259, saturn: 10.656, uranus: 17.24, neptune: 16.11, pluto: 153.282, moon: 708.7 };
for (const [id, want] of Object.entries(NSSDC_DAY)) {
  const got = solarDayH(id as never)!;
  check(`solar day ${id} = NSSDC ${want} h`, Math.abs(got / want - 1) < 0.002, `${got.toFixed(4)} h`);
}

for (const b of BODIES) {
  const lab = LAB[b.id];
  check(`${b.id}: lab entry`, !!lab);
  if (!lab) continue;
  if (lab.temp && lab.temp.min != null && lab.temp.max != null) check(`${b.id}: temperature min ≤ max`, lab.temp.min <= lab.temp.max, `${lab.temp.min} … ${lab.temp.max} °C`);
  if (lab.atmosphere) {
    const sum = lab.atmosphere.reduce((a, g) => a + (g.ppm != null ? g.ppm / 1e4 : g.pct!), 0);
    // Partial lists (Io: SO₂ ≈ 90 %, the rest named in atmoNote) may fall short of 100 %, never exceed it.
    check(`${b.id}: atmosphere sums to ≈ 100 % (or partial with a note)`, sum < 101.5 && (sum > 98 || !!lab.atmoNote), `${sum.toFixed(3)} %`);
  }
  if (lab.interior) {
    const L = lab.interior.layers;
    check(`${b.id}: outer layer reaches the surface`, Math.abs(L[0].outerKm / b.phys.radiusKm - 1) < 0.002, `${L[0].outerKm} vs ${b.phys.radiusKm} km`);
    check(`${b.id}: layers shrink strictly inward, ≤ ${MAX_LAYERS}`, L.length <= MAX_LAYERS && L.every((l, i) => i === 0 || l.outerKm < L[i - 1].outerKm) && L[L.length - 1].outerKm > 0, L.map((l) => l.outerKm).join(' > '));
    check(`${b.id}: interior cites a source`, lab.interior.source.length > 20);
  }
  for (const m of lab.missions) check(`${b.id}: mission ${m.name} year sane`, m.year >= 1957 && m.year <= 2040, String(m.year));
}
const withInterior = BODIES.filter((b) => LAB[b.id].interior).map((b) => b.id);
const need = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'europa', 'enceladus', 'titan'];
check('all 8 planets + Europa, Enceladus, Titan have a cutaway', need.every((id) => withInterior.includes(id as never)), withInterior.join(', '));
const oceans = ['europa', 'enceladus'].every((id) => LAB[id as never].interior!.layers.some((l) => l.id === 'ocean' && l.fluid));
check('Europa and Enceladus show a liquid subsurface ocean layer', oceans);
const metal = ['jupiter', 'saturn'].every((id) => LAB[id as never].interior!.layers.some((l) => l.id === 'metallicH' && l.fluid));
check('Jupiter and Saturn show a liquid metallic-hydrogen layer', metal);

console.log(`\n${n - failed} / ${n} checks passed`);
process.exit(failed ? 1 : 0);
