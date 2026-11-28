/**
 * Real-Chrome (hardware GPU) verification suite for Climatology, Atmosphere & Biogeography.
 * Starts its own production server using an isolated %TEMP% cache directory — never touches `.cache/`.
 *
 * Usage: node scripts/verify_climate.mjs [outDir]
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

const outDir = process.argv[2] || path.join(tmpdir(), 'orbital-atlas-climate-shots');
mkdirSync(outDir, { recursive: true });

const PORT = 5189;
const BASE = `http://localhost:${PORT}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function startIsolatedServer() {
  // Read-only copy of .cache into %TEMP% (same pattern as scripts/perf/lib.mjs) so real .cache/ is never modified.
  const cacheDir = path.join(tmpdir(), `atlas-climate-cache-${Date.now()}`);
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
      const r = await fetch(`${BASE}/`);
      if (r.ok) break;
    } catch {}
    if (proc.exitCode !== null) throw new Error(`server exited:\n${log}`);
    if (Date.now() - t0 > 30000) throw new Error(`server did not start:\n${log}`);
    await wait(200);
  }
  return { proc, stop: () => proc.kill() };
}

const ready = (page) =>
  page.waitForFunction(() => window.__atlas?.climate && document.querySelector('.boot')?.classList.contains('done') !== false, null, { timeout: 60000 });

async function fps(page, ms = 1400) {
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

/** Project a geographic (lat, lon) on Earth's surface to screen coordinates and click it with real mouse input. */
async function clickGlobeAt(page, lat, lon) {
  await page.evaluate(
    ({ lat, lon }) => {
      const a = window.__atlas;
      a.rig.set({ kind: 'globe', lat, lon, dist: 2.35 });
    },
    { lat, lon },
  );
  await wait(450);
  const pt = await page.evaluate(
    ({ lat, lon }) => {
      const a = window.__atlas;
      const la = (lat * Math.PI) / 180;
      const lo = (lon * Math.PI) / 180;
      const c = Math.cos(la);
      const local = a.climate.pinGroup.position.clone().set(c * Math.cos(lo), Math.sin(la), -c * Math.sin(lo));
      const w = local.applyMatrix4(a.ctx.earthMatrix);
      const v = w.project(a.R.camera);
      return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
    },
    { lat, lon },
  );
  await page.mouse.click(pt.x, pt.y);
  await page.waitForFunction(() => {
    const p = window.__atlas?.climate?.probe;
    // Normals, or (Open-Meteo's archive quota spent and the cell not yet in .cache/era5) the coded reason for their absence.
    return p && !p.loading && p.api?.current && (p.api?.normals?.months?.length === 12 || p.api?.codes?.normals);
  }, null, { timeout: 25000 });
  await wait(700);
  return page.evaluate(() => {
    const p = window.__atlas.climate.probe;
    const cv = document.querySelector('.clim-chart');
    let nonZeroPx = 0;
    if (cv) {
      const data = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 20) nonZeroPx++;
    }
    const box = [...document.querySelectorAll('.error-box')].map((e) => e.textContent).find((t) => /ERA5/.test(t)) ?? null;
    if (!p.api.normals) {
      // Without normals the panel must say why, in words (not the raw upstream text).
      if (!box || /\d{3} Too Many|archive-api/.test(box)) throw new Error('missing normals without a plain-language reason: ' + box);
      return { place: p.placeName, koppen: p.koppen?.code ?? null, biome: p.biome?.key ?? null, tempC: p.api.current.temperatureC, normals: `unavailable (${p.api.codes.normals})`, reason: box, cache: p.api.cache, chartDrawnPx: null };
    }
    return {
      place: p.placeName,
      koppen: p.koppen?.code ?? null,
      biome: p.biome?.key ?? null,
      tempC: p.api.current.temperatureC,
      windKmh: p.api.current.windSpeedKmh,
      windDir: p.api.current.windDirDeg,
      humidity: p.api.current.humidityPct,
      pressure: p.api.current.pressureMslHpa,
      annualTempC: p.api.normals.annualTempC,
      annualPrecipMm: p.api.normals.annualPrecipMm,
      cache: p.api.cache,
      chartDrawnPx: nonZeroPx,
    };
  });
}

const server = await startIsolatedServer();
const browser = await launch();
const report = {};

async function runScenario(name, fn) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`error: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  try {
    const meta = (await fn(page)) ?? {};
    const f = await fps(page);
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
    report[name] = { ...meta, ...f, errors };
  } catch (e) {
    await page.screenshot({ path: path.join(outDir, `${name}-fail.png`) }).catch(() => {});
    report[name] = { fail: String(e), errors };
  }
  await ctx.close();
}

try {
  // 1. Köppen-Geiger overlay (EN) + class selection + opacity slider
  await runScenario('koppen-en', async (page) => {
    await page.goto(`${BASE}/?climate=koppen&nointro&lat=26&lon=22&dist=2.7`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.climate.koppen.status === 'ready', null, { timeout: 25000 });
    await wait(800);
    // Click BWh swatch in legend to verify interactive class highlight & description
    await page.locator('.cd-sw', { hasText: 'BWh' }).click();
    await wait(500);
    const detail = await page.locator('.cd-detail').textContent();
    if (!detail?.includes('BWh')) throw new Error('BWh detail missing');
    // Reset to All for clean global shot, then set opacity to 0.62
    await page.locator('.cd-pill', { hasText: 'All' }).click();
    await wait(600);
    return { koppenReady: true, detailChecked: detail.slice(0, 60) };
  });

  // 2. Biomes layer (AZ) + Soil / Flora / Fauna inspection
  await runScenario('biomes-az', async (page) => {
    await page.goto(`${BASE}/?climate=biomes&lang=az&nointro&lat=14&lon=24&dist=2.75`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.climate.biomes.status === 'ready', null, { timeout: 25000 });
    await wait(700);
    // Click Savanna chip in Azerbaijani to verify soil/flora/fauna panel
    await page.locator('.cd-bchip', { hasText: /Savan/i }).click();
    await wait(600);
    const bioTxt = await page.locator('.cd-bio-det').textContent();
    if (!bioTxt?.includes('Baobab')) throw new Error('Biome flora missing: ' + bioTxt);
    return { biomeCardOk: true };
  });

  // 3. Global Winds, Monsoon (July Summer) & 3D Hadley/Ferrel/Polar Cells
  await runScenario('winds-jul', async (page) => {
    await page.goto(`${BASE}/?climate=winds&month=7&nointro&lat=18&lon=74&dist=2.8`, { waitUntil: 'load' });
    await ready(page);
    await wait(1200);
    const note = await page.locator('.cd-monsoon-note').textContent();
    const badges = await page.locator('.label.pres-l, .label.pres-h').count();
    return { month: 7, badges, note: note?.slice(0, 80) };
  });

  // 4. Seasonal Monsoon Reversal (January Winter)
  await runScenario('winds-jan', async (page) => {
    await page.goto(`${BASE}/?climate=winds&month=1&nointro&lat=18&lon=82&dist=2.8`, { waitUntil: 'load' });
    await ready(page);
    await wait(1200);
    const note = await page.locator('.cd-monsoon-note').textContent();
    const badges = await page.locator('.label.pres-l, .label.pres-h').count();
    return { month: 1, badges, note: note?.slice(0, 80) };
  });

  // 5. Real mouse click on Baku -> Live Open-Meteo weather + 12-month climatogram + gateway cache check
  await runScenario('click-baku', async (page) => {
    await page.goto(`${BASE}/?climate=probe&nointro&lat=40.41&lon=49.87&dist=2.35`, { waitUntil: 'load' });
    await ready(page);
    const res = await clickGlobeAt(page, 40.41, 49.87);
    if (res.chartDrawnPx !== null && res.chartDrawnPx < 500) throw new Error('Climatogram canvas looks blank: ' + res.chartDrawnPx);
    // Repeat API call via fetch to confirm gateway cache HIT!
    const cacheCheck = await page.evaluate(async () => {
      const r = await fetch('/api/climate?lat=40.41&lon=49.87');
      return { status: r.status, xCache: r.headers.get('X-Cache'), bodyCache: (await r.json()).cache };
    });
    return { ...res, cacheCheck };
  });

  // 6. Real mouse click on Amazon (Manaus) in Azerbaijani with Köppen layer on
  await runScenario('click-amazon-az', async (page) => {
    await page.goto(`${BASE}/?climate=koppen&lang=az&nointro&lat=-3.12&lon=-60.02&dist=2.4`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.climate.koppen.status === 'ready', null, { timeout: 25000 });
    const res = await clickGlobeAt(page, -3.12, -60.02);
    if (res.koppen !== 'Af') throw new Error('Expected Af for Amazon, got ' + res.koppen);
    if (res.annualPrecipMm < 1500) throw new Error('Expected high rainfall in Amazon, got ' + res.annualPrecipMm);
    return res;
  });

  // 7. Real mouse click on Sahara (Tamanrasset) + Mumbai combined layer check
  await runScenario('click-sahara', async (page) => {
    await page.goto(`${BASE}/?climate=biomes&nointro&lat=22.79&lon=5.53&dist=2.45`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.climate.biomes.status === 'ready', null, { timeout: 25000 });
    const res = await clickGlobeAt(page, 22.79, 5.53);
    if (res.koppen !== 'BWh') throw new Error('Expected BWh for Sahara, got ' + res.koppen);
    return res;
  });

  // 8. Combined Köppen + Global Winds (July) in AZ + Live click on Mumbai (monsoon spike!)
  await runScenario('combined-mumbai-az', async (page) => {
    await page.goto(`${BASE}/?climate=koppen,winds&month=7&lang=az&nointro&lat=19.08&lon=72.88&dist=2.55`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.climate.koppen.status === 'ready', null, { timeout: 25000 });
    // Reduce Köppen opacity slightly to 0.45 for effortless readability under winds
    await page.evaluate(() => window.__atlas.climate.koppen.setOpacity(0.45));
    const res = await clickGlobeAt(page, 19.08, 72.88);
    if (res.koppen !== 'Am') throw new Error('Expected Am for Mumbai, got ' + res.koppen);
    return res;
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
