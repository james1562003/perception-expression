
"use client";

import { useEffect, useRef, useState } from "react";
import { useStore } from "@/lib/store";
import { useToday } from "@/lib/useToday"; // v5.1.1 · Job 2.2 — temporal reactivity
import { Check } from "./ui";
import {
  DAYS,
  DAY_LABEL,
  dayHeaderFor,
  deloadSr,
  phaseForWeek,
  sessionSets,
  weekNoteFor,
  weekTypeFor,
  templateWeek,
  cycleOf,
  type DayKey,
  type Exercise,
} from "@/lib/planner";
import {
  adjustRest,
  adjustRir,
  e1rm,
  sessionTonnage,
  suggestNext,
  yearPrescription,
} from "@/lib/progression";
import { warmupFor } from "@/lib/warmup";
import { equipmentDisplayName, substituteFor, equipmentFor } from "@/lib/equipment"; // v5.1.0 · the equipment substitution system
import Equipment from "./Equipment";

export default function Train({ onOpenWarmup }: { onOpenWarmup: () => void }) {
  const { store, set, toggleCheck, addSet, updateSet, removeSet, setNote } = useStore();
  // v5.1.1 · Job 2.2 — the week/day selectors follow the TEMPORAL clock, not
  // a mount-time capture. The follow effect below advances the view across a
  // midnight (or week) rollover ONLY while it is still "on today" — a user
  // browsing another week or day is never yanked.
  const t = useToday();
  const cw = store.startDate ? t.absWeek : null;
  const [week, setWeek] = useState(cw ?? 1); // ABSOLUTE week — runs beyond 52 forever
  const [day, setDay] = useState<DayKey>(cw ? t.dayKey : "MON");
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  // v5.1.0 · the gym-equipment editor sheet (the realization moment is
  // mid-session — see the Job 1 UX analysis; one persistent affordance).
  const [equipOpen, setEquipOpen] = useState(false);

  // v5.1.1 · THE ZOMBIE-DAY GUARD (the Monday-night → Tuesday-morning case):
  // when the clock detects a rollover while Train is open, the current
  // session view re-derives — but only if the view was still sitting on the
  // (pre-rollover) real day/week. A browsed-away view (planning next week,
  // reviewing last week) is left exactly where the user put it.
  const lastReal = useRef<{ week: number; day: DayKey } | null>(null);
  useEffect(() => {
    if (!t.ready) return;
    const cur = { week: t.absWeek, day: t.dayKey };
    const prev = lastReal.current;
    lastReal.current = cur;
    if (prev && (prev.week !== cur.week || prev.day !== cur.day)) {
      if (week === prev.week && day === prev.day) {
        setWeek(cur.week);
        setDay(cur.day);
      }
    }
  }, [t.seq]);

  const maxWeek = (cw ?? 52) + 4; // browse ahead a few weeks for planning
  const tWeek = templateWeek(week);
  const year = cycleOf(week);
  const yp = yearPrescription(year);

  /* v5.0.0 — ONE training method, no selector: the rendered session is a
     pure function of the browsed absolute week (phase/week-type from the
     frozen clock). Identical for every body and every nutrition mode. */
  const phase = phaseForWeek(week);
  const wtype = weekTypeFor(week);
  const deload = wtype === "Deload";
  const note = weekNoteFor(week);
  const head = dayHeaderFor(day);
  const list: Exercise[] = phase.days[day] ?? [];
  const wu = warmupFor(day);
  const slotKey = (w: number, d: DayKey, i: number) => `${w}|${d}|${i}`;

  const dayDone = (d: DayKey) =>
    (phase.days[d] ?? []).every((_, i) => store.checks[slotKey(week, d, i)]) &&
    (phase.days[d] ?? []).length > 0;

  return (
    <div className="wrap">
      {/* ---- week stepper (infinite — the template repeats every 52 weeks) ---- */}
      <div className="stepper">
        <button onClick={() => setWeek(Math.max(1, week - 1))} disabled={week <= 1} aria-label="Previous week">‹</button>
        <div className="mid">
          <div style={{ fontWeight: 900, fontSize: 17, lineHeight: 1.1 }}>
            WEEK {tWeek}<span className="muted" style={{ fontWeight: 400, fontSize: 12 }}>/52{year > 1 ? ` · Y${year}` : ""}</span>
          </div>
          <div className="muted" style={{ fontSize: 10.5, letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: 700 }}>
            {phase.shortName}
          </div>
        </div>
        <button onClick={() => setWeek(Math.min(maxWeek, week + 1))} disabled={week >= maxWeek} aria-label="Next week">›</button>
      </div>

      <div style={{ display: "flex", gap: 6, margin: "10px 0 14px", flexWrap: "wrap", alignItems: "center" }}>
        <span className={`chip ${wtype === "Loading" ? "solid" : "dashed"}`}>{wtype}</span>
        <span className="chip">{yp.label}</span>
        {/* v5.1.0 · the gym-equipment entry point — placed HERE (the Train
            header strip) by the Job 1 UX analysis: the realization moment
            ("my gym lacks this machine") happens mid-session in Train, the
            affordance is persistent across every day/week view at a stable
            position (Fitts's Law), and the 26-item editor stays one tap
            behind it (progressive disclosure). A per-exercise chip was
            rejected: 38 cards × a swap control adds cognitive load and
            blurs the N-exercises-to-1-equipment mapping. */}
        <button
          className="btn small"
          style={{ flex: "none", minHeight: 44, minWidth: 44 }}
          onClick={() => setEquipOpen(true)}
          aria-label="Edit gym equipment availability and substitutes"
          title="Mark gym equipment unavailable and name substitutes"
        >
          🏋 Equipment
        </button>
        {cw != null && cw !== week && (
          <button className="btn small" onClick={() => { setWeek(cw); setDay(t.dayKey); }}>
            Back to today (W{templateWeek(cw)}{cycleOf(cw) > 1 ? ` · Y${cycleOf(cw)}` : ""})
          </button>
        )}
      </div>

      <Equipment open={equipOpen} onClose={() => setEquipOpen(false)} />

      <div className="banner" style={{ fontSize: 11 }}>
        <b>{yp.label}:</b> {yp.note}
      </div>

      {note && <div className="banner" style={{ fontSize: 11 }}>{note}</div>}
      {deload && (
        <div className="banner">
          Deload — sets below are already halved · load −10–15% · RIR ≥ 4 · warm-up unchanged
        </div>
      )}

      {/* ---- day selector ---- */}
      <div className="days">
        {DAYS.map((d) => (
          <button
            key={d}
            className={[
              "daybtn",
              d === day ? "active" : "",
              dayDone(d) && d !== day ? "done" : "",
              cw === week && t.dayKey === d && d !== day ? "today" : "",
              d === "SUN" ? "rest" : "",
            ].join(" ")}
            onClick={() => { setDay(d); setOpenIdx(null); }}
          >
            {d}
          </button>
        ))}
      </div>

      {day === "SUN" ? (
        <SundayCard shortName={phase.shortName} onOpenWarmup={onOpenWarmup} />
      ) : (
        <div className="card">
          <div className="card-title">
            <span>{DAY_LABEL[day]} — {head?.title}</span>
            <span className="muted">{sessionSets(list, deload)} sets{deload ? " (dl)" : ""}</span>
          </div>
          <div className="card-pad" style={{ paddingTop: 10, paddingBottom: 4 }}>
            <p className="muted small" style={{ margin: 0 }}>{head?.focus}</p>
            <p className="small" style={{ margin: "4px 0 0" }}>
              <b>{head?.duration}</b>
              <span className="muted"> · RIR {deload ? "≥ 4" : "as listed"} · rest as listed</span>
            </p>
            <p className="muted small" style={{ margin: "6px 0 0" }}>
              Then ramp-up sets on the first lifts — never near failure, never counted as working sets.
            </p>
            <button className="btn small solid" style={{ marginTop: 10, flex: "none" }} onClick={onOpenWarmup}>
              ▶ Warm-up · {wu.totalMin}
            </button>
          </div>
          <div>
            {list.map((e, i) => {
              const key = slotKey(week, day, i);
              const done = !!store.checks[key];
              const open = openIdx === i;
              const sr = deload ? deloadSr(e.sr) : e.sr;
              const changed = deload && sr !== e.sr;
              const rir = deload ? "≥ 4" : adjustRir(e.rir, yp.rirShift);
              const rest = deload ? e.rest : adjustRest(e.rest, yp.restFactor);
              const sets = store.sets[key] ?? [];
              // v5.1.0 · the substitution state of THIS slot (pure label —
              // the planner math below never sees it)
              const subState = substituteFor(e.ex, store.equipmentOverrides);
              const displayName = equipmentDisplayName(e.ex, store.equipmentOverrides);
              const eqItem = equipmentFor(e.ex);
              // oldest → newest, up to 3 prior sessions for the stall detector
              const history: typeof sets[] = [];
              for (let w = week - 3; w < week; w++) {
                if (w < 1) continue;
                const prev = store.sets[slotKey(w, day, i)];
                if (prev?.length) history.push(prev);
              }
              const sugg = suggestNext({ ex: e, sets, cycle: year, history });
              const best = sets.reduce((m, s) => Math.max(m, e1rm(s.kg, s.reps)), 0);
              const tonnage = sessionTonnage(sets);

              return (
                <div key={key} className={`exrow${done ? " done" : ""}${open ? " open" : ""}`}>
                  <Check on={done} onClick={() => toggleCheck(key)} label={displayName} />
                  <div className="body" onClick={() => setOpenIdx(open ? null : i)}>
                    <div className="exname">{displayName}</div>
                    <div className="extarget muted small" style={{ marginTop: 1 }}>{e.target}</div>
                    <div className="exmeta">
                      <span><b>{sr}</b>{changed && <span className="muted"> (was {e.sr})</span>}</span>
                      <span>RIR <b>{rir}</b></span>
                      <span>tempo <b>{e.tempo}</b></span>
                      <span>rest <b>{rest === "—" ? "—" : rest + (typeof rest === "number" ? " s" : "")}</b></span>
                    </div>
                    <div className="exdetail" onClick={(ev) => ev.stopPropagation()}>
                      <label>Set log — kg × reps @ RIR</label>
                      {sets.length === 0 && (
                        <p className="muted small" style={{ margin: "2px 0 8px" }}>
                          Log each working set. The app uses these numbers to prescribe the next load (double progression).
                        </p>
                      )}
                      {sets.map((s, si) => (
                        <div key={si} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 6 }}>
                          <span className="muted small" style={{ width: 38, flex: "none" }}>Set {si + 1}</span>
                          <input
                            type="number" inputMode="decimal" step={0.5} placeholder="kg"
                            aria-label={`Set ${si + 1} load`}
                            value={s.kg || ""}
                            onChange={(ev) => updateSet(key, si, { kg: Number(ev.target.value) || 0 })}
                            style={{ width: 64, flex: "none" }}
                          />
                          <span className="muted small">×</span>
                          <input
                            type="number" inputMode="numeric" step={1} placeholder="reps"
                            aria-label={`Set ${si + 1} reps`}
                            value={s.reps || ""}
                            onChange={(ev) => updateSet(key, si, { reps: Number(ev.target.value) || 0 })}
                            style={{ width: 60, flex: "none" }}
                          />
                          <span className="muted small">@</span>
                          <input
                            type="number" inputMode="decimal" step={0.5} placeholder="RIR"
                            aria-label={`Set ${si + 1} RIR`}
                            value={s.rir === 0 ? "" : s.rir}
                            onChange={(ev) => updateSet(key, si, { rir: Number(ev.target.value) || 0 })}
                            style={{ width: 58, flex: "none" }}
                          />
                          <button className="btn small ghost" style={{ flex: "none" }} onClick={() => removeSet(key, si)} aria-label={`Remove set ${si + 1}`}>×</button>
                        </div>
                      ))}
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                        <button className="btn small" onClick={() => addSet(key, undefined, { eq: eqItem?.id, sub: subState?.sub || undefined })}>+ Add set</button>
                        {sets.length > 0 && (
                          <span className="muted small" style={{ alignSelf: "center" }}>
                            tonnage {tonnage} kg · best e1RM {Math.round(best)} kg
                            {subState && subState.sub ? ` · logged with: ${subState.sub}` : ""}
                          </span>
                        )}
                      </div>
                      <p
                        className="small"
                        style={{
                          margin: "10px 0 0",
                          fontWeight: 700,
                          color: sugg.action === "stall" || sugg.action === "reduce" ? "inherit" : "inherit",
                        }}
                      >
                        Next: {sugg.message}
                      </p>
                      <label style={{ marginTop: 10 }}>Free note (optional)</label>
                      <input
                        type="text"
                        placeholder="e.g. left shoulder felt tight"
                        value={store.notes[key] ?? ""}
                        onChange={(ev) => setNote(key, ev.target.value)}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function SundayCard({ shortName, onOpenWarmup }: { shortName: string; onOpenWarmup: () => void }) {
  return (
    <div className="card">
      <div className="card-title">Sunday — rest day</div>
      <div className="card-pad">
        <p style={{ margin: "0 0 10px", fontSize: 14, fontWeight: 700 }}>No lifting today.</p>
        <ul className="rulelist">
          <li>Rest-day macros apply ({shortName} — auto-computed for your body in the Today tab).</li>
          <li>Morning body weight → 7-day rolling average.</li>
          <li>Weekly waist measurement (navel, relaxed exhale) — enter it in the Log tab; it feeds the nutrition auto-routing.</li>
          <li>Review the week&apos;s loads; the app already suggests next week&apos;s double progression.</li>
          <li>Optional: 20–30 min easy walk + the guided recovery flow below.</li>
        </ul>
        <button className="btn small" style={{ marginTop: 12 }} onClick={onOpenWarmup}>
          Open recovery flow →
        </button>
      </div>
    </div>
  );
}





