"""Publish an updated snapshot using a macOS Keychain item."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

from snapshot import snapshot
import questdb

SERVICE = 'Forever MCP snapshot upload'


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def publish(origin, state, get_token, opener, path='/snapshot', build=snapshot):
    if not re.fullmatch(r'https://[a-z0-9.-]+', origin):
        raise ValueError('Use the canonical HTTPS origin without a trailing slash')
    state.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with state.with_name(state.name + '.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        return publish_locked(origin, state, get_token, opener, path, build)


def publish_locked(origin, state, get_token, opener, path, build):
    started = time.time_ns() // 1_000_000
    doc = build()
    digest = hashlib.sha256(json.dumps([origin, path, doc], sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    if state.exists() and state.read_text() == digest:
        return False
    token = get_token()
    if len(token) < 32:
        raise ValueError('Upload token missing or invalid')
    payload = json.dumps({**doc, 'generation': started}, sort_keys=True, separators=(',', ':')).encode()
    request = urllib.request.Request(origin + path, payload, {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json',
        'User-Agent': 'ForeverMCP/1.0',
    }, method='PUT')
    with opener.open(request, timeout=30) as response:
        if response.status != 204:
            raise ValueError('Unexpected upload status')
    temporary = state.with_suffix('.tmp')
    temporary.write_text(digest)
    temporary.replace(state)
    return True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('origin')
    parser.add_argument('--state', type=Path, default=Path.home() / 'Library/Application Support/ForeverMCP/last-upload')
    options = parser.parse_args()
    os.umask(0o077)

    def keychain_token():
        return subprocess.check_output([
            '/usr/bin/security', 'find-generic-password', '-s', SERVICE,
            '-a', options.origin, '-w',
        ], stderr=subprocess.DEVNULL, text=True).rstrip('\n')

    try:
        state = options.state.with_suffix('.' + hashlib.sha256(options.origin.encode()).hexdigest()[:12])
        updated = publish(options.origin, state, keychain_token, urllib.request.build_opener(NoRedirect))
        print('Snapshot synchronized' if updated else 'Snapshot unchanged')
        # Quest-chain data changes only when the QuestieDB addon updates; its digest gates the upload.
        if questdb.TOC.exists():
            quests = publish(options.origin, state.with_name(state.name + '.questdb'), keychain_token,
                             urllib.request.build_opener(NoRedirect), '/questdb', questdb.build)
            print('Quest data synchronized' if quests else 'Quest data unchanged')
    except urllib.error.HTTPError as error:
        print(f'Snapshot sync failed (HTTP {error.code})', file=sys.stderr)
        return 1
    except (OSError, subprocess.CalledProcessError, ValueError):
        print('Snapshot sync failed. Check the game save, Worker origin and Keychain item.', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
