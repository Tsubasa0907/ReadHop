#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
output_dir="$project_dir/build/bin"
mode="${1:-release}"

case "$mode" in
  dev | release) ;;
  *) printf 'usage: build-mas-helper.sh dev|release\n' >&2; exit 2 ;;
esac

mkdir -p "$output_dir"

build_universal() {
  local name="$1"
  shift
  local source_file="$project_dir/native/$name.swift"
  local arm64_binary="$output_dir/$name-arm64"
  local x64_binary="$output_dir/$name-x64"
  local universal_binary="$output_dir/$name"

  xcrun swiftc -O -whole-module-optimization \
    -target arm64-apple-macos12.0 "$@" \
    "$source_file" -o "$arm64_binary"
  xcrun swiftc -O -whole-module-optimization \
    -target x86_64-apple-macos12.0 "$@" \
    "$source_file" -o "$x64_binary"
  lipo -create "$arm64_binary" "$x64_binary" -output "$universal_binary"
  rm -f "$arm64_binary" "$x64_binary"
  chmod 755 "$universal_binary"
  printf 'Built native helper: %s\n' "$universal_binary"
}

build_universal readhop-eject -framework DiskArbitration
build_universal readhop-copy
