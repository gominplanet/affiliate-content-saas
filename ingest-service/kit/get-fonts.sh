#!/bin/sh
# © 2026 Gominplanet / MVP Affiliate — proprietary & confidential.
# The look kit's fonts into kit/fonts (the list is kit/fonts.txt). Run when the
# video server's image is built; a font that cannot be fetched is said, and
# kit-render.js reports it on /health instead of drawing in a fallback font
# without a word.
set -u
cd "$(dirname "$0")"
mkdir -p fonts
grep -v '^#' fonts.txt | grep -v '^$' | while IFS='|' read -r family weight file src; do
  if [ -s "fonts/$file" ]; then continue; fi
  curl -fsSL --max-time 60 "https://raw.githubusercontent.com/google/fonts/main/$src" -o "fonts/$file" \
    || { echo "WARN: look kit font $family could not be fetched"; rm -f "fonts/$file"; }
done
ls fonts
