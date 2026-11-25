import { getLang } from './i18n';

export const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export const nf1 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const MONTHS_AZ = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avq', 'sen', 'okt', 'noy', 'dek'];
const WEEKDAYS_AZ = ['B.', 'B.e.', 'Ç.a.', 'Ç.', 'C.a.', 'C.', 'Ş.'];

export function ago(ms: number, now = Date.now()) {
  const az = getLang() === 'az';
  const s = Math.round((now - ms) / 1000);
  if (s < 0) return az ? `${dur(-s * 1000)} sonra` : `in ${dur(-s * 1000)}`;
  if (s < 45) return az ? 'indicə' : 'just now';
  if (s < 90) return az ? '1 dəq əvvəl' : '1 min ago';
  const m = Math.round(s / 60);
  if (m < 60) return az ? `${m} dəq əvvəl` : `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return az ? `${h} saat ${m % 60 ? `${m % 60} dəq ` : ''}əvvəl` : `${h} h ${m % 60 ? `${m % 60} min ` : ''}ago`;
  const d = Math.floor(h / 24);
  return az ? `${d} gün ${h % 24 ? `${h % 24} saat ` : ''}əvvəl` : `${d} d ${h % 24 ? `${h % 24} h ` : ''}ago`;
}

export function dur(ms: number) {
  const az = getLang() === 'az';
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (az) {
    if (d > 0) return `${d} gün ${h} saat`;
    if (h > 0) return `${h} saat ${m} dəq`;
    return `${m} dəq`;
  }
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}

/** T−dd:hh:mm:ss style countdown. */
export function countdown(ms: number) {
  const neg = ms < 0;
  let s = Math.floor(Math.abs(ms) / 1000);
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  const p = (n: number) => String(n).padStart(2, '0');
  const dayUnit = getLang() === 'az' ? 'g' : 'd';
  return `T${neg ? '+' : '−'}${d > 0 ? `${d}${dayUnit} ` : ''}${p(h)}:${p(m)}:${p(s)}`;
}

export function utcClock(ms: number) {
  const d = new Date(ms);
  return d.toISOString().slice(11, 19);
}

// Intl formatters are expensive to build: toLocaleDateString(…, options) builds one per call.
const EN_DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const EN_SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const EN_WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });

export function utcDate(ms: number) {
  const d = new Date(ms);
  if (getLang() === 'az') return `${d.getUTCDate()} ${MONTHS_AZ[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return EN_DATE.format(d);
}

export function utcShortDate(ms: number) {
  const d = new Date(ms);
  if (getLang() === 'az') return `${d.getUTCDate()} ${MONTHS_AZ[d.getUTCMonth()]}`;
  return EN_SHORT.format(d);
}

export function utcWeekdayDay(ms: number) {
  const d = new Date(ms);
  if (getLang() === 'az') return `${WEEKDAYS_AZ[d.getUTCDay()]} ${d.getUTCDate()}`;
  return EN_WEEKDAY.format(d);
}

export function utcStamp(ms: number) {
  const d = new Date(ms);
  return `${utcShortDate(ms)}, ${d.toISOString().slice(11, 16)} UTC`;
}

export function latLon(lat: number, lon: number) {
  const az = getLang() === 'az';
  const ns = lat >= 0 ? (az ? 'Şm' : 'N') : az ? 'C' : 'S';
  const ew = lon >= 0 ? (az ? 'Şq' : 'E') : az ? 'Q' : 'W';
  const a = `${Math.abs(lat).toFixed(2)}° ${ns}`;
  const b = `${Math.abs(lon).toFixed(2)}° ${ew}`;
  return `${a}, ${b}`;
}

/** GOES 0.1–0.8 nm flux (W/m²) → flare class string, e.g. 3.2e-6 → "C3.2". */
export function flareClass(flux: number) {
  if (!(flux > 0)) return '—';
  const classes: [string, number][] = [
    ['X', 1e-4],
    ['M', 1e-5],
    ['C', 1e-6],
    ['B', 1e-7],
    ['A', 1e-8],
  ];
  for (const [c, base] of classes) if (flux >= base) return `${c}${(flux / base).toFixed(1)}`;
  return `A${(flux / 1e-8).toFixed(1)}`;
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
