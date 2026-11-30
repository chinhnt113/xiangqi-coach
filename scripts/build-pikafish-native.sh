#!/usr/bin/env bash
# Builds native Pikafish from the official repo at a pinned commit and fetches its net.
# Usage: scripts/build-pikafish-native.sh [target-dir]   (default: engine-bin/, gitignored)
# Env: PIKAFISH_NNUE reuses an existing net instead of downloading it (about 50 MB). PIKAFISH_ARCH overrides the make ARCH.
# Prints the PIKAFISH_BIN and PIKAFISH_NNUE values the tests and analysis scripts read.
set -euo pipefail

PIKAFISH_REPO=https://github.com/official-pikafish/Pikafish.git
PIKAFISH_COMMIT=0e96399168614a9b871ef236f9fe113fb33f0f6f
NET_URL=https://github.com/official-pikafish/Networks/releases/download/master-net/pikafish.nnue

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
target_dir="${1:-$repo_root/engine-bin}"
mkdir -p "$target_dir"
target_dir=$(cd "$target_dir" && pwd)
src_dir="$target_dir/Pikafish"

# Shallow fetch of exactly the pinned commit; reruns reuse the checkout.
if [[ ! -d "$src_dir/.git" ]]; then
  git init -q "$src_dir"
  git -C "$src_dir" remote add origin "$PIKAFISH_REPO"
fi
if [[ "$(git -C "$src_dir" rev-parse -q --verify HEAD || true)" != "$PIKAFISH_COMMIT" ]]; then
  git -C "$src_dir" fetch -q --depth 1 origin "$PIKAFISH_COMMIT"
  git -C "$src_dir" checkout -q --detach FETCH_HEAD
fi

# The net is not embedded in the binary; the engine loads it through EvalFile.
nnue="${PIKAFISH_NNUE:-$target_dir/pikafish.nnue}"
if [[ ! -f "$nnue" ]]; then
  echo "Downloading $NET_URL" >&2
  curl -fL --retry 2 -o "$nnue.partial" "$NET_URL"
  mv "$nnue.partial" "$nnue"
fi
nnue=$(cd "$(dirname "$nnue")" && pwd)/$(basename "$nnue")
# The Makefile's `net` step downloads src/pikafish.nnue unless it exists; point it at our copy.
ln -sf "$nnue" "$src_dir/src/pikafish.nnue"

if [[ -n "${PIKAFISH_ARCH:-}" ]]; then
  arch="$PIKAFISH_ARCH"
elif [[ "$(uname -s)" == Darwin && "$(uname -m)" == arm64 ]]; then
  arch=apple-silicon
else
  arch=x86-64-avx2
fi
jobs=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)
make -C "$src_dir/src" -j"$jobs" build ARCH="$arch" >&2

# Shell-quoted, so `eval "$(... | sed 's/^/export /')"` works with paths that contain spaces.
printf 'PIKAFISH_BIN=%q\n' "$src_dir/src/pikafish"
printf 'PIKAFISH_NNUE=%q\n' "$nnue"
