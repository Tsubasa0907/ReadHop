#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

fail() {
  printf 'Release preflight failed: %s\n' "$1" >&2
  exit 1
}

test "$(uname -s)" = "Darwin" || fail "macOS is required."
xcrun --find notarytool >/dev/null ||
  fail "Xcode command-line tools are unavailable or the Xcode license is not accepted."
node -e '
  const pkg = require(process.argv[1]);
  if (pkg.readhopMode !== "local-only") process.exit(1);
  if (pkg.build.protocols) process.exit(2);
' "$project_dir/package.json" || fail "the package is not configured as local-only."
test -x "$project_dir/build/bin/readhop-copy" ||
  fail "the native copy helper has not been built."
test -x "$project_dir/build/bin/readhop-eject" ||
  fail "the native eject helper has not been built."

identities="$(security find-identity -v -p codesigning 2>/dev/null || true)"
if ! grep -q 'Developer ID Application:' <<<"$identities" &&
  test -z "${CSC_LINK:-}"; then
  fail "No Developer ID Application certificate is available."
fi

has_api_key=false
if test -n "${APPLE_API_KEY:-}" &&
  test -n "${APPLE_API_KEY_ID:-}" &&
  test -n "${APPLE_API_ISSUER:-}"; then
  has_api_key=true
fi

has_apple_id=false
if test -n "${APPLE_ID:-}" &&
  test -n "${APPLE_APP_SPECIFIC_PASSWORD:-}" &&
  test -n "${APPLE_TEAM_ID:-}"; then
  has_apple_id=true
fi

has_keychain_profile=false
if test -n "${APPLE_KEYCHAIN_PROFILE:-}"; then
  has_keychain_profile=true
fi

if test "$has_api_key" != true &&
  test "$has_apple_id" != true &&
  test "$has_keychain_profile" != true; then
  fail "No complete Apple notarization credential set is configured."
fi

printf '%s\n' "Release preflight passed."
