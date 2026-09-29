#!/usr/bin/env python3
"""book_audio.py — batch-download READ voice-assist audio for one book (edge-tts).

Companion to tools/extract_book_text.mjs. Reads the manifest it wrote:

    $STORE/book-audio/<slug>/manifest.json

and produces, per sentence, inside the same per-book directory:

    $STORE/book-audio/<slug>/<sha1(text + '\\0' + voice)>.mp3
    $STORE/book-audio/<slug>/audio.json =
        { voice, updatedAt, sentences: { hash: { durMs, marks, marksV } } }

where `marks` is the per-word timing list [[startMs, endMs], ...] captured from
edge-tts WordBoundary stream events (the same metadata its subtitle mode uses),
aligned to text.split() BY TEXT POSITION, and `marksV` is the aligner version
that produced them (MARKS_VERSION below). The reader refuses marks it does not
know (stale/unproven caches degrade to uniform pacing at the true duration and
surface `old-marks` on the HUD) — so a cache can never silently replay an old
alignment bug. Repair commands for existing books:
    --stamp    offline: re-measure every durMs from the mp3s on disk and mark
               unstamped entries marksV=0 (legacy — reader will not trust them)
    --remarks  network: re-stream boundaries only, refresh marks → marksV=current
               and re-measure durMs; audio files untouched

`marks` is null only when the sentence has no tokens at all — the client then
falls back to a per-sentence duration clock for that sentence only.

Production behaviour:
  · resume/skip-if-exists (mp3 on disk AND entry in audio.json) — the job can
    die at any point and restart; nothing is ever downloaded twice
  · politeness: --workers semaphore (default 4), 0.2–0.6 s jitter before each
    request start, exponential backoff (3 tries) on failure
  · atomic writes (tmp + rename) for mp3s and the audio.json checkpoint
    (rewritten every 25 completions and at exit)
  · durations measured with measure_audio.probe_parser (the house stdlib MP3
    parser) — never modelled
  · failures are listed at the end; a re-run retries exactly those

Usage:
    # 1. re-extract (instant) — fixes line fusion, drops furniture, raises the cap
    node tools/extract_book_text.mjs "My Book.pdf"

    # 2. re-batch (THE BIG ONE — see expectation below), resume-safe, can die & restart
    python3 tools/book_audio.py --book "My Book.pdf"

    # 3. confirm health (instant, offline)
    python3 tools/book_audio.py --book "My Book.pdf" --diag

      [--voice en-GB-SoniaNeural] [--workers 4] [--store PATH] [--limit N]
  python3 tools/book_audio.py --selftest          # aligner unit cases (no deps)
  python3 tools/book_audio.py --book B --diag     # offline cache health report
  python3 tools/book_audio.py --book B --stamp    # offline cache repair
  python3 tools/book_audio.py --book B --remarks  # refresh marks (no audio DL)

Requires: pip install edge-tts  (not needed for --selftest / --stamp)
"""
import argparse
import asyncio
import hashlib
import json
import os
import random
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from measure_audio import probe_parser  # noqa: E402

DEFAULT_VOICE = "en-GB-RyanNeural"  # female default for books (DRILL keeps en-GB-RyanNeural)
WORKERS = 8
JITTER = (0.2, 0.6)
TRIES = 3
CHECKPOINT_EVERY = 25

# Aligner version stamped into every index entry (`marksV`). The reader accepts
# ONLY its own supported version and degrades anything else (uniform pacing at
# the true duration, HUD `old-marks K`) — an old cache can never silently
# replay an old alignment bug again.
#   missing/0 → legacy cache of unknown provenance (--stamp marks these)
#   2         → text-position alignment, char-weighted coalesced spread
# Bump whenever align_marks semantics change.
MARKS_VERSION = 2


def require_edge_tts():
    """Lazy import: --selftest and --stamp must work without the dependency."""
    try:
        import edge_tts
        return edge_tts
    except ImportError:
        raise SystemExit("edge-tts is not installed: pip install edge-tts")


def resolve_root(cli: str | None) -> str:
    """Store ROOT (unlike measure_audio.resolve_store, which returns .../audio)."""
    if cli:
        root = cli
    elif os.environ.get("STORE_PATH"):
        root = os.environ["STORE_PATH"]
    else:
        root = ""
        env = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env.local")
        try:
            for line in open(env, encoding="utf-8"):
                line = line.strip()
                if line.startswith("STORE_PATH="):
                    root = line.split("=", 1)[1].strip().strip('"').strip("'")
                    break
        except OSError:
            pass
    if not root:
        raise SystemExit("no store: pass --store, set $STORE_PATH, or put STORE_PATH= in .env.local")
    return os.path.abspath(root)


def slug_of(name: str) -> str:
    """MUST stay byte-identical to slugOf in tools/extract_book_text.mjs:
    strip .pdf, collapse each RUN of non-[ASCII-word . -] characters to one
    underscore. (Per-character mapping would double underscores on "; " etc.)
    """
    base = name[:-4] if name.lower().endswith(".pdf") else name
    return re.sub(r"[^\w.-]+", "_", base, flags=re.ASCII)


def sent_hash(text: str, voice: str) -> str:
    return hashlib.sha1(f"{text}\u0000{voice}".encode("utf-8")).hexdigest()


def load_json(path: str):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def write_atomic(path: str, obj) -> None:
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f)
    os.replace(tmp, path)


async def download_one(text: str, voice: str, mp3_path: str | None):
    """Fetch audio + word boundaries for one sentence.

    Returns (durMs, marks). `marks` is aligned to text.split() BY BOUNDARY
    TEXT: spoken tokens consume the next WordBoundary event; unspoken tokens
    (em-dashes, ellipses, bare punctuation) get a zero-duration mark at the
    previous word's end — so len(marks) == len(text.split()) always, which is
    the invariant the reader's highlight index relies on. Positional zipping
    (the old way) desyncs on every sentence with standalone punctuation.
    mp3_path None → boundaries only (audio discarded), for --remarks.
    """
    audio = bytearray()
    raw = []  # (startMs, endMs, boundaryText)
    edge_tts = require_edge_tts()
    comm = edge_tts.Communicate(text, voice, boundary="WordBoundary")
    async for chunk in comm.stream():
        t = str(chunk.get("type", "")).lower()
        if t == "audio":
            if mp3_path:
                audio += chunk["data"]
        elif t == "wordboundary":
            start = chunk["offset"] / 10_000.0  # 100 ns ticks → ms
            dur = chunk["duration"] / 10_000.0
            raw.append((start, start + dur, str(chunk.get("text", ""))))
    if mp3_path:
        if not audio:
            raise RuntimeError("empty audio stream")
        tmp = mp3_path + ".tmp"
        with open(tmp, "wb") as f:
            f.write(audio)
        os.replace(tmp, mp3_path)
    marks = align_marks(raw, text)
    if mp3_path:
        secs = probe_parser(mp3_path)
        dur_ms = round(secs * 1000) if secs else None
        return dur_ms, marks
    return None, marks


def align_marks(raw, text: str):
    """Map WordBoundary events onto text.split() tokens BY TEXT POSITION.

    edge-tts boundaries do not correspond 1:1 to whitespace tokens: they
    coalesce ("The road" as one event) and skip unspoken punctuation. So each
    boundary's `text` is located in the sentence (sequential cursor, casefold
    retry), the tokens it spans share its [start,end] interval weighted by
    SOURCE CHAR LENGTH — index-linear splits misplace coalesced onsets badly
    (measured on live edge-tts: "In 1984" spans 1 162 ms; index-linear put
    "1984" at 693.8 ms, char-weighted puts it at 500.0 ms) — and uncovered
    tokens (em-dashes, ellipses) get a zero-duration mark at the previous
    word's end. Result: len(marks) == len(tokens), always in token order —
    the invariant the reader's highlight index depends on.
    """
    tokens = text.split()
    if not tokens:
        return None
    ranges = []
    pos = 0
    for tok in tokens:
        i = text.index(tok, pos)
        ranges.append((i, i + len(tok)))
        pos = i + len(tok)
    marks = [None] * len(tokens)
    cursor = 0
    low = text.lower()
    for st, en, bt in raw:
        p = text.find(bt, cursor) if bt else -1
        if p < 0 and bt:
            p = low.find(bt.lower(), cursor)  # case-mangled boundary text
        if p < 0:
            p = cursor
        cursor = max(cursor, p + len(bt))
        a, b = p, p + len(bt)
        idxs = [k for k, (ta, tb) in enumerate(ranges) if ta < b and tb > a and marks[k] is None]
        if not idxs:
            continue
        lens = [max(1, len(tokens[k])) for k in idxs]
        tot = float(sum(lens))
        acc = 0.0
        for k, ln in zip(idxs, lens):
            f0 = acc / tot
            acc += ln
            marks[k] = [round(st + (en - st) * f0, 1), round(st + (en - st) * (acc / tot), 1)]
    last = 0.0
    for k, m in enumerate(marks):
        if m is None:
            marks[k] = [round(last, 1), round(last, 1)]
        else:
            last = m[1]
    return marks


def align_selftest() -> int:
    """align_marks unit cases — no edge-tts, no store, no network.

    Every case asserts the invariants the reader depends on:
    len(marks) == len(text.split()), starts never go backwards, end >= start.
    Cases with `expect` also pin exact values (char-weighted splits, zero-width
    unspoken marks). Run: python3 tools/book_audio.py --selftest
    """
    fails: list[str] = []
    ran = 0

    def check(name: str, text: str, raw: list, expect: list | None = None) -> None:
        nonlocal ran
        ran += 1
        marks = align_marks(raw, text)
        if not text:
            if marks is not None:
                fails.append(f"{name}: expected None for empty text")
            else:
                print(f"  ok   {name}")
            return
        toks = text.split()
        if marks is None or len(marks) != len(toks):
            fails.append(f"{name}: len {len(marks) if marks else None} != tokens {len(toks)}")
            return
        prev = -1.0
        for k, m in enumerate(marks):
            if m[1] < m[0]:
                fails.append(f"{name}: mark {k} end < start")
            if m[0] < prev - 1e-9:
                fails.append(f"{name}: mark {k} start goes backwards")
            prev = m[0]
        if expect is not None and marks != expect:
            fails.append(f"{name}: got {marks}, want {expect}")
        elif not fails or fails[-1].split(":")[0] != name:
            print(f"  ok   {name}")

    # 1:1 boundaries (boundary text carries no punctuation — live-verified)
    check("one-to-one", "Hello world.",
          [(0, 100, "Hello"), (120, 220, "world")],
          [[0.0, 100.0], [120.0, 220.0]])
    # coalesced event → char-weighted split ('The'=3/'road'=4 → 3/7, not 1/2)
    check("coalesced-char-weight", "The road home.",
          [(100, 587.5, "The road"), (600, 900, "home")],
          [[100.0, 308.9], [308.9, 587.5], [600.0, 900.0]])
    # numbers coalesce too: 'In'=2/'1984'=4 → split at 1/3 (live S3 span)
    check("coalesced-number", "In 1984 the",
          [(112.5, 1275, "In 1984"), (1300, 1400, "the")],
          [[112.5, 500.0], [500.0, 1275.0], [1300.0, 1400.0]])
    # unspoken tokens (em-dashes) → zero-width marks at the previous word's end
    check("unspoken-dashes", "She said — quietly — home.",
          [(0, 100, "She"), (110, 200, "said"), (300, 400, "quietly"), (500, 600, "home")],
          [[0.0, 100.0], [110.0, 200.0], [200.0, 200.0], [300.0, 400.0], [400.0, 400.0], [500.0, 600.0]])
    # case-mangled boundary text still locates via the casefold retry
    check("case-mangled", "Alpha beta.",
          [(0, 100, "ALPHA"), (110, 200, "beta")],
          [[0.0, 100.0], [110.0, 200.0]])
    # boundary text found nowhere → cursor fallback keeps the invariants
    check("not-found-fallback", "Alpha beta.",
          [(0, 100, "Alpha"), (110, 200, "zzz")])
    # repeated words: the sequential cursor finds the SECOND 'the' correctly
    check("repeated-words", "the cat and the dog",
          [(0, 50, "the"), (60, 100, "cat"), (110, 140, "and"), (150, 200, "the"), (210, 260, "dog")],
          [[0.0, 50.0], [60.0, 100.0], [110.0, 140.0], [150.0, 200.0], [210.0, 260.0]])
    # empty sentence → None (client paces it silently)
    check("empty", "", [])

    if fails:
        print("SELFTEST FAIL:")
        for f in fails:
            print("  -", f)
        return 1
    print(f"SELFTEST PASS — {ran} aligner cases")
    return 0


def diag_run(book_dir: str) -> int:
    """Offline health report for one book's assist cache (no network).

    Answers "why do words still get skipped?" with numbers from the actual
    manifest + index: unspoken (zero-width) tokens, spoken tokens whose visible
    slot is under one 60 Hz frame (flash risk), sentences at the old 400-char
    extractor cap (truncated tails — re-extract at the 600 cap and re-batch,
    resume makes it a delta), legacy marks versions, and unmeasured durations.
    """
    manifest = load_json(os.path.join(book_dir, "manifest.json"))
    audio_json = load_json(os.path.join(book_dir, "audio.json"))
    if not manifest:
        print(f"no manifest at {book_dir} — run tools/extract_book_text.mjs first")
        return 1
    index = (audio_json or {}).get("sentences", {})
    voice = (audio_json or {}).get("voice") or manifest.get("voice") or ""
    sents = [s for pg in manifest.get("pages", []) for s in pg.get("sentences", [])]
    pages = manifest.get("pages", [])
    furniture = sum(len(pg.get("furniture") or []) for pg in pages)
    legacy_manifest = bool(pages) and "furniture" not in pages[0]
    tot_s = len(sents)
    tot_tok = zw_tok = flash60 = flash125 = at_cap = not_indexed = 0
    null_dur = null_marks = legacy = current_v = 0
    sent_with_zw = 0
    longest = 0
    for s in sents:
        text = s.get("text", "")
        toks = text.split()
        tot_tok += len(toks)
        longest = max(longest, len(text))
        if len(text) >= 1195:
            at_cap += 1
        h = sent_hash(text, voice)
        e = index.get(h)
        if not e:
            not_indexed += 1
            continue
        if e.get("durMs") is None:
            null_dur += 1
        marks = e.get("marks")
        if e.get("marksV") == MARKS_VERSION:
            current_v += 1
        else:
            legacy += 1
        if not marks:
            null_marks += 1
            continue
        zw = sum(1 for m in marks if m[0] == m[1])
        zw_tok += zw
        if zw:
            sent_with_zw += 1
        # visible slot per SPOKEN token = gap to the next spoken onset
        onsets = [m[0] for m in marks if m[1] > m[0]]
        for k in range(len(onsets) - 1):
            gap = onsets[k + 1] - onsets[k]
            if gap < 16.7:
                flash60 += 1
            if gap * 1.25 < 16.7:
                flash125 += 1
    print(f"assist cache report — {book_dir}")
    print(f"  sentences {tot_s} · tokens {tot_tok} · longest sentence {longest} chars")
    print(f"  index: {current_v} at marksV={MARKS_VERSION} · {legacy} legacy/other"
          + (f" · {not_indexed} not downloaded" if not_indexed else ""))
    print(f"  durMs null: {null_dur} · marks null: {null_marks}")
    print(f"  furniture spans excluded: {furniture} (headers/footers/page numbers — never spoken)")
    print(f"  unspoken tokens (zero-width marks — grouped by the reader, never lit): "
          f"{zw_tok} ({100.0 * zw_tok / max(1, tot_tok):.2f}% of tokens, {sent_with_zw} sentences)")
    print(f"  spoken tokens visible <1 frame @60Hz: {flash60} @×1.0 · {flash125} @×1.25"
          f" ({100.0 * flash60 / max(1, tot_tok):.3f}%)")
    if at_cap:
        print(f"  ⚠ {at_cap} sentences at the 1200-char cap — tails never spoken/highlighted.")
    if legacy_manifest:
        print("  ⚠ manifest predates the 0.3.3 extractor (no furniture data; the line-gap "
              "bug fused words across line breaks and page furniture was spoken aloud). "
              "Fix: re-run extract_book_text.mjs, then book_audio.py (resume re-downloads "
              "only changed sentences).")
    if legacy and not not_indexed:
        print(f"  → run --stamp (offline) and/or --remarks to reach marksV={MARKS_VERSION}")
    if not (at_cap or legacy_manifest or legacy or null_dur or null_marks):
        print("  ✓ cache is healthy — residual skips, if any, are the zero-width/flash "
              "classes above (both handled visibly by the reader)")
    return 0


def stamp_run(book_dir: str, audio_json: dict, audio_path: str) -> int:
    """Offline cache repair (no network): re-measure every durMs from the mp3s
    on disk with the CURRENT parser, and stamp unstamped entries marksV=0.

    Why: durMs written before the MPEG-2 frame-length fix are exactly halved
    (measured 0.5000× vs ffmpeg on 6/6 live edge-tts files — uniform fallback
    paced at 2× and `eff` read double); marks written before versioning have
    unknown aligner provenance. --stamp makes durations honest and marks
    explicitly untrusted (the reader refuses them and counts `old-marks`);
    run --remarks afterwards to upgrade marks to marksV=MARKS_VERSION.
    Neither mode re-downloads audio.
    """
    sentences = audio_json.get("sentences", {})
    remeasured = stamped = current = missing = 0
    for h, ent in sentences.items():
        if not isinstance(ent, dict):
            continue
        mp3 = os.path.join(book_dir, f"{h}.mp3")
        if os.path.exists(mp3):
            secs = probe_parser(mp3)
            if secs:
                new = round(secs * 1000)
                if ent.get("durMs") != new:
                    remeasured += 1
                ent["durMs"] = new
            else:
                ent["durMs"] = None
                missing += 1
        else:
            missing += 1
        if "marksV" not in ent:
            ent["marksV"] = 0
            stamped += 1
        elif ent.get("marksV") == MARKS_VERSION:
            current += 1
    audio_json["updatedAt"] = int(time.time() * 1000)
    write_atomic(audio_path, audio_json)
    print(f"stamped {audio_path}")
    print(f"  durMs re-measured: {remeasured} · unmeasurable/missing mp3: {missing}")
    print(f"  marksV: {stamped} legacy→0 · {current} already {MARKS_VERSION}")
    if stamped:
        print(f"  → reader refuses marksV≠{MARKS_VERSION} (HUD shows `old-marks {stamped}`);")
        print("    run: python3 tools/book_audio.py --book <name.pdf> --remarks")
    return 0


def migrate(base: str, slug: str) -> int:
    """One-shot: old flat layout → book-audio/<slug>/ (same filesystem, renames)."""
    book_dir = os.path.join(base, slug)
    old_m = os.path.join(base, f"{slug}.manifest.json")
    old_a = os.path.join(base, f"{slug}.audio.json")
    if not os.path.exists(old_m) and not os.path.exists(old_a):
        print("nothing to migrate — old-layout files not found at top level")
        return 1
    os.makedirs(book_dir, exist_ok=True)
    if os.path.exists(old_m):
        os.replace(old_m, os.path.join(book_dir, "manifest.json"))
    idx = load_json(old_a) if os.path.exists(old_a) else None
    if os.path.exists(old_a):
        os.replace(old_a, os.path.join(book_dir, "audio.json"))
    moved = 0
    for h in (idx or {}).get("sentences", {}):
        src = os.path.join(base, f"{h}.mp3")
        if os.path.exists(src):
            os.replace(src, os.path.join(book_dir, f"{h}.mp3"))
            moved += 1
    orphans = len([f for f in os.listdir(base) if f.endswith(".mp3")])
    print(f"migrated {slug}: manifest + audio.json + {moved} mp3s → {book_dir}")
    if orphans:
        print(f"note: {orphans} top-level mp3s remain (not indexed by this book; safe to inspect/delete)")
    return 0


async def remarks_run(manifest, audio_json, audio_path, voice, workers, book_dir) -> int:
    """Re-stream WordBoundary events for indexed sentences; audio untouched.

    Also re-measures durMs from the mp3 on disk (the current parser) and stamps
    marksV=MARKS_VERSION — one pass leaves the entry fully repaired.
    """
    sentences = audio_json.get("sentences", {})
    jobs = []
    for pg in manifest.get("pages", []):
        for s in pg.get("sentences", []):
            h = sent_hash(s["text"], voice)
            if h in sentences:
                jobs.append((h, s["text"]))
    print(f"refreshing marks for {len(jobs)} indexed sentences (voice {voice}, audio untouched)")
    if not jobs:
        return 1
    sem = asyncio.Semaphore(workers)
    state = {"done": 0, "failed": 0, "updated": 0}
    t0 = time.time()

    async def one(h, text):
        async with sem:
            await asyncio.sleep(random.uniform(*JITTER))
            for attempt in range(TRIES):
                try:
                    _, marks = await download_one(text, voice, None)
                    if marks is not None:
                        ent = sentences[h]
                        ent["marks"] = marks
                        ent["marksV"] = MARKS_VERSION
                        mp3 = os.path.join(book_dir, f"{h}.mp3")
                        if os.path.exists(mp3):
                            secs = probe_parser(mp3)
                            if secs:
                                ent["durMs"] = round(secs * 1000)
                        state["updated"] += 1
                    break
                except Exception:  # noqa: BLE001
                    await asyncio.sleep(1.5 * (2**attempt) + random.uniform(0, 0.5))
            else:
                state["failed"] += 1
            state["done"] += 1
            if state["done"] % 50 == 0 or state["done"] == len(jobs):
                el = time.time() - t0
                eta = el / state["done"] * (len(jobs) - state["done"])
                print(f"  {state['done']:5}/{len(jobs)} · updated {state['updated']} "
                      f"· {el/60:.1f}m elapsed · ~{eta/60:.1f}m left")
                audio_json["updatedAt"] = int(time.time() * 1000)
                write_atomic(audio_path, audio_json)

    await asyncio.gather(*(one(h, t) for h, t in jobs))
    audio_json["updatedAt"] = int(time.time() * 1000)
    write_atomic(audio_path, audio_json)
    print(f"done: {state['updated']} refreshed · {state['failed']} failed (kept old marks)")
    return 0


async def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--book", default=None, help="book PDF name (required except for --selftest)")
    ap.add_argument("--voice", default=None, help="default: book-audio/voice.json, else en-GB-RyanNeural")
    ap.add_argument("--workers", type=int, default=WORKERS)
    ap.add_argument("--store", default=None)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--remarks", action="store_true",
                    help="re-stream boundaries only and refresh `marks`+`marksV`+`durMs` "
                         "in the index (audio files untouched) — the cache repair path")
    ap.add_argument("--stamp", action="store_true",
                    help="offline repair: re-measure every durMs from the mp3s on disk "
                         "and stamp unstamped entries marksV=0 (no network)")
    ap.add_argument("--diag", action="store_true",
                    help="offline health report for the book's assist cache "
                         "(unspoken/flash tokens, truncation, versions; no network)")
    ap.add_argument("--selftest", action="store_true",
                    help="align_marks unit cases — needs no edge-tts, store, or network")
    ap.add_argument("--migrate", action="store_true",
                    help="move old flat layout (<slug>.manifest.json / <slug>.audio.json / "
                         "top-level mp3s) into book-audio/<slug>/ and exit")
    args = ap.parse_args()

    if args.selftest:
        return align_selftest()
    if not args.book:
        print("error: --book is required (except for --selftest)")
        return 2

    store = resolve_root(args.store)
    base = os.path.join(store, "book-audio")
    slug = slug_of(args.book)
    if args.migrate:
        sys.exit(migrate(base, slug))
    book_dir = os.path.join(base, slug)
    if args.diag:
        return diag_run(book_dir)
    if args.stamp:
        audio_path = os.path.join(book_dir, "audio.json")
        audio_json = load_json(audio_path)
        if not audio_json or not audio_json.get("sentences"):
            print(f"no index at {audio_path} — nothing to stamp (run a normal batch first)")
            return 1
        return stamp_run(book_dir, audio_json, audio_path)
    # Voice precedence: --voice flag > book-audio/voice.json (tools/voice_pick.py)
    # > built-in default.
    voice = args.voice
    if not voice:
        try:
            with open(os.path.join(base, "voice.json"), encoding="utf-8") as f:
                voice = json.load(f).get("voice") or DEFAULT_VOICE
        except (OSError, ValueError):
            voice = DEFAULT_VOICE
    manifest_path = os.path.join(book_dir, "manifest.json")
    manifest = load_json(manifest_path)
    if not manifest:
        print(f"no manifest at {manifest_path} — run tools/extract_book_text.mjs first")
        return 1
    audio_path = os.path.join(book_dir, "audio.json")
    audio_json = load_json(audio_path) or {}
    if audio_json.get("voice") != voice:
        audio_json = {"voice": voice, "updatedAt": 0, "sentences": {}}
    os.makedirs(book_dir, exist_ok=True)

    if args.remarks:
        return await remarks_run(manifest, audio_json, audio_path, voice, args.workers, book_dir)

    jobs = []  # (hash, text, words, mp3_path)
    for pg in manifest.get("pages", []):
        for s in pg.get("sentences", []):
            h = sent_hash(s["text"], voice)
            mp3 = os.path.join(book_dir, f"{h}.mp3")
            if os.path.exists(mp3) and h in audio_json.get("sentences", {}):
                continue
            jobs.append((h, s["text"], s.get("words", len(s["text"].split())), mp3))
    if args.limit:
        jobs = jobs[: args.limit]

    total = sum(len(pg.get("sentences", [])) for pg in manifest.get("pages", []))
    print(f"{args.book}: {total} sentences in manifest · {len(jobs)} to download "
          f"· voice {voice} · {args.workers} workers")
    if not jobs:
        print("nothing to do — cache complete")
        return 0

    state = {"audio": audio_json.setdefault("sentences", {}), "new": 0, "failed": [], "key": None}
    sem = asyncio.Semaphore(args.workers)
    t0 = time.time()

    # one key at a time per task: bind hash into state per coroutine instead
    async def run_bound(job):
        h, text, words, mp3 = job
        async with sem:
            await asyncio.sleep(random.uniform(*JITTER))
            last = None
            for attempt in range(TRIES):
                try:
                    dur_ms, marks = await download_one(text, voice, mp3)
                    state["audio"][h] = {"durMs": dur_ms, "marks": marks, "marksV": MARKS_VERSION}
                    state["new"] += 1
                    break
                except Exception as e:  # noqa: BLE001
                    last = e
                    await asyncio.sleep(1.5 * (2**attempt) + random.uniform(0, 0.5))
            else:
                state["failed"].append((text[:60], str(last)[:80]))
        done = state["new"] + len(state["failed"])
        if done % CHECKPOINT_EVERY == 0:
            audio_json["updatedAt"] = int(time.time() * 1000)
            write_atomic(audio_path, audio_json)
        if done % 50 == 0 or done == len(jobs):
            el = time.time() - t0
            eta = el / max(1, done) * (len(jobs) - done)
            print(f"  {done:5}/{len(jobs)} · new {state['new']} · failed {len(state['failed'])} "
                  f"· {el/60:.1f}m elapsed · ~{eta/60:.1f}m left")

    await asyncio.gather(*(run_bound(j) for j in jobs))
    audio_json["updatedAt"] = int(time.time() * 1000)
    write_atomic(audio_path, audio_json)
    manifest["voice"] = voice
    write_atomic(manifest_path, manifest)
    el = time.time() - t0
    print(f"\ndone: {state['new']} new · {len(state['failed'])} failed · {el/60:.1f}m · {audio_path}")
    for text, err in state["failed"]:
        print(f"  FAILED {text!r}: {err}")
    if state["failed"]:
        print("re-run the same command to retry failures (resume skips completed)")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
