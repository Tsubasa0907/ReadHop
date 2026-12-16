#!/usr/bin/env bash
set -euo pipefail

zip_path="${1:?usage: verify-dev-build.sh ZIP_PATH arm64|x64}"
expected_arch="${2:?usage: verify-dev-build.sh ZIP_PATH arm64|x64}"
project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
test_root="$(mktemp -d "${TMPDIR:-/tmp}/jidu-local-dev.XXXXXX")"
app_pid=""
debug_port=$((20000 + RANDOM % 20000))
tamper_debug_port=$((45000 + RANDOM % 5000))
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

ditto -x -k "$zip_path" "$test_root"
app_path="$test_root/即读.app"
executable="$app_path/Contents/MacOS/即读"
asar_path="$app_path/Contents/Resources/app.asar"
fuse_cli="$project_dir/node_modules/@electron/fuses/dist/bin.js"
asar_cli="$project_dir/node_modules/@electron/asar/bin/asar.js"

codesign --verify --deep --strict --verbose=2 "$app_path"

test -f "$fuse_cli" || { printf '%s\n' "Missing @electron/fuses CLI." >&2; exit 1; }
fuse_output="$(FORCE_COLOR=0 node "$fuse_cli" read --app "$app_path")"
for expected_fuse in \
  "RunAsNode is Disabled" \
  "EnableCookieEncryption is Enabled" \
  "EnableNodeOptionsEnvironmentVariable is Disabled" \
  "EnableNodeCliInspectArguments is Disabled" \
  "EnableEmbeddedAsarIntegrityValidation is Enabled" \
  "OnlyLoadAppFromAsar is Enabled"; do
  grep -Fq "$expected_fuse" <<<"$fuse_output" || {
    printf 'Required Electron fuse is not set: %s\n' "$expected_fuse" >&2
    exit 1
  }
done

asar_list="$(node "$asar_cli" list "$asar_path")"
grep -Fq '/src/main.cjs' <<<"$asar_list"
for forbidden in \
  account-client.cjs app-store-purchase.cjs encrypted-credential-store.cjs \
  offline-entitlement.cjs service-config.cjs trial-client.cjs google-g.svg; do
  if grep -Fq "$forbidden" <<<"$asar_list"; then
    printf 'Local-only package contains forbidden module: %s\n' "$forbidden" >&2
    exit 1
  fi
done

case "$expected_arch" in
  arm64) binary_arch="arm64" ;;
  x64)
    binary_arch="x86_64"
    test "$(uname -m)" = "arm64" && startup_timeout=600
    ;;
  *) printf 'Unsupported architecture: %s\n' "$expected_arch" >&2; exit 2 ;;
esac

/usr/bin/file "$executable" | grep -q "Mach-O 64-bit executable $binary_arch"
if spctl --assess --type execute "$app_path" >/dev/null 2>&1; then
  printf '%s\n' "Development build unexpectedly passed Gatekeeper." >&2
  exit 1
fi

xattr -cr "$app_path"
mkdir -p "$test_root/UserData"
mount_test_volume

printf '%s\n' 'require("node:fs").writeFileSync(process.env.JIDU_NODE_OPTIONS_PROBE, "loaded");' \
  >"$test_root/node-options-probe.cjs"
run_as_node_probe="$test_root/run-as-node-loaded"
ELECTRON_RUN_AS_NODE=1 \
"$executable" "--user-data-dir=$test_root/RunAsNodeUserData" -e "require('node:fs').writeFileSync('$run_as_node_probe', 'loaded')" \
  >"$test_root/run-as-node.log" 2>&1 &
app_pid=$!
sleep 2
test ! -e "$run_as_node_probe" || { printf '%s\n' "RunAsNode bypass executed." >&2; exit 1; }
kill "$app_pid" 2>/dev/null || true
wait "$app_pid" 2>/dev/null || true
app_pid=""

JIDU_NODE_OPTIONS_PROBE="$test_root/node-options-loaded" \
NODE_OPTIONS="--require=$test_root/node-options-probe.cjs" \
"$executable" \
  "--user-data-dir=$test_root/UserData" \
  "--remote-debugging-port=$debug_port" \
  >"$test_root/app.log" 2>&1 &
app_pid=$!

node "$project_dir/scripts/renderer-smoke-test.cjs" "$debug_port" "$startup_timeout"
node "$project_dir/scripts/e2e-import-test.cjs" \
  "$debug_port" "$test_volume/documents"
test ! -e "$test_root/node-options-loaded" || {
  printf '%s\n' "NODE_OPTIONS loaded an injected module." >&2
  exit 1
}
kill -0 "$app_pid" 2>/dev/null || {
  printf '%s\n' "Development app exited during verification:" >&2
  sed -n '1,200p' "$test_root/app.log" >&2
  exit 1
}
kill "$app_pid"
wait "$app_pid" 2>/dev/null || true
app_pid=""

mkdir -p "$test_root/Tampered"
ditto --norsrc --noextattr "$app_path" "$test_root/Tampered/即读.app"
printf '7' | dd \
  of="$test_root/Tampered/即读.app/Contents/Resources/app.asar" \
  bs=1 seek=104 conv=notrunc status=none
codesign --force --deep --sign - --timestamp=none "$test_root/Tampered/即读.app"
"$test_root/Tampered/即读.app/Contents/MacOS/即读" \
  "--user-data-dir=$test_root/TamperedUserData" \
  "--remote-debugging-port=$tamper_debug_port" \
  >"$test_root/tampered-app.log" 2>&1 &
app_pid=$!
if node "$project_dir/scripts/renderer-smoke-test.cjs" "$tamper_debug_port" 5 >/dev/null 2>&1; then
  printf '%s\n' "Tampered app.asar executed the application." >&2
  exit 1
fi
kill "$app_pid" 2>/dev/null || true
wait "$app_pid" 2>/dev/null || true
app_pid=""

printf 'Development local-only build verification passed: %s\n' "$zip_path"
