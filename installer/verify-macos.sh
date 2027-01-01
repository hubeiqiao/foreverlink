#!/bin/bash
# Accept only a notarized image and app from the configured team, version and commit.
set -euo pipefail
image=${1:?Missing disk image}
team=${2:?Missing Team ID}
revision=${3:?Missing source revision}
[[ $team =~ ^[A-Z0-9]{10}$ && $revision =~ ^[a-f0-9]{40}$ ]]
verify_signature() {
  codesign --verify --strict --deep "$1"
  local details
  details=$(codesign --display --verbose=4 "$1" 2>&1)
  grep -Fqx "TeamIdentifier=$team" <<<"$details"
  grep -q '^Authority=Developer ID Application: ' <<<"$details"
  xcrun stapler validate "$1"
}
verify_signature "$image"
spctl -a -t open --context context:primary-signature "$image"
mount=$(mktemp -d "${RUNNER_TEMP:?}/check.XXXXXXXX")
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$image"
trap 'hdiutil detach "$mount"' EXIT
app="$mount/ForeverLink.app"
[[ -d "$app" && ! -L "$app" ]]
[[ $(readlink "$mount/Applications") == /Applications && -s "$mount/.DS_Store" && -s "$mount/.background.tiff" ]]
verify_signature "$app"
spctl -a -t execute "$app"
for name in ForeverLink ForeverLinkWindow; do
  for arch in arm64 x86_64; do lipo "$app/Contents/MacOS/$name" -verify_arch "$arch"; done
done
plist="$app/Contents/Info.plist"
version=$(python3 -c 'import json; print(json.load(open("data/helper-release.json"))["version"])')
[[ $(plutil -extract CFBundleIdentifier raw "$plist") == com.wowforeverlink.ForeverLink ]]
[[ $(plutil -extract CFBundleShortVersionString raw "$plist") == "$version" ]]
[[ $(plutil -extract ForeverLinkSource raw "$plist") == "$revision" ]]
key=$(plutil -extract SUPublicEDKey raw "$plist" 2>/dev/null || true)
[[ "$key" == "${FOREVERLINK_UPDATE_PUBLIC_KEY:-}" ]]
if [[ -n "$key" ]]; then
  for arch in arm64 x86_64; do lipo "$app/Contents/MacOS/ForeverLinkUpdate" -verify_arch "$arch"; done
  [[ $(plutil -extract SUFeedURL raw "$plist") == "https://wowforeverlink.com/updates/mac/$version.xml" ]]
  for setting in SUEnableAutomaticChecks SUAllowsAutomaticUpdates SUSendProfileInfo SUAllowsKeyRotationBeforeExtraction; do
    [[ $(plutil -extract "$setting" raw "$plist") == false ]]
  done
  for setting in SUVerifyUpdateBeforeExtraction SURequireSignedFeed SURequireFeedBundleIdentifier; do
    [[ $(plutil -extract "$setting" raw "$plist") == true ]]
  done
fi
