#!/usr/bin/env bash
#
# Fails if a club's build, made with SHOW_BRIEFS=1, is missing any of the club's Briefs. The club
# guard checks what mustn't be in a build. This checks that switching Briefs on puts them there.
#
# usage: has-briefs.sh <build-dir>
#   The build's folder is named by its club's abbreviation, as CI names each club's build.

set -euo pipefail

build="${1:?usage: has-briefs.sh <build-dir>}"
club=$(basename "$build")
hashes=$(jq -r '.briefs[].input_hash' "$(dirname "$0")/../../data/clubs/$club/briefs.json")
if [[ -z "$hashes" ]]; then
  echo "::error::$club's briefs.json has no Briefs to look for."
  exit 1
fi
while IFS= read -r hash; do
  if ! grep -rqF -- "$hash" "$build"; then
    echo "::error::$club's build was made with SHOW_BRIEFS=1, but a Brief of its own isn't in it: $hash"
    exit 1
  fi
done <<< "$hashes"
echo "Every one of $club's Briefs is in its build."
