// The 11 assessed risks (harvest, pruning, soil fertiliser, plant health, hail, salinity, erosion, flooding).
// Each risk has its own rule in config/agriRules.ts (RULES.riskCatalog). Pure functions.
// A risk whose inputs do not exist is returned as VERI_YOK with the missing inputs named: no score is invented.
import { RISK_LABELS, RULES, type AssessedRisk } from "../config/agriRules";
import type { DayWeather, Soil } from "../engine/engine";
import type { ProductSuitability } from "../domain/profile";
import { MONTH_NAMES } from "../domain/calendar";
import { operationWindows, stageOf, type GrowthStage, type HourWeather, type OperationWindow } from "./agriRiskService";

export type Level = "DUSUK" | "ORTA" | "YUKSEK" | "KRITIK";
export const LEVEL_LABEL: Record<Level, string> = { DUSUK: "Düşük", ORTA: "Orta", YUKSEK: "Yüksek", KRITIK: "Kritik" };
export type AssessmentStatus = "OK" | "VERI_YOK" | "UYGULANMAZ";
export type Confidence = "Yüksek" | "Orta" | "Düşük";

export interface RiskAssessment {
  kind: AssessedRisk; label: string; status: AssessmentStatus; level: Level | null;
  crop: string | null; stage: GrowthStage | null;
  reason: string; data: string[]; action: string;
  window: OperationWindow | null; windowText: string;
  confidence: Confidence | null; missing: string[];
}
export interface RiskInput { crop: ProductSuitability | null; days: DayWeather[] | null; hours: HourWeather[] | null; soil: Soil | null; today?: Date }

const ORDER: Level[] = ["DUSUK", "ORTA", "YUKSEK", "KRITIK"];
const higher = (a: Level, b: Level) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a);
const shift = (l: Level, n: number, cap: Level = "KRITIK") => ORDER[Math.min(ORDER.indexOf(cap), Math.max(0, ORDER.indexOf(l) + n))];
const round1 = (x: number) => Math.round(x * 10) / 10;
const total = (xs: number[]) => round1(xs.reduce((s, x) => s + x, 0));
const nums = (xs: (number | null | undefined)[]) => xs.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
const inList = (x: string | null, list: readonly string[]) => !!x && list.includes(x);
const hasHours = (h: HourWeather[] | null): h is HourWeather[] => !!h?.length;
const hasDays = (d: DayWeather[] | null): d is DayWeather[] => !!d?.length;
const rain48 = (i: RiskInput) => (hasHours(i.hours) ? total(i.hours.slice(0, 48).map((h) => h.precip)) : hasDays(i.days) ? total(i.days.slice(0, 2).map((d) => d.precip)) : null);
const rain72 = (i: RiskInput) => (hasDays(i.days) ? total(i.days.slice(0, 3).map((d) => d.precip)) : null);
const soilSeries = (i: RiskInput) => nums((i.hours ?? []).map((h) => h.soilMoisture));
const realSoil = (s: Soil | null) => (s && !s.source.startsWith("varsayılan") ? s : null);
const winText = (w: OperationWindow | null) => w?.summary ?? "Saatlik tahmin yok; zaman aralığı hesaplanamadı.";
const OM_H = "Open-Meteo saatlik tahmin", OM_D = "Open-Meteo 16 günlük tahmin";

type Body = Omit<RiskAssessment, "kind" | "label" | "crop" | "stage">;
const noData = (reason: string, missing: string[], action = "Veri geldiğinde yeniden değerlendirin."): Body =>
  ({ status: "VERI_YOK", level: null, reason, data: [], action, window: null, windowText: "—", confidence: null, missing });
const notApplicable = (reason: string): Body =>
  ({ status: "UYGULANMAZ", level: null, reason, data: [], action: "—", window: null, windowText: "—", confidence: null, missing: [] });
const NO_CROP = noData("Ürün seçilmedi; ürüne ve gelişim evresine bağlı risk hesaplanamaz.", ["seçili ürün"], "Haritadan veya panelden bir ürün seçin.");

type Ctx = { i: RiskInput; stage: GrowthStage | null; name: string };
const EVAL: Record<AssessedRisk, (c: Ctx) => Body> = {
  hasat({ i, stage, name }) {
    const r = RULES.riskCatalog.hasat;
    if (!i.crop) return NO_CROP;
    if (stage !== "Hasat") {
      const months = i.crop.calendar.harvestMonths.map((m) => MONTH_NAMES[m - 1]).join(", ") || "bilinmiyor";
      return { status: "OK", level: "DUSUK", reason: `Şu an ${name} için hasat dönemi değil (hasat ayları: ${months}).`, data: ["Ürün takvimi (ekim/hasat ayları)"],
        action: "Hasat ayı yaklaştığında yeniden bakın.", window: null, windowText: "Hasat döneminde hesaplanır.", confidence: "Orta", missing: [] };
    }
    const r72 = rain72(i);
    if (r72 == null && !hasHours(i.hours)) return noData("Yağış ve nem tahmini alınamadı.", ["16 günlük tahmin", "saatlik tahmin"]);
    let level: Level = r72 == null ? "DUSUK" : r72 >= r.rainCriticalMm72h ? "KRITIK" : r72 >= r.rainHeavyMm72h ? "YUKSEK" : r72 >= r.rainMm72h ? "ORTA" : "DUSUK";
    const reasons = r72 != null && r72 >= r.rainMm72h ? [`3 günde ${r72} mm yağış bekleniyor (ürün ıslanır, tane/meyve kalitesi düşer)`] : [];
    const w = hasHours(i.hours) ? operationWindows(i.hours, "hasat", i.today) : null;
    const humid = hasHours(i.hours) ? i.hours.filter((h) => h.humidity > r.humidHourPct).length : null;
    if (w?.available && !w.intervals.some((x) => x.status === "UYGUN")) { level = higher(level, "ORTA"); reasons.push("48 saatte hasat için tam uygun saat yok"); }
    return {
      status: "OK", level, reason: reasons.length ? reasons.join("; ") + "." : "Hasat döneminde; önümüzdeki günlerde yağış ve nem hasada engel görünmüyor.",
      data: [...(r72 != null ? [`${OM_D}: 3 günlük yağış ${r72} mm`] : []), ...(humid != null ? [`${OM_H}: ${humid} saat nem > %${r.humidHourPct}`] : [])],
      action: level === "DUSUK" ? "Uygun saatlerde hasada başlayın." : "Hasadı yağış öncesine çekin veya yağış sonrası ürün kuruyunca yapın; hasat edilen ürünü kapalı alanda kurutun.",
      window: w, windowText: winText(w), confidence: "Orta", missing: hasHours(i.hours) ? [] : ["saatlik tahmin"],
    };
  },

  budama({ i, stage, name }) {
    const r = RULES.riskCatalog.budama;
    if (!i.crop) return NO_CROP;
    if (i.crop.crop.method !== "fidan") return notApplicable(`${name} tek yıllık bir ürün; budama yapılmaz.`);
    const tmins = hasDays(i.days) ? i.days.slice(0, 3).map((d) => d.tmin) : hasHours(i.hours) ? i.hours.map((h) => h.temp) : [];
    if (!tmins.length) return noData("Sıcaklık tahmini alınamadı; don riski bilinmeden budama değerlendirilemez.", ["sıcaklık tahmini"]);
    const tmin = Math.min(...tmins), r48 = rain48(i) ?? 0;
    const reasons: string[] = [];
    let level: Level = tmin <= r.severeFrostC ? "KRITIK" : tmin <= r.hardFrostC ? "YUKSEK" : tmin <= r.frostC ? "ORTA" : "DUSUK";
    if (level !== "DUSUK") reasons.push(`3 gün içinde ${tmin} °C don (taze budama yaraları dondan zarar görür)`);
    if (r48 >= r.rainMm48h) { level = higher(level, "ORTA"); reasons.push(`48 saatte ${r48} mm yağış (yaralardan hastalık girişi)`); }
    if (inList(stage, r.activeStages)) { level = higher(level, "ORTA"); reasons.push(`${stage?.toLocaleLowerCase("tr")} evresi: ağır budama zamanı değil, yalnızca hafif yaz budaması`); }
    const w = hasHours(i.hours) ? operationWindows(i.hours, "budama", i.today) : null;
    return {
      status: "OK", level,
      reason: reasons.length ? reasons.join("; ") + "." : `Don ve yağış beklenmiyor${stage === "Kış dinlenmesi" ? "; ağaç dinlenme döneminde, budama için uygun dönem" : ""}.`,
      data: [`${hasDays(i.days) ? OM_D : OM_H}: en düşük ${tmin} °C`, `48 saatlik yağış ${r48} mm`, `Gelişim evresi: ${stage ?? "—"} (ürün takviminden)`],
      action: level === "DUSUK" ? "Uygun saatlerde budayın; büyük kesitlere macun sürün." : "Budamayı don ve yağış geçtikten sonraya bırakın; kesitleri macunla kapatın.",
      window: w, windowText: winText(w), confidence: "Orta", missing: hasHours(i.hours) ? [] : ["saatlik tahmin"],
    };
  },

  topraktanGubre({ i }) {
    const r = RULES.riskCatalog.topraktanGubre;
    const r48 = rain48(i);
    if (r48 == null) return noData("Yağış tahmini alınamadı.", ["saatlik/günlük yağış tahmini"]);
    const sm = soilSeries(i), smMean = sm.length ? round1(sm.reduce((s, x) => s + x, 0) / sm.length * 100) / 100 : null;
    const temps = hasHours(i.hours) ? i.hours.map((h) => h.temp) : [];
    const tMean = temps.length ? round1(temps.reduce((s, x) => s + x, 0) / temps.length) : null;
    const reasons: string[] = [];
    let level: Level = r48 >= r.leachCriticalMm48h ? "KRITIK" : r48 >= r.leachHighMm48h ? "YUKSEK" : r48 >= r.leachMm48h ? "ORTA" : "DUSUK";
    if (level !== "DUSUK") reasons.push(`48 saatte ${r48} mm yağış: gübre yıkanıp kök bölgesinden uzaklaşabilir veya yüzey akışıyla kaybolabilir`);
    if (smMean != null && smMean >= r.wetSoil) { level = higher(level, "ORTA"); reasons.push(`toprak nemi çok yüksek (${smMean} m³/m³): yıkanma ve makine girişi sorunu`); }
    if (smMean != null && smMean <= r.drySoil && r48 < r.dryRainMm48h) { level = higher(level, "ORTA"); reasons.push(`toprak kuru (${smMean} m³/m³) ve yağış yok: gübre çözünmez`); }
    if (tMean != null && tMean < r.coldMeanC) { level = higher(level, "ORTA"); reasons.push(`ortalama ${tMean} °C: bitkinin besin alımı yavaş`); }
    const w = hasHours(i.hours) ? operationWindows(i.hours, "topraktanGubre", i.today) : null;
    return {
      status: "OK", level, reason: reasons.length ? reasons.join("; ") + "." : "Yağış, toprak nemi ve sıcaklık gübre uygulamasına uygun.",
      data: [`48 saatlik yağış ${r48} mm`, ...(smMean != null ? [`Toprak nemi (3–9 cm, model) ort. ${smMean} m³/m³`] : []), ...(tMean != null ? [`48 saat ort. sıcaklık ${tMean} °C`] : [])],
      action: level === "DUSUK" ? "Gübreyi uygulayın; mümkünse toprağa karıştırın." : "Uygulamayı yağış geçene ve toprak tava gelene kadar erteleyin; kuru toprakta uygulamadan sonra sulayın.",
      window: w, windowText: winText(w), confidence: sm.length ? "Orta" : "Düşük", missing: sm.length ? [] : ["toprak nemi"],
    };
  },

  mantar({ i, stage }) {
    const r = RULES.riskCatalog.mantar;
    if (!i.crop) return NO_CROP;
    if (stage === "Sezon dışı") return notApplicable("Ürün şu an tarlada değil (sezon dışı).");
    if (!hasHours(i.hours)) return noData("Saatlik nem ve sıcaklık tahmini alınamadı.", ["saatlik nem", "saatlik sıcaklık"]);
    let run = 0, best = 0, count = 0;
    for (const h of i.hours.slice(0, 48)) {
      const wet = (h.humidity >= r.rhMin || h.precip > 0) && h.temp >= r.tMin && h.temp <= r.tMax;
      run = wet ? run + 1 : 0; best = Math.max(best, run); if (wet) count++;
    }
    let level: Level = best >= r.yuksekHours ? "YUKSEK" : best >= r.ortaHours ? "ORTA" : "DUSUK";
    const sensitive = inList(stage, r.sensitiveStages);
    if (sensitive && level !== "DUSUK") level = shift(level, 1);
    if (stage === "Kış dinlenmesi") level = shift(level, -1);
    const w = operationWindows(i.hours, "ilaclama", i.today);
    return {
      status: "OK", level,
      reason: level === "DUSUK" ? "Mantar gelişimi için gereken uzun ıslak ve ılık dönem görünmüyor."
        : `Art arda ${best} saat yüksek nem/yağış ve ${r.tMin}–${r.tMax} °C sıcaklık: mantar sporlarının çimlenmesine elverişli${sensitive ? `; ${stage?.toLocaleLowerCase("tr")} evresi hassas` : ""}. Bu bir hastalık teşhisi değildir.`,
      data: [`${OM_H}: 48 saatte ${count} saat elverişli (nem ≥ %${r.rhMin} veya yağış)`, `En uzun kesintisiz süre ${best} saat`],
      action: level === "DUSUK" ? "Rutin tarla gözlemine devam edin." : "Yaprakları kontrol edin; gerekirse uygun saatte koruyucu (ruhsatlı) fungisit uygulayın, sık dikimi havalandırın.",
      window: level === "DUSUK" ? null : w, windowText: level === "DUSUK" ? "—" : `Koruyucu ilaçlama için: ${w.summary}`,
      confidence: "Orta", missing: ["yaprak ıslaklığı ölçümü (nemden tahmin edildi)"],
    };
  },

  kokCurumesi({ i, stage }) {
    const r = RULES.riskCatalog.kokCurumesi;
    if (!i.crop) return NO_CROP;
    if (stage === "Sezon dışı") return notApplicable("Ürün şu an tarlada değil (sezon dışı).");
    const sm = soilSeries(i);
    if (!sm.length) return noData("Toprak nemi verisi alınamadı; yalnızca yağıştan kök çürümesi sonucu çıkarılmadı.", ["toprak nemi", "drenaj durumu"]);
    const wetHours = sm.filter((x) => x >= r.wetSoil).length;
    const rain16 = hasDays(i.days) ? total(i.days.map((d) => d.precip)) : null;
    const level: Level = wetHours >= r.yuksekHours ? "YUKSEK" : wetHours >= r.ortaHours ? "ORTA" : "DUSUK";
    return {
      status: "OK", level,
      reason: (level === "DUSUK" ? "Toprakta uzun süreli su doygunluğu görünmüyor." : `48 saatin ${wetHours} saatinde toprak nemi ${r.wetSoil} m³/m³ üstünde (suya doygun toprak kökü havasız bırakır)` +
        (rain16 != null && rain16 >= r.rain16dMm ? `; 16 günde ${rain16} mm yağış da bekleniyor.` : ".")) + " Tahminidir: model toprak nemi, ölçüm değil.",
      data: [`Toprak nemi (3–9 cm, Open-Meteo model) en yüksek ${Math.max(...sm)} m³/m³`, ...(rain16 != null ? [`16 günlük yağış ${rain16} mm`] : [])],
      action: level === "DUSUK" ? "Sulamayı toprak nemine göre ayarlamaya devam edin." : "Sulamayı durdurun, drenaj kanallarını açın; su göllenen yerleri izleyin.",
      window: null, windowText: "—", confidence: "Düşük", missing: ["drenaj durumu", "tarla ölçümü"],
    };
  },

  zararli: () => noData(
    "Ürüne özgü zararlı tahmin modeli ve tuzak/sayım verisi yok; zararlı uyarısı üretilmedi.",
    ["zararlı gözlem/tuzak verisi", "ürüne özgü zararlı modeli"],
    "Tarlayı haftalık gözleyin; feromon/yapışkan tuzak kullanın; İl Tarım Müdürlüğü erken uyarı duyurularını izleyin.",
  ),

  hastalik({ i, stage }) {
    const r = RULES.riskCatalog.hastalik;
    if (!i.crop) return NO_CROP;
    if (stage === "Sezon dışı") return notApplicable("Ürün şu an tarlada değil (sezon dışı).");
    if (!hasDays(i.days) || i.days.length <= r.fromDay) return noData("Günlük tahmin alınamadı.", ["16 günlük tahmin"]);
    const span = i.days.slice(r.fromDay, r.toDay);
    const fav = span.filter((d) => d.precip >= r.rainMm && (d.tmax + d.tmin) / 2 >= r.tMin && (d.tmax + d.tmin) / 2 <= r.tMax);
    let level: Level = fav.length >= r.kritikDays ? "KRITIK" : fav.length >= r.yuksekDays ? "YUKSEK" : fav.length >= r.ortaDays ? "ORTA" : "DUSUK";
    const sensitive = inList(stage, r.sensitiveStages);
    if (!sensitive) level = shift(level, -1);
    return {
      status: "OK", level,
      reason: (fav.length ? `${r.fromDay + 1}.–${r.toDay}. günlerde ${fav.length} gün yağışlı ve ${r.tMin}–${r.tMax} °C (hastalık etmenlerinin yayılmasına elverişli)` : `${r.fromDay + 1}.–${r.toDay}. günlerde hastalığa elverişli yağışlı-ılık gün yok`) +
        `; evre: ${stage?.toLocaleLowerCase("tr") ?? "—"}${sensitive ? " (hassas)" : " (hassas değil)"}. İlk 48 saat Mantar hastalığı riskinde ayrıca değerlendirildi.`,
      data: [`${OM_D}: ${span.length} gün incelendi`, `Elverişli gün: ${fav.length}`],
      action: level === "DUSUK" ? "Rutin gözleme devam edin." : "Hastalıklı bitki artıklarını temizleyin, aşırı azot ve yağmurlama sulamadan kaçının; belirti görürseniz il müdürlüğüne danışın.",
      window: null, windowText: `${r.fromDay + 1}.–${r.toDay}. günler`, confidence: "Düşük", missing: ["hastalık gözlem verisi", "yaprak ıslaklığı"],
    };
  },

  dolu({ i, stage }) {
    const r = RULES.riskCatalog.dolu;
    const coded = (i.hours ?? []).filter((h) => typeof h.code === "number");
    if (!coded.length) return noData("Dolu/fırtına tahmin kodu alınamadı; yalnızca sıcaklık ve yağıştan dolu riski üretilmez.", ["hava durumu kodu (WMO)"]);
    const hail = coded.filter((h) => (r.hailCodes as readonly number[]).includes(h.code!));
    const storm = coded.filter((h) => h.code === r.stormCode && (h.cape ?? 0) >= r.stormCapeMin);
    let level: Level = hail.length ? "YUKSEK" : storm.length ? "ORTA" : "DUSUK";
    if (hail.length && inList(stage, r.damageStages)) level = "KRITIK";
    const first = (hail[0] ?? storm[0])?.time;
    return {
      status: "OK", level,
      reason: hail.length ? `Tahminde ${hail.length} saat dolulu gök gürültülü fırtına var${level === "KRITIK" ? `; ${stage?.toLocaleLowerCase("tr")} evresinde ürün zarar görebilir` : ""}.`
        : storm.length ? `Tahminde kuvvetli gök gürültülü fırtına var (CAPE ≥ ${r.stormCapeMin} J/kg); dolu olasılığı dışlanamaz.` : "48 saatlik tahminde dolu veya kuvvetli fırtına yok.",
      data: [`${OM_H}: hava durumu kodu (96/99 = dolulu fırtına)`, "CAPE (atmosfer kararsızlığı)"],
      action: level === "DUSUK" ? "Önlem gerekmiyor." : "Dolu ağlarını kapatın, hasadı öne almayı düşünün; MGM meteorolojik uyarılarını takip edin.",
      window: null, windowText: first ? `İlk riskli saat: ${first.slice(8, 10)}.${first.slice(5, 7)} ${first.slice(11, 16)}` : "—",
      confidence: "Düşük", missing: ["MGM resmî dolu uyarısı (model kodu kullanıldı)"],
    };
  },

  tuzluluk: () => noData(
    "Ölçülmüş toprak tuzluluğu (EC) verisi yok; SoilGrids'te EC katmanı bulunmuyor. Risk skoru üretilmedi.",
    ["toprak tuzluluğu / elektriksel iletkenlik (EC)", "sulama suyu tuzluluğu"],
    "Toprak analizi yaptırın (EC ve değişebilir sodyum); sonuçları İl Tarım Müdürlüğü ile değerlendirin.",
  ),

  erozyon({ i }) {
    const r = RULES.riskCatalog.erozyon;
    if (!hasHours(i.hours)) return noData("Saatlik yağış yoğunluğu alınamadı.", ["saatlik yağış", "arazi eğimi", "bitki örtüsü"]);
    const peak = round1(Math.max(...i.hours.map((h) => h.precip)));
    const soil = realSoil(i.soil);
    const erodible = !!soil && (soil.sand >= r.erodibleSandPct || soil.clay < r.erodibleClayBelowPct);
    let level: Level = peak >= r.veryIntenseMmH ? "YUKSEK" : peak >= r.intenseMmH ? "ORTA" : "DUSUK";
    if (erodible && level !== "DUSUK") level = shift(level, 1, "YUKSEK"); // never KRITIK: slope is unknown
    return {
      status: "OK", level,
      reason: (level === "DUSUK" ? `Yağış yoğunluğu düşük (en çok ${peak} mm/saat).` : `Saatte ${peak} mm'ye varan yoğun yağış toprağı taşıyabilir${erodible ? "; toprak dokusu aşınmaya yatkın" : ""}.`) + " Eğim verisi olmadığından tahminidir.",
      data: [`${OM_H}: en yüksek yağış ${peak} mm/saat`, ...(soil ? [`ISRIC SoilGrids: kum %${soil.sand}, kil %${soil.clay} (${soil.texture})`] : [])],
      action: level === "DUSUK" ? "Önlem gerekmiyor." : "Eğimli tarlada toprak işlemeyi erteleyin, eğime dik sürün; anız/örtü bitkisi bırakın.",
      window: null, windowText: "—", confidence: "Düşük", missing: ["arazi eğimi", "bitki örtüsü", ...(soil ? [] : ["toprak dokusu"])],
    };
  },

  suBaskini({ i }) {
    const r = RULES.riskCatalog.suBaskini;
    const r72 = rain72(i) ?? rain48(i);
    if (r72 == null) return noData("Yağış miktarı tahmini alınamadı.", ["yağış miktarı", "drenaj", "taşkın haritası"]);
    const sm = soilSeries(i), smMax = sm.length ? Math.max(...sm) : null;
    const saturated = smMax != null && smMax >= r.saturatedSoil;
    // Amounts only, never the probability; without drainage/flood maps the level stays at most YUKSEK.
    const level: Level = r72 >= r.yuksekMm72h && saturated ? "YUKSEK" : r72 >= r.ortaMm72h ? "ORTA" : "DUSUK";
    return {
      status: "OK", level,
      reason: (level === "DUSUK" ? `3 günlük yağış ${r72} mm; su baskınına yol açacak miktar beklenmiyor.` : `3 günde ${r72} mm yağış${saturated ? " ve suya doygun toprak" : ""}: düşük kotlu ve drenajı zayıf tarlalarda su birikebilir.`) + " Kesin su baskını uyarısı değildir.",
      data: [`${OM_D}: 3 günlük yağış ${r72} mm`, ...(smMax != null ? [`Toprak nemi (model) en yüksek ${smMax} m³/m³`] : [])],
      action: level === "DUSUK" ? "Önlem gerekmiyor." : "Drenaj kanallarını temizleyin, dere kenarı tarlalarda ekipman ve hayvanları yükseğe alın; AFAD/MGM uyarılarını izleyin.",
      window: null, windowText: "—", confidence: "Düşük", missing: ["drenaj durumu", "taşkın haritası / resmî uyarı", ...(sm.length ? [] : ["toprak nemi"])],
    };
  },
};

export function assessRisk(kind: AssessedRisk, i: RiskInput): RiskAssessment {
  const today = i.today ?? new Date();
  const stage = i.crop ? stageOf(i.crop, today.getMonth() + 1) : null;
  const name = i.crop?.crop.name ?? "";
  let body: Body;
  try { body = EVAL[kind]({ i: { ...i, today }, stage, name }); }
  catch { body = noData("Bu risk hesaplanırken veri hatası oluştu.", ["geçerli tahmin verisi"]); } // bad/partial data must not crash the panel
  return { kind, label: RISK_LABELS[kind], crop: i.crop?.crop.name ?? null, stage, ...body };
}

export const assessAllRisks = (i: RiskInput) =>
  Object.fromEntries((Object.keys(RISK_LABELS) as AssessedRisk[]).map((k) => [k, assessRisk(k, i)])) as Record<AssessedRisk, RiskAssessment>;
