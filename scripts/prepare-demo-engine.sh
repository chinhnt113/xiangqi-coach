#!/usr/bin/env bash
# Copies the Pikafish WASM build, its split net and the ffish-es6 rules WASM into demo/engine/ (gitignored).
# Usage: scripts/prepare-demo-engine.sh
# PIKAFISH_WASM_DIR picks the source directory; it defaults to engine-bin/wasm, the output of scripts/build-pikafish-wasm.sh.
set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
src_dir="${PIKAFISH_WASM_DIR:-$repo_root/engine-bin/wasm}"
out_dir="$repo_root/demo/engine"

if [[ ! -f "$src_dir/net-manifest.json" ]]; then
  echo "No Pikafish WASM build in '$src_dir'. Set PIKAFISH_WASM_DIR to a directory with pikafish.js, pikafish.wasm, net-manifest.json and the net parts." >&2
  exit 1
fi

# The manifest lists the net part file names; they contain no spaces, so word splitting is safe (bash 3.2 on macOS has no mapfile).
parts=($(grep -oE 'pikafish\.nnue\.part-[a-z]+' "$src_dir/net-manifest.json" || true))
if [[ ${#parts[@]} -eq 0 ]]; then
  echo "net-manifest.json in '$src_dir' lists no net parts" >&2
  exit 1
fi

mkdir -p "$out_dir"
for file in pikafish.js pikafish.wasm net-manifest.json "${parts[@]}"; do
  cp "$src_dir/$file" "$out_dir/$file"
done
# ffish-es6 (rules oracle) loads ffish.wasm through locateFile('engine/ffish.wasm'); esbuild bundles only its JS.
ffish_wasm="$repo_root/node_modules/ffish-es6/ffish.wasm"
if [[ ! -f "$ffish_wasm" ]]; then
  echo "Missing $ffish_wasm: run npm install" >&2
  exit 1
fi
cp "$ffish_wasm" "$out_dir/ffish.wasm"
# GPL license text linked from the demo page, when the build ships it.
if [[ -f "$src_dir/COPYING.txt" ]]; then cp "$src_dir/COPYING.txt" "$out_dir/"; fi

echo "Demo engine ready in $out_dir (${#parts[@]} net parts, ffish.wasm)"
