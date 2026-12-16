#!/usr/bin/env bash
set -euo pipefail

arch="${1:?usage: release-mac.sh arm64|x64}"
project_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

case "$arch" in
  arm64 | x64) ;;
  *)
    printf 'Unsupported architecture: %s\n' "$arch" >&2
    exit 2
    ;;
esac

"$project_dir/scripts/release-preflight.sh"

cd "$project_dir"
npx electron-builder --mac zip "--$arch" --publish never
"$project_dir/scripts/verify-release.sh" \
  "$project_dir/dist/Jidu-mac-$arch.zip" \
  "$arch"
