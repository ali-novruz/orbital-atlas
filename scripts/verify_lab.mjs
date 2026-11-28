/**
 * Solar System science lab — real-Chrome verification (AZ & EN, desktop + phone).
 *
 *  1. Saturn interior cutaway (?body=saturn&cut=1): wedge faces drawn (layer colours sampled from the screenshot),
 *     layer labels shown, legend lists the metallic-hydrogen layer; AZ and EN.
 *  2. Earth–Jupiter side-by-side (?cmp=earth,jupiter): both bodies on screen, apparent radius ratio = 69 911 / 6 371
 *     (±3 %), comparison table with locale number formats (AZ decimal comma / EN point); with interiors on.
 *  3. Time machine: rate eases smoothly (intermediate rates seen, no jump), 1 yr/s advances ≈ 1 yr/s, reversal glides
 *     through 0, live vis-viva speeds within each planet's perihelion–aphelion range, Mercury out-laps Neptune,
 *     orrery dots move; date jump to 2061-07-28; screenshots.
 *  4. Dossier: Mars weight calculator (80 kg → 80 × 3.71 / 9.78), Mars atmosphere "95,1%" (AZ) / "95.1%" (EN),
 *     NSSDC solar day, light-minutes from the Sun.
 *  5. Zero console errors; closing the comparison and the cutaway releases their GPU programs/geometries.
 *
 * Usage: node scripts/verify_lab.mjs [outDir]       SOLAR_BASE=http://127.0.0.1:5173 to use a running server.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { launch, sleep, startServer, watchErrors } from './perf/lib.mjs';

const outDir = process.argv[2] || 'shots/lab';
mkdirSync(outDir, { recursive: true });
const PORT = 5198;
let failed = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

const server = process.env.SOLAR_BASE ? null : await startServer(PORT);
const BASE = process.env.SOLAR_BASE || `http://localhost:${PORT}`;
const browser = await launch();

const waitSolar = (page) => page.waitForFunction(() => !!(window.__atlas?.solar && window.__solar), null, { timeout: 60000 });
const flightDone = (page, id) =>
  page.waitForFunction((id) => {
    const s = window.__solar?.stats();
    return s && s.focus === id && !window.__solar.scene.flight;
  }, id, { timeout: 30000 });
const mapsReady = (page, ids) =>
  page.waitForFunction((ids) => ids.every((id) => window.__solar.scene.nodes.get(id).baseState === 'ready'), ids, { timeout: 60000 });

/** Count pixels close to a CSS colour inside a box of the screenshot. */
async function colourHits(file, hex, box, tol = 42) {
  const img = sharp(file);
  const { width, height } = await img.metadata();
  const x0 = Math.max(0, Math.round(box.x0)), y0 = Math.max(0, Math.round(box.y0));
  const w = Math.min(width - x0, Math.round(box.x1 - box.x0)), hh = Math.min(height - y0, Math.round(box.y1 - box.y0));
  const { data, info } = await img.extract({ left: x0, top: y0, width: w, height: hh }).raw().toBuffer({ resolveWithObject: true });
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) if (Math.abs(data[i] - c[0]) + Math.abs(data[i + 1] - c[1]) + Math.abs(data[i + 2] - c[2]) < tol) n++;
  return n;
}

async function open(page, query) {
  await page.goto(`${BASE}/?nointro&${query}`, { waitUntil: 'load' });
  await waitSolar(page);
}

try {
  for (const lang of ['en', 'az']) {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    const L = lang.toUpperCase();

    // ------------------------------------------------------------- 1. Saturn cutaway
    await open(page, `lang=${lang}&mode=solar&body=saturn&cut=1`);
    await flightDone(page, 'saturn');
    await mapsReady(page, ['saturn']);
    await sleep(2500);
    const st = await page.evaluate(() => window.__solar.stats());
    check(`${L} Saturn cutaway open from the URL`, st.cut?.id === 'saturn' && st.cut.layers === 3, JSON.stringify(st.cut));
    check(`${L} Saturn layer labels drawn in 3D`, st.cut.labelsShown >= 3, `${st.cut.labelsShown} labels`);
    const sat = st.screen.saturn;
    const fSat = path.join(outDir, `saturn-cutaway-${lang}.png`);
    await page.screenshot({ path: fSat });
    const box = { x0: sat.x - sat.rpx, x1: sat.x + sat.rpx, y0: sat.y - sat.rpx, y1: sat.y + sat.rpx };
    // Shaded layer colours: compare against the palette at typical face brightness (tone-mapped, lit 0.72–1.0).
    const metal = await page.evaluate(() => window.__solar.scene.cut.faces.layers.map((l) => l.color));
    const hitsMetal = await colourHits(fSat, '#7f8fc6', box, 70);
    const hitsCore = await colourHits(fSat, '#a65b37', box, 70);
    check(`${L} Saturn wedge shows the metallic-hydrogen and core layers`, hitsMetal > 400 && hitsCore > 80, `metallic-H px ${hitsMetal}, core px ${hitsCore}, palette ${metal.join(' ')}`);
    const legend = await page.locator('.solar-layers-list li').allInnerTexts();
    const wantMetal = lang === 'az' ? 'metallik hidrogen' : 'metallic hydrogen';
    check(`${L} interior legend lists ${wantMetal}`, legend.some((t) => t.toLowerCase().includes(wantMetal)), legend.map((t) => t.split('\n')[0]).join(' | '));
    // Leak check: close the cut → the faces' program disappears with its material.
    const before = await page.evaluate(() => window.__solar.scene.renderer.info.programs.length);
    await page.locator('.solar-interior .solar-cut-btn').click();
    await sleep(600);
    const after = await page.evaluate(() => ({ cut: window.__solar.stats().cut, programs: window.__solar.scene.renderer.info.programs.length, url: location.search }));
    check(`${L} cutaway closes cleanly`, after.cut === null && after.programs < before && !after.url.includes('cut=1'), `programs ${before} → ${after.programs}, ${after.url}`);

    // ------------------------------------------------------------- 2. Earth–Jupiter comparison
    await open(page, `lang=${lang}&mode=solar&cmp=earth,jupiter`);
    await page.waitForFunction(() => window.__solar.stats().compare, null, { timeout: 20000 });
    await mapsReady(page, ['earth', 'jupiter']);
    await sleep(2500);
    const cmp = (await page.evaluate(() => window.__solar.stats())).compare;
    const [e, j] = cmp.px;
    const ratio = j.r / e.r;
    check(`${L} Earth and Jupiter side by side, both on screen`, [e, j].every((p) => p.x > 0 && p.x < 1600 && p.y > 0 && p.y < 900) && e.x < j.x, JSON.stringify(cmp.px));
    check(`${L} true relative size (Jupiter / Earth radius ${(69911 / 6371).toFixed(2)})`, Math.abs(ratio / (69911 / 6371) - 1) < 0.03, `apparent ${ratio.toFixed(2)}`);
    const tableText = await page.locator('.solar-cmp-table').innerText();
    const wantGrav = lang === 'az' ? '25,92' : '25.92';
    check(`${L} comparison table in locale format (Jupiter gravity ${wantGrav})`, tableText.includes(wantGrav) && (lang === 'az' ? tableText.includes('89,8%') : tableText.includes('89.8%')), tableText.split('\n').slice(0, 5).join(' / '));
    await page.screenshot({ path: path.join(outDir, `earth-jupiter-compare-${lang}.png`) });
    await page.locator('.solar-cmp .solar-cut-btn').click();
    await sleep(1500);
    const cmpCut = (await page.evaluate(() => window.__solar.stats())).compare;
    check(`${L} comparison with both interiors`, cmpCut.cut === true && new URL(page.url()).searchParams.get('cmpcut') === '1', page.url());
    await page.screenshot({ path: path.join(outDir, `earth-jupiter-interiors-${lang}.png`) });
    const progCmp = await page.evaluate(() => window.__solar.scene.renderer.info.programs.length);
    await page.keyboard.press('Escape');
    await sleep(800);
    const closed = await page.evaluate(() => ({ cmp: window.__solar.stats().compare, programs: window.__solar.scene.renderer.info.programs.length, labels: document.querySelectorAll('.solar-cmp-label').length }));
    check(`${L} Escape closes the comparison and frees its materials`, closed.cmp === null && closed.labels === 0 && closed.programs <= progCmp, `programs ${progCmp} → ${closed.programs}`);

    // A hand-edited link with an unknown pair: on-screen message, no exception, URL sync still alive.
    await open(page, `lang=${lang}&mode=solar&cmp=earth,vulcan`);
    await sleep(1500);
    const bad = await page.evaluate(() => ({ cmp: window.__solar.stats().compare, toast: document.querySelector('.toasts')?.innerText ?? '' }));
    await page.locator('.solar-row[data-body="mars"]').first().click();
    await sleep(800);
    check(`${L} unknown pair in ?cmp= → clear message, no crash, URL sync alive`, bad.cmp === null && bad.toast.includes('vulcan') && new URL(page.url()).searchParams.get('body') === 'mars', `${bad.toast.slice(0, 90)} · ${page.url()}`);

    // ------------------------------------------------------------- 3. Time machine
    await open(page, `lang=${lang}&mode=solar&tm=1`);
    await sleep(2000);
    check(`${L} time machine panel open from ?tm=1`, await page.locator('.solar-tm').isVisible());
    const yr = 86400 * 365.25;
    const t0 = await page.evaluate(() => window.__solar.scene.simMs);
    await page.locator(`.solar-time .warp button[data-rate="${yr}"]`).click();
    const ramp = [];
    for (let i = 0; i < 12; i++) {
      ramp.push(await page.evaluate(() => window.__solar.scene.rate));
      await sleep(60);
    }
    const mids = ramp.filter((r) => r > 2 && r < yr * 0.98).length;
    check(`${L} acceleration is smooth (intermediate rates, no jump)`, mids >= 3 && ramp[0] < yr * 0.5, ramp.map((r) => (r / 86400).toFixed(1)).join(' → ') + ' d/s');
    await sleep(2500);
    const s1 = await page.evaluate(() => ({ simMs: window.__solar.scene.simMs, rate: window.__solar.scene.rate }));
    check(`${L} 1 yr/s reached`, s1.rate === yr, `${(s1.rate / yr).toFixed(3)} yr/s`);
    const tA = await page.evaluate(() => [performance.now(), window.__solar.scene.simMs]);
    await sleep(2000);
    const tB = await page.evaluate(() => [performance.now(), window.__solar.scene.simMs]);
    const yrsPerSec = (tB[1] - tA[1]) / (365.25 * 86400e3) / ((tB[0] - tA[0]) / 1000);
    check(`${L} simulated time advances ≈ 1 year per second`, Math.abs(yrsPerSec - 1) < 0.08, `${yrsPerSec.toFixed(3)} yr/s, ${((s1.simMs - t0) / (365.25 * 86400e3)).toFixed(2)} yr elapsed before`);
    const ro = await page.evaluate(() => window.__solar.tmReadout());
    const num = (s) => Number(String(s).replace(/[^\d,.-−]/g, '').replace('−', '-').replace(',', '.'));
    const vMer = num(ro.mercury.speed);
    const vNep = num(ro.neptune.speed);
    check(`${L} Kepler speeds: Mercury within 38.9–59.0 km/s, Neptune within 5.4–5.5 km/s`, vMer >= 38.8 && vMer <= 59.1 && vNep >= 5.3 && vNep <= 5.6, `Mercury ${ro.mercury.speed}, Neptune ${ro.neptune.speed}`);
    check(`${L} inner planets out-lap the outer ones`, num(ro.mercury.orbits) > 4 * num(ro.mars.orbits) && num(ro.mars.orbits) > num(ro.neptune.orbits), `Mercury ${ro.mercury.orbits}, Mars ${ro.mars.orbits}, Neptune ${ro.neptune.orbits}`);
    await page.screenshot({ path: path.join(outDir, `time-machine-forward-${lang}.png`) });
    // Reverse: glide through zero.
    await page.locator(`.solar-time .warp button[data-rate="${-yr}"]`).click();
    const rev = [];
    for (let i = 0; i < 20; i++) {
      rev.push(await page.evaluate(() => window.__solar.scene.rate));
      await sleep(50);
    }
    const crossed = rev.some((r) => Math.abs(r) < yr * 0.3) && rev[rev.length - 1] < 0;
    check(`${L} reversal glides through zero to −1 yr/s`, crossed, rev.filter((_, i) => i % 3 === 0).map((r) => (r / 86400).toFixed(0)).join(' → ') + ' d/s');
    // Date jump.
    await page.locator('.solar-pause').click();
    await page.waitForFunction(() => window.__solar.scene.rate === 0, null, { timeout: 10000 });
    await page.locator('.solar-tm-date').fill('2061-07-28');
    await page.locator('.solar-tm-date').press('Enter');
    await sleep(1500);
    const jd = await page.evaluate(() => new Date(window.__solar.scene.simMs).toISOString().slice(0, 10));
    check(`${L} date jump to 2061-07-28`, jd === '2061-07-28', jd);
    await page.locator('.solar-tm-date').fill('2061-13-40');
    await page.locator('.solar-tm-date').press('Enter');
    check(`${L} invalid date gives a clear error`, (await page.locator('.solar-tm-msg').innerText()).length > 10);
    await page.screenshot({ path: path.join(outDir, `time-machine-2061-${lang}.png`) });

    // ------------------------------------------------------------- 4. Mars dossier
    await open(page, `lang=${lang}&mode=solar&body=mars`);
    await flightDone(page, 'mars');
    await page.locator('.solar-weight-in').fill('80');
    await sleep(300);
    const wOut = await page.locator('.solar-weight-out').innerText();
    const wantW = (80 * 3.73) / 9.82; // NSSDC mean surface gravity, Mars / Earth
    check(`${L} weight calculator: 80 kg on Earth → ${wantW.toFixed(1)} kg on Mars (NSSDC 3.73 / 9.82)`, wOut === `${lang === 'az' ? wantW.toFixed(1).replace('.', ',') : wantW.toFixed(1)} ${lang === 'az' ? 'kq' : 'kg'}`, wOut);
    const dos = await page.locator('.solar-dossier:not(.solar-cmp)').innerText();
    const co2 = lang === 'az' ? '95,1%' : '95.1%';
    const day = lang === 'az' ? '24,660' : '24.660';
    check(`${L} Mars atmosphere ${co2} CO₂ and NSSDC solar day ${day} h`, dos.includes(co2) && dos.includes(day), '');
    check(`${L} light time from the Sun in minutes`, /(min|dəq)/.test(dos) && (lang === 'az' ? dos.includes('Günəşdən işıq') : dos.includes('Light from the Sun')));
    check(`${L} missions listed (Perseverance)`, dos.includes('Perseverance'));
    await page.screenshot({ path: path.join(outDir, `mars-dossier-${lang}.png`) });

    check(`${L} zero console errors`, errors.length === 0, errors.slice(0, 5).join(' | '));
    await ctx.close();
  }

  // ------------------------------------------------------------- phone
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    await open(page, 'lang=az&mode=solar&cmp=earth,jupiter');
    await mapsReady(page, ['earth', 'jupiter']);
    await sleep(2000);
    const cmp = (await page.evaluate(() => window.__solar.stats())).compare;
    check('Phone AZ: Earth–Jupiter comparison on screen', cmp.px.every((p) => p.x > 0 && p.x < 390 && p.y > 0 && p.y < 844), JSON.stringify(cmp.px));
    await page.screenshot({ path: path.join(outDir, 'phone-compare-az.png') });
    await open(page, 'lang=az&mode=solar&body=saturn&cut=1');
    await flightDone(page, 'saturn');
    await sleep(2000);
    await page.screenshot({ path: path.join(outDir, 'phone-saturn-cut-az.png') });
    check('Phone AZ: Saturn cutaway', (await page.evaluate(() => window.__solar.stats().cut?.id)) === 'saturn');
    check('Phone: zero console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
    await ctx.close();
  }
} catch (e) {
  check('suite ran to completion', false, String(e?.stack ?? e));
} finally {
  await browser.close();
  server?.stop();
}
writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\n${results.length - failed} / ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
