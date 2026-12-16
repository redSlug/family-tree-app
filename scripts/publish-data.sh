#!/bin/bash
# Publishes the family data to the live site: builds the per-audience files from ../family-tree-data, then uploads them (and any new
# photos) to the private R2 bucket with your own Cloudflare login. Run it yourself from the app folder:  bash scripts/publish-data.sh
# Photos already in the bucket are left alone; pass names of new media files as arguments to upload them too, e.g.
#   bash scripts/publish-data.sh marriage-1900-jane-doe
# Pass --places to also upload every picture of the Places view (out/media/loc-*), e.g. after adding captures to locations.json.
set -euo pipefail
cd "$(dirname "$0")/.."
BUCKET=family-tree-data
PLACES=0
NAMES=()
for a in "$@"; do if [ "$a" = "--places" ]; then PLACES=1; else NAMES+=("$a"); fi; done
DATA_DIR=../family-tree-data npm run layers
# The private Worker works out each person's view from these files (locations.json is optional), so they are what must be in the bucket.
DATA=../family-tree-data
ls out/media | sed 's|^|media/|' | node -e 'const l=require("fs").readFileSync(0,"utf8").split("\n").filter(Boolean);console.log(JSON.stringify(l))' > out/media-files.json
for f in "$DATA/family.json" "$DATA/scopes.json" "$DATA/history.json" "$DATA/locations.json" out/media-files.json out/media-info.json; do
  [ -f "$f" ] || { echo "skipping $(basename "$f") (not there)"; continue; }
  echo "uploading $(basename "$f")"
  npx wrangler r2 object put "$BUCKET/$(basename "$f")" --file "$f" --content-type application/json --remote
done
# Which data repo commit is live, shown in Settings as the data build.
printf '{"commit":"%s"}\n' "$(git -C "$DATA" rev-parse --short HEAD)" > out/data-version.json
npx wrangler r2 object put "$BUCKET/data-version.json" --file out/data-version.json --content-type application/json --remote
if [ "$PLACES" = 1 ]; then
  for f in out/media/loc-*.webp; do
    [ -f "$f" ] || continue
    NAMES+=("$(basename "$f" | sed -e 's/\.thumb\.webp$//' -e 's/\.webp$//')")
  done
fi
for name in $(printf '%s\n' "${NAMES[@]+"${NAMES[@]}"}" | sort -u); do
  [ -f out/media/"$name".webp ] || { echo "missing out/media/$name.webp"; exit 1; }
  for f in out/media/"$name".webp out/media/"$name".thumb.webp; do
    [ -f "$f" ] || continue # portraits have no thumbnail
    echo "uploading media/$(basename "$f")"
    npx wrangler r2 object put "$BUCKET/media/$(basename "$f")" --file "$f" --content-type image/webp --remote
  done
done
echo "Done. Reload the site (the Worker caches views for up to a minute)."
