import { describe, expect, it } from "vitest";
import { buildChatContext } from "./context";
import { CHAT_SYSTEM } from "./assistant";
import type { ProvinceProfile } from "../domain/profile";
import type { Province } from "../services/live";

const climate = { meanTemp: 14.42, annualPrecip: 712.6, annualEt0: 900, gdd10: 2000, frostDays: 30, hotDays: 12, absMin: -8 };
const samsun: Province = { id: 55, name: "Samsun", iso: "TR-55", lat: 41.3, lon: 36.3, climate: { now: climate, y2050: climate } };
const findik = {
  crop: { name: "Fındık" }, status: "YESIL", suitabilityLevel: "Yüksek", reason: "TÜİK üretimi var", localTon: 120000.4,
  calendar: { plantingPeriod: "Kasım – Mart", harvestPeriod: "Ağustos" },
  waterBalance: { status: "Yeterli", requirement: 600.2, effectiveRain: 650.7, currentBalance: 50.5, irrigationM3PerHa: 0 },
};
const profile = { ilId: "Samsun", regime: "ılıman", top4Products: ["findik"], productSuitabilityMap: { findik }, green: ["findik"], red: [] } as unknown as ProvinceProfile;

describe("chat context sent to the model", () => {
  it("passes the selected city, live weather, climate and product data with sources", () => {
    const c = buildChatContext({ layerLabel: "Nem", province: samsun, profile, productKey: "findik",
      weather: { temp: 12.3, feels: 10.1, humidity: 75, wind: 9, precip: 0.4, code: 3 } });
    expect(c.seciliIl).toBe("Samsun");
    expect(c.anlikHava).toMatchObject({ sicaklik_C: 12.3, hissedilen_C: 10.1, nem_yuzde: 75, yagis_son_saat_mm: 0.4 });
    expect(c.ilIklimi).toMatchObject({ yillikYagis_mm: 713, yillikOrtSicaklik_C: 14.4 });
    expect(c.seciliUrun).toMatchObject({ urun: "Fındık", ekimDonemi: "Kasım – Mart", suDengesi: { durum: "Yeterli", denge_mm: 51 } });
    expect(c.ilTarimi?.enCokUretilen[0]).toEqual({ urun: "Fındık", ton_yil: 120000 });
    expect(c.eksikVeriler.join(" ")).toMatch(/toprak analizi/);
  });
  it("does not invent data that is not on screen", () => {
    const c = buildChatContext({ province: samsun, profile, productKey: null, weather: null });
    expect(c.anlikHava).toBeNull();
    expect(c.seciliUrun).toBeNull();
    expect(c.eksikVeriler).toEqual(expect.arrayContaining(["anlık hava verisi alınamadı", "seçili ürün yok"]));
    const none = buildChatContext({ province: null, profile: null, productKey: null, weather: null });
    expect(none.seciliIl).toBeNull();
    expect(none.eksikVeriler[0]).toMatch(/seçili il yok/);
  });
  it("system prompt carries the AGRI BRAIN rules", () => {
    expect(CHAT_SYSTEM).toMatch(/AGRI BRAIN/);
    expect(CHAT_SYSTEM).toMatch(/Türkçe/);
    expect(CHAT_SYSTEM).toMatch(/eksikVeriler/);
    expect(CHAT_SYSTEM).toMatch(/tarım dışında/);
  });
});
