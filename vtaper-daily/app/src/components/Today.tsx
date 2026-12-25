
"use client";

import { useStore } from "@/lib/store";
import { Check } from "./ui";
import InstallCard from "./InstallCard";
import { useToday } from "@/lib/useToday"; // v5.1.1 · Job 2.1 — temporal reactivity
import {
  DAYS,
  DAY_LABEL,
  isMeasurementWeek,
  phaseForWeek,
  weekNoteFor,
  weekTypeFor,
  isCycleStart,
  blockLabel,
} from "@/lib/planner";
import { fuelPlan, ACCEPTED_MUSCLE_LOSS_TIERS } from "@/lib/nutrition";
import { profileReviewDue } from "@/lib/profile";
import { explainFuel } from "@/lib/explain";
import { weightToDisplay, weightUnit } from "@/lib/profile";
import { warmupFor } from "@/lib/warmup";
import ScienceDisclosure from "./ScienceSheet"; // v5.0.2 pre-publish · Job 2 — progressive disclosure
import { TIER_STATUS_WORD } from "./scienceSheets";

export default function Today({ onOpenWarmup }: { onOpenWarmup: () => void }) {
  const { store, toggleCheck } = useStore();
  // v5.1.1 · Job 2.1 — THE TEMPORAL REACTIVITY HOOK replaces every render-time
  // new Date() call. The clock re-evaluates on a 60 s heartbeat while the tab
  // is active and IMMEDIATELY on visibilitychange/storage/pageshow/focus, so
  // the Fuel Card (macros, rest-day routing) and the Workout Card re-derive
  // from the frozen engine the moment the local day rolls over — the Zombie
  // Day (yesterday's targets after midnight) is dead. `day`/`label` stay
  // neutral ("MON" / "···") until the clock's first client establishment,
  // preserving the byte-identical prerendered HTML (hydration-safe).
  const t = useToday();
  const started = !!store.startDate;
  const pos = t.pos;
  const absWeek = t.absWeek;
  const day = t.dayKey;
  const phase = phaseForWeek(absWeek);
  const wtype = weekTypeFor(absWeek);
  const plan = store.profile
    ? fuelPlan({
        profile: store.profile,
        absWeek,
        isRestDay: day === "SUN",
        weekly: store.weekly,
        modeSince: store.modeSince,
        profileSync: store.profileSync ?? null,   // v4.8 · Job G — tape-input stamps
      })
    : null;
  // v4.8 · Job G2 — the profile-review clock: overdue ≥ 2 weeks → a
  // non-blocking banner naming the action (acting clears it; ignoring never
  // blocks, never penalizes the grade, never tightens a deficit).
  const review = profileReviewDue(store.profileSync?.lastReviewWeek ?? 1, absWeek);
  const warmup = warmupFor(day);
  const measurement = isMeasurementWeek(absWeek);
  const u = store.units;

  // week progress (absolute week keys — unique across years)
  let done = 0;
  let total = 0;
  DAYS.slice(0, 6).forEach((d) => {
    const list = phase.days[d] ?? [];
    list.forEach((_, i) => {
      total += 1;
      if (store.checks[`${absWeek}|${d}|${i}`]) done += 1;
    });
  });
  const pct = total ? Math.round((done / total) * 100) : 0;

  // Daily targets in the order the day actually happens:
  // wake → (waist on Sun) → warm-up → log the session → protein across the day → sleep.
  // Explicit 1..n numbering so the checklist reads as a sequence.
  const habits: { id: string; text: string; sub?: string }[] = [
    { id: "weigh", text: "Morning body weight", sub: "Post-void — track the 7-day rolling average" },
  ];
  if (day === "SUN")
    habits.push({ id: "waist", text: "Waist measurement", sub: "Navel, relaxed exhale — feeds the auto-routing" });
  if (day !== "SUN")
    habits.push({
      id: "warmup",
      text: `Warm-up · ${warmup.totalMin}`,
      sub: "Guided timers — open from Train or the card below",
    });
  habits.push({ id: "logsets", text: day === "SUN" ? "Review the week's load log" : "Log load × reps × RIR every set" });
  habits.push({
    id: "protein",
    text: plan ? `Protein ≥ ${plan.today.p} g` : "Protein target",
    sub: plan ? `Floor: never below ${plan.proteinFloorG} g (1.6 g/kg scaled)` : "Set up your profile to compute targets",
  });
  habits.push({ id: "sleep", text: "Sleep 7–9 h" });
  if (measurement && day === "SUN")
    habits.push({
      id: "measure",
      text: "Monthly girths + photos",
      sub: "Waist · shoulders · chest · arm relaxed+flexed · thigh · front/side/back photos",
    });

  const fmtRate = (pctW: number) => `${pctW >= 0 ? "+" : ""}${pctW}%/wk`;

  return (
    <div className="wrap">
      {/* ---- date / week header ---- */}
      <div className="card">
        <div className="card-pad">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
            <div>
              <div className="kicker">{started ? "Today" : "Preview · no start date set"}</div>
              <div className="bigdate" style={{ marginTop: 3 }}>{t.date ? t.label : "···"}</div>
              <div className="muted small" style={{ marginTop: 2 }}>
                {DAY_LABEL[day]} · {phase.shortName}
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontWeight: 900, fontSize: 22, lineHeight: 1 }}>
                W{String(pos.week).padStart(2, "0")}
                <span className="muted" style={{ fontSize: 13 }}>/52</span>
              </div>
              <div className="muted small" style={{ marginTop: 2 }}>
                {pos.year > 1 ? `Year ${pos.year} · ` : ""}{phase.weeksLabel}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 12, flexWrap: "wrap" }}>
            {pos.year > 1 && <span className="chip solid">Y{pos.year}</span>}
            <span className={`chip ${wtype === "Loading" ? "solid" : "dashed"}`}>{wtype}</span>
            {day === "SUN" && <span className="chip">Rest day</span>}
            {measurement && <span className="chip">Measure</span>}
            {plan && plan.mode === "recomp-deficit" && <span className="chip dashed">Deficit mode</span>}
            {plan && plan.mode === "aggressive-cut" && <span className="chip solid">Aggressive cut</span>}
          </div>
          {weekNoteFor(absWeek) && (
            <p className="small" style={{ margin: "10px 0 0", fontWeight: 700 }}>{weekNoteFor(absWeek)}</p>
          )}
        </div>
      </div>

      {!started && (
        <div className="card solid">
          <div className="card-title">Start here</div>
          <div className="card-pad">
            <p style={{ margin: 0, fontSize: 13.5 }}>
              Tap <b>⚙</b> (top right) and set your program start date — the day you begin
              week 1. This screen then always shows the right day, workout and macros.
              The plan auto-repeats every 12 months: same split, fuel re-baselined from your latest weight.
            </p>
          </div>
        </div>
      )}

      <InstallCard />

      {isCycleStart(pos) && (
        <div className="banner">
          Year {pos.year} begins — same proven split, nutrition re-baselined from your latest logged weight.
          Re-test measurements & baseline lifts this week; rate targets auto-tighten for your training age.
        </div>
      )}

      {(wtype === "Deload" || wtype === "Transition" || wtype === "Taper") && (
        <div className="banner">
          {wtype === "Deload" && <>Deload week — sets halved (applied in Train), load −10–15%, RIR ≥ 4</>}
          {wtype === "Transition" && <>Transition / re-test week — light sessions, re-test baseline lifts</>}
          {wtype === "Taper" && <>Taper + measurements & re-test — ratio checkpoint (end of year {pos.year})</>}
        </div>
      )}

      {plan?.dietBreak && (
        <div className="banner">
          Diet break — eat at maintenance this week (1 in 8 deficit weeks). Reduces metabolic
          adaptation & diet fatigue; the deficit resumes next week. Workouts unchanged.
        </div>
      )}

      {plan?.aggressiveActive && (
        <div className="banner">
          Aggressive cut — <b>{ACCEPTED_MUSCLE_LOSS_TIERS[plan.acceptedTier].label} tier</b> (accepted
          muscle loss ≤ {plan.acceptedTierLMaxPct}% of lean mass/wk, {TIER_STATUS_WORD[plan.acceptedTier]}):
          the fastest <b>muscle-sparing</b> rate — never the fastest possible (the binding constraint is
          reported in the Fuel card below). Expect fatigue and possible strength dips near an already-lean
          body; the engine softens or pauses the deficit if lean mass trends down beyond the tier’s
          tolerance. Educational tool — not medical advice.
          <ScienceDisclosure topic="aggressiveTiers" label="the tiers, Garthe 2011, Forbes, the economics" />
        </div>
      )}

      {review.overdue && store.profile && (
        <div className="banner">
          Profile review overdue — {review.weeksOverdue} weeks past the interval. Open ⚙ → Edit profile
          and “Sync profile from latest logs” to adopt your latest measurements. Non-blocking: ignoring
          it never affects targets.
          <ScienceDisclosure topic="profileSync" label="the review clock, adoption stamps, the sync mechanics" />
        </div>
      )}

      {plan && plan.aggressive && !plan.aggressiveActive && plan.mode === "standard" && plan.goalReached && (
        <div className="banner">
          Aggressive cut → maintenance hold: two concordant readings sit at/below your {plan.goalBfPct}%
          target. The muscle-sparing protein dose is HELD while calories sit at maintenance; the cut
          re-enters only beyond the +2.5-point margin (hysteresis — noise cannot flap it).
        </div>
      )}

      {store.profile?.medicalSupervision && (
        <div className="banner">
          Medical flag set: get clearance from your doctor before progressing intensity.
          No calorie deficit is programmed.
        </div>
      )}

      {store.profile?.disorderedEating && (
        <div className="banner">
          Disordered-eating history flagged: no calorie deficit and no rate pressure are
          programmed. Targets sit at maintenance or a gentle lean-gain. Please work with a
          clinician or dietitian on body-composition goals — the workouts are unchanged.
        </div>
      )}

      {plan && plan.ageUsed < 18 && (
        <div className="banner">
          Under 18: no calorie deficit is ever programmed. Involve a doctor or qualified
          coach before body-composition changes — growth comes first.
        </div>
      )}

      {plan?.goalReached && (
        <div className="banner">
          Goal reached — two concordant readings at/below your {plan.goalBfPct}% target (within
          measurement tolerance). Maintenance is held and recomposition continues; the deficit
          stays off until you are clearly above the target again. Judge progress on waist, fat
          mass and strength — flat scale weight is not failure.
        </div>
      )}

      {plan && (plan.scheduler.grade === "overdue" || plan.scheduler.grade === "stale") && (
        <div className="banner">
          {plan.scheduler.note} Workouts unchanged — only the fuel math widens until you re-measure.
        </div>
      )}

      {plan?.waistGuard && (
        <div className="banner">
          Waist guard — the surplus is paused at maintenance until waist-to-height comes
          back under 0.52. Workouts unchanged; protein unchanged.
        </div>
      )}

      {/* ---- week progress ---- */}
      <div className="card">
        <div className="card-title">
          Week progress
          <span className="muted">{done}/{total} sets-blocks</span>
        </div>
        <div className="card-pad">
          <div className="pbar"><i style={{ width: `${pct}%` }} /></div>
        </div>
      </div>

      {/* ---- fuel: auto-adaptive ---- */}
      <div className="card">
        <div className="card-title">
          Fuel — {day === "SUN" ? "rest day" : "training day"}
          <span className="chip">{plan ? plan.modeLabel : "set up profile"}</span>
        </div>
        <div className="card-pad">
          {plan ? (
            <>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span className="kcal">{plan.today.kcal}</span>
                <span className="kicker">kcal</span>
              </div>
              <div className="macrogrid">
                <div><div className="v">{plan.today.p}</div><div className="k">Protein g</div></div>
                <div><div className="v">{plan.today.c}</div><div className="k">Carbs g</div></div>
                <div><div className="v">{plan.today.f}</div><div className="k">Fat g</div></div>
              </div>
              <div className="rowline" style={{ marginTop: 10 }}>
                <span>Protein pacing</span>
                <b>{plan.meals.count} meals × {plan.meals.perMealG} g{plan.meals.preSleepG ? ` · pre-sleep ${plan.meals.preSleepG} g` : ""}</b>
              </div>
              <div className="rowline">
                <span>Fiber</span><b>{plan.fiberG} g</b>
              </div>
              <div className="rowline">
                <span>Target body fat ({plan.goalSource === "user" ? "your goal" : "default"})</span>
                <b>{plan.goalBfPct}%{plan.bfSmoothedPct != null ? ` · now ≈ ${plan.bfSmoothedPct}%` : " · log a reading"}</b>
              </div>
              <div className="rowline">
                <span>Direction</span>
                <b>
                  {plan.direction === "deficit" ? "Fat-loss (recomp)"
                    : plan.direction === "surplus" ? "Build (below target)"
                    : plan.direction === "maintenance" ? "Maintain (at/near target)"
                    : "No reading yet"}
                  {plan.goalSource === "user" ? "" : " · set a target in your profile"}
                </b>
              </div>
              {plan.projection.weeksRange && plan.projection.state === "projecting" && (
                <div className="rowline">
                  <span>Weeks to ≈{plan.projection.goalBfPct}% (est.)</span>
                  <b>{plan.projection.weeksRange[0]}–{plan.projection.weeksRange[1]} · fat to lose ≈ {plan.projection.fatToLoseKg} kg</b>
                </div>
              )}
              {plan.projection.state === "at-goal" && (
                <div className="rowline">
                  <span>Goal</span>
                  <b>Reached — maintaining</b>
                </div>
              )}
              {plan.projection.fatMassKg != null && (
                <div className="rowline">
                  <span>Fat / lean mass</span>
                  <b>{plan.projection.fatMassKg} / {plan.projection.leanMassKg} kg{plan.projection.storedFatEnergyKcal != null ? ` · reserve ≈ ${Math.round(plan.projection.storedFatEnergyKcal / 1000)}k kcal (not an intake target)` : ""}</b>
                </div>
              )}
              {plan.muscleStatus.status !== "no-data" && (
                <div className="rowline">
                  <span>Muscle preservation{plan.aggressiveActive ? " (the §5 guard)" : ""}</span>
                  <b>
                    {plan.muscleStatus.status === "preserving" ? "Muscle preserved"
                      : plan.muscleStatus.status === "watch" ? "Watch — inside tolerance"
                      : "Eroding — guard " + (plan.muscleStatus.action === "pause" ? "PAUSED the deficit" : plan.muscleStatus.action === "soften" ? "softened ×0.75" : "watching")}
                    {plan.muscleStatus.leanKgPerWk != null && plan.muscleStatus.toleranceKgPerWk != null ? ` · lean ${plan.muscleStatus.leanKgPerWk > 0 ? "+" : ""}${plan.muscleStatus.leanKgPerWk} kg/wk (tolerance ±${plan.muscleStatus.toleranceKgPerWk})` : ""}
                  </b>
                </div>
              )}
              {plan.aggressiveActive && plan.deficitClamps.length > 0 && (
                <div className="rowline">
                  <span>Aggressive ceiling bound by</span>
                  <b>{plan.deficitClamps[plan.deficitClamps.length - 1].name.split("(")[0].trim()} ({plan.deficitClamps[plan.deficitClamps.length - 1].allowedKcal} kcal/day)</b>
                </div>
              )}
              <div className="rowline">
                <span>Target rate</span>
                <b>{fmtRate(plan.band.minPct)} … {fmtRate(plan.band.maxPct)}/wk</b>
              </div>
              {plan.deficitKcal > 0 && (
                <div className="rowline">
                  <span>Deficit for your weight</span>
                  <b>−{plan.deficitKcal} kcal/day · {fmtRate(plan.projectedRatePct)}/wk</b>
                </div>
              )}
              <div className="rowline">
                <span>Data quality</span>
                <b>Grade {plan.dataQuality.grade} ({plan.dataQuality.score}/100){plan.dataQuality.nextBest ? ` · next: ${plan.dataQuality.nextBest.split(" — ")[0].split(" (")[0]}` : ""}</b>
              </div>
              {plan.dataQuality.pending.length > 0 && (
                <div className="rowline">
                  <span>Pending with time</span>
                  <b className="muted">{plan.dataQuality.pending.length === 1 ? plan.dataQuality.pending[0] : `${plan.dataQuality.pending.length} items arrive with your first weekly logs`}</b>
                </div>
              )}
              {plan.bfSource === "tape" && plan.bfTape && (
                <div className="rowline">
                  <span>Body-fat source</span>
                  <b>U.S. Navy tape (auto-derived, ±3–4%) · waist W{plan.bfTape.waistWeek}</b>
                </div>
              )}
              {plan.bfSource !== "tape" && plan.bfTape && (
                <div className="rowline">
                  <span>Tape estimate (context)</span>
                  <b className="muted">≈{plan.bfTape.pct}% — outranked by your stated reading</b>
                </div>
              )}
              {plan.adherence && (
                <div className="rowline">
                  <span>Logged intake (3 wk)</span>
                  <b>{plan.adherence.avgKcal} kcal · {plan.adherence.deltaPct >= 0 ? "+" : ""}{Math.round(plan.adherence.deltaPct)}% vs target</b>
                </div>
              )}
              <div className="rowline">
                <span>{day === "SUN" ? "Training day (Mon–Sat)" : "Rest day (Sun)"}</span>
                <b>{plan.otherDay.kcal} kcal · {plan.otherDay.p}/{plan.otherDay.c}/{plan.otherDay.f}</b>
              </div>
              <div className="rowline">
                <span>Weekly average</span>
                <b>{plan.weeklyAvg} kcal · {plan.balancePct === 0 ? "maintenance" : `${plan.balancePct > 0 ? "+" : ""}${Math.round(plan.balancePct * 100)}% vs TDEE`}</b>
              </div>
              <div className="rowline">
                <span>TDEE ({plan.tdeeSource === "adaptive" ? `learned · ${plan.tdeeConfidence}` : "equation seed"})</span>
                <b>{plan.tdee} kcal</b>
              </div>
              <div className="rowline">
                <span>Current weight</span>
                <b>{Math.round(weightToDisplay(plan.weightKg, u) * 10) / 10} {weightUnit(u)}</b>
              </div>
              {plan.adjustReason && (
                <p className="small" style={{ margin: "10px 0 0", fontWeight: 700 }}>
                  Auto: {plan.adjustReason}
                </p>
              )}
              {/* v5.0.2 pre-publish · Job 2 — the engine’s SAFETY voice (clamps,
                  guards, refusals, holds, staleness, the WALL statement, muscle status,
                  refusals, the tier disclosure) prints INLINE (M3); the EXPLANATORY
                  notes render one tap behind the Science & sources sheet, VERBATIM
                  (M2 — relocation, not deletion). The classifier is a conservative
                  PREFIX allowlist of the engine’s explanatory notes (enumerated from
                  nutrition.ts’s notes.push sites — the engine file is byte-frozen
                  this pass, so the split is presentation-only): anything not on it
                  stays inline by default (safety never hides). */}
              {(() => {
                const EXPLANATORY = /^(TDEE |Target body fat |No target set|Body-fat estimate \d|Deficit sized for YOUR weight|Protein pacing honesty note|Add a waist measurement|Year )/;
                const isExplain = (n: string) => EXPLANATORY.test(n) || /estimate unavailable|female profile/i.test(n);
                const explain = plan.notes.filter(isExplain);
                const safety = plan.notes.filter((n) => !isExplain(n));
                return (
                  <>
                    {safety.map((n, i) => (
                      <p key={i} className="muted small" style={{ margin: "8px 0 0" }}>
                        {n}
                      </p>
                    ))}
                    {explain.length > 0 && (
                      <ScienceDisclosure topic="fuelNotes" label="TDEE learning, routing, deficit sizing, the tape tier, pacing">
                        {explain.map((n, i) => (
                          <p key={i} className="muted small" style={{ margin: "6px 0 0" }}>
                            {n}
                          </p>
                        ))}
                      </ScienceDisclosure>
                    )}
                  </>
                );
              })()}
              <details className="acc" style={{ marginTop: 12 }}>
                <summary>Why these numbers? — full derivation</summary>
                <div className="acc-body" style={{ padding: "0 0 0 2px" }}>
                  {explainFuel(plan, store.profile!).map((x, i) => (
                    <div key={i} style={{ marginBottom: 12 }}>
                      <div style={{ fontWeight: 900, fontSize: 12 }}>{x.label}</div>
                      <div className="muted small" style={{ marginTop: 2 }}>{x.formula}</div>
                      <div className="small" style={{ fontWeight: 700, marginTop: 2 }}>{x.result}</div>
                      {x.note && <div className="muted small" style={{ marginTop: 2 }}>{x.note}</div>}
                    </div>
                  ))}
                </div>
              </details>
            </>
          ) : (
            <p className="muted small" style={{ margin: 0 }}>
              Complete your profile to compute personal targets — calories, protein, carbs and fat
              adapt to your body weight and learn from your weekly trend.
            </p>
          )}
        </div>
      </div>

      {/* ---- warm-up (rope now lives here — no separate rope cycles) ---- */}
      <div className="card">
        <div className="card-title">
          {day === "SUN" ? "Recovery flow — optional" : "Warm-up — before you lift"}
          <span className="chip">{warmup.totalMin}</span>
        </div>
        <div className="card-pad">
          <p style={{ margin: 0, fontSize: 13.5 }}>
            {day === "SUN"
              ? "Easy walk + mobility + optional static stretching. No rope required."
              : "Easy rope → dynamic bends & twist → deep squats → day-specific activation → jump rope 3–5 min → ramp-up sets."}
          </p>
          <button className="btn small" style={{ marginTop: 10 }} onClick={onOpenWarmup}>
            Open guided warm-up →
          </button>
        </div>
      </div>

      {/* ---- habits checklist ---- */}
      <div className="card">
        <div className="card-title">Daily targets</div>
        <div>
          {habits.map((h, i) => {
            const key = `h|${absWeek}|${day}|${h.id}`;
            const on = !!store.checks[key];
            return (
              <div key={h.id} className="exrow" style={{ padding: "11px 14px" }}>
                <div className="body" style={{ display: "flex", gap: 10, alignItems: "baseline" }} onClick={() => toggleCheck(key)}>
                  <span className="muted" style={{ fontWeight: 900, fontSize: 12, flex: "none", minWidth: 16, fontVariantNumeric: "tabular-nums" }}>
                    {i + 1}.
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="exname" style={{ fontSize: 14.5, textDecoration: on ? "line-through" : "none", color: on ? "var(--strike)" : "inherit" }}>
                      {h.text}
                    </div>
                    {h.sub && <div className="exmeta"><span>{h.sub}</span></div>}
                  </div>
                </div>
                <Check on={on} onClick={() => toggleCheck(key)} label={h.text} />
              </div>
            );
          })}
        </div>
      </div>

      {/* ---- phase targets: dynamic, body-relative ---- */}
      <div className="card">
        <div className="card-title">Phase targets — {blockLabel(phase.id)}</div>
        <div className="card-pad">
          <ul className="rulelist">
            {plan ? (
              <>
                <li>
                  Weight-rate target: <b>{fmtRate(plan.band.minPct)} … {fmtRate(plan.band.maxPct)}</b> of body weight
                  ({Math.round(weightToDisplay(plan.bandKg.min, u) * 100) / 100} … {Math.round(weightToDisplay(plan.bandKg.max, u) * 100) / 100} {weightUnit(u)}/wk at your current weight).
                </li>
                {plan.trend && (
                  <li>
                    Your {plan.trend.weeks}-week trend: <b>{plan.trend.slopePctPerWk >= 0 ? "+" : ""}{plan.trend.slopePctPerWk.toFixed(2)}%/wk</b>
                    {" "}({plan.trend.slopeKgPerWk >= 0 ? "+" : ""}{Math.round(weightToDisplay(plan.trend.slopeKgPerWk, u) * 100) / 100} {weightUnit(u)}/wk).
                    The app steps calories ±5% per out-of-band week (cumulative cap ±15%) and holds the fix once the trend is back in band — protein stays fixed.
                  </li>
                )}
                {plan.bfPct != null && !plan.bfFresh && (
                  <li>Body-fat reading is getting old — re-log an estimate in the Log tab so deficit routing and protein stay accurate.</li>
                )}
                {!plan.trend && <li>Log your weekly average weight for 2–3 weeks — the app then auto-calibrates calories against the target band.</li>}
                {plan.mode === "recomp-deficit" && (
                  <li>Deficit direction: your training is unchanged — nutrition only. High protein + progressive lifting builds muscle under the deficit; the rate tapers automatically as you approach your {plan.goalBfPct}% target, and the engine exits to maintenance on two concordant readings at/below it.</li>
                )}
                {plan.mode === "aggressive-cut" && (
                  <li>Aggressive cut (opt-in): the deficit is the constrained optimum — min(Alpert ceiling, Forbes partition bound, athlete rate cap, energy floor), the binding one REPORTED with its magnitude. The ceiling SHRINKS as fat mass falls; a maintenance refeed lands every 8th deficit week; the maintenance hold engages on two concordant readings at/below your {plan.goalBfPct}% target; lean-mass erosion softens or pauses the cut automatically.</li>
                )}
                {plan.direction === "surplus" && (
                  <li>Below your target: the small building-phase surpluses run only in the building phases (M4/M8) and are waist-guarded; every other phase holds maintenance.</li>
                )}
                {plan.mode === "standard" && phase.id === "M1" && <li>Recomp: weight roughly stable, waist trending down. Waist not ↓ after 6 wk → the controller trims calories automatically.</li>}
                <li>Protein floor {plan.proteinFloorG} g — never go below, even on rest days.</li>
                {pos.year > 1 && <li>Year {pos.year}: gains are slower by design (~half of year 1). The band above already reflects your training age.</li>}
              </>
            ) : (
              <li>Set up your profile to see personal rate targets.</li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}





