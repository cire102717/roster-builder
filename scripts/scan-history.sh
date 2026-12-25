#!/usr/bin/env bash
#
# Scans every commit HEAD can reach, both its changes and its message, for keys and other
# secrets. CI runs it on each PR, inside the gitleaks image it pins (.github/workflows/ci.yml).
#
# A clean result has to be earned. The scan runs on a copy of the repo with two extra commits:
# one adds a freshly generated fake key to a file, and the other has one in its message. The scan
# has to find both of those and nothing else.
#
# usage: scan-history.sh [repo-dir]
#   repo-dir is this repo unless it's given.

set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "${1:-$here/..}" && pwd)

# Nothing outside gitleaks.toml can excuse a finding: no config from the environment, no
# .gitleaksignore file and no gitleaks:allow comment.
unset GITLEAKS_CONFIG GITLEAKS_CONFIG_TOML
# In CI's container the checkout belongs to another user, which git refuses unless it's told.
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0='*'

if [[ $(git -C "$repo" rev-parse --is-shallow-repository) != false ]]; then
  echo "::error::This is a shallow clone, so most of the history can't be scanned. Check out with fetch-depth: 0."
  exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/no-ignores"

fake_key() { printf 'sk-ant-api03-%s' "$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')"; }

git clone -q --shared --no-checkout "$repo" "$work/copy"
copy() { git -C "$work/copy" -c user.name=canary -c user.email=canary@example.com \
  -c commit.gpgsign=false -c core.hooksPath=/dev/null "$@"; }
copy reset -q
fake_key > "$work/copy/canary.txt"
copy add canary.txt
copy commit -q -m "A key in a file"
in_file=$(copy rev-parse HEAD)
copy commit -q --allow-empty -m "A key in a message: $(fake_key)"
in_message=$(copy rev-parse HEAD)

scan() { # <report> <gitleaks arguments>: a find exits 3, so an error can't pass for one.
  local report="$1" status=0
  shift
  gitleaks "$@" --config "$here/gitleaks.toml" --no-banner --log-level error --redact \
    --ignore-gitleaks-allow --gitleaks-ignore-path "$work/no-ignores" \
    --exit-code 3 --report-format json --report-path "$report" || status=$?
  if [[ $status -ne 3 ]]; then
    echo "::error::The scan missed a planted fake key, so a clean result can't be trusted."
    exit 1
  fi
}

# -m also shows what a merge itself changed.
scan "$work/changes.json" git --log-opts="-m HEAD" "$work/copy"
# gitleaks reads only changes from git, so each message goes in as a file named by its commit.
mkdir "$work/messages"
while IFS= read -r commit; do
  copy log -1 --format='%an%n%B' "$commit" > "$work/messages/$commit"
done < <(copy rev-list HEAD)
scan "$work/messages.json" dir "$work/messages"

field() { sed -nE "s/^ *\"$2\": \"(.*)\",?\$/\1/p" "$1"; }
found_changes=$(field "$work/changes.json" Commit | sort -u)
found_messages=$(field "$work/messages.json" File | sed 's|.*/||' | sort -u)
if ! grep -qx "$in_file" <<<"$found_changes" || ! grep -qx "$in_message" <<<"$found_messages"; then
  echo "::error::The scan missed a planted fake key, so a clean result can't be trusted."
  exit 1
fi

failed=0
for commit in $(grep -vx "$in_file" <<<"$found_changes" || true); do
  echo "::error::Commit $commit adds what looks like a secret: $(copy show -s --format=%s "$commit" | sed -E 's/sk-ant-[^ ]+/<key>/g')"
  failed=1
done
for commit in $(grep -vx "$in_message" <<<"$found_messages" || true); do
  echo "::error::The message of commit $commit has what looks like a secret."
  failed=1
done
if [[ $failed -ne 0 ]]; then
  echo "If one is real, revoke it first: anyone may have copied it already. README.md#secrets has the steps."
  exit 1
fi
echo "Both planted keys were found, and no other secret in $(git -C "$repo" rev-list --count HEAD) commits."
