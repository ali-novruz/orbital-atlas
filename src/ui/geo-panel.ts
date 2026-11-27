/**
 * Geography Workbench Dock (Time Zones, Seasons & 23.5° Tilt, Measure & Live Elevation Profile).
 *
 * Only appears when at least one interactive geography tool is enabled; keeps the canvas
 * uncluttered while providing full classroom-grade live readouts and an interactive
 * ETOPO 2022 elevation profile canvas chart.
 */
import { clock } from '../core/clock';
import {
  computeDaylight,
  formatDurationHM,
  formatHMS,
  formatUtcOffset,
  getSeasonMoments,
  KM2_TO_MI2,
  KM_TO_MI,
  OBLIQUITY_DEG,
  PROFILE_PRESETS,
  SEASON_CITIES,
  trueSolarTimeHours,
  type GeoPoint,
  type ProfilePreset,
  type SeasonId,
} from '../layers/geo/math';
import type { MeasureLayer, ProfileSample } from '../layers/geo/measure';
import type { SeasonsLayer } from '../layers/geo/seasons';
import type { TimeZoneLayer } from '../layers/geo/timezones';
import { h, ICONS, moveFocus, svgIcon } from './dom';
import { fmtFixed, fmtSigned, latLon, nf0, nf1 } from './format';
import { getLang, onLangChange } from './i18n';
import { trg } from './i18n-geo';

export type GeoToolTab = 'timezones' | 'seasons' | 'measure';

export interface GeoDockHooks {
  timezones: TimeZoneLayer;
  seasons: SeasonsLayer;
  measure: MeasureLayer;
  flyToLatLon(lat: number, lon: number, dist?: number, dur?: number): void;
  onToolClose(tab: GeoToolTab): void;
  onRailSync(): void;
  onTickSound(): void;
}

const TZ_QUICK_CITIES: { lat: number; lon: number; en: string; az: string }[] = [
  { lat: 40.41, lon: 49.87, en: 'Baku', az: 'Bakı' },
  { lat: 51.51, lon: -0.13, en: 'London', az: 'London' },
  { lat: 40.71, lon: -74.01, en: 'New York', az: 'Nyu-York' },
  { lat: 19.08, lon: 72.88, en: 'Mumbai', az: 'Mumbay' },
  { lat: 35.69, lon: 139.69, en: 'Tokyo', az: 'Tokio' },
];

export class GeoDock {
  el: HTMLElement;
  activeTab: GeoToolTab | null = null;
  collapsed = false;

  private headerEl: HTMLElement;
  private bodyEl: HTMLElement;
  private liveFns: (() => void)[] = [];
  private hoverIdx = -1;

  constructor(private hooks: GeoDockHooks) {
    this.headerEl = h('div.gd-head');
    this.bodyEl = h('div.gd-body');
    this.el = h('section.geodock.glass', { hidden: true, role: 'region' }, this.headerEl, this.bodyEl);

    this.hooks.timezones.onChange = () => {
      this.render();
      this.hooks.onRailSync();
    };
    this.hooks.seasons.onChange = () => this.render();
    this.hooks.measure.onChange = () => {
      this.render();
      this.hooks.onRailSync();
    };
    onLangChange(() => this.render());
  }

  /** Activate or switch to a tool tab when a layer is turned on. */
  focusTab(tab: GeoToolTab, focusEl = false) {
    const wasHidden = this.el.hidden || this.collapsed;
    this.activeTab = tab;
    this.collapsed = false;
    this.render();
    if (focusEl && wasHidden) {
      const btn = this.headerEl.querySelector<HTMLElement>('button.gd-tab[aria-selected="true"]');
      moveFocus(btn ?? this.el);
    }
  }

  /** Sync visibility when layers toggle on/off. */
  syncVisibility() {
    const open = this.openTabs();
    if (!open.length) {
      this.activeTab = null;
      this.el.hidden = true;
      return;
    }
    if (!this.activeTab || !open.includes(this.activeTab)) {
      this.activeTab = open[open.length - 1];
    }
    this.el.hidden = false;
    this.render();
  }

  private openTabs(): GeoToolTab[] {
    const out: GeoToolTab[] = [];
    if (this.hooks.timezones.visible) out.push('timezones');
    if (this.hooks.seasons.visible) out.push('seasons');
    if (this.hooks.measure.visible) out.push('measure');
    return out;
  }

  /** Called once per second to refresh live clocks & solar values. */
  tick() {
    if (this.el.hidden || this.collapsed) return;
    for (const fn of this.liveFns) fn();
  }

  render() {
    const open = this.openTabs();
    if (!open.length) {
      this.el.hidden = true;
      this.activeTab = null;
      return;
    }
    if (!this.activeTab || !open.includes(this.activeTab)) {
      this.activeTab = open[0];
    }
    this.el.hidden = false;
    this.el.classList.toggle('collapsed', this.collapsed);

    const s = trg();
    this.el.setAttribute('aria-label', s.dockAria);
    this.liveFns = [];

    // Header: tool tabs + collapse/close buttons
    const tabMeta: Record<GeoToolTab, { label: string; color: string }> = {
      timezones: { label: s.tabTimezones, color: '#7ec8ff' },
      seasons: { label: s.tabSeasons, color: '#ffab5e' },
      measure: { label: s.tabMeasure, color: '#6ff0a8' },
    };

    const tabsWrap = h('div.gd-tabs', { role: 'tablist' });
    for (const tab of open) {
      const m = tabMeta[tab];
      const btn = h(
        'button.gd-tab',
        {
          role: 'tab',
          'aria-selected': String(tab === this.activeTab),
          style: `--tc:${m.color}`,
          onclick: () => {
            this.activeTab = tab;
            this.collapsed = false;
            this.hooks.onTickSound();
            this.render();
          },
        },
        h('i'),
        m.label,
      );
      tabsWrap.append(btn);
    }

    const collapseBtn = h(
      'button.gd-ctl',
      {
        title: this.collapsed ? s.expandBtn : s.collapseBtn,
        'aria-label': this.collapsed ? s.expandBtn : s.collapseBtn,
        onclick: () => {
          this.collapsed = !this.collapsed;
          this.hooks.onTickSound();
          this.render();
        },
      },
      this.collapsed ? '▴' : '▾',
    );
    const closeBtn = h(
      'button.gd-ctl',
      {
        title: s.closeToolBtn,
        'aria-label': s.closeToolBtn,
        onclick: () => {
          if (this.activeTab) this.hooks.onToolClose(this.activeTab);
        },
      },
      svgIcon(ICONS.close, 13),
    );

    this.headerEl.replaceChildren(tabsWrap, h('div.gd-ctls', {}, collapseBtn, closeBtn));

    if (this.collapsed) {
      this.bodyEl.replaceChildren();
      return;
    }

    if (this.activeTab === 'timezones') this.bodyEl.replaceChildren(this.buildTimezones());
    else if (this.activeTab === 'seasons') this.bodyEl.replaceChildren(this.buildSeasons());
    else if (this.activeTab === 'measure') this.bodyEl.replaceChildren(this.buildMeasure());

    this.tick();
  }

  // ------------------------------------------------------------------ 1. Time Zones
  private buildTimezones(): HTMLElement {
    const s = trg();
    const tz = this.hooks.timezones;
    const lang = getLang();
    const wrap = h('div.gd-pane.gd-tz');

    const quickRow = h(
      'div.gd-chips',
      {},
      ...TZ_QUICK_CITIES.map((c) =>
        h(
          'button.gd-chip',
          {
            onclick: () => {
              tz.selectPoint(c.lat, c.lon);
              this.hooks.flyToLatLon(c.lat, c.lon, 2.35);
              this.hooks.onTickSound();
            },
          },
          lang === 'az' ? c.az : c.en,
        ),
      ),
    );

    if (tz.loading) {
      wrap.append(h('p.muted', { style: 'margin:4px 0' }, s.tzLoading));
      return wrap;
    }

    const sel = tz.selection;
    if (!sel) {
      wrap.append(
        h('div.gd-empty', {}, h('p', { style: 'margin:0 0 8px' }, s.tzHint), quickRow),
      );
      return wrap;
    }

    const { lat, lon, lookup } = sel;
    const localEl = h('span.gd-big.num');
    const solarEl = h('span.gd-big.num', { style: 'color:var(--sodium)' });
    const deltaEl = h('span.num');
    const eotEl = h('span.num');

    const updateClocks = () => {
      const now = clock.date();
      const utcH = now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
      const civilH = ((utcH + lookup.offsetHours) % 24 + 24) % 24;
      const { hours: solarH, eotMin } = trueSolarTimeHours(now, lon);
      localEl.textContent = formatHMS(civilH);
      solarEl.textContent = formatHMS(solarH);

      // Difference civil - true solar in minutes (wrapped to [-720, +720])
      let diffMin = (civilH - solarH) * 60;
      if (diffMin > 720) diffMin -= 1440;
      if (diffMin < -720) diffMin += 1440;
      const absMin = Math.round(Math.abs(diffMin));
      const fmtM = absMin >= 60 ? `${Math.floor(absMin / 60)}${s.unitH} ${absMin % 60}${s.unitM}` : `${absMin}${s.unitM}`;
      deltaEl.textContent = absMin < 1 ? s.tzExact : diffMin > 0 ? s.tzAhead(fmtM) : s.tzBehind(fmtM);
      eotEl.textContent = `${fmtSigned(eotMin, 1)} ${s.unitM}`;
    };
    this.liveFns.push(updateClocks);

    const hero = h(
      'div.gd-tz-hero',
      {},
      h('div.gd-kv', {}, h('span.gd-lbl', {}, s.tzUtcOffset), h('span.gd-badge.num', {}, lookup.offsetLabel)),
      h('div.gd-kv', {}, h('span.gd-lbl', {}, s.tzLocalTime), localEl),
      h('div.gd-kv', {}, h('span.gd-lbl', {}, s.tzSolarTime), solarEl),
    );

    const meta = h(
      'div.gd-tz-meta',
      {},
      h('span.num.dim', {}, latLon(lat, lon)),
      h('span.dim', {}, '·'),
      deltaEl,
      h('span.dim', {}, '·'),
      h('span.dim', {}, `${s.tzEot}: `),
      eotEl,
      h('span.dim', {}, '·'),
      h('span.dim.num', {}, `${s.tzSolarBand}: ${formatUtcOffset(lookup.solarZoneHours)}`),
    );

    const placesText = lookup.places || s.tzOceanBand;
    const regionLine = h('div.gd-tz-places', { title: placesText }, h('span.dim', {}, `${s.tzRegion}: `), placesText);

    wrap.append(hero, meta, regionLine, quickRow);
    return wrap;
  }

  // ------------------------------------------------------------------ 2. Seasons & 23.5° Tilt
  private buildSeasons(): HTMLElement {
    const s = trg();
    const sea = this.hooks.seasons;
    const lang = getLang();
    const wrap = h('div.gd-pane.gd-sea');

    const curDate = clock.date();
    const curYear = curDate.getUTCFullYear();
    const moments = getSeasonMoments(curYear);

    // Determine which solstice/equinox is active (within ±2 days)
    const activeSeason = (['vernal', 'summer', 'autumnal', 'winter'] as SeasonId[]).find(
      (id) => Math.abs(curDate.getTime() - moments[id].getTime()) < 2 * 86400_000,
    );

    const jumpSeason = (id: SeasonId) => {
      const m = moments[id];
      // Set exact season day at ~07:00 UTC so the morning terminator slices right across Europe/Africa while
      // the subsolar point & tilted polar circle sit cleanly in view.
      const d = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate(), 7, 0, 0));
      clock.setRate(0);
      clock.jumpTo(d.getTime());
      const viewLat = id === 'summer' ? 30 : id === 'winter' ? -22 : 14;
      this.hooks.flyToLatLon(viewLat, sea.city.lon - 8, 3.15, 1.2);
      this.hooks.onTickSound();
      this.render();
    };

    const seasonBtns = h(
      'div.gd-seasons-row',
      {},
      ...(['vernal', 'summer', 'autumnal', 'winter'] as SeasonId[]).map((id) => {
        const meta = s.seasonBtns[id];
        return h(
          'button.gd-sbtn',
          {
            'aria-pressed': String(activeSeason === id),
            onclick: () => jumpSeason(id),
          },
          h('b', {}, meta.date),
          h('span', {}, meta.name),
        );
      }),
    );

    // Day-of-year slider (1..365) for continuous seasonal exploration
    const jan1 = Date.UTC(curYear, 0, 1);
    const doy = Math.max(1, Math.min(365, Math.floor((curDate.getTime() - jan1) / 86400_000) + 1));
    const doyVal = h('span.num.dim');
    const slider = h('input.gd-slider', {
      type: 'range',
      min: '1',
      max: '365',
      step: '1',
      value: String(doy),
      'aria-label': s.seasonDayOfYear,
    }) as HTMLInputElement;
    slider.oninput = () => {
      const dayNum = Number(slider.value);
      const t = jan1 + (dayNum - 1) * 86400_000 + 9 * 3600_000;
      clock.setRate(0);
      clock.jumpTo(t);
      updateSolarReadout();
    };

    const liveBtn = h(
      'button.gd-chip',
      {
        onclick: () => {
          clock.goLive();
          this.hooks.onTickSound();
          this.render();
        },
      },
      s.seasonReturnLive,
    );

    // City selector chips
    const cityRow = h(
      'div.gd-chips',
      {},
      ...SEASON_CITIES.map((c) =>
        h(
          'button.gd-chip',
          {
            'aria-pressed': String(sea.city.id === c.id),
            onclick: () => {
              sea.setCity(c);
              this.hooks.flyToLatLon(Math.max(-68, Math.min(68, c.lat * 0.7)), c.lon, 3.0);
              this.hooks.onTickSound();
            },
          },
          lang === 'az' ? c.nameAz : c.nameEn,
        ),
      ),
    );

    // Live daylight/night readouts + visual proportion bar
    const subsolarEl = h('span.num');
    const noonEl = h('span.num');
    const dayTxtEl = h('span.num.gd-day-txt');
    const nightTxtEl = h('span.num.gd-night-txt');
    const dayBarFill = h('i.gd-bar-day');
    const polarBadge = h('span.chip.warn', { hidden: true });
    const cityLabelEl = h('b', {}, lang === 'az' ? sea.city.nameAz : sea.city.nameEn);

    const updateSolarReadout = () => {
      const dt = clock.date();
      const info = computeDaylight(sea.city.lat, dt);
      const ns = info.subsolarLat >= 0 ? (lang === 'az' ? 'Şm' : 'N') : lang === 'az' ? 'C' : 'S';
      const absSub = Math.abs(info.subsolarLat);
      const zoneName =
        absSub < 1.2
          ? s.zenithEquator
          : info.subsolarLat > 22.8
            ? s.zenithCancer
            : info.subsolarLat < -22.8
              ? s.zenithCapricorn
              : info.subsolarLat > 0
                ? s.zenithNorth
                : s.zenithSouth;

      subsolarEl.textContent = `${fmtFixed(absSub, 1)}°${ns} (${zoneName})`;
      noonEl.textContent = `${fmtFixed(info.noonAltitudeDeg, 1)}°`;
      dayTxtEl.textContent = `${s.seasonDaylight}: ${formatDurationHM(info.daylightHours, s.unitH, s.unitM)}`;
      nightTxtEl.textContent = `${s.seasonNight}: ${formatDurationHM(info.nightHours, s.unitH, s.unitM)}`;
      dayBarFill.style.width = `${(info.daylightHours / 24) * 100}%`;

      if (info.polar === 'day') {
        polarBadge.hidden = false;
        polarBadge.textContent = s.seasonPolarDay;
        polarBadge.className = 'chip warn';
      } else if (info.polar === 'night') {
        polarBadge.hidden = false;
        polarBadge.textContent = s.seasonPolarNight;
        polarBadge.className = 'chip hot';
      } else {
        polarBadge.hidden = true;
      }

      const monthNamesEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const monthNamesAz = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'İyn', 'İyl', 'Avq', 'Sen', 'Okt', 'Noy', 'Dek'];
      const mName = (lang === 'az' ? monthNamesAz : monthNamesEn)[dt.getUTCMonth()];
      doyVal.textContent = `${dt.getUTCDate()} ${mName}`;
      if (slider.getAttribute('aria-valuetext') !== doyVal.textContent) slider.setAttribute('aria-valuetext', doyVal.textContent);
    };
    this.liveFns.push(updateSolarReadout);

    const sliderRow = h(
      'div.gd-slider-row',
      {},
      doyVal,
      slider,
      !clock.live ? liveBtn : '',
    );

    const bar = h('div.gd-daybar', {}, dayBarFill);
    const stats = h(
      'div.gd-sea-stats',
      {},
      h('div.gd-sea-top', {}, cityLabelEl, polarBadge, h('span.dim.num', { style: 'margin-left:auto' }, `${s.seasonNoonAlt}: `, noonEl)),
      bar,
      h('div.gd-sea-foot', {}, dayTxtEl, nightTxtEl),
      h(
        'div.gd-tz-meta',
        { style: 'margin-top:4px' },
        h('span.dim', {}, `${s.seasonSubsolarLat}: `),
        subsolarEl,
        h('span.dim', {}, '·'),
        h('span.dim.num', {}, `${s.seasonAxialTilt}: ${fmtFixed(OBLIQUITY_DEG, 2)}°`),
      ),
    );

    wrap.append(seasonBtns, sliderRow, cityRow, stats);
    return wrap;
  }

  // ------------------------------------------------------------------ 3. Measure & Elevation Profile
  private buildMeasure(): HTMLElement {
    const s = trg();
    const m = this.hooks.measure;
    const lang = getLang();
    const sum = m.summary;
    const wrap = h('div.gd-pane.gd-msr');

    // Top metric strip
    const distKmStr = sum.totalKm >= 100 ? nf0.format(sum.totalKm) : nf1.format(sum.totalKm);
    const distMiStr = sum.totalKm * KM_TO_MI >= 100 ? nf0.format(sum.totalKm * KM_TO_MI) : nf1.format(sum.totalKm * KM_TO_MI);

    const metrics = h('div.gd-msr-metrics');
    metrics.append(
      h(
        'div.gd-kv',
        {},
        h('span.gd-lbl', {}, s.measureTotalDist),
        h('span.gd-val.num', {}, sum.totalKm > 0 ? `${distKmStr} km · ${distMiStr} mi` : '—'),
      ),
    );
    if (m.closed && sum.areaKm2 > 0) {
      const aKm2 = nf0.format(sum.areaKm2);
      const aMi2 = nf0.format(sum.areaKm2 * KM2_TO_MI2);
      metrics.append(
        h('div.gd-kv', {}, h('span.gd-lbl', {}, s.measureArea), h('span.gd-val.num', { style: 'color:var(--aurora)' }, `${aKm2} km² (${aMi2} mi²)`)),
      );
    } else if (sum.samples.length > 0) {
      const fmtE = (v: number) => `${v >= 0 ? '+' : '−'}${nf0.format(Math.abs(Math.round(v)))} m`;
      metrics.append(
        h('div.gd-kv', {}, h('span.gd-lbl', {}, `${s.measureMinElev} / ${s.measureMaxElev}`), h('span.gd-val.num', {}, `${fmtE(sum.minElevM)} / ${fmtE(sum.maxElevM)}`)),
        h('div.gd-kv', {}, h('span.gd-lbl', {}, s.measureGain), h('span.gd-val.num', {}, `+${nf0.format(Math.round(sum.gainM))} m`)),
      );
    }

    // Live Elevation Profile Canvas
    const chartWrap = h('div.gd-chart-wrap');
    if (sum.samples.length >= 2) {
      const canvas = h('canvas.gd-chart') as HTMLCanvasElement;
      const readout = h('div.gd-chart-readout.num');

      const onPointer = (e: PointerEvent) => {
        const rect = canvas.getBoundingClientRect();
        const padL = 42;
        const padR = 10;
        const t = Math.max(0, Math.min(1, (e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR)));
        const idx = Math.round(t * (sum.samples.length - 1));
        this.hoverIdx = idx;
        const sample = sum.samples[idx];
        m.setHoverSample(sample);
        this.drawProfileChart(canvas, sum.samples, sum.vertexDistsKm, idx);
        const eStr = `${sample.elevM >= 0 ? '+' : '−'}${nf0.format(Math.abs(Math.round(sample.elevM)))}`;
        const dStr = sample.distKm >= 100 ? nf0.format(sample.distKm) : nf1.format(sample.distKm);
        readout.textContent = s.measureHoverFmt(dStr, eStr);
        readout.style.opacity = '1';
      };
      canvas.addEventListener('pointermove', onPointer);
      canvas.addEventListener('pointerleave', () => {
        this.hoverIdx = -1;
        m.setHoverSample(null);
        this.drawProfileChart(canvas, sum.samples, sum.vertexDistsKm, -1);
        readout.style.opacity = '0';
      });

      chartWrap.append(canvas, readout, h('p.gd-chart-note', {}, s.measureEtopoNote));
      requestAnimationFrame(() => this.drawProfileChart(canvas, sum.samples, sum.vertexDistsKm, this.hoverIdx));
    } else {
      chartWrap.append(h('div.gd-chart-empty', {}, s.measureChartEmpty));
    }

    // Actions & classroom terrain cross-section presets
    const loadPreset = (preset: ProfilePreset) => {
      m.setPoints(preset.points, !!preset.closed);
      const mid = midpoint(preset.points);
      this.hooks.flyToLatLon(mid.lat, mid.lon, 1.52);
      this.hooks.onTickSound();
    };

    const actions = h(
      'div.gd-msr-bar',
      {},
      h(
        'div.gd-chips',
        {},
        h('span.dim', { style: 'font-size:11px;align-self:center' }, s.measurePresetsLabel),
        ...PROFILE_PRESETS.map((p) =>
          h(
            'button.gd-chip',
            { onclick: () => loadPreset(p) },
            lang === 'az' ? p.nameAz : p.nameEn,
          ),
        ),
      ),
      h(
        'div.gd-msr-btns',
        {},
        m.points.length >= 3
          ? h(
              'button.gd-chip',
              {
                'aria-pressed': String(m.closed),
                onclick: () => {
                  m.toggleClosed();
                  this.hooks.onTickSound();
                },
              },
              m.closed ? s.measureOpenPath : s.measureCloseArea,
            )
          : '',
        m.points.length > 0
          ? h(
              'button.gd-chip',
              {
                onclick: () => {
                  m.undo();
                  this.hooks.onTickSound();
                },
              },
              s.measureUndo,
            )
          : '',
        m.points.length > 0
          ? h(
              'button.gd-chip',
              {
                onclick: () => {
                  m.clear();
                  this.hooks.onTickSound();
                },
              },
              s.measureClear,
            )
          : '',
      ),
    );

    wrap.append(metrics, chartWrap, actions);
    return wrap;
  }

  /** High-DPI hypsometric terrain + bathymetry profile chart on Canvas 2D. */
  private drawProfileChart(
    canvas: HTMLCanvasElement,
    samples: ProfileSample[],
    vertexDistsKm: number[],
    hoverIdx: number,
  ) {
    if (!samples.length) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 520;
    const hgt = canvas.clientHeight || 110;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hgt * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);

    const padL = 42;
    const padR = 10;
    const padT = 10;
    const padB = 18;
    const pw = Math.max(10, w - padL - padR);
    const ph = Math.max(10, hgt - padT - padB);

    const totalKm = Math.max(samples[samples.length - 1].distKm, 1e-3);
    let minE = Math.min(...samples.map((p) => p.elevM));
    let maxE = Math.max(...samples.map((p) => p.elevM));
    // Ensure 0 m sea level is visible whenever the path crosses or approaches sea level
    if (minE < 200 && minE > 0) minE = 0;
    if (maxE > -200 && maxE < 0) maxE = 0;
    const span = Math.max(200, maxE - minE);
    const lo = minE - span * 0.1;
    const hi = maxE + span * 0.12;

    const X = (km: number) => padL + (km / totalKm) * pw;
    const Y = (elev: number) => padT + ph - ((elev - lo) / (hi - lo)) * ph;

    // Horizontal grid lines & elevation ticks
    ctx.font = '9.5px "IBM Plex Mono", ui-monospace, monospace';
    ctx.textAlign = 'right';
    const ticks = [lo, (lo + hi) / 2, hi];
    if (lo < 0 && hi > 0) ticks.push(0);
    for (const tv of ticks) {
      const yy = Y(tv);
      if (yy < padT - 2 || yy > padT + ph + 2) continue;
      const isZero = Math.abs(tv) < 1;
      ctx.strokeStyle = isZero ? 'rgba(126, 200, 255, 0.45)' : 'rgba(170, 196, 232, 0.10)';
      ctx.lineWidth = isZero ? 1 : 0.75;
      ctx.setLineDash(isZero ? [4, 3] : []);
      ctx.beginPath();
      ctx.moveTo(padL, yy);
      ctx.lineTo(w - padR, yy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = isZero ? '#7ec8ff' : 'rgba(163, 176, 194, 0.72)';
      const lbl = isZero ? '0 m' : `${Math.round(tv)}m`;
      ctx.fillText(lbl, padL - 5, yy + 3);
    }

    const zeroY = Math.max(padT, Math.min(padT + ph, Y(0)));

    // 1. Bathymetry fill (below 0 m)
    if (minE < 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, zeroY, pw, padT + ph - zeroY);
      ctx.clip();
      const waterGrad = ctx.createLinearGradient(0, zeroY, 0, padT + ph);
      waterGrad.addColorStop(0, 'rgba(62, 152, 235, 0.44)');
      waterGrad.addColorStop(1, 'rgba(14, 42, 86, 0.65)');
      ctx.fillStyle = waterGrad;
      ctx.beginPath();
      ctx.moveTo(X(samples[0].distKm), zeroY);
      for (const p of samples) ctx.lineTo(X(p.distKm), Y(p.elevM));
      ctx.lineTo(X(samples[samples.length - 1].distKm), zeroY);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 2. Hypsometric land fill (above 0 m)
    if (maxE > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT, pw, zeroY - padT);
      ctx.clip();
      const landGrad = ctx.createLinearGradient(0, padT, 0, zeroY);
      landGrad.addColorStop(0, 'rgba(238, 245, 255, 0.75)'); // snow peaks
      landGrad.addColorStop(0.28, 'rgba(208, 138, 86, 0.62)'); // alpine rock
      landGrad.addColorStop(0.62, 'rgba(218, 180, 98, 0.48)'); // foothills
      landGrad.addColorStop(1, 'rgba(84, 198, 138, 0.42)'); // lowlands
      ctx.fillStyle = landGrad;
      ctx.beginPath();
      ctx.moveTo(X(samples[0].distKm), zeroY);
      for (const p of samples) ctx.lineTo(X(p.distKm), Y(p.elevM));
      ctx.lineTo(X(samples[samples.length - 1].distKm), zeroY);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 3. Crisp profile silhouette curve
    ctx.strokeStyle = '#9be8bf';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    samples.forEach((p, i) => {
      const x = X(p.distKm);
      const y = Y(p.elevM);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // 4. Waypoint vertical guides (1, 2, 3...)
    ctx.textAlign = 'center';
    for (let i = 0; i < vertexDistsKm.length; i++) {
      const vx = X(vertexDistsKm[i]);
      if (i > 0 && i < vertexDistsKm.length - 1) {
        ctx.strokeStyle = 'rgba(245, 193, 93, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(vx, padT);
        ctx.lineTo(vx, padT + ph);
        ctx.stroke();
      }
    }

    // 5. Distance X-axis labels
    ctx.fillStyle = 'rgba(140, 158, 182, 0.8)';
    ctx.textAlign = 'left';
    ctx.fillText('0 km', padL, hgt - 4);
    ctx.textAlign = 'center';
    ctx.fillText(`${nf0.format(totalKm / 2)} km`, padL + pw / 2, hgt - 4);
    ctx.textAlign = 'right';
    ctx.fillText(`${totalKm >= 100 ? nf0.format(totalKm) : nf1.format(totalKm)} km`, w - padR, hgt - 4);

    // 6. Interactive hover crosshair
    if (hoverIdx >= 0 && hoverIdx < samples.length) {
      const p = samples[hoverIdx];
      const hx = X(p.distKm);
      const hy = Y(p.elevM);
      ctx.strokeStyle = 'rgba(245, 193, 93, 0.78)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, padT + ph);
      ctx.stroke();

      ctx.fillStyle = '#fff0b8';
      ctx.beginPath();
      ctx.arc(hx, hy, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#070b14';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
}

function midpoint(pts: GeoPoint[]): GeoPoint {
  let lat = 0;
  let lon = 0;
  for (const p of pts) {
    lat += p.lat;
    lon += p.lon;
  }
  return { lat: lat / pts.length, lon: lon / pts.length };
}
