// Smoothness at the real display rate (vsync on): full load, counts frames slower than 1.5× / 2× the refresh
// interval. Complements load.mjs, whose uncapped numbers show headroom but mix in GPU queue back-pressure.
// usage: node scripts/perf/jank.mjs [label]
import { writeFileSync } from 'node:fs';
import { launch, sleep, startServer } from './lib.mjs';

const label = process.argv[2] ?? 'run';
const PORT = 5198;
const server = await startServer(PORT, { pinAircraft: true });
const browser = await launch();
const out = { label };
try {
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  await page.goto(`http://localhost:${PORT}/?nointro&t=${server.aircraftT}`);
  await page.waitForFunction(() => window.__atlas && document.querySelector('.boot') === null && window.__atlas.sats.ready, null, { timeout: 120000 });
  await sleep(8000); // full-res upgrade (after) / nothing (baseline)
  for (const k of ['3', '7']) {
    await page.keyboard.press(k);
    await sleep(150);
  }
  await page.waitForFunction(() => window.__atlas.aircraft.rows.length > 5000, null, { timeout: 90000 });
  const measure = () =>
    page.evaluate(
      () =>
        new Promise((res) => {
          const ts = [];
          const t0 = performance.now();
          const f = (t) => {
            ts.push(t);
            if (t - t0 < 10000) requestAnimationFrame(f);
            else {
              const d = ts.slice(1).map((x, i) => x - ts[i]);
              const s = [...d].sort((a, b) => a - b);
              const vs = s[Math.floor(s.length / 2)];
              res({ fps: +((d.length / (ts.at(-1) - ts[0])) * 1000).toFixed(1), refreshMs: +vs.toFixed(2), over1_5x: d.filter((x) => x > vs * 1.5).length, over2x: d.filter((x) => x > vs * 2).length, worstMs: +s.at(-1).toFixed(1) });
            }
          };
          requestAnimationFrame(f);
        }),
    );
  await page.evaluate(() => window.__atlas.rig.flyTo({ kind: 'globe', lat: 25, lon: 40, dist: 3.2 }, 0.1));
  await sleep(2000);
  out.global = await measure();
  await page.evaluate(() => window.__atlas.rig.flyTo({ kind: 'globe', lat: 28.5, lon: 86.5, dist: 1.04 }, 0.1));
  await sleep(3000);
  out.himalaya = await measure();
  await page.evaluate(() => {
    const a = window.__atlas;
    a.toggleFollow(a.satPick(a.sats.indexOf(25544)));
  });
  await sleep(8000);
  out.issFollow = await measure();
} finally {
  await browser.close();
  server.stop();
}
console.log(JSON.stringify(out));
writeFileSync(new URL(`../../reports/perf/jank-${label}.json`, import.meta.url), JSON.stringify(out, null, 2));
