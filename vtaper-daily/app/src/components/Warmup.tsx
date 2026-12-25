
"use client";

import { useEffect, useRef, useState } from "react";
import { useStore } from "@/lib/store";
import { useToday } from "@/lib/useToday"; // v5.1.1 · temporal reactivity
import { Check } from "./ui";
import { DAYS, DAY_LABEL, type DayKey } from "@/lib/planner";
import {
  warmupFor,
  COOLDOWN,
  ROPE_MIN_OPTIONS,
  ROPE_DEFAULT_MIN,
  WARMUP_RULES,
  type WarmupStep,
} from "@/lib/warmup";
import { useSheetFocus } from "./ui"; // v4.8.1 · Job 1.2 — modal focus for the warm-up sheet

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export type WarmupTimerState = { left: number; label: string } | null;

/**
 * Guided warm-up, opened as a full-screen sheet from inside Train (and the
 * Today card). Rendered as an overlay instead of a tab — the bottom bar keeps
 * 4 toggles. The component is ALWAYS mounted by the shell: while closed it
 * returns null but its state survives, so a started timer keeps counting in
 * the background and still auto-checks its step at zero.
 */
export default function Warmup({
  open,
  onClose,
  onTimerState,
}: {
  open: boolean;
  onClose: () => void;
  onTimerState?: (s: WarmupTimerState) => void;
}) {
  const { store, toggleCheck, set } = useStore();
  // v5.1.1 · the warm-up sheet is ALWAYS MOUNTED by the shell (a started timer
  // keeps counting while closed), so a mount-time day capture would zombie
  // across midnight — the sheet now follows the temporal clock: the guided
  // day auto-advances on a rollover (the physiological clock and the program
  // clock must agree when the user opens the sheet tomorrow morning).
  // Neutral "MON" until the clock's first establishment (the prerendered
  // HTML contract is unchanged).
  const t = useToday();
  // v4.8.1 · Job 1.2 — the warm-up sheet traps focus and returns it to the
  // control that opened it (Train card / Today pill).
  const sheetRef = useSheetFocus<HTMLDivElement>(open);
  const absWeek = t.absWeek;
  const [day, setDay] = useState<DayKey>("MON");
  useEffect(() => {
    if (t.ready) setDay(t.dayKey);
  }, [t.seq]);

  const [ropeMin, setRopeMin] = useState<number>(ROPE_DEFAULT_MIN);
  const plan = warmupFor(day, ropeMin);

  /* ---- one shared countdown timer ---- */
  const [timer, setTimer] = useState<{ id: string; left: number; total: number; running: boolean } | null>(null);
  const audioRef = useRef<AudioContext | null>(null);

  const ensureAudio = () => {
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC && !audioRef.current) audioRef.current = new AC();
      audioRef.current?.resume().catch(() => {});
    } catch {
      /* audio unavailable — timer still works silently */
    }
  };

  const beep = () => {
    const ctx = audioRef.current;
    if (!ctx) return;
    try {
      [0, 0.3].forEach((t) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = 880;
        o.connect(g);
        g.connect(ctx.destination);
        g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.22);
        o.start(ctx.currentTime + t);
        o.stop(ctx.currentTime + t + 0.25);
      });
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    if (!timer?.running) return;
    const iv = setInterval(() => {
      setTimer((cur) => (cur && cur.running && cur.left > 0 ? { ...cur, left: cur.left - 1 } : cur));
    }, 1000);
    return () => clearInterval(iv);
  }, [timer?.running, timer?.id]);

  const wuKey = (id: string) => `wu|${absWeek}|${day}|${id}`;

  /* completion: stop, signal, auto-check */
  useEffect(() => {
    if (timer && timer.running && timer.left === 0) {
      setTimer({ ...timer, running: false });
      beep();
      try {
        navigator.vibrate?.([150, 80, 150]);
      } catch {
        /* not supported */
      }
      const key = wuKey(timer.id);
      if (!store.checks[key]) toggleCheck(key);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timer]);

  const startTimer = (step: WarmupStep) => {
    if (step.seconds == null) return;
    ensureAudio();
    if (timer?.id === step.id) {
      setTimer({ ...timer, running: !timer.running });
    } else {
      setTimer({ id: step.id, left: step.seconds, total: step.seconds, running: true });
    }
  };

  const resetTimer = () => setTimer(null);

  const changeDay = (d: DayKey) => {
    setDay(d);
    setTimer(null);
  };

  const changeRope = (m: number) => {
    setRopeMin(m);
    if (timer?.id === "rope") setTimer(null);
  };

  const allSteps = [...plan.steps, ...COOLDOWN];

  /* Report the running timer to the shell — it shows a floating pill while
     the sheet is closed. Level-triggered on every tick so the time stays fresh. */
  useEffect(() => {
    if (!onTimerState) return;
    if (!timer || !timer.running) {
      onTimerState(null);
      return;
    }
    const step = allSteps.find((s) => s.id === timer.id);
    onTimerState({ left: timer.left, label: step?.name ?? "warm-up" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timer, open]);

  const doneCount = plan.steps.filter((s) => store.checks[wuKey(s.id)]).length;
  const pct = plan.steps.length ? Math.round((doneCount / plan.steps.length) * 100) : 0;

  const markAll = () => {
    const checks = { ...store.checks };
    plan.steps.forEach((s) => (checks[wuKey(s.id)] = true));
    set({ checks });
  };
  const resetDay = () => {
    const prefix = `wu|${absWeek}|${day}|`;
    const checks = Object.fromEntries(Object.entries(store.checks).filter(([k]) => !k.startsWith(prefix)));
    set({ checks });
    setTimer(null);
  };

  const renderStep = (s: WarmupStep) => {
    const key = wuKey(s.id);
    const on = !!store.checks[key];
    const active = timer?.id === s.id;
    return (
      <div key={s.id} className={`exrow${on ? " done" : ""}`} style={{ alignItems: "flex-start" }}>
        <Check on={on} onClick={() => toggleCheck(key)} label={s.name} />
        <div className="body" style={{ cursor: "default" }}>
          <div className="exname" style={{ textDecoration: on ? "line-through" : "none", color: on ? "var(--strike)" : "inherit" }}>
            {s.name}
            <span className="muted" style={{ fontWeight: 700, fontSize: 12, marginLeft: 8 }}>{s.dose}</span>
          </div>
          <div className="muted small" style={{ marginTop: 3, lineHeight: 1.45 }}>{s.detail}</div>
          {s.seconds != null && (
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
              {active ? (
                <>
                  <span className="wu-clock" aria-live="polite">{fmt(timer.left)}</span>
                  <button className="btn small" style={{ flex: "none" }} onClick={() => setTimer({ ...timer, running: !timer.running })}>
                    {timer.running ? "Pause" : "Resume"}
                  </button>
                  <button className="btn small ghost" style={{ flex: "none" }} onClick={resetTimer}>Reset</button>
                </>
              ) : (
                <button className="btn small" style={{ flex: "none" }} onClick={() => startTimer(s)}>
                  ▶ Start {fmt(s.seconds)}
                </button>
              )}
            </div>
          )}
          {s.seconds == null && s.kind === "ramp" && (
            <div className="muted small" style={{ marginTop: 6, fontWeight: 700 }}>No timer — go by feel, stay fresh.</div>
          )}
        </div>
      </div>
    );
  };

  if (!open) return null;

  return (
    <div className="sheet" role="dialog" aria-label="Guided warm-up" ref={sheetRef}>
      <div className="sheet-inner">
      {/* ---- sticky sheet header ---- */}
      <div className="sheet-head">
        <div className="wordmark">
          Warm-up
          <small>GUIDED TIMERS</small>
        </div>
        <button className="iconbtn" onClick={onClose} title="Close warm-up" aria-label="Close warm-up">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M5 5l14 14M19 5L5 19" />
          </svg>
        </button>
      </div>

      <div className="wrap">
      {/* ---- header ---- */}
      <div className="card solid">
        <div className="card-title">
          Warm-up — {t.ready ? DAY_LABEL[day] : "···"}
        </div>
        <div className="card-pad">
          <div style={{ fontWeight: 900, fontSize: 16 }}>{plan.title}</div>
          <p className="muted small" style={{ margin: "4px 0 0" }}>{plan.subtitle}</p>
          <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
            <span className="chip solid">{plan.totalMin}</span>
            <span className="chip">rope 3–5 min</span>
          </div>
        </div>
      </div>

      {/* ---- day selector ---- */}
      <div className="days">
        {DAYS.map((d) => (
          <button
            key={d}
            className={[
              "daybtn",
              d === day ? "active" : "",
              t.dayKey === d && d !== day ? "today" : "",
              d === "SUN" ? "rest" : "",
            ].join(" ")}
            onClick={() => changeDay(d)}
          >
            {d}
          </button>
        ))}
      </div>

      {/* ---- rope minutes ---- */}
      {day !== "SUN" && (
        <div className="card">
          <div className="card-pad" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span className="kicker">Jump rope minutes</span>
            <div style={{ display: "flex", gap: 6 }}>
              {ROPE_MIN_OPTIONS.map((m) => (
                <button
                  key={m}
                  className={`btn small${ropeMin === m ? "" : " ghost"}`}
                  style={{ flex: "none", minWidth: 44 }}
                  onClick={() => changeRope(m)}
                >
                  {m}
                </button>
              ))}
            </div>
            <span className="muted small">
              {day === "TUE" || day === "THU" ? "lower day — keep it easy" : "3–5 min, warm not tired"}
            </span>
          </div>
        </div>
      )}

      {/* ---- progress ---- */}
      <div className="card">
        <div className="card-title">
          Done
          <span className="muted">{doneCount}/{plan.steps.length}</span>
        </div>
        <div className="card-pad">
          <div className="pbar"><i style={{ width: `${pct}%` }} /></div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button className="btn small" onClick={markAll}>Mark all done</button>
            <button className="btn small ghost" onClick={resetDay}>Reset day</button>
          </div>
        </div>
      </div>

      {/* ---- steps ---- */}
      <div className="card">
        <div className="card-title">{day === "SUN" ? "Recovery flow" : "Follow in order"}</div>
        <div>{plan.steps.map(renderStep)}</div>
        <div className="card-pad">
          {plan.notes.map((n, i) => (
            <p key={i} className="muted small" style={{ margin: "6px 0 0" }}>{n}</p>
          ))}
        </div>
      </div>

      {/* ---- cooldown ---- */}
      <details className="acc" open={day === "SUN"}>
        <summary>Cooldown — optional static stretching (after the session)</summary>
        <div className="acc-body" style={{ padding: 0 }}>
          <div className="card-pad" style={{ paddingBottom: 0 }}>
            <p className="muted small" style={{ margin: 0 }}>
              This is where deep static folds belong: after training (or on Sunday) they build
              flexibility at zero performance cost. Hold 30–45 s, breathe, never bounce.
            </p>
          </div>
          <div>{COOLDOWN.map(renderStep)}</div>
        </div>
      </details>

      {/* ---- science ---- */}
      <details className="acc">
        <summary>Why this order — the science</summary>
        <div className="acc-body">
          <ul className="rulelist">
            {WARMUP_RULES.slice(0, 6).map((r, i) => <li key={i}>{r}</li>)}
          </ul>
          <p className="muted small" style={{ margin: "8px 0 0" }}>
            Full rules live in the Rules tab → “Warm-up &amp; rope rules”.
          </p>
        </div>
      </details>

      </div>

      {/* ---- sticky footer: back to the session ---- */}
      <div className="wrap" style={{ paddingBottom: 20 }}>
        <button className="btn solid" onClick={onClose}>Done — back to session</button>
      </div>
      </div>
    </div>
  );
}





