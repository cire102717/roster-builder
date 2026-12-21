#!/usr/bin/env bash
#
# Runs a check on each club's built client bundle, or on each club's whole build: CI's
# Bundle scan builds the app once per club, and copies each into a folder named by the
# club's abbreviation.
#
# usage: each-bundle.sh <check-script> <bundles-dir>

set -euo pipefail

check="${1:?usage: each-bundle.sh <check-script> <bundles-dir>}"
bundles="${2:?usage: each-bundle.sh <check-script> <bundles-dir>}"

# A loop over no bundles would pass whatever the check, so there must be one.
shopt -s nullglob
club_bundles=("$bundles"/*/)
if (( ${#club_bundles[@]} == 0 )); then
  echo "::error::There's no club's bundle or build in $bundles to check."
  exit 1
fi

for bundle in "${club_bundles[@]}"; do
  echo "Checking ${bundle%/}"
  bash "$check" "${bundle%/}"
done
