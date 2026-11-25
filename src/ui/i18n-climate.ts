/**
 * Bilingual strings (EN / AZ) for Climatology, Atmosphere & Biogeography:
 *  - Köppen-Geiger climate zones (Beck et al. 2023)
 *  - Natural Zones / Biomes (RESOLVE Ecoregions 2017 / WWF)
 *  - Global Wind & Pressure Systems + Seasonal Monsoons + Hadley/Ferrel/Polar Cells
 *  - Live Open-Meteo weather & 12-month ERA5 climatogram
 */
import { getLang } from './i18n';

export interface ClimateStrings {
  // Left rail
  sectionTitle: string;
  layerKoppen: string;
  layerBiomes: string;
  layerWinds: string;
  layerProbe: string;
  metaKoppen: string;
  metaBiomes: string;
  metaWinds: string;
  metaProbe: string;
  metaProbeOn: string;
  metaLoading: string;
  metaError: string;

  // Dock header & tabs
  dockAria: string;
  tabKoppen: string;
  tabBiomes: string;
  tabWinds: string;
  collapseBtn: string;
  expandBtn: string;
  closeBtn: string;

  // Opacity & Legend common
  opacityLabel: string;
  allClasses: string;
  clickMapForClimate: string;
  sourceKoppen: string;
  sourceBiomes: string;
  sourceWinds: string;
  sourceOpenMeteo: string;

  // Biomes details
  soilLabel: string;
  floraLabel: string;
  faunaLabel: string;
  climateLinkLabel: string;

  // Winds & Atmospheric circulation
  monthLabel: string;
  monthsShort: string[];
  monthsFull: string[];
  seasonPlay: string;
  seasonPause: string;
  seasonWinter: string;
  seasonSpring: string;
  seasonSummer: string;
  seasonAutumn: string;
  windSubSurface: string;
  windSubJets: string;
  windSubMonsoon: string;
  windSubPressure: string;
  windSubCells: string;
  windLegendTrades: string;
  windLegendWesterlies: string;
  windLegendPolar: string;
  windLegendJet: string;
  windLegendMonsoonWet: string;
  windLegendMonsoonDry: string;
  windLegendItcz: string;
  monsoonSummerNote: string;
  monsoonWinterNote: string;
  monsoonTransitionNote: string;
  cellsHeading: string;
  cellSurfaceWind: string;
  cellPressure: string;
  pressureLabels: {
    itcz: string;
    subtropH: string;
    subpolarL: string;
    polarH: string;
    siberianH: string;
    asianL: string;
  };

  // Live Climate Point Dossier & Climatogram
  probeTitle: string;
  probeKicker: string;
  probeHint: string;
  probeToastTitle: string;
  probeToastSub: string;
  quickRegions: string;
  coordsLabel: string;
  elevLabel: string;
  liveWeatherTitle: string;
  liveLoading: string;
  liveError: string;
  staleNote: string;
  feelsLike: (t: string) => string;
  windLabel: string;
  gustsLabel: string;
  humidityLabel: string;
  pressureLabel: string;
  cloudsLabel: string;
  precipNowLabel: string;
  observedAt: string;
  climatogramTitle: string;
  climatogramSub: (period: string) => string;
  chartTempAxis: string;
  chartPrecipAxis: string;
  chartTempLegend: string;
  chartRangeLegend: string;
  chartPrecipLegend: string;
  chartHoverFmt: (m: string, tMean: string, tMin: string, tMax: string, p: string) => string;
  annualMeanT: string;
  annualPrecip: string;
  tempAmplitude: string;
  wettestMonth: string;
  driestMonth: string;
  koppenHere: string;
  biomeHere: string;
  oceanZone: string;
  oceanNote: string;
  flyToPoint: string;
  cacheLive: string;
  cacheHit: string;
  compassDirs: string[];
}

const EN: ClimateStrings = {
  sectionTitle: 'Climatology & Biomes',
  layerKoppen: 'Climate zones (Köppen)',
  layerBiomes: 'Natural zones / Biomes',
  layerWinds: 'Global winds & cells',
  layerProbe: 'Live weather & climatogram',
  metaKoppen: '30',
  metaBiomes: '15',
  metaWinds: '3D',
  metaProbe: 'click',
  metaProbeOn: 'active',
  metaLoading: 'loading',
  metaError: 'error',

  dockAria: 'Climatology & Biogeography controls',
  tabKoppen: 'Köppen-Geiger',
  tabBiomes: 'Biomes',
  tabWinds: 'Winds & Cells',
  collapseBtn: 'Collapse',
  expandBtn: 'Expand',
  closeBtn: 'Close layer',

  opacityLabel: 'Opacity',
  allClasses: 'All',
  clickMapForClimate: 'Click anywhere on the globe for live weather & 12-month climatogram.',
  sourceKoppen: 'Beck et al. (2023) Scientific Data · 1991–2020 (0.1°)',
  sourceBiomes: 'RESOLVE Ecoregions 2017 · WWF Terrestrial Biomes',
  sourceWinds: 'Hadley–Ferrel–Polar 3-cell model · Seasonal monsoon & ITCZ',
  sourceOpenMeteo: 'Open-Meteo Forecast & ERA5 Reanalysis (2015–2024)',

  soilLabel: 'Characteristic soil',
  floraLabel: 'Vegetation / flora',
  faunaLabel: 'Wildlife / fauna',
  climateLinkLabel: 'Climate regime',

  monthLabel: 'Season / Month',
  monthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  monthsFull: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  seasonPlay: 'Animate year',
  seasonPause: 'Pause cycle',
  seasonWinter: 'Jan · Winter',
  seasonSpring: 'Apr · Spring',
  seasonSummer: 'Jul · Summer',
  seasonAutumn: 'Oct · Autumn',
  windSubSurface: 'Wind belts',
  windSubJets: 'Jet streams',
  windSubMonsoon: 'Monsoons',
  windSubPressure: 'Pressure & ITCZ',
  windSubCells: '3D Cells',
  windLegendTrades: 'Trade winds (0–30°)',
  windLegendWesterlies: 'Westerlies (30–60°)',
  windLegendPolar: 'Polar easterlies (60–90°)',
  windLegendJet: 'Jet streams (~11 km)',
  windLegendMonsoonWet: 'Wet summer monsoon',
  windLegendMonsoonDry: 'Dry winter monsoon',
  windLegendItcz: 'ITCZ trough',
  monsoonSummerNote: 'Boreal summer: ITCZ shifts north; warm moist SW monsoon pours from Indian Ocean into South & SE Asia, and SW flow feeds the Sahel.',
  monsoonWinterNote: 'Boreal winter: Siberian High drives cool dry NE monsoon offshore across Asia, while NW wet monsoon hits Northern Australia.',
  monsoonTransitionNote: 'Equinox transition: ITCZ sits near the equator as Asian and West African monsoon winds reverse direction.',
  cellsHeading: 'Atmospheric circulation cells',
  cellSurfaceWind: 'Surface flow',
  cellPressure: 'Vertical branch',
  pressureLabels: {
    itcz: 'L · ITCZ',
    subtropH: 'H · Subtropical',
    subpolarL: 'L · Subpolar',
    polarH: 'H · Polar',
    siberianH: 'H · Siberian',
    asianL: 'L · Asian Low',
  },

  probeTitle: 'Climate & Weather Station',
  probeKicker: 'Live Open-Meteo + ERA5 12-month climatogram',
  probeHint: 'Click any point on Earth — or pick a region below — to inspect live weather, Köppen climate, biome, and 12-month climatogram.',
  probeToastTitle: 'Climate probe active',
  probeToastSub: 'Click anywhere on the globe for live weather & 12-month climatogram',
  quickRegions: 'Jump to climate region',
  coordsLabel: 'Coordinates',
  elevLabel: 'Elevation',
  liveWeatherTitle: 'Live weather now',
  liveLoading: 'Fetching live Open-Meteo weather & 10-year ERA5 normals…',
  liveError: 'Open-Meteo data could not be reached',
  staleNote: 'Showing cached gateway data (upstream temporarily unavailable)',
  feelsLike: (t) => `Feels like ${t}`,
  windLabel: 'Wind',
  gustsLabel: 'Gusts',
  humidityLabel: 'Humidity',
  pressureLabel: 'Sea-level pressure',
  cloudsLabel: 'Cloud cover',
  precipNowLabel: 'Precipitation',
  observedAt: 'Observed',
  climatogramTitle: '12-Month Climatogram',
  climatogramSub: (p) => `ERA5 monthly normals (${p}) · Temp (°C) & Precip (mm)`,
  chartTempAxis: '°C',
  chartPrecipAxis: 'mm',
  chartTempLegend: 'Mean T',
  chartRangeLegend: 'Min–Max T',
  chartPrecipLegend: 'Precip',
  chartHoverFmt: (m, tm, tn, tx, p) => `${m}: ${tm}°C (${tn}…${tx}°C) · ${p} mm`,
  annualMeanT: 'Annual mean T',
  annualPrecip: 'Annual precip',
  tempAmplitude: 'Annual ΔT',
  wettestMonth: 'Wettest',
  driestMonth: 'Driest',
  koppenHere: 'Köppen-Geiger climate',
  biomeHere: 'Natural zone / biome',
  oceanZone: 'Open ocean / marine surface',
  oceanNote: 'Terrestrial Köppen-Geiger and land biomes cover continents and islands; live Open-Meteo marine weather & ERA5 climatogram remain available.',
  flyToPoint: 'Focus point',
  cacheLive: 'Live',
  cacheHit: 'Cached',
  compassDirs: ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'],
};

const AZ: ClimateStrings = {
  sectionTitle: 'İqlim və Biyomlar',
  layerKoppen: 'İqlim qurşaqları (Köppen)',
  layerBiomes: 'Təbii zonalar / Biyomlar',
  layerWinds: 'Qlobal küləklər və hüceyrələr',
  layerProbe: 'Canlı hava və iqlim diaqramı',
  metaKoppen: '30',
  metaBiomes: '15',
  metaWinds: '3D',
  metaProbe: 'kliklə',
  metaProbeOn: 'aktiv',
  metaLoading: 'yüklənir',
  metaError: 'xəta',

  dockAria: 'İqlimşünaslıq və biocoğrafiya idarəetməsi',
  tabKoppen: 'Köppen-Geyger',
  tabBiomes: 'Biyomlar',
  tabWinds: 'Küləklər və Hüceyrələr',
  collapseBtn: 'Yığ',
  expandBtn: 'Aç',
  closeBtn: 'Qatı bağla',

  opacityLabel: 'Şəffaflıq',
  allClasses: 'Hamısı',
  clickMapForClimate: 'Canlı hava və 12 aylıq iqlim diaqramı üçün kürədə istənilən nöqtəyə klikləyin.',
  sourceKoppen: 'Beck et al. (2023) Scientific Data · 1991–2020 (0.1°)',
  sourceBiomes: 'RESOLVE Ecoregions 2017 · WWF Quru Biyomları',
  sourceWinds: 'Hedli–Ferrel–Qütb 3-hüceyrə modeli · Mövsümi muson və ITCZ',
  sourceOpenMeteo: 'Open-Meteo Canlı Proqnoz və ERA5 Reanaliz (2015–2024)',

  soilLabel: 'Xarakterik torpaq tipi',
  floraLabel: 'Bitki örtüyü (flora)',
  faunaLabel: 'Canlı yaşamı (fauna)',
  climateLinkLabel: 'İqlim rejimi',

  monthLabel: 'Mövsüm / Ay',
  monthsShort: ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'İyn', 'İyl', 'Avq', 'Sen', 'Okt', 'Noy', 'Dek'],
  monthsFull: ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'İyun', 'İyul', 'Avqust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr'],
  seasonPlay: 'İllik dövrü oynat',
  seasonPause: 'Dayandır',
  seasonWinter: 'Yan · Qış',
  seasonSpring: 'Apr · Yaz',
  seasonSummer: 'İyl · Yay',
  seasonAutumn: 'Okt · Payız',
  windSubSurface: 'Külək qurşaqları',
  windSubJets: 'Jet axınları',
  windSubMonsoon: 'Musonlar',
  windSubPressure: 'Təzyiq və ITCZ',
  windSubCells: '3D Hüceyrələr',
  windLegendTrades: 'Alizelər (0–30°)',
  windLegendWesterlies: 'Qərb küləkləri (30–60°)',
  windLegendPolar: 'Qütb küləkləri (60–90°)',
  windLegendJet: 'Jet axınları (~11 km)',
  windLegendMonsoonWet: 'Rütubətli yay musonu',
  windLegendMonsoonDry: 'Quru qış musonu',
  windLegendItcz: 'ITCZ (ekvatorial nov)',
  monsoonSummerNote: 'Şimal yayı: ITCZ şimala sürüşür; Hind okeanından gələn rütubətli cənub-qərb musonu Cənub və Cənub-Şərqi Asiyaya bol yağış gətirir.',
  monsoonWinterNote: 'Şimal qışı: Sibir yüksək təzyiqindən quru şimal-şərq musonu okeana əsir; Şimali Avstraliyada isə rütubətli yay musonu başlayır.',
  monsoonTransitionNote: 'Gecə-gündüz bərabərliyi keçidi: ITCZ ekvator yaxınlığındadır, Asiya və Qərbi Afrika musonları istiqamətini dəyişir.',
  cellsHeading: 'Atmosfer sirkulyasiya hüceyrələri',
  cellSurfaceWind: 'Səth küləyi',
  cellPressure: 'Şaquli dövran',
  pressureLabels: {
    itcz: 'L · ITCZ',
    subtropH: 'H · Subtropik',
    subpolarL: 'L · Subqütb',
    polarH: 'H · Qütb',
    siberianH: 'H · Sibir',
    asianL: 'L · Asiya Alçaq',
  },

  probeTitle: 'İqlim və Hava Stansiyası',
  probeKicker: 'Canlı Open-Meteo + ERA5 12 aylıq iqlim diaqramı',
  probeHint: 'Canlı hava durumu, Köppen iqlimi, biyom və 12 aylıq klimatogramı görmək üçün Yer kürəsində istənilən nöqtəyə klikləyin.',
  probeToastTitle: 'İqlim ölçmə rejimi aktivdir',
  probeToastSub: 'Canlı hava və 12 aylıq iqlim diaqramı üçün Yer üstündə istənilən nöqtəyə klikləyin',
  quickRegions: 'İqlim bölgəsinə keç',
  coordsLabel: 'Koordinatlar',
  elevLabel: 'Hündürlük',
  liveWeatherTitle: 'Anlıq canlı hava',
  liveLoading: 'Open-Meteo canlı hava və 10 illik ERA5 iqlim normalları yüklənir…',
  liveError: 'Open-Meteo məlumatına çatmaq olmadı',
  staleNote: 'Keşlənmiş məlumat göstərilir (mənbə müvəqqəti əlçatmazdır)',
  feelsLike: (t) => `Hiss olunan ${t}`,
  windLabel: 'Külək',
  gustsLabel: 'Şiddəti',
  humidityLabel: 'Nisbi rütubət',
  pressureLabel: 'Dəniz səviyyəsi təzyiqi',
  cloudsLabel: 'Buludluluq',
  precipNowLabel: 'Yağıntı',
  observedAt: 'Ölçmə vaxtı',
  climatogramTitle: '12 Aylıq Klimatogram',
  climatogramSub: (p) => `ERA5 aylıq normallar (${p}) · Temperatur (°C) və Yağıntı (mm)`,
  chartTempAxis: '°C',
  chartPrecipAxis: 'mm',
  chartTempLegend: 'Orta T',
  chartRangeLegend: 'Min–Maks T',
  chartPrecipLegend: 'Yağıntı',
  chartHoverFmt: (m, tm, tn, tx, p) => `${m}: ${tm}°C (${tn}…${tx}°C) · ${p} mm`,
  annualMeanT: 'İllik orta T',
  annualPrecip: 'İllik yağıntı',
  tempAmplitude: 'İllik ΔT',
  wettestMonth: 'Ən yağışlı',
  driestMonth: 'Ən quraq',
  koppenHere: 'Köppen-Geyger iqlimi',
  biomeHere: 'Təbii zona / biyom',
  oceanZone: 'Açıq okean / dəniz səthi',
  oceanNote: 'Köppen-Geyger və quru biyomları materik və adaları əhatə edir; okean üzərində canlı Open-Meteo hava və ERA5 iqlim diaqramı işləyir.',
  flyToPoint: 'Nöqtəyə yaxınlaş',
  cacheLive: 'Canlı',
  cacheHit: 'Keş',
  compassDirs: ['Ş', 'ŞŞŞ', 'ŞŞ', 'ŞŞQ', 'Şq', 'CŞQ', 'CŞ', 'CCŞ', 'C', 'CCQ', 'CQ', 'QCB', 'Q', 'QŞQ', 'ŞQ', 'ŞŞQ'],
};

// Fix Azerbaijani 16-point compass (Ş=Şimal, Şq=Şərq, C=Cənub, Q=Qərb) cleanly
AZ.compassDirs = ['Ş', 'ŞŞŞq', 'ŞŞq', 'ŞqŞŞq', 'Şq', 'ŞqCŞq', 'CŞq', 'CCŞq', 'C', 'CCQ', 'CQ', 'QCQ', 'Q', 'QŞQ', 'ŞQ', 'ŞŞQ'];
// Keep 8-point clean labels for readability:
export function compass16(deg: number | null, lang: 'en' | 'az'): string {
  if (deg == null || !Number.isFinite(deg)) return '—';
  const d = ((deg % 360) + 360) % 360;
  const dirs8 =
    lang === 'az'
      ? ['Ş', 'ŞŞq', 'Şq', 'CŞq', 'C', 'CQ', 'Q', 'ŞQ']
      : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs8[Math.round(d / 45) % 8];
}

export function trc(): ClimateStrings {
  return getLang() === 'az' ? AZ : EN;
}
