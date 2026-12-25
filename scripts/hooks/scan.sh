# Shared by the hooks beside it. scan <gitleaks arguments> fails on a secret, and if it can't scan.

scan() {
  if ! command -v gitleaks > /dev/null; then
    echo "The commit was stopped: gitleaks isn't installed, so it can't be checked for secrets. Run: brew install gitleaks" >&2
    return 1
  fi
  local ignores status=0
  ignores=$(mktemp -d)
  env -u GITLEAKS_CONFIG -u GITLEAKS_CONFIG_TOML gitleaks "$@" \
    --config "$(git rev-parse --show-toplevel)/scripts/gitleaks.toml" --no-banner --verbose \
    --log-level error --redact --ignore-gitleaks-allow --gitleaks-ignore-path "$ignores" >&2 || status=$?
  rmdir "$ignores"
  if [[ $status -ne 0 ]]; then
    echo "The commit was stopped: it has what looks like a secret, or the scan failed. See README.md#secrets." >&2
  fi
  return "$status"
}
