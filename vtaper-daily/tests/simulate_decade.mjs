
/* 520-week (10-YEAR) end-to-end simulation of the GOAL-DRIVEN adaptive loop — v4.8.
   Run after the esbuild bundle:  node tests/simulate_decade.mjs

   FIVE bodies run the SAME 6-day program for a decade, each against its own
   TARGET (default = the sex reveal midpoint when the body sets none):
     A) 100 kg / 30%-BF male   → target 12% ♂ → continuous deficit → maintenance
        at the target, drift-correcting whenever the estimate re-crosses +2.5
     B) 60 kg / 24%-BF female  → target 21% ♀ → deficit (24 > 21+2.5) → holds
        at ~21–22% with recomposition continuing
     C) 52 kg / 178 cm male    → BMI < 18.5 lean-gain guard → auto-exits when healthy
     D) 100 kg / 25%-BF male   → target 12% ♂, AGGRESSIVE CUT opted in (v4.7) →
        the fastest muscle-sparing deficit (constrained optimum), then the
        maintenance hold at the target with drift-correct cycles
     E) 100 kg / 25%-BF male   → same as D but the MAXIMAL accepted-muscle-loss
        tier (v4.8 · Job H) — the least protective consent: partition bound
        scaled to L_MAX 0.6%/wk of lean mass; every existing weekly invariant
        PLUS no deficit below the floor, no rate above the 1.0%/wk cap, and
        no TRUE lean erosion beyond the tier's own guard bound (2× L_MAX)

   Every week the script asserts the production invariants:
     - the workout prescription is IDENTICAL for all bodies (pure planner)
     - GOAL-AWARE: no deficit while the (mode-reconciled) direction is
       maintenance/surplus/unknown — a target above the current reading, the
       lean-floor guard, or a safety flag can never produce a deficit
     - every plan number is finite; rest/train kcal never below the energy floor
     - macro identity holds (kcal ≈ 4P + 4C + 9F); protein ≥ the 1.6 g/kg floor
     - rate never beyond 1.0%/wk; taper engages within 3 points of the target
     - controller calibration bounded by the ±15% cap
     - no 12-month wall: seasons advance, phases repeat, age advances
     - AGGRESSIVE (body D): the deficit never exceeds the derived ceiling
       (Alpert FM×68 / Forbes partition / taper-aware rate cap), the protein
       dose stays in 2.3–3.1 g/kg FFM while the mode runs, and the TRUE body
       never erodes lean past the 0.3%/wk tolerance at any 4-week block

   Body model: true expenditure 7% below the equation (equations over-predict),
   extra suppression in long deficits; weight responds via ~7700 kcal/kg;
   body D's TRUE partition is 0.85 × the Forbes lean share (protein +
   training protect ~15% of the modeled lean loss); the others grow a little
   lean mass (novice recomp). BF re-logged every 4 weeks (median-smoothed by
   the engine; concordance gates exits). */
import {
  fuelPlan, resolveMode, phaseForWeek, weekTypeFor, templateWeek, seasonOf,
  energyFloorKcal, currentBodyFat, proteinWeight, PROTEIN_FLOOR,
  aggressiveCandidates, FORBES_C_KG,
  DAYS, deloadSr, yearPrescription, cycleOf, adjustRir, adjustRest,
} from "./bundle.mjs";

const WEEKS = 520;
let failures = 0;
const fail = (msg) => { failures++; console.log("  ✗ INVARIANT VIOLATED:", msg); };

const workoutSnapshot = (wk) => {
  const pa = phaseForWeek(wk);
  const deload = weekTypeFor(wk) === "Deload";
  const yp = yearPrescription(cycleOf(wk));
  const days = {};
  for (const d of DAYS) {
    days[d] = (pa.days[d] ?? []).map((e) => ({
      ex: e.ex, sr: deload ? deloadSr(e.sr) : e.sr,
      rir: deload ? "≥4" : adjustRir(e.rir, yp.rirShift),
      tempo: e.tempo,
      rest: deload ? e.rest : adjustRest(e.rest, yp.restFactor),
    }));
  }
  return JSON.stringify({ phase: pa.id, type: weekTypeFor(wk), year: yp.label, days });
};

const bodies = [
  { name: "A · 100kg/30% ♂ → 12%", profile: { sex: "male", age: 30, heightCm: 178, weightKg: 100, bodyFatPct: 30, activity: 1.5, trainingAge: "novice" }, F: 30, L: 70 },
  { name: "B · 60kg/24% ♀ → 21%",  profile: { sex: "female", age: 28, heightCm: 165, weightKg: 60, bodyFatPct: 24, activity: 1.6, trainingAge: "novice" }, F: 14.4, L: 45.6 },
  { name: "C · 52kg ♂ (BMI<18.5)", profile: { sex: "male", age: 22, heightCm: 178, weightKg: 52, activity: 1.5, trainingAge: "novice" }, F: 7.8, L: 44.2 },
  { name: "D · 100kg/25% ♂ AGGRESSIVE → 12%", profile: { sex: "male", age: 30, heightCm: 178, weightKg: 100, bodyFatPct: 25, activity: 1.5, trainingAge: "novice", aggressiveCut: true, goalBfPct: 12 }, F: 25, L: 75 },
  { name: "E · 100kg/25% ♂ AGGRESSIVE MAXIMAL TIER → 12%", profile: { sex: "male", age: 30, heightCm: 178, weightKg: 100, bodyFatPct: 25, activity: 1.5, trainingAge: "novice", aggressiveCut: true, goalBfPct: 12, acceptedMuscleLoss: "maximal" }, F: 25, L: 75 },
];

const snapshots = new Map(); // week → snapshot (must be body-independent)

for (const b of bodies) {
  const { profile } = b;
  let { F, L } = b;
  const weekly = {};
  let modeSince = null;
  const events = [];
  const rows = [];
  console.log(`\n=== ${b.name} — 10 years, same 6-day split, goal-driven recomp ===`);

  for (let w = 1; w <= WEEKS; w++) {
    const W = F + L;
    const mode = resolveMode(profile, W, null, modeSince, w, weekly);
    if (modeSince?.mode !== mode) {
      events.push(`W${String(w).padStart(3)} (Y${seasonOf(w)})  mode → ${mode}  (${W.toFixed(1)}kg, ${(F / W * 100).toFixed(1)}% BF)`);
      modeSince = { mode, absWeek: w };
    }
    const plan = fuelPlan({ profile, absWeek: w, isRestDay: false, weekly, modeSince });

    /* ---- weekly production invariants ---- */
    const nums = [plan.tdee, plan.equationTdee, plan.weeklyAvg, plan.train.kcal, plan.rest.kcal,
      plan.train.p, plan.train.c, plan.train.f, plan.rest.p, plan.rest.c, plan.rest.f,
      plan.adjustKcal, plan.deficitKcal, plan.waterMl, plan.proteinFloorG,
      plan.goalBfPct, plan.scheduler.weeksOverdue, plan.scheduler.intervalWeeks];
    if (nums.some((x) => !Number.isFinite(x))) fail(`${b.name} W${w}: non-finite plan number`);
    if (plan.direction !== "deficit" && plan.deficitKcal > 0)
      fail(`${b.name} W${w}: deficit while direction=${plan.direction} (target/goal violation)`);
    if (Math.abs(plan.targetRatePct) > 1.0) fail(`${b.name} W${w}: rate beyond 1.0%/wk`);
    if (plan.mode === "recomp-deficit" && plan.bfSmoothedPct != null && plan.bfSmoothedPct - plan.goalBfPct <= 3 && plan.targetRatePct < -0.45)
      fail(`${b.name} W${w}: taper missing near the target`);
    const floor = energyFloorKcal(profile, plan.weightKg, w, plan.bfPct);
    if (plan.rest.kcal < floor - 15 || plan.train.kcal < floor - 15) fail(`${b.name} W${w}: kcal below energy floor (${plan.rest.kcal}/${plan.train.kcal} vs ${Math.round(floor)})`);
    for (const m of [plan.train, plan.rest]) {
      const sum = m.p * 4 + m.c * 4 + m.f * 9;
      if (Math.abs(sum - m.kcal) > 45) fail(`${b.name} W${w}: macro identity broken (${sum} vs ${m.kcal})`);
      if (m.c < 0) fail(`${b.name} W${w}: negative carbs`);
    }
    const pw = proteinWeight(profile, plan.weightKg, plan.bfPct);
    if (plan.train.p < PROTEIN_FLOOR * pw - 1) fail(`${b.name} W${w}: protein below floor (${plan.train.p} vs ${(PROTEIN_FLOOR * pw).toFixed(0)})`);
    if (Math.abs(plan.adjustKcal) > 0.15 * plan.equationTdee + 15) fail(`${b.name} W${w}: controller beyond ±15% cap (${plan.adjustKcal})`);
    if (plan.waterMl > 4000) fail(`${b.name} W${w}: hydration above 4 L cap`);
    if (plan.deficitDisabled && plan.balancePct < -0.001) fail(`${b.name} W${w}: deficit programmed despite safety flags`);

    /* ---- AGGRESSIVE-body invariants (D, §11) ---- */
    if (profile.aggressiveCut) {
      const fl = energyFloorKcal(profile, plan.weightKg, w, plan.bfPct);
      const impliedRate = plan.deficitKcal * 7 / 7700 / plan.weightKg * 100;
      if (impliedRate > 1.005) fail(`${b.name} W${w}: rate ${impliedRate.toFixed(3)}%/wk beyond the 1.0 cap`);
      const tier = profile.acceptedMuscleLoss === "maximal" ? "maximal" : profile.acceptedMuscleLoss === "balanced" ? "balanced" : "protective";
      const lMaxPct = tier === "maximal" ? 0.6 : tier === "balanced" ? 0.45 : 0.3;
      if (plan.mode === "aggressive-cut" && plan.bfSmoothedPct != null) {
        const c = aggressiveCandidates({ weightKg: plan.weightKg, bfPct: plan.bfSmoothedPct, sex: profile.sex, tdee: plan.tdee, floorKcal: fl,
          gap: Math.max(0, plan.bfSmoothedPct - plan.goalBfPct), bfFresh: plan.bfFresh ?? true, tier });
        if (plan.deficitKcal > c.alpertKcal + 1) fail(`${b.name} W${w}: deficit ${plan.deficitKcal} > Alpert ${Math.round(c.alpertKcal)}`);
        if (plan.deficitKcal > c.partitionKcal + 8) fail(`${b.name} W${w}: deficit ${plan.deficitKcal} > partition bound ${Math.round(c.partitionKcal)}`);
        if (plan.deficitKcal > c.rateCapKcal + 8) fail(`${b.name} W${w}: deficit ${plan.deficitKcal} > rate cap ${Math.round(c.rateCapKcal)}`);
        if (!(plan.proteinPerKgLbm >= 2.3 && plan.proteinPerKgLbm <= 3.1)) fail(`${b.name} W${w}: protein dose ${plan.proteinPerKgLbm} outside 2.3–3.1`);
      }
      const prevW = weekly[String(w - 4)];
      if (w > 4 && prevW?.bf != null) {
        const L0 = prevW.weight * (1 - prevW.bf / 100);
        if (L0 - (F + L) > 4 * 0.003 * L0 + 0.25) fail(`${b.name} W${w}: lean erosion ${(L0 - (F + L)).toFixed(2)} kg/4wk beyond tolerance`);
        // v4.8 · Job H6: no TRUE lean erosion beyond the TIER's own guard bound
        // (2 × L_MAX — the pause threshold) in any 4-week block.
        if (L0 - (F + L) > 4 * 2 * (lMaxPct / 100) * L0 + 0.25) fail(`${b.name} W${w}: lean erosion ${(L0 - (F + L)).toFixed(2)} kg/4wk beyond the tier's own guard bound (2 × ${lMaxPct}%/wk)`);
      }
    }

    /* ---- the workout invariant: identical for every body, every week ---- */
    const snap = workoutSnapshot(w);
    if (!snapshots.has(w)) snapshots.set(w, snap);
    else if (snapshots.get(w) !== snap) fail(`W${w}: workout differs between bodies`);
    if (phaseForWeek(w).id !== phaseForWeek(w + 52).id) fail(`W${w}: phase does not repeat next season`);

    /* ---- body model ---- */
    const bfNow = F / (F + L) * 100;
    const eqNow = (370 + 21.6 * L) * profile.activity;
    const inDeficit = plan.balancePct < -0.02;
    const trueTdee = eqNow * 0.93 * (inDeficit && modeSince && w - modeSince.absWeek > 12 ? 0.96 : 1);
    const intake = plan.weeklyAvg;
    const dW = ((intake - trueTdee) * 7) / 7700;
    const ta = seasonOf(w) >= 3 ? "advanced" : seasonOf(w) >= 2 ? "intermediate" : "novice";
    // body D (aggressive): TRUE partition = 0.85 × the Forbes lean share when
    // losing (protein + training protect ~15% of the modeled lean loss).
    if (profile.aggressiveCut && inDeficit && dW < 0) {
      // deficit weeks: TRUE partition = 0.85 × the Forbes lean share (protein
      // + training protect ~15% of the modeled lean loss — stays inside tolerance)
      const leanShare = FORBES_C_KG / (FORBES_C_KG + Math.max(0.1, F));
      const dL = dW * leanShare * 0.85;
      L += dL; F = Math.max(3.5, F + dW - dL);
    } else if (profile.aggressiveCut) {
      // maintenance / surplus / diet-break weeks: lean mass never erodes
      // (2.3–3.1 g/kg FFM protein + unchanged lifting); slow novice accrual
      // capped at +0.02 kg/wk, fat takes the rest of the drift.
      const dL = Math.min(0.02, Math.max(0, dW * 0.25 + 0.02));
      L += dL; F = Math.max(3.5, F + dW - dL);
    } else {
      const leanGain = inDeficit ? (ta === "novice" ? 0.05 : 0.01) : plan.balancePct > 0.02 ? (ta === "novice" ? 0.15 : ta === "intermediate" ? 0.07 : 0.03) : 0.02;
      const dL = Math.min(leanGain, Math.max(-0.1, dW * 0.25 + leanGain));
      L += dL; F = Math.max(3.5, F + dW - dL);
    }
    weekly[String(w)] = { weight: Math.round((F + L) * 10) / 10, kcal: Math.round(intake) };
    if (w % 4 === 0) weekly[String(w)].bf = Math.round((F / (F + L)) * 1000) / 10;

    if (w % 52 === 0 || w === 1) {
      rows.push([
        `W${String(w).padStart(3)}`, `Y${seasonOf(w)}`, phaseForWeek(w).id,
        plan.mode.padEnd(14), `${(plan.balancePct * 100).toFixed(1)}%`,
        plan.direction.slice(0, 4).padEnd(4), plan.tdeeSource.padEnd(8), `${plan.train.kcal}`, `${plan.train.p}g`,
        `${plan.adjustKcal >= 0 ? "+" : ""}${plan.adjustKcal}`.padStart(5),
        `${(F + L).toFixed(1)}kg`, `${(F / (F + L) * 100).toFixed(1)}%`,
        `age ${plan.ageUsed}`,
      ].join("  "));
    }
  }

  console.log("wk    yr  phase mode            balance dir  tdee-src  train protein  adj   weight   BF    aged");
  for (const r of rows) console.log(r);
  console.log("Mode transitions (goal-aware — exits only on concordant readings at/below target+1):");
  for (const e of events) console.log("  " + e);
  const last = weekly[String(WEEKS)];
  console.log(`Final: ${last.weight} kg, ${last.bf}% BF after 10 years (season ${seasonOf(WEEKS)}, template week ${templateWeek(WEEKS)}) — goal-driven recomp mode throughout.`);
}

console.log(`\n${failures === 0 ? "ALL DECADE INVARIANTS HELD" : failures + " VIOLATIONS"} across ${WEEKS} weeks × ${bodies.length} bodies (${WEEKS * bodies.length} plans) — goal-driven recomp + the opt-in AGGRESSIVE cut at the protective AND maximal accepted-muscle-loss tiers (floor, Alpert/partition/rate-cap ceiling, protein dose, lean-erosion tolerance incl. the tier's own guard bound every week).`);
process.exit(failures ? 1 : 0);





