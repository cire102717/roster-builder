#!/usr/bin/env bash
#
# Prints the club a Vercel deployment is for, from the list of Vercel projects.
#
# usage: deployment-club.sh <deployment-url> <projects-file>

set -euo pipefail

url="${1:?usage: deployment-club.sh <deployment-url> <projects-file>}"
projects_file="${2:?usage: deployment-club.sh <deployment-url> <projects-file>}"

# The club is the script's output, so errors go to stderr. The runner reads workflow
# commands there too.
scope=$(jq -r .scope "$projects_file")
if [[ ! "$scope" =~ ^[a-z0-9-]+$ ]]; then
  echo "::error::$projects_file has no Vercel scope." >&2
  exit 1
fi

# Vercel names a deployment by its project, a hash and the account's scope. The hash
# has no hyphens, so this splits the project's name off exactly.
if [[ ! "$url" =~ ^https://([a-z0-9-]+)-[a-z0-9]+-${scope}\.vercel\.app/?$ ]]; then
  echo "::error::$url isn't a deployment of a Vercel project in the $scope account." >&2
  exit 1
fi
project="${BASH_REMATCH[1]}"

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
