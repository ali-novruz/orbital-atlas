/**
 * Seven-day timeline: every earthquake as a tick (height = magnitude, colour = age), upcoming launches,
 * the wall-clock "now" and the simulated-time cursor. Drag to scrub time; quakes replay on the globe.
 */
import { clock } from '../core/clock';
import { feeds, type Launch, type Quake } from '../data/feeds';
import { h } from './dom';
import { fmtDateTime, fmtFixed, fmtWeekdayDay, nf0 } from './format';
import { getLang, onLangChange, tr } from './i18n';

const DAY = 86400_000;
const BACK = 7 * DAY;
const AHEAD = 2 * DAY;

const WARP_RATES = [0, 1, 60, 600, 3600] as const;

function warpLabel(rate: number) {
  const s = tr();
  if (rate === 0) return s.warpPause;
  if (rate === 3600) return s.warp1hPerSec;
  return `${rate}×`;
}

export class Timeline {
  el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private lbl: HTMLElement;
  /** Free space in the header (the app puts the news ticker here). */
  slot = h('span.spacer');
  private liveBtn: HTMLButtonElement;
  private warpEl: HTMLElement;
  private warpBtns: HTMLButtonElement[] = [];
  quakes: Quake[] = [];
  launches: Launch[] = [];
  onScrub: () => void = () => {};
  onHoverQuake: (q: Quake | null) => void = () => {};
  onPickQuake: (q: Quake) => void = () => {};
  private hoverQ: Quake | null = null;
  private dragging = false;
  /** Inputs of the last drawn frame: the canvas is only repainted when one of them changes (it ran every frame). */
  private lastSig = '';
  private lastQuakes: Quake[] | null = null;
  private lastLaunches: Launch[] | null = null;
  /** Canvas CSS size, kept by a ResizeObserver: reading clientWidth in draw() forced a layout every frame. */
  private cw = 0;
  private ch = 0;

  constructor() {
    this.canvas = h('canvas') as HTMLCanvasElement;
    new ResizeObserver(() => {
      this.cw = this.canvas.clientWidth;
      this.ch = this.canvas.clientHeight;
    }).observe(this.canvas);
    this.lbl = h('span.lbl.num');
    this.liveBtn = h('button.tl-live', { onclick: () => clock.goLive() }) as HTMLButtonElement;
    this.warpEl = h('div.warp', { role: 'group' });
    for (const rate of WARP_RATES) {
      const b = h('button', { onclick: () => clock.setRate(rate), 'aria-pressed': 'false' }) as HTMLButtonElement;
      b.dataset.rate = String(rate);
      this.warpBtns.push(b);
      this.warpEl.append(b);
    }
    this.el = h(
      'div.timeline.glass',
      {},
      h('div.tl-head', {}, this.lbl, this.slot, this.warpEl, this.liveBtn),
      h('div.tl-canvas-wrap', {}, this.canvas),
    );
    this.applyLocale();
    onLangChange(() => this.applyLocale());
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.canvas.setPointerCapture(e.pointerId);
      if (this.hoverQ) {
        this.onPickQuake(this.hoverQ);
        this.dragging = false;
        return;
      }
      this.scrubTo(e.offsetX);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.dragging) this.scrubTo(e.offsetX);
      else this.hover(e.offsetX, e.offsetY);
    });
    this.canvas.addEventListener('pointerup', () => (this.dragging = false));
    this.canvas.addEventListener('pointerleave', () => {
      this.hoverQ = null;
      this.onHoverQuake(null);
    });
    clock.on(() => this.syncButtons());
    this.syncButtons();
  }

  private applyLocale() {
    const s = tr();
    this.canvas.setAttribute('aria-label', s.timelineAria);
    this.liveBtn.textContent = s.statusLive;
    this.liveBtn.title = s.timelineLiveTitle;
    this.warpEl.setAttribute('aria-label', s.timeSpeedAria);
    for (const b of this.warpBtns) {
      const rate = Number(b.dataset.rate);
      const label = warpLabel(rate);
      b.textContent = label;
      b.title = rate === 0 ? s.warpPauseTitle : s.warpRunAtTitle(label);
    }
  }

  private range() {
    const now = Date.now();
    return { t0: now - BACK, t1: now + AHEAD };
  }

  private xOf(t: number, w: number) {
    const { t0, t1 } = this.range();
    return 8 + ((t - t0) / (t1 - t0)) * (w - 16);
  }

  private tOf(x: number, w: number) {
    const { t0, t1 } = this.range();
    return t0 + ((x - 8) / (w - 16)) * (t1 - t0);
  }

  private scrubTo(x: number) {
    const w = this.canvas.clientWidth;
    const { t0, t1 } = this.range();
    const t = Math.min(Math.max(this.tOf(x, w), t0), t1);
    clock.jumpTo(t);
    this.onScrub();
  }

  private hover(x: number, y: number) {
    const w = this.canvas.clientWidth;
    const hh = this.canvas.clientHeight;
    let best: Quake | null = null;
    let bd = 6;
    for (const q of this.quakes) {
      const qx = this.xOf(q.time, w);
      const top = hh - 14 - this.tickH(q.mag, hh);
      if (y < top - 4) continue;
      const d = Math.abs(qx - x);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    if (best !== this.hoverQ) {
      this.hoverQ = best;
      this.onHoverQuake(best);
      this.canvas.style.cursor = best ? 'pointer' : 'ew-resize';
    }
  }

  private tickH(mag: number, hh: number) {
    return Math.max(2, ((mag - 2.3) / 5.5) * (hh - 22));
  }

  private syncButtons() {
    const r = clock.rate;
    for (const b of this.warpBtns) b.setAttribute('aria-pressed', String(Number(b.dataset.rate) === r));
    this.liveBtn.disabled = clock.live;
  }

  draw() {
    const c = this.canvas;
    const dpr = Math.min(devicePixelRatio, 2);
    const w = this.cw;
    const hh = this.ch;
    if (!w || !hh) return;
    const now = Date.now();
    const sim = clock.now();
    // Half-pixel steps of the moving "now" line and sim cursor, plus everything else the paint depends on.
    const hpx = (2 * (w - 16)) / (BACK + AHEAD);
    const sig = [w, hh, dpr, getLang(), clock.live, clock.rate, Math.round(now * hpx), Math.round(sim * hpx), Math.floor(sim / 60_000), this.hoverQ?.id ?? '', this.quakes.length, this.launches.length, feeds.quakes.data ? 1 : 0].join('|');
    if (sig === this.lastSig && this.quakes === this.lastQuakes && this.launches === this.lastLaunches) return;
    this.lastSig = sig;
    this.lastQuakes = this.quakes;
    this.lastLaunches = this.launches;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hh * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(hh * dpr);
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hh);
    ctx.font = '10px "IBM Plex Mono", ui-monospace, monospace';
    const base = hh - 14;

    // Day grid (UTC midnights)
    const { t0, t1 } = this.range();
    const firstDay = Math.ceil(t0 / DAY) * DAY;
    let lastLabelRight = -Infinity;
    for (let d = firstDay; d <= t1; d += DAY) {
      const x = this.xOf(d, w);
      ctx.strokeStyle = 'rgba(214,224,240,0.08)';
      ctx.beginPath();
      ctx.moveTo(x, 2);
      ctx.lineTo(x, base);
      ctx.stroke();
      const label = fmtWeekdayDay(d);
      const tw = ctx.measureText(label).width;
      const lx = x + 4;
      if (lx >= lastLabelRight + 10 && lx + tw <= w - 4) {
        ctx.fillStyle = 'rgba(130,145,166,0.9)';
        ctx.fillText(label, lx, hh - 2);
        lastLabelRight = lx + tw;
      }
    }
    // Baseline
    ctx.strokeStyle = 'rgba(214,224,240,0.20)';
    ctx.beginPath();
    ctx.moveTo(8, base + 0.5);
    ctx.lineTo(w - 8, base + 0.5);
    ctx.stroke();

    // Quakes
    for (const q of this.quakes) {
      const x = this.xOf(q.time, w);
      const th = this.tickH(q.mag, hh);
      const ageH = (sim - q.time) / 3.6e6;
      const future = ageH < 0;
      let col = ageH < 3 ? '#f4e6c8' : ageH < 72 ? '#e27b4b' : '#c94a36';
      if (future) col = 'rgba(154,165,180,0.24)';
      ctx.strokeStyle = col;
      ctx.globalAlpha = future ? 1 : q.mag >= 5 ? 1 : 0.65;
      ctx.lineWidth = q === this.hoverQ ? 2.2 : q.mag >= 6 ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(x, base);
      ctx.lineTo(x, base - th);
      ctx.stroke();
      if (q.mag >= 6 && !future) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(x, base - th, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;

    // Launches (future NETs)
    for (const l of this.launches) {
      const t = Date.parse(l.net);
      if (t < t0 || t > t1) continue;
      const x = this.xOf(t, w);
      ctx.fillStyle = '#e0a64b';
      ctx.beginPath();
      ctx.moveTo(x, base - 9);
      ctx.lineTo(x - 3.5, base - 2);
      ctx.lineTo(x + 3.5, base - 2);
      ctx.closePath();
      ctx.fill();
    }

    // Wall-clock now
    const xn = this.xOf(now, w);
    ctx.strokeStyle = 'rgba(224,166,75,0.5)';
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(xn, 0);
    ctx.lineTo(xn, base);
    ctx.stroke();
    ctx.setLineDash([]);

    // Sim cursor
    const xs = Math.min(Math.max(this.xOf(sim, w), 8), w - 8);
    ctx.strokeStyle = clock.live ? '#e0a64b' : '#eceff4';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(xs, 0);
    ctx.lineTo(xs, base);
    ctx.stroke();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.arc(xs, base, 3, 0, Math.PI * 2);
    ctx.fill();

    // Header label
    const s = tr();
    const q = this.hoverQ;
    let text: string;
    if (q) {
      text = `M${fmtFixed(q.mag, 1)} · ${q.place ?? s.unknownLocation} · ${fmtDateTime(q.time)}`;
    } else if (clock.live) {
      // No feed data is not "0 earthquakes".
      text = s.timelineLiveSummary(feeds.quakes.data ? nf0.format(this.quakes.length) : '—');
    } else {
      const off = sim - now;
      const sign = off < 0 ? '−' : '+';
      const hrs = Math.abs(off) / 3.6e6;
      const rel = hrs < 48 ? s.timelineUnitH(fmtFixed(hrs, 1)) : s.timelineUnitD(fmtFixed(hrs / 24, 1));
      text = s.timelineOffsetLabel(fmtDateTime(sim), sign, rel, clock.rate);
    }
    if (this.lbl.textContent !== text) this.lbl.textContent = text;
    this.syncButtons();
  }
}
