// Device-class performance probe (real Chrome, real GPU, isolated .cache copy): the same four-mode run on
//   desktop   1600×900 DPR 1, no throttling
//   laptop    1366×768 DPR 1, CPU 6× slower, 4 cores, 20 Mbit/s 40 ms
//   android   412×915 DPR 2.625 touch, CPU 4× slower, 8 cores / 4 GB, slow 4G (4 Mbit/s, 150 ms)
//   iphone    390×844 DPR 3 touch, iPhone Safari UA, CPU 4× slower, slow 4G
// Per profile: time to ready, MB downloaded (wire bytes, cache off), long tasks / blocking time at boot and on each
// mode switch, p50/p95 frame time while the globe/scene is being dragged in Space / Geography / Solar System /
// Lessons, draw calls per second at rest, JS heap and live WebGL memory per mode, and a leak check over repeated
// Space → Geography → Solar → Lessons → Space cycles (JS heap after GC, WebGL bytes, textures, DOM nodes).
// Usage: node scripts/perf/devices.mjs [label] [profiles=desktop,laptop,android,iphone] [cycles=3]
// ATLAS_APP_ROOT=<other checkout> measures that build instead (before / after comparisons).
import { mkdirSync, writeFileSync } from 'node:fs';
import { glMemInit } from './glmem.mjs';
import { launch, sleep, startServer } from './lib.mjs';

const label = process.argv[2] ?? 'run';
const only = (process.argv[3] ?? 'desktop,laptop,android,iphone').split(',');
const CYCLES = Number(process.argv[4] ?? 3);
const PORT = 5231;
const BASE = `http://localhost:${PORT}`;

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const net = (mbit, rtt) => ({ offline: false, latency: rtt, downloadThroughput: (mbit * 1e6) / 8, uploadThroughput: (Math.min(mbit, 4) * 1e6) / 8 });
const PROFILES = {
  desktop: { lang: 'en', ctx: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }, cpu: 1, net: null, nav: { cores: 12, mem: 16 } },
  laptop: { lang: 'az', ctx: { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 }, cpu: 6, net: net(20, 40), nav: { cores: 4, mem: 8 } },
  android: {
    lang: 'az',
    ctx: { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, userAgent: ANDROID_UA },
    cpu: 4,
    net: net(4, 150),
    nav: { cores: 8, mem: 4 },
  },
  iphone: {
    lang: 'en',
    ctx: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: IPHONE_UA },
    cpu: 4,
    net: net(4, 150),
    nav: { cores: 6, mem: null },
  },
};

/** Init script: long tasks, draw calls, navigator overrides. */
function probeInit(nav) {
  window.__lt = [];
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]);
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
  window.__draws = 0;
  for (const P of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype])
    for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const o = P[n];
      if (o)
        P[n] = function (...a) {
          window.__draws++;
          return o.apply(this, a);
        };
    }
  Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => nav.cores });
  if (nav.mem === null) delete Navigator.prototype.deviceMemory;
  else Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => nav.mem });
}

const q = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1);
};

const server = await startServer(PORT);
const browser = await launch();
const report = { label, cycles: CYCLES, profiles: {} };
try {
  for (const name of only) {
    const P = PROFILES[name];
    if (!P) throw new Error(`unknown profile ${name}`);
    const ctx = await browser.newContext({ ...P.ctx, locale: P.lang === 'az' ? 'az-AZ' : 'en-US' });
    await ctx.addInitScript(glMemInit);
    await ctx.addInitScript(probeInit, P.nav);
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`.slice(0, 200)));
    page.on('crash', () => errors.push('PAGE CRASHED'));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (P.net) await cdp.send('Network.emulateNetworkConditions', P.net);
    let bytes = 0;
    const urls = new Map();
    const perUrl = new Map();
    cdp.on('Network.requestWillBeSent', (e) => urls.set(e.requestId, e.request.url.replace(BASE, '').split('?')[0]));
    cdp.on('Network.loadingFinished', (e) => {
      bytes += e.encodedDataLength;
      const u = urls.get(e.requestId) ?? '?';
      perUrl.set(u, (perUrl.get(u) ?? 0) + e.encodedDataLength);
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: P.cpu });
    const out = { cpu: P.cpu, viewport: P.ctx.viewport, dpr: P.ctx.deviceScaleFactor, modes: {}, cycles: [] };
    report.profiles[name] = out;

    const heapMB = async () => {
      await cdp.send('HeapProfiler.collectGarbage');
      await sleep(200);
      return +((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576).toFixed(1);
    };
    const lt = () => page.evaluate(() => window.__lt.length);
    const ltSince = async (n0) => {
      const tasks = await page.evaluate((n) => window.__lt.slice(n), n0);
      return { longTasks: tasks.length, blockingMs: tasks.reduce((s, [, d]) => s + Math.max(0, d - 50), 0), worstMs: tasks.reduce((m, [, d]) => Math.max(m, d), 0) };
    };
    /** Drag across the middle of the screen for ~4 s while recording rAF intervals. */
    const dragFrames = async () => {
      const { width: w, height: h } = P.ctx.viewport;
      const rec = page.evaluate(
        () =>
          new Promise((res) => {
            const ts = [];
            const f = (t) => {
              ts.push(t);
              if (t - ts[0] < 4500) requestAnimationFrame(f);
              else res(ts.slice(1).map((x, i) => x - ts[i]));
            };
            requestAnimationFrame(f);
          }),
      );
      const cx = w / 2;
      const cy = h * 0.4;
      await page.mouse.move(cx - 60, cy);
      await page.mouse.down();
      for (let i = 0; i < 36; i++) {
        await page.mouse.move(cx - 60 + Math.sin(i / 6) * 90, cy + Math.cos(i / 9) * 30, { steps: 2 });
        await sleep(100);
      }
      await page.mouse.up();
      const d = await rec;
      return { p50: q(d, 0.5), p95: q(d, 0.95), max: q(d, 1), over50: d.filter((x) => x > 50).length, frames: d.length };
    };
    const drawsPerSec = async () => {
      const a = await page.evaluate(() => window.__draws);
      await sleep(3000);
      return Math.round(((await page.evaluate(() => window.__draws)) - a) / 3);
    };

    // ---- Boot
    const t0 = Date.now();
    await page.goto(`${BASE}/?lang=${P.lang}&nointro`, { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__atlas && document.querySelector('.boot') === null && window.__atlas.sats.ready, null, { timeout: 240000, polling: 250 });
    const readyMs = Date.now() - t0;
    const readyMB = bytes;
    await sleep(10000);
    out.boot = { readyMs, readyMB: +(readyMB / 1048576).toFixed(1), settledMB: +(bytes / 1048576).toFixed(1), ...(await ltSince(0)), pixelRatio: await page.evaluate(() => window.__atlas.R.renderer.getPixelRatio()),
      top: [...perUrl].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([u, b]) => `${u} ${(b / 1048576).toFixed(2)}`),
      longTaskList: await page.evaluate(() => window.__lt.slice(0, 20)),
      glBoot: await page.evaluate(() => ({ ...window.__glmem(), top: window.__glmemTop(10) })) };

    // ---- Each mode: switch cost, drag smoothness, idle draws, memory
    const enter = {
      space: async () => {},
      geo: async () => {
        await page.evaluate(async () => {
          const a = window.__atlas;
          await Promise.all([a.toggleHumanLayer('political', true), a.toggleHumanLayer('cities', true), a.setPhysioLayers({ hydro: true }, false)]);
        });
      },
      solar: async () => {
        await page.waitForFunction(() => !!(window.__atlas?.solar && window.__solar), null, { timeout: 120000 });
      },
      studio: async () => {
        await page.waitForSelector('[data-start-lesson="azerbaijan-caucasus"]', { timeout: 120000 });
        await page.click('[data-start-lesson="azerbaijan-caucasus"]');
      },
    };
    const modeBtn = (m) => page.evaluate((m) => document.querySelector(`[data-mode-btn="${m}"]`).click(), m);
    for (const m of ['space', 'geo', 'solar', 'studio']) {
      const n0 = await lt();
      const b0 = bytes;
      const s0 = Date.now();
      if (m !== 'space') await modeBtn(m);
      await enter[m]();
      const switchMs = Date.now() - s0;
      await sleep(5000);
      const sw = await ltSince(n0);
      const frames = await dragFrames();
      await sleep(1500);
      const idleDraws = await drawsPerSec();
      out.modes[m] = { switchMs, switchMB: +((bytes - b0) / 1048576).toFixed(1), ...sw, frames, idleDrawsPerSec: idleDraws, heapMB: await heapMB(), gl: await page.evaluate(() => window.__glmem()) };
    }

    // ---- Leak cycles
    await modeBtn('space');
    await sleep(3000);
    const snap = async (tag) => ({
      tag,
      heapMB: await heapMB(),
      ...(await page.evaluate(() => {
        const g = window.__glmem();
        return { glMB: g.totalMB, glTextures: g.textures, glBuffers: g.buffers, dom: document.getElementsByTagName('*').length };
      })),
    });
    out.cycles.push(await snap('start'));
    for (let i = 0; i < CYCLES; i++) {
      for (const m of ['geo', 'solar', 'studio', 'space']) {
        await modeBtn(m);
        await enter[m]();
        await sleep(m === 'solar' ? 5000 : 3000);
      }
      await sleep(2000);
      out.cycles.push(await snap(`c${i + 1}`));
    }
    const c = out.cycles;
    out.leak = { heapMB: +(c.at(-1).heapMB - c[1].heapMB).toFixed(1), glMB: +(c.at(-1).glMB - c[1].glMB).toFixed(1), glTextures: c.at(-1).glTextures - c[1].glTextures, dom: c.at(-1).dom - c[1].dom };
    out.errors = errors;
    await page.screenshot({ path: `shots/perf-${label}-${name}.png` });
    await ctx.close();
    console.log(name, JSON.stringify({ boot: out.boot, leak: out.leak, p95: Object.fromEntries(Object.entries(out.modes).map(([k, v]) => [k, v.frames.p95])), errors: errors.length }));
  }
} finally {
  await browser.close();
  server.stop();
}
mkdirSync('reports/perf', { recursive: true });
writeFileSync(`reports/perf/devices-${label}.json`, JSON.stringify(report, null, 1));
