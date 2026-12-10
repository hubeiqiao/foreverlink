#!/usr/bin/env python3
"""Install the ForeverLink Cloud helper and run its bundled companion."""
import argparse
from contextlib import ExitStack, redirect_stderr, redirect_stdout, suppress
import csv
import ctypes
from datetime import datetime, timezone
import filecmp
import io
import json
import locale
import multiprocessing
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import webbrowser

FROZEN = getattr(sys, 'frozen', False)
PAYLOAD = Path(sys._MEIPASS) if FROZEN else Path(__file__).resolve().parents[1]
# Load the script-local modules from the bundled companion directory so their __file__
# paths still resolve the bundled data directory one level above.
sys.path.insert(0, str(PAYLOAD / 'companion'))
if __name__ == '__main__':
    sys.dont_write_bytecode = True
    multiprocessing.freeze_support()

import companion
import launch_agent
import pair_page
import processes
from cloud_client import ENROLLMENT_PAUSED, cloud_command, link_browser
from forever_config import (
    Config, NoCharacterSave, account_folders, default_game_dirs, discover, load_config, save_account_settings,
)
from helper_mark import mark_helper
from state_files import file_lock
from sync import UPLOAD_ERRORS, refresh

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
VERSION = re.compile(r'^## Version:[ \t]*([0-9]+(?:\.[0-9]+)*)(?:-([\w.-]+))?(?:\+[\w.-]+)?[ \t]*$', re.M)

TEXT = {
    'en': {
        'title': 'ForeverLink Setup',
        'preview': 'Dry run: ',
        'home': r'Prepare %LOCALAPPDATA%\ForeverLink.',
        'game': 'Find World of Warcraft: Forever.',
        'addon': 'Install or update the ForeverLink addon.',
        'config': 'Select a WoW account for uploads.',
        'cloud': 'Register the companion with ForeverLink Cloud.',
        'link': 'Open the default browser to link it.',
        'shortcut': 'Create the ForeverLink Pairing desktop shortcut.',
        'account_missing': 'No account was approved. Run setup again when you are ready to confirm your WoW account.',
        'account_terminal': 'Run the helper from an interactive Terminal to approve the WoW account.',
        'account_confirm': 'Use WoW account {account}? Uploads begin after you approve. First character: {name}, level {level}, class {player_class}.',
        'account_choose': 'Which WoW account folder is yours? Enter its number:',
        'choose_in_guide': 'Choose your WoW account in the local ForeverLink Pairing guide before uploading.',
        'first_save': 'With the addon enabled, type /reload in game, then approve the account and character in ForeverLink Pairing.',
        'task': 'Schedule the companion to start at sign-in.',
        'start': 'Start the companion and open the local guide.',
        'enrollment_paused': 'New ForeverLink accounts are paused. Try setup again later.',
        'confirm_browser': 'In the browser, click Confirm link. If your assistant uses a different browser, choose Copy link to open in another browser first.',
        'done': 'Setup complete. The ForeverLink addon is installed too. Open WoW and log in: the guide in the game shows the last two steps.',
        'done_restart': 'Setup complete. The ForeverLink addon is installed too. Quit WoW completely, reopen it and log in: the guide in the game shows the last two steps.',
        'done_in_game': 'Setup complete. The ForeverLink addon is installed too. The guide in the game shows the last two steps.',
        'enter': 'Press Enter to close.',
        'folder': 'Choose your World of Warcraft or _forever_ folder',
        'game_error': 'No valid game folder selected. In Battle.net, choose Show in Explorer and run setup again.',
        'cloud_error': 'Cloud registration failed. Check your connection and run setup again.',
        'link_error': 'Open the ForeverLink Pairing shortcut and select Link this browser.',
        'shortcut_error': 'Desktop shortcut unavailable. Run the companion with --pair-page to pair.',
        'guide_error': 'The guide could not open. Wait a moment, then use the ForeverLink Pairing shortcut.',
        'unsupported': 'Run ForeverLinkSetup.exe on Windows to install. Use --dry-run to preview from source.',
        'busy': 'Another ForeverLink setup is running. Try again when it finishes.',
        'failed': 'Setup could not finish this step: {step} ({reason})',
        'permission': 'Check that you can write to the game folder, then run setup again.',
        'uninstall': 'Remove companion autostart and the ForeverLink Pairing shortcut.',
        'removed': 'Companion autostart and pairing shortcut removed.',
    },
    'zh-CN': {
        'title': 'ForeverLink 安装',
        'preview': '预览：',
        'home': r'准备 %LOCALAPPDATA%\ForeverLink 安装目录。',
        'game': '查找《魔兽世界：无限》。',
        'addon': '安装或更新 ForeverLink 插件。',
        'config': '选择要上传的魔兽账号。',
        'cloud': '将助手注册到 ForeverLink 云服务。',
        'link': '打开默认浏览器并绑定。',
        'shortcut': '创建 ForeverLink 配对桌面快捷方式。',
        'account_missing': '尚未确认任何账号。准备好确认魔兽账号后，请重新运行安装程序。',
        'account_terminal': '请在交互式终端中运行助手并确认魔兽账号。',
        'account_confirm': '使用魔兽账号 {account}？确认后开始上传。首个角色：{name}，等级 {level}，职业 {player_class}。',
        'account_choose': '哪个魔兽账号文件夹是你的？请输入编号：',
        'choose_in_guide': '首次上传前，请在本地 ForeverLink 配对指南中选择你的魔兽账号。',
        'first_save': '启用插件后，在游戏中输入 /reload，然后在 ForeverLink 配对页面批准账号和角色。',
        'task': '设置助手在登录 Windows 时启动。',
        'start': '启动助手并打开本地指南。',
        'enrollment_paused': '新账号注册暂缓，请稍后再运行安装程序。',
        'confirm_browser': '请在浏览器中点击「确认关联」。如果 AI 助手使用其他浏览器，请先选择「复制链接，在其他浏览器中打开」。',
        'done': '完成，游戏插件也一起装好了。打开魔兽世界登录角色，游戏里会弹出教程，带你做完最后两步。',
        'done_restart': '完成，游戏插件也一起装好了。请完全退出魔兽世界再重新打开，登录角色后游戏里会弹出教程，带你做完最后两步。',
        'done_in_game': '完成，游戏插件也一起装好了。游戏里的教程会带你做完最后两步。',
        'enter': '按回车键关闭。',
        'folder': '请选择 World of Warcraft 或 _forever_ 文件夹',
        'game_error': '未选择有效的游戏目录。请在战网中选择「在资源管理器中显示」，然后重新安装。',
        'cloud_error': '云服务注册失败。请检查网络连接后重新运行安装程序。',
        'link_error': '请打开本地指南，并选择「关联此浏览器」。',
        'shortcut_error': '无法创建桌面快捷方式。请打开 http://127.0.0.1:47615/ 查看指南。',
        'guide_error': '无法打开指南。请稍等片刻，然后访问 http://127.0.0.1:47615/。',
        'unsupported': '请在 Windows 中运行 ForeverLinkSetup.exe。源码可通过 --dry-run 预览。',
        'busy': '另一个 ForeverLink 安装程序正在运行。请等待完成后重试。',
        'failed': '无法完成此步骤：{step}（{reason}）',
        'permission': '请确认游戏目录可写，然后重新运行安装程序。',
        'uninstall': '移除助手的开机登录启动项和 ForeverLink 配对快捷方式。',
        'removed': '已移除助手的登录启动项和配对快捷方式。',
    },
}
MAC_TEXT = {
    'en': {
        'home': 'Prepare ~/Library/Application Support/ForeverLink.',
        'game_auto': 'Found multiple WoW installations. Using {game} because there is no interactive terminal.',
        'game_error': 'No valid game folder selected. In Battle.net, choose Show in Finder and run setup again.',
        'unsupported': 'Run the bundled ForeverLinkSetup-macos to install. Use --dry-run to preview from source.',
    },
    'zh-CN': {
        'home': '准备 ~/Library/Application Support/ForeverLink 安装目录。',
        'game_auto': '找到多个魔兽世界安装目录。当前没有交互式终端，将使用 {game}。',
        'task': '设置助手在登录 macOS 时启动。',
        'game_error': '未选择有效的游戏目录。请在战网中选择「在访达中显示」，然后重新安装。',
        'unsupported': '请运行 ForeverLinkSetup-macos 安装。源码可通过 --dry-run 预览。',
    },
}
STEPS = ('home', 'game', 'addon', 'config', 'cloud', 'link', 'shortcut', 'task', 'start')


def messages():
    if sys.platform == 'win32':
        try:
            language = ctypes.windll.kernel32.GetUserDefaultUILanguage()
            if language:
                return TEXT['zh-CN' if language & 0x3ff == 0x04 else 'en']
        except (AttributeError, OSError):
            pass
    language = locale.getlocale()[0] or ''
    if sys.platform == 'darwin':
        try:
            preferred = processes.run(['/usr/bin/defaults', 'read', '-g', 'AppleLanguages'],
                                      capture_output=True, text=True, check=True, timeout=5)
            if first := re.match(r'\s*\(\s*"?([\w-]+)', preferred.stdout):
                language = first[1]
        except (OSError, subprocess.SubprocessError):
            pass
    lang = 'zh-CN' if language.lower().replace('-', '_').split('_')[0] in ('zh', 'chinese') else 'en'
    return {**TEXT[lang], **MAC_TEXT[lang]} if sys.platform == 'darwin' else TEXT[lang]


def game_folder(candidate, *, platform=None):
    candidate = str(candidate).strip().strip('"')
    if not candidate:
        return None
    folder = Path(candidate).expanduser()
    game = folder if folder.name.lower() == '_forever_' else folder / '_forever_'
    platform = sys.platform if platform is None else platform
    markers = (*MARKERS, *(name + '.app' for name in MAC_WOW)) if platform == 'darwin' else MARKERS
    if any((game / marker).exists() for marker in markers):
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
        roots = default_game_dirs(platform, home, env)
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
        toc = (folder / 'ForeverLink.toc').read_text(encoding='utf-8-sig', errors='replace')
    except FileNotFoundError:
        return None
    match = VERSION.search(toc)
    if not match:
        return None
    numbers = [int(part) for part in match[1].split('.')]
    while len(numbers) > 1 and numbers[-1] == 0:
        numbers.pop()
    prerelease = tuple((0, int(part)) if part.isascii() and part.isdigit() else (1, part)
                       for part in match[2].split('.')) if match[2] else ()
    return tuple(numbers), not prerelease, prerelease


def regular_addon_folder(target):
    info = target.lstat()
    return stat.S_ISDIR(info.st_mode) and not getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT


def install_addon(source, game):
    interface = game / 'Interface'
    target = interface / 'AddOns' / ADDON
    for directory in (interface, target.parent):
        if os.path.lexists(directory) and not regular_addon_folder(directory):
            raise PermissionError('The addon installation path contains a filesystem redirect.')
    bundled = addon_version(source)
    if bundled is None:
        raise ValueError('Bundled addon has no version.')
    backup = None
    if os.path.lexists(target):
        installed = addon_version(target) if regular_addon_folder(target) else None
        if installed is None or installed >= bundled:
            return False
        backups = interface / 'ForeverLink Backups'
        backups.mkdir(exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S.%fZ')
        backup = backups / f'{ADDON}-{stamp}'
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.foreverlink-', dir=interface) as staging:
        staged = Path(staging) / ADDON
        shutil.copytree(source, staged)
        if backup:
            target.rename(backup)
        try:
            staged.rename(target)
        except OSError:
            if backup:
                backup.rename(target)
            raise
    return True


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


def create_config(path, game):
    if os.path.lexists(path):
        return False
    settings = json.loads((PAYLOAD / EXAMPLE).read_text(encoding='utf-8'))
    settings.update(wow_dir=str(game), account=None)
    contents = json.dumps(settings, ensure_ascii=False, indent=2) + '\n'
    try:
        output = path.open('x', encoding='utf-8')
    except FileExistsError:
        return False
    try:
        with output:
            output.write(contents)
    except OSError:
        path.unlink(missing_ok=True)
        raise
    return True


def pick_account(folders, t):
    options = {str(index): folder.name for index, folder in enumerate(folders, 1)}
    names = '\n'.join(f'{number}. {name}' for number, name in options.items())
    prompt = f'{t["account_choose"]}\n\n{names}'
    if sys.platform == 'win32':
        if not sys.stdin or not sys.stdin.isatty():
            return None
        import tkinter
        from tkinter import simpledialog

        root = None
        try:
            root = tkinter.Tk()
            root.withdraw()
            number = simpledialog.askinteger(t['title'], prompt, parent=root, minvalue=1, maxvalue=len(options))
            return options.get(str(number))
        except tkinter.TclError:
            return None
        finally:
            if root is not None:
                root.destroy()
    try:
        with open('/dev/tty', 'w', encoding='utf-8') as screen, open('/dev/tty', encoding='utf-8') as keyboard:
            print(prompt, file=screen, flush=True)
            return options.get(keyboard.readline().strip())
    except (OSError, KeyboardInterrupt):
        return None


def select_account(config, game, t, *, choose=False):
    settings = json.loads(config.read_text(encoding='utf-8'))
    previous = settings.get('account')
    candidates = account_folders(game)
    same_game = settings.get('wow_dir') == str(game)
    retained = previous if same_game and not choose else None
    if retained:
        candidates = [folder for folder in candidates if folder.name == previous]

    waiting = []
    for folder in candidates:
        preference = (settings.get('character') or {}) if retained == folder.name else {}
        selection = Config(game, config.parent, account=folder.name, name=preference.get('name'),
                           realm=preference.get('realm'))
        try:
            first = discover(selection, foreverlink_only=True)
        except NoCharacterSave:
            waiting.append(folder)
            continue
        level = first.info.get('level')
        player_class = first.info.get('class') or first.info.get('classFile')
        detail = t['account_confirm'].format(account=folder.name, name=first.name,
                                             level=level or '?', player_class=player_class or '?')
        if sys.platform == 'win32':
            answer = ctypes.windll.user32.MessageBoxW(None, detail, t['title'], 0x23)
            if answer == 2:
                raise ValueError(t['account_missing'])
            accepted = answer == 6
        else:
            try:
                with open('/dev/tty', 'w', encoding='utf-8') as screen, \
                        open('/dev/tty', encoding='utf-8') as keyboard:
                    print(detail + ' [y/N] ', end='', file=screen, flush=True)
                    accepted = keyboard.readline().strip().lower() == 'y'
            except OSError as error:
                raise ValueError(t['account_terminal']) from error
        if accepted:
            save_account_settings(config, settings, game, folder.name, reset_character=choose)
            return first
    if candidates and not waiting:
        raise ValueError(t['account_missing'])
    candidates = waiting
    settings['mode'] = 'cloud'
    if retained:
        account, pending = retained, 'save'
    elif len(candidates) > 1 or (same_game and settings.get('account_pending') == 'choice'):
        account = pick_account(candidates, t) if candidates else None
        pending = 'save' if account else 'choice'
    elif candidates:
        account, pending = candidates[0].name, 'save'
    else:
        account, pending = None, 'first'
    save_account_settings(config, settings, game, account, pending, reset_character=choose)
    return None


def permanent_home():
    if sys.platform == 'darwin':
        return Path.home() / 'Library/Application Support' / ADDON
    return Path(os.environ.get('LOCALAPPDATA') or Path.home() / 'AppData/Local') / ADDON


def task_call(action, *args, allowed=(0,)):
    return launch_agent.windows_task_call(launch_agent.WINDOWS_TASK, action, *args, allowed=allowed)


def task_exists():
    query = task_call('/Query', '/HRESULT', allowed=None)
    status = query.returncode & 0xffffffff
    if status in (2, 0x80070002):
        return False
    if status != 0:
        raise launch_agent.InstallError(f'schtasks /Query failed ({status})')
    return True


def pause_existing_companion(recovery, already_stopped):
    """Keep the previous companion stopped while setup writes a newly approved first snapshot."""
    if sys.platform == 'darwin':
        plist, domain = launch_agent.launchd_location()
        target = f'{domain}/{launch_agent.LABEL}'
        if launch_agent.launchd_loaded(processes.run, target):
            launch_agent.unload_launchd(processes.run, target, time.sleep)
            recovery.callback(launch_agent.scheduler, processes.run, 'launchctl', 'bootstrap', domain, str(plist))
        return False
    if not already_stopped and task_exists():
        result = task_call('/End', '/HRESULT', allowed=None)
        if result.returncode & 0xffffffff not in (0, 0x8004130B):
            raise launch_agent.InstallError('Could not stop the existing companion task.')
        launch_agent.wait_windows_task_stopped(launch_agent.WINDOWS_TASK)
        recovery.callback(task_call, '/Run')
        return True
    return already_stopped


def copy_program(home, recovery):
    source = Path(sys.executable)
    mac = sys.platform == 'darwin'
    target = home / launch_agent.helper_program(sys.platform)
    if (not mac or not target.is_symlink()) and target.is_file() and filecmp.cmp(source, target, shallow=False):
        if mac:
            target.chmod(0o700)
        return False
    with tempfile.TemporaryDirectory(dir=home) as staging:
        staged = Path(staging) / target.name
        shutil.copyfile(source, staged)
        if mac:
            staged.chmod(0o700)
            staged.replace(target)
            return False
        try:
            staged.replace(target)
            return False
        except PermissionError:
            if not task_exists():
                raise
            task_call('/End')
            recovery.callback(task_call, '/Run')
        # Windows can hold the image open briefly after Task Scheduler ends it.
        deadline = time.monotonic() + 5
        while True:
            try:
                staged.replace(target)
                return True
            except PermissionError:
                if time.monotonic() >= deadline:
                    raise
                time.sleep(0.1)


def copy_payload(home):
    paths = [EXAMPLE, Path('data/forever_content.json')]
    paths.extend(path.relative_to(PAYLOAD) for pattern in ('*.py', '*.lua')
                 for path in (PAYLOAD / 'companion').glob(pattern))
    paths.extend(path.relative_to(PAYLOAD) for path in (PAYLOAD / 'addon' / ADDON).rglob('*') if path.is_file())
    with tempfile.TemporaryDirectory(dir=home) as staging:
        for relative in paths:
            target = home / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            staged = Path(staging) / 'payload'
            shutil.copyfile(PAYLOAD / relative, staged)
            staged.replace(target)


def install_task(config, *, already_stopped=False):
    log = launch_agent.log_file(sys.platform, Path.home())
    args = launch_agent.companion_command(config)
    if sys.platform == 'darwin':
        log.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        plist, domain = launch_agent.launchd_location()
        launch_agent.install_launchd(plist, launch_agent.launchd_plist(args, log), domain)
        return
    xml = launch_agent.windows_task(args, log, processes.windows_sid())
    # Registration calls schtasks /Run, starting the companion outside the setup console.
    launch_agent.install_windows_task(launch_agent.WINDOWS_TASK, xml, already_stopped=already_stopped)


def open_guide(config):
    return pair_page.open_page(config, wait=25, serve=False) == 0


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
    return companion.main()


def unlink_startup():
    if sys.platform == 'darwin':
        launch_agent.remove_launchd(*launch_agent.launchd_location())
    else:
        launch_agent.remove_windows_task(launch_agent.WINDOWS_TASK, call=task_call)
    pair_page.remove_shortcut(permanent_home() / CONFIG, sys.platform)


def report_error(t, message, *, dialog=True):
    print(message, file=sys.stderr, flush=True)
    if dialog and FROZEN and sys.platform == 'win32':
        ctypes.windll.user32.MessageBoxW(None, message, t['title'], 0x10)
    return 1


def run_setup(game_option, dry_run, uninstall, t, *, choose=False):
    step = 'game'

    def show(key):
        nonlocal step
        step = key
        print((t['preview'] if dry_run else '') + t[key], flush=True)

    def select_game():
        if game_option is None:
            candidates = discover_game()
        else:
            selected = game_folder(game_option)
            candidates = [selected] if selected else []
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
            if not select_game():
                return report_error(t, t['game_error'], dialog=False)
            for key in STEPS:
                show(key)
            return 0
        if not FROZEN or sys.platform not in ('win32', 'darwin'):
            return report_error(t, t['unsupported'])

        home = permanent_home()
        show('uninstall' if uninstall else 'home')
        with file_lock(home / 'setup.lock', wait=False) as acquired, ExitStack() as recovery:
            if not acquired:
                return report_error(t, t['busy'])
            if uninstall:
                unlink_startup()
                print(t['removed'], flush=True)
                return 0
            already_stopped = copy_program(home, recovery)
            copy_payload(home)
            show('game')
            game = select_game()
            if not game:
                return report_error(t, t['game_error'])

            show('addon')
            target = game / 'Interface/AddOns' / ADDON
            running = wow_running()
            restart = running and not target.is_dir()
            install_addon(PAYLOAD / 'addon' / ADDON, game)
            show('config')
            config = home / CONFIG
            created = create_config(config, game)
            if not created:
                current = json.loads(config.read_text(encoding='utf-8'))
                if current.get('cloud_token'):
                    already_stopped = pause_existing_companion(recovery, already_stopped)
            try:
                with file_lock(config.with_name(config.name + '.lock'), timeout=5) as locked:
                    if not locked:
                        return report_error(t, t['busy'])
                    first = select_account(config, game, t, choose=choose)
            except ValueError as error:
                return report_error(t, str(error))
            linked = True
            if first is not None:
                show('cloud')
                # The CLI prints a pairing credential. Show it only on the local guide.
                with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
                    registration = cloud_command(config, 'register')
                if registration:
                    key = 'enrollment_paused' if registration == ENROLLMENT_PAUSED else 'cloud_error'
                    return report_error(t, t[key])
                try:
                    refresh(load_config(config), first, attempts=3, manual=True)
                except (*UPLOAD_ERRORS, OSError, ValueError, subprocess.SubprocessError):
                    return report_error(t, t['cloud_error'])

                show('link')
                try:
                    linked = webbrowser.open(link_browser(config))
                except (*UPLOAD_ERRORS, OSError, TypeError, ValueError):
                    linked = False
            show('shortcut')
            try:
                shortcut = pair_page.create_shortcut(config, sys.platform, executable=home / launch_agent.helper_program(sys.platform))
            except (OSError, subprocess.SubprocessError):
                shortcut = None
            show('task')
            install_task(config, already_stopped=already_stopped)
            recovery.pop_all()
            show('start')
            opened = open_guide(config)
            warnings = [t[key] for failed, key in ((not linked, 'link_error'), (not shortcut, 'shortcut_error'),
                                                   (not opened, 'guide_error')) if failed]
            if warnings:
                return report_error(t, '\n'.join(warnings))
            if first is not None:
                mark_helper(game)
            print(t['done_restart' if restart else 'done_in_game' if running else 'done'], flush=True)
            if first is None:
                if json.loads(config.read_text(encoding='utf-8')).get('account_pending') == 'choice':
                    print(t['choose_in_guide'], flush=True)
                print(t['first_save'], flush=True)
            else:
                print(t['confirm_browser'], flush=True)
            return 0
    except (launch_agent.InstallError, OSError, ValueError, subprocess.SubprocessError) as error:
        failure = t['failed'].format(step=t[step], reason=type(error).__name__)
        if step == 'addon' and isinstance(error, PermissionError):
            failure += '\n' + t['permission']
        return report_error(t, failure, dialog=not dry_run)


def main(argv=None):
    if FROZEN and sys.platform == 'darwin':
        # The bundled Python cannot use an OpenSSL path from the build machine.
        os.environ.setdefault('SSL_CERT_FILE', '/etc/ssl/cert.pem')
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] == ['--companion']:
        return run_companion(argv[1:])
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--game')
    parser.add_argument('--uninstall', action='store_true')
    parser.add_argument('--prepare-cloud-config', type=Path, help=argparse.SUPPRESS)
    parser.add_argument('--choose-account', action='store_true', help='Explicitly select a different WoW account')
    options = parser.parse_args(argv)
    t = messages()
    if options.prepare_cloud_config:
        config = options.prepare_cloud_config.resolve()
        game = game_folder(options.game) if options.game else None
        if not game:
            return report_error(t, t['game_error'], dialog=False)
        try:
            with file_lock(config.with_name(config.name + '.lock'), timeout=5) as locked:
                if not locked:
                    return report_error(t, t['busy'], dialog=False)
                player = select_account(config, game, t)
        except (OSError, ValueError) as error:
            return report_error(t, str(error), dialog=False)
        print('approved' if player else 'pending')
        return 0
    try:
        return run_setup(options.game, options.dry_run, options.uninstall, t, choose=options.choose_account)
    finally:
        if FROZEN and sys.platform == 'win32' and not options.dry_run and sys.stdin and sys.stdin.isatty():
            with suppress(EOFError, KeyboardInterrupt):
                input(t['enter'] + ' ')


if __name__ == '__main__':
    raise SystemExit(main())
