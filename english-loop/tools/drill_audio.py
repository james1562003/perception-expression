#!/usr/bin/env python3
"""
drill_audio.py — batch-generate DRILL sentence MP3s into the EXTERNAL store.

Contract (must stay byte-identical to the player, app/drill/page.tsx audioUrl /
lib/server/store.ts audioFileName): filename = sentence text, slashes and
backslashes -> dashes, + ".mp3". Files live in $STORE_PATH/audio/ — never inside
the repo (audio is external and gitignored by design).

Store resolution mirrors tools/extract_book_text.mjs:
  --store flag  >  $STORE_PATH  >  STORE_PATH= in .env.local / .env

Voice default en-GB-RyanNeural = the voice the legacy pygame deck was built with;
override with --voice. (READ book audio uses en-GB-SoniaNeural via book_audio.py.)

Usage:
  python3 tools/drill_audio.py --dry-run          # report missing/existing, no network
  python3 tools/drill_audio.py --limit 50         # test batch
  python3 tools/drill_audio.py                    # full deck, resumable (skips existing)
  python3 tools/drill_audio.py --selftest         # offline checks (no edge-tts needed)

Requires: pip install edge-tts   (optional repo dependency, same as assist:audio)
Full deck ~9.6k sentences; expect several hours. Interrupt anytime — completed
files are skipped on the next run. Failed sentences are reported; exit code 1.
"""

import argparse
import asyncio
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CORPUS = "data/corpus/sentences.txt"
DEFAULT_VOICE = "en-GB-RyanNeural"
WIN_ILLEGAL = '<>:"|?*'  # player requests these exact names — warn, never rewrite


def safe_name(sentence: str) -> str:
    """pygame safe_word(): slashes -> dashes, then + '.mp3'. Exact player parity."""
    return sentence.replace("/", "-").replace("\\", "-") + ".mp3"


def resolve_store(cli: str | None, root: Path = ROOT) -> Path | None:
    if cli:
        return Path(cli).resolve()  # CLI paths: relative to CWD (standard CLI behavior)

    def from_root(v: str) -> Path:
        p = Path(v)
        return p.resolve() if p.is_absolute() else (root / p).resolve()

    env = os.environ.get("STORE_PATH")
    if env and env.strip():
        return from_root(env.strip())
    for name in (".env.local", ".env"):
        try:
            for line in (root / name).read_text(encoding="utf-8").splitlines():
                if line.startswith("STORE_PATH="):
                    v = line.split("=", 1)[1].strip().strip('"').strip("'")
                    if v:
                        return from_root(v)
        except OSError:
            pass  # absent — same tolerance as the .mjs tool
    return None


def read_corpus(path: Path) -> list[str]:
    """Non-empty lines, text preserved verbatim (readCorpusLines semantics —
    rank = line number; stripping here would desync filenames from the player)."""
    return [ln for ln in path.read_text(encoding="utf-8").split("\n") if ln]


async def synth(sentence: str, voice: str, dest: Path, retries: int, timeout: float) -> bool:
    """One MP3 with retry/backoff; .tmp + rename so a partial file never counts as done."""
    import edge_tts  # lazy: --dry-run/--selftest stay dependency-free

    tmp = dest.with_name(dest.name + ".tmp")
    for attempt in range(retries + 1):
        try:
            await asyncio.wait_for(
                edge_tts.Communicate(sentence, voice).save(str(tmp)), timeout=timeout
            )
            if tmp.stat().st_size == 0:
                raise IOError("edge-tts produced an empty MP3")
            tmp.replace(dest)
            return True
        except Exception as e:
            tmp.unlink(missing_ok=True)
            if attempt >= retries:
                print(f"\n[ERROR] Failed on '{sentence}': {e}")
                return False
            wait = min(30.0, 2.0 * (2 ** attempt))  # 2s, 4s, 8s… capped — throttling backoff
            print(f"\n[retry {attempt + 1}/{retries}] '{sentence}': {e} — waiting {wait:.0f}s")
            await asyncio.sleep(wait)
    return False


async def run(missing: list[tuple[str, Path]], args) -> int:
    total = len(missing)
    print(f"Generating {total:,} MP3s · voice={args.voice} · delay={args.delay}s\n")
    done = failed = 0
    for i, (sentence, dest) in enumerate(missing, 1):
        if await synth(sentence, args.voice, dest, args.retries, args.timeout):
            done += 1
        else:
            failed += 1
        await asyncio.sleep(args.delay)  # polite to Microsoft's servers; only after network calls
        if i % 100 == 0 or i == total:
            print(f"Progress: {i:6}/{total} | New: {done:5} | Failed: {failed:4}")
    print(f"\nDone! Generated {done:,} new files. Failed: {failed:,}.")
    return 1 if failed else 0


def selftest() -> int:
    """Offline checks — no network, no edge-tts, no API key (house rule)."""
    assert safe_name("I'm on my way.") == "I'm on my way..mp3"
    assert safe_name("a/b\\c") == "a-b-c.mp3"
    assert safe_name("What?") == "What?.mp3"  # punctuation preserved — player parity
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        p = root / "sentences.txt"
        p.write_text("Hello.\n\nHow are you?\n", encoding="utf-8")
        assert read_corpus(p) == ["Hello.", "How are you?"]
        # store precedence: flag > env > .env.local > .env
        (root / ".env").write_text("STORE_PATH=from_env_file\n", encoding="utf-8")
        (root / ".env.local").write_text('STORE_PATH="from_local"\n', encoding="utf-8")
        old = os.environ.pop("STORE_PATH", None)
        try:
            assert resolve_store(None, root) == (root / "from_local").resolve()
            (root / ".env.local").unlink()
            assert resolve_store(None, root) == (root / "from_env_file").resolve()
            os.environ["STORE_PATH"] = "from_env"
            assert resolve_store(None, root) == (root / "from_env").resolve()
            assert resolve_store("from_flag", root) == Path("from_flag").resolve()
        finally:
            os.environ.pop("STORE_PATH", None)
            if old is not None:
                os.environ["STORE_PATH"] = old
    print("drill_audio selftest: OK (filename rule, corpus read, store precedence)")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Batch edge-tts MP3s for the DRILL deck into $STORE_PATH/audio")
    ap.add_argument("--store", help="store root (else $STORE_PATH, else .env.local/.env)")
    ap.add_argument("--corpus", default=DEFAULT_CORPUS, help="sentence deck (default data/corpus/sentences.txt)")
    ap.add_argument("--voice", default=DEFAULT_VOICE, help=f"edge-tts voice (default {DEFAULT_VOICE})")
    ap.add_argument("--limit", type=int, default=0, help="only the first N sentences (0 = all)")
    ap.add_argument("--delay", type=float, default=0.15, help="seconds between TTS calls (default 0.15)")
    ap.add_argument("--retries", type=int, default=3, help="retries per sentence with backoff (default 3)")
    ap.add_argument("--timeout", type=float, default=60.0, help="per-attempt timeout seconds (default 60)")
    ap.add_argument("--dry-run", action="store_true", help="report missing/existing; no network, no writes")
    ap.add_argument("--selftest", action="store_true", help="run offline checks and exit")
    args = ap.parse_args()

    if args.selftest:
        return selftest()

    store = resolve_store(args.store)
    if not store:
        print("STORE_PATH not found (--store, $STORE_PATH, .env.local). Audio must live in the "
              "external store, never inside the repo.", file=sys.stderr)
        return 2

    corpus = Path(args.corpus)
    if not corpus.is_absolute():
        corpus = ROOT / corpus
    sentences = read_corpus(corpus)
    if args.limit:
        sentences = sentences[: args.limit]

    audio_dir = store / "audio"
    missing: list[tuple[str, Path]] = []
    existing = zero = 0
    win_warn = 0
    for s in sentences:
        dest = audio_dir / safe_name(s)
        if os.name == "nt" and any(c in WIN_ILLEGAL for c in s):
            win_warn += 1
        if dest.exists():
            if dest.stat().st_size > 0:
                existing += 1
                continue
            zero += 1
            if not args.dry_run:
                dest.unlink()  # 0-byte leftover from a crashed run — regenerate
        missing.append((s, dest))

    print(f"Deck: {len(sentences):,} sentences · store: {audio_dir}")
    print(f"Existing: {existing:,} · Missing: {len(missing):,}" + (f" · empty removed: {zero}" if zero else ""))
    if win_warn:
        print(f"WARNING: {win_warn} sentences contain characters illegal in Windows filenames "
              f"({WIN_ILLEGAL}). Names must match the player exactly — use a store filesystem "
              f"that accepts them (Linux/macOS), or those sentences will fail.")
    if args.dry_run:
        for s, _ in missing[:10]:
            print(f"  would generate: {safe_name(s)}")
        print("[dry-run] nothing written, no network used")
        return 0
    if not missing:
        print("Audio is up to date — nothing to do.")
        return 0

    audio_dir.mkdir(parents=True, exist_ok=True)
    try:
        import edge_tts  # noqa: F401 — fail fast with a friendly message before the long loop
    except ImportError:
        print("edge-tts is not installed. Run: pip install edge-tts", file=sys.stderr)
        return 2

    try:
        return asyncio.run(run(missing, args))
    except KeyboardInterrupt:
        print("\nInterrupted — completed files are kept; re-run to resume.")
        return 130


if __name__ == "__main__":
    sys.exit(main())
