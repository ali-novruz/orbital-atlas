/** Solar System workspace strings (EN / AZ). Part of the lazy solar chunk; the mode-switch label lives in i18n-studio. */
import { getLang } from '../ui/i18n';
import type { SdoChannelId, SolarLayerKey } from './scene';
import type { BodyKind } from './types';

export interface SolarStrings {
  title: string;
  subtitle: string;
  overview: string;
  overviewHint: string;
  viewKuiper: string;
  viewHelio: string;
  groups: Record<BodyKind | 'system' | 'layers' | 'probe' | 'comet', string>;
  kind: Record<BodyKind | 'probe' | 'comet', string>;
  layers: Record<SolarLayerKey, string>;
  layerMeta: { mainBelt: string; trojans: string; kuiper: string; habitableZone: string };
  moonOf: (parent: string) => string;
  scaleLabel: string;
  scaleVisual: string;
  scaleReal: string;
  scaleVisualHint: string;
  scaleRealHint: string;
  timeLabel: string;
  now: string;
  nowHint: string;
  pause: string;
  rates: { r: number; label: string }[];
  live: string;
  simulated: string;
  // Dossier
  liveNow: string;
  distSun: string;
  distEarth: string;
  distParent: (p: string) => string;
  lightTime: string;
  lightTimeSun: string;
  helioSpeed: string;
  earthSpeed: string;
  physical: string;
  orbit: string;
  mission: string;
  radius: string;
  mass: string;
  density: string;
  gravity: string;
  escape: string;
  rotation: string;
  retro: string;
  tilt: string;
  period: string;
  semiMajor: string;
  perihelion: string;
  aphelion: string;
  periDate: string;
  cometMag: string;
  cometTail: string;
  cometTailActive: string;
  cometTailFaint: string;
  cometHyperbolic: string;
  ecc: string;
  incl: string;
  inclMoon: string;
  temp: string;
  moons: string;
  albedo: string;
  discovered: string;
  ancient: string;
  unknown: string;
  agency: string;
  launched: string;
  target: string;
  phase: string;
  power: string;
  heliopauseCross: string;
  modelSource: string;
  ephemSource: string;
  ephemAE: string;
  ephemKepler: (src: string) => string;
  rotationSource: string;
  rotationAE: string;
  poleUnknown: string;
  factsSource: string;
  textureSource: string;
  textureConcept: string;
  flyTo: string;
  share: string;
  copied: string;
  close: string;
  back: string;
  skyMap: string;
  ring: string;
  clouds: string;
  beltsAsset: string;
  texError: (id: string, e: string) => string;
  webglError: (e: string) => string;
  scaleNoteReal: string;
  scaleNoteVisual: string;
  dragHint: string;
  axes: string;
  days: string;
  hours: string;
  years: string;
  // Honest feed states
  feedLoading: string;
  feedLive: (at: string) => string;
  feedStale: (at: string, err: string) => string;
  feedUnavailable: (err: string) => string;
  probeOutOfCoverage: (start: string, end: string) => string;
  probeCruiseTrack: string;
  // Sun live SDO
  sdoHeading: string;
  sdoNote: string;
  sdoLoading: string;
  sdoStale: (at: string, err: string) => string;
  sdoUnavailable: (err: string) => string;
  sdoChannels: Record<SdoChannelId, string>;
  probeEphemSrc: (id: string) => string;
  // Heliosphere labels
  heliopauseLabel: string;
  shockLabel: string;
  habitableZoneLabel: string;
  cometClasses: Record<string, string>;
  units: { km: string; au: string; min: string; h: string; d: string; yr: string; s: string; kg: string; gcm3: string; ms2: string; kms: string; kmh: string };
}

const en: SolarStrings = {
  title: 'Solar System',
  subtitle: 'Real positions today · NASA / JPL / IAU',
  overview: 'Whole system',
  overviewHint: 'Frame all eight planets',
  viewKuiper: 'Kuiper Belt',
  viewHelio: 'Heliopause',
  groups: {
    system: 'Views',
    layers: 'Structures & layers',
    star: 'Star',
    planet: 'Planets',
    dwarf: 'Dwarf planets',
    moon: 'Moons',
    probe: 'Deep space probes',
    comet: 'Comets',
  },
  kind: {
    star: 'G2V star',
    planet: 'Planet',
    dwarf: 'Dwarf planet',
    moon: 'Moon',
    probe: 'Deep space probe',
    comet: 'Comet',
  },
  layers: {
    mainBelt: 'Main Asteroid Belt',
    trojans: 'Jupiter Trojans',
    kuiper: 'Kuiper Belt',
    comets: 'Comets',
    probes: 'Deep space probes',
    heliosphere: 'Heliopause',
    orbits: 'Orbit lines',
    habitableZone: 'Habitable zone',
  },
  layerMeta: { mainBelt: '2.1–3.3 AU', trojans: 'L4 · L5', kuiper: '30–64 AU', habitableZone: '0.95–1.67 AU' },
  moonOf: (p) => `Moon of ${p}`,
  scaleLabel: 'Scale',
  scaleVisual: 'Visual',
  scaleReal: 'True scale',
  scaleVisualHint: 'Sizes and distances compressed so every planet and orbit is visible at once',
  scaleRealHint: 'Every size and distance true to scale: see how empty space really is',
  timeLabel: 'Time',
  now: 'Now',
  nowHint: 'Back to the present moment, real time',
  pause: 'Pause',
  rates: [
    { r: 1, label: '1×' },
    { r: 3600, label: '1 h/s' },
    { r: 86400, label: '1 d/s' },
    { r: 86400 * 30, label: '30 d/s' },
    { r: 86400 * 365.25, label: '1 yr/s' },
  ],
  live: 'Live',
  simulated: 'Simulated',
  liveNow: 'Right now',
  distSun: 'From the Sun',
  distEarth: 'From Earth',
  distParent: (p) => `From ${p}`,
  lightTime: 'One-way light time (Earth)',
  lightTimeSun: 'Light time from Sun',
  helioSpeed: 'Heliocentric speed',
  earthSpeed: 'Speed relative to Earth',
  physical: 'Physical',
  orbit: 'Orbit & spin',
  mission: 'Mission',
  radius: 'Mean radius',
  mass: 'Mass',
  density: 'Density',
  gravity: 'Surface gravity',
  escape: 'Escape velocity',
  rotation: 'Rotation period',
  retro: 'retrograde',
  tilt: 'Axial tilt',
  period: 'Orbital period',
  semiMajor: 'Semi-major axis',
  perihelion: 'Perihelion (q)',
  aphelion: 'Aphelion (Q)',
  periDate: 'Perihelion passage',
  cometMag: 'Total magnitude (M1)',
  cometTail: 'Tail activity',
  cometTailActive: 'Active ion & dust tails (always anti-solar)',
  cometTailFaint: 'Distant outer-system phase (faint coma)',
  cometHyperbolic: '∞ (hyperbolic)',
  ecc: 'Eccentricity',
  incl: 'Inclination (to ecliptic)',
  inclMoon: 'Inclination (to planet equator)',
  temp: 'Mean temperature',
  moons: 'Known moons',
  albedo: 'Geometric albedo',
  discovered: 'Discovered',
  ancient: 'Known since antiquity',
  unknown: '—',
  agency: 'Agency',
  launched: 'Launch date',
  target: 'Target',
  phase: 'Current phase',
  power: 'Power',
  heliopauseCross: 'Heliosphere milestone',
  modelSource: '3D model',
  ephemSource: 'Position',
  ephemAE: 'astronomy-engine (VSOP87 / JPL-fitted models), computed in your browser',
  ephemKepler: (s) => `Two-body orbit from ${s}`,
  rotationSource: 'Spin & pole',
  rotationAE: 'IAU WGCCRE rotation model',
  poleUnknown: 'Pole not measured: drawn on the orbit normal',
  factsSource: 'Facts',
  textureSource: 'Map',
  textureConcept: "Artist's concept: no spacecraft has imaged this world",
  flyTo: 'Fly here',
  share: 'Copy link',
  copied: 'Link copied',
  close: 'Close',
  back: 'Back to Earth',
  skyMap: 'star map',
  ring: 'rings',
  clouds: 'clouds',
  beltsAsset: 'small-body belts',
  texError: (id, e) => `Map for ${id} failed to load: ${e}`,
  webglError: (e) => `Solar System view could not start: ${e}`,
  scaleNoteReal: 'True scale: planets are specks; labels mark where they are.',
  scaleNoteVisual: 'Visual scale: radii ∝ √R and distances compressed so everything fits. Directions and orbital planes are real.',
  dragHint: 'Drag to orbit · scroll / pinch to zoom · click a body, comet or probe to fly there',
  axes: 'Semi-axes',
  days: 'days',
  hours: 'h',
  years: 'yr',
  feedLoading: 'Loading real JPL ephemeris…',
  feedLive: (at) => `Live JPL data · fetched ${at}`,
  feedStale: (at, err) => `Cached JPL copy (${at}) · upstream unavailable: ${err}`,
  feedUnavailable: (err) => `JPL source temporarily unavailable: ${err}`,
  probeOutOfCoverage: (s, e) => `Simulated date is outside JPL Horizons published ephemeris (${s} – ${e}).`,
  probeCruiseTrack: 'Interpolated along JPL Horizons historical cruise trajectory',
  sdoHeading: 'Live NASA SDO solar imagery',
  sdoNote: 'Projects NASA Solar Dynamics Observatory live disc onto the Earth-facing solar hemisphere.',
  sdoLoading: 'Loading live NASA SDO imagery…',
  sdoStale: (at, err) => `Cached NASA SDO image (${at}) · upstream unavailable: ${err}`,
  sdoUnavailable: (err) => `NASA SDO imagery temporarily unavailable: ${err}`,
  sdoChannels: {
    photo: 'Photosphere + plasma',
    '0171': 'AIA 171 Å · Corona loops',
    '0193': 'AIA 193 Å · Hot corona',
    '0304': 'AIA 304 Å · Chromosphere',
    '0131': 'AIA 131 Å · Solar flares',
    HMIIC: 'HMI · Visible sunspots',
    HMIB: 'HMI · Magnetic field',
  },
  probeEphemSrc: (id) => `NASA/JPL Horizons (heliocentric ECLIPJ2000, ID ${id})`,
  heliopauseLabel: 'Heliopause · ~121 AU',
  shockLabel: 'Termination Shock · ~90 AU',
  habitableZoneLabel: 'Habitable Zone · 0.95–1.67 AU',
  cometClasses: {
    HTC: 'Halley-type comet',
    Encke: 'Encke-type comet',
    JFc: 'Jupiter-family comet',
    JFC: 'Jupiter-family comet',
    ETc: 'Encke-type comet',
    HYP: 'Hyperbolic comet',
    PAR: 'Parabolic comet',
    CTc: 'Chiron-type comet',
    COM: 'Long-period comet',
  },
  units: { km: 'km', au: 'AU', min: 'min', h: 'h', d: 'd', yr: 'yr', s: 's', kg: 'kg', gcm3: 'g/cm³', ms2: 'm/s²', kms: 'km/s', kmh: 'km/h' },
};

const az: SolarStrings = {
  title: 'Günəş Sistemi',
  subtitle: 'Bugünkü real mövqelər · NASA / JPL / IAU',
  overview: 'Bütün sistem',
  overviewHint: 'Səkkiz planetin hamısını kadra al',
  viewKuiper: 'Koyper Qurşağı',
  viewHelio: 'Heliopauza',
  groups: {
    system: 'Görünüşlər',
    layers: 'Strukturlar və qatlar',
    star: 'Ulduz',
    planet: 'Planetlər',
    dwarf: 'Cırtdan planetlər',
    moon: 'Peyklər',
    probe: 'Dərin kosmos aparatları',
    comet: 'Kometlər',
  },
  kind: {
    star: 'G2V ulduzu',
    planet: 'Planet',
    dwarf: 'Cırtdan planet',
    moon: 'Peyk',
    probe: 'Dərin kosmos aparatı',
    comet: 'Komet',
  },
  layers: {
    mainBelt: 'Əsas Asteroid Qurşağı',
    trojans: 'Yupiter Troyalıları',
    kuiper: 'Koyper Qurşağı',
    comets: 'Kometlər',
    probes: 'Kosmos aparatları',
    heliosphere: 'Heliopauza (Heliosfer)',
    orbits: 'Orbit xətləri',
    habitableZone: 'Yaşanabilən zona',
  },
  layerMeta: { mainBelt: '2,1–3,3 AB', trojans: 'L4 · L5', kuiper: '30–64 AB', habitableZone: '0,95–1,67 AB' },
  moonOf: (p) => `${p} peyki`,
  scaleLabel: 'Miqyas',
  scaleVisual: 'Vizual',
  scaleReal: 'Real miqyas',
  scaleVisualHint: 'Ölçülər və məsafələr sıxılıb ki, bütün planetlər və orbitlər birlikdə görünsün',
  scaleRealHint: 'Bütün ölçülər və məsafələr real nisbətdə: kosmosun nə qədər boş olduğunu hiss edin',
  timeLabel: 'Zaman',
  now: 'İndi',
  nowHint: 'İndiki ana, real zamana qayıt',
  pause: 'Fasilə',
  rates: [
    { r: 1, label: '1×' },
    { r: 3600, label: '1 saat/s' },
    { r: 86400, label: '1 gün/s' },
    { r: 86400 * 30, label: '30 gün/s' },
    { r: 86400 * 365.25, label: '1 il/s' },
  ],
  live: 'Canlı',
  simulated: 'Simulyasiya',
  liveNow: 'Hazırda',
  distSun: 'Günəşdən məsafə',
  distEarth: 'Yerdən məsafə',
  distParent: (p) => p,
  lightTime: 'Yerdən işıq yolu (birtərəfli)',
  lightTimeSun: 'Günəşdən işıq yolu',
  helioSpeed: 'Heliosentrik sürət',
  earthSpeed: 'Yerə nəzərən sürət',
  physical: 'Fiziki göstəricilər',
  orbit: 'Orbit və fırlanma',
  mission: 'Missiya',
  radius: 'Orta radius',
  mass: 'Kütlə',
  density: 'Sıxlıq',
  gravity: 'Səth cazibəsi',
  escape: 'Qaçış sürəti',
  rotation: 'Fırlanma dövrü',
  retro: 'əks istiqamətdə',
  tilt: 'Ox meyli',
  period: 'Orbital dövr',
  semiMajor: 'Böyük yarımox',
  perihelion: 'Periheli (q)',
  aphelion: 'Afeli (Q)',
  periDate: 'Periheli keçidi',
  cometMag: 'Ümumi parlaqlıq (M1)',
  cometTail: 'Quyruq aktivliyi',
  cometTailActive: 'Aktiv ion və toz quyruğu (həmişə Günəşdən əksə)',
  cometTailFaint: 'Uzaq xarici sistem mərhələsi (zəif koma)',
  cometHyperbolic: '∞ (hiperbolik)',
  ecc: 'Ekssentrisitet',
  incl: 'Orbit meyli (ekliptikaya)',
  inclMoon: 'Orbit meyli (planet ekvatoruna)',
  temp: 'Orta temperatur',
  moons: 'Məlum peyklər',
  albedo: 'Həndəsi albedo',
  discovered: 'Kəşf ili',
  ancient: 'Qədimdən məlumdur',
  unknown: '—',
  agency: 'Agentlik',
  launched: 'Buraxılış tarixi',
  target: 'Hədəf',
  phase: 'Cari mərhələ',
  power: 'Enerji mənbəyi',
  heliopauseCross: 'Heliosfer sərhədi',
  modelSource: '3D model',
  ephemSource: 'Mövqe mənbəyi',
  ephemAE: 'astronomy-engine (VSOP87 / JPL-ə uyğunlaşdırılmış modellər), brauzerinizdə hesablanır',
  ephemKepler: (s) => `İki cisim orbiti: ${s}`,
  rotationSource: 'Fırlanma və qütb',
  rotationAE: 'IAU WGCCRE fırlanma modeli',
  poleUnknown: 'Qütb ölçülməyib: orbit normalı üzrə çəkilib',
  factsSource: 'Faktlar',
  textureSource: 'Xəritə',
  textureConcept: 'Rəssam təsəvvürü: bu dünyanı hələ heç bir kosmik aparat çəkməyib',
  flyTo: 'Bura uç',
  share: 'Linki kopyala',
  copied: 'Link kopyalandı',
  close: 'Bağla',
  back: 'Yerə qayıt',
  skyMap: 'ulduz xəritəsi',
  ring: 'halqaları',
  clouds: 'buludları',
  beltsAsset: 'asteroid/koyper qurşaqları',
  texError: (id, e) => `${id} xəritəsi yüklənmədi: ${e}`,
  webglError: (e) => `Günəş Sistemi görünüşü başlamadı: ${e}`,
  scaleNoteReal: 'Real miqyas: planetlər nöqtə boydadır; yazılar onların yerini göstərir.',
  scaleNoteVisual: 'Vizual miqyas: hamısı sığsın deyə radiuslar ∝ √R, məsafələr sıxılıb. İstiqamətlər və orbit müstəviləri realdır.',
  dragHint: 'Fırlatmaq üçün sürüşdürün · yaxınlaşdırmaq üçün diyircək / iki barmaq · uçmaq üçün cisim, komet və ya aparata klikləyin',
  axes: 'Yarımoxlar',
  days: 'gün',
  hours: 'saat',
  years: 'il',
  feedLoading: 'Real JPL efemerisi yüklənir…',
  feedLive: (at) => `Canlı JPL məlumatı · yeniləndi ${at}`,
  feedStale: (at, err) => `Keşlənmiş JPL nüsxəsi (${at}) · mənbə əlçatmazdır: ${err}`,
  feedUnavailable: (err) => `JPL mənbəsi müvəqqəti əlçatan deyil: ${err}`,
  probeOutOfCoverage: (s, e) => `Simulyasiya tarixi JPL Horizons efemeris örtüyündən kənardadır (${s} – ${e}).`,
  probeCruiseTrack: 'JPL Horizons tarixi uçuş trayektoriyası üzrə hesablanır',
  sdoHeading: 'Canlı NASA SDO günəş görüntüləri',
  sdoNote: 'NASA SDO-nun canlı Günəş diskini Yerə baxan günəş yarımkürəsinə proyeksiyalayır.',
  sdoLoading: 'Canlı NASA SDO görüntüsü yüklənir…',
  sdoStale: (at, err) => `Keşlənmiş NASA SDO görüntüsü (${at}) · mənbə əlçatmazdır: ${err}`,
  sdoUnavailable: (err) => `NASA SDO görüntüsü müvəqqəti əlçatan deyil: ${err}`,
  sdoChannels: {
    photo: 'Fotosfer + plazma',
    '0171': 'AIA 171 Å · Korona halqaları',
    '0193': 'AIA 193 Å · İsti korona',
    '0304': 'AIA 304 Å · Xromosfer',
    '0131': 'AIA 131 Å · Alovlanma bölgələri',
    HMIIC: 'HMI · Görünən günəş ləkələri',
    HMIB: 'HMI · Maqnit sahəsi',
  },
  probeEphemSrc: (id) => `NASA/JPL Horizons (heliosentrik ECLIPJ2000, ID ${id})`,
  heliopauseLabel: 'Heliopauza · ~121 AB',
  shockLabel: 'Sonlanma zərbəsi · ~90 AB',
  habitableZoneLabel: 'Yaşanabilən zona · 0,95–1,67 AB',
  cometClasses: {
    HTC: 'Halley tipli komet',
    Encke: 'Enke tipli komet',
    JFc: 'Yupiter ailəsi kometi',
    JFC: 'Yupiter ailəsi kometi',
    ETc: 'Enke tipli komet',
    HYP: 'Hiperbolik komet',
    PAR: 'Parabolik komet',
    CTc: 'Xiron tipli komet',
    COM: 'Uzun dövrlü komet',
  },
  units: { km: 'km', au: 'AB', min: 'dəq', h: 'saat', d: 'gün', yr: 'il', s: 'san', kg: 'kq', gcm3: 'q/sm³', ms2: 'm/san²', kms: 'km/san', kmh: 'km/saat' },
};

export const trsol = (): SolarStrings => (getLang() === 'az' ? az : en);
