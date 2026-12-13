// "Bugün ↔ 2050" switch on the water balance map: recolours the provinces with the 2050 climate and says, in one line,
// how many provinces move into critical drought. Numbers come from nationalOverview (NASA POWER + CMIP6 deltas).
import { useMemo } from "react";
import { nationalOverview } from "../modules/waterDroughtService";
import type { Province } from "../services/live";

export default function FutureSwitch({ provinces, year, onYear }: { provinces: Province[]; year: "now" | "2050"; onYear: (y: "now" | "2050") => void }) {
  const o = useMemo(() => nationalOverview(provinces), [provinces]);
  return (
    <div className={`future-switch ${year === "2050" ? "is-2050" : ""}`} role="group" aria-label="Bugün ve 2050 karşılaştırması">
      <div className="fs-toggle">
        <button className={year === "now" ? "on" : ""} aria-pressed={year === "now"} onClick={() => onYear("now")}>Bugün</button>
        <button className={year === "2050" ? "on" : ""} aria-pressed={year === "2050"} onClick={() => onYear("2050")}>2050</button>
      </div>
      <p className="fs-text">
        Kritik kuraklıktaki il: <b>{o.counts.KRITIK}</b> → <b className="bad-text">{o.counts2050.KRITIK}</b>
        <span className="muted"> · su açığı olan il: {o.deficit.now} → {o.deficit.y2050}</span>
      </p>
      {year === "2050" && o.newCritical.length > 0 && <p className="fs-sub small">2050'de kritik seviyeye geçenler: {o.newCritical.slice(0, 6).join(", ")}{o.newCritical.length > 6 ? ` ve ${o.newCritical.length - 6} il daha` : ""}</p>}
      <p className="fs-note small muted">2050: Dünya Bankası CCKP, CMIP6 SSP2-4.5 (2040–2059); bugün: NASA POWER 2016–2025. Senaryo hesabıdır.</p>
    </div>
  );
}
