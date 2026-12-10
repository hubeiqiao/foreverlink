"""ForeverLink Pairing: a page on this computer that shows a Cloud pairing code with one click, no terminal needed.

The companion serves it on 127.0.0.1 while it runs. The page only answers requests addressed to its own host, and
only accepts button presses from itself, so other websites cannot read codes or mint new ones.
"""
from html import escape
import hashlib
import plistlib
import hmac
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import re
import shlex
import subprocess
import secrets
import socket
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from urllib.parse import parse_qs

import processes
from cloud_client import link_browser, pairing, write_private_bytes
from forever_config import (
    account_folders, approve_pending_account, choose_pending_account, cloud_origin, load_config, pending_player,
)
from state_files import NoRedirect, file_lock, read_json
from sync import UPLOAD_ERRORS, upload_status

HOST = '127.0.0.1'
PORT = 47615
SHORTCUT = 'ForeverLink Pairing'
COOKIE = 'ForeverLinkLocal'
SESSION_TTL = 600
LAUNCH_TTL = 30
NONCE = re.compile(r'[A-Za-z0-9_-]{32}')


def launch_secret(config):
    path = Path(config).expanduser().resolve().with_name('pair-launch.key')
    with file_lock(path.with_suffix('.lock'), timeout=5) as acquired:
        if not acquired:
            raise OSError('Pairing settings are busy.')
        try:
            secret = bytes.fromhex(path.read_text(encoding='ascii'))
            if len(secret) != 32 or (os.name != 'nt' and path.stat().st_mode & 0o077):
                raise ValueError('Invalid pairing key.')
        except (FileNotFoundError, ValueError):
            secret = secrets.token_bytes(32)
            write_private_bytes(path, secret.hex().encode('ascii'))
    return secret


def proof(secret, purpose, instance, challenge):
    return hmac.digest(secret, f'{purpose}:{instance}:{challenge}'.encode('ascii'), 'sha256').hex()


TEXT = {
    'en': {
        'lang': 'en', 'title': 'ForeverLink Pairing',
        'approve': 'Approve this account',
        'preview': 'WoW account folder: {account}. Character: {name}.',
        'preparing': 'Preparing your Cloud connection…',
        'intro': 'Link this browser once. After that, choose Allow on the ForeverLink page your AI app opens. No code needed.',
        'public': 'Open the ForeverLink Pairing desktop shortcut to connect an assistant.',
        'link': 'Link this browser', 'alt': 'Use a pairing code instead',
        'get': 'Get pairing code', 'copy': 'Copy', 'copied': 'Copied', 'new': 'New code',
        'paste': 'Paste it on the ForeverLink page your AI app opened.',
        'left': lambda uses, until: f'Connects {uses} more app{"s" if uses != 1 else ""} until {until}.',
        'connected': lambda count: f'Connected apps: {count}',
        'busy': lambda minutes: f'Too many new codes this hour. Try again in {minutes} minute{"s" if minutes != 1 else ""}.',
        'offline': 'ForeverLink Cloud can’t be reached. Check your internet connection and try again.',
        'setup': 'This computer isn’t set up for ForeverLink Cloud yet. Run ForeverLink setup and choose ForeverLink Cloud.',
        'failed': 'Something went wrong. Try again in a minute.',
        'choose_account': 'Choose your WoW account folder',
        'choose_hint': 'Select the folder for the account you play on. Uploads will use only that account.',
        'choose_placeholder': 'Select an account folder',
        'choose_empty': 'No account folders are available yet. Log in to WoW and refresh this page.',
        'choose_submit': 'Use this account',
        'choose_failed': 'Could not save that account choice. Refresh this page and try again.',
        'waiting': 'Waiting for your first save. Log in with ForeverLink enabled and type /reload in game.',
    },
    'zh': {
        'lang': 'zh-CN', 'title': 'ForeverLink 配对',
        'approve': '批准此账号',
        'preview': '魔兽账号文件夹：{account}。角色：{name}。',
        'preparing': '正在准备云连接…',
        'public': '请打开桌面上的 ForeverLink 配对快捷方式来连接 AI 助手。',
        'intro': '只需关联一次这个浏览器。之后在 AI 应用打开的 ForeverLink 页面上点「允许读取」即可，不需要配对码。',
        'link': '关联此浏览器', 'alt': '改用配对码',
        'get': '获取配对码', 'copy': '复制', 'copied': '已复制', 'new': '换一个配对码',
        'paste': '粘贴到 AI 应用打开的 ForeverLink 授权页面。',
        'left': lambda uses, until: f'{until} 前还可以连接 {uses} 个应用。',
        'connected': lambda count: f'已连接的应用：{count}',
        'busy': lambda minutes: f'这一小时内获取的配对码太多了，请 {minutes} 分钟后再试。',
        'offline': '无法连接 ForeverLink Cloud。请检查网络后再试。',
        'setup': '这台电脑还没有设置 ForeverLink Cloud。请运行 ForeverLink 安装向导并选择 ForeverLink Cloud。',
        'failed': '出了点问题，请一分钟后再试。',
        'choose_account': '选择你的魔兽账号文件夹',
        'choose_hint': '请选择你玩游戏时使用的账号文件夹。仅会上传该账号的数据。',
        'choose_placeholder': '请选择账号文件夹',
        'choose_empty': '尚未找到账号文件夹。请登录魔兽世界后刷新此页面。',
        'choose_submit': '使用此账号',
        'choose_failed': '无法保存账号选择。请刷新页面后重试。',
        'waiting': '正在等待首次保存。请启用 ForeverLink 插件，登录游戏并输入 /reload。',
    },
}

CSS = """
:root { color-scheme: dark; font: 1rem/1.6 system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: flex; justify-content: center; align-items: flex-start;
  padding: clamp(24px, 10vh, 96px) 16px; color: #f3ecdf;
  background: radial-gradient(60rem 32rem at 50% -8rem, rgba(231,194,124,.10), transparent 70%), #100e0b; }
main { width: 100%; max-width: 26rem; padding: 32px; border-radius: 22px; text-align: center;
  background: linear-gradient(180deg, #201c16, #1b1813);
  box-shadow: 0 0 0 1px rgba(232,204,150,.10), 0 12px 32px rgba(0,0,0,.35); }
h1 { margin: 0 0 12px; font: 600 1.5rem/1.2 Georgia, "Times New Roman", serif; color: #e7c27c; }
p { margin: 0 0 14px; color: #b5aa96; }
p:last-child { margin-bottom: 0; }
.code { margin: 8px 0 16px; padding: 14px 8px; border-radius: 12px; background: #0d0b08;
  box-shadow: 0 0 0 1px rgba(231,194,124,.28); font: 600 2.25rem/1 ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  letter-spacing: .18em; color: #f3ecdf; user-select: all; }
button { font: inherit; font-weight: 600; border: 0; border-radius: 999px; cursor: pointer; }
.primary { width: 100%; padding: 14px 20px; font-size: 1.0625rem; color: #1b1408;
  background: linear-gradient(180deg, #f0cf8f, #c99a4a); }
.primary:hover { filter: brightness(1.06); }
.quiet { margin-top: 18px; padding: 8px 16px; color: #e7c27c; background: rgba(231,194,124,.13); }
.alert { color: #ef8f7a; }
:focus-visible { outline: 2px solid #e7c27c; outline-offset: 2px; }
form { margin: 0; }
.account { margin: 0 0 24px; padding-bottom: 24px; border-bottom: 1px solid rgba(232,204,150,.15); }
.account label { display: block; margin-bottom: 8px; font-weight: 600; }
.account select { display: block; width: 100%; padding: 8px; border-radius: 8px; font: inherit; }
"""


def language(header):
    return 'zh' if (header or '').strip().lower().startswith('zh') else 'en'


def render_account(t, pending, folders, preview):
    if preview:
        account, name, ticket = preview
        return f"""<form class="account" action="/approve" method="post">
<p>{escape(t['preview'].format(account=account, name=name))}</p>
<input type="hidden" name="preview" value="{ticket}">
<button class="primary" type="submit">{escape(t['approve'])}</button>
</form>"""
    if pending == 'register':
        return f'<p>{escape(t["preparing"])}</p>'
    if pending not in ('first', 'choice', 'save'):
        return ''
    if pending == 'save' or pending == 'first' and len(folders) <= 1:
        return f'<p class="account">{escape(t["waiting"])}</p>'
    if not folders:
        return f'<p class="account">{escape(t["choose_empty"])}</p>'
    options = ''.join(f'<option value="{escape(name)}">{escape(name)}</option>' for name in folders)
    return f"""<form class="account" action="/account" method="post">
<label for="account">{escape(t['choose_account'])}</label>
<p id="account-hint">{escape(t['choose_hint'])}</p>
<select id="account" name="account" required aria-describedby="account-hint">
<option value="" selected disabled>{escape(t['choose_placeholder'])}</option>{options}
</select>
<button class="quiet" type="submit">{escape(t['choose_submit'])}</button>
</form>"""


def render(t, found, message, nonce, authorized, pending=None, folders=(), preview=None):
    if not authorized:
        body = f'<p>{escape(t["public"])}</p>'
    elif pending:
        body = ''
    elif found:
        until = time.strftime('%H:%M', time.localtime(time.time() + found['expires_in']))
        count = found.get('active_connections')
        body = f"""<div class="code" id="code">{escape(found['code'])}</div>
<button class="primary" type="button" id="copy" data-done="{escape(t['copied'])}">{escape(t['copy'])}</button>
<p style="margin-top:16px">{escape(t['paste'])} {escape(t['left'](found['uses_left'], until))}</p>
{f"<p>{escape(t['connected'](count))}</p>" if type(count) is int and count >= 0 else ''}
<form method="post" action="/new"><button class="quiet" type="submit">{escape(t['new'])}</button></form>
<form method="post" action="/link"><button class="quiet" type="submit">{escape(t['link'])}</button></form>
<script nonce="{nonce}">
document.getElementById('copy').addEventListener('click', async event => {{
  const code = document.getElementById('code').textContent
  try {{ await navigator.clipboard.writeText(code) }} catch {{
    const range = document.createRange(); range.selectNodeContents(document.getElementById('code'))
    getSelection().removeAllRanges(); getSelection().addRange(range); document.execCommand('copy')
  }}
  event.target.textContent = event.target.dataset.done
}})
</script>"""
    else:
        body = f"""<p>{escape(t['intro'])}</p>
<form method="post" action="/link"><button class="primary" type="submit" autofocus>{escape(t['link'])}</button></form>
<form method="post" action="/code"><button class="quiet" type="submit">{escape(t['alt'])}</button></form>"""
    alert = f'<p class="alert" role="alert">{escape(message)}</p>' if message else ''
    # Recheck a new installation for incoming account folders. Leave a visible account form in place.
    if authorized and not preview and (pending in ('save', 'register') or pending == 'first' and len(folders) <= 1):
        refresh = '<meta http-equiv="refresh" content="10">'
    elif found and not (pending in ('first', 'choice') and folders):
        refresh = '<meta http-equiv="refresh" content="60">'
    else:
        refresh = ''
    return f"""<!doctype html>
<html lang="{t['lang']}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{refresh}
<title>{escape(t['title'])}</title>
<style>{CSS}</style>
<main>
<h1>{escape(t['title'])}</h1>
{alert}
{render_account(t, pending, folders, preview) if authorized else ''}
{body}
</main>
</html>"""


def failure_message(t, error):
    if isinstance(error, urllib.error.HTTPError):
        wait = error.headers.get('Retry-After', '') if error.headers is not None else ''
        if error.code == 429 and wait.isdigit():
            return t['busy'](max(1, -(-int(wait) // 60)))
        return t['setup'] if error.code == 401 else t['failed']
    if isinstance(error, ValueError) and 'setup' in str(error):
        return t['setup']
    if isinstance(error, (urllib.error.URLError, TimeoutError, OSError)):
        return t['offline']
    return t['failed']


class PairingServer(ThreadingHTTPServer):
    daemon_threads = True
    # Windows SO_REUSEADDR lets a second process bind the same port, so use an exclusive bind there instead.
    allow_reuse_address = os.name != 'nt'

    def __init__(self, config, port=PORT):
        self.config = Path(config)
        self.secret = launch_secret(config)
        self.instance = secrets.token_urlsafe(24)
        self.private_lock = threading.Lock()
        self.sessions = {}
        self.launches = {}
        super().__init__((HOST, port), Handler)
        self.port = self.server_address[1]
        self.hosts = {f'{HOST}:{self.port}', f'localhost:{self.port}'}
        self.origins = {'http://' + host for host in self.hosts}

    def challenge(self, challenge):
        with self.private_lock:
            now = time.monotonic()
            self.launches = {k: v for k, v in self.launches.items() if v > now}
            if len(self.launches) >= 128:
                return None
            self.launches.setdefault(challenge, now + LAUNCH_TTL)
        return proof(self.secret, 'listener', self.instance, challenge)

    def redeem(self, ticket):
        challenge, _, digest = ticket.partition('.')
        if not NONCE.fullmatch(challenge) or len(digest) != 64 or not digest.isascii():
            return None
        if not hmac.compare_digest(digest, proof(self.secret, 'browser', self.instance, challenge)):
            return None
        with self.private_lock:
            now = time.monotonic()
            if self.launches.pop(challenge, 0) <= now:
                return None
            self.sessions = {k: v for k, v in self.sessions.items() if v['until'] > now}
            session = secrets.token_urlsafe(32)
            self.sessions[session] = {'until': now + SESSION_TTL, 'flash': None}
            return session

    def server_bind(self):
        if os.name == 'nt' and hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class Handler(BaseHTTPRequestHandler):
    server_version = 'ForeverLink'
    sys_version = ''

    def log_message(self, *_args):
        pass

    # same-origin, not no-referrer: with no-referrer browsers send Origin: null on form posts, which the check refuses.
    def send(self, status, body=b'', headers=None):
        self.send_response(status)
        for key, value in {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
                           'Referrer-Policy': 'same-origin', 'Content-Length': str(len(body)), **(headers or {})}.items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    # A page reached under another host name (DNS rebinding) is refused, so no other site can read it.
    def trusted_host(self):
        return self.headers.get('Host') in self.server.hosts

    def session(self):
        try:
            cookie = SimpleCookie(self.headers.get('Cookie', ''))
        except CookieError:
            return None
        if COOKIE not in cookie:
            return None
        session = self.server.sessions.get(cookie[COOKIE].value)
        return session if session and session['until'] > time.monotonic() else None

    def do_GET(self):
        if not self.trusted_host():
            return self.send(403)
        if self.path == '/ping':
            challenge = self.headers.get('X-ForeverLink-Challenge', '')
            request_proof = self.headers.get('X-ForeverLink-Client', '')
            headers = {}
            authorized = (NONCE.fullmatch(challenge) and request_proof.isascii() and
                          hmac.compare_digest(request_proof, proof(self.server.secret, 'client', '', challenge)))
            if authorized and (answer := self.server.challenge(challenge)):
                headers = {'X-ForeverLink-Instance': self.server.instance, 'X-ForeverLink-Proof': answer}
            return self.send(204, headers=headers)
        if self.path.startswith('/?ticket=') and self.command == 'GET':
            session = self.server.redeem(self.path.removeprefix('/?ticket='))
            if not session:
                return self.send(403)
            return self.send(303, headers={
                'Location': '/', 'Referrer-Policy': 'no-referrer',
                'Set-Cookie': f'{COOKIE}={session}; HttpOnly; SameSite=Strict; Path=/; Max-Age={SESSION_TTL}',
            })
        if self.path.split('?', 1)[0] != '/':
            return self.send(404)
        t = TEXT[language(self.headers.get('Accept-Language'))]
        session = self.session()
        flash = session.get('flash') if session else None
        if flash and flash[0] == self.path.partition('?m=')[2]:
            session['flash'] = None
            message, found = flash[1]
        else:
            message, found = None, None
        nonce = secrets.token_urlsafe(16)
        pending, folders, preview = None, [], None
        cloud = ''
        try:
            settings = read_json(self.server.config) or {}
            cloud = cloud_origin(settings)
            if session:
                session.pop('preview', None)
                if settings.get('account_pending'):
                    pending = settings['account_pending']
                    config = load_config(self.server.config)
                    folders = [folder.name for folder in account_folders(config.game)]
                    player = pending_player(config)
                    if player:
                        account = player.saved.parent.name
                        ticket = secrets.token_urlsafe(16)
                        preview = (account, player.name, ticket)
                        session['preview'] = (ticket, account, player.id)
                elif settings.get('mode') == 'cloud' and settings.get('account') and not settings.get('cloud_token'):
                    pending = 'register'
        except (OSError, ValueError):
            if session and pending:
                message = t['choose_failed']
        if session and not pending and found is None and message is None:
            try:
                found = pairing(self.server.config, mint=False)
            except (*UPLOAD_ERRORS, OSError, ValueError, TypeError) as error:
                message = failure_message(t, error)
                if isinstance(error, urllib.error.HTTPError):
                    error.close()
        page = render(t, found, message, nonce, bool(session), pending, folders, preview).encode()
        self.send(200, page, {'Content-Type': 'text/html; charset=utf-8',
                              'Content-Security-Policy': f"default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-{nonce}'; "
                                                         f"form-action 'self' {cloud}; frame-ancestors 'none'; base-uri 'none'"})

    do_HEAD = do_GET

    def do_POST(self):
        # Only this page's own buttons may ask for a code: same host, same origin and, where sent, same site.
        if not self.trusted_host() or self.headers.get('Origin') not in self.server.origins or \
                self.headers.get('Sec-Fetch-Site', 'same-origin') != 'same-origin':
            return self.send(403)
        session = self.session()
        if not session:
            return self.send(403)
        if self.path not in ('/code', '/new', '/link', '/account', '/approve'):
            return self.send(404)
        t = TEXT[language(self.headers.get('Accept-Language'))]
        if self.path == '/account':
            return self.save_account(t, session)
        if self.path == '/approve':
            try:
                preview = session.pop('preview', None)
                if not preview or self.account_field('preview') != preview[0]:
                    raise ValueError('The approval preview has changed.')
                approve_pending_account(self.server.config, *preview[1:])
            except (OSError, ValueError, subprocess.SubprocessError):
                key = secrets.token_urlsafe(9)
                session['flash'] = (key, (t['choose_failed'], None))
                return self.send(303, headers={'Location': '/?m=' + key})
            return self.send(303, headers={'Location': '/'})
        if self.path == '/link':
            try:
                return self.send(303, headers={'Location': link_browser(self.server.config)})
            except (*UPLOAD_ERRORS, OSError, ValueError, TypeError) as error:
                result = (failure_message(t, error), None)
                if isinstance(error, urllib.error.HTTPError):
                    error.close()
                key = secrets.token_urlsafe(9)
                session['flash'] = (key, result)
                return self.send(303, headers={'Location': '/?m=' + key})
        try:
            result = (None, pairing(self.server.config, fresh=self.path == '/new'))
        except (*UPLOAD_ERRORS, OSError, ValueError, TypeError) as error:
            result = (failure_message(t, error), None)
            if isinstance(error, urllib.error.HTTPError):
                error.close()
            print(f'Pairing code request failed ({upload_status(error) if not isinstance(error, ValueError) else error})',
                  file=sys.stderr)
        key = secrets.token_urlsafe(9)
        session['flash'] = (key, result)
        self.send(303, headers={'Location': '/?m=' + key})

    def account_field(self, field):
        length = self.headers.get('Content-Length', '')
        if not re.fullmatch(r'[0-9]{1,4}', length) or not 0 < int(length) <= 4096:
            raise ValueError('Invalid account form.')
        fields = parse_qs(self.rfile.read(int(length)).decode('ascii'), max_num_fields=1, errors='strict')
        value, = fields.get(field, [])
        return value

    def save_account(self, t, session):
        try:
            choose_pending_account(self.server.config, self.account_field('account'))
        except (OSError, ValueError, subprocess.SubprocessError):
            key = secrets.token_urlsafe(9)
            session['flash'] = (key, (t['choose_failed'], None))
            return self.send(303, headers={'Location': '/?m=' + key})
        return self.send(303, headers={'Location': '/'})


def serve_in_background(config, port=PORT, *, retry=60):
    """Serve the page from the running companion. If the port is busy, keep trying, so the page returns later."""
    def loop():
        warned = False
        while True:
            try:
                server = PairingServer(config, port)
            except OSError as error:
                if not warned:
                    print(f'ForeverLink Pairing page is waiting for port {port} ({type(error).__name__})', file=sys.stderr)
                    warned = True
                time.sleep(retry)
                continue
            server.serve_forever()
            return

    thread = threading.Thread(target=loop, daemon=True, name='pair-page')
    thread.start()
    return thread


def page_running(port=PORT):
    try:
        with urllib.request.urlopen(f'http://{HOST}:{port}/ping', timeout=3) as response:
            return response.status == 204 and response.headers.get('Server', '').startswith('ForeverLink')
    except (OSError, ValueError):
        return False


def open_page(config, port=PORT, *, linger=1800, wait=0, serve=True):
    """Open ForeverLink Pairing in the browser. Without a running companion, serve it here for half an hour."""
    deadline = time.monotonic() + wait
    while True:
        if url := launch_url(config, port):
            return 0 if webbrowser.open(url) else 1
        if time.monotonic() >= deadline:
            break
        time.sleep(1)
    if not serve:
        print('ForeverLink Pairing is not running yet. The companion starts it at sign-in.', file=sys.stderr)
        return 1
    try:
        server = PairingServer(config, port)
    except OSError:
        print(f'Port {port} is in use by another program, so ForeverLink Pairing cannot open.', file=sys.stderr)
        return 1
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        url = launch_url(config, server.port)
        if not url or not webbrowser.open(url):
            return 1
        print('ForeverLink Pairing is open. Leave this window open while pairing.')
        worker.join(linger)
    finally:
        server.shutdown()
        worker.join()
        server.server_close()
    return 0


def launch_url(config, port):
    """Prove the listener owns this user's key before opening an instance-bound URL."""
    challenge = secrets.token_urlsafe(24)
    base = f'http://{HOST}:{port}'
    secret = launch_secret(config)
    request = urllib.request.Request(base + '/ping', headers={
        'X-ForeverLink-Challenge': challenge, 'X-ForeverLink-Client': proof(secret, 'client', '', challenge),
    })
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
    try:
        with opener.open(request, timeout=3) as response:
            instance = response.headers.get('X-ForeverLink-Instance', '')
            answer = response.headers.get('X-ForeverLink-Proof', '')
            if response.status != 204 or not NONCE.fullmatch(instance) or not answer.isascii():
                return None
            if hmac.compare_digest(answer, proof(secret, 'listener', instance, challenge)):
                return base + '/?ticket=' + challenge + '.' + proof(secret, 'browser', instance, challenge)
    except (OSError, ValueError):
        pass
    return None


def desktop_folder(platform=sys.platform, home=None):
    home = Path(home or Path.home())
    if platform == 'win32':
        try:
            import ctypes
            buffer = ctypes.create_unicode_buffer(260)
            # CSIDL_DESKTOPDIRECTORY follows a Desktop that OneDrive or policy moved.
            if ctypes.windll.shell32.SHGetFolderPathW(None, 0x0010, None, 0, buffer) == 0 and buffer.value:
                return Path(buffer.value)
        except (AttributeError, OSError):
            pass
    return home / 'Desktop'


def shortcut(platform=sys.platform):
    return {
        'darwin': SHORTCUT + '.command',
        'win32': SHORTCUT + '.lnk',
    }.get(platform, 'foreverlink-pairing.desktop')


def launcher_args(config, executable=None):
    if executable:
        return [str(executable), '--companion', '--config', str(config), '--pair-page']
    return [sys.executable, str(Path(__file__).with_name('companion.py')),
            '--config', str(config), '--pair-page']


def windows_shortcut(path, args):
    import tempfile

    # Use environment entries for literals. PowerShell only executes this fixed command.
    command = ("$ErrorActionPreference='Stop'; $shell=New-Object -ComObject WScript.Shell; "
               "$link=$shell.CreateShortcut($env:FLK_SHORTCUT_PATH); $link.TargetPath=$env:FLK_SHORTCUT_EXE; "
               "$link.Arguments=$env:FLK_SHORTCUT_ARGS; $link.Save()")
    powershell = processes.windows_utility(r'WindowsPowerShell\v1.0\powershell')
    with tempfile.TemporaryDirectory(dir=path.parent) as staging:
        temp = Path(staging) / path.name
        processes.run([powershell, '-NoProfile', '-NonInteractive', '-Command', command], check=True, timeout=15,
                      env={**os.environ, 'FLK_SHORTCUT_PATH': str(temp), 'FLK_SHORTCUT_EXE': args[0],
                           'FLK_SHORTCUT_ARGS': subprocess.list2cmdline(args[1:])})
        temp.replace(path)


def create_shortcut(config, platform=sys.platform, folder=None, *, executable=None):
    folder = Path(folder) if folder else desktop_folder(platform)
    if not folder.is_dir():
        return None
    config = Path(config).expanduser().resolve()
    launch_secret(config)
    target = folder / shortcut(platform)
    args = launcher_args(config, executable)
    if platform == 'win32':
        windows_shortcut(target, args)
    elif platform == 'darwin':
        write_private_bytes(target, ('#!/bin/sh\nexec ' + shlex.join(args) + '\n').encode())
        target.chmod(0o700)
    else:
        # Desktop Entry Exec uses double quotes and its own escaping, independent of a shell.
        quoted = ' '.join('"' + re.sub(r'([\"`$\\])', r'\\\1', arg.replace('%', '%%')) + '"' for arg in args)
        write_private_bytes(target, (f'[Desktop Entry]\nType=Application\nName={SHORTCUT}\nExec={quoted}\n'
                                     'Icon=web-browser\n').encode())
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    write_private_bytes(config.with_name('pair-shortcut.sha256'), digest.encode('ascii'))
    remove_legacy_shortcut(folder, platform)
    return target


def remove_legacy_shortcut(folder, platform):
    address = 'http://127.0.0.1:47615/'
    if platform == 'darwin':
        path = folder / (SHORTCUT + '.webloc')
        expected = plistlib.dumps({'URL': address})
    elif platform == 'win32':
        path = folder / (SHORTCUT + '.url')
        expected = f'[InternetShortcut]\r\nURL={address}\r\n'.encode()
    else:
        return
    if path.is_file() and not path.is_symlink() and path.read_bytes() == expected:
        path.unlink()


def remove_shortcut(config, platform):
    folder = desktop_folder(platform)
    target = folder / shortcut(platform)
    receipt = Path(config).with_name('pair-shortcut.sha256')
    if target.is_file() and not target.is_symlink() and receipt.is_file() and \
            hashlib.sha256(target.read_bytes()).hexdigest() == receipt.read_text(encoding='ascii'):
        target.unlink()
        receipt.unlink()
    remove_legacy_shortcut(folder, platform)
