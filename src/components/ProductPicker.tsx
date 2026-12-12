// "Ürünler" layer button: a menu with every crop group and every crop.
import { useEffect, useRef, useState } from "react";
import type { AgriData } from "../engine/planting";
import type { ProductSelection } from "../map/layers";

interface Props { agri: AgriData | null; value: ProductSelection | null; active: boolean; onPick: (s: ProductSelection) => void }

export default function ProductPicker({ agri, value, active, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const label = !value || !agri ? "Ürünler" : value.kind === "group" ? agri.groups.find((g) => g.key === value.key)?.name : agri.catalog.find((c) => c.key === value.key)?.name;
  const pick = (s: ProductSelection) => { onPick(s); setOpen(false); };
  return (
    <div className="picker" ref={ref}>
      <button className={active ? "active" : ""} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu">🌾 {active ? label : "Ürünler"} ▾</button>
      {open && agri && (
        <div className="picker-menu" role="menu">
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
