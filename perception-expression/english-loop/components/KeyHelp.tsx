"use client";

/**
 * KeyHelp — the discoverable key reference: a quiet corner `?` button plus
 * the `?` / `F1` hotkeys open a modal card listing the keys of THE CURRENT
 * screen (and, in the reader, the assist pace modes + a HUD glossary — the
 * status line should never need an oral tradition).
 *
 * Production conventions baked in:
 *  · `?` is the universal help hotkey (Gmail/GitHub lineage); F1 is bound too
 *    and its browser-default (Chrome help) is suppressed.
 *  · While OPEN the overlay is modal: every keydown is swallowed on the
 *    capture phase (stopImmediatePropagation) so no screen hotkey — A/P/Space
 *    in the reader, Del in drill, Esc chains anywhere — fires behind it; Esc
 *    (or a backdrop click) closes. Registration order guarantees this wins:
 *    React runs child effects first, so KeyHelp's capture listener sits ahead
 *    of the screen-level capture listeners.
 *  · Typing in any form control never triggers it (the house input guard).
 *  · One component, one source of truth for key copy: SCREENS below. When a
 *    mode's keys change, the row here changes with them — no second legend to
 *    drift. Screen footers carry NO key lists: they render the shared KeyHint
 *    signpost ("Press ? or F1 for all keys") and the cards hold every binding.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";

type KeyHelpScreen = "menu" | "read-shelf" | "read-reader" | "drill" | "talk";

/**
 * KeyHint — the ONE glanceable footer line, identical on every screen. It
 * names no keys: the cards (SCREENS) are the only place key copy exists, so
 * there is no second list to drift when bindings change. The `style` override
 * is for flex-column screens (drill startup) where the `.legend` top margin
 * would double with the container gap.
 */
export function KeyHint({ style }: { style?: CSSProperties }) {
  return (
    <p className="legend" style={style}>
      Press ? or F1 for all keys
    </p>
  );
}

type Row = [keys: string, what: string];
type Group = { head: string; rows: Row[] };
type ScreenData = {
  title: string;
  groups: Group[];
  /** Reader only: the four assist pace modes (P cycles). */
  modes?: Row[];
  /** Reader only: glossary of the assist HUD status line. */
  hud?: Row[];
  note?: string;
};

const SCREENS: Record<KeyHelpScreen, ScreenData> = {
  menu: {
    title: "LOOP — KEYS",
    groups: [
      {
        head: "READ",
        rows: [
          ["click tile", "open a book — last page remembered"],
          ["W", "words panel · saved cards"],
          ["R", "review due cards"],
          ["A", "voice assist (inside a book)"],
        ],
      },
      {
        head: "DRILL",
        rows: [
          ["Enter / Space", "start today's session · pause / resume"],
          ["← →", "skip lines"],
          ["Del", "mastered — remove the line (plan re-flows)"],
        ],
      },
      {
        head: "TALK",
        rows: [
          ["click chip", "use a suggestion (reply / question / upgrade)"],
          ["1 – 5", "rate the next chat (on break)"],
          ["D", "coaching debrief (on break)"],
        ],
      },
    ],
    note: "Esc steps back everywhere · inside any mode press ? (or F1) for its full list",
  },
  "read-shelf": {
    title: "READ — SHELF",
    groups: [
      {
        head: "browsing",
        rows: [
          ["click", "open a book (last page remembered)"],
          ["type", "search titles"],
          ["W", "words panel (saved cards)"],
          ["R", "review due cards now"],
          ["Esc", "menu"],
        ],
      },
      {
        head: "review card",
        rows: [
          ["Space / Enter", "reveal the answer"],
          ["G", "good → next Leitner box"],
          ["X", "again → back to box 0"],
          ["Esc", "back to the list"],
        ],
      },
    ],
  },
  "read-reader": {
    title: "READ — READER",
    groups: [
      {
        head: "paging",
        rows: [
          ["← →", "prev / next page (Numpad 4 / 6 too)"],
          ["T", "session clocks"],
          ["Esc", "close popup → close book → shelf"],
        ],
      },
      {
        head: "words",
        rows: [
          ["double-click / drag", "select — the meaning auto-loads"],
          ["1", "quick-mark the word as learning"],
          ["★ (popup)", "save a card: meaning + sentence context"],
          ["🔊 (popup)", "hear the selection"],
        ],
      },
      {
        head: "voice assist",
        rows: [
          ["A", "assist on / off"],
          ["P", "cycle the pace mode (below)"],
          ["Space", "pause · resume | step: next sentence | at a page end: replay the page"],
          ["H", "highlight: line → word → off — the same in every pace mode"],
          ["[  ]", "rate dial — voice 0.80–1.25× · pacer 0.5–2.0× (persists)"],
        ],
      },
    ],
    modes: [
      ["continuous", "the voice reads on: sentences chain, pages turn by themselves to the book end"],
      ["page", "the voice reads the page, then stops — you read it yourself and turn when ready; the next page is read aloud on arrival"],
      ["step", "one spoken sentence per Space — you own the clock"],
      ["pacer", "no voice: the shared highlight (H) rides a silent clock — each sentence spans its measured (or default) reading time — you read at the pace"],
    ],
    hud: [
      ["assist ×N", "the rate dial ([ ]) — voice speed / pacer clock multiplier"],
      ["eff N wpm", "effective delivery: this sentence's natural spoken rate × dial"],
      ["i/n", "sentence i of n on this page"],
      ["silent K (err E)", "K sentences played without real audio (missing file; E = play error) — paced at the silent default instead"],
      ["old-marks K", "word timings from an older aligner refused → uniform pacing (repair: book_audio.py --remarks)"],
      ["dur-clash K", "batch vs browser duration disagreed >25% → the browser won (stale-cache audit)"],
      ["hl:line|word|off", "highlight style (H cycles) — one language in every pace mode"],
      ["pace:…", "the active assist mode"],
      ["paused", "held by Space, a word popup, the break ring, or a hidden tab — excluded from assist minutes"],
    ],
  },
  drill: {
    title: "DRILL — KEYS",
    groups: [
      {
        head: "session",
        rows: [
          ["Enter / Space", "start (startup) · pause / resume (run) · skip break"],
          ["→  (Numpad 6)", "next line"],
          ["←  (Numpad 4)", "back one line"],
          ["R", "replay the current line"],
          ["Del", "mastered — remove the line from the deck (the week plan re-flows)"],
        ],
      },
      {
        head: "overlays",
        rows: [
          ["P", "progress overlay"],
          ["T", "clocks"],
        ],
      },
      {
        head: "leaving",
        rows: [["Esc", "#1 leave fullscreen → #2 quit to startup → #3 menu"]],
      },
    ],
    note: "? works mid-run too — the audio keeps playing while this card is open",
  },
  talk: {
    title: "TALK — KEYS",
    groups: [
      {
        head: "in a chat",
        rows: [
          ["speak", "Ava listens; the mic mutes while she speaks (echo gate)"],
          ["click a chip", "use a suggestion — reply / question / upgrade"],
          ["T", "clocks"],
          ["Esc", "end block → startup → menu"],
        ],
      },
      {
        head: "on break",
        rows: [
          ["Enter / Space", "skip the break"],
          ["1 – 5", "rate the next chat's difficulty"],
          ["D", "coaching debrief of the last chat"],
        ],
      },
    ],
    note: "chats hard-end at 12 min · six chats make a block · breaks after chats 2 and 4",
  },
};

export function KeyHelp({
  screen,
  inline = false,
  button = true,
  label,
  hotkeys = true,
}: {
  screen: KeyHelpScreen;
  /** Render the button in-flow (reader bar / talk header) instead of fixed corner. */
  inline?: boolean;
  /** false = hotkey-only mount (? / F1 still work) — for fullscreen run/break
   * screens where a corner button would collide with the clock HUDs. */
  button?: boolean;
  /** In-flow button with this text instead of the corner "?" — a named
   * affordance (e.g. the shelf's preview of the reader's card). Implies a
   * button; `inline` is ignored. */
  label?: string;
  /** false = this mount does NOT bind ? / F1 (another KeyHelp on the screen
   * owns them) — but while its card is OPEN it still swallows keys/Esc, so
   * the modal contract holds with two instances on one screen. */
  hotkeys?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const data = SCREENS[screen];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)
      ) {
        return; // typing a literal "?" in a form control is not a help request
      }
      const isHelp = e.key === "?" || e.key === "F1" || (e.code === "Slash" && e.shiftKey);
      if (isHelp && hotkeys) {
        e.preventDefault(); // F1 must not open browser help
        e.stopImmediatePropagation(); // no screen hotkey behind this
        if (!open) setTimeout(() => closeRef.current?.focus(), 0);
        setOpen((o) => !o);
        return;
      }
      if (open) {
        // Modal: swallow every key while the card is up; Esc closes.
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === "Escape") setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, hotkeys]);

  const row = (r: Row, i: number) => (
    <div className="keyhelp-row" key={i}>
      <kbd>{r[0]}</kbd>
      <span>{r[1]}</span>
    </div>
  );

  return (
    <>
      {(button || label) && (
        <button
          type="button"
          className={
            label ? "keyhelp-btn keyhelp-label" : inline ? "keyhelp-btn keyhelp-inline" : "keyhelp-btn"
          }
          title={label ? `${label} — ? or F1 opens this screen's card` : "keys & help — ? or F1"}
          aria-label={label ? label : "Keys and help"}
          onClick={() => setOpen(true)}
        >
          {label ?? "?"}
        </button>
      )}
      {open && (
        <div className="keyhelp-backdrop" onClick={() => setOpen(false)}>
          <div
            className="keyhelp-panel"
            role="dialog"
            aria-modal="true"
            aria-label={data.title}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="keyhelp-head">
              <h2>{data.title}</h2>
              <button
                ref={closeRef}
                className="sf-btn sf-btn-outline sf-nav"
                title="close (Esc)"
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </div>
            {data.groups.map((g) => (
              <section key={g.head}>
                <h3>{g.head}</h3>
                {g.rows.map(row)}
              </section>
            ))}
            {data.modes && (
              <section>
                <h3>assist pace modes — P cycles</h3>
                {data.modes.map(row)}
              </section>
            )}
            {data.hud && (
              <section>
                <h3>assist HUD — the status line, decoded</h3>
                {data.hud.map(row)}
              </section>
            )}
            <p className="keyhelp-note">{data.note ?? "? / F1 reopens this card · Esc closes"}</p>
          </div>
        </div>
      )}
    </>
  );
}
