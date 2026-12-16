# Sourced by both package verifiers after creating their temporary test root.
test_volume="/Volumes/Kindle"
test_disk=""

mount_test_volume() {
  if test -e "$test_volume" || test -L "$test_volume"; then
    printf '%s\n' "Disconnect the Kindle before running package tests." >&2
    return 1
  fi
  local image="$test_root/kindle-test.dmg"
  hdiutil create -quiet -size 64m -fs HFS+ -volname Kindle "$image"
  hdiutil attach -plist -nobrowse -mountpoint "$test_volume" "$image" > "$test_root/volume.plist"
  test_disk="$(plutil -extract system-entities.0.dev-entry raw "$test_root/volume.plist")"
  plutil -convert json -o - "$test_root/volume.plist" | node -e '
    const entries = JSON.parse(require("node:fs").readFileSync(0, "utf8"))["system-entities"];
    if (!entries.some(e => e["mount-point"] === process.argv[1])) process.exit(1);
  ' "$test_volume"
  mkdir "$test_volume/documents" "$test_volume/system"
}

detach_test_volume() {
  if test -n "$test_disk" && test -e "$test_disk"; then
    hdiutil detach "$test_disk" -quiet
  fi
}
