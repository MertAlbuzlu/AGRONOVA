// Test suite from the feature brief. Runs on the real data in public/data (TÜİK, NASA POWER, catalogue).
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import type { AgriData } from "../engine/planting";
import { MONTH_NAMES, monthName, periodLabel, plantingType, seasonality, seasonOrder, timeline } from "./calendar";
import { buildProvinceProfile, selectionReducer, type SelectionState } from "./profile";
import { LEVEL_LABEL, STATUS_LABEL } from "./suitability";
import { BALANCE_BAND, computeWaterBalance, seasonalRainShare } from "./water";

const read = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}`, "utf8"));
const agri: AgriData = { ...read("agri.json"), catalog: read("catalog.json").crops, groups: read("catalog.json").groups };
const provinces = read("provinces.json").provinces as { name: string; climate: any }[];
const profileOf = (name: string) => buildProvinceProfile(agri, name, provinces.find((p) => p.name === name)!.climate);
const crop = (key: string) => agri.catalog.find((c) => c.key === key)!;

describe("province selection", () => {
  it("test_province_selection_triggers_updates", () => {
    const giresun = profileOf("Giresun");
    const konya = profileOf("Konya");
    // top 4 = the province's most produced crops (TÜİK tonnage), largest first, and differ per province
    expect(giresun.top4Products).toHaveLength(4);
    expect(giresun.top4Products[0]).toBe("findik");
    const tons = giresun.top4Products.map((k) => giresun.productSuitabilityMap[k].localTon);
    expect(tons).toEqual([...tons].sort((a, b) => b - a));
    expect(profileOf("Rize").top4Products[0]).toBe("cay");
    expect(konya.top4Products).not.toEqual(giresun.top4Products);
    // side panel lists are a clean partition of the catalogue
    expect(giresun.green.length + giresun.red.length).toBe(agri.catalog.length);
    expect(giresun.green.every((k) => giresun.productSuitabilityMap[k].status === "YESIL")).toBe(true);
    expect(giresun.red.every((k) => giresun.productSuitabilityMap[k].status === "KIRMIZI")).toBe(true);
    // selecting a province resets the selected product to that province's best product
    let s: SelectionState = { province: null, product: null };
    s = selectionReducer(s, { type: "province", province: "Giresun", profile: giresun });
    expect(s).toEqual({ province: "Giresun", product: giresun.top4Products[0] });
    s = selectionReducer(s, { type: "product", product: "cay" });
    expect(s.product).toBe("cay");
    s = selectionReducer(s, { type: "province", province: "Konya", profile: konya });
    expect(s).toEqual({ province: "Konya", product: konya.top4Products[0] });
  });
});

describe("categorisation", () => {
  it("test_product_categorization_red_green", () => {
    const antalya = profileOf("Antalya").productSuitabilityMap;
    const erzurum = profileOf("Erzurum").productSuitabilityMap;
    const rize = profileOf("Rize").productSuitabilityMap;
    expect(antalya.narenciye.status).toBe("YESIL");
    expect(antalya.muz.status).toBe("YESIL");
    expect(erzurum.narenciye.status).toBe("KIRMIZI");
    expect(erzurum.zeytin.status).toBe("KIRMIZI");
    expect(erzurum.bugday.status).toBe("YESIL");
    expect(rize.cay.status).toBe("YESIL");
    expect(profileOf("Konya").productSuitabilityMap.cay.status).toBe("KIRMIZI");
    // every red product explains why
    for (const p of Object.values(erzurum).filter((x) => x.status === "KIRMIZI")) expect(p.reason.length).toBeGreaterThan(0);
  });
});

describe("tiers", () => {
  it("test_suitability_tiers", () => {
    const giresun = profileOf("Giresun").productSuitabilityMap;
    expect(giresun.findik.status).toBe("YESIL");
    expect(giresun.findik.suitabilityLevel).toBe("YUKSEK");
    expect(STATUS_LABEL[giresun.findik.status]).toBe("YETİŞİR");
    expect(LEVEL_LABEL[giresun.findik.suitabilityLevel]).toBe("Yüksek");
    const erzurum = profileOf("Erzurum").productSuitabilityMap;
    expect(STATUS_LABEL[erzurum.narenciye.status]).toBe("YETİŞMEZ");
    // red is always low; green is never low; high requires real local production
    for (const name of ["Giresun", "Konya", "Antalya", "Erzurum", "Şanlıurfa"]) {
      for (const p of Object.values(profileOf(name).productSuitabilityMap)) {
        if (p.status === "KIRMIZI") expect(p.suitabilityLevel).toBe("DUSUK");
        else expect(p.suitabilityLevel).not.toBe("DUSUK");
        if (p.suitabilityLevel === "YUKSEK") expect(p.localTon).toBeGreaterThanOrEqual(50);
      }
    }
  });
});

describe("water", () => {
  it("test_water_balance_regulation", () => {
    // summer crop in a dry province: 400 mm × 0.25 × 0.8 = 80 mm effective vs 600 mm need
    const dry = computeWaterBalance({ annualPrecip: 400, waterNeed: 600, plantingMonths: [4, 5], method: "tohum" });
    expect(dry.effectiveRain).toBe(80);
    expect(dry.currentBalance).toBe(-520);
    expect(dry.status).toBe("SU_ACIGI");
    expect(dry.irrigationM3PerHa).toBe(Math.round((520 * 10) / 0.9));
    expect(dry.regulationTips.length).toBeGreaterThanOrEqual(3);
    // winter cereal: 700 mm × 0.7 × 0.8 = 392 vs 450 → within the ±100 band
    const winter = computeWaterBalance({ annualPrecip: 700, waterNeed: 450, plantingMonths: [10, 11], method: "tohum" });
    expect(winter.status).toBe("DENGELI");
    expect(Math.abs(winter.currentBalance)).toBeLessThanOrEqual(BALANCE_BAND);
    expect(winter.irrigationM3PerHa).toBe(Math.round((58 * 10) / 0.9));
    // wet Black Sea orchard: 2000 × 0.6 × 0.8 = 960 vs 700 → surplus, drainage advice
    const wet = computeWaterBalance({ annualPrecip: 2000, waterNeed: 700, plantingMonths: [11, 12], method: "fidan" });
    expect(wet.status).toBe("SU_FAZLASI");
    expect(wet.irrigationM3PerHa).toBe(0);
    expect(wet.regulationTips.join(" ")).toMatch(/drenaj/i);
    expect(seasonalRainShare("fidan", [3])).toBe(0.6);
    expect(() => computeWaterBalance({ annualPrecip: 500, waterNeed: 0, plantingMonths: [4], method: "tohum" })).toThrow();
  });
});

describe("calendar", () => {
  it("test_planting_harvest_calendar", () => {
    expect(monthName(1)).toBe("Ocak");
    expect(monthName(12)).toBe("Aralık");
    expect(() => monthName(13)).toThrow();
    expect(seasonOrder([1, 2, 11, 12])).toEqual([11, 12, 1, 2]); // winter period wraps the year
    // hazelnut in a mild province: planted Kasım–Mart, harvested Ağustos
    const f = seasonality(crop("findik"), "ılıman");
    expect(f.type).toBe("Dikim");
    expect(f.plantingPeriod).toEqual(["Kasım", "Aralık", "Ocak", "Şubat", "Mart"]);
    expect(periodLabel(f.plantingPeriod)).toBe("Kasım – Mart");
    expect(periodLabel(seasonality(crop("domates"), "ılıman").plantingPeriod)).toBe("Mart – Nisan, Ağustos"); // split window stays split
    expect(periodLabel(seasonality(crop("muz"), "ılıman").harvestPeriod)).toBe("Yıl boyu");
    expect(f.harvestPeriod).toEqual(["Ağustos"]);
    const cells = timeline(f);
    expect(cells).toHaveLength(12);
    expect(cells.map((c) => c.short)[0]).toBe("Oca");
    expect(cells.filter((c) => c.plant).map((c) => c.month)).toEqual([1, 2, 3, 11, 12]);
    expect(cells[7].harvest).toBe(true); // index 7 = Ağustos
    expect(cells.filter((c) => c.harvest)).toHaveLength(1);
    // wheat is sown (Ekim), harvested in summer
    const w = seasonality(crop("bugday"), "orta");
    expect(w.type).toBe("Ekim");
    expect(w.harvestPeriod).toEqual(["Haziran", "Temmuz"]);
    expect(plantingType("fide")).toBe("Dikim");
    expect(MONTH_NAMES).toHaveLength(12);
    // every catalogue crop has a harvest wherever it can be planted
    for (const c of agri.catalog) for (const r of ["ılıman", "orta", "sert"] as const) if (c.windows[r].length) expect(c.harvest[r].length).toBeGreaterThan(0);
  });
});
