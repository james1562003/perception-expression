
/* ============================================================================
   V-Taper Daily — v5.1.1 · TEMPORAL REACTIVITY (the "Zombie Day" fix)

   THE DEFECT. The date object lived only at render time: Today called
   programPosition()/todayKey() per render, Train and Log captured
   computedWeek()/todayKey() ONCE into useState at mount, and nothing
   subscribed to the passage of time. An app left open (or suspended in the
   background) across midnight kept showing the previous day's fuel targets
   and training session — a physiological safety defect (a Rest-Day user can
   see Training-Day calories, and vice versa), and an immediate
   misalignment with the engine's periodization.

   THE FIX (hybrid observer — the M3 "heartbeat" pattern):
     · Foreground: a low-frequency heartbeat (setInterval, 60 s) compares the
       current LOCAL calendar label (YYYY-MM-DD) against the last known one.
     · Wake: document "visibilitychange" → when the tab becomes visible the
       clock re-evaluates IMMEDIATELY (throttled timers cannot be trusted to
       fire on time in a background tab — Chrome clamps hidden-tab timers to
       ≥1/min and intensively throttles after 5 min; Periodic Background Sync
       cannot run at midnight-scale granularity and requires an installed PWA
       anyway). "pageshow" covers the bfcache restore, "focus" covers desktop
       focus-without-visibility edge cases, "storage" covers cross-tab writes
       (another tab logging data wakes this tab's date check too).
     · No server time: the clock reads Date.now()/new Date() only — offline
       first, zero network (M4; asserted by the UI gate).

   DST SAFETY BY CONSTRUCTION. Rollover detection compares LOCAL CALENDAR
   LABELS ("YYYY-MM-DD" built from getFullYear/getMonth/getDate), never epoch
   ms or midnight arithmetic. A 23-hour spring-forward day and a 25-hour
   fall-back day therefore each advance the label EXACTLY once (the label is
   a pure function of the local calendar fields; a repeated hour yields the
   same label, a skipped hour yields the same label); a suspended tab that
   misses whole days simply advances to TODAY's label when it wakes (no
   per-day events are needed — the UI re-derives the present). Timezone
   travel across the dateline is the same mechanism: the next check sees a
   different local label and advances immediately (the visibility shock
   guarantees the check happens the moment the app is opened).

   PURITY. This module is dependency-free and DOM-free at its core
   (createClock/localDayLabel run in node); the DOM wiring
   (attachObservers/subscribeToday) is client-only and injectable with a fake
   observer environment, so the whole lifecycle — including the
   visibilitychange immediacy — is unit-tested in tests/engine.test.mjs §76
   without a browser.
   ========================================================================== */

export type TemporalSnapshot = {
  /** increments on EVERY label establishment (first check + each rollover) —
      React's useSyncExternalStore identity: a new object = a re-render. */
  seq: number;
  /** the local calendar label the snapshot was established from ("" before init). */
  label: string;
  /** the Date the label was established from (null before init). */
  date: Date | null;
  /** true only when THIS establishment followed a different known label
      (a rollover) — never true on the first check (that is an init, not a
      day change; it must not fire the Day-Advanced toast). */
  advanced: boolean;
  /** epoch ms of the rollover detection (0 on init) — the wake moment. */
  advancedAt: number;
};

/** The prerender/hydration snapshot: date unknown ("MON", empty label).
    The server render and the client hydration pass both read exactly this —
    the same deterministic-neutral-day contract the components' `mounted`
    gating used to provide, now natively from useSyncExternalStore. */
export const NEUTRAL_SNAPSHOT: TemporalSnapshot = {
  seq: 0,
  label: "",
  date: null,
  advanced: false,
  advancedAt: 0,
};

const pad2 = (n: number) => String(n).padStart(2, "0");

/** Local calendar label "YYYY-MM-DD" — THE DST-safe comparison key. */
export function localDayLabel(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export type Clock = {
  /** Re-evaluate NOW. Returns true when the local day advanced (a rollover
      was detected); false when the label is unchanged or on first init. */
  check(): boolean;
  /** The cached snapshot — a STABLE object identity until the label changes
      (getSnapshot must never mint new objects per call). */
  snapshot(): TemporalSnapshot;
  /** Fired on every label change (init + rollovers). Returns unsubscribe. */
  subscribe(cb: () => void): () => void;
};

/** The pure clock core. `getNow` is injectable for tests and the in-page
    time-travel harness; default is the real local clock. */
export function createClock(getNow: () => Date = () => new Date()): Clock {
  let snap: TemporalSnapshot = NEUTRAL_SNAPSHOT;
  let lastLabel: string | null = null;
  const subs = new Set<() => void>();
  const notify = () => { for (const f of subs) f(); };
  const check = (): boolean => {
    const now = getNow();
    const label = localDayLabel(now);
    if (label === lastLabel) return false; // same local day — no event, no new snapshot
    const advanced = lastLabel !== null;
    snap = {
      seq: snap.seq + 1,
      label,
      date: now,
      advanced,
      advancedAt: advanced ? now.getTime() : 0,
    };
    lastLabel = label;
    notify();
    return advanced;
  };
  return {
    check,
    snapshot: () => snap,
    subscribe: (cb) => {
      subs.add(cb);
      return () => { subs.delete(cb); };
    },
  };
}

/* ---- the DOM observer wiring (client-only; injectable for the §76 tests) ---- */

export const HEARTBEAT_MS = 60_000; // the foreground heartbeat cadence (M3)

/** The observer surface the clock needs. The real browser implementation is
    { document, window, setInterval, clearInterval }; the node tests pass a
    recording fake so the visibilitychange immediacy is assertable headless. */
export type ObserverEnv = {
  document?: {
    addEventListener: (ev: string, fn: () => void) => void;
    removeEventListener: (ev: string, fn: () => void) => void;
    visibilityState: string;
  };
  window?: {
    addEventListener: (ev: string, fn: () => void) => void;
    removeEventListener: (ev: string, fn: () => void) => void;
  };
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (h: unknown) => void;
};

/**
 * Wire the hybrid observer: 60 s heartbeat + visibilitychange (visible →
 * immediate re-evaluation) + storage (a cross-tab write wakes this tab) +
 * pageshow (bfcache restore) + focus. Returns the detach function.
 * `clock.check()` is NOT called here — callers establish explicitly so the
 * init event's timing is owned by the subscriber lifecycle.
 */
export function attachObservers(clock: Clock, env: ObserverEnv): () => void {
  const stops: Array<() => void> = [];
  const handle = env.setInterval(() => clock.check(), HEARTBEAT_MS);
  stops.push(() => env.clearInterval(handle));

  const onVisibility = () => {
    // The wake-up shock: re-evaluate the MOMENT the app becomes visible —
    // never wait for the (throttled) heartbeat.
    if (env.document && env.document.visibilityState === "visible") clock.check();
  };
  const onWake = () => clock.check(); // storage / pageshow / focus — all "look again now"

  env.document?.addEventListener("visibilitychange", onVisibility);
  stops.push(() => env.document?.removeEventListener("visibilitychange", onVisibility));
  for (const ev of ["storage", "pageshow", "focus"] as const) {
    env.window?.addEventListener(ev, onWake);
    stops.push(() => env.window?.removeEventListener(ev, onWake));
  }
  return () => { for (const s of stops) s(); };
}

/* ---- the module singleton (the onViewportChange house pattern: subscribe
        starts the observers with the FIRST subscriber and stops them with
        the last unsubscribe — the app's Shell is a permanent subscriber, so
        the observers live exactly as long as the app is mounted) ---- */

const clock = createClock();
let detachObservers: (() => void) | null = null;
let subscriberCount = 0;

export function subscribeToday(cb: () => void): () => void {
  subscriberCount++;
  const off = clock.subscribe(cb);
  if (
    detachObservers === null &&
    typeof window !== "undefined" &&
    typeof document !== "undefined"
  ) {
    // typed bridges (the @types/node global overloads otherwise clash with
    // the ObserverEnv's neutral signatures — window.setInterval is DOM-typed)
    detachObservers = attachObservers(clock, {
      document,
      window,
      setInterval: (fn, ms) => window.setInterval(fn, ms),
      clearInterval: (h) => window.clearInterval(h as number),
    });
    clock.check(); // establish TODAY now (init — not an advance, no toast)
  }
  let done = false; // idempotent unsubscribe (double-detach would skew the count)
  return () => {
    if (done) return;
    done = true;
    subscriberCount--;
    off();
    if (subscriberCount === 0 && detachObservers) {
      detachObservers();
      detachObservers = null;
    }
  };
}

/** The singleton's current snapshot (NEUTRAL until the first subscriber
    attaches — which is exactly the prerender/hydration contract). */
export function todaySnapshot(): TemporalSnapshot {
  return clock.snapshot();
}
