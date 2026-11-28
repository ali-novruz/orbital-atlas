/**
 * Geography Teacher & Student Studio Controller:
 *  - Studio Hub (Lessons & 3D Map Quiz launcher + Projector mode + Layer rail peek)
 *  - Interactive Lesson Tour Player (6 curated multi-stop lessons orchestrating real 3D layers,
 *    astronomical seasons/dates, ETOPO relief, camera flights, and bilingual classroom cards)
 *  - Interactive 3D Map Quiz Engine (5 categories + Mixed; countries, ranges, deserts, biomes and climate zones
 *    scored against real polygons, rivers / canals / trenches against polylines; hint penalty; records per
 *    category and round length; 3D guess-to-target great-circle arc, auto fly-to & educational notes)
 */
import { siderealAngle } from '../astro/astro';
import { sound } from '../audio/sound';
import { clock } from '../core/clock';
import type { CameraRig } from '../core/rig';
import { relief } from '../globe/relief';
import type { ClimateAtlas } from '../layers/climate/atlas';
import type { KoppenGroup } from '../layers/climate/catalog';
import { PROFILE_PRESETS, SEASON_CITIES } from '../layers/geo/math';
import type { GraticuleLayer } from '../layers/geo/graticule';
import type { MeasureLayer } from '../layers/geo/measure';
import type { SeasonsLayer } from '../layers/geo/seasons';
import type { TimeZoneLayer } from '../layers/geo/timezones';
import type { HumanAtlas } from '../layers/human/atlas';
import { haversineKm, type Country } from '../layers/human/data';
import type { PhysioAtlas } from '../layers/physio/atlas';
import type { StudioOverlayLayer } from '../layers/quiz-marker';
import type { EventLayer } from '../layers/events';
import type { QuakeLayer } from '../layers/quakes';
import type { SatelliteLayer } from '../layers/satellites';
import type { TectonicLayer } from '../layers/tectonics';
import type { GeoLayerState, Pick } from '../layers/types';
import { h, ICONS, isInteractiveTarget, moveFocus, svgIcon } from '../ui/dom';
import { nf0, nf1 } from '../ui/format';
import { getLang, onLangChange } from '../ui/i18n';
import { trst, type QuizCategoryId, type ReadingPace } from '../ui/i18n-studio';
import { LESSONS, type BiText, type LessonDomain, type LessonLayerPreset, type LessonPack, type LessonStop, type McqQuestion } from './lessons';
import { QUIZ_QUESTIONS, type QuizQuestion } from './quiz-data';
import { distanceToArea, HINT_PENALTY, loadQuizRegions, nearestOnLines, scoreGuess, type LL, type QuizRegion } from './quiz-geom';
import {
  buildResultCsv,
  buildTeacherLessonUrl,
  buildTeacherQuizUrl,
  copyTextSafe,
  decodeResultCode,
  downloadCsvFile,
  encodeResultCode,
  generateSeed,
  gradeLetterFromRatio,
  normalizeSeed,
  seededShuffle,
  type StudentResultPayload,
} from './share';
import {
  isSolarQuizCategory,
  scoreSolar3DPick,
  solarQuizPool,
  type Solar3DQuestion,
  type SolarQuizItem,
} from './solar-quiz';
import type { SolarLayerKey, SolarMode, SolarPickId } from '../solar/mode';

export interface StudioHooks {
  rig: CameraRig;
  overlay: StudioOverlayLayer;
  sats: SatelliteLayer;
  quakes: QuakeLayer;
  tectonics: TectonicLayer;
  events: EventLayer;
  graticule: GraticuleLayer;
  timezones: TimeZoneLayer;
  seasons: SeasonsLayer;
  measure: MeasureLayer;
  physio: PhysioAtlas;
  climate: ClimateAtlas;
  human: HumanAtlas;
  setCloudsVisible(on: boolean): void;
  getCloudsVisible(): boolean;
  setInterior(on: boolean): void;
  setGeoTool(tab: 'timezones' | 'seasons' | 'measure', on: boolean, showDock?: boolean): void;
  setClimateLayer(tab: 'koppen' | 'biomes' | 'winds', on: boolean, showDock?: boolean): Promise<void>;
  setPhysioLayers(on: { hydro?: boolean; landforms?: boolean; currents?: boolean }, openTab?: boolean): Promise<void>;
  setHumanLayer(k: 'political' | 'cities' | 'cables' | 'trade', on: boolean): Promise<void>;
  collapseDocks(): void;
  /** Geography layers the user has asked for (a layer still loading counts as on). */
  geoState(): GeoLayerState;
  clearSelection(): void;
  selectPick(p: Pick | null, fly?: boolean): void;
  refreshRail(): void;
  onStateChange(): void;
  onUrlChange?(mode: 'push' | 'replace'): void;
  /** Lazily mount SolarMode hosted behind Studio for Solar lessons & 3D Solar quizzes. */
  ensureSolarStage(): Promise<SolarMode | null>;
  /** Dispose the Studio-hosted SolarMode and resume Earth rendering. */
  releaseSolarStage(): void;
  getSolarStage(): SolarMode | null;
}

type StudioHubTab = 'lessons' | 'quiz';
type LessonDomainFilter = 'all' | LessonDomain;
type Verdict = 'perfect' | 'great' | 'close' | 'miss' | 'skipped';

interface QuizAnswerRecord {
  question?: QuizQuestion;
  solarItem?: SolarQuizItem;
  guessLat: number | null;
  guessLon: number | null;
  distKm: number | null;
  /** Click inside the target polygon (country / lake / area). */
  inside: boolean;
  /** Solar 3D clicked target id or MCQ selected choice index. */
  pickedSolarId?: SolarPickId | null;
  pickedSolarName?: BiText | null;
  pickedChoiceIdx?: number | null;
  points: number;
  /** Points taken off because the hint was shown. */
  hintPenalty: number;
  verdict: Verdict;
}

interface LessonCheckRecord {
  question: McqQuestion;
  pickedIndex: number | null;
  correct: boolean;
  points: number;
  hintUsed: boolean;
}

/** Result of measuring one click against a question (pure: no round state is touched). */
interface QuizMeasure {
  distKm: number;
  inside: boolean;
  /** Nearest point of the target geometry (end of the error arc). */
  anchorLat: number;
  anchorLon: number;
  verdict: Exclude<Verdict, 'skipped'>;
  points: number;
  hintPenalty: number;
}

interface SavedGlobeSnapshot extends GeoLayerState {
  koppenFilter: [KoppenGroup | null, number | null];
  winds3d: { month: number; playing: boolean; showMonsoon: boolean; showPressure: boolean; showCells: boolean };
  sats: boolean;
  quakes: boolean;
  tectonics: boolean;
  events: boolean;
  clouds: boolean;
  graticule: boolean;
  timezones: boolean;
  seasons: boolean;
  measure: boolean;
  hydro: boolean;
  landforms: boolean;
  currents: boolean;
  interior: boolean;
  koppen: boolean;
  biomes: boolean;
  winds: boolean;
  political: boolean;
  cities: boolean;
  trade: boolean;
  cables: boolean;
  relief: number;
  wasLive: boolean;
  simTime: number;
  simRate: number;
}

/** Round lengths offered in the hub; records are kept per category AND per length. */
const QUIZ_ROUND_SIZES = [5, 10] as const;

/** Best records: one JSON object { "<category>:<length>": { score, streak } }. */
const QUIZ_RECORDS_KEY = 'orbital-atlas-quiz-records';
/**
 * Before v2 a single best score was stored for every category and length under this key, scored with the old
 * centroid-radius rules. It cannot be attributed to a category / length, so it is dropped (not migrated).
 */
const LEGACY_QUIZ_BEST_KEY = 'orbital-atlas-quiz-best';
/** Saved lesson progress per lesson id: { "<lessonId>": { step, completed, updatedAt } }. */
const LESSON_PROGRESS_KEY = 'orbital-atlas-lesson-progress';
/** Saved classroom reading pace for lesson auto-advance ('slow' | 'normal' | 'fast'). */
const LESSON_PACE_KEY = 'orbital-atlas-lesson-pace';

interface LessonProgress {
  step: number;
  completed: boolean;
  updatedAt: number;
}

const PACE_CONFIG: Record<ReadingPace, { wpm: number; minSec: number; maxSec: number }> = {
  slow: { wpm: 110, minSec: 14, maxSec: 45 },
  normal: { wpm: 165, minSec: 9, maxSec: 32 },
  fast: { wpm: 240, minSec: 6, maxSec: 22 },
};

function loadLessonProgressAll(): Record<string, LessonProgress> {
  let raw: string | null;
  try {
    raw = localStorage.getItem(LESSON_PROGRESS_KEY);
  } catch {
    return {};
  }
  if (!raw) return {};
  try {
    const j = JSON.parse(raw);
    const out: Record<string, LessonProgress> = {};
    if (j && typeof j === 'object' && !Array.isArray(j)) {
      for (const [k, v] of Object.entries(j as Record<string, unknown>)) {
        const p = v as Partial<LessonProgress> | null;
        if (p && typeof p.step === 'number' && Number.isInteger(p.step) && p.step >= 0) {
          out[k] = {
            step: p.step,
            completed: Boolean(p.completed),
            updatedAt: typeof p.updatedAt === 'number' && Number.isFinite(p.updatedAt) ? p.updatedAt : 0,
          };
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveLessonProgress(lessonId: string, step: number, completed: boolean) {
  const all = loadLessonProgressAll();
  all[lessonId] = { step: Math.max(0, Math.floor(step)), completed, updatedAt: Date.now() };
  try {
    localStorage.setItem(LESSON_PROGRESS_KEY, JSON.stringify(all));
  } catch {
    /* localStorage blocked */
  }
}

function loadLessonPace(): ReadingPace {
  try {
    const v = localStorage.getItem(LESSON_PACE_KEY);
    if (v === 'slow' || v === 'normal' || v === 'fast') return v;
  } catch {
    /* localStorage blocked */
  }
  return 'normal';
}

function saveLessonPace(pace: ReadingPace) {
  try {
    localStorage.setItem(LESSON_PACE_KEY, pace);
  } catch {
    /* localStorage blocked */
  }
}

/** Compute reading-time-based auto-advance duration (seconds) for a lesson stop from its text length & pace. */
export function computeStopDurationSec(stop: LessonStop, lang: 'en' | 'az', pace: ReadingPace): number {
  const cfg = PACE_CONFIG[pace];
  const text = [stop.title[lang], stop.body[lang], stop.takeaway[lang], ...stop.facts.map((f) => `${f.label[lang]} ${f.value[lang]}`)].join(' ');
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const sec = Math.round((words / cfg.wpm) * 60 + 3.5);
  return Math.max(cfg.minSec, Math.min(cfg.maxSec, sec));
}

interface QuizRecord {
  score: number;
  streak: number;
}

export function quizRecordKey(cat: QuizCategoryId, n: number) {
  return `${cat}:${n}`;
}

function loadQuizRecords(): Record<string, QuizRecord> {
  let raw: string | null;
  try {
    if (localStorage.getItem(LEGACY_QUIZ_BEST_KEY) !== null) localStorage.removeItem(LEGACY_QUIZ_BEST_KEY);
    raw = localStorage.getItem(QUIZ_RECORDS_KEY);
  } catch (e) {
    console.warn('[quiz] records unavailable (localStorage blocked):', e);
    return {};
  }
  if (!raw) return {};
  let j: unknown;
  try {
    j = JSON.parse(raw);
  } catch (e) {
    console.warn(`[quiz] ${QUIZ_RECORDS_KEY} is not valid JSON; records reset`, e);
    localStorage.removeItem(QUIZ_RECORDS_KEY);
    return {};
  }
  const out: Record<string, QuizRecord> = {};
  if (j && typeof j === 'object' && !Array.isArray(j)) {
    for (const [k, v] of Object.entries(j as Record<string, unknown>)) {
      const r = v as Partial<QuizRecord> | null;
      if (/^[a-z-]+:\d+$/.test(k) && r && Number.isFinite(r.score) && Number.isFinite(r.streak)) {
        out[k] = { score: r.score as number, streak: r.streak as number };
      }
    }
  }
  return out;
}

function saveQuizRecord(cat: QuizCategoryId, n: number, score: number, streak: number) {
  const all = loadQuizRecords();
  const key = quizRecordKey(cat, n);
  const prev = all[key] ?? { score: 0, streak: 0 };
  all[key] = { score: Math.max(prev.score, score), streak: Math.max(prev.streak, streak) };
  try {
    localStorage.setItem(QUIZ_RECORDS_KEY, JSON.stringify(all));
  } catch (e) {
    console.warn('[quiz] could not save the record (localStorage blocked):', e);
  }
}

function geoPart(s: SavedGlobeSnapshot): GeoLayerState {
  const { graticule, timezones, seasons, measure, hydro, landforms, currents, koppen, biomes, winds, political, cities, trade, cables } = s;
  return { graticule, timezones, seasons, measure, hydro, landforms, currents, koppen, biomes, winds, political, cities, trade, cables };
}

/** Distance for display: one decimal under 10 km (a border-hugging miss), whole km beyond. */
function fmtKm(km: number) {
  return km < 10 ? nf1.format(km) : nf0.format(km);
}

export class StudioController {
  /** Root container mounted inside #ui. */
  el: HTMLElement;

  /** Whether Studio workspace mode is currently visible. */
  open = false;
  /** Large-text / projector classroom toggle. */
  projector = false;
  /** Optional layer-rail peek while in Studio mode. */
  peekLayers = false;

  private hubTab: StudioHubTab = 'lessons';
  private lessonDomainFilter: LessonDomainFilter = 'all';
  private hubSeed: string = generateSeed();
  private hubTeacherCopiedUntil = 0;
  private importOpen = false;
  private importRaw = '';
  private importVerified: (StudentResultPayload & { code: string })[] = [];
  private importInvalidCount = 0;
  private studentName = (() => {
    try {
      return sessionStorage.getItem('orbital-atlas-student-name') ?? '';
    } catch {
      return '';
    }
  })();
  private resultCopiedTag = '';
  private hubEl = h('aside.studio-hub.glass', { role: 'region' });
  private stageEl = h('section.studio-stage.glass', { hidden: true, role: 'region' });
  private quizPromptEl = h('section.quiz-prompt.glass', { hidden: true, role: 'region' });
  private quizFeedbackEl = h('section.quiz-feedback.glass', { hidden: true, role: 'region' });
  private quizSummaryEl = h('section.quiz-summary.glass', { hidden: true, role: 'region' });

  // Active lesson state
  activeLesson: LessonPack | null = null;
  lessonStep = 0;
  lessonCompleted = false;
  lessonPace: ReadingPace = loadLessonPace();
  private lessonAutoPlay = false;
  private lessonAutoTimer = 0;
  private lessonLinkCopiedUntil = 0;
  // End-of-lesson MCQ concept check state
  lessonCheckActive = false;
  lessonCheckIndex = 0;
  lessonCheckDone = false;
  private lessonCheckHint = false;
  private lessonCheckAnswered: LessonCheckRecord | null = null;
  private lessonCheckHistory: LessonCheckRecord[] = [];
  /** Unified monotonic token guarding all async scene/layer transitions (lessons, quiz, restore). */
  private sceneSeq = 0;

  // Active quiz state
  quizCategory: QuizCategoryId = 'all';
  quizRoundSize: number = 10;
  quizSeed: string = '';
  quizShowBorders = true;
  /** True when the active quiz is a Solar System quiz (3D planets/moons/belts or Astronomy MCQ). */
  quizIsSolar = false;
  /** Scoring outlines (ranges, deserts, biomes, climate zones, straits, canals) from /assets/quiz_regions.json. */
  private quizRegions: Map<string, QuizRegion> | null = null;
  /** Data the round needs failed to load: shown in the quiz card, clicks are not scored. */
  private quizError: string | null = null;
  quizActive = false;
  private quizQueue: QuizQuestion[] = [];
  private solarQuizQueue: SolarQuizItem[] = [];
  private quizIndex = 0;
  private quizScore = 0;
  private quizStreak = 0;
  private quizBestStreakInRound = 0;
  private quizHintShown = false;
  private quizAnswered: QuizAnswerRecord | null = null;
  private quizAdvancing = false;
  /** startQuiz is still loading countries / rivers / Solar stage: a click now could not be scored yet. */
  private quizLoading = false;
  private quizHistory: QuizAnswerRecord[] = [];
  private quizFinished = false;

  private savedSnapshot: SavedGlobeSnapshot | null = null;

  constructor(private hooks: StudioHooks) {
    this.el = h(
      'div.studio-root',
      { hidden: true },
      this.hubEl,
      this.stageEl,
      this.quizPromptEl,
      this.quizFeedbackEl,
      this.quizSummaryEl,
    );
    onLangChange(() => this.renderAll());
  }

  /** True whenever an active lesson tour or quiz is taking center stage. */
  get inStage(): boolean {
    return !!this.activeLesson || this.quizActive;
  }

  /** True when the active stage is using the hosted 3D Solar System scene instead of the Earth globe. */
  get usesSolarStage(): boolean {
    return this.activeLesson?.domain === 'solar' || (this.quizActive && this.quizIsSolar);
  }

  /** True when the user is currently expected to click the 3D Earth globe to answer a quiz question. */
  get awaitingQuizClick(): boolean {
    return this.quizActive && !this.quizIsSolar && !this.quizFinished && !this.quizAnswered && !this.quizAdvancing && !this.quizLoading && !this.quizError;
  }

  /** True when the user is expected to click a 3D Solar System object or belt. */
  get awaitingSolarQuizClick(): boolean {
    if (!this.quizActive || !this.quizIsSolar || this.quizFinished || this.quizAnswered || this.quizAdvancing || this.quizLoading || this.quizError) return false;
    return this.solarQuizQueue[this.quizIndex]?.kind === 'solar-3d';
  }

  /** True when an active quiz question is unanswered (Earth 3D, Solar 3D, or MCQ). */
  private get quizAwaitingAnyAnswer(): boolean {
    return this.quizActive && !this.quizFinished && !this.quizAnswered && !this.quizAdvancing && !this.quizLoading && !this.quizError;
  }

  /** True when geographic/solar labels should be suppressed so quiz answers aren't given away. */
  get hideAnswerLabels(): boolean {
    if (!this.quizActive || this.quizFinished || this.quizAnswered) return false;
    if (this.quizIsSolar) return this.solarQuizQueue[this.quizIndex]?.kind === 'solar-3d';
    return true;
  }

  /**
   * Open / close the Studio workspace. Closing ends a running lesson or quiz and puts back the globe it found.
   * keepGeo = false (leaving for Space): only the space side (satellites, quakes, clouds, relief, clock…) is put
   * back; the geography layers that were on before the lesson / quiz are returned instead of switched on, so the
   * caller can keep them aside until Geography mode opens again. Returns null when nothing was saved.
   */
  setOpen(on: boolean, keepGeo = true): GeoLayerState | null {
    if (this.open === on) return null;
    this.open = on;
    this.el.hidden = !on;
    let geo: GeoLayerState | null = null;
    if (!on) {
      const snap = this.savedSnapshot;
      this.stopLesson(false, true);
      this.stopQuiz(false, true);
      if (snap) {
        if (!keepGeo) geo = geoPart(snap);
        void this.restoreSnapshot(keepGeo);
      }
      this.peekLayers = false;
    } else {
      this.hooks.clearSelection();
      this.renderAll();
      if (!this.inStage) {
        moveFocus(this.hubEl.querySelector<HTMLElement>('.st-title'));
      }
    }
    this.syncBodyClasses();
    this.hooks.onStateChange();
    return geo;
  }

  toggleProjector(on?: boolean) {
    this.projector = on ?? !this.projector;
    this.syncBodyClasses();
    this.renderAll();
  }

  togglePeekLayers(on?: boolean) {
    this.peekLayers = on ?? !this.peekLayers;
    this.syncBodyClasses();
    this.renderAll();
  }

  private syncBodyClasses() {
    document.body.classList.toggle('studio-stage-active', this.open && this.inStage);
    document.body.classList.toggle('studio-solar', this.open && this.usesSolarStage);
    document.body.classList.toggle('studio-projector', this.open && this.projector);
    document.body.classList.toggle('studio-peek-rail', this.open && this.peekLayers && !this.usesSolarStage);
    document.body.classList.toggle('quiz-blind', this.hideAnswerLabels);
    document.body.classList.toggle('quiz-active', this.quizActive);
    document.body.classList.toggle('quiz-answered', this.quizActive && !this.quizFinished && !!this.quizAnswered);
  }

  private captureSnapshot() {
    if (this.savedSnapshot) return;
    const k = this.hooks;
    const w = k.climate.winds;
    this.savedSnapshot = {
      ...k.geoState(),
      koppenFilter: [k.climate.koppenGroupFilter, k.climate.koppenClassFilter],
      winds3d: { month: w.month, playing: w.playing, showMonsoon: w.showMonsoon, showPressure: w.showPressure, showCells: w.showCells },
      sats: k.sats.visible,
      quakes: k.quakes.visible,
      tectonics: k.tectonics.visible,
      events: k.events.visible,
      clouds: k.getCloudsVisible(),
      interior: k.physio.interior.active && !k.physio.interior.closing,
      relief: relief.exaggeration,
      wasLive: clock.live,
      simTime: clock.now(),
      simRate: clock.rate,
    };
  }

  /** Put the pre-lesson / pre-quiz globe back; geo = false leaves every geography layer as it is (see setOpen). */
  private async restoreSnapshot(geo = true) {
    const snap = this.savedSnapshot;
    if (!snap) return;
    this.savedSnapshot = null;
    const seq = ++this.sceneSeq;
    const k = this.hooks;
    // Restore synchronous layers, relief & clock immediately so mode transitions never race
    k.overlay.clearAll();
    if (k.physio.interior.active && !snap.interior) k.setInterior(false);
    k.sats.setVisible(snap.sats);
    k.quakes.setVisible(snap.quakes);
    k.tectonics.setVisible(snap.tectonics);
    k.events.setVisible(snap.events);
    k.setCloudsVisible(snap.clouds);
    if (!snap.measure) k.measure.clear(); // a lesson's profile points must not reappear when Measure is opened later
    k.climate.setKoppenFilter(...snap.koppenFilter);
    Object.assign(k.climate.winds, snap.winds3d);
    k.climate.winds.setMonth(snap.winds3d.month);
    k.climate.winds.syncVisibility();
    if (geo) {
      k.graticule.setVisible(snap.graticule);
      k.setGeoTool('timezones', snap.timezones, false);
      k.setGeoTool('seasons', snap.seasons, false);
      k.setGeoTool('measure', snap.measure, false);
    }
    relief.setExaggeration(snap.relief);
    if (snap.wasLive) clock.goLive();
    else {
      clock.jumpTo(snap.simTime);
      clock.setRate(snap.simRate);
    }
    k.rig.earthAngle = siderealAngle(clock.date()); // no sidereal camera jump after the lesson's clock
    k.human.selectCountry(null);
    k.physio.select(null);
    k.human.trade.select(null, null);
    if (!geo) {
      k.refreshRail();
      return;
    }

    await Promise.allSettled([
      k.setPhysioLayers({ hydro: snap.hydro, landforms: snap.landforms, currents: snap.currents }, false),
      k.setClimateLayer('koppen', snap.koppen, false),
      k.setClimateLayer('biomes', snap.biomes, false),
      k.setClimateLayer('winds', snap.winds, false),
      k.setHumanLayer('political', snap.political),
      k.setHumanLayer('cities', snap.cities),
      k.setHumanLayer('trade', snap.trade),
      k.setHumanLayer('cables', snap.cables),
    ]);
    if (seq !== this.sceneSeq) return;
    k.refreshRail();
  }

  // ============================================================================
  // LESSON TOUR ENGINE
  // ============================================================================
  async startLesson(lessonId: string, startIndex?: number, opts?: { fromUrl?: boolean; resume?: boolean }) {
    const pack = LESSONS.find((l) => l.id === lessonId);
    if (!pack) return;
    if (this.quizActive) this.stopQuiz(false, true);
    this.captureSnapshot();
    let idx = startIndex;
    if (idx === undefined) {
      const saved = opts?.resume ? loadLessonProgressAll()[pack.id] : undefined;
      idx = saved && !saved.completed && saved.step > 0 && saved.step < pack.stops.length ? saved.step : 0;
    }
    this.activeLesson = pack;
    this.lessonStep = Math.max(0, Math.min(pack.stops.length - 1, idx));
    this.lessonCompleted = false;
    this.lessonCheckActive = false;
    this.lessonCheckDone = false;
    this.lessonCheckIndex = 0;
    this.lessonCheckHint = false;
    this.lessonCheckAnswered = null;
    this.lessonCheckHistory = [];
    saveLessonProgress(pack.id, this.lessonStep, false);
    this.stopAutoPlay();
    this.hooks.clearSelection();
    if (pack.domain !== 'solar') this.hooks.releaseSolarStage();
    this.syncBodyClasses();
    this.renderAll();
    if (!opts?.fromUrl) this.hooks.onUrlChange?.('push');
    moveFocus(this.stageEl.querySelector<HTMLElement>('.st-stage-title'));
    const ok = await this.applyLessonStop(pack.stops[this.lessonStep]);
    if (!ok) return;
    sound.select();
    this.hooks.onStateChange();
  }

  stopLesson(restore = true, fromUrl = false) {
    this.sceneSeq++;
    this.stopAutoPlay();
    if (!this.activeLesson) return;
    const wasSolar = this.activeLesson.domain === 'solar';
    this.activeLesson = null;
    this.lessonCompleted = false;
    this.lessonCheckActive = false;
    this.lessonCheckDone = false;
    this.lessonCheckAnswered = null;
    this.lessonCheckHistory = [];
    if (wasSolar) this.hooks.releaseSolarStage();
    this.hooks.overlay.clearAll();
    if (restore) void this.restoreSnapshot();
    this.syncBodyClasses();
    this.renderAll();
    if (!fromUrl) this.hooks.onUrlChange?.('push');
    if (this.open && !this.inStage) moveFocus(this.hubEl.querySelector<HTMLElement>('.st-title'));
    this.hooks.onStateChange();
  }

  async goToLessonStep(idx: number, opts?: { fromAuto?: boolean; fromUrl?: boolean }) {
    if (!this.activeLesson) return;
    if (idx < 0) return;
    // A manual step re-arms auto-play only after its stop is applied: the old timer must not fire meanwhile.
    clearTimeout(this.lessonAutoTimer);
    if (idx >= this.activeLesson.stops.length) {
      this.sceneSeq++; // an in-flight last stop must not land on the completion card
      this.stopAutoPlay();
      this.lessonCompleted = true;
      this.lessonCheckActive = false;
      this.lessonCheckDone = false;
      saveLessonProgress(this.activeLesson.id, this.activeLesson.stops.length - 1, true);
      sound.correct();
      this.renderAll();
      moveFocus(this.stageEl.querySelector<HTMLElement>('.st-stage-title'));
      return;
    }
    this.lessonCompleted = false;
    this.lessonCheckActive = false;
    this.lessonCheckDone = false;
    this.lessonStep = idx;
    saveLessonProgress(this.activeLesson.id, this.lessonStep, false);
    this.renderAll();
    if (!opts?.fromUrl) this.hooks.onUrlChange?.(opts?.fromAuto ? 'replace' : 'push');
    const ok = await this.applyLessonStop(this.activeLesson.stops[idx]);
    if (!ok) return;
    sound.tick();
    if (this.lessonAutoPlay) this.scheduleAutoAdvance();
  }

  /** Start the interactive end-of-lesson multiple-choice concept check (for lessons with checkQuestions). */
  startLessonCheck() {
    if (!this.activeLesson?.checkQuestions?.length) return;
    this.lessonCheckActive = true;
    this.lessonCheckDone = false;
    this.lessonCheckIndex = 0;
    this.lessonCheckHint = false;
    this.lessonCheckAnswered = null;
    this.lessonCheckHistory = [];
    const sol = this.hooks.getSolarStage();
    if (sol) {
      sol.closeCompare(false);
      sol.setCut(null, false);
      sol.setTmOpen(false);
      sol.setAxialAxis(null);
      sol.setRateImmediate(1, false);
    }
    sound.select();
    this.renderStage();
    moveFocus(this.stageEl.querySelector<HTMLElement>('.st-stage-title'));
  }

  answerLessonCheck(choiceIdx: number) {
    const qs = this.activeLesson?.checkQuestions;
    if (!this.lessonCheckActive || this.lessonCheckDone || this.lessonCheckAnswered || !qs) return;
    const q = qs[this.lessonCheckIndex];
    if (!q) return;
    const correct = choiceIdx === q.correctIndex;
    const raw = correct ? 1000 : 0;
    const points = this.lessonCheckHint ? Math.round(raw * (1 - HINT_PENALTY)) : raw;
    const rec: LessonCheckRecord = { question: q, pickedIndex: choiceIdx, correct, points, hintUsed: this.lessonCheckHint };
    this.lessonCheckAnswered = rec;
    this.lessonCheckHistory.push(rec);
    if (correct) sound.correct();
    else sound.wrong();
    const sol = this.hooks.getSolarStage();
    if (sol && q.solarPreview) this.applySolarPreview(sol, q.solarPreview);
    this.renderStage();
    moveFocus(this.stageEl.querySelector<HTMLElement>('[data-check-next]'));
  }

  nextLessonCheck() {
    const qs = this.activeLesson?.checkQuestions;
    if (!this.lessonCheckActive || !this.lessonCheckAnswered || !qs) return;
    if (this.lessonCheckIndex + 1 >= qs.length) {
      this.lessonCheckDone = true;
      this.lessonCheckAnswered = null;
      sound.correct();
      this.renderStage();
      moveFocus(this.stageEl.querySelector<HTMLElement>('.st-stage-title'));
      return;
    }
    this.lessonCheckIndex++;
    this.lessonCheckHint = false;
    this.lessonCheckAnswered = null;
    sound.tick();
    this.renderStage();
    moveFocus(this.stageEl.querySelector<HTMLElement>('.st-stage-title'));
  }

  private applySolarPreview(sol: SolarMode, cfg: Partial<NonNullable<LessonStop['solar']>>) {
    if (cfg.layers) {
      for (const [key, val] of Object.entries(cfg.layers)) {
        if (typeof val === 'boolean') sol.setLayer(key as SolarLayerKey, val);
      }
    }
    if (cfg.focus) {
      const f = cfg.focus;
      if (f === 'system' || f === 'system-inner' || f === 'system-hz' || f === 'system-outer' || f === 'kuiper-view' || f === 'heliosphere-view') {
        sol.focusPreset(f);
      } else if (cfg.zoomK != null || cfg.el != null) {
        sol.flyToWithZoom(f, cfg.zoomK ?? 1, cfg.el);
      } else {
        sol.focus(f);
      }
    }
  }

  refocusCurrentStop() {
    if (!this.activeLesson) return;
    const stop = this.activeLesson.stops[this.lessonStep];
    if (!stop) return;
    if (stop.solar) {
      const sol = this.hooks.getSolarStage();
      if (sol) this.applySolarPreview(sol, stop.solar);
    } else {
      this.hooks.rig.flyTo({ kind: 'globe', ...stop.view }, 1.8);
    }
    sound.tick();
  }

  /** Auto-advance duration in seconds for the current stop based on text length and reading pace. */
  currentStopAutoSec(): number {
    const stop = this.activeLesson?.stops[this.lessonStep];
    if (!stop) return 14;
    return computeStopDurationSec(stop, getLang(), this.lessonPace);
  }

  setLessonPace(pace: ReadingPace) {
    this.lessonPace = pace;
    saveLessonPace(pace);
    if (this.lessonAutoPlay) this.scheduleAutoAdvance();
    this.renderStage();
  }

  toggleLessonAutoPlay() {
    if (!this.activeLesson || this.lessonCompleted) return;
    this.lessonAutoPlay = !this.lessonAutoPlay;
    if (this.lessonAutoPlay) this.scheduleAutoAdvance();
    else clearTimeout(this.lessonAutoTimer);
    this.renderStage();
  }

  /** Also used when the app leaves for the Solar System, so a hidden lesson never advances on its own. */
  stopAutoPlay() {
    this.lessonAutoPlay = false;
    clearTimeout(this.lessonAutoTimer);
  }

  private scheduleAutoAdvance() {
    clearTimeout(this.lessonAutoTimer);
    const delayMs = this.currentStopAutoSec() * 1000;
    this.lessonAutoTimer = window.setTimeout(() => {
      if (!this.lessonAutoPlay || !this.activeLesson) return;
      if (this.lessonStep + 1 < this.activeLesson.stops.length) {
        void this.goToLessonStep(this.lessonStep + 1, { fromAuto: true });
      } else void this.goToLessonStep(this.activeLesson.stops.length, { fromAuto: true }); // same completion path as manual "next"
    }, delayMs);
  }

  private async applyLessonStop(stop: LessonStop): Promise<boolean> {
    if (stop.solar) return this.applySolarLessonStop(stop);
    const seq = ++this.sceneSeq;
    const k = this.hooks;
    const L = stop.layers;

    k.overlay.clearAll();
    k.clearSelection();
    k.human.selectCountry(null);
    k.physio.select(null);
    k.human.trade.select(null, null);

    // 1. Astronomical time / sunlight
    if (stop.dateUtc) {
      clock.setRate(0);
      clock.jumpTo(Date.parse(stop.dateUtc));
    } else {
      // Ensure the classroom target is crisply sunlit with dramatic morning/late-morning relief shading
      const now = new Date();
      const solarNoonUtcH = (((12 - stop.view.lon / 15) % 24) + 24) % 24;
      const litH = (solarNoonUtcH - 1.5 + 24) % 24;
      const hInt = Math.floor(litH);
      const mInt = Math.round((litH - hInt) * 60);
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hInt, mInt, 0));
      clock.setRate(0);
      clock.jumpTo(d.getTime());
    }
    // Keep rig earthAngle synced before flyTo so the camera flight has zero sidereal jump
    k.rig.earthAngle = siderealAngle(clock.date());

    // 2. Relief exaggeration
    relief.setExaggeration(stop.relief ?? 1.8);

    // 3. Interior cutaway toggle
    if (L.interior) {
      k.setInterior(true);
    } else if (k.physio.interior.active) {
      k.setInterior(false);
    }

    // 4. Core & live layers
    k.sats.setVisible(false);
    k.quakes.setVisible(!!L.quakes);
    k.tectonics.setVisible(!!L.tectonics);
    k.events.setVisible(!!L.events);
    k.setCloudsVisible(!!L.clouds);
    k.graticule.setVisible(!!L.graticule);
    k.setGeoTool('timezones', !!L.timezones, false);
    k.setGeoTool('seasons', !!L.seasons, false);
    k.setGeoTool('measure', !!L.measure, !!L.measure);
    if (!L.measure) k.measure.clear();

    // 5. Async atlas layers (run in parallel)
    const tasks: Promise<unknown>[] = [
      k.setPhysioLayers({ hydro: !!L.hydro, landforms: !!L.landforms, currents: !!L.currents }, false),
      k.setHumanLayer('political', !!L.political),
      k.setHumanLayer('cities', !!L.cities),
      k.setHumanLayer('trade', !!L.trade),
      k.setHumanLayer('cables', !!L.cables),
    ];

    // Mutually exclusive surface climate rasters (koppen vs biomes)
    if (L.koppen) {
      tasks.push(k.setClimateLayer('koppen', true, false));
    } else if (L.biomes) {
      tasks.push(k.setClimateLayer('biomes', true, false));
    } else {
      tasks.push(k.setClimateLayer('koppen', false, false));
      tasks.push(k.setClimateLayer('biomes', false, false));
    }
    tasks.push(k.setClimateLayer('winds', !!L.winds, false));

    // Configure winds parameters cleanly
    if (L.winds) {
      if (L.windMonth != null) k.climate.winds.setMonth(L.windMonth);
      k.climate.winds.showCells = L.windCells ?? false;
      k.climate.winds.showMonsoon = L.windMonsoons ?? true;
      k.climate.winds.showPressure = L.windPressure ?? true;
      k.climate.winds.playing = false;
      k.climate.winds.syncVisibility();
    }

    // Fly camera right away so the transition feels immediate while layers stream in
    if (!L.interior) {
      k.rig.flyTo({ kind: 'globe', lat: stop.view.lat, lon: stop.view.lon, dist: stop.view.dist, hdg: stop.view.hdg ?? 0 }, 2.2);
    }

    await Promise.allSettled(tasks);
    if (seq !== this.sceneSeq) return false; // superseded by a newer step or exit

    // Keep geo/climate bottom docks collapsed except when showing an ETOPO profile
    if (!L.measure) k.collapseDocks();

    // 6. Focus target highlight
    this.applyLessonFocus(stop);
    k.refreshRail();
    return true;
  }

  private async applySolarLessonStop(stop: LessonStop): Promise<boolean> {
    const cfg = stop.solar;
    if (!cfg) return false;
    const seq = ++this.sceneSeq;
    const sol = await this.hooks.ensureSolarStage();
    if (!sol || seq !== this.sceneSeq || !this.activeLesson) return false;

    sol.setPickInterceptor(null, false);
    sol.setQuizBlind(false);
    sol.setQuizFeedback(null);

    // Close previous special overlays cleanly before applying new stop state
    if (!cfg.compare) sol.closeCompare(false);
    if (!cfg.cutaway) sol.setCut(null, false);
    sol.setAxialAxis(cfg.axialAxis ?? null);
    sol.setScale(cfg.scale ?? 0, true);
    if (cfg.dateUtc) {
      const ms = Date.parse(cfg.dateUtc);
      if (Number.isFinite(ms)) sol.setTimeMs(ms);
    }
    sol.setRateImmediate(cfg.rate ?? 1, false);

    // Explicitly apply all Solar layers so no stale layer leaks from an earlier stop
    const allLayers: SolarLayerKey[] = ['mainBelt', 'trojans', 'kuiper', 'comets', 'probes', 'heliosphere', 'habitableZone', 'orbits'];
    for (const key of allLayers) {
      const defVal = key === 'orbits';
      sol.setLayer(key, cfg.layers?.[key] ?? defVal);
    }

    sol.setSunSdo(cfg.sdo ?? 'photo');
    sol.setTmOpen(!!cfg.showTimeMachine);

    // Frame camera first (unless Compare mode takes over full viewport)
    if (cfg.compare) {
      sol.openCompare(cfg.compare.a, cfg.compare.b, !!cfg.compare.cut);
    } else {
      const f = cfg.focus;
      if (f === 'system' || f === 'system-inner' || f === 'system-hz' || f === 'system-outer' || f === 'kuiper-view' || f === 'heliosphere-view') {
        sol.focusPreset(f);
      } else if (cfg.zoomK != null || cfg.el != null) {
        sol.flyToWithZoom(f, cfg.zoomK ?? 1, cfg.el);
      } else {
        sol.focus(f);
      }
      if (cfg.cutaway) {
        sol.setCut(cfg.cutaway, false);
      }
    }
    return true;
  }

  private applyLessonFocus(stop: LessonStop) {
    const k = this.hooks;
    const lang = getLang();
    const f = stop.focus;
    if (f) {
      if (f.kind === 'country') {
        const c = k.human.byA3.get(f.a3);
        if (c) k.human.selectCountry(c);
      } else if (f.kind === 'river' && k.physio.data) {
        const r = k.physio.data.rivers.find((x) => x.id === f.id);
        if (r) k.physio.select(k.physio.hydro.riverPick(r));
      } else if (f.kind === 'lake' && k.physio.data) {
        const lk = k.physio.data.lakes.find((x) => x.id === f.id);
        if (lk) k.physio.select(k.physio.hydro.lakePick(lk));
      } else if (f.kind === 'landform' && k.physio.data) {
        const lf = k.physio.data.features.find((x) => x.id === f.id);
        if (lf) k.physio.select(k.physio.landforms.featurePick(lf));
      } else if (f.kind === 'current' && k.physio.data) {
        const cur = k.physio.data.currents.find((x) => x.id === f.id);
        if (cur) k.physio.select(k.physio.currents.currentPick(cur));
      } else if (f.kind === 'choke') {
        k.human.trade.select('choke', f.id);
      } else if (f.kind === 'corridor') {
        k.human.trade.select('corridor', f.id);
      } else if (f.kind === 'seasonCity') {
        const city = SEASON_CITIES.find((c) => c.id === f.id);
        if (city) k.seasons.setCity(city);
      } else if (f.kind === 'tzPoint') {
        k.timezones.selectPoint(f.lat, f.lon);
      } else if (f.kind === 'measurePreset') {
        const preset = PROFILE_PRESETS.find((p) => p.id === f.id);
        if (preset) k.measure.setPoints(preset.points, !!preset.closed);
      } else if (f.kind === 'koppenFilter') {
        k.climate.setKoppenFilter(f.group, f.classId ?? null);
      } else if (f.kind === 'beacon') {
        k.overlay.setSpotlight({ lat: f.lat, lon: f.lon, label: f.label[lang], color: f.color ?? '#f2b45a' });
      }
    }
    if (stop.beacon) {
      k.overlay.setSpotlight({
        lat: stop.beacon.lat,
        lon: stop.beacon.lon,
        label: stop.beacon.label[lang],
        color: stop.beacon.color ?? '#f2b45a',
      });
    }
  }

  // ============================================================================
  // 3D MAP & SOLAR QUIZ ENGINE
  // ============================================================================
  async startQuiz(
    category: QuizCategoryId = this.quizCategory,
    roundSize = this.quizRoundSize,
    fromUrl = false,
    explicitSeed?: string,
  ) {
    if (this.activeLesson) this.stopLesson(false, true);
    const seq = ++this.sceneSeq;
    this.captureSnapshot();

    this.quizCategory = category;
    this.quizRoundSize = roundSize;
    const normSeed = normalizeSeed(explicitSeed);
    this.quizSeed = normSeed || this.hubSeed || generateSeed();
    if (normSeed) this.hubSeed = normSeed;
    this.quizIsSolar = isSolarQuizCategory(category);
    this.quizActive = true;
    this.quizFinished = false;
    this.quizAdvancing = false;
    this.quizLoading = true;
    this.quizError = null;
    this.quizIndex = 0;
    this.quizScore = 0;
    this.quizStreak = 0;
    this.quizBestStreakInRound = 0;
    this.quizHintShown = false;
    this.quizAnswered = null;
    this.quizHistory = [];

    if (this.quizIsSolar) {
      this.quizQueue = [];
      const pool = solarQuizPool(category as Parameters<typeof solarQuizPool>[0]);
      if (category === 'solar-all') {
        // Balanced mix: ~65% 3D identification (planets, moons, belts, probes) + ~35% conceptual MCQs
        const threeD = seededShuffle(pool.filter((x) => x.kind === 'solar-3d'), `${this.quizSeed}:3d`);
        const mcqs = seededShuffle(pool.filter((x) => x.kind === 'mcq'), `${this.quizSeed}:mcq`);
        const nMcq = Math.max(1, Math.round(roundSize * 0.35));
        const n3d = Math.max(1, roundSize - nMcq);
        this.solarQuizQueue = seededShuffle([...threeD.slice(0, n3d), ...mcqs.slice(0, nMcq)], `${this.quizSeed}:mix`);
      } else {
        this.solarQuizQueue = seededShuffle(pool, this.quizSeed).slice(0, Math.min(roundSize, pool.length));
      }

      this.hooks.clearSelection();
      this.hooks.collapseDocks();
      this.hooks.overlay.clearAll();
      this.syncBodyClasses();
      this.renderAll();
      if (!fromUrl) this.hooks.onUrlChange?.('push');
      moveFocus(this.quizPromptEl.querySelector<HTMLElement>('.qp-question'));

      const sol = await this.hooks.ensureSolarStage();
      if (seq !== this.sceneSeq || !this.quizActive) return;
      this.quizLoading = false;
      if (!sol) {
        this.quizError = trst().quizSolarLoadError;
        this.renderQuizHud();
        this.hooks.onStateChange();
        return;
      }
      sol.closeCompare(false);
      sol.setCut(null, false);
      sol.setTmOpen(false);
      sol.setAxialAxis(null);
      sol.setScale(0, false);
      sol.setRateImmediate(0, false);
      this.applySolarQuizQuestion(sol, this.solarQuizQueue[0]);
      this.syncBodyClasses();
      this.renderQuizHud();
      sound.select();
      this.hooks.onStateChange();
      return;
    }

    // Earth / Geography 3D Map Quiz
    this.solarQuizQueue = [];
    this.hooks.releaseSolarStage();
    const pool =
      category === 'all' ? QUIZ_QUESTIONS : QUIZ_QUESTIONS.filter((q) => q.category === category);
    this.quizQueue = seededShuffle(pool, this.quizSeed).slice(0, Math.min(roundSize, pool.length));

    const k = this.hooks;
    k.clearSelection();
    k.collapseDocks();
    k.overlay.clearAll();
    if (k.physio.interior.active) k.setInterior(false);

    // Clean, distraction-free 3D globe tailored for map quiz
    k.sats.setVisible(false);
    k.quakes.setVisible(false);
    k.tectonics.setVisible(false);
    k.events.setVisible(false);
    k.setCloudsVisible(false);
    k.graticule.setVisible(false);
    k.setGeoTool('timezones', false, false);
    k.setGeoTool('seasons', false, false);
    k.setGeoTool('measure', false, false);
    relief.setExaggeration(2.2);

    // Set midday lighting over Europe/Africa/Asia so most of the globe is invitingly lit
    const now = new Date();
    clock.setRate(0);
    clock.jumpTo(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 9, 30, 0));
    k.rig.earthAngle = siderealAngle(clock.date());

    // Start smooth flight out right away while countries/physio assets ensure in parallel
    k.rig.flyTo({ kind: 'globe', lat: 25, lon: 34, dist: 3.1 }, 1.5);
    this.syncBodyClasses();
    this.renderAll();
    if (!fromUrl) this.hooks.onUrlChange?.('push');
    moveFocus(this.quizPromptEl.querySelector<HTMLElement>('.qp-question'));

    const [, , , , , , , countries, physio, , regions] = await Promise.allSettled([
      k.setPhysioLayers({ hydro: false, landforms: false, currents: false }, false),
      k.setClimateLayer('koppen', false, false),
      k.setClimateLayer('biomes', false, false),
      k.setClimateLayer('winds', false, false),
      k.setHumanLayer('cities', false),
      k.setHumanLayer('cables', false),
      k.setHumanLayer('trade', false),
      // The scoring geometry: country polygons, rivers & lakes, and the quiz region outlines.
      k.human.ensureCountries(),
      k.physio.ensure(),
      k.setHumanLayer('political', this.quizShowBorders),
      loadQuizRegions(),
    ]);
    if (seq !== this.sceneSeq || !this.quizActive) return;
    this.quizLoading = false;
    const why = (r: PromiseSettledResult<unknown>) => (r.status === 'rejected' ? String((r.reason as Error)?.message ?? r.reason) : null);
    const failed = [
      this.quizQueue.some((q) => q.geom === 'country') ? why(countries) : null,
      this.quizQueue.some((q) => q.riverId || q.lakeId) ? why(physio) : null,
      this.quizQueue.some((q) => q.regionId) ? why(regions) : null,
    ].filter((m): m is string => !!m);
    if (regions.status === 'fulfilled') this.quizRegions = regions.value;
    if (failed.length) {
      this.quizError = failed.join(' · ');
      console.error('[quiz] scoring data failed to load:', this.quizError);
      this.renderQuizHud();
      this.hooks.onStateChange();
      return;
    }

    k.human.selectCountry(null);
    k.refreshRail();
    sound.select();
    this.hooks.onStateChange();
  }

  stopQuiz(restore = true, fromUrl = false) {
    this.sceneSeq++;
    this.quizAdvancing = false;
    this.quizLoading = false;
    if (!this.quizActive) return;
    const wasSolar = this.quizIsSolar;
    this.quizActive = false;
    this.quizIsSolar = false;
    this.quizFinished = false;
    this.quizAnswered = null;
    this.solarQuizQueue = [];
    if (wasSolar) {
      const sol = this.hooks.getSolarStage();
      if (sol) {
        sol.setPickInterceptor(null, false);
        sol.setQuizBlind(false);
        sol.setQuizFeedback(null);
      }
      this.hooks.releaseSolarStage();
    }
    this.hooks.overlay.clearAll();
    this.hooks.human.selectCountry(null);
    if (restore) void this.restoreSnapshot();
    this.syncBodyClasses();
    this.renderAll();
    if (!fromUrl) this.hooks.onUrlChange?.('push');
    if (this.open && !this.inStage) moveFocus(this.hubEl.querySelector<HTMLElement>('.st-title'));
    this.hooks.onStateChange();
  }

  private applySolarQuizQuestion(sol: SolarMode, item: SolarQuizItem | undefined) {
    if (!item) return;
    sol.closeCompare(false);
    sol.setCut(null, false);
    sol.setTmOpen(false);
    sol.setAxialAxis(null);
    sol.setQuizFeedback(null);
    sol.setRateImmediate(0, false);

    const allLayers: SolarLayerKey[] = ['mainBelt', 'trojans', 'kuiper', 'comets', 'probes', 'heliosphere', 'habitableZone', 'orbits'];
    if (item.kind === 'solar-3d') {
      for (const key of allLayers) sol.setLayer(key, item.setup.layers[key] ?? (key === 'orbits'));
      sol.setQuizBlind(true);
      sol.setPickInterceptor((pickedId) => this.handleSolarQuizPick(pickedId), true);
      const f = item.setup.focus;
      if (f === 'system' || f === 'system-inner' || f === 'system-hz' || f === 'system-outer' || f === 'kuiper-view' || f === 'heliosphere-view') {
        sol.focusPreset(f);
      } else if (item.setup.zoomK != null || item.setup.el != null) {
        sol.flyToWithZoom(f, item.setup.zoomK ?? 1, item.setup.el);
      } else {
        sol.focus(f);
      }
    } else {
      // Conceptual MCQ: calm overview background, no blind picking
      for (const key of allLayers) sol.setLayer(key, key === 'orbits' || key === 'mainBelt' || key === 'kuiper');
      sol.setQuizBlind(false);
      sol.setPickInterceptor(null, false);
      sol.focusPreset('system');
    }
  }

  handleSolarQuizPick(pickedId: SolarPickId | null): boolean {
    if (!this.awaitingSolarQuizClick) return false;
    const item = this.solarQuizQueue[this.quizIndex];
    if (!item || item.kind !== 'solar-3d') return false;
    const scored = scoreSolar3DPick(item, pickedId);
    const points = this.quizHintShown ? Math.round(scored.rawPoints * (1 - HINT_PENALTY)) : scored.rawPoints;
    const hintPenalty = scored.rawPoints - points;

    if (scored.verdict === 'perfect' || scored.verdict === 'great') this.quizStreak++;
    else this.quizStreak = 0;
    if (this.quizStreak > this.quizBestStreakInRound) this.quizBestStreakInRound = this.quizStreak;
    this.quizScore += points;

    const rec: QuizAnswerRecord = {
      solarItem: item,
      guessLat: null,
      guessLon: null,
      distKm: null,
      inside: scored.verdict === 'perfect',
      pickedSolarId: pickedId,
      pickedSolarName: scored.pickedName,
      points,
      hintPenalty,
      verdict: scored.verdict,
    };
    this.quizAnswered = rec;
    this.quizHistory.push(rec);
    this.presentSolarQuizReveal(item, rec);
    if (scored.verdict === 'perfect') sound.correct();
    else sound.wrong();
    this.syncBodyClasses();
    this.renderQuizHud();
    moveFocus(this.quizFeedbackEl.querySelector<HTMLElement>('[data-quiz-next]'));
    return true;
  }

  handleMcqChoice(choiceIdx: number) {
    if (!this.quizAwaitingAnyAnswer || !this.quizIsSolar) return;
    const item = this.solarQuizQueue[this.quizIndex];
    if (!item || item.kind !== 'mcq') return;
    const correct = choiceIdx === item.correctIndex;
    const raw = correct ? 1000 : 0;
    const points = this.quizHintShown ? Math.round(raw * (1 - HINT_PENALTY)) : raw;
    const hintPenalty = raw - points;
    const verdict: Verdict = correct ? 'perfect' : 'miss';

    if (correct) this.quizStreak++;
    else this.quizStreak = 0;
    if (this.quizStreak > this.quizBestStreakInRound) this.quizBestStreakInRound = this.quizStreak;
    this.quizScore += points;

    const rec: QuizAnswerRecord = {
      solarItem: item,
      guessLat: null,
      guessLon: null,
      distKm: null,
      inside: correct,
      pickedChoiceIdx: choiceIdx,
      points,
      hintPenalty,
      verdict,
    };
    this.quizAnswered = rec;
    this.quizHistory.push(rec);

    const sol = this.hooks.getSolarStage();
    if (sol && item.solarPreview) this.applySolarPreview(sol, item.solarPreview);

    if (correct) sound.correct();
    else sound.wrong();
    this.syncBodyClasses();
    this.renderQuizHud();
    moveFocus(this.quizFeedbackEl.querySelector<HTMLElement>('[data-quiz-next]'));
  }

  private presentSolarQuizReveal(item: Solar3DQuestion, rec: QuizAnswerRecord) {
    const sol = this.hooks.getSolarStage();
    if (!sol) return;
    const lang = getLang();
    sol.setQuizBlind(false);
    sol.setPickInterceptor(null, false);
    sol.setQuizFeedback({
      target: item.targetId,
      guess: rec.pickedSolarId && rec.pickedSolarId !== item.targetId ? rec.pickedSolarId : null,
      color: '#6ff0a8',
      targetLabel: item.targetName[lang],
      guessLabel: rec.pickedSolarName?.[lang],
    });
    const f = item.reveal.focus;
    if (f === 'system' || f === 'system-inner' || f === 'system-hz' || f === 'system-outer' || f === 'kuiper-view' || f === 'heliosphere-view') {
      sol.focusPreset(f);
    } else if (item.reveal.zoomK != null) {
      sol.flyToWithZoom(f, item.reveal.zoomK);
    } else {
      sol.focus(f);
    }
  }

  async toggleQuizBorders() {
    if (!this.quizActive || this.quizIsSolar) return;
    const seq = this.sceneSeq;
    this.quizShowBorders = !this.quizShowBorders;
    this.renderQuizHud();
    // The human layer toggle is latest-wins, so rapid toggles settle on the last one.
    await this.hooks.setHumanLayer('political', this.quizShowBorders);
    if (seq === this.sceneSeq && this.quizActive) this.renderQuizHud();
  }

  showQuizHint() {
    if (!this.quizAwaitingAnyAnswer) return;
    this.quizHintShown = true;
    sound.tick();
    this.renderQuizHud();
  }

  /** Called by App when the user clicks the 3D Earth surface during an active quiz question. */
  handleQuizClick(lat: number, lon: number): boolean {
    if (!this.awaitingQuizClick) return false;
    const q = this.quizQueue[this.quizIndex];
    if (!q) return false;
    this.evaluateGuess(q, lat, lon);
    return true;
  }

  revealQuizAnswer() {
    if (!this.quizAwaitingAnyAnswer) return;
    if (this.quizIsSolar) {
      const item = this.solarQuizQueue[this.quizIndex];
      if (!item) return;
      this.quizStreak = 0;
      const rec: QuizAnswerRecord = {
        solarItem: item,
        guessLat: null,
        guessLon: null,
        distKm: null,
        inside: false,
        points: 0,
        hintPenalty: 0,
        verdict: 'skipped',
      };
      this.quizAnswered = rec;
      this.quizHistory.push(rec);
      if (item.kind === 'solar-3d') this.presentSolarQuizReveal(item, rec);
      else if (item.solarPreview) {
        const sol = this.hooks.getSolarStage();
        if (sol) this.applySolarPreview(sol, item.solarPreview);
      }
      sound.wrong();
      this.syncBodyClasses();
      this.renderQuizHud();
      moveFocus(this.quizFeedbackEl.querySelector<HTMLElement>('[data-quiz-next]'));
      return;
    }
    const q = this.quizQueue[this.quizIndex];
    if (!q) return;
    this.quizStreak = 0;
    const rec: QuizAnswerRecord = {
      question: q,
      guessLat: null,
      guessLon: null,
      distKm: null,
      inside: false,
      points: 0,
      hintPenalty: 0,
      verdict: 'skipped',
    };
    this.quizAnswered = rec;
    this.quizHistory.push(rec);
    this.presentQuizReveal(rec);
    sound.wrong();
    this.syncBodyClasses();
    this.renderQuizHud();
    moveFocus(this.quizFeedbackEl.querySelector<HTMLElement>('[data-quiz-next]'));
  }

  async nextQuizQuestion() {
    if (!this.quizActive || !this.quizAnswered || this.quizAdvancing) return;
    // Guard synchronously BEFORE any await so rapid double-Enter / double-click cannot skip questions
    this.quizAdvancing = true;
    const seq = ++this.sceneSeq;
    const queueLen = this.quizIsSolar ? this.solarQuizQueue.length : this.quizQueue.length;
    const wasLast = this.quizIndex + 1 >= queueLen;
    this.quizAnswered = null;
    this.quizHintShown = false;

    if (this.quizIsSolar) {
      const sol = this.hooks.getSolarStage();
      if (sol) {
        sol.setQuizFeedback(null);
        sol.setPickInterceptor(null, false);
        sol.setQuizBlind(false);
      }
      this.quizAdvancing = false;
      if (wasLast) {
        this.quizFinished = true;
        saveQuizRecord(this.quizCategory, this.quizRoundSize, this.quizScore, this.quizBestStreakInRound);
        sound.correct();
        this.syncBodyClasses();
        this.renderAll();
        moveFocus(this.quizSummaryEl.querySelector<HTMLElement>('.qs-title'));
        return;
      }
      this.quizIndex++;
      if (sol) this.applySolarQuizQuestion(sol, this.solarQuizQueue[this.quizIndex]);
      sound.tick();
      this.syncBodyClasses();
      this.renderQuizHud();
      moveFocus(this.quizPromptEl.querySelector<HTMLElement>('.qp-question'));
      return;
    }

    const k = this.hooks;
    k.overlay.clearAll();
    k.human.selectCountry(null);
    k.physio.select(null);

    // Turn off any reveal-only overlays cleanly before next question
    await Promise.allSettled([
      k.setClimateLayer('koppen', false, false),
      k.setClimateLayer('biomes', false, false),
      k.setHumanLayer('trade', false),
      k.setPhysioLayers({ hydro: false, landforms: false, currents: false }, false),
      k.setHumanLayer('political', this.quizShowBorders),
    ]);
    if (seq !== this.sceneSeq || !this.quizActive) return; // stopQuiz / a newer round already reset the lock
    this.quizAdvancing = false;

    if (wasLast) {
      this.quizFinished = true;
      saveQuizRecord(this.quizCategory, this.quizRoundSize, this.quizScore, this.quizBestStreakInRound);
      sound.correct();
      this.syncBodyClasses();
      this.renderAll();
      moveFocus(this.quizSummaryEl.querySelector<HTMLElement>('.qs-title'));
      return;
    }

    this.quizIndex++;
    // Gently pull back to global view so the student can orient themselves freely
    const v = k.rig.view;
    if (v.kind === 'globe' && v.dist < 2.55) {
      k.rig.flyTo({ kind: 'globe', lat: v.lat * 0.65, lon: v.lon, dist: 2.95 }, 1.2);
    }
    sound.tick();
    this.syncBodyClasses();
    this.renderQuizHud();
    moveFocus(this.quizPromptEl.querySelector<HTMLElement>('.qp-question'));
  }

  /** Every country entry sharing an ISO-3 code (e.g. AUS = mainland + Ashmore & Cartier + Coral Sea Islands). */
  private countryEntries(a3: string): Country[] {
    const list = this.hooks.human.countries.filter((c) => c.a3 === a3);
    if (!list.length) throw new Error(`quiz: country ${a3} is not in countries.json`);
    return list;
  }

  /**
   * Measure a click against a question's real geometry and score it. Pure: no round state is read or written
   * (beyond the loaded geometry), so the same code serves real clicks and the QA probe.
   */
  private measureGuess(q: QuizQuestion, lat: number, lon: number, hintUsed: boolean): QuizMeasure {
    const k = this.hooks;
    let inside = false;
    let distKm: number;
    let anchorLat = q.lat;
    let anchorLon = q.lon;
    const region = (kind: QuizRegion['kind']): QuizRegion => {
      if (!this.quizRegions) throw new Error('quiz: quiz_regions.json is not loaded');
      const r = this.quizRegions.get(q.regionId ?? '');
      if (!r || r.kind !== kind) throw new Error(`quiz: ${q.id} needs ${kind} region "${q.regionId}"`);
      return r;
    };
    const physio = () => {
      if (!k.physio.data) throw new Error('quiz: physio.json is not loaded');
      return k.physio.data;
    };

    switch (q.geom) {
      case 'country': {
        if (!q.countryA3) throw new Error(`quiz: ${q.id} has no countryA3`);
        if (k.human.political.status !== 'ready') throw new Error('quiz: country polygons are not loaded');
        const entries = this.countryEntries(q.countryA3);
        inside = k.human.countryAt(lat, lon)?.a3 === q.countryA3;
        if (inside) {
          distKm = 0;
        } else {
          const n = nearestOnLines(lat, lon, entries.flatMap((c) => c.rings), true);
          distKm = n.km;
          anchorLat = n.lat;
          anchorLon = n.lon;
        }
        break;
      }
      case 'lake': {
        const lake = physio().lakes.find((l) => l.id === q.lakeId);
        if (!lake) throw new Error(`quiz: ${q.id} lake "${q.lakeId}" not in physio.json`);
        const m = distanceToArea(lat, lon, lake.rings as LL[][]);
        ({ inside, km: distKm, lat: anchorLat, lon: anchorLon } = m);
        break;
      }
      case 'area': {
        const m = distanceToArea(lat, lon, region('area').rings ?? []);
        ({ inside, km: distKm, lat: anchorLat, lon: anchorLon } = m);
        break;
      }
      case 'line': {
        let lines: LL[][];
        if (q.regionId) {
          lines = region('line').lines ?? [];
        } else {
          const river = physio().rivers.find((r) => r.id === q.riverId);
          if (!river) throw new Error(`quiz: ${q.id} river "${q.riverId}" not in physio.json`);
          lines = river.lines as LL[][];
        }
        const n = nearestOnLines(lat, lon, lines, false);
        ({ km: distKm, lat: anchorLat, lon: anchorLon } = n);
        break;
      }
      case 'point':
        distKm = haversineKm(lat, lon, q.lat, q.lon);
        break;
    }

    const s = scoreGuess(q, distKm, inside, hintUsed);
    return { distKm, inside, anchorLat, anchorLon, verdict: s.verdict, points: s.points, hintPenalty: s.hintPenalty };
  }

  private evaluateGuess(q: QuizQuestion, lat: number, lon: number) {
    const m = this.measureGuess(q, lat, lon, this.quizHintShown);
    if (m.verdict === 'perfect' || m.verdict === 'great') this.quizStreak++;
    else this.quizStreak = 0;
    if (this.quizStreak > this.quizBestStreakInRound) this.quizBestStreakInRound = this.quizStreak;
    this.quizScore += m.points;

    const rec: QuizAnswerRecord = {
      question: q,
      guessLat: lat,
      guessLon: lon,
      distKm: m.distKm,
      inside: m.inside,
      points: m.points,
      hintPenalty: m.hintPenalty,
      verdict: m.verdict,
    };
    this.quizAnswered = rec;
    this.quizHistory.push(rec);

    this.presentQuizReveal(rec, m.anchorLat, m.anchorLon);
    if (m.verdict === 'perfect' || m.verdict === 'great') sound.correct();
    else sound.wrong();

    this.syncBodyClasses();
    this.renderQuizHud();
    moveFocus(this.quizFeedbackEl.querySelector<HTMLElement>('[data-quiz-next]'));
  }

  /**
   * QA probe (scripts/verify_p0.mjs): scores fixed clicks with the live geometry WITHOUT touching the round.
   * Needs a running quiz whose data has loaded (e.g. ?quiz=countries).
   */
  /** QA hook (scripts/verify_p0.mjs): put a given question in the current slot so a real on-screen click can be shown. */
  __p0Place(id: string) {
    if (!this.quizActive || this.quizLoading || this.quizAnswered) throw new Error('__p0Place: needs an open, unanswered quiz question');
    const q = QUIZ_QUESTIONS.find((x) => x.id === id);
    if (!q) throw new Error(`__p0Place: question ${id} missing`);
    this.quizQueue[this.quizIndex] = q;
    this.renderAll();
  }

  __p0Probe() {
    if (!this.quizActive || this.quizLoading) throw new Error('__p0Probe: start a quiz and wait for it to load');
    const byId = (id: string) => {
      const q = QUIZ_QUESTIONS.find((x) => x.id === id);
      if (!q) throw new Error(`__p0Probe: question ${id} missing`);
      return q;
    };
    const pick = ({ verdict, points }: QuizMeasure) => ({ verdict, points });
    const aze = byId('c-aze');
    const sahara = byId('cb-sahara');
    const kura = byId('mr-kura');
    // A point exactly on the Kura polyline: the nearest line point to the question's representative point.
    const river = this.hooks.physio.data?.rivers.find((r) => r.id === kura.riverId);
    if (!river) throw new Error('__p0Probe: Kura line not loaded');
    const onKura = nearestOnLines(kura.lat, kura.lon, river.lines as LL[][], false);
    const yerevan = { lat: 40.18, lon: 44.51 }; // inside Armenia, ~60 km from Azerbaijan (Nakhchivan)
    if (this.hooks.human.countryAt(yerevan.lat, yerevan.lon)?.a3 !== 'ARM') throw new Error('__p0Probe: Yerevan is not inside ARM');
    const recordKeys = [...new Set([...Object.keys(loadQuizRecords()), quizRecordKey(this.quizCategory, this.quizRoundSize)])];
    return {
      inside: pick(this.measureGuess(aze, aze.lat, aze.lon, false)),
      neighbour: { ...pick(this.measureGuess(aze, yerevan.lat, yerevan.lon, false)), distKm: Math.round(this.measureGuess(aze, yerevan.lat, yerevan.lon, false).distKm) },
      area: pick(this.measureGuess(sahara, sahara.lat, sahara.lon, false)),
      river: pick(this.measureGuess(kura, onKura.lat, onKura.lon, false)),
      hint: pick(this.measureGuess(aze, aze.lat, aze.lon, true)),
      recordKeys,
    };
  }

  /** Geometry drawn on reveal for non-country targets (countries use the political layer's highlight). */
  private targetOutline(q: QuizQuestion): { lines: LL[][]; closed: boolean } | null {
    if (q.geom === 'area' || (q.geom === 'line' && q.regionId)) {
      const r = this.quizRegions?.get(q.regionId ?? '');
      if (!r) return null;
      return r.kind === 'area' ? { lines: r.rings ?? [], closed: true } : { lines: r.lines ?? [], closed: false };
    }
    if (q.geom === 'line' && q.riverId) {
      const r = this.hooks.physio.data?.rivers.find((x) => x.id === q.riverId);
      return r ? { lines: r.lines as LL[][], closed: false } : null;
    }
    if (q.geom === 'lake') {
      const l = this.hooks.physio.data?.lakes.find((x) => x.id === q.lakeId);
      return l ? { lines: l.rings as LL[][], closed: true } : null;
    }
    return null;
  }

  private presentQuizReveal(rec: QuizAnswerRecord, anchorLat?: number, anchorLon?: number) {
    const k = this.hooks;
    const s = trst();
    const lang = getLang();
    const q = rec.question;
    if (!q) return;
    const seq = this.sceneSeq;

    // Highlight country outline if it's a country question
    if (q.geom === 'country' && q.countryA3) {
      // Highlight the largest entry with this code (byA3 keeps the last one, e.g. a remote AUS islet).
      const c = this.countryEntries(q.countryA3).reduce((a, b) =>
        b.rings.reduce((n, r) => n + r.length, 0) > a.rings.reduce((n, r) => n + r.length, 0) ? b : a,
      );
      if (!k.human.political.visible) {
        void k.setHumanLayer('political', true).then(() => {
          if (seq !== this.sceneSeq || !this.quizActive) {
            void k.setHumanLayer('political', this.quizShowBorders);
          }
        });
      }
      k.human.selectCountry(c);
    }

    // Draw the outline that was scored (ranges, deserts, biomes, climate zones, straits, canals, trench, rivers, lakes).
    const outline = this.targetOutline(q);
    if (outline) k.overlay.setQuizOutline(outline.lines, outline.closed, '#6ff0a8');

    // Optional educational overlay on reveal (guarded so rapid Next/Quit never leaks an overlay)
    const guardedReveal = (p: Promise<unknown>, undo: () => Promise<unknown>) => {
      void p.then(() => {
        if (seq !== this.sceneSeq || !this.quizActive || this.quizAnswered !== rec) {
          void undo();
        }
      });
    };
    if (q.revealOverlay === 'koppen') {
      guardedReveal(k.setClimateLayer('koppen', true, false), () => k.setClimateLayer('koppen', false, false));
    } else if (q.revealOverlay === 'biomes') {
      guardedReveal(k.setClimateLayer('biomes', true, false), () => k.setClimateLayer('biomes', false, false));
    } else if (q.revealOverlay === 'trade') {
      guardedReveal(k.setHumanLayer('trade', true), () => k.setHumanLayer('trade', false));
    } else if (q.revealOverlay === 'hydro') {
      guardedReveal(k.setPhysioLayers({ hydro: true }, false), () => k.setPhysioLayers({ hydro: false }, false));
    }

    // 3D markers & great-circle error arc (arc lands on exact measured anchor point so distance & arc match)
    const guessColor =
      rec.verdict === 'perfect' || rec.verdict === 'great'
        ? '#6ff0a8'
        : rec.verdict === 'close'
          ? '#f2b45a'
          : '#ff6a5a';

    const tLat = rec.inside ? q.lat : (anchorLat ?? q.lat);
    const tLon = rec.inside ? q.lon : (anchorLon ?? q.lon);
    const showArc = rec.guessLat != null && rec.guessLon != null && !rec.inside && (rec.distKm ?? 0) > 25;

    k.overlay.setQuizResult({
      guess:
        rec.guessLat != null && rec.guessLon != null && showArc
          ? { lat: rec.guessLat, lon: rec.guessLon, label: s.quizYourGuess, color: guessColor }
          : null,
      target: {
        lat: q.lat,
        lon: q.lon,
        label: q.targetName[lang],
        color: '#6ff0a8',
      },
      arcEnd: { lat: tLat, lon: tLon },
      arcLabel: showArc && rec.distKm != null ? `${fmtKm(rec.distKm)} km` : null,
      guessColor,
    });

    // Always fly to the correct location when missed/close/skipped, or smoothly frame it when correct!
    if (rec.verdict === 'miss' || rec.verdict === 'close' || rec.verdict === 'skipped') {
      k.rig.flyTo({ kind: 'globe', lat: q.lat, lon: q.lon, dist: q.revealDist }, 2.0);
    } else {
      // Gentle framing zoom on correct hit
      k.rig.flyTo({ kind: 'globe', lat: tLat, lon: tLon, dist: Math.min(2.2, Math.max(1.55, q.revealDist)) }, 1.4);
    }
  }

  // ============================================================================
  // KEYBOARD SHORTCUTS
  // ============================================================================
  handleKeydown(e: KeyboardEvent): boolean {
    if (!this.open) return false;
    const k = e.key.toLowerCase();
    const onControl = isInteractiveTarget(e.target);

    if (this.activeLesson) {
      if (k === 'escape') {
        this.stopLesson(true);
        return true;
      }
      if (this.lessonCheckActive && !this.lessonCheckDone) {
        if (!this.lessonCheckAnswered && !onControl && ['1', '2', '3', '4'].includes(k)) {
          e.preventDefault();
          this.answerLessonCheck(Number(k) - 1);
          return true;
        }
        if ((k === ' ' || k === 'enter') && !onControl && this.lessonCheckAnswered) {
          e.preventDefault();
          this.nextLessonCheck();
          return true;
        }
        return false;
      }
      if (k === 'arrowright') {
        e.preventDefault();
        if (!this.lessonCompleted) void this.goToLessonStep(this.lessonStep + 1);
        return true;
      }
      if (k === 'arrowleft') {
        e.preventDefault();
        if (this.lessonCompleted) void this.goToLessonStep(this.activeLesson.stops.length - 1);
        else if (this.lessonStep > 0) void this.goToLessonStep(this.lessonStep - 1);
        return true;
      }
      // Never steal Space from a focused button / link / tab (let native button activation run!)
      if (k === ' ' && !onControl) {
        e.preventDefault();
        this.toggleLessonAutoPlay();
        return true;
      }
    }

    if (this.quizActive) {
      if (k === 'escape') {
        this.stopQuiz(true);
        return true;
      }
      // Never steal Space or Enter from a focused button (e.g. Quit quiz, A+ Large, Next question)
      if ((k === ' ' || k === 'enter') && !onControl && this.quizAnswered && !this.quizFinished) {
        e.preventDefault();
        void this.nextQuizQuestion();
        return true;
      }
      if (this.quizAwaitingAnyAnswer && this.quizIsSolar && !onControl && ['1', '2', '3', '4'].includes(k)) {
        const cur = this.solarQuizQueue[this.quizIndex];
        if (cur?.kind === 'mcq') {
          e.preventDefault();
          this.handleMcqChoice(Number(k) - 1);
          return true;
        }
      }
      if (k === 'h' && this.quizAwaitingAnyAnswer) {
        e.preventDefault();
        this.showQuizHint();
        return true;
      }
    }

    return false;
  }

  // ============================================================================
  // RENDERERS
  // ============================================================================
  renderAll() {
    if (!this.open) return;
    this.hubEl.hidden = this.inStage;
    this.stageEl.hidden = !this.activeLesson;
    this.quizPromptEl.hidden = !this.quizActive || this.quizFinished;
    this.quizFeedbackEl.hidden = !this.quizActive || this.quizFinished || !this.quizAnswered;
    this.quizSummaryEl.hidden = !this.quizActive || !this.quizFinished;

    if (!this.inStage) this.renderHub();
    if (this.activeLesson) this.renderStage();
    if (this.quizActive) this.renderQuizHud();
  }

  private renderHub() {
    const s = trst();
    const lang = getLang();
    const activeEl = document.activeElement instanceof HTMLElement && this.hubEl.contains(document.activeElement) ? document.activeElement : null;
    const hubFocusKey = activeEl
      ? [
          'data-hub-ctl',
          'data-hub-tab',
          'data-lesson-domain',
          'data-quiz-cat',
          'data-quiz-len',
          'data-quiz-new-seed',
          'data-quiz-share-link',
          'data-teacher-import-toggle',
          'data-start-lesson',
          'data-restart-lesson',
          'data-start-quiz',
        ]
          .map((attr) => {
            const v = activeEl.getAttribute(attr);
            return v !== null ? `[${attr}="${v}"]` : null;
          })
          .find(Boolean) ?? null
      : null;

    const header = h(
      'div.st-head',
      {},
      h(
        'div.st-head-copy',
        {},
        h('h2.st-title', {}, s.studioTitle),
        h('p.st-sub', {}, s.studioSubtitle),
      ),
      h(
        'div.st-head-ctls',
        {},
        h(
          'button.st-pill',
          {
            type: 'button',
            'data-hub-ctl': 'projector',
            'aria-pressed': String(this.projector),
            title: s.projectorTitle,
            onclick: () => {
              this.toggleProjector();
              sound.tick();
            },
          },
          s.projectorBtn,
        ),
        h(
          'button.st-pill',
          {
            type: 'button',
            'data-hub-ctl': 'layers',
            'aria-pressed': String(this.peekLayers),
            title: s.layersPeekTitle,
            onclick: () => {
              this.togglePeekLayers();
              sound.tick();
            },
          },
          svgIcon(ICONS.layers, 13),
          s.layersPeekBtn,
        ),
      ),
    );

    const tabs = h(
      'div.st-tabs',
      { role: 'tablist' },
      h(
        'button.st-tab',
        {
          type: 'button',
          role: 'tab',
          'data-hub-tab': 'lessons',
          'aria-selected': String(this.hubTab === 'lessons'),
          onclick: () => {
            this.hubTab = 'lessons';
            sound.tick();
            this.renderHub();
          },
        },
        svgIcon(ICONS.book, 14),
        s.tabLessons,
      ),
      h(
        'button.st-tab',
        {
          type: 'button',
          role: 'tab',
          'data-hub-tab': 'quiz',
          'aria-selected': String(this.hubTab === 'quiz'),
          onclick: () => {
            this.hubTab = 'quiz';
            sound.tick();
            this.renderHub();
          },
        },
        svgIcon(ICONS.target, 14),
        s.tabQuiz,
      ),
    );

    const body = h('div.st-body');

    if (this.hubTab === 'lessons') {
      body.append(h('p.st-intro', {}, s.lessonsIntro));
      const earthCount = LESSONS.filter((l) => (l.domain ?? 'earth') === 'earth').length;
      const solarCount = LESSONS.filter((l) => l.domain === 'solar').length;
      const domainBar = h(
        'div.st-domain-bar',
        { role: 'group' },
        ...(
          [
            ['all', `${s.domainAll} (${LESSONS.length})`],
            ['earth', `${s.domainEarth} (${earthCount})`],
            ['solar', `${s.domainSolar} (${solarCount})`],
          ] as [LessonDomainFilter, string][]
        ).map(([dom, label]) =>
          h(
            'button.st-pill',
            {
              type: 'button',
              'data-lesson-domain': dom,
              'aria-pressed': String(this.lessonDomainFilter === dom),
              onclick: () => {
                this.lessonDomainFilter = dom;
                sound.tick();
                this.renderHub();
              },
            },
            label,
          ),
        ),
      );
      body.append(domainBar);

      const progressAll = loadLessonProgressAll();
      const filteredLessons = LESSONS.filter((pack) =>
        this.lessonDomainFilter === 'all' ? true : (pack.domain ?? 'earth') === this.lessonDomainFilter,
      );
      const grid = h('div.st-lesson-grid');
      for (const pack of filteredLessons) {
        const prog = progressAll[pack.id];
        const canResume = !!prog && !prog.completed && prog.step > 0 && prog.step < pack.stops.length;
        const done = !!prog?.completed;
        const badge = done
          ? h('span.st-lc-badge.done', { 'data-lesson-completed': pack.id }, s.lessonCompletedBadge)
          : canResume
            ? h('span.st-lc-badge.prog.num', { 'data-lesson-progress': String(prog.step + 1) }, `${prog.step + 1}/${pack.stops.length}`)
            : pack.featured
              ? h('span.st-lc-badge', {}, s.lessonFeaturedBadge)
              : '';
        const primaryLabel = canResume
          ? s.lessonResume(prog.step + 1, pack.stops.length)
          : done
            ? s.lessonRestart
            : s.lessonStart;
        const currLine =
          pack.grade || pack.curriculum
            ? h(
                'div.st-lc-curr',
                {},
                pack.domain === 'solar' ? h('span.st-curr-pill.solar', {}, s.domainSolar) : h('span.st-curr-pill.earth', {}, s.domainEarth),
                pack.grade ? h('span.st-curr-pill', {}, pack.grade[lang]) : '',
                pack.curriculum ? h('span.st-curr-pill.muted', {}, pack.curriculum[lang]) : '',
              )
            : '';
        const card = h(
          'article.st-lesson-card',
          { style: `--la:${pack.accent}`, 'data-lesson-id': pack.id, 'data-lesson-domain-card': pack.domain ?? 'earth' },
          h(
            'div.st-lc-top',
            {},
            h('span.st-lc-sub', {}, pack.subtitle[lang]),
            badge,
          ),
          currLine,
          h('h3.st-lc-title', {}, pack.title[lang]),
          h('p.st-lc-desc', {}, pack.summary[lang]),
          h(
            'div.st-lc-tags',
            {},
            ...pack.tags.map((t) => h('span.st-tag', {}, t[lang])),
          ),
          h(
            'div.st-lc-foot',
            {},
            h(
              'span.st-lc-meta.num',
              {},
              `${s.lessonStepsCount(pack.stops.length)} · ${s.lessonMinutes(pack.minutes)}${pack.checkQuestions?.length ? ` · ${s.lessonCheckCountTag(pack.checkQuestions.length)}` : ''}`,
            ),
            h(
              'div.st-lc-btns',
              {},
              canResume
                ? h(
                    'button.st-pill.st-lc-restart',
                    {
                      type: 'button',
                      'data-restart-lesson': pack.id,
                      onclick: () => void this.startLesson(pack.id, 0),
                    },
                    svgIcon(ICONS.refresh, 11),
                    s.lessonFromStart,
                  )
                : '',
              h(
                'button.btn.primary.st-start-btn',
                {
                  type: 'button',
                  'data-start-lesson': pack.id,
                  onclick: () => void this.startLesson(pack.id, canResume ? prog.step : 0),
                },
                svgIcon(ICONS.play, 12),
                primaryLabel,
              ),
            ),
          ),
        );
        grid.append(card);
      }
      body.append(grid);
    } else {
      const best = loadQuizRecords()[quizRecordKey(this.quizCategory, this.quizRoundSize)] ?? { score: 0, streak: 0 };
      body.append(h('p.st-intro', {}, s.quizIntro));

      const records = h(
        'div.st-records',
        { 'data-quiz-record': quizRecordKey(this.quizCategory, this.quizRoundSize) },
        h('div.st-rec-for', {}, s.quizRecordFor(s.quizCategories[this.quizCategory].label, this.quizRoundSize)),
        h(
          'div.st-rec',
          {},
          h('span.st-rec-k', {}, s.quizBestScore),
          h('b.st-rec-v.num', {}, best.score > 0 ? nf0.format(best.score) : s.quizNoRecord),
        ),
        h(
          'div.st-rec',
          {},
          h('span.st-rec-k', {}, s.quizBestStreak),
          h('b.st-rec-v.num', {}, best.streak > 0 ? `${nf0.format(best.streak)}×` : s.quizNoRecord),
        ),
      );

      const earthCatIds: QuizCategoryId[] = [
        'all',
        'countries',
        'capitals',
        'mountains-rivers',
        'straits-seas',
        'climate-biomes',
      ];
      const solarCatIds: QuizCategoryId[] = ['solar-all', 'solar-planets', 'solar-moons', 'solar-concepts'];

      const makeCatBtn = (cid: QuizCategoryId) => {
        const meta = s.quizCategories[cid];
        const count = isSolarQuizCategory(cid)
          ? solarQuizPool(cid).length
          : cid === 'all'
            ? QUIZ_QUESTIONS.length
            : QUIZ_QUESTIONS.filter((q) => q.category === cid).length;
        return h(
          `button.st-cat-btn${isSolarQuizCategory(cid) ? '.solar-cat' : ''}`,
          {
            type: 'button',
            'data-quiz-cat': cid,
            'aria-pressed': String(this.quizCategory === cid),
            onclick: () => {
              this.quizCategory = cid;
              sound.tick();
              this.renderHub();
            },
          },
          h('div.st-cat-head', {}, h('b', {}, meta.label), h('span.num', {}, String(count))),
          h('p', {}, meta.desc),
        );
      };

      const earthCatGrid = h('div.st-cat-grid', {}, ...earthCatIds.map(makeCatBtn));
      const solarCatGrid = h('div.st-cat-grid', {}, ...solarCatIds.map(makeCatBtn));

      const rounds = h(
        'div.st-rounds',
        {},
        h('span.st-rounds-lbl', {}, s.quizRoundsLabel),
        h(
          'div.st-rounds-btns',
          {},
          ...QUIZ_ROUND_SIZES.map((n) =>
            h(
              'button.st-pill',
              {
                type: 'button',
                'data-quiz-len': String(n),
                'aria-pressed': String(this.quizRoundSize === n),
                onclick: () => {
                  this.quizRoundSize = n;
                  sound.tick();
                  this.renderHub();
                },
              },
              s.quizQuestionsUnit(n),
            ),
          ),
        ),
      );

      const teacherCopied = Date.now() < this.hubTeacherCopiedUntil;
      const teacherBar = h(
        'div.st-teacher-bar',
        {},
        h(
          'div.st-seed-info',
          {},
          h('span.st-seed-lbl', {}, s.quizSeedLabel),
          h('code.st-seed-val.num', { 'data-quiz-seed': this.hubSeed }, this.hubSeed),
          h(
            'button.st-pill',
            {
              type: 'button',
              'data-quiz-new-seed': '1',
              onclick: () => {
                this.hubSeed = generateSeed();
                sound.tick();
                this.renderHub();
              },
            },
            svgIcon(ICONS.refresh, 11),
            s.quizNewSeedBtn,
          ),
        ),
        h(
          'div.st-teacher-btns',
          {},
          h(
            'button.st-pill',
            {
              type: 'button',
              'data-quiz-share-link': '1',
              onclick: () => {
                const url = buildTeacherQuizUrl(this.quizCategory, this.quizRoundSize, this.hubSeed, getLang());
                void copyTextSafe(url).then((ok) => {
                  if (!ok) return;
                  this.hubTeacherCopiedUntil = Date.now() + 2200;
                  sound.tick();
                  this.renderHub();
                  setTimeout(() => {
                    if (Date.now() >= this.hubTeacherCopiedUntil && this.open && !this.inStage) this.renderHub();
                  }, 2300);
                });
              },
            },
            svgIcon(ICONS.link, 12),
            teacherCopied ? s.quizTeacherLinkCopied : s.quizTeacherLinkBtn,
          ),
          h(
            'button.st-pill',
            {
              type: 'button',
              'data-teacher-import-toggle': '1',
              'aria-expanded': String(this.importOpen),
              onclick: () => {
                this.importOpen = !this.importOpen;
                sound.tick();
                this.renderHub();
              },
            },
            s.quizImportBtn,
          ),
        ),
      );

      const importBox = this.importOpen ? this.renderTeacherImportBox() : null;

      const startBtn = h(
        'button.btn.primary.st-quiz-launch',
        {
          type: 'button',
          'data-start-quiz': '1',
          onclick: () => void this.startQuiz(this.quizCategory, this.quizRoundSize, false, this.hubSeed),
        },
        svgIcon(ICONS.target, 15),
        s.quizStartBtn,
      );

      body.append(
        records,
        h('div.st-sec-lbl', {}, s.quizGroupEarth),
        earthCatGrid,
        h('div.st-sec-lbl', {}, s.quizGroupSolar),
        solarCatGrid,
        rounds,
        teacherBar,
        importBox ?? '',
        startBtn,
      );
    }

    this.hubEl.replaceChildren(header, tabs, body);
    if (activeEl && hubFocusKey) {
      moveFocus(this.hubEl.querySelector<HTMLElement>(hubFocusKey) ?? this.hubEl.querySelector<HTMLElement>('.st-title'));
    }
  }

  private renderTeacherImportBox(): HTMLElement {
    const s = trst();
    const lang = getLang();
    const ta = h('textarea.st-import-ta', {
      rows: 3,
      placeholder: s.quizImportPlaceholder,
      'data-teacher-import-input': '1',
      oninput: (e: Event) => {
        this.importRaw = (e.target as HTMLTextAreaElement).value;
      },
    }) as HTMLTextAreaElement;
    ta.value = this.importRaw;

    const verify = () => {
      const lines = this.importRaw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const valid: (StudentResultPayload & { code: string })[] = [];
      let invalid = 0;
      for (const line of lines) {
        const parsed = decodeResultCode(line);
        if (parsed) valid.push({ ...parsed, code: line });
        else invalid++;
      }
      this.importVerified = valid;
      this.importInvalidCount = invalid;
      sound.tick();
      this.renderHub();
    };

    const status =
      this.importVerified.length || this.importInvalidCount
        ? h('div.st-import-status.num', { 'data-teacher-import-status': '1' }, s.quizImportValidCount(this.importVerified.length, this.importInvalidCount))
        : null;

    const table = this.importVerified.length
      ? h(
          'ul.st-import-list',
          {},
          ...this.importVerified.map((r) =>
            h(
              'li.num',
              {},
              h('b', {}, r.student || (lang === 'az' ? 'Adsız' : 'Anonymous')),
              h('span', {}, r.topicId),
              h('span', {}, `${r.hits}/${r.total}`),
              h('span', {}, `${r.score}/${r.maxScore} (${r.grade})`),
            ),
          ),
        )
      : null;

    return h(
      'div.st-import-box',
      { 'data-teacher-import-box': '1' },
      h('div.st-import-head', {}, s.quizImportTitle),
      ta,
      h(
        'div.st-import-acts',
        {},
        h('button.st-pill', { type: 'button', 'data-teacher-import-verify': '1', onclick: verify }, s.quizImportVerifyBtn),
        this.importVerified.length
          ? h(
              'button.btn.primary',
              {
                type: 'button',
                'data-teacher-import-csv': '1',
                onclick: () => {
                  const csv = buildResultCsv(this.importVerified, lang, true);
                  downloadCsvFile(`orbital-atlas-class-${new Date().toISOString().slice(0, 10)}.csv`, csv);
                  sound.tick();
                },
              },
              s.quizImportDownloadCsv,
            )
          : '',
      ),
      status ?? '',
      table ?? '',
    );
  }

  private renderResultExportCard(
    payload: StudentResultPayload,
    topicLabel: string,
    teacherUrl: string,
    onRefresh: () => void,
  ): HTMLElement {
    const s = trst();
    const lang = getLang();
    const fullPayload: StudentResultPayload = { ...payload, student: this.studentName || undefined };
    const code = encodeResultCode(fullPayload);
    const codeEl = h('code.st-result-code.num', { 'data-result-code': '1' }, code);

    const flash = (tag: string) => {
      this.resultCopiedTag = tag;
      sound.tick();
      onRefresh();
      window.setTimeout(() => {
        if (this.resultCopiedTag === tag) {
          this.resultCopiedTag = '';
          onRefresh();
        }
      }, 2000);
    };

    const nameIn = h('input.st-student-in', {
      type: 'text',
      maxlength: 48,
      'data-student-name': '1',
      placeholder: s.quizStudentNamePlaceholder,
      'aria-label': s.quizStudentNameLabel,
      oninput: (e: Event) => {
        this.studentName = (e.target as HTMLInputElement).value;
        try {
          sessionStorage.setItem('orbital-atlas-student-name', this.studentName);
        } catch {
          /* ignore */
        }
        const nextPayload: StudentResultPayload = { ...payload, student: this.studentName || undefined };
        codeEl.textContent = encodeResultCode(nextPayload);
      },
    }) as HTMLInputElement;
    nameIn.value = this.studentName;

    return h(
      'div.st-result-box',
      { 'data-result-export': '1' },
      h('div.st-result-head', {}, s.quizResultCodeTitle),
      h('label.st-student-row', {}, h('span', {}, s.quizStudentNameLabel), nameIn),
      codeEl,
      h(
        'div.st-result-acts',
        {},
        h(
          'button.st-pill',
          {
            type: 'button',
            'data-copy-result-code': '1',
            onclick: () => {
              const latest = encodeResultCode({ ...payload, student: this.studentName || undefined });
              void copyTextSafe(latest).then((ok) => ok && flash('code'));
            },
          },
          svgIcon(ICONS.link, 12),
          this.resultCopiedTag === 'code' ? s.quizCopiedToast : s.quizCopyCodeBtn,
        ),
        h(
          'button.st-pill',
          {
            type: 'button',
            'data-copy-result-csv': '1',
            onclick: () => {
              const latestPayload = { ...payload, student: this.studentName || undefined };
              const latestCode = encodeResultCode(latestPayload);
              const latestCsv = buildResultCsv([{ ...latestPayload, code: latestCode, topicLabel }], lang, false);
              void copyTextSafe(latestCsv).then((ok) => ok && flash('csv'));
            },
          },
          this.resultCopiedTag === 'csv' ? s.quizCopiedToast : s.quizCopyCsvBtn,
        ),
        h(
          'button.st-pill',
          {
            type: 'button',
            'data-download-result-csv': '1',
            onclick: () => {
              const latestPayload = { ...payload, student: this.studentName || undefined };
              const latestCode = encodeResultCode(latestPayload);
              const latestCsv = buildResultCsv([{ ...latestPayload, code: latestCode, topicLabel }], lang, true);
              downloadCsvFile(`orbital-atlas-${payload.topicId}-${payload.seed}.csv`, latestCsv);
              sound.tick();
            },
          },
          s.quizDownloadCsvBtn,
        ),
        h(
          'button.st-pill',
          {
            type: 'button',
            'data-copy-teacher-link': '1',
            onclick: () => void copyTextSafe(teacherUrl).then((ok) => ok && flash('link')),
          },
          svgIcon(ICONS.link, 12),
          this.resultCopiedTag === 'link' ? s.quizTeacherLinkCopied : s.quizTeacherLinkBtn,
        ),
      ),
    );
  }

  private copyLessonLink() {
    const url = location.href;
    const markCopied = () => {
      this.lessonLinkCopiedUntil = Date.now() + 2000;
      sound.tick();
      this.renderStage();
      setTimeout(() => {
        if (Date.now() >= this.lessonLinkCopiedUntil) this.renderStage();
      }, 2100);
    };
    const fallbackCopy = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
        document.body.append(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        if (ok) markCopied();
      } catch {
        /* clipboard unavailable */
      }
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url).then(markCopied, fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  private renderStage() {
    const pack = this.activeLesson;
    if (!pack) return;
    const s = trst();
    const lang = getLang();
    this.stageEl.style.setProperty('--la', pack.accent);

    // Preserve keyboard focus inside the lesson card across DOM re-renders (never drop focus to document.body)
    const activeEl = document.activeElement instanceof HTMLElement && this.stageEl.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = activeEl
      ? ['data-lesson-next', 'data-lesson-prev', 'data-lesson-auto', 'data-lesson-pace', 'data-lesson-share', 'data-lesson-proj', 'data-lesson-refocus', 'data-lesson-dot', 'data-exit-lesson']
          .map((attr) => {
            const v = activeEl.getAttribute(attr);
            return v !== null ? `[${attr}="${v}"]` : null;
          })
          .find(Boolean) ?? null
      : null;

    if (this.lessonCompleted) {
      if (this.lessonCheckActive && pack.checkQuestions?.length) {
        this.renderLessonCheck(pack);
        return;
      }
      const hasCheck = !!pack.checkQuestions?.length;
      this.stageEl.replaceChildren(
        h(
          'div.st-stage-top',
          {},
          h('span.st-stage-kicker', {}, pack.title[lang]),
          h(
            'button.st-pill',
            {
              type: 'button',
              'data-exit-lesson': '1',
              onclick: () => this.stopLesson(true),
            },
            svgIcon(ICONS.close, 13),
            s.lessonExit,
          ),
        ),
        h('h2.st-stage-title', { tabindex: '-1' }, s.lessonCompletedTitle),
        h('p.st-stage-body', {}, s.lessonCompletedBody(pack.title[lang])),
        h(
          'div.st-stage-actions',
          {},
          hasCheck
            ? h(
                'button.btn.primary',
                {
                  type: 'button',
                  'data-lesson-check-start': '1',
                  onclick: () => this.startLessonCheck(),
                },
                svgIcon(ICONS.book, 14),
                `${s.lessonCheckStart} (${pack.checkQuestions!.length})`,
              )
            : '',
          h(
            hasCheck ? 'button.btn' : 'button.btn.primary',
            {
              type: 'button',
              'data-lesson-try-quiz': '1',
              onclick: () => void this.startQuiz(pack.quizCategory, 5),
            },
            svgIcon(ICONS.target, 14),
            pack.domain === 'solar' ? s.lessonTrySolarQuiz : s.lessonTryQuiz,
          ),
          h(
            'button.btn',
            {
              type: 'button',
              onclick: () => void this.goToLessonStep(0),
            },
            svgIcon(ICONS.refresh, 13),
            s.lessonRestart,
          ),
          h(
            'button.btn',
            {
              type: 'button',
              onclick: () => this.stopLesson(true),
            },
            s.lessonBackToStudio,
          ),
        ),
      );
      if (activeEl) moveFocus(this.stageEl.querySelector<HTMLElement>('.st-stage-title'));
      return;
    }

    const stop = pack.stops[this.lessonStep];
    const activeLayerKeys = layerBadgesForStop(stop);
    const autoSec = this.currentStopAutoSec();
    const linkCopied = Date.now() < this.lessonLinkCopiedUntil;

    // Step dots bar
    const dots = h(
      'div.st-dots',
      { role: 'tablist' },
      ...pack.stops.map((st, idx) =>
        h(`button.st-dot${idx < this.lessonStep ? '.done' : ''}`, {
          type: 'button',
          'data-lesson-dot': String(idx),
          title: `${idx + 1}. ${st.title[lang]}`,
          'aria-label': `${idx + 1}. ${st.title[lang]}`,
          'aria-selected': String(idx === this.lessonStep),
          onclick: () => void this.goToLessonStep(idx),
        }),
      ),
    );

    const topBar = h(
      'div.st-stage-top',
      {},
      h(
        'div.st-stage-id',
        {},
        h('span.st-stage-dot'),
        h('span.st-stage-pack', {}, pack.title[lang]),
        h('span.st-stage-count.num', {}, s.lessonStepOf(this.lessonStep + 1, pack.stops.length)),
      ),
      h(
        'div.st-stage-mini',
        {},
        h(
          'button.st-pill',
          {
            type: 'button',
            'data-lesson-share': '1',
            title: s.lessonShareLink,
            'aria-label': linkCopied ? s.lessonLinkCopied : s.lessonShareLink,
            onclick: () => this.copyLessonLink(),
          },
          svgIcon(ICONS.link, 12),
          linkCopied ? s.lessonLinkCopied : s.lessonShareLink,
        ),
        h(
          'button.st-pill',
          {
            type: 'button',
            'data-lesson-proj': '1',
            'aria-pressed': String(this.projector),
            title: s.projectorTitle,
            onclick: () => {
              this.toggleProjector();
              sound.tick();
            },
          },
          s.projectorBtn,
        ),
        h(
          'button.st-pill',
          {
            type: 'button',
            'data-lesson-refocus': '1',
            title: s.lessonRefocus,
            'aria-label': s.lessonRefocus,
            onclick: () => this.refocusCurrentStop(),
          },
          svgIcon(ICONS.refresh, 12),
        ),
        h(
          'button.st-pill',
          {
            type: 'button',
            'data-exit-lesson': '1',
            onclick: () => this.stopLesson(true),
          },
          svgIcon(ICONS.close, 12),
          s.lessonExit,
        ),
      ),
    );

    const factsRow = stop.facts.length
      ? h(
          'div.st-facts',
          {},
          ...stop.facts.map((f) =>
            h('div.st-fact', {}, h('span.st-fk', {}, f.label[lang]), h('b.st-fv.num', {}, f.value[lang])),
          ),
        )
      : null;

    const takeaway = h(
      'div.st-takeaway',
      {},
      h('span.st-tk-lbl', {}, s.lessonTakeaway),
      h('p', {}, stop.takeaway[lang]),
    );

    const layerRow = activeLayerKeys.length
      ? h(
          'div.st-layers-strip',
          {},
          h('span.st-ls-lbl', {}, `${s.lessonActiveLayers}:`),
          ...activeLayerKeys.map((k) => h('span.st-lbadge', {}, s.layerNames[k] ?? k)),
        )
      : null;

    const paceGroup = h(
      'div.st-pace',
      { role: 'group', 'aria-label': s.lessonPaceAria },
      ...(['slow', 'normal', 'fast'] as ReadingPace[]).map((p) =>
        h(
          'button.st-pace-btn',
          {
            type: 'button',
            'data-lesson-pace': p,
            'aria-pressed': String(this.lessonPace === p),
            onclick: () => {
              this.setLessonPace(p);
              sound.tick();
            },
          },
          s.lessonPaceLabels[p],
        ),
      ),
      h('span.st-pace-sec.num', { 'data-lesson-auto-sec': String(autoSec) }, s.lessonPaceSec(autoSec)),
    );

    const isLast = this.lessonStep >= pack.stops.length - 1;
    const nav = h(
      'div.st-stage-nav',
      {},
      h(
        'button.btn',
        {
          type: 'button',
          disabled: this.lessonStep === 0,
          'data-lesson-prev': '1',
          onclick: () => void this.goToLessonStep(this.lessonStep - 1),
        },
        svgIcon(ICONS.prev, 13),
        s.lessonPrev,
      ),
      h(
        'button.btn',
        {
          type: 'button',
          'data-lesson-auto': '1',
          'aria-pressed': String(this.lessonAutoPlay),
          onclick: () => this.toggleLessonAutoPlay(),
        },
        svgIcon(this.lessonAutoPlay ? ICONS.pause : ICONS.play, 12),
        this.lessonAutoPlay ? s.lessonPause : s.lessonAutoPlay,
      ),
      paceGroup,
      h(
        'button.btn.primary',
        {
          type: 'button',
          'data-lesson-next': '1',
          onclick: () => void this.goToLessonStep(this.lessonStep + 1),
        },
        isLast ? s.lessonFinish : s.lessonNext,
        svgIcon(ICONS.next, 13),
      ),
    );

    this.stageEl.replaceChildren(
      topBar,
      dots,
      h('h2.st-stage-title', { 'aria-live': 'polite', tabindex: '-1' }, stop.title[lang]),
      h('p.st-stage-body', {}, stop.body[lang]),
      factsRow ?? '',
      takeaway,
      layerRow ?? '',
      nav,
    );

    if (activeEl) {
      const nextTarget = focusKey ? this.stageEl.querySelector<HTMLButtonElement>(focusKey) : null;
      if (nextTarget && !nextTarget.disabled) moveFocus(nextTarget);
      else moveFocus(this.stageEl.querySelector<HTMLElement>('.st-stage-title'));
    }
  }

  private renderLessonCheck(pack: LessonPack) {
    const qs = pack.checkQuestions ?? [];
    const s = trst();
    const lang = getLang();

    if (this.lessonCheckDone) {
      const total = qs.length || 1;
      const hits = this.lessonCheckHistory.filter((r) => r.correct).length;
      const score = this.lessonCheckHistory.reduce((acc, r) => acc + r.points, 0);
      const maxScore = total * 1000;
      const grade = gradeLetterFromRatio(score / maxScore);
      const mask = this.lessonCheckHistory.map((r) => (r.correct ? 'P' : 'M')).join('');
      const payload: StudentResultPayload = {
        kind: 'lesson',
        topicId: pack.id,
        seed: 'STD',
        hits,
        total,
        score,
        maxScore,
        grade,
        mask,
      };
      const exportCard = this.renderResultExportCard(
        payload,
        pack.title[lang],
        buildTeacherLessonUrl(pack.id, 1, lang),
        () => {
          if (this.activeLesson && this.lessonCheckActive && this.lessonCheckDone) this.renderStage();
        },
      );

      this.stageEl.replaceChildren(
        h(
          'div.st-stage-top',
          {},
          h('span.st-stage-kicker', {}, pack.title[lang]),
          h('button.st-pill', { type: 'button', 'data-exit-lesson': '1', onclick: () => this.stopLesson(true) }, svgIcon(ICONS.close, 13), s.lessonExit),
        ),
        h('h2.st-stage-title', { tabindex: '-1' }, s.lessonCheckCompleteTitle),
        h('p.st-stage-body.num', { 'data-lesson-check-score': `${hits}/${total}` }, s.lessonCheckCompleteScore(hits, total, nf0.format(score))),
        exportCard,
        h(
          'div.st-stage-actions',
          {},
          h('button.btn.primary', { type: 'button', 'data-lesson-try-quiz': '1', onclick: () => void this.startQuiz(pack.quizCategory, 5) }, svgIcon(ICONS.target, 14), pack.domain === 'solar' ? s.lessonTrySolarQuiz : s.lessonTryQuiz),
          h('button.btn', { type: 'button', onclick: () => this.startLessonCheck() }, svgIcon(ICONS.refresh, 13), s.quizPlayAgain),
          h('button.btn', { type: 'button', onclick: () => this.stopLesson(true) }, s.lessonBackToStudio),
        ),
      );
      return;
    }

    const q = qs[this.lessonCheckIndex];
    if (!q) return;
    const ans = this.lessonCheckAnswered;
    const letters = ['A', 'B', 'C', 'D'];
    const hintCost = s.quizHintCost(nf0.format(HINT_PENALTY * 100));

    const choices = h(
      'div.st-mcq-list',
      {},
      ...q.choices.map((ch, idx) => {
        let stateCls = '';
        if (ans) {
          if (idx === q.correctIndex) stateCls = '.correct';
          else if (idx === ans.pickedIndex) stateCls = '.wrong';
        }
        return h(
          `button.st-mcq-opt${stateCls}`,
          {
            type: 'button',
            disabled: !!ans,
            'data-check-choice': String(idx),
            onclick: () => this.answerLessonCheck(idx),
          },
          h('span.st-mcq-key.num', {}, letters[idx]),
          h('span.st-mcq-txt', {}, ch[lang]),
        );
      }),
    );

    const feedback = ans
      ? h(
          'div.st-check-fb',
          { 'data-verdict': ans.correct ? 'perfect' : 'miss' },
          h('strong', {}, ans.correct ? s.verdictPerfect : s.verdictMiss),
          h('p', {}, q.note[lang]),
        )
      : null;

    const hintBox =
      this.lessonCheckHint && !ans
        ? h('div.qp-hint', {}, h('p', {}, q.hint[lang]), h('small.qp-hint-note', {}, s.quizHintUsedNote(hintCost)))
        : null;

    const isLast = this.lessonCheckIndex + 1 >= qs.length;

    this.stageEl.replaceChildren(
      h(
        'div.st-stage-top',
        {},
        h(
          'div.st-stage-id',
          {},
          h('span.st-stage-dot'),
          h('span.st-stage-pack', {}, s.lessonCheckTitle),
          h('span.st-stage-count.num', {}, s.lessonCheckOf(this.lessonCheckIndex + 1, qs.length)),
        ),
        h('button.st-pill', { type: 'button', 'data-exit-lesson': '1', onclick: () => this.stopLesson(true) }, svgIcon(ICONS.close, 12), s.lessonExit),
      ),
      h('h2.st-stage-title', { 'aria-live': 'polite', tabindex: '-1', 'data-check-q-id': q.id }, q.prompt[lang]),
      choices,
      hintBox ?? '',
      feedback ?? '',
      h(
        'div.st-stage-nav',
        {},
        !ans
          ? h(
              'button.st-pill',
              {
                type: 'button',
                disabled: this.lessonCheckHint,
                'data-check-hint': '1',
                onclick: () => {
                  this.lessonCheckHint = true;
                  sound.tick();
                  this.renderStage();
                },
              },
              svgIcon(ICONS.hint, 12),
              s.quizHintBtn,
              h('span.qp-hint-cost', {}, hintCost),
            )
          : h('span'),
        ans
          ? h(
              'button.btn.primary',
              { type: 'button', 'data-check-next': '1', onclick: () => this.nextLessonCheck() },
              isLast ? s.quizFinishBtn : s.quizNextBtn,
              svgIcon(ICONS.next, 13),
            )
          : h(
              'button.st-pill',
              { type: 'button', onclick: () => { this.lessonCheckActive = false; this.renderStage(); } },
              s.lessonCheckSkip,
            ),
      ),
    );
  }

  private renderQuizHud() {
    if (!this.quizActive) return;
    const s = trst();
    const lang = getLang();

    if (this.quizFinished) {
      this.quizPromptEl.hidden = true;
      this.quizFeedbackEl.hidden = true;
      this.quizSummaryEl.hidden = false;
      this.renderQuizSummary();
      return;
    }

    const totalLen = this.quizIsSolar ? this.solarQuizQueue.length : this.quizQueue.length;
    const earthQ = this.quizIsSolar ? null : this.quizQueue[this.quizIndex];
    const solarQ = this.quizIsSolar ? this.solarQuizQueue[this.quizIndex] : null;
    if (!earthQ && !solarQ) return;

    this.quizSummaryEl.hidden = true;
    this.quizPromptEl.hidden = false;
    const isMcq = solarQ?.kind === 'mcq';
    this.quizPromptEl.classList.toggle('is-mcq', isMcq);

    const progressPct = ((this.quizIndex + (this.quizAnswered ? 1 : 0)) / Math.max(1, totalLen)) * 100;
    const qCat: QuizCategoryId = earthQ ? earthQ.category : solarQ!.category;
    const qId = earthQ ? earthQ.id : solarQ!.id;
    const qPromptText = earthQ ? earthQ.prompt[lang] : solarQ!.prompt[lang];
    const qHintText = earthQ ? earthQ.hint[lang] : solarQ!.hint[lang];
    const qNoteText = earthQ ? earthQ.note[lang] : solarQ!.note[lang];

    // Top compact floating prompt bar (keeps center of 3D view wide open for clicking!)
    const topMeta = h(
      'div.qp-top',
      {},
      h('span.qp-cat', {}, s.quizCategories[qCat].label),
      h('span.qp-count.num', {}, s.quizQuestionOf(this.quizIndex + 1, totalLen)),
      h(
        'div.qp-stats.num',
        {},
        h('span.qp-stat', {}, h('small', {}, s.quizScoreLabel), h('b', { 'data-quiz-score': '1' }, nf0.format(this.quizScore))),
        h(
          `span.qp-stat.streak${this.quizStreak >= 2 ? '.hot' : ''}`,
          {},
          h('small', {}, s.quizStreakLabel),
          h('b', { 'data-quiz-streak': '1' }, `${nf0.format(this.quizStreak)}×`),
        ),
      ),
      h(
        'div.qp-ctls',
        {},
        h(
          'button.st-pill.qp-proj',
          {
            type: 'button',
            'aria-pressed': String(this.projector),
            title: s.projectorTitle,
            onclick: () => {
              this.toggleProjector();
              sound.tick();
            },
          },
          s.projectorBtn,
        ),
        h(
          'button.st-pill.qp-exit',
          {
            type: 'button',
            'data-exit-quiz': '1',
            'aria-label': s.quizExitBtn,
            title: s.quizExitBtn,
            onclick: () => this.stopQuiz(true),
          },
          svgIcon(ICONS.close, 12),
          h('span.qp-exit-txt', {}, s.quizExitBtn),
        ),
      ),
    );

    const bordersBtn = !this.quizIsSolar
      ? h(
          'button.st-pill',
          {
            type: 'button',
            'aria-pressed': String(this.quizShowBorders),
            onclick: () => void this.toggleQuizBorders(),
          },
          s.quizShowBordersLabel,
        )
      : null;

    const hintCost = s.quizHintCost(nf0.format(HINT_PENALTY * 100));
    const subPrompt = isMcq ? s.quizMcqPrompt : this.quizIsSolar ? s.quizClickSolarPrompt : s.quizClickGlobePrompt;
    const promptActions = this.quizError
      ? h('div.qp-error', { role: 'alert' }, s.quizDataError(this.quizError))
      : !this.quizAnswered
        ? h(
            'div.qp-actions',
            {},
            h('span.qp-sub', {}, subPrompt),
            h(
              'div.qp-btns',
              {},
              h(
                'button.st-pill.qp-hint-btn',
                {
                  type: 'button',
                  disabled: this.quizHintShown,
                  'data-quiz-hint': '1',
                  title: s.quizHintCostTitle(hintCost),
                  onclick: () => this.showQuizHint(),
                },
                svgIcon(ICONS.hint, 13),
                s.quizHintBtn,
                h('span.qp-hint-cost', {}, hintCost),
              ),
              h(
                'button.st-pill',
                {
                  type: 'button',
                  'data-quiz-skip': '1',
                  onclick: () => this.revealQuizAnswer(),
                },
                s.quizSkipBtn,
              ),
              bordersBtn ?? '',
            ),
          )
        : null;

    const mcqChoices =
      isMcq && solarQ?.kind === 'mcq'
        ? h(
            'div.st-mcq-list.qp-mcq',
            {},
            ...solarQ.choices.map((ch, idx) => {
              let cls = '';
              if (this.quizAnswered) {
                if (idx === solarQ.correctIndex) cls = '.correct';
                else if (idx === this.quizAnswered.pickedChoiceIdx) cls = '.wrong';
              }
              return h(
                `button.st-mcq-opt${cls}`,
                {
                  type: 'button',
                  disabled: !!this.quizAnswered || !!this.quizError,
                  'data-mcq-choice': String(idx),
                  onclick: () => this.handleMcqChoice(idx),
                },
                h('span.st-mcq-key.num', {}, ['A', 'B', 'C', 'D'][idx]),
                h('span.st-mcq-txt', {}, ch[lang]),
              );
            }),
          )
        : null;

    const hintBox =
      this.quizHintShown && !this.quizAnswered
        ? h('div.qp-hint', {}, h('p', {}, qHintText), h('small.qp-hint-note', {}, s.quizHintUsedNote(hintCost)))
        : null;

    this.quizPromptEl.replaceChildren(
      topMeta,
      h('h2.qp-question', { 'aria-live': 'polite', 'data-quiz-q-id': qId }, qPromptText),
      mcqChoices ?? '',
      promptActions ?? '',
      hintBox ?? '',
      h('div.qp-bar', {}, h('i', { style: `width:${progressPct.toFixed(1)}%` })),
    );

    // Bottom feedback card after clicking, choosing, or skipping
    if (!this.quizAnswered) {
      this.quizFeedbackEl.hidden = true;
      return;
    }

    const rec = this.quizAnswered;
    this.quizFeedbackEl.hidden = false;
    this.quizFeedbackEl.dataset.verdict = rec.verdict;

    const verdictText =
      rec.verdict === 'perfect'
        ? s.verdictPerfect
        : rec.verdict === 'great'
          ? s.verdictGreat
          : rec.verdict === 'close'
            ? s.verdictClose
            : rec.verdict === 'skipped'
              ? s.verdictSkipped
              : s.verdictMiss;

    let targetTitle = '';
    let distText = '';
    if (earthQ) {
      targetTitle = earthQ.targetName[lang];
      const polygon = earthQ.geom === 'country' || earthQ.geom === 'lake' || earthQ.geom === 'area';
      distText =
        rec.distKm == null
          ? ''
          : rec.inside
            ? earthQ.geom === 'country'
              ? s.quizDistanceInsideCountry
              : s.quizDistanceInsideArea
            : rec.distKm < 0.5
              ? s.quizDistanceExact
              : polygon
                ? s.quizDistanceOutside(fmtKm(rec.distKm))
                : s.quizDistanceOff(fmtKm(rec.distKm));
    } else if (solarQ?.kind === 'solar-3d') {
      targetTitle = solarQ.targetName[lang];
      if (rec.verdict === 'perfect') distText = s.quizDistanceExact;
      else if (rec.verdict !== 'skipped') {
        distText = rec.pickedSolarName ? s.quizClickedBody(rec.pickedSolarName[lang]) : s.quizClickedEmpty;
      }
    } else if (solarQ?.kind === 'mcq') {
      targetTitle = solarQ.choices[solarQ.correctIndex][lang];
      distText = rec.verdict === 'perfect' ? s.quizCorrectChoice : '';
    }

    const isLast = this.quizIndex + 1 >= totalLen;

    this.quizFeedbackEl.replaceChildren(
      h(
        'div.qf-head',
        {},
        h(
          'div.qf-verdict',
          {},
          h('span.qf-badge', {}, verdictText),
          h('strong.qf-target', {}, targetTitle),
        ),
        h(
          'div.qf-score.num',
          {},
          distText ? h('span.qf-dist', {}, distText) : '',
          rec.hintPenalty > 0 ? h('span.qf-hint-pen', { 'data-quiz-hint-penalty': String(rec.hintPenalty) }, s.quizHintPenalty(nf0.format(rec.hintPenalty))) : '',
          h('span.qf-pts', { 'data-quiz-points': String(rec.points) }, s.quizPointsEarned(nf0.format(rec.points))),
        ),
      ),
      h(
        'div.qf-note',
        {},
        h('span.qf-note-lbl', {}, this.quizIsSolar ? s.quizSolarDidYouKnow : s.quizDidYouKnow),
        h('p', {}, qNoteText),
      ),
      h(
        'div.qf-foot',
        {},
        !isMcq && (rec.verdict === 'miss' || rec.verdict === 'close' || rec.verdict === 'skipped')
          ? h('span.qf-fly-tag', {}, svgIcon(ICONS.pin, 12), s.quizFlyingToAnswer)
          : h('span'),
        h(
          'button.btn.primary',
          {
            type: 'button',
            'data-quiz-next': '1',
            onclick: () => void this.nextQuizQuestion(),
          },
          isLast ? s.quizFinishBtn : s.quizNextBtn,
          svgIcon(ICONS.next, 13),
        ),
      ),
    );
  }

  private renderQuizSummary() {
    const s = trst();
    const lang = getLang();
    const total = this.quizHistory.length || 1;
    const correctCount = this.quizHistory.filter((r) => r.verdict === 'perfect' || r.verdict === 'great').length;
    const accPct = Math.round((correctCount / total) * 100);
    const measured = this.quizHistory.filter((r) => r.distKm != null);
    const avgErr = measured.length
      ? Math.round(measured.reduce((acc, r) => acc + (r.distKm ?? 0), 0) / measured.length)
      : null;
    const maxPossible = total * 1000;
    const ratio = this.quizScore / maxPossible;
    const grades = this.quizIsSolar ? s.quizSolarGrades : s.quizGrades;
    const grade = ratio >= 0.85 ? grades.s : ratio >= 0.65 ? grades.a : ratio >= 0.4 ? grades.b : grades.c;
    const gradeLetter = gradeLetterFromRatio(ratio);
    const mask = this.quizHistory
      .map((r) => (r.verdict === 'perfect' ? 'P' : r.verdict === 'great' ? 'G' : r.verdict === 'close' ? 'C' : r.verdict === 'skipped' ? 'S' : 'M'))
      .join('');

    const rows = h('ul.qs-list');
    for (const r of this.quizHistory) {
      let rowName = '';
      let dist = '—';
      let onRowClick: () => void = () => {};

      if (r.question) {
        const q = r.question;
        rowName = q.targetName[lang];
        dist = r.inside ? '0 km' : r.distKm != null ? `${fmtKm(r.distKm)} km` : '—';
        onRowClick = () => {
          this.hooks.rig.flyTo({ kind: 'globe', lat: q.lat, lon: q.lon, dist: q.revealDist }, 1.8);
          this.hooks.overlay.setSpotlight({ lat: q.lat, lon: q.lon, label: q.targetName[lang], color: '#6ff0a8' });
          sound.tick();
        };
      } else if (r.solarItem?.kind === 'solar-3d') {
        const sq = r.solarItem;
        rowName = sq.targetName[lang];
        dist = r.verdict === 'perfect' ? '✓' : r.pickedSolarName ? r.pickedSolarName[lang] : '—';
        onRowClick = () => {
          const sol = this.hooks.getSolarStage();
          if (sol) {
            sol.setQuizBlind(false);
            sol.setQuizFeedback({ target: sq.targetId, color: '#6ff0a8', targetLabel: sq.targetName[lang] });
            const f = sq.reveal.focus;
            if (f === 'system' || f === 'system-inner' || f === 'system-hz' || f === 'system-outer' || f === 'kuiper-view' || f === 'heliosphere-view') sol.focusPreset(f);
            else sol.focus(f);
          }
          sound.tick();
        };
      } else if (r.solarItem?.kind === 'mcq') {
        const mq = r.solarItem;
        rowName = mq.prompt[lang];
        dist = r.verdict === 'perfect' ? '✓' : '✕';
        onRowClick = () => {
          const sol = this.hooks.getSolarStage();
          if (sol && mq.solarPreview) this.applySolarPreview(sol, mq.solarPreview);
          sound.tick();
        };
      }

      rows.append(
        h(
          'li',
          {},
          h(
            'button.qs-row',
            { type: 'button', 'data-verdict': r.verdict, onclick: onRowClick },
            h('span.qs-dot'),
            h('span.qs-name', {}, rowName),
            h('span.qs-dist.num', {}, dist),
            h('span.qs-pts.num', {}, `+${nf0.format(r.points)}`),
          ),
        ),
      );
    }

    const payload: StudentResultPayload = {
      kind: 'quiz',
      topicId: this.quizCategory,
      seed: this.quizSeed || 'STD',
      hits: correctCount,
      total,
      score: this.quizScore,
      maxScore: maxPossible,
      grade: gradeLetter,
      mask,
    };
    const teacherUrl = buildTeacherQuizUrl(this.quizCategory, this.quizRoundSize, this.quizSeed, lang);
    const exportBox = this.renderResultExportCard(payload, s.quizCategories[this.quizCategory].label, teacherUrl, () => {
      if (this.quizActive && this.quizFinished) this.renderQuizSummary();
    });

    this.quizSummaryEl.replaceChildren(
      h(
        'div.qs-head',
        {},
        h('div.qs-trophy', {}, svgIcon(ICONS.trophy, 22)),
        h('div', {}, h('h2.qs-title', {}, s.quizSummaryTitle), h('p.qs-grade', {}, grade)),
      ),
      h(
        'div.qs-metrics.num',
        {},
        h('div.qs-m', {}, h('span', {}, s.quizSummaryScore), h('b', {}, nf0.format(this.quizScore))),
        h('div.qs-m', {}, h('span', {}, s.quizSummaryAccuracy), h('b', {}, `${nf0.format(accPct)}% (${nf0.format(correctCount)}/${nf0.format(total)})`)),
        h('div.qs-m', {}, h('span', {}, s.quizSummaryBestStreak), h('b', {}, `${nf0.format(this.quizBestStreakInRound)}×`)),
        h(
          'div.qs-m',
          {},
          h('span', {}, this.quizIsSolar ? s.quizSeedLabel : s.quizSummaryAvgError),
          h('b', {}, this.quizIsSolar ? (this.quizSeed || '—') : avgErr != null ? `${nf0.format(avgErr)} km` : '—'),
        ),
      ),
      exportBox,
      h('div.qs-list-lbl', {}, s.quizSummaryBreakdown),
      rows,
      h(
        'div.qs-actions',
        {},
        h(
          'button.btn.primary',
          {
            type: 'button',
            'data-quiz-replay': '1',
            onclick: () => {
              this.hubSeed = generateSeed();
              void this.startQuiz(this.quizCategory, this.quizRoundSize, false, this.hubSeed);
            },
          },
          svgIcon(ICONS.refresh, 13),
          s.quizPlayAgain,
        ),
        h(
          'button.btn',
          {
            type: 'button',
            onclick: () => {
              this.hubTab = 'quiz';
              this.stopQuiz(true);
            },
          },
          s.quizChangeCategory,
        ),
      ),
    );
  }
}

function layerBadgesForStop(stop: LessonStop): string[] {
  if (stop.solar) {
    const out: string[] = [];
    const L = stop.solar.layers ?? {};
    if (L.habitableZone) out.push('solar:habitableZone');
    if (L.mainBelt) out.push('solar:mainBelt');
    if (L.trojans) out.push('solar:trojans');
    if (L.kuiper) out.push('solar:kuiper');
    if (L.comets) out.push('solar:comets');
    if (L.probes) out.push('solar:probes');
    if (L.heliosphere) out.push('solar:heliosphere');
    if (stop.solar.cutaway) out.push('solar:cutaway');
    if (stop.solar.compare) out.push('solar:compare');
    if (stop.solar.axialAxis) out.push('solar:axialAxis');
    if (stop.solar.showTimeMachine) out.push('solar:timeMachine');
    if (stop.solar.scale === 1) out.push('solar:trueScale');
    if (L.orbits) out.push('solar:orbits');
    return out;
  }
  return layerBadgesFor(stop.layers);
}

function layerBadgesFor(L: LessonLayerPreset): string[] {
  const out: string[] = [];
  if (L.interior) out.push('interior');
  if (L.graticule) out.push('graticule');
  if (L.seasons) out.push('seasons');
  if (L.timezones) out.push('timezones');
  if (L.measure) out.push('measure');
  if (L.tectonics) out.push('tectonics');
  if (L.quakes) out.push('quakes');
  if (L.events) out.push('events');
  if (L.hydro) out.push('hydro');
  if (L.landforms) out.push('landforms');
  if (L.currents) out.push('currents');
  if (L.koppen) out.push('koppen');
  if (L.biomes) out.push('biomes');
  if (L.winds) out.push('winds');
  if (L.political) out.push('political');
  if (L.cities) out.push('cities');
  if (L.trade) out.push('trade');
  if (L.cables) out.push('cables');
  return out;
}
