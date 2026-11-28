/**
 * Classroom Shareable Links, Deterministic Seeded Shuffling, Student Result Codes & UTF-8 BOM CSV Export.
 *
 * Works identically for both Earth/Geography and Solar System quizzes & end-of-lesson concept checks.
 */
import type { Lang } from '../ui/i18n';

const SEED_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Generate a readable 6-character classroom seed (omits ambiguous 0/O/1/I). */
export function generateSeed(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 6; i++) bytes[i] = Math.floor(Math.random() * 256);
  let out = '';
  for (let i = 0; i < 6; i++) out += SEED_ALPHABET[bytes[i] % SEED_ALPHABET.length];
  return out;
}

/** Sanitize a URL or user-entered seed into a safe 1..16 uppercase token. */
export function normalizeSeed(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 16);
}

/** 32-bit FNV-1a hash. */
export function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic Mulberry32 PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic Fisher–Yates shuffle using a classroom seed string. */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const arr = [...items];
  const rand = mulberry32(fnv1a32(seed || 'DEFAULT'));
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export interface StudentResultPayload {
  /** 'quiz' or 'lesson' */
  kind: 'quiz' | 'lesson';
  /** Quiz category ID (e.g. 'solar-all', 'countries') or Lesson ID (e.g. 'solar-habitable-zone'). */
  topicId: string;
  /** Classroom seed (or 'STD' for unseeded lesson checks). */
  seed: string;
  hits: number;
  total: number;
  score: number;
  maxScore: number;
  grade: 'S' | 'A' | 'B' | 'C';
  /** Per-item single-char verdict mask: P=perfect, G=great, C=close, M=miss, S=skipped. */
  mask: string;
  /** Optional sanitized student name / ID. */
  student?: string;
  /** ISO date string YYYY-MM-DD (UTC). */
  date?: string;
}

const cleanName = (s: string | undefined) =>
  (s ?? '')
    .trim()
    .replace(/[\r\n|,;]/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 48);

function resultCrc(body: string): string {
  return (fnv1a32(`OA1:${body}`) & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

export function gradeLetterFromRatio(ratio: number): 'S' | 'A' | 'B' | 'C' {
  if (ratio >= 0.85) return 'S';
  if (ratio >= 0.65) return 'A';
  if (ratio >= 0.4) return 'B';
  return 'C';
}

/**
 * Encode a compact, human-readable, checksum-verified Student Result Code:
 *   OA1|<kind>:<topicId>|<seed>|<hits>/<total>|<score>/<max>|<grade>|<mask>|<date>|<student>|<crc4>
 */
export function encodeResultCode(p: StudentResultPayload): string {
  const date = p.date || new Date().toISOString().slice(0, 10);
  const student = cleanName(p.student);
  const core = [
    'OA1',
    `${p.kind}:${p.topicId}`,
    normalizeSeed(p.seed) || 'STD',
    `${p.hits}/${p.total}`,
    `${Math.round(p.score)}/${Math.round(p.maxScore)}`,
    p.grade,
    p.mask.replace(/[^PGCMS]/g, ''),
    date,
    student,
  ].join('|');
  return `${core}|${resultCrc(core)}`;
}

/** Decode and verify checksum of a Student Result Code; returns null if invalid or tampered. */
export function decodeResultCode(raw: string): StudentResultPayload | null {
  const line = raw.trim();
  if (!line.startsWith('OA1|')) return null;
  const parts = line.split('|');
  if (parts.length !== 10) return null;
  const crc = parts[9].toUpperCase();
  const body = parts.slice(0, 9).join('|');
  if (resultCrc(body) !== crc) return null;

  const [kindRaw, topicId] = parts[1].split(':');
  if ((kindRaw !== 'quiz' && kindRaw !== 'lesson') || !topicId) return null;
  const seed = parts[2];
  const [hitsS, totalS] = parts[3].split('/');
  const [scoreS, maxS] = parts[4].split('/');
  const isDigits = (v: string | undefined) => !!v && /^\d+$/.test(v);
  if (!isDigits(hitsS) || !isDigits(totalS) || !isDigits(scoreS) || !isDigits(maxS)) return null;
  const hits = Number(hitsS);
  const total = Number(totalS);
  const score = Number(scoreS);
  const maxScore = Number(maxS);
  const grade = parts[5] as StudentResultPayload['grade'];
  const mask = parts[6];
  const date = parts[7];
  if (
    total <= 0 ||
    hits < 0 ||
    hits > total ||
    score < 0 ||
    maxScore <= 0 ||
    score > maxScore ||
    !['S', 'A', 'B', 'C'].includes(grade) ||
    !/^[PGCMS]*$/.test(mask) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  ) {
    return null;
  }
  return {
    kind: kindRaw,
    topicId,
    seed,
    hits,
    total,
    score,
    maxScore,
    grade,
    mask,
    date,
    student: parts[8] || undefined,
  };
}

function csvCell(v: string | number | undefined): string {
  let s = String(v ?? '');
  // Neutralize spreadsheet formula injection (CWE-1236) on string fields
  if (typeof v === 'string' && /^[\t\r ]*[=+\-@]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * Build an Excel-safe UTF-8 BOM CSV for one or more verified student results.
 * UTF-8 BOM (\uFEFF) ensures Azerbaijani letters (Ə ə Ğ ğ İ ı Ö ö Ş ş Ü ü Ç ç) open cleanly in Excel.
 */
export function buildResultCsv(
  rows: (StudentResultPayload & { code: string; topicLabel?: string })[],
  lang: Lang,
  includeBom = true,
): string {
  const headers =
    lang === 'az'
      ? ['Tarix (UTC)', 'Şagird', 'Növ', 'Mövzu / Kateqoriya', 'Müəllim Kodu', 'Doğru', 'Cəmi', 'Bal', 'Maksimum', 'Faiz %', 'Qiymət', 'Sual Maskası', 'Nəticə Kodu']
      : ['Date (UTC)', 'Student', 'Type', 'Topic / Category', 'Seed', 'Correct', 'Total', 'Score', 'Max Score', 'Percent %', 'Grade', 'Breakdown', 'Result Code'];

  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) {
    const pct = Math.round((r.score / Math.max(1, r.maxScore)) * 100);
    lines.push(
      [
        r.date || new Date().toISOString().slice(0, 10),
        cleanName(r.student) || (lang === 'az' ? 'Adsız' : 'Anonymous'),
        r.kind === 'lesson' ? (lang === 'az' ? 'Dərs yoxlaması' : 'Lesson check') : 'Quiz',
        r.topicLabel || r.topicId,
        r.seed,
        r.hits,
        r.total,
        Math.round(r.score),
        Math.round(r.maxScore),
        pct,
        r.grade,
        r.mask,
        r.code,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return `${includeBom ? '\uFEFF' : ''}${lines.join('\r\n')}\r\n`;
}

export function buildTeacherQuizUrl(category: string, roundSize: number, seed: string, lang?: Lang): string {
  const url = new URL(location.href);
  const p = new URLSearchParams();
  if (lang) p.set('lang', lang);
  p.set('mode', 'studio');
  p.set('quiz', category);
  p.set('len', String(roundSize));
  if (seed) p.set('seed', normalizeSeed(seed));
  url.search = p.toString();
  url.hash = '';
  return url.toString();
}

export function buildTeacherLessonUrl(lessonId: string, step1Based = 1, lang?: Lang): string {
  const url = new URL(location.href);
  const p = new URLSearchParams();
  if (lang) p.set('lang', lang);
  p.set('mode', 'studio');
  p.set('lesson', lessonId);
  p.set('step', String(Math.max(1, step1Based)));
  url.search = p.toString();
  url.hash = '';
  return url.toString();
}

export async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function downloadCsvFile(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
