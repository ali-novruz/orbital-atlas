// Full-load + leak probe: every layer on (15.8k satellites, ~9.7k aircraft, 3D relief, NASA 3D models, quakes,
// plates, aurora, clouds) in four camera scenarios, then repeated layer / view / feature cycles to catch WebGL and
// JS heap leaks. Uncapped frame rate (vsync off) so the numbers show headroom, not the 60 Hz cap.
// usage: node scripts/perf/load.mjs [label] [cycles=6]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { glMemInit } from './glmem.mjs';
import { sleep, startServer, watchErrors } from './lib.mjs';

const label = process.argv[2] ?? 'run';
const CYCLES = Number(process.argv[3] ?? 6);
const PORT = 5195;
const out = { label, scenarios: {}, cycles: [], errors: [] };

const server = await startServer(PORT, { pinAircraft: true });
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
});
try {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  const cdp = await ctx.newCDPSession(page);
  await page.addInitScript(glMemInit);
  await page.goto(`http://localhost:${PORT}/?nointro&t=${server.aircraftT}`);
  // Baseline builds have no progressive upgrade (no 'atlas:full-res' mark): there, __atlas alone means fully loaded.
  await page.waitForFunction(() => window.__atlas && (performance.getEntriesByName('atlas:full-res').length > 0 || window.__atlas.upgradeAssets === undefined), null, { timeout: 120000 });
  await page.waitForFunction(() => window.__atlas.sats.ready && window.__atlas.quakes.visible, null, { timeout: 120000 });

  // GPU process id → Windows "GPU Process Memory" counters (dedicated + shared, bytes).
  const bcdp = await browser.newBrowserCDPSession();
  const gpuPid = (await bcdp.send('SystemInfo.getProcessInfo')).processInfo.find((p) => p.type === 'GPU')?.id;
  const winGpuMB = () => {
    if (!gpuPid) return null;
    try {
      const ps = `$c = Get-Counter -Counter '\\GPU Process Memory(pid_${gpuPid}_*)\\Dedicated Usage','\\GPU Process Memory(pid_${gpuPid}_*)\\Shared Usage' -ErrorAction Stop; $d=0;$s=0; foreach($x in $c.CounterSamples){ if($x.Path -like '*dedicated*'){$d+=$x.CookedValue}else{$s+=$x.CookedValue} }; "$d $s"`;
      const [d, s] = execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).trim().split(/\s+/).map(Number);
      return { dedicatedMB: Math.round(d / 1048576), sharedMB: Math.round(s / 1048576) };
    } catch (e) {
      return { error: String(e.message).slice(0, 120) };
    }
  };
  const key = async (k) => {
    await page.keyboard.press(k);
    await sleep(120);
  };
  const layerState = () =>
    page.evaluate(() => {
      const a = window.__atlas;
      return { sats: a.sats.visible, quakes: a.quakes.visible, plates: a.tectonics.visible, events: a.events.visible, aurora: a.aurora.visible, launches: a.launches.visible, aircraft: a.aircraft.visible, aircraftRows: a.aircraft.rows.length, clouds: a.earth.cloudsOn, near: a.cis.visible };
    });
  const allOn = async () => {
    // Keys 1–8 toggle satellites, quakes, plates, events, aurora, launches, aircraft, clouds (the real UI path).
    const want = { sats: '1', quakes: '2', plates: '3', events: '4', aurora: '5', launches: '6', aircraft: '7', clouds: '8' };
    const s = await layerState();
    for (const [k, code] of Object.entries(want)) if (!s[k]) await key(code);
    await page.waitForFunction(() => window.__atlas.aircraft.rows.length > 5000, null, { timeout: 90000 });
    return layerState();
  };
  const sample = async (seconds) => {
    const r = await page.evaluate(async (ms) => {
      const R = window.__atlas.R.renderer;
      const ts = [];
      let calls = 0;
      let tris = 0;
      await new Promise((res) => {
        const t0 = performance.now();
        const f = (t) => {
          ts.push(t);
          calls = Math.max(calls, R.info.render.calls);
          tris = Math.max(tris, R.info.render.triangles + R.info.render.points + R.info.render.lines);
          if (t - t0 < ms) requestAnimationFrame(f);
          else res();
        };
        requestAnimationFrame(f);
      });
      const d = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b);
      const q = (p) => +d[Math.min(d.length - 1, Math.floor(p * d.length))].toFixed(2);
      return {
        fps: Math.round((d.length / (ts[ts.length - 1] - ts[0])) * 1000),
        frameMsP50: q(0.5),
        frameMsP95: q(0.95),
        frameMsMax: q(1),
        drawCalls: calls,
        primitives: tris,
        programs: R.info.programs.length,
        threeGeometries: R.info.memory.geometries,
        threeTextures: R.info.memory.textures,
        jsHeapMB: Math.round(performance.memory.usedJSHeapSize / 1048576),
        gl: window.__glmem(),
      };
    }, seconds * 1000);
    r.winGpu = winGpuMB();
    return r;
  };
  const gc = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    await sleep(300);
  };

  // ---- full-load scenarios ----
  out.layers = await allOn();
  console.log('layers', JSON.stringify(out.layers));
  const scen = {
    global: () => window.__atlas.rig.flyTo({ kind: 'globe', lat: 25, lon: 40, dist: 3.2 }, 0.1),
    himalaya: () => window.__atlas.rig.flyTo({ kind: 'globe', lat: 28.5, lon: 86.5, dist: 1.04 }, 0.1),
    issFollow: () => {
      const a = window.__atlas;
      const i = a.sats.indexOf(25544);
      a.select(a.satPick(i));
      a.toggleFollow(a.satPick(i));
    },
    nearSpace: () => window.__atlas.flyNearSpace(900, 0.1),
  };
  for (const [name, fn] of Object.entries(scen)) {
    await page.evaluate(`(${fn.toString()})()`);
    await sleep(name === 'issFollow' ? 7000 : 3000);
    if (name === 'issFollow') {
      await page.waitForFunction(() => window.__atlas.spacecraft.group.children.some((c) => c.visible), null, { timeout: 30000 });
    }
    out.scenarios[name] = await sample(6);
    console.log(name, JSON.stringify(out.scenarios[name]));
    if (name === 'issFollow') await page.evaluate(() => (window.__atlas.following = null, window.__atlas.select(null)));
  }
  await page.screenshot({ path: fileURLToPath(new URL(`../../reports/perf/load-${label}.png`, import.meta.url)) });

  // ---- leak cycles: layers off/on, sky view, near space, ISS 3D follow, broadcast, snapshot ----
  const home = () => page.evaluate(() => window.__atlas.rig.flyTo({ kind: 'globe', lat: 25, lon: 40, dist: 3.2 }, 0.1));
  for (let c = 0; c < CYCLES; c++) {
    for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '0']) await key(k); // all off (+ near space on)
    for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '0']) await key(k); // all back on (near space off)
    await page.evaluate(() => {
      const a = window.__atlas;
      a.setPlace({ name: null, sub: null, lat: 40.4, lon: 49.87, elevM: 0, timezone: null, source: 'click' }, false);
      a.enterSky(180, 30, 0.01);
    });
    await sleep(2500);
    await page.evaluate(() => window.__atlas.exitSky(false));
    await sleep(800);
    await page.evaluate(() => window.__atlas.flyNearSpace(900, 0.1));
    await sleep(2000);
    await home();
    await page.evaluate(() => {
      const a = window.__atlas;
      a.toggleFollow(a.satPick(a.sats.indexOf(25544)));
    });
    await sleep(4500);
    await page.evaluate(() => {
      const a = window.__atlas;
      a.toggleFollow(a.following);
    });
    await sleep(1500);
    await page.evaluate(() => window.__atlas.startBroadcast());
    await sleep(3000);
    await key('Escape');
    await sleep(800);
    const dl = page.waitForEvent('download', { timeout: 30000 });
    await key('p'); // poster capture (high-res render targets)
    await (await dl).path();
    await key('Escape');
    await home();
    await sleep(2500);
    await gc();
    const s = await sample(2);
    out.cycles.push(s);
    console.log(`cycle ${c + 1}`, JSON.stringify({ gl: s.gl, jsHeapMB: s.jsHeapMB, geo: s.threeGeometries, tex: s.threeTextures, programs: s.programs, winGpu: s.winGpu }));
  }
  out.errors = errors;
  out.layersAfter = await layerState();
} finally {
  await browser.close();
  server.stop();
}
mkdirSync(new URL('../../reports/perf/', import.meta.url), { recursive: true });
writeFileSync(new URL(`../../reports/perf/load-${label}.json`, import.meta.url), JSON.stringify(out, null, 2));
console.log('errors', JSON.stringify(out.errors));
