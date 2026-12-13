// What the chat model is told: only data the app really has, labelled with units and source, plus an explicit
// list of what is missing so the model does not pretend to know it. Provinces and crops named in the conversation
// are looked up too, so "Giresun'da ne ekerim?" works even when no province is selected on the map.
import { MONTH_NAMES } from "../domain/calendar";
import type { ProductSuitability, ProvinceProfile } from "../domain/profile";
import type { Current, Province } from "../services/live";

export interface ChatContextInput {
  layerLabel?: string;
  province: Province | null;
  profile: ProvinceProfile | null;
  weather: Current | null; // live reading at the provincial capital
  weatherCached?: boolean;
  productKey: string | null;
  today?: Date;
}

/** Everything needed to describe any province named in the conversation. */
export interface ChatLookup {
  provinces: Province[];
  profiles: Record<string, ProvinceProfile>;
  weather: (Current | null)[] | null; // same order as provinces
  weatherCached?: boolean;
}

const lower = (s: string) => s.toLocaleLowerCase("tr");
const words = (text: string) => lower(text).replace(/[’'`]/g, "").split(/[^a-zçğıöşü0-9]+/).filter(Boolean);

/** Province names mentioned in the text (suffixes allowed: "Giresun'da", "giresunda"); newest mention first. */
export function provincesInText(texts: string[], names: string[], max = 3): string[] {
  const found: string[] = [];
  for (const t of texts) {
    const ws = words(t);
    for (const n of names) {
      const key = lower(n).replace(/\s+/g, "");
      if (!found.includes(n) && ws.some((w) => w.startsWith(key))) found.push(n);
    }
    if (found.length >= max) break;
  }
  return found.slice(0, max);
}

/** Catalogue keys of crops mentioned in the text; the last letter is dropped so "fındığı", "domatesi" still match. */
export function cropsInText(texts: string[], crops: { key: string; name: string }[], max = 4): string[] {
  const ws = texts.flatMap(words);
  const stem = (n: string) => { const w = lower(n.split(/[\s(]/)[0]); return w.length > 4 ? w.slice(0, -1) : w; };
  return crops.filter((c) => ws.some((w) => w.startsWith(stem(c.name)))).map((c) => c.key).slice(0, max);
}

const round = (n: number) => Math.round(n * 10) / 10;

function weatherBlock(w: Current | null, cached?: boolean) {
  return w ? {
    kaynak: cached ? "Open-Meteo (son kayıtlı ölçüm, canlı değil)" : "Open-Meteo, il merkezi, canlı",
    sicaklik_C: w.temp, hissedilen_C: w.feels, nem_yuzde: w.humidity, yagis_son_saat_mm: w.precip, ruzgar_kmh: w.wind,
  } : null;
}

function cropBlock(p: ProductSuitability) {
  return {
    urun: p.crop.name, durum: p.status === "YESIL" ? "yetişir" : "yetişmez", seviye: p.suitabilityLevel, gerekce: p.reason,
    ekimDonemi: p.calendar.plantingPeriod, hasatDonemi: p.calendar.harvestPeriod,
    suDengesi: {
      kaynak: "FAO-56 yaklaşımıyla uygulama hesabı (tahmin)",
      durum: p.waterBalance.status, ihtiyac_mm_sezon: Math.round(p.waterBalance.requirement),
      etkiliYagis_mm_sezon: Math.round(p.waterBalance.effectiveRain), denge_mm: Math.round(p.waterBalance.currentBalance),
      damlaSulama_m3_ha: Math.round(p.waterBalance.irrigationM3PerHa),
    },
  };
}

/** One province: live weather, climate, TÜİK production, what grows, what can be planted this month. */
function provinceBlock(province: Province, profile: ProvinceProfile | null, w: Current | null, cached: boolean | undefined, month: number, cropKeys: string[] = []) {
  const c = province.climate?.now;
  const map = profile?.productSuitabilityMap ?? {};
  return {
    il: province.name,
    anlikHava: weatherBlock(w, cached),
    ilIklimi: c ? {
      kaynak: "NASA POWER 2016–2025 (10 yıl) ortalaması, il merkezi",
      yillikOrtSicaklik_C: round(c.meanTemp), yillikYagis_mm: Math.round(c.annualPrecip),
      yillikDonGunu: c.frostDays, yillikSicakGun_30C_ustu: c.hotDays, kisTipi: profile?.regime ?? null,
    } : null,
    ilTarimi: profile ? {
      kaynak: "TÜİK bitkisel üretim, il bazında",
      enCokUretilen: profile.top4Products.map((k) => ({ urun: map[k].crop.name, ton_yil: Math.round(map[k].localTon) })),
      yetisir: profile.green.slice(0, 12).map((k) => map[k].crop.name),
      yetismez: profile.red.map((k) => map[k].crop.name),
      // Planting windows from the app's calendar for this province's winter type.
      buAyEkilebilir: profile.green.filter((k) => map[k].calendar.plantingMonths.includes(month))
        .map((k) => ({ urun: map[k].crop.name, ekim: map[k].calendar.plantingPeriod.join(", "), hasat: map[k].calendar.harvestPeriod.join(", ") })),
    } : null,
    sorulanUrunler: cropKeys.filter((k) => map[k]).map((k) => cropBlock(map[k])),
  };
}

export function buildChatContext({ layerLabel, province, profile, weather, weatherCached, productKey, today = new Date() }: ChatContextInput) {
  const missing: string[] = [];
  if (!province) missing.push("haritada seçili il yok (Türkiye geneli görünüyor)");
  if (province && !weather) missing.push("seçili il için anlık hava verisi alınamadı");
  if (province && !province.climate) missing.push("il iklim özeti yok");
  missing.push("toprak analizi (pH, organik madde, besin) uygulamada yok", "piyasa fiyatı ve maliyet verisi yok");
  const p = profile && productKey ? profile.productSuitabilityMap[productKey] : null;
  const month = today.getMonth() + 1;
  const sel = province ? provinceBlock(province, profile, weather, weatherCached, month) : null;

  return {
    bugun: `${today.getDate()} ${MONTH_NAMES[month - 1]} ${today.getFullYear()} (şu an ${MONTH_NAMES[month - 1]} ayı)`,
    haritaKatmani: layerLabel ?? null,
    seciliIl: province?.name ?? null,
    anlikHava: sel?.anlikHava ?? null,
    ilIklimi: sel?.ilIklimi ?? null,
    ilTarimi: sel?.ilTarimi ?? null,
    seciliUrun: p ? cropBlock(p) : null,
    eksikVeriler: missing,
  };
}

/** Adds the provinces and crops named in the conversation (user messages, newest first) to the screen context. */
export function withMentions(base: ReturnType<typeof buildChatContext>, userTexts: string[], look: ChatLookup, crops: { key: string; name: string }[], today = new Date()) {
  const names = look.provinces.map((p) => p.name);
  const newestFirst = [...userTexts].reverse();
  const mentioned = provincesInText(newestFirst, names);
  const cropKeys = cropsInText(newestFirst.slice(0, 2), crops);
  const month = today.getMonth() + 1;
  const blocks = mentioned.map((n) => {
    const i = names.indexOf(n);
    return provinceBlock(look.provinces[i], look.profiles[n] ?? null, look.weather?.[i] ?? null, look.weatherCached, month, cropKeys);
  });
  // A crop asked about without a province name: answer for the selected province if there is one.
  if (!blocks.length && cropKeys.length && base.seciliIl) {
    const i = names.indexOf(base.seciliIl);
    if (i >= 0) blocks.push(provinceBlock(look.provinces[i], look.profiles[base.seciliIl] ?? null, look.weather?.[i] ?? null, look.weatherCached, month, cropKeys));
  }
  const eksikVeriler = blocks.length ? base.eksikVeriler.filter((m) => !m.startsWith("haritada seçili il yok")) : base.eksikVeriler;
  return { ...base, sorudaGecenIller: blocks, eksikVeriler };
}
