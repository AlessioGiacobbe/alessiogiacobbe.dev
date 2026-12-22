#!/bin/sh
# cv/en.html, cv/it.html -> public/*.pdf (needs Google Chrome; run from anywhere)
set -e
cd "$(dirname "$0")"
pdf() {
  tmp=$(mktemp -d)
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --user-data-dir="$tmp" --no-first-run \
    --no-pdf-header-footer --print-to-pdf="$PWD/../public/$2" "file://$PWD/$1" 2>/dev/null
  rm -rf "$tmp"
}
pdf en.html "Alessio Giacobbe CV.pdf" & a=$!
pdf it.html "Alessio Giacobbe CV (IT).pdf" & b=$!
wait $a; wait $b
