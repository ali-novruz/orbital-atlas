/**
 * Release-blocker (P0) checks in real Chrome, with screenshots as evidence (shots/p0/):
 *  1. one failing feed (/api/quakes) → only that feed says so, "—" not "0", no "server down" banner, no dev text
 *  2. ?mode=geo&country=AZE → the camera frames Azerbaijan and its dossier is open
 *  3. Atlas light (always day) on by default in Geography / Studio, live Sun in Space, toggle remembered
 *  4. quiz: polygon scoring (inside = Bullseye, neighbour ≠ Bullseye), hint penalty, per-category/length records
 *  5. AZ numbers / text: no thousands commas, no leftover Turkish, fixed facts
 *  6. no WebGL → explanation screen; lite profile on phones; Space feeds not started in Geography; one "Bakı" row
 * Usage: node scripts/verify_p0.mjs [outDir]   (expects a current dist/: npm run build)
 */
import { mkdirSync } from 'node:fs';
import { launch, sleep, startServer, watchErrors } from './perf/lib.mjs';

const outDir = process.argv[2] || 'shots/p0';
mkdirSync(outDir, { recursive: true });
const PORT = 5231;
const BASE = `http://localhost:${PORT}`;
const VP = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  // iPhone 14
  mobile: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  },
};

const results = [];
let failed = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

const server = await startServer(PORT);
const browser = await launch();

async function open(vp, url, { lang = 'az', light, block = [], wait = true } = {}) {
  const ctx = await browser.newContext({ ...VP[vp], locale: lang === 'az' ? 'az-AZ' : 'en-US' });
  await ctx.addInitScript(
    ([l, li]) => {
      localStorage.setItem('orbital-atlas-lang', l);
      if (li) localStorage.setItem('orbital-atlas-light', li);
    },
    [lang, light],
  );
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  for (const b of block) await page.route(`**/api/${b}*`, (route) => route.abort('connectionreset'));
  await page.goto(`${BASE}/${url}`);
  if (wait) await page.waitForFunction(() => window.__atlas && document.querySelector('.boot') === null, null, { timeout: 90000 });
  return { ctx, page, errors, requests };
}
const shot = (page, name) => page.screenshot({ path: `${outDir}/${name}.png` });

try {
  // ---- 1. one feed down ------------------------------------------------------------------------------------------
  for (const vp of ['desktop', 'mobile']) {
    const { ctx, page, errors } = await open(vp, '?nointro', { block: ['quakes'] });
    await page.waitForFunction(() => {
      return document.querySelector('[data-no-data="quakes"]') !== null;
    }, null, { timeout: 60000 });
    await sleep(2500);
    if (vp === 'mobile') {
      const tab = page.locator('.panel .tabs button[data-tab="now"]');
      if (await page.locator('.panel.collapsed').count()) await tab.tap();
      await sleep(600);
    }
    const r = await page.evaluate(() => {
      const banner = document.querySelector('.offline-banner');
      const dash = document.querySelector('[data-no-data="quakes"]');
      const dd = dash?.closest('dd');
      const dt = dd?.previousElementSibling;
      const rail = [...document.querySelectorAll('.rail button.layer')].find((b) => /Zəlzələ/.test(b.textContent));
      return {
        bannerShown: !!banner && !banner.hidden,
        bannerText: banner?.textContent ?? '',
        dash: dash?.textContent ?? null,
        row: dt ? `${dt.textContent}: ${dd.textContent}` : null,
        railMeta: rail?.querySelector('.meta')?.textContent ?? null,
        devText: /npm start|start\.cmd/.test(document.body.innerText),
        timeline: document.querySelector('.tl-head .lbl')?.textContent ?? '',
        eventsOk: !!window.__atlas && document.querySelector('[data-no-data="events"]') === null,
      };
    });
    await page.evaluate(() => document.querySelector('[data-no-data="quakes"]')?.scrollIntoView({ block: 'center' }));
    await sleep(300);
    await shot(page, `1-feed-down-${vp}`);
    check(`[${vp}] one feed down: no "server down" banner`, !r.bannerShown, r.bannerText);
    check(`[${vp}] one feed down: quakes count shows "—", not 0`, r.dash === '—', r.row ?? 'row not found');
    check(`[${vp}] one feed down: no developer text`, !r.devText);
    if (vp === 'desktop') check('[desktop] timeline summary shows "—", not 0', /—/.test(r.timeline) && !/0 M2/.test(r.timeline), r.timeline);
    check(`[${vp}] other feeds unaffected (events has data)`, r.eventsOk);
    if (vp === 'desktop') check('[desktop] rail marks Earthquakes unavailable', r.railMeta === 'əlçatmaz', String(r.railMeta));
    void errors;
    await ctx.close();
  }

  // ---- 2. ?mode=geo&country=AZE ------------------------------------------------------------------------------------
  for (const vp of ['desktop', 'mobile']) {
    const { ctx, page } = await open(vp, '?mode=geo&country=AZE');
    await sleep(9000); // intro flight (7 s) lands
    const r = await page.evaluate(() => {
      const a = window.__atlas;
      const v = a.rig.view;
      const c = a.human.byA3.get('AZE');
      return { mode: a.mode, lat: v.lat, lon: v.lon, dist: v.dist, clat: c.label[1], clon: c.label[0], sel: a.selection?.kind, title: document.querySelector('.panel')?.innerText.slice(0, 200) };
    });
    await shot(page, `2-country-AZE-${vp}`);
    const off = Math.hypot(r.lat - r.clat, r.lon - r.clon);
    check(`[${vp}] AZE deep link: camera on Azerbaijan`, r.mode === 'geo' && off < 1.5 && r.dist < 2, `view ${r.lat.toFixed(2)},${r.lon.toFixed(2)} d=${r.dist.toFixed(2)} vs ${r.clat},${r.clon}`);
    check(`[${vp}] AZE deep link: dossier open`, r.sel === 'country' && /Azərbaycan/.test(r.title ?? ''));
    await ctx.close();
  }

  // ---- 3. Atlas light -------------------------------------------------------------------------------------------------
  {
    const { ctx, page } = await open('desktop', '?mode=geo&nointro&lat=20&lon=100&dist=3.2');
    await sleep(3500);
    const on = await page.evaluate(() => ({ mix: window.__atlas.earth.material.uniforms.atlasLight.value, pressed: document.querySelector('.light-btn')?.getAttribute('aria-pressed') }));
    await shot(page, '3-atlas-light-on-desktop');
    check('Geography opens in Atlas light (always day)', on.mix === 1 && on.pressed === 'true', JSON.stringify(on));
    await page.click('.light-btn');
    await sleep(3500);
    const off = await page.evaluate(() => ({ mix: window.__atlas.earth.material.uniforms.atlasLight.value, stored: localStorage.getItem('orbital-atlas-light') }));
    await shot(page, '3-atlas-light-off-live-sun-desktop');
    check('toggle → live Sun, choice remembered', off.mix === 0 && off.stored === 'sun', JSON.stringify(off));
    await page.click('.light-btn');
    await page.click('[data-mode-btn="space"]');
    await sleep(3500);
    const sp = await page.evaluate(() => window.__atlas.earth.material.uniforms.atlasLight.value);
    check('Space always uses the live Sun', sp === 0, String(sp));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('mobile', '?mode=geo&nointro&lat=20&lon=100&dist=3.6');
    await sleep(3500);
    await shot(page, '3-atlas-light-on-mobile');
    const lay = await page.evaluate(() => {
      const p = document.querySelector('.panel').getBoundingClientRect();
      const small = [...document.querySelectorAll('.topbar button, .mode-btn, .panel .tabs button')]
        .filter((b) => b.offsetParent !== null)
        .map((b) => [b, b.getBoundingClientRect()])
        .filter(([, r]) => r.width < 43.5 || r.height < 43.5)
        .map(([b, r]) => `${b.className || b.textContent.trim()} ${Math.round(r.width)}×${Math.round(r.height)}`);
      return { panelH: p.height, vh: innerHeight, small };
    });
    check('[mobile] opening panel folded (globe free)', lay.panelH < lay.vh * 0.12, `panel ${Math.round(lay.panelH)} px of ${lay.vh}`);
    check('[mobile] top-bar / mode / tab touch targets ≥ 44 px', lay.small.length === 0, lay.small.join(', '));
    await ctx.close();
  }

  // ---- 4. Quiz scoring -------------------------------------------------------------------------------------------------
  {
    const { ctx, page } = await open('desktop', '?quiz=countries&nointro');
    await page.waitForFunction(() => window.__atlas.studio?.quizActive && window.__atlas.human.political.status === 'ready', null, { timeout: 60000 });
    await sleep(1500);
    const r = await page.evaluate(() => window.__atlas.studio.__p0Probe?.() ?? null);
    if (r === null) check('quiz probe hook present (studio.__p0Probe)', false, 'controller has no __p0Probe');
    else {
      check('quiz: click inside target polygon = Bullseye (1000)', r.inside.verdict === 'perfect' && r.inside.points === 1000, JSON.stringify(r.inside));
      check('quiz: click in neighbouring country ≠ Bullseye', r.neighbour.verdict !== 'perfect' && r.neighbour.points < 1000, JSON.stringify(r.neighbour));
      check('quiz: area target (polygon) inside = Bullseye', r.area.verdict === 'perfect', JSON.stringify(r.area));
      check('quiz: river target scored by distance to the line', r.river.verdict === 'perfect' || r.river.verdict === 'great', JSON.stringify(r.river));
      check('quiz: hint costs points', r.hint.points < r.inside.points, JSON.stringify(r.hint));
      check('quiz: records per category and length', r.recordKeys.some((k) => /countries.*(5|10)/.test(k)), r.recordKeys.join(', '));
    }
    await shot(page, '4-quiz-desktop');
    // On screen: an Azerbaijan question answered with a click in Yerevan (Armenia) — partial credit, not a Bullseye.
    await page.evaluate(() => window.__atlas.studio.__p0Place('c-aze'));
    await sleep(600);
    await page.evaluate(() => window.__atlas.studio.handleQuizClick(40.18, 44.51));
    await sleep(4500);
    const fb = await page.evaluate(() => document.querySelector('.quiz-feedback')?.innerText.replace(/\s+/g, ' ') ?? '');
    await shot(page, '4-quiz-neighbour-click-desktop');
    check('quiz on screen: Yerevan for Azerbaijan → no Bullseye', fb.length > 0 && !/Bullseye|Hədəfin mərkəzi|1\s?000/.test(fb), fb.slice(0, 120));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('mobile', '?quiz=countries&nointro');
    await page.waitForFunction(() => window.__atlas.studio?.quizActive, null, { timeout: 60000 });
    await sleep(2500);
    const r = await page.evaluate(() => {
      const card = document.querySelector('.quiz-prompt')?.getBoundingClientRect();
      const small = [...document.querySelectorAll('.quiz-prompt button, .quiz-feedback button')]
        .filter((b) => b.offsetParent !== null)
        .map((b) => b.getBoundingClientRect())
        .filter((x) => x.width < 43.5 || x.height < 43.5).length;
      return { cardH: card?.height ?? 0, vh: innerHeight, small };
    });
    await shot(page, '4-quiz-mobile');
    check('[mobile] quiz card leaves the globe visible (< 30% height)', r.cardH > 0 && r.cardH < r.vh * 0.3, `card ${Math.round(r.cardH)} px`);
    check('[mobile] quiz touch targets ≥ 44 px', r.small === 0, `${r.small} smaller`);
    await ctx.close();
  }

  // ---- 5. AZ numbers & text ----------------------------------------------------------------------------------------
  {
    const { ctx, page } = await open('desktop', '?mode=geo&country=AZE&nointro');
    await sleep(4000);
    const r = await page.evaluate(() => {
      const txt = document.body.innerText;
      return {
        commaThousands: [...txt.matchAll(/(?<![\d,.])\d{1,3}(,\d{3})+(?![\d,])/g)].map((m) => m[0]).slice(0, 10),
        turkish: [...txt.matchAll(/\b(Biyom\w*|İpucu|hava durumu|Gamışdağ)\b/gi)].map((m) => m[0]),
      };
    });
    await shot(page, '5-az-numbers-desktop');
    check('AZ: no English thousands commas in the UI', r.commaThousands.length === 0, r.commaThousands.join(' | '));
    check('AZ: no leftover Turkish terms on screen', r.turkish.length === 0, r.turkish.join(', '));
    const n = await page.evaluate(() => {
      const el = document.querySelector('.panel');
      return /86 600\s*km²/.test(el.innerText) || /86 600\s*km²/.test(el.innerText);
    });
    check('AZ: area "86 600 km²" (space-grouped)', n);
    await ctx.close();
  }

  // ---- 6. robustness ------------------------------------------------------------------------------------------------
  {
    const { ctx, page } = await open('desktop', '?nowebgl', { wait: false });
    await page.waitForSelector('.webgl-error', { timeout: 15000 });
    const t = await page.textContent('.webgl-error');
    await shot(page, '6-no-webgl-desktop');
    check('no WebGL → explanation screen (AZ)', /3D qrafika əlçatan deyil/.test(t), t.slice(0, 60));
    await ctx.close();
  }
  {
    const { ctx, page, requests } = await open('mobile', '?mode=geo&nointro');
    await sleep(6000);
    const big = requests.filter((u) => /_8k\.|earth_height_hi|earth_height_patches/.test(u));
    check('[mobile] lite profile: no 8K maps / 3′ grid / 1′ patches', big.length === 0, big.join(', '));
    const space = requests.filter((u) => /\/api\/(tle|news|launches|crew|neo|flybys|deep|kp|wind|mag|xrays|flares|scales|aurora)\b/.test(u));
    check('Geography boot does not start Space feeds', space.length === 0, space.map((u) => u.split('/api/')[1]).join(', '));
    await ctx.close();
  }
  {
    const { ctx, page } = await open('desktop', '?mode=geo&nointro');
    await page.click('.search input');
    await page.keyboard.type('Bakı', { delay: 40 });
    await sleep(3500);
    const rows = await page.$$eval('.results button', (bs) => bs.map((b) => b.innerText.replace(/\s+/g, ' ')));
    await shot(page, '6-search-baku-desktop');
    const baku = rows.filter((r) => /^Bak(ı|u)(?!\p{L})/u.test(r));
    check('search "Bakı": one Baku row', baku.length === 1, rows.join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
