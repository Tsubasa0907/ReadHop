#!/usr/bin/env bash
set -euo pipefail

arch="${1:?usage: adhoc-sign-and-zip.sh arm64|x64}"
project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

case "$arch" in
  arm64)
    app_dir="$project_dir/dist/mac-arm64"
    ;;
  x64)
    app_dir="$project_dir/dist/mac"
    ;;
  *)
    echo "Unsupported architecture: $arch" >&2
    exit 2
    ;;
esac

source_app="$app_dir/即读.app"
output_zip="$project_dir/dist/Jidu-mac-$arch-dev.zip"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

test -d "$source_app" || {
  echo "Missing packaged application: $source_app" >&2
  exit 2
}

# Signing inside Documents can pick up File Provider metadata, so stage outside it.
ditto --norsrc --noextattr "$source_app" "$stage/即读.app"
xattr -cr "$stage/即读.app"
codesign --force --deep --sign - --timestamp=none "$stage/即读.app"
xattr -cr "$stage/即读.app"
codesign --verify --deep --strict --verbose=2 "$stage/即读.app"

rm -f "$output_zip"
ditto -c -k --norsrc --keepParent "$stage/即读.app" "$output_zip"
printf '%s\n' "$output_zip"
