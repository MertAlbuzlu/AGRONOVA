// The chat's number check: grounded answers pass, invented numbers are named, dates/years/counts are skipped.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { checkNumbers } from "./numberCheck";
import { nationalOverview } from "./waterDroughtService";

const ctx = {
  gecmis10Yil: { buAy: { ay: "Aralık", donGunuOrani_yuzde: 58.4, yagisliGunOrani_yuzde: 28 }, tahminNormaleGore: { sicaklikFarki_C: -1.1, beklenenYagis_mm: 28, normalYagis_mm: 29, yagisNormalinYuzdesi: 98 } },
  irrigationAnalysis: { yontemler: [{ yontem: "Damla sulama", suTuketimi_m3_da: 650 }, { yontem: "Yer altı damla sulama", suTuketimi_m3_da: 616 }], kullanilanToken: 4009 },
  ozet: ["Son 10 yılın Aralık aylarında don görülen gün oranı %58"],
};

describe("checkNumbers", () => {
  it("an answer built from the data passes (rounding, Turkish decimals and thousands)", () => {
    const r = checkNumbers("Aralık'ta don görülen gün oranı %58,4; önümüzdeki günler 1,1 °C daha soğuk. Yağış 28 mm (normal 29 mm, %98). Yer altı damla 616 m³/da, 4.009 token.", ctx);
    expect(r.unmatched).toEqual([]);
    expect(r.matched).toBe(r.checked);
    expect(r.checked).toBeGreaterThanOrEqual(6);
  });
  it("a difference worked out from two grounded numbers of the answer counts", () => {
    expect(checkNumbers("Yer altı damla 616 m³/da, damla 650 m³/da: 34 m³/da daha az.", ctx).unmatched).toEqual([]);
  });
  it("an invented number is named", () => {
    const r = checkNumbers("Don olasılığı %72 ve verim 480 kg/da artar.", ctx);
    expect(r.unmatched).toEqual(expect.arrayContaining(["%72", "480 kg/da"]));
    expect(r.matched).toBe(0);
  });
  it("years, dates and small counts are not checked", () => {
    expect(checkNumbers("2050'ye kadar 3 adımda; 13 Aralık'ta başlayın, 2016-2025 verisi.", ctx).checked).toBe(0);
  });
});

describe("nationalOverview 2050 (Today ↔ 2050 switch)", () => {
  it("counts provinces per drought level today and in 2050 and lists the newly critical ones", () => {
    const ps = JSON.parse(fs.readFileSync("public/data/provinces.json", "utf8")).provinces;
    const o = nationalOverview(ps);
    expect(Object.values(o.counts2050).reduce((a, b) => a + b, 0)).toBe(81);
    expect(o.counts2050.KRITIK).toBeGreaterThan(o.counts.KRITIK); // warmer and drier: more critical provinces
    expect(o.newCritical.length).toBeGreaterThan(0);
    expect(o.deficit.y2050).toBeGreaterThanOrEqual(o.deficit.now);
  });
});
