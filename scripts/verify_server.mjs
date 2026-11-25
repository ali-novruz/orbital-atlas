/**
 * Gateway checks without the internet: a local stand-in for Open-Meteo (forecast + ERA5 archive) and the production
 * server on throw-away cache directories (the real .cache/ is never read or written).
 *  1. The server listens on 127.0.0.1 only (a LAN address of this machine is refused).
 *  2. ERA5 normals are fetched once, saved to <era5 dir>/<cell>.json and, after a restart, served from disk even
 *     while the archive answers 429 — without asking the archive again.
 *  3. A new cell under a 429 returns normals: null with codes.normals = 'quota' and retryAt = next UTC midnight;
 *     further cells do not hit the archive again until then.
 * Usage: node scripts/verify_server.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = 5241;
const MOCK_PORT = 5242;
const tmp = mkdtempSync(path.join(tmpdir(), 'atlas-server-check-'));
const era5Dir = path.join(tmp, 'era5');

// ---- stand-in Open-Meteo
let mode = 'ok'; // 'ok' | '429'
const hits = { archive: 0, forecast: 0 };
const mock = createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  res.setHeader('Content-Type', 'application/json');
  if (u.pathname === '/v1/archive') {
    hits.archive++;
    if (mode === '429') {
      res.statusCode = 429;
      return res.end(JSON.stringify({ error: true, reason: 'Daily API request limit exceeded. Please try again tomorrow.' }));
    }
    // Test series (not real climate): 10 years of days with a seasonal cycle.
    const time = [];
    const tm = [];
    const pr = [];
    for (let t = Date.UTC(2015, 0, 1); t <= Date.UTC(2024, 11, 31); t += 86400_000) {
      const d = new Date(t);
      time.push(d.toISOString().slice(0, 10));
      tm.push(15 - 10 * Math.cos(((d.getUTCMonth() + 0.5) / 12) * 2 * Math.PI));
      pr.push(1);
    }
    return res.end(JSON.stringify({ elevation: -20, daily: { time, temperature_2m_mean: tm, temperature_2m_max: tm.map((x) => x + 5), temperature_2m_min: tm.map((x) => x - 5), precipitation_sum: pr } }));
  }
  if (u.pathname === '/v1/forecast') {
    hits.forecast++;
    return res.end(JSON.stringify({ timezone: 'Asia/Baku', timezone_abbreviation: '+04', utc_offset_seconds: 14400, elevation: -20, current: { time: '2026-11-25T12:00', temperature_2m: 11 } }));
  }
  res.statusCode = 404;
  res.end('{}');
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ---- production server
function start() {
  const tsx = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const env = { ...process.env };
  delete env.HOST; // the default bind address is what is under test
  const proc = spawn(process.execPath, [tsx, 'server/serve.ts'], {
    cwd: ROOT,
    env: {
      ...env,
      PORT: String(PORT),
      ATLAS_CACHE_DIR: tmp,
      ATLAS_ERA5_DIR: era5Dir,
      ATLAS_OPEN_METEO_ARCHIVE: `http://127.0.0.1:${MOCK_PORT}`,
      ATLAS_OPEN_METEO_FORECAST: `http://127.0.0.1:${MOCK_PORT}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  return { proc, log: () => log };
}
async function waitUp(s) {
  const t0 = Date.now();
  for (;;) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) return;
    } catch {}
    if (s.proc.exitCode !== null) throw new Error(`server exited:\n${s.log()}`);
    if (Date.now() - t0 > 30000) throw new Error(`server did not start:\n${s.log()}`);
    await new Promise((r) => setTimeout(r, 150));
  }
}
async function stop(s) {
  s.proc.kill();
  await new Promise((r) => (s.proc.exitCode !== null ? r() : s.proc.once('exit', r)));
}
const climate = async (lat, lon) => {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/climate?lat=${lat}&lon=${lon}`);
  return { status: r.status, j: await r.json() };
};

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

let s = start();
try {
  await waitUp(s);
  check('server answers on 127.0.0.1', true);
  const v4 = Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal);
  const lan = (v4.find((i) => !i.address.startsWith('169.254.')) ?? v4[0])?.address;
  if (lan) {
    const refused = await new Promise((r) => {
      const c = connect({ host: lan, port: PORT, timeout: 1500 });
      c.once('connect', () => (c.destroy(), r(false)));
      c.once('error', () => r(true));
      c.once('timeout', () => (c.destroy(), r(true)));
    });
    check(`not reachable on the LAN address ${lan}`, refused);
  } else check('no LAN interface on this machine: loopback-only check skipped', true);

  const a = await climate(40.41, 49.87);
  check('first ERA5 request fetches the archive', a.status === 200 && a.j.normals?.months?.length === 12 && a.j.cache.normals === 'MISS' && hits.archive === 1, `status ${a.status}, archive hits ${hits.archive}`);
  const files = existsSync(era5Dir) ? readdirSync(era5Dir).filter((f) => f.endsWith('.json')) : [];
  const saved = files.length === 1 ? JSON.parse(readFileSync(path.join(era5Dir, files[0]), 'utf8')) : null;
  check('normals saved to disk', saved?.format === 1 && saved.data?.period === '2015–2024', files.join(', '));

  // Restart (memory gone) while the archive is over quota.
  await stop(s);
  mode = '429';
  s = start();
  await waitUp(s);
  const b = await climate(40.41, 49.87);
  check('after restart, normals come from disk during a 429', b.status === 200 && b.j.cache.normals === 'HIT' && b.j.normals?.annualTempC === a.j.normals.annualTempC && hits.archive === 1, `archive hits ${hits.archive}`);

  const c = await climate(-33.45, -70.66);
  const midnight = (() => {
    const d = new Date();
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  })();
  check('new cell under 429: normals null, code quota, retry at UTC midnight', c.status === 200 && c.j.normals === null && c.j.codes?.normals === 'quota' && c.j.retryAt?.normals === midnight && c.j.current != null, JSON.stringify(c.j.codes));
  const hitsBefore = hits.archive;
  const d = await climate(35.68, 139.69);
  check('quota window is honoured (no further archive requests)', d.j.codes?.normals === 'quota' && hits.archive === hitsBefore, `archive hits ${hitsBefore} → ${hits.archive}`);
} catch (e) {
  check('run', false, String(e?.stack ?? e));
} finally {
  await stop(s).catch(() => {});
  mock.close();
  rmSync(tmp, { recursive: true, force: true });
}
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} FAILED` : 'CLEAN: gateway checks passed');
process.exit(failed.length ? 1 : 0);
