"""Build the Physical Geography atlas asset (physio.json) for ORBITAL ATLAS.

Geometry: Natural Earth 1:10m physical vectors (public domain)
  ne_10m_rivers_lake_centerlines, ne_10m_lakes, ne_10m_geography_marine_polys,
  ne_10m_geography_regions_polys, ne_10m_geography_regions_elevation_points,
  ne_10m_land (ocean check for current paths and water features).
Numbers: curated, real published values. Most come straight from Wikidata (QID kept
  per item); where Wikidata is missing, an outlier, or uses a different definition,
  the canonical reference value (Wikipedia infobox / USGS / NOAA / ICPDR / Five Deeps)
  is used instead. Unknown -> null. The script re-fetches every QID from Wikidata and
  prints a cross-check table (our value vs. Wikidata) so drift is visible.
Ocean currents: schematic surface-current paths re-digitised as waypoints after the
  standard charts (NOAA Ocean Service; Tomczak & Godfrey, Regional Oceanography).
  Each path is densified to <= 50 km steps and every point must be ocean
  (not inside ne_10m_land, 5 km coastal tolerance) or the build fails.

Usage (run with an isolated-ish interpreter; shapely + numpy required):
  python -P scripts/build_physio.py [--ne-dir DIR] [--cache-dir DIR] [--out PATH] [--no-wikidata]
Defaults: --ne-dir %TEMP%/ne, --cache-dir %TEMP%/physio_raw, --out public/assets/physio.json
Missing Natural Earth files are downloaded into --ne-dir; Wikidata entities are cached
in --cache-dir (both outside the repo).
"""
import argparse
import heapq
import json
import math
import os
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

import shapely
from shapely.geometry import LineString, Point, shape
from shapely.ops import nearest_points, polylabel

UA = "OrbitalAtlas-build/1.0 (physical geography atlas asset builder)"
NE_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/{}.geojson"
WD_API = "https://www.wikidata.org/w/api.php"
RIVER_SIMPLIFY_DEG = 0.02
LAKE_SIMPLIFY_DEG = 0.01
DENSIFY_KM = 50.0
COAST_TOL_KM = 5.0
EARTH_R_KM = 6371.0088


def L(en, az):
    return {"en": en, "az": az}


SOURCES = [
    {"id": "naturalearth", "name": "Natural Earth 1:10m physical vectors (rivers & lake centerlines, lakes, marine & region polygons, elevation points, land)",
     "url": "https://www.naturalearthdata.com/", "license": "Public domain"},
    {"id": "wikidata", "name": "Wikidata (lengths, areas, depths, elevations, discharges; QID per item)",
     "url": "https://www.wikidata.org/", "license": "CC0 1.0"},
    {"id": "wikipedia", "name": "Wikipedia infobox/lead values (canonical cross-check and overrides, incl. Five Deeps / GEBCO trench depths)",
     "url": "https://en.wikipedia.org/", "license": "CC BY-SA 4.0"},
    {"id": "noaa-etopo1", "name": "Eakins & Sharman (2010), Volumes of the World's Oceans from ETOPO1, NOAA NGDC (ocean areas and mean depths)",
     "url": "https://www.ngdc.noaa.gov/mgg/global/etopo1_ocean_volumes.html", "license": "Public domain (US Government)"},
    {"id": "usgs", "name": "USGS Open-File Report 87-242, Largest Rivers in the United States (Mississippi discharge at mouth, Missouri length)",
     "url": "https://pubs.usgs.gov/of/1987/ofr87-242/", "license": "Public domain (US Government)"},
    {"id": "icpdr", "name": "ICPDR, Danube River Basin (mean discharge at the mouth)",
     "url": "https://www.icpdr.org/", "license": "Facts (not copyrightable)"},
    {"id": "noaa-currents", "name": "NOAA Ocean Service, Ocean currents tutorial (surface-current charts)",
     "url": "https://oceanservice.noaa.gov/education/tutorial_currents/", "license": "Public domain (US Government)"},
    {"id": "tomczak-godfrey", "name": "Tomczak & Godfrey, Regional Oceanography: an Introduction (current schematics; paths re-digitised as waypoints)",
     "url": "https://www.mt-oceanography.info/regoc/", "license": "Schematic paths re-digitised; facts only"},
]

# Shared text fragments --------------------------------------------------------
ATL = L("Atlantic Ocean", "Atlantik okeanı")
PAC = L("Pacific Ocean", "Sakit okean")
IND = L("Indian Ocean", "Hind okeanı")
ARC = L("Arctic Ocean", "Şimal Buzlu okeanı")
SOU = L("Southern Ocean", "Cənub okeanı")
CASP = L("Caspian Sea", "Xəzər dənizi")
FRESH = L("Freshwater", "Şirin su")
GC = L("Greater Caucasus", "Böyük Qafqaz")
HIM = L("Himalaya", "Himalay")

# =============================================================================
# RIVERS
# ne: Natural Earth rivernum ids making up the main stem (all feature classes).
# mouthRef: approximate real mouth / confluence (lon, lat) used to pick the sink.
# sinkKm: delta radius - degree-1 endpoints within it also count as mouths.
# =============================================================================
RIVERS = [
    dict(id="nile", qid="Q3392", name=L("Nile", "Nil"), rank=1, ne=[4, 17, 14, 16, 9, 5, 19, 20], mouthRef=(31.0, 31.5), sinkKm=160,
         facts=dict(lengthKm=6650, basinKm2=3400000, dischargeM3s=2830, mouth=L("Mediterranean Sea", "Aralıq dənizi"),
                    sourceName=L("Lake Victoria basin (Kagera headwaters); Blue Nile from Lake Tana", "Viktoriya gölü hövzəsi (Kagera mənbələri); Göy Nil Tana gölündən"),
                    countries=L("11 basin countries, incl. Uganda, South Sudan, Sudan, Ethiopia, Egypt", "Hövzədə 11 ölkə, o cümlədən Uqanda, Cənubi Sudan, Sudan, Efiopiya, Misir")),
         desc=L("Traditionally regarded as the world's longest river. The White and Blue Nile meet at Khartoum, and the Aswan High Dam impounds Lake Nasser.",
                "Ənənəvi olaraq dünyanın ən uzun çayı sayılır. Ağ və Göy Nil Xartumda birləşir, Asuan bəndi isə Nasir gölünü yaradır.")),
    dict(id="amazon", qid="Q3783", name=L("Amazon", "Amazon"), rank=1, ne=[2], mouthRef=(-50.5, -0.5), sinkKm=100,
         facts=dict(lengthKm=6400, basinKm2=7050000, dischargeM3s=209000, mouth=ATL,
                    sourceName=L("Andes of southern Peru (Apurímac–Mantaro headwaters)", "Cənubi Peru Andları (Apurimak–Mantaro mənbələri)"),
                    countries=L("Peru, Colombia, Brazil", "Peru, Kolumbiya, Braziliya")),
         desc=L("The largest river on Earth by discharge and drainage basin, carrying roughly a fifth of all river water that reaches the oceans.",
                "Su sərfi və hövzəsinin sahəsinə görə dünyanın ən böyük çayı; okeanlara çatan çay sularının təxminən beşdə birini daşıyır.")),
    dict(id="yangtze", qid="Q5413", name=L("Yangtze", "Yantszı"), rank=1, ne=[1, 18, 15, 13, 11], mouthRef=(121.9, 31.4), sinkKm=60,
         facts=dict(lengthKm=6300, basinKm2=1808500, dischargeM3s=31900, mouth=L("East China Sea", "Şərqi Çin dənizi"),
                    sourceName=L("Tanggula Mountains, Tibetan Plateau (Tuotuo headwater)", "Tanqla dağları, Tibet yaylası (Tuotuo mənbəyi)"),
                    countries=L("China", "Çin")),
         desc=L("Longest river in Asia and third-longest in the world. The Three Gorges Dam in Hubei is the world's largest hydropower station by installed capacity.",
                "Asiyanın ən uzun, dünyanın isə üçüncü ən uzun çayı. Hubeydəki Üç Dərə bəndi qoyuluş gücünə görə dünyanın ən böyük su elektrik stansiyasıdır.")),
    dict(id="mississippi", qid="Q1497", name=L("Mississippi", "Missisipi"), rank=1, ne=[156, 3], mouthRef=(-89.25, 29.15), sinkKm=80,
         facts=dict(lengthKm=3766, basinKm2=2981000, dischargeM3s=16792, mouth=L("Gulf of Mexico", "Meksika körfəzi"),
                    sourceName=L("Lake Itasca, Minnesota", "İtaska gölü, Minnesota"),
                    countries=L("United States (part of the basin in Canada)", "ABŞ (hövzənin bir hissəsi Kanadada)")),
         desc=L("Trunk river of North America's largest drainage basin; with the Missouri it forms the world's fourth-longest river system (about 6,275 km).",
                "Şimali Amerikanın ən böyük su hövzəsinin əsas çayı; Missuri ilə birlikdə dünyanın dördüncü ən uzun çay sistemini (təxminən 6 275 km) təşkil edir.")),
    dict(id="missouri", qid="Q5419", name=L("Missouri", "Missuri"), rank=1, ne=[8], mouthRef=(-90.12, 38.81), sinkKm=30,
         facts=dict(lengthKm=3767, basinKm2=1371010, dischargeM3s=2478, mouth=L("Mississippi River (above St. Louis)", "Missisipi çayı (Sent-Luisdən yuxarıda)"),
                    sourceName=L("Three Forks, Montana (Jefferson, Madison and Gallatin rivers)", "Three Forks, Montana (Cefferson, Medison və Qallatin çayları)"),
                    countries=L("United States (part of the basin in Canada)", "ABŞ (hövzənin bir hissəsi Kanadada)")),
         desc=L("Longest river of North America, rising in the Rocky Mountains of Montana and joining the Mississippi just north of St. Louis.",
                "Şimali Amerikanın ən uzun çayı; Montananın Qayalı dağlarından başlayır və Sent-Luisdən bir qədər şimalda Missisipiyə qovuşur.")),
    dict(id="yenisey", qid="Q78707", name=L("Yenisey", "Yenisey"), rank=1, ne=[113, 145], mouthRef=(82.7, 71.0), sinkKm=80,
         facts=dict(lengthKm=3487, basinKm2=2580000, dischargeM3s=19800, mouth=L("Kara Sea (Yenisey Gulf)", "Kara dənizi (Yenisey körfəzi)"),
                    sourceName=L("Kyzyl, Tuva (confluence of the Bolshoy and Maly Yenisey)", "Kızıl, Tuva (Böyük və Kiçik Yeniseyin qovuşması)"),
                    countries=L("Russia (part of the basin in Mongolia)", "Rusiya (hövzənin bir hissəsi Monqolustanda)")),
         desc=L("The largest river system draining into the Arctic Ocean; through its tributary the Angara it receives the outflow of Lake Baikal.",
                "Şimal Buzlu okeanına tökülən ən böyük çay sistemi; Anqara qolu vasitəsilə Baykal gölünün sularını qəbul edir.")),
    dict(id="ob", qid="Q973", name=L("Ob", "Ob"), rank=1, ne=[114, 24], mouthRef=(69.0, 66.8), sinkKm=60,
         facts=dict(lengthKm=3650, basinKm2=2990000, dischargeM3s=12492, mouth=L("Gulf of Ob, Kara Sea", "Ob körfəzi, Kara dənizi"),
                    sourceName=L("Confluence of the Biya and Katun (Altai)", "Biya və Katunun qovuşması (Altay)"),
                    countries=L("Russia (basin also in Kazakhstan, China, Mongolia)", "Rusiya (hövzə həmçinin Qazaxıstan, Çin, Monqolustanda)")),
         desc=L("Drains most of the West Siberian Plain; with its main tributary, the Irtysh, it forms a 5,410 km river system.",
                "Qərbi Sibir düzənliyinin böyük hissəsini drenaj edir; əsas qolu İrtışla birlikdə 5 410 km uzunluğunda çay sistemi təşkil edir.")),
    dict(id="lena", qid="Q46841", name=L("Lena", "Lena"), rank=1, ne=[12], mouthRef=(127.5, 72.5), sinkKm=220,
         facts=dict(lengthKm=4294, basinKm2=2490000, dischargeM3s=16350, mouth=L("Laptev Sea", "Laptevlər dənizi"),
                    sourceName=L("Baikal Mountains, west of Lake Baikal", "Baykalyanı silsilə, Baykal gölünün qərbi"),
                    countries=L("Russia", "Rusiya")),
         desc=L("Flows north through the permafrost of Yakutia and ends in a vast delta on the Laptev Sea.",
                "Yakutiyanın çoxillik donuşluq torpaqlarından şimala axır və Laptevlər dənizində geniş delta ilə bitir.")),
    dict(id="congo", qid="Q3503", name=L("Congo", "Konqo"), rank=1, ne=[45, 41, 43, 37], mouthRef=(12.3, -6.0), sinkKm=40,
         facts=dict(lengthKm=4700, basinKm2=4014500, dischargeM3s=41800, mouth=ATL,
                    sourceName=L("Chambeshi headwaters / Lualaba (Katanga)", "Çambeşi mənbələri / Lualaba (Katanqa)"),
                    countries=L("DR Congo, Republic of the Congo, Angola (basin: 9 countries)", "KDR, Konqo Respublikası, Anqola (hövzədə 9 ölkə)")),
         desc=L("Second-largest river in the world by discharge and the deepest known river, over 220 m deep in places; it crosses the equator twice.",
                "Su sərfinə görə dünyanın ikinci ən böyük və məlum ən dərin çayı (bəzi yerlərdə 220 m-dən çox); ekvatoru iki dəfə kəsir.")),
    dict(id="niger", qid="Q3542", name=L("Niger", "Niger"), rank=1, ne=[59], mouthRef=(6.0, 4.4), sinkKm=200,
         facts=dict(lengthKm=4180, basinKm2=2117700, dischargeM3s=None, mouth=L("Gulf of Guinea (Atlantic)", "Qvineya körfəzi (Atlantik)"),
                    sourceName=L("Guinea Highlands", "Qvineya yaylası"),
                    countries=L("Guinea, Mali, Niger, Benin, Nigeria", "Qvineya, Mali, Niger, Benin, Nigeriya")),
         desc=L("West Africa's principal river: it flows north-east into the Sahel, spreads into the Inner Niger Delta in Mali, then bends south-east to the Gulf of Guinea.",
                "Qərbi Afrikanın əsas çayı: şimal-şərqə Sahelə axır, Malidə Daxili Niger deltasını yaradır, sonra cənub-şərqə dönərək Qvineya körfəzinə tökülür.")),
    dict(id="mekong", qid="Q41179", name=L("Mekong", "Mekonq"), rank=1, ne=[46, 40, 35], mouthRef=(106.6, 9.6), sinkKm=150,
         facts=dict(lengthKm=4350, basinKm2=810000, dischargeM3s=15000, mouth=L("South China Sea", "Cənubi Çin dənizi"),
                    sourceName=L("Tibetan Plateau, Qinghai", "Tibet yaylası, Sinxay"),
                    countries=L("China, Myanmar, Laos, Thailand, Cambodia, Vietnam", "Çin, Myanma, Laos, Tailand, Kamboca, Vyetnam")),
         desc=L("Southeast Asia's longest river; its monsoon flood reverses the Tonlé Sap river and swells Cambodia's great lake.",
                "Cənub-Şərqi Asiyanın ən uzun çayı; musson daşqını Tonlesap çayının axınını tərsinə çevirir və Kambocanın böyük gölünü doldurur.")),
    dict(id="amur", qid="Q6862", name=L("Amur", "Amur"), rank=1, ne=[72], mouthRef=(140.7, 52.9), sinkKm=40,
         facts=dict(lengthKm=2824, basinKm2=1855000, dischargeM3s=12800, mouth=L("Amur Liman (Strait of Tartary / Sea of Okhotsk)", "Amur limanı (Tatar boğazı / Oxot dənizi)"),
                    sourceName=L("Confluence of the Shilka and Argun", "Şilka və Arqunun qovuşması"),
                    countries=L("Russia, China (part of the basin in Mongolia)", "Rusiya, Çin (hövzənin bir hissəsi Monqolustanda)")),
         desc=L("For much of its course it forms the border between Russia and China; the length is counted from the Shilka–Argun confluence.",
                "Axınının böyük hissəsində Rusiya ilə Çin arasında sərhəd təşkil edir; uzunluğu Şilka və Arqunun qovuşduğu yerdən hesablanır.")),
    dict(id="huanghe", qid="Q7355", name=L("Huang He (Yellow River)", "Huanxe (Sarı çay)"), rank=1, ne=[66, 95], mouthRef=(119.2, 37.75), sinkKm=40,
         facts=dict(lengthKm=5464, basinKm2=752000, dischargeM3s=2571, mouth=L("Bohai Sea", "Boxay dənizi"),
                    sourceName=L("Bayan Har Mountains, Qinghai", "Bayan-Xar dağları, Sinxay"),
                    countries=L("China", "Çin")),
         desc=L("Named for the yellow loess silt it carries, it is one of the most sediment-laden rivers on Earth and the cradle of early Chinese civilisation.",
                "Adını daşıdığı sarı lyos lilindən alır; dünyanın ən çox lil daşıyan çaylarından biri və erkən Çin sivilizasiyasının beşiyidir.")),
    dict(id="parana", qid="Q127892", name=L("Paraná", "Parana"), rank=1, ne=[36, 99], mouthRef=(-58.4, -34.0), sinkKm=60,
         facts=dict(lengthKm=4880, basinKm2=2582672, dischargeM3s=16000, mouth=L("Río de la Plata (Atlantic)", "La-Plata estuarisi (Atlantik)"),
                    sourceName=L("Confluence of the Paranaíba and Grande, Brazil", "Paranaiba və Qrande çaylarının qovuşması, Braziliya"),
                    countries=L("Brazil, Paraguay, Argentina", "Braziliya, Paraqvay, Argentina")),
         desc=L("South America's second-longest river; the Itaipu Dam on the Brazil–Paraguay border is one of the largest hydroelectric plants in the world.",
                "Cənubi Amerikanın ikinci ən uzun çayı; Braziliya–Paraqvay sərhədindəki İtaypu bəndi dünyanın ən böyük su elektrik stansiyalarındandır.")),
    dict(id="volga", qid="Q626", name=L("Volga", "Volqa"), rank=1, ne=[68], mouthRef=(47.9, 46.0), sinkKm=150,
         facts=dict(lengthKm=3530, basinKm2=1360000, dischargeM3s=8060, mouth=CASP,
                    sourceName=L("Valdai Hills", "Valday yüksəkliyi"), countries=L("Russia", "Rusiya")),
         desc=L("Europe's longest river and the largest inflow to the Caspian Sea, which it enters through a broad delta below Astrakhan.",
                "Avropanın ən uzun çayı və Xəzər dənizinin əsas qidalandırıcısı; Həştərxandan aşağıda geniş delta ilə Xəzərə tökülür.")),
    dict(id="danube", qid="Q1653", name=L("Danube", "Dunay"), rank=1, ne=[25, 38], mouthRef=(29.6, 45.2), sinkKm=100,
         facts=dict(lengthKm=2850, basinKm2=801463, dischargeM3s=6500, mouth=L("Black Sea", "Qara dəniz"),
                    sourceName=L("Black Forest, Germany (Breg and Brigach)", "Şvarsvald, Almaniya (Breq və Brigax)"),
                    countries=L("10 countries, from Germany to Ukraine", "Almaniyadan Ukraynaya qədər 10 ölkə")),
         desc=L("Europe's second-longest river, flowing through more countries than any other river and through four capitals: Vienna, Bratislava, Budapest and Belgrade.",
                "Avropanın ikinci ən uzun çayı; dünyada ən çox ölkədən və dörd paytaxtdan — Vyana, Bratislava, Budapeşt və Belqraddan keçir.")),
    dict(id="kura", qid="Q156557", name=L("Kura", "Kür"), rank=1, ne=[747], mouthRef=(49.3, 39.3), sinkKm=30,
         facts=dict(lengthKm=1515, basinKm2=188000, dischargeM3s=575, mouth=CASP,
                    sourceName=L("Kars Plateau, north-eastern Turkey", "Qars yaylası, Türkiyənin şimal-şərqi"),
                    countries=L("Turkey, Georgia, Azerbaijan", "Türkiyə, Gürcüstan, Azərbaycan")),
         desc=L("The longest river of the South Caucasus. It feeds the Mingachevir Reservoir, is joined by the Aras at Sabirabad and enters the Caspian near Neftchala.",
                "Cənubi Qafqazın ən uzun çayı. Mingəçevir su anbarını qidalandırır, Sabirabadda Araz ona qovuşur və Neftçala yaxınlığında Xəzərə tökülür.")),
    dict(id="aras", qid="Q179751", name=L("Aras", "Araz"), rank=1, ne=[911], mouthRef=(48.5, 40.0), sinkKm=20,
         facts=dict(lengthKm=1072, basinKm2=102000, dischargeM3s=285, mouth=L("Kura River (at Sabirabad)", "Kür çayı (Sabirabadda)"),
                    sourceName=L("Bingöl Mountains, Turkey", "Bingöl dağları, Türkiyə"),
                    countries=L("Turkey, Armenia, Azerbaijan, Iran", "Türkiyə, Ermənistan, Azərbaycan, İran")),
         desc=L("Main tributary of the Kura; along much of its course it marks the border of Azerbaijan, including Nakhchivan, with Iran.",
                "Kürün əsas qolu; axınının böyük hissəsi boyunca Azərbaycanın, o cümlədən Naxçıvanın İranla sərhədini təşkil edir.")),
    dict(id="ganges", qid="Q5089", name=L("Ganges", "Qanq"), rank=1, ne=[55], mouthRef=(89.5, 21.8), sinkKm=260,
         facts=dict(lengthKm=2525, basinKm2=1060000, dischargeM3s=12000, mouth=L("Bay of Bengal", "Benqal körfəzi"),
                    sourceName=L("Gangotri Glacier (Bhagirathi), Uttarakhand", "Qanqotri buzlağı (Bhaqirathi), Uttarakhand"),
                    countries=L("India, Bangladesh", "Hindistan, Banqladeş")),
         desc=L("Sacred river of Hinduism; together with the Brahmaputra it builds the Ganges–Brahmaputra delta, the largest river delta on Earth.",
                "Hinduizmin müqəddəs çayı; Brahmaputra ilə birlikdə dünyanın ən böyük çay deltası olan Qanq–Brahmaputra deltasını yaradır.")),
    dict(id="indus", qid="Q7348", name=L("Indus", "Hind"), rank=1, ne=[56], mouthRef=(67.5, 24.0), sinkKm=120,
         facts=dict(lengthKm=3180, basinKm2=1165000, dischargeM3s=6600, mouth=L("Arabian Sea", "Ərəbistan dənizi"),
                    sourceName=L("Tibetan Plateau near Lake Manasarovar", "Tibet yaylası, Manasarovar gölü yaxınlığı"),
                    countries=L("China, India, Pakistan", "Çin, Hindistan, Pakistan")),
         desc=L("Lifeline of Pakistan's irrigated agriculture and the river of the ancient Indus Valley Civilisation.",
                "Pakistanın suvarma əkinçiliyinin əsas mənbəyi və qədim Hind vadisi sivilizasiyasının çayı.")),
    dict(id="tigris", qid="Q35591", name=L("Tigris", "Dəclə"), rank=2, ne=[135], mouthRef=(47.43, 31.0), sinkKm=40,
         facts=dict(lengthKm=1850, basinKm2=375000, dischargeM3s=1014, mouth=L("Shatt al-Arab → Persian Gulf", "Şatt-əl-Ərəb → Fars körfəzi"),
                    sourceName=L("Lake Hazar, Taurus Mountains, Turkey", "Hazar gölü, Toros dağları, Türkiyə"),
                    countries=L("Turkey, Syria, Iraq", "Türkiyə, Suriya, İraq")),
         desc=L("Eastern river of Mesopotamia, flowing past Mosul and Baghdad and joining the Euphrates at Al-Qurna to form the Shatt al-Arab.",
                "Mesopotamiyanın şərq çayı; Mosul və Bağdaddan keçir, Əl-Qurnada Fəratla birləşərək Şatt-əl-Ərəbi yaradır.")),
    dict(id="euphrates", qid="Q34589", name=L("Euphrates", "Fərat"), rank=2, ne=[62], mouthRef=(47.43, 31.0), sinkKm=40,
         facts=dict(lengthKm=2800, basinKm2=None, dischargeM3s=None, mouth=L("Shatt al-Arab → Persian Gulf", "Şatt-əl-Ərəb → Fars körfəzi"),
                    sourceName=L("Confluence of the Karasu and Murat, eastern Turkey", "Qarasu və Muradın qovuşması, Şərqi Türkiyə"),
                    countries=L("Turkey, Syria, Iraq", "Türkiyə, Suriya, İraq")),
         desc=L("Longest river of Western Asia; with the Tigris it frames Mesopotamia, and its flow is now heavily regulated by dams in Turkey and Syria.",
                "Qərbi Asiyanın ən uzun çayı; Dəclə ilə birlikdə Mesopotamiyanı əhatə edir, axını Türkiyə və Suriyadakı bəndlərlə güclü tənzimlənir.")),
    dict(id="mackenzie", qid="Q3411", name=L("Mackenzie", "Makkenzi"), rank=1, ne=[34], mouthRef=(-135.0, 69.2), sinkKm=150,
         facts=dict(lengthKm=1738, basinKm2=1805200, dischargeM3s=10700, mouth=L("Beaufort Sea (Arctic Ocean)", "Bofort dənizi (Şimal Buzlu okeanı)"),
                    sourceName=L("Great Slave Lake", "Böyük Kölə gölü"), countries=L("Canada", "Kanada")),
         desc=L("Canada's longest river system: 1,738 km from Great Slave Lake, or 4,241 km measured from the head of the Finlay River.",
                "Kanadanın ən uzun çay sistemi: Böyük Kölə gölündən 1 738 km, Finley çayının mənbəyindən hesablandıqda isə 4 241 km.")),
    dict(id="zambezi", qid="Q43106", name=L("Zambezi", "Zambezi"), rank=2, ne=[70], mouthRef=(36.3, -18.8), sinkKm=100,
         facts=dict(lengthKm=2574, basinKm2=1390000, dischargeM3s=None, mouth=L("Indian Ocean (Mozambique Channel)", "Hind okeanı (Mozambik boğazı)"),
                    sourceName=L("Kalene Hills, north-western Zambia", "Kalene təpələri, Zambiyanın şimal-qərbi"),
                    countries=L("Zambia, Angola, Namibia, Botswana, Zimbabwe, Mozambique", "Zambiya, Anqola, Namibiya, Botsvana, Zimbabve, Mozambik")),
         desc=L("Africa's fourth-longest river; it plunges over Victoria Falls and is dammed at Kariba and Cahora Bassa.",
                "Afrikanın dördüncü ən uzun çayı; Viktoriya şəlaləsindən tökülür, Kariba və Kahora-Basa bəndləri ilə tənzimlənir.")),
    dict(id="ural", qid="Q80240", name=L("Ural", "Ural"), rank=2, ne=[111], mouthRef=(51.8, 46.9), sinkKm=60,
         facts=dict(lengthKm=2428, basinKm2=231000, dischargeM3s=400, mouth=CASP,
                    sourceName=L("Southern Ural Mountains, Bashkortostan", "Cənubi Ural dağları, Başqırdıstan"),
                    countries=L("Russia, Kazakhstan", "Rusiya, Qazaxıstan")),
         desc=L("Often cited as part of the conventional boundary between Europe and Asia in its lower course.",
                "Aşağı axını çox vaxt Avropa ilə Asiya arasındakı şərti sərhədin bir hissəsi kimi göstərilir.")),
    dict(id="dnieper", qid="Q40855", name=L("Dnieper", "Dnepr"), rank=2, ne=[116], mouthRef=(31.9, 46.6), sinkKm=40,
         facts=dict(lengthKm=2201, basinKm2=504000, dischargeM3s=1670, mouth=L("Dnieper–Bug Estuary, Black Sea", "Dnepr-Buq limanı, Qara dəniz"),
                    sourceName=L("Valdai Hills, Smolensk Oblast", "Valday yüksəkliyi, Smolensk vilayəti"),
                    countries=L("Russia, Belarus, Ukraine", "Rusiya, Belarus, Ukrayna")),
         desc=L("Fourth-longest river in Europe, flowing through Kyiv; much of its Ukrainian course is a chain of reservoirs.",
                "Avropanın dördüncü ən uzun çayı, Kiyevdən keçir; Ukraynadakı axınının böyük hissəsi su anbarları zənciridir.")),
    dict(id="don", qid="Q1229", name=L("Don", "Don"), rank=2, ne=[277], mouthRef=(39.3, 47.1), sinkKm=30,
         facts=dict(lengthKm=1870, basinKm2=422000, dischargeM3s=935, mouth=L("Sea of Azov", "Azov dənizi"),
                    sourceName=L("Central Russian Upland near Novomoskovsk", "Orta Rusiya yüksəkliyi, Novomoskovsk yaxınlığı"),
                    countries=L("Russia (part of the basin in Ukraine)", "Rusiya (hövzənin bir hissəsi Ukraynada)")),
         desc=L("Linked to the Volga by the Volga–Don Canal, it enters the Sea of Azov below Rostov-on-Don.",
                "Volqa–Don kanalı ilə Volqaya bağlanır, Rostov-na-Donudan aşağıda Azov dənizinə tökülür.")),
    dict(id="rhine", qid="Q584", name=L("Rhine", "Reyn"), rank=2, ne=[105, 140, 150], mouthRef=(4.1, 51.98), sinkKm=60,
         facts=dict(lengthKm=1233, basinKm2=185000, dischargeM3s=2200, mouth=L("North Sea", "Şimal dənizi"),
                    sourceName=L("Lake Toma (Vorderrhein), Swiss Alps", "Toma gölü (Ön Reyn), İsveçrə Alpları"),
                    countries=L("Switzerland, Liechtenstein, Austria, Germany, France, Netherlands", "İsveçrə, Lixtenşteyn, Avstriya, Almaniya, Fransa, Niderland")),
         desc=L("Western Europe's busiest inland waterway, running from the Alps through Lake Constance to its delta in the Netherlands.",
                "Qərbi Avropanın ən işlək daxili su yolu; Alplardan Bodensee gölündən keçərək Niderlanddakı deltasına axır.")),
    dict(id="stlawrence", qid="Q134750", name=L("St. Lawrence", "Müqəddəs Lavrenti"), rank=2, ne=[23], mouthRef=(-64.5, 49.5), sinkKm=10,
         facts=dict(lengthKm=1197, basinKm2=1344200, dischargeM3s=10400, mouth=L("Gulf of St. Lawrence (Atlantic)", "Müqəddəs Lavrenti körfəzi (Atlantik)"),
                    sourceName=L("Lake Ontario", "Ontario gölü"), countries=L("Canada, United States", "Kanada, ABŞ")),
         desc=L("Outlet of the Great Lakes; with the St. Lawrence Seaway it lets ocean-going ships reach the heart of North America.",
                "Böyük göllərin axarı; Müqəddəs Lavrenti dəniz yolu okean gəmilərinin Şimali Amerikanın içərilərinə çatmasına imkan verir.")),
    dict(id="orinoco", qid="Q131792", name=L("Orinoco", "Orinoko"), rank=2, ne=[75], mouthRef=(-61.0, 8.6), sinkKm=150,
         facts=dict(lengthKm=2140, basinKm2=989000, dischargeM3s=30000, mouth=ATL,
                    sourceName=L("Parima Highlands, Venezuela", "Parima dağları, Venesuela"),
                    countries=L("Venezuela, Colombia", "Venesuela, Kolumbiya")),
         desc=L("Drains most of Venezuela into a broad Atlantic delta; the Casiquiare channel naturally links it with the Amazon basin.",
                "Venesuelanın böyük hissəsinin sularını geniş Atlantik deltasına aparır; Kasikyare axarı onu təbii yolla Amazon hövzəsinə bağlayır.")),
    dict(id="murray", qid="Q183078", name=L("Murray", "Marrey"), rank=2, ne=[54, 97], mouthRef=(139.0, -35.55), sinkKm=60,
         facts=dict(lengthKm=2508, basinKm2=1061469, dischargeM3s=767, mouth=L("Southern Ocean (Encounter Bay, via Lake Alexandrina)", "Cənub okeanı (Enkaunter körfəzi, Aleksandrina gölü vasitəsilə)"),
                    sourceName=L("Australian Alps near Mount Kosciuszko", "Avstraliya Alpları, Kosçyuşko dağı yaxınlığı"),
                    countries=L("Australia", "Avstraliya")),
         desc=L("Australia's longest river; the Murray–Darling basin covers about one-seventh of the continent.",
                "Avstraliyanın ən uzun çayı; Marrey–Darlinq hövzəsi materikin təxminən yeddidə birini tutur.")),
    dict(id="amudarya", qid="Q8493", name=L("Amu Darya", "Amudərya"), rank=2, ne=[199], mouthRef=(59.3, 44.3), sinkKm=80,
         facts=dict(lengthKm=2620, basinKm2=None, dischargeM3s=None, mouth=L("Aral Sea (now rarely reached)", "Aral dənizi (artıq nadir hallarda çatır)"),
                    sourceName=L("Pamirs (confluence of the Panj and Vakhsh)", "Pamir (Pənc və Vəxşin qovuşması)"),
                    countries=L("Afghanistan, Tajikistan, Uzbekistan, Turkmenistan", "Əfqanıstan, Tacikistan, Özbəkistan, Türkmənistan")),
         desc=L("Central Asia's largest river by flow; Soviet-era irrigation withdrawals from it and the Syr Darya caused the collapse of the Aral Sea.",
                "Su sərfinə görə Orta Asiyanın ən böyük çayı; sovet dövründə ondan və Sırdəryadan suvarma üçün götürülən su Aral dənizinin quruması ilə nəticələndi.")),
    dict(id="syrdarya", qid="Q483159", name=L("Syr Darya", "Sırdərya"), rank=2, ne=[170], mouthRef=(61.0, 46.1), sinkKm=40,
         facts=dict(lengthKm=2212, basinKm2=None, dischargeM3s=None, mouth=L("North Aral Sea", "Şimali Aral dənizi"),
                    sourceName=L("Tian Shan (Naryn and Kara Darya)", "Tyan-Şan (Narın və Qaradərya)"),
                    countries=L("Kyrgyzstan, Uzbekistan, Tajikistan, Kazakhstan", "Qırğızıstan, Özbəkistan, Tacikistan, Qazaxıstan")),
         desc=L("Its water now sustains the partly restored North Aral Sea behind the Kokaral dam.",
                "Suyu indi Kokaral bəndinin arxasında qismən bərpa olunmuş Şimali Aral dənizini qidalandırır.")),
]

# =============================================================================
# LAKES  (src: ('lake', NE name) | ('marine', NE name); several allowed)
# =============================================================================
LAKES = [
    dict(id="caspian", qid="Q5484", name=CASP, rank=1, src=[("marine", "Caspian Sea")],
         facts=dict(areaKm2=371000, maxDepthM=1025, volumeKm3=78200, surfaceElevM=-28, type=L("Saline (brackish)", "Duzlu (zəif şor)"),
                    countries=L("Azerbaijan, Russia, Kazakhstan, Turkmenistan, Iran", "Azərbaycan, Rusiya, Qazaxıstan, Türkmənistan, İran")),
         desc=L("The largest enclosed body of water on Earth, its surface about 28 m below sea level; Azerbaijan's entire coastline faces it.",
                "Yer üzünün ən böyük qapalı su hövzəsi, səthi dəniz səviyyəsindən təxminən 28 m aşağıdadır; Azərbaycanın bütün sahil xətti Xəzərə açılır.")),
    dict(id="superior", qid="Q1066", name=L("Lake Superior", "Yuxarı göl"), rank=1, src=[("lake", "Lake Superior")],
         facts=dict(areaKm2=82100, maxDepthM=406, volumeKm3=12100, surfaceElevM=183, type=FRESH, countries=L("Canada, United States", "Kanada, ABŞ")),
         desc=L("The largest freshwater lake on Earth by surface area and the largest of North America's Great Lakes.",
                "Səth sahəsinə görə dünyanın ən böyük şirin su gölü və Şimali Amerikanın Böyük göllərinin ən böyüyü.")),
    dict(id="victoria", qid="Q5505", name=L("Lake Victoria", "Viktoriya gölü"), rank=1, src=[("lake", "Lake Victoria")],
         facts=dict(areaKm2=68800, maxDepthM=83, volumeKm3=2750, surfaceElevM=1133, type=FRESH, countries=L("Uganda, Kenya, Tanzania", "Uqanda, Keniya, Tanzaniya")),
         desc=L("Africa's largest lake and the largest tropical lake; the Victoria Nile leaves it at Jinja.",
                "Afrikanın ən böyük və dünyanın ən böyük tropik gölü; Viktoriya Nili ondan Cinca şəhərində çıxır.")),
    dict(id="huron", qid="Q1383", name=L("Lake Huron", "Huron gölü"), rank=2, src=[("lake", "Lake Huron")],
         facts=dict(areaKm2=59600, maxDepthM=229, volumeKm3=3540, surfaceElevM=176, type=FRESH, countries=L("Canada, United States", "Kanada, ABŞ")),
         desc=L("Second-largest of the Great Lakes; Manitoulin Island in its north is the largest island in any freshwater lake.",
                "Böyük göllərin ikinci ən böyüyü; şimalındakı Manitulin adası şirin su gölündəki ən böyük adadır.")),
    dict(id="michigan", qid="Q1169", name=L("Lake Michigan", "Miçiqan gölü"), rank=2, src=[("lake", "Lake Michigan")],
         facts=dict(areaKm2=57750, maxDepthM=281, volumeKm3=4918, surfaceElevM=176, type=FRESH, countries=L("United States", "ABŞ")),
         desc=L("The only Great Lake entirely within the United States; hydrologically it forms one lake with Huron, joined at the Straits of Mackinac.",
                "Tamamilə ABŞ ərazisində yerləşən yeganə Böyük göl; Makinak boğazı ilə Huronla birləşərək hidroloji cəhətdən vahid göl təşkil edir.")),
    dict(id="tanganyika", qid="Q5511", name=L("Lake Tanganyika", "Tanqanika gölü"), rank=1, src=[("lake", "Lake Tanganyika")],
         facts=dict(areaKm2=32900, maxDepthM=1470, volumeKm3=18900, surfaceElevM=773, type=FRESH, countries=L("Tanzania, DR Congo, Burundi, Zambia", "Tanzaniya, KDR, Burundi, Zambiya")),
         desc=L("The world's longest freshwater lake (673 km) and the second-deepest, lying in the Western Rift of the East African Rift.",
                "Dünyanın ən uzun (673 km) və ikinci ən dərin şirin su gölü; Şərqi Afrika riftinin qərb qolunda yerləşir.")),
    dict(id="baikal", qid="Q5513", name=L("Lake Baikal", "Baykal gölü"), rank=1, src=[("lake", "Lake Baikal")],
         facts=dict(areaKm2=31722, maxDepthM=1642, volumeKm3=23615, surfaceElevM=456, type=FRESH, countries=L("Russia", "Rusiya")),
         desc=L("The deepest and oldest lake on Earth (about 25 million years), holding roughly 22–23% of the world's fresh surface water.",
                "Yer üzünün ən dərin və ən qədim gölü (təxminən 25 milyon il); dünyanın səth şirin sularının təxminən 22–23%-ni saxlayır.")),
    dict(id="greatbear", qid="Q5525", name=L("Great Bear Lake", "Böyük Ayı gölü"), rank=2, src=[("lake", "Great Bear Lake")],
         facts=dict(areaKm2=31153, maxDepthM=446, volumeKm3=2236, surfaceElevM=156, type=FRESH, countries=L("Canada", "Kanada")),
         desc=L("The largest lake entirely within Canada, straddling the Arctic Circle and ice-covered for much of the year.",
                "Tamamilə Kanadada yerləşən ən böyük göl; Şimal qütb dairəsi üzərindədir və ilin çox hissəsində buzla örtülür.")),
    dict(id="malawi", qid="Q5532", name=L("Lake Malawi (Nyasa)", "Malavi (Nyasa) gölü"), rank=2, src=[("lake", "Lake Malawi")],
         facts=dict(areaKm2=29600, maxDepthM=706, volumeKm3=8400, surfaceElevM=474, type=FRESH, countries=L("Malawi, Mozambique, Tanzania", "Malavi, Mozambik, Tanzaniya")),
         desc=L("Southernmost of the great East African Rift lakes, famous for hundreds of endemic cichlid fish species.",
                "Şərqi Afrika riftinin böyük göllərinin ən cənubdakısı; yüzlərlə endemik sixlid balıq növü ilə məşhurdur.")),
    dict(id="greatslave", qid="Q5539", name=L("Great Slave Lake", "Böyük Kölə gölü"), rank=2, src=[("lake", "Great Slave Lake")],
         facts=dict(areaKm2=27200, maxDepthM=614, volumeKm3=1580, surfaceElevM=156, type=FRESH, countries=L("Canada", "Kanada")),
         desc=L("The deepest lake in North America (614 m); the Mackenzie River flows out of its western end.",
                "Şimali Amerikanın ən dərin gölü (614 m); Makkenzi çayı onun qərb ucundan çıxır.")),
    dict(id="erie", qid="Q5492", name=L("Lake Erie", "Eri gölü"), rank=2, src=[("lake", "Lake Erie")],
         facts=dict(areaKm2=25744, maxDepthM=64, volumeKm3=484, surfaceElevM=174, type=FRESH, countries=L("Canada, United States", "Kanada, ABŞ")),
         desc=L("The shallowest and warmest of the Great Lakes; it drains over Niagara Falls into Lake Ontario.",
                "Böyük göllərin ən dayaz və ən isti gölü; suları Niaqara şəlaləsi ilə Ontario gölünə axır.")),
    dict(id="winnipeg", qid="Q3272", name=L("Lake Winnipeg", "Vinnipeq gölü"), rank=2, src=[("lake", "Lake Winnipeg")],
         facts=dict(areaKm2=24400, maxDepthM=36, volumeKm3=294, surfaceElevM=217, type=FRESH, countries=L("Canada", "Kanada")),
         desc=L("A remnant of glacial Lake Agassiz that drains north through the Nelson River to Hudson Bay.",
                "Buzlaq dövrünün Aqassis gölünün qalığı; Nelson çayı vasitəsilə şimala, Hudzon körfəzinə axır.")),
    dict(id="ontario", qid="Q1062", name=L("Lake Ontario", "Ontario gölü"), rank=2, src=[("lake", "Lake Ontario")],
         facts=dict(areaKm2=18960, maxDepthM=244, volumeKm3=1639, surfaceElevM=74, type=FRESH, countries=L("Canada, United States", "Kanada, ABŞ")),
         desc=L("The smallest Great Lake by area, fed by the Niagara River and drained by the St. Lawrence.",
                "Sahəsinə görə ən kiçik Böyük göl; Niaqara çayı ilə qidalanır, Müqəddəs Lavrenti çayı ilə axır.")),
    dict(id="ladoga", qid="Q15288", name=L("Lake Ladoga", "Ladoqa gölü"), rank=1, src=[("lake", "Lake Ladoga")],
         facts=dict(areaKm2=17700, maxDepthM=230, volumeKm3=838, surfaceElevM=5, type=FRESH, countries=L("Russia", "Rusiya")),
         desc=L("Europe's largest lake, north-east of St. Petersburg; it drains to the Gulf of Finland through the Neva.",
                "Avropanın ən böyük gölü, Sankt-Peterburqun şimal-şərqində; Neva çayı ilə Fin körfəzinə axır.")),
    dict(id="balkhash", qid="Q134485", name=L("Lake Balkhash", "Balxaş gölü"), rank=2, src=[("lake", "Lake Balkhash")],
         facts=dict(areaKm2=16400, maxDepthM=26, volumeKm3=106, surfaceElevM=341, type=L("Semi-saline (fresh west, saline east)", "Yarımşor (qərbi şirin, şərqi şor)"),
                    countries=L("Kazakhstan", "Qazaxıstan")),
         desc=L("A narrow strait divides it into a freshwater western half and a saline eastern half.",
                "Dar boğaz onu şirin sulu qərb və şor sulu şərq hissələrinə ayırır.")),
    dict(id="titicaca", qid="Q35342", name=L("Lake Titicaca", "Titikaka gölü"), rank=1, src=[("lake", "Lago Titicaca")],
         facts=dict(areaKm2=8372, maxDepthM=281, volumeKm3=893, surfaceElevM=3812, type=FRESH, countries=L("Peru, Bolivia", "Peru, Boliviya")),
         desc=L("High Andean lake on the Altiplano, often called the highest navigable lake; the largest lake in South America by volume.",
                "Altiplanodakı yüksək And gölü, çox vaxt gəmiçilik üçün yararlı ən yüksək göl adlandırılır; həcminə görə Cənubi Amerikanın ən böyük gölüdür.")),
    dict(id="van", qid="Q126307", name=L("Lake Van", "Van gölü"), rank=2, src=[("lake", "Lake Van")],
         facts=dict(areaKm2=3755, maxDepthM=451, volumeKm3=607, surfaceElevM=1640, type=L("Saline soda (alkaline)", "Duzlu soda gölü (qələvi)"), countries=L("Turkey", "Türkiyə")),
         desc=L("Turkey's largest lake and the largest soda lake on Earth, filling a closed basin in the eastern Anatolian highlands.",
                "Türkiyənin ən böyük və dünyanın ən böyük soda gölü; Şərqi Anadolu dağlığında qapalı çökəkliyi tutur.")),
    dict(id="aral", qid="Q35883", name=L("Aral Sea", "Aral dənizi"), rank=1, src=[("lake", "North Aral Sea"), ("lake", "South Aral Sea")],
         facts=dict(areaKm2=None, maxDepthM=None, volumeKm3=None, surfaceElevM=None, type=L("Saline", "Duzlu"), countries=L("Kazakhstan, Uzbekistan", "Qazaxıstan, Özbəkistan")),
         desc=L("Once the world's fourth-largest lake (about 68,000 km² in 1960), it has shrunk to a fraction of that since Soviet irrigation diverted the Amu Darya and Syr Darya; the Kokaral dam (2005) is restoring its northern part.",
                "Bir vaxtlar dünyanın dördüncü ən böyük gölü idi (1960-cı ildə təxminən 68 000 km²). Amudərya və Sırdəryanın suvarmaya yönəldilməsi nəticəsində kəskin kiçilib; Kokaral bəndi (2005) şimal hissəni bərpa edir.")),
    dict(id="mingachevir", qid="Q1859076", name=L("Mingachevir Reservoir", "Mingəçevir su anbarı"), rank=2, src=[("lake", "Mingevir Reservoir")],
         facts=dict(areaKm2=605, maxDepthM=75, volumeKm3=16.1, surfaceElevM=None, type=L("Freshwater reservoir", "Şirin su anbarı"), countries=L("Azerbaijan", "Azərbaycan")),
         desc=L("Azerbaijan's largest reservoir, formed on the Kura by the Mingachevir hydroelectric dam.",
                "Azərbaycanın ən böyük su anbarı; Kür çayı üzərində Mingəçevir su elektrik stansiyasının bəndi ilə yaradılıb.")),
]

# =============================================================================
# FEATURES  pos: ('marine'|'region'|'elev', NE name) or (lon, lat)
# =============================================================================
def F(id, qid, cat, en, az, rank, pos, facts, den, daz):
    return dict(id=id, qid=qid, cat=cat, name=L(en, az), rank=rank, pos=pos, facts=facts, desc=L(den, daz))


FEATURES = [
    # --- continents -------------------------------------------------------------
    F("asia", "Q48", "continent", "Asia", "Asiya", 1, (90.0, 48.0), dict(areaKm2=44579000),
      "Largest and most populous continent; its highest point is Mount Everest (8,849 m) and its lowest the Dead Sea shore (about −430 m).",
      "Ən böyük və ən sıx məskunlaşmış qitə; ən yüksək nöqtəsi Everest (8 849 m), ən alçaq nöqtəsi Ölü dəniz sahilidir (təxminən −430 m)."),
    F("africa", "Q15", "continent", "Africa", "Afrika", 1, (21.0, 7.0), dict(areaKm2=30370000),
      "Highest point Kilimanjaro (5,895 m); the equator and both tropics cross it.",
      "Ən yüksək nöqtəsi Kilimancarodur (5 895 m); ekvator və hər iki tropik onu kəsir."),
    F("northamerica", "Q49", "continent", "North America", "Şimali Amerika", 1, (-100.0, 48.0), dict(areaKm2=24709000),
      "Highest point Denali (6,190 m); lowest point Death Valley (−86 m).",
      "Ən yüksək nöqtəsi Denali (6 190 m), ən alçaq nöqtəsi Ölüm vadisidir (−86 m)."),
    F("southamerica", "Q18", "continent", "South America", "Cənubi Amerika", 1, (-60.0, -12.0), dict(areaKm2=17840000),
      "Highest point Aconcagua (6,961 m), the highest summit outside Asia; the Andes run along its entire western edge.",
      "Ən yüksək nöqtəsi Asiyadan kənarda ən yüksək zirvə olan Akonkaquadır (6 961 m); And dağları bütün qərb kənarı boyunca uzanır."),
    F("antarctica", "Q51", "continent", "Antarctica", "Antarktida", 1, (0.0, -76.0), dict(areaKm2=14200000),
      "Highest point Vinson Massif (4,892 m); an ice sheet averaging nearly 2 km thick covers about 98% of it.",
      "Ən yüksək nöqtəsi Vinson massividir (4 892 m); orta qalınlığı 2 km-ə yaxın buz örtüyü səthinin təxminən 98%-ni örtür."),
    F("europe", "Q46", "continent", "Europe", "Avropa", 1, (20.0, 52.0), dict(areaKm2=10180000),
      "Highest point Mount Elbrus (5,642 m) in the Greater Caucasus; conventionally separated from Asia by the Urals, the Ural River and the Caucasus.",
      "Ən yüksək nöqtəsi Böyük Qafqazdakı Elbrusdur (5 642 m); Asiyadan şərti olaraq Ural dağları, Ural çayı və Qafqazla ayrılır."),
    F("australia", "Q3960", "continent", "Australia", "Avstraliya", 1, (134.0, -25.0), dict(areaKm2=8600000),
      "The continent includes New Guinea and Tasmania; its highest point is Puncak Jaya (4,884 m) on New Guinea, while the mainland peaks at Mount Kosciuszko (2,228 m).",
      "Qitəyə Yeni Qvineya və Tasmaniya daxildir; ən yüksək nöqtəsi Yeni Qvineyadakı Puncak-Cayadır (4 884 m), materik hissədə isə Kosçyuşko dağıdır (2 228 m)."),
    # --- oceans (areas & mean depths: Eakins & Sharman 2010, NOAA ETOPO1) ---------
    F("pacific", "Q98", "ocean", "Pacific Ocean", "Sakit okean", 1, (-140.0, 0.0), dict(areaKm2=168723000, avgDepthM=3970, maxDepthM=10935),
      "The largest and deepest ocean, covering about a third of Earth's surface; its deepest point is the Challenger Deep in the Mariana Trench.",
      "Ən böyük və ən dərin okean, Yer səthinin təxminən üçdə birini tutur; ən dərin nöqtəsi Mariana çökəkliyindəki Çellencer dərinliyidir."),
    F("atlantic", "Q97", "ocean", "Atlantic Ocean", "Atlantik okeanı", 1, (-35.0, 20.0), dict(areaKm2=85133000, avgDepthM=3646, maxDepthM=8376),
      "The second-largest ocean; the Mid-Atlantic Ridge runs down its centre and its deepest point lies in the Puerto Rico Trench.",
      "İkinci ən böyük okean; mərkəzi boyunca Orta Atlantik silsiləsi uzanır, ən dərin nöqtəsi Puerto-Riko çökəkliyindədir."),
    F("indian", "Q1239", "ocean", "Indian Ocean", "Hind okeanı", 1, (80.0, -20.0), dict(areaKm2=70560000, avgDepthM=3741, maxDepthM=7192),
      "The warmest ocean, whose northern part is governed by the seasonal reversal of the monsoon winds; deepest point in the Java (Sunda) Trench.",
      "Ən isti okean; şimal hissəsində musson küləklərinin mövsümi dəyişməsi hakimdir. Ən dərin nöqtəsi Yava (Zond) çökəkliyindədir."),
    F("southern", "Q7354", "ocean", "Southern Ocean", "Cənub okeanı", 1, (20.0, -62.0), dict(areaKm2=21960000, avgDepthM=3270, maxDepthM=7434),
      "Encircles Antarctica south of 60°S, where the Antarctic Circumpolar Current flows unbroken around the globe; deepest point in the South Sandwich Trench.",
      "60° c.e.-dan cənubda Antarktidanı əhatə edir; burada Qərb küləkləri axını kürəni fasiləsiz dövrə vurur. Ən dərin nöqtəsi Cənubi Sendviç çökəkliyindədir."),
    F("arctic", "Q788", "ocean", "Arctic Ocean", "Şimal Buzlu okeanı", 1, (0.0, 85.0), dict(areaKm2=15558000, avgDepthM=1205, maxDepthM=5550),
      "The smallest and shallowest ocean, much of it covered by sea ice; its deepest point is the Molloy Deep in the Fram Strait.",
      "Ən kiçik və ən dayaz okean, böyük hissəsi dəniz buzu ilə örtülüdür; ən dərin nöqtəsi Fram boğazındakı Molloy dərinliyidir."),
    # --- seas & gulfs -------------------------------------------------------------
    F("mediterranean", "Q4918", "sea", "Mediterranean Sea", "Aralıq dənizi", 1, ("marine", "Mediterranean Sea"),
      dict(areaKm2=2500000, maxDepthM=5267, avgDepthM=1500, ocean=ATL),
      "Nearly enclosed sea between Europe, Africa and Asia, open to the Atlantic only through the Strait of Gibraltar; deepest point Calypso Deep in the Ionian Sea.",
      "Avropa, Afrika və Asiya arasında demək olar ki, qapalı dəniz; Atlantikə yalnız Cəbəllütariq boğazı ilə açılır. Ən dərin nöqtəsi İon dənizindəki Kalipso çuxurudur."),
    F("blacksea", "Q166", "sea", "Black Sea", "Qara dəniz", 1, ("marine", "Black Sea"), dict(areaKm2=436402, maxDepthM=2212, avgDepthM=1253, ocean=ATL),
      "Below about 150–200 m its water is anoxic, making it the world's largest meromictic basin; it connects to the Mediterranean through the Bosphorus.",
      "Təxminən 150–200 m dərinlikdən aşağıda suyu oksigensizdir və bu onu dünyanın ən böyük meromiktik hövzəsi edir; İstanbul boğazı ilə Aralıq dənizinə bağlanır."),
    F("redsea", "Q23406", "sea", "Red Sea", "Qırmızı dəniz", 1, ("marine", "Red Sea"), dict(areaKm2=438000, maxDepthM=3040, avgDepthM=490, ocean=IND),
      "A young ocean basin opening in the rift between Africa and Arabia, and one of the saltiest seas on Earth.",
      "Afrika ilə Ərəbistan arasındakı riftdə açılan gənc okean hövzəsi; dünyanın ən duzlu dənizlərindən biridir."),
    F("caribbean", "Q1247", "sea", "Caribbean Sea", "Karib dənizi", 1, ("marine", "Caribbean Sea"), dict(areaKm2=2754000, maxDepthM=7686, ocean=ATL),
      "Tropical sea enclosed by the Antilles and Central America; its deepest point lies in the Cayman Trough between Cuba and Jamaica.",
      "Antil adaları və Mərkəzi Amerika ilə əhatə olunmuş tropik dəniz; ən dərin nöqtəsi Kuba ilə Yamayka arasındakı Kayman çökəkliyindədir."),
    F("southchina", "Q37660", "sea", "South China Sea", "Cənubi Çin dənizi", 1, ("marine", "South China Sea"), dict(areaKm2=3500000, maxDepthM=5559, ocean=PAC),
      "One of the world's busiest shipping areas, between mainland Southeast Asia, Borneo and the Philippines.",
      "Cənub-Şərqi Asiya materiki, Kalimantan və Filippin arasında dünyanın ən işlək gəmiçilik bölgələrindən biri."),
    F("arabiansea", "Q58705", "sea", "Arabian Sea", "Ərəbistan dənizi", 1, ("marine", "Arabian Sea"), dict(areaKm2=3862000, maxDepthM=None, ocean=IND),
      "North-western arm of the Indian Ocean between Arabia and India, into which the Indus drains.",
      "Hind okeanının Ərəbistan ilə Hindistan arasındakı şimal-qərb hissəsi; Hind çayı ona tökülür."),
    F("beringsea", "Q44725", "sea", "Bering Sea", "Berinq dənizi", 2, ("marine", "Bering Sea"), dict(areaKm2=2300000, maxDepthM=4191, ocean=PAC),
      "Marginal sea between Siberia and Alaska, linked to the Arctic Ocean by the Bering Strait; one of the world's richest fisheries.",
      "Sibir ilə Alyaska arasında kənar dəniz; Berinq boğazı ilə Şimal Buzlu okeanına bağlanır və dünyanın ən zəngin balıqçılıq bölgələrindəndir."),
    F("okhotsk", "Q41602", "sea", "Sea of Okhotsk", "Oxot dənizi", 2, ("marine", "Sea of Okhotsk"), dict(areaKm2=1583000, maxDepthM=3374, ocean=PAC),
      "Enclosed by Kamchatka, the Kuril Islands, Hokkaido and Sakhalin; the southernmost large sea in the Northern Hemisphere to freeze seasonally.",
      "Kamçatka, Kuril adaları, Hokkaydo və Saxalinlə əhatə olunub; Şimal yarımkürəsində mövsümi donan ən cənubdakı böyük dənizdir."),
    F("seaofjapan", "Q27092", "sea", "Sea of Japan", "Yapon dənizi", 2, ("marine", "Sea of Japan"), dict(areaKm2=978000, maxDepthM=3742, avgDepthM=1752, ocean=PAC),
      "Marginal sea between the Japanese archipelago, Korea and Russia, connected to the open ocean only by narrow straits.",
      "Yapon arxipelaqı, Koreya və Rusiya arasında kənar dəniz; açıq okeanla yalnız dar boğazlarla əlaqəlidir."),
    F("baltic", "Q545", "sea", "Baltic Sea", "Baltik dənizi", 1, ("marine", "Baltic Sea"), dict(areaKm2=377000, maxDepthM=459, avgDepthM=55, ocean=ATL),
      "Shallow brackish sea of northern Europe, connected to the North Sea through the Danish straits.",
      "Şimali Avropanın dayaz, zəif şor dənizi; Danimarka boğazları ilə Şimal dənizinə bağlanır."),
    F("northsea", "Q1693", "sea", "North Sea", "Şimal dənizi", 1, ("marine", "North Sea"), dict(areaKm2=570000, maxDepthM=700, avgDepthM=95, ocean=ATL),
      "Shallow shelf sea between Britain, Scandinavia and the continent; its deepest part is the Norwegian Trench.",
      "Britaniya, Skandinaviya və materik arasında dayaz şelf dənizi; ən dərin hissəsi Norveç çökəkliyidir."),
    F("barents", "Q45823", "sea", "Barents Sea", "Barens dənizi", 2, ("marine", "Barents Sea"), dict(areaKm2=1424000, maxDepthM=600, avgDepthM=230, ocean=ARC),
      "Arctic shelf sea north of Norway and Russia whose south stays ice-free thanks to warm Atlantic water of the Norwegian Current.",
      "Norveç və Rusiyanın şimalında Arktika şelf dənizi; Norveç axınının isti Atlantik suları sayəsində cənub hissəsi donmur."),
    F("coralsea", "Q82931", "sea", "Coral Sea", "Mərcan dənizi", 2, ("marine", "Coral Sea"), dict(areaKm2=4791000, maxDepthM=9175, ocean=PAC),
      "Home to the Great Barrier Reef, the largest coral reef system on Earth.",
      "Dünyanın ən böyük mərcan rifi sistemi olan Böyük Sədd rifi burada yerləşir."),
    F("tasman", "Q33254", "sea", "Tasman Sea", "Tasman dənizi", 2, ("marine", "Tasman Sea"), dict(areaKm2=2300000, maxDepthM=5994, ocean=PAC),
      "Separates Australia from New Zealand; the East Australian Current sheds eddies into it.",
      "Avstraliyanı Yeni Zelandiyadan ayırır; Şərqi Avstraliya axını ona burulğanlar ötürür."),
    F("weddell", "Q173343", "sea", "Weddell Sea", "Ueddell dənizi", 2, (-45.0, -71.0), dict(areaKm2=2800000, maxDepthM=None, ocean=SOU),
      "Antarctic sea east of the Antarctic Peninsula and a principal source of Antarctic Bottom Water, the densest water mass of the world ocean.",
      "Antarktida yarımadasının şərqində dəniz; Dünya okeanının ən sıx su kütləsi olan Antarktika dib sularının əsas mənbələrindəndir."),
    F("ross", "Q164466", "sea", "Ross Sea", "Ross dənizi", 2, (-175.0, -74.0), dict(areaKm2=637000, maxDepthM=None, ocean=SOU),
      "Deep embayment of Antarctica whose southern part is covered by the Ross Ice Shelf, the largest ice shelf on the continent.",
      "Antarktidanın dərin körfəzi; cənub hissəsini materikin ən böyük şelf buzlağı olan Ross şelf buzlağı örtür."),
    F("sargasso", "Q169274", "sea", "Sargasso Sea", "Sarqasso dənizi", 2, ("marine", "Sargasso Sea"), dict(areaKm2=None, ocean=ATL),
      "The only sea without a land coastline, bounded by the currents of the North Atlantic Gyre and named for its floating Sargassum seaweed; European and American eels spawn here.",
      "Quru sahili olmayan yeganə dəniz; Şimali Atlantik dövrəsinin axınları ilə hüdudlanır və adını üzən sarqass yosunlarından alır. Avropa və Amerika ilanbalıqları burada kürü tökür."),
    F("aegean", "Q34575", "sea", "Aegean Sea", "Egey dənizi", 2, ("marine", "Aegean Sea"), dict(areaKm2=214000, maxDepthM=None, ocean=ATL),
      "Island-studded arm of the Mediterranean between Greece and Anatolia, linked to the Sea of Marmara by the Dardanelles.",
      "Aralıq dənizinin Yunanıstan ilə Anadolu arasındakı adalarla zəngin qolu; Çanaqqala boğazı ilə Mərmərə dənizinə bağlanır."),
    F("marmara", "Q35367", "sea", "Sea of Marmara", "Mərmərə dənizi", 2, ("marine", "Sea of Marmara"), dict(areaKm2=11350, maxDepthM=1370, avgDepthM=494, ocean=ATL),
      "Small inland sea entirely within Turkey, joining the Black Sea (via the Bosphorus) to the Aegean (via the Dardanelles).",
      "Tamamilə Türkiyə ərazisində kiçik daxili dəniz; İstanbul boğazı ilə Qara dənizi, Çanaqqala boğazı ilə Egey dənizini birləşdirir."),
    F("azov", "Q35000", "sea", "Sea of Azov", "Azov dənizi", 2, ("marine", "Sea of Azov"), dict(areaKm2=37600, maxDepthM=14, avgDepthM=7, ocean=ATL),
      "The shallowest sea on Earth, joined to the Black Sea by the Kerch Strait and fed by the Don and Kuban.",
      "Dünyanın ən dayaz dənizi; Kerç boğazı ilə Qara dənizə bağlanır, Don və Kuban çayları ilə qidalanır."),
    F("persiangulf", "Q34675", "sea", "Persian Gulf", "Fars körfəzi", 1, ("marine", "Persian Gulf"), dict(areaKm2=251000, maxDepthM=90, avgDepthM=50, ocean=IND),
      "Shallow marginal sea between Iran and the Arabian Peninsula, surrounded by some of the world's largest oil fields; its only outlet is the Strait of Hormuz.",
      "İran ilə Ərəbistan yarımadası arasında dayaz kənar dəniz; ətrafında dünyanın ən böyük neft yataqları yerləşir, yeganə çıxışı Hörmüz boğazıdır."),
    F("gulfofmexico", "Q12630", "sea", "Gulf of Mexico", "Meksika körfəzi", 1, ("marine", "Gulf of Mexico"), dict(areaKm2=1550000, maxDepthM=4384, avgDepthM=1615, ocean=ATL),
      "Ocean basin largely enclosed by North America and Cuba; the Loop Current, source of the Gulf Stream, enters it through the Yucatán Channel.",
      "Şimali Amerika və Kuba ilə əhatə olunmuş okean hövzəsi; Qolfstrimin başlanğıcı olan Halqa axını ona Yukatan boğazından daxil olur."),
    F("bengal", "Q38684", "sea", "Bay of Bengal", "Benqal körfəzi", 1, ("marine", "Bay of Bengal"), dict(areaKm2=2172000, maxDepthM=4694, avgDepthM=2600, ocean=IND),
      "The largest bay in the world, receiving the Ganges and Brahmaputra, whose sediment builds the Bengal Fan, the largest submarine fan on Earth.",
      "Dünyanın ən böyük körfəzi; Qanq və Brahmaputranı qəbul edir, onların çöküntüləri Yer üzünün ən böyük sualtı konusu olan Benqal konusunu yaradır."),
    # --- straits & canals ---------------------------------------------------------
    F("bosphorus", "Q35958", "strait", "Bosphorus", "İstanbul boğazı", 1, (29.06, 41.12),
      dict(lengthKm=31, minWidthKm=0.7, depthM=110, avgDepthM=65, connects=L("Black Sea – Sea of Marmara", "Qara dəniz – Mərmərə dənizi")),
      "Strait through Istanbul dividing Europe from Asia; fresher Black Sea water flows south at the surface while saltier Mediterranean water flows north beneath it.",
      "İstanbuldan keçərək Avropanı Asiyadan ayıran boğaz; səthdə az duzlu Qara dəniz suyu cənuba, altında isə daha duzlu Aralıq dənizi suyu şimala axır."),
    F("dardanelles", "Q6514", "strait", "Dardanelles", "Çanaqqala boğazı", 1, ("marine", "Dardanelles"),
      dict(lengthKm=61, minWidthKm=1.2, depthM=103, avgDepthM=55, connects=L("Sea of Marmara – Aegean Sea", "Mərmərə dənizi – Egey dənizi")),
      "Narrow strait at Çanakkale separating the Gallipoli Peninsula in Europe from Anatolia.",
      "Çanaqqala şəhəri yanında Avropadakı Gelibolu yarımadasını Anadoludan ayıran dar boğaz."),
    F("gibraltar", "Q36124", "strait", "Strait of Gibraltar", "Cəbəllütariq boğazı", 1, ("marine", "Strait of Gibraltar"),
      dict(lengthKm=59, minWidthKm=14.3, depthM=900, connects=L("Atlantic Ocean – Mediterranean Sea", "Atlantik okeanı – Aralıq dənizi")),
      "The only natural link between the Mediterranean and the Atlantic, just 14.3 km wide between Spain and Morocco.",
      "Aralıq dənizi ilə Atlantik arasındakı yeganə təbii keçid; İspaniya ilə Mərakeş arasında eni cəmi 14,3 km-dir."),
    F("suez", "Q899", "canal", "Suez Canal", "Süveyş kanalı", 1, (32.35, 30.6),
      dict(lengthKm=193.3, depthM=24, opened=1869, connects=L("Mediterranean Sea – Red Sea", "Aralıq dənizi – Qırmızı dəniz")),
      "Lock-free sea-level canal across the Isthmus of Suez that spares ships the voyage around Africa between Europe and Asia.",
      "Süveyş bərzəxindən keçən şlüzsüz kanal; Avropa ilə Asiya arasında gəmiləri Afrikanı dolanmaqdan xilas edir."),
    F("panama", "Q7350", "canal", "Panama Canal", "Panama kanalı", 1, (-79.75, 9.1),
      dict(lengthKm=82, opened=1914, connects=L("Atlantic (Caribbean Sea) – Pacific Ocean", "Atlantik (Karib dənizi) – Sakit okean")),
      "Lock canal that lifts ships about 26 m to Gatun Lake; larger Neopanamax locks opened in 2016.",
      "Gəmiləri təxminən 26 m yüksəkliyə, Qatun gölünə qaldıran şlüzlü kanal; daha böyük Neopanamaks şlüzləri 2016-cı ildə açılıb."),
    F("hormuz", "Q79883", "strait", "Strait of Hormuz", "Hörmüz boğazı", 1, (56.45, 26.55),
      dict(lengthKm=167, minWidthKm=39, depthM=None, connects=L("Persian Gulf – Gulf of Oman", "Fars körfəzi – Oman körfəzi")),
      "Chokepoint between Iran and Oman through which roughly a fifth of the world's oil consumption passes.",
      "İran ilə Oman arasında dar keçid; dünya neft istehlakının təxminən beşdə biri buradan keçir."),
    F("malacca", "Q48359", "strait", "Strait of Malacca", "Malakka boğazı", 1, ("marine", "Strait of Malacca"),
      dict(lengthKm=930, minWidthKm=None, depthM=200, connects=L("Andaman Sea (Indian Ocean) – South China Sea", "Andaman dənizi (Hind okeanı) – Cənubi Çin dənizi")),
      "One of the world's busiest shipping lanes, between the Malay Peninsula and Sumatra; its 25 m minimum depth defines the 'Malaccamax' ship size.",
      "Malakka yarımadası ilə Sumatra arasında dünyanın ən işlək gəmi yollarından biri; 25 m-lik minimal dərinliyi 'Malakkamaks' gəmi ölçüsünü müəyyən edir."),
    F("beringstrait", "Q11769", "strait", "Bering Strait", "Berinq boğazı", 1, (-168.9, 65.8),
      dict(minWidthKm=82, depthM=90, connects=L("Bering Sea (Pacific) – Chukchi Sea (Arctic)", "Berinq dənizi (Sakit okean) – Çukot dənizi (Şimal Buzlu okeanı)")),
      "Separates Asia from North America; during ice-age sea-level lows it was the Bering land bridge.",
      "Asiyanı Şimali Amerikadan ayırır; buzlaq dövrlərində dəniz səviyyəsi aşağı düşəndə burada Berinq quru körpüsü olub."),
    F("babelmandeb", "Q83318", "strait", "Bab-el-Mandeb", "Babülməndəb boğazı", 1, ("marine", "Bab el Mandeb"),
      dict(lengthKm=50, minWidthKm=26, depthM=310, connects=L("Red Sea – Gulf of Aden", "Qırmızı dəniz – Ədən körfəzi")),
      "The 'Gate of Tears' between Yemen and Djibouti, southern entrance to the Red Sea and the Suez route.",
      "Yəmən ilə Cibuti arasındakı 'Göz yaşları qapısı' — Qırmızı dənizə və Süveyş yoluna cənub girişi."),
    F("dover", "Q159898", "strait", "Strait of Dover", "Pa-de-Kale (Dover) boğazı", 2, (1.45, 51.0),
      dict(minWidthKm=33, depthM=68, connects=L("English Channel – North Sea", "La-Manş – Şimal dənizi")),
      "Narrowest part of the English Channel between England and France; the Channel Tunnel runs beneath it.",
      "La-Manşın İngiltərə ilə Fransa arasındakı ən dar hissəsi; altından Manş tuneli keçir."),
    F("kerch", "Q187890", "strait", "Kerch Strait", "Kerç boğazı", 2, (36.58, 45.25),
      dict(lengthKm=35, minWidthKm=3.1, depthM=18, connects=L("Black Sea – Sea of Azov", "Qara dəniz – Azov dənizi")),
      "Shallow strait separating Crimea from the Taman Peninsula.",
      "Krımı Taman yarımadasından ayıran dayaz boğaz."),
    F("magellan", "Q48365", "strait", "Strait of Magellan", "Magellan boğazı", 2, ("marine", "Estrecho de Magellanes"),
      dict(lengthKm=570, minWidthKm=2, depthM=None, connects=L("Atlantic Ocean – Pacific Ocean", "Atlantik okeanı – Sakit okean")),
      "Sheltered passage between mainland South America and Tierra del Fuego, first navigated by Magellan's expedition in 1520.",
      "Cənubi Amerika materiki ilə Odlu Torpaq arasında sığınacaqlı keçid; ilk dəfə 1520-ci ildə Magellan ekspedisiyası tərəfindən keçilib."),
    F("drake", "Q143650", "strait", "Drake Passage", "Dreyk boğazı", 1, (-64.5, -58.5),
      dict(minWidthKm=800, depthM=None, connects=L("Atlantic Ocean – Pacific Ocean (Southern Ocean)", "Atlantik okeanı – Sakit okean (Cənub okeanı)")),
      "The 800 km gap between Cape Horn and the South Shetland Islands through which the Antarctic Circumpolar Current flows.",
      "Horn burnu ilə Cənubi Şetland adaları arasındakı 800 km-lik keçid; Qərb küləkləri axını buradan keçir."),
    F("mozambiquechannel", "Q165100", "strait", "Mozambique Channel", "Mozambik boğazı", 2, ("marine", "Mozambique Channel"),
      dict(lengthKm=1600, minWidthKm=419, depthM=3292, connects=L("Indian Ocean, between Mozambique and Madagascar", "Hind okeanı, Mozambik ilə Madaqaskar arasında")),
      "Wide channel separating Madagascar from Africa, through which large eddies of the Mozambique Current drift south.",
      "Madaqaskarı Afrikadan ayıran geniş boğaz; Mozambik axınının iri burulğanları buradan cənuba hərəkət edir."),
    F("kiel", "Q144825", "canal", "Kiel Canal", "Kil kanalı", 2, (9.67, 54.3),
      dict(lengthKm=98.3, opened=1895, connects=L("North Sea – Baltic Sea", "Şimal dənizi – Baltik dənizi")),
      "The world's busiest artificial waterway by number of ships, crossing Schleswig-Holstein from Brunsbüttel to Kiel.",
      "Gəmi sayına görə dünyanın ən işlək süni su yolu; Şlezviq-Holşteyndə Brunsbüttel ilə Kil arasında uzanır."),
    F("taiwanstrait", "Q127031", "strait", "Taiwan Strait", "Tayvan boğazı", 2, ("marine", "Taiwan Strait"),
      dict(lengthKm=370, minWidthKm=126, avgDepthM=60, connects=L("East China Sea – South China Sea", "Şərqi Çin dənizi – Cənubi Çin dənizi")),
      "Shallow strait between Taiwan and mainland China, almost entirely less than 150 m deep.",
      "Tayvan ilə Çin materiki arasında, demək olar ki, hər yerdə 150 m-dən dayaz boğaz."),
    # --- deserts --------------------------------------------------------------------
    F("sahara", "Q6583", "desert", "Sahara", "Sahara", 1, ("region", "SAHARA"), dict(areaKm2=9200000, type=L("Hot", "İsti")),
      "The largest hot desert on Earth, spanning North Africa from the Atlantic to the Red Sea.",
      "Yer üzünün ən böyük isti səhrası; Şimali Afrikada Atlantikdən Qırmızı dənizə qədər uzanır."),
    F("arabiandesert", "Q208299", "desert", "Arabian Desert", "Ərəbistan səhrası", 1, (45.0, 23.0), dict(areaKm2=2330000, type=L("Hot", "İsti")),
      "Covers most of the Arabian Peninsula and contains the Rub' al Khali, the largest continuous sand sea.",
      "Ərəbistan yarımadasının böyük hissəsini tutur; ən böyük fasiləsiz qum dənizi olan Rub-əl-Xali buradadır."),
    F("gobi", "Q42070", "desert", "Gobi", "Qobi səhrası", 1, ("region", "GOBI DESERT"), dict(areaKm2=1295000, type=L("Cold (winter)", "Soyuq (qış)")),
      "Rain-shadow desert of Mongolia and northern China, mostly bare rock rather than sand, with severe cold winters.",
      "Monqolustan və Şimali Çində yağış kölgəsi səhrası; əsasən qumlu deyil, çılpaq daşlıqdır, qışı çox soyuq keçir."),
    F("kalahari", "Q47700", "desert", "Kalahari", "Kalahari səhrası", 2, ("region", "KALAHARI DESERT"), dict(areaKm2=900000, type=L("Semi-arid (hot)", "Yarımsəhra (isti)")),
      "Semi-arid sandy savanna covering much of Botswana and parts of Namibia and South Africa.",
      "Botsvananın böyük hissəsini, Namibiya və Cənubi Afrikanın bir qismini tutan yarımquraq qumlu savanna."),
    F("greatvictoria", "Q145165", "desert", "Great Victoria Desert", "Böyük Viktoriya səhrası", 2, ("region", "GREAT VICTORIA DESERT"), dict(areaKm2=348750, type=L("Hot", "İsti")),
      "Australia's largest desert, a landscape of red sand dunes and salt lakes.",
      "Avstraliyanın ən böyük səhrası; qırmızı qum təpələri və duzlu göllər diyarı."),
    F("patagonian", "Q1061324", "desert", "Patagonian Desert", "Pataqoniya səhrası", 2, ("region", "PATAGONIA"), dict(areaKm2=673000, type=L("Cold (winter)", "Soyuq (qış)")),
      "Rain-shadow desert east of the Andes in Argentina, the largest desert of the Americas.",
      "Argentinada And dağlarının şərqində yağış kölgəsi səhrası; Amerika qitələrinin ən böyük səhrası."),
    F("syrian", "Q339162", "desert", "Syrian Desert", "Suriya səhrası", 2, ("region", "SYRIAN DESERT"), dict(areaKm2=518000, type=L("Hot", "İsti")),
      "Stony desert and steppe spanning Syria, Jordan, Iraq and Saudi Arabia.",
      "Suriya, İordaniya, İraq və Səudiyyə Ərəbistanını əhatə edən daşlı səhra və çöl."),
    F("greatbasin", "Q273446", "desert", "Great Basin Desert", "Böyük Hövzə səhrası", 2, ("region", "GREAT BASIN"), dict(areaKm2=492000, type=L("Cold (winter)", "Soyuq (qış)")),
      "The largest US desert, a cold desert of internally drained basins between the Sierra Nevada and the Wasatch Range.",
      "ABŞ-ın ən böyük səhrası; Syerra-Nevada ilə Uosaç silsiləsi arasında axarsız çökəkliklərdən ibarət soyuq səhra."),
    F("chihuahuan", "Q855658", "desert", "Chihuahuan Desert", "Çihuahua səhrası", 2, ("region", "CHIHUAHUAN DESERT"), dict(areaKm2=362600, type=L("Hot", "İsti")),
      "High-elevation desert of northern Mexico and the south-western United States.",
      "Şimali Meksika və ABŞ-ın cənub-qərbində yüksəklikdə yerləşən səhra."),
    F("karakum", "Q172702", "desert", "Karakum", "Qaraqum səhrası", 2, ("region", "GARAGUM DESERT"), dict(areaKm2=350000, type=L("Cold (winter)", "Soyuq (qış)")),
      "Covers about 70% of Turkmenistan and is crossed by the Karakum Canal carrying Amu Darya water.",
      "Türkmənistanın təxminən 70%-ni tutur; Amudərya suyunu aparan Qaraqum kanalı onu kəsib keçir."),
    F("taklamakan", "Q132956", "desert", "Taklamakan", "Təkləməkan səhrası", 2, ("region", "TAKLIMAKAN DESERT"), dict(areaKm2=337000, type=L("Cold (winter)", "Soyuq (qış)")),
      "Shifting-sand desert of the Tarim Basin, ringed by the Tian Shan, Pamir and Kunlun mountains.",
      "Tarim çökəkliyində hərəkətli qumlu səhra; Tyan-Şan, Pamir və Kunlun dağları ilə əhatələnib."),
    F("thar", "Q172691", "desert", "Thar Desert", "Tar səhrası", 2, ("region", "THAR DESERT"), dict(areaKm2=200000, type=L("Hot", "İsti")),
      "Desert of north-western India and eastern Pakistan, among the most densely populated deserts.",
      "Şimal-qərbi Hindistan və Şərqi Pakistanda səhra; ən sıx məskunlaşmış səhralardan biridir."),
    F("atacama", "Q47141", "desert", "Atacama", "Atakama səhrası", 1, ("region", "DESIERTO DE ATACAMA"), dict(areaKm2=105000, type=L("Coastal (fog)", "Sahil (duman)")),
      "The driest non-polar desert on Earth, kept arid by the cold Humboldt Current offshore and the Andean rain shadow.",
      "Yer üzünün qütbdən kənar ən quraq səhrası; quraqlığını sahil boyu soyuq Humboldt axını və And dağlarının yağış kölgəsi yaradır."),
    F("namib", "Q131377", "desert", "Namib", "Namib səhrası", 2, ("region", "NAMIB DESERT"), dict(areaKm2=81000, type=L("Coastal (fog)", "Sahil (duman)")),
      "Coastal fog desert along the cold Benguela Current, regarded as the oldest desert on Earth (at least 55 million years).",
      "Soyuq Benqela axını boyunca sahil duman səhrası; Yer üzünün ən qədim səhrası sayılır (ən azı 55 milyon il)."),
    F("antarcticdesert", None, "desert", "Antarctic polar desert", "Antarktida qütb səhrası", 1, ("region", "Polar Plateau"), dict(areaKm2=14200000, type=L("Polar", "Qütb")),
      "Defined by its tiny precipitation, the Antarctic ice sheet is the largest desert on Earth; the interior plateau receives only a few centimetres of water a year.",
      "Çox az yağıntıya görə Antarktida buz örtüyü Yer üzünün ən böyük səhrasıdır; daxili yaylaya ildə cəmi bir neçə santimetr su düşür."),
    # --- plains & lowlands -----------------------------------------------------------
    F("westsiberian", "Q191566", "plain", "West Siberian Plain", "Qərbi Sibir düzənliyi", 1, ("region", "WESTERN SIBERIAN PLAIN"), dict(areaKm2=2600000),
      "One of the world's largest unbroken lowlands, mostly under 100 m above sea level and drained by the Ob–Irtysh; Russia's main oil and gas region.",
      "Dünyanın ən böyük fasiləsiz ovalıqlarından biri; əsasən dəniz səviyyəsindən 100 m-dən alçaqdır, Ob–İrtış sistemi ilə drenaj olunur. Rusiyanın əsas neft-qaz bölgəsidir."),
    F("amazonlowland", "Q244451", "plain", "Amazon Lowland", "Amazon ovalığı", 1, ("region", "AMAZON BASIN"), dict(areaKm2=None),
      "Vast lowland of the Amazon basin, covered by the largest tropical rainforest on Earth.",
      "Amazon hövzəsinin geniş ovalığı; Yer üzünün ən böyük tropik yağış meşəsi ilə örtülüdür."),
    F("greatplains", "Q12707", "plain", "Great Plains", "Böyük düzənliklər", 1, ("region", "GREAT PLAINS"), dict(areaKm2=1300000),
      "Broad grassland between the Rocky Mountains and the Mississippi lowlands, now one of the world's great grain regions.",
      "Qayalı dağlar ilə Missisipi ovalığı arasında geniş çöl; indi dünyanın əsas taxıl bölgələrindən biridir."),
    F("northeuropean", "Q560549", "plain", "North European Plain", "Şimali Avropa düzənliyi", 1, ("region", "NORTHERN EUROPEAN PLAIN"), dict(areaKm2=None),
      "Lowland belt stretching from the Low Countries across Germany and Poland into the East European Plain.",
      "Benilüks ölkələrindən Almaniya və Polşa üzərindən Şərqi Avropa düzənliyinə qədər uzanan ovalıq zolağı."),
    F("indogangetic", "Q192305", "plain", "Indo-Gangetic Plain", "Hind-Qanq ovalığı", 1, (80.0, 27.0), dict(areaKm2=700000),
      "Fertile alluvial plain of the Indus, Ganges and Brahmaputra, one of the most densely populated regions on Earth.",
      "Hind, Qanq və Brahmaputra çaylarının münbit allüvial düzənliyi; Yer üzünün ən sıx məskunlaşmış bölgələrindən biridir."),
    F("pampas", "Q184382", "plain", "Pampas", "Pampa", 2, ("region", "PAMPAS"), dict(areaKm2=1200000),
      "Fertile temperate grassland of Argentina, Uruguay and southern Brazil.",
      "Argentina, Uruqvay və Cənubi Braziliyanın münbit mülayim çölləri."),
    F("kuraaras", None, "plain", "Kura–Aras Lowland", "Kür-Araz ovalığı", 1, (47.8, 40.0), dict(areaKm2=None),
      "Azerbaijan's largest lowland, lying along and between the Kura and Aras rivers; parts of it lie below sea level.",
      "Azərbaycanın ən böyük ovalığı, Kür və Araz çayları boyunca və onların arasında yerləşir; bəzi hissələri dəniz səviyyəsindən aşağıdadır."),
    F("turan", "Q575516", "plain", "Turan Lowland", "Turan ovalığı", 2, ("region", "TURAN LOWLAND"), dict(areaKm2=None),
      "Central Asian lowland around the Aral Sea that contains the Karakum and Kyzylkum deserts.",
      "Aral dənizi ətrafında Orta Asiya ovalığı; Qaraqum və Qızılqum səhraları buradadır."),
    # --- plateaus & highlands -----------------------------------------------------------
    F("tibet", "Q179842", "plateau", "Tibetan Plateau", "Tibet yaylası", 1, ("region", "PLATEAU OF TIBET"), dict(areaKm2=2500000, elevationM=4500),
      "The world's largest and highest plateau, averaging over 4,500 m; source of the Yangtze, Huang He, Mekong, Indus and other great rivers.",
      "Dünyanın ən böyük və ən yüksək yaylası, orta hündürlüyü 4 500 m-dən çoxdur; Yantszı, Huanxe, Mekonq, Hind və digər böyük çayların mənbəyi."),
    F("deccan", "Q169966", "plateau", "Deccan Plateau", "Dekan yaylası", 2, ("region", "DECCAN PLATEAU"), dict(areaKm2=422000),
      "Plateau of peninsular India, partly built of the Deccan Traps flood basalts.",
      "Hindistan yarımadasının yaylası; qismən Dekan traplarının bazalt örtükləri ilə qurulub."),
    F("iranian", "Q237660", "plateau", "Iranian Plateau", "İran yaylası", 2, (55.0, 33.0), dict(areaKm2=3700000),
      "High plateau spanning most of Iran and Afghanistan, rimmed by the Zagros, Alborz and Hindu Kush.",
      "İran və Əfqanıstanın böyük hissəsini tutan yüksək yayla; Zaqros, Elburs və Hindiquşla əhatələnib."),
    F("anatolian", None, "plateau", "Anatolian Plateau", "Anadolu yaylası", 2, ("region", "ANATOLIA"), dict(areaKm2=None),
      "Semi-arid interior plateau of Turkey, enclosed by the Pontic Mountains to the north and the Taurus to the south.",
      "Türkiyənin yarımquraq daxili yaylası; şimaldan Pont, cənubdan Toros dağları ilə əhatələnib."),
    F("colorado", "Q925906", "plateau", "Colorado Plateau", "Kolorado yaylası", 2, ("region", "COLORADO PLATEAU"), dict(areaKm2=340000),
      "Plateau of the US Southwest deeply incised by the Colorado River, including the Grand Canyon.",
      "ABŞ-ın cənub-qərbində Kolorado çayının dərin kəsdiyi yayla; Böyük Kanyon da buradadır."),
    F("ethiopian", "Q319288", "plateau", "Ethiopian Highlands", "Efiopiya dağlığı", 1, ("region", "ETHIOPIAN HIGHLANDS"), dict(areaKm2=None),
      "Africa's largest continuous high-elevation area, mostly above 1,500 m and rising to 4,550 m at Ras Dashen; source of the Blue Nile.",
      "Afrikanın ən böyük fasiləsiz yüksək ərazisi; əsasən 1 500 m-dən yüksəkdir, Ras-Daşendə 4 550 m-ə çatır. Göy Nilin mənbəyi."),
    F("altiplano", "Q118574", "plateau", "Altiplano", "Altiplano yaylası", 2, ("region", "ALTIPLANO"), dict(areaKm2=None),
      "High Andean basin of Bolivia and Peru containing Lake Titicaca and the Salar de Uyuni.",
      "Boliviya və Perunun yüksək And çökəkliyi; Titikaka gölü və Uyuni duzlu bataqlığı buradadır."),
    F("armenianhighland", "Q211263", "plateau", "Armenian Highland", "Ermənistan yaylası", 2, (42.5, 39.5), dict(areaKm2=400000),
      "Highland between the Lesser Caucasus and the Anatolian Plateau and source region of the Euphrates, Tigris, Aras and Kura; highest point Mount Ararat (Ağrı).",
      "Kiçik Qafqaz ilə Anadolu yaylası arasında dağlıq; Fərat, Dəclə, Araz və Kür çaylarının mənbə bölgəsi. Ən yüksək nöqtəsi Ağrı dağıdır."),
    # --- ranges (elevationM = highest point) ----------------------------------------------
    F("himalaya", "Q5451", "range", "Himalaya", "Himalay dağları", 1, ("region", "HIMALAYAS"), dict(lengthKm=2400, elevationM=8849),
      "The highest mountain range on Earth, raised by the collision of India with Eurasia; highest point Mount Everest.",
      "Hindistanın Avrasiya ilə toqquşması nəticəsində yüksəlmiş, Yer üzünün ən yüksək dağ sistemi; ən yüksək nöqtəsi Everestdir."),
    F("andes", "Q5456", "range", "Andes", "And dağları", 1, ("region", "ANDES"), dict(lengthKm=7000, elevationM=6961),
      "The longest continental mountain range, along the whole western edge of South America; highest point Aconcagua.",
      "Cənubi Amerikanın bütün qərb kənarı boyunca uzanan ən uzun materik dağ sistemi; ən yüksək nöqtəsi Akonkaquadır."),
    F("rockies", "Q5463", "range", "Rocky Mountains", "Qayalı dağlar", 1, ("region", "ROCKY MOUNTAINS"), dict(lengthKm=4800, elevationM=4401),
      "Backbone of western North America from British Columbia to New Mexico; highest point Mount Elbert, Colorado (4,401 m).",
      "Britaniya Kolumbiyasından Nyu-Meksikoya qədər Qərbi Şimali Amerikanın onurğası; ən yüksək nöqtəsi Koloradodakı Elbert dağıdır (4 401 m)."),
    F("alps", "Q1286", "range", "Alps", "Alp dağları", 1, ("region", "ALPS"), dict(lengthKm=1200, elevationM=4806),
      "Arc of mountains across eight countries of Europe; highest point Mont Blanc.",
      "Avropanın səkkiz ölkəsini əhatə edən qövsvari dağ sistemi; ən yüksək nöqtəsi Monblandır."),
    F("greatercaucasus", "Q486986", "range", "Greater Caucasus", "Böyük Qafqaz", 1, ("region", "CAUCASUS MTS."), dict(lengthKm=1200, elevationM=5642),
      "Its main ridge forms much of Azerbaijan's northern border; highest point Elbrus, while Bazardüzü (4,466 m) is the highest summit of Azerbaijan.",
      "Baş silsiləsi Azərbaycanın şimal sərhədinin böyük hissəsini təşkil edir; ən yüksək nöqtəsi Elbrus, Azərbaycanın ən yüksək zirvəsi isə Bazardüzüdür (4 466 m)."),
    F("lessercaucasus", "Q216593", "range", "Lesser Caucasus", "Kiçik Qafqaz", 1, ("region", "Lesser Caucasus"), dict(lengthKm=600, elevationM=4090),
      "Mountain system south of the Kura valley; highest point Mount Aragats (4,090 m), and within Azerbaijan Qamishdag (3,724 m).",
      "Kür vadisinin cənubundakı dağ sistemi; ən yüksək nöqtəsi Araqats (4 090 m), Azərbaycan ərazisində isə Qamışdağdır (3 724 m)."),
    F("urals", "Q35600", "range", "Ural Mountains", "Ural dağları", 1, ("region", "URAL MOUNTAINS"), dict(lengthKm=2500, elevationM=1895),
      "Old, low range forming the conventional boundary between Europe and Asia; highest point Mount Narodnaya (1,895 m).",
      "Avropa ilə Asiya arasında şərti sərhəd olan qədim, alçaq dağlar; ən yüksək nöqtəsi Narodnaya dağıdır (1 895 m)."),
    F("atlas", "Q130135", "range", "Atlas Mountains", "Atlas dağları", 2, ("region", "ATLAS MOUNTAINS"), dict(lengthKm=2500, elevationM=4167),
      "Ranges of Morocco, Algeria and Tunisia separating the Mediterranean coast from the Sahara; highest point Toubkal (4,167 m).",
      "Mərakeş, Əlcəzair və Tunisdə Aralıq dənizi sahilini Saharadan ayıran dağlar; ən yüksək nöqtəsi Tubkaldır (4 167 m)."),
    F("zagros", "Q167021", "range", "Zagros Mountains", "Zaqros dağları", 2, ("region", "ZAGROS MOUNTAINS"), dict(lengthKm=1500, elevationM=4409),
      "Fold belt of western Iran formed by the Arabian plate pushing into Eurasia; highest point Mount Dena (4,409 m).",
      "Ərəbistan lövhəsinin Avrasiyaya sıxılması nəticəsində yaranmış Qərbi İranın qırışıq zonası; ən yüksək nöqtəsi Dena dağıdır (4 409 m)."),
    F("tianshan", "Q5474", "range", "Tian Shan", "Tyan-Şan", 2, ("region", "TIAN SHAN"), dict(lengthKm=2500, elevationM=7439),
      "Great range of Central Asia across Kyrgyzstan, Kazakhstan and China; highest point Jengish Chokusu (Peak Pobeda, 7,439 m).",
      "Qırğızıstan, Qazaxıstan və Çin ərazisində Orta Asiyanın böyük dağ sistemi; ən yüksək nöqtəsi Cengiş-Çokusu (Pobeda zirvəsi, 7 439 m)."),
    F("hindukush", "Q5472", "range", "Hindu Kush", "Hindiquş", 2, ("region", "HINDU KUSH"), dict(lengthKm=800, elevationM=7708),
      "Range of Afghanistan and northern Pakistan; highest point Tirich Mir (7,708 m).",
      "Əfqanıstan və Şimali Pakistanda dağ silsiləsi; ən yüksək nöqtəsi Tiriçmirdir (7 708 m)."),
    F("karakoram", "Q5469", "range", "Karakoram", "Qaraqorum", 1, ("region", "KARAKORAM RA."), dict(lengthKm=500, elevationM=8611),
      "Contains K2 and the most heavily glaciated terrain outside the polar regions.",
      "K2 zirvəsi və qütb bölgələrindən kənarda ən çox buzlaqla örtülü ərazi buradadır."),
    F("appalachians", "Q93332", "range", "Appalachian Mountains", "Appalaç dağları", 2, ("region", "APPALACHIAN MTS."), dict(lengthKm=2400, elevationM=2037),
      "Ancient, deeply eroded range of eastern North America; highest point Mount Mitchell (2,037 m).",
      "Şimali Amerikanın şərqində qədim, güclü aşınmış dağlar; ən yüksək nöqtəsi Mitçell dağıdır (2 037 m)."),
    F("greatdividing", "Q192583", "range", "Great Dividing Range", "Böyük Suayırıcı silsilə", 2, ("region", "GREAT DIVIDING RANGE"), dict(lengthKm=3500, elevationM=2228),
      "Australia's main watershed along the east coast; highest point Mount Kosciuszko.",
      "Şərq sahili boyunca Avstraliyanın əsas suayırıcısı; ən yüksək nöqtəsi Kosçyuşko dağıdır."),
    F("transantarctic", "Q319671", "range", "Transantarctic Mountains", "Transantarktika dağları", 2, ("region", "Transantarctic Mountains"), dict(lengthKm=3500, elevationM=4528),
      "Divides East from West Antarctica; highest point Mount Kirkpatrick (4,528 m).",
      "Şərqi və Qərbi Antarktidanı ayırır; ən yüksək nöqtəsi Kirkpatrik dağıdır (4 528 m)."),
    # --- peaks -----------------------------------------------------------------------------
    F("everest", "Q513", "peak", "Mount Everest", "Everest (Comolunqma)", 1, ("elev", "Mount Everest"),
      dict(elevationM=8849, prominenceM=8849, range=HIM, firstAscent=1953, location=L("Nepal – China (Tibet)", "Nepal – Çin (Tibet)")),
      "The highest point on Earth; the 2020 Nepal–China survey set its height at 8,848.86 m. First climbed by Edmund Hillary and Tenzing Norgay.",
      "Yer üzünün ən yüksək nöqtəsi; 2020-ci il Nepal–Çin ölçməsinə görə hündürlüyü 8848,86 m-dir. İlk dəfə Edmund Hillari və Tenzinq Norqey qalxıb."),
    F("k2", "Q43512", "peak", "K2", "K2 (Çoqori)", 1, ("elev", "K2"),
      dict(elevationM=8611, prominenceM=4020, range=L("Karakoram", "Qaraqorum"), firstAscent=1954, location=L("Pakistan – China", "Pakistan – Çin")),
      "The second-highest mountain on Earth, notorious as one of the hardest and deadliest eight-thousanders.",
      "Yer üzünün ikinci ən yüksək dağı; ən çətin və ən təhlükəli səkkizminliklərdən biri kimi tanınır."),
    F("kangchenjunga", "Q82019", "peak", "Kangchenjunga", "Kançencanqa", 1, (88.1474, 27.703),
      dict(elevationM=8586, prominenceM=3922, range=HIM, firstAscent=1955, location=L("Nepal – India (Sikkim)", "Nepal – Hindistan (Sikkim)")),
      "Third-highest mountain on Earth, on the Nepal–Sikkim border.",
      "Yer üzünün üçüncü ən yüksək dağı, Nepal–Sikkim sərhədində."),
    F("lhotse", "Q168702", "peak", "Lhotse", "Lhotse", 2, (86.9333, 27.9617),
      dict(elevationM=8516, prominenceM=610, range=HIM, firstAscent=1956, location=L("Nepal – China (Tibet)", "Nepal – Çin (Tibet)")),
      "Fourth-highest mountain, joined to Everest by the South Col.",
      "Dördüncü ən yüksək dağ; Everestlə Cənub aşırımı vasitəsilə birləşir."),
    F("aconcagua", "Q39739", "peak", "Aconcagua", "Akonkaqua", 1, ("elev", "Cerro Aconcagua"),
      dict(elevationM=6961, prominenceM=6961, range=L("Andes", "And dağları"), firstAscent=1897, location=L("Argentina", "Argentina")),
      "Highest mountain outside Asia and highest point of the Americas and the Southern Hemisphere.",
      "Asiyadan kənarda ən yüksək dağ, Amerika qitələrinin və Cənub yarımkürəsinin ən yüksək nöqtəsi."),
    F("denali", "Q130018", "peak", "Denali", "Denali (Mak-Kinli)", 1, ("elev", "Denali"),
      dict(elevationM=6190, prominenceM=6144, range=L("Alaska Range", "Alyaska silsiləsi"), firstAscent=1913, location=L("Alaska, United States", "Alyaska, ABŞ")),
      "Highest peak of North America, rising some 5,500 m above its surrounding lowland base.",
      "Şimali Amerikanın ən yüksək zirvəsi; ətrafındakı alçaq düzənlikdən təxminən 5 500 m yüksəlir."),
    F("kilimanjaro", "Q7296", "peak", "Kilimanjaro", "Kilimancaro", 1, ("elev", "Mount Kilimanjaro"),
      dict(elevationM=5895, prominenceM=5895, range=L("Eastern Rift volcanoes", "Şərqi rift vulkanları"), firstAscent=1889, location=L("Tanzania", "Tanzaniya")),
      "Africa's highest mountain, a dormant volcano whose summit glaciers have been shrinking.",
      "Afrikanın ən yüksək dağı; zirvəsindəki buzlaqları kiçilən yatmış vulkan."),
    F("elbrus", "Q43105", "peak", "Elbrus", "Elbrus", 1, ("elev", "Gora Elbrus"),
      dict(elevationM=5642, prominenceM=4741, range=GC, firstAscent=1874, location=L("Russia (Kabardino-Balkaria / Karachay-Cherkessia)", "Rusiya (Kabardin-Balkar / Qaraçay-Çərkəz)")),
      "Highest mountain in Europe, a dormant double-summited volcano; the west summit was first climbed in 1874, the lower east summit in 1829.",
      "Avropanın ən yüksək dağı, iki zirvəli yatmış vulkan; qərb zirvəsinə ilk dəfə 1874-cü ildə, daha alçaq şərq zirvəsinə 1829-cu ildə qalxılıb."),
    F("vinson", "Q163758", "peak", "Vinson Massif", "Vinson massivi", 1, ("elev", "Vinson Massif"),
      dict(elevationM=4892, prominenceM=4892, range=L("Sentinel Range, Ellsworth Mountains", "Sentinel silsiləsi, Elsuort dağları"), firstAscent=1966, location=L("Antarctica", "Antarktida")),
      "Highest mountain of Antarctica, first climbed by Nicholas Clinch's party in 1966.",
      "Antarktidanın ən yüksək dağı; ilk dəfə 1966-cı ildə Nikolas Klinçin qrupu qalxıb."),
    F("puncakjaya", "Q1045888", "peak", "Puncak Jaya", "Puncak-Caya", 1, ("elev", "Puncak Jaya"),
      dict(elevationM=4884, prominenceM=4884, range=L("Sudirman Range", "Sudirman silsiləsi"), firstAscent=1962, location=L("Papua, Indonesia (New Guinea)", "Papua, İndoneziya (Yeni Qvineya)")),
      "Highest island peak on Earth and highest point of Oceania, first climbed by Heinrich Harrer's party in 1962.",
      "Dünyanın ən yüksək ada zirvəsi və Okeaniyanın ən yüksək nöqtəsi; ilk dəfə 1962-ci ildə Haynrix Harrerin qrupu qalxıb."),
    F("montblanc", "Q583", "peak", "Mont Blanc", "Monblan", 1, ("elev", "Mont Blanc"),
      dict(elevationM=4806, prominenceM=4692, range=L("Alps", "Alp dağları"), firstAscent=1786, location=L("France – Italy", "Fransa – İtaliya")),
      "Highest summit of the Alps; its ice cap makes the measured height vary (4,805.59 m in 2023). First climbed by Balmat and Paccard in 1786.",
      "Alpların ən yüksək zirvəsi; buz papağı səbəbindən ölçülən hündürlüyü dəyişir (2023-cü ildə 4805,59 m). İlk dəfə 1786-cı ildə Balma və Pakkar qalxıb."),
    F("bazarduzu", "Q725591", "peak", "Bazardüzü", "Bazardüzü", 1, ("elev", "Bazar Dyuzi"),
      dict(elevationM=4466, prominenceM=2454, range=GC, firstAscent=1849, location=L("Azerbaijan – Russia (Dagestan)", "Azərbaycan – Rusiya (Dağıstan)")),
      "The highest peak of Azerbaijan, on the main Caucasus ridge; it is also the southernmost point of Russia.",
      "Azərbaycanın ən yüksək zirvəsi, Baş Qafqaz silsiləsində; həm də Rusiyanın ən cənub nöqtəsidir."),
    F("shahdag", "Q260554", "peak", "Shahdag", "Şahdağ", 2, (48.0044, 41.2725),
      dict(elevationM=4243, prominenceM=1097, range=GC, firstAscent=None, location=L("Azerbaijan (Qusar–Quba)", "Azərbaycan (Qusar–Quba)")),
      "Azerbaijan's second-highest peak, which gives its name to Shahdag National Park and the mountain resort.",
      "Azərbaycanın ikinci ən yüksək zirvəsi; Şahdağ Milli Parkı və dağ-xizək kurortu onun adını daşıyır."),
    F("tufandag", "Q4466667", "peak", "Tufandag", "Tufandağ", 2, (47.9917, 41.1624),
      dict(elevationM=4191, prominenceM=None, range=GC, firstAscent=None, location=L("Azerbaijan (Qabala)", "Azərbaycan (Qəbələ)")),
      "Peak of the main Caucasus ridge above Qabala, home to the Tufandag mountain resort.",
      "Qəbələ üzərində Baş Qafqaz silsiləsinin zirvəsi; Tufandağ dağ-istirahət kompleksi burada yerləşir."),
    F("kazbek", "Q207680", "peak", "Kazbek", "Qazbek", 2, (44.5189, 42.6969),
      dict(elevationM=5054, prominenceM=2353, range=GC, firstAscent=1868, location=L("Georgia (near the Russian border)", "Gürcüstan (Rusiya sərhədi yaxınlığı)")),
      "Dormant stratovolcano above the Darial Gorge; the first recorded mountaineering ascent was by Freshfield, Moore and Tucker in 1868.",
      "Daryal dərəsi üzərində yatmış stratovulkan; ilk qeydə alınmış alpinist qalxışı 1868-ci ildə Freşfild, Mur və Takerə məxsusdur."),
    F("ararat", "Q72303", "peak", "Mount Ararat (Ağrı)", "Ağrı dağı", 1, ("elev", "Mount Ararat"),
      dict(elevationM=5137, prominenceM=3611, range=L("Armenian Highland", "Ermənistan yaylası"), firstAscent=1829, location=L("Turkey (near Nakhchivan, Armenia and Iran)", "Türkiyə (Naxçıvan, Ermənistan və İran yaxınlığı)")),
      "Dormant volcano and Turkey's highest peak, first climbed by Friedrich Parrot's party in 1829.",
      "Sönmüş vulkan və Türkiyənin ən yüksək zirvəsi; ilk dəfə 1829-cu ildə Fridrix Parrotun qrupu qalxıb."),
    F("damavand", "Q40758", "peak", "Damavand", "Dəmavənd", 2, ("elev", "Mount Damavand"),
      dict(elevationM=5610, prominenceM=4667, range=L("Alborz", "Elburs"), firstAscent=None, location=L("Iran", "İran")),
      "The highest volcano in Asia, a dormant stratovolcano in the Alborz north-east of Tehran.",
      "Asiyanın ən yüksək vulkanı; Tehranın şimal-şərqində, Elbursda yerləşən yatmış stratovulkan."),
    F("maunakea", "Q131230", "peak", "Mauna Kea", "Mauna-Kea", 2, ("elev", "Mauna Kea"),
      dict(elevationM=4207, prominenceM=4207, range=None, firstAscent=1823, location=L("Hawaiʻi, United States", "Havay, ABŞ")),
      "Dormant volcano that rises more than 10,000 m from its base on the ocean floor, taller than Everest base-to-summit; a major astronomical observatory site.",
      "Okean dibindəki əsasından 10 000 m-dən çox yüksələn yatmış vulkan — əsasdan zirvəyə Everestdən hündürdür; mühüm astronomiya rəsədxanası məkanı."),
    F("fuji", "Q39231", "peak", "Mount Fuji", "Fudzi", 2, ("elev", "Fuji"),
      dict(elevationM=3776, prominenceM=3776, range=None, firstAscent=663, location=L("Honshu, Japan", "Honsyu, Yaponiya")),
      "Japan's highest mountain, an active stratovolcano that last erupted in 1707; its first ascent is traditionally dated to 663.",
      "Yaponiyanın ən yüksək dağı, son dəfə 1707-ci ildə püskürmüş fəal stratovulkan; ilk qalxış ənənəvi olaraq 663-cü ilə aid edilir."),
    F("matterhorn", "Q1374", "peak", "Matterhorn", "Matterhorn", 2, ("elev", "Matterhorn"),
      dict(elevationM=4478, prominenceM=1043, range=L("Pennine Alps", "Pennin Alpları"), firstAscent=1865, location=L("Switzerland – Italy", "İsveçrə – İtaliya")),
      "Iconic pyramidal peak first climbed by Edward Whymper's party in 1865.",
      "İlk dəfə 1865-ci ildə Edvard Uimperin qrupunun qalxdığı məşhur piramida formalı zirvə."),
    F("kosciuszko", "Q178167", "peak", "Mount Kosciuszko", "Kosçyuşko dağı", 2, ("elev", "Mount Kosciuszko"),
      dict(elevationM=2228, prominenceM=2228, range=L("Great Dividing Range (Snowy Mountains)", "Böyük Suayırıcı silsilə (Qarlı dağlar)"), firstAscent=1840, location=L("New South Wales, Australia", "Yeni Cənubi Uels, Avstraliya")),
      "Highest point of mainland Australia, named by Paul Strzelecki in 1840.",
      "Avstraliya materikinin ən yüksək nöqtəsi; 1840-cı ildə Pavel Stşeletski tərəfindən adlandırılıb."),
    F("olympus", "Q80344", "peak", "Mount Olympus", "Olimp dağı", 2, (22.3502, 40.0833),
      dict(elevationM=2918, prominenceM=2355, range=L("Olympus massif", "Olimp massivi"), firstAscent=1913, location=L("Greece", "Yunanıstan")),
      "Highest mountain of Greece and mythical home of the gods; first recorded modern ascent in 1913.",
      "Yunanıstanın ən yüksək dağı və mifoloji tanrılar məskəni; ilk qeydə alınmış müasir qalxış 1913-cü ildə olub."),
    # --- ocean trenches (pos = deepest point where established) ---------------------------
    F("mariana", "Q510", "trench", "Mariana Trench (Challenger Deep)", "Mariana çökəkliyi (Çellencer dərinliyi)", 1, (142.5883, 11.3717),
      dict(depthM=10935, lengthKm=2550, ocean=PAC, plates=L("Pacific plate subducting beneath the Mariana plate", "Sakit okean lövhəsi Mariana lövhəsinin altına batır")),
      "Deepest known point of the ocean: the Challenger Deep, 10,935 ± 6 m (2021 estimate), more than 2 km deeper than Everest is high.",
      "Okeanın məlum ən dərin nöqtəsi — Çellencer dərinliyi, 10 935 ± 6 m (2021-ci il qiymətləndirməsi); Everestin hündürlüyündən 2 km-dən çox dərindir."),
    F("tonga", "Q119294", "trench", "Tonga Trench (Horizon Deep)", "Tonqa çökəkliyi (Horizont dərinliyi)", 1, (-174.7267, -23.2583),
      dict(depthM=10823, lengthKm=None, ocean=PAC, plates=L("Pacific plate subducting beneath the Tonga plate", "Sakit okean lövhəsi Tonqa lövhəsinin altına batır")),
      "Its Horizon Deep (10,800 ± 10 m) is the deepest point of the Southern Hemisphere; the trench has among the fastest plate convergence on Earth.",
      "Horizont dərinliyi (10 800 ± 10 m) Cənub yarımkürəsinin ən dərin nöqtəsidir; burada lövhələrin yaxınlaşma sürəti dünyada ən yüksəklərdəndir."),
    F("kurilkamchatka", "Q118525", "trench", "Kuril–Kamchatka Trench", "Kuril-Kamçatka çökəkliyi", 2, (155.35, 47.5),
      dict(depthM=9600, lengthKm=None, ocean=PAC, plates=L("Pacific plate subducting beneath the Okhotsk plate", "Sakit okean lövhəsi Oxot lövhəsinin altına batır")),
      "Runs along the Kuril Islands and Kamchatka; its maximum depth is about 9,600 m. Marker at the trench's reference coordinate.",
      "Kuril adaları və Kamçatka boyunca uzanır; maksimal dərinliyi təxminən 9 600 m-dir. İşarə çökəkliyin istinad koordinatındadır."),
    F("philippine", "Q656364", "trench", "Philippine Trench (Emden Deep)", "Filippin çökəkliyi (Emden dərinliyi)", 1, (126.65, 10.3167),
      dict(depthM=10045, lengthKm=1320, ocean=PAC, plates=L("Philippine Sea plate subducting beneath the Philippine Mobile Belt", "Filippin dənizi lövhəsi Filippin mobil qurşağının altına batır")),
      "Trench east of the Philippines whose Emden Deep was sounded at 10,540 m in 1951; modern multibeam surveys (2021) put it at about 10,045 m.",
      "Filippinin şərqindəki çökəklik; Emden dərinliyi 1951-ci ildə 10 540 m ölçülmüşdü; müasir çoxşüalı tədqiqatlar (2021) onu təxminən 10 045 m göstərir."),
    F("kermadec", "Q119196", "trench", "Kermadec Trench", "Kermadek çökəkliyi", 2, (-177.0, -31.0),
      dict(depthM=10047, lengthKm=1000, ocean=PAC, plates=L("Pacific plate subducting beneath the Kermadec plate", "Sakit okean lövhəsi Kermadek lövhəsinin altına batır")),
      "Southern continuation of the Tonga Trench north-east of New Zealand, reaching 10,047 m. Marker at the trench's reference coordinate.",
      "Yeni Zelandiyanın şimal-şərqində Tonqa çökəkliyinin cənub davamı, dərinliyi 10 047 m-ə çatır. İşarə çökəkliyin istinad koordinatındadır."),
    F("izuogasawara", "Q118544", "trench", "Izu–Ogasawara Trench", "İdzu-Oqasavara çökəkliyi", 2, (142.6833, 29.65),
      dict(depthM=9826, lengthKm=None, ocean=PAC, plates=L("Pacific plate subducting beneath the Philippine Sea plate", "Sakit okean lövhəsi Filippin dənizi lövhəsinin altına batır")),
      "Trench south of Japan, 9,826 ± 11 m at its deepest point, first reached by a crewed dive in 2022. Marker at the trench's reference coordinate.",
      "Yaponiyanın cənubundakı çökəklik; ən dərin nöqtəsi 9826 ± 11 m-dir, ora ilk insanlı enmə 2022-ci ildə olub. İşarə çökəkliyin istinad koordinatındadır."),
    F("japantrench", "Q118537", "trench", "Japan Trench", "Yapon çökəkliyi", 2, (144.3167, 40.1167),
      dict(depthM=8046, lengthKm=800, ocean=PAC, plates=L("Pacific plate subducting beneath the Okhotsk plate", "Sakit okean lövhəsi Oxot lövhəsinin altına batır")),
      "Source of the 2011 magnitude 9.1 Tōhoku earthquake and tsunami. Marker at the trench's reference coordinate.",
      "2011-ci ildə 9,1 maqnitudalı Tohoku zəlzələsi və sunaminin mənbəyi. İşarə çökəkliyin istinad koordinatındadır."),
    F("puertorico", "Q666090", "trench", "Puerto Rico Trench (Milwaukee Deep)", "Puerto-Riko çökəkliyi (Miluoki dərinliyi)", 1, (-67.3108, 19.7136),
      dict(depthM=8376, lengthKm=810, ocean=ATL, plates=L("North American plate beneath the Caribbean plate (oblique subduction)", "Şimali Amerika lövhəsi Karib lövhəsinin altına (çəp subduksiya)")),
      "Deepest point of the Atlantic Ocean, 8,376 ± 5 m, measured directly on the first crewed dive in 2018.",
      "Atlantik okeanının ən dərin nöqtəsi, 8376 ± 5 m; 2018-ci ildə ilk insanlı enmədə birbaşa ölçülüb."),
    F("southsandwich", "Q118518", "trench", "South Sandwich Trench", "Cənubi Sendviç çökəkliyi", 2, (-26.1705, -55.2245),
      dict(depthM=8266, lengthKm=965, ocean=ATL, plates=L("South American plate subducting beneath the South Sandwich plate", "Cənubi Amerika lövhəsi Cənubi Sendviç lövhəsinin altına batır")),
      "Arc-shaped trench east of the South Sandwich Islands; its southern end holds the deepest point of the Southern Ocean (7,434 m).",
      "Cənubi Sendviç adalarının şərqində qövsvari çökəklik; cənub ucunda Cənub okeanının ən dərin nöqtəsi (7 434 m) yerləşir."),
    F("peruchile", "Q118873", "trench", "Peru–Chile (Atacama) Trench", "Peru-Çili (Atakama) çökəkliyi", 1, (-71.3114, -23.1792),
      dict(depthM=8065, lengthKm=5900, ocean=PAC, plates=L("Nazca plate subducting beneath the South American plate", "Naska lövhəsi Cənubi Amerika lövhəsinin altına batır")),
      "About 5,900 km long off western South America, reaching 8,065 m in Richards Deep; its subduction built the Andes.",
      "Cənubi Amerikanın qərb sahili boyunca təxminən 5 900 km uzanır, Riçards dərinliyində 8 065 m-ə çatır; buradakı subduksiya And dağlarını yaradıb."),
    F("aleutian", "Q119177", "trench", "Aleutian Trench", "Aleut çökəkliyi", 2, (174.83, 51.21),
      dict(depthM=7822, lengthKm=3400, ocean=PAC, plates=L("Pacific plate subducting beneath the North American plate", "Sakit okean lövhəsi Şimali Amerika lövhəsinin altına batır")),
      "Curves along the Aleutian Islands from Alaska to Kamchatka, deepest about 145 km south-south-west of Buldir Island.",
      "Alyaskadan Kamçatkaya qədər Aleut adaları boyunca qövs çəkir; ən dərin nöqtəsi Buldir adasından təxminən 145 km cənub-cənub-qərbdədir."),
    F("sunda", "Q118394", "trench", "Java (Sunda) Trench", "Yava (Zond) çökəkliyi", 1, (109.9667, -10.3167),
      dict(depthM=7192, lengthKm=3200, ocean=IND, plates=L("Australian plate subducting beneath the Sunda plate", "Avstraliya lövhəsi Zond lövhəsinin altına batır")),
      "Deepest trench of the Indian Ocean, 3,200 km long; the 2004 Sumatra–Andaman earthquake ruptured its northern part. Marker at the trench's reference coordinate.",
      "Hind okeanının ən dərin çökəkliyi, uzunluğu 3 200 km; 2004-cü il Sumatra–Andaman zəlzələsi onun şimal hissəsində baş verib. İşarə çökəkliyin istinad koordinatındadır."),
]

# =============================================================================
# CURRENTS  (paths [lon, lat] in flow direction, schematic after NOAA / Tomczak & Godfrey)
# =============================================================================
def C(id, en, az, warm, facts, den, daz, cen, caz, path):
    return dict(id=id, name=L(en, az), warm=warm, facts=facts, desc=L(den, daz), climate=L(cen, caz), path=path)


CURRENTS = [
    C("gulfstream", "Gulf Stream", "Qolfstrim", True, dict(speedMs=2.5, transportSv=30, ocean=ATL),
      "Swift western boundary current of the North Atlantic: about 30 Sv through the Florida Straits, growing to about 150 Sv south of Newfoundland; surface speeds typically peak near 2.5 m/s.",
      "Şimali Atlantikin sürətli qərb sərhəd axını: Florida boğazında təxminən 30 Sv, Nyufaundlendin cənubunda təxminən 150 Sv-ə qədər artır; səth sürəti adətən 2,5 m/s-ə çatır.",
      "Carries tropical heat north-east; together with the North Atlantic Drift it keeps north-western Europe's winters far milder than its latitude suggests and fuels storms off the US East Coast.",
      "Tropik istiliyi şimal-şərqə daşıyır; Şimali Atlantik axını ilə birlikdə Şimal-Qərbi Avropanın qışını coğrafi enliyinə görə gözləniləndən xeyli mülayim edir, ABŞ-ın şərq sahili yaxınlığında fırtınaları gücləndirir.",
      [(-81.0, 23.9), (-79.9, 25.0), (-79.6, 26.5), (-79.7, 28.0), (-79.6, 29.5), (-79.2, 31.0), (-77.8, 32.6), (-75.0, 35.0),
       (-73.0, 36.6), (-70.0, 38.3), (-66.0, 39.6), (-62.0, 40.4), (-57.0, 41.3), (-52.0, 42.3), (-48.0, 43.3)]),
    C("northatlanticdrift", "North Atlantic Drift", "Şimali Atlantik axını", True, dict(speedMs=None, transportSv=None, ocean=ATL),
      "Extension of the Gulf Stream that carries warm water across the North Atlantic towards Europe: over 40 Sv in the south and about 20 Sv where it crosses the Mid-Atlantic Ridge.",
      "Qolfstrimin davamı; isti suyu Şimali Atlantik boyunca Avropaya aparır: cənubda 40 Sv-dən çox, Orta Atlantik silsiləsini keçərkən təxminən 20 Sv.",
      "Gives the British Isles, Ireland and Norway mild, wet winters and ice-free harbours far north of the latitude where other coasts freeze.",
      "Britaniya adalarına, İrlandiyaya və Norveçə mülayim, rütubətli qış və başqa sahillərin donduğu enliklərdən xeyli şimalda donmayan limanlar bəxş edir.",
      [(-45.0, 45.0), (-40.0, 47.5), (-35.0, 50.0), (-30.0, 52.0), (-25.0, 54.0), (-20.0, 56.0), (-15.0, 58.0), (-11.0, 59.5),
       (-7.0, 60.8), (-3.0, 61.8), (1.0, 62.3)]),
    C("norwegian", "Norwegian Current", "Norveç axını", True, dict(speedMs=None, transportSv=None, ocean=ARC),
      "Northward continuation of Atlantic water along the Norwegian coast into the Barents Sea.",
      "Atlantik sularının Norveç sahili boyunca şimala, Barens dənizinə doğru davamı.",
      "Keeps the Norwegian coast and the port of Murmansk ice-free in winter and makes the Lofoten region exceptionally mild for latitude 68°N.",
      "Norveç sahilini və Murmansk limanını qışda donmaqdan qoruyur, Lofoten bölgəsini 68° ş.e. üçün qeyri-adi dərəcədə mülayim edir.",
      [(2.5, 62.5), (5.0, 64.5), (8.0, 66.5), (11.5, 68.5), (14.5, 70.2), (18.5, 71.3), (23.0, 71.9), (30.0, 72.5), (37.0, 72.5)]),
    C("kuroshio", "Kuroshio", "Kurosio axını", True, dict(speedMs=None, transportSv=None, ocean=PAC),
      "Western boundary current of the North Pacific flowing from east of Taiwan along southern Japan; about 25 Sv in the East China Sea, reaching 65 Sv south-east of Japan.",
      "Şimali Sakit okeanın qərb sərhəd axını; Tayvanın şərqindən Yaponiyanın cənubu boyunca axır. Şərqi Çin dənizində təxminən 25 Sv, Yaponiyanın cənub-şərqində 65 Sv-ə çatır.",
      "Brings warm, humid conditions to southern Japan and, where it meets the cold Oyashio, creates fog and one of the world's richest fishing grounds.",
      "Cənubi Yaponiyaya isti və rütubətli iqlim gətirir; soyuq Oyasio ilə qovuşduğu yerdə duman və dünyanın ən zəngin balıqçılıq rayonlarından birini yaradır.",
      [(123.0, 18.8), (122.4, 21.5), (122.3, 23.2), (122.7, 24.8), (124.5, 26.3), (126.5, 27.8), (128.3, 29.0), (130.0, 29.8),
       (132.0, 31.0), (134.0, 32.6), (136.5, 33.2), (138.5, 34.0), (140.5, 34.7), (142.5, 35.5), (145.0, 36.0), (148.0, 36.5), (152.0, 37.0)]),
    C("brazil", "Brazil Current", "Braziliya axını", True, dict(speedMs=None, transportSv=None, ocean=ATL),
      "Relatively weak western boundary current of the South Atlantic; its transport grows southward from a few sverdrups near 12°S to about 40 Sv near 36°S.",
      "Cənubi Atlantikin nisbətən zəif qərb sərhəd axını; həcmi 12° c.e. yaxınlığında bir neçə Sv-dən 36° c.e. yaxınlığında təxminən 40 Sv-ə qədər artır.",
      "Keeps Brazil's south-east coast warm and humid, feeding moisture to the coastal Atlantic Forest.",
      "Braziliyanın cənub-şərq sahilini isti və rütubətli saxlayır, sahil Atlantik meşəsini nəmlə təmin edir.",
      [(-36.5, -13.0), (-37.5, -16.0), (-38.5, -20.0), (-39.5, -22.5), (-42.0, -24.5), (-45.0, -26.0), (-47.0, -28.5), (-49.0, -31.5),
       (-51.5, -35.0), (-53.0, -38.0)]),
    C("eastaustralian", "East Australian Current", "Şərqi Avstraliya axını", True, dict(speedMs=None, transportSv=None, ocean=PAC),
      "Western boundary current of the South Pacific flowing south along Australia; much of it turns east into the Tasman Front, the rest spins off as eddies.",
      "Cənubi Sakit okeanın Avstraliya boyunca cənuba axan qərb sərhəd axını; böyük hissəsi şərqə, Tasman cəbhəsinə dönür, qalanı burulğanlara çevrilir.",
      "Warms the climate of Queensland and New South Wales and carries tropical marine life southward along the coast.",
      "Kvinslend və Yeni Cənubi Uelsin iqlimini isidir, tropik dəniz canlılarını sahil boyunca cənuba daşıyır.",
      [(154.5, -20.0), (154.4, -24.0), (154.5, -27.5), (154.2, -30.5), (154.0, -32.5), (155.5, -34.0), (158.0, -34.8), (161.0, -35.2)]),
    C("agulhas", "Agulhas Current", "Aqulyas axını", True, dict(speedMs=1.36, transportSv=70, ocean=IND),
      "The largest western boundary current of the world ocean (net transport about 70 Sv); south of Africa it retroflects back into the Indian Ocean, shedding rings into the Atlantic.",
      "Dünya okeanının ən böyük qərb sərhəd axını (xalis həcm təxminən 70 Sv); Afrikanın cənubunda geri dönərək Hind okeanına qayıdır, Atlantikə həlqəvi burulğanlar ötürür.",
      "Warms and moistens the KwaZulu-Natal and Eastern Cape coasts, which receive far more rain than the cold-current west coast at the same latitude.",
      "KvaZulu-Natal və Şərqi Kap sahillərini isidir və nəmləndirir; bu sahillər eyni enlikdəki soyuq axınlı qərb sahilindən xeyli çox yağış alır.",
      [(33.5, -27.5), (32.0, -30.0), (30.0, -32.0), (27.5, -34.3), (24.5, -35.6), (21.5, -37.0), (19.0, -38.5), (19.5, -40.0),
       (22.0, -40.5), (26.0, -40.3), (30.0, -40.0)]),
    C("northequatorialatl", "North Equatorial Current (Atlantic)", "Şimal Passat axını (Atlantik)", True, dict(speedMs=None, transportSv=None, ocean=ATL),
      "Westward flow driven by the north-east trade winds, forming the southern limb of the North Atlantic Gyre.",
      "Şimal-şərq passat küləklərinin hərəkətə gətirdiyi qərbə axın; Şimali Atlantik dövrəsinin cənub qolunu təşkil edir.",
      "Carries warm water toward the Caribbean, where it feeds the warm pool that powers Atlantic hurricanes.",
      "İsti suyu Karib dənizinə doğru daşıyır və Atlantik qasırğalarını qidalandıran isti su hövzəsini doldurur.",
      [(-20.0, 14.0), (-25.0, 13.5), (-30.0, 14.0), (-35.0, 14.5), (-40.0, 15.0), (-45.0, 15.3), (-50.0, 15.6), (-56.0, 16.0)]),
    C("southequatorialatl", "South Equatorial Current (Atlantic)", "Cənub Passat axını (Atlantik)", True, dict(speedMs=None, transportSv=None, ocean=ATL),
      "Westward flow along and just south of the equator from the Gulf of Guinea to Brazil, where it splits into the Brazil and North Brazil currents.",
      "Qvineya körfəzindən Braziliyaya qədər ekvator boyunca və ondan bir qədər cənubda qərbə axın; Braziliya sahilində Braziliya və Şimali Braziliya axınlarına ayrılır.",
      "Delivers warm water to north-eastern Brazil and, via the Brazil Current, to the south-east coast.",
      "İsti suyu Şimal-Şərqi Braziliyaya, Braziliya axını vasitəsilə isə cənub-şərq sahilinə çatdırır.",
      [(5.0, -1.5), (0.0, -1.2), (-5.0, -1.0), (-10.0, -1.2), (-15.0, -1.5), (-20.0, -2.2), (-25.0, -3.0), (-30.0, -4.5), (-33.5, -6.5)]),
    C("northequatorialpac", "North Equatorial Current (Pacific)", "Şimal Passat axını (Sakit okean)", True, dict(speedMs=None, transportSv=None, ocean=PAC),
      "Broad westward flow between about 10° and 20°N driven by the trade winds, crossing the Pacific from Mexico to the Philippines.",
      "Passat küləklərinin hərəkətə gətirdiyi, təxminən 10° və 20° ş.e. arasında Meksikadan Filippinə qədər Sakit okeanı keçən geniş qərb axını.",
      "Piles warm water into the western Pacific warm pool, which feeds the Kuroshio and the typhoons of East Asia.",
      "İsti suyu Sakit okeanın qərbindəki isti su hövzəsinə toplayır; bu hövzə Kurosionu və Şərqi Asiya tayfunlarını qidalandırır.",
      [(-110.0, 13.0), (-120.0, 13.0), (-130.0, 13.3), (-140.0, 13.7), (-150.0, 14.2), (-160.0, 14.5), (-170.0, 14.2), (180.0, 14.0),
       (170.0, 13.6), (160.0, 13.4), (150.0, 12.5), (140.0, 13.0), (132.0, 13.5), (127.0, 14.0)]),
    C("southequatorialpac", "South Equatorial Current (Pacific)", "Cənub Passat axını (Sakit okean)", True, dict(speedMs=None, transportSv=None, ocean=PAC),
      "Westward flow along the equator fed by the Humboldt Current; it weakens or reverses during El Niño.",
      "Humboldt axını ilə qidalanan, ekvator boyunca qərbə axın; El-Ninyo zamanı zəifləyir və ya istiqamətini dəyişir.",
      "By pushing surface water west it sustains equatorial upwelling off Ecuador and Peru; its collapse in El Niño years brings rain to the normally dry Peruvian coast.",
      "Səth suyunu qərbə itələməklə Ekvador və Peru sahillərində ekvatorial apvellinqi saxlayır; El-Ninyo illərində zəifləməsi adətən quraq Peru sahilinə yağış gətirir.",
      [(-84.0, -1.5), (-95.0, -2.5), (-105.0, -3.0), (-120.0, -4.0), (-135.0, -5.0), (-150.0, -5.8), (-160.0, -6.6), (-168.0, -7.0), (-175.0, -7.3)]),
    C("alaska", "Alaska Current", "Alyaska axını", True, dict(speedMs=None, transportSv=None, ocean=PAC),
      "Counter-clockwise flow around the Gulf of Alaska that narrows into the fast Alaskan Stream west of Kodiak Island.",
      "Alyaska körfəzi ətrafında saat əqrəbinin əksinə axın; Kodyak adasının qərbində daralaraq sürətli Alyaska selinə çevrilir.",
      "Keeps the coasts of south-eastern Alaska and British Columbia relatively mild and very wet, with ice-free ports.",
      "Cənub-Şərqi Alyaska və Britaniya Kolumbiyası sahillərini nisbətən mülayim və çox rütubətli saxlayır, limanları donmur.",
      [(-134.5, 51.5), (-136.5, 54.5), (-139.0, 56.8), (-142.5, 58.8), (-146.0, 59.2), (-150.0, 58.6), (-152.0, 56.5), (-155.5, 55.2), (-160.0, 53.8)]),
    C("mozambique", "Mozambique Current", "Mozambik axını", True, dict(speedMs=None, transportSv=None, ocean=IND),
      "Southward flow through the Mozambique Channel, dominated by large eddies up to about 300 km across; it feeds the Agulhas Current.",
      "Mozambik boğazı ilə cənuba axın; diametri təxminən 300 km-ə çatan iri burulğanlardan ibarətdir və Aqulyas axınını qidalandırır.",
      "Brings warm, humid air to the coast of Mozambique and western Madagascar.",
      "Mozambik sahilinə və Madaqaskarın qərbinə isti, rütubətli hava gətirir.",
      [(42.0, -14.5), (41.8, -16.0), (41.5, -17.5), (40.8, -18.5), (40.0, -19.5), (39.2, -21.0), (38.3, -22.5), (37.2, -24.0),
       (36.0, -25.5), (34.0, -27.5)]),
    C("humboldt", "Humboldt (Peru) Current", "Humboldt (Peru) axını", False, dict(speedMs=None, transportSv=None, ocean=PAC),
      "Cold, northward eastern boundary current off Chile and Peru, accompanied by strong wind-driven coastal upwelling.",
      "Çili və Peru sahilləri boyunca şimala axan soyuq şərq sərhəd axını; güclü külək apvellinqi ilə müşayiət olunur.",
      "Its cold water stabilises the air above it, producing the extreme aridity of the Atacama and the coastal garúa fog, while upwelled nutrients support one of the world's most productive fisheries (Peruvian anchoveta).",
      "Soyuq suyu üzərindəki havanı sabitləşdirərək Atakamanın həddindən artıq quraqlığına və sahil 'qarua' dumanına səbəb olur; apvellinqlə qalxan qida maddələri dünyanın ən məhsuldar balıqçılıq rayonlarından birini (Peru ançousu) təmin edir.",
      [(-76.5, -42.0), (-75.0, -37.0), (-73.5, -33.0), (-72.5, -28.0), (-71.8, -23.0), (-72.5, -19.5), (-75.5, -16.5), (-77.5, -13.5),
       (-79.5, -10.0), (-81.8, -6.5), (-83.5, -4.0), (-86.0, -2.8)]),
    C("california", "California Current", "Kaliforniya axını", False, dict(speedMs=None, transportSv=None, ocean=PAC),
      "Broad, slow southward eastern boundary current of the North Pacific from British Columbia to Baja California.",
      "Britaniya Kolumbiyasından Aşağı Kaliforniyaya qədər Şimali Sakit okeanın geniş, yavaş cənuba axan şərq sərhəd axını.",
      "Cools California's coast in summer, producing the famous San Francisco fog, mild coastal temperatures and the dry summers of the Mediterranean-type climate.",
      "Yayda Kaliforniya sahilini sərinlədir — məşhur San-Fransisko dumanını, mülayim sahil temperaturunu və Aralıq dənizi tipli iqlimin quraq yayını yaradır.",
      [(-127.5, 48.0), (-127.0, 45.0), (-126.5, 42.0), (-125.8, 40.0), (-124.5, 37.0), (-122.5, 34.0), (-119.5, 31.0), (-117.0, 28.0),
       (-114.5, 24.5), (-115.5, 21.5), (-119.0, 19.8), (-124.0, 17.5)]),
    C("canary", "Canary Current", "Kanar axını", False, dict(speedMs=None, transportSv=None, ocean=ATL),
      "Cool southward eastern boundary current off Portugal and north-west Africa, part of the North Atlantic Gyre, with seasonal coastal upwelling.",
      "Portuqaliya və Şimal-Qərbi Afrika sahilləri boyunca cənuba axan sərin şərq sərhəd axını; Şimali Atlantik dövrəsinin bir hissəsidir, mövsümi sahil apvellinqi ilə müşayiət olunur.",
      "Contributes to the aridity of the western Sahara coast and gives the Canary Islands their mild, stable temperatures; upwelling supports rich sardine fisheries.",
      "Qərbi Sahara sahilinin quraqlığına təsir göstərir, Kanar adalarına mülayim və sabit temperatur verir; apvellinq zəngin sardina balıqçılığını təmin edir.",
      [(-14.0, 43.0), (-12.5, 39.0), (-11.5, 35.0), (-11.5, 31.0), (-12.3, 29.0), (-14.6, 27.2), (-17.0, 25.0), (-17.5, 23.5),
       (-18.5, 21.0), (-19.0, 18.0), (-19.5, 15.0), (-22.0, 12.5)]),
    C("benguela", "Benguela Current", "Benqela axını", False, dict(speedMs=None, transportSv=None, ocean=ATL),
      "Cold northward eastern boundary current off south-western Africa with intense wind-driven upwelling.",
      "Cənub-Qərbi Afrika sahilləri boyunca şimala axan, güclü külək apvellinqli soyuq şərq sərhəd axını.",
      "Creates the Namib's fog desert and the arid Skeleton Coast, while upwelled nutrients support large pilchard and anchovy fisheries.",
      "Namibin duman səhrasını və quraq Skelet sahilini yaradır; apvellinqlə qalxan qida maddələri iri sardina və ançous balıqçılığını təmin edir.",
      [(17.0, -34.2), (15.8, -31.0), (13.8, -27.0), (12.8, -23.0), (11.3, -19.0), (10.5, -16.0), (10.0, -13.0), (8.0, -10.0), (5.0, -8.0)]),
    C("labrador", "Labrador Current", "Labrador axını", False, dict(speedMs=None, transportSv=None, ocean=ATL),
      "Cold southward current from Baffin Bay along Labrador and Newfoundland to the Grand Banks, carrying icebergs south.",
      "Baffin dənizindən Labrador və Nyufaundlend boyunca Böyük banklara qədər cənuba axan soyuq axın; aysberqləri cənuba daşıyır.",
      "Chills the Labrador and Newfoundland coasts far below European temperatures at the same latitude; where it meets the Gulf Stream it creates the Grand Banks fog and rich fisheries.",
      "Labrador və Nyufaundlend sahillərini eyni enlikdəki Avropadan xeyli soyuq edir; Qolfstrimlə qovuşduğu yerdə Böyük banklarda duman və zəngin balıqçılıq rayonu yaradır.",
      [(-60.0, 63.5), (-60.5, 60.0), (-58.5, 57.0), (-55.5, 54.0), (-52.5, 51.0), (-51.5, 48.5), (-51.5, 46.0), (-52.5, 44.0),
       (-56.0, 42.8), (-60.0, 42.3), (-63.0, 41.8)]),
    C("oyashio", "Oyashio", "Oyasio axını", False, dict(speedMs=None, transportSv=None, ocean=PAC),
      "Cold, nutrient-rich subarctic current flowing south-west from the Bering Sea along Kamchatka and the Kuril Islands to north-east Japan.",
      "Berinq dənizindən Kamçatka və Kuril adaları boyunca Şimal-Şərqi Yaponiyaya qədər cənub-qərbə axan soyuq, qida maddələri ilə zəngin subarktik axın.",
      "Gives Hokkaido and north-east Honshu cool summers and frequent sea fog; its name means 'parent current' for the plankton-rich water it brings to Japan's fisheries.",
      "Hokkaydo və Şimal-Şərqi Honsyuya sərin yay və tez-tez dəniz dumanı gətirir; adı 'ana axın' deməkdir — Yaponiyanın balıqçılığını plankton zəngin su ilə təmin edir.",
      [(161.0, 52.5), (158.5, 50.0), (156.0, 48.0), (152.5, 45.5), (148.5, 43.5), (145.5, 42.3), (143.5, 41.2), (143.0, 39.5), (142.0, 37.5), (142.5, 36.5)]),
    C("eastgreenland", "East Greenland Current", "Şərqi Qrenlandiya axını", False, dict(speedMs=None, transportSv=None, ocean=ARC),
      "Cold, low-salinity current flowing south from the Fram Strait along Greenland's east coast to Cape Farewell, the main outlet of Arctic sea ice.",
      "Fram boğazından Qrenlandiyanın şərq sahili boyunca Farvel burnuna qədər cənuba axan soyuq, az duzlu axın; Arktika dəniz buzunun əsas çıxış yolu.",
      "Keeps Greenland's east coast ice-bound for much of the year and chills north-western Iceland.",
      "Qrenlandiyanın şərq sahilini ilin çox hissəsində buz altında saxlayır və Şimal-Qərbi İslandiyanı soyudur.",
      [(-8.0, 79.5), (-12.0, 76.0), (-16.0, 73.0), (-19.5, 70.0), (-25.0, 67.8), (-30.0, 66.2), (-35.0, 64.0), (-39.5, 61.5), (-43.5, 59.0)]),
    C("westaustralian", "West Australian Current", "Qərbi Avstraliya axını", False, dict(speedMs=None, transportSv=None, ocean=IND),
      "Broad, weak and seasonal northward flow in the eastern Indian Ocean off Western Australia, the eastern limb of the Indian Ocean Gyre.",
      "Qərbi Avstraliya sahilləri yaxınlığında Hind okeanının şərqində geniş, zəif və mövsümi şimala axın; Hind okeanı dövrəsinin şərq qolu.",
      "Contributes to the dryness of the Western Australian coast; it is unusually weak because the warm Leeuwin Current flows south inshore of it.",
      "Qərbi Avstraliya sahilinin quraqlığına təsir göstərir; sahil yaxınlığında cənuba axan isti Luvin axını səbəbindən qeyri-adi dərəcədə zəifdir.",
      [(112.5, -35.0), (112.5, -31.0), (111.5, -27.0), (111.0, -24.0), (110.5, -21.0), (108.0, -18.0), (104.0, -16.5)]),
    C("falklands", "Falklands (Malvinas) Current", "Folklend (Malvin) axını", False, dict(speedMs=None, transportSv=None, ocean=ATL),
      "Branch of the Antarctic Circumpolar Current flowing north along the Patagonian shelf edge, transporting roughly 60–90 Sv at 0.5–1 m/s.",
      "Qərb küləkləri axınının Pataqoniya şelfinin kənarı boyunca şimala axan qolu; təxminən 60–90 Sv su 0,5–1 m/s sürətlə daşıyır.",
      "Cools the Patagonian coast and, where it meets the Brazil Current, forms the highly productive Brazil–Malvinas Confluence fishing grounds.",
      "Pataqoniya sahilini soyudur; Braziliya axını ilə qovuşduğu yerdə yüksək məhsuldar Braziliya–Malvin qovuşma balıqçılıq rayonunu yaradır.",
      [(-62.0, -55.5), (-60.0, -53.4), (-57.0, -52.6), (-56.8, -51.0), (-57.5, -49.5), (-58.5, -46.0), (-56.5, -42.0), (-55.0, -39.0)]),
    C("antarcticcircumpolar", "Antarctic Circumpolar Current", "Qərb küləkləri axını", False, dict(speedMs=None, transportSv=173, ocean=SOU),
      "The largest ocean current, the only one to circle the globe unobstructed, flowing eastward around Antarctica with a full-depth transport of about 173 Sv through Drake Passage (cDrake, 2016; earlier estimates ≈137 Sv).",
      "Dünyanın ən böyük okean axını və kürəni maneəsiz dolanan yeganə axın; Antarktida ətrafında şərqə axır, Dreyk keçidində tam dərinlikli su nəqli təxminən 173 Sv-dir (cDrake, 2016; əvvəlki qiymətlər ≈137 Sv).",
      "Thermally isolates Antarctica from warmer subtropical waters, helping keep the continent frozen, and links the Atlantic, Indian and Pacific oceans.",
      "Antarktidanı isti subtropik sulardan istilik baxımından təcrid edərək materikin buz altında qalmasına kömək edir və Atlantik, Hind və Sakit okeanları birləşdirir.",
      [(-64.0, -58.5), (-55.0, -58.0), (-45.0, -57.5), (-35.0, -57.0), (-27.0, -55.0), (-15.0, -54.0), (0.0, -53.0), (15.0, -51.5),
       (30.0, -50.0), (45.0, -49.5), (60.0, -50.5), (70.0, -51.5), (85.0, -52.0), (100.0, -52.0), (115.0, -52.0), (130.0, -52.5),
       (145.0, -53.0), (160.0, -56.0), (175.0, -57.0), (-170.0, -58.0), (-150.0, -59.0), (-130.0, -59.5), (-110.0, -59.5),
       (-90.0, -59.0), (-75.0, -58.5), (-64.0, -58.5)]),
]

# Wikidata cross-check: fact -> list of (property, sign).  sign -1 = depth stored as negative elevation.
FACT_WD = {
    "lengthKm": [("P2043", 1)], "areaKm2": [("P2046", 1)], "basinKm2": [("P2053", 1)], "dischargeM3s": [("P2225", 1)],
    "volumeKm3": [("P2234", 1)], "elevationM": [("P2044", 1)], "surfaceElevM": [("P2044", 1)], "prominenceM": [("P2660", 1)],
    "depthM": [("P4511", 1), ("P2044", -1)], "maxDepthM": [("P4511", 1), ("P2044", -1)], "avgDepthM": [("P4511", 1)],
    "minWidthKm": [("P2049", 1)],
}
# unit QID -> (dimension, factor to our unit)
UNITS = {
    "Q828224": ("len", 1.0), "Q11573": ("len", 0.001), "Q3710": ("len", 0.0003048), "Q253276": ("len", 1.609344),
    "Q712226": ("area", 1.0), "Q232291": ("area", 2.589988), "Q35852": ("area", 0.01),
    "Q794261": ("flow", 1.0), "Q4243638": ("vol", 1.0), "Q5195628": ("vol", 0.001), "Q25517": ("vol", 1e-9),
}
FACT_DIM = {"lengthKm": "len", "minWidthKm": "len", "areaKm2": "area", "basinKm2": "area", "dischargeM3s": "flow", "volumeKm3": "vol",
            "elevationM": "m", "surfaceElevM": "m", "prominenceM": "m", "depthM": "m", "maxDepthM": "m", "avgDepthM": "m"}


# =============================================================================
# helpers
# =============================================================================
def fetch(url, retries=8):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 and e.code < 500:
                raise
            wait = int(e.headers.get("Retry-After") or 0) or 10 * (attempt + 1)
            print(f"  HTTP {e.code}, retrying in {wait}s ...")
            time.sleep(wait)
    raise RuntimeError(f"giving up on {url}")


def load_ne(ne_dir, name):
    path = os.path.join(ne_dir, name + ".geojson")
    if not os.path.exists(path):
        os.makedirs(ne_dir, exist_ok=True)
        print(f"Downloading {name} ...")
        data = fetch(NE_URL.format(name))
        with open(path, "wb") as f:
            f.write(data)
    with open(path, encoding="utf-8") as f:
        return json.load(f)["features"]


def hav_km(a, b):
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_R_KM * math.asin(min(1.0, math.sqrt(h)))


def r3(v):
    return round(float(v), 3)


def rpt(p):
    return [r3(p[0]), r3(p[1])]


def wd_entities(qids, cache_dir):
    os.makedirs(cache_dir, exist_ok=True)
    out, missing = {}, []
    for q in qids:
        fn = os.path.join(cache_dir, f"wd_{q}.json")
        if os.path.exists(fn):
            with open(fn, encoding="utf-8") as f:
                out[q] = json.load(f)
        else:
            missing.append(q)
    for i in range(0, len(missing), 40):
        chunk = missing[i:i + 40]
        url = WD_API + "?" + urllib.parse.urlencode({"action": "wbgetentities", "ids": "|".join(chunk), "props": "claims|labels",
                                                     "languages": "en|az", "format": "json"})
        d = json.loads(fetch(url).decode("utf-8"))
        if "entities" not in d:
            raise RuntimeError(f"Wikidata error: {d}")
        for q, e in d["entities"].items():
            if "missing" in e:
                raise RuntimeError(f"Wikidata entity {q} does not exist")
            out[q] = e
            with open(os.path.join(cache_dir, f"wd_{q}.json"), "w", encoding="utf-8") as f:
                json.dump(e, f, ensure_ascii=False)
        time.sleep(1.0)
    return out


def wd_values(entity, prop, sign, dim):
    vals = []
    for c in entity.get("claims", {}).get(prop, []):
        if c.get("rank") == "deprecated":
            continue
        dv = c["mainsnak"].get("datavalue")
        if not dv or not isinstance(dv["value"], dict) or "amount" not in dv["value"]:
            continue
        amt = float(dv["value"]["amount"]) * sign
        unit = dv["value"].get("unit", "").rsplit("/", 1)[-1]
        if dim == "m":
            if unit == "Q11573":
                vals.append(amt)
            elif unit == "Q3710":
                vals.append(amt * 0.3048)
            continue
        u = UNITS.get(unit)
        if u and u[0] == dim:
            vals.append(amt * u[1])
    return vals


def crosscheck(section, item, entities, report):
    q = item.get("qid")
    if not q:
        return
    e = entities[q]
    for k, v in item["facts"].items():
        if k not in FACT_WD or not isinstance(v, (int, float)):
            continue
        cands = []
        for prop, sign in FACT_WD[k]:
            cands += wd_values(e, prop, sign, FACT_DIM[k])
        if not cands:
            report["nowd"] += 1
            continue
        best = min(cands, key=lambda w: abs(w - v))
        rel = abs(best - v) / max(abs(v), 1e-9)
        if rel <= 0.05:
            report["ok"] += 1
        else:
            report["diff"].append(f"{section}/{item['id']}.{k}: ours {v:g} vs Wikidata {best:g} ({rel * 100:.0f}% off; WD values {sorted(round(c, 1) for c in cands)})")


# ---------------------------------------------------------------------------- rivers
def build_river(r, feats):
    parts = []
    for f in feats:
        p = f["properties"]
        if p.get("rivernum") in r["ne"] and f["geometry"]:
            g = f["geometry"]
            for line in (g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]):
                if len(line) >= 2:
                    parts.append([(c[0], c[1]) for c in line])
    found = {f["properties"]["rivernum"] for f in feats if f["properties"].get("rivernum") in r["ne"]}
    if found != set(r["ne"]):
        raise RuntimeError(f"{r['id']}: Natural Earth rivernum(s) not found: {set(r['ne']) - found}")

    # nodes = snapped endpoints
    nodes = []

    def node(pt):
        for i, n in enumerate(nodes):
            if abs(n[0] - pt[0]) < 0.01 and abs(n[1] - pt[1]) < 0.01:
                return i
        nodes.append(pt)
        return len(nodes) - 1

    edges = []  # (u, v, km)
    for pts in parts:
        km = sum(hav_km(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
        edges.append((node(pts[0]), node(pts[-1]), km))
    n = len(nodes)
    parent = list(range(n))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    adj = [[] for _ in range(n)]
    deg = [0] * n
    for u, v, km in edges:
        adj[u].append((v, km))
        adj[v].append((u, km))
        deg[u] += 1
        deg[v] += 1
        parent[find(u)] = find(v)
    comps = {find(i) for i in range(n)}
    gaps = []
    if len(comps) > 1:  # bridge components with penalised virtual edges (orientation only)
        for a in range(n):
            for b in range(a + 1, n):
                if find(a) != find(b):
                    d = hav_km(nodes[a], nodes[b])
                    adj[a].append((b, 3 * d))
                    adj[b].append((a, 3 * d))
        cl = {}
        for i in range(n):
            cl.setdefault(find(i), []).append(i)
        keys = list(cl)
        for k in keys[1:]:
            gaps.append(min(hav_km(nodes[a], nodes[b]) for a in cl[k] for b in range(n) if find(b) != k))

    mref = r["mouthRef"]
    mouth_node = min(range(n), key=lambda i: hav_km(nodes[i], mref))
    sinks = {mouth_node} | {i for i in range(n) if deg[i] == 1 and hav_km(nodes[i], mref) <= r["sinkKm"]}
    dist = [math.inf] * n
    pq = []
    for s in sinks:
        dist[s] = 0.0
        heapq.heappush(pq, (0.0, s))
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist[u]:
            continue
        for v, w in adj[u]:
            if d + w < dist[v]:
                dist[v] = d + w
                heapq.heappush(pq, (d + w, v))

    oriented = []
    for pts, (u, v, km) in zip(parts, edges):
        if dist[u] < dist[v]:
            pts, u, v = pts[::-1], v, u
        oriented.append([pts, u, v, False])
    # chain parts: follow end-node -> unique continuation
    out_by, in_cnt = {}, {}
    for idx, (pts, u, v, _) in enumerate(oriented):
        out_by.setdefault(u, []).append(idx)
        in_cnt[v] = in_cnt.get(v, 0) + 1
    lines = []
    order = sorted(range(len(oriented)), key=lambda i: (in_cnt.get(oriented[i][1], 0) == 1 and len(out_by.get(oriented[i][1], [])) == 1, -dist[oriented[i][1]]))
    for start in order:
        if oriented[start][3]:
            continue
        cur = start
        coords = list(oriented[cur][0])
        oriented[cur][3] = True
        while True:
            e = oriented[cur][2]
            nxt = [j for j in out_by.get(e, []) if not oriented[j][3]]
            if in_cnt.get(e, 0) == 1 and len(out_by.get(e, [])) == 1 and nxt:
                cur = nxt[0]
                coords += oriented[cur][0][1:]
                oriented[cur][3] = True
            else:
                break
        lines.append(coords)
    out = []
    for coords in lines:
        ls = LineString(coords).simplify(RIVER_SIMPLIFY_DEG, preserve_topology=False)
        pts = [rpt(c) for c in ls.coords]
        dedup = [pts[0]] + [p for i, p in enumerate(pts[1:], 1) if p != pts[i - 1]]
        if len(dedup) >= 2:
            out.append(dedup)
    out.sort(key=lambda l: -len(l))
    mouth = rpt(nodes[mouth_node])
    # sanity: every oriented line must end no farther (network distance) than it starts
    info = dict(parts=len(parts), components=len(comps), gaps=[round(g) for g in gaps], sinks=len(sinks),
                netKm=round(max(d for d in dist if d < math.inf)))
    return out, mouth, info


# ---------------------------------------------------------------------------- lakes
def build_lake(lk, lakes_by_name, marine_by_name):
    polys = []
    for kind, nm in lk["src"]:
        src = lakes_by_name if kind == "lake" else marine_by_name
        if nm not in src:
            raise RuntimeError(f"{lk['id']}: Natural Earth {kind} '{nm}' not found")
        g = shape(src[nm]["geometry"])
        polys += list(g.geoms) if g.geom_type == "MultiPolygon" else [g]
    big = max(p.area for p in polys)
    keep = [p for p in polys if p.area >= 0.01 * big]
    tol = LAKE_SIMPLIFY_DEG if big > 0.05 else 0.003
    rings = []
    for p in keep:
        s = shapely.Polygon(p.exterior).simplify(tol, preserve_topology=True)
        ring = [rpt(c) for c in s.exterior.coords]
        if len(ring) >= 4:
            rings.append(ring)
    largest = max(keep, key=lambda p: p.area)
    lab = polylabel(shapely.Polygon(largest.exterior), tolerance=0.01)
    return rings, rpt((lab.x, lab.y))


# ---------------------------------------------------------------------------- features
def resolve_pos(ft, marine_by_name, regions_by_name, elev_by_name):
    pos = ft["pos"]
    if isinstance(pos[0], (int, float)):
        return [r3(pos[0]), r3(pos[1])], "curated"
    kind, nm = pos
    if kind == "elev":
        if nm not in elev_by_name:
            raise RuntimeError(f"{ft['id']}: NE elevation point '{nm}' not found")
        c = elev_by_name[nm]["geometry"]["coordinates"]
        return [r3(c[0]), r3(c[1])], "ne-elev"
    src = marine_by_name if kind == "marine" else regions_by_name
    if nm not in src:
        raise RuntimeError(f"{ft['id']}: NE {kind} polygon '{nm}' not found")
    g = shape(src[nm]["geometry"])
    largest = max(g.geoms, key=lambda p: p.area) if g.geom_type == "MultiPolygon" else g
    lab = polylabel(shapely.Polygon(largest.exterior), tolerance=0.01)
    return [r3(lab.x), r3(lab.y)], f"ne-{kind}"


# ---------------------------------------------------------------------------- land check
class Land:
    def __init__(self, feats):
        polys = []
        for f in feats:
            g = shape(f["geometry"])
            polys += list(g.geoms) if g.geom_type == "MultiPolygon" else [g]
        self.polys = polys
        self.tree = shapely.STRtree(polys)

    def inland_km(self, lon, lat):
        """0 if water (or within tolerance handled by caller); else km to the nearest coast."""
        pt = Point(lon, lat)
        hits = self.tree.query(pt, predicate="within")
        if len(hits) == 0:
            return 0.0
        poly = self.polys[hits[0]]
        q = nearest_points(poly.exterior, pt)[0]
        best = hav_km((lon, lat), (q.x, q.y))
        for hole in poly.interiors:  # lake/sea holes in the land polygon
            q = nearest_points(hole, pt)[0]
            best = min(best, hav_km((lon, lat), (q.x, q.y)))
        return best


def densify(path, step_km):
    out = [path[0]]
    for a, b in zip(path[:-1], path[1:]):
        dlon = b[0] - a[0]
        if dlon > 180:
            dlon -= 360
        elif dlon < -180:
            dlon += 360
        d = hav_km(a, (a[0] + dlon, b[1]))
        n = max(1, math.ceil(d / step_km))
        for i in range(1, n + 1):
            t = i / n
            lon = a[0] + dlon * t
            lon = (lon + 180) % 360 - 180
            out.append((lon, a[1] + (b[1] - a[1]) * t))
    return out


# =============================================================================
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ne-dir", default=os.path.join(tempfile.gettempdir(), "ne"))
    ap.add_argument("--cache-dir", default=os.path.join(tempfile.gettempdir(), "physio_raw"))
    ap.add_argument("--out", default=os.path.join("public", "assets", "physio.json"))
    ap.add_argument("--no-wikidata", action="store_true", help="skip the Wikidata cross-check")
    a = ap.parse_args()

    rivers_ne = load_ne(a.ne_dir, "ne_10m_rivers_lake_centerlines")
    lakes_ne = load_ne(a.ne_dir, "ne_10m_lakes")
    marine_ne = load_ne(a.ne_dir, "ne_10m_geography_marine_polys")
    regions_ne = load_ne(a.ne_dir, "ne_10m_geography_regions_polys")
    elev_ne = load_ne(a.ne_dir, "ne_10m_geography_regions_elevation_points")
    land = Land(load_ne(a.ne_dir, "ne_10m_land"))

    lakes_by_name = {f["properties"]["name"]: f for f in lakes_ne if f["properties"].get("name")}
    marine_by_name = {f["properties"]["name"]: f for f in marine_ne if f["properties"].get("name")}
    regions_by_name = {}
    for f in regions_ne:
        nm = f["properties"].get("NAME")
        if nm and (nm not in regions_by_name or shape(f["geometry"]).area > shape(regions_by_name[nm]["geometry"]).area):
            regions_by_name[nm] = f
    elev_by_name = {}
    for f in elev_ne:
        nm = f["properties"].get("name")
        if nm and nm not in elev_by_name:
            elev_by_name[nm] = f

    problems = []
    out = {"version": 1, "sources": SOURCES, "rivers": [], "lakes": [], "features": [], "currents": []}

    print("\nRivers")
    for r in RIVERS:
        lines, mouth, info = build_river(r, rivers_ne)
        npts = sum(len(l) for l in lines)
        last = lines[0][-1]
        print(f"  {r['id']:<12} parts {info['parts']:>2} -> lines {len(lines):>2}, pts {npts:>4}, comps {info['components']}"
              f"{' gaps(km) ' + str(info['gaps']) if info['gaps'] else ''}, sinks {info['sinks']}, network {info['netKm']} km"
              f" (published {r['facts']['lengthKm']} km), main line ends {last} / mouth {mouth}")
        out["rivers"].append(dict(id=r["id"], qid=r["qid"], name=r["name"], rank=r["rank"], facts=r["facts"], desc=r["desc"],
                                  mouth=mouth, lines=lines))

    print("\nLakes")
    for lk in LAKES:
        rings, label = build_lake(lk, lakes_by_name, marine_by_name)
        print(f"  {lk['id']:<12} rings {len(rings)}, pts {sum(len(x) for x in rings):>4}, label {label}")
        out["lakes"].append(dict(id=lk["id"], qid=lk["qid"], name=lk["name"], rank=lk["rank"], facts=lk["facts"], desc=lk["desc"],
                                 label=label, rings=rings))

    print("\nFeatures")
    water_cats = {"ocean", "sea", "strait", "trench"}
    for ft in FEATURES:
        (lon, lat), how = resolve_pos(ft, marine_by_name, regions_by_name, elev_by_name)
        inland = land.inland_km(lon, lat)
        if ft["cat"] in water_cats and inland > COAST_TOL_KM:
            problems.append(f"feature {ft['id']} ({ft['cat']}) at {lon},{lat} is {inland:.0f} km inside land")
        if ft["cat"] in {"continent", "desert", "plain", "plateau", "range", "peak"} and inland == 0.0:
            problems.append(f"feature {ft['id']} ({ft['cat']}) at {lon},{lat} is in water")
        out["features"].append(dict(id=ft["id"], qid=ft["qid"], cat=ft["cat"], name=ft["name"], rank=ft["rank"], lon=lon, lat=lat,
                                    facts=ft["facts"], desc=ft["desc"]))
    print(f"  {len(FEATURES)} features positioned")

    print("\nCurrents (land check: densified to <= 50 km, coastal tolerance 5 km)")
    for c in CURRENTS:
        path = c["path"]
        dense = densify(path, DENSIFY_KM)
        bad = []
        for lon, lat in dense:
            km = land.inland_km(lon, lat)
            if km > COAST_TOL_KM:
                bad.append((round(lon, 2), round(lat, 2), round(km)))
        status = "OK" if not bad else f"ON LAND at {bad[:6]}{' ...' if len(bad) > 6 else ''}"
        print(f"  {c['id']:<22} waypoints {len(path):>2}, checked {len(dense):>4} pts: {status}")
        if bad:
            problems.append(f"current {c['id']}: {len(bad)} densified points on land, e.g. {bad[:3]}")
        if not 6 <= len(path) <= 40:
            problems.append(f"current {c['id']}: {len(path)} waypoints (expected 6-40)")
        out["currents"].append(dict(id=c["id"], name=c["name"], warm=c["warm"], facts=c["facts"], desc=c["desc"], climate=c["climate"],
                                    path=[rpt(p) for p in path]))

    # Wikidata cross-check ---------------------------------------------------------
    if not a.no_wikidata:
        qids = sorted({x["qid"] for sec in (RIVERS, LAKES, FEATURES) for x in sec if x.get("qid")})
        print(f"\nWikidata cross-check ({len(qids)} entities, cache {a.cache_dir})")
        ents = wd_entities(qids, a.cache_dir)
        rep = {"ok": 0, "nowd": 0, "diff": []}
        for sec, items in (("rivers", RIVERS), ("lakes", LAKES), ("features", FEATURES)):
            for it in items:
                crosscheck(sec, it, ents, rep)
        print(f"  agree within 5%: {rep['ok']}, no Wikidata value: {rep['nowd']}, differ >5% (curated reference kept): {len(rep['diff'])}")
        for line in rep["diff"]:
            print("   ", line)

    # nulls --------------------------------------------------------------------------
    print("\nNull facts (unknown / not reliably published)")
    for sec in ("rivers", "lakes", "features", "currents"):
        nulls = [f"{x['id']}.{k}" for x in out[sec] for k, v in x["facts"].items() if v is None]
        print(f"  {sec}: {len(nulls)}" + (": " + ", ".join(nulls) if nulls else ""))
    no_qid = [x["id"] for sec in ("rivers", "lakes", "features") for x in out[sec] if not x["qid"]]
    print(f"  items without QID: {no_qid}")

    if problems:
        print("\nPROBLEMS:")
        for p in problems:
            print("  -", p)
        sys.exit(1)

    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    size = os.path.getsize(a.out)
    cats = {}
    for x in out["features"]:
        cats[x["cat"]] = cats.get(x["cat"], 0) + 1
    print(f"\nWrote {a.out}: {size / 1024:.1f} KB")
    print(f"  rivers {len(out['rivers'])}, lakes {len(out['lakes'])}, features {len(out['features'])} {cats}, currents {len(out['currents'])}"
          f" ({sum(c['warm'] for c in out['currents'])} warm / {sum(not c['warm'] for c in out['currents'])} cold)")
    if size > 700 * 1024:
        print("ERROR: output exceeds 700 KB target")
        sys.exit(1)


if __name__ == "__main__":
    main()
