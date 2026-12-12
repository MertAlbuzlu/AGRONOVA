// Runs against the real TÜİK + climate data in public/data.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { recommend, regimeOf, specialties, type AgriData } from "./planting";

const agri: AgriData = { ...JSON.parse(fs.readFileSync("public/data/agri.json", "utf8")), catalog: JSON.parse(fs.readFileSync("public/data/catalog.json", "utf8")).crops, groups: JSON.parse(fs.readFileSync("public/data/catalog.json", "utf8")).groups };
const provs = JSON.parse(fs.readFileSync("public/data/provinces.json", "utf8")).provinces as { name: string; climate: { now: any; y2050: any } }[];
const clim = (n: string) => provs.find((p) => p.name === n)!.climate;
const DEC = 12;

describe("TÜİK specialties", () => {
  it.each([
    ["Giresun", "Fındık"],
    ["Ordu", "Fındık"],
    ["Rize", "Çay (yaş yaprak)"],
    ["Gaziantep", "Antep fıstığı"],
    ["Malatya", "Kayısı"],
  ])("%s → %s", (p, crop) => {
    expect(specialties(agri, p).map((s) => s.name)).toContain(crop);
  });
});

describe("regimes", () => {
  it("Black Sea and Mediterranean coasts are mild, Erzurum is harsh", () => {
    expect(regimeOf(clim("Giresun").now)).toBe("ılıman");
    expect(regimeOf(clim("Antalya").now)).toBe("ılıman");
    expect(regimeOf(clim("Erzurum").now)).toBe("sert");
  });
});

describe("December recommendations", () => {
  const rec = (p: string) => recommend(agri, p, clim(p).now, clim(p).y2050, DEC);
  it("Giresun: hazelnut saplings can be planted now", () => {
    const f = rec("Giresun").find((r) => r.crop.key === "findik")!;
    expect(f.when).toBe("şimdi");
    expect(f.tags).toContain("ilde yaygın");
  });
  it("Şanlıurfa: red lentil is a winter sowing that cuts imports", () => {
    const l = rec("Şanlıurfa").find((r) => r.crop.key === "kmercimek")!;
    expect(l).toBeDefined();
    expect(l.tags).toContain("ithalatı azaltır");
  });
  it("Erzurum: nothing tropical, and nothing sown outdoors in December", () => {
    const r = rec("Erzurum");
    expect(r.find((x) => x.crop.key === "narenciye")).toBeUndefined();
    expect(r.filter((x) => x.when === "şimdi")).toHaveLength(0);
  });
  it("tea is never suggested outside its climate unless already grown", () => {
    expect(rec("Konya").find((r) => r.crop.key === "cay")).toBeUndefined();
  });
});
