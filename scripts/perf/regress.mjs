// Feature regression suite in real Chrome (hardware GPU) against the production build + gateway.
// Covers: boot + full-res upgrade, AZ/EN, search (satellite + place), ground sky view, Mission Broadcast,
// snapshot menu + poster/pure PNG export, timeline (warp, scrub, live), layer rail, deep links, near space,
// data-server loss + automatic recovery, mobile layout. Exit code 1 on any failure.
// usage: node scripts/perf/regress.mjs [label]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, sleep, startServer, watchErrors } from './lib.mjs';

const label = process.argv[2] ?? 'run';
const PORT = 5197;
const BASE = `http://localhost:${PORT}`;
const OUT = new URL('../../reports/perf/', import.meta.url);
mkdirSync(OUT, { recursive: true });
const shot = (name) => fileURLToPath(new URL(`regress-${label}-${name}.png`, OUT));
const results = [];
// Expected while the data server is deliberately stopped (recovery test) — nothing else is tolerated.
const EXPECTED_OFFLINE = /Failed to load resource|net::ERR_CONNECTION_REFUSED|ERR_CONNECTION_REFUSED|data server unreachable/;

async function test(name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, ms: Date.now() - t0, detail: detail ?? null });
    console.log(`PASS ${name}${detail ? ' — ' + JSON.stringify(detail) : ''}`);
  } catch (e) {
    results.push({ name, ok: false, ms: Date.now() - t0, error: String(e?.stack ?? e).slice(0, 800) });
    console.log(`FAIL ${name} — ${String(e?.message ?? e).slice(0, 400)}`);
  }
}
const assert = (c, msg) => {
  if (!c) throw new Error(msg);
};
const pngSize = (buf) => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });

let server = await startServer(PORT);
const browser = await launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = watchErrors(page);
const ready = async (p = page) => {
  await p.waitForFunction(() => window.__atlas && document.querySelector('.boot') === null, null, { timeout: 90000 });
};
const A = (fn, arg) => page.evaluate(fn, arg);

try {
  await test('boot + full-resolution upgrade', async () => {
    await page.goto(`${BASE}/?nointro`);
    await ready();
    await page.waitForFunction(() => performance.getEntriesByName('atlas:full-res').length > 0, null, { timeout: 90000 });
    await page.waitForFunction(() => window.__atlas.sats.ready && window.__atlas.quakes.quakes.length > 0, null, { timeout: 90000 });
    const r = await A(() => {
      const a = window.__atlas;
      const u = a.earth.material.uniforms;
      return { sats: a.sats.metas.length, quakes: a.quakes.quakes.length, day: u.dayMap.value.image.width, height: u.heightSize.value.x, patches: u.patchSize.value.x, sky: a.sky.skyMaterial.uniforms.map.value.image.width, clouds: !!u.cloudMap.value };
    });
    assert(r.sats > 10000, `satellites ${r.sats}`);
    assert(r.day === 8192 && r.sky === 8192 && r.height === 7200 && r.patches > 1, `full-res maps ${JSON.stringify(r)}`);
    await page.screenshot({ path: shot('boot') });
    return r;
  });

  await test('AZ / EN switch', async () => {
    const en = await A(() => ({ lang: document.documentElement.lang, ph: document.querySelector('.search input').placeholder }));
    await page.click('.lang-switch button:text-is("AZ")');
    await sleep(300);
    const az = await A(() => ({ lang: document.documentElement.lang, ph: document.querySelector('.search input').placeholder, rail: document.querySelector('.rail h2')?.textContent }));
    assert(az.lang === 'az' && az.ph !== en.ph, `AZ not applied ${JSON.stringify(az)}`);
    await page.screenshot({ path: shot('az') });
    await page.click('.lang-switch button:text-is("EN")');
    await sleep(300);
    const back = await A(() => document.documentElement.lang);
    assert(back === 'en', 'EN not restored');
    return { en: en.ph, az: az.ph };
  });

  await test('search: satellite (ISS) + place (Baku)', async () => {
    await page.keyboard.press('/');
    await page.keyboard.type('ISS');
    await page.waitForSelector('.results.open button', { timeout: 5000 });
    const first = await page.textContent('.results.open button');
    await page.keyboard.press('Enter');
    await sleep(500);
    const sel = await A(() => window.__atlas.selection && { kind: window.__atlas.selection.kind, name: window.__atlas.selection.data.meta?.name });
    assert(sel?.kind === 'satellite' && /ISS/.test(sel.name), `selection ${JSON.stringify(sel)}`);
    await page.keyboard.press('Escape');
    await page.keyboard.press('/');
    await page.keyboard.type('Baku');
    await page.waitForFunction(() => [...document.querySelectorAll('.results.open button')].some((b) => /Baku|Bakı/.test(b.textContent)), null, { timeout: 15000 });
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.activeElement?.blur());
    return { first, sel };
  });

  await test('ground sky view (look up from Baku)', async () => {
    await A(() => {
      const a = window.__atlas;
      a.select(null);
      a.setPlace({ name: null, sub: null, lat: 40.41, lon: 49.87, elevM: 0, timezone: null, source: 'click' }, false);
      a.enterSky(180, 25, 0.01);
    });
    await sleep(3000);
    const r = await A(() => ({ sky: window.__atlas.skyMode, cls: document.body.classList.contains('sky-mode'), hud: !document.querySelector('.skyhud').hidden }));
    assert(r.sky && r.cls && r.hud, `sky view ${JSON.stringify(r)}`);
    await page.screenshot({ path: shot('sky') });
    await A(() => window.__atlas.exitSky(false));
    await sleep(1500);
    assert(!(await A(() => window.__atlas.skyMode)), 'did not leave sky view');
    return r;
  });

  await test('Mission Broadcast (B, →, AZ inside, Esc)', async () => {
    await page.keyboard.press('b');
    await page.waitForFunction(() => window.__atlas.broadcast?.active && !document.querySelector('section.broadcast').hidden, null, { timeout: 15000 });
    await sleep(2500);
    const t1 = await page.textContent('section.broadcast');
    await page.keyboard.press('ArrowRight');
    await sleep(2500);
    const t2 = await page.textContent('section.broadcast');
    assert(t1 !== t2, 'ArrowRight did not change the stop');
    await page.screenshot({ path: shot('broadcast') });
    await page.keyboard.press('Escape');
    await sleep(800);
    assert(!(await A(() => window.__atlas.broadcast.active)), 'Esc did not end broadcast');
    return null;
  });

  await test('snapshot menu + poster PNG (P) + pure PNG (Shift+P)', async () => {
    await A(() => window.__atlas.snapBtn.click()); // the topbar camera button
    await page.waitForFunction(() => window.__atlas.snapshot?.isOpen, null, { timeout: 5000 });
    await page.keyboard.press('Escape');
    const grab = async (key) => {
      const dl = page.waitForEvent('download', { timeout: 30000 });
      await page.keyboard.press(key);
      const d = await dl;
      const buf = readFileSync(await d.path());
      return { file: d.suggestedFilename(), kb: Math.round(buf.length / 1024), ...pngSize(buf) };
    };
    const poster = await grab('p');
    const pure = await grab('Shift+P');
    for (const x of [poster, pure]) assert(x.w >= 1600 && x.kb > 200 && /\.png$/.test(x.file), `bad PNG ${JSON.stringify(x)}`);
    return { poster, pure };
  });

  await test('timeline: warp 600×, scrub to the past, back to live', async () => {
    await page.click('.warp button:text-is("600×")');
    await sleep(400);
    const rate = await A(() => document.querySelector('.live-dot').textContent);
    assert(/600/.test(rate), `warp not applied: ${rate}`);
    const box = await page.locator('.tl-canvas-wrap canvas').boundingBox();
    // Top edge, away from the quake ticks (clicking a tick opens that quake instead of scrubbing).
    await page.mouse.click(box.x + box.width * 0.2, box.y + 3);
    await sleep(400);
    const scrub = await A(() => ({ dot: document.querySelector('.live-dot').textContent, lbl: document.querySelector('.timeline .lbl')?.textContent ?? null }));
    assert(!/live|canlı/i.test(scrub.dot), `scrub kept live: ${scrub.dot}`);
    await page.click('.tl-live');
    await sleep(400);
    const live = await A(() => document.querySelector('.live-dot').textContent);
    assert(/live/i.test(live), `not live: ${live}`);
    await page.click('.warp button:text-is("1×")');
    return { rate, scrub, live };
  });

  await test('WebGL context loss → restore (textures rebuilt, globe not black)', async () => {
    await A(() => window.__atlas.rig.flyTo({ kind: 'globe', lat: 20, lon: 40, dist: 3 }, 0.1));
    await sleep(1500);
    // Mean brightness of the globe area from a screenshot-independent readback of the composited canvas.
    const lum = () =>
      A(() => {
        const src = window.__atlas.R.renderer.domElement;
        const c = document.createElement('canvas');
        c.width = 160;
        c.height = 90;
        const g = c.getContext('2d');
        window.__atlas.R.render(window.__atlas.ctx.t);
        g.drawImage(src, 0, 0, 160, 90);
        const d = g.getImageData(50, 20, 60, 50).data;
        let s = 0;
        for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
        return +(s / (d.length / 4) / 3).toFixed(1);
      });
    const before = await lum();
    const restored = page.waitForEvent('console', { predicate: (m) => /context restored: re-uploaded \d+ textures/.test(m.text()), timeout: 30000 });
    await A(() => {
      const ext = window.__atlas.R.renderer.getContext().getExtension('WEBGL_lose_context');
      ext.loseContext();
      setTimeout(() => ext.restoreContext(), 500);
    });
    const msg = (await restored).text();
    await sleep(2000);
    const after = await lum();
    await page.screenshot({ path: shot('context-restored') });
    assert(before > 15 && after > before * 0.7, `globe brightness ${before} → ${after}`);
    return { before, after, msg };
  });

  await test('layer rail toggles (every layer off/on)', async () => {
    const n = await page.locator('.rail button.layer:visible').count();
    const flips = [];
    for (let i = 0; i < n; i++) {
      const b = page.locator('.rail button.layer:visible').nth(i);
      const before = await b.getAttribute('aria-pressed');
      await b.click();
      await sleep(150);
      const mid = await page.locator('.rail button.layer:visible').nth(i).getAttribute('aria-pressed');
      await page.locator('.rail button.layer:visible').nth(i).click();
      await sleep(150);
      const after = await page.locator('.rail button.layer:visible').nth(i).getAttribute('aria-pressed');
      flips.push(`${before}>${mid}>${after}`);
      assert(before !== mid && before === after, `layer ${i} toggle ${before}>${mid}>${after}`);
    }
    return { layers: n };
  });

  await test('near space (0) + ISS 3D model follow', async () => {
    await page.keyboard.press('0');
    await A(() => window.__atlas.flyNearSpace(900, 0.1));
    await sleep(3000);
    await page.screenshot({ path: shot('near') });
    await page.keyboard.press('0');
    await A(() => {
      const a = window.__atlas;
      a.rig.flyTo({ kind: 'globe', lat: 20, lon: 40, dist: 3 }, 0.1);
      a.toggleFollow(a.satPick(a.sats.indexOf(25544)));
    });
    await page.waitForFunction(() => window.__atlas.spacecraft.group.children.some((c) => c.visible && c.children.length), null, { timeout: 40000 });
    await sleep(3000);
    await page.screenshot({ path: shot('iss3d') });
    await A(() => window.__atlas.toggleFollow(window.__atlas.following));
    return null;
  });

  await test('lazy Broadcast chunk: B B before it loads cancels; B starts', async () => {
    const p = await ctx.newPage();
    const errs = watchErrors(p);
    await p.goto(`${BASE}/?nointro`);
    await p.waitForFunction(() => window.__atlas, null, { timeout: 90000 });
    const loadedEarly = await p.evaluate(() => performance.getEntriesByType('resource').some((e) => /broadcast-.*\.js/.test(e.name)));
    await p.keyboard.press('b');
    await p.keyboard.press('b');
    await sleep(3000);
    const cancelled = await p.evaluate(() => !window.__atlas.broadcast?.active);
    await p.keyboard.press('b');
    await p.waitForFunction(() => window.__atlas.broadcast?.active, null, { timeout: 15000 });
    await p.keyboard.press('Escape');
    await sleep(500);
    const stopped = await p.evaluate(() => !window.__atlas.broadcast.active);
    await p.close();
    assert(cancelled && stopped, `cancelled=${cancelled} stopped=${stopped}`);
    assert(errs.length === 0, `errors: ${errs.join(' | ')}`);
    return { chunkLoadedBeforePress: loadedEarly, cancelled, stopped };
  });

  for (const q of ['near', 'jwst', 'plates', 'l2', 'obs=40.41,49.87&sky', 'ambient']) {
    await test(`deep link ?${q}`, async () => {
      const p = await ctx.newPage();
      const errs = watchErrors(p);
      await p.goto(`${BASE}/?nointro&${q}`);
      await ready(p);
      await sleep(5000);
      const st = await p.evaluate(() => ({ sky: window.__atlas.skyMode, bc: !!window.__atlas.broadcast?.active, plates: window.__atlas.tectonics.visible, sel: window.__atlas.selection?.kind ?? null }));
      if (q === 'ambient') assert(st.bc, 'broadcast not started');
      if (q === 'plates') assert(st.plates, 'plates not shown');
      if (q.startsWith('obs')) assert(st.sky, 'sky view not entered');
      if (q === 'jwst') assert(st.sel === 'jwst', `jwst not selected: ${st.sel}`);
      await p.screenshot({ path: shot(`link-${q.split(/[=&]/)[0]}`) });
      await p.close();
      assert(errs.length === 0, `errors: ${errs.join(' | ')}`);
      return st;
    });
  }

  await test('data server loss → banner → automatic recovery', async () => {
    const errCount = errors.length;
    server.stop();
    await page.waitForFunction(() => !document.querySelector('.offline-banner').hidden, null, { timeout: 150000 });
    const downText = await page.textContent('.offline-banner');
    await page.screenshot({ path: shot('offline') });
    server = await startServer(PORT);
    const t0 = Date.now();
    await page.waitForFunction(() => document.querySelector('.offline-banner').hidden, null, { timeout: 30000 });
    const recoverMs = Date.now() - t0;
    // Only connection errors from the outage window are allowed; drop them from the global list.
    const outage = errors.splice(errCount);
    const unexpected = outage.filter((e) => !EXPECTED_OFFLINE.test(e));
    assert(unexpected.length === 0, `unexpected errors during outage: ${unexpected.join(' | ')}`);
    await sleep(3000);
    const feedsOk = await A(() => document.querySelectorAll('.rail .meta.err').length);
    assert(feedsOk === 0, `${feedsOk} layers still show an error after recovery`);
    return { downText: downText.slice(0, 60), recoverMs };
  });

  await test('mobile layout (390×844, touch)', async () => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const p = await m.newPage();
    const errs = watchErrors(p);
    await p.goto(`${BASE}/?nointro`);
    await ready(p);
    await sleep(2500);
    await p.screenshot({ path: shot('mobile') });
    const layersBtn = p.locator('button.mobile-only');
    assert(await layersBtn.isVisible(), 'mobile layers button hidden');
    await layersBtn.tap();
    await sleep(400);
    const r = await p.evaluate(() => ({ showRail: document.body.classList.contains('show-rail'), railVisible: getComputedStyle(document.querySelector('.rail')).display !== 'none', overflowX: document.documentElement.scrollWidth - innerWidth, pr: window.__atlas.R.renderer.getPixelRatio() }));
    await p.screenshot({ path: shot('mobile-rail') });
    assert(r.showRail && r.railVisible && r.overflowX <= 0, `mobile ${JSON.stringify(r)}`);
    await m.close();
    assert(errs.length === 0, `errors: ${errs.join(' | ')}`);
    return r;
  });

  await test('no console / page errors in the main session', async () => {
    assert(errors.length === 0, errors.join(' | '));
  });
} finally {
  await browser.close();
  server.stop();
}
writeFileSync(new URL(`regress-${label}.json`, OUT), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
