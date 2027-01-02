"""The plain installer window, for a computer where the page in setup_page.py cannot open."""
import queue
import sys
import threading
import webbrowser

import store_words


COPY = {
    'install': ('Agree and install', '同意并安装'), 'update': ('Update', '更新'), 'remove': ('Remove', '卸载'),
    'bye': ('You can close this page.', '可以关闭这个页面了。'),
    'cancel': ('Cancel', '取消'), 'change': ('Change', '更改'), 'close': ('Close', '关闭'),
    'open': ('Open ForeverLink', '打开 ForeverLink'), 'addon_only': ('Addon only', '仅安装插件'),
    'title': ('Let ChatGPT read your character', '让 ChatGPT 读懂你的角色'),
    'next': ('Log in to WoW Forever. Click “App installed: read my character” in the ForeverLink guide or type /reload.',
             '登录《魔兽世界：无限》，在 ForeverLink 教程里点「客户端已装好，读取我的角色」，或输入 /reload。'),
    'why': ('ForeverLink passes your character’s data to ChatGPT, so its answers fit your gear, bags and quests.',
            'ForeverLink 把你的角色数据传给 ChatGPT，它就能按你的装备、背包和任务来回答。'),
    'disclosure': ('Sends character, inventory, quest, auction and combat data to ForeverLink Cloud. '
                   'Boss fights include group names and combat numbers (not in every region)',
                   '向 ForeverLink 云端发送角色、物品、任务、拍卖和战斗数据。首领战含队友名字和战斗数据（部分地区不发送）'),
    'readers': ('Only ChatGPT and other AI apps you connect can read it', '只有你连接的 ChatGPT 等 AI 能读取'),
    'startup': ('Runs in the background when you sign in to this computer', '登录电脑后，客户端在后台自动运行'),
    'addon_note': ('Addon only (ChatGPT can’t read your character)', '仅安装插件（ChatGPT 读不到角色）'),
    'keep': ('Addon only leaves the existing desktop app and sync settings unchanged.', '仅安装插件会保留现有客户端和同步设置。'),
    'data': ('What gets synced', '查看同步内容'), 'privacy': ('Privacy policy', '隐私政策'),
    'game_folder': ('WoW Forever folder', '魔兽世界：无限文件夹'),
    'find': ('Where is WoW installed?', '魔兽世界装在哪？'),
    'pick': ('Choose folder', '选择文件夹'),
    'where': ('In Battle.net, click the gear next to Play, then Show in Explorer. Choose the folder that opens.',
              '在战网里点「开始游戏」旁的齿轮，再点「在资源管理器中显示」，然后在这里选择打开的文件夹。'),
    'where_mac': ('In Battle.net, click the gear next to Play, then Show in Finder. Choose the folder that opens.',
                  '在战网里点「开始游戏」旁的齿轮，再点「在访达中显示」，然后在这里选择打开的文件夹。'),
    'choose': ('Choose your World of Warcraft folder', '选择 World of Warcraft 文件夹'),
    'home': ('Preparing ForeverLink…', '正在准备 ForeverLink…'),
    'game': ('Checking the game folder…', '正在检查游戏文件夹…'),
    'addon': ('Installing the addon…', '正在安装插件…'),
    'config': ('Saving settings…', '正在保存设置…'),
    'shortcut': ('Creating the desktop shortcut…', '正在创建桌面快捷方式…'),
    'task': ('Setting up sign-in startup…', '正在设置登录时自动启动…'),
    'start': ('Starting ForeverLink…', '正在启动 ForeverLink…'),
    'opening': ('Opening ForeverLink…', '正在打开 ForeverLink…'),
    'update_title': ('Update to ForeverLink {version}', '更新到 ForeverLink {version}'),
    'update_what': ('Your account, AI connections, settings and history stay.', '账号、AI 连接、设置和历史都会保留。'),
    'mend': ('Repair', '修复'), 'mend_title': ('Repair ForeverLink', '修复 ForeverLink'),
    'mend_what': ('This installs ForeverLink {version}. Your account, AI connections, settings and history stay.',
                  '将安装 ForeverLink {version}。账号、AI 连接、设置和历史都会保留。'),
    'again': ('Install', '安装'), 'again_title': ('Install ForeverLink again', '重新安装 ForeverLink'),
    'again_what': ('This installs ForeverLink {version}. Your account, AI connections and settings are still here, and syncing starts again.',
                   '将安装 ForeverLink {version}。账号、AI 连接和设置都还在，装好后会继续同步。'),
    'changes': ('What changed', '更新内容'),
    'gone': ('ForeverLink was removed', 'ForeverLink 被删除了'),
    'done': ('ForeverLink is ready', '装好了'), 'addon_done': ('Addon ready', '插件已就绪'),
    'restart': ('Quit WoW completely and reopen it to load the addon.', '请完全退出游戏后重新打开，以加载插件。'),
    'shortcut_error': ('To add the missing desktop shortcut, run setup again.', '请重新打开安装程序来补上桌面快捷方式。'),
    'remove_title': ('Remove ForeverLink?', '卸载 ForeverLink？'),
    'remove_what': ('This stops and removes the desktop app, its sign-in startup and desktop shortcut.',
                    '将停止客户端，移除应用、登录启动项和桌面快捷方式。'),
    'remove_addon': ('Remove the ForeverLink addon', '移除 ForeverLink 插件'),
    'remove_data': ('Remove local data (settings, saved copies and log)', '删除本地数据（设置、同步副本和日志）'),
    'saves': ('WoW saves and addon backups stay in your game folder.', '游戏存档和插件备份会保留在游戏文件夹内。'),
    'cloud': ('Cloud data stays unless you select Delete cloud account before removing local data.',
              '卸载会保留云端数据。如需删除，请在清除本地数据前选择“删除云端账号”。'),
    'delete': ('Delete cloud account…', '删除云端账号…'),
    'confirm': ('Permanently delete this desktop app’s current cloud account and disconnect its AI apps?',
                '永久删除当前客户端连接的云端账号，并断开该账号的所有 AI 应用？'),
    'deleting': ('Deleting the cloud account…', '正在删除云端账号…'),
    'deleted': ('Cloud account deleted.', '已删除云端账号。'),
    'removing': ('Removing ForeverLink…', '正在卸载 ForeverLink…'),
    'removed': ('ForeverLink removed', '已卸载 ForeverLink'),
    'game_error': ('WoW Forever isn’t in that folder.', '这个文件夹里没有《魔兽世界：无限》。'),
    'retry': ('Please reopen setup and try again.', '请重新打开安装程序。'),
    'repair': ('For this repair, right-click ForeverLinkSetup.exe and choose Run as administrator.',
               '此次修复请右键点击 ForeverLinkSetup.exe，选择“以管理员身份运行”。'),
    'running': ('End ForeverLink in Task Manager and try again.', '请在任务管理器中结束 ForeverLink 后重试。'),
    'store_app': ('ForeverLink from the Microsoft Store is already set up here. Open it from the Start menu.',
                  '这台电脑已经设置好微软商店版 ForeverLink，请从「开始」菜单打开。'),
    'open_error': ('Sign out of your computer and sign back in to restart ForeverLink.', '请退出电脑账号并重新登录，以重启 ForeverLink。'),
    'disappeared': ('ForeverLink is no longer on this computer. Your security software may have removed it, so nothing is syncing. Look for ForeverLink in Windows Security → Virus & threat protection → Protection history, or in your antivirus program. Then send the name of the warning to support@wowforeverlink.com. Your settings and cloud data are still there.',
                    'ForeverLink 已经不在这台电脑上了，可能是被安全软件删除的，所以现在不会同步。请打开「Windows 安全中心 → 病毒和威胁防护 → 保护历史记录」，或你的杀毒软件，查看有没有 ForeverLink 的记录，再把警告名称发到 support@wowforeverlink.com。你的设置和云端数据都还在。'),
    'delete_error': ('Keep your local data and contact support@wowforeverlink.com for help with cloud deletion.',
                     '请保留本地数据，联系 support@wowforeverlink.com 协助删除云端账号。'),
    'trash_app': ('Drag ForeverLink from Applications to the Trash to finish.', '请把 ForeverLink 从「应用程序」拖到废纸篓，即可完成卸载。'),
    'remove_error': ('Close ForeverLink and retry removal.', '请关闭 ForeverLink 后重新卸载。'),
}


# What the button and the text are called for each answer of setup_kind in foreverlink_setup.py.
KINDS = {'update': 'update', 'repair': 'mend', 'again': 'again'}


def words(zh, version=''):
    language = 'zh' if zh else 'en'
    text = store_words.adapt({key: {k: pair[i] for k, pair in COPY.items()} for i, key in enumerate(('en', 'zh'))}, 'window')[language]
    if sys.platform == 'darwin':
        text['where'] = text['where_mac']
    if version:
        for key in ('update_title', 'mend_what', 'again_what'):
            text[key] = text[key].format(version=version)
    return text


def public_link(zh, page):
    return 'https://wowforeverlink.com' + ('/zh' if zh else '') + '/' + page


def load_font(path):
    """Make a font available to this process only. Nothing is installed on the computer."""
    import ctypes
    try:
        if sys.platform == 'win32':
            ctypes.windll.gdi32.AddFontResourceExW(str(path), 0x10, 0)  # FR_PRIVATE
        elif sys.platform == 'darwin':
            cf = ctypes.CDLL('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
            ct = ctypes.CDLL('/System/Library/Frameworks/CoreText.framework/CoreText')
            cf.CFURLCreateFromFileSystemRepresentation.restype = ctypes.c_void_p
            cf.CFURLCreateFromFileSystemRepresentation.argtypes = ctypes.c_void_p, ctypes.c_char_p, ctypes.c_long, ctypes.c_bool
            ct.CTFontManagerRegisterFontsForURL.argtypes = ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p
            cf.CFRelease.argtypes = ctypes.c_void_p,
            name = str(path).encode()
            if url := cf.CFURLCreateFromFileSystemRepresentation(None, name, len(name), False):
                ct.CTFontManagerRegisterFontsForURL(url, 1, None)  # kCTFontManagerScopeProcess
                cf.CFRelease(url)
    except (AttributeError, OSError):
        pass  # The system's own Kai face remains.


def ask_folder(title, game):
    """The system's folder dialog, from the main thread."""
    import tkinter as tk
    from tkinter import filedialog
    root = tk.Tk()
    try:
        root.withdraw()
        root.attributes('-topmost', True)
        return filedialog.askdirectory(parent=root, title=title, mustexist=True, initialdir=game.parent if game else None)
    finally:
        root.destroy()


class Window:
    def __init__(self, root, setup, t, *, remove=False):
        from tkinter import PhotoImage, ttk
        self.root, self.api, self.ttk = root, setup, ttk
        self.zh = t['title'] == setup.TEXT['zh-CN']['title']
        self.remove, self.deleted, self.busy = remove, False, False
        self.status = 2 if remove else 0  # The Windows removal launcher deletes the executable only on success.
        self.game = setup.configured_game()
        self.installed, self.kind = setup.already_installed(), KINDS.get(setup.setup_kind())
        if not self.game and not remove:
            self.game = next(iter(setup.discover_game()), None)
        self.root.title('ForeverLink')
        self.root.resizable(False, False)
        self.root.protocol('WM_DELETE_WINDOW', self.close)
        self.root.bind('<Escape>', lambda _: self.close())
        # Use real buttons, checkboxes and focus rings, including at non-default display scales.
        from tkinter import font
        families = set(font.families(root))
        system = font.nametofont('TkDefaultFont').actual('family')
        self.faces = {zh: next((name for name in names if name in families), system) for zh, names in (
            (True, ('AR PL KaitiM GB', '文鼎ＰＬ简中楷', 'KaiTi', 'Kaiti SC', 'STKaiti', 'Songti SC')), (False, ('Palatino Linotype', 'Palatino', 'Georgia')))}
        self.style = style = ttk.Style(root)
        if 'clam' in style.theme_names():
            style.theme_use('clam')
        ink, gold, ground, bronze = '#f7ead0', '#ffd24a', '#23190f', '#bc8d48'
        root.configure(background=bronze)
        style.configure('.', foreground=ink, background=ground, bordercolor=bronze, focuscolor='#fff3c4')
        style.configure('TButton', padding=(9, 6), background='#45311a', foreground=ink,
                        lightcolor='#957247', darkcolor='#170e07')
        style.map('TButton', background=[('pressed', '#221609'), ('active', '#644721')])
        style.configure('Primary.TButton', foreground=gold, background='#891708', lightcolor='#df6446',
                        padding=(16, 8))
        style.map('Primary.TButton', background=[('pressed', '#600d03'), ('active', '#b82911')])
        style.configure('TCheckbutton', indicatorbackground='#130e08', indicatorforeground=gold)
        style.map('TCheckbutton', background=[('active', '#45311a')], foreground=[('active', gold)])
        style.configure('Horizontal.TProgressbar', background='#a24edd', troughcolor='#0c0804')
        style.configure('Heading.TLabel', foreground=gold)
        style.configure('Brand.TLabel', font=('Georgia', 16, 'bold'), foreground=gold)
        border = ttk.Frame(root, padding=5, borderwidth=3, relief='ridge')
        border.pack(padx=3, pady=3, fill='both', expand=True)
        self.body = ttk.Frame(border, padding=(18, 10, 18, 14))
        self.body.pack(fill='both', expand=True)
        self.width = min(round(root.winfo_fpixels('375p')), root.winfo_screenwidth() - 86)
        self.banner = self.artwork() if not remove else None
        self.icon = PhotoImage(file=str(setup.PAYLOAD / 'public/icon.png')).subsample(14)
        if sys.platform == 'win32':
            root.iconphoto(True, self.icon)
        self.render()

    def artwork(self):
        """Tk 8.6 needs a PNG. A smaller screen keeps the entire consent form in view."""
        import tkinter as tk
        if self.root.winfo_screenheight() < self.root.winfo_fpixels('620p'):
            return None
        assets = self.api.PAYLOAD / 'site/assets'
        try:
            banner = tk.PhotoImage(file=str(assets / 'setup.png'))
            if banner.width() <= self.width:
                return banner
        except tk.TclError:
            pass
        try:
            from PIL import Image, ImageOps, ImageTk
            with Image.open(assets / 'hero.jpg') as image:
                cropped = ImageOps.fit(image, (self.width, round(self.width * .29)), centering=(.8, .34))
                return ImageTk.PhotoImage(cropped)
        except (ImportError, OSError, tk.TclError):
            return None

    def brand(self):
        top = self.row()
        self.ttk.Label(top, image=self.icon).pack(side='left')
        self.ttk.Label(top, text='ForeverLink', style='Brand.TLabel').pack(expand=True)
        if self.banner and not self.remove:
            self.ttk.Label(self.body, image=self.banner).pack(pady=(0, 10))

    def close(self):
        if not self.busy:
            self.root.destroy()

    def clear(self):
        for child in self.body.winfo_children():
            child.destroy()

    def label(self, key, *, heading=False):
        label = self.ttk.Label(self.body, text=self.text[key], justify='center' if heading else 'left',
                               style='Heading.TLabel' if heading else 'TLabel', wraplength=self.width)
        label.pack(anchor='center' if heading else 'w', pady=(0, 6))
        return label

    def row(self):
        frame = self.ttk.Frame(self.body)
        frame.pack(fill='x', pady=(2, 8))
        return frame

    def button(self, row, key, action, side='left'):
        primary = key in ('install', *KINDS.values(), 'open') or (key == 'remove' and self.remove)
        button = self.ttk.Button(row, text=self.text[key], command=action,
                                 style='Primary.TButton' if primary else 'TButton')
        button.pack(side=side, padx=4, expand=side == 'top')
        return button

    def render(self):
        import tkinter as tk
        self.clear()
        self.text = words(self.zh, self.api.own_version())
        face, size = self.faces[self.zh], 14 if sys.platform == 'darwin' else 11
        self.style.configure('.', font=(face, size))
        self.style.configure('Primary.TButton', font=(face, size + 1, 'bold'))
        self.style.configure('Heading.TLabel', font=(face, size + 6, 'bold'))
        self.brand()
        self.label('remove_title' if self.remove else f'{self.kind}_title' if self.kind else 'title', heading=True)
        if self.remove:
            self.label('remove_what')
            if not hasattr(self, 'addon'):
                self.addon, self.data = tk.BooleanVar(), tk.BooleanVar()
            if self.game:
                self.ttk.Checkbutton(self.body, text=self.text['remove_addon'], variable=self.addon).pack(anchor='w')
                self.ttk.Label(self.body, text=str(self.game), wraplength=self.width).pack(anchor='w', pady=(0, 6))
            self.ttk.Checkbutton(self.body, text=self.text['remove_data'], variable=self.data).pack(anchor='w', pady=(0, 8))
            self.label('saves')
            self.label('deleted' if self.deleted else 'cloud')
            actions = self.row()
            if not self.deleted:
                self.button(self.row(), 'delete', self.delete, 'top')
            self.button(actions, 'remove', self.uninstall, 'right')
            self.button(actions, 'cancel', self.close, 'right')
            return
        if self.kind:
            self.label(f'{self.kind}_what')
            for note in self.api.release_notes(self.zh):
                self.ttk.Label(self.body, text='•  ' + note, wraplength=self.width).pack(anchor='w', pady=(0, 6))
        else:
            for key in ('why', 'disclosure', 'readers', 'startup'):
                self.label(key)
        if self.installed:
            self.label('keep')
        links = self.row()
        if self.kind:
            self.button(links, 'changes', lambda: webbrowser.open(public_link(self.zh, 'changes')))
        self.button(links, 'data', lambda: webbrowser.open(public_link(self.zh, 'data')))
        self.button(links, 'privacy', lambda: webbrowser.open(public_link(self.zh, 'privacy')))
        self.label('game_folder')
        if not self.game:
            self.label('where')
        folder = self.row()
        self.button(folder, 'change', self.change, 'right')
        self.ttk.Label(folder, text=str(self.game) if self.game else self.text['choose'],
                       wraplength=self.width - 105).pack(side='left', fill='x', expand=True)
        primary = self.button(self.row(), self.kind or 'install', lambda: self.install(False), 'top')
        actions = self.row()
        if self.installed and sys.platform == 'darwin':
            self.button(actions, 'remove', self.confirm_removal)
        primary.configure(default='active')
        primary.bind('<Return>', lambda _: self.install(False))
        self.button(actions, 'addon_only' if self.installed else 'addon_note', lambda: self.install(True), 'right')
        self.button(actions, 'cancel', self.close, 'right')

    def confirm_removal(self):
        self.remove = True
        self.game = self.api.configured_game()
        self.render()

    def change(self):
        from tkinter import filedialog, messagebox
        choice = filedialog.askdirectory(parent=self.root, title=self.text['choose'], mustexist=True,
                                         initialdir=self.game.parent if self.game else None)
        if choice:
            game = self.api.game_folder(choice)
            if not game:
                messagebox.showerror('ForeverLink', self.text['game_error'] + '\n\n' + self.text['where'], parent=self.root)
                return
            self.game = game
            self.render()

    def perform(self, first, operation, success, error='retry'):
        from tkinter import messagebox
        self.busy = True
        self.clear()
        if self.banner and not self.remove:
            self.ttk.Label(self.body, image=self.banner).pack(pady=(0, 12))
        label = self.label(first, heading=True)
        bar = self.ttk.Progressbar(self.body, mode='indeterminate', length=self.width)
        bar.pack(pady=8)
        bar.start()
        events = queue.Queue()
        notes = []

        def work():
            try:
                operation(events.put)
            except self.api.SetupFailure as failure:
                events.put(('error', failure.args[0]))
            except Exception:
                events.put(('error', error))
            else:
                events.put(('done', None))

        def poll():
            if events.empty():
                self.root.after(60, poll)
                return
            event = events.get()
            if isinstance(event, str):
                if event in ('restart_wow', 'shortcut_error'):
                    notes.append('restart' if event == 'restart_wow' else event)
                else:
                    label.configure(text=self.text[event])
                self.root.after(70, poll)
                return
            bar.stop()
            self.busy = False
            if event[0] == 'error':
                self.status = 1
                messagebox.showerror('ForeverLink', self.text[event[1]], parent=self.root)
                self.render()
            else:
                success(notes)

        threading.Thread(target=work, daemon=False).start()
        self.root.after(60, poll)

    def install(self, addon_only):
        if not self.game:
            self.change()
            return

        def run(progress):
            self.api.run_setup(str(self.game), False, False, self.api.TEXT['zh-CN' if self.zh else 'en'],
                               addon_only=addon_only, progress=progress)

        def done(notes):
            self.status = 0
            self.clear()
            if self.banner:
                self.ttk.Label(self.body, image=self.banner).pack(pady=(0, 12))
            self.label('addon_done' if addon_only else 'done', heading=True)
            for note in notes:
                self.label(note)
            if not addon_only:
                self.label('next')
            row = self.row()
            if not addon_only:
                self.button(row, 'open', self.open, 'right').configure(default='active')
            self.button(row, 'close', self.close, 'right')
            if not addon_only:
                self.root.after(1000, watch)

        def watch():
            from tkinter import messagebox
            if self.busy:
                return
            if self.api.app_disappeared():
                self.status = 1
                messagebox.showerror('ForeverLink', self.text['disappeared'], parent=self.root)
                self.render()
            else:
                self.root.after(1000, watch)

        self.perform('game' if addon_only else 'home', run, done)

    def open(self):
        def run(_):
            if self.api.open_home():
                raise self.api.SetupFailure('disappeared' if self.api.app_disappeared() else 'open_error')
        self.perform('opening', run, lambda _: self.close(), 'open_error')

    def delete(self):
        from tkinter import messagebox
        if messagebox.askyesno('ForeverLink', self.text['confirm'], default='no', parent=self.root):
            def done(_):
                self.deleted = True
                self.render()
            self.perform('deleting', lambda _: self.api.delete_account(), done, 'delete_error')

    def uninstall(self):
        addon, data = self.addon.get(), self.data.get()

        def done(_):
            self.status = 0
            if sys.platform == 'win32':
                self.close()  # The waiting removal script can now delete this running executable.
                return
            self.clear()
            self.label('removed', heading=True)
            self.button(self.row(), 'close', self.close, 'right')

        self.perform('removing', lambda _: self.api.remove_install(self.game, remove_addon=addon, remove_data=data),
                     done, 'remove_error')


def show(setup, t, *, remove=False):
    import tkinter as tk
    # The Chinese game client is set in an Arphic Kai face; its free sibling comes with the installer.
    # macOS shows only fonts that were there before Tk started.
    load_font(setup.PAYLOAD / 'site/assets/gkai00mp.ttf')
    root = tk.Tk()
    root.withdraw()
    window = Window(root, setup, t, remove=remove)
    root.update_idletasks()
    x = max(0, (root.winfo_screenwidth() - root.winfo_reqwidth()) // 2)
    y = max(0, (root.winfo_screenheight() - root.winfo_reqheight()) // 3)
    root.geometry(f'+{x}+{y}')
    root.deiconify()
    root.lift()
    root.mainloop()
    return window.status
