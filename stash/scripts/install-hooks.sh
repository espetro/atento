#!/usr/bin/env bash
# Puts the pre-push gate where git, or a global core.hooksPath that chains to it, will run it.
set -eu
target="$(cd "$(git rev-parse --git-common-dir)" && pwd)/hooks/pre-push"
if [ -e "$target" ] && ! cmp -s hooks/pre-push "$target"; then
  echo "$target already exists and differs. Merge it by hand." >&2
  exit 1
fi
mkdir -p "$(dirname "$target")"
install -m 755 hooks/pre-push "$target"
echo "Installed $target"
