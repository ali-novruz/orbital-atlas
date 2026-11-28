/** Solar System workspace strings (EN / AZ). Part of the lazy solar chunk; the mode-switch label lives in i18n-studio. */
import { getLang } from '../ui/i18n';
import type { BodyKind } from './types';

export interface SolarStrings {
  title: string;
  subtitle: string;
  overview: string;
  overviewHint: string;
  groups: Record<BodyKind | 'system', string>;
  kind: Record<BodyKind, string>;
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
  physical: string;
  orbit: string;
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
  ecc: string;
  incl: string;
  inclMoon: string;
  temp: string;
  moons: string;
  albedo: string;
  discovered: string;
  ancient: string;
  unknown: string;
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
  texError: (id: string, e: string) => string;
  webglError: (e: string) => string;
  scaleNoteReal: string;
  scaleNoteVisual: string;
  dragHint: string;
  axes: string;
  days: string;
  hours: string;
  years: string;
  units: { km: string; au: string; min: string; h: string; d: string; yr: string; s: string; kg: string; gcm3: string; ms2: string; kms: string };
}

const en: SolarStrings = {
  title: 'Solar System',
  subtitle: 'Real positions today · JPL / IAU',
  overview: 'Whole system',
  overviewHint: 'Frame all eight planets',
  groups: { system: 'View', star: 'Star', planet: 'Planets', dwarf: 'Dwarf planets', moon: 'Moons' },
  kind: { star: 'G2V star', planet: 'Planet', dwarf: 'Dwarf planet', moon: 'Moon' },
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
  lightTime: 'Light time from Earth',
  physical: 'Physical',
  orbit: 'Orbit & spin',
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
  ecc: 'Eccentricity',
  incl: 'Inclination (to ecliptic)',
  inclMoon: 'Inclination (to planet equator)',
  temp: 'Mean temperature',
  moons: 'Known moons',
  albedo: 'Geometric albedo',
  discovered: 'Discovered',
  ancient: 'Known since antiquity',
  unknown: '—',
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
  texError: (id, e) => `Map for ${id} failed to load: ${e}`,
  webglError: (e) => `Solar System view could not start: ${e}`,
  scaleNoteReal: 'True scale: planets are specks; labels mark where they are.',
  scaleNoteVisual: 'Visual scale: radii ∝ √R and distances compressed so everything fits. Directions and orbital planes are real.',
  dragHint: 'Drag to orbit · scroll / pinch to zoom · click a body to fly there',
  axes: 'Semi-axes',
  days: 'days',
  hours: 'h',
  years: 'yr',
  units: { km: 'km', au: 'AU', min: 'min', h: 'h', d: 'd', yr: 'yr', s: 's', kg: 'kg', gcm3: 'g/cm³', ms2: 'm/s²', kms: 'km/s' },
};

const az: SolarStrings = {
  title: 'Günəş Sistemi',
  subtitle: 'Bugünkü real mövqelər · JPL / IAU',
  overview: 'Bütün sistem',
  overviewHint: 'Səkkiz planetin hamısını kadra al',
  groups: { system: 'Görünüş', star: 'Ulduz', planet: 'Planetlər', dwarf: 'Cırtdan planetlər', moon: 'Peyklər' },
  kind: { star: 'G2V ulduzu', planet: 'Planet', dwarf: 'Cırtdan planet', moon: 'Peyk' },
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
  distSun: 'Günəşdən',
  distEarth: 'Yerdən',
  distParent: (p) => p, // already in the ablative (fromName): "Yerdən", "Plutondan"
  lightTime: 'Yerdən işıq yolu',
  physical: 'Fiziki göstəricilər',
  orbit: 'Orbit və fırlanma',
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
  ecc: 'Ekssentrisitet',
  incl: 'Orbit meyli (ekliptikaya)',
  inclMoon: 'Orbit meyli (planet ekvatoruna)',
  temp: 'Orta temperatur',
  moons: 'Məlum peyklər',
  albedo: 'Həndəsi albedo',
  discovered: 'Kəşf ili',
  ancient: 'Qədimdən məlumdur',
  unknown: '—',
  ephemSource: 'Mövqe',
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
  texError: (id, e) => `${id} xəritəsi yüklənmədi: ${e}`,
  webglError: (e) => `Günəş Sistemi görünüşü başlamadı: ${e}`,
  scaleNoteReal: 'Real miqyas: planetlər nöqtə boydadır; yazılar onların yerini göstərir.',
  scaleNoteVisual: 'Vizual miqyas: hamısı sığsın deyə radiuslar ∝ √R, məsafələr sıxılıb. İstiqamətlər və orbit müstəviləri realdır.',
  dragHint: 'Fırlatmaq üçün sürüşdürün · yaxınlaşdırmaq üçün diyircək / iki barmaq · uçmaq üçün cismə klikləyin',
  axes: 'Yarımoxlar',
  days: 'gün',
  hours: 'saat',
  years: 'il',
  units: { km: 'km', au: 'AB', min: 'dəq', h: 'saat', d: 'gün', yr: 'il', s: 'san', kg: 'kq', gcm3: 'q/sm³', ms2: 'm/san²', kms: 'km/san' },
};

export const trsol = (): SolarStrings => (getLang() === 'az' ? az : en);
