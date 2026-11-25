// Cold-start probe: N fresh-cache loads of the production build in real Chrome.
// usage: node scripts/perf/boot.mjs [runs=3] [profile=local|broadband] [label]
import { writeFileSync, mkdirSync } from 'node:fs';
import { launch, median, startServer } from './lib.mjs';

const runs = Number(process.argv[2] ?? 3);
const profile = process.argv[3] ?? 'local';
const label = process.argv[4] ?? 'run';
const PORT = 5191;
const PROFILES = {
  local: null,
  // Home broadband: 50 Mbit/s down, 10 up, 30 ms RTT.
  broadband: { offline: false, latency: 30, downloadThroughput: (50e6 / 8), uploadThroughput: (10e6 / 8) },
};

const INIT = () => {
  const m = (window.__boot = { firstDraw: null, bootDone: null, longTasks: 0, longTaskMs: 0 });
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, opts) {
    const gl = orig.call(this, type, opts);
    if (gl && /webgl/.test(type) && !gl.__wrapped) {
      gl.__wrapped = true;
      for (const fn of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
        const f = gl[fn];
        if (!f) continue;
        gl[fn] = function (...a) {
          if (m.firstDraw === null) m.firstDraw = performance.now();
          gl[fn] = f;
          return f.apply(this, a);
        };
      }
    }
    return gl;
  };
  new PerformanceObserver((l) => {
    if (m.bootDone !== null) return;
    for (const e of l.getEntries()) {
      m.longTasks++;
      m.longTaskMs += e.duration;
    }
  }).observe({ type: 'longtask', buffered: true });
  new MutationObserver(() => {
    if (m.bootDone === null && document.querySelector('.boot.done')) m.bootDone = performance.now();
  }).observe(document, { subtree: true, attributes: true, childList: true, attributeFilter: ["class"] });
};

const server = await startServer(PORT);
const browser = await launch();
const results = [];
try {
  for (let i = 0; i < runs; i++) {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (PROFILES[profile]) await cdp.send('Network.emulateNetworkConditions', PROFILES[profile]);
    let bytes = 0;
    cdp.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
    await page.addInitScript(INIT);
    await page.goto(`http://localhost:${PORT}/?nointro`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__boot.bootDone !== null, null, { timeout: 180000 });
    const r = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      const res = performance.getEntriesByType('resource');
      const js = res.filter((e) => /\.js($|\?)/.test(e.name));
      return {
        dcl: nav.domContentLoadedEventEnd,
        firstDraw: window.__boot.firstDraw,
        bootDone: window.__boot.bootDone,
        longTasks: window.__boot.longTasks,
        longTaskMs: Math.round(window.__boot.longTaskMs),
        jsFiles: js.length,
        jsBytesBeforeBoot: js.filter((e) => e.responseEnd <= window.__boot.bootDone).reduce((s, e) => s + e.encodedBodySize, 0),
        gpu: (() => {
          const gl = document.createElement('canvas').getContext('webgl2');
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
        })(),
      };
    });
    r.mbBeforeBoot = +(bytes / 1e6).toFixed(2);
    results.push(r);
    console.log(`#${i + 1}`, JSON.stringify(r));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
const sum = {
  label,
  profile,
  runs,
  gpu: results[0].gpu,
  dcl: Math.round(median(results.map((r) => r.dcl))),
  firstDraw: Math.round(median(results.map((r) => r.firstDraw))),
  bootDone: Math.round(median(results.map((r) => r.bootDone))),
  longTaskMs: median(results.map((r) => r.longTaskMs)),
  jsBytesBeforeBoot: median(results.map((r) => r.jsBytesBeforeBoot)),
  mbBeforeBoot: median(results.map((r) => r.mbBeforeBoot)),
};
console.log('MEDIAN', JSON.stringify(sum));
mkdirSync(new URL('../../reports/perf/', import.meta.url), { recursive: true });
writeFileSync(new URL(`../../reports/perf/boot-${label}-${profile}.json`, import.meta.url), JSON.stringify({ sum, results }, null, 2));
