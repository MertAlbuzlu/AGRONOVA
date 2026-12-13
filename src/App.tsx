import { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useState, useRef } from "react";
import MapView from "./components/MapView";
import Panel from "./components/Panel";
import { PANEL_TABS, type PanelTab } from "./components/panelTabs";
import TurkeyOverview from "./components/TurkeyOverview";
import FutureSwitch from "./components/FutureSwitch";
import SettingsDialog, { loadSettings } from "./components/SettingsDialog";
import { currentWeather, districtClimate, forecast, hourly48, soil as fetchSoil, loadAgri, loadDistricts, loadProvinces, type Current, type DistrictClimate, type DistrictFeature, type Live, type Province } from "./services/live";
import { FEATURES, RULES, type OperationType } from "./config/agriRules";
import { storeGet, storeSet } from "./services/store";
import { deriveDashboard } from "./modules/dashboard";
import { defaultCompareKeys } from "./modules/cropComparisonService";
import { BASE_SCENARIO, type Scenario } from "./modules/climateScenarioService";
import type { HourWeather } from "./modules/agriRiskService";
import type { DayWeather, Soil } from "./engine/engine";
import { KpiStrip } from "./components/DecisionModules";
import DemoBar from "./components/DemoBar";
import { ImportGap } from "./components/LocalAgri";
import type { AgriData } from "./engine/planting";
import { buildAllProfiles, buildProvinceProfile, selectionReducer } from "./domain/profile";
import { LEVEL_LABEL } from "./domain/suitability";
import { Top4Strip } from "./components/ProductViews";
import ProductPicker from "./components/ProductPicker";
import LayerInfo from "./components/LayerInfo";
import Assistant from "./components/Assistant";
import { buildChatContext, withMentions } from "./ai/context";
import { DESKTOP_KEY, desktopAI, setActiveModel, type AiStatus } from "./ai/bridge";
import { cropColor, cropScoreRange, GROUP_COLORS, groupShares, legendFor, NO_DATA, scale, shareToT, WEATHER, weatherColor, type LayerId, type ProductSelection, type WeatherLayerId } from "./map/layers";
import "./App.css";

export default function App() {
  const [provinces, setProvinces] = useState<Province[] | null>(null);
  const [weather, setWeather] = useState<Live<Current[]> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [layer, setLayer] = useState<LayerId>("water"); // opens on the water balance: the problem the app solves, at a glance
  const [productSel, setProductSel] = useState<ProductSelection | null>(null);
  const [mapYear, setMapYear] = useState<"now" | "2050">("now"); // water balance map: today or the 2050 projection
  const [settings, setSettings] = useState(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [agri, setAgri] = useState<AgriData | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTab, setAiTab] = useState<"plan" | "chat">("plan");
  // Desktop: the main process holds the Groq API key; test it once at start.
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  useEffect(() => { desktopAI()?.test().then(setAiStatus); }, []);
  useEffect(() => setActiveModel(aiStatus?.model), [aiStatus]);
  const aiKey = aiStatus?.connected ? DESKTOP_KEY : settings.apiKey;
  const aiSettings = { ...settings, apiKey: aiKey };

  useEffect(() => { loadAgri().then(setAgri).catch((e) => setError(`Tarım verisi yüklenemedi: ${e.message}`)); }, []);
  useEffect(() => { loadProvinces().then((d) => setProvinces(d.provinces)).catch((e) => setError(`İl verisi yüklenemedi: ${e.message}`)); }, []);
  useEffect(() => {
    if (!provinces) return;
    const load = () => currentWeather(provinces).then(setWeather).catch((e) => setError(`Canlı hava verisi alınamadı: ${e.message}`));
    load();
    const t = setInterval(load, 10 * 60 * 1000); // Open-Meteo updates hourly; refresh every 10 min
    return () => clearInterval(t);
  }, [provinces]);

  // Demo provinces: keep their forecasts saved, so the demo runs even when Open-Meteo is rate-limited or offline.
  // Copies younger than their max age are reused, so this costs no requests on most starts.
  useEffect(() => {
    if (!provinces) return;
    (async () => {
      for (const n of ["Van", "Adana", "Konya"]) {
        const p = provinces.find((x) => x.name === n);
        if (p) { await forecast(p).catch(() => undefined); await hourly48(p).catch(() => undefined); }
      }
    })();
  }, [provinces]);

  // Every province's crop profile, computed once: drives the product map colours and the panels.
  const profiles = useMemo(() => (agri && provinces ? buildAllProfiles(agri, provinces) : {}), [agri, provinces]);

  // One selection state: picking a province (map, list or dropdown) resets the product to its largest crop.
  const [sel, dispatch] = useReducer(selectionReducer, { province: null, product: null });
  const provinceProfile = sel.province ? profiles[sel.province] ?? null : null;
  const selected = provinces && sel.province ? provinces.findIndex((p) => p.name === sel.province) : null;
  const [district, setDistrict] = useState<number | null>(null); // district (ilçe) feature id within the selected province
  const setSelected = useCallback((id: number | null) => {
    const name = id == null || !provinces ? null : provinces[id].name;
    setDistrict(null);
    dispatch({ type: "province", province: name, profile: name ? profiles[name] ?? null : null });
  }, [provinces, profiles]);

  // Districts: boundaries load on the first province selection; live weather for the province's districts in one request;
  // a district's 10-year climate is fetched when it is clicked and then drives the panel, the modules and the AI.
  const [allDistricts, setAllDistricts] = useState<DistrictFeature[] | null>(null);
  useEffect(() => { if (selected != null && selected >= 0 && !allDistricts) loadDistricts().then(setAllDistricts).catch(() => undefined); }, [selected, allDistricts]);
  const provDistricts = useMemo(() => (selected != null && selected >= 0 && allDistricts ? allDistricts.filter((d) => d.properties.pid === selected) : null), [allDistricts, selected]);
  const dFeat = provDistricts?.find((d) => d.properties.id === district)?.properties ?? null;
  const [dw, setDw] = useState<{ pid: number; data: Current[] } | null>(null);
  useEffect(() => {
    if (!provDistricts?.length || selected == null) return;
    currentWeather(provDistricts.map((d) => d.properties), `om-dcur-${selected}`).then((r) => setDw({ pid: selected, data: r.data })).catch(() => setDw(null));
  }, [provDistricts, selected]);
  const districtCurrent = useCallback((id: number) => {
    const i = provDistricts?.findIndex((d) => d.properties.id === id) ?? -1;
    return i >= 0 && dw?.pid === selected ? dw.data[i] ?? null : null;
  }, [provDistricts, dw, selected]);
  const [dc, setDc] = useState<{ id: number; data: DistrictClimate } | { id: number; error: string } | null>(null);
  const pickDistrict = useCallback((id: number | null) => {
    setDistrict(id);
    const d = provDistricts?.find((x) => x.properties.id === id)?.properties;
    if (id == null || !d) return;
    setDc(null);
    districtClimate(d).then((data) => setDc({ id, data })).catch((e) => setDc({ id, error: (e as Error).message }));
  }, [provDistricts]);
  const dClim = dc && dc.id === district && "data" in dc ? dc.data : null;
  const districtStatus = dFeat ? (dClim ? "ok" : dc && dc.id === district && "error" in dc ? "error" : "loading") : null;
  // With a district's climate loaded, crop suitability and water balance use it; TÜİK production stays province-level.
  const districtProfile = useMemo(() => (agri && sel.province && dClim ? buildProvinceProfile(agri, sel.province, dClim.climate) : null), [agri, sel.province, dClim]);
  const profile = districtProfile ?? provinceProfile;
  const baseProvince = selected != null && selected >= 0 && provinces ? provinces[selected] : null;
  const activeProvince = useMemo<Province | null>(() => (baseProvince && dFeat && dClim
    ? { ...baseProvince, id: 1000 + dFeat.id, lat: dFeat.lat, lon: dFeat.lon, climate: dClim.climate, history: dClim.history } // own id: forecasts are cached per id
    : baseProvince), [baseProvince, dFeat, dClim]);
  const activeCurrent = (dFeat ? districtCurrent(dFeat.id) : null) ?? (selected != null && weather ? weather.data[selected] ?? null : null);
  useEffect(() => { if (profile && !sel.product) dispatch({ type: "product", product: profile.top4Products[0] }); }, [profile, sel.product]);
  // Decision modules: comparison set, what-if scenario, operation type, province forecasts, panel tab.
  const [compareKeys, setCompareKeys] = useState<string[]>([]);
  const pendingCompare = useRef<string[] | null>(null); // set by the demo before the province switch lands
  useEffect(() => { setCompareKeys(pendingCompare.current ?? defaultCompareKeys(profile)); pendingCompare.current = null; }, [profile]);
  const [scenario, setScenarioNow] = useState<Scenario>(BASE_SCENARIO);
  const [scenarioDebounced, setScenarioDebounced] = useState<Scenario>(BASE_SCENARIO);
  useEffect(() => { const t = setTimeout(() => setScenarioDebounced(scenario), RULES.scenario.debounceMs); return () => clearTimeout(t); }, [scenario]);
  const [operation, setOperation] = useState<OperationType>("ilaclama");
  const [panelTab, setPanelTab] = useState<PanelTab>("urunler");
  // Forecasts are stored with the province they belong to, so a stale one is never shown for another province.
  // Forecasts and soil for the selected place (the district centre when a district is open), stored with its id.
  const [fc, setFc] = useState<{ id: number; days: DayWeather[] } | null>(null);
  const [hr, setHr] = useState<{ id: number; hours: HourWeather[] } | null>(null);
  const [sl, setSl] = useState<{ id: number; soil: Soil } | null>(null);
  useEffect(() => {
    if (!activeProvince) return;
    const p = activeProvince, id = p.id;
    forecast(p).then((f) => setFc({ id, days: f.data.days })).catch(() => setFc(null));
    hourly48(p).then((h) => setHr({ id, hours: h.data })).catch(() => setHr(null));
    fetchSoil(p).then((s) => setSl({ id, soil: s }));
  }, [activeProvince]);
  const days = fc && fc.id === activeProvince?.id ? fc.days : null;
  const hours = hr && hr.id === activeProvince?.id ? hr.hours : null;
  const soilNow = sl && sl.id === activeProvince?.id ? sl.soil : null;
  const sortedNames = useMemo(() => (provinces ?? []).map((p) => p.name).sort((a, b) => a.localeCompare(b, "tr")), [provinces]);

  // Picking a single crop on the map also selects it in the panels.
  const lastWeather = useRef<LayerId>("water"); // map to go back to when the product map is closed
  const pickProduct = (s: ProductSelection) => {
    if (layer !== "urun") lastWeather.current = layer;
    setProductSel(s);
    setLayer("urun");
    if (s.kind === "crop" && profile) dispatch({ type: "product", product: s.key });
  };

  // Map colours for the active layer.
  const shares = useMemo(() => (agri && productSel?.kind === "group" ? groupShares(agri, productSel.key) : null), [agri, productSel]);
  const maxShare = shares ? Math.max(...Object.values(shares)) : 0;
  const range = useMemo(() => (productSel?.kind === "crop" ? cropScoreRange(profiles, productSel.key) : ([0, 1] as [number, number])), [profiles, productSel]);
  const fill = useCallback((id: number) => {
    if (!provinces) return NO_DATA;
    const p = provinces[id];
    if (layer === "water" && mapYear === "2050" && p.climate) return weatherColor("water", p.climate.y2050.annualPrecip - p.climate.y2050.annualEt0!);
    if (layer !== "urun") return weatherColor(layer, WEATHER[layer].value(p, weather?.data[id]));
    if (!productSel) return NO_DATA;
    if (productSel.kind === "group") return scale(GROUP_COLORS, shareToT(shares?.[p.name] ?? 0, maxShare));
    return cropColor(profiles[p.name], productSel.key, range);
  }, [provinces, layer, weather, productSel, shares, maxShare, profiles, range, mapYear]);
  // Districts take the live weather layers' colours from their own centre; other layers show the province colour through.
  const districtFill = useCallback((id: number) => {
    if (!baseProvince || (layer !== "temp" && layer !== "feels" && layer !== "humidity")) return null;
    const c = districtCurrent(id);
    return c ? weatherColor(layer, WEATHER[layer].value(baseProvince, c)) : null;
  }, [layer, baseProvince, districtCurrent]);
  const tooltipLines = useCallback((id: number): string[] => {
    if (!provinces || !agri) return [];
    const name = provinces[id].name;
    const pr = profiles[name];
    if (layer === "urun" && productSel?.kind === "group") return [`${agri.groups.find((g) => g.key === productSel.key)!.name}: Türkiye üretiminin %${(shares?.[name] ?? 0).toFixed(1)}'i`];
    if (layer === "urun" && productSel?.kind === "crop") {
      const s = pr?.productSuitabilityMap[productSel.key];
      return s ? [`${s.crop.name}: ${s.status === "YESIL" ? `yetişir · ${LEVEL_LABEL[s.suitabilityLevel]}` : "yetişmez"}`] : [];
    }
    const c = provinces[id].climate;
    if (layer === "water" && c) return [`Su dengesi: bugün ${c.now.annualPrecip - c.now.annualEt0!} → 2050 ${c.y2050.annualPrecip - c.y2050.annualEt0!} mm/yıl`];
    return pr ? ["En çok üretilen: " + pr.top4Products.slice(0, 3).map((k) => pr.productSuitabilityMap[k].crop.name).join(", ")] : [];
  }, [provinces, agri, profiles, layer, productSel, shares]);
  const legend0 = legendFor(layer, productSel, agri);
  const legend = layer === "water" && mapYear === "2050" ? { ...legend0, title: "Su dengesi · 2050 projeksiyonu", note: "CMIP6 SSP2-4.5, 2040–2059" } : legend0;

  const dashboardRaw = useMemo(() => deriveDashboard({
    agri, province: activeProvince, district: dClim && dFeat ? dFeat.name : null, historySource: dClim ? "NASA POWER, ilçe merkezi" : "NASA POWER, il merkezi",
    productKey: sel.product, compareKeys, scenario: scenarioDebounced, days, hours, operation, soil: soilNow, weather: activeCurrent, weatherCached: weather?.cached,
  }), [agri, activeProvince, dClim, dFeat, sel.product, compareKeys, scenarioDebounced, days, hours, operation, soilNow, activeCurrent, weather]);
  const dashboard = useDeferredValue(dashboardRaw); // keeps slider dragging smooth

  // Presentation (dark) mode and the jury demo guide.
  const [dark, setDark] = useState(() => storeGet("ab-theme") === "dark");
  useEffect(() => { document.documentElement.dataset.theme = dark ? "dark" : "light"; storeSet("ab-theme", dark ? "dark" : "light"); }, [dark]);
  const [demo, setDemo] = useState<number | null>(null);
  const pendingDistrict = useRef<string | null>(null); // demo: open this district once the province's districts are loaded
  useEffect(() => {
    const want = pendingDistrict.current;
    const d = want ? provDistricts?.find((x) => x.properties.name === want) : null;
    if (d) { pendingDistrict.current = null; pickDistrict(d.properties.id); }
  }, [provDistricts, pickDistrict]);
  const demoStep = (i: number) => {
    setDemo(i);
    const van = provinces?.findIndex((p) => p.name === "Van") ?? -1;
    const adana = provinces?.findIndex((p) => p.name === "Adana") ?? -1;
    if (i !== 7) setAiOpen(false);
    if (i === 0) { setSelected(null); setLayer("water"); setMapYear("now"); setScenarioNow(BASE_SCENARIO); }
    if (i === 1) { setSelected(null); setLayer("water"); setMapYear("2050"); setScenarioNow(BASE_SCENARIO); }
    if (i === 2) { setMapYear("now"); if (van >= 0) setSelected(van); setLayer("temp"); setPanelTab("urunler"); setScenarioNow(BASE_SCENARIO); }
    if (i === 3) {
      const keys = ["arpa", "bugday", "sekerpancari"];
      if (sel.province === "Van") setCompareKeys(keys); else { pendingCompare.current = keys; if (van >= 0) setSelected(van); }
      dispatch({ type: "product", product: "sekerpancari" }); // after the province action in the same batch, so it is kept
      setPanelTab("urunler"); setScenarioNow(BASE_SCENARIO);
    }
    if (i === 4) {
      setScenarioNow(BASE_SCENARIO); setPanelTab("su"); setLayer("water");
      if (sel.province === "Adana" && provDistricts) { const k = provDistricts.find((x) => x.properties.name === "Kozan"); if (k) pickDistrict(k.properties.id); }
      else { pendingDistrict.current = "Kozan"; if (adana >= 0) setSelected(adana); }
      setTimeout(() => document.getElementById("gecmis")?.scrollIntoView({ behavior: "smooth" }), 600);
    }
    if (i === 5) { setPanelTab("su"); setScenarioNow({ ...RULES.scenario.demo }); setTimeout(() => document.getElementById("senaryo")?.scrollIntoView({ behavior: "smooth" }), 300); }
    if (i === 6) { setPanelTab("su"); setTimeout(() => document.getElementById("su")?.scrollIntoView({ behavior: "smooth" }), 300); }
    if (i === 7) { setScenarioNow(BASE_SCENARIO); setAiTab("chat"); setAiOpen(true); }
  };

  // What the AI chat sees: the same things the user sees.
  const aiContext = buildChatContext({
    layerLabel: layer === "urun" ? legend.title : WEATHER[layer as WeatherLayerId]?.label,
    province: selected != null && provinces ? provinces[selected] : null,
    profile, productKey: sel.product,
    weather: selected != null && weather ? weather.data[selected] ?? null : null, weatherCached: weather?.cached,
  });
  const openPlan = (key?: string) => { if (key) dispatch({ type: "product", product: key }); setAiTab("plan"); setAiOpen(true); };

  const layerInfo = provinces && <LayerInfo layer={layer} product={productSel} provinces={provinces} current={weather?.data ?? null} agri={agri} profiles={profiles} selected={selected} onSelect={setSelected} />;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><img className="logo" src={`${import.meta.env.BASE_URL}logo.png`} alt="" /><div><h1>AGRONOVA</h1><p>Yapay zekâ ile tarım planlama · Türkiye</p></div></div>
        <label className="ilsec">İl
          <select value={sel.province ?? ""} onChange={(e) => setSelected(e.target.value ? provinces!.findIndex((p) => p.name === e.target.value) : null)}>
            <option value="">Türkiye geneli</option>
            {sortedNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <nav className="layers" aria-label="Harita katmanı">
          {(Object.keys(WEATHER) as WeatherLayerId[]).map((k) => (
            <button key={k} className={layer === k ? "active" : ""} onClick={() => setLayer(k)} aria-pressed={layer === k}>{WEATHER[k].label}</button>
          ))}
          <ProductPicker agri={agri} value={productSel} active={layer === "urun"} onPick={pickProduct} onClear={() => { setLayer(lastWeather.current); setProductSel(null); }} />
        </nav>
        <div className="top-right">
          {/* Türkiye view only: the "Su, Risk & 2050" tab sits here; with a province selected it lives in the panel tabs (same panelTab state). */}
          {selected == null && <button className={"ghost" + (panelTab === "su" ? " active-demo" : "")} aria-pressed={panelTab === "su"}
            onClick={() => { const on = panelTab !== "su"; setPanelTab(on ? "su" : "urunler"); if (on) setLayer("water"); }}>{PANEL_TABS[1][1]}</button>}
          <button className={`ai-btn ${aiOpen ? "active" : ""}`} onClick={() => setAiOpen(!aiOpen)} title={aiKey ? `Groq bağlı · ${aiStatus?.model ?? ""}` : "Groq bağlı değil"}>🤖 Yapay zekâ <i className={`dot ${aiKey ? "on" : "off"}`} /></button>
          {weather && <span className={`live ${weather.cached ? "cached" : ""}`} title="Open-Meteo"><span className="lbl2">{weather.cached ? "Önbellek" : "Canlı"} · </span> {new Date(weather.fetchedAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</span>}
          {FEATURES.demoMode && <button className={"ghost" + (demo != null ? " active-demo" : "")} onClick={() => (demo == null ? demoStep(0) : setDemo(null))} aria-pressed={demo != null} title="Jüri demo rehberi" aria-label="Demo">🎬<span className="lbl"> Demo</span></button>}
          {FEATURES.darkMode && <button className="ghost" onClick={() => setDark(!dark)} aria-pressed={dark} title="Koyu / sunum modu" aria-label="Sunum modu">{dark ? "☀️" : "🌙"}<span className="lbl"> Sunum</span></button>}
          <button className="ghost" onClick={() => setSettingsOpen(true)} aria-label="Ayarlar">⚙️</button>
        </div>
      </header>

      {error && <p className="error banner" role="alert">{error}</p>}

      <main className={`main ${selected != null ? "with-panel" : ""} ${aiOpen ? "ai-open" : ""}`}>
        <div className="mapcol">
          {provinces ? (
            <>{FEATURES.kpiStrip && dashboard.kpis && sel.province && <KpiStrip kpis={dashboard.kpis} province={sel.province} scenario={scenarioDebounced} highlight={demo === 6} />}
            <MapView provinces={provinces} current={weather?.data ?? null} fill={fill} legend={legend} tooltipLines={tooltipLines} selected={selected} onSelect={setSelected}
              districts={provDistricts} districtFill={districtFill} districtCurrent={districtCurrent} selectedDistrict={district} onDistrict={pickDistrict} />
            {layer === "water" && selected == null && <FutureSwitch provinces={provinces} year={mapYear} onYear={setMapYear} />}</>
          ) : <div className="loading">Harita yükleniyor…</div>}
          {profile && <Top4Strip profile={profile} selected={sel.product} onSelect={(k) => dispatch({ type: "product", product: k })} />}
        </div>
        {provinces && selected != null && !provinces[selected].climate ? (
          <aside className="panel">
            <div className="panel-head"><h2>{provinces[selected].name}</h2><button className="icon-btn" onClick={() => setSelected(null)} aria-label="Paneli kapat">✕</button></div>
            <p className="card">İklim verisi hazırlanıyor.</p>
          </aside>
        ) : provinces && selected != null ? (
          <Panel province={{ ...activeProvince!, climate: activeProvince!.climate! }} current={activeCurrent} settings={aiSettings} agri={agri}
            district={dFeat ? { name: dFeat.name, status: districtStatus!, error: dc && "error" in dc ? dc.error : null, coastal: !!dClim?.et0FromProvince } : null} onClearDistrict={() => pickDistrict(null)}
            districts={provDistricts?.map((d) => d.properties) ?? null} onDistrict={pickDistrict}
            profile={profile} product={sel.product} onSelectProduct={(k) => dispatch({ type: "product", product: k })} onPlan={openPlan} layerInfo={layerInfo} onClose={() => setSelected(null)}
            modules={{ dashboard, tab: panelTab, onTab: setPanelTab, compareKeys, onCompareKeys: setCompareKeys, scenario, onScenario: setScenarioNow, operation, onOperation: setOperation }} />
        ) : (
          <aside className="panel intro">
            <h2>Türkiye tarım haritası</h2>
            {panelTab === "su" && <TurkeyOverview provinces={provinces ?? []} onSelect={(n) => setSelected(provinces!.findIndex((p) => p.name === n))} />}
            <p>Bir il seçin: o ilde en çok ne üretildiğini, neyin yetişip yetişmediğini ve ne zaman ekilip hasat edildiğini görün. Üstteki <b>Ürünler</b> menüsüyle bir ürünün hangi illerde yetiştiğini haritada görebilirsiniz.</p>
            {layerInfo}
            {agri && panelTab !== "su" && <section className="card"><ImportGap agri={agri} /></section>} {/* the import table is not part of the water / risk / 2050 view */}
            <p className="muted small">Kaynaklar: TÜİK, Open-Meteo, NASA POWER, Dünya Bankası, ISRIC SoilGrids, FAO, geoBoundaries/OSM, Esri.</p>
          </aside>
        )}
        <Assistant open={aiOpen} onClose={() => setAiOpen(false)} apiKey={aiKey} agri={agri} profile={profile} product={sel.product}
          tab={aiTab} onTab={setAiTab} context={(texts) => ({ ...(provinces && agri ? withMentions(aiContext, texts, { provinces, profiles, weather: weather?.data ?? null, weatherCached: weather?.cached }, agri.catalog) : aiContext), ...(FEATURES.aiAdvisor ? dashboard.advisor : {}) })} onOpenSettings={() => setSettingsOpen(true)}
          provinceNames={sortedNames} onProvince={(n) => setSelected(provinces!.findIndex((p) => p.name === n))}
          districts={provDistricts?.map((d) => ({ id: d.properties.id, name: d.properties.name })) ?? null}
          district={dFeat ? { id: dFeat.id, name: dFeat.name, status: districtStatus! } : null} onDistrict={pickDistrict} history={activeProvince?.history ?? null} />
      </main>
      {demo != null && <DemoBar step={demo} onStep={(i) => i >= 0 && demoStep(i)} onClose={() => { setDemo(null); setScenarioNow(BASE_SCENARIO); }} />}
      <SettingsDialog open={settingsOpen} value={settings} aiStatus={aiStatus} onAiStatus={setAiStatus} onClose={(s) => { setSettings(s); setSettingsOpen(false); }} />
    </div>
  );
}
