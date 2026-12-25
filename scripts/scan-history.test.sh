#!/usr/bin/env bash
#
# Tests for scan-history.sh and the hooks in scripts/hooks, on throwaway repos with freshly
# generated fake keys. They need gitleaks, so CI runs them in its image.
#
# usage: scan-history.test.sh

set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export HOME="$work" GIT_CONFIG_NOSYSTEM=1
passed=0 failed=0

random() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
key() { printf 'sk-ant-%s-%s' "$1" "$(random 24)"; }

expect() { # <pass|fail> <name> <command...>
  local want="$1" name="$2" got=pass
  shift 2
  "$@" > "$work/out" 2>&1 || got=fail
  if [[ $got == "$want" ]]; then
    passed=$((passed + 1))
  else
    failed=$((failed + 1))
    echo "FAILED: $name (expected $want)"
    cat "$work/out"
  fi
}

shows() { # <pattern> <name>: the last command's output has it.
  cp "$work/out" "$work/shown"
  expect pass "$2" grep -q -- "$1" "$work/shown"
}

new_repo() { # Makes a repo with one clean commit, the scan's files, and no hooks yet.
  repo=$(mktemp -d "$work/repo.XXXXXX")
  mkdir "$repo/scripts"
  cp -R "$here/hooks" "$here/gitleaks.toml" "$here/scan-history.sh" "$repo/scripts/"
  git init -q -b main "$repo"
  cd "$repo" || exit 1
  git config user.name test
  git config user.email test@example.com
  git add .
  git commit -q -m "Start"
}
commit_file() { printf '%s\n' "$1" > "$2"; git add -f "$2"; git commit -q -m "${3:-Change}"; }
scan() { bash "$here/scan-history.sh" "$repo"; }

# --- The history scan ---

new_repo
expect pass "a clean history" scan

for kind in api03 admin01 oat01 usr01; do
  new_repo
  commit_file "KEY=$(key $kind)" .env
  expect fail "an Anthropic $kind key in a file" scan
done

new_repo
commit_file "const k = 'ghp_$(random 18)'" a.js
expect fail "another provider's key" scan

new_repo
secret=$(key api03)
commit_file "$secret" notes.txt
git rm -q notes.txt && git commit -q -m "Remove it"
expect fail "a key that a later commit removed" scan
cp "$work/out" "$work/kept"
expect fail "the output doesn't repeat the key" grep -qF "$secret" "$work/kept"

new_repo
git commit -q --allow-empty -m "Use $(key api03)"
expect fail "a key in a commit message" scan

new_repo
git checkout -q -b side && commit_file side b.txt && git checkout -q main && commit_file main c.txt
git merge -q --no-commit --no-ff side > "$work/out" 2>&1 && key api03 > d.txt && git add d.txt && git commit -q -m "Merge"
expect fail "a key that only a merge adds" scan

new_repo
commit_file "$(key api03) # gitleaks:allow" a.txt
printf '%s:a.txt:any-anthropic-key:1\n' "$(git rev-parse HEAD)" > .gitleaksignore
git add . && git commit -q -m "Excuse it"
expect fail "a key with excuses in the repo" scan
printf '[[rules]]\nid = "none"\nregex = "never-matches"\n' > "$work/none.toml"
expect fail "a key with a config in the environment" env GITLEAKS_CONFIG="$work/none.toml" \
  bash "$here/scan-history.sh" "$repo"

new_repo
mkdir "$work/bin"
printf '#!/bin/sh\nexit 0\n' > "$work/bin/gitleaks"
chmod +x "$work/bin/gitleaks"
expect fail "a scanner that finds nothing" env PATH="$work/bin:$PATH" bash "$here/scan-history.sh" "$repo"
shows "can't be trusted" "a scanner that finds nothing is named as the problem"

commit_file two two.txt
git clone -q --depth 1 "file://$repo" "$work/shallow"
expect fail "a shallow clone" bash "$here/scan-history.sh" "$work/shallow"
shows "shallow" "a shallow clone is named as the problem"

# --- The hooks ---

new_repo
git config core.hooksPath scripts/hooks
expect pass "the hooks let a clean commit through" commit_file fine a.txt "A fine message"
key api03 > .env && git add -f .env
expect fail "the hook stops a staged key" git commit -q -m "Add"
expect fail "the hook stops it with -a too" git commit -q -a -m "Add"
git rm -q --cached .env
expect fail "the hook stops a key in a message" git commit -q --allow-empty -m "Use $(key api03)"
expect fail "an allow comment doesn't help" commit_file "$(key api03) # gitleaks:allow" b.txt
git rm -q -f --cached b.txt
git worktree add -q "$work/tree" -b other
expect fail "the hook works in a worktree and a subfolder" bash -c \
  "cd '$work/tree/scripts' && printf '%s' '$(key api03)' > k.txt && git add k.txt && git commit -q -m Add"
no_gitleaks=$(mktemp -d "$work/path.XXXXXX")
for tool in bash dirname env git mktemp rmdir; do ln -s "$(command -v $tool)" "$no_gitleaks/$tool"; done
expect fail "no commit without gitleaks" env PATH="$no_gitleaks" git commit -q --allow-empty -m "Fine"
shows "gitleaks isn't installed" "a missing gitleaks is named as the problem"
expect pass "nothing but the clean commit got in" test "$(git rev-list --count HEAD)" = 2

echo "$passed passed, $failed failed"
[[ $failed -eq 0 ]]
