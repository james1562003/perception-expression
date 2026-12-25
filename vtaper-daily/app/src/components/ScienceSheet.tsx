"use client";

import { useState, type ReactNode } from "react";
import { useSheetFocus } from "./ui";
import { SCIENCE_SHEETS, type ScienceTopic } from "./scienceSheets";

/* v5.0.2 pre-publish · Job 2 — THE reusable disclosure affordance.
   One pattern, not per-screen hacks: a labelled button (≥44×44 real hit
   area, aria-label names its topic) opens the app's existing full-screen
   sheet; the existing focus-trap hook (useSheetFocus) makes focus enter
   the sheet, cycle inside it, and RETURN to the opening button on close.
   The sheet carries the relocated derivation, the cited sources as live
   links with confidence flags, and an explicit "what this does NOT change"
   list. Sheet bytes are the app's own (offline); links open live-web.
   LAYERING: the sheet uses .sheet--over (z-index above the onboarding
   dialog) so it can open from INSIDE the onboarding consent panel and
   close without dismissing it; the inner trap stops Tab from bubbling to
   the enclosing dialog (ui.tsx). Staged form values live in the parent's
   state and are untouched by open/close. */
export default function ScienceDisclosure({
  topic,
  label,
  children,
}: {
  topic: ScienceTopic;
  label: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const sheetRef = useSheetFocus<HTMLDivElement>(open);
  const def = SCIENCE_SHEETS[topic];

  return (
    <>
      <button
        type="button"
        className="btn"
        style={{ minHeight: 44, minWidth: 44, marginTop: 10 }}
        aria-label={`Science & sources: ${label}`}
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true" style={{ fontSize: 13, lineHeight: 1 }}>ⓘ</span>
        Science &amp; sources — {label}
      </button>

      {open && (
        <div className="sheet sheet--over" role="dialog" aria-modal="true" aria-label={def.title} ref={sheetRef}>
          <div className="sheet-inner">
            <div className="sheet-head">
              <div style={{ minWidth: 0 }}>
                <div className="kicker">{def.kicker}</div>
                <div
                  style={{
                    fontWeight: 900,
                    fontSize: 13,
                    textTransform: "uppercase",
                    letterSpacing: "0.12em",
                    lineHeight: 1.3,
                    marginTop: 1,
                  }}
                >
                  {def.title}
                </div>
              </div>
              <button className="iconbtn" onClick={() => setOpen(false)} title="Close" aria-label="Close science sheet">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M5 5l14 14M19 5L5 19" />
                </svg>
              </button>
            </div>
            <div className="wrap">
              <div className="card">
                <div className="card-pad">
                  <p className="small" style={{ margin: "0 0 12px", fontWeight: 700 }}>{def.intro}</p>
                  {def.sections.map((s, i) => (
                    <div key={i} style={{ marginBottom: 14 }}>
                      <div style={{ fontWeight: 900, fontSize: 12, marginBottom: 4 }}>{s.head}</div>
                      <div className="small" style={{ marginTop: 2 }}>{s.body}</div>
                    </div>
                  ))}
                  {children ? (
                    <div style={{ marginBottom: 14 }}>
                      <div style={{ fontWeight: 900, fontSize: 12, marginBottom: 4 }}>Your live engine notes (verbatim)</div>
                      {children}
                    </div>
                  ) : null}
                  <div style={{ borderTop: "1px solid var(--line-soft)", marginTop: 4, paddingTop: 10 }}>
                    <div style={{ fontWeight: 900, fontSize: 12, marginBottom: 6 }}>What this does NOT change</div>
                    <ul className="rulelist">
                      {def.notChange.map((t, i) => (
                        <li key={i} className="muted small" style={{ margin: 0 }}>{t}</li>
                      ))}
                    </ul>
                  </div>
                  <button className="btn solid" style={{ marginTop: 12 }} onClick={() => setOpen(false)}>Close</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
