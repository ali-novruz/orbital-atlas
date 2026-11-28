/**
 * Active Deep Space Probes catalogue + Hermite cubic ephemeris interpolation (from /api/solar-probes,
 * powered by NASA/JPL Horizons heliocentric ECLIPJ2000 state vectors).
 *
 * Honesty rule: no fallback or synthetic orbits. When a probe's Horizons ephemeris is unavailable or
 * `simMs` lies outside its published `coverage`, `sampleProbe()` returns `outOfCoverage` / `null`
 * and the UI shows the honest state.
 */
import { Vector3 } from 'three';
import { eclToScene } from './ephem';

export type ProbeId =
  | 'voyager1'
  | 'voyager2'
  | 'newhorizons'
  | 'parker'
  | 'juno'
  | 'europaclipper'
  | 'psyche'
  | 'juice'
  | 'jwst';

export interface ProbeCatalogEntry {
  id: ProbeId;
  horizonsId: string;
  name: { en: string; az: string };
  agency: { en: string; az: string };
  launchDate: string; // ISO YYYY-MM-DD
  target: { en: string; az: string };
  phase: { en: string; az: string };
  summary: { en: string; az: string };
  power: { en: string; az: string };
  /** Official NASA GLB URL, or null when using our bespoke engineering procedural PBR model. */
  glbUrl: string | null;
  modelCredit: { en: string; az: string };
  swatch: string;
  trajColor: number;
  /** True when the spacecraft crossed the Heliopause into interstellar space. */
  interstellar?: boolean;
  /** Historical heliopause crossing note (Voyager 1 / 2). */
  heliopauseNote?: { en: string; az: string };
}

export const PROBES_CATALOG: ProbeCatalogEntry[] = [
  {
    id: 'voyager1',
    horizonsId: '-31',
    name: { en: 'Voyager 1', az: 'Voyager 1' },
    agency: { en: 'NASA / JPL', az: 'NASA / JPL' },
    launchDate: '1977-09-05',
    target: { en: 'Interstellar medium (past Jupiter & Saturn)', az: 'Ulduzlararası fəza (Yupiter və Saturndan sonra)' },
    phase: { en: 'Interstellar Mission (beyond Heliopause)', az: 'Ulduzlararası missiya (Heliopauzadan kənarda)' },
    summary: {
      en: 'Farthest human-made object from Earth; crossed the Heliopause at 121.6 AU on 25 Aug 2012.',
      az: 'Yerdən ən uzaq insan istehsalı aparat; 25 avq 2012-də 121,6 AB məsafədə Heliopauzanı keçib.',
    },
    power: { en: '3× MHW-RTG (Plutonium-238)', az: '3× MHW-RTG (Plutonium-238)' },
    glbUrl: '/assets/solar/models/voyager.glb',
    modelCredit: { en: 'NASA 3D Resources (Voyager Probe GLB)', az: 'NASA 3D Resources (Voyager Probe GLB)' },
    swatch: '#5be0ff',
    trajColor: 0x52d4f5,
    interstellar: true,
    heliopauseNote: {
      en: 'Crossed Termination Shock (94 AU, Dec 2004) & Heliopause (121.6 AU, Aug 2012)',
      az: 'Sonlanma zərbəsini (94 AB, dek 2004) və Heliopauzanı (121,6 AB, avq 2012) keçib',
    },
  },
  {
    id: 'voyager2',
    horizonsId: '-32',
    name: { en: 'Voyager 2', az: 'Voyager 2' },
    agency: { en: 'NASA / JPL', az: 'NASA / JPL' },
    launchDate: '1977-08-20',
    target: { en: 'Interstellar medium (Grand Tour: Jupiter–Neptune)', az: 'Ulduzlararası fəza (Böyük Tur: Yupiter–Neptun)' },
    phase: { en: 'Interstellar Mission (beyond Heliopause)', az: 'Ulduzlararası missiya (Heliopauzadan kənarda)' },
    summary: {
      en: 'Only spacecraft to visit all four giant planets; entered interstellar space at 119.0 AU on 5 Nov 2018.',
      az: 'Dörd nəhəng planetin hamısına baş çəkən yeganə aparat; 5 noy 2018-də 119,0 AB-də ulduzlararası fəzaya çıxıb.',
    },
    power: { en: '3× MHW-RTG (Plutonium-238)', az: '3× MHW-RTG (Plutonium-238)' },
    glbUrl: '/assets/solar/models/voyager.glb',
    modelCredit: { en: 'NASA 3D Resources (Voyager Probe GLB)', az: 'NASA 3D Resources (Voyager Probe GLB)' },
    swatch: '#66c7e8',
    trajColor: 0x5ab8de,
    interstellar: true,
    heliopauseNote: {
      en: 'Crossed Termination Shock (84 AU, Aug 2007) & Heliopause (119.0 AU, Nov 2018)',
      az: 'Sonlanma zərbəsini (84 AB, avq 2007) və Heliopauzanı (119,0 AB, noy 2018) keçib',
    },
  },
  {
    id: 'newhorizons',
    horizonsId: '-98',
    name: { en: 'New Horizons', az: 'New Horizons' },
    agency: { en: 'NASA / JHUAPL', az: 'NASA / JHUAPL' },
    launchDate: '2006-01-19',
    target: { en: 'Kuiper Belt (past Pluto & 486958 Arrokoth)', az: 'Koyper Qurşağı (Pluton və Arrokotdan sonra)' },
    phase: { en: 'Kuiper Belt Extended Mission 2', az: 'Koyper Qurşağı genişləndirilmiş missiyası 2' },
    summary: {
      en: 'Flew past Pluto (2015) and Arrokoth (2019); now measuring the outer Kuiper Belt dust and plasma environment.',
      az: 'Pluton (2015) və Arrokot (2019) yaxınlığından keçib; hazırda xarici Koyper Qurşağının toz və plazma mühitini ölçür.',
    },
    power: { en: '1× GPHS-RTG (Plutonium-238)', az: '1× GPHS-RTG (Plutonium-238)' },
    glbUrl: null,
    modelCredit: { en: 'Engineering procedural 3D model (HGA dish, triangular gold-MLI bus, RTG)', az: 'Mühəndis prosedural 3D modeli (HGA antenası, qızılı üçbucaq gövdə, RTG)' },
    swatch: '#e8b666',
    trajColor: 0xe0ab58,
  },
  {
    id: 'parker',
    horizonsId: '-96',
    name: { en: 'Parker Solar Probe', az: 'Parker Günəş Zondu' },
    agency: { en: 'NASA / JHUAPL', az: 'NASA / JHUAPL' },
    launchDate: '2018-08-12',
    target: { en: 'Solar corona (perihelion ~9.86 R☉)', az: 'Günəş tacı (periheli ~9,86 R☉)' },
    phase: { en: 'Close solar perihelion orbits', az: 'Günəşə yaxın periheli orbitləri' },
    summary: {
      en: 'Fastest human-made object (~192 km/s at perihelion), flying through the Sun’s outer corona behind its carbon-composite heat shield.',
      az: 'İnsan istehsalı ən sürətli aparat (perihelidə ~192 km/san); karbon-kompozit istilik qalxanı arxasında Günəş tacından keçir.',
    },
    power: { en: 'Liquid-cooled solar arrays', az: 'Maye soyutmalı günəş panelləri' },
    glbUrl: '/assets/solar/models/parker.glb',
    modelCredit: { en: 'NASA 3D Resources (Parker Solar Probe GLB)', az: 'NASA 3D Resources (Parker Solar Probe GLB)' },
    swatch: '#ff8e52',
    trajColor: 0xf7864a,
  },
  {
    id: 'juno',
    horizonsId: '-61',
    name: { en: 'Juno', az: 'Juno' },
    agency: { en: 'NASA / JPL', az: 'NASA / JPL' },
    launchDate: '2011-08-05',
    target: { en: 'Jupiter & Galilean moons', az: 'Yupiter və Qaliley peykləri' },
    phase: { en: 'Extended Jupiter polar orbit', az: 'Genişləndirilmiş Yupiter qütb orbiti' },
    summary: {
      en: 'Polar orbiter studying Jupiter’s interior, magnetosphere, auroras, and close flybys of Ganymede, Europa, and Io.',
      az: 'Yupiterin daxili quruluşunu, maqnitosferini, qütb parıltılarını və Qanimed, Avropa, İo yaxın uçuşlarını araşdıran qütb peyki.',
    },
    power: { en: '3× 9 m deep-space solar wings', az: '3× 9 m dərin kosmos günəş qanadı' },
    glbUrl: '/assets/solar/models/juno.glb',
    modelCredit: { en: 'NASA 3D Resources (Juno GLB)', az: 'NASA 3D Resources (Juno GLB)' },
    swatch: '#e8c47a',
    trajColor: 0xdcb46b,
  },
  {
    id: 'europaclipper',
    horizonsId: '-159',
    name: { en: 'Europa Clipper', az: 'Europa Clipper' },
    agency: { en: 'NASA / JPL', az: 'NASA / JPL' },
    launchDate: '2024-10-14',
    target: { en: 'Europa (Jupiter system, arrival Apr 2030)', az: 'Avropa (Yupiter sistemi, çatma apr 2030)' },
    phase: { en: 'Interplanetary Mars–Earth gravity-assist cruise', az: 'Planetlərarası Mars–Yer qravitasiya manevri səfəri' },
    summary: {
      en: 'NASA’s largest planetary science spacecraft (30.5 m solar wings), en route to perform ~49 close flybys of Europa’s subsurface ocean.',
      az: 'NASA-nın ən böyük planetar elmi aparatı (30,5 m günəş qanadları); Avropanın buzaltı okeanı üzərindən ~49 yaxın uçuş edəcək.',
    },
    power: { en: '2× 14.2 m 5-panel solar arrays', az: '2× 14,2 m 5-panelli günəş qanadları' },
    glbUrl: null,
    modelCredit: { en: 'Engineering procedural 3D model (30.5 m solar wings, 3 m HGA, radar dipoles)', az: 'Mühəndis prosedural 3D modeli (30,5 m günəş qanadları, 3 m HGA, radar dipolları)' },
    swatch: '#7ec8e3',
    trajColor: 0x73bdd8,
  },
  {
    id: 'psyche',
    horizonsId: '-255',
    name: { en: 'Psyche', az: 'Psyche' },
    agency: { en: 'NASA / JPL / ASU', az: 'NASA / JPL / ASU' },
    launchDate: '2023-10-13',
    target: { en: 'Metal-rich asteroid 16 Psyche (arrival 2029)', az: 'Metal zəngin 16 Psyche asteroidi (çatma 2029)' },
    phase: { en: 'Solar-electric deep-space cruise', az: 'Günəş-elektrik dərin kosmos səfəri' },
    summary: {
      en: 'Using Hall-effect solar electric propulsion to reach 16 Psyche in the Main Asteroid Belt and test deep-space optical communications.',
      az: 'Əsas Asteroid Qurşağındakı 16 Psyche asteroidinə çatmaq üçün Hall-effektli ion mühərriki və dərin kosmos lazer rabitəsi sınaqdan keçirir.',
    },
    power: { en: 'Cross-shaped 5-panel solar arrays (20 kW at 1 AU)', az: 'Xaç formalı 5-panelli günəş qanadları (1 AB-də 20 kVt)' },
    glbUrl: null,
    modelCredit: { en: 'Engineering procedural 3D model (cross-shaped solar arrays, HGA, mag boom)', az: 'Mühəndis prosedural 3D modeli (xaç formalı günəş qanadları, HGA, maqnitometr qolu)' },
    swatch: '#d9986e',
    trajColor: 0xd48e62,
  },
  {
    id: 'juice',
    horizonsId: '-28',
    name: { en: 'Juice', az: 'Juice' },
    agency: { en: 'ESA', az: 'ESA (Avropa Kosmik Agentliyi)' },
    launchDate: '2023-04-14',
    target: { en: 'Jupiter & icy moons (Ganymede orbit, arrival 2031)', az: 'Yupiter və buzlu peyklər (Qanimed orbiti, çatma 2031)' },
    phase: { en: 'Inner-system Venus/Earth gravity-assist cruise', az: 'Daxili sistem Venera/Yer qravitasiya manevri səfəri' },
    summary: {
      en: 'ESA’s Jupiter Icy Moons Explorer with 85 m² cross-shaped solar wings; will become the first probe to orbit a moon of another planet (Ganymede).',
      az: 'ESA-nın 85 m² xaç formalı günəş qanadlı aparatı; başqa planetin peykinin (Qanimedin) orbitinə girən ilk zond olacaq.',
    },
    power: { en: '85 m² cross-shaped solar wings', az: '85 m² xaç formalı günəş qanadları' },
    glbUrl: null,
    modelCredit: { en: 'Engineering procedural 3D model (85 m² cross solar wings, 2.5 m HGA, RIME radar)', az: 'Mühəndis prosedural 3D modeli (85 m² xaç günəş qanadları, 2,5 m HGA, RIME radarı)' },
    swatch: '#7da8f5',
    trajColor: 0x729ef0,
  },
  {
    id: 'jwst',
    horizonsId: '-170',
    name: { en: 'JWST', az: 'JWST (Ceyms Uebb)' },
    agency: { en: 'NASA / ESA / CSA', az: 'NASA / ESA / CSA' },
    launchDate: '2021-12-25',
    target: { en: 'Sun–Earth L2 halo orbit (~1.5 M km from Earth)', az: 'Günəş–Yer L2 halo orbiti (Yerdən ~1,5 mln km)' },
    phase: { en: 'Infrared science operations at L2', az: 'L2 nöqtəsində infraqırmızı elmi müşahidələr' },
    summary: {
      en: '6.5 m gold-coated segmented infrared space telescope shielded from the Sun by a 5-layer Kapton sunshield at Sun–Earth L2.',
      az: 'Günəş–Yer L2 nöqtəsində 5 qatlı Kapton qalxanı ilə qorunan 6,5 m qızıl örtüklü seqmentli infraqırmızı kosmik teleskop.',
    },
    power: { en: '2 kW deployable solar array', az: '2 kVt açılan günəş paneli' },
    glbUrl: '/assets/models/jwst.glb',
    modelCredit: { en: 'NASA 3D Resources (James Webb Space Telescope GLB)', az: 'NASA 3D Resources (James Webb Space Telescope GLB)' },
    swatch: '#f5cf6b',
    trajColor: 0xebbf56,
  },
];

export const PROBE_BY_ID = new Map<ProbeId, ProbeCatalogEntry>(PROBES_CATALOG.map((p) => [p.id, p]));

export interface HelioTrack {
  t: number[];
  pv: number[];
}

export interface LiveProbeData {
  id: ProbeId;
  horizonsId: string;
  track: HelioTrack | null;
  traj: { t: number[]; p: number[] } | null;
  coverage: [number, number] | null;
  note: string | null;
  error: string | null;
}

export interface SolarProbesResponse {
  generated: number;
  source: string;
  probes: LiveProbeData[];
}

export interface ProbeStateSample {
  /** Heliocentric position in scene axes (km). */
  posKm: Vector3;
  /** Heliocentric velocity in scene axes (km/s). */
  velKmS: Vector3;
  /** True when simMs was inside the published Horizons live track; false if clamped to mission traj or unavailable. */
  inLiveTrack: boolean;
}

/**
 * Cubic Hermite interpolation on a heliocentric ECLIPJ2000 (t, pv) track → scene axes (km, km/s).
 * Returns null if `ms` is outside `[t[0], t[last]]`.
 */
export function sampleHelioTrack(track: HelioTrack | null, ms: number, outPos: Vector3, outVel: Vector3): boolean {
  if (!track || track.t.length < 2) return false;
  const { t, pv } = track;
  const n = t.length;
  if (ms < t[0] || ms > t[n - 1]) return false;

  // Binary search for interval [lo, lo + 1]
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (t[mid] <= ms) lo = mid;
    else hi = mid - 1;
  }

  const dtSec = (t[lo + 1] - t[lo]) / 1000;
  if (dtSec <= 0) return false;
  const u = (ms - t[lo]) / (t[lo + 1] - t[lo]);
  const u2 = u * u;
  const u3 = u2 * u;

  // Hermite basis functions
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;

  // Derivative basis for velocity (d/du / dtSec)
  const dh00 = 6 * u2 - 6 * u;
  const dh10 = 3 * u2 - 4 * u + 1;
  const dh01 = -6 * u2 + 6 * u;
  const dh11 = 3 * u2 - 2 * u;

  const i0 = lo * 6;
  const i1 = (lo + 1) * 6;
  const px = h00 * pv[i0] + h10 * dtSec * pv[i0 + 3] + h01 * pv[i1] + h11 * dtSec * pv[i1 + 3];
  const py = h00 * pv[i0 + 1] + h10 * dtSec * pv[i0 + 4] + h01 * pv[i1 + 1] + h11 * dtSec * pv[i1 + 4];
  const pz = h00 * pv[i0 + 2] + h10 * dtSec * pv[i0 + 5] + h01 * pv[i1 + 2] + h11 * dtSec * pv[i1 + 5];

  const vx = (dh00 * pv[i0] + dh01 * pv[i1]) / dtSec + dh10 * pv[i0 + 3] + dh11 * pv[i1 + 3];
  const vy = (dh00 * pv[i0 + 1] + dh01 * pv[i1 + 1]) / dtSec + dh10 * pv[i0 + 4] + dh11 * pv[i1 + 4];
  const vz = (dh00 * pv[i0 + 2] + dh01 * pv[i1 + 2]) / dtSec + dh10 * pv[i0 + 5] + dh11 * pv[i1 + 5];

  eclToScene(px, py, pz, outPos);
  eclToScene(vx, vy, vz, outVel);
  return true;
}

/**
 * Fallback linear interpolation along the full mission trajectory (still 100% real JPL Horizons vectors,
 * useful when user time-warps months/years backward or forward along the probe's real cruise!).
 */
export function sampleMissionTraj(traj: { t: number[]; p: number[] } | null, ms: number, outPos: Vector3, outVel: Vector3): boolean {
  if (!traj || traj.t.length < 2) return false;
  const { t, p } = traj;
  const n = t.length;
  if (ms < t[0] || ms > t[n - 1]) return false;

  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (t[mid] <= ms) lo = mid;
    else hi = mid - 1;
  }

  const dtSec = (t[lo + 1] - t[lo]) / 1000;
  if (dtSec <= 0) return false;
  const u = (ms - t[lo]) / (t[lo + 1] - t[lo]);
  const i0 = lo * 3;
  const i1 = (lo + 1) * 3;
  const px = p[i0] + (p[i1] - p[i0]) * u;
  const py = p[i0 + 1] + (p[i1 + 1] - p[i0 + 1]) * u;
  const pz = p[i0 + 2] + (p[i1 + 2] - p[i0 + 2]) * u;
  const vx = (p[i1] - p[i0]) / dtSec;
  const vy = (p[i1 + 1] - p[i0 + 1]) / dtSec;
  const vz = (p[i1 + 2] - p[i0 + 2]) / dtSec;
  eclToScene(px, py, pz, outPos);
  eclToScene(vx, vy, vz, outVel);
  return true;
}
