"""ForeverLink Pairing: a page on this computer that shows a Cloud pairing code with one click, no terminal needed.

The companion serves it on 127.0.0.1 while it runs. The page only answers requests addressed to its own host, and
only accepts button presses from itself, so other websites cannot read codes or mint new ones.
"""
from html import escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import plistlib
import secrets
import socket
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser

from cloud_client import PAIR_PAGE, link_browser, pairing
from forever_config import cloud_origin
from state_files import read_json
from sync import UPLOAD_ERRORS, upload_status

HOST = '127.0.0.1'
PORT = 47615
SHORTCUT = 'ForeverLink Pairing'

TEXT = {
    'en': {
        'lang': 'en', 'title': 'ForeverLink Pairing',
        'intro': 'Link this browser once. After that, choose Allow on the ForeverLink page your AI app opens. No code needed.',
        'link': 'Link this browser', 'alt': 'Use a pairing code instead',
        'get': 'Get pairing code', 'copy': 'Copy', 'copied': 'Copied', 'new': 'New code',
        'paste': 'Paste it on the ForeverLink page your AI app opened.',
        'left': lambda uses, until: f'Connects {uses} more app{"s" if uses != 1 else ""} until {until}.',
        'connected': lambda count: f'Connected apps: {count}',
        'busy': lambda minutes: f'Too many new codes this hour. Try again in {minutes} minute{"s" if minutes != 1 else ""}.',
        'offline': 'ForeverLink Cloud can’t be reached. Check your internet connection and try again.',
        'setup': 'This computer isn’t set up for ForeverLink Cloud yet. Run ForeverLink setup and choose ForeverLink Cloud.',
        'failed': 'Something went wrong. Try again in a minute.',
    },
    'zh': {
        'lang': 'zh-CN', 'title': 'ForeverLink 配对',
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
"""


def language(header):
    return 'zh' if (header or '').strip().lower().startswith('zh') else 'en'


def render(t, found, message, nonce):
    if found:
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
    # While a code is shown, refresh now and then so its remaining uses and expiry stay current.
    refresh = '<meta http-equiv="refresh" content="60">' if found else ''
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
        self.config, self.port = Path(config), port
        self.origins = {f'http://{HOST}:{port}', f'http://localhost:{port}'}
        self.hosts = {f'{HOST}:{port}', f'localhost:{port}'}
        self.flash = {}
        super().__init__((HOST, port), Handler)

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

    def do_GET(self):
        if not self.trusted_host():
            return self.send(403)
        if self.path == '/ping':
            return self.send(204)
        if self.path.split('?', 1)[0] != '/':
            return self.send(404)
        t = TEXT[language(self.headers.get('Accept-Language'))]
        flash = self.server.flash.pop(self.path.partition('?m=')[2], None)
        message, found = flash if flash else (None, None)
        if found is None and message is None:
            try:
                found = pairing(self.server.config, mint=False)
            except (*UPLOAD_ERRORS, OSError, ValueError, TypeError) as error:
                message = failure_message(t, error)
                if isinstance(error, urllib.error.HTTPError):
                    error.close()
        nonce = secrets.token_urlsafe(16)
        page = render(t, found, message, nonce).encode()
        # Link this browser redirects to Cloud, and form-action also governs where a form's redirect may go.
        try:
            settings = read_json(self.server.config)
            cloud = cloud_origin(settings if isinstance(settings, dict) else {})
        except (OSError, ValueError):
            cloud = ''
        self.send(200, page, {'Content-Type': 'text/html; charset=utf-8',
                              'Content-Security-Policy': f"default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-{nonce}'; "
                                                         f"form-action 'self' {cloud}; frame-ancestors 'none'; base-uri 'none'"})

    do_HEAD = do_GET

    def do_POST(self):
        # Only this page's own buttons may ask for a code: same host, same origin and, where sent, same site.
        if not self.trusted_host() or self.headers.get('Origin') not in self.server.origins or \
                self.headers.get('Sec-Fetch-Site', 'same-origin') != 'same-origin':
            return self.send(403)
        if self.path not in ('/code', '/new', '/link'):
            return self.send(404)
        t = TEXT[language(self.headers.get('Accept-Language'))]
        if self.path == '/link':
            try:
                return self.send(303, headers={'Location': link_browser(self.server.config)})
            except (*UPLOAD_ERRORS, OSError, ValueError, TypeError) as error:
                result = (failure_message(t, error), None)
                if isinstance(error, urllib.error.HTTPError):
                    error.close()
                key = secrets.token_urlsafe(9)
                self.server.flash = {key: result}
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
        self.server.flash = {key: result}
        self.send(303, headers={'Location': '/?m=' + key})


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
    url = f'http://{HOST}:{port}/'
    deadline = time.monotonic() + wait
    while True:
        if page_running(port):
            webbrowser.open(url)
            print(f'ForeverLink Pairing is open in your browser: {url}')
            return 0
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
    print(f'ForeverLink Pairing is open in your browser: {url} (this window can close after {linger // 60} minutes)')
    threading.Timer(linger, server.shutdown).start()
    webbrowser.open(url)
    with server:
        server.serve_forever()
    return 0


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
    """The desktop shortcut's file name and contents: a plain link to the page, nothing that runs code."""
    if platform == 'darwin':
        return SHORTCUT + '.webloc', plistlib.dumps({'URL': PAIR_PAGE})
    if platform == 'win32':
        return SHORTCUT + '.url', f'[InternetShortcut]\r\nURL={PAIR_PAGE}\r\n'.encode()
    return 'foreverlink-pairing.desktop', (f'[Desktop Entry]\nType=Link\nName={SHORTCUT}\nURL={PAIR_PAGE}\n'
                                           'Icon=web-browser\n').encode()


def create_shortcut(platform=sys.platform, folder=None):
    folder = Path(folder) if folder else desktop_folder(platform)
    if not folder.is_dir():
        return None
    name, contents = shortcut(platform)
    target = folder / name
    target.write_bytes(contents)
    return target


__all__ = ['PAIR_PAGE', 'PairingServer', 'create_shortcut', 'open_page', 'serve_in_background', 'shortcut']
