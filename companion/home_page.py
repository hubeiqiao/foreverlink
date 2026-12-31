"""Private desktop home. Render a small projection of one approved account, never raw settings or logs."""
from contextlib import ExitStack
from datetime import datetime
from html import escape
import json
from pathlib import Path
import re
import sys
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit

from cloud_client import home_summary
from forever_config import (GameNotFound, _character_candidates, approval_candidates, client_region,
                            load_config)
from live import COMPANION_VERSION, game_running
from setup_step import missing_step
from state_files import read_json
from sync import UPLOAD_ERRORS, UploadFailure, cloud_files, cloud_target, paused_for
from wow_paths import addon_folders

CATALOG = Path(__file__).resolve().parents[1] / 'data' / 'data-catalog.json'
VERSION = re.compile(r'[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}')
APPS = ('ChatGPT', 'Claude', 'Gemini', 'Grok', 'Perplexity', 'Le Chat', 'Cursor', 'Copilot', 'Windsurf',
        'VS Code', 'Meta AI', 'Glama', 'Antigravity', 'WorkBuddy', 'CodeBuddy')
JOBS = dict(WARRIOR='战士', PALADIN='圣骑士', HUNTER='猎人', ROGUE='潜行者', PRIEST='牧师',
            SHAMAN='萨满祭司', MAGE='法师', WARLOCK='术士', DRUID='德鲁伊', DEATHKNIGHT='死亡骑士',
            MONK='武僧', DEMONHUNTER='恶魔猎手', EVOKER='唤魔师')


def class_name(key, zh):
    if key not in JOBS:
        return None
    return JOBS[key] if zh else {'DEATHKNIGHT': 'Death Knight', 'DEMONHUNTER': 'Demon Hunter'}.get(key, key.title())


def expiry_notice(message, nonce, expires):
    return f"""<template id="expired"><main><h1>ForeverLink</h1><p role="alert">{escape(message)}</p></main></template>
<script nonce="{nonce}">
const end = Date.now() + {max(0, int(expires * 1000))}
function expire() {{
  const message = document.getElementById('expired')
  if (message) document.body.replaceChildren(message.content.cloneNode(true))
}}
setTimeout(expire, Math.max(0, end - Date.now()))
addEventListener('pageshow', () => {{ if (Date.now() >= end) expire() }})
</script>"""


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


def local_facts(config, facts):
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
    target = cloud_target(config.origin, config.write_token)
    facts['target'] = target
    # A marker is written only after a successful snapshot response. It covers the account,
    # not every character or every section. Never use it as the time of a local read.
    try:
        facts['snapshot_ack'] = (config.state_dir / ('last-upload.' + target)).stat().st_mtime * 1000
    except OSError:
        pass
    pause = cloud_files(config.state_dir, target)['pause']
    facts['stopped'] = paused_for(pause) > 0 or any(
        UploadFailure(pause, kind).failed for kind in ('live', 'snapshot', 'market', 'questdb'))
    # Keep the account and character filters used by discovery. Bag-only records can belong to other players.
    saves = sorted(_character_candidates(config, foreverlink_only=True), key=lambda item: item[:2], reverse=True)
    if not saves:
        facts['step'] = missing_step(config.game) or 'save'
        return
    player = saves[0][2]
    facts['region'] = facts['region'] or player.region
    facts['local'] = [{'name': p.name, 'level': p.info.get('level'), 'job': p.info.get('class') or p.info.get('classFile')}
                      for _, _, p in saves]
    live = read_json(config.state_dir / 'live-state.json') or {}
    if live.get('cloudTarget') != target:
        live = {}
    heartbeat = live.get('heartbeat') or {}
    if abs(time.time() - stamp(heartbeat.get('at'))) < 125:
        facts['running'] = heartbeat.get('gameRunning')
    else:
        facts['running'] = game_running(config.game)
    if not live:
        return
    owner = live.get('currentCharacter')
    if not owner or owner not in live.get('characters', {}):
        return
    row = live['characters'][owner]
    facts['data_owner'] = row.get('sections', {}).get('player', {}).get('data', {}).get('name')
    if not facts['data_owner']:
        facts['data_owner'] = next((p.name for _, _, p in saves if owner == p.id), None)
    reads = facts['reads']

    def record(key, section):
        at = stamp(section.get('observedAt'))
        if at:
            reads[key] = max(reads.get(key, 0), at * 1000)
    for key, section in row.get('sections', {}).items():
        record(key, section)
    for recipe in row.get('recipes', {}).values():
        record('recipes:*', recipe)
    for event in row.get('events', []):
        record('events', event)
    if row.get('client'):
        record('hello', row['client'])
    market = read_json(config.state_dir / 'live-market.json') or {}
    for key, section in market.get('scans', {}).get(owner, {}).items():
        record(key, section)


def collect(path):
    facts = {'catalog': load_catalog(), 'helper': COMPANION_VERSION, 'reads': {}, 'installed': {},
             'os': {'win32': 'Windows', 'darwin': 'macOS', 'linux': 'Linux'}.get(sys.platform, 'Other')}
    try:
        config = load_config(path)
    except GameNotFound:
        return {**facts, 'step': 'game'}
    except (OSError, ValueError, TypeError, AttributeError, RuntimeError):
        return facts
    try:
        local_facts(config, facts)
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        facts['incomplete'] = True
    try:
        summary = home_summary(config)
        if (isinstance(summary, dict) and
                all(isinstance(summary.get(k), list) and all(isinstance(row, dict) for row in summary[k])
                    for k in ('characters', 'apps')) and
                all(isinstance(summary.get(k, {}), dict) for k in ('observed', 'received'))):
            facts['summary'] = summary
            current = summary['characters'][0].get('name') if summary['characters'] else None
            # The latest save and live capture can switch characters at different times.
            if current and facts.get('data_owner') and current != facts['data_owner']:
                facts['different_owner'] = True
    except HTTPError as error:
        error.close()
        if error.code in (401, 410):
            facts['stopped'] = True
        elif error.code not in (404, 405):
            facts['offline'] = True
    except (*UPLOAD_ERRORS, OSError):
        facts['offline'] = True
    except (TypeError, ValueError):
        pass
    return facts


def newer(latest, installed):
    if all(isinstance(v, str) and VERSION.fullmatch(v) for v in (latest, installed)):
        return tuple(map(int, latest.split('.'))) > tuple(map(int, installed.split('.')))
    return False


def status(facts):
    summary = facts.get('summary', {})
    if facts.get('offline'):
        return 'offline'
    if facts.get('stopped') or summary.get('sync_stopped'):
        return 'stopped'
    if facts.get('step'):
        return 'no_character'
    if facts.get('ready') or facts.get('disconnected') or summary.get('apps') == []:
        return 'no_ai'
    for kind in ('helper', 'addon'):
        if newer(summary.get('latest_' + kind), facts.get(kind)):
            return kind + '_update'
    if facts.get('running') is False:
        return 'closed'
    if (facts.get('running') is True and summary.get('characters') and
            not facts.get('incomplete') and not facts.get('different_owner')):
        last = max([stamp(c.get('synced_at')) for c in summary['characters']] + [0])
        if 0 <= time.time() - last / 1000 <= 15 * 60:
            return 'healthy'
    return 'unknown'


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
    labels = (['我遇到的问题', '客户端', '插件', '操作系统', '状态', '上次读取', '上次同步', '未安装的插件'] if zh else
              ['What happened', 'Helper', 'Addon', 'OS', 'Status', 'Last read', 'Last sync', 'Missing addons'])
    values = [facts['helper'], facts.get('addon') or unknown, facts['os'], code, local, age(synced, zh), absent]
    return labels[0] + '\n\n' + '\n'.join(f'{key}  {value}' for key, value in zip(labels[1:], values))


def data_rows(facts, zh):
    def t(en, cn):
        return cn if zh else en
    summary = None if facts.get('different_owner') else facts.get('summary')

    def latest(source, keys):
        return max((stamp(source.get(k)) for k in keys), default=0)

    def row_html(row):
        keys = [key.removeprefix('snapshot:').removeprefix('snapshot.').removeprefix('context.') for key in row['sections']]
        title = escape(row['name'][zh])
        what = escape(row['what'][zh])
        local = latest(facts['reads'], keys)
        cloud = latest((summary or {}).get('received', {}), keys)
        observed = latest((summary or {}).get('observed', {}), keys)
        unknown = t('Unknown', '未知')
        waiting = t('Not yet', '尚未读取')
        hint = ''
        if row['sent'] == 'never':
            detail = t('Stays on this computer', '仅保存在这台电脑上')
        else:
            read = age(local, zh) if local else unknown if facts.get('incomplete') or observed or cloud else waiting
            if row['sent'] == 'not_in_china' and facts.get('region') == 'CN':
                remote = t('Not sent', '不发送')
            elif cloud:
                remote = age(cloud, zh)
            elif observed:
                remote = t('Time unknown · Record from ', '接收时间未知 · 数据来自 ') + age(observed, zh)
            elif summary is None:
                remote = unknown
            else:
                remote = t('Not yet', '尚未收到')
            detail = (f'<span>{t("Last read", "本机读取")} · {read}</span>'
                      f'<span>{t("Cloud received", "云端接收")} · {remote}</span>')
            if (not local and not cloud and not observed and summary is not None and
                    not facts.get('incomplete') and row['sent'] == 'always'):
                detail = t('Not yet', '尚无数据')
            if not (local or cloud or observed) and row.get('how') and not facts.get('incomplete'):
                hint = '<p class="hint">' + escape(row['how'][zh]) + '</p>'
        return f'<div class="entry"><strong>{title}</strong><p>{what}</p><div class="times">{detail}</div>{hint}</div>'
    return ''.join(f'<details><summary>{escape(group["name"][zh])}</summary>'
                   + ''.join(row_html(row) for row in group['rows']) + '</details>' for group in facts['catalog']['groups'])


def addon_rows(facts, zh):
    rows = []
    for addon in facts['catalog']['addons']:
        installed = facts['installed'].get(addon['id'])
        label = {True: ('Installed', '已安装'), False: ('Not installed', '未安装'), None: ('Unknown', '未知')}[installed][zh]
        url = addon['url']
        link = ''
        try:
            parts = urlsplit(url)
            if parts.scheme == 'https' and parts.hostname and not parts.username and not parts.password:
                link = f'<a href="{escape(url)}" rel="noreferrer" target="_blank">{"获取插件" if zh else "Get addon"}</a>'
        except ValueError:
            pass
        name = escape(addon_name(addon, zh))
        rows.append(f'<div class="entry"><div class="line"><strong>{name}</strong>'
                    f'<span class="{"yes" if installed else "muted"}">{label}</span></div>'
                    f'<div class="line"><span>{escape(addon["adds"][zh])}</span>{link}</div></div>')
    return ''.join(rows)


def render(facts, zh, nonce, csrf, expires, error=False):
    def t(en, cn):
        return cn if zh else en
    code = status(facts)
    summary = facts.get('summary') or {}
    characters = list(summary.get('characters', []))
    synced = max((stamp(c.get('synced_at')) for c in characters), default=0)
    synced = max(synced, stamp(facts.get('snapshot_ack')))
    data_owner = facts.get('data_owner') or (characters[0].get('name') if characters else None)
    data_title = t('Data and sync', '数据与同步') + (' · ' + escape(data_owner) if isinstance(data_owner, str) else '')
    # A name can occur on more than one realm. Consume each match once, without copying a sync time between rows.
    unmatched = [c.get('name') for c in characters]
    for local in facts.get('local', []):
        if local['name'] in unmatched:
            unmatched.remove(local['name'])
        else:
            characters.append(local)
    unknown = t('Unknown', '未知')
    site = 'https://wowforeverlink.com' + ('/zh' if zh else '')
    os = facts['os']
    action = ''
    if code == 'no_ai':
        chooser = site + ('#connect' if zh else '/#connect')
        action = f'<a class="primary" rel="noreferrer" href="{chooser}">{t("Connect ChatGPT", "连接 ChatGPT")}</a>'
    elif code in ('helper_update', 'addon_update', 'stopped', 'no_character'):
        action = f'<a class="primary" href="#next">{t("See how", "查看方法")}</a>'
    title = {
        'offline': t('ForeverLink Cloud is out of reach.', '暂时无法连接 ForeverLink 云端。'),
        'stopped': t('Sync has stopped.', '同步已停止。'),
        'no_ai': t('Your character is ready to connect to an AI app.', '角色已准备好，可以连接 AI 应用了。'),
        'no_character': t('No character saved yet.', '还没有保存角色。'),
        'helper_update': t('A helper update is available.', '客户端有新版本。'),
        'addon_update': t('A ForeverLink addon update is available.', 'ForeverLink 插件有新版本。'),
        'closed': t('WoW is closed.', '游戏已关闭。'),
        'healthy': t('Your character has synced.', '角色数据已同步。'),
        'unknown': t('Sync status is unknown.', '暂时无法确认同步状态。'),
    }[code]
    step = facts.get('step')
    if step == 'game':
        title = t('WoW Forever wasn’t found.', '没有找到《魔兽世界：无限》。')
    elif step == 'addon':
        title = t('The ForeverLink addon is missing.', '尚未安装 ForeverLink 插件。')
    next_step = ''
    if action and code != 'no_ai':
        instructions = {
            'no_character': t('Log in and click “Client installed: save character” in the ForeverLink guide.',
                              '登录游戏，在 ForeverLink 教程里点「客户端已装好，保存角色」。'),
            'stopped': t('Check your internet connection and refresh this page. If sync stays stopped, email feedback below.',
                         '检查网络连接后刷新本页。如果仍未同步，请在下方发邮件反馈。'),
            'addon_update': t('Quit WoW. Open CurseForge → World of Warcraft → Forever → ForeverLink → Update, then reopen WoW.',
                              '退出游戏，在 CurseForge 中选择「魔兽世界」→「无限」→ ForeverLink →「更新」，然后重新打开游戏。'),
            'helper_update': t('Quit WoW, then open the download page and follow the installation instructions.',
                               '退出游戏，打开下载页，按页面提示安装新版客户端。'),
        }[code]
        if step in ('game', 'addon'):
            instructions = t('Open ForeverLink Setup and select the WoW Forever folder.', '打开 ForeverLink 安装程序，选择游戏文件夹。')
        elif step == 'restart':
            instructions = t('Quit and reopen WoW. On the character screen, open AddOns and turn on ForeverLink.',
                             '完全退出并重新打开游戏，在角色选择界面点「插件」，勾选 ForeverLink。')
        if code == 'helper_update':
            path = {'Windows': '/download/windows/start', 'macOS': '/download/mac/start'}.get(os, '/guide')
            instructions += f' <a rel="noreferrer" href="{site}{path}">{t("Download page", "下载页")}</a>'
        next_step = f'<div id="next" tabindex="-1">{instructions}</div>'

    def character(row):
        key = str(row.get('job') or '').upper().replace(' ', '')
        job = class_name(key, zh)
        level = row.get('level')
        detail = [t(f'Level {level}', f'{level} 级') if type(level) is int else None, job]
        name = escape(row.get('name') or t('Unnamed character', '角色名未知'))
        when = t('Last sync', '上次同步') + ' · ' + age(row.get('synced_at'), zh)
        if not row.get('synced_at') and stamp(row.get('as_of')):
            when += ' · ' + t('Record from ', '数据来自 ') + age(row['as_of'], zh)
        return (f'<div class="line entry"><div><strong>{name}</strong> '
                f'<span class="muted">{" · ".join(filter(None, detail))}</span></div><span>{when}</span></div>')

    roster = ''.join(map(character, characters)) or '<p>' + (t('None linked', '尚未关联') if summary or step or facts.get('ready') else unknown) + '</p>'
    unavailable = '<p>' + t('The data list is unavailable in this helper.', '此客户端暂时无法显示数据清单。') + '</p>'
    apps = []
    for app in sorted(summary.get('apps', []), key=lambda a: a.get('name') != 'ChatGPT'):
        name = app.get('name')
        if name not in APPS:
            name = t('Other AI app', '其他 AI 应用')
        at = stamp(app.get('connected_at'))
        date = datetime.fromtimestamp(at / 1000).strftime('%Y-%m-%d') if at else unknown
        apps.append(f'<div class="entry line"><strong>{name}</strong><span>{t("Connected", "连接日期")} · {date}</span></div>')
    count = 0 if facts.get('disconnected') else summary.get('linked_computers')
    if type(count) is not int or count < 0:
        count = unknown if not facts.get('pending') else 0
    disconnect = ''
    if apps or (type(count) is int and count) or (count == unknown and facts.get('target')):
        disconnect = f"""<details class="disconnect"><summary>{t('Disconnect all', '断开全部连接')}</summary>
<form method="post" action="/disconnect">
<p>{t('This disconnects all AI apps, linked browsers and other computers. Your cloud data stays in place.',
      '这会断开所有 AI 应用、已关联的浏览器和其他电脑，云端数据仍会保留。')}</p>
<input type="hidden" name="csrf" value="{csrf}">
<button name="confirm" value="yes">{t('Yes, disconnect all', '确认全部断开')}</button></form></details>"""
    versions = []
    for kind, label in [('helper', t('Helper', '客户端')), ('addon', t('Addon', '插件'))]:
        installed = facts.get(kind)
        latest = summary.get('latest_' + kind)
        version = f'{label} {installed or unknown}'
        if newer(latest, installed):
            version += t(f' ({latest} available)', f'（可更新至 {latest}）')
        versions.append(version)
    draft = escape(feedback(facts, zh, code, synced))
    expired = t('Open ForeverLink from your desktop again. Older shortcuts say ForeverLink Pairing.', '请从桌面重新打开 ForeverLink（旧版叫 ForeverLink Pairing）。')
    language = '<a href="/?lang=en" lang="en">English</a>' if zh else '<a href="/?lang=zh" lang="zh-CN">中文</a>'
    startup = {
        'Windows': t('Windows starts ForeverLink.exe at sign-in with the “Forever MCP Companion” task.',
                     '登录 Windows 时，「Forever MCP Companion」任务会启动 ForeverLink.exe。'),
        'macOS': t('At sign-in, macOS starts ForeverLink through local.forever-mcp.companion.',
                   '登录 Mac 时，系统通过 local.forever-mcp.companion 启动 ForeverLink。'),
    }.get(os, t('With startup enabled, the helper starts at sign-in.', '启用自动启动后，客户端会在登录时启动。'))
    remove = {
        'Windows': t('Quit WoW. In Task Scheduler Library, end and delete “Forever MCP Companion”. Restart Windows, then remove the ForeverLink folder in Local AppData and the desktop shortcut.',
                     '退出游戏。在「任务计划程序库」中结束并删除「Forever MCP Companion」。重启 Windows 后，删除本地 AppData 中的 ForeverLink 文件夹和桌面快捷方式。'),
        'macOS': t('Quit WoW. In Finder, hold Option and choose Go → Library. Move LaunchAgents/local.forever-mcp.companion.plist to the Trash. Sign out and back in, then remove ForeverLink from Application Support and the desktop shortcut.',
                   '退出游戏。在访达中按住 Option，选择「前往」→「资源库」。将 LaunchAgents 中的 local.forever-mcp.companion.plist 移到废纸篓。注销并重新登录后，删除 Application Support 中的 ForeverLink 和桌面快捷方式。'),
    }.get(os, t('Turn off ForeverLink in your startup settings and remove the helper.', '在启动设置中关闭 ForeverLink，然后移除客户端。'))
    error_html = f'<p role="alert">{t("Could not disconnect. Please try again.", "未能断开连接，请重试。")}</p>' if error else ''
    return f"""<!doctype html>
<html lang="{t('en', 'zh-CN')}">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ForeverLink</title><style nonce="{nonce}">{CSS}</style>
<main>
<header><h1>ForeverLink</h1><nav>{language}<a href="/?refresh">{t('Refresh', '刷新')}</a></nav></header>
<div class="status" data-status="{code}"><strong role="status">{title}</strong>{action}</div>{next_step}
<section><h2>{t('Characters on this computer', '这台电脑上的角色')}</h2>{roster}</section>
<section><h2>{data_title}</h2>{data_rows(facts, zh) or unavailable}</section>
<section><h2>{t('Extra addons', '扩展插件')}</h2>{addon_rows(facts, zh) or '<p>' + unknown + '</p>'}</section>
<section><h2>{t('Connected AI apps', '已连接的 AI 应用')}</h2>
{''.join(apps) or '<p>' + (t('None connected', '尚未连接') if summary or facts.get('pending') or facts.get('disconnected') else unknown) + '</p>'}
<div class="actions"><a href="/pair">{t('Connect another AI', '连接其他 AI')}</a></div>
<div class="line computers"><strong>{t('Other linked computers', '其他已关联的电脑')}</strong><span>{count}</span></div>
{error_html}{disconnect}</section>
<section><h2>{t('Help', '帮助')}</h2>
<details id="feedback"><summary>{t('Email feedback', '发邮件反馈')}</summary>
<label for="draft">{t('Edit the message here. You send it yourself in your email app.', '可在这里编辑内容，随后由你在邮件应用中发送。')}</label>
<textarea id="draft" rows="10" spellcheck="false" autocomplete="off">{draft}</textarea>
<div class="actions"><a class="primary" id="mail" href="mailto:support@wowforeverlink.com">{t('Open my email app', '打开邮件应用')}</a>
<button id="copy">{t('Copy', '复制')}</button><span>support@wowforeverlink.com</span></div>
<p id="result" role="status"></p></details>
<details><summary>{t('What starts at sign-in', '登录时会启动什么')}</summary>
<p>{startup} {t('The helper stays open to sync game files and serve this page on this computer.', '客户端在后台运行，同步游戏文件，并在这台电脑上提供此页面。')}</p></details>
<details><summary>{t('How to remove ForeverLink', '如何卸载 ForeverLink')}</summary>
<p>{t('Disconnect all first. Removing the helper does not delete cloud data.', '请先断开全部连接。卸载客户端不会删除云端数据。')}</p>
<p>{remove}</p><p>{t('To remove the addon, delete ForeverLink from the game’s Interface → AddOns folder.', '如需移除插件，请删除游戏目录下 Interface → AddOns 中的 ForeverLink 文件夹。')}</p></details>
<details><summary>{t('Privacy', '隐私')}</summary>
<p>{t('Connected AI apps can read your synced data. ForeverLink can’t control your character. The list of installed addons stays on this computer.',
       '已连接的 AI 应用可以读取同步的数据。ForeverLink 无法操作角色。已安装的插件列表仅保存在这台电脑上。')}</p>
<a href="{site}/privacy" rel="noreferrer">{t('Privacy policy', '隐私政策')}</a></details>
<div class="versions">{' · '.join(versions)}</div>
</section></main>
{expiry_notice(expired, nonce, expires)}
<script nonce="{nonce}">
const byId = id => document.getElementById(id)
const draft = byId('draft'), result = byId('result')
byId('feedback').addEventListener('toggle', event => {{
  if (event.target.open) {{ draft.focus(); draft.setSelectionRange(0, draft.value.indexOf('\\n')) }}
}})
const mail = byId('mail')
function updateDraft() {{
  const url = 'mailto:support@wowforeverlink.com?subject=' + encodeURIComponent('{t("ForeverLink feedback", "ForeverLink 反馈")}') +
              '&body=' + encodeURIComponent(draft.value)
  mail.href = url.length <= 1900 ? url : '#draft'
  mail.setAttribute('aria-disabled', String(url.length > 1900))
  result.textContent = url.length <= 1900 ? '' : '{t("Message too long for an email link. Copy it into your email app.", "内容过长，请复制到邮件应用中。")}'
}}
draft.addEventListener('input', updateDraft)
updateDraft()
byId('copy').onclick = async () => {{
  try {{ await navigator.clipboard.writeText(draft.value) }}
  catch {{
    draft.select()
    if (!document.execCommand('copy')) {{ result.textContent = '{t("Select Copy in the text menu.", "请在文本菜单中选择复制。")}'; return }}
  }}
  result.textContent = '{t("Copied", "已复制")}'
}}
</script></html>"""


CSS = """
:root{color-scheme:light dark;--bg:#f7f5f0;--paper:#fffefa;--ink:#29251f;--sub:#665e52;--line:#e8e2d9;
--accent:#845419;--tint:#f5eddf;--ok:#236247;--good:#e7f3ea;--warn:#9a4327;--button:#754916;--on:#fff}
@media(prefers-color-scheme:dark){
:root{--bg:#100e0b;--paper:#1e1b16;--ink:#f3ecdf;--sub:#c5b9a3;--line:#3e382f;--accent:#e7c27c;
--tint:#382e1f;--ok:#9bdab8;--good:#203a30;--warn:#ffab91;--button:#e7c27c;--on:#211807}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:48rem;margin:auto;padding:clamp(16px,4vw,40px) 16px 56px}
header,nav,.line,.actions,.times,.status{display:flex;align-items:center;flex-wrap:wrap;gap:6px 18px}
header,.line,.status{justify-content:space-between}
header{padding:0 4px 18px}
h1,h2,p{margin:0}
h1{font:600 2rem/1.2 Georgia,serif;color:var(--accent)}
h2{font-size:1.17rem;margin-bottom:8px}
strong{font-weight:620;color:var(--ink)}
a,button,summary{color:var(--accent);cursor:pointer;font:inherit;font-weight:560;text-underline-offset:4px}
a:hover,summary:hover{text-decoration:underline}
button,.primary{background:var(--tint);border:none;border-radius:22px;padding:10px 17px;text-decoration:none}
.primary{background:var(--button);color:var(--on)}
button:hover,.primary:hover{filter:brightness(1.13)}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
nav a,.actions a:not(.primary){padding:10px 0}
[aria-disabled=true]{opacity:.65}
.status,section,#next{border-radius:18px;padding:16px clamp(16px,3vw,24px);margin-bottom:16px}
.status,#next{background:var(--tint)}
.status strong{display:flex;align-items:center;gap:12px;font-size:1.08rem;flex:1 1 16rem}
.status strong:before{content:'';width:10px;height:10px;flex:none;border-radius:50%;background:var(--accent)}
[data-status=healthy]{background:var(--good)}
[data-status=healthy] strong,.yes{color:var(--ok)}
[data-status=healthy] strong:before{background:var(--ok)}
[data-status=stopped] strong:before,[data-status=offline] strong:before{background:var(--warn)}
#next:not(:target){display:none}
section{background:var(--paper);border:1px solid var(--line);box-shadow:0 3px 9px #38280004}
.entry,details,.computers{border-top:1px solid var(--line)}
h2+.entry,h2+details,summary+.entry{border-top:0}
.entry,.computers{padding:12px 0}
.entry:last-child{padding-bottom:4px}
summary{display:flex;align-items:center;justify-content:space-between;list-style:none;color:var(--ink);padding:13px 0;gap:10px}
summary::-webkit-details-marker{display:none}
summary:after{content:'';width:8px;height:8px;border:solid var(--accent);border-width:0 2px 2px 0;
transform:rotate(45deg);margin:0 6px 4px;flex:none}
details[open]>summary:after{transform:rotate(225deg);margin:4px 6px 0}
details[open]{padding-bottom:12px}
details[open]>summary{color:var(--accent)}
p,.muted,.line,.times,.versions{color:var(--sub)}
.line strong{font-size:1rem;margin-right:6px}
.line,.times,.versions{font-size:.94rem}
.times,.versions{font-variant-numeric:tabular-nums}
.times{margin:6px 0 0}
p+p,.hint,.line+.line{margin-top:6px}
.hint{color:var(--accent)}
.actions{margin:6px 0 12px}
.disconnect>summary,[role=alert]{color:var(--warn)}
textarea{display:block;background:var(--bg);color:var(--ink);border:1px solid var(--sub);border-radius:10px;
width:100%;padding:12px;margin:12px 0;resize:vertical;font:inherit}
.versions,form button{margin-top:12px}
@media(max-width:480px){main{padding:18px 12px 32px}h1{font-size:1.6rem}header,nav{gap:12px}
.status .primary{margin:6px 0 0 20px}.line,.times{gap:4px 12px}.entry.line,.times{align-items:flex-start;flex-direction:column}}
"""
