import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { buildAllProfiles } from "../domain/profile";
import { rulePlan, planFacts, STAGES } from "../ai/assistant";
import type { AgriData } from "../engine/planting";
import { cropColor, cropScoreRange, groupShares, legendFor, NO_DATA, scale, shareToT, WEATHER } from "./layers";

const read = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}`, "utf8"));
const cat = read("catalog.json");
const agri: AgriData = { ...read("agri.json"), catalog: cat.crops, groups: cat.groups };
const profiles = buildAllProfiles(agri, read("provinces.json").provinces);

describe("map layers", () => {
  it("2050 layer is gone; weather layers remain", () => {
    expect(Object.keys(WEATHER)).toEqual(["temp", "feels", "humidity", "water"]);
  });
  it("grain group: Konya is the top producer, shares add up to 100%", () => {
    const s = groupShares(agri, "tahil");
    const top = Object.entries(s).sort((a, b) => b[1] - a[1])[0][0];
    expect(top).toBe("Konya");
    expect(Object.values(s).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 0);
    expect(shareToT(0, 13)).toBe(0);
    expect(shareToT(13, 13)).toBe(1);
  });
  it("single crop: grey where it cannot grow, darkest blue at the best province", () => {
    const range = cropScoreRange(profiles, "cay");
    expect(cropColor(profiles["Konya"], "cay", range)).toBe(NO_DATA);
    expect(cropColor(profiles["Rize"], "cay", range)).toBe(scale(["#e3f2fd", "#bbdefb", "#90caf9", "#5aa7e6", "#2b7bc4", "#14569b", "#08306b"], 1)); // darkest blue
    expect(profiles["Rize"].productSuitabilityMap.cay.score).toBe(range[1]);
    expect(legendFor("urun", { kind: "crop", key: "cay" }, agri).note).toMatch(/Gri/);
  });
  it("rule-based growing plan covers every stage with real numbers", () => {
    const p = profiles["Giresun"];
    const plan = rulePlan(planFacts(agri, p, p.productSuitabilityMap.findik));
    expect(plan.adimlar.map((s) => s.asama)).toEqual([...STAGES]);
    expect(plan.adimlar.find((s) => s.asama === "Ekim / dikim")!.zaman).toBe("Kasım – Mart");
    expect(plan.adimlar.find((s) => s.asama === "Hasat")!.zaman).toBe("Ağustos");
  });
});
