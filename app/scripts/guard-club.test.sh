#!/usr/bin/env bash
#
# Tests for guard-club.sh, against copies of a real club's build with a test club's profile
# planted in them. The test club stands in for the other clubs, so the tests don't depend on
# which clubs are committed.
#
# usage: guard-club.test.sh <build-dir>
#   The build's folder is named by its club's abbreviation, as CI names each club's build.

set -uo pipefail

build="${1:?usage: guard-club.test.sh <build-dir>}"
here="$(cd "$(dirname "$0")" && pwd)"
guard="$here/guard-club.sh"
club=$(basename "$build")
fixtures=$(mktemp -d)
trap 'rm -rf "$fixtures"' EXIT

passed=0
failed=0

# expect <pass|fail> <name> <command...> runs the command and checks its outcome.
expect() {
  local want="$1" name="$2" output got
  shift 2
  if output=$("$@" 2>&1); then got=pass; else got=fail; fi
  if [[ "$got" == "$want" ]]; then
    passed=$((passed + 1))
    echo "ok    $name"
  else
    failed=$((failed + 1))
    echo "FAIL  $name (wanted it to $want)"
    printf '%s\n' "$output" | tail -n 5 | sed 's/^/        /'
  fi
}

# The clubs: the build's own, as committed, and the test club. The test club's folder is
# TEST, which no club's can be: Savant's abbreviations are two or three letters. Beside them is
# the snapshot every club's build shares, as committed, which the test club's profile isn't in.
clubs="$fixtures/clubs"
mkdir -p "$clubs/$club" "$clubs/TEST"
cp "$here/../../data/clubs/$club/club.json" "$clubs/$club/club.json"
cp "$here/../../data/snapshot.json" "$fixtures/snapshot.json"
cat > "$clubs/TEST/club.json" <<'EOF'
{
  "name": "Testville Herons",
  "abbreviation": "TEST",
  "colors": {
    "primary": "#1B3A4B",
    "on_primary": "#FFFFFF",
    "accent": "#E09F3E"
  },
  "payroll_room": {
    "season": 2027,
    "dollars": 20000000,
    "reason": "A test club's payroll room, read from a report that doesn't exist.",
    "sources": [
      {
        "title": "The Herons' payroll",
        "publisher": "Example News",
        "url": "https://www.example.com/herons/payroll-2027",
        "published": "2026-10-01"
      }
    ]
  },
  "competitive_window": {
    "first_season": 2028,
    "last_season": 2031,
    "reason": "A test club's window, read from reports that don't exist.",
    "sources": [
      {
        "title": "The Herons' plans",
        "publisher": "Example Daily",
        "url": "https://news.example.org/herons/plans",
        "published": "2026-11-01"
      }
    ]
  }
}
EOF

# copy <case> copies the build, still named for its club, and prints the copy's path.
copy() {
  mkdir "$fixtures/$1"
  cp -R "$build" "$fixtures/$1/$club"
  echo "$fixtures/$1/$club"
}

# with_script <case> <code> copies the build with the code appended to its last client
# script, and prints the copy's path.
with_script() {
  local copy
  copy=$(copy "$1")
  printf '%s\n' "$2" >> "$(find "$copy" -name '*.js' | sort | tail -n 1)"
  echo "$copy"
}

expect pass "a clean build passes" bash "$guard" "$build" "$clubs"
expect pass "a clean build passes with the committed clubs" bash "$guard" "$build"
expect pass "a clean build named with a trailing slash passes" bash "$guard" "$build/" "$clubs"
expect fail "a missing build fails" bash "$guard" "$fixtures/missing/$club" "$clubs"
expect fail "a missing build fails with the committed clubs" bash "$guard" "$fixtures/missing/$club"
mkdir -p "$fixtures/empty/$club/public"
expect fail "a build with no scripts fails with the committed clubs" bash "$guard" "$fixtures/empty/$club"
expect fail "a build that isn't named for a club fails" bash "$guard" "$(dirname "$build")" "$clubs"

no_profile="$fixtures/no-profile"
mkdir -p "$no_profile/RIV"
cp -R "$clubs/$club" "$no_profile/$club"
expect fail "another club with no profile fails" bash "$guard" "$build" "$no_profile"

# The test club's profile as it would arrive: its name or a URL it cites in a script.
expect fail "the test club's name in a script fails" \
  bash "$guard" "$(with_script name ';const club={name:"Testville Herons"};')" "$clubs"
expect fail "the URL the test club's payroll room cites fails" \
  bash "$guard" "$(with_script payroll-url ';const url="https://www.example.com/herons/payroll-2027";')" "$clubs"
expect fail "a URL the test club's competitive window cites fails" \
  bash "$guard" "$(with_script window-url ';const url=`https://news.example.org/herons/plans`;')" "$clubs"
expect fail "the test club's whole profile in a script fails" \
  bash "$guard" "$(with_script profile ";const club=$(cat "$clubs/TEST/club.json");")" "$clubs"

# The server renders every page, so its code is checked as well as the client's.
server_code=$(copy server-code)
printf ';const club={name:"Testville Herons"};\n' >> "$(find "$server_code" -name '*.mjs' | sort | tail -n 1)"
expect fail "the test club's name in the server's code fails" bash "$guard" "$server_code" "$clubs"

# A profile copied into the site as it is, such as one put in app/public, which the build
# copies into public/.
copied=$(copy copied-profile)
cp "$clubs/TEST/club.json" "$copied/public/club.json"
expect fail "the test club's profile copied into the site fails" bash "$guard" "$copied" "$clubs"

# A report both clubs cite is the build's own club's as well, and its URL is in the build.
shared="$fixtures/shared-clubs"
mkdir -p "$shared/$club" "$shared/TEST"
cp "$clubs/$club/club.json" "$shared/$club/club.json"
own_url=$(jq -r '[.. | strings | select(test("^https?://"))][0]' "$clubs/$club/club.json")
jq --arg url "$own_url" '.payroll_room.sources[0].url = $url' "$clubs/TEST/club.json" > "$shared/TEST/club.json"
expect pass "fixture: the build cites a URL of its own club's" grep -rqF "$own_url" "$build"
expect pass "a URL the build's own club cites too passes" bash "$guard" "$build" "$shared"

# The guard reads the snapshot beside the clubs.
no_snapshot="$fixtures/no-snapshot/clubs"
mkdir -p "$no_snapshot"
cp -R "$clubs/$club" "$clubs/TEST" "$no_snapshot/"
expect fail "clubs with no snapshot beside them fail" bash "$guard" "$build" "$no_snapshot"

# Every club's build has the snapshot, so what it holds isn't another club's profile, such as
# the test club's name, or the URL its payroll room cites, in the title or link of a report a
# contract row cites. Its profile still gives itself away by the other URL it cites.
in_snapshot="$fixtures/in-snapshot"
mkdir -p "$in_snapshot"
cp -R "$clubs" "$in_snapshot/clubs"
cat > "$in_snapshot/snapshot.json" <<'EOF'
{"hitters": [{"contract": {"team": {"sources": [
  {"title": "Rally sinks the Testville Herons", "url": "https://www.example.com/herons/payroll-2027"}
]}}}]}
EOF
expect pass "the test club's name, when the snapshot holds it too, passes" \
  bash "$guard" "$(with_script snapshot-name ';const title="Rally sinks the Testville Herons";')" "$in_snapshot/clubs"
expect pass "a URL the test club cites, when the snapshot holds it too, passes" \
  bash "$guard" "$(with_script snapshot-url ';const url="https://www.example.com/herons/payroll-2027";')" "$in_snapshot/clubs"
expect fail "the test club's whole profile fails, though the snapshot holds its name" \
  bash "$guard" "$(with_script snapshot-profile ";const club=$(cat "$clubs/TEST/club.json");")" "$in_snapshot/clubs"

# A snapshot that holds every name and URL the test club's profile cites leaves nothing to look
# for, so a clean result would mean nothing.
everything="$fixtures/everything-in-snapshot"
mkdir -p "$everything"
cp -R "$clubs" "$everything/clubs"
cp "$clubs/TEST/club.json" "$everything/snapshot.json"
expect fail "a snapshot that holds all of the test club's profile fails" bash "$guard" "$build" "$everything/clubs"

# Briefs: another club's never belong in a build, and its own only when SHOW_BRIEFS is 1. The committed clubs' Briefs
# aren't in these folders, so the tests don't depend on which clubs have them.
briefed="$fixtures/briefed"
mkdir "$briefed"
cp -R "$clubs" "$briefed/clubs"
cp "$fixtures/snapshot.json" "$briefed/snapshot.json"
own_hash=0b6f1d92c7e84a35b1f0d6e29a7c5384e1f2a9b8c7d6054312fedcba98765401
other_hash=9d3c5e71a2b48f06c1e7d9a3b5f8024667c0e1d2f3a4b5968778695a4b3c2d1e
echo "{\"briefs\":[{\"status\":\"published\",\"input_hash\":\"$own_hash\"}]}" > "$briefed/clubs/$club/briefs.json"
echo "{\"briefs\":[{\"status\":\"blocked\",\"input_hash\":\"$other_hash\"}]}" > "$briefed/clubs/TEST/briefs.json"
own_brief=$(with_script own-brief ";const briefs=[{input_hash:\`$own_hash\`}];")
other_brief=$(with_script other-brief ";const briefs=[{input_hash:\"$other_hash\"}];")
expect pass "a build with no Briefs passes, though both clubs have some" \
  env SHOW_BRIEFS= bash "$guard" "$build" "$briefed/clubs"
expect fail "another club's Brief fails" env SHOW_BRIEFS= bash "$guard" "$other_brief" "$briefed/clubs"
expect fail "another club's Brief fails with Briefs on" env SHOW_BRIEFS=1 bash "$guard" "$other_brief" "$briefed/clubs"
expect fail "the club's own Brief fails with Briefs off" env SHOW_BRIEFS= bash "$guard" "$own_brief" "$briefed/clubs"
expect pass "the club's own Brief passes with Briefs on" env SHOW_BRIEFS=1 bash "$guard" "$own_brief" "$briefed/clubs"
only_club="$fixtures/only-club"
mkdir -p "$only_club/clubs"
cp "$fixtures/snapshot.json" "$only_club/snapshot.json"
cp -R "$briefed/clubs/$club" "$only_club/clubs/$club"
expect fail "the only club's own Brief fails with Briefs off" \
  env SHOW_BRIEFS= bash "$guard" "$own_brief" "$only_club/clubs"
echo '{"briefs":[{"status":"published"}]}' > "$briefed/clubs/TEST/briefs.json"
expect fail "a Brief with no input hash to look for fails" \
  env SHOW_BRIEFS= bash "$guard" "$build" "$briefed/clubs"

# Acquisition Plans: another club's never belong in a build, and its own only when SHOW_PLANS is 1.
planned="$fixtures/planned"
mkdir "$planned"
cp -R "$clubs" "$planned/clubs"
cp "$fixtures/snapshot.json" "$planned/snapshot.json"
own_plan_hash=1c7e2a03d8f95b46c2a1e7f30b8d6495f2a3b0c9d8e7165423fedcba98765402
other_plan_hash=8e4d6f82b3c59a17d2f8e0b4c6a9135778d1f2e3a4b5c60798897a6b5c4d3e2f
echo "{\"plans\":[{\"status\":\"published\",\"input_hash\":\"$own_plan_hash\"}]}" > "$planned/clubs/$club/plans.json"
echo "{\"plans\":[{\"status\":\"blocked\",\"input_hash\":\"$other_plan_hash\"}]}" > "$planned/clubs/TEST/plans.json"
own_plan=$(with_script own-plan ";const plans=[{input_hash:\`$own_plan_hash\`}];")
other_plan=$(with_script other-plan ";const plans=[{input_hash:\"$other_plan_hash\"}];")
expect pass "a build with no Acquisition Plans passes, though both clubs have some" \
  env SHOW_PLANS= bash "$guard" "$build" "$planned/clubs"
expect fail "another club's Acquisition Plan fails" env SHOW_PLANS= bash "$guard" "$other_plan" "$planned/clubs"
expect fail "another club's Acquisition Plan fails with Acquisition Plans on" env SHOW_PLANS=1 bash "$guard" "$other_plan" "$planned/clubs"
expect fail "the club's own Acquisition Plan fails with Acquisition Plans off" env SHOW_PLANS= bash "$guard" "$own_plan" "$planned/clubs"
expect fail "the club's own Acquisition Plan fails with SHOW_PLANS=0" env SHOW_PLANS=0 bash "$guard" "$own_plan" "$planned/clubs"
expect pass "the club's own Acquisition Plan passes with Acquisition Plans on" env SHOW_PLANS=1 bash "$guard" "$own_plan" "$planned/clubs"
only_club_plans="$fixtures/only-club-plans"
mkdir -p "$only_club_plans/clubs"
cp "$fixtures/snapshot.json" "$only_club_plans/snapshot.json"
cp -R "$planned/clubs/$club" "$only_club_plans/clubs/$club"
expect fail "the only club's own Acquisition Plan fails with Acquisition Plans off" \
  env SHOW_PLANS= bash "$guard" "$own_plan" "$only_club_plans/clubs"
echo '{"plans":[{"status":"published"}]}' > "$planned/clubs/TEST/plans.json"
expect fail "an Acquisition Plan with no input hash to look for fails" \
  env SHOW_PLANS= bash "$guard" "$build" "$planned/clubs"

# A broken guard: a grep that never finds anything.
mkdir "$fixtures/bin"
printf '#!/bin/sh\nexit 1\n' > "$fixtures/bin/grep"
chmod +x "$fixtures/bin/grep"
expect fail "a guard that can't find a planted name or URL fails" \
  env PATH="$fixtures/bin:$PATH" bash "$guard" "$build" "$clubs"

echo "$passed passed, $failed failed"
[[ $failed -eq 0 ]]
