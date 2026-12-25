
"use client";

import { useState } from "react";
import { P, blockShort } from "@/lib/planner";
import { useStore } from "@/lib/store";
import { fuelPlan } from "@/lib/nutrition";
import { useToday } from "@/lib/useToday"; // v5.1.1 · temporal reactivity
import { WARMUP_RULES } from "@/lib/warmup";
import { coverageAudit, fullCoverage, MUSCLE_GROUPS } from "@/lib/coverage";
import { NUTRITION_PARAMETERS, ENGINE_CONSTANTS } from "@/lib/explain";
import { PROGRESSION_RULES, yearPrescription } from "@/lib/progression";
import Diagnostics, { APP_VERSION } from "./Diagnostics";
import { useSheetFocus } from "./ui"; // v4.8.1 · Job 1.2 — modal focus for the section sheet

/* Rules opens at the TOP with every section COLLAPSED — one row per section.
   Tapping a row opens that section as a FULL-SCREEN sheet (same pattern as the
   guided warm-up), so long tables and lists get the whole screen. Content of
   each section is unchanged; only the presentation is calmer. */

type SectionDef = { id: string; title: string; body: React.ReactNode };

export default function Rules() {
  const { store } = useStore();
  const [openId, setOpenId] = useState<string | null>(null);
  // v4.8.1 · Job 1.2 — the section sheet traps focus and returns it to the
  // collapsed row that opened it.
  const sheetRef = useSheetFocus<HTMLDivElement>(openId != null);
  const t = useToday(); // v5.1.1 · temporal reactivity — the block/rate context re-derives on rollover
  const absWeek = t.absWeek;
  const plan = store.profile
    ? fuelPlan({ profile: store.profile, absWeek, isRestDay: false, weekly: store.weekly, modeSince: store.modeSince })
    : null;
  const audit = coverageAudit();

  const list = (items: string[]) => (
    <ul className="rulelist">
      {items.map((t, i) => <li key={i}>{t}</li>)}
    </ul>
  );
  // v4.9 · Job 3 — the exact CLI command renders monospaced (inline style only;
  // globals.css and its contrast-gated token set are untouched)
  const mono = { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: 11 } as const;

  const sections: SectionDef[] = [
    { id: "progression", title: "Progression", body: list(P.progression) },
    { id: "deload", title: "Deload rules", body: list(P.deloadRules) },
    { id: "warmup", title: "Warm-up & rope rules", body: list(WARMUP_RULES) },
    {
      id: "double",
      title: "Double progression — how the same workout ages past year 1",
      body: list(PROGRESSION_RULES),
    },
    {
      id: "muscle",
      title: "Muscle map — all 11 groups, every phase (live audit)",
      body: (
        <>
          <p className="small" style={{ margin: "0 0 10px" }}>
            Computed from the training data itself: direct weekly sets per group
            (indirect overlap counted at 0.5, Pelland 2026 — the 2026-issue Sports Medicine meta-regression, pub. Dec 2025). Every sub-component —
            rear delt, triceps long head, brachialis, forearm flexors + extensors,
            soleus, TVA/obliques, both hamstring functions, all three chest regions
            and delt heads — appears in all four mesocycles.
          </p>
          <div style={{ overflowX: "auto" }}>
            <table className="covtable">
              <thead>
                <tr>
                  <th>Group</th>
                  {audit.map((a) => <th key={a.id}>{blockShort(a.id).split("·")[0].trim()}</th>)}
                </tr>
              </thead>
              <tbody>
                {MUSCLE_GROUPS.map((g) => (
                  <tr key={g.id}>
                    <td>
                      <b>{g.name}</b>
                      <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>{g.subs.map((x) => x.name).join(" · ")}</div>
                    </td>
                    {audit.map((a) => {
                      const gc = a.groups.find((x) => x.group.id === g.id)!;
                      return (
                        <td key={a.id}>
                          <b>{gc.total.direct}</b>
                          <div className="muted" style={{ fontSize: 10.5 }}>{gc.total.days}×/wk</div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr>
                  <td><b>Weekly working sets</b></td>
                  {audit.map((a) => <td key={a.id}><b>{a.weeklySets}</b></td>)}
                </tr>
              </tbody>
            </table>
          </div>
          <ul className="rulelist" style={{ marginTop: 10 }}>
            {audit.map((a) => (
              <li key={a.id}>
                <b>{blockShort(a.id)}:</b>{" "}
                {fullCoverage(P.phases.find((x) => x.id === a.id)!) ? "all 11 groups + every sub-component covered ✅" : "coverage gap ❌"}
              </li>
            ))}
            <li>Tier-1 V-taper muscles (lateral/rear delts, lats, upper chest) trained ≥2×/wk; calves 3×/wk (both heads). Glutes show direct sets — add ~50% of squat/press/RDL overlap for the effective dose.</li>
            <li>Volume landmarks (v5.0): the high-efficiency tier is 5–10 fractional weekly sets per sub-component (Pelland 2026) — Tier-1 muscles sit at its top, capped muscles deliberately below it; per-session direct sets per sub-component stay ≤4 (per-session returns thin past ~8 direct sets — Remmert 2026).</li>
          </ul>
        </>
      ),
    },
    {
      id: "nutrition",
      title: "Auto-adaptive nutrition — how it works",
      body: (
        <ul className="rulelist">
          {/* v5.0.2 pre-publish · Job 2 — scannable subheads (additive; every
              sentence below is unchanged — conservation M2) */}
          <p className="small" style={{ margin: "0 0 4px", fontWeight: 700 }}>The plan</p>
          <li><b>One training plan for everyone.</b> RIR, tempo and double progression self-scale the load to whoever is lifting. A 25%+ body-fat beginner runs the exact same phases — the difference is fuel, not training.</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>Energy seed &amp; learning</p>
          <li><b>Seed:</b> BMR from Katch-McArdle (if body-fat known) or Mifflin-St Jeor (sex, age, height, weight) × your activity preset. The most reliable population equation in both lean and obese users (Frankenfield 2005).</li>
          <li><b>Learn:</b> after 2–3 weeks of logged weight, TDEE is re-estimated from your own trend (recent ≤6-week window): expenditure ≈ average intake − weight-change × 7700 kcal/kg. Logged actual intake → high confidence; otherwise the app assumes you roughly follow targets (including its own calorie adjustments). Updates are smoothed to ≤5% change per week so one odd week never whiplashes your targets. Re-learned continuously (absorbs adaptive thermogenesis — Trexler 2014).</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>Direction &amp; routing</p>
          <li><b>Route (goal-driven, guard-first):</b> you set a TARGET body-fat % (validated against essential fat — 5% ♂ / 12% ♀ — never below it). The freshest estimate vs the target sets the DIRECTION: clearly above → a rate-sized deficit; at/near (±1–2.5 points, sized by the ±3–4% tape error) → maintenance with recomposition continuing; below → maintenance or a small surplus — a target above the current reading never produces a deficit. Safety flags, BMI &lt;18.5 and the leanness floor (10% ♂ / 18% ♀, every week) always override the target, and the engine says which guard held. Waist-to-height &gt;0.55 routes to the deficit when no body-fat data exists; a BMI-based low-confidence fallback does the same, gently, at BMI ≥ 30. Weekly logs supersede the onboarding value; readings are median-smoothed and mode switches need two concordant readings.</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>Body-fat sources &amp; data quality</p>
          <li><b>Body-fat source ladder (v4.8):</b> logged stated % → profile stated % → <b>auto-derived Navy tape estimate</b> (computed LIVE every week from the freshest waist + neck, + hip ♀, across weekly log then profile — never stored as a reading, ±3–4% error, stale with its waist input) → BMI regression (LOW confidence, BMI ≥ 30 only) → unknown. A stated % always beats a derived estimate: user truth outranks model output. A female profile without hip gets a typed “estimate unavailable” note — never a male-equation fallback.</li>
          <li><b>Data quality that grades what is possible (v4.8):</b> completeness (bf source — stated or tape-derived, waist, freshness) + calibration items that ARRIVE with your first weekly logs (rendered “pending”, never counted against a fresh install). Day-1 complete → Grade B; Grade A stays reserved for calibrated states. The profile is your stated baseline; the weekly log is the ground truth — a 12-week review clock + one-tap sync converge them explicitly (an adopted reading keeps its source week), and the weekly grid commits the whole week atomically only when you save it.</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>The deficit</p>
          <li><b>Rate-sized deficit:</b> the deficit is NOT a fixed −20%. The engine picks a body-fat-aware rate band (higher BF → 0.6–1.0%/wk; leaner → 0.4–0.8%/wk; Garthe 2011 / Helms 2014), converts it to kcal/day for your current weight (<i>rate × weight × 7700 ÷ 7</i> — the adipose-TISSUE constant, not pure fat), tapers it as the estimate approaches your target, then clamps it by the safety floor, the 35% cap, rest-day headroom and Alpert&apos;s fat-transfer ceiling (fat mass × 68 kcal/day). Every clamp that binds is REPORTED, not hidden. A 70 kg and a 150 kg user get different absolute deficits but the same quality of progress. Your total fat stores × 7,700 kcal are the mobilizable RESERVE (context only) — never divided by days and prescribed as intake.</li>
          <li><b>Deficit science:</b> 2.4 g/kg protein + a deficit + hard lifting gained lean mass even in a 40% deficit (Longland 2016); recomposition is most reliable in beginners and higher-body-fat lifters (Barakat 2020). Cutting protein 2.3–3.1 g/kg fat-free mass (Helms 2014).</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>Modes &amp; balance</p>
          <li><b>Balance (one state-driven recomp mode):</b> no bulking phase, no cutting phase — the direction vs your target decides. At/above target → every phase runs maintenance (recomp). Below target → the building-phase +5% / +3.5% surpluses in the building phases only, waist-guarded; everywhere else maintenance. Protein 2.15–2.43 g/kg by phase; deficits anchor to 2.4 g/kg scaled or 2.7 g/kg lean (Helms 2014; Refalo/Trexler/Helms 2025; ISSN 2026). Floor 1.6 g/kg (Morton 2018), scaled to a lean reference weight in obesity.</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>Calibration</p>
          <li><b>Calibrate:</b> 3-week weight trend vs the target band (% of body weight per week — novice surplus +0.1–0.25%/wk, deficit-first recomp −0.4–1.0%/wk by body-fat band, tapering near the target; Garthe 2011, Helms 2014, Iraki 2019). Each out-of-band week steps calories ±5% (cumulative cap ±15%); once the trend is back in band the fix is held, not reset — no yo-yo. Protein always fixed. The calibration resets ONLY when the energy target genuinely changes (mode, or a balance-policy change) — never on the calendar; in deficit mode it persists across phases for years.</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>Scheduler &amp; guards</p>
          <li><b>Re-measurement scheduler:</b> body fat re-logs at your chosen interval (default MONTHLY — the tape cannot resolve weekly change; weekly logging is median-smoothed). The Log tab shows the next due week, an overdue nudge (non-blocking) and a freshness grade; past the 12-week staleness horizon the projection widens, routing falls back to waist, and the deficit is never tightened on stale data.</li>
          <li><b>Waist guard:</b> any surplus (standard or lean-gain) pauses at maintenance while waist-to-height &gt;0.52, unless a fresh body-fat reading says lean. The protocol&apos;s mini-cut rule, generalized — nutrition-only, workouts unchanged.</li>
          <li><b>Diet breaks:</b> every 8th deficit week runs at maintenance — intermittent restriction may improve long-run fat-loss efficiency and blunt metabolic adaptation (MATADOR, Byrne 2017; some trials show no difference). The break also reliably reduces diet fatigue.</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>Pacing &amp; beyond</p>
          <li><b>Protein pacing, 2–8 feedings (v4.8):</b> your daily protein splits across your real meal count (2–8, or auto-sized) — the day reconstructs exactly (count × per-meal + pre-sleep when present). The DAILY TOTAL is what matters; distribution is secondary (matched-total comparisons show no longitudinal difference — Hudson 2020; the acute MPS evidence favors ~0.4–0.55 g/kg/meal — Schoenfeld &amp; Aragon 2018, Ruiz-Castellano 2021). Below ~0.3 g/kg per meal an honesty note fires; it never changes your totals.</li>
          <li><b>Warm-up rope:</b> 3–5 min of easy rope is part of the daily guided warm-up (inside Train). Its energy is already covered by the activity preset — no need to log it separately; the adaptive loop absorbs any difference within 2–3 weeks of logs.</li>
          <li><b>Beyond 12 months:</b> the template repeats with re-baselined fuel; rate targets tighten as training age advances (year-2 gain ≈ half of year-1). Progress comes from double progression: the same exercises, more load/reps, slightly tighter RIR in Y2/Y3 (floor 1) — REST IS NEVER REDUCED. Same split, forever.</li>
        </ul>
      ),
    },
    {
      id: "aggressive",
      title: "Aggressive cut mode (opt-in) — the fastest muscle-sparing deficit",
      body: (
        <ul className="rulelist">
          {/* v5.0.2 pre-publish · Job 2 — scannable subheads (additive; every
              sentence below is unchanged — conservation M2) */}
          <p className="small" style={{ margin: "0 0 4px", fontWeight: 700 }}>What it is</p>
          <li><b>What it is:</b> an OPT-IN toggle + informed-consent confirmation in your profile. For a user who names a target body-fat %, the engine computes the fastest rate of fat loss that still preserves lean mass — <i>a constrained optimum, not “cut without limit”</i>: maximize weekly fat-loss rate subject to projected lean loss ≤ 0.3% of lean mass per week. The deficit every week is the minimum of four constraints, each reported with its magnitude when it binds: the <b>Alpert ceiling</b> (fat mass × 68 kcal/day — the hard physical limit on fat-derived energy; beyond it the shortfall is taken from lean tissue), the <b>Forbes partition bound</b> (lean share of any weight change = 10.4/(FM+10.4) kg — the leaner the body, the more of the deficit is paid in lean mass), the <b>athlete rate cap</b> (≤1.0%/wk; 0.75 within 6 points of the target; 0.5 within 3 — Garthe 2011: 0.7%/wk preserved lean mass and performance, 1.4%/wk did not; Helms 2014), and the <b>energy floor</b> (BMR × 1.05 and 1500/1200 kcal absolute — the floor STAYS in aggressive mode: it protects metabolism and adherence, not just safety).</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>Refusals</p>
          <li><b>Refused — never a default:</b> under 18, pregnant or breastfeeding, medical-supervision flag, disordered-eating history, BMI &lt; 18.5, or a target at/below the sex-specific essential-fat floor (5% ♂ / 12% ♀). The engine NEVER runs an aggressive cut into essential-fat territory; the refusal names the guard that held and falls back to the standard engine (maintenance + clinician referral). A BMI-based estimate can never size it either.</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>The tiers</p>
          <li><b>Accepted muscle loss (v4.8, consented):</b> inside the opt-in you choose a lean-loss tolerance tier — <b>Protective 0.3%</b> (the Garthe 2011 slow-arm anchor, default), <b>Balanced 0.45%</b> (a DESIGN interpolation between the two measured arms — labeled as such, never presented as measured), or <b>Maximal 0.6%</b> (the Forbes-projected tolerance of Garthe’s fast arm, whose DEXA lean mass stayed statistically unchanged). The tier scales the Forbes partition bound and the muscle-guard thresholds ONLY — protein never changes with it, and every hard rail (energy floor, Alpert ceiling, the 1.0%/wk cap, refusals, floors, cadences, the hold) is tier-invariant. When a hard rail binds instead of the partition bound, the tier buys NO extra speed and the app says so.</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>The wall &amp; the guard</p>
          <li><b>The workout never changes:</b> heavy lifting is exactly what preserves muscle in a cut — cutting changes FUEL, never the training. Protein is held FIXED at the muscle-sparing dose (2.3–3.1 g/kg fat-free mass; Helms 2014; Refalo/Trexler/Helms 2025; ISSN 2026) while calories move — including through the maintenance hold at the target.</li>
          <li><b>The muscle guard (weekly monitoring):</b> lean mass is tracked as a trend with the same 8-week smoothing as body fat. If lean erodes beyond the tolerance while the scale falls, the deficit SOFTENS (×0.75) and then PAUSES — “scale down, readings flat” means the weight coming off is not fat. The 3-week weight trend leaving the muscle-sparing band steps calories ±5%/wk (cap ±15%) — protein never moves. A weekly muscle-preservation status surfaces fat vs lean, not just scale weight.</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>Refeeds &amp; the hold</p>
          <li><b>Refeeds + the hold:</b> a maintenance refeed lands every ~8th deficit week (MATADOR favored intermittent restriction; ICECAP found mostly endurance effects — the synthesis is mixed; kept for adherence, honestly framed; the break pauses the deficit clock, it does not cancel it). On two concordant fresh readings at/below target + tolerance the mode flips to maintenance (0% balance) with the protein held, and re-enters only beyond the +2.5-point margin — weight noise cannot flap it. The projection is a RANGE with a conservative upper bound (×1.4 fresh / ×1.8 stale) — a direction, not a deadline.</li>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>Honest disclosure</p>
          <li><b>Honest disclosure — do not soften:</b> aggressive cutting near an already-lean body trades speed for muscle-preservation risk; the fastest muscle-sparing rate is slower than the fastest possible rate; fatigue, strength and hormonal markers may dip; the engine will slow itself if muscle is being lost. Anyone with a medical condition, on medication, or with an eating-disorder history must be clinician-guided. Educational tool — not medical advice.</li>
        </ul>
      ),
    },
    {
      id: "method",
      title: "Method — parameters that drive your daily targets",
      body: (
        <>
          <p className="small" style={{ margin: "0 0 10px" }}>
            Reliability is a chain: the equation is the seed, the weekly weight trend is the truth,
            and every optional input upgrades the math. This is the full parameter set.
          </p>
          <div style={{ overflowX: "auto" }}>
            <table className="covtable">
              <thead>
                <tr><th>Class</th><th>Parameter</th><th>Role</th></tr>
              </thead>
              <tbody>
                {NUTRITION_PARAMETERS.map((r, i) => (
                  <tr key={i}>
                    <td><b>{r.group}</b></td>
                    <td>{r.name}</td>
                    <td className="muted" style={{ fontSize: 11 }}>{r.role}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small" style={{ margin: "14px 0 6px", fontWeight: 700 }}>
            Engine constants — every number carries its source, confidence and what it clamps.
          </p>
          <div style={{ overflowX: "auto" }}>
            <table className="covtable">
              <thead>
                <tr><th>Constant</th><th>Value</th><th>Source</th><th>Conf.</th><th>Clamps</th></tr>
              </thead>
              <tbody>
                {ENGINE_CONSTANTS.map((c, i) => (
                  <tr key={i}>
                    <td><b>{c.name}</b></td>
                    <td>{c.value}</td>
                    <td className="muted" style={{ fontSize: 11 }}>{c.source}</td>
                    <td>{c.confidence}</td>
                    <td className="muted" style={{ fontSize: 11 }}>{c.clamps}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {plan && (
            <ul className="rulelist" style={{ marginTop: 10 }}>
              <li><b>Right now:</b> weight {Math.round(plan.weightKg * 10) / 10} kg ({plan.weightSource}) · TDEE {plan.tdee} kcal ({plan.tdeeSource}, {plan.tdeeConfidence} confidence) · mode {plan.modeLabel} · protein {plan.today.p} g ({plan.proteinPerKg} g/kg {plan.proteinBasis === "lbm" ? "lean" : "scaled"}) · data grade {plan.dataQuality.grade}.</li>
              <li><b>Why a 12-month template but no 12-month ceiling:</b> the template is the proven exercise/phase structure; the adaptive layers (rate, TDEE, load) are what make it valid for year 2, 5 or 10. Nothing resets at week 52 — only the phase label restarts.</li>
              <li>Update body-fat / waist monthly (Log tab) so routing stays honest — a reading older than 12 weeks is treated as stale.</li>
            </ul>
          )}
        </>
      ),
    },
    {
      id: "field-study",
      title: "Field Study — contribute your data (v4.9)",
      body: (
        <>
          <p className="small" style={{ margin: "0 0 10px" }}>
            The engine ships calibrated math and unvalidated physiology-in-you. If you run the
            program for 8–12 weeks with honest weekly logs, you can turn your own data into
            evidence: export the calibration file and score it against the four pre-registered
            criteria. One person is one data point — a report checks the engine against you, not
            against a population. No medical claims: a failed criterion is a finding to record,
            not a defect to hide, and results update the project&apos;s confidence notes in a later
            pass — never this one.
          </p>
          <ul className="rulelist">
            <li><b>Step 1 — log honestly for 8–12 weeks:</b> weekly weight, intake kcal and the tape (waist + neck, + hip ♀) in the Log tab. Missed weeks are fine — the export never guesses a missing value.</li>
            <li><b>Step 2 — export:</b> Log → Backup → <i>Calibration export (JSON)</i> saves <span style={mono}>vtaper-calibration.json</span>.</li>
            <li><b>Step 3 — analyze (needs the project repo, Node 20+):</b> <span style={mono}>node scripts/analyze-field-study.mjs path/to/vtaper-calibration.json</span> → writes <span style={mono}>field-study-report.json</span> (deterministic: the same input always yields the same report).</li>
            <li><b>Step 4 — submit</b> the report to the project tracker. Optional: with a reference body-fat measurement (DEXA or 4-site calipers), add <span style={mono}>referenceBfPct</span> + <span style={mono}>referenceMethod</span> to the JSON top level first.</li>
          </ul>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>
            The four pre-registered criteria the analyzer scores:
          </p>
          <ul className="rulelist">
            <li><b>(a) Band-hit or controller-correction</b> — ≥70% of weeks inside the predicted rate band, or with the controller opposing the deviation (a trim when loss is too slow, an add when too fast).</li>
            <li><b>(b) TDEE-vs-log consistency</b> — median error of the engine&apos;s TDEE estimate vs your logged energy balance ≤150 kcal/day.</li>
            <li><b>(c) Tape-vs-reference agreement</b> — tape-tier body fat within ±4 points of a reference measurement. Without a reference in the file, (c) reports <b>not assessed</b> — never a silent pass, never a fail.</li>
            <li><b>(d) Grade monotonicity</b> — the data grade never silently regresses a previously-earned grade (a legitimately stale reading is the only allowance).</li>
          </ul>
          <div className="muted small" style={{ marginTop: 8 }}>
            A synthetic 12-week trial validated the pipeline itself (parsing, residual algebra,
            criterion scoring, determinism); it is not evidence about human physiology — that
            waits for real runs like yours.
          </div>
        </>
      ),
    },
    {
      id: "onemethod",
      title: "The ONE method — maximum measurable muscle growth (v5.0)",
      body: (
        <>
          <p className="small" style={{ margin: "0 0 10px" }}>
            The training objective: maximize the rate of MEASURABLE skeletal-muscle growth
            (cross-sectional area / lean mass) per unit of recoverable training stress,
            distributed to serve the shoulder:waist V-taper. Exactly ONE method ships —
            this one; there is no training mode menu, no toggle, no variant. The nutrition
            engine is frozen byte-for-byte, and Aggressive Cut remains the product&apos;s only
            opt-in feature: nutrition-exclusive, default OFF, never changing a workout
            (THE WALL — asserted in the test suite for every body and week).
          </p>
          <ul className="rulelist">
            <li><b>The method in one sentence:</b> a 6-day Upper/Lower/Upper/Lower/Upper/Detail split where every sub-component of all 11 muscle groups is trained 2–3×/wk with straight sets inside the 5–10 fractional-sets high-efficiency weekly tier — compounds 6–10 reps @ RIR 1–2, isolations 8–15 @ RIR 0–1, fixed rest (120–180 s compounds / 60–90 s isolations), full ROM with stretch-position emphasis, double progression, scheduled deloads.</li>
            <li><b>Weekly dose (HIGH):</b> Pelland et al. 2026, <i>Sports Medicine</i> — 67-study dose-response meta-regression, fractional set counting: hypertrophy&apos;s high-efficiency tier is 5–10 sets/muscle/wk (min effective 4; each detectable increment beyond that costs ~6 more sets in the 5–10 band, ~8.5 in the 11–18 band). Lateral delts and lats ride the top (11 direct sets); every other sub-component sits at 4–6+; capped muscles sit deliberately lower. <a href="https://link.springer.com/article/10.1007/s40279-025-02344-w" target="_blank" rel="noopener noreferrer">Springer</a></li>
            <li><b>Per-session cap (HIGH):</b> Remmert et al. 2026, <i>Sports Medicine</i> (per-session meta-regression, published Dec 2026 — cited as the 2025 preprint in v5.0.0): per-set returns thin past ~8 direct sets per muscle per session (PUOS ≈11 fractional) — the plan keeps ≤4 direct sets per sub-component per session and distributes the weekly dose across 2–3 exposures. <a href="https://pubmed.ncbi.nlm.nih.gov/43155272/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Frequency (HIGH — it&apos;s free):</b> volume-equated frequency does not change growth: g = −0.06 [−0.24, 0.13], 16 trials — <a href="https://www.medrxiv.org/content/10.64898/2026.10.07.26365015v3" target="_blank" rel="noopener noreferrer">Boutagy &amp; McKean 2026</a>; trained-lifter RCT null — <a href="https://pubmed.ncbi.nlm.nih.gov/35069251/" target="_blank" rel="noopener noreferrer">Hamarsland 2021</a>; 25-study meta null — <a href="https://pubmed.ncbi.nlm.nih.gov/30558493/" target="_blank" rel="noopener noreferrer">Schoenfeld 2019</a>. Frequency is a distribution device, not a growth lever.</li>
            <li><b>Effort (HIGH):</b> growth improves as sets end closer to failure (Robinson et al. 2024 meta-regressions: the hypertrophy slope&apos;s CI excludes null) — while failure itself is NOT required (Wu et al. 2026, 20 RCTs: hypertrophy equal, dynamic strength +0.24 favors non-failure). Resolution: compounds RIR 1–2, isolations RIR 0–1; compounds never to failure. <a href="https://pubmed.ncbi.nlm.nih.gov/38970765/" target="_blank" rel="noopener noreferrer">Robinson</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/42410632/" target="_blank" rel="noopener noreferrer">Wu</a></li>
            <li><b>Rest (HIGH/MED):</b> longer rests trend better for hypertrophy (arm +0.13, thigh +0.17 — CIs cross zero) with no appreciable gain past ~90 s — Singer et al. 2024 <a href="https://pubmed.ncbi.nlm.nih.gov/39205815/" target="_blank" rel="noopener noreferrer">PubMed</a>; trained-lifter strength wants &gt;2 min — Grgic et al. 2018 <a href="https://pubmed.ncbi.nlm.nih.gov/28933024/" target="_blank" rel="noopener noreferrer">PubMed</a>. Rest is FIXED in every training year — never reduced (per-set quality is the stimulus).</li>
            <li><b>Tempo &amp; ROM (HIGH/MED):</b> tempo differences are trivial (faster 0.43 vs slower 0.34 — Enes et al. 2025 <a href="https://pubmed.ncbi.nlm.nih.gov/42709703/" target="_blank" rel="noopener noreferrer">PubMed</a>): the plan uses a controlled 2–3 s eccentric with a 1 s stretched-position hold and a deliberate concentric. Full ROM; lengthened partials were REJECTED (parity with full ROM — Wolf et al. 2025 <a href="https://pubmed.ncbi.nlm.nih.gov/39959841/" target="_blank" rel="noopener noreferrer">PubMed</a>; Havers et al. 2025 <a href="https://pubmed.ncbi.nlm.nih.gov/41247250/" target="_blank" rel="noopener noreferrer">PubMed</a>); the stretch bias is carried by exercise selection instead.</li>
            <li><b>Selection = stretch + stability (HIGH):</b> within the frozen v2.1 whitelist (machines = free weights for growth, SMD −0.06 — Haugen 2023 <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC10426227/" target="_blank" rel="noopener noreferrer">PMC</a>), every sub-component gets its long-length variant: seated leg curl (hams +14.1% vs +9.3% prone, <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC7969179/" target="_blank" rel="noopener noreferrer">Maeo 2021</a>), overhead triceps (+28.5% vs +19.6%, <a href="https://pubmed.ncbi.nlm.nih.gov/35819335/" target="_blank" rel="noopener noreferrer">Maeo 2023</a>), standing calf (gastroc +12.4% vs +1.7%, <a href="https://pubmed.ncbi.nlm.nih.gov/38156065/" target="_blank" rel="noopener noreferrer">Kinoshita 2023</a>), incline curl (biceps +22.1% vs +18.9%, <a href="https://pubmed.ncbi.nlm.nih.gov/42829982/" target="_blank" rel="noopener noreferrer">Kobayashi 2026</a>), leg extension for rectus femoris (+13.2% vs +1.1% via leg press, <a href="https://pubmed.ncbi.nlm.nih.gov/41630124/" target="_blank" rel="noopener noreferrer">Kinoshita 2026</a>). Long lengths with external torque in the stretch is the selection rule — Pedrosa et al. 2026 <a href="https://pubmed.ncbi.nlm.nih.gov/41777276/" target="_blank" rel="noopener noreferrer">PubMed</a>.</li>
            <li><b>Isometrics&apos; role (HIGH, re-derived):</b> long-length isometric training grows muscle at 0.86–1.69%/wk — real, but an order slower than dynamic training at the same session cost (Oranchuk et al. 2019 <a href="https://pubmed.ncbi.nlm.nih.gov/30580468/" target="_blank" rel="noopener noreferrer">PubMed</a>). The old overcoming-isometric overlay was REMOVED; isometric work survives exactly where it carries a structural role: the frozen waist safeguard (obliques/TVA yielding holds), grip, anti-rotation. Zero overcoming isometrics ship.</li>
            <li><b>Set structure (HIGH):</b> straight sets only. Myo-reps/rest-pause ≈ straight sets at matched volume (Bradshaw 2026 <a href="https://pubmed.ncbi.nlm.nih.gov/42112925/" target="_blank" rel="noopener noreferrer">PubMed</a>), clusters add power but not size (Kong 2026 <a href="https://pubmed.ncbi.nlm.nih.gov/41612440/" target="_blank" rel="noopener noreferrer">PubMed</a>) — rejected: same growth, more complexity.</li>
            <li><b>Deloads cost nothing measurable (HIGH):</b> a 1-week deload at the midpoint of a 9-week trained-lifter program produced no appreciable difference in growth or strength (Coleman et al. 2024 <a href="https://pubmed.ncbi.nlm.nih.gov/38274324/" target="_blank" rel="noopener noreferrer">PubMed</a>); deloads at weeks 4 and 8 produced similar hypertrophy in a within-subject RCT (Pancar et al. 2026 <a href="https://pubmed.ncbi.nlm.nih.gov/41730991/" target="_blank" rel="noopener noreferrer">PubMed</a>). The template deload clock stays: 4/8/12/19/25/30/36/42/48.</li>
            <li><b>Phase structure + horizon:</b> B1 Growth Foundation (wks 1–13, ramp; imaging-grade growth starts at 2–4 wks — <a href="https://pubmed.ncbi.nlm.nih.gov/30246805/" target="_blank" rel="noopener noreferrer">Illera-Domínguez 2018</a>), B2 Accumulation + B3 Intensification at the full efficiency tier (RIR tightens in B3), B4 Reveal (49–52) at the minimum effective dose through the deficit; the season repeats forever (frozen clock). Interference from the warm-up rope is negligible (<a href="https://pubmed.ncbi.nlm.nih.gov/41369592/" target="_blank" rel="noopener noreferrer">Conceição 2026</a>).</li>
          </ul>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>
            Honest growth ceilings (confidence-flagged) — what the evidence actually supports:
          </p>
          <ul className="rulelist">
            <li><b>Untrained (HIGH):</b> whole-muscle growth ≈ 5–20% in 12 weeks depending on muscle and measurement (MRI trials: quadriceps +4.9–7.1%, <a href="https://pubmed.ncbi.nlm.nih.gov/41630124/" target="_blank" rel="noopener noreferrer">Kinoshita 2026</a>; elbow flexors +17–22%, <a href="https://pubmed.ncbi.nlm.nih.gov/42829982/" target="_blank" rel="noopener noreferrer">Kobayashi 2026</a>; gluteus maximus +9% in 10 wks, <a href="https://pubmed.ncbi.nlm.nih.gov/42842490/" target="_blank" rel="noopener noreferrer">Attarieh 2026</a>; calves respond to volume — 12 weekly sets &gt; 6, <a href="https://pubmed.ncbi.nlm.nih.gov/38684187/" target="_blank" rel="noopener noreferrer">Kassiano 2024</a>).</li>
            <li><b>Trained (MED):</b> markedly less — muscle protein synthesis dampens with training age (<a href="https://pubmed.ncbi.nlm.nih.gov/25739559/" target="_blank" rel="noopener noreferrer">Damas 2015</a>); year-2 gain ≈ half of year-1 (project estimate). Specific tension moves little (+9% long-term — <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC7191505/" target="_blank" rel="noopener noreferrer">Maden-Wilkinson 2019</a>).</li>
            <li><b>The tape is the slow instrument (MED):</b> circumference measurement error is ~2.4–3% of girth (waist %TEM 2.35–2.95 — <a href="https://pubmed.ncbi.nlm.nih.gov/38745053/" target="_blank" rel="noopener noreferrer">Nel 2024</a>); growth must exceed that to be tape-visible, so visible taper movement is a months-to-years signal — measure monthly (the frozen scheduler enforces it); early-week girth change is more likely noise (edema — <a href="https://pubmed.ncbi.nlm.nih.gov/26515294/" target="_blank" rel="noopener noreferrer">Damas 2016</a>).</li>
            <li><b>What was rejected and why:</b> 3–5-rep compound cores, failure training on compounds, 16–20+ set volume blocks, 1×/wk splits, super-slow tempo, 30–60 s compound rests, lengthened partials as a technique, myo-reps/rest-pause/drop/clusters, overcoming isometrics for all 11 groups, deliberate overreaching blocks, weekly girth reads (inside tape error). Full list with reasons: findings matrix (report v18).</li>
          </ul>
          <p className="small" style={{ margin: "10px 0 4px", fontWeight: 700 }}>
            Live coverage audit — recomputed from planner.json every render:
          </p>
          <ul className="rulelist">
            {audit.map((a) => (
              <li key={a.id}>
                <b>{a.name}</b> — {a.weeklySets} working sets ·{" "}
                {fullCoverage(P.phases.find((x) => x.id === a.id)!) ? "all 11 groups + every sub-component covered ✅" : "coverage gap ❌"}
              </li>
            ))}
            <li><b>Waist safeguard intact:</b> obliques + TVA isometric-only (Pallof, side plank, vacuum), no loaded rotation or side bends anywhere, rectus capped at 4 direct sets/wk.</li>
            <li><b>Equipment:</b> every slot maps to the frozen v2.1 whitelist — zero new equipment.</li>
            <li><b>History:</b> the v4.5–v4.10 “neural edition” (low-rep compounds, overcoming isometrics for all 11 groups) is retired as HISTORY — its numbers (116/131/119/104) stay in the protocol PDF as the historical record.</li>
          </ul>
          <div className="muted small" style={{ marginTop: 8 }}>
            The complete findings matrix, search log, reasoning traces and rejected alternatives
            live in the project report (v18) — this screen carries the citation chain for every
            number the app actually renders.
          </div>
        </>
      ),
    },
    {
      id: "beyond",
      title: "Beyond 12 months — what actually changes",
      body: (
        <ul className="rulelist">
          <li><b>Workout:</b> identical exercises, sets and rep ranges for every user and every year. The planner takes no profile input at all.</li>
          <li><b>Load:</b> double progression from your own set log — top of range + target RIR → +2.5–5%; below range → −5%; stall 3 sessions → add a set/deload/rotate.</li>
          <li><b>Execution:</b> {yearPrescription(1).label} RIR/rest as written; {yearPrescription(2).label} RIR one step closer to failure (floor 1); {yearPrescription(3).label} one full step closer (floor 1). <b>Rest is NEVER reduced</b> — the rest column is the stimulus budget in every training year (per-set effort precision and volume-load; Singer 2024; Grgic 2018). These are year-only rules, never body-type rules.</li>
          <li><b>Nutrition:</b> re-baselined from the latest logged weight every week; training-age rate bands tighten (novice → intermediate → advanced); the controller memory is uncapped, so a calibration earned in year 1 is still valid in year 3.</li>
          <li><b>Measurements:</b> monthly girths/waist and a yearly re-test at week 1; photos are the honest long-run progress metric.</li>
        </ul>
      ),
    },
    {
      id: "diagnostics",
      title: "Diagnostics — offline, cache, storage & backup",
      body: <Diagnostics />,
    },
    {
      id: "honesty",
      title: "Honesty",
      body: list([
        ...P.honesty,
        "Multi-year frame: 1.55–1.60 is realistic at ~18–30 months; 1.618 at ~30–48+ months and may be genetically capped. The app auto-repeats yearly and tightens rate targets — year-2 gain is ~half of year-1. Direction, not deadline.",
      ]),
    },
    {
      id: "safety",
      title: "Safety & disclaimer",
      body: (
        <ul className="rulelist">
          <li>Educational tool — not medical advice, not a diagnosis, not a meal plan prescription.</li>
          <li>Under 18, pregnant/breastfeeding, or under medical supervision: no calorie deficit is ever programmed; involve a professional before body-composition changes.</li>
          <li>BMI &lt;18.5: the program never cuts; consider professional guidance.</li>
          <li>Stop exercise and seek care for chest pain, dizziness, or unusual breathlessness.</li>
          <li>All data stays on your device (localStorage). No account, no analytics, no server.</li>
        </ul>
      ),
    },
    {
      id: "anchors",
      title: "Evidence anchors — 2025–2026 research refresh (verified)",
      body: (
        <>
          <p className="small" style={{ margin: "0 0 10px" }}>
            The load-bearing citations behind this system, re-verified against the current
            literature. Confidence flags follow the protocol convention (HIGH = RCT/meta-analytic;
            MED = consistent evidence + extrapolation). Full source list lives in the protocol PDF.
          </p>
          <ul className="rulelist">
            <li><b>Volume dose–response (HIGH):</b> Pelland et al., <i>Sports Medicine</i> 2026 (pub. Dec 2025) — 67 studies, 2058 participants; fractional counting fits best; hypertrophy high-efficiency tier 5–10 sets/muscle/wk (min effective 4; ~6 more sets per further detectable increment), diminishing returns beyond; strength saturates by ~5 fractional sets. The v5 plan is sized to these tiers. <a href="https://link.springer.com/article/10.1007/s40279-025-02344-w" target="_blank" rel="noopener noreferrer">Springer</a></li>
            <li><b>Per-session volume (HIGH):</b> Remmert et al. 2026, <i>Sports Medicine</i> (per-session meta-regression, published Dec 2026 — cited as the 2025 preprint in v5.0.0): per-set returns thin past ~8 direct sets per muscle per session (PUOS ≈11 fractional; ~2 direct for strength) — the plan keeps ≤4 direct sets per sub-component per session and distributes the weekly dose across 2–3 exposures. <a href="https://pubmed.ncbi.nlm.nih.gov/43155272/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Protein in a deficit (HIGH):</b> Refalo, Trexler &amp; Helms 2025, <i>Strength &amp; Conditioning Journal</i> — updated meta-regression: linear protein→FFM dose-response in energy-restricted lifters, stronger when protein is expressed relative to fat-free mass. <a href="https://scholars.duke.edu/publication/1665427" target="_blank" rel="noopener noreferrer">Duke Scholars</a></li>
            <li><b>Weight-loss diets (HIGH):</b> Aragon et al. 2026, ISSN position stand, <i>JISSN</i> — 1.2–1.6 g/kg general loss; 1.6–2.2+ with resistance training; higher (≈2.3–3.1 g/kg FFM) for lean trained lifters cutting. <a href="https://pubmed.ncbi.nlm.nih.gov/42867412/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Isometrics (HIGH):</b> Oranchuk et al. 2019, <i>Scand J Med Sci Sports</i> — long-length isometrics grow muscle at 0.86–1.69%/wk (vs dynamic trials’ ~1–2%/wk): real but slower; isometric work in the plan survives only as the waist safeguard, grip and anti-rotation. <a href="https://pubmed.ncbi.nlm.nih.gov/30580468/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Load specificity (HIGH):</b> Schoenfeld et al. 2017 meta-analysis — 1RM strength gains favor high loads; hypertrophy similar across loads at high effort. <a href="https://pubmed.ncbi.nlm.nih.gov/28834797/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Machines vs free weights (HIGH):</b> Haugen et al. 2023, <i>BMC Sports Sci Med Rehabil</i> — 13-study meta-analysis (1016 participants): hypertrophy (SMD −0.06) and jump equal; strength gains are modality-specific only. Guided machines build the same muscle with less skill demand and safer solo heavy loading. <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC10426227/" target="_blank" rel="noopener noreferrer">PMC</a></li>
            <li><b>Cable vs dumbbell lateral raise (HIGH):</b> Larsen et al. 2025, <i>Frontiers in Physiology</i> — within-subject trial (24 trained lifters, 8 wk, Bayesian analysis): ~3.3–4.6% lateral-delt growth either way, extreme Bayes-factor support for equivalence. <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC12277279/" target="_blank" rel="noopener noreferrer">PMC</a></li>
            <li><b>Machine chest press (MED):</b> Muyor et al. 2023 — seated chest-press machine elicited significantly greater clavicular-pec activation than the free-weight bench press across grips (EMG, not hypertrophy). <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC10203828/" target="_blank" rel="noopener noreferrer">PMC</a></li>
            <li><b>Stretch-position triceps (HIGH):</b> Maeo et al. 2023, <i>Eur J Sport Sci</i> — 12-week within-subject MRI trial (one arm overhead, one pushdown): whole triceps +19.9% vs +13.9%, long head +28.5% vs +19.6%, at ~1/3 lighter loads. Overhead extensions are kept for the long-head stretch. <a href="https://www.researchgate.net/publication/361956092_Triceps_brachii_hypertrophy_is_substantially_greater_after_elbow_extension_training_performed_in_the_overhead_versus_neutral_arm_position" target="_blank" rel="noopener noreferrer">ResearchGate</a></li>
            <li><b>Seated leg curl (HIGH):</b> Maeo et al. 2021, <i>Med Sci Sports Exerc</i> — seated (hip-flexed, long-length) curl grew whole hamstrings +14.1% vs +9.3% prone. Knee-flexion work runs seated; prone stays a pain fallback only. <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC7969179/" target="_blank" rel="noopener noreferrer">PMC</a></li>
            <li><b>Standing vs seated calf (HIGH):</b> Kinoshita et al. 2023, <i>Frontiers in Physiology</i> — 12-week within-subject MRI: standing (knee-extended) raises grew gastrocnemius far more (+12.4%/+9.2% lateral/medial vs +1.7%/+0.6% seated); soleus similar either way — both knee angles stay trained. <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC10753835/" target="_blank" rel="noopener noreferrer">PMC</a></li>
            <li><b>Hip thrust stimulus (HIGH):</b> Plotkin et al. 2023, <i>Frontiers in Physiology</i> — volume-equated hip thrust vs back squat: similar gluteus hypertrophy and deadlift transfer (squat added quads/adductors). The hip-thrust pattern itself is the glute stimulus — the machine version is a safer, faster setup, not a claim of superiority. <a href="https://www.frontiersin.org/journals/physiology/articles/10.3389/fphys.2023.1279170/full" target="_blank" rel="noopener noreferrer">Frontiers</a></li>
            <li><b>Incline vs preacher curl (MED):</b> Kobayashi et al. 2026, <i>Eur J Sport Sci</i> — incline (shoulder-extended) curls favored biceps brachii growth, preacher (shoulder-flexed) favored brachialis. The long-head stretch curl stays free-weight; the machine handles the flexed-shoulder function. <a href="https://pubmed.ncbi.nlm.nih.gov/42829982/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Proximity to failure (HIGH):</b> Robinson et al. 2024, <i>Sports Medicine</i> — series of meta-regressions: strength gains are equivalent (even slightly better) when sets end further from failure, while hypertrophy increases as sets approach failure. The growth method rides this slope: compounds RIR 1–2, isolations RIR 0–1 — closer to failure without failure itself. <a href="https://pubmed.ncbi.nlm.nih.gov/38970765/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Non-failure hypertrophy (HIGH):</b> Wu et al. 2026, <i>BMC SSMR</i> — 20 RCTs/556 participants: hypertrophy equal between non-failure and failure training (dynamic strength +0.24 favors non-failure) — failure is not required at adequate volume. <a href="https://pubmed.ncbi.nlm.nih.gov/42410632/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Abdominal volume does not move the waist tape (HIGH):</b> Vispute et al. 2011, <i>JSCR</i> — 6 weeks of daily abdominal training left abdominal circumference and body composition unchanged while endurance rose +47% — the rectus cap and the isometric-only waist safeguard are honest. <a href="https://pubmed.ncbi.nlm.nih.gov/21804427/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Glute dose (HIGH):</b> Krause Neto et al. 2025, <i>Frontiers Physiology</i> — GMax hypertrophy meta SMD 0.71 [0.50, 0.91]; hip thrust prioritized; Attarieh 2026: hip extension +9% GMax CSA in 10 wks (vs abduction +5%). The glute direct dose (6 sets + overlap) sits in the efficiency tier. <a href="https://pubmed.ncbi.nlm.nih.gov/40276368/" target="_blank" rel="noopener noreferrer">PubMed</a> · <a href="https://pubmed.ncbi.nlm.nih.gov/42842490/" target="_blank" rel="noopener noreferrer">Attarieh</a></li>
            <li><b>Measurement honesty (MED):</b> Nel et al. 2024, <i>EJCN</i> — fieldworker waist-circumference %TEM 2.35–2.95 (MUAC 2.6–3.2): the tape resolves only girth change above ~3% — the app reads the ratio monthly, never weekly. <a href="https://pubmed.ncbi.nlm.nih.gov/38745053/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Tendon stiffness (HIGH):</b> Bohm, Mersmann &amp; Arampatzis 2015, <i>Sports Med Open</i> — loading magnitude (≥70% MVC, ≥3 s) is the key tendon-adaptation stimulus. <a href="https://link.springer.com/article/10.1186/s40798-015-0009-9" target="_blank" rel="noopener noreferrer">Springer</a></li>
            <li><b>Loss rate (HIGH):</b> Garthe et al. 2011 — 0.7%/wk preserved lean mass &amp; performance in athletes; 1.4%/wk did not. <a href="https://pubmed.ncbi.nlm.nih.gov/21558571/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Garthe 2011 both arms, exact numbers (HIGH):</b> slow arm (0.7 %BW/wk, 8.5±2.2 wk): LBM +2.1%±0.4%; fast arm (target 1.4, achieved 1.0±0.4 %BW/wk, restriction 30%±4%, 5.3±0.9 wk): DEXA LBM −0.2%±0.7% — statistically unchanged. These two measured arms are the anchors of the accepted-muscle-loss tiers. <a href="https://europepmc.org/article/MED/21558571" target="_blank" rel="noopener noreferrer">Europe PMC</a></li>
            <li><b>Forbes partition (MED):</b> Forbes 1999 dynamic equation ΔFFM/ΔFM = C/FM with C = 10.4 kg; validated in Heymsfield et al. 2014, <i>Obes Rev</i> (the “quarter FFM rule” critique — dynamic relations; lean losses with dieting are typically small). <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC3970209/" target="_blank" rel="noopener noreferrer">PMC</a></li>
            <li><b>Protein per meal (MED):</b> Moore 2009 (20 g near-maximal post-exercise in ~80 kg trained men); Macnaughton 2016 (40 g &gt; 20 g after whole-body exercise); Witard 2014; Schoenfeld &amp; Aragon 2018 (0.4–0.55 g/kg/meal practical target); echoed in the ISSN 2026 stand and Ruiz-Castellano et al. 2021 (<i>Nutrients</i> — 3–6 meals, 0.4–0.55 g/kg/meal). <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC8471721/" target="_blank" rel="noopener noreferrer">PMC</a></li>
            <li><b>Distribution vs total (MED):</b> Hudson et al. 2020, <i>Front Nutr</i> systematic review — protein distribution evidence does not support strong per-meal claims; matched totals dominate. Areta 2013 (4×20 g &gt; 2×40 g &gt; 8×10 g acutely) is the MPS-side anchor. <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC7285146/" target="_blank" rel="noopener noreferrer">PMC</a></li>
            <li><b>Physique-athlete nutrition (HIGH):</b> Roberts &amp; Helms 2020, <i>J Hum Kinet</i> — 1.8–2.7 g/kg protein; ≤0.5 %BW/wk loss preferable for FFM retention; 4–5 protein boluses/day; meal frequency is practicality, not physiology. <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC7052702/" target="_blank" rel="noopener noreferrer">PMC</a></li>
            <li><b>Metabolic cost of lost FFM (MED):</b> fat-free mass contributes ≈13 kcal/kg/day to resting metabolic rate (Nelson et al. 1992, via Lindsey 2021 validation) — the honest economics of the consent tier copy. <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC8758174/" target="_blank" rel="noopener noreferrer">PMC</a></li>
            <li><b>Static stretching pre-lift (HIGH):</b> Behm et al. 2016 systematic review (125 studies) — pre-performance static holds average −3.7%; dynamic warm-up preferred. <a href="https://www.semanticscholar.org/paper/Acute-effects-of-muscle-stretching-on-physical-of-a-Behm-Blazevich/5644b81a45bec620c07a1fea44b8c2c02bc3a823" target="_blank" rel="noopener noreferrer">Semantic Scholar</a></li>
            <li><b>RAMP warm-up (HIGH):</b> Girginer et al. 2025, <i>Frontiers in Physiology</i> randomized crossover trial — the Raise→Activate/Mobilise→Potentiate structure beat static stretching (d=0.41) and no warm-up (d=0.52) for jump and sprint output. This is the exact structure of the guided warm-up (inside Train). <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC12234454/" target="_blank" rel="noopener noreferrer">PMC</a></li>
            <li><b>Potentiation primer (HIGH):</b> Koźlenia &amp; Domaradzki 2024, <i>JSCR</i> — 3 × 4 s submaximal isometric full squats potentiated countermovement jump height for up to 9 min in trained men (group-time p &lt; 0.0001). This is the acute-potentiation anchor for the warm-up primer step (2 × 3 s max-intent pushes — a warm-up tool, never a training set). <a href="https://pubmed.ncbi.nlm.nih.gov/37656774/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Sarcoplasmic hypertrophy (MED):</b> Van Every et al. 2025, <i>J Sport Health Sci</i> — critically reviews the concept; myofibrillar accretion dominates — hypertrophy is real contractile protein, not water. <a href="https://www.sciencedirect.com/science/article/pii/S2095254625000869" target="_blank" rel="noopener noreferrer">ScienceDirect</a></li>
            <li><b>Recomposition (MED):</b> 2025 systematic review of strategies for muscle gain/maintenance during fat loss — high protein + resistance training is the reliable combination; higher-BF beginners respond best. <a href="https://www.researchgate.net/publication/389838523_A_Review_of_Strategies_for_Achieving_Simultaneous_Muscle_Mass_Gain_Maintenance_or_Minimal_Loss_During_Fat_Reduction_Insights_from_the_Last_5_Years" target="_blank" rel="noopener noreferrer">ResearchGate</a></li>
            <li><b>Recomposition algorithms (HIGH):</b> Naddafha, Schoenfeld, Antonio &amp; Stout 2026, <i>JISSN</i> review — protein ≈1.6–2.4 g/kg (higher when lean/in a deficit), moderate deficits (~10–20%, ≤0.5–0.7%/wk trained, slightly faster early in higher-adiposity novices), 0.3–0.5 g/kg per meal, more carbs on training days, adjust when trends diverge. This is the exact architecture of the Fuel engine. <a href="https://www.tandfonline.com/doi/full/10.1080/15502783.2026.2743880" target="_blank" rel="noopener noreferrer">Taylor &amp; Francis</a></li>
            <li><b>Same lifting in a deficit (HIGH):</b> Lahav, Yavetz &amp; Gepner 2025, <i>Frontiers in Endocrinology</i> — 304 adults (BMI 18.5–45) in a ~500 kcal deficit: resistance training was the ONLY modality that gained fat-free mass (♂ +0.8 kg, ♀ +0.9 kg) while losing the most fat (waist −9 cm). Direct support: keep training unchanged in a deficit — only fuel changes. <a href="https://www.frontiersin.org/journals/endocrinology/articles/10.3389/fendo.2025.1725500/full" target="_blank" rel="noopener noreferrer">Frontiers</a></li>
            <li><b>Long-term maintenance (MED):</b> Bickel et al. 2011, <i>Med Sci Sports Exerc</i> — adaptations maintained for months on drastically reduced volume; repeating a well-deloaded template is defensible for years. <a href="https://pubmed.ncbi.nlm.nih.gov/21131862/" target="_blank" rel="noopener noreferrer">PubMed</a></li>
            <li><b>Adaptive TDEE (MED):</b> MacroFactor algorithm-accuracy report — median expenditure error ≈135 kcal after 3–4 weeks of consistent logs; systematic intake under-logging is the #1 failure mode (the app flags it via the adherence check). <a href="https://macrofactor.com/algorithm-accuracy/" target="_blank" rel="noopener noreferrer">MacroFactor</a></li>
            <li><b>Rope energy (HIGH):</b> 2024 Adult Compendium — rope skipping: slow 8.3 / moderate 11.8 / fast 12.3 METs. Warm-up rope burn sits inside the activity preset — no separate activity logging needed. <a href="https://pacompendium.com/" target="_blank" rel="noopener noreferrer">Compendium</a></li>
          </ul>
        </>
      ),
    },
    {
      id: "source",
      title: "Source",
      body: (
        <>
          <a
            className="filelink"
            href="/docs/V-Taper_12-Month_Protocol.pdf"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="filebadge">PDF</span>
            <span className="filemeta">
              <span className="filename">V-Taper_12-Month_Protocol.pdf</span>
              <span className="filesub">The Science Edition — every principle behind the app, with research papers &amp; sources · opens externally</span>
            </span>
            <span className="filearrow" aria-hidden>↗</span>
          </a>
          <div className="muted small" style={{ marginTop: 10 }}>
            The science edition, app v{APP_VERSION}. The complete evidence base — training science (the
            growth method), adaptive nutrition and the full reference library — lives in the ebook.
            The nutrition engine generalizes its relative structure to any body; the ONE method is the plan.
          </div>
        </>
      ),
    },
  ];

  const open = sections.find((s) => s.id === openId) ?? null;

  return (
    <div className="wrap">
      <div className="card solid">
        <div className="card-title">Phase map — the yearly cycle, repeating</div>
        <div className="card-pad">
          {P.phases.map((p) => (
            <div key={p.id} style={{ marginBottom: 12 }}>
              <div style={{ fontWeight: 900, fontSize: 14 }}>{p.name.split("—")[0].trim()}</div>
              <div className="muted small">{p.weeksLabel} · {p.intro[0]}</div>
              <div className="small" style={{ marginTop: 3 }}>{p.deloadHead}</div>
              {p.deloadExtra && <div className="small">{p.deloadExtra}</div>}
            </div>
          ))}
          <p className="small" style={{ margin: "4px 0 0", fontWeight: 700 }}>
            The 12-month template auto-repeats: week 53 = Year 2 · week 1. Workouts never change
            with body weight or body fat — only the nutrition adapts.
          </p>
        </div>
      </div>

      {/* collapsed section rows — each opens a full-screen sheet */}
      {sections.map((s) => (
        <button
          key={s.id}
          type="button"
          className="accline"
          onClick={() => setOpenId(s.id)}
          aria-expanded={openId === s.id}
        >
          <span>{s.title}</span>
          <span className="accline-arrow" aria-hidden="true">›</span>
        </button>
      ))}

      {/* the opened section takes the whole screen (same sheet pattern as the warm-up) */}
      {open && (
        <div className="sheet" role="dialog" aria-modal="true" aria-label={open.title} ref={sheetRef}>
          <div className="sheet-inner">
            <div className="sheet-head">
              <div style={{ minWidth: 0 }}>
                <div className="kicker">Rules</div>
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
                  {open.title}
                </div>
              </div>
              <button
                className="iconbtn"
                onClick={() => setOpenId(null)}
                title="Close"
                aria-label="Close section"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M5 5l14 14M19 5L5 19" />
                </svg>
              </button>
            </div>
            <div className="wrap">
              <div className="card">
                <div className="card-pad">{open.body}</div>
              </div>
            </div>
            <div className="wrap" style={{ paddingBottom: 24 }}>
              <button className="btn solid" onClick={() => setOpenId(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}





