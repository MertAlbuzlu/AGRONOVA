# 🧠 AGRI BRAIN: Otonom Tarım Karar Sistemi

**Yapay zekâ ile sürdürülebilir bir gelecek:** Türkiye'nin 81 ili için canlı iklim haritası ve çiftçi adına sulama, gübre, verim ve 2050 iklim uyumu kararları veren otonom yapay zekâ sistemi.

## Problem

- Türkiye'de tarım, kullanılan suyun en büyük payını tüketiyor ve bu suyun büyük kısmı salma (vahşi) sulamayla boşa gidiyor.
- Kuraklık ve sıcak hava dalgaları her yıl artıyor. 2050 projeksiyonlarına göre birçok ilde bugün yetişen ürünler zorlanacak.
- Çiftçinin elinde "ne zaman, ne kadar sulamalıyım, hangi ürünü ekmeliyim" sorularına veriye dayalı cevap veren bir araç yok.

## Çözüm

1. **Canlı Türkiye ısı haritası:** 81 ilin anlık sıcaklık, hissedilen sıcaklık ve nem verisi, su dengesi (yağış − buharlaşma) ve 2050'ye kadar beklenen ısınma katmanları.
2. **İklime uygun ürünler:** Her il için 16 ürünün bugünkü ve 2050'deki iklim uygunluğu.
3. **AGRI BRAIN otonom karar döngüsü:**

| Adım | Ne yapar |
|---|---|
| **Algıla** | Open-Meteo'dan canlı hava, 16 günlük tahmin, ET₀ ve toprak nemi; ISRIC SoilGrids'ten toprak yapısı |
| **Hesapla** | FAO-56 kök bölgesi su dengesi (sulama zamanı ve miktarı), FAO-33 verim tahmini, azot dengesi |
| **Karar ver** | Claude (yapay zekâ ajanı) tüm verileri birlikte yorumlar, tarihli, gerekçeli ve güven puanlı kararlar üretir |
| **Denetle** | Güvenlik kuralları: Yapay zekâ FAO sınırlarını, azot üst sınırını ve tahmin penceresini aşamaz, aşarsa düzeltilir ve kayda geçer |
| **Uygula** | 3 otonomi seviyesi: Öneri / Onaylı otonom / Tam otonom (güven ≥ %60 olan kararlar otomatik uygulanır) |

Çiftçi kararların gerekçesini sohbetle sorabilir ("Neden bu hafta gübre yok?").

**Yapay zekâ sayı uydurmuyor:** Sulama ve gübre miktarları bilimsel standartlarla (FAO-56, FAO-33) hesaplanır. Yapay zekâ bu sayıları hava, toprak, ısı stresi ve 2050 iklimiyle birlikte yorumlayıp karar verir. Güvenlik katmanı da sınırların dışına çıkmasını engeller.

## Gerçek veri kaynakları

| Veri | Kaynak | Nasıl |
|---|---|---|
| Anlık hava (81 il), 16 günlük tahmin, ET₀, toprak nemi | [Open-Meteo Forecast API](https://open-meteo.com/) | Canlı, tarayıcıdan |
| İklim normalleri 2022–2025 (günlük sıcaklık, yağış; ET₀ FAO-56 Hargreaves ile) | [NASA POWER](https://power.larc.nasa.gov/) | `npm run data` ile üretilir |
| 2050 iklim projeksiyonu | [Dünya Bankası İklim Portalı](https://climateknowledgeportal.worldbank.org/) CMIP6 çok-model medyanı, SSP2-4.5, 2040–2059 ile 1995–2014 arasındaki aylık fark (delta yöntemi) | `npm run data` ile üretilir |
| Toprak: kil, kum, organik karbon | [ISRIC SoilGrids](https://soilgrids.org/) | Canlı (veri yoksa varsayılan tınlı toprak) |
| İl sınırları | [geoBoundaries](https://www.geoboundaries.org/) (OSM, CC BY-SA 2.0) | Tek seferlik |
| Bitki katsayıları, su–verim ilişkisi | FAO-56, FAO-33, FAO ECOCROP | `src/data/crops.ts` |

Bir servis cevap vermezse son başarılı veri kullanılır ve arayüzde "Önbellek" yazar.

## Windows masaüstü uygulaması

AGRI BRAIN, Electron ile paketlenmiş bir Windows uygulamasıdır:

- `AGRI BRAIN Setup 1.0.0.exe`: kurulum sihirbazı. Masaüstü ve Başlat menüsü kısayolu oluşturur.
- `AGRI-BRAIN-1.0.0-tasinabilir.exe`: kurulum gerektirmez, çift tıklayınca açılır.

Uygulama imzasız olduğu için Windows SmartScreen ilk açılışta uyarı verebilir. "Ek bilgi" ve ardından "Yine de çalıştır" seçilmelidir.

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

Yapay zekâ modu için uygulamada **⚙️ Ayarlar** menüsünden bir Claude API anahtarı girin ([console.anthropic.com](https://console.anthropic.com)). Anahtar sadece tarayıcı sekmesinde tutulur, repoya konmaz. Anahtar girilmezse sistem aynı karar biçimini üreten **kural tabanlı motorla** çalışır.

## Mimari

```
src/
  data/crops.ts        16 ürün: FAO-56 Kc, evre süreleri, FAO-33 Ky, iklim aralıkları
  engine/engine.ts     Uygunluk, büyüme evresi, su dengesi, verim, gübre (saf fonksiyonlar)
  engine/engine.test.ts
  services/live.ts     Open-Meteo, SoilGrids, önbellek
  ai/agent.ts          Otonom döngü: Claude kararı, kural tabanlı yedek, güvenlik denetimi
  components/          Harita (Leaflet), il paneli, grafik, ayarlar
electron/main.cjs        Masaüstü penceresi, app:// protokolü, güvenlik politikası (CSP)
scripts/prepare-data.mjs  Gerçek veriden il ve iklim veri setini üretir
```

Teknolojiler: Electron (Windows masaüstü), React, TypeScript, Vite, Leaflet, Anthropic SDK (Claude Opus 5.5, yapılandırılmış çıktı), Vitest.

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
- İl düzeyinde tek bir nokta (il merkezinin coğrafi orta noktası) kullanılır, tarla düzeyinde değildir.
