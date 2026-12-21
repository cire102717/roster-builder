#!/usr/bin/env bash
#
# Prints the club a Vercel deployment is for, from the list of Vercel projects.
#
# usage: deployment-club.sh <deployment-url> <deployment-environment> <projects-file>

set -euo pipefail

usage="usage: deployment-club.sh <deployment-url> <deployment-environment> <projects-file>"
url="${1:?$usage}"
environment="${2:?$usage}"
projects_file="${3:?$usage}"

# The club is the script's output, so errors go to stderr. The runner reads workflow
# commands there too.
scope=$(jq -r .scope "$projects_file")
if [[ ! "$scope" =~ ^[a-z0-9-]+$ ]]; then
  echo "::error::$projects_file has no Vercel scope." >&2
  exit 1
fi

# Vercel names a deployment's URL by the repo, a hash and the account's scope, whichever
# project it's from. The URL shows the deployment is the account's, not which project.
if [[ ! "$url" =~ ^https://[a-z0-9-]+-${scope}\.vercel\.app/?$ ]]; then
  echo "::error::$url isn't a deployment in the $scope Vercel account." >&2
  exit 1
fi

# With more than one project deploying the repo, Vercel names the project in each
# deployment's environment, after an en dash: "Preview – roster-builder-det".
if [[ ! "$environment" =~ ^(Preview|Production)\ –\ ([a-z0-9-]+)$ ]]; then
  echo "::error::Vercel reported the environment \"$environment\", which doesn't name a preview or production deployment of a project." >&2
  exit 1
fi
project="${BASH_REMATCH[2]}"

clubs=$(jq -r --arg project "$project" '.projects[] | select(.project == $project) | .club' "$projects_file")
if [[ -z "$clubs" ]]; then
  echo "::error::The deployment is from the Vercel project $project, which isn't in $projects_file." >&2
  exit 1
fi
if [[ "$clubs" == *$'\n'* ]]; then
  echo "::error::$projects_file lists the Vercel project $project more than once." >&2
  exit 1
fi
echo "$clubs"
