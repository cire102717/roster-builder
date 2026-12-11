#!/usr/bin/env bash
#
# Fails if raw source data is in the built client bundle. Only derived fields may ship
# (ADR-0005), so no column of a raw source file may appear in it as a whole word. The
# columns are listed in raw-columns.txt, beside this script.
#
# Before it trusts a clean result, it proves the check works. It plants every listed
# column in a copy of the bundle, as a raw file's header row, and must find each one. A
# check that misses one is broken, so the script fails instead of passing.
#
# usage: guard-raw-data.sh <bundle-dir>

set -euo pipefail
# The same byte order for sort and comm, whatever the runner's locale.
export LC_ALL=C

bundle="${1:?usage: guard-raw-data.sh <bundle-dir>}"
if [[ ! -d "$bundle" ]]; then
  echo "::error::There's no bundle at $bundle."
  exit 1
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
grep -v -e '^#' -e '^$' "$(dirname "$0")/raw-columns.txt" > "$work/columns" || true
if [[ ! -s "$work/columns" ]]; then
  echo "::error::raw-columns.txt lists no columns to look for."
  exit 1
fi

# found <dir> prints each listed column found in the directory as a whole word, with the
# file it's in, as file:column. grep exits 1 when it finds nothing, which isn't an error.
found() {
  local status=0
  grep -rowF -f "$work/columns" "$1" || status=$?
  [[ $status -le 1 ]]
}

# The canary: a copy of the bundle with every listed column in a script, as the header row
# of a raw file imported as text.
cp -R "$bundle" "$work/bundle"
planted_file=$(find "$work/bundle" -name '*.js' | sort | head -n 1)
if [[ -z "$planted_file" ]]; then
  echo "::error::$bundle has no JavaScript to plant the canary in."
  exit 1
fi
printf ';const canary="%s";\n' "$(paste -sd , "$work/columns")" >> "$planted_file"
missed=$(found "$work/bundle" | sed 's/^[^:]*://' | sort -u | comm -23 <(sort -u "$work/columns") -)
if [[ -n "$missed" ]]; then
  echo "::error::The guard missed planted raw columns, so a clean result can't be trusted: $(paste -sd , <<<"$missed")"
  exit 1
fi
echo "The guard found every planted raw column. Checking the bundle itself."

leaks=$(found "$bundle" | sort -u)
if [[ -n "$leaks" ]]; then
  echo "::error::Raw source data is in the client bundle. Only derived fields may ship (ADR-0005)."
  printf '%s\n' "$leaks" | sed "s|^$bundle/||; s|:| has raw column |"
  exit 1
fi
echo "No raw source data in the bundle."
