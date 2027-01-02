#!/usr/bin/env python3
"""Install the ForeverLink Cloud helper and run its bundled companion."""
import argparse
from contextlib import ExitStack, suppress
import csv
import ctypes
from datetime import datetime, timezone
import filecmp
import json
import locale
import multiprocessing
import os
from pathlib import Path
import plistlib
import re
import secrets
import shutil
import stat
import subprocess
import sys
import tempfile
import threading
import time
import xml.etree.ElementTree as ET

FROZEN = getattr(sys, 'frozen', False)
PAYLOAD = Path(sys._MEIPASS) if FROZEN else Path(__file__).resolve().parents[1]
# Load the script-local modules from the bundled companion directory so their __file__
# paths still resolve the bundled data directory one level above.
sys.path.insert(0, str(PAYLOAD / 'companion'))


def ensure_streams():
    # Restore streams before multiprocessing dispatch, which can bypass main entirely.
    for name in ('stdout', 'stderr'):
        if getattr(sys, name) is None:
            setattr(sys, name, open(os.devnull, 'w', encoding='utf-8'))


def start_worker():
    """Does not return in a snapshot worker."""
    try:
        multiprocessing.freeze_support()
    except Exception:
        # The helper ended while it started this worker. An error box would keep the worker open, and so hold up an update.
        sys.exit(1)


if __name__ == '__main__':
    ensure_streams()
    sys.dont_write_bytecode = True
    sys.path.insert(1, str(PAYLOAD))
    start_worker()

import cloud_route
import companion
import launch_agent
import pair_page
import processes
import store_app
import updater
from cloud_client import write_private_config
from forever_config import (CLOUD_ACCOUNT_FIELDS, account_scope, cloud_origin, default_game_dirs, find_game,
                            has_game_link, save_account_settings, validate_save_folders)
from wow_paths import (Directory, FolderCheckFailed, UnsafeLink, addon_folders, failure_detail,
                       open_regular_file, redirected, windows_owned)
from state_files import file_lock, retry_sharing

ADDON = 'ForeverLink'
CONFIG = 'forever.config.json'
EXAMPLE = Path('examples/forever.config.example.json')
MARKERS = ('Interface/AddOns', 'WTF/Account', 'Wow.exe', 'WowClassic.exe', 'WowForever.exe')
MAC_WOW = ('World of Warcraft', 'World of Warcraft Classic', 'World of Warcraft Forever')
REGISTRY = (
    (r'Blizzard Entertainment\World of Warcraft', 'InstallPath'),
    (r'Blizzard Entertainment\World of Warcraft Classic', 'InstallPath'),
    (r'Blizzard Entertainment\World of Warcraft Forever', 'InstallPath'),
    (r'Blizzard Entertainment\Battle.net', 'InstallPath'),
    *((fr'Microsoft\Windows\CurrentVersion\Uninstall\{name}', 'InstallLocation')
      for name in ('World of Warcraft', 'World of Warcraft Classic', 'Battle.net')),
)
BATTLENET = 'Battle.net/Agent/product.db'
DRIVE_FOLDERS = ('', 'Games', 'Game', 'Battle.net', 'Blizzard', 'Program Files (x86)', 'Program Files')
VERSION = re.compile(r'^## Version:[ \t]*([0-9]+(?:\.[0-9]+)*)(?:-([\w.-]+))?(?:\+[\w.-]+)?[ \t]*$', re.M)

TEXT = {
    'en': {
        'title': 'ForeverLink Setup',
        'preview': 'Dry run: ',
        'home': r'Prepare %LOCALAPPDATA%\ForeverLink.',
        'game': 'Find World of Warcraft: Forever.',
        'addon': 'Install or update the ForeverLink addon.',
        'privacy': 'ForeverLink sends your character data to ForeverLink Cloud so your AI app can read it. Boss fights also include the names and combat numbers of your group, except in China. Privacy policy: https://mcp.wowforeverlink.com/privacy',
        'done_addon': 'Addon ready. The desktop app was not installed and nothing is sent. {restart}',
        'config': 'Prepare ForeverLink.',
        'shortcut': 'Create the ForeverLink desktop shortcut.',
        'task': 'Set the desktop app to start at sign-in.',
        'start': 'Start the desktop app and open the setup page.',
        'connect_url': 'https://wowforeverlink.com/#connect',
        'done': 'Setup complete. {restart}Log in to WoW and type /reload to save your character. Now add ForeverLink in your AI app and click Connect.',
        'kept': 'Your existing ForeverLink setup was kept.',
        'done_linked': 'Setup complete. {restart}Already connected an AI app? It keeps working. Not yet? Add ForeverLink in your AI app and click Connect: wowforeverlink.com/#connect',
        'restart_wow': pair_page.TEXT['en']['restart_wow'],
        'folder': 'Choose your World of Warcraft or _forever_ folder',
        'game_error': 'No valid game folder selected. In Battle.net, choose Show in Explorer and run setup again.',
        'disappeared': 'ForeverLink is no longer on this computer. Your security software may have removed it, so nothing is syncing. Look for ForeverLink in Windows Security → Virus & threat protection → Protection history, or in your antivirus program. Then send the name of the warning to support@wowforeverlink.com. Your settings and cloud data are still there.',
        'shortcut_error': 'Desktop shortcut unavailable. Setup continues; run ForeverLink Setup again later to add ForeverLink.',
        'guide_error': 'ForeverLink could not open. Wait a moment, then use the ForeverLink shortcut.',
        'unsupported': 'Run ForeverLinkSetup.exe on Windows to install. Use --dry-run to preview from source.',
        'busy': 'Another ForeverLink setup is running. Try again when it finishes.',
        'failed': 'Setup could not finish this step: {step} ({reason})',
        'helper_running': 'The old ForeverLink desktop app is still running and setup could not stop it. Your ForeverLink settings were not deleted.\n\n1. Close the game and this window.\n2. Press Ctrl+Shift+Esc to open Task Manager. If it shows only a short list, click More details.\n3. Click each entry that starts with ForeverLink and click End task.\n4. {again}',
        'locked': 'Windows did not let setup change this file: {file}. Another program may be using it, but setup cannot tell which one. Your ForeverLink settings were not deleted.\n\n1. Close the game and this window.\n2. Press Ctrl+Shift+Esc to open Task Manager. If it shows only a short list, click More details. If an entry starts with ForeverLink, click it and click End task.\n3. Wait one minute. {again}\n\nIf this message comes back, email support@wowforeverlink.com and include this line: {file}, {reason}',
        'admin_once': 'Windows did not let setup change something that an earlier setup may have made as administrator. Your ForeverLink settings were not deleted.\n\n1. Close this window.\n2. Open the folder with ForeverLinkSetup.exe, usually Downloads.\n3. Right-click ForeverLinkSetup.exe, choose Run as administrator, then click Yes.\n\nYou need this only once. If this message comes back, email support@wowforeverlink.com and include this line: {reason}',
        'setup_again': 'Run ForeverLinkSetup.exe again.',
        'uninstall_again': 'Uninstall ForeverLink again.',
        'permission': 'Check that you can write to the game folder, then run setup again.',
        'uninstall': 'Remove desktop app autostart and the ForeverLink shortcut.',
        'removed': 'Desktop app autostart and pairing shortcut removed.',
    },
    'zh-CN': {
        'title': 'ForeverLink 安装',
        'preview': '预览：',
        'home': r'准备 %LOCALAPPDATA%\ForeverLink 安装目录。',
        'game': '查找《魔兽世界：无限》。',
        'addon': '安装或更新 ForeverLink 插件。',
        'privacy': 'ForeverLink 会把你的角色数据发送到 ForeverLink Cloud，供你的 AI 应用读取。BOSS 战也包含队友的名字和战斗数据（国服除外）。隐私政策：https://wowforeverlink.com/zh/privacy',
        'done_addon': '插件已就绪。没有安装客户端，也不会发送任何数据。{restart}',
        'config': '准备 ForeverLink 设置。',
        'shortcut': '创建桌面快捷方式。',
        'task': '设置 ForeverLink 客户端在登录 Windows 时启动。',
        'start': '启动 ForeverLink 客户端并打开设置页面。',
        'connect_url': 'https://wowforeverlink.com/zh#connect',
        'done': '安装完成。{restart}登录角色后输入 /reload 保存角色信息。现在请在 AI 应用里添加 ForeverLink，并点击「连接」。',
        'kept': '已保留你现有的 ForeverLink 设置。',
        'done_linked': '安装完成。{restart}已经连接过 AI 的不用再操作。还没连接？请在 AI 应用里添加 ForeverLink 并点「连接」：wowforeverlink.com/zh#connect',
        'restart_wow': pair_page.TEXT['zh']['restart_wow'],
        'folder': '请选择 World of Warcraft 或 _forever_ 文件夹',
        'game_error': '未选择有效的游戏目录。请在战网中选择「在资源管理器中显示」，然后重新安装。',
        'disappeared': 'ForeverLink 已经不在这台电脑上了，可能是被安全软件删除的，所以现在不会同步。请打开「Windows 安全中心 → 病毒和威胁防护 → 保护历史记录」，或你的杀毒软件，查看有没有 ForeverLink 的记录，再把警告名称发到 support@wowforeverlink.com。你的设置和云端数据都还在。',
        'shortcut_error': '无法创建桌面快捷方式，安装继续。之后重新运行 ForeverLink 安装程序即可补上 ForeverLink。',
        'guide_error': '无法打开设置页面。请稍等片刻，再打开桌面上的 ForeverLink。',
        'unsupported': '请在 Windows 中运行 ForeverLinkSetup.exe。源码可通过 --dry-run 预览。',
        'busy': '另一个 ForeverLink 安装程序正在运行。请等待完成后重试。',
        'failed': '无法完成此步骤：{step}（{reason}）',
        'unsafe_link': pair_page.TEXT['zh']['unsafe_link'],
        'helper_running': '旧的 ForeverLink 客户端还在运行，安装程序没能关掉它。你的 ForeverLink 设置没有被删除。\n\n1. 关闭游戏和这个窗口。\n2. 按 Ctrl+Shift+Esc 打开「任务管理器」。如果只看到很少几项，点「详细信息」。\n3. 逐个点选名称以 ForeverLink 开头的项目，再点「结束任务」。\n4. {again}',
        'locked': 'Windows 不允许安装程序更改这个文件：{file}。可能有其他程序正在使用它，但安装程序无法判断是哪一个。你的 ForeverLink 设置没有被删除。\n\n1. 关闭游戏和这个窗口。\n2. 按 Ctrl+Shift+Esc 打开「任务管理器」。如果只看到很少几项，点「详细信息」。如果有名称以 ForeverLink 开头的项目，点选它，再点「结束任务」。\n3. 等一分钟。{again}\n\n如果还是出现这条提示，请发邮件到 support@wowforeverlink.com，并附上这一行：{file}，{reason}',
        'admin_once': 'Windows 不允许安装程序更改之前可能以管理员身份装好的内容。你的 ForeverLink 设置没有被删除。\n\n1. 关闭这个窗口。\n2. 打开 ForeverLinkSetup.exe 所在的文件夹，一般是「下载」。\n3. 右键点击 ForeverLinkSetup.exe，选「以管理员身份运行」，再点「是」。\n\n只需要做这一次。如果还是出现这条提示，请发邮件到 support@wowforeverlink.com，并附上这一行：{reason}',
        'setup_again': '重新运行 ForeverLinkSetup.exe。',
        'uninstall_again': '重新卸载 ForeverLink。',
        'permission': '请确认游戏目录可写，然后重新运行安装程序。',
        'uninstall': '移除 ForeverLink 客户端的登录启动项和 ForeverLink 快捷方式。',
        'removed': '已移除 ForeverLink 客户端的登录启动项和 ForeverLink 快捷方式。',
    },
}
MAC_TEXT = {
    'en': {
        'home': 'Prepare ~/Library/Application Support/ForeverLink.',
        'game_auto': 'Found multiple WoW installations. Using {game} for this installation.',
        'game_error': 'No valid game folder selected. In Battle.net, choose Show in Finder and run setup again.',
        'guide_port_busy': pair_page.TEXT['en']['port_busy'].format(port=pair_page.PORT),
        'unsupported': 'Run the bundled ForeverLinkSetup-macos to install. Use --dry-run to preview from source.',
    },
    'zh-CN': {
        'home': '准备 ~/Library/Application Support/ForeverLink 安装目录。',
        'game_auto': '找到多个魔兽世界安装目录。将使用 {game}。',
        'task': '设置 ForeverLink 客户端在登录 macOS 时启动。',
        'game_error': '未选择有效的游戏目录。请在战网中选择「在访达中显示」，然后重新安装。',
        'guide_port_busy': pair_page.TEXT['zh']['port_busy'].format(port=pair_page.PORT),
        'unsupported': '请运行 ForeverLinkSetup-macos 安装。源码可通过 --dry-run 预览。',
    },
}
STEPS = ('home', 'game', 'addon', 'config', 'shortcut', 'task', 'start')


def messages():
    if sys.platform == 'win32':
        try:
            language = ctypes.windll.kernel32.GetUserDefaultUILanguage()
            if language:
                return TEXT['zh-CN' if language & 0x3ff == 0x04 else 'en']
        except (AttributeError, OSError):
            pass
    language = locale.getlocale()[0] or ''
    lang = 'zh' if language.lower().replace('-', '_').split('_')[0] in ('zh', 'chinese') else 'en'
    if sys.platform == 'darwin':
        lang = 'zh-CN' if pair_page.mac_language(lang) == 'zh' else 'en'
        return {**TEXT[lang], **MAC_TEXT[lang]}
    return TEXT['zh-CN' if lang == 'zh' else 'en']


def game_folder(candidate, *, platform=None):
    candidate = str(candidate).strip().strip('"')
    if not candidate:
        return None
    folder = Path(candidate).expanduser()
    game = folder if folder.name.lower() == '_forever_' else folder / '_forever_'
    platform = sys.platform if platform is None else platform
    markers = (*MARKERS, *(name + '.app' for name in MAC_WOW)) if platform == 'darwin' else MARKERS
    if has_game_link(game) or any((game / marker).exists() for marker in markers):
        return game.resolve()
    return None


def registry_roots(env):
    try:
        import winreg
    except ImportError:
        return
    variables = {name.casefold(): value for name, value in env.items()}
    for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        for view in (winreg.KEY_WOW64_64KEY, winreg.KEY_WOW64_32KEY):
            for key, value in REGISTRY:
                try:
                    with winreg.OpenKey(hive, 'SOFTWARE\\' + key, 0, winreg.KEY_READ | view) as handle:
                        path, kind = winreg.QueryValueEx(handle, value)
                except OSError:
                    continue
                if kind not in (winreg.REG_SZ, winreg.REG_EXPAND_SZ) or not isinstance(path, str):
                    continue
                expanded = re.sub(r'%([^%]+)%', lambda m: variables.get(m[1].casefold(), m[0]), path)
                install = Path(expanded.strip().strip('"'))
                if not install.is_absolute():
                    continue
                if install.suffix.lower() == '.exe':
                    install = install.parent
                if 'battle.net' in key.lower():
                    yield install.parent / 'World of Warcraft'
                else:
                    yield install.parent if re.fullmatch(r'_.+_', install.name) else install


def windows_roots(env):
    drive = env.get('SystemDrive') or 'C:'
    if drive.endswith(':'):
        drive += '\\'
    folders = (env.get('ProgramFiles(x86)') or r'C:\Program Files (x86)',
               env.get('ProgramFiles') or r'C:\Program Files', Path(drive) / 'Games')
    yield from (Path(folder) / 'World of Warcraft' for folder in folders)
    yield from registry_roots(env)
    yield from battlenet_roots(Path(env.get('ProgramData') or Path(drive) / 'ProgramData') / BATTLENET)
    for root in fixed_drives():
        yield from (root / folder / 'World of Warcraft' for folder in DRIVE_FOLDERS)


def fields(data):
    """The length-delimited fields of one protobuf message. Anything malformed raises."""
    at = 0

    def number():
        nonlocal at
        value = shift = 0
        while True:
            byte = data[at]
            at += 1
            value |= (byte & 127) << shift
            shift += 7
            if byte < 128:
                return value
            if shift > 63:
                raise ValueError('varint')

    while at < len(data):
        tag = number()
        kind = tag & 7
        if kind == 0:
            number()
        elif kind in (1, 5):
            at += 8 if kind == 1 else 4
        elif kind == 2:
            size = number()
            if at + size > len(data):
                raise ValueError('length')
            yield tag >> 3, data[at:at + size]
            at += size
        else:
            raise ValueError('wire type')


def battlenet_roots(database):
    """Battle.net's own list of installed games names every folder, on any drive and under any name."""
    try:
        with database.open('rb') as file:
            data = file.read(1 << 20)
        for field, install in fields(data):
            if field != 1:
                continue
            for name, settings in fields(install):
                if name != 3:
                    continue
                for key, value in fields(settings):
                    path = Path(value.decode('utf-8')) if key == 1 else None
                    # A network folder could hang the window while it is looked up.
                    if path and path.is_absolute() and not str(path).startswith(('\\\\', '//')):
                        yield path
    except (OSError, ValueError, IndexError):
        return


def fixed_drives():
    try:
        kernel = ctypes.windll.kernel32
        present = kernel.GetLogicalDrives()
        names = [f'{letter}:\\' for bit, letter in enumerate('ABCDEFGHIJKLMNOPQRSTUVWXYZ') if present >> bit & 1]
        return [Path(name) for name in names if kernel.GetDriveTypeW(name) == 3]
    except (AttributeError, OSError):
        return []


def discover_game(*, platform=None, env=None, home=None):
    platform = sys.platform if platform is None else platform
    env = os.environ if env is None else env
    home = Path.home() if home is None else home
    if override := (env.get('FOREVER_WOW_DIR') or '').strip():
        game = game_folder(override, platform=platform)
        return [game] if game else []
    if platform == 'win32':
        roots = windows_roots(env)
    elif platform == 'darwin':
        roots = [*default_game_dirs(platform, home, env), *battlenet_roots(Path('/Users/Shared') / BATTLENET)]
    else:
        roots = [home / prefix / 'Program Files (x86)/World of Warcraft'
                 for prefix in ('Games/battlenet/drive_c', '.wine/drive_c')]
    found = {}
    for root in roots:
        if game := game_folder(root, platform=platform):
            key = str(game).casefold() if platform == 'win32' else game
            found.setdefault(key, game)
    return list(found.values())


def pick_game(candidates, title):
    def prompt():
        try:
            return input(title + ': ').strip()
        except (EOFError, KeyboardInterrupt):
            return ''

    if sys.platform == 'darwin':
        start = candidates[0].parent if candidates else Path.home()
        script = ('on run argv\n'
                  'return POSIX path of (choose folder with prompt (item 1 of argv) '
                  'default location ((POSIX file (item 2 of argv)) as alias))\nend run')
        result = processes.run(['/usr/bin/osascript', '-e', script, title, str(start)],
                               capture_output=True, text=True)
        return game_folder(result.stdout) if result.returncode == 0 else None

    try:
        import tkinter
        from tkinter import filedialog
    except ImportError:
        choice = prompt()
    else:
        root = None
        try:
            root = tkinter.Tk()
            root.withdraw()
            start = candidates[0].parent if candidates else Path.home()
            choice = filedialog.askdirectory(parent=root, title=title, initialdir=str(start), mustexist=True)
        except tkinter.TclError:
            choice = prompt()
        finally:
            if root is not None:
                root.destroy()
    return game_folder(choice) if choice else None


def addon_version(folder):
    try:
        toc = folder.read('ForeverLink.toc', 'ForeverLink.toc').decode('utf-8-sig', errors='replace')
    except FileNotFoundError:
        return None
    # The pinned binary read bypasses read_text() universal newline handling on Windows.
    match = VERSION.search(toc.replace('\r\n', '\n').replace('\r', '\n'))
    if not match:
        return None
    numbers = [int(part) for part in match[1].split('.')]
    while len(numbers) > 1 and numbers[-1] == 0:
        numbers.pop()
    prerelease = tuple((0, int(part)) if part.isascii() and part.isdigit() else (1, part)
                       for part in match[2].split('.')) if match[2] else ()
    return tuple(numbers), not prerelease, prerelease


def copy_addon(source, target):
    """Copy the bundled files exclusively into the new, pinned staging tree."""
    for item in source.iterdir():
        if item.is_dir():
            os.mkdir(target.entry(item.name), dir_fd=target.fd)
            with ExitStack() as stack:
                copy_addon(item, target.child(stack, item.name, 'ForeverLink'))
        else:
            flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_BINARY', 0)
            fd = os.open(target.entry(item.name), flags, 0o644, dir_fd=target.fd)
            with os.fdopen(fd, 'wb') as output, item.open('rb') as src:
                shutil.copyfileobj(src, output)


def install_addon(source, game, *, expected_link=None, replace=False):
    with ExitStack() as stack:
        bundled = addon_version(Directory(stack, source))
        if bundled is None:
            raise FolderCheckFailed('bundled ForeverLink.toc has no valid version')
        interface, addons = addon_folders(stack, game, create=expected_link is None)
        if expected_link is not None and (not addons.linked or addons.path != expected_link):
            raise UnsafeLink('AddOns', 'target changed after the folder check')
        backup = None
        try:
            # Release the installed directory handle before renaming on Windows.
            with ExitStack() as check:
                installed = addon_version(addons.child(check, ADDON, ADDON))
        except FileNotFoundError:
            pass
        except NotADirectoryError:
            return False
        else:
            if expected_link is not None and not replace:
                raise FolderCheckFailed('the installed addon changed after the folder check')
            if not replace and (installed is None or installed >= bundled):
                return False
            # Keep renames on one volume even when the sync folder is on another drive.
            parent = addons if addons.linked else interface
            name = '.ForeverLink Backups' if addons.linked else 'ForeverLink Backups'
            backups = parent.child(stack, name, 'ForeverLink Backups', create=True)
            stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')
            backup = backups.entry(f'{ADDON}-{stamp}')

        stage = '.foreverlink-' + secrets.token_hex(12)
        os.mkdir(addons.entry(stage), mode=0o700, dir_fd=addons.fd)
        target = addons.entry(ADDON)
        try:
            with ExitStack() as staging:
                copy_addon(source, addons.child(staging, stage, ADDON))
            if backup:
                os.rename(target, backup, src_dir_fd=addons.fd, dst_dir_fd=backups.fd)
            try:
                os.rename(addons.entry(stage), target, src_dir_fd=addons.fd, dst_dir_fd=addons.fd)
            except OSError:
                if backup:
                    os.rename(backup, target, src_dir_fd=backups.fd, dst_dir_fd=addons.fd)
                raise
        except Exception:
            if addons.fd is None:
                shutil.rmtree(addons.entry(stage), ignore_errors=True)
            elif sys.version_info >= (3, 11):
                shutil.rmtree(stage, dir_fd=addons.fd, ignore_errors=True)
            raise
    return True


def check_game_folders(game):
    validate_save_folders(game)
    # An ordinary install stays with Node even when Windows expands a short name
    # or normalizes casing differently in the two runtimes.
    with ExitStack() as stack:
        try:
            _, addons = addon_folders(stack, game)
        except FileNotFoundError:
            return {'linked': False}
        return {'linked': addons.linked, 'addons': str(addons.path)}


def wow_running(*, platform=None, run=processes.run):
    platform = sys.platform if platform is None else platform
    if platform == 'darwin':
        try:
            result = run(['/bin/ps', '-axww', '-o', 'comm='], capture_output=True,
                         text=True, errors='replace', timeout=5)
        except (OSError, subprocess.SubprocessError):
            return False
        return result.returncode == 0 and any(Path(line.strip()).name in MAC_WOW
                                             for line in result.stdout.splitlines())
    for image in ('Wow.exe', 'WowClassic.exe', 'WowForever.exe'):
        try:
            result = run([processes.windows_utility('tasklist'), '/FI', f'IMAGENAME eq {image}', '/FO', 'CSV', '/NH'],
                         capture_output=True, text=True, errors='replace', timeout=5)
        except (OSError, subprocess.SubprocessError):
            continue
        if result.returncode == 0 and any(row and row[0].casefold() == image.casefold()
                                          for row in csv.reader(result.stdout.splitlines())):
            return True
    return False


def config_defaults(game):
    settings = json.loads((PAYLOAD / EXAMPLE).read_text(encoding='utf-8'))
    settings.update(wow_dir=str(game), account=None)
    return settings


def select_account(config, game, *, choose=False):
    settings = json.loads(config.read_text(encoding='utf-8'))
    settings['mode'] = 'cloud'
    save_account_settings(config, settings, game, None, 'choice' if choose else 'first', reset_character=True)


def windows_config_owned_by_user(fd):
    import msvcrt
    return windows_owned(msvcrt.get_osfhandle(fd))


def read_owned_config(path):
    def require_regular(info):
        if not stat.S_ISREG(info.st_mode) or redirected(info):
            raise PermissionError('ForeverLink settings must be a regular file.')

    require_regular(path.lstat())
    with open(path, encoding='utf-8', opener=open_regular_file) as stream:
        fd = stream.fileno()
        info = os.fstat(fd)
        require_regular(info)
        owned = windows_config_owned_by_user(fd) if os.name == 'nt' else info.st_uid == os.getuid()
        if not owned:
            raise PermissionError('ForeverLink settings must be owned by the current user.')
        data = json.load(stream)
    if not isinstance(data, dict):
        raise ValueError('Invalid ForeverLink settings.')
    return data


def previous_job_config():
    if sys.platform == 'darwin':
        plist, _ = launch_agent.launchd_location()
        with plist.open('rb') as stream:
            job = plistlib.load(stream)
        args = job.get('ProgramArguments') if isinstance(job, dict) else None
    else:
        query = task_call('/Query', '/XML', '/HRESULT', allowed=None)
        if query.returncode != 0:
            return None
        xml, _ = launch_agent.task_xml(query.stdout)
        arguments = ET.fromstring(xml).findtext('./{*}Actions/{*}Exec/{*}Arguments', default='')
        # The task writer uses Windows quoting. Config file paths cannot contain literal quotes.
        argument = r'(?:[^ \t\r\n"]|"[^"]*")+'
        if r'\"' in arguments or not re.fullmatch(rf'[ \t\r\n]*(?:{argument}[ \t\r\n]+)*{argument}[ \t\r\n]*', arguments):
            return None
        args = [arg.replace('"', '') for arg in re.findall(argument, arguments)]
    if not isinstance(args, list) or not all(isinstance(arg, str) for arg in args):
        return None
    path = None
    for index, arg in enumerate(args):
        if arg == '--config' and index + 1 < len(args):
            path = args[index + 1]
        elif arg.startswith('--config='):
            path = arg.removeprefix('--config=')
    if path:
        config = Path(path).expanduser()
        if config.is_absolute():
            return config
    return None


def matching_cloud_connection(data, path, game, origin):
    if data.get('mode') != 'cloud' or cloud_origin(data) != origin:
        return None
    wow, account, token = (data.get(key) for key in ('wow_dir', 'account', 'cloud_token'))
    if not isinstance(wow, str) or not wow:
        return None
    try:
        if find_game(path.parent / Path(wow).expanduser(), env={}) != game:
            return None
    except (OSError, ValueError, RuntimeError):
        return None
    if (not isinstance(account, str) or account in ('', '.', '..') or any(c in account for c in '/\\:\0')
            or not isinstance(token, str) or len(token) < 32):
        return None
    scope = account_scope(data, game, account)
    if data.get('cloud_scope') not in (None, scope):
        return None
    connection = {'account': account, 'cloud_scope': scope, 'cloud_token': token}
    identities = data.get('cloud_identities')
    if isinstance(identities, dict):
        # Keep only identities for this game and Cloud origin, using the same scope format as setup.
        prefix = json.loads(scope)[:2]
        matching = {}
        for key, identity in identities.items():
            try:
                owner = json.loads(key)
            except ValueError:
                continue
            if (isinstance(owner, list) and len(owner) == 3 and owner[:2] == prefix and key != scope
                    and isinstance(identity, dict) and isinstance(identity.get('cloud_token'), str)
                    and len(identity['cloud_token']) >= 32):
                matching[key] = {key: identity[key] for key in CLOUD_ACCOUNT_FIELDS if key in identity}
        if matching:
            connection['cloud_identities'] = matching
    return connection


def previous_cloud_connection(config, game, origin):
    candidates = []
    with suppress(OSError, ValueError, plistlib.InvalidFileException, ET.ParseError,
                  subprocess.SubprocessError, launch_agent.InstallError):
        if (job_config := previous_job_config()) is not None:
            candidates.append(job_config)
    if sys.platform == 'darwin':
        candidates.append(config.parent.with_name('ForeverMCP') / CONFIG)
    for candidate in candidates:
        if candidate != config:
            with suppress(OSError, ValueError, RuntimeError, subprocess.SubprocessError):
                previous = read_owned_config(candidate)
                if connection := matching_cloud_connection(previous, candidate, game, origin):
                    return connection
    return None


def prepare_config(config, game, choose, recovery):
    try:
        current = read_owned_config(config)
        original = current
    except FileNotFoundError:
        original = None
        current = config_defaults(game)
    origin = cloud_origin(current)
    installed = matching_cloud_connection(current, config, game, origin)
    if installed and not choose and not current.get('account_pending') and \
            (config.parent / Path(current['wow_dir']).expanduser()).resolve() == game:
        return True

    connection = installed or previous_cloud_connection(config, game, origin)
    if current.get('cloud_token'):
        pause_existing_companion(recovery)
    if original is not None and recovery is not None:
        # Keep the previous private settings in memory only, until the new job has started.
        current = json.loads(json.dumps(original))
        recovery.callback(write_private_config, config, original)
    if connection and not installed:
        for key in (*CLOUD_ACCOUNT_FIELDS, 'cloud_identities', 'cloud_switch_from'):
            current.pop(key, None)
        current.update(connection)
    if connection:
        # Establish the recovered account before applying an explicit account switch.
        current.update(mode='cloud', wow_dir=str(game))
        current.pop('character', None)
        current.pop('account_pending', None)
        if not choose:
            write_private_config(config, current)
            return True

    current['mode'] = 'cloud'
    save_account_settings(config, current, game, None, 'choice' if choose else 'first', reset_character=True)
    return False


def permanent_home():
    if sys.platform == 'darwin':
        return Path.home() / 'Library/Application Support' / ADDON
    return launch_agent.windows_home()


def installed_program():
    return permanent_home() / launch_agent.helper_program(sys.platform)


def task_call(action, *args, allowed=(0,)):
    return launch_agent.windows_task_call(launch_agent.WINDOWS_TASK, action, *args, allowed=allowed)


task_paused = False  # Setup switched the sign-in task off and has to switch it on again.


def restart_helper():
    global task_paused
    if task_paused:
        launch_agent.resume_windows_task(task_call, permanent_home())
        task_paused = False
    # A missing or disabled task must not hide the failure that setup is about to report.
    with suppress(launch_agent.InstallError):
        task_call('/Run')


def stop_helper(recovery):
    global task_paused
    recovery.callback(restart_helper)  # Before stopping, so that a stop that fails halfway is undone too.
    task_paused = launch_agent.pause_windows_task(task_call, permanent_home()) or task_paused
    launch_agent.stop_windows_helper(task_call, installed_program())


def pause_existing_companion(recovery):
    """Keep the previous companion stopped while setup writes a newly approved first snapshot."""
    if processes.package_family():
        from installer import store_setup
        return store_setup.pause_own(permanent_home(), recovery)
    if sys.platform == 'darwin':
        plist, domain = launch_agent.launchd_location()
        target = f'{domain}/{launch_agent.LABEL}'
        if launch_agent.launchd_loaded(processes.run, target):
            launch_agent.unload_launchd(processes.run, target, time.sleep)
            recovery.callback(launch_agent.scheduler, processes.run, 'launchctl', 'bootstrap', domain, str(plist))
    else:
        stop_helper(recovery)


def give_to_player(folder, sid):
    """Repair a folder that an earlier elevated setup made for administrators only."""
    try:
        if redirected(folder.lstat()):
            return
        for parent, folders, files in os.walk(folder):
            for name in (*folders, *files):
                info = os.lstat(os.path.join(parent, name))
                # Never change a file elsewhere through a link while running as administrator.
                if redirected(info) or stat.S_ISREG(info.st_mode) and info.st_nlink > 1:
                    return
    except FileNotFoundError:
        return
    # Grant first: a new owner no longer has the access that Windows gave to the previous one.
    for change in (['/grant', f'*{sid}:(OI)(CI)(F)'], ['/setowner', f'*{sid}']):
        processes.run([processes.windows_utility('icacls'), str(folder), *change, '/T', '/C', '/L', '/Q'],
                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def repair_addon(game, player):
    # Links in the game folder keep their own checks in install_addon.
    addons = game / 'Interface/AddOns'
    if player and addons.is_dir() and not any(redirected(path.lstat()) for path in (addons.parent, addons)):
        give_to_player(addons / ADDON, player)


def made_by_administrator(home):
    if os.name != 'nt' or processes.elevated():
        return False
    try:
        os.listdir(home)
        for path in (installed_program(), home / CONFIG):
            with suppress(FileNotFoundError), open(path, 'rb', opener=open_regular_file) as stream:
                if not windows_config_owned_by_user(stream.fileno()):
                    return True
    except OSError as error:
        return getattr(error, 'winerror', None) == 5  # Access denied, not a file that is briefly in use.
    return False


def save_replacement(target, cleanup, recovery, *, program=False):
    """Register rollback before committing a replacement. Keep the old file through task registration."""
    try:
        info = target.lstat()
    except FileNotFoundError:
        recovery.callback(target.unlink, missing_ok=True)
        return
    if redirected(info) or not stat.S_ISREG(info.st_mode):
        raise PermissionError
    backup = Path(cleanup.enter_context(tempfile.TemporaryDirectory(dir=target.parent))) / target.name
    shutil.copy2(target, backup)

    def restore():
        # Task registration can already have restarted the previous job using the new image.
        if program and sys.platform == 'win32':
            launch_agent.stop_windows_helper(task_call, target)
        retry_sharing(backup.replace, target)

    recovery.callback(restore)


def copy_program(home, recovery, cleanup):
    source = Path(sys.executable)
    mac = sys.platform == 'darwin'
    target = home / launch_agent.helper_program(sys.platform)
    if (not mac or not target.is_symlink()) and target.is_file() and filecmp.cmp(source, target, shallow=False):
        if mac:
            target.chmod(0o700)
        return
    with tempfile.TemporaryDirectory(dir=home) as staging:
        staged = Path(staging) / target.name
        shutil.copyfile(source, staged)
        if not mac and target.exists():
            stop_helper(recovery)
        # Register only after a successful swap. A locked image must remain untouched.
        rollback = ExitStack()
        save_replacement(target, cleanup, rollback, program=True)
        if mac:
            staged.chmod(0o700)
            staged.replace(target)
            recovery.callback(rollback.close)
            return
        # Windows or an antivirus scan can hold the image open briefly after the process has ended.
        deadline = time.monotonic() + 10
        while True:
            try:
                staged.replace(target)
                recovery.callback(rollback.close)
                return
            except PermissionError:
                if time.monotonic() >= deadline:
                    raise
                time.sleep(0.1)


def helper_version(root):
    try:
        path = root / 'data/helper-release.json'
        with open(path, 'rb', opener=open_regular_file) as stream:
            version = json.load(stream)['version']
        if isinstance(version, str) and re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version):
            return tuple(map(int, version.split('.')))
    except (FileNotFoundError, ValueError, KeyError, TypeError):
        pass
    return None


def copy_payload(home, cleanup=None, recovery=None):
    paths = [EXAMPLE, Path('data/forever_content.json'), Path('data/helper-release.json')]
    for notice in ('COPYING', 'COPYING.expat'):
        if (PAYLOAD / 'native-update' / notice).is_file():
            paths.append(Path('native-update') / notice)
    if (PAYLOAD / 'data/data-catalog.json').is_file():
        paths.append(Path('data/data-catalog.json'))
    paths.extend(path.relative_to(PAYLOAD) for path in (PAYLOAD / 'addon' / ADDON).rglob('*') if path.is_file())
    with tempfile.TemporaryDirectory(dir=home) as staging:
        for relative in paths:
            target = home / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            staged = Path(staging) / 'payload'
            shutil.copyfile(PAYLOAD / relative, staged)
            if recovery is not None:
                save_replacement(target, cleanup, recovery)
            retry_sharing(staged.replace, target)


def install_task(config, app=None):
    log = launch_agent.log_file(sys.platform, Path.home())
    args = launch_agent.companion_command(config)
    if sys.platform == 'darwin':
        # The bundle signature seals Info.plist. Its executable cannot be moved out on its own.
        # Never register a disk image or the temporary place where macOS runs a downloaded app.
        if current_app():
            args[0] = str((app or installed_app()) / 'Contents/MacOS/ForeverLink')
        log.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        plist, domain = launch_agent.launchd_location()
        launch_agent.install_launchd(plist, launch_agent.launchd_plist(args, log), domain)
        return
    global task_paused
    xml = launch_agent.windows_task(args, log, processes.windows_sid(), elevated=processes.elevated())
    # Registration calls schtasks /Run, starting the companion outside the setup console.
    launch_agent.install_windows_task(launch_agent.WINDOWS_TASK, xml, installed_program(), paused=task_paused)
    task_paused = False  # Only now. A failure on the way there still has to switch it on.
    launch_agent.remove_old_launcher(config.parent)


def app_disappeared():
    """Security software can remove the program a moment after setup started it. Only Windows is known to do this."""
    return sys.platform == 'win32' and not processes.package_family() and not installed_program().is_file()


def open_guide(config, destination):
    # A network that cuts the website still reaches the page the helper serves on this computer.
    destination = destination if cloud_route.reachable(destination) else None
    return pair_page.open_page(config, wait=25, serve=False, report_errors=False, destination=destination)


def run_companion(argv):
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument('--config', type=Path, default=permanent_home() / CONFIG)
    parser.add_argument('--autostart-log', type=Path)
    options, extra = parser.parse_known_args(argv)
    config = options.config.expanduser().resolve()
    if FROZEN and 'FOREVER_WOW_DIR' in os.environ:
        # Use the same normalization as setup. A stale override falls back to the saved choice.
        if override := game_folder(os.environ.pop('FOREVER_WOW_DIR')):
            os.environ['FOREVER_WOW_DIR'] = str(override)
    sys.argv[1:] = ['--config', str(config), *extra]
    if options.autostart_log:
        sys.argv.extend(('--autostart-log', str(options.autostart_log)))
    if FROZEN and sys.platform == 'darwin' and current_app() in launch_agent.mac_apps():
        threading.Thread(target=leave_with_app, args=(current_app(),), daemon=True).start()
    return companion.main()


def unlink_startup():
    if sys.platform == 'darwin':
        launch_agent.remove_launchd(*launch_agent.launchd_location())
    else:
        launch_agent.remove_windows_task(launch_agent.WINDOWS_TASK, installed_program(), call=task_call)
    pair_page.remove_shortcut(permanent_home() / CONFIG, sys.platform)


def register_uninstall(home):
    import winreg
    script = home / 'ForeverLink-remove.js'
    contents = (PAYLOAD / 'installer/ForeverLink-remove.js').read_bytes()
    if not script.is_file() or script.read_bytes() != contents:
        launch_agent.replace_job_file(script, contents)
    version = json.loads((PAYLOAD / 'data/helper-release.json').read_text(encoding='utf-8'))['version']
    values = {
        'DisplayName': ADDON, 'Publisher': ADDON, 'DisplayVersion': version,
        'InstallLocation': str(home), 'DisplayIcon': str(home / 'ForeverLink.exe'),
        'UninstallString': subprocess.list2cmdline([processes.windows_utility('wscript'), str(script)]),
        'NoModify': 1, 'NoRepair': 1,
    }
    key = r'Software\Microsoft\Windows\CurrentVersion\Uninstall\ForeverLink'
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key) as handle:
        for name, value in values.items():
            kind = winreg.REG_DWORD if isinstance(value, int) else winreg.REG_SZ
            winreg.SetValueEx(handle, name, 0, kind, value)


def installed_app():
    return launch_agent.mac_app()


def already_installed():
    """A copy that was only dragged into place has not been set up yet."""
    if processes.package_family():
        return (permanent_home() / CONFIG).is_file()
    return installed_program().is_file() or sys.platform == 'darwin' and (
        launch_agent.launchd_file().is_file() or installed_app().is_dir() and installed_app() != current_app())


def setup_kind():
    """What this setup does for the player: 'install', 'update', 'repair' after the program vanished or to install the
    same version again, or 'again' after the player removed ForeverLink and kept the settings.

    Only the first needs consent: an account in the settings proves that the player agreed before."""
    home = permanent_home()
    agreed = False
    with suppress(OSError, ValueError, AttributeError):
        agreed = bool(read_owned_config(home / CONFIG).get('cloud_token'))
    # On a Mac, an app that was only dragged into place looks installed although nobody saw the disclosure.
    dragged = sys.platform == 'darwin' and not agreed and not launch_agent.launchd_file().is_file()
    if already_installed() and not dragged:
        if processes.package_family():
            return 'repair'  # Windows updates that app itself.
        return 'repair' if helper_version(home) == helper_version(PAYLOAD) else 'update'
    if agreed:
        # Removal takes our data folder along. Security software takes only the program.
        return 'repair' if sys.platform == 'win32' and helper_version(home) else 'again'
    return 'install'


def release_notes(zh, count=3):
    """The first notes about the app itself from docs/RELEASE-NOTES.md, which has a Chinese line below each English one.
    The program brings only the section of its own version."""
    with suppress(OSError, UnicodeError, TypeError):
        text = (PAYLOAD / 'docs/RELEASE-NOTES.md').read_text(encoding='utf-8')
        section = text.split(f'## {own_version()}\n', 1)[1].split('\n## ', 1)[0]
        lines = [line[2:].replace('`', '').replace('**', '') for line in section.splitlines() if line.startswith('- ')]
        pairs = zip(lines[::2], lines[1::2])
        other = 'On Windows,' if sys.platform == 'darwin' else 'On a Mac,'
        return [pair[zh] for pair in pairs if not pair[0].startswith(('Addon:', 'Cloud:', other))][:count]
    return []


def own_version():
    return '.'.join(map(str, helper_version(PAYLOAD) or ()))


def current_app():
    binary = Path(sys.executable)
    if (sys.platform == 'darwin' and binary.parent.name == 'MacOS' and binary.parent.parent.name == 'Contents'
            and binary.parent.parent.parent.suffix == '.app'):
        return binary.parent.parent.parent
    return None


def opens_home():
    """Any copy of the app, such as one dragged to /Applications, leads to an install that is as new as itself."""
    app = current_app()
    if not app or app == installed_app():
        return bool(app)
    return installed_app().is_dir() and (helper_version(permanent_home()) or ()) >= (helper_version(PAYLOAD) or (0,))


def check_app(path):
    if redirected(path.lstat()) or not path.is_dir():
        raise PermissionError
    with (path / 'Contents/Info.plist').open('rb') as stream:
        if plistlib.load(stream).get('CFBundleIdentifier') != launch_agent.APP_ID:
            raise PermissionError


def writable_app(app):
    """False when replacing this copy needs an administrator, or when something else has its name."""
    if app.is_symlink() or app.exists():
        try:
            check_app(app)
        except (OSError, ValueError, plistlib.InvalidFileException):
            return False
        return os.access(app, os.W_OK) and os.access(app.parent, os.W_OK)
    return os.access(app.parent, os.W_OK)


def retire_copies(app):
    """Leave one icon: remove our app from its other place. Another account's copy is read-only and stays."""
    for other in launch_agent.mac_apps():
        if other != app and other.is_dir() and writable_app(other):
            with suppress(OSError):
                shutil.rmtree(other)


def install_app(source, recovery, cleanup):
    shared, own = launch_agent.mac_apps()
    target = source if source in (shared, own) else shared if writable_app(shared) else own
    check_app(source)
    target.parent.mkdir(parents=True, exist_ok=True)
    # Keep the old signed bundle until the new startup job has been registered.
    if source == target:
        return target
    staging = Path(cleanup.enter_context(tempfile.TemporaryDirectory(dir=target.parent)))
    staged, old = staging / target.name, staging / 'previous.app'
    if Path('/usr/bin/ditto').is_file():
        # Preserve the notarization ticket, extended attributes and resource forks.
        processes.run(['/usr/bin/ditto', str(source), str(staged)], check=True, capture_output=True)
    else:
        shutil.copytree(source, staged, symlinks=True)
    if target.exists() or target.is_symlink():
        check_app(target)
        target.rename(old)
    try:
        staged.rename(target)
    except OSError:
        if old.exists():
            old.rename(target)
        raise

    def restore():
        target.rename(staged)
        if old.exists():
            old.rename(target)

    recovery.callback(restore)
    return target


def remove_tree(parent, name):
    # The parent stays pinned through the last unlink. Never follow a reparse point.
    with ExitStack() as stack:
        folder = parent.child(stack, name, name)
        for child in folder.names():
            info = folder.info(child)
            if redirected(info):
                raise UnsafeLink(name)
            if stat.S_ISDIR(info.st_mode):
                remove_tree(folder, child)
            else:
                os.unlink(folder.entry(child), dir_fd=folder.fd)
    os.rmdir(parent.entry(name), dir_fd=parent.fd)


def remove_updater_data():
    """What the system and the updater keep about this app: the last check, its window position and downloads."""
    if sys.platform == 'darwin':
        with suppress(OSError, subprocess.SubprocessError):
            processes.run(['/usr/bin/defaults', 'delete', launch_agent.APP_ID], capture_output=True, timeout=5)
        library = Path.home() / 'Library'
        for name in ('Caches', 'HTTPStorages', 'WebKit'):
            folder = library / name / launch_agent.APP_ID
            with suppress(OSError):
                if not redirected(folder.lstat()):
                    shutil.rmtree(folder)
    elif sys.platform == 'win32':
        import winreg
        for key in (r'Software\ForeverLink\ForeverLink\WinSparkle', r'Software\ForeverLink\ForeverLink', r'Software\ForeverLink'):
            with suppress(OSError):  # A key that still has other keys inside stays.
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, key)


def remove_install(game, *, remove_addon, remove_data):
    home, by_hand = permanent_home(), False
    with ExitStack() as stack:
        home.mkdir(mode=0o700, parents=True, exist_ok=True)
        root = Directory(stack, home)
        if not stack.enter_context(file_lock(home / 'setup.lock', wait=False)):
            raise launch_agent.InstallError('busy')
        unlink_startup()
        if remove_addon and game:
            if game.name.lower() != '_forever_':
                raise PermissionError
            with suppress(FileNotFoundError):
                _, addons = addon_folders(stack, game)
                with ExitStack() as check:
                    if not addon_version(addons.child(check, ADDON, ADDON)):
                        raise PermissionError
                remove_tree(addons, ADDON)
        for name in (launch_agent.OLD_LAUNCHER, 'pair-shortcut.sha256'):
            (home / name).unlink(missing_ok=True)
        for name in ('addon', 'examples', 'data', 'native-update'):
            with suppress(FileNotFoundError):
                folder = root.child(stack, name, name)
                if name == 'addon':
                    remove_tree(folder, ADDON)
                else:
                    for file in (('COPYING', 'COPYING.expat') if name == 'native-update' else
                                 ('forever_content.json', 'helper-release.json', 'data-catalog.json')
                                 if name == 'data' else (EXAMPLE.name,)):
                        with suppress(FileNotFoundError):
                            os.unlink(folder.entry(file), dir_fd=folder.fd)
        if remove_data:
            with suppress(FileNotFoundError):
                remove_tree(root, '.forever-state')
            for name in (CONFIG, CONFIG + '.lock', 'pair-launch.key', 'pair-launch.lock', 'cloud-route.json', 'language'):
                (home / name).unlink(missing_ok=True)
            log = launch_agent.log_file(sys.platform, Path.home())
            with suppress(FileNotFoundError):
                logs = Directory(stack, log.parent)
                for path in (log, launch_agent.stack_log(log)):
                    with suppress(FileNotFoundError):
                        os.unlink(logs.entry(path.name), dir_fd=logs.fd)
            with suppress(OSError):  # Kept when it holds anything of the player's own.
                log.parent.rmdir()
            remove_updater_data()
        if sys.platform == 'darwin':
            installed_program().unlink(missing_ok=True)
            app = installed_app()
            retire_copies(app)
            if app.exists():
                check_app(app)
                # macOS asks for an administrator when the player drags it. This window cannot.
                if not (by_hand := not writable_app(app)):
                    shutil.rmtree(app)
    for name in ('addon', 'examples', 'data', 'native-update'):
        with suppress(OSError):
            (home / name).rmdir()
    with suppress(OSError):
        (home / 'setup.lock').unlink()
        home.rmdir()
    if by_hand:
        raise SetupFailure('trash_app')


class SetupFailure(Exception):
    """Only an action key is passed to the UI. Never expose raw exceptions or paths."""


def configured_game():
    config = permanent_home() / CONFIG
    with suppress(OSError, ValueError, TypeError, launch_agent.InstallError, plistlib.InvalidFileException):
        if not config.exists() and sys.platform == 'darwin':
            config = previous_job_config() or config.parent.with_name('ForeverMCP') / CONFIG
        elif not config.exists() and processes.package_family():
            config = launch_agent.downloaded_home() / CONFIG
        game = read_owned_config(config).get('wow_dir')
        if game:
            return game_folder(config.parent / Path(game).expanduser())
    return None


def delete_account():
    from cloud_client import manage_cloud
    home = permanent_home()
    with file_lock(home / 'setup.lock', wait=False) as acquired, ExitStack() as recovery:
        if not acquired:
            raise launch_agent.InstallError('busy')
        if not read_owned_config(home / CONFIG).get('cloud_token'):
            raise ValueError('No linked cloud account')
        pause_existing_companion(recovery)
        manage_cloud(home / CONFIG, 'delete')


def home_url(wait=20):
    deadline = time.monotonic() + wait
    while not (url := pair_page.launch_url(permanent_home() / CONFIG, pair_page.PORT)) and time.monotonic() < deadline:
        time.sleep(1)
    return url


def open_home(wait=20):
    from installer.setup_page import app_window
    if current_app():
        url = home_url(0) or launch_agent.start_helper() and home_url(wait)
        if not url:
            return 1  # The setup window repairs the helper. More waiting would show the player nothing.
        if app_window(url):
            return 0
    return pair_page.open_page(permanent_home() / CONFIG, wait=20, serve=False, report_errors=False)


def run_window(t, *, remove=False):
    from installer.setup_page import show
    return show(sys.modules[__name__], t, remove=remove)


def report_error(t, message):
    print(message, file=sys.stderr, flush=True)
    return 1


def run_setup(game_option, dry_run, uninstall, t, *, choose=False, addon_only=False, progress=None):
    step = 'game'

    def fail(message):
        if progress:
            raise SetupFailure('game_error' if step == 'game' else 'retry')
        return report_error(t, message)

    def show(key):
        nonlocal step
        step = key
        if progress:
            progress(key)
            return
        print((t['preview'] if dry_run else '') + t[key], flush=True)

    def select_game():
        if game_option is None:
            candidates = discover_game()
        else:
            selected = game_folder(game_option)
            candidates = [selected] if selected else []
        if progress and not candidates:
            return None
        if len(candidates) == 1:
            return candidates[0]
        if sys.platform == 'darwin' and (sys.stdin is None or not sys.stdin.isatty()):
            if candidates:
                prefix = t['preview'] if dry_run else ''
                print(prefix + t['game_auto'].format(game=candidates[0]), flush=True)
                return candidates[0]
            return None
        return None if dry_run else pick_game(candidates, t['folder'])

    try:
        if dry_run:
            if uninstall:
                show('uninstall')
                return 0
            game = select_game()
            if not game:
                return fail(t['game_error'])
            check_game_folders(game)
            for key in ('game', 'addon') if addon_only else STEPS:
                show(key)
            return 0
        if not FROZEN or sys.platform not in ('win32', 'darwin'):
            return fail(t['unsupported'])

        if progress and (not game_option or not game_folder(game_option)):
            raise SetupFailure('game_error')
        home = permanent_home()
        player = processes.windows_sid() if processes.elevated() and not uninstall else None
        if player:
            processes.own_new_files(player)
        if addon_only and not uninstall:
            # No program copy, settings, sign-in task or network: the addon's own files only.
            show('game')
            game = select_game()
            if not game:
                return fail(t['game_error'])
            show('addon')
            repair_addon(game, player)
            restart = t['restart_wow'] if wow_running() else ''
            install_addon(PAYLOAD / 'addon' / ADDON, game)
            if progress and restart:
                progress('restart_wow')
            if not progress:
                print(t['done_addon'].format(restart=restart).strip(), flush=True)
            return 0

        if not uninstall and not progress:
            print(t['privacy'], flush=True)
        if processes.package_family():
            if uninstall:
                return fail(t['unsupported'])  # Windows removes the app.
            from installer import store_setup
            show('game')
            game = select_game()
            if not game:
                return fail(t['game_error'])
            restart = wow_running()
            kept = store_setup.install(sys.modules[__name__], game, show, choose=choose)
            if progress:
                if restart:
                    progress('restart_wow')
            else:
                print(t['done_linked' if kept else 'done'].format(restart=f"{t['restart_wow']} " if restart else ''), flush=True)
            return 0
        if sys.platform == 'win32' and not uninstall and store_app.configured_elsewhere():
            if progress:
                raise SetupFailure('store_app')
            from installer.setup_window import words
            return fail(words(t is TEXT['zh-CN'])['store_app'])
        show('uninstall' if uninstall else 'home')
        if player:
            for folder in (home, launch_agent.log_file(sys.platform, Path.home()).parent):
                give_to_player(folder, player)
        with file_lock(home / 'setup.lock', wait=False) as acquired, ExitStack() as cleanup, ExitStack() as recovery:
            if not acquired:
                return fail(t['busy'])
            if uninstall:
                unlink_startup()
                print(t['removed'], flush=True)
                return 0
            upgrading, missing = already_installed(), not installed_program().is_file()
            if upgrading and (helper_version(home) or ()) > (helper_version(PAYLOAD) or ()):
                return fail(t['setup_again'])
            app = install_app(current_app(), recovery, cleanup) if current_app() else None
            if not app:
                copy_program(home, recovery, cleanup)
            copy_payload(home, cleanup, recovery)
            show('game')
            game = select_game()
            if not game:
                return fail(t['game_error'])

            validate_save_folders(game)
            show('addon')
            repair_addon(game, player)
            restart = f"{t['restart_wow']} " if wow_running() else ''
            try:
                install_addon(PAYLOAD / 'addon' / ADDON, game)
            except UnsafeLink as error:
                # An individually linked addon is managed elsewhere. Never traverse or replace it.
                if not upgrading or error.section != ADDON:
                    raise
            show('config')
            config = home / CONFIG
            with file_lock(config.with_name(config.name + '.lock'), timeout=5) as locked:
                if not locked:
                    return fail(t['busy'])
                kept = prepare_config(config, game, choose, recovery)
            if kept and not progress:
                print(t['kept'], flush=True)
            show('shortcut')
            previous = None
            if app or (sys.platform == 'win32' and (progress or getattr(sys, 'frozen', False))):
                with suppress(OSError, ValueError, launch_agent.InstallError, plistlib.InvalidFileException, ET.ParseError):
                    previous = previous_job_config()
            show('task')
            if sys.platform == 'win32' and (progress or getattr(sys, 'frozen', False)):
                save_replacement(home / 'ForeverLink-remove.js', cleanup, recovery)
                register_uninstall(home)
            install_task(config, app)
            recovery.pop_all()
            try:
                shortcut = pair_page.create_shortcut(config, sys.platform, executable=app or installed_program(),
                                                     previous_config=previous, repair=missing)
            except (OSError, subprocess.SubprocessError):
                shortcut = None
            if app:
                retire_copies(app)
                with suppress(OSError):
                    installed_program().unlink(missing_ok=True)
            show('start')
            if not shortcut and not progress:
                # Desktop access can be denied independently of the installation.
                print(t['shortcut_error'], file=sys.stderr, flush=True)
            if progress:
                if restart:
                    progress('restart_wow')
                if not shortcut:
                    progress('shortcut_error')
                return 0
            guide_status = open_guide(config, t['connect_url'])
            if app_disappeared():
                return fail(t['disappeared'])
            if guide_status:
                return fail(t['guide_port_busy' if guide_status == pair_page.PORT_BUSY else 'guide_error'])
            print(t['done_linked' if kept else 'done'].format(restart=restart), flush=True)
            return 0
    except (launch_agent.InstallError, OSError, ValueError, subprocess.SubprocessError) as error:
        if progress:
            if isinstance(error, launch_agent.HelperRunning):
                raise SetupFailure('running') from None
            if sys.platform == 'win32' and not processes.elevated() and (
                    step == 'task' and isinstance(error, launch_agent.InstallError) or
                    step in ('home', 'config', 'task') and isinstance(error, PermissionError) and made_by_administrator(home)):
                raise SetupFailure('repair') from None
            raise SetupFailure('game_error' if step in ('game', 'addon') else 'retry') from None
        if isinstance(error, UnsafeLink):
            return report_error(t, t.get('unsafe_link', str(error)).format(section=error.section, reason=error.reason))
        again = t['uninstall_again' if uninstall else 'setup_again']
        if isinstance(error, launch_agent.HelperRunning):
            return fail(t['helper_running'].format(again=again))
        if sys.platform == 'win32' and not uninstall and not processes.elevated() and (
                step == 'task' and isinstance(error, launch_agent.InstallError) or
                step in ('home', 'config', 'task') and isinstance(error, PermissionError) and made_by_administrator(home)):
            detail = str(error) if isinstance(error, launch_agent.InstallError) else failure_detail(error)
            return fail(t['admin_once'].format(reason=f'{step}, {detail}'))
        blocked = getattr(error, 'filename2', None) or getattr(error, 'filename', None)
        if sys.platform == 'win32' and step in ('home', 'config', 'task') and isinstance(error, PermissionError) and blocked:
            return fail(t['locked'].format(file=Path(blocked).name, reason=failure_detail(error), again=again))
        reason = failure_detail(error) if step in ('game', 'addon') else type(error).__name__
        failure = t['failed'].format(step=t[step], reason=reason)
        if step == 'addon' and isinstance(error, PermissionError):
            failure += '\n' + t['permission']
        return fail(failure)


def moved_job(app, config):
    """True when our own helper still starts from another place. A source checkout keeps its own settings and job."""
    with suppress(OSError, ValueError, plistlib.InvalidFileException):
        if config.is_file() and previous_job_config() == config:
            job = plistlib.loads(launch_agent.launchd_file().read_bytes())
            return job['ProgramArguments'][0] != str(app / 'Contents/MacOS/ForeverLink')
    return False


def leave_with_app(app, *, sleep=time.sleep):
    """Dragging the app to the Trash is how Mac players remove apps. Remove the sign-in job too, because macOS would
    start the missing program again every 30 seconds. An update or a new copy is missing for a moment only."""
    missing = 0
    while missing < 3:
        sleep(10)
        missing = 0 if (app / 'Contents/Info.plist').is_file() else missing + 1
    plist, domain = launch_agent.launchd_location()
    config = permanent_home() / CONFIG
    if moved_job(app, config) or not plist.is_file():
        return
    with suppress(OSError):
        pair_page.remove_shortcut(config, sys.platform)
    plist.unlink(missing_ok=True)  # First, because unloading the job ends this process.
    with suppress(launch_agent.InstallError, OSError, subprocess.SubprocessError):
        launch_agent.remove_launchd(plist, domain)


def finish_app_update():
    """The app was replaced in place, by Sparkle or by dragging a new one over it, or dragged to /Applications beside
    an older install. Refresh the bundled data, point the job at this copy and restart it, never WoW.
    Return True when it did."""
    home = permanent_home()
    if not home.is_dir():
        return
    with file_lock(home / 'setup.lock', wait=False) as acquired, ExitStack() as cleanup, ExitStack() as recovery:
        old, own = helper_version(home), helper_version(PAYLOAD) or ()
        if not acquired or not old or old > own:
            return
        app, config = current_app(), home / CONFIG
        moved = app in launch_agent.mac_apps() and moved_job(app, config)
        if old == own and not moved:
            return
        copy_payload(home, cleanup, recovery)
        install_task(config, app)
        recovery.pop_all()
        if moved:
            with suppress(OSError, subprocess.SubprocessError):
                pair_page.create_shortcut(config, sys.platform, executable=app)
            retire_copies(app)
            with suppress(OSError):
                installed_program().unlink(missing_ok=True)
        return True


def main(argv=None):
    ensure_streams()
    if FROZEN and sys.platform == 'darwin':
        # The bundled Python cannot use an OpenSSL path from the build machine.
        os.environ.setdefault('SSL_CERT_FILE', '/etc/ssl/cert.pem')
    argv = sys.argv[1:] if argv is None else argv
    packaged = processes.package_family()
    if packaged and argv == ['--companion']:  # The startup task in the package manifest.
        return store_app.watch(permanent_home() / CONFIG)
    if argv[:1] == ['--companion']:
        return run_companion(argv[1:])
    if FROZEN:  # Setup starts no worker, but its window or a browser can open this app again.
        os.environ.update(processes.fresh_env())
    if packaged and not argv:
        from installer import store_setup
        with suppress(OSError, ValueError, subprocess.SubprocessError, launch_agent.InstallError):
            if store_setup.configured(sys.modules[__name__]) and store_setup.open_home(sys.modules[__name__]) == 0:
                return 0
        return run_window(messages())
    if FROZEN and sys.platform == 'win32' and not packaged:
        if len(argv) == 2 and argv[0] == '--check-update':
            return updater.windows_main(argv[1])
        if argv == ['--update']:
            t = messages()
            if wow_running():
                message = ('请完全退出《魔兽世界：无限》，然后在客户端中再次点击「更新」。' if t is TEXT['zh-CN'] else
                           'Quit WoW Forever completely, then click Update in ForeverLink again.')
                ctypes.windll.user32.MessageBoxW(None, message, ADDON, 0x40)
                return 1
            return run_window(t)
    if FROZEN and sys.platform in ('win32', 'darwin') and (not argv or argv == ['--remove']):
        if not argv and sys.platform == 'darwin' and opens_home():
            with suppress(OSError, ValueError, subprocess.SubprocessError, launch_agent.InstallError):
                # The first start of a replaced app is slow: macOS checks it, and the helper unpacks.
                if open_home(60 if finish_app_update() else 20) == 0:
                    return 0
        return run_window(messages(), remove=bool(argv))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--game')
    parser.add_argument('--uninstall', action='store_true')
    parser.add_argument('--addon-only', action='store_true', help='Install the addon without the helper; nothing is uploaded')
    parser.add_argument('--prepare-cloud-config', type=Path, help=argparse.SUPPRESS)
    parser.add_argument('--choose-account', action='store_true', help='Explicitly select a different WoW account')
    if not FROZEN:
        parser.add_argument('--check-game-folders', action='store_true', help=argparse.SUPPRESS)
        parser.add_argument('--install-linked-addon', type=Path, help=argparse.SUPPRESS)
        parser.add_argument('--replace-addon', action='store_true', help=argparse.SUPPRESS)
    options = parser.parse_args(argv)
    t = messages()
    if not FROZEN and (options.check_game_folders or options.install_linked_addon):
        operation = 'WoW folder check' if options.check_game_folders else 'Linked AddOns install'
        try:
            game = game_folder(options.game) if options.game else None
            if not game:
                return report_error(t, t['game_error'])
            if options.check_game_folders:
                print(json.dumps(check_game_folders(game)))
            elif not install_addon(PAYLOAD / 'addon' / ADDON, game, expected_link=options.install_linked_addon,
                                   replace=options.replace_addon):
                raise FolderCheckFailed('the installed ForeverLink path is not a directory')
        except UnsafeLink as error:
            return report_error(t, str(error))
        except (OSError, ValueError) as error:
            return report_error(t, f'{operation} failed ({failure_detail(error)}). {t["permission"]}')
        return 0
    if options.prepare_cloud_config:
        config = options.prepare_cloud_config.resolve()
        game = game_folder(options.game) if options.game else None
        if not game:
            return report_error(t, t['game_error'])
        try:
            with file_lock(config.with_name(config.name + '.lock'), timeout=5) as locked:
                if not locked:
                    return report_error(t, t['busy'])
                select_account(config, game, choose=options.choose_account)
        except (OSError, ValueError) as error:
            return report_error(t, str(error))
        return 0
    return run_setup(options.game, options.dry_run, options.uninstall, t, choose=options.choose_account,
                     addon_only=options.addon_only)


if __name__ == '__main__':
    raise SystemExit(main())
