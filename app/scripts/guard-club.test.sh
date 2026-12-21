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
# TEST, which no club's can be: Savant's abbreviations are two or three letters.
clubs="$fixtures/clubs"
mkdir -p "$clubs/$club" "$clubs/TEST"
cp "$here/../../data/clubs/$club/club.json" "$clubs/$club/club.json"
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
    "source": {
      "title": "The Herons' payroll",
      "publisher": "Example News",
      "url": "https://www.example.com/herons/payroll-2027",
      "published": "2026-10-01"
    }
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
jq --arg url "$own_url" '.payroll_room.source.url = $url' "$clubs/TEST/club.json" > "$shared/TEST/club.json"
expect pass "fixture: the build cites a URL of its own club's" grep -rqF "$own_url" "$build"
expect pass "a URL the build's own club cites too passes" bash "$guard" "$build" "$shared"

# A broken guard: a grep that never finds anything.
mkdir "$fixtures/bin"
printf '#!/bin/sh\nexit 1\n' > "$fixtures/bin/grep"
chmod +x "$fixtures/bin/grep"
expect fail "a guard that can't find a planted name or URL fails" \
  env PATH="$fixtures/bin:$PATH" bash "$guard" "$build" "$clubs"

echo "$passed passed, $failed failed"
[[ $failed -eq 0 ]]
