#!/usr/bin/env bash
# Exercise the real detect step without network access or publishing index changes.
set -euo pipefail
workflow="$(dirname "$0")/../workflows/fork-computer-use.yml"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
awk '/^      - id: detect$/ {detect=1} detect && /^        run: \|$/ {body=1; next} body && /^  [^ ]/ {exit} body {sub(/^          /, ""); print}' "$workflow" > "$tmp/detect"
cd "$tmp"
export INPUT_VERSION=0.71.0 UPSTREAM=fixture GITHUB_REPOSITORY=fork FEATURE_BRANCH=feature GITHUB_OUTPUT="$tmp/output"
node() {
  case "$2" in
    status) echo "$index" ;;
    set) echo "$4" > state ;;
    *) return 1 ;;
  esac
}
gh() {
  case "$2" in
    */commits/v*) [[ "$marker" != failure ]] || return 1; echo "$marker" | git hash-object --stdin ;;
    */commits/*) echo "$2" | git hash-object --stdin ;;
    *) return 1 ;;
  esac
}
export -f node gh
verify() {
  export marker="$1" index="$2" INPUT_FORCE="$3"
  : > output
  : > state
  if bash detect; then
    grep -qx "build=$4" output
    if [[ "$4" == true ]]; then
      grep -qx building state
      grep -qx "release_sha=$(echo "$marker" | git hash-object --stdin)" output
    else
      [[ ! -s state ]]
    fi
  else
    [[ "$4" == error && ! -s state ]]
  fi
}
verify gui none false true
verify gui+exec+files none false true
verify failure none false error
verify gui ok false false
verify gui ok true true
