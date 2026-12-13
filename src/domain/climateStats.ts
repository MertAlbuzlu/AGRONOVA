// Climate summary and 10-year history from a daily series, computed the same way as scripts/prepare-data.mjs
// does for provinces (FAO-56 Hargreaves ET₀, CMIP6 monthly delta change for 2050). Used for districts in the app.
// shortcut: duplicated from the data script (plain .mjs, not importable here); keep the two in step.
import type { ClimateSummary } from "../engine/engine";
import type { ClimateHistory } from "../modules/historyService";

export interface Day { year: number; month: number; doy: number; tx: number; tn: number; p: number } // month 0-11
export interface MonthDelta { dx: number; dn: number; pr: number }

// FAO-56 eq. 21: extraterrestrial radiation (MJ m-2 day-1); eq. 52: Hargreaves ET₀ (mm/day).
function ra(latDeg: number, doy: number) {
  const phi = (latDeg * Math.PI) / 180, dr = 1 + 0.033 * Math.cos((2 * Math.PI * doy) / 365), d = 0.409 * Math.sin((2 * Math.PI * doy) / 365 - 1.39);
  const ws = Math.acos(-Math.tan(phi) * Math.tan(d));
  return ((24 * 60) / Math.PI) * 0.082 * dr * (ws * Math.sin(phi) * Math.sin(d) + Math.cos(phi) * Math.cos(d) * Math.sin(ws));
}
const hargreaves = (tx: number, tn: number, raMJ: number) => Math.max(0, 0.0023 * ((tx + tn) / 2 + 17.8) * Math.sqrt(Math.max(0, tx - tn)) * 0.408 * raMJ);

export function summarize(days: Day[], lat: number, years: number): ClimateSummary {
  let tsum = 0, p = 0, et0 = 0, gdd = 0, frost = 0, hot = 0, minT = 99;
  for (const d of days) {
    const tm = (d.tx + d.tn) / 2;
    tsum += tm; p += d.p; et0 += hargreaves(d.tx, d.tn, ra(lat, d.doy)); gdd += Math.max(0, tm - 10);
    if (d.tn < 0) frost++;
    if (d.tx >= 35) hot++;
    minT = Math.min(minT, d.tn);
  }
  const k = 1 / years;
  return { meanTemp: +(tsum / days.length).toFixed(1), annualPrecip: Math.round(p * k), annualEt0: Math.round(et0 * k), gdd10: Math.round(gdd * k), frostDays: Math.round(frost * k), hotDays: Math.round(hot * k), absMin: +minT.toFixed(1) };
}

export function history(days: Day[]): ClimateHistory {
  const years: Record<number, { n: number; t: number; p: number; hot: number; frost: number }> = {};
  const months = Array.from({ length: 12 }, () => ({ n: 0, tx: 0, tn: 0, p: 0, frost: 0, hot: 0, wet: 0, heavy: 0 }));
  for (const d of days) {
    const y = (years[d.year] ??= { n: 0, t: 0, p: 0, hot: 0, frost: 0 });
    y.n++; y.t += (d.tx + d.tn) / 2; y.p += d.p; if (d.tx >= 35) y.hot++; if (d.tn < 0) y.frost++;
    const m = months[d.month];
    m.n++; m.tx += d.tx; m.tn += d.tn; m.p += d.p;
    if (d.tn < 0) m.frost++; if (d.tx >= 35) m.hot++; if (d.p >= 1) m.wet++; if (d.p >= 20) m.heavy++;
  }
  const rows = Object.entries(years).filter(([, y]) => y.n >= 360).map(([y, v]) => ({ y: +y, t: +(v.t / v.n).toFixed(1), p: Math.round(v.p), hot: v.hot, frost: v.frost }));
  const slope = (k: "t" | "p" | "hot") => {
    const xs = rows.map((r) => r.y), ys = rows.map((r) => r[k]), mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
    return (xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0)) * 10;
  };
  const meanP = rows.reduce((s, r) => s + r.p, 0) / rows.length;
  const pct = (a: number, n: number) => Math.round((a / n) * 1000) / 10;
  return {
    period: `${rows[0].y}-${rows[rows.length - 1].y}`,
    years: rows,
    months: months.map((m) => ({ tx: +(m.tx / m.n).toFixed(1), tn: +(m.tn / m.n).toFixed(1), p: Math.round(m.p / rows.length), frostPct: pct(m.frost, m.n), hotPct: pct(m.hot, m.n), wetPct: pct(m.wet, m.n), heavyPct: pct(m.heavy, m.n) })),
    trend: { tempPerDecade: +slope("t").toFixed(2), precipPctPerDecade: Math.round((slope("p") / meanP) * 100), hotDaysPerDecade: Math.round(slope("hot")) },
  };
}

/** Today's normals, the 2050 projection (same delta-change method as provinces) and the history, from daily data. */
export function climateFromDaily(days: Day[], lat: number, deltas: MonthDelta[]) {
  const years = new Set(days.map((d) => d.year)).size;
  const future = days.map((d) => ({ ...d, tx: d.tx + deltas[d.month].dx, tn: d.tn + deltas[d.month].dn, p: d.p * deltas[d.month].pr }));
  return { climate: { now: summarize(days, lat, years), y2050: summarize(future, lat, years) }, history: history(days) };
}
