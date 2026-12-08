"""Manage a ForeverLink Cloud account from its private companion settings."""
import csv
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request

from forever_config import cloud_interval, cloud_origin
from state_files import NoRedirect, file_lock, read_json, write_json
from sync import UPLOAD_ERRORS, upload_status

PAIR_PATTERN = re.compile(r'[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}')


def cloud_request(origin, path, method, token=None, *, idempotency_key=None):
    headers = {'User-Agent': 'ForeverLink/1.0', 'Accept': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if idempotency_key:
        headers['Idempotency-Key'] = idempotency_key
    request = urllib.request.Request(origin + path, headers=headers, method=method)
    opener = urllib.request.build_opener(NoRedirect)
    with opener.open(request, timeout=20) as response:
        if method == 'DELETE' and response.status == 204:
            return None
        expected = 200 if path == '/v1/accounts/me/rotate' else 201
        if method == 'POST' and response.status == expected:
            data = json.loads(response.read(4096))
            if isinstance(data, dict):
                return data
        raise ValueError('Unexpected Cloud response.')


def write_private_config(path, data):
    if os.name != 'nt':
        write_json(path, data)
        return
    # Windows chmod cannot restrict inherited read access. Apply the user's ACL before writing.
    user = subprocess.check_output(['whoami', '/user', '/fo', 'csv', '/nh'], text=True)
    sid = next(csv.reader(user))[1]
    if not re.fullmatch(r'S-1-(?:\d+-)+\d+', sid):
        raise ValueError('Could not identify the Windows account for private settings.')
    fd, name = tempfile.mkstemp(prefix=path.name + '.', suffix='.tmp', dir=path.parent)
    os.close(fd)
    temp = Path(name)
    try:
        subprocess.run(['icacls', str(temp), '/inheritance:r', '/grant:r', f'*{sid}:(F)'], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        temp.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def rotate_cloud_token(path, data, origin, token):
    retry_id = data.get('cloud_rotation_id')
    if not isinstance(retry_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{22,96}', retry_id):
        retry_id = secrets.token_urlsafe(24)
        data['cloud_rotation_id'] = retry_id
        write_private_config(path, data)
    rotated = cloud_request(origin, '/v1/accounts/me/rotate', 'POST', token, idempotency_key=retry_id)
    replacement = rotated.get('upload_token')
    if not isinstance(replacement, str) or len(replacement) < 32 or replacement == token:
        raise ValueError('Cloud did not return a replacement upload credential.')
    data['cloud_token'] = replacement
    data.pop('cloud_rotation_id')
    write_private_config(path, data)
    print('ForeverLink Cloud upload token rotated. Restart the companion to resume uploads.')


def manage_cloud(path, action):
    path = path.expanduser().resolve()
    with file_lock(path.with_name(path.name + '.lock'), timeout=20) as acquired:
        if not acquired:
            raise ValueError('The companion settings are busy. Try again shortly.')
        data = read_json(path) or {}
        if not isinstance(data, dict):
            raise ValueError('Check the private companion settings.')
        origin = cloud_origin(data)
        token = data.get('cloud_token')
        registered = isinstance(token, str) and len(token) >= 32
        if action == 'rotate':
            if not registered:
                raise ValueError('There is no Cloud account in these settings.')
            rotate_cloud_token(path, data, origin, token)
            return
        if data.get('cloud_rotation_id'):
            raise ValueError('Run --rotate-cloud-token again to finish the pending rotation.')
        if action == 'delete':
            if not registered:
                raise ValueError('There is no Cloud account in these settings.')
            cloud_request(origin, '/v1/accounts/me', 'DELETE', token)
            data.pop('cloud_token', None)
            data.pop('cloud_live_interval', None)
            if data.get('mode') == 'cloud':
                data['mode'] = 'local'
            write_private_config(path, data)
            print('ForeverLink Cloud account deleted.')
            return
        if registered and action == 'register':
            try:
                reply = cloud_request(origin, '/v1/pairing', 'POST', token)
            except urllib.error.HTTPError as error:
                if error.code != 401:
                    raise
                error.close()
                registered = False
        if action == 'register':
            if not registered:
                created = cloud_request(origin, '/v1/accounts', 'POST')
                token = created.get('upload_token')
                if not isinstance(token, str) or len(token) < 32:
                    raise ValueError('Cloud did not return an upload credential.')
                data['cloud_live_interval'] = cloud_interval(created.get('live_interval_seconds'))
            data.update(mode='cloud', cloud_origin=origin, cloud_token=token)
            write_private_config(path, data)
        if not registered:
            if action != 'register':
                raise ValueError('Choose ForeverLink Cloud in setup first.')
            reply = cloud_request(origin, '/v1/pairing', 'POST', token)
        elif action == 'pair':
            reply = cloud_request(origin, '/v1/pairing', 'POST', token)
        code = reply.get('pairing_code')
        if not isinstance(code, str) or not PAIR_PATTERN.fullmatch(code):
            raise ValueError('Cloud did not return a valid pairing code.')
        print(f'Pairing code: {code}')
        if action == 'pair':
            count = reply.get('active_connections')
            if type(count) is int and count >= 0:
                print(f'Active connections: {count}')
        print('Add https://foreverlink-cloud.hubeiqiao.workers.dev/mcp as a custom connector in ChatGPT or Claude, choose Connect, and enter the code within 10 minutes.')


def cloud_command(path, action):
    try:
        manage_cloud(path, action)
    except (*UPLOAD_ERRORS, OSError, ValueError, TypeError, subprocess.SubprocessError, StopIteration) as error:
        reason = str(error) if type(error) is ValueError else upload_status(error)
        if isinstance(error, urllib.error.HTTPError):
            wait = error.headers.get('Retry-After', '') if error.headers is not None else ''
            if error.code == 429 and wait.isdigit():
                reason += f', retry in {wait} seconds'
            error.close()
        print(f'ForeverLink Cloud request failed ({reason}).', file=sys.stderr)
        return 1
    return 0
