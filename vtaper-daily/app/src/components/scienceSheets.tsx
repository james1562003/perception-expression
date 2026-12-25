"use client";

import type { ReactNode } from "react";

/* v5.0.2 pre-publish · Job 2 — the Science & sources content registry.
   PROGRESSIVE DISCLOSURE, RELOCATION NOT DELETION: every load-bearing
   sentence cut from an inline surface lives here verbatim (or condensed with
   the full original preserved), with its citation, confidence flag and a
   "what this does NOT change" list. Sheets are part of the app's own bytes
   (offline); every URL below already exists in the app's ledger (Rules.tsx
   anchors) and opens as a live-web link — the app itself never requests
   anything external at runtime. */

export type ScienceTopic =
  | "aggressiveTiers"
  | "fuelNotes"
  | "tapeMeasure"
  | "weeklyLog"
  | "profileSync"
  | "offlineContract";

type SheetDef = {
  title: string;
  kicker: string;
  intro: string;
  sections: { head: string; body: ReactNode }[];
  notChange: string[];
};

const A = (href: string, label: string) => (
  <a href={href} target="_blank" rel="noopener noreferrer">{label}</a>
);

const GARTHE = "https://europepmc.org/article/MED/21558571";
const FORBES = "https://pmc.ncbi.nlm.nih.gov/articles/PMC3970209/";
const NELSON = "https://pmc.ncbi.nlm.nih.gov/articles/PMC8758174/";
const NEL = "https://pubmed.ncbi.nlm.nih.gov/38745053/";
const REFALO = "https://scholars.duke.edu/publication/1665427";
const ISSN = "https://pubmed.ncbi.nlm.nih.gov/42867412/";
const HAMARSLAND = "https://pubmed.ncbi.nlm.nih.gov/35069251/";

export const SCIENCE_SHEETS: Record<ScienceTopic, SheetDef> = {
  /* ------------------------------------------------------------------ */
  aggressiveTiers: {
    kicker: "Aggressive cut",
    title: "Accepted-muscle-loss tiers — the science & sources",
    intro:
      "The aggressive cut is the product's only opt-in (nutrition-exclusive, default OFF, never changing a workout). Inside it you choose a lean-loss tolerance tier. The tier scales exactly two things — the Forbes partition bound and the muscle-guard thresholds. Everything else is identical at every tier.",
    sections: [
      {
        head: "Protective — ≤0.3% of lean mass per week (HIGH, measured anchor)",
        body: (
          <>
            <p>Measured anchor — Garthe 2011 slow arm (0.7 %BW/wk preserved lean mass) sized to the tape noise floor: over 8.5±2.2 weeks that arm gained LBM +2.1%±0.4% while losing fat. The most muscle-sparing option; the default. {A(GARTHE, "Garthe et al. 2011 (Europe PMC)")}</p>
          </>
        ),
      },
      {
        head: "Balanced — ≤0.45%/wk (DESIGN interpolation — not a measured arm)",
        body: (
          <>
            <p>A DESIGN interpolation between the two measured arms (0.3 ↔ 0.6) — it is not itself a measured arm and is labeled as such everywhere it appears. Material honesty, not a footnote: no study measured this tolerance. The measured endpoints: {A(GARTHE, "Garthe 2011")}. If you want only measured anchors, choose Protective or Maximal.</p>
          </>
        ),
      },
      {
        head: "Maximal — ≤0.6%/wk (HIGH, Forbes-projected anchor)",
        body: (
          <>
            <p>Measured anchor — the Forbes-projected tolerance of the Garthe 2011 fast arm (1.0±0.4 %BW/wk; DEXA lean statistically unchanged — the exact arm numbers: target 1.4, achieved 1.0±0.4 %BW/wk, restriction 30%±4%, 5.3±0.9 weeks, DEXA LBM −0.2%±0.7%). Fastest fat loss; more lean mass at risk. {A(GARTHE, "Garthe et al. 2011")} · {A(FORBES, "Forbes 1999 / Heymsfield et al. 2014 validation")}</p>
          </>
        ),
      },
      {
        head: "The economics of lost lean mass (MED — stated once for all tiers)",
        body: (
          <>
            <p>Each kg of lean mass not preserved costs ≈13 kcal/day of resting metabolism (≈0.6 kg fat/yr at the same intake; Nelson 1992 via Lindsey 2021) — and regains far slower than fat. That is why the engine refuses to trade muscle for speed by default. {A(NELSON, "Nelson et al. 1992 via Lindsey 2021 (PMC)")}</p>
          </>
        ),
      },
      {
        head: "Why the ceiling shrinks as you lean out (MED)",
        body: (
          <>
            <p>Progress slows as body fat falls — the ceiling SHRINKS with fat mass (fat can fund at most ~68 kcal per kg per day — the Alpert fat-transfer limit; the Forbes lean share of loss rises as you lean out: lean share = 10.4/(FM+10.4)). The fastest muscle-sparing rate is slower than the fastest possible rate — a constrained optimum, never “cut without limit”. {A(FORBES, "Forbes partition (PMC)")}</p>
          </>
        ),
      },
      {
        head: "The full hard-rail list (identical at every tier)",
        body: (
          <ul className="rulelist">
            <li>Energy floor — BMR × 1.05 and 1500 (♂)/1200 (♀) kcal absolute; stays ON in aggressive mode.</li>
            <li>Alpert fat-transfer ceiling — fat mass × 68 kcal/day.</li>
            <li>Athlete rate cap — ≤1.0% body-weight/week; tapers to 0.75% within 6 points of your target, 0.5% within 3 (Garthe 2011 / Helms 2014).</li>
            <li>Safety refusals — under 18, pregnant or breastfeeding, medical supervision, disordered-eating history, BMI &lt; 18.5, or a target at/below essential fat (5% ♂ / 12% ♀).</li>
            <li>Floors &amp; cadences — essential-fat and leanness floors, the no-progress guard, the 8-week diet-break cadence, the maintenance hold with its +2.5-point re-entry margin.</li>
          </ul>
        ),
      },
      {
        head: "The weekly muscle guard (how the tolerance is enforced)",
        body: (
          <>
            <p>The engine watches lean mass weekly and will SOFTEN or PAUSE itself if muscle is being lost beyond the chosen tolerance; protein never moves while calories do. “Scale down, readings flat” means the weight coming off is not fat — the guard catches it.</p>
          </>
        ),
      },
      {
        head: "Protein in a cut (HIGH)",
        body: (
          <>
            <p>Protein never changes with the tier: the muscle-sparing dose is 2.3–3.1 g/kg fat-free mass held fixed while calories move (Helms 2014; Refalo/Trexler/Helms 2025; ISSN 2026 position stand). {A(REFALO, "Refalo et al. 2025 (Duke Scholars)")} · {A(ISSN, "Aragon et al. 2026, JISSN")}</p>
          </>
        ),
      },
    ],
    notChange: [
      "Your workout — never. The aggressive cut is nutrition-exclusive; the training plan is identical for every body, every mode, every week (THE WALL).",
      "The protein dose — held at the muscle-sparing 2.3–3.1 g/kg FFM regardless of tier.",
      "Every hard rail and guard — energy floor, Alpert ceiling, rate cap, refusals, floors, cadences, the hold.",
      "The default-OFF status — the mode stays opt-in with informed consent.",
      "The engine's math — this screen changes no constant; it only explains them.",
    ],
  },

  /* ------------------------------------------------------------------ */
  fuelNotes: {
    kicker: "Fuel card",
    title: "Engine notes — what each note means",
    intro:
      "The Fuel card prints the engine's own honest notes inline; the explanatory ones are one tap away. What each kind tells you:",
    sections: [
      {
        head: "TDEE learning (why the seed is temporary)",
        body: (
          <>
            <p>The first estimate is an equation seed (Katch-McArdle when body fat is known, else Mifflin-St Jeor — the most reliable population equation in both lean and obese users, Frankenfield 2005). After 2–3 weeks of logged weight your own trend takes over: expenditure ≈ average intake − weight-change × 7700 kcal/kg, re-learned continuously, smoothed to ≤5%/week so one odd week never whiplashes your targets (adaptive thermogenesis absorbed — Trexler 2014).</p>
          </>
        ),
      },
      {
        head: "Direction routing",
        body: (
          <>
            <p>A target body-fat % sets the DIRECTION (above → rate-sized deficit; at/near → maintenance with recomposition; below → maintenance or a small surplus). A direction, not a deadline. Safety flags, BMI &lt; 18.5 and the leanness floor always override the target, and the engine names the guard that held.</p>
          </>
        ),
      },
      {
        head: "Deficit sizing & the taper",
        body: (
          <>
            <p>The deficit is NOT a fixed −20%: a body-fat-aware rate band (higher body fat → 0.6–1.0%/wk; leaner → 0.4–0.8%/wk; Garthe 2011 / Helms 2014) is converted to kcal/day (rate × weight × 7700 ÷ 7 — the adipose-TISSUE constant, not pure fat), tapered near your target, then clamped by the safety floor, the 35% cap, rest-day headroom and Alpert's fat-transfer ceiling. Every clamp that binds is REPORTED with its magnitude, never hidden.</p>
          </>
        ),
      },
      {
        head: "The tape tier & its error model",
        body: (
          <>
            <p>The U.S. Navy tape estimate is computed live from your freshest waist + neck (+ hip ♀), carries the method's ±3–4% individual error, ranks below any stated %, and is never stored as a reading. A BMI-based estimate is LOW confidence: it routes gently, never sizes an aggressive deficit, never feeds BMR or protein math.</p>
          </>
        ),
      },
      {
        head: "Per-meal pacing honesty",
        body: (
          <>
            <p>Your daily protein splits across your real meal count; the DAILY TOTAL is what matters (matched-total comparisons show no longitudinal difference — Hudson 2020; the acute MPS evidence favors ~0.4–0.55 g/kg/meal — Schoenfeld &amp; Aragon 2018). Below ~0.3 g/kg per meal an honesty note fires; it never changes your totals.</p>
          </>
        ),
      },
      {
        head: "Your live engine notes (verbatim)",
        body: (
          /* the dynamic explanatory notes render here — see Today.tsx (children of the disclosure) */
          <p className="muted small" style={{ margin: 0 }}>Rendered by the Fuel card at run time — the same strings the card would print inline.</p>
        ),
      },
    ],
    notChange: [
      "No note changes a target — every note is a report about a value the engine already computed.",
      "Safety notes (clamps, guards, refusals, holds, staleness) always print inline on the card — never behind this tap.",
      "The engine math — this sheet explains; it never adjusts.",
    ],
  },

  /* ------------------------------------------------------------------ */
  tapeMeasure: {
    kicker: "Log tab",
    title: "How to measure — the tape standard",
    intro:
      "The tape is the slow instrument: it resolves only change above its own error. Measure monthly, under identical conditions, and treat anything smaller as noise.",
    sections: [
      {
        head: "The five rules (the standardization checklist)",
        body: (
          <ul className="rulelist">
            <li>Waist at the navel, relaxed exhale — same spot every time.</li>
            <li>Neck just below the larynx, tape sloping slightly down.</li>
            <li>Hip at the widest point (female equation).</li>
            <li>Same time of day, same tape tension, same conditions.</li>
            <li>A change smaller than the method's ±3–4% error is noise, not progress.</li>
          </ul>
        ),
      },
      {
        head: "Why ±3–4% is the honest error bar (MED)",
        body: (
          <>
            <p>The Navy tape equation carries a ±3–4% individual error against reference methods, and fieldworker circumference error alone is ~2.4–3% of girth (waist %TEM 2.35–2.95 — Nel et al. 2024). Growth must exceed that to be tape-visible, so visible taper movement is a months-to-years signal — the monthly cadence is not a limitation, it is the resolution of the instrument. {A(NEL, "Nel et al. 2024 (PubMed)")}</p>
          </>
        ),
      },
      {
        head: "Where the tape feeds the engine",
        body: (
          <>
            <p>Weekly waist (+ neck, + hip ♀) auto-derives the Navy body-fat tier every week; waist-to-height &gt; 0.55 routes the deficit when no body-fat data exists. Readings are median-smoothed over 8 weeks; state changes need concordant readings — one noisy tape day cannot flap the engine.</p>
          </>
        ),
      },
    ],
    notChange: [
      "The measurement math — the Navy equation, the smoothing and the cadences are frozen.",
      "The monthly default — the tape cannot resolve weekly change (asserted in-suite).",
    ],
  },

  /* ------------------------------------------------------------------ */
  weeklyLog: {
    kicker: "Log tab",
    title: "What the weekly log drives",
    intro:
      "One line on the card; the full mechanics here. Nothing is lost — this sheet carries the complete original text.",
    sections: [
      {
        head: "The complete original (verbatim)",
        body: (
          <>
            <p>The weight trend drives everything: TDEE learning, rate calibration and mode routing. Logging your actual average intake (even roughly) upgrades the TDEE estimate to high confidence. Re-log body fat at your chosen interval below — a fresh reading keeps goal-aware routing, protein and the rate band honest.</p>
            <p>Tape measurements (neck, and hip for the female equation) auto-derive a U.S. Navy body-fat estimate every week — enter them in the grid; no manual conversion needed.</p>
          </>
        ),
      },
      {
        head: "TDEE learning in detail",
        body: (
          <>
            <p>After 2–3 weeks of logged weight, expenditure ≈ average intake − weight-change × 7700 kcal/kg over a recent ≤6-week window. Logged intake → high confidence; without it the app assumes you roughly follow targets. Updates are smoothed to ≤5% per week, cumulative caps apply, and the learned TDEE persists for years (multi-year memory uncapped). {A(HAMARSLAND, "trained-lifter TDEE literature (Hamarsland 2021)")}</p>
          </>
        ),
      },
      {
        head: "Rate calibration & mode routing",
        body: (
          <>
            <p>The 3-week weight trend vs your target band steps calories ±5%/week (cumulative cap ±15%) and holds the fix once back in band — no yo-yo. The freshest body-fat estimate vs the target sets direction; weekly logs supersede the onboarding value, and mode switches need two concordant readings.</p>
          </>
        ),
      },
      {
        head: "The draft-commit contract",
        body: (
          <>
            <p>Grid edits are staged in the form until “Save week” commits the whole week atomically — engine reads, CSV export and JSON backup never see an uncommitted value; switching weeks with unsaved edits prompts; nothing is lost silently.</p>
          </>
        ),
      },
    ],
    notChange: [
      "The commit contract — staged drafts, atomic save, no silent loss (asserted in-suite).",
      "The engine's reads — only committed values are ever read.",
    ],
  },

  /* ------------------------------------------------------------------ */
  profileSync: {
    kicker: "Profile",
    title: "Profile review & sync — how convergence works",
    intro:
      "The profile is your stated baseline; the weekly log is the ground truth that supersedes it in every engine read. Nothing writes the profile silently — convergence is explicit.",
    sections: [
      {
        head: "The clock and the one-tap sync",
        body: (
          <>
            <p>A 12-week review clock prompts non-blockingly when due (ignoring it never blocks, never penalizes the data grade, never tightens a deficit). “Sync profile from latest logs” adopts your freshest committed measurements in one tap — field-by-field copies, idempotent, with toast lines naming the source weeks.</p>
          </>
        ),
      },
      {
        head: "Adoption semantics (why a copied value can be “older” than today)",
        body: (
          <>
            <p>Fields marked “← W(n) log” are pre-filled from your freshest committed logs — save to adopt them (the adopted body-fat reading keeps its SOURCE week: syncing never makes a stale reading fresh). Hand-typed values keep today's semantics. An adopted reading is stamped with the source log week; a hand-typed one with the current week.</p>
          </>
        ),
      },
      {
        head: "Why non-blocking",
        body: (
          <>
            <p>The review exists to converge baseline and truth, not to nag: the engine always reads the weekly log first, so an overdue review never degrades your targets. The banner names the action and clears on it — that is all.</p>
          </>
        ),
      },
    ],
    notChange: [
      "Nothing writes the profile silently — explicit saves only (asserted in-suite).",
      "The 12-week interval and the freshness clock are frozen constants.",
    ],
  },

  /* ------------------------------------------------------------------ */
  offlineContract: {
    kicker: "Diagnostics",
    title: "The offline contract — in full",
    intro:
      "Two lines on the Diagnostics screen; the complete text here.",
    sections: [
      {
        head: "The complete original (verbatim)",
        body: (
          <>
            <p>Offline contract: after one online visit or install, the entire app — including the protocol PDF and launch images — works offline; evidence-anchor links open live web sources and require internet.</p>
            <p>Offline-first: the app shell is served cache-first, so it opens instantly even when the network is slow or the host is down. If an installed copy ever looks stale, tap “Check for update”, then the Refresh toast.</p>
          </>
        ),
      },
      {
        head: "How the pieces work",
        body: (
          <ul className="rulelist">
            <li>Shell — cached by the service worker on first visit; opens with zero network.</li>
            <li>Protocol PDF + launch images — warmed into their caches after the first online visit (or “Make fully offline-ready”).</li>
            <li>Evidence links — live-web anchors that need internet; the app makes no requests to them itself.</li>
            <li>Storage — everything on this device (localStorage); zero external runtime requests, zero accounts, zero analytics.</li>
          </ul>
        ),
      },
    ],
    notChange: [
      "The cache semantics — cache-first shell, warm set, 503-first-visit, update toast (frozen contract).",
      "Storage — localStorage-only; no server, ever.",
    ],
  },
};

/* small helper: the per-tier one-liners (shared by Onboarding + Today banner
   so the tier tolerance + status + DESIGN flag read identically everywhere) */
export const TIER_ONE_LINERS: Record<string, string> = {
  protective: "Protective — ≤0.3% lean loss/wk — most muscle-sparing (measured anchor: Garthe 2011 slow arm)",
  balanced: "Balanced — ≤0.45% lean loss/wk — DESIGN interpolation between the measured arms, not itself measured",
  maximal: "Maximal — ≤0.6% lean loss/wk — fastest; more lean mass at risk (Forbes-projected anchor)",
};

export const TIER_STATUS_WORD: Record<string, string> = {
  protective: "measured anchor",
  balanced: "DESIGN interpolation",
  maximal: "Forbes-projected anchor",
};
