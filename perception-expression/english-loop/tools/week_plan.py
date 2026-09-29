#!/usr/bin/env python3
"""
week_plan.py — the morning planner for the learner's plan (owner-fixed).

    Mon–Sat cycle, Sunday recovery.
    N = current master line count (live, every run — nothing is hardcoded)
    d = day of cycle, Mon=1 … Sat=6
    L = 7 − d           loops that day
    K = floor(N / L)    lines, a cumulative prefix from rank 0

Every day is therefore one full pass of the deck *in plays* (K×L ≈ N, floor
residue < L), the frequency-ordered head sits inside all six daily slices and
the tail half inside Saturday's only, and any Del or owner re-import re-flows the
whole week from the new N on the next run.

Time estimates are sums of **measured** MP3 durations (tools/measure_audio.py →
data/corpus/audio_durations.json). No measurement, no minutes: the estimate
fields are null and every report prints "—" instead of inventing a number. There
is no modelled fallback and no deck size or audio total baked into this file.

This tool is the CLI mirror of lib/shared/plan.ts (same formula, same rounding,
same PLAN_VERSION). The app derives the schedule from live N itself — it never
trusts a stored rank list — so these artifacts are for the human and for offline
use:

    data/corpus/week_plan.json      machine-readable week (the app checks it for staleness)
    data/corpus/slices/<date>.txt   that day's prefix, verbatim master lines
    reports/<iso-week>/plan.html    the one-pager
    reports/<iso-week>/plan.csv     days + coverage + totals in one tidy file

The master is a plain one-sentence-per-line text file (data/corpus/sentences.txt);
a legacy {"text": …} JSONL is also accepted, so this runs against either.

Run it each morning (or after any Del / re-import):

    python3 tools/week_plan.py                     # today's cycle week
    python3 tools/week_plan.py --date 2026-09-26
    python3 tools/week_plan.py --json --no-write   # machine-readable stdout
    python3 tools/week_plan.py --selftest          # invariants + synthetic re-flow ladder
    npm run plan:check                             # proves this file ≡ lib/shared/plan.ts

Stdlib only — no dependencies, like the rest of tools/.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import math
import os
import sys
from typing import Iterable

PLAN_VERSION = 2  # handshake with lib/shared/plan.ts — bump together
CYCLE_DAYS = 6  # Mon..Sat
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

# Owner tunables, mirrored from lib/shared/defaults.ts (one source per side);
# the live values always come from data/corpus/drill_config.json.
DELAY_SECONDS_PER_WORD = 0.05
SESSION_MINUTES = 66
BREAK_MINUTES = 6

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CORPUS_DIR = os.path.join(ROOT, "data/corpus")

def default_master() -> str:
    """The master the app reads: sentences.txt, else the legacy JSONL."""
    for rel in ("data/corpus/sentences.txt", "data/corpus/spoken_chunks.jsonl"):
        p = os.path.join(ROOT, rel)
        if os.path.exists(p):
            return p
    return os.path.join(ROOT, "data/corpus/sentences.txt")

CORPUS = default_master()
DRILL_CONFIG = os.path.join(ROOT, "data/corpus/drill_config.json")
DURATIONS = os.path.join(ROOT, "data/corpus/audio_durations.json")
WEEK_PLAN = os.path.join(ROOT, "data/corpus/week_plan.json")
SLICE_DIR = os.path.join(ROOT, "data/corpus/slices")
REPORT_DIR = os.path.join(ROOT, "reports")
DASH = "—"


# ── the plan, in two lines ────────────────────────────────────────────────────
def slice_for(n: int, d: int) -> tuple[int, int]:
    """(L, K) for cycle day d: L = 7 − d, K = floor(N / L). Sunday → (0, 0)."""
    if d < 1 or d > CYCLE_DAYS or n <= 0:
        return 0, 0
    loops = 7 - d
    return loops, n // loops


def js_round(x: float) -> int:
    """Math.round() parity (half up), not Python's banker's rounding."""
    return int(math.floor(x + 0.5))


def day_of_cycle(date: dt.date) -> int:
    return date.weekday() + 1  # Mon=1 … Sun=7


def monday_of(date: dt.date) -> dt.date:
    return date - dt.timedelta(days=date.weekday())


def iso_week(date: dt.date) -> str:
    y, wk, _ = date.isocalendar()
    return f"{y}-W{wk:02d}"


def fmt_hms(seconds: float | None) -> str:
    if seconds is None:
        return DASH
    s = max(0, js_round(seconds))
    return f"{s // 3600}:{(s % 3600) // 60:02d}:{s % 60:02d}"


def audio_filename(sentence: str) -> str:
    """pygame safe_word(): slashes → dashes, then + ".mp3" (same rule as the app)."""
    return sentence.replace("/", "-").replace("\\", "-") + ".mp3"


# ── inputs: everything read live, nothing assumed ────────────────────────────
def parse_text(line: str) -> str:
    """One master line → its sentence (plain text, or a legacy {"text": …} record)."""
    s = line.strip()
    if s.startswith("{") and s.endswith("}"):
        try:
            rec = json.loads(s)
            if isinstance(rec, dict) and isinstance(rec.get("text"), str):
                return rec["text"].strip()
        except json.JSONDecodeError:
            pass
    return s


def read_master(path: str) -> tuple[list[str], list[int], list[str]]:
    """Live master read → (raw lines, words per rank, MP3 filename per rank)."""
    lines: list[str] = []
    words: list[int] = []
    files: list[str] = []
    with open(path, encoding="utf-8") as fh:
        for raw in fh:
            if not raw.strip():
                continue  # the server counts filter(Boolean) lines — mirror it
            lines.append(raw.rstrip("\n"))
            text = parse_text(raw)              # words are always derived, never stored
            words.append(max(1, len(text.split())))
            files.append(audio_filename(text))
    return lines, words, files


def read_drill_config(path: str) -> dict:
    """Owner tunables live in the config file; the fallbacks are the same single
    set the app uses (lib/shared/defaults.ts) — mirrored here so a missing key
    cannot produce two different answers."""
    try:
        with open(path, encoding="utf-8") as fh:
            cfg = json.load(fh)
    except (OSError, json.JSONDecodeError):
        cfg = {}
    return {
        "delaySecondsPerWord": float(cfg.get("delaySecondsPerWord", DELAY_SECONDS_PER_WORD)),
        "sessionMinutes": float(cfg.get("sessionMinutes", SESSION_MINUTES)),
        "breakMinutes": float(cfg.get("breakMinutes", BREAK_MINUTES)),
    }



def read_durations(path: str) -> tuple[dict[str, float] | None, dict | None]:
    """Measured per-file seconds + provenance. None → estimates stay null."""
    try:
        with open(path, encoding="utf-8") as fh:
            raw = json.load(fh)
    except (OSError, json.JSONDecodeError):
        return None, None
    table = raw.get("durations") or {}
    if not table:
        return None, None
    measurement = {
        "measuredAt": raw.get("measuredAt", ""),
        "method": raw.get("method", "unknown"),
        "store": raw.get("store", ""),
        "files": int(raw.get("files", len(table))),
        "totalSeconds": float(raw.get("totalSeconds", sum(table.values()))),
        "missing": int(raw.get("missing", 0)),
    }
    return {k: float(v) for k, v in table.items()}, measurement


def align_durations(files: list[str], table: dict[str, float] | None) -> list[float | None] | None:
    """Per-rank measured seconds (null = that sentence's MP3 is not measured)."""
    if table is None:
        return None
    return [table.get(f) for f in files]


# ── plan construction ────────────────────────────────────────────────────────
def prefix(values: list[float | None] | None, k: int) -> tuple[float, int]:
    if not values:
        return 0.0, 0
    total, missing = 0.0, 0
    for v in values[:k]:
        if v is None:
            missing += 1
        else:
            total += v
    return total, missing


def day_plan(n: int, date: dt.date, words: list[int] | None, seconds: list[float | None] | None,
             cfg: dict) -> dict:
    d = day_of_cycle(date)
    loops, k = slice_for(n, d)
    recovery = d > CYCLE_DAYS or k <= 0
    prefix_words, _ = prefix(words, 0 if recovery else k)
    prefix_secs, missing = prefix(seconds, 0 if recovery else k)
    # "Measured" = at least one real duration exists (mirrors plan.ts): an
    # all-None list means unmeasured → null estimates, never 0 minutes.
    measured = seconds is not None and not recovery and any(v is not None for v in seconds)

    audio = js_round(prefix_secs * loops) if measured else None
    work = js_round(prefix_secs * loops + prefix_words * cfg["delaySecondsPerWord"] * loops) if measured else None
    sessions = max(1, math.ceil(work / 60.0 / cfg["sessionMinutes"])) if work is not None else None

    return {
        "date": date.isoformat(),
        "weekday": WEEKDAYS[d - 1],
        "d": d,
        "loops": 0 if recovery else loops,
        "slice": 0 if recovery else k,
        "toRank": -1 if recovery else k - 1,
        "plays": 0 if recovery else k * loops,
        "shortfall": 0 if recovery else max(0, n - k * loops),
        "words": 0 if recovery else int(prefix_words),
        "estAudioSec": audio,
        "estWorkSec": work,
        "sessions": sessions,
        "missingAudio": 0 if recovery else missing,
        "recovery": recovery,
    }


def coverage_bands(n: int) -> list[dict]:
    """Coverage per rank across the week, collapsed into bands.

    rank r sits in day d's slice iff r < K_d, so
      passes(r)       = #{d : K_d > r}     → days/week the line is drilled (head 6, tail 1)
      loopsPerWeek(r) = Σ_{d: K_d > r} L_d → actual plays/week (head 6+5+4+3+2+1 = 21, tail 1)
    Both are monotonically non-increasing in rank, and band edges are exactly the
    distinct K values, so every rank in a band shares both numbers.
    """
    if n <= 0:
        return []
    days = [slice_for(n, d) for d in range(1, CYCLE_DAYS + 1)]  # (L, K)
    edges = sorted({k for _, k in days})
    bands: list[dict] = []
    start = 0
    for edge in edges + [n]:
        if edge <= start:
            continue
        to = min(edge, n) - 1
        inside = [(loops, k) for loops, k in days if k > start]
        lines = to - start + 1
        bands.append(
            {
                "fromRank": start,
                "toRank": to,
                "lines": lines,
                "passes": len(inside),
                "loopsPerWeek": sum(loops for loops, _ in inside),
                "pct": js_round(lines / n * 1000) / 10,
            }
        )
        start = to + 1
    return bands


def week_plan(n: int, anchor: dt.date, words: list[int] | None, seconds: list[float | None] | None,
              cfg: dict, measurement: dict | None) -> dict:
    monday = monday_of(anchor)
    days = [day_plan(n, monday + dt.timedelta(days=i), words, seconds, cfg) for i in range(7)]
    measured = any(d["estWorkSec"] is not None for d in days)

    def total(key: str) -> int | None:
        # Sunday and unmeasured days carry None → contribute 0 (mirrors `?? 0` in plan.ts).
        return sum(d[key] or 0 for d in days) if measured else None

    sessions = total("sessions")
    work = total("estWorkSec")
    break_sec = max(0, sessions - 1) * int(cfg["breakMinutes"] * 60) if sessions is not None else None
    plays = sum(d["plays"] for d in days)
    coverage = coverage_bands(n)
    return {
        "planVersion": PLAN_VERSION,
        "n": n,
        "monday": monday.isoformat(),
        "isoWeek": iso_week(anchor),
        "days": days,
        "coverage": coverage,
        "totals": {
            "plays": plays,
            "passesPerLine": js_round(plays / n * 100) / 100 if n else 0,
            "estAudioSec": total("estAudioSec"),
            "estWorkSec": work,
            "sessions": sessions,
            "breakSec": break_sec,
            "elapsedSec": work + break_sec if work is not None and break_sec is not None else None,
        },
        "measurement": measurement,
    }


# ── artifacts ────────────────────────────────────────────────────────────────
def write_json(path: str, payload: dict) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=2, ensure_ascii=False)
        fh.write("\n")


def write_slices(days: Iterable[dict], lines: list[str], out_dir: str) -> list[str]:
    """Verbatim prefix lines per run day — offline study/print, never read by the app."""
    os.makedirs(out_dir, exist_ok=True)
    written: list[str] = []
    for day in days:
        if day["recovery"]:
            continue
        path = os.path.join(out_dir, f"{day['date']}.txt")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write("\n".join(lines[: day["slice"]]) + ("\n" if day["slice"] else ""))
        written.append(path)
    return written


CSV_FIELDS = [
    "section", "date", "weekday", "d", "loops", "sliceLines", "toRank", "plays", "shortfall",
    "words", "missingAudio", "estAudioSec", "estWorkSec", "sessions", "recovery",
    "fromRank", "lines", "passes", "loopsPerWeek", "pct", "value",
]


def write_csv(path: str, plan: dict) -> None:
    """Days + coverage + totals in one tidy file (a `section` column separates them)."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    rows: list[dict] = []
    for d in plan["days"]:
        rows.append({
            "section": "day", "date": d["date"], "weekday": d["weekday"], "d": d["d"],
            "loops": d["loops"], "sliceLines": d["slice"], "toRank": d["toRank"], "plays": d["plays"],
            "shortfall": d["shortfall"], "words": d["words"], "missingAudio": d["missingAudio"],
            "estAudioSec": d["estAudioSec"], "estWorkSec": d["estWorkSec"], "sessions": d["sessions"],
            "recovery": d["recovery"],
        })
    for b in plan["coverage"]:
        rows.append({
            "section": "coverage", "fromRank": b["fromRank"], "toRank": b["toRank"], "lines": b["lines"],
            "passes": b["passes"], "loopsPerWeek": b["loopsPerWeek"], "pct": b["pct"],
        })
    for key, value in plan["totals"].items():
        rows.append({"section": "total", "value": value, "date": key})
    for key, value in (plan["measurement"] or {}).items():
        rows.append({"section": "measurement", "value": value, "date": key})
    with open(path, "w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=CSV_FIELDS, restval="")
        writer.writeheader()
        writer.writerows(rows)


def write_html(path: str, plan: dict, today: dict, cfg: dict, generated: str) -> None:
    """Self-contained monochrome one-pager (inline CSS only — no external assets)."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    t = plan["totals"]
    m = plan["measurement"]
    max_audio = max((d["estAudioSec"] or 0) for d in plan["days"]) or 1
    measured = m is not None

    measure_line = (
        f'audio measured {m["measuredAt"][:10]} · {m["files"]:,} files · '
        f'{fmt_hms(m["totalSeconds"])} full pass'
        + (f' · {m["missing"]:,} MP3s missing' if m["missing"] else "")
        if measured
        else 'audio <b>unmeasured</b> — run <code>python3 tools/measure_audio.py</code> for exact minutes '
             '(the schedule does not need them)'
    )

    rows = []
    for d in plan["days"]:
        is_today = d["date"] == today["date"]
        style = ' style="background:#111"' if is_today else ""
        if d["recovery"]:
            cells = (f'<td{style}>{d["weekday"]}{" ←" if is_today else ""}</td><td{style}>{d["date"]}</td>'
                     f'<td{style}>{d["d"]}</td><td{style} colspan="9">recovery — no slice, no audio</td>')
        else:
            bar = int(round((d["estAudioSec"] or 0) / max_audio * 100)) if measured else 0
            cells = (
                f'<td{style}><b>{d["weekday"]}</b>{" ←" if is_today else ""}</td><td{style}>{d["date"]}</td>'
                f'<td{style}>{d["d"]}</td><td{style}>{d["loops"]}</td><td{style}>{d["slice"]:,}</td>'
                f'<td{style}>0–{d["toRank"]:,}</td><td{style}>{d["plays"]:,}</td><td{style}>{d["shortfall"]}</td>'
                f'<td{style}>{fmt_hms(d["estAudioSec"])}</td><td{style}>{fmt_hms(d["estWorkSec"])}</td>'
                f'<td{style}>{d["sessions"] if d["sessions"] is not None else DASH}</td>'
                f'<td{style}><div class="bar"><i style="width:{bar}%"></i></div></td>'
            )
        rows.append(f"<tr>{cells}</tr>")

    cov = []
    for b in plan["coverage"]:
        cov.append(
            f'<tr><td>{b["fromRank"]:,}–{b["toRank"]:,}</td><td>{b["lines"]:,}</td>'
            f'<td>{b["pct"]:.1f}%</td><td><b>{b["passes"]}</b> days</td>'
            f'<td><b>{b["loopsPerWeek"]}</b> plays</td><td>{b["lines"] * b["loopsPerWeek"]:,}</td>'
            f'<td><div class="bar"><i style="width:{b["loopsPerWeek"] / 21 * 100:.0f}%"></i></div></td></tr>'
        )

    totals_line = (
        f'Week: <b>{t["plays"]:,}</b> plays = {t["passesPerLine"]:.2f}× the deck · '
        + (f'~{fmt_hms(t["estAudioSec"])} audio · ~{fmt_hms(t["estWorkSec"])} work · {t["sessions"]} sessions · '
           f'~{fmt_hms(t["elapsedSec"])} elapsed incl. breaks.'
           if measured else
           'minutes unmeasured — the plays column is exact and is what the schedule runs on.')
    )

    html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Loop plan — {plan['isoWeek']}</title>
<style>
 body{{background:#000;color:#e8e8e8;font:14px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;margin:0;padding:32px 22px 60px}}
 .wrap{{max-width:1000px;margin:0 auto}}
 h1{{font-size:22px;letter-spacing:5px;margin:0 0 4px}} h2{{font-size:13px;letter-spacing:3px;color:#969696;margin:34px 0 10px;text-transform:uppercase}}
 .sub{{color:#969696;font-size:12.5px;margin:0 0 22px}}
 table{{border-collapse:collapse;width:100%;font-size:12.5px}}
 th,td{{border:1px solid #242424;padding:7px 9px;text-align:left;vertical-align:middle}}
 th{{color:#969696;font-weight:500;letter-spacing:1px;font-size:11px;text-transform:uppercase}}
 .bar{{background:#161616;height:8px;width:120px}} .bar i{{display:block;height:8px;background:#fff}}
 .rule{{border:1px solid #242424;padding:14px 16px;color:#cfcfcf;font-size:12.5px}}
 code{{color:#fff}} .k{{color:#969696}}
 .tot{{border:1px solid #242424;border-top:none;padding:11px 16px;font-size:12.5px;color:#cfcfcf}}
</style></head><body><div class="wrap">
<h1>THE LOOP PLAN</h1>
<p class="sub">{plan['isoWeek']} · Mon {plan['monday']} → Sun · generated {generated} · planVersion {plan['planVersion']} ·
 N = <b>{plan['n']:,}</b> live master lines · echo gap {cfg['delaySecondsPerWord']} s/word ·
 sessions {int(cfg['sessionMinutes'])}/{int(cfg['breakMinutes'])}<br>{measure_line}</p>
<div class="rule">Owner-fixed: <code>d</code> = Mon 1 … Sat 6 · <code>L = 7 − d</code> loops ·
 <code>K = floor(N / L)</code> lines, cumulative prefix from rank 0 · Sunday recovery.<br>
 <span class="k">Nothing hardcodes a list size — N is re-read each morning, so Del or a re-import re-flows the week.</span></div>
<h2>Cycle</h2>
<table><thead><tr><th>day</th><th>date</th><th>d</th><th>L</th><th>K lines</th><th>ranks</th><th>plays</th><th>short</th><th>audio</th><th>+ echo</th><th>sess</th><th>audio share</th></tr></thead>
<tbody>{''.join(rows)}</tbody></table>
<div class="tot">{totals_line}</div>
<h2>Coverage — per rank</h2>
<table><thead><tr><th>ranks</th><th>lines</th><th>% of deck</th><th>passes/week</th><th>plays/week</th><th>band plays</th><th></th></tr></thead>
<tbody>{''.join(cov)}</tbody></table>
<h2>Notes</h2>
<div class="rule">
 · The slice is cut by <b>lines</b>: every day is play-balanced (≈ N plays) but not minute-balanced —
 the frequency-ordered head is short sentences, so the audio column climbs across the week.<br>
 · <b>passes vs plays:</b> a head line is inside all six daily slices (6 passes) and each day loops its
 slice L times, so it is played 6+5+4+3+2+1 = 21 times a week. The tail half is inside Saturday only → 1.<br>
 · Only days where L does not divide N lose plays to the floor (residue &lt; L).<br>
 · <code>Del</code> shrinks N → K shrinks the same morning; ranks below the cut slide down, the tail never enters an early-week slice.<br>
 · Minutes are sums of measured MP3 durations, never a model{'' if measured else ' (currently unmeasured)'}.<br>
 · Artifacts: <code>data/corpus/week_plan.json</code> · <code>data/corpus/slices/&lt;date&gt;.jsonl</code> ·
 <code>reports/{plan['isoWeek']}/plan.{{html,csv}}</code>
</div>
</div></body></html>
"""
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(html)


# ── self-test ────────────────────────────────────────────────────────────────
def reflow_ladder(n: int) -> list[int]:
    """Deck sizes that stress the floor boundaries — derived from live N, never
    frozen at today's deck size."""
    small = list(range(0, 61))
    around = sorted({max(0, x) for x in (n - 2, n - 1, n, n + 1, n + 2, n // 2, n * 2, n * 3 + 1)})
    return small + [x for x in around if x not in small]


def selftest(n: int, words: list[int] | None, seconds: list[float | None] | None, cfg: dict,
             measurement: dict | None) -> int:
    """Invariants that must hold for the live N and for the derived ladder of deck sizes."""
    failures: list[str] = []
    today = dt.date.today()
    live = week_plan(n, today, words, seconds, cfg, measurement)

    def check(cond: bool, msg: str) -> None:
        if not cond:
            failures.append(msg)

    check(live["n"] == n, "week.n != live N")
    for day in live["days"]:
        d = day["d"]
        if d <= CYCLE_DAYS:
            L, K = 7 - d, n // (7 - d)
            check(day["loops"] == L and day["slice"] == K, f"{day['weekday']}: L/K mismatch")
            check(day["plays"] == L * K, f"{day['weekday']}: plays != L*K")
            check(0 <= day["shortfall"] < L, f"{day['weekday']}: shortfall {day['shortfall']} not in [0,L)")
            check(day["toRank"] == K - 1, f"{day['weekday']}: slice is not a prefix ending at K-1")
            check(not day["recovery"], f"{day['weekday']}: marked recovery")
        else:
            check(day["recovery"] and day["plays"] == 0 and day["slice"] == 0, "Sunday is not recovery")
    cov = live["coverage"]
    check(sum(b["lines"] for b in cov) == n, "coverage bands do not partition N")
    check(cov[0]["fromRank"] == 0 and cov[-1]["toRank"] == n - 1, "coverage does not span the deck")
    passes = [b["passes"] for b in cov]
    check(all(a >= b for a, b in zip(passes, passes[1:])), "passes are not monotonically non-increasing in rank")
    check(passes[0] == CYCLE_DAYS, f"head gets {passes[0]} passes, expected {CYCLE_DAYS}")
    check(passes[-1] == 1, f"tail gets {passes[-1]} passes, expected 1")
    loops = [b["loopsPerWeek"] for b in cov]
    check(all(a >= b for a, b in zip(loops, loops[1:])), "loopsPerWeek not monotonically non-increasing")
    check(loops[0] == sum(7 - d for d in range(1, CYCLE_DAYS + 1)),
          f"head loopsPerWeek {loops[0]} != 6+5+4+3+2+1 = 21")
    check(loops[-1] == 1, f"tail loopsPerWeek {loops[-1]} != 1")
    check(sum(b["lines"] * b["passes"] for b in cov) == sum(slice_for(n, d)[1] for d in range(1, CYCLE_DAYS + 1)),
          "Σ lines×passes != Σ_d K_d")
    check(sum(b["lines"] * b["loopsPerWeek"] for b in cov) == live["totals"]["plays"],
          "Σ lines×loopsPerWeek != totals.plays")
    check(live["monday"] == monday_of(today).isoformat(), "monday anchor wrong")
    check(len(live["days"]) == 7, "week is not 7 days")

    # regression: an all-null duration list must not price anything at zero
    ghost = week_plan(n, today, words, [None] * n, cfg, None)
    check(all(d["estAudioSec"] is None and d["estWorkSec"] is None and d["sessions"] is None
              for d in ghost["days"]), "all-null durations produced estimates")
    check(ghost["totals"]["estAudioSec"] is None and ghost["totals"]["elapsedSec"] is None,
          "all-null durations produced week totals")
    check(ghost["totals"]["plays"] == live["totals"]["plays"], "unmeasured plan changed the plays")

    # estimates: either all measured or all null — never invented
    if seconds is None:
        check(all(d["estAudioSec"] is None and d["estWorkSec"] is None and d["sessions"] is None
                  for d in live["days"]), "estimates present without a measurement")
        check(live["totals"]["estAudioSec"] is None, "totals estimated without a measurement")
    else:
        for day in live["days"]:
            if day["recovery"]:
                continue
            L, K = day["loops"], day["slice"]
            secs = sum(v for v in seconds[:K] if v is not None)
            wrd = sum(words[:K])
            check(day["estAudioSec"] == js_round(secs * L), f"{day['weekday']}: audio != measured prefix × L")
            check(day["estWorkSec"] == js_round(secs * L + wrd * cfg["delaySecondsPerWord"] * L),
                  f"{day['weekday']}: work != audio + echo gap")
            check(day["sessions"] == max(1, math.ceil(day["estWorkSec"] / 60.0 / cfg["sessionMinutes"])),
                  f"{day['weekday']}: sessions != ceil(work/sessionMinutes)")

    # re-flow: the same invariants for every derived deck size, and Del never grows a slice
    for m in reflow_ladder(n):
        w = week_plan(m, today, None, None, cfg, None)
        for day in w["days"]:
            if day["d"] > CYCLE_DAYS:
                continue
            L = 7 - day["d"]
            check(day["slice"] == m // L, f"N={m} d={day['d']}: K != floor(N/L)")
            check(day["plays"] <= m or m == 0, f"N={m} d={day['d']}: more plays than lines in the deck")
        if m >= CYCLE_DAYS:
            ks = [slice_for(m, d)[1] for d in range(1, CYCLE_DAYS + 1)]
            check(ks == sorted(ks), f"N={m}: K ladder not increasing with the week")
            check(ks[-1] == m, f"N={m}: Saturday is not the whole deck")
    for m in reflow_ladder(n)[61:]:
        if m < 1:
            continue
        a = [slice_for(m, d)[1] for d in range(1, CYCLE_DAYS + 1)]
        b = [slice_for(m - 1, d)[1] for d in range(1, CYCLE_DAYS + 1)]
        check(all(x >= y for x, y in zip(a, b)), f"Del grew a slice: N={m} → {m - 1}")

    # the rule itself, restated independently of slice_for()
    for d in range(1, CYCLE_DAYS + 1):
        check(slice_for(n, d) == (7 - d, n // (7 - d)), f"slice_for({n},{d}) broke the rule")

    if failures:
        print(f"SELFTEST FAIL ({len(failures)}):")
        for f in failures[:40]:
            print("  -", f)
        return 1
    measured = "measured audio" if seconds is not None else "no audio measurement (estimates null)"
    print(f"SELFTEST PASS — N={n:,} · week {live['isoWeek']} · {live['totals']['plays']:,} plays "
          f"({live['totals']['passesPerLine']:.2f}× deck) · head 6 passes/21 plays, tail 1 · "
          f"{measured} · re-flow verified for {len(reflow_ladder(n))} deck sizes derived from live N")
    return 0


# ── CLI ──────────────────────────────────────────────────────────────────────
def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Morning planner for the owner-fixed Mon–Sat loop schedule.")
    ap.add_argument("--corpus", default=CORPUS, help="master sentence list (default: data/corpus/sentences.txt)")
    ap.add_argument("--durations", default=DURATIONS, help="measured MP3 durations cache (tools/measure_audio.py)")
    ap.add_argument("--date", help="anchor date YYYY-MM-DD (default: today, local)")
    ap.add_argument("--out", default=WEEK_PLAN, help="week_plan.json path")
    ap.add_argument("--report-dir", default=REPORT_DIR, help="reports root (default: reports/)")
    ap.add_argument("--slice-dir", default=SLICE_DIR, help="per-day slice output (default: data/corpus/slices/)")
    ap.add_argument("--delay", type=float, help="echo gap s/word (default: drill_config.delaySecondsPerWord)")
    ap.add_argument("--session-minutes", type=float, help="default: drill_config.sessionMinutes")
    ap.add_argument("--break-minutes", type=float, help="default: drill_config.breakMinutes")
    ap.add_argument("--no-slices", action="store_true", help="skip data/corpus/slices/*.jsonl")
    ap.add_argument("--no-report", action="store_true", help="skip reports/<iso-week>/*")
    ap.add_argument("--no-write", action="store_true", help="compute + print only (dry run)")
    ap.add_argument("--fake-n", type=int, metavar="M",
                    help="pretend the master has M lines — structural re-flow hook for "
                         "tools/check_plan_mirror.mjs; implies --no-write")
    ap.add_argument("--json", action="store_true", help="print the week plan JSON to stdout")
    ap.add_argument("--selftest", action="store_true", help="assert the plan invariants and exit")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)

    try:
        anchor = dt.date.fromisoformat(args.date) if args.date else dt.date.today()
    except ValueError:
        raise SystemExit(f"bad --date {args.date!r} (want YYYY-MM-DD)")

    lines, words, files = read_master(args.corpus)
    n = len(lines)
    if n == 0:
        raise SystemExit(f"corpus empty or missing: {args.corpus} — run tools/import_corpus.py first")

    table, measurement = read_durations(args.durations)
    seconds = align_durations(files, table)

    cfg = read_drill_config(DRILL_CONFIG)
    if args.delay is not None:
        cfg["delaySecondsPerWord"] = args.delay
    if args.session_minutes is not None:
        cfg["sessionMinutes"] = args.session_minutes
    if args.break_minutes is not None:
        cfg["breakMinutes"] = args.break_minutes

    if args.selftest:
        return selftest(n, words, seconds, cfg, measurement)

    if args.fake_n is not None:
        # Synthetic deck size: structural re-flow only, estimates null on both mirrors.
        n = max(0, args.fake_n)
        lines, words, seconds = lines[:n], None, None
        measurement = None
        args.no_write = True

    plan = week_plan(n, anchor, words, seconds, cfg, measurement)
    today = next(d for d in plan["days"] if d["date"] == anchor.isoformat())
    generated = dt.datetime.now().astimezone().isoformat(timespec="seconds")

    payload = dict(plan)
    payload["generatedAt"] = generated
    payload["tool"] = "tools/week_plan.py"

    if not args.no_write:
        write_json(args.out, payload)
        if not args.no_slices:
            write_slices(plan["days"], lines, args.slice_dir)
        if not args.no_report:
            rdir = os.path.join(args.report_dir, plan["isoWeek"])
            write_html(os.path.join(rdir, "plan.html"), plan, today, cfg, generated)
            write_csv(os.path.join(rdir, "plan.csv"), plan)

    if args.json:
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        return 0
    if args.quiet:
        return 0

    t = plan["totals"]
    print(f"THE LOOP PLAN · {plan['isoWeek']} · Mon {plan['monday']} → Sun · generated {generated}")
    src = (f"audio measured {measurement['measuredAt'][:10]} "
           f"({measurement['files']:,} files, {fmt_hms(measurement['totalSeconds'])} full pass)") if measurement else \
        "audio UNMEASURED — run tools/measure_audio.py (the schedule does not need it)"
    print(f"N = {n:,} live master lines ({os.path.relpath(args.corpus, ROOT)}) · {src} · "
          f"echo gap {cfg['delaySecondsPerWord']} s/word · sessions {int(cfg['sessionMinutes'])}/{int(cfg['breakMinutes'])}")
    print()
    hdr = f"{'day':4} {'date':11} {'d':>2} {'L':>2} {'K lines':>8} {'ranks':>13} {'plays':>7} {'short':>5} {'audio':>8} {'+echo':>8} {'sess':>4}"
    print(hdr)
    print("-" * len(hdr))
    for d in plan["days"]:
        mark = "←" if d["date"] == today["date"] else " "
        if d["recovery"]:
            print(f"{d['weekday']:4} {d['date']:11} {d['d']:>2} {DASH:>2} {DASH:>8} {DASH:>13} {0:>7} {DASH:>5} "
                  f"{'recovery':>8} {DASH:>8} {DASH:>4} {mark}")
        else:
            sess = DASH if d["sessions"] is None else str(d["sessions"])
            print(f"{d['weekday']:4} {d['date']:11} {d['d']:>2} {d['loops']:>2} {d['slice']:>8,} "
                  f"{('0–' + format(d['toRank'], ',')):>13} {d['plays']:>7,} {d['shortfall']:>5} "
                  f"{fmt_hms(d['estAudioSec']):>8} {fmt_hms(d['estWorkSec']):>8} {sess:>4} {mark}")
    print()
    mins = (f"~{fmt_hms(t['estAudioSec'])} audio · ~{fmt_hms(t['estWorkSec'])} work · {t['sessions']} sessions · "
            f"~{fmt_hms(t['elapsedSec'])} elapsed incl. breaks") if t["estWorkSec"] is not None else \
        "minutes unmeasured (plays are exact — that is what the schedule runs on)"
    print(f"week: {t['plays']:,} plays = {t['passesPerLine']:.2f}× the deck · {mins}")
    print("coverage: " + " · ".join(
        f"ranks {b['fromRank']:,}–{b['toRank']:,} → {b['passes']} "
        f"day{'' if b['passes'] == 1 else 's'} / {b['loopsPerWeek']} "
        f"play{'' if b['loopsPerWeek'] == 1 else 's'}"
        for b in plan["coverage"]))
    print()
    tail = (f"~{fmt_hms(today['estAudioSec'])} audio · ~{fmt_hms(today['estWorkSec'])} work · {today['sessions']} sessions"
            if today["estWorkSec"] is not None else "minutes unmeasured")
    print(f"today ({today['weekday']} {today['date']}): "
          + ("recovery — no slice, no audio"
             if today["recovery"]
             else f"{today['loops']} loops × {today['slice']:,} lines (ranks 0–{today['toRank']:,}) = "
                  f"{today['plays']:,} plays · {tail}"))
    if not args.no_write:
        print(f"wrote: {os.path.relpath(args.out, ROOT)}"
              + ("" if args.no_slices else f" · {os.path.relpath(args.slice_dir, ROOT)}/<date>.txt")
              + ("" if args.no_report else f" · {os.path.relpath(os.path.join(args.report_dir, plan['isoWeek']), ROOT)}/plan.{{html,csv}}"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
