// Messenger-style thread: your messages on the right, AI replies on the left as bubbles in the flow,
// newest at the bottom with auto-scroll, input pinned below. Enter sends, Shift+Enter adds a line.
import { useEffect, useRef, useState } from "react";

export interface ThreadMessage { role: "user" | "assistant"; content: string; time?: string; error?: boolean }

interface Props {
  messages: ThreadMessage[];
  busy: boolean;
  onSend: (text: string) => void;
  placeholder?: string;
  empty?: React.ReactNode; // shown before the first message
  className?: string;
}

export const nowTime = () => new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });

export default function ChatThread({ messages, busy, onSend, placeholder = "Mesaj yazın", empty, className = "" }: Props) {
  const [text, setText] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  // Scroll only the thread box (scrollIntoView would also scroll the drawer and push its header away).
  useEffect(() => { const el = scroller.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }); }, [messages.length, busy]);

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
            <div key={i} className={`bubble-row ${m.role}`}>
              {m.role === "assistant" && <span className="avatar" aria-hidden>🤖</span>}
              <div className={`bubble ${m.role} ${m.error ? "error" : ""}`}>
                <div className="bubble-text">{m.content}</div>
                {m.time && <div className="bubble-time">{m.time}</div>}
              </div>
            </div>
          ))}
          {busy && (
            <div className="bubble-row assistant">
              <span className="avatar" aria-hidden>🤖</span>
              <div className="bubble assistant typing" aria-label="Yazıyor"><span /><span /><span /></div>
            </div>
          )}
        </div>
      </div>
      <form className="thread-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <textarea value={text} rows={1} placeholder={placeholder} aria-label="Mesaj"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <button className="primary send" disabled={busy || !text.trim()} aria-label="Gönder">➤</button>
      </form>
    </div>
  );
}
