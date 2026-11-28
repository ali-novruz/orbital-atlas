/**
 * Bilingual localization (EN / AZ) for the Geography Teacher & Student Studio:
 *  - Top Mode Switcher (Space | Geography | Lessons & Quiz)
 *  - Interactive Lesson Tours (6 curated topics)
 *  - 3D Map Quiz & Practice Mode (5 categories + Mixed)
 *  - Classroom / Projector Readability Controls
 */
import { getLang, type Lang } from './i18n';

export type AppMode = 'space' | 'geo' | 'studio' | 'solar';
export type QuizCategoryId = 'all' | 'countries' | 'capitals' | 'mountains-rivers' | 'straits-seas' | 'climate-biomes';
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
  lessonStepsCount: (n: number) => string;
  lessonMinutes: (m: number) => string;
  lessonStart: string;
  lessonResume: (cur: number, total: number) => string;
  lessonFromStart: string;
  lessonCompletedBadge: string;
  lessonFeaturedBadge: string;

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
  lessonKeyHint: string;

  // Quiz setup
  quizIntro: string;
  quizCategoryLabel: string;
  quizCategories: Record<QuizCategoryId, { label: string; desc: string }>;
  quizRoundsLabel: string;
  quizQuestionsUnit: (n: number) => string;
  quizStartBtn: string;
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

  studioTitle: 'Geography Studio',
  studioSubtitle: 'Interactive 3D lessons and live globe map challenges for teachers & students',
  tabLessons: 'Interactive Lessons',
  tabQuiz: '3D Map Quiz',
  projectorBtn: 'A+ Large',
  projectorTitle: 'Projector / classroom large-text view',
  layersPeekBtn: 'Layers',
  layersPeekTitle: 'Toggle layer rail while in Studio',
  lessonsIntro: 'Pick a topic: the globe automatically activates the right scientific layers, sets the astronomical season, and guides you stop by stop.',
  lessonStepsCount: (n) => `${n} stops`,
  lessonMinutes: (m) => `~${m} min`,
  lessonStart: 'Start lesson',
  lessonResume: (cur, total) => `Continue (${cur}/${total})`,
  lessonFromStart: 'Restart',
  lessonCompletedBadge: 'Completed',
  lessonFeaturedBadge: 'Featured',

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
  lessonKeyHint: 'Keys: ← / → stops · Space play · Esc exit',

  quizIntro: 'Find real places directly on the 3D Earth. Drag to rotate, scroll to zoom, and click to pin your answer.',
  quizCategoryLabel: 'Choose category',
  quizCategories: {
    all: { label: 'Mixed Atlas', desc: 'A balanced mix across countries, capitals, landforms, straits & climates' },
    countries: { label: 'Countries', desc: 'Locate nations directly on the 3D globe' },
    capitals: { label: 'Capitals', desc: 'Pinpoint world and regional capital cities' },
    'mountains-rivers': { label: 'Mountains & Rivers', desc: 'Peaks, mountain ranges, major rivers & great lakes' },
    'straits-seas': { label: 'Straits, Canals & Seas', desc: 'Strategic maritime chokepoints, canals & seas' },
    'climate-biomes': { label: 'Climate & Biomes', desc: 'Find signature Köppen zones, deserts, monsoons & biomes' },
  },
  quizRoundsLabel: 'Round length',
  quizQuestionsUnit: (n) => `${n} questions`,
  quizStartBtn: 'Start 3D Quiz',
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
  },
};

const AZ: StudioStrings = {
  modeSwitcherAria: 'İş rejimi seçimi',
  modes: {
    space: 'Kosmos',
    geo: 'Coğrafiya',
    studio: 'Dərs / Quiz',
    solar: 'Günəş Sistemi',
  },
  modeHints: {
    space: 'Peyklər, canlı Yer axınları, Günəş, buraxılışlar və yaxın kosmos',
    geo: 'Kartoqrafiya, fiziki relyef, iqlim, biomlar, ölkələr və ticarət yolları',
    studio: 'Müəllim və şagirdlər üçün interaktiv 3D dərs turları və xəritə quizi',
    solar: 'Yerdən çıxın: Günəş, planetlər, cırtdan planetlər və böyük peyklər real zamanda, vizual və ya real miqyasda',
  },

  studioTitle: 'Coğrafiya Studiyası',
  studioSubtitle: 'Müəllim və şagirdlər üçün interaktiv 3D dərs turları və canlı qlobus sınağı',
  tabLessons: 'İnteraktiv Dərslər',
  tabQuiz: '3D Xəritə Quizi',
  projectorBtn: 'A+ Böyük',
  projectorTitle: 'Proyektor / sinif otağı üçün iri şrift rejimi',
  layersPeekBtn: 'Qatlar',
  layersPeekTitle: 'Studiya rejimində qatlar panelini göstər/gizlət',
  lessonsIntro: 'Mövzunu seçin: proqram avtomatik doğru elmi qatları açır, uyğun fəsil/tarixə keçir və kameranı nümunələr üzrə addım-addım aparır.',
  lessonStepsCount: (n) => `${n} dayanacaq`,
  lessonMinutes: (m) => `~${m} dəq`,
  lessonStart: 'Dərsə başla',
  lessonResume: (cur, total) => `Davam et (${cur}/${total})`,
  lessonFromStart: 'Başdan',
  lessonCompletedBadge: 'Tamamlandı',
  lessonFeaturedBadge: 'Seçilmiş',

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
  lessonKeyHint: 'Klaviatura: ← / → addımlar · Boşluq avto · Esc çıxış',

  quizIntro: 'Obyektləri birbaşa 3D Yer kürəsində tapın. Qlobusu fırladın, yaxınlaşdırın və cavab üçün klikləyin.',
  quizCategoryLabel: 'Kateqoriya seçin',
  quizCategories: {
    all: { label: 'Qarışıq Atlas', desc: 'Ölkələr, paytaxtlar, relyef, boğazlar və iqlimdən qarışıq suallar' },
    countries: { label: 'Ölkələr', desc: 'Dünya ölkələrini birbaşa 3D qlobusda tapın' },
    capitals: { label: 'Paytaxtlar', desc: 'Dünya və region paytaxtlarının yerini dəqiq göstərin' },
    'mountains-rivers': { label: 'Dağlar və Çaylar', desc: 'Zirvələr, dağ sistemləri, böyük çaylar və göllər' },
    'straits-seas': { label: 'Boğazlar, Kanallar və Dənizlər', desc: 'Strateji dəniz boğazları, kanallar və dənizlər' },
    'climate-biomes': { label: 'İqlim və Biomlar', desc: 'Köppen zonaları, səhralar, musonlar və təbii zonalar' },
  },
  quizRoundsLabel: 'Sual sayı',
  quizQuestionsUnit: (n) => `${n} sual`,
  quizStartBtn: '3D Quizə başla',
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
  },
};

export function trst(lang: Lang = getLang()): StudioStrings {
  return lang === 'az' ? AZ : EN;
}
