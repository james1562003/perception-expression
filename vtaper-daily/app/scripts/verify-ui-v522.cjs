/* v5.2.2 · THE EQUIPMENT-NOTE-INTEGRITY UI VERIFICATION GATE
   (served production build, Chromium AND Firefox, 390×844, fresh contexts).

   Checks (per engine):
   0. A fresh store carries ZERO equipment overrides (the no-auto-substitution
      contract — nothing is pre-filled, nothing is applied on the user's behalf).
   1. The editor opens with all 26 items under the USER-GIVEN canonical names
      (character-for-character from the committed fixture) and the COMPUTED
      classification labels on the rows (#18 renders "Fallback · available"
      — no slot maps to the rack; item #6 carries U+2011 verified by CODE POINT).
   2. THE CORRECTED NOTES RENDER: #24's "Why this was chosen (Core)" carries the
      planner-derived facts — "Incline Smith press 30° (Mon; 6–10 reps); Smith
      standing calf raise (Tue, Sat; 8–12 / 10–12 reps)" (Mon-ONLY incline
      press; Tue/Sat calf — the drifted "Mon/Fri" claim is gone); #11's note
      carries Mon + Fri pulldowns (NOT Mon/Wed/Fri); #9's NOT-USED reason
      carries no retired "2–5-rep" framing; #5's Optional note claims no
      Saturday placement.
   3. THE NO-EXAMPLE FIELD: item #24 toggled OFF — the suggestion chips render
      AND the Alternative Equipment input carries NO placeholder attribute
      (the unfilled field is visually empty); the label text is exactly
      "Alternative Equipment (what your gym actually has)"; the helper copy
      carries no "e.g." / "for example" / "such as".
   4. The chips are INERT: a tap FILLS the input and commits NOTHING; Done is
      the save moment; typing sanitizes live (an injected tag never lands).
   5. Train renders the frozen planner labels VERBATIM (MON's
      "Incline Smith press 30° (Sub: …)"; TUE's "3D Smith hip thrust").
   6. THE SUGGESTION-SURFACE BRAND SCAN: chips + trade-off warning carry zero
      banned-brand matches (the canonical rows sit OUTSIDE this scan by design;
      the factual clause renders the frozen planner labels — data, not copy).
   7. Set-log stamps eq (the whitelist id) + sub (the saved substitute); the
      set-log CSV export carries the baseline names verbatim (item 26's
      comma-bearing name survives as ONE field per RFC 4180).
   8. Reset to Default wipes the overrides; the frozen label renders clean.
   9. Diagnostics reads 5.2.2 with the v30/v13 cache names.
   10. ZERO console errors; ZERO external requests.
   Offline leg (Chromium): the editor + the corrected notes + the chips + the
   empty field work with the network cut (local bytes only).
   Results → results.json (+ screenshots) in the working directory, or $OUT_DIR. */

let chromium, firefox;
try { ({ chromium, firefox } = require("playwright")); }
catch {
  console.error("This gate needs Playwright: npm i --no-save playwright && npx playwright install chromium firefox");
  process.exit(1);
}
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const APP = path.resolve(__dirname, "..");
const ROOT = path.resolve(APP, "..");
const PORT = process.env.PORT || 3138;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = process.env.OUT_DIR || process.cwd();
fs.mkdirSync(OUT, { recursive: true });

/* THE ORACLE: the gate's expected names come from the committed fixture —
   never from the app's own module (a guard reading its expectations from the
   code it checks is tautological). */
const FIXTURE = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/canonical-equipment.json"), "utf8"));
const NAME = Object.fromEntries(FIXTURE.items.map((i) => [i.id, i.name]));

const results = [];
const ok = (name, cond, detail = "") => {
  results.push({ name, ok: !!cond, detail });
  console.log(`  ${cond ? "✓" : "✗ FAIL"}: ${name}${detail ? `  [${detail}]` : ""}`);
};

/* the banned-brand regex — scoped to the SUGGESTION layer only (§3.2: it can
   never again target the canonical list; the user's machines keep their terms) */
const BANNED = /\b(hammer|prime|3d|smith|technogym|cybex|lifefitness|nautilus|matrix|precor|hoist|rogue)\b|\blife\s?fitness\b|\bstar\s?trac\b/i;

const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const storeFor = () => ({
  schema: 3,
  profile: { sex: "male", age: 30, heightCm: 178, weightKg: 90, bodyFatPct: 22, goalBfPct: 12, activity: 1.65, trainingAge: "intermediate", neckCm: 38, waistCm: 90 },
  units: "metric", startDate: todayIso(), pausedDays: 0, modeSince: null,
  checks: {}, notes: {}, sets: {}, weekly: { 1: { weight: 90, waist: 90, neck: 38 } },
  profileSync: null, lastBackupAt: null, dark: false, installDismissed: true,
});

/* RFC 4180 line parser (double-quote escaping included) */
function parseCsvLine(line) {
  const fields = [];
  let cur = "", inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") { fields.push(cur); cur = ""; }
    else cur += ch;
  }
  fields.push(cur);
  return fields;
}

async function runEngine(engineFactory, label) {
  const gotoTrain = async (day) => {
    await page.locator(".tabbar button:has-text('Train')").click();
    await page.waitForTimeout(500);
    await page.locator(".days button:has-text('" + day + "')").first().click();
    await page.waitForTimeout(400);
  };
  const browser = await engineFactory.launch();
  const ctxCfg = label === "firefox"
    ? { viewport: { width: 390, height: 844 }, hasTouch: true }
    : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  const ctx = await browser.newContext(ctxCfg);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errs = [];
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 160)); });
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  const extReqs = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") extReqs.push(r.url().slice(0, 80)); });
  await page.addInitScript((st) => {
    try { localStorage.setItem("vtaper_v3", JSON.stringify(st)); } catch {}
    try { // capture the CSV export without needing clipboard permissions
      const orig = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText.bind(navigator.clipboard) : null;
      navigator.clipboard.writeText = (t) => { window.__lastClip = t; return orig ? orig(t) : Promise.resolve(); };
    } catch {}
  }, storeFor());
  await page.goto(BASE, { waitUntil: "load", timeout: 60000 });
  await page.evaluate(() => navigator.serviceWorker.ready).catch(() => {});
  await page.waitForTimeout(1800);

  /* ---------- 0 · the fresh store carries ZERO overrides ---------- */
  {
    const fresh = await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("vtaper_v3") || "{}");
      return Object.keys(s.equipmentOverrides ?? {});
    });
    ok(`${label} · 0 · the fresh store carries ZERO equipment overrides (nothing pre-filled, nothing auto-substituted)`, fresh.length === 0, JSON.stringify(fresh));
  }

  /* ---------- 1 · the editor: 26 rows, user-given names, COMPUTED labels ---------- */
  await gotoTrain("MON");
  await page.waitForTimeout(300);
  const entryBtn = page.locator("button[aria-label='Edit gym equipment availability and substitutes']");
  const bb = await entryBtn.boundingBox().catch(() => null);
  ok(`${label} · 1a · the Equipment entry point renders in the Train header (≥44 tall)`, !!bb && bb.height >= 44, bb ? `${Math.round(bb.width)}×${Math.round(bb.height)}` : "missing");
  await entryBtn.click();
  await page.waitForTimeout(600);
  const rows = page.locator(".sheet[aria-label='Gym equipment'] button.accline");
  const editorCount = await rows.count();
  ok(`${label} · 1b · the editor lists all 26 whitelist items`, editorCount === 26, `${editorCount} rows`);
  const editorInfo = await page.evaluate((names) => {
    const sheet = document.querySelector(".sheet[aria-label='Gym equipment']");
    const rowTexts = [...(sheet?.querySelectorAll("button.accline") ?? [])].map((r) => r.textContent ?? "");
    const row = (id) => rowTexts.find((r) => r.includes(`#${id.padStart(2, "0")} ·`));
    return {
      n12: row("12")?.includes(names.n12) ?? false,
      n26: row("26")?.includes(names.n26) ?? false,
      n8: row("8")?.includes(names.n8) ?? false,
      n18name: row("18")?.includes(names.n18) ?? false,
      n18label: row("18")?.includes("Fallback · available") ?? false,
      n18core: row("18")?.includes("Core · available") ?? false,
      cp2011: row("6") ? [...row("6")].some((c) => c.codePointAt(0) === 0x2011) : false,
      asciiHyphen6: row("6") ? /chest-supported/.test(row("6")) : true,
    };
  }, { n12: NAME["12"], n26: NAME["26"], n8: NAME["8"], n18: NAME["18"] });
  ok(`${label} · 1c · the canonical names render from the FIXTURE byte-exact (#12 '3D Smith hip thrust machine', #26 comma-bearing, #8 Title Case, #18 'Commercial Half Rack')`,
    editorInfo.n12 && editorInfo.n26 && editorInfo.n8 && editorInfo.n18name,
    `12:${editorInfo.n12} 26:${editorInfo.n26} 8:${editorInfo.n8} 18:${editorInfo.n18name}`);
  ok(`${label} · 1d · item #6 carries U+2011 NON-BREAKING HYPHEN by CODE POINT (and the ASCII-hyphen form does NOT appear)`,
    editorInfo.cp2011 && !editorInfo.asciiHyphen6, `cp2011=${editorInfo.cp2011}`);
  ok(`${label} · 1e · #18's row label is the COMPUTED classification ("Fallback · available") — no slot maps to the rack (the drifted "Core" label is gone)`,
    editorInfo.n18label && !editorInfo.n18core, JSON.stringify({ label: editorInfo.n18label, core: editorInfo.n18core }));

  /* ---------- 2 · THE CORRECTED NOTES RENDER (the planner-derived facts) ---------- */
  const noteInfo = await page.evaluate(() => {
    const sheets = document.querySelectorAll(".sheet--over");
    return sheets.length;
  });
  ok(`${label} · 2-pre · no detail sheet is open yet (layering sanity)`, noteInfo === 0, `${noteInfo}`);
  // #24 (row 24 = index 23)
  await rows.nth(23).click();
  await page.waitForTimeout(500);
  const detail24 = await page.evaluate(() => document.querySelector(".sheet--over")?.textContent ?? "");
  ok(`${label} · 2a · #24's "Why this was chosen (Core)" carries the planner-derived facts — Mon-ONLY incline press + Tue/Sat standing calf`,
    /Why this was chosen \(Core\)/.test(detail24)
      && detail24.includes("Incline Smith press 30° (Mon; 6–10 reps)")
      && detail24.includes("Smith standing calf raise (Tue, Sat; 8–12 / 10–12 reps)")
      && !detail24.includes("Mon/Fri"),
    detail24.slice(0, 120));
  ok(`${label} · 2b · #24's rationale is the live-edition reasoning (no retired "solo-safe fixed-path loading" / low-rep vocabulary)`,
    detail24.includes("guided path") && detail24.includes("proximity to failure") && !detail24.includes("fixed-path loading"),
    "");
  await page.locator(".sheet--over button:has-text('Done')").click().catch(() => {});
  await page.waitForTimeout(400);
  // #11 (row index 10)
  await rows.nth(10).click();
  await page.waitForTimeout(500);
  const detail11 = await page.evaluate(() => document.querySelector(".sheet--over")?.textContent ?? "");
  ok(`${label} · 2c · #11's note carries the live pulldown days (Mon + Fri — Wednesday's vertical pull is #10's assisted chin-up; the drifted Mon/Wed/Fri claim is gone)`,
    detail11.includes("Lat pulldown (pronated, med-wide) (Mon; 6–10 reps)")
      && detail11.includes("Lat pulldown (neutral/underhand) (Fri; 8–12 reps)")
      && !detail11.includes("Mon/Wed/Fri") && !detail11.includes("three weekly exposures"),
    detail11.slice(0, 110));
  await page.locator(".sheet--over button:has-text('Done')").click().catch(() => {});
  await page.waitForTimeout(400);
  // #9 (row index 8)
  await rows.nth(8).click();
  await page.waitForTimeout(500);
  const detail9 = await page.evaluate(() => document.querySelector(".sheet--over")?.textContent ?? "");
  ok(`${label} · 2d · #9's NOT-USED note is re-derived for the live edition (no retired 2–5-rep framing)`,
    /Why this was chosen \(NOT USED\)/.test(detail9) && !/2[–-]5[–-]rep|2–5/.test(detail9) && detail9.includes("machine pressing is the selection"),
    detail9.slice(0, 110));
  await page.locator(".sheet--over button:has-text('Done')").click().catch(() => {});
  await page.waitForTimeout(400);
  // #5 (row index 4)
  await rows.nth(4).click();
  await page.waitForTimeout(500);
  const detail5 = await page.evaluate(() => document.querySelector(".sheet--over")?.textContent ?? "");
  ok(`${label} · 2e · #5's Optional note claims NO Saturday placement (the invented "2 light Sat glute-med sets" is gone — the honest no-slot statement)`,
    /Why this was chosen \(Optional\)/.test(detail5) && detail5.includes("No planner slot maps to this item in any block") && !/2 light Sat|Sat glute/.test(detail5),
    detail5.slice(0, 110));
  await page.locator(".sheet--over button:has-text('Done')").click().catch(() => {});
  await page.waitForTimeout(400);

  /* ---------- 3 · THE NO-EXAMPLE FIELD (#24 toggled off) ---------- */
  await rows.nth(23).click();
  await page.waitForTimeout(500);
  const detail = page.locator(".sheet--over").first();
  const toggle = detail.locator(".tick input[type='checkbox']").first();
  if (await toggle.isChecked()) { await toggle.click(); await page.waitForTimeout(300); }
  const afterToggle = await page.evaluate(() => JSON.parse(localStorage.getItem("vtaper_v3") || "{}").equipmentOverrides?.["24"] ?? null);
  ok(`${label} · 3a · the USER toggle commits the unavailability (sparse, no substitute yet)`,
    afterToggle?.available === false && afterToggle?.substitute === undefined, JSON.stringify(afterToggle));
  const chipsInfo = await detail.evaluate(() => {
    const sheet = document.querySelector(".sheet--over");
    const t = sheet?.textContent ?? "";
    const machineChip = sheet?.querySelector('[data-alt-chip="machine"]');
    const freeChip = sheet?.querySelector('[data-alt-chip="free"]');
    const input = sheet?.querySelector("input[type='text']");
    const ph = input?.getAttribute("placeholder") ?? "__ABSENT__";
    const phProp = input ? input.placeholder : null;
    const labelTxt = [...(sheet?.querySelectorAll("label") ?? [])].map((l) => l.textContent?.trim() ?? "").join(" || ");
    const helper = [...(sheet?.querySelectorAll(".muted.small") ?? [])].map((p) => p.textContent ?? "").join(" || ");
    const chipRect = machineChip?.getBoundingClientRect();
    return {
      label: /Suggested legitimate alternatives \(researched\)/.test(t),
      machine: machineChip?.textContent?.trim() ?? null,
      free: freeChip?.textContent?.trim() ?? null,
      ph, phProp, labelTxt, helper,
      chipH: chipRect?.height ?? 0,
    };
  });
  ok(`${label} · 3b · the researched-alternatives label + both chips render`,
    chipsInfo.label && !!chipsInfo.machine && !!chipsInfo.free, JSON.stringify({ m: chipsInfo.machine, f: chipsInfo.free }));
  ok(`${label} · 3c · THE NO-EXAMPLE FIELD: the substitute input carries NO placeholder attribute (the unfilled field is visually empty)`,
    chipsInfo.ph === "__ABSENT__" || chipsInfo.ph === "", JSON.stringify(chipsInfo.ph));
  ok(`${label} · 3d · the input's placeholder property is the empty string (no browser-default gray text can render)`,
    chipsInfo.phProp === "", JSON.stringify(chipsInfo.phProp));
  ok(`${label} · 3e · the label text is exactly "Alternative Equipment (what your gym actually has)" (the label alone carries the instruction)`,
    chipsInfo.labelTxt.includes("Alternative Equipment (what your gym actually has)"), JSON.stringify(chipsInfo.labelTxt.slice(0, 80)));
  ok(`${label} · 3f · NO example construction in the label/helper copy (no "e.g." / "for example" / "such as", no example equipment string adjacent to the field)`,
    !/e\.g\.|for example|such as/i.test(chipsInfo.labelTxt + " " + chipsInfo.helper)
      && !chipsInfo.labelTxt.toLowerCase().includes("e.g."),
    chipsInfo.helper.slice(0, 60));
  ok(`${label} · 3g · the chips are touch-sized (≥40 tall)`, chipsInfo.chipH >= 40, `${chipsInfo.chipH}px`);

  /* ---------- 4 · the chips are INERT: tap fills, Done saves; live sanitizer ---------- */
  await detail.locator('[data-alt-chip="machine"]').click();
  await page.waitForTimeout(300);
  const afterChipTap = await page.evaluate(() => JSON.parse(localStorage.getItem("vtaper_v3") || "{}").equipmentOverrides?.["24"] ?? null);
  const inputVal = await detail.locator("input[type='text']").first().inputValue().catch(() => "");
  ok(`${label} · 4a · the chip tap FILLS the input`, inputVal === "converging incline press machine", inputVal);
  ok(`${label} · 4b · the chip tap commits NOTHING (nothing commits until the user saves)`,
    afterChipTap?.available === false && afterChipTap?.substitute === undefined, JSON.stringify(afterChipTap));
  // live sanitization: type a script tag — it never lands
  await detail.locator("input[type='text']").first().fill("<script>alert(1)</script>x");
  await page.waitForTimeout(300);
  const sanitized = await detail.locator("input[type='text']").first().inputValue().catch(() => "");
  ok(`${label} · 4c · the live sanitizer strips tags on entry (the custom input is injection-clean)`,
    !sanitized.includes("<") && !sanitized.includes(">") && !sanitized.toLowerCase().includes("script"), JSON.stringify(sanitized));
  await detail.locator("button:has-text('Done')").click();
  await page.waitForTimeout(400);
  const afterDone = await page.evaluate(() => JSON.parse(localStorage.getItem("vtaper_v3") || "{}").equipmentOverrides?.["24"] ?? null);
  ok(`${label} · 4d · Done is the save moment — the typed substitute commits exactly then (sanitized)`,
    afterDone?.available === false && afterDone?.substitute === "alert(1) x", JSON.stringify(afterDone));
  await page.locator(".sheet[aria-label='Gym equipment'] button[aria-label='Close equipment editor']").click();
  await page.waitForTimeout(500);

  /* ---------- 5 · Train renders the frozen planner labels VERBATIM ---------- */
  await gotoTrain("MON");
  await page.waitForTimeout(400);
  const monRow = await page.evaluate(() => {
    const el = [...document.querySelectorAll(".exname")].find((n) => /Incline Smith press 30°/.test(n.textContent || ""));
    return el ? el.textContent.trim() : null;
  });
  ok(`${label} · 5a · Train renders the frozen planner label VERBATIM + the user's substitute (the canonical half never rewritten)`,
    monRow === "Incline Smith press 30° (Sub: alert(1) x)", String(monRow));
  await gotoTrain("TUE");
  await page.waitForTimeout(400);
  const tueRow = await page.evaluate(() => {
    const el = [...document.querySelectorAll(".exname")].find((n) => /3D Smith hip thrust/.test(n.textContent || ""));
    return el ? el.textContent.trim() : null;
  });
  ok(`${label} · 5b · the frozen '3D Smith hip thrust' slot renders VERBATIM (no display-map translation)`, tueRow === "3D Smith hip thrust", String(tueRow));

  /* ---------- 6 · THE SUGGESTION-SURFACE BRAND SCAN (scoped, deliberate) ---------- */
  await page.locator(".tabbar button:has-text('Train')").click();
  await page.waitForTimeout(400);
  await page.locator("button[aria-label='Edit gym equipment availability and substitutes']").click();
  await page.waitForTimeout(500);
  await page.locator(".sheet[aria-label='Gym equipment'] button.accline").nth(23).click();
  await page.waitForTimeout(500);
  const suggestionScan = await page.evaluate(() => {
    const sheet = document.querySelector(".sheet--over");
    const chips = [...(sheet?.querySelectorAll("[data-alt-chip]") ?? [])].map((c) => c.textContent ?? "").join(" ");
    const banner = sheet?.querySelector(".banner")?.textContent ?? "";
    return { chips, banner };
  });
  ok(`${label} · 6 · THE SUGGESTION-SURFACE BRAND SCAN: chips + trade-off warning carry ZERO banned-brand matches (the canonical rows and the planner-label facts sit OUTSIDE this scan by design)`,
    !BANNED.test(suggestionScan.chips) && !BANNED.test(suggestionScan.banner),
    `${suggestionScan.chips.slice(0, 40)}…`);

  /* ---------- 7 · set-log stamps + the RFC 4180 CSV export ---------- */
  await page.locator(".sheet--over button:has-text('Done')").click().catch(() => {});
  await page.waitForTimeout(300);
  await page.locator(".sheet[aria-label='Gym equipment'] button[aria-label='Close equipment editor']").click().catch(() => {});
  await page.waitForTimeout(400);
  await gotoTrain("MON");
  await page.waitForTimeout(300);
  {
    const firstRow = page.locator(".exrow").first(); // Incline Smith press 30° (#24)
    await firstRow.locator(".body").click().catch(() => {});
    await page.waitForTimeout(400);
    await page.locator("button:has-text('+ Add set')").first().click().catch(() => {});
    await page.waitForTimeout(500);
    const stamp = await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("vtaper_v3") || "{}");
      const k = Object.keys(s.sets || {}).find((k) => s.sets[k]?.[0]?.sub);
      return k ? { k, entry: s.sets[k][0] } : { k: null, entry: null };
    });
    ok(`${label} · 7a · logging a set stamps eq (the canonical whitelist ID — never the name) + sub (the substitute actually used)`,
      stamp.k != null && stamp.entry.eq === "24" && stamp.entry.sub === "alert(1) x", JSON.stringify(stamp.entry));
  }
  { // log a set on a #26 slot (Incline DB curl 55° — MON) for the comma-field CSV check
    const row26 = page.locator(".exrow").filter({ hasText: "Incline DB curl 55°" }).first();
    await row26.locator(".body").click().catch(() => {});
    await page.waitForTimeout(400);
    await row26.locator("button:has-text('+ Add set')").first().click().catch(() => {});
    await page.waitForTimeout(500);
  }
  await page.locator(".tabbar button:has-text('Log')").click();
  await page.waitForTimeout(600);
  await page.locator("button[aria-label='Copy set-log CSV with equipment and substitutes']").first().click().catch(() => {});
  await page.waitForTimeout(600);
  const csvText = await page.evaluate(() => window.__lastClip ?? "");
  const csvLines = csvText ? csvText.trim().split("\n") : [];
  const headerOk = csvLines[0] === "year,week,day,slot,exercise,equipment,substitute,set_no,kg,reps,rir";
  ok(`${label} · 7b · the set-log CSV exports with the 11-column header`, headerOk, csvLines[0] ?? "(empty)");
  const eq26Rows = csvLines.slice(1).map((l) => parseCsvLine(l)).filter((f) => f.length === 11 && f[5] === NAME["26"]);
  ok(`${label} · 7c · item 26's comma-bearing canonical name survives the CSV as ONE field per RFC 4180 (byte-exact from the fixture)`,
    eq26Rows.length >= 1 && eq26Rows.every((f) => f[5] === NAME["26"]), `${eq26Rows.length} row(s)`);
  const allFieldsOk = csvLines.slice(1).every((l) => parseCsvLine(l).length === 11);
  ok(`${label} · 7d · every CSV line parses to exactly 11 fields (a comma-bearing name never splits the row)`, allFieldsOk, "");

  /* ---------- 8 · Reset to Default → the baseline renders clean ---------- */
  await page.locator(".tabbar button:has-text('Train')").click();
  await page.waitForTimeout(500);
  await page.locator("button[aria-label='Edit gym equipment availability and substitutes']").click();
  await page.waitForTimeout(600);
  await page.locator(".sheet[aria-label='Gym equipment'] button:has-text('Reset to Default')").click();
  await page.waitForTimeout(500);
  await page.locator(".sheet--over button:has-text('Continue')").click();
  await page.waitForTimeout(500);
  const afterReset = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("vtaper_v3") || "{}");
    return { ov: Object.keys(s.equipmentOverrides ?? {}), sets: Object.keys(s.sets ?? {}).length };
  });
  ok(`${label} · 8a · Continue wipes the overrides object perfectly ({} — all 26 available; the logged sets are history and stay)`,
    afterReset.ov.length === 0 && afterReset.sets > 0, JSON.stringify(afterReset));
  await page.locator(".sheet[aria-label='Gym equipment'] button[aria-label='Close equipment editor']").click().catch(() => {});
  await page.waitForTimeout(500);
  await page.locator(".days button:has-text('MON')").first().click().catch(() => {});
  await page.waitForTimeout(300);
  const restoredName = await page.evaluate(() => {
    const el = [...document.querySelectorAll(".exname")].find((n) => /Incline Smith press 30°/.test(n.textContent || ""));
    return el ? el.textContent.trim() : null;
  });
  ok(`${label} · 8b · Train renders the frozen label again after the reset (no 'Sub:' suffix)`, restoredName === "Incline Smith press 30°", String(restoredName));

  /* ---------- 9 · ship strings (Rules → Diagnostics sheet) ---------- */
  {
    await page.locator(".tabbar button:has-text('Rules')").click();
    await page.waitForTimeout(700);
    await page.locator("button.accline:has-text('Diagnostics')").click();
    await page.waitForTimeout(600);
    const diag = await page.evaluate(() => {
      const t = document.querySelector(".sheet .card-pad")?.textContent ?? "";
      return { v522: t.includes("5.2.2"), shell: t.includes("vtaper-shell-v30"), docs: t.includes("vtaper-docs-v13") };
    });
    ok(`${label} · 9 · Diagnostics reads 5.2.2 with the v30/v13 cache names`, diag.v522 && diag.shell && diag.docs, JSON.stringify(diag));
    await page.locator(".sheet button[aria-label='Close section']").click();
    await page.waitForTimeout(400);
  }
  ok(`${label} · 10 · ZERO console errors across the walk`, errs.length === 0, errs.slice(0, 3).join(" | "));
  ok(`${label} · 11 · the app itself made ZERO external requests`, extReqs.length === 0, extReqs.slice(0, 2).join(" | "));
  await page.screenshot({ path: path.join(OUT, `v522-${label}-train.png`) }).catch(() => {});
  await ctx.close();
  await browser.close();
}

/* ---------- the OFFLINE leg (Chromium) — the corrected notes + the empty field survive offline ---------- */
async function offlineLeg() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  await page.addInitScript((st) => { try { localStorage.setItem("vtaper_v3", JSON.stringify(st)); } catch {} }, storeFor());
  await page.goto(BASE, { waitUntil: "load", timeout: 60000 });
  await page.evaluate(() => navigator.serviceWorker.ready).catch(() => {});
  await page.waitForTimeout(2200);
  await ctx.setOffline(true);
  await page.reload({ waitUntil: "load" }).catch(() => {});
  await page.waitForTimeout(1600);
  const boot = await page.evaluate(() => ({ shell: !!document.querySelector(".tabbar"), sw: !!navigator.serviceWorker.controller }));
  ok("offline · the cached shell boots with the network cut", boot.shell && boot.sw);
  await page.locator(".tabbar button:has-text('Train')").click();
  await page.waitForTimeout(500);
  await page.locator("button[aria-label='Edit gym equipment availability and substitutes']").click();
  await page.waitForTimeout(600);
  const offlineRows = await page.locator(".sheet[aria-label='Gym equipment'] button.accline").count();
  ok("offline · the equipment editor opens with all 26 items (its own bytes)", offlineRows === 26, `${offlineRows} rows`);
  const offlineName = await page.evaluate(() => {
    const rows = [...document.querySelectorAll(".sheet[aria-label='Gym equipment'] button.accline")];
    const r6 = rows.find((r) => r.textContent?.includes("#06 ·"));
    const r12 = rows.find((r) => r.textContent?.includes("#12 ·"));
    return { cp2011: r6 ? [...r6.textContent].some((c) => c.codePointAt(0) === 0x2011) : false, smith: r12?.textContent?.includes("3D Smith hip thrust machine") ?? false };
  });
  ok("offline · item #6 carries U+2011 and #12 carries the user's '3D Smith hip thrust machine' OFFLINE (local bytes only)",
    offlineName.cp2011 && offlineName.smith, JSON.stringify(offlineName));
  // the corrected #24 note + the empty field OFFLINE
  await page.locator(".sheet[aria-label='Gym equipment'] button.accline").nth(23).click();
  await page.waitForTimeout(500);
  const offline24 = await page.evaluate(() => {
    const sheet = document.querySelector(".sheet--over");
    const t = sheet?.textContent ?? "";
    const input = sheet?.querySelector("input[type='text']");
    return { note: t.includes("Incline Smith press 30° (Mon; 6–10 reps)"), ph: input?.getAttribute("placeholder") ?? "__ABSENT__" };
  });
  ok("offline · #24's corrected planner-derived note renders OFFLINE (the Mon-only facts are local bytes)",
    offline24.note, JSON.stringify(offline24.note));
  await page.locator(".sheet--over .tick input[type='checkbox']").first().click();
  await page.waitForTimeout(300);
  const offlinePh = await page.evaluate(() => document.querySelector(".sheet--over input[type='text']")?.getAttribute("placeholder") ?? "__ABSENT__");
  ok("offline · the Alternative Equipment input renders EMPTY offline (no placeholder attribute, no example text)",
    offlinePh === "__ABSENT__" || offlinePh === "", JSON.stringify(offlinePh));
  const chips = await page.locator(".sheet--over [data-alt-chip]").count();
  ok("offline · the suggestion chips render OFFLINE (the lexicon is local bytes)", chips === 2, `${chips} chips`);
  await page.locator(".sheet--over [data-alt-chip='free']").click();
  await page.waitForTimeout(300);
  const beforeSave = await page.evaluate(() => JSON.parse(localStorage.getItem("vtaper_v3") || "{}").equipmentOverrides?.["24"] ?? null);
  const offlineInput = await page.locator(".sheet--over input[type='text']").first().inputValue().catch(() => "");
  ok("offline · the chip fills the field and commits NOTHING until the save",
    beforeSave?.available === false && beforeSave?.substitute === undefined && offlineInput === "incline dumbbell press", JSON.stringify(beforeSave));
  await page.locator(".sheet--over button:has-text('Done')").click();
  await page.waitForTimeout(400);
  const offlineState = await page.evaluate(() => JSON.parse(localStorage.getItem("vtaper_v3") || "{}").equipmentOverrides ?? {});
  ok("offline · Done saves the substitute OFFLINE (local state only)",
    offlineState["24"]?.available === false && offlineState["24"]?.substitute === "incline dumbbell press", JSON.stringify(offlineState["24"] ?? null));
  await page.screenshot({ path: path.join(OUT, "v522-offline-editor.png") }).catch(() => {});
  await ctx.close();
  await browser.close();
}

(async () => {
  const server = spawn("node", [path.join(APP, "static-server.mjs"), path.join(APP, "out")], { cwd: APP, env: { ...process.env, PORT: String(PORT) }, shell: false });
  await new Promise((r) => setTimeout(r, 1100));
  try {
    await runEngine(chromium, "chromium");
    await runEngine(firefox, "firefox");
    await offlineLeg();
  } finally {
    server.kill("SIGTERM");
  }
  fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
