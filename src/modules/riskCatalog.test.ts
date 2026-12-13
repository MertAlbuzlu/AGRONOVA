// The 11 grouped risks: listing, own rules per risk, missing data and the unchanged 48-hour operations.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import type { AgriData } from "../engine/planting";
import type { ClimateSummary, DayWeather } from "../engine/engine";
import { buildProvinceProfile } from "../domain/profile";
import { RISK_GROUPS, RISK_LABELS, RULES, type AssessedRisk } from "../config/agriRules";
import { operationWindows, rateHour, type HourWeather } from "./agriRiskService";
import { assessAllRisks, assessRisk } from "./riskCatalogService";

const read = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}`, "utf8"));
const agri: AgriData = { ...read("agri.json"), catalog: read("catalog.json").crops, groups: read("catalog.json").groups };
const provinces = read("provinces.json").provinces as { name: string; climate: { now: ClimateSummary; y2050: ClimateSummary } }[];
const profileOf = (name: string) => buildProvinceProfile(agri, name, provinces.find((p) => p.name === name)!.climate);
const NEW_11: AssessedRisk[] = ["hasat", "budama", "topraktanGubre", "mantar", "kokCurumesi", "zararli", "hastalik", "dolu", "tuzluluk", "erozyon", "suBaskini"];

const MAY = new Date(2026, 4, 10, 0); // wheat in Konya is growing in May
const hoursOf = (f: (i: number) => Partial<HourWeather>, start = "2026-05-10"): HourWeather[] =>
  Array.from({ length: 48 }, (_, i) => {
    const d = new Date(`${start}T00:00:00`); d.setHours(d.getHours() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:00`;
    return { time: iso, temp: 18, humidity: 60, wind: 8, precipProb: 0, precip: 0, code: 1, cape: 0, soilMoisture: 0.25, ...f(i) };
  });
const daysOf = (f: (i: number) => Partial<DayWeather>): DayWeather[] =>
  Array.from({ length: 16 }, (_, i) => ({ date: `2026-05-${String(10 + i).padStart(2, "0")}`, tmax: 24, tmin: 12, precip: 0, et0: 4, ...f(i) }));
const konya = profileOf("Konya");
const wheat = konya.productSuitabilityMap["bugday"];
const fruit = Object.values(konya.productSuitabilityMap).find((p) => p.crop.method === "fidan")!;
const dry = { crop: wheat, days: daysOf(() => ({})), hours: hoursOf(() => ({})), soil: null, today: MAY };

describe("risk selection", () => {
  it("lists the 3 existing operations and the 11 new risks in three groups", () => {
    expect(RISK_GROUPS.map((g) => g.label)).toEqual(["Tarımsal İşlemler", "Bitki Sağlığı", "Diğer Riskler"]);
    const all = RISK_GROUPS.flatMap((g) => [...g.kinds]);
    expect(all.slice(0, 3)).toEqual(["ilaclama", "yaprakGubre", "ekim"]);
    expect(Object.keys(RISK_LABELS).sort()).toEqual([...NEW_11].sort());
    for (const k of NEW_11) expect(all.filter((x) => x === k)).toHaveLength(1);
    expect(all).toHaveLength(14);
  });
  it("every new risk has its own rule set in config (no shared generic algorithm)", () => {
    const rules = RULES.riskCatalog as Record<string, unknown>;
    for (const k of NEW_11.filter((k) => k !== "zararli" && k !== "tuzluluk")) expect(rules[k]).toBeTruthy();
    // Same weather, different answers: each risk reads its own inputs.
    const wet = { ...dry, hours: hoursOf(() => ({ humidity: 95, precip: 0.4, precipProb: 90, soilMoisture: 0.44 })), days: daysOf((i) => ({ precip: i < 3 ? 20 : 3 })) };
    const levels = new Set(NEW_11.map((k) => { const a = assessRisk(k, wet); return `${a.status}:${a.level}:${a.reason.slice(0, 20)}`; }));
    expect(levels.size).toBeGreaterThan(6);
  });
});

describe("own logic per risk", () => {
  it("harvest: out of season is low; in harvest month heavy rain raises it", () => {
    expect(assessRisk("hasat", dry)).toMatchObject({ status: "OK", level: "DUSUK" });
    const m = wheat.calendar.harvestMonths[0];
    const inHarvest = { ...dry, today: new Date(2026, m - 1, 10, 0), days: daysOf((i) => ({ precip: i < 3 ? 15 : 0 })) };
    expect(assessRisk("hasat", inHarvest).level).toBe("YUKSEK"); // 45 mm in 3 days
  });
  it("pruning: not applicable to annual crops, frost makes it high for fruit trees", () => {
    expect(assessRisk("budama", dry).status).toBe("UYGULANMAZ");
    const frost = { ...dry, crop: fruit, today: new Date(2026, 0, 10), days: daysOf((i) => ({ tmin: i === 1 ? -4 : 2 })) };
    expect(assessRisk("budama", frost).level).toBe("YUKSEK");
  });
  it("soil fertiliser: 30 mm in 48 h → leaching risk high", () => {
    const a = assessRisk("topraktanGubre", { ...dry, hours: hoursOf((i) => ({ precip: i < 10 ? 3 : 0 })) });
    expect(a.level).toBe("YUKSEK");
    expect(a.reason).toMatch(/yıkan/);
    expect(a.window?.op).toBe("topraktanGubre");
  });
  it("fungal: 12 wet mild hours → high, bumped in a sensitive stage; dry → low", () => {
    expect(assessRisk("mantar", dry).level).toBe("DUSUK");
    const wet = assessRisk("mantar", { ...dry, hours: hoursOf((i) => (i < 12 ? { humidity: 95 } : {})) });
    expect(["YUKSEK", "KRITIK"]).toContain(wet.level);
    expect(wet.reason).toMatch(/teşhisi değildir/);
  });
  it("disease development looks at days 3–12 only, so it does not repeat the fungal 48 h", () => {
    const firstTwoWet = daysOf((i) => (i < 2 ? { precip: 10 } : {}));
    expect(assessRisk("hastalik", { ...dry, days: firstTwoWet }).level).toBe("DUSUK");
    const later = daysOf((i) => (i >= 2 && i < 9 ? { precip: 5, tmax: 24, tmin: 14 } : {}));
    expect(assessRisk("hastalik", { ...dry, days: later }).level).not.toBe("DUSUK");
  });
  it("hail: only from hail/thunderstorm codes, never from temperature and rain alone", () => {
    const stormy = { ...dry, hours: hoursOf(() => ({ precip: 8, temp: 30, code: 63 })) };
    expect(assessRisk("dolu", stormy).level).toBe("DUSUK");
    expect(assessRisk("dolu", { ...dry, hours: hoursOf((i) => (i === 5 ? { code: 96 } : {})) }).level).not.toBe("DUSUK");
  });
  it("flood: rain probability alone never raises it; amounts do", () => {
    expect(assessRisk("suBaskini", { ...dry, hours: hoursOf(() => ({ precipProb: 100 })) }).level).toBe("DUSUK");
    expect(assessRisk("suBaskini", { ...dry, days: daysOf((i) => ({ precip: i < 3 ? 30 : 0 })), hours: hoursOf(() => ({ soilMoisture: 0.45 })) }).level).toBe("YUKSEK");
  });
  it("erosion: intense rain raises it but never to critical (slope unknown) and confidence is low", () => {
    const a = assessRisk("erozyon", { ...dry, soil: { texture: "kumlu", clay: 8, sand: 70, soc: 5, source: "ISRIC SoilGrids (canlı)" }, hours: hoursOf((i) => (i === 3 ? { precip: 14 } : {})) });
    expect(a.level).toBe("YUKSEK");
    expect(a.confidence).toBe("Düşük");
    expect(a.missing).toContain("arazi eğimi");
  });
});

describe("missing data: no crash, no invented result", () => {
  it("salinity and pests are never scored", () => {
    for (const k of ["tuzluluk", "zararli"] as const) expect(assessRisk(k, dry)).toMatchObject({ status: "VERI_YOK", level: null });
  });
  it("root rot without soil moisture is not inferred from rain", () => {
    const a = assessRisk("kokCurumesi", { ...dry, hours: hoursOf(() => ({ soilMoisture: null, precip: 5 })) });
    expect(a).toMatchObject({ status: "VERI_YOK", level: null });
    expect(a.missing).toContain("toprak nemi");
  });
  it("hail with an old cached forecast (no weather codes) is not evaluated", () => {
    const old = hoursOf(() => ({})).map(({ code: _c, cape: _p, soilMoisture: _s, ...h }) => h);
    expect(assessRisk("dolu", { ...dry, hours: old }).status).toBe("VERI_YOK");
  });
  it("no forecast and no crop at all: every risk returns, none crashes or scores", () => {
    const r = assessAllRisks({ crop: null, days: null, hours: null, soil: null, today: MAY });
    expect(Object.keys(r)).toHaveLength(11);
    for (const a of Object.values(r)) { expect(a.status).not.toBe("OK"); expect(a.level).toBeNull(); }
  });
  it("broken forecast values do not throw", () => {
    const broken = { ...dry, hours: [{ time: "x" } as unknown as HourWeather], days: [{} as DayWeather] };
    expect(() => assessAllRisks(broken)).not.toThrow();
  });
});

describe("existing 48-hour operations unchanged", () => {
  it("spraying, foliar feed and sowing still rate hours with their own limits", () => {
    const h = hoursOf(() => ({}))[10];
    expect(rateHour({ ...h, wind: 20 }, [], "ilaclama").status).toBe("UYGUN_DEGIL");
    expect(rateHour({ ...h, wind: 20 }, [], "ekim").status).toBe("UYGUN");
    expect(rateHour({ ...h, humidity: 45 }, [], "yaprakGubre").status).toBe("DIKKATLI");
    expect(rateHour({ ...h, humidity: 99 }, [], "ilaclama").status).toBe("UYGUN"); // new humidityMax 100 changes nothing
    const w = operationWindows(hoursOf(() => ({})), "ilaclama", MAY);
    expect(w.available).toBe(true);
    expect(w.intervals.every((x) => x.status === "UYGUN")).toBe(true);
  });
});
