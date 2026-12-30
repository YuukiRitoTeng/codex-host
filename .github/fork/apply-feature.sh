#!/usr/bin/env bash
# Check out the official release tag and apply the fork's feature commits on top of it.
# Usage: apply-feature.sh <version> <directory>
# Exits 3 when the feature does not apply cleanly.
set -euo pipefail

version="$1"
dir="$2"
upstream="https://github.com/${UPSTREAM}.git"
fork="https://github.com/${GITHUB_REPOSITORY}.git"

git init -q "$dir"
cd "$dir"
git config user.name "fork-build"
git config user.email "fork-build@users.noreply.github.com"
git remote add upstream "$upstream"
git remote add fork "$fork"
git fetch -q --filter=blob:none --no-tags upstream "refs/tags/v${version}:refs/tags/v${version}" main:refs/upstream/main
git fetch -q --filter=blob:none --no-tags fork "${FEATURE_BRANCH}:refs/fork/feature"
git checkout -q --detach "v${version}"

base="$(git merge-base refs/fork/feature refs/upstream/main)"
commits="$(git rev-list --reverse "${base}..refs/fork/feature")"
if [ -z "$commits" ]; then
  echo "No feature commits found on ${FEATURE_BRANCH}" >&2
  exit 1
fi
for commit in $commits; do
  if ! git cherry-pick "$commit" >/dev/null 2>&1; then
    echo "Feature commit $(git log -1 --format='%h %s' "$commit") does not apply to v${version}:" >&2
    git diff --name-only --diff-filter=U >&2 || true
    git cherry-pick --abort || true
    exit 3
  fi
done
echo "Applied $(echo "$commits" | wc -w) feature commit(s) on v${version}: $(git rev-parse --short HEAD)"
