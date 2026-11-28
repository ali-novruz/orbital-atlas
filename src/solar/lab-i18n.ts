/** Science-lab strings (dossier lab block, weight calculator, cutaway, side-by-side comparison, time machine). */
import { getLang } from '../ui/i18n';
import type { MissionType } from './lab-data';

export interface LabStrings {
  lab: string;
  tempRange: string;
  tempMean: string;
  solarDay: string;
  siderealDay: string;
  yearLen: string;
  lightFromSun: string;
  atmosphere: string;
  pressure: string;
  pressureGiant: string;
  noAtmo: string;
  trace: string;
  discovery: string;
  discoveredBy: (who: string, year: string) => string;
  ancient: string;
  missions: string;
  missionTypes: Record<MissionType, string>;
  noMissions: string;
  planned: string;
  weight: string;
  weightPrompt: string;
  weightOn: (body: string) => string;
  weightNote: string;
  weightBad: string;
  interior: string;
  cutOpen: string;
  cutClose: string;
  cutHint: string;
  noInterior: string;
  layerRange: (outer: string, inner: string) => string;
  depth: string;
  compare: string;
  compareWith: (b: string) => string;
  compareTitle: string;
  swap: string;
  presets: string;
  cutBoth: string;
  close: string;
  ratioBigger: (big: string, small: string, k: string) => string;
  ratioSame: (a: string, b: string) => string;
  spinNote: (x: string) => string;
  rows: {
    diameter: string;
    mass: string;
    massEarth: string;
    density: string;
    gravity: string;
    gravityEarth: string;
    escape: string;
    temp: string;
    meanTemp: string;
    solarDay: string;
    rotation: string;
    year: string;
    tilt: string;
    distSun: string;
    moons: string;
    atmo: string;
    pressure: string;
    weightYou: string;
  };
  sizeLine: (km: string) => string;
  badCmp: (tok: string) => string;
  tmTitle: string;
  tmOpen: string;
  tmJump: string;
  tmGo: string;
  tmBadDate: string;
  tmElapsed: string;
  tmPresets: { label: string; iso: string }[];
  tmPlanet: string;
  tmSpeed: string;
  tmRange: string;
  tmOrbits: string;
  tmKepler: string;
  tmRhythm: string;
  tmLimit: (edge: 'past' | 'future', date: string) => string;
  tmRange0: (a: string, b: string) => string;
  rates: { r: number; label: string; hint: string }[];
  years: string;
  days: string;
}

const EN: LabStrings = {
  lab: 'Science file',
  tempRange: 'Temperature range',
  tempMean: 'Mean',
  solarDay: 'Solar day (length of day)',
  siderealDay: 'Sidereal rotation',
  yearLen: 'Length of year',
  lightFromSun: 'Light from the Sun',
  atmosphere: 'Atmospheric composition',
  pressure: 'Surface pressure',
  pressureGiant: 'no surface — figures at the 1 bar level',
  noAtmo: 'No substantial atmosphere (exosphere only)',
  trace: 'trace',
  discovery: 'Discovery',
  discoveredBy: (who, y) => `${who}, ${y}`,
  ancient: 'Known since antiquity',
  missions: 'Spacecraft that went there',
  missionTypes: { flyby: 'flyby', orbiter: 'orbiter', lander: 'lander', rover: 'rover', probe: 'atmospheric probe', impactor: 'impactor', sample: 'sample return', crewed: 'crewed landing', enroute: 'en route', planned: 'not yet launched' },
  noMissions: 'Not yet visited by a spacecraft; observed by telescopes (Hubble, JWST).',
  planned: 'planned',
  weight: 'Weight calculator',
  weightPrompt: 'Your weight on Earth (kg)',
  weightOn: (b) => `On ${b} a scale would read`,
  weightNote: 'Your mass stays the same; the scale reading changes with surface gravity (the ratio to Earth’s surface gravity, NSSDC).',
  weightBad: 'Enter a weight between 1 and 500 kg',
  interior: 'Interior structure',
  cutOpen: 'Open cutaway',
  cutClose: 'Close cutaway',
  cutHint: 'A 90° wedge is cut out toward you; layer radii are to true proportion. Hover a layer to highlight it.',
  noInterior: 'No published interior model is drawn for this body.',
  layerRange: (o, i) => `${o} → ${i} km from the centre`,
  depth: 'depth',
  compare: 'Compare',
  compareWith: (b) => `Compare with ${b}`,
  compareTitle: 'Side-by-side comparison',
  swap: 'Swap',
  presets: 'Quick pairs',
  cutBoth: 'Interiors',
  close: 'Close comparison',
  ratioBigger: (big, small, k) => `${big} is ${k}× wider than ${small}`,
  ratioSame: (a, b) => `${a} and ${b} are about the same size`,
  spinNote: (x) => `Both drawn to true relative size; spin sped up ${x}×, real axial tilts.`,
  rows: {
    diameter: 'Diameter',
    mass: 'Mass',
    massEarth: 'Earth = 1',
    density: 'Mean density',
    gravity: 'Surface gravity',
    gravityEarth: 'Earth = 1',
    escape: 'Escape velocity',
    temp: 'Temperature range',
    meanTemp: 'Mean temperature',
    solarDay: 'Solar day',
    rotation: 'Sidereal rotation',
    year: 'Orbital period',
    tilt: 'Axial tilt',
    distSun: 'Mean distance from the Sun',
    moons: 'Known moons',
    atmo: 'Main gases',
    pressure: 'Surface pressure',
    weightYou: 'Your weight there',
  },
  sizeLine: (km) => `⌀ ${km} km`,
  badCmp: (t) => `This link’s comparison pair is not recognised: “${t}” (use e.g. cmp=earth,jupiter)`,
  tmTitle: 'Time machine',
  tmOpen: 'Time machine',
  tmJump: 'Go to date (YYYY-MM-DD)',
  tmGo: 'Go',
  tmBadDate: 'Use the form YYYY-MM-DD, between 1800 and 2299',
  tmElapsed: 'From the present',
  tmPresets: [
    { label: 'Voyager 2 launch · 1977', iso: '1977-08-20' },
    { label: 'Great conjunction · 2020', iso: '2020-12-21' },
    { label: 'Halley at perihelion · 2061', iso: '2061-07-28' },
  ],
  tmPlanet: 'Planet',
  tmSpeed: 'Speed now',
  tmRange: 'Perihelion – aphelion',
  tmOrbits: 'Orbits since now',
  tmKepler: 'Kepler’s 2nd law: each planet speeds up near perihelion and slows near aphelion; inner planets lap the outer ones (3rd law: P² ∝ a³).',
  tmRhythm: 'Orbit rhythm (top view, longitudes true, distances compressed)',
  tmLimit: (e, d) => (e === 'past' ? `Time machine stopped at ${d}: the earliest date it supports` : `Time machine stopped at ${d}: the latest date it supports`),
  tmRange0: (a, b) => `Supported: ${a} – ${b}`,
  rates: [
    { r: -86400 * 365.25 * 10, label: '−10 yr/s', hint: '10 years back per second' },
    { r: -86400 * 365.25, label: '−1 yr/s', hint: '1 year back per second' },
    { r: -86400 * 30, label: '−30 d/s', hint: '30 days back per second' },
    { r: -86400, label: '−1 d/s', hint: '1 day back per second' },
    { r: 1, label: '1×', hint: 'Real time' },
    { r: 86400, label: '1 d/s', hint: '1 day per second' },
    { r: 86400 * 30, label: '30 d/s', hint: '30 days per second' },
    { r: 86400 * 365.25, label: '1 yr/s', hint: '1 year per second' },
    { r: 86400 * 365.25 * 10, label: '10 yr/s', hint: '10 years per second' },
  ],
  years: 'yr',
  days: 'd',
};

const AZ: LabStrings = {
  lab: 'Elmi dosye',
  tempRange: 'Temperatur aralığı',
  tempMean: 'Orta',
  solarDay: 'Günəş günü (gün uzunluğu)',
  siderealDay: 'Ulduz fırlanması',
  yearLen: 'İl uzunluğu',
  lightFromSun: 'Günəşdən işıq',
  atmosphere: 'Atmosferin tərkibi',
  pressure: 'Səth təzyiqi',
  pressureGiant: 'səthi yoxdur — rəqəmlər 1 bar səviyyəsindədir',
  noAtmo: 'Əhəmiyyətli atmosfer yoxdur (yalnız ekzosfer)',
  trace: 'iz miqdarda',
  discovery: 'Kəşf',
  discoveredBy: (who, y) => `${who}, ${y}`,
  ancient: 'Qədim zamanlardan məlumdur',
  missions: 'Ora getmiş kosmik aparatlar',
  missionTypes: { flyby: 'yaxından uçuş', orbiter: 'orbital aparat', lander: 'enmə aparatı', rover: 'rover', probe: 'atmosfer zondu', impactor: 'zərbə zondu', sample: 'nümunə gətirmə', crewed: 'insanlı enmə', enroute: 'yoldadır', planned: 'hələ buraxılmayıb' },
  noMissions: 'Hələ heç bir kosmik aparat getməyib; teleskoplarla (Hubble, JWST) öyrənilir.',
  planned: 'planlaşdırılıb',
  weight: 'Çəki kalkulyatoru',
  weightPrompt: 'Yerdəki çəkiniz (kq)',
  weightOn: (b) => `${b} səthində tərəzi göstərər`,
  weightNote: 'Kütləniz dəyişmir; tərəzinin göstərişi səth cazibəsi ilə dəyişir (Yerin səth cazibəsinə nisbət, NSSDC).',
  weightBad: '1 ilə 500 kq arasında çəki yazın',
  interior: 'Daxili quruluş',
  cutOpen: 'Kəsiyi aç',
  cutClose: 'Kəsiyi bağla',
  cutHint: 'Sizə tərəf 90°-lik dilim kəsilib; qatların radiusları real nisbətdədir. Qatın üzərinə gəlin — vurğulanacaq.',
  noInterior: 'Bu cisim üçün dərc olunmuş daxili quruluş modeli göstərilmir.',
  layerRange: (o, i) => `mərkəzdən ${o} → ${i} km`,
  depth: 'dərinlik',
  compare: 'Müqayisə',
  compareWith: (b) => `${b} ilə müqayisə et`,
  compareTitle: 'Yan-yana müqayisə',
  swap: 'Yerini dəyiş',
  presets: 'Hazır cütlər',
  cutBoth: 'Daxili quruluş',
  close: 'Müqayisəni bağla',
  ratioBigger: (big, small, k) => `${big} diametrcə ${small} cismindən ${k} dəfə böyükdür`,
  ratioSame: (a, b) => `${a} və ${b} təxminən eyni ölçüdədir`,
  spinNote: (x) => `Hər ikisi real nisbi ölçüdədir; fırlanma ${x} dəfə sürətləndirilib, ox meyilləri realdır.`,
  rows: {
    diameter: 'Diametr',
    mass: 'Kütlə',
    massEarth: 'Yer = 1',
    density: 'Orta sıxlıq',
    gravity: 'Səth cazibəsi',
    gravityEarth: 'Yer = 1',
    escape: 'İkinci kosmik sürət',
    temp: 'Temperatur aralığı',
    meanTemp: 'Orta temperatur',
    solarDay: 'Günəş günü',
    rotation: 'Ulduz fırlanması',
    year: 'Orbital dövr',
    tilt: 'Ox meyli',
    distSun: 'Günəşdən orta məsafə',
    moons: 'Məlum peyklər',
    atmo: 'Əsas qazlar',
    pressure: 'Səth təzyiqi',
    weightYou: 'Oradakı çəkiniz',
  },
  sizeLine: (km) => `⌀ ${km} km`,
  badCmp: (t) => `Linkdəki müqayisə cütü tanınmadı: “${t}” (məs. cmp=earth,jupiter)`,
  tmTitle: 'Zaman maşını',
  tmOpen: 'Zaman maşını',
  tmJump: 'Tarixə get (İİİİ-AA-GG)',
  tmGo: 'Get',
  tmBadDate: 'İİİİ-AA-GG formatında, 1800–2299 arası tarix yazın',
  tmElapsed: 'İndiki andan',
  tmPresets: [
    { label: 'Voyager 2 buraxılışı · 1977', iso: '1977-08-20' },
    { label: 'Böyük qovuşma · 2020', iso: '2020-12-21' },
    { label: 'Halley perihelidə · 2061', iso: '2061-07-28' },
  ],
  tmPlanet: 'Planet',
  tmSpeed: 'İndiki sürət',
  tmRange: 'Perihel – afel',
  tmOrbits: 'İndidən dövrlər',
  tmKepler: 'Keplerin II qanunu: planet perihelə yaxın sürətlənir, afelə yaxın yavaşıyır; daxili planetlər xariciləri ötür (III qanun: P² ∝ a³).',
  tmRhythm: 'Orbit ritmi (yuxarıdan; uzunluqlar real, məsafələr sıxılıb)',
  tmLimit: (e, d) => (e === 'past' ? `Zaman maşını ${d} tarixində dayandı: dəstəklənən ən erkən tarix` : `Zaman maşını ${d} tarixində dayandı: dəstəklənən ən son tarix`),
  tmRange0: (a, b) => `Dəstəklənir: ${a} – ${b}`,
  rates: [
    { r: -86400 * 365.25 * 10, label: '−10 il/s', hint: 'Saniyədə 10 il geri' },
    { r: -86400 * 365.25, label: '−1 il/s', hint: 'Saniyədə 1 il geri' },
    { r: -86400 * 30, label: '−30 gün/s', hint: 'Saniyədə 30 gün geri' },
    { r: -86400, label: '−1 gün/s', hint: 'Saniyədə 1 gün geri' },
    { r: 1, label: '1×', hint: 'Real vaxt' },
    { r: 86400, label: '1 gün/s', hint: 'Saniyədə 1 gün' },
    { r: 86400 * 30, label: '30 gün/s', hint: 'Saniyədə 30 gün' },
    { r: 86400 * 365.25, label: '1 il/s', hint: 'Saniyədə 1 il' },
    { r: 86400 * 365.25 * 10, label: '10 il/s', hint: 'Saniyədə 10 il' },
  ],
  years: 'il',
  days: 'gün',
};

export const trlab = (): LabStrings => (getLang() === 'az' ? AZ : EN);
