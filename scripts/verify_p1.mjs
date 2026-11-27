/**
 * P1 Production Readiness, URL State, Classroom UX & Accessibility Verification Suite.
 *
 * Proves every P1 deliverable live without touching the repo's .cache/:
 *  1. Compiled production server (`node dist-server/serve.js`, no tsx) + `npm ci --omit=dev` smoke test
 *  2. Security headers (CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy),
 *     dotfile / traversal / method guards, and disk streaming for large assets
 *  3. Per-IP rate limiting (429 + Retry-After + X-RateLimit-* headers; /api/health exempt)
 *  4. ERA5 daily quota protection (proactive daily budget cap + cached cells still served HIT)
 *  5. Shareable URL state (mode, country/object, lesson, step), reload preservation, and Browser Back/Forward
 *  6. Lesson resume + adjustable reading pace (Slow/Normal/Fast, non-hardcoded duration, localStorage persistence)
 *  7. Accessibility: Space/Enter on focused buttons, panel focus management, prefers-reduced-motion (CSS + 3D),
 *     and WCAG AA contrast (>= 4.5:1) for --ink-3 across surfaces, with zero CSP/console errors (AZ & EN).
 *
 * Usage: node scripts/verify_p1.mjs [outDir]
 */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep, watchErrors } from './perf/lib.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const outDir = process.argv[2] || 'shots/p1';
mkdirSync(outDir, { recursive: true });

const results = [];
let failed = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

function startCompiledServer(port, extraEnv = {}, cwd = ROOT) {
  const proc = spawn(process.execPath, [path.join(cwd, 'dist-server', 'serve.js')], {
    cwd,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  return {
    proc,
    log: () => log,
    async waitUp() {
      const t0 = Date.now();
      for (;;) {
        try {
          if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return;
        } catch {}
        if (proc.exitCode !== null) throw new Error(`server exited:\n${log}`);
        if (Date.now() - t0 > 20000) throw new Error(`server did not start:\n${log}`);
        await sleep(150);
      }
    },
    async stop() {
      proc.kill();
      await new Promise((r) => (proc.exitCode !== null ? r() : proc.once('exit', r)));
    },
  };
}

// ============================================================================
// PART A: Security headers, static hardening, rate limit, ERA5 daily quota
// ============================================================================
const tmpA = mkdtempSync(path.join(tmpdir(), 'atlas-p1-srv-'));
const era5DirA = path.join(tmpA, 'era5');
const MOCK_PORT = 5262;
const SRV_A_PORT = 5261;
const hits = { archive: 0, forecast: 0 };

const mockOm = createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  res.setHeader('Content-Type', 'application/json');
  if (u.pathname === '/v1/archive') {
    hits.archive++;
    const time = [];
    const tm = [];
    const pr = [];
    for (let t = Date.UTC(2015, 0, 1); t <= Date.UTC(2024, 11, 31); t += 86400_000) {
      const d = new Date(t);
      time.push(d.toISOString().slice(0, 10));
      tm.push(14 - 8 * Math.cos(((d.getUTCMonth() + 0.5) / 12) * 2 * Math.PI));
      pr.push(1.2);
    }
    return res.end(JSON.stringify({ elevation: 10, daily: { time, temperature_2m_mean: tm, temperature_2m_max: tm.map((x) => x + 4), temperature_2m_min: tm.map((x) => x - 4), precipitation_sum: pr } }));
  }
  if (u.pathname === '/v1/forecast') {
    hits.forecast++;
    return res.end(JSON.stringify({ timezone: 'Asia/Baku', timezone_abbreviation: '+04', utc_offset_seconds: 14400, elevation: 10, current: { time: '2026-11-27T10:00', temperature_2m: 12 } }));
  }
  res.statusCode = 404;
  res.end('{}');
});
await new Promise((r) => mockOm.listen(MOCK_PORT, '127.0.0.1', r));

const srvA = startCompiledServer(SRV_A_PORT, {
  ATLAS_CACHE_DIR: tmpA,
  ATLAS_ERA5_DIR: era5DirA,
  ATLAS_OPEN_METEO_ARCHIVE: `http://127.0.0.1:${MOCK_PORT}`,
  ATLAS_OPEN_METEO_FORECAST: `http://127.0.0.1:${MOCK_PORT}`,
  ATLAS_ERA5_DAILY_LIMIT: '2',
  ATLAS_RL_API_MAX: '5',
  ATLAS_RL_EXPENSIVE_MAX: '6',
  ATLAS_RL_WINDOW_MS: '60000',
});

try {
  await srvA.waitUp();

  // 1. /api/health & security headers
  const hRes = await fetch(`http://127.0.0.1:${SRV_A_PORT}/api/health`);
  const hJson = await hRes.json();
  check(
    'compiled server (node dist-server/serve.js): /api/health ok with era5 metadata',
    hRes.status === 200 && hJson.ok === true && hJson.era5?.dailyLimit === 2,
    JSON.stringify(hJson),
  );
  check(
    'API security headers (nosniff, X-Frame-Options, CSP)',
    hRes.headers.get('x-content-type-options') === 'nosniff' &&
      hRes.headers.get('x-frame-options') === 'DENY' &&
      (hRes.headers.get('content-security-policy') ?? '').includes("default-src 'none'"),
    `csp=${hRes.headers.get('content-security-policy')}`,
  );

  // 2. HTML security headers + static hardening
  const idxRes = await fetch(`http://127.0.0.1:${SRV_A_PORT}/`);
  const csp = idxRes.headers.get('content-security-policy') ?? '';
  check(
    'HTML security headers (CSP, X-Frame-Options: DENY, nosniff, Referrer-Policy)',
    idxRes.status === 200 &&
      csp.includes("default-src 'self'") &&
      csp.includes("frame-ancestors 'none'") &&
      csp.includes("object-src 'none'") &&
      idxRes.headers.get('x-frame-options') === 'DENY' &&
      idxRes.headers.get('x-content-type-options') === 'nosniff' &&
      !!idxRes.headers.get('referrer-policy'),
    csp.slice(0, 100),
  );

  const dotRes = await fetch(`http://127.0.0.1:${SRV_A_PORT}/.vite/manifest.json`);
  check('static server hides dotfiles (/.vite/manifest.json → 404)', dotRes.status === 404, `status ${dotRes.status}`);

  const travRes = await fetch(`http://127.0.0.1:${SRV_A_PORT}/%2e%2e/package.json`);
  check('static server blocks path traversal (→ 403/404)', travRes.status === 403 || travRes.status === 404, `status ${travRes.status}`);

  const postRes = await fetch(`http://127.0.0.1:${SRV_A_PORT}/`, { method: 'POST' });
  check('static server rejects POST (→ 405)', postRes.status === 405 && /GET/.test(postRes.headers.get('allow') ?? ''), `status ${postRes.status}`);

  const apiPostRes = await fetch(`http://127.0.0.1:${SRV_A_PORT}/api/health`, { method: 'POST' });
  check('API rejects POST (→ 405)', apiPostRes.status === 405 && /GET/.test(apiPostRes.headers.get('allow') ?? ''), `status ${apiPostRes.status}`);

  const emptyClim = await fetch(`http://127.0.0.1:${SRV_A_PORT}/api/climate?lat=&lon=`);
  const emptyRev = await fetch(`http://127.0.0.1:${SRV_A_PORT}/api/reverse?lat=&lon=`);
  check('empty coordinates return 400 on /api/climate and /api/reverse', emptyClim.status === 400 && emptyRev.status === 400, `climate=${emptyClim.status}, reverse=${emptyRev.status}`);

  // Large binary streaming check
  const jpgStat = statSync(path.join(ROOT, 'dist', 'assets', 'earth_day_8k.jpg'));
  const jpgRes = await fetch(`http://127.0.0.1:${SRV_A_PORT}/assets/earth_day_8k.jpg`);
  const jpgBuf = await jpgRes.arrayBuffer();
  check(
    'static server streams large assets intact (earth_day_8k.jpg)',
    jpgRes.status === 200 && jpgBuf.byteLength === jpgStat.size && jpgRes.headers.get('content-type') === 'image/jpeg',
    `${jpgBuf.byteLength} B`,
  );

  // 3. ERA5 daily quota protection (limit = 2)
  const c1 = await (await fetch(`http://127.0.0.1:${SRV_A_PORT}/api/climate?lat=40.4&lon=49.9`)).json();
  const c2 = await (await fetch(`http://127.0.0.1:${SRV_A_PORT}/api/climate?lat=41.0&lon=29.0`)).json();
  const c3 = await (await fetch(`http://127.0.0.1:${SRV_A_PORT}/api/climate?lat=35.7&lon=139.7`)).json();
  const c1Hit = await (await fetch(`http://127.0.0.1:${SRV_A_PORT}/api/climate?lat=40.4&lon=49.9`)).json();
  const hAfter = await (await fetch(`http://127.0.0.1:${SRV_A_PORT}/api/health`)).json();
  check(
    'ERA5 daily quota cap allows first 2 uncached cells then blocks 3rd without hitting upstream',
    c1.cache?.normals === 'MISS' &&
      c2.cache?.normals === 'MISS' &&
      c3.normals === null &&
      c3.codes?.normals === 'quota' &&
      hits.archive === 2,
    `hits.archive=${hits.archive}, c3.codes=${JSON.stringify(c3.codes)}`,
  );
  check(
    'ERA5 cached cell still serves HIT after daily quota cap is reached',
    c1Hit.cache?.normals === 'HIT' && c1Hit.normals?.months?.length === 12 && hits.archive === 2,
    `c1Hit.cache=${JSON.stringify(c1Hit.cache)}, health=${JSON.stringify(hAfter.era5)}`,
  );

  // 4. Per-IP rate limiting (api max = 5; /api/health exempt)
  const statuses = [];
  let retryAfter = null;
  let rlBody = null;
  for (let i = 0; i < 6; i++) {
    const r = await fetch(`http://127.0.0.1:${SRV_A_PORT}/api/status`);
    statuses.push(r.status);
    if (r.status === 429) {
      retryAfter = r.headers.get('retry-after');
      rlBody = await r.json();
    }
  }
  const healthStillOk = (await fetch(`http://127.0.0.1:${SRV_A_PORT}/api/health`)).status === 200;
  check(
    'IP rate limit enforces 429 + Retry-After after limit (and exempts /api/health)',
    statuses.slice(0, 5).every((s) => s === 200) && statuses[5] === 429 && Number(retryAfter) >= 1 && rlBody?.code === 'rate_limit' && healthStillOk,
    `statuses=${statuses.join(',')}, Retry-After=${retryAfter}`,
  );
} finally {
  await srvA.stop().catch(() => {});
  mockOm.close();
  rmSync(tmpA, { recursive: true, force: true });
}

// ============================================================================
// PART B: npm ci --omit=dev clean production runtime proof
// ============================================================================
const tmpProd = mkdtempSync(path.join(tmpdir(), 'atlas-p1-prod-'));
const PROD_PORT = 5263;
let prodSrv = null;
try {
  copyFileSync(path.join(ROOT, 'package.json'), path.join(tmpProd, 'package.json'));
  copyFileSync(path.join(ROOT, 'package-lock.json'), path.join(tmpProd, 'package-lock.json'));
  copyFileSync(path.join(ROOT, 'NOTICE.md'), path.join(tmpProd, 'NOTICE.md'));
  cpSync(path.join(ROOT, 'dist'), path.join(tmpProd, 'dist'), { recursive: true });
  cpSync(path.join(ROOT, 'dist-server'), path.join(tmpProd, 'dist-server'), { recursive: true });

  const ci =
    process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'npm ci --omit=dev --no-audit --no-fund'], { cwd: tmpProd, encoding: 'utf8' })
      : spawnSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: tmpProd, encoding: 'utf8' });
  const hasSharp = existsSync(path.join(tmpProd, 'node_modules', 'sharp'));
  const hasTsx = existsSync(path.join(tmpProd, 'node_modules', 'tsx'));
  const hasVite = existsSync(path.join(tmpProd, 'node_modules', 'vite'));
  check(
    'npm ci --omit=dev installs sharp without tsx/vite devDependencies',
    ci.status === 0 && hasSharp && !hasTsx && !hasVite,
    ci.status === 0 ? `sharp=${hasSharp}, tsx=${hasTsx}, vite=${hasVite}` : (ci.stderr || ci.stdout).slice(0, 200),
  );

  if (ci.status === 0) {
    prodSrv = startCompiledServer(PROD_PORT, { ATLAS_CACHE_DIR: path.join(tmpProd, 'cache') }, tmpProd);
    await prodSrv.waitUp();
    const r1 = await fetch(`http://127.0.0.1:${PROD_PORT}/api/health`);
    const r2 = await fetch(`http://127.0.0.1:${PROD_PORT}/`);
    check('prod --omit=dev server boots and serves / + /api/health', r1.ok && r2.ok, `health=${r1.status}, index=${r2.status}`);
  }
} finally {
  if (prodSrv) await prodSrv.stop().catch(() => {});
  rmSync(tmpProd, { recursive: true, force: true });
}

// ============================================================================
// PART C: Browser E2E — URL state, Back/Forward, Reload, Lesson Resume & Pace,
//         Space/Enter focus, Panel focus, Reduced Motion, --ink-3 AA Contrast
// ============================================================================
const tmpCacheB = mkdtempSync(path.join(tmpdir(), 'atlas-p1-cache-'));
const realCache = path.join(ROOT, '.cache');
if (existsSync(realCache)) cpSync(realCache, tmpCacheB, { recursive: true });
const SRV_B_PORT = 5264;
const BASE = `http://127.0.0.1:${SRV_B_PORT}`;
const srvB = startCompiledServer(SRV_B_PORT, {
  ATLAS_CACHE_DIR: tmpCacheB,
  ATLAS_ERA5_DIR: path.join(ROOT, '.cache', 'era5'),
});
await srvB.waitUp();
const browser = await launch();

async function openPage(url, { lang = 'az', reducedMotion = 'no-preference', initScript } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: lang === 'az' ? 'az-AZ' : 'en-US',
    reducedMotion,
  });
  await ctx.addInitScript((l) => {
    localStorage.setItem('orbital-atlas-lang', l);
  }, lang);
  if (initScript) await ctx.addInitScript(initScript);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  const cspViolations = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) cspViolations.push(m.text());
  });
  await page.goto(`${BASE}/${url}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__atlas && document.querySelector('.boot') === null, null, { timeout: 60000 });
  return { ctx, page, errors, cspViolations };
}

try {
  // 5. URL sync + Browser Back/Forward + Reload + Lesson Resume + Adjustable Pace
  {
    const { ctx, page, errors, cspViolations } = await openPage('?lang=az&nointro');
    // Switch to Geo -> select Azerbaijan -> switch to Studio -> start lesson -> advance to step 3
    await page.click('[data-mode-btn="geo"]');
    await sleep(300);
    const urlGeo = await page.evaluate(() => location.search);
    check('URL syncs on Geography mode switch', /mode=geo/.test(urlGeo), urlGeo);

    await page.evaluate(async () => {
      await window.__atlas.human.ensureCountries();
      const c = window.__atlas.human.byA3.get('AZE');
      window.__atlas.select(window.__atlas.human.countryPick(c), true);
    });
    await sleep(350);
    const urlAze = await page.evaluate(() => location.search);
    check('URL syncs on country selection (country=AZE)', /mode=geo/.test(urlAze) && /country=AZE/.test(urlAze), urlAze);

    // Focus moved inside panel when country dossier opened
    const dossierFocus = await page.evaluate(() => document.querySelector('.panel')?.contains(document.activeElement) ?? false);
    check('focus moves into dossier panel when country selected', dossierFocus);

    await page.click('[data-mode-btn="studio"]');
    await page.waitForFunction(() => window.__atlas.studio?.open, null, { timeout: 20000 });
    await sleep(300);
    const studioFocus = await page.evaluate(() => document.querySelector('.studio-hub')?.contains(document.activeElement) ?? false);
    check('focus moves into Studio hub when opened', studioFocus);

    await page.click('[data-start-lesson="azerbaijan-caucasus"]');
    await page.waitForFunction(() => window.__atlas.studio?.activeLesson?.id === 'azerbaijan-caucasus', null, { timeout: 20000 });
    await sleep(500);
    const urlStep1 = await page.evaluate(() => location.search);
    check('URL syncs on lesson start (lesson + step=1)', /lesson=azerbaijan-caucasus/.test(urlStep1) && /step=1/.test(urlStep1), urlStep1);

    // Test adjustable reading pace (Slow > Normal > Fast, not hardcoded 11s)
    const paceSlow = await page.evaluate(() => {
      document.querySelector('[data-lesson-pace="slow"]').click();
      return Number(document.querySelector('[data-lesson-auto-sec]')?.dataset.lessonAutoSec);
    });
    const paceNormal = await page.evaluate(() => {
      document.querySelector('[data-lesson-pace="normal"]').click();
      return Number(document.querySelector('[data-lesson-auto-sec]')?.dataset.lessonAutoSec);
    });
    const paceFast = await page.evaluate(() => {
      document.querySelector('[data-lesson-pace="fast"]').click();
      return Number(document.querySelector('[data-lesson-auto-sec]')?.dataset.lessonAutoSec);
    });
    await page.click('[data-lesson-pace="slow"]'); // persist slow for reload test
    check(
      'lesson auto-advance pace adapts to reading speed (Slow > Normal > Fast)',
      paceSlow > paceNormal && paceNormal > paceFast && paceSlow !== 11,
      `slow=${paceSlow}s, normal=${paceNormal}s, fast=${paceFast}s`,
    );

    // Test Space key on focused "Next stop" button advances step instead of toggling auto-play!
    await page.locator('[data-lesson-next]').focus();
    await page.keyboard.press('Space');
    await sleep(450);
    const afterSpaceOnNext = await page.evaluate(() => ({
      step: window.__atlas.studio.lessonStep,
      search: location.search,
      autoPressed: document.querySelector('[data-lesson-auto]')?.getAttribute('aria-pressed'),
      focusInsideStage: document.querySelector('.studio-stage')?.contains(document.activeElement) ?? false,
    }));
    check(
      'Space on focused Next button advances stop (no auto-play collision) & keeps focus in stage',
      afterSpaceOnNext.step === 1 && /step=2/.test(afterSpaceOnNext.search) && afterSpaceOnNext.autoPressed === 'false' && afterSpaceOnNext.focusInsideStage,
      JSON.stringify(afterSpaceOnNext),
    );

    // Advance to stop 3
    await page.click('[data-lesson-next]');
    await sleep(500);
    const urlStep3 = await page.evaluate(() => location.search);
    check('URL updates to step=3 on next stop', /step=3/.test(urlStep3), urlStep3);
    await page.screenshot({ path: path.join(outDir, '1-lesson-step3-pace-az.png') });

    // Browser Back: step 3 -> step 2 -> step 1 -> Studio hub -> Geo AZE!
    await page.goBack();
    await sleep(500);
    const backStep2 = await page.evaluate(() => ({ step: window.__atlas.studio?.lessonStep, search: location.search }));
    await page.goBack();
    await sleep(500);
    const backStep1 = await page.evaluate(() => ({ step: window.__atlas.studio?.lessonStep, search: location.search }));
    await page.goBack();
    await sleep(500);
    const backHub = await page.evaluate(() => ({
      mode: window.__atlas.mode,
      lesson: window.__atlas.studio?.activeLesson?.id ?? null,
      search: location.search,
    }));
    await page.goBack();
    await sleep(700);
    const backAze = await page.evaluate(() => ({
      mode: window.__atlas.mode,
      selKind: window.__atlas.selection?.kind ?? null,
      a3: window.__atlas.selection?.data?.a3 ?? null,
      search: location.search,
    }));
    check(
      'Browser Back navigates step 3 → 2 → 1 → Studio Hub → Geo AZE cleanly',
      backStep2.step === 1 && backStep1.step === 0 && backHub.mode === 'studio' && backHub.lesson === null && backAze.mode === 'geo' && backAze.a3 === 'AZE',
      JSON.stringify({ backStep2: backStep2.step, backStep1: backStep1.step, backHub, backAze }),
    );

    // Go forward back to step 3 and RELOAD page -> must preserve exact lesson & step 3 + slow pace!
    await page.goForward();
    await sleep(300);
    await page.goForward();
    await sleep(300);
    await page.goForward();
    await sleep(300);
    await page.goForward();
    await sleep(500);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__atlas?.studio?.activeLesson?.id === 'azerbaijan-caucasus', null, { timeout: 60000 });
    await sleep(500);
    const afterReload = await page.evaluate(() => ({
      mode: window.__atlas.mode,
      lesson: window.__atlas.studio.activeLesson.id,
      step: window.__atlas.studio.lessonStep,
      pace: window.__atlas.studio.lessonPace,
      search: location.search,
    }));
    check(
      'Reload preserves shared URL lesson & step=3 + reading pace',
      afterReload.mode === 'studio' && afterReload.lesson === 'azerbaijan-caucasus' && afterReload.step === 2 && afterReload.pace === 'slow',
      JSON.stringify(afterReload),
    );

    // Exit lesson -> Studio Hub shows Resume (3/7) & Restart button!
    await page.click('[data-exit-lesson]');
    await sleep(350);
    await page.evaluate(() => document.querySelector('[data-lesson-id="azerbaijan-caucasus"]')?.scrollIntoView({ block: 'center' }));
    await sleep(150);
    await page.screenshot({ path: path.join(outDir, '2-studio-hub-resume-az.png') });
    const hubResume = await page.evaluate(() => ({
      startTxt: document.querySelector('[data-start-lesson="azerbaijan-caucasus"]')?.textContent?.trim(),
      hasRestart: !!document.querySelector('[data-restart-lesson="azerbaijan-caucasus"]'),
      progBadge: document.querySelector('[data-lesson-id="azerbaijan-caucasus"] [data-lesson-progress]')?.textContent?.trim(),
    }));
    check(
      'Studio Hub shows Continue (3/7) & Restart for in-progress lesson',
      /3\/7/.test(hubResume.startTxt ?? '') && hubResume.hasRestart && hubResume.progBadge === '3/7',
      JSON.stringify(hubResume),
    );

    // Clicking Continue resumes at step index 2 (stop 3)
    await page.click('[data-start-lesson="azerbaijan-caucasus"]');
    await sleep(500);
    const resumedStep = await page.evaluate(() => window.__atlas.studio.lessonStep);
    await page.click('[data-exit-lesson]');
    await sleep(300);
    await page.click('[data-restart-lesson="azerbaijan-caucasus"]');
    await sleep(500);
    const restartedStep = await page.evaluate(() => window.__atlas.studio.lessonStep);
    check('Lesson Continue resumes at stop 3 and Restart starts at stop 1', resumedStep === 2 && restartedStep === 0, `resumed=${resumedStep}, restarted=${restartedStep}`);

    // Sources dialog focus open & Esc restore + Space on focused mode button (no clock pause)
    await page.click('[data-mode-btn="space"]');
    await sleep(350);
    const srcFocus = await page.evaluate(() => {
      const btn = document.querySelector('.tool-cluster button[aria-label*="mənbə"], .tool-cluster button[aria-label*="source" i]');
      btn.click();
      return document.querySelector('.sources')?.contains(document.activeElement) ?? false;
    });
    await page.keyboard.press('Escape');
    await sleep(150);
    const srcClosedAndRestored = await page.evaluate(() => ({
      closed: !document.querySelector('.sources')?.classList.contains('open'),
      restored: document.activeElement?.matches('.tool-cluster button'),
    }));
    check('Sources dialog traps/moves focus on open and restores on Esc', srcFocus && srcClosedAndRestored.closed && srcClosedAndRestored.restored, JSON.stringify({ srcFocus, ...srcClosedAndRestored }));

    // Space on focused Geo button switches mode without pausing the clock
    await page.locator('[data-mode-btn="geo"]').focus();
    await page.keyboard.press('Space');
    await sleep(300);
    const afterSpaceMode = await page.evaluate(() => ({
      mode: window.__atlas.mode,
      clockLive: document.querySelector('.live-dot')?.classList.contains('off') === false,
    }));
    check('Space on focused mode button switches mode without pausing clock', afterSpaceMode.mode === 'geo' && afterSpaceMode.clockLive, JSON.stringify(afterSpaceMode));

    check('Zero console/page/CSP errors across URL & classroom flows', errors.length === 0 && cspViolations.length === 0, errors.concat(cspViolations).join(' | '));
    await ctx.close();
  }

  // 6. Direct shared link in fresh EN context + WCAG AA contrast for --ink-3
  {
    const { ctx, page, errors, cspViolations } = await openPage('?lang=en&mode=studio&lesson=azerbaijan-caucasus&step=4&nointro', { lang: 'en' });
    await page.waitForFunction(() => window.__atlas.studio?.activeLesson?.id === 'azerbaijan-caucasus' && window.__atlas.studio?.lessonStep === 3, null, { timeout: 30000 });
    await sleep(500);
    await page.screenshot({ path: path.join(outDir, '3-shared-link-step4-en.png') });
    const shared = await page.evaluate(() => ({
      step: window.__atlas.studio.lessonStep,
      title: document.querySelector('.st-stage-title')?.textContent?.trim(),
    }));
    check('Fresh shared link (?lesson=...&step=4&lang=en) opens directly at stop 4', shared.step === 3 && !!shared.title, JSON.stringify(shared));

    // WCAG 2.1 AA contrast check for --ink-3 across all dark surfaces
    const contrast = await page.evaluate(() => {
      const parseRgb = (str) => {
        const m = str.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
        return [m[0], m[1], m[2]];
      };
      const lum = ([r, g, b]) => {
        const f = (c) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratio = (a, b) => {
        const la = lum(a);
        const lb = lum(b);
        return +((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)).toFixed(2);
      };
      const probe = document.createElement('span');
      probe.style.color = 'var(--ink-3)';
      document.body.append(probe);
      const ink3 = parseRgb(getComputedStyle(probe).color);
      probe.remove();
      const rawVar = getComputedStyle(document.documentElement).getPropertyValue('--ink-3').trim();
      return {
        rawVar,
        ink3,
        onVoid: ratio(ink3, [5, 7, 11]),
        onCell: ratio(ink3, [11, 15, 22]),
        onGlass2: ratio(ink3, [13, 17, 24]),
        onElevatedCtl: ratio(ink3, [29, 34, 42]),
      };
    });
    check(
      '--ink-3 meets WCAG AA contrast (>= 4.5:1) on void, cell, glass-2, and elevated controls',
      contrast.onVoid >= 4.5 && contrast.onCell >= 4.5 && contrast.onGlass2 >= 4.5 && contrast.onElevatedCtl >= 4.5,
      JSON.stringify(contrast),
    );
    check('Zero console/CSP errors on direct shared EN link', errors.length === 0 && cspViolations.length === 0, errors.concat(cspViolations).join(' | '));
    await ctx.close();
  }

  // 7. prefers-reduced-motion: reduce (CSS + 3D camera + shader anim time)
  {
    const { ctx, page, errors } = await openPage('?lang=en&mode=geo&nointro', { lang: 'en', reducedMotion: 'reduce' });
    await sleep(400);
    const rm = await page.evaluate(async () => {
      const a = window.__atlas;
      const t0 = a.ctx.t;
      a.rig.flyTo({ kind: 'globe', lat: 40.4, lon: 49.9, dist: 1.8 }, 4.0);
      const transitioningImmediately = a.rig.transitioning;
      await new Promise((r) => setTimeout(r, 450));
      const t1 = a.ctx.t;
      const dotAnim = getComputedStyle(document.querySelector('.live-dot'), '::before').animationName;
      return {
        matches: matchMedia('(prefers-reduced-motion: reduce)').matches,
        transitioningImmediately,
        tDelta: +(t1 - t0).toFixed(4),
        dotAnim,
      };
    });
    await page.screenshot({ path: path.join(outDir, '4-reduced-motion-en.png') });
    check(
      'prefers-reduced-motion disables flyTo transitions, pauses decorative shader time & stops CSS pulse',
      rm.matches && !rm.transitioningImmediately && rm.tDelta === 0 && rm.dotAnim === 'none',
      JSON.stringify(rm),
    );
    check('Zero errors under prefers-reduced-motion', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 8. Quiz Enter/Space collision guard on focused Quit button after answering
  {
    const { ctx, page, errors } = await openPage('?lang=en&quiz=countries&nointro', { lang: 'en' });
    await page.waitForFunction(() => window.__atlas.studio?.awaitingQuizClick, null, { timeout: 60000 });
    await page.click('[data-quiz-skip]');
    await page.waitForFunction(() => !!document.querySelector('.quiz-feedback:not([hidden])'), null, { timeout: 10000 });
    const fbFocus = await page.evaluate(() => document.activeElement?.matches('[data-quiz-next]') ?? false);
    check('Quiz answer feedback moves focus to Next question button', fbFocus);
    // Move focus to Quit quiz button and press Enter -> must quit quiz, NOT advance to next question!
    await page.locator('[data-exit-quiz]').focus();
    await page.keyboard.press('Enter');
    await sleep(300);
    const quitAfterEnter = await page.evaluate(() => !window.__atlas.studio.quizActive);
    check('Enter on focused Quit Quiz button quits quiz instead of advancing question', quitAfterEnter);
    check('Zero errors in Quiz keyboard check', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
  await srvB.stop().catch(() => {});
  rmSync(tmpCacheB, { recursive: true, force: true });
}

// Verify NOTICE.md and Dockerfile exist with required license disclosures
const noticeTxt = readFileSync(path.join(ROOT, 'NOTICE.md'), 'utf8');
const dockerTxt = readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
check(
  'NOTICE.md explicitly documents TeleGeography (CC BY-NC-SA 3.0) and OpenSky non-commercial terms',
  /TeleGeography/i.test(noticeTxt) && /CC BY-NC-SA 3\.0/i.test(noticeTxt) && /OpenSky/i.test(noticeTxt) && /non-commercial/i.test(noticeTxt),
);
check(
  'Dockerfile is multi-stage, uses npm ci --omit=dev, non-root USER, and /api/health HEALTHCHECK',
  /AS builder/.test(dockerTxt) && /npm ci --omit=dev/.test(dockerTxt) && /USER node/.test(dockerTxt) && /\/api\/health/.test(dockerTxt),
);

console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
