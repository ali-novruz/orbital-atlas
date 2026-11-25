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

