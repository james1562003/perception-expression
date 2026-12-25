
"use client";

import { useEffect, useRef, useState } from "react";
import { useStore, exportJson, parseImport, type WeeklyEntry } from "@/lib/store";
import { useToday } from "@/lib/useToday"; // v5.1.1 · Job 2.3 — temporal reactivity
import {
  P,
  phaseForWeek,
  ratioOf,
  templateWeek,
  cycleOf,
} from "@/lib/planner";
import { fuelPlan, bfScheduler } from "@/lib/nutrition";
import { computeProfileSync } from "@/lib/sync";
import { calibrationSummary, calibrationExport } from "@/lib/calibration"; // v4.8.1 · Job 2 — field-calibration instrumentation
import {
  GRID_KEYS,
  draftIsDirty,
  stagedValue,
  commitPatch,
  logDraftGuard,
  type WeeklyDraft,
  type GridKey,
} from "@/lib/weeklyDraft";
import { profileReviewDue, PROFILE_REVIEW_WEEKS } from "@/lib/profile";
import {
  BF_INTERVALS,
  weightToDisplay, weightFromDisplay, lengthToDisplay, lengthFromDisplay,
  weightUnit, lengthUnit,
} from "@/lib/profile";
import { useSheetFocus } from "./ui"; // v4.8.1 · Job 1.2 — modal focus + toast aria
import ScienceDisclosure from "./ScienceSheet"; // v5.0.2 pre-publish · Job 2 — progressive disclosure
import { EQUIPMENT_BY_ID } from "@/lib/equipment"; // v5.1.0 · the set-log CSV's canonical equipment column

type FieldDef = { key: GridKey; label: string; step: number; kind: "weight" | "length" | "kcal" | "pct" };

/* v4.8 · Jobs A1 + G5 — the weekly grid gains Neck and Hip rows (kind length)
   so monthly tape re-measures become a living series, and every grid edit is
   STAGED (component state) until “Save week” commits the whole week atomically.
   The retired manual-estimate button is GONE (A3): the Navy estimate
   auto-derives from the grid every week — a derived value must never be
   stored as a stated reading. */
const FIELDS: FieldDef[] = [
  { key: "weight", label: "Avg weight", step: 0.1, kind: "weight" },
  { key: "waist", label: "Waist", step: 0.5, kind: "length" },
  { key: "neck", label: "Neck", step: 0.5, kind: "length" },
  { key: "hip", label: "Hip (female eq.)", step: 0.5, kind: "length" },
  { key: "shoulders", label: "Shoulders", step: 0.5, kind: "length" },
  { key: "chest", label: "Chest", step: 0.5, kind: "length" },
  { key: "arm", label: "Arm (flexed)", step: 0.5, kind: "length" },
  { key: "thigh", label: "Thigh", step: 0.5, kind: "length" },
  { key: "bf", label: "Body fat % (monthly)", step: 0.5, kind: "pct" },
  { key: "kcal", label: "Avg kcal eaten/day (optional)", step: 10, kind: "kcal" },
];

/* Inline-SVG sparkline — zero deps, black & white, spans ALL program years. */
function Spark({ title, points, unit }: { title: string; points: { w: number; v: number }[]; unit: string }) {
  if (points.length < 2) return null;
  const xs = points.map((p) => p.w);
  const ys = points.map((p) => p.v);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const W = 300, H = 56, pad = 6;
  const sx = (w: number) => (maxX === minX ? W / 2 : pad + ((w - minX) / (maxX - minX)) * (W - 2 * pad));
  const sy = (v: number) => (maxY === minY ? H / 2 : H - pad - ((v - minY) / (maxY - minY)) * (H - 2 * pad));
  const line = points.map((p) => `${sx(p.w).toFixed(1)},${sy(p.v).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  const delta = last.v - points[0].v;
  const fmt = (v: number) => (Math.round(v * 100) / 100).toString();
  return (
    <div style={{ marginBottom: 12 }}>
      <div className="rowline" style={{ marginTop: 0 }}>
        <span>{title}</span>
        <b>
          {fmt(last.v)} {unit}
          <span className="muted small"> ({delta >= 0 ? "+" : ""}{fmt(delta)} since W{points[0].w})</span>
        </b>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: 56, display: "block" }} role="img" aria-label={`${title} trend`}>
        <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={sx(last.w)} cy={sy(last.v)} r="3.5" fill="currentColor" />
      </svg>
    </div>
  );
}

export default function Log() {
  const { store, setWeekly, replace, set } = useStore();
  // v5.1.1 · Job 2.3 — the week selector reads the TEMPORAL clock (was a
  // mount-time computedWeek capture: Sunday night → Monday morning left the
  // Log tab showing the finished week while the program had advanced).
  const t = useToday();
  const cw = store.startDate ? t.absWeek : null;
  const [week, setWeek] = useState(cw ?? 1); // absolute week
  const [toast, setToast] = useState("");
  const [confirmLeave, setConfirmLeave] = useState<null | "week">(null);
  // v4.8.1 · Job 1.2 — the week-switch prompt traps focus and returns it to
  // the stepper button that was tapped.
  const leaveSheetRef = useSheetFocus<HTMLDivElement>(confirmLeave != null);
  const fileRef = useRef<HTMLInputElement>(null);
  const u = store.units;
  const maxWeek = (cw ?? 52) + 4;
  const phase = phaseForWeek(week);
  const entry = store.weekly[week] ?? {};
  const ratio = ratioOf(entry);
  const sched = store.profile ? bfScheduler(store.profile, store.weekly, week) : null;
  const plan = store.profile
    ? fuelPlan({ profile: store.profile, absWeek: week, isRestDay: false, weekly: store.weekly, modeSince: store.modeSince, profileSync: store.profileSync ?? null })
    : null;

  /* ---- v4.8 · Job G5 — the weekly-log DRAFT-COMMIT ----
     The grid stages edits in component state only. “Save week” commits the
     whole week atomically (one store write — engine reads, CSV export and the
     JSON backup can never see an uncommitted value); “Discard” restores the
     stored values exactly; a week-switch with a dirty grid prompts; Enter
     commits. Everything OUTSIDE the grid (the bf-interval selector, backup,
     review-sync) keeps live persistence. */
  const [draft, setDraft] = useState<WeeklyDraft | null>(null);
  const dirty = draftIsDirty(draft, entry);

  // register the App-level dirty guard (tab-leave prompts — never silent loss)
  useEffect(() => {
    logDraftGuard.dirty = dirty;
    logDraftGuard.save = () => { commitWeek(); };
    return () => { logDraftGuard.dirty = false; logDraftGuard.save = null; logDraftGuard.discard = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, draft, entry, week, store]);

  // v5.1.1 · THE WEEK-ROLLOVER AUTO-ADVANCE (Sunday night → Monday morning):
  // when the clock advances the program week while the Log tab is open, the
  // selector follows — but ONLY while the grid is clean and the view was
  // still on the old current week. A dirty grid (uncommitted measurements) is
  // NEVER yanked: the draft-commit guard stays the sole authority for week
  // switches, and a user reviewing an old week is left exactly where they are.
  const lastRealWeek = useRef<number | null>(null);
  useEffect(() => {
    if (!t.ready || !store.startDate) return;
    const cur = t.absWeek;
    const prev = lastRealWeek.current;
    lastRealWeek.current = cur;
    if (prev != null && prev !== cur && week === prev && !dirty) {
      setWeek(cur);
    }
  }, [t.seq]);

  const say = (msg: string) => { setToast(msg); setTimeout(() => setToast(""), 2500); };

  const displayValue = (f: FieldDef): string => {
    const v = stagedValue(draft, entry, f.key);
    if (v == null) return "";
    const conv = f.kind === "weight" ? weightToDisplay(v, u) : f.kind === "length" ? lengthToDisplay(v, u) : v;
    return String(Math.round(conv * 10) / 10);
  };
  const unitLabel = (f: FieldDef) =>
    f.kind === "weight" ? weightUnit(u) : f.kind === "length" ? lengthUnit(u) : f.kind === "pct" ? "%" : "kcal";
  const onChange = (f: FieldDef, raw: string) => {
    setDraft((d0) => {
      const d: WeeklyDraft = d0 ?? { week, values: {} };
      if (raw === "") {
        // cleared — stage undefined (removes the key on commit)
        return { ...d, values: { ...d.values, [f.key]: undefined } };
      }
      const n = Number(raw);
      if (!Number.isFinite(n)) return d;
      const stored = f.kind === "weight" ? weightFromDisplay(n, u) : f.kind === "length" ? lengthFromDisplay(n, u) : n;
      return { ...d, values: { ...d.values, [f.key]: Math.round(stored * 100) / 100 } };
    });
  };
  const commitWeek = () => {
    if (!draft || !dirty) return;
    setWeekly(week, commitPatch(draft)); // ONE store write — atomic
    setDraft(null);
    say(`Week ${templateWeek(week)} saved`);
  };
  const discardWeek = () => {
    setDraft(null);
    say("Edits discarded — stored values restored");
  };
  const guardedSetWeek = (next: number) => {
    if (dirty) { setConfirmLeave("week"); return; }
    setWeek(next);
  };

  const weeksWithData = Object.keys(store.weekly)
    .map(Number)
    .filter((w) => Object.values(store.weekly[w] ?? {}).some((v) => v !== undefined && v !== null))
    .sort((a, b) => a - b);

  const copyCsv = async () => {
    const rows = [
      "year,week,phase,avg_weight_kg,waist_cm,neck_cm,hip_cm,shoulders_cm,sw_ratio,chest_cm,arm_cm,thigh_cm,bodyfat_pct,avg_kcal",
      ...weeksWithData.map((w) => {
        const e = store.weekly[w];
        const p = phaseForWeek(w);
        const r = e.shoulders && e.waist ? (e.shoulders / e.waist).toFixed(2) : "";
        return [cycleOf(w), templateWeek(w), p.id, e.weight ?? "", e.waist ?? "", e.neck ?? "", e.hip ?? "", e.shoulders ?? "", r, e.chest ?? "", e.arm ?? "", e.thigh ?? "", e.bf ?? "", e.kcal ?? ""].join(",");
      }),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(rows);
      say("Copied CSV");
    } catch {
      say("Copy failed — select table manually");
    }
  };

  /* ---- v5.1.0 · the set-log CSV — what the user ACTUALLY did. One row per
     logged set: the canonical exercise, the canonical whitelist equipment
     (name resolved from the id stamp; legacy entries fall back to the
     canonical mapping), the substitute actually used (the eq/sub stamp the
     Train tab records at logging time), then kg × reps @ RIR. */
  const copySetLogCsv = async () => {
    const rows = [
      "year,week,day,slot,exercise,equipment,substitute,set_no,kg,reps,rir",
    ];
    const keys = Object.keys(store.sets).sort((a, b) => {
      const ka = a.replace(/^G\|/, "").split("|");
      const kb = b.replace(/^G\|/, "").split("|");
      return Number(ka[0]) - Number(kb[0]) || ka[1].localeCompare(kb[1]) || Number(ka[2]) - Number(kb[2]);
    });
    for (const k of keys) {
      const [w, d, i] = k.replace(/^G\|/, "").split("|");
      const dayKey = (["MON","TUE","WED","THU","FRI","SAT","SUN"] as const).includes(d as any) ? (d as any) : undefined;
      const ex = dayKey ? phaseForWeek(Number(w)).days[dayKey]?.[Number(i)] : undefined;
      const exName = ex?.ex ?? "(logged)";
      (store.sets[k] ?? []).forEach((s, si) => {
        const eqName = (s.eq && EQUIPMENT_BY_ID[s.eq]?.name) || "";
        const esc = (v: string) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
        rows.push([cycleOf(Number(w)), templateWeek(Number(w)), d, i, esc(exName), esc(eqName), esc(s.sub ?? ""), si + 1, s.kg, s.reps, s.rir].join(","));
      });
    }
    try {
      await navigator.clipboard.writeText(rows.join("\n"));
      say("Set-log CSV copied");
    } catch {
      say("Copy failed — select table manually");
    }
  };

  const onImportFile = async (file: File) => {
    const text = await file.text();
    const parsed = parseImport(text);
    if (!parsed) { say("Invalid backup file"); return; }
    replace(parsed);
    say("Backup restored");
  };

  /* ---- v4.8 · Job G2/G4 — the review clock + one-tap sync in the Log tab ---- */
  const pos = t.pos;
  const lastReviewWeek = store.profileSync?.lastReviewWeek ?? 1;
  const review = profileReviewDue(lastReviewWeek, week);
  const syncNow = () => {
    if (!store.profile) return;
    const plan2 = computeProfileSync(store.profile, store.weekly, pos.absWeek);
    if (!plan2.anyChange) { say("Already up to date — profile matches your latest logs"); return; }
    const applied = { ...store.profile };
    for (const f of plan2.fields) {
      if (f.key === "bodyFatPct") {
        applied.bodyFatPct = f.value;
        applied.bfAbsWeek = f.week;
      } else {
        (applied as Record<string, unknown>)[f.key] = f.value;
      }
    }
    set({ profile: applied, profileSync: { lastReviewWeek: pos.absWeek } });
    say(plan2.notes.join(" · "));
  };

  /* ---- v4.8.1 · Job 2 — Engine-vs-reality review card + calibration export ----
     Strictly additive, read-only surfaces over the frozen engine. The card
     is collapsed by default; the export is a generated artifact (never stored,
     never imported as a backup — it is not a store file). */
  const calibration = store.profile
    ? calibrationSummary({ profile: store.profile, weekly: store.weekly, modeSince: store.modeSince, profileSync: store.profileSync ?? null })
    : null;
  const exportCalibration = () => {
    if (!store.profile) return;
    const payload = calibrationExport({ profile: store.profile, weekly: store.weekly, modeSince: store.modeSince, profileSync: store.profileSync ?? null });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vtaper-calibration-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    say("Calibration export downloaded");
  };

  return (
    <div className="wrap">
      <div className="stepper">
        <button onClick={() => guardedSetWeek(Math.max(1, week - 1))} disabled={week <= 1} aria-label="Previous week">‹</button>
        <div className="mid">
          <div style={{ fontWeight: 900, fontSize: 17, lineHeight: 1.1 }}>
            WEEK {templateWeek(week)}{dirty ? <span title="Uncommitted edits" aria-label="Week has uncommitted edits"> ●</span> : ""}<span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>/52{cycleOf(week) > 1 ? ` · Y${cycleOf(week)}` : ""}</span>
          </div>
          <div className="muted" style={{ fontSize: 10.5, letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: 700 }}>
            {phase.shortName}
          </div>
        </div>
        <button onClick={() => guardedSetWeek(Math.min(maxWeek, week + 1))} disabled={week >= maxWeek} aria-label="Next week">›</button>
      </div>

      <div className="card">
        <div className="card-title">
          Weekly log — week {templateWeek(week)}{cycleOf(week) > 1 ? ` (year ${cycleOf(week)})` : ""}
          {dirty && <span className="chip solid" title="Uncommitted edits">● draft</span>}
        </div>
        <div className="card-pad">
          <div className="grid2">
            {FIELDS.map((f) => (
              <div className="field" key={f.key}>
                <label>{f.label} ({unitLabel(f)})</label>
                <input
                  type="number"
                  step={f.step}
                  inputMode="decimal"
                  placeholder="—"
                  value={displayValue(f)}
                  onChange={(e) => onChange(f, e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commitWeek(); } }}
                />
              </div>
            ))}
          </div>
          {/* ---- v4.8 · Job G5 — Save / Discard (the explicit weekly-log commit) ---- */}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10, alignItems: "center" }}>
            <button className="btn solid" onClick={commitWeek} disabled={!dirty}>Save week</button>
            <button className="btn" onClick={discardWeek} disabled={!draft}>Discard</button>
            <span className="muted small">
              {dirty
                ? "Uncommitted edits — staged locally; nothing reads them until you save."
                : draft
                  ? "No changes vs stored values."
                  : "Edits are staged; “Save week” commits the whole week at once. Enter also saves."}
            </span>
          </div>
          {/* v5.0.2 pre-publish · Job 2 — one decision line inline; the full
              mechanics (TDEE learning, calibration, routing, freshness — the
              complete original text) one tap behind the sheet. */}
          <p className="muted small" style={{ margin: "8px 0 0" }}>
            The weight trend drives everything — TDEE learning, rate calibration, mode routing; logging
            your actual intake (even roughly) upgrades the TDEE estimate to high confidence. Re-log body
            fat at your chosen interval below.
          </p>
          <ScienceDisclosure topic="weeklyLog" label="what the weekly log drives" />
          {store.profile && (
            <div className="field" style={{ marginTop: 10 }}>
              <label>Body-fat re-measurement interval</label>
              <div className="seg wide">
                {BF_INTERVALS.map((it) => (
                  <button
                    key={it.weeks}
                    className={(store.profile?.bfIntervalWeeks ?? 4) === it.weeks ? "on" : ""}
                    onClick={() => set({ profile: { ...store.profile!, bfIntervalWeeks: it.weeks } })}
                  >
                    {it.label}
                  </button>
                ))}
              </div>
              <p className="muted small" style={{ margin: "6px 0 0" }}>
                {BF_INTERVALS.find((x) => x.weeks === (store.profile?.bfIntervalWeeks ?? 4))?.hint ?? BF_INTERVALS[2].hint}.
                Weekly logging is fine — readings are median-smoothed and state changes need concordant readings.
              </p>
              {sched && (
                <p className="small" style={{ margin: "6px 0 0", fontWeight: sched.grade === "stale" || sched.grade === "overdue" ? 700 : 400 }}>
                  {sched.grade === "no-data" ? "No body-fat reading yet. " : `Last reading: week ${sched.lastBfWeek ?? "—"}. `}
                  {sched.nextDueWeek != null ? `Next due ≈ week ${sched.nextDueWeek}. ` : ""}
                  {sched.weeksOverdue > 0 ? `${sched.weeksOverdue} week${sched.weeksOverdue === 1 ? "" : "s"} overdue — non-blocking, but a fresh reading sharpens everything. ` : ""}
                  Grade: {sched.grade}.
                </p>
              )}
            </div>
          )}
          {store.profile && (
            /* ---- v4.8 · Job G2/G4 — the profile review row (non-blocking) ---- */
            <div className="rowline" style={{ marginTop: 10, alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span>Profile review{review.overdue ? <b> — {review.weeksOverdue} wk overdue</b> : review.due ? " — due" : ""}</span>
              <button className="btn small" style={{ flex: "none" }} onClick={syncNow}>Sync profile from latest logs</button>
              <span className="muted small">every {PROFILE_REVIEW_WEEKS} wk · last reviewed W{lastReviewWeek} · next ≈ W{review.nextDueWeek}</span>
            </div>
          )}
          {store.profile && (
            <div className="field" style={{ marginTop: 10 }}>
              <label>Measure under the same conditions every time (±3–4% method error)</label>
              {/* v5.0.2 pre-publish · Job 2 — the five-rule standardization
                  checklist one tap behind the sheet; the error bar (what counts
                  as noise vs progress) stays inline — it is the decision rule. */}
              <ScienceDisclosure topic="tapeMeasure" label="how to measure — the five rules" />
            </div>
          )}
          <div className="rowline" style={{ marginTop: 12 }}>
            <span>Shoulder : waist</span>
            <b style={{ fontSize: 18 }}>
              {ratio ? ratio.toFixed(2) : "—"}
              <span className="muted small"> / direction 1.55+</span>
            </b>
          </div>
          <p className="muted small" style={{ margin: "10px 0 0" }}>
            Shoulders/waist monthly — same day & conditions; ratio auto-computes when both are filled.
            The ratio is a direction, not a deadline: multi-year progress is the honest frame.
          </p>
        </div>
      </div>

      {(() => {
        const numSeries = (key: "weight" | "waist" | "neck") =>
          weeksWithData
            .map((w) => ({ w, v: store.weekly[w]?.[key] }))
            .filter((p): p is { w: number; v: number } => typeof p.v === "number")
            .map((p) => ({ w: p.w, v: key === "weight" ? weightToDisplay(p.v, u) : lengthToDisplay(p.v, u) }));
        const ratioSeries = weeksWithData
          .map((w) => ({ w, v: ratioOf(store.weekly[w] ?? {}) }))
          .filter((p): p is { w: number; v: number } => typeof p.v === "number");
        const wt = numSeries("weight"), ws = numSeries("waist");
        if (wt.length < 2 && ws.length < 2 && ratioSeries.length < 2) return null;
        return (
          <div className="card">
            <div className="card-title">Trends — all years</div>
            <div className="card-pad">
              <Spark title={`Body weight (${weightUnit(u)})`} points={wt} unit={weightUnit(u)} />
              <Spark title={`Waist (${lengthUnit(u)})`} points={ws} unit={lengthUnit(u)} />
              <Spark title="Shoulder : waist" points={ratioSeries} unit="" />
              <p className="muted small" style={{ margin: "2px 0 0" }}>
                Lifetime view across every macrocycle — the ratio is the hero metric. Direction, not deadline.
              </p>
            </div>
          </div>
        );
      })()}

      {plan && (
        <div className="card">
          <div className="card-title">Auto-adaptation — this week</div>
          <div className="card-pad">
          <ul className="rulelist">
              <li>Mode: <b>{plan.modeLabel}</b> · target band {plan.band.minPct >= 0 ? "+" : ""}{plan.band.minPct}…{plan.band.maxPct >= 0 ? "+" : ""}{plan.band.maxPct}%/wk.</li>
              {/* v5.0.2 pre-publish · Job 2 — same classifier as the Fuel card:
                  safety notes inline (M3), explanatory notes behind the sheet (M2). */}
              {(() => {
                const EXPLANATORY = /^(TDEE |Target body fat |No target set|Body-fat estimate \d|Deficit sized for YOUR weight|Protein pacing honesty note|Add a waist measurement|Year )/;
                const isExplain = (n: string) => EXPLANATORY.test(n) || /estimate unavailable|female profile/i.test(n);
                const explain = plan.notes.filter(isExplain);
                const safety = plan.notes.filter((n) => !isExplain(n));
                return (
                  <>
                    {safety.map((n, i) => <li key={`s${i}`}>{n}</li>)}
                    {explain.length > 0 && (
                      <li style={{ listStyle: "none", marginLeft: -18 }}>
                        <ScienceDisclosure topic="fuelNotes" label="TDEE learning, routing, deficit sizing, the tape tier, pacing">
                          {explain.map((n, i) => (
                            <p key={i} className="muted small" style={{ margin: "6px 0 0" }}>{n}</p>
                          ))}
                        </ScienceDisclosure>
                      </li>
                    )}
                  </>
                );
              })()}
              {plan.adjustReason && <li><b>{plan.adjustReason}</b></li>}
            </ul>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-title">
          History
          <button className="btn small" onClick={copyCsv}>Copy CSV</button>
        </div>
        {weeksWithData.length === 0 ? (
          <div className="card-pad muted small">No entries yet — log week 1 to start the history.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="logtable">
              <thead>
                <tr><th>Y</th><th>Wk</th><th>Ph</th><th>Wt ({weightUnit(u)})</th><th>Waist ({lengthUnit(u)})</th><th>Neck</th><th>Shld</th><th>S:W</th><th>BF%</th></tr>
              </thead>
              <tbody>
                {weeksWithData.map((w) => {
                  const e = store.weekly[w];
                  const p = phaseForWeek(w);
                  const r = ratioOf(e);
                  return (
                    <tr key={w}>
                      <td>{cycleOf(w)}</td>
                      <td>{templateWeek(w)}</td>
                      <td>{p.id}</td>
                      <td>{e.weight != null ? Math.round(weightToDisplay(e.weight, u) * 10) / 10 : "—"}</td>
                      <td>{e.waist != null ? Math.round(lengthToDisplay(e.waist, u) * 10) / 10 : "—"}</td>
                      <td>{e.neck != null ? Math.round(lengthToDisplay(e.neck, u) * 10) / 10 : "—"}</td>
                      <td>{e.shoulders != null ? Math.round(lengthToDisplay(e.shoulders, u) * 10) / 10 : "—"}</td>
                      <td>{r ? r.toFixed(2) : "—"}</td>
                      {/* v4.8 · Job A drift-guard: a week with neck+waist but no
                          STORED bf shows an EMPTY BF% cell here while the Fuel card
                          shows the tape-derived estimate — derived values are
                          never stored as readings. */}
                      <td>{e.bf != null ? e.bf : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {calibration && (
        /* ---- v4.8.1 · Job 2.2 — Engine vs reality (collapsed by default) ---- */
        <details className="acc">
          <summary>Engine vs reality — last 8 weeks</summary>
          <div className="acc-body">
            <ul className="rulelist">
              <li>Weeks with a computable residual: <b>{calibration.weeks}</b>{calibration.windowWeeks ? ` (of the last ${calibration.windowWeeks} logged)` : ""}.</li>
              <li>Mean absolute residual: <b>{calibration.meanAbsResidualKg != null ? `${calibration.meanAbsResidualKg} kg/wk` : "— needs weeks that log weight AND intake"}</b>.</li>
              <li>Weeks inside the predicted band: <b>{calibration.inBandShare != null ? `${Math.round(calibration.inBandShare * 100)}%` : "—"}</b>.</li>
              <li>TDEE estimate drift over the window: <b>{calibration.tdeeDriftKcal != null ? `${calibration.tdeeDriftKcal > 0 ? "+" : ""}${calibration.tdeeDriftKcal} kcal` : "—"}</b>.</li>
              <li>Data-grade trend: <b>{calibration.gradeTrend || "—"}</b>.</li>
            </ul>
            <p className="muted small" style={{ margin: "8px 0 0" }}>{calibration.honesty}</p>
          </div>
        </details>
      )}

      <div className="card">
        <div className="card-title">Backup & restore</div>
        <div className="card-pad">
          <p className="muted small" style={{ margin: "0 0 10px" }}>
            All data lives on this device. Export a full JSON backup (profile, checks, notes, logs —
            committed values only; staged grid drafts are never exported) before clearing browser
            data or switching phones. The calibration export is a separate, read-only artifact —
            engine predictions vs your logged outcomes, for the field protocol; importing it as a
            backup is rejected (it is not a store file).
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn" onClick={() => { exportJson(store); set({ lastBackupAt: new Date().toISOString() }); say("Backup downloaded"); }}>Export JSON</button>
            <button className="btn" onClick={() => fileRef.current?.click()}>Import JSON</button>
            {/* v4.8.1 · Job 2.1 — the second export button: predictions vs outcomes */}
            <button className="btn" onClick={exportCalibration}>Calibration export (JSON)</button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onImportFile(f);
                e.target.value = "";
              }}
            />
          </div>
          <div className="rowline" style={{ marginTop: 10 }}>
            <span>Last backup</span>
            <b>{store.lastBackupAt ? new Date(store.lastBackupAt).toLocaleString() : "never — export one now"}</b>
          </div>
          {!store.lastBackupAt && weeksWithData.length > 4 && (
            <p className="small" style={{ margin: "8px 0 0", fontWeight: 700 }}>
              You have {weeksWithData.length} weeks of logs and no backup. One tap protects years of data.
            </p>
          )}
          <div className="rowline" style={{ alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span>Structured set logs</span>
            <b style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {Object.keys(store.sets).length} exercises logged
              {/* v5.1.0 · the set-log CSV — reflects what the user actually
                  did, canonical equipment + substitute included. */}
              <button className="btn small" style={{ flex: "none", minHeight: 44 }} onClick={copySetLogCsv} aria-label="Copy set-log CSV with equipment and substitutes">
                Copy set-log CSV
              </button>
            </b>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-title">Measurement routine</div>
        <div className="card-pad">
          <ul className="rulelist">
            {P.routine.map((r, i) => <li key={i}>{r}</li>)}
          </ul>
        </div>
      </div>

      {/* ---- v4.8 · Job G5 — the dirty-grid prompt (week switch): never silent loss ---- */}
      {confirmLeave === "week" && (
        <div className="sheet" role="dialog" aria-modal="true" aria-label="Uncommitted week entries" ref={leaveSheetRef}>
          <div className="sheet-inner">
            <div className="sheet-head">
              <div>
                <div className="kicker">Weekly log</div>
                <div style={{ fontWeight: 900, fontSize: 13, textTransform: "uppercase", letterSpacing: "0.12em", marginTop: 1 }}>
                  Uncommitted entries
                </div>
              </div>
            </div>
            <div className="wrap">
              <div className="card">
                <div className="card-pad">
                  <p style={{ margin: 0, fontSize: 13.5 }}>
                    This week’s grid has uncommitted edits. Save them first — or discard — before
                    switching weeks. Nothing is lost silently.
                  </p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                    <button className="btn solid" onClick={() => { commitWeek(); setConfirmLeave(null); setWeek(week); }}>Save & stay</button>
                    <button className="btn" onClick={() => { setDraft(null); setConfirmLeave(null); }}>Discard edits</button>
                    <button className="btn" onClick={() => setConfirmLeave(null)}>Stay</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* v4.8.1 · Job 1.2 — the Log toast is announced (same contract as the
          App toasts): role=status + aria-live=polite. */}
      {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}
    </div>
  );
}
