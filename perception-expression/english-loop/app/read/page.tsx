"use client";

/**
 * READ — startup page (book list + words panel) → minimal PDF viewer.
 *
 * Trimmed build: the select → meaning auto-loads · 🔊 hear · ★ save →
 * vocab/review loop, the drill-parity session clock and the silent analytics
 * flush (which TALK and the shelf badges read back). No sentence audio engine
 * — listen-and-repeat is DRILL's job; the 🔊 read-out (browser voice) covers
 * the selection only. Shelf covers are disk-cached (/api/covers — generated
 * at most once per book edition, then served immutable).
 *
 * Keys work via ONE window-capture listener reading refs (no stale closures):
 * ←/→ prev/next page · A voice assist · P cycles the assist pace modes
 * (continuous → page → step → pacer — see PaceMode below) · H highlight style ·
 * [ ] rate dial · Space pause / next sentence (step) / replay page (at a
 * boundary hold) · T clocks · Esc popup → books → menu. Last page
 * remembered per book (debounced POST, skipped when unchanged). Session
 * discipline (drill parity): sessionMinutes → break ring → auto-resume;
 * paging keys end a break early.
 *
 * Chrome (owner design): the reader top is CLEAN — no bar, no buttons. The
 * only furniture is one out-of-flow bottom line: page number centered, the
 * assist HUD at the left, and the ? corner button at the bottom right (the
 * house placement every other screen uses; its card lists the keys, which
 * are the ONLY way to page/close: ←/→ and Esc).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BreakRing } from "@/components/break-ring";
import { KeyHelp, KeyHint } from "@/components/KeyHelp";
import { COVERAGE_TARGET_PCT, READ_FLUSH_MS, REVIEW_INTERVAL_DAYS } from "@/lib/shared/config";
import { CLOCK_FONT_PX } from "@/lib/shared/defaults";
import {
  PACER_RATE_MAX,
  PACER_RATE_MIN,
  PACER_RATE_STEP,
  PACER_SILENT_WPM,
  VOICE_RATE_STEP,
  clampAssistRate,
  pacerBaseMs,
  pacerFold,
  pacerSpanMs,
} from "@/lib/shared/pacer";
import { mapSentenceChars, tokenize } from "@/lib/shared/text";
import type { ReadLogSummary, VocabRecord } from "@/lib/shared/types";
import { clock, hhmmss, mmss } from "@/lib/shared/time";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

const GRAY = "#969696";
/** Client backstop for the dict popup — the server already caps each upstream
 * (SPEAKFLOW_DICT_TIMEOUT_MS); this only fires if the route itself stalls. */
const DICT_CLIENT_TIMEOUT_MS = 8_000;
/** Debounce for the page-memory POST (fires on page turns and on close). */
const SAVE_DEBOUNCE_MS = 600;

/** Read the selection aloud (browser voice). Deliberately the ONLY audio in
 * READ — a 🔊 for the selected word/phrase, not a sentence engine (DRILL's
 * job). Cancelled whenever the popup closes or the page turns. */
function speak(text: string) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  speechSynthesis.speak(u);
}

type TextItemLike = { str: string; transform: number[]; height: number; width: number };
type LayerSpan = { str: string; x: number; y: number; fs: number; w: number };
type Sel = { text: string; x: number; y: number };
/** One assist sentence as served by /api/assist (manifest + audio index joined). */
type AssistSent = {
  text: string;
  words: number;
  from: number;
  to: number;
  hash: string;
  durMs: number | null;
  marks: number[][] | null; // per-word [startMs, endMs] at natural rate
  marksV: number | null; // aligner version that produced `marks` (null = legacy)
  have: boolean;
};
type AssistBox = { x: number; y: number; w: number; h: number };
/** A visual line of the sentence: union rect of its boxes (for `hl:line`). */
type AssistBand = { yRef: number; n: number; x0: number; y: number; x1: number; y1: number };

/** Highlight mode — `H` cycles; persisted in localStorage("assistHl").
 * line  = calm band over the current line (eyes lead, audio supports — the
 *         extensive-reading stance: assist is a scaffold, not a tracker)
 * word  = karaoke per-word box (opt-in decoding focus; forces saccade tracking)
 * off   = audio only, page is visually untouched */
type HlMode = "off" | "line" | "word";
const HL_CYCLE: HlMode[] = ["line", "word", "off"];
const hlStored = (): HlMode => {
  try {
    const v = window.localStorage.getItem("assistHl");
    return v === "off" || v === "line" || v === "word" ? v : "line";
  } catch {
    return "line";
  }
};

/** Pace ownership — `P` cycles; persisted in localStorage("assistPace").
 * Four modes, ordered voice-led → reader-led ("auto" is the historical
 * on-disk name of continuous and stays stable in storage):
 *
 * auto/continuous = the audio owns the clock: sentences chain, pages advance
 *        by themselves — an uninterrupted read-along to the book end. The
 *        listening-leaning mode; the three below exist because assist should
 *        scaffold READING, not replace it.
 * page  = the voice reads the CURRENT PAGE and stops; the reader then reads
 *        the page again unassisted and turns it when ready — arriving on the
 *        next page triggers its read-aloud. Model-then-independent reading at
 *        page granularity (the audio-assisted repeated-reading family —
 *        Samuels 1979; Dowhower 1987: the model pass supplies prosody and
 *        decoding, the self pass is where comprehension lives).
 * step  = THE READER owns the clock: the voice speaks one sentence and stops;
 *        Space starts the next; pages turn only on ←/→. (Lowering the rate
 *        below 0.8× does NOT achieve this: stretched neural speech drags and
 *        the voice becomes a lagging distraction — see the 0.3.0 "pokey
 *        voice" removal.)
 * pacer = no voice at all: the SAME read-along highlight as the voiced modes
 *        (H cycles line → word → off in every mode) rides a silent clock —
 *        each sentence spans its measured spoken duration when the batch has
 *        one, else words at PACER_SILENT_WPM; [ ] scales 0.5–2.0×. Word
 *        onsets spread uniformly across the span (no WordBoundary marks
 *        exist without a voice — the uniform schedule is the engine's honest
 *        fallback, the same math goSilent uses). Guided silent reading, the
 *        reader's own inner voice does the work. Needs only the manifest:
 *        a book without TTS audio still paces.
 *
 * The reader-led modes (page/step/pacer) all HOLD at the page end; Space
 * replays the page from its first sentence, ←/→ turns. */
type PaceMode = "auto" | "page" | "step" | "pacer";
const PACE_CYCLE: PaceMode[] = ["auto", "page", "step", "pacer"];
const PACE_LABEL: Record<PaceMode, string> = {
  auto: "continuous",
  page: "page",
  step: "step",
  pacer: "pacer",
};
const paceStored = (): PaceMode => {
  try {
    const v = window.localStorage.getItem("assistPace");
    return v === "page" || v === "step" || v === "pacer" ? v : "auto";
  } catch {
    return "auto";
  }
};

/** Marks authority: the reader only trusts marks stamped by THIS aligner
 * version (tools/book_audio.py MARKS_VERSION — 2 = text-position alignment
 * with char-weighted coalesced spread). Anything else (missing/0/older) is
 * refused: the sentence paces uniformly at its true measured duration and the
 * HUD counts `old-marks K`. Repair: `book_audio.py --book B --remarks`.
 * A stale cache can never silently replay an old alignment bug again. */
const MARKS_SUPPORTED = 2;

/** Even word onsets over a duration — the honest fallback when aligned marks
 * are absent or refused. Never a guess about the voice: it spends exactly the
 * measured sentence time. */
const uniformTimes = (n: number, durMs: number): number[] =>
  Array.from({ length: n }, (_, k) => (k * durMs) / n);

// ── Assist debug instrumentation (?adebug=1 or localStorage.adebug=1) ───────
// Per-sentence runtime record → window.__ASSIST_DEBUG__ { records, report(),
// exportJSON() }. Acceptance thresholds (owner contract): median word-switch
// error ≤ ±120 ms, p95 ≤ ±250 ms, sentence-end drift ≤ ±150 ms, zero dropped
// words. Switch errors are measured against the engine's own mark schedule
// (clock fidelity); mark fidelity vs the actual voice is the batch side's job
// (edge-tts WordBoundary events, verified against ffmpeg-decoded energy).
type ADbgRec = {
  page: number;
  idx: number;
  hash: string;
  words: number;
  durMs: number | null; // batch-measured duration (index)
  marksV: number | null;
  marksOk: boolean; // aligned marks accepted (false → uniform pacing)
  mode: "audio" | "silent";
  elementDurMs: number | null; // browser's own duration, for the authority audit
  durClash: boolean; // element vs batch disagreed > max(250 ms, 25%) → element won
  hlMode: HlMode;
  pace: PaceMode; // continuous = audio-led chaining · page/step/pacer = reader-led holds
  unmappedBoxes: number; // interpolated-geometry tokens; −1 = cut before first tick
  unvoicedTokens: number; // zero-width marks (dashes etc.) — grouped, never lit
  endReason: "ended" | "grace" | "silent-clock" | "cut";
  endedAtMs: number | null; // media position when the sentence ended
  endDriftMs: number | null; // audio `ended`: endedAtMs − durMs · pacer: clock overshoot vs the lit span
  wallMs: number; // playing wall time, pauses excluded
  rate: number; // playback-rate multiplier at sentence start
  switches: number;
  droppedWords: number; // highlight boxes skipped between rAF frames
  switchErrMediaMs: number[]; // mediaPos − onset at each switch (≥0 = late)
  switchErrWallMs: number[]; // same, converted to wall ms via the live rate
  lastW: number; // internal: last highlighted word index
};
type ADbgStore = { records: ADbgRec[]; startedAt: number };

const ADBG =
  typeof window !== "undefined" &&
  (() => {
    try {
      return (
        new URLSearchParams(window.location.search).get("adebug") === "1" ||
        window.localStorage.getItem("adebug") === "1"
      );
    } catch {
      return false;
    }
  })();

declare global {
  interface Window {
    __ASSIST_DEBUG__?: {
      records: ADbgRec[];
      report: () => ReturnType<typeof adbReport> | null;
      exportJSON: () => void;
    };
  }
}

const adbQuantile = (xs: number[], p: number): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};

/** Acceptance report over the recorded sentences — thresholds from the owner
 * contract; `pass` is the single boolean the runbook checks. */
function adbReport(st: ADbgStore) {
  const rs = st.records;
  const absSwitch = rs.flatMap((r) => r.switchErrWallMs).map(Math.abs);
  // Engine end-drift: `ended` records only, and excluding dur-clash sentences —
  // there the drift measures a STALE CACHE (batch durMs vs what actually
  // played), not engine error; the `durClash` count reports those separately.
  const drifts = rs
    .filter((r) => r.endReason === "ended" && r.endDriftMs !== null && !r.durClash)
    .map((r) => Math.abs(r.endDriftMs as number));
  const dropped = rs.reduce((n, r) => n + r.droppedWords, 0);
  // Pacer clock overshoot (silent-clock end vs the scheduled lit span):
  // frame-granular by nature — reported for the audit, never gated (`pass`
  // remains the AUDIO fidelity contract).
  const pDrifts = rs
    .filter((r) => r.pace === "pacer" && r.endDriftMs !== null)
    .map((r) => Math.abs(r.endDriftMs as number));
  const med = adbQuantile(absSwitch, 0.5);
  const p95 = adbQuantile(absSwitch, 0.95);
  const dMed = adbQuantile(drifts, 0.5);
  const dP95 = adbQuantile(drifts, 0.95);
  const max = (xs: number[]) => (xs.length ? xs.reduce((m, x) => Math.max(m, x), -Infinity) : null);
  return {
    sentences: rs.length,
    audio: rs.filter((r) => r.mode === "audio").length,
    silent: rs.filter((r) => r.mode === "silent").length,
    cut: rs.filter((r) => r.endReason === "cut").length,
    graceEnds: rs.filter((r) => r.endReason === "grace").length,
    marksRejected: rs.filter((r) => r.mode === "audio" && !r.marksOk).length,
    durClash: rs.filter((r) => r.durClash).length,
    stepSentences: rs.filter((r) => r.pace === "step").length,
    pacerSentences: rs.filter((r) => r.pace === "pacer").length,
    wordSwitchErrWallMs: { n: absSwitch.length, median: med, p95, max: max(absSwitch) },
    sentenceEndDriftMs: { n: drifts.length, median: dMed, p95: dP95, max: max(drifts) },
    pacerDriftMs: {
      n: pDrifts.length,
      median: adbQuantile(pDrifts, 0.5),
      p95: adbQuantile(pDrifts, 0.95),
      max: max(pDrifts),
    },
    droppedWords: dropped,
    thresholds: { switchMedian: 120, switchP95: 250, endDriftP95: 150, dropped: 0 },
    pass:
      (med === null || med <= 120) &&
      (p95 === null || p95 <= 250) &&
      (dP95 === null || dP95 <= 150) &&
      dropped === 0,
  };
}

/** Download the full record set as JSON (meta + report + per-sentence rows). */
function adbExport(st: ADbgStore) {
  const payload = {
    meta: { v: 1, startedAt: st.startedAt, exportedAt: Date.now(), ua: navigator.userAgent },
    report: adbReport(st),
    records: st.records,
  };
  const blob = new Blob([JSON.stringify(payload, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `assist-debug-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5_000);
}

/** Voice assist: the playback-rate multiplier IS the control (default 1.0 =
 * the voice's natural pace — deriving sub-1.0 rates from a WPM target made
 * neural speech drag). Dial windows, the silent default wpm and ALL pacer
 * clock math live in lib/shared/pacer.ts (pure + selftested — tools/
 * check_pacer.mjs); the reader imports them, never re-derives them. */
/** Per-book cover version from /api/books meta — `<mtimeMs>-<size>`. */
type BookMeta = Record<string, { size: number; mtimeMs: number }>;

/** Cover generation: at most N concurrent pdf.js page-1 renders (Range fetch —
 * only the chunks page 1 needs, never the whole book). */
const COVER_CONCURRENCY = 3;
const COVER_WIDTH = 320;

/** Client copy of the server word rule (lib/server/dict.ts) — no server import. */
const wordShape = (t: string) => t.length > 0 && t.length <= 40 && /^[\p{L}'-]+$/u.test(t);

/** Leitner due check: learning words come due when their box interval elapsed. */
const isDue = (r: VocabRecord, now: number) =>
  r.st === 1 && now - r.last >= REVIEW_INTERVAL_DAYS[Math.min(r.box, REVIEW_INTERVAL_DAYS.length - 1)] * 86_400_000;

/** Earliest moment any learning card comes due (null when none are learning). */
const nextDueAt = (v: Record<string, VocabRecord>): number | null => {
  let min: number | null = null;
  for (const r of Object.values(v)) {
    if (r.st !== 1) continue;
    const at = r.last + REVIEW_INTERVAL_DAYS[Math.min(r.box, REVIEW_INTERVAL_DAYS.length - 1)] * 86_400_000;
    if (min === null || at < min) min = at;
  }
  return min;
};

/** Human countdown for the review empty state ("23h 41m", "2d 3h"). */
const eta = (ms: number) => {
  const m = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  return d > 0 ? `${d}d ${h % 24}h` : h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
};

/** Review-card question side: the context sentence with the target word blanked. */
const blanked = (ctx: string, w: string) =>
  ctx.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, (m) => "\\" + m), "i"), "_____");

/** READ session analytics accumulators: cumulative counters + last-flush snapshot. */
const freshSess = () => ({
  words: 0,
  covered: 0,
  pages: 0,
  readingMs: 0, // excludes breaks
  learned: 0,
  newSeenSet: new Set<string>(), // distinct new words this session
  marked: new Set<string>(), // words given a vocab record this session → count as covered
  aWords: 0, // words presented by assist (voice or pacer) this session
  aMs: 0, // assist wall time in ms (excludes pauses and breaks)
  flushed: { words: 0, pages: 0, readingMs: 0, learned: 0, newSeenSize: 0, aWords: 0, aMs: 0 },
  lastFlush: Date.now(),
});

const SENT_END = /[.!?]["'”’)\]]*$/;

/**
 * Containing sentence for `word`, assembled from the page's spans on demand
 * (saved-card context). Line/space inference matches the old sentence builder:
 * a new line starts on a vertical gap > 0.6× font size or a horizontal gap
 * > 0.15×; sentences end on [.!?] plus optional closing quotes/brackets.
 */
function findSentence(spans: LayerSpan[], word: string): string {
  let text = "";
  let prev: LayerSpan | null = null;
  for (const sp of spans) {
    const gap = prev !== null && (sp.y - prev.y > prev.fs * 0.6 || sp.x - (prev.x + prev.w) > (prev.fs || 12) * 0.15);
    text += (text && gap ? " " : "") + sp.str;
    prev = sp;
  }
  text = text.replace(/\s+/g, " ");
  const lw = word.toLowerCase();
  let buf = "";
  for (const ch of text) {
    buf += ch;
    if ('.!?”\')"'.includes(ch) && SENT_END.test(buf.trimEnd())) {
      if (buf.toLowerCase().includes(lw)) return buf.trim().slice(0, 300);
      buf = "";
    }
  }
  return buf.toLowerCase().includes(lw) ? buf.trim().slice(0, 300) : "";
}

export default function ReadPage() {
  const router = useRouter();
  const [books, setBooks] = useState<string[] | null>(null);
  const [meta, setMeta] = useState<BookMeta>({});
  const metaRef = useRef<BookMeta>({});
  metaRef.current = meta;
  // Covers: `fresh` = blob URL painted right after a client-side render;
  // `noCover` = server cache missed (404) → img hidden, placeholder shows,
  // generation queued. Untouched books just load /api/covers/... (disk-cached,
  // browser-immutable — zero JS on the hot path).
  const [freshCovers, setFreshCovers] = useState<Record<string, string>>({});
  const [noCover, setNoCover] = useState<Record<string, boolean>>({});
  const coverQ = useRef<string[]>([]);
  const coverActive = useRef(0);
  const coverPending = useRef(new Set<string>());
  const coverUrls = useRef<string[]>([]); // blob URLs to revoke on unmount
  // ── Voice assist engine (read-along): audio-led pacing + word highlight ──
  const [assist, setAssist] = useState(false);
  const assistRef = useRef(false);
  assistRef.current = assist;
  const [aRateCtl, setARateCtl] = useState(1);
  const aRateRef = useRef(1);
  aRateRef.current = aRateCtl;
  const aEffRef = useRef(0); // last effective wpm, for the readlog
  const [assistHud, setAssistHud] = useState("");
  const assistSents = useRef<AssistSent[]>([]);
  const aSlug = useRef(""); // book-audio dir name for mp3 URLs
  const [aVer, setAVer] = useState(0); // bumped when assistSents replace (rebuild word boxes)
  const aIdx = useRef(0);
  const aAudio = useRef<HTMLAudioElement | null>(null);
  const aUsingAudio = useRef(false);
  const aState = useRef<"idle" | "play" | "pause">("idle");
  const aRaf = useRef(0);
  const aWall = useRef(0); // performance.now() at silent-clock (re)start
  const aPosMedia = useRef(0); // silent-mode accumulated ms
  const aSentWall = useRef(0); // wall ms at current sentence start (for the log)
  const wordTimes = useRef<number[]>([]); // word start times, MEDIA ms
  const sentDur = useRef(0); // sentence duration, MEDIA ms (element duration wins)
  const aNatural = useRef(0); // natural wpm of current sentence (0 = silent)
  const aRate = useRef(1);
  const aMiss = useRef(0);
  const aMissErr = useRef(0); // subset of aMiss caused by audio failure
  const aOldMarks = useRef(0); // sentences whose marks were refused (marksV ≠ MARKS_SUPPORTED)
  const aDurClash = useRef(0); // batch-vs-element duration disagreements (element won)
  const aUsingMarks = useRef(false); // current sentence paces on aligned marks
  const aPacerSent = useRef(false); // current sentence runs on the paced silent clock (no voice, ever)
  const aPacerBase = useRef(0); // base duration of the paced sentence (media ms at 1.0×)
  const aPauseWall = useRef(0); // performance.now() when the current pause began
  const aRetry = useRef(0);
  const aAutoPause = useRef<"" | "popup" | "break" | "hidden">("");
  const aDbg = useRef<ADbgStore | null>(null);
  const aDbgRec = useRef<ADbgRec | null>(null); // record for the sentence in flight
  const aDbgSeg = useRef(0); // start of the current playing wall segment (debug)
  const wordBoxes = useRef<AssistBox[][]>([]);
  const wordBands = useRef<AssistBand[][]>([]); // per-sentence line bands (hl:line)
  const bandOfBox = useRef<number[][]>([]); // box index → band index
  const aUnmapped = useRef<number[]>([]); // per-sentence interpolated-box counts
  const aFurniture = useRef<Set<number>>(new Set()); // span indices excluded (page furniture)
  const aVisIdx = useRef<number[]>([]); // display schedule: box idx per visible slot
  const aHlMode = useRef<HlMode>("line");
  const aPaceMode = useRef<PaceMode>("auto");
  // step-mode boundary: "" = playing/normal · "start" = nothing spoken yet on
  // this page (Space begins sentence 0) · "next" = sentence aIdx just ended
  // (Space begins aIdx+1) · "pageend" = page finished (←/→ to turn)
  const aBoundary = useRef<"" | "start" | "next" | "pageend">("");
  const hlRef = useRef<HTMLDivElement>(null);
  const [book, setBook] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [layer, setLayer] = useState<LayerSpan[]>([]);
  const [cssSize, setCssSize] = useState({ w: 0, h: 0 });
  const [sel, setSel] = useState<Sel | null>(null);
  const [mean, setMean] = useState<string | null>(null);
  const [meanErr, setMeanErr] = useState<string | null>(null);
  const [meanAsked, setMeanAsked] = useState(false); // lookup started → show/await meaning
  const meanReq = useRef(0); // generation counter — a stale lookup must not overwrite a newer one
  const [saved, setSaved] = useState(false);
  const [showWords, setShowWords] = useState(false);
  const [vocab, setVocab] = useState<Record<string, VocabRecord>>({});
  const [review, setReview] = useState<{ word: string; rec: VocabRecord; revealed: boolean; mean?: string } | null>(null);
  const [reviewNote, setReviewNote] = useState<string | null>(null); // empty-queue feedback
  const selRef = useRef<Sel | null>(null);
  selRef.current = sel;
  const vocabRef = useRef<Record<string, VocabRecord>>({});
  vocabRef.current = vocab;
  const sessRef = useRef(freshSess());
  // Session/break timers (drill parity): session starts when a book opens.
  const rOpenAt = useRef(0);
  const rSession = useRef(0);
  const rBreak = useRef(0);
  const rOnBreak = useRef(false);
  const rCfg = useRef({ sessionMinutes: 66, breakMinutes: 6, fontSize: 140 });
  const [showTime, setShowTime] = useState(false);
  const [, setRTick] = useState(0);
  const [rSummary, setRSummary] = useState<ReadLogSummary | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<PDFDocumentProxy | null>(null);
  const renderRef = useRef<RenderTask | null>(null);
  const bookRef = useRef<string | null>(null);
  const pageRef = useRef(1);
  const numPagesRef = useRef(0);
  const savedPages = useRef<Record<string, number>>({});
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  bookRef.current = book;
  pageRef.current = page;
  numPagesRef.current = numPages;

  /** Page memory: debounced POST, skipped entirely when the value is already
   * what the server holds (savedPages is seeded from /api/progress on mount). */
  const savePage = useCallback((name: string, p: number, immediate = false) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const send = () => {
      saveTimer.current = null;
      if (savedPages.current[name] === p) return; // unchanged → no request
      savedPages.current[name] = p; // keep the shelf label fresh without a reload
      fetch("/api/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ books: { [name]: p } }),
      }).catch(() => {});
    };
    if (immediate) send();
    else saveTimer.current = setTimeout(send, SAVE_DEBOUNCE_MS);
  }, []);

  /** Append the delta since the last flush to reading_log (5-min tick + closeBook). */
  const flushLog = useCallback(() => {
    const s = sessRef.current;
    const f = s.flushed;
    const bookName = bookRef.current;
    const words = s.words - f.words;
    const minutes = (s.readingMs - f.readingMs) / 60_000;
    if (!bookName || (words === 0 && minutes < 0.05)) return;
    fetch("/api/readlog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        book: bookName,
        minutes: Math.round(minutes * 10) / 10,
        pages: s.pages - f.pages,
        words,
        newSeen: s.newSeenSet.size - f.newSeenSize,
        learned: s.learned - f.learned,
        coverage: s.words ? Math.round((s.covered / s.words) * 1000) / 10 : 0,
        ...(s.aWords - f.aWords > 0
          ? {
              assist: {
                words: s.aWords - f.aWords,
                minutes: Math.round(((s.aMs - f.aMs) / 60_000) * 10) / 10,
                wpm: aEffRef.current,
              },
            }
          : {}),
      }),
    }).catch(() => {});
    f.words = s.words;
    f.pages = s.pages;
    f.readingMs = s.readingMs;
    f.learned = s.learned;
    f.newSeenSize = s.newSeenSet.size;
    f.aWords = s.aWords;
    f.aMs = s.aMs;
    s.lastFlush = Date.now();
  }, []);

  useEffect(() => {
    (async () => {
      const [b, p] = await Promise.all([
        fetch("/api/books").then((r) => r.json()),
        fetch("/api/progress").then((r) => r.json()).catch(() => ({ books: {} })),
      ]);
      savedPages.current = p.books ?? {};
      if (b.config) rCfg.current = b.config;
      if (b.config?.assistRate) {
        setARateCtl(b.config.assistRate);
        aRateRef.current = b.config.assistRate;
      }
      // A rate dialed with [ ] persists across sessions and wins over the
      // config seed — it is the reader's more recent explicit choice. Range-
      // checked against the widest envelope (the pacer window) and re-clamped
      // into the active mode's window at assist start.
      try {
        const stored = window.localStorage.getItem("assistRate");
        const f = stored === null ? NaN : parseFloat(stored);
        if (Number.isFinite(f) && f >= PACER_RATE_MIN && f <= PACER_RATE_MAX) {
          setARateCtl(f);
          aRateRef.current = f;
        }
      } catch {
        /* private mode — config seed stands */
      }
      setMeta((b.meta ?? {}) as BookMeta);
      setBooks(b.books ?? []);
      if (b.error) setError(b.error);
    })();
  }, []);

  // Revoke generated cover blob URLs on unmount.
  useEffect(
    () => () => {
      for (const u of coverUrls.current) URL.revokeObjectURL(u);
      coverUrls.current = [];
    },
    [],
  );

  /** Render page 1 of `name` (Range fetch → only the needed chunks), POST the
   * JPEG to the disk cache, paint the blob immediately. Failures are silent —
   * the placeholder initial is the fallback, now and forever after. */
  const genCover = useCallback(async (name: string) => {
    const m = metaRef.current[name];
    if (!m) return;
    const v = `${m.mtimeMs}-${m.size}`;
    let doc: PDFDocumentProxy | null = null;
    try {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url,
      ).href;
      doc = await pdfjs.getDocument({ url: `/api/books/${encodeURIComponent(name)}` }).promise;
      const pg = await doc.getPage(1);
      const base = pg.getViewport({ scale: 1 });
      const scale = COVER_WIDTH / base.width;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(base.width * scale));
      canvas.height = Math.max(1, Math.floor(base.height * scale));
      await pg.render({ canvas, viewport: pg.getViewport({ scale }) }).promise;
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.72));
      if (!blob) return;
      const r = await fetch(`/api/covers/${encodeURIComponent(name)}?v=${encodeURIComponent(v)}`, {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: blob,
      });
      // 201 persisted · 409 book changed mid-render (still paint what we drew;
      // the next shelf load carries the new version and re-generates).
      if (r.ok || r.status === 409) {
        const url = URL.createObjectURL(blob);
        coverUrls.current.push(url);
        setFreshCovers((f) => ({ ...f, [name]: url }));
      }
    } catch {
      /* unrenderable book → placeholder stays */
    } finally {
      await doc?.destroy().catch(() => {});
    }
  }, []);

  /** Bounded pool over the miss queue (dedup: pending + already-queued). */
  const drainCovers = useCallback(() => {
    while (coverActive.current < COVER_CONCURRENCY && coverQ.current.length) {
      const name = coverQ.current.shift()!;
      if (coverPending.current.has(name)) continue;
      coverPending.current.add(name);
      coverActive.current++;
      void genCover(name).finally(() => {
        coverActive.current--;
        coverPending.current.delete(name);
        drainCovers();
      });
    }
  }, [genCover]);

  /** <img> 404/errored → hide it (placeholder shows) and queue a render. */
  const onCoverMiss = useCallback(
    (name: string) => {
      setNoCover((m) => (m[name] ? m : { ...m, [name]: true }));
      if (coverPending.current.has(name) || coverQ.current.includes(name)) return;
      coverQ.current.push(name);
      drainCovers();
    },
    [drainCovers],
  );

  // Shelf analytics (per-book coverage badges);
  // refetched on mount and on every return from the reader.
  useEffect(() => {
    if (book) return;
    fetch("/api/readlog")
      .then((r) => r.json())
      .then((d) => setRSummary(d.summary ?? null))
      .catch(() => {});
  }, [book]);

  // Closing the words panel resets the review empty-state note.
  useEffect(() => {
    if (!showWords) setReviewNote(null);
  }, [showWords]);

  // Session clock: break after sessionMinutes, auto-resume after breakMinutes.
  // Also accrues reading time (breaks excluded) and flushes the log every READ_FLUSH_MS.
  useEffect(() => {
    if (!book) return;
    const iv = setInterval(() => {
      const now = Date.now();
      if (rOnBreak.current) {
        if (now - rBreak.current >= rCfg.current.breakMinutes * 60_000) {
          rOnBreak.current = false;
          rSession.current = now;
          if (aAutoPause.current === "break") aResume();
        }
      } else {
        sessRef.current.readingMs += 500;
        if (now - sessRef.current.lastFlush >= READ_FLUSH_MS) flushLog();
        if (now - rSession.current >= rCfg.current.sessionMinutes * 60_000) {
          rOnBreak.current = true;
          rBreak.current = now;
          if (assistRef.current) aPause("break"); // eyes-off contract
        }
      }
      setRTick((t) => t + 1);
    }, 500);
    return () => clearInterval(iv);
  }, [book, flushLog]);

  const open = useCallback(async (name: string) => {
    setError(null);
    sessRef.current = freshSess();
    // Word memory for coverage — races the book fetch; the ref-set makes it
    // visible to the first page's stats pass without waiting on a re-render.
    fetch("/api/vocab")
      .then((r) => r.json())
      .then((d) => {
        const v = (d.vocab ?? {}) as Record<string, VocabRecord>;
        vocabRef.current = v;
        setVocab(v);
      })
      .catch(() => {});
    try {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url,
      ).href;
      pdfRef.current?.destroy();
      // Whole-file buffer + ranges/stream disabled: books are local, and this
      // removes every range-request failure mode between pdf.js and our route.
      const data = await fetch(`/api/books/${encodeURIComponent(name)}`).then((r) =>
        r.arrayBuffer(),
      );
      pdfRef.current = await pdfjs.getDocument({
        data,
        disableRange: true,
        disableStream: true,
      }).promise;
      const n = pdfRef.current.numPages;
      setNumPages(n);
      numPagesRef.current = n;
      const p = Math.min(Math.max(1, savedPages.current[name] ?? 1), n);
      setPage(p);
      pageRef.current = p;
      rOpenAt.current = rSession.current = Date.now();
      rOnBreak.current = false;
      setBook(name);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  // Match span boxes to the canvas glyphs (browser font metrics ≠ PDF metrics),
  // otherwise double-click/drag selects the wrong word.
  useLayoutEffect(() => {
    const el = layerRef.current;
    if (!el) return;
    for (let i = 0; i < el.children.length && i < layer.length; i++) {
      const node = el.children[i] as HTMLElement;
      if (layer[i].w > 0 && node.offsetWidth > 0) {
        node.style.transform = `scaleX(${layer[i].w / node.offsetWidth})`;
      }
    }
  }, [layer]);

  /** Close the popup and hush any read-out — the single teardown path. */
  const clearSel = useCallback(() => {
    speechSynthesis.cancel();
    setSel(null);
    window.getSelection()?.removeAllRanges();
  }, []);

  const onSel = () => {
    speechSynthesis.cancel(); // a new selection interrupts any read-out
    const s = window.getSelection();
    const text = s?.toString().trim() ?? "";
    if (!text || text.length > 300) {
      setSel(null);
      return;
    }
    const r = s!.getRangeAt(0).getBoundingClientRect();
    setMean(null);
    setMeanErr(null);
    setMeanAsked(false);
    setSaved(false);
    setSel({
      text,
      x: Math.min(Math.max(160, r.left + r.width / 2), window.innerWidth - 160),
      y: Math.min(r.bottom + 10, window.innerHeight - 150),
    });
  };

  const isWord = !!sel && wordShape(sel.text);

  /**
   * Meaning+usage lookup — fires automatically on word select (double-click /
   * drag), with a retry link in the error state. The server caps each upstream
   * (DICT_TIMEOUT_MS); this client cap is the backstop so the popup can never
   * sit on "…" forever.
   */
  const fetchMean = useCallback((text: string) => {
    const id = ++meanReq.current;
    setMeanAsked(true);
    setMean(null);
    setMeanErr(null);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), DICT_CLIENT_TIMEOUT_MS);
    fetch(`/api/dict?w=${encodeURIComponent(text.toLowerCase())}`, { signal: ctrl.signal })
      .then(async (r) => {
        if (!r.ok) {
          const d = (await r.json().catch(() => null)) as { reason?: string } | null;
          throw new Error(d?.reason || `lookup http ${r.status}`);
        }
        return (await r.json()) as { mean?: string };
      })
      .then((e) => {
        if (meanReq.current !== id) return;
        if (e?.mean) setMean(e.mean);
        else setMeanErr("empty entry");
      })
      .catch((e: Error) => {
        if (meanReq.current === id) setMeanErr(ctrl.signal.aborted ? "client timeout" : e.message);
      })
      .finally(() => clearTimeout(timer));
  }, []);

  // Double-click / drag a word → the meaning loads straight away.
  useEffect(() => {
    if (!sel || !isWord) return;
    fetchMean(sel.text);
  }, [sel, isWord, fetchMean]);

  // Popup opens → assist holds its place; popup closes → assist continues.
  useEffect(() => {
    if (!assistRef.current) return;
    if (sel) aPause("popup");
    else if (aAutoPause.current === "popup") aResume();
  }, [sel]);

  // Tab hidden → assist pauses (attention is the whole point of the mode).
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) aPause("hidden");
      else if (aAutoPause.current === "hidden") aResume();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Word-level highlight boxes: every token of s.text gets geometry from the
  // spans it maps onto, so boxes.length === words === marks.length always.
  // Char mapping is WHITESPACE-INSENSITIVE (lib/shared/text.ts mapSentenceChars):
  // the manifest collapses whitespace runs while spans keep the publisher's
  // internal Unicode spaces (nbsp/thin/narrow) — exact matching used to desync
  // on the first such char and strand the rest of the sentence at (0,0)
  // (invisible highlight = "words skipped"; measured: 6/7 tokens lost on one
  // nbsp). Tokens that still fail to map are INTERPOLATED after the last
  // placed box and counted (adebug `unmappedBoxes`), never dropped to (0,0).
  // Widths are distributed by canvas advance-width ratios inside each span
  // (char-count interpolation is visibly wrong mid-line on proportional fonts).
  // Line bands ( unions of same-line boxes ) are precomputed for `hl:line`.
  const measureCtx = useRef<CanvasRenderingContext2D | null>(null);
  useLayoutEffect(() => {
    const spans = layer;
    const ctx =
      measureCtx.current ??
      (measureCtx.current = document.createElement("canvas").getContext("2d"));
    const out: AssistBox[][] = [];
    const bandsOut: AssistBand[][] = [];
    const bandOfOut: number[][] = [];
    const unmappedOut: number[] = [];
    for (const s of assistSents.current) {
      const tokens = s.text.split(/\s+/);
      const { map } = mapSentenceChars(s.text, spans, s.from, s.to, aFurniture.current);
      // per-span measured char widths + totals
      const cw: number[][] = [];
      const tot: number[] = [];
      for (let i = s.from; i <= s.to && i < spans.length; i++) {
        const sp = spans[i];
        if (ctx) ctx.font = `${sp.fs}px sans-serif`;
        cw[i] = [];
        let t = 0;
        for (let c = 0; c < sp.str.length; c++) {
          const w = ctx ? Math.max(0.4, ctx.measureText(sp.str[c]).width) : 1;
          cw[i][c] = w;
          t += w;
        }
        tot[i] = t || 1;
      }
      const xAt = (si: number, off: number) => {
        let before = 0;
        for (let c = 0; c < off; c++) before += cw[si][c];
        return spans[si].x + (before / tot[si]) * spans[si].w;
      };
      const wAt = (si: number, off: number, len: number) => {
        let seg = 0;
        for (let c = off; c < off + len && c < cw[si].length; c++) seg += cw[si][c];
        return (seg / tot[si]) * spans[si].w;
      };
      const boxes: AssistBox[] = [];
      let cp = 0;
      let unmapped = 0;
      let lastSi = -1;
      for (const tok of tokens) {
        const a0 = cp;
        const b0 = cp + tok.length;
        let x0 = 0, y0 = 0, h0 = 12, wsum = 0, have = false;
        let si = -1, off0 = 0, len0 = 0;
        const flush = () => {
          if (si >= 0 && len0 > 0) wsum += wAt(si, off0, len0);
        };
        for (let c = a0; c < b0; c++) {
          const m = map[c];
          if (!m) continue;
          if (m.si !== si) {
            flush();
            si = m.si;
            off0 = m.off;
            len0 = 1;
            if (!have) {
              x0 = xAt(si, off0);
              y0 = spans[si].y;
              h0 = spans[si].fs * 1.25;
              have = true;
            }
          } else len0++;
        }
        flush();
        if (!have) {
          // Interpolate from the last placed box (or the sentence's first
          // span) — an invisible box is exactly the "skipped word" symptom.
          unmapped++;
          const anchorSi = lastSi >= 0 ? lastSi : Math.min(Math.max(s.from, 0), spans.length - 1);
          const anchor = spans[anchorSi];
          const prevBox = boxes.length ? boxes[boxes.length - 1] : null;
          if (anchor) {
            if (ctx) ctx.font = `${anchor.fs}px sans-serif`;
            const wMeas = ctx ? Math.max(1, ctx.measureText(tok).width) : tok.length * anchor.fs * 0.5;
            x0 = prevBox ? prevBox.x + prevBox.w + anchor.fs * 0.25 : anchor.x;
            y0 = prevBox ? prevBox.y : anchor.y;
            h0 = prevBox ? prevBox.h : anchor.fs * 1.25;
            wsum = wMeas * (anchor.w / (tot[anchorSi] || 1));
          }
        }
        boxes.push({ x: x0, y: y0, w: Math.max(2, wsum), h: h0 });
        if (have) lastSi = si;
        cp = b0 + 1;
      }
      unmappedOut.push(unmapped);
      out.push(boxes);
      // line bands: consecutive boxes sharing a visual line (y within 0.6×h)
      const bands: AssistBand[] = [];
      const bandOf: number[] = [];
      for (let k = 0; k < boxes.length; k++) {
        const b = boxes[k];
        const cur = bands.length ? bands[bands.length - 1] : null;
        if (cur && Math.abs(b.y - cur.yRef) <= Math.max(b.h, 12) * 0.6) {
          cur.x0 = Math.min(cur.x0, b.x);
          cur.y = Math.min(cur.y, b.y);
          cur.x1 = Math.max(cur.x1, b.x + b.w);
          cur.y1 = Math.max(cur.y1, b.y + b.h);
          cur.yRef = (cur.yRef * cur.n + b.y) / (cur.n + 1);
          cur.n++;
        } else {
          bands.push({ yRef: b.y, n: 1, x0: b.x, y: b.y, x1: b.x + b.w, y1: b.y + b.h });
        }
        bandOf[k] = bands.length - 1;
      }
      bandsOut.push(bands);
      bandOfOut.push(bandOf);
    }
    wordBoxes.current = out;
    wordBands.current = bandsOut;
    bandOfBox.current = bandOfOut;
    aUnmapped.current = unmappedOut;
    // A geometry rebuild (page turn, zoom repaint) moves every box — the rAF
    // tick reads these arrays fresh on its next frame, so a live highlight
    // re-seats itself onto the new coordinates with no extra work.
  }, [layer, aVer]);

  const saveWord = () => {
    if (!sel) return;
    const lw = sel.text.toLowerCase();
    postVocab({
      word: lw,
      act: "set",
      mean: mean && mean !== "(no meaning available)" ? mean : "", // never persist the placeholder
      ctx: findSentence(layer, sel.text),
      book: book ?? "",
      page,
    });
    sessRef.current.marked.add(lw);
    sessRef.current.learned++;
    setSaved(true);
  };

  const postVocab = (body: Record<string, unknown>) =>
    fetch("/api/vocab", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => {});

  const loadVocab = () =>
    fetch("/api/vocab")
      .then((r) => r.json())
      .then((d) => setVocab(d.vocab ?? {}))
      .catch(() => {});

  /** Queue the first due card; when the queue is empty, say why instead of
   * doing nothing silently (the old no-op read as a broken button). */
  const beginReview = (v: Record<string, VocabRecord>) => {
    const now = Date.now();
    const next = Object.entries(v).find(([, r]) => isDue(r, now));
    if (next) {
      setReviewNote(null);
      setReview({ word: next[0], rec: next[1], revealed: false });
      return;
    }
    setReview(null);
    const at = nextDueAt(v);
    setReviewNote(
      at === null
        ? "no learning cards yet — ★ a word while reading"
        : `nothing due — next card in ${eta(at - now)}`,
    );
  };

  /** R on the shelf: open the panel on fresh data and jump straight into review. */
  const openReview = () => {
    setShowWords(true);
    fetch("/api/vocab")
      .then((r) => r.json())
      .then((d) => {
        const v = (d.vocab ?? {}) as Record<string, VocabRecord>;
        setVocab(v);
        beginReview(v);
      })
      .catch(() => {});
  };

  /** Show the answer; a card saved without meaning borrows the dict once and enriches the store. */
  const revealReview = () => {
    if (!review) return;
    setReview({ ...review, revealed: true });
    if (review.rec.mean || review.mean) return;
    fetch(`/api/dict?w=${encodeURIComponent(review.word)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { mean?: string } | null) => {
        if (!d?.mean) return;
        setReview((rv) => (rv && rv.word === review.word && !rv.rec.mean ? { ...rv, mean: d.mean } : rv));
        postVocab({ word: review.word, act: "set", mean: d.mean });
      })
      .catch(() => {});
  };

  const gradeReview = (act: "good" | "again") => {
    if (!review) return;
    const word = review.word;
    fetch("/api/vocab", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ word, act }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { rec?: VocabRecord } | null) => {
        const nv = { ...vocab };
        if (d?.rec) nv[word] = d.rec;
        setVocab(nv);
        beginReview(nv);
      })
      .catch(() => {});
  };

  const removeWord = (word: string) => {
    postVocab({ word, act: "del" });
    setVocab((v) => {
      const nv = { ...v };
      delete nv[word];
      return nv;
    });
  };

  /** Popup key 1: quick-mark as learning (★ is the rich path — it also keeps
   * meaning + sentence context). There is no manual known/ignore anymore:
   * `known` is reached only by review graduation. */
  const quickMark = () => {
    const w = selRef.current;
    if (!w) return;
    const lw = w.text.toLowerCase();
    postVocab({ word: lw, act: "set" });
    sessRef.current.marked.add(lw); // any vocab record counts as covered from here on
    sessRef.current.learned++;
    clearSel();
  };

  /** Fetch assist metadata for a page; null when the book isn't prepared.
   * One retry — a page-turn fetch hiccup must not kill the session. */
  const fetchAssist = useCallback(
    async (
      name: string,
      p: number,
    ): Promise<{ sentences: AssistSent[]; slug: string; furniture: number[] } | null> => {
      const load = async () => {
        const r = await fetch(`/api/assist/${encodeURIComponent(name)}?page=${p}`);
        if (!r.ok) throw new Error(String(r.status));
        return (await r.json()) as {
          sentences?: AssistSent[];
          slug?: string;
          furniture?: number[];
        };
      };
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const d = await load();
          if (!d.sentences) return null;
          return {
            sentences: d.sentences,
            slug: String(d.slug ?? ""),
            furniture: Array.isArray(d.furniture) ? d.furniture : [],
          };
        } catch {
          if (attempt === 0) await new Promise((res) => setTimeout(res, 400));
        }
      }
      return null;
    },
    [],
  );

  const aHud = (extra = "") => {
    const eff = aNatural.current ? Math.round(aNatural.current * aRate.current) : PACER_SILENT_WPM;
    aEffRef.current = eff;
    const pace = aPaceMode.current;
    setAssistHud(
      `assist ×${aRateRef.current.toFixed(2)} · eff ${eff} wpm · ${Math.min(aIdx.current + 1, assistSents.current.length)}/${assistSents.current.length}` +
        // Every failure mode named, zero included — the owner's acceptance
        // check reads `silent 0 · old-marks 0` straight off the HUD.
        ` · silent ${aMiss.current}${aMissErr.current ? ` (err ${aMissErr.current})` : ""}` +
        ` · old-marks ${aOldMarks.current}` +
        (aDurClash.current ? ` · dur-clash ${aDurClash.current}` : "") +
        // One highlight language in every pace mode — H cycles it everywhere.
        ` · hl:${aHlMode.current}` +
        // The active pace mode is always named — with four modes on one key,
        // "which mode am I in" must be readable at a glance.
        ` · pace:${PACE_LABEL[pace]}` +
        // Discoverability: the HUD is up in every assist state (run, hold,
        // pause) — the ? card is always one glance away.
        ` · ? keys` +
        extra,
    );
  };

  const aHideHl = () => {
    if (hlRef.current) hlRef.current.style.opacity = "0";
  };

  const aStopEngine = useCallback((resetIdx: boolean) => {
    cancelAnimationFrame(aRaf.current);
    const a = aAudio.current;
    // A sentence cut mid-way (toggle-off, page turn, close) still spent real
    // assist time — count the played segment so the log stays honest.
    if (aState.current === "play") {
      sessRef.current.aMs += performance.now() - aSentWall.current;
      if (ADBG && aDbgRec.current) aDbgRec.current.wallMs += performance.now() - aDbgSeg.current;
    } else if (aState.current === "pause") {
      sessRef.current.aMs += Math.max(0, aPauseWall.current - aSentWall.current);
    }
    if (ADBG && aDbgRec.current) {
      const rec = aDbgRec.current;
      rec.endReason = "cut";
      rec.endedAtMs = a && aUsingAudio.current ? Math.round(a.currentTime * 10_000) / 10 : null;
      aDbg.current?.records.push(rec);
      aDbgRec.current = null;
    }
    if (a) {
      a.onended = null;
      a.onerror = null;
      a.onloadedmetadata = null;
      a.pause();
    }
    aState.current = "idle";
    aBoundary.current = "";
    aUsingAudio.current = false;
    aPacerSent.current = false;
    aPacerBase.current = 0;
    aAutoPause.current = "";
    if (resetIdx) aIdx.current = 0;
    aHideHl();
    setAssistHud("");
  }, []);

  /** Highlight clock. Media position comes from the <audio> element itself —
   * the authoritative timeline (pause- and rate-safe). Audio sentences end on
   * the element's `ended` event; the clock ends silent sentences (pacer, or
   * an audio degradation) and rescues a lost `ended` after a grace period.
   * Every pace mode paints through this one path — the pacer simply feeds it
   * a uniform word schedule on the silent clock. */
  const aTick = () => {
    if (aState.current !== "play") return;
    const a = aAudio.current;
    const using = aUsingAudio.current && !!a && !a.error;
    const mediaPos = using
      ? a!.currentTime * 1000
      : aPosMedia.current + (performance.now() - aWall.current);
    const times = wordTimes.current;
    const boxes = wordBoxes.current[aIdx.current] ?? [];
    const vis = aVisIdx.current;
    let w = times.length - 1;
    for (let k = 0; k < times.length; k++) {
      if (times[k] > mediaPos) {
        w = k - 1;
        break;
      }
    }
    // Instrumentation: every highlight advance is a measured word switch.
    // A jump of >1 slot means the rAF clock stepped over schedule entries —
    // the event the owner experiences as "dropped words", so it is counted.
    const rec = ADBG ? aDbgRec.current : null;
    if (rec) {
      if (rec.unmappedBoxes < 0) rec.unmappedBoxes = aUnmapped.current[aIdx.current] ?? 0;
      if (w > rec.lastW) {
        if (w > rec.lastW + 1) rec.droppedWords += w - rec.lastW - 1;
        const errMedia = mediaPos - (times[w] ?? mediaPos); // ≥0 = switch late vs schedule
        const rateNow = Math.max(0.1, aRateRef.current);
        rec.switches++;
        rec.switchErrMediaMs.push(Math.round(errMedia * 10) / 10);
        rec.switchErrWallMs.push(Math.round((errMedia / rateNow) * 10) / 10);
        rec.lastW = w;
      }
    }
    const el = hlRef.current;
    const mode = aHlMode.current;
    const boxIdx = w >= 0 && w < vis.length ? vis[w] : -1;
    const b = boxIdx >= 0 ? boxes[boxIdx] : undefined;
    if (el) {
      if (mode === "off" || !b) {
        el.style.opacity = "0";
      } else if (mode === "line") {
        const bi = bandOfBox.current[aIdx.current]?.[boxIdx] ?? -1;
        const band = bi >= 0 ? wordBands.current[aIdx.current]?.[bi] : undefined;
        if (band) {
          el.style.opacity = "1";
          el.style.left = `${band.x0}px`;
          el.style.top = `${band.y}px`;
          el.style.width = `${Math.max(2, band.x1 - band.x0)}px`;
          el.style.height = `${Math.max(2, band.y1 - band.y)}px`;
        } else {
          el.style.opacity = "0";
        }
      } else {
        el.style.opacity = "1";
        el.style.left = `${b.x}px`;
        el.style.top = `${b.y}px`;
        el.style.width = `${b.w}px`;
        el.style.height = `${b.h}px`;
      }
    }
    if (!using) {
      if (mediaPos >= sentDur.current) {
        aSentenceEnd("silent-clock");
        return;
      }
    } else if (mediaPos >= sentDur.current + 1500) {
      aSentenceEnd("grace"); // `ended` event lost — grace expired
      return;
    }
    aRaf.current = requestAnimationFrame(aTick);
  };

  const aSentenceEnd = (why: "ended" | "grace" | "silent-clock") => {
    if (aState.current !== "play") return; // reentry guard (ended + grace race)
    cancelAnimationFrame(aRaf.current);
    const a = aAudio.current;
    // Media position at the moment of ending — captured BEFORE handlers are
    // cleared, so the debug record's end drift compares like with like.
    const using = aUsingAudio.current && !!a && !a.error;
    const endPos = using
      ? a!.currentTime * 1000
      : aPosMedia.current + (performance.now() - aWall.current);
    if (a) {
      a.onended = null;
      a.onerror = null;
      a.onloadedmetadata = null;
      a.pause();
    }
    const s = assistSents.current[aIdx.current];
    const st = sessRef.current;
    st.aWords += s?.words ?? 0;
    st.aMs += performance.now() - aSentWall.current;
    if (ADBG && aDbgRec.current) {
      const rec = aDbgRec.current;
      rec.wallMs += performance.now() - aDbgSeg.current;
      rec.endReason = why;
      rec.endedAtMs = Math.round(endPos * 10) / 10;
      rec.endDriftMs =
        using && rec.durMs !== null
          ? Math.round((endPos - rec.durMs) * 10) / 10
          : aPacerSent.current
            ? Math.round((endPos - sentDur.current) * 10) / 10 // clock overshoot vs the lit span
            : null;
      aDbg.current?.records.push(rec);
      aDbgRec.current = null;
    }
    aHideHl();
    if (aPaceMode.current === "step") {
      // Step mode: the reader owns the clock — hold at the sentence boundary
      // until Space. Boundary waiting is not assist playing time (analytics
      // were finalized above), and the page never turns by itself.
      aState.current = "idle";
      aBoundary.current = "next";
      aHud(" · step — Space: next");
      return;
    }
    // No inserted breaths: sentences follow back-to-back; pacing lives in the
    // playback-rate clamp, and `eff` in the HUD reports what that actually yields.
    aStartSentence(aIdx.current + 1);
  };

  const aStartSentence = (i: number) => {
    const sents = assistSents.current;
    if (i >= sents.length) {
      aPageEnd();
      return;
    }
    aIdx.current = i;
    const s = sents[i];
    if (aPaceMode.current === "pacer") {
      // PACER — no voice: the shared highlight engine rides a silent clock.
      // The span is the measured duration when the batch has one, else words
      // at the silent default; the [ ] dial scales 0.5–2.0× — no audio, no
      // pitch constraints. Word onsets spread UNIFORMLY across the span:
      // there are no WordBoundary marks without a voice, and the uniform
      // schedule is the engine's honest fallback (the same math goSilent
      // uses). Missing audio files are NOT misses here (aMiss untouched):
      // the pacer is whole by design on a manifest-only book.
      const pr = clampAssistRate(aRateRef.current, true);
      const base = pacerBaseMs(s.words, s.durMs);
      aPacerBase.current = base;
      aPacerSent.current = true;
      aUsingAudio.current = false;
      aUsingMarks.current = false;
      aNatural.current = s.words / (base / 60_000);
      aRate.current = pr;
      sentDur.current = pacerSpanMs(base, pr);
      wordTimes.current = uniformTimes(s.words, sentDur.current);
      aVisIdx.current = Array.from({ length: s.words }, (_, k) => k);
      aPosMedia.current = 0;
      aWall.current = performance.now();
      if (ADBG) {
        if (!aDbg.current) aDbg.current = { records: [], startedAt: Date.now() };
        aDbgRec.current = {
          page: pageRef.current,
          idx: i,
          hash: s.hash,
          words: s.words,
          durMs: s.durMs,
          marksV: s.marksV ?? null,
          marksOk: false,
          mode: "silent",
          elementDurMs: null,
          durClash: false,
          hlMode: aHlMode.current,
          pace: "pacer",
          unmappedBoxes: -1,
          unvoicedTokens: 0,
          endReason: "cut",
          endedAtMs: null,
          endDriftMs: null,
          wallMs: 0,
          rate: pr,
          switches: 0,
          droppedWords: 0,
          switchErrMediaMs: [],
          switchErrWallMs: [],
          lastW: -1,
        };
        aDbgSeg.current = performance.now();
        window.__ASSIST_DEBUG__ = {
          records: aDbg.current.records,
          report: () => (aDbg.current ? adbReport(aDbg.current) : null),
          exportJSON: () => {
            if (aDbg.current) adbExport(aDbg.current);
          },
        };
      }
      aSentWall.current = performance.now();
      aState.current = "play";
      aHud();
      cancelAnimationFrame(aRaf.current);
      aRaf.current = requestAnimationFrame(aTick);
      return;
    }
    aPacerSent.current = false;
    // Defensive clamp: the dial persists across sessions and a pacer rate
    // (up to 2.0×) must never reach an audio element (voice window ≤1.25×).
    // The P-switch and A-start paths already clamp; this is the backstop.
    const rate = clampAssistRate(aRateRef.current, false);
    let dur = 0;
    let times: number[] = [];
    let usingAudio = false;
    // Marks authority: only marks stamped by the supported aligner version
    // drive the highlight. Refused marks (legacy/unproven cache) degrade to
    // uniform pacing at the TRUE measured duration — never to drifted marks —
    // and are counted on the HUD (`old-marks K`). Repair: --remarks.
    const marksOk = !!s.marks && s.marks.length === s.words && s.marksV === MARKS_SUPPORTED;
    let visIdx: number[] = [];
    if (s.have && s.durMs) {
      aNatural.current = s.words / (s.durMs / 60_000);
      dur = s.durMs;
      if (marksOk) {
        // Display schedule = SPOKEN tokens only. Zero-width marks (dashes,
        // ellipses — unspoken punctuation) never steal the highlight: the box
        // rests on the last spoken word until the next spoken onset (standard
        // read-along behavior). The old zero-width flash lit punctuation for
        // one inter-word gap — or never, when several silent tokens shared an
        // onset — which read as "words skipped".
        s.marks!.forEach((m, k) => {
          if (m[1] > m[0]) {
            visIdx.push(k);
            times.push(m[0]);
          }
        });
        if (!visIdx.length) {
          visIdx = Array.from({ length: s.words }, (_, k) => k);
          times = uniformTimes(s.words, dur);
        }
      } else {
        visIdx = Array.from({ length: s.words }, (_, k) => k);
        times = uniformTimes(s.words, dur);
        aOldMarks.current++;
      }
      usingAudio = true;
    }
    aUsingMarks.current = usingAudio && marksOk;
    const a = aAudio.current ?? (aAudio.current = new Audio());
    const goSilent = (why: "err" | "noaudio") => {
      // Mid-sentence degradation: STOP the element (no double pace), finish
      // the sentence on the target clock, count the reason for the HUD.
      a.onended = null;
      a.onerror = null;
      a.onloadedmetadata = null;
      a.pause();
      aUsingAudio.current = false;
      aUsingMarks.current = false;
      aMiss.current++;
      if (why === "err") aMissErr.current++;
      aPosMedia.current = 0;
      aWall.current = performance.now();
      // Same base math as the pacer (words @ silent default, 500-ms floor) —
      // one tested formula, no second copy.
      const silentDur = pacerBaseMs(s.words, null);
      sentDur.current = silentDur;
      wordTimes.current = uniformTimes(s.words, silentDur);
      aVisIdx.current = Array.from({ length: s.words }, (_, k) => k);
      aNatural.current = 0;
      aRate.current = 1;
      if (ADBG && aDbgRec.current) aDbgRec.current.mode = "silent";
      aHud();
    };
    if (ADBG) {
      if (!aDbg.current) aDbg.current = { records: [], startedAt: Date.now() };
      aDbgRec.current = {
        page: pageRef.current,
        idx: i,
        hash: s.hash,
        words: s.words,
        durMs: s.durMs,
        marksV: s.marksV ?? null,
        marksOk: usingAudio && marksOk,
        mode: usingAudio ? "audio" : "silent",
        elementDurMs: null,
        durClash: false,
        hlMode: aHlMode.current,
        pace: aPaceMode.current,
        // -1 = filled on the first rAF tick, once React has committed the box
        // rebuild for THIS page's sentences (reading aUnmapped here would
        // sample the previous page's build — proven stale in E2E).
        unmappedBoxes: -1,
        unvoicedTokens: usingAudio && marksOk ? s.words - visIdx.length : 0,
        endReason: "cut",
        endedAtMs: null,
        endDriftMs: null,
        wallMs: 0,
        rate,
        switches: 0,
        droppedWords: 0,
        switchErrMediaMs: [],
        switchErrWallMs: [],
        lastW: -1,
      };
      aDbgSeg.current = performance.now();
      window.__ASSIST_DEBUG__ = {
        records: aDbg.current.records,
        report: () => (aDbg.current ? adbReport(aDbg.current) : null),
        exportJSON: () => {
          if (aDbg.current) adbExport(aDbg.current);
        },
      };
    }
    if (!usingAudio) {
      goSilent("noaudio");
    } else {
      aRetry.current = 0;
      a.onloadedmetadata = () => {
        // Duration authority (re-derived from measurements 2026-09-25):
        // the batch durMs WINS — the spec parser is exact on edge-tts's CBR
        // files (6/6 live files within 0.0 ms of ffmpeg decode; selftest
        // pins the MPEG-2 24 kHz profile), it describes the same bytes being
        // served, and it exists before playback starts, so the grace window
        // can never race metadata. The element's own estimate is recorded
        // for the audit and acts as a runtime cross-check: a >max(250 ms,
        // 25%) disagreement means one measurement is stale or broken — the
        // element wins then (it is what will actually play) and the clash is
        // counted visibly (`dur-clash K`). This guard is what protects an
        // unrepaired halved-durMs cache from 2× uniform pacing and tail cuts.
        const elemMs =
          Number.isFinite(a.duration) && a.duration > 0 ? Math.round(a.duration * 1000) : null;
        if (ADBG && aDbgRec.current) aDbgRec.current.elementDurMs = elemMs;
        if (elemMs === null) return;
        const batch = sentDur.current;
        if (!batch) {
          sentDur.current = elemMs; // unmeasured entry — element fills the gap
        } else if (Math.abs(elemMs - batch) > Math.max(250, batch * 0.25)) {
          sentDur.current = elemMs;
          aDurClash.current++;
          if (ADBG && aDbgRec.current) aDbgRec.current.durClash = true;
          aNatural.current = s.words / (elemMs / 60_000);
          if (!aUsingMarks.current) wordTimes.current = uniformTimes(s.words, elemMs);
          aHud();
        }
      };
      a.onended = () => {
        if (aState.current === "play" && aUsingAudio.current) aSentenceEnd("ended");
      };
      a.onerror = () => {
        if (!aUsingAudio.current) return;
        if (aRetry.current++ < 1) {
          a.src = `/api/book-audio/${aSlug.current}/${s.hash}.mp3`;
          void a.play().catch(() => goSilent("err"));
        } else {
          goSilent("err");
        }
      };
      aRate.current = rate;
      wordTimes.current = times;
      aVisIdx.current = visIdx;
      sentDur.current = dur;
      aUsingAudio.current = true;
      aPosMedia.current = 0;
      aWall.current = performance.now();
      a.src = `/api/book-audio/${aSlug.current}/${s.hash}.mp3`;
      a.playbackRate = rate;
      void a.play().catch(() => {
        if (aRetry.current++ < 1) void a.play().catch(() => goSilent("err"));
        else goSilent("err");
      });
    }
    aSentWall.current = performance.now();
    aState.current = "play";
    aHud();
    cancelAnimationFrame(aRaf.current);
    aRaf.current = requestAnimationFrame(aTick);
  };

  const aPageEnd = () => {
    aState.current = "idle";
    aHideHl(); // page done — lights off for the reader's own pass
    const pace = aPaceMode.current;
    const atEnd = pageRef.current >= numPagesRef.current;
    if (pace !== "auto") {
      // Reader-led modes (page/step/pacer) HOLD at the page boundary — the
      // turn belongs to the reader, and in `page` mode the unassisted self
      // read of the page is the whole point of the hold. Space replays the
      // page from sentence 0 in the active mode.
      aBoundary.current = "pageend";
      aHud(
        atEnd
          ? " · book end"
          : pace === "page"
            ? " · voice done — read the page · Space: replay · →: next"
            : pace === "pacer"
              ? " · page paced — Space: replay · →: next"
              : " · step — page end · Space: replay · →: turn",
      );
      return;
    }
    const name = bookRef.current;
    if (name && !atEnd) {
      go(1); // the render effect refetches assist metadata and resumes
    } else {
      aStopEngine(true);
      setAssistHud("assist: book end — A restarts");
    }
  };

  const aPause = (why: "" | "popup" | "break" | "hidden") => {
    if (aState.current !== "play") return;
    cancelAnimationFrame(aRaf.current);
    const now = performance.now();
    const a = aAudio.current;
    if (aUsingAudio.current && a) a.pause();
    else aPosMedia.current += now - aWall.current;
    if (ADBG && aDbgRec.current) aDbgRec.current.wallMs += now - aDbgSeg.current;
    aPauseWall.current = now; // the resume shifts aSentWall by the paused span
    aState.current = "pause";
    aAutoPause.current = why;
    aHideHl(); // eyes-off contract: no lit band while the assist is held
    aHud(" · paused");
  };

  const aResume = () => {
    if (aState.current !== "pause") return;
    const now = performance.now();
    // Assist minutes must exclude pauses (popup/break/tab-hidden) — shift the
    // sentence-start anchor forward by exactly the paused span so the flush's
    // `performance.now() - aSentWall` only ever accumulates playing time.
    aSentWall.current += now - aPauseWall.current;
    if (ADBG && aDbgRec.current) aDbgSeg.current = now;
    aAutoPause.current = "";
    aWall.current = now;
    aState.current = "play";
    const a = aAudio.current;
    if (aUsingAudio.current && a) void a.play().catch(() => {});
    aRaf.current = requestAnimationFrame(aTick);
    aHud();
  };

  /** P → pacer while a VOICE sentence is mid-flight: silence lands at once
   * (switching to pacer is a request for the voice to stop NOW), position-
   * preserving via the shared fold: the elapsed FRACTION of the spoken (or
   * silent-fallback) sentence becomes the same fraction of the lit span — the
   * reader's place in the sentence never jumps. A paused sentence converts
   * without advancing; aResume restarts the (now silent) clock. */
  const cutToPacer = () => {
    const a = aAudio.current;
    const s = assistSents.current[aIdx.current];
    if (!s || aPacerSent.current) return;
    const paused = aState.current !== "play";
    cancelAnimationFrame(aRaf.current);
    let raw: number; // position in OLD-span units (audio: media ms · fallback: wall ms)
    if (aUsingAudio.current && a && !a.error) {
      raw = a.currentTime * 1000;
      a.onended = null;
      a.onerror = null;
      a.onloadedmetadata = null;
      a.pause();
    } else {
      raw = paused ? aPosMedia.current : aPosMedia.current + (performance.now() - aWall.current);
    }
    const pr = clampAssistRate(aRateRef.current, true);
    const base = pacerBaseMs(s.words, s.durMs);
    const folded = pacerFold(raw, sentDur.current, base, pr);
    aPacerBase.current = base;
    aPacerSent.current = true;
    aUsingAudio.current = false;
    aUsingMarks.current = false;
    aNatural.current = s.words / (base / 60_000);
    aRate.current = pr;
    sentDur.current = folded.spanMs;
    // The uniform schedule rebuilds on the folded span — onsets scale linearly
    // with it, so the lit word index carries over exactly (no jump).
    wordTimes.current = uniformTimes(s.words, folded.spanMs);
    aVisIdx.current = Array.from({ length: s.words }, (_, k) => k);
    aPosMedia.current = folded.posMs;
    aWall.current = performance.now();
    if (ADBG && aDbgRec.current) aDbgRec.current.mode = "silent";
    aHud(paused ? " · paused" : "");
    if (paused) return;
    aState.current = "play";
    aRaf.current = requestAnimationFrame(aTick);
  };

  /** Empty/unextracted page under assist: continuous SKIPS forward (its
   * contract is an uninterrupted read-along), reader-led modes HOLD for a
   * manual turn. Assist itself is never killed here — one blank page used to
   * end the session for the whole book. */
  const aEmptyPage = () => {
    aState.current = "idle";
    aHideHl();
    const atEnd = pageRef.current >= numPagesRef.current;
    if (aPaceMode.current === "auto") {
      if (!atEnd) {
        go(1); // the render effect refetches and resumes on the next page
        return;
      }
      aStopEngine(true);
      setAssistHud("assist: book end — A restarts");
      return;
    }
    aBoundary.current = "pageend";
    aHud(atEnd ? " · book end" : " · empty page — → to turn");
  };

  /** A — toggle voice assist for the open book (page 1 of what's prepared). */
  const toggleAssist = useCallback(async () => {
    if (assistRef.current) {
      aStopEngine(true);
      setAssist(false);
      return;
    }
    const name = bookRef.current;
    if (!name) return;
    const got = await fetchAssist(name, pageRef.current);
    if (!got) {
      // Manifest missing/unreadable — no assist of ANY kind (the pacer needs
      // at least the extracted text; the voice modes also need the batch).
      setAssistHud(
        "no assist for this book — tools/extract_book_text.mjs (manifest → pacer) + tools/book_audio.py (voice)",
      );
      return;
    }
    aSlug.current = got.slug;
    assistSents.current = got.sentences;
    aFurniture.current = new Set(got.furniture);
    setAVer((v) => v + 1);
    aIdx.current = 0;
    aMiss.current = 0;
    aMissErr.current = 0;
    aOldMarks.current = 0;
    aDurClash.current = 0;
    aHlMode.current = hlStored();
    aPaceMode.current = paceStored();
    // Clamp the persisted dial into the active mode's window (a pacer rate
    // can sit outside the voice window and must never reach an audio element).
    const r0 = clampAssistRate(aRateRef.current, aPaceMode.current === "pacer");
    if (r0 !== aRateRef.current) {
      aRateRef.current = r0;
      setARateCtl(r0);
    }
    if (ADBG) {
      // Fresh store per assist session → each exported JSON is one clean run.
      aDbg.current = { records: [], startedAt: Date.now() };
    }
    setAssist(true);
    if (!got.sentences.length) {
      aEmptyPage(); // continuous skips forward; reader-led modes hold
      return;
    }
    if (aPaceMode.current === "step") {
      // Step mode starts held: the reader opens the page silently; Space
      // brings in the voice one sentence at a time.
      aIdx.current = -1;
      aBoundary.current = "start";
      aState.current = "idle";
      aHud(" · step — Space: start");
    } else {
      // continuous chains to the book end · page/pacer run THIS page and
      // then hold at the page boundary (the reader owns the turn).
      aStartSentence(0);
    }
  }, [aStopEngine, fetchAssist]);

  const closeBook = useCallback(() => {
    aStopEngine(true);
    setAssist(false);
    flushLog(); // final interval — the shelf refetches its summary right after
    const name = bookRef.current;
    if (name) savePage(name, pageRef.current, true); // immediate on close
    pdfRef.current?.destroy();
    pdfRef.current = null;
    clearSel();
    rOnBreak.current = false;
    setBook(null);
  }, [savePage, flushLog, clearSel, aStopEngine]);

  const go = useCallback((d: number) => {
    const n = Math.min(Math.max(pageRef.current + d, 1), numPagesRef.current);
    if (n !== pageRef.current) {
      pageRef.current = n;
      setPage(n);
    }
  }, []);

  // One window-capture key listener: fires before any extension/document-level
  // interceptor can swallow the event. (The old second path — the viewer root's
  // onKeyDown — was redundant: capture on window always wins.)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (!bookRef.current) return;
      if (selRef.current) {
        // 1 quick-marks the word as learning; every other key just closes.
        if (e.code === "Digit1" && wordShape(selRef.current.text)) {
          e.preventDefault();
          e.stopPropagation();
          quickMark();
          return;
        }
        clearSel();
        return;
      }
      // Match BOTH e.key (top-row arrows AND numpad arrows with NumLock off)
      // and numpad codes (pygame parity — works with NumLock on or off).
      const k = e.key;
      const c = e.code;
      if (c === "KeyA" && !rOnBreak.current) {
        e.preventDefault();
        e.stopPropagation();
        void toggleAssist();
        return;
      }
      if (assistRef.current && c === "Space") {
        e.preventDefault();
        e.stopPropagation();
        // Step-mode boundary: Space is "speak the next sentence" (or the
        // first one — aIdx is −1 at a page start).
        if (aBoundary.current === "start" || aBoundary.current === "next") {
          aBoundary.current = "";
          aStartSentence(aIdx.current + 1);
          return;
        }
        // Page-end hold (page/step/pacer): Space replays the page from its
        // first sentence in the ACTIVE mode — re-hear the model read (page),
        // restart the step-through (step), or re-run the silent clock (pacer).
        if (aBoundary.current === "pageend") {
          aBoundary.current = "";
          aIdx.current = -1;
          aStartSentence(0);
          return;
        }
        if (aState.current === "pause") aResume();
        else aPause("");
        return;
      }
      if (assistRef.current && (c === "BracketLeft" || c === "BracketRight")) {
        e.preventDefault();
        e.stopPropagation();
        const paced = aPaceMode.current === "pacer";
        const step = paced ? PACER_RATE_STEP : VOICE_RATE_STEP;
        const next =
          Math.round(
            clampAssistRate(
              aRateRef.current + (c === "BracketRight" ? step : -step),
              paced,
            ) * 100,
          ) / 100;
        setARateCtl(next);
        aRateRef.current = next;
        try {
          // The dial is the reader's explicit choice — it survives reloads
          // (and wins over the config seed; see the shelf fetch).
          window.localStorage.setItem("assistRate", String(next));
        } catch {
          /* private mode — session-only */
        }
        aRate.current = next;
        if (aState.current === "play") {
          if (aPacerSent.current) {
            // Live re-pace: the elapsed FRACTION is preserved onto the new
            // span (shared fold math) — the highlight never jumps. The uniform
            // schedule rescales with the span, so the lit word is preserved.
            const now = performance.now();
            const pos = aPosMedia.current + (now - aWall.current);
            const folded = pacerFold(pos, sentDur.current, aPacerBase.current, next);
            sentDur.current = folded.spanMs;
            const sNow = assistSents.current[aIdx.current];
            if (sNow) wordTimes.current = uniformTimes(sNow.words, folded.spanMs);
            aPosMedia.current = folded.posMs;
            aWall.current = now;
          } else if (aUsingAudio.current && aAudio.current) {
            aAudio.current.playbackRate = next; // live, mid-sentence
          }
        }
        aHud();
        return;
      }
      if (assistRef.current && c === "KeyH") {
        // H cycles the highlight mode: line → word → off → line (persisted).
        // One highlight language in EVERY pace mode — the pacer rides the same
        // band/boxes on its silent clock. Reading stance first: `line` anchors
        // position without forcing the saccade-tracking that makes
        // word-karaoke feel like listening.
        e.preventDefault();
        e.stopPropagation();
        const next = HL_CYCLE[(HL_CYCLE.indexOf(aHlMode.current) + 1) % HL_CYCLE.length];
        aHlMode.current = next;
        try {
          window.localStorage.setItem("assistHl", next);
        } catch {
          /* private mode — session-only */
        }
        aHud();
        return;
      }
      if (assistRef.current && c === "KeyP") {
        // P cycles pace ownership: continuous → page → step → pacer.
        // Switch semantics (predictable, and the HUD always names the mode):
        //  · → pacer while a voice sentence is in flight: silence lands at
        //    once, position-preserving (cutToPacer) — switching to pacer IS
        //    a request for the voice to stop now
        //  · → continuous while held at a boundary: releases the hold (a
        //    page-end hold turns the page; a sentence hold chains on)
        //  · → page/pacer while held mid-page: resumes at once (the model
        //    read / the silent clock starts from the held sentence)
        //  · every other switch mid-sentence: takes effect at the sentence
        //    boundary — the voice finishes what it started, and only the
        //    CHAINING decision is re-read at the end (aSentenceEnd/aPageEnd)
        e.preventDefault();
        e.stopPropagation();
        const nextPace = PACE_CYCLE[(PACE_CYCLE.indexOf(aPaceMode.current) + 1) % PACE_CYCLE.length];
        aPaceMode.current = nextPace;
        try {
          window.localStorage.setItem("assistPace", nextPace);
        } catch {
          /* private mode — session-only */
        }
        if (nextPace !== "pacer") {
          // The voice may speak again — pull the dial back into its window
          // (a persisted pacer rate of up to 2.0× must never reach audio).
          const clamped = clampAssistRate(aRateRef.current, false);
          if (clamped !== aRateRef.current) {
            aRateRef.current = clamped;
            aRate.current = clamped;
            setARateCtl(clamped);
            if (aState.current === "play" && aUsingAudio.current && aAudio.current) {
              aAudio.current.playbackRate = clamped;
            }
          }
        }
        if (nextPace === "pacer" && !aPacerSent.current && aState.current !== "idle") {
          cutToPacer(); // handles play AND pause (a paused cut converts silently)
          return;
        }
        const held = aBoundary.current;
        if (held === "pageend") {
          if (nextPace === "auto") {
            // continuous: release the hold — turn (or end the book) at once.
            aBoundary.current = "";
            if (pageRef.current < numPagesRef.current) go(1);
            else setAssistHud("assist: book end — A restarts");
          } else aHud(); // page/step/pacer stay held; the base HUD names the mode
        } else if (held) {
          // start/next holds: step stays held (Space semantics unchanged);
          // page/pacer/continuous resume at once from the held sentence.
          if (nextPace !== "step") {
            aBoundary.current = "";
            aStartSentence(aIdx.current + 1);
          } else aHud();
        } else aHud(); // mid-sentence or idle: effective at the next boundary
        return;
      }
      if (c === "KeyT" || k === "t" || k === "T") {
        e.stopPropagation();
        setShowTime((v) => !v);
        return;
      }
      let d = 0;
      if (k === "ArrowRight" || c === "Numpad6") d = 1;
      else if (k === "ArrowLeft" || c === "Numpad4") d = -1;
      else if (k === "Escape") {
        e.stopPropagation();
        closeBook();
        return;
      }
      if (!d) return;
      if (rOnBreak.current) {
        rOnBreak.current = false;
        rSession.current = Date.now();
      }
      e.preventDefault();
      e.stopPropagation();
      go(d);
    };
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  }, [go, closeBook]);

  // Shelf keys: Esc = review → panel → menu (one press per step) · W = words panel ·
  // R = review due cards · card keys: Space/Enter reveal, G/X grade.
  useEffect(() => {
    if (book) return;
    const onKey = (e: KeyboardEvent) => {
      // Never hijack keys while typing in the shelf's search box.
      if ((e.target as HTMLElement | null)?.tagName === "INPUT") return;
      if (review) {
        if (e.key === "Escape") setReview(null);
        else if (e.code === "Space" || e.code === "Enter") {
          e.preventDefault();
          revealReview();
        } else if (e.code === "KeyG") gradeReview("good");
        else if (e.code === "KeyX") gradeReview("again");
        return;
      }
      if (e.key === "Escape") {
        if (showWords) setShowWords(false);
        else router.push("/");
      } else if (e.code === "KeyW") {
        setShowWords(!showWords);
        if (!showWords) loadVocab();
      } else if (e.code === "KeyR") openReview();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, router, showWords, review, vocab]);

  /** Paint page `p` into the canvas + rebuild the text layer, fitted to the
   * CURRENT viewport. Two crispness rules, both learned the hard way:
   *  · the backing store is rendered at the LIVE devicePixelRatio — browser
   *    zoom (Chrome Ctrl±) changes dpr, so a bitmap rendered at the old dpr
   *    gets resampled and the text goes blurry;
   *  · the CSS size is the EXACT fractional viewport size — flooring it makes
   *    the browser resample even at 100% zoom (a permanent faint softness).
   * A pixel budget caps extreme dpr × page sizes (blank-canvas protection).
   * Returns the spans laid down, or null when cancelled/closed mid-flight.
   * Shared by the page-turn effect and the zoom repaint hook — a repaint is
   * geometry-only: no stats, no assist restart, no page-memory write. */
  const paintPage = useCallback(
    async (p: number, token: { cancelled: boolean }): Promise<LayerSpan[] | null> => {
      const doc = pdfRef.current;
      if (!doc) return null;
      const pg = await doc.getPage(p);
      if (token.cancelled || pdfRef.current !== doc) return null;
      const base = pg.getViewport({ scale: 1 });
      // Page budget: the viewport minus the .screen padding (24×2) and the
      // fixed bottom line (page number · HUD · ? corner ≈ 28px). All chrome
      // is out-of-flow overlays now (clean-top design), so there is nothing
      // left to measure — and the page must END above the bottom line:
      // gray-on-white page numbers would be unreadable over the sheet.
      const scale = Math.min(
        (window.innerWidth - 36) / base.width,
        (window.innerHeight - 76) / base.height,
      );
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const vpCss = pg.getViewport({ scale });
      const MAX_CANVAS_PX = 40e6;
      let dpr = Math.min(window.devicePixelRatio || 1, 3);
      const cssArea = vpCss.width * vpCss.height;
      if (cssArea * dpr * dpr > MAX_CANVAS_PX) {
        dpr = Math.max(1, Math.sqrt(MAX_CANVAS_PX / cssArea));
      }
      canvas.width = Math.round(vpCss.width * dpr);
      canvas.height = Math.round(vpCss.height * dpr);
      canvas.style.width = `${vpCss.width}px`;
      canvas.style.height = `${vpCss.height}px`;
      renderRef.current?.cancel();
      renderRef.current = pg.render({
        canvas,
        viewport: pg.getViewport({ scale: scale * dpr }),
      });
      // Warm pdf.js's page-object cache for the neighbours → snappier turns.
      const n = numPagesRef.current;
      if (p < n) void doc.getPage(p + 1).catch(() => {});
      if (p > 1) void doc.getPage(p - 1).catch(() => {});
      await renderRef.current.promise.catch(() => {});
      if (token.cancelled || pdfRef.current !== doc) return null;
      const tc = await pg.getTextContent();
      if (token.cancelled || pdfRef.current !== doc) return null;
      setCssSize({ w: vpCss.width, h: vpCss.height });
      const spans = (tc.items as TextItemLike[])
        .filter((i) => i.str.trim())
        .map((i) => {
          const [x, y] = vpCss.convertToViewportPoint(i.transform[4], i.transform[5]);
          const fs = (i.height || i.transform[3]) * scale;
          return { str: i.str, x, y: y - fs, fs, w: (i.width || 0) * scale };
        });
      setLayer(spans);
      return spans;
    },
    [],
  );

  // Render current page, fit to viewport.
  useEffect(() => {
    if (!book || !pdfRef.current) return;
    const token = { cancelled: false };
    setSel(null);
    speechSynthesis.cancel(); // page turned → any read-out stops
    if (assistRef.current) aStopEngine(false); // resume below once metadata lands
    (async () => {
      try {
        const spans = await paintPage(page, token);
        if (token.cancelled || !spans) return;
        // Session stats: count this page visit against the coverage/mining
        // accumulators (revisits recount — coverage is a labeled estimate).
        const st = sessRef.current;
        const vocabNow = vocabRef.current;
        for (const sp of spans) {
          for (const t of tokenize(sp.str)) {
            st.words++;
            if (vocabNow[t] || st.marked.has(t)) st.covered++;
            else st.newSeenSet.add(t);
          }
        }
        st.pages++;
        if (assistRef.current && !token.cancelled) {
          const got = await fetchAssist(book, page);
          if (token.cancelled) return;
          if (!got) {
            // Manifest gone/unreadable mid-session — the only path that kills
            // assist (a merely EMPTY page holds or skips; see aEmptyPage).
            setAssist(false);
            aStopEngine(true);
          } else {
            aSlug.current = got.slug;
            assistSents.current = got.sentences;
            aFurniture.current = new Set(got.furniture);
            setAVer((v) => v + 1);
            if (!got.sentences.length) {
              aEmptyPage(); // continuous skips forward; reader-led modes hold
            } else if (aPaceMode.current === "step") {
              aIdx.current = -1;
              aBoundary.current = "start";
              aState.current = "idle";
              aHud(" · step — Space: start");
            } else {
              // Arriving on a page starts it: continuous chains onward,
              // page reads the page aloud then holds, pacer lights it silently.
              aIdx.current = 0;
              aStartSentence(0);
            }
          }
        }
        if (!token.cancelled) savePage(book, page);
      } catch (err) {
        if (!token.cancelled) {
          console.error("[read] render page", page, err);
          setError(`page ${page}: ${(err as Error).message}`);
        }
      }
    })();
    return () => {
      token.cancelled = true;
    };
  }, [book, page, savePage, paintPage]);

  // Browser zoom (Ctrl±) and monitor-DPI moves change the CSS viewport and/or
  // devicePixelRatio with NO React state change — without this hook the canvas
  // keeps its stale bitmap and Chrome resamples it (the blurry-PDF bug). The
  // repaint is geometry-only and assist-safe: the engine keeps playing, the
  // highlight boxes rebuild off the fresh layer (the rAF tick reads the rebuilt
  // arrays on its next frame), and no stats/page-memory writes repeat.
  useEffect(() => {
    if (!book) return;
    const token = { cancelled: false };
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last = `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`;
    const repaint = () => {
      const now = `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`;
      if (now === last || !pdfRef.current) return; // no-op resizes (scrollbars etc.)
      last = now;
      void paintPage(pageRef.current, token).catch(() => {});
    };
    const onResize = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(repaint, 180); // zoom fires a storm of events; paint once
    };
    window.addEventListener("resize", onResize);
    // devicePixelRatio can change WITHOUT a resize (window dragged to a
    // different-DPI monitor): re-arm a resolution query whenever it fires.
    let mq: MediaQueryList | null = null;
    const armDpr = () => {
      mq?.removeEventListener("change", onDpr);
      mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      mq.addEventListener("change", onDpr);
    };
    const onDpr = () => {
      onResize();
      armDpr();
    };
    armDpr();
    return () => {
      token.cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("resize", onResize);
      mq?.removeEventListener("change", onDpr);
    };
  }, [book, paintPage]);

  useEffect(
    () => () => {
      aStopEngine(true);
      pdfRef.current?.destroy();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  if (!book) {
    const q = query.trim().toLowerCase();
    const shown = (books ?? []).filter((b) => b.toLowerCase().includes(q));
    const now = Date.now();
    const entries = Object.entries(vocab);
    const due = entries.filter(([, r]) => isDue(r, now));
    const learning = entries.filter(([, r]) => r.st === 1 && !isDue(r, now));
    // Earliest due moment among the waiting cards — puts the scheduler on the
    // section header so "LEARNING n" never reads as a stuck queue.
    const learningNext = learning.length
      ? Math.min(
          ...learning.map(
            ([, r]) => r.last + REVIEW_INTERVAL_DAYS[Math.min(r.box, REVIEW_INTERVAL_DAYS.length - 1)] * 86_400_000,
          ),
        ) - now
      : null;
    const known = entries.filter(([, r]) => r.st === 2);
    const head = (t: string) => <div style={{ fontSize: 11, letterSpacing: 2, color: GRAY, marginTop: 10 }}>{t}</div>;
    const row = ([w, r]: [string, VocabRecord]) => (
      <div key={w} className="words-row">
        <button className="sf-btn sf-btn-outline sf-nav" title="remove" onClick={() => removeWord(w)}>×</button>
        <span>
          <b>{w}</b>
          {r.mean ? ` — ${r.mean}` : ""}{" "}
          <i style={{ color: "#777" }}>
            {r.ctx ? `“${r.ctx.length > 60 ? r.ctx.slice(0, 60) + "…" : r.ctx}” · ` : ""}
            {r.book ? `${r.book.replace(/\.pdf$/i, "").slice(0, 24)}${r.page ? ` p.${r.page}` : ""}` : ""}
          </i>
        </span>
      </div>
    );
    return (
      <main className="screen">
        <div style={{ display: "flex", width: "92vw", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <h1 style={{ fontSize: 40, letterSpacing: 6, margin: 0 }}>READ</h1>
          <input
            className="book-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="search titles…"
            aria-label="Search books"
          />
        </div>
        {error && <p style={{ fontWeight: 600, fontSize: 13 }}>! {error}</p>}
        <div className="book-grid">
          {shown.map((b) => {
            const cov = rSummary?.books[b]?.coverage ?? 0;
            const m = meta[b];
            const fresh = freshCovers[b];
            const src = fresh ?? (m ? `/api/covers/${encodeURIComponent(b)}?v=${m.mtimeMs}-${m.size}` : null);
            return (
              <button key={b} className="book-tile" onClick={() => open(b)}>
                <span className="book-cover">
                  <span className="book-ph">{b.replace(/\.pdf$/i, "").charAt(0) || "?"}</span>
                  {src && (fresh || !noCover[b]) && (
                    <img
                      src={src}
                      alt=""
                      onError={() => {
                        if (!freshCovers[b]) onCoverMiss(b);
                      }}
                    />
                  )}
                </span>
                <span className="book-title">
                  {b.replace(/\.pdf$/i, "")}
                  {savedPages.current[b] ? ` · p.${savedPages.current[b]}` : ""}
                  {cov ? ` · ${cov}%${cov >= COVERAGE_TARGET_PCT ? " ✓" : ""}` : ""}
                </span>
              </button>
            );
          })}
          {books && books.length === 0 && (
            <p style={{ color: "#999", fontSize: 14 }}>
              No PDFs found — put books in <code>$STORE_PATH/books/</code>.
            </p>
          )}
          {books && books.length > 0 && shown.length === 0 && (
            <p style={{ color: "#999", fontSize: 14 }}>no matches for “{query.trim()}”</p>
          )}
        </div>
        {showWords && (
          <div className="words-panel">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <h2 style={{ fontSize: 18, letterSpacing: 3, margin: 0 }}>WORDS</h2>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  className="sf-btn sf-btn-outline sf-nav"
                  title={due.length ? "review due cards (R)" : "nothing due yet — cards come due on the Leitner schedule (R)"}
                  onClick={() => beginReview(vocab)}
                >
                  review{due.length ? ` ${due.length}` : ""}
                </button>
                <button className="sf-btn sf-btn-outline sf-nav" onClick={() => setShowWords(false)}>×</button>
              </div>
            </div>
            {reviewNote && <div style={{ fontSize: 12, color: GRAY }}>{reviewNote}</div>}
            {review ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "10px 0" }}>
                <div style={{ fontSize: 15, lineHeight: 1.6 }}>
                  {review.revealed ? (
                    <>
                      <b>{review.word}</b>
                      {review.rec.mean ?? review.mean ? ` — ${review.rec.mean ?? review.mean}` : " — (no stored meaning)"}
                      {review.rec.ctx && <div style={{ color: "#999", fontStyle: "italic", marginTop: 6 }}>{review.rec.ctx}</div>}
                    </>
                  ) : review.rec.ctx ? (
                    blanked(review.rec.ctx, review.word)
                  ) : (
                    <b style={{ fontSize: 20 }}>{review.word}</b>
                  )}
                </div>
                <div style={{ fontSize: 12, color: GRAY }}>
                  {review.revealed ? "G good · X again · Esc list" : "Space reveal · Esc list"}
                </div>
              </div>
            ) : (
              <>
                {entries.length === 0 && (
                  <p style={{ color: "#999", fontSize: 13 }}>
                    nothing saved — select a word while reading: ★ saves a card (meaning + sentence),
                    key 1 quick-marks learning
                  </p>
                )}
                {due.length > 0 && <>{head(`DUE ${due.length}`)}{due.map(row)}</>}
                {learning.length > 0 && (
                  <>
                    {head(
                      `LEARNING ${learning.length}` +
                        (learningNext !== null && learningNext > 0 ? ` · first due in ${eta(learningNext)}` : ""),
                    )}
                    {learning.map(row)}
                  </>
                )}
                {known.length > 0 && <>{head(`KNOWN ${known.length}`)}{known.map(row)}</>}
              </>
            )}
          </div>
        )}
        {/* Preview of the in-book card: keys + the four assist pace modes +
            the HUD glossary — before a book is ever opened. hotkeys=false:
            the shelf's own mount below owns ? / F1 on this screen. */}
        <KeyHelp screen="read-reader" label="reader keys & assist modes" hotkeys={false} />
        <KeyHint />
        <a href="/" className="menu-link">← menu</a>
        <KeyHelp screen="read-shelf" />
      </main>
    );
  }


  return (
    <main className="screen">
      <div style={{ position: "relative" }}>
        <canvas ref={canvasRef} style={{ display: "block", boxShadow: "0 0 0 1px #ffffff22" }} />
        <div ref={layerRef} className="text-layer" style={{ width: cssSize.w, height: cssSize.h }} onMouseUp={onSel}>
          {layer.map((t, i) => (
            <span key={i} style={{ left: t.x, top: t.y, fontSize: t.fs }}>
              {t.str}
            </span>
          ))}
        </div>
        <div ref={hlRef} className="assist-hl" style={{ opacity: 0 }} />
      </div>
      {/* Clean-top design: the ONLY chrome is this out-of-flow bottom line —
          page number centered, assist HUD left, ? corner right (the house
          pattern every other screen uses). Paging/close are keys-only
          (←/→ · Esc); the ? card says so. */}
      <div className="reader-pageno">
        {page} / {numPages}
      </div>
      {showTime && !rOnBreak.current && (
        // right: 56 keeps the big clock clear of the fixed ? corner button
        <div className="drill-br" style={{ fontSize: CLOCK_FONT_PX, color: GRAY, right: 56 }}>
          <div>{mmss(Date.now() - rSession.current)}</div>
          <div>{hhmmss(Date.now() - rOpenAt.current)}</div>
          <div>{clock()}</div>
        </div>
      )}
      {rOnBreak.current && (
        <div className="drill" style={{ cursor: "none", zIndex: 30 }}>
          <BreakRing
            remaining={Math.max(0, rCfg.current.breakMinutes * 60_000 - (Date.now() - rBreak.current))}
            total={rCfg.current.breakMinutes * 60_000}
            fontSize={96}
          />
          {showTime && (
            <div className="drill-br" style={{ fontSize: CLOCK_FONT_PX, color: GRAY, right: 56 }}>
              <div>{hhmmss(Date.now() - rOpenAt.current)}</div>
              <div>{clock()}</div>
            </div>
          )}
          {/* The overlay covers the reader bar (and its ? button) — the hint
              keeps the hotkey discoverable on the eyes-off screen too. */}
          <KeyHint style={{ position: "absolute", bottom: 20, left: 0, right: 0, margin: 0 }} />
        </div>
      )}
      {error && <div style={{ color: "#ffffff", fontSize: 13, fontWeight: 600 }}>! {error}</div>}
      {assistHud && <div className="assist-hud">{assistHud}</div>}
      {sel && (
        <div className="popup" style={{ left: sel.x, top: sel.y }}>
          <div className="popup-text">{sel.text}</div>
          {isWord && meanAsked && (
            <div className="popup-mean">
              {mean ?? (meanErr ? `(no meaning — ${meanErr})` : "…")}
              {meanErr && (
                <button
                  onClick={() => fetchMean(sel.text)}
                  title="retry lookup"
                  style={{
                    background: "none",
                    border: "none",
                    color: "#888",
                    textDecoration: "underline",
                    cursor: "pointer",
                    font: "inherit",
                    padding: 0,
                    marginLeft: 6,
                  }}
                >
                  retry
                </button>
              )}
            </div>
          )}
          <div className="popup-row">
            <button onClick={() => speak(sel.text)} title="read out loud">🔊</button>
            {isWord && (
              <button onClick={saveWord} title="save card — learning + sentence context">
                {saved ? "✓" : "★"}
              </button>
            )}
            <button onClick={clearSel} title="close">
              ×
            </button>
          </div>
        </div>
      )}
      {/* The ? corner button, bottom-right — same placement as every other
          screen (menu/shelf/drill/talk startups). z-40 keeps it above the
          break overlay; the clocks offset left of it (right: 56). */}
      <KeyHelp screen="read-reader" />
    </main>
  );
}
