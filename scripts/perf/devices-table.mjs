// Before / after table from devices.mjs reports; several runs per side are combined by their median.
// usage: node scripts/perf/devices-table.mjs before1.json[,before2.json…] after1.json[,after2.json…] [out.md]
import { readFileSync, writeFileSync } from 'node:fs';

const [bArg, aArg, out] = process.argv.slice(2);
const load = (arg) => arg.split(',').map((p) => JSON.parse(readFileSync(p, 'utf8')).profiles);
const B = load(bArg);
const A = load(aArg);
const NAMES = {
  desktop: 'Desktop (1600×900, no throttling)',
  laptop: 'Weak laptop (CPU 6× slower, 4 cores, 20 Mbit/s)',
  android: 'Android emulation (412×915 DPR 2.6, CPU 4×, slow 4G 4 Mbit/s 150 ms)',
  iphone: 'iPhone Safari emulation (390×844 DPR 3, CPU 4×, slow 4G 4 Mbit/s 150 ms)',
};
const MODES = { space: 'Space', geo: 'Geography', solar: 'Solar System', studio: 'Lessons & Quiz' };
const median = (xs) => {
  const s = xs.filter((x) => typeof x === 'number').sort((a, b) => a - b);
  if (!s.length) return null;
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const m = (runs, p, f) => median(runs.filter((r) => r[p]).map((r) => f(r[p])));
const sumModes = (k) => (o) => Object.values(o.modes).reduce((s, x) => s + x[k], 0);
const maxModes = (f) => (o) => Math.max(...Object.values(o.modes).map(f));
const cell = (b, a, unit = '', d = 0) => {
  const f = (x) => (x === null ? 'n/a' : x.toFixed(d));
  const pct = b ? ` (${a - b > 0 ? '+' : ''}${Math.round(((a - b) / b) * 100)}%)` : '';
  return `${f(b)}${unit} → **${f(a)}${unit}**${pct}`;
};
const rows = [
  ['Canvas pixel ratio', (o) => o.boot.pixelRatio, '', 2],
  ['Time to ready (globe up, satellites loaded)', (o) => o.boot.readyMs / 1000, ' s', 1],
  ['Downloaded at boot (settled, wire bytes)', (o) => o.boot.settledMB, ' MB', 1],
  ['Boot: long tasks (>50 ms)', (o) => o.boot.longTasks, '', 0],
  ['Boot: total blocking time', (o) => o.boot.blockingMs, ' ms', 0],
  ['Boot: worst task', (o) => o.boot.worstMs, ' ms', 0],
  ['Mode switches: total blocking time (4 modes)', sumModes('blockingMs'), ' ms', 0],
  ['Mode switches: worst task', maxModes((x) => x.worstMs), ' ms', 0],
  ['WebGL memory in Space', (o) => o.modes.space.gl.totalMB, ' MB', 0],
  ['WebGL memory, peak (Solar System open)', maxModes((x) => x.gl.totalMB), ' MB', 0],
  ['JS heap, peak (after GC)', maxModes((x) => x.heapMB), ' MB', 1],
  ...Object.entries(MODES).flatMap(([k, n]) => [
    [`${n}: p95 frame interval while dragging`, (o) => o.modes[k].frames.p95, ' ms', 1],
    [`${n}: draw calls / s at rest`, (o) => o.modes[k].idleDrawsPerSec, '', 0],
  ]),
  ['Leak after repeated 4-mode cycles: JS heap', (o) => o.leak.heapMB, ' MB', 1],
  ['Leak after repeated 4-mode cycles: WebGL memory', (o) => o.leak.glMB, ' MB', 1],
  ['Leak after repeated 4-mode cycles: live textures', (o) => o.leak.glTextures, '', 0],
  ['Leak after repeated 4-mode cycles: DOM nodes', (o) => o.leak.dom, '', 0],
  ['Console errors', (o) => o.errors.length, '', 0],
];
const lines = [`Median of ${B.length} run(s) before and ${A.length} run(s) after.`];
for (const p of Object.keys(NAMES)) {
  if (!B.some((r) => r[p]) || !A.some((r) => r[p])) continue;
  lines.push(`\n### ${NAMES[p]}\n`, '| Metric | Before → After |', '|---|---|');
  for (const [label, f, unit, d] of rows) lines.push(`| ${label} | ${cell(m(B, p, f), m(A, p, f), unit, d)} |`);
}
const md = lines.join('\n') + '\n';
if (out) writeFileSync(out, md);
console.log(md);
