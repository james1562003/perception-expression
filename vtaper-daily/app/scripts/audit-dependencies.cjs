
/* v4.8.1 · Job 3.1 — DEPENDENCY AUDIT, measured not assumed.
   Five instrumented scenarios (every network request logged + classified):
     (a) cold first visit online
     (b) cold reboot offline after one online visit
     (c) full four-tab walkthrough offline (draft-commit, calibration export,
         theme toggle, warm-up timer)
     (d) protocol PDF opened offline via Rules → Source
     (e) installed/standalone-emulated launch offline
   Plus the static grep audit of source AND built chunks for fetch(,
   XMLHttpRequest, http(s)://, protocol-relative URLs, @import, url(, and
   link rel=preconnect|dns-prefetch|prefetch. Output: a classification table
   (JSON + markdown) for the report. */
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
const APP = path.resolve(__dirname, "..");
const OUT = process.env.OUT_DIR || process.cwd();
fs.mkdirSync(OUT, { recursive: true });

const ctxBase = () =>
  ENGINE === "chromium"
    ? { name: "iPhone 12", viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
    : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true };

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const profile = { sex: "male", age: 30, heightCm: 178, weightKg: 90, activity: 1.65, trainingAge: "novice", neckCm: 38, waistCm: 90, goalBfPct: 15 };
const store = { schema: 3, profile, units: "metric", startDate: todayIso(), pausedDays: 0, modeSince: null, checks: {}, notes: {}, sets: {}, weekly: { 1: { weight: 90, waist: 90, neck: 38 } }, profileSync: null, lastBackupAt: null, dark: false, installDismissed: true };

const classify = (url) => {
  const u = new URL(url);
  const origin = new URL(BASE).origin;
  if (u.origin !== origin) return { cls: "external", note: "cross-origin request" };
  if (u.pathname.startsWith("/docs/")) return { cls: "same-origin:docs", note: "protocol PDF (required-for-operation once warmed)" };
  if (u.pathname.startsWith("/icons/splash-") || u.pathname === "/icons/apple-touch-icon.png")
    return { cls: "same-origin:optional", note: "launch image / apple-touch-icon (warmed for offline install)" };
  if (u.pathname.startsWith("/_next/static/") || u.pathname.startsWith("/icons/")) return { cls: "same-origin:required", note: "hashed build asset / icon" };
  if (u.pathname === "/" || u.pathname === "/manifest.webmanifest" || u.pathname === "/sw.js") return { cls: "same-origin:required", note: "app shell / manifest / worker" };
  return { cls: "same-origin:required", note: "same-origin app byte" };
};

async function record(page, bucket, label) {
  const entries = [];
  page.on("request", (r) => entries.push({ phase: "request", url: r.url(), ...classify(r.url()) }));
  page.on("response", (r) => { try { entries.push({ phase: "response", url: r.url(), status: r.status(), fromCache: r.fromCache(), fromServiceWorker: r.fromServiceWorker(), ...classify(r.url()) }); } catch {} });
  page.on("requestfailed", (r) => entries.push({ phase: "failed", url: r.url(), error: r.failure()?.errorText, ...classify(r.url()) }));
  bucket.push({ scenario: label, entries });
}

(async () => {
  console.log(`DEPENDENCY AUDIT — engine: ${ENGINE}`);
  const browser = await engine.launch();
  const context = await browser.newContext({ ...ctxBase() });
  const page = await context.newPage();
  await page.addInitScript((st) => localStorage.setItem("vtaper_v3", JSON.stringify(st)), store);
  const audit = [];

  /* (a) cold first visit online */
  await record(page, audit, "(a) cold first visit online");
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForTimeout(4000); // install + precache + warm (network window)
  const a = audit[0].entries;
  const aExternal = a.filter((e) => e.cls === "external");
  console.log(`  (a) online first visit: ${a.length} requests, ${aExternal.length} external → ${aExternal.map((e) => e.url).join(", ") || "NONE"}`);

  /* (b) cold reboot offline after one online visit */
  const bRec = [];
  await record(page, bRec, "(b) cold reboot offline");
  await context.setOffline(true);
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForTimeout(1200);
  const b = bRec[0].entries;
  const bOkNet = b.filter((e) => e.phase === "response" && e.status < 400 && !e.fromCache && !e.fromServiceWorker);
  console.log(`  (b) offline cold reboot: ${b.length} request events, successful NETWORK responses: ${bOkNet.length}; external attempted: ${b.filter((e) => e.cls === "external").length}`);
  audit.push(...bRec);

  /* (c) four-tab walkthrough offline */
  const cRec = [];
  await record(page, cRec, "(c) offline four-tab walkthrough");
  await page.locator(".tabbar button:has-text('Train')").click(); await page.waitForTimeout(250);
  await page.locator("button", { hasText: /warm-up/i }).first().click(); await page.waitForTimeout(300);
  await page.locator("button", { hasText: /▶ Start/ }).first().click(); await page.waitForTimeout(500);
  await page.locator("button", { hasText: "Pause" }).first().click().catch(() => {});
  await page.locator(".sheet button", { hasText: /back to session/i }).last().click().catch(() => {});
  await page.locator(".tabbar button:has-text('Log')").click(); await page.waitForSelector(".grid2 input");
  await page.locator(".grid2 .field").filter({ hasText: "Avg weight" }).locator("input").fill("89.9");
  await page.locator("button:has-text('Save week')").click(); await page.waitForTimeout(300);
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 8000 }),
    page.locator("button:has-text('Calibration export (JSON)')").click(),
  ]);
  await dl.saveAs(path.join(OUT, `audit-calibration-offline-${ENGINE}.json`));
  await page.locator(".tabbar button:has-text('Today')").click(); await page.waitForTimeout(250);
  await page.locator(".iconbtn[aria-label='Invert theme']").click(); await page.waitForTimeout(250);
  await page.locator(".tabbar button:has-text('Rules')").click(); await page.waitForTimeout(250);
  const c = cRec[0].entries;
  console.log(`  (c) offline walkthrough: ${c.length} request events; successful network: ${c.filter((e) => e.phase === "response" && e.status < 400 && !e.fromCache && !e.fromServiceWorker).length}; external: ${c.filter((e) => e.cls === "external").length}`);
  audit.push(...cRec);

  /* (d) protocol PDF via Rules → Source, offline */
  const dRec = [];
  await record(page, dRec, "(d) PDF via Rules→Source offline");
  await page.locator(".accline:has-text('Source')").click(); await page.waitForTimeout(300);
  const pdfUrl = await page.locator(".sheet a.filelink").first().getAttribute("href");
  const pdfResp = await page.evaluate(async (u) => { const r = await fetch(u); return { status: r.status, bytes: (await r.arrayBuffer()).byteLength }; }, pdfUrl);
  console.log(`  (d) PDF offline: status ${pdfResp.status}, ${pdfResp.bytes} bytes, via ${pdfUrl}`);
  const d = dRec[0].entries;
  console.log(`      external requests during PDF open: ${d.filter((e) => e.cls === "external").length}`);
  audit.push(...dRec);

  /* (e) standalone-emulated launch offline */
  const eRec = [];
  await record(page, eRec, "(e) standalone-emulated offline launch");
  await context.setOffline(false); // flip online momentarily is NOT wanted: stay offline
  await context.setOffline(true);
  // emulate display-mode: standalone by overriding matchMedia before the next load
  await page.addInitScript(() => {
    const orig = window.matchMedia.bind(window);
    window.matchMedia = (q) => {
      const m = orig(q);
      if (typeof q === "string" && q.includes("display-mode")) return { ...m, matches: q.includes("standalone") ? true : false };
      return m;
    };
  });
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForTimeout(1000);
  const standalone = await page.evaluate(() => window.matchMedia("(display-mode: standalone)").matches).catch(() => null);
  const bars = await page.locator(".iconbtn[aria-label='Full screen']").count() + await page.locator(".iconbtn[aria-label='Exit full screen']").count();
  const e = eRec[0].entries;
  console.log(`  (e) offline standalone-emulated launch: display-mode standalone=${standalone}, fullscreen toggle hidden=${bars === 0}, requests ${e.length}, external ${e.filter((x) => x.cls === "external").length}`);
  audit.push(...eRec);

  await browser.close();

  /* ---- static grep audit of source AND built chunks ---- */
  const statics = [];
  const patterns = [
    { re: /fetch\(/g, label: "fetch(" },
    { re: /XMLHttpRequest/g, label: "XMLHttpRequest" },
    { re: /@import/g, label: "@import" },
    { re: /url\(/g, label: "url(" },
    { re: /rel=["'](preconnect|dns-prefetch|prefetch)["']/g, label: "link rel=preconnect|dns-prefetch|prefetch" },
    { re: /(["'(])\/\/[a-z0-9.-]+\//gi, label: "protocol-relative URL" },
    { re: /https?:\/\/[a-z0-9.-]+[a-z0-9/.-]*/gi, label: "absolute http(s) URL" },
  ];
  const walk = (dir, filter, rel) => {
    const out = [];
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) out.push(...walk(p, filter, rel));
      else if (filter(p)) out.push(p);
    }
    return out;
  };
  const srcFiles = [
    ...walk(path.join(APP, "src"), (p) => /\.(ts|tsx|css)$/.test(p)),
    path.join(APP, "public/sw.js"),
    path.join(APP, "static-server.mjs"),
  ];
  const builtFiles = walk(path.join(APP, "out"), (p) => /\.(js|css|html|webmanifest)$/.test(p) && !p.includes("dumpinfo"));
  for (const file of [...srcFiles, ...builtFiles]) {
    const text = fs.readFileSync(file, "utf8");
    const isBuilt = file.includes("/out/");
    const rel = file.slice(APP.length + (isBuilt ? 4 : 0));
    for (const { re, label } of patterns) {
      re.lastIndex = 0;
      let m;
      const hits = [];
      while ((m = re.exec(text)) !== null) hits.push(m[0]);
      if (!hits.length) continue;
      const urls = label.includes("URL") ? [...new Set(hits)] : [];
      const externalUrls = urls.filter((u) => !u.startsWith("//127.0.0.1") && !u.includes("127.0.0.1"));
      if (label === "fetch(") {
        // fetch( in sw.js is the service worker's own cache management; in
        // static-server it is the dev server; in app source it would be a defect
        const disposition = file.endsWith("sw.js") ? "sw.js cache management (permitted)"
          : file.endsWith("static-server.mjs") ? "dev server (not shipped)"
          : "APP SOURCE — defect";
        statics.push({ file: rel, pattern: label, count: hits.length, disposition });
      } else if (label === "XMLHttpRequest") {
        statics.push({ file: rel, pattern: label, count: hits.length, disposition: hits.length ? "defect" : "none" });
      } else if (label === "@import" || label === "url(") {
        statics.push({ file: rel, pattern: label, count: hits.length, disposition: "CSS url()/@import (must be none in built CSS)" });
      } else if (label.startsWith("link rel=")) {
        statics.push({ file: rel, pattern: label, count: hits.length, disposition: "preconnect/prefetch link (must be none)" });
      } else {
        // URLs: classify each
        for (const u of new Set(hits)) {
          const isAnchorContext = /Rules\.tsx|chunk/.test(rel) && true; // further disposition by inspection below
          statics.push({ file: rel, pattern: label, url: u, disposition: "external URL string — see report table" });
        }
      }
    }
  }
  fs.writeFileSync(path.join(OUT, `dependency-audit-static-${ENGINE}.json`), JSON.stringify({ engine: ENGINE, statics }, null, 1));
  fs.writeFileSync(path.join(OUT, `dependency-audit-requests-${ENGINE}.json`), JSON.stringify({ engine: ENGINE, scenarios: audit }, null, 1));

  /* summary print */
  const external = audit.flatMap((s) => s.entries).filter((e) => e.cls === "external");
  console.log(`\nSTATIC AUDIT: ${statics.length} pattern-hits recorded (${srcFiles.length} source files, ${builtFiles.length} built files)`);
  const urlHits = statics.filter((s) => s.url);
  console.log(`URL strings found: ${urlHits.length} — unique external hosts:`);
  const hosts = {};
  for (const s of urlHits) { try { const h = new URL(s.url.replace(/^(["'(])/, "")).host; hosts[h] = hosts[h] || []; hosts[h].push(s.file.split("/").pop()); } catch {} }
  for (const [h, files] of Object.entries(hosts)) console.log(`  ${h} ← ${[...new Set(files)].join(", ")}`);
  console.log(`\nDYNAMIC AUDIT: external requests across all 5 scenarios: ${external.length}`);
  fs.writeFileSync(path.join(OUT, `dependency-audit-summary-${ENGINE}.json`), JSON.stringify({
    engine: ENGINE,
    scenarios: audit.map((s) => ({ scenario: s.scenario, count: s.entries.length, external: s.entries.filter((e) => e.cls === "external").length })),
    externalHosts: Object.keys(hosts),
  }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
