# ORBITAL ATLAS — ürün ve mimari notları

Tarayıcıda çalışan, canlı gerçek veriyle beslenen 3D Dünya / uzay / küresel olaylar komuta merkezi.

## Brif
- **Hedef:** Açılınca etkileyici, derin, akıcı bir 3D komuta merkezi.
- **Sınır:** API key gerektirmeyen gerçek canlı veri; uydurma/sahte veri yok. Kaynak çökerse UI açıkça hata/bayat durumunu gösterir.
- **Bitti sayılır:** Gerçek tarayıcıda sıfır konsol hatası, tüm katmanlar canlı veriyle dolu, ekran görüntüleriyle doğrulanmış görsel kalite.

## Doğrulanmış veri kaynakları (2026-11-21 probe)
| Feed | URL | CORS | Not |
|---|---|---|---|
| Uydu TLE | celestrak.org/NORAD/elements/gp.php?GROUP=<g>&FORMAT=tle | * | Grup başına 2 saatte 1 indirme; aksi 403. Disk cache şart |
| Depremler | earthquake.usgs.gov/.../summary/2.5_week.geojson | * | 1 dk güncel |
| Doğa olayları | eonet.gsfc.nasa.gov/api/v3/events?status=open | * | yangın, fırtına (iz), volkan, buz |
| Aurora | services.swpc.noaa.gov/json/ovation_aurora_latest.json | * | 360x181 olasılık ızgarası |
| Kp | services.swpc.noaa.gov/products/noaa-planetary-k-index.json | * | |
| Güneş rüzgârı | services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json, rtsw_mag_1m.json | * | 3MB/1.7MB → sunucuda kırp |
| X-ışını | services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json | * | flare sınıfı |
| NOAA ölçekleri | services.swpc.noaa.gov/products/noaa-scales.json | * | R/S/G |
| Haberler | api.spaceflightnewsapi.net/v4/articles | * | |
| Fırlatmalar | ll.thespacedevs.com/2.3.0/launches/upcoming | * | 15 istek/saat → 30 dk cache |
| Uzaydaki insanlar | ll.thespacedevs.com/2.3.0/astronauts/?in_space=true | * | open-notify BAYAT (2024 ekibi) → kullanma |
| NEO yakın geçiş | ssd-api.jpl.nasa.gov/cad.api | yok | proxy |
| Geçiş/uzay aracı yörüngeleri | ssd.jpl.nasa.gov/api/horizons.api (VECTORS, 500@399, ICRF) | yok | Paralel isteğe 503 → sunucuda tek kuyruk + retry. SOHO/DSCOVR efemerisi ~3 hafta ileriyi kapsar ("No ephemeris after …" → pencere kırpılır) |
| Güneş görüntüsü | sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_<ch>.jpg | yok | proxy |
| Canlı bulut | clouds.matteason.co.uk/images/4096x2048/clouds.jpg | * | 3 saatte bir güncellenir |
| Uçaklar | opensky-network.org/api/states/all | kısıtlı | anonim 400 kredi/gün, istek 4 kredi → 5 dk cache |

## Doku kaynakları
- Gündüz: NASA GIBS WMS `BlueMarble_NextGeneration` 8192x4096
- Gece: NASA GIBS `VIIRS_Black_Marble` 8192x4096
- Kara/su maskesi: GIBS `OSM_Land_Water_Map`
- Yükselti + batimetri: NOAA NCEI ETOPO 2022 60" surface (THREDDS OPeNDAP, ngdc.noaa.gov). Tam dosya 478 MB ve sunucu ~50 KB/s/akış → OPeNDAP ile 3' adımlı global + 1' bölge blokları (Himalaya-Tibet, Kafkas, Alpler, And) paralel çekildi. `scripts/build_terrain.py`.
- 60" hücreler ortalama: tek zirveler biraz alçak okunur (Everest hücresi ~8.16 km).
- Gökyüzü: NASA SVS Deep Star Maps 2020 (starmap_2020_8k.exr, ekvatoral koordinat)
- Yıldızlar: HYG v4.1 (mag < 6.5)
- Ay: NASA SVS CGI Moon Kit lroc_color_poles_4k
- (eoimages.gsfc.nasa.gov 2026-11'de erişilemez)

## Mimari
- Vite + TypeScript + three.js (vanilla, framework yok). satellite.js (SGP4, worker'da), astronomy-engine (Güneş/Ay).
- `server/api.ts`: tek route tablosu, TTL + disk cache (`.cache/`), upstream hata → son iyi veri `stale:true` + yaş ile; hiç veri yoksa 502 ve UI'da açık hata.
  Dev'de Vite middleware, prod'da `server/serve.ts` (static + api).
- Sahne çerçevesi: inertial (ECI ≈ TEME/EQD). scene = (X, Z, -Y). Dünya grubu rotation.y = GMST.
  Yıldızlar/Güneş/Ay/uydular inertial; yer olayları Dünya grubunun çocuğu. Birim: 1 = 6371 km.
- Uydular: worker tüm uyduları sürekli yayar → pozisyon+hız Float32Array; vertex shader p + v·dt + ½a·dt² ile ara kareleri doldurur.
- Atmosfer: tek saçılmalı (Rayleigh+Mie) raymarch kabuk shader'ı.
- Postfx: bloom + ACES/AgX + vinyet/grain.

## Fiziki coğrafiya atlası (2026-11-25)
- Geometri: Natural Earth 1:10m (rivers_lake_centerlines, lakes, geography_marine/regions polys, elevation_points, land) — public domain.
- Sayılar: Wikidata (her öğede QID) + kanonik referans (Wikipedia / USGS / ICPDR / NOAA ETOPO1 / Five Deeps). Betik her QID'i çekip >%5 sapmaları listeler; bilinmeyen → null.
- Akıntı yolları: NOAA Ocean Service + Tomczak & Godfrey şemalarına göre ara noktalar; ≤50 km yoğunlaştırılıp ne_10m_land'e karşı denizde olduğu doğrulanır (aksi halde build hatası).
- İç yapı: PREM (Dziewonski & Anderson 1981) yoğunluk / basınç / Vp / Vs; sınırlar 35/410/660 km kuralı; sıcaklıklar model tahmini (≈).
- Üret: `python -P -E scripts/build_physio.py` (shapely, numpy; ham dosyalar %TEMP% altında). Doğrula: `node scripts/verify_physio.mjs <url> shots/physio <senaryo…>` (dev sunucuyu `ATLAS_CACHE_DIR` ile .cache kopyasında çalıştır).

## Klimatoloji, Atmosfer ve Biyocoğrafya (2026-11-25)
- Köppen-Geiger (1991–2020): Beck et al. (2023) *Scientific Data* 10:724 (0.1°, 30 sınıf, CC BY 4.0) → `public/assets/koppen_1991_2020.png` (3600×1800 indeksli 8-bit PNG).
- Doğal Bölgeler / Biyomlar: Dinerstein et al. (2017) RESOLVE Ecoregions / WWF 14 karasal biyom + Qütb buzlağı → `public/assets/biomes_2017.png` (1800×900 indeksli 8-bit PNG); her biyomda toprak tipi, flora ve fauna bilgisi.
- Canlı Hava + 12 Aylık Klimatogram: `/api/climate?lat=..&lon=..` (`server/climate.ts`) — Open-Meteo Forecast (anlık, 15 dk bellek cache) + Open-Meteo ERA5 Archive 2015–2024 (12 aylık normal, 24 saat bellek cache; `.cache/` klasörüne yazmaz).
- Küresel Rüzgâr & Basınç + 3D Hücreler: Alizeler, Batı rüzgârları, Kutup rüzgârları, Jet akımları, mevsimsel yön değiştiren Muson akışları, hareketli ITCZ + basınç merkezleri ve 3D Hadley/Ferrel/Kutup atmosfer hücreleri.
- Üret: `python -P -E scripts/build_climate.py` (ham zip dosyaları `%TEMP%\orbital_climate_raw` altında). Doğrula: `node scripts/verify_climate.mjs`.


## Siyasi, Beşeri ve İktisadi Coğrafiya (2026-11-25)
- Sınırlar: Natural Earth 1:50m Admin-0 (242 birim), `shapely.coverage_simplify` (ortak sınırlar aynı kalır) → `public/assets/countries.json` (delta-int halkalar) + `countries_index.rle` (4096×2048 8-bit ülke indeksi, RLE; tıklama O(1), GPU dolgu/vurgu).
- Ülke faktları: **REST Countries artık API key istiyor (v3/v5 2026-11)** → onun açık veri kaynağı mledoze/countries (ODbL) build-time'da gömülü. AZ adlar Wikidata (ülke/şehir/başkent etiketleri; dil P220 / para birimi P498 SPARQL). Chrome'un Intl'inde `az` verisi yok → Intl.DisplayNames kullanma.
- Canlı: `/api/worldbank` (WDI 8 gösterge, mrnev=1, 12 saat bellek), `/api/cable?id=` (TeleGeography detay, 24 saat), `/api/flag?cc=` (flagcdn PNG, 7 gün). `server/human.ts`: yalnız bellek, 2 dk hata backoff, redirect yok, bayt limiti; tazelik X-Fetched-At / X-Stale header'larında. Başkent havası mevcut `/api/climate` ile.
- Şehirler: NE 1:10m populated places → başkentler + ≥1 mln + meqapolisler (≥10 mln, BMT WUP 2018 2025 tahmini) + Qafqaz (AZE/GEO/ARM ≥5k, çevre ≥100k) = 761. Ülke ataması poligon testiyle (NE'de Kapan AZE yazılı → `CITY_A3_FIX`).
- Kablolar: TeleGeography cable-geo + landing-point-geo (CC BY-NC-SA 3.0, şematik). Ticaret: `searoute` (Eurostat MARNET) ile 10 deniz koridoru + Orta Dəhliz (dəmir yolu ayaqları qovşaq şəhərləri üzərindən, sxematik); 7 darboğaz rəqəmləri EIA (2026-03 rev.), SCA, ACP, Britannica.
- Üret: `python -P -E scripts/build_human.py` (ham dosyalar `%TEMP%\orbital_human_raw`). Doğrula: `node scripts/verify_human.mjs shots/human` (izole .cache kopyası). Deep link: `?human=political,cities,cables,trade&country=AZE&compare=AZE,JPN` / `compare=city:Baku,city:London`.

## Coğrafiya Müəllim və Şagird Studiyası (2026-11-25)
- **Üst Mod Keçidi:** `.topbar` daxilində `Kosmos` | `Coğrafiya` | `Dərs / Quiz` (`Space` | `Geography` | `Lessons & Quiz`) seçicisi; yalnız aktiv rejimə aid qatlar və icmal vərəqləri göstərilir (`Coğrafiya` rejimində peyk/buraxılış/aurora səs-küyü gizlənir, `Kosmos`-a qayıdanda bərpa olunur).
- **6 İnteraktiv Dərs Turu (`src/studio/lessons.ts`, 37 dayanacaq):** 1) Ox meyilliliyi, fəsillər və saat qurşaqları (real gündönümü/bərabərlik tarixləri), 2) Litosfer tavaları, zəlzələlər və Odlu halqa (daxili kəsik + PB2002 + canlı USGS), 3) İqlim qurşaqları, küləklər və okean cərəyanları (Köppen, 3D Hedli/muson, Qolfstrim/Humboldt, biyomlar), 4) Dünya çayları, gölləri və yer formaları, 5) Strateji boğazlar, kanallar və qlobal ticarət (7 darboğaz + Orta Dəhliz), 6) **Azərbaycan və Qafqaz coğrafiyası** (qonşular, Xəzər, Böyük/Kiçik Qafqaz + ETOPO profili, Kür–Araz, 9 iqlim tipi, Orta Dəhliz).
- **İnteraktiv 3D Xəritə Quizi (`src/studio/quiz-data.ts`, `src/layers/quiz-marker.ts`):** 5 kateqoriya (Ölkələr, Paytaxtlar, Dağlar və Çaylar, Boğazlar/Kanallar/Dənizlər, İqlim və Biyomlar) + Qarışıq Atlas (55 sual). Cavab verilənədək xəritə etiketləri və tooltip-lər gizlənir; ölkələr poliqonla, çaylar/göllər xətt/sahil məsafəsi ilə qiymətləndirilir; seriya (streak) sayacı, 3D böyük dairə xəta qövsü, səhvdə kameranın doğru yerə uçuşu və öyrədici qeyd.
- **Sinif / Proyektor Rejimi (`A+`):** Böyük ekranda net oxunuş üçün şrift və kontrast gücləndiricisi, klaviatura idarəsi (`←`/`→`, `Space`, `H`, `Esc`), `localStorage` rekordları (`.cache/`-ə toxunmur).
- Doğrula: `node scripts/verify_studio.mjs shots/studio` (izole `.cache` kopyası). Deep link: `?mode=geo`, `?mode=studio`, `?lesson=azerbaijan-caucasus`, `?quiz=countries`.

## Günəş Sistemi rejimi (2026-11-28)
- Ayrı lazy chunk `src/solar/` (+ öz CSS-i, öz astronomy-engine nüsxəsi `astronomy-engine-solar` alias ilə): Yer açılışı yalnız mod düyməsinin ~0,7 KB gzip kodunu yükləyir; `astro` vendor chunk-ı HEAD ilə eyni hash.
- Öz canvas + WebGL konteksti (logarithmic depth); çıxanda hər şey dispose + `forceContextLoss()`. Yer döngüsü solar açıq olanda dayanır.
- Mövqelər: planetlər/Pluton/Ay/Qaliley peykləri astronomy-engine; cırtdan planetlər + Titan/Enselad/Fobos/Deymos/Triton/Xaron JPL Horizons oskulyasiya elementləri (2026-11-28), ±60 gün Horizons VECTORS ilə yoxlanıb (`.work/solar-data/`). Peyklərdə `n` ±730 günlük Horizons-a uyğunlaşdırılıb (J2), `nodeRate` = 0 (JPL Pnode Laplace qütbünə görədir).
- Fırlanma: IAU WGCCRE 2015; Ayın Yerə baxan nöqtəsi astronomy-engine librasiyası ilə 0,03° üst-üstə düşür (QA yoxlayır).
- Teksturlar: `reports/solar-textures.md` (USGS/NASA + Solar System Scope CC BY 4.0; Eris/Haumea/Makemake rəssam təsəvvürü — dosyedə yazılır).
- Doğrula: `npm run qa:solar` (35 yoxlama, ekran görüntüləri `shots/solar/`).

## Günəş Sistemi elmi laboratoriyası (2026-11-28)
- Məlumat: `src/solar/lab-data.ts` — NASA NSSDC fakt vərəqləri (2026-11-28 `curl` ilə çəkilib, xam nüsxə `.work/lab-data/raw/`): atmosfer % / ppm, səth təzyiqi, temperaturlar, gün uzunluğu, orta səth cazibəsi (`catalog.ts` də NSSDC "Surface gravity (mean)" dəyərlərinə keçirildi). Daxili quruluş radiusları dərc olunmuş modellərdir, hər cisimdə məqalə adı ilə (UI-də "≈ model").
- Günəş günü kataloqdan törədilir: 1/|1/P_rot − 1/P_orb|; NSSDC dəyərləri ilə ≤ 0,2 % (`scripts/verify_lab_data.ts`).
- Kəsik (`src/solar/interior.ts`): səth şeyderi kameraya baxan 90° dilimi atır, iki yarım-disk üz qatları real radius nisbətində çəkir; üzlər gövdə meşinin övladıdır (fırlanma + yastılıq miras qalır). Azimut uyğunluğu Antigravity (Gemini 4 Neon) ilə yoxlanıb.
- Müqayisə (`src/solar/compare.ts`): eyni renderer, ayrı Scene; materiallar əsas cismin uniform-larını referansla paylaşır (4K xəritə gələndə burada da kəskinləşir), fırlanma 2000× sürətli, ox meyli real. URL: `?cmp=earth,jupiter&cmpcut=1`.
- Zaman maşını: sürət işarəli log fəzasında hamar dəyişir (−10 il/s … 10 il/s, sıfırdan keçərək), dəstəklənən aralıq 1800–2299 (kepler cisimləri 2026 elementlərinin ekstrapolyasiyasıdır). Orrery uzunluqları real, məsafələr a^0,4 ilə sıxılıb; sürətlər vis-viva ilə indiki r-dən. URL: `?tm=1`, kəsik `?body=saturn&cut=1`.
- Doğrula: `npm run qa:lab` (məlumat yoxlaması + real Chrome AZ/EN masaüstü + telefon, ekran görüntüləri `shots/lab/`).

