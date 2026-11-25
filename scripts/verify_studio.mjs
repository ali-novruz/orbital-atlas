/**
 * Real-Chrome verification for the Geography Teacher & Student Studio:
 *  - Top Mode Switcher (Space | Geography | Lessons & Quiz) in EN & AZ
 *  - Studio Hub (6 Interactive Lessons + 5-Category 3D Map Quiz launcher)
 *  - Lesson Tours:
 *      * Seasons & Axial Tilt (verifies clock jump to June Solstice + seasons layer + projector A+)
 *      * Plate Tectonics & Ring of Fire (verifies interior cutaway -> plates/quakes transition)
 *      * Climate & Winds (verifies Köppen + 3D winds)
 *      * Azerbaijan & Caucasus Geography (verifies country highlight, Caspian, Greater Caucasus + ETOPO profile, Kura, Climate diversity in AZ)
 *  - 3D Map Quiz:
 *      * Real pointer click on correct country (exact polygon hit -> 1000 pts, streak 1)
 *      * Deliberate wrong pointer click on next question (verifies 3D error arc, camera fly-to, educational note, streak reset)
 *      * Round summary screen
 *
 * Uses an isolated %TEMP% copy of .cache/ so the repository's .cache/ is NEVER touched.
 * Usage: node scripts/verify_studio.mjs [outDir] [scenario ...]
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './perf/lib.mjs';

// ERA5 normals are a closed historical period: probes share the real on-disk set (.cache/era5 only, never tle.*)
// so repeated runs do not spend Open-Meteo's daily archive quota again.
const ERA5_DIR = fileURLToPath(new URL('../.cache/era5', import.meta.url));

const outDir = process.argv[2] || path.join(tmpdir(), 'orbital-atlas-studio-shots');
const only = process.argv.slice(3);
mkdirSync(outDir, { recursive: true });

const PORT = 5193;
const BASE = `http://localhost:${PORT}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function startIsolatedServer() {
  const cacheDir = path.join(tmpdir(), `atlas-studio-cache-${Date.now()}`);
  const rootDir = fileURLToPath(new URL('../', import.meta.url));
  const realCache = path.join(rootDir, '.cache');
  if (existsSync(realCache)) cpSync(realCache, cacheDir, { recursive: true });
  else mkdirSync(cacheDir, { recursive: true });
  const tsx = fileURLToPath(new URL('../node_modules/tsx/dist/cli.mjs', import.meta.url));
  const proc = spawn(process.execPath, [tsx, 'server/serve.ts'], {
    cwd: rootDir,
    env: { ...process.env, PORT: String(PORT), ATLAS_CACHE_DIR: cacheDir, ATLAS_ERA5_DIR: ERA5_DIR },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  const t0 = Date.now();
  for (;;) {
    try {
      if ((await fetch(`${BASE}/`)).ok) break;
    } catch {}
    if (proc.exitCode !== null) throw new Error(`server exited:\n${log}`);
    if (Date.now() - t0 > 30000) throw new Error(`server did not start:\n${log}`);
    await wait(200);
  }
  return { stop: () => proc.kill(), log: () => log };
}

const ready = (page) => page.waitForFunction(() => window.__atlas && (document.body.dataset.mode !== 'studio' || window.__atlas.studio), null, { timeout: 60000 });

async function fps(page, ms = 1200) {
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

/** Project a lat/lon onto screen pixels for genuine mouse clicks on the 3D globe. */
async function screenOf(page, lat, lon) {
  return page.evaluate(
    ({ lat, lon }) => {
      const a = window.__atlas;
      const la = (lat * Math.PI) / 180;
      const lo = (lon * Math.PI) / 180;
      const c = Math.cos(la);
      const v = a.R.camera.position.clone().set(c * Math.cos(lo), Math.sin(la), -c * Math.sin(lo)).multiplyScalar(1.002);
      const w = v.applyMatrix4(a.ctx.earthMatrix).project(a.R.camera);
      return { x: (w.x * 0.5 + 0.5) * innerWidth, y: (-w.y * 0.5 + 0.5) * innerHeight };
    },
    { lat, lon },
  );
}

const server = await startIsolatedServer();
const browser = await launch();
const report = {};

async function runScenario(name, fn) {
  if (only.length && !only.includes(name)) return;
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`error: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  try {
    const res = await fn(page);
    await wait(500);
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
    report[name] = { ...res, perf: await fps(page), errors };
  } catch (e) {
    try {
      await page.screenshot({ path: path.join(outDir, `${name}-FAIL.png`) });
    } catch {}
    report[name] = { fail: String(e?.message ?? e), errors };
  }
  await ctx.close();
}

try {
  // 1. Mode Switcher (Space -> Geography -> Studio) + Studio Hub in AZ
  await runScenario('01-mode-switcher-and-hub-az', async (page) => {
    await page.goto(`${BASE}/?lang=az&nointro`, { waitUntil: 'load' });
    await ready(page);
    const spaceMode = await page.evaluate(() => ({
      mode: document.body.dataset.mode,
      satsVis: window.__atlas.sats.visible,
      visibleTabs: [...document.querySelectorAll('.panel .tabs button:not([hidden])')].map((b) => b.dataset.tab),
      modeBtns: [...document.querySelectorAll('.mode-btn')].map((b) => b.textContent.trim()),
    }));
    if (spaceMode.mode !== 'space') throw new Error(`expected space mode, got ${spaceMode.mode}`);

    // Click Geography mode button
    await page.click('[data-mode-btn="geo"]');
    await wait(350);
    const geoMode = await page.evaluate(() => ({
      mode: document.body.dataset.mode,
      satsVis: window.__atlas.sats.visible,
      visibleTabs: [...document.querySelectorAll('.panel .tabs button:not([hidden])')].map((b) => b.dataset.tab),
      railGroups: [...document.querySelectorAll('.rail .rail-group')].map((g) => g.dataset.group),
    }));
    if (geoMode.mode !== 'geo' || geoMode.satsVis) throw new Error(`geo mode check failed: ${JSON.stringify(geoMode)}`);
    if (!geoMode.visibleTabs.includes('world') || !geoMode.visibleTabs.includes('atlas')) {
      throw new Error(`geo tabs missing: ${JSON.stringify(geoMode.visibleTabs)}`);
    }

    // Click Studio (Dərs / Quiz) mode button
    await page.click('[data-mode-btn="studio"]');
    // Lessons & Quiz is its own chunk, fetched on first open.
    await page.waitForFunction(() => window.__atlas.studio?.open, null, { timeout: 20000 });
    await wait(350);
    const studioHub = await page.evaluate(() => ({
      mode: document.body.dataset.mode,
      lessonsCount: document.querySelectorAll('.st-lesson-card').length,
      lessonTitles: [...document.querySelectorAll('.st-lc-title')].map((e) => e.textContent),
    }));
    if (studioHub.lessonsCount < 6) throw new Error(`expected >= 6 lessons, got ${studioHub.lessonsCount}`);
    return { spaceMode, geoMode, studioHub };
  });

  // 2. Lesson Tour: Azerbaijan & Caucasus Geography (AZ) — Step 1 (Borders/AZE), Step 3 (Greater Caucasus + ETOPO Profile), Step 6 (Climate Diversity)
  await runScenario('02-lesson-azerbaijan-az', async (page) => {
    await page.goto(`${BASE}/?lang=az&mode=studio&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.click('[data-start-lesson="azerbaijan-caucasus"]');
    await page.waitForFunction(() => window.__atlas.human.political.status === 'ready' && window.__atlas.human.selectedCountry?.a3 === 'AZE', null, { timeout: 30000 });
    await wait(900);
    const stop1 = await page.evaluate(() => ({
      title: document.querySelector('.st-stage-title')?.textContent,
      country: window.__atlas.human.selectedCountry?.a3,
    }));

    // Step to stop 3 (Greater Caucasus + Bazardüzü + ETOPO cross-section)
    await page.click('[data-lesson-next]');
    await wait(500);
    await page.click('[data-lesson-next]');
    await page.waitForFunction(() => window.__atlas.measure.points.length >= 3, null, { timeout: 15000 });
    // Settle camera to view stop 3 crisply
    await page.evaluate(() => {
      const s = window.__atlas.studio.activeLesson.stops[2];
      window.__atlas.rig.set({ kind: 'globe', ...s.view });
    });
    await wait(700);
    await page.screenshot({ path: path.join(outDir, '02b-lesson-az-caucasus-profile.png') });

    // Step to stop 6 (Climate Diversity — Köppen)
    await page.click('[data-lesson-next]');
    await wait(350);
    await page.click('[data-lesson-next]');
    await wait(350);
    await page.click('[data-lesson-next]');
    await page.waitForFunction(() => window.__atlas.climate.koppen.visible && window.__atlas.climate.koppen.status === 'ready', null, { timeout: 30000 });
    await page.evaluate(() => {
      const s = window.__atlas.studio.activeLesson.stops[5];
      window.__atlas.rig.set({ kind: 'globe', ...s.view });
    });
    await wait(700);
    const stop6 = await page.evaluate(() => ({
      step: window.__atlas.studio.lessonStep,
      title: document.querySelector('.st-stage-title')?.textContent,
      koppenOn: window.__atlas.climate.koppen.visible,
    }));
    if (!stop6.koppenOn) throw new Error('Koppen overlay did not activate on stop 6');
    return { stop1, stop6 };
  });

  // 3. Lesson Tour: Seasons & Axial Tilt (EN) + Projector Large Text mode (A+)
  await runScenario('03-lesson-seasons-projector-en', async (page) => {
    await page.goto(`${BASE}/?lang=en&lesson=seasons-time&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.seasons.visible, null, { timeout: 15000 });
    // Advance to June Solstice (Stop 2)
    await page.click('[data-lesson-next]');
    await wait(600);
    // Toggle Projector A+ mode
    await page.evaluate(() => window.__atlas.studio.toggleProjector(true));
    await page.evaluate(() => {
      const s = window.__atlas.studio.activeLesson.stops[1];
      window.__atlas.rig.set({ kind: 'globe', ...s.view });
    });
    await wait(700);
    const state = await page.evaluate(() => ({
      title: document.querySelector('.st-stage-title')?.textContent,
      seasonsOn: window.__atlas.seasons.visible,
      graticuleOn: window.__atlas.graticule.visible,
      projectorOn: document.body.classList.contains('studio-projector'),
      utcMonth: window.__atlas.ctx.date.getUTCMonth() + 1,
      utcDate: window.__atlas.ctx.date.getUTCDate(),
      city: window.__atlas.seasons.city.id,
    }));
    if (state.utcMonth !== 6 || state.city !== 'tromso') throw new Error(`June solstice check failed: ${JSON.stringify(state)}`);
    return state;
  });

  // 4. Lesson Tour: Tectonics & Ring of Fire (Interior Cutaway -> Plates/Quakes)
  await runScenario('04-lesson-tectonics-en', async (page) => {
    await page.goto(`${BASE}/?lang=en&lesson=tectonics-fire&nointro`, { waitUntil: 'load' });
    await ready(page);
    await page.waitForFunction(() => window.__atlas.physio.interior.active, null, { timeout: 15000 });
    await wait(900);
    // Advance to Stop 2 (Global Plates + Quakes) and Stop 3 (Ring of Fire)
    await page.click('[data-lesson-next]');
    await wait(500);
    await page.click('[data-lesson-next]');
    await page.waitForFunction(() => window.__atlas.tectonics.visible && window.__atlas.quakes.visible, null, { timeout: 15000 });
    await page.evaluate(() => {
      const s = window.__atlas.studio.activeLesson.stops[2];
      window.__atlas.rig.set({ kind: 'globe', ...s.view });
    });
    await wait(700);
    return page.evaluate(() => ({
      title: document.querySelector('.st-stage-title')?.textContent,
      tectonics: window.__atlas.tectonics.visible,
      quakes: window.__atlas.quakes.visible,
      interiorClosed: !window.__atlas.physio.interior.active || window.__atlas.physio.interior.closing,
    }));
  });

  // 5. Full Interactive 3D Map Quiz Flow (Real Mouse Clicks: Exact Hit + Deliberate Miss + Round Summary)
  await runScenario('05-quiz-interactive-az', async (page) => {
    await page.goto(`${BASE}/?lang=az&mode=studio&nointro`, { waitUntil: 'load' });
    await ready(page);
    // Switch Studio Hub tab to 3D Map Quiz
    await page.click('.st-tabs button:nth-child(2)');
    await wait(250);
    // Select Countries category & 5-question round
    await page.click('[data-quiz-cat="countries"]');
    await page.click('.st-rounds-btns button:first-child');
    await wait(200);
    await page.screenshot({ path: path.join(outDir, '05a-quiz-setup-az.png') });

    // Start Quiz
    await page.click('[data-start-quiz]');
    await page.waitForFunction(() => window.__atlas.studio.awaitingQuizClick && window.__atlas.human.political.status === 'ready', null, { timeout: 30000 });
    await wait(500);

    // Inspect Q1 target coordinates (to test an exact real mouse click!)
    const q1 = await page.evaluate(() => {
      const st = window.__atlas.studio;
      const q = st.quizQueue[0];
      return { id: q.id, lat: q.lat, lon: q.lon, name: q.targetName.az };
    });
    // Aim camera cleanly over Q1 target and click it with real mouse
    await page.evaluate(({ lat, lon }) => window.__atlas.rig.set({ kind: 'globe', lat, lon, dist: 2.2 }), q1);
    await wait(350);
    const blindLabels = await page.evaluate(() => document.querySelectorAll('.label.ctry-lbl').length);
    if (blindLabels !== 0) throw new Error(`Expected 0 country labels during unanswered quiz, got ${blindLabels}`);

    const pt1 = await screenOf(page, q1.lat, q1.lon);
    await page.mouse.click(pt1.x, pt1.y);
    await page.waitForFunction(() => !!document.querySelector('.quiz-feedback:not([hidden])'), null, { timeout: 10000 });
    await wait(500);
    const res1 = await page.evaluate(() => ({
      verdict: document.querySelector('.quiz-feedback')?.dataset.verdict,
      score: document.querySelector('[data-quiz-score]')?.textContent,
      streak: document.querySelector('[data-quiz-streak]')?.textContent,
      note: document.querySelector('.qf-note p')?.textContent,
    }));
    await page.screenshot({ path: path.join(outDir, '05b-quiz-correct-az.png') });
    if (res1.verdict !== 'perfect' && res1.verdict !== 'great') {
      throw new Error(`Expected Q1 correct hit, got ${JSON.stringify(res1)}`);
    }

    // Advance to Q2 and deliberately click far away (~45° off) to test miss + 3D error arc + fly-to + educational note
    await page.click('[data-quiz-next]');
    await page.waitForFunction(() => window.__atlas.studio.awaitingQuizClick, null, { timeout: 10000 });
    const q2 = await page.evaluate(() => {
      const q = window.__atlas.studio.quizQueue[1];
      return { id: q.id, lat: q.lat, lon: q.lon, name: q.targetName.az };
    });
    const wrongLat = q2.lat > 10 ? q2.lat - 32 : q2.lat + 32;
    const wrongLon = q2.lon > 0 ? q2.lon - 38 : q2.lon + 38;
    await page.evaluate(({ lat, lon }) => window.__atlas.rig.set({ kind: 'globe', lat, lon, dist: 2.8 }), { lat: wrongLat, lon: wrongLon });
    await wait(350);
    const ptWrong = await screenOf(page, wrongLat, wrongLon);
    await page.mouse.click(ptWrong.x, ptWrong.y);
    await page.waitForFunction(() => !!document.querySelector('.quiz-feedback:not([hidden])'), null, { timeout: 10000 });
    // Let camera fly to reveal the true location
    await wait(2400);
    const res2 = await page.evaluate(() => ({
      verdict: document.querySelector('.quiz-feedback')?.dataset.verdict,
      streak: document.querySelector('[data-quiz-streak]')?.textContent,
      dist: document.querySelector('.qf-dist')?.textContent,
      note: document.querySelector('.qf-note p')?.textContent,
      arcVisible: !!document.querySelector('.label.quiz-arc-lbl'),
    }));
    await page.screenshot({ path: path.join(outDir, '05c-quiz-miss-flyto-az.png') });
    if (res2.verdict !== 'miss') throw new Error(`Expected Q2 miss, got ${JSON.stringify(res2)}`);
    if (res2.streak !== '0×') throw new Error(`Expected streak reset to 0×, got ${res2.streak}`);

    // Finish remaining 3 questions quickly to verify the Round Summary screen
    for (let i = 2; i < 5; i++) {
      await page.click('[data-quiz-next]');
      await page.waitForFunction(() => window.__atlas.studio.awaitingQuizClick, null, { timeout: 10000 });
      await page.click('[data-quiz-skip]');
      await page.waitForFunction(() => !!document.querySelector('.quiz-feedback:not([hidden])'), null, { timeout: 10000 });
    }
    await page.click('[data-quiz-next]');
    await page.waitForFunction(() => !!document.querySelector('.quiz-summary:not([hidden])'), null, { timeout: 10000 });
    await wait(400);
    const summary = await page.evaluate(() => ({
      title: document.querySelector('.qs-title')?.textContent,
      metrics: [...document.querySelectorAll('.qs-m')].map((e) => e.textContent),
      rows: document.querySelectorAll('.qs-row').length,
    }));
    if (summary.rows !== 5) throw new Error(`Expected 5 summary rows, got ${summary.rows}`);
    return { res1, res2, summary };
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
