#!/bin/bash
# Install the universal2 Python for the macOS build. This file is an input of the program: see tools/helper-release.mjs.
set -euo pipefail
pkg="$RUNNER_TEMP/python-3.13.14-macos11.pkg"
curl -fsSL https://www.python.org/ftp/python/3.13.14/python-3.13.14-macos11.pkg -o "$pkg"
printf '%s  %s\n' 8e58affb218c155a1dfdc27b291f817129669f8760e7a297adb2e4439ba5d2e8 "$pkg" | shasum -a 256 -c
sudo /usr/sbin/installer -pkg "$pkg" -target /
printf '%s\n' /Library/Frameworks/Python.framework/Versions/3.13/bin >> "$GITHUB_PATH"
