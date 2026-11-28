/**
 * Science-lab dossier data per body: temperature range, atmosphere, discovery, spacecraft, interior layers.
 * Data date 2026-11-28.
 *
 * Sources:
 *  - NSSDC = NASA NSSDC planetary fact sheets, https://nssdc.gsfc.nasa.gov/planetary/factsheet/<body>fact.html
 *    (fetched 2026-11-28; atmospheric percentages, ppm, surface pressure, temperatures and length of day are copied
 *    from them verbatim). Satellite numbers: NSSDC satellite sheets and science.nasa.gov body pages.
 *  - Interior radii are published models, not measurements (shown "≈ model" in the UI); each body cites its paper.
 *  - Length of day (solar day) is derived from the catalogue (sidereal rotation and orbital period):
 *    1 / |1/P_rot − 1/P_orbit|; it reproduces the NSSDC values (Mercury 4222.6 h, Venus 2802.0 h, Mars 24.6597 h,
 *    Pluto 153.282 h) — checked by scripts/verify_lab_data.mjs.
 * Unknown → null; never filled in.
 */
import { BODIES } from './catalog';
import type { BodyId } from './types';

export interface L {
  en: string;
  az: string;
}

export interface InteriorLayer {
  id: string;
  /** Outer radius of the layer, km from the centre. Layers are listed surface → centre. */
  outerKm: number;
  color: string;
  /** Liquid / plasma / fluid: drawn with flowing bands instead of grain. */
  fluid?: boolean;
  name: L;
  state: L;
  composition: L;
}

export interface Gas {
  /** Chemical formula (Unicode subscripts). */
  f: string;
  name: L;
  /** Percent by volume, or ppm when `ppm` is set. */
  pct?: number;
  ppm?: number;
}

export type MissionType = 'flyby' | 'orbiter' | 'lander' | 'rover' | 'probe' | 'impactor' | 'sample' | 'crewed' | 'enroute' | 'planned';

export interface Mission {
  name: string;
  agency: string;
  /** Arrival / first close encounter year (planned arrival for 'enroute' — launched — and 'planned' — not yet launched). */
  year: number;
  type: MissionType;
}

export interface LabFacts {
  temp: { min: number | null; max: number | null; note: L } | null;
  /** Surface pressure, bar (null = no surface, gas giants). */
  pressureBar: number | null;
  /** Bulk atmosphere by volume; null = none / exosphere only. */
  atmosphere: Gas[] | null;
  /** Exosphere species, or remarks on the composition. */
  atmoNote?: L;
  /** null = known since antiquity. */
  discovery: { by: L; year: number } | null;
  missions: Mission[];
  interior: { layers: InteriorLayer[]; source: string } | null;
  src: string;
}

// ── Gas names ────────────────────────────────────────────────────────────────────────────────────────────────────
const G = {
  H2: { f: 'H₂', name: { en: 'Molecular hydrogen', az: 'Molekulyar hidrogen' } },
  He: { f: 'He', name: { en: 'Helium', az: 'Helium' } },
  CH4: { f: 'CH₄', name: { en: 'Methane', az: 'Metan' } },
  NH3: { f: 'NH₃', name: { en: 'Ammonia', az: 'Ammonyak' } },
  HD: { f: 'HD', name: { en: 'Hydrogen deuteride', az: 'Hidrogen deuterid' } },
  C2H6: { f: 'C₂H₆', name: { en: 'Ethane', az: 'Etan' } },
  H2O: { f: 'H₂O', name: { en: 'Water vapour', az: 'Su buxarı' } },
  N2: { f: 'N₂', name: { en: 'Nitrogen', az: 'Azot' } },
  O2: { f: 'O₂', name: { en: 'Oxygen', az: 'Oksigen' } },
  Ar: { f: 'Ar', name: { en: 'Argon', az: 'Arqon' } },
  CO2: { f: 'CO₂', name: { en: 'Carbon dioxide', az: 'Karbon qazı' } },
  CO: { f: 'CO', name: { en: 'Carbon monoxide', az: 'Dəm qazı' } },
  SO2: { f: 'SO₂', name: { en: 'Sulfur dioxide', az: 'Kükürd dioksid' } },
  Ne: { f: 'Ne', name: { en: 'Neon', az: 'Neon' } },
  NO: { f: 'NO', name: { en: 'Nitric oxide', az: 'Azot oksidi' } },
} as const;
type GK = keyof typeof G;
const gas = (k: GK, pct: number): Gas => ({ ...G[k], pct });
const ppm = (k: GK, v: number): Gas => ({ ...G[k], ppm: v });

// ── Layer palette (shared across bodies so the same material reads the same everywhere) ─────────────────────────
const C = {
  crust: '#a08d77',
  mantle: '#c8582c',
  mantleDeep: '#d9692e',
  melt: '#ff7a2a',
  outerCore: '#ffa53a',
  innerCore: '#fff1bd',
  ice: '#d5ecf7',
  hpIce: '#9cc7e2',
  ocean: '#2c7fd6',
  rock: '#8a6e57',
  hydrated: '#7b6a5c',
  molecular: '#e3c79a',
  metallicH: '#8f9fd6',
  diluteCore: '#b5683f',
  iceMantle: '#5fb4c9',
  envelopeIce: '#9fd9e4',
  convective: '#ff9b3d',
  radiative: '#ffcf5e',
  sunCore: '#fff6d8',
};

const layer = (id: string, outerKm: number, color: string, en: string, az: string, stateEn: string, stateAz: string, compEn: string, compAz: string, fluid = false): InteriorLayer => ({
  id,
  outerKm,
  color,
  fluid,
  name: { en, az },
  state: { en: stateEn, az: stateAz },
  composition: { en: compEn, az: compAz },
});

const NSSDC = (b: string) => `NASA NSSDC ${b} fact sheet (nssdc.gsfc.nasa.gov/planetary/factsheet/${b.toLowerCase()}fact.html)`;
const SCI = (b: string) => `science.nasa.gov/${b.toLowerCase()}`;

const VOY1 = (y: number): Mission => ({ name: 'Voyager 1', agency: 'NASA', year: y, type: 'flyby' });
const VOY2 = (y: number): Mission => ({ name: 'Voyager 2', agency: 'NASA', year: y, type: 'flyby' });
const JUNO: Mission = { name: 'Juno', agency: 'NASA', year: 2016, type: 'orbiter' };
/** Jupiter / Saturn orbiters at a moon: first close flyby of that moon. */
const fly = (name: string, agency: string, year: number): Mission => ({ name, agency, year, type: 'flyby' });
const CLIPPER: Mission = { name: 'Europa Clipper', agency: 'NASA', year: 2030, type: 'enroute' };
const JUICE: Mission = { name: 'JUICE', agency: 'ESA', year: 2031, type: 'enroute' };
const CASSINI: Mission = { name: 'Cassini', agency: 'NASA/ESA/ASI', year: 2004, type: 'orbiter' };

const HERSCHEL = { en: 'William Herschel', az: 'Uilyam Herşel' };
const GALILEI = { en: 'Galileo Galilei', az: 'Qalileo Qaliley' };
const HALL = { en: 'Asaph Hall', az: 'Asaf Holl' };
const BROWN = { en: 'Michael Brown, Chad Trujillo, David Rabinowitz', az: 'Maykl Braun, Çad Truxilyo, Devid Rabinoviç' };

const T = (min: number | null, max: number | null, en: string, az: string) => ({ min, max, note: { en, az } });

export const LAB: Record<BodyId, LabFacts> = {
  sun: {
    temp: T(4127, 15_710_000, 'top of the photosphere (4400 K) … centre (1.571 × 10⁷ K); effective 5772 K', 'fotosferin üstü (4400 K) … mərkəz (1,571 × 10⁷ K); effektiv 5772 K'),
    pressureBar: null,
    atmosphere: null,
    atmoNote: { en: 'Photosphere by mass: hydrogen ≈ 73 %, helium ≈ 25 %, heavier elements ≈ 2 % (NSSDC photosphere composition).', az: 'Fotosfer (kütləyə görə): hidrogen ≈ 73 %, helium ≈ 25 %, ağır elementlər ≈ 2 % (NSSDC).' },
    discovery: null,
    missions: [
      { name: 'SOHO', agency: 'ESA/NASA', year: 1996, type: 'orbiter' },
      { name: 'SDO', agency: 'NASA', year: 2010, type: 'orbiter' },
      { name: 'Parker Solar Probe', agency: 'NASA', year: 2018, type: 'probe' },
      { name: 'Solar Orbiter', agency: 'ESA/NASA', year: 2020, type: 'orbiter' },
    ],
    interior: {
      source: 'Helioseismology: convection-zone base 0.713 R☉ (Christensen-Dalsgaard, Gough & Thompson 1991, ApJ 378:413); core ≈ 0–0.25 R☉ (NASA)',
      layers: [
        layer('convective', 695_700, C.convective, 'Convective zone', 'Konvektiv zona', 'Plasma, boiling convection cells', 'Plazma, qaynayan konveksiya hüceyrələri', 'Ionised H and He; energy carried by rising hot plasma', 'İonlaşmış H və He; enerjini qalxan isti plazma daşıyır', true),
        layer('radiative', 496_000, C.radiative, 'Radiative zone', 'Radiativ zona', 'Dense plasma', 'Sıx plazma', 'Photons random-walk outward for ~10⁵ years', 'Fotonlar ~10⁵ il ərzində təsadüfi yolla xaricə çıxır', true),
        layer('core', 174_000, C.sunCore, 'Core', 'Nüvə', 'Plasma, 1.57 × 10⁷ K, 150 g/cm³', 'Plazma, 1,57 × 10⁷ K, 150 q/sm³', 'Hydrogen fusing into helium (p–p chain)', 'Hidrogen heliuma çevrilir (p–p zənciri)', true),
      ],
    },
    src: NSSDC('Sun'),
  },

  mercury: {
    temp: T(-173, 452, 'night side ≈ 100 K; sunward side 590–725 K (NSSDC); mean 167 °C', 'gecə tərəfi ≈ 100 K; Günəşə baxan tərəf 590–725 K (NSSDC); orta 167 °C'),
    pressureBar: 5e-15,
    atmosphere: null,
    atmoNote: { en: 'Exosphere only: sodium, magnesium, oxygen, hydrogen, potassium, calcium (NSSDC column abundances).', az: 'Yalnız ekzosfer: natrium, maqnezium, oksigen, hidrogen, kalium, kalsium (NSSDC).' },
    discovery: null,
    missions: [
      { name: 'Mariner 10', agency: 'NASA', year: 1974, type: 'flyby' },
      { name: 'MESSENGER', agency: 'NASA', year: 2011, type: 'orbiter' },
      { name: 'BepiColombo', agency: 'ESA/JAXA', year: 2026, type: 'orbiter' },
    ],
    interior: {
      source: 'Crust 26 ± 11 km (Padovan et al. 2015, GRL); core radius 2020 ± 30 km (Hauck et al. 2013, JGR); solid inner core 0.3–0.7 of the core radius (Genova et al. 2019, GRL) — drawn at ≈ 1000 km',
      layers: [
        layer('crust', 2439.7, C.crust, 'Crust', 'Qabıq', 'Solid', 'Bərk', 'Silicate rock, low in iron', 'Dəmirdə kasıb silikat süxur'),
        layer('mantle', 2414, C.mantle, 'Mantle', 'Mantiya', 'Solid', 'Bərk', 'Silicates; possibly an FeS layer at its base', 'Silikatlar; dibində ehtimal ki FeS qatı'),
        layer('outerCore', 2020, C.outerCore, 'Liquid outer core', 'Maye xarici nüvə', 'Liquid', 'Maye', 'Molten iron with light elements; drives a weak magnetic field', 'Yüngül elementli ərimiş dəmir; zəif maqnit sahəsi yaradır', true),
        layer('innerCore', 1000, C.innerCore, 'Solid inner core', 'Bərk daxili nüvə', 'Solid (size uncertain)', 'Bərk (ölçüsü dəqiq deyil)', 'Iron–nickel', 'Dəmir–nikel'),
      ],
    },
    src: `${NSSDC('Mercury')}; night temperature: ${SCI('mercury')}`,
  },

  venus: {
    temp: T(464, 464, 'diurnal range ≈ 0 (NSSDC): the thick CO₂ atmosphere keeps day and night at 737 K', 'gündəlik fərq ≈ 0 (NSSDC): qalın CO₂ atmosferi gecə-gündüzü 737 K-də saxlayır'),
    pressureBar: 92,
    atmosphere: [gas('CO2', 96.5), gas('N2', 3.5), ppm('SO2', 150), ppm('Ar', 70), ppm('H2O', 20), ppm('CO', 17), ppm('He', 12), ppm('Ne', 7)],
    discovery: null,
    missions: [
      { name: 'Mariner 2', agency: 'NASA', year: 1962, type: 'flyby' },
      { name: 'Venera 7', agency: 'USSR', year: 1970, type: 'lander' },
      { name: 'Venera 9', agency: 'USSR', year: 1975, type: 'lander' },
      { name: 'Magellan', agency: 'NASA', year: 1990, type: 'orbiter' },
      { name: 'Venus Express', agency: 'ESA', year: 2006, type: 'orbiter' },
      { name: 'Akatsuki', agency: 'JAXA', year: 2015, type: 'orbiter' },
    ],
    interior: {
      source: 'Earth-like layering assumed; moment of inertia 0.337 ± 0.024 (Margot et al. 2021, Nat. Astron.) → core radius ≈ 3000 km, state unknown; crust ≈ 30 km',
      layers: [
        layer('crust', 6051.8, C.crust, 'Crust', 'Qabıq', 'Solid', 'Bərk', 'Basaltic rock', 'Bazalt süxur'),
        layer('mantle', 6022, C.mantle, 'Mantle', 'Mantiya', 'Solid, convecting', 'Bərk, konveksiya edən', 'Silicate rock (olivine, pyroxene)', 'Silikat süxur (olivin, piroksen)'),
        layer('core', 3000, C.outerCore, 'Core', 'Nüvə', 'Liquid or solid — unknown', 'Maye və ya bərk — məlum deyil', 'Iron–nickel; no global magnetic field', 'Dəmir–nikel; qlobal maqnit sahəsi yoxdur'),
      ],
    },
    src: NSSDC('Venus'),
  },

  earth: {
    temp: T(-89.2, 56.7, 'WMO records: Vostok station 1983, Death Valley 1913; NSSDC mean 15 °C', 'ÜMT rekordları: Vostok stansiyası 1983, Ölüm vadisi 1913; NSSDC ortası 15 °C'),
    pressureBar: 1.014,
    atmosphere: [gas('N2', 78.08), gas('O2', 20.95), gas('Ar', 0.934), ppm('CO2', 420), ppm('Ne', 18.18), ppm('He', 5.24), ppm('CH4', 1.94)],
    atmoNote: { en: 'Dry air by volume; water vapour adds up to ~4 % near the surface.', az: 'Quru hava (həcmcə); su buxarı səthdə ~4 %-ə qədər əlavə edir.' },
    discovery: null,
    missions: [
      { name: 'Sputnik 1', agency: 'USSR', year: 1957, type: 'orbiter' },
      { name: 'Explorer 1', agency: 'NASA', year: 1958, type: 'orbiter' },
      { name: 'Landsat 1', agency: 'NASA/USGS', year: 1972, type: 'orbiter' },
      { name: 'Terra', agency: 'NASA', year: 1999, type: 'orbiter' },
      { name: 'DSCOVR', agency: 'NOAA/NASA', year: 2015, type: 'orbiter' },
    ],
    interior: {
      source: 'PREM (Dziewonski & Anderson 1981): Moho 35 km, 410 / 660 km discontinuities, CMB 3480 km, ICB 1221.5 km radius',
      layers: [
        layer('crust', 6371, C.crust, 'Crust', 'Yer qabığı', 'Solid, brittle', 'Bərk, kövrək', 'Granite (continents), basalt (oceans)', 'Qranit (materiklər), bazalt (okeanlar)'),
        layer('upperMantle', 6336, C.mantle, 'Upper mantle', 'Üst mantiya', 'Solid; plastic asthenosphere', 'Bərk; plastik astenosfer', 'Peridotite: olivine, pyroxene, garnet', 'Peridotit: olivin, piroksen, qranat'),
        layer('transition', 5961, C.mantleDeep, 'Transition zone', 'Keçid zonası', 'Solid', 'Bərk', 'Wadsleyite, ringwoodite', 'Vadsleyit, rinqvudit'),
        layer('lowerMantle', 5711, '#c24a26', 'Lower mantle', 'Alt mantiya', 'Solid, slowly convecting', 'Bərk, yavaş konveksiya', 'Bridgmanite, ferropericlase', 'Bricmanit, ferroperiklaz'),
        layer('outerCore', 3480, C.outerCore, 'Outer core', 'Xarici nüvə', 'Liquid — the geodynamo', 'Maye — geodinamo', 'Molten iron–nickel + light elements', 'Ərimiş dəmir–nikel + yüngül elementlər', true),
        layer('innerCore', 1221.5, C.innerCore, 'Inner core', 'Daxili nüvə', 'Solid', 'Bərk', 'Iron–nickel alloy', 'Dəmir–nikel ərintisi'),
      ],
    },
    src: NSSDC('Earth'),
  },

  mars: {
    temp: T(-153, 20, 'polar winter night … summer noon at the equator; Viking 1 site −89 … −31 °C (NSSDC)', 'qütb qışı gecəsi … ekvatorda yay günortası; Viking 1 yeri −89 … −31 °C (NSSDC)'),
    pressureBar: 0.00636,
    atmosphere: [gas('CO2', 95.1), gas('N2', 2.59), gas('Ar', 1.94), gas('O2', 0.16), gas('CO', 0.06), ppm('H2O', 210), ppm('NO', 100)],
    atmoNote: { en: 'Pressure varies 4.0–8.7 mbar with the seasons as CO₂ freezes onto the poles.', az: 'Təzyiq fəsillərə görə 4,0–8,7 mbar dəyişir: CO₂ qütblərdə donur.' },
    discovery: null,
    missions: [
      { name: 'Mariner 4', agency: 'NASA', year: 1965, type: 'flyby' },
      { name: 'Viking 1', agency: 'NASA', year: 1976, type: 'lander' },
      { name: 'Mars Pathfinder', agency: 'NASA', year: 1997, type: 'rover' },
      { name: 'Mars Reconnaissance Orbiter', agency: 'NASA', year: 2006, type: 'orbiter' },
      { name: 'Curiosity', agency: 'NASA', year: 2012, type: 'rover' },
      { name: 'Perseverance', agency: 'NASA', year: 2021, type: 'rover' },
      { name: 'Tianwen-1 / Zhurong', agency: 'CNSA', year: 2021, type: 'rover' },
    ],
    interior: {
      source: 'InSight seismology: crust 24–72 km (Knapmeyer-Endrun et al. 2021, Science); NSSDC core radius 1830 km; recent results: liquid core 1650–1675 km under a ≈150 km basal molten silicate layer (Samuel et al. 2023; Khan et al. 2023, Nature)',
      layers: [
        layer('crust', 3389.5, C.crust, 'Crust', 'Qabıq', 'Solid', 'Bərk', 'Basalt, iron-oxide rich', 'Dəmir oksidi ilə zəngin bazalt'),
        layer('mantle', 3340, C.mantle, 'Mantle', 'Mantiya', 'Solid', 'Bərk', 'Iron-rich silicates', 'Dəmirlə zəngin silikatlar'),
        layer('meltLayer', 1830, C.melt, 'Basal molten silicate layer', 'Dib ərimiş silikat qatı', 'Molten', 'Ərimiş', 'Liquid silicate rock (InSight, 2023)', 'Maye silikat süxur (InSight, 2023)', true),
        layer('core', 1675, C.outerCore, 'Liquid core', 'Maye nüvə', 'Liquid', 'Maye', 'Iron with sulfur, oxygen, carbon, hydrogen', 'Kükürd, oksigen, karbon, hidrogenli dəmir', true),
      ],
    },
    src: NSSDC('Mars'),
  },

  jupiter: {
    temp: T(-161, -108, '0.1 bar level … 1 bar level (NSSDC); hotter with depth', '0,1 bar səviyyəsi … 1 bar səviyyəsi (NSSDC); dərinlikdə isti'),
    pressureBar: null,
    atmosphere: [gas('H2', 89.8), gas('He', 10.2), ppm('CH4', 3000), ppm('NH3', 260), ppm('HD', 28), ppm('C2H6', 5.8), ppm('H2O', 4)],
    atmoNote: { en: 'Clouds: ammonia ice, water ice, ammonium hydrosulfide (NSSDC).', az: 'Buludlar: ammonyak buzu, su buzu, ammonium hidrosulfid (NSSDC).' },
    discovery: null,
    missions: [
      { name: 'Pioneer 10', agency: 'NASA', year: 1973, type: 'flyby' },
      VOY1(1979),
      VOY2(1979),
      { name: 'Galileo (+ probe)', agency: 'NASA', year: 1995, type: 'orbiter' },
      JUNO,
      CLIPPER,
      JUICE,
    ],
    interior: {
      source: 'Hydrogen turns metallic near 0.8 R (≈ 1.5–2 Mbar); Juno gravity: a dilute core reaching ≈ 0.3–0.5 R (Wahl et al. 2017, GRL; Militzer et al. 2022, PSJ) — drawn at 0.8 R and 0.4 R',
      layers: [
        layer('molecular', 69_911, C.molecular, 'Molecular H₂ / He envelope', 'Molekulyar H₂ / He örtüyü', 'Gas → supercritical fluid', 'Qaz → superkritik maye', 'H₂ 89.8 %, He 10.2 %; cloud decks on top', 'H₂ 89,8 %, He 10,2 %; üstdə bulud qatları', true),
        layer('metallicH', 55_900, C.metallicH, 'Liquid metallic hydrogen', 'Maye metallik hidrogen', 'Electrically conducting fluid', 'Elektrik keçirən maye', 'Hydrogen squeezed into a metal; source of the magnetic field', 'Metala çevrilmiş hidrogen; maqnit sahəsinin mənbəyi', true),
        layer('diluteCore', 28_000, C.diluteCore, 'Dilute ("fuzzy") core', 'Seyrək ("bulanıq") nüvə', 'Hot dense fluid mixture', 'İsti sıx maye qarışıq', 'Rock and ice dissolved in metallic hydrogen', 'Metallik hidrogendə həll olmuş qaya və buz', true),
      ],
    },
    src: NSSDC('Jupiter'),
  },

  saturn: {
    temp: T(-189, -139, '0.1 bar level … 1 bar level (NSSDC)', '0,1 bar səviyyəsi … 1 bar səviyyəsi (NSSDC)'),
    pressureBar: null,
    atmosphere: [gas('H2', 96.3), gas('He', 3.25), ppm('CH4', 4500), ppm('NH3', 125), ppm('HD', 110), ppm('C2H6', 7)],
    atmoNote: { en: 'Helium is depleted at the top: it rains down into the metallic-hydrogen layer.', az: 'Üst qatda helium azdır: metallik hidrogen qatına "yağır".' },
    discovery: null,
    missions: [{ name: 'Pioneer 11', agency: 'NASA', year: 1979, type: 'flyby' }, VOY1(1980), VOY2(1981), CASSINI],
    interior: {
      source: 'Hydrogen turns metallic near 2 Mbar (≈ 0.6–0.7 R, drawn at 0.67 R); ring seismology: a diffuse, stably stratified core of ≈ 17 Earth masses reaching ≈ 0.6 R (Mankovich & Fuller 2021, Nat. Astron.)',
      layers: [
        layer('molecular', 58_232, C.molecular, 'Molecular H₂ / He envelope', 'Molekulyar H₂ / He örtüyü', 'Gas → supercritical fluid', 'Qaz → superkritik maye', 'H₂ 96.3 %, He 3.25 %', 'H₂ 96,3 %, He 3,25 %', true),
        layer('metallicH', 39_000, C.metallicH, 'Liquid metallic hydrogen + helium rain', 'Maye metallik hidrogen + helium yağışı', 'Electrically conducting fluid', 'Elektrik keçirən maye', 'Metallic hydrogen; helium droplets sink through it', 'Metallik hidrogen; helium damcıları içində batır', true),
        layer('diluteCore', 34_900, C.diluteCore, 'Diffuse core', 'Diffuz nüvə', 'Dense, stably stratified fluid', 'Sıx, sabit təbəqələşmiş maye', 'Rock and ice dissolved in metallic hydrogen, denser toward the centre', 'Metallik hidrogendə həll olmuş qaya və buz; mərkəzə doğru sıxlaşır', true),
      ],
    },
    src: NSSDC('Saturn'),
  },

  uranus: {
    temp: T(-220, -197, '0.1 bar level … 1 bar level (NSSDC)', '0,1 bar səviyyəsi … 1 bar səviyyəsi (NSSDC)'),
    pressureBar: null,
    atmosphere: [gas('H2', 82.5), gas('He', 15.2), gas('CH4', 2.3), ppm('HD', 148)],
    atmoNote: { en: 'Methane absorbs red light: hence the cyan colour.', az: 'Metan qırmızı işığı udur: rəngi buna görə mavi-yaşıldır.' },
    discovery: { by: HERSCHEL, year: 1781 },
    missions: [VOY2(1986)],
    interior: {
      source: 'Three-layer model (NASA; Helled et al. 2020, Space Sci. Rev.): H/He envelope to ≈ 0.8 R, water–ammonia–methane fluid mantle, rocky core ≈ 0.2 R',
      layers: [
        layer('envelope', 25_362, C.envelopeIce, 'H₂ / He / CH₄ envelope', 'H₂ / He / CH₄ örtüyü', 'Gas → fluid', 'Qaz → maye', 'Hydrogen, helium, methane', 'Hidrogen, helium, metan', true),
        layer('iceMantle', 20_300, C.iceMantle, '"Icy" mantle', '"Buzlu" mantiya', 'Hot, dense fluid', 'İsti, sıx maye', 'Water, ammonia, methane (ionic fluid)', 'Su, ammonyak, metan (ion mayesi)', true),
        layer('core', 5_100, C.rock, 'Rocky core', 'Qayalı nüvə', 'Solid', 'Bərk', 'Silicates and iron–nickel', 'Silikatlar və dəmir–nikel'),
      ],
    },
    src: NSSDC('Uranus'),
  },

  neptune: {
    temp: T(-218, -201, '0.1 bar level … 1 bar level (NSSDC)', '0,1 bar səviyyəsi … 1 bar səviyyəsi (NSSDC)'),
    pressureBar: null,
    atmosphere: [gas('H2', 80.0), gas('He', 19.0), gas('CH4', 1.5), ppm('HD', 192), ppm('C2H6', 1.5)],
    discovery: { by: { en: 'Johann Galle (predicted by Urbain Le Verrier)', az: 'İohann Qalle (Urben Leverye proqnozu ilə)' }, year: 1846 },
    missions: [VOY2(1989)],
    interior: {
      source: 'Three-layer model (NASA; Helled et al. 2020, Space Sci. Rev.): envelope to ≈ 0.85 R, water–ammonia–methane fluid mantle, rocky core about Earth-sized',
      layers: [
        layer('envelope', 24_622, C.envelopeIce, 'H₂ / He / CH₄ envelope', 'H₂ / He / CH₄ örtüyü', 'Gas → fluid', 'Qaz → maye', 'Hydrogen, helium, methane', 'Hidrogen, helium, metan', true),
        layer('iceMantle', 20_900, C.iceMantle, '"Icy" mantle', '"Buzlu" mantiya', 'Hot, dense fluid', 'İsti, sıx maye', 'Water, ammonia, methane (ionic fluid)', 'Su, ammonyak, metan (ion mayesi)', true),
        layer('core', 6_200, C.rock, 'Rocky core', 'Qayalı nüvə', 'Solid', 'Bərk', 'Silicates and iron–nickel (≈ Earth-sized)', 'Silikatlar və dəmir–nikel (≈ Yer ölçüsündə)'),
      ],
    },
    src: NSSDC('Neptune'),
  },

  pluto: {
    temp: T(-247, -233, 'surface 24–38 K (NSSDC)', 'səth 24–38 K (NSSDC)'),
    pressureBar: 1.3e-5,
    atmosphere: [gas('N2', 99), gas('CH4', 0.5), gas('CO', 0.05)],
    atmoNote: { en: 'Trace HCN and C₂Hₓ hydrocarbons; blue haze layers seen by New Horizons.', az: 'İz miqdarda HCN və C₂Hₓ karbohidrogenləri; New Horizons mavi duman qatları görüb.' },
    discovery: { by: { en: 'Clyde Tombaugh', az: 'Klayd Tombo' }, year: 1930 },
    missions: [{ name: 'New Horizons', agency: 'NASA', year: 2015, type: 'flyby' }],
    interior: {
      source: 'New Horizons: water-ice shell over a probable subsurface ocean, rocky core ≈ 850 km (Nimmo et al. 2016, Nature; ocean unconfirmed)',
      layers: [
        layer('iceShell', 1188.3, C.ice, 'Water-ice shell', 'Su buzu qabığı', 'Solid', 'Bərk', 'H₂O ice under a N₂ / CH₄ / CO frost veneer', 'N₂ / CH₄ / CO şaxtası altında H₂O buzu'),
        layer('ocean', 950, C.ocean, 'Subsurface ocean (probable)', 'Buzaltı okean (ehtimal)', 'Liquid', 'Maye', 'Salty, ammonia-bearing water', 'Duzlu, ammonyaklı su', true),
        layer('core', 850, C.rock, 'Rocky core', 'Qayalı nüvə', 'Solid', 'Bərk', 'Silicates', 'Silikatlar'),
      ],
    },
    src: NSSDC('Pluto'),
  },

  ceres: {
    temp: T(-143, -38, 'Dawn: ≈ 130 K at night … ≈ 235 K at the subsolar point', 'Dawn: gecə ≈ 130 K … Günəş altı nöqtədə ≈ 235 K'),
    pressureBar: null,
    atmosphere: null,
    atmoNote: { en: 'Transient water-vapour exosphere (Herschel, Küppers et al. 2014).', az: 'Keçici su buxarı ekzosferi (Herschel, Küppers və b. 2014).' },
    discovery: { by: { en: 'Giuseppe Piazzi', az: 'Cüzeppe Piatsi' }, year: 1801 },
    missions: [{ name: 'Dawn', agency: 'NASA', year: 2015, type: 'orbiter' }],
    interior: {
      source: 'Dawn gravity: ≈ 40 km crust of ice, salts and hydrated rock over a brine-rich rocky mantle (Ermakov et al. 2017, JGR Planets)',
      layers: [
        layer('crust', 469.7, C.crust, 'Crust', 'Qabıq', 'Solid', 'Bərk', 'Water ice, salts, clays', 'Su buzu, duzlar, gillər'),
        layer('mantle', 429, C.hydrated, 'Mantle', 'Mantiya', 'Solid, brine pockets', 'Bərk, duzlu su cibləri', 'Hydrated silicates (mud-like rock)', 'Hidratlaşmış silikatlar (palçığabənzər süxur)'),
      ],
    },
    src: `${SCI('ceres')}; NASA Dawn mission results`,
  },

  eris: {
    temp: T(-243, -217, 'ranges with its 557-year eccentric orbit (≈ 30–56 K)', '557 illik eksentrik orbitlə dəyişir (≈ 30–56 K)'),
    pressureBar: null,
    atmosphere: null,
    atmoNote: { en: 'Its nitrogen atmosphere is frozen on the surface at its present distance (≈ 96 AU).', az: 'Hazırkı məsafədə (≈ 96 AB) azot atmosferi səthdə donmuş haldadır.' },
    discovery: { by: BROWN, year: 2005 },
    missions: [],
    interior: null,
    src: SCI('eris'),
  },

  haumea: {
    temp: T(-241, -241, '≈ 32 K (equilibrium estimate)', '≈ 32 K (tarazlıq qiymətləndirməsi)'),
    pressureBar: null,
    atmosphere: null,
    discovery: { by: { en: 'J. L. Ortiz team, Sierra Nevada (2003 images, announced 2005; MPC credit) / M. Brown team (2004 images)', az: 'X. L. Ortis komandası, Sierra Nevada (2003 təsvirləri, 2005-də elan; MPC) / M. Braun komandası (2004 təsvirləri)' }, year: 2003 },
    missions: [],
    interior: null,
    src: SCI('haumea'),
  },

  makemake: {
    temp: T(-243, -243, '≈ 30 K (equilibrium estimate)', '≈ 30 K (tarazlıq qiymətləndirməsi)'),
    pressureBar: null,
    atmosphere: null,
    discovery: { by: BROWN, year: 2005 },
    missions: [],
    interior: null,
    src: SCI('makemake'),
  },

  moon: {
    temp: T(-248, 117, 'shadowed polar craters ≈ 25 K (LRO Diviner) … equatorial noon 390 K; equator at night 95 K (NSSDC)', 'kölgəli qütb kraterləri ≈ 25 K (LRO Diviner) … ekvatorda günorta 390 K; ekvatorda gecə 95 K (NSSDC)'),
    pressureBar: 3e-15,
    atmosphere: null,
    atmoNote: { en: 'Exosphere (night): helium-4, neon-20, hydrogen, argon-40 (NSSDC estimates, ≈ 10⁵ particles/cm³).', az: 'Ekzosfer (gecə): helium-4, neon-20, hidrogen, arqon-40 (NSSDC, ≈ 10⁵ hissəcik/sm³).' },
    discovery: null,
    missions: [
      { name: 'Luna 2', agency: 'USSR', year: 1959, type: 'impactor' },
      { name: 'Luna 9', agency: 'USSR', year: 1966, type: 'lander' },
      { name: 'Apollo 11', agency: 'NASA', year: 1969, type: 'crewed' },
      { name: 'Lunar Reconnaissance Orbiter', agency: 'NASA', year: 2009, type: 'orbiter' },
      { name: "Chang'e 4", agency: 'CNSA', year: 2019, type: 'rover' },
      { name: 'Chandrayaan-3', agency: 'ISRO', year: 2023, type: 'lander' },
    ],
    interior: {
      source: 'GRAIL crust 34–43 km (Wieczorek et al. 2013, Science); Apollo seismic re-analysis: partial-melt layer to 480 km, fluid outer core 330 km, solid inner core 240 km (Weber et al. 2011, Science)',
      layers: [
        layer('crust', 1737.4, C.crust, 'Crust', 'Qabıq', 'Solid', 'Bərk', 'Anorthosite highlands, basalt maria', 'Anortozit dağlıqlar, bazalt dənizlər'),
        layer('mantle', 1697, C.mantle, 'Mantle', 'Mantiya', 'Solid', 'Bərk', 'Olivine, pyroxene', 'Olivin, piroksen'),
        layer('partialMelt', 480, C.melt, 'Partial-melt layer', 'Qismən ərimiş qat', 'Partly molten', 'Qismən ərimiş', 'Silicate with 5–30 % melt', '5–30 % ərintili silikat', true),
        layer('outerCore', 330, C.outerCore, 'Fluid outer core', 'Maye xarici nüvə', 'Liquid', 'Maye', 'Iron with sulfur', 'Kükürdlü dəmir', true),
        layer('innerCore', 240, C.innerCore, 'Solid inner core', 'Bərk daxili nüvə', 'Solid', 'Bərk', 'Iron', 'Dəmir'),
      ],
    },
    src: NSSDC('Moon'),
  },

  io: {
    temp: T(-183, 1600, 'night ≈ 90 K, average ≈ −130 °C; active lava up to ≈ 1600 °C (Galileo)', 'gecə ≈ 90 K, orta ≈ −130 °C; aktiv lava ≈ 1600 °C-yə qədər (Galileo)'),
    pressureBar: 1e-9,
    atmosphere: [gas('SO2', 90)],
    atmoNote: { en: 'Patchy volcanic SO₂ atmosphere (~1 nbar) with SO, S, O, NaCl; it freezes out in Jupiter’s shadow.', az: 'Yamaq-yamaq vulkanik SO₂ atmosferi (~1 nbar), SO, S, O, NaCl ilə; Yupiterin kölgəsində donur.' },
    discovery: { by: GALILEI, year: 1610 },
    missions: [VOY1(1979), fly('Galileo', 'NASA', 1995), fly('Juno', 'NASA', 2023)],
    interior: {
      source: 'Galileo gravity: iron / iron-sulfide core 650–950 km (Anderson et al. 2001, JGR) — drawn ≈ 900 km; Juno tides rule out a shallow global magma ocean: a mostly solid mantle with local melt feeds the volcanoes (Park et al. 2024, Nature); lithosphere ≈ 30–50 km',
      layers: [
        layer('crust', 1821.49, C.crust, 'Lithosphere', 'Litosfer', 'Solid', 'Bərk', 'Silicate rock coated with sulfur and SO₂ frost', 'Kükürd və SO₂ şaxtası ilə örtülü silikat süxur'),
        layer('mantle', 1780, C.mantle, 'Mantle', 'Mantiya', 'Mostly solid, local melt pockets', 'Əsasən bərk, yerli ərinti cibləri', 'Silicate rock; magma rises to 400+ volcanoes', 'Silikat süxur; maqma 400-dən çox vulkana qalxır'),
        layer('core', 900, C.outerCore, 'Iron core', 'Dəmir nüvə', 'Possibly liquid', 'Ehtimal ki maye', 'Iron and iron sulfide', 'Dəmir və dəmir sulfid'),
      ],
    },
    src: `${SCI('io')}; NASA NSSDC Jovian satellite fact sheet`,
  },

  europa: {
    temp: T(-220, -160, 'poles … equator (NASA)', 'qütblər … ekvator (NASA)'),
    pressureBar: 1e-12,
    atmosphere: null,
    atmoNote: { en: 'Thin oxygen (O₂) exosphere made by radiation splitting surface ice.', az: 'Radiasiyanın səth buzunu parçalaması ilə yaranan nazik oksigen (O₂) ekzosferi.' },
    discovery: { by: GALILEI, year: 1610 },
    missions: [VOY2(1979), fly('Galileo', 'NASA', 1996), fly('Juno', 'NASA', 2022), { ...CLIPPER, year: 2031 }, { ...JUICE, year: 2032 }],
    interior: {
      source: 'Galileo gravity + magnetometer: 80–170 km H₂O layer (Anderson et al. 1998, Science), induced field from a salty ocean (Kivelson et al. 2000); ice shell ≈ 20–25 km (Howell 2021, PSJ) — drawn 25 km ice, 75 km ocean, iron core ≈ 600 km',
      layers: [
        layer('iceShell', 1560.8, C.ice, 'Ice shell', 'Buz qabığı', 'Solid', 'Bərk', 'Water ice, cracked and resurfaced', 'Çatlamış və yenilənən su buzu'),
        layer('ocean', 1536, C.ocean, 'Subsurface ocean', 'Buzaltı okean', 'Liquid water', 'Maye su', 'Salty water — about twice Earth’s ocean volume', 'Duzlu su — Yer okeanlarının təxminən iki qatı həcmində', true),
        layer('mantle', 1461, C.rock, 'Rocky mantle', 'Qayalı mantiya', 'Solid', 'Bərk', 'Silicate rock', 'Silikat süxur'),
        layer('core', 600, C.outerCore, 'Iron core', 'Dəmir nüvə', 'Metallic', 'Metallik', 'Iron and iron sulfide', 'Dəmir və dəmir sulfid'),
      ],
    },
    src: `${SCI('europa')}; NASA NSSDC Jovian satellite fact sheet`,
  },

  ganymede: {
    temp: T(-183, -113, 'NASA: day-side range', 'NASA: gündüz tərəfin aralığı'),
    pressureBar: null,
    atmosphere: null,
    atmoNote: { en: 'Thin oxygen exosphere; Ganymede has its own magnetic field (the only moon with one).', az: 'Nazik oksigen ekzosferi; Qanimedin öz maqnit sahəsi var (bunu olan yeganə peyk).' },
    discovery: { by: GALILEI, year: 1610 },
    missions: [VOY1(1979), fly('Galileo', 'NASA', 1996), fly('Juno', 'NASA', 2021), { ...JUICE, year: 2034, type: 'enroute' }],
    interior: {
      source: 'Galileo gravity: iron core, silicate mantle, ≈ 800 km ice-rich layer (Anderson et al. 1996, Nature); auroral oscillation: salty ocean ≈ 150 km below the surface (Saur et al. 2015, JGR) — drawn ≈ 150 km ice, ≈ 100 km ocean',
      layers: [
        layer('iceShell', 2631.2, C.ice, 'Ice I shell', 'Buz I qabığı', 'Solid', 'Bərk', 'Water ice', 'Su buzu'),
        layer('ocean', 2481, C.ocean, 'Subsurface ocean', 'Buzaltı okean', 'Liquid water', 'Maye su', 'Salty water', 'Duzlu su', true),
        layer('hpIce', 2381, C.hpIce, 'High-pressure ice', 'Yüksək təzyiqli buz', 'Solid', 'Bərk', 'Ice phases V–VI', 'Buzun V–VI fazaları'),
        layer('mantle', 1830, C.rock, 'Rocky mantle', 'Qayalı mantiya', 'Solid', 'Bərk', 'Silicate rock', 'Silikat süxur'),
        layer('core', 650, C.outerCore, 'Iron core', 'Dəmir nüvə', 'Liquid outer part — powers the magnetic field', 'Xarici hissəsi maye — maqnit sahəsini yaradır', 'Iron and iron sulfide', 'Dəmir və dəmir sulfid', true),
      ],
    },
    src: `${SCI('ganymede')}; NASA NSSDC Jovian satellite fact sheet`,
  },

  callisto: {
    temp: T(-193, -108, '≈ 80–165 K (NASA)', '≈ 80–165 K (NASA)'),
    pressureBar: null,
    atmosphere: null,
    atmoNote: { en: 'Very thin CO₂ and O₂ exosphere (Carlson 1999; Cunningham et al. 2015).', az: 'Çox nazik CO₂ və O₂ ekzosferi (Carlson 1999; Cunningham və b. 2015).' },
    discovery: { by: GALILEI, year: 1610 },
    missions: [VOY1(1979), fly('Galileo', 'NASA', 1996), { ...JUICE, year: 2032 }],
    interior: null,
    src: `${SCI('callisto')}; NASA NSSDC Jovian satellite fact sheet`,
  },

  titan: {
    temp: T(-183, -179, 'surface ≈ 90–94 K, nearly uniform (Huygens, Cassini CIRS)', 'səth ≈ 90–94 K, demək olar ki, eyni (Huygens, Cassini CIRS)'),
    pressureBar: 1.467,
    atmosphere: [gas('N2', 94.2), gas('CH4', 5.65), gas('H2', 0.099)],
    atmoNote: { en: 'Near-surface mole fractions measured by the Huygens GCMS (Niemann et al. 2010, JGR); methane falls to ≈ 1.5 % in the stratosphere.', az: 'Səthə yaxın mol payları Huygens GCMS ölçüsüdür (Niemann və b. 2010, JGR); stratosferdə metan ≈ 1,5 %-ə enir.' },
    discovery: { by: { en: 'Christiaan Huygens', az: 'Kristian Hüygens' }, year: 1655 },
    missions: [{ name: 'Pioneer 11', agency: 'NASA', year: 1979, type: 'flyby' }, VOY1(1980), fly('Cassini', 'NASA/ESA/ASI', 2004), { name: 'Huygens', agency: 'ESA', year: 2005, type: 'lander' }, { name: 'Dragonfly', agency: 'NASA', year: 2034, type: 'planned' }],
    interior: {
      source: 'Cassini tides k₂ ≈ 0.6 → global subsurface ocean (Iess et al. 2014, Science); layering after Castillo-Rogez & Lunine 2010 / Vance et al. 2018 — ≈ 100 km ice shell, hydrated-silicate core ≈ 2050 km',
      layers: [
        layer('iceShell', 2574.7, C.ice, 'Ice shell', 'Buz qabığı', 'Solid', 'Bərk', 'Water ice under organic dunes and methane lakes', 'Üzvi qum təpələri və metan gölləri altında su buzu'),
        layer('ocean', 2475, C.ocean, 'Subsurface ocean', 'Buzaltı okean', 'Liquid water', 'Maye su', 'Very salty (dense) water, possibly ammonia', 'Çox duzlu (sıx) su, ehtimal ki ammonyak', true),
        layer('hpIce', 2300, C.hpIce, 'High-pressure ice', 'Yüksək təzyiqli buz', 'Solid', 'Bərk', 'Ice phases V–VI', 'Buzun V–VI fazaları'),
        layer('core', 2050, C.hydrated, 'Hydrated-silicate core', 'Hidratlaşmış silikat nüvə', 'Solid', 'Bərk', 'Rock bound with water', 'Su ilə birləşmiş süxur'),
      ],
    },
    src: `${SCI('titan')}; NASA NSSDC Saturnian satellite fact sheet`,
  },

  enceladus: {
    temp: T(-240, -116, 'night-side ≈ 33 K … south-polar "tiger stripes" ≥ 157 K (Cassini CIRS, Spencer et al. 2006); mean ≈ −201 °C', 'gecə tərəfi ≈ 33 K … cənub qütbü "pələng zolaqları" ≥ 157 K (Cassini CIRS, Spencer və b. 2006); orta ≈ −201 °C'),
    pressureBar: null,
    atmosphere: null,
    atmoNote: { en: 'South-polar plumes: mostly water vapour with CO₂, CH₄, NH₃, H₂ and salt grains (Cassini INMS).', az: 'Cənub qütbü fəvvarələri: əsasən su buxarı, CO₂, CH₄, NH₃, H₂ və duz dənələri (Cassini INMS).' },
    discovery: { by: HERSCHEL, year: 1789 },
    missions: [VOY2(1981), fly('Cassini', 'NASA/ESA/ASI', 2005)],
    interior: {
      source: 'Cassini gravity + libration: mean ice shell ≈ 23 km (thin at the south pole), global ocean ≈ 38 km, porous rocky core ≈ 190 km (Beuthe, Rivoldini & Trinh 2016, GRL; Thomas et al. 2016, Icarus)',
      layers: [
        layer('iceShell', 252.1, C.ice, 'Ice shell', 'Buz qabığı', 'Solid', 'Bərk', 'Water ice; ≈ 5 km thin under the plumes', 'Su buzu; fəvvarələr altında ≈ 5 km nazik'),
        layer('ocean', 229, C.ocean, 'Global subsurface ocean', 'Qlobal buzaltı okean', 'Liquid water', 'Maye su', 'Salty, alkaline water with silica and H₂ (hydrothermal)', 'Silisium və H₂ olan duzlu, qələvi su (hidrotermal)', true),
        layer('core', 191, C.rock, 'Porous rocky core', 'Məsaməli qayalı nüvə', 'Solid, water-permeated', 'Bərk, su hopmuş', 'Hydrated silicates', 'Hidratlaşmış silikatlar'),
      ],
    },
    src: `${SCI('enceladus')}; NASA NSSDC Saturnian satellite fact sheet`,
  },

  phobos: {
    temp: T(-112, -4, 'night … day (NASA)', 'gecə … gündüz (NASA)'),
    pressureBar: null,
    atmosphere: null,
    discovery: { by: HALL, year: 1877 },
    missions: [
      { name: 'Mariner 9', agency: 'NASA', year: 1971, type: 'flyby' },
      { name: 'Phobos 2', agency: 'USSR', year: 1989, type: 'flyby' },
      { name: 'Mars Express', agency: 'ESA', year: 2004, type: 'flyby' },
    ],
    interior: null,
    src: SCI('phobos'),
  },

  deimos: {
    temp: null,
    pressureBar: null,
    atmosphere: null,
    discovery: { by: HALL, year: 1877 },
    missions: [
      { name: 'Viking 2 orbiter', agency: 'NASA', year: 1977, type: 'flyby' },
      { name: 'Hope (Emirates Mars Mission)', agency: 'UAESA', year: 2023, type: 'flyby' },
    ],
    interior: null,
    src: SCI('deimos'),
  },

  triton: {
    temp: T(-235, -235, '38 K (Voyager 2): one of the coldest surfaces measured', '38 K (Voyager 2): ölçülmüş ən soyuq səthlərdən biri'),
    pressureBar: 1.4e-5,
    atmosphere: [gas('N2', 99.9), gas('CO', 0.06), gas('CH4', 0.024)],
    atmoNote: { en: 'CO and CH₄ fractions from ground-based spectroscopy (Lellouch et al. 2010, A&A); nitrogen geysers seen by Voyager 2.', az: 'CO və CH₄ payları yer spektroskopiyasından (Lellouch və b. 2010, A&A); Voyager 2 azot geyzerləri görüb.' },
    discovery: { by: { en: 'William Lassell', az: 'Uilyam Lassel' }, year: 1846 },
    missions: [VOY2(1989)],
    interior: null,
    src: SCI('triton'),
  },

  charon: {
    temp: T(-220, -220, '≈ 53 K day-side mean (NASA); colder in polar night', '≈ 53 K gündüz ortası (NASA); qütb gecəsində daha soyuq'),
    pressureBar: null,
    atmosphere: null,
    discovery: { by: { en: 'James Christy', az: 'Ceyms Kristi' }, year: 1978 },
    missions: [{ name: 'New Horizons', agency: 'NASA', year: 2015, type: 'flyby' }],
    interior: null,
    src: SCI('charon'),
  },
};

const BY_ID = new Map(BODIES.map((b) => [b.id, b] as const));

/**
 * Solar day (hours) = time between two noons: 1 / |1/P_rot − 1/P_orbit|, with P_rot the signed sidereal rotation
 * and P_orbit the heliocentric period (the parent planet's, for a moon). null for the Sun.
 */
export function solarDayH(id: BodyId): number | null {
  const b = BY_ID.get(id)!;
  const rot = b.phys.rotationH;
  if (id === 'sun' || rot == null) return null;
  const helio = b.parent ? BY_ID.get(b.parent)!.phys.orbitalPeriodD : b.phys.orbitalPeriodD;
  if (helio == null) return null;
  return Math.abs(1 / (1 / rot - 1 / (helio * 24)));
}

/** Mean distance from the Sun (km): semi-major axis, or the parent's for a moon. */
export function meanSunKm(id: BodyId): number | null {
  const b = BY_ID.get(id)!;
  if (id === 'sun') return null;
  return b.parent ? BY_ID.get(b.parent)!.phys.semiMajorKm : b.phys.semiMajorKm;
}

/** Bodies with an interior model (for the cutaway and the comparison). */
export const INTERIOR_IDS = (Object.keys(LAB) as BodyId[]).filter((id) => LAB[id].interior);
