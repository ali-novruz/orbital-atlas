/**
 * Climatology, Atmosphere & Biogeography UI:
 *  - ClimateDock: clean non-fatiguing glass legend & controls dock (opacity slider, interactive Köppen-Geiger
 *    and Biome legends with class highlighting + soil/flora/fauna cards, Global Winds seasonal month slider &
 *    Hadley/Ferrel/Polar 3D cell explorer).
 *  - climateDossier: right-panel dossier for any clicked point on Earth showing live Open-Meteo current weather,
 *    interactive high-DPI 12-month Walter-Lieth climatogram canvas chart, Köppen class, and Biome profile.
 */
import type { ClimateAtlas, ClimateNormalsData, ClimateProbeState } from '../layers/climate/atlas';
import {
  ATMO_CELLS,
  BIOME_BY_ID,
  BIOMES,
  CLIMATE_PRESETS,
  KOPPEN_BY_ID,
  KOPPEN_CLASSES,
  KOPPEN_GROUPS,
  wmoWeather,
  type KoppenGroup,
} from '../layers/climate/catalog';
import { h, ICONS, moveFocus, svgIcon } from './dom';
import { fmtFixed, latLon, nf0, nf1 } from './format';
import { getLang, onLangChange } from './i18n';
import { compass16, trc } from './i18n-climate';
import { normalsMissingTitle, upstreamReason } from './upstream-msg';

export type ClimateDockTab = 'koppen' | 'biomes' | 'winds';

export interface ClimateDockHooks {
  atlas: ClimateAtlas;
  onCloseTab(tab: ClimateDockTab): void;
  onRailSync(): void;
  onTickSound(): void;
}

export class ClimateDock {
  el: HTMLElement;
  activeTab: ClimateDockTab | null = null;
  collapsed = false;

  private headerEl: HTMLElement;
  private bodyEl: HTMLElement;
  private monthSlider: HTMLInputElement | null = null;
  private monthValEl: HTMLElement | null = null;
  private monsoonNoteEl: HTMLElement | null = null;

  constructor(private hooks: ClimateDockHooks) {
    this.headerEl = h('div.gd-head');
    this.bodyEl = h('div.gd-body');
    this.el = h('section.climatedock.glass', { hidden: true, role: 'region' }, this.headerEl, this.bodyEl);
    onLangChange(() => this.render());
  }

  focusTab(tab: ClimateDockTab, focusEl = false) {
    const wasHidden = this.el.hidden || this.collapsed;
    this.activeTab = tab;
    this.collapsed = false;
    this.render();
    if (focusEl && wasHidden) {
      const btn = this.headerEl.querySelector<HTMLElement>('button.gd-tab[aria-selected="true"]');
      moveFocus(btn ?? this.el);
    }
  }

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

  /** Lightweight per-frame sync when seasonal wind cycle is playing (no DOM rebuild). */
  syncPlayingMonth() {
    if (this.el.hidden || this.collapsed || this.activeTab !== 'winds' || !this.hooks.atlas.winds.playing) return;
    const w = this.hooks.atlas.winds;
    const mIdx = Math.floor(w.month - 1) % 12;
    const s = trc();
    if (this.monthSlider) this.monthSlider.value = String(w.month.toFixed(2));
    if (this.monthValEl && this.monthValEl.textContent !== s.monthsFull[mIdx]) {
      this.monthValEl.textContent = s.monthsFull[mIdx];
      this.monthSlider?.setAttribute('aria-valuetext', s.monthsFull[mIdx]);
    }
    if (this.monsoonNoteEl) {
      const note = seasonMonsoonNote(w.seasonValue);
      if (this.monsoonNoteEl.textContent !== note) this.monsoonNoteEl.textContent = note;
    }
  }

  private openTabs(): ClimateDockTab[] {
    const a = this.hooks.atlas;
    const out: ClimateDockTab[] = [];
    if (a.koppen.visible) out.push('koppen');
    if (a.biomes.visible) out.push('biomes');
    if (a.winds.visible) out.push('winds');
    return out;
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

    const s = trc();
    this.el.setAttribute('aria-label', s.dockAria);
    this.monthSlider = null;
    this.monthValEl = null;
    this.monsoonNoteEl = null;

    const meta: Record<ClimateDockTab, { label: string; color: string }> = {
      koppen: { label: s.tabKoppen, color: '#4fa8ff' },
      biomes: { label: s.tabBiomes, color: '#58c97a' },
      winds: { label: s.tabWinds, color: '#ffb95e' },
    };

    const tabs = h('div.gd-tabs', { role: 'tablist' });
    for (const tab of open) {
      const m = meta[tab];
      tabs.append(
        h(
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
        ),
      );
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
        title: s.closeBtn,
        'aria-label': s.closeBtn,
        onclick: () => {
          if (this.activeTab) this.hooks.onCloseTab(this.activeTab);
        },
      },
      svgIcon(ICONS.close, 13),
    );

    this.headerEl.replaceChildren(tabs, h('div.gd-ctls', {}, collapseBtn, closeBtn));
    if (this.collapsed) {
      this.bodyEl.replaceChildren();
      return;
    }

    if (this.activeTab === 'koppen') this.bodyEl.replaceChildren(this.buildKoppen());
    else if (this.activeTab === 'biomes') this.bodyEl.replaceChildren(this.buildBiomes());
    else this.bodyEl.replaceChildren(this.buildWinds());
  }

  private opacityControl(val: number, onChange: (v: number) => void) {
    const s = trc();
    const readout = h('span.cd-opval.num', {}, `${Math.round(val * 100)}%`);
    const inp = h('input.cd-slider', {
      type: 'range',
      min: '0.15',
      max: '0.92',
      step: '0.01',
      value: String(val),
      'aria-label': s.opacityLabel,
      'aria-valuetext': `${Math.round(val * 100)}%`,
    }) as HTMLInputElement;
    inp.oninput = () => {
      const v = Number(inp.value);
      readout.textContent = `${Math.round(v * 100)}%`;
      inp.setAttribute('aria-valuetext', readout.textContent);
      onChange(v);
    };
    return h('div.cd-opacity', {}, h('span.cd-oplbl', {}, s.opacityLabel), inp, readout);
  }

  // ------------------------------------------------------------------ Köppen Tab ----
  private buildKoppen(): HTMLElement {
    const a = this.hooks.atlas;
    const s = trc();
    const lang = getLang();
    const wrap = h('div.cd-pane');

    // Top row: Group filters + Opacity slider
    const grpRow = h('div.cd-groups');
    grpRow.append(
      h(
        'button.cd-pill',
        {
          'aria-pressed': String(a.koppenGroupFilter === null && a.koppenClassFilter === null),
          style: '--cc:#9cc8ff',
          onclick: () => {
            a.setKoppenFilter(null, null);
            this.hooks.onTickSound();
            this.render();
          },
        },
        s.allClasses,
      ),
    );
    for (const g of ['A', 'B', 'C', 'D', 'E'] as KoppenGroup[]) {
      const info = KOPPEN_GROUPS[g];
      grpRow.append(
        h(
          'button.cd-pill',
          {
            'aria-pressed': String(a.koppenGroupFilter === g),
            style: `--cc:${info.color}`,
            onclick: () => {
              const next = a.koppenGroupFilter === g && a.koppenClassFilter === null ? null : g;
              a.setKoppenFilter(next, null);
              this.hooks.onTickSound();
              this.render();
            },
          },
          h('i'),
          info.name[lang],
        ),
      );
    }

    wrap.append(
      h('div.cd-topbar', {}, grpRow, this.opacityControl(a.koppen.opacity, (v) => a.koppen.setOpacity(v))),
    );

    // Compact class swatch grid (all 30 classes, or filtered group)
    const list = a.koppenGroupFilter ? KOPPEN_CLASSES.filter((c) => c.group === a.koppenGroupFilter) : KOPPEN_CLASSES;
    const swGrid = h('div.cd-swatches');
    for (const c of list) {
      const active = a.koppenClassFilter === c.id;
      swGrid.append(
        h(
          'button.cd-sw',
          {
            'aria-pressed': String(active),
            style: `--cc:${c.color}`,
            title: `${c.code} · ${c.name[lang]}`,
            onclick: () => {
              a.setKoppenFilter(a.koppenGroupFilter, active ? null : c.id);
              this.hooks.onTickSound();
              this.render();
            },
          },
          h('i'),
          h('span.num', {}, c.code),
        ),
      );
    }
    wrap.append(swGrid);

    // Concise info bar for selected class or group
    const selCls = a.koppenClassFilter ? KOPPEN_BY_ID.get(a.koppenClassFilter) : null;
    if (selCls) {
      wrap.append(
        h(
          'div.cd-detail',
          { style: `--cc:${selCls.color}` },
          h('div.cd-det-head', {}, h('i'), h('b.num', {}, selCls.code), h('span', {}, selCls.name[lang]), h('span.cd-crit.num', {}, selCls.criteria)),
          h('p.cd-det-tx', {}, selCls.short[lang]),
        ),
      );
    } else if (a.koppenGroupFilter) {
      const g = KOPPEN_GROUPS[a.koppenGroupFilter];
      wrap.append(
        h(
          'div.cd-detail',
          { style: `--cc:${g.color}` },
          h('div.cd-det-head', {}, h('i'), h('b', {}, g.name[lang])),
          h('p.cd-det-tx', {}, g.summary[lang]),
        ),
      );
    }

    wrap.append(
      h('div.cd-foot', {}, h('span', {}, s.clickMapForClimate), h('span.muted', {}, s.sourceKoppen)),
    );
    return wrap;
  }

  // ------------------------------------------------------------------ Biomes Tab ----
  private buildBiomes(): HTMLElement {
    const a = this.hooks.atlas;
    const s = trc();
    const lang = getLang();
    const wrap = h('div.cd-pane');

    wrap.append(
      h(
        'div.cd-topbar',
        {},
        h(
          'button.cd-pill',
          {
            'aria-pressed': String(a.biomeFilter === null),
            style: '--cc:#58c97a',
            onclick: () => {
              a.setBiomeFilter(null);
              this.hooks.onTickSound();
              this.render();
            },
          },
          s.allClasses,
        ),
        this.opacityControl(a.biomes.opacity, (v) => a.biomes.setOpacity(v)),
      ),
    );

    const grid = h('div.cd-biomes');
    for (const b of BIOMES) {
      const active = a.biomeFilter === b.id;
      grid.append(
        h(
          'button.cd-bchip',
          {
            'aria-pressed': String(active),
            style: `--cc:${b.color}`,
            onclick: () => {
              a.setBiomeFilter(active ? null : b.id);
              this.hooks.onTickSound();
              this.render();
            },
          },
          h('i'),
          b.name[lang],
        ),
      );
    }
    wrap.append(grid);

    const sel = a.biomeFilter ? BIOME_BY_ID.get(a.biomeFilter) : null;
    if (sel) {
      wrap.append(
        h(
          'div.cd-detail.cd-bio-det',
          { style: `--cc:${sel.color}` },
          h('div.cd-det-head', {}, h('i'), h('b', {}, sel.name[lang]), h('span.cd-crit', {}, sel.climateLink[lang])),
          h('p.cd-det-tx', {}, sel.summary[lang]),
          h(
            'div.cd-bio-grid',
            {},
            h('div.cd-bio-col', {}, h('span.cd-blbl', {}, s.soilLabel), h('p', {}, sel.soil[lang])),
            h('div.cd-bio-col', {}, h('span.cd-blbl', {}, s.floraLabel), h('p', {}, sel.flora[lang])),
            h('div.cd-bio-col', {}, h('span.cd-blbl', {}, s.faunaLabel), h('p', {}, sel.fauna[lang])),
          ),
        ),
      );
    }

    wrap.append(
      h('div.cd-foot', {}, h('span', {}, s.clickMapForClimate), h('span.muted', {}, s.sourceBiomes)),
    );
    return wrap;
  }

  // ------------------------------------------------------------------ Winds & Cells Tab ----
  private buildWinds(): HTMLElement {
    const w = this.hooks.atlas.winds;
    const s = trc();
    const lang = getLang();
    const wrap = h('div.cd-pane');

    // Sub-layer toggles + Opacity
    const subs = h('div.cd-groups');
    const subChip = (label: string, color: string, on: boolean, toggle: () => void) =>
      h(
        'button.cd-pill',
        {
          'aria-pressed': String(on),
          style: `--cc:${color}`,
          onclick: () => {
            toggle();
            w.syncVisibility();
            this.hooks.onTickSound();
            this.render();
          },
        },
        h('i'),
        label,
      );

    subs.append(
      subChip(s.windSubSurface, '#ffb95e', w.showSurface, () => (w.showSurface = !w.showSurface)),
      subChip(s.windSubJets, '#c58cff', w.showJets, () => (w.showJets = !w.showJets)),
      subChip(s.windSubMonsoon, '#32f0c8', w.showMonsoon, () => (w.showMonsoon = !w.showMonsoon)),
      subChip(s.windSubPressure, '#ff6b5a', w.showPressure, () => (w.showPressure = !w.showPressure)),
      subChip(s.windSubCells, '#5ec8ff', w.showCells, () => (w.showCells = !w.showCells)),
    );
    wrap.append(h('div.cd-topbar', {}, subs, this.opacityControl(w.opacity, (v) => w.setOpacity(v))));

    // Seasonal Month Slider + Play + 4 Seasons (drives Monsoon reversal + ITCZ migration!)
    const mIdx = Math.floor(w.month - 1) % 12;
    const playBtn = h(
      'button.cd-play',
      {
        'aria-pressed': String(w.playing),
        title: w.playing ? s.seasonPause : s.seasonPlay,
        onclick: () => {
          w.playing = !w.playing;
          this.hooks.onTickSound();
          this.render();
        },
      },
      svgIcon(w.playing ? ICONS.pause : ICONS.play, 12),
    );
    const slider = h('input.cd-slider.cd-mslider', {
      type: 'range',
      min: '1',
      max: '12',
      step: '0.05',
      value: String(w.month.toFixed(2)),
      'aria-label': s.monthLabel,
      'aria-valuetext': s.monthsFull[mIdx],
    }) as HTMLInputElement;
    const mVal = h('span.cd-mval', {}, s.monthsFull[mIdx]);
    const noteEl = h('p.cd-monsoon-note', {}, seasonMonsoonNote(w.seasonValue));
    this.monthSlider = slider;
    this.monthValEl = mVal;
    this.monsoonNoteEl = noteEl;

    slider.oninput = () => {
      w.playing = false;
      w.setMonth(Number(slider.value));
      const idx = Math.floor(w.month - 1) % 12;
      mVal.textContent = s.monthsFull[idx];
      slider.setAttribute('aria-valuetext', s.monthsFull[idx]);
      noteEl.textContent = seasonMonsoonNote(w.seasonValue);
    };

    const quickSeasons = h(
      'div.cd-qseasons',
      {},
      ...[
        [1, s.seasonWinter],
        [4, s.seasonSpring],
        [7, s.seasonSummer],
        [10, s.seasonAutumn],
      ].map(([m, lbl]) =>
        h(
          'button.cd-qbtn',
          {
            'aria-pressed': String(Math.abs(w.month - (m as number)) < 0.7),
            onclick: () => {
              w.playing = false;
              w.setMonth(m as number);
              this.hooks.onTickSound();
              this.render();
            },
          },
          lbl as string,
        ),
      ),
    );

    wrap.append(
      h('div.cd-season-row', {}, playBtn, mVal, slider, quickSeasons),
      noteEl,
    );

    // Compact legend strip
    const leg = h(
      'div.cd-wleg',
      {},
      ...[
        ['#ffb95e', s.windLegendTrades],
        ['#4fd4ff', s.windLegendWesterlies],
        ['#9db8ff', s.windLegendPolar],
        ['#c58cff', s.windLegendJet],
        ['#32f0c8', s.windLegendMonsoonWet],
        ['#f2a855', s.windLegendMonsoonDry],
        ['#ff6b5a', s.windLegendItcz],
      ].map(([col, txt]) => h('span.cd-wleg-it', { style: `--cc:${col}` }, h('i'), txt)),
    );
    wrap.append(leg);

    // Interactive 3-Cell Atmospheric Circulation cards (Hadley / Ferrel / Polar)
    const cellsRow = h('div.cd-cells');
    ATMO_CELLS.forEach((cell, idx) => {
      const sel = w.highlightCell === idx;
      cellsRow.append(
        h(
          'button.cd-cell',
          {
            'aria-pressed': String(sel),
            style: `--cc:${cell.color}`,
            onclick: () => {
              w.setHighlightCell(sel ? -1 : (idx as 0 | 1 | 2));
              if (!w.showCells) {
                w.showCells = true;
                w.syncVisibility();
              }
              this.hooks.onTickSound();
              this.render();
            },
          },
          h('div.cd-cell-h', {}, h('i'), h('b', {}, cell.name[lang]), h('span.num', {}, cell.latBand)),
          h('div.cd-cell-w', {}, cell.surfaceWind[lang]),
          h('p.cd-cell-m', {}, cell.mechanism[lang]),
        ),
      );
    });
    wrap.append(cellsRow);
    return wrap;
  }
}

function seasonMonsoonNote(seasonVal: number): string {
  const s = trc();
  if (seasonVal > 0.25) return s.monsoonSummerNote;
  if (seasonVal < -0.25) return s.monsoonWinterNote;
  return s.monsoonTransitionNote;
}

// ================================================================== Live Point Climate Dossier ====

export interface ClimateDossierHooks {
  probePoint(lat: number, lon: number, label?: { name: string; sub?: string }): void;
  flyTo(lat: number, lon: number, dist?: number): void;
  showKoppen(classId?: number): void;
  showBiomes(biomeId?: number): void;
}

export function climateDossier(atlas: ClimateAtlas, hooks: ClimateDossierHooks): HTMLElement {
  const s = trc();
  const lang = getLang();
  const p = atlas.probe;
  const wrap = h('div.climate-dossier');

  // Quick climate region jumper chips (always handy for comparing zones)
  const presets = h(
    'div.clim-presets',
    {},
    ...CLIMATE_PRESETS.map((pr) => {
      const active = p && Math.abs(p.lat - pr.lat) < 0.3 && Math.abs(p.lon - pr.lon) < 0.3;
      return h(
        'button.clim-preset',
        {
          'aria-pressed': String(!!active),
          title: pr.tag[lang],
          onclick: () => {
            hooks.probePoint(pr.lat, pr.lon, { name: pr.name[lang], sub: pr.tag[lang] });
            hooks.flyTo(pr.lat, pr.lon, 2.2);
          },
        },
        pr.name[lang],
      );
    }),
  );

  if (!p) {
    wrap.append(
      h('p.title', {}, s.probeTitle),
      h('p.kicker', {}, s.probeKicker),
      h('p.physio-desc', {}, s.probeHint),
      h('h3.atlas-group', {}, s.quickRegions),
      presets,
    );
    return wrap;
  }

  const title = p.placeName || latLon(p.lat, p.lon);
  const elevStr = p.elevationM != null ? `${nf0.format(Math.round(p.elevationM))} m` : null;
  const kickerParts = [p.placeSub, latLon(p.lat, p.lon), elevStr].filter(Boolean).join(' · ');

  wrap.append(
    h('p.title', {}, title),
    h('p.kicker', {}, h('span', { style: 'color:#7ef5ff' }, '● '), kickerParts),
    presets,
  );

  // 1. Live Current Weather Section (Open-Meteo real-time)
  const wxSec = h('section.clim-sec');
  const cacheTag = p.api
    ? h('span.clim-badge', {}, p.api.cache.current === 'HIT' ? s.cacheHit : s.cacheLive)
    : null;
  wxSec.append(h('div.clim-sechead', {}, h('h3', {}, s.liveWeatherTitle), cacheTag));

  if (p.loading && !p.api) {
    wxSec.append(h('p.muted.clim-loading', {}, s.liveLoading));
  } else if (p.error && !p.api) {
    wxSec.append(h('div.error-box', { title: p.error }, `${s.liveError}. ${upstreamReason(p.errorCodes?.current, 'weather', p.errorRetryAt?.current)}`));
  } else if (p.api && !p.api.current) {
    wxSec.append(h('div.error-box', { title: p.api.errors?.current ?? '' }, `${s.liveError}. ${upstreamReason(p.api.codes?.current, 'weather', p.api.retryAt?.current)}`));
  } else if (p.api?.current) {
    const c = p.api.current;
    const wmo = wmoWeather(c.weatherCode, lang);
    const tempTxt = c.temperatureC != null ? `${fmtFixed(c.temperatureC, 1)}°C` : '—';
    const feelsTxt = c.apparentTempC != null ? s.feelsLike(`${fmtFixed(c.apparentTempC, 1)}°C`) : '';
    const windKmh = c.windSpeedKmh != null ? `${nf1.format(c.windSpeedKmh)} km/h` : '—';
    const windMs = c.windSpeedKmh != null ? `${fmtFixed(c.windSpeedKmh / 3.6, 1)} m/s` : '';
    const dirCompass = compass16(c.windDirDeg, lang);
    const dirDeg = c.windDirDeg != null ? `${Math.round(c.windDirDeg)}°` : '';
    // Meteorological wind direction = FROM which wind blows; arrow points where wind blows TO (deg + 180)
    const arrowRot = c.windDirDeg != null ? (c.windDirDeg + 180) % 360 : 0;
    const arrowEl = h(
      'span.clim-warrow',
      { style: `transform:rotate(${arrowRot}deg)`, title: `${dirCompass} ${dirDeg}` },
      '↑',
    );

    if (p.api.stale) {
      wxSec.append(h('p.muted', { style: 'color:var(--sodium);margin:0 0 6px' }, s.staleNote));
    }

    wxSec.append(
      h(
        'div.clim-hero',
        {},
        h('div.clim-temp.num', {}, tempTxt),
        h(
          'div.clim-cond',
          {},
          h('div.clim-wmo', {}, h('span.clim-wico', {}, wmo.icon), wmo.label),
          feelsTxt ? h('div.muted', {}, feelsTxt) : null,
          c.time ? h('div.muted.num', { style: 'font-size:11px' }, `${c.time.replace('T', ' ')} ${c.timezoneAbbrev ?? ''}`) : null,
        ),
      ),
      h(
        'div.clim-grid',
        {},
        h(
          'div.clim-stat',
          {},
          h('span.cs-k', {}, s.windLabel),
          h('span.cs-v.num', {}, arrowEl, ` ${windKmh}`),
          h('span.cs-sub.num', {}, [windMs, `${dirCompass} ${dirDeg}`].filter(Boolean).join(' · ')),
        ),
        h(
          'div.clim-stat',
          {},
          h('span.cs-k', {}, s.humidityLabel),
          h('span.cs-v.num', {}, c.humidityPct != null ? `${Math.round(c.humidityPct)}%` : '—'),
          h('span.cs-sub', {}, c.cloudCoverPct != null ? `${s.cloudsLabel} ${Math.round(c.cloudCoverPct)}%` : ''),
        ),
        h(
          'div.clim-stat',
          {},
          h('span.cs-k', {}, s.pressureLabel),
          h('span.cs-v.num', {}, c.pressureMslHpa != null ? `${nf0.format(Math.round(c.pressureMslHpa))} hPa` : '—'),
          h('span.cs-sub.num', {}, c.surfacePressureHpa != null ? `${nf0.format(Math.round(c.surfacePressureHpa))} hPa sfc` : ''),
        ),
        h(
          'div.clim-stat',
          {},
          h('span.cs-k', {}, s.precipNowLabel),
          h('span.cs-v.num', {}, c.precipitationMm != null ? `${fmtFixed(c.precipitationMm, 1)} mm` : '—'),
          h('span.cs-sub.num', {}, c.windGustsKmh != null ? `${s.gustsLabel} ${nf0.format(Math.round(c.windGustsKmh))} km/h` : ''),
        ),
      ),
    );
  }
  wrap.append(wxSec);

  // 2. 12-Month Climatogram (Walter-Lieth Canvas Chart from ERA5 2015–2024)
  if (p.api?.normals) {
    wrap.append(buildClimatogramSection(p.api.normals));
  } else if (p.api?.errors?.normals) {
    wrap.append(
      h('div.error-box', { title: p.api.errors.normals }, `${s.climatogramTitle} — ${normalsMissingTitle()}. ${upstreamReason(p.api.codes?.normals, 'normals', p.api.retryAt?.normals)}`),
    );
  } else if (p.error && !p.api) {
    wrap.append(h('div.error-box', { title: p.error }, `${s.climatogramTitle} — ${normalsMissingTitle()}. ${upstreamReason(p.errorCodes?.normals, 'normals', p.errorRetryAt?.normals)}`));
  }

  // 3. Köppen-Geiger & Natural Zone / Biome cards (exact Beck 2023 + RESOLVE 2017 lookup)
  wrap.append(buildClassificationSection(p, hooks));

  // Action button + source attribution
  wrap.append(
    h(
      'div.actions',
      {},
      h('button.btn', { onclick: () => hooks.flyTo(p.lat, p.lon, 1.85) }, s.flyToPoint),
    ),
    h('p.muted.physio-note', {}, `${s.sourceOpenMeteo} · ${s.sourceKoppen} · ${s.sourceBiomes}`),
  );

  return wrap;
}

function buildClassificationSection(p: ClimateProbeState, hooks: ClimateDossierHooks): HTMLElement {
  const s = trc();
  const lang = getLang();
  const box = h('section.clim-sec');

  if (!p.koppen && !p.biome) {
    box.append(
      h('div.clim-class-card', { style: '--cc:#4b89b8' },
        h('div.clim-cc-head', {}, h('i'), h('b', {}, s.oceanZone)),
        h('p.clim-cc-desc', {}, s.oceanNote),
      ),
    );
    return box;
  }

  if (p.koppen) {
    const k = p.koppen;
    box.append(
      h(
        'div.clim-class-card',
        { style: `--cc:${k.color}` },
        h('span.clim-cc-lbl', {}, s.koppenHere),
        h(
          'div.clim-cc-head',
          {},
          h('i'),
          h('span.clim-code.num', {}, k.code),
          h('b', {}, k.name[lang]),
          h('button.clim-mini-btn', { onclick: () => hooks.showKoppen(k.id) }, '3D'),
        ),
        h('p.clim-cc-crit.num', {}, k.criteria),
        h('p.clim-cc-desc', {}, k.short[lang]),
      ),
    );
  }

  if (p.biome) {
    const b = p.biome;
    const dl = h('dl.dl.clim-bio-dl');
    dl.append(
      h('dt', {}, s.soilLabel),
      h('dd', {}, b.soil[lang]),
      h('dt', {}, s.floraLabel),
      h('dd', {}, b.flora[lang]),
      h('dt', {}, s.faunaLabel),
      h('dd', {}, b.fauna[lang]),
    );
    box.append(
      h(
        'div.clim-class-card',
        { style: `--cc:${b.color}` },
        h('span.clim-cc-lbl', {}, s.biomeHere),
        h(
          'div.clim-cc-head',
          {},
          h('i'),
          h('b', {}, b.name[lang]),
          h('button.clim-mini-btn', { onclick: () => hooks.showBiomes(b.id) }, '3D'),
        ),
        h('p.clim-cc-desc', {}, b.summary[lang]),
        dl,
      ),
    );
  }

  return box;
}

// ------------------------------------------------------------------ Interactive 12-Month Climatogram ----
function buildClimatogramSection(normals: ClimateNormalsData): HTMLElement {
  const s = trc();
  const sec = h('section.clim-sec');
  const hoverEl = h('div.clim-hover.num', {}, s.climatogramSub(normals.period));
  const canvas = h('canvas.clim-chart', { width: '320', height: '176' }) as HTMLCanvasElement;
  let hoverIdx = -1;

  const paint = () => drawClimatogram(canvas, normals, hoverIdx);
  // Draw after layout attaches so clientWidth is exact
  requestAnimationFrame(paint);

  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    const padL = 34;
    const padR = 36;
    const plotW = Math.max(1, r.width - padL - padR);
    const rel = (e.clientX - r.left - padL) / plotW;
    const idx = Math.floor(rel * 12);
    const next = idx >= 0 && idx < 12 ? idx : -1;
    if (next !== hoverIdx) {
      hoverIdx = next;
      paint();
      if (hoverIdx >= 0) {
        const m = normals.months[hoverIdx];
        hoverEl.textContent = s.chartHoverFmt(
          s.monthsFull[hoverIdx],
          fmtFixed(m.tMean, 1),
          fmtFixed(m.tMin, 1),
          fmtFixed(m.tMax, 1),
          nf0.format(Math.round(m.precipMm)),
        );
      } else {
        hoverEl.textContent = s.climatogramSub(normals.period);
      }
    }
  });
  canvas.addEventListener('pointerleave', () => {
    if (hoverIdx !== -1) {
      hoverIdx = -1;
      paint();
      hoverEl.textContent = s.climatogramSub(normals.period);
    }
  });

  const leg = h(
    'div.clim-chart-leg',
    {},
    h('span', { style: '--cc:#ff7b54' }, h('i'), s.chartTempLegend),
    h('span', { style: '--cc:rgba(255,140,95,0.45)' }, h('i'), s.chartRangeLegend),
    h('span', { style: '--cc:#4ea8ff' }, h('i'), s.chartPrecipLegend),
  );

  const summary = h(
    'div.clim-summary.num',
    {},
    h('div', {}, h('span.muted', {}, s.annualMeanT), h('b', {}, `${fmtFixed(normals.annualTempC, 1)}°C`)),
    h('div', {}, h('span.muted', {}, s.annualPrecip), h('b', {}, `${nf0.format(normals.annualPrecipMm)} mm`)),
    h('div', {}, h('span.muted', {}, s.tempAmplitude), h('b', {}, `${fmtFixed(normals.tempRangeC, 1)}°C`)),
    h(
      'div',
      {},
      h('span.muted', {}, `${s.wettestMonth} / ${s.driestMonth}`),
      h('b', {}, `${s.monthsShort[normals.wettestMonth - 1]} / ${s.monthsShort[normals.driestMonth - 1]}`),
    ),
  );

  sec.append(
    h('div.clim-sechead', {}, h('h3', {}, s.climatogramTitle), leg),
    hoverEl,
    canvas,
    summary,
  );
  return sec;
}

/** High-DPI 12-month Walter-Lieth style climatogram: precipitation bars (mm) + mean & min/max temperature (°C). */
export function drawClimatogram(canvas: HTMLCanvasElement, data: ClimateNormalsData, hoverIdx = -1) {
  const s = trc();
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = canvas.clientWidth || 320;
  const hgt = canvas.clientHeight || 176;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(hgt * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, hgt);

  const padL = 34;
  const padR = 36;
  const padT = 22;
  const padB = 22;
  const pw = Math.max(40, w - padL - padR);
  const ph = Math.max(40, hgt - padT - padB);

  const ms = data.months;
  if (ms.length !== 12) return;

  // Temperature scale (rounded nicely to 5°C or 10°C bounds)
  const rawMinT = Math.min(...ms.map((m) => m.tMin), 0);
  const rawMaxT = Math.max(...ms.map((m) => m.tMax), 15);
  const tStep = rawMaxT - rawMinT > 45 ? 15 : rawMaxT - rawMinT > 25 ? 10 : 5;
  const tMin = Math.floor(rawMinT / tStep) * tStep;
  const tMax = Math.ceil((rawMaxT + 2) / tStep) * tStep;

  // Precipitation scale (keeps Walter-Lieth 1°C = 2 mm intuition when moderate, adapts gracefully for monsoons > 300 mm)
  const maxP = Math.max(...ms.map((m) => m.precipMm), 40);
  const pCeil = maxP <= 100 ? Math.ceil(maxP / 20) * 20 : maxP <= 300 ? Math.ceil(maxP / 50) * 50 : Math.ceil(maxP / 100) * 100;

  const xOf = (i: number) => padL + ((i + 0.5) / 12) * pw;
  const yT = (t: number) => padT + ph - ((t - tMin) / Math.max(1, tMax - tMin)) * ph;
  const yP = (p: number) => padT + ph - (Math.min(p, pCeil) / Math.max(1, pCeil)) * ph;

  ctx.font = '9.5px "IBM Plex Mono", ui-monospace, monospace';

  // Horizontal gridlines & dual axis labels
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const f = i / ticks;
    const yy = padT + ph * (1 - f);
    ctx.strokeStyle = 'rgba(170, 196, 232, 0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, yy);
    ctx.lineTo(padL + pw, yy);
    ctx.stroke();

    // Left: Temp °C
    const tv = tMin + (tMax - tMin) * f;
    ctx.fillStyle = 'rgba(255, 162, 128, 0.85)';
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(tv)}°`, padL - 5, yy + 3);

    // Right: Precip mm
    const pv = pCeil * f;
    ctx.fillStyle = 'rgba(116, 192, 255, 0.85)';
    ctx.textAlign = 'left';
    ctx.fillText(`${Math.round(pv)}`, padL + pw + 5, yy + 3);
  }

  // Axis unit headers
  ctx.fillStyle = 'rgba(255, 162, 128, 0.7)';
  ctx.textAlign = 'right';
  ctx.fillText(s.chartTempAxis, padL - 5, 10);
  ctx.fillStyle = 'rgba(116, 192, 255, 0.7)';
  ctx.textAlign = 'left';
  ctx.fillText(s.chartPrecipAxis, padL + pw + 5, 10);

  // 0°C freezing line if inside range
  if (tMin < 0 && tMax > 0) {
    const y0 = yT(0);
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = 'rgba(164, 212, 255, 0.35)';
    ctx.beginPath();
    ctx.moveTo(padL, y0);
    ctx.lineTo(padL + pw, y0);
    ctx.stroke();
    ctx.restore();
  }

  // Hover column highlight
  const colW = pw / 12;
  if (hoverIdx >= 0 && hoverIdx < 12) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(padL + hoverIdx * colW, padT, colW, ph);
  }

  // Precipitation bars (blue gradient)
  const barW = Math.max(6, colW * 0.62);
  const nowMonth = new Date().getUTCMonth();
  for (let i = 0; i < 12; i++) {
    const p = ms[i].precipMm;
    const x = xOf(i) - barW / 2;
    const y = yP(p);
    const bh = Math.max(1, padT + ph - y);
    const grad = ctx.createLinearGradient(0, y, 0, padT + ph);
    const hi = i === hoverIdx;
    grad.addColorStop(0, hi ? 'rgba(98, 206, 255, 0.92)' : 'rgba(78, 168, 255, 0.74)');
    grad.addColorStop(1, hi ? 'rgba(42, 118, 214, 0.55)' : 'rgba(42, 118, 214, 0.25)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, barW, bh);
    if (i === nowMonth) {
      ctx.strokeStyle = 'rgba(145, 224, 255, 0.65)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, barW - 1, bh - 1);
    }
  }

  // Min–Max temperature envelope ribbon
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const x = xOf(i);
    const y = yT(ms[i].tMax);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  for (let i = 11; i >= 0; i--) {
    ctx.lineTo(xOf(i), yT(ms[i].tMin));
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 128, 84, 0.16)';
  ctx.fill();

  // Mean temperature curve
  ctx.strokeStyle = '#ff7b54';
  ctx.lineWidth = 2.1;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const x = xOf(i);
    const y = yT(ms[i].tMean);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Monthly temperature points & X-axis labels
  ctx.textAlign = 'center';
  for (let i = 0; i < 12; i++) {
    const x = xOf(i);
    const y = yT(ms[i].tMean);
    const hi = i === hoverIdx;
    ctx.beginPath();
    ctx.arc(x, y, hi ? 3.8 : 2.3, 0, Math.PI * 2);
    ctx.fillStyle = hi ? '#ffd0b8' : '#ff8c61';
    ctx.fill();

    ctx.fillStyle = hi ? '#ffffff' : i === nowMonth ? '#f2b45a' : 'rgba(163, 176, 194, 0.8)';
    ctx.fillText(s.monthsShort[i].slice(0, 3), x, hgt - 7);
  }
}
