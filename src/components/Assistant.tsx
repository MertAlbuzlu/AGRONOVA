// AI assistant drawer: chat about what is on screen, and a step-by-step growing plan for a crop.
import { useEffect, useState } from "react";
import { aiChat, aiPlan, planFacts, rulePlan, type ChatMessage, type GrowPlan } from "../ai/assistant";
import type { ProvinceProfile } from "../domain/profile";
import type { AgriData } from "../engine/planting";

interface Props {
  open: boolean;
  onClose: () => void;
  apiKey: string;
  agri: AgriData | null;
  profile: ProvinceProfile | null;
  product: string | null;
  tab: "plan" | "chat";
  onTab: (t: "plan" | "chat") => void;
  context: unknown; // what the screen shows, sent to the chat
  onOpenSettings: () => void;
}

const STAGE_ICON: Record<string, string> = { "Toprak hazırlığı": "🚜", "Tohum / fide / fidan": "🌱", "Ekim / dikim": "🕳️", "Gübreleme": "🧪", "Sulama": "💧", "Bakım ve koruma": "🛡️", "Hasat": "🧺", "Depolama ve satış": "🏪" };

export default function Assistant({ open, onClose, apiKey, agri, profile, product, tab, onTab, context, onOpenSettings }: Props) {
  const [cropKey, setCropKey] = useState<string | null>(product);
  const [plan, setPlan] = useState<GrowPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [q, setQ] = useState("");

  useEffect(() => { if (product) setCropKey(product); }, [product]);
  useEffect(() => { setPlan(null); setErr(null); }, [cropKey, profile?.ilId]);

  if (!open) return null;
  const p = profile && cropKey ? profile.productSuitabilityMap[cropKey] : null;

  async function makePlan() {
    if (!agri || !profile || !p) return;
    const facts = planFacts(agri, profile, p);
    setErr(null);
    if (!apiKey) { setPlan(rulePlan(facts)); return; }
    setBusy(true);
    try { setPlan(await aiPlan(apiKey, facts)); }
    catch (e) { setErr(`Yapay zekâya ulaşılamadı (${(e as Error).message}). Kural tabanlı plan gösteriliyor.`); setPlan(rulePlan(facts)); }
    setBusy(false);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    const h: ChatMessage[] = [...chat, { role: "user", content: q.trim() }];
    setChat(h); setQ("");
    if (!apiKey) { setChat([...h, { role: "assistant", content: "Sohbet için yapay zekâ bağlantısı gerekiyor: ⚙️ Ayarlar > Yapay zekâ bağlantısı. Bağlantı olmadan da 'Yetiştirme planı' sekmesi çalışır." }]); return; }
    setBusy(true);
    try { setChat([...h, { role: "assistant", content: await aiChat(apiKey, context, h) }]); }
    catch (e2) { setChat([...h, { role: "assistant", content: `Hata: ${(e2 as Error).message}` }]); }
    setBusy(false);
  }

  return (
    <aside className="assistant" role="dialog" aria-label="Yapay zekâ asistanı">
      <header className="as-head">
        <b>🤖 Yapay zekâ asistanı</b>
        <span className={`badge ${apiKey ? "ai" : "kural"}`}>{apiKey ? "Claude bağlı" : "Bağlı değil"}</span>
        <button className="icon-btn" onClick={onClose} aria-label="Asistanı kapat">✕</button>
      </header>
      <nav className="as-tabs">
        <button className={tab === "plan" ? "active" : ""} onClick={() => onTab("plan")}>🌱 Yetiştirme planı</button>
        <button className={tab === "chat" ? "active" : ""} onClick={() => onTab("chat")}>💬 Sor</button>
      </nav>

      {tab === "plan" ? (
        <div className="as-body">
          {!profile ? <p>Önce haritadan veya üstteki listeden bir il seçin.</p> : (
            <>
              <label className="small">Ürün ({profile.ilId})
                <select value={cropKey ?? ""} onChange={(e) => setCropKey(e.target.value)}>
                  <option value="" disabled>Ürün seçin</option>
                  <optgroup label="Yetişir">{profile.green.map((k) => <option key={k} value={k}>{profile.productSuitabilityMap[k].crop.icon} {profile.productSuitabilityMap[k].crop.name}</option>)}</optgroup>
                  <optgroup label="Yetişmez">{profile.red.map((k) => <option key={k} value={k}>{profile.productSuitabilityMap[k].crop.name}</option>)}</optgroup>
                </select>
              </label>
              <button className="primary" onClick={makePlan} disabled={!p || busy}>{busy ? "Plan hazırlanıyor…" : "Nasıl yetiştiririm? Plan oluştur"}</button>
              {!apiKey && <p className="small muted">Yapay zekâ bağlı değil: plan uygulamanın kendi verisinden kurallarla hazırlanır. <button className="link small" onClick={onOpenSettings}>Bağlan</button></p>}
              {err && <p className="error small">{err}</p>}
              {plan && (
                <div className="plan">
                  <p><b>{plan.ozet}</b> <span className={`badge ${plan.kaynak === "yapay zekâ" ? "ai" : "kural"}`}>{plan.kaynak}</span></p>
                  {plan.dikkat.length > 0 && <ul className="warnings">{plan.dikkat.map((d, i) => <li key={i}>⚠️ {d}</li>)}</ul>}
                  <ol className="steps-plan">
                    {plan.adimlar.map((s, i) => (
                      <li key={i}>
                        <div className="sp-head"><span>{STAGE_ICON[s.asama] ?? "•"} <b>{s.asama}</b></span><span className="small muted">{s.zaman}</span></div>
                        <ul>{s.yapilacaklar.map((y, j) => <li key={j}>{y}</li>)}</ul>
                        {s.ipucu && <p className="small tip">💡 {s.ipucu}</p>}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="as-body chatbox">
          <div className="chat" aria-live="polite">
            {chat.length === 0 && <p className="small muted">Örnek: "Giresun'da fındık bahçesi kurmak için ne yapmalıyım?", "Bu ilde ithalatı azaltacak hangi ürünü ekebilirim?"</p>}
            {chat.map((m, i) => <p key={i} className={`msg ${m.role}`}>{m.content}</p>)}
            {busy && <p className="msg assistant muted">Düşünüyor…</p>}
          </div>
          <form onSubmit={send} className="row">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sorunuzu yazın" aria-label="Soru" />
            <button className="primary" disabled={busy || !q.trim()}>Gönder</button>
          </form>
        </div>
      )}
    </aside>
  );
}
