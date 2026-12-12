// "Ürünler" layer button: a menu with every crop group and every crop.
import { useEffect, useRef, useState } from "react";
import type { AgriData } from "../engine/planting";
import type { ProductSelection } from "../map/layers";

interface Props { agri: AgriData | null; value: ProductSelection | null; active: boolean; onPick: (s: ProductSelection) => void; onClear: () => void }

export default function ProductPicker({ agri, value, active, onPick, onClear }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, []);
  const label = !value || !agri ? "Ürünler" : value.kind === "group" ? agri.groups.find((g) => g.key === value.key)?.name : agri.catalog.find((c) => c.key === value.key)?.name;
  const pick = (s: ProductSelection) => { onPick(s); setOpen(false); };
  return (
    <div className="picker" ref={ref}>
      <button className={active ? "active" : ""} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu">🌾 {active ? label : "Ürünler"} ▾</button>
      {active && <button className="pk-clear" onClick={() => { onClear(); setOpen(false); }} title="Ürün haritasını kapat" aria-label="Ürün haritasını kapat">✕</button>}
      {open && agri && (
        <div className="picker-menu" role="menu">
          <div className="pk-head">
            <b>Ürün haritası</b>
            {active && <button className="small" onClick={() => { onClear(); setOpen(false); }}>🗺️ Ürün haritasını kapat</button>}
            <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Menüyü kapat" title="Kapat (Esc)">✕</button>
          </div>
          {agri.groups.map((g) => (
            <div key={g.key} className="pk-group">
              <button className={`pk-g ${value?.kind === "group" && value.key === g.key ? "on" : ""}`} onClick={() => pick({ kind: "group", key: g.key })}>{g.icon} Tüm {g.name.toLocaleLowerCase("tr")}</button>
              <div className="pk-crops">
                {g.crops.map((k) => {
                  const c = agri.catalog.find((x) => x.key === k)!;
                  return <button key={k} className={`pk-c ${value?.kind === "crop" && value.key === k ? "on" : ""}`} onClick={() => pick({ kind: "crop", key: k })}>{c.icon} {c.name}</button>;
                })}
              </div>
            </div>
          ))}
          <p className="small muted pk-note">Grup: üretim payı (yeşil çok → kırmızı az). Ürün: yetiştirilebilir iller (koyu mavi en uygun).</p>
        </div>
      )}
    </div>
  );
}
