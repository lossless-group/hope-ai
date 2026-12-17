#!/usr/bin/env bash
# Refresh a class board's share images (og:image tall, twitter:image wide).
# Screenshots the live page's #card-tall / #card-wide and stores the JPEGs in
# KV (hopeai-og:<class>:<shape>), not the repo: they show real class numbers.
# Needs Chrome or Chromium, and sips (macOS) or ImageMagick.
#   bash scripts/share-cards.sh lv236
set -euo pipefail
SLUG="${1:?usage: share-cards.sh <class slug>}"
BASE="${PUBLIC_URL:-https://hope-ai.lossless-group.workers.dev}/m/$SLUG"
KV=73acee21db614c2b9551189b25a23e57
CH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
[ -x "$CH" ] || CH="$(command -v chromium || command -v google-chrome-stable || command -v google-chrome)"
OUT="$(mktemp -d)"
jpeg() { if command -v sips >/dev/null; then sips -s format jpeg -s formatOptions 88 "$1" --out "$2" >/dev/null; else magick "$1" -quality 88 "$2"; fi; }
# Always the dark card, whatever this computer is set to.
shoot() { "$CH" --headless=new --disable-gpu --hide-scrollbars --blink-settings=preferredColorScheme=0 --virtual-time-budget=8000 --user-data-dir="$OUT/chrome" --window-size="$2" --screenshot="$OUT/$1.png" "$BASE#card-$1" 2>/dev/null; }
shoot tall 1080,1440
shoot wide 1200,630
for s in tall wide; do
  jpeg "$OUT/$s.png" "$OUT/$s.jpg"
  npx wrangler kv key put "hopeai-og:$SLUG:$s" --path "$OUT/$s.jpg" --namespace-id "$KV" --remote >/dev/null
done
# The page adds this to the image addresses, so apps that cached the old image fetch the new one.
npx wrangler kv key put "hopeai-og:$SLUG:v" "$(date +%s)" --namespace-id "$KV" --remote >/dev/null
rm -rf "$OUT/chrome"
echo "Updated $BASE/og-tall.jpg and og-wide.jpg (previews in $OUT). Telegram caches link previews; send the link to @WebpageBot to refresh one."
