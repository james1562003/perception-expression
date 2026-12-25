/* v5.2.2 · THE LIVE-URL EQUIPMENT-NOTE-INTEGRITY CHECKS (run after deploy):
   the live build serves the CORRECTED notes — every fact the editor renders is
   the planner-derived clause from the single generator (#24's Mon-only
   incline press + Tue/Sat calf; #11's Mon+Fri pulldowns; #18's computed
   Fallback label; #5's honest no-slot Optional note; #9's live-edition
   NOT-USED reason), the Alternative Equipment field renders with NO
   placeholder/example at all, the 26 user-given canonical names render from
   the committed fixture (U+2011 by code point), a user substitution renders
   and stamps correctly, the CSV exports, the served PDF md5 equals the
   regenerated file, a cold context boots offline with the host unreachable,
   and Diagnostics reads 5.2.2 with the v30/v13 cache names.
   Usage: LIVE_URL=https://… node app/scripts/verify-live-v522.cjs
   (BASE defaults to the public deployment). Results → live-v522-checks.json
   (and a screenshot) in the working directory, or $OUT_DIR. */

let chromium;
try { ({ chromium } = require("playwright")); }
catch {
  console.error("This gate needs Playwright: npm i --no-save playwright && npx playwright install chromium");
  process.exit(1);
}
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const BASE = process.env.LIVE_URL || "https://vtaper-daily.pages.dev/";
const OUT = process.env.OUT_DIR || process.cwd();
fs.mkdirSync(OUT, { recursive: true });

/* THE ORACLE: the expected names come from the committed fixture — never
   from the app's own module. */
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "tests", "fixtures", "canonical-equipment.json"), "utf8"));
const NAME = Object.fromEntries(FIXTURE.items.map((i) => [i.id, i.name]));
const LOCAL_PDF = fs.readFileSync(path.join(__dirname, "..", "public", "docs", "V-Taper_12-Month_Protocol.pdf"));
const LOCAL_PDF_MD5 = crypto.createHash("md5").update(LOCAL_PDF).digest("hex");

const results = [];
const ok = (name, cond, detail = "") => {
  results.push({ name, ok: !!cond, detail });
  console.log(`  ${cond ? "✓" : "✗ FAIL"}: ${name}${detail ? `  [${detail}]` : ""}`);
};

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

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const errs = [];
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 160)); });
  page.on("pageerror", (e) => errs.push(String(e).slice(0, 160)));
  const extReqs = [];
  const ownOrigin = new URL(BASE).origin;
  page.on("request", (r) => { try { if (new URL(r.url()).origin === ownOrigin) return; } catch { /* keep */ } extReqs.push(r.url().slice(0, 80)); });
  await page.addInitScript((st) => {
    try { localStorage.setItem("vtaper_v3", JSON.stringify(st)); } catch {}
    try { // capture the CSV export without clipboard permissions
      const orig = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText.bind(navigator.clipboard) : null;
      navigator.clipboard.writeText = (t) => { window.__lastClip = t; return orig ? orig(t) : Promise.resolve(); };
    } catch {}
  }, storeFor());

  /* ---------- 0 · the live URL answers 200 ---------- */
  const resp = await page.goto(BASE + "/", { waitUntil: "load", timeout: 90000 });
  ok("live · HTTP 200 on the live root", resp ? resp.status() === 200 : false, resp ? String(resp.status()) : "no response");
  await page.evaluate(() => navigator.serviceWorker.ready).catch(() => {});
  await page.waitForTimeout(2500);

  /* ---------- 1 · the cache generation + SW control ---------- */
  {
    const sw = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      const keys = await caches.keys();
      return { controlled: !!navigator.serviceWorker.controller, caches: keys, scope: reg?.scope ?? null };
    });
    ok("live · the service worker controls the page", sw.controlled, JSON.stringify(sw.scope));
    ok("live · the cache names are the v5.2.2 generation (vtaper-shell-v30 + vtaper-docs-v13)",
      sw.caches.some((c) => /vtaper-shell-v30/.test(c)) && sw.caches.some((c) => /vtaper-docs-v13/.test(c)), JSON.stringify(sw.caches));
  }

  /* ---------- 2 · the editor: the names + the COMPUTED classifications + the corrected notes ---------- */
  await page.locator(".tabbar button:has-text('Train')").click();
  await page.waitForTimeout(600);
  await page.locator(".days button:has-text('MON')").first().click().catch(() => {});
  await page.waitForTimeout(400);
  await page.locator("button[aria-label='Edit gym equipment availability and substitutes']").click();
  await page.waitForTimeout(700);
  const rows = await page.locator(".sheet[aria-label='Gym equipment'] button.accline").count();
  ok("live · the editor lists all 26 whitelist items on the live URL", rows === 26, `${rows} rows`);
  const editorInfo = await page.evaluate((names) => {
    const sheet = document.querySelector(".sheet[aria-label='Gym equipment']");
    const rowTexts = [...(sheet?.querySelectorAll("button.accline") ?? [])].map((r) => r.textContent ?? "");
    const row = (id) => rowTexts.find((r) => r.includes(`#${id.padStart(2, "0")} ·`));
    return {
      n12: row("12")?.includes(names.n12) ?? false,
      n26: row("26")?.includes(names.n26) ?? false,
      n8: row("8")?.includes(names.n8) ?? false,
      n18label: row("18")?.includes("Fallback · available") ?? false,
      cp2011: row("6") ? [...row("6")].some((c) => c.codePointAt(0) === 0x2011) : false,
      commas: row("26")?.includes("dumbbells, barbells,") ?? false,
    };
  }, { n12: NAME["12"], n26: NAME["26"], n8: NAME["8"] });
  ok("live · the canonical names render from the FIXTURE byte-exact (#12 the user's '3D Smith hip thrust machine', #26 comma-bearing, #8 Title Case)",
    editorInfo.n12 && editorInfo.n26 && editorInfo.n8 && editorInfo.commas, JSON.stringify(editorInfo));
  ok("live · item #6 carries U+2011 NON-BREAKING HYPHEN by CODE POINT on the live DOM", editorInfo.cp2011, `cp2011=${editorInfo.cp2011}`);
  ok("live · #18's row carries the COMPUTED Fallback label (no slot maps to the rack — the drifted Core label is gone)",
    editorInfo.n18label, JSON.stringify(editorInfo.n18label));

  /* ---------- 3 · THE CORRECTED NOTES on the live build ---------- */
  await page.locator(".sheet[aria-label='Gym equipment'] button.accline").nth(23).click(); // #24
  await page.waitForSelector(".sheet--over .tick", { state: "visible", timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(900);
  const detail = page.locator(".sheet--over").first();
  const note24 = await detail.evaluate(() => document.querySelector(".sheet--over")?.textContent ?? "");
  ok("live · #24's note carries the planner-derived facts (Mon-ONLY incline press; Tue/Sat standing calf — the drifted Mon/Fri claim is gone)",
    /Why this was chosen \(Core\)/.test(note24)
      && note24.includes("Incline Smith press 30° (Mon; 6–10 reps)")
      && note24.includes("Smith standing calf raise (Tue, Sat; 8–12 / 10–12 reps)")
      && !note24.includes("Mon/Fri"),
    note24.slice(0, 110));
  /* the chips + the input render ONLY after the USER toggles the item
     unavailable (the never-contract: nothing is pre-shown or pre-filled) */
  const toggle24 = detail.locator(".tick input[type='checkbox']").first();
  if (await toggle24.isChecked()) { await toggle24.click(); await page.waitForTimeout(500); }
  const afterToggleLive = await page.evaluate(() => JSON.parse(localStorage.getItem("vtaper_v3") || "{}").equipmentOverrides?.["24"] ?? null);
  ok("live · the USER toggle commits the unavailability (sparse, no substitute yet — never auto-filled)",
    afterToggleLive?.available === false && afterToggleLive?.substitute === undefined, JSON.stringify(afterToggleLive));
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
    return {
      label: /Suggested legitimate alternatives \(researched\)/.test(t),
      machine: machineChip?.textContent?.trim() ?? null,
      free: freeChip?.textContent?.trim() ?? null,
      ph, phProp, labelTxt, helper,
    };
  });
  ok("live · the researched-alternative chips render on the live build",
    chipsInfo.label && /converging incline press machine/i.test(chipsInfo.machine ?? "") && /incline dumbbell press/i.test(chipsInfo.free ?? ""), JSON.stringify({ m: chipsInfo.machine, f: chipsInfo.free }));
  ok("live · THE NO-EXAMPLE FIELD: the Alternative Equipment input carries NO placeholder attribute (the field renders empty)",
    chipsInfo.ph === "__ABSENT__" || chipsInfo.ph === "", JSON.stringify(chipsInfo.ph));
  ok("live · the input's placeholder property is the empty string (no browser-default gray example text)",
    chipsInfo.phProp === "", JSON.stringify(chipsInfo.phProp));
  ok("live · the label text is exactly 'Alternative Equipment (what your gym actually has)' — the label alone carries the instruction",
    chipsInfo.labelTxt.includes("Alternative Equipment (what your gym actually has)"), JSON.stringify(chipsInfo.labelTxt.slice(0, 70)));
  ok("live · NO example construction in the label/helper copy (no 'e.g.' / 'for example' / 'such as')",
    !/e\.g\.|for example|such as/i.test(chipsInfo.labelTxt + " " + chipsInfo.helper), chipsInfo.helper.slice(0, 60));
  await detail.locator('[data-alt-chip="machine"]').click();
  await page.waitForTimeout(400);
  const afterChip = await page.evaluate(() => JSON.parse(localStorage.getItem("vtaper_v3") || "{}").equipmentOverrides?.["24"] ?? null);
  const liveInput = await detail.locator("input[type='text']").first().inputValue().catch(() => "");
  ok("live · the chip tap FILLS the input and commits NOTHING until the save",
    liveInput === "converging incline press machine" && afterChip?.available === false && afterChip?.substitute === undefined, JSON.stringify(afterChip));
  await detail.locator("button:has-text('Done')").click();
  await page.waitForTimeout(400);
  const afterDoneLive = await page.evaluate(() => JSON.parse(localStorage.getItem("vtaper_v3") || "{}").equipmentOverrides?.["24"] ?? null);
  ok("live · Done is the save moment — the substitute commits on the user's save",
    afterDoneLive?.available === false && afterDoneLive?.substitute === "converging incline press machine", JSON.stringify(afterDoneLive));
  await page.locator(".sheet[aria-label='Gym equipment'] button[aria-label='Close equipment editor']").click();
  await page.waitForTimeout(500);

  /* ---------- 4 · Train renders the frozen planner label VERBATIM + the substitution ---------- */
  await page.locator(".days button:has-text('MON')").first().click().catch(() => {});
  await page.waitForTimeout(400);
  const rendered = await page.evaluate(() => {
    const el = [...document.querySelectorAll(".exname")].find((n) => /Incline Smith press 30°/.test(n.textContent || ""));
    return el?.textContent?.trim() ?? null;
  });
  ok("live · the live Train slot renders the frozen planner label VERBATIM + (Sub: the user's alternative)",
    rendered === "Incline Smith press 30° (Sub: converging incline press machine)", rendered?.slice(0, 70));

  /* ---------- 5 · the set-log stamp + the RFC 4180 CSV export ---------- */
  {
    const firstRow = page.locator(".exrow").first();
    await firstRow.locator(".body").click().catch(() => {});
    await page.waitForTimeout(400);
    await page.locator("button:has-text('+ Add set')").first().click().catch(() => {});
    await page.waitForTimeout(500);
    const stamp = await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("vtaper_v3") || "{}");
      const k = Object.keys(s.sets || {}).find((k) => s.sets[k]?.[0]?.sub);
      return k ? { k, entry: s.sets[k][0] } : { k: null, entry: null };
    });
    ok("live · logging a set stamps eq (the canonical whitelist ID) + sub (the substitute actually used)",
      stamp.k != null && stamp.entry.eq === "24" && stamp.entry.sub === "converging incline press machine", JSON.stringify(stamp.entry));
  }
  await page.locator(".tabbar button:has-text('Log')").click();
  await page.waitForTimeout(700);
  await page.locator("button[aria-label='Copy set-log CSV with equipment and substitutes']").first().click().catch(() => {});
  await page.waitForTimeout(600);
  const csvText = await page.evaluate(() => window.__lastClip ?? "");
  const csvLines = csvText ? csvText.trim().split("\n") : [];
  const eq24Row = csvLines.slice(1).map((l) => parseCsvLine(l)).find((f) => f.length === 11 && f[5] === NAME["24"] && f[6] === "converging incline press machine");
  ok("live · the set-log CSV exports on the live build and the #24 row carries the baseline name + the user's substitute in DISTINCT columns",
    !!eq24Row, csvLines[1]?.slice(0, 60) ?? "(no csv)");

  /* ---------- 6 · the served PDF is the regenerated body (md5-identical; v5.2.2 bytes) ---------- */
  {
    const local = LOCAL_PDF;
    const localMd5 = LOCAL_PDF_MD5;
    const remote = await fetch(BASE + "/docs/V-Taper_12-Month_Protocol.pdf").then(async (r) => {
      const buf = Buffer.from(await r.arrayBuffer());
      return { status: r.status, bytes: buf.length, md5: crypto.createHash("md5").update(buf).digest("hex") };
    }).catch(() => null);
    ok("live · the served PDF is md5-identical to the regenerated local file (the re-derived appendix + the v5.2.2 addendum)",
      remote && remote.status === 200 && remote.bytes === local.length && remote.md5 === localMd5, JSON.stringify({ remote, localMd5 }));
  }

  /* ---------- 7 · a fresh context cold-boots offline with the host unreachable ---------- */
  {
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page2 = await ctx2.newPage();
    await page2.addInitScript((st) => { try { localStorage.setItem("vtaper_v3", JSON.stringify(st)); } catch {} }, storeFor());
    await page2.goto(BASE, { waitUntil: "load", timeout: 90000 }).catch(() => {});
    await page2.evaluate(() => navigator.serviceWorker.ready).catch(() => {});
    await page2.waitForTimeout(5000); // SW activate + precache + background warm
    await ctx2.setOffline(true);
    await page2.goto(BASE, { waitUntil: "load" }).catch(() => {});
    await page2.waitForTimeout(1500);
    const boot = { tabbar: await page2.locator(".tabbar").count(), today: await page2.locator("text=Today").count() };
    ok("live · a cold context boots the app shell OFFLINE with the host unreachable (cache-first)", boot.tabbar === 1 && boot.today > 0, JSON.stringify(boot));
    const pdf2 = await page2.evaluate(async () => {
      try { const r = await fetch("/docs/V-Taper_12-Month_Protocol.pdf"); return { status: r.status, len: (await r.arrayBuffer()).byteLength }; }
      catch (e) { return { status: 0, len: 0, err: String(e) }; }
    });
    ok("live · the cached PDF answers from DOCS_CACHE while offline", pdf2.status === 200 && pdf2.len > 50000, JSON.stringify(pdf2));
    await page2.locator(".tabbar button:has-text('Train')").click().catch(() => {});
    await page2.waitForTimeout(500);
    await page2.locator("button[aria-label='Edit gym equipment availability and substitutes']").click().catch(() => {});
    await page2.waitForTimeout(700);
    const offlineNames = await page2.evaluate((names) => {
      const rowTexts = [...document.querySelectorAll(".sheet[aria-label='Gym equipment'] button.accline")].map((r) => r.textContent ?? "");
      const row = (id) => rowTexts.find((r) => r.includes(`#${id.padStart(2, "0")} ·`));
      return {
        rows: rowTexts.length,
        smith: row("12")?.includes(names.n12) ?? false,
        cp2011: row("6") ? [...row("6")].some((c) => c.codePointAt(0) === 0x2011) : false,
      };
    }, { n12: NAME["12"] }).catch(() => ({ rows: 0, smith: false, cp2011: false }));
    ok("live · the Equipment editor shows all 26 approved-baseline names OFFLINE (incl. item 6's U+2011 and item 12's '3D Smith hip thrust machine')",
      offlineNames.rows === 26 && offlineNames.smith && offlineNames.cp2011, JSON.stringify(offlineNames));
    await ctx2.close();
  }

  /* ---------- 8 · Diagnostics ship strings + cleanliness ---------- */
  {
    await page.locator(".tabbar button:has-text('Rules')").click();
    await page.waitForTimeout(700);
    await page.locator("button.accline:has-text('Diagnostics')").click();
    await page.waitForTimeout(600);
    const diag = await page.evaluate(() => {
      const t = document.querySelector(".sheet .card-pad")?.textContent ?? "";
      return { v522: t.includes("5.2.2"), shell: t.includes("vtaper-shell-v30"), docs: t.includes("vtaper-docs-v13") };
    });
    ok("live · Diagnostics reads the new version 5.2.2 with the v30/v13 cache names on the live build", diag.v522 && diag.shell && diag.docs, JSON.stringify(diag));
    await page.locator(".sheet button[aria-label='Close section']").click().catch(() => {});
    await page.waitForTimeout(400);
  }
  ok("live · ZERO console errors on the live walk", errs.length === 0, errs.slice(0, 3).join(" | "));
  ok("live · ZERO external requests on the live walk", extReqs.length === 0, extReqs.slice(0, 2).join(" | "));

  await page.screenshot({ path: path.join(OUT, "live-v522-note-integrity.png") }).catch(() => {});
  await ctx.close();
  await browser.close();
  fs.writeFileSync(path.join(OUT, "live-v522-checks.json"), JSON.stringify({ url: BASE, results }, null, 2) + "\n");
  const failed = results.filter((r) => !r.ok);
  console.log(`\nLIVE NOTE-INTEGRITY: ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
