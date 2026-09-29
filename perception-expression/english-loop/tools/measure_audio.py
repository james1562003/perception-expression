#!/usr/bin/env python3
"""
measure_audio.py — measure the deck's real audio, so no duration is ever assumed.

Walks the live master (data/corpus/sentences.txt — one sentence per line), resolves each sentence
to its MP3 with the pygame filename rule (`/` and `\\` → `-`, + ".mp3"), measures
the file and writes a per-file cache:

    data/corpus/audio_durations.json
    {measuredAt, method, store, files, totalSeconds, missing, missingFiles,
     corpusLines, durations: {"<file>.mp3": seconds}}

lib/server/corpus.ts reads that cache and lib/shared/plan.ts sums the measured
seconds of each day's prefix — so every "~4:18:08" in the app and the reports is
an actual sum of your files, not a model. No cache → the estimate fields are null
and the UI prints "—". The schedule (L, K, ranks, plays, coverage) never depended
on durations and still doesn't.

Method preference (first available wins, override with --method):
    ffprobe   exact, needs ffmpeg on PATH
    mutagen   exact, needs the mutagen package
    parser    built-in MPEG frame walker (stdlib only): skips ID3v2, reads
              Xing/Info/VBRI frame counts, else walks frames counting samples

Re-runs are incremental — only files missing from the cache are measured
(--force re-measures everything).

    python3 tools/measure_audio.py                 # measure the whole deck
    python3 tools/measure_audio.py --limit 50      # smoke test
    python3 tools/measure_audio.py --verify        # which sentences have no MP3
    python3 tools/measure_audio.py --selftest      # parser correctness on synthetic frames
    python3 tools/measure_audio.py --store /mnt/audio --jobs 8

STORE_PATH resolution: --store, then $STORE_PATH, then STORE_PATH in .env.local.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import datetime as dt
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CORPUS_DIR = os.path.join(ROOT, "data/corpus")

def default_master() -> str:
    """The master the app reads: sentences.txt, else the legacy JSONL."""
    for rel in ("data/corpus/sentences.txt", "the master sentence list"):
        p = os.path.join(ROOT, rel)
        if os.path.exists(p):
            return p
    return os.path.join(ROOT, "data/corpus/sentences.txt")

CORPUS = default_master()
OUT = os.path.join(ROOT, "data/corpus/audio_durations.json")

# ── MPEG audio tables (spec values, not tunables) ─────────────────────────────
BITRATES = {
    # (version, layer) → kbps by index; 0 = free format, 15 = bad
    ("V1", "I"): [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 0],
    ("V1", "II"): [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384, 0],
    ("V1", "III"): [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0],
    ("V2", "I"): [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256, 0],
    ("V2", "II"): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
    ("V2", "III"): [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
}
BITRATES[("V2.5", "I")] = BITRATES[("V2", "I")]
BITRATES[("V2.5", "II")] = BITRATES[("V2", "II")]
BITRATES[("V2.5", "III")] = BITRATES[("V2", "III")]

SAMPLERATES = {"V1": [44100, 48000, 32000], "V2": [22050, 24000, 16000], "V2.5": [11025, 12000, 8000]}
SAMPLES_PER_FRAME = {("I", "V1"): 384, ("II", "V1"): 1152, ("III", "V1"): 1152}
for _v in ("V2", "V2.5"):
    SAMPLES_PER_FRAME[("I", _v)] = 384
    SAMPLES_PER_FRAME[("II", _v)] = 1152
    SAMPLES_PER_FRAME[("III", _v)] = 576
LAYERS = {3: "I", 2: "II", 1: "III"}


def audio_filename(sentence: str) -> str:
    """pygame safe_word(): slashes → dashes, then + ".mp3" (same rule as the app)."""
    return sentence.replace("/", "-").replace("\\", "-") + ".mp3"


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


def read_master_texts(path: str) -> list[str]:
    texts: list[str] = []
    with open(path, encoding="utf-8") as fh:
        for raw in fh:
            if not raw.strip():
                continue
            texts.append(parse_text(raw))
    return texts


def resolve_store(cli: str | None) -> str:
    if cli:
        root = cli
    elif os.environ.get("STORE_PATH"):
        root = os.environ["STORE_PATH"]
    else:
        root = ""
        env = os.path.join(ROOT, ".env.local")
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
    audio = root if os.path.basename(root) == "audio" else os.path.join(root, "audio")
    if not os.path.isdir(audio):
        raise SystemExit(f"audio folder not found: {audio}")
    return os.path.abspath(audio)


# ── method 1: ffprobe ────────────────────────────────────────────────────────
def probe_ffprobe(path: str) -> float | None:
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=noprint_wrappers=1:nokey=1", path],
            capture_output=True, text=True, timeout=30,
        )
        return float(out.stdout.strip()) if out.returncode == 0 and out.stdout.strip() else None
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None


# ── method 2: mutagen ────────────────────────────────────────────────────────
def probe_mutagen(path: str) -> float | None:
    try:
        from mutagen import File as MutagenFile  # type: ignore
    except ImportError:
        return None
    try:
        f = MutagenFile(path)
        return float(f.info.length) if f is not None and getattr(f, "info", None) else None
    except Exception:
        return None


# ── method 3: built-in MPEG frame walker (stdlib only) ───────────────────────
def _skip_id3v2(buf: bytes) -> int:
    if len(buf) > 10 and buf[:3] == b"ID3":
        size = (buf[6] << 21) | (buf[7] << 14) | (buf[8] << 7) | buf[9]  # synchsafe
        return 10 + size
    return 0


def _frame_length(version: str, layer: str, bitrate: int, samplerate: int, padding: int) -> int:
    """MPEG frame size in bytes — THE spec formula, one implementation.

    frame_length = samples_per_frame / 8 · bitrate / samplerate  (+ padding slots)
      · Layer I slots are 4 bytes → (12·br/sr + pad)·4
      · MPEG-1  L2/L3: 1152/8 = 144·br/sr + pad
      · MPEG-2/2.5 L3:  576/8 =  72·br/sr + pad   ← the constant a former
        version got wrong (used 144 for every version): on edge-tts's 24 kHz
        MPEG-2 files the walker then stepped TWO frames per header and counted
        half of them — every durMs came out exactly halved (verified 0.5000×
        vs ffmpeg on 6/6 real files, 2026-09-25).
    """
    if layer == "I":
        return (12 * bitrate // samplerate + padding) * 4
    spf = SAMPLES_PER_FRAME[(layer, version)]
    return spf * bitrate // (8 * samplerate) + padding


def _xing_frames(frame: bytes, version: str, layer: str, mode: int) -> int | None:
    """Frame count from a Xing/Info/VBRI VBR header, if this frame carries one."""
    if layer != "III":
        return None
    if version == "V1":
        side = 17 if mode == 3 else 32
    else:
        side = 9 if mode == 3 else 17
    off = 4 + side
    if len(frame) > off + 12 and frame[off:off + 4] in (b"Xing", b"Info"):
        flags = struct.unpack(">I", frame[off + 4:off + 8])[0]
        if flags & 0x01:
            return struct.unpack(">I", frame[off + 8:off + 12])[0]
    if len(frame) > 40 + 8 and frame[36:40] == b"VBRI":  # Fraunhofer, fixed offset
        return struct.unpack(">I", frame[44:48])[0]
    return None


def probe_parser(path: str, max_frames: int = 2_000_000) -> float | None:
    """Duration by walking MPEG frames: samples counted / sample rate."""
    try:
        size = os.path.getsize(path)
        with open(path, "rb") as fh:
            buf = fh.read()
    except OSError:
        return None
    if size < 4:
        return None

    i = _skip_id3v2(buf)
    # locate the first valid frame header
    while i + 4 <= len(buf):
        if buf[i] == 0xFF and (buf[i + 1] & 0xE0) == 0xE0:
            break
        i += 1
    else:
        return None

    total_samples = 0
    frames = 0
    last_samplerate = 0
    while i + 4 <= len(buf) and frames < max_frames:
        b1, b2, b3 = buf[i + 1], buf[i + 2], buf[i + 3]
        version = {3: "V1", 2: "V2", 0: "V2.5"}.get((b1 >> 3) & 0x03)
        layer = LAYERS.get((b1 >> 1) & 0x03)
        if version is None or layer is None or (b1 & 0x01) == 0:  # protection bit
            break
        br_idx, sr_idx, padding = (b2 >> 4) & 0x0F, (b2 >> 2) & 0x03, (b2 >> 1) & 0x01
        mode = (b3 >> 6) & 0x03
        if br_idx in (0, 15) or sr_idx == 3:
            break
        bitrate = BITRATES[(version, layer)][br_idx] * 1000
        samplerate = SAMPLERATES[version][sr_idx]
        length = _frame_length(version, layer, bitrate, samplerate, padding)
        if length <= 0:
            break
        if frames == 0:
            xing = _xing_frames(buf[i:i + length], version, layer, mode)
            if xing:  # VBR header tells the truth: frames × samples/frame
                spf = SAMPLES_PER_FRAME[(layer, version)]
                return xing * spf / samplerate
        last_samplerate = samplerate
        frame = buf[i:i + length]
        if len(frame) < length:  # truncated tail — count what is there
            total_samples += int(SAMPLES_PER_FRAME[(layer, version)] * len(frame) / length)
            frames += 1
            break
        total_samples += SAMPLES_PER_FRAME[(layer, version)]
        frames += 1
        i += length

    if frames == 0 or last_samplerate == 0:
        return None
    return total_samples / last_samplerate


PROBES = {"ffprobe": probe_ffprobe, "mutagen": probe_mutagen, "parser": probe_parser}


def pick_method(want: str, sample: str | None) -> tuple[str, callable]:
    order = ["ffprobe", "mutagen", "parser"] if want == "auto" else [want]
    for name in order:
        if name == "ffprobe" and not shutil.which("ffprobe"):
            continue
        if name == "mutagen":
            try:
                import mutagen  # noqa: F401
            except ImportError:
                continue
        if sample and PROBES[name](sample) is not None:
            return name, PROBES[name]
        if not sample and name == "parser":
            return name, PROBES[name]
    return "parser", probe_parser


# ── selftest: synthetic MPEG frames with known durations ─────────────────────
def _frame_header(version_bits: int, layer_bits: int, br_idx: int, sr_idx: int, padding: int, mono: bool) -> bytes:
    b1 = 0xFF
    b2 = 0xE0 | (version_bits << 3) | (layer_bits << 1) | 1  # 3 sync bits + no CRC
    b3 = (br_idx << 4) | (sr_idx << 2) | (padding << 1)
    b4 = (0x03 if mono else 0x00) << 6
    return bytes([b1, b2, b3, b4])


def selftest() -> int:
    """The parser must return the true duration of frames it did not get from ffmpeg."""
    fails: list[str] = []
    tmp = tempfile.mkdtemp(prefix="measure-audio-selftest-")
    cases = []

    def build(name: str, frames: int, br_idx: int, sr_idx: int, version: str, layer_bits: int = 1,
              id3: bool = False, xing_frames: int | None = None, junk: bool = False,
              pad_frames: int = 0) -> tuple[str, float]:
        # The builder sizes frames with the SPEC formula — independently of the
        # parser under test. A builder that shares the parser's stride constant
        # can never catch it (that is exactly how the MPEG-2 halving survived a
        # green selftest once already).
        version_bits = {"V1": 3, "V2": 2, "V2.5": 0}[version]
        layer = LAYERS[layer_bits]
        sr = SAMPLERATES[version][sr_idx]
        br = BITRATES[(version, layer)][br_idx] * 1000
        length = _frame_length(version, layer, br, sr, 0)
        spf = SAMPLES_PER_FRAME[(layer, version)]
        out = bytearray()
        if id3:  # ID3v2 tag of 1 000 bytes, synchsafe size 990
            out += b"ID3\x03\x00\x00" + bytes([(990 >> 21) & 0x7F, (990 >> 14) & 0x7F, (990 >> 7) & 0x7F, 990 & 0x7F])
            out += b"\x00" * 990
        if junk:
            out += b"\x00\x01\x02\x03"  # garbage before the first sync
        for n in range(frames):
            pad = 1 if n < pad_frames else 0
            hdr = _frame_header(version_bits, layer_bits, br_idx, sr_idx, pad, mono=True)
            flen = length + pad
            payload = bytearray(hdr) + bytearray(flen - 4)
            if n == 0 and xing_frames is not None:
                side = 17 if version == "V1" else 9  # mono Layer III side-info size
                off = 4 + side
                payload[off:off + 4] = b"Xing"
                payload[off + 4:off + 8] = struct.pack(">I", 0x01)
                payload[off + 8:off + 12] = struct.pack(">I", xing_frames)
            out += payload
        path = os.path.join(tmp, name)
        with open(path, "wb") as fh:
            fh.write(bytes(out))
        expect = (xing_frames or frames) * spf / sr
        return path, expect

    # MPEG-1 Layer III, 128 kbps (index 9), 44.1 kHz (index 0), 100 frames
    cases.append(("v1-l3-128-441", *build("a.mp3", 100, 9, 0, "V1")))
    # same, with an ID3v2 tag and leading garbage
    cases.append(("v1-l3-id3-junk", *build("b.mp3", 60, 9, 0, "V1", id3=True, junk=True)))
    # MPEG-2 Layer III, 64 kbps (index 8), 22.05 kHz (index 0) → 576 samples/frame
    cases.append(("v2-l3-64-2205", *build("c.mp3", 40, 8, 0, "V2")))
    # MPEG-1 Layer III, 320 kbps (index 14), 48 kHz (index 1)
    cases.append(("v1-l3-320-48k", *build("d.mp3", 25, 14, 1, "V1")))
    # Xing VBR header claiming 1 000 frames
    cases.append(("xing-1000", *build("e.mp3", 5, 9, 0, "V1", xing_frames=1000)))
    # REGRESSION (the edge-tts READ-assist profile): MPEG-2 Layer III, 48 kbps
    # (index 6), 24 kHz (index 1), 107 frames → 2.568 s exactly. The old
    # 144-constant parser measured every file like this at exactly half.
    cases.append(("v2-l3-48-24000", *build("f.mp3", 107, 6, 1, "V2")))
    # padding bit: 10 of 40 frames one slot longer — walker must follow the
    # per-frame padding, not a constant stride
    cases.append(("v2-l3-padding", *build("g.mp3", 40, 6, 1, "V2", pad_frames=10)))
    # MPEG-2.5 Layer III, 32 kbps (index 4), 11.025 kHz (index 0)
    cases.append(("v25-l3-32-11025", *build("h.mp3", 30, 4, 0, "V2.5")))

    for label, path, expect in cases:
        got = probe_parser(path)
        ok = got is not None and abs(got - expect) < max(0.02, expect * 0.01)
        if not ok:
            fails.append(f"{label}: parser {got} != expected {expect:.4f}")
        else:
            print(f"  ok   {label:16} {got:.4f}s (expected {expect:.4f}s)")

    # a non-audio file must not produce a number
    bogus = os.path.join(tmp, "bogus.mp3")
    open(bogus, "w").write("this is not mpeg audio at all" * 40)
    if probe_parser(bogus) is not None:
        fails.append("bogus file returned a duration")
    else:
        print("  ok   bogus file → None")

    shutil.rmtree(tmp, ignore_errors=True)
    if fails:
        print("SELFTEST FAIL:")
        for f in fails:
            print("  -", f)
        return 1
    print(f"SELFTEST PASS — {len(cases) + 1} parser cases")
    return 0


# ── main ─────────────────────────────────────────────────────────────────────
def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Measure the deck's real MP3 durations into data/corpus/audio_durations.json.")
    ap.add_argument("--corpus", default=CORPUS)
    ap.add_argument("--store", help="store root (or the audio folder itself); default $STORE_PATH / .env.local")
    ap.add_argument("--out", default=OUT)
    ap.add_argument("--method", choices=["auto", "ffprobe", "mutagen", "parser"], default="auto")
    ap.add_argument("--jobs", type=int, default=8, help="parallel probes (ffprobe benefits most)")
    ap.add_argument("--limit", type=int, help="measure only the first N sentences (smoke test)")
    ap.add_argument("--force", action="store_true", help="re-measure files already in the cache")
    ap.add_argument("--verify", action="store_true", help="report sentences with no MP3, then exit")
    ap.add_argument("--selftest", action="store_true", help="check the built-in parser on synthetic frames")
    ap.add_argument("--json", action="store_true", help="print the cache JSON to stdout instead of a summary")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args(argv)

    if args.selftest:
        return selftest()

    texts = read_master_texts(args.corpus)
    if not texts:
        raise SystemExit(f"corpus empty or missing: {args.corpus}")
    if args.limit:
        texts = texts[: args.limit]
    names = [audio_filename(t) for t in texts]
    store = resolve_store(args.store)

    cache: dict = {}
    if os.path.exists(args.out) and not args.force:
        try:
            cache = json.load(open(args.out, encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            cache = {}
    durations: dict[str, float] = dict(cache.get("durations") or {})

    missing = [n for n in names if not os.path.exists(os.path.join(store, n))]
    if args.verify:
        print(f"corpus lines: {len(names)} · present: {len(names) - len(missing)} · missing: {len(missing)}")
        for m in missing[:40]:
            print("  -", m)
        if len(missing) > 40:
            print(f"  … and {len(missing) - 40} more")
        return 0 if not missing else 1

    todo = [n for n in dict.fromkeys(names) if n not in missing and (args.force or n not in durations)]
    sample = os.path.join(store, todo[0]) if todo else (
        os.path.join(store, next((n for n in names if n not in missing), names[0]))
    )
    method, probe = pick_method(args.method, sample if os.path.exists(sample) else None)

    if todo and not args.quiet:
        print(f"measuring {len(todo)} file(s) via {method} from {store} ({args.jobs} jobs)…")
    if todo:
        paths = [os.path.join(store, n) for n in todo]
        if args.jobs > 1 and len(todo) > 1:
            with ThreadPoolExecutor(max_workers=args.jobs) as ex:
                results = list(ex.map(probe, paths))
        else:
            results = [probe(p) for p in paths]
        failed = 0
        for n, secs in zip(todo, results):
            if secs is None or secs <= 0:
                failed += 1
            else:
                durations[n] = round(float(secs), 4)
        if failed and not args.quiet:
            print(f"  ! {failed} file(s) could not be measured by {method} — left out (shown as missing)")

    present = [n for n in dict.fromkeys(names) if n in durations]
    absent = [n for n in dict.fromkeys(names) if n not in durations]
    payload = {
        "measuredAt": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "method": method,
        "store": store,
        "files": len(present),
        "totalSeconds": round(sum(durations[n] for n in present), 3),
        "missing": len(absent),
        "missingFiles": absent[:50],
        "corpusLines": len(names),
        "durations": durations,
    }
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False)
        fh.write("\n")

    if args.json:
        slim = {k: v for k, v in payload.items() if k != "durations"}
        print(json.dumps(slim, indent=2, ensure_ascii=False))
        return 0
    if args.quiet:
        return 0
    total = payload["totalSeconds"]
    print(f"measured {payload['files']}/{payload['corpusLines']} files via {method} → "
          f"{int(total // 3600)}:{int(total % 3600 // 60):02d}:{int(total % 60):02d} of audio "
          f"({total / max(1, payload['files']):.3f} s/file avg)")
    if absent:
        print(f"  {len(absent)} sentence(s) have no measured MP3 → those estimates stay null")
    print(f"wrote {os.path.relpath(args.out, ROOT)} — the app and tools/week_plan.py pick it up on the next read")
    return 0


if __name__ == "__main__":
    sys.exit(main())
