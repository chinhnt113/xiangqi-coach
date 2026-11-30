#!/usr/bin/env bash
# Reproduces the demo's Pikafish WASM engine: official Pikafish at the pinned commit, plus engine-build/pikafish-wasm.patch, compiled with Emscripten in Docker.
# Usage: PIKAFISH_NNUE=/path/to/pikafish.nnue scripts/build-pikafish-wasm.sh [out-dir]   (default out-dir: engine-bin/wasm)
# Output: pikafish.js, pikafish.wasm, COPYING.txt, the net split into 20 MB parts and net-manifest.json, the layout scripts/prepare-demo-engine.sh copies (PIKAFISH_WASM_DIR=<out-dir>).
# Needs Docker with the emscripten/emsdk:3.1.74 image (amd64; emulated on Apple Silicon, about 70 s).
set -euo pipefail

PIKAFISH_REPO=https://github.com/official-pikafish/Pikafish.git
PIKAFISH_COMMIT=0e96399168614a9b871ef236f9fe113fb33f0f6f
EMSDK_IMAGE=emscripten/emsdk:3.1.74

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
out_dir="${1:-$repo_root/engine-bin/wasm}"
src_dir="$repo_root/engine-bin/Pikafish-wasm-src"
nnue="${PIKAFISH_NNUE:?set PIKAFISH_NNUE to the pikafish.nnue to ship (scripts/build-pikafish-native.sh fetches one)}"
[[ -f "$nnue" ]] || { echo "PIKAFISH_NNUE '$nnue' does not exist" >&2; exit 1; }

# Fresh checkout of exactly the pinned commit, so the patch always applies to a clean tree.
rm -rf "$src_dir"
git init -q "$src_dir"
git -C "$src_dir" fetch -q --depth 1 "$PIKAFISH_REPO" "$PIKAFISH_COMMIT"
git -C "$src_dir" checkout -q --detach FETCH_HEAD
git -C "$src_dir" apply "$repo_root/engine-build/pikafish-wasm.patch"

mkdir -p "$out_dir"
out_dir=$(cd "$out_dir" && pwd)

# Flags follow src/Makefile's wasm32 arch (x86 SIMD compatibility layer onto SIMD128, pthreads, sloppy atomics) plus the module shape demo/pikafish-worker.js expects. INITIAL_MEMORY is 128 MB for phones.
docker run --rm --platform linux/amd64 -v "$src_dir:/pikafish" -v "$out_dir:/out" -w /pikafish "$EMSDK_IMAGE" bash -c '
  set -euo pipefail
  mapfile -t sources < <(find src -name "*.cpp" -not -path "*/universal/*" | sort)
  em++ "${sources[@]}" -Isrc -std=c++17 -O3 -funroll-loops -DNDEBUG -DIS_64BIT -DNO_PREFETCH \
    -DUSE_POPCNT -DUSE_SSE2 -msse2 -DUSE_SSSE3 -mssse3 -DUSE_SSE41 -msse4.1 -DUSE_SLOPPY_ATOMICS \
    -msimd128 -pthread -fno-exceptions \
    -sWASM=1 -sMODULARIZE=1 -sEXPORT_NAME=Pikafish -sENVIRONMENT=web,worker \
    -sEXPORTED_FUNCTIONS=_pikafish_initialize,_pikafish_command,_main,_malloc,_free \
    -sEXPORTED_RUNTIME_METHODS=cwrap,FS \
    -sINITIAL_MEMORY=128MB -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=1GB -sSTACK_SIZE=3MB \
    -sPTHREAD_POOL_SIZE=8 -sPTHREAD_POOL_SIZE_STRICT=0 -sNO_EXIT_RUNTIME=1 -sINVOKE_RUN=0 \
    -o /out/pikafish.js
'
cp "$src_dir/Copying.txt" "$out_dir/COPYING.txt"

# Split the net into 20 MB parts (static hosts such as Cloudflare Pages cap files at 25 MiB); the worker concatenates them and checks the total size.
rm -f "$out_dir"/pikafish.nnue.part-*
split -b 20000000 -a 1 "$nnue" "$out_dir/pikafish.nnue.part-"
bytes=$(wc -c < "$nnue" | tr -d ' ')
parts=$(cd "$out_dir" && ls pikafish.nnue.part-* | sed 's/.*/"&"/' | paste -sd, -)
printf '{"parts": [%s], "bytes": %s}' "$parts" "$bytes" > "$out_dir/net-manifest.json"

echo "Pikafish WASM build in $out_dir"
