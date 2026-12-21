#!/usr/bin/env bash
#
# Tests for deployment-club.sh, against the committed list of Vercel projects and lists
# written for each case.
#
# usage: deployment-club.test.sh

set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
lookup="$here/deployment-club.sh"
committed_list="$here/../vercel-projects.json"
fixtures=$(mktemp -d)
trap 'rm -rf "$fixtures"' EXIT

passed=0
failed=0

# ok <name> and not_ok <name> <why> record a case's outcome.
ok() {
  passed=$((passed + 1))
  echo "ok    $1"
}
not_ok() {
  failed=$((failed + 1))
  echo "FAIL  $1 ($2)"
}

# expect_club <club> <name> <url> <environment> <list> checks that the lookup prints the
# club.
expect_club() {
  local want="$1" name="$2" output
  if output=$(bash "$lookup" "$3" "$4" "$5" 2>&1) && [[ "$output" == "$want" ]]; then
    ok "$name"
  else
    not_ok "$name" "wanted $want"
    printf '%s\n' "$output" | tail -n 5 | sed 's/^/        /'
  fi
}

# expect_no_club <name> <url> <environment> <list> checks that the lookup fails and
# prints no club.
expect_no_club() {
  local name="$1" output
  if output=$(bash "$lookup" "$2" "$3" "$4" 2>/dev/null); then
    not_ok "$name" "wanted it to fail, got \"$output\""
  elif [[ -n "$output" ]]; then
    not_ok "$name" "failed, but printed \"$output\""
  else
    ok "$name"
  fi
}

# Previews Vercel reported for each club's project, on PR #123. Vercel names every
# deployment's URL by the repo, whatever the project, so only the environment tells the
# projects apart. The Tigers' project is named like the Nationals' with more on the end.
# The production case assumes Vercel names production the way it names previews.
nats_url=https://roster-builder-66hfbe9hz-cire102717.vercel.app
tigers_url=https://roster-builder-gh1k4srow-cire102717.vercel.app
expect_club WSH "a Nationals preview is the Nationals'" \
  "$nats_url" "Preview – roster-builder" "$committed_list"
expect_club DET "a Tigers preview is the Tigers'" \
  "$tigers_url" "Preview – roster-builder-det" "$committed_list"
expect_club DET "a Tigers production deployment is the Tigers'" \
  "$tigers_url/" "Production – roster-builder-det" "$committed_list"

# Vercel names the project in the environment only once a second project deploys the repo.
expect_no_club "an environment without a project fails" \
  "$nats_url" Preview "$committed_list"
expect_no_club "a project the list doesn't have fails" \
  "$nats_url" "Preview – box-score" "$committed_list"
expect_no_club "a project named like a listed one, with more on the end, fails" \
  "$tigers_url" "Preview – roster-builder-det-old" "$committed_list"
expect_no_club "an environment that's neither a preview nor production fails" \
  "$tigers_url" "Staging – roster-builder-det" "$committed_list"

expect_no_club "a URL without the account's scope fails" \
  https://roster-builder-66hfbe9hz.vercel.app "Preview – roster-builder" "$committed_list"
expect_no_club "another account's deployment fails" \
  https://roster-builder-66hfbe9hz-someone-else.vercel.app "Preview – roster-builder" "$committed_list"
expect_no_club "a URL that isn't on vercel.app fails" \
  "$nats_url.example.com" "Preview – roster-builder" "$committed_list"

# A club's line copied for a new club, with its project left unchanged.
listed_twice="$fixtures/listed-twice.json"
cat > "$listed_twice" <<'EOF'
{
  "scope": "cire102717",
  "projects": [
    { "project": "roster-builder", "club": "WSH" },
    { "project": "roster-builder", "club": "DET" }
  ]
}
EOF
expect_no_club "a project listed twice fails" \
  "$nats_url" "Preview – roster-builder" "$listed_twice"

echo "$passed passed, $failed failed"
[[ $failed -eq 0 ]]
