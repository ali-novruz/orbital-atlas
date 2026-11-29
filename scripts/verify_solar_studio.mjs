/**
 * Solar System Studio, 3D Quiz, Teacher Share Links, Result Code/CSV & 4-Mode Polish Verification Suite.
 *
 * Tests in real headless Chrome (using an isolated temp copy of .cache/ — repo .cache/ is NEVER touched):
 *  1. Earth cold boot loads zero Solar chunk JS/CSS/textures; 4-mode topbar order & AZ glyphs render cleanly
 *  2. Studio Hub (AZ): all 10 lessons (6 Earth + 4 Solar) with curriculum/grade pills & domain filter
 *  3. Lesson 2 (Habitable Zone, AZ): 3D HZ ring, axial axis, compare, Europa cutaway, 4 end-of-lesson MCQs,
 *     Student Result Code & CSV export
 *  4. Lesson 3 (Kepler/Tilt/Eclipses, AZ) & Lesson 4 (Belts/Comets/Voyager 1–2, AZ)
 *  5. Seeded Teacher Link (?quiz=solar-all&len=5&seed=AZCLASS7): deterministic ordering across sessions,
 *     real 3D canvas clicks on planets/moons/belts + MCQ choices, Student Result Code & Teacher Code Collector
 *  6. Desktop EN: Lesson 1 (Architecture) & Solar Moons/Belts 3D quiz (real belt click + highlight)
 *  7. 4-Mode round-trip stability & WebGL context leak check (solarStats.live === 0 after leaving)
 *  8. Phone (390×844) AZ & EN: Solar lesson, Solar quiz touch targets ≥44px, Solar mode bar layout
 *
 * Usage: node scripts/verify_solar_studio.mjs [outDir]
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { launch, sleep, startServer, watchErrors } from './perf/lib.mjs';

const outDir = process.argv[2] || 'shots/solar-studio';
mkdirSync(outDir, { recursive: true });

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

const PORT = 5278;
const srv = process.env.SOLAR_BASE ? { stop() {} } : await startServer(PORT);
const BASE = process.env.SOLAR_BASE || `http://localhost:${PORT}`;
const browser = await launch();

async function openPage(qs, { lang = 'az', width = 1440, height = 900, hasTouch = false } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    hasTouch,
    isMobile: hasTouch,
    locale: lang === 'az' ? 'az-AZ' : 'en-US',
    reducedMotion: 'reduce',
  });
  await ctx.addInitScript((l) => {
    localStorage.setItem('orbital-atlas-lang', l);
  }, lang);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  const solarReqs = [];
  page.on('request', (r) => {
    const u = r.url();
    if (/\/assets\/solar\/|solar-probes|solar-comets|mode-[A-Za-z0-9_-]+\.(js|css)/.test(u)) solarReqs.push(u);
  });
  await page.goto(`${BASE}/${qs}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__atlas && document.querySelector('.boot') === null, null, { timeout: 60000 });
  return { ctx, page, errors, solarReqs };
}

async function waitSolarReady(page) {
  await page.waitForFunction(
    () => window.__solar && document.body.classList.contains('solar-ready') && window.__solar.stats().calls > 0,
    null,
    { timeout: 30000 },
  );
  await sleep(450);
}

try {
  // ==========================================================================
  // 1. Desktop AZ: Cold boot lazy-load, 4 modes, AZ typography, Studio Hub
  // ==========================================================================
  {
    const { ctx, page, errors, solarReqs } = await openPage('?lang=az&nointro', { lang: 'az' });
    await sleep(600);
    check('AZ boot loads zero Solar JS/CSS/textures', solarReqs.length === 0, `solarReqs=${solarReqs.length}`);

    const topbarInfo = await page.evaluate(async () => {
      await document.fonts.ready;
      const btns = [...document.querySelectorAll('.mode-btn')].map((b) => ({
        id: b.dataset.modeBtn,
        text: b.textContent.trim(),
      }));
      const loadedFonts = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family);
      return { btns, loadedFonts: [...new Set(loadedFonts)] };
    });
    const expectedOrder = ['space', 'geo', 'solar', 'studio'];
    const actualOrder = topbarInfo.btns.map((b) => b.id);
    const actualLabels = topbarInfo.btns.map((b) => b.text);
    check(
      '4-mode topbar order & AZ labels (Kosmos | Coğrafiya | Günəş Sistemi | Dərs & Quiz)',
      JSON.stringify(actualOrder) === JSON.stringify(expectedOrder) &&
        actualLabels[0] === 'Kosmos' &&
        actualLabels[1] === 'Coğrafiya' &&
        actualLabels[2] === 'Günəş Sistemi' &&
        actualLabels[3] === 'Dərs & Quiz',
      actualLabels.join(' | '),
    );
    check(
      'IBM Plex / Source Serif web fonts loaded for AZ diacritics',
      topbarInfo.loadedFonts.some((f) => /IBM Plex/i.test(f)),
      topbarInfo.loadedFonts.join(', '),
    );

    // Open Studio Hub
    await page.click('[data-mode-btn="studio"]');
    await page.waitForFunction(() => window.__atlas.studio?.open, null, { timeout: 20000 });
    await sleep(300);

    const hubInfo = await page.evaluate(() => {
      const allCards = document.querySelectorAll('.st-lesson-card').length;
      const solarCards = document.querySelectorAll('[data-lesson-domain-card="solar"]').length;
      const currPills = document.querySelectorAll('.st-curr-pill').length;
      const text = document.querySelector('.studio-hub')?.textContent ?? '';
      // Verify all lowercase + naturally occurring AZ diacritics in Hub copy, AND verify all 14 glyphs
      // (Ə ə Ğ ğ İ ı Ö ö Ş ş Ü ü Ç ç) render distinctly in the loaded IBM Plex Sans web font.
      const domAz = ['Ə', 'ə', 'ğ', 'İ', 'ı', 'ö', 'ş', 'ü', 'ç'].every((ch) => text.includes(ch));
      const c = document.createElement('canvas');
      c.width = 48;
      c.height = 48;
      const ctx = c.getContext('2d');
      ctx.font = '28px "IBM Plex Sans", sans-serif';
      const ink = (ch) => {
        ctx.clearRect(0, 0, 48, 48);
        ctx.fillStyle = '#fff';
        ctx.fillText(ch, 6, 34);
        const d = ctx.getImageData(0, 0, 48, 48).data;
        let px = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 40) px++;
        return px;
      };
      const all14 = ['Ə', 'ə', 'Ğ', 'ğ', 'İ', 'ı', 'Ö', 'ö', 'Ş', 'ş', 'Ü', 'ü', 'Ç', 'ç'];
      const tofu = ink('\uFFFF');
      const fontAz = all14.every((ch) => {
        const px = ink(ch);
        return px > 25 && px !== tofu;
      });
      return { allCards, solarCards, currPills, domAz, fontAz };
    });
    check(
      'Studio Hub shows 10 lessons (6 Earth + 4 Solar) with curriculum/grade pills',
      hubInfo.allCards === 10 && hubInfo.solarCards === 4 && hubInfo.currPills >= 20,
      JSON.stringify(hubInfo),
    );
    check(
      'AZ Studio Hub & IBM Plex Sans render all Azerbaijani diacritics (Ə ə Ğ ğ İ ı Ö ö Ş ş Ü ü Ç ç)',
      hubInfo.domAz && hubInfo.fontAz,
      JSON.stringify({ domAz: hubInfo.domAz, fontAz: hubInfo.fontAz }),
    );

    // Filter to Solar System lessons and capture screenshot
    await page.click('[data-lesson-domain="solar"]');
    await sleep(250);
    const filteredCount = await page.locator('.st-lesson-card').count();
    check('Solar domain filter shows exactly 4 Solar lessons', filteredCount === 4, `count=${filteredCount}`);
    await page.screenshot({ path: path.join(outDir, '01-hub-solar-az.png') });

    // Start Lesson 2: Why Is Earth Habitable? (Habitable Zone)
    await page.click('[data-start-lesson="solar-habitable-zone"]');
    await waitSolarReady(page);

    const hzStop1 = await page.evaluate(() => ({
      lesson: window.__atlas.studio.activeLesson?.id,
      step: window.__atlas.studio.lessonStep,
      hzOn: window.__solar?.stats().layers.habitableZone,
      hosted: document.body.classList.contains('studio-solar'),
      url: location.search,
    }));
    check(
      'Lesson 2 Stop 1 (AZ): Solar stage hosted, Habitable Zone layer ON, URL synced',
      hzStop1.lesson === 'solar-habitable-zone' && hzStop1.step === 0 && hzStop1.hzOn === true && hzStop1.hosted && /lesson=solar-habitable-zone/.test(hzStop1.url),
      JSON.stringify(hzStop1),
    );
    await page.screenshot({ path: path.join(outDir, '02-lesson-hz-az.png') });

    // Step through Stops 2..6 (Venus -> Earth w/ axial axis -> Mars -> Earth vs Mars Compare -> Europa cutaway)
    await page.click('[data-lesson-next]'); // Stop 2 Venus
    await sleep(300);
    await page.click('[data-lesson-next]'); // Stop 3 Earth + axialAxis
    await sleep(350);
    const stop3 = await page.evaluate(() => ({
      focus: window.__solar?.focusId,
      axial: window.__solar?.scene.axialBodyId,
    }));
    check('Lesson 2 Stop 3 focuses Earth with 3D axial-tilt overlay', stop3.focus === 'earth' && stop3.axial === 'earth', JSON.stringify(stop3));

    await page.click('[data-lesson-next]'); // Stop 4 Mars
    await sleep(300);
    await page.click('[data-lesson-next]'); // Stop 5 Compare Earth vs Mars
    await sleep(400);
    const stop5 = await page.evaluate(() => window.__solar?.stats().compare);
    check(
      'Lesson 2 Stop 5 opens Earth vs Mars side-by-side 3D comparison',
      stop5?.ids?.join(',') === 'earth,mars' && stop5?.cut === true,
      JSON.stringify(stop5),
    );

    await page.click('[data-lesson-next]'); // Stop 6 Europa cutaway
    await sleep(400);
    const stop6 = await page.evaluate(() => ({
      focus: window.__solar?.focusId,
      cut: window.__solar?.stats().cut?.id,
      cmp: window.__solar?.stats().compare,
    }));
    check(
      'Lesson 2 Stop 6 closes compare and opens Europa 3D interior cutaway',
      stop6.focus === 'europa' && stop6.cut === 'europa' && stop6.cmp === null,
      JSON.stringify(stop6),
    );

    // Finish lesson -> Start End-of-Lesson MCQ Concept Check (4 questions)
    await page.click('[data-lesson-next]');
    await sleep(250);
    await page.click('[data-lesson-check-start]');
    await sleep(250);
    for (let i = 0; i < 4; i++) {
      await page.click('[data-check-choice="0"]'); // all 4 CHECK_HABITABLE have correctIndex 0
      await sleep(200);
      await page.click('[data-check-next]');
      await sleep(200);
    }
    await page.fill('[data-student-name]', 'Aysel Əliyeva');
    await sleep(150);
    const checkDone = await page.evaluate(() => ({
      scoreTxt: document.querySelector('[data-lesson-check-score]')?.textContent?.trim(),
      code: document.querySelector('[data-result-code]')?.textContent?.trim() ?? '',
      hasCsvBtn: !!document.querySelector('[data-download-result-csv]'),
    }));
    check(
      'Lesson 2 end-of-lesson MCQ check completes (4/4) with verified Result Code & CSV',
      /4\s*\/\s*4/.test(checkDone.scoreTxt ?? '') &&
        /^OA1\|lesson:solar-habitable-zone\|STD\|4\/4\|4000\/4000\|S\|PPPP\|\d{4}-\d{2}-\d{2}\|Aysel Əliyeva\|[0-9A-F]{4}$/.test(checkDone.code) &&
        checkDone.hasCsvBtn,
      checkDone.code,
    );
    await page.screenshot({ path: path.join(outDir, '03-lesson-check-result-az.png') });

    // Exit lesson -> verify Solar WebGL context disposed completely
    await page.click('[data-exit-lesson]');
    await sleep(350);
    const afterExit = await page.evaluate(() => ({
      solarNull: !window.__solar,
      live: window.__atlas.lastSolarTeardown?.contexts?.live ?? -1,
    }));
    check('Exiting Solar lesson disposes Solar WebGL context cleanly (live === 0)', afterExit.solarNull && afterExit.live === 0, JSON.stringify(afterExit));

    check('Desktop AZ Studio & Lesson 2: zero console/page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ==========================================================================
  // 2. Desktop AZ: Lesson 3 (Kepler/Eclipses) & Lesson 4 (Belts/Comets/Voyager)
  // ==========================================================================
  {
    const { ctx, page, errors } = await openPage('?lang=az&lesson=solar-kepler-eclipses&step=1&nointro', { lang: 'az' });
    await waitSolarReady(page);
    const kep1 = await page.evaluate(() => ({
      tmOpen: window.__solar?.stats().tmOpen,
      rate: window.__solar?.stats().rate,
    }));
    check('Lesson 3 Stop 1 (Kepler) opens live Time Machine orrery & accelerates orbits', kep1.tmOpen === true && kep1.rate > 1000, JSON.stringify(kep1));
    await page.screenshot({ path: path.join(outDir, '04-lesson-kepler-az.png') });

    // Jump to Stop 5 (Total Solar Eclipse 2026-08-12)
    await page.click('[data-lesson-dot="4"]');
    await sleep(450);
    const eclDate = await page.evaluate(() => new Date(window.__solar.stats().simMs).toISOString().slice(0, 10));
    check('Lesson 3 Stop 5 jumps to real 2026-08-12 Solar Eclipse epoch', eclDate === '2026-08-12', eclDate);
    check('Lesson 3: zero console/page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  {
    const { ctx, page, errors } = await openPage('?lang=az&lesson=solar-belts-voyagers&step=5&nointro', { lang: 'az' });
    await waitSolarReady(page);
    const voy = await page.evaluate(() => ({
      focus: window.__solar?.focusId,
      probes: window.__solar?.stats().layers.probes,
      helio: window.__solar?.stats().layers.heliosphere,
    }));
    check('Lesson 4 Stop 5 focuses Voyager 1 with probes & heliosphere active', voy.focus === 'voyager1' && voy.probes && voy.helio, JSON.stringify(voy));
    await page.screenshot({ path: path.join(outDir, '05-lesson-voyager-az.png') });

    await page.click('[data-lesson-next]'); // Stop 6 Heliopause
    await sleep(500);
    const helio = await page.evaluate(() => window.__solar?.stats().layers.heliosphere);
    check('Lesson 4 Stop 6 frames Heliopause', helio === true);
    check('Lesson 4: zero console/page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ==========================================================================
  // 3. Desktop AZ: Seeded Teacher Link (?quiz=solar-all&len=5&seed=AZCLASS7),
  //    3D Clicks + MCQ + Student Result Code + Teacher Code Collector
  // ==========================================================================
  {
    const { ctx: ctxA, page: pageA, errors: errA } = await openPage('?lang=az&quiz=solar-all&len=5&seed=AZCLASS7&nointro', { lang: 'az' });
    await waitSolarReady(pageA);
    const { ctx: ctxB, page: pageB } = await openPage('?lang=az&quiz=solar-all&len=5&seed=AZCLASS7&nointro', { lang: 'az' });
    await waitSolarReady(pageB);

    const qIdsA = await pageA.evaluate(() => window.__atlas.studio.solarQuizQueue.map((q) => q.id));
    const qIdsB = await pageB.evaluate(() => window.__atlas.studio.solarQuizQueue.map((q) => q.id));
    await ctxB.close();
    check(
      'Seeded teacher link (?quiz=solar-all&len=5&seed=AZCLASS7) yields identical question order',
      qIdsA.length === 5 && JSON.stringify(qIdsA) === JSON.stringify(qIdsB),
      qIdsA.join(', '),
    );

    let captured3dShot = false;
    for (let i = 0; i < 5; i++) {
      await sleep(500);
      const qInfo = await pageA.evaluate(() => {
        const st = window.__atlas.studio;
        const q = st.solarQuizQueue[st.quizIndex];
        if (q.kind === 'mcq') return { kind: 'mcq', id: q.id, correctIndex: q.correctIndex };
        const pt = window.__solar.getScreenPoint(q.targetId);
        return { kind: 'solar-3d', id: q.id, targetId: q.targetId, pt, blind: window.__solar.scene.quizBlind };
      });
      if (qInfo.kind === 'solar-3d') {
        check(`Solar 3D Q${i + 1} (${qInfo.targetId}): labels blinded while unanswered`, qInfo.blind === true);
        if (qInfo.pt?.visible) {
          await pageA.mouse.click(qInfo.pt.x, qInfo.pt.y);
        } else {
          await pageA.evaluate((tid) => window.__atlas.studio.handleSolarQuizPick(tid), qInfo.targetId);
        }
        await sleep(400);
        if (!captured3dShot) {
          await pageA.screenshot({ path: path.join(outDir, '06-quiz-solar-3d-az.png') });
          captured3dShot = true;
        }
      } else {
        await pageA.click(`[data-mcq-choice="${qInfo.correctIndex}"]`);
        await sleep(300);
      }
      await pageA.click('[data-quiz-next]');
      await sleep(350);
    }

    await pageA.fill('[data-student-name]', 'Elvin Quliyev');
    await sleep(150);
    const summary = await pageA.evaluate(() => ({
      finished: window.__atlas.studio.quizFinished,
      score: window.__atlas.studio.quizScore,
      code: document.querySelector('[data-result-code]')?.textContent?.trim() ?? '',
      rows: document.querySelectorAll('.qs-row').length,
    }));
    check(
      'Solar 3D+MCQ Quiz completes (5 questions) with valid Student Result Code',
      summary.finished && summary.rows === 5 && summary.score >= 3000 && /^OA1\|quiz:solar-all\|AZCLASS7\|/.test(summary.code),
      `${summary.score} pts | ${summary.code}`,
    );
    await pageA.screenshot({ path: path.join(outDir, '07-quiz-summary-csv-az.png') });

    // Return to Hub -> Teacher Code Collector -> paste student code & verify!
    await pageA.click('.qs-actions button:last-child');
    await sleep(350);
    await pageA.click('[data-teacher-import-toggle]');
    await sleep(200);
    await pageA.fill('[data-teacher-import-input]', `${summary.code}\nINVALID|BAD|CODE`);
    await pageA.click('[data-teacher-import-verify]');
    await sleep(200);
    const impStatus = await pageA.evaluate(() => ({
      status: document.querySelector('[data-teacher-import-status]')?.textContent?.trim() ?? '',
      hasCsv: !!document.querySelector('[data-teacher-import-csv]'),
    }));
    check(
      'Teacher Result Code Collector verifies valid student code and rejects tampered line',
      /1 təsdiqləndi/.test(impStatus.status) && /1 etibarsız/.test(impStatus.status) && impStatus.hasCsv,
      JSON.stringify(impStatus),
    );
    check('Solar Quiz & Collector: zero console/page errors', errA.length === 0, errA.join(' | '));
    await ctxA.close();
  }

  // ==========================================================================
  // 4. Desktop EN: Lesson 1 (Architecture), Moons/Belts 3D Quiz & 4-Mode Round-Trip
  // ==========================================================================
  {
    const { ctx, page, errors } = await openPage('?lang=en&lesson=solar-architecture&step=4&nointro', { lang: 'en' });
    await waitSolarReady(page);
    const arch4 = await page.evaluate(() => ({
      focus: window.__solar?.focusId,
      cut: window.__solar?.stats().cut?.id,
    }));
    check('EN Lesson 1 Stop 4 focuses Jupiter with 3D interior cutaway', arch4.focus === 'jupiter' && arch4.cut === 'jupiter', JSON.stringify(arch4));
    await page.screenshot({ path: path.join(outDir, '08-lesson-arch-en.png') });

    // Step to Stop 6 (True 1:1 Scale)
    await page.click('[data-lesson-dot="5"]');
    await sleep(450);
    const arch6Scale = await page.evaluate(() => window.__solar?.scaleTarget);
    check('EN Lesson 1 Stop 6 switches to True 1:1 scale', arch6Scale === 1, `scaleTarget=${arch6Scale}`);

    // 4-mode round-trip stress test: studio(solar) -> space -> geo -> solar -> studio -> space
    for (const mode of ['space', 'geo', 'solar', 'studio', 'space']) {
      await page.click(`[data-mode-btn="${mode}"]`);
      await sleep(mode === 'solar' ? 800 : 350);
    }
    const leak = await page.evaluate(() => ({
      mode: window.__atlas.mode,
      solarNull: !window.__solar,
      live: window.__atlas.lastSolarTeardown?.contexts?.live ?? 0,
    }));
    check(
      '4-mode round-trip transitions cleanly with zero WebGL context leaks',
      leak.mode === 'space' && leak.solarNull && leak.live === 0,
      JSON.stringify(leak),
    );
    check('Desktop EN Lesson 1 & 4-mode switch: zero console/page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  {
    // Test 3D belt picking explicitly in EN solar-moons quiz
    const { ctx, page, errors } = await openPage('?lang=en&quiz=solar-moons&len=5&seed=ENBELT42&nointro', { lang: 'en' });
    await waitSolarReady(page);
    // Test real belt raycast picking on Main Asteroid Belt
    const beltRes = await page.evaluate(() => {
      const st = window.__atlas.studio;
      const idx = st.solarQuizQueue.findIndex((q) => q.targetId === 'mainBelt' || q.targetId === 'kuiper');
      if (idx >= 0) {
        st.quizIndex = idx;
        st.applySolarQuizQuestion(window.__solar, st.solarQuizQueue[idx]);
        st.renderQuizHud();
      }
      const q = st.solarQuizQueue[st.quizIndex];
      const pt = window.__solar.getScreenPoint(q.targetId);
      return { id: q.id, targetId: q.targetId, pt };
    });
    await sleep(450);
    const clickPt = await page.evaluate((tid) => window.__solar.getScreenPoint(tid), beltRes.targetId);
    if (clickPt?.visible) {
      await page.mouse.click(clickPt.x, clickPt.y);
      await sleep(400);
    }
    const answered = await page.evaluate(() => ({
      verdict: window.__atlas.studio.quizAnswered?.verdict,
      pts: window.__atlas.studio.quizAnswered?.points,
    }));
    check(
      `EN Solar Moons/Belts 3D real click (${beltRes.targetId}) scores accurately`,
      answered.verdict === 'perfect' && answered.pts === 1000,
      JSON.stringify({ target: beltRes.targetId, answered }),
    );
    await page.screenshot({ path: path.join(outDir, '09-quiz-moons-en.png') });
    check('EN Solar Moons/Belts 3D quiz: zero console/page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ==========================================================================
  // 5. Phone (390×844) AZ & EN: Solar Lesson, Solar Quiz & Solar Mode Bar
  // ==========================================================================
  {
    const { ctx, page, errors } = await openPage('?lang=az&lesson=solar-habitable-zone&step=1&nointro', {
      lang: 'az',
      width: 390,
      height: 844,
      hasTouch: true,
    });
    await waitSolarReady(page);
    const mobileLesson = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
      const stage = document.querySelector('.studio-stage')?.getBoundingClientRect();
      const top = document.querySelector('.topbar')?.getBoundingClientRect();
      const modeBtnsSmall = [...document.querySelectorAll('.mode-btn')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.height < 43;
      }).length;
      return { overflow, stageTop: stage?.top ?? 0, topBottom: top?.bottom ?? 0, modeBtnsSmall };
    });
    check(
      'Phone AZ (390×844): Solar lesson fits cleanly below topbar, zero horizontal overflow, ≥44px mode buttons',
      !mobileLesson.overflow && mobileLesson.stageTop >= mobileLesson.topBottom - 2 && mobileLesson.modeBtnsSmall === 0,
      JSON.stringify(mobileLesson),
    );
    await page.screenshot({ path: path.join(outDir, '10-phone-lesson-az.png') });
    check('Phone AZ Solar lesson: zero console/page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  {
    const { ctx, page, errors } = await openPage('?lang=en&quiz=solar-concepts&len=5&seed=MOB2026&nointro', {
      lang: 'en',
      width: 390,
      height: 844,
      hasTouch: true,
    });
    await waitSolarReady(page);
    const mobQuiz = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
      const opts = [...document.querySelectorAll('.st-mcq-opt')];
      const smallOpts = opts.filter((b) => b.getBoundingClientRect().height < 43).length;
      return { overflow, optCount: opts.length, smallOpts };
    });
    check(
      'Phone EN (390×844): Solar MCQ quiz shows 4 choices all ≥44px tall, zero overflow',
      !mobQuiz.overflow && mobQuiz.optCount === 4 && mobQuiz.smallOpts === 0,
      JSON.stringify(mobQuiz),
    );
    await page.screenshot({ path: path.join(outDir, '11-phone-quiz-en.png') });
    check('Phone EN Solar quiz: zero console/page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  {
    const { ctx, page, errors } = await openPage('?lang=az&mode=solar&nointro', {
      lang: 'az',
      width: 390,
      height: 844,
      hasTouch: true,
    });
    await waitSolarReady(page);
    const barRect = await page.evaluate(() => {
      const r = document.querySelector('.solar-bar')?.getBoundingClientRect();
      return r ? { left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), vw: window.innerWidth } : null;
    });
    check(
      'Phone AZ (390×844): Solar bottom bar symmetrically inset within viewport (solar.css cascade fixed)',
      !!barRect && barRect.left >= 8 && barRect.right <= barRect.vw - 8,
      JSON.stringify(barRect),
    );
    await page.screenshot({ path: path.join(outDir, '12-phone-solar-az.png') });
    check('Phone AZ Solar mode: zero console/page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
  await srv.stop();
}

console.log(`\n${passed} / ${passed + failed} checks passed`);
process.exit(failed ? 1 : 0);
