
"use client";

import { useEffect, useState } from "react";
import { useStore, exportJson } from "@/lib/store";
import ScienceDisclosure from "./ScienceSheet"; // v5.0.2 pre-publish · Job 2 — progressive disclosure

/* Production-grade operational transparency: is the app cached? is storage
   persistent? how much space is left? when was the last backup? This is the
   screen that answers "why did it freeze?" without a server or analytics. */

export const APP_VERSION = "5.2.2";

/* v5.0.1 decisions: SHELL_CACHE v22→v23 (sw.js + shell chunks change — the
   growth-edition copy reconciliation touches Rules/warm-up/progression text
   and version strings); DOCS_CACHE v6→v7 (the PDF bytes change — the front
   matter's overcoming-isometrics sentence is fixed, the addendum gains the
   v5.0.1 section, the header now reads v5.0.1; the v13 rule: returning users
   must not keep the pre-fix document forever); ASSET_CACHE kept v1
   (icons/splashes unchanged). v5.0.0's decisions (SHELL v21→v22, DOCS
   v5→v6) stated in v18 §Job 4. v5.0.2 pre-publish: SHELL v24→v25, DOCS v7→v8. v5.1.0 decisions: SHELL
   v25→v26 (the Train tab gains the equipment editor + substituted display
   names) and DOCS v8→v9 (the PDF bytes change — the v5.1 addendum section).
   v5.1.1 decisions: SHELL v26→v27 (the shell bytes change — the temporal
   reactivity hook + the Today/Train/Log/App/Warmup re-wiring) and DOCS
   v9→v10 (the PDF bytes change — the v5.1.1 addendum section). v5.2.0
   decisions: SHELL v27→v28 (the shell bytes change — the brand-agnostic
   equipment lexicon + the alternative chips + the display-map render
   layer) and DOCS v10→v11 (the PDF bytes change — the v5.2.0 brand-agnostic
   lexicon addendum section). */
const SHELL_CACHE = "vtaper-shell-v30";
const ASSET_CACHE = "vtaper-assets-v1";
const DOCS_CACHE = "vtaper-docs-v13";
const DOCS_PDF = "/docs/V-Taper_12-Month_Protocol.pdf";
const LAUNCH_IMAGES = [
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

type OfflineReadiness = {
  shell: number | null;        // real shell files cached (excl. the warm flag)
  assets: number | null;       // hashed chunks + icons (excl. launch images)
  docs: number;                // 1 when the protocol PDF is cached, else 0
  launch: number;              // launch images cached, of 14
};

type Diag = {
  online: boolean;
  sw: "unsupported" | "registered" | "controlling" | "none";
  caches: string[];
  persisted: boolean | null;
  usage: number | null;
  quota: number | null;
  lastBackupAt: string | null;
  displayMode: "browser" | "standalone" | "fullscreen" | "minimal-ui";
  fsApi: boolean;
  readiness: OfflineReadiness;
};

const mb = (n: number | null) => (n == null ? "—" : `${(n / 1024 / 1024).toFixed(1)} MB`);

export default function Diagnostics() {
  const { store, set, replace } = useStore();
  const [d, setD] = useState<Diag>({
    online: true,
    sw: "none",
    caches: [],
    persisted: null,
    usage: null,
    quota: null,
    lastBackupAt: null,
    displayMode: "browser",
    fsApi: false,
    readiness: { shell: null, assets: null, docs: 0, launch: 0 },
  });
  const [msg, setMsg] = useState("");

  /* v4.8.1 · Job 3.3 — reads the ACTUAL CacheStorage contents: shell files,
   hashed assets, the PDF, launch images. Reports truth, not hope. */
  const readOfflineReadiness = async (): Promise<OfflineReadiness> => {
    try {
      if (!("caches" in window)) return { shell: null, assets: null, docs: 0, launch: 0 };
      const shellKeys = await (await window.caches.open(SHELL_CACHE)).keys();
      const assetKeys = await (await window.caches.open(ASSET_CACHE)).keys();
      const docsKeys = await (await window.caches.open(DOCS_CACHE)).keys();
      const assetUrls = assetKeys.map((r) => new URL(r.url).pathname);
      const launch = LAUNCH_IMAGES.filter((u) => assetUrls.includes(u)).length;
      return {
        shell: shellKeys.map((r) => new URL(r.url).pathname).filter((u) => u !== "/.offline-warm").length,
        assets: assetUrls.filter((u) => !LAUNCH_IMAGES.includes(u)).length,
        docs: docsKeys.map((r) => new URL(r.url).pathname).includes(DOCS_PDF) ? 1 : 0,
        launch,
      };
    } catch {
      return { shell: null, assets: null, docs: 0, launch: 0 };
    }
  };

  const refresh = async () => {
    let sw: Diag["sw"] = "unsupported";
    let cacheNames: string[] = [];
    let persisted: boolean | null = null;
    let usage: number | null = null;
    let quota: number | null = null;
    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        sw = navigator.serviceWorker.controller ? "controlling" : reg ? "registered" : "none";
      }
    } catch {
      /* ignore */
    }
    try {
      // NB: use window.caches explicitly — a local named `caches` would shadow
      // the global CacheStorage and silently call Array.prototype.keys().
      if ("caches" in window) cacheNames = await window.caches.keys();
    } catch {
      /* ignore */
    }
    try {
      const st = navigator.storage as unknown as {
        persisted?: () => Promise<boolean>;
        estimate?: () => Promise<{ usage?: number; quota?: number }>;
      };
      if (st?.persisted) persisted = await st.persisted();
      if (st?.estimate) {
        const est = await st.estimate();
        usage = est.usage ?? null;
        quota = est.quota ?? null;
      }
    } catch {
      /* ignore */
    }
    // How the app was launched — answers "where did the bars go?" at a glance.
    const displayMode: Diag["displayMode"] = window.matchMedia("(display-mode: fullscreen)").matches
      ? "fullscreen"
      : window.matchMedia("(display-mode: minimal-ui)").matches
        ? "minimal-ui"
        : window.matchMedia("(display-mode: standalone)").matches ||
            (navigator as unknown as { standalone?: boolean }).standalone === true
          ? "standalone"
          : "browser";
    const fsApi = typeof document !== "undefined" &&
      (typeof document.documentElement.requestFullscreen === "function" ||
        typeof (document.documentElement as unknown as { webkitRequestFullscreen?: unknown }).webkitRequestFullscreen === "function");
    setD({
      online: navigator.onLine,
      sw,
      caches: cacheNames,
      persisted,
      usage,
      quota,
      lastBackupAt: store.lastBackupAt,
      displayMode,
      fsApi,
      readiness: await readOfflineReadiness(),
    });
  };

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.lastBackupAt]);

  const requestPersist = async () => {
    try {
      const ok = await (navigator.storage as unknown as { persist?: () => Promise<boolean> })?.persist?.();
      setMsg(ok ? "Persistent storage granted — the browser will not evict your logs under pressure." : "Browser declined persistent storage (it may still keep data; export backups).");
      refresh();
    } catch {
      setMsg("Persistent storage is not supported in this browser.");
    }
  };

  const checkUpdate = async () => {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      await reg?.update();
      setMsg("Checked for an update. If one is ready, the Refresh toast appears.");
    } catch {
      setMsg("Update check unavailable offline or in this browser.");
    }
  };

  /* v4.8.1 · Job 3.3 — the on-demand warm. Online only (disabled with the
     named reason offline); asks the worker to warm each resource and reports
     per-resource completion from the worker's actual cache writes. */
  const warmNow = async () => {
    if (!navigator.onLine) {
      setMsg("Cannot warm offline — go online once, then tap again.");
      return;
    }
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      const worker = navigator.serviceWorker.controller ?? reg?.active ?? null;
      if (!worker) {
        setMsg("Service worker not active yet — reload once, then try again.");
        return;
      }
      setMsg("Warming offline resources — protocol PDF and launch images…");
      const channel = new MessageChannel();
      channel.port1.onmessage = (e: MessageEvent) => {
        const data = e.data as { type?: string; skipped?: string | null; failed?: number; warmed?: number; results?: Record<string, string> };
        if (data?.type !== "WARM_RESULT") return;
        if (data.skipped === "already-complete") {
          setMsg("Already fully offline-ready — every warm-set resource is cached.");
        } else if (data.skipped === "already-running") {
          setMsg("Warm already running…");
        } else {
          const failed = data.failed ?? 0;
          setMsg(
            failed === 0
              ? `Warm complete — ${data.warmed ?? 0} resources cached (PDF + launch images). Fully offline-ready.`
              : `Warm finished with ${failed} failure${failed === 1 ? "" : "s"} — retry when online; partial resources stay cached.`
          );
        }
        refresh();
      };
      worker.postMessage({ type: "WARM_NOW" }, [channel.port2]);
    } catch {
      setMsg("Warm unavailable in this browser.");
    }
  };

  const backupNow = () => {
    exportJson(store);
    set({ lastBackupAt: new Date().toISOString() });
    setMsg("Backup downloaded. Store this file somewhere safe (cloud drive / email).");
  };

  const restore = async (file: File) => {
    const { parseImport } = await import("@/lib/store");
    const text = await file.text();
    const parsed = parseImport(text);
    if (!parsed) { setMsg("Invalid backup file."); return; }
    replace(parsed);
    setMsg("Backup restored.");
  };

  return (
    <div>
      <div className="rowline"><span>App version</span><b>{APP_VERSION}</b></div>
      <div className="rowline"><span>Display mode</span><b>{d.displayMode}{d.displayMode !== "browser" ? " (bars hidden)" : " (browser bars visible)"}</b></div>
      <div className="rowline"><span>Full-screen API</span><b>{d.fsApi ? "available" : "not available — install to home screen instead"}</b></div>
      <div className="rowline"><span>Network</span><b>{d.online ? "online" : "offline (fully functional)"}</b></div>
      <div className="rowline"><span>Service worker</span><b>{d.sw}</b></div>
      <div className="rowline"><span>Caches</span><b style={{ textAlign: "right", fontSize: 11 }}>{d.caches.length ? d.caches.join(" · ") : "none"}</b></div>
      <div className="rowline"><span>Storage</span><b>{d.persisted == null ? "unknown" : d.persisted ? "persistent" : "best-effort"} · {mb(d.usage)} / {mb(d.quota)}</b></div>
      <div className="rowline"><span>Last JSON backup</span><b>{d.lastBackupAt ? new Date(d.lastBackupAt).toLocaleString() : "never"}</b></div>
      {/* ---- v4.8.1 · Job 3.3 — offline readiness, read from the REAL caches ---- */}
      <div className="rowline" style={{ alignItems: "flex-start" }}>
        <span>Offline readiness</span>
        <b style={{ textAlign: "right", fontSize: 11, fontWeight: 400 }}>
          shell {d.readiness.shell == null ? "—" : `${d.readiness.shell} cached`}{d.readiness.shell != null && d.readiness.shell >= 4 ? " ✓" : " (missing)"} ·
          assets {d.readiness.assets == null ? "—" : `${d.readiness.assets} cached`} ·
          docs {d.readiness.docs ? "PDF ✓" : "PDF missing"} ·
          launch images {d.readiness.launch}/14
        </b>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
        <button className="btn small" onClick={requestPersist}>Request persistent storage</button>
        <button className="btn small" onClick={checkUpdate}>Check for update</button>
        <button className="btn small" onClick={backupNow}>Export backup now</button>
        <button
          className="btn small"
          onClick={warmNow}
          disabled={!d.online}
          title={d.online ? "Warm the protocol PDF and launch images into the caches" : "Offline — warming needs the network once"}
        >
          Make fully offline-ready
        </button>
        {!d.online && <span className="muted small" style={{ alignSelf: "center" }}>disabled offline — the warm fetches real bytes once</span>}
        <label className="btn small" style={{ display: "inline-flex", alignItems: "center", cursor: "pointer" }}>
          Restore backup
          <input
            type="file" accept="application/json,.json" style={{ display: "none" }}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) restore(f); e.target.value = ""; }}
          />
        </label>
      </div>
      {msg && <p className="small" style={{ margin: "10px 0 0", fontWeight: 700 }}>{msg}</p>}
      {/* v5.0.2 pre-publish · Job 2 — the two-line contract inline; the complete
          original text (and how each piece works) one tap behind the sheet. */}
      <p className="muted small" style={{ margin: "10px 0 0" }}>
        Offline contract: after one online visit or install, the entire app — including the protocol PDF
        and launch images — works offline; evidence-anchor links open live web sources and need internet.
      </p>
      <p className="muted small" style={{ margin: "6px 0 0" }}>
        Offline-first: the shell is served cache-first — it opens instantly even when the network is slow
        or the host is down. A stale installed copy: tap “Check for update”, then the Refresh toast.
      </p>
      <ScienceDisclosure topic="offlineContract" label="the offline contract in full" />
    </div>
  );
}





