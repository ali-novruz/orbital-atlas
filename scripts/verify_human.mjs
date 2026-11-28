/**
 * Real-Chrome verification for Political, Human & Economic Geography.
 * Starts its own production server on an isolated %TEMP% copy of .cache (the real .cache/ is never written).
 *
 * Usage: node scripts/verify_human.mjs [outDir] [scenario …]
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, TEST_RATE_LIMITS } from './perf/lib.mjs';

// ERA5 normals are a closed historical period: probes share the real on-disk set (.cache/era5 only, never tle.*)
// so repeated runs do not spend Open-Meteo's daily archive quota again.
const ERA5_DIR = fileURLToPath(new URL('../.cache/era5', import.meta.url));

const outDir = process.argv[2] || path.join(tmpdir(), 'orbital-atlas-human-shots');
const only = process.argv.slice(3);
mkdirSync(outDir, { recursive: true });

const PORT = 5191;
const BASE = `http://localhost:${PORT}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function startIsolatedServer() {
  const cacheDir = path.join(tmpdir(), `atlas-human-cache-${Date.now()}`);
  const rootDir = fileURLToPath(new URL('../', import.meta.url));
  const realCache = path.join(rootDir, '.cache');
  if (existsSync(realCache)) cpSync(realCache, cacheDir, { recursive: true });
  else mkdirSync(cacheDir, { recursive: true });
  const tsx = fileURLToPath(new URL('../node_modules/tsx/dist/cli.mjs', import.meta.url));
  const proc = spawn(process.execPath, [tsx, 'server/serve.ts'], {
    cwd: rootDir,
    env: { ...process.env, PORT: String(PORT), ATLAS_CACHE_DIR: cacheDir, ATLAS_ERA5_DIR: ERA5_DIR, ...TEST_RATE_LIMITS }, // see perf/lib.mjs
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  const t0 = Date.now();
  for (;;) {
    try {
      if ((await fetch(`${BASE}/`)).ok) break;
    } catch {}
    if (proc.exitCode !== null) throw new Error(`server exited:\n${log}`);
    if (Date.now() - t0 > 30000) throw new Error(`server did not start:\n${log}`);
    await wait(200);
  }
  return { stop: () => proc.kill(), log: () => log };
}

/**
 * Compare table filled: both "temperature now" cells, and both ERA5 rows — or, when Open-Meteo's archive quota is
 * spent and the cells are not yet in .cache/era5, the plain-language note that explains the "—".
 */
const climateRowsReady = () => {
  const deg = [...document.querySelectorAll('.panel .hd-td')].filter((e) => /°C/.test(e.textContent)).length;
  return deg >= 4 || (deg >= 2 && !!document.querySelector('.panel .hd-why'));
};
const ready = (page) => page.waitForFunction(() => window.__atlas?.human, null, { timeout: 60000 });

async function fps(page, ms = 1500) {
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

/** Screen point of a surface lat/lon (on the relief) for real mouse input. */
async function screenOf(page, lat, lon) {
  return page.evaluate(
    ({ lat, lon }) => {
      const a = window.__atlas;
      const la = (lat * Math.PI) / 180;
      const lo = (lon * Math.PI) / 180;
      const c = Math.cos(la);
      const v = a.R.camera.position.clone().set(c * Math.cos(lo), Math.sin(la), -c * Math.sin(lo)).multiplyScalar(1.002);
      const w = v.applyMatrix4(a.ctx.earthMatrix).project(a.R.camera);
      return { x: (w.x * 0.5 + 0.5) * innerWidth, y: (-w.y * 0.5 + 0.5) * innerHeight };
    },
    { lat, lon },
  );
}

async function settleCamera(page, lat, lon, dist) {
  await page.evaluate(({ lat, lon, dist }) => window.__atlas.rig.set({ kind: 'globe', lat, lon, dist }), { lat, lon, dist });
  await wait(700);
}

const server = await startIsolatedServer();
const browser = await launch();
const report = {};

async function runScenario(name, fn) {
  if (only.length && !only.includes(name)) return;
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`error: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  try {
    const res = await fn(page);
    await wait(500);
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
    report[name] = { ...res, perf: await fps(page), errors };
  } catch (e) {
    try {
      await page.screenshot({ path: path.join(outDir, `${name}-FAIL.png`) });
    } catch {}
    report[name] = { fail: String(e?.message ?? e), errors };
  }
  await ctx.close();
}

/** Country dossier state after a click. */
const dossierState = (page) =>
  page.evaluate(() => {
    const a = window.__atlas;
    const sel = a.selection;
    const body = document.querySelector('.panel .body');
    return {
      kind: sel?.kind ?? null,
      id: sel?.id ?? null,
      title: body?.querySelector('.title')?.textContent ?? null,
      stats: [...(body?.querySelectorAll('.clim-stat') ?? [])].map((e) => `${e.querySelector('.cs-k')?.textContent}: ${e.querySelector('.cs-v')?.textContent}`),
      flagLoaded: !!body?.querySelector('img.flag')?.complete && (body?.querySelector('img.flag')?.naturalWidth ?? 0) > 0,
      weather: body?.querySelector('.clim-temp')?.textContent ?? null,
      neighbours: [...(body?.querySelectorAll('.atlas-chip.nb') ?? [])].map((e) => e.textContent),
      highlight: a.human.political.selA,
    };
  });

try {
  // 1. Political map on, real mouse click on Azerbaijan → glowing outline + dossier (World Bank, weather, flag)
  await runScenario('country-click-azerbaijan', async (page) => {
    await page.goto(`${BASE}/?human=political&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.human.political.status === 'ready', null, { timeout: 30000 });
    await settleCamera(page, 40.3, 47.6, 1.55);
    const pt = await screenOf(page, 40.15, 47.6);
    await page.mouse.move(pt.x, pt.y);
    await wait(150);
    await page.mouse.click(pt.x, pt.y);
    await page.waitForFunction(() => window.__atlas.selection?.id === 'country:AZE', null, { timeout: 10000 });
    await page.waitForFunction(() => window.__atlas.human.wbStatus === 'ready' && document.querySelector('.panel .clim-temp'), null, { timeout: 40000 });
    await page.waitForFunction(() => document.querySelector('.panel img.flag')?.naturalWidth > 0, null, { timeout: 15000 });
    await settleCamera(page, 40.3, 47.6, 1.55);
    const st = await dossierState(page);
    if (!st.highlight) throw new Error('outline not highlighted');
    if (!st.neighbours.length) throw new Error('no neighbours');
    return st;
  });

  // 2. Azerbaijani UI: click Japan
  await runScenario('country-click-japan-az', async (page) => {
    await page.goto(`${BASE}/?human=political&lang=az&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.human.political.status === 'ready', null, { timeout: 30000 });
    await settleCamera(page, 36.5, 138.5, 1.75);
    const pt = await screenOf(page, 36.3, 138.4);
    await page.mouse.click(pt.x, pt.y);
    await page.waitForFunction(() => window.__atlas.selection?.id === 'country:JPN', null, { timeout: 10000 });
    await page.waitForFunction(() => window.__atlas.human.wbStatus === 'ready' && document.querySelector('.panel .clim-temp'), null, { timeout: 40000 });
    await settleCamera(page, 36.5, 138.5, 1.75);
    const st = await dossierState(page);
    if (st.title !== 'Yaponiya') throw new Error(`expected AZ title Yaponiya, got ${st.title}`);
    const langs = await page.evaluate(() => [...document.querySelectorAll('.panel .hd-dl dd')].map((e) => e.textContent));
    return { ...st, facts: langs };
  });

  // 3. Compare Azerbaijan vs Japan (deep link) → panel + arc
  await runScenario('compare-aze-jpn', async (page) => {
    await page.goto(`${BASE}/?human=political&compare=AZE,JPN&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.selection?.kind === 'compare' && window.__atlas.human.arc.active, null, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelectorAll('.panel .hd-td').length > 10 && window.__atlas.human.wbStatus === 'ready', null, { timeout: 40000 });
    await page.waitForFunction(() => !document.querySelector('.panel .clim-loading') && [...document.querySelectorAll('.panel .hd-tk')].some((e) => /Temperature now/.test(e.textContent)), null, { timeout: 30000 });
    await wait(1200);
    await settleCamera(page, 40, 95, 3.1);
    await wait(1500);
    return page.evaluate(() => ({
      rows: [...document.querySelectorAll('.panel .hd-tk')].map((e, i) => {
        const tds = document.querySelectorAll('.panel .hd-td');
        return `${e.textContent} | ${tds[i * 2]?.textContent} | ${tds[i * 2 + 1]?.textContent}`;
      }),
      headline: [...document.querySelectorAll('.panel .hd-headline .clim-stat')].map((e) => e.textContent),
      selA: window.__atlas.human.political.selA,
      selB: window.__atlas.human.political.selB,
    }));
  });

  // 4. Compare Baku vs London in AZ (cities)
  await runScenario('compare-baku-london-az', async (page) => {
    await page.goto(`${BASE}/?human=cities&compare=city:Baku,city:London&lang=az&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.selection?.kind === 'compare' && window.__atlas.human.arc.active, null, { timeout: 30000 });
    await page.waitForFunction(climateRowsReady, null, { timeout: 40000 });
    await settleCamera(page, 50, 25, 2.5);
    await wait(1500);
    return page.evaluate(() => ({
      rows: [...document.querySelectorAll('.panel .hd-tk')].map((e, i) => {
        const tds = document.querySelectorAll('.panel .hd-td');
        return `${e.textContent} | ${tds[i * 2]?.textContent} | ${tds[i * 2 + 1]?.textContent}`;
      }),
      headline: [...document.querySelectorAll('.panel .hd-headline .clim-stat')].map((e) => e.textContent),
    }));
  });

  // 5. Compare by clicking the globe: open compare, click Türkiye then Germany
  await runScenario('compare-by-clicks', async (page) => {
    await page.goto(`${BASE}/?human=political&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.human.political.status === 'ready', null, { timeout: 30000 });
    await page.evaluate(() => window.__atlas.openCompare());
    await page.waitForFunction(() => window.__atlas.selection?.kind === 'compare', null, { timeout: 10000 });
    await settleCamera(page, 45, 22, 2.2);
    let pt = await screenOf(page, 39.0, 34.0);
    await page.mouse.click(pt.x, pt.y);
    await wait(300);
    pt = await screenOf(page, 51.0, 10.4);
    await page.mouse.click(pt.x, pt.y);
    await page.waitForFunction(() => window.__atlas.human.compare.a?.c?.a3 === 'TUR' && window.__atlas.human.compare.b?.c?.a3 === 'DEU', null, { timeout: 10000 });
    await page.waitForFunction(() => window.__atlas.human.arc.active, null, { timeout: 5000 });
    await page.waitForFunction(climateRowsReady, null, { timeout: 40000 });
    await wait(1500);
    return page.evaluate(() => ({ a: window.__atlas.human.compare.a.c.a3, b: window.__atlas.human.compare.b.c.a3 }));
  });

  // 6. Submarine cables over the Indian Ocean / Red Sea, select 2Africa
  await runScenario('cables', async (page) => {
    await page.goto(`${BASE}/?human=cables&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.human.status.cables === 'ready', null, { timeout: 30000 });
    await settleCamera(page, 18, 50, 2.6);
    const id = await page.evaluate(() => {
      const a = window.__atlas;
      const c = a.human.cables.cables.find((x) => x.id === '2africa');
      a.select(a.human.cables.cablePick(c), false);
      return c.id;
    });
    await page.waitForFunction(() => document.querySelector('.panel .hd-landings li'), null, { timeout: 30000 });
    return page.evaluate((id) => ({ id, stats: [...document.querySelectorAll('.panel .clim-stat')].map((e) => e.textContent), landings: document.querySelectorAll('.panel .hd-landings li').length }), id);
  });

  // 7. Trade corridors + click the Hormuz beacon (real mouse)
  await runScenario('trade-hormuz', async (page) => {
    await page.goto(`${BASE}/?human=trade&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.human.status.trade === 'ready', null, { timeout: 30000 });
    await settleCamera(page, 20, 60, 2.4);
    await page.evaluate(() => window.__atlas.sats.setVisible(false));
    const pt = await page.evaluate(() => {
      const a = window.__atlas;
      const v = a.human.trade.chokePick(a.human.trade.chokepoints.find((c) => c.id === 'hormuz')).world().project(a.R.camera);
      return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
    });
    await page.mouse.click(pt.x, pt.y);
    await page.waitForFunction(() => window.__atlas.selection?.id === 'choke:hormuz', null, { timeout: 10000 });
    await settleCamera(page, 20, 60, 2.4);
    return page.evaluate(() => ({ stats: [...document.querySelectorAll('.panel .clim-stat')].map((e) => e.textContent) }));
  });

  // 8. Cities & megacities + political map, East Asia; World tab
  await runScenario('cities-world-tab', async (page) => {
    await page.goto(`${BASE}/?human=political,cities&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.human.status.cities === 'ready' && window.__atlas.human.political.status === 'ready', null, { timeout: 30000 });
    await page.click('.panel .tabs button[data-tab="world"]');
    await page.waitForFunction(() => document.querySelector('.panel .hd-rank-row'), null, { timeout: 40000 });
    await settleCamera(page, 30, 112, 2.3);
    await wait(800);
    return page.evaluate(() => ({
      rank: [...document.querySelectorAll('.panel .hd-rank-row')].slice(0, 5).map((e) => e.textContent),
      cityLabels: document.querySelectorAll('.label.city-lbl').length,
      countryLabels: document.querySelectorAll('.label.ctry-lbl').length,
    }));
  });

  // 9. Caucasus close-up in AZ: cities + political map
  await runScenario('caucasus-az', async (page) => {
    await page.goto(`${BASE}/?human=political,cities&lang=az&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.human.status.cities === 'ready' && window.__atlas.human.political.status === 'ready', null, { timeout: 30000 });
    await settleCamera(page, 41.2, 45.5, 1.22);
    await wait(800);
    return page.evaluate(() => ({ cityLabels: [...document.querySelectorAll('.label.city-lbl')].map((e) => e.textContent) }));
  });
} finally {
  await browser.close();
  server.stop();
}

writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log('SHOTS_DIR:', outDir);
console.log(JSON.stringify(report, null, 2));
const failed = Object.entries(report).filter(([, v]) => v.fail || (v.errors && v.errors.length));
if (failed.length) {
  console.error('FAILURES:', failed.map(([k]) => k));
  process.exit(1);
}
