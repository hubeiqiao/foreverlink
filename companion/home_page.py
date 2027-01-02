"""Private desktop home. Render a small projection of one approved account, never raw settings or logs."""
from base64 import b64encode
from contextlib import ExitStack, suppress
from functools import lru_cache
from datetime import datetime
from html import escape, unescape
import json
from pathlib import Path
import re
import sys
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit

import cloud_route
import cloud_client
from cloud_client import home_summary
from forever_config import (GameNotFound, _character_candidates, approval_candidates, client_region,
                            load_config)
import launch_agent
from live import COMPANION_VERSION, game_running
import processes
from setup_step import STEPS, missing_step
from state_files import file_lock, read_json, write_json
import store_words
from sync import UPLOAD_ERRORS, UploadFailure, cloud_files, cloud_target, paused_for
from wow_paths import addon_folders

CATALOG = Path(__file__).resolve().parents[1] / 'data' / 'data-catalog.json'
VERSION = re.compile(r'[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}')
# The helper repeats a failed upload or request by itself. Only what lasts this long, or needs the player, is shown.
GRACE = 15 * 60
CARRIER = re.compile(r'!FLK[12]:([A-Za-z]+)')
LAST = {}  # The last answer of Cloud for each account, for a request that fails now and then.
FAILING = {}  # Since when Cloud has not answered for an account that has no earlier answer.
APPS = ('ChatGPT', 'Claude', 'Gemini', 'Grok', 'Perplexity', 'Le Chat', 'Cursor', 'Copilot', 'Windsurf',
        'VS Code', 'Meta AI', 'Glama', 'Antigravity', 'WorkBuddy', 'CodeBuddy')
JOBS = dict(WARRIOR='战士', PALADIN='圣骑士', HUNTER='猎人', ROGUE='潜行者', PRIEST='牧师',
            SHAMAN='萨满祭司', MAGE='法师', WARLOCK='术士', DRUID='德鲁伊', DEATHKNIGHT='死亡骑士',
            MONK='武僧', DEMONHUNTER='恶魔猎手', EVOKER='唤魔师')


def class_name(key, zh):
    if key not in JOBS:
        return None
    return JOBS[key] if zh else {'DEATHKNIGHT': 'Death Knight', 'DEMONHUNTER': 'Demon Hunter'}.get(key, key.title())


def language_menu(zh):
    """The one place to change language. It names each language in that language, as players expect."""
    options = ''.join(f'<option value="{value}" lang="{tag}"{" selected" if chosen else ""}>{name}</option>'
                      for value, tag, name, chosen in (('en', 'en', 'English', not zh), ('zh', 'zh-CN', '简体中文', zh)))
    return ('<label class="lang" title="Language / 语言"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/>'
            '<path d="M3 12h18M12 3c3 3 4 6 4 9s-1 6-4 9c-3-3-4-6-4-9s1-6 4-9z"/></svg>'
            f'<select data-act="language" aria-label="Language / 语言">{options}</select></label>')


def expiry_notice(message, nonce, expires, buttons=None, keep=False, moment='', waiting=False, move="'assign'", down=''):
    """The page ends with its session. An open home page keeps its session, notices when the helper is gone, goes on by
    itself once it is back, and looks again when the game starts or ends, or when the player returns to it.

    message and down are (reason, what to do). The Mac app's own button does it, so there the reason is enough. buttons are (open, opening, close, try again)."""
    alive = f"""
const moment = {json.dumps(moment)}, waiting = {json.dumps(waiting)}, move = {move}""" + """
let failed = 0, seen = moment, renewed = false
async function answers() {
  refused = false
  try {
    const answer = await fetch('/alive', { method: 'POST', signal: AbortSignal.timeout(5000) })
    const { left = 0, now, resumed } = answer.ok ? await answer.json() : {}
    if (left > 0) { failed = 0; seen = now ?? seen; renewed = resumed; end = Date.now() + left * 1000; return true }
    refused = true
  } catch {}
  return false
}
// In the app's own window, a page that cannot load would show nothing at all.
async function go(url) { if (await answers()) location[move](url); else expire() }
document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="/"]')
  if (link && !link.target) { event.preventDefault(); go(link.getAttribute('href')) }
})
document.querySelector('.lang select').addEventListener('change', event => go('/?lang=' + event.target.value))
async function alive() {
  if (await answers()) return look()
  // An update restarts the helper, so one missed answer proves nothing.
  if (++failed > 1) expire()
  else setTimeout(alive, 2000)
}
setInterval(alive, 10000)
const opened = Date.now()
// A page that waits for the first sync looks for it every minute. Any other page in view looks every five minutes, so
// "Just now" and a fault are never old. A page that was scrolled is being read: it changes with the game or on return.
function look(after) {
  if (replaced) return
  const typing = [...document.querySelectorAll('textarea')].some(field => field.value !== field.defaultValue)
  const idle = waiting ? 60000 : scrollY < 40 ? 300000 : Infinity
  // After a restart the helper needs its own page, and a page that had ended goes on.
  const old = renewed || document.querySelector('.over') || seen !== moment || Date.now() - opened > (after ?? (document.hidden ? Infinity : idle))
  if (old && Date.now() < end && !document.querySelector('dialog[open]') && !typing) location.replace('/?refresh')
}
addEventListener('focus', () => look(20000))""" if keep else ''
    return f"""<template id="expired"><main class="over"><div class="f"><h1 class="plate">ForeverLink</h1><p role="alert"></p>
<button type="button" class="red" id="reopen" hidden></button></div></main></template>
<script nonce="{nonce}">
const ended = {json.dumps([message, down or message], ensure_ascii=False)}, labels = {json.dumps(buttons, ensure_ascii=False)}
let refused = true, replaced = false
let end = Date.now() + {max(0, int(expires * 1000))}
function expire() {{
  const app = window.webkit?.messageHandlers?.foreverlink, own = ({move}) === 'replace'
  const [reason, next] = ended[refused ? 0 : 1], shown = document.querySelector('.over')
  end = Infinity
  if (!shown) document.body.replaceChildren(document.getElementById('expired').content.cloneNode(true))
  // The Mac app's own window can open the app again by itself.
  const button = document.getElementById('reopen')
  if (!replaced) button.previousElementSibling.textContent = app && labels ? reason : reason + ' ' + next
  // A browser tab cannot close itself, and trying again helps only while the program is away.
  button.hidden = !labels || replaced || !app && !own && (refused || !{json.dumps(keep)})
  if (shown || !labels) return
  const label = button.textContent = labels[app ? 0 : own ? 2 : 3]
  button.onclick = () => {{
    if (!app) return own ? close() : alive()
    button.disabled = true
    button.textContent = labels[1]
    app.postMessage({{ reopen: true }})
    setTimeout(() => {{ button.disabled = false; button.textContent = label }}, 30000)
  }}
}}
const check = () => {{ if (Date.now() >= end) expire() }}
setTimeout(function wait() {{ check(); if (end !== Infinity) setTimeout(wait, Math.min(30000, Math.max(0, end - Date.now()))) }},
  Math.min(30000, Math.max(0, end - Date.now())))
addEventListener('pageshow', check)
{alive}
</script>"""


def uninstaller():
    """How an installed helper is removed: the Mac app's own window, Windows Settings, or by hand."""
    if sys.platform == 'darwin' and (launch_agent.mac_app() / 'Contents/MacOS/ForeverLink').is_file():
        return 'app'
    return 'settings' if sys.platform == 'win32' and getattr(sys, 'frozen', False) else None


def load_catalog():
    try:
        doc = json.loads(CATALOG.read_text(encoding='utf-8'))
        if isinstance(doc.get('groups'), list) and isinstance(doc.get('addons'), list):
            return doc
    except (OSError, ValueError, AttributeError):
        pass
    return {'groups': [], 'addons': []}


def addon_status(game, addons):
    """Look up only catalog folders. The inventory is never part of an upload."""
    installed, version = {}, None
    with ExitStack() as stack:
        try:
            root = addon_folders(stack, game)[1]
        except OSError:
            return installed, version
        for addon in addons:
            found = False
            for name in addon['folders']:
                if not name or name in ('.', '..') or re.search(r'[/\\:]', name):
                    continue
                try:
                    with ExitStack() as child:
                        root.child(child, name, 'AddOns', allow_link=True)
                    found = True
                    break
                except (FileNotFoundError, NotADirectoryError):
                    continue
                except OSError:
                    found = None
            installed[addon['id']] = found
        try:
            folder = root.child(stack, 'ForeverLink', 'ForeverLink', allow_link=True)
            if folder.regular_info('ForeverLink.toc', 'ForeverLink').st_size <= 65536:
                toc = folder.read('ForeverLink.toc', 'ForeverLink').decode('utf-8-sig')
                match = re.search(r'^## Version:[ \t]*(\S+)', toc, re.M)
                if match and VERSION.fullmatch(match[1]):
                    version = match[1]
        except (OSError, UnicodeError):
            pass
    return installed, version


def stamp(value):
    return value if type(value) in (float, int) and 0 < value < 1e14 else 0


def game_state(config, live):
    """Whether the game runs, by the helper's own last look."""
    heartbeat = live.get('heartbeat') or {}
    if abs(time.time() - stamp(heartbeat.get('at'))) < 125:
        return heartbeat.get('gameRunning')
    return game_running(config.game)


def moment(path):
    """What an open page compares with the moment it was made: the game, the character in it and whether the last saved
    data could be uploaded. Local files only."""
    try:
        config = load_config(path)
        live = read_json(config.state_dir / 'live-state.json') or {}
        failed = ''
        if config.cloud and config.write_token:
            pause = cloud_files(config.state_dir, cloud_target(config.origin, config.write_token))['pause']
            failed = UploadFailure(pause, 'snapshot').error
        return f"{game_state(config, live)} {live.get('currentCharacter')} {failed}"
    except (OSError, ValueError, TypeError, AttributeError, RuntimeError):
        return ''


def local_facts(config, facts):
    # Keep the session bound to its owner even if an optional game folder is unreadable.
    if config.cloud and config.write_token and not config.account_pending:
        facts['target'] = cloud_target(config.origin, config.write_token)
    facts['installed'], facts['addon'] = addon_status(config.game, facts['catalog']['addons'])
    facts['region'] = config.region or client_region(config.game)
    if config.account_pending or not config.write_token:
        facts['pending'] = True
        if any(player for _, player in approval_candidates(config)):
            facts['ready'] = True
        else:
            facts['step'] = missing_step(config.game) or 'save'
        return
    if not config.cloud or not config.account:
        return
    target = facts['target']
    # A marker is written only after a successful snapshot response. It covers the account,
    # not every character or every section. Never use it as the time of a local read.
    try:
        facts['snapshot_ack'] = (config.state_dir / ('last-upload.' + target)).stat().st_mtime * 1000
    except OSError:
        pass
    pause = cloud_files(config.state_dir, target)['pause']
    failures = {kind: UploadFailure(pause, kind) for kind in ('live', 'snapshot')}
    # At a login the save still holds the character that logged out last, so Cloud keeps its own record until the next
    # save. Cloud knows the reason for such a refusal and reports the ones that stop the sync.
    wait = paused_for(pause)
    if wait > GRACE:
        facts.update(stopped=True, resumes=time.time() + wait)
    facts['failing'] = {kind: failure.since for kind, failure in failures.items()
                        if failure.lasts(GRACE) and not (kind == 'snapshot' and failure.error == 'outdated_upload')}
    facts['refused'] = any(failures[kind].rejected for kind in facts['failing'])
    if any(failures[kind].error == 'invalid_upload_token' for kind in facts['failing']):
        facts.update(stopped=True, unlinked=True)
    # Keep the account and character filters used by discovery. Bag-only records can belong to other players.
    saves = sorted(_character_candidates(config, foreverlink_only=True), key=lambda item: item[:2], reverse=True)
    if not saves:
        facts['step'] = missing_step(config.game) or 'save'
        return
    player = saves[0][2]
    facts['region'] = facts['region'] or player.region
    facts['local'] = [{'name': p.name, 'surname': p.realm if p.realm != p.bucket else None, 'level': p.info.get('level'),
                       'job': p.info.get('class') or p.info.get('classFile')} for _, _, p in saves]
    live = read_json(config.state_dir / 'live-state.json') or {}
    if live.get('cloudTarget') != target:
        live = {}
    facts['running'] = game_state(config, live)
    if not live:
        return
    owner = live.get('currentCharacter')
    if not owner or owner not in live.get('characters', {}):
        return
    row = live['characters'][owner]
    facts['data_owner'] = row.get('sections', {}).get('player', {}).get('data', {}).get('name')
    own = next((p for _, _, p in saves if owner == p.id), None)
    if not facts['data_owner'] and own:
        facts['data_owner'] = own.name
    facts['data_surname'] = own.realm if own and own.realm != own.bucket else None
    reads = facts['reads']

    def record(key, section):
        at = stamp(section.get('observedAt'))
        if at:
            reads[key] = max(reads.get(key, 0), at * 1000)
    for key, section in row.get('sections', {}).items():
        record(key, section)
    for name, recipe in row.get('recipes', {}).items():
        # The addon sends many kinds of data under a made-up profession. "false" means that it could not read them.
        if carrier := CARRIER.match(name):
            parts = (recipe.get('data') or {}).get('recipes') or []
            if [part.get('name') for part in parts] == ['false']:
                continue
        record(carrier[1] if carrier else 'recipes:*', recipe)
    for event in row.get('events', []):
        record('events', event)
    if row.get('client'):
        record('hello', row['client'])
    market = read_json(config.state_dir / 'live-market.json') or {}
    for key, section in market.get('scans', {}).get(owner, {}).items():
        record(key, section)


def cache_versions(folder, summary):
    versions = {k: summary.get('latest_' + k) for k in ('helper', 'addon')}
    if processes.package_family():
        versions['helper'] = COMPANION_VERSION  # The Store updates this app. The addon must not send players to a download.
    if all(isinstance(v, str) and VERSION.fullmatch(v) for v in versions.values()):
        write_json(folder / 'latest-versions.json', {**versions, 'at': int(time.time())})


def check_versions(path):
    """A successful home read covers the day. Bound failures across restarts too."""
    try:
        config = load_config(path)
        if not config.cloud or not config.write_token or config.account_pending:
            return
        folder = config.state_dir
        with file_lock(folder / 'version-check.lock', wait=False) as acquired:
            if not acquired:
                return
            now = int(time.time())
            attempt = folder / 'version-check.json'
            for source in (folder / 'latest-versions.json', attempt):
                with suppress(ValueError, AttributeError):
                    last = (read_json(source) or {}).get('at')
                    if type(last) is int and 0 <= now - last < 86400:
                        return
            write_json(attempt, {'at': now})
            cache_versions(folder, cloud_client.cloud_request(config.origin, cloud_client.SUMMARY + '?versions=1',
                                                             'GET', config.write_token))
    except (*UPLOAD_ERRORS, OSError, ValueError, TypeError, AttributeError, RuntimeError) as error:
        if isinstance(error, HTTPError):
            error.close()


def updater_action(start=False):
    """Older and source installations can always use the public download instead."""
    try:
        import updater
        return updater.available() and (not start or updater.start())
    except Exception:
        return False


def download_url(system, zh):
    page = {'Windows': '/download/windows/start', 'macOS': '/download/mac/start'}.get(system, '/guide#install')
    return 'https://wowforeverlink.com' + ('/zh' if zh else '') + page


def collect(path):
    facts = {'catalog': load_catalog(), 'helper': COMPANION_VERSION, 'reads': {}, 'installed': {},
             'uninstall': uninstaller(), 'moment': moment(path), 'os': {'win32': 'Windows', 'darwin': 'macOS', 'linux': 'Linux'}.get(sys.platform, 'Other')}
    try:
        config = load_config(path)
    except GameNotFound:
        return {**facts, 'step': 'game'}
    except (FileNotFoundError, ValueError, TypeError, AttributeError):
        return {**facts, 'stopped': True, 'unreadable': True}
    except (OSError, RuntimeError):
        return facts
    try:
        local_facts(config, facts)
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        facts['incomplete'] = True
    try:
        try:
            summary = home_summary(config)
        except HTTPError as error:
            # The helper can renew the key between reading it and this request.
            renewed = load_config(path) if error.code == 401 else config
            if renewed.write_token == config.write_token:
                raise
            error.close()
            config = renewed
            facts['target'] = cloud_target(config.origin, config.write_token)
            summary = home_summary(config)
        if (isinstance(summary, dict) and
                all(isinstance(summary.get(k), list) and all(isinstance(row, dict) for row in summary[k])
                    for k in ('characters', 'apps')) and
                all(isinstance(summary.get(k, {}), dict) for k in ('observed', 'received'))):
            readers = summary.get('readers')
            if isinstance(readers, list):
                readers = [r for r in readers if isinstance(r, dict) and isinstance(r.get('remove'), str)
                           and cloud_client.REMOVAL.fullmatch(r['remove'])]
            summary = {**summary, 'readers': readers if isinstance(readers, list) else []}
            if processes.package_family():
                summary.pop('latest_helper', None)
            facts['summary'] = summary
            facts['summary_origin'] = cloud_route.answered(config.origin)
            LAST[facts.get('target')] = time.monotonic(), summary, facts['summary_origin']
            with suppress(OSError):
                cache_versions(config.state_dir, summary)
            current = summary['characters'][0].get('name') if summary['characters'] else None
            # The latest save and live capture can switch characters at different times.
            if current and facts.get('data_owner') and current != facts['data_owner']:
                facts['different_owner'] = True
    except HTTPError as error:
        error.close()
        if error.code in (401, 410):
            facts.update(stopped=True, unlinked=True)
        elif error.code not in (404, 405):
            facts['offline'] = True
    except (*UPLOAD_ERRORS, OSError):
        facts['offline'] = True
    except (TypeError, ValueError):
        pass
    at, summary, origin = LAST.get(facts.get('target'), (0, None, None))
    if facts.get('offline'):
        since = at if summary else FAILING.setdefault(facts.get('target'), time.monotonic())
        if time.monotonic() - since < GRACE:
            facts.update(offline=False, retrying=True)
            if summary:
                facts.update(summary=summary, summary_origin=origin)
    else:
        FAILING.pop(facts.get('target'), None)
    return facts


def newer(latest, installed):
    if all(isinstance(v, str) and VERSION.fullmatch(v) for v in (latest, installed)):
        return tuple(map(int, latest.split('.'))) > tuple(map(int, installed.split('.')))
    return False


def status(facts):
    summary = facts.get('summary', {})
    if facts.get('offline'):
        return 'offline'
    characters = summary.get('characters') or []
    last = max([stamp(c.get('synced_at')) for c in characters] + [0])
    failing = facts.get('failing', {})
    # With the game closed there is no live data to send. A save that fails stops nothing while newer data arrives.
    if (facts.get('stopped') or facts.get('running') is not False and (summary.get('sync_stopped') or 'live' in failing) or
            'snapshot' in failing and last / 1000 <= failing['snapshot']):
        return 'stopped'
    # A save that cannot be read for a moment does not make a known player new.
    if facts.get('step') and not (facts['step'] == 'save' and characters):
        return 'no_character'
    for kind in ('helper', 'addon'):
        if newer(summary.get('latest_' + kind), facts.get(kind)):
            return kind + '_update'
    if facts.get('ready') or facts.get('disconnected') or (summary.get('apps') == [] and not summary.get('readers')):
        return 'no_ai'
    if facts.get('running') is False:
        return 'closed'
    if (facts.get('running') is True and last and summary.get('online') is True or
            0 <= time.time() - last / 1000 <= GRACE):
        return 'healthy'
    return 'unknown'


def problem(facts):
    """Why the sync stopped, as a key of faults()."""
    for key, name in (('unreadable', 'unreadable'), ('unlinked', 'unlinked'), ('resumes', 'paused')):
        if facts.get(key):
            return name
    # Cloud notes a refusal of its own, which this computer may not know.
    refused = facts.get('refused') or not facts.get('failing') and facts.get('summary', {}).get('sync_stopped')
    return 'refused' if refused else 'blocked'


def faults(facts, zh):
    """Each real fault in plain words, and what to do, one step after the other."""
    def t(en, cn):
        return cn if zh else en
    until = datetime.fromtimestamp(facts.get('resumes', 0))
    when = until.strftime('%H:%M' if until.date() == datetime.now().date() else t('%H:%M on %Y-%m-%d', '%Y-%m-%d %H:%M'))
    site = t('Open wowforeverlink.com in your browser. If it does not open either, check your internet connection. If you use a VPN or '
             'proxy, turn it off or choose another server.',
             '用浏览器打开 wowforeverlink.com。如果也打不开，先检查网络。开着加速器或 VPN 的话，关掉或换个节点。')
    wait = t('Wait 15 minutes. ForeverLink tries again by itself, and this message goes away once it works.',
             '等 15 分钟。ForeverLink 会自己重试，恢复后这条提示就会消失。')
    reload = t('In WoW, log in to your character. Press Enter, type /reload and press Enter again.',
               '进入游戏，登录角色。按回车，输入 /reload，再按一次回车。')
    write = t('If it is still here, write to us. The details we need are filled in already.', '如果还没好，就写信给我们。需要的信息已经填好了。')
    return {
        'offline': (t('Can’t reach ForeverLink Cloud', '连不上 ForeverLink 云端'), [site, wait, write]),
        'blocked': (t('Your data can’t get to Cloud', '数据传不到云端'),
                    [site, t('Restart your computer, then open ForeverLink again.', '重启电脑，再打开 ForeverLink。'), wait, write]),
        'refused': (t('Cloud can’t accept your data', '云端没能收下数据'), [
            t('Click Help → Update. If there is a new version, install it.', '点「帮助」→「更新」，有新版本就先装上。'), reload, wait, write]),
        'paused': (t('Cloud has paused your sync', '云端暂停了同步'), [
            t(f'You don’t need to do anything. Syncing starts again by itself at {when}.', f'不用做什么，{when} 会自动恢复同步。'), write]),
        'unlinked': (t('No longer linked to Cloud', '和云端的连接已失效'), [
            t('Click “Write to us”. The details we need are filled in already, so just send the email.',
              '点「写信给我们」。需要的信息已经填好了，直接发送就行。'),
            t('We help you link it again by email. Your game saves stay on this computer.', '我们会回信，帮你重新连上。游戏存档一直在这台电脑上。')]),
        'unreadable': (t('ForeverLink’s settings can’t be read', '读不到 ForeverLink 的设置'), [
            t(*store_words.AGAIN) if processes.package_family() else
            t('Download ForeverLink Setup below, open it and follow its steps.', '点下面的按钮下载 ForeverLink 安装程序，打开后按提示操作。'), write]),
        '': (t('No data or connection', '没有数据或连不上'), [reload, site, wait, write]),
    }


def age(at, zh):
    seconds = int(time.time() - stamp(at) / 1000)
    if not stamp(at) or seconds < -60:
        return '未知' if zh else 'Unknown'
    if seconds < 60:
        return '刚刚' if zh else 'Just now'
    for unit, en, cn in ((86400, 'day', '天'), (3600, 'hour', '小时'), (60, 'minute', '分钟')):
        if seconds >= unit:
            n = seconds // unit
            return f'{n} {cn}前' if zh else f'{n} {en}{"s" if n != 1 else ""} ago'


def addon_name(addon, zh):
    return (zh and addon.get('nameZh')) or addon['name']


def feedback(facts, zh, code, synced):
    missing = [addon_name(item, zh) for item in facts['catalog']['addons']
               if facts['installed'].get(item['id']) is False]
    unknown = '未知' if zh else 'Unknown'
    known = facts['installed'] and all(value is not None for value in facts['installed'].values())
    absent = ', '.join(missing) or (('无' if zh else 'None') if known else unknown)
    local = age(max(facts['reads'].values(), default=0), zh)
    labels = (['客户端', '插件', '操作系统', '状态', '上次读取', '上次同步', '未安装的插件'] if zh else
              ['Desktop app', 'Addon', 'OS', 'Status', 'Last read', 'Last sync', 'Missing addons'])
    if zh:
        code = {'healthy': '已同步', 'closed': '游戏已关闭',
                'no_ai': '等待连接 AI', 'no_character': '等待保存角色', 'helper_update': '客户端可更新',
                'addon_update': '插件可更新', 'unknown': '未知'}.get(code, code)
    values = [facts['helper'], facts.get('addon') or unknown, facts['os'], code, local, age(synced, zh), absent]
    return '\n'.join(f'{key}  {value}' for key, value in zip(labels, values))



ROOT = Path(__file__).resolve().parents[1]
PRESETS = {
    'chatgpt': ('ChatGPT', 'ChatGPT'), 'claude': ('Claude', 'Claude'), 'doubao': ('Doubao', '豆包'),
    'kimi': ('Kimi', 'Kimi'), 'qwen': ('Qwen', '千问'), 'workbuddy': ('WorkBuddy', 'WorkBuddy'),
    'gemini': ('Gemini', 'Gemini'), 'grok': ('Grok', 'Grok'), 'perplexity': ('Perplexity', 'Perplexity'),
    'lechat': ('Le Chat', 'Le Chat'),
}
# The website explains these four apps on its Chinese guide only.
LOGO_FILES = {'doubao': 'doubao.png', 'kimi': 'kimi.png', 'qwen': 'qwenwork.png', 'workbuddy': 'workbuddy.svg'}
# Inline marks from site/pages.mjs LOGOS. File-backed marks use the site's local assets.
INLINE = {'chatgpt': '<svg viewBox="0 0 24 24" aria-hidden="true"><path '
            'fill="currentColor" d="M22.2819 9.8211a5.9847 5.9847 0 0 '
            '0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 '
            '4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 '
            '.7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 '
            '2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 '
            '5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 '
            '0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 '
            '1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 '
            '.3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 '
            '.038.052v5.5826a4.504 4.504 0 0 1-4.4945 '
            '4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 '
            '4.783 2.7582a.7712.7712 0 0 0 .7806 '
            '0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 '
            '19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 '
            '4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 '
            '3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 '
            '4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 '
            '7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 '
            '1-.6765 8.1042v-5.6772a.79.79 0 0 '
            '0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 '
            '0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 '
            '.0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 '
            '12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 '
            '4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 '
            '0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 '
            '1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"/></svg>',
 'claude': '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#d97757" '
           'd="m4.7144 15.9555 '
           '4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 '
           '1.5179.1032 2.2767.1578 1.6514.0972 '
           '2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 '
           '9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 '
           '1.9064 1.4754 2.4893 '
           '1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 '
           '6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 '
           '3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 '
           '1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 '
           '1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 '
           '1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 '
           '1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 '
           '1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 '
           '1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 '
           '1.0686 2.0035 1.8092 2.5075 '
           '2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 '
           '2.3436 3.5214.1214 '
           '1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 '
           '17.959l-1.1414-1.9428-.1397.079-.674 '
           '7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 '
           '1.9672-2.1796 2.9446-1.7243 '
           '1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 '
           '1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 '
           '4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 '
           '1.9064-1.3114Z"/></svg>',
 'gemini': '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#7ea4f6" '
           'd="M12 1.5c.5 5.6 4.9 10 10.5 10.5-5.6.5-10 4.9-10.5 '
           '10.5-.5-5.6-4.9-10-10.5-10.5C7.1 11.5 11.5 7.1 12 1.5Z"/></svg>',
 'grok': '<svg class="logo-svg" viewBox="0 0 24 24" width="20" height="20" '
         'fill="none" stroke="currentColor" stroke-width="2" '
         'stroke-linecap="round" aria-hidden="true"><path d="M17.7 7.6A7 7 0 1 '
         '0 16.2 17.7M4.5 19.5 19.5 4.5"/></svg>',
 'perplexity': '<svg class="logo-svg" viewBox="0 0 24 24" width="20" '
               'height="20" fill="none" stroke="#22b8cd" stroke-width="1.7" '
               'stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20M5 '
               '3.5l7 5.5 7-5.5V9H5V3.5ZM5 9v7.5l7-7.5 7 7.5V9M8 13v8l4-4 4 '
               '4v-8"/></svg>',
 'lechat': '<svg class="logo-svg" viewBox="0 0 24 24" width="20" height="20" '
           'aria-hidden="true"><path fill="#ffd800" d="M3 3h4v3.6H3zM17 '
           '3h4v3.6h-4z"/><path fill="#ffaf00" d="M3 6.6h7.5v3.6H3zM13.5 '
           '6.6H21v3.6h-7.5z"/><path fill="#ff8205" d="M3 '
           '10.2h18v3.6H3z"/><path fill="#fa500f" d="M3 13.8h4v3.6H3zM10 '
           '13.8h4v3.6h-4zM17 13.8h4v3.6h-4z"/><path fill="#e10500" d="M1 '
           '17.4h8v3.6H1zM15 17.4h8v3.6h-8z"/></svg>'}
GROUPS = {
    'character': ('Character', '角色'),
    'gear': ('Gear', '装备'),
    'quests': ('Quests', '任务'),
    'professions': ('Professions', '专业'),
    'gold': ('Gold', '金币'),
    'combat': ('Combat', '战斗'),
}
ROW_GROUP = {key: group for group, keys in {
    'gear': 'equipment sets bags bank guildbank mail repair vendors savedStock bindings gear',
    'quests': 'quests offers completed questie guide attunement factions maps lockouts',
    'professions': 'skills recipes savedRecipes',
    'gold': 'money houses listings results prices scans gearMarket ledger savedPrices',
    'combat': 'loot farm encounters meter ordinary recent deaths boss casting incoming ranking raid runs dungeons lootTables pvp',
}.items() for key in keys.split()}
ICONS = {
    'identity': 'character', 'position': 'location', 'party': 'party', 'group': 'party', 'stats': 'stats',
    'buffs': 'buffs', 'talents': 'talents', 'spells': 'spellbook', 'actions': 'actions', 'macros': 'macros',
    'currency': 'currency', 'travel': 'travel', 'flights': 'flights', 'exploration': 'exploration',
    'equipment': 'gear', 'sets': 'outfits', 'bags': 'bags', 'bank': 'bank', 'guildbank': 'guild-vault',
    'mail': 'mail', 'repair': 'repair', 'vendors': 'vendors', 'quests': 'quests', 'offers': 'offers',
    'completed': 'completed', 'skills': 'professions', 'recipes': 'recipes', 'reputation': 'reputation',
    'legacy': 'legacy', 'collections': 'collections', 'statistics': 'statistics', 'time': 'play-time',
    'pvp': 'pvp', 'pet': 'pet', 'stable': 'stable', 'training': 'beast-skills', 'money': 'gold',
    'houses': 'auction-house', 'listings': 'bids', 'results': 'sales', 'prices': 'prices', 'scans': 'scans',
    'gearMarket': 'gear-market', 'lockouts': 'lockouts', 'loot': 'loot', 'farm': 'farm',
    'encounters': 'boss-fight', 'meter': 'meter', 'ordinary': 'combat', 'recent': 'hits', 'deaths': 'deaths',
    'boss': 'boss-fight', 'casting': 'casting', 'incoming': 'incoming', 'ranking': 'ranking', 'raid': 'raid',
    'savedPrices': 'price-history', 'ledger': 'ledger', 'savedStock': 'stock', 'bindings': 'bindings',
    'questie': 'quest-map', 'guide': 'guide', 'attunement': 'attunement', 'runs': 'instances',
    'dungeons': 'instances', 'savedRecipes': 'recipes', 'gear': 'gear', 'class': 'class-guide',
    'factions': 'faction-quests', 'labels': 'glossary', 'lootTables': 'drop-guide', 'abilities': 'beast-skills',
    'english': 'glossary', 'maps': 'map-labels', 'connection': 'link', 'saves': 'save-time',
    'errors': 'missing', 'goals': 'goals', 'suggestions': 'chat',
}
ADDON_ICONS = {
    'Tamed': 'beast-skills', 'Auctionator': 'scans', 'Journalator': 'ledger', 'Bagnon': 'stock',
    'Syndicator': 'bindings', 'Questie': 'quest-map', 'RestedXP': 'guide', 'Attune': 'attunement',
    'NovaInstanceTracker': 'instances', 'DungeonsForever': 'instances', 'EnglishLinks': 'glossary',
    'AtlasLootClassic': 'drop-guide', 'Leatrix_Maps': 'map-labels',
}
# The line glyph remains visible until its local painting loads.
GLYPHS = {
    'character': 'M19 12a7 7 0 1 1 -14 0a7 7 0 1 1 14 0M2 29v-3q10-10 20 0v3',
    'gear': 'M10 4L2 9l3 7 4-2v14h14V14l4 2 3-7-8-5q-6 9-12 0Z',
    'quests': 'M6 5h20v22H6zM11 11h10M11 16h10M11 21h5',
    'professions': 'M6 5h19l3 7H6zM14 12v16h5V12',
    'gold': 'M28 16a12 12 0 1 1 -24 0a12 12 0 1 1 24 0M16 9l5 7-5 7-5-7Z',
    'combat': 'M4 4l6 2 17 22M28 4l-6 2L5 28M4 19l9 8M28 19l-9 8',
}


@lru_cache(maxsize=8)
def asset(path, mime):
    try:
        return 'data:' + mime + ';base64,' + b64encode((ROOT / path).read_bytes()).decode('ascii')
    except OSError:
        return ''


APP_ICON = f'<link rel="icon" href="{asset("installer/icons/page.png", "image/png")}">'


def logo(key):
    mark = INLINE.get(key)
    if key in LOGO_FILES:
        filename = LOGO_FILES[key]
        src = asset('site/public/logos/' + filename, 'image/svg+xml' if filename.endswith('.svg') else 'image/png')
        if src:
            mark = f'<img alt="" src="{src}">'
    return f'<span class="lg" data-logo="{key}" aria-hidden="true">{mark or "AI"}</span>'


def icon(name, kind='character', frame='ic'):
    path = GLYPHS.get(kind, 'M16 3l13 13-13 13L3 16Z M16 10v12M10 16h12')
    image = f'<img alt="" data-src="/icons/{name}.webp">' if name else ''
    return (f'<span class="{frame} art" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" '
            f'stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="{path}"/></svg>{image}</span>')


def external(url, text, cls=''):
    return f'<a class="{cls}" href="{escape(url)}" target="_blank" rel="noopener noreferrer">{text}</a>'


def links(page):
    """The websites this page links to, read from the page itself, so nothing else can be opened through it."""
    return {unescape(url) for url in re.findall(r'<a\b[^>]*? href="(https://[^"]+)"', page)}


def opener(key, text, cls='row'):
    return f'<button class="{cls}" data-open="{key}" aria-haspopup="dialog">{text}</button>'


def panel(key, title, body, zh):
    close = '关闭' if zh else 'Close'
    return (f'<dialog class="f" id="{key}" aria-labelledby="{key}-title"><h2 class="plate" id="{key}-title">{title}</h2>'
            f'<button class="red x" aria-label="{close}" data-close>✕</button><div class="body">{body}</div></dialog>')


def action_form(path, csrf, label, reader=None):
    choice = '' if reader is None else f'<input type="hidden" name="reader" value="{reader}">'
    return (f'<form action="/{path}" method="post"><input type="hidden" name="csrf" value="{csrf}">{choice}'
            f'<button class="red" name="confirm" value="yes">{label}</button></form>')


# Only these classes can fill these rows in. A guild bank needs a guild, which the page cannot see.
CLASS_ROWS = {'pet': ('HUNTER', 'WARLOCK'), 'stable': ('HUNTER',), 'training': ('HUNTER',)}


# Every upload of the game's saved files carries these. Cloud dates that upload as a whole.
WITH_SAVE = {'savedUTC', 'staticSources', 'knowledge', 'names', 'gear', 'itemSets', 'factions', 'factions_en', 'rep_npcs',
             'rep_quests', 'quest_rewards', 'npcs', 'objects', 'items', 'zonesZh'}


def catalog_panels(facts, zh, names, shared=False, job='', surname=None):
    def t(en, cn):
        return cn if zh else en
    summary = facts.get('summary') or {}
    grouped = {key: [] for key in (*GROUPS, 'private')}
    # Only the first character has section evidence. Do not copy a receipt to a namesake.
    specific = bool(summary.get('characters') and names and names[0] and names.count(names[0]) == 1
                    and not facts.get('different_owner'))
    # A name that another character shares is shown with its surname.
    owner = facts.get('data_owner')
    local = bool(owner and names and names.count(names[0]) == 1 and
                 names[0] in (owner, f'{owner} {surname}' if surname and surname == facts.get('data_surname') else owner))
    known = bool(specific and (summary.get('received') or summary.get('observed')) or local and facts['reads'])
    addons = {a['id']: addon_name(a, zh) for a in facts['catalog']['addons']}
    for group in facts['catalog']['groups']:
        for row in group['rows']:
            key = row['id']
            slot = 'private' if row['sent'] == 'never' else ROW_GROUP.get(key, 'character')
            name = escape(row['name'][zh])
            description = escape(row['what'][zh])
            keys = [k.removeprefix('snapshot:').removeprefix('snapshot.').removeprefix('context.') for k in row['sections']]
            if WITH_SAVE.intersection(keys) and (not row.get('addon') or facts['installed'].get(row['addon'])):
                keys.append('snapshot')
            if 'characters' in keys:
                keys.append('equipment')  # Only the bags addon saves this under this name.
            def latest(source):
                return max((stamp(source.get(k)) for k in keys), default=0)
            cloud = latest(summary.get('received', {})) if specific else 0
            observed = latest(summary.get('observed', {})) if specific else 0
            read = latest(facts['reads']) if local else 0
            detail, tone = '', ''
            if slot == 'private':
                image = 'privacy'
            else:
                image = ICONS.get(key, slot)
                if row['sent'] == 'not_in_china' and facts.get('region') == 'CN':
                    detail = '<small class="t stay">' + t('Not sent', '不发送') + '</small>'
                else:
                    if cloud:
                        tone = ' t'
                        note = t('Uploaded · ', '已上传 · ') + age(cloud, zh)
                    elif observed:
                        note = t('Time unknown · Record from ', '接收时间未知 · 数据来自 ') + age(observed, zh)
                    elif read:
                        note = t('Last read · ', '本机读取 · ') + age(read, zh)
                    elif row.get('addon') and facts['installed'].get(row['addon']) is False:
                        # Nothing the player does in game can fill this in without that addon.
                        addon = escape(addons.get(row['addon'], row['addon']))
                        note = t(f'Needs {addon}.', f'需要安装 {addon}。')
                    elif shared and row.get('addon'):
                        # Some addons keep their records by first name, so they cannot be told apart.
                        note = t('Not received yet', '尚未收到')
                    elif job in JOBS and job not in CLASS_ROWS.get(key, (job,)):
                        note = t(' and '.join(class_name(c, zh) for c in CLASS_ROWS[key]) + ' only.',
                                 '仅限' + '、'.join(class_name(c, zh) for c in CLASS_ROWS[key]) + '。')
                    elif row.get('how'):
                        note = escape(row['how'][zh])
                    elif row.get('addon'):
                        addon = escape(addons.get(row['addon'], row['addon']))
                        note = t(f'Log in with {addon} enabled, then type /reload.', f'启用 {addon} 后登录游戏，再输入 /reload。')
                    elif key == 'goals':
                        note = t('No goal set', '没有设置目标')
                    elif known and key == 'errors':
                        note, tone = t('Nothing missing', '没有缺失'), ' t'
                    elif slot == 'combat' and not (known and key == 'deaths'):
                        note = t('Finish a fight.', '完成一次战斗。')
                    elif known:
                        # The player did log in. There was nothing of this kind to record.
                        note = t('Nothing recorded yet', '还没有记录')
                    else:
                        note = t('Log in with ForeverLink enabled.', '启用 ForeverLink 后登录角色。')
                    detail = f'<small class="first{tone}">{note}</small>'
            group_label = escape(group['name'][zh])
            grouped[slot].append(f'<details class="record" data-row="{escape(key)}" title="{group_label}">'
                                 f'<summary class="row">{icon(image, slot)}<span><b>{name}</b>{detail}</span></summary>'
                                 f'<p>{description}</p></details>')
    unavailable = t('The data list is unavailable in this version.', '此客户端暂时无法显示数据清单。')
    bar, sheets = [], []
    for key, rows in grouped.items():
        if key == 'private':
            title = t('Stays on this computer', '仅保存在这台电脑上')
            head = ''
        else:
            title = GROUPS[key][zh]
            bar.append(opener(key, f'<span class="slot">{icon(key, key)}</span>{title}', 'sl'))
            head = '<p class="selection"></p>' if names else ''
        sheets.append(panel(key, title, head + ('<div class="gridx">' + ''.join(rows) + '</div>' if rows else unavailable), zh))
    return ''.join(bar), ''.join(sheets)


def addon_rows(facts, zh):
    rows = []
    for addon in facts['catalog']['addons']:
        installed = facts['installed'].get(addon['id'])
        label = {True: ('Installed', '已安装'), False: ('Not installed', '未安装'), None: ('Unknown', '未知')}[installed][zh]
        title = escape(addon_name(addon, zh))
        image = icon(ADDON_ICONS.get(addon['id'], 'addon'), 'professions')
        title = re.sub(r'(?<=[a-z])(?=[A-Z])', '<wbr>', title)  # DungeonsForever breaks between its words.
        body = f'{image}<div><b>{title}</b><small>{escape(addon["adds"][zh])}</small></div>'
        if installed:
            body += f'<span class="ok" role="img" aria-label="{label}">✓</span>'
        else:
            try:
                url = addon['url']
                parts = urlsplit(url)
                if parts.scheme == 'https' and parts.hostname and not parts.username and not parts.password:
                    get = '获取' if zh else 'Get'
                    rows.append(external(url, body + f'<span class="red s" aria-label="{label} · {get}">{get}</span>', 'row'))
                    continue
            except ValueError:
                pass
            body += f'<small>{label}</small>'
        rows.append(f'<div class="row">{body}</div>')
    return ''.join(rows)


def ai_panel(facts, zh, csrf, site):
    def t(en, cn):
        return cn if zh else en
    summary = facts.get('summary') or {}
    readers = summary.get('readers') or []
    count = summary.get('linked_computers')
    connected, badges, presets = [], [], []
    apps = sorted(summary.get('apps', []), key=lambda a: a.get('name') != 'ChatGPT')
    for app in apps:
        name = app.get('name')
        key = next((k for k, labels in PRESETS.items() if name in labels), None)
        name = PRESETS[key][zh] if key else name if name in APPS else t('Other AI app', '其他 AI 应用')
        mark = logo(key or 'other')
        if key:
            presets.append(key)
        if name not in [label for label, _ in badges]:
            badges.append((name, mark))
        at = stamp(app.get('connected_at'))
        date = ' · ' + datetime.fromtimestamp(at / 1000).strftime('%Y-%m-%d') if at else ''
        connected.append(f'<div class="row">{mark}<div><b>{name}</b><small class="t">{t("Connected", "已连接")}{date}</small></div></div>')
    body = '<div class="gridx">' + ''.join(connected) + '</div>' if apps else ''
    if not apps and not readers:
        body += '<p>' + (t('None connected', '尚未连接') if summary or facts.get('pending') or facts.get('disconnected')
                         else t('Connections unknown. Refresh to check.', '暂时无法确认连接，请刷新查看。')) + '</p>'
    links = body
    body = ''
    if readers:
        body += '<h3 class="sub">' + t('Another computer', '另一台电脑') + '</h3>'
    for index, reader in enumerate(readers):
        at = stamp(reader.get('linked_at'))
        date = datetime.fromtimestamp(at / 1000).strftime('%Y-%m-%d') if at else ''
        label = t('Its AI can read this computer too.', '那台电脑上的 AI 也能读取这台电脑的数据。')
        remove = ''
        if reader.get('remove'):
            remove = (f'<details><summary>{t("Remove", "解除")}</summary>'
                      + t('Stop that computer’s AI from reading this computer?', '不再允许那台电脑上的 AI 读取这台电脑的数据？')
                      + action_form('remove-reader', csrf, t('Yes, remove', '确认解除'), index) + '</details>')
        body += f'<div class="row">{icon("reader")}<div><b>{label}</b><small>{date}</small>{remove}</div></div>'
    if type(count) is int and count > len(readers):
        body += (f'<p>{t("Other linked computers", "其他已关联的电脑")} · {count}</p>'
                 + t('Ask your AI “Is ForeverLink connected?” to see and remove links.',
                     '向 AI 提问「ForeverLink 连上了吗？」即可查看并解除关联。'))
    if apps or readers or (type(count) is int and count > 0) or (not summary and facts.get('target') and not facts.get('disconnected')):
        body += (f'<details><summary>{t("Disconnect all", "断开全部连接")}</summary>'
                 + t('This disconnects all AI apps, linked browsers and other computers. Your cloud data stays in place.',
                     '这会断开所有 AI 应用、已关联的浏览器和其他电脑，云端数据仍会保留。')
                 + action_form('disconnect', csrf, t('Yes, disconnect all', '确认全部断开')) + '</details>')
    access = body
    body = links
    choices = [external(('https://wowforeverlink.com/zh' if key in LOGO_FILES else site) + '/guide#app-' + key, logo(key) + '<b>' + names[zh] + '</b>', 'row')
               for key, names in PRESETS.items() if key not in presets]
    if choices and (apps or readers):
        body += f'<h3 class="sub">{t("Connect another", "再连接一个")}</h3>'
    body += ('<div class="ais">' + ''.join(choices) + '</div>' + access
             + f'<div class="links"><a href="/pair">{t("Connect another AI", "连接其他 AI")}</a>'
             + external(site + ('#connect' if zh else '/#connect'), t('Connection guide', '连接指南')) + '</div>')
    primary, mark = badges[0] if badges else (t('Your AI', '你的 AI'), logo('other' if readers else 'chatgpt'))
    more = ''.join(badge for _, badge in badges[1:4])
    if len(badges) > 4:
        more += f'<span>+{len(badges) - 4}</span>'
    labels = ', '.join(name for name, _ in badges[1:])
    also = f'<span class="also" role="img" aria-label="{labels}">{more}</span>' if more else ''
    return opener('ai', f'{mark}<span class="nm">{primary}</span>{also}', 'gate'), panel('ai', t('Your AI', '你的 AI'), body, zh)


def render(facts, zh, nonce, csrf, expires, error=False):
    def t(en, cn):
        return cn if zh else en
    lang = t('en', 'zh-CN')
    packaged = processes.package_family()
    expired = (t('This page has expired.', '页面已过期。'),
               t(*store_words.OPEN) if packaged else t('Open ForeverLink from your desktop again.', '请从桌面重新打开 ForeverLink。'))
    down = (t('ForeverLink is not running.', 'ForeverLink 没有运行。'), t(*store_words.NOT_RUNNING) if packaged else
            t('Open it from your desktop, or install it again if the icon is gone.', '请从桌面打开；找不到图标就重新安装。'))
    buttons = (t('Open ForeverLink', '打开 ForeverLink'), t('Opening…', '正在打开…'), t('Close', '关闭'), t('Try again', '重试'))
    end = expiry_notice(expired, nonce, expires, buttons, down=down, keep=not facts.get('deleted'),
                        move=MOVE if facts.get('os') == 'Windows' else "'assign'",
                        moment=facts.get('moment', ''), waiting=facts.get('retrying') or status(facts) in ('no_character', 'no_ai', 'offline', 'stopped') or
                        status(facts) == 'unknown' and facts.get('running') is True)
    if facts.get('deleted'):
        return (f'<!doctype html><html lang="{lang}"><meta charset="utf-8"><meta name="google" content="notranslate"><title>ForeverLink</title>'
                f'<main role="status">{t("Cloud account deleted.", "已删除云端账号。")}</main>{end}</html>')
    code = status(facts)
    summary = facts.get('summary') or {}
    characters = list(summary.get('characters', []))
    synced = max((stamp(c.get('synced_at')) for c in characters), default=0)
    synced = max(synced, stamp(facts.get('snapshot_ack')))
    # The owner summary excludes linked computers and has no surname. Among namesakes, its own save is the one with
    # the same class, then the nearest level, not simply the newest.
    saves = list(facts.get('local', []))
    job_key = lambda row: str(row.get('job') or '').upper().replace(' ', '')
    for index, row in enumerate(characters):
        same = [save for save in saves if save['name'] == row.get('name')]
        if same:
            own = min(same, key=lambda save: (bool(job_key(save)) and job_key(save) != job_key(row), not job_key(save),
                                              abs((save['level'] or 0) - (row.get('level') or 0))))
            saves.remove(own)
            characters[index] = {**row, 'surname': own.get('surname')}
    characters += saves
    names = [row.get('name') if isinstance(row.get('name'), str) else None for row in characters]
    # Forever allows the same first name with another surname. Show it only where it tells characters apart.
    names = [name + ' ' + str(row['surname']) if name and names.count(name) > 1 and row.get('surname') else name
             for name, row in zip(names, characters)]
    site = 'https://wowforeverlink.com' + ('/zh' if zh else '')
    os = facts['os']
    unknown = t('Unknown', '未知')
    versions, notices = [], []
    update = ''
    listing = external('https://www.curseforge.com/wow/addons/foreverlink', 'CurseForge')
    for kind, label in [('helper', t('Desktop app', '客户端')), ('addon', t('Addon', '插件'))]:
        installed = facts.get(kind)
        latest = summary.get('latest_' + kind)
        version = f'{label} {escape(installed or unknown)}'
        if newer(latest, installed):
            version += ' → ' + latest
            if kind == 'helper':
                label = t('Update', '更新')
                if facts.get('started'):
                    update = '<p role="status">' + t('Check the update window.', '请查看更新窗口。') + '</p>'
                elif not facts.get('download') and updater_action():
                    update = action_form('update', csrf, label)
                else:
                    update = external(download_url(os, zh), label, 'red')
                notices.append(f'<p>{version}</p>{update}')
            else:
                notices.append(f'<p>{version}</p>' + t(
                    f'Quit WoW. Open {listing} → World of Warcraft → Forever → ForeverLink → Update, then reopen WoW.',
                    f'退出游戏，在 {listing} 中选择「魔兽世界」→「无限」→ ForeverLink →「更新」，然后重新打开游戏。'))
        versions.append(version)
    if packaged:
        notices.insert(0, '<p>' + t('The Microsoft Store updates the desktop app. A new version starts after you restart your computer. If sync stops, open ForeverLink from the Start menu.',
                                    '客户端由微软商店更新，重启电脑后换成新版本。如果同步停了，请从「开始」菜单打开 ForeverLink。') + '</p>')
    changes = external(site + '/changes', t('What changed', '更新内容'), 'link')
    notices.append('<div class="links">' + changes + (
        '' if notices else external(site + '/data#updates', t('How to update', '如何更新'))) + '</div>')
    step = facts.get('step', 'save')
    steps = STEPS['zh' if zh else 'en']
    fault = code if code == 'offline' else problem(facts) if code == 'stopped' else ''
    known = faults(facts, zh)
    # A closed game or a quiet connection is no news. Then the line says only how old the data is.
    title = {
        'offline': known[fault][0], 'stopped': known[fault][0],
        'no_ai': t('Connect your AI and start asking', '连上 AI，就可以开始问了'),
        'no_character': t('Log in to read your character', '登录游戏，读取角色') if step == 'save' else steps[step][0],
        'helper_update': t('ForeverLink has a new version', 'ForeverLink 有新版本'),
        'addon_update': t('Your addon has an update', 'ForeverLink 插件有新版本'),
        'healthy': '', 'closed': '', 'unknown': '' if characters else t('Waiting for new data…', '正在等待新数据…'),
    }[code]
    action = ''
    if code == 'no_ai':
        action = external(site + '/guide#app-chatgpt', t('Connect ChatGPT', '连接 ChatGPT'), 'red')
    elif code == 'no_character':
        action = opener('instructions', t('Show me how', '怎么做'), 'red')
    elif code == 'helper_update':
        action = update + f'<p>{changes}</p>'
    elif code == 'addon_update':
        action = opener('updates', t('Update', '更新'), 'red')
    elif code in ('stopped', 'offline'):
        action = opener('trouble', t('What to do', '怎么办'), 'red')
    # A new player has not seen yet what this app is for.
    portraits, buttons = [], []
    for index, row in enumerate(characters):
        key = str(row.get('job') or '').upper().replace(' ', '')
        job = class_name(key, zh) or ''
        level = row.get('level')
        level = str(level) if type(level) is int and 0 < level <= 255 else ''
        detail = ' '.join(filter(None, [t(f'Level {level}', f'{level} 级') if level else '', job]))
        name = escape(names[index] or t('Unnamed character', '角色名未知'))
        image = 'class-' + key.lower() if key in JOBS else ''
        when = t('Last sync · Unknown', '上次同步 · 未知')
        if stamp(row.get('synced_at')):
            elapsed = age(row['synced_at'], zh)
            when = t('Uploaded · ', '已上传 · ') + re.sub(r' minutes? ', ' min ', elapsed)
        elif stamp(row.get('as_of')):
            when = t('Record from ', '数据来自 ') + age(row['as_of'], zh)
        context = t('Data and sync · ', '数据与同步 · ') + name
        hidden = ' hidden' if index else ''
        badge = f'<span class="lv">{level}</span>' if level else ''
        portraits.append(f'<div class="who" data-when="{when}" data-context="{context}"{hidden}>'
                         f'<span class="port">{icon(image, frame="face")}{badge}</span>'
                         f'<span><span class="nm">{name}</span><br><span class="cl {key if job else ""}">{job}</span></span></div>')
        buttons.append(f'<button aria-pressed="{"false" if index else "true"}" class="{"" if index else "now"}" '
                       f'data-index="{index}" title="{name} · {when}">{icon(image, frame="avatar")}'
                       f'<span><b class="{key if job else ""}{" full" if len(names[index] or "") > 15 else ""}">{name}</b><small>{detail}</small></span></button>')
    if not characters:
        portraits.append('<div class="who"><span class="port"><span class="q">?</span></span>'
                         f'<span class="nm">{t("Your character", "你的角色")}</span></div>')
    roster = ''
    if len(buttons) > 1:
        roster = (f'<svg class="fan" aria-hidden="true"></svg><div class="roster{" long" if len(buttons) > 6 else ""}" '
                  f'role="group" aria-label="{t("Characters on this computer", "这台电脑上的角色")}">{"".join(buttons)}</div>')
    gate, ai = ai_panel(facts, zh, csrf, site)
    first = [row.get('name') for row in characters]
    bar, sheets = catalog_panels(facts, zh, names, shared=bool(first) and first.count(first[0]) > 1,
                                 job=job_key(characters[0]) if characters else '',
                                 surname=characters[0].get('surname') if characters else None)
    stage = ['stage']
    if roster:
        stage.append('many')
    if not summary.get('apps') and not summary.get('readers'):
        stage.extend(['dead', 'half'])
    if facts.get('running') is False:
        stage.extend(['dim', 'asleep'])
    stage.append({'offline': 'cut', 'stopped': 'cut', 'no_ai': 'half', 'no_character': 'nog', 'unknown': '' if characters else 'nog'}.get(code, ''))
    beam = ''.join(f'<path class="{k} {k}{n}" data-curve="{n}" pathLength="500" d="{d}"/>'
                   for n, d in enumerate(('M0 82C45 112 95 112 140 84', 'M296 72C360 34 435 40 500 84'), 1)
                   for k in ('g', 'k', 'r'))
    chain = '<i class="ha"></i><i class="hb"></i>' if 'cut' in stage else '<i class="full"></i>'
    refresh = t('Refresh', '刷新')
    draft = escape(feedback(facts, zh, known[fault][0] if fault else code, synced))
    startup = {
        'Windows': t('Windows starts ForeverLink.exe at sign-in with the “Forever MCP Companion” task.',
                     '登录 Windows 时，「Forever MCP Companion」任务会启动 ForeverLink.exe。'),
        'macOS': t('At sign-in, macOS starts ForeverLink in the background.',
                   '登录 Mac 时，系统会在后台启动 ForeverLink。'),
    }.get(os, t('With startup enabled, the desktop app starts at sign-in.', '启用自动启动后，客户端会在登录时启动。'))
    if packaged:
        startup = t('ForeverLink starts at sign-in. To change that, open Windows Settings → Apps → Startup.',
                    '登录 Windows 时会启动 ForeverLink。想关闭的话，打开 Windows「设置」→「应用」→「启动」。')
    remove = {
        'Windows': t('Quit WoW. In Task Scheduler Library, end and delete “Forever MCP Companion”. Restart Windows, then remove the ForeverLink folder in Local AppData and the desktop shortcut.',
                     '退出游戏。在「任务计划程序库」中结束并删除「Forever MCP Companion」。重启 Windows 后，删除本地 AppData 中的 ForeverLink 文件夹和桌面快捷方式。'),
        'macOS': t('Quit WoW. In Finder, hold Option and choose Go → Library. Move LaunchAgents/local.forever-mcp.companion.plist to the Trash. Sign out and back in, then remove ForeverLink from Application Support and the desktop shortcut.',
                   '退出游戏。在访达中按住 Option，选择「前往」→「资源库」。将 LaunchAgents 中的 local.forever-mcp.companion.plist 移到废纸篓。注销并重新登录后，删除 Application Support 中的 ForeverLink 和桌面快捷方式。'),
    }.get(os, t('Turn off ForeverLink in your startup settings and remove the desktop app.', '在启动设置中关闭 ForeverLink，然后移除客户端。'))

    if facts.get('uninstall'):
        remove = {
            'Windows': t('Quit WoW. In Windows Settings → Apps, find ForeverLink and choose Uninstall.',
                         '退出游戏。打开 Windows「设置」→「应用」，找到 ForeverLink，点「卸载」。'),
            'macOS': t('Quit WoW, then click Remove. You choose what to delete before anything happens.',
                       '退出游戏，再点「卸载」。删除前可以选择要删哪些内容。'),
        }[os]
        if os == 'macOS':
            remove += (f'</p><form method="post" action="/uninstall"><input type="hidden" name="csrf" value="{csrf}">'
                       f'<button class="red s">{t("Remove", "卸载")}</button></form><p>')
    if packaged:
        remove += ' ' + t('The addon stays in the game.', '插件会留在游戏里。')
    by_hand = '' if facts.get('uninstall') and not packaged else '<p>' + t('To remove the addon, delete ForeverLink from the game’s Interface → AddOns folder.', '如需移除插件，请删除游戏目录下 Interface → AddOns 中的 ForeverLink 文件夹。') + '</p>'
    removal = f"""<details open><summary>{t('What starts at sign-in', '登录时会启动什么')}</summary>
<p>{startup} {t('The desktop app keeps running to sync game files and serve this page on this computer.', '客户端在后台运行，同步游戏文件，并在这台电脑上提供此页面。')}</p></details>
<details><summary>{t('How to remove ForeverLink', '如何卸载 ForeverLink')}</summary>
<p>{t('Removing ForeverLink keeps your cloud data and AI connections. To end them too, click the AI logo on the home page and choose Disconnect all first.', '卸载后，云端数据和 AI 连接仍会保留。想一起断开，请先在主页点 AI 图标，选择「断开全部连接」。')}</p>
<p>{remove}</p>{by_hand}</details>"""
    privacy = t('Connected AI apps can read your synced data. ForeverLink can’t control your character. The list of installed addons stays on this computer.',
                '已连接的 AI 应用可以读取同步的数据。ForeverLink 无法操作角色。已安装的插件列表仅保存在这台电脑上。')
    help_rows = []
    for image, label, dest in [
        ('trouble', t('No data or connection', '没有数据或连不上'), 'trouble'),
        ('link', t('Connect an AI', '怎么连接 AI'), '/guide#guide-assistant'),
        ('chat', t('What to ask', '可以问什么'), '/guide#guide-ask'),
        ('update', t('Update', '更新'), 'updates'),
        ('settings', t('Startup and removal', '开机启动和卸载'), 'startup'),
        ('mail', t('Email feedback', '发邮件反馈'), 'feedback'),
        ('privacy', t('What is never uploaded', '哪些内容不会上传'), 'private'),
        ('delete', t('Delete cloud account', '删除云端账号'), 'delete'),
    ]:
        body = icon(image, 'help') + f'<b>{label}</b>'
        help_rows.append(external(site + dest, body, 'row') if dest.startswith('/') else opener(dest, body))
    help_rows.append(opener('privacy', icon('privacy', 'help') + '<b>' + t('Privacy', '隐私') + '</b>'))
    links = ''.join(external(site + path, label) for path, label in [
        ('/guide', t('Guide', '使用指南')), ('#faq' if zh else '/#faq', t('FAQ', '常见问题')),
        ('/privacy', t('Privacy policy', '隐私政策')), ('/donate', t('Support us', '支持项目'))])
    links += external('https://github.com/hubeiqiao/foreverlink', t('Source code', '开源代码'))
    help_body = (f'<div class="gridx">{"".join(help_rows)}</div><div class="links">{links}'
                 f'<a href="/?refresh">{refresh}</a><span>{" · ".join(versions)}</span></div>')
    delete = (t('Permanently delete this cloud account, its synced data and all connections? Your game saves stay on this computer.',
                '永久删除此云端账号、同步的数据和全部连接？这台电脑上的游戏存档会保留。')
              + action_form('delete-account', csrf, t('Yes, delete permanently', '确认永久删除')))
    if not facts.get('target') and not summary:
        delete = t('No cloud account could be verified. Contact support@wowforeverlink.com for help.',
                   '暂时无法确认云端账号，请发邮件至 support@wowforeverlink.com 寻求帮助。')
    mail = f"""<div class="letter"><details><summary>{t('Included', '会附上')} · {' · '.join(versions)} · {os}</summary>
<textarea id="diagnostics" rows="7" aria-label="{t('Edit included details', '编辑附带信息')}" spellcheck="false" autocomplete="off">{draft}</textarea></details>
<textarea id="draft" rows="5" aria-label="{t('Your problem or idea', '你的问题或建议')}" autocomplete="off"
placeholder="{t('What went wrong, or what would you like?', '遇到了什么问题？或者想要什么功能？')}"></textarea></div>
<div class="acts"><a class="red" id="mail" href="mailto:support@wowforeverlink.com">{t('Open my email app', '打开邮件应用')}</a>
<button class="red grey" id="copy">{t('Copy', '复制')}</button><span>support@wowforeverlink.com</span></div>
<p id="result" role="status"></p>"""
    again = f'<a class="red" href="/?refresh">{t("Check again", "再检查一次")}</a>'
    setup = '' if packaged or os not in ('Windows', 'macOS') else external(
        download_url(os, zh), t('Download ForeverLink Setup', '下载 ForeverLink 安装程序'), 'red')
    write = opener('feedback', t('Write to us', '写信给我们'), 'red' if fault == 'unlinked' else 'red grey')
    trouble = ('<ol>' + ''.join(f'<li>{text}</li>' for text in known[fault][1]) + '</ol><div class="acts">'
               + {'unlinked': '', 'unreadable': setup}.get(fault, again) + write + '</div>')
    missing = step in ('game', 'addon') and setup
    for key, label, body in [
        ('addons', t('More addons, better answers', '装上插件，AI 知道得更多'), '<div class="gridx">' + (addon_rows(facts, zh) or unknown) + '</div>'),
        ('help', t('Need help?', '需要帮忙吗？'), help_body),
        ('startup', t('Startup and removal', '开机启动和卸载'), removal),
        ('updates', t('Updates', '更新'), ''.join(notices)),
        ('privacy', t('Privacy', '隐私'), privacy),
        ('delete', t('Delete cloud account', '删除云端账号'), delete),
        ('instructions', steps[step][0], f'{steps[step][1]} {steps["auto"]}<div class="acts">{missing or again}</div>'),
        ('trouble', known[fault][0], trouble),
        ('feedback', t('Write to us', '写信给我们'), mail),
    ]:
        sheets += panel(key, label, body, zh)
    message = t('Could not complete the request. Refresh and try again.', '操作未完成，请刷新后重试。')
    error_html = f'<p role="alert">{message}</p>' if error else ''
    icon_src = asset('public/icon.png', 'image/png')
    css = CSS.replace('@HERO@', asset('site/assets/hero.jpg', 'image/jpeg')).replace('@FONT@', asset(
        'site/assets/cinzel.woff2', 'font/woff2')).replace('@ICON@', icon_src)
    if zh:
        css = CHINESE_FONT + css
    window = ''
    if os == 'Windows':
        window = OUTSIDE + f"""
outside(url => fetch('/open', {{ method: 'POST', body: new URLSearchParams({{ csrf: '{csrf}', url }}) }}))
const grow = Math.max(1, Math.min(screen.availWidth * .85 / {PAGE[0]}, screen.availHeight * .9 / {PAGE[1]}, 1.6))
size(Math.round({PAGE[0]} * grow) + {FRAME[0]}, Math.round({PAGE[1]} * grow) + {FRAME[1]})
""" + one_window(zh)
    # One line says what to do next. The label only explains a sync state.
    here = '' if code in ('no_ai', 'no_character') else f'<span class="from">{t("This computer", "这台电脑")}</span>'
    return f"""<!doctype html><html lang="{lang}"><head><meta name="google" content="notranslate">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="img-src 'self' data:">
<title>ForeverLink</title>{APP_ICON}<style nonce="{nonce}">{css}</style><script nonce="{nonce}">
function fitPage() {{
  const scale = Math.max(1, Math.min(innerWidth / {PAGE[0]}, innerHeight / {PAGE[1]}, 1.75))
  document.documentElement.style.setProperty('--zoom', scale.toFixed(3))
}}
fitPage()
</script></head><body>
<main id="home" data-status="{code}">{error_html}<div class="f"><div class="plate">ForeverLink</div>
<div class="{' '.join(stage)}">{''.join(portraits)}
<div class="beam"><svg viewBox="0 0 500 160" preserveAspectRatio="none" aria-hidden="true">{beam}</svg>
<span class="pc"><svg viewBox="0 0 156 132" aria-hidden="true"><defs><linearGradient id="bz" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#f3cf86"/><stop offset=".45" stop-color="#8a6230"/><stop offset=".6" stop-color="#4a3113"/><stop offset="1" stop-color="#c99a50"/></linearGradient><radialGradient id="sc"><stop stop-color="#17444a"/><stop offset="1" stop-color="#050d10"/></radialGradient></defs><path d="M62 100h32l6 20H56zM40 118h76l8 12H32z" fill="url(#bz)" stroke="#0a0603" stroke-width="2.500"/><rect x="3" y="3" width="150" height="98" rx="8" fill="url(#bz)" stroke="#0a0603" stroke-width="3"/><rect x="13" y="12" width="130" height="80" rx="4" fill="url(#sc)" stroke="#0a0603" stroke-width="2.500"/><path d="M8 3l5 5-5 5-5-5zM148 3l5 5-5 5-5-5z" fill="#48cfc4" stroke="#f3d08a"/></svg>{chain}</span></div>{gate}
<div class="say">{here}<h1 role="status">{title}</h1>{action}</div>
{roster}</div><div class="barx{'' if characters else ' off'}">{bar}</div></div>
<nav class="tabs"><a class="on" href="/?refresh" aria-current="page" title="{refresh}">{t('Home', '主页')}</a>
{opener('addons', t('Addons', '插件'), 'tab')}{opener('help', t('Help', '帮助'), 'tab')}{'' if facts.get('deleted') else language_menu(zh)}</nav>
<p id="failure" role="alert" hidden>{message}</p></main>{ai}{sheets}{end}
<script nonce="{nonce}">{SCRIPT}{window}</script></body></html>"""


PAGE = 1160, 740  # Fits #home with its padding. A larger window shows the same page larger.
FRAME = 16, 60  # What Windows draws around it.


def window_size(width, height):
    """The window for a screen with this much free room. installer/window-macos.m and the script below do the same."""
    scale = max(1, min(width * .85 / PAGE[0], height * .9 / PAGE[1], 1.6))
    return tuple(min(round(page * scale) + frame, room) for page, frame, room in zip(PAGE, FRAME, (width, height)))



# Edge shows the app's window on Windows, but the player is signed in to AI apps in the default browser.
# A browser tab never matches, and if the app does not answer, the link opens as usual.
OUTSIDE = r"""
const standalone = matchMedia('(display-mode: standalone)').matches
// Edge gives an app window the size of the last one, whatever it was asked for. The player can change it afterwards.
function size(width, height) {
  width = Math.min(width, screen.availWidth)
  height = Math.min(height, screen.availHeight)
  if (!standalone || sessionStorage.sized) return
  sessionStorage.sized = 1
  if (Math.max(Math.abs(outerWidth - width), Math.abs(outerHeight - height)) < 40) return
  moveTo(screen.availLeft + (screen.availWidth - width) / 2, screen.availTop + (screen.availHeight - height) / 2)
  resizeTo(width, height)
}
function outside(send) {
  if (standalone) document.addEventListener('click', async event => {
    const url = event.target.closest('a[href^="https:"]')?.getAttribute('href')
    if (!url) return
    event.preventDefault()
    try { if ((await send(url)).ok) return } catch {}
    window.open(url, '_blank', 'noopener,noreferrer')
  })
}"""

# The player's newest app window stays and an older one closes, as in installer/window-macos.m. The pages tell each other
# inside the browser. Every window keeps the time it opened, so of two that open together exactly one closes. A browser
# tab takes no part, and neither does the setup window, which has another address. A browser closes a window for its page
# only while that window has no earlier page, so an app window replaces its page instead of adding one.
MOVE = "matchMedia('(display-mode: standalone)').matches ? 'replace' : 'assign'"
ONE_WINDOW = r"""
if (matchMedia('(display-mode: standalone)').matches) {
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href^="/"]')
    if (link && !event.defaultPrevented) { event.preventDefault(); location.replace(link.getAttribute('href')) }
  })
  const opened = Number(sessionStorage.opened ||= Date.now() + Math.random())
  const others = new BroadcastChannel('window')
  others.onmessage = ({data}) => {
    if (data < opened) others.postMessage(opened)
    if (!(data > opened) || [...document.querySelectorAll('textarea')].some(field => field.value !== field.defaultValue)) return
    window.close()
    // The browser keeps a window that went through several pages.
    setTimeout(() => {
      replaced = true
      expire()
      document.querySelector('.over p').textContent = MESSAGE
    }, 1000)
  }
  others.postMessage(opened)
}"""


def one_window(zh):
    message = '请使用新打开的 ForeverLink 窗口，这个可以关掉。' if zh else 'Use the newer ForeverLink window. You can close this one.'
    return ONE_WINDOW.replace('MESSAGE', json.dumps(message, ensure_ascii=False))


SCRIPT = r"""
const $ = selector => document.querySelector(selector)
const all = selector => document.querySelectorAll(selector)
const zh = document.documentElement.lang === 'zh-CN'
const roster = $('.roster'), fan = $('.fan'), statusLine = $('.say h1')
const common = statusLine.textContent
const tablet = matchMedia('(min-width:521px) and (max-width:820px)')
function positionBeams() {
  // The tablet stage scales while the portrait, computer and logo stay fixed in size.
  if (!$('.beam')) return
  const beam = $('.beam>svg').getBoundingClientRect()
  const x = edge => (edge - beam.left) * 500 / beam.width
  const pc = $('.pc svg').getBoundingClientRect()
  const portrait = $('.who:not([hidden]) .port').getBoundingClientRect()
  const logo = $('.gate>.lg').getBoundingClientRect()
  const curves = [
    [x(portrait.right + 5), x(pc.left - 4), 122],
    [x(pc.right + 4), x(logo.left - 5), 8]
  ]
  curves.forEach(([start, end, bend], i) => {
    for (const path of all('[data-curve="' + (i+1) + '"]')) {
      path.dataset.original ||= path.getAttribute('d')
      path.setAttribute('d', tablet.matches
        ? 'M'+start+' 78Q'+(start+end)/2+' '+bend+' '+end+' 78'
        : path.dataset.original)
    }
  })
}
function drawLines() {
  if (!fan || !fan.clientWidth) return
  const stage = fan.getBoundingClientRect(), pc = $('.pc svg').getBoundingClientRect()
  const box = roster.getBoundingClientRect()
  const start = box.right - stage.left + 3, end = pc.left - stage.left - 5
  const mid = (start + end) / 2, y = pc.top - stage.top + pc.height * .36
  fan.replaceChildren()
  fan.setAttribute('viewBox', '0 0 ' + stage.width + ' ' + stage.height)
  for (const button of roster.children) {
    const rect = button.getBoundingClientRect()
    const center = rect.top + rect.height / 2
    if (center < box.top + 10 || center > box.bottom - 10) continue
    const top = center - stage.top
    for (const k of button.classList.contains('now') ? ['g g1', 'k k1', 'r r1'] : ['o']) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      path.setAttribute('d', 'M'+start+' '+top+'C'+mid+' '+top+' '+mid+' '+y+' '+end+' '+y)
      path.setAttribute('pathLength', '500')
      path.setAttribute('class', k)
      fan.append(path)
    }
  }
}
function choose(index) {
  all('.who').forEach((portrait, i) => { portrait.hidden = i !== index })
  all('.roster button').forEach((button, i) => {
    button.classList.toggle('now', i === index)
    button.setAttribute('aria-pressed', String(i === index))
  })
  document.body.classList.toggle('alternate', index !== 0)
  const portrait = $('.who:not([hidden])')
  if (portrait.dataset.context) {
    statusLine.textContent = common || portrait.dataset.when
    for (const line of all('.selection')) {
      line.textContent = portrait.dataset.context + (index ? ' · ' + portrait.dataset.when : '')
    }
  }
  drawLines()
}
if (roster) {
  roster.addEventListener('scroll', drawLines, {passive:true})
  roster.addEventListener('click', event => {
    const button = event.target.closest('button')
    if (button) choose(Number(button.dataset.index))
  })
  new ResizeObserver(drawLines).observe(roster)
}
addEventListener('resize', () => { fitPage(); positionBeams(); drawLines() })
// Safari’s engine answers the width question only after the resize event.
tablet.addEventListener('change', positionBeams)
choose(0)
positionBeams()
// Observe the frame because the image is hidden until it has decoded.
// Closed sheets, rows below the fold and hidden portraits make no requests.
const pictures = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    if (!isIntersecting) continue
    pictures.unobserve(target)
    const img = target.querySelector('img[data-src]')
    img.onload = () => img.classList.add('ready')
    img.onerror = () => img.remove()
    img.src = img.dataset.src
    delete img.dataset.src
  }
})
for (const img of all('.art img[data-src]')) pictures.observe(img.parentElement)
const draft = $('#draft'), result = $('#result'), mail = $('#mail')
document.addEventListener('click', event => {
  const open = event.target.closest('[data-open]')
  if (open) {
    const dialog = document.getElementById(open.dataset.open)
    dialog.showModal()
    dialog.querySelector('.body').scrollTop = 0
    if (dialog.id === 'feedback') draft.focus()
  }
  if (event.target.closest('[data-close]')) event.target.closest('dialog').close()
  if (event.target.matches('dialog')) {
    const box = event.target.getBoundingClientRect()
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) event.target.close()
  }
})
// Keep failed actions on the page so the player can see the error and retry.
document.addEventListener('submit', async event => {
  event.preventDefault()
  const form = event.target, button = event.submitter
  const body = new URLSearchParams(new FormData(form))
  body.set('confirm', 'yes')
  if (button) button.disabled = true
  try {
    const response = await fetch(form.action, {method:'POST', body, redirect:'manual'})
    if (response.type !== 'opaqueredirect') throw Error()
    location.replace('/')
  } catch {
    for (const dialog of all('dialog[open]')) dialog.close()
    $('#failure').hidden = false
    if (button) button.disabled = false
  }
})
const diagnostics = $('#diagnostics')
const message = () => [draft.value, diagnostics.value].filter(Boolean).join('\n\n')
function updateDraft() {
  const url = 'mailto:support@wowforeverlink.com?subject=' + encodeURIComponent(zh ? 'ForeverLink 反馈' : 'ForeverLink feedback') +
              '&body=' + encodeURIComponent(message())
  mail.href = url.length <= 1900 ? url : '#draft'
  mail.setAttribute('aria-disabled', String(url.length > 1900))
  result.textContent = url.length <= 1900 ? '' : zh ? '内容过长，请复制到邮件应用中。' : 'Message too long for an email link. Copy it into your email app.'
}
draft.addEventListener('input', updateDraft)
diagnostics.addEventListener('input', updateDraft)
updateDraft()
$('#copy').onclick = async () => {
  try { await navigator.clipboard.writeText(message()) }
  catch {
    const text = document.createElement('textarea')
    text.value = message()
    text.setAttribute('aria-label', zh ? '完整邮件' : 'Full message')
    $('#feedback .body').append(text)
    text.select()
    if (document.execCommand('copy')) text.remove()
    else {
      result.textContent = zh ? '请在文本菜单中选择复制。' : 'Select Copy in the text menu.'
      return
    }
  }
  result.textContent = zh ? '已复制' : 'Copied'
}
"""


# The Chinese game client is set in an Arphic Kai face. Arphic's free Kai is the same design, drawn like the game:
# never thickened, with a hard shadow. Latin letters and digits keep the page's own faces.
CHINESE_FONT = ('@font-face{font-family:Kai;src:url(/kai.ttf);unicode-range:U+2010-2027,U+3000-303F,U+4E00-9FFF,U+FF00-FFEF}'
                ':root{font-synthesis:none}')

# Shared by every ForeverLink window and page.
THEME = r"""
@font-face{font-family:Cinzel;src:url(@FONT@);font-weight:400 900}
:root{color-scheme:dark;--gold:#ffd24a;--ink:#f7ead0;--soft:#cdb98f;--teal:#5fe6d8;--kai:Kai,"Kaiti SC",STKaiti,KaiTi,"KaiTi_GB2312","Songti SC",SimSun;--h:Cinzel,var(--kai),serif;font:1.06rem/1.25 "Palatino Linotype",Palatino,"Book Antiqua",var(--kai),Georgia,serif;
--stone:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'%3E%3Cfilter id='n' x='0' y='0' width='100%25' height='100%25'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.12 .16' numOctaves='4' seed='8' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .55 0 0 0 0 .45 0 0 0 0 .33 .3 .16 0 0 -.12'/%3E%3C/filter%3E%3Crect width='300' height='300' filter='url(%23n)'/%3E%3C/svg%3E");
--frame:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cg fill='none'%3E%3Crect x='7' y='7' width='106' height='106' stroke='%23080502' stroke-width='14'/%3E%3Crect x='7' y='7' width='106' height='106' stroke='%235b3f1c' stroke-width='10'/%3E%3Crect x='5' y='5' width='110' height='110' stroke='%23c1924a' stroke-width='2.500'/%3E%3Crect x='8.500' y='8.500' width='103' height='103' stroke='%238a6230' stroke-width='2'/%3E%3Crect x='11.500' y='11.500' width='97' height='97' stroke='%23e8bf72' stroke-width='1.200'/%3E%3C/g%3E%3Cg id='c' stroke='%23080502' stroke-width='1.500'%3E%3Cpath d='M1 1h31l-6 9-9 3-4 4-3 9-9 6z' fill='%23a0733a'/%3E%3Cpath d='M119 1H88l6 9 9 3 4 4 3 9 9 6z' fill='%23a0733a'/%3E%3Cpath d='M1 119h31l-6-9-9-3-4-4-3-9-9-6z' fill='%2374502a'/%3E%3Cpath d='M119 119H88l6-9 9-3 4-4 3-9 9-6z' fill='%2374502a'/%3E%3C/g%3E%3Cg fill='%2348cfc4' stroke='%23f3d08a' stroke-width='1.500'%3E%3Cpath d='M10 4l6 6-6 6-6-6zM110 4l6 6-6 6-6-6zM10 104l6 6-6 6-6-6zM110 104l6 6-6 6-6-6z'/%3E%3C/g%3E%3C/svg%3E")}
*{box-sizing:border-box}[hidden]{display:none!important}body{zoom:var(--zoom,1);margin:0;min-height:calc(100vh/var(--zoom,1));color:var(--ink);background:radial-gradient(ellipse at 50% 30%,rgba(10,30,36,.3),#040303 78%),var(--stone),#120d08}
button,textarea,select{font:inherit;color:inherit}button{cursor:pointer;border:0;background:none;padding:0}a{color:inherit;text-decoration:none}
:focus-visible{outline:2px solid #fff3c4;outline-offset:3px}
"""
CSS = THEME + r"""/* bronze window */
.f{position:relative;border:18px solid transparent;border-image:var(--frame) 36/27px;background:var(--stone) padding-box,linear-gradient(#33261a,#1a120b) padding-box;filter:drop-shadow(0 22px 40px #000)}
#home{max-width:69rem;min-height:calc(100vh/var(--zoom,1));margin:0 auto;padding:34px 16px 24px;display:flex;flex-direction:column;justify-content:center}
.plate{position:absolute;z-index:3;left:50%;top:-38px;transform:translateX(-50%);min-width:300px;height:46px;padding:0 44px;display:grid;place-items:center;font:700 1.3rem/1 var(--h);color:var(--gold);text-shadow:0 2px 2px #000;white-space:nowrap;background:linear-gradient(#6d4c22,#352210 55%,#4b3216);clip-path:polygon(22px 0,calc(100% - 22px) 0,100% 50%,calc(100% - 22px) 100%,22px 100%,0 50%)}
.plate:before{content:"";position:absolute;inset:3px;z-index:-1;background:linear-gradient(#2c1d0f,#120b06);clip-path:inherit}
/* portal stage */
.stage{position:relative;height:462px;overflow:hidden;background:url(@HERO@) 0 0/100% auto #061015;box-shadow:inset 0 0 0 2px #000,inset 0 0 70px rgba(0,0,0,.75)}
.stage:after{content:"";position:absolute;inset:auto 0 0;height:90px;background:linear-gradient(transparent,rgba(5,4,3,.85));pointer-events:none}
.who{position:absolute;left:8%;top:42px;width:210px;display:grid;justify-items:center;gap:12px;text-align:center}
  .port{position:relative;width:148px;height:148px;border-radius:50%;padding:17px;background:conic-gradient(from 210deg,#6b4a20,#f3cf86,#8d6530,#4a3113,#c99a50,#f8dc9d,#7a5526,#6b4a20);box-shadow:0 0 0 3px #0a0603,0 0 0 5px #8a6230,0 14px 30px #000,0 0 50px rgba(255,200,90,.28)}
.port img,.port .q{width:100%;height:100%;border-radius:50%;display:block;box-shadow:0 0 0 3px #0a0603}
.port:after{content:"";position:absolute;inset:17px;border-radius:50%;box-shadow:inset 0 0 22px rgba(0,0,0,.85)}
.lv{position:absolute;z-index:2;left:-2px;bottom:4px;width:50px;height:50px;border-radius:50%;display:grid;place-items:center;font:700 1.15rem/1 var(--h);color:var(--gold);background:radial-gradient(circle at 40% 30%,#4c3517,#150d06);box-shadow:0 0 0 3px #d5a75a,0 0 0 5px #0a0603}
.nm{font:700 1.5rem/1.2 var(--h);color:var(--gold);text-shadow:0 2px 3px #000,0 0 12px #000}
.cl{font-size:1rem;color:#abd473;text-shadow:0 1px 3px #000;font-weight:600}
.asleep .port img{filter:grayscale(.85) brightness(.55)}
.q{display:grid!important;place-items:center;background:radial-gradient(#2c2115,#0b0704);font:700 4.500rem/1 var(--h);color:#8d7a55}
.gate{position:absolute;left:82.300%;top:112px;transform:translateX(-50%);width:180px;display:grid;justify-items:center;gap:6px;text-align:center}
.gate>svg,.gate>.lg{width:78px;height:78px;color:#fff;filter:drop-shadow(0 0 14px #42e8d8) drop-shadow(0 3px 5px #003);margin-bottom:10px}
.gate .nm{color:#fff}
.gate .cl{color:#e6fffb}
.dead .gate svg{color:#8b948f;filter:none;opacity:.55}
.dead .gate .nm{color:#b9b4a4}
.gate .also{display:flex;gap:9px;margin-top:3px}
.gate .also .lg{width:30px;height:30px;padding:5px;border-radius:50%;background:rgba(3,18,22,.82);box-shadow:0 0 0 1.500px #9adfd8}
.gate .also svg{width:100%;height:100%;filter:none;margin:0}
.lg{display:grid;place-items:center;flex:none}
.lg svg,.lg img{display:block;width:100%;height:100%;object-fit:contain}
.row .lg{width:56px;height:56px;padding:11px;border-radius:7px;background:radial-gradient(#26343a,#0b1114);box-shadow:inset 0 0 0 2px #8a6230,0 0 0 2px #080502}
.sub{font:700 1.1rem/1 var(--h);color:var(--gold);margin:22px 4px 12px}
.ais{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.ais .row{flex-direction:column;justify-content:center;text-align:center;gap:9px;padding:13px 6px}
.ais .row div{flex:none}
.gate:hover>svg{filter:drop-shadow(0 0 24px #8dfff3)}
.who:hover .port{filter:brightness(1.12)}
.beam{position:absolute;left:26.500%;width:49.500%;top:38px;height:180px}
.beam svg{width:100%;height:100%;overflow:visible}
.beam>svg path{fill:none;stroke-linecap:round;vector-effect:non-scaling-stroke}
.g{stroke:#37dccc;stroke-width:18;opacity:.32;filter:blur(7px)}
.k{stroke:#7ff5ea;stroke-width:4}
.r{stroke:#fff;stroke-width:6;stroke-dasharray:30 470;animation:r 2.6s linear infinite;filter:drop-shadow(0 0 5px #fff)}@keyframes r{from{stroke-dashoffset:500}to{stroke-dashoffset:0}}
.say{position:absolute;z-index:2;left:26%;width:44%;top:210px;display:grid;justify-items:center;gap:4px;text-align:center}
.many .say{left:29.5%;width:37%}
.say .red{margin-top:12px}
.say p{margin:4px 0 0;font-size:1rem;line-height:1.4;color:#e6dcc4;text-shadow:0 1px 3px #000,0 0 10px #000;text-wrap:balance}
.say h1{margin:0;font:800 1.6rem/1.15 var(--h);color:#fff1c9;text-shadow:0 2px 3px #000,0 0 16px #000;text-wrap:balance}
.pc{position:absolute;left:43.500%;top:50%;width:156px;margin:-66px -78px;filter:drop-shadow(0 10px 14px #000)}
.pc svg{display:block;width:100%;height:auto;overflow:visible}
.pc i{background-image:url(@ICON@);position:absolute;left:50%;top:51px;width:78px;height:78px;margin:-39px}
.dim .k1,.nog .k1,.nog .k2,.half .k2{stroke:#577d79}
.dim .g1,.dim .r1,.nog .g,.nog .r,.half .g2,.half .r2,.cut .g2,.cut .r2{display:none}
.half .k2{stroke-dasharray:3 13}
.cut .k2{stroke:#ff6a3c;stroke-dasharray:3 13}
.nog .pc i{filter:saturate(.35) brightness(.7)}
.from{font:700 1.2rem/1.1 var(--h);color:var(--gold);text-shadow:0 2px 3px #000}
/* red button */
.red{min-height:46px;padding:8px 30px;font:700 1.08rem/1.2 var(--h);color:var(--gold);text-shadow:0 1px 2px #000;background:linear-gradient(#c22a14,#8a1408 48%,#5e0b04 52%,#8d1a0c);border-radius:5px;box-shadow:inset 0 1px 0 #f5835f,inset 0 0 0 1px #3a0702,0 0 0 2px #1a0d05,0 0 0 4px #b98a45,0 0 0 5px #160c04,0 6px 14px #000}
.red:hover{filter:brightness(1.2);color:#fff}
.red:active{transform:translateY(1px)}
.red.s{min-height:36px;padding:5px 16px;font-size:.95rem;box-shadow:inset 0 1px 0 #f5835f,0 0 0 1px #1a0d05,0 0 0 2px #b98a45}
.grey{background:linear-gradient(#5b4c37,#33291c 50%,#241c12 52%,#3c3020);box-shadow:inset 0 1px 0 #92805f,0 0 0 1px #1a0d05,0 0 0 2px #8a6c3d;color:#ecd9ae}
/* action bar */
.barx{display:flex;justify-content:center;gap:36px;padding:18px 12px 14px;background:linear-gradient(rgba(255,214,140,.07),transparent 30%);border-top:3px solid #8a6230;box-shadow:inset 0 2px 0 #0a0603}
.sl{width:110px;display:grid;justify-items:center;gap:7px;font:700 1.12rem/1.1 var(--h);color:var(--gold);text-shadow:0 1px 2px #000}
.ic{position:relative;display:block;width:70px;height:70px;padding:4px;border-radius:7px;background:linear-gradient(145deg,#f0cc85,#7c5829 40%,#3f2a10 60%,#b98a45);box-shadow:0 0 0 2px #080502,0 5px 10px #000;flex:none}
.ic img{display:block;width:100%;height:100%;border-radius:4px;box-shadow:0 0 0 1.500px #080502}
.ic:after{content:"";position:absolute;inset:4px;border-radius:4px;box-shadow:inset 0 1px 2px rgba(255,255,255,.5),inset 0 -8px 12px rgba(0,0,0,.35)}
.sl:hover .ic:after,.row:is(a,button):hover .ic:after{background:rgba(255,240,170,.22);box-shadow:inset 0 0 10px #ffe9a0}
.sl:hover{color:#fff}
.off .ic img{filter:grayscale(1) brightness(.5)}
/* tabs hang under the window */
.tabs{position:relative;z-index:1;display:flex;gap:6px;padding:0 34px;margin-top:-3px}
.tabs :is(button,a){min-width:112px;height:42px;padding:0 20px;font:700 1rem/1 var(--h);color:var(--gold);text-shadow:0 1px 2px #000;background:linear-gradient(#1d140b,#3b2913);border-radius:0 0 12px 12px;box-shadow:inset 0 0 0 2px #8a6230,inset 0 0 0 3px #0a0603,0 5px 10px #000}
.tabs :is(button,a):hover{filter:brightness(1.35)}
.lang{position:relative;overflow:hidden;display:grid;place-items:center;width:52px;height:42px;color:var(--gold);cursor:pointer}
.lang svg{width:24px;fill:none;stroke:currentColor;stroke-width:1.7;filter:drop-shadow(0 1px 1px #000)}
.lang select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;font-size:1rem}.lang option{color:#f3e3c0;background:#1d140b}
.lang:hover{color:#fff}.lang:focus-within{outline:2px solid #fff3c4;outline-offset:3px}
.tabs .lang{background:linear-gradient(#1d140b,#3b2913);border-radius:0 0 12px 12px;box-shadow:inset 0 0 0 2px #8a6230,inset 0 0 0 3px #0a0603,0 5px 10px #000}
.tabs .on{color:#fff;background:linear-gradient(#33230f,#6b4a20);height:47px}
.tabs .lang{margin-left:auto}
/* sheets */
dialog{outline:0!important;color:var(--ink);width:min(47rem,calc(calc(100vw/var(--zoom,1)) - 20px));max-height:calc(calc(100vh/var(--zoom,1)) - 20px);padding:26px 22px 22px;margin:auto;overflow:visible}dialog::backdrop{background:rgba(0,0,0,.72)}dialog .body{max-height:calc(calc(100vh/var(--zoom,1)) - 130px);overflow:auto;padding:4px}
.x{position:absolute;z-index:4;right:-12px;top:-12px;width:42px;height:42px;padding:0;min-height:0;font:900 1.1rem/1 Georgia,serif}
.gridx{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.row{display:flex;align-items:center;gap:14px;padding:11px 13px;text-align:left;background:linear-gradient(rgba(0,0,0,.52),rgba(0,0,0,.34));box-shadow:inset 0 0 0 1px rgba(210,165,90,.4),inset 0 2px 8px #000;border-radius:6px;min-height:78px}
.row .ic{width:56px;height:56px;padding:3px}
.row div{flex:1;min-width:0}
.row b{display:block;font:700 1.12rem/1.2 var(--h);color:var(--gold)}
.row small{display:block;font-size:1.02rem;line-height:1.2;color:var(--ink);opacity:.86}
.row .t{color:#48f04c;opacity:1}
.row .t.stay{color:#ff9b52}
.row:is(a,button):hover{background:rgba(120,82,30,.45)}
.row .ok{flex:none;font:900 1.5rem/1 system-ui;color:#48f04c}
.links{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:14px;font-size:1.02rem;color:var(--soft)}
.links a:hover{color:#fff;text-decoration:underline}
/* parchment letter */
.letter{color:#3a230d;background:var(--stone),radial-gradient(ellipse at 50% 40%,#ecd6a3,#d0ac6b 75%,#a97f43);padding:22px 24px;border-radius:3px;box-shadow:inset 0 0 40px rgba(90,50,10,.55),0 0 0 2px #1a0e05}
.letter textarea{display:block;width:100%;min-height:10.500rem;border:0;border-bottom:1px solid rgba(80,45,10,.4);background:repeating-linear-gradient(transparent 0 33px,rgba(80,45,10,.22) 33px 34px);line-height:34px;font-size:1.08rem;resize:vertical;color:#2c1908;outline-offset:6px}
.letter textarea:focus-visible{outline-color:#7a4c17}
.letter textarea::placeholder{color:#6b4a24;opacity:1}
.letter p{margin:12px 0 0;font-size:.95rem}
.over p[role=alert]+.red{margin-top:18px}
ol{margin:0;padding-left:1.5em;display:grid;gap:9px}
.acts{display:flex;flex-wrap:wrap;gap:16px;align-items:center;margin:20px 6px 4px}
.acts span{color:var(--soft);font-size:.95rem}
.roster{position:absolute;z-index:3;left:22px;top:24px;width:282px;max-height:414px;overflow:auto;scrollbar-width:thin;scrollbar-color:#8a6230 transparent;padding:6px;border-radius:8px;background:linear-gradient(90deg,rgba(6,9,11,.86),rgba(6,12,15,.62));box-shadow:inset 0 0 0 1px #5e431f,0 0 0 2px rgba(0,0,0,.75),0 10px 26px rgba(0,0,0,.55)}
.roster button{position:relative;display:flex;align-items:center;gap:13px;width:100%;height:66px;padding:0 12px 0 9px;text-align:left;border-radius:5px;color:var(--ink)}
.roster button+button:before{content:"";position:absolute;left:10px;right:10px;top:0;height:1px;background:linear-gradient(90deg,transparent,rgba(199,154,85,.32),transparent)}
.roster .avatar{width:46px;height:46px;border-radius:5px;box-shadow:0 0 0 2px #0a0603,0 0 0 3px #8a6230;flex:none}
.roster b{display:block;font:700 1.08rem/1.25 var(--h);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px;text-shadow:0 1px 2px #000}
.roster b.full{font-size:.93rem;line-height:1.15;white-space:normal;overflow-wrap:anywhere}
.roster small{display:block;font-size:1rem;line-height:1.2;color:#cfc4ab}
.roster button:hover{background:rgba(255,210,74,.07)}
.roster.long button{height:61px}
.roster .now{background:linear-gradient(90deg,rgba(255,196,40,.30),rgba(255,196,40,.06));box-shadow:inset 0 0 0 1px #c99a35}
.roster .now .avatar{box-shadow:0 0 0 2px #0a0603,0 0 0 4px #ffd24a,0 0 14px rgba(255,180,0,.6)}
.roster .now:before,.roster .now+button:before{display:none}
.fan{position:absolute;inset:0;width:100%;height:100%;z-index:1;pointer-events:none}
.fan path{fill:none;stroke-linecap:round}
.fan .o{stroke:#5fb9b0;stroke-width:1.6;opacity:.42}
.many .beam .g1,.many .beam .k1,.many .beam .r1{display:none}
.many .who{display:none}
@media(max-width:820px){#home{padding:34px 4px 20px}
.plate{min-width:210px;font-size:1.05rem;padding:0 30px}
.stage{height:430px;background-size:auto 430px;background-position:-390px 0}
.who{left:0;width:138px;top:48px}
.port{width:112px;height:112px;padding:9px}
.port:after{inset:9px}
.lv{width:38px;height:38px;font-size:.95rem}
.gate{left:auto;right:0;transform:none;width:130px;top:84px}
.gate svg{width:60px;height:60px}
.nm{font-size:1.2rem}
.beam{left:36%;width:32%;top:60px;height:100px}
.pc{left:50%;width:78px;margin:-33px -39px}
.pc i{top:26px;width:40px;height:40px;margin:-20px}
.say,.many .say{left:8px;right:8px;width:auto;top:226px}
.many .who{display:grid}
.many .beam .k1{display:inline}
.many .beam .g1,.many .beam .r1{display:inline}
.fan{display:none}
.roster{left:8px;right:8px;width:auto;top:auto;bottom:10px;display:flex;overflow:auto}
.roster button{width:auto;flex:none;height:58px;gap:9px}
.roster button+button:before{display:none}
.roster .avatar{width:38px;height:38px}
.roster b{max-width:92px;font-size:1rem}
.ais{grid-template-columns:repeat(2,1fr)}
.say h1{font-size:1.35rem}
.barx{display:grid;grid-template-columns:repeat(3,1fr);gap:16px 4px;padding:20px 4px 12px}
.sl{width:auto}
.ic{width:58px;height:58px}
.gridx{grid-template-columns:1fr}
.tabs{padding:0 18px}
.tabs :is(button,a){min-width:0;padding:0 14px}dialog{padding:22px 8px 14px}}
@media(prefers-reduced-motion:reduce){.r{animation:none;display:none}}

.plate{margin:0}
h1,h2,b,small,.row,.acts,.links,.nm,.who>span,details{overflow-wrap:anywhere;min-width:0}
.tabs a,.red{display:inline-grid;place-items:center;text-align:center}
.tabs .lang{margin-left:auto}
.tabs .on:hover,.links a:hover,.link:hover,summary:hover{color:white;text-decoration:underline}
.tabs{flex-wrap:wrap}
.slot{position:relative}
.roster button>span:last-child{min-width:0}
.roster button:focus-visible,.row:focus-visible{outline-offset:-3px}
.roster button{min-height:66px;height:auto;padding-block:7px}
.roster.long button{min-height:61px;height:auto}
.roster .avatar{display:grid;flex:none}
.art{display:grid;place-items:stretch}
.art>*{grid-area:1/1;display:block;width:100%;height:100%;border-radius:inherit}
.art svg{background:radial-gradient(#324c50,#112126);color:#f4cf7d;padding:14%;box-shadow:inset 0 0 0 2px #110901}
.art img:not(.ready),.alternate .first{display:none}
.art:has(.ready) svg{visibility:hidden}
.face{width:100%;height:100%;border-radius:50%}
.port .face img{border-radius:50%}
.ic svg{border-radius:4px}
.pc{z-index:2}
.pc i{background-position:center;background-size:contain;background-repeat:no-repeat}
.pc .ha{clip-path:polygon(0 0,100% 0,0 100%);transform:translate(-7px,-7px)}
.pc .hb{clip-path:polygon(100% 0,100% 100%,0 100%);transform:translate(7px,7px)}
.dead .gate>.lg{filter:grayscale(1);opacity:.68}
.stage.dead:before{content:"";position:absolute;inset:0;backdrop-filter:grayscale(1) brightness(.48);mask-image:radial-gradient(ellipse 22% 54% at 83% 45%,black 48%,transparent 90%)}
.MAGE{color:#69ccf0}.PRIEST{color:white}.HUNTER{color:#abd473}.WARRIOR{color:#d7ab84}.DRUID{color:#ff962e}
.ROGUE{color:#fff569}.SHAMAN{color:#71baff}.WARLOCK{color:#b2a1e1}.PALADIN{color:#f58cba}
.say .red{max-width:100%}
.gate{z-index:2}
.gate>.lg{font:800 2rem var(--h)}
.gate .also{align-items:center}
.gate .also .lg{font:700 .75rem system-ui}
.gate:hover>.lg{filter:drop-shadow(0 0 18px #8dfff3)}
.row .red{flex:none}
.row>.art{flex:none}
.ais .row b{font-size:1rem}
dialog.f{position:fixed;max-height:calc(calc(100dvh/var(--zoom,1)) - 52px);margin:auto;top:14px}
dialog .body{max-height:calc(calc(100dvh/var(--zoom,1)) - 145px);overscroll-behavior:contain;padding:7px;overflow-wrap:anywhere}
dialog .plate{max-width:calc(100% - 42px);min-width:min(280px,80%);height:auto;min-height:46px;white-space:normal;text-align:center;line-height:1.2;width:max-content;padding:7px 28px}
dialog .x{min-height:0}
dialog p:first-child{margin-top:0}
dialog .gridx{grid-template-columns:repeat(2,minmax(0,1fr))}
dialog details{margin:12px 0}
dialog details.record{margin:0;min-width:0}
.record summary{list-style:none;height:100%;align-content:center}
.record[open] summary{height:auto}
.record summary::-webkit-details-marker{display:none}
.record summary>span:last-child{min-width:0;flex:1}
.record summary:after{content:"+";color:var(--soft)}
.record[open] summary:after{content:"−"}
.record p{margin:8px 12px;color:var(--ink)}
.record summary:hover{background-color:#533c1d;text-decoration:none}
dialog .gridx:has(.record){align-items:start}
dialog summary,dialog .links,.link,dialog .body>a{cursor:pointer;color:var(--gold)}
dialog .links a,.link,dialog .body>a:not(.red){text-decoration:underline;text-underline-offset:4px}
dialog form{margin:18px 6px 8px}
.letter{display:flex;flex-direction:column}
.letter details{order:1;margin-bottom:0}
.letter summary{color:#4a2c10}
.letter summary:hover{color:#211103}
:lang(zh) .say h1{font-weight:500}:lang(en) .say h1{font-size:1.3rem}:lang(en) .sl{font-size:1rem;width:116px}
.letter textarea{padding:0}
#diagnostics{font-size:.95rem}
.letter :focus-visible{outline-color:#643d15}
.acts .red{flex-shrink:1}
.selection{color:var(--soft)}
#expired+script{display:none}
main:not(#home){padding:2rem}
.over{min-height:calc(100vh/var(--zoom,1));display:grid;place-content:center}.over .f{width:min(30rem,90vw);min-height:170px;display:grid;place-content:center;justify-items:center;padding:26px}.over .plate{margin:0}.over p{margin:0;font-size:1.25rem;text-align:center}
@media(min-width:821px) and (max-width:1080px){
 .roster{width:27%;left:1.7%}.roster button{gap:10px}.roster small{font-size:.82rem}
 .pc{width:130px;margin:-55px -65px}.pc i{top:42px;width:60px;height:60px;margin:-30px}
 .barx{gap:2.5%}.gate{width:160px}.say,.many .say{width:33%;left:31.5%}
 .say h1{font-size:1.28rem}.stage{background-size:100% 100%}
 .who{left:3%;width:24%}
}
@media(max-width:820px){
 .stage{background-position:82% 0;background-size:cover;height:470px}
 .who{left:4%;width:28%;top:40px;gap:9px}
 .who .nm{font-size:1.05rem}
 .gate{width:29%;right:2%;top:66px}
 .gate>.lg{width:60px;height:60px}
 .gate .also{gap:4px;flex-wrap:wrap;justify-content:center}
 .gate .also .lg{width:25px;height:25px}
 .beam{left:29%;width:43%}
 .say{top:230px}
 .say h1{font-size:1.24rem}
 .say .red{margin-top:7px}
 .roster button,.roster.long button{min-height:58px;height:auto}
 .roster b{max-width:128px}
 dialog .gridx{grid-template-columns:1fr}
 .tabs{padding:0 6px;gap:4px}
 .tabs :is(button,a){padding:0 11px}
 .sl{min-width:0;overflow-wrap:anywhere;font-size:.92rem}
}
@media(max-width:520px){
 .stage{background-position:82% center}
 .port{width:96px;height:96px}
 .who{top:50px;left:1%;width:32%}
 .who .nm,.who .cl{font-size:.92rem}
 .who>span:last-child{max-width:100%}
 .who .nm{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
 .who br{display:none}
 .gate .nm{font-size:.98rem}
 .gate{width:32%;right:.5%;top:64px}
 .gate .also{max-width:100%}
 .lv{width:32px;height:32px}
 .tabs :is(button,a){padding:0 8px;font-size:.9rem}
 .sl{font-size:.79rem}
 .barx{grid-template-columns:1fr 1fr 1.15fr;column-gap:2px}
 .row{gap:10px;padding:11px 9px}
 .row .ic{width:42px;height:42px}
 .row b{font-size:1rem}
 .row .red.s{padding:5px 9px}
 dialog .plate{font-size:1rem;padding-inline:20px}
 dialog.f{padding-top:30px}
 .letter{padding:14px}
 .letter textarea{font-size:1rem}
 .acts{justify-content:center}
}
@media(max-width:359px){.stage{height:510px}.sl{font-size:.74rem}.tabs :is(button,a){font-size:.8rem;padding:0 5px}}
@media(prefers-reduced-motion:reduce){.r{animation:none!important;display:none!important}}
"""
