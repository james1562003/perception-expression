
"use client";

import { useEffect, useRef, useState } from "react";
import { StoreProvider, useStore, useMounted, detectPlatform } from "@/lib/store";
import { useToday } from "@/lib/useToday"; // v5.1.1 · Job 2.4 — temporal reactivity (the Day-Advanced cue)
import { enterFs, exitFs, fsElement, fsSupported } from "@/lib/fullscreen";
import { useChromeViewport } from "@/lib/viewport"; // v5.0.2 · Jobs 3+4 — reactive display-mode + measured chrome geometry
import Today from "./Today";
import Warmup from "./Warmup";
import Train from "./Train";
import Log from "./Log";
import Rules from "./Rules";
import Onboarding from "./Onboarding";
import { logDraftGuard } from "@/lib/weeklyDraft"; // v4.8 · Job G5 — tab-leave dirty guard
import { useSheetFocus } from "./ui"; // v4.8.1 · Job 1.2 — modal focus for the guard sheet

type Tab = "today" | "train" | "log" | "rules";
type WuTimerSnapshot = { left: number; label: string } | null;

const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  {
    id: "today",
    label: "Today",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="5" width="18" height="16" />
        <path d="M3 10h18M8 3v4M16 3v4" />
        <path d="M9 15.5l2 2 4-4.5" />
      </svg>
    ),
  },
  {
    id: "train",
    label: "Train",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M6.5 6.5v11M4 9v5M17.5 6.5v11M20 9v5M6.5 12h11" />
      </svg>
    ),
  },
  {
    id: "log",
    label: "Log",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 20V9M10 20V4M16 20v-8M21 20H3" />
      </svg>
    ),
  },
  {
    id: "rules",
    label: "Rules",
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 5h16M4 12h16M4 19h10" />
      </svg>
    ),
  },
];

function Shell() {
  const { store, set, canInstall, install } = useStore();
  const mounted = useMounted();
  // v5.1.1 · Job 2.4 — the shell is the clock's PERMANENT subscriber: the
  // temporal observers live exactly as long as the app is mounted, and the
  // Day-Advanced cue fires from here.
  const t = useToday();
  const [tab, setTab] = useState<Tab>("today");
  // v4.8 · Job G5 — a dirty weekly-log grid PROMPTS on tab-leave (never silent
  // loss). The Log component registers itself in logDraftGuard while mounted;
  // a tab switch while dirty is intercepted and offered Save / Discard / Stay.
  const [pendingTab, setPendingTab] = useState<Tab | null>(null);
  const [warmupOpen, setWarmupOpen] = useState(false);
  const [wuTimer, setWuTimer] = useState<WuTimerSnapshot>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [editProfile, setEditProfile] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [fsHint, setFsHint] = useState("");
  // v5.0.2 · Jobs 3+4 — display-mode, element-fullscreen state AND the measured
  // chrome geometry from ONE reactive subscription (the single source of
  // truth): visualViewport resize/scroll, window resize/orientationchange,
  // pageshow (bfcache restore), visibilitychange, fullscreenchange and the
  // display-mode matchMedia changes all re-measure. barLift is the px the
  // bottom-anchored furniture is lifted so it sits at the VISUAL viewport's
  // bottom edge in every state (toolbar shown/hidden, keyboard, fullscreen
  // exit, bfcache restore, pinch). The tab bar's VISUAL DESIGN is frozen —
  // only its anchoring became reactive.
  const { standalone, fsActive, barLift, vvHeight, vvTop, vvScale, anchorHeight } = useChromeViewport();
  // v4.8.1 · Job 1.2 — the uncommitted-entry prompt behaves modally and
  // returns focus to the tab button that was tapped.
  const guardSheetRef = useSheetFocus<HTMLDivElement>(pendingTab != null);
  const fsTriedAuto = useRef(false);
  const registered = useRef(false);

  // ---- Full screen, game-style: the browser bars disappear ----
  // (a) fsActive + (b) standalone are the REACTIVE useChromeViewport fields:
  //     Escape, the Android back gesture, the system UI sliding back in, the
  //     external-navigation fullscreen exit and display-mode transitions all
  //     re-sync (v5.0.1 computed both ONCE at mount — the stale-chrome bug).

  // (c) On a phone browser the FIRST tap takes the whole screen — like a
  //     game's "tap to start". One attempt only: if the browser refuses or
  //     the user exits, we never fight them again (the ⛶ button stays).
  //     (v5.0.2) re-checked against the REACTIVE standalone — when the app
  //     enters an installed mode the listener detaches.
  useEffect(() => {
    if (standalone || !fsSupported()) return;
    if (!window.matchMedia?.("(pointer: coarse)")?.matches) return; // touch devices only
    const onFirstTap = (e: PointerEvent) => {
      if (fsTriedAuto.current || fsElement()) return;
      const t = e.target as Element | null;
      if (t?.closest?.(".topbar")) return; // header taps control full screen explicitly
      fsTriedAuto.current = true;
      window.removeEventListener("pointerdown", onFirstTap, true);
      enterFs();
    };
    window.addEventListener("pointerdown", onFirstTap, { capture: true });
    return () => window.removeEventListener("pointerdown", onFirstTap, true);
  }, [standalone]);

  // (d) The "install for full screen" hint self-dismisses after a few seconds.
  useEffect(() => {
    if (!fsHint) return;
    const t2 = setTimeout(() => setFsHint(""), 6500);
    return () => clearTimeout(t2);
  }, [fsHint]);

  // v5.1.1 · Job 2.4 — THE DAY-ADVANCED CUE. When the temporal clock detects
  // a rollover while the app is open (midnight with the tab active, or the
  // wake-up shock the moment a suspended tab becomes visible again), confirm
  // the refresh with one subtle non-blocking toast — the same bottom-toast
  // pattern as the update/install cues: self-dismissing (6 s), manually
  // dismissible, aria-live polite, never blocks anything. The FIRST check
  // (init) never fires it — only a genuine day change does.
  const [dayToast, setDayToast] = useState("");
  useEffect(() => {
    if (!t.advanced || !t.date) return;
    setDayToast(`Day advanced — Today, Train and Log re-derived for ${t.label}`);
    const id = setTimeout(() => setDayToast(""), 6000);
    return () => clearTimeout(id);
  }, [t.seq]);

  const toggleFs = async () => {
    if (fsElement()) {
      await exitFs();
      return;
    }
    const granted = await enterFs();
    if (!granted) {
      setFsHint(
        detectPlatform() === "ios"
          ? "iPhone full screen: open in Safari → Share ⬆ → Add to Home Screen — it then opens full-screen like a game."
          : "This browser refused full screen. Install the app (arrow button, top right) and it opens full-screen."
      );
    }
  };

  // Every tab switch (Today / Train / Log / Rules) starts at the top of the
  // screen — no inherited scroll position from the previous tab.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  // ---- PWA: register service worker + surface updates ----
  // v5.0.2 · Job 1 — the SW NEVER registers in a dev build. Root cause of the
  // reported dev breakage (instrumented: d1-sw-poison-report.json): a
  // production SW left on the dev origin answers "/" (navigate) with the
  // cached production shell and serves /_next/static/* cache-first — and dev
  // shares the SAME chunk URLs with DIFFERENT bytes, so `npm run dev` boots
  // the STALE BUILD (servedFrom 0, production chunks, no HMR) and mixed chunk
  // generations produce "Module ... was instantiated ... but the module
  // factory is not available" + the stale-client hydration mismatch (the
  // script-tag warning family). Dev builds also UNREGISTER leftover
  // registrations and purge the vtaper-* caches: a previously poisoned
  // profile heals within a reload of the cached shell turning over; a clean
  // profile is never poisoned at all.
  useEffect(() => {
    if (registered.current) return;
    registered.current = true;
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") {
      (async () => {
        try {
          const rs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(rs.map((r) => r.unregister()));
          const keys = await caches.keys();
          await Promise.all(keys.filter((k) => k.startsWith("vtaper-")).map((k) => caches.delete(k)));
        } catch {
          /* best-effort heal — never blocks dev */
        }
      })();
      return;
    }
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        // An update is ready when a new worker takes over an existing page.
        if (reg.waiting && hadController) setUpdateReady(true);
        reg.addEventListener("updatefound", () => {
          const sw = reg.installing;
          if (!sw) return;
          sw.addEventListener("statechange", () => {
            if (sw.state === "installed" && navigator.serviceWorker.controller) setUpdateReady(true);
          });
        });
      })
      .catch(() => {});
    if (hadController) {
      navigator.serviceWorker.addEventListener("controllerchange", () => setUpdateReady(true));
    }
  }, []);

  const applyUpdate = () => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => {
        reg?.waiting?.postMessage({ type: "SKIP_WAITING" });
      }).catch(() => {});
    }
    window.location.reload();
  };

  const needsOnboarding = mounted && !store.profile;

  return (
    <div
      className="shell"
      style={{ "--bar-lift": `${barLift}px` } as React.CSSProperties}
      data-vv={`${vvTop.toFixed(0)}+${vvHeight.toFixed(0)}@${vvScale.toFixed(2)}/${anchorHeight}`}
    >
      <header className="topbar">
        <div className="topbar-row">
          <div className="wordmark">
            V-Taper Daily
            <small>ADAPTIVE PROTOCOL</small>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {!standalone && (
              <button
                className="iconbtn"
                onClick={toggleFs}
                title={fsActive ? "Exit full screen" : "Full screen"}
                aria-label={fsActive ? "Exit full screen" : "Full screen"}
              >
                {fsActive ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                  </svg>
                )}
              </button>
            )}
            {canInstall && (
              <button className="iconbtn" onClick={() => install()} title="Install app" aria-label="Install app">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 3v12M7 10l5 5 5-5M4 20h16" />
                </svg>
              </button>
            )}
            <button
              className="iconbtn"
              onClick={() => setShowSettings((s) => !s)}
              title="Settings"
              aria-label="Settings"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="3" />
                <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" />
              </svg>
            </button>
            <button
              className="iconbtn"
              onClick={() => set({ dark: !store.dark })}
              title="Invert theme"
              aria-label="Invert theme"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none" />
              </svg>
            </button>
          </div>
        </div>

        {showSettings && (
          <div className="wrap" style={{ paddingTop: 12, paddingBottom: 12, borderBottom: "1px solid var(--line-soft)" }}>
            <div className="field">
              <label htmlFor="startdate">Program start date (week 1 begins)</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  id="startdate"
                  type="date"
                  value={store.startDate ?? ""}
                  onChange={(e) => set({ startDate: e.target.value || null })}
                />
                <button
                  className="btn small"
                  style={{ flex: "none" }}
                  onClick={() => {
                    const d = new Date();
                    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                    set({ startDate: iso });
                  }}
                >
                  Today
                </button>
                {store.startDate && (
                  <button
                    className="btn small"
                    onClick={() => set({ startDate: null })}
                    style={{ flex: "none" }}
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            <div className="field" style={{ marginTop: 10 }}>
              <label htmlFor="paused">Paused days (illness / travel — shifts the clock, keeps your logs)</label>
              <input
                id="paused"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={store.pausedDays}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n >= 0) set({ pausedDays: Math.round(n) });
                }}
              />
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
              {store.profile && (
                <button className="btn small" onClick={() => { setEditProfile(true); setShowSettings(false); }}>
                  Edit profile
                </button>
              )}
              <button
                className="btn small"
                onClick={() => set({ units: store.units === "metric" ? "imperial" : "metric" })}
              >
                Units: {store.units === "metric" ? "kg · cm" : "lb · in"}
              </button>
            </div>
            <p className="muted small" style={{ margin: "8px 0 0" }}>
              The plan auto-repeats every 12 months — same workouts, nutrition re-baselined from your
              latest weight. Full screen: on phones the app takes the whole screen on your first tap
              (the ⛶ button, top right, toggles it); installed on the home screen it always opens
              full-screen like a game. {canInstall
                ? "Tip: use the arrow button (top right) to install this app to your home screen."
                : "Tip: use “Install on your phone” below (or browser menu → Add to Home screen) to install this app."}
            </p>
          </div>
        )}
      </header>

      <main>
        {tab === "today" && <Today onOpenWarmup={() => setWarmupOpen(true)} />}
        {tab === "train" && <Train onOpenWarmup={() => setWarmupOpen(true)} />}
        {tab === "log" && <Log />}
        {tab === "rules" && <Rules />}
      </main>

      {/* Warm-up lives INSIDE Train (and Today) — 4 bottom tabs, no 5th toggle.
          The sheet stays mounted while closed, so a started timer keeps counting
          in the background and still auto-checks its step when it hits zero. */}
      <Warmup
        open={warmupOpen}
        onClose={() => setWarmupOpen(false)}
        onTimerState={setWuTimer}
      />
      {!warmupOpen && wuTimer && (
        <button
          className="wupill"
          onClick={() => setWarmupOpen(true)}
          aria-label="Warm-up timer running — open the guided warm-up"
        >
          <span className="wupill-clock">{Math.floor(wuTimer.left / 60)}:{String(wuTimer.left % 60).padStart(2, "0")}</span>
          <span>Warm-up running — {wuTimer.label}</span>
        </button>
      )}

      <nav className="tabbar">
        <div className="tabbar-inner">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`tab${tab === t.id ? " active" : ""}`}
              onClick={() => {
                if (logDraftGuard.dirty && t.id !== "log") setPendingTab(t.id);
                else setTab(t.id);
              }}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
      </nav>

      {pendingTab && logDraftGuard.dirty && (
        <div className="sheet" role="dialog" aria-modal="true" aria-label="Uncommitted week entries" ref={guardSheetRef}>
          <div className="sheet-inner">
            <div className="sheet-head">
              <div>
                <div className="kicker">Weekly log</div>
                <div style={{ fontWeight: 900, fontSize: 13, textTransform: "uppercase", letterSpacing: "0.12em", marginTop: 1 }}>
                  Uncommitted entries
                </div>
              </div>
              <button className="iconbtn" onClick={() => setPendingTab(null)} title="Close" aria-label="Close">✕</button>
            </div>
            <div className="wrap">
              <div className="card">
                <div className="card-pad">
                  <p style={{ margin: 0, fontSize: 13.5 }}>
                    The Log tab has uncommitted week entries. Save or discard them before leaving —
                    nothing is lost silently.
                  </p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                    <button className="btn solid" onClick={() => { logDraftGuard.save?.(); setPendingTab(null); setTab(pendingTab); }}>Save & leave</button>
                    <button className="btn" onClick={() => { setPendingTab(null); setTab(pendingTab); }}>Discard & leave</button>
                    <button className="btn" onClick={() => setPendingTab(null)}>Stay</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {updateReady && (
        <div className="toast" role="status" aria-live="polite" style={{ animation: "none", display: "flex", gap: 10, alignItems: "center" }}>
          <span>Update ready</span>
          <button className="btn small" onClick={applyUpdate} style={{ flex: "none" }}>Refresh</button>
        </div>
      )}

      {fsHint && (
        <div className="toast" role="status" aria-live="polite" style={{ animation: "none", display: "flex", gap: 10, alignItems: "center" }}>
          <span>{fsHint}</span>
          <button className="btn small" onClick={() => setFsHint("")} style={{ flex: "none" }}>Got it</button>
        </div>
      )}

      {dayToast && (
        <div className="toast" role="status" aria-live="polite" style={{ animation: "none", display: "flex", gap: 10, alignItems: "center" }}>
          <span>{dayToast}</span>
          <button className="btn small" onClick={() => setDayToast("")} style={{ flex: "none" }}>Got it</button>
        </div>
      )}

      {(needsOnboarding || editProfile) && (
        <Onboarding editing={editProfile} onDone={() => setEditProfile(false)} />
      )}
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}





