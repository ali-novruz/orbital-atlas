/** Dossiers and the briefing block for the near-space scene (asteroid flybys, L1/L2, SOHO/DSCOVR). */
import { feeds } from '../data/feeds';
import { CRAFT_COLOR, type CislunarLayer, type CraftEntry, type FlybyEntry, type LPointId } from '../space/cislunar';
import { AU, diameterRangeM, EARTH_R_KM, hermiteKm, LD_KM } from '../space/ephem';
import { h } from './dom';
import { ago, fmtDateTime, fmtFixed, fmtShortDate, nf0, nf1, nf2 } from './format';
import { trd } from './i18n-deep';
import { tr } from './i18n';

type Live = (fn: () => void) => void;
const ldOf = (km: number) => km / LD_KM;
const fmtKm = (km: number) => `${nf0.format(km)} km`;
const fmtLd = (ld: number) => `${ld < 10 ? nf2.format(ld) : nf1.format(ld)} LD`;
const fmtM = (m: number) => (m >= 1000 ? `${nf1.format(m / 1000)} km` : `${nf0.format(m)} m`);

export interface DeepHooks {
  now(): number;
  selectFlyby(des: string): void;
  selectCraft(id: 'soho' | 'dscovr' | 'jwst'): void;
  selectL(id: LPointId): void;
  overview(): void;
}

function sizeText(e: FlybyEntry) {
  const d = trd();
  if (e.f.diameter) return { v: fmtM(e.f.diameter * 1000), note: d.diameterMeasured };
  if (e.f.h == null) return { v: '—', note: '' };
  const [lo, hi] = diameterRangeM(e.f.h);
  return { v: `${fmtM(lo)} – ${fmtM(hi)}`, note: d.diameterFromH(fmtFixed(e.f.h, 1)) };
}

const _pv = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

export function flybyDossier(e: FlybyEntry, hooks: DeepHooks, live: Live) {
  const d = trd();
  const f = e.f;
  const wrap = h('div');
  const caKm = f.distAu * AU;
  wrap.append(
    h('p.title', {}, f.name),
    h('p.kicker', {}, h('span', { style: `color:#${e.color.getHexString()}` }, '● '), d.flybyKicker(f.orbitId)),
    h('h2', { style: 'margin:14px 0 4px' }, d.caTitle),
    h(
      'div.row',
      {},
      h('div.big.num', {}, nf2.format(ldOf(caKm)), h('small', {}, 'LD')),
      h('div.big.num', { style: 'text-align:right' }, nf0.format(caKm), h('small', {}, 'km')),
    ),
  );
  const when = h('span');
  const nowD = h('span');
  const nowV = h('span');
  const size = sizeText(e);
  const dl = h('dl.dl.num');
  dl.append(
    h('dt', {}, d.caTime),
    h('dd', {}, fmtDateTime(f.ca), h('div.muted', { style: 'font-size:11.5px' }, when)),
    h('dt', {}, d.caSigma),
    h('dd', {}, f.caSigma),
    h('dt', {}, d.caWindow),
    h('dd', {}, `${fmtLd(ldOf(f.distMinAu * AU))} – ${fmtLd(ldOf(f.distMaxAu * AU))}`),
    h('dt', {}, d.vRel),
    h('dd', {}, `${nf2.format(f.vRel)} km/s`),
    h('dt', {}, d.vInf),
    h('dd', {}, `${nf2.format(f.vInf)} km/s`),
    h('dt', {}, d.diameter),
    h('dd', {}, size.v, size.note ? h('div.muted', { style: 'font-size:11.5px' }, size.note) : ''),
    h('dt', {}, d.absMag),
    h('dd', {}, f.h != null ? fmtFixed(f.h, 2) : '—'),
    h('dt', {}, d.nowDistance),
    h('dd', {}, nowD),
    h('dt', {}, d.nowSpeed),
    h('dd', {}, nowV),
  );
  live(() => {
    const now = hooks.now();
    when.textContent = f.ca > now ? d.caFuture(ago(f.ca, now).replace(/^in /, '')) : d.caPast(ago(f.ca, now));
    const k = e.track ? hermiteKm(e.track, now, _pv) : null;
    if (k) {
      const r = Math.hypot(k.x, k.y, k.z);
      nowD.textContent = `${fmtKm(r)} · ${fmtLd(ldOf(r))}`;
      nowV.textContent = `${nf2.format(Math.hypot(k.vx, k.vy, k.vz))} km/s`;
    } else {
      nowD.textContent = nowV.textContent = d.noPosition;
    }
  });
  wrap.append(
    dl,
    h('p.muted', { style: 'font-size:11.5px;margin-top:12px' }, e.track ? d.trackFrom : d.trackError(f.error ?? '—')),
    h('p.muted', { style: 'font-size:11.5px;margin-top:4px' }, d.flybyFoot),
  );
  return wrap;
}

export function lpointDossier(id: LPointId, layer: CislunarLayer, hooks: DeepHooks, live: Live) {
  const d = trd();
  const p = id === 'L1' ? layer.l1 : layer.l2;
  const wrap = h('div');
  wrap.append(h('p.title', {}, id === 'L1' ? d.l1Title : d.l2Title), h('p.kicker', {}, d.lKicker));
  const big = h('div.big.num');
  const bigLd = h('div.big.num', { style: 'text-align:right' });
  wrap.append(h('div.row', {}, big, bigLd));
  live(() => {
    big.replaceChildren(nf0.format(p.km), h('small', {}, 'km'));
    bigLd.replaceChildren(nf2.format(ldOf(p.km)), h('small', {}, 'LD'));
  });
  wrap.append(h('p.muted', { style: 'font-size:11.5px;margin:6px 0 12px' }, d.lFromEmb), h('h2', { style: 'margin:6px 0 4px' }, d.lResidents));
  const ul = h('ul.list');
  for (const c of layer.crafts.filter((x) => x.c.point === id)) {
    const dist = h('span.num');
    ul.append(
      h(
        'li',
        {},
        h(
          'button',
          { style: 'display:grid;grid-template-columns:1fr auto;width:100%;text-align:left;padding:7px 0;gap:2px 10px', onclick: () => hooks.selectCraft(c.c.id) },
          h('span', {}, h('span', { style: `color:${CRAFT_COLOR[c.c.id]}` }, '◆ '), d.craftTitle[c.c.id]),
          dist,
        ),
      ),
    );
    live(() => {
      dist.textContent = c.live ? fmtKm(c.local.distanceTo(p.local) * EARTH_R_KM) : c.c.track ? '—' : tr().metaUnavailable;
    });
  }
  wrap.append(ul);
  if (id === 'L2') wrap.append(h('button.btn', { style: 'margin-top:10px', onclick: () => hooks.selectCraft('jwst') }, d.flyToJwst));
  wrap.append(h('p.muted', { style: 'font-size:11.5px;margin-top:12px' }, id === 'L1' ? d.l1Foot : d.l2Foot));
  return wrap;
}

export function probeDossier(c: CraftEntry, layer: CislunarLayer, hooks: DeepHooks, live: Live) {
  const d = trd();
  const id = c.c.id;
  const wrap = h('div');
  wrap.append(h('p.title', {}, d.craftTitle[id]), h('p.kicker', {}, h('span', { style: `color:${CRAFT_COLOR[id]}` }, '◆ '), d.craftKicker[id]));
  const fromE = h('span');
  const fromL = h('span');
  const spd = h('span');
  const status = h('p.muted', { style: 'font-size:11.5px;margin-top:8px' });
  const L = c.c.point === 'L1' ? layer.l1 : layer.l2;
  const dl = h('dl.dl.num');
  dl.append(
    h('dt', {}, trd().lDistance),
    h('dd', {}, fromE),
    h('dt', {}, d.craftFromL(c.c.point)),
    h('dd', {}, fromL),
    h('dt', {}, d.nowSpeed),
    h('dd', {}, spd),
    h('dt', {}, d.coverage),
    h('dd', {}, c.c.coverage ? `${fmtShortDate(c.c.coverage[0])} – ${fmtShortDate(c.c.coverage[1])}` : '—'),
  );
  live(() => {
    const now = hooks.now();
    const k = c.c.track ? hermiteKm(c.c.track, now, _pv) : null;
    if (k) {
      const r = Math.hypot(k.x, k.y, k.z);
      fromE.textContent = `${fmtKm(r)} · ${fmtLd(ldOf(r))}`;
      fromL.textContent = fmtKm(c.local.distanceTo(L.local) * EARTH_R_KM);
      spd.textContent = `${nf2.format(Math.hypot(k.vx, k.vy, k.vz))} km/s`;
      status.textContent = '';
    } else {
      fromE.textContent = fromL.textContent = spd.textContent = '—';
      status.textContent = c.c.coverage
        ? d.outsideCoverage(fmtShortDate(c.c.coverage[0]), fmtShortDate(c.c.coverage[1]))
        : (c.c.error ?? '—');
    }
  });
  wrap.append(h('div.row', { style: 'gap:8px;margin:10px 0' }, h('button.btn', { onclick: () => hooks.selectL(c.c.point) }, c.c.point)), dl, status);
  if (c.c.note) wrap.append(h('p.muted', { style: 'font-size:11px;margin-top:4px' }, `JPL Horizons: ${c.c.note}`));
  wrap.append(h('p.muted', { style: 'font-size:11.5px;margin-top:8px' }, d.pathFrame));
  wrap.append(h('p.muted', { style: 'font-size:11.5px;margin-top:12px' }, d.craftFoot[id]));
  return wrap;
}

/** "This week's flybys" block for the Now tab: rows open the asteroid in 3D. */
export function weekSection(layer: CislunarLayer, hooks: DeepHooks, state: { all: boolean }, rerender: () => void) {
  const d = trd();
  const sec = h('section');
  sec.append(h('h2', { style: 'margin:0 0 2px' }, d.weekTitle));
  const data = feeds.flybys.data;
  if (!data) {
    const err = feeds.flybys.status.error;
    sec.append(h('p.muted', {}, err ? `${tr().metaUnavailable}: ${err}` : d.weekLoading));
    return sec;
  }
  sec.append(h('p.muted', { style: 'margin:0 0 6px;font-size:11.5px' }, d.weekKicker(data.objects.length)));
  const now = hooks.now();
  const rows = layer.flybys.slice(); // sorted by closest approach distance
  const shown = state.all ? rows : rows.slice(0, 6);
  const ul = h('ul.list');
  for (const e of shown) {
    const f = e.f;
    const size = f.diameter ? fmtM(f.diameter * 1000) : f.h != null ? `~${fmtM(diameterRangeM(f.h)[0])}–${fmtM(diameterRangeM(f.h)[1])}` : '';
    ul.append(
      h(
        'li',
        {},
        h(
          'button',
          {
            style: 'display:grid;grid-template-columns:1fr auto;width:100%;text-align:left;padding:7px 0;gap:2px 10px',
            onclick: () => hooks.selectFlyby(f.des),
            title: f.error ?? '',
          },
          h('span', {}, h('span', { style: `color:#${e.color.getHexString()}` }, '● '), f.name),
          h('span.num', {}, fmtLd(ldOf(f.distAu * AU))),
          h(
            'span.l2.num',
            { style: 'grid-column:1/-1;color:var(--ink-3);font-size:12px' },
            `${fmtDateTime(f.ca)} · ${f.ca > now ? d.flybySoon : d.flybyPassed} · ${nf1.format(f.vRel)} km/s${size ? ` · ${size}` : ''}`,
          ),
        ),
      ),
    );
  }
  sec.append(ul);
  const row = h('div.row', { style: 'gap:8px;margin-top:8px' }, h('button.btn', { onclick: () => hooks.overview() }, d.weekShowIn3d));
  if (rows.length > 6) {
    row.append(
      h(
        'button.btn',
        {
          onclick: () => {
            state.all = !state.all;
            rerender();
          },
        },
        state.all ? d.weekLess : d.weekAll(rows.length),
      ),
    );
  }
  sec.append(row);
  return sec;
}
