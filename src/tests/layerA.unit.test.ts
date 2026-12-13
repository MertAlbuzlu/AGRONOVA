// LAYER A — unit tests: every computation with normal input, edge values (0, negatives, extreme rain, empty arrays,
// null/undefined, unknown province/crop) and the failure paths of the data and AI services (429, 500, network, bad JSON).
// Expectations describe correct behaviour; a failing test here is a finding, not something to relax.
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgriData } from "../engine/planting";
import type { ClimateSummary, DayWeather } from "../engine/engine";
import { DEFAULT_SOIL, forecastYield, planFertilizer, planIrrigation, rankCrops, stageOn, suitability, textureOf } from "../engine/engine";
import { CROPS, cropById } from "../data/crops";
import { buildProvinceProfile, selectionReducer } from "../domain/profile";
import { computeWaterBalance, seasonalRainShare } from "../domain/water";
import { periodLabel, seasonOrder, timeline } from "../domain/calendar";
import { analyzeDrought, lowerWaterAlternatives, nationalOverview, sustainabilityKpis } from "../modules/waterDroughtService";
import { compareCrops, monthsUntilPlanting, scoreCrop } from "../modules/cropComparisonService";
import { cropRisks, operationWindows, rateHour, stageOf, type HourWeather } from "../modules/agriRiskService";
import { assessAllRisks } from "../modules/riskCatalogService";
import { applyScenario, runScenario } from "../modules/climateScenarioService";
import { analyzeIrrigation } from "../modules/irrigationAnalysisService";
import { analyzeHistory } from "../modules/historyService";
import { checkNumbers } from "../modules/numberCheck";
import { parseAdvisorReply, ruleBasedAnswer } from "../modules/aiAdvisorService";
import { deriveDashboard } from "../modules/dashboard";
import { cropColor, legendFor, scale, shareToT, weatherColor } from "../map/layers";
import { describeError, readText } from "../ai/groq";
import { failureText } from "../ai/bridge";
import { provincesInText, cropsInText } from "../ai/context";
import { titleOf, upsertChat, whenText } from "../ai/chatStore";
import { dative, ablative } from "../modules/tr";

const read = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}`, "utf8"));
const agri: AgriData = { ...read("agri.json"), catalog: read("catalog.json").crops, groups: read("catalog.json").groups };
const provinces = read("provinces.json").provinces as { name: string; climate: { now: ClimateSummary; y2050: ClimateSummary } }[];
const climateOf = (n: string) => provinces.find((p) => p.name === n)!.climate;
const finite = (x: unknown) => typeof x === "number" && Number.isFinite(x);
const day = (date: string, o: Partial<DayWeather> = {}): DayWeather => ({ date, tmax: 20, tmin: 8, precip: 0, et0: 3, ...o });
const days16 = (o: Partial<DayWeather> = {}, start = "2026-05-01") => Array.from({ length: 16 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return day(d.toISOString().slice(0, 10), o); });
const hour = (time: string, o: Partial<HourWeather> = {}): HourWeather => ({ time, temp: 18, humidity: 60, wind: 6, precipProb: 0, precip: 0, ...o });
const ZERO: ClimateSummary = { meanTemp: 0, annualPrecip: 0, annualEt0: 0, gdd10: 0, frostDays: 0, hotDays: 0, absMin: 0 };

describe("A1 engine: suitability, ranking, stages, irrigation, yield, fertiliser", () => {
  it("suitability stays within 0-100 for every crop, also in extreme climates", () => {
    const extremes: ClimateSummary[] = [ZERO, { ...ZERO, meanTemp: -15, absMin: -45 }, { ...ZERO, meanTemp: 35, hotDays: 300, annualPrecip: 5000, annualEt0: 2500, gdd10: 9000 }];
    for (const c of extremes) for (const crop of CROPS) {
      const s = suitability(crop, c);
      expect(finite(s.score)).toBe(true);
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(s.score).toBeLessThanOrEqual(100);
    }
  });
  it("rankCrops returns every crop, sorted", () => {
    const r = rankCrops(climateOf("Konya").now);
    expect(r).toHaveLength(CROPS.length);
    for (let i = 1; i < r.length; i++) expect(r[i - 1].score).toBeGreaterThanOrEqual(r[i].score);
  });
  it("stageOn gives a valid stage and Kc for every crop on every day of the year", () => {
    for (const crop of CROPS) for (let m = 0; m < 12; m++) {
      const st = stageOn(crop, new Date(2026, m, 15));
      expect(["başlangıç", "gelişme", "orta", "son", "sezon dışı"]).toContain(st.stage);
      expect(finite(st.kc)).toBe(true);
      expect(st.kc).toBeGreaterThanOrEqual(0);
    }
  });
  it("planIrrigation: empty forecast gives zeros, never NaN", () => {
    const p = planIrrigation(cropById("maize"), DEFAULT_SOIL, [], null, "damla");
    for (const k of ["totalNet", "totalGross", "traditionalGross", "savedM3PerHa", "etcTotal", "etaRainfed"] as const) expect(finite(p[k])).toBe(true);
    expect(p.days).toEqual([]);
  });
  it("planIrrigation: extreme rain means no irrigation; negative temperatures do not break it", () => {
    const wet = planIrrigation(cropById("maize"), DEFAULT_SOIL, days16({ precip: 200 }, "2026-07-01"), 0.3, "salma");
    expect(wet.totalNet).toBe(0);
    const cold = planIrrigation(cropById("wheat"), DEFAULT_SOIL, days16({ tmax: -5, tmin: -20, et0: 0 }, "2026-01-05"), null, "damla");
    expect(cold.totalGross).toBeGreaterThanOrEqual(0);
  });
  it("planIrrigation: soil moisture above field capacity or negative does not produce negative depletion", () => {
    for (const sm of [-1, 0, 0.9, 5]) {
      const p = planIrrigation(cropById("maize"), DEFAULT_SOIL, days16({}, "2026-07-01"), sm, "damla");
      for (const d of p.days) { expect(d.depletion).toBeGreaterThanOrEqual(0); expect(finite(d.depletion)).toBe(true); }
    }
  });
  it("forecastYield: rainfed never above irrigated, both >= 0", () => {
    for (const crop of CROPS) {
      const plan = planIrrigation(crop, DEFAULT_SOIL, days16({ tmax: 38, et0: 8 }, "2026-07-01"), null, "damla");
      const y = forecastYield(crop, 70, plan);
      expect(y.rainfed).toBeGreaterThanOrEqual(0);
      expect(y.rainfed).toBeLessThanOrEqual(y.withPlan + 1e-9);
    }
  });
  it("planFertilizer: zero or negative yield target gives no negative recommendation", () => {
    for (const t of [0, -5]) {
      const f = planFertilizer(cropById("wheat"), DEFAULT_SOIL, t, days16({}, "2026-11-01"), stageOn(cropById("wheat"), new Date(2026, 10, 15)));
      expect(f.recommendKgHa).toBeGreaterThanOrEqual(0);
    }
  });
  it("textureOf covers the corners", () => {
    expect(textureOf(5, 90)).toBe("kumlu");
    expect(textureOf(60, 10)).toBe("killi");
    expect(textureOf(20, 40)).toBe("tınlı");
  });
});

describe("A2 domain: water balance, calendar, profile, selection", () => {
  it("computeWaterBalance rejects negative rain and zero need", () => {
    expect(() => computeWaterBalance({ annualPrecip: -1, waterNeed: 400, plantingMonths: [4], method: "tohum" })).toThrow();
    expect(() => computeWaterBalance({ annualPrecip: 400, waterNeed: 0, plantingMonths: [4], method: "tohum" })).toThrow();
  });
  it("computeWaterBalance with zero rain: full deficit, irrigation positive", () => {
    const w = computeWaterBalance({ annualPrecip: 0, waterNeed: 500, plantingMonths: [4], method: "tohum" });
    expect(w.status).toBe("SU_ACIGI");
    expect(w.irrigationM3PerHa).toBeGreaterThan(0);
  });
  it("seasonalRainShare with no planting months does not return NaN", () => {
    expect(finite(seasonalRainShare("tohum", []))).toBe(true);
  });
  it("calendar helpers: season order, 12 timeline cells, labels", () => {
    expect(seasonOrder([12, 1, 2])).toEqual([12, 1, 2]);
    const t = timeline({ plantingMonths: [4, 5], harvestMonths: [9] });
    expect(t).toHaveLength(12);
    expect(periodLabel([])).toBe("—");
  });
  it("buildProvinceProfile for an unknown province does not throw and has no production", () => {
    const p = buildProvinceProfile(agri, "Atlantis", climateOf("Konya"));
    expect(p.top4Products.length).toBeGreaterThanOrEqual(0);
    for (const s of Object.values(p.productSuitabilityMap)) expect(s.localTon).toBe(0);
  });
  it("selectionReducer: product reset on province change, product kept otherwise", () => {
    const pr = buildProvinceProfile(agri, "Van", climateOf("Van"));
    const s1 = selectionReducer({ province: null, product: null }, { type: "province", province: "Van", profile: pr });
    expect(s1.province).toBe("Van");
    const s2 = selectionReducer(s1, { type: "product", product: "arpa" });
    expect(s2.product).toBe("arpa");
  });
});

describe("A3 modules with edge input", () => {
  it("analyzeDrought: zero rain and zero/absent ET₀ give finite values", () => {
    for (const c of [ZERO, { ...ZERO, annualEt0: undefined as unknown as number }, { ...ZERO, annualPrecip: 3000, annualEt0: 500 }]) {
      const d = analyzeDrought(c);
      for (const v of [d.aridityIndex, d.waterBalance, d.score, d.annualEt0]) expect(finite(v)).toBe(true);
      expect(d.score).toBeGreaterThanOrEqual(0);
      expect(d.score).toBeLessThanOrEqual(100);
    }
  });
  it("lowerWaterAlternatives / KPIs with null input", () => {
    const a = lowerWaterAlternatives(null, null, null);
    expect(a.alternatives).toEqual([]);
    const k = sustainabilityKpis(a, null);
    for (const x of Object.values(k)) expect(x.display).not.toMatch(/NaN|undefined|\[object/);
  });
  it("compareCrops with unknown keys and empty list", () => {
    const pr = buildProvinceProfile(agri, "Van", climateOf("Van"));
    const d = analyzeDrought(climateOf("Van").now);
    expect(compareCrops(pr, [], climateOf("Van").now, d, new Date()).crops).toEqual([]);
    expect(compareCrops(pr, ["yok-boyle-urun"], climateOf("Van").now, d, new Date()).crops).toEqual([]);
  });
  it("monthsUntilPlanting is 0..11", () => {
    const pr = buildProvinceProfile(agri, "Van", climateOf("Van"));
    for (const p of Object.values(pr.productSuitabilityMap)) for (let m = 0; m < 12; m++) {
      const n = monthsUntilPlanting(p.calendar.plantingMonths, m + 1);
      if (n == null) continue;
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(11);
    }
  });
  it("scoreCrop: all dimensions finite 0-100 in a zero climate", () => {
    const pr = buildProvinceProfile(agri, "Konya", climateOf("Konya"));
    for (const p of Object.values(pr.productSuitabilityMap)) {
      const s = scoreCrop(p, ZERO, analyzeDrought(ZERO), new Date());
      for (const v of [s.overall, ...Object.values(s.dims).map((x) => x.score)]) { expect(finite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(100); }
    }
  });
  it("cropRisks: null crop, empty days and single-day forecast do not throw", () => {
    expect(cropRisks(null, null).dataMissing).toBe(true);
    const p = buildProvinceProfile(agri, "Van", climateOf("Van")).productSuitabilityMap["bugday"];
    expect(cropRisks(p, []).dataMissing).toBe(true);
    expect(() => cropRisks(p, [day("2026-05-01", { tmin: -10 })], new Date(2026, 4, 1))).not.toThrow();
  });
  it("operationWindows / rateHour with missing probability and empty hours", () => {
    expect(operationWindows([], "ilaclama").available).toBe(false);
    expect(rateHour(hour("2026-05-01T08:00", { precipProb: null }), [], "ilaclama").status).toBe("UYGUN");
  });
  it("stageOf for every crop and month is a known stage", () => {
    const pr = buildProvinceProfile(agri, "Antalya", climateOf("Antalya"));
    for (const p of Object.values(pr.productSuitabilityMap)) for (let m = 1; m <= 12; m++) expect(["Ekim", "Çimlenme", "Çiçeklenme", "Olgunlaşma", "Hasat", "Kış dinlenmesi", "Sezon dışı"]).toContain(stageOf(p, m));
  });
  it("assessAllRisks with no data never scores", () => {
    for (const a of Object.values(assessAllRisks({ crop: null, days: null, hours: null, soil: null }))) expect(a.level).toBeNull();
  });
  it("applyScenario: extreme sliders keep values physical (rain >= 0)", () => {
    const c = applyScenario(climateOf("Van").now, { dT: 4, dP: -100 });
    expect(c.annualPrecip).toBeGreaterThanOrEqual(0);
    expect(finite(c.annualEt0)).toBe(true);
  });
  it("runScenario for an unknown province does not throw", () => {
    expect(() => runScenario(agri, "Atlantis", climateOf("Konya"), { dT: 1, dP: -10 }, new Date())).not.toThrow();
  });
  it("analyzeIrrigation: null crop → null; every method finite", () => {
    expect(analyzeIrrigation({ province: "X", crop: null, drought: null, soil: null })).toBeNull();
    const pr = buildProvinceProfile(agri, "Şanlıurfa", climateOf("Şanlıurfa"));
    for (const p of Object.values(pr.productSuitabilityMap)) {
      const a = analyzeIrrigation({ province: "Şanlıurfa", crop: p, drought: null, soil: null })!;
      for (const m of a.methods) { expect(finite(m.waterM3Da)).toBe(true); expect(m.waterM3Da).toBeGreaterThanOrEqual(0); if (m.yieldKgDa != null) expect(m.yieldKgDa).toBeGreaterThanOrEqual(0); }
    }
  });
  it("analyzeHistory with an empty forecast array behaves like no forecast", () => {
    const h = read("provinces.json").provinces.find((p: { name: string }) => p.name === "Konya").history;
    expect(analyzeHistory(h, [], new Date(2026, 0, 1)).forecast).toBeNull();
  });
  it("nationalOverview of an empty list", () => {
    expect(() => nationalOverview([])).not.toThrow();
  });
  it("deriveDashboard with nothing loaded", () => {
    const d = deriveDashboard({ agri: null, province: null, productKey: null, compareKeys: [], scenario: { dT: 0, dP: 0 }, days: null, hours: null, operation: "ilaclama", weather: null });
    expect(d.ready).toBe(false);
    expect(d.advisor.selectedProvince).toBeNull();
  });
});

describe("A4 map colours and legends", () => {
  it("weatherColor: null → no-data colour; never an rgb(NaN…) string", () => {
    expect(weatherColor("temp", null)).not.toMatch(/NaN/);
    expect(weatherColor("temp", Number.NaN)).not.toMatch(/NaN/);
    expect(weatherColor("temp", -999)).toMatch(/^rgb\(/);
  });
  it("scale clamps out-of-range t", () => {
    expect(scale(["#000000", "#ffffff"], -3)).toBe("rgb(0,0,0)");
    expect(scale(["#000000", "#ffffff"], 9)).toBe("rgb(255,255,255)");
  });
  it("shareToT handles zero max", () => {
    expect(shareToT(5, 0)).toBe(0);
  });
  it("cropColor for an unknown province or crop does not throw", () => {
    expect(() => cropColor(undefined, "bugday", [0, 1])).not.toThrow();
  });
  it("legendFor every layer has a title and two colours", () => {
    for (const l of ["temp", "feels", "humidity", "water", "urun"] as const) {
      const lg = legendFor(l, null, agri);
      expect(lg.title.length).toBeGreaterThan(0);
      expect(lg.colors.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("A5 AI helpers and parsers", () => {
  it("readText: empty, truncated and <think> answers", () => {
    expect(() => readText({ choices: [{ message: { content: "" }, finish_reason: "stop" }] } as never)).toThrow();
    expect(() => readText({ choices: [{ message: { content: "{\"a\":" }, finish_reason: "length" }] } as never, true)).toThrow();
    expect(readText({ choices: [{ message: { content: "<think>x</think>Merhaba" }, finish_reason: "stop" }] } as never)).toBe("Merhaba");
    expect(() => readText({} as never)).toThrow();
  });
  it("describeError: 429 per minute vs per day, 401, 500", () => {
    expect(describeError(429, "Rate limit reached ... per minute (TPM)", 12).daily).toBe(false);
    expect(describeError(429, "Rate limit reached ... per day (TPD)", 3600).daily).toBe(true);
    for (const s of [401, 403, 500, 503]) expect(describeError(s).text.length).toBeGreaterThan(0);
  });
  it("failureText: network and timeout are explained", () => {
    expect(failureText({ status: 0, message: "network" })).toMatch(/ulaşılamadı/);
    expect(failureText({ status: 0, message: "timeout" })).toMatch(/zamanında/);
  });
  it("parseAdvisorReply: missing, lowercase, bold and empty confidence lines", () => {
    expect(parseAdvisorReply("Cevap")).toEqual({ answer: "Cevap", confidence: null });
    expect(parseAdvisorReply("Cevap\n**GÜVEN: Orta**").confidence).toBe("orta");
    expect(parseAdvisorReply("").answer).toBe("");
  });
  it("ruleBasedAnswer without a province asks for one", () => {
    const ctx = deriveDashboard({ agri: null, province: null, productKey: null, compareKeys: [], scenario: { dT: 0, dP: 0 }, days: null, hours: null, operation: "ilaclama", weather: null }).advisor;
    expect(ruleBasedAnswer("ne ekeyim", ctx)).toMatch(/il seçin/);
  });
  it("checkNumbers: empty answer and empty context", () => {
    expect(checkNumbers("", {})).toEqual({ checked: 0, matched: 0, unmatched: [] });
    expect(checkNumbers("Değer 55 mm", null).unmatched).toEqual(["55 mm"]);
  });
  it("mentions: provinces and crops named in text, with Turkish suffixes", () => {
    expect(provincesInText(["Van'da arpa mı ekilir, Konya'ya göre?"], ["Van", "Konya", "Ankara"])).toEqual(["Van", "Konya"]);
    expect(cropsInText(["buğdayı mı arpayı mı"], agri.catalog)).toEqual(expect.arrayContaining(["bugday", "arpa"]));
  });
  it("chat store helpers", () => {
    expect(titleOf("x".repeat(100)).length).toBeLessThanOrEqual(48);
    expect(upsertChat([], { id: "a", title: "t", updated: 1, messages: [] })).toHaveLength(1);
    expect(whenText(Date.now())).toBeTypeOf("string");
  });
  it("Turkish suffix helpers", () => {
    // Turkish spelling (TDK): no apostrophe on common nouns such as crop names
    expect(dative("Buğday")).toBe("buğdaya");
    expect(ablative("Şeker pancarı")).toBe("şeker pancarından"); // lower case mid-sentence
  });
});

// ---------- Failure paths of the data services (fetch + localStorage mocked) ----------
describe("A6 data services: 429 / 500 / network / bad JSON fall back to the last good data", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    vi.resetModules(); // fresh module state (the 429 pause is per module instance)
    store.clear();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  });
  afterEach(() => vi.unstubAllGlobals());
  const prov = { id: 7, name: "Test", iso: "", lat: 39, lon: 32, climate: null };
  const okBody = { daily: { time: ["2026-01-01"], temperature_2m_max: [10], temperature_2m_min: [1], precipitation_sum: [2], et0_fao_evapotranspiration: [1] }, hourly: { soil_moisture_9_to_27cm: [0.3] } };

  it.each([
    ["HTTP 429", () => Promise.resolve(new Response("{}", { status: 429 }))],
    ["HTTP 500", () => Promise.resolve(new Response("{}", { status: 500 }))],
    ["network down", () => Promise.reject(new TypeError("fetch failed"))],
    ["broken JSON", () => Promise.resolve(new Response("{not json", { status: 200 }))],
  ])("forecast(): %s → cached copy, marked as cache", async (_name, failing) => {
    const { forecast } = await import("../services/live");
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify(okBody), { status: 200 }))));
    const first = await forecast(prov);
    expect(first.cached).toBe(false);
    // age the saved copy past its 1-hour freshness so the next call really goes to the network
    const saved = JSON.parse(store.get("om-fc-7")!); saved.fetchedAt = new Date(Date.now() - 2 * 3600e3).toISOString(); store.set("om-fc-7", JSON.stringify(saved));
    vi.stubGlobal("fetch", vi.fn(failing));
    const second = await forecast(prov);
    expect(second.cached).toBe(true);
    expect(second.data.days[0].tmax).toBe(10);
  });
  it("forecast(): failure with no cache rejects (the caller shows a message) instead of returning bad data", async () => {
    const { forecast } = await import("../services/live");
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("{}", { status: 500 }))));
    await expect(forecast({ ...prov, id: 99 })).rejects.toThrow();
  });
  it("a fresh copy is reused without any request (rate-limit protection)", async () => {
    const { forecast } = await import("../services/live");
    const ok = vi.fn(() => Promise.resolve(new Response(JSON.stringify(okBody), { status: 200 })));
    vi.stubGlobal("fetch", ok);
    await forecast(prov); await forecast(prov); await forecast(prov);
    expect(ok).toHaveBeenCalledTimes(1);
  });
  it("after HTTP 429 the host is paused: no further requests, last copy shown", async () => {
    const { forecast, hourly48 } = await import("../services/live");
    const limited = vi.fn(() => Promise.resolve(new Response("{}", { status: 429, headers: { "retry-after": "600" } })));
    vi.stubGlobal("fetch", limited);
    await expect(forecast({ ...prov, id: 31 })).rejects.toThrow(/istek sınırı/);
    await expect(hourly48({ ...prov, id: 31 })).rejects.toThrow(/istek sınırı/);
    expect(limited).toHaveBeenCalledTimes(1); // the second call never reached the network
  });
  it("soil(): any failure falls back to the default loam, never throws", async () => {
    const { soil } = await import("../services/live");
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("fetch failed"))));
    await expect(soil(prov)).resolves.toMatchObject({ texture: "tınlı" });
  });
  it("forecast(): an answer with missing arrays (valid JSON, wrong shape) does not poison the cache", async () => {
    const { forecast } = await import("../services/live");
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ daily: {} }), { status: 200 }))));
    await expect(forecast({ ...prov, id: 55 })).rejects.toThrow();
    expect(store.has("om-fc-55")).toBe(false);
  });
});
