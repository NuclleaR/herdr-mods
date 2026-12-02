#!/usr/bin/env bash
# Build the release assets: one <mod>.tar.gz per mod (its lib files copied in),
# patches.tar.gz (patches/ and lib/ for the clones hm builds), index.json with
# every mod-info.json and every asset's sha256, plus install.sh and hm.
#   scripts/package.sh v0.1.0 dist
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
version="${1:?version, e.g. v0.1.0}"
out="$(mkdir -p "${2:?output folder}" && cd "$2" && pwd)"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }

for dir in "$ROOT"/mods/*/; do
    name="$(basename "$dir")"
    mkdir -p "$stage/mods"
    cp -R "$dir" "$stage/mods/$name"
    while IFS= read -r file; do
        cp "$ROOT/lib/$file" "$stage/mods/$name/"
    done < <(jq -r '.lib // [] | .[]' "$dir/mod-info.json")
    tar -czf "$out/$name.tar.gz" -C "$stage" "mods/$name"
done
tar -czf "$out/patches.tar.gz" -C "$ROOT" patches lib
cp "$ROOT/install.sh" "$ROOT/cli/hm" "$out/"

assets='{}'
for file in "$out"/*.tar.gz "$out/hm"; do
    assets="$(jq --arg f "$(basename "$file")" --arg s "$(sha256 "$file")" '. + {($f): $s}' <<< "$assets")"
done
jq -n --arg v "$version" --argjson assets "$assets" \
    '{version: $v, mods: (reduce inputs as $m ({}; . + {(input_filename | split("/")[-2]): $m})), assets: $assets}' \
    "$ROOT"/mods/*/mod-info.json > "$out/index.json"
echo "Packaged $version into $out"
