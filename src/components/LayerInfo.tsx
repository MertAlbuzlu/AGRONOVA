// Right-panel card tied to the active map layer: what the colours mean, the selected province's value, top provinces.
import type { ProvinceProfile } from "../domain/profile";
import { LEVEL_LABEL } from "../domain/suitability";
import type { AgriData } from "../engine/planting";
import { groupShares, WEATHER, type LayerId, type ProductSelection } from "../map/layers";
import type { Current, Province } from "../services/live";

interface Props {
  layer: LayerId;
  product: ProductSelection | null;
  provinces: Province[];
  current: Current[] | null;
  agri: AgriData | null;
  profiles: Record<string, ProvinceProfile>;
  selected: number | null;
  onSelect: (id: number) => void;
}

interface Row { id: number; name: string; value: number; label: string }

export function layerRows({ layer, product, provinces, current, agri, profiles }: Omit<Props, "selected" | "onSelect">): { title: string; info: string; rows: Row[]; best: string; worst?: string } {
  if (layer !== "urun") {
    const w = WEATHER[layer];
    const rows = provinces.map((p, id) => ({ id, name: p.name, value: w.value(p, current?.[id]) })).filter((r): r is Row & { value: number } => r.value != null)
      .map((r) => ({ ...r, label: `${Math.round(r.value)} ${w.unit}` })).sort((a, b) => b.value - a.value);
    const best = layer === "water" ? "En çok su fazlası" : layer === "humidity" ? "En nemli" : "En sıcak";
    const worst = layer === "water" ? "En çok su açığı" : layer === "humidity" ? "En kuru" : "En soğuk";
    return { title: w.label, info: w.info, rows, best, worst };
  }
  if (!product || !agri) return { title: "Ürünler", info: "Üstteki 'Ürünler' menüsünden bir grup veya ürün seçin.", rows: [], best: "" };
  if (product.kind === "group") {
    const g = agri.groups.find((x) => x.key === product.key)!;
    const shares = groupShares(agri, g.key);
    const rows = provinces.map((p, id) => ({ id, name: p.name, value: shares[p.name] ?? 0, label: `%${(shares[p.name] ?? 0).toFixed(1)}` })).sort((a, b) => b.value - a.value);
    return { title: `${g.icon} ${g.name}`, info: "Türkiye üretiminin yüzde kaçı bu ilde. Yeşil çok, kırmızı az üretim.", rows, best: "En çok üreten iller" };
  }
  const c = agri.catalog.find((x) => x.key === product.key)!;
  const rows = provinces.map((p, id) => ({ id, name: p.name, s: profiles[p.name]?.productSuitabilityMap[c.key] }))
    .filter((r) => r.s && r.s.status === "YESIL").map((r) => ({ id: r.id, name: r.name, value: r.s!.score, label: `${LEVEL_LABEL[r.s!.suitabilityLevel]} · %${r.s!.score}` }))
    .sort((a, b) => b.value - a.value);
  return { title: `${c.icon} ${c.name}`, info: `Koyu mavi: en uygun iller. Açık mavi: yetişir ama daha az uygun. Gri: yetişmez. Yetişebilen il sayısı: ${rows.length}.`, rows, best: "En uygun iller" };
}

export default function LayerInfo(props: Props) {
  const { title, info, rows, best, worst } = layerRows(props);
  const { selected, onSelect, provinces } = props;
  const mine = selected != null ? rows.find((r) => r.id === selected) : null;
  const list = (rs: Row[]) => <ol className="rank">{rs.map((r) => <li key={r.id}><button className="link" onClick={() => onSelect(r.id)}>{r.name}</button> <b>{r.label}</b></li>)}</ol>;
  return (
    <section className="card layerinfo">
      <h3>🗺️ {title}</h3>
      <p className="small">{info}</p>
      {selected != null && <p className="small"><b>{provinces[selected].name}:</b> {mine ? mine.label : props.layer === "urun" ? "bu ilde yetişmez / üretim yok" : "veri yok"}</p>}
      {rows.length > 0 && (
        <div className={worst ? "two-col" : ""}>
          <div><div className="small muted">{best}</div>{list(rows.slice(0, 5))}</div>
          {worst && <div><div className="small muted">{worst}</div>{list(rows.slice(-5).reverse())}</div>}
        </div>
      )}
    </section>
  );
}
