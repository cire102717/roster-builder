#!/usr/bin/env bash
#
# Gives each club that has no Acquisition Plans yet a sample plans.json in its folder, for CI's
# Bundle scan to build with. The sample is data/fixtures/sample-plans.json, made each club's own:
# its abbreviation, its name, example links in place of any URL the sample's club's profile cites
# (including inside embedded trace payloads), and input hashes no other club's Acquisition Plans
# have, since the club guard knows each plan by its hash. A club's real plans.json is left alone.
#
# It writes into data/clubs, so don't commit what it leaves there.
#
# usage: sample-plans.sh [data-dir]
#   data-dir is the repo's data folder unless it's given.

set -euo pipefail

data="${1:-$(dirname "$0")/../../data}"
sample="$data/fixtures/sample-plans.json"
sample_club=$(jq -r .club "$sample")
sample_name=$(jq -r .name "$data/clubs/$sample_club/club.json")

for folder in "$data"/clubs/*/; do
  club=$(basename "$folder")
  if [[ -f "$folder/plans.json" ]]; then
    echo "$club has Acquisition Plans of its own."
    continue
  fi
  name=$(jq -r .name "$folder/club.json")
  hash=$(printf 'sample Plans for %s' "$club" | shasum -a 256 | cut -d ' ' -f 1)
  jq --arg from "$sample_club" --arg from_name "$sample_name" \
    --arg club "$club" --arg name "$name" --arg hash "$hash" \
    --slurpfile profile "$data/clubs/$sample_club/club.json" '
      [$profile[0] | .. | strings | select(test("^https?://"))] as $cited
      | walk(if type == "string" then
        (if $club != $from then
          reduce $cited[] as $url (.; split($url) | join("https://www.example.com/report"))
         else . end)
        | gsub("\\b\($from)\\b"; $club) | gsub($from_name; $name)
      else . end)
      | .plans |= (to_entries | map(.value + {input_hash: ($hash[0:60] + ("000\(.key)" | .[-4:]))}))
    ' "$sample" > "$folder/plans.json"
  echo "Gave $club sample Acquisition Plans."
done
