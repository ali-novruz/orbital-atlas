/**
 * Scientific catalogs for Climatology, Atmosphere & Biogeography (EN / AZ):
 *  - 30 Köppen-Geiger climate classes (Beck et al., 2023, Scientific Data 10:724 — 1991–2020)
 *  - 15 Natural Zones / Biomes (Dinerstein et al., 2017, RESOLVE Ecoregions / WWF Terrestrial Biomes + Polar Ice)
 *  - Atmospheric circulation cells (Hadley, Ferrel, Polar) & global wind/pressure belts
 *  - WMO weather interpretation codes for live Open-Meteo observations
 */

export interface BiText {
  en: string;
  az: string;
}

export type KoppenGroup = 'A' | 'B' | 'C' | 'D' | 'E';

export interface KoppenClass {
  id: number; // 1..30 (pixel value in koppen_1991_2020.png)
  code: string;
  group: KoppenGroup;
  color: string; // Harmonized cartographic Beck et al. (2023) palette
  name: BiText;
  short: BiText;
  criteria: string;
}

export const KOPPEN_GROUPS: Record<KoppenGroup, { color: string; name: BiText; summary: BiText }> = {
  A: {
    color: '#2b7de9',
    name: { en: 'A · Tropical', az: 'A · Tropik / Ekvatorial' },
    summary: {
      en: 'Every month averages ≥ 18 °C; frost-free equatorial and monsoon belts with abundant rainfall.',
      az: 'Bütün aylarda orta temperatur ≥ 18 °C; şaxtasız ekvatorial və muson qurşaqları.',
    },
  },
  B: {
    color: '#e57a3c',
    name: { en: 'B · Arid & Semi-Arid', az: 'B · Quru (Səhra və Yarımsəhra)' },
    summary: {
      en: 'Potential evaporation exceeds annual precipitation; deserts (BW) and steppes (BS).',
      az: 'Buxarlanma qabiliyyəti illik yağıntını üstələyir; səhra (BW) və quru çöl/step (BS).',
    },
  },
  C: {
    color: '#7cc659',
    name: { en: 'C · Temperate', az: 'C · Mülayim-isti / Subtropik' },
    summary: {
      en: 'Mild winters (coldest month 0 to 18 °C); includes Mediterranean, oceanic, and humid subtropical climates.',
      az: 'Yumşaq qış (ən soyuq ay 0–18 °C); Aralıq dənizi, dəniz və rütubətli subtropik iqlimlər.',
    },
  },
  D: {
    color: '#6b9be8',
    name: { en: 'D · Continental', az: 'D · Kontinental / Mülayim-soyuq' },
    summary: {
      en: 'Cold snowy winters (coldest month < 0 °C) and warm-to-cool summers (warmest > 10 °C).',
      az: 'Soyuq qarlı qış (ən soyuq ay < 0 °C) və isti/sərin yay (ən isti ay > 10 °C).',
    },
  },
  E: {
    color: '#a8b7c9',
    name: { en: 'E · Polar & Alpine', az: 'E · Qütb və Yüksək Dağ' },
    summary: {
      en: 'No true summer: warmest month stays below 10 °C (tundra ET) or below 0 °C (ice cap EF).',
      az: 'Əsl yay olmur: ən isti ay 10 °C-dən (tundra ET) və ya 0 °C-dən (buzlaq EF) aşağı qalır.',
    },
  },
};

export const KOPPEN_CLASSES: KoppenClass[] = [
  // Group A — Tropical
  {
    id: 1,
    code: 'Af',
    group: 'A',
    color: '#1f5ce0',
    name: { en: 'Tropical rainforest', az: 'Ekvatorial yağış meşəsi' },
    short: {
      en: 'Hot and wet year-round under the ITCZ; daily convective rain, no dry season (Amazon, Congo, Borneo).',
      az: 'İlboyu isti və rütubətli (ITCZ təsiri); quru mövsüm yoxdur (Amazon, Konqo, Borneo).',
    },
    criteria: 'Tmin ≥ 18 °C · Pdry ≥ 60 mm',
  },
  {
    id: 2,
    code: 'Am',
    group: 'A',
    color: '#2088e8',
    name: { en: 'Tropical monsoon', az: 'Tropik muson' },
    short: {
      en: 'Short dry season offset by torrential summer monsoon rains driven by seasonal wind reversal (SW India, SE Asia).',
      az: 'Qısa quru mövsüm, yay muson küləkləri ilə gələn güclü leysan yağışları (Cənub və Cənub-Şərqi Asiya).',
    },
    criteria: 'Tmin ≥ 18 °C · heavy monsoon rain',
  },
  {
    id: 3,
    code: 'Aw',
    group: 'A',
    color: '#5eb6f2',
    name: { en: 'Tropical savanna', az: 'Tropik savan (subekvatorial)' },
    short: {
      en: 'Warm year-round with a pronounced wet summer and prolonged dry winter (East Africa, Brazilian Cerrado).',
      az: 'İlboyu isti; kəskin rütubətli yay və uzun quru qış mövsümü (Şərqi Afrika, Braziliya yaylası).',
    },
    criteria: 'Tmin ≥ 18 °C · Pdry < 60 mm',
  },
  // Group B — Arid
  {
    id: 4,
    code: 'BWh',
    group: 'B',
    color: '#e04838',
    name: { en: 'Hot desert', az: 'İsti səhra' },
    short: {
      en: 'Sinking air of the subtropical high-pressure belt brings scorching summers and extreme aridity (Sahara, Arabia, Outback).',
      az: 'Subtropik yüksək təzyiqin enən havası səbəbilə çox quraq və qızmar (Böyük Səhra, Ərəbistan, Avstraliya).',
    },
    criteria: 'Arid · MAT ≥ 18 °C',
  },
  {
    id: 5,
    code: 'BWk',
    group: 'B',
    color: '#e5928e',
    name: { en: 'Cold desert', az: 'Soyuq (mülayim) səhra' },
    short: {
      en: 'Rain-shadow and continental-interior deserts with hot summers and freezing winters (Gobi, Karakum, Patagonia).',
      az: 'Materik daxili və yağış kölgəsi səhraları; isti yay və şaxtalı qış (Qobi, Qaraqum, Pataqoniya).',
    },
    criteria: 'Arid · MAT < 18 °C',
  },
  {
    id: 6,
    code: 'BSh',
    group: 'B',
    color: '#e89d2c',
    name: { en: 'Hot semi-arid (steppe)', az: 'İsti yarımsəhra (quru çöl)' },
    short: {
      en: 'Transition zone bordering hot deserts; brief seasonal rains support scrub and savanna grasses (Sahel, Deccan).',
      az: 'İsti səhralarla keçid zonası; qısa mövsümi yağışlar kolluq və çöl otlarını qidalandırır (Sahel).',
    },
    criteria: 'Semi-arid · MAT ≥ 18 °C',
  },
  {
    id: 7,
    code: 'BSk',
    group: 'B',
    color: '#eccb65',
    name: { en: 'Cold semi-arid (steppe)', az: 'Soyuq yarımsəhra / quru step' },
    short: {
      en: 'Dry mid-latitude grasslands and basins with warm summers and chilly winters (Absheron/Baku, Central Anatolia, Great Plains).',
      az: 'Mülayim enliklərin quru çölləri; isti yay və sərin/soyuq qış (Abşeron/Bakı, Mərkəzi Anadolu, Qazaxıstan).',
    },
    criteria: 'Semi-arid · MAT < 18 °C',
  },
  // Group C — Temperate
  {
    id: 8,
    code: 'Csa',
    group: 'C',
    color: '#e3da34',
    name: { en: 'Hot-summer Mediterranean', az: 'İsti yaylı Aralıq dənizi' },
    short: {
      en: 'Hot, sunny, rainless summers under subtropical highs; mild, wet winters from mid-latitude cyclones (Rome, Athens, California).',
      az: 'Quru və günəşli isti yay, siklonlarla gələn mülayim və yağışlı qış (Roma, Afina, Kaliforniya).',
    },
    criteria: 'Dry summer · Tmax ≥ 22 °C',
  },
  {
    id: 9,
    code: 'Csb',
    group: 'C',
    color: '#bab832',
    name: { en: 'Warm-summer Mediterranean', az: 'Mülayim yaylı Aralıq dənizi' },
    short: {
      en: 'Coastal dry-summer climate moderated by cool ocean currents (Porto, San Francisco, Cape Town, Central Chile).',
      az: 'Soyuq okean axınlarının yumşaltdığı quru yaylı sahil iqlimi (Porto, San-Fransisko, Keyptaun).',
    },
    criteria: 'Dry summer · Tmax < 22 °C',
  },
  {
    id: 10,
    code: 'Csc',
    group: 'C',
    color: '#8f912a',
    name: { en: 'Cold-summer Mediterranean', az: 'Sərin yaylı Aralıq dənizi' },
    short: {
      en: 'Rare high-elevation dry-summer climate with brief cool summers and cold wet winters.',
      az: 'Nadir yüksək dağlıq quru yaylı iqlim; qısa sərin yay və rütubətli qış.',
    },
    criteria: 'Dry summer · < 4 mo > 10 °C',
  },
  {
    id: 11,
    code: 'Cwa',
    group: 'C',
    color: '#8fe088',
    name: { en: 'Monsoon humid subtropical', az: 'Musonlu rütubətli subtropik' },
    short: {
      en: 'Hot wet summers fed by monsoon moisture and dry mild winters (Northern India, Hong Kong, Southern China).',
      az: 'Muson rütubətli isti yay və quru mülayim qış (Şimali Hindistan, Honkonq, Cənubi Çin).',
    },
    criteria: 'Dry winter · Tmax ≥ 22 °C',
  },
  {
    id: 12,
    code: 'Cwb',
    group: 'C',
    color: '#5fb862',
    name: { en: 'Subtropical highland', az: 'Subtropik dağlıq' },
    short: {
      en: 'Tropical-latitude highlands where altitude brings spring-like temperatures year-round (Mexico City, Addis Ababa, Kunming).',
      az: 'Tropik enliklərdə yüksəklik hesabına ilboyu mülayim yaz havası (Mexiko, Əddis-Əbəbə).',
    },
    criteria: 'Dry winter · Tmax < 22 °C',
  },
  {
    id: 13,
    code: 'Cwc',
    group: 'C',
    color: '#3c8c44',
    name: { en: 'Cold subtropical highland', az: 'Soyuq subtropik dağlıq' },
    short: {
      en: 'High Andean and Himalayan plateaus just below the treeline with dry winters and cool summers.',
      az: 'Meşə sərhədinə yaxın yüksək And və Himalay yaylaları; quru qış, sərin yay.',
    },
    criteria: 'Dry winter · < 4 mo > 10 °C',
  },
  {
    id: 14,
    code: 'Cfa',
    group: 'C',
    color: '#b5e35b',
    name: { en: 'Humid subtropical', az: 'Rütubətli subtropik' },
    short: {
      en: 'Hot humid summers, mild winters, and precipitation across all seasons (Lankaran coast, Tokyo, Buenos Aires, SE USA).',
      az: 'İsti rütubətli yay, mülayim qış və ilboyu yağıntı (Lənkəran, Tokio, Buenos-Ayres, ABŞ cənub-şərqi).',
    },
    criteria: 'No dry season · Tmax ≥ 22 °C',
  },
  {
    id: 15,
    code: 'Cfb',
    group: 'C',
    color: '#69d462',
    name: { en: 'Temperate oceanic', az: 'Mülayim dəniz' },
    short: {
      en: 'Dominated by moist westerlies: cool summers, mild winters, frequent rain and cloud (London, Paris, New Zealand).',
      az: 'Rütubətli qərb küləklərinin təsiri: sərin yay, yumşaq qış, bərabər yağıntı (London, Paris, Yeni Zelandiya).',
    },
    criteria: 'No dry season · Tmax < 22 °C',
  },
  {
    id: 16,
    code: 'Cfc',
    group: 'C',
    color: '#3ba33a',
    name: { en: 'Subpolar oceanic', az: 'Subqütb dəniz' },
    short: {
      en: 'Windy, cool, oceanic margins near polar latitudes with mild winters for their latitude (Iceland, Faroe Islands, Southern Chile).',
      az: 'Küləkli və sərin subqütb sahilləri; enliyinə görə yumşaq qış (İslandiya, Farer adaları, Cənubi Çili).',
    },
    criteria: 'No dry season · < 4 mo > 10 °C',
  },
  // Group D — Continental
  {
    id: 17,
    code: 'Dsa',
    group: 'D',
    color: '#cf48c4',
    name: { en: 'Hot-summer continental (dry summer)', az: 'Quru yaylı isti kontinental' },
    short: {
      en: 'Mediterranean precipitation rhythm combined with cold continental winters (Zagros, Anatolian/Caucasus foothills, Central Asia).',
      az: 'Quru isti yay və şaxtalı qarlı qış (Anadolu, Qafqaz dağətəyi, Mərkəzi Asiya dağətəyi).',
    },
    criteria: 'Tmin < 0 °C · dry hot summer',
  },
  {
    id: 18,
    code: 'Dsb',
    group: 'D',
    color: '#a83ea8',
    name: { en: 'Warm-summer continental (dry summer)', az: 'Quru yaylı mülayim kontinental' },
    short: {
      en: 'Mountain and plateau zones with snowy winters and warm dry summers (Eastern Anatolia, Greater Caucasus highlands, Sierra Nevada).',
      az: 'Qarlı soyuq qış və quru mülayim yaylı dağlıq ərazilər (Şərqi Anadolu, Böyük Qafqaz, Syerra-Nevada).',
    },
    criteria: 'Tmin < 0 °C · dry warm summer',
  },
  {
    id: 19,
    code: 'Dsc',
    group: 'D',
    color: '#88488c',
    name: { en: 'Dry-summer subarctic', az: 'Quru yaylı subarktik' },
    short: {
      en: 'High-mountain or subarctic climate with long freezing winters and short dry summers.',
      az: 'Uzun şaxtalı qış və qısa quru yaylı yüksək dağlıq/subarktik iqlim.',
    },
    criteria: 'Tmin < 0 °C · dry cool summer',
  },
  {
    id: 20,
    code: 'Dsd',
    group: 'D',
    color: '#826487',
    name: { en: 'Extremely cold dry-summer subarctic', az: 'Çox şaxtalı quru yaylı subarktik' },
    short: {
      en: 'Rare extreme continental pockets with coldest month below −38 °C and dry summers.',
      az: 'Ən soyuq ayı −38 °C-dən aşağı olan nadir kəskin kontinental ərazilər.',
    },
    criteria: 'Tmin < −38 °C · dry summer',
  },
  {
    id: 21,
    code: 'Dwa',
    group: 'D',
    color: '#9ca8f0',
    name: { en: 'Monsoon hot-summer continental', az: 'Musonlu isti kontinental' },
    short: {
      en: 'Hot rainy monsoon summers and cold dry winters shaped by the Siberian High (Beijing, Seoul).',
      az: 'Yayda isti muson yağışları, qışda Sibir antisiklonu ilə quru şaxta (Pekin, Seul).',
    },
    criteria: 'Tmin < 0 °C · dry winter · Tmax ≥ 22 °C',
  },
  {
    id: 22,
    code: 'Dwb',
    group: 'D',
    color: '#6380d6',
    name: { en: 'Monsoon warm-summer continental', az: 'Musonlu mülayim kontinental' },
    short: {
      en: 'Warm wet summers and long dry freezing winters (Vladivostok, Manchuria, Northern Mongolia).',
      az: 'Rütubətli mülayim yay və uzun quru şaxtalı qış (Vladivostok, Mancuriya).',
    },
    criteria: 'Tmin < 0 °C · dry winter · Tmax < 22 °C',
  },
  {
    id: 23,
    code: 'Dwc',
    group: 'D',
    color: '#4e58b0',
    name: { en: 'Monsoon subarctic', az: 'Quru qışlı subarktik' },
    short: {
      en: 'Severe dry Siberian winters and brief mild rainy summers (Transbaikalia, Eastern Siberia).',
      az: 'Sərt quru Sibir qışı və qısa yağışlı yay (Zabaykalye, Şərqi Sibir).',
    },
    criteria: 'Tmin < 0 °C · dry winter · subarctic',
  },
  {
    id: 24,
    code: 'Dwd',
    group: 'D',
    color: '#3c268c',
    name: { en: 'Extreme monsoon subarctic', az: 'Kəskin şaxtalı subarktik' },
    short: {
      en: 'Earth’s largest annual temperature swings: −45 °C winters to +20 °C summers (Yakutia / Oymyakon).',
      az: 'Yer üzündə ən böyük illik temperatur amplitudu: −45 °C qış, +20 °C yay (Yakutiya / Oymyakon).',
    },
    criteria: 'Tmin < −38 °C · dry winter',
  },
  {
    id: 25,
    code: 'Dfa',
    group: 'D',
    color: '#34d4d9',
    name: { en: 'Hot-summer humid continental', az: 'İsti yaylı rütubətli kontinental' },
    short: {
      en: 'Four distinct seasons with hot humid summers and snowy cold winters (Chicago, Bucharest, Sapporo).',
      az: 'Dörd kəskin fəsil: isti rütubətli yay və qarlı soyuq qış (Çikaqo, Buxarest, Sapporo).',
    },
    criteria: 'Tmin < 0 °C · Tmax ≥ 22 °C',
  },
  {
    id: 26,
    code: 'Dfb',
    group: 'D',
    color: '#52b6e6',
    name: { en: 'Warm-summer humid continental', az: 'Mülayim yaylı rütubətli kontinental' },
    short: {
      en: 'Long snowy winters and pleasant green summers across northern plains (Moscow, Helsinki, Toronto, Warsaw).',
      az: 'Uzun qarlı qış və mülayim yaşıl yay (Moskva, Helsinki, Toronto, Varşava).',
    },
    criteria: 'Tmin < 0 °C · Tmax < 22 °C',
  },
  {
    id: 27,
    code: 'Dfc',
    group: 'D',
    color: '#1b858a',
    name: { en: 'Subarctic (taiga)', az: 'Subarktik (tayqa)' },
    short: {
      en: 'Vast boreal forest climate with long severe winters and 1–3 cool summer months (Siberia, Yukon, Lapland).',
      az: 'Geniş boreal tayqa iqlimi; uzun sərt qış və 1–3 aylıq sərin yay (Sibir, Yukon, Laplandiya).',
    },
    criteria: 'Tmin < 0 °C · 1–3 mo > 10 °C',
  },
  {
    id: 28,
    code: 'Dfd',
    group: 'D',
    color: '#15546e',
    name: { en: 'Extremely cold subarctic', az: 'Çox sərt subarktik' },
    short: {
      en: 'Permafrost interior Siberia with extreme winter cold below −38 °C (Yakutsk, Verkhoyansk).',
      az: 'Əbədi donuşluq zonası; ən soyuq ay −38 °C-dən aşağı (Yakutsk, Verxoyansk).',
    },
    criteria: 'Tmin < −38 °C · permafrost',
  },
  // Group E — Polar
  {
    id: 29,
    code: 'ET',
    group: 'E',
    color: '#b4bcc4',
    name: { en: 'Tundra & alpine', az: 'Tundra və alp (yüksək dağ)' },
    short: {
      en: 'Treeless permafrost plains and high mountain peaks where the warmest month stays between 0 and 10 °C (Arctic coast, Tibet, Andes).',
      az: 'Ağacsız əbədi donuşluq düzənlikləri və yüksək dağ zirvələri; ən isti ay 0–10 °C (Arktika sahili, Tibet, And).',
    },
    criteria: '0 °C ≤ Tmax < 10 °C',
  },
  {
    id: 30,
    code: 'EF',
    group: 'E',
    color: '#737f8c',
    name: { en: 'Ice cap (polar frost)', az: 'Buzlaq (qütb şaxtası)' },
    short: {
      en: 'Permanent ice sheets where every month averages below freezing (Antarctica, interior Greenland).',
      az: 'Bütün aylarda orta temperatur 0 °C-dən aşağı olan daimi buz örtüyü (Antarktida, Qrenlandiya daxili).',
    },
    criteria: 'Tmax < 0 °C all year',
  },
];

export const KOPPEN_BY_ID = new Map<number, KoppenClass>(KOPPEN_CLASSES.map((c) => [c.id, c]));

// ------------------------------------------------------------------ Biomes ----
export interface BiomeInfo {
  id: number; // 1..15 (pixel value in biomes_2017.png)
  key: string;
  color: string;
  name: BiText;
  summary: BiText;
  soil: BiText;
  flora: BiText;
  fauna: BiText;
  climateLink: BiText;
}

export const BIOMES: BiomeInfo[] = [
  {
    id: 1,
    key: 'rainforest',
    color: '#1e8a52',
    name: { en: 'Tropical rainforest', az: 'Ekvatorial yağış meşəsi (Hileya)' },
    summary: {
      en: 'Multi-layered evergreen canopy holding over half of Earth’s terrestrial species across the Amazon, Congo, and SE Asia.',
      az: 'Çoxyaruslu həmişəyaşıl meşələr; Yer kürəsində quru növlərinin yarıdan çoxunu özündə cəmləyir (Amazon, Konqo, İndoneziya).',
    },
    soil: {
      en: 'Ferralsols / Red-yellow lateritic soils — deeply weathered, iron-rich, nutrient-poor (nutrients locked in biomass).',
      az: 'Qırmızı-sarı ferrallit (laterit) torpaqlar — dərin aşınmış, dəmirlə zəngin, humusca kasıb (qida maddələri biokütlədə toplanır).',
    },
    flora: {
      en: 'Mahogany, rubber tree (Hevea), kapok, oil palm, lianas, epiphytic orchids, ferns, cacao.',
      az: 'Qırmızı ağac, heveya (kauçuk), seyba, yağlı palma, lianlar, epifit orxideyalar, qıjılar, kakao.',
    },
    fauna: {
      en: 'Jaguar, gorilla, chimpanzee, orangutan, toucan, macaw, poison-dart frogs, sloths, anaconda.',
      az: 'Yaquar, qorilla, şimpanze, oranqutan, tukan, ara tutuquşusu, ağac qurbağaları, ərincək, anakonda.',
    },
    climateLink: { en: 'Af / Am · 24–28 °C · > 2,000 mm/yr', az: 'Af / Am · 24–28 °C · > 2000 mm/il' },
  },
  {
    id: 2,
    key: 'dryForest',
    color: '#7da838',
    name: { en: 'Tropical dry & monsoon forest', az: 'Tropik quru və muson meşələri' },
    summary: {
      en: 'Seasonal deciduous forests shedding leaves during the dry months to conserve moisture (India, Indochina, Central America).',
      az: 'Quraq mövsümdə rütubəti qorumaq üçün yarpağını tökən mövsümi tropik meşələr (Hindistan, Hind-Çin, Mərkəzi Amerika).',
    },
    soil: {
      en: 'Red tropical & volcanic Luvisols / Vertisols — less leached and more fertile than rainforest soils.',
      az: 'Qırmızı tropik və qara tropik (vertisol) torpaqlar — yağış meşələrindən daha məhsuldardır.',
    },
    flora: {
      en: 'Teak, sal, bamboo groves, tamarind, drought-deciduous acacias and dry-forest figs.',
      az: 'Tik ağacı, sal, bambuk meşəlikləri, tamarind, quraqlığa davamlı akasiyalar.',
    },
    fauna: {
      en: 'Bengal tiger, Asian elephant, Indian rhinoceros, sloth bear, macaques, peafowl.',
      az: 'Benqal pələngi, Asiya fili, Hindistan kərgədanı, makakalar, tovuzquşu.',
    },
    climateLink: { en: 'Aw / Am · seasonal monsoon rain', az: 'Aw / Am · mövsümi muson yağışları' },
  },
  {
    id: 3,
    key: 'tropConifer',
    color: '#4ea064',
    name: { en: 'Tropical & subtropical conifer forest', az: 'Tropik iynəyarpaqlı meşələr' },
    summary: {
      en: 'Subtropical highland pine and fir forests adapted to seasonal drought and frequent low-intensity fire (Mexico, Central America, Himalayas).',
      az: 'Mövsümi quraqlığa uyğunlaşmış subtropik dağlıq şam meşələri (Meksika, Mərkəzi Amerika, Himalay ətəkləri).',
    },
    soil: {
      en: 'Andosols (volcanic mountain soils) and acidic Cambisols.',
      az: 'Vulkanik dağ torpaqları (andosollar) və qonur dağ-meşə torpaqları.',
    },
    flora: {
      en: 'Montezuma & Caribbean pines, oyamel fir, highland oaks, epiphytic bromeliads.',
      az: 'Meksika və Karib şamları, oyamel küknarı, dağ palıdları, bromeliyalar.',
    },
    fauna: {
      en: 'Monarch butterfly (overwintering colonies), resplendent quetzal, puma, collared peccary.',
      az: 'Monarx kəpənəklərinin qışlama koloniyaları, ketsal quşu, puma.',
    },
    climateLink: { en: 'Cwb / Aw · mild dry-winter highlands', az: 'Cwb / Aw · mülayim quru qışlı dağlıq' },
  },
  {
    id: 4,
    key: 'tempBroadleaf',
    color: '#3f9c6c',
    name: { en: 'Temperate broadleaf & mixed forest', az: 'Mülayim enliyarpaqlı və qarışıq meşələr' },
    summary: {
      en: 'Four-season deciduous and mixed forests across Europe, Eastern North America, East Asia, and the Caucasus.',
      az: 'Dörd fəsilli enliyarpaqlı və qarışıq meşələr: Avropa, Şərqi Şimali Amerika, Şərqi Asiya və Qafqaz (Hirkan meşələri daxil).',
    },
    soil: {
      en: 'Brown forest soils (Cambisols / Luvisols) & grey forest soils — rich leaf-litter humus.',
      az: 'Qonur dağ-meşə, boz meşə və sarı torpaqlar — yarpaq çürüntüsü ilə zəngin məhsuldar torpaqlar.',
    },
    flora: {
      en: 'Oak, beech, hornbeam, maple, birch, chestnut, Persian ironwood (Parrotia) in Hyrcanian forests.',
      az: 'Palıd, fıstıq, vələs, ağcaqayın, şabalıd, dəmirağac (Hirkan relikt meşələri).',
    },
    fauna: {
      en: 'Red deer, brown bear, Eurasian lynx, wild boar, Caucasian leopard, red fox, woodpeckers.',
      az: 'Nəcib maral, qonur ayı, vaşaq, çöl donuzu, Qafqaz bəbiri, tülkü, ağacdələnlər.',
    },
    climateLink: { en: 'Cfb / Cfa / Dfb · 600–1,500 mm/yr', az: 'Cfb / Cfa / Dfb · 600–1500 mm/il' },
  },
  {
    id: 5,
    key: 'tempConifer',
    color: '#2d7a64',
    name: { en: 'Temperate conifer forest', az: 'Mülayim iynəyarpaqlı meşələr' },
    summary: {
      en: 'Towering evergreen conifer forests of coastal rain belts and mountain slopes (Pacific Northwest, Alps, Carpathians, Caucasus).',
      az: 'Rütubətli sahil və dağ yamaclarının nəhəng iynəyarpaqlı meşələri (Sakit okean şimal-qərbi, Alplar, Qafqaz).',
    },
    soil: {
      en: 'Acidic Podzols and deep mossy mountain Cambisols.',
      az: 'Turş podzol və qalın mamırlı dağ-meşə torpaqları.',
    },
    flora: {
      en: 'Coast redwood, giant sequoia, Douglas fir, Norway spruce, Caucasian fir, cedar.',
      az: 'Sekvoya, Duqlas şamı, Avropa küknarı, Qafqaz ağşamı, sidr.',
    },
    fauna: {
      en: 'Grizzly & black bear, elk, wolverine, spotted owl, chamois, golden eagle.',
      az: 'Qrizli və qonur ayı, sığın, şahin, köpgər, berkut qartalı.',
    },
    climateLink: { en: 'Cfb / Csb / Dfb · moist coasts & mountains', az: 'Cfb / Csb / Dfb · rütubətli sahil və dağlar' },
  },
  {
    id: 6,
    key: 'taiga',
    color: '#286470',
    name: { en: 'Taiga (Boreal forest)', az: 'Tayqa (Boreal meşələr)' },
    summary: {
      en: 'Earth’s largest terrestrial biome: a circumpolar belt of frost-hardy conifers across Siberia, Scandinavia, and Canada.',
      az: 'Yer kürəsinin ən böyük quru biyomu: Sibir, Skandinaviya və Kanada boyunca uzanan şaxtaya davamlı iynəyarpaqlı qurşaq.',
    },
    soil: {
      en: 'Podzols (ash-grey acidic soils) & permafrost-affected Gelisols with slow organic decay.',
      az: 'Podzol (kül rəngli turş) və tayqa-donuşluq torpaqları — soyuq səbəbilə çürüntü yavaş gedir.',
    },
    flora: {
      en: 'Siberian larch, spruce, Scots pine, fir, dwarf birch, sphagnum moss, bilberry & cranberry.',
      az: 'Sibir qaraşamı, küknar, şam, ağşam, tozağacı, sfaqnum mamırı, qaragilə və mərcangilə.',
    },
    fauna: {
      en: 'Moose (elk), grey wolf, brown bear, sable, Siberian tiger (Far East), lynx, snowy owl.',
      az: 'Sığın, boz canavar, qonur ayı, samur, Amur pələngi, vaşaq, bayquş.',
    },
    climateLink: { en: 'Dfc / Dfd / Dwc · long cold winters', az: 'Dfc / Dfd / Dwc · uzun şaxtalı qış' },
  },
  {
    id: 7,
    key: 'savanna',
    color: '#d4a33b',
    name: { en: 'Savanna & tropical grasslands', az: 'Savanlar və seyrək meşələr' },
    summary: {
      en: 'Sun-drenched tropical grasslands dotted with fire-adapted trees, shaped by wet/dry seasons (Serengeti, Llanos, Cerrado, Northern Australia).',
      az: 'Mövsümi yağışlı və quraq dövrlərlə formalaşan, tək-tək ağaclı geniş tropik otlaqlar (Serengeti, Lyanos, Şimali Avstraliya).',
    },
    soil: {
      en: 'Red-brown savanna soils (Ferric Luvisols / Lixisols) — iron-tinted, fertile during the wet season.',
      az: 'Qırmızı-qonur savan torpaqları — rütubətli mövsümdə məhsuldar, quraq dövrdə bərkiyir.',
    },
    flora: {
      en: 'Baobab, umbrella thorn acacia, elephant grass, eucalyptus (Australia), bottle tree.',
      az: 'Baobab, çətirvari akasiya, fil otu, evkalipt (Avstraliya), şüşə ağacı.',
    },
    fauna: {
      en: 'African elephant, giraffe, lion, cheetah, zebra, wildebeest, kangaroo & emu (Australia), termites.',
      az: 'Afrika fili, zürafə, şir, hepard, zebra, qnu antilopu, kenquru və emu (Avstraliya), termitlər.',
    },
    climateLink: { en: 'Aw / BSh · wet summer, dry winter', az: 'Aw / BSh · rütubətli yay, quru qış' },
  },
  {
    id: 8,
    key: 'steppe',
    color: '#c4be52',
    name: { en: 'Steppe & temperate grasslands', az: 'Bozqır / Çöl (Step) və preri' },
    summary: {
      en: 'Treeless mid-latitude grasslands across Eurasia (Steppe), North America (Prairie), and South America (Pampas) — the world’s breadbaskets.',
      az: 'Avrasiya çölləri (step), Şimali Amerika preriləri və Cənubi Amerika pampası — dünyanın əsas taxıl anbarları.',
    },
    soil: {
      en: 'Chernozems (black earth) & Chestnut soils (Kastanozems) — Earth’s thickest, richest humus soils.',
      az: 'Qara torpaqlar (çernozyom) və şabalıdı torpaqlar — Yer üzünün ən qalın və məhsuldar humuslu torpaqları.',
    },
    flora: {
      en: 'Feather grass (Stipa), fescue, sagebrush (wormwood), wild tulips, steppe clover.',
      az: 'Kovıl (lələkotu), topalotu, yovşan, çöl lalələri, taxıl otları.',
    },
    fauna: {
      en: 'Saiga antelope, American bison, Przewalski’s horse, steppe eagle, marmot, prairie dog, wolf.',
      az: 'Sayqaq antilopu, Amerika bizonu, Prjevalski atı, çöl qartalı, sünbülqıran, canavar.',
    },
    climateLink: { en: 'BSk / Dfb / Dfa · 250–550 mm/yr', az: 'BSk / Dfb / Dfa · 250–550 mm/il' },
  },
  {
    id: 9,
    key: 'wetlands',
    color: '#46a8a8',
    name: { en: 'Flooded grasslands & wetlands', az: 'Subasar çəmənliklər və bataqlıqlar' },
    summary: {
      en: 'Seasonally inundated alluvial basins and deltas of immense aquatic biodiversity (Pantanal, Everglades, Okavango, Sudd).',
      az: 'Mövsümi daşqınlara məruz qalan zəngin su-bataqlıq ekosistemləri (Pantanal, Everqleyds, Okavanqo, Sudd).',
    },
    soil: {
      en: 'Alluvial Gleysols and organic Histosols (peat soils) saturated with groundwater.',
      az: 'Allüvial çəmən-bataqlıq (qley) və torflu torpaqlar.',
    },
    flora: {
      en: 'Papyrus, sawgrass, water lilies, marsh reeds, bald cypress.',
      az: 'Papirus, qamış, su zanbaqları, bataqlıq sərvləri.',
    },
    fauna: {
      en: 'Capybara, giant otter, caiman, hippopotamus, flamingos, jabiru stork, migratory waterfowl.',
      az: 'Kapibara, kayman, begemot, flaminqo, leyləklər və köçəri su quşları.',
    },
    climateLink: { en: 'Aw / Cfa / BSh · seasonal river flooding', az: 'Aw / Cfa / BSh · mövsümi çay daşqınları' },
  },
  {
    id: 10,
    key: 'alpine',
    color: '#9c7eb8',
    name: { en: 'High mountain (Alpine / Montane)', az: 'Yüksək dağ (Alp və subalp)' },
    summary: {
      en: 'Vertical altitudinal zonation above the treeline across the Himalayas/Tibet, Andes, Alps, Ethiopian Highlands, and Caucasus.',
      az: 'Meşə sərhədindən yuxarıda yüksəklik qurşaqlığı ilə seçilən zonalar: Himalay/Tibet, And, Alp, Efiopiya və Qafqaz.',
    },
    soil: {
      en: 'Stony mountain-meadow soils (Leptosols / Umbrisols) — shallow, cold, well-drained.',
      az: 'Dağ-çəmən və ibtidai daşlı dağ torpaqları — nazik, sərin və skeletli.',
    },
    flora: {
      en: 'Alpine cushion plants, edelweiss, rhododendron, Andean giant Puya & páramo Espeletia, lichens.',
      az: 'Alp yastıq bitkiləri, edelveys, rododendron, And paramo bitkiləri, alp çəmən otları və şibyələr.',
    },
    fauna: {
      en: 'Snow leopard, yak, East Caucasian tur, Andean condor, vicuña, alpine ibex, marmot.',
      az: 'Qar bəbiri (irbis), yak, Dağıstan dağ keçisi (tur), And kondoru, vikunya, dağ marmotu.',
    },
    climateLink: { en: 'ET / Cwb / Dsb · −6.5 °C per 1,000 m', az: 'ET / Cwb / Dsb · hər 1000 m-də −6.5 °C' },
  },
  {
    id: 11,
    key: 'tundra',
    color: '#88a8b8',
    name: { en: 'Tundra', az: 'Tundra' },
    summary: {
      en: 'Treeless Arctic plains underlain by permafrost with short cool summers and polar winter darkness (Northern Siberia, Alaska, Nunavut).',
      az: 'Əbədi donuşluq üzərində yerləşən ağacsız Arktika düzənlikləri; qısa sərin yay, uzun qütb gecəsi.',
    },
    soil: {
      en: 'Tundra-gley permafrost soils (Cryosols / Gelisols) — permanently frozen subsoil, waterlogged in summer.',
      az: 'Tundra-qley əbədi donuşluq torpaqları — alt qat daim donmuş, yayda bataqlıqlaşmış olur.',
    },
    flora: {
      en: 'Reindeer lichen (Cladonia), mosses, sedges, cotton grass, dwarf willow and dwarf birch.',
      az: 'Maral mamırı (yagel), sfaqnum, cırtdan söyüd, cırtdan tozağacı, qütb laləsi.',
    },
    fauna: {
      en: 'Reindeer (caribou), Arctic fox, muskox, polar bear (coast), snowy owl, lemmings.',
      az: 'Şimal maralı, qütb tülküsü, müşk öküzü, ağ ayı (sahildə), ağ bayquş, lemminqlər.',
    },
    climateLink: { en: 'ET · warmest month 0–10 °C · permafrost', az: 'ET · ən isti ay 0–10 °C · əbədi donuşluq' },
  },
  {
    id: 12,
    key: 'mediterranean',
    color: '#c96f4a',
    name: { en: 'Mediterranean (Sclerophyllous)', az: 'Aralıq dənizi (Sərt yarpaqlı)' },
    summary: {
      en: 'Evergreen hard-leaved woodlands and aromatic scrub adapted to hot dry summers and wet winters (Mediterranean Basin, California, Cape, SW Australia).',
      az: 'İsti quru yay və rütubətli qışa uyğunlaşmış həmişəyaşıl sərt yarpaqlı meşə və kolluqlar (Aralıq dənizi, Kaliforniya, Kap, Cənub-Qərbi Avstraliya).',
    },
    soil: {
      en: 'Cinnamon soils & Terra Rossa (Chromic Luvisols) — iron-oxide reddish calcareous soils.',
      az: 'Qəhvəyi və qırmızımtıl "terra-rossa" torpaqları — əhəngdaşı üzərində formalaşmış məhsuldar torpaqlar.',
    },
    flora: {
      en: 'Olive, cork oak, stone pine, cypress, laurel, rosemary, lavender, maquis / chaparral scrub.',
      az: 'Zeytun, mantar palıdı, sərv, dəfnə, lavanda, rozmarin, makvis və qarriqa kolluqları.',
    },
    fauna: {
      en: 'Iberian lynx, Barbary macaque, mouflon, Hermann’s tortoise, wild goat, bee-eater.',
      az: 'İberiya vaşağı, muflon, quru tısbağaları, çöl keçisi, qızlarquşu.',
    },
    climateLink: { en: 'Csa / Csb · dry summer, mild wet winter', az: 'Csa / Csb · quru yay, mülayim yağışlı qış' },
  },
  {
    id: 13,
    key: 'desert',
    color: '#d98f54',
    name: { en: 'Desert & semi-desert', az: 'Səhralar və yarımsəhralar' },
    summary: {
      en: 'Arid landscapes receiving < 250 mm rain/yr with extreme diurnal temperature swings (Sahara, Arabia, Gobi, Atacama, Kura-Aras semi-desert).',
      az: 'İllik yağıntısı 250 mm-dən az, sutkalıq temperatur fərqi kəskin olan quraq zonalar (Böyük Səhra, Qobi, Atakama, Kür-Araz yarımsəhrası).',
    },
    soil: {
      en: 'Grey-brown desert soils (Aridisols / Calcisols) & saline Solonchaks — minimal humus, mineral/salt crusts.',
      az: 'Boz-qonur səhra, boz-çəmən torpaqlar və şoranlıqlar — humus çox az, duz və gips qatı yüksəkdir.',
    },
    flora: {
      en: 'Saxaul, camelthorn, date palm (oases), saguaro cactus (Americas), welwitschia (Namib), wormwood.',
      az: 'Saksaul, dəvətikanı, xurma palması (vahələrdə), kaktuslar (Amerika), yovşan, şorangə.',
    },
    fauna: {
      en: 'Dromedary & Bactrian camel, fennec fox, goitered gazelle (ceyran), Arabian oryx, horned viper, jerboa.',
      az: 'Birhörgüclü və ikihörgüclü dəvə, fenek tülküsü, ceyran, oriks, gürzə, ərəbdovşanı.',
    },
    climateLink: { en: 'BWh / BWk / BSh / BSk · < 250 mm/yr', az: 'BWh / BWk / BSh / BSk · < 250 mm/il' },
  },
  {
    id: 14,
    key: 'mangroves',
    color: '#1b968e',
    name: { en: 'Mangroves', az: 'Manqrov meşələri' },
    summary: {
      en: 'Salt-tolerant intertidal coastal forests shielding tropical shorelines from storm surge (Sundarbans, Amazon delta, Borneo).',
      az: 'Tropik sahilləri qabarma-çəkilmə və qasırğalardan qoruyan duza davamlı sahil meşələri (Sundarbans, Amazon deltası).',
    },
    soil: {
      en: 'Saline tidal muds (Thionic Fluvisols / Solonchaks) — anoxic, rich in organic silt.',
      az: 'Duzlu qabarma-çəkilmə lil torpaqları — oksigeni az, üzvi maddələrlə zəngin.',
    },
    flora: {
      en: 'Red, black, and white mangroves (Rhizophora, Avicennia) with arching stilt roots and breathing pneumatophores.',
      az: 'Rizofora və avisenniya manqrov ağacları — dayaq kökləri və tənəffüs kökləri ilə.',
    },
    fauna: {
      en: 'Mudskipper, fiddler crab, saltwater crocodile, Bengal tiger (Sundarbans), scarlet ibis, manatee.',
      az: 'Lil sıçrayanı, xərçənglər, duzlu su timsahı, Benqal pələngi (Sundarbans), qırmızı ibis.',
    },
    climateLink: { en: 'Af / Am / Aw · warm tidal coasts', az: 'Af / Am / Aw · isti qabarma-çəkilmə sahilləri' },
  },
  {
    id: 15,
    key: 'ice',
    color: '#9db4cc',
    name: { en: 'Polar ice cap & glacial rock', az: 'Qütb buzlaqları (Arktik və Antarktik səhralar)' },
    summary: {
      en: 'Kilometres-thick continental ice sheets of Antarctica and Greenland — Earth’s primary freshwater reservoir and albedo mirror.',
      az: 'Antarktida və Qrenlandiyanın kilometrlərlə qalın buz qalxanları — Yer kürəsinin əsas şirin su ehtiyatı.',
    },
    soil: {
      en: 'No developed soil — glacial ice, firn, and frost-shattered bare polar bedrock (nunataks).',
      az: 'İnkişaf etmiş torpaq yoxdur — daimi buz, firn və şaxta aşınmasına məruz qalmış çılpaq qaya.',
    },
    flora: {
      en: 'Endolithic microbes, snow algae, sparse crustose lichens and mosses on coastal ice-free nunataks.',
      az: 'Qar yosunları, buzsuz sahil qayalıqlarında (nunataklarda) nadir şibyə və mamırlar.',
    },
    fauna: {
      en: 'Emperor & Adélie penguins, leopard & Weddell seals (Antarctica); polar bear & Arctic tern (Greenland coasts).',
      az: 'İmperator pinqvini, suitilər (Antarktida); ağ ayı, qütb qağayısı (Qrenlandiya sahilləri).',
    },
    climateLink: { en: 'EF · Tmax < 0 °C · < 150 mm/yr snow', az: 'EF · Tmax < 0 °C · qar yağıntısı' },
  },
];

export const BIOME_BY_ID = new Map<number, BiomeInfo>(BIOMES.map((b) => [b.id, b]));

// ------------------------------------------------------------------ Atmospheric Cells ----
export interface AtmoCellInfo {
  id: 'hadley' | 'ferrel' | 'polar';
  latBand: string;
  color: string;
  name: BiText;
  surfaceWind: BiText;
  pressure: BiText;
  mechanism: BiText;
}

export const ATMO_CELLS: AtmoCellInfo[] = [
  {
    id: 'hadley',
    latBand: '0° – 30° N/S',
    color: '#ff964a',
    name: { en: 'Hadley Cell', az: 'Hedli hüceyrəsi' },
    surfaceWind: { en: 'NE & SE Trade Winds', az: 'Şimal-Şərq və Cənub-Şərq Alizeləri (Passatlar)' },
    pressure: { en: 'Rises at Equatorial Low (ITCZ) → Sinks at 30° Subtropical High', az: 'Ekvatoral Alçak Təzyiqdə (ITCZ) qalxır → 30° Subtropik Yüksək Təzyiqdə enir' },
    mechanism: {
      en: 'Intense solar heating lifts moist air at the equator (rainforests), flows poleward aloft, and sinks dry at ~30° creating Earth’s major desert belts.',
      az: 'Güclü günəş istiliyi ekvatorda rütubətli havanı qaldırır (yağış meşələri), yuxarıda qütblərə axır və ~30° enlikdə quru enərək səhra qurşaqlarını yaradır.',
    },
  },
  {
    id: 'ferrel',
    latBand: '30° – 60° N/S',
    color: '#5ec8ff',
    name: { en: 'Ferrel Cell', az: 'Ferrel hüceyrəsi' },
    surfaceWind: { en: 'Prevailing Westerlies', az: 'Qərb küləkləri' },
    pressure: { en: 'Flows from 30° Subtropical High → 60° Subpolar Low', az: '30° Subtropik Yüksək Təzyiqdən → 60° Subqütb Alçak Təzyiqinə doğru' },
    mechanism: {
      en: 'Thermally indirect gear between Hadley and Polar cells. Coriolis deflects poleward surface air eastward, steering mid-latitude cyclones and temperate rains.',
      az: 'Hedli və Qütb hüceyrələri arasında ötürücü mexanizm. Koriolis qüvvəsi qütbə axan havanı şərqə döndərərək Qərb küləklərini və mülayim enlik siklonlarını yaradır.',
    },
  },
  {
    id: 'polar',
    latBand: '60° – 90° N/S',
    color: '#9fb4ff',
    name: { en: 'Polar Cell', az: 'Qütb hüceyrəsi' },
    surfaceWind: { en: 'Polar Easterlies', az: 'Qütb şərq küləkləri' },
    pressure: { en: 'Sinks at 90° Polar High → Rises at 60° Polar Front', az: '90° Qütb Yüksək Təzyiqində enir → 60° Qütb Cəbhəsində qalxır' },
    mechanism: {
      en: 'Cold dense air subsides over the poles and spreads equatorward, colliding with warm westerlies along the 60° Polar Front beneath the Polar Jet Stream.',
      az: 'Soyuq ağır hava qütblərdə enib ekvatora yayılır və 60° enlikdə Qərb küləkləri ilə toqquşaraq Qütb cəbhəsini və Jet axınını yaradır.',
    },
  },
];

// ------------------------------------------------------------------ Showcase Climate Spots ----
export interface ClimatePreset {
  id: string;
  lat: number;
  lon: number;
  name: BiText;
  tag: BiText;
}

export const CLIMATE_PRESETS: ClimatePreset[] = [
  { id: 'baku', lat: 40.41, lon: 49.87, name: { en: 'Baku', az: 'Bakı' }, tag: { en: 'BWk · Arid steppe', az: 'BWk · Quru yarımsəhra' } },
  { id: 'amazon', lat: -3.12, lon: -60.02, name: { en: 'Amazon (Manaus)', az: 'Amazon (Manaus)' }, tag: { en: 'Af · Rainforest', az: 'Af · Yağış meşəsi' } },
  { id: 'sahara', lat: 22.79, lon: 5.53, name: { en: 'Sahara', az: 'Böyük Səhra' }, tag: { en: 'BWh · Hot desert', az: 'BWh · İsti səhra' } },
  { id: 'mumbai', lat: 19.08, lon: 72.88, name: { en: 'Mumbai', az: 'Mumbay' }, tag: { en: 'Am · Monsoon', az: 'Am · Muson' } },
  { id: 'rome', lat: 41.9, lon: 12.5, name: { en: 'Rome', az: 'Roma' }, tag: { en: 'Csa · Mediterranean', az: 'Csa · Aralıq dənizi' } },
  { id: 'yakutsk', lat: 62.03, lon: 129.73, name: { en: 'Yakutsk', az: 'Yakutsk' }, tag: { en: 'Dfd · Taiga', az: 'Dfd · Tayqa' } },
  { id: 'tundra', lat: 71.29, lon: -156.79, name: { en: 'Utqiaġvik', az: 'Utkiaqvik' }, tag: { en: 'ET · Tundra', az: 'ET · Tundra' } },
  { id: 'lhasa', lat: 29.65, lon: 91.1, name: { en: 'Tibet (Lhasa)', az: 'Tibet (Lhasa)' }, tag: { en: 'Alpine · Montane', az: 'Alp · Yüksək dağ' } },
];

// ------------------------------------------------------------------ WMO Weather Codes ----
export function wmoWeather(code: number | null, lang: 'en' | 'az'): { icon: string; label: string } {
  if (code == null) return { icon: '·', label: lang === 'az' ? 'Məlumat yoxdur' : 'Unavailable' };
  const m: Record<number, [string, string, string]> = {
    0: ['☀', 'Clear sky', 'Açıq səma'],
    1: ['🌤', 'Mainly clear', 'Əsasən açıq'],
    2: ['⛅', 'Partly cloudy', 'Dəyişkən buludlu'],
    3: ['☁', 'Overcast', 'Tutqun buludlu'],
    45: ['🌫', 'Fog', 'Duman'],
    48: ['🌫', 'Depositing rime fog', 'Qırovlu duman'],
    51: ['🌦', 'Light drizzle', 'Yüngül çiskin'],
    53: ['🌦', 'Moderate drizzle', 'Orta çiskin'],
    55: ['🌧', 'Dense drizzle', 'Sıx çiskin'],
    56: ['🌧', 'Freezing drizzle', 'Buzlu çiskin'],
    57: ['🌧', 'Dense freezing drizzle', 'Güclü buzlu çiskin'],
    61: ['🌧', 'Slight rain', 'Yüngül yağış'],
    63: ['🌧', 'Moderate rain', 'Orta yağış'],
    65: ['🌧', 'Heavy rain', 'Güclü yağış'],
    66: ['🌧', 'Freezing rain', 'Buzlu yağış'],
    67: ['🌧', 'Heavy freezing rain', 'Güclü buzlu yağış'],
    71: ['🌨', 'Slight snow', 'Yüngül qar'],
    73: ['🌨', 'Moderate snow', 'Orta qar'],
    75: ['❄', 'Heavy snow', 'Güclü qar'],
    77: ['❄', 'Snow grains', 'Qar dənələri'],
    80: ['🌦', 'Rain showers', 'Leysan yağış'],
    81: ['🌧', 'Moderate showers', 'Orta leysan'],
    82: ['⛈', 'Violent showers', 'Şiddətli leysan'],
    85: ['🌨', 'Snow showers', 'Qar leysanı'],
    86: ['❄', 'Heavy snow showers', 'Güclü qar leysanı'],
    95: ['⛈', 'Thunderstorm', 'Şimşəkli tufan'],
    96: ['⛈', 'Thunderstorm with hail', 'Dolulu şimşək'],
    99: ['⛈', 'Severe hailstorm', 'Güclü dolu fırtınası'],
  };
  const hit = m[code];
  if (!hit) return { icon: '☁', label: `WMO ${code}` };
  return { icon: hit[0], label: lang === 'az' ? hit[2] : hit[1] };
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
