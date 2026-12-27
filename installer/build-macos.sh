#!/bin/bash
# Build dist/ForeverLinkSetup-macos. This file is an input of the program: see tools/helper-release.mjs.
set -euo pipefail
python3 -m venv "$RUNNER_TEMP/build-python"
python="$RUNNER_TEMP/build-python/bin/python"
"$python" -m pip install --require-hashes -r installer/requirements-build.txt
"$python" -m PyInstaller --noconfirm installer/ForeverLink.spec
lipo dist/ForeverLinkSetup-macos -verify_arch arm64 x86_64
