import { describe, expect, it } from "vitest";
import { buildChatContext, cropsInText, provincesInText, withMentions } from "./context";
import { CHAT_SYSTEM } from "./assistant";
import type { ProvinceProfile } from "../domain/profile";
import type { Province } from "../services/live";

const climate = { meanTemp: 14.42, annualPrecip: 712.6, annualEt0: 900, gdd10: 2000, frostDays: 30, hotDays: 12, absMin: -8 };
const prov = (id: number, name: string): Province => ({ id, name, iso: `TR-${id}`, lat: 41, lon: 36, climate: { now: climate, y2050: climate } });
const samsun = prov(55, "Samsun"), giresun = prov(28, "Giresun"), aydin = prov(9, "Aydın");
const crop = (name: string, status: string, months: number[]) => ({
  crop: { name }, status, suitabilityLevel: "Yüksek", reason: "TÜİK üretimi var", localTon: 120000.4,
  calendar: { plantingPeriod: months.map((m) => ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"][m - 1]), harvestPeriod: ["Ağustos"], plantingMonths: months, harvestMonths: [8] },
  waterBalance: { status: "Yeterli", requirement: 600.2, effectiveRain: 650.7, currentBalance: 50.5, irrigationM3PerHa: 0 },
});
const profileOf = (il: string) => ({
  ilId: il, regime: "ılıman", top4Products: ["findik"], green: ["findik", "bugday"], red: ["muz"],
  productSuitabilityMap: { findik: crop("Fındık", "YESIL", [11, 12, 1, 2, 3]), bugday: crop("Buğday", "YESIL", [10, 11]), muz: crop("Muz", "KIRMIZI", [4]) },
}) as unknown as ProvinceProfile;
const dec = new Date(2026, 11, 13);
const weatherNow = { temp: 12.3, feels: 10.1, humidity: 75, wind: 9, precip: 0.4, code: 3 };

describe("chat context sent to the model", () => {
  it("passes the selected city, date, live weather, climate and product data", () => {
    const c = buildChatContext({ layerLabel: "Nem", province: samsun, profile: profileOf("Samsun"), productKey: "findik", weather: weatherNow, today: dec });
    expect(c.bugun).toMatch(/13 Aralık 2026/);
    expect(c.seciliIl).toBe("Samsun");
    expect(c.anlikHava).toMatchObject({ sicaklik_C: 12.3, hissedilen_C: 10.1, nem_yuzde: 75, yagis_son_saat_mm: 0.4 });
    expect(c.ilIklimi).toMatchObject({ yillikYagis_mm: 713, yillikOrtSicaklik_C: 14.4 });
    expect(c.seciliUrun).toMatchObject({ urun: "Fındık", suDengesi: { durum: "Yeterli", denge_mm: 51 } });
    expect(c.ilTarimi?.buAyEkilebilir.map((x) => x.urun)).toEqual(["Fındık"]); // December: hazelnut yes, wheat (Oct–Nov) no
  });
  it("does not invent data that is not on screen", () => {
    const c = buildChatContext({ province: samsun, profile: profileOf("Samsun"), productKey: null, weather: null, today: dec });
    expect(c.anlikHava).toBeNull();
    expect(c.seciliUrun).toBeNull();
    expect(c.eksikVeriler.join(" ")).toMatch(/anlık hava/);
  });
  it("finds provinces and crops named in the question, with Turkish suffixes", () => {
    const names = ["Samsun", "Giresun", "Aydın", "Mardin"];
    expect(provincesInText(["merhaba giresunda bu dönem ne ekebilirim"], names)).toEqual(["Giresun"]);
    expect(provincesInText(["Mardin'de fındık olur mu?", "Giresun'da ne ekilir"], names)).toEqual(["Mardin", "Giresun"]);
    const crops = [{ key: "findik", name: "Fındık" }, { key: "misir", name: "Mısır (dane)" }, { key: "domates", name: "Domates" }];
    expect(cropsInText(["Fındığı ne zaman dikerim, mısır olur mu?"], crops)).toEqual(["findik", "misir"]);
  });
  it("adds a named province's data even when the map shows all of Türkiye", () => {
    const base = buildChatContext({ province: null, profile: null, productKey: null, weather: null, today: dec });
    const look = { provinces: [samsun, giresun, aydin], profiles: { Samsun: profileOf("Samsun"), Giresun: profileOf("Giresun") }, weather: [null, weatherNow, null] };
    const c = withMentions(base, ["merhaba giresunda bu dönem ne ekebilirim, fındık olur mu"], look, [{ key: "findik", name: "Fındık" }], dec);
    expect(c.sorudaGecenIller).toHaveLength(1);
    const g = c.sorudaGecenIller[0];
    expect(g.il).toBe("Giresun");
    expect(g.anlikHava).toMatchObject({ nem_yuzde: 75 });
    expect(g.ilTarimi?.buAyEkilebilir.map((x) => x.urun)).toEqual(["Fındık"]);
    expect(g.sorulanUrunler[0]).toMatchObject({ urun: "Fındık", durum: "yetişir" });
    expect(c.eksikVeriler.join(" ")).not.toMatch(/seçili il yok/);
  });
  it("system prompt carries the AGRI BRAIN rules", () => {
    expect(CHAT_SYSTEM).toMatch(/AGRI BRAIN/);
    expect(CHAT_SYSTEM).toMatch(/Türkçe/);
    expect(CHAT_SYSTEM).toMatch(/buAyEkilebilir/);
    expect(CHAT_SYSTEM).toMatch(/Latince/);
    expect(CHAT_SYSTEM).toMatch(/tarım dışında/);
  });
});
