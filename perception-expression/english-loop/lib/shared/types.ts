/**
 * Shared types — Gemini Live API wire format (BidiGenerateContent, v1beta)
 * Verified against https://ai.google.dev/gemini-api/docs/live-api/get-started-websocket
 * and the official ephemeral-tokens example (gemini-3.8-live, Sep 2026).
 */

export type CefrLevel = "A2" | "B1" | "B2" | "C1";
export type SuggestionKind = "reply" | "question" | "upgrade";
type SuggestionSource = "tool" | "fallback" | "canned";

export interface Suggestion {
  text: string;
  kind: SuggestionKind;
  cefr?: CefrLevel;
}

export interface SuggestionSet {
  suggestions: Suggestion[];
  topicTag?: string;
  source: SuggestionSource;
  /** ms from first audio delta of the turn to chips render */
  ttfrMs?: number;
}

/** show_suggestions tool-call args as sent by the model (pre-validation). */
export interface ShowSuggestionsArgs {
  suggestions?: Array<{ text?: unknown; kind?: unknown; cefr?: unknown }>;
  topicTag?: unknown;
}

export interface FunctionCall {
  id?: string;
  name: string;
  args?: ShowSuggestionsArgs | Record<string, unknown>;
}

export interface LiveServerMessage {
  setupComplete?: Record<string, never>;
  serverContent?: {
    modelTurn?: { parts?: Array<{ inlineData?: { data: string; mimeType?: string }; text?: string }> };
    inputTranscription?: { text?: string; finished?: boolean };
    outputTranscription?: { text?: string; finished?: boolean };
    interrupted?: boolean;
    turnComplete?: boolean;
    interactionStatus?: string;
  };
  toolCall?: { functionCalls: FunctionCall[] };
  goAway?: Record<string, unknown>;
  sessionComplete?: Record<string, unknown>;
  error?: { code?: number; message?: string; status?: string };
}

// ── App-level events emitted by the Live client ────────────────────────────

export interface LiveCallbacks {
  onReady?: () => void; // setupComplete
  onAudio?: (base64Pcm24k: string) => void;
  onTranscript?: (dir: "in" | "out", text: string, finished: boolean) => void;
  onToolCall?: (calls: FunctionCall[]) => void;
  onInterrupted?: () => void;
  onTurnComplete?: () => void;
  onGoAway?: () => void;
  onError?: (err: { message: string; code?: number }) => void;
  onClose?: (ev: { code: number; reason: string }) => void;
}

// ── TALK deck packs (schema v1 — see PACKS.md) ─────────────────────────────

/** Block shape (talk_config.json + optional per-pack override, server-clamped). */
export interface TalkShape {
  chatMinutes: number;
  breakMinutes: number;
  chatsPerBlock: number;
  grandBreakMinutes: number;
  breakAfterChats: number[];
}

interface PackSlot {
  role: string;
  cat: string;
}

interface PackScenario {
  id: string;
  cat: string;
  tier: number;
  title: string;
  /** The ONLY string that reaches the model (plus the D-T1 goal line). */
  text: string;
  /** Optional lowercase weakness tags; matched against debrief tags in the draw (×1.3). */
  tags?: string[];
}

export interface DeckPack {
  schema: 1;
  id: string;
  title: string;
  description: string;
  maturity?: "general" | "adult-themes";
  /** Preset block-goal offers; the chosen `line` (≤200 chars) rides with every brief (D-T1). */
  goals?: { id: string; label: string; line: string }[];
  /** Optional per-pack shape override; merged over talk_config and clamped (I1 unviolatable). */
  shape?: Partial<TalkShape>;
  slots: PackSlot[];
  scenarios: PackScenario[];
}

export interface PackMeta {
  id: string;
  title: string;
  description: string;
  maturity: string;
  scenarioCount: number;
}

// ── TALK history (data/talk_history.jsonl — append-only engine memory) ─────

export type ChatEndedBy = "timer" | "drop" | "user";

/** Per-scenario practice memory within one pack (drives weighted draws). */
export interface ScenarioStat {
  lastTs: number;
  n: number;
  avgRating?: number;
}

/** Global learner aggregates (stats strip + tier band). */
export interface HistorySummary {
  chats7d: number;
  avgRating?: number;
  /** EMA tier estimate 1–4: +1 on rating 5, −1 on rating ≤2. Recommendation only — never gates. */
  band: number;
  /** Weakness tags from the most recent debrief (drives draw tagFit + strip). */
  weakTags?: string[];
}

/** One completed chat. */
export interface ChatRecord {
  kind: "chat";
  ts: number;
  packId: string;
  slot: number;
  role: string;
  scenarioId: string;
  tier?: number;
  level: CefrLevel;
  voice: string;
  minutes: number;
  endedBy: ChatEndedBy;
  metrics: { tool: number; fallback: number; canned: number; interrupts: number };
}

/** 1–5 self-rating for a completed chat; `chatTs` = that chat record's ts. */
interface RatingRecord {
  kind: "rating";
  ts: number;
  chatTs: number;
  value: number;
}

/** Opt-in coaching readout for a completed chat (D key on break screens). */
interface DebriefRecord {
  kind: "debrief";
  ts: number;
  chatTs: number;
  bullets: string[];
  tags: string[];
}

export type HistoryLine = ChatRecord | RatingRecord | DebriefRecord;

// ── READ word memory (data/vocab.json) ─────────────────────────────────────

/** st: 1 learning · 2 known (review graduation only); absent from the store = new. */
export interface VocabRecord {
  st: 1 | 2;
  /** Leitner box 0–4 → REVIEW_INTERVAL_DAYS due schedule; only grading moves `last`. */
  box: number;
  first: number;
  last: number;
  hits: number;
  ctx?: string;
  mean?: string;
  book?: string;
  page?: number;
}

// ── READ analytics (data/reading_log.jsonl — append-only) ──────────────────

/** One flushed reading interval; a session's totals = the sum of its lines. */
export interface ReadLogLine {
  ts: number; // server clock
  book: string;
  minutes: number;
  pages: number;
  words: number;
  newSeen: number;
  learned: number;
  wpm: number; // server-recomputed from words/minutes
  coverage: number; // session-cumulative covered % at flush time
  /** Voice-assist interval totals (present only when assist ran). */
  assist?: { words: number; minutes: number; wpm: number };
}

/** Shelf summary — one reduce over the log (server-side). */
export interface ReadLogSummary {
  streak: number; // consecutive reading days (today not yet required)
  weekMinutes: number;
  weekWords: number;
  books: Record<string, { coverage: number; ts: number }>; // latest measurement per book
}

// ── Session / journal ──────────────────────────────────────────────────────

export interface TurnRecord {
  sessionId: string;
  ts: number;
  role: "user" | "assistant" | "system";
  text: string;
  meta?: Record<string, unknown>;
}

export interface MetricsRecord {
  sessionId: string;
  ts: number;
  kind: "ttfa" | "chips" | "fallback" | "renewal" | "error";
  valueMs?: number;
  detail?: Record<string, unknown>;
}

export const CEFR_LEVELS: CefrLevel[] = ["A2", "B1", "B2", "C1"];

// ── DRILL schedule (the learner's plan — see lib/shared/plan.ts) ────────────

/** One sentence as served to DRILL: `rank` is the corpus line index (the day's
 * slice is a cumulative prefix from rank 0, so slice position === rank). */
export interface CorpusSentence {
  text: string;
  words: number;
  rank: number;
}

export interface DrillConfigShape {
  delaySecondsPerWord: number;
  sessionMinutes: number;
  breakMinutes: number;
  fontSize: number;
}

/** Where the learner is inside today's slice × loops. Persisted in
 * data/progress.json under `drill`; `index` is kept as the legacy cursor
 * (=== pos) so pre-plan progress files still load. */
export interface DrillCursor {
  /** Cycle date this cursor belongs to (YYYY-MM-DD local). */
  date?: string;
  /** 1…7 (Mon…Sun). */
  d?: number;
  /** 0-based loop counter, 0…L−1. */
  loop?: number;
  /** 0-based position inside today's K-line slice (=== rank). */
  pos?: number;
  /** Legacy linear cursor; mirrors `pos` for pre-plan progress files. */
  index: number;
  /** True once all L loops of the day's slice have run. */
  dayComplete?: boolean;
}
