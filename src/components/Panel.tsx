import { useEffect, useMemo, useState } from "react";
import { CROPS, cropById } from "../data/crops";
import { forecastYield, planFertilizer, planIrrigation, rankCrops, stageOn, suitability, type IrrigationPlan } from "../engine/engine";
import { analyzeIrrigation, IRRIGATION_METHODS, methodLabel, type IrrigationMethod } from "../modules/irrigationAnalysisService";
import { MONTH_NAMES } from "../domain/calendar";
import { askAgent, buildContext, decideWithAI, decideWithRules, guard, type Context, type Decision, type Guarded } from "../ai/agent";
import { forecast, soil, weatherText, type Current, type District, type Province } from "../services/live";
import ForecastChart from "./ForecastChart";
import ChatThread, { nowTime, type ThreadMessage } from "./ChatThread";
import LocalAgri from "./LocalAgri";
import { ProductSidebar } from "./ProductViews";
import type { ProvinceProfile } from "../domain/profile";
import { localShare, recommend, topByTon, type AgriData } from "../engine/planting";
import type { Settings } from "./SettingsDialog";
import { FEATURES, RULES, type OperationType } from "../config/agriRules";
import type { Dashboard } from "../modules/dashboard";
import type { Scenario } from "../modules/climateScenarioService";
import { buildDecisionTrace, type TraceCrop } from "../modules/aiAdvisorService";
import { cropRisks, type RiskReport } from "../modules/agriRiskService";
import { lowerWaterAlternatives, type AlternativesResult } from "../modules/waterDroughtService";
import { ComparisonPanel, RiskCard, ScenarioSimulator, WaterDroughtCard } from "./DecisionModules";
import { IrrigationCard } from "./IrrigationCard";
import { HistoryCard } from "./HistoryCard";

import { PANEL_TABS, type PanelTab } from "./panelTabs";
export type { PanelTab };
export interface ModuleProps {
  dashboard: Dashboard; tab: PanelTab; onTab: (t: PanelTab) => void;
  compareKeys: string[]; onCompareKeys: (k: string[]) => void;
  scenario: Scenario; onScenario: (s: Scenario) => void;
  operation: OperationType; onOperation: (o: OperationType) => void;
}

const STEPS = ["Algıla", "Hesapla", "Karar ver", "Denetle", "Plana ekle"] as const;
const STEP_INFO = [
  "Canlı hava, 16 günlük tahmin, toprak nemi ve toprak yapısı çekiliyor",
  "FAO-56 su dengesi, FAO-33 verim ve azot dengesi hesaplanıyor",
  "Yapay zekâ ajanı verileri birlikte yorumlayıp karar veriyor",
  "Güvenlik kuralları: fiziksel ve yasal sınırlar kontrol ediliyor",
  "Otonomi seviyesine göre kararlar çiftçinin planına ekleniyor (tarla ekipmanına komut gönderilmez)",
];
type Status = "bekliyor" | "uygulandı" | "reddedildi";
interface LogEntry { time: string; text: string }

const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString("tr-TR", { day: "numeric", month: "long", weekday: "short" }) : "—");
const TYPE_ICON: Record<Decision["tur"], string> = { sulama: "💧", gübre: "🧪", koruma: "🛡️", ürün: "🌱", izleme: "👁️" };

export interface DistrictInfo { name: string; status: "loading" | "ok" | "error"; error: string | null; coastal?: boolean }
export default function Panel({ province, current, settings, agri, profile, product, onSelectProduct, onPlan, layerInfo, onClose, modules: m, district = null, onClearDistrict, districts = null, onDistrict }: {
  district?: DistrictInfo | null; onClearDistrict?: () => void; districts?: District[] | null; onDistrict?: (id: number | null) => void;
  modules: ModuleProps; onPlan: (cropKey?: string) => void; layerInfo: React.ReactNode; province: Province & { climate: NonNullable<Province["climate"]> }; current: Current | null; settings: Settings; agri: AgriData | null; profile: ProvinceProfile | null; product: string | null; onSelectProduct: (k: string) => void; onClose: () => void }) {
  const rankedNow = useMemo(() => rankCrops(province.climate.now), [province]);
  const rankedFut = useMemo(() => rankCrops(province.climate.y2050), [province]);
  const [cropId, setCropId] = useState(rankedNow[0].crop.id);
  // The loop follows the crop picked on the map/panel (when the FAO model covers it), so the screen tells one story.
  const productEngine = product && profile ? profile.productSuitabilityMap[product]?.crop.engineId ?? null : null;
  const productName = product && profile ? profile.productSuitabilityMap[product]?.crop.name ?? null : null;
  const [followed, setFollowed] = useState<string | null>(null);
  if (productEngine && followed !== productEngine) { setFollowed(productEngine); setCropId(productEngine); }
  // The plan's irrigation method comes from the irrigation card's analysis of the same crop (unsuitable methods disabled),
  // so the card, the plan and the AI never disagree. The user can still pick another suitable method.
  const placeLabel = district?.status === "ok" ? `${province.name} › ${district.name}` : province.name;
  const loopCatalog = profile ? Object.values(profile.productSuitabilityMap).find((p) => p.crop.engineId === cropId) ?? null : null;
  const loopIrr = useMemo(() => (loopCatalog ? analyzeIrrigation({ province: placeLabel, crop: loopCatalog, drought: m.dashboard.drought, soil: null }) : null), [loopCatalog, placeLabel, m.dashboard.drought]);
  const [chosen, setChosen] = useState<{ crop: string; method: IrrigationMethod } | null>(null);
  // No recommendation (rain covers the need): fall back to the first method suitable for this crop, never an unsuitable one.
  const method: IrrigationMethod = chosen?.crop === cropId ? chosen.method : loopIrr?.recommended ?? loopIrr?.methods.find((x) => x.suitable)?.method ?? "damla";
  const [step, setStep] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  // `trace`: water need, risks and alternatives of the loop's own crop, captured when it ran (not the panel's comparison set).
  const [result, setResult] = useState<{ ctx: Context; plan: IrrigationPlan; out: Guarded; fetchedAt: string; cached: boolean; trace: { crop: TraceCrop | null; risks: RiskReport | null; alternatives: AlternativesResult | null } } | null>(null);
  const [status, setStatus] = useState<Status[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [chat, setChat] = useState<ThreadMessage[]>([]);
  const [asking, setAsking] = useState(false);

  useEffect(() => { setCropId(productEngine ?? rankedNow[0].crop.id); setResult(null); setStep(-1); setChat([]); setLog([]); }, [province.id]);

  const addLog = (text: string) => setLog((l) => [{ time: new Date().toLocaleTimeString("tr-TR"), text }, ...l]);

  async function run() {
    setError(null); setResult(null); setChat([]);
    const crop = cropById(cropId);
    try {
      setStep(0);
      const [fc, sl] = await Promise.all([forecast(province), soil(province)]);
      setStep(1);
      const st = stageOn(crop, new Date());
      const now = suitability(crop, province.climate.now), fut = suitability(crop, province.climate.y2050);
      // Real production beats the simplified climate model: if TÜİK shows the crop is grown here,
      // lift today's suitability and keep only the model's 2050 change on top of it.
      const local = agri ? localShare(agri, province.name, crop.id) : 0;
      const evidence = local >= 1 ? 85 : local > 0 ? 70 : 0;
      if (evidence > now.score) {
        const delta = fut.score - now.score;
        now.score = evidence;
        now.limits = now.limits.filter((l) => l.includes("sulama"));
        fut.score = Math.max(0, Math.min(100, evidence + delta));
      }
      const plan = planIrrigation(crop, sl, fc.data.days, fc.data.soilMoisture, "damla", RULES.irrigation.methods[method].efficiency);
      const y = forecastYield(crop, now.score, plan);
      const f = planFertilizer(crop, sl, y.potential, fc.data.days, st);
      const month = new Date().getMonth() + 1;
      const extra = agri ? {
        ilUretimi: topByTon(agri, province.name, 8).map((c) => ({ urun: c.name, ton: Math.round(c.ton), turkiyePayi: +c.share.toFixed(1) })),
        ekimOnerileri: recommend(agri, province.name, province.climate.now, province.climate.y2050, month).slice(0, 8).map((r) => ({ urun: r.crop.name, zaman: r.when, etiketler: r.tags, yeterlilik: r.selfPercent == null ? null : Math.round(r.selfPercent) })),
      } : {};
      const ctx = buildContext({ ...province, name: placeLabel }, crop, now, fut, { now: rankedNow, fut: rankedFut }, st, current, sl, plan, y, f, methodLabel(method), extra);
      setStep(2);
      let out, mode: "ai" | "kural" = "kural";
      if (settings.apiKey) {
        try { out = await decideWithAI(settings.apiKey, ctx); mode = "ai"; }
        catch (e) { setError(`Yapay zekâ çağrısı başarısız, kural tabanlı motora geçildi: ${(e as Error).message}`); out = decideWithRules(ctx); }
      } else out = decideWithRules(ctx);
      setStep(3);
      const g = guard(out, ctx, mode);
      setStep(4);
      // Level 3: auto-apply confident decisions; level 2: wait for approval; level 1: advisory only.
      const s: Status[] = g.kararlar.map((d) => (settings.autonomy === 3 && d.guven >= 0.6 ? "uygulandı" : "bekliyor"));
      setStatus(s);
      const trace = {
        crop: loopCatalog ? { name: crop.name, needMm: loopCatalog.waterBalance.requirement, effectiveRainMm: loopCatalog.waterBalance.effectiveRain, method: methodLabel(method), irrigationMm: plan.totalGross } : null,
        risks: loopCatalog ? cropRisks(loopCatalog, fc.data.days) : null,
        alternatives: loopCatalog && profile ? lowerWaterAlternatives(profile, loopCatalog.crop.key, m.dashboard.drought) : null,
      };
      setResult({ ctx, plan, out: g, fetchedAt: fc.fetchedAt, cached: fc.cached, trace });
      g.kararlar.forEach((d, i) => s[i] === "uygulandı" && addLog(`Otomatik plana eklendi: ${d.baslik} (güven %${Math.round(d.guven * 100)})`));
      g.duzeltmeler.forEach((x) => addLog(`Güvenlik düzeltmesi: ${x}`));
      setStep(5);
    } catch (e) {
      setError(`Veri alınamadı: ${(e as Error).message}`); setStep(-1);
    }
  }

  function decide(i: number, s: Status) {
    setStatus((arr) => arr.map((x, k) => (k === i ? s : x)));
    addLog(`${s === "uygulandı" ? "Onaylandı, plana eklendi" : "Reddedildi"}: ${result!.out.kararlar[i].baslik}`);
  }

  async function ask(text: string) {
    if (!result || !settings.apiKey) return;
    const h: ThreadMessage[] = [...chat, { role: "user", content: text, time: nowTime() }];
    setChat(h); setAsking(true);
    const history = h.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    try { setChat([...h, { role: "assistant", content: await askAgent(settings.apiKey, result.ctx, result.out, history), time: nowTime() }]); }
    catch (err) { setChat([...h, { role: "assistant", content: `Cevap alınamadı: ${(err as Error).message}`, time: nowTime(), error: true }]); }
    setAsking(false);
  }

  const crop = cropById(cropId);
  // Crops that are in their growing season today and suit this place: one click away when the chosen crop is out of season.
  const inSeasonNow = CROPS.filter((c) => stageOn(c, new Date()).inSeason && suitability(c, province.climate.now).score >= 50).slice(0, 5);
  const st = stageOn(crop, new Date());
  const running = step >= 0 && step < 5;

  return (
    <aside className="panel" aria-label={`${province.name} paneli`}>
      <header className="panel-head">
        <div>
          <h2>{province.name}{district && <span className="crumb"> › {district.name}</span>}</h2>
          {districts && districts.length > 0 && (
            <label className="ilce-sec small">İlçe
              <select value={districts.find((d) => d.name === district?.name)?.id ?? ""} onChange={(e) => onDistrict?.(e.target.value === "" ? null : Number(e.target.value))}>
                <option value="">İl geneli (il merkezi)</option>
                {[...districts].sort((a, b) => a.name.localeCompare(b.name, "tr")).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              {district && <button className="ghost small" onClick={onClearDistrict}>İl geneline dön</button>}
            </label>
          )}
          {district?.status === "loading" && <p className="small muted">⏳ {district.name} ilçesinin 10 yıllık iklimi açılıyor…</p>}
          {district?.status === "error" && <p className="small bad-text">{district.name} ilçe iklimi alınamadı ({district.error}); il merkezi verisi gösteriliyor.</p>}
          {district?.status === "ok" && <p className="small muted">İklim, su ve risk hesapları {district.name} ilçe merkezine göre (NASA POWER 2016–2025); üretim (TÜİK) il geneli.{district.coastal ? " Kıyı ilçesi: buharlaşma (ET₀) il merkezinden alındı." : ""}</p>}
          {current && <p className="muted">{current.temp.toFixed(1)}°C · {weatherText(current.code)} · Nem %{current.humidity} · Rüzgâr {current.wind} km/s</p>}
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Paneli kapat">✕</button>
      </header>

      <nav className="ptabs" role="tablist" aria-label="Panel bölümleri">
        {PANEL_TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={m.tab === k} className={m.tab === k ? "active" : ""} onClick={() => m.onTab(k)}>{l}</button>)}
      </nav>

      {/* All tabs stay mounted (hidden), so switching keeps results, chat and scroll state. */}
      <div className="ptab" role="tabpanel" hidden={m.tab !== "urunler"}>
        {FEATURES.cropComparison && <ComparisonPanel result={m.dashboard.comparison} profile={m.dashboard.scenarioResult?.profile ?? profile} keys={m.compareKeys} onKeys={m.onCompareKeys} scenario={m.scenario} />}

        {profile && <ProductSidebar profile={profile} selected={product} onSelect={onSelectProduct} agri={agri} onAiPlan={onPlan}
          onPlan={(id) => { setCropId(id); m.onTab("ai"); }} />}

        {layerInfo}

        {agri ? (
          <LocalAgri agri={agri} province={province.name} climate={province.climate} selected={cropId}
            onPick={(id) => { setCropId(id); m.onTab("ai"); }} />
        ) : <p className="muted small">TÜİK üretim verisi yükleniyor…</p>}
      </div>

      <div className="ptab" role="tabpanel" hidden={m.tab !== "su"}>
        {FEATURES.climateHistory && <HistoryCard insight={m.dashboard.history} history={province.history ?? null} place={district?.status === "ok" ? `${province.name} › ${district.name}` : province.name} />}
        {FEATURES.waterDrought && <WaterDroughtCard drought={m.dashboard.drought} alt={m.dashboard.alternatives} scenario={m.scenario} onPick={onSelectProduct} />}
        {(FEATURES.agriRisk || FEATURES.sprayWindow) && <RiskCard report={m.dashboard.risks} spray={m.dashboard.spray} assessments={m.dashboard.assessments} operation={m.operation} onOperation={m.onOperation} cropName={profile && product ? profile.productSuitabilityMap[product]?.crop.name ?? null : null} />}
        {FEATURES.climateScenario ? <ScenarioSimulator climate={province.climate} scenario={m.scenario} onScenario={m.onScenario} result={m.dashboard.scenarioResult} /> : (

      <section className="card">
        <h3>İklim <span className="muted small">(son 10 yıl → 2050 tahmini)</span></h3>
        <div className="climate-grid">
          {([["Ort. sıcaklık", "meanTemp", "°C"], ["Yıllık yağış", "annualPrecip", "mm"], ["Don günü", "frostDays", "gün"], ["35°C+ gün", "hotDays", "gün"]] as const).map(([l, k, u]) => (
            <div key={k} className="metric"><span className="muted small">{l}</span><b>{province.climate.now[k]} {u}</b><span className="small delta">2050: {province.climate.y2050[k]} {u}</span></div>
          ))}
        </div>
      </section>
        )}
      </div>

      <div className="ptab" role="tabpanel" hidden={m.tab !== "ai"}>
      <section className="card brain" id="agri-brain">
        <h3>🧠 Sulama ve gübre planı (16 gün)</h3>
        <div className="row">
          <label>Ürün
            <select value={cropId} onChange={(e) => setCropId(e.target.value)}>
              {CROPS.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
            </select>
          </label>
          <label>Sulama yöntemi
            <select value={method} onChange={(e) => setChosen({ crop: cropId, method: e.target.value as IrrigationMethod })}>
              {IRRIGATION_METHODS.map((k) => {
                const r = loopIrr?.methods.find((x) => x.method === k);
                return <option key={k} value={k} disabled={r ? !r.suitable : false}>{methodLabel(k)} (%{Math.round(RULES.irrigation.methods[k].efficiency * 100)}){k === loopIrr?.recommended ? " · önerilen" : r && !r.suitable ? " · uygun değil" : ""}</option>;
              })}
            </select>
          </label>
        </div>
        {productName && !productEngine && <p className="small muted">ℹ️ {productName} için 16 günlük FAO sulama/verim modeli yok; listeden modeli olan bir ürün seçin.</p>}
        {!st.inSeason && (
          <div className="offseason small">
            <b>{crop.name} şu an sezon dışı</b> (ekim/başlangıç: {MONTH_NAMES[crop.sowMonth - 1]}). Önümüzdeki 16 gün için sulama ve gübre gerekmez; döngü bu dönemde koruma ve hazırlık kararları verir.
            {inSeasonNow.length > 0 && <div className="chips">Şu an sezonda olan ürünler: {inSeasonNow.map((c) => <button key={c.id} className="chip" onClick={() => setCropId(c.id)}>{c.icon} {c.name}</button>)}</div>}
          </div>
        )}
        <p className="muted small">Yer: <b>{placeLabel}</b> · Evre: <b>{st.stage}</b>{st.inSeason ? ` (sezonun ${st.day}. günü, Kc ${st.kc.toFixed(2)})` : ""} · Mod: <b>{settings.apiKey ? "Yapay zekâ (Groq)" : "Kural tabanlı"}</b> · Otonomi: <b>Seviye {settings.autonomy}</b></p>
        <button className="primary" onClick={run} disabled={running}>{running ? "Döngü çalışıyor…" : "Otonom döngüyü çalıştır"}</button>

        {step >= 0 && (
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s} className={i < step ? "done" : i === step ? "now" : ""}>
                <b>{s}</b><span className="small muted">{i === 2 && !settings.apiKey ? "Kural tabanlı motor karar veriyor (yapay zekâ için ayarlardan API anahtarı girin)" : STEP_INFO[i]}</span>
              </li>
            ))}
          </ol>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {result && step === 5 && (
          <div className="trace">
            <b>🧭 Analiz adımları</b>
            <ol>{buildDecisionTrace({ province: result.ctx.il, weather: current, drought: m.dashboard.drought, comparison: m.dashboard.comparison, alternatives: result.trace.alternatives, risks: result.trace.risks, mode: result.out.mode, decisions: result.out.kararlar.length, crop: result.trace.crop }).map((t, i) => <li key={i} className="small">{t}</li>)}</ol>
            <p className="small muted">Bu adımlar uygulamanın kullandığı veri ve hesaplardır; modelin iç düşünceleri değildir.</p>
          </div>
        )}
      </section>

      {FEATURES.waterDrought && <IrrigationCard analysis={m.dashboard.irrigation} apiKey={settings.apiKey} advisor={m.dashboard.advisor} />}

      {result && (
        <>
          <section className="card">
            {result.plan.days.every((d) => d.stage === "sezon dışı") ? (
              <p className="offseason small"><b>{result.ctx.urun.ad} bu 16 günde sezon dışı:</b> sulama ve gübre planı yok (sıfır değil, gereksiz). Kararlar dönem dışı koruma ve hazırlık içindir. Sezonluk su ve verim karşılaştırması için Sulama Yöntemleri kartına bakın.</p>
            ) : (
              <div className="kpis">
                <div className="kpi"><span>Planlanan sulama (16 gün)</span><b>{Math.round(result.plan.totalGross)} m³/da</b><small>net {Math.round(result.plan.totalNet)} mm · {result.ctx.sulama.yontem}</small></div>
                <div className="kpi"><span>Su tasarrufu (16 gün)</span><b>{Math.round(result.plan.savedM3PerHa / 10).toLocaleString("tr-TR")} m³/da</b><small>klasik salma sulamaya göre</small></div>
                <div className="kpi"><span>Sulamazsanız verim kaybı</span><b>%{result.ctx.verim.withPlan > 0 ? Math.max(0, Math.round((1 - result.ctx.verim.rainfed / result.ctx.verim.withPlan) * 100)) : 0}</b><small>{(() => { const y = loopIrr?.methods.find((x) => x.method === method)?.yieldKgDa; return y != null ? `sezonluk tahmini verim ${y.toLocaleString("tr-TR")} kg/da` : "16 günlük su stresi (FAO-33)"; })()}</small></div>
                <div className="kpi"><span>Azot önerisi</span><b>{(result.ctx.gubre.recommendKgHa / 10).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} kg N/da</b><small>{result.ctx.gubre.bestDate ? `en uygun gün ${fmtDate(result.ctx.gubre.bestDate)}` : result.ctx.gubre.reason}</small></div>
              </div>
            )}
            <ForecastChart plan={result.plan} />
            <p className="muted small">Veri: Open-Meteo {result.cached ? "(önbellek)" : "(canlı)"} {new Date(result.fetchedAt).toLocaleString("tr-TR")} · Toprak: {result.ctx.toprak.source}, {result.ctx.toprak.texture} (kil %{result.ctx.toprak.clay}, kum %{result.ctx.toprak.sand})</p>
          </section>

          <section className="card">
            <h3>Kararlar <span className={`badge ${result.out.mode}`}>{result.out.mode === "ai" ? "Yapay zekâ" : "Kural tabanlı"}</span></h3>
            <p>{result.out.ozet}</p>
            {/* The guard always reports, so its role is visible even when nothing needed correcting. */}
            <div className="guard">
              <b>🛡️ Güvenlik denetimi</b>
              {result.out.duzeltmeler.length > 0
                ? <ul>{result.out.duzeltmeler.map((x, i) => <li key={i} className="small">{x}</li>)}</ul>
                : <p className="small">{result.out.kararlar.length} karar tahmin tarihleri, FAO-56 sulama sınırı, azot dengesi ve sezon kuralına göre kontrol edildi; düzeltme gerekmedi.</p>}
            </div>
            {result.out.uyarilar.length > 0 && <ul className="warnings">{result.out.uyarilar.map((u, i) => <li key={i}>⚠️ {u}</li>)}</ul>}
            <div className="decisions">
              {result.out.kararlar.map((d, i) => (
                <article key={i} className={`decision ${status[i]}`}>
                  <header>
                    <span className="d-type">{TYPE_ICON[d.tur]} {d.tur}</span>
                    <span className="d-conf" title="Güven">%{Math.round(d.guven * 100)}</span>
                  </header>
                  <h4>{d.baslik}</h4>
                  <p className="d-action">{d.eylem}</p>
                  <p className="small muted">{fmtDate(d.tarih)}{d.miktar != null ? ` · ${d.miktar} ${d.birim ?? ""}` : ""}</p>
                  <details><summary>Gerekçe</summary><p className="small">{d.gerekce}</p><p className="small muted">Kaynak: {d.kaynaklar.join(", ")}</p></details>
                  {status[i] === "bekliyor" && settings.autonomy >= 2 ? (
                    <div className="d-actions"><button onClick={() => decide(i, "uygulandı")}>Onayla</button><button className="ghost" onClick={() => decide(i, "reddedildi")}>Reddet</button></div>
                  ) : (
                    <p className="small d-status">{status[i] === "uygulandı" ? "✓ Plana eklendi" : status[i] === "reddedildi" ? "✕ Reddedildi" : "Öneri"}</p>
                  )}
                </article>
              ))}
            </div>
          </section>

          <section className="card">
            <h3>2050 görünümü</h3>
            <p>{result.out.iklim2050}</p>
            <p className="muted small">Bu ilde {crop.name} uygunluğu: bugün {result.ctx.iklimUygunluk.bugun}/100 → 2050 {result.ctx.iklimUygunluk.y2050}/100</p>
          </section>

          <section className="card">
            <h3>AGRI BRAIN'e sor</h3>
            {settings.apiKey ? (
              <ChatThread className="panel-thread" messages={chat} busy={asking} onSend={ask} placeholder="Ör. Neden bu hafta gübre yok?" />
            ) : <p className="muted small">Soru sormak için ⚙️ Ayarlar'dan Groq bağlantısı kurun.</p>}
          </section>

          {log.length > 0 && (
            <section className="card">
              <h3>Karar günlüğü</h3>
              <ul className="log">{log.map((l, i) => <li key={i} className="small"><span className="muted">{l.time}</span> {l.text}</li>)}</ul>
            </section>
          )}
        </>
      )}
      </div>
    </aside>
  );
}
