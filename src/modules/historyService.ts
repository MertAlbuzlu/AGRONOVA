// The last 10 years against today: how unusual the 16-day forecast is, how often frost, heat and rain happened
// in this month, how the last 3 years compare, and the temperature trend. Pure functions; inputs are measured history.
import type { DayWeather } from "../engine/engine";
import { MONTH_NAMES } from "../domain/calendar";

export interface YearRow { y: number; t: number; p: number; hot: number; frost: number }
export interface MonthRow { tx: number; tn: number; p: number; frostPct: number; hotPct: number; wetPct: number; heavyPct: number }
export interface ClimateHistory {
  period: string; // "2016-2025"
  years: YearRow[];
  months: MonthRow[]; // index 0 = January
  trend: { tempPerDecade: number; precipPctPerDecade: number; hotDaysPerDecade: number };
}

export interface HistoryInsight {
  period: string;
  source: string;
  month: { name: string; frostPct: number; hotPct: number; wetPct: number; heavyPct: number; normalTx: number; normalTn: number; normalP: number };
  forecast: { days: number; tForecast: number; tNormal: number; dT: number; pForecast: number; pNormal: number; pRatioPct: number | null } | null;
  recent: { label: string; dT: number; pPct: number };
  trend: { tempPerDecade: number; hotDaysPerDecade: number };
  sentences: string[];
}

const daysInMonth = (y: number, m0: number) => new Date(y, m0 + 1, 0).getDate();
const f1 = (x: number) => x.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
const signed = (x: number, unit: string) => `${x > 0 ? "+" : ""}${f1(x)}${unit}`;

export function analyzeHistory(h: ClimateHistory, days: DayWeather[] | null, today = new Date(), source = "NASA POWER"): HistoryInsight {
  const m0 = today.getMonth(), mr = h.months[m0];
  const month = { name: MONTH_NAMES[m0], frostPct: mr.frostPct, hotPct: mr.hotPct, wetPct: mr.wetPct, heavyPct: mr.heavyPct, normalTx: mr.tx, normalTn: mr.tn, normalP: mr.p };

  // Forecast vs the same calendar days in the 10-year climatology (monthly means, rain spread evenly over the month).
  let forecast: HistoryInsight["forecast"] = null;
  if (days?.length) {
    let tF = 0, tN = 0, pF = 0, pN = 0;
    for (const d of days) {
      const dt = new Date(d.date + "T00:00:00"), r = h.months[dt.getMonth()];
      tF += (d.tmax + d.tmin) / 2; tN += (r.tx + r.tn) / 2;
      pF += d.precip; pN += r.p / daysInMonth(dt.getFullYear(), dt.getMonth());
    }
    const n = days.length;
    forecast = { days: n, tForecast: +(tF / n).toFixed(1), tNormal: +(tN / n).toFixed(1), dT: +((tF - tN) / n).toFixed(1), pForecast: Math.round(pF), pNormal: Math.round(pN), pRatioPct: pN >= 2 ? Math.round((pF / pN) * 100) : null };
  }

  const ys = h.years, mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const last = ys.slice(-3), tAll = mean(ys.map((y) => y.t)), pAll = mean(ys.map((y) => y.p));
  const recent = { label: `${last[0].y}–${last[last.length - 1].y}`, dT: +(mean(last.map((y) => y.t)) - tAll).toFixed(1), pPct: Math.round((mean(last.map((y) => y.p)) / pAll - 1) * 100) };
  const trend = { tempPerDecade: h.trend.tempPerDecade, hotDaysPerDecade: h.trend.hotDaysPerDecade };

  const sentences: string[] = [];
  if (forecast) {
    const warm = Math.abs(forecast.dT) < 0.5 ? "son 10 yılın aynı dönemine yakın sıcaklıkta" : `son 10 yılın aynı dönemine göre ${f1(Math.abs(forecast.dT))} °C daha ${forecast.dT > 0 ? "sıcak" : "soğuk"}`;
    const rain = forecast.pRatioPct == null ? "" : `; beklenen yağış ${forecast.pForecast} mm, aynı dönemin normali ${forecast.pNormal} mm (oran: %${forecast.pRatioPct})`;
    sentences.push(`Önümüzdeki ${forecast.days} gün ${warm}${rain}.`);
  }
  sentences.push(`Son 10 yılın ${month.name} aylarında don görülen gün oranı %${Math.round(month.frostPct)}, yağışlı gün oranı %${Math.round(month.wetPct)}${month.hotPct >= 1 ? `, 35 °C üstü gün oranı %${Math.round(month.hotPct)}` : ""}.`);
  const pWord = Math.abs(recent.pPct) < 3 ? "yağış ortalamaya yakın" : `yağış %${Math.abs(recent.pPct)} daha ${recent.pPct > 0 ? "fazla" : "az"}`;
  sentences.push(`Son 3 yıl (${recent.label}) 10 yıllık ortalamaya göre ${signed(recent.dT, " °C")}, ${pWord}.`);
  sentences.push(`Sıcaklık eğilimi on yılda ${signed(trend.tempPerDecade, " °C")}${trend.hotDaysPerDecade ? `, 35 °C üstü gün ${signed(trend.hotDaysPerDecade, "")}` : ""} (10 yıllık kısa dizi: yön gösterir, kesin iklim eğilimi değildir).`);
  return { period: h.period, source, month, forecast, recent, trend, sentences };
}

/** Compact form for the Groq context: the model quotes these frequencies instead of guessing probabilities. */
export function historyContext(x: HistoryInsight) {
  return {
    not: `Geçmiş ${x.period} ölçümlerinden (${x.source}) hesaplanan sıklıklar. Olasılık sorularında bunları 'son 10 yılda gün oranı %X' diye kullan; gelecek garantisi değildir.`,
    donem: x.period,
    buAy: { ay: x.month.name, donGunuOrani_yuzde: x.month.frostPct, yagisliGunOrani_yuzde: x.month.wetPct, kuvvetliYagisGunuOrani_yuzde: x.month.heavyPct, sicakGunOrani_yuzde: x.month.hotPct, normalEnYuksek_C: x.month.normalTx, normalEnDusuk_C: x.month.normalTn, normalYagis_mm: x.month.normalP },
    tahminNormaleGore: x.forecast ? { gun: x.forecast.days, sicaklikFarki_C: x.forecast.dT, beklenenYagis_mm: x.forecast.pForecast, normalYagis_mm: x.forecast.pNormal, yagisNormalinYuzdesi: x.forecast.pRatioPct } : null,
    sonUcYil: { yillar: x.recent.label, sicaklikFarki_C: x.recent.dT, yagisFarki_yuzde: x.recent.pPct },
    egilim: { sicaklik_C_onYilda: x.trend.tempPerDecade, sicakGun_onYilda: x.trend.hotDaysPerDecade },
    ozet: x.sentences,
  };
}
export type HistoryContext = ReturnType<typeof historyContext>;
