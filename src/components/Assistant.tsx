// AI assistant drawer: chat about what is on screen, and a step-by-step growing plan for a crop.
import { useEffect, useRef, useState } from "react";
import { aiChat, aiPlan, planFacts, rulePlan, type ChatMessage, type GrowPlan } from "../ai/assistant";
import type { ProvinceProfile } from "../domain/profile";
import type { ClimateHistory } from "../modules/historyService";
import type { AgriData } from "../engine/planting";
import ChatThread, { nowTime, type ThreadMessage } from "./ChatThread";
import { FEATURES } from "../config/agriRules";
import { askAdvisor, type AdvisorContext } from "../modules/aiAdvisorService";

const QUICK_PROMPTS = ["Bu ilde hangi iki ürün daha avantajlı?", "Su ihtiyacı daha düşük alternatifler neler?", "Önümüzdeki hafta ekim/ilaçlama için uygun mu?", "Önerdiğin ürünü hangi verilere göre seçtin?"];
import { loadChatsAsync, newChatId, saveChatsAsync, titleOf, upsertChat, whenText, type SavedChat } from "../ai/chatStore";

/** AI connection and what the chat is told about the screen. */
export interface AssistantAi {
  apiKey: string;
  context: (userTexts: string[]) => unknown; // screen data plus provinces/crops named in these messages, sent to the chat
  onOpenSettings: () => void;
}
/** Crop data and the selected product. */
export interface AssistantCrop { agri: AgriData | null; profile: ProvinceProfile | null; product: string | null }
/** The place pickers of the growing plan and the open place's history. */
export interface AssistantPlace {
  provinceNames: string[]; // for the "Şehir" picker of the growing plan
  onProvince: (name: string) => void;
  // "İlçe" picker: the same district selection as the province panel (null list: no province selected yet)
  districts?: { id: number; name: string }[] | null;
  district?: { id: number; name: string; status: "loading" | "ok" | "error" } | null;
  onDistrict?: (id: number | null) => void;
  history?: ClimateHistory | null; // 10-year history of the open place (district or province)
}
interface Props {
  open: boolean;
  onClose: () => void;
  tab: "plan" | "chat";
  onTab: (t: "plan" | "chat") => void;
  ai: AssistantAi;
  crop: AssistantCrop;
  place: AssistantPlace;
}

const STAGE_ICON: Record<string, string> = { "Toprak hazırlığı": "🚜", "Tohum / fide / fidan": "🌱", "Ekim / dikim": "🕳️", "Gübreleme": "🧪", "Sulama": "💧", "Bakım ve koruma": "🛡️", "Hasat": "🧺", "Depolama ve satış": "🏪" };

export default function Assistant({ open, onClose, tab, onTab, ai, crop, place }: Props) {
  const { apiKey, context, onOpenSettings } = ai;
  const { agri, profile, product } = crop;
  const { provinceNames, onProvince, districts = null, district = null, onDistrict, history = null } = place;
  const [cropKey, setCropKey] = useState<string | null>(product);
  const [plan, setPlan] = useState<GrowPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [chats, setChats] = useState<SavedChat[]>([]);
  const loaded = useRef(false); // don't save the empty list over the file before it has been read
  useEffect(() => { loadChatsAsync().then((c) => { loaded.current = true; setChats((now) => (now.length ? now : c)); }); }, []);
  const [active, setActive] = useState<SavedChat | null>(null); // null: history list
  const [chatBusy, setChatBusy] = useState(false);
  useEffect(() => { if (loaded.current) saveChatsAsync(chats); }, [chats]);

  // Adjusted while rendering (not in effects): follow the product picked elsewhere, and drop a plan made for another
  // crop or place, so a stale plan is never painted.
  const [followed, setFollowed] = useState(product);
  if (followed !== product) { setFollowed(product); if (product) setCropKey(product); }
  const planFor = { cropKey, ilId: profile?.ilId, districtId: district?.id };
  const [madeFor, setMadeFor] = useState(planFor);
  if (madeFor.cropKey !== planFor.cropKey || madeFor.ilId !== planFor.ilId || madeFor.districtId !== planFor.districtId) { setMadeFor(planFor); setPlan(null); setErr(null); }

  if (!open) return null;
  const p = profile && cropKey ? profile.productSuitabilityMap[cropKey] : null;

  async function makePlan() {
    if (!agri || !profile || !p) return;
    const facts = planFacts(agri, profile, p, { ilce: district?.status === "ok" ? district.name : null, history });
    setErr(null);
    if (!apiKey) { setPlan(rulePlan(facts)); return; }
    setBusy(true);
    try { setPlan(await aiPlan(apiKey, facts)); }
    catch (e) { setErr(`Yapay zekâya ulaşılamadı (${(e as Error).message}). Kural tabanlı plan gösteriliyor.`); setPlan(rulePlan(facts)); }
    setBusy(false);
  }

  const startChat = () => setActive({ id: newChatId(), title: "Yeni sohbet", place: profile?.ilId, updated: Date.now(), messages: [] });
  // Every message is saved right away, so the conversation can be reopened from the history list later.
  const put = (c: SavedChat, messages: ThreadMessage[]) => {
    const next = { ...c, messages, updated: Date.now(), title: c.messages.length ? c.title : titleOf(messages[0].content) };
    setActive((a) => (a?.id === c.id ? next : a));
    setChats((list) => upsertChat(list, next));
    return next;
  };
  async function send(text: string) {
    if (!active) return;
    const h: ThreadMessage[] = [...active.messages, { role: "user", content: text, time: nowTime() }];
    const c = put(active, h);
    const history: ChatMessage[] = h.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    if (FEATURES.aiAdvisor) {
      // Advisor: Groq with the structured app context and an evidence block; rules when Groq is unavailable. Never throws.
      setChatBusy(true);
      const reply = await askAdvisor(apiKey, context(h.filter((m) => m.role === "user").map((m) => m.content)) as AdvisorContext, history);
      put(c, [...h, { role: "assistant", content: reply.text, time: nowTime(), meta: { source: reply.source, confidence: reply.confidence, evidence: reply.evidence, notice: reply.notice, call: reply.call, contextFields: reply.contextFields, check: reply.check } }]);
      setChatBusy(false);
      return;
    }
    if (!apiKey) { put(c, [...h, { role: "assistant", content: "Sohbet için yapay zekâ bağlantısı gerekiyor: ⚙️ Ayarlar > Yapay zekâ bağlantısı. Bağlantı olmadan da 'Yetiştirme planı' sekmesi çalışır.", time: nowTime(), error: true }]); return; }
    setChatBusy(true);
    try { put(c, [...h, { role: "assistant", content: await aiChat(apiKey, context(h.filter((m) => m.role === "user").map((m) => m.content)), history), time: nowTime() }]); }
    catch (e2) { put(c, [...h, { role: "assistant", content: `Cevap alınamadı: ${(e2 as Error).message}`, time: nowTime(), error: true }]); }
    setChatBusy(false);
  }
  const remove = (id: string) => setChats((list) => list.filter((c) => c.id !== id));

  return (
    <aside className="assistant" role="dialog" aria-label="Yapay zekâ asistanı">
      <header className="as-head">
        <b>🤖 Yapay zekâ asistanı</b>
        <span className={`badge ${apiKey ? "ai" : "kural"}`}>{apiKey ? "Groq bağlı" : "Bağlı değil"}</span>
        <button className="icon-btn" onClick={onClose} aria-label="Asistanı kapat">✕</button>
      </header>
      <nav className="as-tabs">
        <button className={tab === "plan" ? "active" : ""} onClick={() => onTab("plan")}>🌱 Yetiştirme planı</button>
        <button className={tab === "chat" ? "active" : ""} onClick={() => onTab("chat")}>💬 Sor</button>
      </nav>

      {tab === "plan" ? (
        <div className="as-body">
          <label className="small">Şehir
            <select value={profile?.ilId ?? ""} onChange={(e) => e.target.value && onProvince(e.target.value)}>
              <option value="" disabled>Şehir seçin</option>
              {provinceNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          {districts && districts.length > 0 && (
            <label className="small">İlçe
              <select value={district?.id ?? ""} onChange={(e) => onDistrict?.(e.target.value === "" ? null : Number(e.target.value))}>
                <option value="">İl geneli (il merkezi)</option>
                {[...districts].sort((a, b) => a.name.localeCompare(b.name, "tr")).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
          )}
          {district?.status === "loading" && <p className="small muted">⏳ {district.name} ilçesinin 10 yıllık iklimi yükleniyor…</p>}
          {district?.status === "error" && <p className="small bad-text">{district.name} ilçe iklimi alınamadı; plan il merkezi verisiyle hazırlanır.</p>}
          {district?.status === "ok" && <p className="small muted">Plan {district.name} ilçesinin iklimine göre hazırlanır; üretim verisi il geneli (TÜİK).</p>}
          {!profile ? <p className="small muted">Plan için bir şehir seçin.</p> : (
            <>
              <label className="small">Ürün listesi
                <select value={cropKey ?? ""} onChange={(e) => setCropKey(e.target.value)}>
                  <option value="" disabled>Ürün seçin</option>
                  <optgroup label="Yetişir">{profile.green.map((k) => <option key={k} value={k}>{profile.productSuitabilityMap[k].crop.icon} {profile.productSuitabilityMap[k].crop.name}</option>)}</optgroup>
                  <optgroup label="Yetişmez">{profile.red.map((k) => <option key={k} value={k}>{profile.productSuitabilityMap[k].crop.name}</option>)}</optgroup>
                </select>
              </label>
              <button className="primary" onClick={makePlan} disabled={!p || busy || district?.status === "loading"}>{busy ? "Plan hazırlanıyor…" : "Nasıl yetiştiririm? Plan oluştur"}</button>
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
        active ? (
          <div className="as-chat">
            <div className="chat-bar">
              <button className="back" onClick={() => setActive(null)} aria-label="Sohbet geçmişine dön">← Geri</button>
              <b className="chat-title" title={active.title}>{active.title}</b>
              <button className="small" onClick={startChat} disabled={chatBusy}>＋ Yeni</button>
            </div>
            <ChatThread className="as-thread" messages={active.messages} busy={chatBusy} onSend={send} placeholder="Sorunuzu yazın…" quickPrompts={FEATURES.aiAdvisor ? QUICK_PROMPTS : undefined}
              empty={<>Merhaba! {profile ? <>Şu an <b>{profile.ilId}</b> seçili; </> : null}ekrandaki il ve ürünlere göre cevap veririm.<br />Örnek: "Bu ilde ithalatı azaltacak hangi ürünü ekebilirim?"</>} />
          </div>
        ) : (
          <div className="as-body">
            <h3 className="history-title">🕘 Geçmiş{chats.length > 0 && <span className="small muted"> · {chats.length} sohbet</span>}</h3>
            <button className="primary new-chat" onClick={startChat}>＋ Yeni sohbet başlat</button>
            <p className="small muted">Sohbetleriniz bu bilgisayarda saklanır.</p>
            {chats.length === 0 ? <p className="muted">Henüz sohbet yok.</p> : (
              <ul className="chat-list">
                {chats.map((c) => (
                  <li key={c.id}>
                    <button className="chat-item" onClick={() => setActive(c)}>
                      <span className="ci-title">{c.title}</span>
                      <span className="ci-meta small muted">{c.place ? c.place + " · " : ""}{c.messages.length} mesaj · {whenText(c.updated)}</span>
                      <span className="ci-last small muted">{c.messages[c.messages.length - 1]?.content.replace(/[*#]/g, "").slice(0, 80)}</span>
                    </button>
                    <button className="icon-btn ci-del" onClick={() => remove(c.id)} aria-label={`${c.title} sohbetini sil`} title="Sil">🗑</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      )}
    </aside>
  );
}
