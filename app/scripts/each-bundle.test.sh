#!/usr/bin/env bash
#
# Tests for each-bundle.sh, with checks written for each case and bundles that are only
# empty folders.
#
# usage: each-bundle.test.sh

set -uo pipefail

each_bundle="$(cd "$(dirname "$0")" && pwd)/each-bundle.sh"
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

# A bundle for each of two clubs.
bundles="$fixtures/bundles"
mkdir -p "$bundles/BAY" "$bundles/RIV"

# A check that notes each bundle it's given, and passes.
log="$fixtures/checked.log"
cat > "$fixtures/note.sh" <<EOF
echo "\$1" >> "$log"
EOF

expect pass "a check that passes on every club's bundle passes" bash "$each_bundle" "$fixtures/note.sh" "$bundles"
expect pass "the check is given every club's bundle, in turn" \
  diff <(printf '%s\n' "$bundles/BAY" "$bundles/RIV") "$log"

# The first club's bundle fails the check, and the last passes it.
cat > "$fixtures/fail-bay.sh" <<'EOF'
[[ "$1" != */BAY ]]
EOF
expect fail "a check that fails on one club's bundle fails" bash "$each_bundle" "$fixtures/fail-bay.sh" "$bundles"

# A loop over no bundles would pass whatever the check.
printf 'exit 0\n' > "$fixtures/pass.sh"
mkdir "$fixtures/no-bundles"
expect fail "no bundles fails" bash "$each_bundle" "$fixtures/pass.sh" "$fixtures/no-bundles"
expect fail "a missing bundles folder fails" bash "$each_bundle" "$fixtures/pass.sh" "$fixtures/missing"

echo "$passed passed, $failed failed"
[[ $failed -eq 0 ]]
