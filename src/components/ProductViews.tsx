// Presentation of a ProvinceProfile: top-4 strip, green/red side lists, product detail.
import { useState } from "react";
import { periodLabel, timeline, type Seasonality } from "../domain/calendar";
import type { ProductSuitability, ProvinceProfile } from "../domain/profile";
import { LEVEL_LABEL, STATUS_LABEL } from "../domain/suitability";
import { WATER_LABEL, type WaterBalance } from "../domain/water";
import { selfSufficiency, type AgriData } from "../engine/planting";

const fmt = (n: number) => Math.round(n).toLocaleString("tr-TR");
const levelClass = (p: ProductSuitability) => (p.status === "KIRMIZI" ? "lv-low" : p.suitabilityLevel === "YUKSEK" ? "lv-high" : "lv-mid");
const levelText = (p: ProductSuitability) => (p.status === "KIRMIZI" ? "Yetişmez" : `Yetişir · ${LEVEL_LABEL[p.suitabilityLevel]}`);
const typeText = (s: Seasonality) => (s.type === "Dikim" ? "dikilir (fide/fidan)" : "ekilir (tohum)");

export function WaterGauge({ w, compact }: { w: WaterBalance; compact?: boolean }) {
  const pos = Math.max(0, Math.min(100, 50 + (w.currentBalance / 600) * 50)); // −600..+600 mm, 0 in the middle
  return (
    <div className={`wgauge ${compact ? "compact" : ""}`} title={`${WATER_LABEL[w.status]}: ${w.currentBalance > 0 ? "+" : ""}${fmt(w.currentBalance)} mm/sezon`}>
      <span className="wtrack"><span className="wzero" /><span className={`wdot ${w.status}`} style={{ left: `${pos}%` }} /></span>
      <span className={`wlabel ${w.status}`}>💧 {WATER_LABEL[w.status]}</span>
    </div>
  );
}

// 12-month strip: green = sowing/planting, orange = harvest.
export function CalendarTimeline({ s, compact }: { s: Seasonality; compact?: boolean }) {
  const cells = timeline(s);
  return (
    <div className={`timeline ${compact ? "compact" : ""}`} role="table" aria-label="Ekim ve hasat takvimi">
      <div className="tl-row" role="row">{cells.map((c) => <span key={c.month} role="columnheader" className="tl-m">{c.short}</span>)}</div>
      <div className="tl-row" role="row">
        {cells.map((c) => <span key={c.month} role="cell" className={`tl-c ${c.plant ? "plant" : ""} ${c.harvest ? "harvest" : ""}`} title={`${c.short}: ${[c.plant && s.type, c.harvest && "Hasat"].filter(Boolean).join(" + ") || "—"}`} />)}
      </div>
      {!compact && <div className="tl-legend small"><span><i className="sw plant" />{s.type}</span><span><i className="sw harvest" />Hasat</span></div>}
    </div>
  );
}

export function Top4Strip({ profile, selected, onSelect }: { profile: ProvinceProfile; selected: string | null; onSelect: (k: string) => void }) {
  return (
    <section className="top4" aria-label="En çok üretilen 4 ürün">
      <h2>{profile.ilId}: en çok üretilen 4 ürün <span className="small muted">(TÜİK)</span></h2>
      <div className="top4-grid">
        {profile.top4Products.map((k) => {
          const p = profile.productSuitabilityMap[k];
          return (
            <button key={k} className={`t4 ${selected === k ? "active" : ""}`} onClick={() => onSelect(k)} aria-pressed={selected === k}>
              <div className="t4-head"><span className="t4-icon">{p.crop.icon}</span><div><b>{p.crop.name}</b><span className={`lv ${levelClass(p)}`}>{levelText(p)}</span></div></div>
              <div className="t4-ton">{p.localTon >= 50 ? <><b>{fmt(p.localTon)} ton/yıl</b> <span className="small muted">Türkiye'nin %{p.localShare.toFixed(1)}'i</span></> : <span className="small muted">Üretim kaydı az</span>}</div>
              <CalendarTimeline s={p.calendar} compact />
              <div className="small">🌱 {periodLabel(p.calendar.plantingPeriod)} · 🧺 {periodLabel(p.calendar.harvestPeriod)}</div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function ListGroup({ title, cls, keys, profile, selected, onSelect }: { title: string; cls: string; keys: string[]; profile: ProvinceProfile; selected: string | null; onSelect: (k: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? keys : keys.slice(0, 8);
  return (
    <div className={`plist ${cls}`}>
      <div className="plist-title">{title} ({keys.length})</div>
      <ul>
        {shown.map((k) => {
          const p = profile.productSuitabilityMap[k];
          return (
            <li key={k}>
              <button className={`prow ${selected === k ? "active" : ""}`} onClick={() => onSelect(k)} aria-pressed={selected === k}>
                <span>{p.crop.icon} {p.crop.name}</span><span className={`lv ${levelClass(p)}`}>{p.status === "KIRMIZI" ? "Yetişmez" : LEVEL_LABEL[p.suitabilityLevel]}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {keys.length > 8 && <button className="link small" onClick={() => setAll(!all)}>{all ? "Daha az göster" : `Tümünü göster (${keys.length})`}</button>}
    </div>
  );
}

// One plain sentence on why this crop matters here.
function whyImportant(agri: AgriData | null, p: ProductSuitability): string {
  const parts: string[] = [];
  if (p.status === "KIRMIZI") return p.reason[0];
  if (p.localShare >= 1) parts.push(`Türkiye üretiminin %${p.localShare.toFixed(1)}'i bu ilde`);
  else if (p.localTon >= 50) parts.push(`İlde yılda ${fmt(p.localTon)} ton üretiliyor`);
  else parts.push("İlde henüz az üretiliyor, yeni bir fırsat");
  const ss = agri ? selfSufficiency(agri, p.crop) : null;
  if (ss?.percent != null && ss.percent < 100) parts.push(`Türkiye bu ürünü ithal ediyor (ihtiyacın %${Math.round(ss.percent)}'i üretiliyor)`);
  return parts.join(". ") + ".";
}

export function ProductSidebar({ profile, selected, onSelect, onPlan, onAiPlan, agri }: { profile: ProvinceProfile; selected: string | null; onSelect: (k: string) => void; onPlan: (engineId: string) => void; onAiPlan: (cropKey?: string) => void; agri: AgriData | null }) {
  const p = selected ? profile.productSuitabilityMap[selected] : null;
  return (
    <section className="card">
      <h3>Ürünler: yetişir mi?</h3>
      {p && (
        <div className={`pdetail ${p.status}`} aria-live="polite">
          <div className="pd-head">
            <b className="pd-name">{p.crop.icon} {p.crop.name}</b>
            <span className={`badge-status ${p.status}`}>{STATUS_LABEL[p.status]}{p.status === "YESIL" ? ` · ${LEVEL_LABEL[p.suitabilityLevel]}` : ""}</span>
          </div>
          <ul className="facts">
            <li><span>🌱 Ne zaman {typeText(p.calendar)}?</span><b>{periodLabel(p.calendar.plantingPeriod)}</b></li>
            <li><span>🧺 Ne zaman hasat edilir?</span><b>{periodLabel(p.calendar.harvestPeriod)}</b></li>
            <li><span>⭐ Neden önemli?</span><span className="fact-text">{whyImportant(agri, p)}</span></li>
            <li><span>💧 Su</span><span className="fact-text">{p.waterBalance.status === "SU_ACIGI" ? `Sulama gerekir (≈ ${fmt(Math.round(p.waterBalance.irrigationM3PerHa / 10))} m³/da)` : p.waterBalance.status === "SU_FAZLASI" ? "Yağış yeterli, drenaja dikkat" : "Yağış büyük ölçüde yeterli"}</span></li>
          </ul>
          {p.calendar.plantingMonths.length > 0 && <CalendarTimeline s={p.calendar} />}
          <div className="pd-actions">
            <button className="primary" onClick={() => onAiPlan(p.crop.key)}>🤖 Nasıl yetiştiririm?</button>
            {p.crop.engineId && p.status === "YESIL" && <button onClick={() => onPlan(p.crop.engineId!)}>💧 Sulama/gübre planı</button>}
          </div>
          <details>
            <summary>Ayrıntılar</summary>
            <ul className="small reasons">{[...p.reason, ...p.waterBalance.regulationTips, ...(p.crop.note ? [p.crop.note] : [])].map((r, i) => <li key={i}>{r}</li>)}</ul>
          </details>
        </div>
      )}
      <ListGroup title="YETİŞİR" cls="green" keys={profile.green} profile={profile} selected={selected} onSelect={onSelect} />
      <ListGroup title="YETİŞMEZ" cls="red" keys={profile.red} profile={profile} selected={selected} onSelect={onSelect} />
    </section>
  );
}
