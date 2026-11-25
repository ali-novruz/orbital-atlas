/** Small canvas charts for the space-weather panel. Crisp at any DPR, drawn from real series only. */
import { tr } from './i18n';

function setup(canvas: HTMLCanvasElement) {
  const dpr = Math.min(devicePixelRatio, 2);
  const w = canvas.clientWidth || 320;
  const hgt = canvas.clientHeight || 86;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(hgt * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, hgt);
  ctx.font = '9.5px "IBM Plex Mono", ui-monospace, monospace';
  return { ctx, w, h: hgt };
}

const parseT = (t: string) => Date.parse(t.endsWith('Z') ? t : t + 'Z');

/** GOES X-ray flux, log scale with flare-class bands. */
export function drawXray(canvas: HTMLCanvasElement, rows: { t: string; flux: number }[]) {
  const { ctx, w, h } = setup(canvas);
  if (!rows.length) return;
  const t0 = parseT(rows[0].t);
  const t1 = parseT(rows[rows.length - 1].t);
  const lo = -8.5;
  const hi = -3.5;
  const y = (f: number) => h - 12 - ((Math.log10(Math.max(f, 1e-9)) - lo) / (hi - lo)) * (h - 18);
  const bands: [string, number][] = [['A', -8], ['B', -7], ['C', -6], ['M', -5], ['X', -4]];
  ctx.strokeStyle = 'rgba(170,196,232,0.10)';
  ctx.fillStyle = 'rgba(163,176,194,0.6)';
  for (const [c, e] of bands) {
    const yy = y(10 ** e);
    ctx.beginPath();
    ctx.moveTo(14, yy);
    ctx.lineTo(w, yy);
    ctx.stroke();
    ctx.fillText(c, 2, yy + 3);
  }
  const grad = ctx.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0, '#f2b45a');
  grad.addColorStop(0.6, '#ff6a3d');
  grad.addColorStop(1, '#ff3d6e');
  ctx.strokeStyle = grad;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  rows.forEach((r, i) => {
    const x = 16 + ((parseT(r.t) - t0) / Math.max(t1 - t0, 1)) * (w - 18);
    const yy = y(r.flux);
    if (i === 0) ctx.moveTo(x, yy);
    else ctx.lineTo(x, yy);
  });
  ctx.stroke();
  const s = tr();
  ctx.fillStyle = 'rgba(107,122,144,0.9)';
  ctx.fillText(s.chart24hAgo, 16, h - 1);
  ctx.textAlign = 'right';
  ctx.fillText(s.chartNow, w - 2, h - 1);
}

/** Kp bars (3-hourly), coloured by NOAA G-scale thresholds. */
export function drawKp(canvas: HTMLCanvasElement, rows: { time_tag: string; Kp: number }[]) {
  const { ctx, w, h } = setup(canvas);
  if (!rows.length) return;
  const n = rows.length;
  const bw = (w - 16) / n;
  ctx.strokeStyle = 'rgba(170,196,232,0.10)';
  ctx.fillStyle = 'rgba(163,176,194,0.6)';
  for (const k of [3, 5, 7, 9]) {
    const yy = h - 12 - (k / 9) * (h - 18);
    ctx.beginPath();
    ctx.moveTo(14, yy);
    ctx.lineTo(w, yy);
    ctx.stroke();
    ctx.fillText(String(k), 2, yy + 3);
  }
  rows.forEach((r, i) => {
    const k = r.Kp;
    const bh = Math.max(1, (k / 9) * (h - 18));
    ctx.fillStyle = k >= 7 ? '#ff3d6e' : k >= 5 ? '#ff6a3d' : k >= 4 ? '#f2b45a' : '#6ff0a8';
    ctx.globalAlpha = i === n - 1 ? 1 : 0.75;
    ctx.fillRect(16 + i * bw + 0.5, h - 12 - bh, Math.max(1, bw - 1.5), bh);
  });
  const s = tr();
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(107,122,144,0.9)';
  ctx.fillText(s.chart7Days, 16, h - 1);
  ctx.textAlign = 'right';
  ctx.fillText(s.chartNow, w - 2, h - 1);
}

/** Generic sparkline with an optional zero line (for Bz). */
export function drawSpark(
  canvas: HTMLCanvasElement,
  rows: { t: string; v: number }[],
  color: string,
  opts: { zero?: boolean; unit?: string } = {},
) {
  const { ctx, w, h } = setup(canvas);
  const pts = rows.filter((r) => r.v != null && isFinite(r.v)).sort((a, b) => parseT(a.t) - parseT(b.t));
  if (pts.length < 2) return;
  const t0 = parseT(pts[0].t);
  const t1 = parseT(pts[pts.length - 1].t);
  let lo = Math.min(...pts.map((p) => p.v));
  let hi = Math.max(...pts.map((p) => p.v));
  if (opts.zero) {
    const m = Math.max(Math.abs(lo), Math.abs(hi), 1);
    lo = -m;
    hi = m;
  }
  if (hi - lo < 1e-6) hi = lo + 1;
  const pad = (hi - lo) * 0.1;
  lo -= pad;
  hi += pad;
  const X = (t: number) => 2 + ((t - t0) / Math.max(t1 - t0, 1)) * (w - 4);
  const Y = (v: number) => h - 12 - ((v - lo) / (hi - lo)) * (h - 16);
  if (opts.zero) {
    ctx.strokeStyle = 'rgba(170,196,232,0.18)';
    ctx.beginPath();
    ctx.moveTo(0, Y(0));
    ctx.lineTo(w, Y(0));
    ctx.stroke();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(X(parseT(p.t)), Y(p.v)) : ctx.moveTo(X(parseT(p.t)), Y(p.v))));
  ctx.stroke();
  const s = tr();
  ctx.fillStyle = 'rgba(107,122,144,0.9)';
  ctx.fillText(s.chart6hAgo, 2, h - 1);
  ctx.textAlign = 'right';
  ctx.fillText(s.chartNow, w - 2, h - 1);
}
