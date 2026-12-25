"use client";

/* v5.0.2 · Jobs 3 + 4 — the REACTIVE viewport module (single source of truth
   for display-mode, element-fullscreen state and the measured chrome
   geometry). Leaf module: imports nothing but React + the fullscreen leaf.

   D4 root cause it removes: chrome state was computed ONCE at mount
   (standalone, fsActive) and the fixed tab bar anchored to the layout
   viewport (bottom: 0 + static env() insets). On Android, the browser
   toolbar reappearing after an external-link round-trip, the bfcache
   restore (pageshow.persisted restores React state, NOT viewport geometry),
   the element-fullscreen exit and the keyboard can all leave the bar outside
   the VISIBLE area until some resize eventually fires — the task bar hides,
   gets pushed off-screen or overlaps the reserved strip. This module
   re-measures on EVERY viewport lifecycle event and exposes ONE lift value
   the bottom-anchored furniture applies, so the bar sits inside the visible
   area in every enumerated state. The VISUAL DESIGN stays frozen — this is
   positioning/anchoring only. */

import { useEffect, useState } from "react";
import { fsElement, onFsChange } from "./fullscreen";

/* "Launched like an installed app" — PWA standalone/fullscreen/minimal-ui or
   iOS home-screen app (moved verbatim from store.tsx v5.0.2; store re-exports
   it so existing importers are untouched). NB: a browser tab in ELEMENT full
   screen also matches (display-mode: fullscreen); there fsElement() is set and
   the user must keep the ⛶ exit button, so that case is explicitly NOT
   standalone. */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if (typeof document !== "undefined" && document.fullscreenElement) return false;
  const mq = window.matchMedia("(display-mode: standalone)").matches;
  const mqFull = window.matchMedia("(display-mode: fullscreen)").matches; // PWA installed with display: fullscreen (game mode)
  const mqMini = window.matchMedia("(display-mode: minimal-ui)").matches;
  return mq || mqFull || mqMini || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

export type ViewportMetrics = {
  /* the box position:fixed anchors to (documentElement.clientHeight — the
     initial containing block; innerHeight fallback for degenerate
     fullscreen states where clientHeight reports 0) */
  anchorHeight: number;
  /* the live visual viewport (CSS px, layout-viewport coordinates) */
  vvHeight: number;
  vvTop: number;
  vvScale: number;
  /* ≥ 0: how far the bottom-anchored furniture must be lifted above the
     anchor box's bottom edge to sit at the visual viewport's bottom edge.
     0 when the whole viewport is visible (toolbar hidden / installed). */
  barLift: number;
};

export function measureViewport(): ViewportMetrics {
  const vv = typeof visualViewport !== "undefined" ? visualViewport : null;
  const vvHeight = vv ? vv.height : window.innerHeight;
  const vvTop = vv ? vv.offsetTop : 0;
  const vvScale = vv ? vv.scale : 1;
  const anchorHeight = document.documentElement?.clientHeight || window.innerHeight;
  const barLift = Math.max(0, Math.round(anchorHeight - (vvTop + vvHeight)));
  return { anchorHeight, vvHeight, vvTop, vvScale, barLift };
}

/* Subscribe to EVERY viewport lifecycle event. Returns an unsubscribe. */
export function onViewportChange(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const targets: Array<[EventTarget, string, () => void]> = [];
  const add = (t: EventTarget, ev: string) => {
    const fn = () => cb();
    t.addEventListener(ev, fn);
    targets.push([t, ev, fn]);
  };

  const vv = typeof visualViewport !== "undefined" ? visualViewport : null;
  if (vv) {
    add(vv, "resize"); // toolbar show/hide, keyboard, pinch — geometry change
    add(vv, "scroll"); // visual viewport pans (fixed furniture may lag)
  }
  add(window, "resize"); // rotation + layout viewport resizes
  add(window, "orientationchange");
  add(window, "pageshow"); // bfcache restore (persisted or not) — React state returns, geometry may not
  add(document, "visibilitychange"); // app switch / Custom-Tab return — re-measure on return
  const offFs = onFsChange(cb); // element fullscreen enter/exit (covers the external-navigation exit)
  targets.push([document, "noop", offFs]); // teardown sentinel

  /* display-mode transitions (installed ↔ browser, manifest overrides) —
     REACTIVE, never computed once at mount. iOS legacy navigator.standalone
     has no event; the pageshow/visibilitychange re-measures cover it. */
  const mqs: MediaQueryList[] = [];
  for (const q of ["(display-mode: standalone)", "(display-mode: fullscreen)", "(display-mode: minimal-ui)"]) {
    try {
      const mql = window.matchMedia(q);
      const fn = () => cb();
      if (typeof mql.addEventListener === "function") mql.addEventListener("change", fn);
      else (mql as unknown as { addListener: (f: () => void) => void }).addListener(fn); // ancient Safari
      mqs.push(mql);
      targets.push([mql as unknown as EventTarget, "change", fn]);
    } catch {
      /* matchMedia unsupported — the periodic re-measures still cover it */
    }
  }

  return () => {
    for (const [t, ev, fn] of targets) {
      if (ev === "noop") (fn as unknown as () => void)();
      else t.removeEventListener(ev, fn);
    }
  };
}

/* Reactive display-mode + fullscreen + chrome geometry in one subscription —
   the App shell's single source of truth. */
export function useChromeViewport(): ViewportMetrics & { ready: boolean; standalone: boolean; fsActive: boolean } {
  const [state, setState] = useState(() => ({
    ready: false,
    standalone: false,
    fsActive: false,
    anchorHeight: 0,
    vvHeight: 0,
    vvTop: 0,
    vvScale: 1,
    barLift: 0,
  }));

  useEffect(() => {
    const sync = () =>
      setState({
        ready: true,
        standalone: isStandalone(),
        fsActive: !!fsElement(),
        ...measureViewport(),
      });
    sync();
    return onViewportChange(sync);
  }, []);

  return state;
}

/* Reactive standalone alone (InstallCard etc.). */
export function useStandalone(): boolean {
  const [standalone, setStandalone] = useState(false);
  useEffect(() => {
    const sync = () => setStandalone(isStandalone());
    sync();
    return onViewportChange(sync);
  }, []);
  return standalone;
}
