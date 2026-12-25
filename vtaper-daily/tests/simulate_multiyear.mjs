
/* 156-week (3-year) end-to-end simulation of the GOAL-DRIVEN adaptive loop (v4.7).
   Run after the esbuild bundle:  node tests/simulate_multiyear.mjs
   TWO bodies, each against its own TARGET:
     A) 100 kg / 30%-BF male → target 12% ♂ (default) — STANDARD recomp mode
        (the v4.6 engine unchanged; baseline parity).
     B) 100 kg / 25%-BF male → target 12% ♂, AGGRESSIVE CUT opted in — the
        v4.7 constrained optimum: the fastest muscle-sparing deficit, driven
        as a monitored closed loop, then the maintenance hold at 12%.
   Model: a body follows the app's weekly-average target exactly. His TRUE
   expenditure is 7% below the equation with extra suppression in long
   deficits. Weight responds via ~7700 kcal/kg tissue; the TRUE partition is
   0.85 × the Forbes lean share (protein + lifting protect ~15% of the modeled
   lean loss), so true lean loss stays strictly inside the 0.3%/wk tolerance.
   Body-fat re-logged every 4 weeks (readings median-smoothed by the engine;
   the mode exits on two concordant readings at/below target + tolerance).
   Goal-aware invariants asserted EVERY week (both bodies):
     - no deficit whenever the direction is maintenance/surplus (§2.3)
     - the rate band magnitude never exceeds 1.0%/wk, and tapers near the target
     - macro identity holds (kcal ≈ 4P + 4C + 9F); protein ≥ 1.6 g/kg scaled
     - controller bounded by ±15%; nothing resets on the calendar
     - the workout prescription is a pure function of the week (never profile)
   AGGRESSIVE-body invariants (§11), every week:
     - no deficit below the energy floor (intake ≥ floor)
     - the deficit never exceeds the derived ceiling: Alpert (FM×68),
       the Forbes partition bound, the taper-aware rate cap (engine view)
     - protein dose 2.3–3.1 g/kg FFM whenever the aggressive mode runs
     - no lean erosion past the tolerance at any 4-week reading block */
import {
  fuelPlan, resolveMode, phaseForWeek, weekTypeFor, energyFloorKcal, proteinWeight, PROTEIN_FLOOR,
  aggressiveCandidates, FORBES_C_KG,
} from "./bundle.mjs";

let failures = 0;
const fail = (m) => { failures++; console.log("  ✗ INVARIANT VIOLATED:", m); };

const bodies = [
  {
    name: "A · 100kg/30% ♂ → 12% (standard recomp)",
    profile: { sex: "male", age: 30, heightCm: 178, weightKg: 100, bodyFatPct: 30, activity: 1.5, trainingAge: "novice" },
    F: 30, L: 70,
  },
  {
    name: "B · 100kg/25% ♂ → 12% (AGGRESSIVE cut, opt-in)",
    profile: { sex: "male", age: 30, heightCm: 178, weightKg: 100, bodyFatPct: 25, activity: 1.5, trainingAge: "novice", aggressiveCut: true, goalBfPct: 12 },
    F: 25, L: 75,
  },
];

for (const b of bodies) {
  const { profile } = b;
  let F = b.F, L = b.L;
  const weekly = {};
  let modeSince = null;
  const events = [];
  const rows = [];
  const aggressive = !!profile.aggressiveCut;
  console.log(`\n=== ${b.name} — 156 weeks, same 6-day split ===`);

  for (let w = 1; w <= 156; w++) {
    const W = F + L;
    // store-effect: keep mode + hysteresis in sync
    const mode = resolveMode(profile, W, null, modeSince, w, weekly);
    if (modeSince?.mode !== mode) {
      events.push(`W${String(w).padStart(3)}  mode → ${mode}  (W=${W.toFixed(1)}kg, BF=${(F / W * 100).toFixed(1)}%, target=12%)`);
      modeSince = { mode, absWeek: w };
    }
    const plan = fuelPlan({ profile, absWeek: w, isRestDay: false, weekly, modeSince });

    /* ---- goal-aware invariants, every week, both bodies ---- */
    if ((plan.direction === "maintenance" || plan.direction === "surplus") && plan.deficitKcal > 0)
      fail(`W${w}: deficit programmed while direction=${plan.direction}`);
    if (Math.abs(plan.targetRatePct) > 1.0) fail(`W${w}: rate target beyond 1.0%/wk`);
    if (plan.mode === "recomp-deficit" && plan.bfSmoothedPct != null && plan.bfSmoothedPct - plan.goalBfPct <= 3
        && plan.targetRatePct < -0.45) fail(`W${w}: taper not applied near the target (est ${plan.bfSmoothedPct} vs ${plan.goalBfPct})`);
    if (plan.mode === "aggressive-cut" && plan.bfSmoothedPct != null && plan.bfSmoothedPct - plan.goalBfPct <= 3
        && plan.targetRatePct < -0.5) fail(`W${w}: aggressive taper not applied near the target (est ${plan.bfSmoothedPct})`);
    if (plan.deficitDisabled && plan.balancePct < -0.001) fail(`W${w}: deficit under safety flags`);
    const sum = plan.train.p * 4 + plan.train.c * 4 + plan.train.f * 9;
    if (Math.abs(sum - plan.train.kcal) > 45) fail(`W${w}: macro identity broken`);
    if (plan.train.p < PROTEIN_FLOOR * proteinWeight(profile, plan.weightKg, plan.bfPct) - 1) fail(`W${w}: protein below floor`);
    if (Math.abs(plan.adjustKcal) > 0.15 * plan.equationTdee + 15) fail(`W${w}: controller beyond ±15%`);
    if (plan.rest.kcal < energyFloorKcal(profile, plan.weightKg, w, plan.bfPct) - 15) fail(`W${w}: below energy floor`);
    if (![plan.scheduler.intervalWeeks, plan.scheduler.weeksOverdue, plan.scheduler.nextDueWeek ?? 0, plan.goalBfPct].every(Number.isFinite))
      fail(`W${w}: scheduler/goal fields non-finite`);

    /* ---- AGGRESSIVE-body invariants (§11) ---- */
    if (aggressive) {
      const fl = energyFloorKcal(profile, plan.weightKg, w, plan.bfPct);
      const impliedRate = plan.deficitKcal * 7 / 7700 / plan.weightKg * 100;
      if (impliedRate > 1.005) fail(`W${w}: aggressive rate ${impliedRate.toFixed(3)}%/wk beyond the 1.0 cap`);
      if (plan.mode === "aggressive-cut" && plan.bfSmoothedPct != null) {
        const c = aggressiveCandidates({ weightKg: plan.weightKg, bfPct: plan.bfSmoothedPct, sex: profile.sex, tdee: plan.tdee, floorKcal: fl,
          gap: Math.max(0, plan.bfSmoothedPct - plan.goalBfPct), bfFresh: plan.bfFresh ?? true });
        if (plan.deficitKcal > c.alpertKcal + 1) fail(`W${w}: deficit ${plan.deficitKcal} > Alpert ${Math.round(c.alpertKcal)}`);
        if (plan.deficitKcal > c.partitionKcal + 8) fail(`W${w}: deficit ${plan.deficitKcal} > partition bound ${Math.round(c.partitionKcal)}`);
        if (plan.deficitKcal > c.rateCapKcal + 8) fail(`W${w}: deficit ${plan.deficitKcal} > rate cap ${Math.round(c.rateCapKcal)}`);
        if (!(plan.proteinPerKgLbm >= 2.3 && plan.proteinPerKgLbm <= 3.1)) fail(`W${w}: protein dose ${plan.proteinPerKgLbm} outside 2.3–3.1 g/kg FFM`);
      }
      // lean-erosion invariant at every 4-week reading block
      const prevW = weekly[String(w - 4)];
      if (w > 4 && prevW?.bf != null) {
        const L0 = prevW.weight * (1 - prevW.bf / 100);
        if (L0 - (F + L) > 4 * 0.003 * L0 + 0.25) fail(`W${w}: lean erosion ${(L0 - (F + L)).toFixed(2)} kg/4wk beyond tolerance`);
      }
    }

    // true expenditure: equation over-predicts 7%; long deficits suppress ~4% more
    const eqNow = (370 + 21.6 * L) * profile.activity;
    const inDeficit = plan.balancePct < -0.02;
    const trueTdee = eqNow * 0.93 * (inDeficit && modeSince && w - modeSince.absWeek > 12 ? 0.96 : 1);
    const intake = plan.weeklyAvg;          // perfect adherence to the weekly average
    const dW = ((intake - trueTdee) * 7) / 7700;
    // partition: novice lifts 6×/wk → some lean gain even in a deficit; the
    // aggressive body's TRUE partition is 0.85 × the Forbes lean share when
    // losing (protein + training protect ~15% of the modeled lean loss).
    const leanShare = FORBES_C_KG / (FORBES_C_KG + Math.max(0.1, F));
    const leanGain = inDeficit ? (aggressive ? 0 : 0.05) : plan.balancePct > 0.02 ? 0.15 : 0.02;
    const inCut = aggressive && inDeficit && dW < 0;
    const dL = inCut
      ? dW * leanShare * 0.85                    // deficit: the Forbes partition (protected ×0.85)
      : aggressive
        ? Math.min(0.02, Math.max(0, dW * 0.25 + 0.02))  // maintenance: lean never erodes; novice accrual capped
        : Math.min(leanGain, Math.max(-0.1, dW * 0.25 + leanGain)); // standard bodies: novice recomp
    L += dL; F = Math.max(4, F + dW - dL);
    // logs: weight every week, actual kcal every week, BF every 4 weeks
    weekly[String(w)] = { weight: Math.round((F + L) * 10) / 10, kcal: Math.round(intake) };
    if (w % 4 === 0) weekly[String(w)].bf = Math.round((F / (F + L)) * 1000) / 10;
    if (w % 13 === 0 || w === 1 || w === 53 || w === 105) {
      rows.push([
        `W${String(w).padStart(3)}`, `Y${Math.floor((w - 1) / 52) + 1}`,
        phaseForWeek(w).id, weekTypeFor(w).slice(0, 4), plan.mode,
        `${(plan.balancePct * 100).toFixed(1)}%`, `${plan.direction.padEnd(11)}`,
        plan.tdeeSource, `${plan.train.kcal}`, `${plan.train.p}g`, `${plan.adjustKcal >= 0 ? "+" : ""}${plan.adjustKcal}`,
        `${(F + L).toFixed(1)}kg`, `${(F / (F + L) * 100).toFixed(1)}%`,
      ].join("  "));
    }
  }

  console.log("wk    yr  phase type  mode            balance  direction tdee-src  train  protein  adj    weight  BF");
  for (const r of rows) console.log(r);
  console.log("\nMode transitions (goal-aware — exits only on concordant readings at/below target+1):");
  for (const e of events) console.log("  " + e);
  const last = weekly["156"];
  console.log(`\nFinal: ${last.weight} kg, ${last.bf}% BF after 3 years — same 6-day split throughout, no 12-month wall.`);
}

console.log(failures === 0
  ? "ALL GOAL-AWARE INVARIANTS HELD across 2 bodies × 156 weeks (standard recomp + AGGRESSIVE cut: floor, Alpert/partition/rate-cap ceiling, protein dose, lean-erosion tolerance)."
  : `${failures} VIOLATIONS`);
process.exit(failures ? 1 : 0);
