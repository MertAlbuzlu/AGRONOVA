// The autonomous loop without React: step order, rules vs AI, fallback, autonomy levels, data failure, trace.
import fs from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SOIL, rankCrops, type ClimateSummary, type DayWeather } from "../engine/engine";
import type { AgriData } from "../engine/planting";
import { buildProvinceProfile } from "../domain/profile";
import { RULES } from "../config/agriRules";
import type { Province } from "../services/live";
import type { AgentOutput } from "./agent";
import { runAutonomousLoop, type LoopDeps, type LoopInput } from "./autonomousLoop";

const read = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}`, "utf8"));
const agri: AgriData = { ...read("agri.json"), catalog: read("catalog.json").crops, groups: read("catalog.json").groups };
const provinces = read("provinces.json").provinces as (Province & { climate: { now: ClimateSummary; y2050: ClimateSummary } })[];
const konya = provinces.find((p) => p.name === "Konya")!;
const profile = buildProvinceProfile(agri, "Konya", konya.climate);
const wheatCatalog = Object.values(profile.productSuitabilityMap).find((p) => p.crop.engineId === "wheat") ?? null;

const days: DayWeather[] = Array.from({ length: 16 }, (_, i) => ({ date: `2026-07-${String(i + 1).padStart(2, "0")}`, tmax: 33, tmin: 17, precip: 0, et0: 6.5 }));
const FETCHED = "2026-07-01T08:00:00.000Z";

function deps(over: Partial<LoopDeps> = {}): LoopDeps {
  return {
    forecast: vi.fn(async () => ({ data: { days, soilMoisture: null }, fetchedAt: FETCHED, cached: true })),
    soil: vi.fn(async () => DEFAULT_SOIL),
    decideWithAI: vi.fn(async () => { throw new Error("AI must not be called"); }),
    ...over,
  };
}
const input = (over: Partial<LoopInput> = {}): LoopInput => ({
  province: konya, placeLabel: "Konya › Ereğli", cropId: "wheat", method: "damla", agri, current: null,
  ranked: { now: rankCrops(konya.climate.now), fut: rankCrops(konya.climate.y2050) },
  loopCatalog: wheatCatalog, profile, drought: null, apiKey: "", autonomy: 2, ...over,
});
const hooks = () => ({ onStep: vi.fn(), onAiFallback: vi.fn() });
const aiOut = (guven: number[]): AgentOutput => ({
  ozet: "AI özeti", uyarilar: [], iklim2050: "",
  kararlar: guven.map((g, i) => ({ tur: "izleme", baslik: `Karar ${i + 1}`, eylem: "Tarlayı izle", tarih: null, miktar: null, birim: null, guven: g, gerekce: "", kaynaklar: [] })),
});

describe("runAutonomousLoop", () => {
  it("without an API key: rules decide, steps 0–4 in order, data and place passed through", async () => {
    const h = hooks(), d = deps();
    const r = await runAutonomousLoop(input(), h, d);
    expect(h.onStep.mock.calls.map((c) => c[0])).toEqual([0, 1, 2, 3, 4]);
    expect(d.decideWithAI).not.toHaveBeenCalled();
    expect(h.onAiFallback).not.toHaveBeenCalled();
    expect(r.result.out.mode).toBe("kural");
    expect(r.result.ctx.il).toBe("Konya › Ereğli");
    expect(r.result.fetchedAt).toBe(FETCHED);
    expect(r.result.cached).toBe(true);
    expect(r.result.plan.efficiency).toBe(RULES.irrigation.methods.damla.efficiency);
    expect(r.status).toHaveLength(r.result.out.kararlar.length);
    expect(r.status.every((s) => s === "bekliyor")).toBe(true); // level 2 waits for approval
  });

  it("TÜİK production lifts today's suitability (wheat is grown in Konya)", async () => {
    const r = await runAutonomousLoop(input(), hooks(), deps());
    expect(r.result.ctx.iklimUygunluk.bugun).toBeGreaterThanOrEqual(85);
  });

  it("with an API key: the AI decides and the guard marks it as AI", async () => {
    const d = deps({ decideWithAI: vi.fn(async () => aiOut([0.9])) });
    const h = hooks();
    const r = await runAutonomousLoop(input({ apiKey: "k" }), h, d);
    expect(d.decideWithAI).toHaveBeenCalledWith("k", r.result.ctx);
    expect(r.result.out.mode).toBe("ai");
    expect(r.result.out.ozet).toBe("AI özeti");
    expect(h.onAiFallback).not.toHaveBeenCalled();
  });

  it("AI failure falls back to rules and reports why", async () => {
    const h = hooks();
    const r = await runAutonomousLoop(input({ apiKey: "k" }), h, deps({ decideWithAI: vi.fn(async () => { throw new Error("zaman aşımı"); }) }));
    expect(r.result.out.mode).toBe("kural");
    expect(h.onAiFallback).toHaveBeenCalledWith("Yapay zekâ çağrısı başarısız, kural tabanlı motora geçildi: zaman aşımı");
    expect(h.onStep.mock.calls.map((c) => c[0])).toEqual([0, 1, 2, 3, 4]);
  });

  it("autonomy 3 auto-applies confident decisions (≥ 0.6) and logs them; others wait", async () => {
    const r = await runAutonomousLoop(input({ apiKey: "k", autonomy: 3 }), hooks(), deps({ decideWithAI: vi.fn(async () => aiOut([0.9, 0.4])) }));
    expect(r.status).toEqual(["uygulandı", "bekliyor"]);
    expect(r.log[0]).toBe("Otomatik plana eklendi: Karar 1 (güven %90)");
    expect(r.log.filter((l) => l.startsWith("Otomatik"))).toHaveLength(1);
  });

  it("guard corrections are logged after auto-applied decisions", async () => {
    const r = await runAutonomousLoop(input(), hooks(), deps());
    expect(r.log).toEqual(r.result.out.duzeltmeler.map((x) => `Güvenlik düzeltmesi: ${x}`));
  });

  it("a forecast failure rejects after step 0 (the panel shows 'Veri alınamadı')", async () => {
    const h = hooks();
    await expect(runAutonomousLoop(input(), h, deps({ forecast: vi.fn(async () => { throw new Error("ağ yok"); }) }))).rejects.toThrow("ağ yok");
    expect(h.onStep.mock.calls.map((c) => c[0])).toEqual([0]);
  });

  it("trace describes the loop's own crop; without a catalog entry it is empty", async () => {
    const r = await runAutonomousLoop(input(), hooks(), deps());
    expect(r.result.trace.crop).toMatchObject({ name: "Buğday", method: "Damla sulama", irrigationMm: r.result.plan.totalGross });
    expect(r.result.trace.risks).not.toBeNull();
    expect(r.result.trace.alternatives).not.toBeNull();
    const none = await runAutonomousLoop(input({ loopCatalog: null }), hooks(), deps());
    expect(none.result.trace).toEqual({ crop: null, risks: null, alternatives: null });
  });
});
