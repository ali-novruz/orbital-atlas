/**
 * Physical-geography UI: the "Atlas" briefing tab (search + category filters that also drive the globe layers),
 * dossiers for rivers / lakes / landforms / ocean currents, and the Earth's-interior cutaway panel.
 */
import { CAT_STYLE } from '../layers/physio/landforms';
import {
  foldKey,
  LAND_CATS,
  NUM_FACTS,
  polylineKm,
  TEXT_FACTS,
  type Facts,
  type L,
  type LandCat,
  type NumFact,
  type PhysioData,
  type PhysioItem,
} from '../layers/physio/data';
import { INTERIOR, rOf, volumeShare, type InteriorLayer, type LayerId } from '../globe/interior';
import { h } from './dom';
import { fmtFixed, latLon, nf0, nf1 } from './format';
import { getLang } from './i18n';
import { trp } from './i18n-physio';

export const RIVER_COLOR = '#5ec8ff';
export const LAKE_COLOR = '#7fd8ff';
export const WARM_COLOR = '#ff8a4c';
export const COLD_COLOR = '#56b8ff';

export interface PhysioUiHooks {
  data(): PhysioData | null;
  status(): 'idle' | 'loading' | 'ready' | 'error';
  select(item: PhysioItem): void;
  flyTo(lat: number, lon: number, dist: number): void;
  /** Filters (they are also the globe layers' sub-toggles). */
  catOn(c: LandCat): boolean;
  setCat(c: LandCat, on: boolean): void;
  riversOn(): boolean;
  lakesOn(): boolean;
  setHydro(rivers: boolean, lakes: boolean): void;
  warmOn(): boolean;
  coldOn(): boolean;
  setCurrents(warm: boolean, cold: boolean): void;
  layersOn(): { hydro: boolean; landforms: boolean; currents: boolean };
  showAll(): void;
  elevationAt(lat: number, lon: number): number | null;
}

let query = '';

const tx = (l: L | null | undefined) => (l ? l[getLang()] : null);

function itemName(p: PhysioItem) {
  return p.item.name[getLang()];
}

function matches(p: PhysioItem, q: string) {
  if (!q) return true;
  const k = foldKey(q);
  return foldKey(p.item.name.en).includes(k) || foldKey(p.item.name.az).includes(k);
}

function allItems(d: PhysioData): PhysioItem[] {
  return [
    ...d.rivers.map((item) => ({ kind: 'river', item }) as PhysioItem),
    ...d.lakes.map((item) => ({ kind: 'lake', item }) as PhysioItem),
    ...d.features.map((item) => ({ kind: 'landform', item }) as PhysioItem),
    ...d.currents.map((item) => ({ kind: 'current', item }) as PhysioItem),
  ];
}

/** Items for the global search box (top bar). */
export function searchPhysio(d: PhysioData | null, q: string, limit = 6): PhysioItem[] {
  if (!d || q.trim().length < 2) return [];
  const k = foldKey(q);
  const scored: { p: PhysioItem; s: number }[] = [];
  for (const p of allItems(d)) {
    const a = foldKey(p.item.name.en);
    const b = foldKey(p.item.name.az);
    const s = a.startsWith(k) || b.startsWith(k) ? 0 : a.includes(k) || b.includes(k) ? 1 : -1;
    if (s >= 0) scored.push({ p, s: s * 10 + ('rank' in p.item ? p.item.rank : 1) });
  }
  return scored.sort((x, y) => x.s - y.s).slice(0, limit).map((x) => x.p);
}

export function kindLabel(p: PhysioItem) {
  const s = trp();
  if (p.kind === 'river') return s.river;
  if (p.kind === 'lake') return s.lake;
  if (p.kind === 'current') return p.item.warm ? s.warm : s.cold;
  return s.cat[p.item.cat];
}

export function kindColor(p: PhysioItem) {
  if (p.kind === 'river') return RIVER_COLOR;
  if (p.kind === 'lake') return LAKE_COLOR;
  if (p.kind === 'current') return p.item.warm ? WARM_COLOR : COLD_COLOR;
  return CAT_STYLE[p.item.cat].color;
}

/** Short value for list rows / tooltips (headline number). */
export function headline(p: PhysioItem): string {
  const f = p.item.facts;
  const pick: NumFact[] =
    p.kind === 'river'
      ? ['lengthKm']
      : p.kind === 'lake'
        ? ['areaKm2']
        : p.kind === 'current'
          ? ['speedMs', 'transportSv']
          : p.item.cat === 'peak'
            ? ['elevationM']
            : p.item.cat === 'trench'
              ? ['depthM']
              : p.item.cat === 'strait'
                ? ['minWidthKm', 'lengthKm']
                : p.item.cat === 'canal'
                  ? ['lengthKm']
                  : p.item.cat === 'range'
                    ? ['lengthKm', 'elevationM']
                    : ['areaKm2', 'elevationM'];
  for (const k of pick) {
    const v = f[k];
    if (v != null) return fmtNum(k, v);
  }
  return '';
}

export function fmtNum(k: NumFact, v: number): string {
  switch (k) {
    case 'lengthKm':
      return `${nf0.format(v)} km`;
    case 'minWidthKm':
      return v < 10 ? `${nf1.format(v)} km` : `${nf0.format(v)} km`;
    case 'areaKm2':
    case 'basinKm2':
      return `${nf0.format(v)} km²`;
    case 'dischargeM3s':
      return `${nf0.format(v)} m³/s`;
    case 'volumeKm3':
      return `${nf0.format(v)} km³`;
    case 'elevationM':
    case 'prominenceM':
    case 'surfaceElevM':
      return `${nf0.format(v)} m`;
    case 'depthM':
    case 'avgDepthM':
    case 'maxDepthM':
      return `${nf0.format(v)} m`;
    case 'speedMs':
      return `${v < 1 ? fmtFixed(v, 2) : nf1.format(v)} m/s`;
    case 'transportSv':
      return `${nf0.format(v)} Sv`;
    case 'opened':
    case 'firstAscent':
      return String(v);
  }
}

// ------------------------------------------------------------------ atlas tab ----
export function atlasTab(hooks: PhysioUiHooks, rerender: () => void): HTMLElement {
  const s = trp();
  const root = h('div.atlas');
  root.append(h('p.title', {}, s.atlasTitle), h('p.kicker', {}, s.atlasKicker));
  const st = hooks.status();
  const d = hooks.data();
  if (st === 'error') {
    root.append(h('p.muted', {}, s.loadError));
    return root;
  }
  if (!d) {
    root.append(h('p.muted', {}, `${s.metaLoading}…`));
    return root;
  }
  const on = hooks.layersOn();
  if (!on.hydro || !on.landforms || !on.currents) {
    root.append(h('div.atlas-hint', {}, h('span', {}, s.turnOnHint), h('button.btn.primary', { onclick: () => hooks.showAll() }, s.turnOnAll)));
  }

  const chip = (label: string, color: string, pressed: boolean, toggle: () => void) =>
    h('button.atlas-chip', { 'aria-pressed': String(pressed), style: `--cc:${color}`, onclick: toggle }, h('i'), label);
  const water = h(
    'div.atlas-chips',
    {},
    chip(s.rivers, RIVER_COLOR, hooks.riversOn(), () => {
      hooks.setHydro(!hooks.riversOn(), hooks.lakesOn());
      rerender();
    }),
    chip(s.lakes, LAKE_COLOR, hooks.lakesOn(), () => {
      hooks.setHydro(hooks.riversOn(), !hooks.lakesOn());
      rerender();
    }),
    chip(s.warmCurrents, WARM_COLOR, hooks.warmOn(), () => {
      hooks.setCurrents(!hooks.warmOn(), hooks.coldOn());
      rerender();
    }),
    chip(s.coldCurrents, COLD_COLOR, hooks.coldOn(), () => {
      hooks.setCurrents(hooks.warmOn(), !hooks.coldOn());
      rerender();
    }),
  );
  const land = h('div.atlas-chips');
  for (const c of LAND_CATS) {
    land.append(
      chip(s.catPlural[c], CAT_STYLE[c].color, hooks.catOn(c), () => {
        hooks.setCat(c, !hooks.catOn(c));
        rerender();
      }),
    );
  }
  const input = h('input.atlas-search', { type: 'search', placeholder: s.searchPlaceholder, value: query, 'aria-label': s.searchPlaceholder }) as HTMLInputElement;
  const list = h('div.atlas-list');
  const count = h('p.atlas-count.muted');
  const items = allItems(d);
  const visibleByFilter = (p: PhysioItem) => {
    if (p.kind === 'river') return hooks.riversOn();
    if (p.kind === 'lake') return hooks.lakesOn();
    if (p.kind === 'current') return p.item.warm ? hooks.warmOn() : hooks.coldOn();
    return hooks.catOn(p.item.cat);
  };
  const fill = () => {
    list.replaceChildren();
    const shown = items.filter((p) => visibleByFilter(p) && matches(p, query));
    count.textContent = s.showing(shown.length, items.length);
    if (!shown.length) list.append(h('p.muted', {}, s.noMatches));
    const groups: [string, PhysioItem[]][] = [
      [s.groupWater, shown.filter((p) => p.kind === 'river' || p.kind === 'lake')],
      [s.groupOcean, shown.filter((p) => p.kind === 'current' || (p.kind === 'landform' && CAT_STYLE[p.item.cat].marine) || (p.kind === 'landform' && p.item.cat === 'canal'))],
      [s.groupLand, shown.filter((p) => p.kind === 'landform' && !CAT_STYLE[p.item.cat].marine && p.item.cat !== 'canal')],
    ];
    for (const [title, ps] of groups) {
      if (!ps.length) continue;
      list.append(h('h3.atlas-group', {}, title));
      for (const p of ps) {
        list.append(
          h(
            'button.atlas-row',
            { onclick: () => hooks.select(p), style: `--cc:${kindColor(p)}` },
            h('i'),
            h('span.an', {}, itemName(p)),
            h('span.ak', {}, kindLabel(p)),
            h('span.av.num', {}, headline(p)),
          ),
        );
      }
    }
  };
  input.addEventListener('input', () => {
    query = input.value;
    fill();
  });
  fill();
  root.append(h('div.atlas-filters', {}, water, land), input, count, list);
  return root;
}

// ------------------------------------------------------------------- dossiers ----
function factsList(f: Facts) {
  const s = trp();
  const dl = h('dl.dl.num');
  const add = (k: string, v: string) => dl.append(h('dt', {}, k), h('dd', {}, v));
  for (const k of TEXT_FACTS) {
    const v = tx(f[k]);
    if (v) add(s.fact[k], v);
  }
  for (const k of NUM_FACTS) {
    const v = f[k];
    if (v != null) add(s.fact[k], fmtNum(k, v));
  }
  return dl;
}

export function physioDossier(p: PhysioItem, hooks: PhysioUiHooks): HTMLElement {
  const s = trp();
  const lang = getLang();
  const wrap = h('div.physio-dossier');
  const color = kindColor(p);
  wrap.append(
    h('p.title', {}, p.item.name[lang]),
    h('p.kicker', {}, h('span', { style: `color:${color}` }, '● '), kindLabel(p)),
  );
  const big = headline(p);
  if (big) wrap.append(h('div.big.num', { style: `color:${color}` }, big));
  wrap.append(h('p.physio-desc', {}, p.item.desc[lang]));
  if (p.kind === 'current') {
    wrap.append(h('h3.physio-sub', {}, s.climateTitle), h('p.physio-desc', {}, p.item.climate[lang]));
  }
  const dl = factsList(p.item.facts);
  const add = (k: string, v: string) => dl.append(h('dt', {}, k), h('dd', {}, v));
  let ll: { lat: number; lon: number } | null = null;
  if (p.kind === 'river') {
    const km = p.item.lines.reduce((a, ln) => a + polylineKm(ln), 0);
    add(s.mappedLength, `${nf0.format(km)} km`);
    ll = { lat: p.item.mouth[1], lon: p.item.mouth[0] };
  } else if (p.kind === 'lake') {
    ll = { lat: p.item.label[1], lon: p.item.label[0] };
  } else if (p.kind === 'landform') {
    ll = { lat: p.item.lat, lon: p.item.lon };
    const c = p.item.cat;
    if (c === 'peak' || c === 'trench' || c === 'plateau' || c === 'plain' || c === 'desert') {
      const e = hooks.elevationAt(ll.lat, ll.lon);
      if (e != null) add(s.etopoHere, `${nf0.format(e)} m`);
    }
  } else {
    const mid = p.item.path[Math.floor(p.item.path.length / 2)];
    ll = { lat: mid[1], lon: mid[0] };
  }
  if (ll && p.kind !== 'current') add(s.coords, latLon(ll.lat, ll.lon));
  wrap.append(dl);
  const notes: string[] = [];
  if (p.kind === 'river') notes.push(s.mappedLengthNote);
  if (p.kind === 'landform' && ['peak', 'trench', 'plateau', 'plain', 'desert'].includes(p.item.cat)) notes.push(s.etopoNote);
  if (p.kind === 'current') notes.push(s.currentNote);
  for (const n of notes) wrap.append(h('p.muted.physio-note', {}, n));
  const actions = h('div.actions');
  if (ll) {
    const { lat, lon } = ll;
    const dist = p.kind === 'landform' && (p.item.cat === 'continent' || p.item.cat === 'ocean') ? 2.6 : p.kind === 'current' ? 2.4 : 1.6;
    actions.append(h('button.btn', { onclick: () => hooks.flyTo(lat, lon, dist) }, s.flyTo));
  }
  if (p.kind !== 'current' && p.item.qid) {
    actions.append(h('a.btn', { href: `https://www.wikidata.org/wiki/${p.item.qid}`, target: '_blank', rel: 'noopener' }, `${s.wikidata} ${p.item.qid}`));
  }
  wrap.append(actions);
  const d = hooks.data();
  if (d) {
    const ids =
      p.kind === 'current'
        ? ['noaa-currents', 'tomczak-godfrey']
        : p.kind === 'river'
          ? ['naturalearth', 'wikidata', 'wikipedia', 'usgs', 'icpdr']
          : p.kind === 'landform' && (p.item.cat === 'ocean' || p.item.cat === 'sea')
            ? ['naturalearth', 'wikidata', 'wikipedia', 'noaa-etopo1']
            : ['naturalearth', 'wikidata', 'wikipedia'];
    const src = d.sources.filter((x) => ids.includes(x.id));
    if (src.length) {
      const line = h('p.muted.physio-note', {}, `${s.sourceLine}: `);
      src.forEach((x, i) => {
        if (i) line.append(' · ');
        line.append(h('a', { href: x.url, target: '_blank', rel: 'noopener', title: x.name }, x.name.split(' (')[0].split(',')[0]));
      });
      wrap.append(line);
    }
  }
  return wrap;
}

// ------------------------------------------------------------------- interior ----
export interface InteriorUiHooks {
  selectLayer(id: LayerId | null): void;
  close(): void;
}

const fmtRange = (a: number, b: number, f: (x: number) => string, unit: string) => (a === b ? `${f(a)} ${unit}` : `${f(a)} – ${f(b)} ${unit}`);
const f2 = (x: number) => (Math.abs(x) >= 100 ? nf0.format(x) : fmtFixed(x, x % 1 === 0 ? 0 : 2).replace(/([.,]\d)0$/, '$1'));

function scaleBar(selected: LayerId | null, hooks: InteriorUiHooks) {
  // Radius bar: centre on the left, surface on the right, true proportions.
  const bar = h('div.core-bar');
  for (const l of [...INTERIOR].reverse()) {
    const w = (rOf(l.top) - rOf(l.bottom)) * 100;
    bar.append(
      h('button.core-seg', {
        style: `width:${w}%;--cc:${l.color}`,
        'aria-pressed': String(l.id === selected),
        title: l.name[getLang()],
        onclick: () => hooks.selectLayer(l.id),
      }),
    );
  }
  return bar;
}

export function interiorDossier(selected: LayerId | null, hooks: InteriorUiHooks): HTMLElement {
  const s = trp();
  const lang = getLang();
  const wrap = h('div.interior-dossier');
  wrap.append(h('p.title', {}, s.interiorTitle), h('p.kicker', {}, s.interiorKicker), scaleBar(selected, hooks), h('p.muted.physio-note', {}, s.interiorScale));
  const l = selected ? INTERIOR.find((x) => x.id === selected)! : null;
  if (l) wrap.append(layerCard(l, hooks));
  else wrap.append(h('p.physio-desc', {}, s.interiorHint));
  const list = h('div.core-list');
  list.append(h('h3.atlas-group', {}, s.allLayers));
  for (const x of INTERIOR) {
    list.append(
      h(
        'button.atlas-row',
        { style: `--cc:${x.color}`, 'aria-pressed': String(x.id === selected), onclick: () => hooks.selectLayer(x.id) },
        h('i'),
        h('span.an', {}, x.name[lang]),
        h('span.ak', {}, ''),
        h('span.av.num', {}, `${nf0.format(x.top)}–${nf0.format(x.bottom)} km`),
      ),
    );
  }
  wrap.append(list, h('p.muted.physio-note', {}, s.tempNote), h('div.actions', {}, h('button.btn', { onclick: () => hooks.close() }, s.interiorClose)));
  return wrap;
}

function layerCard(l: InteriorLayer, hooks: InteriorUiHooks) {
  const s = trp();
  const lang = getLang();
  const card = h('div.core-card', { style: `--cc:${l.color}` });
  card.append(h('h3.core-name', {}, h('i'), l.name[lang]), h('p.physio-desc', {}, l.desc[lang]));
  const dl = h('dl.dl.num');
  const add = (k: string, v: string) => dl.append(h('dt', {}, k), h('dd', {}, v));
  add(s.depth, `${nf0.format(l.top)} – ${nf0.format(l.bottom)} km`);
  add(s.thickness, `${nf0.format(l.bottom - l.top)} km`);
  add(s.radiusShare, `${nf1.format(((l.bottom - l.top) / 6371) * 100)}%`);
  add(s.volumeShare, l.id === 'crust' ? s.crustVolume : `${nf1.format(volumeShare(l) * 100)}%`);
  add(s.state, l.state[lang]);
  add(s.composition, l.composition[lang]);
  add(s.density, fmtRange(l.density[0], l.density[1], f2, 'g/cm³'));
  add(s.pressure, fmtRange(l.pressure[0], l.pressure[1], f2, 'GPa'));
  add(s.temperature, `≈ ${fmtRange(l.temp[0], l.temp[1], (x) => nf0.format(x), '°C')}`);
  add(s.vp, fmtRange(l.vp[0], l.vp[1], f2, 'km/s'));
  add(s.vs, l.vs[1] === 0 ? s.vsNone : fmtRange(l.vs[0], l.vs[1], f2, 'km/s'));
  if (l.boundary) {
    add(s.boundary, `${l.boundary.name[lang]} · ${nf0.format(l.boundary.depth)} km`);
    add(s.discovered, l.boundary.by[lang]);
  }
  card.append(dl, h('div.actions', {}, h('button.btn', { onclick: () => hooks.selectLayer(null) }, s.backToLayers)));
  return card;
}
