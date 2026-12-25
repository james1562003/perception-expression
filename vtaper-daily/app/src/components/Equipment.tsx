"use client";

import { useState } from "react";
import { useStore } from "@/lib/store";
import { useSheetFocus } from "./ui";
import { computedUse, factualClause } from "@/lib/equipmentFacts";
import {
  EQUIPMENT,
  EQUIPMENT_BY_ID,
  SUBSTITUTE_MAX,
  sanitizeSubstitute,
  isEquipmentId,
  primarySlotLabel,
  type EquipmentItem,
} from "@/lib/equipment";

/* v5.1.0 · THE GYM EQUIPMENT EDITOR (Train tab — see the report's Job 1 UX
   analysis for the placement decision). A scrollable list of all 26 v2.1
   whitelist items with canonical name + status; a detail sheet per item
   (availability toggle, the custom alternative input — sanitized, max 64 —
   and the stimulus note); a Reset-to-Default confirm dialog. Everything is
   local state (100% offline); the editor never touches the planner, the
   engines or the coverage audit — it only renames slots in Train and stamps
   the set logs.

   v5.2.2 · NOTE INTEGRITY: the "Why this was chosen" line and the row
   labels render the FACTS from the single generator
   (lib/equipmentFacts.ts — planner-derived days/slots/rep-ranges + the
   computed classification); the editorial half is the item's `rationale`
   (bounded, day-free). No fact in this component is typed by hand.

   v5.2.2 · THE ALTERNATIVE-EQUIPMENT FIELD CARRIES NO EXAMPLE: the input
   renders with NO placeholder attribute at all — the label alone carries
   the instruction (it already states exactly what belongs in the field);
   no example, brand, machine class, implement list or "e.g." of any kind
   appears in the label, the helper copy, the aria or the preview line
   (§5 of the task; the no-example guard asserts it — a reintroduced
   example fails the build). */

export default function Equipment({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { store, set } = useStore();
  const [detailId, setDetailId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // v4.8.1 · Job 1.2 — modal focus: the editor traps focus while open and
  // returns it to the Equipment button that opened it; the DETAIL sheet (and
  // the reset confirm) layer ABOVE via .sheet--over and their own traps.
  const sheetRef = useSheetFocus<HTMLDivElement>(open && detailId == null && !confirmReset);
  const detailRef = useSheetFocus<HTMLDivElement>(detailId != null && open);
  const confirmRef = useSheetFocus<HTMLDivElement>(confirmReset && open);

  const overrides = store.equipmentOverrides ?? {};
  const unavailableCount = Object.keys(overrides).filter((k) => overrides[k]?.available === false).length;

  const setItem = (id: string, available: boolean, substitute?: string) => {
    const next = { ...overrides };
    if (available) delete next[id]; // sparse: available = no entry
    else next[id] = { available: false, substitute: substitute && substitute.length ? substitute : undefined };
    set({ equipmentOverrides: next });
  };

  const resetToDefault = () => {
    set({ equipmentOverrides: {} });
    setConfirmReset(false);
    setDetailId(null);
  };

  if (!open) return null;

  const detail = detailId != null ? EQUIPMENT_BY_ID[detailId] : null;

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label="Gym equipment" ref={sheetRef}>
      <div className="sheet-inner">
        <div className="sheet-head">
          <div style={{ minWidth: 0 }}>
            <div className="kicker">Train</div>
            <div style={{ fontWeight: 900, fontSize: 13, textTransform: "uppercase", letterSpacing: "0.12em", marginTop: 1 }}>
              Gym equipment — availability &amp; substitutes
            </div>
          </div>
          <button className="iconbtn" onClick={onClose} title="Close" aria-label="Close equipment editor">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M5 5l14 14M19 5L5 19" />
            </svg>
          </button>
        </div>

        <div className="wrap">
          <div className="card">
            <div className="card-pad">
              <p className="small" style={{ margin: 0, fontWeight: 700 }}>
                The 26-item v2.1 machine-first whitelist is what this program was built on.
              </p>
              <p className="muted small" style={{ margin: "6px 0 0" }}>
                Mark what your gym actually has and name your alternative — the slot in Train becomes
                “[Canonical] (Sub: your name)” and your set logs record it. A substitution is a practical
                accommodation, NOT a programmatic redesign: sets, reps, RIR, tempo and rest stay exactly
                as prescribed. ({unavailableCount === 0 ? "All items available" : `${unavailableCount} substituted`}.)
              </p>
            </div>
          </div>

          <div className="card">
            <div className="card-title">
              <span>The v2.1 whitelist</span>
              <span className="muted">{26 - unavailableCount}/26 available</span>
            </div>
            <div>
              {EQUIPMENT.map((item) => {
                const o = overrides[item.id];
                const off = o?.available === false;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="accline"
                    onClick={() => setDetailId(item.id)}
                    aria-expanded={detailId === item.id}
                    aria-label={`Edit equipment ${item.id}: ${item.name}`}
                  >
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: "block", fontWeight: 700, fontSize: 13 }}>
                        #{item.id.padStart(2, "0")} · {item.name}
                      </span>
                      <span className="muted" style={{ fontSize: 11, display: "block", marginTop: 2 }}>
                        {off ? `Substituted${o?.substitute ? ` — ${o.substitute}` : " — no alternative named yet"}` : `${computedUse(item.id)} · available`}
                      </span>
                    </span>
                    <span className="accline-arrow" aria-hidden="true">›</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="card">
            <div className="card-pad">
              <button className="btn" onClick={() => setConfirmReset(true)} disabled={unavailableCount === 0}>
                Reset to Default
              </button>
              <p className="muted small" style={{ margin: "8px 0 0" }}>
                Restores the full v2.1 whitelist ({unavailableCount === 0 ? "nothing to reset" : `clears ${unavailableCount} substitution${unavailableCount === 1 ? "" : "s"}`}).
                Your set logs keep the stamps they were logged with.
              </p>
            </div>
          </div>
        </div>

        <div className="wrap" style={{ paddingBottom: 24 }}>
          <button className="btn solid" onClick={onClose}>Close</button>
        </div>
      </div>

      {/* ---- the per-item detail sheet (layers above the editor) ---- */}
      {detail && (
        <ItemDetail
          item={detail}
          initial={overrides[detail.id]}
          ref={detailRef}
          onClose={() => setDetailId(null)}
          onSet={(available, substitute) => setItem(detail.id, available, substitute)}
        />
      )}

      {/* ---- the reset confirmation dialog (the task's exact copy) ---- */}
      {confirmReset && (
        <div className="sheet sheet--over" role="dialog" aria-modal="true" aria-label="Confirm reset" ref={confirmRef}>
          <div className="sheet-inner">
            <div className="sheet-head">
              <div>
                <div className="kicker">Equipment</div>
                <div style={{ fontWeight: 900, fontSize: 13, textTransform: "uppercase", letterSpacing: "0.12em", marginTop: 1 }}>
                  Reset to the v2.1 whitelist
                </div>
              </div>
            </div>
            <div className="wrap">
              <div className="card">
                <div className="card-pad">
                  <p style={{ margin: 0, fontSize: 13.5 }}>This will clear all your custom equipment substitutions and restore the v2.1 whitelist. Continue?</p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                    <button className="btn solid" onClick={resetToDefault}>Continue</button>
                    <button className="btn" onClick={() => setConfirmReset(false)}>Cancel</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---- the per-item detail sheet ---- */
function ItemDetail({
  item,
  initial,
  onClose,
  onSet,
  ref,
}: {
  item: EquipmentItem;
  initial?: { available: boolean; substitute?: string };
  onClose: () => void;
  onSet: (available: boolean, substitute?: string) => void;
  ref?: React.Ref<HTMLDivElement>;
}) {
  const off = initial?.available === false;
  const [available, setAvailable] = useState(!off);
  // sanitize on the way in, too (an imported value is untrusted)
  const [substitute, setSubstitute] = useState(
    initial?.substitute ? sanitizeSubstitute(initial.substitute) : ""
  );

  const onToggle = (nowAvailable: boolean) => {
    setAvailable(nowAvailable);
    onSet(nowAvailable, nowAvailable ? undefined : substitute);
  };

  const onSubstituteChange = (raw: string) => {
    // live sanitization: tags and injection metachars never enter state
    const clean = sanitizeSubstitute(raw);
    setSubstitute(clean);
    if (!available) onSet(false, clean);
  };

  /* v5.2.1 · Job 3 — the suggestion chips are INERT: tapping one FILLS the
     substitute field (still editable + sanitized) and NOTHING COMMITS until
     the user saves (Done — or the user's own typing). The canonical name is
     never overwritten by a suggestion; the chips appear only here, inside
     the detail sheet of an item the user has ALREADY toggled unavailable. */
  const pickAlt = (label: string) => {
    const clean = sanitizeSubstitute(label);
    setSubstitute(clean);
  };

  /* v5.2.1 · the save moment: Done commits the current field value for an
     unavailable item (a chip fill commits HERE — never silently on tap). */
  const onDone = () => {
    if (!available) onSet(false, substitute);
    onClose();
  };

  return (
    <div className="sheet sheet--over" role="dialog" aria-modal="true" aria-label={`Equipment ${item.id}`} ref={ref}>
      <div className="sheet-inner">
        <div className="sheet-head">
          <div style={{ minWidth: 0 }}>
            <div className="kicker">Whitelist #{item.id}</div>
            <div style={{ fontWeight: 900, fontSize: 13, textTransform: "uppercase", letterSpacing: "0.12em", lineHeight: 1.3, marginTop: 1 }}>
              {item.name}
            </div>
          </div>
          <button className="iconbtn" onClick={onClose} title="Close" aria-label="Close equipment item">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M5 5l14 14M19 5L5 19" />
            </svg>
          </button>
        </div>
        <div className="wrap">
          <div className="card">
            <div className="card-pad">
              <p className="muted small" style={{ margin: 0 }}>
                <b style={{ color: "inherit" }}>Why this was chosen ({computedUse(item.id)}):</b> {factualClause(item.id)} — {item.rationale}
              </p>

              <label className="tick" style={{ marginTop: 12 }}>
                <input
                  type="checkbox"
                  checked={available}
                  onChange={(e) => onToggle(e.target.checked)}
                  aria-label={`Available in my gym: ${item.name}`}
                />
                <span>Available in my gym</span>
              </label>

              {!available && (
                <>
                  {/* v5.2.0 · Job 2.2 — the researched legitimate alternatives
                      as quick-select chips BEFORE the custom input. */}
                  <div className="field" style={{ marginTop: 10 }}>
                    <span id={`eq-sub-${item.id}-alts`} style={{ display: "block", fontSize: 11, fontWeight: 700, marginBottom: 2 }}>
                      Suggested legitimate alternatives (researched)
                    </span>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                      <button
                        type="button"
                        className="btn small ghost"
                        data-alt-chip="machine"
                        style={{ minHeight: 44, flex: "none" }}
                        onClick={() => pickAlt(item.altMachine)}
                        aria-label={`Use the machine alternative: ${item.altMachine}`}
                      >
                        <span aria-hidden="true">⚙</span> {item.altMachine}
                      </button>
                      <button
                        type="button"
                        className="btn small ghost"
                        data-alt-chip="free"
                        style={{ minHeight: 44, flex: "none" }}
                        onClick={() => pickAlt(item.altFree)}
                        aria-label={`Use the free-weight alternative: ${item.altFree}`}
                      >
                        <span aria-hidden="true">◆</span> {item.altFree}
                      </button>
                    </div>
                  </div>
                  <div className="field" style={{ marginTop: 10 }}>
                    <label htmlFor={`eq-sub-${item.id}`}>
                      Alternative Equipment (what your gym actually has)
                    </label>
                    <input
                      id={`eq-sub-${item.id}`}
                      type="text"
                      inputMode="text"
                      value={substitute}
                      maxLength={SUBSTITUTE_MAX}
                      onChange={(e) => onSubstituteChange(e.target.value)}
                    />
                    {/* v5.2.2 · NO placeholder — the field renders empty until the
                        user types; the label alone carries the instruction. */}
                    <p className="muted small" style={{ margin: "6px 0 0" }}>
                      Up to {SUBSTITUTE_MAX} characters; HTML/script tags are stripped on entry. Train will show:
                      <b> {(primarySlotLabel(item) ?? item.name).split("(")[0].trim().slice(0, 40)}… (Sub: {substitute || "not set"})</b>
                    </p>
                  </div>
                  <div className="banner" style={{ margin: "10px 0 0" }}>
                    <b>Trade-off warning:</b> {item.honesty}
                  </div>
                </>
              )}

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                <button className="btn solid" onClick={onDone}>Done</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
