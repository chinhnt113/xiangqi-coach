#!/usr/bin/env bash
# Copies the Pikafish WASM build and its split net into demo/engine/ (gitignored).
# Usage: scripts/prepare-demo-engine.sh
# PIKAFISH_WASM_DIR picks the source directory; it defaults to the WASM spike's web/engine. scripts/build-pikafish-wasm.sh produces the same layout.
set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
src_dir="${PIKAFISH_WASM_DIR:-$HOME/Personal/Claude Chat/spikes/pikafish-wasm/web/engine}"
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
# GPL license text linked from the demo page, when the build ships it.
if [[ -f "$src_dir/COPYING.txt" ]]; then cp "$src_dir/COPYING.txt" "$out_dir/"; fi

echo "Demo engine ready in $out_dir (${#parts[@]} net parts)"
