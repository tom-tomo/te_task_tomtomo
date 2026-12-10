#!/usr/bin/env bash
# Copy the latest KLA6 (github.com/tom-tomo/kla6) into backend/vendor/k6studio.
# Usage: ./scripts/sync-kla6.sh /path/to/kla6
set -euo pipefail
src="${1:?path to a kla6 checkout}"
dest="$(cd "$(dirname "$0")/.." && pwd)/backend/vendor"
rm -rf "$dest/k6studio"
cp -R "$src/k6studio" "$dest/k6studio"
find "$dest/k6studio" -name __pycache__ -prune -exec rm -rf {} +
cp "$src/THIRD-PARTY-NOTICES.md" "$dest/KLA6-THIRD-PARTY-NOTICES.md"
echo "Vendored from github.com/tom-tomo/kla6 at commit $(git -C "$src" rev-parse --short HEAD). Do not edit here: change KLA6, then re-copy k6studio/ (see scripts/sync-kla6.sh)." > "$dest/README.md"
echo "KLA6 synced from $(git -C "$src" rev-parse --short HEAD)"
