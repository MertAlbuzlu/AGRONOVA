// The jury demo: its eight steps (named, in order) and the cards it scrolls to.

export type DemoStepId = "problem" | "y2050" | "van" | "karsilastirma" | "ilce" | "senaryo" | "etki" | "ai";
export interface DemoStep { id: DemoStepId; title: string; text: string }

export const DEMO_STEPS: readonly DemoStep[] = [
  { id: "problem", title: "Problem", text: "İklim değişikliği, su kıtlığı ve yanlış ürün seçimi: Türkiye'nin büyük bölümünde yıllık buharlaşma yağıştan fazla (haritada kahverengi alanlar, NASA POWER 2016–2025)." },
  { id: "y2050", title: "2050", text: "Aynı harita 2050 iklimiyle (CMIP6 SSP2-4.5): kritik kuraklıktaki il sayısı artıyor. Üstteki Bugün / 2050 düğmesiyle karşılaştırın." },
  { id: "van", title: "Van & canlı veri", text: "Van seçildi: Open-Meteo'dan anlık sıcaklık, nem ve rüzgâr; NASA POWER'dan iklim; TÜİK'ten il üretimi." },
  { id: "karsilastirma", title: "AI karşılaştırma & risk", text: "Arpa, Buğday ve Şeker pancarı su ihtiyacı, iklim dayanıklılığı, bölge koşulları ve ekim dönemine göre karşılaştırılıyor; ürüne özel riskler kontrol ediliyor." },
  { id: "ilce", title: "İlçe & 10 yıl", text: "Adana › Kozan: il merkezi kritik kurakken ilçe farklı. Son 10 yılın ölçümü bugünle karşılaştırılıyor: 16 günlük tahmin normale göre, bu ayın don günü oranı." },
  { id: "senaryo", title: "Gelecek senaryosu", text: "+2 °C sıcaklık ve %25 daha az yağış: hangi ürünler risk altına giriyor, hangileri dayanıklı kalıyor?" },
  { id: "etki", title: "Sürdürülebilirlik etkisi", text: "Daha az su isteyen alternatife geçişin tahmini su tasarrufu, iklim dayanıklılığı ve sulama yöntemiyle kazanılan su (m³/dekar) üstteki göstergelerde." },
  { id: "ai", title: "Doğrulanmış AI", text: "Yapay zekâya sorun (ör. \"Bu ay don olasılığı nedir?\"): cevabın altında model, süre, gönderilen veri ve ✓ rozeti var; cevaptaki sayılar uygulama verisiyle otomatik karşılaştırılır." },
];

/** Element ids of the cards the demo scrolls to; the cards use these constants for their id, so the two cannot drift apart. */
export const DEMO_TARGET = { history: "gecmis", scenario: "senaryo", water: "su" } as const;
export type DemoTarget = (typeof DEMO_TARGET)[keyof typeof DEMO_TARGET];

/** Delayed scrolls to demo cards (the card appears only after the province/tab switch renders), all cancellable at once. */
export function createScrollScheduler(scroll: (target: DemoTarget) => void = (t) => document.getElementById(t)?.scrollIntoView({ behavior: "smooth" })) {
  let pending: ReturnType<typeof setTimeout>[] = [];
  return {
    later(target: DemoTarget, ms: number) { pending.push(setTimeout(() => scroll(target), ms)); },
    cancel() { pending.forEach(clearTimeout); pending = []; },
  };
}
export type ScrollScheduler = ReturnType<typeof createScrollScheduler>;
