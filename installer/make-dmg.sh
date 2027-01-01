#!/bin/bash
set -euo pipefail
python3 -m venv "${RUNNER_TEMP:?}/dmg-python"
python="$RUNNER_TEMP/dmg-python/bin/python"
"$python" -m pip install --require-hashes -r installer/requirements-dmg.txt
"$python" -m dmgbuild -s installer/dmg/settings.py ForeverLink "$1"
