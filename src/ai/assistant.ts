// In-app AI assistant: free chat about the map/province, and a step-by-step growing plan for one crop.
// Claude answers from the app's own data; without an API key a rule-based plan is built from the same data.
import { cropById } from "../data/crops";
import { periodLabel } from "../domain/calendar";
import type { ProductSuitability, ProvinceProfile } from "../domain/profile";
import { WATER_LABEL } from "../domain/water";
import { selfSufficiency, type AgriData } from "../engine/planting";
import { MODEL, textOf } from "./agent";
import { createMessage } from "./bridge";

export const STAGES = ["Toprak hazırlığı", "Tohum / fide / fidan", "Ekim / dikim", "Gübreleme", "Sulama", "Bakım ve koruma", "Hasat", "Depolama ve satış"] as const;
export type Stage = (typeof STAGES)[number];
export interface PlanStep { asama: Stage; zaman: string; yapilacaklar: string[]; ipucu: string }
export interface GrowPlan { urun: string; il: string; ozet: string; adimlar: PlanStep[]; dikkat: string[]; kaynak: "yapay zekâ" | "kural tabanlı" }

const fmt = (n: number) => Math.round(n).toLocaleString("tr-TR");

// Facts the plan is built from, shared by Claude and the rule-based fallback.
export function planFacts(data: AgriData, profile: ProvinceProfile, p: ProductSuitability) {
  const ss = selfSufficiency(data, p.crop);
  const engine = p.crop.engineId ? cropById(p.crop.engineId) : null;
  return {
    il: profile.ilId,
    kisTipi: profile.regime,
    urun: p.crop.name,
    yontem: p.crop.method,
    ekimDikim: periodLabel(p.calendar.plantingPeriod),
    hasat: periodLabel(p.calendar.harvestPeriod),
    uygunluk: { durum: p.status === "YESIL" ? "yetişir" : "yetişmez", seviye: p.suitabilityLevel, gerekceler: p.reason },
    ilUretimiTon: Math.round(p.localTon),
    turkiyePayiYuzde: +p.localShare.toFixed(1),
    su: { durum: WATER_LABEL[p.waterBalance.status], ihtiyacMm: p.waterBalance.requirement, etkiliYagisMm: p.waterBalance.effectiveRain, sulamaM3Ha: p.waterBalance.irrigationM3PerHa },
    kendineYeterlilikYuzde: ss?.percent == null ? null : Math.round(ss.percent),
    yillikIthalatTon: ss?.importTon == null ? null : Math.round(ss.importTon),
    azotKgHa: engine ? (engine.legume ? 20 : Math.round(engine.typicalYield * engine.nPerTon)) : null,
    ortalamaVerim: engine ? `${engine.typicalYield} ${engine.yieldUnit}` : null,
    not: p.crop.note ?? null,
  };
}
type Facts = ReturnType<typeof planFacts>;

export function rulePlan(f: Facts): GrowPlan {
  const seed = f.yontem === "fidan" ? "Sertifikalı, virüssüz fidan alın (İl Tarım Müdürlüğü onaylı fidanlık)." : f.yontem === "fide" ? "Sağlıklı, kök yapısı güçlü fide kullanın." : f.yontem === "yumru/soğan" ? "Hastalıksız tohumluk yumru/arpacık kullanın." : "Sertifikalı tohum kullanın; bölgeye uygun çeşit seçin.";
  const water = f.su.sulamaM3Ha > 0
    ? [`Sezonda yaklaşık ${fmt(f.su.sulamaM3Ha)} m³/ha su verin (damla sulama).`, "Sabah erken veya akşam sulayın."]
    : ["Yağış yeterli; kurak haftalarda destek sulaması yapın.", "Su birikmesine karşı drenaj açın."];
  const steps: PlanStep[] = [
    { asama: "Toprak hazırlığı", zaman: `${f.ekimDikim} öncesi`, yapilacaklar: ["Toprak analizi yaptırın (pH, organik madde, azot).", "Toprağı sürün, yabani otları temizleyin.", "Yanmış çiftlik gübresi karıştırın."], ipucu: "Analiz sonucuna göre gübre vermek maliyeti düşürür." },
    { asama: "Tohum / fide / fidan", zaman: `${f.ekimDikim} öncesi`, yapilacaklar: [seed], ipucu: "Devlet desteği için çiftçi kayıt sistemine (ÇKS) kayıt olun." },
    { asama: "Ekim / dikim", zaman: f.ekimDikim, yapilacaklar: [`${f.urun} ${f.kisTipi} kışlı bölgede ${f.ekimDikim} arasında ${f.yontem === "fidan" || f.yontem === "fide" ? "dikilir" : "ekilir"}.`, "Toprak tavda (nemli ama çamur değil) iken çalışın."], ipucu: "Don beklenen günlerden kaçının; AGRI BRAIN 16 günlük tahmini gösterir." },
    { asama: "Gübreleme", zaman: "Ekimde ve gelişme döneminde", yapilacaklar: f.azotKgHa != null ? [`Toplam yaklaşık ${f.azotKgHa} kg/ha azot (N) gerekir; topraktaki azotu düşün.`, "Azotu bölerek verin: ekimde, gelişmede ve çiçeklenme öncesi."] : ["Toprak analizine göre azot, fosfor ve potasyum verin.", "Gübreyi bölerek uygulayın."], ipucu: "Yağmurdan hemen önce gübre vermeyin; yıkanıp gider." },
    { asama: "Sulama", zaman: "Gelişme ve ürün döneminde", yapilacaklar: water, ipucu: `Su dengesi: ${f.su.durum}.` },
    { asama: "Bakım ve koruma", zaman: "Sezon boyunca", yapilacaklar: ["Yabani otla düzenli mücadele edin.", "Hastalık ve zararlıları haftada bir kontrol edin.", "Nem yüksekse mantar hastalıklarına karşı dikkatli olun."], ipucu: "İlaçlamayı İl Tarım Müdürlüğü uyarılarına göre yapın." },
    { asama: "Hasat", zaman: f.hasat, yapilacaklar: [`Hasat zamanı: ${f.hasat}.`, "Ürünü olgunluğunda, kuru havada toplayın."], ipucu: f.ortalamaVerim ? `Türkiye ortalama verimi: ${f.ortalamaVerim}.` : "Erken veya geç hasat kaliteyi düşürür." },
    { asama: "Depolama ve satış", zaman: `${f.hasat} sonrası`, yapilacaklar: ["Serin, kuru ve havadar yerde depolayın.", f.kendineYeterlilikYuzde != null && f.kendineYeterlilikYuzde < 100 ? `Türkiye ihtiyacının %${f.kendineYeterlilikYuzde}'ini üretiyor; iç pazarda talep var.` : "Kooperatif veya lisanslı depo üzerinden satışı değerlendirin."], ipucu: "Toplu satış için üretici birliklerine katılın." },
  ];
  const dikkat = [...(f.uygunluk.durum === "yetişmez" ? [`Bu ilde ${f.urun} için iklim uygun değil: ${f.uygunluk.gerekceler[0]}`] : []), ...(f.not ? [f.not] : [])];
  return { urun: f.urun, il: f.il, ozet: `${f.il} için ${f.urun} yetiştirme planı (${f.ekimDikim} ${f.yontem === "fidan" || f.yontem === "fide" ? "dikim" : "ekim"}, ${f.hasat} hasat).`, adimlar: steps, dikkat, kaynak: "kural tabanlı" };
}

const PLAN_SYSTEM = `Sen AGRI BRAIN'in tarım danışmanısın. Türkiye'de bir çiftçiye verilen ilde verilen ürünü sıfırdan nasıl yetiştireceğini adım adım anlat.
Sana uygulamanın gerçek verileri (TÜİK üretimi, ekim/hasat takvimi, su dengesi, azot ihtiyacı) JSON olarak verilecek. Bu sayılara dayan, uydurma.
Aşamalar sırasıyla: ${STAGES.join(", ")}. Her aşama için zaman, 2-4 kısa yapılacak madde ve bir ipucu yaz.
Dil: sade, kısa cümleler, teknik terimi açıklayarak. dikkat: en fazla 3 önemli uyarı (iklim uyumsuzluğu, su açığı, don vb.).`;

const PLAN_SCHEMA = {
  type: "object", additionalProperties: false, required: ["ozet", "adimlar", "dikkat"],
  properties: {
    ozet: { type: "string" },
    dikkat: { type: "array", items: { type: "string" } },
    adimlar: { type: "array", items: { type: "object", additionalProperties: false, required: ["asama", "zaman", "yapilacaklar", "ipucu"], properties: {
      asama: { type: "string", enum: [...STAGES] }, zaman: { type: "string" }, yapilacaklar: { type: "array", items: { type: "string" } }, ipucu: { type: "string" },
    } } },
  },
};

export async function aiPlan(apiKey: string, f: Facts): Promise<GrowPlan> {
  const msg = await createMessage(apiKey, {
    model: MODEL, max_tokens: 16000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: PLAN_SCHEMA } },
    system: PLAN_SYSTEM, messages: [{ role: "user", content: JSON.stringify(f) }],
  });
  const out = JSON.parse(textOf(msg)) as Omit<GrowPlan, "urun" | "il" | "kaynak">;
  return { ...out, urun: f.urun, il: f.il, kaynak: "yapay zekâ" };
}

export type ChatMessage = { role: "user" | "assistant"; content: string };

const CHAT_SYSTEM = `Sen AGRI BRAIN uygulamasına entegre tarım asistanısın. Kullanıcı Türkiye'de tarım yapmak isteyen biri.
Uygulamanın ekranda gösterdiği veriler (seçili il, ürün, harita katmanı, TÜİK üretimi, su dengesi, takvim) JSON olarak verilir; cevaplarını bunlara dayandır.
Sade ve kısa yaz (en fazla 6 cümle veya kısa madde listesi). Bilmediğin sayı uydurma; gerekirse İl Tarım ve Orman Müdürlüğü'ne yönlendir.`;

export async function aiChat(apiKey: string, context: unknown, history: ChatMessage[]): Promise<string> {
  const msg = await createMessage(apiKey, {
    model: MODEL, max_tokens: 4000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    output_config: { effort: "low" },
    system: `${CHAT_SYSTEM}\n\nEkrandaki veriler:\n${JSON.stringify(context)}`,
    messages: history,
  });
  return textOf(msg);
}
