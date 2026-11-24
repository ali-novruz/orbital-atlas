/** Strings for the near-space (cislunar) scene: flybys, Lagrange points, L1/L2 spacecraft. Same language switch as i18n.ts. */
import { getLang } from './i18n';

export interface DeepStrings {
  layer: string;
  nearSpace: string;
  nearSpaceTitle: string;
  backToEarth: string;
  earth: string;
  ldRing: (n: number) => string;
  toSun: string;
  scaleLabel: string;
  // Flyby dossier
  flybyKicker: (orbitId: string) => string;
  caTitle: string;
  caPast: (ago: string) => string;
  caFuture: (in_: string) => string;
  caDistance: string;
  caWindow: string;
  caTime: string;
  caSigma: string;
  vRel: string;
  vInf: string;
  diameter: string;
  diameterMeasured: string;
  diameterFromH: (h: string) => string;
  absMag: string;
  nowDistance: string;
  nowSpeed: string;
  noPosition: string;
  trackFrom: string;
  trackError: (e: string) => string;
  flybyFoot: string;
  // Lagrange points
  l1Title: string;
  l2Title: string;
  lKicker: string;
  lDistance: string;
  lFromEmb: string;
  lResidents: string;
  l1Foot: string;
  l2Foot: string;
  flyToJwst: string;
  // Spacecraft at L1/L2
  craftTitle: Record<'soho' | 'dscovr' | 'jwst', string>;
  craftKicker: Record<'soho' | 'dscovr' | 'jwst', string>;
  craftFoot: Record<'soho' | 'dscovr' | 'jwst', string>;
  craftFromL: (p: string) => string;
  coverage: string;
  pathFrame: string;
  outsideCoverage: (from: string, to: string) => string;
  jwstSource: string;
  jwstSourceReal: string;
  jwstSourceModel: (why: string) => string;
  // Panel
  weekTitle: string;
  weekKicker: (n: number) => string;
  weekShowIn3d: string;
  weekLoading: string;
  weekAll: (n: number) => string;
  weekLess: string;
  searchKindAsteroid: string;
  searchKindLagrange: string;
  flybySoon: string;
  flybyPassed: string;
}

const EN: DeepStrings = {
  layer: 'Near space',
  nearSpace: 'Near space',
  nearSpaceTitle: 'Zoom out to the Moon’s orbit, L1/L2 and this week’s asteroid flybys',
  backToEarth: 'Back to Earth',
  earth: 'Earth',
  ldRing: (n) => (n === 1 ? '1 LD · 384,400 km' : `${n} LD`),
  toSun: 'to the Sun',
  scaleLabel: 'Scale',
  flybyKicker: (o) => `Near-Earth asteroid · JPL orbit #${o}`,
  caTitle: 'Closest approach',
  caPast: (a) => `${a}`,
  caFuture: (i) => `in ${i}`,
  caDistance: 'Distance (nominal)',
  caWindow: '3σ range',
  caTime: 'Time (UTC)',
  caSigma: 'Time uncertainty (3σ)',
  vRel: 'Speed relative to Earth',
  vInf: 'Speed far from Earth (v∞)',
  diameter: 'Diameter',
  diameterMeasured: 'measured',
  diameterFromH: (hh) => `estimate from H = ${hh}, albedo 0.05–0.25`,
  absMag: 'Absolute magnitude H',
  nowDistance: 'Distance now',
  nowSpeed: 'Speed now',
  noPosition: 'outside the trajectory window',
  trackFrom: 'Trajectory: JPL Horizons (DE441 + perturbers), hourly; 10-minute samples near closest approach.',
  trackError: (e) => `Trajectory unavailable from JPL Horizons: ${e}`,
  flybyFoot: 'Close-approach values from the JPL SBDB Close-Approach Data API. 1 LD = 384,400 km.',
  l1Title: 'Sun–Earth L1',
  l2Title: 'Sun–Earth L2',
  lKicker: 'Lagrange point · balance of Sun and Earth gravity',
  lDistance: 'Distance from Earth',
  lFromEmb: 'Computed for the Sun and the Earth–Moon barycentre at today’s distance (checked against JPL Horizons, ±10 km).',
  lResidents: 'Spacecraft here',
  l1Foot: 'Between the Sun and Earth: an uninterrupted view of the Sun and of Earth’s day side. Solar-wind monitors here give ~1 h warning of what reaches Earth.',
  l2Foot: 'Beyond Earth’s night side: Sun, Earth and Moon stay behind one shield, so a telescope can stay cold and see the whole sky.',
  flyToJwst: 'Fly to JWST (3D model)',
  craftTitle: { soho: 'SOHO', dscovr: 'DSCOVR', jwst: 'James Webb Space Telescope' },
  craftKicker: {
    soho: 'ESA · NASA · Solar & Heliospheric Observatory · halo orbit at L1',
    dscovr: 'NOAA · NASA · Deep Space Climate Observatory · Lissajous orbit at L1',
    jwst: 'NASA · ESA · CSA · halo orbit at L2',
  },
  craftFoot: {
    soho: 'Watching the Sun since 1996: corona, coronal mass ejections and helioseismology.',
    dscovr: 'Measures the solar wind before it reaches Earth (the Sun-tab numbers come from L1) and images Earth’s full sunlit disc (EPIC).',
    jwst: 'Infrared observatory with a 6.5 m gold mirror kept at ~40 K behind a five-layer sunshield.',
  },
  craftFromL: (p) => `Distance from ${p}`,
  coverage: 'JPL ephemeris covers',
  pathFrame: 'Orbit line: the JPL Horizons trajectory drawn in the rotating Sun–Earth frame (as mission plots show halo orbits); the marker is the true position now.',
  outsideCoverage: (a, b) => `No JPL ephemeris at this time (published for ${a} – ${b}).`,
  jwstSource: 'Position source',
  jwstSourceReal: 'JPL Horizons ephemeris',
  jwstSourceModel: (w) => `modelled halo — JPL Horizons unavailable (${w})`,
  weekTitle: 'This week’s flybys in 3D',
  weekKicker: (n) => `${n} asteroids within 0.05 au (19.5 LD), ±7 days · real trajectories`,
  weekShowIn3d: 'Show near space',
  weekLoading: 'Fetching trajectories from JPL Horizons…',
  weekAll: (n) => `Show all ${n}`,
  weekLess: 'Show fewer',
  searchKindAsteroid: 'Asteroid flyby',
  searchKindLagrange: 'Lagrange point',
  flybySoon: 'upcoming',
  flybyPassed: 'passed',
};

const AZ: DeepStrings = {
  layer: 'Yaxın kosmos',
  nearSpace: 'Yaxın kosmos',
  nearSpaceTitle: 'Ayın orbitinə, L1/L2 nöqtələrinə və bu həftənin asteroid keçidlərinə uzaqlaş',
  backToEarth: 'Yerə qayıt',
  earth: 'Yer',
  ldRing: (n) => (n === 1 ? '1 LD · 384 400 km' : `${n} LD`),
  toSun: 'Günəşə doğru',
  scaleLabel: 'Miqyas',
  flybyKicker: (o) => `Yerə yaxın asteroid · JPL orbit #${o}`,
  caTitle: 'Ən yaxın keçid',
  caPast: (a) => `${a}`,
  caFuture: (i) => `${i} sonra`,
  caDistance: 'Məsafə (nominal)',
  caWindow: '3σ aralığı',
  caTime: 'Vaxt (UTC)',
  caSigma: 'Vaxt qeyri-müəyyənliyi (3σ)',
  vRel: 'Yerə nisbətən sürət',
  vInf: 'Yerdən uzaqda sürət (v∞)',
  diameter: 'Diametr',
  diameterMeasured: 'ölçülüb',
  diameterFromH: (hh) => `H = ${hh} əsasında təxmin, albedo 0.05–0.25`,
  absMag: 'Mütləq ulduz ölçüsü H',
  nowDistance: 'Hazırkı məsafə',
  nowSpeed: 'Hazırkı sürət',
  noPosition: 'trayektoriya pəncərəsindən kənar',
  trackFrom: 'Trayektoriya: JPL Horizons (DE441 + perturbasiyalar), saatlıq; ən yaxın keçid ətrafında 10 dəqiqəlik nöqtələr.',
  trackError: (e) => `JPL Horizons trayektoriyası əlçatan deyil: ${e}`,
  flybyFoot: 'Yaxınlaşma dəyərləri JPL SBDB Close-Approach Data API-dəndir. 1 LD = 384 400 km.',
  l1Title: 'Günəş–Yer L1',
  l2Title: 'Günəş–Yer L2',
  lKicker: 'Laqranj nöqtəsi · Günəş və Yer cazibəsinin tarazlığı',
  lDistance: 'Yerdən məsafə',
  lFromEmb: 'Günəş və Yer–Ay barisentri üçün bugünkü məsafədə hesablanıb (JPL Horizons ilə yoxlanılıb, ±10 km).',
  lResidents: 'Buradakı kosmik aparatlar',
  l1Foot: 'Günəşlə Yer arasında: Günəşə və Yerin gündüz tərəfinə fasiləsiz baxış. Buradakı günəş küləyi monitorları Yerə çatacaq axın barədə ~1 saat əvvəl xəbər verir.',
  l2Foot: 'Yerin gecə tərəfinin arxasında: Günəş, Yer və Ay bir qalxanın arxasında qalır, teleskop soyuq qalır və bütün səmanı görür.',
  flyToJwst: 'JWST-yə uç (3D model)',
  craftTitle: { soho: 'SOHO', dscovr: 'DSCOVR', jwst: 'Ceyms Uebb Kosmik Teleskopu' },
  craftKicker: {
    soho: 'ESA · NASA · Günəş və Heliosfer Rəsədxanası · L1 halo orbiti',
    dscovr: 'NOAA · NASA · Dərin Kosmos İqlim Rəsədxanası · L1 Lissajous orbiti',
    jwst: 'NASA · ESA · CSA · L2 halo orbiti',
  },
  craftFoot: {
    soho: '1996-cı ildən Günəşi izləyir: tac, tac kütləsi atılmaları və helioseysmologiya.',
    dscovr: 'Günəş küləyini Yerə çatmamış ölçür (Günəş bölməsindəki rəqəmlər L1-dəndir) və Yerin bütün işıqlı diskini çəkir (EPIC).',
    jwst: '6.5 m qızıl güzgülü infraqırmızı rəsədxana; beşqatlı qalxan arxasında ~40 K-də saxlanılır.',
  },
  craftFromL: (p) => `${p} nöqtəsindən məsafə`,
  coverage: 'JPL efemerisi əhatə edir',
  pathFrame: 'Orbit xətti: JPL Horizons trayektoriyası fırlanan Günəş–Yer çərçivəsində çəkilib (missiya qrafiklərindəki halo orbitlər kimi); marker hazırkı real mövqedir.',
  outsideCoverage: (a, b) => `Bu an üçün JPL efemerisi yoxdur (dərc olunub: ${a} – ${b}).`,
  jwstSource: 'Mövqe mənbəyi',
  jwstSourceReal: 'JPL Horizons efemerisi',
  jwstSourceModel: (w) => `modelləşdirilmiş halo — JPL Horizons əlçatan deyil (${w})`,
  weekTitle: 'Bu həftənin keçidləri 3D-də',
  weekKicker: (n) => `0.05 AV (19.5 LD) daxilində ${n} asteroid, ±7 gün · real trayektoriyalar`,
  weekShowIn3d: 'Yaxın kosmosu göstər',
  weekLoading: 'Trayektoriyalar JPL Horizons-dan alınır…',
  weekAll: (n) => `Hamısını göstər (${n})`,
  weekLess: 'Daha az göstər',
  searchKindAsteroid: 'Asteroid keçidi',
  searchKindLagrange: 'Laqranj nöqtəsi',
  flybySoon: 'gələcək',
  flybyPassed: 'keçib',
};

export function trd(): DeepStrings {
  return getLang() === 'az' ? AZ : EN;
}
