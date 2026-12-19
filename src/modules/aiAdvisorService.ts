// Context-grounded Groq advisor: the structured context sent with every question, the evidence shown under each
// answer, a rule-based answer when Groq is unavailable, and the explainable steps of the autonomous loop.
import { CHAT_SYSTEM, type ChatMessage } from "../ai/assistant";
import { generate, lastCallInfo, type CallInfo } from "../ai/bridge";
import { checkNumbers, type NumberCheck } from "./numberCheck";
import type { Current } from "../services/live";
import type { ComparisonResult } from "./cropComparisonService";
import { DROUGHT_LABEL, type AlternativesResult, type DroughtAnalysis } from "./waterDroughtService";
import { RISK_LABEL, type OperationWindow, type RiskReport } from "./agriRiskService";
import { historyContext, type HistoryContext, type HistoryInsight } from "./historyService";
import { irrigationContext, type IrrigationAnalysis, type IrrigationContext } from "./irrigationAnalysisService";
import { isBase, type Scenario, type ScenarioResult } from "./climateScenarioService";

export interface AdvisorContext {
  selectedProvince: { il: string; ilce?: string | null; iklimKaynagi?: string; kisTipi: string | null; iklim: { yillikYagis_mm: number; ortSicaklik_C: number; donGunu: number; sicakGun35: number } | null } | null;
  liveWeather: { kaynak: string; sicaklik_C: number; hissedilen_C: number; nem_yuzde: number; ruzgar_kmh: number; yagis_mm: number } | null;
  topCrops: { urun: string; skor: number; suIhtiyaci_mm: number; uretim_ton: number }[]; // skor: 0-100 overall suitability, higher is better
  comparisonResult: {
    kapsam: string; skorAciklamasi: string; kazanan: string | null; gerekce: string;
    urunler: { urun: string; suIhtiyaci_mm_sezon: number; toplamSkor: number; suVerimliligiSkoru: number; iklimDayanikliligiSkoru: number; kosulUyumuSkoru: number; donemUygunluguSkoru: number }[];
    belirsizlik: string[];
  } | null;
  waterDroughtAnalysis: { kuraklikRiski: string; suDengesi_mm_yil: number; yagis_mm: number; et0_mm: number; et0Tahmini: boolean; alternatifOneri: string | null } | null;
  activeRisks: { tur: string; seviye: string; urun: string; evre: string; kosul: string; onlem: string }[];
  operationWindow: { ozet: string } | null;
  activeScenario: {
    sicaklikDegisimi_C: number; yagisDegisimi_yuzde: number; not: string;
    senaryoIklimi: { ortSicaklik_C: number; yillikYagis_mm: number; suDengesi_mm_yil: number; kuraklikRiski: string; sicakGun35: number };
    riskAltindakiler: string[]; dayanikliAlternatifler: string[];
  } | null;
  gecmis10Yil: HistoryContext | null; // measured frequencies of the last 10 years and how the forecast compares
  irrigationAnalysis: IrrigationContext | null; // irrigation method comparison (water, savings, estimated yield)
  eksikVeriler: string[];
}

export interface AdvisorInput {
  province: string | null;
  district?: string | null;
  regime: string | null;
  scenarioResult: ScenarioResult | null;
  scenario: Scenario;
  weather: Current | null;
  weatherCached?: boolean;
  comparison: ComparisonResult | null;
  drought: DroughtAnalysis | null;
  alternatives: AlternativesResult | null;
  risks: RiskReport | null;
  spray: OperationWindow | null;
  irrigation?: IrrigationAnalysis | null;
  history?: HistoryInsight | null;
}

export function buildAdvisorContext(i: AdvisorInput): AdvisorContext {
  const missing: string[] = [];
  const sr = i.scenarioResult;
  if (!i.province) missing.push("il seçilmedi");
  if (i.province && !i.weather) missing.push("anlık hava verisi alınamadı");
  if (i.risks?.dataMissing) missing.push("16 günlük tahmin alınamadı: risk uyarıları hesaplanamadı");
  if (i.spray && !i.spray.available) missing.push("saatlik tahmin alınamadı: operasyon penceresi hesaplanamadı");
  missing.push("toprak analizi ve piyasa fiyatı uygulamada yok");
  // Real data and scenario numbers are kept apart: everything outside activeScenario describes today.
  const c = sr?.baseClimate;
  const scen = sr != null && !isBase(i.scenario);
  const ranking = sr ? Object.values(sr.baseScores).filter((s) => s.grows).sort((a, b) => b.overall - a.overall).slice(0, 5) : [];
  const realDrought = sr ? (i.drought ? sr.baseDrought : null) : i.drought;
  return {
    selectedProvince: i.province ? {
      il: i.province, ilce: i.district ?? null,
      iklimKaynagi: i.district ? `${i.district} ilçe merkezi, NASA POWER 2016–2025 (üretim verisi il geneli, TÜİK)` : "il merkezi, NASA POWER 2016–2025",
      kisTipi: i.regime,
      iklim: c ? { yillikYagis_mm: c.annualPrecip, ortSicaklik_C: c.meanTemp, donGunu: c.frostDays, sicakGun35: c.hotDays } : null,
    } : null,
    liveWeather: i.weather ? {
      kaynak: i.weatherCached ? "Open-Meteo (son kayıt, canlı değil)" : "Open-Meteo (canlı)",
      sicaklik_C: i.weather.temp, hissedilen_C: i.weather.feels, nem_yuzde: i.weather.humidity, ruzgar_kmh: i.weather.wind, yagis_mm: i.weather.precip,
    } : null,
    topCrops: ranking.map((s) => ({ urun: s.name, skor: s.overall, suIhtiyaci_mm: sr!.baseProfile.productSuitabilityMap[s.key].waterBalance.requirement, uretim_ton: Math.round(sr!.baseProfile.productSuitabilityMap[s.key].localTon) })),
    comparisonResult: i.comparison ? {
      kapsam: scen ? `senaryo (+${i.scenario.dT} °C, %${i.scenario.dP} yağış) — bugünkü değil` : "bugünkü iklim",
      kazanan: i.comparison.winner ? i.comparison.crops.find((x) => x.key === i.comparison!.winner)!.name : null,
      gerekce: i.comparison.reason,
      skorAciklamasi: "Tüm skorlar 0-100 arasıdır ve yüksek skor daha iyidir. suVerimliligiSkoru yüksekse ürün az su ister; düşükse çok su ister (gerçek ihtiyaç suIhtiyaci_mm_sezon alanında).",
      urunler: i.comparison.crops.map((x) => ({
        urun: x.name, suIhtiyaci_mm_sezon: sr!.profile.productSuitabilityMap[x.key].waterBalance.requirement, toplamSkor: x.overall,
        suVerimliligiSkoru: x.dims.water.score, iklimDayanikliligiSkoru: x.dims.resilience.score, kosulUyumuSkoru: x.dims.conditions.score, donemUygunluguSkoru: x.dims.season.score,
      })),
      belirsizlik: i.comparison.missing,
    } : null,
    waterDroughtAnalysis: realDrought ? {
      kuraklikRiski: DROUGHT_LABEL[realDrought.droughtRiskLevel], suDengesi_mm_yil: realDrought.waterBalance, yagis_mm: realDrought.annualPrecip, et0_mm: realDrought.annualEt0, et0Tahmini: realDrought.et0Estimated,
      alternatifOneri: scen ? null : i.alternatives?.message ?? null,
    } : null,
    activeRisks: (i.risks?.risks ?? []).map((r) => ({ tur: RISK_LABEL[r.type], seviye: r.level === "YUKSEK" ? "yüksek" : "orta", urun: r.crop, evre: r.stage, kosul: r.condition, onlem: r.action })),
    operationWindow: i.spray?.available ? { ozet: i.spray.summary } : null,
    activeScenario: scen ? {
      sicaklikDegisimi_C: i.scenario.dT, yagisDegisimi_yuzde: i.scenario.dP,
      not: "Mevcut verilere dayalı senaryo hesabı, kesin gelecek tahmini değil. Senaryo sorulmadıkça bugünkü verilerle cevap ver; senaryo değerlerini kullanırsan 'senaryoda' diye belirt.",
      senaryoIklimi: { ortSicaklik_C: sr!.climate.meanTemp, yillikYagis_mm: sr!.climate.annualPrecip, suDengesi_mm_yil: sr!.drought.waterBalance, kuraklikRiski: DROUGHT_LABEL[sr!.drought.droughtRiskLevel], sicakGun35: sr!.climate.hotDays },
      riskAltindakiler: sr.atRisk.map((d) => `${d.name} (${d.delta})`), dayanikliAlternatifler: sr.resilient.map((d) => `${d.name} (${d.scenario}/100)`),
    } : null,
    gecmis10Yil: i.history ? historyContext(i.history) : null,
    irrigationAnalysis: i.irrigation ? irrigationContext(i.irrigation) : null,
    eksikVeriler: missing,
  };
}

export type Confidence = "yüksek" | "orta" | "düşük";
export interface Evidence { sources: string[]; weather: string[]; crops: string[]; risks: string[]; scenario: string | null; missing: string[] }
export interface AdvisorReply { text: string; source: "ai" | "kural"; confidence: Confidence; evidence: Evidence; notice: string | null; call?: CallInfo | null; contextFields?: number; check?: NumberCheck }

/** The model ends its answer with "GÜVEN: yüksek|orta|düşük"; split it off. */
export function parseAdvisorReply(raw: string): { answer: string; confidence: Confidence | null } {
  const lines = raw.trim().split(/\r?\n/);
  const re = /^[\s*_>-]*G[ÜU]VEN\s*(?:D[ÜU]ZEY[İI])?\s*[:：]\s*\**\s*(yüksek|orta|düşük)/i;
  const idx = lines.map((l) => re.test(l)).lastIndexOf(true);
  if (idx < 0) return { answer: raw.trim(), confidence: null };
  const confidence = lines[idx].match(re)![1].toLocaleLowerCase("tr") as Confidence;
  return { answer: lines.filter((_, i) => i !== idx).join("\n").trim(), confidence };
}

/** What the answer was grounded on, built from the context actually sent (not from the model's words). */
export function evidenceFrom(ctx: AdvisorContext): Evidence {
  const sources = new Set<string>();
  const weather: string[] = [], crops: string[] = [], risks: string[] = [];
  if (ctx.liveWeather) {
    sources.add(ctx.liveWeather.kaynak);
    const w = ctx.liveWeather;
    weather.push(`Sıcaklık ${w.sicaklik_C} °C (hissedilen ${w.hissedilen_C} °C), nem %${w.nem_yuzde}, rüzgâr ${w.ruzgar_kmh} km/s, yağış ${w.yagis_mm} mm`);
  }
  if (ctx.selectedProvince?.iklim) {
    sources.add("NASA POWER iklim özeti (2016–2025, 10 yıl)");
    const k = ctx.selectedProvince.iklim;
    weather.push(`Yıllık yağış ${k.yillikYagis_mm} mm, ortalama ${k.ortSicaklik_C} °C, ${k.donGunu} don günü`);
  }
  if (ctx.topCrops.length) { sources.add("TÜİK il üretimi"); crops.push(`En uygun ürünler: ${ctx.topCrops.slice(0, 3).map((c) => `${c.urun} ${c.skor}/100 (${c.suIhtiyaci_mm} mm)`).join(", ")}`); }
  if (ctx.comparisonResult) crops.push(`Karşılaştırma: ${ctx.comparisonResult.gerekce}`);
  if (ctx.waterDroughtAnalysis) {
    sources.add("FAO su ihtiyacı katsayıları");
    const d = ctx.waterDroughtAnalysis;
    crops.push(`Kuraklık riski ${d.kuraklikRiski.toLocaleLowerCase("tr")}, iklimsel su dengesi ${d.suDengesi_mm_yil} mm/yıl`);
  }
  if (ctx.gecmis10Yil) { sources.add(`Geçmiş 10 yıl ölçümü (${ctx.gecmis10Yil.donem})`); weather.push(...ctx.gecmis10Yil.ozet); }
  if (ctx.irrigationAnalysis) { sources.add("AGRONOVA sulama hesabı (FAO-33, tahmini)"); crops.push(`Sulama: ${ctx.irrigationAnalysis.oneriGerekcesi}`); }
  ctx.activeRisks.forEach((r) => risks.push(`${r.tur} (${r.seviye}) – ${r.urun}, ${r.evre}: ${r.kosul}`));
  if (ctx.activeRisks.length || ctx.operationWindow) sources.add("Open-Meteo tahmin");
  if (ctx.operationWindow) risks.push(ctx.operationWindow.ozet);
  const scenario = ctx.activeScenario ? `Senaryo: sıcaklık +${ctx.activeScenario.sicaklikDegisimi_C} °C, yağış %${ctx.activeScenario.yagisDegisimi_yuzde} (${ctx.activeScenario.not})` : null;
  return { sources: [...sources], weather, crops, risks, scenario, missing: ctx.eksikVeriler };
}

/** Confidence from data completeness, used when the model gives none and for rule-based answers. */
export function dataConfidence(ctx: AdvisorContext): Confidence {
  if (!ctx.selectedProvince) return "düşük";
  const have = [ctx.liveWeather, ctx.selectedProvince.iklim, ctx.topCrops.length ? 1 : null, ctx.waterDroughtAnalysis].filter(Boolean).length;
  return have >= 4 ? "yüksek" : have >= 2 ? "orta" : "düşük";
}

const has = (q: string, re: RegExp) => re.test(q.toLocaleLowerCase("tr"));

/** Deterministic answer from the same context, for when Groq is unavailable. */
export function ruleBasedAnswer(question: string, ctx: AdvisorContext): string {
  if (!ctx.selectedProvince) return "Kural tabanlı yanıt için haritadan bir il seçin; seçili ilin verileriyle ürün, su ve risk önerisi hazırlarım.";
  const il = ctx.selectedProvince.il;
  const top = ctx.topCrops;
  if (has(question, /hangi verilere|neye göre|gerekçe|kanıt|kaynak/)) {
    const e = evidenceFrom(ctx);
    return [`${il} için kullanılan veriler:`, ...[...e.weather, ...e.crops, ...e.risks].map((x) => `* ${x}`), `Kaynaklar: ${e.sources.join(", ")}.`].join("\n");
  }
  const hist = ctx.gecmis10Yil;
  if (hist && has(question, /normal mi|geçen yıl|her yıl|olasılı|ihtimal|geçmiş|son 10|10 yıl|eğilim|alışılmış/)) {
    return [`${il} için son 10 yılın ölçümleri (${hist.donem}):`, ...hist.ozet.map((s) => `* ${s}`)].join("\n");
  }
  const irr = ctx.irrigationAnalysis;
  if (irr && has(question, /sulama|damla|yağmurlama|salma/)) {
    const ok = irr.yontemler.filter((y) => y.uygun);
    return [`${irr.il} – ${irr.urun}: sezonluk net sulama ihtiyacı ${irr.netSulamaIhtiyaci_m3_da} m³/da.`,
      ...ok.map((y) => `* **${y.yontem}**: ${y.suTuketimi_m3_da} m³/da, salmaya göre %${y.salmayaGoreTasarruf_yuzde} tasarruf${y.tahminiVerim_kg_da != null ? `, tahmini ${y.tahminiVerim_kg_da} kg/da` : ""}`),
      irr.oneriGerekcesi, ok.some((y) => y.tahminiVerim_kg_da != null) ? irr.uyari : "Bu ürün için verim tahmini yapılamıyor (verim katsayısı ve il verimi yok)."].join("\n");
  }
  if (has(question, /su ihtiyac|az su|daha az su|kurak|su tasarruf/)) {
    const d = ctx.waterDroughtAnalysis;
    if (!d) return `${il} için su analizi kapalı veya veri yok.`;
    return [`${il} için kuraklık riski **${d.kuraklikRiski.toLocaleLowerCase("tr")}** (yıllık yağış ${d.yagis_mm} mm, buharlaşma ihtiyacı ${d.et0_mm} mm).`,
      d.alternatifOneri ?? "Seçili ürün için su baskısı yok; daha az su isteyen ürünler: "
        + top.slice().sort((a, b) => a.suIhtiyaci_mm - b.suIhtiyaci_mm).slice(0, 3).map((c) => `${c.urun} (${c.suIhtiyaci_mm} mm)`).join(", ") + "."].join("\n");
  }
  if (has(question, /ilaçla|ekim.*uygun|uygun mu|bu hafta|önümüzdeki|hava/)) {
    const parts = [ctx.operationWindow?.ozet ?? "Saatlik tahmin olmadığı için operasyon penceresi hesaplanamadı."];
    if (ctx.activeRisks.length) parts.push(...ctx.activeRisks.map((r) => `* **${r.tur}** (${r.seviye}): ${r.kosul}. ${r.onlem}`));
    else parts.push("Önümüzdeki günler için ürüne özel bir hava riski görünmüyor.");
    return parts.join("\n");
  }
  if (has(question, /iki ürün|avantaj|hangi ürün|ne ek|ne dik|öner/)) {
    if (ctx.comparisonResult?.kazanan || top.length >= 2) {
      const lines = top.slice(0, 2).map((c) => `* **${c.urun}**: uygunluk ${c.skor}/100, su ihtiyacı ${c.suIhtiyaci_mm} mm/sezon${c.uretim_ton ? `, ilde ${c.uretim_ton.toLocaleString("tr-TR")} ton üretim` : ""}`);
      return [`${il} için öne çıkan iki ürün:`, ...lines, ctx.comparisonResult ? `Karşılaştırma: ${ctx.comparisonResult.gerekce}` : ""].filter(Boolean).join("\n");
    }
  }
  return [`${il} özeti:`, ctx.liveWeather ? `* Şu an ${ctx.liveWeather.sicaklik_C} °C, nem %${ctx.liveWeather.nem_yuzde}` : null,
    top.length ? `* En uygun ürünler: ${top.slice(0, 3).map((c) => c.urun).join(", ")}` : null,
    ctx.waterDroughtAnalysis ? `* Kuraklık riski: ${ctx.waterDroughtAnalysis.kuraklikRiski.toLocaleLowerCase("tr")}` : null,
    `* Aktif uyarı: ${ctx.activeRisks.length ? ctx.activeRisks.map((r) => r.tur).join(", ") : "yok"}`].filter(Boolean).join("\n");
}

const ADVISOR_RULES = `

Ek kurallar (AGRONOVA analiz modülleri):
- 'comparisonResult', 'waterDroughtAnalysis', 'activeRisks', 'operationWindow' ve 'activeScenario' uygulamanın kendi hesaplarıdır; ürün önerisi, su ve risk sorularında bunları kullan.
- Sulama yöntemi sorularında 'irrigationAnalysis' içindeki sayıları aynen kullan; hasat miktarı (kg/dekar) veya su tasarrufu uydurma. tahminiVerim_kg_da null ise verim tahmini yapılamadığını, eksik verileri ve güven düzeyini söyle. Verimin toprak, gübre, çeşit, hastalık, iklim ve uygulama kalitesine de bağlı olduğunu belirt.
- Olasılık, "normal mi", "her yıl böyle mi" gibi sorularda 'gecmis10Yil' içindeki ölçülmüş sıklıkları ve tahminin normale göre farkını kullan; bunlar geçmişe dayalıdır, kesin tahmin değildir.
- 'activeScenario' varsa sonuçların senaryo hesabı olduğunu, kesin tahmin olmadığını belirt.
- Cevabının en son satırına yalnızca şunu yaz: "GÜVEN: yüksek", "GÜVEN: orta" veya "GÜVEN: düşük" (verilerin soruyu ne kadar karşıladığına göre).`;

/** Asks Groq with the structured context; on any failure answers from rules and says why. Never throws. */
/** `context` may carry extra screen data (e.g. provinces named in the question); all of it is sent to the model. */
export async function askAdvisor(apiKey: string, fullContext: AdvisorContext, history: ChatMessage[]): Promise<AdvisorReply> {
  const question = [...history].reverse().find((m) => m.role === "user")?.content ?? "";
  // The irrigation table is the largest block (~1K tokens); send it only for irrigation questions (Groq free tier: 8K tokens/min).
  const context = has(question, /sulama|sula|damla|yağmurlama|salma|su tasarruf|su tüket/) ? fullContext : { ...fullContext, irrigationAnalysis: null };
  const evidence = evidenceFrom(context);
  const fallback = (notice: string): AdvisorReply => ({ text: ruleBasedAnswer(question, context), source: "kural", confidence: dataConfidence(context), evidence, notice });
  if (!apiKey) return fallback("Yapay zekâ bağlı değil; cevap uygulamanın kurallarıyla hazırlandı.");
  try {
    const raw = await generate(apiKey, { system: `${CHAT_SYSTEM}${ADVISOR_RULES}\n\nUygulama verileri:\n${JSON.stringify(context)}`, messages: history.slice(-12), maxTokens: 1200 });
    const { answer, confidence } = parseAdvisorReply(raw);
    // The model wrote only the confidence line (or nothing usable): answer from the same data instead of an empty bubble.
    if (!answer.trim()) return fallback("Yapay zekâ boş cevap verdi; cevap uygulamanın kurallarıyla hazırlandı.");
    return {
      text: answer, source: "ai", confidence: confidence ?? dataConfidence(context), evidence, notice: null, call: lastCallInfo(), check: checkNumbers(answer, context),
      contextFields: Object.values(context).filter((v) => v != null && !(Array.isArray(v) && !v.length)).length,
    };
  } catch (e) {
    return fallback(`Groq yanıt vermedi (${(e as Error).message}) — kural tabanlı cevap gösteriliyor.`);
  }
}

/** Human-readable steps of the autonomous loop with the values actually used (not the model's hidden reasoning). */
// `crop`: the crop the autonomous loop ran for. When given, step 3 describes that crop instead of the comparison set,
// so the trace always matches the crop the user chose in the loop.
export interface TraceCrop { name: string; needMm: number; effectiveRainMm: number; method: string; irrigationMm: number }
export function buildDecisionTrace(i: {
  province: string; weather: Current | null; drought: DroughtAnalysis | null; comparison: ComparisonResult | null;
  alternatives: AlternativesResult | null; risks: RiskReport | null; mode: "ai" | "kural"; decisions: number; crop?: TraceCrop | null;
}): string[] {
  const steps: string[] = [];
  const place = i.province.includes("›") ? `${i.province} ilçesinin` : `${i.province} ilinin`;
  steps.push(i.weather ? `${place} anlık sıcaklık (${i.weather.temp} °C) ve nem (%${i.weather.humidity}) verileri alındı (Open-Meteo).` : `${i.province} için anlık hava verisi alınamadı; iklim ortalamalarıyla devam edildi.`);
  steps.push(i.drought
    ? `Bölgesel yağış (${i.drought.annualPrecip} mm/yıl) ve su dengesi (${i.drought.waterBalance} mm/yıl) analiz edildi: kuraklık riski ${DROUGHT_LABEL[i.drought.droughtRiskLevel].toLocaleLowerCase("tr")}.`
    : "Su dengesi analizi kapalı veya veri yok.");
  const c = i.crop;
  if (c) {
    const gap = c.needMm - c.effectiveRainMm;
    steps.push(`${c.name} için sezonluk su ihtiyacı ${c.needMm} mm (${c.needMm} m³/dekar), etkili yağış ${c.effectiveRainMm} mm: ${
      gap > 0 ? `${gap} mm açık var` : "yağış ihtiyacı karşılıyor"}. 16 günlük planda ${Math.round(c.irrigationMm)} mm sulama (${c.method}).`);
  } else steps.push(i.comparison && i.comparison.crops.length
    ? `Seçilen ürünlerin su ihtiyacı karşılaştırıldı: ${i.comparison.crops.map((c) => `${c.name} ${c.dims.water.detail.split(" ·")[0]}`).join(", ")}.`
    : "Karşılaştırılacak ürün seçilmedi.");
  steps.push(i.risks
    ? (i.risks.dataMissing
      ? "Fenolojik riskler kontrol edilemedi: tahmin verisi yok."
      : `Fenolojik riskler kontrol edildi (${i.risks.stage === "Sezon dışı" ? "ürün şu an ekili değil" : `${i.risks.stage.toLocaleLowerCase("tr")} evresi`}): ${
        i.risks.risks.length ? i.risks.risks.map((r) => `${RISK_LABEL[r.type]} (${r.level === "YUKSEK" ? "yüksek" : "orta"})`).join(", ") : "aktif uyarı yok"}.`)
    : "Risk modülü kapalı.");
  const alt = i.alternatives?.alternatives[0];
  steps.push(alt ? `Sürdürülebilir alternatif belirlendi: ${alt.name} (tahmini %${alt.savingPct} su tasarrufu).` : "Su baskısı olmadığı veya daha az su isteyen uygun ürün bulunmadığı için alternatif önerilmedi.");
  steps.push(`${i.mode === "ai" ? "Yapay zekâ (Groq)" : "Kural tabanlı motor"} ${i.decisions} karar önerisi oluşturdu; güvenlik kurallarıyla denetlendi.`);
  return steps;
}
