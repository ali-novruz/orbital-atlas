/**
 * Bilingual strings (EN / AZ) for the Physical Geography atlas: hydrology, landforms & marine geography,
 * ocean currents, and the Earth's-interior cutaway.
 */
import type { LandCat, NumFact, TextFact } from '../layers/physio/data';
import { getLang } from './i18n';

export interface PhysioStrings {
  sectionTitle: string;
  layerHydro: string;
  layerLandforms: string;
  layerCurrents: string;
  layerInterior: string;
  metaHydro: (rivers: number, lakes: number) => string;
  metaLandforms: (n: number) => string;
  metaCurrents: (warm: number, cold: number) => string;
  metaInterior: string;
  metaInteriorOn: string;
  metaLoading: string;
  metaError: string;
  loadError: string;

  tabAtlas: string;
  atlasTitle: string;
  atlasKicker: string;
  searchPlaceholder: string;
  noMatches: string;
  showing: (n: number, total: number) => string;
  groupWater: string;
  groupLand: string;
  groupOcean: string;
  turnOnHint: string;
  turnOnAll: string;

  river: string;
  rivers: string;
  lake: string;
  lakes: string;
  current: string;
  warm: string;
  cold: string;
  warmCurrents: string;
  coldCurrents: string;
  cat: Record<LandCat, string>;
  catPlural: Record<LandCat, string>;

  fact: Record<NumFact | TextFact, string>;
  mappedLength: string;
  mappedLengthNote: string;
  etopoHere: string;
  etopoNote: string;
  coords: string;
  climateTitle: string;
  sourceLine: string;
  wikidata: string;
  unknown: string;
  flyTo: string;
  currentNote: string;

  interiorTitle: string;
  interiorKicker: string;
  interiorHint: string;
  interiorClose: string;
  interiorOpen: string;
  interiorScale: string;
  depth: string;
  thickness: string;
  radiusShare: string;
  volumeShare: string;
  crustVolume: string;
  state: string;
  composition: string;
  density: string;
  pressure: string;
  temperature: string;
  vp: string;
  vs: string;
  vsNone: string;
  boundary: string;
  discovered: string;
  tempNote: string;
  premSource: string;
  allLayers: string;
  overview: string;
  backToLayers: string;
  interiorToast: string;
  interiorToastSub: string;
  depthAt: (km: string) => string;
}

const EN: PhysioStrings = {
  sectionTitle: 'Physical geography',
  layerHydro: 'Rivers & lakes',
  layerLandforms: 'Landforms & seas',
  layerCurrents: 'Ocean currents',
  layerInterior: 'Earth’s interior',
  metaHydro: (r, l) => `${r} · ${l}`,
  metaLandforms: (n) => String(n),
  metaCurrents: (w, c) => `${w}↑ ${c}↓`,
  metaInterior: 'cutaway',
  metaInteriorOn: 'open',
  metaLoading: 'loading',
  metaError: 'error',
  loadError: 'Physical-geography atlas could not be loaded',

  tabAtlas: 'Atlas',
  atlasTitle: 'Physical atlas',
  atlasKicker: 'Natural Earth 1:10m geometry · published reference values',
  searchPlaceholder: 'Search rivers, peaks, straits…',
  noMatches: 'No matches.',
  showing: (n, t) => `${n} of ${t}`,
  groupWater: 'Hydrology',
  groupLand: 'Landforms',
  groupOcean: 'Seas & oceans',
  turnOnHint: 'Turn the layers on to see them on the globe.',
  turnOnAll: 'Show all on the globe',

  river: 'River',
  rivers: 'Rivers',
  lake: 'Lake',
  lakes: 'Lakes',
  current: 'Ocean current',
  warm: 'Warm current',
  cold: 'Cold current',
  warmCurrents: 'Warm currents',
  coldCurrents: 'Cold currents',
  cat: {
    continent: 'Continent',
    ocean: 'Ocean',
    sea: 'Sea / gulf',
    strait: 'Strait',
    canal: 'Canal',
    desert: 'Desert',
    plain: 'Plain / lowland',
    plateau: 'Plateau / highland',
    range: 'Mountain range',
    peak: 'Summit',
    trench: 'Ocean trench',
  },
  catPlural: {
    continent: 'Continents',
    ocean: 'Oceans',
    sea: 'Seas',
    strait: 'Straits',
    canal: 'Canals',
    desert: 'Deserts',
    plain: 'Plains',
    plateau: 'Plateaus',
    range: 'Ranges',
    peak: 'Summits',
    trench: 'Trenches',
  },
  fact: {
    lengthKm: 'Length',
    minWidthKm: 'Narrowest width',
    areaKm2: 'Area',
    basinKm2: 'Drainage basin',
    dischargeM3s: 'Mean discharge',
    volumeKm3: 'Volume',
    elevationM: 'Elevation',
    prominenceM: 'Prominence',
    depthM: 'Depth',
    avgDepthM: 'Mean depth',
    maxDepthM: 'Max depth',
    surfaceElevM: 'Surface elevation',
    speedMs: 'Typical speed',
    transportSv: 'Volume transport',
    opened: 'Opened',
    firstAscent: 'First ascent',
    mouth: 'Flows into',
    sourceName: 'Source',
    countries: 'Countries',
    connects: 'Connects',
    range: 'Range',
    ocean: 'Ocean',
    type: 'Type',
    location: 'Location',
    plates: 'Plates',
  },
  mappedLength: 'Mapped main stem',
  mappedLengthNote: 'Great-circle length of the Natural Earth 1:10m centerline drawn here; generalized lines run shorter than surveyed lengths.',
  etopoHere: 'ETOPO 2022 here',
  etopoNote: 'Value of the 3′ ETOPO 2022 grid cell under the marker (a cell average: single summits and deeps read less extreme).',
  coords: 'Coordinates',
  climateTitle: 'Effect on the coast',
  sourceLine: 'Sources',
  wikidata: 'Wikidata',
  unknown: '—',
  flyTo: 'Fly here',
  currentNote: 'Path: mean surface position after standard oceanographic charts; real currents meander and shift with the seasons.',

  interiorTitle: 'Earth’s interior',
  interiorKicker: 'True-scale cutaway · PREM',
  interiorHint: 'Click a layer on the cut faces or in the list.',
  interiorClose: 'Close the cutaway',
  interiorOpen: 'Open the cutaway',
  interiorScale: 'True proportions: the crust is only ~0.5% of the radius.',
  depth: 'Depth',
  thickness: 'Thickness',
  radiusShare: 'Share of radius',
  volumeShare: 'Share of volume',
  crustVolume: '< 1% (thin oceanic crust)',
  state: 'State',
  composition: 'Composition',
  density: 'Density',
  pressure: 'Pressure',
  temperature: 'Temperature',
  vp: 'P-wave speed',
  vs: 'S-wave speed',
  vsNone: '0 — S-waves do not pass',
  boundary: 'Key boundary',
  discovered: 'Identified by',
  tempNote: 'Temperatures are model estimates (≈). Density, pressure and wave speeds follow PREM (Dziewonski & Anderson, 1981); boundaries use the common 35 / 410 / 660 km convention (PREM: 24.4 / 400 / 670 km).',
  premSource: 'PREM · Dziewonski & Anderson (1981)',
  allLayers: 'Layers',
  overview: 'Overview',
  backToLayers: 'All layers',
  interiorToast: 'Cutaway open',
  interiorToastSub: 'Click a layer to explore it · Esc closes',
  depthAt: (km) => `${km} km deep`,
};

const AZ: PhysioStrings = {
  sectionTitle: 'Fiziki coğrafiya',
  layerHydro: 'Çaylar və göllər',
  layerLandforms: 'Relyef və dənizlər',
  layerCurrents: 'Okean axınları',
  layerInterior: 'Yerin daxili quruluşu',
  metaHydro: (r, l) => `${r} · ${l}`,
  metaLandforms: (n) => String(n),
  metaCurrents: (w, c) => `${w}↑ ${c}↓`,
  metaInterior: 'kəsik',
  metaInteriorOn: 'açıq',
  metaLoading: 'yüklənir',
  metaError: 'xəta',
  loadError: 'Fiziki coğrafiya atlası yüklənmədi',

  tabAtlas: 'Atlas',
  atlasTitle: 'Fiziki atlas',
  atlasKicker: 'Natural Earth 1:10m həndəsəsi · dərc olunmuş istinad dəyərləri',
  searchPlaceholder: 'Çay, zirvə, boğaz axtar…',
  noMatches: 'Nəticə yoxdur.',
  showing: (n, t) => `${t} obyektdən ${n}`,
  groupWater: 'Hidrologiya',
  groupLand: 'Relyef formaları',
  groupOcean: 'Dənizlər və okeanlar',
  turnOnHint: 'Qlobusda görmək üçün layları açın.',
  turnOnAll: 'Hamısını qlobusda göstər',

  river: 'Çay',
  rivers: 'Çaylar',
  lake: 'Göl',
  lakes: 'Göllər',
  current: 'Okean axını',
  warm: 'İsti axın',
  cold: 'Soyuq axın',
  warmCurrents: 'İsti axınlar',
  coldCurrents: 'Soyuq axınlar',
  cat: {
    continent: 'Materik',
    ocean: 'Okean',
    sea: 'Dəniz / körfəz',
    strait: 'Boğaz',
    canal: 'Kanal',
    desert: 'Səhra',
    plain: 'Düzənlik / ovalıq',
    plateau: 'Yayla / dağlıq',
    range: 'Dağ silsiləsi',
    peak: 'Zirvə',
    trench: 'Okean çökəkliyi',
  },
  catPlural: {
    continent: 'Materiklər',
    ocean: 'Okeanlar',
    sea: 'Dənizlər',
    strait: 'Boğazlar',
    canal: 'Kanallar',
    desert: 'Səhralar',
    plain: 'Düzənliklər',
    plateau: 'Yaylalar',
    range: 'Silsilələr',
    peak: 'Zirvələr',
    trench: 'Çökəkliklər',
  },
  fact: {
    lengthKm: 'Uzunluq',
    minWidthKm: 'Ən dar yeri',
    areaKm2: 'Sahə',
    basinKm2: 'Hövzə sahəsi',
    dischargeM3s: 'Orta su sərfi',
    volumeKm3: 'Həcm',
    elevationM: 'Hündürlük',
    prominenceM: 'Nisbi hündürlük',
    depthM: 'Dərinlik',
    avgDepthM: 'Orta dərinlik',
    maxDepthM: 'Maks. dərinlik',
    surfaceElevM: 'Su səthinin hündürlüyü',
    speedMs: 'Tipik sürət',
    transportSv: 'Su nəqli',
    opened: 'Açılıb',
    firstAscent: 'İlk çıxış',
    mouth: 'Töküldüyü yer',
    sourceName: 'Mənbə',
    countries: 'Ölkələr',
    connects: 'Birləşdirir',
    range: 'Silsilə',
    ocean: 'Okean',
    type: 'Növ',
    location: 'Yerləşmə',
    plates: 'Lövhələr',
  },
  mappedLength: 'Xəritədəki əsas məcra',
  mappedLengthNote: 'Burada çəkilmiş Natural Earth 1:10m ox xəttinin böyük dairə uzunluğu; ümumiləşdirilmiş xətlər ölçülmüş uzunluqdan qısa çıxır.',
  etopoHere: 'ETOPO 2022 burada',
  etopoNote: 'Nişanın altındakı 3′ ETOPO 2022 şəbəkə xanasının dəyəri (xana ortalaması: tək zirvə və dərinliklər daha az ekstremal görünür).',
  coords: 'Koordinatlar',
  climateTitle: 'Sahil iqliminə təsiri',
  sourceLine: 'Mənbələr',
  wikidata: 'Wikidata',
  unknown: '—',
  flyTo: 'Bura uç',
  currentNote: 'Yol: standart okeanoqrafik xəritələrə görə orta səth mövqeyi; real axınlar burulur və fəsillərlə yerini dəyişir.',

  interiorTitle: 'Yerin daxili quruluşu',
  interiorKicker: 'Real miqyaslı kəsik · PREM',
  interiorHint: 'Kəsik üzərində və ya siyahıda bir qata klikləyin.',
  interiorClose: 'Kəsiyi bağla',
  interiorOpen: 'Kəsiyi aç',
  interiorScale: 'Real nisbətlər: yer qabığı radiusun cəmi ~0,5%-idir.',
  depth: 'Dərinlik',
  thickness: 'Qalınlıq',
  radiusShare: 'Radiusdakı payı',
  volumeShare: 'Həcmdəki payı',
  crustVolume: '< 1% (okean qabığı nazikdir)',
  state: 'Hal',
  composition: 'Tərkib',
  density: 'Sıxlıq',
  pressure: 'Təzyiq',
  temperature: 'Temperatur',
  vp: 'P-dalğa sürəti',
  vs: 'S-dalğa sürəti',
  vsNone: '0 — S-dalğaları keçmir',
  boundary: 'Əsas sərhəd',
  discovered: 'Kəşf edən',
  tempNote: 'Temperaturlar model qiymətləridir (≈). Sıxlıq, təzyiq və dalğa sürətləri PREM modelinə əsaslanır (Dziewonski və Anderson, 1981); sərhədlər geniş yayılmış 35 / 410 / 660 km qaydası ilədir (PREM: 24,4 / 400 / 670 km).',
  premSource: 'PREM · Dziewonski və Anderson (1981)',
  allLayers: 'Qatlar',
  overview: 'Ümumi baxış',
  backToLayers: 'Bütün qatlar',
  interiorToast: 'Kəsik açıldı',
  interiorToastSub: 'Qatı öyrənmək üçün klikləyin · Esc bağlayır',
  depthAt: (km) => `${km} km dərinlikdə`,
};

export function trp(): PhysioStrings {
  return getLang() === 'az' ? AZ : EN;
}
