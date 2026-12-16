#!/usr/bin/env bash
set -euo pipefail

mode="${1:?usage: mas-preflight.sh dev|release}"
project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

fail() {
  printf 'Mac App Store preflight failed: %s\n' "$1" >&2
  exit 1
}

case "$mode" in
  dev | release) ;;
  *) fail "mode must be dev or release." ;;
esac

test "$(uname -s)" = "Darwin" || fail "macOS is required."
test -n "${JIDU_MAS_PROVISIONING_PROFILE:-}" ||
  fail "JIDU_MAS_PROVISIONING_PROFILE is not set."
test -f "$JIDU_MAS_PROVISIONING_PROFILE" ||
  fail "the provisioning profile does not exist."
test -x "$project_dir/build/bin/readhop-eject" ||
  fail "the bundled eject helper has not been built."
test -x "$project_dir/build/bin/readhop-copy" ||
  fail "the bundled copy helper has not been built."

node -e '
  const pkg = require(process.argv[1]);
  if (pkg.readhopMode !== "local-only") process.exit(1);
  if (pkg.build.protocols) process.exit(2);
' "$project_dir/package.json" || fail "the package is not configured as local-only."

identities="$(security find-identity -v -p codesigning 2>/dev/null || true)"
if test "$mode" = dev; then
  grep -q 'Apple Development:' <<<"$identities" ||
    fail "no Apple Development signing identity is available."
else
  grep -Eq 'Apple Distribution:|3rd Party Mac Developer Application:' \
    <<<"$identities" ||
    fail "no Apple Distribution signing identity is available."
fi

printf 'Mac App Store %s preflight passed.\n' "$mode"
