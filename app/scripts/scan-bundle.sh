#!/usr/bin/env bash
#
# Scans the built client bundle for credentials, so a key can never ship to browsers.
# Runs inside the gitleaks image that CI pins (.github/workflows/ci.yml).
#
# Before it trusts a clean result, it proves the scan works. It plants a freshly
# generated fake key in a copy of the bundle, and the scan has to find it. A scan
# that misses the fake key is broken, so the script fails instead of passing.
#
# usage: scan-bundle.sh <bundle-dir>

set -euo pipefail

bundle="${1:?usage: scan-bundle.sh <bundle-dir>}"
canary=$(mktemp -d)
trap 'rm -rf "$canary"' EXIT

# The canary: a copy of the bundle with a fake GitHub token in its JavaScript. The
# token is generated on the spot, so no real or reusable key exists anywhere.
cp -R "$bundle" "$canary/bundle"
script=$(find "$canary/bundle" -name '*.js' | sort | head -n 1)
if [[ -z "$script" ]]; then
  echo "::error::$bundle has no JavaScript to plant the fake key in."
  exit 1
fi
printf ';const canary="ghp_%s";\n' "$(od -An -N18 -tx1 /dev/urandom | tr -d ' \n')" >> "$script"

# A find exits 3 here, so a scanner error (exit 1) can't pass for one.
status=0
gitleaks dir --no-banner --redact --exit-code 3 --report-format json \
  --report-path "$canary/report.json" "$canary/bundle" || status=$?
if [[ $status -ne 3 ]] || ! grep -Eq '"RuleID": *"github-pat"' "$canary/report.json"; then
  echo "::error::The scan missed a planted fake key, so a clean result can't be trusted."
  exit 1
fi
echo "The scan caught the planted fake key. Scanning the bundle itself."

gitleaks dir --no-banner --redact "$bundle"
