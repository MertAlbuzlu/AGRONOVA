// Views of the decision modules. No business logic here: everything comes from src/modules via the dashboard.
import { useState } from "react";
import { RISK_GROUPS, RISK_LABELS, RULES, type AssessedRisk, type OperationType, type RiskKind } from "../config/agriRules";
import { LEVEL_LABEL, type RiskAssessment } from "../modules/riskCatalogService";
import type { ProvinceProfile } from "../domain/profile";
import { DIMENSION_LABEL, type ComparisonResult, type Dimension } from "../modules/cropComparisonService";
import { DROUGHT_LABEL, type AlternativesResult, type DroughtAnalysis, type SustainabilityKpis } from "../modules/waterDroughtService";
import { RISK_LABEL, WINDOW_LABEL, type OperationWindow, type RiskReport } from "../modules/agriRiskService";
import { isBase, presets, type Scenario, type ScenarioResult } from "../modules/climateScenarioService";
import type { ClimateSummary } from "../engine/engine";
import { DEMO_TARGET } from "../demo/demoSteps";

const ScenarioTag = ({ s }: { s: Scenario }) => (isBase(s) ? null : <span className="badge scen" title="Senaryo hesabı, gerçek ölçüm değil">Senaryo +{s.dT}°C, %{s.dP} yağış</span>);

// ---------- KPI strip (top edge of the map) ----------
export function KpiStrip({ kpis, province, scenario, highlight }: { kpis: SustainabilityKpis; province: string; scenario: Scenario; highlight?: boolean }) {
  const items = [["💧", kpis.waterSaving], ["🛡️", kpis.resilience], ["🚿", kpis.irrigation]] as const;
  return (
    <>
    <div className={`kpi-strip ${highlight ? "pulse" : ""}`} role="region" aria-label={`${province} sürdürülebilirlik göstergeleri`}>
      {items.map(([icon, k]) => (
        <div key={k.label} className="kpi-card" title={`${k.note}${k.estimated ? " · tahmini değer" : ""}`}>
          <span className="kpi-l">{icon} {k.label}</span>
          <b className="kpi-v">{k.display}</b>
          <span className="kpi-n">{k.note}</span>
        </div>
      ))}
    </div>
    {/* Outside the centred strip: pinned to the map's top-right corner */}
    {!isBase(scenario) && <span className="kpi-scen" title={`Senaryo hesabı (+${scenario.dT} °C, %${scenario.dP} yağış), gerçek ölçüm değil`}>Senaryo</span>}
    </>
  );
}

// ---------- Crop comparison ----------
export function ComparisonPanel({ result, profile, keys, onKeys, scenario }: { result: ComparisonResult | null; profile: ProvinceProfile | null; keys: string[]; onKeys: (k: string[]) => void; scenario: Scenario }) {
  if (!profile) return null;
  const map = profile.productSuitabilityMap;
  const options = [...profile.green, ...profile.red];
  const max = RULES.comparison.maxCompared;
  const setAt = (i: number, k: string) => onKeys(Object.assign([...keys], { [i]: k }).filter(Boolean));
  return (
    <section className="card cmp" id="karsilastir">
      <h3>⚖️ Ürün karşılaştırma <ScenarioTag s={scenario} /></h3>
      <div className="cmp-pick">
        {Array.from({ length: max }, (_, i) => (
          <select key={i} value={keys[i] ?? ""} aria-label={`${i + 1}. ürün`} onChange={(e) => (e.target.value ? setAt(i, e.target.value) : onKeys(keys.filter((_, j) => j !== i)))}>
            <option value="">{i < 2 ? "Ürün seçin" : "+ 3. ürün (isteğe bağlı)"}</option>
            {options.map((k) => <option key={k} value={k} disabled={keys.includes(k) && keys[i] !== k}>{map[k].crop.icon} {map[k].crop.name}{map[k].status === "KIRMIZI" ? " (yetişmez)" : ""}</option>)}
          </select>
        ))}
      </div>
      {result && result.crops.length > 0 && (
        <>
          <p className={`cmp-winner ${result.uncertain ? "uncertain" : ""}`}>{result.winner ? "🏆 " : result.uncertain ? "⚠️ " : "🤝 "}{result.reason}</p>
          <div className="cmp-grid" style={{ gridTemplateColumns: `150px repeat(${result.crops.length}, minmax(0, 1fr))` }}>
            <span />
            {result.crops.map((c) => <b key={c.key} className={`cmp-h ${c.key === result.winner ? "win" : ""}`}>{c.icon} {c.name}{!c.grows && <small className="bad-text"> yetişmez</small>}</b>)}
            {(Object.keys(DIMENSION_LABEL) as Dimension[]).map((d) => (
              <Row key={d} label={DIMENSION_LABEL[d]} cells={result.crops.map((c) => ({ score: c.dims[d].score, label: c.dims[d].label, detail: c.dims[d].detail }))} basis={result.crops[0].dims[d].basis} />
            ))}
            <span className="cmp-l"><b>Toplam</b></span>
            {result.crops.map((c) => <Bar key={c.key} score={c.overall} label={`${c.overall}/100`} strong />)}
          </div>
          {result.missing.length > 0 && <p className="small muted">Not: {result.missing.join("; ")}.</p>}
        </>
      )}
    </section>
  );
}
function Row({ label, cells, basis }: { label: string; cells: { score: number; label: string; detail: string }[]; basis: string }) {
  return (
    <>
      <span className="cmp-l" title={`Veri ve kural: ${basis}`}>{label}</span>
      {cells.map((c, i) => <Bar key={i} score={c.score} label={`${c.score} · ${c.label}`} title={c.detail} />)}
    </>
  );
}
function Bar({ score, label, title, strong }: { score: number; label: string; title?: string; strong?: boolean }) {
  const tone = score >= 75 ? "hi" : score >= 55 ? "ok" : score >= 35 ? "mid" : "lo";
  return (
    <div className={`sbar ${strong ? "strong" : ""}`} title={title}>
      <div className="sbar-track"><div className={`sbar-fill ${tone}`} style={{ width: `${score}%` }} /></div>
      <span className="sbar-t">{label}</span>
    </div>
  );
}

// ---------- Water and drought ----------
export function WaterDroughtCard({ drought, alt, scenario, onPick }: { drought: DroughtAnalysis | null; alt: AlternativesResult | null; scenario: Scenario; onPick: (k: string) => void }) {
  if (!drought) return null;
  return (
    <section className="card" id={DEMO_TARGET.water}>
      <h3>💧 Su ve kuraklık <ScenarioTag s={scenario} /></h3>
      <div className="drought">
        <span className={`risk-pill ${drought.droughtRiskLevel}`}>Kuraklık riski: {DROUGHT_LABEL[drought.droughtRiskLevel]}</span>
        <div className="metrics3">
          <div><span className="muted small">Yağış</span><b>{drought.annualPrecip} mm/yıl</b></div>
          <div><span className="muted small">Buharlaşma (ET₀){drought.et0Estimated ? " ~" : ""}</span><b>{drought.annualEt0} mm/yıl</b></div>
          <div><span className="muted small">Su dengesi</span><b className={drought.waterBalance < 0 ? "bad-text" : ""}>{drought.waterBalance} mm/yıl</b></div>
        </div>
      </div>
      {alt?.selected && (
        <p className="small">Seçili ürün <b>{alt.selected.name}</b>: sezonda {alt.selected.needMm} mm su ister, yağış {alt.selected.effectiveRainMm} mm karşılar{alt.selected.deficitMm ? <> → <b className="bad-text">{alt.selected.deficitMm} mm açık</b></> : " → açık yok"}.</p>
      )}
      {alt?.triggered && (
        <div className="alt-box">
          <p>{alt.message}</p>
          {alt.alternatives.length > 0 && (
            <ul className="alt-list">
              {alt.alternatives.map((a) => (
                <li key={a.key}><button className="link" onClick={() => onPick(a.key)}>{a.name}</button> · {a.needMm} mm/sezon · <b className="ok-text">%{a.savingPct} daha az su</b></li>
              ))}
            </ul>
          )}
          <p className="small muted">Neden: {alt.why}. Tasarruf, FAO mevsimlik su tüketimi (orta değer) farkından hesaplanır; tahminidir.</p>
        </div>
      )}
      <details><summary className="small">Hesap nasıl yapıldı?</summary><ul className="small">{drought.basis.map((b) => <li key={b}>{b}</li>)}</ul></details>
    </section>
  );
}

// ---------- Risks and the 48-hour window ----------
const kindLabel = (k: RiskKind) => (k in RISK_LABELS ? RISK_LABELS[k as AssessedRisk] : RULES.operations[k as OperationType].label);
const isOperation = (k: RiskKind): k is OperationType => k in RULES.operations;
const LEGACY_OPS: readonly RiskKind[] = ["ilaclama", "yaprakGubre", "ekim"]; // shown with the original 48-hour window card

function WindowList({ w }: { w: OperationWindow }) {
  return (
    <ol className="win-list">
      {w.intervals.map((x) => (
        <li key={x.from} className={`win ${x.status}`} title={x.reasons.join(", ")}>
          <span>{new Date(x.from).toLocaleDateString("tr-TR", { weekday: "short" })} {x.from.slice(11, 16)}–{x.to.slice(11, 16)}</span>
          <b>{WINDOW_LABEL[x.status]}</b>
          {x.reasons.length > 0 && <span className="small muted">{x.reasons.join(", ")}</span>}
        </li>
      ))}
    </ol>
  );
}

function AssessmentView({ a }: { a: RiskAssessment | undefined }) {
  if (!a) return <p className="muted small">Ürün ve tahmin verisi bekleniyor.</p>;
  const pill = a.status === "OK" && a.level ? LEVEL_LABEL[a.level] : a.status === "VERI_YOK" ? "Değerlendirilemedi" : "Uygulanmaz";
  return (
    <div className={`assess ${a.level ?? a.status}`} data-risk={a.kind}>
      <div className="risk-h"><b>{a.label}</b><span className={`risk-pill ${a.level ?? a.status}`}>{pill}</span></div>
      <dl className="assess-grid">
        <dt>Etkilenen ürün</dt><dd>{a.crop ?? "—"}</dd>
        <dt>Gelişim evresi</dt><dd>{a.stage ?? "—"}</dd>
        <dt>Neden</dt><dd>{a.reason}</dd>
        <dt>Kullanılan veri</dt><dd>{a.data.length ? a.data.join(" · ") : "—"}</dd>
        <dt>Önerilen önlem</dt><dd>{a.action}</dd>
        <dt>Uygun zaman</dt><dd>{a.windowText}</dd>
        <dt>Güven düzeyi</dt><dd>{a.confidence ?? "—"}</dd>
        {a.missing.length > 0 && <><dt>Eksik veri</dt><dd>{a.missing.join(", ")}</dd></>}
      </dl>
      {a.window?.available && a.window.intervals.length > 0 && <WindowList w={a.window} />}
    </div>
  );
}

export function RiskCard({ report, spray, assessments, operation, onOperation, cropName }: { report: RiskReport | null; spray: OperationWindow | null; assessments: Record<AssessedRisk, RiskAssessment> | null; operation: OperationType; onOperation: (o: OperationType) => void; cropName: string | null }) {
  // Operations live in App state (they drive the 48-hour window and the AI context); other risks are a local choice.
  const [other, setOther] = useState<AssessedRisk | null>(null);
  const kind: RiskKind = other ?? operation;
  const group = RISK_GROUPS.find((g) => (g.kinds as readonly RiskKind[]).includes(kind)) ?? RISK_GROUPS[0];
  const pick = (k: RiskKind) => { if (isOperation(k)) { setOther(null); onOperation(k); } else setOther(k); };
  return (
    <section className="card" id="risk">
      <h3>⚠️ Risk {cropName && <span className="muted small">· {cropName}{report ? (report.stage === "Sezon dışı" ? " (şu an ekili değil)" : `, ${report.stage.toLocaleLowerCase("tr")} evresi`) : ""}</span>}</h3>
      {!report ? <p className="muted small">Ürün seçin.</p> : report.dataMissing ? (
        <p className="muted small">Tahmin verisi alınamadı; risk hesaplanamıyor (değer uydurulmaz).</p>
      ) : report.risks.length === 0 ? (
        <p className="small ok-text">Önümüzdeki günlerde bu ürün ve evre için özel bir hava riski görünmüyor.</p>
      ) : (
        <ul className="risk-list">
          {report.risks.map((r, i) => (
            <li key={i} className={`risk ${r.level}`}>
              <div className="risk-h"><b>{RISK_LABEL[r.type]}</b><span className={`risk-pill ${r.level}`}>{r.level === "YUKSEK" ? "Yüksek" : "Orta"}</span></div>
              <p>{r.message}</p>
              <p className="small"><b>Önlem:</b> {r.action}</p>
              <p className="small muted">Koşul: {r.condition} · Veri: {r.basis}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="spray">
        <div className="risk-groups" role="tablist" aria-label="Risk grubu">
          {RISK_GROUPS.map((g) => (
            <button key={g.id} role="tab" aria-selected={g.id === group.id} className={g.id === group.id ? "on" : ""} onClick={() => pick(g.kinds[0])}>{g.label}</button>
          ))}
        </div>
        <div className="risk-kinds" aria-label={group.label}>
          {group.kinds.map((k) => <button key={k} className={k === kind ? "on" : ""} aria-pressed={k === kind} onClick={() => pick(k)}>{kindLabel(k)}</button>)}
        </div>
        {LEGACY_OPS.includes(kind) ? (spray && (
          <>
            <b className="small">🕒 48 saatlik operasyon penceresi · {kindLabel(kind)}</b>
            <p className="small">{spray.summary}</p>
            {spray.available && <WindowList w={spray} />}
            <p className="small muted">Kaynak: {spray.source}. Eşikler: config/agriRules.ts.</p>
          </>
        )) : <AssessmentView a={assessments?.[kind as AssessedRisk]} />}
      </div>
    </section>
  );
}

// ---------- What-if scenario ----------
export function ScenarioSimulator({ climate, scenario, onScenario, result }: { climate: { now: ClimateSummary; y2050: ClimateSummary }; scenario: Scenario; onScenario: (s: Scenario) => void; result: ScenarioResult | null }) {
  const cfg = RULES.scenario;
  const ps = presets(climate);
  const now = climate.now, sim = result?.climate;
  const rows: [string, string | number, string | number, string][] = sim ? [
    ["Ort. sıcaklık", now.meanTemp, sim.meanTemp, "°C"],
    ["Yıllık yağış", now.annualPrecip, sim.annualPrecip, "mm"],
    ["Buharlaşma (ET₀)", result.baseDrought.annualEt0, result.drought.annualEt0, "mm"],
    ["Su dengesi", result.baseDrought.waterBalance, result.drought.waterBalance, "mm"],
    ["Kuraklık riski", DROUGHT_LABEL[result.baseDrought.droughtRiskLevel], DROUGHT_LABEL[result.drought.droughtRiskLevel], ""],
    ["35 °C+ gün", now.hotDays, sim.hotDays, "gün"],
  ] : [];
  return (
    <section className="card" id={DEMO_TARGET.scenario}>
      <h3>🔮 Gelecek senaryosu (what-if)</h3>
      <div className="presets">
        {ps.map((p) => (
          <button key={p.id} className={p.scenario.dT === scenario.dT && p.scenario.dP === scenario.dP ? "on" : ""} onClick={() => onScenario(p.scenario)} title={p.note}>{p.label}{p.id === "y2050" ? ` (+${p.scenario.dT}°C, %${p.scenario.dP})` : ""}</button>
        ))}
      </div>
      <label className="slider">Sıcaklık değişimi: <b>+{scenario.dT.toFixed(1)} °C</b>
        <input type="range" min={cfg.temp.min} max={cfg.temp.max} step={cfg.temp.step} value={scenario.dT} onChange={(e) => onScenario({ ...scenario, dT: Number(e.target.value) })} />
      </label>
      <label className="slider">Yağış değişimi: <b>{scenario.dP > 0 ? "+" : ""}{scenario.dP}%</b>
        <input type="range" min={cfg.precip.min} max={cfg.precip.max} step={cfg.precip.step} value={scenario.dP} onChange={(e) => onScenario({ ...scenario, dP: Number(e.target.value) })} />
      </label>
      {sim && (
        <table className="scen-table">
          <thead><tr><th /><th>Bugün</th><th>Senaryo</th></tr></thead>
          <tbody>{rows.map(([l, a, b, u]) => <tr key={l}><td>{l}</td><td>{a} {u}</td><td className={a !== b ? "chg" : ""}>{b} {u}</td></tr>)}</tbody>
        </table>
      )}
      {result && !isBase(scenario) && (
        <div className="scen-lists">
          <div>
            <h4 className="bad-text">Risk altına giren ürünler</h4>
            {result.atRisk.length ? <ul>{result.atRisk.map((d) => <li key={d.key}>{d.icon} <b>{d.name}</b> {d.base} → {d.scenario} <span className="bad-text">({d.delta})</span><br /><span className="small muted">{d.why}</span></li>)}</ul> : <p className="small muted">Belirgin düşüş yok.</p>}
          </div>
          <div>
            <h4 className="ok-text">Öne çıkan dayanıklı alternatifler</h4>
            {result.resilient.length ? <ul>{result.resilient.map((d) => <li key={d.key}>{d.icon} <b>{d.name}</b> {d.scenario}/100 <span className={d.delta >= 0 ? "ok-text" : "muted"}>({d.delta >= 0 ? "+" : ""}{d.delta})</span><br /><span className="small muted">{d.waterNeed} mm/sezon su · dayanıklılık {d.resilience}/100</span></li>)}</ul> : <p className="small muted">Bu senaryoda uygunluğunu koruyan ürün bulunamadı.</p>}
          </div>
        </div>
      )}
      <p className="small muted">⚠️ Bu sonuçlar mevcut verilere dayalı senaryo hesaplamalarıdır, kesin gelecek tahmini değildir. Isınma etkisi basitleştirilmiş katsayılarla hesaplanır (config/agriRules.ts).</p>
    </section>
  );
}
