/** Strings for the sky-watch feature (observer, passes, ground sky view). Same language switch as i18n.ts. */
import { getLang } from './i18n';

export type DarkKey = 'day' | 'civil' | 'nautical' | 'astronomical' | 'night';
export type ReasonKey = 'horizon' | 'shadow' | 'twilight';

export interface SkyStrings {
  placeKicker: string;
  placeLocalTime: string;
  placeCoords: string;
  placeSun: string;
  placeMoon: string;
  sunAlt: (deg: string, state: string) => string;
  dark: Record<DarkKey, string>;
  lookUp: string;
  lookUpHint: string;
  backToGlobe: string;
  passesTitle: (hours: number) => string;
  passesKicker: string;
  passesLoading: string;
  passesWaitingTle: string;
  passesNone: (hours: number) => string;
  passesWhy: string;
  passNow: string;
  passIn: (dur: string) => string;
  passStart: string;
  passMax: string;
  passEnd: string;
  passDuration: (min: string) => string;
  passMaxEl: (deg: string) => string;
  passStartReason: Record<ReasonKey, string>;
  passEndReason: Record<ReasonKey, string>;
  passClouds: (pct: number) => string;
  passCloudsUnknown: string;
  watchPass: string;
  watchToast: (name: string, speed: string) => string;
  footnote: string;
  compass: string[]; // N, NE, E, SE, S, SW, W, NW
  compassLong: string[];
  azEl: (az: string, dir: string, el: string) => string;
  satShort: Record<number, string>;
  planets: Record<string, string>;
  searchKindPlace: string;
  myLocation: string;
  myLocationBusy: string;
  myLocationDenied: string;
  dblClickHint: string;
  pickedPoint: string;
  skyOver: (place: string) => string;
  skyHelp: string;
  skyFov: (deg: string) => string;
  aboveHorizonNow: string;
  belowHorizon: string;
  observerPinTitle: string;
  visibilityRing: string;
  geocodeFailed: string;
  timeUtc: string;
  skyWatchTitle: string;
  skyWatchHint: string;
  nextVisible: string;
  noneSoon: string;
  zenith: string;
  seconds: (n: number) => string;
}

const EN: SkyStrings = {
  placeKicker: 'Sky-watch point',
  placeLocalTime: 'Local time',
  placeCoords: 'Coordinates',
  placeSun: 'Sun',
  placeMoon: 'Moon',
  sunAlt: (deg, state) => `${deg}° · ${state}`,
  dark: {
    day: 'daylight',
    civil: 'civil twilight',
    nautical: 'nautical twilight',
    astronomical: 'astronomical twilight',
    night: 'dark night',
  },
  lookUp: 'Look up from here',
  lookUpHint: 'Stand on the ground here and see the real sky overhead right now.',
  backToGlobe: 'Back to globe',
  passesTitle: (h) => `Visible passes, next ${h} h`,
  passesKicker: 'ISS · Tiangong · Hubble — naked eye',
  passesLoading: 'Computing passes…',
  passesWaitingTle: 'Waiting for satellite orbits from CelesTrak…',
  passesNone: (h) => `No naked-eye passes of the ISS, Tiangong or Hubble from here in the next ${h} hours.`,
  passesWhy:
    'A pass is visible only when the station is still in sunlight while your sky is already dark — usually the first hours after sunset or the last before sunrise.',
  passNow: 'Visible now',
  passIn: (d) => `in ${d}`,
  passStart: 'Appears',
  passMax: 'Highest',
  passEnd: 'Disappears',
  passDuration: (m) => `${m} min visible`,
  passMaxEl: (d) => `${d}° high`,
  passStartReason: { horizon: 'rises above 10°', shadow: 'emerges from Earth’s shadow', twilight: 'once the sky is dark' },
  passEndReason: { horizon: 'drops below 10°', shadow: 'fades into Earth’s shadow', twilight: 'as dawn brightens the sky' },
  passClouds: (p) => `${p}% cloud forecast`,
  passCloudsUnknown: 'no cloud forecast',
  watchPass: 'Watch this pass',
  watchToast: (n, s) => `Jumped to just before the ${n} pass · ${s} speed`,
  footnote:
    'Computed in your browser: SGP4 orbits from the latest CelesTrak elements, Sun position and Earth’s shadow cone, for a spot that is in darkness (Sun 6° or more below the horizon) with the satellite at least 10° up. Cloud cover from the Open-Meteo forecast.',
  compass: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
  compassLong: ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'],
  azEl: (az, dir, el) => `${dir} · az ${az}° · ${el}°`,
  satShort: { 25544: 'ISS', 48274: 'Tiangong', 20580: 'Hubble' },
  planets: { Mercury: 'Mercury', Venus: 'Venus', Mars: 'Mars', Jupiter: 'Jupiter', Saturn: 'Saturn' },
  searchKindPlace: 'Place',
  myLocation: 'Use my location',
  myLocationBusy: 'Finding you…',
  myLocationDenied: 'Location unavailable — search a city or double-click the globe instead.',
  dblClickHint: 'Double-click anywhere on Earth to watch its sky',
  pickedPoint: 'Selected point',
  skyOver: (p) => `Sky over ${p}`,
  skyHelp: 'Drag to look around · scroll to zoom · Esc to return',
  skyFov: (d) => `${d}° view`,
  aboveHorizonNow: 'above the horizon now',
  belowHorizon: 'below the horizon',
  observerPinTitle: 'Your sky-watch point',
  visibilityRing: 'ISS visible above 10° inside this ring',
  geocodeFailed: 'Place search unavailable right now.',
  timeUtc: 'UTC',
  skyWatchTitle: 'Look up from anywhere on Earth',
  skyWatchHint: 'Search a city, double-click the globe or use your location to see real ISS, Tiangong and Hubble passes — then stand there and look up.',
  nextVisible: 'Next visible pass',
  noneSoon: 'No visible passes in the next 72 h',
  zenith: 'zenith',
  seconds: (n) => `${n} s`,
};

const AZ: SkyStrings = {
  placeKicker: 'Səma müşahidə nöqtəsi',
  placeLocalTime: 'Yerli vaxt',
  placeCoords: 'Koordinatlar',
  placeSun: 'Günəş',
  placeMoon: 'Ay',
  sunAlt: (deg, state) => `${deg}° · ${state}`,
  dark: {
    day: 'gündüz',
    civil: 'mülki alaqaranlıq',
    nautical: 'naviqasiya alaqaranlığı',
    astronomical: 'astronomik alaqaranlıq',
    night: 'qaranlıq gecə',
  },
  lookUp: 'Buradan göyə bax',
  lookUpHint: 'Burada yerə en və indi başının üstündəki real səmanı gör.',
  backToGlobe: 'Qlobusa qayıt',
  passesTitle: (h) => `Görünən keçidlər, növbəti ${h} saat`,
  passesKicker: 'BKS · Tiangong · Habbl — adi gözlə',
  passesLoading: 'Keçidlər hesablanır…',
  passesWaitingTle: 'CelesTrak-dan peyk orbitləri gözlənilir…',
  passesNone: (h) => `Növbəti ${h} saatda buradan BKS, Tiangong və ya Habblın adi gözlə görünən keçidi yoxdur.`,
  passesWhy:
    'Keçid yalnız stansiya hələ Günəş işığında, sizin səmanız isə artıq qaranlıq olanda görünür — adətən gün batandan sonrakı və ya gün çıxmazdan əvvəlki ilk saatlarda.',
  passNow: 'İndi görünür',
  passIn: (d) => `${d} sonra`,
  passStart: 'Görünür',
  passMax: 'Ən yüksək',
  passEnd: 'Yox olur',
  passDuration: (m) => `${m} dəq görünür`,
  passMaxEl: (d) => `${d}° hündürlük`,
  passStartReason: { horizon: '10°-dən yuxarı qalxır', shadow: 'Yerin kölgəsindən çıxır', twilight: 'səma qaralanda' },
  passEndReason: { horizon: '10°-dən aşağı enir', shadow: 'Yerin kölgəsinə girir', twilight: 'dan yeri ağaranda' },
  passClouds: (p) => `${p}% bulud proqnozu`,
  passCloudsUnknown: 'bulud proqnozu yoxdur',
  watchPass: 'Bu keçidi izlə',
  watchToast: (n, s) => `${n} keçidindən bir az əvvələ keçildi · ${s} sürət`,
  footnote:
    'Brauzerinizdə hesablanır: ən son CelesTrak elementlərindən SGP4 orbitləri, Günəşin mövqeyi və Yerin kölgə konusu; nöqtə qaranlıqda (Günəş üfüqdən ən azı 6° aşağıda), peyk isə ən azı 10° yuxarıda olmalıdır. Bulud örtüyü Open-Meteo proqnozundandır.',
  compass: ['Şm', 'ŞmŞq', 'Şq', 'CŞq', 'C', 'CQ', 'Q', 'ŞmQ'],
  compassLong: ['şimal', 'şimal-şərq', 'şərq', 'cənub-şərq', 'cənub', 'cənub-qərb', 'qərb', 'şimal-qərb'],
  azEl: (az, dir, el) => `${dir} · az ${az}° · ${el}°`,
  satShort: { 25544: 'BKS', 48274: 'Tiangong', 20580: 'Habbl' },
  planets: { Mercury: 'Merkuri', Venus: 'Venera', Mars: 'Mars', Jupiter: 'Yupiter', Saturn: 'Saturn' },
  searchKindPlace: 'Məkan',
  myLocation: 'Mənim məkanım',
  myLocationBusy: 'Məkanınız təyin edilir…',
  myLocationDenied: 'Məkan əlçatmazdır — şəhər axtarın və ya qlobusa iki dəfə klikləyin.',
  dblClickHint: 'Səmasını görmək üçün Yerin istənilən nöqtəsinə iki dəfə klikləyin',
  pickedPoint: 'Seçilmiş nöqtə',
  skyOver: (p) => `${p} üzərində səma`,
  skyHelp: 'Ətrafa baxmaq üçün sürüşdürün · yaxınlaşdırmaq üçün diyircək · qayıtmaq üçün Esc',
  skyFov: (d) => `${d}° görüş`,
  aboveHorizonNow: 'indi üfüqdən yuxarıda',
  belowHorizon: 'üfüqdən aşağıda',
  observerPinTitle: 'Səma müşahidə nöqtəniz',
  visibilityRing: 'BKS bu halqanın içində 10°-dən yuxarıda görünür',
  geocodeFailed: 'Məkan axtarışı hazırda əlçatmazdır.',
  timeUtc: 'UTC',
  skyWatchTitle: 'Yerin istənilən nöqtəsindən göyə baxın',
  skyWatchHint: 'BKS, Tiangong və Habblın real keçidlərini görmək üçün şəhər axtarın, qlobusa iki dəfə klikləyin və ya məkanınızdan istifadə edin — sonra orada dayanıb göyə baxın.',
  nextVisible: 'Növbəti görünən keçid',
  noneSoon: 'Növbəti 72 saatda görünən keçid yoxdur',
  zenith: 'zenit',
  seconds: (n) => `${n} san`,
};

export function trs(): SkyStrings {
  return getLang() === 'az' ? AZ : EN;
}

/** 8-point compass label for an azimuth in degrees. */
export function compassPoint(azDeg: number, long = false) {
  const i = Math.round((((azDeg % 360) + 360) % 360) / 45) % 8;
  return (long ? trs().compassLong : trs().compass)[i];
}

export function darkness(sunAltDeg: number): DarkKey {
  if (sunAltDeg > -0.833) return 'day';
  if (sunAltDeg > -6) return 'civil';
  if (sunAltDeg > -12) return 'nautical';
  if (sunAltDeg > -18) return 'astronomical';
  return 'night';
}
