
/* ============================================================
   V-Taper Daily — service worker v4 (DROP-IN REPLACEMENT for public/sw.js)
   v4.8.1 · Job 3 — complete offline operability for the app's own bytes.
   Inherits the v3 shell behavior verbatim:
     - App shell CACHE-FIRST + background revalidate (stale-while-revalidate):
       the app opens instantly on ANY network state; no fetch blocks boot.
     - Navigation preload; only res.ok responses cached/returned — host error
       pages can never hijack the app.
     - Install precache EXCLUDES the 68 KB PDF (atomic addAll could fail the
       whole install on a flaky host — the lesson stays in this header).
     - Hashed build assets live in a version-independent cache so an old shell
       can still find its old assets after an update.
   New in v4 — the OFFLINE WARM SET (Job 3.2):
     After the first successful online boot the worker warms, in the
     background, the resources a fully-offline device needs: the protocol
     PDF (DOCS_CACHE) and every launch image (ASSET_CACHE). Per-resource
     fetch + cache.put with timeout and retry — NEVER addAll for the warm set
     (atomic-failure lesson); never blocks boot or navigation; idempotent
     (per-resource skip-if-cached + a completion flag in SHELL_CACHE); the
     Diagnostics screen reports the ACTUAL cache contents, and a "Make fully
     offline-ready" button can trigger the warm on demand.
   Boundary: external citation URLs are NEVER fetched, mirrored or warmed —
   they are live-web anchors only (licence + staleness). Zero cross-origin
   traffic during any offline scenario is asserted by the E2E gate.
   ============================================================ */

const SHELL_CACHE = "vtaper-shell-v30";  // v5.2.2 — the shell bytes change this pass (the planner-derived equipment notes render + the computed classifications + the empty no-example substitute input) → bump per the decision rule: returning users must not keep the v5.2.1 notes shell forever
const ASSET_CACHE = "vtaper-assets-v1";  // semantics unchanged (immutable hashed assets + icons); warm adds the same class of same-origin images → name kept
const DOCS_CACHE  = "vtaper-docs-v13";    // v5.2.2 — the PDF bytes CHANGE this pass (the re-derived appendix "Use in this plan" column + the v5.2.2 addendum section + version strings) → bump per the decision rule: returning users must not keep the v5.2.1 document forever
const KEEP = [SHELL_CACHE, ASSET_CACHE, DOCS_CACHE];

const SHELL_PRECACHE = [
  "/",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png",
];

/* The warm set: everything the app serves itself that a cold-offline launch
   touches. The PDF is otherwise lazy-cached (only on first open); iOS splash
   images + apple-touch-icon otherwise cache only on first use. */
const WARM_DOCS = [
  "/docs/V-Taper_12-Month_Protocol.pdf",
];
const WARM_ASSETS = [
  "/icons/apple-touch-icon.png",
  "/icons/splash-1125x2436.png",
  "/icons/splash-1170x2532.png",
  "/icons/splash-1179x2556.png",
  "/icons/splash-1206x2622.png",
  "/icons/splash-1242x2688.png",
  "/icons/splash-1284x2778.png",
  "/icons/splash-1290x2778.png",
  "/icons/splash-1290x2796.png",
  "/icons/splash-1320x2868.png",
  "/icons/splash-1488x2266.png",
  "/icons/splash-1640x2360.png",
  "/icons/splash-1668x2388.png",
  "/icons/splash-2048x2732.png",
];
const WARM_LIST = [...WARM_DOCS, ...WARM_ASSETS];
const WARM_FLAG = "/.offline-warm"; // synthetic marker response in SHELL_CACHE — never requested as a URL

const FIRST_VISIT_TIMEOUT_MS = 4000; // only used when there is NO cached shell yet
const WARM_FETCH_TIMEOUT_MS = 12000; // per resource, per attempt
const WARM_ATTEMPTS = 2;              // one retry — flaky first attempt never blocks the set

/* The page asks us to activate immediately when the user taps "Refresh". */
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") self.skipWaiting();
  if (data.type === "WARM_NOW") {
    // on-demand warm (Diagnostics button). Reply per-resource results on the
    // MessageChannel port the page provided.
    const port = event.ports && event.ports[0];
    runWarm()
      .then((r) => { if (port) port.postMessage({ type: "WARM_RESULT", ...r }); })
      .catch(() => { if (port) port.postMessage({ type: "WARM_RESULT", skipped: "error" }); });
  }
  if (data.type === "WARM_QUERY") {
    // status query — reports the ACTUAL cache contents (truth, not hope)
    const port = event.ports && event.ports[0];
    warmStatus()
      .then((s) => { if (port) port.postMessage({ type: "WARM_STATUS", ...s }); })
      .catch(() => { if (port) port.postMessage({ type: "WARM_STATUS", error: true }); });
  }
});

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL_PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Start the navigation request while the SW is still booting (used for background refresh).
      if (self.registration.navigationPreload) {
        try { await self.registration.navigationPreload.enable(); } catch {}
      }
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k)));
      await self.clients.claim();
      // v4.8.1 · Job 3.2 — the background warm after the first successful
      // online boot. NOT awaited (never blocks activation or navigation);
      // failures leave the flag unset so the next boot retries. Offline at
      // activate → fetches fail → nothing marked, nothing surfaced.
      runWarm().catch(() => {});
    })()
  );
});

/* ---- the warm implementation (Job 3.2) ---- */

async function warmOne(url, cacheName) {
  const cache = await caches.open(cacheName);
  const existing = await cache.match(url);
  if (existing) return "cached";
  for (let attempt = 0; attempt < WARM_ATTEMPTS; attempt++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), WARM_FETCH_TIMEOUT_MS);
      const res = await fetch(url, { signal: ctrl.signal, cache: "reload" });
      clearTimeout(timer);
      if (res && res.ok) {
        await cache.put(url, res); // per-resource put — NEVER addAll for the warm set
        return "fetched";
      }
    } catch {
      /* timeout or network failure — retry once, then report failure */
    }
  }
  return "failed";
}

let warming = false;
async function runWarm() {
  const shell = await caches.open(SHELL_CACHE);
  if (await shell.match(WARM_FLAG)) return { skipped: "already-complete", results: await perResourceStatus() };
  if (warming) return { skipped: "already-running", results: null };
  warming = true;
  const results = {};
  for (const url of WARM_DOCS) results[url] = await warmOne(url, DOCS_CACHE);
  for (const url of WARM_ASSETS) results[url] = await warmOne(url, ASSET_CACHE);
  const failed = Object.values(results).filter((r) => r === "failed").length;
  if (failed === 0) {
    await shell.put(WARM_FLAG, new Response("1", { headers: { "Content-Type": "text/plain" } }));
  }
  warming = false;
  return { skipped: null, failed, warmed: Object.keys(results).length - failed, results };
}

async function perResourceStatus() {
  const docs = await caches.open(DOCS_CACHE);
  const assets = await caches.open(ASSET_CACHE);
  const status = {};
  for (const url of WARM_LIST) {
    const c = url.startsWith("/docs/") ? docs : assets;
    status[url] = !!(await c.match(url));
  }
  return status;
}

async function warmStatus() {
  const shell = await caches.open(SHELL_CACHE);
  return {
    complete: !!(await shell.match(WARM_FLAG)),
    resources: await perResourceStatus(),
  };
}

/* Fetch a fresh copy of the app shell; cache ONLY healthy responses. */
async function refreshShell(event) {
  const res = (await event.preloadResponse) || (await fetch(event.request));
  if (res && res.ok) {
    const c = await caches.open(SHELL_CACHE);
    await c.put("/", res.clone());
  }
  return res;
}

/* Navigations: instant cached shell + background refresh (SWR).
   First-ever visit (no cache): race the network against a short timeout. */
async function handleNavigation(event) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match("/");

  if (cached) {
    event.waitUntil(refreshShell(event).catch(() => {})); // update for NEXT launch; silent offline
    return cached;                                        // boot NOW, whatever the network is doing
  }

  try {
    const res = await Promise.race([
      refreshShell(event),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), FIRST_VISIT_TIMEOUT_MS)),
    ]);
    if (res && res.ok) return res;
    throw new Error("bad response");
  } catch {
    return new Response(
      "V-Taper Daily could not load yet. Connect to the internet once, open the app, " +
        "then it works offline forever.",
      { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }
}

/* Cache-first for immutable, content-hashed assets and icons. */
async function cacheFirst(event, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const res = await fetch(event.request);
  if (res && res.ok) cache.put(event.request, res.clone());
  return res;
}

/* Stale-while-revalidate for everything else same-origin (manifest, misc). */
async function swr(event) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(event.request);
  const network = fetch(event.request)
    .then((res) => {
      if (res && res.ok) cache.put(event.request, res.clone());
      return res;
    })
    .catch(() => null);
  if (hit) {
    event.waitUntil(network);
    return hit;
  }
  return (await network) || new Response("Offline", { status: 503 });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // the app makes no cross-origin calls — keep it that way

  /* v5.0.2 · Job 2 — ROUTE ORDER IS THE CONTRACT. A PDF opened in a new tab
     (target=_blank) is a NAVIGATION (request.mode === "navigate"); when the
     navigate branch was evaluated FIRST it answered the /docs/*.pdf request
     with the cached app shell — one click showed the SHELL, not the PDF
     (instrumented: d2-sw-request-log.json — contentType text/html for the
     PDF URL, while the PDF sat in DOCS_CACHE). Documents and any path
     carrying a non-HTML file extension are therefore routed BEFORE the
     navigation branch; handleNavigation only answers app-shell navigations
     (root or extensionless app routes). 503-first-visit, SWR shell, warm
     set, SKIP_WAITING and the cross-origin ignore are untouched. */

  /* 1 — documents: cache-first whatever the request mode (a new tab IS a
     navigation; this branch must win the race against the navigate branch). */
  if (url.pathname.startsWith("/docs/")) {
    event.respondWith(cacheFirst(event, DOCS_CACHE)); // PDF cached on first open, and by the warm set
    return;
  }

  /* 2 — hashed build assets + icons: cache-first (mode-independent). */
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(cacheFirst(event, ASSET_CACHE));
    return;
  }

  /* 3 — app-shell navigations ONLY: root or extensionless app routes.
     A navigate-mode request to any other pathname (a file extension the
     shell does not own) falls through to swr — NEVER answered with the
     app shell (that misdirection was the defect). */
  if (req.mode === "navigate" && (url.pathname === "/" || !/\.[A-Za-z0-9]+$/.test(url.pathname))) {
    event.respondWith(handleNavigation(event));
    return;
  }

  /* 4 — everything else same-origin (manifest, misc): stale-while-revalidate. */
  event.respondWith(swr(event));
});
