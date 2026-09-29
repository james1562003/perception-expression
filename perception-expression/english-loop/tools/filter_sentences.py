#!/usr/bin/env python3
"""
filter_sentences.py — raw sentence list → the sentences the project will use.

    python3 tools/filter_sentences.py                     # filtered list on stdout, report on stderr
    python3 tools/filter_sentences.py my_raw.txt          # any one-sentence-per-line list
    python3 tools/filter_sentences.py --out data/corpus/sentences.txt   # install as the master
    python3 tools/filter_sentences.py --verbatim          # JSONL → plain text, no filtering

Self-contained on purpose: stdlib only and **no imports from other tools**, so it
runs even if the rest of tools/ is missing or out of date.

The master format is one sentence per line — rank = line number, words =
len(text.split()), and the plan's N = the line count. Nothing else is stored.

Rules are the RULES dict below. If data/corpus/import_rules.json exists it
overrides them (same keys), so tuning never needs a code edit.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
from collections import Counter
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_INPUT = os.path.join(ROOT, "data/corpus/sentences_raw.txt")
MASTER = os.path.join(ROOT, "data/corpus/sentences.txt")
LEGACY_MASTER = os.path.join(ROOT, "data/corpus/spoken_chunks.jsonl")
RULES_FILE = os.path.join(ROOT, "data/corpus/import_rules.json")
BACKUP_DIR = os.path.join(ROOT, "data/backups")

RULES = {
    # subtitle/rip artifacts and credit lines
    "artifactSubstrings": ["==", "nbsp", "&#"],
    "creditPatterns": [r"subtitl", r"ripped by", r"sync(ed|,) by", r"translated by",
                       r"corrected by", r"caption", r"brought to you by", r"SDI Media"],
    "minLetters": 2,                    # "I", "L...", "A..." carry nothing to drill
    "vowels": "aeiouy",
    "vocableLexicon": ["hmph", "pfft", "tsk", "mnh", "mrs", "haha"],
    "vocableKeep": ["mm", "hm", "mm-hm", "mm-mm", "sh", "my", "why"],   # short forms worth keeping
    "dropAllCapsStageDirections": True,  # LAUGHTER · APPLAUSE · PHONE RINGS
    "dropOcrLowercaseLForI": True,       # "l don't know."
    # conservative = case/comma/apostrophe/hyphen insensitive, spacing and . ! ? significant
    # aggressive  = all punctuation and spacing collapsed (merges Goodnight./Good night.)
    "dedupe": "conservative",
}


def load_rules(path: str = RULES_FILE) -> dict:
    try:
        with open(path, encoding="utf-8") as fh:
            return {**RULES, **json.load(fh)}
    except (OSError, json.JSONDecodeError):
        return dict(RULES)


def sentence(line: str) -> str:
    """One input line → its sentence. Accepts plain text or a {"text": …} record."""
    s = line.strip()
    if s.startswith("{") and s.endswith("}"):
        try:
            rec = json.loads(s)
            if isinstance(rec, dict) and isinstance(rec.get("text"), str):
                return rec["text"].strip()
        except json.JSONDecodeError:
            pass
    return s


def drop_reason(text: str, rules: dict) -> str | None:
    """Why this line does not belong in a drill deck, or None to keep it."""
    if not text:
        return "empty"
    if any(tok in text for tok in rules["artifactSubstrings"]):
        return "artifact"
    if text.startswith("[") or text.endswith("]"):
        return "artifact"
    if any(re.search(p, text, re.I) for p in rules["creditPatterns"]):
        return "credit-line"

    letters = "".join(c for c in text if c.isalpha())
    if len(letters) < int(rules["minLetters"]):
        return "too-short"

    low = letters.lower()
    tokens = [w for w in re.split(r"[\s\-]+", text.lower().strip(".,!?…")) if w]
    if "-".join(tokens) in rules["vocableKeep"] or low in rules["vocableKeep"]:
        return None                                    # kept on purpose — skip the checks below
    if not (set(low) & set(rules["vowels"])):          # no vowel: hmm/mmm/shh/psst/tsk/Mrs.
        if re.search(r"(.)\1", low):
            return "vocable"
        if low in rules["vocableLexicon"] or any(t in rules["vocableLexicon"] for t in tokens):
            return "vocable"
    if rules["dropAllCapsStageDirections"] and letters.isupper() and text[-1] not in ".!?…":
        return "sound-effect"
    if rules["dropOcrLowercaseLForI"] and re.match(r"^l\s", text):
        return "ocr-artifact"
    return None


def dedupe_key(text: str, mode: str) -> str:
    t = text.lower()
    if mode == "aggressive":
        return re.sub(r"[^0-9a-z]+", "", t)
    if mode == "off":
        return text                                    # never collides → nothing is deduped
    return re.sub(r"\s+", " ", re.sub(r"[,'’\-–—]+", "", t)).strip()


def filter_lines(lines: list[str], rules: dict) -> tuple[list[str], list[dict]]:
    """The whole filter: rules first, then dedupe (first occurrence wins, so a
    frequency-ordered list keeps its most frequent variant and its rank order)."""
    mode = rules["dedupe"]
    kept: list[str] = []
    dropped: list[dict] = []
    seen: set[str] = set()
    for i, line in enumerate(lines):
        text = sentence(line)
        reason = drop_reason(text, rules)
        key = dedupe_key(text, mode)
        if reason is None and key in seen:
            reason = "duplicate"
        if reason:
            dropped.append({"line": i, "reason": reason, "text": text})
            continue
        seen.add(key)
        kept.append(text)
    return kept, dropped


def read_lines(path: str) -> list[str]:
    with open(path, encoding="utf-8-sig", newline="") as fh:
        return [ln.rstrip("\r\n") for ln in fh if ln.strip()]


def backup(path: str) -> str | None:
    if not os.path.exists(path):
        return None
    os.makedirs(BACKUP_DIR, exist_ok=True)
    stem, ext = os.path.splitext(os.path.basename(path))
    dst = os.path.join(BACKUP_DIR, f"{stem}.pre-filter-{datetime.now():%Y%m%d-%H%M%S}{ext}")
    shutil.copy2(path, dst)
    return dst


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Filter a raw sentence list down to the deck the project uses.")
    ap.add_argument("input", nargs="?", help=f"source list (default: {os.path.relpath(DEFAULT_INPUT, ROOT)})")
    ap.add_argument("--out", help="write here instead of stdout (backs up the target if it is the master)")
    ap.add_argument("--verbatim", action="store_true",
                    help="no filtering — just unwrap records to plain lines (JSONL master → text)")
    ap.add_argument("--dedupe", choices=["conservative", "aggressive", "off"], help="override rules.dedupe")
    ap.add_argument("--limit", type=int, default=0, help="keep only the first N surviving sentences")
    ap.add_argument("--audit", help="write every dropped line as {line, reason, text} JSONL")
    ap.add_argument("--quiet", action="store_true", help="no report on stderr")
    args = ap.parse_args(argv)

    src = args.input or (MASTER if args.verbatim and os.path.exists(MASTER) else DEFAULT_INPUT)
    if not os.path.exists(src):
        legacy = LEGACY_MASTER if os.path.exists(LEGACY_MASTER) else None
        print(f"input not found: {src}", file=sys.stderr)
        print(f"  usage: python3 tools/filter_sentences.py path/to/sentences_raw.txt"
              + (f"\n  (a legacy master exists — try: python3 tools/filter_sentences.py --verbatim {legacy})"
                 if legacy else ""), file=sys.stderr)
        return 2

    lines = read_lines(src)
    if args.verbatim:
        kept, dropped = [sentence(ln) for ln in lines], []
    else:
        rules = load_rules()
        if args.dedupe:
            rules["dedupe"] = args.dedupe
        kept, dropped = filter_lines(lines, rules)
        if args.limit > 0:
            dropped += [{"line": -1, "reason": "over-limit", "text": t} for t in kept[args.limit:]]
            kept = kept[: args.limit]

    if args.audit and dropped:
        with open(args.audit, "w", encoding="utf-8") as fh:
            for d in dropped:
                fh.write(json.dumps(d, ensure_ascii=False) + "\n")

    body = "\n".join(kept) + ("\n" if kept else "")
    if args.out:
        target = os.path.abspath(args.out)
        if target in (os.path.abspath(MASTER), os.path.abspath(LEGACY_MASTER)):
            bk = backup(target)
            if bk and not args.quiet:
                print(f"backup: {os.path.relpath(bk, ROOT)}", file=sys.stderr)
        os.makedirs(os.path.dirname(target) or ".", exist_ok=True)
        with open(target, "w", encoding="utf-8") as fh:
            fh.write(body)
    else:
        sys.stdout.write(body)

    if not args.quiet:
        print(f"\n{os.path.relpath(src, ROOT)}: {len(lines):,} lines → {len(kept):,} kept, "
              f"{len(dropped):,} dropped → {args.out or 'stdout'}", file=sys.stderr)
        for reason, count in Counter(d["reason"] for d in dropped).most_common():
            examples = [d["text"] for d in dropped if d["reason"] == reason][:3]
            print(f"   {reason:14} {count:5,}   e.g. {examples}", file=sys.stderr)
        if args.out:
            print(f"N = {len(kept):,} — the plan re-flows from this line count on the next read. "
                  f"New sentences need MP3s: python3 tools/measure_audio.py", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
