/** Panel content for a sky-watch point: local conditions, the "look up" action and visible passes. */
import { moonPhaseName, moonState, moonWaxing } from '../astro/astro';
import type { Pass } from '../sky/passes';
import { PASS_COLORS } from '../sky/scene';
import { PASS_HOURS, type SkyWatch } from '../sky/watch';
import { h, ICONS, svgIcon } from './dom';
import { dur, fmtFixed, latLon, nf0 } from './format';
import { compassPoint, darkness, trs } from './i18n-sky';

export interface PlaceHooks {
  lookUp(): void;
  watch(p: Pass): void;
  focus(p: Pass): void;
  inSky(): boolean;
  exitSky(): void;
  now(): number;
}

export function placeDossier(w: SkyWatch, hooks: PlaceHooks, live: (fn: () => void) => void) {
  const s = trs();
  const place = w.place!;
  const wrap = h('div.place');
  wrap.append(
    h('p.title', {}, w.label()),
    h('p.kicker', {}, h('span', { style: 'color:#8fe6ff' }, '● '), [place.sub, s.placeKicker].filter(Boolean).join(' · ')),
  );

  const cta = hooks.inSky()
    ? h('button.btn.sky-cta', { onclick: () => hooks.exitSky() }, svgIcon(ICONS.back), s.backToGlobe)
    : h('button.btn.primary.sky-cta', { onclick: () => hooks.lookUp() }, svgIcon(ICONS.sky), s.lookUp);
  wrap.append(cta);
  if (!hooks.inSky()) wrap.append(h('p.muted.cta-hint', {}, s.lookUpHint));

  // Local conditions, live.
  const dl = h('dl.dl.num');
  const add = (k: string, v: HTMLElement | string) => dl.append(h('dt', {}, k), h('dd', {}, v));
  const t = h('span');
  const sun = h('span');
  const moon = h('span');
  add(s.placeLocalTime, t);
  add(s.placeSun, sun);
  add(s.placeMoon, moon);
  add(s.placeCoords, latLon(place.lat, place.lon));
  live(() => {
    const now = hooks.now();
    const zone = w.zoneLabel(now);
    t.textContent = `${w.localTime(now, 'dayhms')}${zone === 'UTC' ? '' : ` ${zone}`}`;
    const alt = w.sunAlt(now);
    sun.textContent = s.sunAlt(fmtFixed(alt, 1), s.dark[darkness(alt)]);
    const m = w.moonAltAz(now);
    const ms = moonState(new Date(now));
    const phase = moonPhaseName(ms.phaseAngle, moonWaxing(new Date(now)));
    moon.textContent = `${m.alt > 0 ? `${compassPoint(m.az)} ${fmtFixed(m.alt, 0)}°` : s.belowHorizon} · ${phase} ${Math.round(ms.fraction * 100)}%`;
  });
  wrap.append(dl);

  // Passes
  const sec = h('section.passes');
  sec.append(h('h2', { style: 'margin:0 0 2px' }, s.passesTitle(PASS_HOURS)), h('p.kicker', { style: 'margin:0 0 6px' }, s.passesKicker));
  if (w.status === 'waiting') sec.append(h('p.muted', {}, s.passesWaitingTle));
  else if (w.status === 'loading' && !w.passes.length) sec.append(h('p.muted', {}, s.passesLoading));
  else {
    const list = w.upcoming(hooks.now());
    if (!list.length) sec.append(h('p.dim', {}, s.passesNone(PASS_HOURS)), h('p.muted', { style: 'font-size:12px' }, s.passesWhy));
    else {
      const ul = h('ul.list.pass-list');
      for (const p of list) ul.append(h('li', {}, passRow(w, p, hooks, live)));
      sec.append(ul);
    }
  }
  sec.append(h('p.muted', { style: 'font-size:11.5px;margin-top:12px' }, s.footnote));
  wrap.append(sec);
  return wrap;
}

function passRow(w: SkyWatch, p: Pass, hooks: PlaceHooks, live: (fn: () => void) => void) {
  const s = trs();
  const name = s.satShort[p.satId] ?? p.name;
  const color = PASS_COLORS[p.satId] ?? '#fff';
  const when = h('span.num.pass-when');
  live(() => {
    const now = hooks.now();
    when.textContent = p.start.t <= now ? s.passNow : p.start.t - now < 60_000 ? s.passIn(s.seconds(Math.ceil((p.start.t - now) / 1000))) : s.passIn(dur(p.start.t - now));
  });
  const mins = fmtFixed((p.end.t - p.start.t) / 60000, 1);
  const clouds = w.cloudAt(p.max.t);
  const day = w.localTime(p.start.t, 'day');
  const tm = (ms: number) => w.localTime(ms, 'hms');
  const focused = w.focus === p;
  const row = h(
    `div.pass${focused ? '.focused' : ''}`,
    {
      role: 'button',
      tabindex: '0',
      'aria-pressed': String(focused),
      onclick: () => hooks.focus(p),
      onkeydown: (e: KeyboardEvent) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          hooks.focus(p);
        }
      },
    },
    h('div.pass-head', {}, h('span.pass-name', {}, h('i', { style: `background:${color}` }), name), when),
    h('div.pass-day.dim', {}, `${day} · ${tm(p.start.t)} – ${tm(p.end.t)}${w.zoneLabel(p.start.t) === 'UTC' ? '' : ` ${w.zoneLabel(p.start.t)}`}`),
    h(
      'div.pass-path',
      {},
      step(s.passStart, compassPoint(p.start.az), p.start.el, s.passStartReason[p.startReason]),
      h('span.arrow', { 'aria-hidden': 'true' }, '→'),
      step(s.passMax, compassPoint(p.max.az), p.max.el, tm(p.max.t)),
      h('span.arrow', { 'aria-hidden': 'true' }, '→'),
      step(s.passEnd, compassPoint(p.end.az), p.end.el, s.passEndReason[p.endReason]),
    ),
    h(
      'div.pass-meta.muted',
      {},
      `${s.passMaxEl(nf0.format(p.max.el))} · ${s.passDuration(mins)} · ${clouds == null ? s.passCloudsUnknown : s.passClouds(Math.round(clouds))}`,
    ),
    h('button.btn.pass-watch', { onclick: (e: Event) => (e.stopPropagation(), hooks.watch(p)) }, s.watchPass),
  );
  return row;
}

function step(label: string, dir: string, el: number, note: string) {
  return h('span.pass-step', {}, h('b', {}, label), h('span.num', {}, `${dir} ${Math.round(el)}°`), h('small', {}, note));
}
