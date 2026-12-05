"""Generate a per-user launchd plist. Installing it is an explicit step.

Default: the five-minute SavedVariables snapshot sync (local.forever-mcp.sync).
--live: the always-on log follower (local.forever-mcp.live), restarted if it exits.
"""
import argparse
from pathlib import Path
import plistlib
import re
import sys

parser = argparse.ArgumentParser()
parser.add_argument('origin')
parser.add_argument('--seconds', type=int, default=300)
parser.add_argument('--live', action='store_true')
args = parser.parse_args()
if not re.fullmatch(r'https://[a-z0-9.-]+', args.origin):
    parser.error('Use the canonical HTTPS origin without a trailing slash')
if args.seconds < 60:
    parser.error('Use at least 60 seconds')
here = Path(__file__).resolve().parent
if args.live:
    plist = {
        'Label': 'local.forever-mcp.live',
        'ProgramArguments': [sys.executable, str(here / 'live.py'), args.origin],
        'EnvironmentVariables': {'PYTHONPATH': str(here)},
        'KeepAlive': True,
        'RunAtLoad': True,
        'ThrottleInterval': 30,
        'ProcessType': 'Background',
        'StandardErrorPath': str(here / 'live.err.log'),
    }
else:
    plist = {
        'Label': 'local.forever-mcp.sync',
        'ProgramArguments': [sys.executable, str(here / 'sync.py'), args.origin],
        'StartInterval': args.seconds,
        'RunAtLoad': True,
    }
plistlib.dump(plist, sys.stdout.buffer)
