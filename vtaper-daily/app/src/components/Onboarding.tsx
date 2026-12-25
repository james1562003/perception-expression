
"use client";

import { useState } from "react";
import { useStore, type Profile } from "@/lib/store";
import { programPosition } from "@/lib/cycles";
import { validateGoalBfPct, aggressiveCutCeiling, ACCEPTED_MUSCLE_LOSS_TIERS } from "@/lib/nutrition";
import type { AcceptedMuscleLossTier } from "@/lib/profile";
import { computeProfileSync, reviewPrefill } from "@/lib/sync";
import { useSheetFocus } from "./ui"; // v4.8.1 · Job 1.2 — onboarding is modal: trap focus while it is open
import ScienceDisclosure from "./ScienceSheet"; // v5.0.2 pre-publish · Job 2 — the Science & sources sheet
import { TIER_ONE_LINERS } from "./scienceSheets";
import {
  ACTIVITY_PRESETS, LIMITS, BF_FLOOR, BF_REVEAL,
  weightToDisplay, weightFromDisplay, lengthToDisplay, lengthFromDisplay,
  weightUnit, lengthUnit, type Units, type Sex, type TrainingAge,
} from "@/lib/profile";

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const num = (v: string): number | undefined => {
  if (v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

export default function Onboarding({ editing, onDone }: { editing: boolean; onDone: () => void }) {
  const { store, set } = useStore();
  const p0 = store.profile;
  // v4.8.1 · Job 1.2 — the dialog is aria-modal, so Tab cycles inside it
  // while it is open (the page behind is unreachable from the keyboard).
  const onboardRef = useSheetFocus<HTMLDivElement>(true);
  const [units, setUnits] = useState<Units>(store.units);
  const [step, setStep] = useState(0);
  const [err, setErr] = useState("");
  const [toast, setToast] = useState<string[]>([]);

  // v4.8 · Job G3 — when EDITING, pre-fill each measurement field from the
  // freshest COMMITTED log when newer (per-field “from your week N log — save
  // to adopt” hints). Hand-typed values behave exactly as today: the hints
  // simply make the adoption explicit instead of silent.
  const absWeekNow = programPosition(store.startDate, store.pausedDays).absWeek;
  const prefill = editing && p0 ? reviewPrefill(p0, store.weekly, absWeekNow) : undefined;

  const [sex, setSex] = useState<Sex>(p0?.sex ?? "male");
  const [age, setAge] = useState(p0 ? String(p0.age) : "");
  const [height, setHeight] = useState(p0 ? String(Math.round(lengthToDisplay(p0.heightCm, store.units) * 10) / 10) : "");
  const [weight, setWeight] = useState(prefill?.weightKg
    ? String(Math.round(weightToDisplay(prefill.weightKg.value, store.units) * 10) / 10)
    : p0 ? String(Math.round(weightToDisplay(p0.weightKg, store.units) * 10) / 10) : "");
  const [bodyFat, setBodyFat] = useState(prefill?.bodyFatPct ? String(prefill.bodyFatPct.value) : p0?.bodyFatPct != null ? String(p0.bodyFatPct) : "");
  const [goalBf, setGoalBf] = useState(p0?.goalBfPct != null ? String(p0.goalBfPct) : "");
  const [goalNote, setGoalNote] = useState("");
  // v4.7 · AGGRESSIVE CUT — explicit opt-in toggle + informed-consent
  // confirmation (§3). Off by default; an existing aggressive profile was
  // confirmed when it was enabled, so the confirmation carries over.
  const [aggressive, setAggressive] = useState(!!p0?.aggressiveCut);
  const [aggressiveOk, setAggressiveOk] = useState(!!p0?.aggressiveCut);
  // v4.8 · Job H1 — the accepted-muscle-loss tier: an enum, rendered as a
  // segmented row INSIDE the opt-in panel, default the most protective tier.
  const [acceptedTier, setAcceptedTier] = useState<AcceptedMuscleLossTier>(p0?.acceptedMuscleLoss ?? "protective");
  const [waist, setWaist] = useState(prefill?.waistCm
    ? String(Math.round(lengthToDisplay(prefill.waistCm.value, store.units) * 10) / 10)
    : p0?.waistCm != null ? String(Math.round(lengthToDisplay(p0.waistCm, store.units) * 10) / 10) : "");
  // v4.8 · Job A1 — Neck (and Hip, female only) directly under Waist, unit-aware,
  // validated by LIMITS, saved to profile.neckCm / profile.hipCm.
  const [neck, setNeck] = useState(prefill?.neckCm
    ? String(Math.round(lengthToDisplay(prefill.neckCm.value, store.units) * 10) / 10)
    : p0?.neckCm != null ? String(Math.round(lengthToDisplay(p0.neckCm, store.units) * 10) / 10) : "");
  const [hip, setHip] = useState(prefill?.hipCm
    ? String(Math.round(lengthToDisplay(prefill.hipCm.value, store.units) * 10) / 10)
    : p0?.hipCm != null ? String(Math.round(lengthToDisplay(p0.hipCm, store.units) * 10) / 10) : "");
  const [activity, setActivity] = useState(p0?.activity ?? 1.65);
  // v4.8 · Job B1 — the preference extends to 8: Auto · 2 … 8.
  const [meals, setMeals] = useState<number | null>(p0?.mealsPerDay ?? null); // null = auto pacing
  const [trainingAge, setTrainingAge] = useState<TrainingAge>(p0?.trainingAge ?? "novice");
  const [pregnant, setPregnant] = useState(!!p0?.pregnant);
  const [medical, setMedical] = useState(!!p0?.medicalSupervision);
  const [edHistory, setEdHistory] = useState(!!p0?.disorderedEating);
  const [start, setStart] = useState(store.startDate ?? todayIso());

  const wu = weightUnit(units);
  const lu = lengthUnit(units);

  const say = (lines: string[]) => { setToast(lines); setTimeout(() => setToast([]), 4000); };

  const validate1 = (): string => {
    const a = num(age), h = num(height), w = num(weight);
    if (a == null || a < LIMITS.age[0] || a > LIMITS.age[1]) return `Enter an age between ${LIMITS.age[0]} and ${LIMITS.age[1]}.`;
    const hCm = h != null ? lengthFromDisplay(h, units) : NaN;
    const wKg = w != null ? weightFromDisplay(w, units) : NaN;
    if (!(hCm >= LIMITS.heightCm[0] && hCm <= LIMITS.heightCm[1])) return `Enter a height between ${Math.round(lengthToDisplay(LIMITS.heightCm[0], units))} and ${Math.round(lengthToDisplay(LIMITS.heightCm[1], units))} ${lu}.`;
    if (!(wKg >= LIMITS.weightKg[0] && wKg <= LIMITS.weightKg[1])) return `Enter a weight between ${Math.round(weightToDisplay(LIMITS.weightKg[0], units))} and ${Math.round(weightToDisplay(LIMITS.weightKg[1], units))} ${wu}.`;
    const bf = num(bodyFat);
    if (bf != null && !(bf >= LIMITS.bodyFatPct[0] && bf <= LIMITS.bodyFatPct[1])) return `Body fat must be ${LIMITS.bodyFatPct[0]}–${LIMITS.bodyFatPct[1]}% (or leave it empty).`;
    const wst = num(waist);
    if (wst != null) {
      const wstCm = lengthFromDisplay(wst, units);
      if (!(wstCm >= LIMITS.waistCm[0] && wstCm <= LIMITS.waistCm[1])) return "Waist looks out of range (or leave it empty).";
    }
    // v4.8 · Job A1 — Neck / Hip validated by LIMITS (unit-aware).
    const nk = num(neck);
    if (nk != null) {
      const nkCm = lengthFromDisplay(nk, units);
      if (!(nkCm >= LIMITS.neckCm[0] && nkCm <= LIMITS.neckCm[1])) return `Neck looks out of range (${LIMITS.neckCm[0]}–${LIMITS.neckCm[1]} cm — or leave it empty).`;
    }
    if (sex === "female") {
      const hp = num(hip);
      if (hp != null) {
        const hpCm = lengthFromDisplay(hp, units);
        if (!(hpCm >= LIMITS.hipCm[0] && hpCm <= LIMITS.hipCm[1])) return `Hip looks out of range (${LIMITS.hipCm[0]}–${LIMITS.hipCm[1]} cm — or leave it empty).`;
      }
    }
    // TARGET body-fat — sex-specific validation (§2.2), NOT the generic
    // reading range: a goal below ESSENTIAL FAT (5% ♂ / 12% ♀) is rejected
    // with a clinician note; a goal below the reveal floor only warns.
    const goal = num(goalBf);
    const v = validateGoalBfPct(sex, goal);
    if (v && !v.ok) return v.error ?? "Enter a safe target body-fat % (or leave it empty).";
    setGoalNote(v?.warn ?? "");
    // §3: the aggressive mode is opt-in — the disclosure must be confirmed
    // (or the toggle switched off) before the profile can be saved.
    if (aggressive && !aggressiveOk) return "Confirm the aggressive-cut disclosure to enable the mode (or switch it off).";
    return "";
  };

  const save = () => {
    const hCm = lengthFromDisplay(num(height)!, units);
    const wKg = weightFromDisplay(num(weight)!, units);
    const wst = num(waist);
    const nk = num(neck);
    const hp = sex === "female" ? num(hip) : undefined;
    const bf = num(bodyFat);
    const goal = num(goalBf);
    // Defensive: an invalid target can never be persisted (rejected at
    // validation; the sanitizer clamps imports; the engine re-validates).
    const goalCheck = validateGoalBfPct(sex, goal);
    const safeGoal = goal != null && goalCheck?.ok ? goal : undefined;
    // v4.8 · Job G3 stamp rule: a bf value that is EXACTLY the prefilled
    // log value is an ADOPTION — it carries the source log week. Anything the
    // user hand-typed keeps today's semantics (stamped with the current week).
    const adoptedBf = prefill?.bodyFatPct;
    const bfIsAdoption = bf != null && adoptedBf != null && bf === adoptedBf.value;
    const stampWeek = editing ? absWeekNow : programPosition(start || todayIso(), store.pausedDays).absWeek;
    const profile: Profile = {
      sex,
      age: Math.round(num(age)!),
      heightCm: Math.round(hCm * 10) / 10,
      weightKg: Math.round(wKg * 10) / 10,
      bodyFatPct: bf,
      // stamp the freshness clock so routing knows how old this reading is;
      // an ADOPTED log reading keeps its SOURCE week (syncing never refreshes)
      bfAbsWeek: bf != null ? (bfIsAdoption ? adoptedBf!.week : stampWeek) : undefined,
      waistCm: wst != null ? Math.round(lengthFromDisplay(wst, units) * 10) / 10 : undefined,
      neckCm: nk != null ? Math.round(lengthFromDisplay(nk, units) * 10) / 10 : undefined,
      hipCm: hp != null ? Math.round(lengthFromDisplay(hp, units) * 10) / 10 : undefined,
      goalBfPct: safeGoal,
      // v4.7: persisted ONLY with the disclosure confirmed (§3 opt-in).
      aggressiveCut: aggressive && aggressiveOk,
      // v4.8 · Job H: the tier is reachable only through the opt-in and is
      // persisted only alongside a confirmed aggressive cut.
      acceptedMuscleLoss: aggressive && aggressiveOk ? acceptedTier : undefined,
      bfIntervalWeeks: p0?.bfIntervalWeeks ?? 4, // keep the chosen interval; default monthly
      activity,
      mealsPerDay: meals ?? undefined,
      trainingAge,
      pregnant: sex === "female" ? pregnant : false,
      medicalSupervision: medical,
      disorderedEating: edHistory,
    };
    set({
      profile,
      units,
      startDate: editing ? store.startDate : start || todayIso(),
      modeSince: null, // re-resolved by the store effect
      // v4.8 · Job G3: saving a review CONFIRMS the baseline — the review
      // clock restarts from the current week (the action clears the prompt).
      profileSync: { lastReviewWeek: editing ? absWeekNow : 1 },
    });
    onDone();
  };

  // v4.8 · Job G4 — one-tap sync from the latest committed logs, INSIDE Edit
  // profile: field-by-field copies, toast lines naming the source weeks, bf
  // adopted only within the freshness horizon, idempotent.
  const syncNow = () => {
    if (!p0) return;
    const plan = computeProfileSync(p0, store.weekly, absWeekNow);
    if (!plan.anyChange) {
      say(["Already up to date — the profile matches your latest committed logs."]);
      return;
    }
    const applied = { ...p0 };
    for (const f of plan.fields) {
      if (f.key === "bodyFatPct") {
        applied.bodyFatPct = f.value;
        applied.bfAbsWeek = f.week;
      } else {
        (applied as Record<string, unknown>)[f.key] = f.value;
      }
    }
    set({ profile: applied, profileSync: { lastReviewWeek: absWeekNow } });
    say(plan.notes.length ? plan.notes : ["Already up to date."]);
  };

  const tierPreviewProfile = (tier: AcceptedMuscleLossTier) =>
    ({
      sex, age: num(age) ?? 23, heightCm: num(height) != null ? lengthFromDisplay(num(height)!, units) : 175,
      weightKg: num(weight) != null ? weightFromDisplay(num(weight)!, units) : 72,
      bodyFatPct: num(bodyFat), activity, trainingAge, aggressiveCut: true,
      acceptedMuscleLoss: tier,
      goalBfPct: num(goalBf) ?? undefined,
      pregnant: sex === "female" ? pregnant : false,
      medicalSupervision: medical, disorderedEating: edHistory,
    }) as Profile;

  return (
    <div className="onboard" role="dialog" aria-modal="true" aria-label="Set up your profile" ref={onboardRef}>
      <div className="onboard-card">
        <div className="onboard-head">
          <div>
            <div className="kicker">{editing ? "Edit profile" : "Welcome to V-Taper Daily"}</div>
            <div style={{ fontWeight: 900, fontSize: 20, marginTop: 2 }}>
              {step === 0 ? "Your numbers" : "Activity & safety"}
            </div>
          </div>
          <div className="seg" role="group" aria-label="Units">
            <button className={units === "metric" ? "on" : ""} onClick={() => setUnits("metric")}>kg·cm</button>
            <button className={units === "imperial" ? "on" : ""} onClick={() => setUnits("imperial")}>lb·in</button>
          </div>
        </div>

        {step === 0 ? (
          <div className="card-pad">
            {editing && prefill && (
              <p className="muted small" style={{ margin: "0 0 8px" }}>
                Fields marked “← W(n) log” are pre-filled from your freshest committed logs — save to adopt
                them (the adopted body-fat reading keeps its source week). Hand-typed values behave exactly
                as before.
              </p>
            )}
            {editing && p0 && (
              <div className="rowline" style={{ marginTop: 0, marginBottom: 10, gap: 8, flexWrap: "wrap" }}>
                <span className="muted small">Adopt your latest logged measurements in one tap:</span>
                <button className="btn small" style={{ flex: "none" }} onClick={syncNow}>Sync profile from latest logs</button>
              </div>
            )}
            <div className="field">
              <label>Sex (for the BMR equation)</label>
              <div className="seg wide">
                <button className={sex === "male" ? "on" : ""} onClick={() => setSex("male")}>Male</button>
                <button className={sex === "female" ? "on" : ""} onClick={() => setSex("female")}>Female</button>
              </div>
            </div>
            <div className="grid2">
              <div className="field">
                <label htmlFor="ob-age">Age (years)</label>
                <input id="ob-age" type="number" inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value)} placeholder="required" />
              </div>
              <div className="field">
                <label htmlFor="ob-h">Height ({lu})</label>
                <input id="ob-h" type="number" inputMode="decimal" value={height} onChange={(e) => setHeight(e.target.value)} placeholder="required" />
              </div>
              <div className="field">
                <label htmlFor="ob-w">
                  Current weight ({wu}){prefill?.weightKg ? <span className="muted small"> ← W{prefill.weightKg.week} log</span> : null}
                </label>
                <input id="ob-w" type="number" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="required" />
              </div>
              <div className="field">
                <label htmlFor="ob-bf">Body fat % (optional — re-log monthly in the Log tab)</label>
                <input id="ob-bf" type="number" inputMode="decimal" value={bodyFat} onChange={(e) => setBodyFat(e.target.value)} placeholder="improves the math" />
              </div>
              <div className="field">
                <label htmlFor="ob-goal">Target body-fat % (optional — sets the direction)</label>
                <input id="ob-goal" type="number" inputMode="decimal" value={goalBf} onChange={(e) => { setGoalBf(e.target.value); setGoalNote(""); }} placeholder="sets the direction" />
              </div>
            </div>
            <p className="muted small" style={{ margin: "6px 0 0" }}>
              The target steers the whole engine: above your current reading it sizes a deficit; at it, maintenance (recomposition continues); below it, maintenance or a small surplus — never the reverse. A direction, not a deadline. Must stay above essential fat ({BF_FLOOR[sex]}% for you).
            </p>
            {goalNote && <p className="small" style={{ margin: "6px 0 0", fontWeight: 700 }}>{goalNote}</p>}
            {/* ---- v4.7 · AGGRESSIVE CUT — opt-in toggle + confirmation (§3) ---- */}
            <div className="field" style={{ marginTop: 10 }}>
              <label>Aggressive cut mode (optional — opt-in, off by default)</label>
              <label className="tick">
                <input type="checkbox" checked={aggressive} onChange={(e) => { setAggressive(e.target.checked); if (!e.target.checked) setAggressiveOk(false); }} />
                <span>Aggressive muscle-sparing cut — drive to my target as fast as lean-mass math allows, monitored, auto-softens if muscle is lost</span>
              </label>
            </div>
            {aggressive && (() => {
              const a = num(age), h = num(height), w = num(weight);
              const c = a != null && h != null && w != null ? aggressiveCutCeiling(tierPreviewProfile(acceptedTier), num(goalBf) ?? BF_REVEAL[sex]) : null;
              const binding = c?.bindingConstraint === "alpert" ? "Alpert fat-transfer ceiling" : c?.bindingConstraint === "partition" ? "Forbes partition bound" : c?.bindingConstraint === "rate-cap" ? "athlete rate cap" : c?.bindingConstraint === "energy-floor" ? "energy floor" : "";
              const tierInfo = ACCEPTED_MUSCLE_LOSS_TIERS[acceptedTier]; // still used by the confirmation line below
              return (
                <div className="banner" style={{ margin: "10px 0 0" }}>
                  <b>
                    {c && c.allowed && c.deficitKcal != null
                      ? `At your numbers: ≈ −${c.deficitKcal} kcal/day ≈ ${c.ratePctPerWk}% body-weight/week — bound by the ${binding} (reported, never hidden)${c.weeksRange ? `; ≈ ${c.weeksRange[0]}–${c.weeksRange[1]} weeks to ~${num(goalBf) ?? BF_REVEAL[sex]}% (an estimate, not a deadline)` : ""}.`
                      : c && !c.allowed
                        ? `Not available for you: ${c.refusal} The standard engine (maintenance + clinician referral) applies.`
                        : c && c.deficitKcal == null
                          ? "A body-fat estimate is needed to size the ceiling — the mode engages once you log one (a Navy tape reading works; a BMI-based estimate can never size it)."
                          : "Enter age, height and weight to preview the ceiling."}
                  </b>
                  {/* ---- v4.8 · Job H1 — the ACCEPTED MUSCLE LOSS segmented row ----
                      v5.0.2 pre-publish · Job 2 — progressive disclosure: ONE status
                      line for the selected tier (tolerance + measured/DESIGN status,
                      M5 honesty inline) + ONE shared line for the whole group (the
                      economics sentence and the protein/rails sentence now live in the
                      Science & sources sheet, stated once — not re-printed per tier) ---- */}
                  <div className="field" style={{ margin: "10px 0 0" }}>
                    <label>Accepted muscle loss</label>
                    <div className="seg wide">
                      {(Object.keys(ACCEPTED_MUSCLE_LOSS_TIERS) as AcceptedMuscleLossTier[]).map((t) => (
                        <button key={t} className={acceptedTier === t ? "on" : ""} onClick={() => setAcceptedTier(t)}>
                          {ACCEPTED_MUSCLE_LOSS_TIERS[t].label}
                        </button>
                      ))}
                    </div>
                    <p className="muted small" style={{ margin: "6px 0 0" }}>
                      {TIER_ONE_LINERS[acceptedTier]}.
                    </p>
                    <p className="muted small" style={{ margin: "4px 0 0" }}>
                      Same at every tier: the protein dose and every hard safety rail (energy floor, Alpert ceiling,
                      1%/wk cap, safety refusals, floors and cadences) — the tier only sets the lean-loss tolerance.
                    </p>
                    <ScienceDisclosure topic="aggressiveTiers" label="the tiers, Garthe 2011, Forbes, the economics" />
                  </div>
                  {/* M3 — a hard rail binding at these numbers means the tier buys no
                      extra speed; stated inline (binding constraint + magnitude are
                      already in the preview line above) */}
                  {c && c.allowed && c.bindingConstraint && c.bindingConstraint !== "partition" && (
                    <p className="small" style={{ margin: "8px 0 0", fontWeight: 700 }}>
                      A hard rail binds at your numbers — this tier buys no extra speed.
                    </p>
                  )}
                  <ul className="rulelist" style={{ margin: "8px 0 0" }}>
                    <li>Near an already-lean body this trades speed for muscle-preservation risk: lean loss becomes harder to avoid, and fatigue, strength and hormonal markers may dip.</li>
                    <li>The engine watches lean mass weekly and will SOFTEN or PAUSE itself if muscle is being lost beyond the chosen tolerance; protein never moves while calories do.</li>
                    <li>Refused for anyone under 18, pregnant or breastfeeding, under medical supervision, with a disordered-eating history, at BMI &lt; 18.5, or with a target at/below essential fat.</li>
                  </ul>
                  <label className="tick" style={{ marginTop: 8 }}>
                    <input type="checkbox" checked={aggressiveOk} onChange={(e) => setAggressiveOk(e.target.checked)} />
                    <span>I understand — enable aggressive cut at the {tierInfo.label} tier (accepted muscle loss ≤ {tierInfo.lMaxPct}% of lean mass/wk)</span>
                  </label>
                  <p className="muted small" style={{ margin: "8px 0 0" }}>
                    Educational tool — not medical advice. Anyone with a medical condition, on medication,
                    or with an eating-disorder history must be clinician-guided.
                  </p>
                </div>
              );
            })()}
            <div className="field" style={{ marginTop: 10 }}>
              <label htmlFor="ob-waist">
                Waist at navel ({lu}, optional — used if body fat is unknown){prefill?.waistCm ? <span className="muted small"> ← W{prefill.waistCm.week} log</span> : null}
              </label>
              <input id="ob-waist" type="number" inputMode="decimal" value={waist} onChange={(e) => setWaist(e.target.value)} placeholder="relaxed exhale" />
            </div>
            {/* ---- v4.8 · Job A1 — Neck + Hip (female) under Waist ---- */}
            <div className="grid2">
              <div className="field">
                <label htmlFor="ob-neck">
                  Neck ({lu}, optional){prefill?.neckCm ? <span className="muted small"> ← W{prefill.neckCm.week} log</span> : null}
                </label>
                <input id="ob-neck" type="number" inputMode="decimal" value={neck} onChange={(e) => setNeck(e.target.value)} placeholder="optional" />
              </div>
              {sex === "female" && (
                <div className="field">
                  <label htmlFor="ob-hip">
                    Hip, widest ({lu}, optional){prefill?.hipCm ? <span className="muted small"> ← W{prefill.hipCm.week} log</span> : null}
                  </label>
                  <input id="ob-hip" type="number" inputMode="decimal" value={hip} onChange={(e) => setHip(e.target.value)} placeholder="optional" />
                </div>
              )}
            </div>
            <p className="muted small" style={{ margin: "6px 0 0" }}>
              Neck (and hip for the female equation) are optional — they enable the Navy tape estimate when body fat % is unknown.
            </p>
            <div className="field">
              <label>Meals per day (protein pacing)</label>
              <div className="seg wide">
                <button className={meals === null ? "on" : ""} onClick={() => setMeals(null)}>Auto</button>
                {[2, 3, 4, 5, 6, 7, 8].map((m) => (
                  <button key={m} className={meals === m ? "on" : ""} onClick={() => setMeals(m)}>{m}</button>
                ))}
              </div>
              <p className="muted small" style={{ margin: "6px 0 0" }}>
                Your daily protein splits across this many meals (2–8) — pick your real count.
                Auto sizes the feedings by your protein target. Daily total is what matters; pacing is secondary.
              </p>
            </div>
            <p className="muted small" style={{ margin: "6px 0 0" }}>
              Everything stays on this device. No account, no server, no tracking.
            </p>
          </div>
        ) : (
          <div className="card-pad">
            <div className="field">
              <label>Daily life outside the gym (the 6-day program is already included)</label>
              {ACTIVITY_PRESETS.map((a) => (
                <button
                  key={a.value}
                  className={`opt${activity === a.value ? " on" : ""}`}
                  onClick={() => setActivity(a.value)}
                >
                  <b>{a.label}</b>
                  <span className="muted small">{a.desc}</span>
                </button>
              ))}
            </div>
            <div className="field">
              <label>Resistance-training experience</label>
              <div className="seg wide">
                {(["novice", "intermediate", "advanced"] as const).map((t) => (
                  <button key={t} className={trainingAge === t ? "on" : ""} onClick={() => setTrainingAge(t)}>
                    {t === "novice" ? "< 1 yr" : t === "intermediate" ? "1–3 yrs" : "3+ yrs"}
                  </button>
                ))}
              </div>
              <p className="muted small" style={{ margin: "6px 0 0" }}>
                Sets your rate-of-gain targets; auto-tightens each training year.
              </p>
            </div>
            {sex === "female" && (
              <label className="tick">
                <input type="checkbox" checked={pregnant} onChange={(e) => setPregnant(e.target.checked)} />
                <span>Pregnant or breastfeeding (no calorie deficit will ever be programmed)</span>
              </label>
            )}
            <label className="tick">
              <input type="checkbox" checked={medical} onChange={(e) => setMedical(e.target.checked)} />
              <span>A doctor has told me to exercise only under medical supervision (heart condition, chest pain, dizziness, bone/joint problem…)</span>
            </label>
            <label className="tick">
              <input type="checkbox" checked={edHistory} onChange={(e) => setEdHistory(e.target.checked)} />
              <span>I have a history of disordered eating (no calorie deficit or rate pressure will be programmed; please involve a clinician or dietitian)</span>
            </label>
            {!editing && (
              <div className="field" style={{ marginTop: 10 }}>
                <label htmlFor="ob-start">Program start date</label>
                <input id="ob-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
              </div>
            )}
            <p className="muted small" style={{ margin: "8px 0 0" }}>
              Educational tool — not medical advice. If you are under 18, have a medical
              condition, or take medication affecting metabolism, involve a professional.
            </p>
          </div>
        )}

        {err && <div className="banner" style={{ margin: "0 14px" }}>{err}</div>}
        {toast.length > 0 && (
          <div className="banner" style={{ margin: "0 14px" }}>
            {toast.map((t, i) => <div key={i} className="small">{t}</div>)}
          </div>
        )}

        <div className="onboard-foot">
          {step === 1 && (
            <button className="btn" onClick={() => { setStep(0); setErr(""); }}>Back</button>
          )}
          {editing && step === 0 && (
            <button className="btn" onClick={onDone}>Cancel</button>
          )}
          {step === 0 ? (
            <button
              className="btn solid"
              onClick={() => {
                const e = validate1();
                if (e) { setErr(e); return; }
                setErr(""); setStep(1);
              }}
            >
              Continue
            </button>
          ) : (
            <button className="btn solid" onClick={save}>
              {editing ? "Save profile" : "Start training"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
