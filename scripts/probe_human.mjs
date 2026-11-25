/** Ad-hoc probe: evaluate an expression in the running app (isolated server). Usage: node scripts/probe_human.mjs "<query>" "<js>" */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './perf/lib.mjs';

// ERA5 normals are a closed historical period: probes share the real on-disk set (.cache/era5 only, never tle.*)
// so repeated runs do not spend Open-Meteo's daily archive quota again.
const ERA5_DIR = fileURLToPath(new URL('../.cache/era5', import.meta.url));

const [query, js, shot] = process.argv.slice(2);
const PORT = 5193;
const rootDir = fileURLToPath(new URL('../', import.meta.url));
const cacheDir = path.join(tmpdir(), `atlas-probe-cache-${Date.now()}`);
if (existsSync(path.join(rootDir, '.cache'))) cpSync(path.join(rootDir, '.cache'), cacheDir, { recursive: true });
else mkdirSync(cacheDir, { recursive: true });
const proc = spawn(process.execPath, [fileURLToPath(new URL('../node_modules/tsx/dist/cli.mjs', import.meta.url)), 'server/serve.ts'], {
  cwd: rootDir,
  env: { ...process.env, PORT: String(PORT), ATLAS_CACHE_DIR: cacheDir, ATLAS_ERA5_DIR: ERA5_DIR },
  stdio: 'ignore',
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 150; i++) {
  try {
    if ((await fetch(`http://localhost:${PORT}/`)).ok) break;
  } catch {}
  await wait(200);
}
const browser = await launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log('console.error', m.text()));
  await page.goto(`http://localhost:${PORT}/${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__atlas?.human, null, { timeout: 60000 });
  console.log(JSON.stringify(await page.evaluate(`(async () => { ${js} })()`), null, 1));
  if (shot) await page.screenshot({ path: shot });
} finally {
  await browser.close();
  proc.kill();
}
