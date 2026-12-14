#!/usr/bin/env bash
# Build from a committed revision, including shared assets outside frontend/.
set -euo pipefail
cd "$(dirname "$0")/../.."
revision=$(git rev-parse --verify HEAD)
build=$(mktemp -d "${TMPDIR:-/tmp}/jiuguan-release.XXXXXXXX")
git archive "$revision" backend frontend prototype/style.css prototype/tavern-hero.webp | tar -x -C "$build"
cd "$build"
mvn -f backend/pom.xml "$@" package
jar=(backend/target/*.jar)
for file in prototype/{style.css,tavern-hero.webp} frontend/{index.html,admin.html,*.css,*.js}; do
  test -s "$file"
  unzip -p "${jar[0]}" "BOOT-INF/classes/static/${file##*/}" | cmp - "$file" || {
    echo "Missing or mismatched release asset: $file" >&2
    exit 1
  }
done
echo "Verified $revision: $build/${jar[0]}"
