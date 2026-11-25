/**
 * Bilingual strings (EN & AZ) for Mission Broadcast / Ambient Mode and Snapshot / Poster export.
 * Shares the reactive language switch with i18n.ts.
 */
import { getLang } from './i18n';

export interface BroadcastStrings {
  // Topbar buttons & tooltips
  btnBroadcastAria: string;
  btnBroadcastTitle: string;
  btnSnapAria: string;
  btnSnapTitle: string;

  // Broadcast strip chrome
  broadcastAria: string;
  brandTagLive: string;
  brandTagReplay: string;
  brandTagPaused: string;
  ctrlPrev: string;
  ctrlNext: string;
  ctrlPause: string;
  ctrlResume: string;
  ctrlSnap: string;
  ctrlSound: string;
  ctrlFullscreen: string;
  ctrlExit: string;
  pausedManualHint: string;

  // Stop categories
  catIss: string;
  catTerrain: string;
  catQuake: string;
  catStorm: string;
  catVolcano: string;
  catAurora: string;
  catSun: string;
  catOrbit: string;

  // ISS stop
  issSunriseTitle: string;
  issSunsetTitle: string;
  issDaylightTitle: string;
  issNightTitle: string;
  issSunriseSummary: (altKm: string, spdKms: string) => string;
  issSunsetSummary: (altKm: string, spdKms: string) => string;
  issDaylightSummary: (altKm: string, spdKms: string, nextMin: number) => string;
  issNightSummary: (altKm: string, spdKms: string, nextMin: number) => string;
  metricAlt: string;
  metricSpeed: string;
  metricLight: string;
  lightTerminator: string;
  lightSunlit: string;
  lightShadow: string;

  // 3D mountain ridges stop
  ridges: Record<'himalaya' | 'caucasus' | 'alps' | 'andes', { title: string; peak: string; fact: string }>;
  ridgeSummary: (peak: string, elevM: string, sunState: string) => string;
  sunGoldenHour: string;
  sunDaylight: string;
  sunTwilight: string;
  sunNight: string;
  metricSummit: string;
  metricRelief: string;
  metricSunElev: string;

  // Earthquake stop
  quakeTitle: (mag: string, place: string) => string;
  quakeSummary: (depthKm: string, agoText: string, shallowDeep: string, tsunami: boolean) => string;
  quakeShallowWord: string;
  quakeDeepWord: string;
  quakeMidWord: string;
  quakeTsunamiNote: string;
  metricMag: string;
  metricDepth: string;
  metricObserved: string;

  // Cyclone & Volcano stops
  stormSummary: (windText: string, trackCount: number, agoText: string) => string;
  stormNoWindSummary: (trackCount: number, agoText: string) => string;
  volcanoSummary: (agoText: string) => string;
  metricWind: string;
  metricTrack: string;
  metricStatus: string;
  statusActive: string;

  // Aurora stop
  auroraTitle: (north: boolean) => string;
  auroraSummary: (pct: number, kpText: string, windText: string) => string;
  metricPeakChance: string;
  metricKp: string;
  metricSolarWind: string;
  metricBz: string;

  // Live Sun stop
  sunTitle: string;
  sunSummary: (flareCls: string, windKms: string, kpVal: string) => string;
  sunSdoCaption: string;
  sunNoData: string;
  metricXray: string;
  metricScale: string;

  // Fallback / orbital overview stop
  orbitTitle: string;
  orbitSummary: (satCount: string) => string;
  metricTracked: string;

  // Snapshot / Poster UI & canvas stamp
  snapMenuAria: string;
  snapTitle: string;
  snapPureTitle: string;
  snapPureDesc: string;
  snapPosterTitle: string;
  snapPosterDesc: string;
  snapShortcutHint: string;
  snapToastSaved: (mode: 'clean' | 'poster') => string;
  snapToastMeta: (w: number, h: number) => string;
  snapToastError: string;
  snapFocusEarth: string;
  snapFocusNearSpace: string;
  snapFocusSky: (place: string) => string;
  snapAltLabel: string;
  snapDistLabel: string;
  snapSourceDefault: string;
}

const EN: BroadcastStrings = {
  btnBroadcastAria: 'Mission broadcast ambient mode',
  btnBroadcastTitle: 'Mission broadcast / ambient mode (B)',
  btnSnapAria: 'Snapshot and poster export',
  btnSnapTitle: 'Snapshot / Poster PNG (P)',

  broadcastAria: 'Mission broadcast feed',
  brandTagLive: 'ORBITAL ATLAS · LIVE',
  brandTagReplay: 'ORBITAL ATLAS · REPLAY',
  brandTagPaused: 'ORBITAL ATLAS · PAUSED',
  ctrlPrev: 'Previous stop (←)',
  ctrlNext: 'Next stop (→)',
  ctrlPause: 'Pause broadcast rotation',
  ctrlResume: 'Resume broadcast rotation',
  ctrlSnap: 'Snapshot / Poster (P)',
  ctrlSound: 'Toggle ambient sound (M)',
  ctrlFullscreen: 'Fullscreen (F)',
  ctrlExit: 'Exit broadcast mode (Esc)',
  pausedManualHint: 'Manual view · press Play or → to resume',

  catIss: 'ISS ORBITAL PASS',
  catTerrain: '3D TERRAIN RELIEF',
  catQuake: 'SEISMIC ACTIVITY',
  catStorm: 'ACTIVE CYCLONE',
  catVolcano: 'VOLCANIC ACTIVITY',
  catAurora: 'POLAR AURORA OVAL',
  catSun: 'LIVE SUN · NASA SDO',
  catOrbit: 'ORBITAL OVERVIEW',

  issSunriseTitle: 'ISS — Orbital Sunrise Crossing',
  issSunsetTitle: 'ISS — Orbital Sunset Limb',
  issDaylightTitle: 'International Space Station — Sunlit Pass',
  issNightTitle: 'International Space Station — Nightside Pass',
  issSunriseSummary: (alt, spd) => `Skimming the day–night terminator at ${alt} km and ${spd} km/s as sunlight strikes the solar arrays.`,
  issSunsetSummary: (alt, spd) => `Crossing Earth’s twilight limb at ${alt} km and ${spd} km/s before slipping into orbital night.`,
  issDaylightSummary: (alt, spd, nextMin) => `Cruising over the sunlit hemisphere at ${alt} km (${spd} km/s). Next orbital nightfall in ~${nextMin} min.`,
  issNightSummary: (alt, spd, nextMin) => `Gliding across Earth’s night side at ${alt} km (${spd} km/s). Next orbital sunrise in ~${nextMin} min.`,
  metricAlt: 'ALTITUDE',
  metricSpeed: 'VELOCITY',
  metricLight: 'SOLAR',
  lightTerminator: 'Terminator',
  lightSunlit: 'Sunlit',
  lightShadow: 'Eclipse',

  ridges: {
    himalaya: {
      title: 'Himalaya & Everest Ridge',
      peak: 'Mount Everest',
      fact: '1′ NOAA ETOPO 2022 crest rising against Earth’s limb',
    },
    caucasus: {
      title: 'Greater Caucasus Ridge',
      peak: 'Mount Elbrus',
      fact: 'Twin-coned volcanic massif spanning the Black–Caspian divide',
    },
    alps: {
      title: 'Alpine Arc & Mont Blanc',
      peak: 'Mont Blanc',
      fact: 'Glaciated European divide sculpted in 1′ elevation relief',
    },
    andes: {
      title: 'High Andes & Aconcagua',
      peak: 'Aconcagua',
      fact: 'Subduction-lifted cordillera towering over the Pacific trench',
    },
  },
  ridgeSummary: (peak, elevM, sunState) => `${peak} (${elevM} m) — ${sunState} sweeping across real 3D ETOPO 2022 relief.`,
  sunGoldenHour: 'low-angle golden light',
  sunDaylight: 'crisp daylight',
  sunTwilight: 'high-altitude twilight',
  sunNight: 'starlit night relief',
  metricSummit: 'SUMMIT',
  metricRelief: 'RELIEF',
  metricSunElev: 'SOLAR ALT',

  quakeTitle: (mag, place) => `M${mag} — ${place}`,
  quakeSummary: (depthKm, agoText, shallowDeep, tsunami) =>
    `${shallowDeep} rupture at ${depthKm} km depth, recorded ${agoText}.${tsunami ? ' Tsunami advisory flag active.' : ''}`,
  quakeShallowWord: 'Shallow crustal',
  quakeDeepWord: 'Deep slab',
  quakeMidWord: 'Intermediate-depth',
  quakeTsunamiNote: 'Tsunami flag',
  metricMag: 'MAGNITUDE',
  metricDepth: 'DEPTH',
  metricObserved: 'RECORDED',

  stormSummary: (windText, trackCount, agoText) =>
    `Tracked across ${trackCount} positions with peak winds of ${windText}, last fix ${agoText}.`,
  stormNoWindSummary: (trackCount, agoText) =>
    `Active cyclonic system tracked across ${trackCount} live satellite fixes, updated ${agoText}.`,
  volcanoSummary: (agoText) =>
    `Ongoing eruptive activity monitored in NASA EONET; latest observatory bulletin ${agoText}.`,
  metricWind: 'PEAK WIND',
  metricTrack: 'TRACK FIXES',
  metricStatus: 'STATUS',
  statusActive: 'Active',

  auroraTitle: (north) => (north ? 'Aurora Borealis — Northern Oval' : 'Aurora Australis — Southern Oval'),
  auroraSummary: (pct, kpText, windText) =>
    `NOAA OVATION nowcast peaks at ${pct}% probability on the night limb${kpText}${windText}.`,
  metricPeakChance: 'PEAK CHANCE',
  metricKp: 'KP INDEX',
  metricSolarWind: 'SOLAR WIND',
  metricBz: 'IMF BZ',

  sunTitle: 'The Sun Now — Extreme UV Corona',
  sunSummary: (flareCls, windKms, kpVal) =>
    `Live solar output at GOES ${flareCls} class, streaming solar wind at ${windKms} km/s (Kp ${kpVal}).`,
  sunSdoCaption: 'NASA SDO · AIA 193 Å',
  sunNoData: 'Real-time space weather feed connecting…',
  metricXray: 'GOES X-RAY',
  metricScale: 'NOAA SCALES',

  orbitTitle: 'Active Earth Orbit — Live Constellation',
  orbitSummary: (satCount) => `${satCount} tracked spacecraft propagated live in SGP4 along the day–night terminator.`,
  metricTracked: 'TRACKED',

  snapMenuAria: 'Snapshot export options',
  snapTitle: 'Snapshot / Poster PNG',
  snapPureTitle: 'Pure 3D View',
  snapPureDesc: 'Clean high-res frame, zero interface',
  snapPosterTitle: 'Telemetry Poster',
  snapPosterDesc: 'High-res frame with date, target & coordinates',
  snapShortcutHint: 'Shortcut: P (poster) · Shift+P (pure 3D)',
  snapToastSaved: (mode) => (mode === 'poster' ? 'Telemetry poster saved' : 'Clean 3D snapshot saved'),
  snapToastMeta: (w, h) => `${w} × ${h} PNG`,
  snapToastError: 'Could not capture frame right now.',
  snapFocusEarth: 'Earth — Orbital View',
  snapFocusNearSpace: 'Near Space — Cislunar View',
  snapFocusSky: (place) => `Sky over ${place}`,
  snapAltLabel: 'ALT',
  snapDistLabel: 'DIST',
  snapSourceDefault: 'LIVE SCIENTIFIC FEEDS',
};

const AZ: BroadcastStrings = {
  btnBroadcastAria: 'Yayım və ambient rejimi',
  btnBroadcastTitle: 'Yayım / Ambient rejimi (B)',
  btnSnapAria: 'Ekran görüntüsü və poster ixracı',
  btnSnapTitle: 'Snapshot / Poster PNG (P)',

  broadcastAria: 'Missiya yayım lenti',
  brandTagLive: 'ORBITAL ATLAS · CANLI',
  brandTagReplay: 'ORBITAL ATLAS · TƏKRAR',
  brandTagPaused: 'ORBITAL ATLAS · FASİLƏ',
  ctrlPrev: 'Əvvəlki duracaq (←)',
  ctrlNext: 'Növbəti duracaq (→)',
  ctrlPause: 'Yayım axınını saxla',
  ctrlResume: 'Yayım axınını davam etdir',
  ctrlSnap: 'Snapshot / Poster (P)',
  ctrlSound: 'Ambient səsi aç/bağla (M)',
  ctrlFullscreen: 'Tam ekran (F)',
  ctrlExit: 'Yayım rejimindən çıx (Esc)',
  pausedManualHint: 'Sərbəst baxış · davam üçün Oynat və ya → basın',

  catIss: 'BKS ORBİTAL KEÇİDİ',
  catTerrain: '3D DAĞ RELYEFİ',
  catQuake: 'SEİSMİK FƏALLIQ',
  catStorm: 'AKTİV SİKLON',
  catVolcano: 'VULKANİK FƏALLIQ',
  catAurora: 'QÜTB PARILTISI OVALI',
  catSun: 'CANLI GÜNƏŞ · NASA SDO',
  catOrbit: 'ORBİTAL İCMAL',

  issSunriseTitle: 'BKS — Orbital Gün Doğumu',
  issSunsetTitle: 'BKS — Orbital Gün Batımı',
  issDaylightTitle: 'Beynəlxalq Kosmik Stansiya — Gündüz Keçidi',
  issNightTitle: 'Beynəlxalq Kosmik Stansiya — Gecə Keçidi',
  issSunriseSummary: (alt, spd) => `${alt} km hündürlükdə və ${spd} km/s sürətlə gecə–gündüz sərhədini keçir; Günəş şüaları panelləri işıqlandırır.`,
  issSunsetSummary: (alt, spd) => `${alt} km hündürlükdə və ${spd} km/s sürətlə alaqaranlıq üfüqünü aşaraq orbital gecəyə daxil olur.`,
  issDaylightSummary: (alt, spd, nextMin) => `${alt} km hündürlükdə (${spd} km/s) işıqlı yarımkürə üzərindən uçur. Növbəti gecəyə ~${nextMin} dəq.`,
  issNightSummary: (alt, spd, nextMin) => `${alt} km hündürlükdə (${spd} km/s) Yerin gecə tərəfi üzərindən süzür. Növbəti gün doğumuna ~${nextMin} dəq.`,
  metricAlt: 'HÜNDÜRLÜK',
  metricSpeed: 'SÜRƏT',
  metricLight: 'İŞIQLANMA',
  lightTerminator: 'Terminator',
  lightSunlit: 'Günəşli',
  lightShadow: 'Kölgədə',

  ridges: {
    himalaya: {
      title: 'Himalay və Everest Silsiləsi',
      peak: 'Everest zirvəsi',
      fact: '1′ NOAA ETOPO 2022 relyefi Yerin üfüqünə qarşı',
    },
    caucasus: {
      title: 'Böyük Qafqaz Dağları',
      peak: 'Elbrus zirvəsi',
      fact: 'Qara dənizlə Xəzər arasında ucalan alp silsiləsi',
    },
    alps: {
      title: 'Alp Silsiləsi və Monblan',
      peak: 'Monblan zirvəsi',
      fact: '1′ yüksəklik məlumatında buzlaqlı Avropa silsiləsi',
    },
    andes: {
      title: 'Yüksək Andlar və Akonkaqua',
      peak: 'Akonkaqua',
      fact: 'Sakit okean çökəkliyi üzərində ucalan tektonik silsilə',
    },
  },
  ridgeSummary: (peak, elevM, sunState) => `${peak} (${elevM} m) — real 3D ETOPO 2022 relyefi üzərində ${sunState}.`,
  sunGoldenHour: 'üfüqə yaxın qızılı günəş işığı',
  sunDaylight: 'aydın gündüz işıqlanması',
  sunTwilight: 'yüksək dağ alaqaranlığı',
  sunNight: 'ulduzlu gecə relyefi',
  metricSummit: 'ZİRVƏ',
  metricRelief: 'RELYEF',
  metricSunElev: 'GÜNƏŞ BUCAĞI',

  quakeTitle: (mag, place) => `M${mag} — ${place}`,
  quakeSummary: (depthKm, agoText, shallowDeep, tsunami) =>
    `${depthKm} km dərinlikdə ${shallowDeep} təkan, ${agoText} qeydə alınıb.${tsunami ? ' Sunami xəbərdarlığı aktivdir.' : ''}`,
  quakeShallowWord: 'dayaz qabıq',
  quakeDeepWord: 'dərin litosfer',
  quakeMidWord: 'orta dərinlikli',
  quakeTsunamiNote: 'Sunami xəbərdarlığı',
  metricMag: 'MAQNİTUDA',
  metricDepth: 'DƏRİNLİK',
  metricObserved: 'QEYDƏ ALINIB',

  stormSummary: (windText, trackCount, agoText) =>
    `${trackCount} peyk nöqtəsi üzrə izlənir, maks. külək ${windText}, son yeniləmə ${agoText}.`,
  stormNoWindSummary: (trackCount, agoText) =>
    `${trackCount} canlı peyk ölçümü üzrə izlənilən aktiv siklon, son qeyd ${agoText}.`,
  volcanoSummary: (agoText) =>
    `NASA EONET-də davam edən vulkanik fəallıq; son rəsədxana bülleteni ${agoText}.`,
  metricWind: 'MAKS. KÜLƏK',
  metricTrack: 'İZ NÖQTƏLƏRİ',
  metricStatus: 'STATUS',
  statusActive: 'Aktiv',

  auroraTitle: (north) => (north ? 'Şimal Qütb Parıltısı Ovalı' : 'Cənub Qütb Parıltısı Ovalı'),
  auroraSummary: (pct, kpText, windText) =>
    `NOAA OVATION proqnozu gecə üfüqündə ${pct}% zirvə ehtimalı göstərir${kpText}${windText}.`,
  metricPeakChance: 'MAKS. EHTİMAL',
  metricKp: 'KP İNDEKSİ',
  metricSolarWind: 'GÜNƏŞ KÜLƏYİ',
  metricBz: 'IMF BZ',

  sunTitle: 'Canlı Günəş — Ekstremal UB Tac',
  sunSummary: (flareCls, windKms, kpVal) =>
    `GOES rentgen axını ${flareCls} sinfindədir, Günəş küləyi ${windKms} km/s sürətlə axır (Kp ${kpVal}).`,
  sunSdoCaption: 'NASA SDO · AIA 193 Å',
  sunNoData: 'Canlı kosmik hava axını qoşulur…',
  metricXray: 'GOES RENTGEN',
  metricScale: 'NOAA ŞKALASI',

  orbitTitle: 'Aktiv Yer Orbiti — Canlı Peyk Şəbəkəsi',
  orbitSummary: (satCount) => `Gecə–gündüz sərhədi boyunca SGP4 ilə canlı hesablanan ${satCount} aktiv peyk.`,
  metricTracked: 'İZLƏNİLƏN',

  snapMenuAria: 'Ekran görüntüsü seçimləri',
  snapTitle: 'Snapshot / Poster PNG',
  snapPureTitle: 'Saf 3D görüntü',
  snapPureDesc: 'Təmiz yüksək keyfiyyətli kadr, interfeyssiz',
  snapPosterTitle: 'Telemetriya posteri',
  snapPosterDesc: 'Tarix, odak obyekti və koordinat damğası ilə',
  snapShortcutHint: 'Qısayol: P (poster) · Shift+P (saf 3D)',
  snapToastSaved: (mode) => (mode === 'poster' ? 'Telemetriya posteri saxlanıldı' : 'Saf 3D görüntü saxlanıldı'),
  snapToastMeta: (w, h) => `${w} × ${h} PNG`,
  snapToastError: 'Kadrı saxlamaq alınmadı.',
  snapFocusEarth: 'Yer kürəsi — Orbital baxış',
  snapFocusNearSpace: 'Yaxın kosmos — Sislunar baxış',
  snapFocusSky: (place) => `${place} üzərində səma`,
  snapAltLabel: 'HÜND',
  snapDistLabel: 'MƏSAFƏ',
  snapSourceDefault: 'CANLI ELMİ AXINLAR',
};

const DICT = { en: EN, az: AZ };

export function trb(): BroadcastStrings {
  return DICT[getLang()];
}
