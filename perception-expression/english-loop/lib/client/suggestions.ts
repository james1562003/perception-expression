/**
 * Suggestion engine — enforces the "exactly 3 chips, always" product invariant.
 *
 * Chain: NON_BLOCKING tool call (primary) → 800 ms watchdog → server fallback
 * (Flash-Lite strict JSON) → canned last resort. See ARCHITECTURE_OPTION_C.md §4.2.
 */
import { MAX_SUGGESTION_CHARS, TOOL_WATCHDOG_MS } from "@/lib/shared/config";
import { cannedSet } from "@/lib/shared/canned";
import type {
  CefrLevel,
  FunctionCall,
  ShowSuggestionsArgs,
  Suggestion,
  SuggestionKind,
  SuggestionSet,
} from "@/lib/shared/types";

const KINDS: SuggestionKind[] = ["reply", "question", "upgrade"];

/** Validate + normalize raw tool args. Returns null when unusable. */
function validateSuggestions(args: ShowSuggestionsArgs | undefined): SuggestionSet | null {
  const raw = args?.suggestions;
  if (!Array.isArray(raw) || raw.length !== 3) return null;

  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const item of raw) {
    if (!item || typeof item.text !== "string") return null;
    const text = item.text.trim().replace(/\s+/g, " ");
    if (text.length === 0 || text.length > MAX_SUGGESTION_CHARS) return null;
    const key = text.toLowerCase();
    if (seen.has(key)) return null; // duplicates → invalid
    seen.add(key);
    const kind = (KINDS.includes(item.kind as SuggestionKind) ? item.kind : "reply") as SuggestionKind;
    const cefr = typeof item.cefr === "string" ? (item.cefr as CefrLevel) : undefined;
    out.push({ text, kind, cefr });
  }
  // Require kind diversity (reply + question + upgrade) when possible; relax to
  // "at least 2 distinct kinds" to avoid over-rejecting borderline turns.
  const distinct = new Set(out.map((s) => s.kind)).size;
  if (distinct < 2) return null;

  return {
    suggestions: out,
    topicTag: typeof args?.topicTag === "string" ? args.topicTag : undefined,
    source: "tool",
  };
}

interface SuggestionEngineHooks {
  onRender(set: SuggestionSet): void;
  onMetric(m: { kind: "chips" | "fallback"; valueMs?: number; detail?: Record<string, unknown> }): void;
}

/**
 * Per-turn controller. Lifecycle:
 *   newTurn() → audioStart() (t0) → handleToolCall() OR watchdog fires →
 *   render. Late valid tool calls replace fallback chips (tool wins).
 */
export class SuggestionEngine {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private audioStartTs = 0;
  private current: SuggestionSet | null = null;
  private ackCall: ((call: FunctionCall, ok: boolean) => void) | null = null;
  private sessionId: string;
  private level: CefrLevel;
  private lastUserTurn = "";
  private lastAssistantTurn = "";
  private hooks: SuggestionEngineHooks;
  private fallbackInFlight = false;

  constructor(sessionId: string, level: CefrLevel, hooks: SuggestionEngineHooks) {
    this.sessionId = sessionId;
    this.level = level;
    this.hooks = hooks;
  }

  setTranscripts(user: string, assistant: string) {
    if (user) this.lastUserTurn = user;
    if (assistant) this.lastAssistantTurn = assistant;
  }

  /** Called when the user's turn ends (VAD) — arms the expectation of new chips. */
  newTurn() {
    this.clearWatchdog();
    this.current = null;
    this.fallbackInFlight = false;
  }

  /** First audio delta of the assistant reply → start the 800 ms watchdog. */
  audioStart(ack: (call: FunctionCall, ok: boolean) => void) {
    this.ackCall = ack;
    this.audioStartTs = performance.now();
    this.clearWatchdog();
    this.timer = setTimeout(() => void this.runFallback(), TOOL_WATCHDOG_MS);
  }

  /** Tool call arrived — validate, render (or ignore invalid and let watchdog run). */
  handleToolCall(call: FunctionCall): void {
    if (call.name !== "show_suggestions") {
      this.ackCall?.(call, false);
      return;
    }
    const set = validateSuggestions(call.args as ShowSuggestionsArgs | undefined);
    if (!set) {
      this.ackCall?.(call, false);
      this.hooks.onMetric({ kind: "fallback", detail: { reason: "invalid_tool_args" } });
      void this.runFallback(); // don't wait out the watchdog on a known-bad call
      return;
    }
    const ttfr = Math.round(performance.now() - this.audioStartTs);
    set.ttfrMs = ttfr;
    this.clearWatchdog();
    this.current = set;
    this.ackCall?.(call, true);
    this.hooks.onRender(set);
    this.hooks.onMetric({ kind: "chips", valueMs: ttfr, detail: { source: "tool" } });
  }

  /** Did a valid tool call win the race while the fallback was in flight? */
  private toolWon(): boolean {
    const cur: SuggestionSet | null = this.current;
    return cur?.source === "tool";
  }

  private async runFallback() {
    if (this.toolWon() || this.fallbackInFlight) return;
    this.fallbackInFlight = true;
    this.hooks.onMetric({ kind: "fallback", detail: { reason: "watchdog" } });
    try {
      const res = await fetch("/api/suggestions/fallback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: this.sessionId,
          level: this.level,
          userTurn: this.lastUserTurn,
          assistantTurn: this.lastAssistantTurn,
        }),
      });
      const data = await res.json();
      if (this.toolWon()) return; // tool won the race
      const set: SuggestionSet =
        data?.suggestions?.length === 3
          ? { suggestions: data.suggestions, topicTag: data.topicTag, source: "fallback" }
          : { suggestions: cannedSet(), source: "canned" };
      this.current = set;
      this.hooks.onRender(set);
    } catch {
      if (this.toolWon()) return;
      this.current = { suggestions: cannedSet(), source: "canned" };
      this.hooks.onRender(this.current);
    }
  }


  private clearWatchdog() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
