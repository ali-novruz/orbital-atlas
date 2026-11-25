/**
 * Bilingual strings (EN / AZ) for the Cartography & Mathematical Geography suite:
 *  - Coordinate grid & special parallels/meridians
 *  - 24 Time Zones & True Solar Time
 *  - Seasons & 23.5° Axial Tilt simulator
 *  - Interactive Distance, Area & Live Elevation Profile tool
 */
import { getLang } from './i18n';

export interface GeoStrings {
  // Rail group & layer toggles
  sectionTitle: string;
  layerGrid: string;
  layerTimezones: string;
  layerSeasons: string;
  layerMeasure: string;
  metaGrid: string;
  metaTz: string;
  metaSeasons: string;
  metaMeasureOff: string;
  metaMeasurePts: (n: number) => string;

  // Special parallels & meridians labels
  equator: string;
  tropicCancer: string;
  tropicCapricorn: string;
  arcticCircle: string;
  antarcticCircle: string;
  primeMeridian: string;
  dateLine: string;
  subsolar: string;
  northPole: string;
  southPole: string;
  axisTiltTag: string;

  // Geo dock tabs & chrome
  dockAria: string;
  tabTimezones: string;
  tabSeasons: string;
  tabMeasure: string;
  collapseBtn: string;
  expandBtn: string;
  closeToolBtn: string;

  // Time Zones inspector
  tzTitle: string;
  tzHint: string;
  tzClickHint: string;
  tzUtcOffset: string;
  tzLocalTime: string;
  tzSolarTime: string;
  tzSolarDelta: string;
  tzEot: string;
  tzSolarBand: string;
  tzRegion: string;
  tzOceanBand: string;
  tzAhead: (min: string) => string;
  tzBehind: (min: string) => string;
  tzExact: string;
  tzLoading: string;

  // Seasons & 23.5° Axial Tilt simulator
  seasonsTitle: string;
  seasonsKicker: string;
  seasonBtns: {
    vernal: { date: string; name: string };
    summer: { date: string; name: string };
    autumnal: { date: string; name: string };
    winter: { date: string; name: string };
  };
  seasonDayOfYear: string;
  seasonSubsolarLat: string;
  seasonAxialTilt: string;
  seasonCityLabel: string;
  seasonClickCityHint: string;
  seasonDaylight: string;
  seasonNight: string;
  seasonNoonAlt: string;
  seasonPolarDay: string;
  seasonPolarNight: string;
  seasonReturnLive: string;
  unitH: string;
  unitM: string;
  zenithOver: (zone: string) => string;
  zenithEquator: string;
  zenithCancer: string;
  zenithCapricorn: string;
  zenithNorth: string;
  zenithSouth: string;

  // Distance, Area & Elevation Profile tool
  measureTitle: string;
  measureHint: string;
  measureTotalDist: string;
  measureArea: string;
  measureMaxElev: string;
  measureMinElev: string;
  measureGain: string;
  measurePoints: (n: number) => string;
  measureCloseArea: string;
  measureOpenPath: string;
  measureUndo: string;
  measureClear: string;
  measurePresetsLabel: string;
  measureSeaLevel: string;
  measureChartEmpty: string;
  measureEtopoNote: string;
  measureHoverFmt: (distKm: string, elevM: string) => string;
  measureModeActiveToast: string;
  measureModeActiveSub: string;
}

const EN: GeoStrings = {
  sectionTitle: 'Geography',
  layerGrid: 'Coordinates & parallels',
  layerTimezones: '24 Time zones',
  layerSeasons: 'Seasons & 23.5° tilt',
  layerMeasure: 'Measure & profile',
  metaGrid: '15°',
  metaTz: '24',
  metaSeasons: '23.5°',
  metaMeasureOff: 'off',
  metaMeasurePts: (n) => `${n} pt`,

  equator: 'Equator · 0°',
  tropicCancer: 'Tropic of Cancer · 23.4°N',
  tropicCapricorn: 'Tropic of Capricorn · 23.4°S',
  arcticCircle: 'Arctic Circle · 66.6°N',
  antarcticCircle: 'Antarctic Circle · 66.6°S',
  primeMeridian: 'Prime Meridian · 0°',
  dateLine: 'Int. Date Line · 180°',
  subsolar: 'Subsolar (90°)',
  northPole: 'North Pole · 90°N',
  southPole: 'South Pole · 90°S',
  axisTiltTag: 'Axial tilt 23.44°',

  dockAria: 'Cartography and mathematical geography tools',
  tabTimezones: 'Time zones',
  tabSeasons: 'Seasons 23.5°',
  tabMeasure: 'Measure & profile',
  collapseBtn: 'Minimize',
  expandBtn: 'Expand',
  closeToolBtn: 'Turn off tool',

  tzTitle: '24 Time Zones & Solar Time',
  tzHint: 'Click anywhere on Earth to inspect its civil time zone and true solar time.',
  tzClickHint: 'Click any point on the globe',
  tzUtcOffset: 'UTC offset',
  tzLocalTime: 'Local civil time',
  tzSolarTime: 'True solar time',
  tzSolarDelta: 'Civil vs. solar',
  tzEot: 'Equation of time',
  tzSolarBand: 'Solar meridian band',
  tzRegion: 'Zone coverage',
  tzOceanBand: 'Open ocean / nautical band',
  tzAhead: (m) => `Civil +${m} ahead of Sun`,
  tzBehind: (m) => `Civil −${m} behind Sun`,
  tzExact: 'Aligned with Sun',
  tzLoading: 'Loading Natural Earth time zones…',

  seasonsTitle: 'Seasons & 23.5° Axial Tilt',
  seasonsKicker: 'Jump to solstices & equinoxes to see the illumination circle and daylight hours.',
  seasonBtns: {
    vernal: { date: 'Mar 21', name: 'Vernal Equinox' },
    summer: { date: 'Jun 21', name: 'Summer Solstice' },
    autumnal: { date: 'Sep 23', name: 'Autumn Equinox' },
    winter: { date: 'Dec 21', name: 'Winter Solstice' },
  },
  seasonDayOfYear: 'Orbital date',
  seasonSubsolarLat: 'Sun zenith latitude',
  seasonAxialTilt: 'Axial obliquity',
  seasonCityLabel: 'Location',
  seasonClickCityHint: 'Pick a city or click Earth',
  seasonDaylight: 'Daylight',
  seasonNight: 'Night',
  seasonNoonAlt: 'Solar noon angle',
  seasonPolarDay: '24h Polar Day',
  seasonPolarNight: '24h Polar Night',
  seasonReturnLive: 'Live time',
  unitH: 'h',
  unitM: 'm',
  zenithOver: (z) => z,
  zenithEquator: 'Equator',
  zenithCancer: 'Tropic of Cancer',
  zenithCapricorn: 'Tropic of Capricorn',
  zenithNorth: 'Northern tropics',
  zenithSouth: 'Southern tropics',

  measureTitle: 'Distance, Area & Elevation Profile',
  measureHint: 'Click 2+ points on the globe for great-circle distance, area and ETOPO 2022 terrain profile.',
  measureTotalDist: 'Great-circle distance',
  measureArea: 'Spherical area',
  measureMaxElev: 'Max elev',
  measureMinElev: 'Min elev',
  measureGain: 'Climb',
  measurePoints: (n) => `${n} pts`,
  measureCloseArea: 'Close area',
  measureOpenPath: 'Open path',
  measureUndo: 'Undo',
  measureClear: 'Clear',
  measurePresetsLabel: 'Presets:',
  measureSeaLevel: '0 m sea level',
  measureChartEmpty: 'Click 2 or more points on Earth — or choose a terrain cross-section preset below.',
  measureEtopoNote:
    'Profile and “ETOPO ~” pins: NOAA ETOPO 2022 grid (1′ cells ≈ 1.8 km). A cell averages its whole area, so sharp summits read hundreds of metres below their surveyed height; named summit pins show the surveyed height.',
  measureHoverFmt: (d, e) => `${d} km · ${e} m`,
  measureModeActiveToast: 'Measurement mode active',
  measureModeActiveSub: 'Click points on the globe to draw arcs and live elevation profiles.',
};

const AZ: GeoStrings = {
  sectionTitle: 'Coğrafiya',
  layerGrid: 'Koordinat şəbəkəsi',
  layerTimezones: '24 Saat qurşağı',
  layerSeasons: 'Fəsillər & 23.5° meyllik',
  layerMeasure: 'Ölçmə & relyef kəsiyi',
  metaGrid: '15°',
  metaTz: '24',
  metaSeasons: '23.5°',
  metaMeasureOff: 'bağlı',
  metaMeasurePts: (n) => `${n} nqt`,

  equator: 'Ekvator · 0°',
  tropicCancer: 'Şimal tropiki (Xərçəng) · 23.4°Şm',
  tropicCapricorn: 'Cənub tropiki (Oğlaq) · 23.4°C',
  arcticCircle: 'Şimal qütb dairəsi · 66.6°Şm',
  antarcticCircle: 'Cənub qütb dairəsi · 66.6°C',
  primeMeridian: 'Başlanğıc meridian (Qrinviç) · 0°',
  dateLine: 'Tarix dəyişmə xətti · 180°',
  subsolar: 'Günəş zenitdə (90°)',
  northPole: 'Şimal qütbü · 90°Şm',
  southPole: 'Cənub qütbü · 90°C',
  axisTiltTag: 'Ox meylliyi 23.44°',

  dockAria: 'Kartoqrafiya və riyazi coğrafiya alətləri',
  tabTimezones: 'Saat qurşaqları',
  tabSeasons: 'Fəsillər 23.5°',
  tabMeasure: 'Ölçmə & profil',
  collapseBtn: 'Yığ',
  expandBtn: 'Aç',
  closeToolBtn: 'Aləti bağla',

  tzTitle: '24 Saat Qurşağı və Günəş Vaxtı',
  tzHint: 'UTC ofseti, yerli saat və həqiqi günəş vaxtını görmək üçün Yer kürəsində istənilən nöqtəyə klikləyin.',
  tzClickHint: 'Kürədə istənilən nöqtəyə klikləyin',
  tzUtcOffset: 'UTC ofseti',
  tzLocalTime: 'Yerli qurşaq vaxtı',
  tzSolarTime: 'Həqiqi günəş vaxtı',
  tzSolarDelta: 'Qurşaq – Günəş fərqi',
  tzEot: 'Zaman tənliyi',
  tzSolarBand: 'Coğrafi qurşaq',
  tzRegion: 'Əhatə olunan ərazi',
  tzOceanBand: 'Açıq okean / dəniz qurşağı',
  tzAhead: (m) => `Qurşaq +${m} irəlidədir`,
  tzBehind: (m) => `Qurşaq −${m} geridədir`,
  tzExact: 'Günəşlə üst-üstə düşür',
  tzLoading: 'Natural Earth saat qurşaqları yüklənir…',

  seasonsTitle: 'Fəsillər və 23.5° Ox Meylliyi',
  seasonsKicker: 'Günəşdurumu və gecə-gündüz bərabərliyinə keçərək işıqlanma dairəsini və gündüz müddətini izləyin.',
  seasonBtns: {
    vernal: { date: '21 Mart', name: 'Yaz bərabərliyi' },
    summer: { date: '21 İyun', name: 'Yay günəşdurumu' },
    autumnal: { date: '23 Sentyabr', name: 'Payız bərabərliyi' },
    winter: { date: '21 Dekabr', name: 'Qış günəşdurumu' },
  },
  seasonDayOfYear: 'Orbital tarix',
  seasonSubsolarLat: 'Günəşin dik düşdüyü enlik',
  seasonAxialTilt: 'Yerin ox meylliyi',
  seasonCityLabel: 'Məntəqə',
  seasonClickCityHint: 'Şəhər seçin və ya kürəyə klikləyin',
  seasonDaylight: 'Gündüz',
  seasonNight: 'Gecə',
  seasonNoonAlt: 'Günorta Günəş bucağı',
  seasonPolarDay: '24 saat Qütb gündüzü',
  seasonPolarNight: '24 saat Qütb gecəsi',
  seasonReturnLive: 'Canlı vaxt',
  unitH: 's',
  unitM: 'd',
  zenithOver: (z) => z,
  zenithEquator: 'Ekvator',
  zenithCancer: 'Şimal tropiki',
  zenithCapricorn: 'Cənub tropiki',
  zenithNorth: 'Şimal tropik qurşağı',
  zenithSouth: 'Cənub tropik qurşağı',

  measureTitle: 'Məsafə, Sahə və Relyef Kəsiyi',
  measureHint: 'Böyük dairə məsafəsi, qapalı sahə və ETOPO 2022 canlı hündürlük qrafiki üçün kürədə 2+ nöqtə seçin.',
  measureTotalDist: 'Böyük dairə məsafəsi',
  measureArea: 'Sferik sahə',
  measureMaxElev: 'Maks. hündürlük',
  measureMinElev: 'Min. hündürlük',
  measureGain: 'Yüksəliş',
  measurePoints: (n) => `${n} nöqtə`,
  measureCloseArea: 'Sahəni bağla',
  measureOpenPath: 'Açıq xətt',
  measureUndo: 'Geri al',
  measureClear: 'Təmizlə',
  measurePresetsLabel: 'Hazır kəsiklər:',
  measureSeaLevel: '0 m dəniz səviyyəsi',
  measureChartEmpty: 'Kürədə 2 və ya daha çox nöqtəyə klikləyin — yaxud aşağıdan hazır relyef kəsiyi seçin.',
  measureEtopoNote:
    'Profil və “ETOPO ~” pinləri: NOAA ETOPO 2022 şəbəkəsi (1′ xana ≈ 1,8 km). Xana bütün sahəsinin ortasını verir, ona görə kəskin zirvələr ölçülmüş hündürlükdən yüzlərlə metr aşağı görünür; adlı zirvə pinləri ölçülmüş hündürlüyü göstərir.',
  measureHoverFmt: (d, e) => `${d} km · ${e} m`,
  measureModeActiveToast: 'Ölçmə aləti aktivdir',
  measureModeActiveSub: 'Böyük dairə yayı və relyef profili çəkmək üçün kürəyə klikləyin.',
};

export function trg(): GeoStrings {
  return getLang() === 'az' ? AZ : EN;
}
