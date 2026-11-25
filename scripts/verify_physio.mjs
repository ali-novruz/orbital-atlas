// Visual + console check of the Physical Geography atlas in real Chrome (hardware GPU).
// Usage: node scripts/verify_physio.mjs [baseUrl|auto] [outDir] [scenario...]
//   "auto" (default) starts an isolated production server (perf/lib.mjs); no scenarios = all of them.
//   scenarios: interior, interior-layer, hydro, landforms, currents, caucasus, search, az
// Collects console errors / page errors and an fps sample per scenario; writes <outDir>/<scenario>.png.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, startServer } from './perf/lib.mjs';

const [baseArg = 'auto', outDir = 'shots/physio', ...picked] = process.argv.slice(2);
const server = baseArg === 'auto' ? await startServer(5231) : null;
const base = server ? 'http://localhost:5231' : baseArg;
mkdirSync(outDir, { recursive: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ready = (page) => page.waitForFunction(() => window.__atlas?.physio && document.querySelector('.boot')?.classList.contains('done') !== false, null, { timeout: 60000 });

async function fps(page, ms = 2000) {
  return page.evaluate(
    (ms) =>
      new Promise((res) => {
        let n = 0;
        const t0 = performance.now();
        let worst = 0;
        let last = t0;
        const f = (t) => {
          n++;
          worst = Math.max(worst, t - last);
          last = t;
          if (t - t0 < ms) requestAnimationFrame(f);
          else res({ fps: +((n * 1000) / (t - t0)).toFixed(1), worstMs: +worst.toFixed(1) });
        };
        requestAnimationFrame(f);
      }),
    ms,
  );
}

const SCEN = {
  async interior(page) {
    await page.goto(`${base}/?physio=interior&nointro`, { waitUntil: 'load' });
    await ready(page);
    await wait(7000);
  },
  async 'interior-layer'(page) {
    await SCEN.interior(page);
    await page.evaluate(() => window.__atlas.select(window.__atlas.physio.interiorPick('outerCore'), false));
    await wait(800);
  },
  async hydro(page) {
    await page.goto(`${base}/?physio=hydro&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.physio.status === 'ready', null, { timeout: 30000 });
    await page.evaluate(() => {
      const a = window.__atlas;
      const r = a.physio.data.rivers.find((x) => /nile/i.test(x.name.en));
      a.select(a.physio.pickOf({ kind: 'river', item: r }));
    });
    await wait(6000);
  },
  async landforms(page) {
    await page.goto(`${base}/?physio=landforms&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.physio.status === 'ready', null, { timeout: 30000 });
    await page.evaluate(() => window.__atlas.rig.flyTo({ kind: 'globe', lat: 35, lon: 60, dist: 2.6 }, 1));
    await wait(5000);
  },
  async currents(page) {
    await page.goto(`${base}/?physio=currents&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.physio.status === 'ready', null, { timeout: 30000 });
    await page.evaluate(() => window.__atlas.rig.flyTo({ kind: 'globe', lat: 30, lon: -45, dist: 3.2 }, 1));
    await wait(5000);
  },
  async caucasus(page) {
    await page.goto(`${base}/?physio=hydro,landforms&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.physio.status === 'ready', null, { timeout: 30000 });
    await page.evaluate(() => {
      const a = window.__atlas;
      const f = a.physio.data.features.find((x) => x.id === 'bazarduzu' || /bazard/i.test(x.name.en));
      a.select(a.physio.pickOf({ kind: 'landform', item: f }));
    });
    await wait(6000);
  },
  async search(page) {
    await page.goto(`${base}/?physio=hydro,landforms,currents&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.physio.status === 'ready', null, { timeout: 30000 });
    await page.fill('.atlas-search', 'bo');
    await wait(1500);
  },
  // Real pointer clicks: a cut face selects its layer; Esc closes the cutaway and restores the hidden overlays.
  async 'interior-click'(page) {
    // Satellites are a Space layer: hidden in Geography whatever the cutaway does. Esc must give back the mode's state.
    await SCEN.interior(page);
    const pre = { sats: await page.evaluate(() => window.__atlas.mode === 'space') };
    const pt = await page.evaluate(() => {
      const a = window.__atlas;
      const w = a.physio.interior.facePoint(2, 0.72, 0.5, a.ctx.earthMatrix);
      const v = w.clone().project(a.R.camera);
      return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
    });
    await page.mouse.click(pt.x, pt.y);
    await wait(600);
    const sel = await page.evaluate(() => window.__atlas.selection && { kind: window.__atlas.selection.kind, id: window.__atlas.selection.id });
    if (sel?.kind !== 'interior' || sel.id !== 'lowerMantle') throw new Error('face click selected ' + JSON.stringify(sel));
    await page.screenshot({ path: path.join(outDir, 'interior-click.png') });
    await page.keyboard.press('Escape');
    await wait(3500);
    const st = await page.evaluate(() => ({ active: window.__atlas.physio.interior.active, sats: window.__atlas.sats.group.visible, quakes: window.__atlas.quakes.group.visible === window.__atlas.quakes.visible }));
    if (st.active || st.sats !== pre.sats || !st.quakes) throw new Error('close did not restore: ' + JSON.stringify({ ...st, before: pre }));
  },
  async 'marker-click'(page) {
    await SCEN.caucasus(page);
    await page.evaluate(() => window.__atlas.select(null, false));
    await wait(300);
    const pt = await page.evaluate(() => {
      const a = window.__atlas;
      const i = a.physio.landforms.features.findIndex((f) => f.id === 'elbrus');
      const v = a.physio.landforms.worldOfIndex(i, a.ctx).project(a.R.camera);
      return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
    });
    await page.mouse.click(pt.x, pt.y);
    await wait(2500);
    const sel = await page.evaluate(() => window.__atlas.selection?.id);
    if (sel !== 'landform:elbrus') throw new Error('marker click selected ' + sel);
  },
  async az(page) {
    await page.goto(`${base}/?physio=hydro,landforms,currents&lang=az&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.physio.status === 'ready', null, { timeout: 30000 });
    await page.evaluate(() => {
      const a = window.__atlas;
      const c = a.physio.data.currents.find((x) => /humboldt/i.test(x.name.en));
      a.select(a.physio.pickOf({ kind: 'current', item: c }));
    });
    await wait(6000);
  },
};

const names = picked.length ? picked : Object.keys(SCEN);
const browser = await launch();
const report = {};
for (const name of names) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  try {
    await SCEN[name](page);
    const f = await fps(page);
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
    report[name] = { ...f, errors };
  } catch (e) {
    await page.screenshot({ path: path.join(outDir, `${name}-fail.png`) }).catch(() => {});
    report[name] = { fail: String(e), errors };
  }
  await ctx.close();
}
await browser.close();
server?.stop();
writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
const failed = Object.entries(report).filter(([, v]) => v.fail || v.errors.length);
if (failed.length) {
  console.error('FAILURES:', failed.map(([k]) => k));
  process.exit(1);
}
