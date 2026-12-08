"""Write a current snapshot and catalog, optionally sending updated documents to a Worker."""
import argparse
import hashlib
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

from forever_config import DEFAULT_CONFIG, discover, load_config
from snapshot import snapshot
from state_files import NoRedirect, file_lock, read_json, write_json
import questdb

SERVICE = 'Forever MCP snapshot upload'
SNAPSHOT_LOCK_TIMEOUT = 120


UPLOAD_ERRORS = (urllib.error.URLError, TimeoutError, ConnectionError, HTTPException)


def upload_status(error):
    if isinstance(error, urllib.error.HTTPError):
        return f'HTTP {error.code}'
    if isinstance(error, subprocess.TimeoutExpired):
        cmd = error.cmd if isinstance(error.cmd, (list, tuple)) else [error.cmd]
        script = Path(str(cmd[1] if len(cmd) > 1 else cmd[0])).name
        return f'TimeoutExpired: {script} after {error.timeout:g}s'
    return type(error).__name__


def send_upload(open_request, request, timeout, *, attempts=1, on_success=None):
    for attempt in range(attempts):
        try:
            with open_request(request, timeout=timeout) as response:
                if response.status != 204:
                    raise ValueError(f'Unexpected upload status HTTP {response.status}')
                if on_success:
                    on_success(response.headers)
            return
        except UPLOAD_ERRORS as error:
            if attempt + 1 == attempts or (isinstance(error, urllib.error.HTTPError) and not 500 <= error.code < 600):
                raise
            if isinstance(error, urllib.error.HTTPError):
                error.close()
            delay = 2 ** attempt
            print(f'{request.selector} upload failed ({upload_status(error)}). Retrying in {delay}s.',
                  file=sys.stderr, flush=True)
            time.sleep(delay)


def publish(origin, state, get_token, opener, path='/snapshot', build=snapshot, *, attempts=1):
    if not re.fullmatch(r'https://[a-z0-9.-]+', origin):
        raise ValueError('Use the canonical HTTPS origin without a trailing slash')
    with file_lock(state.with_name(state.name + '.lock')):
        return publish_locked(origin, state, get_token, opener, path, build, attempts)


def publish_locked(origin, state, get_token, opener, path, build, attempts):
    started = time.time_ns() // 1_000_000
    doc = build()
    digest = hashlib.sha256(json.dumps([origin, path, doc], sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    if state.exists() and state.read_text() == digest:
        return False
    token = get_token()
    if not token or len(token) < 32:
        raise ValueError('Upload token missing or invalid')
    payload = json.dumps({**doc, 'generation': started}, sort_keys=True, separators=(',', ':')).encode()
    request = urllib.request.Request(origin + path, payload, {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json',
        'User-Agent': 'ForeverLink/1.0',
    }, method='PUT')
    send_upload(opener.open, request, timeout=30, attempts=attempts)
    temporary = state.with_name(state.name + '.tmp')
    temporary.write_text(digest)
    temporary.replace(state)
    return True


def upload_token(origin, configured=None):
    if configured:
        return configured
    if sys.platform == 'darwin':
        return subprocess.check_output([
            '/usr/bin/security', 'find-generic-password', '-s', SERVICE, '-a', origin, '-w',
        ], stderr=subprocess.DEVNULL, text=True).rstrip('\n')
    raise ValueError('Set write_token in the private Forever configuration.')


def refresh(config, player, *, attempts=1, manual=False):
    target = config.state_dir
    def waiting():
        print("Waiting for the companion's snapshot refresh…", file=sys.stderr, flush=True)

    with file_lock(target / 'snapshot.lock', timeout=SNAPSHOT_LOCK_TIMEOUT if manual else None,
                   on_wait=waiting if manual else None) as acquired:
        if not acquired:
            raise ValueError(f'Timed out after {SNAPSHOT_LOCK_TIMEOUT:g}s waiting for snapshot.lock. Try again shortly.')
        doc = snapshot(config, player)
        catalog = questdb.build(addons=config.game / 'Interface/AddOns')
        if questdb.cbor2 is None:
            previous_catalog = read_json(target / 'catalog.json')
            if previous_catalog and previous_catalog.get('quests'):
                # A refresh without CBOR can update independent catalogs without erasing quest data.
                catalog = {**previous_catalog, **{k: v for k, v in (catalog or {}).items() if k in ('gear', 'names')}}
        for filename, data in [('latest.json', doc), ('catalog.json', catalog)]:
            path = target / filename
            if data is None:
                path.unlink(missing_ok=True)
            elif read_json(path) != json.loads(json.dumps(data)):
                write_json(path, data)
        if config.origin:
            token = lambda: upload_token(config.origin, config.write_token)
            opener = urllib.request.build_opener(NoRedirect)
            destination = config.origin + ('\0' + config.write_token if config.cloud else '')
            receipt = target / ('last-upload.' + hashlib.sha256(destination.encode()).hexdigest()[:12])
            publish(config.origin, receipt, token, opener, build=lambda: doc, attempts=attempts)
            if catalog:
                publish(config.origin, receipt.with_name(receipt.name + '.questdb'), token, opener,
                        '/questdb', lambda: catalog, attempts=attempts)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('origin', nargs='?', help='Legacy override for the HTTPS Worker origin')
    parser.add_argument('--config', type=Path, default=DEFAULT_CONFIG)
    parser.add_argument('--local', action='store_true')
    args = parser.parse_args()
    os.umask(0o077)
    try:
        config = load_config(args.config, local=args.local, origin=args.origin, legacy=bool(args.origin))
        refresh(config, discover(config), manual=True)
        print('Saved snapshot ready' if not config.origin else 'Saved snapshot synchronized')
    except (*UPLOAD_ERRORS, ValueError, OSError, subprocess.SubprocessError) as error:
        message = str(error) if isinstance(error, ValueError) and not isinstance(error, json.JSONDecodeError) else upload_status(error)
        print(f'Snapshot sync failed ({message})', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
