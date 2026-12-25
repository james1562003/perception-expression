
"use client";

import { useEffect, useRef } from "react";

/* v4.8.1 · Job 1.2 — sheet focus semantics.
   A full-screen sheet claims role="dialog" aria-modal="true", so keyboard
   focus must behave modally: on open, focus moves INTO the sheet; while
   open, Tab / Shift+Tab cycle inside it (the page behind is not reachable);
   on close, focus returns to the element that opened it. Applied to every
   sheet pattern in the app (Rules sections, guided warm-up, the two
   uncommitted-entry prompts, onboarding). */
export function useSheetFocus<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    if (!open) return;
    const node = ref.current;
    if (!node) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () =>
      Array.from(
        node.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select, textarea, summary, [tabindex]:not([tabindex="-1"])'
        )
      );
    const first = focusables()[0];
    if (first) first.focus();
    else {
      node.setAttribute("tabindex", "-1");
      node.focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const list = focusables();
      if (!list.length) return;
      const idx = list.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey) {
        e.preventDefault();
        (idx <= 0 ? list[list.length - 1] : list[idx - 1]).focus();
      } else {
        e.preventDefault();
        (idx === -1 || idx === list.length - 1 ? list[0] : list[idx + 1]).focus();
      }
      /* v5.0.2 pre-publish · Job 2 — nested modal sheets (the Science &
         sources sheet layered ABOVE the onboarding dialog): the innermost
         sheet's trap handles this Tab and stops it from bubbling to the
         enclosing dialog's own trap, which would otherwise re-cycle focus
         to fields hidden beneath the inner sheet. Top-level sheets are
         unaffected (no enclosing trap). */
      e.stopPropagation();
    };
    node.addEventListener("keydown", onKey);
    return () => {
      node.removeEventListener("keydown", onKey);
      // focus returns to the opener (if it is still in the document)
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [open]);
  return ref;
}

export function Check({
  on,
  onClick,
  label,
  size = 24,
}: {
  on: boolean;
  onClick: (e: React.MouseEvent) => void;
  label: string;
  size?: number;
}) {
  return (
    <button
      className={`check${on ? " on" : ""}`}
      style={{ width: size, height: size }}
      onClick={onClick}
      role="checkbox"
      aria-checked={on}
      aria-label={label}
    >
      {/* v4.8.1 · Job 1.3 — the REAL 44×44 hit target. A pseudo-element
          extension proved unreliable under real pointer hit-testing (its
          outward box can lose to later-DOM siblings), so the hit area is a
          genuine positioned child: clicks on it bubble to this button and
          the visual square stays 24px. */}
      <span className="hit" aria-hidden="true" />
      {on && (
        <svg width={size - 8} height={size - 8} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4">
          <path d="M4 12.5l5.5 5.5L20 6.5" />
        </svg>
      )}
    </button>
  );
}





