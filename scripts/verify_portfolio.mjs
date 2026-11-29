/**
 * Author badge & portfolio card, in real Chrome: AZ + EN × desktop (1440×900) + phone (390×844, touch).
 *  1. The badge reads "Ali Novruz · Portfolio ↗", sits inside the viewport and overlaps no control, panel, dock,
 *     timeline or bar in any of the four modes (Space, Geography, Solar System, Lessons & Quiz).
 *  2. Click / keyboard (Enter) opens the card: name, AZ/EN bio verbatim, both projects, every link exact with
 *     target=_blank + rel="noopener noreferrer", mailto, copy-to-clipboard; Esc and a click outside close it and
 *     focus returns to the badge; app shortcuts (H) don't fire while it is open.
 *  3. H and Broadcast (its body.broadcast-mode state) hide the badge, and it can't be clicked while hidden.
 *  4. The poster PNG carries the "alinovruz.app" imprint; index.html carries author + Open Graph tags.
 * Zero console errors. Screenshots in outDir. Usage: node scripts/verify_portfolio.mjs [outDir=shots/portfolio]
 * SOLAR_BASE=https://… runs it against a deployed site.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, sleep, startServer, watchErrors } from './perf/lib.mjs';

const outDir = process.argv[2] || 'shots/portfolio';
mkdirSync(outDir, { recursive: true });
const PORT = 5263;
const server = process.env.SOLAR_BASE ? null : await startServer(PORT);
const BASE = process.env.SOLAR_BASE || `http://localhost:${PORT}`;

const BIO = {
  az: 'Ölçəklənə bilən sistem arxitekturaları, veb tətbiqləri (FlowyPixel) və maliyyə həlləri (FinTrack) hazırlayan proqram təminatı mühəndisi.',
  en: 'Software engineer building scalable system architectures, web applications (FlowyPixel), and financial solutions (FinTrack).',
};
const PROJECT_DESC = {
  az: ['Veb-sayt və Portfolio Qurucu Xidməti', 'Şəxsi Maliyyə və Xərc İzləyicisi'],
  en: ['Website & Portfolio Builder Service', 'Personal Finance & Expense Tracker'],
};
const WANT_LINKS = [
  'https://flowypixel.com/',
  'https://fintrack.alinovruz.tech/',
  'https://www.alinovruz.app/',
  'https://alinovruz.tech/',
  'https://az.linkedin.com/in/ali-novruz-447115356',
  'https://github.com/ali-novruz/',
  'https://www.instagram.com/ali__novruz/',
];
const EMAIL = 'alinovruz29@gmail.com';
const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
// Everything the badge must stay clear of (the brand block it lives in is its own parent).
const CHROME = ['.mode-switch', '.search', '.top-tools', '.clock', '.rail', '.panel', '.timeline', '.geodock', '.climatedock', '.deephud', '.skyhud', '.skynext', '.solar-rail', '.solar-bar', '.solar-dossier', '.studio-hub', '.studio-stage', '.st-stage', '.quiz-prompt', '.toasts .toast'];

const results = [];
let failed = 0;
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

const browser = await launch();
try {
  // index.html meta
  const html = await (await fetch(`${BASE}/`)).text();
  const meta = (attr, key) => new RegExp(`<meta ${attr}="${key.replace(/[:.]/g, '\\$&')}" content="([^"]+)"`).exec(html)?.[1] ?? null;
  check('index.html: author meta = Ali Novruz', meta('name', 'author') === 'Ali Novruz');
  check(
    'index.html: Open Graph title / description / url / image',
    /^Orbital Atlas/.test(meta('property', 'og:title') ?? '') && /Ali Novruz/.test(meta('property', 'og:description') ?? '') && !!meta('property', 'og:url') && !!meta('property', 'og:image'),
    meta('property', 'og:title') ?? '',
  );
  const og = await fetch(new URL('/og-image.jpg', BASE));
  check('og:image is served (image/jpeg)', og.ok && /image\/jpeg/.test(og.headers.get('content-type') ?? ''), `${og.status} ${og.headers.get('content-type')}`);

  for (const lang of ['az', 'en']) {
    for (const [vp, opts] of Object.entries(VIEWPORTS)) {
      const L = `[${lang} ${vp}]`;
      const ctx = await browser.newContext({ ...opts, locale: lang === 'az' ? 'az-AZ' : 'en-US', acceptDownloads: true });
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
      await ctx.addInitScript(() => {
        window.__drawn = [];
        const f = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (text, ...rest) {
          window.__drawn.push(String(text));
          return f.call(this, text, ...rest);
        };
      });
      const page = await ctx.newPage();
      const errors = watchErrors(page);
      await page.goto(`${BASE}/?lang=${lang}&nointro`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__atlas && document.querySelector('.boot') === null, null, { timeout: 90000 });
      await sleep(4000);

      // 1. badge text + placement in all four modes
      const badgeText = await page.locator('.author-badge').innerText();
      check(`${L} badge reads "Ali Novruz · Portfolio ↗"`, badgeText.replace(/\s+/g, ' ').trim() === 'Ali Novruz · Portfolio ↗', JSON.stringify(badgeText));
      for (const m of ['space', 'geo', 'solar', 'studio']) {
        await page.evaluate((m) => document.querySelector(`[data-mode-btn="${m}"]`).click(), m);
        if (m === 'solar') await page.waitForFunction(() => !!window.__solar, null, { timeout: 60000 });
        await sleep(m === 'solar' ? 3500 : 2500);
        const r = await page.evaluate((sel) => {
          const b = document.querySelector('.author-badge');
          const br = b.getBoundingClientRect();
          const visible = b.checkVisibility({ opacityProperty: true, visibilityProperty: true });
          const hits = [];
          for (const s of sel)
            for (const el of document.querySelectorAll(s)) {
              if (el.contains(b) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
              const r = el.getBoundingClientRect();
              if (r.width < 1 || r.height < 1) continue;
              const w = Math.min(r.right, br.right) - Math.max(r.left, br.left);
              const h = Math.min(r.bottom, br.bottom) - Math.max(r.top, br.top);
              if (w > 0 && h > 0) hits.push(`${s} ${Math.round(w)}×${Math.round(h)}`);
            }
          // The badge is on top where it is drawn (nothing covers it).
          const top = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2);
          return {
            visible,
            inView: br.left >= 0 && br.top >= 0 && br.right <= innerWidth && br.bottom <= innerHeight,
            rect: [br.left, br.top, br.width, br.height].map(Math.round),
            hits,
            onTop: !!top && (top === b || b.contains(top)),
          };
        }, CHROME);
        check(`${L} ${m}: badge visible, on screen, on top, overlaps nothing`, r.visible && r.inView && r.onTop && r.hits.length === 0, `${JSON.stringify(r.rect)}${r.hits.length ? ' × ' + r.hits.join(', ') : ''}`);
        await page.screenshot({ path: path.join(outDir, `${lang}-${vp}-${m}.png`) });
      }
      await page.evaluate(() => document.querySelector('[data-mode-btn="space"]').click());
      await sleep(1500);

      // 2. the card
      if (vp === 'desktop') {
        await page.focus('.author-badge');
        await page.keyboard.press('Enter');
      } else await page.tap('.author-badge');
      await page.waitForFunction(() => document.querySelector('dialog.author-card')?.open, null, { timeout: 5000 });
      await sleep(400);
      const card = await page.evaluate(() => {
        const d = document.querySelector('dialog.author-card');
        const r = d.getBoundingClientRect();
        return {
          name: d.querySelector('.ac-name')?.textContent,
          role: d.querySelector('.ac-role')?.textContent,
          bio: d.querySelector('.ac-bio')?.textContent,
          projects: [...d.querySelectorAll('.ac-project')].map((a) => ({ name: a.querySelector('.acp-name').textContent, desc: a.querySelector('.acp-desc').textContent, href: a.href })),
          links: [...d.querySelectorAll('a[target]')].map((a) => ({ href: a.href, target: a.target, rel: a.rel })),
          mailto: [...d.querySelectorAll('a[href^="mailto:"]')].map((a) => a.getAttribute('href')),
          focusInside: d.contains(document.activeElement),
          inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5,
          hOverflow: d.scrollWidth > d.clientWidth + 1,
          fonts: getComputedStyle(d.querySelector('.ac-bio')).fontFamily,
        };
      });
      check(`${L} card: name + role`, card.name === 'Ali Novruz' && card.role === 'Backend Engineer', `${card.name} / ${card.role}`);
      check(`${L} card: bio verbatim`, card.bio === BIO[lang], card.bio);
      check(
        `${L} card: FlowyPixel + FinTrack with ${lang.toUpperCase()} descriptions`,
        card.projects.length === 2 && card.projects[0].name === 'FlowyPixel' && card.projects[1].name === 'FinTrack' && card.projects.every((p, i) => p.desc === PROJECT_DESC[lang][i]),
        card.projects.map((p) => `${p.name}: ${p.desc}`).join(' | '),
      );
      const hrefs = card.links.map((l) => l.href);
      check(`${L} card: every link exact`, WANT_LINKS.every((u) => hrefs.includes(u)) && hrefs.length === WANT_LINKS.length, hrefs.join(' '));
      check(`${L} card: links open a new tab with rel="noopener noreferrer"`, card.links.every((l) => l.target === '_blank' && /\bnoopener\b/.test(l.rel) && /\bnoreferrer\b/.test(l.rel)));
      check(`${L} card: mailto ${EMAIL}`, card.mailto.length >= 1 && card.mailto.every((m) => m === `mailto:${EMAIL}`));
      check(`${L} card: focus moved into the card, fully on screen, no horizontal overflow`, card.focusInside && card.inView && !card.hOverflow);
      check(`${L} card: IBM Plex Sans renders the text`, /IBM Plex Sans/.test(card.fonts), card.fonts);
      await page.screenshot({ path: path.join(outDir, `${lang}-${vp}-card.png`) });

      await page.locator('.ac-mail .ac-btn', { hasText: lang === 'az' ? 'Kopyala' : 'Copy' }).click();
      await sleep(300);
      const copied = await page.evaluate(async () => ({ status: document.querySelector('.acm-status')?.textContent, clip: await navigator.clipboard.readText() }));
      check(`${L} card: email copies to the clipboard`, copied.clip === EMAIL && copied.status === (lang === 'az' ? 'Kopyalandı' : 'Copied'), JSON.stringify(copied));

      // Shortcuts are the card's while it is open: H must not hide the chrome.
      await page.keyboard.press('h');
      await sleep(200);
      check(`${L} H inside the card does not toggle the chrome`, await page.evaluate(() => !document.body.classList.contains('chrome-off') && document.querySelector('dialog.author-card').open));
      await page.keyboard.press('Escape');
      await sleep(300);
      const afterEsc = await page.evaluate(() => ({ open: document.querySelector('dialog.author-card').open, focus: document.activeElement?.classList.contains('author-badge') }));
      check(`${L} Esc closes the card, focus back on the badge`, !afterEsc.open && afterEsc.focus, JSON.stringify(afterEsc));
      // Click outside (on the backdrop) closes it too.
      await page.locator('.author-badge').click();
      await page.waitForFunction(() => document.querySelector('dialog.author-card')?.open);
      const vw = opts.viewport;
      await page.mouse.click(6, Math.round(vw.height / 2));
      await sleep(300);
      check(`${L} click outside closes the card`, !(await page.evaluate(() => document.querySelector('dialog.author-card').open)));
      await page.evaluate(() => document.activeElement?.blur());

      // 3. H and Broadcast hide the badge
      if (vp === 'desktop') {
        await page.mouse.click(Math.round(vw.width / 2), Math.round(vw.height / 2));
        await page.keyboard.press('h');
        await sleep(400);
        const hidden = await page.evaluate(() => !document.querySelector('.author-badge').checkVisibility({ opacityProperty: true, visibilityProperty: true }));
        check(`${L} H hides the badge`, hidden);
        await page.keyboard.press('h');
        await sleep(400);
        check(`${L} H again shows it`, await page.evaluate(() => document.querySelector('.author-badge').checkVisibility({ opacityProperty: true, visibilityProperty: true })));
        // Broadcast's own state class (ui/broadcast.ts adds it on start). Starting the real Broadcast would also fly to
        // the ISS, whose KTX2 textures hit a separate, pre-existing CSP issue (Basis transcoder needs eval).
        await page.evaluate(() => document.body.classList.add('broadcast-mode'));
        await sleep(900);
        const bc = await page.evaluate(() => {
          const b = document.querySelector('.author-badge');
          const r = b.getBoundingClientRect();
          const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { visible: b.checkVisibility({ opacityProperty: true, visibilityProperty: true }), clickable: top === b || b.contains(top) };
        });
        check(`${L} Broadcast hides the badge (not clickable)`, !bc.visible && !bc.clickable, JSON.stringify(bc));
        await page.screenshot({ path: path.join(outDir, `${lang}-${vp}-broadcast.png`) });
        await page.evaluate(() => document.body.classList.remove('broadcast-mode'));
        await sleep(600);

        // 4. poster imprint
        await page.evaluate(() => (window.__drawn.length = 0));
        const dl = page.waitForEvent('download', { timeout: 60000 });
        await page.evaluate(() => window.__atlas.snapBtn.click());
        await page.waitForFunction(() => window.__atlas.snapshot?.isOpen, null, { timeout: 10000 });
        await page.keyboard.press('Escape');
        await page.keyboard.press('p');
        const d = await dl;
        const file = path.join(outDir, `${lang}-poster.png`);
        writeFileSync(file, readFileSync(await d.path()));
        const drawn = await page.evaluate(() => window.__drawn);
        check(`${L} poster PNG carries the alinovruz.app imprint`, drawn.includes('alinovruz.app') && drawn.includes('Orbital Atlas'), `${d.suggestedFilename()} · drawn: ${drawn.filter((x) => /alinovruz|Orbital/.test(x)).join(', ')}`);
      }
      check(`${L} zero console errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server?.stop();
}
writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 1));
console.log(failed ? `\n${failed} check(s) FAILED` : `\nCLEAN: ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
