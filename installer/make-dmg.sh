#!/bin/bash
set -euo pipefail
stage=$(mktemp -d "${RUNNER_TEMP:?}/image.XXXXXXXX")
ditto dist/ForeverLink.app "$stage/ForeverLink.app"
hdiutil create -ov -format UDZO -volname ForeverLink -srcfolder "$stage" "$1"
