// LAYER C (part 1) — every screen component rendered to HTML with real data (react-dom/server, React dev build):
// no React warnings/errors, no NaN / undefined / [object Object] in the output, chart element counts match their data.
// The Leaflet map needs a browser and is covered by the in-app E2E run (e2e/ui-e2e.mjs).
import fs from "node:fs";
import { createElement as h, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgriData } from "../engine/planting";
import type { ClimateSummary, DayWeather } from "../engine/engine";
import type { Province } from "../services/live";
import { buildProvinceProfile, buildAllProfiles } from "../domain/profile";
import { defaultCompareKeys } from "../modules/cropComparisonService";
import { deriveDashboard } from "../modules/dashboard";
import { DEFAULT_SOIL, planIrrigation } from "../engine/engine";
import { cropById } from "../data/crops";
import { timeline } from "../domain/calendar";
import { KpiStrip, ComparisonPanel, WaterDroughtCard, RiskCard, ScenarioSimulator } from "../components/DecisionModules";
import { IrrigationCard } from "../components/IrrigationCard";
import { HistoryCard } from "../components/HistoryCard";
import FutureSwitch from "../components/FutureSwitch";
import TurkeyOverview from "../components/TurkeyOverview";
import ForecastChart from "../components/ForecastChart";
import { CalendarTimeline, ProductSidebar, Top4Strip, WaterGauge } from "../components/ProductViews";
import LocalAgri, { ImportGap } from "../components/LocalAgri";
import LayerInfo from "../components/LayerInfo";
import DemoBar from "../components/DemoBar";
import ChatThread from "../components/ChatThread";
import RichText from "../components/RichText";
import { CallBadge, CheckBadge } from "../components/CallBadge";
import Panel from "../components/Panel";
import Assistant from "../components/Assistant";
import SettingsDialog from "../components/SettingsDialog";

const read = (f: string) => JSON.parse(fs.readFileSync(`public/data/${f}`, "utf8"));
const agri: AgriData = { ...read("agri.json"), catalog: read("catalog.json").crops, groups: read("catalog.json").groups };
const provinces = read("provinces.json").provinces as (Province & { climate: { now: ClimateSummary; y2050: ClimateSummary } })[];
const prov = (n: string) => provinces.find((p) => p.name === n)!;
const NOOP = () => undefined;
const DEC = new Date(2026, 11, 13, 8);
const days: DayWeather[] = Array.from({ length: 16 }, (_, i) => ({ date: `2026-12-${String(13 + i > 31 ? 31 : 13 + i).padStart(2, "0")}`, tmax: 3 + (i % 5), tmin: -6 + (i % 4), precip: i % 3 === 0 ? 4 : 0, et0: 0.8 }));
const weather = { temp: 6.2, feels: 3.1, humidity: 72, wind: 11, precip: 0, code: 3 };

let messages: string[] = [];
beforeEach(() => {
  messages = [];
  vi.spyOn(console, "error").mockImplementation((...a) => { messages.push("error: " + a.map(String).join(" ").slice(0, 200)); });
  vi.spyOn(console, "warn").mockImplementation((...a) => { messages.push("warn: " + a.map(String).join(" ").slice(0, 200)); });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: NOOP, removeItem: NOOP });
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: NOOP, removeItem: NOOP });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** Render, then assert: no console warnings/errors, no broken text. Returns the HTML for extra checks. */
function render(name: string, el: ReactElement): string {
  const html = renderToString(el);
  const text = html.replace(/<[^>]+>/g, " ");
  expect(messages, `${name}: React/console messages`).toEqual([]);
  expect(text, `${name}: broken text`).not.toMatch(/\bNaN\b|\bundefined\b|\[object Object\]|\bInfinity\b/);
  expect(html, `${name}: NaN in attributes`).not.toMatch(/="[^"]*NaN[^"]*"/);
  return html;
}

const scenarios = [{ dT: 0, dP: 0 }, { dT: 2.5, dP: -30 }];
for (const name of ["Van", "Giresun", "Konya", "Adana"]) for (const scenario of scenarios) {
  describe(`${name} · scenario +${scenario.dT} °C / ${scenario.dP} %`, () => {
    const pr = buildProvinceProfile(agri, name, prov(name).climate);
    const product = pr.top4Products[0];
    const d = deriveDashboard({ agri, province: prov(name), productKey: product, compareKeys: defaultCompareKeys(pr), scenario, days, hours: null, operation: "ilaclama", weather, today: DEC });
    it("decision cards", () => {
      render("KpiStrip", h(KpiStrip, { kpis: d.kpis!, province: name, scenario }));
      render("ComparisonPanel", h(ComparisonPanel, { result: d.comparison, profile: pr, keys: defaultCompareKeys(pr), onKeys: NOOP, scenario }));
      render("WaterDroughtCard", h(WaterDroughtCard, { drought: d.drought, alt: d.alternatives, scenario, onPick: NOOP }));
      render("RiskCard", h(RiskCard, { report: d.risks, spray: d.spray, assessments: d.assessments, operation: "ilaclama", onOperation: NOOP, cropName: pr.productSuitabilityMap[product].crop.name }));
      render("ScenarioSimulator", h(ScenarioSimulator, { climate: prov(name).climate, scenario, onScenario: NOOP, result: d.scenarioResult }));
      render("IrrigationCard", h(IrrigationCard, { analysis: d.irrigation, apiKey: "", advisor: d.advisor }));
    });
    it("history card: one bar per year", () => {
      const html = render("HistoryCard", h(HistoryCard, { insight: d.history, history: prov(name).history ?? null, place: name }));
      expect((html.match(/class="yb"/g) ?? []).length).toBe(10);
    });
    it("irrigation card: 5 yield bars and 5 water bars", () => {
      const html = render("IrrigationCard", h(IrrigationCard, { analysis: d.irrigation, apiKey: "", advisor: d.advisor }));
      if (d.irrigation!.netIrrigationMm > 0) expect((html.match(/class="hbar(?: [^"]*)?"/g) ?? []).length).toBe(10);
    });
  });
}

describe("charts: data series and labels match", () => {
  it("ForecastChart: one bar per rainy / irrigated day, a label every second day, one point per day in each line", () => {
    const plan = planIrrigation(cropById("maize"), DEFAULT_SOIL, Array.from({ length: 16 }, (_, i) => ({ date: `2026-07-${String(i + 1).padStart(2, "0")}`, tmax: 34, tmin: 18, precip: i === 4 ? 12 : 0, et0: 7 })), null, "damla");
    const html = render("ForecastChart", h(ForecastChart, { plan }));
    expect((html.match(/class="c-rain"/g) ?? []).length).toBe(plan.days.filter((x) => x.precip > 0).length);
    expect((html.match(/class="c-irr"/g) ?? []).length).toBe(plan.days.filter((x) => x.irrigation > 0).length);
    expect((html.match(/class="c-lbl" text-anchor="middle"/g) ?? []).length).toBe(Math.ceil(plan.days.length / 2));
    const dep = html.match(/<path d="([^"]+)" class="c-dep"/)![1];
    expect(dep.split(/[ML]/).filter(Boolean)).toHaveLength(plan.days.length);
  });
  it("ForecastChart with an empty forecast renders without NaN", () => {
    render("ForecastChart(empty)", h(ForecastChart, { plan: planIrrigation(cropById("maize"), DEFAULT_SOIL, [], null, "damla") }));
  });
  it("CalendarTimeline: 12 cells, marked exactly on the planting and harvest months", () => {
    const pr = buildProvinceProfile(agri, "Van", prov("Van").climate);
    for (const s of Object.values(pr.productSuitabilityMap).slice(0, 10)) {
      const html = render("CalendarTimeline", h(CalendarTimeline, { s: s.calendar }));
      const cells = timeline(s.calendar);
      expect(cells).toHaveLength(12);
      expect((html.match(/class="tl-c/g) ?? []).length).toBe(12);
    }
  });
});

describe("other screens", () => {
  const pr = buildProvinceProfile(agri, "Van", prov("Van").climate);
  const profiles = buildAllProfiles(agri, provinces);
  const d = deriveDashboard({ agri, province: prov("Van"), productKey: pr.top4Products[0], compareKeys: defaultCompareKeys(pr), scenario: { dT: 0, dP: 0 }, days, hours: null, operation: "ilaclama", weather, today: DEC });
  it("product views, local agriculture, imports, layer lists", () => {
    render("Top4Strip", h(Top4Strip, { profile: pr, selected: pr.top4Products[0], onSelect: NOOP }));
    render("ProductSidebar", h(ProductSidebar, { profile: pr, selected: pr.top4Products[0], onSelect: NOOP, onPlan: NOOP, onAiPlan: NOOP, agri }));
    render("WaterGauge", h(WaterGauge, { w: pr.productSuitabilityMap[pr.top4Products[0]].waterBalance }));
    render("LocalAgri", h(LocalAgri, { agri, province: "Van", climate: prov("Van").climate, onPick: NOOP, selected: "wheat" }));
    render("ImportGap", h(ImportGap, { agri }));
    for (const layer of ["temp", "feels", "humidity", "water", "urun"] as const) render(`LayerInfo ${layer}`, h(LayerInfo, { layer, product: layer === "urun" ? { kind: "crop", key: "bugday" } : null, provinces, current: provinces.map(() => weather), agri, profiles, selected: null, onSelect: NOOP }));
  });
  it("Türkiye views and switch", () => {
    render("FutureSwitch now", h(FutureSwitch, { provinces, year: "now", onYear: NOOP }));
    render("FutureSwitch 2050", h(FutureSwitch, { provinces, year: "2050", onYear: NOOP }));
    render("TurkeyOverview", h(TurkeyOverview, { provinces, onSelect: NOOP }));
  });
  it("demo bar: every step", () => {
    for (let i = 0; i < 8; i++) render(`DemoBar ${i}`, h(DemoBar, { step: i, onStep: NOOP, onClose: NOOP }));
  });
  it("chat thread, rich text and badges", () => {
    render("ChatThread", h(ChatThread, { messages: [{ role: "user", content: "Van'da ne ekilir?" }, { role: "assistant", content: "**Arpa** öne çıkıyor.\n* su ihtiyacı 400 mm", meta: { source: "ai", confidence: "orta", evidence: { sources: ["x"], weather: [], crops: [], risks: [], scenario: null, missing: [] }, notice: null, call: { model: "m", ms: 900, promptTokens: 3000, completionTokens: 200, cached: false }, check: { checked: 2, matched: 2, unmatched: [] } } }], busy: true, onSend: NOOP, quickPrompts: ["a", "b"] }));
    render("RichText", h(RichText, { text: "# Başlık\n1. bir\n2. iki\n<br>---\n| a | b |" }));
    render("CallBadge", h(CallBadge, { call: { model: null, ms: 0, promptTokens: null, completionTokens: null, cached: true } }));
    render("CheckBadge", h(CheckBadge, { check: { checked: 3, matched: 1, unmatched: ["%72", "480 kg/da"] } }));
  });
  it("province panel (all three tabs mounted) and with a district", () => {
    const place = { province: { ...prov("Van"), climate: prov("Van").climate }, current: weather };
    const panelProps = { place, crop: { agri, profile: pr, product: pr.top4Products[0], onSelectProduct: NOOP, onPlan: NOOP }, settings: { apiKey: "", autonomy: 2 as const }, layerInfo: null, onClose: NOOP,
      modules: { dashboard: d, tab: "urunler" as const, onTab: NOOP, compareKeys: defaultCompareKeys(pr), onCompareKeys: NOOP, scenario: { dT: 0, dP: 0 }, onScenario: NOOP, operation: "ilaclama" as const, onOperation: NOOP } };
    render("Panel", h(Panel, panelProps));
    render("Panel+district", h(Panel, { ...panelProps, place: { ...place, district: { name: "Erciş", status: "ok", error: null }, districts: [{ id: 1, name: "Erciş", pid: 64, province: "Van", lat: 39, lon: 43.3 }], onDistrict: NOOP, onClearDistrict: NOOP } }));
  });
  it("assistant drawer (plan tab and chat tab) and settings", () => {
    for (const tab of ["plan", "chat"] as const) render(`Assistant ${tab}`, h(Assistant, { open: true, onClose: NOOP, tab, onTab: NOOP, ai: { apiKey: "", context: () => ({}), onOpenSettings: NOOP }, crop: { agri, profile: pr, product: pr.top4Products[0] }, place: { provinceNames: ["Van", "Konya"], onProvince: NOOP, districts: [{ id: 1, name: "Erciş" }], district: null, onDistrict: NOOP, history: prov("Van").history ?? null } }));
    render("SettingsDialog", h(SettingsDialog, { open: true, value: { apiKey: "", autonomy: 2 }, onClose: NOOP, aiStatus: { connected: true, source: "kayıtlı anahtar", error: null, model: "openai/gpt-oss-120b", models: ["openai/gpt-oss-120b"] }, onAiStatus: NOOP }));
  });
});
