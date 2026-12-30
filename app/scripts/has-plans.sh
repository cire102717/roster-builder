#!/usr/bin/env bash
#
# Fails if a club's build, made with SHOW_PLANS=1, is missing any of the club's Acquisition Plans.
# The club guard checks what mustn't be in a build. This checks that switching Acquisition Plans
# on puts them there.
#
# usage: has-plans.sh <build-dir>
#   The build's folder is named by its club's abbreviation, as CI names each club's build.

set -euo pipefail

build="${1:?usage: has-plans.sh <build-dir>}"
club=$(basename "$build")
hashes=$(jq -r '.plans[].input_hash // error("an Acquisition Plan has no input hash")' "$(dirname "$0")/../../data/clubs/$club/plans.json")
if [[ -z "$hashes" ]]; then
  echo "::error::$club's plans.json has no Acquisition Plans to look for."
  exit 1
fi
while IFS= read -r hash; do
  if ! grep -rqF -- "$hash" "$build"; then
    echo "::error::$club's build was made with SHOW_PLANS=1, but an Acquisition Plan of its own isn't in it: $hash"
    exit 1
  fi
done <<< "$hashes"
echo "Every one of $club's Acquisition Plans is in its build."
