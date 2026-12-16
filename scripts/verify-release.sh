#!/usr/bin/env bash
set -euo pipefail

zip_path="${1:?usage: verify-release.sh ZIP_PATH arm64|x64}"
expected_arch="${2:?usage: verify-release.sh ZIP_PATH arm64|x64}"
project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
test_root="$(mktemp -d "${TMPDIR:-/tmp}/jidu-release.XXXXXX")"
app_pid=""
debug_port=$((20000 + RANDOM % 20000))
startup_timeout=10
source "$project_dir/scripts/test-volume.sh"

cleanup() {
  if test -n "$app_pid" && kill -0 "$app_pid" 2>/dev/null; then
    kill "$app_pid" 2>/dev/null || true
    wait "$app_pid" 2>/dev/null || true
  fi
  detach_test_volume
  rm -rf "$test_root"
}
trap cleanup EXIT

test -f "$zip_path" || {
  printf 'Missing release archive: %s\n' "$zip_path" >&2
  exit 2
}

ditto -x -k "$zip_path" "$test_root"
app_path="$test_root/即读.app"
executable="$app_path/Contents/MacOS/即读"

codesign --verify --deep --strict --verbose=2 "$app_path"
signature="$(codesign --display --verbose=4 "$app_path" 2>&1)"
grep -q 'Authority=Developer ID Application:' <<<"$signature" || {
  printf '%s\n' "Release is not signed with Developer ID Application." >&2
  exit 1
}

case "$expected_arch" in
  arm64)
    binary_arch="arm64"
    ;;
  x64)
    binary_arch="x86_64"
    if test "$(uname -m)" = "arm64"; then
      startup_timeout=60
    fi
    ;;
  *)
    printf 'Unsupported architecture: %s\n' "$expected_arch" >&2
    exit 2
    ;;
esac

lipo -archs "$executable" | tr ' ' '\n' | grep -qx "$binary_arch" || {
  printf 'Release executable does not contain %s.\n' "$binary_arch" >&2
  exit 1
}

xcrun stapler validate "$app_path"
spctl --assess --type execute --verbose=4 "$app_path"

xattr -w com.apple.quarantine \
  '0083;00000000;Jidu Release Verification;' \
  "$app_path"
spctl --assess --type execute --verbose=4 "$app_path"

mkdir -p "$test_root/UserData"

mount_test_volume

"$executable" \
  "--user-data-dir=$test_root/UserData" \
  "--remote-debugging-port=$debug_port" \
  >"$test_root/app.log" 2>&1 &
app_pid=$!

node "$project_dir/scripts/renderer-smoke-test.cjs" \
  "$debug_port" \
  "$startup_timeout"
node "$project_dir/scripts/e2e-import-test.cjs" \
  "$debug_port" \
  "$test_volume/documents"
kill -0 "$app_pid" 2>/dev/null || {
  printf '%s\n' "Packaged app exited during startup:" >&2
  sed -n '1,160p' "$test_root/app.log" >&2
  exit 1
}

printf 'Release verification passed: %s\n' "$zip_path"
