#!/usr/bin/env bash
#
# Tests for scan-bundle.sh. They run inside the gitleaks image, as the scan does,
# against copies of a real built bundle. Every key in them is fake and generated on
# the spot.
#
# Each way gitleaks lets a finding be excused gets two checks: that plain gitleaks
# is fooled by the fixture, so the fixture really hides the key, and that
# scan-bundle.sh still fails.
#
# usage: scan-bundle.test.sh <bundle-dir>

set -uo pipefail

bundle="${1:?usage: scan-bundle.test.sh <bundle-dir>}"
scan="$(cd "$(dirname "$0")" && pwd)/scan-bundle.sh"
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

# with_key <name> [suffix] copies the bundle with a fake GitHub token appended to its
# last script, followed by the optional suffix, and prints the copy's path.
with_key() {
  local copy="$fixtures/$1"
  cp -R "$bundle" "$copy"
  printf ';const leaked="ghp_%s";%s\n' "$(od -An -N18 -tx1 /dev/urandom | tr -d ' \n')" "${2:-}" \
    >> "$(find "$copy" -name '*.js' | sort | tail -n 1)"
  echo "$copy"
}

# fingerprints <dir> prints the fingerprint of each finding, the format .gitleaksignore takes.
fingerprints() {
  gitleaks dir --no-banner --report-format json --report-path "$fixtures/report.json" "$1" >/dev/null 2>&1
  grep -o '"Fingerprint": *"[^"]*"' "$fixtures/report.json" | sed 's/.*: *"\(.*\)"/\1/'
}

leaky=$(with_key leaky)

expect pass "a clean bundle passes" bash "$scan" "$bundle"
expect fail "a bundle with a key fails" bash "$scan" "$leaky"
expect fail "a missing bundle fails" bash "$scan" "$fixtures/missing"

# A broken scanner: a gitleaks whose only rule matches nothing.
mkdir "$fixtures/bin"
printf "[[rules]]\nid = \"matches-nothing\"\nregex = '''zz-matches-nothing-zz'''\n" > "$fixtures/no-rules.toml"
printf '#!/bin/sh\nexec %s "$@" --config %s\n' "$(command -v gitleaks)" "$fixtures/no-rules.toml" > "$fixtures/bin/gitleaks"
chmod +x "$fixtures/bin/gitleaks"
expect fail "a scanner that recognises nothing fails" env PATH="$fixtures/bin:$PATH" bash "$scan" "$bundle"

# A config that keeps gitleaks' rules but excuses every finding in the fixtures. The
# canary's copy lives elsewhere, so it would still be caught.
excuse_fixtures="$fixtures/excuse-fixtures.toml"
printf "[extend]\nuseDefault = true\n\n[[allowlists]]\npaths = ['''^%s/''']\n" "$fixtures" > "$excuse_fixtures"

config_in_bundle=$(with_key config-in-bundle)
cp "$excuse_fixtures" "$config_in_bundle/.gitleaks.toml"
expect pass "fixture: a .gitleaks.toml in the bundle fools plain gitleaks" gitleaks dir --no-banner "$config_in_bundle"
expect fail "a .gitleaks.toml in the bundle can't hide a key" bash "$scan" "$config_in_bundle"

ignore_in_bundle=$(with_key ignore-in-bundle)
fingerprints "$ignore_in_bundle" > "$ignore_in_bundle/.gitleaksignore"
expect pass "fixture: a .gitleaksignore in the bundle fools plain gitleaks" gitleaks dir --no-banner "$ignore_in_bundle"
expect fail "a .gitleaksignore in the bundle can't hide a key" bash "$scan" "$ignore_in_bundle"

allow_comment=$(with_key allow-comment '// gitleaks:allow')
expect pass "fixture: a gitleaks:allow comment fools plain gitleaks" gitleaks dir --no-banner "$allow_comment"
expect fail "a gitleaks:allow comment can't hide a key" bash "$scan" "$allow_comment"

mkdir "$fixtures/cwd"
fingerprints "$leaky" > "$fixtures/cwd/.gitleaksignore"
in_cwd() { (cd "$fixtures/cwd" && "$@"); }
expect pass "fixture: a .gitleaksignore in the working directory fools plain gitleaks" in_cwd gitleaks dir --no-banner "$leaky"
expect fail "a .gitleaksignore in the working directory can't hide a key" in_cwd bash "$scan" "$leaky"

expect pass "fixture: GITLEAKS_CONFIG fools plain gitleaks" env GITLEAKS_CONFIG="$excuse_fixtures" gitleaks dir --no-banner "$leaky"
expect fail "GITLEAKS_CONFIG can't hide a key" env GITLEAKS_CONFIG="$excuse_fixtures" bash "$scan" "$leaky"
expect pass "fixture: GITLEAKS_CONFIG_TOML fools plain gitleaks" env GITLEAKS_CONFIG_TOML="$(cat "$excuse_fixtures")" gitleaks dir --no-banner "$leaky"
expect fail "GITLEAKS_CONFIG_TOML can't hide a key" env GITLEAKS_CONFIG_TOML="$(cat "$excuse_fixtures")" bash "$scan" "$leaky"

echo "$passed passed, $failed failed"
[[ $failed -eq 0 ]]
