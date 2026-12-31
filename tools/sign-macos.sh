#!/bin/bash
# Release operator only. Use the universal2 build Python and an existing keychain profile.
set -euo pipefail
if [[ $# != 2 || -z "${1:-}" || -z "${2:-}" || "$1" != "Developer ID Application: "* ]]; then
  echo 'Usage: sign-macos.sh "Developer ID Application: identity (TEAMID)" "notarytool profile"' >&2
  exit 64
fi
cd "$(dirname "$0")/.."
identity=$1
profile=$2
team=$(printf '%s\n' "$identity" | sed -nE 's/^.*\(([A-Z0-9]{10})\)$/\1/p')
[[ -n "$team" ]] || { echo 'Expected a Developer ID Application identity including Team ID.' >&2; exit 64; }
git diff --quiet HEAD -- && [[ -z "$(git ls-files --others --exclude-standard -- installer companion addon/ForeverLink)" ]] ||
  { echo 'Build the exact committed release source.' >&2; exit 1; }
git ls-files --error-unmatch data/data-catalog.json >/dev/null
export RUNNER_TEMP
RUNNER_TEMP=$(mktemp -d "${TMPDIR:-/tmp}/ForeverLink-sign.XXXXXXXX")
trap 'rm -rf -- "$RUNNER_TEMP"' EXIT
# Sign *before* onefile archives the Python runtime, Tk and extension libraries.
FOREVERLINK_IDENTITY="$identity" FOREVERLINK_RELEASE=1 bash installer/build-macos.sh
app=dist/ForeverLink.app
image="$RUNNER_TEMP/ForeverLink-macos.dmg"
codesign --force --timestamp --options runtime --entitlements installer/macos.entitlements --sign "$identity" "$app"
codesign --verify --deep --strict "$app"
ditto -c -k --keepParent "$app" "$RUNNER_TEMP/app.zip"
xcrun notarytool submit "$RUNNER_TEMP/app.zip" --keychain-profile "$profile" --wait
xcrun stapler staple "$app"
bash installer/make-dmg.sh "$image"
codesign --timestamp --sign "$identity" "$image"
xcrun notarytool submit "$image" --keychain-profile "$profile" --wait
xcrun stapler staple "$image"
bash installer/verify-macos.sh "$image" "$team" "$(git rev-parse HEAD)"
mv "$image" dist/ForeverLink-macos.dmg
shasum -a 256 dist/ForeverLink-macos.dmg
