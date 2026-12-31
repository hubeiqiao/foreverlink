#!/bin/bash
# Build the legacy executable and a Finder app. Only sign-macos.sh produces a release image.
set -euo pipefail
python3 -m venv "$RUNNER_TEMP/build-python"
python="$RUNNER_TEMP/build-python/bin/python"
"$python" -m pip install --require-hashes -r installer/requirements-build.txt
"$python" -m PyInstaller --clean --noconfirm installer/ForeverLink.spec
lipo dist/ForeverLinkSetup-macos -verify_arch arm64 x86_64

stage=$(mktemp -d "$RUNNER_TEMP/app.XXXXXXXX")
app="$stage/ForeverLink.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp dist/ForeverLinkSetup-macos "$app/Contents/MacOS/ForeverLink"
icons="$stage/ForeverLink.iconset"
mkdir "$icons"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" public/icon.png --out "$icons/icon_${size}x${size}.png" >/dev/null
  sips -z "$((size * 2))" "$((size * 2))" public/icon.png --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/ForeverLink.icns"
"$python" - "$app" "$(git rev-parse HEAD)" <<'PY'
import json
from pathlib import Path
import plistlib
import sys

version = json.loads(Path('data/helper-release.json').read_text())['version']
info = dict(CFBundleName='ForeverLink', CFBundleDisplayName='ForeverLink', CFBundleExecutable='ForeverLink',
            CFBundleIconFile='ForeverLink.icns', CFBundleIdentifier='com.wowforeverlink.ForeverLink',
            CFBundlePackageType='APPL', CFBundleShortVersionString=version, CFBundleVersion=version,
            NSHighResolutionCapable=True, LSMinimumSystemVersion='11.0', ForeverLinkSource=sys.argv[2],
            CFBundleLocalizations=['en', 'zh-Hans'])
(Path(sys.argv[1]) / 'Contents/Info.plist').write_bytes(plistlib.dumps(info))
PY
# Remove only stale build output, never an installed app.
if [[ -e dist/ForeverLink.app ]]; then mv dist/ForeverLink.app "$stage/previous.app"; fi
mv "$app" dist/
if [[ -z "${FOREVERLINK_IDENTITY:-}" ]]; then
  codesign --force --sign - dist/ForeverLink.app
  codesign --verify --strict --deep dist/ForeverLink.app
  bash installer/make-dmg.sh dist/ForeverLink-macos-unsigned.dmg
fi
