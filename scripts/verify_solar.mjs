/**
 * Solar System mode — real-Chrome verification (AZ & EN, desktop & phone).
 *
 *  1. Lazy loading: an Earth boot requests no solar chunk, no solar CSS and no /assets/solar/ map.
 *  2. Mode button → the Solar System opens with all 25 bodies placed; overview screenshot; zero console errors.
 *     Orientation is real: the Moon's sub-Earth point matches astronomy-engine's libration, Earth's sub-solar point
 *     matches the Sun's RA − GAST / declination.
 *  3. Click Saturn in the index → cinematic flight, 4K map + ring strip loaded, ?mode=solar&body=saturn; close-up.
 *  4. True scale: smooth blend to s = 1, ?scale=real, screenshot; back to visual.
 *  5. Shareable URL: ?mode=solar&body=saturn&lang=az opens straight on Saturn (AZ labels); Back / Forward.
 *  6. Memory: 8 Earth ↔ Solar round trips. Every trip destroys the solar WebGL context (isContextLost), leaves one
 *     canvas, no labels and no textures behind; JS heap after GC and the Earth renderer's GPU object counts must
 *     stay flat. Results drawn into the page and captured as a screenshot.
 *  7. Phone 390×844 (touch): AZ overview, EN Saturn.
 *
 * Runs the production build (dist/) on an isolated copy of .cache/ (never writes the repo's .cache/).
 * Usage: node scripts/verify_solar.mjs [outDir]      SOLAR_BASE=http://127.0.0.1:5173 to use a running server.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as A from 'astronomy-engine';
import sharp from 'sharp';
import { launch, sleep, startServer, watchErrors } from './perf/lib.mjs';

const outDir = process.argv[2] || 'shots/solar';
mkdirSync(outDir, { recursive: true });
const PORT = 5197;
let failed = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

// The solar chunk / CSS as emitted by the build (dist/.vite/manifest.json).
const manifest = JSON.parse(readFileSync('dist/.vite/manifest.json', 'utf8'));
const solarEntry = manifest['src/solar/mode.ts'];
if (!solarEntry) throw new Error('src/solar/mode.ts is not a chunk in dist/.vite/manifest.json — is it still a dynamic import?');
const solarFiles = [solarEntry.file, ...(solarEntry.css ?? [])].map((f) => `/${f}`);
const isSolarReq = (u) => u.includes('/assets/solar/') || solarFiles.some((f) => u.endsWith(f));

const server = process.env.SOLAR_BASE ? null : await startServer(PORT);
const BASE = process.env.SOLAR_BASE || `http://localhost:${PORT}`;
const browser = await launch();

async function imageStats(file) {
  const { channels } = await sharp(file).stats();
  const mean = channels.slice(0, 3).reduce((a, c) => a + c.mean, 0) / 3;
  const sd = channels.slice(0, 3).reduce((a, c) => a + c.stdev, 0) / 3;
  return { mean, sd };
}
const waitSolar = (page) => page.waitForFunction(() => !!(window.__atlas?.solar && window.__solar), null, { timeout: 60000 });
const flightDone = (page, id) =>
  page.waitForFunction((id) => {
    const s = window.__solar?.stats();
    return s && s.focus === id && window.__solar.scene && !window.__solar.scene.flight;
  }, id, { timeout: 20000 });
async function heapMB(cdp) {
  await cdp.send('HeapProfiler.collectGarbage');
  await sleep(300);
  await cdp.send('HeapProfiler.collectGarbage');
  const { metrics } = await cdp.send('Performance.getMetrics');
  return metrics.find((m) => m.name === 'JSHeapUsedSize').value / 1048576;
}

try {
  // ------------------------------------------------------------ desktop EN
  {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    const reqs = [];
    page.on('request', (r) => reqs.push(r.url()));
    await page.goto(`${BASE}/?lang=en&nointro`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__atlas && document.querySelector('.boot') === null, null, { timeout: 60000 });
    await sleep(2500);
    const early = reqs.filter(isSolarReq);
    check('Earth boot loads no Solar System code, CSS or maps', early.length === 0, early.length ? early.join(', ') : `${reqs.length} requests, solar chunk = ${solarFiles.join(' + ')}`);
    const btn = page.locator('[data-mode-btn="solar"]');
    check('Mode switch has a "Solar System" button (EN)', (await btn.innerText()).trim() === 'Solar System');

    // 2. open
    const t0 = Date.now();
    await btn.click();
    await waitSolar(page);
    const openMs = Date.now() - t0;
    await sleep(3500);
    const st = await page.evaluate(() => window.__solar.stats());
    const placed = await page.evaluate(() =>
      [...window.__solar.scene.nodes.values()].filter((n) => [n.world.x, n.world.y, n.world.z, n.relKm.length()].every(Number.isFinite) && (n.def.id === 'sun' || n.relKm.length() > 0)).length,
    );
    check('Solar System opens from Earth in one click', true, `${openMs} ms to first solar frame`);
    const inView = Object.values(st.screen).filter((b) => b.on).length;
    check('All 25 bodies placed at real positions', placed === 25, `${placed} / 25 positioned, ${inView} inside the overview frame`);
    const planetIds = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
    const unlabelled = planetIds.filter((id) => !st.screen[id].label);
    check('All 8 planets labelled in the overview', unlabelled.length === 0, unlabelled.length ? `missing: ${unlabelled.map((id) => `${id} @${st.screen[id].x.toFixed(0)},${st.screen[id].y.toFixed(0)}`).join(', ')}` : '8 / 8');
    check('URL says ?mode=solar', new URL(page.url()).searchParams.get('mode') === 'solar', page.url());
    const earthCanvasHidden = await page.evaluate(() => getComputedStyle(document.getElementById('scene')).visibility === 'hidden');
    check('Earth canvas hidden and its loop parked while Solar System runs', earthCanvasHidden && (await page.evaluate(() => window.__atlas.loopParked)));
    // orientation: sub-Earth point on the Moon, sub-solar point on the Earth, read from the scene's body frames
    const orient = await page.evaluate(() => {
      const sc = window.__solar.scene;
      const sub = (id, d) => {
        const n = sc.nodes.get(id);
        const e = n.tiltM.elements;
        const dot = (a, i) => a[0] * e[i] + a[1] * e[i + 1] + a[2] * e[i + 2];
        const l = [dot(d, 0), dot(d, 4), dot(d, 8)];
        const lon = ((((Math.atan2(-l[2], l[0]) - n.spin) * 180) / Math.PI + 540) % 360) - 180;
        return { lon, lat: (Math.asin(l[1] / Math.hypot(...l)) * 180) / Math.PI };
      };
      const m = sc.nodes.get('moon').relKm;
      const e = sc.nodes.get('earth').relKm;
      return { t: sc.simMs, moon: sub('moon', [-m.x, -m.y, -m.z]), earth: sub('earth', [-e.x, -e.y, -e.z]) };
    });
    {
      const at = A.MakeTime(new Date(orient.t));
      const lib = A.Libration(at);
      const eq = A.Equator(A.Body.Sun, at, new A.Observer(0, 0, 0), true, true);
      const ssLon = ((((eq.ra - A.SiderealTime(at)) * 15) + 540) % 360) - 180;
      const dl = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
      const moonErr = Math.max(dl(orient.moon.lon, lib.elon), Math.abs(orient.moon.lat - lib.elat));
      const earthErr = Math.max(dl(orient.earth.lon, ssLon), Math.abs(orient.earth.lat - eq.dec));
      check("Moon shows Earth its real face (sub-Earth point vs libration < 0.5°)", moonErr < 0.5, `scene ${orient.moon.lon.toFixed(2)}°, ${orient.moon.lat.toFixed(2)}° vs ${lib.elon.toFixed(2)}°, ${lib.elat.toFixed(2)}°`);
      check("Earth's day side is real (sub-solar point < 1°)", earthErr < 1, `scene ${orient.earth.lon.toFixed(2)}°, ${orient.earth.lat.toFixed(2)}° vs ${ssLon.toFixed(2)}°, ${eq.dec.toFixed(2)}°`);
    }
    await page.screenshot({ path: path.join(outDir, 'en-desktop-overview.png') });
    const ov = await imageStats(path.join(outDir, 'en-desktop-overview.png'));
    check('Overview frame is rendered (not blank)', ov.sd > 8, `mean ${ov.mean.toFixed(1)}, sd ${ov.sd.toFixed(1)}`);

    // 2b. Belts, Comets, 9 Probes, Sun SDO, Heliopause & 60fps performance (EN)
    await page.waitForFunction(
      () => {
        const s = window.__solar?.stats();
        return s?.belts?.loaded && s?.probes?.voyager1?.inCoverage && Object.keys(s?.comets || {}).length >= 3;
      },
      null,
      { timeout: 60000 },
    );
    const fullSt = await page.evaluate(() => window.__solar.stats());
    const beltTotal = fullSt.belts.counts.mainBelt + fullSt.belts.counts.trojans + fullSt.belts.counts.kuiper;
    check(
      'GPU-instanced belts loaded from JPL SBDB (Main Belt + Trojans + Kuiper)',
      fullSt.belts.loaded && fullSt.belts.counts.mainBelt >= 2000 && fullSt.belts.counts.trojans >= 750 && fullSt.belts.counts.kuiper >= 1000,
      `MBA ${fullSt.belts.counts.mainBelt} + TJN ${fullSt.belts.counts.trojans} + KBO ${fullSt.belts.counts.kuiper} = ${beltTotal} objects`,
    );
    const probeIds = ['voyager1', 'voyager2', 'newhorizons', 'parker', 'juno', 'europaclipper', 'psyche', 'juice', 'jwst'];
    const probesOk = probeIds.filter((id) => fullSt.probes[id]?.inCoverage && fullSt.probes[id]?.traj > 20);
    check(
      'All 9 deep-space probes live from JPL Horizons with trajectories',
      probesOk.length === 9,
      `${probesOk.length} / 9 live (Voyager 1: ${fullSt.probes.voyager1?.au} AU, ${fullSt.probes.voyager1?.kms} km/s)`,
    );
    const cometCount = Object.keys(fullSt.comets).length;
    check(
      'Real comets loaded (1P/Halley, 2P/Encke, 67P + live JPL SBDB active comets)',
      cometCount >= 4 && !!fullSt.comets['comet-1p'] && !!fullSt.comets['comet-2p'] && !!fullSt.comets['comet-67p'],
      `${cometCount} comets active`,
    );

    // Measure sustained 60fps smoothness while belts + comets + probes + corona render
    const perf = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const deltas = [];
          let prev = performance.now();
          const end = prev + 1800;
          const step = (now) => {
            deltas.push(now - prev);
            prev = now;
            if (now < end) requestAnimationFrame(step);
            else {
              const sorted = [...deltas].sort((a, b) => a - b);
              const med = sorted[Math.floor(sorted.length / 2)] || 16.67;
              resolve({ frames: deltas.length, medianMs: med, fps: 1000 / med });
            }
          };
          requestAnimationFrame(step);
        }),
    );
    check('60fps performance with all new layers active', perf.fps >= 55, `${perf.fps.toFixed(1)} fps median (${perf.medianMs.toFixed(2)} ms/frame over ${perf.frames} frames)`);

    // Kuiper Belt wide view (EN)
    await page.locator('.solar-vpill[data-view="kuiper"]').click();
    await flightDone(page, 'system');
    await sleep(900);
    await page.screenshot({ path: path.join(outDir, 'en-desktop-belts-kuiper.png') });

    // Comet with real anti-solar ion & dust tail (2P/Encke — diving toward perihelion!)
    await page.locator('.solar-rail [data-body="comet-2p"]').click();
    await flightDone(page, 'comet-2p');
    await sleep(900);
    const cometCheck = await page.evaluate(() => {
      const cv = window.__solar.scene.cometNodes.get('comet-2p');
      if (!cv) return null;
      const e = cv.ionTail.matrix.elements;
      const tx = e[0], ty = e[1], tz = e[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      const wl = cv.world.length() || 1;
      const dotAntiSun = (tx * cv.world.x + ty * cv.world.y + tz * cv.world.z) / (tl * wl);
      return { tailVisible: cv.ionTail.visible && cv.dustTail.visible, dotAntiSun, activity: cv.activity, title: document.querySelector('.solar-dossier .title')?.textContent };
    });
    check(
      'Comet 2P/Encke ion & dust tails point strictly away from the Sun',
      cometCheck?.tailVisible && cometCheck.dotAntiSun > 0.99,
      `dot(tail, antiSun) = ${cometCheck?.dotAntiSun?.toFixed(4)}, activity ${cometCheck?.activity?.toFixed(2)}`,
    );
    await page.screenshot({ path: path.join(outDir, 'en-desktop-comet-tail.png') });

    // Voyager 1 dossier + NASA GLB model + live AU / light-time / speed (EN)
    await page.locator('.solar-rail [data-body="voyager1"]').click();
    await flightDone(page, 'voyager1');
    await page.waitForFunction(() => window.__solar.stats().probes.voyager1.glb === 'ready', null, { timeout: 15000 }).catch(() => {});
    await sleep(1000);
    const v1 = await page.evaluate(() => {
      const s = window.__solar.stats();
      const txt = document.querySelector('.solar-dossier')?.textContent || '';
      return { au: s.probes.voyager1.au, kms: s.probes.voyager1.kms, glb: s.probes.voyager1.glb, helioA: s.heliosphereAlpha, hasAu: /AU/.test(txt), hasMin: /min/.test(txt), hasKms: /km\/s/.test(txt) };
    });
    check(
      'Voyager 1 dossier (EN): real AU, light-time (min), speed, NASA GLB model',
      v1.au > 150 && v1.kms > 10 && v1.hasAu && v1.hasMin && v1.hasKms && v1.glb === 'ready',
      `${v1.au} AU, ${v1.kms} km/s, GLB ${v1.glb}, heliosphere alpha ${v1.helioA.toFixed(2)}`,
    );
    await page.screenshot({ path: path.join(outDir, 'en-desktop-voyager1.png') });

    // Heliopause / Heliosphere boundary view (EN)
    await page.locator('.solar-vpill[data-view="heliosphere"]').click();
    await flightDone(page, 'system');
    await sleep(1000);
    const helioAlphaEn = await page.evaluate(() => window.__solar.stats().heliosphereAlpha);
    check('Heliopause (Heliosphere boundary) visible when zoomed out', helioAlphaEn > 0.5, `alpha ${helioAlphaEn.toFixed(2)}`);
    await page.screenshot({ path: path.join(outDir, 'en-desktop-heliopause.png') });

    // Sun live plasma/corona + NASA SDO AIA 171 Å live imagery (EN)
    await page.locator('.solar-rail [data-body="sun"]').click();
    await flightDone(page, 'sun');
    await page.locator('.solar-sdo-btn[data-sdo="0171"]').click();
    await page.waitForFunction(() => window.__solar.scene.nodes.get('sun').mat.uniforms.hasSdo.value === 1, null, { timeout: 15000 }).catch(() => {});
    await sleep(1000);
    const sdoOk = await page.evaluate(() => window.__solar.scene.nodes.get('sun').mat.uniforms.hasSdo.value === 1);
    check('Sun live plasma/corona shader + live NASA SDO AIA 171 Å projection', sdoOk);
    await page.screenshot({ path: path.join(outDir, 'en-desktop-sun-sdo.png') });
    await page.locator('.solar-sdo-btn[data-sdo="photo"]').click();
    await sleep(300);

    // 3. Saturn close-up via the body index
    await page.locator('.solar-rail [data-body="saturn"]').click();
    await flightDone(page, 'saturn');
    await sleep(1500);
    const sat = await page.evaluate(() => window.__solar.stats());
    check('Click Saturn → flight lands on Saturn', sat.focus === 'saturn', `rpx ${sat.screen.saturn.rpx.toFixed(0)}`);
    check('Saturn ring strip loaded (ring visible)', await page.evaluate(() => window.__solar.scene.nodes.get('saturn').ring.visible));
    check('URL is shareable: body=saturn', new URL(page.url()).searchParams.get('body') === 'saturn', page.url());
    check('Dossier shows Saturn with live distance', await page.evaluate(() => !document.querySelector('.solar-dossier').hidden && document.querySelector('.solar-dossier .title').textContent === 'Saturn' && /AU/.test(document.querySelector('.solar-dossier .dl dd').textContent)));
    await page.screenshot({ path: path.join(outDir, 'en-desktop-saturn.png') });
    const ss = await imageStats(path.join(outDir, 'en-desktop-saturn.png'));
    check('Saturn close-up is rendered', ss.mean > 6 && ss.sd > 10, `mean ${ss.mean.toFixed(1)}, sd ${ss.sd.toFixed(1)}`);
    // ring close-up: wheel in over the planet until it is a big disc → the 4K map streams in
    const sp = sat.screen.saturn;
    await page.mouse.move(sp.x, sp.y);
    for (let k = 0; k < 30 && (await page.evaluate(() => window.__solar.stats().screen.saturn.rpx)) < 302; k++) {
      await page.mouse.wheel(0, -70);
      await sleep(120);
    }
    await page.waitForFunction(() => window.__solar.stats().screen.saturn.map === 'hi', null, { timeout: 20000 }).catch(() => {});
    await sleep(800);
    const satHi = await page.evaluate(() => window.__solar.stats().screen.saturn);
    check('Saturn close-up streams its 4K map', satHi.map === 'hi', `${satHi.map}, disc radius ${satHi.rpx.toFixed(0)} px`);
    const req0 = await page.evaluate(() => window.__solar.stats().tex.requested);
    await sleep(2000);
    const req1 = await page.evaluate(() => window.__solar.stats().tex.requested);
    check('Maps settle: no re-requests while the view holds still', req1 === req0, `${req0} → ${req1} map requests in 2 s`);
    await page.screenshot({ path: path.join(outDir, 'en-desktop-saturn-rings-closeup.png') });

    // 4. true scale
    await page.getByRole('button', { name: 'True scale' }).click();
    await page.waitForFunction(() => window.__solar.stats().s === 1, null, { timeout: 8000 });
    await sleep(800);
    check('True-scale blend reaches s = 1, URL scale=real', new URL(page.url()).searchParams.get('scale') === 'real', page.url());
    await page.screenshot({ path: path.join(outDir, 'en-desktop-saturn-true-scale.png') });
    await page.locator('.solar-rail [data-body="system"]').click();
    await flightDone(page, 'system');
    await sleep(800);
    await page.screenshot({ path: path.join(outDir, 'en-desktop-overview-true-scale.png') });
    await page.getByRole('button', { name: 'Visual' }).click();
    await page.waitForFunction(() => window.__solar.stats().s === 0, null, { timeout: 8000 });

    // 5b. Back / Forward inside the mode
    await page.locator('.solar-rail [data-body="jupiter"]').click();
    await flightDone(page, 'jupiter');
    await page.goBack();
    await flightDone(page, 'system');
    check('Browser Back returns to the previous solar view', (await page.evaluate(() => window.__solar.stats().focus)) === 'system');
    await page.goForward();
    await flightDone(page, 'jupiter');
    check('Browser Forward flies to Jupiter again', true);

    // 6. memory: Earth ↔ Solar round trips
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Performance.enable');
    const earthMem = () => page.evaluate(() => ({ ...window.__atlas.R.renderer.info.memory }));
    const trips = [];
    const baseCanvases = await page.evaluate(() => document.querySelectorAll('canvas').length - (window.__atlas.solar ? 1 : 0));
    const toEarth = async () => {
      await page.locator('[data-mode-btn="space"]').click();
      await page.waitForFunction(() => !window.__atlas.solar && !document.querySelector('.solar-stage'), null, { timeout: 10000 });
      await sleep(900);
    };
    const toSolar = async () => {
      await page.locator('[data-mode-btn="solar"]').click();
      await waitSolar(page);
      await page.evaluate(() => (window.__solarRefs ??= []).push(new WeakRef(window.__solar)));
      await page.locator('.solar-rail [data-body="saturn"]').click();
      await flightDone(page, 'saturn');
      await page.waitForFunction(() => window.__solar.stats().screen.saturn.map === 'hi', null, { timeout: 20000 }).catch(() => {});
      await sleep(600);
    };
    await toEarth();
    for (let i = 0; i < 8; i++) {
      await toSolar();
      const inSolar = await page.evaluate(() => {
        const s = window.__solar.stats();
        return { textures: s.textures, geometries: s.geometries, programs: s.programs };
      }).catch(() => null);
      const glRef = await page.evaluateHandle(() => window.__solar.scene.renderer.getContext());
      await toEarth();
      const lost = await glRef.evaluate((gl) => gl.isContextLost());
      await glRef.dispose();
      const heap = await heapMB(cdp);
      const em = await earthMem();
      const dom = await page.evaluate(() => ({ canvases: document.querySelectorAll('canvas').length, labels: document.querySelectorAll('.solar-lbl').length, ui: document.querySelectorAll('.solar-ui').length }));
      const td = await page.evaluate(() => window.__atlas.lastSolarTeardown);
      trips.push({ i: i + 1, heap, solarTextures: inSolar?.textures ?? null, solarGeoms: inSolar?.geometries ?? null, lost, earthTex: em.textures, earthGeo: em.geometries, ...dom, live: td?.contexts.live, texLoaded: td?.tex.loaded, texDisposed: td?.tex.disposed });
      console.log(`  trip ${i + 1}: heap ${heap.toFixed(1)} MB, solar ${inSolar?.textures} tex / ${inSolar?.geometries} geo, context lost ${lost}, earth ${em.textures} tex / ${em.geometries} geo, canvases ${dom.canvases}`);
    }
    const first = trips[1]; // after the first trip has warmed caches (chunk, fonts, shaders)
    const last = trips[trips.length - 1];
    check('Every solar WebGL context is released on exit', trips.every((t) => t.lost && t.live === 0), trips.map((t) => t.lost).join(','));
    check('Nothing of the solar scene left in the DOM after exit', trips.every((t) => t.labels === 0 && t.ui === 0 && t.canvases === baseCanvases), `${trips[trips.length - 1].canvases} canvases = Earth's ${baseCanvases}`);
    await heapMB(cdp);
    const alive = await page.evaluate(() => window.__solarRefs.filter((r) => r.deref()).length);
    check('No Solar System instance survives garbage collection', alive === 0, `${alive} of ${trips.length} still reachable`);
    check('Every solar texture loaded was disposed', trips.every((t) => t.texLoaded === t.texDisposed), `${last.texLoaded} loaded / ${last.texDisposed} disposed`);
    check('Earth GPU objects unchanged across round trips', trips.every((t) => t.earthTex === first.earthTex && t.earthGeo === first.earthGeo), `${first.earthTex} tex / ${first.earthGeo} geo`);
    const growth = last.heap - first.heap;
    check('JS heap flat across 8 round trips (< 12 MB growth after trip 2)', growth < 12, `trip 2 ${first.heap.toFixed(1)} MB → trip 8 ${last.heap.toFixed(1)} MB (${growth >= 0 ? '+' : ''}${growth.toFixed(1)} MB)`);
    // proof screenshot: the measurements drawn over the (live) Earth view
    await page.evaluate((trips) => {
      const el = document.createElement('div');
      el.id = 'mem-proof';
      el.className = 'glass';
      el.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:50;padding:18px 22px;font:12px var(--mono);color:#eceff4;min-width:760px';
      const max = Math.max(...trips.map((t) => t.heap)) * 1.1;
      const td = 'padding:3px 10px;border-bottom:1px solid rgba(214,224,240,.11);text-align:right;white-space:nowrap';
      const rows = trips
        .map(
          (t) =>
            `<tr><td style="${td};text-align:left">${t.i}</td><td style="${td};text-align:left"><span style="display:inline-block;height:9px;width:${(t.heap / max) * 220}px;background:#e0a64b;vertical-align:middle"></span> ${t.heap.toFixed(1)} MB</td><td style="${td}">${t.solarTextures} / ${t.solarGeoms}</td><td style="${td}">${t.lost ? 'released' : 'ALIVE'}</td><td style="${td}">${t.texLoaded} / ${t.texDisposed}</td><td style="${td}">${t.earthTex} / ${t.earthGeo}</td><td style="${td}">${t.canvases}</td></tr>`,
        )
        .join('');
      const th = 'padding:4px 10px;color:#8a98ad;font-weight:400;text-align:right;border-bottom:1px solid rgba(214,224,240,.22)';
      el.innerHTML = `<div style="font:20px var(--serif);margin-bottom:10px">Earth ↔ Solar System — ${trips.length} round trips</div><table style="border-collapse:collapse;font:12px var(--mono)"><tr><th style="${th};text-align:left">trip</th><th style="${th};text-align:left">JS heap after GC</th><th style="${th}">solar tex / geo (open)</th><th style="${th}">solar WebGL ctx (after exit)</th><th style="${th}">maps loaded / disposed (total)</th><th style="${th}">Earth tex / geo</th><th style="${th}">canvases</th></tr>${rows}</table><div style="margin-top:10px;color:#8a98ad;font:11px var(--mono)">heap: CDP HeapProfiler.collectGarbage + Performance.getMetrics · solar figures: renderer.info while Saturn's 4K map is loaded · no SolarMode instance reachable after GC (WeakRef)</div>`;
      document.body.append(el);
    }, trips);
    await sleep(300);
    await page.screenshot({ path: path.join(outDir, 'memory-round-trips.png') });
    writeFileSync(path.join(outDir, 'memory-round-trips.json'), JSON.stringify(trips, null, 2));
    await page.evaluate(() => document.getElementById('mem-proof')?.remove());
    await page.screenshot({ path: path.join(outDir, 'en-desktop-earth-after-trips.png') });
    const ea = await imageStats(path.join(outDir, 'en-desktop-earth-after-trips.png'));
    check('Earth renders again after the round trips', ea.sd > 8, `mean ${ea.mean.toFixed(1)}`);
    check('No console errors (EN desktop)', errors.length === 0, errors.slice(0, 5).join(' | '));
    await ctx.close();
  }

  // ------------------------------------------------------------ desktop AZ deep link
  {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    await page.goto(`${BASE}/?mode=solar&body=saturn&lang=az&nointro`, { waitUntil: 'load' });
    await waitSolar(page);
    await flightDone(page, 'saturn');
    await page.waitForFunction(() => window.__solar.stats().screen.saturn.map === 'hi', null, { timeout: 20000 }).catch(() => {});
    await sleep(1500);
    check('Deep link ?mode=solar&body=saturn opens on Saturn', (await page.evaluate(() => window.__solar.stats().focus)) === 'saturn');
    check('AZ: mode button "Günəş Sistemi"', (await page.locator('[data-mode-btn="solar"]').innerText()).trim() === 'Günəş Sistemi');
    check('AZ: index and dossier in Azerbaijani', await page.evaluate(() => document.querySelector('.solar-head .title').textContent === 'Günəş Sistemi' && document.querySelector('.solar-dossier .kicker').textContent === 'Planet' && document.querySelector('[data-body="ganymede"] .name').textContent === 'Qanimed'));
    await page.screenshot({ path: path.join(outDir, 'az-desktop-saturn.png') });
    await page.locator('.solar-rail [data-body="system"]').click();
    await flightDone(page, 'system');
    await sleep(1000);
    await page.screenshot({ path: path.join(outDir, 'az-desktop-overview.png') });

    // AZ proof screenshots: Kuiper/Asteroid belts, Comet tail, Voyager 1 dossier, Heliopause
    await page.waitForFunction(() => window.__solar?.stats()?.probes?.voyager1?.inCoverage && window.__solar?.stats()?.belts?.loaded, null, { timeout: 60000 });
    await page.locator('.solar-vpill[data-view="kuiper"]').click();
    await flightDone(page, 'system');
    await sleep(900);
    await page.screenshot({ path: path.join(outDir, 'az-desktop-belts-kuiper.png') });

    await page.locator('.solar-rail [data-body="comet-2p"]').click();
    await flightDone(page, 'comet-2p');
    await sleep(900);
    await page.screenshot({ path: path.join(outDir, 'az-desktop-comet-tail.png') });

    await page.locator('.solar-rail [data-body="voyager1"]').click();
    await flightDone(page, 'voyager1');
    await page.waitForFunction(() => window.__solar.stats().probes.voyager1.glb === 'ready', null, { timeout: 15000 }).catch(() => {});
    await sleep(1000);
    const v1Az = await page.evaluate(() => {
      const txt = document.querySelector('.solar-dossier')?.textContent || '';
      return { ok: /AB/.test(txt) && /dəq/.test(txt) && /km\/san/.test(txt) && /Heliopauza/.test(txt) };
    });
    check('AZ: Voyager 1 dossier shows AB, işıq-dəqiqəsi (dəq), km/san and Heliopauza', v1Az.ok);
    await page.screenshot({ path: path.join(outDir, 'az-desktop-voyager1.png') });

    await page.locator('.solar-vpill[data-view="heliosphere"]').click();
    await flightDone(page, 'system');
    await sleep(900);
    await page.screenshot({ path: path.join(outDir, 'az-desktop-heliopause.png') });

    check('No console errors (AZ desktop)', errors.length === 0, errors.slice(0, 5).join(' | '));
    await ctx.close();
  }

  // ------------------------------------------------------------ phone
  for (const [lang, body] of [
    ['az', null],
    ['en', 'saturn'],
  ]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    await page.goto(`${BASE}/?mode=solar${body ? `&body=${body}` : ''}&lang=${lang}&nointro`, { waitUntil: 'load' });
    await waitSolar(page);
    if (body) await flightDone(page, body);
    await sleep(3000);
    const lay = await page.evaluate(() => {
      const r = (s) => document.querySelector(s)?.getBoundingClientRect();
      const bar = r('.solar-bar');
      const chips = r('.solar-chips');
      const top = r('.topbar');
      return { bar: bar && bar.bottom <= innerHeight && bar.left >= 0 && bar.right <= innerWidth, chips: chips && chips.height > 0, overlap: top && chips && top.bottom > chips.top, minTap: Math.min(...[...document.querySelectorAll('.solar-chip')].map((b) => b.getBoundingClientRect().height)) };
    });
    check(`Phone ${lang.toUpperCase()}: bar fits, chip strip shown, ≥ 34 px chips`, lay.bar && lay.chips && !lay.overlap && lay.minTap >= 34, JSON.stringify(lay));
    await page.screenshot({ path: path.join(outDir, `${lang}-phone-${body ?? 'overview'}.png`) });
    check(`No console errors (phone ${lang.toUpperCase()})`, errors.length === 0, errors.slice(0, 5).join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
  server?.stop();
}
writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\n${results.length - failed} / ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
