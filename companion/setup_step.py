"""Find what a new player still has to do before the first character save, from file names and times only."""
from contextlib import ExitStack

from forever_config import GameNotFound, account_folders, load_config
import store_words
from wow_paths import UnsafeLink, addon_folders, save_folder

# Each step names one thing to do. The pairing page shows it, and the helper log records its title.
STEPS = {
    'en': {
        'game': ('WoW Forever wasn’t found', 'Run ForeverLink Setup again and choose your game folder.'),
        'addon': ('The ForeverLink addon isn’t installed', 'Run ForeverLink Setup again to install it.'),
        'restart': ('Quit WoW completely, then reopen it',
                    'The game hasn’t loaded ForeverLink yet. On the character screen, open AddOns and make sure ForeverLink is on.'),
        'save': ('Log in so ForeverLink can read your character',
                 'If WoW was open during setup, quit it completely and reopen it first. '
                 'Then click “App installed: read my character” in the ForeverLink guide, or type /reload.'),
        'allow': ('Allow the connection in your AI app', ''),
        'auto': 'This page continues by itself.',
    },
    'zh': {
        'game': ('没找到《魔兽世界：无限》', '请重新运行 ForeverLink 安装程序，选择游戏文件夹。'),
        'addon': ('还没装 ForeverLink 插件', '请重新运行 ForeverLink 安装程序，它会装好插件。'),
        'restart': ('请完全退出游戏，再重新打开',
                    '游戏还没有加载 ForeverLink。请在角色选择界面打开「插件」，确认 ForeverLink 已勾选。'),
        'save': ('登录游戏，让 ForeverLink 读取角色',
                 '如果安装时游戏开着，请先完全退出再打开。登录后，在 ForeverLink 教程里点「客户端已装好，读取我的角色」，或输入 /reload。'),
        'allow': ('在 AI 应用里允许连接', ''),
        'auto': '完成后，这里会自动继续。',
    },
}
store_words.adapt(STEPS, 'steps')


def missing_step(game):
    """The step before the first save, or None once the addon has saved anything."""
    with ExitStack() as stack:
        try:
            addon = addon_folders(stack, game)[1].child(stack, 'ForeverLink', 'ForeverLink', allow_link=True)
            addon.regular_info('ForeverLink.toc', 'ForeverLink')
            installed = addon.info('.').st_mtime
        except (FileNotFoundError, NotADirectoryError):
            return 'addon'
        except UnsafeLink:
            installed = float('inf')  # A linked addon can still load. Only the save proves it.
    saved_without_addon = False
    for account in account_folders(game):
        with ExitStack() as stack:
            try:
                saved = save_folder(stack, account / 'SavedVariables')
                names = saved.names()
                if 'ForeverLink.lua' in names:
                    return None
                # WoW writes every loaded addon at once, so a newer save without ours means ours was not loaded.
                saved_without_addon |= any(name.endswith('.lua') and saved.info(name).st_mtime > installed for name in names)
            except (FileNotFoundError, NotADirectoryError):
                continue
    return 'restart' if saved_without_addon else 'save'


def waiting_step(path):
    """The current step for the helper log, in both languages."""
    try:
        config = load_config(path)
        step = missing_step(config.game) or ('allow' if config.account_pending or not config.write_token else 'save')
    except GameNotFound:
        step = 'game'
    return f'{STEPS["en"][step][0]} / {STEPS["zh"][step][0]}'
