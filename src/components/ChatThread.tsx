// Messenger-style thread: your messages on the right, AI replies on the left as bubbles in the flow,
// newest at the bottom with auto-scroll, input pinned below. Enter sends, Shift+Enter adds a line.
import { useEffect, useRef, useState } from "react";
import type { CallInfo } from "../ai/bridge";
import { CallBadge, CheckBadge } from "./CallBadge";
import type { NumberCheck } from "../modules/numberCheck";
import RichText from "./RichText";
import type { Evidence } from "../modules/aiAdvisorService";

/** Where an answer came from and what it was grounded on (shown under AI bubbles). */
export interface AnswerMeta { source: "ai" | "kural"; confidence: "yüksek" | "orta" | "düşük"; evidence: Evidence; notice: string | null; call?: CallInfo | null; contextFields?: number; check?: NumberCheck }
export interface ThreadMessage { role: "user" | "assistant"; content: string; time?: string; error?: boolean; meta?: AnswerMeta }

interface Props {
  messages: ThreadMessage[];
  busy: boolean;
  onSend: (text: string) => void;
  placeholder?: string;
  empty?: React.ReactNode; // shown before the first message
  className?: string;
  quickPrompts?: string[]; // one-click questions above the input; typing stays free
}

export const nowTime = () => new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });

export default function ChatThread({ messages, busy, onSend, placeholder = "Mesaj yazın", empty, className = "", quickPrompts }: Props) {
  const [text, setText] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  // Scroll only the thread box. When a reply arrives, put your question at the top so question and answer are seen together.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const last = messages[messages.length - 1];
    const q = [...el.querySelectorAll<HTMLElement>(".bubble-row.me")].pop();
    const top = last?.role === "assistant" && !busy && q ? q.offsetTop - 10 : el.scrollHeight;
    el.scrollTo({ top, behavior: "smooth" });
  }, [messages, busy]);

  const send = () => {
    const t = text.trim();
    if (!t || busy) return;
    onSend(t);
    setText("");
  };

  return (
    <div className={`thread ${className}`}>
      <div className="thread-scroll" ref={scroller} aria-live="polite">
        <div className="thread-inner">
          {messages.length === 0 && empty && <div className="thread-empty small muted">{empty}</div>}
          {messages.map((m, i) => (
            <div key={i} className={`bubble-row ${m.role === "user" ? "me" : "ai"}`}>
              {m.role === "assistant" && <span className="avatar" aria-hidden>🤖</span>}
              <div className={`bubble ${m.role === "user" ? "me" : "ai"} ${m.error ? "error" : ""}`}>
                <div className="bubble-text">{m.role === "assistant" ? <RichText text={m.content} /> : m.content}</div>
                {m.meta && <AnswerFooter meta={m.meta} />}
                {m.time && <div className="bubble-time">{m.time}</div>}
              </div>
            </div>
          ))}
          {busy && (
            <div className="bubble-row ai">
              <span className="avatar" aria-hidden>🤖</span>
              <div className="bubble ai typing" aria-label="Yazıyor"><span /><span /><span /><Elapsed /></div>
            </div>
          )}
        </div>
      </div>
      {quickPrompts && quickPrompts.length > 0 && (
        <div className="quick" aria-label="Hızlı sorular">
          {quickPrompts.map((q) => <button key={q} className="chip" disabled={busy} onClick={() => onSend(q)}>{q}</button>)}
        </div>
      )}
      <form className="thread-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <textarea value={text} rows={1} placeholder={placeholder} aria-label="Mesaj"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <button className="primary send" disabled={busy || !text.trim()} aria-label="Gönder">➤</button>
      </form>
    </div>
  );
}

function AnswerFooter({ meta }: { meta: AnswerMeta }) {
  const e = meta.evidence;
  const groups: [string, string[]][] = [["Meteoroloji ve iklim", e.weather], ["Ürün, su ve karşılaştırma", e.crops], ["Aktif riskler ve operasyon", e.risks], ["Eksik veriler", e.missing]];
  return (
    <div className="answer-meta">
      <span className={`src-badge ${meta.source}`}>{meta.source === "ai" ? "🤖 Yapay zekâ (Groq)" : "📐 Kural tabanlı"}</span>
      <span className={`conf ${meta.confidence}`}>Güven: {meta.confidence}</span>
      {meta.call && <CallBadge call={meta.call} fields={meta.contextFields} />}
      {meta.check && <CheckBadge check={meta.check} />}
      {meta.notice && <p className="small notice">{meta.notice}</p>}
      <details>
        <summary>Kullanılan Veriler ve Analiz Gerekçesi</summary>
        <p className="small"><b>Kaynaklar:</b> {e.sources.length ? e.sources.join(", ") : "—"}</p>
        {groups.filter(([, xs]) => xs.length).map(([t, xs]) => <div key={t}><b className="small">{t}</b><ul className="small">{xs.map((x) => <li key={x}>{x}</li>)}</ul></div>)}
        {e.scenario && <p className="small"><b>Senaryo:</b> {e.scenario}</p>}
      </details>
    </div>
  );
}

/** Seconds since the question was sent, so a slow answer reads as work, not a freeze. */
function Elapsed() {
  const [s, setS] = useState(0);
  useEffect(() => { const t = setInterval(() => setS((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  return s >= 2 ? <em className="elapsed small">Groq düşünüyor… {s} sn</em> : null;
}
