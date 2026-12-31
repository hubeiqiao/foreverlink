"""The installer window is imported only for a user-initiated, interactive launch."""
import queue
import sys
import threading
import webbrowser


COPY = {
    'install': ('Install', '安装'), 'update': ('Update', '更新'), 'remove': ('Remove', '卸载'),
    'cancel': ('Cancel', '取消'), 'change': ('Change', '更改'), 'close': ('Close', '关闭'),
    'open': ('Open ForeverLink', '打开 ForeverLink'), 'addon_only': ('Addon only', '仅安装插件'),
    'title': ('WoW Forever', '魔兽世界：无限'),
    'startup': ('Install the WoW addon and desktop helper. The helper starts now and whenever you sign in.',
                '将安装游戏插件和桌面客户端。客户端会立即启动，以后每次登录电脑时自动启动。'),
    'disclosure': ('The helper sends character, inventory, quest, auction and combat data to ForeverLink Cloud for ChatGPT '
                   'and other AI apps you connect. Boss fights include group names and combat numbers except on China clients.',
                   '客户端会将角色、物品、任务、拍卖和战斗数据发送到 ForeverLink 云端。经你授权后，ChatGPT 等 AI 应用可读取这些数据。'
                   '首领战还会发送队友名字和战斗数据，国服客户端不发送这些队友信息。'),
    'offline': ('The addon alone sends nothing.', '单独使用插件不会发送数据。'),
    'keep': ('Addon only leaves the existing helper and sync settings unchanged.', '仅安装插件会保留现有客户端和同步设置。'),
    'data': ('What gets synced', '查看同步内容'), 'privacy': ('Privacy policy', '隐私政策'),
    'game_folder': ('WoW Forever folder', '魔兽世界：无限文件夹'),
    'choose': ('Choose your World of Warcraft folder', '选择 World of Warcraft 文件夹'),
    'home': ('Preparing ForeverLink…', '正在准备 ForeverLink…'),
    'game': ('Checking the game folder…', '正在检查游戏文件夹…'),
    'addon': ('Installing the addon…', '正在安装插件…'),
    'config': ('Saving settings…', '正在保存设置…'),
    'shortcut': ('Creating the desktop shortcut…', '正在创建桌面快捷方式…'),
    'task': ('Setting up sign-in startup…', '正在设置登录时自动启动…'),
    'start': ('Starting ForeverLink…', '正在启动 ForeverLink…'),
    'opening': ('Opening ForeverLink…', '正在打开 ForeverLink…'),
    'done': ('Done', '完成'), 'addon_done': ('Addon ready', '插件已就绪'),
    'restart': ('Quit WoW completely and reopen it to load the addon.', '请完全退出游戏后重新打开，以加载插件。'),
    'shortcut_error': ('To add the missing desktop shortcut, run setup again.', '请重新打开安装程序来补上桌面快捷方式。'),
    'remove_title': ('Remove ForeverLink?', '卸载 ForeverLink？'),
    'remove_what': ('This stops the helper and removes the app, sign-in startup and desktop shortcut.',
                    '将停止客户端，移除应用、登录启动项和桌面快捷方式。'),
    'remove_addon': ('Remove the ForeverLink addon', '移除 ForeverLink 插件'),
    'remove_data': ('Remove local data (settings, saved copies and log)', '删除本地数据（设置、同步副本和日志）'),
    'saves': ('WoW saves and addon backups stay in your game folder.', '游戏存档和插件备份会保留在游戏文件夹内。'),
    'cloud': ('Cloud data stays unless you select Delete cloud account before removing local data.',
              '卸载会保留云端数据。如需删除，请在清除本地数据前选择“删除云端账号”。'),
    'delete': ('Delete cloud account…', '删除云端账号…'),
    'confirm': ('Permanently delete this helper’s current cloud account and disconnect its AI apps?',
                '永久删除当前客户端连接的云端账号，并断开该账号的所有 AI 应用？'),
    'deleting': ('Deleting the cloud account…', '正在删除云端账号…'),
    'deleted': ('Cloud account deleted.', '已删除云端账号。'),
    'removing': ('Removing ForeverLink…', '正在卸载 ForeverLink…'),
    'removed': ('ForeverLink removed', '已卸载 ForeverLink'),
    'game_error': ('Choose a writable WoW Forever folder with Change.', '请点“更改”，选择可写入的魔兽世界：无限文件夹。'),
    'retry': ('Please reopen setup and try again.', '请重新打开安装程序。'),
    'repair': ('For this repair, right-click ForeverLinkSetup.exe and choose Run as administrator.',
               '此次修复请右键点击 ForeverLinkSetup.exe，选择“以管理员身份运行”。'),
    'running': ('End ForeverLink in Task Manager and try again.', '请在任务管理器中结束 ForeverLink 后重试。'),
    'open_error': ('Sign out of your computer and sign back in to restart ForeverLink.', '请退出电脑账号并重新登录，以重启 ForeverLink。'),
    'delete_error': ('Keep your local data and contact support@wowforeverlink.com for help with cloud deletion.',
                     '请保留本地数据，联系 support@wowforeverlink.com 协助删除云端账号。'),
    'remove_error': ('Close ForeverLink and retry removal.', '请关闭 ForeverLink 后重新卸载。'),
}


def words(zh):
    return {key: pair[int(zh)] for key, pair in COPY.items()}


def public_link(zh, page):
    return 'https://wowforeverlink.com' + ('/zh' if zh else '') + '/' + page


class Window:
    def __init__(self, root, setup, t, *, remove=False):
        from tkinter import PhotoImage, ttk
        self.root, self.api, self.ttk = root, setup, ttk
        self.zh = t['title'] == setup.TEXT['zh-CN']['title']
        self.remove, self.deleted, self.busy = remove, False, False
        self.status = 2 if remove else 0  # The Windows removal launcher deletes the executable only on success.
        self.game = setup.configured_game()
        self.installed = setup.installed_program().exists()
        if sys.platform == 'darwin':
            self.installed |= setup.installed_app().is_dir() or setup.launch_agent.launchd_location()[0].is_file()
        if not self.game and not remove:
            self.game = next(iter(setup.discover_game()), None)
        self.root.title('ForeverLink')
        self.root.resizable(False, False)
        self.root.protocol('WM_DELETE_WINDOW', self.close)
        self.root.bind('<Escape>', lambda _: self.close())
        self.body = ttk.Frame(root, padding=(26, 20, 26, 22))
        self.body.pack(fill='both', expand=True)
        self.width = round(root.winfo_fpixels('415p'))
        self.icon = PhotoImage(file=str(setup.PAYLOAD / 'public/icon.png')).subsample(14)
        if sys.platform == 'win32':
            root.iconphoto(True, self.icon)
        self.render()

    def close(self):
        if not self.busy:
            self.root.destroy()

    def clear(self):
        for child in self.body.winfo_children():
            child.destroy()

    def label(self, key, *, heading=False):
        from tkinter import font
        options = {}
        if heading:
            face = font.nametofont('TkDefaultFont')
            options['font'] = (face.actual('family'), 19, 'bold')
        label = self.ttk.Label(self.body, text=self.text[key], justify='left', wraplength=self.width, **options)
        label.pack(anchor='w', pady=(0, 10))
        return label

    def row(self):
        frame = self.ttk.Frame(self.body)
        frame.pack(fill='x', pady=(2, 8))
        return frame

    def button(self, row, key, action, side='left'):
        button = self.ttk.Button(row, text=self.text[key], command=action)
        button.pack(side=side, padx=(0, 5))
        return button

    def render(self):
        import tkinter as tk
        self.clear()
        self.text = words(self.zh)
        top = self.row()
        self.ttk.Label(top, image=self.icon).pack(side='left', padx=(0, 10))
        self.ttk.Label(top, text=self.text['remove_title'] if self.remove else self.text['title'],
                       font=('Segoe UI' if sys.platform == 'win32' else 'Helvetica Neue', 19, 'bold')).pack(side='left')
        self.ttk.Button(top, text='English' if self.zh else '简体中文', command=self.toggle).pack(side='right')
        if self.remove:
            self.label('remove_what')
            self.addon, self.data = tk.BooleanVar(), tk.BooleanVar()
            if self.game:
                self.ttk.Checkbutton(self.body, text=self.text['remove_addon'], variable=self.addon).pack(anchor='w')
                self.ttk.Label(self.body, text=str(self.game), wraplength=self.width).pack(anchor='w', pady=(0, 6))
            self.ttk.Checkbutton(self.body, text=self.text['remove_data'], variable=self.data).pack(anchor='w', pady=(0, 8))
            self.label('saves')
            self.label('deleted' if self.deleted else 'cloud')
            actions = self.row()
            if not self.deleted:
                self.button(actions, 'delete', self.delete)
            self.button(actions, 'remove', self.uninstall, 'right')
            self.button(actions, 'cancel', self.close, 'right')
            return
        self.label('startup')
        self.label('disclosure')
        self.label('keep' if self.installed else 'offline')
        links = self.row()
        self.button(links, 'data', lambda: webbrowser.open(public_link(self.zh, 'data')))
        self.button(links, 'privacy', lambda: webbrowser.open(public_link(self.zh, 'privacy')))
        self.label('game_folder')
        folder = self.row()
        self.button(folder, 'change', self.change, 'right')
        self.ttk.Label(folder, text=str(self.game) if self.game else self.text['choose'],
                       wraplength=self.width - 105).pack(side='left', fill='x', expand=True)
        self.ttk.Separator(self.body).pack(fill='x', pady=10)
        actions = self.row()
        if self.installed and sys.platform == 'darwin':
            self.button(actions, 'remove', self.confirm_removal)
        primary = self.button(actions, 'update' if self.installed else 'install', lambda: self.install(False), 'right')
        primary.configure(default='active')
        primary.bind('<Return>', lambda _: self.install(False))
        self.button(actions, 'addon_only', lambda: self.install(True), 'right')
        self.button(actions, 'cancel', self.close, 'right')

    def toggle(self):
        self.zh = not self.zh
        self.render()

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
                messagebox.showerror('ForeverLink', self.text['game_error'], parent=self.root)
                return
            self.game = game
            self.render()

    def perform(self, first, operation, success, error='retry'):
        from tkinter import messagebox
        self.busy = True
        self.clear()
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
            self.label('addon_done' if addon_only else 'done', heading=True)
            for note in notes:
                self.label(note)
            row = self.row()
            if not addon_only:
                self.button(row, 'open', self.open, 'right').configure(default='active')
            self.button(row, 'close', self.close, 'right')

        self.perform('game' if addon_only else 'home', run, done)

    def open(self):
        def run(_):
            if self.api.open_home():
                raise self.api.SetupFailure('open_error')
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
