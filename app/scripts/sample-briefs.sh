#!/usr/bin/env bash
#
# Gives each club that has no Briefs yet a sample briefs.json in its folder, for CI's Bundle scan
# to build with. The sample is data/fixtures/sample-briefs.json, made each club's own: its
# abbreviation, its name, example links in place of any the sample's club's profile cites, and input
# hashes no other club's Briefs have, since the club guard knows a Brief by its hash. A hitter who
# isn't one of the club's targets is swapped for one who is, since only a target's card links to a
# Brief. A club's real Briefs are left alone.
#
# It writes into data/clubs, so don't commit what it leaves there.
#
# usage: sample-briefs.sh [data-dir]
#   data-dir is the repo's data folder unless it's given.

set -euo pipefail

data="${1:-$(dirname "$0")/../../data}"
sample="$data/fixtures/sample-briefs.json"
sample_club=$(jq -r .club "$sample")
sample_name=$(jq -r .name "$data/clubs/$sample_club/club.json")

for folder in "$data"/clubs/*/; do
  club=$(basename "$folder")
  if [[ -f "$folder/briefs.json" ]]; then
    echo "$club has Briefs of its own."
    continue
  fi
  name=$(jq -r .name "$folder/club.json")
  hash=$(printf 'sample Briefs for %s' "$club" | shasum -a 256 | cut -d ' ' -f 1)
  jq --arg from "$sample_club" --arg from_name "$sample_name" \
    --arg club "$club" --arg name "$name" --arg hash "$hash" \
    --slurpfile profile "$data/clubs/$sample_club/club.json" \
    --slurpfile pool "$folder/pool.json" --slurpfile snapshot "$data/snapshot.json" '
      [$profile[0] | .. | strings | select(test("^https?://"))] as $cited
      | $pool[0].targets as $targets
      | [.briefs[].mlbam_id] as $ids
      | ($targets - $ids) as $spare
      | reduce (($ids - $targets) | to_entries[]) as $swap (.;
          $swap.value as $old | $spare[$swap.key] as $new
          | first(.briefs[] | select(.mlbam_id == $old) | .name) as $old_name
          | first($snapshot[0].hitters[] | select(.mlbam_id == $new) | .name) as $new_name
          | walk(if . == $old then $new
                 elif type == "string" then
                   gsub("\\b\($old):"; "\($new):") | gsub($old_name; $new_name)
                 else . end))
      | .briefs |= sort_by(.mlbam_id)
      | walk(if type == "string" then
        (if . == $from then $club
         elif $club != $from and IN($cited[]) then "https://www.example.com/report"
         else . end)
        | gsub("\\b\($from):"; "\($club):") | gsub($from_name; $name)
      else . end)
      | .briefs |= (to_entries | map(.value + {input_hash: ($hash[0:60] + ("000\(.key)" | .[-4:]))}))
    ' "$sample" > "$folder/briefs.json"
  echo "Gave $club sample Briefs."
done
