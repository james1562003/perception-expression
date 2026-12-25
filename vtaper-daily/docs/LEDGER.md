# The V-Taper Daily constants ledger

Every constant the engine uses, every design decision it encodes, and the research
source behind each one. The engine suite's traceability guard (§59) asserts on
every test run that every `ENGINE_CONSTANTS` row name appears in this ledger.

Three appendices:

- **Appendix A — the research ledger**: every source behind a constant, and what
  the source drives.
- **Appendix B — the design-rationale ledger**: every DESIGN value with its
  anchor, its conservatism direction, and the enforcing test or guard.
- **Appendix C — the calculation ledger**: every formula with its symbols,
  constants, and the file/function that computes it.

Internal designs appear only in Appendix B — never with citations. No blog,
forum or vendor page (other than A24, labeled as a technical report and used
only for a MED-flagged calibration bound) justifies any constant.

# Appendix A · Research ledger

Format: source (authors, year, venue) — population/design/effect — link —
confidence — drives. "Drives" names the engine constant, rule, or copy string
the source justifies.

## Nutrition & physiology sources

**A1. Hodgdon & Beckett 1984 (U.S. Navy tape equations)** — anthropometric
validation vs hydrostatic weighing; individual error ±3–4% body fat. HIGH —
drives the Navy male/female formulas (`navyBodyFat`), the tape tier's error
model (`Navy tape error` ±3–4%), the goal tolerance (+1), the re-entry margin
(+2.5), the projection width (×1.4/×1.8), and the L_MAX noise-floor anchor.

**A2. Deurenberg 1991 (BMI/age/sex regression)** — SEE ≈ 5–6% BF for
individuals. LOW — drives the Deurenberg fallback formula (gate: BMI ≥ 30,
routing-only, never BMR/protein/aggressive sizing).

**A3. Garthe, Raastad, Refsnes, Koivisto & Sundgot-Borgen 2011, *Eur J Appl
Physiol*** — n=24 elite athletes, 4 RT sessions/wk, DEXA, two arms. Slow arm
0.7 %BW/wk (8.5±2.2 wk): LBM +2.1%±0.4%. Fast arm: target 1.4, achieved
1.0±0.4 %BW/wk, restriction 30%±4% (5.3±0.9 wk): LBM −0.2%±0.7%
(statistically unchanged). https://europepmc.org/article/MED/21558571 HIGH —
drives the deficit rate bands, the aggressive rate cap + taper, the L_MAX
anchor (protective tier), the maximal tier's Forbes-projected tolerance, and
the tier table in §5.

**A4. Helms, Aragon & Fitschen 2014, *JISSN*** — lean athletes in energy
restriction; 0.5–1.0 %BW/wk; protein 2.3–3.1 g/kg FFM. HIGH — drives the
deficit protein dose (tier-invariant), the rate bands, the
PROFILE_REVIEW_WEEKS derivation input (0.5–0.7 band).

**A5. Forbes 1999 (dynamic equation, C = 10.4 kg)** + **Hall 2004 *Lancet*** +
**Chow & Hall 2006** — the partition model ΔFFM/ΔFM = C/FM. MED — drives
`FORBES_C_KG`, the lean share `C/(FM+C)`, the partition bound, and the tier
derivation in §5.

**A6. Heymsfield, Gonzalez, Shen, Redman & Thomas 2014, *Obes Rev* 15(4):310** —
critical review of the "quarter-FFM rule"; dynamic FFM/FM relations; lean
losses with dieting typically small.
https://pmc.ncbi.nlm.nih.gov/articles/PMC3970209/ MED — validates the partition
model's use and the honest statement that the projection over-predicts lean
loss in trained bodies (tier anchoring).

**A7. Roberts, Helms, Trexler & Fitschen 2020, *J Hum Kinet* 71:79** —
physique athletes: 1.8–2.7 g/kg protein; ≤0.5 %BW/wk preferable for FFM
retention; 4–5 protein boluses/day; meal frequency is practicality, not
physiology. https://pmc.ncbi.nlm.nih.gov/articles/PMC7052702/ HIGH — drives the
per-meal dose chain (A8), the meals honesty note's "daily total primary"
framing, and the per-meal minimum's context.

**A8. Moore, Robinson, Wolfe et al. 2009** — 20 g egg protein near-maximal
post-exercise in ~80-kg trained men; plateau by 40 g. HIGH (acute) — drives the
low bound of the per-meal minimum (≈0.25 g/kg).

**A9. Witard et al. 2014** — 20 g whey maximal after lower-body RT; 40 g no
greater. HIGH (acute) — corroborates A8.

**A10. Macnaughton et al. 2016** — 40 g > 20 g MPS after WHOLE-body RT. HIGH
(acute) — sets the upper context for whole-body sessions (the 0.4–0.55
practical target's origin).

**A11. Areta, Hawley, Ye et al. 2013** — 12-h tracer: 4×20 g every 3 h > 2×40
g > 8×10 g for MPS AUC. HIGH (acute) — drives the per-meal minimum's floor
direction (the 8×10 g arm = 0.125 g/kg was the weakest) and the honesty note's
"distribution secondary" citation.

**A12. Schoenfeld & Aragon 2018** — per-meal practical target 0.4–0.55 g/kg
across 3–4+ meals. MED (extrapolated to free-living) — the practical target
bound of the per-meal minimum.

**A13. Hudson, Bergia & Campbell 2020, *Front Nutr* 7:575** — systematic
review: protein distribution evidence does not support strong per-meal claims;
matched totals dominate. https://pmc.ncbi.nlm.nih.gov/articles/PMC7285146/ MED
— the honesty note's "daily total primary" citation.

**A14. Ruiz-Castellano et al. 2021, *Nutrients* 13:301** — narrative review,
resistance-trained athletes: 2.2–3.0 g/kgBW/day across 3–6 meals, 0.40–0.55
g/kgBW/meal; 0.5–1.0%/wk for FFM retention.
https://pmc.ncbi.nlm.nih.gov/articles/PMC8471721/ MED — corroborates A12 and
the rate bands; cited in the honesty note and the anchors section.

**A15. ISSN position stand (Aragon et al. 2026, *JISSN*)** — 1.2–1.6 g/kg
general loss; 1.6–2.2+ with RT; ≈2.3–3.1 g/kg FFM for lean trained lifters
cutting; echoes the 0.4–0.55 g/kg/meal target. HIGH — drives the deficit
protein ranges and corroborates the per-meal chain.

**A16. Nelson, Weinsier, Long et al. 1992 (via Lindsey, Bowles, Roush et al.
2021, *Int J Exerc Sci*)** — FFM contributes ≈13 kcal/kg/day to RMR.
https://pmc.ncbi.nlm.nih.gov/articles/PMC8758174/ MED — drives the
consent-tier cost copy ("each kg of lean mass not preserved costs ≈13 kcal/day
of resting metabolism ≈ 0.6 kg fat/yr at unchanged intake").

**A17. Longland, Oikawa, Mitchell et al. 2016** — 40% deficit + 2.4 g/kg
protein + heavy training GAINED lean mass in athletes. HIGH — the max-deficit
context (35% conservative cap).

**A18. Morton et al. 2018, *BJSM* meta** — 1.6 g/kg plateau; upper CI 2.2.
HIGH — the protein floor `PROTEIN_FLOOR`.

**A19. Frankenfield 2005** — Mifflin-St Jeor validation. HIGH — the BMR seed
choice.

**A20. Alpert 2005** — fat-derived transfer ≈290 kJ/kg FM/day ≈ 68 kcal/kg/day.
HIGH — the Alpert ceiling rail.

**A21. Wishnofsky 1958 via Hall 2008** — 7,700 kcal/kg adipose tissue. MED —
`KCAL_PER_KG`.

**A22. Trexler, Smith & Zachwieja 2014** — adaptive thermogenesis. MED — the
adaptive-TDEE blend/slew design anchor.

**A23. Byrne et al. 2018 (MATADOR) + Peos et al. 2021 (ICECAP)** —
intermittent restriction evidence MIXED. MED — the diet-break cadence, honestly
framed.

**A24. MacroFactor algorithm-accuracy report (vendor technical report; the
app's own adherence-check literature)** — median expenditure error ≈135 kcal
after 3–4 weeks of consistent logs. MED — drives the calibration-stage
boundaries and copy.

**A25. Garthe et al. 2013 (weight-gain guidance, 8–12 wk)** — confirms no
additional measured cut-rate arms exist beyond A3. MED — negative finding
recorded (tier count = 2 measured arms + 1 DESIGN interpolation).

**A26. The Rules-tab training anchors (Pelland 2026 volume dose-response;
Oranchuk 2019 isometrics; Schoenfeld 2017 load; Haugen 2023 machines; Larsen
2025 cables; Muyor 2023 chest EMG; Maeo 2023 overhead triceps; Maeo 2021
seated leg curl; Kinoshita 2023 calves; Plotkin 2023 hip thrust; Kobayashi
2026 curls; Robinson 2024 proximity-to-failure; Bohm 2015 tendon; Behm 2016
stretching; Girginer 2025 RAMP; Van Every 2025 sarcoplasmic; 2025
recomposition review; Naddafha 2026 recomputation algorithms; Lahav 2025
same-lifting-in-deficit; Bickel 2011 maintenance; 2024 Compendium rope METs)**
— HIGH/MED per row — drive the training tables and the Rules → Evidence list.

**A27. Sundgot-Borgen & Garthe 2011 (elite athletes position stand)** —
documents the medical-safety frame for weight-class athletes. MED — corroborates
the refusal list framing.

## Training-method sources (the ONE growth method)

| source | drove |
|---|---|
| Pelland et al. 2026, *Sports Medicine* (67 studies) | V1 weekly tiers 5–10 fractional sets / 4 minimum-effective; strength saturation; the B4 dose |
| Remmert et al. 2026 (per-session meta) | V2 per-session cap ≤4 direct sets/sub-component |
| Robinson et al. 2024, *Sports Medicine* | V5 RIR 1–2 / 0–1 bands |
| Wu et al. 2026, BMC SSMR (20 RCTs) | V5 failure-not-required resolution; straight sets |
| Boutagy & McKean 2026; Hamarsland 2021; Schoenfeld 2019; Grgic 2019 | V3 frequency-null → 2–3 exposures as distribution |
| Tsartsapakis 2026 | V1/V5 the stimulus:fatness-ratio framing; 12–20 sets context |
| Singer 2024; Grgic 2018 | V6 rest 150/120/90/75/60 s fixed |
| Enes 2025 | V7 tempo trivial → controlled 2–3 s eccentric + 1 s stretch hold |
| Wolf 2025; Havers 2025; Larsen 2025; Wolf 2026; Varovic 2025 | V8/V9 full ROM + stretch emphasis; partials rejected |
| Pedrosa/Pereira/Kassiano 2026 | V11 the long-length + external-torque selection rule |
| Kobayashi 2026; Maeo 2023; Kinoshita 2023; Kinoshita 2026; Maeo 2021 | V11 the exact exercise choices (incline curl, overhead extension, standing calf, leg extension, seated curl) |
| Attarieh 2026; Krause Neto 2025; Plotkin 2023 | V19 glute dose + hip-thrust choice + the cap relaxation |
| Kassiano 2024 | V1/V19 calf volume 6+6 |
| Olmos 2026 | V4 combined-spectrum support (6–10 + 8–15 spread) |
| Oranchuk 2019 | V13 isometric role re-derivation (removed as a growth channel) |
| Vispute 2011; Shamsi 2016 | V19 rectus cap + waist honesty |
| Illera-Domínguez 2018; Stock 2017; Lixandrão 2016; Damas 2015; Damas 2016 | V16 onset + ceiling + edema caveat |
| Hortobágyi 2026 | V20 fascicle FL/FA g 0.45/0.47 |
| Nel 2024 | V18 the ~3% tape floor (app copy) |
| Coleman 2024; Pancar 2026; Bell 2023; Travis 2020 | V15 deload clock retained |
| Mariscal Campón 2026; Zhang 2026; Jukic 2023; Pareja-Blanco 2020 | V5 in-set fatigue trade-off context |
| Conceição 2026 | V17 interference none at the app's cardio dose |

# Appendix B · Design-rationale ledger

Each decision: one paragraph + the enforcing test/guard. DESIGN values never
masquerade as measured science — they are labeled DESIGN with their anchor and
conservatism direction.

## Product-invariant decisions

**B1. One workout for every body.** The planner takes no profile input; a
30%-BF beginner runs the exact same phases as a lean one. Enforced: the decade
sim asserts the workout snapshot is byte-identical across all five bodies
every week; the engine suite's workout-invariant section.

**B2. Nutrition-only adaptation.** Body state changes fuel, never training.
Enforced: the sim's "no deficit while direction is maintenance/surplus"
invariant + the frozen planner (C3/C4 byte-match guards vs planner.json).

**B3. The infinite season clock.** Nothing resets at week 52; phases repeat;
age advances. Enforced: the 520-week sim + the "phase repeats next season"
assertion.

**B4. (superseded) The neural-edition paradigm.** Replaced by the ONE growth
method (see the training DESIGN rows below); the honesty caveat (the
sarcoplasmic concept critique, Van Every 2025) remains surfaced in the Rules
anchors. Enforced: Rules copy guards + the anchors section.

**B5. State-driven recomp replacing the calendar cut.** No phase-scheduled
nutrition; direction vs target decides. Enforced: the drift-guard suite
banning the retired ±150 kcal/mini-cut strings from LIVE protocol text + the
D/C8 LIVE-rules assertions.

**B6. Opt-in aggressive cut with informed consent.** A toggle + an explicit
confirmation; refusals named. Enforced: §3-gating assertions + the UI checks
(save blocked without confirmation; refusal banners).

**B7. The guard precedence ladder.** Safety flags → BMI → lean floor →
goal-reached → deficit → standard. Enforced: `resolveMode` ordering
assertions in the suite.

**B8. Controller energy-policy segmentation and uncapped memory.** Calibration
resets only when the energy target genuinely changes; memory never expires.
Enforced: the controller-memory section (decade scale) and the tier-aware
segment key (`aggressive-cut:${tier}`) — a mid-run tier change re-segments.

**B9. localStorage-only privacy + sanitized imports.** No account, no server,
no tracking; imports are untrusted input. Enforced: the sanitizer
import-contract tests (old AND new field values survive; garbage dropped).

**B10. Offline-first service worker.** Cache-first shell, lazy docs cache,
update toast. Enforced: the offline E2E gate (SW registration, offline boot,
cached PDF, update toast) — which once caught the missing-icons defect class.

**B11. De-identification.** The public protocol uses a synthetic worked
example. Enforced: §58 guards (no Client/Frame lines; framing sentence
present; no numeric placeholders in Onboarding).

**B12. Meals preference.** A pacing preference, never a totals lever.
Enforced: the pacing-only invariance assertions (protein/calories/deficit/
routing/controller identical across 2/6/8).

**B13. Tape-tier precedence.** Stated % > derived estimate; the estimate is
computed live, never stored; freshness = the waist input's week. Enforced:
§53 ladder-precedence assertions + the Log.tsx drift guard (no `navyBodyFat`
call in the UI, no estimate button).

**B14. Derived-vs-logged measurement integrity.** A derived estimate must
never be stored as a stated reading: a stored derived value would outrank the
live computation and corrupt the concordance/smoothing semantics that exist
because the tape carries ±3–4% error. Enforced: the A3 drift guards + the
"history BF% cell empty while the Fuel card shows the tape estimate" UI check.

**B15. The grading philosophy.** Grade what is possible at the current
program age; calibration items are "pending", not "missing"; a fresh install
is never punished; Grade A stays reserved for calibrated states. Enforced:
§55 pin assertions + the 60-week no-regression drive.

**B16. The profile/log model.** Profile = stated baseline; log = ground truth;
convergence only by explicit review (G3) or stamp-preserving sync (G4);
ground-truth inputs require an explicit commit (G5). Enforced: the
committed-log-never-mutates-profile assertion, the stamp-preservation and
horizon-skip tests, the draft-purity tests, and the
export-never-sees-staged-drafts UI check.

**B17. The accepted-muscle-loss tier model.** Sovereignty over the
force-vs-speed trade-off INSIDE immutable rails: an enum (never a free number
or slider — consent quality), protein decoupled from the tier,
re-segmentation on tier change, rebound economics stated rather than hidden.
Enforced: §57 (enum sanitation, protein invariance, monotonicity, rails
immunity, re-segmentation, consent-copy content) + the fifth sim body.

**B18. Female-tape unavailability.** A female profile without hip gets a
typed "estimate unavailable" reason — never a crash, never the male formula.
Enforced: §53 + the UI note check.

**B19. Anti-gaming.** Adopting or syncing an old measurement never restarts
its freshness clock. Enforced: the stamp-preservation assertions (bfAbsWeek =
source week; a synced stale bf still scores stale).

**B20. The tape-tier profile-input stamp.** Profile-sourced tape inputs are
stamped at the last review week (default 1): an un-reviewed profile's tape
estimate goes stale at week 12 — the estimate never tightens a deficit on
possibly-stale data. Enforced: the stale-waist assertions in §53.

## Offline-boundary decisions

**B21. Offline boundary — no mirroring of cited science.** The evidence
anchors are plain live-web links; the app never mirrors, bundles, downloads or
prefetches third-party papers or PDFs (licence and staleness). Enforced: the
dependency audit's zero-external-request scenarios + the static grep table +
the sw warm-list assertion (every warm entry is same-origin app bytes).

**B22. Offline boundary — no offline installation of updates.** An update is
by definition an online event; the cached copy stays as-is until the next
online visit (the silent-fail update check while offline is the honest
behavior). Enforced: the offline E2E gate's "back online — update check
silent, no duplicate warm" leg.

**B23. Offline boundary — no offline FIRST-ever visit.** With no cached
shell the worker answers the honest 503 instruction page, never a blank screen
or a fake app. Enforced: the sw contract test asserting the 503 path exists
ONLY inside the no-cached-shell branch of handleNavigation.

## Training-method DESIGN decisions (the ONE growth method)

1. **Glute dynamic effective cap ≤ 12 (relaxed from ≤8)** — anchor: Neto 2025
   SMD 0.71; Attarieh 2026 +9%/10wk; Kinoshita 2026 +15.4% overlap; the
   V-taper metric measures the navel waist (gluteal girth below it).
   Conservatism: the direct dose stays at 6 (inside 5–10), overlap lands
   effective at 11.5 — not an uncapped 16–20 block. Test: §26 dynGlute ≤ 12
   (+ quad ≤ 10 pin retained).
2. **Quad cap ≤ 10 direct** — thigh-silhouette conservatism. Test: §26
   quadDirect ≤ 10.
3. **B1 ramp volumes (M1 ≈ 113 sets) and B4 minimum-effective dose (102)** —
   anchored to Pelland's min-effective tier + the onset timeline; conservative
   (never below 4 weekly sets per sub-component). Test: §26 matrix rows.
4. **Tempo digits (2–3 s eccentric, 1 s stretch hold)** — Enes 2025 says tempo
   is trivial; the digits match the trials' customary range; conservative vs
   super-slow. Test: prescription-parse gate + UI render.
5. **Tape floor transfer (~3% of girth from Nel 2024 waist %TEM)** —
   nearest-anchor transfer from waist-circumference reliability to "any
   girth"; labeled MED in app copy. Test: §32 live-text consistency (the
   honesty strings ship in planner.json `rate`).
6. **The exact 38-exercise selection** — every name is a pre-audited
   v2.1-whitelist base name; the long-length variant per sub-component where
   one exists within the whitelist. Test: §69 whitelist gate.
7. **Phase content under the frozen 52-week clock** — the clock/cycles/
   measurements are structural (storage/scheduler compatibility); only the
   phase CONTENT is re-derived. Test: §69 schema gate + cycles untouched.
8. **THE WALL implementation shape** — the planner is a pure function of the
   week; the nutrition engine cannot see it. Test: §69 wall assertion (3
   bodies × OFF/ON × tiers × 11 weeks incl. W260/520/1040).
9. **Legacy retirement policy** — the v4.10 mode fields are dropped on
   import, G| logs preserved. Test: §70.

# Appendix C · Calculation ledger

Every formula: symbols, constants, file/function.

| # | Formula | Where | Symbols + constants (value · unit · source) |
|---|---|---|---|
| C1 | Navy ♂: BF% = 86.010·log₁₀(w−n) − 70.041·log₁₀(h) + 36.76 | bodyfat.ts `navyBodyFat` | w,n,h in inches (cm ÷ 2.54); coefficients Hodgdon-Beckett 1984 (A1) |
| C2 | Navy ♀: BF% = 163.205·log₁₀(w+hp−n) − 97.684·log₁₀(h) − 78.387 | bodyfat.ts `navyBodyFat` | same; hip REQUIRED (A1) |
| C3 | Tape tier: est = C1/C2(freshest w, n, hp across log→profile); week = w's log week or lastReviewWeek | bodyfat.ts `freshestTapeEstimate` | stamp: profileSync.lastReviewWeek ?? 1 (DESIGN, B20); never stored |
| C4 | Body-fat source ladder: log bf → profile bf → tape → Deurenberg(BMI ≥ 30) → unknown | nutrition.ts `bodyStateEstimate`/`currentBodyFat` | error model ±3–4% (A1); Deurenberg SEE ≈ 5–6% (A2) |
| C5 | Median smoothing: est = median(readings in last 8 wk) | nutrition.ts `bodyStateEstimate` | BF_SMOOTHING_WEEKS = 8 wk (app design) |
| C6 | Katch BMR = 370 + 21.6·LBM | nutrition.ts `bmr` | kcal/day; kg |
| C7 | Mifflin BMR = 10W + 6.25H − 5A + s | nutrition.ts `bmr` | s = +5 ♂ / −161 ♀ (Frankenfield 2005, A19) |
| C8 | TDEE = BMR × activity (1.35–1.8 presets) | nutrition.ts `equationTdee` | presets in profile.ts |
| C9 | Deficit from rate: D = rate%·W·7700/7 | nutrition.ts `deficitToBalance` | KCAL_PER_KG = 7,700 (A21) |
| C10 | Alpert ceiling = FM × 68 | nutrition.ts | ALPERT_KCAL_PER_KG_FM = 68 (A20) |
| C11 | Forbes lean share = C/(FM+C) | nutrition.ts `leanShareOfChange` | FORBES_C_KG = 10.4 kg (A5) |
| C12 | Partition bound: D ≤ L_MAX·7700/7 ÷ leanShare | nutrition.ts `aggressiveCandidates` | L_MAX = tier % × LBM |
| C13 | L_MAX tiers: 0.3 / 0.45 / 0.6 % of lean mass/wk | nutrition.ts `ACCEPTED_MUSCLE_LOSS_TIERS` | protective = frozen v4.7 (A3 slow arm + tape noise floor); maximal = A3 fast arm through C11; balanced = DESIGN (§5) |
| C14 | Muscle guard: soften if erosion > 1×L_MAX(tier); pause if > 2× | nutrition.ts `muscleGuardState` | multiples = frozen v4.7 structure on the tier base (app design; B17) |
| C15 | Rate cap + taper: 1.0 %BW/wk; 0.75 gap ≤ 6 or stale; 0.5 gap ≤ 3 | nutrition.ts `rateBandFor`/`aggressiveCandidates` | Garthe 2011/Helms 2014 (A3, A4); tier-invariant |
| C16 | Energy floor = max(1500/1200, BMR × 1.05) | nutrition.ts `energyFloorKcal` | app safety standard |
| C17 | Controller: ±5%/out-of-band week, ±15% cap, hold-in-band, segment key `mode[:tier][:balance]` | nutrition.ts `controllerReplay`/`segmentKey` | ADJUST_STEP_PCT/CAP_PCT (app design, B8) |
| C18 | Adaptive TDEE: intake − trend·7700/7; blend 0.5–0.75; slew ±5%/wk; clamp ±30% | nutrition.ts `rawAdaptiveTdee` | app design on Trexler 2014 (A22) |
| C19 | Protein: deficit 2.3–3.1 g/kg FFM (2.7 anchor); standard floor/cap 1.6/2.6 g/kg scaled; lean-reference scaling | nutrition.ts | A4/A15/A18 |
| C20 | Meals pacing: perMeal = round((P − preSleep)/count); preSleep = min(40, round(0.15P)) iff count ≥ 4 | nutrition.ts `fuelPlan` | identity: count×perMeal+preSleep = P ± rounding (asserted) |
| C21 | Per-meal minimum = 0.3 g/kg scaling weight | nutrition.ts | derived A8/A11/A12 (B3); note MED, non-blocking |
| C22 | Data quality: score = 45(core) + 12(bfSource) + 10(waist) + 7(fresh) + 10(wt logs) + 6(kcal logs); bands A ≥ 85/B ≥ 70/C ≥ 55/D | nutrition.ts `dataQualityFor` | DESIGN (M5) anchored to the ladder pins; pending at program age < 2 |
| C23 | Review clock: nextDue = lastReview + 12; overdue = absWeek − nextDue | profile.ts `profileReviewDue` | PROFILE_REVIEW_WEEKS = 12 (derived, §4); banner at overdue ≥ 2 |
| C24 | Sync adoption stamp: bfAbsWeek = source log week | sync.ts `computeProfileSync`/`applyProfileSync` | B19 anti-gaming |
| C25 | Review prefill: bf prefill iff log week > bfAbsWeek; others from freshest committed log | sync.ts `reviewPrefill` | G3 semantics |
| C26 | Draft-commit: dirty ⇔ any staged value ≠ stored; commit = one setWeekly(patch); discard = drop draft | weeklyDraft.ts `draftIsDirty`/`commitPatch` | G5 invariants (asserted) |
| C27 | Hydration = min(4000, 33·W) ml | nutrition.ts | EFSA/IOM context (app cap) |
| C28 | Macros: fat ≥ max(0.6·scaling, 23% kcal); carbs fill; fiber 14 g/1000 kcal | nutrition.ts `macrosFromKcal` | app standards + IOM |
| C29 | Goal validation: reject target ≤ essential fat (5 ♂/12 ♀); warn below reveal floor | nutrition.ts `validateGoalBfPct` | BF_FLOOR (HIGH) |
| C30 | Direction: deficit iff est > target + 2.5; surplus iff est < target − 1; else maintenance | nutrition.ts `directionFor` | asymmetric hysteresis (A1 error model) |

## Training-method constants

| constant | value | anchor |
|---|---|---|
| Weekly tier per sub-component | 5–10 fractional sets | Pelland 2026 Table 3 (HIGH) |
| Per-session cap | ≤4 direct sets/sub-component/session | Remmert 2026 PUOS ≈11 fractional ≈8 direct (HIGH) |
| Frequency | 2–3 exposures/muscle/wk | Boutagy 2026 null (HIGH) — distribution only |
| Compound rep range | 6–10 (≈70–80% 1RM by RIR) | trial-canonical (Maeo/Kinoshita/Kobayashi 70%×10); Schoenfeld 2017 (HIGH) |
| Isolation rep range | 8–15 | same anchors; effort precision (HIGH) |
| RIR bands | compounds 1–2, isolations 0–1; M1 2; M8 1; M12 2 | Robinson 2024 + Wu 2026 (HIGH) |
| Rest | 150/120/90/75/60 s by class, never reduced | Singer 2024 + Grgic 2018 (HIGH/MED) |
| Tempo | 2-1-X-0 / 3-1-X-0 | Enes 2025 trivial (HIGH) + trials' range (MED for digits) |
| Deload cadence | frozen template weeks 4/8/12/19/25/30/36/42/48 | Coleman 2024 + Pancar 2026 (HIGH) |
| Glute effective cap | ≤ 12 (was ≤8) | DESIGN (Appendix B, anchored to Neto/Attarieh) |
| Quad cap | ≤ 10 direct | DESIGN (silhouette conservatism) |
| Rectus cap | ≤ 6 direct (sits at 4) | safeguard invariant + Vispute 2011 |
| Tape floor | ~3% girth | Nel 2024 (MED transfer) |
| Honest 12-wk growth | 5–20% untrained by muscle (MRI-grade) | Kinoshita 2026/Kobayashi 2026/Attarieh 2026/Kassiano 2024 (HIGH) |

## The ENGINE_CONSTANTS trace table

Every ENGINE_CONSTANTS row, by exact name, and where it traces (enforced by
the suite's §59 traceability guard on every test run):

| ENGINE_CONSTANTS row (exact name) | Value | Traces to |
|---|---|---|
| KCAL_PER_KG (tissue) | 7,700 kcal/kg | C9/C21 symbols; A21 |
| KCAL_PER_KG_FAT (pure) | 9,400 kcal/kg | context only; A21 |
| Alpert ceiling | 68 kcal/kg FM/day | C10; A20 |
| Forbes partition constant | C = 10.4 kg | C11; A5 |
| Lean-loss tolerance (L_max) | 0.3% of lean mass/wk | C13 protective tier; A3 slow arm |
| Aggressive rate cap + taper | 1.0 %BW/wk; 0.75/0.5 taper | C15; A3/A4 |
| Muscle guard (§5) | soften ×0.75; pause beyond 2× | C14; B17 |
| Accepted-muscle-loss tiers | L_MAX 0.3/0.45/0.6 % of lean mass/wk | C13; A3 both arms; balanced = DESIGN (§5) |
| Profile review interval | 12 weeks | C23; derived §4 (A1 × A3/A4 band) |
| Per-meal protein minimum | 0.3 g/kg/meal | C21; A8/A11/A12 |
| Goal tolerance | +1 %-point | C30; A1 error model |
| Goal re-entry margin | +2.5 %-points | C30; A1 |
| Essential-fat floors | 5% ♂ / 12% ♀ | C29; HIGH (ACSM/ACE ranges) |
| Leanness floor (guard) | 10% ♂ / 18% ♀ | routing guard; MED |
| Default target | 12% ♂ / 21% ♀ | reveal midpoint; MED |
| Deficit rate bands | 0.4–1.0 %BW/wk | A3/A4 |
| Min meaningful deficit | 12% of TDEE | app synthesis; MED |
| Max deficit | 35%/30% of TDEE | A17 context; MED |
| Energy floor | BMR × 1.05; 1500/1200 kcal | C16; app safety standard |
| Protein (deficit) | 2.3–3.1 g/kg FFM | C19; A4/A15 |
| Protein (floor/cap) | 1.6/2.6 g/kg scaled | C19; A18 |
| Fat floor | 0.6 g/kg lean-reference | C28; app standard |
| Fiber | 14 g/1000 kcal (25–45 g) | C28; IOM |
| Controller step / cap | ±5%/wk; ±15% | C17; B8 (app design) |
| Adaptive-TDEE blend / slew | 0.5–0.75; ±5%/wk; ±30% | C18; A22 |
| Diet breaks | 1 maintenance week / 8 deficit weeks | cadence; A23 (mixed, honestly framed) |
| Navy tape error | ±3–4% (individuals) | C4 error model; A1 |
| Deurenberg fallback | 1.2·BMI + 0.23·age − 10.8·sex − 5.4 | C4; A2 (LOW) |
| BF freshness horizon | 12 weeks | staleness; aligned to C23 derivation |
| BF smoothing window | 8 weeks (median) | C5; app design |
| Hydration | 33 ml/kg, capped 4 L | C27; EFSA/IOM |

Every constant in this appendix is either sourced (Appendix A row) or
DESIGN-labeled with its anchor and conservatism direction. The traceability
guard asserts the ENGINE_CONSTANTS rows trace here on every test run.
