# SETUP — install, configure & run english-loop

**english-loop v3.3** · every step to get the app running, written for people with no coding experience.
What the project is and how it works: [README](README.md).

**Time:** ~15 min to a running app · +20 min for books · +2–6 h unattended for the full DRILL audio deck.

**Contents:** [AI-assisted install](#0-ai-assisted-install) · [Requirements](#1-requirements) · [Install](#2-install) · [Verify](#3-verify) · [Store folder](#4-store-folder) · [DRILL audio](#5-drill-audio) · [READ books](#6-read-books) · [Using LOOP](#7-using-loop) · [Own corpus](#8-own-corpus) · [Configuration](#9-configuration) · [Scripts](#10-scripts) · [Data & cleanup](#11-data--cleanup) · [Production](#12-production) · [Troubleshooting](#13-troubleshooting) · [Reset](#14-reset)

---

## 0. AI-assisted install

Copy the prompt below into any AI assistant (ChatGPT, Claude, Gemini, or a coding agent), and answer its first question. The assistant gives you commands to run and reads your output; it cannot touch your computer unless it is an agent with terminal access. **Never paste your API key into a chat** — it goes in `.env.local` only.

    Help me install and run a project on my computer. I am not a programmer.

    PROJECT URL: https://github.com/james1562003/perception-expression/tree/main/english-loop

    GROUND TRUTH — use these facts, do not guess:
    - english-loop: local-first English training app. Next.js 16 + React 19 + TypeScript.
      No database; all state is plain files under data/.
    - Node.js 20.19+ required. package.json says ">=20" but pdfjs-dist needs
      >=20.19.0 || >=22.13.0 || >=24. Recommend current Node LTS.
    - Python 3.9+ only for scripts in tools/ (stdlib, except optional edge-tts).
    - Install: npm ci
    - Configure: copy .env.example to .env.local, set GEMINI_API_KEY
      (from https://aistudio.google.com/apikey — server-only key).
    - Optional STORE_PATH: ABSOLUTE path to a folder OUTSIDE the repo containing
      books/ (PDFs) and audio/ (drill MP3s). "~" is not expanded.
    - Start: npm run dev → http://localhost:3000
    - Modes: READ (/read PDFs), DRILL (/drill sentences), TALK (/talk live voice).
      The app runs without a store, audio or key; those features degrade gracefully.
    - Optional DRILL audio, in this order: pip install edge-tts →
      npm run drill:audio (~9,612 MP3s, hours, resumable) → npm run measure → npm run plan.
      npm run assist:audio is a DIFFERENT tool (READ book audio).
      If drill:audio is missing, run: python3 tools/drill_audio.py
    - Verify: npm run typecheck, then selftests pacer:selftest, plan:check, plan:selftest,
      measure:selftest, assist:selftest, drill:audio:selftest (no network, no API key).

    RULES:
    1. FIRST ask my operating system (Windows/macOS/Linux) and whether Node and Python
       are installed. Wait for my answer before giving commands.
    2. Then ONE step at a time: exact command, where to run it, what success looks like,
       what to do if it fails. Then STOP and wait for my output.
    3. Never give a long list of commands. Never assume a step succeeded.
    4. Plain language; explain any technical term in one sentence.
    5. Windows: use `python` if `python3` fails, `copy` instead of `cp`,
       `python -m pip` if `pip` is missing.
    6. On failure, ask for the FULL error text before proposing a fix.
    7. If you can read the repo, prefer its README.md and SETUP.md. If not, say so and
       use the facts above.
    8. Do not invent scripts, flags or filenames. Give a command that reveals the answer
       (`npm run` lists scripts, `node --version`).
    9. Never ask me to paste my API key into the chat.
    10. If you can run commands on my machine, show each one and ask permission first.
    11. The app opening at http://localhost:3000 is success. Books, drill audio and TALK
        are optional — ask whether I want them.

    KNOWN TRAPS — warn me proactively:
    - Node < 20.19 → EBADENGINE warnings, possibly broken PDF reader.
    - Editing .env.local requires restarting npm run dev.
    - STORE_PATH must be absolute and outside the repo.
    - Port 3000 busy → npm run dev -- -p 3001
    - TALK needs mic permission AND a secure context: http://localhost works,
      http://192.168.x.x from another device does not (needs HTTPS).
    - Some sentences contain characters Windows forbids in filenames; a Windows store
      may leave a few DRILL lines silent. Linux/macOS avoids this.
    - An error saying "run: python3 tools/import_corpus.py" names a stale tool.
      The real one is tools/filter_sentences.py.
    - Never suggest `npm run clean:all` — it deletes personal data and .env.local.

    Start by asking my operating system.

---

## 1. Requirements

| Tool | Version | Why | Get it |
|---|---|---|---|
| Node.js | **20.19+** (22.13+ fine) | runs the app | <https://nodejs.org> — LTS installer |
| Python | 3.9+ | scripts in `tools/` | <https://python.org> — Windows: tick **Add python.exe to PATH** |
| Gemini API key | — | TALK; faster dictionary | <https://aistudio.google.com/apikey> |
| Browser | current Chrome/Edge/Firefox/Safari | UI + microphone | — |

`package.json` declares `node >= 20`, but `pdfjs-dist@5` requires `>=20.19.0 || >=22.13.0 || >=24`. On Node 20.0–20.18 expect `EBADENGINE` warnings and a possibly broken PDF reader.

Verify in a terminal:

    node --version      # v20.19.0 or higher
    npm --version       # 10.x or higher
    python3 --version   # Python 3.9+

**Windows:** if `python3` is not recognised, use `python` everywhere below; if `pip` is not recognised, use `python -m pip`.

What each feature needs — you can stop after any row:

| Feature | Needs |
|---|---|
| Menu, DRILL (text only, auto-advancing) | the app |
| DRILL spoken echo | store + `edge-tts` + `drill:audio` |
| Real time estimates | `measure` (after audio exists) |
| READ shelf, reading, page memory | store with `books/*.pdf` |
| READ dictionary | network; key optional (a keyless free dictionary is raced in parallel) |
| READ silent pacer | `assist:extract` only |
| READ voice assist | `assist:extract` + `assist:audio` |
| TALK | `GEMINI_API_KEY` + microphone + secure context ([§12](#12-production)) |

---

## 2. Install

**Step 1 — get the code.** Download **Code → Download ZIP** and unzip, or `git clone <repo-url>`.

**Step 2 — open a terminal inside the project folder** (the one containing `package.json`):

- **Windows:** open the folder in Explorer, click the address bar, type `cmd`, Enter.
- **macOS:** Terminal → type `cd ` (with a space), drag the folder in, Enter.
- **Linux:** right-click the folder → Open in Terminal.

**Step 3 — install dependencies** (1–5 min, needs internet):

    npm ci

Expect a summary like `added 60 packages` and a new `node_modules/`.

**Step 4 — create your settings file:**

    cp .env.example .env.local

Windows cmd: `copy .env.example .env.local` · PowerShell: `Copy-Item .env.example .env.local`

**Step 5 — add your key.** Go to <https://aistudio.google.com/apikey>, sign in, **Create API key**, copy it (starts with `AIza…`). Open `.env.local` in any text editor and set:

    GEMINI_API_KEY=AIza_paste_your_real_key_here

No quotes, no spaces around `=`. The key is server-only; TALK connects with short-lived ephemeral tokens. The free tier is enough to try TALK.

Optional now, required for books and audio — the **absolute** path to a folder outside the repo (`~` is not expanded):

    STORE_PATH=/home/you/loop-store

Windows example: `STORE_PATH=C:\Users\you\loop-store`

**Step 6 — start:**

    npm run dev

Open **<http://localhost:3000>** — the LOOP menu with READ · DRILL · TALK.

- Stop: `Ctrl + C`. Start again later: terminal in the folder → `npm run dev`.
- Port busy: `npm run dev -- -p 3001`.
- Restart after any `.env.local` change; env is not hot-reloaded.

DRILL and READ open immediately. DRILL without audio displays sentences and auto-advances; READ shows `No PDFs found` until you add a store.

---

## 3. Verify

    npm run typecheck
    npm run pacer:selftest && npm run plan:check && npm run plan:selftest \
      && npm run measure:selftest && npm run assist:selftest && npm run drill:audio:selftest

| Suite | Proves |
|---|---|
| `typecheck` | the TypeScript tree compiles under strict mode |
| `pacer:selftest` | READ pacing maths (measured duration wins, rate folds, dial reachability) |
| `plan:check` | `lib/shared/plan.ts` and `tools/week_plan.py` produce identical plans |
| `plan:selftest` | week-plan maths and rounding |
| `measure:selftest` | MP3 duration parsers (incl. edge-tts's 24 kHz MPEG-2 profile) |
| `assist:selftest` | TTS text aligner |
| `drill:audio:selftest` | DRILL filename rule, corpus read, store precedence |

No network, no API key. `pacer:selftest` and `plan:check` transpile the repo's TypeScript, so run `npm ci` first; the Python suites are stdlib-only. If `drill:audio:selftest` is a missing script, add the two entries in [§5](#5-drill-audio).

---

## 4. Store folder

Books and audio live outside the repo, so a fresh clone stays small and your library survives reinstalls.

    loop-store/
    ├── books/          # your .pdf files      → READ shelf
    ├── audio/          # sentence .mp3 files  → DRILL echo
    └── book-audio/     # generated by the tools
        └── <slug>/
            ├── manifest.json   # sentence split + span ranges (assist:extract)
            ├── audio.json      # durations + word-boundary marks (assist:audio)
            └── <sha1>.mp3      # one file per sentence

Create `books/` and `audio/` yourself; `book-audio/` is generated. Set `STORE_PATH` in `.env.local` to the folder's absolute path and restart `npm run dev`.

Store-aware tools resolve in this order: `--store /path` → `$STORE_PATH` → `STORE_PATH=` in `.env.local`, then `.env`. Relative values resolve against the repo root.

**DRILL filenames are a contract:** the sentence text with `/` and `\` replaced by `-`, plus `.mp3` — e.g. `I'm on my way..mp3`. Punctuation, spaces and case are preserved. `drill_audio.py`, `lib/server/store.ts` and the player share this rule; renaming files breaks playback.

**Windows:** some sentences contain `<>:"|?*`, which Windows forbids in filenames. `drill_audio.py` warns and those sentences fail on a Windows store. Keep the store on Linux/macOS for a complete deck.

Check what the tools see (no writes, no network):

    npm run drill:audio -- --dry-run

---

## 5. DRILL audio

Install the voice tool:

    pip install edge-tts

If `pip` is not found: `python3 -m pip install edge-tts`. Isolated environment: `python3 -m venv .venv && source .venv/bin/activate && pip install edge-tts`.

`package.json` must contain these two scripts; add them to `"scripts"` if absent, or call `python3 tools/drill_audio.py …` directly instead of `npm run drill:audio -- …`:

    "drill:audio": "python3 tools/drill_audio.py",
    "drill:audio:selftest": "python3 tools/drill_audio.py --selftest",

Generate — preview, test batch, then the full deck:

    npm run drill:audio -- --dry-run    # counts missing vs existing; no writes, no network
    npm run drill:audio -- --limit 50   # 50 files to confirm voices and playback
    npm run drill:audio                 # the full deck (~9,612 files)

Voice: `en-GB-RyanNeural`. Needs internet; takes several hours. **Resumable** — stop with `Ctrl + C` and re-run; existing non-empty files are skipped and zero-byte leftovers are regenerated. Each file is written as `.tmp` then renamed, so a partial file never counts as done.

Exit codes: `0` success · `1` some sentences failed (listed) · `2` config/dependency problem · `130` interrupted.

| Flag | Effect |
|---|---|
| `--limit N` | only the first N sentences |
| `--voice NAME` | override the voice |
| `--delay S` | seconds between calls (default 0.15) |
| `--retries N` / `--timeout S` | per-sentence retries / per-attempt timeout |
| `--store PATH` / `--corpus PATH` | override store / deck for this run |

Then measure and rebuild the plan — order matters, measuring needs the MP3s:

    npm run measure   # writes data/corpus/audio_durations.json
    npm run plan      # rebuilds week_plan.json, day slices, HTML/CSV report

The DRILL startup screen now shows real audio time, time including echo gaps, and how many session rings the day needs. Until you measure, every estimate prints `—`; the app never invents minutes. `npm run plan` also writes `data/corpus/slices/<date>.jsonl` and `reports/<iso-week>/plan.{html,csv}`.

The schedule itself never depends on these artifacts: the app derives it from the live line count on every request. A stale artifact is reported as `! plan artifact: …`, not silently used.

---

## 6. READ books

Drop any PDF you have the right to read into `$STORE_PATH/books/` and reload the shelf. Titles appear as tiles; page 1 is rendered once as a cover and disk-cached. Last page read is remembered per book. Reading, word selection, the dictionary and flashcards work now — no audio needed.

Public-domain sources: [Internet Archive](https://archive.org/) · [Project Gutenberg](https://www.gutenberg.org/).

Prepare voice assist for a book:

    npm run assist:extract -- "My Book.pdf"          # text manifest → enables the silent pacer
    npm run assist:audio -- --book "My Book.pdf"     # per-sentence MP3s + word marks
    python3 tools/book_audio.py --help               # full flag list

Voice: `en-GB-SoniaNeural`. Pick another with `npm run assist:voices`.

Open the book and press `A`, then `P` to choose a pace mode ([§7](#7-using-loop)). If the HUD shows `old-marks K`, the cached word timings came from an older aligner and are refused; regenerate them:

    python3 tools/book_audio.py --book "My Book.pdf" --remarks

---

## 7. Using LOOP

Press **?** or **F1** on any screen for its full key list. **Esc** always steps back one level.

### READ

| Where | Keys |
|---|---|
| Shelf | click open · type to search · `W` words panel · `R` review due cards · `Esc` menu |
| Review card | `Space`/`Enter` reveal · `G` good (next box) · `X` again (box 0) · `Esc` list |
| Reader | `←` `→` pages (Numpad 4/6) · `T` clocks · `Esc` popup → book → shelf |
| Words | double-click or drag-select → meaning loads · `1` quick-mark · ★ save card · 🔊 hear |
| Assist | `A` on/off · `P` pace mode · `H` highlight line→word→off · `[` `]` rate · `Space` pause/resume |

Pace modes (`P` cycles) move the clock from the voice to you: **continuous** chains sentences and turns pages to the book end · **page** reads the page then stops so you re-read it yourself · **step** speaks one sentence per `Space` · **pacer** is silent, the same highlight on a silent clock. Rate dial: voice 0.80–1.25×, pacer 0.5–2.0× (persists). In step mode `Space` advances; at a page end it replays the page.

Saved words follow Leitner intervals 1/2/4/7/14 days; graduating the last box marks a word known. The coverage badge targets 98% known words. Reading runs a 66-minute session → 6-minute break ring → auto-resume; paging keys end a break early.

### DRILL

Press **Start** (or `Enter`/`Space`) — sessions start on a click because browsers block autoplay.

| Key | Action |
|---|---|
| `Space` | pause / resume · skip break |
| `←` `→` | skip within today's slice |
| `R` | replay the line |
| `Del` | remove a mastered line — N shrinks, the week re-flows, the MP3 is kept |
| `P` / `T` | progress overlay / clocks |
| `Esc` | leave fullscreen → quit to startup → menu |

The plan: day *d* (Mon=1…Sat=6) runs **L = 7−d** loops over **K = floor(N/L)** lines, always the prefix from rank 0; Sunday is recovery. With N = 9,612 that is Mon 6×1,602 … Sat 1×9,612. The frequency-ordered head collects 21 plays a week, the tail half one. Sessions lengthen across the week — Monday's slice is short head sentences, Saturday's the whole deck. Intended. Your cursor is saved, so **Start** resumes where you left off.

### TALK

Choose level (A2–C1) and voice, optionally a pack and a one-line goal, then **Start block**. Allow **microphone access**. Speak naturally; the mic is muted while Ava speaks (echo gate) and **Interrupt** takes the floor.

Every turn shows **exactly 3 chips** — reply / question / level-up. Tap one to send it as your line, or read it aloud. A block is 6 × 12-minute chats with breaks after chats 2 and 4, then a longer break.

| Where | Keys |
|---|---|
| In a chat | `T` clocks · `Esc` end block → startup → menu |
| On a break | `1`–`5` rate difficulty · `D` coaching debrief · `Enter`/`Space` skip |

Ratings and debrief tags feed a weighted scenario draw, so weak spots resurface. Silence tuning is level-aware: A2 waits 850 ms before ending your turn, C1 600 ms. Seven general-audience packs ship in `data/packs/`; personal packs in `data/packs-local/` are gitignored and listed only when `allowMaturePacks` is enabled. On a *Custom…* slot, **📖** prefills a book-club brief from your latest book and saved words (requires reading within the last 7 days).

---

## 8. Own corpus

The deck is `data/corpus/sentences.txt`: one sentence per line, rank = line number, N = line count. No schedule hardcodes a size.

    python3 tools/filter_sentences.py my_raw_list.txt --out data/corpus/sentences.txt
    npm run drill:audio && npm run measure && npm run plan

Drops subtitle credits, rip artifacts, stage directions, vocables and duplicates using `data/corpus/import_rules.json`; backs up the previous master to `data/backups/`. Only new sentences are fetched by `drill:audio`.

| Flag | Effect |
|---|---|
| *(no `--out`)* | filtered list to stdout, report to stderr |
| `--out PATH` | write here; backs up the target if it is the master |
| `--verbatim` | no filtering — unwrap legacy JSONL records to plain lines |
| `--dedupe conservative\|aggressive\|off` | override the dedupe mode |
| `--limit N` | keep only the first N survivors |
| `--audit PATH` | write dropped lines as `{line, reason, text}` JSONL |
| `--quiet` | suppress the stderr report |

Lines are written stripped and non-empty. Do not hand-edit trailing whitespace into the master — the player trims text while the audio filename rule uses the line as-is, and stray spaces desync filenames.

---

## 9. Configuration

### `.env.local`

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | — | server-only; required for TALK, used by dictionary/fallback/debrief |
| `STORE_PATH` | — | external store root |
| `SPEAKFLOW_LIVE_MODEL` | `gemini-3.8-live` | TALK speech-to-speech model |
| `SPEAKFLOW_FALLBACK_MODEL` | `gemini-3.5-flash-lite` | suggestions, dictionary, debrief |
| `SPEAKFLOW_DICT_TIMEOUT_MS` | `6000` | per-upstream dictionary budget (browser backstop 8 s) |
| `SPEAKFLOW_JOURNAL_DIR` | `./data/journal` | session journals |
| `NEXT_PUBLIC_DEFAULT_VOICE` | `Kore` | Kore, Puck, Charon, Fenrir, Aoede, Leda, Zephyr, Orus, Peri |
| `NEXT_PUBLIC_DEFAULT_LEVEL` | `B1` | A2 \| B1 \| B2 \| C1 |
| `NEXT_PUBLIC_LIVE_DEBUG` | `0` | `1` logs every Live API WebSocket message to the console |

Restart `npm run dev` after changes. Only `NEXT_PUBLIC_*` values reach the browser — never put a secret behind that prefix.

### Runtime tunables

Editable while the app runs; a missing file is regenerated from `lib/shared/defaults.ts`.

| File | Keys |
|---|---|
| `data/corpus/drill_config.json` | `sessionMinutes` 66 · `breakMinutes` 6 · `delaySecondsPerWord` 0.05 · `fontSize` 140 |
| `data/corpus/read_config.json` | `sessionMinutes` 66 · `breakMinutes` 6 · `fontSize` 140 · `assistRate` 1 |
| `data/corpus/talk_config.json` | `chatMinutes` 12 · `breakMinutes` 3 · `chatsPerBlock` 6 · `grandBreakMinutes` 6 · `breakAfterChats` [2,4] · `allowMaturePacks` |

`delaySecondsPerWord` is your echo gap: the pause after each MP3 is `0.05 × word count`. A rate dialed with `[` `]` persists in the browser and wins over `assistRate`.

Talk values are range-clamped server-side: `chatMinutes ≤ 13` (a chat must end before the 14-minute session renewal, under the API's 15-minute cap), `chatsPerBlock` 1–12, breaks 0–60 min, `breakAfterChats` filtered to valid chat indices. `allowMaturePacks: false` hides any pack not marked `general`.

---

## 10. Scripts

| Script | What it does |
|---|---|
| `dev` / `build` / `start` | dev server / production build / production server |
| `typecheck` | `tsc --noEmit`, strict |
| `clean` / `clean:dry` / `clean:all` | remove generated data — preview / SAFE / SAFE+DEEP+PERSONAL |
| `plan` / `plan:selftest` / `plan:check` | rebuild the week / maths selftest / TS↔Python mirror check |
| `pacer:selftest` | READ pacing maths selftest |
| `measure` / `measure:selftest` | probe MP3 durations / parser selftest |
| `drill:audio` / `drill:audio:selftest` | DRILL sentence MP3s (resumable) / offline checks |
| `assist:extract` | PDF → assist manifest (enables the silent pacer) |
| `assist:audio` / `assist:voices` / `assist:selftest` | READ book audio / voice picker / aligner selftest |

Pass tool flags through npm with `--`, e.g. `npm run drill:audio -- --limit 50`.

---

## 11. Data & cleanup

Everything stays on your machine. State is plain JSON/JSONL under `data/`; raw microphone audio is never persisted — only transcripts and metrics in the session journal.

**Tracked in git:** the corpus, configs, packs, and pristine seed state (`data/progress.json`, `data/vocab.json`, `data/dict-cache.json`).
**Gitignored, created lazily:** talk history, reading log, journals, covers, backups, day slices, audio durations, reports, `data/packs-local/`.

`data/progress.json` is tracked and written by drilling/reading — keep it dirty locally or `git checkout data/progress.json` before committing.

    npm run clean:dry   # print exactly what would go, touch nothing
    npm run clean       # SAFE
    npm run clean:all   # SAFE + DEEP + PERSONAL (asks you to type YES)

| Mode | Removes | Cost to rebuild |
|---|---|---|
| SAFE | `node_modules`, `.next`, build output, covers, journals, slices, plan artifacts, reports | `npm install`, `npm run plan` |
| `--deep` | `audio_durations.json` | a full `npm run measure` |
| `--personal` | `.env.local`, `data/packs-local/`, vocab, talk history, reading log, backups | **not regenerable** |

A git-tracked file is never removed and `.git` is never touched; outside a git work tree that guard is inactive and the script says so. The master deck, `sentences_raw.txt`, the config files, `import_rules.json` and `progress.json` are untouched by design.

---

## 12. Production

    npm run build
    npm start

Read before exposing it beyond your own machine:

- **`/api/session-token` is open.** It mints Gemini ephemeral tokens with no authentication (a flagged MVP simplification). Anyone who can reach it can spend your API quota. Add authentication and rate limiting, or keep it bound to localhost.
- **Microphone needs a secure context.** `getUserMedia` and `AudioWorklet` require HTTPS. `http://localhost` counts as secure; `http://192.168.x.x` does not — opening the dev server from a phone over plain HTTP silently fails TALK. Serve over HTTPS or use a tunnel.
- **The store is filesystem-local.** Books and audio stream from `$STORE_PATH` on the server; a container or PaaS deployment needs that volume mounted.
- **The key stays server-side.** Never rename `GEMINI_API_KEY` into the `NEXT_PUBLIC_` namespace.
- **Audio generation and measuring are offline CLI work**, not request-time work; run them on the machine that holds the store.

---

## 13. Troubleshooting

### Install & startup

| Symptom | Fix |
|---|---|
| `node` / `npm` not recognised | install Node LTS, reopen the terminal |
| `EBADENGINE`, PDF reader broken | upgrade Node to 20.19+ |
| `python3` not recognised (Windows) | use `python`, or reinstall with Add to PATH |
| `pip` not recognised | `python3 -m pip …` |
| Port 3000 in use | `npm run dev -- -p 3001` |
| `Module not found` after pulling | `npm ci` |
| `package-lock.json` missing | `npm install` once, then `npm ci` |

### Store & DRILL

| Symptom | Fix |
|---|---|
| `STORE_PATH not found` | set it in `.env.local` (absolute path) or pass `--store PATH` |
| `edge-tts is not installed` | `pip install edge-tts` |
| Generation interrupted | re-run `npm run drill:audio` — it resumes |
| A few sentences always fail on Windows | characters Windows forbids in filenames; use a Linux/macOS store |
| `audio unmeasured`, estimates `—` | `npm run measure`, then `npm run plan` |
| No sound at all | `npm run drill:audio -- --dry-run` to see what the tool sees |
| Progress overlay shows `no audio ×N` | those MP3s are missing/undecodable; re-run generation |
| `! plan artifact: stale N …` | `npm run plan` |
| `corpus_unavailable — run: python3 tools/import_corpus.py` | the message names a stale tool; run `python3 tools/filter_sentences.py --out data/corpus/sentences.txt` |

### READ

| Symptom | Fix |
|---|---|
| `No PDFs found` | set `STORE_PATH`, add PDFs to `books/`, restart |
| `no assist for this book` | `assist:extract` (pacer) + `assist:audio` (voice) |
| Pacer works but no voice | run `assist:audio` for that book |
| HUD `old-marks K` | `python3 tools/book_audio.py --book "B.pdf" --remarks` |
| HUD `dur-clash K` | batch vs browser duration disagree >25%; browser won — regenerate that book's audio |
| HUD `silent K (err E)` | missing files / playback errors; re-run `assist:audio` |
| Dictionary `(no meaning — …)` | check network/key, use the popup's **retry**; cached words work offline |

### TALK

| Symptom | Fix |
|---|---|
| `GEMINI_API_KEY not configured on server` | set it in `.env.local`, restart |
| `token_mint_failed` | key invalid, or model/quota unavailable to it |
| `setup timeout (10s)` | model not accessible with this key, or a rejected setup field — set `NEXT_PUBLIC_LIVE_DEBUG=1` and read the console |
| `closed before ready (code 1008)` | auth/token or policy rejection |
| `Microphone access denied` | allow the mic for this site, press Start again |
| `No microphone found` | connect one, then Start |
| Mic works on localhost only | insecure context — serve over HTTPS |
| Chips show `fallback` / `canned` | expected resilience; the 3-chip invariant holds regardless |
| Debrief shows `✗` | needs a completed chat and a working key |
| Session renews mid-chat | normal 14-minute safety net; context is carried over |

---

## 14. Reset

Keep books and progress, clear generated data:

    npm run clean:dry && npm run clean
    npm install && npm run plan

Also clear measurements (needs a full re-measure):

    sh tools/clean.sh --deep
    npm run measure

Full local reset including learner data and `.env.local` — **not recoverable**:

    npm run clean:all

Uninstall: delete the project folder. Your store folder is separate and untouched — delete it explicitly if you want the books and MP3s gone too.

---

*MIT © 2026 James Antony. See Sources & credits in the [README](README.md).*
