
/* Game-style full screen, the way a phone game takes the display: the browser
   address bar and navigation bar disappear and the app occupies the whole
   screen. The web exposes this via the Fullscreen API, but the details differ
   per engine — and iPhone Safari refuses element full screen outright (there
   the installed home-screen app is the only route). Everything below is
   feature-detected so every platform degrades to a hint, never a crash. */

type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FsRootElement = HTMLElement & {
  webkitRequestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void;
};

/* The element currently in full screen, or null when the browser bars show. */
export function fsElement(): Element | null {
  if (typeof document === "undefined") return null;
  const d = document as FsDocument;
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
}

/* Can this browser hide its own bars at all? (false on iPhone Safari) */
export function fsSupported(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.documentElement as FsRootElement;
  return typeof el.requestFullscreen === "function" || typeof el.webkitRequestFullscreen === "function";
}

/* Ask for the whole viewport. Must run inside a user gesture (tap/click),
   exactly like a game's "tap to start". Resolves false when refused. */
export async function enterFs(): Promise<boolean> {
  if (typeof document === "undefined") return false;
  const el = document.documentElement as FsRootElement;
  try {
    if (typeof el.requestFullscreen === "function") {
      await el.requestFullscreen({ navigationUI: "hide" });
      return true;
    }
    if (typeof el.webkitRequestFullscreen === "function") {
      await el.webkitRequestFullscreen();
      return true;
    }
  } catch {
    /* gesture lost, iframe without allow, or the user held the browser's
       "don't allow full screen" choice — fall back to the install hint */
  }
  return false;
}

/* Give the bars back. No-op when not full screen. */
export async function exitFs(): Promise<void> {
  if (typeof document === "undefined") return;
  const d = document as FsDocument;
  try {
    if (typeof d.exitFullscreen === "function") await d.exitFullscreen();
    else if (typeof d.webkitExitFullscreen === "function") await d.webkitExitFullscreen();
  } catch {
    /* ignore — the user may have already exited via the OS gesture */
  }
}

/* Notify on every enter/exit — covers the Escape key, Android's back gesture
   and the system UI sliding back in. Returns an unsubscribe. */
export function onFsChange(cb: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  document.addEventListener("fullscreenchange", cb);
  document.addEventListener("webkitfullscreenchange", cb);
  return () => {
    document.removeEventListener("fullscreenchange", cb);
    document.removeEventListener("webkitfullscreenchange", cb);
  };
}





