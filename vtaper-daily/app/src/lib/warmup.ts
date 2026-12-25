
/* ============================================================================
   WARM-UP ENGINE — pure function of the DAY only.
   No profile input (sex / weight / body fat never change it) — exactly like
   the workout planner. One warm-up for every body.

   Structure = RAMP (Jeffreys 2007): Raise → Activate & Mobilise → Potentiate.
   The user's requested ingredients (forward bend, backward bend, side twist,
   deep squat, then 3–5 min jump rope) are all kept, but:
     • performed DYNAMICALLY (pre-lift static holds average −3.7% performance,
       Behm 2016 systematic review of 125 studies; ≥60 s/muscle ≈ −4.6%,
       <60 s ≈ −1.1%; dynamic stretching ≈ +1.3%),
     • preceded by a 2-min pulse raiser so bends happen on warm tissue,
     • followed by ramp-up sets (the specific warm-up that matters most
       for heavy lifting),
     • deep STATIC folds moved to the optional post-session cooldown,
       where they build flexibility at zero performance cost.
   Rope is now part of the daily warm-up ONLY — the old separate weekly
   rope/conditioning cycles are removed from the planner.
   ========================================================================== */

import type { DayKey } from "./planner";

export type WarmupKind =
  | "raise"      // pulse raiser
  | "mobility"   // dynamic mobility (the user's bends/twist/squat, dynamic)
  | "activation" // day-specific muscle activation
  | "rope"       // the 3–5 min jump-rope finisher
  | "ramp"       // potentiation: ramp-up sets
  | "recovery"   // Sunday flow
  | "cooldown";  // optional post-session static stretching

export type WarmupStep = {
  id: string;
  name: string;
  dose: string;            // human-readable dose
  detail: string;          // form cues / how-to
  seconds: number | null;  // countdown pace; null = go by feel (no timer)
  kind: WarmupKind;
};

export type WarmupPlan = {
  day: DayKey;
  title: string;
  subtitle: string;
  totalMin: string;
  steps: WarmupStep[];
  notes: string[];
};

const isLower = (day: DayKey) => day === "TUE" || day === "THU";
const isUpper = (day: DayKey) => day === "MON" || day === "WED" || day === "FRI";

/* ---- the user's four moves, made dynamic and safe on cold tissue ---- */
const MOBILITY: WarmupStep[] = [
  {
    id: "fold",
    name: "Forward bend → walkout",
    dose: "6–8 reps",
    detail:
      "Soft knees, hinge forward, hands to the floor, walk out to a plank and back, stand tall. " +
      "Dynamic — never hold a cold static fold. First hour after waking: keep it gentle (discs are fully hydrated).",
    seconds: 45,
    kind: "mobility",
  },
  {
    id: "back",
    name: "Standing backward bend",
    dose: "6–8 reps",
    detail:
      "Hands on hips, knees soft, gently extend the upper back and hips, return to tall. " +
      "Smooth range, no forcing the low back at end range.",
    seconds: 30,
    kind: "mobility",
  },
  {
    id: "twist",
    name: "Standing side twist",
    dose: "8 / side",
    detail:
      "Tall posture, rotate the ribcage left–right with controlled breathing; hips mostly forward. " +
      "Controlled rotation, not ballistic cranking.",
    seconds: 30,
    kind: "mobility",
  },
  {
    id: "squat",
    name: "Deep squat straight down + pry",
    dose: "8–10 reps",
    detail:
      "Squat straight down to full depth, pause 2 s, push knees out with elbows, stand. " +
      "Heels down; hold a doorframe if balance is limited.",
    seconds: 45,
    kind: "mobility",
  },
];

const UPPER_ACTIVATION: WarmupStep[] = [
  {
    id: "circles",
    name: "Arm circles",
    dose: "10 each way",
    detail: "Small → big circles, forward and backward. Shoulders warm before presses and raises.",
    seconds: 30,
    kind: "activation",
  },
  {
    id: "scap",
    name: "Scapular push-ups",
    dose: "10–12 reps",
    detail: "Plank position, arms straight: let the chest sink between the shoulder blades, then push them apart. Wakes the serratus + scapular control.",
    seconds: 30,
    kind: "activation",
  },
  {
    id: "slides",
    name: "Wall slides",
    dose: "8 reps",
    detail: "Back to wall, arms in a goalpost, slide up and down keeping wrists and elbows on the wall. Rotator cuff + lower-trap prep.",
    seconds: 30,
    kind: "activation",
  },
];

const LOWER_ACTIVATION: WarmupStep[] = [
  {
    id: "bridge",
    name: "Glute bridge",
    dose: "12 reps",
    detail: "On your back, drive hips up, squeeze glutes 1 s at the top. Wakes the glutes before squats / hinges.",
    seconds: 40,
    kind: "activation",
  },
  {
    id: "swings",
    name: "Leg swings",
    dose: "10 / side",
    detail: "Hold support, swing one leg front–back then side–side in a controlled range. Hips ready for depth.",
    seconds: 30,
    kind: "activation",
  },
  {
    id: "ankle",
    name: "Ankle rocks",
    dose: "10 / side",
    detail: "Half-kneeling, drive the knee over the toes keeping the heel down. Ankle mobility for deep squats and calf work.",
    seconds: 30,
    kind: "activation",
  },
];

const RAMP: WarmupStep = {
  id: "ramp",
  name: "Ramp-up sets — first exercises",
  dose: "2–3 sets · no fatigue",
  detail:
    "First compound of the day: ~50% × 8 → ~70% × 4 → ~85–90% × 1–2 of today's working load. " +
    "Isolation moves: one light feeder set × 12–15. Ramp sets are NOT working sets — never near failure, never logged as volume.",
  seconds: null,
  kind: "ramp",
};

/* ---- POTENTIATION PRIMER ----------------------------------------------------
   Two ~3-second maximal-intent pushes against an immovable object — a brief
   max-intent isometric used purely as a warm-up potentiation tool. Acute
   evidence: 3 × 4 s submaximal isometric squats potentiated countermovement
   jump height for up to 9 min in trained men (Koźlenia & Domaradzki 2024,
   JSCR); ballistic-intent isometrics raise neuromuscular activation and
   rapid force production (Oranchuk 2019 systematic review). NOT a training
   set — the growth method trains dynamically (isometrics grow at 0.86–
   1.69%/wk, an order slower than dynamic — Oranchuk 2019): this is 6 s of
   zero-fatigue priming between the rope and the ramp sets. Zero impact,
   self-limiting — safe at ANY bodyweight, which keeps the warm-up universal. */
const POTENTIATION_PRIMER: WarmupStep = {
  id: "primer",
  name: "Potentiation primer — max-intent pushes",
  dose: "2 × 3 s · ~30 s apart",
  detail:
    "Push maximally against something immovable (wall, rack upright, doorframe) for ~3 s: ramp to full intent over the first 1–2 s, hold max, release. " +
    "One push at chest height, one overhead. Lower days: drive the knee forward into the wall instead (hip-extensor intent). " +
    "Six seconds of max-intent priming potentiates the first working set (brief isometric pushes raise jump output for minutes — Koźlenia & Domaradzki 2024) — no impact, no fatigue, safe at any bodyweight. It is a warm-up tool, never a training set. Breathe; never a long Valsalva.",
  seconds: 45,
  kind: "activation",
};

/* ---- optional post-session cooldown: where STATIC stretching belongs ---- */
export const COOLDOWN: WarmupStep[] = [
  {
    id: "cd-fold",
    name: "Forward fold (static)",
    dose: "30–45 s",
    detail: "Now it pays off: slow hinge, soft knees, breathe and let the hamstrings / back release. No bouncing.",
    seconds: 40,
    kind: "cooldown",
  },
  {
    id: "cd-back",
    name: "Gentle cobra / backbend",
    dose: "20–30 s",
    detail: "Lie face-down, press the chest up with arms, hips heavy. Comfortable extension, no pinching.",
    seconds: 25,
    kind: "cooldown",
  },
  {
    id: "cd-twist",
    name: "Supine spinal twist",
    dose: "30 s / side",
    detail: "On your back, knee across the body, shoulders relaxed. Gentle rotation, breathe.",
    seconds: 60,
    kind: "cooldown",
  },
  {
    id: "cd-hip",
    name: "Half-kneeling hip-flexor stretch",
    dose: "30–45 s / side",
    detail: "Back knee down, tuck the pelvis, shift forward until the front of the hip stretches. Tall torso.",
    seconds: 80,
    kind: "cooldown",
  },
  {
    id: "cd-chest",
    name: "Doorway chest stretch",
    dose: "30–45 s",
    detail: "Forearms on the doorframe, step through until the chest opens. Great after pressing days.",
    seconds: 40,
    kind: "cooldown",
  },
  {
    id: "cd-child",
    name: "Child's pose + side reach",
    dose: "30 s / side",
    detail: "Hips to heels, walk hands to each side to open the lats — the V-taper muscle.",
    seconds: 60,
    kind: "cooldown",
  },
];

/** Rope minutes selectable in the UI (3–5). Default 4. */
export const ROPE_MIN_OPTIONS = [3, 4, 5] as const;
export const ROPE_DEFAULT_MIN = 4;

function ropeStep(day: DayKey, minutes: number): WarmupStep {
  const lower = isLower(day);
  return {
    id: "rope",
    name: "Jump rope — final raiser",
    dose: `${minutes} min`,
    detail: lower
      ? `Easy pace (~60–90 skips/min) — today trains calves, so keep the rope conversational. ` +
        `Any calf / Achilles niggle → swap for ${minutes} min brisk walk.`
      : `Moderate pace (~100–120 skips/min), relaxed shoulders, soft forefoot landings. ` +
        `This is a warm-up, not conditioning — finish feeling warm, not tired.`,
    seconds: minutes * 60,
    kind: "rope",
  };
}

/**
 * The daily warm-up. PURE: depends only on the day (and the chosen rope
 * minutes, 3–5). Never on sex, weight, body fat, phase or week — one
 * warm-up for every body, every week of every year, deloads included.
 */
export function warmupFor(day: DayKey, ropeMinutes: number = ROPE_DEFAULT_MIN): WarmupPlan {
  const min = Math.min(5, Math.max(3, Math.round(ropeMinutes)));

  if (day === "SUN") {
    const steps: WarmupStep[] = [
      {
        id: "walk",
        name: "Easy walk (optional)",
        dose: "5–10 min",
        detail: "Conversational pace outdoors or on a treadmill. Blood flow, recovery, mood — no intensity.",
        seconds: 420,
        kind: "recovery",
      },
      {
        id: "flow",
        name: "Mobility flow — hips · t-spine · shoulders",
        dose: "5 min",
        detail: "The four dynamic moves below plus ankle rocks and wall slides, slow and relaxed. Same moves as training days, no rope needed.",
        seconds: 300,
        kind: "recovery",
      },
      ...MOBILITY,
      {
        id: "static",
        name: "Optional static stretching",
        dose: "3–5 min",
        detail: "Rest day is a great time for the cooldown block below — flexibility work without any performance trade-off.",
        seconds: null,
        kind: "recovery",
      },
    ];
    return {
      day,
      title: "Sunday — recovery flow (optional)",
      subtitle: "Rest day. Move easy, stretch if you like. No rope required.",
      totalMin: "≈10–15 min, optional",
      steps,
      notes: [
        "Recovery, not training: keep everything conversational.",
        "Weekly waist measurement + morning weight still happen today (Today tab).",
      ],
    };
  }

  const activation = isLower(day) ? LOWER_ACTIVATION : UPPER_ACTIVATION;
  const steps: WarmupStep[] = [
    {
      id: "raise",
      name: "Easy rope — pulse raiser",
      dose: "2 min",
      detail:
        "~60–80 skips/min, barely breathing hard. Raises muscle temperature before the bends " +
        "(temperature-related mechanisms: blood flow, O₂ delivery, nerve conduction — Bishop 2003). " +
        "No rope / sore Achilles → 2 min brisk walk.",
      seconds: 120,
      kind: "raise",
    },
    ...MOBILITY,
    ...activation,
    ropeStep(day, min),
    POTENTIATION_PRIMER,
    RAMP,
  ];

  const paced = steps.reduce((a, s) => a + (s.seconds ?? 150), 0); // ramp ≈ 2.5 min by feel
  const lo = Math.floor((paced - 60) / 60);
  const hi = Math.ceil((paced + 60) / 60);

  return {
    day,
    title: isLower(day) ? "Lower-day warm-up" : isUpper(day) ? "Upper-day warm-up" : "Detail-day warm-up",
    subtitle: "Raise → dynamic mobility → rope → potentiation primer → ramp sets.",
    totalMin: `≈${lo}–${hi} min`,
    steps,
    notes: [
      "Order matters: bends happen AFTER the pulse raiser, on warm tissue — never cold static holds before lifting.",
      isLower(day)
        ? "Lower day: rope stays EASY (or walk) so calves and Achilles are fresh for today's calf work."
        : "Upper day: moderate rope is fine — calves are not trained today.",
      "The potentiation primer (2 × 3 s max-intent pushes) potentiates the first working set — brief isometric conditioning activities raise power output for several minutes (3 × 4 s isometric squats raised jump height up to 9 min in trained men — Koźlenia & Domaradzki 2024) with zero fatigue. It is a warm-up tool, never a training set.",
      "Saturday detail day: use the upper-day activation; loads are light anyway.",
      "Deload weeks: warm-up unchanged — it is low-intensity by design.",
    ],
  };
}

/* ---- rules shown in the Rules tab (replaces the old rope-cycle rules) ---- */
export const WARMUP_RULES: string[] = [
  "Structure: Raise → Activate & Mobilise → Potentiate (RAMP, Jeffreys 2007). ≈12 min: 2 min easy rope → dynamic bends/twist/squat → day-specific activation → 3–5 min rope → ramp-up sets.",
  "The five moves — forward bend → backward bend → twist → squat → rope — come after a 2-min pulse raiser and are performed dynamically (6–10 controlled reps), never as cold static holds, with ramp-up sets at the end.",
  "Why dynamic before lifting: pre-workout static stretching averages −3.7% performance (Behm 2016, 125 studies); holds ≥60 s per muscle ≈ −4.6%; short holds <60 s ≈ −1.1% (trivial). Dynamic stretching ≈ +1.3%. Deep static folds live in the cooldown, where they build flexibility at zero performance cost.",
  "First hour after waking: intervertebral discs are fully hydrated — keep forward bends gentle and dynamic, never loaded or forced (McGill's morning-flexion guidance).",
  "Rope is a WARM-UP, not conditioning: 3–5 min daily. Upper days ~100–120 skips/min; lower days easy ~60–90 to spare calves/Achilles before calf work.",
  "Surface: wood, rubber gym floor or rope mat — never concrete; cushioned shoes; soft forefoot landings.",
  "Calf/Achilles soreness >48 h → swap rope for a brisk walk until asymptomatic. Progress rope minutes ≤10%/week.",
  "Ramp-up sets are the most important warm-up for heavy lifts: first compound ~50% × 8 → ~70% × 4 → ~85–90% × 1–2; isolations get one light feeder set. Never near failure; never counted as working sets.",
  "The potentiation primer is 2 × 3 s max-intent pushes against an immovable object, after the rope and before the ramp sets: acute potentiation, not a training set — brief isometric pushes raise jump output for minutes in trained men (Koźlenia & Domaradzki 2024, JSCR), and ballistic-intent isometrics raise neuromuscular activation (Oranchuk 2019). The dynamic growth method loses nothing; the warm-up gains readiness.",
  "The warm-up depends only on the day of the week — never on sex, weight, body fat, phase or year (just like the workouts).",
  "Energy: the daily warm-up rope (~18–30 min/wk, easy) is already inside the activity preset — the adaptive TDEE loop absorbs any difference within 2–3 weeks of logs. No need to log rope calories separately.",
  "RAMP is trial-validated: a 2025 randomized crossover study (Girginer et al., Frontiers in Physiology) found the Raise→Activate/Mobilise→Potentiate structure beat static stretching and no warm-up for jump and sprint output — the same structure used here.",
  "New to rope — at ANY body weight? Impact tolerance is a skill, not a body type: use the brisk-walk raiser for the first 2–4 weeks, then introduce rope in 30-s bouts and build toward the full 3–5 min. Heavier bodies carry more impact per skip, so progress at the slow end of the ≤10%/week rule. The warm-up structure never changes — only the raiser modality (brisk walk).",
];





