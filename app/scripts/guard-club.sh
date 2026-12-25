#!/usr/bin/env bash
#
# Fails if another club's profile is in a club's build. A deployment serves one club
# (ADR-0010), so no other club's name, and no URL its profile cites, may appear anywhere in
# the build output: the client's bundle or the server's code, which renders every page. A
# URL the build's own club cites too is its own, so it may. So may a name or URL the snapshot
# beside the clubs holds, which every club's build shares: a report a contract row cites can
# name another club, or be one its profile cites. A profile cites reports of its own, so a
# copy of it still gives itself away by them.
#
# It also fails if another club's Brief is in the build, or, unless SHOW_BRIEFS is 1, any Brief
# of the build's own club (ADR-0007). It knows a Brief by its input hash, which no two share.
#
# Before it trusts a clean result, it proves the check works. It plants every other club's
# name and URLs, and each Brief's hash, in a copy of the build, in a script, and must find each
# one. A check that misses one is broken, so the script fails instead of passing. With no other
# club and no Brief to keep out, there's nothing to look for, and the build passes.
#
# usage: guard-club.sh <build-dir> [clubs-dir]
#   The build's folder is named by its club's abbreviation, as CI names each club's build.
#   The clubs are the folders in clubs-dir, the repo's data/clubs unless it's given. The
#   snapshot is snapshot.json beside it. SHOW_BRIEFS is what the build was made with.

set -euo pipefail
# The same byte order for sort and comm, whatever the runner's locale.
export LC_ALL=C

build="${1:?usage: guard-club.sh <build-dir> [clubs-dir]}"
build="${build%/}"
clubs="${2:-$(dirname "$0")/../../data/clubs}"
club=$(basename "$build")
if [[ ! -d "$build" ]]; then
  echo "::error::There's no build at $build."
  exit 1
fi
if [[ ! -f "$clubs/$club/club.json" ]]; then
  echo "::error::$build isn't named for a club. Each club's build is named by its abbreviation, as its folder in $clubs is."
  exit 1
fi
snapshot="$clubs/../snapshot.json"
if [[ ! -f "$snapshot" ]]; then
  echo "::error::There's no snapshot at $snapshot, beside the clubs."
  exit 1
fi
# The canary goes in this script, in a copy of the build.
first_script=$(find "$build" -type f \( -name '*.js' -o -name '*.mjs' \) | sort | head -n 1)
if [[ -z "$first_script" ]]; then
  echo "::error::$build has no scripts, so it isn't a build of the app."
  exit 1
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# names_and_urls <profile> prints the club's name and every URL its profile cites, wherever
# in the profile it cites it.
names_and_urls() {
  jq -r '.name, (.. | strings | select(test("^https?://")))' "$1"
}

# brief_hashes <folder> prints the input hash of each of the club's Briefs, if it has any.
brief_hashes() {
  if [[ -f "$1/briefs.json" ]]; then
    jq -r '.briefs[].input_hash // error("a Brief has no input hash")' "$1/briefs.json"
  fi
}

names_and_urls "$clubs/$club/club.json" | sort -u > "$work/own"
: > "$work/others"
: > "$work/briefs"
if [[ "${SHOW_BRIEFS:-}" != 1 ]]; then
  brief_hashes "$clubs/$club" >> "$work/briefs"
fi
for folder in "$clubs"/*/; do
  [[ "$(basename "$folder")" == "$club" ]] && continue
  names_and_urls "$folder/club.json" >> "$work/others"
  brief_hashes "$folder" >> "$work/briefs"
done
if [[ ! -s "$work/others" && ! -s "$work/briefs" ]]; then
  echo "There's no other club, and no Brief to keep out, so there's nothing to look for in $club's build."
  exit 0
fi
# The names and URLs to look for. A report the build's own club cites too is its own as well,
# and what the snapshot holds is every club's.
sort -u "$work/others" | comm -23 - "$work/own" > "$work/candidates"
: > "$work/shared"
while IFS= read -r term; do
  if grep -qF -- "$term" "$snapshot"; then printf '%s\n' "$term" >> "$work/shared"; fi
done < "$work/candidates"
comm -23 "$work/candidates" "$work/shared" > "$work/terms"
if [[ -s "$work/shared" ]]; then
  echo "Not looking for what the snapshot holds, which every club's build shares: $(paste -sd , "$work/shared")"
fi
if [[ -s "$work/others" && ! -s "$work/terms" ]]; then
  echo "::error::The snapshot holds every name and URL of the other clubs' profiles, so the guard has nothing to look for in $club's build."
  exit 1
fi

sort -u "$work/terms" "$work/briefs" -o "$work/terms"

# found <dir> [grep options] prints each name, URL or hash found in the directory, with the file
# it's in, as file:name. grep exits 1 when it finds nothing, which isn't an error.
found() {
  local dir="$1" status=0
  shift
  grep -roF "$@" -f "$work/terms" "$dir" || status=$?
  [[ $status -le 1 ]]
}

# The canary: a copy of the build with every name, URL and hash in a script.
cp -R "$build" "$work/build"
planted_file="$work/build/${first_script#"$build"/}"
sed 's/.*/"&"/' "$work/terms" >> "$planted_file"
missed=$(found "$work/build" -h | sort -u | comm -23 "$work/terms" -)
if [[ -n "$missed" ]]; then
  echo "::error::The guard missed a planted name, URL or Brief, so a clean result can't be trusted: $(paste -sd , <<<"$missed")"
  exit 1
fi
echo "The guard found every planted name, URL and Brief. Checking the build itself."

leaks=$(found "$build" | sort -u)
if [[ -n "$leaks" ]]; then
  echo "::error::$club's build has another club's profile or Brief, or a Brief of its own without SHOW_BRIEFS=1. A deployment serves one club (ADR-0010), and shows Briefs only when it's switched on (ADR-0007)."
  printf '%s\n' "$leaks" | sed "s|^$build/||; s|:| has |"
  exit 1
fi
echo "No other club's profile, and no Brief that shouldn't be there, in $club's build."
