# AGRONOVA: Otonom Tarım Karar Sistemi

![AGRONOVA](public/logo.png)

**Yapay zekâ ile sürdürülebilir bir gelecek:** Türkiye'nin 81 ili için canlı iklim haritası ve çiftçi adına sulama, gübre, verim ve 2050 iklim uyumu kararları veren otonom yapay zekâ sistemi.

## Problem

- Türkiye'de tarım, kullanılan suyun en büyük payını tüketiyor ve bu suyun büyük kısmı salma (vahşi) sulamayla boşa gidiyor.
- Kuraklık ve sıcak hava dalgaları her yıl artıyor. 2050 projeksiyonlarına göre birçok ilde bugün yetişen ürünler zorlanacak.
- Çiftçinin elinde "ne zaman, ne kadar sulamalıyım, hangi ürünü ekmeliyim" sorularına veriye dayalı cevap veren bir araç yok.

## Çözüm

1. **Bu ilde ne yetişiyor? (gerçek veri):** TÜİK il bazında bitkisel üretim istatistiklerinden (2023–2024 ortalaması, 204 ürün) her ilin en çok ürettiği ve Türkiye'de öne çıktığı ürünler. Örnek: Giresun → fındık (Türkiye'nin %12'si), Rize → çay (%67), Şanlıurfa → kırmızı mercimek, pamuk, Antep fıstığı (her biri ~%42).
2. **Şimdi ne ekilir?** Seçilen ay için ekim/dikim önerileri: ilde gerçek üretim + ekim takvimi (ılıman/orta/sert kış) + **Türkiye'nin ithalat açığı** (TÜİK denge tabloları: soya %4, ayçiçeği %67, badem %72, pirinç %77, mısır %85 kendine yeterlilik) + 2050 iklim riski. Amaç: çiftçiyi kalkındırmak ve dışarıdan alımı azaltmak.
3. **Ürün uygunluk analizi (il seçilince):** Katalogdaki 43 ürünün her biri il için **YEŞİL (yetişir)** veya **KIRMIZI (yetişmez)** olarak sınıflanır, seviye **Yüksek / Orta / Düşük** ve gerekçesiyle. Haritanın altında ilde **en çok üretilen 4 ürün** (TÜİK tonajı) kartları, sağda yeşil/kırmızı listeler ve seçilen ürünün detayı: su dengesi (ihtiyaç, sezondaki etkili yağış, sulama m³/ha, düzenleme önerileri) ve 12 aylık **ekim/dikim – hasat takvimi**.
   - Kural: TÜİK'te ilde üretim varsa YEŞİL (Türkiye payı ≥ %1 veya ≥ 1.000 t ise Yüksek); yoksa iklim sınırları (kış soğuğu, sıcaklık birikimi, yağış, ekim takvimi) aşılıyorsa KIRMIZI/Düşük, aşılmıyorsa YEŞİL/Orta ("yeni fırsat").
   - Yeni ürün eklemek için sadece `public/data/catalog.json`'a bir kayıt eklemek yeterli; kod değişmez.
4. **Harita:** Uydu görüntüsü üzerinde, kontrastı yüksek renklerle 81 il. Üstteki katmanlar: Anlık sıcaklık, Hissedilen, Nem, Su dengesi ve **Ürünler**. Ürünler menüsünde 8 grup ve 43 ürün var. Bir **grup** seçilince (ör. Tüm tahıllar) iller Türkiye üretimindeki paya göre yeşilden (çok) kırmızıya (az) boyanır. Tek bir **ürün** seçilince yetiştirilebilen iller koyu maviden (en uygun) buz mavisine, yetişmeyen iller griye boyanır. Sağ paneldeki katman kartı seçili katmanın anlamını ve ilk 5 ili gösterir.
5. **Yapay zekâ asistanı (🤖 Yapay zekâ butonu):** "Nasıl yetiştiririm?" sekmesi seçili il ve ürün için toprak hazırlığından satışa kadar 8 aşamalı yetiştirme planı (tohum, ekim, gübre, sulama, bakım, hasat) çıkarır. "Sor" sekmesi ekrandaki verileri bilen bir sohbet asistanıdır. Groq API anahtarı girilmezse plan uygulamanın kendi verilerinden kurallarla hazırlanır.
4. **Canlı Türkiye ısı haritası:** 81 ilin anlık sıcaklık, hissedilen sıcaklık ve nem verisi, su dengesi (yağış − buharlaşma) ve 2050'ye kadar beklenen ısınma katmanları.
5. **AGRONOVA otonom karar döngüsü:**

| Adım | Ne yapar |
|---|---|
| **Algıla** | Open-Meteo'dan canlı hava, 16 günlük tahmin, ET₀ ve toprak nemi; ISRIC SoilGrids'ten toprak yapısı |
| **Hesapla** | FAO-56 kök bölgesi su dengesi (sulama zamanı ve miktarı), FAO-33 verim tahmini, azot dengesi |
| **Karar ver** | Groq üzerindeki dil modeli (yapay zekâ ajanı) tüm verileri birlikte yorumlar, tarihli, gerekçeli ve güven puanlı kararlar üretir |
| **Denetle** | Güvenlik kuralları: Yapay zekâ FAO sınırlarını, azot üst sınırını ve tahmin penceresini aşamaz, aşarsa düzeltilir ve kayda geçer |
| **Uygula** | 3 otonomi seviyesi: Öneri / Onaylı otonom / Tam otonom (güven ≥ %60 olan kararlar otomatik uygulanır) |

Çiftçi kararların gerekçesini sohbetle sorabilir ("Neden bu hafta gübre yok?").

**Yapay zekâ sayı uydurmuyor:** Sulama ve gübre miktarları bilimsel standartlarla (FAO-56, FAO-33) hesaplanır. Yapay zekâ bu sayıları hava, toprak, ısı stresi ve 2050 iklimiyle birlikte yorumlayıp karar verir. Güvenlik katmanı da sınırların dışına çıkmasını engeller.

## Gerçek veri kaynakları

| Veri | Kaynak | Nasıl |
|---|---|---|
| İl bazında bitkisel üretim (204 ürün, ton) | [TÜİK MEDAS](https://biruni.tuik.gov.tr/medas/) Bitkisel Üretim İstatistikleri, 2023–2024 | `scripts/raw/` + `npm run agri` |
| Kendine yeterlilik (%) ve ithalat (ton) | TÜİK MEDAS Bitkisel Ürün Denge Tabloları, 2023–2024 | `scripts/raw/` + `npm run agri` |
| Ekim takvimi | Genel Türkiye tarla/bahçe takvimi (Tarım ve Orman Bakanlığı / TAGEM rehberleri), 3 kış tipi | `src/data/catalog.ts` |
| Anlık hava (81 il), 16 günlük tahmin, ET₀, toprak nemi | [Open-Meteo Forecast API](https://open-meteo.com/) | Canlı, tarayıcıdan |
| İl iklim normalleri ve 10 yıllık geçmiş 2016–2025 (yıl yıl değerler, ay bazında don/sıcak/yağışlı gün sıklığı, eğilim; ET₀ FAO-56 Hargreaves) | [NASA POWER](https://power.larc.nasa.gov/) | `node scripts/prepare-data.mjs --climate-only` |
| İlçe iklimi ve 10 yıllık geçmiş 2016–2025 (973 ilçe merkezi, illerle aynı kaynak ve yöntem) | NASA POWER + Open-Meteo yükseklik | `node scripts/build-district-climate.mjs` (uygulamayla gelir, internet gerekmez) |
| Uydu altlığı (açık lisans, çevrimdışı) | [NASA Blue Marble](https://earthobservatory.nasa.gov/features/BlueMarble) (kamu malı), NASA GIBS, zoom 5–8 | `node scripts/fetch-basemap.mjs` (uygulamayla gelir) |
| Uydu altlığı (yüksek çözünürlük, isteğe bağlı) | Esri World Imagery (çevrimiçi; ticari kullanımda Esri lisansı gerekir) | Haritada "Detaylı uydu / Açık lisans" düğmesi |
| 2050 iklim projeksiyonu | [Dünya Bankası İklim Portalı](https://climateknowledgeportal.worldbank.org/) CMIP6 çok-model medyanı, SSP2-4.5, 2040–2059 ile 1995–2014 arasındaki aylık fark (delta yöntemi) | `npm run data` ile üretilir |
| Toprak: kil, kum, organik karbon | [ISRIC SoilGrids](https://soilgrids.org/) | Canlı (veri yoksa varsayılan tınlı toprak) |
| İl sınırları | [geoBoundaries](https://www.geoboundaries.org/) ADM1 (OSM, CC BY-SA 2.0) | Tek seferlik |
| İlçe sınırları (973 ilçe) | geoBoundaries ADM2 (OpenStreetMap, ODbL 1.0) | `node scripts/build-districts.mjs <ADM2_simplified.geojson>` |
| Bitki katsayıları, su–verim ilişkisi | FAO-56, FAO-33, FAO ECOCROP | `src/data/crops.ts` |

Bir servis cevap vermezse son başarılı veri kullanılır ve arayüzde "Önbellek" yazar. İl ve ilçe iklimi, 10 yıllık geçmiş, sınırlar ve NASA uydu altlığı uygulamayla gelir; internet yokken harita ve analizler çalışır (canlı hava ve tahmin son kayıttan, yapay zekâ kural tabanlı).

**Yapay zekâ sayı denetimi:** Sohbet cevaplarındaki sayılar, modele gönderilen uygulama verisiyle otomatik karşılaştırılır (`src/modules/numberCheck.ts`). Cevabın altında "✓ 5/5 sayı veriyle eşleşti" ya da "⚠ … uygulama verisinde yok" rozeti görünür.

## Windows masaüstü uygulaması

AGRONOVA, Electron ile paketlenmiş bir Windows uygulamasıdır:

- `AGRONOVA-Kurulum-1.0.0.exe`: kurulum sihirbazı. Masaüstü ve Başlat menüsü kısayolu oluşturur.
- `AGRONOVA-1.0.0-tasinabilir.exe`: kurulum gerektirmez, çift tıklayınca açılır.

Uygulamanın veri klasörü eski adla kalır: `%APPDATA%\AGRI BRAIN` (Groq anahtarı, sohbetler ve kayıtlı veri burada; ad değişseydi kaybolurdu).

Uygulama imzasız olduğu için Windows SmartScreen ilk açılışta uyarı verebilir. "Ek bilgi" ve ardından "Yine de çalıştır" seçilmelidir.

### Kod imzalama

Kurulum dosyası imzasız olduğu için başka bir bilgisayarda Windows SmartScreen uyarı verir ("Ek bilgi → Yine de çalıştır"). İmzalamak için bir kod imzalama sertifikası (OV/EV ya da Azure Trusted Signing) gerekir; sertifika alındıktan sonra kod değişikliği gerekmez, electron-builder ortam değişkenleriyle otomatik imzalar:

```powershell
$env:CSC_LINK = "C:yolsertifika.pfx"; $env:CSC_KEY_PASSWORD = "<parola>"; npm run dist:win
```

## Geliştirme

```bash
npm install
npm run dev        # tarayıcıda geliştirme: http://localhost:5173
npm run app        # masaüstü penceresinde çalıştır
npm test           # hesap motoru testleri
npm run dist:win   # release/ klasörüne Windows kurulum dosyası ve taşınabilir exe
```

> Windows'ta proje yolu çok uzunsa (260 karakter üstü) kurulum aracı (NSIS) dosyalarını bulamaz. Bu durumda projeyi kısa bir yola taşıyın ya da `subst X: <proje-yolu>` komutuyla kısa bir sürücü harfi atayıp paketlemeyi oradan çalıştırın.

İklim verisini yeniden üretmek için: geoBoundaries'ten `geoBoundaries-TUR-ADM1_simplified.geojson` dosyasını indirip şunu çalıştırın:

```bash
npm run data -- <dosya-yolu>
```

**Yapay zekâ bağlantısı (Groq):** Masaüstü uygulamasında Groq çağrıları arka plandaki ana süreçten yapılır (`electron/groq.cjs`); arayüz API anahtarını hiç görmez, anahtar kaynak koda, loglara veya exe'ye yazılmaz. Anahtar şu sırayla aranır:
1. ⚙️ Ayarlar > Yapay zekâ bağlantısı'nda bir kez girilen anahtar (Windows'un şifrelemesiyle kullanıcı klasöründe saklanır)
2. `GROQ_API_KEY` ortam değişkeni veya `.env` dosyası (geliştirmede proje klasörü, kurulu uygulamada `%APPDATA%AGRI BRAIN.env`; örnek: `.env.example`, `.env` git'e girmez)

Anahtar: https://console.groq.com/keys. Model yapılandırılabilir: Ayarlar'daki model listesi (anahtarın erişebildiği modeller), sonra `GROQ_MODEL`, yoksa sırayla `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`. Bir model kaldırılırsa listede olmadığı için otomatik olarak sıradakine geçilir. Yapılandırılmış cevaplar (karar, yetiştirme planı) `response_format: json_schema` (strict) ile alınır.

**Ücretsiz plan ve hata yönetimi:** Aynı istek 15 dakika önbellekten cevaplanır, aynı anda giden aynı istekler birleştirilir. 429'da Groq'un `retry-after` süresi dolana kadar yeni istek gönderilmez (sonsuz tekrar yok); dakikalık ve günlük limit ayrı mesajlarla anlatılır. Zaman aşımı 60 sn; 5xx hatalarında bir kez yeniden denenir. Yapay zekâ çalışmazsa yetiştirme planı ve kararlar uygulamanın kendi verisinden kurallarla hazırlanır; harita, hava, su dengesi ve ürün analizleri etkilenmez.

**Sohbete giden veriler:** seçili il, anlık sıcaklık/hissedilen/nem/yağış/rüzgâr (Open-Meteo), il iklim özeti (NASA POWER), TÜİK üretimi, seçili ürünün uygunluğu, ekim-hasat takvimi ve su dengesi (`src/ai/context.ts`). Uygulamada olmayan veriler (toprak analizi, fiyat) "eksik veri" olarak bildirilir; model bunları uydurmaması için yönlendirilir.

**Halka açık dağıtım:** Bir exe içindeki anahtar gizli tutulamaz. Uygulama herkese dağıtılacaksa anahtarı kendi sunucunuzda tutan bir proxy kurun ve uygulamaya `GROQ_BASE_URL=https://sunucunuz/openai/v1` verin; proxy isteği Groq'a anahtarı ekleyerek iletir.

Bağlantı teşhisi (anahtarı yazdırmaz): `node scripts/diag-ai.cjs`

## Karar modülleri

İş mantığı `src/modules/` altında, arayüzden bağımsız saf fonksiyonlardır; arayüz yalnızca `deriveDashboard` çıktısını gösterir. Bütün eşikler, ağırlıklar ve modül anahtarları tek dosyada: `src/config/agriRules.ts`.

| Modül | Ne yapar | Veri |
|---|---|---|
| `cropComparisonService` | 2-3 ürünü su, iklim dayanıklılığı, yetiştirme koşulları ve ekim dönemine göre 0-100 puanlar; kazananı tek cümleyle açıklar, eksik veride kesin sonuç vermez | FAO su tüketimi, NASA POWER, TÜİK, katalog takvimi |
| `waterDroughtService` | Yağış/ET₀ (UNEP kuraklık indeksi) ile kuraklık riski (DUSUK…KRITIK), su dengesi, daha az su isteyen alternatifler ve tasarruf yüzdesi, KPI şeridi | NASA POWER (Hargreaves ET₀), FAO |
| `agriRiskService` | Ürünün gelişim evresine göre don, aşırı sıcak, şiddetli yağış, kuraklık ve gelişim baskısı uyarıları; 48 saatlik ilaçlama/gübre/ekim penceresi (UYGUN / DIKKATLI / UYGUN_DEGIL) | Open-Meteo 16 günlük ve saatlik tahmin |
| `riskCatalogService` | Risk kartının 11 ek riski, 3 grupta: hasat, budama, topraktan gübreleme; mantar, kök çürümesi, zararlı, hastalık gelişimi; dolu, toprak tuzluluğu, erozyon, su baskını. Her riskin kendi kuralı `RULES.riskCatalog` içinde; verisi olmayan risk "Değerlendirilemedi" olarak gösterilir, puan uydurulmaz | Open-Meteo saatlik (nem, yağış, hava kodu, CAPE, model toprak nemi) ve günlük tahmin, ISRIC SoilGrids |
| `irrigationAnalysisService` | Seçili ürün ve il için 5 sulama yöntemi (damla, yer altı damla, mini yağmurlama, yağmurlama, salma): sezonluk su tüketimi (m³/da), randıman, salmaya göre tasarruf, FAO-33 ile tahmini verim (kg/da), en yüksek verim / en az su / en sürdürülebilir yöntem. Verim katsayısı olmayan üründe kg/da üretilmez. Katsayılar `RULES.irrigation` içinde | NASA POWER yağış ve ET₀, FAO su ihtiyacı, ISRIC SoilGrids, ürün verim tablosu (Türkiye ortalaması) |
| `climateScenarioService` | Sıcaklık (0…+4 °C) ve yağış (-%40…+%20) kaydırıcıları, Bugün / 2050 (CCKP) / Şiddetli kuraklık ön ayarları; risk altına giren ve dayanıklı ürünler | Mevcut veri + basitleştirilmiş katsayılar (tahmin değil, senaryo) |
| `aiAdvisorService` | Groq'a yapılandırılmış bağlam (selectedProvince, liveWeather, topCrops, comparisonResult, waterDroughtAnalysis, activeRisks, activeScenario), cevap altında "Kullanılan Veriler ve Analiz Gerekçesi", güven düzeyi, Groq yoksa kural tabanlı cevap, otonom döngünün açıklanabilir adımları | Yukarıdakilerin hepsi |

**Feature flag'ler** (`FEATURES`): cropComparison, waterDrought, agriRisk, sprayWindow, climateScenario, aiAdvisor, kpiStrip, darkMode, demoMode. Kapatılan modülün arayüzü gizlenir ve verisi yapay zekâ bağlamına girmez.

**Arayüz:** il paneli üç sekme (Karşılaştır & Ürünler · Su, Risk & 2050 · AI Danışman & Otonom), haritanın üstünde KPI şeridi, seçili il için amber sınır, 🌙 Sunum (koyu) modu, 🎬 Demo modu (5 adımlı jüri rehberi). Gerçek ve senaryo verisi her yerde ayrı etiketlenir.

## Mimari

```
src/
  data/crops.ts        16 ürün: FAO-56 Kc, evre süreleri, FAO-33 Ky, iklim aralıkları (sulama/verim modeli)
  data/catalog.ts      Ürün kataloğu tipleri (veri: public/data/catalog.json)
  domain/              İl profili: sınıflandırma (suitability), su dengesi (water), takvim (calendar), seçim durumu (profile) + testler
  engine/engine.ts     Uygunluk, büyüme evresi, su dengesi, verim, gübre (saf fonksiyonlar)
  engine/planting.ts   TÜİK üretimi + ekim takvimi + ithalat açığından aylık öneri
  engine/engine.test.ts
  services/live.ts     Open-Meteo, SoilGrids, önbellek
  ai/agent.ts          Otonom döngü: Groq kararı, kural tabanlı yedek, güvenlik denetimi
  ai/groq.ts           Groq istek gövdesi, model seçenekleri, cevap okuma, Türkçe hata mesajları (testli)
  ai/context.ts        Sohbete giden ekran verisi ve eksik veri listesi (testli)
  ai/chatStore.ts      Kayıtlı sohbet geçmişi
  ai/assistant.ts      Yetiştirme planı ve sohbet
  components/          Harita (Leaflet), il paneli, grafik, ayarlar
electron/groq.cjs        Groq bağlantısı: anahtar, model, önbellek, kota koruması
electron/main.cjs        Masaüstü penceresi, app:// protokolü, güvenlik politikası (CSP)
scripts/prepare-data.mjs  Gerçek veriden il ve iklim veri setini üretir
```

Teknolojiler: Electron (Windows masaüstü), React, TypeScript, Vite, Leaflet, Groq API (OpenAI uyumlu Chat Completions, yapılandırılmış JSON çıktı), Vitest.

## Yol haritası

- Tarla düzeyinde konum ve parsel sınırı (TKGM)
- IoT toprak nemi sensörleri ve akıllı vana entegrasyonu (gerçek "uygula" adımı)
- İl bazında TÜİK verim verisiyle kalibrasyon
- Uydu NDVI ile bitki sağlığı takibi
- SMS ve WhatsApp ile çiftçiye uyarı
- Kooperatif ve il tarım müdürlüğü panosu

## Sınırlamalar

- Verim tahmini Türkiye ortalama verimine ve FAO-33 formülüne dayanır, il bazında kalibre edilmemiştir.
- İklim uygunluğu yıllık iklim normallerinden basitleştirilmiş bir modeldir (ECOCROP yaklaşımı).
- İklim ve canlı hava il merkezinin koordinatından alınır (Open-Meteo yer arama, PPLA). NASA POWER hücresi il merkezinden 600 m'den fazla yüksekse sıcaklıklar 3 °C/km ile düzeltilir (Rize, Artvin, Mersin vb.; MGM normallerine göre ayarlandı).
- Ekim takvimi ilçe düzeyinde değil, üç kış tipine göredir; yerel teyit gerekir.
- TÜİK'te üretimi olan bir ürün için iklim uygunluğu TÜİK kanıtıyla yükseltilir; basit iklim modeli yalnızca 2050 değişimini ve "yeni fırsat" kontrolünü yapar.
