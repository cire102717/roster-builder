#!/usr/bin/env bash
#
# Scans the built client bundle for credentials in any format gitleaks recognises, so
# CI fails before such a key can reach browsers. Runs inside the gitleaks image that
# CI pins (.github/workflows/ci.yml).
#
# Before it trusts a clean result, it proves the scan works. It plants a freshly
# generated fake key in a copy of the bundle, and the scan has to find it. A scan
# that misses the fake key is broken, so the script fails instead of passing.
#
# usage: scan-bundle.sh <bundle-dir>

set -euo pipefail

bundle="${1:?usage: scan-bundle.sh <bundle-dir>}"

# Only gitleaks' built-in rules apply, and nothing can excuse a finding: no config
# from the environment (a build step can set it through $GITHUB_ENV), no
# .gitleaks.toml or .gitleaksignore file, and no gitleaks:allow comment.
unset GITLEAKS_CONFIG GITLEAKS_CONFIG_TOML
settings=$(find "$bundle" -name '.gitleaks*')
if [[ -n "$settings" ]]; then
  echo "::error::The bundle contains gitleaks settings, which could hide a finding: $settings"
  exit 1
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/no-ignores"
scan() {
  gitleaks dir --no-banner --redact --ignore-gitleaks-allow \
    --gitleaks-ignore-path "$work/no-ignores" "$@"
}

# The canary: a copy of the bundle with a fake GitHub token in its JavaScript. The
# token is generated on the spot, so no real or reusable key exists anywhere.
cp -R "$bundle" "$work/bundle"
planted_file=$(find "$work/bundle" -name '*.js' | sort | head -n 1)
if [[ -z "$planted_file" ]]; then
  echo "::error::$bundle has no JavaScript to plant the fake key in."
  exit 1
fi
printf ';const canary="ghp_%s";\n' "$(od -An -N18 -tx1 /dev/urandom | tr -d ' \n')" >> "$planted_file"

# A find exits 3 here, so a scanner error (exit 1) can't pass for one.
status=0
scan --exit-code 3 --report-format json --report-path "$work/report.json" "$work/bundle" || status=$?
if [[ $status -ne 3 ]] || ! grep -Eq '"RuleID": *"github-pat"' "$work/report.json"; then
  echo "::error::The scan missed a planted fake key, so a clean result can't be trusted."
  exit 1
fi
echo "The scan caught the planted fake key. Scanning the bundle itself."

scan "$bundle"
