"""ForeverLink home and pairing on this computer.

The companion serves it on 127.0.0.1 while it runs. The page only answers requests addressed to its own host, and
only accepts button presses from itself, so other websites cannot read codes or mint new ones.
"""
from base64 import b64encode
from contextlib import contextmanager, suppress
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
import errno
from functools import partial
from html import escape
import hashlib
import json
import locale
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
from socketserver import TCPServer
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from urllib.parse import parse_qs

import cloud_route
import home_page
import launch_agent
import processes
from wow_paths import UnsafeLink
from cloud_client import (
    delete_account, remove_reader, choose_cloud_origin, cloud_request, ensure_cloud_account, link_browser, pairing, request_browser_link, revoke_cloud_connections,
    valid_renewed_token, write_private_bytes, write_private_config,
)
from forever_config import (
    GameNotFound, NoCharacterSave, account_scope, approval_candidates, client_is_chinese, client_region,
    cloud_interval, cloud_origin, load_config, save_account_settings, save_language, saved_language,
)
from setup_step import STEPS, missing_step
from state_files import NoRedirect, file_lock, read_json
import store_words
from sync import UPLOAD_ERRORS, cloud_target, refresh

HOST = '127.0.0.1'
PORT = 47615
PORT_BUSY = 2
SHORTCUT = 'ForeverLink'
COOKIE = 'ForeverLinkLocal'
RESUME_COOKIE = 'ForeverLinkResume'
CONNECT_COOKIE = 'ForeverLinkConnect'
# Each open connect page keeps its own cookie, so a second page does not disable the first.
CONNECT_COOKIES = [CONNECT_COOKIE + suffix for suffix in ('', *'1234567')]
SESSION_TTL = 600
SESSION_LIMIT = 12 * 3600  # An open home page renews its session, but never past this.
STEP_REFRESH = 5
LAUNCH_TTL = 30
NONCE = re.compile(r'[A-Za-z0-9_-]{32}')
APPROVAL_STATUS = '/?approval=1'
CONNECT_REQUEST = re.compile(r'[A-Za-z0-9_-]{22}')
CONNECT_SECRET = re.compile(r'[A-Za-z0-9_-]{43}')
CONNECT_REVIEW = re.compile(r'/connect/review\?view=([A-Za-z0-9_-]{32})')
PAGE_LANGUAGE = re.compile(r'/\?lang=(en|zh)')
DESKTOP_PROVIDER = 'a desktop app'
CONNECT_FINISH_SCRIPT = "document.getElementById('connect-finish').requestSubmit();"
CONNECT_FINISH_HASH = b64encode(hashlib.sha256(CONNECT_FINISH_SCRIPT.encode()).digest()).decode('ascii')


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
        'lang': 'en', 'title': 'Connect ForeverLink',
        'connect_intro': 'Add ForeverLink in ChatGPT or another AI app and click Connect. On the page that opens, choose Approve on this computer.',
        'code_intro': 'If approval didn’t work or your AI is on another device, get a pairing code below.',
        'approving': 'Approving…',
        'character': '{name} · Level {level} · {job}',
        'unknown': 'Unknown',
        'saved_waiting': 'Waiting for a save',
        'approved': 'WoW account approved',
        'cloud_linked': 'ForeverLink Cloud connected',
        'choose_failed': 'Could not approve this account. Review your selection and try again.',
        'public': 'Open ForeverLink from your desktop again. Older shortcuts say ForeverLink Pairing.',
        'get': 'Get pairing code', 'copy': 'Copy', 'copied': 'Copied', 'new': 'New code',
        'paste': 'Paste it on the ForeverLink page your AI app opened.',
        'left': lambda uses, until: f'Connects {uses} more app{"s" if uses != 1 else ""} until {until}.',
        'busy': lambda minutes: f'Too many new codes this hour. Try again in {minutes} minute{"s" if minutes != 1 else ""}.',
        'offline': 'ForeverLink Cloud can’t be reached. Check your internet connection and try again.',
        'setup': 'Your ForeverLink setup expired or isn’t finished. Run ForeverLink Setup again from wowforeverlink.com.',
        'failed': 'Something went wrong. Try again in a minute.',
        'choose_account': 'Choose your WoW account folder',
        'choose_hint': 'Only the selected account’s data will be uploaded.',
        'restart_wow': 'If WoW was open during setup, quit it completely and reopen it.',
        'port_busy': 'Another ForeverLink or program is using pairing port {port}. Quit it or restart your Mac, then double-click ForeverLink (formerly ForeverLink Pairing) on your desktop.',
    },
    'zh': {
        'lang': 'zh-CN', 'title': '连接 ForeverLink',
        'connect_intro': '在 ChatGPT 或其他 AI 应用里添加 ForeverLink，并点击「连接」。在打开的页面点「在这台电脑上批准」。',
        'code_intro': '如果批准没成功，或 AI 在另一台设备上，请在下方获取配对码。',
        'approving': '正在批准…',
        'character': '{name} · {level} 级 · {job}',
        'unknown': '未知',
        'saved_waiting': '等待角色存档',
        'approved': '魔兽账号已批准',
        'cloud_linked': 'ForeverLink Cloud 已连接',
        'choose_failed': '无法批准此账号。请核对所选账号后重试。',
        'public': '请从桌面重新打开 ForeverLink（旧版叫 ForeverLink Pairing）。',
        'get': '获取配对码', 'copy': '复制', 'copied': '已复制', 'new': '换一个配对码',
        'paste': '粘贴到 AI 应用打开的 ForeverLink 页面。',
        'left': lambda uses, until: f'{until} 前还可以连接 {uses} 个应用。',
        'busy': lambda minutes: f'这一小时内获取的配对码太多了，请 {minutes} 分钟后再试。',
        'unsafe_link': '无法安全使用 {section} 链接（{reason}）。请改用有写入权限的本地文件夹，避开系统和其他用户的目录。请勿链接单个文件。修复后重新运行安装程序。',
        'offline': '无法连接 ForeverLink Cloud。请检查网络后再试。',
        'setup': 'ForeverLink 设置已过期或尚未完成。请到 wowforeverlink.com/zh 重新运行 ForeverLink 安装程序。',
        'failed': '出了点问题，请一分钟后再试。',
        'choose_account': '选择你的魔兽账号文件夹',
        'choose_hint': '仅上传所选账号的数据。',
        'restart_wow': '如果安装时魔兽世界开着，请完全退出再重新启动。',
        'port_busy': '另一个 ForeverLink 实例或程序正在使用配对端口 {port}。请退出该程序或重启 Mac，再双击桌面上的 ForeverLink（旧版叫 ForeverLink Pairing）。',
    },
}
store_words.adapt(TEXT, 'page')

CONNECT_TEXT = {
    'en': {
        'title': 'Connect to your AI app',
        'provider': '{provider} wants to connect',
        'desktop_app': 'a desktop app',
        'desktop_app_title': 'A desktop app wants to connect',
        'scope': 'Read-only access. You can disconnect at any time.',
        'sync': 'ForeverLink Cloud will sync gear, bags, quests, professions, auctions and game activity for this WoW account. Boss fights also include your group’s names and combat numbers.',
        'no_group': 'ForeverLink Cloud will sync gear, bags, quests, professions, auctions and game activity for this WoW account. Group names are not sent with boss fights.',
        'allow': 'Allow and connect',
        'cancel': 'Cancel',
        'opening': 'Opening the connection request…',
        'script_required': 'Enable JavaScript and start the connection again in your AI app.',
        'returning': 'Returning to {provider}…',
        'continue': 'Continue',
        'retry': 'Try again',
        'expired': 'This request expired.',
        'unavailable': 'This approval page couldn’t open the connection request.',
        'restart': 'Go back to your AI app and click Connect again.',
        'claimed': 'Start a new connection in your AI app.',
        'waiting': 'Log in and click “App installed: read my character” in the ForeverLink guide.',
        'changed': 'The WoW account or character changed. Review your selection and try again.',
        'completed': 'This request has already been approved.',
    },
    'zh': {
        'title': '连接 AI 助手',
        'provider': '{provider} 想连接',
        'desktop_app': '桌面应用',
        'desktop_app_title': '桌面应用想连接',
        'scope': '仅限读取，可以随时断开连接。',
        'sync': 'ForeverLink Cloud 会同步此魔兽账号的装备、背包、任务、专业、拍卖和游戏动态。首领战斗也包含队友的名字和战斗数据。',
        'no_group': 'ForeverLink Cloud 会同步此魔兽账号的装备、背包、任务、专业、拍卖和游戏动态。首领战斗不会发送队友的名字。',
        'allow': '允许并连接',
        'cancel': '取消',
        'opening': '正在打开连接请求…',
        'script_required': '请启用 JavaScript，然后在 AI 应用中重新发起连接。',
        'returning': '正在返回 {provider}…',
        'continue': '继续',
        'retry': '重试',
        'expired': '此请求已过期。',
        'unavailable': '这个页面无法打开连接请求。',
        'restart': '回到 AI 应用重新点连接。',
        'claimed': '请在 AI 应用中重新发起连接。',
        'waiting': '请登录角色，在 ForeverLink 教程中点「客户端已装好，读取我的角色」。',
        'changed': '魔兽账号或角色已更改。请核对选择后重试。',
        'completed': '此请求已经批准。',
    },
}

CSS = home_page.THEME.replace('@FONT@', '/cinzel.woff2') + """
body{display:grid;justify-items:center;align-content:start;padding:clamp(44px,12vh,120px) 12px 24px;font-size:1.08rem;line-height:1.4}
main{position:relative;width:min(34rem,100%);padding:30px 24px 22px;text-align:center;border:18px solid transparent;border-image:var(--frame) 36/27px;background:var(--stone) padding-box,linear-gradient(#33261a,#1a120b) padding-box;filter:drop-shadow(0 22px 40px #000)}
main::before,h1.plate{content:"ForeverLink";position:absolute;left:50%;top:-38px;transform:translateX(-50%);min-width:210px;height:46px;margin:0;padding:0 40px;display:grid;place-items:center;font:700 1.2rem/1 var(--h);color:var(--gold);text-shadow:0 2px 2px #000;white-space:nowrap;background:linear-gradient(#6d4c22,#352210 55%,#4b3216);clip-path:polygon(22px 0,calc(100% - 22px) 0,100% 50%,calc(100% - 22px) 100%,22px 100%,0 50%)}
h1{margin:0 0 16px;font:800 1.5rem/1.25 var(--h);color:var(--gold);text-shadow:0 2px 2px #000}
:is(h1,h2,h3,h4,h5,h6,legend){text-wrap:balance;word-break:keep-all;overflow-wrap:anywhere}
p{margin:0 0 13px;color:var(--ink);text-shadow:0 1px 2px #000;text-wrap:pretty}p:last-child{margin-bottom:0}
main a{color:var(--gold);text-underline-offset:4px;text-decoration:underline}
form{margin:0}form+form,.quiet{margin-top:14px}
.primary,.quiet{display:inline-grid;place-items:center;text-align:center;min-height:46px;padding:8px 26px;border:0;border-radius:5px;cursor:pointer;font:700 1.08rem/1.2 var(--h);color:var(--gold);text-shadow:0 1px 2px #000;text-decoration:none}
.primary{min-width:min(250px,100%);margin:5px;background:linear-gradient(#c22a14,#8a1408 48%,#5e0b04 52%,#8d1a0c);box-shadow:inset 0 1px 0 #f5835f,inset 0 0 0 1px #3a0702,0 0 0 2px #1a0d05,0 0 0 4px #b98a45,0 0 0 5px #160c04,0 6px 14px #000}
main .quiet{color:#ecd9ae;background:linear-gradient(#5b4c37,#33291c 50%,#241c12 52%,#3c3020);box-shadow:inset 0 1px 0 #92805f,0 0 0 1px #1a0d05,0 0 0 2px #8a6c3d;text-decoration:none}
:is(.primary,.quiet):hover{filter:brightness(1.2)}button:disabled{filter:grayscale(.8) brightness(.7);cursor:not-allowed}
.code{margin:4px 0 18px;padding:18px 8px;border-radius:5px;background:#0b0704;box-shadow:inset 0 0 0 1px #5e431f;font:700 2.3rem/1 Consolas,Menlo,monospace;letter-spacing:.16em;color:#fff;user-select:all}
.over .plate{display:none}.over button{margin:auto}.alert{color:#ff8a66}.approved{color:#8ff07a}
fieldset{padding:0;margin:0;border:0;min-width:0}legend{width:100%;margin-bottom:10px;color:var(--gold)}
.account-summary,.account-option{display:block;text-align:left;padding:13px 16px;margin-bottom:16px;border-radius:5px;background:linear-gradient(rgba(0,0,0,.52),rgba(0,0,0,.34));box-shadow:inset 0 0 0 1px rgba(210,165,90,.4)}
.account-option{display:flex;align-items:center;gap:13px;margin-bottom:9px;cursor:pointer}.account-option:last-child{margin-bottom:18px}
.account-option input{flex:none;width:18px;height:18px;margin:0;accent-color:#ffd24a}
.account-option:has(:checked){background:linear-gradient(90deg,rgba(120,95,25,.75),rgba(60,45,15,.5));box-shadow:inset 0 0 0 1px #d9ae57}.account-option:has(:disabled){cursor:default}
.account-name{display:block;overflow-wrap:anywhere;color:#fff}.account-details{display:block;overflow-wrap:anywhere;color:var(--soft);font-size:.95rem}
"""
CHINESE_CSS = home_page.CHINESE_FONT + ('body{font-size:1.18rem;line-height:1.42}h1{font-weight:500;font-size:1.65rem}'
                                        'button,.quiet{font-weight:500}')

CONNECT_CSS = """
.sync{margin-bottom:18px;color:var(--soft)}
.connect-actions{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:14px 22px}.connect-actions .quiet{margin-top:0}
"""


def language(header):
    return 'zh' if (header or '').strip().lower().startswith('zh') else 'en'


def mac_language(fallback):
    try:
        preferred = processes.run(['/usr/bin/defaults', 'read', '-g', 'AppleLanguages'],
                                  capture_output=True, text=True, check=True, timeout=5)
        if first := re.match(r'\s*\(\s*"?([\w-]+)', preferred.stdout):
            return language(first[1])
    except (OSError, subprocess.SubprocessError):
        pass
    return fallback


def character_summary(t, player):
    if player is None:
        return escape(t['saved_waiting'])
    job = player.info.get('class') or player.info.get('classFile')
    if isinstance(job, str):
        canonical = job.upper().replace(' ', '')
        job = home_page.class_name(canonical, t['lang'] == 'zh-CN') or job
    return escape(t['character'].format(name=player.name, level=player.info.get('level') or t['unknown'],
                                        job=job or t['unknown']))


def render_step(t, step):
    steps = STEPS['zh' if t['lang'] == 'zh-CN' else 'en']
    return f'<p>{escape(steps[step][1])}</p><p role="status">{escape(steps["auto"])}</p>'


def step_title(t, step):
    return STEPS['zh' if t['lang'] == 'zh-CN' else 'en'][step][0]


def step_refresh(path):
    # Always name the address, so a page that answered a form reloads as a plain visit.
    return f'<meta http-equiv="refresh" content="{STEP_REFRESH};url={escape(path)}">'


def render_connect(t, title, body, head=''):
    return f"""<!doctype html>
<html lang="{t['lang']}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{head}
<title>{escape(title)}</title>{home_page.APP_ICON}
<style>{CSS}{CHINESE_CSS if t['lang'] == 'zh-CN' else ''}{CONNECT_CSS}</style>
<main>
<h1>{escape(title)}</h1>
{body}
</main>
</html>"""


def render_connect_landing(t, copy, nonce, csrf):
    return fr"""<p id="status" role="status">{escape(copy['opening'])}</p>
<noscript><p>{escape(copy['script_required'])}</p></noscript>
<div class="connect-actions"><button id="retry" class="quiet" type="button" hidden>{escape(copy['retry'])}</button></div>
<script nonce="{nonce}">
const match = /^#request=([A-Za-z0-9_-]{{22}})&handoff=([A-Za-z0-9_-]{{43}})$/.exec(location.hash);
history.replaceState(null, '', '/connect');
const status = document.getElementById('status');
const retry = document.getElementById('retry');
const restart = {json.dumps(copy['unavailable'] + ' ' + copy['restart'])};
const claim = async () => {{
  retry.hidden = true;
  if (!match) {{
    status.textContent = restart;
    return;
  }}
  status.textContent = {json.dumps(copy['opening'])};
  try {{
    const response = await fetch('/connect/start', {{
      method: 'POST', redirect: 'error', body: new URLSearchParams({{request: match[1], handoff: match[2], csrf: '{csrf}'}})
    }});
    const next = response.headers.get('Location');
    if (response.ok && /^\/connect\/review\?view=[A-Za-z0-9_-]{{32}}$/.test(next)) {{
      location.replace(next);
      return;
    }}
    if (response.status === 403) {{
      status.textContent = restart;
      return;
    }}
    status.textContent = {json.dumps(t['failed'])};
  }} catch {{
    status.textContent = {json.dumps(t['failed'])};
  }}
  retry.hidden = false;
}};
retry.addEventListener('click', claim);
claim();
</script>"""


def render_connect_form(t, copy, candidates, tickets, path, nonce):
    def details(account, player):
        return (f'<span class="account-name">{character_summary(t, player)}</span>'
                f'<span class="account-details">{escape(account)}</span>')

    choosing = len(candidates) > 1
    if choosing:
        rows = ''.join(f"""<label class="account-option">
<input type="radio" name="preview" value="{tickets.get(account, '')}" {'required' if player else 'disabled'}>
<span>{details(account, player)}</span></label>""" for account, player in candidates)
        options = f'<fieldset><legend>{escape(t["choose_account"])}</legend>{rows}</fieldset>'
    else:
        account, player = candidates[0]
        options = (f'<div class="account-summary">{details(account, player)}</div>'
                   f'<input type="hidden" name="preview" value="{tickets[account]}">')
    waiting_for_save = any(player is None for _, player in candidates)
    waiting = f'<p role="status">{escape(copy["waiting"])}</p>' if waiting_for_save else ''
    primary = f'<button class="primary" type="submit"{" disabled" if choosing else ""}>{escape(copy["allow"])}</button>'
    # Another account may still be saving. Never reload over a selection.
    refresh = """setInterval(() => {
    if (!submitting && !form.querySelector('input:checked') && !form.contains(document.activeElement)) location.reload();
  }, 20000);""" if waiting_for_save else ''
    return f"""<form method="post" action="{path}" data-approving="{escape(t['approving'])}">
{options}
{waiting}
<p class="scope">{escape(copy['scope'])}</p>
<p class="sync">{escape(copy['sync'])}</p>
<div class="connect-actions">{primary}<a class="quiet" href="/">{escape(copy['cancel'])}</a></div>
</form>
<script nonce="{nonce}">
const form = document.querySelector('form');
const allow = form.querySelector('button');
if (allow) {{
  const label = allow.textContent;
  let submitting = false;
  const update = () => {{
    allow.disabled = submitting || (!form.querySelector('input[type="hidden"]') &&
      !form.querySelector('input[type="radio"]:checked:enabled'));
  }};
  form.addEventListener('change', update);
  form.addEventListener('submit', event => {{
    if (submitting) return event.preventDefault();
    submitting = true;
    allow.textContent = form.dataset.approving;
    allow.setAttribute('aria-busy', 'true');
    update();
  }});
  window.addEventListener('pageshow', event => {{
    if (event.persisted) {{
      submitting = false;
      allow.textContent = label;
      allow.removeAttribute('aria-busy');
      update();
    }}
  }});
  update();
  {refresh}
}}
</script>"""


def render_account(t, candidates, ticket, nonce):
    choosing = len(candidates) > 1
    waiting_for_save = any(player is None for _, player in candidates)
    if not choosing:
        account, player = candidates[0]
        options = f"""<div class="account-summary">
<div class="account-name">{character_summary(t, player)}</div>
<div class="account-details">{escape(account)}</div></div>
<input type="hidden" name="account" value="{escape(account)}">"""
    else:
        candidates = sorted(candidates, key=lambda row: row[1].latest_save if row[1] else -1, reverse=True)
        rows = ''.join(f"""<label class="account-option">
<input type="radio" name="account" value="{escape(account)}" {'required' if player else 'disabled'}>
<span><span class="account-name">{character_summary(t, player)}</span>
<span class="account-details">{escape(account)}</span></span></label>"""
                       for account, player in candidates)
        restart_hint = f'<p>{escape(t["restart_wow"])}</p>' if waiting_for_save else ''
        options = (f'<fieldset><legend>{escape(t["choose_account"])}</legend><p>{escape(t["choose_hint"])}</p>'
                   f'{restart_hint}{rows}</fieldset>')
    refresh = """
setInterval(() => {
  if (!submitting && !selected() && !approval.contains(document.activeElement)) location.reload();
}, 10000);
""" if waiting_for_save else ''
    disabled = ' disabled' if choosing else ''
    return f"""<form action="/approve" method="post" data-approving="{escape(t['approving'])}">
{options}
<input type="hidden" name="preview" value="{ticket}">
<input type="hidden" name="action" disabled>
<button class="primary" type="submit" name="action" value="code"{disabled}>{escape(t['get'])}</button>
</form>
<script nonce="{nonce}">
const approval = document.querySelector('form[action="/approve"]');
const buttons = [...approval.querySelectorAll('button[type="submit"]')];
const labels = buttons.map(button => button.textContent);
const action = approval.querySelector('input[name="action"]');
const selected = () => !approval.querySelector('fieldset') || approval.querySelector('input[name="account"]:checked:enabled');
let submitting = false;
const updateButtons = () => {{
  for (const button of buttons) button.disabled = submitting || !selected();
}};
approval.addEventListener('change', updateButtons);
approval.addEventListener('submit', event => {{
  if (submitting) {{
    event.preventDefault();
    return;
  }}
  const button = event.submitter || buttons[0];
  // A disabled submit button is omitted from the submitted form.
  action.value = button.value;
  action.disabled = false;
  submitting = true;
  button.textContent = approval.dataset.approving;
  updateButtons();
}});
window.addEventListener('pageshow', event => {{
  if (!event.persisted) return;
  submitting = false;
  action.disabled = true;
  buttons.forEach((button, index) => {{ button.textContent = labels[index]; }});
  updateButtons();
}});
updateButtons();
{refresh}
</script>"""


def needs_approval(data):
    return data.get('account_pending') or (data.get('mode') == 'cloud' and data.get('account') and
                                           not data.get('cloud_token'))


def has_linked_account(data, path):
    account, token = data.get('account'), data.get('cloud_token')
    if data.get('mode') != 'cloud' or not account or not isinstance(token, str) or len(token) < 32:
        return False
    scope, wow = data.get('cloud_scope'), data.get('wow_dir')
    return not scope or (isinstance(wow, str) and bool(wow) and
                         scope == account_scope(data, path.parent / Path(wow).expanduser(), account))


class ConnectExpired(ValueError):
    pass


class ConnectClaimed(ValueError):
    pass


@dataclass
class ConnectRequest:
    request_id: str = field(repr=False)
    handoff: str = field(repr=False)
    expires: float
    preview: tuple = None

    def cloud_fields(self):
        return {'request_id': self.request_id, 'handoff': self.handoff}


def connect_call(config, endpoint, token, fields):
    try:
        return cloud_request(config.origin, '/v1/connect/' + endpoint, 'POST', token,
                             body=fields, expected_status=200)
    except urllib.error.HTTPError as error:
        if error.code == 404:
            error.close()
            raise ConnectExpired from None
        if error.code == 409 and error.fp is not None:
            claimed = False
            with suppress(ValueError, AttributeError):
                claimed = json.loads(error.read(4096)).get('error') == 'connect_claimed'
            if claimed:
                error.close()
                raise ConnectClaimed from None
        raise


def connect_summary(config, token, request):
    summary = connect_call(config, 'request', token, request.cloud_fields())
    created, expires = (datetime.strptime(summary[key], '%Y-%m-%dT%H:%M:%S.%fZ')
                        .replace(tzinfo=timezone.utc).timestamp() for key in ('created_at', 'expires_at'))
    provider = summary['provider_name']
    if not isinstance(provider, str) or not 0 < len(provider) <= 100 or created >= expires:
        raise ValueError('Invalid connection summary.')
    # This computer's clock can be hours off. Cloud answers 404 once a request expires, so keep only the length here.
    return provider, time.time() + min(expires - created, SESSION_TTL)


def active_credentials(data, config):
    return data if config.account and not config.account_pending else {}


def empty_connect_credentials(path, data, origin):
    empty = data.get('cloud_connect_enrollment', {})
    if empty.get('origin') != origin or not empty.get('cloud_token'):
        empty = {'origin': origin}
        ensure_cloud_account(empty, origin)
        data['cloud_connect_enrollment'] = empty
        write_private_config(path, data)
    return empty


def connect_preview_token(path, data, config, candidates):
    active = active_credentials(data, config)
    if active.get('cloud_token'):
        return active['cloud_token']
    identities = data.get('cloud_identities', {})
    for account, _ in candidates:
        credentials = identities.get(account_scope(data, config.game, account), {})
        if credentials.get('cloud_token'):
            return credentials['cloud_token']
    return empty_connect_credentials(path, data, config.origin)['cloud_token']


def complete_connect(path, data, config, account, player, scope, request):
    active = active_credentials(data, config)
    same_account = bool(active) and account == config.account
    credentials = active if same_account else data.setdefault('cloud_identities', {}).setdefault(scope, {})
    if not credentials.get('cloud_token'):
        empty = empty_connect_credentials(path, data, config.origin)
        credentials.update(cloud_token=empty['cloud_token'], cloud_live_interval=empty['cloud_live_interval'])
        data.pop('cloud_connect_enrollment')
        write_private_config(path, data)
    token = credentials['cloud_token']
    provider, _ = connect_summary(config, token, request)
    approved = replace(config, account=account, account_pending=None, config_path=None, write_token=token,
                       cloud_live_interval=cloud_interval(credentials.get('cloud_live_interval')))

    def renew(expected, replacement):
        if replacement and valid_renewed_token(expected, replacement):
            credentials['cloud_token'] = replacement
            write_private_config(path, data)

    refresh(approved, player, attempts=3, manual=True, force_snapshot=True, renew_token=renew)
    retire_previous_account(path, data, scope)
    result = connect_call(config, 'approve', credentials['cloud_token'],
                          {**request.cloud_fields(), 'character_name': player.name, 'wow_account': account})
    receipt = result.get('receipt')
    if not isinstance(receipt, str) or not CONNECT_SECRET.fullmatch(receipt):
        raise ValueError('Invalid connection receipt.')
    finish = finish_origin(result, config)
    data.pop('cloud_switch_from', None)
    save_account_settings(path, data, config.game, account)
    return receipt, provider, finish


def finish_origin(result, config):
    """Where the browser started, which is the host it can reach. Cloud omits it when that host answered this request."""
    finish = result.get('finish_origin', cloud_route.answered(config.origin))
    if finish not in cloud_route.hosts(config.origin):
        raise ValueError('Invalid connection finish origin.')
    return finish


def retire_previous_account(path, data, scope):
    previous = data.get('cloud_switch_from')
    if previous and previous != scope and (old := data.get('cloud_identities', {}).get(previous, {})).get('cloud_token'):
        old_origin, _, _ = json.loads(previous)
        revoke_cloud_connections(cloud_origin({'cloud_origin': old_origin}), old['cloud_token'])
        old.pop('cloud_pairing', None)
        data.pop('cloud_switch_from', None)
        write_private_config(path, data)


def complete_approval(path, data, account, expected, *, browser_link):
    """Keep the companion pending through enrollment and the first upload."""
    choose_cloud_origin(path, data)
    config = load_config(path)
    player = dict(approval_candidates(config)).get(account)
    if not player or player.id != expected:
        raise ValueError('The displayed character changed.')
    if not config.account_pending:
        save_account_settings(path, data, config.game, account, 'save')
    scope = account_scope(data, config.game, account)
    identities = data.setdefault('cloud_identities', {})
    retire_previous_account(path, data, scope)
    credentials = identities.setdefault(scope, {})
    token, _ = ensure_cloud_account(credentials, config.origin)
    write_private_config(path, data)
    # The caller holds the settings lock. The running companion can renew the token once activated.
    approved = replace(config, account=account, name=None, realm=None, account_pending=None,
                       config_path=None, write_token=token,
                       cloud_live_interval=cloud_interval(credentials.get('cloud_live_interval')))
    refresh(approved, player, attempts=3, manual=True)
    link = request_browser_link(config.origin, token) if browser_link else None
    data.pop('cloud_switch_from', None)
    save_account_settings(path, data, config.game, account, reset_character=True)
    return link


def render(t, found, message, nonce, authorized, pending=False, candidates=(), ticket=None, *, csrf='',
           approving=False, status=None, step=None, expires=SESSION_TTL):
    title = t['title'] if authorized else 'ForeverLink'
    if not authorized:
        body = f'<p>{escape(t["public"])}</p>'
    elif approving:
        body = f'<p role="status">{escape(t["approving"])}</p>'
    elif step:
        title, body = step_title(t, step), render_step(t, step)
    elif pending and not ticket:
        body = ''
    elif pending:
        body = (f'<p>{escape(t["connect_intro"])}</p><p>{escape(t["code_intro"])}</p>'
                + render_account(t, candidates, ticket, nonce))
    elif found:
        until = time.strftime('%H:%M', time.localtime(time.time() + found['expires_in']))
        body = f"""<div class="code" id="code">{escape(found['code'])}</div>
<button class="primary" type="button" id="copy" data-done="{escape(t['copied'])}">{escape(t['copy'])}</button>
<p style="margin-top:16px">{escape(t['paste'])} {escape(t['left'](found['uses_left'], until))}</p>
<form method="post" action="/new"><input type="hidden" name="csrf" value="{csrf}"><button class="quiet" type="submit">{escape(t['new'])}</button></form>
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
        body = f"""<p>{escape(t['connect_intro'])}</p><p>{escape(t['code_intro'])}</p>
<form method="post" action="/code"><input type="hidden" name="csrf" value="{csrf}"><button class="primary" type="submit">{escape(t['get'])}</button></form>"""
    if status:
        body = f'<p class="approved" role="status">{escape(t[status])}</p>' + body
    alert = f'<p class="alert" role="alert">{escape(message)}</p>' if message else ''
    # Recheck a new installation for incoming account folders. Leave a visible account form in place.
    if approving:
        refresh = '<meta http-equiv="refresh" content="2">'
    elif authorized and pending and not ticket:
        refresh = step_refresh('/pair')
    elif found and not pending:
        refresh = '<meta http-equiv="refresh" content="60">'
    else:
        refresh = ''
    expiry = home_page.expiry_notice((t['public'], ''), nonce, expires) if authorized else ''
    if authorized and sys.platform == 'win32':
        expiry += f'<script nonce="{nonce}">{home_page.one_window(t["lang"] == "zh-CN")}</script>'
    return f"""<!doctype html>
<html lang="{t['lang']}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{refresh}
<title>{escape(title)}</title>{home_page.APP_ICON}
<style>{CSS}{CHINESE_CSS if t['lang'] == 'zh-CN' else ''}</style>
<main>
<h1{'' if authorized else ' class="plate"'}>{escape(title)}</h1>
{alert}
{body}
{f'<p style="margin-top:18px"><a href="/">{"返回主页" if t["lang"] == "zh-CN" else "Back to home"}</a></p>' if authorized else ''}
</main>
{expiry}
</html>"""


def failure_message(t, error):
    if isinstance(error, UnsafeLink):
        return t.get('unsafe_link', str(error)).format(section=error.section, reason=error.reason)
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


class LocalServer(ThreadingHTTPServer):
    """Pages for this computer only. HTTPServer would look up the name of 127.0.0.1 while binding,
    and a router that never answers held the window back for 22 seconds on a Mac."""
    daemon_threads = True
    request_queue_size = 64  # The browser asks for many icons at once. With the usual 5, some were refused and stayed blank.

    def server_bind(self):
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address

    def shutdown_request(self, request):
        # Closing a request that was refused before all of it was read resets the connection, and the browser can lose
        # the answer. End this side first and take what is still on its way.
        with suppress(OSError):
            request.shutdown(socket.SHUT_WR)
            request.settimeout(0.5)
            for _ in range(16):
                if not request.recv(4096):
                    break
        self.close_request(request)


class PairingServer(LocalServer):
    # Windows SO_REUSEADDR lets a second process bind the same port, so use an exclusive bind there instead.
    allow_reuse_address = os.name != 'nt'

    def __init__(self, config, port=PORT):
        self.config = Path(config)
        self.settings_lock = self.config.with_name(self.config.name + '.lock')
        self.secret = launch_secret(config)
        self.instance = secrets.token_urlsafe(24)
        self.private_lock = threading.Lock()
        self.sessions = {}
        self.connect_sessions = {}
        self.connect_count = 0
        self.launches = {}
        self.connected = {}
        super().__init__((HOST, port), Handler)
        self.port = self.server_address[1]
        self.hosts = {f'{HOST}:{self.port}', f'localhost:{self.port}'}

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
            self.sessions[session] = {'until': now + SESSION_TTL, 'limit': now + SESSION_LIMIT, 'flash': None, 'csrf': secrets.token_urlsafe(24)}
            return session

    def target(self):
        """The account of these settings. An open page belongs to it."""
        with suppress(OSError, ValueError, AttributeError, TypeError):
            config = load_config(self.config)
            if config.cloud and config.write_token:
                return cloud_target(config.origin, config.write_token)
        return ''

    def resume_note(self, key, session):
        """Signed times of a session, for the helper that runs after an update or a restart. It opens nothing new: only
        the browser with this session has it, it ends when the session would, and a session that ended stays ended."""
        now = time.monotonic()
        note = '.'.join([key, self.instance, *(str(int(time.time() + session[end] - now)) for end in ('until', 'limit'))])
        return note + '.' + proof(self.secret, 'resume', self.target(), note)

    def resume(self, value):
        note, _, digest = value.rpartition('.')
        if (not note.isascii() or not digest.isascii() or
                not hmac.compare_digest(digest, proof(self.secret, 'resume', self.target(), note))):
            return None
        key, instance, until, limit = note.split('.')
        wall, now = time.time(), time.monotonic()
        until, limit = min(int(until) - wall, SESSION_TTL), min(int(limit) - wall, SESSION_LIMIT)
        if instance == self.instance or until <= 0 or limit <= 0:
            return None
        with self.private_lock:
            return self.sessions.setdefault(key, {'until': now + until, 'limit': now + limit, 'flash': None,
                                                  'csrf': secrets.token_urlsafe(24), 'resumed': True})

    def begin_connect(self):
        with self.private_lock:
            now = time.monotonic()
            self.connect_sessions = {key: session for key, session in self.connect_sessions.items()
                                     if session['until'] > now}
            # This landing is public. Bound retained state even if the browser never follows up.
            if len(self.connect_sessions) >= 128:
                return None
            key = secrets.token_urlsafe(32)
            csrf = secrets.token_urlsafe(24)
            self.connect_sessions[key] = {'until': now + SESSION_TTL, 'csrf': csrf}
            name = CONNECT_COOKIES[self.connect_count % len(CONNECT_COOKIES)]
            self.connect_count += 1
            return name, key, csrf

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
        with suppress(BrokenPipeError, ConnectionResetError):
            self.end_headers()
            if self.command != 'HEAD':
                self.wfile.write(body)

    # A page reached under another host name (DNS rebinding) is refused, so no other site can read it.
    def trusted_host(self):
        return len(self.headers.get_all('Host', [])) == 1 and self.headers['Host'] in self.server.hosts

    def same_origin(self, *, required=False):
        origins = self.headers.get_all('Origin', [])
        return (not required and not origins) or origins == ['http://' + self.headers['Host']]

    def live_sessions(self, names, sessions):
        try:
            cookie = SimpleCookie(self.headers.get('Cookie', ''))
        except CookieError:
            return []
        found = [sessions.get(cookie[name].value) for name in names if name in cookie]
        return [session for session in found if session and session['until'] > time.monotonic()]

    def session(self):
        found = next(iter(self.live_sessions([COOKIE], self.server.sessions)), None)
        if found:
            return found
        with suppress(CookieError, KeyError):
            cookie = SimpleCookie(self.headers.get('Cookie', ''))
            key, note = cookie[COOKIE].value, cookie[RESUME_COOKIE].value
            if note.startswith(key + '.') and key not in self.server.sessions:
                return self.server.resume(note)

    def connect_sessions(self):
        return self.live_sessions(CONNECT_COOKIES, self.server.connect_sessions)

    def review(self, view):
        """The session and request of one connect page. The browser must hold that page's own cookie."""
        for session in self.connect_sessions():
            if (review := session.get('review')) and hmac.compare_digest(review[0], view):
                return session, review[1]
        return None, None

    def choose_language(self, session=None):
        """The player's saved choice, then Chinese if the game or the computer uses it."""
        self.lang = saved_language(self.server.config) or (session or {}).get('lang') or (
            'zh' if client_is_chinese(self.server.config) else language(self.headers.get('Accept-Language')))
        return self.lang

    def expired(self, status=403, lang=None):
        lang = lang or language(self.headers.get('Accept-Language'))
        body = render(TEXT[lang], None, None, '', False).encode()
        return self.send(status, body, {'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'self'; frame-ancestors 'none'; base-uri 'none'"})

    def home(self, session):
        if self.command != 'GET':
            return self.send(204)
        if self.path == '/?refresh':
            session['csrf'] = secrets.token_urlsafe(24)
            session.pop('home', None)
            return self.send(303, headers={'Location': '/'})
        if session.get('home', {}).get('target'):
            try:
                current = load_config(self.server.config)
                if (not current.cloud or not current.write_token or
                        cloud_target(current.origin, current.write_token) != session['home']['target']):
                    return self.expired()
            except (OSError, ValueError, AttributeError, TypeError):
                return self.expired()
        # The browser's own refresh button looks again too. Only a redirect or a change of language reuses the last look.
        if 'home' not in session or (not session['home'].get('deleted') and
                                     time.monotonic() - session.get('looked', 0) > 5):
            session['home'] = home_page.collect(self.server.config)
            session['looked'] = time.monotonic()
        facts = session['home']
        remaining = session['until'] - time.monotonic()
        if remaining <= 0:
            return self.expired()
        nonce = secrets.token_urlsafe(16)
        page = home_page.render(facts, self.choose_language(session) == 'zh', nonce, session['csrf'],
                                remaining, session.pop('home_error', False))
        session.pop('resumed', None)  # This page has the keys of the helper that runs now.
        session['links'] = home_page.links(page) if facts.get('os') == 'Windows' else set()
        self.send(200, page.encode(), {'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': f"default-src 'none'; style-src 'nonce-{nonce}'; script-src 'nonce-{nonce}'; "
                                       "img-src 'self' data:; font-src 'self' data:; connect-src 'self'; "
                                       "form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
            'Cross-Origin-Resource-Policy': 'same-origin'})

    def home_action(self, session, fields):
        facts = session.get('home', {})
        summary = facts.get('summary', {})
        update = self.path == '/update'
        home_page.LAST.clear()  # It can show access that this action removes.
        if not facts.get('target') or (not update and fields.get('confirm') != ['yes']):
            return self.send(403)
        if update and not home_page.newer(summary.get('latest_helper'), facts.get('helper')):
            return self.send(403)
        if self.path == '/remove-reader':
            choice = fields.get('reader', [])
            readers = summary.get('readers') or []
            if len(choice) != 1 or choice[0] not in map(str, range(len(readers))):
                return self.send(403)
            reader = readers[int(choice[0])]
        with self.server.private_lock:
            if fields.get('csrf') != [session['csrf']]:
                return self.send(403)
            session['csrf'] = secrets.token_urlsafe(24)
        try:
            with file_lock(self.server.settings_lock, wait=False) as acquired:
                if not acquired:
                    raise ValueError()
                config = load_config(self.server.config)
                if (not config.cloud or not config.write_token or
                        cloud_target(config.origin, config.write_token) != facts['target']):
                    return self.send(403)
                if update:
                    facts['download'] = not home_page.updater_action(start=True)
                    facts['started'] = not facts['download']
                    return self.send(303, headers={'Location': '/'})
                if self.path == '/delete-account':
                    data = read_json(self.server.config)
                    if data.get('cloud_rotation_id'):
                        raise ValueError()
                    delete_account(self.server.config, data, config.origin, config.write_token)
                elif self.path == '/remove-reader':
                    remove_reader(facts['summary_origin'], reader.get('remove'))
                else:
                    revoke_cloud_connections(config.origin, config.write_token)
            with self.server.private_lock:
                deadline = session['until']
                for active in self.server.sessions.values():
                    cached = active.get('home', {})
                    if cached.get('target') != facts['target']:
                        continue
                    if self.path == '/delete-account':
                        active.clear()
                        active.update(until=0)
                    elif self.path == '/remove-reader':
                        # Other sessions can have a different ordering or a newer grant.
                        if active is session:
                            summary['readers'] = [r for r in readers if r is not reader]
                            summary.pop('linked_computers', None)
                        else:
                            active.pop('home', None)
                        active['csrf'] = secrets.token_urlsafe(24)
                    elif cached.get('summary'):
                        cached['summary'].update(apps=[], readers=[], linked_computers=0)
                    else:
                        cached['disconnected'] = True
                if self.path == '/delete-account':
                    session.update(until=min(deadline, time.monotonic() + 60), csrf=secrets.token_urlsafe(24),
                                   lang=self.lang, home={'deleted': True})
        except (*UPLOAD_ERRORS, OSError, ValueError, TypeError, AttributeError, subprocess.SubprocessError) as error:
            if isinstance(error, urllib.error.HTTPError):
                error.close()
            session['home_error'] = self.path
        return self.send(303, headers={'Location': '/'})

    def do_GET(self):
        if not self.trusted_host():
            return self.send(403)
        connect_route = self.path.split('?', 1)[0]
        # Older helpers can still render their public pairing page at this root URL.
        if self.path in ('/?connect', '/connect'):
            return self.connect_landing()
        if connect_route == '/connect':
            return self.send(400)
        if self.path == '/ping':
            challenge = self.headers.get('X-ForeverLink-Challenge', '')
            request_proof = self.headers.get('X-ForeverLink-Client', '')
            headers = {}
            authorized = (NONCE.fullmatch(challenge) and request_proof.isascii() and
                          hmac.compare_digest(request_proof, proof(self.server.secret, 'client', '', challenge)))
            if authorized and (answer := self.server.challenge(challenge)):
                headers = {'X-ForeverLink-Instance': self.server.instance, 'X-ForeverLink-Proof': answer}
            return self.send(204, headers=headers)
        site, ticketed = self.headers.get('Sec-Fetch-Site', 'none'), self.path.startswith('/?ticket=') and self.command == 'GET'
        # The setup window comes from another port, which is same-site. It holds a ticket that works once.
        if not self.same_origin() or site not in ('none', 'same-origin') and not (ticketed and site == 'same-site'):
            return self.send(403)
        font = {'/kai.ttf': ('gkai00mp.ttf', 'font/ttf'), '/cinzel.woff2': ('cinzel.woff2', 'font/woff2')}.get(self.path)
        picture = re.fullmatch(r'/icons/([a-z]+(?:-[a-z]+)*\.webp)', self.path)
        if font or picture:
            if font:
                file, mime = home_page.ROOT / 'site/assets' / font[0], font[1]
            else:
                file, mime = home_page.ROOT / 'companion/icons' / picture[1], 'image/webp'
            try:
                return self.send(200, file.read_bytes(), {'Content-Type': mime, 'Cache-Control': 'private, max-age=86400'})
            except OSError:
                return self.send(404)
        if connect_route == '/connect/review':
            return self.connect_get() if CONNECT_REVIEW.fullmatch(self.path) else self.send(400)
        if ticketed:
            session = self.server.redeem(self.path.removeprefix('/?ticket='))
            if not session:
                return self.send(403)
            headers = {'Referrer-Policy': 'no-referrer',
                       'Set-Cookie': f'{COOKIE}={session}; HttpOnly; SameSite=Strict; Path=/; Max-Age={SESSION_LIMIT}'}
            if site == 'same-site':  # A redirect would stay same-site and be refused, so the page moves on by itself.
                return self.send(200, b'<!doctype html><meta http-equiv="refresh" content="0;url=/">',
                                 {**headers, 'Content-Type': 'text/html; charset=utf-8'})
            return self.send(303, headers={'Location': '/', **headers})
        chosen = PAGE_LANGUAGE.fullmatch(self.path)
        if not chosen and self.path not in ('/', '/?refresh', '/pair', APPROVAL_STATUS) and not re.fullmatch(r'/\?m=[\w-]{12}', self.path):
            return self.send(404)
        session = self.session()
        if not session or (session.get('home', {}).get('deleted') and self.path != '/'):
            return self.expired(200, chosen[1] if chosen else None)
        if chosen:
            session['lang'] = chosen[1]
            save_language(self.server.config, chosen[1])
            return self.send(303, headers={'Location': '/'})
        if self.path in ('/', '/?refresh'):
            return self.home(session)
        t = TEXT[self.choose_language(session)]
        flash = session.get('flash')
        message, found = None, None
        if flash and flash[0] == self.path.partition('?m=')[2]:
            session['flash'] = None
            message, found = flash[1]
        nonce = secrets.token_urlsafe(16)
        pending, candidates, ticket = False, [], None
        recovering = self.path == APPROVAL_STATUS
        approving, status, step = False, None, None
        try:
            if recovering:
                with file_lock(self.server.settings_lock, wait=False) as acquired:
                    approving = not acquired
                    settings = (read_json(self.server.config) or {}) if acquired else {}
            else:
                settings = read_json(self.server.config) or {}
            if self.command == 'GET':
                session.pop('preview', None)
                pending = bool(needs_approval(settings))
                if not pending and has_linked_account(settings, self.server.config):
                    status = 'approved' if recovering else 'cloud_linked'
                if pending:
                    config = load_config(self.server.config)
                    candidates = list(approval_candidates(config))
                    eligible = {account: player.id for account, player in candidates if player}
                    if eligible:
                        ticket = secrets.token_urlsafe(16)
                        session['preview'] = (ticket, eligible)
                    else:
                        step = missing_step(config.game) or 'save'
        except GameNotFound:
            step = 'game'
        except (OSError, ValueError):
            if pending:
                message = t['choose_failed']
        if not recovering and not pending and found is None and message is None:
            try:
                found = pairing(self.server.config, mint=False)
            except (*UPLOAD_ERRORS, OSError, ValueError, TypeError) as error:
                message = failure_message(t, error)
                if isinstance(error, urllib.error.HTTPError):
                    error.close()
        remaining = session['until'] - time.monotonic()
        if remaining <= 0:
            return self.expired()
        page = render(t, found, message, nonce, True, pending, candidates, ticket, csrf=session['csrf'], expires=remaining,
                      approving=approving, status=status, step=step).encode()
        self.send(200, page, {'Content-Type': 'text/html; charset=utf-8',
                              'Content-Security-Policy': f"default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'self'; script-src 'nonce-{nonce}'; "
                                                         "form-action 'self'; frame-ancestors 'none'; base-uri 'none'"})

    do_HEAD = do_GET

    def do_POST(self):
        # Only this page's own buttons may ask for a code: same host, same origin and, where sent, same site.
        if not self.trusted_host() or not self.same_origin(required=True) or \
                self.headers.get('Sec-Fetch-Site', 'same-origin') != 'same-origin':
            return self.send(403)
        if self.path.split('?', 1)[0] in ('/connect/start', '/connect/review'):
            if self.path == '/connect/start':
                return self.connect_start()
            if not CONNECT_REVIEW.fullmatch(self.path):
                return self.send(400)
            return self.connect_post()
        session = self.session()
        if not session or session.get('home', {}).get('deleted'):
            return self.expired()
        if self.path == '/alive':
            with self.server.private_lock:
                now = time.monotonic()
                if session['until'] > now:  # Never bring an ended session back.
                    session['until'] = max(session['until'], min(now + SESSION_TTL, session['limit']))
                left = max(0, int(session['until'] - now))
                key = next((key for key, value in self.server.sessions.items() if value is session), None)
            headers = {'Content-Type': 'application/json'}
            # A page of another account must not come back after a restart either.
            if key and session.get('home', {}).get('target', '') in ('', None, self.server.target()):
                note = self.server.resume_note(key, session)
                headers['Set-Cookie'] = f'{RESUME_COOKIE}={note}; HttpOnly; SameSite=Strict; Path=/; Max-Age={SESSION_TTL}'
            return self.send(200, json.dumps({'left': left, 'now': home_page.moment(self.server.config),
                                              'resumed': session.get('resumed', False)}).encode(), headers)
        if self.path not in ('/code', '/new', '/link', '/approve', '/disconnect', '/remove-reader', '/delete-account', '/update',
                             '/uninstall', '/open'):
            return self.send(404)
        t = TEXT[self.choose_language(session)]
        if self.path == '/approve':
            return self.approve(session, t)
        try:
            fields = self.approval_form()
        except (ValueError, UnicodeError):
            return self.send(403)
        if fields.get('csrf') != [session['csrf']]:
            return self.send(403)
        if self.path == '/open':
            url = fields.get('url', [])
            if len(url) != 1 or url[0] not in session.get('links', ()):
                return self.send(403)
            return self.send(204 if webbrowser.open(url[0]) else 502)
        if self.path == '/uninstall':
            if home_page.uninstaller() != 'app':
                return self.send(403)
            try:  # Opens the removal window. Nothing is removed until the player confirms there.
                processes.run(['/usr/bin/open', '-n', str(launch_agent.mac_app()), '--args', '--remove'], check=True,
                              capture_output=True, timeout=15, env=processes.fresh_env())
            except (OSError, subprocess.SubprocessError):
                session['home_error'] = self.path
            return self.send(303, headers={'Location': '/'})
        if self.path in ('/disconnect', '/delete-account', '/remove-reader', '/update'):
            return self.home_action(session, fields)
        if self.path == '/link':
            try:
                return self.send(303, headers={'Location': link_browser(self.server.config)})
            except (*UPLOAD_ERRORS, OSError, ValueError, TypeError) as error:
                result = (failure_message(t, error), None)
                if isinstance(error, urllib.error.HTTPError):
                    error.close()
                return self.flash(session, result)
        return self.show_pairing_code(session, t, fresh=self.path == '/new')

    def show_pairing_code(self, session, t, *, fresh=False):
        try:
            result = (None, pairing(self.server.config, fresh=fresh))
        except (*UPLOAD_ERRORS, OSError, ValueError, TypeError) as error:
            result = (failure_message(t, error), None)
            if isinstance(error, urllib.error.HTTPError):
                error.close()
            print(f'Pairing code request failed ({type(error).__name__})',
                  file=sys.stderr)
        return self.flash(session, result)

    def connect_page(self, status, t, title, body, nonce=None, *, cloud='', cookie=None, script_hash=None, head=''):
        script = f"'nonce-{nonce}'" if nonce else "'none'"
        if script_hash:
            script = f"'sha256-{script_hash}'"
        connect_src = "connect-src 'self'; " if cookie else ''
        return self.send(status, render_connect(t, title, body, head).encode(), {
            'Content-Type': 'text/html; charset=utf-8',
            'Referrer-Policy': 'origin' if cloud else 'same-origin',
            'Content-Security-Policy': f"default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'self'; script-src {script}; "
                                       f"{connect_src}form-action 'self' {cloud}; frame-ancestors 'none'; base-uri 'none'",
            **({'Set-Cookie': cookie} if cookie else {}),
        })

    def connect_message(self, status, message, *, retry=False, restart=False, head=''):
        t, copy = TEXT[self.lang], CONNECT_TEXT[self.lang]
        body = f'<p role="status">{escape(message)}</p>'
        if restart:
            body += f'<p>{escape(copy["restart"])}</p>'
        else:
            again = (f'<a class="quiet" href="{escape(self.path)}">{escape(copy["retry"])}</a>' if retry else '')
            body += f'<div class="connect-actions">{again}<a class="quiet" href="/">{escape(copy["cancel"])}</a></div>'
        return self.connect_page(status, t, copy['title'], body, head=head)

    def connect_step(self, status, t, copy, step, path):
        body = (render_step(t, step) + f'<div class="connect-actions"><a class="quiet" href="/">{escape(copy["cancel"])}</a></div>')
        return self.connect_page(status, t, step_title(t, step), body, head=step_refresh(path))

    def connect_error(self, error, t, copy):
        if isinstance(error, ConnectExpired):
            return self.connect_message(404, copy['expired'], restart=True)
        if isinstance(error, ConnectClaimed):
            return self.connect_message(409, copy['claimed'])
        if isinstance(error, NoCharacterSave):
            return self.connect_step(409, t, copy, 'save', self.path)
        if isinstance(error, GameNotFound):
            return self.connect_step(409, t, copy, 'game', self.path)
        message = failure_message(t, error)
        if isinstance(error, urllib.error.HTTPError):
            error.close()
        return self.connect_message(502, message, retry=True)

    def connect_landing(self):
        if self.command == 'HEAD':
            return self.send(200)
        if self.headers.get('Sec-Fetch-Dest', 'document') != 'document':
            return self.send(403)
        lang = self.choose_language()
        t, copy = TEXT[lang], CONNECT_TEXT[lang]
        landing = self.server.begin_connect()
        if not landing:
            return self.connect_message(503, t['failed'], restart=True)
        name, key, csrf = landing
        cookie = f'{name}={key}; HttpOnly; SameSite=Strict; Path=/connect; Max-Age={SESSION_TTL}'
        nonce = secrets.token_urlsafe(16)
        return self.connect_page(200, t, copy['title'], render_connect_landing(t, copy, nonce, csrf), nonce, cookie=cookie)

    def connect_start(self):
        sessions = self.connect_sessions()
        if not sessions:
            return self.send(403)
        try:
            fields = self.approval_form()
            request_id, = fields['request']
            handoff, = fields['handoff']
            csrf, = fields['csrf']
            if len(fields) != 3 or not CONNECT_REQUEST.fullmatch(request_id) or not CONNECT_SECRET.fullmatch(handoff):
                return self.send(400)
        except (ValueError, KeyError):
            return self.send(400)
        session = next((item for item in sessions if NONCE.fullmatch(csrf) and
                        hmac.compare_digest(csrf, item['csrf'])), None)
        if not session:
            return self.send(403)
        with self.server.private_lock:
            if session['until'] <= time.monotonic():
                return self.send(403)
            review = session.get('review')
            if review:
                view, request = review
                # A retry can reopen the same review, but this landing cannot be rebound.
                if request.request_id != request_id or request.handoff != handoff:
                    return self.send(403)
            else:
                view = secrets.token_urlsafe(24)
                session['review'] = (view, ConnectRequest(request_id, handoff, time.time() + SESSION_TTL))
        return self.send(201, headers={'Location': '/connect/review?view=' + view})

    def connect_get(self):
        if self.command == 'HEAD':
            return self.send(200)
        session, request = self.review(CONNECT_REVIEW.fullmatch(self.path)[1])
        lang = self.choose_language(session)
        t, copy = TEXT[lang], CONNECT_TEXT[lang]
        nonce = secrets.token_urlsafe(16)
        if not request:
            return self.connect_message(403, copy['unavailable'], restart=True)
        try:
            with file_lock(self.server.settings_lock, wait=False) as acquired:
                if not acquired:
                    # A page that waits for a save must keep checking after another page finishes.
                    return self.connect_message(409, t['approving'], retry=True, head=step_refresh(self.path))
                if request.expires <= time.time():
                    raise ConnectExpired
                if self.server.connected.get(request.request_id, 0) > time.time():
                    return self.connect_message(409, copy['completed'])
                data = read_json(self.server.config) or {}
                if data.get('mode') != 'cloud':
                    return self.connect_message(409, t['setup'])
                config = load_config(self.server.config)
                candidates = list(approval_candidates(config, all_accounts=True))
                if not any(player for _, player in candidates):
                    # Nothing to approve yet, so leave Cloud alone while this page keeps checking.
                    return self.connect_step(200, t, copy, missing_step(config.game) or 'save', self.path)
                choose_cloud_origin(self.server.config, data)
                config = load_config(self.server.config)
                token = connect_preview_token(self.server.config, data, config, candidates)
                provider, expires = connect_summary(config, token, request)
                if (config.region or client_region(config.game)) == 'CN':
                    copy = {**copy, 'sync': copy['no_group']}
                request.expires = min(request.expires, expires)
                tickets = {account: secrets.token_urlsafe(24) for account, player in candidates if player}
                request.preview = (len(candidates), {
                    tickets[account]: (account, player.id, account_scope(data, config.game, account))
                    for account, player in candidates if player
                })
            title = copy['desktop_app_title'] if provider == DESKTOP_PROVIDER else copy['provider'].format(provider=provider)
            return self.connect_page(200, t, title,
                                     render_connect_form(t, copy, candidates, tickets, self.path, nonce), nonce)
        except (*UPLOAD_ERRORS, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
            return self.connect_error(error, t, copy)

    def connect_post(self):
        session, request = self.review(CONNECT_REVIEW.fullmatch(self.path)[1])
        lang = self.choose_language(session)
        t, copy = TEXT[lang], CONNECT_TEXT[lang]
        if not request:
            return self.connect_message(403, copy['unavailable'], restart=True)
        try:
            fields = self.approval_form()
        except ValueError:
            return self.send(400)
        ticket = fields.get('preview', [])
        if len(ticket) != 1 or not NONCE.fullmatch(ticket[0]) or len(fields) != 1:
            return self.send(400)
        try:
            # Another open page holds this lock while it loads.
            with file_lock(self.server.settings_lock, timeout=2) as acquired:
                if not acquired:
                    return self.connect_message(409, t['approving'], retry=True)
                now = time.time()
                self.server.connected = {key: until for key, until in self.server.connected.items() if until > now}
                if request.request_id in self.server.connected:
                    return self.connect_message(409, copy['completed'])
                folder_count, tickets = request.preview or (0, {})
                choice = tickets.get(ticket[0])
                if session['until'] <= time.monotonic():
                    return self.connect_message(403, copy['unavailable'], restart=True)
                if request.expires <= now:
                    raise ConnectExpired
                if not choice:
                    return self.connect_message(403, copy['unavailable'], restart=True)
                # All choices from this form are consumed together under the same lock as legacy approval.
                request.preview = None
                account, character, scope = choice
                data = read_json(self.server.config) or {}
                config = load_config(self.server.config)
                if not config.cloud or account_scope(data, config.game, account) != scope:
                    return self.connect_message(409, copy['changed'], retry=True)
                candidates = dict(approval_candidates(config, all_accounts=True))
                if folder_count == 1 and len(candidates) > 1:
                    return self.connect_message(409, copy['changed'], retry=True)
                player = candidates.get(account)
                if not player:
                    raise NoCharacterSave
                if player.id != character:
                    return self.connect_message(409, copy['changed'], retry=True)
                receipt, provider, finish = complete_connect(
                    self.server.config, data, config, account, player, scope, request)
                self.server.connected[request.request_id] = request.expires
                request.handoff = ''
        except (*UPLOAD_ERRORS, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
            return self.connect_error(error, t, copy)
        label = copy['desktop_app'] if provider == DESKTOP_PROVIDER else provider
        return self.connect_page(200, t, copy['returning'].format(provider=label), f"""<form id="connect-finish" method="post" target="_top"
action="{escape(finish)}/connect/finish">
<input type="hidden" name="request" value="{request.request_id}">
<input type="hidden" name="receipt" value="{receipt}">
<noscript><button class="primary" type="submit">{escape(copy['continue'])}</button></noscript>
</form>
<script>{CONNECT_FINISH_SCRIPT}</script>""", cloud=finish, script_hash=CONNECT_FINISH_HASH)

    def approve(self, session, t):
        try:
            fields = self.approval_form()
            action = None
            with file_lock(self.server.settings_lock, wait=False) as acquired:
                if acquired:
                    data = read_json(self.server.config) or {}
                    if needs_approval(data):
                        ticket, account, action = (fields[key] for key in ('preview', 'account', 'action'))
                        preview = session.pop('preview', None)
                        if (not preview or ticket != [preview[0]] or len(account) != 1 or
                                account[0] not in preview[1] or action not in (['code'], ['open'], ['copy'])):
                            raise ValueError('The approval preview has changed.')
                        link = complete_approval(self.server.config, data, account[0], preview[1][account[0]],
                                                 browser_link=action != ['code'])
        except (*UPLOAD_ERRORS, OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
            message = t['choose_failed'] if isinstance(error, (ValueError, KeyError)) else failure_message(t, error)
            if isinstance(error, urllib.error.HTTPError):
                error.close()
            return self.flash(session, (message, None))
        if action is None:
            return self.send(303, headers={'Location': APPROVAL_STATUS})
        session.pop('home', None)
        if action == ['code']:
            return self.show_pairing_code(session, t)
        return self.send(303, headers={'Location': link, 'Referrer-Policy': 'no-referrer'})

    def flash(self, session, result):
        key = secrets.token_urlsafe(9)
        session['flash'] = (key, result)
        return self.send(303, headers={'Location': '/?m=' + key})

    def approval_form(self):
        length = self.headers.get('Content-Length', '')
        if not re.fullmatch(r'[0-9]{1,4}', length) or not 0 < int(length) <= 4096:
            raise ValueError('Invalid account form.')
        return parse_qs(self.rfile.read(int(length)).decode('ascii'), max_num_fields=3, errors='strict')


def serve_in_background(config, port=PORT, *, retry=60):
    """Serve the page from the running companion. If the port is busy, keep trying, so the page returns later."""
    def loop():
        warned = False
        while True:
            try:
                server = PairingServer(config, port)
            except (OSError, subprocess.SubprocessError) as error:
                if not warned:
                    print(f'ForeverLink Pairing page is waiting for port {port} ({type(error).__name__})', file=sys.stderr)
                    warned = True
                time.sleep(retry)
                continue
            def versions():
                while True:
                    time.sleep(60)
                    home_page.check_versions(config)
                    time.sleep(86400 - 60)

            threading.Thread(target=versions, daemon=True, name='release-versions').start()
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


def mac_port_in_use(port):
    # Match the pairing server's bind options so a recently closed socket is reusable.
    with socket.socket() as probe:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            probe.bind((HOST, port))
        except OSError as error:
            return error.errno == errno.EADDRINUSE
    return False


def report_port_busy(port, report_errors):
    if report_errors:
        lang = mac_language(language(locale.getlocale()[0]))
        print(TEXT[lang]['port_busy'].format(port=port), file=sys.stderr)
    return PORT_BUSY


def edge():
    """Every supported Windows has Edge, which can show one page as a window of its own."""
    import winreg
    for root in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        try:
            path = winreg.QueryValue(root, r'SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe').strip('"')
        except OSError:
            continue
        if os.path.isabs(path) and os.path.isfile(path):
            return path
    return None


def open_window(url, size=None):
    """Show a local page in a window of its own on Windows, or in the browser."""
    if sys.platform == 'win32' and (program := edge()):
        size = size or '%d,%d' % home_page.window_size(*processes.work_area())
        try:
            processes.launch_window([program, '--app=' + url, '--window-size=' + size], stdin=subprocess.DEVNULL)
            return True
        except OSError:
            pass
    return webbrowser.open(url)


def open_page(config, port=PORT, *, linger=1800, wait=0, serve=True, report_errors=True, destination=None):
    """Open the setup destination once Pairing is reachable, defaulting to the local page."""
    deadline = time.monotonic() + wait
    while True:
        if url := launch_url(config, port):
            return 0 if (webbrowser.open(destination) if destination else open_window(url)) else 1
        if time.monotonic() >= deadline:
            break
        time.sleep(1)
    if not serve:
        if sys.platform == 'darwin' and mac_port_in_use(port):
            return report_port_busy(port, report_errors)
        if report_errors:
            print('ForeverLink is not running yet. It starts when you sign in to this computer.', file=sys.stderr)
        return 1
    try:
        server = PairingServer(config, port)
    except OSError as error:
        if sys.platform == 'darwin' and error.errno == errno.EADDRINUSE:
            return report_port_busy(port, report_errors)
        if report_errors:
            print(f'Could not start ForeverLink Pairing on port {port}.', file=sys.stderr)
        return 1
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        url = launch_url(config, server.port)
        if not url or not (webbrowser.open(destination) if destination else open_window(url)):
            return 1
        print('ForeverLink is open. Leave this window open while using the page.')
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
        'darwin': 'ForeverLink.app',
        'win32': 'ForeverLink.lnk',
    }.get(platform, 'foreverlink-pairing.desktop')


def launcher_args(config, executable=None):
    if executable:
        return [str(executable), '--companion', '--config', str(config), '--pair-page']
    return [sys.executable, str(Path(__file__).with_name('companion.py')),
            '--config', str(config), '--pair-page']


@contextmanager
def shell_link():
    """Windows' own shortcut object, as (link, file). Each is called by position in its documented interface."""
    import ctypes
    import uuid

    ole = ctypes.OleDLL('ole32')

    def guid(text):
        return ctypes.create_string_buffer(uuid.UUID(text).bytes_le, 16)

    def method(pointer, index, *types):
        table = ctypes.cast(pointer, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
        function = ctypes.WINFUNCTYPE(ctypes.HRESULT, ctypes.c_void_p, *types)(table[index])
        return lambda *args: function(pointer, *args)

    def release(pointer):
        table = ctypes.cast(pointer, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
        ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(table[2])(pointer)

    try:
        ole.CoInitializeEx(None, 2)  # COINIT_APARTMENTTHREADED, which the shell expects.
        started = True
    except OSError as error:
        if error.winerror & 0xffffffff != 0x80010106:  # RPC_E_CHANGED_MODE: this thread already uses COM.
            raise
        started = False
    link, file = ctypes.c_void_p(), ctypes.c_void_p()
    try:
        ole.CoCreateInstance(guid('00021401-0000-0000-C000-000000000046'), None, 1,  # CLSID_ShellLink, in this process
                             guid('000214F9-0000-0000-C000-000000000046'), ctypes.byref(link))  # IShellLinkW
        method(link, 0, ctypes.c_void_p, ctypes.c_void_p)(guid('0000010B-0000-0000-C000-000000000046'),  # IPersistFile
                                                          ctypes.byref(file))
        yield partial(method, link), partial(method, file)
    finally:
        for pointer in (file, link):
            if pointer:
                release(pointer)
        if started:
            ctypes.WinDLL('ole32').CoUninitialize()


def windows_shortcut(path, args):
    import ctypes
    import tempfile

    with tempfile.TemporaryDirectory(dir=path.parent) as staging, shell_link() as (link, file):
        temp = Path(staging) / path.name
        link(20, ctypes.c_wchar_p)(args[0])  # SetPath
        link(11, ctypes.c_wchar_p)(subprocess.list2cmdline(args[1:]))  # SetArguments
        file(6, ctypes.c_wchar_p, ctypes.c_int)(str(temp), True)  # Save
        temp.replace(path)


def read_windows_shortcut(path):
    """The program and arguments of a shortcut, without looking for a program that moved."""
    import ctypes

    with shell_link() as (link, file):
        file(5, ctypes.c_wchar_p, ctypes.c_uint32)(str(path), 0)  # Load, to read only
        program, arguments = ctypes.create_unicode_buffer(32768), ctypes.create_unicode_buffer(32768)
        link(3, ctypes.c_wchar_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32)(program, len(program), None, 4)  # GetPath, SLGP_RAWPATH
        link(10, ctypes.c_wchar_p, ctypes.c_int)(arguments, len(arguments))  # GetArguments
    return program.value, arguments.value


def windows_shortcut_matches(path, args):
    try:
        program, arguments = read_windows_shortcut(path)
    except OSError:
        return False
    # Windows saves the long form of a short name such as RUNNER~1.
    same = os.path.normcase(os.path.realpath(program)) == os.path.normcase(os.path.realpath(args[0]))
    return same and arguments == subprocess.list2cmdline(args[1:])


def create_shortcut(config, platform=sys.platform, folder=None, *, executable=None, previous_config=None, repair=False):
    """repair: the program was missing before this setup, so whatever took it can have taken its icon too."""
    folder = Path(folder) if folder else desktop_folder(platform)
    if not folder.is_dir():
        return None
    config = Path(config).expanduser().resolve()
    launch_secret(config)
    receipt = config.with_name('pair-shortcut.sha256')
    target = folder / shortcut(platform)
    old = folder / ('ForeverLink Pairing.lnk' if platform == 'win32' else 'ForeverLink Pairing.command')

    def digest_at(path):
        if not path.is_symlink() and path.is_file() and path.stat().st_size == 64:
            return path.read_bytes().decode('ascii', errors='ignore')
        return None

    previous = digest_at(receipt)
    legacy = digest_at(Path(previous_config).with_name(receipt.name)) if previous_config else None

    def owned(path):
        return (not path.is_symlink() and path.is_file() and
                hashlib.sha256(path.read_bytes()).hexdigest() in (previous, legacy))

    args = launcher_args(config, executable)
    if platform == 'win32':
        if (target.exists() or target.is_symlink()) and not owned(target):
            return None
        if executable and previous and not repair and not target.exists() and not old.exists() and not old.is_symlink():
            # The player removed or renamed a receipted shortcut, and its program stayed.
            return True
        if target.exists() and not old.exists() and windows_shortcut_matches(target, args):
            return target
        windows_shortcut(target, args)
        digest = hashlib.sha256(target.read_bytes()).hexdigest()
    elif platform == 'darwin':
        # The signed distribution gets a Finder link. Source and legacy standalone installs
        # need a Finder launcher of their own, so opening the shortcut never opens a shell window.
        if target.is_dir() and not target.is_symlink():
            remove_legacy_shortcut(folder, platform, receipts=(previous, legacy))
        if executable and Path(executable).suffix == '.app':
            if (target.is_symlink() and target.readlink() != Path(executable) and target.readlink() in launch_agent.mac_apps()
                    and receipt.is_file() and not receipt.is_symlink() and receipt.read_bytes() == b'app'):
                target.unlink()  # The app moved between its two places.
            if not target.is_symlink() and not target.exists():
                target.symlink_to(executable, target_is_directory=True)
            elif not target.is_symlink() or target.readlink() != Path(executable):
                return None
            digest = 'app'
        else:
            import tempfile
            app_link = (target.is_symlink() and receipt.is_file() and not receipt.is_symlink()
                        and receipt.read_bytes() == b'app' and target.readlink() in launch_agent.mac_apps())
            if not app_link and (target.exists() or target.is_symlink()):
                return None
            launcher = ('#!/bin/sh\nexec ' + shlex.join(args) + '\n').encode()
            info = plistlib.dumps({'CFBundleName': 'ForeverLink', 'CFBundleExecutable': 'ForeverLink',
                                   'CFBundleIdentifier': 'com.wowforeverlink.launcher', 'CFBundlePackageType': 'APPL'})
            with tempfile.TemporaryDirectory(dir=folder) as directory:
                staged = Path(directory) / target.name
                program = staged / 'Contents/MacOS/ForeverLink'
                program.parent.mkdir(parents=True)
                program.write_bytes(launcher)
                program.chmod(0o700)
                (staged / 'Contents/Info.plist').write_bytes(info)
                if app_link:
                    target.rename(Path(directory) / 'previous')
                try:
                    staged.rename(target)
                except OSError:
                    if app_link:
                        (Path(directory) / 'previous').rename(target)
                    raise
            digest = hashlib.sha256(info + launcher).hexdigest()
    else:
        # Desktop Entry Exec uses double quotes and its own escaping, independent of a shell.
        quoted = ' '.join('"' + re.sub(r'([\"`$\\])', r'\\\1', arg.replace('%', '%%')) + '"' for arg in args)
        write_private_bytes(target, (f'[Desktop Entry]\nType=Application\nName={SHORTCUT}\nExec={quoted}\n'
                                     'Icon=web-browser\n').encode())
        digest = hashlib.sha256(target.read_bytes()).hexdigest()
    # Only retire the old file after creating its replacement, and only with a matching receipt.
    if platform in ('win32', 'darwin') and owned(old):
        old.unlink()
    write_private_bytes(receipt, digest.encode('ascii'))
    remove_legacy_shortcut(folder, platform)
    return target


def remove_legacy_shortcut(folder, platform, *, receipts=()):
    if platform == 'darwin' and receipts:
        target = folder / 'ForeverLink.app'
        contents = target / 'Contents'
        info, program = contents / 'Info.plist', contents / 'MacOS/ForeverLink'
        if (not any(p.is_symlink() for p in (target, contents, info, program.parent, program)) and
                info.is_file() and program.is_file() and
                hashlib.sha256(info.read_bytes() + program.read_bytes()).hexdigest() in receipts):
            program.unlink()
            info.unlink()
            program.parent.rmdir()
            contents.rmdir()
            target.rmdir()
    address = 'http://127.0.0.1:47615/'
    if platform == 'darwin':
        path = folder / 'ForeverLink Pairing.webloc'
        expected = plistlib.dumps({'URL': address})
    elif platform == 'win32':
        path = folder / 'ForeverLink Pairing.url'
        expected = f'[InternetShortcut]\r\nURL={address}\r\n'.encode()
    else:
        return
    if path.is_file() and not path.is_symlink() and path.read_bytes() == expected:
        path.unlink()


def remove_shortcut(config, platform):
    folder = desktop_folder(platform)
    target = folder / shortcut(platform)
    receipt = Path(config).with_name('pair-shortcut.sha256')
    if receipt.is_file() and not receipt.is_symlink():
        digest = receipt.read_text(encoding='ascii')
        app = folder / 'ForeverLink.app'
        if platform == 'darwin' and digest == 'app' and app.is_symlink() and \
                app.readlink() in launch_agent.mac_apps():
            app.unlink()
            receipt.unlink()
        elif platform == 'darwin' and target.is_dir() and not target.is_symlink():
            remove_legacy_shortcut(folder, platform, receipts=(digest,))
            if not target.exists():
                receipt.unlink()
        else:
            candidates = [target]
            if platform == 'darwin':
                candidates.append(folder / 'ForeverLink Pairing.command')
            if platform == 'win32':
                candidates.append(folder / 'ForeverLink Pairing.lnk')
            for path in candidates:
                if not path.is_symlink() and path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == digest:
                    path.unlink()
                    receipt.unlink()
                    break
    remove_legacy_shortcut(folder, platform)
