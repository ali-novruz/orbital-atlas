/**
 * Solar System 3D Identification & Conceptual MCQ Quiz Bank (AZ / EN).
 *
 * IMPORTANT: Uses `import type` ONLY from `../solar/*` so the Solar 3D chunk remains 100% lazy-loaded.
 */
import type { FocusId, SolarCameraPreset, SolarLayerKey, SolarPickId } from '../solar/mode';
import type { BiText, McqQuestion } from './lessons';
import { SOLAR_LESSONS } from './solar-lessons';
import type { QuizVerdict } from './quiz-geom';

export type SolarQuizCategoryId = 'solar-all' | 'solar-planets' | 'solar-moons' | 'solar-concepts';

export interface Solar3DQuestion {
  id: string;
  kind: 'solar-3d';
  category: 'solar-planets' | 'solar-moons';
  targetId: SolarPickId;
  targetName: BiText;
  /** Group used to award partial 'close' credit when clicking a sibling (e.g., another Galilean moon or rocky planet). */
  siblingGroup: 'inner-rocky' | 'gas-giant' | 'ice-giant' | 'dwarf' | 'jovian-moon' | 'saturn-moon' | 'outer-moon' | 'belt' | 'probe' | 'star';
  prompt: BiText;
  hint: BiText;
  note: BiText;
  /** Initial camera & layer setup so the target is visible & clickable without spoiling its label. */
  setup: {
    focus: FocusId | SolarCameraPreset;
    zoomK?: number;
    el?: number;
    layers: Partial<Record<SolarLayerKey, boolean>>;
  };
  /** Reveal framing after answering. */
  reveal: {
    focus: FocusId | SolarCameraPreset;
    zoomK?: number;
  };
}

export type SolarQuizItem = Solar3DQuestion | (McqQuestion & { kind: 'mcq'; category: 'solar-concepts' });

const bt = (en: string, az: string): BiText => ({ en, az });

/** Bilingual display labels for all pickable Solar bodies, probes, comets, and belts. */
export const SOLAR_TARGET_NAMES: Record<string, BiText> = {
  sun: bt('Sun', 'Günəş'),
  mercury: bt('Mercury', 'Merkuri'),
  venus: bt('Venus', 'Venera'),
  earth: bt('Earth', 'Yer'),
  mars: bt('Mars', 'Mars'),
  jupiter: bt('Jupiter', 'Yupiter'),
  saturn: bt('Saturn', 'Saturn'),
  uranus: bt('Uranus', 'Uran'),
  neptune: bt('Neptune', 'Neptun'),
  pluto: bt('Pluto', 'Pluton'),
  ceres: bt('Ceres', 'Serera'),
  eris: bt('Eris', 'Eris'),
  haumea: bt('Haumea', 'Haumea'),
  makemake: bt('Makemake', 'Makemake'),
  moon: bt('Moon', 'Ay'),
  io: bt('Io', 'İo'),
  europa: bt('Europa', 'Avropa'),
  ganymede: bt('Ganymede', 'Qanimed'),
  callisto: bt('Callisto', 'Kallisto'),
  titan: bt('Titan', 'Titan'),
  enceladus: bt('Enceladus', 'Enselad'),
  phobos: bt('Phobos', 'Fobos'),
  deimos: bt('Deimos', 'Deymos'),
  triton: bt('Triton', 'Triton'),
  charon: bt('Charon', 'Xaron'),
  mainBelt: bt('Main Asteroid Belt', 'Əsas Asteroid Qurşağı'),
  trojans: bt('Jupiter Trojans (L4/L5)', 'Yupiter Troyalıları (L4/L5)'),
  kuiper: bt('Kuiper Belt', 'Koyper Qurşağı'),
  voyager1: bt('Voyager 1', 'Voyager 1'),
  voyager2: bt('Voyager 2', 'Voyager 2'),
  newhorizons: bt('New Horizons', 'New Horizons'),
  parker: bt('Parker Solar Probe', 'Parker Günəş Zondu'),
  juno: bt('Juno', 'Juno'),
  europaclipper: bt('Europa Clipper', 'Europa Clipper'),
  psyche: bt('Psyche', 'Psyche'),
  juice: bt('ESA Juice', 'ESA Juice'),
  jwst: bt('JWST', 'JWST'),
  'comet-1p': bt('1P/Halley', '1P/Halley'),
  'comet-2p': bt('2P/Encke', '2P/Enke'),
  'comet-67p': bt('67P/Churyumov–Gerasimenko', '67P/Çuryumov–Gerasimenko'),
};

const SIBLING_OF: Record<string, Solar3DQuestion['siblingGroup']> = {
  sun: 'star',
  mercury: 'inner-rocky',
  venus: 'inner-rocky',
  earth: 'inner-rocky',
  mars: 'inner-rocky',
  jupiter: 'gas-giant',
  saturn: 'gas-giant',
  uranus: 'ice-giant',
  neptune: 'ice-giant',
  pluto: 'dwarf',
  ceres: 'dwarf',
  eris: 'dwarf',
  haumea: 'dwarf',
  makemake: 'dwarf',
  io: 'jovian-moon',
  europa: 'jovian-moon',
  ganymede: 'jovian-moon',
  callisto: 'jovian-moon',
  titan: 'saturn-moon',
  enceladus: 'saturn-moon',
  moon: 'outer-moon',
  triton: 'outer-moon',
  charon: 'outer-moon',
  phobos: 'outer-moon',
  deimos: 'outer-moon',
  mainBelt: 'belt',
  trojans: 'belt',
  kuiper: 'belt',
  voyager1: 'probe',
  voyager2: 'probe',
  newhorizons: 'probe',
  parker: 'probe',
  juno: 'probe',
  europaclipper: 'probe',
  psyche: 'probe',
  juice: 'probe',
  jwst: 'probe',
};

const INNER_LAYERS: Partial<Record<SolarLayerKey, boolean>> = {
  orbits: true,
  mainBelt: true,
  trojans: false,
  kuiper: false,
  comets: false,
  probes: false,
  heliosphere: false,
  habitableZone: false,
};

const OUTER_LAYERS: Partial<Record<SolarLayerKey, boolean>> = {
  orbits: true,
  mainBelt: true,
  trojans: false,
  kuiper: true,
  comets: false,
  probes: false,
  heliosphere: false,
  habitableZone: false,
};

export const SOLAR_3D_QUESTIONS: Solar3DQuestion[] = [
  // ---- Planets & Dwarf Planets (12) ----
  {
    id: 'sol3d-mercury',
    kind: 'solar-3d',
    category: 'solar-planets',
    targetId: 'mercury',
    targetName: SOLAR_TARGET_NAMES.mercury,
    siblingGroup: 'inner-rocky',
    prompt: bt(
      'Click Mercury — the innermost, fastest-orbiting rocky planet (88-day year).',
      'Merkurini tapıb klikləyin — Günəşə ən yaxın və ən sürətli qayalıq planet (88 günlük il).',
    ),
    hint: bt('Look on the tightest elliptical orbit right next to the Sun (0.39 AU).', 'Günəşin dərhal yanındakı ən dar ellips orbitinə baxın (0,39 AB).'),
    note: bt('Mercury races around the Sun at 47.4 km/s average speed with an eccentricity of 0.206.', 'Merkuri 0,206 ekssentrisitetlə Günəş ətrafında orta hesabla 47,4 km/san sürətlə dövr edir.'),
    setup: { focus: 'system-hz', layers: INNER_LAYERS },
    reveal: { focus: 'mercury' },
  },
  {
    id: 'sol3d-venus',
    kind: 'solar-3d',
    category: 'solar-planets',
    targetId: 'venus',
    targetName: SOLAR_TARGET_NAMES.venus,
    siblingGroup: 'inner-rocky',
    prompt: bt(
      'Click Venus — Earth’s size twin wrapped in a crushing 92-bar CO₂ greenhouse.',
      'Veneranı klikləyin — 92 barlıq CO₂ istixana örtüyünə bürünmüş Yerin ölçü əkizi.',
    ),
    hint: bt('Second orbit from the Sun (0.72 AU), just inside Earth’s blue-white path.', 'Günəşdən ikinci orbit (0,72 AB), Yerin orbitinin dərhal daxilində.'),
    note: bt('Venus rotates backward (retrograde, 177.4° tilt) and reaches 464 °C at the surface.', 'Venera əks istiqamətdə fırlanır (177,4° ox meyli) və səthi 464 °C-yə çatır.'),
    setup: { focus: 'system-hz', layers: INNER_LAYERS },
    reveal: { focus: 'venus' },
  },
  {
    id: 'sol3d-earth',
    kind: 'solar-3d',
    category: 'solar-planets',
    targetId: 'earth',
    targetName: SOLAR_TARGET_NAMES.earth,
    siblingGroup: 'inner-rocky',
    prompt: bt(
      'Click Earth — the third planet at 1.00 AU inside the Habitable Zone.',
      'Yeri klikləyin — Yaşanabilən Zonanın mərkəzində, 1,00 AB məsafədə yerləşən üçüncü planet.',
    ),
    hint: bt('Third orbit from the Sun, right between Venus and reddish Mars.', 'Günəşdən üçüncü orbit, Venera ilə qırmızımtıl Marsın tam arasında.'),
    note: bt('Earth’s 1.00 AU orbit, liquid outer-core magnetosphere, and N₂/O₂ air keep surface oceans liquid.', 'Yerin 1,00 AB orbiti, maqnitosferi və atmosferi səth okeanlarını maye halda saxlayır.'),
    setup: { focus: 'system-hz', layers: { ...INNER_LAYERS, habitableZone: true } },
    reveal: { focus: 'earth' },
  },
  {
    id: 'sol3d-mars',
    kind: 'solar-3d',
    category: 'solar-planets',
    targetId: 'mars',
    targetName: SOLAR_TARGET_NAMES.mars,
    siblingGroup: 'inner-rocky',
    prompt: bt(
      'Click Mars — the Red Planet orbiting just inside the Main Asteroid Belt.',
      'Marsı klikləyin — Əsas Asteroid Qurşağının dərhal daxilində dövr edən Qırmızı Planet.',
    ),
    hint: bt('Fourth orbit from the Sun (1.52 AU), just inside the dusty Main Belt.', 'Günəşdən dördüncü orbit (1,52 AB), Əsas Asteroid Qurşağının dərhal daxilində.'),
    note: bt('Mars hosts Olympus Mons and Valles Marineris; its 0.006-bar CO₂ atmosphere averages −63 °C.', 'Marsda Olimp vulkanı və Mariner vadisi yerləşir; 0,006 barlıq atmosferində orta temperatur −63 °C-dir.'),
    setup: { focus: 'system-inner', layers: INNER_LAYERS },
    reveal: { focus: 'mars' },
  },
  {
    id: 'sol3d-jupiter',
    kind: 'solar-3d',
    category: 'solar-planets',
    targetId: 'jupiter',
    targetName: SOLAR_TARGET_NAMES.jupiter,
    siblingGroup: 'gas-giant',
    prompt: bt(
      'Click Jupiter — the largest planet in the Solar System (318 Earth masses).',
      'Yupiteri klikləyin — Günəş Sisteminin ən böyük planeti (318 Yer kütləsi).',
    ),
    hint: bt('Fifth planet from the Sun (5.20 AU), the first giant outside the Main Asteroid Belt.', 'Günəşdən beşinci planet (5,20 AB), Əsas Asteroid Qurşağından sonrakı ilk nəhəng.'),
    note: bt('Jupiter rotates in under 10 hours and shepherds both the Main Asteroid Belt and its L4/L5 Trojans.', 'Yupiter 10 saatdan az müddətdə öz oxu ətrafında fırlanır və asteroid qurşaqlarını formalaşdırır.'),
    setup: { focus: 'system-outer', layers: OUTER_LAYERS },
    reveal: { focus: 'jupiter' },
  },
  {
    id: 'sol3d-saturn',
    kind: 'solar-3d',
    category: 'solar-planets',
    targetId: 'saturn',
    targetName: SOLAR_TARGET_NAMES.saturn,
    siblingGroup: 'gas-giant',
    prompt: bt(
      'Click Saturn — the bright ringed gas giant with mean density below water.',
      'Saturnu klikləyin — orta sıxlığı sudan aşağı olan parlaq halqalı qaz nəhəngi.',
    ),
    hint: bt('Sixth orbit (9.58 AU), recognizable by its wide luminous icy ring system.', 'Altıncı orbit (9,58 AB), enli parlaq buz halqaları ilə seçilir.'),
    note: bt('Saturn’s main rings span ~280,000 km across yet are often only tens of meters thick.', 'Saturnun əsas halqalarının eni ~280 000 km olsa da, qalınlığı əksər yerlərdə cəmi onlarla metrdir.'),
    setup: { focus: 'system-outer', layers: OUTER_LAYERS },
    reveal: { focus: 'saturn' },
  },
  {
    id: 'sol3d-uranus',
    kind: 'solar-3d',
    category: 'solar-planets',
    targetId: 'uranus',
    targetName: SOLAR_TARGET_NAMES.uranus,
    siblingGroup: 'ice-giant',
    prompt: bt(
      'Click Uranus — the cyan ice giant rolling on its side at a 97.8° axial tilt.',
      'Uranı klikləyin — 97,8° ox əyriliyi ilə böyrü üstə diyirlənən firuzəyi buz nəhəngi.',
    ),
    hint: bt('Seventh orbit from the Sun (19.2 AU), pale cyan between Saturn and deep-blue Neptune.', 'Günəşdən yeddinci orbit (19,2 AB), Saturn ilə tünd-mavi Neptunun arasında.'),
    note: bt('Uranus takes 84 Earth years per orbit, giving each pole 42 continuous years of sunlight.', 'Uran Günəş ətrafında 84 ildə dövr edir; hər qütb 42 il fasiləsiz günəş işığı alır.'),
    setup: { focus: 'system', layers: OUTER_LAYERS },
    reveal: { focus: 'uranus' },
  },
  {
    id: 'sol3d-neptune',
    kind: 'solar-3d',
    category: 'solar-planets',
    targetId: 'neptune',
    targetName: SOLAR_TARGET_NAMES.neptune,
    siblingGroup: 'ice-giant',
    prompt: bt(
      'Click Neptune — the outermost major planet (30.1 AU), discovered by mathematics.',
      'Neptunu klikləyin — riyazi hesablamalarla kəşf olunmuş ən uzaq əsas planet (30,1 AB).',
    ),
    hint: bt('Eighth orbit (30.1 AU), deep azure right at the inner edge of the Kuiper Belt.', 'Səkkizinci orbit (30,1 AB), Koyper Qurşağının daxili sərhədində tünd-mavi planet.'),
    note: bt('Neptune was predicted by Le Verrier & Adams from Uranus’s orbital perturbations and found in 1846.', 'Neptun Uranın orbit sapmalarından riyazi yolla hesablanaraq 1846-cı ildə kəşf edildi.'),
    setup: { focus: 'system', layers: OUTER_LAYERS },
    reveal: { focus: 'neptune' },
  },
  {
    id: 'sol3d-ceres',
    kind: 'solar-3d',
    category: 'solar-planets',
    targetId: 'ceres',
    targetName: SOLAR_TARGET_NAMES.ceres,
    siblingGroup: 'dwarf',
    prompt: bt(
      'Click Ceres — the largest body and only dwarf planet in the Main Asteroid Belt.',
      'Sereranı klikləyin — Əsas Asteroid Qurşağının ən böyük cismi və yeganə cırtdan planeti.',
    ),
    hint: bt('Look right inside the Main Asteroid Belt (~2.77 AU) between Mars and Jupiter.', 'Marsla Yupiter arasındakı Əsas Asteroid Qurşağının (~2,77 AB) tam daxilinə baxın.'),
    note: bt('Explored by NASA’s Dawn orbiter in 2015–2018, Ceres holds bright salt deposits left by ancient brine.', 'NASA-nın Dawn aparatı 2015–2018-ci illərdə Sererada qədim duzlu su qalıqları aşkar etdi.'),
    setup: { focus: 'system-inner', layers: INNER_LAYERS },
    reveal: { focus: 'ceres' },
  },
  {
    id: 'sol3d-pluto',
    kind: 'solar-3d',
    category: 'solar-planets',
    targetId: 'pluto',
    targetName: SOLAR_TARGET_NAMES.pluto,
    siblingGroup: 'dwarf',
    prompt: bt(
      'Click Pluto — the famous Kuiper Belt dwarf planet visited by New Horizons in 2015.',
      'Plutonu klikləyin — 2015-ci ildə New Horizons tərəfindən ziyarət olunan Koyper Qurşağı cırtdan planeti.',
    ),
    hint: bt('Look along the tilted elliptical orbit extending beyond Neptune into the Kuiper Belt (~39.5 AU).', 'Neptundan kənarda Koyper Qurşağına uzanan meyilli elliptik orbitə (~39,5 AB) baxın.'),
    note: bt('Pluto’s nitrogen-ice plain Sputnik Planitia and large moon Charon form a tight binary-like system.', 'Plutonun azot buzu düzənliyi Sputnik Planitia və iri peyki Xaron sıx qoşa sistem yaradır.'),
    setup: { focus: 'kuiper-view', layers: OUTER_LAYERS },
    reveal: { focus: 'pluto' },
  },
  {
    id: 'sol3d-sun',
    kind: 'solar-3d',
    category: 'solar-planets',
    targetId: 'sun',
    targetName: SOLAR_TARGET_NAMES.sun,
    siblingGroup: 'star',
    prompt: bt(
      'Click the Sun — our G2V star containing 99.86% of the Solar System’s mass.',
      'Günəşi klikləyin — Günəş Sisteminin ümumi kütləsinin 99,86%-ni saxlayan G2V ulduzu.',
    ),
    hint: bt('The luminous golden star at the center of every planetary orbit.', 'Bütün planet orbitlərinin mərkəzindəki parlaq qızılı ulduz.'),
    note: bt('Nuclear fusion in the Sun’s core converts ~600 million tonnes of hydrogen to helium every second.', 'Günəşin nüvəsində termonüvə reaksiyası hər saniyə ~600 milyon ton hidrogeni heliuma çevirir.'),
    setup: { focus: 'system-inner', layers: INNER_LAYERS },
    reveal: { focus: 'sun' },
  },
  {
    id: 'sol3d-eris',
    kind: 'solar-3d',
    category: 'solar-planets',
    targetId: 'eris',
    targetName: SOLAR_TARGET_NAMES.eris,
    siblingGroup: 'dwarf',
    prompt: bt(
      'Click Eris — the distant, highly inclined dwarf planet that triggered the 2006 IAU redefinition.',
      'Erisi klikləyin — 2006-cı ildə IAU-nun planet tərifini yeniləməsinə səbəb olan uzaq cırtdan planet.',
    ),
    hint: bt('Look far outside the Kuiper Belt on a steep 44°-inclined orbit (~67.9 AU mean).', 'Koyper Qurşağından çox kənarda 44° meyilli uzaq orbitdə (~67,9 AB) axtarın.'),
    note: bt('Eris is ~27% more massive than Pluto and takes 559 Earth years to orbit the Sun once.', 'Eris Plutondan ~27% daha kütləlidir və Günəş ətrafında bir dövrü 559 Yer ili çəkir.'),
    setup: { focus: 'kuiper-view', layers: OUTER_LAYERS },
    reveal: { focus: 'eris' },
  },

  // ---- Moons, Belts & Deep Space Probes (12) ----
  {
    id: 'sol3d-moon',
    kind: 'solar-3d',
    category: 'solar-moons',
    targetId: 'moon',
    targetName: SOLAR_TARGET_NAMES.moon,
    siblingGroup: 'outer-moon',
    prompt: bt(
      'Click Earth’s Moon — the tidally locked natural satellite driving ocean tides and eclipses.',
      'Yerin Ayını klikləyin — okean qabarmalarını və tutulmaları yaradan təbii peyk.',
    ),
    hint: bt('Look on the silver orbit circling Earth right beside our planet.', 'Yerin dərhal ətrafında fırlanan gümüşü orbitdə axtarın.'),
    note: bt('The Moon orbits Earth every 27.3 days at ~384,400 km and stabilizes Earth’s 23.4° axial tilt.', 'Ay 27,3 gündə bir Yer ətrafında (~384 400 km) dövr edir və Yerin 23,4° ox meylini sabit saxlayır.'),
    setup: { focus: 'earth', zoomK: 4.2, el: 0.42, layers: INNER_LAYERS },
    reveal: { focus: 'moon' },
  },
  {
    id: 'sol3d-io',
    kind: 'solar-3d',
    category: 'solar-moons',
    targetId: 'io',
    targetName: SOLAR_TARGET_NAMES.io,
    siblingGroup: 'jovian-moon',
    prompt: bt(
      'Click Io — the innermost Galilean moon and the most volcanically active world in the Solar System.',
      'İonu klikləyin — Yupiterə ən yaxın Qaliley peyki və Günəş Sisteminin ən vulkanik dünyası.',
    ),
    hint: bt('Look on the innermost orbit closest to Jupiter (1.77-day period).', 'Yupiterə ən yaxın daxili peyk orbitinə baxın (1,77 günlük dövr).'),
    note: bt('Tidal flexing from Jupiter and Laplace resonance with Europa & Ganymede powers over 400 active volcanoes on Io.', 'Yupiterin qabarma təsiri və Avropa–Qanimed rezonansı İoda 400-dən çox aktiv vulkanı qızdırır.'),
    setup: { focus: 'jupiter', zoomK: 5.4, el: 0.46, layers: OUTER_LAYERS },
    reveal: { focus: 'io' },
  },
  {
    id: 'sol3d-europa',
    kind: 'solar-3d',
    category: 'solar-moons',
    targetId: 'europa',
    targetName: SOLAR_TARGET_NAMES.europa,
    siblingGroup: 'jovian-moon',
    prompt: bt(
      'Click Europa — Jupiter’s second Galilean moon, hiding a global subsurface salty ocean.',
      'Avropanı klikləyin — buz qabığı altında qlobal duzlu okean gizlədən Yupiterin ikinci Qaliley peyki.',
    ),
    hint: bt('Second orbit outward from Jupiter (3.55-day period), bright icy-white disc.', 'Yupiterdən kənara doğru ikinci peyk orbiti (3,55 gün), parlaq buz-ağ disk.'),
    note: bt('NASA’s Europa Clipper (launched 2024) will arrive in 2030 to assess Europa’s ocean habitability.', 'NASA-nın 2024-cü ildə buraxılmış Europa Clipper aparatı 2030-cu ildə Avropanın okeanını tədqiq edəcək.'),
    setup: { focus: 'jupiter', zoomK: 5.4, el: 0.46, layers: OUTER_LAYERS },
    reveal: { focus: 'europa' },
  },
  {
    id: 'sol3d-ganymede',
    kind: 'solar-3d',
    category: 'solar-moons',
    targetId: 'ganymede',
    targetName: SOLAR_TARGET_NAMES.ganymede,
    siblingGroup: 'jovian-moon',
    prompt: bt(
      'Click Ganymede — the largest moon in the Solar System (bigger than Mercury!) with its own magnetic field.',
      'Qanimedi klikləyin — Merkuridən böyük olan, öz maqnit sahəsinə malik Günəş Sisteminin ən iri peyki.',
    ),
    hint: bt('Third Galilean orbit outward from Jupiter (7.15-day period).', 'Yupiterdən üçüncü Qaliley orbiti (7,15 günlük dövr).'),
    note: bt('At 5,262 km wide, Ganymede is the only moon known to generate an intrinsic dipole magnetosphere.', '5 262 km diametrli Qanimed öz daxili maqnit sahəsini yaradan yeganə məlum peykdir.'),
    setup: { focus: 'jupiter', zoomK: 6.4, el: 0.48, layers: OUTER_LAYERS },
    reveal: { focus: 'ganymede' },
  },
  {
    id: 'sol3d-callisto',
    kind: 'solar-3d',
    category: 'solar-moons',
    targetId: 'callisto',
    targetName: SOLAR_TARGET_NAMES.callisto,
    siblingGroup: 'jovian-moon',
    prompt: bt(
      'Click Callisto — the outermost, heavily cratered Galilean moon of Jupiter.',
      'Kallistonu klikləyin — Yupiterin ən kənar, qədim kraterlərlə örtülü Qaliley peyki.',
    ),
    hint: bt('Fourth and widest of Jupiter’s four big moon orbits (16.7-day period).', 'Yupiterin dörd böyük peyk orbitindən ən genişi və ən uzağı (16,7 gün).'),
    note: bt('Callisto’s ancient icy surface preserves the oldest crater record in the Jovian system.', 'Kallistonun qədim buzlu səthi Yupiter sisteminin ən yaşlı krater tarixini qoruyub saxlayır.'),
    setup: { focus: 'jupiter', zoomK: 7.4, el: 0.52, layers: OUTER_LAYERS },
    reveal: { focus: 'callisto' },
  },
  {
    id: 'sol3d-titan',
    kind: 'solar-3d',
    category: 'solar-moons',
    targetId: 'titan',
    targetName: SOLAR_TARGET_NAMES.titan,
    siblingGroup: 'saturn-moon',
    prompt: bt(
      'Click Titan — Saturn’s hazy giant moon with a thick nitrogen atmosphere and liquid methane lakes.',
      'Titanı klikləyin — qalın azot atmosferi və maye metan gölləri olan Saturnun nəhəng peyki.',
    ),
    hint: bt('Look on the wider outer orbit around Saturn — golden-orange disc (15.9-day period).', 'Saturn ətrafındakı daha geniş xarici orbitə baxın — qızılı-narıncı disk (15,9 gün).'),
    note: bt('ESA’s Huygens probe landed on Titan in 2005, revealing river channels carved by liquid hydrocarbons at −179 °C.', 'ESA-nın Huygens zondu 2005-ci ildə Titana enərək −179 °C-də maye metan çaylarını çəkdi.'),
    setup: { focus: 'saturn', zoomK: 4.5, el: 0.42, layers: OUTER_LAYERS },
    reveal: { focus: 'titan' },
  },
  {
    id: 'sol3d-enceladus',
    kind: 'solar-3d',
    category: 'solar-moons',
    targetId: 'enceladus',
    targetName: SOLAR_TARGET_NAMES.enceladus,
    siblingGroup: 'saturn-moon',
    prompt: bt(
      'Click Enceladus — Saturn’s bright icy inner moon shooting water-vapor geysers into space.',
      'Enseladı klikləyin — kosmosa su buxarı qeyzerləri püskürən Saturnun parlaq buzlu daxili peyki.',
    ),
    hint: bt('Close inner orbit just outside Saturn’s bright main rings (1.37-day period).', 'Saturnun parlaq əsas halqalarının dərhal xaricindəki daxili orbit (1,37 gün).'),
    note: bt('Cassini flew through Enceladus’s south-polar plumes, detecting water, salts, silica nanoparticles, and organic molecules.', 'Cassini aparatı Enseladın cənub qütb püskürmələrindən keçərək su, duz və üzvi molekullar aşkar etdi.'),
    setup: { focus: 'saturn', zoomK: 3.4, el: 0.42, layers: OUTER_LAYERS },
    reveal: { focus: 'enceladus' },
  },
  {
    id: 'sol3d-triton',
    kind: 'solar-3d',
    category: 'solar-moons',
    targetId: 'triton',
    targetName: SOLAR_TARGET_NAMES.triton,
    siblingGroup: 'outer-moon',
    prompt: bt(
      'Click Triton — Neptune’s largest moon, orbiting backward as a captured Kuiper Belt object.',
      'Tritonu klikləyin — Neptunun əks istiqamətdə fırlanan, tutulmuş Koyper Qurşağı mənşəli ən böyük peyki.',
    ),
    hint: bt('Look on the tilted orbit circling deep-blue Neptune.', 'Tünd-mavi Neptunun ətrafındakı meyilli orbitdə axtarın.'),
    note: bt('Triton’s retrograde orbit proves Neptune captured it from the Kuiper Belt; Voyager 2 saw active nitrogen geysers there.', 'Tritonun əks orbiti onun Koyper Qurşağından tutulduğunu sübut edir; Voyager 2 burada azot qeyzerləri çəkdi.'),
    setup: { focus: 'neptune', zoomK: 6.2, el: 0.58, layers: OUTER_LAYERS },
    reveal: { focus: 'triton' },
  },
  {
    id: 'sol3d-mainbelt',
    kind: 'solar-3d',
    category: 'solar-moons',
    targetId: 'mainBelt',
    targetName: SOLAR_TARGET_NAMES.mainBelt,
    siblingGroup: 'belt',
    prompt: bt(
      'Click anywhere inside the Main Asteroid Belt — the rocky ring orbiting between Mars and Jupiter.',
      'Əsas Asteroid Qurşağının üzərinə klikləyin — Mars ilə Yupiter arasında dövr edən qayalıq halqa.',
    ),
    hint: bt('Click the dense dusty band of thousands of asteroids between the 4th and 5th planetary orbits (2.1–3.3 AU).', '4-cü və 5-ci planet orbitləri arasındakı sıx asteroid zolağına klikləyin (2,1–3,3 AB).'),
    note: bt('4,000 real JPL Small-Body Database asteroids are rendered here, showing the Kirkwood resonance gaps.', 'Burada 4 000 real JPL asteroidi Kirkvud rezonans boşluqları ilə birlikdə vizuallaşdırılır.'),
    setup: { focus: 'system-inner', layers: { ...INNER_LAYERS, mainBelt: true } },
    reveal: { focus: 'system-inner' },
  },
  {
    id: 'sol3d-trojans',
    kind: 'solar-3d',
    category: 'solar-moons',
    targetId: 'trojans',
    targetName: SOLAR_TARGET_NAMES.trojans,
    siblingGroup: 'belt',
    prompt: bt(
      'Click one of the Jupiter Trojan swarms — asteroids trapped 60° ahead (L4) or behind (L5) Jupiter.',
      'Yupiter Troyalıları dəstələrindən birinə klikləyin — Yupiterdən 60° irəlidə (L4) və ya arxada (L5) yerləşən asteroidlər.',
    ),
    hint: bt('Find Jupiter’s orbit (5.2 AU) and click the clustered asteroid cloud ±60° along the same orbit.', 'Yupiterin orbitini (5,2 AB) tapın və eyni orbitdə ondan ±60° kənardakı asteroid buluduna klikləyin.'),
    note: bt('Jupiter’s L4 and L5 Lagrange points host two stable swarms of primordial asteroids now targeted by NASA’s Lucy mission.', 'Yupiterin L4 və L5 Laqranj nöqtələrində qədim asteroid dəstələri toplanıb; NASA-nın Lucy aparatı ora uçur.'),
    setup: { focus: 'system-outer', layers: { ...OUTER_LAYERS, mainBelt: true, trojans: true, kuiper: false } },
    reveal: { focus: 'system-outer' },
  },
  {
    id: 'sol3d-kuiper',
    kind: 'solar-3d',
    category: 'solar-moons',
    targetId: 'kuiper',
    targetName: SOLAR_TARGET_NAMES.kuiper,
    siblingGroup: 'belt',
    prompt: bt(
      'Click inside the Kuiper Belt — the vast icy disc extending from 30 to 55+ AU beyond Neptune.',
      'Koyper Qurşağının üzərinə klikləyin — Neptundan kənarda 30–55+ AB aralığında uzanan nəhəng buz diski.',
    ),
    hint: bt('Click the wide icy ring outside Neptune’s orbit (the outermost planet).', 'Ən kənar əsas planet olan Neptunun orbitindən xaricdəki geniş buzlu halqaya klikləyin.'),
    note: bt('Home to Pluto, Eris, Haumea, and Makemake, the Kuiper Belt is twenty times wider than the Main Asteroid Belt.', 'Pluton, Eris, Haumea və Makemakenin evi olan Koyper Qurşağı Əsas Qurşaqdan iyirmi dəfə enlidir.'),
    setup: { focus: 'kuiper-view', layers: { ...OUTER_LAYERS, kuiper: true } },
    reveal: { focus: 'kuiper-view' },
  },
  {
    id: 'sol3d-voyager1',
    kind: 'solar-3d',
    category: 'solar-moons',
    targetId: 'voyager1',
    targetName: SOLAR_TARGET_NAMES.voyager1,
    siblingGroup: 'probe',
    prompt: bt(
      'Click Voyager 1 — humanity’s farthest spacecraft, now flying past 165 AU beyond the Heliopause.',
      'Voyager 1-i klikləyin — Heliopauzadan kənarda, 165 AB-dən uzaqda uçan insanlığın ən uzaq kosmik aparatı.',
    ),
    hint: bt('Look beyond the glowing Heliopause nose for the farthest spacecraft beacon out in interstellar space.', 'Parlayan Heliopauza burnundan kənarda ulduzlararası fəzadakı ən uzaq aparat işarəsinə baxın.'),
    note: bt('Launched in 1977, Voyager 1 crossed the Heliopause in 2012 and sends radio signals taking ~23 hours to reach Earth.', '1977-ci ildə buraxılan Voyager 1 2012-ci ildə Heliopauzanı keçdi; siqnalları Yerə ~23 saata çatır.'),
    setup: { focus: 'heliosphere-view', layers: { orbits: true, kuiper: true, probes: true, heliosphere: true, mainBelt: false, trojans: false, comets: false, habitableZone: false } },
    reveal: { focus: 'voyager1' },
  },
];

// Additional standalone Solar concept MCQs (4 extra + 16 from SOLAR_LESSONS = 20 total)
const EXTRA_SOLAR_MCQS: McqQuestion[] = [
  {
    id: 'mcq-extra-titan',
    prompt: bt(
      'Which moon in the Solar System has a dense nitrogen atmosphere (1.45 bar) and surface lakes of liquid methane and ethane?',
      'Günəş Sistemində sıx azot atmosferinə (1,45 bar) və səthində maye metan-etan göllərinə malik peyk hansıdır?',
    ),
    choices: [
      bt('Titan (moon of Saturn)', 'Titan (Saturnun peyki)'),
      bt('Io (moon of Jupiter)', 'İo (Yupiterin peyki)'),
      bt('Phobos (moon of Mars)', 'Fobos (Marsın peyki)'),
      bt('Earth’s Moon', 'Yerin Ayı'),
    ],
    correctIndex: 0,
    hint: bt('ESA’s Huygens lander touched down on this orange-hazed Saturnian moon in 2005.', 'ESA-nın Huygens aparatı 2005-ci ildə Saturnun bu narıncı dumanlı peykinə enmişdi.'),
    note: bt('Titan is the only moon with a dense atmosphere and stable surface liquids — hydrocarbons at −179 °C instead of water.', 'Titan sıx atmosferə və səthdə sabit maye göllərə malik yeganə peykdir (−179 °C-də su əvəzinə karbohidrogenlər).'),
    solarPreview: { focus: 'titan' },
  },
  {
    id: 'mcq-extra-lighttime',
    prompt: bt(
      'About how long does sunlight take to travel 1 Astronomical Unit (149.6 million km) from the Sun to Earth?',
      'Günəş işığının 1 Astronomik Vahid (149,6 milyon km) məsafəni Günəşdən Yerə qət etməsi təxminən nə qədər çəkir?',
    ),
    choices: [
      bt('About 1.3 seconds', 'Təxminən 1,3 saniyə'),
      bt('About 8 minutes 20 seconds', 'Təxminən 8 dəqiqə 20 saniyə'),
      bt('About 4 hours 10 minutes', 'Təxminən 4 saat 10 dəqiqə'),
      bt('About 1 full day', 'Təxminən 1 tam gün'),
    ],
    correctIndex: 1,
    hint: bt('Divide 149,597,871 km by the speed of light (~299,792 km/s) ≈ 499 seconds.', '149 597 871 km-i işıq sürətinə (~299 792 km/san) bölün ≈ 499 saniyə.'),
    note: bt('Sunlight reaches Earth in 8.3 minutes, Mars in ~12.7 minutes, Neptune in 4.2 hours, and Voyager 1 in nearly 23 hours.', 'Günəş işığı Yerə 8,3 dəqiqəyə, Marsa ~12,7 dəqiqəyə, Neptuna 4,2 saata, Voyager 1-ə isə təxminən 23 saata çatır.'),
    solarPreview: { focus: 'system-hz', layers: { orbits: true } },
  },
  {
    id: 'mcq-extra-io-volcanoes',
    prompt: bt(
      'Why is Jupiter’s small moon Io the most volcanically active body in the entire Solar System?',
      'Yupiterin kiçik İo peyki niyə bütün Günəş Sisteminin ən vulkanik cismidir?',
    ),
    choices: [
      bt('Continuous tidal kneading caused by Jupiter’s gravity and orbital resonance with Europa & Ganymede', 'Yupiterin qravitasiyası və Avropa–Qanimedlə orbital rezonansın yaratdığı fasiləsiz qabarma istiliyi'),
      bt('Io orbits closer to the Sun than Mercury', 'İo Günəşə Merkuridən daha yaxındır'),
      bt('Io is made of pure burning hydrogen', 'İo tamamilə yanan hidrogendən ibarətdir'),
      bt('Frequent collisions with Saturn’s rings', 'Saturnun halqaları ilə tez-tez toqquşması'),
    ],
    correctIndex: 0,
    hint: bt('Io’s orbit is kept slightly elliptical by Europa and Ganymede, flexing its rocky interior by tens of meters every 42 hours.', 'Avropa və Qanimed İonun orbitini bir az elliptik saxlayaraq daxilini hər 42 saatda onlarla metr əyir.'),
    note: bt('Over 400 active silicate and sulfur volcanoes constantly resurface Io — erasing impact craters almost completely.', '400-dən çox aktiv silikat və kükürd vulkanı İonun səthini daim yeniləyir və kraterləri silir.'),
    solarPreview: { focus: 'io' },
  },
  {
    id: 'mcq-extra-triton',
    prompt: bt(
      'What strongly indicates that Neptune’s largest moon Triton did NOT form in place around Neptune?',
      'Neptunun ən böyük peyki Tritonun Neptun ətrafında yerində yaranmadığını göstərən əsas sübut nədir?',
    ),
    choices: [
      bt('Triton orbits backward (retrograde) in a steeply inclined orbit — the hallmark of a captured Kuiper Belt object.', 'Triton kəskin meyilli orbitdə əks istiqamətdə (retroqrad) dövr edir — bu, tutulmuş Koyper Qurşağı cisminin əlamətidir.'),
      bt('Triton is larger than Neptune itself.', 'Triton Neptunun özündən böyükdür.'),
      bt('Triton is composed entirely of liquid iron.', 'Triton tamamilə maye dəmirdən ibarətdir.'),
      bt('Triton orbits in the exact same plane as the Main Asteroid Belt.', 'Triton Əsas Asteroid Qurşağı ilə tam eyni müstəvidə dövr edir.'),
    ],
    correctIndex: 0,
    hint: bt('Moons born from a planet’s circumplanetary disc orbit in the same direction the planet spins.', 'Planetin ətrafındakı diskdən yaranan peyklər planetin fırlanma istiqamətində dövr edir.'),
    note: bt('Triton shares composition and size with Pluto, confirming it was captured from the Kuiper Belt early in Neptune’s history.', 'Triton ölçü və tərkibcə Plutona bənzəyir; Neptun onu erkən dövrdə Koyper Qurşağından tutub.'),
    solarPreview: { focus: 'triton' },
  },
];

export const SOLAR_MCQ_QUESTIONS: (McqQuestion & { kind: 'mcq'; category: 'solar-concepts' })[] = [
  ...SOLAR_LESSONS.flatMap((l) => l.checkQuestions ?? []),
  ...EXTRA_SOLAR_MCQS,
].map((q) => ({ ...q, kind: 'mcq' as const, category: 'solar-concepts' as const }));

export function isSolarQuizCategory(cat: string): cat is SolarQuizCategoryId {
  return cat === 'solar-all' || cat === 'solar-planets' || cat === 'solar-moons' || cat === 'solar-concepts';
}

export function solarQuizPool(cat: SolarQuizCategoryId): SolarQuizItem[] {
  if (cat === 'solar-planets') return SOLAR_3D_QUESTIONS.filter((q) => q.category === 'solar-planets');
  if (cat === 'solar-moons') return SOLAR_3D_QUESTIONS.filter((q) => q.category === 'solar-moons');
  if (cat === 'solar-concepts') return SOLAR_MCQ_QUESTIONS;
  // solar-all: full pool of 3D planets, moons/belts/probes, and concept MCQs
  return [...SOLAR_3D_QUESTIONS, ...SOLAR_MCQ_QUESTIONS];
}

export function scoreSolar3DPick(
  q: Solar3DQuestion,
  pickedId: SolarPickId | null,
): { verdict: QuizVerdict; rawPoints: number; pickedName: BiText | null } {
  const pickedName = pickedId ? (SOLAR_TARGET_NAMES[pickedId] ?? bt(pickedId, pickedId)) : null;
  if (!pickedId) return { verdict: 'miss', rawPoints: 0, pickedName: null };
  if (pickedId === q.targetId) return { verdict: 'perfect', rawPoints: 1000, pickedName };
  if (SIBLING_OF[pickedId] && SIBLING_OF[pickedId] === q.siblingGroup) {
    return { verdict: 'close', rawPoints: 350, pickedName };
  }
  return { verdict: 'miss', rawPoints: 0, pickedName };
}
