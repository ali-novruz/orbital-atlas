/**
 * Right-hand panel: a "briefing" (Now / Sun / Launches / News) and, when something is selected,
 * its dossier with live-updating values. Every number here comes from a feed or from physics.
 */
import { Vector3 } from 'three';
import { localToLatLon, moonPhaseName, moonWaxing, moonState, siderealAngle } from '../astro/astro';
import { clock } from '../core/clock';
import { feeds, type Article, type Astronaut, type EonetEvent, type Launch, type Neo, type Quake } from '../data/feeds';
import { EVENT_STYLE } from '../layers/events';
import type { PadGroup } from '../layers/launches';
import { SAT_GROUPS, type SatState } from '../layers/satellites';
import type { Pick } from '../layers/types';
import { drawKp, drawSpark, drawXray } from './charts';
import { h, ICONS, svgIcon } from './dom';
import { ago, countdown, escapeHtml, flareClass, latLon, nf0, nf1, utcStamp } from './format';

export interface PanelHooks {
  flyToLatLon(lat: number, lon: number, dist?: number): void;
  follow(pick: Pick): void;
  isFollowing(pick: Pick): boolean;
  clearSelection(): void;
  selectLaunchPad(key: string): void;
  satWorld(index: number): Vector3;
  satSpeed(index: number): number;
  quakeById(id: string): Quake | undefined;
  selectQuake(q: Quake): void;
  selectSatelliteById(id: number): boolean;
  aurora(): { north: number; south: number; observed: string | null };
  sunDir(): Vector3;
}

type Tab = 'now' | 'sun' | 'launches' | 'news';
const TABS: [Tab, string][] = [
  ['now', 'Now'],
  ['sun', 'Sun'],
  ['launches', 'Launches'],
  ['news', 'News'],
];

const SDO: [string, string][] = [
  ['0193', '193 Å'],
  ['0171', '171 Å'],
  ['0304', '304 Å'],
  ['0131', '131 Å'],
  ['HMIIC', 'Visible'],
  ['HMIB', 'Magnetic'],
];
const SDO_INFO: Record<string, string> = {
  '0193': 'Extreme UV at 193 Å: the corona at ~1.2 million K and hot flare plasma. Dark patches are coronal holes, the source of fast solar wind.',
  '0171': 'Extreme UV at 171 Å: quiet corona and coronal loops at ~600,000 K, tracing magnetic field lines.',
  '0304': 'Extreme UV at 304 Å: the chromosphere and transition region, where prominences and filaments live.',
  '0131': 'Extreme UV at 131 Å: the hottest flaring plasma, around 10 million K.',
  HMIIC: 'Visible-light intensitygram: the photosphere as your eye would see it through a filter. Dark spots are sunspots.',
  HMIB: 'Line-of-sight magnetogram: white and black are opposite magnetic polarities.',
};

export class Panel {
  el: HTMLElement;
  private body: HTMLElement;
  private tabsEl: HTMLElement;
  private tab: Tab = 'now';
  private selection: Pick | null = null;
  private live: (() => void)[] = []; // per-second updaters for the current view
  private sdo = '0193';

  constructor(private hooks: PanelHooks) {
    this.tabsEl = h('div.tabs', { role: 'tablist', 'aria-label': 'Briefing' });
    for (const [id, label] of TABS) {
      const b = h('button', { role: 'tab', 'aria-selected': String(id === this.tab), onclick: () => this.setTab(id) }, label);
      b.dataset.tab = id;
      this.tabsEl.append(b);
    }
    this.body = h('div.body');
    this.el = h('aside.panel.glass', { 'aria-label': 'Briefing and details' }, this.tabsEl, this.body);
    for (const f of Object.values(feeds)) f.on(() => this.refreshIfRelevant(f.name));
    this.render();
  }

  setTab(t: Tab) {
    this.tab = t;
    this.selection = null;
    this.body.scrollTop = 0;
    for (const b of this.tabsEl.querySelectorAll('button')) b.setAttribute('aria-selected', String((b as HTMLElement).dataset.tab === t));
    this.render();
  }

  show(p: Pick | null) {
    this.selection = p;
    this.render();
  }

  private refreshIfRelevant(name: string) {
    if (this.selection) return;
    const deps: Record<Tab, string[]> = {
      now: ['launches', 'crew', 'quakes', 'events', 'aurora', 'kp', 'wind', 'mag', 'xrays', 'neo', 'scales'],
      sun: ['xrays', 'kp', 'wind', 'mag', 'flares', 'scales'],
      launches: ['launches'],
      news: ['news'],
    };
    if (deps[this.tab].includes(name)) this.render();
  }

  /** Called once per second. */
  tick() {
    for (const f of this.live) f();
  }

  private render() {
    const keepScroll = this.body.scrollTop;
    this.live = [];
    this.body.replaceChildren();
    this.tabsEl.style.display = this.selection ? 'none' : '';
    if (this.selection) {
      this.body.append(this.dossier(this.selection));
      this.body.scrollTop = 0;
    } else {
      const v = { now: () => this.now(), sun: () => this.sun(), launches: () => this.launches(), news: () => this.news() }[this.tab]();
      this.body.append(v);
      this.body.scrollTop = keepScroll;
    }
    this.tick();
  }

  // ---- helpers ------------------------------------------------------------
  private feedError(name: keyof typeof feeds) {
    const f = feeds[name];
    if (f.data) return null;
    if (f.status.error) return h('div.error-box', {}, `${f.status.label} unavailable — ${f.status.error}`);
    return h('p.muted', {}, `Loading ${f.status.label.toLowerCase()}…`);
  }

  private liveText(el: HTMLElement, fn: () => string) {
    this.live.push(() => {
      const v = fn();
      if (el.textContent !== v) el.textContent = v;
    });
    return el;
  }

  // ---- Now ------------------------------------------------------------------
  private now() {
    const root = h('div.stack');

    // Next launch
    const ls = feeds.launches.data;
    const s1 = h('section');
    const next = ls?.find((l) => Date.parse(l.net) > clock.now() - 15 * 60_000);
    if (next) {
      const cd = this.liveText(h('div.countdown.num'), () => launchClock(next));
      s1.append(
        h('h2', { style: 'margin:0 0 6px' }, 'Next launch'),
        h('p.title.sm', {}, next.mission ?? next.name),
        h('p.kicker', {}, `${next.rocket} · ${next.provider}`),
        cd,
        h('p.muted', { style: 'margin:4px 0 0' }, `${next.location} · ${utcStamp(Date.parse(next.net))}${next.status ? ` · ${next.statusName}` : ''}`),
        next.lat != null
          ? h('div.actions', {}, h('button.btn', { onclick: () => this.hooks.selectLaunchPad(`${next.lat!.toFixed(3)},${next.lon!.toFixed(3)}`) }, 'Show launch site'))
          : "",
      );
    } else s1.append(h('h2', {}, 'Next launch'), this.feedError('launches') ?? h('p.muted', {}, 'No launches scheduled in the feed.'));
    root.append(s1);

    // Earth right now
    const s2 = h('section');
    s2.append(h('h2', { style: 'margin:0 0 8px' }, 'Earth right now'));
    const q = feeds.quakes.data?.features ?? [];
    const day = q.filter((x) => Date.now() - x.time < 86400_000);
    const strongest = [...day].sort((a, b) => b.mag - a.mag)[0];
    if (strongest) {
      s2.append(
        h(
          'button.list',
          { style: 'display:block;width:100%;text-align:left', onclick: () => this.hooks.selectQuake(strongest) },
          h('div.row', {}, h('span.dim', {}, 'Strongest earthquake, 24 h'), h('span.mag.num', {}, `M${strongest.mag.toFixed(1)}`)),
          h('div', { style: 'font-family:var(--serif);font-style:italic;font-size:16px;margin-top:2px' }, strongest.place ?? 'Unknown location'),
          h('div.muted', {}, `${ago(strongest.time)} · ${nf0.format(strongest.depth)} km deep`),
        ),
      );
    } else s2.append(this.feedError('quakes') ?? h('p.muted', {}, 'No M2.5+ earthquakes in the last 24 hours.'));
    const dl = h('dl.dl.num');
    const add = (k: string, v: string | HTMLElement) => dl.append(h('dt', {}, k), h('dd', {}, v));
    add('Earthquakes, 24 h', `${day.length} (M4.5+: ${day.filter((x) => x.mag >= 4.5).length})`);
    const ev = feeds.events.data?.events ?? [];
    const storms = ev.filter((e) => e.category === 'severeStorms');
    add('Active storms', storms.length ? storms.map((s) => s.title.replace(/^Tropical Cyclone /, '')).join(', ') : 'None reported');
    add('Wildfires tracked', String(ev.filter((e) => e.category === 'wildfires').length));
    add('Volcano reports, past year', String(ev.filter((e) => e.category === 'volcanoes').length));
    const au = this.hooks.aurora();
    if (au.observed) add('Aurora chance (max)', `N ${au.north}% · S ${au.south}%`);
    const moonEl = this.liveText(h('span'), () => {
      const now = new Date();
      const m = moonState(now);
      return `${moonPhaseName(m.phaseAngle, moonWaxing(now))}, ${Math.round(m.fraction * 100)}% lit`;
    });
    add('Moon', moonEl);
    s2.append(dl);
    root.append(s2);

    // Space weather summary
    const s3 = h('section');
    s3.append(h('h2', { style: 'margin:0 0 8px' }, 'Space weather'));
    const kp = feeds.kp.data?.at(-1);
    const wind = feeds.wind.data?.[0];
    const mag = feeds.mag.data?.[0];
    const xr = feeds.xrays.data?.at(-1);
    const sc = feeds.scales.data?.['0'];
    const dl2 = h('dl.dl.num');
    const add2 = (k: string, v: string | HTMLElement) => dl2.append(h('dt', {}, k), h('dd', {}, v));
    if (kp) add2('Kp index', h('span', {}, `${nf1.format(kp.Kp)} `, kpChip(kp.Kp)));
    if (wind) add2('Solar wind', `${nf0.format(wind.speed)} km/s · ${nf1.format(wind.density)} p/cm³`);
    if (mag) add2('IMF Bz', `${signed1(mag.bz)} nT${mag.bz < -5 ? ' (southward)' : ''}`);
    if (xr) add2('X-ray flux', `${flareClass(xr.flux)} class`);
    if (sc) add2('NOAA scales', `R${sc.R.Scale} · S${sc.S.Scale} · G${sc.G.Scale}`);
    s3.append(dl2.childElementCount ? dl2 : this.feedError('kp') ?? h('p.muted', {}, 'Loading…'));
    s3.append(h('div.actions', {}, h('button.btn', { onclick: () => this.setTab('sun') }, 'Open the Sun')));
    root.append(s3);

    // People in space
    const s4 = h('section');
    const crew = feeds.crew.data;
    s4.append(h('h2', { style: 'margin:0 0 8px' }, crew ? `${crew.length} people in space` : 'People in space'));
    if (crew) {
      const grid = h('div.crew');
      for (const a of crew) grid.append(person(a));
      s4.append(grid);
    } else s4.append(this.feedError('crew') ?? h('p.muted', {}, 'Loading…'));
    root.append(s4);

    // Near-Earth asteroids
    const s5 = h('section');
    s5.append(h('h2', { style: 'margin:0 0 6px' }, 'Asteroid close approaches'));
    const neo = feeds.neo.data;
    if (neo) {
      const upcoming = neo.filter((n) => Date.parse(n.date.replace(/(\d{4})-(\w{3})-(\d{2})/, '$2 $3 $1') + ' UTC') > Date.now()).slice(0, 5);
      const ul = h('ul.list');
      for (const n of upcoming) ul.append(h('li', {}, neoRow(n)));
      s5.append(ul, h('p.muted', { style: 'margin:6px 0 0;font-size:11.5px' }, 'Within 0.05 au over the next 60 days. 1 LD = average Earth–Moon distance.'));
    } else s5.append(this.feedError('neo') ?? h('p.muted', {}, 'Loading…'));
    root.append(s5);
    return root;
  }

  // ---- Sun --------------------------------------------------------------------
  private sun() {
    const root = h('div');
    const s1 = h('section');
    const img = h('img', { alt: 'Latest NASA SDO image of the Sun', src: `/api/sun-${this.sdo}`, decoding: 'async' }) as HTMLImageElement;
    img.onerror = () => img.replaceWith(h('div.error-box', {}, 'SDO image unavailable right now.'));
    const info = h('p.muted', { style: 'font-size:12px;margin:8px 0 0' }, SDO_INFO[this.sdo]);
    const seg = h('div.seg', { role: 'group', 'aria-label': 'Wavelength' });
    for (const [ch, label] of SDO) {
      seg.append(
        h('button', {
          'aria-pressed': String(ch === this.sdo),
          onclick: () => {
            this.sdo = ch;
            this.render();
          },
        }, label),
      );
    }
    s1.append(h('p.title', {}, 'The Sun, now'), h('p.kicker', {}, 'NASA Solar Dynamics Observatory · refreshed every 15 min'), h('div.sun-img', {}, img), seg, info);
    root.append(s1);

    const s2 = h('section');
    const xr = feeds.xrays.data;
    const xc = h('canvas.chart') as HTMLCanvasElement;
    s2.append(h('div.row', {}, h('h2', { style: 'margin:0' }, 'X-ray flux (GOES)'), h('span.num.dim', {}, xr?.length ? flareClass(xr[xr.length - 1].flux) : '')), xc);
    if (xr) requestAnimationFrame(() => drawXray(xc, xr));
    else s2.append(this.feedError('xrays') ?? h('p.muted', {}, 'Loading…'));
    const fl = feeds.flares.data;
    if (fl?.length) {
      const big = [...fl].filter((f) => f.max_class).sort((a, b) => Date.parse(b.max_time) - Date.parse(a.max_time)).slice(0, 4);
      const ul = h('ul.list');
      for (const f of big)
        ul.append(h('li', {}, h('div.row', { style: 'padding:6px 0' }, h('span.num', {}, `${f.max_class} flare`), h('span.muted.num', {}, utcStamp(Date.parse(f.max_time))))));
      s2.append(h('p.muted', { style: 'margin:10px 0 2px' }, 'Recent flares'), ul);
    }
    root.append(s2);

    const s3 = h('section');
    const kc = h('canvas.chart') as HTMLCanvasElement;
    const kp = feeds.kp.data;
    s3.append(h('div.row', {}, h('h2', { style: 'margin:0' }, 'Geomagnetic activity (Kp)'), kp?.length ? kpChip(kp[kp.length - 1].Kp) : ''), kc);
    if (kp) requestAnimationFrame(() => drawKp(kc, kp));
    else s3.append(this.feedError('kp') ?? h('p.muted', {}, 'Loading…'));
    root.append(s3);

    const s4 = h('section');
    const wc = h('canvas.chart') as HTMLCanvasElement;
    const bc = h('canvas.chart') as HTMLCanvasElement;
    const wind = feeds.wind.data;
    const mag = feeds.mag.data;
    s4.append(
      h('div.row', {}, h('h2', { style: 'margin:0' }, 'Solar wind speed'), h('span.num.dim', {}, wind?.[0] ? `${nf0.format(wind[0].speed)} km/s` : '')),
      wc,
      h('div.row', { style: 'margin-top:8px' }, h('h2', { style: 'margin:0' }, 'Interplanetary field Bz'), h('span.num.dim', {}, mag?.[0] ? `${signed1(mag[0].bz)} nT` : '')),
      bc,
      h('p.muted', { style: 'font-size:11.5px;margin:6px 0 0' }, 'Measured at L1, ~1.5 million km sunward. A strongly negative Bz with fast wind drives aurora.'),
    );
    if (wind) requestAnimationFrame(() => drawSpark(wc, wind.map((r) => ({ t: r.t, v: r.speed })), '#f2b45a'));
    if (mag) requestAnimationFrame(() => drawSpark(bc, mag.map((r) => ({ t: r.t, v: r.bz })), '#9cc8ff', { zero: true }));
    if (!wind) s4.append(this.feedError('wind') ?? '');
    root.append(s4);
    return root;
  }

  // ---- Launches ---------------------------------------------------------------
  private launches() {
    const root = h('div');
    const ls = feeds.launches.data;
    if (!ls) return this.feedError('launches') ?? h('p.muted', {}, 'Loading…');
    root.append(h('p.title', {}, 'Upcoming launches'), h('p.kicker', {}, 'The Space Devs · Launch Library 2'));
    const ul = h('ul.list');
    for (const l of ls) {
      const t = Date.parse(l.net);
      if (t < Date.now() - 6 * 3600_000) continue;
      const cd = this.liveText(h('span.num', { style: 'color:var(--sodium)' }), () => launchClock(l));
      ul.append(
        h(
          'li',
          {},
          h(
            'button',
            {
              onclick: () => (l.lat != null ? this.hooks.selectLaunchPad(`${l.lat.toFixed(3)},${l.lon!.toFixed(3)}`) : undefined),
            },
            h('span', {}, l.mission ?? l.name),
            cd,
            h('span.l2', {}, `${l.rocket} · ${l.location}${l.status && l.status !== 'Go' ? ` · ${l.statusName}` : ''}`),
          ),
        ),
      );
    }
    root.append(ul);
    return root;
  }

  // ---- News ---------------------------------------------------------------------
  private news() {
    const root = h('div');
    const items = feeds.news.data;
    if (!items) return this.feedError('news') ?? h('p.muted', {}, 'Loading…');
    root.append(h('p.title', {}, 'Spaceflight news'), h('p.kicker', {}, 'Spaceflight News API · newest first'));
    for (const a of items.slice(0, 24)) root.append(newsItem(a));
    return root;
  }

  // ---- Dossiers --------------------------------------------------------------------
  private dossier(p: Pick) {
    const root = h('div');
    root.append(h('button.back', { onclick: () => this.hooks.clearSelection() }, svgIcon(ICONS.back), 'Back to briefing'));
    if (p.kind === 'satellite') root.append(this.satDossier(p));
    else if (p.kind === 'quake') root.append(this.quakeDossier(p.data as Quake));
    else if (p.kind === 'event') root.append(this.eventDossier(p.data as EonetEvent));
    else if (p.kind === 'launch') root.append(this.padDossier(p.data as PadGroup));
    else if (p.kind === 'aircraft') root.append(this.aircraftDossier(p));
    else if (p.kind === 'moon') root.append(this.moonDossier(p));
    return root;
  }

  private satDossier(p: Pick) {
    const { meta, index } = p.data as SatState;
    const g = SAT_GROUPS.find((x) => x.cats.includes(meta.cat))!;
    const wrap = h('div');
    wrap.append(
      h('p.title', {}, titleCase(meta.name)),
      h('p.kicker', {}, h('span', { style: `color:${g.color}` }, '● '), `${g.label} · NORAD ${meta.id} · ${meta.intl}`),
    );
    const alt = h('span');
    const spd = h('span');
    const sub = h('span');
    const lit = h('span');
    const big = h('div.row', {}, h('div.big.num', {}, alt, h('small', {}, 'km')), h('div.big.num', { style: 'text-align:right' }, spd, h('small', {}, 'km/s')));
    const dl = h('dl.dl.num');
    const add = (k: string, v: string | HTMLElement) => dl.append(h('dt', {}, k), h('dd', {}, v));
    add('Ground point', sub);
    add('Sunlight', lit);
    add('Mean orbit (perigee × apogee)', `${nf0.format(meta.perigeeKm)} × ${nf0.format(meta.apogeeKm)} km`);
    add('Inclination', `${nf1.format(meta.incDeg)}°`);
    add('Period', meta.periodMin > 180 ? `${nf1.format(meta.periodMin / 60)} h` : `${nf1.format(meta.periodMin)} min`);
    add('Orbits per day', nf1.format(1440 / meta.periodMin));
    add('Elements epoch', ago(meta.epoch));
    this.live.push(() => {
      const w = this.hooks.satWorld(index);
      const r = w.length();
      alt.textContent = nf0.format((r - 1) * 6371);
      spd.textContent = this.hooks.satSpeed(index).toFixed(2);
      const theta = siderealAngle(clock.date());
      const local = w.clone().applyAxisAngle(new Vector3(0, 1, 0), -theta);
      const ll = localToLatLon(local);
      sub.textContent = latLon(ll.lat, ll.lon);
      const s = this.hooks.sunDir();
      const ps = w.dot(s);
      const perp = w.clone().addScaledVector(s, -ps).length();
      lit.textContent = ps < 0 && perp < 1 ? 'In Earth’s shadow' : 'Sunlit';
    });
    const followBtn = h('button.btn.primary', { 'aria-pressed': String(this.hooks.isFollowing(p)) }, 'Ride along');
    followBtn.onclick = () => {
      this.hooks.follow(p);
      followBtn.setAttribute('aria-pressed', String(this.hooks.isFollowing(p)));
    };
    wrap.append(
      h('p.muted', { style: 'margin:10px 0 2px' }, 'Altitude and speed, live'),
      big,
      dl,
      h('div.actions', {}, followBtn, h('a.btn', { href: `https://celestrak.org/satcat/records.php?CATNR=${meta.id}`, target: '_blank', rel: 'noopener' }, 'Catalogue record')),
      h('p.muted', { style: 'font-size:11.5px;margin-top:12px' }, 'Position computed in your browser with SGP4 from the latest CelesTrak elements. The bright line is one full orbit; the trail on the ground is its track.'),
    );
    return wrap;
  }

  private quakeDossier(q: Quake) {
    const wrap = h('div');
    const when = this.liveText(h('span'), () => ago(q.time));
    wrap.append(
      h('div.row', {}, h('div.big.num', { style: 'color:var(--magma)' }, `M${q.mag.toFixed(1)}`), when),
      h('p.title', { style: 'margin-top:8px' }, q.place ?? 'Unknown location'),
      h('p.kicker', {}, utcStamp(q.time)),
    );
    const dl = h('dl.dl.num');
    const add = (k: string, v: string) => dl.append(h('dt', {}, k), h('dd', {}, v));
    add('Depth', `${nf1.format(q.depth)} km${q.depth < 70 ? ' (shallow)' : q.depth > 300 ? ' (deep)' : ''}`);
    add('Location', latLon(q.lat, q.lon));
    if (q.felt) add('Felt reports', nf0.format(q.felt));
    if (q.alert) add('PAGER alert', q.alert);
    add('Tsunami flag', q.tsunami ? 'Yes — check official warnings' : 'No');
    add('Significance', String(q.sig));
    const energy = Math.pow(10, 1.5 * q.mag + 4.8);
    add('Energy released', `${(energy / 4.184e12).toPrecision(2)} kt TNT`);
    wrap.append(
      dl,
      h('div.actions', {}, h('a.btn', { href: q.url, target: '_blank', rel: 'noopener' }, 'USGS event page')),
      h('p.muted', { style: 'font-size:11.5px;margin-top:12px' }, 'Energy from the Gutenberg–Richter relation log E = 1.5M + 4.8 (joules).'),
    );
    return wrap;
  }

  private eventDossier(e: EonetEvent) {
    const st = EVENT_STYLE[e.category];
    const last = e.geometry[e.geometry.length - 1];
    const first = e.geometry[0];
    const wrap = h('div');
    wrap.append(h('p.title', {}, e.title), h('p.kicker', {}, h('span', { style: `color:${st?.color}` }, '● '), e.categoryTitle));
    const dl = h('dl.dl.num');
    const add = (k: string, v: string) => dl.append(h('dt', {}, k), h('dd', {}, v));
    add('Last observed', `${utcStamp(Date.parse(last.date))} (${ago(Date.parse(last.date))})`);
    if (e.geometry.length > 1) add('First observed', utcStamp(Date.parse(first.date)));
    add('Location', latLon(last.lat, last.lon));
    if (last.magnitude != null) add(e.category === 'severeStorms' ? 'Max wind' : 'Magnitude', `${last.magnitude} ${last.unit ?? ''}`);
    if (e.category === 'severeStorms') add('Track points', String(e.geometry.length));
    wrap.append(dl);
    if (e.category === 'volcanoes')
      wrap.append(h('p.muted', { style: 'font-size:11.5px;margin-top:10px' }, 'Volcanic events stay open in NASA EONET while activity continues; the date is the latest report.'));
    if (e.source) wrap.append(h('div.actions', {}, h('a.btn', { href: e.source, target: '_blank', rel: 'noopener' }, 'Source report')));
    return wrap;
  }

  private padDossier(pad: PadGroup) {
    const wrap = h('div');
    const l = pad.launches[0];
    wrap.append(h('p.title', {}, l.location), h('p.kicker', {}, l.pad));
    for (const x of pad.launches) {
      const t = Date.parse(x.net);
      const sec = h('section');
      const cd = this.liveText(h('div.countdown.num'), () => launchClock(x));
      sec.append(
        x.image ? h('img', { src: x.image, alt: '', style: 'width:100%;height:150px;object-fit:cover;border-radius:10px;margin-bottom:10px;background:#0b1220', loading: 'lazy' }) : "",
        h('p.title.sm', {}, x.mission ?? x.name),
        h('p.kicker', {}, `${x.rocket} · ${x.provider}`),
        cd,
      );
      const dl = h('dl.dl.num');
      const add = (k: string, v: string) => dl.append(h('dt', {}, k), h('dd', {}, v));
      add('Target time', utcStamp(t));
      add('Status', x.statusName);
      if (x.orbit) add('Orbit', x.orbit);
      if (x.missionType) add('Mission type', x.missionType);
      if (x.probability != null) add('Weather go', `${x.probability}%`);
      sec.append(dl);
      if (x.description) sec.append(h('p.dim', { style: 'margin:10px 0 0;font-size:12.5px' }, x.description));
      wrap.append(sec);
    }
    return wrap;
  }

  private aircraftDossier(p: Pick) {
    const { row } = p.data as { row: [string, string, string, number, number, number, number, number, number] };
    const [icao, callsign, country, , , alt, vel, track, vr] = row;
    const wrap = h('div');
    wrap.append(h('p.title', {}, callsign || icao.toUpperCase()), h('p.kicker', {}, `ICAO ${icao.toUpperCase()} · registered in ${country}`));
    const dl = h('dl.dl.num');
    const add = (k: string, v: string) => dl.append(h('dt', {}, k), h('dd', {}, v));
    add('Altitude', `${nf0.format(alt)} m (FL${String(Math.round(alt / 30.48)).padStart(3, '0')})`);
    add('Ground speed', `${nf0.format(vel * 3.6)} km/h`);
    add('Track', `${track}°`);
    add('Vertical rate', `${vr > 0 ? '+' : ''}${vr} m/s`);
    const reported = feeds.aircraft.data?.time ? feeds.aircraft.data.time * 1000 : null;
    if (reported) add('Report', ago(reported));
    wrap.append(
      dl,
      h('p.muted', { style: 'font-size:11.5px;margin-top:12px' }, 'OpenSky Network anonymous state vector. Between reports the position is advanced along its reported track and speed; altitude is drawn exaggerated.'),
      callsign ? h('div.actions', {}, h('a.btn', { href: `https://globe.adsbexchange.com/?icao=${icao}`, target: '_blank', rel: 'noopener' }, 'Open in ADS-B Exchange')) : "",
    );
    return wrap;
  }

  private moonDossier(_p: Pick) {
    const wrap = h('div');
    wrap.append(h('p.title', {}, 'The Moon'), h('p.kicker', {}, 'Position from the astronomy-engine ephemeris'));
    const dist = h('span');
    const phase = h('span');
    const lit = h('span');
    const dl = h('dl.dl.num');
    dl.append(h('dt', {}, 'Distance'), h('dd', {}, dist), h('dt', {}, 'Phase'), h('dd', {}, phase), h('dt', {}, 'Illuminated'), h('dd', {}, lit));
    this.live.push(() => {
      const m = moonState(clock.date());
      dist.textContent = `${nf0.format(m.distanceKm)} km`;
      phase.textContent = moonPhaseName(m.phaseAngle, moonWaxing(clock.date()));
      lit.textContent = `${nf1.format(m.fraction * 100)}%`;
    });
    wrap.append(dl);
    return wrap;
  }
}

// ---- small renderers --------------------------------------------------------------
/** One decimal without the "-0.0" artefact. */
function signed1(v: number) {
  const r = Math.round(v * 10) / 10;
  return nf1.format(r === 0 ? 0 : r);
}

/** Launches without a firm date get a date, not a to-the-second countdown. */
export function launchClock(l: Launch) {
  const t = Date.parse(l.net);
  if (l.status === 'TBD') return `NET ${new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`;
  return countdown(t - Date.now());
}

function kpChip(kp: number) {
  const g = kp >= 9 ? 5 : kp >= 8 ? 4 : kp >= 7 ? 3 : kp >= 6 ? 2 : kp >= 5 ? 1 : 0;
  const label = g ? `G${g} storm` : kp >= 4 ? 'Active' : 'Quiet';
  return h(`span.chip.${g ? 'hot' : kp >= 4 ? 'warn' : 'ok'}`, {}, label);
}

function person(a: Astronaut) {
  const img = a.image
    ? h('img', { src: a.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })
    : h('span', { style: 'width:34px;height:34px;border-radius:50%;background:#0b1220;flex:none' });
  return h('div.p', {}, img, h('div', { style: 'min-width:0' }, h('div.n', { title: a.name }, a.name), h('div.a', {}, [a.agency, a.nationality].filter(Boolean).join(' · '))));
}

function neoRow(n: Neo) {
  const ld = (n.distAu * 149_597_870.7) / 384_400;
  const size = n.diameter ? `${nf0.format(n.diameter * 1000)} m` : n.h != null ? `~${estimateSize(n.h)}` : '';
  return h(
    'div',
    { style: 'display:grid;grid-template-columns:1fr auto;padding:7px 0;gap:2px 10px' },
    h('span', {}, n.name.replace(/^\(|\)$/g, '')),
    h('span.num', {}, `${nf1.format(ld)} LD`),
    h('span.l2.num', { style: 'grid-column:1/-1;color:var(--ink-3);font-size:12px' }, `${n.date} UTC · ${nf1.format(n.vRel)} km/s${size ? ` · ${size}` : ''}`),
  );
}

/** Diameter range from absolute magnitude H for albedo 0.25–0.05. */
function estimateSize(H: number) {
  const d = (p: number) => (1329 / Math.sqrt(p)) * Math.pow(10, -0.2 * H) * 1000;
  const lo = d(0.25);
  const hi = d(0.05);
  const f = (m: number) => (m >= 1000 ? `${nf1.format(m / 1000)} km` : `${nf0.format(m)} m`);
  return `${f(lo)}–${f(hi)}`;
}

function newsItem(a: Article) {
  const img = h('img', { src: a.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) as HTMLImageElement;
  // Some publishers block hot-linking; fall back to a quiet monogram tile instead of a broken image.
  img.onerror = () => img.replaceWith(h('span.news-ph', { 'aria-hidden': 'true' }, a.site.replace(/[^A-Za-z]/g, '').slice(0, 2)));
  return h(
    'a.news-item',
    { href: a.url, target: '_blank', rel: 'noopener' },
    img,
    h('div', {}, h('div.nt', { html: escapeHtml(a.title) }), h('div.nm', {}, `${a.site} · ${ago(Date.parse(a.published))}`)),
  );
}

export function titleCase(name: string) {
  // CelesTrak names are upper-case; keep acronyms and designators readable.
  return name.replace(/\b([A-Z])([A-Z]+)\b/g, (m, a, b) => (m.length <= 4 || /\d/.test(m) ? m : a + b.toLowerCase()));
}

export type { Launch };
