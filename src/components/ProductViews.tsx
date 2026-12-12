// Presentation of a ProvinceProfile: top-4 strip, green/red side lists, product detail.
import { useState } from "react";
import { periodLabel, timeline, type Seasonality } from "../domain/calendar";
import type { ProductSuitability, ProvinceProfile } from "../domain/profile";
import { LEVEL_LABEL, STATUS_LABEL } from "../domain/suitability";
import { WATER_LABEL, type WaterBalance } from "../domain/water";

const fmt = (n: number) => Math.round(n).toLocaleString("tr-TR");
const levelClass = (p: ProductSuitability) => (p.status === "KIRMIZI" ? "lv-low" : p.suitabilityLevel === "YUKSEK" ? "lv-high" : "lv-mid");
const levelText = (p: ProductSuitability) => (p.status === "KIRMIZI" ? "Yetişmez · Düşük" : `Yetişir · ${LEVEL_LABEL[p.suitabilityLevel]}`);

export function WaterGauge({ w, compact }: { w: WaterBalance; compact?: boolean }) {
  // −600..+600 mm mapped onto the bar, 0 in the middle
  const pos = Math.max(0, Math.min(100, 50 + (w.currentBalance / 600) * 50));
  return (
    <div className={`wgauge ${compact ? "compact" : ""}`} title={`${WATER_LABEL[w.status]}: ${w.currentBalance > 0 ? "+" : ""}${fmt(w.currentBalance)} mm/sezon`}>
      <span className="wtrack"><span className="wzero" /><span className={`wdot ${w.status}`} style={{ left: `${pos}%` }} /></span>
      <span className={`wlabel ${w.status}`}>💧 {WATER_LABEL[w.status]}{compact ? "" : ` (${w.currentBalance > 0 ? "+" : ""}${fmt(w.currentBalance)} mm/sezon)`}</span>
    </div>
  );
}

export function CalendarTimeline({ s }: { s: Seasonality }) {
  return (
    <div className="timeline" role="table" aria-label="Ekim ve hasat takvimi">
      <div className="tl-row" role="row">{timeline(s).map((c) => <span key={c.month} role="columnheader" className="tl-m">{c.short}</span>)}</div>
      <div className="tl-row" role="row">
        {timeline(s).map((c) => (
          <span key={c.month} role="cell" className={`tl-c ${c.plant ? "plant" : ""} ${c.harvest ? "harvest" : ""}`} title={`${c.short}: ${[c.plant && s.type, c.harvest && "Hasat"].filter(Boolean).join(" + ") || "—"}`} />
        ))}
      </div>
      <div className="tl-legend small">
        <span><i className="sw plant" />{s.type}: {periodLabel(s.plantingPeriod)}</span>
        <span><i className="sw harvest" />Hasat: {periodLabel(s.harvestPeriod)}</span>
      </div>
    </div>
  );
}

export function Top4Strip({ profile, selected, onSelect }: { profile: ProvinceProfile; selected: string | null; onSelect: (k: string) => void }) {
  return (
    <section className="top4" aria-label="Öne çıkan ilk 4 ürün">
      <h2>Öne çıkan ilk 4 ürün · {profile.ilId}</h2>
      <div className="top4-grid">
        {profile.top4Products.map((k) => {
          const p = profile.productSuitabilityMap[k];
          return (
            <button key={k} className={`t4 ${selected === k ? "active" : ""}`} onClick={() => onSelect(k)} aria-pressed={selected === k}>
              <div className="t4-head"><span className="t4-icon">{p.crop.icon}</span><div><b>{p.crop.name}</b><span className={`lv ${levelClass(p)}`}>{levelText(p)}</span></div></div>
              <div className="small">📅 {p.calendar.type}: {periodLabel(p.calendar.plantingPeriod)}</div>
              <div className="small">🧺 Hasat: {periodLabel(p.calendar.harvestPeriod)}</div>
              <WaterGauge w={p.waterBalance} compact />
              <div className="t4-score"><span className="small muted">Uygunluk</span><b>%{p.score}</b></div>
              <span className="bar"><span style={{ width: `${p.score}%` }} /></span>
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
      <div className="plist-title">{title} <span className="muted">({keys.length})</span></div>
      <ul>
        {shown.map((k) => {
          const p = profile.productSuitabilityMap[k];
          return (
            <li key={k}>
              <button className={`prow ${selected === k ? "active" : ""}`} onClick={() => onSelect(k)} aria-pressed={selected === k}>
                <span>{p.crop.icon} {p.crop.name}</span><span className={`lv ${levelClass(p)}`}>{p.status === "KIRMIZI" ? "Yetişmez · Düşük" : LEVEL_LABEL[p.suitabilityLevel]}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {keys.length > 8 && <button className="link small" onClick={() => setAll(!all)}>{all ? "Daha az göster" : `Tümünü göster (${keys.length})`}</button>}
    </div>
  );
}

export function ProductSidebar({ profile, selected, onSelect, onPlan }: { profile: ProvinceProfile; selected: string | null; onSelect: (k: string) => void; onPlan: (engineId: string) => void }) {
  const p = selected ? profile.productSuitabilityMap[selected] : null;
  return (
    <section className="card">
      <h3>Diğer ürünler ve detaylı analiz</h3>
      <ListGroup title="UYGUN ÜRÜNLER (YEŞİL)" cls="green" keys={profile.green} profile={profile} selected={selected} onSelect={onSelect} />
      <ListGroup title="RİSKLİ / UYGUN OLMAYAN (KIRMIZI)" cls="red" keys={profile.red} profile={profile} selected={selected} onSelect={onSelect} />
      {p && (
        <div className={`pdetail ${p.status}`} aria-live="polite">
          <div className="pd-head">
            <b>{p.crop.icon} Seçilen ürün: {p.crop.name}</b>
            <span className={`badge-status ${p.status}`}>{STATUS_LABEL[p.status]} · {LEVEL_LABEL[p.suitabilityLevel].toUpperCase()}</span>
          </div>
          <div className="row between small"><span>Uygunluk</span><b>%{p.score}</b></div>
          <span className="bar grad"><span style={{ width: `${p.score}%` }} /></span>
          <ul className="small reasons">{p.reason.map((r, i) => <li key={i}>{r}</li>)}</ul>

          <h4>💧 Su dengesi kontrolü ve düzenleme</h4>
          <WaterGauge w={p.waterBalance} />
          <div className="small muted">İhtiyaç {fmt(p.waterBalance.requirement)} mm/sezon · sezondaki etkili yağış {fmt(p.waterBalance.effectiveRain)} mm{p.waterBalance.irrigationM3PerHa ? ` · sulama ≈ ${fmt(p.waterBalance.irrigationM3PerHa)} m³/ha` : ""}</div>
          <ul className="small reasons">{p.waterBalance.regulationTips.map((t, i) => <li key={i}>{t}</li>)}</ul>

          <h4>📅 Ne ekilir, ne dikilir? Ekim ve hasat takvimi</h4>
          <p className="small">Bu ürün <b>{p.calendar.type.toLowerCase()}</b> ile yetiştirilir ({p.crop.method}). {profile.regime} kışlı bölge takvimi.</p>
          {p.calendar.plantingMonths.length ? <CalendarTimeline s={p.calendar} /> : <p className="small">Bu bölgede ekim/dikim takvimi yok.</p>}
          {p.crop.note && <p className="small muted">{p.crop.note}</p>}
          {p.crop.engineId && p.status === "YESIL" && <button className="link small" onClick={() => onPlan(p.crop.engineId!)}>AGRI BRAIN ile sulama/gübre planı yap →</button>}
        </div>
      )}
    </section>
  );
}
