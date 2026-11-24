/// <reference lib="webworker" />
/**
 * SGP4 propagation for every active satellite (CelesTrak GP, TLE format).
 * Positions/velocities are returned in the scene frame (TEME → (x, z, −y)), in km and km/s.
 */
import { eciToGeodetic, gstime, sgp4, twoline2satrec, type SatRec } from 'satellite.js';
import { findPasses } from '../sky/passes';

export type SatCategory = 'station' | 'starlink' | 'oneweb' | 'kuiper' | 'gnss' | 'geo' | 'leo' | 'meo' | 'heo';

export interface SatMeta {
  id: number;
  name: string;
  intl: string;
  cat: SatCategory;
  periodMin: number;
  incDeg: number;
  ecc: number;
  apogeeKm: number;
  perigeeKm: number;
  epoch: number; // ms
}

const MU = 398600.4418;
const RE = 6378.137;

let sats: SatRec[] = [];
let metas: SatMeta[] = [];

function categorize(name: string, periodMin: number, ecc: number): SatCategory {
  const n = name.toUpperCase();
  if (/^ISS \(|^CSS \(|TIANHE|TIANGONG|WENTIAN|MENGTIAN/.test(n)) return 'station';
  if (n.startsWith('STARLINK')) return 'starlink';
  if (n.startsWith('ONEWEB')) return 'oneweb';
  if (n.includes('KUIPER')) return 'kuiper';
  if (ecc > 0.25) return 'heo';
  if (/NAVSTAR|GPS |GLONASS|GALILEO|GSAT0|BEIDOU|IRNSS|QZS/.test(n) || (periodMin > 600 && periodMin < 900)) return 'gnss';
  if (periodMin > 1300 && periodMin < 1600) return 'geo';
  if (periodMin < 225) return 'leo';
  return 'meo';
}

function parse(text: string) {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  sats = [];
  metas = [];
  for (let i = 0; i + 2 < lines.length; i++) {
    const l1 = lines[i + 1];
    const l2 = lines[i + 2];
    if (!l1.startsWith('1 ') || !l2.startsWith('2 ')) continue;
    const name = lines[i].trim();
    i += 2;
    const rec = twoline2satrec(l1, l2);
    if (rec.error) continue;
    const nRadMin = rec.no; // rad/min
    const periodMin = (2 * Math.PI) / nRadMin;
    const a = Math.cbrt(MU * Math.pow(periodMin * 60 / (2 * Math.PI), 2));
    const ecc = rec.ecco;
    sats.push(rec);
    metas.push({
      id: Number(rec.satnum.toString().trim()) || 0,
      name,
      intl: l1.slice(9, 17).trim(),
      cat: categorize(name, periodMin, ecc),
      periodMin,
      incDeg: (rec.inclo * 180) / Math.PI,
      ecc,
      apogeeKm: a * (1 + ecc) - RE,
      perigeeKm: a * (1 - ecc) - RE,
      epoch: (rec.jdsatepoch - 2440587.5) * 86400000,
    });
  }
}

function jd(ms: number) {
  return ms / 86400000 + 2440587.5;
}

function stateAt(rec: SatRec, ms: number) {
  const tsince = (jd(ms) - rec.jdsatepoch) * 1440;
  return sgp4(rec, tsince);
}

function propagateAll(ms: number) {
  const n = sats.length;
  const pos = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = stateAt(sats[i], ms) as any;
    const p = r && r.position;
    const v0 = r && r.velocity;
    if (!p || !v0 || !isFinite(p.x + p.y + p.z + v0.x + v0.y + v0.z)) {
      pos[i * 3] = pos[i * 3 + 1] = pos[i * 3 + 2] = 0;
      continue;
    }
    const v = r.velocity;
    pos[i * 3] = p.x;
    pos[i * 3 + 1] = p.z;
    pos[i * 3 + 2] = -p.y;
    vel[i * 3] = v.x;
    vel[i * 3 + 1] = v.z;
    vel[i * 3 + 2] = -v.y;
  }
  return { pos, vel };
}

function orbit(index: number, ms: number) {
  const rec = sats[index];
  const meta = metas[index];
  const period = meta.periodMin * 60_000;
  const N = 360;
  const path = new Float32Array((N + 1) * 3);
  for (let k = 0; k <= N; k++) {
    const t = ms + (k / N) * period;
    const r = stateAt(rec, t) as any;
    if (!r?.position) continue;
    path[k * 3] = r.position.x;
    path[k * 3 + 1] = r.position.z;
    path[k * 3 + 2] = -r.position.y;
  }
  // Ground track from −½ to +1½ orbits, in geodetic lat/lon (body-fixed).
  const G = 400;
  const track = new Float32Array(G * 2);
  for (let k = 0; k < G; k++) {
    const t = ms + (k / (G - 1) - 0.5) * period * 2;
    const r = stateAt(rec, t) as any;
    if (!r?.position) continue;
    const g = eciToGeodetic(r.position, gstime(new Date(t)));
    track[k * 2] = (g.latitude * 180) / Math.PI;
    track[k * 2 + 1] = (g.longitude * 180) / Math.PI;
  }
  return { path, track };
}

self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'init') {
    parse(m.tle);
    self.postMessage({ type: 'meta', metas });
  } else if (m.type === 'tick') {
    const { pos, vel } = propagateAll(m.time);
    self.postMessage({ type: 'state', time: m.time, epoch: m.epoch, pos, vel }, [pos.buffer, vel.buffer]);
  } else if (m.type === 'passes') {
    const targets = (m.ids as number[])
      .map((id) => metas.findIndex((x) => x.id === id))
      .filter((i) => i >= 0)
      .map((i) => ({ id: metas[i].id, name: metas[i].name, rec: sats[i] }));
    const passes = findPasses(targets, { lat: m.lat, lon: m.lon, heightKm: m.heightKm }, m.time, m.hours);
    self.postMessage({ type: 'passes', req: m.req, time: m.time, passes, found: targets.map((t) => t.id) });
  } else if (m.type === 'orbit') {
    const { path, track } = orbit(m.index, m.time);
    self.postMessage({ type: 'orbit', index: m.index, time: m.time, path, track }, [path.buffer, track.buffer]);
  }
};
