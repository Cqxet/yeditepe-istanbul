#!/usr/bin/env bash
# fizik-motoru deposundan physics-core ve vehicle-data paketlerini vendor/ altına kopyalar (değiştirmeden).
#   scripts/sync-fizik-motoru.sh ../fizik-motoru
set -euo pipefail
SRC="${1:?fizik-motoru klasörü verilmeli}"
DST="$(cd "$(dirname "$0")/.." && pwd)/vendor/fizik-motoru/packages"
for p in physics-core vehicle-data; do
  test -f "$SRC/packages/$p/package.json"
  rm -rf "$DST/$p/src"
  mkdir -p "$DST/$p"
  cp -R "$SRC/packages/$p/src" "$DST/$p/src"
  cp "$SRC/packages/$p/package.json" "$DST/$p/package.json"
done
echo "Kopyalandı. VENDOR.md içindeki commit bilgisini güncelle: $(git -C "$SRC" rev-parse HEAD 2>/dev/null || echo '?')"
