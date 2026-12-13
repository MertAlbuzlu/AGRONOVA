// Autonomous decision loop: SENSE (live data) -> COMPUTE (engine) -> DECIDE (Groq) -> GUARD (safety rules) -> ACT (autonomy level).
import { generate } from "./bridge";
import { RULES } from "../config/agriRules";
import type { Crop } from "../data/crops";
import type { FertilizerPlan, IrrigationPlan, Soil, StageInfo, Suitability, YieldForecast } from "../engine/engine";
import type { Current, Province } from "../services/live";

export type DecisionType = "sulama" | "gübre" | "koruma" | "ürün" | "izleme";
export interface Decision {
  tur: DecisionType;
  baslik: string;
  eylem: string;
  tarih: string | null;
  miktar: number | null;
  birim: string | null;
  guven: number; // 0-1
  gerekce: string;
  kaynaklar: string[];
}
export interface AgentOutput { ozet: string; kararlar: Decision[]; uyarilar: string[]; iklim2050: string }
export interface Guarded extends AgentOutput { mode: "ai" | "kural"; duzeltmeler: string[] }

export interface Context {
  il: string;
  tarih: string;
  urun: { ad: string; evre: StageInfo["stage"]; gun: number; kc: number };
  anlik: Current | null;
  toprak: Soil & { tawMm: number; rawMm: number };
  iklimUygunluk: { bugun: number; y2050: number; sinirlar: string[]; sinirlar2050: string[] };
  alternatifler: { ad: string; bugun: number; y2050: number }[];
  tahmin16: { tarih: string; tmax: number; tmin: number; yagis: number; et0: number; etc: number; nem_acigi: number; sulama: number }[];
  sulama: { netMm: number; brutMm: number; geleneksel: number; tasarrufM3Ha: number; yontem: string; verim: number };
  verim: YieldForecast;
  gubre: FertilizerPlan;
  ilUretimi?: { urun: string; ton: number; turkiyePayi: number }[]; // TÜİK 2023-24
  ekimOnerileri?: { urun: string; zaman: string; etiketler: string[]; yeterlilik: number | null }[];
}

export function buildContext(p: Province, crop: Crop, now: Suitability, fut: Suitability, ranked: { now: Suitability[]; fut: Suitability[] }, st: StageInfo, cur: Current | null, soil: Soil, plan: IrrigationPlan, y: YieldForecast, f: FertilizerPlan, method: string, extra: Pick<Context, "ilUretimi" | "ekimOnerileri"> = {}): Context {
  const futScore = (id: string) => ranked.fut.find((s) => s.crop.id === id)?.score ?? 0;
  return {
    il: p.name,
    tarih: new Date().toISOString().slice(0, 10),
    urun: { ad: crop.name, evre: st.stage, gun: st.day, kc: +st.kc.toFixed(2) },
    anlik: cur,
    toprak: { ...soil, tawMm: plan.taw, rawMm: plan.raw },
    iklimUygunluk: { bugun: now.score, y2050: fut.score, sinirlar: now.limits, sinirlar2050: fut.limits },
    alternatifler: ranked.now.slice(0, 5).map((s) => ({ ad: s.crop.name, bugun: s.score, y2050: futScore(s.crop.id) })),
    tahmin16: plan.days.map((d) => ({ tarih: d.date, tmax: d.tmax, tmin: d.tmin, yagis: d.precip, et0: d.et0, etc: d.etc, nem_acigi: d.depletion, sulama: d.irrigation })),
    sulama: { netMm: plan.totalNet, brutMm: plan.totalGross, geleneksel: plan.traditionalGross, tasarrufM3Ha: plan.savedM3PerHa, yontem: method, verim: plan.efficiency },
    verim: y,
    gubre: f,
    ...extra,
  };
}

const SYSTEM = `Sen AGRI BRAIN'sin: Türkiye için otonom tarım karar ajanı. Yalnızca istenen JSON şemasında cevap ver.
Sana bir ilin canlı hava verisi, 16 günlük tahmini, toprak verisi ve FAO-56 / FAO-33 standartlarıyla hesaplanmış sayılar JSON olarak verilecek.
Görevin bu sayıları birlikte yorumlayıp çiftçi adına somut, tarihli kararlar vermek.

Kurallar:
- Sayıları uydurma. Sulama miktarı ve tarihi için tahmin16 içindeki "sulama" değerlerini, gübre için gubre.recommendKgHa ve bestDate değerlerini temel al. Bunlardan sapıyorsan gerekçesini yaz.
- Birimler dekar başınadır: sulama mm (1 mm = 1 m³/dekar); azotu gubre.recommendKgHa / 10 olarak "kg N/da" biriminde ver. Hektar birimi kullanma.
- Sulama yöntemi sulama.yontem alanındadır; başka bir yöntem önerme.
- Tarihler yalnızca tahmin16 aralığında olabilir (YYYY-AA-GG). Tarih yoksa null.
- Ürün sezon dışındaysa sulama/gübre kararı verme; bunun yerine ekim planı, toprak hazırlığı, ürün seçimi gibi izleme veya ürün kararları ver.
- Isı stresi (verim.heatDays), don (tmin<0), yoğun yağış ve 2050 iklim uygunluğu düşüşü varsa koruma kararları ve uyarılar üret.
- Her kararın gerekçesinde kullandığın veriyi somut sayıyla an (ör. "ET0 6.2 mm/gün, nem açığı 48 mm").
- guven 0-1 arası: veri kalitesi ve tahmin ufkuna göre (ilk 3 gün yüksek, 10+ gün düşük).
- kaynaklar: kullandığın veri alanlarının kısa adları (ör. "Open-Meteo tahmin", "FAO-56", "SoilGrids").
- iklim2050: bu ürünün bu ildeki geleceği hakkında 2-3 cümle ve gerekirse geçiş önerisi (alternatifler listesinden).
- ilUretimi (TÜİK gerçek üretim) ve ekimOnerileri (ekim takvimi + Türkiye'nin ithalat açığı) verildiyse "ürün" kararlarında bunları kullan: çiftçiyi kalkındıracak ve ithalatı azaltacak ürünleri öne çıkar, yeterlilik oranını belirt.
- En fazla 6 karar. Türkçe, sade, çiftçinin anlayacağı dil.`;

const nullable = (type: string) => ({ anyOf: [{ type }, { type: "null" }] });
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["ozet", "kararlar", "uyarilar", "iklim2050"],
  properties: {
    ozet: { type: "string" },
    uyarilar: { type: "array", items: { type: "string" } },
    iklim2050: { type: "string" },
    kararlar: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["tur", "baslik", "eylem", "tarih", "miktar", "birim", "guven", "gerekce", "kaynaklar"],
        properties: {
          tur: { type: "string", enum: ["sulama", "gübre", "koruma", "ürün", "izleme"] },
          baslik: { type: "string" },
          eylem: { type: "string" },
          tarih: nullable("string"),
          miktar: nullable("number"),
          birim: nullable("string"),
          guven: { type: "number" },
          gerekce: { type: "string" },
          kaynaklar: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
} as const;

export async function decideWithAI(apiKey: string, ctx: Context): Promise<AgentOutput> {
  const text = await generate(apiKey, { system: SYSTEM, messages: [{ role: "user", content: JSON.stringify(ctx) }], schema: SCHEMA as unknown as Record<string, unknown>, maxTokens: 3000 });
  return JSON.parse(text) as AgentOutput;
}

export function askAgent(apiKey: string, ctx: Context, decision: AgentOutput, history: { role: "user" | "assistant"; content: string }[]): Promise<string> {
  return generate(apiKey, {
    system: `${SYSTEM}

Şimdi çiftçinin sorularını kısa ve somut yanıtla (en fazla 5 cümle). Veri ve verdiğin kararlar:
${JSON.stringify({ ctx, decision })}`,
    messages: history,
    maxTokens: 1200,
  });
}

// Rule-based decider: same output shape, used when no API key is set or the API fails.
export function decideWithRules(ctx: Context): AgentOutput {
  const k: Decision[] = [];
  const src = ["Open-Meteo tahmin", "FAO-56"];
  const inSeason = ctx.urun.evre !== "sezon dışı";
  if (inSeason) {
    ctx.tahmin16.filter((d) => d.sulama > 0).slice(0, 3).forEach((d, i) =>
      k.push({ tur: "sulama", baslik: `Sulama #${i + 1}`, eylem: `${d.tarih} sabah erken saatte ${(d.sulama / ctx.sulama.verim).toFixed(0)} mm (${ctx.sulama.yontem}) sula`, tarih: d.tarih, miktar: +(d.sulama / ctx.sulama.verim).toFixed(1), birim: "mm", guven: i === 0 ? 0.8 : 0.6, gerekce: `Kök bölgesi nem açığı kolay kullanılabilir suyu (${ctx.toprak.rawMm} mm) aştı; ETc ${d.etc} mm/gün.`, kaynaklar: src })
    );
    if (!k.length) k.push({ tur: "sulama", baslik: "Sulama gerekmiyor", eylem: "Önümüzdeki 16 gün sulama yapma", tarih: null, miktar: 0, birim: "mm", guven: 0.7, gerekce: "Yağış ve toprak nemi bitki su tüketimini karşılıyor.", kaynaklar: src });
    if (ctx.gubre.recommendKgHa > 0 && ctx.gubre.bestDate)
      k.push({ tur: "gübre", baslik: "Azot uygulaması", eylem: `${ctx.gubre.bestDate} tarihinde ${(ctx.gubre.recommendKgHa / 10).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} kg N/da uygula (parçalı)`, tarih: ctx.gubre.bestDate, miktar: Math.round(ctx.gubre.recommendKgHa) / 10, birim: "kg N/da", guven: 0.6, gerekce: `İhtiyaç ${ctx.gubre.needKgHa}, toprak katkısı ${ctx.gubre.soilSupplyKgHa} kg/ha. ${ctx.gubre.reason}.`, kaynaklar: ["FAO", "SoilGrids"] });
  } else {
    k.push({ tur: "izleme", baslik: "Sezon dışı", eylem: `${ctx.urun.ad} sezon dışında; ekim/budama planlamasına geç`, tarih: null, miktar: null, birim: null, guven: 0.9, gerekce: "FAO-56 ürün takvimine göre aktif büyüme dönemi değil.", kaynaklar: ["FAO-56"] });
  }
  const frost = ctx.tahmin16.find((d) => d.tmin < 0);
  if (frost) k.push({ tur: "koruma", baslik: "Don riski", eylem: `${frost.tarih} için don önlemi al`, tarih: frost.tarih, miktar: frost.tmin, birim: "°C", guven: 0.7, gerekce: `Minimum sıcaklık ${frost.tmin}°C bekleniyor.`, kaynaklar: ["Open-Meteo tahmin"] });
  if (ctx.verim.heatDays > 0) k.push({ tur: "koruma", baslik: "Isı stresi", eylem: "Sıcak günlerden önce sulamayı öne al, akşam sula", tarih: null, miktar: ctx.verim.heatDays, birim: "gün", guven: 0.6, gerekce: `${ctx.verim.heatDays} gün kritik sıcaklık eşiği aşılıyor.`, kaynaklar: ["Open-Meteo tahmin"] });
  const best = ctx.alternatifler.slice().sort((a, b) => b.y2050 - a.y2050)[0];
  const drop = ctx.iklimUygunluk.bugun - ctx.iklimUygunluk.y2050;
  return {
    ozet: `${ctx.il} için ${ctx.urun.ad}: evre ${ctx.urun.evre}, iklim uygunluğu ${ctx.iklimUygunluk.bugun}/100. Kural tabanlı karar motoru çalıştı.`,
    kararlar: k,
    uyarilar: drop >= 15 ? [`2050'de uygunluk ${ctx.iklimUygunluk.y2050}/100'e düşüyor.`] : [],
    iklim2050: drop >= 15 ? `${ctx.urun.ad} bu ilde 2050'ye doğru zorlanacak. ${best ? `${best.ad} (2050 uygunluk ${best.y2050}) geçiş için değerlendirilebilir.` : ""}` : `${ctx.urun.ad} 2050 projeksiyonunda da bu ilde uygun kalıyor (${ctx.iklimUygunluk.y2050}/100).`,
  };
}

// Safety guard: the AI may not exceed physical / legal bounds computed by the engine.
export function guard(out: AgentOutput, ctx: Context, mode: "ai" | "kural"): Guarded {
  const dates = new Set(ctx.tahmin16.map((d) => d.tarih));
  const fixes: string[] = [];
  const maxIrr = Math.max(...ctx.tahmin16.map((d) => d.sulama), 0) / ctx.sulama.verim;
  const kararlar = out.kararlar.slice(0, 6).map((d) => {
    const x = { ...d, guven: Math.min(1, Math.max(0, d.guven)) };
    if (x.tarih && !dates.has(x.tarih)) { fixes.push(`"${x.baslik}": tahmin dışı tarih (${x.tarih}) kaldırıldı`); x.tarih = null; }
    if (x.tur === "sulama" && x.miktar != null && x.birim === "mm" && maxIrr > 0 && x.miktar > maxIrr * 1.3) {
      fixes.push(`"${x.baslik}": ${x.miktar} mm → ${maxIrr.toFixed(0)} mm (FAO-56 sınırı)`); x.miktar = +maxIrr.toFixed(1);
    }
    // Nitrogen in the unit the decision uses (kg/da by default, kg/ha if the model still wrote hectares).
    const perHa = /ha\b|hektar/i.test(x.birim ?? "");
    const nLimit = (perHa ? 1 : 0.1) * ctx.gubre.recommendKgHa * 1.2;
    if (x.tur === "gübre" && x.miktar != null && x.miktar > Math.max(nLimit, 0)) {
      const cap = perHa ? Math.min(250, Math.round(nLimit)) : Math.min(25, Math.round(nLimit * 10) / 10);
      fixes.push(`"${x.baslik}": ${x.miktar} → ${cap} ${perHa ? "kg N/ha" : "kg N/da"} (azot dengesi sınırı)`); x.miktar = cap;
    }
    if (ctx.urun.evre === "sezon dışı" && (x.tur === "sulama" || x.tur === "gübre") && (x.miktar ?? 0) > 0) {
      fixes.push(`"${x.baslik}": sezon dışında uygulama engellendi`); x.tur = "izleme"; x.miktar = null;
    }
    return x;
  });
  // Heat-stress decisions need a hot day in the forecast; otherwise they are noise (the model sometimes adds them in winter).
  const hottest = Math.max(-99, ...ctx.tahmin16.map((d) => d.tmax));
  const kept = kararlar.filter((x) => {
    // Turkish lower case first: JS /i would fold "I" to "i", missing "Isı" → "ısı".
    const heat = /ısı stres|sıcak stres|aşırı sıcak|sıcaklık stres/.test(`${x.baslik} ${x.eylem}`.toLocaleLowerCase("tr"));
    if (heat && hottest < RULES.risk.heatWarnC) { fixes.push(`"${x.baslik}": 16 günde en yüksek ${hottest} °C (eşik ${RULES.risk.heatWarnC} °C); ısı stresi kararı kaldırıldı`); return false; }
    return true;
  });
  return { ...out, kararlar: kept, mode, duzeltmeler: fixes };
}
