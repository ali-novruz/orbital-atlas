import { getLang } from './i18n';

/**
 * Locale-aware number display.
 * EN: "12,345.6" · AZ: "12 345,6" — decimal comma, thousands separator NO-BREAK SPACE (U+00A0).
 * U+00A0 rather than the narrow U+202F: IBM Plex Sans/Mono and Source Serif 4 (the bundled fonts) have no
 * U+202F glyph, so it would fall back to a system font mid-number.
 */
export const AZ_GROUP = ' ';

/** Re-punctuate an en-US formatted number for Azerbaijani: "," → NBSP, "." → ",". */
function azPunct(s: string) {
  return s.replace(/[,.]/g, (c) => (c === ',' ? AZ_GROUP : ','));
}

/** Drop-in replacement for an Intl.NumberFormat whose output follows the current UI language. */
export interface LocalNumberFormat {
  format(n: number | bigint): string;
}

function localNF(opts: Intl.NumberFormatOptions): LocalNumberFormat {
  const en = new Intl.NumberFormat('en-US', opts);
  return {
    format(n) {
      const s = en.format(n);
      return getLang() === 'az' ? azPunct(s) : s;
    },
  };
}

export const nf0 = localNF({ maximumFractionDigits: 0 });
export const nf1 = localNF({ minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const nf2 = localNF({ minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** `n.toFixed(digits)` for display: no grouping, decimal comma in AZ ("3,5"), point in EN ("3.5"). */
export function fmtFixed(n: number, digits: number) {
  const s = n.toFixed(digits);
  return getLang() === 'az' ? s.replace('.', ',') : s;
}

/** `n.toFixed(digits)` with an explicit sign ("+1.5" / "−0.3", U+2212 minus), decimal comma in AZ. */
export function fmtSigned(n: number, digits: number) {
  const s = fmtFixed(Math.abs(n), digits);
  return `${n < 0 ? '−' : '+'}${s}`;
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_AZ = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avq', 'sen', 'okt', 'noy', 'dek'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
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

/*
 * Dates — one standard, always UTC, 24 h, day-month-year in both languages:
 *   fmtDate      "26 Nov 2026"              AZ "26 noy 2026"
 *   fmtShortDate "26 Nov"                   AZ "26 noy"
 *   fmtDateTime  "26 Nov 2026, 14:05 UTC"   AZ "26 noy 2026, 14:05 UTC"
 *   fmtTime      "14:05 UTC" (seconds: "14:05:09 UTC")
 * Month names come from fixed tables, not Intl ('en-GB' renders September as "Sept" in current ICU).
 */
type When = number | Date;
const toDate = (t: When) => (t instanceof Date ? t : new Date(t));
const two = (n: number) => String(n).padStart(2, '0');
const monthAbbr = (d: Date) => (getLang() === 'az' ? MONTHS_AZ : MONTHS_EN)[d.getUTCMonth()];

export function fmtDate(t: When) {
  const d = toDate(t);
  return `${d.getUTCDate()} ${monthAbbr(d)} ${d.getUTCFullYear()}`;
}

export function fmtShortDate(t: When) {
  const d = toDate(t);
  return `${d.getUTCDate()} ${monthAbbr(d)}`;
}

/** "HH:MM" (or "HH:MM:SS") UTC, without the zone suffix. */
export function fmtClock(t: When, seconds = false) {
  const d = toDate(t);
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}${seconds ? `:${two(d.getUTCSeconds())}` : ''}`;
}

export function fmtTime(t: When, seconds = false) {
  return `${fmtClock(t, seconds)} UTC`;
}

export function fmtDateTime(t: When, seconds = false) {
  return `${fmtDate(t)}, ${fmtTime(t, seconds)}`;
}

/** "Thu 26" / AZ "C.a. 26". */
export function fmtWeekdayDay(t: When) {
  const d = toDate(t);
  return `${(getLang() === 'az' ? WEEKDAYS_AZ : WEEKDAYS_EN)[d.getUTCDay()]} ${d.getUTCDate()}`;
}

/** @deprecated use fmtClock(ms, true) — kept so existing call sites compile. "HH:MM:SS". */
export const utcClock = (ms: number) => fmtClock(ms, true);
/** @deprecated use fmtDate. */
export const utcDate = (ms: number) => fmtDate(ms);
/** @deprecated use fmtShortDate. */
export const utcShortDate = (ms: number) => fmtShortDate(ms);
/** @deprecated use fmtWeekdayDay. */
export const utcWeekdayDay = (ms: number) => fmtWeekdayDay(ms);
/** @deprecated use fmtDateTime — now includes the year, per the single date standard. */
export const utcStamp = (ms: number) => fmtDateTime(ms);

export function latLon(lat: number, lon: number) {
  const az = getLang() === 'az';
  const ns = lat >= 0 ? (az ? 'Şm' : 'N') : az ? 'C' : 'S';
  const ew = lon >= 0 ? (az ? 'Şq' : 'E') : az ? 'Q' : 'W';
  const a = `${fmtFixed(Math.abs(lat), 2)}° ${ns}`;
  const b = `${fmtFixed(Math.abs(lon), 2)}° ${ew}`;
  return `${a}, ${b}`;
}

/** GOES 0.1–0.8 nm flux (W/m²) → flare class string, e.g. 3.2e-6 → "C3.2" (AZ "C3,2"). */
export function flareClass(flux: number) {
  if (!(flux > 0)) return '—';
  const classes: [string, number][] = [
    ['X', 1e-4],
    ['M', 1e-5],
    ['C', 1e-6],
    ['B', 1e-7],
    ['A', 1e-8],
  ];
  for (const [c, base] of classes) if (flux >= base) return `${c}${fmtFixed(flux / base, 1)}`;
  return `A${fmtFixed(flux / 1e-8, 1)}`;
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
