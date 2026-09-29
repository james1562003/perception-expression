# english-loop — LOOP · Read · Drill · Talk

**Read real books → drill the sentences people actually say → use both in live conversation.**
A local-first English training loop on a fixed weekly rhythm. All learner state is plain files on your machine.

**2026-09-29** · v3.3 · Next.js 16 · React 19 · MIT
**Needs:** Node 20.19+ · Python 3 · a Gemini API key (TALK + dictionary) · optional: `edge-tts` + a store folder

> 📦 **Installing or using it? → [SETUP.md](SETUP.md)** — step by step, no coding experience needed.
> Developers: `npm ci` → set `GEMINI_API_KEY` in `.env.local` → `npm run dev` → http://localhost:3000

| Mode | Route | What it does |
|---|---|---|
| **READ** | `/read` | Your PDF books on a shelf with auto covers: read-along voice, per-word highlighting, a silent pacer, select-to-define, Leitner flashcards. |
| **DRILL** | `/drill` | Listen-and-repeat over 9,612 frequency-ranked everyday sentences on a fixed Mon–Sat plan — a web port of a pygame vocal trainer. |
| **TALK** | `/talk` | Live spoken conversation with Gemini: timed chat blocks, 3 suggestion chips every turn, scenario packs, journaling, coaching debriefs. |

**One learner, one machine.** State is plain JSON/JSONL under `data/` — no database, no account.
A fresh clone carries zero personal state; books and audio live in an external store
(`$STORE_PATH`), never in the repo.

Keyboard-first: press **?** or **F1** on any screen for its keys; **Esc** always steps back.

## How it works

### 🔁 DRILL — the plan

```
N = line count of data/corpus/sentences.txt   (one sentence per line; rank = line number)
d = day, Mon 1 … Sat 6 · Sunday = recovery
L = 7 − d          loops that day
K = floor(N / L)   lines — always the cumulative prefix from rank 0
```

*Shipped deck (N = 9,612): Monday = 6 loops × 1,602 lines · Saturday = 1 × 9,612 —
every day ≈ one full pass of the deck in plays.*

- Frequency-ordered ⇒ the head gets **6 passes/week (21 plays)**; the tail **half of the deck gets 1**.
- **Play-balanced, not minute-balanced** — Monday's slice is short head sentences, Saturday's is the whole deck, so sessions lengthen across the week. Intended.
- `Del` removes a mastered line → N shrinks → the week re-flows. Nothing hardcodes a deck size; the MP3 is kept.
- `lib/shared/plan.ts` is the source of truth; `tools/week_plan.py` mirrors it byte-for-byte — `npm run plan:check` proves they agree.
- Time estimates sum **measured** MP3 durations (`tools/measure_audio.py`). Unmeasured → "—", never an invented number. No audio yet? DRILL still runs; missing MP3s simply skip.

### 📖 READ

- Drop any PDF into `$STORE_PATH/books/` — it appears on the shelf, cover rendered once and disk-cached.
- Custom canvas viewer on [pdf.js](https://mozilla.github.io/pdf.js/) (not the browser's PDF plugin) — that's what makes per-word geometry, selection and highlighting possible.
- Four pace modes — continuous → page → step → silent pacer — hand the clock from voice to reader: assist scaffolds reading, never replaces it (repeated reading: Samuels 1979, Dowhower 1987).
- The silent pacer defaults to 180 wpm — between intermediate L2 (~100–150) and adult L1 (~238, Brysbaert et al. 2019).
- Select a word → meaning auto-loads (Gemini + a free dictionary raced, then cached — offline after the first lookup). ★ saves a flashcard with its sentence.
- Reviews follow Leitner boxes (1/2/4/7/14 days); the coverage badge targets 98% known words (Webb / Laufer).

### 💬 TALK

- Native speech-to-speech (Gemini Live) via ephemeral tokens — the API key never leaves the server.
- Six 12-minute chats per block, breaks after chats 2 & 4; a half-duplex echo gate mutes the mic while the AI speaks.
- Every turn shows **exactly 3 chips** (reply / question / level-up): tool call → strict-JSON fallback → canned, so the invariant holds even offline.
- Seven scenario packs (~250 briefs, tiers 1–4) from small talk to negotiation; a weighted draw resurfaces weak spots from your ratings and debriefs. Sessions journal to JSONL.

## Sources & credits

| Material | Source |
|---|---|
| Sentence deck (9,612 lines) | Derived from [orgtre/top-open-subtitles-sentences](https://github.com/orgtre/top-open-subtitles-sentences) — the ~10k most frequent English sentences — filtered by `tools/filter_sentences.py`. Upstream license & citation apply. |
| Books | **Bring your own** — any PDF you have the right to read → `$STORE_PATH/books/`. Public-domain libraries: [Internet Archive](https://archive.org/) · [Project Gutenberg](https://www.gutenberg.org/). |
| Speech audio | [edge-tts](https://pypi.org/project/edge-tts/) — DRILL `en-GB-RyanNeural` · READ `en-GB-SoniaNeural` |
| Conversation AI | Google Gemini (Live API + Flash-Lite) |
| Free dictionary | [dictionaryapi.dev](https://dictionaryapi.dev/) (raced with Gemini, cached locally) |
| PDF engine | [pdf.js](https://mozilla.github.io/pdf.js/) (Mozilla) |

- The deck is film/TV dialogue: everyday informal speech, occasional profanity.

## Project layout

```
app/          pages (/, read, drill, talk) + API routes
components/   session orchestrator, key-help (?/F1), transcript, chips, break ring
lib/          client (Live WS, mic, player) · server (store, dict, vocab) · shared (plan, pacer, prompts)
data/         corpus/sentences.txt (the deck) + configs · packs/ (7 conversation packs)
tools/        week_plan.py · drill_audio.py · measure_audio.py · book_audio.py · voice_pick.py
              filter_sentences.py · extract_book_text.mjs · selftests · clean.sh
```

## Data & privacy

- Everything stays on your machine; generated and personal files are gitignored, created lazily.
- `data/progress.json` is tracked — keep it dirty locally or `git checkout` it before committing.
- `tools/clean.sh` clears generated data (SAFE / DEEP). Books and audio never enter the repo.

## Development

```bash
npm run typecheck
npm run pacer:selftest && npm run plan:check && npm run plan:selftest \
  && npm run measure:selftest && npm run assist:selftest && npm run drill:audio:selftest
```

Six suites, no network and no API key. The two mirror checks (`pacer:selftest`, `plan:check`)
transpile the repo's own TypeScript, so run `npm ci` first; the Python suites are stdlib-only.
Scripts, configuration and troubleshooting: **[SETUP.md](SETUP.md)**.

## License

MIT © 2026 James Antony. see [LICENSE](LICENSE).
