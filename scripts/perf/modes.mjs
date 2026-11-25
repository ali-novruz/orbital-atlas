// Boot lazy-load + mode-switch leak probe (real Chrome, real GPU, isolated .cache copy).
//  A. Boot in Space mode: which assets / chunks are fetched before any geography mode or layer is opened.
//  B. Cycle Space → Geography (every geo layer on, a country + compare open) → Studio (lesson + quiz) → Space,
//     N times. After each cycle back in Space: GPU (geometries / textures / programs), scene objects, DOM nodes,
//     labels, window/document listeners, JS heap after GC — must stay flat — and nothing geographic left visible.
// Usage: node scripts/perf/modes.mjs [cycles=3] [out.json]
import { writeFileSync } from 'node:fs';
import { launch, sleep, startServer, watchErrors } from './lib.mjs';

const CYCLES = Number(process.argv[2] ?? 3);
const OUT = process.argv[3];
const PORT = 5211;
const BASE = `http://localhost:${PORT}`;

// Geography-only payloads that must not be fetched while the app sits in Space mode.
const LAZY = [/physio\.json/, /countries\.json/, /countries_index\.rle/, /cities\.json/, /cables\.json/, /trade\.json/, /timezones\.json/, /koppen_/, /biomes_/, /\/models\/.*\.glb/, /\/controller-[^/]*\.js/, /\/api\/(worldbank|cable|flag|climate)/];

const server = await startServer(PORT);
const browser = await launch();
const report = { boot: {}, cycles: [], errors: [] };
try {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  const reqs = [];
  page.on('request', (r) => reqs.push({ url: r.url().replace(BASE, ''), t: Date.now() }));
  const cdp = await ctx.newCDPSession(page);
  const t0 = Date.now();
  await page.goto(`${BASE}/?nointro`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__atlas, null, { timeout: 60000 });
  const readyMs = Date.now() - t0;
  await page.waitForFunction(() => performance.getEntriesByName('atlas:shaders-warm').length > 0, null, { timeout: 60000 });
  await sleep(9000); // upgradeAssets + idle chunk warm-up
  const assets = reqs.filter((r) => /\/assets\//.test(r.url) || /\/api\//.test(r.url)).map((r) => r.url.split('?')[0]);
  report.boot = {
    readyMs,
    marks: await page.evaluate(() => Object.fromEntries(performance.getEntriesByType('mark').map((m) => [m.name, Math.round(m.startTime)]))),
    lazyViolations: assets.filter((u) => LAZY.some((re) => re.test(u))),
    jsChunks: assets.filter((u) => u.endsWith('.js')),
    jsBytes: await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.endsWith('.js')).reduce((s, e) => s + e.encodedBodySize, 0)),
  };

  async function listeners() {
    const out = {};
    for (const expr of ['window', 'document', 'document.body']) {
      const { result } = await cdp.send('Runtime.evaluate', { expression: expr });
      const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
      out[expr] = listeners.length;
    }
    return out;
  }
  async function snapshot(label) {
    await cdp.send('HeapProfiler.collectGarbage');
    await sleep(300);
    const heap = await cdp.send('Runtime.getHeapUsage');
    const s = await page.evaluate(() => {
      const a = window.__atlas;
      const info = a.R.renderer.info;
      let objects = 0;
      a.R.scene.traverse(() => objects++);
      // Every geography / studio group that is still drawn (visible itself and all its ancestors).
      const drawn = (o) => {
        for (let p = o; p; p = p.parent) if (!p.visible) return false;
        return true;
      };
      const geoGroups = [
        ['graticule', a.graticule.group], ['timezones', a.timezones.group], ['seasons', a.seasons.group], ['measure', a.measure.group],
        ...a.physio.groups.map((g, i) => [`physio${i}`, g]), ...a.climate.groups.map((g, i) => [`climate${i}`, g]),
        ...a.human.groups.map((g, i) => [`human${i}`, g]), ['studioOverlay', a.studioOverlay.group],
      ];
      return {
        mode: a.mode,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        programs: info.programs?.length ?? null,
        objects,
        dom: document.getElementsByTagName('*').length,
        labels: document.querySelectorAll('.labels .label, .label').length,
        geoVisible: geoGroups.filter(([, g]) => g && drawn(g) && g.children.some((c) => c.visible)).map(([n]) => n),
        geoLayersOn: [...a.layers, a.human.political].filter((l) => l.visible && !['quakes', 'events', 'aurora', 'launches', 'aircraft', 'satellites', 'tectonics', 'studio-overlay'].includes(l.id)).map((l) => l.id),
        selection: a.selection?.kind ?? null,
        docks: [...document.querySelectorAll('.geo-dock, .climate-dock, .st-stage, .st-hub')].filter((e) => !e.hidden && e.offsetParent).map((e) => e.className),
      };
    });
    return { label, heapMB: +(heap.usedSize / 1048576).toFixed(1), listeners: await listeners(), ...s };
  }

  report.cycles.push(await snapshot('boot-space'));

  // Races: layers switched on in Geography whose data is still loading when the user leaves for Space
  // (must not appear in Space, must be back on in Geography), then a fast Geo → Space → Geo → Space → Geo.
  const GEO_IDS = ['graticule', 'timezones', 'seasons', 'measure', 'hydro', 'currents', 'landforms', 'koppen', 'biomes', 'winds', 'political', 'cities', 'trade', 'cables'];
  const onIds = () => page.evaluate((ids) => [...window.__atlas.layers, window.__atlas.human.political].filter((l) => l.visible && ids.includes(l.id)).map((l) => l.id).sort(), GEO_IDS);
  await page.click('[data-mode-btn="geo"]');
  await page.evaluate(() => {
    const a = window.__atlas;
    void a.toggleHumanLayer('political', true);
    void a.toggleHumanLayer('cables', true);
    void a.toggleClimateLayer('koppen', true);
    void a.setPhysioLayers({ hydro: true }, false);
  });
  await page.click('[data-mode-btn="space"]');
  await sleep(6000);
  const raceSpace = await onIds();
  await page.click('[data-mode-btn="geo"]');
  await sleep(4000);
  const raceGeo = await onIds();
  for (const m of ['space', 'geo', 'space', 'studio', 'space', 'geo']) {
    await page.click(`[data-mode-btn="${m}"]`);
    await sleep(120);
  }
  await sleep(5000);
  const raceRound = await onIds();
  const want = ['cables', 'hydro', 'koppen', 'political'];
  report.races = { raceSpace, raceGeo, raceRound, ok: !raceSpace.length && String(raceGeo) === String(want) && String(raceRound) === String(want) };
  await page.click('[data-mode-btn="space"]');
  await sleep(1500);

  for (let i = 0; i < CYCLES; i++) {
    // Geography: every layer on, a country dossier and a compare
    await page.click('[data-mode-btn="geo"]');
    await page.evaluate(async () => {
      const a = window.__atlas;
      a.graticule.setVisible(true);
      a.toggleGeoTool('timezones', true);
      a.toggleGeoTool('seasons', true);
      await Promise.all([
        a.toggleHumanLayer('political', true), a.toggleHumanLayer('cities', true), a.toggleHumanLayer('cables', true), a.toggleHumanLayer('trade', true),
        a.toggleClimateLayer('koppen', true), a.toggleClimateLayer('winds', true),
      ]);
      a.refreshRail();
    });
    await page.evaluate(() => window.__atlas.setPhysioLayers({ hydro: true, landforms: true, currents: true }));
    await page.waitForFunction(() => window.__atlas.human.political.status === 'ready', null, { timeout: 30000 });
    await page.evaluate(() => {
      const a = window.__atlas;
      a.select(a.human.countryPick(a.human.byA3.get('AZE')));
    });
    await sleep(1500);
    await page.evaluate(() => {
      const a = window.__atlas;
      a.human.setCompare('a', { kind: 'country', c: a.human.byA3.get('AZE') });
      a.human.setCompare('b', { kind: 'country', c: a.human.byA3.get('JPN') });
      a.openCompare();
    });
    await sleep(1200);
    const geo = await snapshot(`c${i}-geo`);
    // Studio: a lesson tour (3 stops) then a quiz question answered
    await page.click('[data-mode-btn="studio"]');
    await sleep(400);
    await page.click('[data-start-lesson="azerbaijan-caucasus"]');
    await sleep(2500);
    for (let k = 0; k < 2; k++) {
      await page.click('[data-lesson-next]');
      await sleep(1500);
    }
    await page.evaluate(() => window.__atlas.studio.startQuiz('countries'));
    await sleep(2000);
    await page.evaluate(() => window.__atlas.studio.awaitingQuizClick && window.__atlas.studio.handleQuizClick(40.4, 49.9));
    await sleep(2500);
    const studio = await snapshot(`c${i}-studio`);
    // Back to Space
    await page.click('[data-mode-btn="space"]');
    await sleep(2500);
    report.cycles.push(geo, studio, await snapshot(`c${i}-space`));
  }
  report.errors = errors;
  await page.screenshot({ path: 'shots/modes-final-space.png' });
} finally {
  await browser.close();
  server.stop();
}
const json = JSON.stringify(report, null, 1);
if (OUT) writeFileSync(OUT, json);
console.log(json);
