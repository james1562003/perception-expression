# english-loop — LOOP · Read · Drill · Talk

A **local-first English training loop** built with Next.js 16 (App Router) and React 19.
Three modes feed one weekly plan:

| Mode | Route | What it does |
|---|---|---|
| **READ** | `/read` | Book list → minimal PDF viewer (pdf.js) with voice-assist read-along, word-level highlighting, a silent pacer clock, and a dictionary panel. |
| **DRILL** | `/drill` | Sentence trainer running the owner-fixed Mon–Sat *slice × loops* plan over the corpus deck: sentence on screen, MP3 echo, session/break rings. A 1:1 web port of a legacy pygame vocal trainer. |
| **TALK** | `/talk` | Live conversation with the Gemini Live API (native speech-to-speech over WebSocket, ephemeral token), a six-chat block machine with break rings, 3 suggestion chips (with a strict-JSON server fallback), conversation packs, JSONL journaling, and an opt-in post-chat debrief. |

All learner state is plain JSON/JSONL files under `data/` — no database. Everything is
created lazily at runtime; a fresh clone starts with zero personal state.

## Requirements

- **Node.js ≥ 20** and npm
- **python3** (stdlib only) for the planning/audio tools
- A **Gemini API key** (paid tier recommended) for TALK, dictionary lookups, and suggestion fallback
- Optional: `pip install edge-tts` — only for batch-generating READ voice-assist audio (`npm run assist:audio`)
- Optional: an external **store folder** with your books and drill audio (see below). The app runs without it; book/drill-audio APIs degrade gracefully.

## Quick start

```bash
npm ci
cp .env.example .env.local     # then set GEMINI_API_KEY (and STORE_PATH if you have one)
npm run dev                    # http://localhost:3000
```

Production:

```bash
npm run build && npm start
```

## Store folder (optional, external)

Point `STORE_PATH` at a folder with this layout:

```
$STORE_PATH/
├── books/*.pdf     # READ library
└── audio/*.mp3     # DRILL sentence audio — filename = sentence text, slashes → dashes, + ".mp3"
```

Drill audio can be generated with `npm run assist:audio` (edge-tts) after measuring
durations with `npm run measure`.

## The plan

The deck is `data/corpus/sentences.txt` — **one sentence per line; rank = line number;
N = line count**. From N alone, `lib/shared/plan.ts` derives the whole Mon–Sat schedule
(loops per day, slice sizes, plays, coverage). `tools/week_plan.py` is a byte-identical
Python mirror that writes:

- `data/corpus/week_plan.json` — machine-readable week (the app checks it for staleness)
- `data/corpus/slices/<date>.jsonl` — per-day slices
- `reports/<iso-week>/plan.{html,csv}` — the human one-pager (gitignored)

`npm run plan:check` proves the TS and Python mirrors agree.

To use your own corpus: build a one-sentence-per-line list (e.g. with
`tools/filter_sentences.py`, which applies the cleaning rules in
`data/corpus/import_rules.json`), install it as `data/corpus/sentences.txt`, and re-run
`npm run plan`.

## npm scripts

| Script | What it does |
|---|---|
| `dev` / `build` / `start` | Next.js dev server / production build / production server |
| `typecheck` | `tsc --noEmit` (strict, noUnusedLocals/Parameters) |
| `clean` / `clean:dry` / `clean:all` | `tools/clean.sh` — remove generated data (SAFE / dry-run / DEEP lists) |
| `plan` | Regenerate the week plan (Python mirror → week_plan.json + reports) |
| `plan:selftest` / `plan:check` | Week-plan math selftest / TS↔Python mirror equality check |
| `pacer:selftest` | READ pacer math pinned (wpm envelope, dial reachability) |
| `measure` / `measure:selftest` | Probe MP3 durations for the plan's audio estimates / parser selftest |
| `assist:extract` | PDF → assist-reading manifest (READ voice assist, pdf.js in Node) |
| `assist:audio` / `assist:voices` / `assist:selftest` | Batch edge-tts audio for a book / voice picker / aligner selftest |

## Configuration

Environment variables (see `.env.example` for the full annotated list):

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | — *(required for TALK/dict/fallback)* | Server-only Gemini key |
| `STORE_PATH` | — *(optional)* | External store: `books/*.pdf` + `audio/*.mp3` |
| `SPEAKFLOW_LIVE_MODEL` | `gemini-3.8-live` | Speech-to-speech model for TALK |
| `SPEAKFLOW_FALLBACK_MODEL` | `gemini-3.5-flash-lite` | Strict-JSON suggestion fallback + debrief |
| `SPEAKFLOW_DICT_TIMEOUT_MS` | `6000` | Dictionary lookup budget |
| `SPEAKFLOW_JOURNAL_DIR` | `./data/journal` | Per-session JSONL journals |
| `NEXT_PUBLIC_DEFAULT_VOICE` | `Kore` | Live API voice (Kore, Puck, Charon, Fenrir, Aoede, Leda, Zephyr, …) |
| `NEXT_PUBLIC_DEFAULT_LEVEL` | `B1` | CEFR level (A2 \| B1 \| B2 \| C1) |
| `NEXT_PUBLIC_LIVE_DEBUG` | `0` | `1` logs every Live API WebSocket message in the browser console |

Runtime tunables (session/break minutes, font size, echo delay, assist rate) live in
`data/corpus/{drill,read,talk}_config.json` and are editable at runtime; bootstrap
defaults are in `lib/shared/defaults.ts`.

## Project structure

```
app/                  # Next.js App Router: pages (/, read, drill, talk) + 19 API routes
components/           # PracticeRoom (session/block orchestrator), KeyHelp (? / F1 hotkey card),
                      # TranscriptPanel, SuggestionChips, break-ring countdown
lib/client/           # Browser: Gemini Live WebSocket client, audio capture (PCM worklet),
                      # audio player, suggestion logic
lib/server/           # Node: corpus/plan config, store access, dict, packs, journal,
                      # history, readlog, vocab, covers, fallback, debrief
lib/shared/           # Isomorphic: plan math, pacer math, prompts, text/time utils, types, config
public/worklets/      # AudioWorklet PCM capture processor
data/corpus/          # sentences.txt (the deck) + configs + week_plan.json
data/packs/           # Built-in conversation packs (JSON)
data/packs-local/     # Owner's personal packs (same schema)
tools/                # Python/Node/shell: week plan, audio measure/TTS, corpus filter,
                      # book text extraction, selftests, clean.sh
```

## Data & privacy

Tracked in git: the corpus, configs, packs, and the pristine seed state files
(`data/progress.json`, `data/vocab.json`, `data/dict-cache.json` — reset to factory
defaults in this repo). **Not** tracked (gitignored, created lazily): talk history,
reading log, journals, covers, backups, day slices, audio durations, and generated
reports. Note that drilling/reading writes your progress into the tracked
`data/progress.json` — keep it dirty locally or `git checkout` it before committing.
`tools/clean.sh` removes generated data in SAFE or DEEP mode.

## Selftests

```bash
npm run pacer:selftest && npm run plan:check && npm run plan:selftest \
  && npm run measure:selftest && npm run assist:selftest
```

All five suites are dependency-free (no network, no API key) and pin the plan math,
pacer envelope, MP3 duration parsers, and the TTS text aligner.

## License

MIT © 2026 James Antony — see [LICENSE](LICENSE).
