/**
 * Political, human & economic geography UI: the "World" briefing tab (search, rankings, city filters, corridors,
 * chokepoints, quick compares), country / city / cable / trade dossiers and the side-by-side compare panel.
 * Every number comes from a dataset or a live gateway call; a missing figure shows "—".
 */
import { type CompareItem, type HumanAtlas, type PlaceWx, itemPoint, placeName, tzOffsetMin } from '../layers/human/atlas';
import { CITY_COLORS, type CityFilter, cityKind } from '../layers/human/cities';
import { type Cable, type CableDetail, type Chokepoint, type City, type Corridor, type Country, type WbKey, fetchCable, flagUrl } from '../layers/human/data';
import { CHOKE_COLOR, KIND_COLORS } from '../layers/human/trade';
import { wmoWeather } from '../layers/climate/catalog';
import { h, ICONS, svgIcon } from './dom';
import { fmtClock, fmtFixed, latLon, nf0, nf1 } from './format';
import { getLang } from './i18n';
import { regionLabel, trh } from './i18n-human';
import { normalsMissingTitle, upstreamReason } from './upstream-msg';

export interface HumanUiHooks {
  atlas: HumanAtlas;
  flyTo(lat: number, lon: number, dist?: number): void;
  /** Frame both compare places and the arc between them. */
  frameCompare(): void;
  selectCountry(c: Country): void;
  selectCity(c: City): void;
  selectCable(c: Cable): void;
  selectTrade(kind: 'corridor' | 'choke', id: string): void;
  openCompare(seed?: CompareItem): void;
  layerOn(k: 'political' | 'cities' | 'cables' | 'trade'): boolean;
  setLayer(k: 'political' | 'cities' | 'cables' | 'trade', on: boolean): void;
  rerender(): void;
}

type Live = (fn: () => void) => void;

// ------------------------------------------------------------------ formatting
export function fmtBig(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const s = trh();
  const a = Math.abs(v);
  if (a >= 1e12) return `${fmtFixed(v / 1e12, digits)} ${s.unitT}`;
  if (a >= 1e9) return `${fmtFixed(v / 1e9, digits)} ${s.unitB}`;
  if (a >= 1e6) return `${fmtFixed(v / 1e6, digits)} ${s.unitM}`;
  if (a >= 1e4) return `${fmtFixed(v / 1e3, 1)} ${s.unitK}`;
  return nf0.format(v);
}
const usd = (v: number | null | undefined, digits = 2) => (v == null ? '—' : `$${fmtBig(v, digits)}`);
const km2 = (v: number | null | undefined) => (v == null ? '—' : `${nf0.format(Math.round(v))} km²`);

function hm(minutes: number) {
  const s = trh();
  const m = Math.round(Math.abs(minutes));
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return mm ? `${hh} ${s.hourShort} ${mm} ${s.minShort}` : `${hh} ${s.hourShort}`;
}

/** Wall clock of a place: weekday + HH:MM:SS, from its IANA zone (browser tz database) or a fixed UTC offset. */
function clockIn(tz: string | null, offsetSec: number | null) {
  const now = Date.now();
  const min = tz ? tzOffsetMin(tz, now) : offsetSec != null ? offsetSec / 60 : null;
  if (min == null) return '—';
  const d = new Date(now + min * 60_000);
  const wd = (getLang() === 'az' ? AZ_WEEKDAYS : EN_WEEKDAYS)[d.getUTCDay()];
  return `${wd} ${fmtClock(d, true)}`;
}

function utcLabel(tz: string | null, offsetSec: number | null) {
  const min = tz ? tzOffsetMin(tz) : offsetSec != null ? offsetSec / 60 : null;
  if (min == null) return '';
  const sign = min < 0 ? '−' : '+';
  const a = Math.abs(min);
  return `UTC${sign}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`;
}

/** Language / currency name in the UI language (Wikidata az label; English name where Wikidata has none). */
function displayName(x: { code: string; name: string | null; az: string | null }) {
  const v = getLang() === 'az' && x.az ? x.az : x.name ?? x.code;
  return v.charAt(0).toLocaleUpperCase(getLang() === 'az' ? 'tr' : 'en') + v.slice(1);
}

const AZ_WEEKDAYS = ['B.', 'B.e.', 'Ç.a.', 'Ç.', 'C.a.', 'C.', 'Ş.'];
const EN_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function stat(k: string, v: string | Node, sub?: string | Node | null) {
  return h('div.clim-stat', {}, h('span.cs-k', {}, k), h('span.cs-v.num', {}, v), sub ? h('span.cs-sub', {}, sub) : null);
}

/** Flags that failed to load this session: re-rendered panels show the blank tile instead of asking again. */
const failedFlags = new Set<string>();
function flagImg(a2: string | null, size: 'sm' | 'lg' = 'lg') {
  if (!a2 || failedFlags.has(a2)) return h('span.flag.none');
  const img = h('img.flag', { src: flagUrl(a2), alt: '', loading: 'lazy', decoding: 'async' }) as HTMLImageElement;
  if (size === 'sm') img.classList.add('sm');
  img.onerror = () => {
    failedFlags.add(a2);
    img.replaceWith(h('span.flag.none'));
  };
  return img;
}

function wb(atlas: HumanAtlas, a3: string, k: WbKey): [number, number] | null {
  return atlas.wb?.data[a3]?.[k] ?? null;
}

function wxBlock(w: PlaceWx | null, title: string) {
  const s = trh();
  const lang = getLang();
  const sec = h('section.clim-sec', {}, h('div.clim-sechead', {}, h('h3', {}, title)));
  if (!w) return sec;
  if (w.status === 'loading') sec.append(h('p.muted.clim-loading', {}, s.wxLoading));
  else if (w.status === 'error' || !w.api?.current)
    sec.append(
      h(
        'div.error-box',
        { title: w.error ?? w.api?.errors?.current ?? '' },
        `${s.wxError}. ${upstreamReason(w.status === 'error' ? w.codes?.current : w.api?.codes?.current, 'weather', w.status === 'error' ? w.retryAt?.current : w.api?.retryAt?.current)}`,
      ),
    );
  else {
    const c = w.api.current;
    const wmo = wmoWeather(c.weatherCode, lang);
    sec.append(
      h(
        'div.clim-hero',
        {},
        h('div.clim-temp.num', {}, c.temperatureC != null ? `${fmtFixed(c.temperatureC, 1)}°C` : '—'),
        h(
          'div.clim-cond',
          {},
          h('div.clim-wmo', {}, h('span.clim-wico', {}, wmo.icon), wmo.label),
          c.apparentTempC != null ? h('div.muted', {}, s.feels(`${fmtFixed(c.apparentTempC, 1)}°C`)) : null,
          h('div.muted.num', { style: 'font-size:11px' }, [c.humidityPct != null ? `${s.humidity} ${Math.round(c.humidityPct)}%` : null, c.windSpeedKmh != null ? `${s.wind} ${nf0.format(Math.round(c.windSpeedKmh))} km/h` : null].filter(Boolean).join(' · ')),
        ),
      ),
    );
    if (w.api.stale) sec.append(h('p.muted', { style: 'color:var(--sodium)' }, trh().stale));
  }
  return sec;
}

// ------------------------------------------------------------------ country dossier
export function countryDossier(c: Country, hooks: HumanUiHooks, live: Live): HTMLElement {
  const s = trh();
  const atlas = hooks.atlas;
  void atlas.ensureWorldBank();
  const root = h('div.human-dossier');
  const name = placeName(c.name);
  const sub = [c.official && c.official !== name ? c.official : null, c.native && c.native !== name && c.native !== c.official ? c.native : null].filter(Boolean).join(' · ');
  root.append(
    h('div.hd-head', {}, flagImg(c.a2), h('div', {}, h('p.title', {}, name), sub ? h('p.kicker', { style: 'margin:0' }, sub) : null)),
    h(
      'div.hd-tags',
      {},
      h('span.chip', {}, regionLabel(c.continent)),
      c.subregion ? h('span.chip', {}, regionLabel(c.subregion)) : null,
      s.typeNote[c.type] ? h('span.chip.warn', {}, s.typeNote[c.type]) : null,
      c.landlocked ? h('span.chip', {}, s.landlocked) : null,
    ),
  );

  // Capital + live local time
  const cap = c.capital;
  const capName = cap ? (getLang() === 'az' ? cap.az ?? cap.en : cap.en) : null;
  const w = cap?.lat != null && cap.lon != null ? atlas.weatherAt(cap.lat, cap.lon) : null;
  const tz = cap?.tz ?? w?.api?.current?.timezone ?? null;
  const offSec = w?.api?.current?.utcOffsetSec ?? null;
  const timeEl = h('span.num', {}, clockIn(tz, offSec));
  live(() => (timeEl.textContent = clockIn(tz, offSec)));

  // World Bank indicators
  const pop = wb(atlas, c.a3, 'pop');
  const gdp = wb(atlas, c.a3, 'gdp');
  const gdpPc = wb(atlas, c.a3, 'gdpPc');
  const dens = wb(atlas, c.a3, 'dens');
  const growth = wb(atlas, c.a3, 'growth');
  const urban = wb(atlas, c.a3, 'urban');
  const lifeE = wb(atlas, c.a3, 'life');
  const area = c.areaKm2 ?? wb(atlas, c.a3, 'area')?.[0] ?? null;
  const densV = dens?.[0] ?? (pop && area ? pop[0] / area : null);
  const yr = (v: [number, number] | null) => (v ? s.wbYear(v[1]) : atlas.wbStatus === 'loading' ? s.metaLoading : null);

  const grid = h(
    'div.clim-grid',
    {},
    stat(s.capital, capName ?? '—', cap ? h('span', {}, timeEl, ` · ${utcLabel(tz, offSec)}`) : null),
    stat(s.area, km2(area), c.areaKm2 != null ? s.areaSrc : null),
    stat(s.population, pop ? fmtBig(pop[0]) : '—', yr(pop)),
    stat(s.density, densV != null ? `${nf1.format(densV)}${s.perKm2}` : '—', dens ? s.wbYear(dens[1]) : null),
    stat(s.gdp, usd(gdp?.[0] ?? null), yr(gdp)),
    stat(s.gdpPc, gdpPc ? `$${nf0.format(Math.round(gdpPc[0]))}` : '—', growth ? `${s.growth} ${growth[0] >= 0 ? '+' : ''}${fmtFixed(growth[0], 1)}% (${growth[1]})` : null),
    stat(s.urban, urban ? `${fmtFixed(urban[0], 1)}%` : '—', urban ? s.wbYear(urban[1]) : null),
    stat(s.life, lifeE ? `${fmtFixed(lifeE[0], 1)} ${s.years}` : '—', lifeE ? s.wbYear(lifeE[1]) : null),
  );
  root.append(grid);
  if (atlas.wbStatus === 'error') root.append(h('div.error-box', {}, `${s.rankError}: ${atlas.wbError}`));
  else if (atlas.wb?.stale) root.append(h('p.muted', { style: 'color:var(--sodium)' }, s.wbStale));

  // Facts list
  const dl = h('dl.dl.hd-dl');
  const row = (k: string, v: string | Node) => dl.append(h('dt', {}, k), h('dd', {}, v));
  row(
    s.currency,
    c.currencies.length ? c.currencies.map((x) => `${displayName(x)} (${x.code}${x.symbol ? ` ${x.symbol}` : ''})`).join(', ') : '—',
  );
  row(s.languages, c.languages.length ? c.languages.map((x) => displayName(x)).join(', ') : '—');
  row(s.callingCode, c.idd ?? '—');
  row(s.tld, c.tld ?? '—');
  row(s.unMember, c.unMember == null ? '—' : c.unMember ? s.yes : s.no);
  root.append(dl);

  // Neighbours
  root.append(h('h3.atlas-group', {}, s.neighbours));
  const nb = h('div.atlas-chips');
  for (const a3 of c.borders) {
    const n = atlas.byA3.get(a3);
    if (!n) continue;
    nb.append(h('button.atlas-chip.nb', { 'aria-pressed': 'false', style: '--cc:#9fb6d8', onclick: () => hooks.selectCountry(n) }, flagImg(n.a2, 'sm'), placeName(n.name)));
  }
  root.append(c.borders.length ? nb : h('p.muted', {}, s.noNeighbours));

  if (capName) root.append(wxBlock(w, s.capitalWeather(capName)));

  const capCity = cap ? atlas.cityList.find((x) => x.cap === 1 && x.a3 === c.a3) : null;
  root.append(
    h(
      'div.actions',
      {},
      h('button.btn', { onclick: () => hooks.flyTo(c.label[1], c.label[0], countryDist(c)) }, s.flyTo),
      h('button.btn.primary', { onclick: () => hooks.openCompare({ kind: 'country', c }) }, s.compareWith),
      capCity ? h('button.btn', { onclick: () => hooks.selectCity(capCity) }, s.showCapital) : null,
    ),
    h('p.muted.physio-note', {}, `${s.sourceCountry}${c.qid ? ` · ${c.qid}` : ''}`),
  );
  return root;
}

/** Camera distance that frames a country's bounding box. */
export function countryDist(c: Country) {
  const [x0, y0, x1, y1] = c.bbox;
  const span = Math.max(Math.min(x1 - x0, 60) * Math.cos(((y0 + y1) / 2) * (Math.PI / 180)), y1 - y0);
  return Math.max(1.35, Math.min(3.2, 1.2 + span / 28));
}

// ------------------------------------------------------------------ city dossier
export function cityDossier(c: City, hooks: HumanUiHooks, live: Live): HTMLElement {
  const s = trh();
  const atlas = hooks.atlas;
  const root = h('div.human-dossier');
  const country = c.a3 ? atlas.byA3.get(c.a3) ?? null : null;
  const kind = cityKind(c);
  root.append(
    h(
      'div.hd-head',
      {},
      flagImg(country?.a2 ?? null),
      h('div', {}, h('p.title', {}, placeName(c.name)), h('p.kicker', { style: 'margin:0' }, [country ? placeName(country.name) : null, latLon(c.lat, c.lon)].filter(Boolean).join(' · '))),
    ),
    h(
      'div.hd-tags',
      {},
      c.cap === 1 && country ? h('span.chip', { style: `color:${CITY_COLORS.capital}` }, s.capitalOf(placeName(country.name))) : null,
      c.mega ? h('span.chip', { style: `color:${CITY_COLORS.mega}` }, s.megacity) : null,
      c.cauc ? h('span.chip', { style: `color:${CITY_COLORS.caucasus}` }, s.fCaucasus) : null,
    ),
  );
  const w = atlas.weatherAt(c.lat, c.lon);
  const tz = c.tz ?? w.api?.current?.timezone ?? null;
  const off = w.api?.current?.utcOffsetSec ?? null;
  const timeEl = h('span.num', {}, clockIn(tz, off));
  live(() => (timeEl.textContent = clockIn(tz, off)));
  const rank = atlas.cityList.indexOf(c) + 1;
  const n = w.api?.normals;
  root.append(
    h(
      'div.clim-grid',
      {},
      stat(s.agglo, fmtBig(c.pop), c.popSrc === 'un2025' ? s.popUn : s.popNe),
      stat(s.localTime, timeEl, utcLabel(tz, off)),
      stat(s.urbanArea, km2(c.areaKm2), c.areaKm2 ? `${s.urbanDens} ${nf0.format(Math.round(c.pop / c.areaKm2))}${s.perKm2}` : null),
      stat(s.annualMean, n ? `${fmtFixed(n.annualTempC, 1)}°C` : w.status === 'loading' ? '…' : '—', n ? `${s.annualPrecip} ${nf0.format(Math.round(n.annualPrecipMm))} mm` : null),
    ),
    h('p.muted', { style: 'font-size:11.5px;margin:8px 2px 0' }, s.rankWorld(rank)),
  );
  const nWhy = normalsWhy(w);
  if (nWhy) root.append(h('p.muted.hd-why', { title: w.api?.errors?.normals ?? w.error ?? '' }, `${normalsMissingTitle()}: ${nWhy}`));
  root.append(wxBlock(w, s.capitalWeather(placeName(c.name))));
  root.append(
    h(
      'div.actions',
      {},
      h('button.btn', { onclick: () => hooks.flyTo(c.lat, c.lon, 1.45) }, s.flyTo),
      h('button.btn.primary', { onclick: () => hooks.openCompare({ kind: 'city', c }) }, s.compareWith),
      country ? h('button.btn', { onclick: () => hooks.selectCountry(country) }, s.showCountry) : null,
    ),
    h('p.muted.physio-note', {}, `${s.sourceCity}${c.qid ? ` · ${c.qid}` : ''}`),
  );
  void kind;
  return root;
}

// ------------------------------------------------------------------ cable dossier
const cableCache = new Map<string, { status: 'loading' | 'ready' | 'error'; d: CableDetail | null; err: string | null }>();

export function cableDossier(c: Cable, hooks: HumanUiHooks): HTMLElement {
  const s = trh();
  const root = h('div.human-dossier');
  root.append(h('p.title', {}, c.name), h('p.kicker', {}, h('span', { style: `color:${c.color}` }, '● '), s.kindCable));
  let st = cableCache.get(c.id);
  if (!st) {
    const rec: { status: 'loading' | 'ready' | 'error'; d: CableDetail | null; err: string | null } = { status: 'loading', d: null, err: null };
    cableCache.set(c.id, rec);
    st = rec;
    fetchCable(c.id)
      .then((d) => {
        rec.d = d;
        rec.status = 'ready';
      })
      .catch((e: Error) => {
        rec.status = 'error';
        rec.err = e.message;
        cableCache.delete(c.id); // retry on next open
      })
      .finally(() => hooks.rerender());
  }
  if (st.status === 'loading') root.append(h('p.muted', {}, s.cableLoading));
  else if (st.status === 'error' || !st.d) root.append(h('div.error-box', {}, `${s.cableError}: ${st.err}`));
  else {
    const d = st.d;
    root.append(
      h(
        'div.clim-grid',
        {},
        stat(s.cableLength, d.length ?? '—'),
        stat(s.cableRfs, d.rfs ?? (d.rfsYear ? String(d.rfsYear) : '—'), d.planned ? s.cablePlanned : null),
      ),
    );
    const dl = h('dl.dl.hd-dl');
    if (d.owners) dl.append(h('dt', {}, s.cableOwners), h('dd', {}, d.owners));
    if (d.suppliers) dl.append(h('dt', {}, s.cableSuppliers), h('dd', {}, d.suppliers));
    if (d.url) dl.append(h('dt', {}, s.cableWebsite), h('dd', {}, h('a', { href: d.url, target: '_blank', rel: 'noopener noreferrer' }, new URL(d.url).hostname)));
    root.append(dl);
    root.append(h('h3.atlas-group', {}, s.cableLandings(d.landings.length)));
    root.append(h('ul.hd-landings', {}, ...d.landings.map((l) => h('li', {}, l.name))));
    if (d.stale) root.append(h('p.muted', { style: 'color:var(--sodium)' }, trh().stale));
  }
  root.append(h('p.muted.physio-note', {}, s.sourceCable));
  void hooks;
  return root;
}

// ------------------------------------------------------------------ trade dossier
export function tradeDossier(data: { kind: 'corridor'; item: Corridor } | { kind: 'choke'; item: Chokepoint }, hooks: HumanUiHooks): HTMLElement {
  const s = trh();
  const lang = getLang();
  const root = h('div.human-dossier');
  const trade = hooks.atlas.trade;
  if (data.kind === 'corridor') {
    const c = data.item;
    root.append(
      h('p.title', {}, c.name[lang]),
      h('p.kicker', {}, h('span', { style: `color:${KIND_COLORS[c.kind]}` }, '● '), `${s.kindCorridor} · ${s.corridorKinds[c.kind]}`),
      h('div.clim-grid', {}, stat(s.routeLength, `${c.lengthApprox ? '≈ ' : ''}${nf0.format(c.lengthKm)} km`, `${nf0.format(Math.round(c.lengthKm / 1.852))} nmi`)),
      h('p.physio-desc', {}, c.desc[lang]),
    );
    if (c.passages.length) {
      root.append(h('h3.atlas-group', {}, s.viaChoke));
      const chips = h('div.atlas-chips');
      for (const p of c.passages) {
        const cp = trade.chokepoints.find((x) => passageId(x.id) === p);
        chips.append(
          h(
            'button.atlas-chip',
            { 'aria-pressed': String(!!cp), style: `--cc:${cp ? CHOKE_COLOR : '#8aa0b8'}`, onclick: cp ? () => hooks.selectTrade('choke', cp.id) : undefined },
            h('i'),
            s.passages[p] ?? p,
          ),
        );
      }
      root.append(chips);
    }
    if (c.kind === 'multimodal') root.append(h('p.muted.physio-note', {}, s.approxRail));
  } else {
    const c = data.item;
    const f = c.facts;
    root.append(
      h('p.title', {}, c.name[lang]),
      h('p.kicker', {}, h('span', { style: `color:${CHOKE_COLOR}` }, '◆ '), `${s.kindChoke} · ${c.kind === 'canal' ? s.kindCanal : s.kindStrait} · ${latLon(c.lat, c.lon)}`),
    );
    const g = h('div.clim-grid');
    if (f.lengthKm != null) g.append(stat(s.lengthKm, `${nf0.format(f.lengthKm)} km`));
    if (f.minWidthKm != null) g.append(stat(s.minWidth, f.minWidthKm < 1 ? `≈ ${nf0.format(f.minWidthKm * 1000)} m` : `${nf1.format(f.minWidthKm)} km`));
    if (f.opened != null) g.append(stat(s.opened, String(f.opened)));
    if (f.maxDraftM != null) g.append(stat(s.maxDraft, `${nf1.format(f.maxDraftM)} m`));
    if (f.transits) g.append(stat(s.transits, nf0.format(f.transits.v), `${f.transits.year} · ${f.transits.unit === 'ships' ? s.ships : f.transits.unit ?? ''}`));
    if (f.oilMbd) g.append(stat(s.oilFlow, `${nf1.format(f.oilMbd.v)}`, `${s.mbd} · ${f.oilMbd.year}${f.oilMbd.note ? ` · ${f.oilMbd.note}` : ''}`));
    if (f.oilMbdRecent) g.append(stat(s.oilRecent, `${nf1.format(f.oilMbdRecent.v)}`, `${s.mbd} · ${f.oilMbdRecent.year}`));
    root.append(g, h('p.physio-desc', {}, c.desc[lang]));
    const through = trade.corridors.filter((x) => x.passages.includes(passageId(c.id)));
    if (through.length) {
      root.append(h('h3.atlas-group', {}, s.corridorsThrough));
      root.append(corridorList(through, hooks));
    }
    root.append(h('p.muted.physio-note', {}, c.sources.join(' · ')));
  }
  root.append(h('div.actions', {}, h('button.btn', { onclick: () => focusTrade(data, hooks) }, s.flyTo)), h('p.muted.physio-note', {}, s.sourceTrade));
  return root;
}

/** Chokepoint ids in trade.json → searoute passage names. */
function passageId(id: string) {
  return ({ hormuz: 'ormuz', bosphorus: 'bosporus', babelmandeb: 'babalmandab' } as Record<string, string>)[id] ?? id;
}

function focusTrade(data: { kind: 'corridor'; item: Corridor } | { kind: 'choke'; item: Chokepoint }, hooks: HumanUiHooks) {
  if (data.kind === 'choke') hooks.flyTo(data.item.lat, data.item.lon, 1.5);
  else {
    const leg = data.item.legs.reduce((a, b) => (b.pts.length > a.pts.length ? b : a), data.item.legs[0]);
    const [lon, lat] = leg.pts[Math.floor(leg.pts.length / 2)];
    hooks.flyTo(lat, lon, Math.min(3.4, 1.6 + data.item.lengthKm / 9000));
  }
}

function corridorList(list: Corridor[], hooks: HumanUiHooks) {
  const s = trh();
  const lang = getLang();
  return h(
    'div.atlas-list',
    {},
    ...list.map((c) =>
      h(
        'button.atlas-row',
        { style: `--cc:${KIND_COLORS[c.kind]}`, onclick: () => hooks.selectTrade('corridor', c.id) },
        h('i'),
        h('span.an', {}, c.name[lang]),
        h('span.ak', {}, s.corridorKinds[c.kind]),
        h('span.av.num', {}, `${nf0.format(c.lengthKm)} km`),
      ),
    ),
  );
}

// ------------------------------------------------------------------ world tab
let worldQuery = '';
let rankKey: 'pop' | 'gdp' | 'area' | 'gdpPc' | 'dens' = 'gdp';

export function worldTab(hooks: HumanUiHooks): HTMLElement {
  const s = trh();
  const atlas = hooks.atlas;
  const root = h('div.atlas.human-world');
  root.append(h('p.title', {}, s.worldTitle), h('p.kicker', {}, s.worldKicker));
  void atlas.ensureCountries().catch(() => hooks.rerender());
  void atlas.ensureCities().catch(() => hooks.rerender());
  void atlas.ensureWorldBank();

  // layer chips
  const layerChip = (k: 'political' | 'cities' | 'cables' | 'trade', label: string, color: string) =>
    h('button.atlas-chip', { 'aria-pressed': String(hooks.layerOn(k)), style: `--cc:${color}`, onclick: () => hooks.setLayer(k, !hooks.layerOn(k)) }, h('i'), label);
  root.append(
    h('h3.atlas-group', {}, s.layersTitle),
    h(
      'div.atlas-chips',
      {},
      layerChip('political', s.layerPolitical, '#9fb6d8'),
      layerChip('cities', s.layerCities, CITY_COLORS.capital),
      layerChip('cables', s.layerCables, '#5fd4ff'),
      layerChip('trade', s.layerTrade, CHOKE_COLOR),
    ),
  );

  if (atlas.status.countries === 'error') {
    root.append(h('div.error-box', {}, `${s.loadError}: ${atlas.errors.countries}`));
    return root;
  }
  if (atlas.status.countries !== 'ready' || atlas.status.cities !== 'ready') {
    root.append(h('p.muted', {}, s.metaLoading));
    return root;
  }

  // search
  const input = h('input.atlas-search', { type: 'search', placeholder: s.searchPh, value: worldQuery, 'aria-label': s.searchPh, style: 'margin-top:12px' }) as HTMLInputElement;
  const results = h('div.atlas-list');
  const fillResults = () => {
    results.replaceChildren();
    if (worldQuery.trim().length < 2) return;
    const hits = atlas.search(worldQuery, 10);
    if (!hits.length) results.append(h('p.muted', {}, s.searchEmpty));
    for (const it of hits) results.append(itemRow(it, hooks, () => (it.kind === 'country' ? hooks.selectCountry(it.c) : hooks.selectCity(it.c))));
  };
  input.addEventListener('input', () => {
    worldQuery = input.value;
    fillResults();
  });
  fillResults();
  root.append(input, results);

  // quick compare
  root.append(h('h3.atlas-group', {}, s.quickCompare));
  const qc = h('div.atlas-chips');
  for (const p of s.presets) {
    const a = atlas.byA3.get(p.a);
    const b = atlas.byA3.get(p.b);
    if (a && b) qc.append(h('button.atlas-chip', { 'aria-pressed': 'false', style: '--cc:#6cf2ff', onclick: () => presetCompare({ kind: 'country', c: a }, { kind: 'country', c: b }, hooks) }, h('i'), p.label));
  }
  for (const p of s.cityPresets) {
    const a = atlas.cityList.find((c) => c.name.en === p.a);
    const b = atlas.cityList.find((c) => c.name.en === p.b);
    if (a && b) qc.append(h('button.atlas-chip', { 'aria-pressed': 'false', style: '--cc:#ffb85c', onclick: () => presetCompare({ kind: 'city', c: a }, { kind: 'city', c: b }, hooks) }, h('i'), p.label));
  }
  root.append(qc);

  // rankings
  root.append(h('h3.atlas-group', {}, s.rankTitle));
  const seg = h('div.hd-seg', { role: 'tablist' });
  const keys: [typeof rankKey, string][] = [
    ['gdp', s.rankGdp],
    ['pop', s.rankPop],
    ['area', s.rankArea],
    ['gdpPc', s.rankGdpPc],
    ['dens', s.rankDens],
  ];
  for (const [k, label] of keys) {
    seg.append(
      h(
        'button',
        {
          role: 'tab',
          'aria-selected': String(k === rankKey),
          onclick: () => {
            rankKey = k;
            hooks.rerender();
          },
        },
        label,
      ),
    );
  }
  root.append(seg);
  if (rankKey !== 'area' && atlas.wbStatus !== 'ready') {
    root.append(atlas.wbStatus === 'error' ? h('div.error-box', {}, `${s.rankError}: ${atlas.wbError}`) : h('p.muted', {}, s.rankLoading));
  } else {
    const val = (c: Country): number | null => (rankKey === 'area' ? c.areaKm2 : wb(atlas, c.a3, rankKey)?.[0] ?? null);
    const ranked = atlas.countries
      .filter((c) => c.type !== 'Indeterminate' && val(c) != null && (rankKey !== 'dens' || (c.areaKm2 ?? 0) > 5000))
      .sort((a, b) => val(b)! - val(a)!)
      .slice(0, 12);
    const max = ranked.length ? val(ranked[0])! : 1;
    const fmt = (v: number) =>
      rankKey === 'gdp' ? usd(v) : rankKey === 'gdpPc' ? `$${nf0.format(Math.round(v))}` : rankKey === 'area' ? km2(v) : rankKey === 'dens' ? `${nf0.format(Math.round(v))}${s.perKm2}` : fmtBig(v);
    root.append(
      h(
        'div.hd-rank',
        {},
        ...ranked.map((c, i) =>
          h(
            'button.hd-rank-row',
            { onclick: () => hooks.selectCountry(c), style: `--w:${(Math.max(0.02, val(c)! / max) * 100).toFixed(1)}%` },
            h('span.rk.num', {}, String(i + 1)),
            flagImg(c.a2, 'sm'),
            h('span.an', {}, placeName(c.name)),
            h('span.av.num', {}, fmt(val(c)!)),
            h('i.bar'),
          ),
        ),
      ),
    );
    if (rankKey !== 'area' && atlas.wb) root.append(h('p.muted.physio-note', {}, `World Bank WDI · ${atlas.wb.updated}`));
  }

  // city filters
  root.append(h('h3.atlas-group', {}, s.cityFilters));
  const fchip = (k: CityFilter, label: string, color: string) =>
    h(
      'button.atlas-chip',
      {
        'aria-pressed': String(atlas.cities.filters[k]),
        style: `--cc:${color}`,
        onclick: () => {
          atlas.cities.setFilter(k, !atlas.cities.filters[k]);
          if (!hooks.layerOn('cities')) hooks.setLayer('cities', true);
          else hooks.rerender();
        },
      },
      h('i'),
      label,
    );
  root.append(
    h(
      'div.atlas-chips',
      {},
      fchip('capitals', s.fCapitals, CITY_COLORS.capital),
      fchip('mega', s.fMega, CITY_COLORS.mega),
      fchip('large', s.fLarge, CITY_COLORS.city),
      fchip('caucasus', s.fCaucasus, CITY_COLORS.caucasus),
    ),
  );
  root.append(h('h3.atlas-group', {}, s.megaTitle));
  root.append(h('div.atlas-list', {}, ...atlas.cityList.filter((c) => c.mega).slice(0, 10).map((c) => itemRow({ kind: 'city', c }, hooks, () => hooks.selectCity(c)))));
  root.append(h('h3.atlas-group', {}, s.caucTitle));
  root.append(
    h(
      'div.atlas-list',
      {},
      ...atlas.cityList
        .filter((c) => c.cauc && (c.a3 === 'AZE' || c.a3 === 'GEO' || c.a3 === 'ARM'))
        .slice(0, 12)
        .map((c) => itemRow({ kind: 'city', c }, hooks, () => hooks.selectCity(c))),
    ),
  );

  // trade
  if (atlas.status.trade === 'ready') {
    root.append(h('h3.atlas-group', {}, s.chokeTitle));
    root.append(
      h(
        'div.atlas-list',
        {},
        ...atlas.trade.chokepoints.map((c) =>
          h(
            'button.atlas-row',
            { style: `--cc:${CHOKE_COLOR}`, onclick: () => hooks.selectTrade('choke', c.id) },
            h('i'),
            h('span.an', {}, c.name[getLang()]),
            h('span.ak', {}, c.kind === 'canal' ? s.kindCanal : s.kindStrait),
            h('span.av.num', {}, c.facts.oilMbd ? `${nf1.format(c.facts.oilMbd.v)} mb/d` : ''),
          ),
        ),
      ),
      h('h3.atlas-group', {}, s.corridorsTitle),
      corridorList(atlas.trade.corridors, hooks),
    );
  }
  return root;
}

function presetCompare(a: CompareItem, b: CompareItem, hooks: HumanUiHooks) {
  hooks.atlas.setCompare('a', a);
  hooks.atlas.setCompare('b', b);
  hooks.openCompare();
}

function itemRow(it: CompareItem, _hooks: HumanUiHooks, go: () => void) {
  const s = trh();
  const atlas = _hooks.atlas;
  if (it.kind === 'country') {
    const pop = wb(atlas, it.c.a3, 'pop');
    return h(
      'button.atlas-row.hd-item',
      { style: '--cc:#9fb6d8', onclick: go },
      flagImg(it.c.a2, 'sm'),
      h('span.an', {}, placeName(it.c.name)),
      h('span.ak', {}, `${s.kindCountry} · ${regionLabel(it.c.subregion)}`),
      h('span.av.num', {}, pop ? fmtBig(pop[0], 1) : ''),
    );
  }
  const country = it.c.a3 ? atlas.byA3.get(it.c.a3) : null;
  return h(
    'button.atlas-row',
    { style: `--cc:${CITY_COLORS[cityKind(it.c)]}`, onclick: go },
    h('i'),
    h('span.an', {}, placeName(it.c.name)),
    h('span.ak', {}, [s.kindCity, country ? placeName(country.name) : null].filter(Boolean).join(' · ')),
    h('span.av.num', {}, fmtBig(it.c.pop, 1)),
  );
}

// ------------------------------------------------------------------ compare
export function compareDossier(hooks: HumanUiHooks, live: Live): HTMLElement {
  const s = trh();
  const atlas = hooks.atlas;
  void atlas.ensureWorldBank();
  const { mode, a, b } = atlas.compare;
  const root = h('div.human-dossier.hd-compare');
  root.append(h('p.title', {}, s.compareTitle), h('p.kicker', {}, s.compareKicker));

  const seg = h('div.hd-seg', { role: 'tablist' });
  for (const [m, label] of [
    ['country', s.modeCountries],
    ['city', s.modeCities],
  ] as const) {
    seg.append(h('button', { role: 'tab', 'aria-selected': String(m === mode), onclick: () => atlas.setCompareMode(m) }, label));
  }
  root.append(seg);

  const slot = (k: 'a' | 'b') => {
    const it = atlas.compare[k];
    const box = h(`div.hd-slot.${k}`);
    const tag = h('span.hd-slot-tag', {}, k === 'a' ? s.slotA : s.slotB);
    if (it) {
      box.append(
        tag,
        it.kind === 'country' ? flagImg(it.c.a2, 'sm') : h('i.hd-dot', { style: `--cc:${CITY_COLORS[cityKind(it.c)]}` }),
        h('span.hd-slot-name', {}, placeName(it.c.name)),
        h('button.gd-ctl', { title: s.clear, 'aria-label': s.clear, onclick: () => atlas.setCompare(k, null) }, svgIcon(ICONS.close, 12)),
      );
      return box;
    }
    const input = h('input.atlas-search', { type: 'search', placeholder: s.pickPh(mode), 'aria-label': s.pickPh(mode) }) as HTMLInputElement;
    const list = h('div.hd-suggest');
    input.addEventListener('input', () => {
      list.replaceChildren();
      for (const hit of atlas.search(input.value, 12).filter((x) => x.kind === mode).slice(0, 6)) {
        list.append(itemRow(hit, hooks, () => atlas.setCompare(k, hit)));
      }
    });
    box.append(tag, h('div.hd-slot-pick', {}, input, list));
    return box;
  };
  root.append(
    h(
      'div.hd-slots',
      {},
      slot('a'),
      h('button.hd-swap', { title: s.swap, 'aria-label': s.swap, onclick: () => atlas.swapCompare(), disabled: !(a || b) }, '⇅'),
      slot('b'),
    ),
  );
  if (!a || !b) {
    root.append(h('p.muted', { style: 'margin-top:10px' }, s.clickHint));
    return root;
  }

  const pa = itemPoint(a)!;
  const pb = itemPoint(b)!;
  const wa = atlas.weatherAt(pa.lat, pa.lon);
  const wbx = atlas.weatherAt(pb.lat, pb.lon);
  const dist = atlas.compareDistanceKm()!;

  const nameA = placeName(a.c.name);
  const nameB = placeName(b.c.name);
  const table = h('div.hd-table');
  table.append(h('div.hd-th', {}, s.rows), h('div.hd-th.a', {}, nameA), h('div.hd-th.b', {}, nameB));
  /** One row with an optional proportional bar pair. */
  const rowOf = (label: string, va: number | null, vb: number | null, fmt: (v: number) => string, sub?: string | null) => {
    const max = Math.max(Math.abs(va ?? 0), Math.abs(vb ?? 0)) || 1;
    const cell = (v: number | null, side: 'a' | 'b') =>
      h(`div.hd-td.${side}`, { style: `--w:${v != null ? ((Math.abs(v) / max) * 100).toFixed(1) : 0}%` }, h('span.num', {}, v != null ? fmt(v) : '—'), h('i.bar'));
    table.append(h('div.hd-tk', {}, label, sub ? h('small', {}, sub) : null), cell(va, 'a'), cell(vb, 'b'));
  };
  const textRow = (label: string, ta: string | Node, tb: string | Node) => table.append(h('div.hd-tk', {}, label), h('div.hd-td.a.txt', {}, ta), h('div.hd-td.b.txt', {}, tb));

  if (a.kind === 'country' && b.kind === 'country') {
    const g = (c: Country, k: WbKey) => wb(atlas, c.a3, k)?.[0] ?? null;
    const area = (c: Country) => c.areaKm2 ?? g(c, 'area');
    const dens = (c: Country) => g(c, 'dens') ?? (g(c, 'pop') != null && area(c) ? g(c, 'pop')! / area(c)! : null);
    rowOf(s.area, area(a.c), area(b.c), (v) => km2(v));
    rowOf(s.population, g(a.c, 'pop'), g(b.c, 'pop'), (v) => fmtBig(v));
    rowOf(s.density, dens(a.c), dens(b.c), (v) => `${nf1.format(v)}${s.perKm2}`);
    rowOf(s.gdp, g(a.c, 'gdp'), g(b.c, 'gdp'), (v) => usd(v));
    rowOf(s.gdpPc, g(a.c, 'gdpPc'), g(b.c, 'gdpPc'), (v) => `$${nf0.format(Math.round(v))}`);
    rowOf(s.life, g(a.c, 'life'), g(b.c, 'life'), (v) => `${fmtFixed(v, 1)}`);
    textRow(s.capital, a.c.capital ? placeName(a.c.capital as { en: string; az: string | null }) : '—', b.c.capital ? placeName(b.c.capital as { en: string; az: string | null }) : '—');
  } else if (a.kind === 'city' && b.kind === 'city') {
    const ca = a.c.a3 ? atlas.byA3.get(a.c.a3) : null;
    const cb = b.c.a3 ? atlas.byA3.get(b.c.a3) : null;
    rowOf(s.agglo, a.c.pop, b.c.pop, (v) => fmtBig(v));
    rowOf(s.urbanArea, a.c.areaKm2, b.c.areaKm2, (v) => km2(v));
    rowOf(s.urbanDens, a.c.areaKm2 ? a.c.pop / a.c.areaKm2 : null, b.c.areaKm2 ? b.c.pop / b.c.areaKm2 : null, (v) => `${nf0.format(Math.round(v))}${s.perKm2}`);
    rowOf(`${s.gdp}`, ca ? wb(atlas, ca.a3, 'gdp')?.[0] ?? null : null, cb ? wb(atlas, cb.a3, 'gdp')?.[0] ?? null : null, (v) => usd(v), ca && cb ? `${placeName(ca.name)} / ${placeName(cb.name)}` : null);
    rowOf(s.gdpPc, ca ? wb(atlas, ca.a3, 'gdpPc')?.[0] ?? null : null, cb ? wb(atlas, cb.a3, 'gdpPc')?.[0] ?? null : null, (v) => `$${nf0.format(Math.round(v))}`);
    textRow(s.kindCountry, ca ? placeName(ca.name) : '—', cb ? placeName(cb.name) : '—');
  }

  // time
  const tzOf = (it: CompareItem, w: PlaceWx) => (it.kind === 'city' ? it.c.tz : it.c.capital?.tz) ?? w.api?.current?.timezone ?? null;
  const tza = tzOf(a, wa);
  const tzb = tzOf(b, wbx);
  const ta = h('span.num', {}, clockIn(tza, wa.api?.current?.utcOffsetSec ?? null));
  const tb = h('span.num', {}, clockIn(tzb, wbx.api?.current?.utcOffsetSec ?? null));
  live(() => {
    ta.textContent = clockIn(tza, wa.api?.current?.utcOffsetSec ?? null);
    tb.textContent = clockIn(tzb, wbx.api?.current?.utcOffsetSec ?? null);
  });
  textRow(s.localTime, ta, tb);
  const offA = tza ? tzOffsetMin(tza) : wa.api?.current ? wa.api.current.utcOffsetSec / 60 : null;
  const offB = tzb ? tzOffsetMin(tzb) : wbx.api?.current ? wbx.api.current.utcOffsetSec / 60 : null;

  // climate
  rowOf(s.tempNow, wa.api?.current?.temperatureC ?? null, wbx.api?.current?.temperatureC ?? null, (v) => `${fmtFixed(v, 1)}°C`);
  rowOf(s.climateMean, wa.api?.normals?.annualTempC ?? null, wbx.api?.normals?.annualTempC ?? null, (v) => `${fmtFixed(v, 1)}°C`, 'ERA5 2015–2024');
  rowOf(s.annualPrecip, wa.api?.normals?.annualPrecipMm ?? null, wbx.api?.normals?.annualPrecipMm ?? null, (v) => `${nf0.format(Math.round(v))} mm`);
  root.append(table);
  // Say why a climate row shows "—" instead of leaving an unexplained gap.
  const whyA = normalsWhy(wa);
  const whyB = normalsWhy(wbx);
  if (whyA || whyB) {
    const who = whyA && whyB ? `${nameA}, ${nameB}` : whyA ? nameA : nameB;
    root.append(h('p.muted.hd-why', { title: [wa.api?.errors?.normals ?? wa.error, wbx.api?.errors?.normals ?? wbx.error].filter(Boolean).join(' | ') }, `— ${normalsMissingTitle()} (${who}): ${whyA ?? whyB}`));
  }

  // headline numbers
  let diffTxt = '—';
  if (offA != null && offB != null) {
    const d = offA - offB;
    diffTxt = d === 0 ? s.sameTime : d > 0 ? s.ahead(hm(d), nameA, nameB) : s.ahead(hm(-d), nameB, nameA);
  }
  root.append(
    h(
      'div.clim-grid.hd-headline',
      {},
      stat(s.distance, `${nf0.format(Math.round(dist))} km`, s.flightKm(hm((dist / 850) * 60))),
      stat(s.timeDiff, offA != null && offB != null ? `${offA - offB >= 0 ? '+' : '−'}${hm(offA - offB)}` : '—', diffTxt),
    ),
    h('p.muted.physio-note', {}, s.distanceNote),
  );
  if (wa.status === 'loading' || wbx.status === 'loading') root.append(h('p.muted', {}, s.wxLoading));
  if (wa.status === 'error' || wbx.status === 'error') root.append(h('div.error-box', {}, `${s.wxError}: ${wa.error ?? wbx.error}`));
  if (atlas.wbStatus === 'error') root.append(h('div.error-box', {}, `${s.rankError}: ${atlas.wbError}`));
  root.append(
    h('p.muted.physio-note', {}, `${s.sourceCountry}`),
    h(
      'div.actions',
      {},
      h(
        'button.btn',
        {
          onclick: () => hooks.frameCompare(),
        },
        s.flyTo,
      ),
    ),
  );
  return root;
}

/** Why a place has no ERA5 normals (null while loading or when they are there). */
function normalsWhy(w: PlaceWx): string | null {
  if (w.status === 'error') return upstreamReason(w.codes?.normals, 'normals', w.retryAt?.normals);
  if (w.status === 'ready' && !w.api?.normals && w.api?.codes?.normals) return upstreamReason(w.api.codes.normals, 'normals', w.api.retryAt?.normals);
  return null;
}
