// What the chat model is told about the screen: only data the app really has, labelled with units and source,
// plus an explicit list of what is missing so the model does not pretend to know it.
import type { ProvinceProfile } from "../domain/profile";
import type { Current, Province } from "../services/live";

export interface ChatContextInput {
  layerLabel?: string;
  province: Province | null;
  profile: ProvinceProfile | null;
  weather: Current | null; // live reading at the provincial capital
  weatherCached?: boolean;
  productKey: string | null;
}

export function buildChatContext({ layerLabel, province, profile, weather, weatherCached, productKey }: ChatContextInput) {
  const missing: string[] = [];
  if (!province) missing.push("seçili il yok (Türkiye geneli görünüyor)");
  if (province && !weather) missing.push("anlık hava verisi alınamadı");
  if (province && !province.climate) missing.push("il iklim özeti yok");
  missing.push("toprak analizi (pH, organik madde, besin) bu ekranda yok", "piyasa fiyatı ve maliyet verisi yok");

  const p = profile && productKey ? profile.productSuitabilityMap[productKey] : null;
  if (profile && !p) missing.push("seçili ürün yok");
  const c = province?.climate?.now;

  return {
    haritaKatmani: layerLabel ?? null,
    seciliIl: province?.name ?? null,
    anlikHava: province && weather ? {
      kaynak: weatherCached ? "Open-Meteo (son kayıtlı ölçüm, canlı değil)" : "Open-Meteo, il merkezi, canlı",
      sicaklik_C: weather.temp, hissedilen_C: weather.feels, nem_yuzde: weather.humidity,
      yagis_son_saat_mm: weather.precip, ruzgar_kmh: weather.wind,
    } : null,
    ilIklimi: c ? {
      kaynak: "NASA POWER 2022–2025 ortalaması, il merkezi",
      yillikOrtSicaklik_C: round(c.meanTemp), yillikYagis_mm: Math.round(c.annualPrecip),
      yillikDonGunu: c.frostDays, yillikSicakGun_30C_ustu: c.hotDays, kisTipi: profile?.regime ?? null,
    } : null,
    ilTarimi: profile ? {
      kaynak: "TÜİK bitkisel üretim, il bazında",
      enCokUretilen: profile.top4Products.map((k) => ({ urun: profile.productSuitabilityMap[k].crop.name, ton_yil: Math.round(profile.productSuitabilityMap[k].localTon) })),
      yetisir: profile.green.slice(0, 12).map((k) => profile.productSuitabilityMap[k].crop.name),
      yetismez: profile.red.map((k) => profile.productSuitabilityMap[k].crop.name),
    } : null,
    seciliUrun: p ? {
      urun: p.crop.name, durum: p.status === "YESIL" ? "yetişir" : "yetişmez", seviye: p.suitabilityLevel, gerekce: p.reason,
      ekimDonemi: p.calendar.plantingPeriod, hasatDonemi: p.calendar.harvestPeriod,
      suDengesi: {
        kaynak: "FAO-56 yaklaşımıyla uygulama hesabı (tahmin)",
        durum: p.waterBalance.status, ihtiyac_mm_sezon: Math.round(p.waterBalance.requirement),
        etkiliYagis_mm_sezon: Math.round(p.waterBalance.effectiveRain), denge_mm: Math.round(p.waterBalance.currentBalance),
        damlaSulama_m3_ha: Math.round(p.waterBalance.irrigationM3PerHa),
      },
    } : null,
    eksikVeriler: missing,
  };
}

const round = (n: number) => Math.round(n * 10) / 10;
