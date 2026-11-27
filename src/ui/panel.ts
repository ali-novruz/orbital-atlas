/**
 * Right-hand panel: a "briefing" (Now / Sun / Launches / News) and, when something is selected,
 * its dossier with live-updating values. Every number here comes from a feed or from physics.
 */
import { Vector3 } from 'three';
import { EARTH_RADIUS_KM, localToLatLon, moonPhaseName, moonWaxing, moonState, siderealAngle } from '../astro/astro';
import { clock } from '../core/clock';
import { FEED_NETWORK, SERVER_OFFLINE, feeds, type Article, type Astronaut, type EonetEvent, type FeedName, type Launch, type Neo, type Quake } from '../data/feeds';
import { EVENT_STYLE } from '../layers/events';
import type { PadGroup } from '../layers/launches';
import { SAT_GROUPS, type SatState } from '../layers/satellites';
import type { Pick } from '../layers/types';
import { drawKp, drawSpark, drawXray } from './charts';
import { h, ICONS, moveFocus, svgIcon } from './dom';
import { fmtFixed, ago, countdown, escapeHtml, flareClass, latLon, nf0, nf1, utcShortDate, utcStamp } from './format';
import { eventCategoryLabel, feedInfo, launchStatusLabel, launchTitle, onLangChange, satGroupLabel, tr } from './i18n';
import { trd } from './i18n-deep';
import { trp } from './i18n-physio';
import { trh } from './i18n-human';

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
  jwstPos(): Vector3;
  /** Where JWST's position comes from right now (JPL Horizons, or the modelled halo and why). */
  jwstSource(): string;
  /** Near-space dossiers (asteroid flyby, Lagrange point, L1 spacecraft), built by the app. */
  deepDossier(p: Pick, live: (fn: () => void) => void): HTMLElement;
  /** "This week's flybys in 3D" block of the Now tab. */
  flybySection(live: (fn: () => void) => void, rerender: () => void): HTMLElement;
  /** Open an asteroid of the 60-day list in 3D; false when it has no trajectory this week. */
  selectFlyby(des: string): boolean;
  hasFlyby(des: string): boolean;
  /** Sky-watch point dossier (built by the app, which owns the observer state). */
  placeDossier(live: (fn: () => void) => void): HTMLElement;
  /** Small "watch the sky" block at the top of the Now tab. */
  skySection(live: (fn: () => void) => void): HTMLElement;
  /** Physical-geography "Atlas" tab (search + filters). */
  atlasTab(rerender: () => void): HTMLElement;
  /** River / lake / landform / current dossier, or the Earth's-interior panel. */
  physioDossier(p: Pick): HTMLElement;
  /** Climatology & Biogeography live weather + 12-month climatogram dossier. */
  climateDossier(): HTMLElement;
  /** Political & economic "World" tab (search, rankings, filters, quick compares). */
  worldTab(rerender: () => void): HTMLElement;
  /** Country / city / cable / trade / compare dossiers. */
  humanDossier(p: Pick, live: (fn: () => void) => void): HTMLElement;
}

export type Tab = 'now' | 'sun' | 'launches' | 'news' | 'atlas' | 'world';
const TAB_IDS: Tab[] = ['now', 'sun', 'launches', 'news', 'atlas', 'world'];
const SDO_IDS = ['0193', '0171', '0304', '0131', 'HMIIC', 'HMIB'] as const;

const PHONE = matchMedia('(max-width: 820px)');

export class Panel {
  el: HTMLElement;
  private body: HTMLElement;
  private tabsEl: HTMLElement;
  private tab: Tab = 'now';
  private selection: Pick | null = null;
  private live: (() => void)[] = []; // per-second updaters for the current view
  private sdo: (typeof SDO_IDS)[number] = '0193';

  constructor(private hooks: PanelHooks) {
    this.tabsEl = h('div.tabs', { role: 'tablist' });
    for (const id of TAB_IDS) {
      const b = h('button', { role: 'tab', 'aria-selected': String(id === this.tab), onclick: () => this.setTab(id) });
      b.dataset.tab = id;
      this.tabsEl.append(b);
    }
    this.body = h('div.body');
    this.el = h('aside.panel.glass', {}, this.tabsEl, this.body);
    for (const f of Object.values(feeds)) f.on(() => this.refreshIfRelevant(f.name));
    this.setCollapsed(this.collapsed);
    PHONE.addEventListener('change', () => this.setCollapsed(!this.selection));
    this.applyLocale();
    onLangChange(() => {
      this.applyLocale();
      this.render();
    });
    this.render();
  }

  private applyLocale() {
    const s = tr();
    this.el.setAttribute('aria-label', s.panelAria);
    this.tabsEl.setAttribute('aria-label', s.briefingAria);
    for (const b of this.tabsEl.querySelectorAll<HTMLButtonElement>('button')) {
      const id = b.dataset.tab as Tab;
      b.textContent = id === 'atlas' ? trp().tabAtlas : id === 'world' ? trh().tabWorld : s.tabs[id];
    }
  }

  /**
   * Phones: with nothing selected the briefing starts folded to its tab row so the globe gets the screen; tapping a
   * tab unfolds it, tapping the open tab again folds it. A selection always unfolds it.
   */
  private collapsed = PHONE.matches;
  private setCollapsed(c: boolean) {
    this.collapsed = c && PHONE.matches;
    this.el.classList.toggle('collapsed', this.collapsed);
    for (const b of this.tabsEl.querySelectorAll('button')) b.setAttribute('aria-expanded', String(!this.collapsed));
  }

  setTab(t: Tab) {
    if (PHONE.matches && !this.selection) {
      const fold = t === this.tab && !this.collapsed;
      this.setCollapsed(fold);
      if (fold) return;
    } else this.setCollapsed(false);
    this.tab = t;
    this.selection = null;
    this.body.scrollTop = 0;
    for (const b of this.tabsEl.querySelectorAll('button')) b.setAttribute('aria-selected', String((b as HTMLElement).dataset.tab === t));
    this.render();
  }

  /** Restrict visible briefing tabs to match the active top workspace mode (Space vs Geography). */
  setAllowedTabs(allowed: Tab[]) {
    for (const b of this.tabsEl.querySelectorAll<HTMLButtonElement>('button')) {
      const id = b.dataset.tab as Tab;
      b.hidden = !allowed.includes(id);
    }
    if (!allowed.includes(this.tab) && allowed.length) {
      this.tab = allowed[0];
      for (const b of this.tabsEl.querySelectorAll('button')) b.setAttribute('aria-selected', String((b as HTMLElement).dataset.tab === this.tab));
      if (!this.selection) this.render();
    }
  }

  show(p: Pick | null, movePanelFocus = false) {
    const prev = this.selection;
    if (p) this.setCollapsed(false);
    else if (this.selection) this.setCollapsed(true);
    this.selection = p;
    this.render();
    if (movePanelFocus) {
      if (p && p.id !== prev?.id) {
        const heading = this.body.querySelector<HTMLElement>('.title, h2, button.back');
        moveFocus(heading);
      } else if (!p && prev) {
        const activeTab = this.tabsEl.querySelector<HTMLElement>('button[aria-selected="true"]:not([hidden])');
        moveFocus(activeTab);
      }
    }
  }

  /** Re-render the current view in place (keeps scroll position and preserves keyboard focus inside the panel). */
  refresh() {
    const top = this.body.scrollTop;
    const act = document.activeElement instanceof HTMLElement && this.body.contains(document.activeElement) ? document.activeElement : null;
    const wasBack = act?.classList.contains('back') ?? false;
    const wasTitle = act?.classList.contains('title') ?? false;
    const wasInput = act instanceof HTMLInputElement ? { cls: act.className, placeholder: act.placeholder, start: act.selectionStart, end: act.selectionEnd } : null;
    const wasLinkHref = act instanceof HTMLAnchorElement ? act.getAttribute('href') : null;
    const wasPassText = act?.classList.contains('pass') ? act.textContent : null;
    const btnText = act?.tagName === 'BUTTON' ? act.textContent : null;
    this.render();
    this.body.scrollTop = top;
    if (act) {
      let target: HTMLElement | null = null;
      if (wasInput) {
        const inp = [...this.body.querySelectorAll<HTMLInputElement>('input')].find(
          (el) => el.className === wasInput.cls && el.placeholder === wasInput.placeholder,
        ) ?? this.body.querySelector<HTMLInputElement>('input');
        if (inp) {
          moveFocus(inp);
          if (wasInput.start !== null && wasInput.end !== null) {
            try {
              inp.setSelectionRange(wasInput.start, wasInput.end);
            } catch {
              /* input type may not support selection */
            }
          }
          return;
        }
      }
      if (wasBack) target = this.body.querySelector<HTMLElement>('button.back');
      else if (wasTitle) target = this.body.querySelector<HTMLElement>('.title, h2');
      else if (wasLinkHref) target = [...this.body.querySelectorAll<HTMLAnchorElement>('a[href]')].find((a) => a.getAttribute('href') === wasLinkHref) ?? null;
      else if (wasPassText) target = [...this.body.querySelectorAll<HTMLElement>('.pass')].find((el) => el.textContent === wasPassText) ?? null;
      else if (btnText) target = [...this.body.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === btnText) ?? null;
      moveFocus(target ?? this.body.querySelector<HTMLElement>('.title, h2, button.back') ?? this.body);
    }
  }

  get current() {
    return this.selection;
  }

  get currentTab() {
    return this.tab;
  }

  private refreshIfRelevant(name: string) {
    if (this.selection) return;
    const deps: Record<Tab, string[]> = {
      now: ['launches', 'crew', 'quakes', 'events', 'aurora', 'kp', 'wind', 'mag', 'xrays', 'neo', 'flybys', 'scales'],
      sun: ['xrays', 'kp', 'wind', 'mag', 'flares', 'scales'],
      launches: ['launches'],
      news: ['news'],
      atlas: [],
      world: [],
    };
    if (deps[this.tab].includes(name)) this.refresh();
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
      const v = {
        now: () => this.now(),
        sun: () => this.sun(),
        launches: () => this.launches(),
        news: () => this.news(),
        atlas: () => this.hooks.atlasTab(() => this.refresh()),
        world: () => this.hooks.worldTab(() => this.refresh()),
      }[this.tab]();
      this.body.append(v);
      this.body.scrollTop = keepScroll;
    }
    this.tick();
  }

  // ---- helpers ------------------------------------------------------------
  private feedError(name: FeedName) {
    const f = feeds[name];
    if (f.data) return null;
    const s = tr();
    const label = feedInfo(name).label;
    if (f.status.error) return h('div.error-box', { title: f.status.error, 'data-feed-error': name }, s.feedUnavailable(label, this.feedReason(name)));
    return h('p.muted', {}, s.feedLoadingNamed(label));
  }

  /** Plain-language reason a feed has nothing to show (the raw error stays in the tooltip / console). */
  private feedReason(name: FeedName) {
    const s = tr();
    const e = feeds[name].status.error;
    if (!e) return feeds[name].status.loading ? s.metaLoading : s.metaUnavailable;
    if (e === SERVER_OFFLINE) return s.serverOfflineShort;
    if (e === FEED_NETWORK) return s.feedNoAnswer;
    return s.feedSourceDown;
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
    const s = tr();
    const root = h('div.stack');
    root.append(this.hooks.skySection((fn) => this.live.push(fn)));

    // Next launch
    const ls = feeds.launches.data;
    const s1 = h('section');
    const next = ls?.find((l) => Date.parse(l.net) > clock.now() - 15 * 60_000);
    if (next) {
      const cd = this.liveText(h('div.countdown.num'), () => launchClock(next));
      s1.append(
        h('h2', { style: 'margin:0 0 6px' }, s.nextLaunch),
        h('p.title.sm', {}, launchTitle(next)),
        h('p.kicker', {}, `${next.rocket} · ${next.provider}`),
        cd,
        h('p.muted', { style: 'margin:4px 0 0' }, `${next.location} · ${utcStamp(Date.parse(next.net))}${next.status ? ` · ${launchStatusLabel(next.statusName)}` : ''}`),
        next.lat != null
          ? h('div.actions', {}, h('button.btn', { onclick: () => this.hooks.selectLaunchPad(`${next.lat!.toFixed(3)},${next.lon!.toFixed(3)}`) }, s.showLaunchSite))
          : '',
      );
    } else s1.append(h('h2', {}, s.nextLaunch), this.feedError('launches') ?? h('p.muted', {}, s.noLaunchesScheduled));
    root.append(s1);

    // Earth right now
    const s2 = h('section');
    s2.append(h('h2', { style: 'margin:0 0 8px' }, s.earthRightNow));
    const q = feeds.quakes.data?.features ?? [];
    const day = q.filter((x) => Date.now() - x.time < 86400_000);
    const strongest = [...day].sort((a, b) => b.mag - a.mag)[0];
    if (strongest) {
      s2.append(
        h(
          'button.list',
          { style: 'display:block;width:100%;text-align:left', onclick: () => this.hooks.selectQuake(strongest) },
          h('div.row', {}, h('span.dim', {}, s.strongestQuake24h), h('span.mag.num', {}, `M${fmtFixed(strongest.mag, 1)}`)),
          h('div.quake-lead', {}, strongest.place ?? s.unknownLocation),
          h('div.muted', {}, `${ago(strongest.time)} · ${s.kmDeep(nf0.format(strongest.depth))}`),
        ),
      );
    } else s2.append(this.feedError('quakes') ?? h('p.muted', {}, s.noQuakes24h));
    const dl = h('dl.dl.num');
    const add = (k: string, v: string | HTMLElement) => dl.append(h('dt', {}, k), h('dd', {}, v));
    // No data is not zero: a feed that has not answered shows "—" (with the reason on hover), never a count of 0.
    const noData = (name: FeedName) => h('span.no-data', { title: this.feedReason(name), 'data-no-data': name }, '—');
    add(s.quakes24h, feeds.quakes.data ? `${nf0.format(day.length)} (M4.5+: ${nf0.format(day.filter((x) => x.mag >= 4.5).length)})` : noData('quakes'));
    const evData = feeds.events.data;
    const ev = evData?.events ?? [];
    const storms = ev.filter((e) => e.category === 'severeStorms');
    add(s.activeStorms, !evData ? noData('events') : storms.length ? storms.map((st) => st.title.replace(/^Tropical Cyclone /, '')).join(', ') : s.noneReported);
    add(s.wildfiresTracked, evData ? nf0.format(ev.filter((e) => e.category === 'wildfires').length) : noData('events'));
    add(s.volcanoReportsYear, evData ? nf0.format(ev.filter((e) => e.category === 'volcanoes').length) : noData('events'));
    const au = this.hooks.aurora();
    if (au.observed) add(s.auroraChanceMax, s.auroraNS(au.north, au.south));
    const moonEl = this.liveText(h('span'), () => {
      const now = new Date();
      const m = moonState(now);
      return tr().moonLit(moonPhaseName(m.phaseAngle, moonWaxing(now)), Math.round(m.fraction * 100));
    });
    add(s.moonLabel, moonEl);
    s2.append(dl);
    root.append(s2);

    // Space weather summary
    const s3 = h('section');
    s3.append(h('h2', { style: 'margin:0 0 8px' }, s.spaceWeather));
    const kp = feeds.kp.data?.at(-1);
    const wind = feeds.wind.data?.[0];
    const mag = feeds.mag.data?.[0];
    const xr = feeds.xrays.data?.at(-1);
    const sc = feeds.scales.data?.['0'];
    const dl2 = h('dl.dl.num');
    const add2 = (k: string, v: string | HTMLElement) => dl2.append(h('dt', {}, k), h('dd', {}, v));
    if (kp) add2(s.kpIndex, h('span', {}, `${nf1.format(kp.Kp)} `, kpChip(kp.Kp)));
    if (wind) add2(s.solarWind, `${nf0.format(wind.speed)} km/s · ${nf1.format(wind.density)} p/cm³`);
    if (mag) add2(s.imfBz, `${signed1(mag.bz)} nT${mag.bz < -5 ? s.southward : ''}`);
    if (xr) add2(s.xrayFlux, s.flareClassLabel(flareClass(xr.flux)));
    if (sc) add2(s.noaaScales, `R${sc.R.Scale} · S${sc.S.Scale} · G${sc.G.Scale}`);
    s3.append(dl2.childElementCount ? dl2 : this.feedError('kp') ?? h('p.muted', {}, s.loadingEllipsis));
    s3.append(h('div.actions', {}, h('button.btn', { onclick: () => this.setTab('sun') }, s.openTheSun)));
    root.append(s3);

    // People in space
    const s4 = h('section');
    const crew = feeds.crew.data;
    s4.append(h('h2', { style: 'margin:0 0 8px' }, crew ? s.peopleInSpaceCount(crew.length) : s.peopleInSpace));
    if (crew) {
      const grid = h('div.crew');
      for (const a of crew) grid.append(person(a));
      s4.append(grid);
    } else s4.append(this.feedError('crew') ?? h('p.muted', {}, s.loadingEllipsis));
    root.append(s4);

    // This week's flybys, drawn in 3D
    root.append(this.hooks.flybySection((fn) => this.live.push(fn), () => this.refresh()));

    // Near-Earth asteroids (next 60 days)
    const s5 = h('section');
    s5.append(h('h2', { style: 'margin:0 0 6px' }, s.asteroidApproaches));
    const neo = feeds.neo.data;
    if (neo) {
      const upcoming = neo.filter((n) => Date.parse(n.date.replace(/(\d{4})-(\w{3})-(\d{2})/, '$2 $3 $1') + ' UTC') > Date.now()).slice(0, 5);
      const ul = h('ul.list');
      for (const n of upcoming) {
        const row = neoRow(n);
        if (this.hooks.hasFlyby(n.des)) {
          ul.append(h('li', {}, h('button', { style: 'width:100%;text-align:left', onclick: () => this.hooks.selectFlyby(n.des) }, row)));
        } else ul.append(h('li', {}, row));
      }
      s5.append(ul, h('p.muted', { style: 'margin:6px 0 0;font-size:11.5px' }, s.asteroidFootnote));
    } else s5.append(this.feedError('neo') ?? h('p.muted', {}, s.loadingEllipsis));
    root.append(s5);
    return root;
  }

  // ---- Sun --------------------------------------------------------------------
  private sun() {
    const s = tr();
    const root = h('div');
    const s1 = h('section');
    const img = h('img', { alt: s.sdoImgAlt, src: `/api/sun-${this.sdo}`, decoding: 'async' }) as HTMLImageElement;
    img.onerror = () => img.replaceWith(h('div.error-box', {}, s.sdoUnavailable));
    const info = h('p.muted', { style: 'font-size:12px;margin:8px 0 0' }, s.sdoInfo[this.sdo]);
    const seg = h('div.seg', { role: 'group', 'aria-label': s.wavelengthAria });
    for (const ch of SDO_IDS) {
      seg.append(
        h(
          'button',
          {
            'aria-pressed': String(ch === this.sdo),
            onclick: () => {
              this.sdo = ch;
              this.render();
            },
          },
          s.sdoChannels[ch],
        ),
      );
    }
    s1.append(h('p.title', {}, s.theSunNow), h('p.kicker', {}, s.sdoKicker), h('div.sun-img', {}, img), seg, info);
    root.append(s1);

    const s2 = h('section');
    const xr = feeds.xrays.data;
    const xc = h('canvas.chart') as HTMLCanvasElement;
    s2.append(h('div.row', {}, h('h2', { style: 'margin:0' }, s.xrayFluxGoes), h('span.num.dim', {}, xr?.length ? flareClass(xr[xr.length - 1].flux) : '')), xc);
    if (xr) requestAnimationFrame(() => drawXray(xc, xr));
    else s2.append(this.feedError('xrays') ?? h('p.muted', {}, s.loadingEllipsis));
    const fl = feeds.flares.data;
    if (fl?.length) {
      const big = [...fl].filter((f) => f.max_class).sort((a, b) => Date.parse(b.max_time) - Date.parse(a.max_time)).slice(0, 4);
      const ul = h('ul.list');
      for (const f of big)
        ul.append(h('li', {}, h('div.row', { style: 'padding:6px 0' }, h('span.num', {}, s.flareEvent(f.max_class)), h('span.muted.num', {}, utcStamp(Date.parse(f.max_time))))));
      s2.append(h('p.muted', { style: 'margin:10px 0 2px' }, s.recentFlares), ul);
    }
    root.append(s2);

    const s3 = h('section');
    const kc = h('canvas.chart') as HTMLCanvasElement;
    const kp = feeds.kp.data;
    s3.append(h('div.row', {}, h('h2', { style: 'margin:0' }, s.geomagneticKp), kp?.length ? kpChip(kp[kp.length - 1].Kp) : ''), kc);
    if (kp) requestAnimationFrame(() => drawKp(kc, kp));
    else s3.append(this.feedError('kp') ?? h('p.muted', {}, s.loadingEllipsis));
    root.append(s3);

    const s4 = h('section');
    const wc = h('canvas.chart') as HTMLCanvasElement;
    const bc = h('canvas.chart') as HTMLCanvasElement;
    const wind = feeds.wind.data;
    const mag = feeds.mag.data;
    s4.append(
      h('div.row', {}, h('h2', { style: 'margin:0' }, s.solarWindSpeed), h('span.num.dim', {}, wind?.[0] ? `${nf0.format(wind[0].speed)} km/s` : '')),
      wc,
      h('div.row', { style: 'margin-top:8px' }, h('h2', { style: 'margin:0' }, s.interplanetaryBz), h('span.num.dim', {}, mag?.[0] ? `${signed1(mag[0].bz)} nT` : '')),
      bc,
      h('p.muted', { style: 'font-size:11.5px;margin:6px 0 0' }, s.l1Footnote),
    );
    if (wind) requestAnimationFrame(() => drawSpark(wc, wind.map((r) => ({ t: r.t, v: r.speed })), '#f2b45a'));
    if (mag) requestAnimationFrame(() => drawSpark(bc, mag.map((r) => ({ t: r.t, v: r.bz })), '#9cc8ff', { zero: true }));
    if (!wind) s4.append(this.feedError('wind') ?? '');
    root.append(s4);
    return root;
  }

  // ---- Launches ---------------------------------------------------------------
  private launches() {
    const s = tr();
    const root = h('div');
    const ls = feeds.launches.data;
    if (!ls) return this.feedError('launches') ?? h('p.muted', {}, s.loadingEllipsis);
    root.append(h('p.title', {}, s.upcomingLaunches), h('p.kicker', {}, s.launchesKicker));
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
            h('span', {}, launchTitle(l)),
            cd,
            h('span.l2', {}, `${l.rocket} · ${l.location}${l.status && l.status !== 'Go' ? ` · ${launchStatusLabel(l.statusName)}` : ''}`),
          ),
        ),
      );
    }
    root.append(ul);
    return root;
  }

  // ---- News ---------------------------------------------------------------------
  private news() {
    const s = tr();
    const root = h('div');
    const items = feeds.news.data;
    if (!items) return this.feedError('news') ?? h('p.muted', {}, s.loadingEllipsis);
    root.append(h('p.title', {}, s.spaceflightNews), h('p.kicker', {}, s.newsKicker));
    for (const a of items.slice(0, 24)) root.append(newsItem(a));
    return root;
  }

  // ---- Dossiers --------------------------------------------------------------------
  private dossier(p: Pick) {
    const s = tr();
    const root = h('div');
    root.append(h('button.back', { onclick: () => this.hooks.clearSelection() }, svgIcon(ICONS.back), s.backToBriefing));
    if (p.kind === 'satellite') root.append(this.satDossier(p));
    else if (p.kind === 'quake') root.append(this.quakeDossier(p.data as Quake));
    else if (p.kind === 'event') root.append(this.eventDossier(p.data as EonetEvent));
    else if (p.kind === 'launch') root.append(this.padDossier(p.data as PadGroup));
    else if (p.kind === 'aircraft') root.append(this.aircraftDossier(p));
    else if (p.kind === 'moon') root.append(this.moonDossier(p));
    else if (p.kind === 'jwst') root.append(this.jwstDossier(p));
    else if (p.kind === 'asteroid' || p.kind === 'lpoint' || p.kind === 'probe') root.append(this.hooks.deepDossier(p, (fn) => this.live.push(fn)));
    else if (p.kind === 'place') root.append(this.hooks.placeDossier((fn) => this.live.push(fn)));
    else if (p.kind === 'physio' || p.kind === 'interior') root.append(this.hooks.physioDossier(p));
    else if (p.kind === 'climate') root.append(this.hooks.climateDossier());
    else if (p.kind === 'country' || p.kind === 'city' || p.kind === 'cable' || p.kind === 'trade' || p.kind === 'compare')
      root.append(this.hooks.humanDossier(p, (fn) => this.live.push(fn)));
    return root;
  }

  private satDossier(p: Pick) {
    const s = tr();
    const { meta, index } = p.data as SatState;
    const g = SAT_GROUPS.find((x) => x.cats.includes(meta.cat))!;
    const wrap = h('div');
    wrap.append(
      h('p.title', {}, titleCase(meta.name)),
      h('p.kicker', {}, h('span', { style: `color:${g.color}` }, '● '), `${satGroupLabel(g.id, g.label)} · NORAD ${meta.id} · ${meta.intl}`),
    );
    const alt = h('span');
    const spd = h('span');
    const sub = h('span');
    const lit = h('span');
    const big = h('div.row', {}, h('div.big.num', {}, alt, h('small', {}, 'km')), h('div.big.num', { style: 'text-align:right' }, spd, h('small', {}, 'km/s')));
    const dl = h('dl.dl.num');
    const add = (k: string, v: string | HTMLElement) => dl.append(h('dt', {}, k), h('dd', {}, v));
    add(s.satGroundPoint, sub);
    add(s.satSunlight, lit);
    add(s.satMeanOrbit, `${nf0.format(meta.perigeeKm)} × ${nf0.format(meta.apogeeKm)} km`);
    add(s.satInclination, `${nf1.format(meta.incDeg)}°`);
    add(s.satPeriod, meta.periodMin > 180 ? s.unitHours(nf1.format(meta.periodMin / 60)) : s.unitMinutes(nf1.format(meta.periodMin)));
    add(s.satOrbitsPerDay, nf1.format(1440 / meta.periodMin));
    add(s.satElementsEpoch, ago(meta.epoch));
    this.live.push(() => {
      const cur = tr();
      const w = this.hooks.satWorld(index);
      const r = w.length();
      alt.textContent = nf0.format((r - 1) * 6371);
      spd.textContent = fmtFixed(this.hooks.satSpeed(index), 2);
      const theta = siderealAngle(clock.date());
      const local = w.clone().applyAxisAngle(new Vector3(0, 1, 0), -theta);
      const ll = localToLatLon(local);
      sub.textContent = latLon(ll.lat, ll.lon);
      const sun = this.hooks.sunDir();
      const ps = w.dot(sun);
      const perp = w.clone().addScaledVector(sun, -ps).length();
      lit.textContent = ps < 0 && perp < 1 ? cur.satInShadow : cur.satSunlit;
    });
    const followBtn = h('button.btn.primary', { 'aria-pressed': String(this.hooks.isFollowing(p)) }, s.satRideAlong);
    followBtn.onclick = () => {
      this.hooks.follow(p);
      followBtn.setAttribute('aria-pressed', String(this.hooks.isFollowing(p)));
    };
    wrap.append(
      h('p.muted', { style: 'margin:10px 0 2px' }, s.satAltSpeedLive),
      big,
      dl,
      h('div.actions', {}, followBtn, h('a.btn', { href: `https://celestrak.org/satcat/records.php?CATNR=${meta.id}`, target: '_blank', rel: 'noopener' }, s.satCatalogueRecord)),
      h('p.muted', { style: 'font-size:11.5px;margin-top:12px' }, s.satFootnote),
    );
    return wrap;
  }

  private quakeDossier(q: Quake) {
    const s = tr();
    const wrap = h('div');
    const when = this.liveText(h('span'), () => ago(q.time));
    wrap.append(
      h('div.row', {}, h('div.big.num', { style: 'color:var(--magma)' }, `M${fmtFixed(q.mag, 1)}`), when),
      h('p.title', { style: 'margin-top:8px' }, q.place ?? s.unknownLocation),
      h('p.kicker', {}, utcStamp(q.time)),
    );
    const dl = h('dl.dl.num');
    const add = (k: string, v: string) => dl.append(h('dt', {}, k), h('dd', {}, v));
    add(s.quakeDepth, `${nf1.format(q.depth)} km${q.depth < 70 ? s.quakeShallow : q.depth > 300 ? s.quakeDeep : ''}`);
    add(s.quakeLocation, latLon(q.lat, q.lon));
    if (q.felt) add(s.quakeFeltReports, nf0.format(q.felt));
    if (q.alert) add(s.quakePagerAlert, q.alert);
    add(s.quakeTsunamiFlag, q.tsunami ? s.quakeTsunamiYes : s.quakeTsunamiNo);
    add(s.quakeSignificance, String(q.sig));
    const energy = Math.pow(10, 1.5 * q.mag + 4.8);
    add(s.quakeEnergyReleased, `${(energy / 4.184e12).toPrecision(2)} kt TNT`);
    wrap.append(
      dl,
      h('div.actions', {}, h('a.btn', { href: q.url, target: '_blank', rel: 'noopener' }, s.quakeUsgsPage)),
      h('p.muted', { style: 'font-size:11.5px;margin-top:12px' }, s.quakeFootnote),
    );
    return wrap;
  }

  private eventDossier(e: EonetEvent) {
    const s = tr();
    const st = EVENT_STYLE[e.category];
    const last = e.geometry[e.geometry.length - 1];
    const first = e.geometry[0];
    const wrap = h('div');
    wrap.append(h('p.title', {}, e.title), h('p.kicker', {}, h('span', { style: `color:${st?.color}` }, '● '), eventCategoryLabel(e.category, e.categoryTitle)));
    const dl = h('dl.dl.num');
    const add = (k: string, v: string) => dl.append(h('dt', {}, k), h('dd', {}, v));
    add(s.eventLastObserved, `${utcStamp(Date.parse(last.date))} (${ago(Date.parse(last.date))})`);
    if (e.geometry.length > 1) add(s.eventFirstObserved, utcStamp(Date.parse(first.date)));
    add(s.eventLocation, latLon(last.lat, last.lon));
    if (last.magnitude != null) add(e.category === 'severeStorms' ? s.eventMaxWind : s.eventMagnitude, `${last.magnitude} ${last.unit ?? ''}`);
    if (e.category === 'severeStorms') add(s.eventTrackPoints, String(e.geometry.length));
    wrap.append(dl);
    if (e.category === 'volcanoes') wrap.append(h('p.muted', { style: 'font-size:11.5px;margin-top:10px' }, s.eventVolcanoFootnote));
    if (e.source) wrap.append(h('div.actions', {}, h('a.btn', { href: e.source, target: '_blank', rel: 'noopener' }, s.eventSourceReport)));
    return wrap;
  }

  private padDossier(pad: PadGroup) {
    const s = tr();
    const wrap = h('div');
    const l = pad.launches[0];
    wrap.append(
      h('p.title', {}, l.location),
      h('p.kicker', {}, l.pad),
      h('div.actions', { style: 'margin:8px 0 12px' }, h('button.btn.primary', { onclick: () => this.hooks.flyToLatLon(pad.lat, pad.lon, 1.036) }, s.padCloseUp)),
    );
    for (const x of pad.launches) {
      const t = Date.parse(x.net);
      const sec = h('section');
      const cd = this.liveText(h('div.countdown.num'), () => launchClock(x));
      sec.append(
        x.image ? h('img', { src: feedImage(x.image), alt: '', style: 'width:100%;height:150px;object-fit:cover;border-radius:10px;margin-bottom:10px;background:#0b1220', loading: 'lazy', onerror: (e: Event) => (e.target as HTMLElement).remove() }) : '',
        h('p.title.sm', {}, launchTitle(x)),
        h('p.kicker', {}, `${x.rocket} · ${x.provider}`),
        cd,
      );
      const dl = h('dl.dl.num');
      const add = (k: string, v: string) => dl.append(h('dt', {}, k), h('dd', {}, v));
      add(s.padTargetTime, utcStamp(t));
      add(s.padStatus, launchStatusLabel(x.statusName));
      if (x.orbit) add(s.padOrbit, x.orbit);
      if (x.missionType) add(s.padMissionType, x.missionType);
      if (x.probability != null) add(s.padWeatherGo, `${x.probability}%`);
      sec.append(dl);
      if (x.description) sec.append(h('p.dim', { style: 'margin:10px 0 0;font-size:12.5px' }, x.description));
      wrap.append(sec);
    }
    return wrap;
  }

  private aircraftDossier(p: Pick) {
    const s = tr();
    const { row } = p.data as { row: [string, string, string, number, number, number, number, number, number] };
    const [icao, callsign, country, , , alt, vel, track, vr] = row;
    const wrap = h('div');
    wrap.append(h('p.title', {}, callsign || icao.toUpperCase()), h('p.kicker', {}, s.aircraftRegisteredIn(icao.toUpperCase(), country)));
    const dl = h('dl.dl.num');
    const add = (k: string, v: string) => dl.append(h('dt', {}, k), h('dd', {}, v));
    add(s.aircraftAltitude, `${nf0.format(alt)} m (FL${String(Math.round(alt / 30.48)).padStart(3, '0')})`);
    add(s.aircraftGroundSpeed, s.unitKmh(nf0.format(vel * 3.6)));
    add(s.aircraftTrack, `${track}°`);
    add(s.aircraftVerticalRate, `${vr > 0 ? '+' : ''}${vr} m/s`);
    const reported = feeds.aircraft.data?.time ? feeds.aircraft.data.time * 1000 : null;
    if (reported) add(s.aircraftReport, ago(reported));
    wrap.append(
      dl,
      h('p.muted', { style: 'font-size:11.5px;margin-top:12px' }, s.aircraftFootnote),
      callsign ? h('div.actions', {}, h('a.btn', { href: `https://globe.adsbexchange.com/?icao=${icao}`, target: '_blank', rel: 'noopener' }, s.aircraftAdsbBtn)) : '',
    );
    return wrap;
  }

  private moonDossier(_p: Pick) {
    const s = tr();
    const wrap = h('div');
    wrap.append(h('p.title', {}, s.theMoon), h('p.kicker', {}, s.moonKicker));
    const dist = h('span');
    const phase = h('span');
    const lit = h('span');
    const dl = h('dl.dl.num');
    dl.append(h('dt', {}, s.moonDistance), h('dd', {}, dist), h('dt', {}, s.moonPhase), h('dd', {}, phase), h('dt', {}, s.moonIlluminated), h('dd', {}, lit));
    this.live.push(() => {
      const m = moonState(clock.date());
      dist.textContent = `${nf0.format(m.distanceKm)} km`;
      phase.textContent = moonPhaseName(m.phaseAngle, moonWaxing(clock.date()));
      lit.textContent = `${nf1.format(m.fraction * 100)}%`;
    });
    wrap.append(dl);
    return wrap;
  }

  private jwstDossier(_p: Pick) {
    const s = tr();
    const wrap = h('div');
    wrap.append(h('p.title', {}, s.jwstTitle), h('p.kicker', {}, s.jwstKicker));
    const dist = h('span');
    const src = h('span', { style: 'font-size:12px' });
    const dl = h('dl.dl.num');
    dl.append(
      h('dt', {}, s.jwstDistance),
      h('dd', {}, dist),
      h('dt', {}, s.jwstOrbit),
      h('dd', {}, s.jwstOrbitVal),
      h('dt', {}, s.jwstSunshield),
      h('dd', {}, s.jwstSunshieldVal),
      h('dt', {}, trd().jwstSource),
      h('dd', {}, src),
    );
    this.live.push(() => {
      dist.textContent = `${nf0.format(this.hooks.jwstPos().length() * EARTH_RADIUS_KM)} km`;
      src.textContent = this.hooks.jwstSource();
    });
    wrap.append(dl, h('p.muted', { style: 'font-size:11.5px;margin-top:12px' }, s.jwstFootnote));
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
  if (l.status === 'TBD') return tr().launchNet(utcShortDate(t));
  return countdown(t - Date.now());
}

function kpChip(kp: number) {
  const s = tr();
  const g = kp >= 9 ? 5 : kp >= 8 ? 4 : kp >= 7 ? 3 : kp >= 6 ? 2 : kp >= 5 ? 1 : 0;
  const label = g ? s.kpStorm(g) : kp >= 4 ? s.kpActive : s.kpQuiet;
  return h(`span.chip.${g ? 'hot' : kp >= 4 ? 'warn' : 'ok'}`, {}, label);
}

/** Feed pictures load through the gateway (same origin; see server/media.ts). */
const feedImage = (u: string) => `/api/img?u=${encodeURIComponent(u)}`;

function person(a: Astronaut) {
  const blank = () => h('span', { style: 'width:34px;height:34px;border-radius:50%;background:#0b1220;flex:none' });
  const img: HTMLElement = a.image
    ? h('img', { src: feedImage(a.image), alt: '', loading: 'lazy', onerror: () => img.replaceWith(blank()) })
    : blank();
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
  const ph = () => h('span.news-ph', { 'aria-hidden': 'true' }, a.site.replace(/[^A-Za-z]/g, '').slice(0, 2));
  // No picture, or the gateway could not get one (204: gone / hot-link protected / not an image): a quiet monogram tile.
  const img = a.image ? (h('img', { src: feedImage(a.image), alt: '', loading: 'lazy' }) as HTMLImageElement) : ph();
  if (a.image) (img as HTMLImageElement).onerror = () => img.replaceWith(ph());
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
