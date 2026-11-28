// Shared helpers for the performance / regression probes (real Chrome, real GPU).
import { spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

import { fileURLToPath, pathToFileURL } from 'node:url';

// ERA5 normals are a closed historical period: probes share the real on-disk set (.cache/era5 only, never tle.*)
// so repeated runs do not spend Open-Meteo's daily archive quota again.
const ERA5_DIR = fileURLToPath(new URL('../../.cache/era5', import.meta.url));

/** App under test: this repo, or another checkout (e.g. a baseline worktree) via ATLAS_APP_ROOT. */
export const ROOT = process.env.ATLAS_APP_ROOT ? pathToFileURL(path.resolve(process.env.ATLAS_APP_ROOT) + path.sep) : new URL('../../', import.meta.url);

/**
 * One test browser fires hundreds of /api calls a minute from one IP; the gateway's per-IP limiter (65cc06d, tested
 * on its own in verify_p1.mjs with its own server) would answer 429 and fail suites that are about something else.
 */
export const TEST_RATE_LIMITS = { ATLAS_RL_API_MAX: '100000', ATLAS_RL_EXPENSIVE_MAX: '100000' };

/**
 * Start the production server (dist/ + /api) on a port and wait until it answers.
 * The gateway runs on a throw-away copy of .cache/ (ATLAS_CACHE_DIR) so probes never write to the real cache.
 */
export async function startServer(port, { pinAircraft = false } = {}) {
  const cacheDir = path.join(tmpdir(), 'atlas-probe-cache');
  if (!existsSync(cacheDir)) cpSync(new URL('.cache', ROOT), cacheDir, { recursive: true });
  // Reproducible heavy load: the busiest real OpenSky snapshot from .cache (read-only), marked fresh in the probe
  // copy so the gateway serves it instead of today's live count. Pages must open at its time (?t=, see aircraftT).
  let aircraftT = null;
  if (pinAircraft) {
    const src = fileURLToPath(new URL('../../.cache/aircraft.bin', import.meta.url));
    copyFileSync(src, path.join(cacheDir, 'aircraft.bin'));
    const meta = path.join(cacheDir, 'aircraft.meta.json');
    writeFileSync(meta, JSON.stringify({ ...JSON.parse(readFileSync(meta, 'utf8')), fetchedAt: Date.now() }));
    aircraftT = new Date(JSON.parse(readFileSync(src, 'utf8')).time * 1000 + 60_000).toISOString();
  }
  const tsx = new URL('../../node_modules/tsx/dist/cli.mjs', import.meta.url);
  const proc = spawn(process.execPath, [fileURLToPath(tsx), 'server/serve.ts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), ATLAS_CACHE_DIR: cacheDir, ATLAS_ERA5_DIR: ERA5_DIR, ...TEST_RATE_LIMITS },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  const t0 = Date.now();
  for (;;) {
    try {
      const r = await fetch(`http://localhost:${port}/`);
      if (r.ok) break;
    } catch {}
    if (proc.exitCode !== null) throw new Error(`server exited:\n${log}`);
    if (Date.now() - t0 > 30000) throw new Error(`server did not start:\n${log}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  return { proc, log: () => log, stop: () => proc.kill(), aircraftT };
}

/** Real Chrome with the hardware GPU (headless Chrome otherwise falls back to SwiftShader). */
export async function launch({ headless = true } = {}) {
  return chromium.launch({
    channel: 'chrome',
    headless,
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
  });
}

/** Collect console errors / page errors / failed requests for a page. */
export function watchErrors(page) {
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => {
    const f = r.failure()?.errorText ?? '';
    if (!/ERR_ABORTED/.test(f)) errors.push(`requestfailed: ${r.url()} ${f}`);
  });
  return errors;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function median(a) {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}
