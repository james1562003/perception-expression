# vtaper-daily — MEASURE · MODEL · LIFT

**Measure your body with a tape and scale → calculate your fuel with a deterministic engine → train with a fixed periodized split.**
An offline-first physique training PWA on a fixed weekly rhythm. All user state is your browser's localStorage.

**2026-12-25** · v5.2.2 · Next.js 16 · React 19 · MIT
**Live:** [vtaper-daily.pages.dev](https://vtaper-daily.pages.dev/) — the app, deployed as a static export; installable, offline-capable.

**Needs:** Node 20+ — and only to develop it. To use it, a browser is enough.

> 📦 **Using it? → [vtaper-daily.pages.dev](https://vtaper-daily.pages.dev/)** — open it, install it as an app (Add to Home Screen), log your week. No account, no setup.
> Developers: `cd app` → `npm install` → `npm run dev` → http://localhost:3000

| Mode | Route | What it does |
|---|---|---|
| **Today** | `/` | The program clock — current week, phase and deload; today's fuel targets with every binding clamp named inline; today's session card. |
| **Train** | `/` | Today's session straight from the planner: exercises, sets × reps, RIR, tempo, rest; the guided warm-up sheet; per-set logging with equipment stamps. |
| **Log** | `/` | The weekly tape-and-scale grid, trends, the engine-vs-reality calibration card, CSV export, JSON backup/restore. |
| **Rules** | `/` | The protocol in-app: the one method, the nutrition engine, the opt-in aggressive cut, equipment. Sections start collapsed and open as full-screen sheets with their science sources. |

**One user, one machine.** State is this browser's localStorage under `vtaper_v3` — no accounts, no server, no analytics, no telemetry, no external requests (asserted by test). The four tabs are in-app state on the single exported route; a fresh install starts with an onboarding wizard, and the JSON backup/restore moves everything if you change devices yourself.

## How it works

### The fuel engine

A state-driven recomp engine — no bulking phase, no cutting phase, one mode. A user-set TARGET body-fat % (validated against sex-specific essential fat) sets the direction of energy flow: above target → a rate-sized deficit that tapers near the target; at/near target → maintenance with recomposition continuing; below → maintenance or a small building surplus. Body fat is tape-derived: the U.S. Navy circumference equation (Hodgdon & Beckett 1984, ±3–4% individual error) computed live from the freshest waist + neck (+ hip ♀), with a gated low-confidence BMI fallback that routes gently and never sizes anything aggressive. Calories learn the user's real TDEE from the weekly weight trend and auto-calibrate against %-body-weight rate targets; every clamp that binds is reported, never hidden. The aggressive cut is the product's only opt-in — nutrition-exclusive, default OFF, refused for every safety flag — and it is a constrained optimum: the deficit is min(Alpert ceiling FM × 68 kcal/day, Forbes partition bound, athlete rate cap) clamped against the energy floor, with the binding constraint named. It never changes a workout: the suite asserts workout snapshots are identical with it on or off, at every tier, every week.

### The training method

ONE method, no selector: a fixed 6-day Upper/Lower ×2 + Detail split where every sub-component of all 11 muscle groups is trained 2–3×/wk inside the 5–10 fractional-sets high-efficiency tier — compounds 6–10 reps at RIR 1–2, isolations 8–15 at RIR 0–1, fixed rest, full ROM with stretch-position emphasis, double progression, scheduled deloads. Four mesocycles — B1 Foundation 113 weekly sets · B2 Accumulation 144 · B3 Intensification 144 · B4 Reveal 102 — and the 12-month plan repeats forever: week 53 is year 2, week 1. The coverage invariant is computed live from the training data itself: every group and every sub-component (11 × 27) carries direct work in every phase, audited on render and in the suite.

### The equipment system

The 26-item whitelist is the entire machine universe, and the user's own names are canonical — never rewritten: the list is anchored to a byte-exact fixture (item 6's non-breaking hyphen stays distinct from item 14's ASCII hyphen, and the tests prove it). Substitution is user-initiated only: mark an item unavailable, type your alternative (64-char cap, HTML/script stripped on entry and on import), Train renders "Canonical (Sub: yours)", and the set log stamps both the canonical id and what you actually used; Reset restores the default list with set-log history preserved. Every equipment fact shown in the UI — day, exercise, rep range, per-item classification — is generated from `planner.json` by one pure module; no note is hand-typed.

### Offline operation

One online visit caches the whole app: the shell (SHELL_CACHE), the protocol PDF (DOCS_CACHE) and the icon/splash set (ASSET_CACHE) — three versioned cache generations, after which the service worker serves everything offline.

**Offline contract:** after one online visit or install, the entire app — including the protocol PDF and launch images — works offline; evidence-anchor links open live web sources and require internet. Three honest boundaries: the evidence-anchor links open live web sources and need internet (no mirrored papers); there is no update while offline (new shell versions are fetched when online again); and there is no offline first visit — the caches must be populated before the network goes away.

## Sources & credits

| Anchor | What it sets |
|---|---|
| [Pelland et al. 2026, *Sports Medicine*](https://doi.org/10.1007/s40279-025-02344-w) | the volume dose–response — the 5–10 fractional-sets/sub-component/week high-efficiency tier the plan is sized to |
| [Garthe et al. 2011](https://pubmed.ncbi.nlm.nih.gov/21558571/) | the loss-rate arms — 0.7 %BW/wk preserved lean mass and performance; 1.4 %BW/wk did not |
| Hodgdon & Beckett 1984 (NHRC reports) | the U.S. Navy tape body-fat equation and its ±3–4% individual error |
| [Forbes 1999](https://pmc.ncbi.nlm.nih.gov/articles/PMC3970209/) (validated in Heymsfield et al. 2014) | energy partitioning between fat and lean mass — ΔFFM/ΔFM = 10.4/FM kg |
| [Alpert 2005, *J Theor Biol*](https://pubmed.ncbi.nlm.nih.gov/15615615/) | the fat-store energy-transfer ceiling — FM × 68 kcal/day |

Every engine constant, design decision and formula, with the source or DESIGN anchor behind each, is recorded in [docs/LEDGER.md](docs/LEDGER.md). Citation links open live web sources and need internet; the app itself works offline. vtaper-daily is an educational tool, not medical advice — it does not diagnose, treat, or prescribe, and every number it shows is a model output.

## Project layout

~~~~
app/
  src/
    app/            layout.tsx (head/meta/PWA), page.tsx, globals.css
    components/     App (shell + 4 tabs), Onboarding, Today, Train,
                    Warmup, Log, Rules, Equipment, Diagnostics,
                    InstallCard, ScienceSheet + scienceSheets, ui
    lib/            nutrition · bodyfat · cycles · planner · store ·
                    coverage · progression · calibration · equipment ·
                    equipmentFacts · temporal · useToday · warmup ·
                    aesthetic · explain · profile · sync · viewport ·
                    fullscreen · weeklyDraft
    planner.json    all training data — the single source of truth
  public/           manifest.webmanifest · sw.js · icons/ · docs/ (protocol PDF)
  scripts/          make-icons · make-protocol-pdf · derive-equipment-facts ·
                    gen-appendix-usage · analyze-field-study ·
                    make-synthetic-trial · verify-ui-v522 ·
                    verify-live-v522 · offline-e2e · audit-dependencies
  static-server.mjs serves the built output exactly as deployed
tests/
  entry.ts          re-exports the engine for testing
  engine.test.mjs   the suite — every constant, formula and copy string guarded
  simulate_multiyear.mjs · simulate_decade.mjs · contrast.mjs
  fixtures/         canonical-equipment.json · equipment-change-table.json
docs/LEDGER.md      the constants/design/calculation ledger
protocol_extracted.txt · pdf_addendum.txt   the protocol PDF's text sources
~~~~

## Data & privacy

- Everything stays in this browser's localStorage under `vtaper_v3`; v1/v2 data migrate automatically. Nothing is transmitted — no accounts, no server, no analytics, no telemetry, no external requests (the UI gates assert zero).
- The JSON backup/restore carries the whole state — profile, weekly logs, set logs with equipment stamps, equipment overrides — through a hardened sanitizer: unknown keys dropped, targets clamped, tags stripped.
- The worked example in the protocol document is explicitly synthetic; no real measurements, names or identifying lines ship anywhere in this project.
- The Log tab exports the set log as CSV. Deleting the app's storage leaves no trace anywhere else.

## Field Study — contribute your data

Want to check your own copy of the engine against your own logs? Export your calibration JSON from the Log tab ("Calibration export (JSON)"), then run the analyzer: `node scripts/analyze-field-study.mjs path/to/vtaper-calibration.json` (from `app/`, Node 20+). It scores four pre-registered criteria — band-hit-or-correction, TDEE-vs-log consistency, tape-vs-reference, grade monotonicity — deterministically, and marks anything it cannot assess as not-assessed rather than passing it vacuously.

## Development

~~~~
# install + dev server (http://localhost:3000)
cd app && npm install && npm run dev

# engine suite + simulations — from the project root (needs poppler's pdftotext):
./app/node_modules/.bin/esbuild tests/entry.ts --bundle --format=esm \
  --platform=node --outfile=tests/bundle.mjs --loader:.json=json
node tests/engine.test.mjs            # exit 0 = green
node tests/simulate_multiyear.mjs     # 156-week × 2-body simulation
node tests/simulate_decade.mjs        # 520-week × 4-body simulation
node tests/contrast.mjs               # the WCAG contrast matrix, standalone

# typecheck, production build (pure static files in out/), serve it exactly:
cd app
npx tsc --noEmit
npm run build                          # regenerates out/ — shell, icons, served PDF
node static-server.mjs out

# verification gates (need Playwright: npm i --no-save playwright && npx playwright install chromium firefox):
node scripts/verify-ui-v522.cjs        # serves out/ itself; 2 engines + offline leg
node scripts/audit-dependencies.cjs   # needs the built output served on :4173
PORT=4173 node static-server.mjs out  # (in another shell, for the two gates above)
node scripts/offline-e2e.cjs           # the offline E2E gate on :4173
LIVE_URL=… node scripts/verify-live-v522.cjs   # defaults to https://vtaper-daily.pages.dev/

# regenerate the icon set / the served PDF / the appendix column (idempotent):
node scripts/make-icons.mjs
node scripts/make-protocol-pdf.mjs
node scripts/gen-appendix-usage.mjs
~~~~

## License

MIT © 2026 James Antony. see [LICENSE](LICENSE).
