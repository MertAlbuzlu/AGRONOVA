// Crop-specific early warnings (growth stage × forecast) and the 48-hour operation window. Pure functions.
// Stages are derived from the crop calendar (planting and harvest months), so they are approximate.
import { RULES, type OperationType } from "../config/agriRules";
import type { DayWeather } from "../engine/engine";
import type { ProductSuitability } from "../domain/profile";
import { seasonalRainShare } from "../domain/water";

export type GrowthStage = "Ekim" | "Çimlenme" | "Çiçeklenme" | "Olgunlaşma" | "Hasat" | "Kış dinlenmesi" | "Sezon dışı";
export type RiskType = "DON" | "ASIRI_SICAKLIK" | "KURAKLIK" | "SIDDETLI_YAGIS" | "GELISIM_BASKISI";
export type RiskLevel = "ORTA" | "YUKSEK";
export const RISK_LABEL: Record<RiskType, string> = { DON: "Don", ASIRI_SICAKLIK: "Aşırı sıcaklık", KURAKLIK: "Kuraklık", SIDDETLI_YAGIS: "Şiddetli yağış", GELISIM_BASKISI: "Gelişim baskısı" };

export interface AgriRisk {
  type: RiskType; level: RiskLevel; crop: string; stage: GrowthStage;
  date: string; condition: string; basis: string; action: string; message: string;
}

const inMonths = (m: number, months: readonly number[]) => months.includes(m);

/** Approximate growth stage of a crop in a month, from its planting and harvest months. */
export function stageOf(p: Pick<ProductSuitability, "crop" | "calendar">, month: number): GrowthStage {
  const { plantingMonths: P, harvestMonths: H } = p.calendar;
  if (inMonths(month, H)) return "Hasat";
  if (p.crop.method === "fidan") {
    const flower = RULES.risk.perennialFloweringMonths;
    if (inMonths(month, flower)) return "Çiçeklenme";
    const h0 = H[0] ?? 9;
    const afterFlower = (month - flower[flower.length - 1] + 12) % 12, untilHarvest = (h0 - flower[flower.length - 1] + 12) % 12;
    return afterFlower > 0 && afterFlower < untilHarvest ? "Olgunlaşma" : "Kış dinlenmesi";
  }
  if (!P.length) return "Sezon dışı";
  if (inMonths(month, P)) return "Ekim";
  const m0 = P[0], h0 = H[0] ?? (m0 + 4);
  const L = (h0 - m0 + 12) % 12 || 12;
  const e = (month - m0 + 12) % 12;
  if (e >= L) return "Sezon dışı";
  const f = e / L, split = RULES.risk.stageSplit;
  return f < split.germination ? "Çimlenme" : f < split.flowering ? "Çiçeklenme" : "Olgunlaşma";
}

const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long" });
const LEVEL_WORD: Record<RiskLevel, string> = { ORTA: "orta", YUKSEK: "yüksek" };

export interface RiskReport { stage: GrowthStage; risks: AgriRisk[]; dataMissing: boolean; source: string }

export function cropRisks(p: ProductSuitability | null, days: DayWeather[] | null, today = new Date()): RiskReport {
  const stage = p ? stageOf(p, today.getMonth() + 1) : "Sezon dışı";
  if (!p || !days?.length) return { stage, risks: [], dataMissing: true, source: "Open-Meteo 16 günlük tahmin alınamadı" };
  const r = RULES.risk;
  const name = p.crop.name;
  const risks: AgriRisk[] = [];
  const acute = days.slice(0, r.acuteHorizonDays);
  const hours = r.acuteHorizonDays * 24;
  const add = (type: RiskType, level: RiskLevel, day: DayWeather, condition: string, action: string, sentence: string) =>
    risks.push({ type, level, crop: name, stage, date: day.date, condition, basis: `Open-Meteo günlük tahmin, ${fmtDay(day.date)}`, action, message: sentence });

  const coldest = acute.reduce((a, b) => (b.tmin < a.tmin ? b : a));
  if (stage === "Kış dinlenmesi" || stage === "Sezon dışı") {
    if (stage === "Kış dinlenmesi" && coldest.tmin <= p.crop.absMinTol + 3)
      add("DON", "YUKSEK", coldest, `${coldest.tmin} °C (dayanım sınırı ${p.crop.absMinTol} °C)`, "Genç fidanları sarın, gövdeye kireç badanası yapın.",
        `Önümüzdeki ${hours} saatte beklenen ${coldest.tmin} °C, ${name} için kış soğuğu dayanım sınırına çok yakın.`);
    return { stage, risks, dataMissing: false, source: "Open-Meteo 16 günlük tahmin" };
  }
  const sensitiveFrost = (r.sensitiveToFrost as readonly string[]).includes(stage);
  if (sensitiveFrost && coldest.tmin <= r.frostWarnC) {
    const level: RiskLevel = coldest.tmin <= r.frostKillC ? "YUKSEK" : "ORTA";
    add("DON", level, coldest, `En düşük ${coldest.tmin} °C`, "Don gecesi sulama, örtü (agril/naylon) veya rüzgâr makinesiyle koruyun; erken ekimleri erteleyin.",
      `Önümüzdeki ${hours} saatte beklenen ${coldest.tmin} °C sıcaklık, ${name} ürününün ${stage.toLocaleLowerCase("tr")} evresi için ${LEVEL_WORD[level]} don riski oluşturuyor.`);
  }
  const hottest = acute.reduce((a, b) => (b.tmax > a.tmax ? b : a));
  if (hottest.tmax >= r.heatWarnC && ((r.heatSensitive as readonly string[]).includes(stage) || hottest.tmax >= r.heatStressC)) {
    const level: RiskLevel = hottest.tmax >= r.heatStressC && (r.heatSensitive as readonly string[]).includes(stage) ? "YUKSEK" : "ORTA";
    add("ASIRI_SICAKLIK", level, hottest, `En yüksek ${hottest.tmax} °C`, "Sulamayı sabah erken yapın; öğle sıcağında ilaçlama ve gübreleme yapmayın.",
      `Önümüzdeki ${hours} saatte beklenen ${hottest.tmax} °C, ${name} ürününün ${stage.toLocaleLowerCase("tr")} evresinde ${LEVEL_WORD[level]} sıcaklık stresi yaratabilir.`);
  }
  const wettest = acute.reduce((a, b) => (b.precip > a.precip ? b : a));
  if (wettest.precip >= r.heavyRainWarnMm) {
    const level: RiskLevel = wettest.precip >= r.heavyRainMm && (r.rainSensitive as readonly string[]).includes(stage) ? "YUKSEK" : "ORTA";
    add("SIDDETLI_YAGIS", level, wettest, `${wettest.precip} mm/gün yağış`, "Drenaj kanallarını açın; ekim, hasat ve ilaçlamayı yağış sonrasına bırakın.",
      `${fmtDay(wettest.date)} beklenen ${wettest.precip} mm yağış, ${name} ürününün ${stage.toLocaleLowerCase("tr")} evresinde ${LEVEL_WORD[level]} risk oluşturuyor.`);
  }
  const horizon = days.slice(0, r.droughtHorizonDays);
  const deficit = Math.round(horizon.reduce((s, d) => s + d.et0 - d.precip, 0));
  if (deficit >= r.droughtDeficitWarnMm) {
    const level: RiskLevel = deficit >= r.droughtDeficitHighMm ? "YUKSEK" : "ORTA";
    add("KURAKLIK", level, horizon[horizon.length - 1], `${horizon.length} günde buharlaşma yağıştan ${deficit} mm fazla`, "Toprak nemini kontrol edin; damla sulama ve malçla suyu verimli kullanın.",
      `Önümüzdeki ${horizon.length} günde su açığı ${deficit} mm: ${name} ${stage.toLocaleLowerCase("tr")} evresinde ${LEVEL_WORD[level]} kuraklık riski altında.`);
  }
  // Cold stall only for spring/summer crops; winter-sown crops are meant to sit through the cold.
  const winterSown = seasonalRainShare(p.crop.method, p.calendar.plantingMonths) >= 0.6;
  const week = days.slice(0, 7);
  const mean = week.reduce((s, d) => s + (d.tmax + d.tmin) / 2, 0) / week.length;
  if (!winterSown && (stage === "Çimlenme" || stage === "Çiçeklenme") && mean < r.growthColdC)
    add("GELISIM_BASKISI", "ORTA", week[0], `7 günlük ortalama ${mean.toFixed(1)} °C`, "Ekimi/dikimi sıcaklık yükselene kadar erteleyin; fideleri örtü altında tutun.",
      `Önümüzdeki hafta ortalama ${mean.toFixed(1)} °C: ${name} ${stage.toLocaleLowerCase("tr")} evresinde gelişimi yavaşlayabilir.`);
  return { stage, risks: risks.sort((a, b) => (a.level === b.level ? 0 : a.level === "YUKSEK" ? -1 : 1)), dataMissing: false, source: "Open-Meteo 16 günlük tahmin" };
}

// ---------- 48-hour operation window ----------
// code (WMO weather code), cape (J/kg) and soilMoisture (m³/m³, 3–9 cm model) are optional: older cached forecasts lack them.
export interface HourWeather { time: string; temp: number; humidity: number; wind: number; precipProb: number | null; precip: number; code?: number | null; cape?: number | null; soilMoisture?: number | null }
export type WindowStatus = "UYGUN" | "DIKKATLI" | "UYGUN_DEGIL";
export const WINDOW_LABEL: Record<WindowStatus, string> = { UYGUN: "Uygun", DIKKATLI: "Dikkatli", UYGUN_DEGIL: "Uygun değil" };

export function rateHour(h: HourWeather, next: HourWeather[], op: OperationType): { status: WindowStatus; reasons: string[] } {
  const o = RULES.operations[op];
  const bad: string[] = [], careful: string[] = [];
  const prob = h.precipProb ?? (h.precip > 0 ? 100 : 0);
  if (h.precip > 0 || prob > o.precipProbMax) bad.push(`yağış olasılığı %${prob}`);
  else if (next.slice(0, o.rainFreeAfterH).some((x) => (x.precipProb ?? 0) > o.precipProbMax || x.precip > 0)) bad.push(`${o.rainFreeAfterH} saat içinde yağış bekleniyor`);
  if (h.wind > o.windMax) bad.push(`rüzgâr ${Math.round(h.wind)} km/s`);
  else if (h.wind > o.windIdealMax) careful.push(`rüzgâr ${Math.round(h.wind)} km/s`);
  else if (h.wind < o.windMin) careful.push(`rüzgâr çok zayıf (${Math.round(h.wind)} km/s), sürüklenme/inversiyon riski`);
  if (h.temp > o.tempMax || h.temp < o.tempMin) bad.push(`sıcaklık ${Math.round(h.temp)} °C`);
  else if (h.temp > o.tempIdealMax || h.temp < o.tempIdealMin) careful.push(`sıcaklık ${Math.round(h.temp)} °C`);
  if (h.humidity < o.humidityMin) careful.push(`nem %${Math.round(h.humidity)}`);
  else if (h.humidity > o.humidityMax) careful.push(`nem yüksek (%${Math.round(h.humidity)})`);
  return bad.length ? { status: "UYGUN_DEGIL", reasons: bad } : careful.length ? { status: "DIKKATLI", reasons: careful } : { status: "UYGUN", reasons: [] };
}

export interface OperationInterval { from: string; to: string; status: WindowStatus; reasons: string[] }
export interface OperationWindow { available: boolean; op: OperationType; intervals: OperationInterval[]; summary: string; source: string }

const hourOf = (iso: string) => Number(iso.slice(11, 13));
const dayWord = (iso: string, now: Date) => {
  const d = new Date(iso.slice(0, 10) + "T00:00:00"), t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((d.getTime() - t.getTime()) / 864e5);
  return diff === 0 ? "Bugün" : diff === 1 ? "Yarın" : d.toLocaleDateString("tr-TR", { weekday: "long" });
};
const hhmm = (iso: string) => iso.slice(11, 16).replace(":", ".");

/** Groups the next 48 working hours into UYGUN / DIKKATLI / UYGUN_DEGIL intervals. Never invents hours: no data → available false. */
export function operationWindows(hours: HourWeather[] | null, op: OperationType, now = new Date()): OperationWindow {
  const source = "Open-Meteo saatlik tahmin (rüzgâr, nem, yağış olasılığı, sıcaklık)";
  if (!hours?.length) return { available: false, op, intervals: [], summary: "Saatlik tahmin alınamadı; uygun zaman aralığı hesaplanamıyor.", source };
  const { from, to } = RULES.workHours;
  const nowKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}T${String(now.getHours()).padStart(2, "0")}`;
  const intervals: OperationInterval[] = [];
  hours.slice(0, 48).forEach((h, i) => {
    if (h.time.slice(0, 13) < nowKey || hourOf(h.time) < from || hourOf(h.time) >= to) return;
    const r = rateHour(h, hours.slice(i + 1), op);
    const end = new Date(new Date(h.time).getTime() + 3600e3);
    const endIso = `${h.time.slice(0, 11)}${String(end.getHours()).padStart(2, "0")}:00`;
    const last = intervals[intervals.length - 1];
    if (last && last.status === r.status && last.to === h.time.slice(0, 16)) { last.to = endIso; r.reasons.forEach((x) => !last.reasons.includes(x) && last.reasons.push(x)); }
    else intervals.push({ from: h.time.slice(0, 16), to: endIso, status: r.status, reasons: r.reasons });
  });
  const label = RULES.operations[op].label;
  const good = intervals.find((x) => x.status === "UYGUN");
  const badAfter = good && intervals.find((x) => x.status === "UYGUN_DEGIL" && x.from > good.from);
  const summary = good
    ? `${dayWord(good.from, now)} ${hhmm(good.from)}–${hhmm(good.to)} arası ${label.toLocaleLowerCase("tr")} için koşullar uygun.` + (badAfter ? ` ${dayWord(badAfter.from, now)} ${hhmm(badAfter.from)} sonrasında ${badAfter.reasons[0]} nedeniyle önerilmiyor.` : "")
    : intervals.length ? `Önümüzdeki 48 saatte ${label.toLocaleLowerCase("tr")} için tam uygun bir aralık yok${intervals.some((x) => x.status === "DIKKATLI") ? "; dikkatli uygulanabilecek saatler işaretlendi" : ""}.` : "Önümüzdeki 48 saatte çalışma saatlerine ait veri yok.";
  return { available: true, op, intervals, summary, source };
}
