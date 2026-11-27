/**
 * Real-Chrome checks for the release fixes, EN + AZ, with screenshots in <outDir> (default shots/release):
 *  - compare-<lang>:  ?compare=AZE,JPN — both capitals and every arc sample on screen, in front of the globe and
 *                     clear of the UI chrome; the "—" ERA5 rows explain why when normals are missing.
 *  - lesson3-<lang>:  Azerbaijan & Caucasus lesson, stop 3 — pins carry the surveyed heights the text quotes.
 *  - stale-<lang>:    one feed answered with X-Stale: 1 → the badge reads "Live · 1 stale" / "Canlı · 1 bayat".
 *  - era5disk-<lang>: a stand-in archive (test data) answers once, then 429 after a server restart: the climatogram
 *                     comes from .cache-style disk storage; a new place shows the plain-language quota message.
 * Live data comes from the real gateway on an isolated copy of .cache/ (ERA5 normals shared with .cache/era5).
 * Usage: node scripts/verify_release.mjs [outDir]
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep, startServer } from './perf/lib.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const outDir = process.argv[2] || 'shots/release';
mkdirSync(outDir, { recursive: true });
const PORT = 5261;
const MOCK_PORT = 5262;
const MOCK_SRV = 5263;
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
};

const server = await startServer(PORT);
const browser = await launch();

async function page(lang, url, setup) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = [];
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  p.on('pageerror', (e) => errors.push(e.message));
  if (setup) await setup(p);
  await p.goto(`${url}${url.includes('?') ? '&' : '?'}lang=${lang}&nointro`, { waitUntil: 'load' });
  await p.waitForFunction(() => window.__atlas?.human, null, { timeout: 60000 });
  return { p, ctx, errors };
}

/** Arc samples on screen: in the viewport, in front of the camera, not behind the globe, not under UI chrome. */
const framing = (p) =>
  p.evaluate(() => {
    const a = window.__atlas;
    a.updateUiBlockers();
    const cam = a.R.camera;
    const C = cam.position;
    const pts = a.human.arc.framePoints(32).map((v) => v.applyMatrix4(a.ctx.earthMatrix));
    const bad = [];
    pts.forEach((P, i) => {
      const d = P.clone().sub(C);
      const qa = d.dot(d);
      const qb = 2 * C.dot(d);
      const disc = qb * qb - 4 * qa * (C.dot(C) - 0.995 * 0.995);
      const hidden = disc > 0 && (-qb - Math.sqrt(disc)) / (2 * qa) < 1;
      const s = P.clone().project(cam);
      const x = ((s.x + 1) / 2) * innerWidth;
      const y = ((1 - s.y) / 2) * innerHeight;
      const under = a.uiBlockers.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom);
      if (hidden || s.z > 1 || x < 0 || x > innerWidth || y < 0 || y > innerHeight || under) bad.push({ i, x: Math.round(x), y: Math.round(y), hidden, under });
    });
    return { samples: pts.length, bad };
  });

try {
  for (const lang of ['en', 'az']) {
    // ---- compare AZE–JPN
    {
      const { p, ctx, errors } = await page(lang, `http://localhost:${PORT}/?human=political&compare=AZE,JPN`);
      await p.waitForFunction(() => window.__atlas.selection?.kind === 'compare' && window.__atlas.human.arc.active, null, { timeout: 30000 });
      await sleep(5500);
      const f = await framing(p);
      const why = await p.evaluate(() => [...document.querySelectorAll('.hd-why')].map((e) => e.textContent));
      const rows = await p.evaluate(() => [...document.querySelectorAll('.hd-td .num')].map((e) => e.textContent));
      await p.screenshot({ path: path.join(outDir, `compare-${lang}.png`) });
      check(`compare-${lang}: AZE–JPN arc fully framed`, f.bad.length === 0 && errors.length === 0, { ...f, errors });
      const dashes = rows.filter((t) => t === '—').length;
      check(`compare-${lang}: every "—" climate row is explained`, dashes === 0 || why.length > 0, { dashes, why });
      await ctx.close();
    }
    // ---- Azerbaijan lesson, stop 3
    {
      const { p, ctx, errors } = await page(lang, `http://localhost:${PORT}/`);
      await p.click('[data-mode-btn="studio"]');
      await p.waitForFunction(() => window.__atlas.studio?.open, null, { timeout: 20000 });
      await p.waitForSelector('[data-start-lesson="azerbaijan-caucasus"]', { timeout: 30000 });
      await p.click('[data-start-lesson="azerbaijan-caucasus"]');
      await sleep(3500);
      await p.click('[data-lesson-next]');
      await sleep(1500);
      await p.click('[data-lesson-next]');
      await sleep(6000);
      const pins = await p.evaluate(() => [...document.querySelectorAll('.geo-pin')].map((e) => e.textContent));
      const card = await p.evaluate(() => document.querySelector('[data-lesson-next]')?.closest('section,div.st-card,div')?.textContent ?? '');
      await p.screenshot({ path: path.join(outDir, `lesson3-${lang}.png`) });
      const ok = pins.some((t) => /Bazardüzü \+4[, ]466 m/.test(t)) && pins.some((t) => /Elbrus \+5[, ]642 m/.test(t)) && pins.every((t) => /\+4[, ]466|\+5[, ]642|−28 m|ETOPO ~/.test(t));
      check(`lesson3-${lang}: pins agree with the lesson text`, ok && errors.length === 0, { pins, errors, card: card.slice(0, 80) });
      await ctx.close();
    }
    // ---- stale badge
    {
      const { p, ctx, errors } = await page(lang, `http://localhost:${PORT}/`, (pg) =>
        pg.route('**/api/kp', async (route) => {
          const r = await route.fetch();
          await route.fulfill({ response: r, headers: { ...r.headers(), 'x-stale': '1', 'x-upstream-error': encodeURIComponent('test: upstream down') } });
        }),
      );
      await p.waitForFunction(() => window.__atlas.feedHealth?.stale?.includes('kp'), null, { timeout: 30000 });
      await sleep(800);
      const badge = await p.evaluate(() => ({ text: document.querySelector('.live-dot').textContent, title: document.querySelector('.live-dot').title, cls: document.querySelector('.live-dot').className, stale: window.__atlas.feedHealth.stale }));
      const clip = await p.evaluate(() => {
        const r = document.querySelector('.topbar').getBoundingClientRect();
        return { x: innerWidth - 700, y: 0, width: 700, height: r.bottom + 8 };
      });
      await p.screenshot({ path: path.join(outDir, `stale-${lang}.png`), clip });
      await p.screenshot({ path: path.join(outDir, `stale-${lang}-full.png`) });
      const n = badge.stale.length;
      const want = lang === 'az' ? `Canlı · ${n} bayat` : `Live · ${n} stale`;
      check(`stale-${lang}: badge counts stale feeds`, badge.text.startsWith(want) && badge.cls.includes('stale') && errors.length === 0, { ...badge, want, errors });
      await ctx.close();
    }
  }

  // ---- ERA5 disk cache across a restart, then a 429 for a new place (stand-in archive; numbers are test data)
  const tmp = mkdtempSync(path.join(tmpdir(), 'atlas-era5-demo-'));
  // Feeds read a copy of .cache/ (CelesTrak blocks TLE re-downloads for 2 h); ERA5 gets its own empty directory.
  cpSync(path.join(ROOT, '.cache'), tmp, { recursive: true, filter: (src) => !src.includes(`${path.sep}era5`) });
  let mode = 'ok';
  let archiveHits = 0;
  const mock = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('Content-Type', 'application/json');
    if (u.pathname === '/v1/archive') {
      archiveHits++;
      if (mode === '429') {
        res.statusCode = 429;
        return res.end(JSON.stringify({ error: true, reason: 'Daily API request limit exceeded. Please try again tomorrow.' }));
      }
      const time = [];
      const t2 = [];
      const pr = [];
      for (let t = Date.UTC(2015, 0, 1); t <= Date.UTC(2024, 11, 31); t += 86400_000) {
        const d = new Date(t);
        time.push(d.toISOString().slice(0, 10));
        t2.push(14.5 - 10.5 * Math.cos(((d.getUTCMonth() + 0.5) / 12) * 2 * Math.PI));
        pr.push([1.3, 1.1, 0.9, 0.7, 0.6, 0.3, 0.2, 0.3, 0.6, 1.0, 1.2, 1.2][d.getUTCMonth()]);
      }
      return res.end(JSON.stringify({ elevation: -20, daily: { time, temperature_2m_mean: t2, temperature_2m_max: t2.map((x) => x + 4.5), temperature_2m_min: t2.map((x) => x - 4.5), precipitation_sum: pr } }));
    }
    // Live weather passes through to the real Open-Meteo forecast API.
    const r = await fetch(`https://api.open-meteo.com${u.pathname}${u.search}`);
    res.statusCode = r.status;
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));
  const startMockBacked = async () => {
    const tsx = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const proc = spawn(process.execPath, [tsx, 'server/serve.ts'], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(MOCK_SRV), ATLAS_CACHE_DIR: tmp, ATLAS_ERA5_DIR: path.join(tmp, 'era5'), ATLAS_OPEN_METEO_ARCHIVE: `http://127.0.0.1:${MOCK_PORT}`, ATLAS_OPEN_METEO_FORECAST: `http://127.0.0.1:${MOCK_PORT}` },
      stdio: 'ignore',
    });
    for (let i = 0; i < 200; i++) {
      try {
        if ((await fetch(`http://localhost:${MOCK_SRV}/`)).ok) break;
      } catch {}
      await sleep(150);
    }
    return proc;
  };
  const kill = (proc) => new Promise((r) => (proc.kill(), proc.once('exit', r)));
  try {
    let proc = await startMockBacked();
    await fetch(`http://localhost:${MOCK_SRV}/api/climate?lat=40.409&lon=49.867`);
    await kill(proc);
    mode = '429';
    proc = await startMockBacked();
    const hitsAfterRestart = archiveHits;
    for (const lang of ['en', 'az']) {
      for (const [tag, q] of [
        ['cached', 'probe=40.409,49.867'],
        ['quota', 'probe=35.676,139.65'],
      ]) {
        const { p, ctx, errors } = await page(lang, `http://localhost:${MOCK_SRV}/?climate=koppen&${q}`);
        await p.waitForFunction(() => window.__atlas.climate.probe && !window.__atlas.climate.probe.loading, null, { timeout: 40000 });
        await sleep(2500);
        const st = await p.evaluate(() => {
          const pr = window.__atlas.climate.probe;
          return { normals: pr.api?.cache?.normals, code: pr.api?.codes?.normals ?? null, boxes: [...document.querySelectorAll('.error-box')].map((e) => e.textContent), chart: !!document.querySelector('.clim-chart, canvas.climatogram, .clim-sec canvas') };
        });
        await p.screenshot({ path: path.join(outDir, `era5disk-${tag}-${lang}.png`) });
        const ok =
          tag === 'cached'
            ? st.normals === 'HIT' && st.boxes.length === 0
            : st.code === 'quota' && st.boxes.some((b) => (lang === 'az' ? /ERA5 arxivinin sorğu limiti dolub/ : /ERA5 archive request quota is used up/).test(b));
        check(`era5disk-${tag}-${lang}`, ok && errors.length === 0, { ...st, errors });
        await ctx.close();
      }
    }
    check('era5disk: cached place never re-asked the archive after restart', archiveHits === hitsAfterRestart + 1, { hitsAfterRestart, archiveHits, note: 'one 429 for the new place, then the quota window holds' });
    await kill(proc);
  } finally {
    mock.close();
    rmSync(tmp, { recursive: true, force: true });
  }
} finally {
  await browser.close();
  server.stop();
}
writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} FAILED` : 'CLEAN: release checks passed');
process.exit(failed.length ? 1 : 0);
