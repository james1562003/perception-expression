#!/usr/bin/env python3
"""voice_pick.py — audition edge-tts voices for READ assist, then pick one.

  python3 tools/voice_pick.py                  # every English voice → sample mp3s
                                               #   + $STORE/book-audio/_voices/index.html
  python3 tools/voice_pick.py --locale en-GB   # only one locale (en-US, en-AU, ...)
  python3 tools/voice_pick.py --list           # print candidates, synthesize nothing
  python3 tools/voice_pick.py --set en-GB-LibbyNeural
                                               # save the pick to book-audio/voice.json

Open the generated index.html in a browser, A/B the players, then --set the
winner. book_audio.py voice precedence: --voice flag > book-audio/voice.json >
built-in default (en-GB-SoniaNeural). Voices already batched into a book keep
their voice (hashes are per-voice); the pick applies to future downloads.

Requires: pip install edge-tts
"""
import argparse
import asyncio
import html
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from book_audio import resolve_root  # noqa: E402  (same store resolution)

try:
    import edge_tts
except ImportError:  # pragma: no cover
    print("edge-tts is not installed: pip install edge-tts")
    sys.exit(1)

# Representative book prose: statement, dialogue, dash aside, question —
# enough prosody to tell voices apart in one listen.
SAMPLE = (
    "The room went quiet when she finally looked up. "
    "\u201cYou came back,\u201d she said, neither pleased nor sorry. "
    "Outside, the rain had stopped \u2014 but the street still shone, "
    "as if the whole city had been rinsed and left out to dry in the dark. "
    "Would he speak first, or would she?"
)

PAGE = """<!doctype html><meta charset="utf-8"><title>assist voices</title>
<style>
 body{{background:#0b0b0b;color:#eee;font:14px/1.5 system-ui;margin:40px auto;max-width:720px}}
 h1{{font-size:20px;letter-spacing:2px}} p{{color:#999}}
 .row{{display:flex;align-items:center;gap:14px;padding:10px 0;border-top:1px solid #222}}
 .name{{min-width:230px}} .name b{{font-size:14px}} .name span{{color:#888;font-size:12px}}
 audio{{height:32px}}
</style>
<h1>READ ASSIST VOICES</h1>
<p>Same sample prose in every voice. Pick one, then run:<br>
<code>python3 tools/voice_pick.py --set &lt;ShortName&gt;</code></p>
{rows}
"""


async def candidates(locale: str):
    voices = await edge_tts.list_voices()
    out = [v for v in voices if v["Locale"].startswith(locale)]
    return sorted(out, key=lambda v: (v["Locale"], v["ShortName"]))


async def audition(vs, out_dir: str):
    os.makedirs(out_dir, exist_ok=True)
    for i, v in enumerate(vs, 1):
        path = os.path.join(out_dir, f"{v['ShortName']}.mp3")
        if not os.path.exists(path):
            await edge_tts.Communicate(SAMPLE, v["ShortName"]).save(path)
            await asyncio.sleep(0.2)  # politeness, same house rule as book_audio
        print(f"  {i:2}/{len(vs)} {v['ShortName']}")
    rows = []
    for v in vs:
        rows.append(
            f"<div class=row><div class=name><b>{html.escape(v['ShortName'])}</b><br>"
            f"<span>{html.escape(v['Locale'])} · {html.escape(v['Gender'])}</span></div>"
            f"<audio controls src=\"{html.escape(v['ShortName'])}.mp3\"></audio></div>"
        )
    page = os.path.join(out_dir, "index.html")
    with open(page, "w", encoding="utf-8") as f:
        f.write(PAGE.format(rows="\n".join(rows)))
    return page


async def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--locale", default="en", help="locale prefix filter (default: en)")
    ap.add_argument("--list", action="store_true", help="print candidates only")
    ap.add_argument("--set", metavar="SHORTNAME", help="save this voice to book-audio/voice.json")
    ap.add_argument("--store", default=None)
    args = ap.parse_args()

    store = resolve_root(args.store)
    base = os.path.join(store, "book-audio")
    vs = await candidates(args.locale)
    if not vs:
        print(f"no voices for locale prefix {args.locale!r}")
        return 1

    if args.list:
        for v in vs:
            print(f"{v['ShortName']:<34} {v['Locale']:<8} {v['Gender']}")
        return 0

    if args.set:
        if args.set not in {v["ShortName"] for v in vs}:
            allv = await candidates("")
            if args.set not in {v["ShortName"] for v in allv}:
                print(f"unknown voice {args.set!r} — see --list")
                return 1
        os.makedirs(base, exist_ok=True)
        with open(os.path.join(base, "voice.json"), "w", encoding="utf-8") as f:
            json.dump({"voice": args.set}, f)
        print(f"saved pick: {args.set} → {os.path.join(base, 'voice.json')}")
        print("book_audio.py will use it for future downloads (--voice still overrides).")
        print("Books already batched keep their voice; delete <slug>/audio.json to re-batch one.")
        return 0

    print(f"auditioning {len(vs)} voices for locale {args.locale!r} …")
    page = await audition(vs, os.path.join(base, "_voices"))
    print(f"\nopen in your browser:  {page}")
    print("then:                  python3 tools/voice_pick.py --set <ShortName>")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
