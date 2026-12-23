#!/usr/bin/env bash
#
# Applies the GitHub settings that guard main and the workflows (issue #6). Safe to
# re-run: each setting is replaced, not added to, and the ruleset is updated in place
# if it exists. Needs jq, and gh logged in as an admin of the repo.

set -euo pipefail

if ! command -v jq >/dev/null 2>&1; then
  echo "This script reads the ruleset with jq. Install jq first." >&2
  exit 1
fi
if ! command -v gh >/dev/null 2>&1 || ! gh auth status >/dev/null 2>&1; then
  echo "This script changes repo settings with gh. Install gh and run 'gh auth login' first." >&2
  exit 1
fi

cd "$(git rev-parse --show-toplevel)"
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
ruleset=.github/rulesets/main.json
name=$(jq -r .name "$ruleset")

# main takes changes only through a PR whose checks have passed on its latest commit.
# Integration IDs: 15368 is GitHub Actions, 8329 is Vercel, so another app can't post
# a passing check in their place.
id=$(gh api "repos/$repo/rulesets" --jq ".[] | select(.name == \"$name\") | .id")
if [[ -n "$id" ]]; then
  gh api --method PUT "repos/$repo/rulesets/$id" --input "$ruleset" >/dev/null
  echo "Updated the $name ruleset."
else
  gh api --method POST "repos/$repo/rulesets" --input "$ruleset" >/dev/null
  echo "Created the $name ruleset."
fi

# GitHub refuses to run an action that isn't pinned to a full commit SHA.
gh api --method PUT "repos/$repo/actions/permissions" \
  -F enabled=true -f allowed_actions=all -F sha_pinning_required=true
echo "Actions must be pinned to a full commit SHA."

# Workflow tokens are read-only unless a workflow asks for more, and can't approve PRs.
gh api --method PUT "repos/$repo/actions/permissions/workflow" \
  -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false
echo "Workflow tokens default to read-only."

# A fork's PR runs no workflows until a maintainer approves them, whoever opened it.
gh api --method PUT "repos/$repo/actions/permissions/fork-pr-contributor-approval" \
  -f approval_policy=all_external_contributors
echo "Fork PRs need approval before their workflows run."

# Only collaborators, who have write access, can open a PR. Anyone can still fork the repo,
# and read and comment on PRs.
gh api --method PATCH -H "X-GitHub-Api-Version: 2026-03-10" "repos/$repo" \
  -f pull_request_creation_policy=collaborators_only >/dev/null
echo "Only collaborators can open PRs."

# GitHub flags dependencies with known vulnerabilities, and Renovate reads the alerts to
# open fix PRs without waiting for the schedule. This turns on alerts only: Dependabot
# opens no PRs.
gh api --method PUT "repos/$repo/vulnerability-alerts"
echo "Dependabot alerts are on."

echo
echo "Rules now in force on main:"
gh api "repos/$repo/rules/branches/main" --jq '.[] | "  - \(.type)"'
echo
echo "The smoke tests run with a secret on deployment_status, which fork approval doesn't"
echo "cover. Vercel's Git Fork Protection does; scripts/connect-vercel.sh checks it's on."
