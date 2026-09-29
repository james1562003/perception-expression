#!/bin/sh
# clean.sh — remove everything that is *generated*, leaving only source + your data.
#
#   sh tools/clean.sh              safe: deps, build output, derived artifacts
#   sh tools/clean.sh --dry-run    print what would go, touch nothing
#   sh tools/clean.sh --deep       + regenerable-but-expensive (measured audio durations)
#   sh tools/clean.sh --personal   + learner data & local config (NOT regenerable — asks first)
#   sh tools/clean.sh --all        = --deep --personal
#
# Invariant: a git-tracked file is never removed. .git is never removed.
# npm run clean · npm run clean:dry · npm run clean:all
set -eu

cd "$(dirname "$0")/.."
ROOT=$(pwd)

DRY=0; DEEP=0; PERSONAL=0; ASSUME_YES=0
for arg in "$@"; do
  case "$arg" in
    -n|--dry-run) DRY=1 ;;
    --deep)       DEEP=1 ;;
    --personal)   PERSONAL=1 ;;
    --all)        DEEP=1; PERSONAL=1 ;;
    -y|--yes)     ASSUME_YES=1 ;;
    -h|--help)    sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "unknown flag: $arg (try --help)" >&2; exit 2 ;;
  esac
done

# ── safe: installed or derived, always rebuildable from source ────────────────
SAFE="
node_modules
.next
out
build
dist
coverage
tsconfig.tsbuildinfo
next-env.d.ts
.DS_Store
data/journal
data/covers
data/corpus/week_plan.json
data/corpus/slices
data/corpus/import_dropped.jsonl
data/corpus/import_stats.json
reports
"
# ── deep: derived, but costs a full re-measure of $STORE_PATH/audio ───────────
DEEP_LIST="
data/corpus/audio_durations.json
"
# ── personal: your data and machine config. Never regenerable. ────────────────
PERSONAL_LIST="
.env
.env.local
data/packs-local
data/vocab.json
data/talk_history.jsonl
data/reading_log.jsonl
data/backups
"

# The guard only works inside a git work tree; say so loudly instead of
# silently treating every tracked file as removable.
GIT_OK=0
if command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  GIT_OK=1
fi

is_tracked() {  # $1 = path
  [ "$GIT_OK" = 1 ] || return 1
  if [ -d "$1" ]; then
    [ -n "$(git ls-files -- "$1" 2>/dev/null | head -1)" ] && return 0
    return 1
  fi
  git ls-files --error-unmatch -- "$1" >/dev/null 2>&1
}

LIST="$SAFE"
if [ "$DEEP" = 1 ]; then LIST="$LIST $DEEP_LIST"; fi
if [ "$PERSONAL" = 1 ]; then
  if [ "$ASSUME_YES" != 1 ] && [ "$DRY" != 1 ]; then
    printf '\n--personal deletes learner data and local config that CANNOT be rebuilt:\n'
    printf '  %s\n' $PERSONAL_LIST
    printf '\nType YES to continue: '
    read -r answer
    [ "$answer" = "YES" ] || { echo "aborted, nothing removed"; exit 1; }
  fi
  LIST="$LIST $PERSONAL_LIST"
fi

removed=0; kept=0; freed=0
say() { [ "$DRY" = 1 ] && echo "  would remove  $1" || echo "  removed       $1"; }

echo "clean · $ROOT · dry-run=$DRY deep=$DEEP personal=$PERSONAL"
if [ "$GIT_OK" != 1 ]; then
  echo "  note: not a git work tree — the 'never delete a tracked file' guard is INACTIVE"
fi
for p in $LIST; do
  [ -e "$p" ] || continue
  if is_tracked "$p"; then
    echo "  KEPT (tracked) $p"; kept=$((kept + 1)); continue
  fi
  size=$(du -sk "$p" 2>/dev/null | cut -f1 || echo 0)
  say "$p  (${size} KB)"
  freed=$((freed + size))
  [ "$DRY" = 1 ] || rm -rf "$p"
  removed=$((removed + 1))
done

echo
echo "removed $removed path(s), kept $kept tracked path(s), ~$((freed / 1024)) MB"
echo "untouched by design: .git · data/corpus/sentences.txt (the master) · data/corpus/sentences_raw.txt"
echo "  · data/corpus/{drill,read,talk}_config.json · data/corpus/import_rules.json · data/progress.json"
if [ "$PERSONAL" != 1 ]; then
  echo "  · .env.local · data/packs-local/ · data/vocab.json · data/talk_history.jsonl"
  echo "  · data/reading_log.jsonl · data/backups/  (use --personal to clear)"
fi
if [ "$DEEP" != 1 ]; then
  echo "  · data/corpus/audio_durations.json  (use --deep to clear; needs a re-measure)"
fi

if [ "$DRY" = 1 ]; then
  echo; echo "dry run — nothing was deleted"
else
  echo; echo "next: npm install   (node_modules is gone: typecheck/build/plan:check need it)"
  echo "      npm run plan  (regenerates week_plan.json + reports/ from live N — python only)"
  if [ "$DEEP" = 1 ]; then echo "      npm run measure  (re-measure the deck's MP3 durations)"; fi
fi

exit 0
