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

# expect_club <club> <name> <url> <list> checks that the lookup prints the club.
expect_club() {
  local want="$1" name="$2" output
  if output=$(bash "$lookup" "$3" "$4" 2>&1) && [[ "$output" == "$want" ]]; then
    ok "$name"
  else
    not_ok "$name" "wanted $want"
    printf '%s\n' "$output" | tail -n 5 | sed 's/^/        /'
  fi
}

# expect_no_club <name> <url> <list> checks that the lookup fails and prints no club.
expect_no_club() {
  local name="$1" output
  if output=$(bash "$lookup" "$2" "$3" 2>/dev/null); then
    not_ok "$name" "wanted it to fail, got \"$output\""
  elif [[ -n "$output" ]]; then
    not_ok "$name" "failed, but printed \"$output\""
  else
    ok "$name"
  fi
}

# A deployment Vercel reported for the Nationals' project.
expect_club WSH "a Nationals deployment is the Nationals'" \
  https://roster-builder-1h6ag2911-cire102717.vercel.app "$committed_list"

expect_no_club "a project the list doesn't have fails" \
  https://box-score-1h6ag2911-cire102717.vercel.app "$committed_list"
expect_no_club "a URL without the account's scope fails" \
  https://roster-builder-1h6ag2911.vercel.app "$committed_list"
expect_no_club "another account's deployment fails" \
  https://roster-builder-1h6ag2911-someone-else.vercel.app "$committed_list"
expect_no_club "a URL that isn't on vercel.app fails" \
  https://roster-builder-1h6ag2911-cire102717.vercel.app.example.com "$committed_list"

# Two clubs, one named like the other with more on the end.
two_clubs="$fixtures/two-clubs.json"
cat > "$two_clubs" <<'EOF'
{
  "scope": "cire102717",
  "projects": [
    { "project": "roster-builder", "club": "WSH" },
    { "project": "roster-builder-det", "club": "DET" }
  ]
}
EOF
expect_club WSH "with two clubs, the first project's deployment is its club's" \
  https://roster-builder-1h6ag2911-cire102717.vercel.app "$two_clubs"
expect_club DET "with two clubs, the second project's deployment is its club's" \
  https://roster-builder-det-a4kq81zxm-cire102717.vercel.app/ "$two_clubs"
expect_no_club "a project named like a listed one, with more on the end, fails" \
  https://roster-builder-det-a4kq81zxm-cire102717.vercel.app "$committed_list"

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
  https://roster-builder-1h6ag2911-cire102717.vercel.app "$listed_twice"

echo "$passed passed, $failed failed"
[[ $failed -eq 0 ]]
