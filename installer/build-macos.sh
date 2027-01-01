#!/bin/bash
# Build the legacy executable and a Finder app. Only sign-macos.sh produces a release image.
set -euo pipefail
python3 installer/update_dependencies.py
python3 -m venv "$RUNNER_TEMP/build-python"
python="$RUNNER_TEMP/build-python/bin/python"
"$python" -m pip install --require-hashes -r installer/requirements-build.txt
"$python" -m PyInstaller --clean --noconfirm installer/ForeverLink.spec
# The lipo in Xcode 27 accepts one architecture per call.
for arch in arm64 x86_64; do lipo dist/ForeverLinkSetup-macos -verify_arch "$arch"; done

stage=$(mktemp -d "$RUNNER_TEMP/app.XXXXXXXX")
app="$stage/ForeverLink.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp dist/ForeverLinkSetup-macos "$app/Contents/MacOS/ForeverLink"
clang -arch arm64 -arch x86_64 -mmacosx-version-min=11.0 -fobjc-arc -framework Cocoa -framework WebKit \
  installer/window-macos.m -o "$app/Contents/MacOS/ForeverLinkWindow"
if [[ -z "${FOREVERLINK_IDENTITY:-}" ]]; then codesign --force --sign - "$app/Contents/MacOS/ForeverLinkWindow"; fi
if [[ -n "${FOREVERLINK_UPDATE_PUBLIC_KEY:-}" ]]; then
  native="$RUNNER_TEMP/native-update"
  frameworks="$app/Contents/Frameworks"
  mkdir -p "$frameworks"
  ditto "$native/Sparkle.framework" "$frameworks/Sparkle.framework"
  cp "$native/LICENSE" "$app/Contents/Resources/Sparkle-LICENSE"
  clang -arch arm64 -arch x86_64 -mmacosx-version-min=12.0 -fobjc-arc -framework Cocoa \
    -F "$frameworks" -framework Sparkle -Wl,-rpath,@executable_path/../Frameworks \
    installer/update-macos.m -o "$app/Contents/MacOS/ForeverLinkUpdate"
  if [[ -z "${FOREVERLINK_IDENTITY:-}" ]]; then
    codesign --force --sign - "$app/Contents/MacOS/ForeverLinkUpdate"
  fi
fi
icons="$stage/ForeverLink.iconset"
mkdir "$icons"
# The smallest sizes are drawn on their own. Shrinking the large one would lose the frame.
icon() {
  if [[ "$1" -le 32 ]]; then cp "installer/icons/mac-$1.png" "$2"; else sips -z "$1" "$1" installer/icons/mac.png --out "$2" >/dev/null; fi
}
for size in 16 32 128 256 512; do
  icon "$size" "$icons/icon_${size}x${size}.png"
  icon "$((size * 2))" "$icons/icon_${size}x${size}@2x.png"
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/ForeverLink.icns"
"$python" - "$app" "$(git rev-parse HEAD)" <<'PY'
import json
import os
from pathlib import Path
import plistlib
import sys

version = json.loads(Path('data/helper-release.json').read_text())['version']
info = dict(CFBundleName='ForeverLink', CFBundleDisplayName='ForeverLink', CFBundleExecutable='ForeverLink',
            CFBundleIconFile='ForeverLink.icns', CFBundleIdentifier='com.wowforeverlink.ForeverLink',
            CFBundlePackageType='APPL', CFBundleShortVersionString=version, CFBundleVersion=version,
            NSHighResolutionCapable=True, LSMinimumSystemVersion='11.0', ForeverLinkSource=sys.argv[2],
            CFBundleLocalizations=['en', 'zh-Hans'],
            # The app's window only loads its own pages from 127.0.0.1.
            NSAppTransportSecurity={'NSAllowsArbitraryLoadsInWebContent': True})
if key := os.environ.get('FOREVERLINK_UPDATE_PUBLIC_KEY'):
    info.update(SUPublicEDKey=key, SUFeedURL=f'https://wowforeverlink.com/updates/mac/{version}.xml',
                SUEnableAutomaticChecks=False, SUAllowsAutomaticUpdates=False, SUAutomaticallyUpdate=False,
                SUSendProfileInfo=False, SUEnableJavaScript=False, SUAllowsPackageUpdates=False,
                SUVerifyUpdateBeforeExtraction=True, SUAllowsKeyRotationBeforeExtraction=False,
                SURequireSignedFeed=True, SURequireFeedBundleIdentifier=True)
(Path(sys.argv[1]) / 'Contents/Info.plist').write_bytes(plistlib.dumps(info))
PY
# Remove only stale build output, never an installed app.
if [[ -e dist/ForeverLink.app ]]; then mv dist/ForeverLink.app "$stage/previous.app"; fi
mv "$app" dist/
if [[ -z "${FOREVERLINK_IDENTITY:-}" ]]; then
  codesign --force --sign - dist/ForeverLink.app
  codesign --verify --strict --deep dist/ForeverLink.app
fi
