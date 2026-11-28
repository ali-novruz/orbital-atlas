/**
 * 4 interactive 3D Solar System curriculum lessons (AZ & EN) for the Teacher/Student Studio.
 *
 * IMPORTANT: Uses `import type` ONLY from `../solar/*` so the Solar 3D chunk remains 100% lazy-loaded
 * until a user enters Solar System mode or starts a Solar lesson/quiz.
 *
 * Scientific figures verified against NASA NSSDC Fact Sheets, JPL Horizons / SBDB, Kopparapu et al. (2013)
 * conservative Habitable Zone (0.95–1.67 AU), and IAU WGCCRE 2015 rotation models.
 */
import type { FocusId, SdoChannelId, SolarCameraPreset, SolarLayerKey } from '../solar/mode';
import type { BodyId } from '../solar/types';
import type { BiText, LessonPack, McqQuestion } from './lessons';

export interface SolarLessonStopConfig {
  /** Camera target: a body, probe, comet, or named system preset. */
  focus: FocusId | SolarCameraPreset;
  /** Optional zoom multiplier & camera elevation for moon systems or wide framing. */
  zoomK?: number;
  el?: number;
  /** 0 = visual scale (default), 1 = true 1:1 scale. */
  scale?: 0 | 1;
  /** Simulated time rate in sim seconds per real second (0 = paused, 1 = live, 86400 = 1 d/s, etc.). */
  rate?: number;
  /** ISO UTC epoch to jump to (clamped to 1800–2299). */
  dateUtc?: string;
  /** Explicit Solar layer states for this stop. */
  layers?: Partial<Record<SolarLayerKey, boolean>>;
  /** Open 3D interior cutaway on this body (null/omitted closes cutaway). */
  cutaway?: BodyId | null;
  /** Open side-by-side true-scale 3D comparison (null/omitted closes compare). */
  compare?: { a: BodyId; b: BodyId; cut?: boolean } | null;
  /** Show 3D spin-axis pole & equatorial plane overlay on this body. */
  axialAxis?: BodyId | null;
  /** Optional NASA SDO wavelength channel for the Sun. */
  sdo?: SdoChannelId;
  /** Show the live Kepler Orrery / Time Machine panel alongside the stop (desktop). */
  showTimeMachine?: boolean;
}

const bt = (en: string, az: string): BiText => ({ en, az });

const DUMMY_VIEW = { lat: 0, lon: 0, dist: 3 };

// ============================================================================
// End-of-lesson multiple-choice concept check questions (4 per lesson = 16)
// ============================================================================

const CHECK_ARCHITECTURE: McqQuestion[] = [
  {
    id: 'mcq-arch-frost',
    lessonId: 'solar-architecture',
    prompt: bt(
      'Why are the inner four planets small and rocky while the outer four are massive gas and ice giants?',
      'Niyə daxili dörd planet kiçik və qayalıq, xarici dörd planet isə nəhəng qaz və buz planetləridir?',
    ),
    choices: [
      bt(
        'Inside the frost line only metals and silicates condensed; beyond it abundant ices built huge cores that captured H₂ and He.',
        'Donma xəttinin daxilində yalnız metallar və silikatlar bərkidi; xaricində isə bol buzlar böyük nüvələr yaradaraq H₂ və He qazlarını tutdu.',
      ),
      bt(
        'The outer planets formed around another star and were captured later.',
        'Xarici planetlər başqa ulduzun ətrafında yaranıb sonradan tutulub.',
      ),
      bt(
        'The Sun pushed heavy iron outward and pulled light hydrogen inward.',
        'Günəş ağır dəmiri kənara itələyib yüngül hidrogeni özünə çəkib.',
      ),
      bt(
        'Inner planets lost their gas envelopes solely because of asteroid impacts.',
        'Daxili planetlər qaz örtüklərini yalnız asteroid zərbələri nəticəsində itirib.',
      ),
    ],
    correctIndex: 0,
    hint: bt(
      'Think about the temperature threshold (~2.7 AU) where water and methane could freeze in the protoplanetary disc.',
      'Protoplanetar diskdə su və metanın dona bildiyi temperatur sərhədini (~2,7 AB) düşünün.',
    ),
    note: bt(
      'Across the frost line (~2.7 AU), volatile ices (H₂O, NH₃, CH₄) froze solid, supplying far more solid mass for giant-planet cores.',
      'Donma xəttindən (~2,7 AB) kənarda su, ammonyak və metan buzları bərk hala keçərək nəhəng planet nüvələri üçün qat-qat çox material yaratdı.',
    ),
    solarPreview: { focus: 'system', layers: { orbits: true, mainBelt: true } },
  },
  {
    id: 'mcq-arch-mass',
    lessonId: 'solar-architecture',
    prompt: bt(
      'Roughly what share of the entire Solar System’s mass is contained in the Sun alone?',
      'Bütün Günəş Sisteminin ümumi kütləsinin təxminən neçə faizi təkbaşına Günəşin payına düşür?',
    ),
    choices: [
      bt('About 50%', 'Təxminən 50%'),
      bt('About 78%', 'Təxminən 78%'),
      bt('About 99.86%', 'Təxminən 99,86%'),
      bt('About 88.5%', 'Təxminən 88,5%'),
    ],
    correctIndex: 2,
    hint: bt(
      'Even Jupiter — heavier than all other planets combined — is less than 0.1% of the Sun’s mass.',
      'Hətta qalan bütün planetlərin cəmindən ağır olan Yupiter belə Günəş kütləsinin 0,1%-dən azdır.',
    ),
    note: bt(
      'The Sun holds 99.86% of the Solar System’s mass (1.9885 × 10³⁰ kg), anchoring every planetary and cometary orbit.',
      'Günəş sistemin kütləsinin 99,86%-ni (1,9885 × 10³⁰ kq) təşkil edir və bütün planet və kometlərin orbitini saxlayır.',
    ),
    solarPreview: { focus: 'sun' },
  },
  {
    id: 'mcq-arch-density',
    lessonId: 'solar-architecture',
    prompt: bt(
      'Which planet has a mean density lower than liquid water (0.687 g/cm³)?',
      'Hansı planetin orta sıxlığı maye sudan belə aşağıdır (0,687 q/sm³)?',
    ),
    choices: [
      bt('Earth', 'Yer'),
      bt('Saturn', 'Saturn'),
      bt('Mercury', 'Merkuri'),
      bt('Neptune', 'Neptun'),
    ],
    correctIndex: 1,
    hint: bt(
      'It is the famous ringed gas giant made mostly of hydrogen and helium.',
      'Əsasən hidrogen və heliumdan ibarət olan məşhur halqalı qaz nəhəngidir.',
    ),
    note: bt(
      'Saturn’s mean density is just 0.687 g/cm³ (water is 1.00 g/cm³), whereas rocky Earth averages 5.51 g/cm³.',
      'Saturnun orta sıxlığı cəmi 0,687 q/sm³-dir (su 1,00 q/sm³), qayalıq Yerin orta sıxlığı isə 5,51 q/sm³-dir.',
    ),
    solarPreview: { focus: 'saturn' },
  },
  {
    id: 'mcq-arch-icegiants',
    lessonId: 'solar-architecture',
    prompt: bt(
      'How do the ice giants (Uranus & Neptune) differ in bulk composition from the gas giants (Jupiter & Saturn)?',
      'Buz nəhəngləri (Uran və Neptun) ümumi tərkibinə görə qaz nəhənglərindən (Yupiter və Saturn) nə ilə fərqlənir?',
    ),
    choices: [
      bt(
        'Most of their mass is a dense supercritical mantle of water, ammonia, and methane “ices” rather than metallic hydrogen.',
        'Kütlələrinin böyük hissəsi metallik hidrogen deyil, sıx su, ammonyak və metan “buzları” mantiyasından ibarətdir.',
      ),
      bt(
        'They have solid granite surfaces thicker than Earth’s crust.',
        'Onların Yerin qabığından qalın bərk qranit səthləri var.',
      ),
      bt(
        'They contain no hydrogen or helium in their upper atmospheres.',
        'Onların üst atmosferlərində ümumiyyətlə hidrogen və helium yoxdur.',
      ),
      bt(
        'They orbit closer to the Sun than the Main Asteroid Belt.',
        'Onlar Əsas Asteroid Qurşağından Günəşə daha yaxın orbitdədirlər.',
      ),
    ],
    correctIndex: 0,
    hint: bt(
      'Planetary scientists call H₂O, NH₃, and CH₄ “ices” even when compressed hot and fluid deep inside Uranus and Neptune.',
      'Planetoloqlar H₂O, NH₃ və CH₄ maddələrini Uran və Neptunun dərinliklərində isti və sıx halda olsa da “buzlar” adlandırırlar.',
    ),
    note: bt(
      'Uranus and Neptune are dominated by high-pressure water-ammonia-methane mantles beneath thin H₂/He atmospheres with methane tinting them blue-cyan.',
      'Uran və Neptun yüksək təzyiqli su-ammonyak-metan mantiyasından ibarətdir; üst qatdakı metan onlara mavi-firuzəyi çalar verir.',
    ),
    solarPreview: { focus: 'neptune' },
  },
];

const CHECK_HABITABLE: McqQuestion[] = [
  {
    id: 'mcq-hz-venus',
    lessonId: 'solar-habitable-zone',
    prompt: bt(
      'Why is Venus (~464 °C) hotter than Mercury even though Venus orbits nearly twice as far from the Sun?',
      'Venera Günəşdən Merkuridən təxminən iki dəfə uzaq olsa da, niyə səthi (~464 °C) daha istidir?',
    ),
    choices: [
      bt(
        'Its crushing 92-bar CO₂ atmosphere traps infrared heat in a runaway greenhouse effect.',
        '92 barlıq sıx CO₂ atmosferi infraqırmızı istiliyi qaçılmaz istixana effektində saxlayır.',
      ),
      bt(
        'Venus spins faster than any other planet, generating friction heat.',
        'Venera bütün planetlərdən daha sürətlə fırlandığı üçün sürtünmə istiliyi yaradır.',
      ),
      bt(
        'Venus has a much stronger magnetic field than Earth.',
        'Veneranın Yerdən qat-qat güclü maqnit sahəsi var.',
      ),
      bt(
        'Venus absorbs 100% of sunlight with zero cloud reflection.',
        'Venera buludsuz olduğundan Günəş işığının 100%-ni udur.',
      ),
    ],
    correctIndex: 0,
    hint: bt(
      'Venus actually reflects ~76% of sunlight from its clouds — so the extreme heat must come from trapped thermal radiation.',
      'Veneranın buludları Günəş işığının ~76%-ni əks etdirir — buna görə həddindən artıq istilik saxlanılan istilik şüalanmasından yaranır.',
    ),
    note: bt(
      'Venus’s 96.5% CO₂ atmosphere exerts 92 bar at the surface (like 900 m underwater on Earth), creating a +500 °C greenhouse warming.',
      'Veneranın 96,5% CO₂ tərkibli 92 barlıq atmosferi (Yerdə 900 m sualtı təzyiqə bərabər) +500 °C istixana qızması yaradır.',
    ),
    solarPreview: { focus: 'venus', layers: { habitableZone: true } },
  },
  {
    id: 'mcq-hz-mars',
    lessonId: 'solar-habitable-zone',
    prompt: bt(
      'Why can liquid water no longer stay stable across most of Mars’s surface today?',
      'Niyə bu gün Marsın səthinin böyük hissəsində maye su sabit qala bilmir?',
    ),
    choices: [
      bt(
        'Mars lost its global magnetic shield and most of its atmosphere (~0.006 bar), leaving it cold and near the vacuum boiling point.',
        'Mars qlobal maqnit qalxanını və atmosferinin böyük hissəsini (~0,006 bar) itirib, soyuq və aşağı təzyiqli qalıb.',
      ),
      bt(
        'Mars is completely made of gas with no solid surface.',
        'Mars tamamilə qazdan ibarətdir və bərk səthi yoxdur.',
      ),
      bt(
        'Mars orbits outside Neptune in the Kuiper Belt.',
        'Mars Neptundan kənarda, Koyper Qurşağında dövr edir.',
      ),
      bt(
        'Mars has an atmosphere 90 times denser than Earth’s.',
        'Marsın atmosferi Yerdən 90 dəfə sıxdır.',
      ),
    ],
    correctIndex: 0,
    hint: bt(
      'Compare Mars’s small mass (0.107 M⊕), weak gravity (3.73 m/s²), and tiny surface pressure (6 mbar) to Earth.',
      'Marsın kiçik kütləsini (0,107 Yer), zəif cazibəsini (3,73 m/san²) və 6 mbar səth təzyiqini Yerlə müqayisə edin.',
    ),
    note: bt(
      'Without a global dipole magnetosphere and with low gravity, solar wind stripped Mars’s early thick atmosphere; ancient river valleys prove it once had liquid water.',
      'Qlobal maqnit sahəsi sönəndən sonra Günəş küləyi Marsın ilkin qalın atmosferini sovurdu; qədim çay dərələri vaxtilə maye suyun axdığını sübut edir.',
    ),
    solarPreview: { focus: 'mars', layers: { habitableZone: true } },
  },
  {
    id: 'mcq-hz-earth-shield',
    lessonId: 'solar-habitable-zone',
    prompt: bt(
      'Besides orbiting at 1.00 AU, what key interior feature protects Earth’s atmosphere from being stripped by the solar wind?',
      '1,00 AB məsafədən əlavə, Yerin atmosferini Günəş küləyinin sovurmasından qoruyan əsas daxili mexanizm hansıdır?',
    ),
    choices: [
      bt(
        'A convecting liquid iron-nickel outer core generating a global magnetic field (geodynamo).',
        'Qlobal maqnit sahəsi (geodinamo) yaradan konvektiv maye dəmir-nikel xarici nüvə.',
      ),
      bt(
        'A ring system like Saturn’s around the equator.',
        'Ekvator ətrafında Saturnunki kimi buz halqaları.',
      ),
      bt(
        'A 100% carbon dioxide stratosphere.',
        '100% karbon qazından ibarət stratosfer.',
      ),
      bt(
        'Zero axial tilt relative to the ecliptic.',
        'Ekliptikaya nəzərən sıfır dərəcə ox meyli.',
      ),
    ],
    correctIndex: 0,
    hint: bt(
      'Think of the magnetosphere that deflects charged solar particles and creates auroras near the poles.',
      'Yüklü günəş hissəciklərini yönləndirən və qütblərdə qütb parıltısı yaradan maqnitosferi düşünün.',
    ),
    note: bt(
      'Earth’s liquid outer core drives a strong dipolar magnetic field that deflects the solar wind, preserving our ocean water and N₂/O₂ atmosphere.',
      'Yerin maye xarici nüvəsi güclü dipol maqnit sahəsi yaradaraq Günəş küləyini dəf edir və okeanlarla atmosferimizi qoruyur.',
    ),
    solarPreview: { focus: 'earth', layers: { habitableZone: true } },
  },
  {
    id: 'mcq-hz-ocean-moons',
    lessonId: 'solar-habitable-zone',
    prompt: bt(
      'How can moons like Europa (5.2 AU) and Enceladus (9.5 AU) sustain liquid oceans far outside the classical Habitable Zone?',
      'Avropa (5,2 AB) və Enselad (9,5 AB) kimi peyklər klassik Yaşanabilən Zonadan çox kənarda maye okeanları necə saxlaya bilir?',
    ),
    choices: [
      bt(
        'Gravitational tidal flexing from their giant host planets heats their interiors beneath an insulating ice shell.',
        'Nəhəng ana planetlərin qabarma-çəkilmə qüvvələri buz qabığının altındakı daxili qatları qızdırır.',
      ),
      bt(
        'They orbit closer to the Sun than Venus during summer.',
        'Yay aylarında Veneradan da Günəşə yaxınlaşırlar.',
      ),
      bt(
        'Thick oxygen atmospheres trap sunlight down to their seabeds.',
        'Qalın oksigen atmosferi Günəş işığını dəniz dibinə qədər saxlayır.',
      ),
      bt(
        'Sunlight is stronger at Jupiter than at Earth.',
        'Günəş işığı Yupiterdə Yerdəkindən daha güclüdür.',
      ),
    ],
    correctIndex: 0,
    hint: bt(
      'Jupiter’s massive gravity slightly stretches and squeezes Europa on every eccentric orbit.',
      'Yupiterin nəhəng cazibəsi hər ekssentrik dövrədə Avropanı azca dartıb sıxır.',
    ),
    note: bt(
      'Tidal heating keeps global salty oceans liquid beneath kilometers of ice on Europa and Enceladus — prime astrobiology targets.',
      'Qabarma istiliyi Avropa və Enseladın kilometrlərlə qalın buz qabığı altında qlobal duzlu okeanları maye halda saxlayır.',
    ),
    solarPreview: { focus: 'europa' },
  },
];

const CHECK_KEPLER: McqQuestion[] = [
  {
    id: 'mcq-kep-2nd',
    lessonId: 'solar-kepler-eclipses',
    prompt: bt(
      'According to Kepler’s 2nd Law, where in its elliptical orbit does a planet move fastest?',
      'Keplerin 2-ci qanununa görə planet elliptik orbitinin hansı nöqtəsində ən sürətli hərəkət edir?',
    ),
    choices: [
      bt('At perihelion (closest to the Sun)', 'Perihelidə (Günəşə ən yaxın nöqtədə)'),
      bt('At aphelion (farthest from the Sun)', 'Afelidə (Günəşdən ən uzaq nöqtədə)'),
      bt('Its speed is strictly constant all year', 'Sürəti il boyu tam sabit qalır'),
      bt('Only when crossing the vernal equinox', 'Yalnız yaz bərabərliyi nöqtəsində'),
    ],
    correctIndex: 0,
    hint: bt(
      'A planet sweeps equal areas in equal times — when the radius vector is shorter, the arc must be longer.',
      'Planet bərabər zamanlarda bərabər sahələr cızır — radius-vektor qısa olanda qövs daha uzun olmalıdır.',
    ),
    note: bt(
      'Conservation of angular momentum speeds Mercury up to 59.0 km/s at perihelion vs 38.9 km/s at aphelion.',
      'İmpuls momentinin saxlanması Merkurini perihelidə 59,0 km/san sürətə çatdırır (afelidə 38,9 km/san).',
    ),
    solarPreview: { focus: 'mercury', layers: { orbits: true } },
  },
  {
    id: 'mcq-kep-3rd',
    lessonId: 'solar-kepler-eclipses',
    prompt: bt(
      'Kepler’s 3rd Law (T² ∝ a³) predicts that a planet 4 times farther from the Sun than Earth (a = 4 AU) takes how long per orbit?',
      'Keplerin 3-cü qanununa (T² ∝ a³) görə Günəşdən Yerdən 4 dəfə uzaq olan planetin (a = 4 AB) bir dövrü nə qədər çəkər?',
    ),
    choices: [
      bt('4 Earth years', '4 Yer ili'),
      bt('8 Earth years (√4³ = 8)', '8 Yer ili (√4³ = 8)'),
      bt('16 Earth years', '16 Yer ili'),
      bt('2 Earth years', '2 Yer ili'),
    ],
    correctIndex: 1,
    hint: bt(
      'Compute a³ = 4 × 4 × 4 = 64, then take the square root to get T.',
      'a³ = 4 × 4 × 4 = 64 hesablayın, sonra T-ni tapmaq üçün kvadrat kök alın.',
    ),
    note: bt(
      'Because T = a^(3/2), a = 4 AU gives T = √64 = 8 years. Outer planets both travel a longer path and move slower!',
      'T = a^(3/2) olduğundan a = 4 AB üçün T = √64 = 8 il alınır. Xarici planetlər həm daha uzun yol qət edir, həm də daha yavaş hərəkət edir!',
    ),
    solarPreview: { focus: 'system-inner', layers: { orbits: true } },
  },
  {
    id: 'mcq-kep-seasons',
    lessonId: 'solar-kepler-eclipses',
    prompt: bt(
      'What causes Earth’s seasons (summer vs winter)?',
      'Yerdə fəsillərin (yay və qışın) dəyişməsinin əsas səbəbi nədir?',
    ),
    choices: [
      bt(
        'Earth’s 23.44° axial tilt changes the Sun’s elevation angle and daylight duration in each hemisphere.',
        'Yerin 23,44° ox əyriliyi hər yarımkürədə Günəş şüalarının düşmə bucağını və gündüzün uzunluğunu dəyişir.',
      ),
      bt(
        'Earth gets much closer to the Sun in July than in January.',
        'Yer iyul ayında yanvara nisbətən Günəşə çox yaxınlaşır.',
      ),
      bt(
        'The Moon blocks part of the Sun during winter months.',
        'Qış aylarında Ay Günəşin bir hissəsini örtür.',
      ),
      bt(
        'The Sun’s temperature drops by half every six months.',
        'Günəşin temperaturu hər altı aydan bir yarıya düşür.',
      ),
    ],
    correctIndex: 0,
    hint: bt(
      'Earth actually reaches perihelion (closest to the Sun) in early January — winter in the Northern Hemisphere!',
      'Yer əslində Günəşə ən yaxın nöqtədən (perihelidən) yanvarın əvvəlində — Şimal yarımkürəsinin qışında keçir!',
    ),
    note: bt(
      'Axial obliquity (23.44°) tilts the Northern Hemisphere toward the Sun in June and away in December; Uranus’s extreme 97.8° tilt creates 42-year polar seasons.',
      '23,44° ox meyli iyunda Şimal yarımkürəsini Günəşə doğru, dekabrda isə əks tərəfə çevirir; Uranın 97,8° meyli isə 42 illik qütb fəsilləri yaradır.',
    ),
    solarPreview: { focus: 'earth', layers: { orbits: true } },
  },
  {
    id: 'mcq-kep-eclipses',
    lessonId: 'solar-kepler-eclipses',
    prompt: bt(
      'Why do solar and lunar eclipses NOT occur at every New Moon and Full Moon?',
      'Niyə hər Yeni Ay və Bədirlənmiş Ay fazasında Günəş və Ay tutulması baş vermir?',
    ),
    choices: [
      bt(
        'The Moon’s orbit is tilted ~5.14° to Earth’s orbital plane (the ecliptic), so shadows usually pass above or below.',
        'Ayın orbiti Yerin orbit müstəvisinə (ekliptikaya) ~5,14° meyillidir, buna görə kölgələr adətən yuxarıdan və ya aşağıdan keçir.',
      ),
      bt(
        'The Moon stops orbiting Earth during equinoxes.',
        'Gecə-gündüz bərabərliyində Ay Yerin ətrafında fırlanmağı dayandırır.',
      ),
      bt(
        'Earth’s shadow is too small to ever reach the Moon.',
        'Yerin kölgəsi Aya çatmaq üçün həddən artıq kiçikdir.',
      ),
      bt(
        'The Sun moves behind Jupiter once a month.',
        'Günəş ayda bir dəfə Yupiterin arxasına keçir.',
      ),
    ],
    correctIndex: 0,
    hint: bt(
      'Eclipses require the Sun, Earth, and Moon to align near the two orbital crossing points called nodes.',
      'Tutulmalar yalnız Günəş, Yer və Ayın orbitlərin kəsişmə nöqtələri (düyünlər) yaxınlığında düzülməsi ilə baş verir.',
    ),
    note: bt(
      'Because of the Moon’s 5.14° orbital inclination, eclipses happen only during two eclipse seasons per year when syzygy aligns near a lunar node.',
      'Ay orbitinin 5,14° meylinə görə tutulmalar ildə yalnız iki tutulma mövsümündə — Ay orbit düyünlərinə yaxın olduqda baş verir.',
    ),
    solarPreview: { focus: 'moon', layers: { orbits: true } },
  },
];

const CHECK_BELTS_VOYAGERS: McqQuestion[] = [
  {
    id: 'mcq-bv-mainbelt',
    lessonId: 'solar-belts-voyagers',
    prompt: bt(
      'Why did the Main Asteroid Belt (2.1–3.3 AU) never coalesce into a single planet?',
      'Niyə Əsas Asteroid Qurşağı (2,1–3,3 AB) birləşib tək bir planetə çevrilmədi?',
    ),
    choices: [
      bt(
        'Jupiter’s strong gravitational perturbations stirred asteroid orbits, causing destructive collisions and carving Kirkwood gaps.',
        'Yupiterin güclü qravitasiya təsiri asteroid orbitlərini pozaraq toqquşmalara və Kirkvud boşluqlarına səbəb oldu.',
      ),
      bt(
        'The asteroids are too hot to touch each other.',
        'Asteroidlər bir-birinə toxunmaq üçün həddindən artıq istidir.',
      ),
      bt(
        'The Main Belt lies outside Neptune where gravity is zero.',
        'Əsas Qurşaq Neptundan kənarda, qravitasiyanın sıfır olduğu yerdə yerləşir.',
      ),
      bt(
        'Earth’s Moon cleared out all material in the belt.',
        'Yerin Ayı qurşaqdakı bütün maddəni təmizləyib.',
      ),
    ],
    correctIndex: 0,
    hint: bt(
      'Look at the giant planet orbiting immediately outside the Main Belt at 5.2 AU.',
      'Əsas Qurşağın dərhal xaricində (5,2 AB) dövr edən nəhəng planeti düşünün.',
    ),
    note: bt(
      'Jupiter’s orbital resonances ejected most primordial mass and boosted impact speeds; today the entire Main Belt weighs only ~3% of our Moon.',
      'Yupiterin orbital rezonansları ilkin kütlənin böyük hissəsini səpələdi; bu gün bütün Əsas Qurşağın kütləsi Ayın cəmi ~3%-i qədərdir.',
    ),
    solarPreview: { focus: 'ceres', layers: { mainBelt: true, orbits: true } },
  },
  {
    id: 'mcq-bv-comet-tail',
    lessonId: 'solar-belts-voyagers',
    prompt: bt(
      'Which direction does a comet’s glowing blue ion tail always point?',
      'Kometin parlayan mavi ion quyruğu həmişə hansı istiqamətə yönəlir?',
    ),
    choices: [
      bt('Directly away from the Sun, pushed by the solar wind', 'Günəş küləyinin təsiri ilə həmişə Günəşdən əks istiqamətə'),
      bt('Always straight behind the comet’s direction of travel', 'Həmişə kometin hərəkət istiqamətinin tam arxasına'),
      bt('Directly toward the Sun due to gravity', 'Qravitasiyaya görə birbaşa Günəşə doğru'),
      bt('Toward the nearest gas giant planet', 'Ən yaxın qaz nəhəngi planetə doğru'),
    ],
    correctIndex: 0,
    hint: bt(
      'When a comet moves away from the Sun after perihelion, its tail actually leads out in front of it!',
      'Komet perihelidən sonra Günəşdən uzaqlaşarkən quyruğu əslində ondan irəlidə gedir!',
    ),
    note: bt(
      'Magnetized solar wind sweeps ionized gas straight anti-solar (cyan ion tail), while sunlight radiation pressure curves heavier dust along the orbit.',
      'Maqnitləşmiş Günəş küləyi ionlaşmış qazı düz Günəşdən əksə itələyir (mavi ion quyruğu), işıq təzyiqi isə ağır toz hissəciklərini orbit boyunca əyir.',
    ),
    solarPreview: { focus: 'comet-1p', layers: { comets: true, orbits: true } },
  },
  {
    id: 'mcq-bv-voyager-assist',
    lessonId: 'solar-belts-voyagers',
    prompt: bt(
      'What spacecraft navigation technique allowed Voyager 2 to visit Jupiter, Saturn, Uranus, and Neptune in one mission?',
      'Voyager 2-yə bir missiyada Yupiter, Saturn, Uran və Neptunu ziyarət etməyə hansı naviqasiya üsulu imkan verdi?',
    ),
    choices: [
      bt(
        'Gravity assists (planetary slingshots) exploiting a rare 176-year outer-planet alignment.',
        '176 ildən bir baş verən nadir planet düzülüşündən istifadə edən qravitasiya manevrləri (slinqşot).',
      ),
      bt(
        'Refueling at stations orbiting Saturn’s rings.',
        'Saturn halqalarındakı stansiyalarda yanacaq doldurmaq.',
      ),
      bt(
        'Solar sails powered by ultraviolet light beyond Neptune.',
        'Neptundan kənarda ultrabənövşəyi işıqla işləyən günəş yelkənləri.',
      ),
      bt(
        'Traveling in a straight line without using orbital mechanics.',
        'Orbital mexanikadan istifadə etmədən düz xətt üzrə uçmaq.',
      ),
    ],
    correctIndex: 0,
    hint: bt(
      'Each giant planet’s moving gravity well deflected Voyager 2 and boosted its heliocentric speed for free.',
      'Hər nəhəng planetin hərəkətli qravitasiya sahəsi Voyager 2-ni əlavə yanacaqsız sürətləndirib növbəti hədəfə yönəltdi.',
    ),
    note: bt(
      'Voyager 2 remains the only spacecraft to have visited all four giant planets, cutting its trip to Neptune from ~30 years to 12 years.',
      'Voyager 2 dörd nəhəng planetin hamısını ziyarət edən yeganə aparatdır; qravitasiya manevrləri Neptuna uçuşu ~30 ildən 12 ilə endirdi.',
    ),
    solarPreview: { focus: 'voyager2', layers: { probes: true, heliosphere: true, orbits: true } },
  },
  {
    id: 'mcq-bv-heliopause',
    lessonId: 'solar-belts-voyagers',
    prompt: bt(
      'What physical boundary (~121 AU) did Voyager 1 cross in 2012 to enter interstellar space?',
      'Voyager 1 2012-ci ildə ulduzlararası fəzaya çıxmaq üçün hansı fiziki sərhədi (~121 AB) keçdi?',
    ),
    choices: [
      bt(
        'The Heliopause — where the Sun’s solar wind pressure balances the interstellar medium.',
        'Heliopauza — Günəş küləyinin təzyiqinin ulduzlararası mühitlə tarazlaşdığı sərhəd.',
      ),
      bt(
        'The Kármán line at 100 km altitude.',
        '100 km hündürlükdəki Karman xətti.',
      ),
      bt(
        'The Frost Line between Mars and Jupiter.',
        'Marsla Yupiter arasındakı Donma xətti.',
      ),
      bt(
        'The Roche limit of Saturn’s rings.',
        'Saturn halqalarının Roş sərhədi.',
      ),
    ],
    correctIndex: 0,
    hint: bt(
      'Think of the outer edge of the Sun’s protective magnetic bubble (the heliosphere).',
      'Günəşin qoruyucu maqnit qabarcığının (heliosferin) xarici sərhədini düşünün.',
    ),
    note: bt(
      'Voyager 1 crossed the Heliopause at 121.6 AU in August 2012 and Voyager 2 at 119 AU in November 2018; both still transmit back across >20 light-hours!',
      'Voyager 1 2012-ci ilin avqustunda 121,6 AB-də, Voyager 2 isə 2018-ci ilin noyabrında 119 AB-də Heliopauzanı keçdi; hər ikisi hələ də >20 işıq saatından siqnal göndərir!',
    ),
    solarPreview: { focus: 'heliosphere-view', layers: { probes: true, heliosphere: true, kuiper: true } },
  },
];

// ============================================================================
// 4 Interactive 3D Solar System Curriculum Lessons
// ============================================================================

export const SOLAR_LESSONS: LessonPack[] = [
  // 1. Structure of the Solar System: Inner Rocky vs Outer Gas/Ice Giants
  {
    id: 'solar-architecture',
    domain: 'solar',
    accent: '#e0a64b',
    featured: true,
    minutes: 6,
    grade: bt('Grades 5–7', '5–7-ci sinif'),
    curriculum: bt('Astronomy & Earth Science', 'Təbiət / Coğrafiya'),
    quizCategory: 'solar-planets',
    title: bt(
      'Solar System Architecture: Inner Rocky Worlds & Outer Giants',
      'Günəş Sisteminin Quruluşu: Daxili Qayalıq Planetlər və Xarici Qaz/Buz Nəhəngləri',
    ),
    subtitle: bt('Frost line · 8 planets · interior scale', 'Donma xətti · 8 planet · daxili quruluş'),
    summary: bt(
      'Fly from the Sun across the frost line to compare dense rocky planets, massive hydrogen-helium gas giants, methane-tinted ice giants, and true 1:1 cosmic scale.',
      'Günəşdən başlayıb donma xəttini keçərək sıx qayalıq planetləri, nəhəng qaz və buz planetlərini, daxili kəsikləri və 1:1 real kosmik miqyası kəşf edin.',
    ),
    tags: [
      bt('Rocky planets', 'Qayalıq planetlər'),
      bt('Gas & ice giants', 'Qaz və buz nəhəngləri'),
      bt('True scale', 'Real miqyas'),
    ],
    checkQuestions: CHECK_ARCHITECTURE,
    stops: [
      {
        id: 'arch-overview',
        title: bt('Two Planetary Families Divided by the Frost Line', 'Donma Xəttinin Ayırdığı İki Planet Ailəsi'),
        body: bt(
          '4.6 billion years ago, our Solar System condensed from a spinning disc of gas and dust. Inside ~2.7 AU — the frost line — sunlight kept water vapor from freezing, leaving only metals and silicate rock to build four compact terrestrial worlds. Beyond it, abundant water, ammonia, and methane ices built massive cores that swept up vast envelopes of gas.',
          '4,6 milyard il əvvəl Günəş Sistemi fırlanan qaz və toz diskindən yarandı. ~2,7 AB-dən daxildə — donma xəttinin içində — istilik suyun donmasına imkan vermədiyi üçün yalnız metal və silikat qayalardan dörd yığcam qayalıq planet formalaşdı. Xaricdə isə bol buz kütləsi nəhəng nüvələr yaradaraq qalın qaz örtükləri topladı.',
        ),
        takeaway: bt(
          'Temperature gradients in the early solar nebula naturally sorted the Solar System into inner rocky planets and outer giants.',
          'İlkin günəş dumanlığındakı temperatur fərqi Günəş Sistemini təbii şəkildə daxili qayalıq və xarici nəhəng planetlərə böldü.',
        ),
        facts: [
          { label: bt('Inner rocky', 'Daxili qayalıq'), value: bt('0.39 – 1.52 AU (4)', '0,39 – 1,52 AB (4)') },
          { label: bt('Outer giants', 'Xarici nəhəng'), value: bt('5.20 – 30.1 AU (4)', '5,20 – 30,1 AB (4)') },
          { label: bt('Frost line', 'Donma xətti'), value: bt('≈ 2.7 AU', '≈ 2,7 AB') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'system',
          scale: 0,
          rate: 86400 * 30,
          layers: { orbits: true, mainBelt: true, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
          showTimeMachine: false,
        },
      },
      {
        id: 'arch-sun',
        title: bt('The Sun: 99.86% of All Mass', 'Günəş: Ümumi Kütlənin 99,86%-i'),
        body: bt(
          'At the center sits a G2V main-sequence star holding 99.86% of the system’s total mass. Inside its 15-million-kelvin core, hydrogen fuses into helium, radiating the energy that drives planetary climates, ocean circulation, and space weather across tens of astronomical units.',
          'Mərkəzdə sistemin bütün kütləsinin 99,86%-ni saxlayan G2V sinifli ulduz dayanır. 15 milyon kelvinlik nüvəsində hidrogen heliuma çevrilərək onlarla astronomik vahid boyunca planet iqlimlərini və kosmik havanı idarə edən enerji şüalandırır.',
        ),
        takeaway: bt(
          'Gravity from the Sun’s overwhelming mass anchors every planet, dwarf planet, asteroid, and comet in the Solar System.',
          'Günəşin nəhəng kütləsinin qravitasiyası bütün planetləri, cırtdan planetləri, asteroidləri və kometləri orbitdə saxlayır.',
        ),
        facts: [
          { label: bt('Mass share', 'Kütlə payı'), value: bt('99.86% of system', 'Sistemin 99,86%-i') },
          { label: bt('Diameter', 'Diametr'), value: bt('1,392,684 km (109 × Earth)', '1 392 684 km (109 × Yer)') },
          { label: bt('Core temp.', 'Nüvə temp.'), value: bt('~15,000,000 °C', '~15 000 000 °C') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'sun',
          scale: 0,
          rate: 1,
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: 'sun',
          compare: null,
          axialAxis: null,
          sdo: 'photo',
        },
      },
      {
        id: 'arch-inner',
        title: bt('Inner Rocky Planets: Dense Metallic Cores', 'Daxili Qayalıq Planetlər: Sıx Metal Nüvələr'),
        body: bt(
          'Mercury, Venus, Earth, and Mars are compact silicate worlds with differentiated iron-nickel cores, high mean densities (3.9–5.5 g/cm³), solid crusts, and few or no moons. Earth’s cutaway reveals a solid inner core, convecting liquid outer core, silicate mantle, and thin rocky crust.',
          'Merkuri, Venera, Yer və Mars dəmir-nikel nüvəyə, yüksək orta sıxlığa (3,9–5,5 q/sm³), bərk qabığa və az sayda peykə malik yığcam qayalıq dünyalardır. Yerin daxili kəsiyi bərk daxili nüvəni, maye xarici nüvəni, silikat mantiyanı və nazik qabığı göstərir.',
        ),
        takeaway: bt(
          'All four terrestrial planets share solid surfaces and high densities, yet diverge wildly in atmosphere and climate.',
          'Dörd qayalıq planetin hamısı bərk səthə və yüksək sıxlığa malikdir, lakin atmosfer və iqlim baxımından kəskin fərqlənir.',
        ),
        facts: [
          { label: bt('Mean density', 'Orta sıxlıq'), value: bt('3.93 – 5.51 g/cm³', '3,93 – 5,51 q/sm³') },
          { label: bt('Earth radius', 'Yer radiusu'), value: bt('6,371 km', '6 371 km') },
          { label: bt('Rings / moons', 'Halqa / peyk'), value: bt('0 rings · 3 moons total', '0 halqa · cəmi 3 peyk') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'earth',
          scale: 0,
          rate: 3600,
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: 'earth',
          compare: null,
          axialAxis: null,
        },
      },
      {
        id: 'arch-gas-giants',
        title: bt('Gas Giants: Jupiter & Saturn’s Metallic Hydrogen', 'Qaz Nəhəngləri: Yupiter və Saturnun Metallik Hidrogeni'),
        body: bt(
          'Beyond the Main Asteroid Belt orbit Jupiter (5.2 AU) and Saturn (9.5 AU). Neither has a solid surface: deep beneath banded ammonia clouds, extreme pressure squeezes hydrogen into an electrically conducting liquid metal that generates immense magnetic fields. Saturn’s bulk density (0.687 g/cm³) is even lower than water!',
          'Əsas Asteroid Qurşağından kənarda Yupiter (5,2 AB) və Saturn (9,5 AB) dövr edir. Heç birinin bərk səthi yoxdur: ammonyak buludlarının dərinliyində nəhəng təzyiq hidrogeni elektrik keçirən maye metala sıxır və güclü maqnit sahələri yaradır. Saturnun orta sıxlığı (0,687 q/sm³) sudan belə aşağıdır!',
        ),
        takeaway: bt(
          'Jupiter alone contains more than twice the mass of all other planets combined, sculpting the entire outer Solar System.',
          'Təkbaşına Yupiter qalan bütün planetlərin cəmindən iki dəfədən çox kütləyə malikdir və xarici sistemin memarıdır.',
        ),
        facts: [
          { label: bt('Jupiter mass', 'Yupiter kütləsi'), value: bt('317.8 × Earth', '317,8 × Yer') },
          { label: bt('Saturn density', 'Saturn sıxlığı'), value: bt('0.687 g/cm³', '0,687 q/sm³') },
          { label: bt('Main gases', 'Əsas qazlar'), value: bt('H₂ (~90%) & He (~10%)', 'H₂ (~90%) və He (~10%)') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'jupiter',
          scale: 0,
          rate: 3600,
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: 'jupiter',
          compare: null,
          axialAxis: null,
        },
      },
      {
        id: 'arch-compare',
        title: bt('Side-by-Side Scale & the Outer Ice Giants', 'Yan-Yana Real Ölçü və Xarici Buz Nəhəngləri'),
        body: bt(
          'Comparing Earth and Jupiter at true relative size reveals the staggering scale leap across the frost line: Jupiter’s diameter is 10.97× Earth’s, big enough to hold 1,321 Earths by volume. Even farther out, Uranus (19.2 AU) and Neptune (30.1 AU) are ice giants whose interiors are dominated by hot, pressurized water, ammonia, and methane mantles.',
          'Yerlə Yupiteri real nisbətdə yan-yana qoyduqda donma xəttindən sonrakı miqyas sıçrayışı aydın görünür: Yupiterin diametri Yerdən 10,97 dəfə böyükdür (həcmcə 1 321 Yer). Daha uzaqda yerləşən Uran (19,2 AB) və Neptun (30,1 AB) isə əsasən yüksək təzyiqli su, ammonyak və metan mantiyasından ibarət buz nəhəngləridir.',
        ),
        takeaway: bt(
          'Ice giants differ fundamentally from gas giants: most of their mass is supercritical water–ammonia–methane rather than hydrogen.',
          'Buz nəhəngləri qaz nəhənglərindən kəskin fərqlənir: kütlələrinin əsas hissəsi hidrogen deyil, sıx su–ammonyak–metan mantiyasıdır.',
        ),
        facts: [
          { label: bt('Jupiter / Earth', 'Yupiter / Yer'), value: bt('10.97× diameter', '10,97× diametr') },
          { label: bt('Ice giants', 'Buz nəhəngləri'), value: bt('Uranus & Neptune', 'Uran və Neptun') },
          { label: bt('Blue tint', 'Mavi çalar'), value: bt('CH₄ red-light absorption', 'CH₄ qırmızı işığı udur') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'jupiter',
          scale: 0,
          rate: 1,
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: { a: 'earth', b: 'jupiter', cut: true },
          axialAxis: null,
        },
      },
      {
        id: 'arch-true-scale',
        title: bt('True 1:1 Scale: How Empty Is Interplanetary Space?', '1:1 Real Miqyas: Planetlərarası Fəza Nə Qədər Boşdur?'),
        body: bt(
          'Classroom posters exaggerate planet sizes by thousands of times so they stay visible. Switching to true 1:1 scale shrinks every planet to a tiny pinpoint separated by vast voids — light itself takes 8.3 minutes from the Sun to Earth and over 4 hours to reach Neptune at 30.1 AU.',
          'Dərslik afişaları planetləri görünən etmək üçün minlərlə dəfə böyüdür. 1:1 real miqyasa keçdikdə hər planet nəhəng boşluqlarla ayrılmış nöqtəyə çevrilir — işıq belə Günəşdən Yerə 8,3 dəqiqəyə, 30,1 AB-dəki Neptuna isə 4 saatdan çox müddətə çatır.',
        ),
        takeaway: bt(
          'The Solar System is overwhelmingly empty space governed by long-range gravity and light-hour distances.',
          'Günəş Sistemi böyük əksəriyyəti boşluq olan, uzaq qravitasiya və işıq saatları ilə ölçülən bir sistemdir.',
        ),
        facts: [
          { label: bt('Sun → Earth', 'Günəş → Yer'), value: bt('8.3 light-minutes', '8,3 işıq dəqiqəsi') },
          { label: bt('Sun → Neptune', 'Günəş → Neptun'), value: bt('4.17 light-hours', '4,17 işıq saatı') },
          { label: bt('Scale mode', 'Miqyas rejimi'), value: bt('True 1:1 ratio', '1:1 real nisbət') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'system',
          scale: 1,
          rate: 86400 * 30,
          layers: { orbits: true, mainBelt: true, trojans: false, kuiper: true, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
        },
      },
    ],
  },

  // 2. Why Is Earth Habitable? (Habitable Zone — Venus, Earth, Mars Compared)
  {
    id: 'solar-habitable-zone',
    domain: 'solar',
    accent: '#4ad69d',
    minutes: 6,
    grade: bt('Grades 7–9', '7–9-cu sinif'),
    curriculum: bt('Geography & Planetary Science', 'Coğrafiya və Fizika'),
    quizCategory: 'solar-concepts',
    title: bt(
      'Why Is Earth Habitable? Venus, Earth & Mars in the Habitable Zone',
      'Yer Niyə Yaşanabiləndir? (Yaşanabilən Zona — Venera, Yer, Mars müqayisəsi)',
    ),
    subtitle: bt('0.95–1.67 AU · greenhouse · magnetosphere', '0,95–1,67 AB · istixana · maqnitosfer'),
    summary: bt(
      'Explore the conservative Habitable Zone in 3D and compare three sibling rocky worlds: runaway-greenhouse Venus, ocean-bearing Earth, arid Mars, and icy ocean moon Europa.',
      '3D Yaşanabilən Zonanı araşdırın və üç qardaş qayalıq dünyanı müqayisə edin: qızmar Venera, okeanlı Yer, soyuq Mars və buzaltı okeanlı Avropa peyki.',
    ),
    tags: [
      bt('Habitable zone', 'Yaşanabilən zona'),
      bt('Venus · Earth · Mars', 'Venera · Yer · Mars'),
      bt('Astrobiology', 'Astrobiologiya'),
    ],
    checkQuestions: CHECK_HABITABLE,
    stops: [
      {
        id: 'hz-band',
        title: bt('The Goldilocks Zone: Where Surface Water Can Stay Liquid', 'Yaşanabilən Zona: Suyun Maye Qala Bildiyi Qurşaq'),
        body: bt(
          'The emerald band marks the conservative Habitable Zone around the Sun (0.95–1.67 AU, Kopparapu et al. 2013): closer than ~0.95 AU, solar radiation triggers runaway water loss; beyond ~1.67 AU, even a thick CO₂ blanket freezes out. Venus orbits just inside at 0.72 AU, Earth sits squarely inside at 1.00 AU, and Mars skims the cold outer edge at 1.52 AU.',
          'Zümrüd rəngli halqa Günəş ətrafındakı konservativ Yaşanabilən Zonanı (0,95–1,67 AB, Kopparapu və b. 2013) göstərir: ~0,95 AB-dən daxildə güclü şüalanma suyu buxarlandırır, ~1,67 AB-dən kənarda isə qalın CO₂ örtüyü belə donur. Venera daxili kənarda (0,72 AB), Yer tam mərkəzdə (1,00 AB), Mars isə soyuq xarici kənardadır (1,52 AB).',
        ),
        takeaway: bt(
          'Distance from the Sun sets the baseline energy budget, but atmosphere, mass, and magnetism decide a world’s actual fate.',
          'Günəşdən məsafə ilkin enerji büdcəsini müəyyən edir, lakin planetin taleyini atmosferi, kütləsi və maqnit sahəsi həll edir.',
        ),
        facts: [
          { label: bt('Conservative HZ', 'Konservativ zona'), value: bt('0.95 – 1.67 AU', '0,95 – 1,67 AB') },
          { label: bt('Venus / Earth / Mars', 'Venera / Yer / Mars'), value: bt('0.72 / 1.00 / 1.52 AU', '0,72 / 1,00 / 1,52 AB') },
          { label: bt('Key solvent', 'Əsas həlledici'), value: bt('Liquid H₂O', 'Maye H₂O') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'system-hz',
          scale: 0,
          rate: 86400 * 14,
          layers: { orbits: true, habitableZone: true, mainBelt: true, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
        },
      },
      {
        id: 'hz-venus',
        title: bt('Venus: Runaway Greenhouse Warning (464 °C)', 'Venera: Qaçılmaz İstixana Xəbərdarlığı (464 °C)'),
        body: bt(
          'Venus is almost Earth’s twin in size (95% radius) and mass (81.5%), yet its surface is a 464 °C furnace — hot enough to melt lead! Orbiting at 0.72 AU inside the inner HZ edge, early oceans boiled into steam; solar UV split the water, hydrogen escaped, and 92 bars of volcanic CO₂ locked in an unstoppable greenhouse trap.',
          'Venera ölçüsünə (95% radius) və kütləsinə (81,5%) görə Yerin əkizi kimidir, lakin səthi qurğuşunu əridəcək qədər isti — 464 °C-dir! 0,72 AB-də ilkin okeanlar buxarlandı, ultrabənövşəyi şüalar suyu parçaladı, hidrogen kosmosa qaçdı və 92 barlıq vulkanik CO₂ qaçılmaz istixana tələsi qurdu.',
        ),
        takeaway: bt(
          'Greenhouse gases matter enormously: despite reflecting 76% of sunlight, Venus’s 92-bar CO₂ blanket makes it hotter than Mercury.',
          'İstixana qazları həlledicidir: Günəş işığının 76%-ni əks etdirsə də, 92 barlıq CO₂ təbəqəsi Veneranı Merkuridən isti edir.',
        ),
        facts: [
          { label: bt('Mean surface temp.', 'Orta səth temp.'), value: bt('464 °C (lead melts at 327 °C)', '464 °C (qurğuşun 327 °C-də əriyir)') },
          { label: bt('Surface pressure', 'Səth təzyiqi'), value: bt('92 bar (96.5% CO₂)', '92 bar (96,5% CO₂)') },
          { label: bt('Orbit distance', 'Orbit məsafəsi'), value: bt('0.723 AU', '0,723 AB') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'venus',
          scale: 0,
          rate: 86400,
          layers: { orbits: true, habitableZone: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
        },
      },
      {
        id: 'hz-earth',
        title: bt('Earth: Liquid Oceans, Carbon Thermostat & Magnetic Shield', 'Yer: Maye Okeanlar, Karbon Termostatı və Maqnit Qalxanı'),
        body: bt(
          'At 1.00 AU, Earth enjoys a +33 °C natural greenhouse effect that lifts its mean temperature from −18 °C to a life-friendly +15 °C. Equally vital are plate tectonics (recycling carbon like a thermostat), a nitrogen-oxygen 1-bar atmosphere, and a liquid iron outer core whose magnetic field deflects the eroding solar wind.',
          '1,00 AB məsafədə Yerin təbii +33 °C istixana effekti orta temperaturu −18 °C-dən həyat üçün əlverişli +15 °C-yə qaldırır. Eyni dərəcədə vacib olanlar: karbonu termostat kimi tənzimləyən plitə tektonikası, 1 barlıq azot-oksigen atmosferi və Günəş küləyini dəf edən maye dəmir nüvənin maqnit qalxanıdır.',
        ),
        takeaway: bt(
          'Earth’s habitability is an active system — orbital distance, gentle greenhouse warming, plate tectonics, and a protective magnetosphere working together.',
          'Yerin yaşana bilənliyi təkcə məsafə deyil: orbit, mülayim istixana effekti, tektonika və qoruyucu maqnitosferin birgə işidir.',
        ),
        facts: [
          { label: bt('Mean surface temp.', 'Orta səth temp.'), value: bt('+15 °C (1.01 bar)', '+15 °C (1,01 bar)') },
          { label: bt('Atmosphere', 'Atmosfer'), value: bt('78% N₂ · 21% O₂', '78% N₂ · 21% O₂') },
          { label: bt('Shield', 'Qalxan'), value: bt('Active geodynamo', 'Aktiv geodinamo') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'earth',
          scale: 0,
          rate: 3600,
          layers: { orbits: true, habitableZone: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false },
          cutaway: null,
          compare: null,
          axialAxis: 'earth',
        },
      },
      {
        id: 'hz-mars',
        title: bt('Mars: A Frozen Desert That Once Had Rivers', 'Mars: Bir Vaxtlar Çayları Axan Donmuş Səhra'),
        body: bt(
          'Mars sits near the outer edge of the Habitable Zone at 1.52 AU, receiving only 43% of Earth’s sunlight. Because Mars has just 11% of Earth’s mass, its core cooled early, shutting down its global magnetic field ~4 billion years ago. Solar wind stripped its air down to a thin 6-millibar CO₂ veil, freezing its ancient rivers into polar ice and permafrost.',
          'Mars 1,52 AB-də, Yaşanabilən Zonanın xarici kənarında yerləşir və Yerə düşən Günəş işığının cəmi 43%-ni alır. Kütləsi Yerin cəmi 11%-i olduğundan nüvəsi tez soyudu və ~4 milyard il əvvəl qlobal maqnit sahəsi söndü. Günəş küləyi atmosferi 6 millibarlıq nazik CO₂ qatına endirdi, qədim çaylar isə qütb buzlarına çevrildi.',
        ),
        takeaway: bt(
          'Planetary mass matters: Mars was too small to keep its core dynamo and thick atmosphere over billions of years.',
          'Planet kütləsi həlledicidir: Mars milyardlarla il boyunca nüvə dinamosunu və qalın atmosferini qorumaq üçün çox kiçik idi.',
        ),
        facts: [
          { label: bt('Mean surface temp.', 'Orta səth temp.'), value: bt('−63 °C (−143 … +35 °C)', '−63 °C (−143 … +35 °C)') },
          { label: bt('Surface pressure', 'Səth təzyiqi'), value: bt('0.006 bar (95% CO₂)', '0,006 bar (95% CO₂)') },
          { label: bt('Surface gravity', 'Səth cazibəsi'), value: bt('3.73 m/s² (0.38 g)', '3,73 m/san² (0,38 g)') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'mars',
          scale: 0,
          rate: 3600,
          layers: { orbits: true, habitableZone: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
        },
      },
      {
        id: 'hz-compare',
        title: bt('Earth vs Mars: Why Size Controls Atmospheric Escape', 'Yer və Mars: Ölçü Atmosferin Saxlanmasını Necə İdarə Edir?'),
        body: bt(
          'Placing Earth and Mars side by side at true relative size makes the contrast stark: Mars’s diameter is barely half of Earth’s (53%) and its escape velocity is only 5.03 km/s vs Earth’s 11.19 km/s. With less internal heat and weaker gravity, light atmospheric molecules escape to space far more easily.',
          'Yerlə Marsı real nisbətdə yan-yana gördükdə fərq dərhal sezilir: Marsın diametri Yerin cəmi yarısı qədərdir (53%), qaçış sürəti isə 11,19 km/san-ə qarşı cəmi 5,03 km/san-dir. Daha az daxili istilik və zəif cazibə qaz molekullarının kosmosa qaçmasını asanlaşdırır.',
        ),
        takeaway: bt(
          'Higher mass gives a planet stronger gravity to hold air AND longer-lived internal heat to power a magnetic shield.',
          'Daha böyük kütlə planetə həm atmosferi saxlamaq üçün güclü cazibə, həm də maqnit qalxanı üçün uzunömürlü daxili istilik verir.',
        ),
        facts: [
          { label: bt('Diameter ratio', 'Diametr nisbəti'), value: bt('Earth 1.88 × Mars', 'Yer 1,88 × Mars') },
          { label: bt('Escape velocity', 'Qaçış sürəti'), value: bt('11.19 vs 5.03 km/s', '11,19 / 5,03 km/san') },
          { label: bt('80 kg on Mars', 'Marsda 80 kq'), value: bt('30.4 kg', '30,4 kq') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'earth',
          scale: 0,
          rate: 1,
          layers: { orbits: true, habitableZone: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false },
          cutaway: null,
          compare: { a: 'earth', b: 'mars', cut: true },
          axialAxis: null,
        },
      },
      {
        id: 'hz-europa',
        title: bt('Beyond the Zone: Subsurface Ocean Worlds Like Europa', 'Zonadan Kənarda: Avropa Kimi Buzaltı Okean Dünyaları'),
        body: bt(
          'Sunlight is not the only heat source in the universe. Five times farther from the Sun than Earth, Jupiter’s moon Europa hides a global salty ocean — holding roughly twice the volume of all Earth’s oceans — kept liquid by tidal flexing from Jupiter’s immense gravity beneath a ~20 km ice shell.',
          'Kainatda yeganə istilik mənbəyi Günəş işığı deyil. Günəşdən Yerdən beş dəfə uzaqda olan Yupiterin Avropa peyki ~20 km qalınlığında buz qabığı altında Yerin bütün okeanlarının iki qatı qədər duzlu okean gizlədir; onu Yupiterin qabarma qüvvələri maye halda saxlayır.',
        ),
        takeaway: bt(
          'Tidal heating extends astrobiology far beyond the classical Habitable Zone to icy ocean moons like Europa and Enceladus.',
          'Qabarma istiliyi astrobiologiyanı klassik Yaşanabilən Zonadan çox kənara — Avropa və Enselad kimi buzaltı okean peyklərinə daşıyır.',
        ),
        facts: [
          { label: bt('Ocean depth', 'Okean dərinliyi'), value: bt('~100 km under ice', 'Buz altında ~100 km') },
          { label: bt('Heat engine', 'İstilik mənbəyi'), value: bt('Jovian tidal flexing', 'Yupiter qabarma istiliyi') },
          { label: bt('Mission en route', 'Yoldakı missiya'), value: bt('NASA Europa Clipper', 'NASA Europa Clipper') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'europa',
          scale: 0,
          rate: 3600,
          layers: { orbits: true, habitableZone: false, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: true, heliosphere: false },
          cutaway: 'europa',
          compare: null,
          axialAxis: null,
        },
      },
    ],
  },

  // 3. Kepler's Laws, Orbital Speeds, Axial Tilt & Eclipses
  {
    id: 'solar-kepler-eclipses',
    domain: 'solar',
    accent: '#63b7ff',
    minutes: 7,
    grade: bt('Grades 9–11', '9–11-ci sinif'),
    curriculum: bt('Physics & Astronomy', 'Fizika və Astronomiya'),
    quizCategory: 'solar-concepts',
    title: bt(
      'Kepler’s Laws, Orbital Speeds, Axial Tilt & Eclipses',
      'Kepler Qanunları, Orbit Sürətləri, Ox Əyriliyi və Tutulmalar',
    ),
    subtitle: bt('Vis-viva speed · obliquity · 2026 eclipses', 'Vis-viva sürəti · ox meyli · 2026 tutulmaları'),
    summary: bt(
      'Watch Kepler’s laws live in accelerated time with real vis-viva orbital speeds, inspect 3D planetary spin axes on Earth and Uranus, and jump to the real 2026 solar & lunar eclipses.',
      'Sürətləndirilmiş zamanda canlı vis-viva sürətləri ilə Kepler qanunlarını izləyin, Yer və Uranın 3D fırlanma oxlarına baxın və 2026-cı ilin real Günəş və Ay tutulmalarına səyahət edin.',
    ),
    tags: [
      bt('Kepler’s laws', 'Kepler qanunları'),
      bt('Axial tilt', 'Ox əyriliyi'),
      bt('Eclipses', 'Tutulmalar'),
    ],
    checkQuestions: CHECK_KEPLER,
    stops: [
      {
        id: 'kep-1-2',
        title: bt('Kepler’s 1st & 2nd Laws: Ellipses and Changing Speed', 'Keplerin 1-ci və 2-ci Qanunları: Ellips və Dəyişən Sürət'),
        body: bt(
          'Planets travel in ellipses with the Sun at one focus (1st Law), sweeping equal areas in equal times (2nd Law). Watch Mercury — the most eccentric planet (e = 0.2056) — in the live Time Machine table: as it dives toward perihelion (0.31 AU), gravity accelerates it to 59.0 km/s; out at aphelion (0.47 AU), it slows to 38.9 km/s.',
          'Planetlər fokuslarından birində Günəş olan ellipslər üzrə hərəkət edir (1-ci qanun) və bərabər zamanlarda bərabər sahələr cızır (2-ci qanun). Canlı Zaman Maşını cədvəlində ən ekssentrik planet olan Merkuriyə (e = 0,2056) baxın: perihelidə (0,31 AB) sürəti 59,0 km/san-ə qalxır, afelidə (0,47 AB) isə 38,9 km/san-ə düşür.',
        ),
        takeaway: bt(
          'Closer to the Sun means stronger gravity and faster orbital speed — governed exactly by the vis-viva equation v² = GM(2/r − 1/a).',
          'Günəşə yaxınlaşdıqca qravitasiya və orbital sürət artır — bu dəqiq vis-viva tənliyi ilə idarə olunur: v² = GM(2/r − 1/a).',
        ),
        facts: [
          { label: bt('Mercury ecc. (e)', 'Merkuri ekss. (e)'), value: bt('0.2056', '0,2056') },
          { label: bt('Perihelion speed', 'Periheli sürəti'), value: bt('59.0 km/s', '59,0 km/san') },
          { label: bt('Aphelion speed', 'Afeli sürəti'), value: bt('38.9 km/s', '38,9 km/san') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'system-inner',
          scale: 0,
          rate: 86400 * 14,
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
          showTimeMachine: true,
        },
      },
      {
        id: 'kep-3',
        title: bt('Kepler’s 3rd Law: Why Inner Planets Lap the Outer Ones', 'Keplerin 3-cü Qanunu: Daxili Planetlər Xariciləri Necə Ötür?'),
        body: bt(
          'Kepler’s 3rd Law links orbital period T and semi-major axis a through T² = a³ (in years and AU). At 1 year per second, watch Mercury complete more than four laps for every single Earth orbit, while Jupiter (5.2 AU) needs 11.86 years and Neptune (30.1 AU) crawls at 5.43 km/s taking 164.8 years!',
          'Keplerin 3-cü qanunu orbital dövr T ilə böyük yarımox a-nı T² = a³ (il və AB ilə) əlaqələndirir. Saniyədə 1 il sürətində baxın: Yer bir dövr edənə qədər Merkuri dörddən çox dövr vurur, Yupiterə (5,2 AB) 11,86 il, cəmi 5,43 km/san sürətlə gedən Neptuna (30,1 AB) isə 164,8 il lazımdır!',
        ),
        takeaway: bt(
          'Doubling a planet’s orbital distance multiplies its year length by 2^(3/2) ≈ 2.83× because the path is longer and gravity is weaker.',
          'Orbit məsafəsini ikiqat artırmaq ilin uzunluğunu 2^(3/2) ≈ 2,83 dəfə artırır: həm yol uzanır, həm də sürət azalır.',
        ),
        facts: [
          { label: bt('Harmonic law', 'Harmonik qanun'), value: bt('T² ∝ a³', 'T² ∝ a³') },
          { label: bt('Earth / Jupiter', 'Yer / Yupiter'), value: bt('29.8 vs 13.1 km/s', '29,8 / 13,1 km/san') },
          { label: bt('Neptune year', 'Neptun ili'), value: bt('164.8 Earth years', '164,8 Yer ili') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'system',
          scale: 0,
          rate: 86400 * 365.25,
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
          showTimeMachine: true,
        },
      },
      {
        id: 'kep-earth-tilt',
        title: bt('Earth’s 23.44° Axial Tilt: The True Engine of Seasons', 'Yerin 23,44° Ox Əyriliyi: Fəsillərin Əsl Səbəbi'),
        body: bt(
          'We jumped to the June 21, 2026 solstice with Earth’s true 3D spin axis and equatorial ring displayed against the vertical ecliptic normal. Notice the North Pole leaning 23.44° toward the Sun: sunlight strikes the Northern Hemisphere steeply for long summer days — even though Earth is nearly at aphelion (farthest from the Sun)!',
          'Yerin həqiqi 3D fırlanma oxunu və ekvator halqasını ekliptika normalı ilə müqayisə edərək 21 iyun 2026-cı il yay gündönümünə keçdik. Şimal qütbünün Günəşə doğru 23,44° əyildiyinə baxın: Yer afeliyə (Günəşdən ən uzaq nöqtəyə) yaxın olsa da, Şimal yarımkürəsində uzun və isti yay günləri yaşanır!',
        ),
        takeaway: bt(
          'Seasons come from axial obliquity changing solar incidence angle and day length — NOT from Earth’s orbital eccentricity.',
          'Fəsilləri Yerin orbit məsafəsi deyil, ox əyriliyinin Günəş şüalarının düşmə bucağını və gündüz uzunluğunu dəyişməsi yaradır.',
        ),
        facts: [
          { label: bt('Earth obliquity', 'Yerin ox meyli'), value: bt('23.44°', '23,44°') },
          { label: bt('Date shown', 'Göstərilən tarix'), value: bt('2026-06-21 Solstice', '2026-06-21 Gündönümü') },
          { label: bt('Perihelion', 'Periheli'), value: bt('Early January (NH winter)', 'Yanvarın əvvəli (ŞY qışı)') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'earth',
          scale: 0,
          rate: 3600,
          dateUtc: '2026-06-21T08:24:00Z',
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: 'earth',
          showTimeMachine: false,
        },
      },
      {
        id: 'kep-uranus-tilt',
        title: bt('Extreme Obliquity: Uranus Rolling on Its Side (97.8°)', 'Ekstremal Ox Əyriliyi: Böyrü Üstə Diyirlənən Uran (97,8°)'),
        body: bt(
          'Not every planet stands nearly upright. Uranus’s spin axis — shown here alongside its vertical ring system — is tilted 97.77° to its orbit, likely from a giant proto-planetary collision early in Solar System history. Each pole endures 42 continuous years of sunlight followed by 42 years of darkness!',
          'Bütün planetlər dik fırlanmır. Burada şaquli halqaları ilə birlikdə göstərilən Uranın fırlanma oxu orbitinə nəzərən 97,77° əyilib — ehtimal ki, erkən dövrdəki nəhəng toqquşma nəticəsində. Hər qütb ardıcıl 42 il fasiləsiz gündüz, sonra isə 42 il qaranlıq yaşayır!',
        ),
        takeaway: bt(
          'Planetary axial tilts span the full spectrum: Mercury 0.03°, Earth 23.4°, Uranus 97.8°, and retrograde Venus 177.4°.',
          'Planetlərin ox meylləri geniş diapazondadır: Merkuri 0,03°, Yer 23,4°, Uran 97,8° və əks fırlanan Venera 177,4°.',
        ),
        facts: [
          { label: bt('Uranus tilt', 'Uranın meyli'), value: bt('97.77° (retrograde)', '97,77° (əks fırlanma)') },
          { label: bt('Polar day/night', 'Qütb gündüz/gecə'), value: bt('42 Earth years each', 'Hərəsi 42 Yer ili') },
          { label: bt('Venus tilt', 'Veneranın meyli'), value: bt('177.36° (upside down)', '177,36° (tərsinə)') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'uranus',
          scale: 0,
          rate: 3600,
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: 'uranus',
          showTimeMachine: false,
        },
      },
      {
        id: 'kep-solar-eclipse',
        title: bt('Total Solar Eclipse (Aug 12, 2026): Sun → Moon → Earth', 'Tam Günəş Tutulması (12 Avqust 2026): Günəş → Ay → Yer'),
        body: bt(
          'Now we jump to the real ephemeris of August 12, 2026 (17:47 UTC) — a Total Solar Eclipse crossing Greenland, Iceland, and Spain. At this New Moon near an orbital node, the Moon aligns directly between the Sun and Earth. By cosmic coincidence, the Sun is ~400× wider than the Moon and ~400× farther away, giving them nearly identical apparent sizes (~0.5°)!',
          'İndi 12 avqust 2026-cı il (17:47 UTC) — Qrenlandiya, İslandiya və İspaniyadan keçən Tam Günəş Tutulmasının real efemerisinə keçirik. Orbit düyünündəki bu Yeni Ayda Ay birbaşa Günəşlə Yerin arasına düşür. Kosmik təsadüf nəticəsində Günəş Aydan ~400 dəfə böyük və ~400 dəfə uzaqdır — buna görə səmada eyni ölçüdə (~0,5°) görünürlər!',
        ),
        takeaway: bt(
          'A solar eclipse occurs only at New Moon when the Moon crosses the ecliptic plane (near a lunar node) and casts its umbra onto Earth.',
          'Günəş tutulması yalnız Yeni Ayda Ay ekliptika müstəvisini (düyünü) kəsib kölgəsini Yerə saldıqda baş verir.',
        ),
        facts: [
          { label: bt('Eclipse date', 'Tutulma tarixi'), value: bt('2026-08-12 17:47 UTC', '2026-08-12 17:47 UTC') },
          { label: bt('Alignment', 'Düzülüş'), value: bt('Sun — Moon — Earth', 'Günəş — Ay — Yer') },
          { label: bt('Apparent size', 'Görünən ölçü'), value: bt('Both ≈ 0.5° across', 'Hər ikisi ≈ 0,5°') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'earth',
          zoomK: 4.4,
          el: 0.28,
          scale: 0,
          rate: 60,
          dateUtc: '2026-08-12T17:47:00Z',
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
          showTimeMachine: false,
        },
      },
      {
        id: 'kep-lunar-eclipse',
        title: bt('Total Lunar Eclipse (Mar 3, 2026): Passing Through Earth’s Shadow', 'Tam Ay Tutulması (3 Mart 2026): Yerin Kölgəsindən Keçid'),
        body: bt(
          'Jumping to March 3, 2026 (11:33 UTC), Earth now sits squarely between the Sun and Full Moon, casting its shadow across the lunar disc. Because the Moon’s orbit is inclined 5.14° to the ecliptic, most Full Moons miss Earth’s shadow — eclipses repeat in predictable Saros cycles every 18 years 11 days.',
          '3 mart 2026-cı il (11:33 UTC) tarixinə keçdikdə Yer bu dəfə Günəşlə Bədirlənmiş Ayın düz ortasına düşüb kölgəsini Ayın üzərinə salır. Ayın orbiti ekliptikaya 5,14° meyilli olduğundan əksər Bədirlənmiş Aylar Yerin kölgəsindən yan keçir; tutulmalar 18 il 11 günlük Saros dövrləri ilə təkrarlanır.',
        ),
        takeaway: bt(
          'Earth’s atmosphere refracts red sunlight into its shadow cone, turning a totally eclipsed Moon coppery “blood red” for observers across the entire night hemisphere.',
          'Yerin atmosferi qırmızı Günəş şüalarını kölgə konusuna sındırır və tam tutulmuş Ay bütün gecə yarımkürəsində mis-qırmızı görünür.',
        ),
        facts: [
          { label: bt('Eclipse date', 'Tutulma tarixi'), value: bt('2026-03-03 11:33 UTC', '2026-03-03 11:33 UTC') },
          { label: bt('Alignment', 'Düzülüş'), value: bt('Sun — Earth — Moon', 'Günəş — Yer — Ay') },
          { label: bt('Moon orbit tilt', 'Ay orbit meyli'), value: bt('5.14° to ecliptic', 'Ekliptikaya 5,14°') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'moon',
          zoomK: 1.6,
          el: 0.25,
          scale: 0,
          rate: 60,
          dateUtc: '2026-03-03T11:33:00Z',
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
          showTimeMachine: false,
        },
      },
    ],
  },

  // 4. Belts, Comets & Humanity's Farthest Voyagers (Voyager 1–2)
  {
    id: 'solar-belts-voyagers',
    domain: 'solar',
    accent: '#7ce0ff',
    minutes: 7,
    grade: bt('Grades 6–10', '6–10-cu sinif'),
    curriculum: bt('Space Exploration & Astronomy', 'Astronomiya və Kosmos'),
    quizCategory: 'solar-moons',
    title: bt(
      'Belts, Comets & Humanity’s Farthest Voyagers (Voyager 1–2)',
      'Qurşaqlar, Kometlər və İnsanlığın Ən Uzaq Səyyahları (Voyager 1–2)',
    ),
    subtitle: bt('7,500 real small bodies · Halley · Heliopause', '7 500 real kiçik cisim · Halley · Heliopauza'),
    summary: bt(
      'Tour 7,500 real JPL asteroids across the Main Belt, Jupiter Trojans, and Kuiper Belt, fly past Comet 1P/Halley’s anti-solar tails, and follow Voyager 1 & 2 across the Heliopause.',
      'Əsas Qurşaq, Yupiter Troyalıları və Koyper Qurşağındakı 7 500 real JPL asteroidini, Halley kometinin quyruqlarını və Voyager 1–2-nin Heliopauzadan kənara səyahətini izləyin.',
    ),
    tags: [
      bt('Asteroid & Kuiper belts', 'Asteroid və Koyper'),
      bt('Comets', 'Kometlər'),
      bt('Voyager 1–2', 'Voyager 1–2'),
    ],
    checkQuestions: CHECK_BELTS_VOYAGERS,
    stops: [
      {
        id: 'bv-mainbelt',
        title: bt('The Main Asteroid Belt & Dwarf Planet Ceres', 'Əsas Asteroid Qurşağı və Cırtdan Planet Serera'),
        body: bt(
          'Between Mars (1.52 AU) and Jupiter (5.20 AU) orbit millions of rocky remnants — represented here by 4,000 real JPL SBDB asteroids. Jupiter’s gravitational resonances prevented them from ever accreting into a planet and carved empty Kirkwood gaps. The largest body, dwarf planet Ceres (939 km across), holds about a third of the belt’s total mass.',
          'Mars (1,52 AB) ilə Yupiter (5,20 AB) arasında milyonlarla qayalıq qalıq — burada 4 000 real JPL SBDB asteroidi — dövr edir. Yupiterin qravitasiya rezonansları onların planetə çevrilməsinə mane oldu və boş Kirkvud aralıqları açdı. Ən böyük cisim olan cırtdan planet Serera (diametri 939 km) qurşağın kütləsinin üçdə birini təşkil edir.',
        ),
        takeaway: bt(
          'Contrary to sci-fi movies, asteroids are separated by millions of kilometers — NASA’s Dawn spacecraft even orbited both Vesta and Ceres safely.',
          'Elmi-fantastik filmlərdən fərqli olaraq asteroidlər bir-birindən milyonlarla kilometr uzaqdır — NASA-nın Dawn aparatı Vesta və Sereranın orbitinə təhlükəsiz girdi.',
        ),
        facts: [
          { label: bt('Belt span', 'Qurşaq aralığı'), value: bt('2.1 – 3.3 AU', '2,1 – 3,3 AB') },
          { label: bt('Largest body', 'Ən böyük cisim'), value: bt('Ceres (939 km)', 'Serera (939 km)') },
          { label: bt('Total mass', 'Ümumi kütlə'), value: bt('~3% of Earth’s Moon', 'Ayın ~3%-i qədər') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'system-inner',
          scale: 0,
          rate: 86400 * 30,
          layers: { orbits: true, mainBelt: true, trojans: false, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
        },
      },
      {
        id: 'bv-trojans',
        title: bt('Jupiter Trojans: Locked in L4 & L5 Lagrange Points', 'Yupiter Troyalıları: L4 və L5 Laqranj Nöqtələrində'),
        body: bt(
          'Two dense swarms of ancient asteroids share Jupiter’s exact 5.2 AU orbit, locked 60° ahead (L4 “Greek camp”) and 60° behind (L5 “Trojan camp”) the giant planet. At these equilateral Lagrange points, the combined gravity of the Sun and Jupiter creates stable traps preserving fossils from the birth of the outer planets.',
          'İki sıx qədim asteroid dəstəsi Yupiterlə eyni 5,2 AB orbitini paylaşır: planetdən 60° irəlidə (L4) və 60° arxada (L5). Bu bərabərtərəfli Laqranj nöqtələrində Günəş və Yupiterin birgə qravitasiyası xarici planetlərin yaranma dövründən qalan qalıqları sabit tələdə saxlayır.',
        ),
        takeaway: bt(
          'Lagrange points are gravitational sweet spots in any two-body orbital system — NASA’s Lucy spacecraft is en route to explore Jupiter’s Trojans up close.',
          'Laqranj nöqtələri iki cisimli sistemlərdə qravitasiya tarazlığı bölgələridir — NASA-nın Lucy aparatı hazırda Yupiter Troyalılarına uçur.',
        ),
        facts: [
          { label: bt('Orbital radius', 'Orbit radiusu'), value: bt('~5.20 AU (1:1 Jupiter)', '~5,20 AB (Yupiterlə 1:1)') },
          { label: bt('Angles', 'Bucaqlar'), value: bt('±60° (L4 & L5)', '±60° (L4 və L5)') },
          { label: bt('Rendered Trojans', 'Real JPL cisimlər'), value: bt('1,500 Trojans shown', '1 500 Troyalı göstərilir') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'system-outer',
          scale: 0,
          rate: 86400 * 90,
          layers: { orbits: true, mainBelt: true, trojans: true, kuiper: false, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
        },
      },
      {
        id: 'bv-kuiper',
        title: bt('The Kuiper Belt: Icy Frontier Beyond Neptune', 'Koyper Qurşağı: Neptundan Kənardakı Buz Sərhədi'),
        body: bt(
          'Stretching from Neptune’s orbit (30 AU) past 55 AU lies the vast Kuiper Belt — a frozen disc twenty times wider than the Main Asteroid Belt. It is home to dwarf planets Pluto, Eris, Makemake, and egg-shaped Haumea, plus thousands of icy bodies that feed short-period comets into the inner Solar System.',
          'Neptunun orbitindən (30 AB) 55 AB-dən də uzağa uzanan geniş Koyper Qurşağı Əsas Asteroid Qurşağından iyirmi dəfə enli buz diskidir. Burada Pluton, Eris, Makemake və yumurtavari Haumea cırtdan planetləri, eləcə də qısa dövrlü kometləri qidalandıran minlərlə buzlu cisim yerləşir.',
        ),
        takeaway: bt(
          'Pluto is not an oddball outlier — it is the brightest member of an enormous icy population left over from planet formation.',
          'Pluton tək-tənha istisna deyil — o, planetlərin yaranmasından qalan nəhəng buzlu cisimlər ailəsinin ən parlaq üzvüdür.',
        ),
        facts: [
          { label: bt('Radial span', 'Məsafə aralığı'), value: bt('30 – 55+ AU', '30 – 55+ AB') },
          { label: bt('Dwarf planets', 'Cırtdan planetlər'), value: bt('Pluto, Eris, Haumea, Makemake', 'Pluton, Eris, Haumea, Makemake') },
          { label: bt('Visited by', 'Ziyarət edən'), value: bt('New Horizons (2015, 2019)', 'New Horizons (2015, 2019)') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'kuiper-view',
          scale: 0,
          rate: 86400 * 365.25,
          layers: { orbits: true, mainBelt: true, trojans: true, kuiper: true, comets: false, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
        },
      },
      {
        id: 'bv-halley',
        title: bt('Comet 1P/Halley (2061 Perihelion) & Anti-Solar Tails', '1P/Halley Kometi (2061 Perihelisi) və Günəşdən Əks Quyruqlar'),
        body: bt(
          'We jumped ahead to July 28, 2061, when 1P/Halley returns to perihelion inside Venus’s orbit (0.59 AU)! As sunlight vaporizes its icy nucleus, two distinct tails bloom — always pointing AWAY from the Sun: a straight blue-cyan ion tail blown by the solar wind, and a broad golden dust tail curving gently along its orbit.',
          '1P/Halley kometinin Venera orbitinin daxilinə (0,59 AB) qayıdacağı 28 iyul 2061-ci il tarixinə irəlilədik! Günəş istisi buzlu nüvəni buxarlandırdıqca həmişə Günəşdən ƏKS istiqamətə yönələn iki fərqli quyruq yaranır: Günəş küləyinin itələdiyi düz mavi ion quyruğu və orbit boyunca əyilən qızılı toz quyruğu.',
        ),
        takeaway: bt(
          'A comet’s tail is a cosmic windsock: it shows the direction of the solar wind, NOT the direction the comet is flying.',
          'Kometin quyruğu kosmik külək göstəricisidir: o, kometin uçuş istiqamətini deyil, Günəş küləyinin istiqamətini göstərir.',
        ),
        facts: [
          { label: bt('Next perihelion', 'Növbəti periheli'), value: bt('2061-07-28 (0.59 AU)', '2061-07-28 (0,59 AB)') },
          { label: bt('Orbital period', 'Orbital dövr'), value: bt('~75.3 years', '~75,3 il') },
          { label: bt('Two tails', 'İki quyruq'), value: bt('Blue ion + curved dust', 'Mavi ion + əyri toz') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'comet-1p',
          scale: 0,
          rate: 86400,
          dateUtc: '2061-07-28T00:00:00Z',
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: false, comets: true, probes: false, heliosphere: false, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
        },
      },
      {
        id: 'bv-voyager1',
        title: bt('Voyager 1 & 2: Humanity’s Farthest Emissaries', 'Voyager 1 və 2: İnsanlığın Ən Uzaq Səyyahları'),
        body: bt(
          'Launched in 1977 to ride a once-in-176-years alignment of the outer planets, Voyager 1 & 2 used planetary gravity assists to tour Jupiter, Saturn, Uranus, and Neptune — then kept racing outward at ~17 km/s. Today Voyager 1 is over 165 AU away: radio signals traveling at the speed of light take nearly 23 hours each way!',
          '1977-ci ildə xarici planetlərin 176 ildən bir baş verən nadir düzülüşündən yararlanmaq üçün buraxılan Voyager 1 və 2 qravitasiya manevrləri ilə Yupiter, Saturn, Uran və Neptunu tədqiq edib ~17 km/san sürətlə kosmosun dərinliklərinə yönəldi. Bu gün Voyager 1 165 AB-dən uzaqdadır — işıq sürətli radio siqnallar bir tərəfə təxminən 23 saata çatır!',
        ),
        takeaway: bt(
          'Powered by plutonium RTGs and carrying the Golden Record, both Voyagers remain in contact with NASA’s Deep Space Network nearly half a century after launch.',
          'Plutonium RTG batareyaları ilə işləyən və Qızıl Val daşıyan hər iki Voyager buraxılışdan təxminən yarım əsr sonra da Yerlə əlaqə saxlayır.',
        ),
        facts: [
          { label: bt('Launched', 'Buraxılış'), value: bt('1977 (NASA/JPL)', '1977 (NASA/JPL)') },
          { label: bt('Voyager 1 dist.', 'Voyager 1 məsafəsi'), value: bt('> 165 AU (~23 light-h)', '> 165 AB (~23 işıq saatı)') },
          { label: bt('Voyager 2', 'Voyager 2'), value: bt('Only 4-giant Grand Tour', '4 nəhəngi görən yeganə') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'voyager1',
          scale: 0,
          rate: 1,
          dateUtc: new Date().toISOString().slice(0, 10) + 'T12:00:00Z',
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: true, comets: false, probes: true, heliosphere: true, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
        },
      },
      {
        id: 'bv-heliopause',
        title: bt('Crossing the Heliopause into Interstellar Space', 'Heliopauzanı Keçərək Ulduzlararası Fəzaya Çıxış'),
        body: bt(
          'Zooming out beyond 120 AU reveals the teardrop-shaped Heliosphere — the magnetic bubble inflated by the Sun’s supersonic solar wind as our star plows through the local interstellar cloud. Voyager 1 crossed the Termination Shock (~90 AU) and pierced the Heliopause (~121 AU) in 2012, followed by Voyager 2 in 2018 — directly sampling interstellar plasma for the first time in history.',
          '120 AB-dən uzaqlaşdıqda damla formalı Heliosfer — Günəşimizin yerli ulduzlararası buluddan keçərkən səsdənsürətli günəş küləyi ilə şişirdiyi maqnit qabarcığı — görünür. Voyager 1 ~90 AB-də Sonlanma Zərbəsini, 2012-ci ildə isə ~121 AB-də Heliopauzanı keçdi; 2018-ci ildə Voyager 2 də ona qoşularaq tarixdə ilk dəfə ulduzlararası plazmanı birbaşa ölçdü.',
        ),
        takeaway: bt(
          'The Heliopause marks where the Sun’s solar wind yields to the galaxy — yet the Sun’s gravity still reaches far beyond into the Oort Cloud.',
          'Heliopauza Günəş küləyinin qalaktika mühitinə təslim olduğu sərhəddir — lakin Günəşin qravitasiyası daha uzaqdakı Oort buluduna qədər uzanır.',
        ),
        facts: [
          { label: bt('Termination shock', 'Sonlanma zərbəsi'), value: bt('~90 AU', '~90 AB') },
          { label: bt('Heliopause nose', 'Heliopauza burnu'), value: bt('~121 AU (V1 2012, V2 2018)', '~121 AB (V1 2012, V2 2018)') },
          { label: bt('Payload', 'Mesaj'), value: bt('Voyager Golden Record', 'Voyager Qızıl Valı') },
        ],
        view: DUMMY_VIEW,
        layers: {},
        solar: {
          focus: 'heliosphere-view',
          scale: 0,
          rate: 1,
          layers: { orbits: true, mainBelt: false, trojans: false, kuiper: true, comets: false, probes: true, heliosphere: true, habitableZone: false },
          cutaway: null,
          compare: null,
          axialAxis: null,
        },
      },
    ],
  },
];
