#!/usr/bin/env bash
# Refresh a class board's share images (og:image tall, twitter:image wide).
# Screenshots the live page's #card-tall / #card-wide and stores the JPEGs in
# KV (hopeai-og:<class>:<shape>), not the repo: they show real class numbers.
#   bash scripts/share-cards.sh lv236
set -euo pipefail
SLUG="${1:?usage: share-cards.sh <class slug>}"
BASE="${PUBLIC_URL:-https://hope-ai.lossless-group.workers.dev}/m/$SLUG"
KV=73acee21db614c2b9551189b25a23e57
CH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
OUT="$(mktemp -d)"
shoot() { "$CH" --headless=new --disable-gpu --hide-scrollbars --virtual-time-budget=8000 --window-size="$2" --screenshot="$OUT/$1.png" "$BASE#card-$1" 2>/dev/null; }
shoot tall 1080,1440
shoot wide 1200,630
for s in tall wide; do
  sips -s format jpeg -s formatOptions 88 "$OUT/$s.png" --out "$OUT/$s.jpg" >/dev/null
  npx wrangler kv key put "hopeai-og:$SLUG:$s" --path "$OUT/$s.jpg" --namespace-id "$KV" --remote >/dev/null
done
echo "Updated $BASE/og-tall.jpg and og-wide.jpg (previews in $OUT). Telegram caches link previews; send the link to @WebpageBot to refresh one."
