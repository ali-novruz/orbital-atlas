/**
 * End-to-end QA in real Chrome: EN + AZ × desktop (1600×900) + mobile (390×844, touch) × Space / Geography / Lessons & Quiz.
 * Per step: console errors, page errors, failed requests, HTTP ≥ 400, broken <img>, overlapping UI text (two text runs that
 * intersect and are both on top at their own centre, i.e. both actually visible) and overlapping globe labels.
 * Production server on an isolated %TEMP% copy of .cache/ (the repository's .cache/ is never touched).
 * Usage: node scripts/qa_e2e.mjs [outDir=shots/qa] [lang|viewport filters…]
 * QA_BASE=https://… runs the same flows against a deployed site instead of a local production server.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, sleep, startServer } from './perf/lib.mjs';

const outDir = process.argv[2] || 'shots/qa';
const only = process.argv.slice(3);
mkdirSync(outDir, { recursive: true });
const PORT = 5223;
const BASE = process.env.QA_BASE?.replace(/\/$/, '') || `http://localhost:${PORT}`;

const VIEWPORTS = {
  desktop: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

/** Runs in the page: overlapping visible text runs in the UI, overlapping globe labels, broken images. */
function inspect() {
  const textRuns = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeValue.trim() && !n.parentElement.closest('.labels, .physio-labels, script, style, svg, .boot') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 2 || r.height < 2 || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue;
      // Visible = the element on top at the run's centre is this text's element (or inside / around it).
      const cx = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2));
      const cy = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
      const top = document.elementFromPoint(cx, cy);
      if (!top || !(top === el || el.contains(top) || top.contains(el))) continue;
      textRuns.push({ el, text: n.nodeValue.trim().slice(0, 40), r });
    }
  }
  const desc = (el) => {
    const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return el.tagName.toLowerCase() + cls;
  };
  const overlaps = [];
  for (let i = 0; i < textRuns.length; i++)
    for (let j = i + 1; j < textRuns.length; j++) {
      const a = textRuns[i];
      const b = textRuns[j];
      if (a.el === b.el) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      // Line boxes of adjacent lines touch by a pixel or two; demand a real overlap of the glyph boxes.
      if (w > 3 && h > Math.min(a.r.height, b.r.height) * 0.35) overlaps.push(`"${a.text}" (${desc(a.el)}) × "${b.text}" (${desc(b.el)})`);
    }
  const labels = [...document.querySelectorAll('.labels .label, .physio-labels > *')]
    .filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.textContent.trim())
    .map((e) => ({ k: e.dataset.k, t: `${e.textContent.trim().slice(0, 30)} [${e.dataset.k ?? ''}]`, r: (e.querySelector('.lt') ?? e).getBoundingClientRect() }))
    .filter(({ r }) => r.width > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight);
  const labelOverlaps = [];
  for (let i = 0; i < labels.length; i++)
    for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i].r;
      const b = labels[j].r;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 4 && h > 4) labelOverlaps.push(`${labels[i].t} × ${labels[j].t}` + (window.QA_DEBUG ? ' ' + JSON.stringify([a, b].map((r) => [r.left, r.top, r.width, r.height].map(Math.round))) + JSON.stringify([labels[i].k, labels[j].k].map((k) => [window.__atlas.labelSize.get(k), window.__atlas.labelPool.get(k)?.style.transform])) : ''));
    }
  // UI chrome must not overlap (panels are translucent glass: anything under one shows through as doubled text).
  const CHROME = ['.topbar', '.rail', '.panel', '.timeline', '.geodock', '.climatedock', '.deephud', '.skyhud', '.skynext', '.studio-hub', '.studio-stage', '.quiz-prompt', '.quiz-feedback', '.quiz-summary', '.broadcast', '.show-rail .search'];
  const chrome = CHROME.flatMap((sel) => [...document.querySelectorAll(sel)].map((e) => ({ sel, e })))
    .filter(({ e }) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
    .map(({ sel, e }) => ({ sel, e, r: e.getBoundingClientRect() }))
    .filter(({ r }) => r.width > 0 && r.height > 0);
  const chromeOverlaps = [];
  for (let i = 0; i < chrome.length; i++)
    for (let j = i + 1; j < chrome.length; j++) {
      const a = chrome[i];
      const b = chrome[j];
      if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 4 && h > 4) chromeOverlaps.push(`${a.sel} × ${b.sel} (${Math.round(w)}×${Math.round(h)})`);
    }
  const labelsUnderChrome = labels
    .filter(({ r }) => chrome.some((c) => Math.min(r.right, c.r.right) - Math.max(r.left, c.r.left) > 4 && Math.min(r.bottom, c.r.bottom) - Math.max(r.top, c.r.top) > 4))
    .map(({ t }) => t);
  const brokenImgs = [...document.images].filter((im) => im.complete && im.naturalWidth === 0 && im.src && im.checkVisibility()).map((im) => im.src);
  return { textRuns: textRuns.length, overlaps: [...new Set(overlaps)], chromeOverlaps, labels: labels.length, labelOverlaps, labelsUnderChrome, brokenImgs };
}

const server = process.env.QA_BASE ? { stop() {} } : await startServer(PORT);
const browser = await launch();
const report = {};
const summary = [];

async function run(lang, vpName) {
  const ctx = await browser.newContext({ ...VIEWPORTS[vpName], locale: lang === 'az' ? 'az-AZ' : 'en-US' });
  const page = await ctx.newPage();
  const issues = { console: [], http: [], api: [] };
  page.on('console', (m) => m.type() === 'error' && issues.console.push(m.text()));
  page.on('pageerror', (e) => issues.console.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => !/ERR_ABORTED/.test(r.failure()?.errorText ?? '') && issues.http.push(`failed ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', async (r) => {
    if (r.status() >= 400) issues.http.push(`${r.status()} ${r.url()}`);
    const u = new URL(r.url());
    if (!u.pathname.startsWith('/api/')) return;
    const bytes = await r.body().then((b) => b.length).catch(() => null);
    issues.api.push({ path: u.pathname + u.search, status: r.status(), bytes });
  });
  const steps = {};
  const mobile = vpName === 'mobile';
  const tag = `${lang}-${vpName}`;
  const step = async (name, fn) => {
    try {
      await fn();
      await sleep(900);
      await page.screenshot({ path: path.join(outDir, `${tag}-${name}.png`) });
      steps[name] = await page.evaluate(inspect);
    } catch (e) {
      await page.screenshot({ path: path.join(outDir, `${tag}-${name}-FAIL.png`) }).catch(() => {});
      steps[name] = { fail: String(e?.message ?? e).split('\n')[0] };
    }
  };
  const mode = async (m) => {
    await page.click(`[data-mode-btn="${m}"]`);
    if (m === 'studio') await page.waitForFunction(() => window.__atlas.studio?.open, null, { timeout: 20000 });
    await sleep(600);
  };
  const tab = async (t) => {
    const b = page.locator(`.panel .tabs button[data-tab="${t}"]`);
    if (await b.isVisible()) await b.click();
  };
  const closeRail = () => page.evaluate(() => document.body.classList.remove('show-rail'));

  await page.goto(`${BASE}/?lang=${lang}&nointro`, { waitUntil: 'load' });
  if (process.env.QA_DEBUG) await page.evaluate(() => (window.QA_DEBUG = 1));
  await page.waitForFunction(() => window.__atlas, null, { timeout: 60000 });
  await sleep(6000);
  await page.waitForFunction(() => window.__atlas.sats?.metas?.length > 0, null, { timeout: 60000 }).catch(() => {});
  const satellites = await page.evaluate(() => window.__atlas.sats?.metas?.length ?? 0);
  // Resource Timing (same-origin): bytes the browser actually received for the big payloads.
  const payloads = await page.evaluate(() =>
    performance.getEntriesByType('resource')
      .filter((e) => /\/api\/(clouds|clouds-day|tle)(\?|$)/.test(e.name))
      .map((e) => ({ path: new URL(e.name).pathname, status: e.responseStatus, encoded: e.encodedBodySize, decoded: e.decodedBodySize })),
  );

  // ---- Space
  await step('space-now', () => tab('now'));
  await step('space-sun', () => tab('sun'));
  await step('space-launches', () => tab('launches'));
  await step('space-news', () => tab('news'));
  await step('space-iss', async () => {
    await page.evaluate(() => {
      const a = window.__atlas;
      const i = a.sats.metas.findIndex((m) => /ISS \(ZARYA\)/.test(m.name));
      a.select(a.satPick(i));
    });
    await sleep(3500);
  });
  await step('space-rail', async () => {
    await page.evaluate(() => window.__atlas.select(null, false));
    await sleep(2500);
    if (mobile) await page.evaluate(() => document.body.classList.add('show-rail'));
  });
  await closeRail();

  // ---- Geography
  await step('geo-world', async () => {
    await mode('geo');
    await tab('world');
  });
  await step('geo-layers', async () => {
    await page.evaluate(async () => {
      const a = window.__atlas;
      await Promise.all([a.toggleHumanLayer('political', true), a.toggleHumanLayer('cities', true), a.setPhysioLayers({ hydro: true, landforms: true }, false)]);
    });
    await page.evaluate(() => window.__atlas.rig.set({ kind: 'globe', lat: 42, lon: 45, dist: 2.2 }));
    await sleep(2500);
  });
  await step('geo-country', async () => {
    await page.evaluate(() => {
      const a = window.__atlas;
      a.select(a.human.countryPick(a.human.byA3.get('AZE')));
    });
    await sleep(4000);
  });
  await step('geo-compare', async () => {
    await page.evaluate(() => {
      const a = window.__atlas;
      a.human.setCompare('a', { kind: 'country', c: a.human.byA3.get('AZE') });
      a.human.setCompare('b', { kind: 'country', c: a.human.byA3.get('JPN') });
      a.openCompare();
    });
    await sleep(3500);
  });
  await step('geo-climate', async () => {
    await page.evaluate(async () => {
      const a = window.__atlas;
      a.select(null, false);
      await Promise.all([a.toggleHumanLayer('political', false), a.toggleHumanLayer('cities', false), a.toggleClimateLayer('koppen', true)]);
      a.rig.set({ kind: 'globe', lat: 30, lon: 40, dist: 3 });
    });
    await sleep(2500);
  });
  await step('geo-atlas', async () => {
    await page.evaluate(() => window.__atlas.toggleClimateLayer('koppen', false));
    await tab('atlas');
  });
  await step('geo-rail', async () => {
    if (mobile) await page.evaluate(() => document.body.classList.add('show-rail'));
  });
  await closeRail();

  // ---- Lessons & Quiz
  await step('studio-hub', () => mode('studio'));
  await step('studio-lesson', async () => {
    await page.click('[data-start-lesson="azerbaijan-caucasus"]');
    await sleep(4000);
  });
  await step('studio-lesson-3', async () => {
    await page.click('[data-lesson-next]');
    await sleep(1200);
    await page.click('[data-lesson-next]');
    await sleep(4000);
  });
  await step('studio-quiz', async () => {
    await page.evaluate(() => window.__atlas.studio.startQuiz('countries'));
    await page.waitForFunction(() => window.__atlas.studio.awaitingQuizClick, null, { timeout: 30000 });
    await sleep(2000);
  });
  await step('studio-quiz-answer', async () => {
    await page.evaluate(() => window.__atlas.studio.handleQuizClick(40.4, 49.9));
    await sleep(3500);
  });

  // ---- Back to Space: nothing from Geography may remain
  await step('space-return', async () => {
    await mode('space');
    await sleep(2500);
  });
  steps['space-return'].leftovers = await page.evaluate(() => {
    const a = window.__atlas;
    return a.layers.filter((l) => l.visible && ['graticule', 'timezones', 'seasons', 'measure', 'hydro', 'currents', 'landforms', 'koppen', 'biomes', 'winds', 'political', 'cities', 'trade', 'cables'].includes(l.id)).map((l) => l.id);
  });

  report[tag] = { satellites, payloads, steps, ...issues };
  console.log(`${tag}: ${satellites} satellites, ${issues.api.length} /api responses, ${issues.api.filter((a) => a.status !== 200).length} non-200; ${payloads.map((p) => `${p.path} ${p.status} ${p.decoded} B`).join(', ')}`);
  for (const [name, s] of Object.entries(steps)) {
    const bad = [s.fail, ...(s.overlaps ?? []), ...(s.chromeOverlaps ?? []).map((x) => `chrome ${x}`), ...(s.labelsUnderChrome ?? []).map((x) => `label under UI: ${x}`), ...(s.labelOverlaps ?? []).map((x) => `label ${x}`), ...(s.brokenImgs ?? []).map((x) => `img ${x}`), ...(s.leftovers ?? []).map((x) => `leftover ${x}`)].filter(Boolean);
    if (bad.length) summary.push(`${tag}/${name}: ${bad.join(' | ')}`);
  }
  for (const c of issues.console) summary.push(`${tag} console: ${c}`);
  for (const c of issues.http) summary.push(`${tag} http: ${c}`);
  await ctx.close();
}

try {
  const langs = ['en', 'az'].filter((l) => !only.some((o) => o === 'en' || o === 'az') || only.includes(l));
  const vps = Object.keys(VIEWPORTS).filter((v) => !only.some((o) => o in VIEWPORTS) || only.includes(v));
  for (const lang of langs) for (const vp of vps) await run(lang, vp);
} finally {
  await browser.close();
  server.stop();
}
writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));
console.log(summary.length ? summary.join('\n') : 'CLEAN: zero console errors, failed requests, broken images, overlapping text or geography leftovers');
process.exit(summary.length ? 1 : 0);
