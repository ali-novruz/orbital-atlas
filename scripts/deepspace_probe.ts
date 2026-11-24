/** Fetch the near-space ephemerides once and write them to a file outside .cache (for audits). */
import { writeFile } from 'node:fs/promises';
import { fetchDeepCraft, fetchFlybys } from '../server/deepspace';
const out = process.argv[2] ?? 'deepspace_probe';
const t0 = Date.now();
const [f, d] = await Promise.all([fetchFlybys(), fetchDeepCraft()]);
await writeFile(`${out}.flybys.json`, f.body);
await writeFile(`${out}.deep.json`, d.body);
const fj = JSON.parse(f.body.toString());
const dj = JSON.parse(d.body.toString());
console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s · ${fj.objects.length} flybys (${fj.objects.filter((o: any) => o.track).length} with tracks), ${f.body.length} B`);
for (const o of fj.objects.filter((o: any) => o.error)) console.log('ERR', o.des, o.error);
for (const c of dj.crafts) console.log(c.id, c.track?.t.length, c.coverage?.map((x: number) => new Date(x).toISOString()), c.note, c.error);
