#!/usr/bin/env bash
# Builds dist/ and publishes it on the gh-pages branch of origin, which GitHub Pages serves at https://chinhnt113.github.io/xiangqi-coach/.
# The new commit's parent is the current remote gh-pages tip, so the push is a plain fast-forward; the script never force-pushes. When origin has no gh-pages branch yet, the first commit creates it.
# Usage: PIKAFISH_WASM_DIR=/path/to/wasm-build scripts/deploy-gh-pages.sh
# Run it from a clean checkout of the commit to publish: the commit message names that commit.
set -euo pipefail

: "${PIKAFISH_WASM_DIR:?Set PIKAFISH_WASM_DIR to the Pikafish WASM build (see README, Engine)}"
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

source_commit="$(git rev-parse --short HEAD)"
if [ -n "$(git status --porcelain)" ]; then
  source_commit="$source_commit with uncommitted changes"
  echo "Warning: the working tree has uncommitted changes; they are part of this build." >&2
fi

npm run build:app

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
site="$work/site"
mkdir "$site"
cp -R dist/. "$site/"
touch "$site/.nojekyll" # serve files as they are, without Jekyll

# Fetch the published branch into a private ref so the user's own refs stay untouched.
parent_ref="refs/deploy/gh-pages"
parents=()
status=0
git ls-remote --exit-code --heads origin gh-pages >/dev/null || status=$?
if [ "$status" -eq 0 ]; then
  git fetch --quiet origin "+refs/heads/gh-pages:$parent_ref"
  parents=(-p "$(git rev-parse "$parent_ref")")
elif [ "$status" -eq 2 ]; then
  echo "origin has no gh-pages branch yet; the first commit creates it." >&2
else
  echo "Cannot reach origin (git ls-remote exit $status)." >&2
  exit 1
fi

# Build the commit from the temp directory with a temporary index, outside the working tree and the real index.
git_dir="$(git rev-parse --absolute-git-dir)"
tree="$(cd "$site" && export GIT_DIR="$git_dir" GIT_WORK_TREE="$site" GIT_INDEX_FILE="$work/index" && git add --all --force . && git write-tree)"

if [ ${#parents[@]} -gt 0 ] && [ "$tree" = "$(git rev-parse "$parent_ref^{tree}")" ]; then
  echo "gh-pages already serves this build; nothing to push."
  git update-ref -d "$parent_ref"
  exit 0
fi

commit="$(git commit-tree "$tree" ${parents[@]+"${parents[@]}"} -m "Deploy app from $source_commit")"
git push origin "$commit:refs/heads/gh-pages"
git update-ref -d "$parent_ref" 2>/dev/null || true
echo "Published $commit to gh-pages. GitHub Pages updates within a few minutes."
