# Three shipped edits, for the intent director's test

Sent 2026-12-03 by the local Claude session that edits Seb and Michelle's TRYBE videos, from its folders:

- 204: edits/2026-11-22-204-before-and-after-users-cut
- K55: kingsloot/edits/2026-12-02-k55-i-dont-need-anything
- Movira M01: movira/edits/2026-11-24-m01, v1-clean (the creator's pick) and v2-then-vs-now

How to read them:

- **The words files:** `*-words.txt` hold "text start end" in seconds, one word per item, separated by " | ". These are the times on the final cut.
- **The edits:** `*-edit.json` are minified. File paths are cut to file names, and captions are left out, because they are built from the words. Times are in frames at 30 fps, and "from" is a title's first frame.
- **204:** its words spell NOBL "Noble", the voice spelling; the captions write NOBL. Its titles have no "style": that is the plain title from before the kit.
- **K55:** "KingsLoot.com." is one merged word. Its timing is a known slip: the hook title started at 1.4 s, and the strike's turn came 1.3 s before "So" (spec section 10.2).
- **Movira:** v1-clean and v2 share one words file.
