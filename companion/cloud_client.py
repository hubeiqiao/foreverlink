"""Manage a ForeverLink Cloud account from its private companion settings."""
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

from forever_config import DEFAULT_CLOUD_ORIGIN, LEGACY_CLOUD_ORIGIN, cloud_interval, cloud_origin
import cloud_route
import processes
from state_files import NoRedirect, file_lock, read_json, retry_sharing
from sync import UPLOAD_ERRORS, http_detail, retry_after, upload_status

SUMMARY = '/v1/accounts/me/summary'
REMOVAL = re.compile(r'[\w-]{1,24}\.[\w-]{102}', re.ASCII)
PAIR_PATTERN = re.compile(r'[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}')
PAIR_ID_PATTERN = re.compile(r'[A-Za-z0-9_-]{16}')


def cloud_request(origin, path, method, token=None, *, idempotency_key=None, body=None, expected_status=None, only=False):
    """only: do not try the other host of the same Cloud."""
    headers = {'User-Agent': 'ForeverLink/1.0', 'Accept': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if idempotency_key:
        headers['Idempotency-Key'] = idempotency_key
    if body is not None:
        headers['Content-Type'] = 'application/json'
        body = json.dumps(body, separators=(',', ':')).encode()
    request = urllib.request.Request(origin + path, data=body, headers=headers, method=method)
    opener = urllib.request.build_opener(NoRedirect)
    timeout = 4 if path.partition('?')[0] == SUMMARY else 20
    with (opener.open(request, timeout=timeout) if only else cloud_route.send(opener.open, request, timeout=timeout)) as response:
        if response.status == 204 and (method == 'DELETE' or path == '/v1/accounts/me/revoke-connections'):
            return None
        expected = expected_status or (201 if method == 'POST' and path not in (
            '/v1/accounts/me/rotate', '/v1/accounts/me/recover') else 200)
        if method in ('GET', 'POST') and response.status == expected:
            data = json.loads(response.read(65536 if path == SUMMARY else 4096))
            if isinstance(data, dict):
                return data
        raise ValueError('Unexpected Cloud response.')


def home_summary(config):
    """A read never enrolls, renews a credential or creates a pairing code."""
    if config.cloud and config.write_token and not config.account_pending:
        return cloud_request(config.origin, SUMMARY, 'GET', config.write_token)


def write_private_bytes(path, contents):
    """Replace a private file only after its temporary file is secured."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix=path.name + '.', suffix='.tmp', dir=path.parent)
    os.close(fd)
    temp = Path(name)
    try:
        if os.name == 'nt':
            sid = processes.windows_sid()
            processes.run([processes.windows_utility('icacls'), str(temp), '/inheritance:r',
                           '/grant:r', f'*{sid}:(F)'], check=True,
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        temp.write_bytes(contents)
        retry_sharing(temp.replace, path)
    finally:
        temp.unlink(missing_ok=True)


def write_private_config(path, data):
    write_private_bytes(path, json.dumps(data, ensure_ascii=False).encode('utf-8'))


def cloud_token_reader(path, fallback):
    if path:
        try:
            saved = (read_json(path) or {}).get('cloud_token')
            if isinstance(saved, str) and (saved == fallback or (
                    saved.startswith('u.') and fallback.startswith('u.') and saved.split('.')[1] == fallback.split('.')[1])):
                return saved
        except (OSError, ValueError):
            pass
    return fallback


def valid_renewed_token(expected, replacement):
    return (isinstance(replacement, str) and
            re.fullmatch(r'u\.[\w-]{22}\.-\.[\w-]{43}\.[\w-]{1,24}\.[\w-]{43}', replacement, re.ASCII) is not None and
            expected.split('.')[1:2] == replacement.split('.')[1:2])


def store_renewed_token(path, expected, replacement):
    if not valid_renewed_token(expected, replacement):
        return
    with file_lock(path.with_name(path.name + '.lock')):
        data = read_json(path)
        if data and data.get('cloud_token') == expected:
            write_private_config(path, {**data, 'cloud_token': replacement})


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
    data.pop('cloud_pairing', None)
    write_private_config(path, data)
    print('ForeverLink Cloud upload token rotated. Restart the companion to resume uploads.')


def mint_pairing(path, data, origin, token):
    reply = cloud_request(origin, '/v1/pairing', 'POST', token)
    code = reply.get('pairing_code')
    if not isinstance(code, str) or not PAIR_PATTERN.fullmatch(code):
        raise ValueError('Cloud did not return a valid pairing code.')
    pairing_id = reply.get('pairing_id')
    expires = reply.get('expires_in')
    expires = expires if type(expires) is int and 0 < expires <= 86400 else 600
    uses = reply.get('uses_left')
    # Keep the code so the pairing page and --pair show it again instead of minting another one.
    if isinstance(pairing_id, str) and PAIR_ID_PATTERN.fullmatch(pairing_id):
        data['cloud_pairing'] = {'code': code, 'id': pairing_id, 'expires_at': int(time.time()) + expires}
    else:
        data.pop('cloud_pairing', None)
    write_private_config(path, data)
    return {'code': code, 'expires_in': expires, 'uses_left': uses if type(uses) is int and uses >= 0 else 1,
            'active_connections': reply.get('active_connections')}


def current_pairing(data, origin, token):
    """The saved code while Cloud still accepts it, else None."""
    saved = data.get('cloud_pairing')
    if not isinstance(saved, dict) or not isinstance(saved.get('code'), str) or \
            not isinstance(saved.get('expires_at'), int) or saved['expires_at'] < time.time() + 30:
        return None
    try:
        status = cloud_request(origin, '/v1/pairing', 'GET', token)
    except urllib.error.HTTPError as error:
        # A Cloud without the status route answers 404 or 405: mint a code as before.
        if error.code not in (404, 405):
            raise
        error.close()
        return None
    expires, uses = status.get('expires_in'), status.get('uses_left')
    if status.get('pairing_id') != saved.get('id') or type(uses) is not int or uses < 1 or \
            type(expires) is not int or expires < 30:
        return None
    return {'code': saved['code'], 'expires_in': expires, 'uses_left': uses,
            'active_connections': status.get('active_connections')}


def pairing(path, *, fresh=False, mint=True):
    """Return the current pairing code, minting one when needed. With mint=False, only report a live code."""
    path = path.expanduser().resolve()
    cloud_route.remember(path)
    with file_lock(path.with_name(path.name + '.lock'), timeout=20) as acquired:
        if not acquired:
            raise ValueError('The companion settings are busy. Try again shortly.')
        data = read_json(path) or {}
        if not isinstance(data, dict):
            raise ValueError('Check the private companion settings.')
        token = data.get('cloud_token')
        if data.get('account_pending') or data.get('mode') != 'cloud' or not isinstance(token, str) or len(token) < 32:
            raise ValueError('Choose ForeverLink Cloud in setup first.')
        origin = cloud_origin(data)
        found = None if fresh else current_pairing(data, origin, token)
        if found is None and mint:
            found = mint_pairing(path, data, origin, token)
        if found is not None:
            found['origin'] = cloud_route.answered(origin)
        return found


def link_browser(path):
    """A one-time URL that links the browser opening it, so AI apps connect there with one Allow and no code."""
    path = path.expanduser().resolve()
    cloud_route.remember(path)
    data = read_json(path) or {}
    token = data.get('cloud_token') if isinstance(data, dict) else None
    if not isinstance(data, dict) or data.get('account_pending') or data.get('mode') != 'cloud' or not isinstance(token, str) or len(token) < 32:
        raise ValueError('Choose ForeverLink Cloud in setup first.')
    return request_browser_link(cloud_origin(data), token)


def request_browser_link(origin, token):
    url = cloud_request(origin, '/v1/links', 'POST', token).get('link_url')
    # Cloud names the host that answered, so the browser opens one that this network lets through.
    if not isinstance(url, str) or not any(re.fullmatch(re.escape(host) + r'/link\?t=[A-Za-z0-9_.-]{1,400}', url)
                                           for host in cloud_route.hosts(origin)):
        raise ValueError('Cloud did not return a browser link.')
    return url


def print_pairing(found, origin):
    print(f'Pairing code: {found["code"]}')
    count = found.get('active_connections')
    if type(count) is int and count >= 0:
        print(f'Active connections: {count}')
    until = time.strftime('%H:%M', time.localtime(time.time() + found['expires_in']))
    print(f'Add {origin}/mcp as a custom connector in your AI app, choose Connect, and enter the code. '
          f'It connects {found["uses_left"]} more app(s) until {until}.')
    print('For a code, double-click ForeverLink (the old ForeverLink Pairing desktop shortcut). Click Connect another AI if shown, then Get pairing code.')


def origin_answers(origin):
    """Any HTTP answer will do: without a credential Cloud refuses this request."""
    try:
        cloud_request(origin, '/v1/pairing', 'GET', only=True)
    except urllib.error.HTTPError as error:
        error.close()
    except (*UPLOAD_ERRORS, OSError):
        return False
    except ValueError:
        pass
    return True


def choose_cloud_origin(path, data):
    """Some networks cut every connection to the custom domain by its name. Both hosts are the same Cloud, so a
    computer that has never registered uses the original host when only that one answers. A saved choice or
    credential stays with its host. The caller holds the settings lock."""
    if any(data.get(key) for key in ('cloud_origin', 'cloud_token', 'cloud_identities', 'cloud_connect_enrollment')):
        return
    if not origin_answers(DEFAULT_CLOUD_ORIGIN) and origin_answers(LEGACY_CLOUD_ORIGIN):
        data['cloud_origin'] = LEGACY_CLOUD_ORIGIN
        write_private_config(path, data)


def ensure_cloud_account(data, origin):
    token = data.get('cloud_token')
    registered = isinstance(token, str) and len(token) >= 32
    if registered:
        try:
            cloud_request(origin, '/v1/pairing', 'GET', token)
        except urllib.error.HTTPError as error:
            if error.code not in (401, 404, 405, 410):
                raise
            error.close()
            if error.code == 401:
                raise ValueError('Cloud rejected the saved credential. Keep it for deletion or run --recover-cloud-account during recovery.') from None
            registered = error.code != 410
    if not registered:
        created = cloud_request(origin, '/v1/accounts', 'POST')
        token = created.get('upload_token')
        if not isinstance(token, str) or len(token) < 32:
            raise ValueError('Cloud did not return an upload credential.')
        data.update(cloud_token=token, cloud_live_interval=cloud_interval(created.get('live_interval_seconds')))
        data.pop('cloud_pairing', None)
    return token, registered


def revoke_cloud_connections(origin, token):
    try:
        cloud_request(origin, '/v1/accounts/me/revoke-connections', 'POST', token)
    except urllib.error.HTTPError as error:
        if error.code != 401:
            raise
        error.close()
        try:
            cloud_request(origin, '/v1/pairing', 'GET', token)
        except urllib.error.HTTPError as status:
            if status.code == 410:
                status.close()
                return
            raise
        raise ValueError('Cloud could not revoke the previous account’s connections.')


def delete_account(path, data, origin, token):
    """Called with the settings lock held by either the command or the local home."""
    cloud_request(origin, '/v1/accounts/me', 'DELETE', token)
    data.pop('cloud_token', None)
    data.pop('cloud_live_interval', None)
    data.pop('cloud_pairing', None)
    if data.get('mode') == 'cloud':
        data['mode'] = 'local'
    write_private_config(path, data)


def remove_reader(origin, proof):
    """Submit the existing removal form after local confirmation. Never put its proof in a URL."""
    if not isinstance(proof, str) or not REMOVAL.fullmatch(proof):
        raise ValueError('Invalid removal proof.')
    request = urllib.request.Request(origin + '/computer/remove', data=('t=' + proof).encode('ascii'),
                                     headers={'Origin': origin, 'User-Agent': 'ForeverLink/1.0',
                                              'Content-Type': 'application/x-www-form-urlencoded'})
    with urllib.request.build_opener(NoRedirect).open(request, timeout=10) as response:
        if response.status != 200:
            raise ValueError('Could not remove this connection.')


def manage_cloud(path, action):
    path = path.expanduser().resolve()
    cloud_route.remember(path)
    if action == 'account-id':
        data = read_json(path)
        token = data.get('cloud_token') if isinstance(data, dict) else None
        match = isinstance(token, str) and re.fullmatch(
            r'u\.([\w-]{22})\.-\.[\w-]{43}(?:\.[\w-]{1,24})?\.[\w-]{43}', token, re.ASCII)
        if not match:
            raise ValueError('No valid Cloud upload credential in the private companion settings.')
        print(match[1])
        return
    if action == 'pair':
        found = pairing(path)
        print_pairing(found, found['origin'])
        return
    with file_lock(path.with_name(path.name + '.lock'), timeout=20) as acquired:
        if not acquired:
            raise ValueError('The companion settings are busy. Try again shortly.')
        data = read_json(path) or {}
        if not isinstance(data, dict):
            raise ValueError('Check the private companion settings.')
        if action == 'register':
            choose_cloud_origin(path, data)
        origin = cloud_origin(data)
        token = data.get('cloud_token')
        registered = isinstance(token, str) and len(token) >= 32
        if action == 'recover':
            if not registered:
                raise ValueError('There is no Cloud account in these settings.')
            body = cloud_request(origin, '/v1/accounts/me/recover', 'POST', token)
            replacement = body.get('upload_token')
            if not isinstance(replacement, str) or replacement.split('.')[1:2] != token.split('.')[1:2]:
                raise ValueError('Cloud recovery did not return a credential for this account.')
            data.pop('cloud_rotation_id', None)
            data.pop('cloud_pairing', None)
            write_private_config(path, {**data, 'cloud_token': replacement})
            print('Cloud account recovered. Restart the companion and reconnect your assistants. '
                  '云账号已恢复。请重启伴侣程序并重新连接助手。')
            return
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
            delete_account(path, data, origin, token)
            print('ForeverLink Cloud account deleted.')
            return
        if data.get('account_pending'):
            raise ValueError('Approve the WoW account and character in ForeverLink (formerly ForeverLink Pairing).')
        token, registered = ensure_cloud_account(data, origin)
        data.update(mode='cloud', cloud_origin=origin, cloud_token=token)
        found = registered and current_pairing(data, origin, token)
        write_private_config(path, data)
        if not found:
            found = mint_pairing(path, data, origin, token)
        print_pairing(found, cloud_route.answered(origin))
        return


ENROLLMENT_PAUSED = 3


def cloud_command(path, action):
    try:
        manage_cloud(path, action)
    except (*UPLOAD_ERRORS, OSError, ValueError, TypeError, subprocess.SubprocessError) as error:
        reason = str(error) if type(error) is ValueError else upload_status(error)
        if isinstance(error, urllib.error.HTTPError):
            if action == 'register' and error.code == 429:
                http_detail(error)
                if error.cloud_code == 'signup_limit':
                    wait = retry_after(error)
                    error.close()
                    print('New ForeverLink accounts are paused. 新账号注册暂缓。' + (
                        f' Try again in {wait} seconds. 请在 {wait} 秒后重试。' if wait is not None else ''),
                          file=sys.stderr)
                    return ENROLLMENT_PAUSED
            wait = retry_after(error)
            if error.code == 429 and wait is not None:
                reason += f', retry in {wait} seconds'
            error.close()
        print(f'ForeverLink Cloud request failed ({reason}).', file=sys.stderr)
        return 1
    return 0
