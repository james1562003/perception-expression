"use client";

/**
 * DRILL — 1:1 web port of the legacy pygame vocal_trainer, running the
 * learner's plan (owner-fixed, see lib/shared/plan.ts):
 *
 *   N = live master line count (re-read on every mount and after every Del)
 *   d = day of cycle (Mon=1 … Sat=6), Sunday = recovery
 *   L = 7 − d loops over K = floor(N / L) lines — a cumulative prefix from rank 0
 *
 * so every day is one full pass of the deck in plays, the frequency-ordered head
 * collects up to 6 passes/week and the tail 1, and the schedule re-flows itself
 * whenever the deck shrinks. Nothing here hardcodes a list size.
 *
 * Parity kept: sentence centered on black · MP3 per sentence (same filename rule) ·
 * auto-advance after delaySecondsPerWord×words · missing MP3 skips ·
 * Space pause · ←/→ prev/next (inside today's slice) · R replay · P counter ·
 * T clocks · Delete removes the sentence from the deck (store MP3 kept) ·
 * 66min session → 6min break ring →
 * auto-resume · ESC steps back (exit fullscreen → this start screen → menu) ·
 * progress saved per change.
 * Browser-forced deviations: session starts on a click (autoplay policy).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BreakRing } from "@/components/break-ring";
import { KeyHelp, KeyHint } from "@/components/KeyHelp";
import { clock, hhmmss, mmss } from "@/lib/shared/time";
import { fmtHms, type DayPlan, type WeekPlan } from "@/lib/shared/plan";
import {
  BREAK_MINUTES,
  CLOCK_FONT_PX,
  DELAY_SECONDS_PER_WORD,
  FONT_SIZE,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  SESSION_MINUTES,
} from "@/lib/shared/defaults";
import type { CorpusSentence, DrillConfigShape } from "@/lib/shared/types";

interface Cursor {
  date?: string;
  loop?: number;
  pos?: number;
  index?: number;
  dayComplete?: boolean;
}
interface PlannerStatus {
  present: boolean;
  matches: boolean;
  reason?: string;
}
/** DELETE /api/corpus answer: the deck's new N, today's re-flowed slice, cursor. */
interface DeleteResult {
  count?: number;
  plan?: DayPlan;
  cursor?: Cursor;
}

const GRAY = "#969696";
/** Frame-loop cadence (the py trainer redrew at 30 fps; 10 Hz is plenty here). */
const TICK_MS = 100;
/** pygame safe_word(): slashes → dashes, then + ".mp3". */
const audioUrl = (text: string) =>
  `/api/audio/${encodeURIComponent(text.replace(/\//g, "-").replace(/\\/g, "-") + ".mp3")}`;
const nf = (n: number) => n.toLocaleString("en-US");

export default function DrillPage() {
  const router = useRouter();
  const [phase, setPhase] = useState<"loading" | "intro" | "run" | "recovery" | "done">("loading");
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0); // 10fps render clock (pygame redrew at 30fps)
  const rerender = useCallback(() => setTick((t) => t + 1), []);

  const sentences = useRef<CorpusSentence[]>([]); // today's K-line slice only
  const cfg = useRef<DrillConfigShape>({
    delaySecondsPerWord: DELAY_SECONDS_PER_WORD,
    sessionMinutes: SESSION_MINUTES,
    breakMinutes: BREAK_MINUTES,
    fontSize: FONT_SIZE,
  });
  const plan = useRef<DayPlan | null>(null);
  const week = useRef<WeekPlan | null>(null);
  const planner = useRef<PlannerStatus | null>(null);
  const liveN = useRef(0);
  const loop = useRef(0);
  const pos = useRef(0);
  const dayDone = useRef(false);
  const paused = useRef(false);
  const audioEnded = useRef(false);
  const finishedAt = useRef<number | null>(null);
  const sessionStart = useRef(0);
  const breakStart = useRef(0);
  const appStart = useRef(0);
  const onBreak = useRef(false);
  const quitting = useRef(false); // debounces repeat Esc presses until the phase change commits
  const showProgress = useRef(false);
  const showTime = useRef(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const skips = useRef(0); // sentences advanced past because their MP3 errored/was missing
  const lastSkip = useRef<string | null>(null);

  const save = useCallback((p: number, l: number, done: boolean) => {
    const d = plan.current;
    fetch("/api/progress", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        drill: { index: p, pos: p, loop: l, dayComplete: done, date: d?.date, d: d?.d },
      }),
    }).catch(() => {});
  }, []);

  /**
   * Load and start the current sentence.
   *
   * Media events are dispatched as tasks, so the `ended`/`error` task for the
   * *previous* sentence can still be queued when we have already moved on: an
   * unguarded handler then re-arms `audioEnded` for the new sentence, and
   * because a 1-word sentence's echo gap (delaySecondsPerWord × 1 word = 50 ms)
   * is shorter than one TICK_MS frame, the next frame advances straight through
   * it — the "1-word sentences sometimes get skipped" bug. Two guards, the same
   * pattern app/read/page.tsx already uses: detach the handlers before the src
   * change, and re-check the element's live state when they do fire.
   */
  const play = useCallback(() => {
    const a = audio.current;
    const s = sentences.current[pos.current];
    if (!a || !s) return;
    finishedAt.current = null;
    audioEnded.current = false;
    a.onended = null; // a queued event for the previous file must not land on this one
    a.onerror = null;
    a.src = audioUrl(s.text);
    a.onended = () => {
      if (a.ended) audioEnded.current = true; // stale task → element says "not ended" → ignore
    };
    a.onerror = () => {
      if (!a.error) return; // stale task from the previous load
      skips.current += 1;
      lastSkip.current = s.text;
      finishedAt.current = Date.now(); // missing/undecodable MP3 → skip after the gap (py parity)
    };
    a.play().catch(() => {});
  }, []);

  const finishDay = useCallback(() => {
    dayDone.current = true;
    onBreak.current = false;
    audio.current?.pause();
    save(pos.current, loop.current, true);
    setPhase("done");
  }, [save]);

  /**
   * Esc step 2 of 3: quits the session back to the /drill start screen — not
   * straight to the menu. The cursor is saved so Start resumes where the
   * session left off; a further Esc from the start screen returns to the main
   * menu (that handler lives below). Guarded so a rapid repeat Esc can't
   * double-save before React commits the phase change.
   */
  const quitToIntro = useCallback(() => {
    if (quitting.current) return;
    quitting.current = true;
    save(pos.current, loop.current, dayDone.current);
    audio.current?.pause();
    paused.current = false;
    onBreak.current = false;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    setPhase("intro");
  }, [save]);

  /**
   * Step inside today's slice; crossing the end rolls the loop counter and the
   * last loop ends the day. `silent` = cursor move without (re)starting audio —
   * used at the session/break boundary, exactly like the py auto-advance.
   */
  const advance = useCallback(
    (d: number, silent = false) => {
      const k = plan.current?.slice ?? sentences.current.length;
      const loops = plan.current?.loops ?? 1;
      if (!k) return;
      let next = pos.current + d;
      if (next >= k) {
        next = 0;
        loop.current += 1;
        if (loop.current >= loops) {
          pos.current = k - 1;
          finishDay();
          return;
        }
      } else if (next < 0) {
        next = k - 1;
        loop.current = Math.max(0, loop.current - 1);
      }
      pos.current = next;
      if (!silent) {
        paused.current = false;
        play();
      }
      save(pos.current, loop.current, false);
    },
    [finishDay, play, save],
  );

  const endBreak = useCallback(() => {
    onBreak.current = false;
    sessionStart.current = Date.now();
    play();
  }, [play]);

  /**
   * Del = remove from the deck (mastered/malformed); the store MP3 is left
   * untouched. The deck shrinks by one → the server
   * re-reads N and re-flows today's K = floor(N/L); its answer is authoritative
   * for the new slice and cursor.
   */
  const deleteCurrent = useCallback(async () => {
    if (onBreak.current) endBreak();
    const i = pos.current;
    const rec = sentences.current[i];
    if (!rec) return;
    paused.current = false;
    let next: DeleteResult | null = null;
    try {
      const res = await fetch(`/api/corpus?index=${i}`, { method: "DELETE" });
      next = (await res.json()) as DeleteResult;
    } catch { /* server logs; local list stays authoritative this session */ }

    sentences.current.splice(i, 1);
    liveN.current = next?.count ?? Math.max(0, liveN.current - 1);
    if (next?.plan) plan.current = next.plan;
    const k = plan.current?.slice ?? 0;
    const loops = plan.current?.loops ?? 1;
    if (!sentences.current.length || k <= 0) {
      router.push("/"); // deck emptied → nothing left to schedule
      return;
    }
    if (sentences.current.length > k) sentences.current = sentences.current.slice(0, k);
    const c = next?.cursor;
    pos.current = Math.min(Math.max(0, c?.pos ?? c?.index ?? i), k - 1);
    loop.current = Math.min(Math.max(0, c?.loop ?? loop.current), loops - 1);
    dayDone.current = c?.dayComplete === true;
    play();
    save(pos.current, loop.current, dayDone.current);
    rerender();
  }, [endBreak, play, rerender, router, save]);

  /**
   * Morning read: N = current master line count → today's slice × loops.
   * Runs on mount (before any audio, so the intro can show the plan) and is the
   * only place the deck size enters this page.
   */
  const loadPlan = useCallback(async () => {
    const res = await fetch("/api/corpus");
    const data = (await res.json()) as {
      config?: DrillConfigShape;
      sentences?: CorpusSentence[];
      n?: number;
      plan?: DayPlan;
      week?: WeekPlan;
      cursor?: Cursor;
      planner?: PlannerStatus;
      error?: string;
    };
    if (!res.ok || !data.plan) throw new Error(data.error ?? "corpus empty");
    cfg.current = data.config ?? cfg.current;
    plan.current = data.plan;
    week.current = data.week ?? null;
    planner.current = data.planner ?? null;
    liveN.current = data.n ?? data.plan.slice;
    sentences.current = data.sentences ?? [];
    const c = data.cursor;
    loop.current = Math.max(0, c?.loop ?? 0);
    pos.current = Math.min(Math.max(0, c?.pos ?? c?.index ?? 0), Math.max(0, data.plan.slice - 1));
    dayDone.current = c?.dayComplete === true;
    return data.plan;
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const p = await loadPlan();
        if (!alive) return;
        appStart.current = Date.now();
        setPhase(p.recovery ? "recovery" : "intro");
      } catch (err) {
        if (!alive) return;
        setError((err as Error).message);
        setPhase("intro");
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadPlan]);

  const start = useCallback(() => {
    const p = plan.current;
    if (!p || p.recovery || !sentences.current.length) return;
    audio.current = new Audio(); // handlers are installed per load by play()
    skips.current = 0;
    lastSkip.current = null;
    paused.current = false;
    quitting.current = false;
    audioEnded.current = false;
    finishedAt.current = null;
    onBreak.current = false;
    appStart.current = sessionStart.current = Date.now();
    if (dayDone.current) {
      // Today's L loops already ran → an extra pass is off-plan but harmless.
      dayDone.current = false;
      loop.current = 0;
      pos.current = 0;
    }
    setPhase("run");
    document.documentElement.requestFullscreen?.().catch(() => {});
    play();
    save(pos.current, loop.current, false);
  }, [play, save]);

  // Esc outside the run screen = back to menu (read/talk parity).
  useEffect(() => {
    if (phase === "run") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") router.push("/");
      if (e.code === "Enter" || e.code === "Space") {
        if (phase === "intro") {
          e.preventDefault();
          start();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, router, start]);

  // Main loop — direct port of the pygame frame logic (10 Hz).
  useEffect(() => {
    if (phase !== "run") return;
    const iv = setInterval(() => {
      const now = Date.now();
      if (onBreak.current) {
        if (now - breakStart.current >= cfg.current.breakMinutes * MS_PER_MINUTE) endBreak();
      } else if (!paused.current) {
        const a = audio.current;
        if (a && a.ended) audioEnded.current = true; // poll fallback if onended is missed
        else if (audioEnded.current && finishedAt.current == null && a && !a.ended) {
          // Latched but the element is still playing this src → the latch came
          // from a stale signal; drop it instead of advancing through the line.
          audioEnded.current = false;
        }
        if (now - sessionStart.current >= cfg.current.sessionMinutes * MS_PER_MINUTE) {
          advance(1, true); // py parity: the boundary steps the cursor, no audio
          if (dayDone.current) return; // finished exactly at the bell → no break
          onBreak.current = true;
          breakStart.current = now;
          finishedAt.current = null;
          audioEnded.current = false;
          a?.pause();
        } else {
          if (audioEnded.current && finishedAt.current == null) finishedAt.current = now;
          if (
            finishedAt.current != null &&
            now - finishedAt.current >=
              cfg.current.delaySecondsPerWord *
                Math.max(1, sentences.current[pos.current]?.words ?? 1) *
                MS_PER_SECOND
          ) {
            advance(1);
          }
        }
      }
      setTick((t) => t + 1);
    }, TICK_MS);
    return () => clearInterval(iv);
  }, [phase, advance, endBreak]);

  // Keyboard — pygame keymap.
  useEffect(() => {
    if (phase !== "run") return;
    const onKey = (e: KeyboardEvent) => {
      switch (e.code) {
        case "Space":
          e.preventDefault();
          if (onBreak.current) endBreak();
          else {
            paused.current = !paused.current;
            if (paused.current) audio.current?.pause();
            else audio.current?.play().catch(() => {});
          }
          break;
        case "ArrowRight":
        case "Numpad6":
          e.preventDefault();
          if (onBreak.current) {
            onBreak.current = false;
            sessionStart.current = Date.now();
          }
          advance(1);
          break;
        case "ArrowLeft":
        case "Numpad4":
          e.preventDefault();
          if (onBreak.current) {
            onBreak.current = false;
            sessionStart.current = Date.now();
          }
          advance(-1);
          break;
        case "KeyR":
          if (onBreak.current) {
            onBreak.current = false;
            sessionStart.current = Date.now();
          }
          paused.current = false;
          play();
          break;
        case "KeyP":
          showProgress.current = !showProgress.current;
          break;
        case "KeyT":
          showTime.current = !showTime.current;
          break;
        case "Delete":
          e.preventDefault();
          void deleteCurrent();
          break;
        case "Escape":
          // Three-step Esc: #1 (while fullscreen) only leaves fullscreen — the
          // session keeps running windowed. Chrome swallows that keydown and
          // exits fullscreen itself, which lands in the same state. #2 quits
          // the session back to the /drill start screen. #3 (from there, in
          // the non-run handler below) returns to the main menu.
          if (document.fullscreenElement) {
            document.exitFullscreen?.().catch(() => {});
          } else {
            quitToIntro();
          }
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, advance, deleteCurrent, endBreak, play, quitToIntro]);

  useEffect(() => () => audio.current?.pause(), []);

  const p = plan.current;
  const w = week.current;
  const tomorrow = w?.days.find((d) => d.d === (p?.d ?? 0) + 1) ?? null;

  /* ── Morning read in flight ───────────────────────────────────────────── */
  if (phase === "loading") {
    return (
      <main className="drill">
        <div style={{ textAlign: "center", color: GRAY, fontSize: 13, letterSpacing: 2 }}>
          reading the deck…
          {error && <div style={{ color: "#fff", marginTop: 10 }}>! {error}</div>}
        </div>
        <KeyHelp screen="drill" />
      </main>
    );
  }

  /* ── Sunday: recovery ─────────────────────────────────────────────────── */
  if (phase === "recovery") {
    return (
      <main className="drill">
        <div style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }}>
          <h1 style={{ fontSize: 40, letterSpacing: 6, margin: 0 }}>SUNDAY</h1>
          <p style={{ color: "#fff", fontSize: 18, margin: 0 }}>recovery — no slice, no audio</p>
          {w && (
            <p className="legend" style={{ marginTop: 0 }}>
              {w.isoWeek} · N = {nf(w.n)} · {nf(w.totals.plays)} plays ({w.totals.passesPerLine.toFixed(2)}× the deck)
              <br />
              ~{fmtHms(w.totals.estAudioSec)} audio · ~{fmtHms(w.totals.elapsedSec)} on the clock incl. breaks
              <br />
              head ranks 0–{nf(w.coverage[0]?.toRank ?? 0)} take {w.coverage[0]?.passes ?? 0} passes · tail{" "}
              {nf(w.coverage[w.coverage.length - 1]?.lines ?? 0)} lines take 1
            </p>
          )}
          <a href="/" className="menu-link">← menu</a>
        </div>
        <KeyHelp screen="drill" />
      </main>
    );
  }

  /* ── Day complete ─────────────────────────────────────────────────────── */
  if (phase === "done") {
    const elapsed = Date.now() - appStart.current;
    return (
      <main className="drill">
        <div style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }}>
          <h1 style={{ fontSize: 40, letterSpacing: 6, margin: 0 }}>DAY COMPLETE</h1>
          {p && (
            <p className="legend" style={{ marginTop: 0 }}>
              {p.weekday} {p.date} · {p.loops} loops × {nf(p.slice)} lines = {nf(p.plays)} plays
              <br />
              this visit: {hhmmss(elapsed)} on the clock
              {p.estWorkSec != null && <> · planned ~{fmtHms(p.estWorkSec)}</>}
              {tomorrow && !tomorrow.recovery && (
                <>
                  <br />
                  next: {tomorrow.weekday} · {tomorrow.loops} loops × {nf(tomorrow.slice)} lines (ranks 0–{nf(tomorrow.toRank)})
                </>
              )}
              {tomorrow?.recovery && <>next: Sunday recovery</>}
            </p>
          )}
          <button
            className="sf-btn"
            onClick={() => {
              dayDone.current = false;
              loop.current = 0;
              pos.current = 0;
              sessionStart.current = Date.now();
              setPhase("run");
              play();
              save(0, 0, false);
            }}
          >
            Extra pass (off-plan)
          </button>
          <a href="/" className="menu-link">← menu</a>
        </div>
        <KeyHelp screen="drill" />
      </main>
    );
  }

  /* ── Startup ──────────────────────────────────────────────────────────── */
  if (phase === "intro") {
    return (
      <main className="drill">
        <div style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }}>
          <h1 style={{ fontSize: 40, letterSpacing: 6, margin: 0 }}>DRILL</h1>
          {error && <p style={{ fontWeight: 600 }}>! {error}</p>}
          {p && (
            <div style={{ color: "#fff", fontSize: 15, lineHeight: 1.7 }}>
              <div style={{ fontSize: 22, fontWeight: 700 }}>
                {p.loops} loops × {nf(p.slice)} lines · N = {nf(liveN.current)}
              </div>
              <div style={{ color: GRAY, fontSize: 13 }}>
                {p.shortfall > 0 && <>{p.shortfall} short of a full pass · </>}
                {p.estAudioSec == null ? (
                  <>audio unmeasured — run `tools/measure_audio.py`</>
                ) : (
                  <>
                    ~{fmtHms(p.estAudioSec)} audio · ~{fmtHms(p.estWorkSec)} with echo gaps · {p.sessions} ×{" "}
                    {cfg.current.sessionMinutes}/{cfg.current.breakMinutes}
                    {p.missingAudio > 0 && <> · {nf(p.missingAudio)} MP3s missing</>}
                  </>
                )}
              </div>
            </div>
          )}
          {w && (
            <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
              {w.days.map((d) => (
                <div
                  key={d.date}
                  style={{
                    border: `1px solid ${d.date === p?.date ? "#fff" : "#333"}`,
                    color: d.date === p?.date ? "#fff" : GRAY,
                    padding: "6px 9px",
                    fontSize: 11.5,
                    lineHeight: 1.5,
                    minWidth: 76,
                  }}
                >
                  <div style={{ letterSpacing: 1 }}>{d.weekday}</div>
                  <div>{d.recovery ? "rest" : `${d.loops}×${nf(d.slice)}`}</div>
                </div>
              ))}
            </div>
          )}
          {planner.current && !planner.current.matches && (
            <p style={{ color: GRAY, fontSize: 12, margin: 0, maxWidth: 520 }}>
              ! plan artifact: {planner.current.reason}
            </p>
          )}
          <button className="sf-btn" onClick={start} disabled={!p || p.recovery || !sentences.current.length}>
            {p?.recovery ? "Recovery day" : dayDone.current ? "Extra pass (off-plan)" : "Start"}
          </button>
          <KeyHint style={{ marginTop: 0 }} />
          <a href="/" className="menu-link">← menu</a>
        </div>
        <KeyHelp screen="drill" />
      </main>
    );
  }

  /* ── Run ──────────────────────────────────────────────────────────────── */
  const now = Date.now();
  const k = p?.slice ?? sentences.current.length;
  const l = p?.loops ?? 1;

  if (onBreak.current) {
    const total = cfg.current.breakMinutes * MS_PER_MINUTE;
    const remaining = Math.max(0, total - (now - breakStart.current));
    return (
      <main className="drill" style={{ cursor: "none" }}>
        <BreakRing remaining={remaining} total={total} fontSize={cfg.current.fontSize} />
        {showTime.current && (
          <div className="drill-br" style={{ fontSize: CLOCK_FONT_PX, color: GRAY }}>
            <div>{hhmmss(now - appStart.current)}</div>
            <div>{clock()}</div>
          </div>
        )}
        {/* Eyes-off screen, corner button suppressed — the hint keeps ? / F1
            discoverable (the card lists skip/rating keys). */}
        <KeyHint style={{ position: "absolute", bottom: 20, left: 0, right: 0, margin: 0 }} />
        <KeyHelp screen="drill" button={false} />
      </main>
    );
  }

  const donePlays = loop.current * k + pos.current + 1;
  const totalPlays = Math.max(1, k * l);

  return (
    <main className="drill" style={{ cursor: "none" }}>
      <div
        style={{
          fontSize: cfg.current.fontSize,
          color: "#fff",
          textAlign: "center",
          maxWidth: "92vw",
          lineHeight: 1.15,
        }}
      >
        {sentences.current[pos.current]?.text}
      </div>
      {showProgress.current && (
        <div className="drill-tr" style={{ fontSize: CLOCK_FONT_PX, color: GRAY, textAlign: "right", lineHeight: 1.3 }}>
          <div>loop {loop.current + 1}/{l}</div>
          <div>{pos.current + 1} / {nf(k)}</div>
          <div>{donePlays} / {nf(totalPlays)}</div>
          {skips.current > 0 && (
            <div title={lastSkip.current ?? undefined}>no audio ×{skips.current}</div>
          )}
        </div>
      )}
      {showTime.current && (
        <div className="drill-br" style={{ fontSize: CLOCK_FONT_PX, color: GRAY }}>
          <div>{mmss(now - sessionStart.current)}</div>
          <div>{hhmmss(now - appStart.current)}</div>
          <div>{clock()}</div>
        </div>
      )}
      <KeyHelp screen="drill" button={false} />
    </main>
  );
}
