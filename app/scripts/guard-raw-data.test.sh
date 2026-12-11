#!/usr/bin/env bash
#
# Tests for guard-raw-data.sh, against copies of a real built bundle with raw source data
# planted in them.
#
# usage: guard-raw-data.test.sh <bundle-dir>

set -uo pipefail

bundle="${1:?usage: guard-raw-data.test.sh <bundle-dir>}"
guard="$(cd "$(dirname "$0")" && pwd)/guard-raw-data.sh"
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

# with_script <name> <code> copies the bundle with the code appended to its last script,
# and prints the copy's path.
with_script() {
  local copy="$fixtures/$1"
  cp -R "$bundle" "$copy"
  printf '%s\n' "$2" >> "$(find "$copy" -name '*.js' | sort | tail -n 1)"
  echo "$copy"
}

expect pass "a clean bundle passes" bash "$guard" "$bundle"
expect fail "a missing bundle fails" bash "$guard" "$fixtures/missing"

# Raw data as it would arrive: a parsed row from each source, and a file imported as text.
expect fail "a parsed Savant row fails" \
  bash "$guard" "$(with_script savant-row ';const row={player_id:663728,runner_runs_tot:1.2};')"
expect fail "a parsed Lahman row fails" \
  bash "$guard" "$(with_script lahman-row ';const row={"playerID":"abreuwi02","yearID":2025};')"
expect fail "a parsed Chadwick register row fails" \
  bash "$guard" "$(with_script register-row ';const row={key_mlbam:663728,key_bbref:"abreuwi02"};')"
expect fail "a Savant file imported as text fails" bash "$guard" "$(with_script savant-text \
  ';const csv="\"last_name, first_name\",\"player_id\",\"year\",\"ab\"\n\"Abreu, Wilyer\",677800,2026,412";')"

# A raw file copied into the site as it is, such as one put in app/public.
raw_file="$fixtures/raw-file"
cp -R "$bundle" "$raw_file"
printf '"last_name, first_name","player_id","year"\n"Abreu, Wilyer",677800,2026\n' > "$raw_file/batting-2026.csv"
expect fail "a raw file copied into the site fails" bash "$guard" "$raw_file"

# A raw column inside a longer name isn't the column.
expect pass "a name that only contains a raw column passes" \
  bash "$guard" "$(with_script longer-name ';const my_player_id_count=1;')"

# A broken guard: a grep that never finds anything.
mkdir "$fixtures/bin"
printf '#!/bin/sh\nexit 1\n' > "$fixtures/bin/grep"
chmod +x "$fixtures/bin/grep"
expect fail "a guard that can't find a planted column fails" \
  env PATH="$fixtures/bin:$PATH" bash "$guard" "$bundle"

echo "$passed passed, $failed failed"
[[ $failed -eq 0 ]]
