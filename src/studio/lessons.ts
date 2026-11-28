/**
 * Curated Interactive Geography Lesson Tours (EN / AZ).
 *
 * Each lesson orchestrates real 3D globe layers, exact astronomical dates/seasons,
 * ETOPO terrain relief, camera framing, and target highlights so teachers and students
 * can step through complete geography topics live on the 3D Earth.
 */
import type { KoppenGroup } from '../layers/climate/catalog';
import type { QuizCategoryId } from '../ui/i18n-studio';
import { SOLAR_LESSONS, type SolarLessonStopConfig } from './solar-lessons';

export type { SolarLessonStopConfig };
export type LessonDomain = 'earth' | 'solar';

export interface BiText {
  en: string;
  az: string;
}

export interface McqQuestion {
  id: string;
  lessonId?: string;
  prompt: BiText;
  choices: [BiText, BiText, BiText, BiText];
  correctIndex: 0 | 1 | 2 | 3;
  hint: BiText;
  note: BiText;
  solarPreview?: Partial<SolarLessonStopConfig>;
}

export interface LessonLayerPreset {
  graticule?: boolean;
  timezones?: boolean;
  seasons?: boolean;
  measure?: boolean;
  tectonics?: boolean;
  quakes?: boolean;
  events?: boolean;
  clouds?: boolean;
  hydro?: boolean;
  landforms?: boolean;
  currents?: boolean;
  interior?: boolean;
  koppen?: boolean;
  biomes?: boolean;
  winds?: boolean;
  windMonth?: number; // 1..12
  windCells?: boolean;
  windMonsoons?: boolean;
  windPressure?: boolean;
  political?: boolean;
  cities?: boolean;
  trade?: boolean;
  cables?: boolean;
}

export type LessonFocus =
  | { kind: 'country'; a3: string }
  | { kind: 'river'; id: string }
  | { kind: 'lake'; id: string }
  | { kind: 'landform'; id: string }
  | { kind: 'current'; id: string }
  | { kind: 'choke'; id: string }
  | { kind: 'corridor'; id: string }
  | { kind: 'seasonCity'; id: 'baku' | 'tromso' | 'quito' | 'london' | 'sydney' | 'mcmurdo' }
  | { kind: 'tzPoint'; lat: number; lon: number }
  | { kind: 'measurePreset'; id: 'caucasus' | 'himalaya' | 'andes' }
  | { kind: 'koppenFilter'; group: KoppenGroup | null; classId?: number | null }
  | { kind: 'beacon'; lat: number; lon: number; label: BiText; color?: string };

export interface LessonStop {
  id: string;
  title: BiText;
  body: BiText;
  takeaway: BiText;
  facts: { label: BiText; value: BiText }[];
  view: { lat: number; lon: number; dist: number; hdg?: number };
  /** Exact UTC ISO timestamp to jump the simulation clock (e.g. solstices/equinoxes). */
  dateUtc?: string;
  /** ETOPO vertical relief exaggeration (1..12). */
  relief?: number;
  layers: LessonLayerPreset;
  focus?: LessonFocus;
  /** Optional secondary beacon even when focus highlights a layer item. */
  beacon?: { lat: number; lon: number; label: BiText; color?: string };
  /** Present on Solar System lesson stops: drives the hosted 3D SolarScene. */
  solar?: SolarLessonStopConfig;
}

export interface LessonPack {
  id: string;
  domain?: LessonDomain;
  accent: string;
  featured?: boolean;
  minutes: number;
  grade?: BiText;
  curriculum?: BiText;
  quizCategory: QuizCategoryId;
  title: BiText;
  subtitle: BiText;
  summary: BiText;
  tags: BiText[];
  stops: LessonStop[];
  /** Optional end-of-lesson multiple-choice concept check questions. */
  checkQuestions?: McqQuestion[];
}

const EARTH_LESSONS: LessonPack[] = [
  // ============================================================================
  // 1. Axial Tilt, Seasons & Time Zones
  // ============================================================================
  {
    id: 'seasons-time',
    domain: 'earth',
    accent: '#f2b45a',
    minutes: 6,
    grade: { en: 'Grades 6–8', az: '6–8-ci sinif' },
    curriculum: { en: 'Physical Geography', az: 'Fiziki coğrafiya' },
    quizCategory: 'capitals',
    title: {
      en: 'Axial Tilt, Seasons & Time Zones',
      az: 'Ox meyilliliyi, fəsillər və saat qurşaqları',
    },
    subtitle: {
      en: 'Mathematical Geography & Earth’s Illumination',
      az: 'Riyazi coğrafiya və Yerin işıqlanması',
    },
    summary: {
      en: 'See why Earth’s 23.44° axial tilt creates solstices, equinoxes, midnight sun, and how Earth’s 15°/hour rotation defines 24 time zones.',
      az: 'Yerin 23,44° ox meyilliliyinin fəsilləri, qütb gündüz-gecəsini necə yaratdığını və 15°/saat fırlanmanın 24 saat qurşağını necə formalaşdırdığını izləyin.',
    },
    tags: [
      { en: '23.44° Tilt', az: '23,44° meyil' },
      { en: 'Solstices', az: 'Gündönümləri' },
      { en: '24 Time Zones', az: '24 saat qurşağı' },
    ],
    stops: [
      {
        id: 'equinox',
        title: {
          en: '23.44° Tilt & the Vernal Equinox (March 20)',
          az: '23,44° ox meyili və Yaz gecə-gündüz bərabərliyi (20 mart)',
        },
        body: {
          en: 'Earth’s rotation axis stays tilted 23.44° relative to its orbital plane. On the March 20 equinox, the Sun sits directly over the Equator (0°): the terminator passes through both poles and day equals night (~12 h) across the entire planet.',
          az: 'Yerin fırlanma oxu orbit müstəvisinə nəzərən 23,44° meyillidir. 20 mart gecə-gündüz bərabərliyində Günəş Ekvator (0°) üzərində zenitdə olur: işıqlanma dairəsi hər iki qütbdən keçir və bütün planetdə gecə ilə gündüz (~12 saat) bərabərləşir.',
        },
        takeaway: {
          en: 'Equinoxes happen twice a year (March 20 & Sept 22) when neither pole leans toward the Sun.',
          az: 'İldə iki dəfə (20 mart və 22 sentyabr) qütblərin heç biri Günəşə meyil etmir və gecə-gündüz bərabər olur.',
        },
        facts: [
          { label: { en: 'Axial tilt', az: 'Ox meyili' }, value: { en: '23.44°', az: '23,44°' } },
          { label: { en: 'Subsolar point', az: 'Zenit enliyi' }, value: { en: '0° Equator', az: '0° Ekvator' } },
          { label: { en: 'Global daylight', az: 'Gündüz uzunluğu' }, value: { en: '~12 h everywhere', az: 'Hər yerdə ~12 s' } },
        ],
        view: { lat: 12, lon: 30, dist: 3.15 },
        dateUtc: '2026-03-20T08:00:00Z',
        relief: 1.4,
        layers: { graticule: true, seasons: true, clouds: false },
        focus: { kind: 'seasonCity', id: 'quito' },
      },
      {
        id: 'june-solstice',
        title: {
          en: 'June Solstice & Arctic Midnight Sun (June 21)',
          az: 'Yay gündönümü və Arktikada qütb gündüzü (21 iyun)',
        },
        body: {
          en: 'By June 21, the Northern Hemisphere tilts toward the Sun. Vertical rays strike the Tropic of Cancer (23.4°N). Notice the golden day-arc around Tromsø (69.6°N): the entire Arctic Circle stays in 24-hour sunlight while Antarctica lies in polar night.',
          az: '21 iyunda Şimal yarımkürəsi Günəşə tərəf meyillənir və şüalar Şimal tropikinə (23,4° Şm) düz bucaqla düşür. Tromsyo (69,6° Şm) boyunca qızılı gündüz qövsünə baxın: bütün Şimal qütb dairəsi 24 saat günəş işığında qalır, Antarktidada isə qütb gecəsidir.',
        },
        takeaway: {
          en: 'Seasons come from axial tilt—not distance to the Sun. Earth is actually farthest from the Sun in July!',
          az: 'Fəsilləri Günəşə məsafə yox, ox meyilliliyi yaradır — Yer iyulda Günəşdən əslində ən uzaq nöqtədə olur!',
        },
        facts: [
          { label: { en: 'Sun at zenith', az: 'Günəş zenitdə' }, value: { en: '23.4°N (Cancer)', az: '23,4° Şm (Şimal tropiki)' } },
          { label: { en: 'Tromsø daylight', az: 'Tromsyo gündüzü' }, value: { en: '24 h (Polar day)', az: '24 s (Qütb gündüzü)' } },
          { label: { en: 'Baku daylight', az: 'Bakıda gündüz' }, value: { en: '~15 h 03 m', az: '~15 s 03 d' } },
        ],
        view: { lat: 46, lon: 34, dist: 3.05 },
        dateUtc: '2026-06-21T07:00:00Z',
        relief: 1.4,
        layers: { graticule: true, seasons: true, clouds: false },
        focus: { kind: 'seasonCity', id: 'tromso' },
      },
      {
        id: 'dec-solstice',
        title: {
          en: 'December Solstice & Antarctic Summer (Dec 21)',
          az: 'Qış gündönümü və Antarktidada yay (21 dekabr)',
        },
        body: {
          en: 'Six months later, the Southern Hemisphere leans into sunlight. The subsolar beacon reaches the Tropic of Capricorn (23.4°S): Australia and southern Africa enjoy summer while northern latitudes experience short winter days and long nights.',
          az: 'Altı ay sonra Cənub yarımkürəsi Günəşə tərəf dönür. Zenit nöqtəsi Cənub tropikinə (23,4° C) çatır: Avstraliya və Cənubi Afrikada yay hökm sürür, şimal enliklərində isə ilin ən qısa günü və ən uzun gecəsi yaşanır.',
        },
        takeaway: {
          en: 'Opposite hemispheres always have opposite seasons at the same instant.',
          az: 'Əks yarımkürələrdə eyni anda həmişə əks fəsillər yaşanır.',
        },
        facts: [
          { label: { en: 'Sun at zenith', az: 'Günəş zenitdə' }, value: { en: '23.4°S (Capricorn)', az: '23,4° C (Cənub tropiki)' } },
          { label: { en: 'Antarctica (78°S)', az: 'Antarktida (78° C)' }, value: { en: '24 h sunlight', az: '24 s qütb gündüzü' } },
          { label: { en: 'Baku daylight', az: 'Bakıda gündüz' }, value: { en: '~9 h 17 m', az: '~9 s 17 d' } },
        ],
        view: { lat: -36, lon: 115, dist: 3.15 },
        dateUtc: '2026-12-21T03:00:00Z',
        relief: 1.4,
        layers: { graticule: true, seasons: true, clouds: false },
        focus: { kind: 'seasonCity', id: 'mcmurdo' },
      },
      {
        id: 'prime-meridian',
        title: {
          en: 'Prime Meridian (0°) & 24 Time Zones',
          az: 'Başlanğıc meridian (0°) və 24 saat qurşağı',
        },
        body: {
          en: 'Earth completes one 360° rotation in 24 hours—meaning it turns 15° of longitude every hour (4 minutes per degree). Standard world time (UTC) is anchored on the Greenwich Prime Meridian (0°) running through London.',
          az: 'Yer öz oxu ətrafında 360°-ni 24 saata tamamlayır — yəni hər saatda 15° uzunluq (1° üçün 4 dəqiqə) dönür. Dünya standart vaxtı (UTC) Londondan keçən Qrinviç başlanğıc meridianına (0°) əsaslanır.',
        },
        takeaway: {
          en: 'Moving east adds 1 hour per 15° longitude; moving west subtracts 1 hour.',
          az: 'Şərqə getdikcə hər 15°-də saat +1 artır, qərbə getdikcə −1 azalır.',
        },
        facts: [
          { label: { en: 'Rotation rate', az: 'Fırlanma sürəti' }, value: { en: '15° / hour', az: '15° / saat' } },
          { label: { en: 'Time per 1° lon', az: '1° uzunluq fərqi' }, value: { en: '4 minutes', az: '4 dəqiqə' } },
          { label: { en: 'Reference zone', az: 'İstinad qurşağı' }, value: { en: 'UTC+00:00 (London)', az: 'UTC+00:00 (London)' } },
        ],
        view: { lat: 42, lon: 2, dist: 2.55 },
        dateUtc: '2026-09-22T12:00:00Z',
        relief: 1.2,
        layers: { graticule: true, timezones: true, clouds: false },
        focus: { kind: 'tzPoint', lat: 51.507, lon: -0.128 },
      },
      {
        id: 'baku-timezone',
        title: {
          en: 'Baku (UTC+04:00): Civil Time vs True Solar Time',
          az: 'Bakı (UTC+04:00): Qurşaq vaxtı və Həqiqi günəş vaxtı',
        },
        body: {
          en: 'Baku sits near 49.9°E—geographically close to the 45°E (UTC+3) solar band—yet Azerbaijan uses UTC+04:00 year-round. That gives longer bright evenings after work and school, while true solar noon arrives around 12:40 local clock time.',
          az: 'Bakı 49,9° Şq uzunluğunda yerləşir — riyazi günəş qurşağına görə 45° Şq (UTC+3) zonasına yaxındır, lakin Azərbaycan ilboyu UTC+04:00 qurşaq vaxtından istifadə edir. Buna görə həqiqi günəş günortası saat təxminən 12:40-da baş verir.',
        },
        takeaway: {
          en: 'Political time zones bend around borders and economic convenience—not rigid 15° stripes.',
          az: 'Saat qurşaqları sərhədlər və iqtisadi rahatlıq nəzərə alınaraq riyazi 15° xətlərdən kənara çıxa bilir.',
        },
        facts: [
          { label: { en: 'Baku longitude', az: 'Bakı uzunluğu' }, value: { en: '49.87°E', az: '49,87° Şq' } },
          { label: { en: 'Official zone', az: 'Rəsmi qurşaq' }, value: { en: 'UTC+04:00', az: 'UTC+04:00' } },
          { label: { en: 'Difference vs UTC', az: 'UTC ilə fərq' }, value: { en: '+4 hours', az: '+4 saat' } },
        ],
        view: { lat: 40.4, lon: 49.9, dist: 2.05 },
        dateUtc: '2026-09-22T08:00:00Z',
        relief: 1.8,
        layers: { graticule: true, timezones: true, clouds: false },
        focus: { kind: 'tzPoint', lat: 40.409, lon: 49.867 },
      },
      {
        id: 'date-line',
        title: {
          en: 'The International Date Line (180° Meridian)',
          az: 'Beynəlxalq tarix dəyişmə xətti (180° meridianı)',
        },
        body: {
          en: 'Opposite Greenwich in the middle of the Pacific Ocean runs the 180° International Date Line. It zigzags around Kiribati, Samoa, and Fiji so island nations aren’t split into two different calendar days at once.',
          az: 'Qrinviçin tam əks tərəfində, Sakit okeanın ortasından 180° tarix dəyişmə xətti keçir. Ada dövlətlərini (Kiribati, Samoa, Fici) iki fərqli təqvim gününə bölməmək üçün xətt ziqzaq formasında çəkilib.',
        },
        takeaway: {
          en: 'Crossing 180° eastward moves the calendar back one day; crossing westward advances it one day.',
          az: '180° xəttini şərqə keçəndə təqvim 1 gün geri, qərbə keçəndə isə 1 gün irəli çəkilir.',
        },
        facts: [
          { label: { en: 'Meridian', az: 'Meridian' }, value: { en: '180° E / W', az: '180° Şq / Q' } },
          { label: { en: 'Span across line', az: 'Xətt boyu fərq' }, value: { en: 'Up to 26 h (UTC−12 to +14)', az: '26 saatadək (UTC−12..+14)' } },
        ],
        view: { lat: -12, lon: 179.5, dist: 2.85 },
        dateUtc: '2026-09-22T00:00:00Z',
        relief: 1.2,
        layers: { graticule: true, timezones: true, clouds: false },
        focus: { kind: 'tzPoint', lat: -17.8, lon: 178.0 },
      },
    ],
  },

  // ============================================================================
  // 2. Plate Tectonics, Earthquakes & Ring of Fire
  // ============================================================================
  {
    id: 'tectonics-fire',
    domain: 'earth',
    accent: '#ff6a3d',
    minutes: 6,
    grade: { en: 'Grades 7–9', az: '7–9-cu sinif' },
    curriculum: { en: 'Geology & Tectonics', az: 'Geologiya və tektonika' },
    quizCategory: 'mountains-rivers',
    title: {
      en: 'Plate Tectonics, Earthquakes & Ring of Fire',
      az: 'Litosfer lövhələri, zəlzələlər və Odlu halqa',
    },
    subtitle: {
      en: 'Dynamic Lithosphere & Seismic Belts',
      az: 'Dinamik litosfer və seysmik qurşaqlar',
    },
    summary: {
      en: 'Travel from Earth’s molten core to the 52 PB2002 tectonic plates, live USGS earthquakes, Pacific trenches, and the Alpine–Himalayan collision belt.',
      az: 'Yerin daxili nüvəsindən başlayaraq 52 tektonik lövhəyə, canlı USGS zəlzələlərinə, Sakit okean novlarına və Alp–Himalay toqquşma qurşağına səyahət edin.',
    },
    tags: [
      { en: 'PB2002 Plates', az: 'PB2002 lövhələr' },
      { en: 'Live Quakes', az: 'Canlı zəlzələlər' },
      { en: 'Ring of Fire', az: 'Odlu halqa' },
    ],
    stops: [
      {
        id: 'earth-interior',
        title: {
          en: 'Inside Earth: The Heat Engine of Plate Motion',
          az: 'Yerin daxili quruluşu: lövhələri hərəkət etdirən mühərrik',
        },
        body: {
          en: 'Beneath our thin crust (5–70 km) lies the 2,850 km rocky mantle slowly convecting over millions of years, heated from below by the liquid iron-nickel outer core and solid inner core. That slow thermal convection drags the lithospheric plates above.',
          az: 'Nazik Yer qabığının (5–70 km) altında milyon illər ərzində yavaş konveksiya edən 2850 km qalınlıqlı mantiya yerləşir. Maye xarici nüvə və bərk daxili nüvədən gələn istilik litosfer lövhələrini hərəkətə gətirir.',
        },
        takeaway: {
          en: 'Earth’s outer shell is not one solid piece—it floats in ~52 interlocking plates on the asthenosphere.',
          az: 'Yerin üst qabığı bütöv deyil — astenosfer üzərində hərəkət edən təxminən 52 tektonik lövhədən ibarətdir.',
        },
        facts: [
          { label: { en: 'Earth radius', az: 'Yer radiusu' }, value: { en: '6,371 km', az: '6 371 km' } },
          { label: { en: 'Outer core', az: 'Xarici nüvə' }, value: { en: 'Liquid Fe–Ni', az: 'Maye Fe–Ni' } },
          { label: { en: 'Crust depth', az: 'Yer qabığı' }, value: { en: '5–70 km', az: '5–70 km' } },
        ],
        view: { lat: 28, lon: 42, dist: 3.9 },
        relief: 1.5,
        layers: { interior: true, clouds: false },
      },
      {
        id: 'global-boundaries',
        title: {
          en: 'Three Boundary Types & Live USGS Earthquakes',
          az: 'Üç sərhəd tipi və canlı USGS zəlzələləri',
        },
        body: {
          en: 'Look how the past 7 days of real USGS earthquakes trace the glowing PB2002 plate lines: convergent/subduction zones (crimson), divergent spreading ridges (amber), and transform faults (cyan). Earthquakes are not random—they map plate friction live.',
          az: 'Son 7 günün real USGS zəlzələlərinin PB2002 tektonik sərhəd xətləri boyunca necə düzüldüyünə baxın: toqquşma/subduksiya (qırmızı), ayrılma/rift (kəhrəba) və transform qırılmalar (firuzəyi). Zəlzələlər təsadüfi deyil — lövhə sürtünməsinin xəritəsidir.',
        },
        takeaway: {
          en: 'Over 90% of earthquakes occur along the narrow boundaries where tectonic plates collide, separate, or slide past.',
          az: 'Zəlzələlərin 90%-dən çoxu tektonik lövhələrin toqquşduğu, ayrıldığı və ya sürüşdüyü dar sərhəd zonalarında baş verir.',
        },
        facts: [
          { label: { en: 'Plates mapped', az: 'Xəritələnən lövhə' }, value: { en: '52 (PB2002)', az: '52 (PB2002)' } },
          { label: { en: 'Typical speed', az: 'Orta sürət' }, value: { en: '2–10 cm / yr', az: '2–10 sm / il' } },
        ],
        view: { lat: 18, lon: 145, dist: 3.2 },
        relief: 2.0,
        layers: { tectonics: true, quakes: true, events: true, clouds: false },
      },
      {
        id: 'ring-of-fire',
        title: {
          en: 'Pacific Ring of Fire & the Mariana Trench',
          az: 'Sakit okean Odlu halqası və Mariana novu',
        },
        body: {
          en: 'Around the Pacific rim, dense oceanic crust dives beneath continental and island-arc plates (subduction). This forms Earth’s deepest ocean trenches—like the Mariana Trench (10,984 m)—and fuels ~75% of the world’s active volcanoes.',
          az: 'Sakit okean çevrəsi boyunca sıx okean qabığı materik və ada qövslərinin altına batır (subduksiya). Bu proses Yer kürəsinin ən dərin okean novlarını (Mariana novu — 10 984 m) və dünya vulkanlarının ~75%-ni formalaşdırır.',
        },
        takeaway: {
          en: 'Subduction recycles old oceanic crust into the mantle, triggering megathrust quakes and volcanic arcs.',
          az: 'Subduksiya köhnə okean qabığını mantiyaya qaytarır, güclü zəlzələlər və vulkan qövsləri yaradır.',
        },
        facts: [
          { label: { en: 'Challenger Deep', az: 'Çellencer çökəkliyi' }, value: { en: '10,984 m deep', az: '10 984 m dərinlik' } },
          { label: { en: 'Global volcanoes', az: 'Dünya vulkanları' }, value: { en: '~75% on Ring of Fire', az: '~75% Odlu halqada' } },
        ],
        view: { lat: 24, lon: 140, dist: 2.35 },
        relief: 2.5,
        layers: { tectonics: true, quakes: true, events: true, landforms: true, clouds: false },
        focus: { kind: 'landform', id: 'mariana' },
      },
      {
        id: 'mid-atlantic',
        title: {
          en: 'Mid-Atlantic Ridge: Birth of New Ocean Floor',
          az: 'Orta Atlantik silsiləsi: yeni okean dibinin yaranması',
        },
        body: {
          en: 'Down the spine of the Atlantic Ocean, the North American and Eurasian plates pull apart at ~2.5 cm per year. Upwelling magma solidifies into fresh basalt crust—and in Iceland, the mid-ocean ridge actually rises above sea level.',
          az: 'Atlantik okeanının ortası boyunca Şimali Amerika və Avrasiya lövhələri ildə ~2,5 sm bir-birindən uzaqlaşır. Qalxan maqma yeni bazalt qabığı yaradır — İslandiyada isə bu sualtı silsilə dəniz səviyyəsindən yuxarı çıxır.',
        },
        takeaway: {
          en: 'Divergent boundaries create new oceanic crust and widen ocean basins over geologic time.',
          az: 'Ayrılma (divergent) sərhədləri yeni okean qabığı yaradır və okean hövzələrini genişləndirir.',
        },
        facts: [
          { label: { en: 'Spreading rate', az: 'Ayrılma sürəti' }, value: { en: '~2.5 cm / year', az: '~2,5 sm / il' } },
          { label: { en: 'Surface window', az: 'Quru çıxışı' }, value: { en: 'Iceland rift', az: 'İslandiya rifti' } },
        ],
        view: { lat: 54, lon: -26, dist: 2.35 },
        relief: 2.2,
        layers: { tectonics: true, quakes: true, clouds: false },
        beacon: { lat: 64.25, lon: -21.12, label: { en: 'Iceland Rift Valley', az: 'İslandiya rift dərəsi' }, color: '#ffab5e' },
      },
      {
        id: 'himalaya-collision',
        title: {
          en: 'Continental Collision: Rise of the Himalayas',
          az: 'Materik toqquşması: Himalay dağlarının yüksəlişi',
        },
        body: {
          en: 'When two buoyant continental plates collide—India driving northward into Eurasia—neither easily subducts. Instead, crust crumples and thickens to ~70 km, pushing up the Tibetan Plateau and Mount Everest (8,849 m), which still rises millimetres every year.',
          az: 'İki yüngül materik lövhəsi — Hindistan və Avrasiya — toqquşduqda heç biri asanlıqla batmır. Əvəzində Yer qabığı qırışaraq ~70 km qalınlaşır, Tibet yaylasını və bu gün də yüksələn Everest zirvəsini (8 849 m) qaldırır.',
        },
        takeaway: {
          en: 'Folded young mountain belts mark active continental collisions.',
          az: 'Cavan qırışıq dağ sistemləri aktiv materik toqquşma zonalarının izidir.',
        },
        facts: [
          { label: { en: 'Mount Everest', az: 'Everest zirvəsi' }, value: { en: '8,849 m', az: '8 849 m' } },
          { label: { en: 'India drift', az: 'Hindistanın sürəti' }, value: { en: '~4–5 cm / yr N', az: 'İldə ~4–5 sm Şm' } },
        ],
        view: { lat: 28.5, lon: 86.5, dist: 1.55, hdg: 348 },
        relief: 4.5,
        layers: { tectonics: true, quakes: true, landforms: true, clouds: false },
        focus: { kind: 'landform', id: 'everest' },
      },
      {
        id: 'alpine-caucasus',
        title: {
          en: 'Alpine–Himalayan Belt & Caucasus Seismicity',
          az: 'Alp–Himalay qurşağı və Qafqazın seysmikliyi',
        },
        body: {
          en: 'Further west along the same collision belt, the Arabian Plate pushes northward into Eurasia, squeezing Anatolia westward along the North Anatolian Fault and uplifting the Greater and Lesser Caucasus—explaining the region’s steep 3D relief and earthquake risk.',
          az: 'Eyni qurşağın qərbində Ərəbistan lövhəsi şimala doğru Avrasiyanı sıxır: Anadolu Şimali Anadolu qırılması boyunca qərbə sürüşür, Böyük və Kiçik Qafqaz dağları isə yüksəlməyə davam edir. Regionun yüksək seysmikliyi məhz bu sıxılmadan irəli gəlir.',
        },
        takeaway: {
          en: 'The Caucasus sits inside the active Alpine–Himalayan tectonic belt where mountain-building is still underway.',
          az: 'Qafqaz dağəmələgəlmə prosesinin hələ də davam etdiyi aktiv Alp–Himalay seysmik qurşağında yerləşir.',
        },
        facts: [
          { label: { en: 'Driving plate', az: 'Təzyiq edən lövhə' }, value: { en: 'Arabian → Eurasian', az: 'Ərəbistan → Avrasiya' } },
          { label: { en: 'Highest peaks', az: 'Ən uca zirvələr' }, value: { en: 'Elbrus 5,642 m · Bazardüzü 4,466 m', az: 'Elbrus 5 642 m · Bazardüzü 4 466 m' } },
        ],
        view: { lat: 40.8, lon: 44.5, dist: 1.68 },
        relief: 4.2,
        layers: { tectonics: true, quakes: true, landforms: true, clouds: false },
        focus: { kind: 'landform', id: 'greatercaucasus' },
      },
    ],
  },

  // ============================================================================
  // 3. Climate Zones, Winds & Ocean Currents
  // ============================================================================
  {
    id: 'climate-oceans',
    domain: 'earth',
    accent: '#4fa8ff',
    minutes: 7,
    grade: { en: 'Grades 8–10', az: '8–10-cu sinif' },
    curriculum: { en: 'Climatology & Oceans', az: 'İqlimşünaslıq və okeanlar' },
    quizCategory: 'climate-biomes',
    title: {
      en: 'Climate Zones, Winds & Ocean Currents',
      az: 'İqlim qurşaqları, küləklər və okean cərəyanları',
    },
    subtitle: {
      en: 'Climatology, Atmosphere & Biogeography',
      az: 'İqlimşünaslıq, atmosfer və biyocoğrafiya',
    },
    summary: {
      en: 'Connect the dots between Köppen–Geiger climate belts, 3D Hadley–Ferrel–Polar cells, seasonal Asian monsoons, warm/cold ocean currents, and terrestrial biomes.',
      az: 'Köppen–Geyger iqlim qurşaqları, 3D Hedli–Ferrel–Qütb dövranı, mövsümi musonlar, isti-soyuq okean cərəyanları və təbii zonalar arasındakı əlaqəni kəşf edin.',
    },
    tags: [
      { en: 'Köppen-Geiger', az: 'Köppen-Geyger' },
      { en: '3D Winds', az: '3D küləklər' },
      { en: 'Ocean Currents', az: 'Okean cərəyanları' },
    ],
    stops: [
      {
        id: 'koppen-belts',
        title: {
          en: 'Köppen–Geiger Climate Belts (Equatorial to Polar)',
          az: 'Köppen–Geyger iqlim qurşaqları (Ekvatordan qütbə)',
        },
        body: {
          en: 'Solar heating decreases from the Equator to the poles, organizing Earth into five main Köppen climate groups: A (Tropical blues), B (Arid reds/oranges near ±30°), C (Temperate greens), D (Continental cyans/purples), and E (Polar & Alpine greys).',
          az: 'Günəş istiliyi Ekvatordan qütblərə doğru azaldıqca Yer beş əsas Köppen qrupuna bölünür: A (Tropik mavi), B (±30° ətrafı quru qırmızı/narıncı), C (Mülayim-isti yaşıl), D (Kontinental firuzəyi/bənövşəyi) və E (Qütb/Alp boz).',
        },
        takeaway: {
          en: 'Latitude sets the broad temperature belt, while oceans, winds, and mountains carve the regional details.',
          az: 'Coğrafi enlik əsas istilik qurşağını, okeanlar, küləklər və dağlar isə regional iqlim müxtəlifliyini müəyyənləşdirir.',
        },
        facts: [
          { label: { en: 'Dataset', az: 'Məlumat bazası' }, value: { en: 'Beck et al. (2023) · 30 classes', az: 'Beck və b. (2023) · 30 sinif' } },
          { label: { en: 'Climate groups', az: 'Əsas qruplar' }, value: { en: 'A · B · C · D · E', az: 'A · B · C · D · E' } },
        ],
        view: { lat: 24, lon: 22, dist: 3.15 },
        relief: 1.5,
        layers: { koppen: true, clouds: false },
        focus: { kind: 'koppenFilter', group: null, classId: null },
      },
      {
        id: 'hadley-deserts',
        title: {
          en: 'Hadley Cells, Trade Winds & the 30° Desert Belt',
          az: 'Hedli hüceyrələri, passatlar və 30° səhra qurşağı',
        },
        body: {
          en: 'Intense equatorial heat forces moist air upward (ITCZ), dumping rainforest rains. That dry air then moves poleward aloft and sinks near 30°N and 30°S, warming as it compresses—explaining why the Sahara, Arabian, and Australian deserts all line up around 20°–30° latitude.',
          az: 'Ekvatorda güclü qızan rütubətli hava yuxarı qalxaraq leysan yağışları yağdırır. Qurumuş hava hündürlükdə qütblərə doğru gedib 30° enliklər ətrafında enir və qızır — Böyük Səhra, Ərəbistan və Avstraliya səhralarının məhz bu zolaqda yerləşməsinin səbəbi budur.',
        },
        takeaway: {
          en: 'Rising air brings clouds and rain (0°, 60°); sinking air creates clear skies and deserts (±30°).',
          az: 'Qalxan hava bulud və yağıntı (0°, 60°), enən hava isə aydın səma və quraqlıq (±30°) yaradır.',
        },
        facts: [
          { label: { en: 'Hadley cell span', az: 'Hedli hüceyrəsi' }, value: { en: '0° – 30° N/S', az: '0° – 30° Şm/C' } },
          { label: { en: 'Surface flow', az: 'Səth küləyi' }, value: { en: 'NE & SE Trade Winds', az: 'Şm-Şq və C-Şq passatları' } },
        ],
        view: { lat: 20, lon: 26, dist: 2.95 },
        relief: 1.5,
        layers: { koppen: true, winds: true, windMonth: 4, windCells: true, windPressure: true, clouds: false },
      },
      {
        id: 'asian-monsoon',
        title: {
          en: 'July Asian Monsoon: Seasonal Wind Reversal',
          az: 'İyul Asiya musonu: küləklərin mövsümi dönüşü',
        },
        body: {
          en: 'In July, the Eurasian landmass heats far faster than the Indian Ocean, creating a deep low-pressure pull. Moisture-laden southwest monsoon winds surge onshore across India and Southeast Asia, delivering up to 80% of annual rainfall in a few months.',
          az: 'İyulda Avrasiya qurusu Hind okeanından daha tez qızır və dərin alçaq təzyiq sahəsi yaranır. Rütubətlə dolu cənub-qərb muson küləkləri okeandan quruya doğru əsərək Hindistan və Cənub-Şərqi Asiyaya illik yağıntının 80%-dək hissəsini gətirir.',
        },
        takeaway: {
          en: 'Monsoons reverse twice a year: wet ocean-to-land winds in summer, dry land-to-ocean winds in winter.',
          az: 'Musonlar ildə iki dəfə istiqamət dəyişir: yayda okeandan quruya (rütubətli), qışda qurudan okeana (quru).',
        },
        facts: [
          { label: { en: 'Peak wet season', az: 'Ən rütubətli dövr' }, value: { en: 'June – September', az: 'İyun – Sentyabr' } },
          { label: { en: 'Population fed', az: 'Təsir zonası' }, value: { en: '> 2 billion people', az: '> 2 milyard əhali' } },
        ],
        view: { lat: 18, lon: 84, dist: 2.45 },
        relief: 2.0,
        layers: { koppen: true, winds: true, windMonth: 7, windMonsoons: true, windPressure: true, clouds: false },
      },
      {
        id: 'gulf-stream',
        title: {
          en: 'Gulf Stream & North Atlantic Drift: Europe’s Heater',
          az: 'Qolfstrim və Şimali Atlantik cərəyanı: Avropanın qızdırıcısı',
        },
        body: {
          en: 'Warm tropical water flows swiftly up the US coast as the Gulf Stream and crosses toward Northern Europe. Combined with westerly winds, it keeps London, Bergen, and Reykjavik 8–12 °C warmer in winter than Labrador at the exact same latitude.',
          az: 'İsti tropik sular Qolfstrim cərəyanı ilə ABŞ sahillərindən Şimali Avropaya doğru axır. Qərb küləkləri ilə birlikdə London, Bergen və Reykyavikin qışını eyni enlikdəki Labrador sahillərindən 8–12 °C daha mülayim saxlayır.',
        },
        takeaway: {
          en: 'Warm ocean currents carry tropical heat poleward and moderate coastal winters.',
          az: 'İsti okean cərəyanları tropik istiliyi yüksək enliklərə daşıyır və sahil qışlarını yumşaldır.',
        },
        facts: [
          { label: { en: 'Current type', az: 'Cərəyan tipi' }, value: { en: 'Warm western boundary', az: 'İsti okean cərəyanı' } },
          { label: { en: 'Winter warming', az: 'Qış istiləşməsi' }, value: { en: '+8 to +12 °C vs Canada', az: 'Kanadadan +8..+12 °C isti' } },
        ],
        view: { lat: 46, lon: -32, dist: 2.65 },
        relief: 1.4,
        layers: { currents: true, koppen: true, clouds: false },
        focus: { kind: 'current', id: 'gulfstream' },
      },
      {
        id: 'humboldt-atacama',
        title: {
          en: 'Humboldt Cold Current & the Atacama Desert',
          az: 'Humboldt soyuq cərəyanı və Atakama səhrası',
        },
        body: {
          en: 'Along South America’s Pacific coast, the cold Humboldt (Peru) Current brings frigid Antarctic water northward. Cold surface water chills the air above, suppressing evaporation and rain clouds—turning Chile’s coastal Atacama into the driest non-polar desert on Earth.',
          az: 'Cənubi Amerikanın Sakit okean sahili boyunca soyuq Humboldt (Peru) cərəyanı Antarktika sularını şimala daşıyır. Soyuq səth havanı soyudub buxarlanmanı azaldır — nəticədə Çili sahilində Yer kürəsinin ən quraq qeyri-qütb səhrası olan Atakama yaranır.',
        },
        takeaway: {
          en: 'Cold currents stabilize coastal air and create coastal deserts (Atacama, Namib, Baja California).',
          az: 'Soyuq cərəyanlar sahil havasını sabitləşdirir və sahil səhraları (Atakama, Namib) yaradır.',
        },
        facts: [
          { label: { en: 'Current type', az: 'Cərəyan tipi' }, value: { en: 'Cold upwelling', az: 'Soyuq qalxan axın' } },
          { label: { en: 'Atacama rainfall', az: 'Atakama yağıntısı' }, value: { en: '< 15 mm / yr (parts)', az: '< 15 mm / il (bəzi yerlər)' } },
        ],
        view: { lat: -22, lon: -74, dist: 2.35 },
        relief: 2.4,
        layers: { currents: true, landforms: true, clouds: false },
        focus: { kind: 'current', id: 'humboldt' },
      },
      {
        id: 'biomes-overview',
        title: {
          en: 'Natural Zones (Biomes): Climate Written in Life',
          az: 'Təbii zonalar (Biomlar): iqlimin canlı xəritəsi',
        },
        body: {
          en: 'Switch to the RESOLVE 2017 Biomes map: every climate belt nurtures a distinct ecosystem of soil, plants, and wildlife—from Equatorial rainforests (lateritic soils) to Eurasian steppes (fertile black chernozem) and Earth’s largest land biome, the Boreal Taiga.',
          az: 'RESOLVE 2017 Biomlar xəritəsinə baxın: hər iqlim qurşağı özünəməxsus torpaq, flora və fauna formalaşdırır — ekvatorial meşələrdən (laterit torpaq) Avrasiya çöllərinə (məhsuldar qara torpaq) və Yer kürəsinin ən böyük quru biomu olan Tayqaya qədər.',
        },
        takeaway: {
          en: 'Biomes follow latitudinal zonation on plains and altitudinal zonation up tall mountain ranges.',
          az: 'Biomlar düzənliklərdə enlik zonallığına, yüksək dağlarda isə şaquli yüksəklik qurşaqlığına tabe olur.',
        },
        facts: [
          { label: { en: 'Largest land biome', az: 'Ən böyük quru biomu' }, value: { en: 'Taiga (Boreal forest)', az: 'Tayqa (Boreal meşə)' } },
          { label: { en: 'Richest biodiversity', az: 'Ən zəngin biomüxtəliflik' }, value: { en: 'Tropical rainforest', az: 'Ekvatorial yağış meşəsi' } },
        ],
        view: { lat: 46, lon: 55, dist: 3.0 },
        relief: 1.6,
        layers: { biomes: true, clouds: false },
      },
    ],
  },

  // ============================================================================
  // 4. World Rivers, Great Lakes & Landforms
  // ============================================================================
  {
    id: 'rivers-landforms',
    domain: 'earth',
    accent: '#5ec8ff',
    minutes: 6,
    grade: { en: 'Grades 6–8', az: '6–8-ci sinif' },
    curriculum: { en: 'Hydrology & Relief', az: 'Hidrologiya və relyef' },
    quizCategory: 'mountains-rivers',
    title: {
      en: 'World Rivers, Great Lakes & Landforms',
      az: 'Dünya çayları, gölləri və yer formaları',
    },
    subtitle: {
      en: 'Physical Geography & Hydrology Atlas',
      az: 'Fiziki coğrafiya və hidrologiya atlası',
    },
    summary: {
      en: 'Fly over Earth’s longest rivers, deepest tectonic lakes, towering plateaus, and dramatic trench-to-peak elevation profiles on real ETOPO 2022 relief.',
      az: 'Real ETOPO 2022 relyefi üzərində dünyanın ən uzun çaylarını, ən dərin tektonik göllərini, uca yaylalarını və kəskin hündürlük profillərini kəşf edin.',
    },
    tags: [
      { en: '33 Rivers', az: '33 çay' },
      { en: '19 Lakes', az: '19 göl' },
      { en: 'ETOPO Relief', az: 'ETOPO relyef' },
    ],
    stops: [
      {
        id: 'nile-sahara',
        title: {
          en: 'The Nile: A 6,650 km Lifeline Across the Sahara',
          az: 'Nil çayı: Böyük Səhradan keçən 6 650 km-lik həyat xətti',
        },
        body: {
          en: 'Fed by Lake Victoria (White Nile) and the Ethiopian Highlands (Blue Nile), the Nile flows northward across the hyper-arid Sahara into the Mediterranean Sea—sustaining one of humanity’s oldest civilizations along a green ribbon of fertile silt.',
          az: 'Viktoriya gölündən (Ağ Nil) və Efiopiya yaylasından (Mavi Nil) qidalanan Nil şimala doğru Böyük Səhranı yararaq Aralıq dənizinə tökülür və bərəkətli allüvial vadisi ilə qədim sivilizasiyaya həyat verib.',
        },
        takeaway: {
          en: 'Exotic rivers originate in humid highlands and carry water right through desert basins.',
          az: 'Tranzit çaylar rütubətli dağlıq ərazilərdə başlayaraq quraq səhralardan keçib axır.',
        },
        facts: [
          { label: { en: 'Length', az: 'Uzunluğu' }, value: { en: '~6,650 km', az: '~6 650 km' } },
          { label: { en: 'Mouth', az: 'Mənsəbi' }, value: { en: 'Mediterranean Sea', az: 'Aralıq dənizi' } },
        ],
        view: { lat: 21, lon: 31, dist: 2.35 },
        relief: 1.8,
        layers: { hydro: true, landforms: true, clouds: false },
        focus: { kind: 'river', id: 'nile' },
      },
      {
        id: 'amazon-basin',
        title: {
          en: 'Amazon River: Earth’s Mightiest Water Discharge',
          az: 'Amazon çayı: Yer kürəsinin ən bolsulu çay sistemi',
        },
        body: {
          en: 'Rising high in the Peruvian Andes and flowing east across the equatorial rainforest lowland, the Amazon discharges ~209,000 m³/s into the Atlantic Ocean—roughly one-fifth of all river freshwater entering Earth’s oceans.',
          az: 'Peru Andlarından başlayıb ekvatorial düzənliklə şərqə axan Amazon çayı Atlantik okeanına saniyədə ~209 000 m³ su tökür — bu, dünya okeanına axan bütün çay sularının təxminən beşdə biridir.',
        },
        takeaway: {
          en: 'The Amazon drains ~7 million km² under daily equatorial rain, giving it unmatched discharge.',
          az: 'Amazon ~7 milyon km² hövzədən ilboyu ekvatorial yağış sularını toplayır və sululuğuna görə dünyada birincidir.',
        },
        facts: [
          { label: { en: 'Mean discharge', az: 'Orta su sərfi' }, value: { en: '~209,000 m³/s', az: '~209 000 m³/s' } },
          { label: { en: 'Basin area', az: 'Hövzə sahəsi' }, value: { en: '~7.0 million km²', az: '~7,0 mln km²' } },
        ],
        view: { lat: -5, lon: -62, dist: 2.45 },
        relief: 2.0,
        layers: { hydro: true, landforms: true, clouds: false },
        focus: { kind: 'river', id: 'amazon' },
      },
      {
        id: 'tibet-water-tower',
        title: {
          en: 'Tibetan Plateau: The Water Tower of Asia',
          az: 'Tibet yaylası: Asiyanın su qülləsi',
        },
        body: {
          en: 'Averaging over 4,500 m elevation, the Tibetan Plateau and Himalayan glaciers store vast snow and ice reserves. From this single high roof radiate the Yangtze, Yellow River, Mekong, Ganges, and Indus—water sources for billions of people.',
          az: 'Orta hündürlüyü 4 500 m-dən yuxarı olan Tibet yaylası və Himalay buzlaqları nəhəng şirin su ehtiyatı saxlayır. Yantszı, Huanxe, Mekonq, Qanq və Hind çayları məhz bu yüksək mənbədən başlayır.',
        },
        takeaway: {
          en: 'High mountain plateaus act as continental water towers feeding major downstream river plains.',
          az: 'Yüksək dağ yaylaları qitələrin əsas su qülləsi rolunu oynayır və aşağı düzənlikləri qidalandırır.',
        },
        facts: [
          { label: { en: 'Mean elevation', az: 'Orta hündürlük' }, value: { en: '~4,500 m', az: '~4 500 m' } },
          { label: { en: 'Yangtze length', az: 'Yantszı uzunluğu' }, value: { en: '6,300 km (Asia #1)', az: '6 300 km (Asiya #1)' } },
        ],
        view: { lat: 31, lon: 93, dist: 2.25 },
        relief: 4.5,
        layers: { hydro: true, landforms: true, clouds: false },
        focus: { kind: 'landform', id: 'tibet' },
      },
      {
        id: 'baikal-rift',
        title: {
          en: 'Lake Baikal: World’s Deepest Freshwater Lake',
          az: 'Baykal gölü: Dünyanın ən dərin şirin su gölü',
        },
        body: {
          en: 'Carved inside an active continental rift zone in Siberia, Lake Baikal plunges 1,642 m deep—holding roughly 20% of Earth’s unfrozen surface freshwater (23,615 km³), more than all five North American Great Lakes combined.',
          az: 'Sibirdə aktiv materik rift zonasında yerləşən Baykal gölü 1 642 m dərinliyə çatır və Yer kürəsinin donmamış səth şirin sularının təxminən 20%-ni (23 615 km³) özündə saxlayır.',
        },
        takeaway: {
          en: 'Tectonic rift lakes (Baikal, Tanganyika) are narrow, ancient, and extraordinarily deep.',
          az: 'Tektonik rift gölləri (Baykal, Tanqanika) uzunsov, qədim və son dərəcə dərin olur.',
        },
        facts: [
          { label: { en: 'Max depth', az: 'Maks. dərinlik' }, value: { en: '1,642 m (#1)', az: '1 642 m (#1)' } },
          { label: { en: 'Water volume', az: 'Su həcmi' }, value: { en: '23,615 km³', az: '23 615 km³' } },
        ],
        view: { lat: 53.5, lon: 108.2, dist: 1.75 },
        relief: 2.8,
        layers: { hydro: true, landforms: true, clouds: false },
        focus: { kind: 'lake', id: 'baikal' },
      },
      {
        id: 'andes-profile',
        title: {
          en: 'Trench to Peak: Andes Elevation Cross-Section',
          az: 'Novdan zirvəyə: And dağlarının hündürlük profili',
        },
        body: {
          en: 'Here the Nazca oceanic plate dives under South America. Within just a few hundred kilometres, Earth’s surface leaps from the deep Peru–Chile Trench (about −5,900 m on this section, −8,065 m at its deepest off northern Chile) up to Mount Aconcagua (6,961 m), then drops onto the Argentine Pampas. The ETOPO profile below shows it live; its 1′ grid cells average the summit, so the curve tops out lower than the surveyed height on the pin.',
          az: 'Burada Naska okean lövhəsi Cənubi Amerikanın altına batır. Cəmi bir neçə yüz kilometr məsafədə relyef dərin Peru–Çili novundan (bu kəsikdə təxminən −5 900 m, ən dərin yerində, Şimali Çili yaxınlığında −8 065 m) Akonkaqua zirvəsinə (6 961 m) yüksəlir, sonra isə Pampas düzənliyinə enir. Aşağıdakı ETOPO profili bunu canlı göstərir; 1′ şəbəkə xanaları zirvəni ortaladığı üçün əyri pindəki ölçülmüş hündürlükdən aşağıda zirvələnir.',
        },
        takeaway: {
          en: 'Ocean trenches and young coastal mountain chains often sit side by side along subduction margins.',
          az: 'Okean novları və cavan sahil dağ silsilələri subduksiya sərhədlərində yan-yana formalaşır.',
        },
        facts: [
          { label: { en: 'Andes length', az: 'Andların uzunluğu' }, value: { en: '~7,000 km (#1 on land)', az: '~7 000 km (quruda #1)' } },
          { label: { en: 'Aconcagua', az: 'Akonkaqua' }, value: { en: '6,961 m', az: '6 961 m' } },
        ],
        view: { lat: -31.8, lon: -69.6, dist: 1.68 },
        relief: 4.5,
        layers: { landforms: true, measure: true, clouds: false },
        focus: { kind: 'measurePreset', id: 'andes' },
      },
      {
        id: 'danube-europe',
        title: {
          en: 'Volga & Danube: Europe’s Great River Arteries',
          az: 'Volqa və Dunay: Avropanın böyük çay arteriyaları',
        },
        body: {
          en: 'Across the North European and East European Plains, gentle gradients produce wide navigable rivers. The Volga (3,531 km) is Europe’s longest river—draining into the landlocked Caspian Sea—while the Danube crosses 10 countries on its path to the Black Sea.',
          az: 'Şərqi və Mərkəzi Avropa düzənliklərində az meyillilik gəmiçilik üçün əlverişli böyük çaylar yaradır. Avropanın ən uzun çayı olan Volqa (3 531 km) axarsız Xəzər dənizinə, Dunay isə 10 ölkədən keçərək Qara dənizə tökülür.',
        },
        takeaway: {
          en: 'Plain rivers flow slowly with wide meanders and serve as vital inland transport corridors.',
          az: 'Düzənlik çayları sakit axır, geniş dərələr yaradır və mühüm nəqliyyat dəhlizlərinə çevrilir.',
        },
        facts: [
          { label: { en: 'Volga length', az: 'Volqa uzunluğu' }, value: { en: '3,531 km (to Caspian)', az: '3 531 km (Xəzərə)' } },
          { label: { en: 'Danube countries', az: 'Dunay ölkələri' }, value: { en: '10 nations', az: '10 ölkə' } },
        ],
        view: { lat: 49, lon: 34, dist: 2.25 },
        relief: 1.8,
        layers: { hydro: true, landforms: true, clouds: false },
        focus: { kind: 'river', id: 'volga' },
      },
    ],
  },

  // ============================================================================
  // 5. Strategic Straits, Canals & Global Trade
  // ============================================================================
  {
    id: 'trade-chokepoints',
    domain: 'earth',
    accent: '#ff7066',
    minutes: 6,
    grade: { en: 'Grades 9–11', az: '9–11-ci sinif' },
    curriculum: { en: 'Economic Geography', az: 'İqtisadi coğrafiya' },
    quizCategory: 'straits-seas',
    title: {
      en: 'Strategic Straits, Canals & Global Trade',
      az: 'Strateji boğazlar, kanallar və qlobal ticarət',
    },
    subtitle: {
      en: 'Economic & Maritime Geography',
      az: 'İqtisadi və dəniz coğrafiyası',
    },
    summary: {
      en: 'Follow global maritime corridors and inspect the 7 narrow chokepoints—Suez, Hormuz, Malacca, Panama, Bosphorus, Gibraltar, Bab el-Mandeb—plus the Trans-Caspian Middle Corridor.',
      az: 'Qlobal dəniz ticarət dəhlizlərini və dünyanın 7 strateji boğaz-kanalını (Süveyş, Hörmüz, Malakka, Panama, Bosfor, Cəbəllütariq, Babül-Məndəb), eləcə də Orta Dəhlizi araşdırın.',
    },
    tags: [
      { en: '7 Chokepoints', az: '7 darboğaz' },
      { en: 'Sea Routes', az: 'Dəniz yolları' },
      { en: 'Middle Corridor', az: 'Orta Dəhliz' },
    ],
    stops: [
      {
        id: 'maritime-network',
        title: {
          en: 'The Maritime Backbone of World Trade',
          az: 'Dünya ticarətinin dəniz onurğası',
        },
        body: {
          en: 'More than 80% of international merchandise trade by volume travels by ship along concentrated sea lanes. Geography funnels thousands of container ships and tankers through a handful of narrow straits and inter-ocean canals.',
          az: 'Beynəlxalq əmtəə ticarətinin həcm baxımından 80%-dən çoxu dəniz yolları ilə daşınır. Coğrafiya minlərlə konteyner və tanker gəmisini cəmi bir neçə dar boğaz və okeanlararası kanaldan keçməyə məcbur edir.',
        },
        takeaway: {
          en: 'Narrow maritime chokepoints have outsized impact on global supply chains and energy prices.',
          az: 'Dar dəniz darboğazlarında baş verən istənilən ləngimə bütün dünya təchizat zəncirinə təsir göstərir.',
        },
        facts: [
          { label: { en: 'Seaborne trade', az: 'Dəniz ticarəti payı' }, value: { en: '> 80% by volume', az: 'Həcmcə > 80%' } },
          { label: { en: 'Key chokepoints', az: 'Əsas darboğazlar' }, value: { en: '7 primary passages', az: '7 əsas keçid' } },
        ],
        view: { lat: 20, lon: 55, dist: 2.95 },
        relief: 1.4,
        layers: { trade: true, political: true, clouds: false },
      },
      {
        id: 'suez-canal',
        title: {
          en: 'Suez Canal & Bab el-Mandeb: Asia–Europe Shortcut',
          az: 'Süveyş kanalı və Babül-Məndəb: Asiya–Avropa qısa yolu',
        },
        body: {
          en: 'Opened in 1869 across Egypt’s Sinai Isthmus, the 193 km sea-level Suez Canal links the Mediterranean and Red Seas. Together with Bab el-Mandeb at the Red Sea’s southern gate, it cuts ~7,000–9,000 km off the voyage around southern Africa’s Cape of Good Hope.',
          az: '1869-cu ildə açılmış 193 km uzunluqlu Süveyş kanalı Aralıq dənizi ilə Qırmızı dənizi birləşdirir. Qırmızı dənizin cənub qapısı Babül-Məndəblə birlikdə Ümid burnu ətrafından dövrə vurmağa nisbətən yolu ~7 000–9 000 km qısaldır.',
        },
        takeaway: {
          en: 'When Red Sea shipping diverts around Africa, voyages add 10–14 days and higher freight costs.',
          az: 'Gəmilər Qırmızı dəniz əvəzinə Afrikanın cənubundan dövrə vurduqda səfər 10–14 gün uzanır.',
        },
        facts: [
          { label: { en: 'Canal length', az: 'Kanalın uzunluğu' }, value: { en: '193 km (no locks)', az: '193 km (şlüzsüz)' } },
          { label: { en: 'Opened', az: 'Açılış ili' }, value: { en: '1869', az: '1869' } },
        ],
        view: { lat: 26, lon: 35, dist: 1.85 },
        relief: 1.6,
        layers: { trade: true, political: true, clouds: false },
        focus: { kind: 'choke', id: 'suez' },
      },
      {
        id: 'hormuz-strait',
        title: {
          en: 'Strait of Hormuz: World’s Primary Energy Artery',
          az: 'Hörmüz boğazı: Dünyanın əsas enerji arteriyası',
        },
        body: {
          en: 'Lying between Iran and Oman/UAE, the Strait of Hormuz narrows to ~39 km with shipping lanes only ~3 km wide in each direction. Roughly a fifth of global petroleum liquids and a major share of LNG pass through this single gateway.',
          az: 'İran ilə Oman/BƏƏ arasında yerləşən Hörmüz boğazı ~39 km enə qədər daralır, hər istiqamətdə gəmi zolağı isə cəmi ~3 km-dir. Dünya neft ticarətinin təxminən beşdə biri və LNG daşımalarının böyük hissəsi bu boğazdan keçir.',
        },
        takeaway: {
          en: 'Hormuz is the sole sea outlet for Persian Gulf oil and gas exports.',
          az: 'Hörmüz boğazı Fars körfəzi neft və qaz ixracının yeganə dəniz çıxışıdır.',
        },
        facts: [
          { label: { en: 'Minimum width', az: 'Ən dar yeri' }, value: { en: '~39 km', az: '~39 km' } },
          { label: { en: 'Oil transit', az: 'Neft axını' }, value: { en: '~20 Mb/d (EIA)', az: '~20 mln barel/gün (EIA)' } },
        ],
        view: { lat: 26.2, lon: 55.8, dist: 1.62 },
        relief: 1.8,
        layers: { trade: true, political: true, clouds: false },
        focus: { kind: 'choke', id: 'hormuz' },
      },
      {
        id: 'malacca-strait',
        title: {
          en: 'Strait of Malacca: Gateway to East Asia',
          az: 'Malakka boğazı: Şərqi Asiyanın qapısı',
        },
        body: {
          en: 'Squeezed between the Malay Peninsula and Indonesia’s Sumatra, the Strait of Malacca is the shortest sea link between the Indian Ocean and the South China Sea—connecting Middle Eastern energy and European cargo to China, Japan, and South Korea via Singapore.',
          az: 'Malakka yarımadası ilə İndoneziyanın Sumatra adası arasında uzanan Malakka boğazı Hind okeanı ilə Cənubi Çin dənizi arasındakı ən qısa dəniz yoludur — Yaxın Şərq enerjisini və Avropa yüklərini Sinqapur vasitəsilə Çin, Yaponiya və Koreyaya bağlayır.',
        },
        takeaway: {
          en: 'Singapore grew into one of Earth’s busiest container hubs precisely because of its position at Malacca’s exit.',
          az: 'Sinqapurun dünyanın ən işlək limanlarından birinə çevrilməsi məhz Malakka çıxışındakı mövqeyi ilə bağlıdır.',
        },
        facts: [
          { label: { en: 'Connects', az: 'Birləşdirir' }, value: { en: 'Indian Ocean ↔ South China Sea', az: 'Hind okeanı ↔ Cənubi Çin dənizi' } },
          { label: { en: 'Hub port', az: 'Əsas qovşaq' }, value: { en: 'Singapore', az: 'Sinqapur' } },
        ],
        view: { lat: 3.5, lon: 101.2, dist: 1.75 },
        relief: 1.5,
        layers: { trade: true, political: true, cities: true, clouds: false },
        focus: { kind: 'choke', id: 'malacca' },
      },
      {
        id: 'panama-canal',
        title: {
          en: 'Panama Canal: Lifting Ships Across a Continent',
          az: 'Panama kanalı: Gəmiləri qitə üzərindən qaldıran mühəndislik',
        },
        body: {
          en: 'Unlike flat sea-level Suez, the 82 km Panama Canal (opened 1914) uses huge freshwater lock chambers fed by Lake Gatún to lift vessels 26 metres above sea level and lower them into the opposite ocean—saving ~13,000 km around Cape Horn.',
          az: 'Dəniz səviyyəsində olan Süveyşdən fərqli olaraq, 82 km-lik Panama kanalı (1914) Qatun gölünün şirin suyu ilə işləyən şlüzlər vasitəsilə gəmiləri 26 m yuxarı qaldırıb digər okeana endirir — Horn burnu yolunu ~13 000 km qısaldır.',
        },
        takeaway: {
          en: 'Freshwater locks make Panama sensitive to drought—proving climate directly affects global shipping.',
          az: 'Şlüzlər şirin su ilə işlədiyi üçün quraqlıq illərində kanalın buraxılış qabiliyyəti azalır — iqlim ticarətə birbaşa təsir edir.',
        },
        facts: [
          { label: { en: 'Length / Lift', az: 'Uzunluq / Qaldırma' }, value: { en: '82 km · 26 m locks', az: '82 km · 26 m şlüz' } },
          { label: { en: 'Opened', az: 'Açılış ili' }, value: { en: '1914 (expanded 2016)', az: '1914 (genişl. 2016)' } },
        ],
        view: { lat: 9.2, lon: -79.6, dist: 1.72 },
        relief: 1.8,
        layers: { trade: true, political: true, clouds: false },
        focus: { kind: 'choke', id: 'panama' },
      },
      {
        id: 'middle-corridor-bosphorus',
        title: {
          en: 'Middle Corridor & Bosphorus: Bridging Asia and Europe',
          az: 'Orta Dəhliz və Bosfor: Asiya ilə Avropanı birləşdirən körpü',
        },
        body: {
          en: 'Overland-and-sea multimodal corridors complement ocean routes. The Trans-Caspian Middle Corridor runs from China through Kazakhstan across the Caspian Sea (Aktau → Baku/Alat), via Azerbaijan and Georgia (BTK railway) into Türkiye and across the Bosphorus to Europe.',
          az: 'Quru-dəniz multimodal dəhlizləri okean yollarını tamamlayır. Transxəzər Orta Dəhlizi Çindən Qazaxıstan və Xəzər dənizi (Aktau → Bakı/Ələt), Azərbaycan və Gürcüstan (BTQ dəmir yolu) üzərindən Türkiyə və Bosfor vasitəsilə Avropaya çatır.',
        },
        takeaway: {
          en: 'Azerbaijan and Türkiye form the central Caspian–Black Sea–Mediterranean bridge of the Middle Corridor.',
          az: 'Azərbaycan və Türkiyə Orta Dəhlizin Xəzər–Qara dəniz–Aralıq dənizi mərkəzi körpüsünü təşkil edir.',
        },
        facts: [
          { label: { en: 'Caspian hub', az: 'Xəzər qovşağı' }, value: { en: 'Baku–Alat ↔ Aktau', az: 'Bakı–Ələt ↔ Aktau' } },
          { label: { en: 'Bosphorus width', az: 'Bosforun ən dar yeri' }, value: { en: '~0.7 km (narrowest)', az: '~0,7 km (ən dar)' } },
        ],
        view: { lat: 41.2, lon: 48.0, dist: 2.05 },
        relief: 2.2,
        layers: { trade: true, political: true, cities: true, clouds: false },
        focus: { kind: 'corridor', id: 'middle-corridor' },
      },
    ],
  },

  // ============================================================================
  // 6. Geography of Azerbaijan & the Caucasus (Featured)
  // ============================================================================
  {
    id: 'azerbaijan-caucasus',
    domain: 'earth',
    accent: '#6ff0a8',
    featured: true,
    minutes: 8,
    grade: { en: 'Grades 8–9', az: '8–9-cu sinif' },
    curriculum: { en: 'Geography of Azerbaijan', az: 'Azərbaycan coğrafiyası' },
    quizCategory: 'countries',
    title: {
      en: 'Geography of Azerbaijan & the Caucasus',
      az: 'Azərbaycan və Qafqaz coğrafiyası',
    },
    subtitle: {
      en: 'Regional Physical, Climate & Economic Synthesis',
      az: 'Fiziki, iqlim və iqtisadi coğrafiya icmalı',
    },
    summary: {
      en: 'An interactive classroom tour of Azerbaijan and the Caucasus: borders and neighbours, the Caspian Sea, Greater & Lesser Caucasus, Kura–Aras Lowland, remarkable climate diversity, and strategic corridors.',
      az: 'Azərbaycan və Qafqaz üzrə interaktiv dərs turu: sərhədlər və qonşular, Xəzər dənizi, Böyük və Kiçik Qafqaz, Kür–Araz ovalığı, 9 iqlim tipi və strateji dəhlizlər.',
    },
    tags: [
      { en: 'Azerbaijan', az: 'Azərbaycan' },
      { en: 'Caspian & Caucasus', az: 'Xəzər və Qafqaz' },
      { en: '9 Climate Types', az: '9 iqlim tipi' },
    ],
    stops: [
      {
        id: 'az-location',
        title: {
          en: 'Azerbaijan: Crossroads of Europe & Western Asia',
          az: 'Azərbaycan: Avropa və Qərbi Asiyanın qovşağı',
        },
        body: {
          en: 'Covering 86,600 km² on the western shore of the Caspian Sea, Azerbaijan sits at the historic meeting point of Eastern Europe and Western Asia. It shares land borders with five neighbours—Russia, Georgia, Armenia, Iran, and Türkiye (via Nakhchivan)—plus maritime boundaries across the Caspian.',
          az: 'Xəzər dənizinin qərb sahilində 86 600 km² ərazini əhatə edən Azərbaycan Şərqi Avropa ilə Qərbi Asiyanın qovşağında yerləşir. Beş ölkə ilə quru sərhədi var — Rusiya, Gürcüstan, Ermənistan, İran və Türkiyə (Naxçıvan vasitəsilə) — həmçinin Xəzərdə dəniz qonşuları mövcuddur.',
        },
        takeaway: {
          en: 'Despite being landlocked from the open ocean, the Caspian and Caucasus give Azerbaijan a pivotal Eurasian position.',
          az: 'Açıq dünya okeanına birbaşa çıxışı olmasa da, Xəzər və Qafqaz mövqeyi Azərbaycana mühüm Avrasiya rolu qazandırır.',
        },
        facts: [
          { label: { en: 'Area', az: 'Sahəsi' }, value: { en: '86,600 km²', az: '86 600 km²' } },
          { label: { en: 'Capital', az: 'Paytaxt' }, value: { en: 'Baku (40.4°N, 49.9°E)', az: 'Bakı (40,4° Şm, 49,9° Şq)' } },
          { label: { en: 'Land neighbours', az: 'Quru qonşuları' }, value: { en: '5 (RU, GE, AM, IR, TR)', az: '5 (RU, GE, AM, IR, TR)' } },
        ],
        view: { lat: 40.3, lon: 47.6, dist: 1.48 },
        relief: 2.8,
        layers: { political: true, cities: true, clouds: false },
        focus: { kind: 'country', a3: 'AZE' },
      },
      {
        id: 'caspian-sea',
        title: {
          en: 'The Caspian Sea: Earth’s Largest Enclosed Basin',
          az: 'Xəzər dənizi: Yer kürəsinin ən böyük qapalı su hövzəsi',
        },
        body: {
          en: 'At ~371,000 km², the Caspian is the largest enclosed inland body of water on Earth—geologically a remnant of the ancient Paratethys Ocean. Its surface sits ~28 metres below global sea level, deepening to 1,025 m in the South Caspian basin off Azerbaijan’s coast.',
          az: 'Təxminən 371 000 km² sahəsi ilə Xəzər Yer kürəsinin ən böyük qapalı su hövzəsidir — geoloji cəhətdən qədim Paratetis okeanının qalığıdır. Səviyyəsi dünya okeanından ~28 m aşağıdır, cənub çökəkliyində isə dərinlik 1 025 m-ə çatır.',
        },
        takeaway: {
          en: 'Fed mostly by the Volga (~80%) and the Kura, the Caspian loses water solely through evaporation.',
          az: 'Əsasən Volqa (~80%) və Kür çayları ilə qidalanan Xəzərdən su yalnız buxarlanma yolu ilə çıxır.',
        },
        facts: [
          { label: { en: 'Surface area', az: 'Sahəsi' }, value: { en: '~371,000 km² (#1)', az: '~371 000 km² (#1)' } },
          { label: { en: 'Water level', az: 'Səviyyəsi' }, value: { en: '≈ −28 m below ocean', az: '≈ −28 m (okeandan aşağı)' } },
          { label: { en: 'Max depth', az: 'Maks. dərinlik' }, value: { en: '1,025 m (South basin)', az: '1 025 m (Cənub çökəkliyi)' } },
        ],
        view: { lat: 41.2, lon: 51.0, dist: 1.72 },
        relief: 2.5,
        layers: { hydro: true, landforms: true, cities: true, clouds: false },
        focus: { kind: 'lake', id: 'caspian' },
      },
      {
        id: 'greater-caucasus',
        title: {
          en: 'Greater Caucasus & Mount Bazardüzü (4,466 m)',
          az: 'Böyük Qafqaz və Bazardüzü zirvəsi (4 466 m)',
        },
        body: {
          en: 'Stretching ~1,200 km from the Black Sea to the Absheron Peninsula, the Greater Caucasus forms a dramatic alpine wall along northern Azerbaijan. Mount Bazardüzü (4,466 m), Shahdag (4,243 m), and Tufandag (4,191 m) shield the country from harsh Arctic air masses. The profile below runs from the Caspian (−28 m) to Elbrus (5,642 m); pins give the surveyed summit heights, while the ETOPO curve (1′ grid cells) peaks a few hundred metres lower because each cell averages its slopes.',
          az: 'Qara dənizdən Abşeron yarımadasınadək ~1 200 km uzanan Böyük Qafqaz Azərbaycanın şimalında möhtəşəm dağ səddi yaradır. Bazardüzü (4 466 m), Şahdağ (4 243 m) və Tufandağ (4 191 m) soyuq şimal hava kütlələrinin qarşısını kəsir. Aşağıdakı profil Xəzərdən (−28 m) Elbrusa (5 642 m) qədər uzanır; pinlər zirvələrin ölçülmüş hündürlüyünü göstərir, ETOPO əyrisi (1′ şəbəkə xanaları) isə hər xana yamacları ortaladığı üçün bir neçə yüz metr aşağıda zirvələnir.',
        },
        takeaway: {
          en: 'The Greater Caucasus is both a tectonic young fold mountain barrier and a major climatic divider.',
          az: 'Böyük Qafqaz həm cavan qırışıq dağ sistemi, həm də mühüm iqlim səddidir.',
        },
        facts: [
          { label: { en: 'Highest in Azerbaijan', az: 'Azərbaycanın ən uca zirvəsi' }, value: { en: 'Bazardüzü · 4,466 m', az: 'Bazardüzü · 4 466 m' } },
          { label: { en: 'Highest in Caucasus', az: 'Qafqazın ən uca zirvəsi' }, value: { en: 'Elbrus · 5,642 m', az: 'Elbrus · 5 642 m' } },
        ],
        view: { lat: 41.35, lon: 47.7, dist: 1.24, hdg: 340 },
        relief: 5.5,
        layers: { landforms: true, measure: true, clouds: false },
        focus: { kind: 'measurePreset', id: 'caucasus' },
        beacon: { lat: 41.2206, lon: 47.8583, label: { en: 'Bazardüzü · 4,466 m', az: 'Bazardüzü · 4 466 m' }, color: '#6ff0a8' },
      },
      {
        id: 'lesser-caucasus',
        title: {
          en: 'Lesser Caucasus, Karabakh & Talysh Mountains',
          az: 'Kiçik Qafqaz, Qarabağ yaylası və Talış dağları',
        },
        body: {
          en: 'Framing western and southwestern Azerbaijan stand the Lesser Caucasus ranges—Murovdag (Qamishdag 3,724 m), Shahdag, and the Karabakh volcanic plateau—plus the Zangezur Range bordering Nakhchivan (Gapijig 3,904 m) and the lush Talysh Mountains in the southeast.',
          az: 'Azərbaycanın qərb və cənub-qərbini Kiçik Qafqaz silsilələri — Murovdağ (Qamışdağ 3 724 m), Şahdağ silsiləsi, Qarabağ vulkanik yaylası — həmçinin Naxçıvan boyu Zəngəzur silsiləsi (Qapıcıq 3 904 m) və cənub-şərqdə rütubətli Talış dağları əhatə edir.',
        },
        takeaway: {
          en: 'Nearly 60% of Azerbaijan is mountainous or foothills, surrounding a broad central lowland.',
          az: 'Azərbaycan ərazisinin təxminən 60%-i dağlıq və dağətəyi sahələrdən ibarətdir, mərkəzdə isə geniş ovalıq yerləşir.',
        },
        facts: [
          { label: { en: 'Murovdag highest', az: 'Murovdağ zirvəsi' }, value: { en: 'Qamishdag · 3,724 m', az: 'Qamışdağ · 3 724 m' } },
          { label: { en: 'Zangezur highest', az: 'Zəngəzur zirvəsi' }, value: { en: 'Gapijig · 3,904 m', az: 'Qapıcıq · 3 904 m' } },
        ],
        view: { lat: 40.0, lon: 46.2, dist: 1.32, hdg: 12 },
        relief: 5.0,
        layers: { landforms: true, hydro: true, cities: true, clouds: false },
        focus: { kind: 'landform', id: 'lessercaucasus' },
      },
      {
        id: 'kura-aras',
        title: {
          en: 'Kura–Aras Lowland & River System',
          az: 'Kür–Araz ovalığı və çay sistemi',
        },
        body: {
          en: 'Between the Greater and Lesser Caucasus opens the broad Kura–Aras Lowland, much of which lies below global ocean level down to −28 m near the Caspian. The Kura (1,515 km) and its largest tributary the Aras (1,072 km) meet at Sabirabad and nourish Azerbaijan’s main agricultural plains and Mingachevir Reservoir.',
          az: 'Böyük və Kiçik Qafqaz arasında geniş Kür–Araz ovalığı uzanır; şərq hissəsi dünya okeanı səviyyəsindən aşağıdadır (−28 m-dək). Kür (1 515 km) və onun əsas qolu Araz (1 072 km) Sabirabadda birləşərək ölkənin əsas kənd təsərrüfatı düzənliklərini və Mingəçevir su anbarını qidalandırır.',
        },
        takeaway: {
          en: 'Mountain snowmelt and rivers turn an otherwise semi-arid lowland into productive irrigated farmland.',
          az: 'Dağ qarları və çay suları yarımsəhra iqlimli Kür–Araz ovalığını məhsuldar suvarılan əkinçilik bölgəsinə çevirir.',
        },
        facts: [
          { label: { en: 'Kura length', az: 'Kür çayının uzunluğu' }, value: { en: '1,515 km', az: '1 515 km' } },
          { label: { en: 'Aras length', az: 'Araz çayının uzunluğu' }, value: { en: '1,072 km', az: '1 072 km' } },
          { label: { en: 'Key reservoir', az: 'Əsas su anbarı' }, value: { en: 'Mingachevir', az: 'Mingəçevir' } },
        ],
        view: { lat: 40.25, lon: 47.6, dist: 1.38 },
        relief: 3.4,
        layers: { hydro: true, landforms: true, cities: true, clouds: false },
        focus: { kind: 'river', id: 'kura' },
      },
      {
        id: 'az-climate-diversity',
        title: {
          en: 'Climate Diversity: From Semi-Desert to Subtropical & Alpine',
          az: 'İqlim müxtəlifliyi: yarımsəhradan subtropik və alp qurşağına',
        },
        body: {
          en: 'Thanks to elevation ranging from −28 m to 4,466 m and the Caspian Sea’s influence, Azerbaijan hosts 9 of the world’s 11 classic climate types on a compact territory: dry semi-desert in Kura–Aras and Absheron (BSk), lush humid subtropical rain in Lankaran–Talysh (Csa: humid subtropical with a dry summer, >1,200 mm/yr, relict Hyrcanian forests), and cold alpine tundra (ET) on high Caucasus ridges.',
          az: 'Relyefin −28 m-dən 4 466 m-dək dəyişməsi və Xəzərin təsiri sayəsində kiçik ərazidə dünyanın 11 əsas iqlim tipindən 9-u cəmlənib: Kür–Araz və Abşeronda quru yarımsəhra (BSk), Lənkəran–Talış zonasında rütubətli subtropik (Csa: quru yaylı, >1 200 mm/il, relikt Hirkan meşələri) və uca zirvələrdə soyuq dağ tundrası (ET).',
        },
        takeaway: {
          en: 'In Azerbaijan, driving just 200 km takes you from semi-desert plains to rainforest-like Hyrcanian hills or snowy alpine peaks.',
          az: 'Azərbaycanda cəmi 200 km məsafədə yarımsəhradan rütubətli Hirkan meşələrinə və ya qarlı alp zirvələrinə keçmək mümkündür.',
        },
        facts: [
          { label: { en: 'Lankaran rain', az: 'Lənkəran yağıntısı' }, value: { en: '1,200–1,600 mm/yr', az: '1 200–1 600 mm/il' } },
          { label: { en: 'Absheron / Kura', az: 'Abşeron / Kür–Araz' }, value: { en: '200–300 mm/yr (BSk)', az: '200–300 mm/il (BSk)' } },
          { label: { en: 'Climate types', az: 'İqlim tipləri' }, value: { en: '9 of 11 classic types', az: '11 tipdən 9-u' } },
        ],
        view: { lat: 40.1, lon: 47.7, dist: 1.32 },
        relief: 3.2,
        layers: { koppen: true, cities: true, clouds: false },
        focus: { kind: 'koppenFilter', group: null, classId: null },
        beacon: { lat: 38.75, lon: 48.85, label: { en: 'Lankaran · Subtropical, dry summer (Csa)', az: 'Lənkəran · Subtropik, quru yay (Csa)' }, color: '#6ff0a8' },
      },
      {
        id: 'az-corridor',
        title: {
          en: 'Regional Hub: East–West & North–South Corridors',
          az: 'Regional qovşaq: Şərq–Qərb və Şimal–Cənub dəhlizləri',
        },
        body: {
          en: 'Azerbaijan’s geography makes Baku–Alat a natural crossroads of two transcontinental axes: the East–West Trans-Caspian Middle Corridor (rail & ferry linking Central Asia and China to Georgia, Türkiye, and Europe) and the North–South corridor linking Northern Europe to the Persian Gulf and Indian Ocean.',
          az: 'Coğrafi mövqe Bakı–Ələti iki qitələrarası oxun kəsişməsinə çevirir: Mərkəzi Asiya və Çini Gürcüstan, Türkiyə və Avropaya bağlayan Şərq–Qərb Transxəzər Orta Dəhlizi və Şimali Avropanı Fars körfəzi və Hind okeanına birləşdirən Şimal–Cənub dəhlizi.',
        },
        takeaway: {
          en: 'Physical geography (Caspian port + Kura valley rail gap) directly shapes modern trade and energy corridors.',
          az: 'Fiziki coğrafiya (Xəzər limanı + Kür vadisi dəhlizi) müasir ticarət və enerji marşrutlarını birbaşa formalaşdırır.',
        },
        facts: [
          { label: { en: 'Key port', az: 'Əsas liman' }, value: { en: 'Port of Baku (Alat)', az: 'Bakı limanı (Ələt)' } },
          { label: { en: 'Rail link', az: 'Dəmir yolu' }, value: { en: 'Baku–Tbilisi–Kars (BTK)', az: 'Bakı–Tbilisi–Qars (BTQ)' } },
        ],
        view: { lat: 40.6, lon: 48.5, dist: 1.75 },
        relief: 2.4,
        layers: { trade: true, political: true, cities: true, clouds: false },
        focus: { kind: 'corridor', id: 'middle-corridor' },
      },
    ],
  },
];

export const LESSONS: LessonPack[] = [...EARTH_LESSONS, ...SOLAR_LESSONS];
export { SOLAR_LESSONS };
