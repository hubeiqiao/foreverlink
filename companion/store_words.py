"""What the Microsoft Store build says differently. Windows installs, updates and removes that app, and it has a tile in
the Start menu instead of a setup file and a desktop shortcut. (English, Chinese) for each key."""
import processes

AGAIN = ('Open ForeverLink from the Start menu and follow its steps.', '从「开始」菜单打开 ForeverLink，按提示操作。')
NOT_RUNNING = ('Open it from the Start menu, or install it again if it is gone.', '请从「开始」菜单打开；找不到就重新安装。')
OPEN = ('Open ForeverLink from the Start menu again.', '请从「开始」菜单重新打开 ForeverLink。')
WORDS = {
    'window': {
        'retry': ('Close this window, open ForeverLink from the Start menu and try again.',
                  '请关闭这个窗口，从「开始」菜单重新打开 ForeverLink 再试。'),
        **dict.fromkeys(('running', 'repair'), (
            'In Windows Settings → Apps, uninstall the older ForeverLink but keep its local data. Then try again.',
            '请在 Windows「设置」→「应用」中卸载旧版 ForeverLink，不要勾选删除本地数据，然后重试。')),
        'mend_what': ('This installs the addon again and restarts the desktop app. Your account, AI connections, settings and history stay.',
                        '将重新安装游戏插件并重启客户端。账号、AI 连接、设置和历史都会保留。'),
    },
    'page': {
        'public': OPEN,
        'setup': ('Your ForeverLink setup expired or isn’t finished. Open ForeverLink from the Start menu again.',
                  'ForeverLink 设置已过期或尚未完成。请从「开始」菜单重新打开 ForeverLink。'),
        'port_busy': ('Another program is using port {port}. Restart your computer, then open ForeverLink from the Start menu.',
                      '另一个程序正在使用端口 {port}。请重启电脑，再从「开始」菜单打开 ForeverLink。'),
    },
    'steps': {
        'game': ('WoW Forever wasn’t found', '没找到《魔兽世界：无限》',
                 'Open ForeverLink from the Start menu again and choose your game folder.',
                 '请从「开始」菜单重新打开 ForeverLink，选择游戏文件夹。'),
        'addon': ('The ForeverLink addon isn’t installed', '还没装 ForeverLink 插件',
                  'Open ForeverLink from the Start menu again to install it.',
                  '请从「开始」菜单重新打开 ForeverLink，它会装好插件。'),
    },
}


def adapt(texts, group):
    """Change {'en': {...}, 'zh': {...}} in place for the Store build, and leave it alone for any other."""
    if processes.package_family():
        for key, words in WORDS[group].items():
            for index, language in enumerate(('en', 'zh')):
                texts[language][key] = words[index] if len(words) == 2 else (words[index], words[index + 2])
    return texts
