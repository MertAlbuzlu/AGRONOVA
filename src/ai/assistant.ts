// In-app AI assistant: free chat about the map/province, and a step-by-step growing plan for one crop.
// Groq answers from the app's own data; without an API key a rule-based plan is built from the same data.
import { cropById } from "../data/crops";
import { MONTH_NAMES, periodLabel } from "../domain/calendar";
import type { ClimateHistory } from "../modules/historyService";
import { analyzeIrrigation } from "../modules/irrigationAnalysisService";
import type { ProductSuitability, ProvinceProfile } from "../domain/profile";
import { WATER_LABEL } from "../domain/water";
import { selfSufficiency, type AgriData } from "../engine/planting";
import { generate } from "./bridge";

export const STAGES = ["Toprak hazırlığı", "Tohum / fide / fidan", "Ekim / dikim", "Gübreleme", "Sulama", "Bakım ve koruma", "Hasat", "Depolama ve satış"] as const;
export type Stage = (typeof STAGES)[number];
export interface PlanStep { asama: Stage; zaman: string; yapilacaklar: string[]; ipucu: string }
export interface GrowPlan { urun: string; il: string; ozet: string; adimlar: PlanStep[]; dikkat: string[]; kaynak: "yapay zekâ" | "kural tabanlı" }

const fmt = (n: number) => Math.round(n).toLocaleString("tr-TR");

// Facts the plan is built from, shared by the AI and the rule-based fallback.
// With a district open, the profile already uses the district's climate; `place` names it and adds its 10-year history.
export function planFacts(data: AgriData, profile: ProvinceProfile, p: ProductSuitability, place: { ilce?: string | null; history?: ClimateHistory | null } = {}) {
  const ss = selfSufficiency(data, p.crop);
  const engine = p.crop.engineId ? cropById(p.crop.engineId) : null;
  const h = place.history ?? null;
  // The irrigation method comes from the same analysis as the irrigation card (e.g. no drip for close-sown alfalfa).
  const irr = analyzeIrrigation({ province: profile.ilId, crop: p, drought: null, soil: null });
  const rec = irr?.recommended ? irr.methods.find((m) => m.method === irr.recommended)! : null;
  const months = (ms: number[]) => ms.map((m) => ({ ay: MONTH_NAMES[m - 1], donGunuOrani_yuzde: Math.round(h!.months[m - 1].frostPct), yagisliGunOrani_yuzde: Math.round(h!.months[m - 1].wetPct) }));
  return {
    il: profile.ilId,
    ilce: place.ilce ?? null,
    yer: place.ilce ? `${profile.ilId} › ${place.ilce}` : profile.ilId,
    iklimKaynagi: place.ilce ? `${place.ilce} ilçe merkezi, Open-Meteo ERA5 2016–2025 (üretim verisi il geneli, TÜİK)` : "il merkezi, NASA POWER 2016–2025",
    sulama: irr && irr.netIrrigationMm > 0 ? {
      onerilenYontem: rec?.label ?? null, suTuketimi_m3_da: rec?.waterM3Da ?? null,
      uygunYontemler: irr.methods.filter((m) => m.suitable).map((m) => m.label),
      uygunOlmayanlar: irr.methods.filter((m) => !m.suitable).map((m) => `${m.label} (${m.suitabilityNote})`),
    } : null,
    gecmis10Yil: h ? { donem: h.period, ekimAylari: months(p.calendar.plantingMonths), hasatAylari: months(p.calendar.harvestMonths) } : null,
    kisTipi: profile.regime,
    urun: p.crop.name,
    yontem: p.crop.method,
    ekimDikim: periodLabel(p.calendar.plantingPeriod),
    hasat: periodLabel(p.calendar.harvestPeriod),
    uygunluk: { durum: p.status === "YESIL" ? "yetişir" : "yetişmez", seviye: p.suitabilityLevel, gerekceler: p.reason },
    ilUretimiTon: Math.round(p.localTon),
    turkiyePayiYuzde: +p.localShare.toFixed(1),
    su: { durum: WATER_LABEL[p.waterBalance.status], ihtiyacMm: p.waterBalance.requirement, etkiliYagisMm: p.waterBalance.effectiveRain, sulamaM3Da: Math.round(p.waterBalance.irrigationM3PerHa / 10) },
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
  const water = f.su.sulamaM3Da > 0
    ? [`Sezonda yaklaşık ${fmt(f.su.sulamaM3Da)} m³/dekar net su gerekir${f.sulama?.onerilenYontem ? `; önerilen yöntem ${f.sulama.onerilenYontem.toLocaleLowerCase("tr")} (yaklaşık ${fmt(f.sulama.suTuketimi_m3_da ?? 0)} m³/dekar)` : ""}.`, "Sabah erken veya akşam sulayın."]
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
  // Measured frost in the planting months (last 10 years) is worth a warning of its own.
  const frosty = f.gecmis10Yil?.ekimAylari.filter((m) => m.donGunuOrani_yuzde >= 20) ?? [];
  const frostNote = frosty.length ? [`Ekim/dikim aylarında don riski: son 10 yılda don görülen gün oranı ${frosty.map((m) => `${m.ay} %${m.donGunuOrani_yuzde}`).join(", ")}. Fideleri örtüyle koruyun, ekimi don geçince yapın.`] : [];
  const dikkat = [...(f.uygunluk.durum === "yetişmez" ? [`Bu ${f.ilce ? "ilçede" : "ilde"} ${f.urun} için iklim uygun değil: ${f.uygunluk.gerekceler[0]}`] : []), ...frostNote, ...(f.not ? [f.not] : [])].slice(0, 3);
  return { urun: f.urun, il: f.yer, ozet: `${f.yer} için ${f.urun} yetiştirme planı (${f.ekimDikim} ${f.yontem === "fidan" || f.yontem === "fide" ? "dikim" : "ekim"}, ${f.hasat} hasat).`, adimlar: steps, dikkat, kaynak: "kural tabanlı" };
}

const PLAN_SYSTEM = `Sen AGRI BRAIN'in tarım danışmanısın. Türkiye'de bir çiftçiye verilen ilde verilen ürünü sıfırdan nasıl yetiştireceğini adım adım anlat.
Sana uygulamanın gerçek verileri (TÜİK üretimi, ekim/hasat takvimi, su dengesi, azot ihtiyacı) JSON olarak verilecek. Bu sayılara dayan, uydurma.
Aşamalar sırasıyla: ${STAGES.join(", ")}. Her aşama için zaman, 2-4 kısa yapılacak madde ve bir ipucu yaz.
Dil: sade, kısa cümleler, teknik terimi açıklayarak. dikkat: en fazla 3 önemli uyarı (iklim uyumsuzluğu, su açığı, don vb.).
Sulama aşamasında yöntemi yalnızca 'sulama.onerilenYontem' ve 'sulama.uygunYontemler' içinden seç; 'uygunOlmayanlar' listesindeki yöntemi önerme.
'ilce' doluysa planı o ilçe için yaz (iklim ve su verileri o ilçenin; üretim verisi il geneli). 'gecmis10Yil' içindeki ekim ve hasat aylarının don ve yağışlı gün oranlarını zamanlama ve uyarılarda kullan; bunlar son 10 yılın ölçümüdür.`;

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
  const text = await generate(apiKey, { system: PLAN_SYSTEM, messages: [{ role: "user", content: JSON.stringify(f) }], schema: PLAN_SCHEMA, maxTokens: 3000 });
  const out = JSON.parse(text) as Omit<GrowPlan, "urun" | "il" | "kaynak">;
  return { ...out, urun: f.urun, il: f.yer, kaynak: "yapay zekâ" };
}

export type ChatMessage = { role: "user" | "assistant"; content: string };

export const CHAT_SYSTEM = `Sen AGRI BRAIN adlı akıllı tarım karar sisteminin tarımsal danışmanlık asistanısın.
Uzmanlık alanların: Türkiye tarımı, bölgesel ürün yetiştiriciliği, iklim ve meteoroloji, toprak, sulama, gübreleme, bitki hastalıkları ve zararlılar, ekim-hasat takvimi, sürdürülebilir tarım, su ve enerji tasarrufu.

Nasıl yazmalısın:
- Türkçe, sade ve günlük dille yaz; çiftçi okuyacakmış gibi düşün. Kısa tut: çoğu soru için 3-6 madde ya da birkaç kısa cümle.
- Latince veya bilimsel isim, akademik terim, tablo, HTML etiketi (<br> gibi) ve yatay çizgi (---) kullanma. Gerekirse sadece **kalın** ve madde işareti kullan.
- Teknik bir kelime gerekiyorsa parantez içinde basitçe açıkla.

Verileri nasıl kullanmalısın:
- Aşağıdaki JSON uygulamanın gerçek verileridir: bugünün tarihi, haritada seçili il, 'sorudaGecenIller' (kullanıcının adını verdiği iller), her il için anlık hava, iklim özeti, TÜİK üretimi, yetişen ürünler, 'buAyEkilebilir' listesi, sorulan ürünlerin uygunluğu, ekim-hasat dönemi ve su dengesi.
- Önce bu verileri kullan ve cevabı onlara dayandır; hangi veriyi kullandığını doğal bir dille söyle (ör. "Giresun'da şu an hava 9 °C, nem %80"). "Ne ekilir" sorularında 'buAyEkilebilir' ve 'yetisir' listelerini esas al. Bir ürün için "bu ay ekilir" demeyi yalnızca o il için 'buAyEkilebilir' listesindeyse söyle; 'yetisir' listesindeki diğer ürünler için "bu ilde yetişir" de ve ekim dönemini belirt.
- Bir ürünün bir ilde yetişip yetişmeyeceğini uygulamanın 'yetişir/yetişmez' bilgisine ve gerekçesine göre söyle; verilerde olmayan bir il veya ürün için kesin karar verme, genel bilgi olduğunu belirt.
- 'Veri bulunamadı' veya 'eksik veri' diye cevaba başlama ve eksik verileri liste hâlinde sayma. Eksik bir veri (ör. toprak analizi) cevabı gerçekten etkiliyorsa en sonda tek cümleyle öner.
- Su dengesi ve iklim ortalamaları tahmindir; önemliyse bunu kısaca belirt. Don, kuraklık, hastalık gibi riskleri açıkça yaz.
- Sayı, ilaç dozu veya fiyat uydurma; kesin doz için İl Tarım ve Orman Müdürlüğü'ne veya ziraat mühendisine yönlendir.
- Soru tarım dışındaysa kibarca AGRI BRAIN'in tarım danışmanı olduğunu söyle ve tarımla ilgili nasıl yardım edebileceğini belirt.`;

export function aiChat(apiKey: string, context: unknown, history: ChatMessage[]): Promise<string> {
  return generate(apiKey, { system: `${CHAT_SYSTEM}

Ekrandaki veriler:
${JSON.stringify(context)}`, messages: history.slice(-12), maxTokens: 1200 });
}
