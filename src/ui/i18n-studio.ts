/**
 * Bilingual localization (EN / AZ) for the Geography Teacher & Student Studio:
 *  - Top Mode Switcher (Space | Geography | Lessons & Quiz)
 *  - Interactive Lesson Tours (6 curated topics)
 *  - 3D Map Quiz & Practice Mode (5 categories + Mixed)
 *  - Classroom / Projector Readability Controls
 */
import { getLang, type Lang } from './i18n';

export type AppMode = 'space' | 'geo' | 'studio' | 'solar';
export type QuizCategoryId =
  | 'all'
  | 'countries'
  | 'capitals'
  | 'mountains-rivers'
  | 'straits-seas'
  | 'climate-biomes'
  | 'solar-all'
  | 'solar-planets'
  | 'solar-moons'
  | 'solar-concepts';
export type ReadingPace = 'slow' | 'normal' | 'fast';

export interface StudioStrings {
  // Top mode switcher
  modeSwitcherAria: string;
  modes: Record<AppMode, string>;
  modeHints: Record<AppMode, string>;

  // Studio hub
  studioTitle: string;
  studioSubtitle: string;
  tabLessons: string;
  tabQuiz: string;
  projectorBtn: string;
  projectorTitle: string;
  layersPeekBtn: string;
  layersPeekTitle: string;
  lessonsIntro: string;
  domainAll: string;
  domainEarth: string;
  domainSolar: string;
  lessonStepsCount: (n: number) => string;
  lessonMinutes: (m: number) => string;
  lessonStart: string;
  lessonResume: (cur: number, total: number) => string;
  lessonFromStart: string;
  lessonCompletedBadge: string;
  lessonFeaturedBadge: string;
  lessonCheckStart: string;
  lessonCheckTitle: string;
  lessonCheckOf: (cur: number, total: number) => string;
  lessonCheckCompleteTitle: string;
  lessonCheckCompleteScore: (hits: number, total: number, pts: string) => string;
  lessonCheckSkip: string;
  lessonCheckCountTag: (n: number) => string;
  quizSolarLoadError: string;

  // Lesson stage player
  lessonStepOf: (cur: number, total: number) => string;
  lessonPrev: string;
  lessonNext: string;
  lessonFinish: string;
  lessonAutoPlay: string;
  lessonPause: string;
  lessonPaceAria: string;
  lessonPaceLabels: Record<ReadingPace, string>;
  lessonPaceSec: (sec: number) => string;
  lessonShareLink: string;
  lessonLinkCopied: string;
  lessonRefocus: string;
  lessonExit: string;
  lessonTakeaway: string;
  lessonActiveLayers: string;
  lessonCompletedTitle: string;
  lessonCompletedBody: (title: string) => string;
  lessonRestart: string;
  lessonBackToStudio: string;
  lessonTryQuiz: string;
  lessonTrySolarQuiz: string;
  lessonKeyHint: string;

  // Quiz setup
  quizIntro: string;
  quizCategoryLabel: string;
  quizGroupEarth: string;
  quizGroupSolar: string;
  quizCategories: Record<QuizCategoryId, { label: string; desc: string }>;
  quizRoundsLabel: string;
  quizQuestionsUnit: (n: number) => string;
  quizStartBtn: string;
  quizTeacherLinkBtn: string;
  quizTeacherLinkCopied: string;
  quizSeedLabel: string;
  quizNewSeedBtn: string;
  quizImportBtn: string;
  quizImportTitle: string;
  quizImportPlaceholder: string;
  quizImportVerifyBtn: string;
  quizImportDownloadCsv: string;
  quizImportValidCount: (valid: number, invalid: number) => string;
  quizClickSolarPrompt: string;
  quizMcqPrompt: string;
  quizClickedBody: (name: string) => string;
  quizClickedEmpty: string;
  quizCorrectChoice: string;
  quizResultCodeTitle: string;
  quizStudentNameLabel: string;
  quizStudentNamePlaceholder: string;
  quizCopyCodeBtn: string;
  quizCopyCsvBtn: string;
  quizDownloadCsvBtn: string;
  quizCopiedToast: string;
  quizSolarGrades: { s: string; a: string; b: string; c: string };
  quizBestScore: string;
  quizBestStreak: string;
  quizNoRecord: string;
  /** Heading of the records box: they are kept per category AND per round length. */
  quizRecordFor: (category: string, n: number) => string;

  // Active quiz HUD
  quizQuestionOf: (cur: number, total: number) => string;
  quizScoreLabel: string;
  quizStreakLabel: string;
  quizClickGlobePrompt: string;
  quizHintBtn: string;
  /** Cost badge on the hint button, e.g. "−30%" (pct already formatted). */
  quizHintCost: (pct: string) => string;
  quizHintCostTitle: (cost: string) => string;
  quizHintUsedNote: (cost: string) => string;
  /** Feedback line: points taken off for the hint (already formatted). */
  quizHintPenalty: (pts: string) => string;
  /** The round's scoring data could not load. */
  quizDataError: (detail: string) => string;
  quizSkipBtn: string;
  quizNextBtn: string;
  quizFinishBtn: string;
  quizExitBtn: string;
  quizShowBordersLabel: string;

  // Quiz feedback verdicts
  verdictPerfect: string;
  verdictGreat: string;
  verdictClose: string;
  verdictMiss: string;
  verdictSkipped: string;
  quizDistanceExact: string;
  quizDistanceInsideCountry: string;
  quizDistanceInsideArea: string;
  /** Polygon targets: distance from the click to the outline. */
  quizDistanceOutside: (km: string) => string;
  /** Line / point targets: distance from the click to the feature. */
  quizDistanceOff: (km: string) => string;
  quizPointsEarned: (pts: string) => string;
  quizDidYouKnow: string;
  quizSolarDidYouKnow: string;
  quizYourGuess: string;
  quizCorrectSpot: string;
  quizFlyingToAnswer: string;

  // Quiz summary
  quizSummaryTitle: string;
  quizSummaryScore: string;
  quizSummaryAccuracy: string;
  quizSummaryBestStreak: string;
  quizSummaryAvgError: string;
  quizSummaryBreakdown: string;
  quizPlayAgain: string;
  quizChangeCategory: string;
  quizGrades: { s: string; a: string; b: string; c: string };

  // Layer badge names shown inside lesson cards
  layerNames: Record<string, string>;
}

const EN: StudioStrings = {
  modeSwitcherAria: 'Application workspace mode',
  modes: {
    space: 'Space',
    geo: 'Geography',
    studio: 'Lessons & Quiz',
    solar: 'Solar System',
  },
  modeHints: {
    space: 'Satellites, live Earth feeds, Sun, launches & near space',
    geo: 'Cartography, physical relief, climate, biomes, countries & trade',
    studio: 'Guided classroom geography lessons & interactive 3D map quiz',
    solar: 'Leave Earth: the Sun, planets, dwarf planets and major moons in real time, at visual or true scale',
  },

  studioTitle: 'Learning Studio',
  studioSubtitle: 'Interactive 3D Earth & Solar System lessons, 3D quizzes, and shareable classroom links',
  tabLessons: 'Interactive Lessons',
  tabQuiz: '3D Quiz',
  projectorBtn: 'A+ Large',
  projectorTitle: 'Projector / classroom large-text view',
  layersPeekBtn: 'Layers',
  layersPeekTitle: 'Toggle layer rail while in Studio',
  lessonsIntro: 'Pick a Geography or Solar System tour: the camera flies automatically, activates the right 3D layers and time speed, and finishes with concept checks.',
  domainAll: 'All',
  domainEarth: 'Earth & Geography',
  domainSolar: 'Solar System',
  lessonStepsCount: (n) => `${n} stops`,
  lessonMinutes: (m) => `~${m} min`,
  lessonStart: 'Start lesson',
  lessonResume: (cur, total) => `Continue (${cur}/${total})`,
  lessonFromStart: 'Restart',
  lessonCompletedBadge: 'Completed',
  lessonFeaturedBadge: 'Featured',
  lessonCheckStart: 'Start concept check',
  lessonCheckTitle: 'Concept Check',
  lessonCheckOf: (cur, total) => `Check ${cur} / ${total}`,
  lessonCheckCompleteTitle: 'Concept check complete',
  lessonCheckCompleteScore: (hits, total, pts) => `${hits} / ${total} correct · ${pts} pts`,
  lessonCheckSkip: 'Skip check',
  lessonCheckCountTag: (n) => `+${n} MCQ`,
  quizSolarLoadError: 'Solar System 3D view could not initialize',

  lessonStepOf: (cur, total) => `Stop ${cur} of ${total}`,
  lessonPrev: 'Previous',
  lessonNext: 'Next stop',
  lessonFinish: 'Complete lesson',
  lessonAutoPlay: 'Auto-advance',
  lessonPause: 'Pause',
  lessonPaceAria: 'Reading pace for auto-advance',
  lessonPaceLabels: { slow: 'Slow', normal: 'Normal', fast: 'Fast' },
  lessonPaceSec: (sec) => `${sec}s`,
  lessonShareLink: 'Copy link',
  lessonLinkCopied: 'Copied',
  lessonRefocus: 'Re-centre camera',
  lessonExit: 'All lessons',
  lessonTakeaway: 'Key takeaway',
  lessonActiveLayers: 'Active layers',
  lessonCompletedTitle: 'Lesson complete',
  lessonCompletedBody: (title) => `You completed “${title}”. Explore the globe freely, replay any stop, or test your skills in the 3D Map Quiz.`,
  lessonRestart: 'Replay lesson',
  lessonBackToStudio: 'Back to lessons',
  lessonTryQuiz: 'Take 3D Map Quiz',
  lessonTrySolarQuiz: 'Take 3D Solar Quiz',
  lessonKeyHint: 'Keys: ← / → stops · Space play · Esc exit',

  quizIntro: 'Identify real Earth places or Solar System planets, moons, belts, and concepts in 3D — share one classroom seed link so every student gets the exact same questions.',
  quizCategoryLabel: 'Choose category',
  quizGroupEarth: 'Earth & Geography',
  quizGroupSolar: 'Solar System (3D & Concepts)',
  quizCategories: {
    all: { label: 'Mixed Atlas', desc: 'A balanced mix across countries, capitals, landforms, straits & climates' },
    countries: { label: 'Countries', desc: 'Locate nations directly on the 3D globe' },
    capitals: { label: 'Capitals', desc: 'Pinpoint world and regional capital cities' },
    'mountains-rivers': { label: 'Mountains & Rivers', desc: 'Peaks, mountain ranges, major rivers & great lakes' },
    'straits-seas': { label: 'Straits, Canals & Seas', desc: 'Strategic maritime chokepoints, canals & seas' },
    'climate-biomes': { label: 'Climate & Biomes', desc: 'Find signature Köppen zones, deserts, monsoons & biomes' },
    'solar-all': { label: 'Solar System Mix', desc: '3D planets, moons, belts, probes & concept questions together' },
    'solar-planets': { label: 'Planets & Dwarfs (3D)', desc: 'Find the Sun, 8 planets & dwarf planets in the 3D Solar System' },
    'solar-moons': { label: 'Moons, Belts & Probes (3D)', desc: 'Spot Galilean moons, Titan, belts & Voyager 1 in 3D space' },
    'solar-concepts': { label: 'Astronomy Concepts (MCQ)', desc: 'Multiple-choice checks on habitability, Kepler laws, tilts & Voyagers' },
  },
  quizRoundsLabel: 'Round length',
  quizQuestionsUnit: (n) => `${n} questions`,
  quizStartBtn: 'Start 3D Quiz',
  quizTeacherLinkBtn: 'Copy teacher link',
  quizTeacherLinkCopied: 'Teacher link copied',
  quizSeedLabel: 'Class seed',
  quizNewSeedBtn: 'New seed',
  quizImportBtn: 'Collect student codes',
  quizImportTitle: 'Teacher result code verifier & class CSV',
  quizImportPlaceholder: 'Paste student result codes here (one per line, OA1|...)…',
  quizImportVerifyBtn: 'Verify codes',
  quizImportDownloadCsv: 'Download class CSV',
  quizImportValidCount: (v, inv) => `${v} verified${inv ? ` · ${inv} invalid` : ''}`,
  quizClickSolarPrompt: 'Orbit the 3D Solar System and click the target body, moon, belt, or probe',
  quizMcqPrompt: 'Choose the best scientific answer below',
  quizClickedBody: (name) => `You clicked ${name}`,
  quizClickedEmpty: 'Clicked empty space',
  quizCorrectChoice: 'Correct answer',
  quizResultCodeTitle: 'Student result code & CSV',
  quizStudentNameLabel: 'Student name (optional)',
  quizStudentNamePlaceholder: 'e.g. Aysel M.',
  quizCopyCodeBtn: 'Copy result code',
  quizCopyCsvBtn: 'Copy CSV',
  quizDownloadCsvBtn: 'Download CSV',
  quizCopiedToast: 'Copied',
  quizSolarGrades: {
    s: 'Master Astronomer',
    a: 'Skilled Planetary Navigator',
    b: 'Rising Space Explorer',
    c: 'Keep Exploring the Solar System',
  },
  quizBestScore: 'Best score',
  quizBestStreak: 'Best streak',
  quizNoRecord: '—',
  quizRecordFor: (category, n) => `Records · ${category} · ${n} questions`,

  quizQuestionOf: (cur, total) => `Question ${cur} / ${total}`,
  quizScoreLabel: 'Score',
  quizStreakLabel: 'Streak',
  quizClickGlobePrompt: 'Rotate the 3D globe and click to place your pin',
  quizHintBtn: 'Hint',
  quizHintCost: (pct) => `−${pct}%`,
  quizHintCostTitle: (cost) => `Showing the hint costs ${cost.replace('−', '')} of this question’s points`,
  quizHintUsedNote: (cost) => `Hint used: this answer scores ${cost.replace('−', '')} less.`,
  quizHintPenalty: (pts) => `hint −${pts} pts`,
  quizDataError: (detail) => `Scoring data failed to load, so answers cannot be checked. Quit and start again. (${detail})`,
  quizSkipBtn: 'Reveal answer',
  quizNextBtn: 'Next question',
  quizFinishBtn: 'View results',
  quizExitBtn: 'Quit quiz',
  quizShowBordersLabel: 'Borders',

  verdictPerfect: 'Bullseye!',
  verdictGreat: 'Spot on!',
  verdictClose: 'Close!',
  verdictMiss: 'Missed — flying to the location',
  verdictSkipped: 'Answer revealed',
  quizDistanceExact: 'Direct hit!',
  quizDistanceInsideCountry: 'Inside the border',
  quizDistanceInsideArea: 'Inside the outline',
  quizDistanceOutside: (km) => `${km} km outside`,
  quizDistanceOff: (km) => `${km} km away`,
  quizPointsEarned: (pts) => `+${pts} pts`,
  quizDidYouKnow: 'Geography note',
  quizSolarDidYouKnow: 'Astronomy note',
  quizYourGuess: 'Your guess',
  quizCorrectSpot: 'Correct location',
  quizFlyingToAnswer: 'Camera guided to correct spot',

  quizSummaryTitle: 'Quiz Complete',
  quizSummaryScore: 'Total score',
  quizSummaryAccuracy: 'Accuracy',
  quizSummaryBestStreak: 'Best streak',
  quizSummaryAvgError: 'Avg. distance',
  quizSummaryBreakdown: 'Round review — click any place to inspect',
  quizPlayAgain: 'Play again',
  quizChangeCategory: 'Change category',
  quizGrades: {
    s: 'Master Cartographer',
    a: 'Skilled Geographer',
    b: 'Rising Explorer',
    c: 'Keep Exploring the Globe',
  },

  layerNames: {
    graticule: 'Grid',
    timezones: 'Time Zones',
    seasons: '23.5° Seasons',
    measure: 'Elevation Profile',
    tectonics: 'Tectonic Plates',
    quakes: 'Live Quakes',
    events: 'Volcanoes & Storms',
    hydro: 'Rivers & Lakes',
    landforms: 'Landforms',
    currents: 'Ocean Currents',
    interior: 'Earth Interior',
    koppen: 'Köppen Climate',
    biomes: 'Biomes',
    winds: 'Winds & Cells',
    political: 'Countries',
    cities: 'Cities',
    trade: 'Trade & Straits',
    cables: 'Submarine Cables',
    'solar:mainBelt': 'Main Asteroid Belt',
    'solar:trojans': 'Jupiter Trojans',
    'solar:kuiper': 'Kuiper Belt',
    'solar:comets': 'Comets',
    'solar:probes': 'Deep Space Probes',
    'solar:heliosphere': 'Heliopause',
    'solar:habitableZone': 'Habitable Zone',
    'solar:orbits': 'Orbits',
    'solar:cutaway': '3D Interior Cutaway',
    'solar:compare': 'True-Scale Compare',
    'solar:axialAxis': '3D Spin Axis',
    'solar:timeMachine': 'Kepler Orrery',
    'solar:trueScale': '1:1 True Scale',
  },
};

const AZ: StudioStrings = {
  modeSwitcherAria: 'İş rejimi seçimi',
  modes: {
    space: 'Kosmos',
    geo: 'Coğrafiya',
    studio: 'Dərs & Quiz',
    solar: 'Günəş Sistemi',
  },
  modeHints: {
    space: 'Peyklər, canlı Yer axınları, Günəş, buraxılışlar və yaxın kosmos',
    geo: 'Kartoqrafiya, fiziki relyef, iqlim, biomlar, ölkələr və ticarət yolları',
    studio: 'Müəllim və şagirdlər üçün Yer və Günəş Sistemi 3D dərs turları və quiz',
    solar: 'Yerdən çıxın: Günəş, planetlər, cırtdan planetlər və böyük peyklər real zamanda, vizual və ya real miqyasda',
  },

  studioTitle: 'Tədris Studiyası',
  studioSubtitle: 'Müəllim və şagirdlər üçün Yer və Günəş Sistemi 3D dərsləri, quiz və paylaşıla bilən sinif linkləri',
  tabLessons: 'İnteraktiv Dərslər',
  tabQuiz: '3D Quiz',
  projectorBtn: 'A+ Böyük',
  projectorTitle: 'Proyektor / sinif otağı üçün iri şrift rejimi',
  layersPeekBtn: 'Qatlar',
  layersPeekTitle: 'Studiya rejimində qatlar panelini göstər/gizlət',
  lessonsIntro: 'Coğrafiya və ya Günəş Sistemi dərsini seçin: kamera avtomatik uçur, doğru 3D qatları və zaman sürətini açır, sonda anlayış yoxlaması təqdim edir.',
  domainAll: 'Hamısı',
  domainEarth: 'Yer və Coğrafiya',
  domainSolar: 'Günəş Sistemi',
  lessonStepsCount: (n) => `${n} dayanacaq`,
  lessonMinutes: (m) => `~${m} dəq`,
  lessonStart: 'Dərsə başla',
  lessonResume: (cur, total) => `Davam et (${cur}/${total})`,
  lessonFromStart: 'Başdan',
  lessonCompletedBadge: 'Tamamlandı',
  lessonFeaturedBadge: 'Seçilmiş',
  lessonCheckStart: 'Anlayış yoxlamasına başla',
  lessonCheckTitle: 'Dərs sonu anlayış yoxlaması',
  lessonCheckOf: (cur, total) => `Yoxlama ${cur} / ${total}`,
  lessonCheckCompleteTitle: 'Anlayış yoxlaması tamamlandı',
  lessonCheckCompleteScore: (hits, total, pts) => `${hits} / ${total} doğru · ${pts} bal`,
  lessonCheckSkip: 'Yoxlamanı keç',
  lessonCheckCountTag: (n) => `+${n} test`,
  quizSolarLoadError: '3D Günəş Sistemi səhnəsi açıla bilmədi',

  lessonStepOf: (cur, total) => `Dayanacaq ${cur} / ${total}`,
  lessonPrev: 'Əvvəlki',
  lessonNext: 'Növbəti',
  lessonFinish: 'Dərsi tamamla',
  lessonAutoPlay: 'Avto-keçid',
  lessonPause: 'Fasilə',
  lessonPaceAria: 'Avto-keçid üçün oxu sürəti',
  lessonPaceLabels: { slow: 'Yavaş', normal: 'Normal', fast: 'Sürətli' },
  lessonPaceSec: (sec) => `${sec} san`,
  lessonShareLink: 'Linki kopyala',
  lessonLinkCopied: 'Kopyalandı',
  lessonRefocus: 'Kameranı mərkəzlə',
  lessonExit: 'Bütün dərslər',
  lessonTakeaway: 'Əsas nəticə',
  lessonActiveLayers: 'Aktiv qatlar',
  lessonCompletedTitle: 'Dərs tamamlandı',
  lessonCompletedBody: (title) => `“${title}” dərs turunu bitirdiniz. Qlobusu sərbəst araşdıra, dayanacaqlara qayıda və ya 3D Xəritə Quizində biliklərinizi yoxlaya bilərsiniz.`,
  lessonRestart: 'Yenidən izlə',
  lessonBackToStudio: 'Dərslərə qayıt',
  lessonTryQuiz: '3D Xəritə Quizinə keç',
  lessonTrySolarQuiz: '3D Günəş Sistemi Quizinə keç',
  lessonKeyHint: 'Klaviatura: ← / → addımlar · Boşluq avto · Esc çıxış',

  quizIntro: 'Obyektləri 3D Yer kürəsində və ya 3D Günəş Sistemində tapın, anlayış suallarını cavablandırın və müəllim linki ilə bütün sinfə eyni sualları paylaşın.',
  quizCategoryLabel: 'Kateqoriya seçin',
  quizGroupEarth: 'Yer və Coğrafiya',
  quizGroupSolar: 'Günəş Sistemi (3D və Anlayış)',
  quizCategories: {
    all: { label: 'Qarışıq Atlas', desc: 'Ölkələr, paytaxtlar, relyef, boğazlar və iqlimdən qarışıq suallar' },
    countries: { label: 'Ölkələr', desc: 'Dünya ölkələrini birbaşa 3D qlobusda tapın' },
    capitals: { label: 'Paytaxtlar', desc: 'Dünya və region paytaxtlarının yerini dəqiq göstərin' },
    'mountains-rivers': { label: 'Dağlar və Çaylar', desc: 'Zirvələr, dağ sistemləri, böyük çaylar və göllər' },
    'straits-seas': { label: 'Boğazlar, Kanallar və Dənizlər', desc: 'Strateji dəniz boğazları, kanallar və dənizlər' },
    'climate-biomes': { label: 'İqlim və Biomlar', desc: 'Köppen zonaları, səhralar, musonlar və təbii zonalar' },
    'solar-all': { label: 'Günəş Sistemi Qarışıq', desc: '3D planetlər, peyklər, qurşaqlar, aparatlar və anlayış sualları' },
    'solar-planets': { label: 'Planetlər və Cırtdanlar (3D)', desc: 'Günəşi, 8 planeti və cırtdan planetləri 3D fəzada tanıyın' },
    'solar-moons': { label: 'Peyklər, Qurşaqlar və Aparatlar (3D)', desc: 'Qaliley peykləri, Titan, qurşaqlar və Voyager 1-i 3D-də tapın' },
    'solar-concepts': { label: 'Astronomiya Anlayışları (Test)', desc: 'Yaşanabilən zona, Kepler qanunları, ox əyriliyi və Voyager üzrə test' },
  },
  quizRoundsLabel: 'Sual sayı',
  quizQuestionsUnit: (n) => `${n} sual`,
  quizStartBtn: '3D Quizə başla',
  quizTeacherLinkBtn: 'Müəllim linkini kopyala',
  quizTeacherLinkCopied: 'Müəllim linki kopyalandı',
  quizSeedLabel: 'Sinif kodu',
  quizNewSeedBtn: 'Yeni kod',
  quizImportBtn: 'Şagird kodlarını topla',
  quizImportTitle: 'Müəllim nəticə yoxlayıcısı və sinif CSV-si',
  quizImportPlaceholder: 'Şagird nəticə kodlarını bura yapışdırın (hər sətirdə bir kod, OA1|...)…',
  quizImportVerifyBtn: 'Kodları yoxla',
  quizImportDownloadCsv: 'Sinif CSV-sini yüklə',
  quizImportValidCount: (v, inv) => `${v} təsdiqləndi${inv ? ` · ${inv} etibarsız` : ''}`,
  quizClickSolarPrompt: '3D Günəş Sistemini fırladın və hədəf planet, peyk, qurşaq və ya aparatı klikləyin',
  quizMcqPrompt: 'Aşağıdakı variantlardan ən doğru elmi cavabı seçin',
  quizClickedBody: (name) => `Seçdiyiniz: ${name}`,
  quizClickedEmpty: 'Boş fəzaya kliklədiniz',
  quizCorrectChoice: 'Doğru cavab',
  quizResultCodeTitle: 'Şagird nəticə kodu və CSV',
  quizStudentNameLabel: 'Şagirdin adı (istəyə bağlı)',
  quizStudentNamePlaceholder: 'məs. Aysel M.',
  quizCopyCodeBtn: 'Nəticə kodunu kopyala',
  quizCopyCsvBtn: 'CSV kopyala',
  quizDownloadCsvBtn: 'CSV yüklə',
  quizCopiedToast: 'Kopyalandı',
  quizSolarGrades: {
    s: 'Usta Astronom',
    a: 'Bacarıqlı Kosmik Naviqator',
    b: 'İrəliləyən Tədqiqatçı',
    c: 'Günəş Sistemini kəşf etməyə davam et',
  },
  quizBestScore: 'Ən yüksək bal',
  quizBestStreak: 'Ən uzun seriya',
  quizNoRecord: '—',
  quizRecordFor: (category, n) => `Rekordlar · ${category} · ${n} sual`,

  quizQuestionOf: (cur, total) => `Sual ${cur} / ${total}`,
  quizScoreLabel: 'Bal',
  quizStreakLabel: 'Seriya',
  quizClickGlobePrompt: '3D qlobusu fırladın və cavab üçün üzərinə klikləyin',
  quizHintBtn: 'İşarə',
  quizHintCost: (pct) => `−${pct}%`,
  quizHintCostTitle: (cost) => `İşarəyə baxmaq bu sualın balının ${cost.replace('−', '')}-ni aparır`,
  quizHintUsedNote: (cost) => `İşarə istifadə olundu: bu cavabın balı ${cost.replace('−', '')} az olacaq.`,
  quizHintPenalty: (pts) => `işarə −${pts} bal`,
  quizDataError: (detail) => `Qiymətləndirmə məlumatları yüklənmədi, cavablar yoxlana bilmir. Quizdən çıxıb yenidən başlayın. (${detail})`,
  quizSkipBtn: 'Cavabı göstər',
  quizNextBtn: 'Növbəti sual',
  quizFinishBtn: 'Nəticələrə bax',
  quizExitBtn: 'Quizdən çıx',
  quizShowBordersLabel: 'Sərhədlər',

  verdictPerfect: 'Dəqiq nişan!',
  verdictGreat: 'Əla tapdınız!',
  verdictClose: 'Çox yaxın!',
  verdictMiss: 'Səhv — doğru yerə uçuruq',
  verdictSkipped: 'Doğru cavab göstərildi',
  quizDistanceExact: 'Tam dəqiq!',
  quizDistanceInsideCountry: 'Ölkə sərhədi daxilində',
  quizDistanceInsideArea: 'Konturun daxilində',
  quizDistanceOutside: (km) => `${km} km kənarda`,
  quizDistanceOff: (km) => `${km} km məsafə`,
  quizPointsEarned: (pts) => `+${pts} bal`,
  quizDidYouKnow: 'Öyrədici qeyd',
  quizSolarDidYouKnow: 'Astronomiya qeydi',
  quizYourGuess: 'Sizin seçiminiz',
  quizCorrectSpot: 'Doğru məkan',
  quizFlyingToAnswer: 'Kamera doğru məkana yönəldildi',

  quizSummaryTitle: 'Quiz tamamlandı',
  quizSummaryScore: 'Ümumi bal',
  quizSummaryAccuracy: 'Dəqiqlik',
  quizSummaryBestStreak: 'Ən uzun seriya',
  quizSummaryAvgError: 'Orta xəta',
  quizSummaryBreakdown: 'Sual icmalı — baxmaq üçün klikləyin',
  quizPlayAgain: 'Yenidən oyna',
  quizChangeCategory: 'Kateqoriyanı dəyiş',
  quizGrades: {
    s: 'Usta Kartoqraf',
    a: 'Bacarıqlı Coğrafiyaçı',
    b: 'İrəliləyən Kəşfiyyatçı',
    c: 'Qlobusu kəşf etməyə davam et',
  },

  layerNames: {
    graticule: 'Dərəcə toru',
    timezones: 'Saat qurşaqları',
    seasons: '23,5° Fəsillər',
    measure: 'Yüksəklik profili',
    tectonics: 'Tektonik lövhələr',
    quakes: 'Canlı zəlzələlər',
    events: 'Vulkan və qasırğalar',
    hydro: 'Çaylar və göllər',
    landforms: 'Relyef formaları',
    currents: 'Okean cərəyanları',
    interior: 'Yerin daxili quruluşu',
    koppen: 'Köppen iqlimi',
    biomes: 'Biomlar',
    winds: 'Küləklər və hüceyrələr',
    political: 'Siyasi xəritə',
    cities: 'Şəhərlər',
    trade: 'Ticarət və boğazlar',
    cables: 'Sualtı kabellər',
    'solar:mainBelt': 'Əsas Asteroid Qurşağı',
    'solar:trojans': 'Yupiter Troyalıları',
    'solar:kuiper': 'Koyper Qurşağı',
    'solar:comets': 'Kometlər',
    'solar:probes': 'Kosmos aparatları',
    'solar:heliosphere': 'Heliopauza',
    'solar:habitableZone': 'Yaşanabilən zona',
    'solar:orbits': 'Orbitlər',
    'solar:cutaway': '3D Daxili kəsik',
    'solar:compare': 'Real ölçü müqayisəsi',
    'solar:axialAxis': '3D Fırlanma oxu',
    'solar:timeMachine': 'Kepler Orrerisi',
    'solar:trueScale': '1:1 Real miqyas',
  },
};

export function trst(lang: Lang = getLang()): StudioStrings {
  return lang === 'az' ? AZ : EN;
}
