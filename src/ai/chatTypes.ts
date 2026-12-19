// Chat message shapes shared by the chat store (ai/) and the chat thread UI (components/).
import type { CallInfo } from "./bridge";
import type { NumberCheck } from "../modules/numberCheck";
import type { Evidence } from "../modules/aiAdvisorService";

/** Where an answer came from and what it was grounded on (shown under AI bubbles). */
export interface AnswerMeta { source: "ai" | "kural"; confidence: "yüksek" | "orta" | "düşük"; evidence: Evidence; notice: string | null; call?: CallInfo | null; contextFields?: number; check?: NumberCheck }
export interface ThreadMessage { role: "user" | "assistant"; content: string; time?: string; error?: boolean; meta?: AnswerMeta }
