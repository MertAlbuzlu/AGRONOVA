<p align="center"><img src="public/logo.png" alt="AGRONOVA" width="140"></p>

<h1 align="center">AGRONOVA: Otonom Tarım Karar Sistemi</h1>

<p align="center">
<b>Yapay zekâ ile sürdürülebilir bir gelecek.</b> Türkiye'nin 81 ili ve 973 ilçesi için canlı iklim verisiyle çalışan, çiftçi adına sulama, gübre, ürün seçimi ve 2050 iklim uyumu kararları veren otonom yapay zekâ sistemi.
</p>

<p align="center"><b>Takım Trinova</b> · Nazlıcan Kirman · Şeyhmus Sümer · Mert Can Albuzlu</p>

<p align="center">
<a href="https://github.com/MertAlbuzlu/AGRONOVA/actions/workflows/ci.yml"><img src="https://github.com/MertAlbuzlu/AGRONOVA/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
</p>

---

## Bir bakışta

| Değerlendirme ölçütü | AGRONOVA'daki karşılığı |
|---|---|
| **Temaya hizmet** (sürdürülebilir gelecek) | Tarımda **suyu** azaltır (doğru sulama yöntemi ve az su isteyen ürün), çiftçiyi **2050 iklimine** hazırlar, **ithalat bağımlılığını** azaltacak ürünleri öne çıkarır. BM Sürdürülebilir Kalkınma Amaçları 2 (açlığa son), 6 (temiz su), 12 (sorumlu üretim) ve 13 (iklim eylemi) ile örtüşür. |
| **Yapay zekâ kullanımı** | Groq üzerinde çalışan dil modeli (gpt-oss-120b) bir **otonom ajan** olarak canlı hava, toprak, 10 yıllık iklim geçmişi ve 2050 projeksiyonunu birlikte yorumlar; tarihli, gerekçeli, güven puanlı kararlar üretir. Ajanın kararları bilimsel sınırlarla **denetlenir**, sohbet cevaplarındaki **sayılar veriyle otomatik doğrulanır**. |
| **Etki** | Örnek: Konya'da şeker pancarı için yer altı damla sulama, salmaya göre **dekar başına ~549 m³ (%47) su** tasarrufu ve daha yüksek verim. Türkiye geneli: 2050'de kritik kuraklıktaki il sayısı **21 → 35**; sistem bu illerde hangi ürünlerin zorlanacağını bugünden gösterir. |

<p align="center"><img src="docs/screenshots/01-turkiye-2050.png" alt="Türkiye su dengesi, 2050 projeksiyonu" width="900"></p>
<p align="center"><i>Türkiye su dengesi haritası, 2050 görünümü: kritik kuraklıktaki il sayısı 21'den 35'e çıkıyor (NASA POWER 2016–2025 + Dünya Bankası CMIP6 SSP2-4.5).</i></p>

---

## 1. Problem

- **Su:** Türkiye'de kullanılan suyun en büyük payını tarım tüketiyor ve bunun önemli bir kısmı salma (vahşi) sulamayla buharlaşıp boşa gidiyor. Haritada görüldüğü gibi ülkenin büyük bölümünde yıllık buharlaşma yağıştan fazla.
- **İklim:** Kuraklık, sıcak hava dalgaları, geç don ve sağanaklar artıyor. 2050 projeksiyonlarına göre bugün yetişen birçok ürün birçok ilde zorlanacak.
- **Karar eksikliği:** Çiftçinin "ne zaman, ne kadar sulamalıyım, hangi yöntemi kullanmalıyım, hangi ürünü ekmeliyim, bu hafta ilaçlama yapabilir miyim" sorularına **kendi ilçesine özel, veriye dayalı** cevap veren bir araç yok.
- **Dışa bağımlılık:** Türkiye mısırın %15'ini, ayçiçeğinin üçte birini, soyanın neredeyse tamamını ithal ediyor (TÜİK denge tabloları). Hangi ilde bu ürünlerin yetişebileceği bilgisi çiftçiye ulaşmıyor.

## 2. Temaya nasıl hizmet ediyor?

AGRONOVA, "yapay zekâ ile sürdürülebilir gelecek" temasını dört somut kararla tarlaya indirir:

| Sürdürülebilirlik hedefi | AGRONOVA ne yapar | Nerede görülür |
|---|---|---|
| **Daha az su** | 5 sulama yöntemini (damla, yer altı damla, mini yağmurlama, yağmurlama, salma) seçili ürün ve ilçe için karşılaştırır: sezonluk su (m³/da), salmaya göre tasarruf, FAO-33 ile tahmini verim. FAO-56 su dengesiyle 16 günlük sulama takvimi çıkarır: suyu yalnızca bitki ihtiyaç duyduğunda verir. | AI Danışman sekmesi › Sulama Yöntemleri, Otonom döngü |
| **Daha az su isteyen ürün** | Aynı ilde 2-3 ürünü su ihtiyacı, iklim dayanıklılığı ve ekim dönemine göre puanlar; daha az su isteyen alternatifi ve tasarruf yüzdesini gösterir. | Karşılaştır sekmesi, harita üstü göstergeler |
| **İklime uyum (2050)** | Bugün ↔ 2050 haritası; sıcaklık/yağış kaydırıcılarıyla "ya şöyle olursa?" senaryosu; risk altına giren ve dayanıklı kalan ürünler. | Haritadaki Bugün / 2050 düğmesi, Su, Risk & 2050 sekmesi |
| **Doğru zamanda, doğru miktarda girdi** | Azot ihtiyacını toprak ve hedef verime göre hesaplar (gübre fazlası = yeraltı suyu kirliliği); ilaçlama, gübreleme, hasat ve budama için 48 saatlik hava penceresi verir; 11 tarımsal risk (mantar, kök çürümesi, zararlı, dolu, erozyon, tuzluluk, su baskını vb.). | Risk kartı, gübre planı |
| **Gıda güvenliği** | İlde ne yetiştiğini (TÜİK) ve Türkiye'nin ithal ettiği ürünlerden hangilerinin o ilde yetişebileceğini gösterir. | "Şimdi ne ekilir?", ithalat tablosu |

<p align="center"><img src="docs/screenshots/03-sulama.png" alt="Sulama yöntemleri karşılaştırması" width="900"></p>
<p align="center"><i>Konya, şeker pancarı: 5 sulama yönteminin verim ve su tüketimi. Yer altı damla sulama salmaya göre %47 daha az su kullanıyor.</i></p>

## 3. Yapay zekâyı nasıl kullanıyor?

AGRONOVA'da yapay zekâ bir sohbet botu değil, **algıla → hesapla → karar ver → denetle → uygula** döngüsünü çalıştıran bir **otonom ajan**dır.

| Adım | Ne yapar | Kim yapar |
|---|---|---|
| **Algıla** | Open-Meteo'dan canlı hava ve 16 günlük tahmin, ET₀, toprak nemi; ISRIC SoilGrids'ten toprak; NASA POWER'dan ilçenin 10 yıllık iklim geçmişi; CMIP6'dan 2050 farkları | Veri servisleri |
| **Hesapla** | FAO-56 kök bölgesi su dengesi, FAO-33 verim tahmini, azot dengesi, kuraklık indeksi, risk kuralları | Bilimsel motor (deterministik, testli) |
| **Karar ver** | Dil modeli bütün bu verileri birlikte yorumlar: "Bu hafta sulama yap, şu gün gübre verme çünkü sağanak bekleniyor" gibi **tarihli, gerekçeli ve güven puanlı** kararlar üretir (yapılandırılmış JSON çıktı) | **Yapay zekâ ajanı** (Groq, openai/gpt-oss-120b) |
| **Denetle** | Güvenlik katmanı: model FAO sınırlarını, azot üst sınırını ve tahmin penceresini aşamaz; mevsim dışı ya da hava verisine aykırı kararlar (ör. sıcaklık düşükken "sıcak stresi") ayıklanır; her düzeltme kayda geçer | Kural katmanı |
| **Uygula** | 3 otonomi seviyesi: Öneri / Onaylı otonom / Tam otonom (güveni yeterli kararlar otomatik uygulanır) | Çiftçi seçer |

**Yapay zekânın güvenilir olması için yaptıklarımız**

- **Sayı uydurmuyor:** Sulama ve gübre miktarları bilimsel formüllerle hesaplanır; model bu sayıları yorumlar, kendisi üretmez.
- **Sayı denetimi:** Sohbet cevabındaki her sayı, modele gönderilen uygulama verisiyle otomatik karşılaştırılır. Cevabın altında "✓ 5/5 sayı veriyle eşleşti" ya da "⚠ … uygulama verisinde yok" rozeti görünür (`src/modules/numberCheck.ts`).
- **Şeffaflık:** Her cevapta kullanılan model, süre, modele gönderilen veri alanları ve "Kullanılan Veriler ve Analiz Gerekçesi" bölümü vardır. Karar izi (trace) hangi verinin hangi kararı doğurduğunu gösterir.
- **Açıklanabilirlik:** Çiftçi kararın nedenini sorabilir ("Neden bu hafta gübre yok?"); cevap ekrandaki gerçek verilere dayanır.
- **Eksik veriyi söyler:** Uygulamada olmayan bilgi (toprak analizi, fiyat) "eksik veri" olarak modele bildirilir; model bunları uydurmaması için yönlendirilir.
- **Çevrimdışı da çalışır:** Yapay zekâ bağlantısı yoksa kararlar ve yetiştirme planı aynı veriden kurallarla hazırlanır; harita ve analizler etkilenmez.

**Yapay zekâ özellikleri:** otonom karar döngüsü · ekrandaki verileri bilen sohbet danışmanı · il/ilçe ve ürüne özel 8 aşamalı yetiştirme planı (tohumdan satışa) · cevaplarda sayı doğrulama ve karar izi.

## 4. Yarattığı etki

Aşağıdaki sayılar uygulamanın gerçek veriyle ürettiği **tahminlerdir** (NASA POWER, TÜİK, FAO); tarla ölçümü değildir.

| Örnek | Sonuç |
|---|---|
| **Konya, şeker pancarı** (Konya Türkiye üretiminin %32'si) | Net sulama ihtiyacı 580 m³/da. Salma 1.160 m³/da su kullanırken yer altı damla 611 m³/da kullanıyor: **dekar başına ~549 m³, %47 su tasarrufu**, tahmini verim 3.939 → 5.411 kg/da. |
| **Van, yonca → fiğ** | Ürün değişimiyle **%61 su tasarrufu**; yağmurlama sulamayla dekar başına 542 m³ ek tasarruf. |
| **Adana › Kozan** | İl merkezinden farklı ilçe iklimi; önümüzdeki 16 günde beklenen yağış, son 10 yılın aynı dönem normalinin %46'sı; son 3 yıl 10 yıllık ortalamadan %17 daha kurak. Kuraklık riski "Kritik": çiftçi bunu ekimden önce görür. |
| **Türkiye, 2050** | Kritik kuraklıktaki il sayısı 21'den 35'e çıkıyor (Antalya, Balıkesir, Aksaray, Bitlis…). Sistem bu illerde dayanıklı ürünleri bugünden önerir. |

**Ölçeklenince:** Türkiye'de milyonlarca dekar tarla salma yöntemiyle sulanıyor. Yalnızca salmadan damlaya geçen her 1.000 dekar, yukarıdaki Konya örneğine göre bir sezonda **yaklaşık 550.000 m³** su tasarrufu demektir.

**Kimler kullanır?**
- **Çiftçi:** ilçesine özel sulama, gübre, ilaçlama zamanı ve ürün seçimi.
- **Kooperatif ve ziraat mühendisi:** bölgedeki ürünleri karşılaştırma, 2050 riskine göre ekim planı.
- **İl tarım müdürlüğü ve karar vericiler:** Türkiye haritasında su açığı ve kuraklık riski en yüksek iller, ithalat açığı olan ürünlerin yetişebileceği yerler.

<p align="center"><img src="docs/screenshots/02-ilce-gecmis.png" alt="İlçe düzeyinde 10 yıllık iklim geçmişi" width="900"></p>
<p align="center"><i>Adana › Kozan: ilçenin son 10 yılı (NASA POWER) bugünkü tahminle karşılaştırılıyor; ilde en çok üretilen 4 ürün (TÜİK).</i></p>

<p align="center"><img src="docs/screenshots/04-risk.png" alt="Risk kartı" width="900"></p>
<p align="center"><i>Van: risk kartı (tarımsal işlemler, bitki sağlığı, diğer riskler) ve gelecek senaryosu. Verisi olmayan risk "Değerlendirilemedi/Uygulanmaz" olarak gösterilir, puan uydurulmaz.</i></p>

## 5. 3 dakikalık demo

Uygulamada üst çubuktaki 🎬 düğmesi **8 adımlı jüri rehberini** açar:

1. **Problem:** Türkiye su dengesi haritası
2. **2050:** aynı harita 2050 iklimiyle
3. **Van ve canlı veri:** anlık hava, iklim, TÜİK üretimi
4. **Yapay zekâ karşılaştırma ve risk**
5. **İlçe ve 10 yıl:** Adana › Kozan
6. **Gelecek senaryosu:** +2 °C, %25 daha az yağış
7. **Sürdürülebilirlik etkisi:** su tasarrufu göstergeleri
8. **Doğrulanmış yapay zekâ:** sayı denetim rozetli sohbet

## 6. Kurulum ve çalıştırma

**Hazır uygulama (Windows):** `AGRONOVA-Kurulum-1.0.0.exe` (kurulum sihirbazı) veya `AGRONOVA-1.0.0-tasinabilir.exe` (kurulumsuz). Uygulama imzasız olduğu için SmartScreen uyarısında "Ek bilgi → Yine de çalıştır" seçilmelidir.

**Kaynaktan:**

```bash
npm install
npm run app        # masaüstü penceresinde çalıştır
npm run dev        # tarayıcıda geliştirme: http://localhost:5173
npm test           # 225 birim, tutarlılık ve bileşen testi
npm run test:e2e   # gerçek uygulamada uçtan uca arayüz testi
npm run dist:win   # release/ klasörüne Windows kurulum dosyası ve taşınabilir exe
```

**Yapay zekâ anahtarı:** Ücretsiz Groq anahtarı (https://console.groq.com/keys) uygulamada ⚙️ Ayarlar › Yapay zekâ bağlantısı'na bir kez girilir. Anahtar Windows şifrelemesiyle (DPAPI) kullanıcı klasöründe saklanır; kaynak koda, loglara, exe'ye ve GitHub'a girmez. Anahtar girilmezse uygulama kural tabanlı modda tam çalışır.

## 7. Gerçek veri kaynakları

Gerçek ve senaryo verisi arayüzde her yerde ayrı etiketlenir. Veri yoksa değer uydurulmaz, "Veri yok" yazılır.

| Veri | Kaynak |
|---|---|
| İl bazında bitkisel üretim (204 ürün) | [TÜİK](https://biruni.tuik.gov.tr/medas/) Bitkisel Üretim İstatistikleri, 2023–2024 |
| Kendine yeterlilik ve ithalat | TÜİK Bitkisel Ürün Denge Tabloları, 2023–2024 |
| Anlık hava, 16 günlük tahmin, ET₀, toprak nemi | [Open-Meteo](https://open-meteo.com/) (canlı) |
| İl ve 973 ilçe için 10 yıllık iklim geçmişi (2016–2025) | [NASA POWER](https://power.larc.nasa.gov/) (uygulamayla gelir) |
| 2050 iklim projeksiyonu | [Dünya Bankası İklim Portalı](https://climateknowledgeportal.worldbank.org/), CMIP6 çok-model medyanı, SSP2-4.5, 2040–2059 |
| Toprak (kil, kum, organik karbon) | [ISRIC SoilGrids](https://soilgrids.org/) (canlı) |
| İl ve ilçe sınırları | [geoBoundaries](https://www.geoboundaries.org/) ADM1 / ADM2 (OpenStreetMap) |
| Uydu altlığı | NASA Blue Marble (kamu malı, çevrimdışı); isteğe bağlı Esri World Imagery |
| Bitki katsayıları, su–verim ilişkisi | FAO-56, FAO-33, FAO ECOCROP |
| Ekim takvimi | Tarım ve Orman Bakanlığı / TAGEM rehberleri (3 kış tipi) |

İklim geçmişi, sınırlar ve uydu altlığı uygulamayla birlikte gelir: internet yokken de harita ve analizler çalışır.

## 8. Teknik mimari

- **Masaüstü:** Electron (sandbox, contextBridge, katı CSP, `app://` protokolü). Groq çağrıları arka plandaki ana süreçten yapılır; arayüz API anahtarını hiç görmez.
- **Arayüz:** React 19, TypeScript, Vite, Leaflet.
- **Karar modülleri** (`src/modules/`): arayüzden bağımsız saf fonksiyonlar. Bütün eşikler tek dosyada: `src/config/agriRules.ts`.

| Modül | Görevi |
|---|---|
| `cropComparisonService` | 2-3 ürünü su, iklim dayanıklılığı, koşullar ve ekim dönemine göre 0-100 puanlar |
| `waterDroughtService` | Kuraklık riski (UNEP indeksi), su dengesi, az su isteyen alternatifler |
| `irrigationAnalysisService` | 5 sulama yöntemi: su tüketimi, tasarruf, FAO-33 verim |
| `agriRiskService`, `riskCatalogService` | Don, sıcak, sağanak, kuraklık + 11 ek risk; 48 saatlik işlem pencereleri |
| `historyService` | 10 yıllık geçmiş: tahmin normale göre, aylık don/sıcak/yağış sıklıkları, eğilim |
| `climateScenarioService` | Bugün / 2050 / şiddetli kuraklık senaryoları |
| `aiAdvisorService`, `ai/agent.ts` | Yapay zekâ bağlamı, otonom ajan, güvenlik denetimi, karar izi |
| `numberCheck` | Yapay zekâ cevabındaki sayıların veriyle doğrulanması |

- **Testler:** 225 Vitest testi (4 katman: birim, veri tutarlılığı, bileşen, yapay zekâ ajanı) + Electron üzerinde uçtan uca arayüz testi. Her push'ta GitHub Actions'ta lint, test ve build çalışır.
- **Güvenlik:** API anahtarı kaynak kodda, loglarda ve exe'de yok; `.env` git dışında. Groq ücretsiz planı için önbellek, istek birleştirme ve 429 bekleme süresine uyum.

## Takım

**Takım Trinova**

- Nazlıcan Kirman
- Şeyhmus Sümer
- Mert Can Albuzlu

## 9. Sınırlamalar ve yol haritası

**Sınırlamalar (dürüst değerlendirme):**
- Verim tahmini Türkiye ortalama verimine ve FAO-33 formülüne dayanır; il bazında kalibre edilmemiştir.
- İklim uygunluğu yıllık normallerden basitleştirilmiş bir modeldir (ECOCROP yaklaşımı).
- İlçe iklimi ilçe merkezinin koordinatından alınır; tarla ölçeğinde değildir.
- 2050 senaryosu bir projeksiyondur, kesin tahmin değildir.

**Yol haritası:**
- Tarla düzeyinde konum ve parsel sınırı (TKGM)
- IoT toprak nemi sensörleri ve akıllı vana entegrasyonu (gerçek "uygula" adımı)
- Uydu NDVI ile bitki sağlığı takibi
- SMS ve WhatsApp ile çiftçiye uyarı
- Kooperatif ve il tarım müdürlüğü panosu
- İl bazında TÜİK verim verisiyle kalibrasyon

---

<sub>Uygulamanın kullanıcı veri klasörü geriye dönük uyumluluk için eski adla kalır: `%APPDATA%\AGRI BRAIN`. İklim verisini yeniden üretme, kod imzalama ve Groq ayrıntıları için `scripts/` klasörüne ve `electron/groq.cjs` dosyasına bakın.</sub>
