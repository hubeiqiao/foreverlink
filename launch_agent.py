"""Generate a per-user launchd plist. Installing it is an explicit step."""
import argparse
from pathlib import Path
import plistlib
import re
import sys

parser = argparse.ArgumentParser()
parser.add_argument('origin')
parser.add_argument('--seconds', type=int, default=300)
args = parser.parse_args()
if not re.fullmatch(r'https://[a-z0-9.-]+', args.origin):
    parser.error('Use the canonical HTTPS origin without a trailing slash')
if args.seconds < 60:
    parser.error('Use at least 60 seconds')
script = Path(__file__).with_name('sync.py').resolve()
plistlib.dump({
    'Label': 'local.forever-mcp.sync',
    'ProgramArguments': [sys.executable, str(script), args.origin],
    'StartInterval': args.seconds,
    'RunAtLoad': True,
}, sys.stdout.buffer)
