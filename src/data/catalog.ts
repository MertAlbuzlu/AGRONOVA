// Planting catalogue: which crop can be sown / planted in which month, per winter regime.
// Windows follow the general Turkish field calendar used in Tarım ve Orman Bakanlığı / TAGEM
// grower guides (kışlık hububat sonbaharda, yazlık ürünler ilkbaharda, fidan dikimi kış dinlenmesinde).
// shortcut: three winter regimes instead of district-level calendars; confirm locally with İl Tarım Müdürlüğü.
// tuik: production codes in public/data/agri.json; balance: self-sufficiency/import code (TÜİK denge tabloları).

export type Regime = "ılıman" | "orta" | "sert";
export type Method = "tohum" | "fide" | "fidan" | "yumru/soğan";
export type Group = "tarla" | "baklagil" | "yağlı tohum" | "sebze" | "meyve" | "sert kabuklu" | "yem";

export interface CatalogCrop {
  key: string;
  name: string;
  icon: string;
  group: Group;
  method: Method;
  tuik: string[];
  balance?: string;
  windows: Record<Regime, number[]>; // months 1-12
  absMinTol: number; // lowest winter temperature the crop survives where it overwinters (°C)
  gddMin: number; // base-10 degree days per year it needs to mature
  engineId?: string; // crop id in data/crops.ts (FAO irrigation / yield model)
  note?: string;
}

const W = (ılıman: number[], orta: number[], sert: number[]) => ({ ılıman, orta, sert });

export const CATALOG: CatalogCrop[] = [
  // Tahıllar
  { key: "bugday", name: "Buğday", icon: "🌾", group: "tarla", method: "tohum", tuik: ["01.11.11.00.00.", "01.11.12.00.00."], balance: "01.11.1.", windows: W([11, 12, 1], [10, 11], [9, 10, 4]), absMinTol: -25, gddMin: 500, engineId: "wheat", note: "Kışlık ekim; sert kışlı yerlerde yazlık ekim nisanda" },
  { key: "arpa", name: "Arpa", icon: "🌾", group: "tarla", method: "tohum", tuik: ["01.11.31.00.01.", "01.11.31.00.02."], balance: "01.11.31.00.", windows: W([11, 12, 1], [10, 11], [9, 10, 4]), absMinTol: -25, gddMin: 400, engineId: "barley" },
  { key: "yulaf", name: "Yulaf", icon: "🌾", group: "tarla", method: "tohum", tuik: ["01.11.33.00.00."], balance: "01.11.33.00.00.", windows: W([11, 12], [10, 3], [4]), absMinTol: -15, gddMin: 400 },
  { key: "misir", name: "Mısır (dane)", icon: "🌽", group: "tarla", method: "tohum", tuik: ["01.11.20.00.00."], balance: "01.11.20.00.00.", windows: W([3, 4, 6], [4, 5], [5]), absMinTol: -60, gddMin: 1400, engineId: "maize", note: "Ilıman bölgede buğday hasadından sonra ikinci ürün (haziran)" },
  { key: "celtik", name: "Çeltik (pirinç)", icon: "🍚", group: "tarla", method: "tohum", tuik: ["01.12.10.00.00."], balance: "10.61.12.", windows: W([4, 5], [5], []), absMinTol: -60, gddMin: 1900, note: "Bol su ister; yalnızca sulama altyapısı olan ovalarda" },
  // Yağlı tohumlar
  { key: "aycicegi", name: "Ayçiçeği", icon: "🌻", group: "yağlı tohum", method: "tohum", tuik: ["01.11.95.00.01.", "01.11.95.00.02."], balance: "01.11.95.00.", windows: W([3, 4], [4, 5], [5]), absMinTol: -60, gddMin: 1100, engineId: "sunflower" },
  { key: "soya", name: "Soya", icon: "🫘", group: "yağlı tohum", method: "tohum", tuik: ["01.11.81.00.00."], balance: "01.11.81.00.00.", windows: W([4, 5, 6], [5], []), absMinTol: -60, gddMin: 1300, note: "Ilıman bölgede ikinci ürün olarak haziranda ekilebilir" },
  { key: "kanola", name: "Kanola (kolza)", icon: "🌼", group: "yağlı tohum", method: "tohum", tuik: ["01.11.93.00.00."], balance: "01.11.93.00.00.", windows: W([9, 10], [9], []), absMinTol: -15, gddMin: 600 },
  { key: "aspir", name: "Aspir", icon: "🌼", group: "yağlı tohum", method: "tohum", tuik: ["01.11.99.00.03."], windows: W([11, 12, 2], [3, 4], [4]), absMinTol: -12, gddMin: 900, note: "Kuraklığa dayanıklı yağ bitkisi" },
  { key: "pamuk", name: "Pamuk", icon: "☁️", group: "tarla", method: "tohum", tuik: ["01.16.11.00.01."], balance: "01.11.84.00.00.", windows: W([4, 5], [5], []), absMinTol: -60, gddMin: 2000, engineId: "cotton" },
  // Baklagiller
  { key: "kmercimek", name: "Kırmızı mercimek", icon: "🟠", group: "baklagil", method: "tohum", tuik: ["01.11.74.00.01."], balance: "01.11.74.00.01.", windows: W([11, 12], [11, 12, 3], [3, 4]), absMinTol: -15, gddMin: 600, engineId: "lentil", note: "Güneydoğu'da kışlık ekim kasım-aralık" },
  { key: "ymercimek", name: "Yeşil mercimek", icon: "🟢", group: "baklagil", method: "tohum", tuik: ["01.11.74.00.02."], balance: "01.11.74.00.02.", windows: W([11, 12], [3, 4], [4]), absMinTol: -15, gddMin: 600 },
  { key: "nohut", name: "Nohut", icon: "🫘", group: "baklagil", method: "tohum", tuik: ["01.11.73.00.00."], balance: "01.11.73.00.00.", windows: W([12, 1, 2], [3, 4], [4]), absMinTol: -8, gddMin: 800, engineId: "chickpea", note: "Ilıman kışlı yerlerde kışlık ekim verimi artırır" },
  { key: "fasulye", name: "Kuru fasulye", icon: "🫘", group: "baklagil", method: "tohum", tuik: ["01.11.71.00."], balance: "01.11.71.00.", windows: W([4, 5], [5], [5, 6]), absMinTol: -60, gddMin: 900 },
  { key: "bakla", name: "Bakla", icon: "🫛", group: "baklagil", method: "tohum", tuik: ["01.11.69.00.02.", "01.11.72.00.00."], balance: "01.11.69.00.02.", windows: W([10, 11, 12], [3], [4]), absMinTol: -10, gddMin: 500 },
  // Endüstri / yumru
  { key: "sekerpancari", name: "Şeker pancarı", icon: "🟣", group: "tarla", method: "tohum", tuik: ["01.13.71.00.00."], balance: "01.13.71.00.00.", windows: W([3], [3, 4], [4, 5]), absMinTol: -60, gddMin: 1000, engineId: "sugarbeet" },
  { key: "patates", name: "Patates", icon: "🥔", group: "sebze", method: "yumru/soğan", tuik: ["01.13.51.00.00."], balance: "01.13.51.", windows: W([1, 2, 8], [3, 4], [4, 5]), absMinTol: -60, gddMin: 700, engineId: "potato", note: "Ilıman kıyıda erkenci (ocak-şubat) ve güzlük (ağustos) ekim" },
  // Sebzeler
  { key: "domates", name: "Domates", icon: "🍅", group: "sebze", method: "fide", tuik: ["01.13.34.00.01.", "01.13.34.00.02."], balance: "01.13.34.00.", windows: W([3, 4, 8], [5], [5, 6]), absMinTol: -60, gddMin: 1300, engineId: "tomato" },
  { key: "biber", name: "Biber", icon: "🌶️", group: "sebze", method: "fide", tuik: ["01.13.31.00.01.", "01.13.31.00.02.", "01.13.31.00.03.", "01.13.31.00.04."], balance: "01.13.31.00.", windows: W([4], [5], [6]), absMinTol: -60, gddMin: 1400 },
  { key: "karpuz", name: "Karpuz", icon: "🍉", group: "sebze", method: "fide", tuik: ["01.13.21.00.00."], balance: "01.13.21.00.00.", windows: W([4], [5], []), absMinTol: -60, gddMin: 1500 },
  { key: "sogan", name: "Kuru soğan", icon: "🧅", group: "sebze", method: "yumru/soğan", tuik: ["01.13.43.00.02."], balance: "01.13.43.00.02.", windows: W([11, 12, 2, 3], [3, 4], [4]), absMinTol: -20, gddMin: 600, note: "Ilıman bölgede kışlık arpacık/fide dikimi" },
  { key: "sarimsak", name: "Sarımsak", icon: "🧄", group: "sebze", method: "yumru/soğan", tuik: ["01.13.42.00.01.", "01.13.42.00.02."], balance: "01.13.42.00.02.", windows: W([10, 11, 12], [10, 11], [10, 3]), absMinTol: -25, gddMin: 500 },
  { key: "ispanak", name: "Ispanak", icon: "🥬", group: "sebze", method: "tohum", tuik: ["01.13.16.00.00."], balance: "01.13.16.00.00.", windows: W([9, 10, 11, 12, 1, 2], [9, 10, 3], [4, 8]), absMinTol: -15, gddMin: 200 },
  { key: "marul", name: "Marul", icon: "🥬", group: "sebze", method: "fide", tuik: ["01.13.14.00.01.", "01.13.14.00.02.", "01.13.14.00.03."], balance: "01.13.14.00.", windows: W([9, 10, 11, 12, 1, 2], [3, 4, 8, 9], [5, 7]), absMinTol: -8, gddMin: 200 },
  { key: "lahana", name: "Lahana", icon: "🥬", group: "sebze", method: "fide", tuik: ["01.13.12.00.01.", "01.13.12.00.02.", "01.13.12.00.03."], balance: "01.13.12.00.", windows: W([8, 9, 10], [6, 7], [5, 6]), absMinTol: -15, gddMin: 400 },
  { key: "havuc", name: "Havuç", icon: "🥕", group: "sebze", method: "tohum", tuik: ["01.13.41.00.01."], balance: "01.13.41.00.01.", windows: W([8, 9, 10, 2, 3], [3, 4, 7, 8], [5]), absMinTol: -10, gddMin: 400 },
  { key: "bezelye", name: "Bezelye", icon: "🫛", group: "sebze", method: "tohum", tuik: ["01.11.62.00.00."], balance: "01.11.62.00.00.", windows: W([10, 11, 12, 1, 2], [3], [4]), absMinTol: -10, gddMin: 400 },
  { key: "cilek", name: "Çilek", icon: "🍓", group: "meyve", method: "fide", tuik: ["01.25.13.00.00."], balance: "01.25.13.00.00.", windows: W([8, 9, 10], [8, 9, 3, 4], [4]), absMinTol: -20, gddMin: 500 },
  // Meyve ve sert kabuklular (fidan dikimi kış dinlenmesinde, toprak donmamışken)
  { key: "findik", name: "Fındık", icon: "🌰", group: "sert kabuklu", method: "fidan", tuik: ["01.25.33.00.00."], balance: "01.25.33.00.00.", windows: W([11, 12, 1, 2, 3], [11, 3], []), absMinTol: -15, gddMin: 900, engineId: "hazelnut", note: "Türkiye dünya üretiminin lideri; yeni bahçe için kota ve izin kurallarına bakılmalı" },
  { key: "ceviz", name: "Ceviz", icon: "🌰", group: "sert kabuklu", method: "fidan", tuik: ["01.25.35.00.00."], balance: "01.25.35.00.00.", windows: W([11, 12, 1, 2], [11, 3], [3, 4]), absMinTol: -22, gddMin: 900 },
  { key: "badem", name: "Badem", icon: "🌰", group: "sert kabuklu", method: "fidan", tuik: ["01.25.31.00.00."], balance: "01.25.31.00.00.", windows: W([11, 12, 1, 2], [11, 3], []), absMinTol: -15, gddMin: 1200, note: "Erken çiçeklendiği için ilkbahar donu olmayan yamaçlar seçilmeli" },
  { key: "antepfistigi", name: "Antep fıstığı", icon: "🥜", group: "sert kabuklu", method: "fidan", tuik: ["01.25.34.00.00."], balance: "01.25.34.00.", windows: W([11, 12, 1, 2], [11, 3], []), absMinTol: -15, gddMin: 1900, engineId: "pistachio" },
  { key: "zeytin", name: "Zeytin", icon: "🫒", group: "meyve", method: "fidan", tuik: ["01.26.11.00.00.", "01.26.12.00.00."], windows: W([11, 12, 1, 2, 3], [3, 4], []), absMinTol: -8, gddMin: 1500, engineId: "olive" },
  { key: "elma", name: "Elma", icon: "🍎", group: "meyve", method: "fidan", tuik: ["01.24.10.00.01.", "01.24.10.00.02.", "01.24.10.00.03.", "01.24.10.00.04.", "01.24.10.00.99."], balance: "01.24.10.00.", windows: W([11, 12, 1, 2], [11, 3], [3, 4]), absMinTol: -30, gddMin: 800, engineId: "apple" },
  { key: "kayisi", name: "Kayısı", icon: "🍑", group: "meyve", method: "fidan", tuik: ["01.24.23.00.01."], balance: "01.24.23.00.01.", windows: W([11, 12, 1, 2], [11, 3], [3, 4]), absMinTol: -25, gddMin: 1100 },
  { key: "kiraz", name: "Kiraz", icon: "🍒", group: "meyve", method: "fidan", tuik: ["01.24.24.00.01."], balance: "01.24.24.00.01.", windows: W([11, 12, 1, 2], [11, 3], [3, 4]), absMinTol: -25, gddMin: 900 },
  { key: "uzum", name: "Üzüm", icon: "🍇", group: "meyve", method: "fidan", tuik: ["01.21.11.01.01.", "01.21.11.01.02.", "01.21.12.01.01.", "01.21.12.02.01.", "01.21.12.02.02."], balance: "01.21.1.", windows: W([11, 12, 1, 2], [11, 3], [3, 4]), absMinTol: -18, gddMin: 1300, engineId: "grape" },
  { key: "nar", name: "Nar", icon: "🍎", group: "meyve", method: "fidan", tuik: ["01.25.90.00.03."], balance: "01.25.90.00.03.", windows: W([11, 12, 1, 2], [3], []), absMinTol: -12, gddMin: 1600 },
  { key: "narenciye", name: "Narenciye", icon: "🍊", group: "meyve", method: "fidan", tuik: ["01.23.13.00.01.", "01.23.13.00.02.", "01.23.13.00.99.", "01.23.14.02.01.", "01.23.14.02.02.", "01.23.14.02.03.", "01.23.14.02.99.", "01.23.12.00.00."], balance: "01.23.1.", windows: W([3, 4], [], []), absMinTol: -3, gddMin: 2000, note: "Don riski geçtikten sonra ilkbaharda dikilir" },
  { key: "muz", name: "Muz", icon: "🍌", group: "meyve", method: "fidan", tuik: ["01.22.12.00.00."], balance: "01.22.12.00.00.", windows: W([3, 4, 5], [], []), absMinTol: 2, gddMin: 2500, note: "Örtüaltı; yalnızca Akdeniz kıyı şeridi" },
  { key: "cay", name: "Çay", icon: "🍵", group: "meyve", method: "fidan", tuik: ["01.27.12.00.00."], balance: "01.27.12.00.00.", windows: W([11, 12, 3], [11, 3], []), absMinTol: -12, gddMin: 900, engineId: "tea", note: "Yalnızca asidik ve bol yağışlı Doğu Karadeniz toprakları" },
  // Yem bitkileri (hayvancılık girdisi, mısır/soya ithalatını dolaylı azaltır)
  { key: "yonca", name: "Yonca", icon: "🌿", group: "yem", method: "tohum", tuik: ["01.19.10.12.00."], windows: W([9, 10, 3], [3, 4, 8, 9], [4, 5]), absMinTol: -30, gddMin: 600 },
  { key: "fig", name: "Fiğ", icon: "🌿", group: "yem", method: "tohum", tuik: ["01.19.10.10.01.", "01.19.10.10.02.", "01.19.10.10.03."], windows: W([10, 11], [10, 3], [4]), absMinTol: -15, gddMin: 400 },
];
