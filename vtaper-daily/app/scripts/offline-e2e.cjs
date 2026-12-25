
/* v4.8.1 · Job 3.5 — the OFFLINE E2E ACCEPTANCE GATE.
   Fresh context: online visit → warm completion → cold-offline reload →
   full four-tab walkthrough (draft-commit, calibration export, theme toggle,
   warm-up timer) → PDF from DOCS_CACHE → back online (silent update check,
   no duplicate warm). The boot-offline leg repeats in Firefox.
   Every request/response is logged and archived as JSON evidence. */
const ENGINE = process.env.ENGINE === "firefox" ? "firefox" : "chromium";
let PW;
try { PW = require("playwright"); }
catch {
  console.error("This gate needs Playwright: npm i --no-save playwright && npx playwright install chromium firefox");
  process.exit(1);
}
const { [ENGINE]: engine } = PW;
const fs = require("fs");
const path = require("path");

/* Serves the BUILT output (npm run build, then: PORT=4173 node static-server.mjs out). */
const BASE = process.env.BASE_URL || "http://127.0.0.1:4173";
const OUT = process.env.OUT_DIR || process.cwd();
fs.mkdirSync(OUT, { recursive: true });

const ctxBase = () =>
  ENGINE === "chromium"
    ? { name: "iPhone 12", viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
    : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true };

const results = [];
const ok = (name, cond, detail = "") => {
  results.push({ name, ok: !!cond, detail });
  console.log(`  ${cond ? "✓" : "✗ FAIL"}: ${name}${detail ? `  [${detail}]` : ""}`);
};

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const START = todayIso();
const profile = { sex: "male", age: 30, heightCm: 178, weightKg: 90, activity: 1.65, trainingAge: "novice", neckCm: 38, waistCm: 90, goalBfPct: 15 };
const store = { schema: 3, profile, units: "metric", startDate: START, pausedDays: 0, modeSince: null, checks: {}, notes: {}, sets: {}, weekly: { 1: { weight: 90, waist: 90, neck: 38 } }, profileSync: null, lastBackupAt: null, dark: false, installDismissed: true };

(async () => {
  console.log(`OFFLINE E2E GATE — engine: ${ENGINE}`);
  const browser = await engine.launch();
  const context = await browser.newContext({ ...ctxBase() });
  const page = await context.newPage();
  await page.addInitScript((st) => localStorage.setItem("vtaper_v3", JSON.stringify(st)), store);

  /* request recorder — the evidence */
  const log = [];
  const classify = (url) => {
    const u = new URL(url);
    if (u.origin !== new URL(BASE).origin) return "external";
    if (u.pathname.startsWith("/docs/")) return "same-origin:docs";
    if (u.pathname.startsWith("/_next/static/") || u.pathname.startsWith("/icons/")) return "same-origin:asset";
    if (u.pathname === "/") return "same-origin:shell";
    return "same-origin:misc";
  };
  page.on("request", (r) => log.push({ phase: "request", url: r.url(), cls: classify(r.url()), ts: Date.now() }));
  page.on("response", (r) => log.push({ phase: "response", url: r.url(), status: r.status(), fromCache: safe(() => r.fromCache()), fromServiceWorker: safe(() => r.fromServiceWorker()), cls: classify(r.url()), ts: Date.now() }));
  page.on("requestfailed", (r) => log.push({ phase: "failed", url: r.url(), err: r.failure()?.errorText, cls: classify(r.url()), ts: Date.now() }));
  function safe(fn) { try { return fn(); } catch { return null; } }
  page.on("pageerror", (e) => log.push({ phase: "pageerror", error: String(e), ts: Date.now() }));

  console.log("\n[1] online first visit — SW install + precache + background warm");
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForTimeout(1000);
  ok("the app boots online (Today visible)", await page.locator(".tabbar").count() === 1);
  // wait for the warm to complete (flag via WARM_QUERY) — v5.0.2: the loop
  // must keep polling until complete===true (the old condition exited on the
  // first non-null response even when the warm was still running)
  let warm = null;
  for (let i = 0; i < 60 && !(warm && warm.complete === true); i++) {
    warm = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      const worker = navigator.serviceWorker.controller ?? reg?.active;
      if (!worker) return null;
      return await new Promise((res) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => res(e.data);
        worker.postMessage({ type: "WARM_QUERY" }, [ch.port2]);
        setTimeout(() => res(null), 1000);
      });
    }).catch(() => null);
    if (!(warm && warm.complete === true)) await page.waitForTimeout(600);
  }
  ok("the background warm completes (PDF + launch images + flag)", !!warm && warm.complete === true, JSON.stringify(warm ? { complete: warm.complete } : null));
  const resAll = Object.values(warm?.resources ?? {});
  ok("warm-set resources are ALL cached (14 launch images + PDF)", resAll.length === 15 && resAll.every(Boolean), `${resAll.filter(Boolean).length}/${resAll.length}`);

  console.log("\n[2] Diagnostics reports all four groups cached");
  await page.locator(".tabbar button:has-text('Rules')").click();
  await page.locator(".accline:has-text('Diagnostics')").click();
  await page.waitForSelector(".sheet");
  await page.waitForTimeout(900); // v5.0.2: the readiness row reads CacheStorage asynchronously after mount — let it land before reading the text
  const diagText = await page.locator(".sheet").textContent();
  ok("shell group reports cached ✓", /shell \d+ cached ✓/.test(diagText), (diagText.match(/shell \d+ cached/) || [""])[0]);
  ok("assets group reports cached", /assets \d+ cached/.test(diagText), (diagText.match(/assets \d+ cached/) || [""])[0]);
  ok("docs group reports PDF ✓", diagText.includes("PDF ✓"));
  ok("launch images 14/14", /launch images 14\/14/.test(diagText), (diagText.match(/launch images \d+\/14/) || [""])[0]);
  await page.locator(".sheet button[aria-label='Close section']").click();

  console.log("\n[3] COLD reload offline — zero successful network responses, zero uncaught errors");
  const beforeCount = log.length;
  await context.setOffline(true);
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForTimeout(1200);
  ok("boots to the Today tab offline", (await page.locator(".tabbar").count()) === 1 && (await page.locator("main .card").count()) > 0);
  const offlineLog = log.slice(beforeCount);
  const networkOk = offlineLog.filter((e) => e.phase === "response" && e.status < 400 && !e.fromCache && !e.fromServiceWorker);
  ok("ZERO successful NETWORK responses during the offline cold boot", networkOk.length === 0, networkOk.map((e) => `${e.status} ${e.url}`).join("; "));
  const pageErrors = offlineLog.filter((e) => e.phase === "pageerror");
  ok("ZERO uncaught page errors during the offline boot", pageErrors.length === 0, pageErrors.map((e) => e.error).join("; "));
  const externalAttempts = offlineLog.filter((e) => e.cls === "external");
  ok("ZERO external requests attempted", externalAttempts.length === 0);

  console.log("\n[4] four-tab walkthrough offline");
  await page.locator(".tabbar button:has-text('Train')").click(); await page.waitForTimeout(300);
  ok("Train renders offline", (await page.locator(".days").count()) === 1);
  // warm-up timer start + pause inside the sheet
  await page.locator("button", { hasText: /warm-up/i }).first().click();
  await page.waitForTimeout(400);
  const startBtn = page.locator("button", { hasText: /▶ Start/ }).first();
  await startBtn.click();
  await page.waitForTimeout(1600);
  const clock1 = await page.locator(".wu-clock").first().textContent().catch(() => "");
  ok("warm-up timer counts offline (< started value)", /\d:\d\d/.test(clock1 || "") && clock1 !== "2:00", clock1);
  await page.locator("button", { hasText: "Pause" }).first().click();
  await page.waitForTimeout(900);
  const clock2 = await page.locator(".wu-clock").first().textContent().catch(() => "");
  ok("paused timer HOLDS (no drift)", clock2 === clock1, `${clock1} → ${clock2}`);
  await page.locator(".sheet button", { hasText: /back to session/i }).last().click().catch(() => {});
  // commit a weekly draft offline — the engine reads it
  await page.locator(".tabbar button:has-text('Log')").click();
  await page.waitForSelector(".grid2 input");
  const kcalToday = await page.locator(".kcal").first().textContent().catch(() => "");
  await page.locator(".grid2 .field").filter({ hasText: "Avg weight" }).locator("input").fill("88.5");
  await page.locator("button:has-text('Save week')").click();
  await page.waitForTimeout(400);
  const storedW = await page.evaluate(() => JSON.parse(localStorage.getItem("vtaper_v3")).weekly["2"]?.weight ?? JSON.parse(localStorage.getItem("vtaper_v3")).weekly["1"]?.weight);
  ok("weekly draft commits offline (weight stored)", storedW === 88.5, String(storedW));
  await page.locator(".tabbar button:has-text('Today')").click();
  await page.waitForTimeout(500);
  const usesWeight = await page.evaluate(() => {
    const t = document.body.textContent || "";
    return t.includes("88.5");
  });
  ok("the engine reads the committed weight (Today renders 88.5 kg)", usesWeight, `before: ${kcalToday}`);
  // calibration export offline (blob downloads work offline)
  await page.locator(".tabbar button:has-text('Log')").click();
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 9000 }),
    page.locator("button:has-text('Calibration export (JSON)')").click(),
  ]);
  const dl = path.join(OUT, `offline-calibration-export-${ENGINE}.json`);
  await download.saveAs(dl);
  const payload = JSON.parse(fs.readFileSync(dl, "utf8"));
  ok("calibration export downloads OFFLINE (blob)", payload.format === "vtaper-calibration" && payload.version === "5.2.2");
  // PDF opens from DOCS_CACHE offline
  const pdfResp = await page.evaluate(async () => {
    const r = await fetch("/docs/V-Taper_12-Month_Protocol.pdf");
    return { status: r.status, len: (await r.arrayBuffer()).byteLength, type: r.headers.get("content-type") };
  });
  ok("the protocol PDF serves OFFLINE from DOCS_CACHE (the regenerated v5.2.2-edition body — 91,425 bytes)",
    pdfResp.status === 200 && pdfResp.len === 91425 && /pdf/i.test(pdfResp.type),
    JSON.stringify({ status: pdfResp.status, bytes: pdfResp.len, type: pdfResp.type }));
  // theme toggle offline
  await page.locator(".iconbtn[aria-label='Invert theme']").click();
  await page.waitForTimeout(300);
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  ok("theme toggles offline (dark)", theme === "dark", theme);
  await page.locator(".tabbar button:has-text('Rules')").click(); await page.waitForTimeout(300);
  ok("Rules renders offline", (await page.locator(".accline").count()) > 5);
  // citation click offline must NOT mutate store/toast/SW state
  const storeBefore = await page.evaluate(() => localStorage.getItem("vtaper_v3"));
  await page.locator(".accline:has-text('Evidence anchors')").click();
  await page.waitForTimeout(300);
  const [popup] = await Promise.all([
    page.waitForEvent("popup", { timeout: 4000 }).then((p) => p).catch(() => null),
    page.locator(".sheet a[href^='http']").first().click(),
  ]);
  await page.waitForTimeout(700);
  const storeAfter = await page.evaluate(() => localStorage.getItem("vtaper_v3"));
  const toastCount = await page.locator(".toast").count();
  ok("citation click while offline: no store mutation, no toast, no app-state change", storeBefore === storeAfter && toastCount === 0, `popup=${popup ? "opened(offline-error page)" : "blocked"}`);
  if (popup) {
    const navState = await popup.evaluate(() => document.readyState).catch(() => "failed");
    log.push({ phase: "citation-offline", url: "external popup", navState, ts: Date.now() });
  }

  console.log("\n[5] back online — update check SILENT, no duplicate warm");
  const beforeBack = log.length;
  await context.setOffline(false);
  await page.waitForTimeout(2500);
  const afterBack = log.slice(beforeBack);
  const toasts = await page.locator(".toast").count();
  ok("no toast after going back online (no real update exists)", toasts === 0);
  const updateToast = afterBack.filter((e) => false); // toast assertion covers it
  // WARM_NOW is idempotent: already-complete
  const warmAgain = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const worker = navigator.serviceWorker.controller ?? reg?.active;
    return await new Promise((res) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = (e) => res(e.data);
      worker.postMessage({ type: "WARM_NOW" }, [ch.port2]);
      setTimeout(() => res(null), 3000);
    });
  });
  ok("no duplicate warm run fires (WARM_NOW → already-complete)", warmAgain && warmAgain.skipped === "already-complete", JSON.stringify(warmAgain?.skipped));

  fs.writeFileSync(path.join(OUT, `offline-e2e-requests-${ENGINE}.json`), JSON.stringify({ engine: ENGINE, requests: log }, null, 1));
  ok("request log archived", fs.existsSync(path.join(OUT, `offline-e2e-requests-${ENGINE}.json`)));

  await browser.close();
  const pass = results.filter((r) => r.ok).length;
  fs.writeFileSync(path.join(OUT, `offline-e2e-results-${ENGINE}.json`), JSON.stringify({ engine: ENGINE, pass, fail: results.length - pass, results }, null, 1));
  console.log(`\nOFFLINE E2E GATE [${ENGINE}]: ${pass}/${results.length} green, ${results.length - pass} failed`);
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
