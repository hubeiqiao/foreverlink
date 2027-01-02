"""The installer in the same Warcraft window as the home page.

A page only this process serves, on a random loopback port behind a one-time path. On a Mac the app shows it in its own
window; on Windows it opens as an app window, or in the browser. Without any of them the plain window takes over.
"""
from hmac import compare_digest
from html import escape
from http.server import BaseHTTPRequestHandler
import json
from pathlib import Path
import queue
import secrets
import subprocess
import sys
import threading
import time
import webbrowser

import home_page
import pair_page
from forever_config import save_language, saved_language
from installer import setup_window
from installer.setup_window import KINDS, public_link, words

HOST = '127.0.0.1'
WINDOWS = sys.platform == 'win32'
FILES = {'hero.jpg': ('site/assets/hero.jpg', 'image/jpeg'), 'cinzel.woff2': ('site/assets/cinzel.woff2', 'font/woff2'),
         'kai.ttf': ('site/assets/gkai00mp.ttf', 'font/ttf'), 'icon.png': ('public/icon.png', 'image/png'),
         'app.png': ('installer/icons/page.png', 'image/png')}
SIZE = 820, 890  # On Windows. A Mac window hugs the page instead.
FIRST, GONE, LEFT = 25, 600, 4  # Seconds to appear, to stay silent (a sleeping tab), and to return after leaving.


# Drawn here, so setup needs no game file and no network.
HELM = """<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="hg" x1="0" y1="0" x2="1" y2="1">
<stop stop-color="#fff0bd"/><stop offset=".4" stop-color="#d39a3f"/><stop offset="1" stop-color="#5f3a12"/></linearGradient>
<linearGradient id="hs" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#e3edf2"/><stop offset=".5" stop-color="#7d8d99"/>
<stop offset="1" stop-color="#303b45"/></linearGradient></defs><g stroke="#080502" stroke-width="1.6" stroke-linejoin="round">
<path d="M14 24C6 20 3 12 4 4c5 8 9 10 15 11zM50 24c8-4 11-12 10-20-5 8-9 10-15 11z" fill="url(#hg)"/>
<path d="M32 6c13 0 20 9 20 21v15L41 60h-5l-4-6-4 6h-5L12 42V27C12 15 19 6 32 6Z" fill="url(#hs)"/>
<path d="M17 30l12 4v5l-10-2zM47 30l-12 4v5l10-2z" fill="#06181c"/><path d="M29 4h6l2 26-5 22-5-22z" fill="url(#hg)"/></g>
<path d="M20 33l7 2.500M44 33l-7 2.500" stroke="#6ff5e6" stroke-width="2.200" stroke-linecap="round"/></svg>"""


class Page:
    """What the player sees and may do. Every action runs one at a time on the caller's thread."""

    def __init__(self, setup, t, *, remove=False):
        self.api, self.remove = setup, remove
        self.config = setup.permanent_home() / setup.CONFIG
        self.zh = t['title'] == setup.TEXT['zh-CN']['title']
        self.status = 2 if remove else 0  # The Windows removal launcher deletes the executable only on success.
        self.installed, self.kind = setup.already_installed(), KINDS.get(setup.setup_kind())
        self.game = setup.configured_game()
        if not self.game and not remove:
            self.game = next(iter(setup.discover_game()), None)
        self.addon = self.data = self.deleted = self.closed = False
        self.screen, self.busy, self.error, self.go = 'remove' if remove else 'main', None, None, None
        self.notes, self.addon_only = [], False
        self.chosen = saved_language(self.config)
        if self.chosen:
            self.zh = self.chosen == 'zh'
        self.version, self.changed, self.jobs = 0, threading.Condition(), queue.Queue()

    def update(self, **values):
        with self.changed:
            for name, value in values.items():
                setattr(self, name, value)
            self.version += 1
            self.changed.notify_all()

    def act(self, name, value):
        """Called by the page. Slow work is queued, so a second click cannot start it twice."""
        with self.changed:
            if self.busy or self.closed:
                return
            if name in ('install', 'addon_only', 'change', 'remove', 'delete', 'open'):
                allowed = {'install': 'main', 'addon_only': 'main', 'change': 'main', 'remove': 'remove', 'delete': 'delete',
                           'open': 'done'}
                if self.screen != allowed[name]:
                    return
                self.busy = {'install': 'home', 'addon_only': 'game', 'change': 'choose', 'remove': 'removing',
                             'delete': 'deleting', 'open': 'opening'}[name]
                self.error = None
                self.jobs.put((name, value))
        if name == 'language' and value in ('en', 'zh'):
            self.chosen = value
            self.keep_language()
            self.update(zh=value == 'zh')
        elif name in ('addon', 'data') and self.screen == 'remove':
            self.update(**{name: value is True})
        elif name == 'ask_remove' and self.screen == 'main' and self.installed:
            self.update(screen='remove', remove=True, error=None, game=self.api.configured_game())
        elif name == 'ask_delete' and self.screen == 'remove':
            self.update(screen='delete', error=None)
        elif name == 'back' and self.screen == 'delete':
            self.update(screen='remove', error=None)
        elif name == 'close':
            self.update(closed=True)
        elif self.busy:
            self.update()

    def keep_language(self):
        """The home page opens in the language picked here. Before an install there is no folder to keep it in."""
        if self.chosen and self.config.parent.is_dir():
            save_language(self.config, self.chosen)

    def run(self, name, value):
        fallback = {'delete': 'delete_error', 'remove': 'remove_error', 'open': 'open_error'}.get(name, 'retry')
        try:
            getattr(self, 'do_' + name)(value)
        except self.api.SetupFailure as failure:
            self.failed(failure.args[0])
        except Exception:
            self.failed(fallback)
        finally:
            self.update(busy=None)

    def failed(self, key):
        self.status = 1
        self.error = key

    def progress(self, key):
        if key in ('restart_wow', 'shortcut_error'):
            self.notes.append('restart' if key == 'restart_wow' else key)
        else:
            self.update(busy=key)

    def do_change(self, value):
        """The app's own window sends the folder it asked for. Elsewhere the system dialog opens from here."""
        choice = value if isinstance(value, str) else setup_window.ask_folder(self.text['choose'], self.game)
        if choice:
            game = self.api.game_folder(choice)
            if not game:
                self.error = 'game_error'
                return
            self.game = game

    def do_install(self, _, addon_only=False):
        if not self.game:
            self.error = 'game_error'
            return
        self.notes = []
        self.api.run_setup(str(self.game), False, False, self.api.TEXT['zh-CN' if self.zh else 'en'],
                           addon_only=addon_only, progress=self.progress)
        self.keep_language()
        self.status, self.addon_only, self.screen = 0, addon_only, 'done'

    def do_addon_only(self, value):
        self.do_install(value, addon_only=True)

    def do_open(self, _):
        if not (url := self.api.home_url()):
            raise self.api.SetupFailure('disappeared' if self.api.app_disappeared() else 'open_error')
        self.go = url

    def watch(self):
        """Never leave "ForeverLink is ready" on the screen after the program was removed."""
        if self.screen == 'done' and not self.addon_only and self.error != 'disappeared' and self.api.app_disappeared():
            self.failed('disappeared')
            self.update()

    def do_delete(self, _):
        self.api.delete_account()
        self.deleted, self.screen = True, 'remove'

    def do_remove(self, _):
        self.api.remove_install(self.game, remove_addon=self.addon and bool(self.game), remove_data=self.data)
        self.status, self.screen = 0, 'removed'

    @property
    def text(self):
        return words(self.zh, self.api.own_version())

    def html(self):
        t, zh = self.text, self.zh

        def button(key, action=None, cls='red', label=None):
            return f'<button type="button" class="{cls}" data-act="{action or key}">{escape(label or t[key])}</button>'

        def link(key, page):
            return f'<a class="ln" target="_blank" rel="noopener" href="{public_link(zh, page)}">{escape(t[key])}</a>'

        def paper(*parts):
            return '<div class="letter">' + ''.join(parts) + '</div>'

        def line(key):
            kind = ' class="why"' if key in ('why', 'update_what', 'mend_what', 'again_what', 'where') else ''
            return f'<p{kind}>{escape(t[key])}</p>'

        error = f'<p class="err" role="alert">{escape(t[self.error])}</p>' if self.error else ''
        title, body, foot = 'title', '', ''
        if self.busy and self.busy != 'choose':
            title = self.busy
            body = '<div class="cast" role="progressbar"><i></i></div>'
        elif self.screen == 'main' and not self.game:
            # Setup looks everywhere by itself first. Nothing can be installed before this one answer.
            title = 'find'
            body = paper(line('where')) + error + button('pick', 'change', 'red big')
        elif self.screen == 'main':
            title = f'{self.kind}_title' if self.kind else title
            # Who agreed before reads what is new, not the whole disclosure again.
            facts = self.api.release_notes(zh)[:3 if self.kind == 'update' else 2] if self.kind else [t[key] for key in ('disclosure', 'readers', 'startup')]
            facts = f'<ul>{"".join(f"<li>{escape(fact)}</li>" for fact in facts)}</ul>' if facts else ''
            body = (paper(line(f'{self.kind}_what' if self.kind else 'why'), facts,
                          '<p class="lks">', link('changes', 'changes') if self.kind else '',
                          link('data', 'data'), link('privacy', 'privacy'), '</p>')
                    + f'<div class="dir"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 8h10l3 4h13v15H3z"/></svg>'
                      f'<bdi title="{escape(t["game_folder"])}">{escape(str(self.game))}</bdi>{button("change", cls="ln")}</div>'
                    + error + button(self.kind or 'install', 'install', 'red big'))
            foot = button('addon_only', cls='ln', label=None if self.installed else t['addon_note']) + (
                button('remove', 'ask_remove', 'ln') if self.installed and sys.platform == 'darwin' else '')
        elif self.screen == 'done':
            gone = self.error == 'disappeared'
            title = 'gone' if gone else 'addon_done' if self.addon_only else 'done'
            keys = [] if gone else self.notes + ([] if self.addon_only else ['next'])
            body = (paper(*map(line, keys)) if keys else '') + error + (
                button('close', cls='red big') if self.addon_only or gone else button('open', cls='red big'))
        elif self.screen == 'remove':
            title = 'remove_title'

            def check(key, on, label, extra=''):
                return (f'<label><input type="checkbox" data-act="{key}"{" checked" if on else ""}>'
                        f'<span>{escape(t[label])}{extra}</span></label>')
            body = (paper(line('remove_what'),
                          check('addon', self.addon, 'remove_addon', f'<bdi>{escape(str(self.game))}</bdi>') if self.game else '',
                          check('data', self.data, 'remove_data'), line('saves'), line('deleted' if self.deleted else 'cloud'))
                    + error + f'<div class="two">{button("cancel", "close", "red grey")}{button("remove")}</div>')
            foot = '' if self.deleted else button('delete', 'ask_delete', 'ln')
        elif self.screen == 'delete':
            title = 'delete'
            body = paper(line('confirm')) + error + f'<div class="two">{button("cancel", "back", "red grey")}{button("delete", label=t["delete"].rstrip("…"))}</div>'
        elif self.screen == 'removed':
            title, body = 'removed', button('close', cls='red big')
        gpt = home_page.INLINE['chatgpt']
        return (f'<div class="top"><div class="ends"><span class="port">{HELM}</span><i class="chain"></i><span class="port ai">{gpt}</span></div>'
                f'<h1 role="status">{escape(t[title].rstrip("…") if title == "delete" else t[title])}</h1></div><div class="in {self.screen}">{body}</div>'
                f'<nav>{foot}{home_page.language_menu(zh)}</nav>')

    def state(self):
        return {'n': self.version, 'html': self.html(), 'zh': self.zh, 'busy': bool(self.busy), 'closed': self.closed,
                'go': self.go, 'ask': self.text['choose'], 'bye': self.text['bye']}


def document(page, nonce):
    css = (home_page.CSS.replace('@HERO@', 'hero.jpg').replace('@FONT@', 'cinzel.woff2').replace('@ICON@', 'icon.png'))
    # The strict policy allows no other site; both public links open in the default browser.
    return f"""<!doctype html><html lang="{'zh-CN' if page.zh else 'en'}"><head><meta charset="utf-8"><meta name="google" content="notranslate">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>ForeverLink</title><link rel="icon" href="app.png">
<style nonce="{nonce}">{home_page.CHINESE_FONT.replace('/kai.ttf', 'kai.ttf')}{css}{CSS}</style></head><body>
<main id="setup"><div class="f"><div class="plate">ForeverLink</div><div id="view">{page.html()}</div></div></main>
<script nonce="{nonce}">{SCRIPT}{home_page.OUTSIDE + OUTSIDE if WINDOWS else ''}</script></body></html>"""


CSS = """
html,body{height:100%}body{overflow-x:hidden}
main#setup{max-width:47rem;min-height:100%;margin:auto;padding:40px 16px 22px;display:grid;align-content:center}
#view{display:flex;flex-direction:column}
.top{position:relative;height:226px;overflow:hidden;background:url(hero.jpg) 50% 42%/cover #061015;box-shadow:inset 0 0 0 2px #000,inset 0 -70px 60px -20px #0a0704}
.ends{position:absolute;inset:34px 0 auto;display:flex;justify-content:center;align-items:center;gap:14px}
.top .port{width:92px;height:92px;padding:11px;display:block}.top .port:after{inset:11px}
.top .port svg{display:block;width:100%;height:100%;padding:13px;border-radius:50%;background:radial-gradient(#24414a,#060d10);box-shadow:0 0 0 3px #0a0603}
.top .port:not(.ai) svg{padding:9px}
.top .ai svg{color:#fff;fill:#fff;filter:none}
.chain{width:104px;height:104px;background:url(icon.png) center/contain no-repeat;filter:drop-shadow(0 4px 8px #000) drop-shadow(0 0 16px rgba(95,230,216,.55))}
.top h1{position:absolute;inset:auto 18px 14px;margin:0;text-align:center;font:800 1.75rem/1.2 var(--h);color:var(--gold);text-shadow:0 2px 2px #000,0 0 14px #000;text-wrap:balance}
:lang(zh) .top h1,:lang(zh) .red{font-weight:500}:lang(zh) .top h1{font-size:2rem;letter-spacing:.04em}
.in{padding:18px 22px 6px;display:grid;gap:16px;justify-items:center}
.in .letter{display:block;width:100%;padding:16px 22px;font-size:1.08rem;line-height:1.35}:lang(zh) .in .letter{font-size:1.16rem;line-height:1.42}
.in .letter p{margin:0;font-size:inherit}.in .letter .why{font-size:1.2em;text-wrap:pretty}.in .letter ul{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:8px}.in .letter li{position:relative;padding-left:22px;text-wrap:pretty}.in .letter li:before{content:'';position:absolute;left:4px;top:.5em;width:8px;height:8px;background:#8b2a10;transform:rotate(45deg)}.in .letter .lks{margin-top:12px;padding-left:22px}.in .letter p+p,.in .letter label+p,.in .letter p+label{margin-top:9px}
.lks{display:flex;gap:26px}.letter .ln{color:#6b1d08;font-size:inherit}
.ln{color:var(--gold);text-decoration:underline;text-underline-offset:4px;text-decoration-thickness:1px;font-size:1.05rem;min-height:32px}
.ln:hover{color:#fff}.letter .ln:hover{color:#b02a08}
.dir{width:100%;display:flex;align-items:center;gap:12px;padding:5px 16px;border-radius:5px;background:rgba(8,5,3,.62);box-shadow:inset 0 0 0 1px #5e431f}
.dir svg{flex:none;width:24px;fill:#8a6230;stroke:#f3cf86;stroke-width:1.5;stroke-linejoin:round}
.dir bdi{flex:1;min-width:0}
bdi{display:block;overflow-wrap:anywhere;font-size:1rem}.dir .ln{flex:none}
.big{min-width:290px;min-height:54px;font-size:1.3rem;margin:6px}
.two{display:flex;gap:24px;justify-content:center;margin:8px 0}.two .red{min-width:170px}
nav{position:relative;display:flex;flex-wrap:wrap;justify-content:center;gap:4px 34px;min-height:48px;padding:6px 74px 10px}nav .lang{position:absolute;right:14px;bottom:4px}
.in:has(.err){gap:10px}.err{margin:0;color:#ff8a66;font-size:1.12rem;text-align:center;text-shadow:0 1px 2px #000}
.letter label{display:flex;gap:11px;margin-top:9px;cursor:pointer}.letter label span{flex:1}
.letter input{appearance:none;flex:none;width:24px;height:24px;margin:0;border-radius:4px;cursor:pointer;background:#2a1a0b;box-shadow:0 0 0 2px #8a6230,0 0 0 3px #1a0d05,inset 0 2px 5px #000}
.letter input:checked{background:#2a1a0b url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 12l6 6L21 4' fill='none' stroke='%23ffd24a' stroke-width='4'/%3E%3C/svg%3E")}
.cast{width:min(420px,90%);height:26px;margin:34px 0 28px;border-radius:4px;overflow:hidden;background:#0b0704;box-shadow:0 0 0 2px #0a0603,0 0 0 5px #b98a45,0 0 0 6px #160c04}
.cast i{display:block;width:45%;height:100%;background:linear-gradient(#ffe08a,#e09a12 45%,#a86604);box-shadow:0 0 18px #ffc33a;animation:cast 1.5s ease-in-out infinite alternate}
@keyframes cast{from{transform:translateX(-10%)}to{transform:translateX(135%)}}
@media(max-width:560px){.top{height:200px}.top h1,:lang(zh) .top h1{font-size:1.45rem}.top .port{width:76px;height:76px}.chain{width:80px;height:80px}.in{padding-inline:6px}.in .letter{padding:14px}.big{min-width:230px}}
@media(max-height:840px){main#setup{padding-top:34px;padding-bottom:8px}.top{height:176px}.ends{top:22px}.top .port{width:72px;height:72px;padding:9px}.top .port:after{inset:9px}.top .port svg{padding:10px}.chain{width:78px;height:78px}.top h1{bottom:8px}.in{gap:11px;padding-top:12px}.in .letter{padding:12px 18px}nav{padding-bottom:4px}}
"""

SCRIPT = r"""
const view = document.querySelector('#view'), native = window.webkit?.messageHandlers?.foreverlink
let n = 0, last = '', over = false
function show(state) {
  n = state.n
  if (state.closed) return end(state.bye)
  if (state.go) { over = true; location.replace(state.go); return }
  document.documentElement.lang = state.zh ? 'zh-CN' : 'en'
  if (state.html !== last) {
    const held = document.activeElement?.dataset?.act
    view.innerHTML = last = state.html
    if (held) view.querySelector(`[data-act="${held}"]`)?.focus()
  }
  view.dataset.ask = state.ask
  fit()
}
// The app's window hugs what it shows. Above 800 pixels the page has more air, so it settles in one step.
function fit() {
  if (!native) return
  const height = Math.ceil(document.querySelector('.f').offsetHeight) + 74
  if (fit.last !== height) native.postMessage({ height: fit.last = height })
}
function end(bye) {
  over = true
  if (native) { native.postMessage({ close: true }); return }
  window.close()
  view.innerHTML = '<div class="top"><h1></h1></div>'
  view.querySelector('h1').textContent = bye
}
async function call(path, body) {
  const answer = await fetch(path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!answer.ok) throw new Error(answer.status)
  return answer.json()
}
async function act(name, value) { try { show(await call('act', { name, value })) } catch {} }
window.folder = path => act('change', path)
view.addEventListener('click', event => {
  const target = event.target.closest('button[data-act]')
  if (!target) return
  if (target.dataset.act === 'change' && native) native.postMessage({ folder: view.dataset.ask })
  else act(target.dataset.act)
})
view.addEventListener('change', event => act(event.target.dataset.act, event.target.type === 'checkbox' ? event.target.checked : event.target.value))
addEventListener('pagehide', () => over || navigator.sendBeacon('left'))
;(async () => {
  for (let missed = 0; !over;) {
    try { const state = await call('state?n=' + n); missed = 0; if (!over && state.n !== n || !last) show(state) }
    catch { if (++missed > 4) return; await new Promise(done => setTimeout(done, 600)) }
  }
})()
"""


OUTSIDE = """
outside(value => fetch('open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'open', value }) }))
size(%d, %d)
""" % SIZE


class Handler(BaseHTTPRequestHandler):
    server_version, sys_version = 'ForeverLink', ''

    def log_message(self, *_):
        pass

    def send(self, status, body=b'', kind='application/json', headers=None):
        self.send_response(status)
        for key, value in {'Content-Type': kind, 'Content-Length': str(len(body)), 'Cache-Control': 'no-store',
                           'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
                           'Cross-Origin-Resource-Policy': 'same-origin', **(headers or {})}.items():
            self.send_header(key, value)
        try:
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def route(self):
        """Only this computer's own page, under its secret path. Another host name (DNS rebinding) is refused."""
        prefix = f'/{self.server.token}/'
        path = self.path.partition('?')[0]
        if self.headers.get_all('Host', []) == [self.server.host] and compare_digest(path[:len(prefix)].encode(), prefix.encode()):
            return path[len(prefix):]
        return None

    def do_GET(self):
        page, path = self.server.page, self.route()
        if path == '':
            self.server.seen()
            nonce = secrets.token_urlsafe(16)
            policy = (f"default-src 'none'; script-src 'nonce-{nonce}'; style-src 'nonce-{nonce}'; img-src 'self' data:; "
                      "font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
            return self.send(200, document(page, nonce).encode(), 'text/html; charset=utf-8', {'Content-Security-Policy': policy})
        if path in FILES:
            name, kind = FILES[path]
            try:
                return self.send(200, (self.server.payload / name).read_bytes(), kind)
            except OSError:
                return self.send(404)
        if path == 'state':
            self.server.seen()
            known = self.path.partition('?n=')[2]
            with page.changed:
                page.changed.wait_for(lambda: str(page.version) != known, timeout=15)
                self.server.seen()
                return self.send(200, json.dumps(page.state()).encode())
        return self.send(404)

    def do_POST(self):
        path = self.route()
        if path not in ('act', 'left', 'open') or self.headers.get_all('Origin', []) != ['http://' + self.server.host]:
            return self.send(403)
        try:
            size = int(self.headers.get('Content-Length', ''))
            body = self.rfile.read(size) if 0 <= size <= 8192 else None
            if path == 'left':
                self.server.left()
                return self.send(204)
            if self.headers.get('Content-Type') != 'application/json':
                raise ValueError
            message = json.loads(body)
            name, value = message['name'], message.get('value')
            if not isinstance(name, str):
                raise ValueError
        except (KeyError, TypeError, ValueError, AttributeError):
            return self.send(400)
        self.server.seen()
        page = self.server.page
        if path == 'open':
            known = WINDOWS and isinstance(value, str) and value in home_page.links(page.html())
            return self.send((200 if webbrowser.open(value) else 502) if known else 403)
        page.act(name, value)
        with page.changed:
            return self.send(200, json.dumps(page.state()).encode())


class Server(pair_page.LocalServer):
    def __init__(self, page, payload):
        super().__init__((HOST, 0), Handler)
        self.page, self.payload, self.token = page, payload, secrets.token_urlsafe(32)
        self.host = f'{HOST}:{self.server_port}'
        self.url = f'http://{self.host}/{self.token}/'
        self.appeared, self.until = False, time.monotonic() + FIRST

    def seen(self):
        self.appeared, self.until = True, time.monotonic() + GONE

    def left(self):
        self.until = time.monotonic() + LEFT


def app_window(url):
    """The Mac app's own window, or None outside the app."""
    binary = Path(sys.executable).with_name('ForeverLinkWindow')
    if sys.platform != 'darwin' or not getattr(sys, 'frozen', False) or not binary.is_file():
        return None
    try:
        return subprocess.Popen([str(binary), url], stdin=subprocess.DEVNULL, start_new_session=True)
    except OSError:
        return None


def open_window(url):
    return app_window(url) or pair_page.open_window(url, '%d,%d' % SIZE)


def show(setup, t, *, remove=False, opener=open_window):
    page = Page(setup, t, remove=remove)
    try:
        server = Server(page, setup.PAYLOAD)
    except OSError:
        return setup_window.show(setup, t, remove=remove)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        window = opener(server.url)
        while window:
            try:
                page.run(*page.jobs.get(timeout=.25))
                server.until = max(server.until, time.monotonic() + LEFT)
                continue
            except queue.Empty:
                page.watch()
            ended = isinstance(window, subprocess.Popen) and window.poll() is not None
            if ended or page.closed or page.go or time.monotonic() > server.until:
                break
        if server.appeared:
            time.sleep(.5 if page.closed or page.go else 0)  # Let the last answer reach the page.
            return page.status
    finally:
        server.shutdown()
        server.server_close()
    return setup_window.show(setup, t, remove=remove)
