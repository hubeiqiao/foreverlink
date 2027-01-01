# ForeverLink for Windows

Download [ForeverLinkSetup.exe](https://wowforeverlink.com/download/windows). The file is not digitally signed, so Windows may show **Unknown publisher**.

## If Windows blocks the installer

Stop and check **Windows Security → Virus & threat protection → Protection history**. You can send the warning name and file version to [support](mailto:support@wowforeverlink.com).

## Verify the download (optional)

Compare the version in **Properties → Details** with the desktop app version on the download page. The [GitHub releases](https://github.com/hubeiqiao/foreverlink/releases) include checksums and build attestations. The **ForeverLink** company name in Details and the publisher in Settings are labels. They do not verify the publisher.

## Install

Double-click **ForeverLinkSetup.exe**. Check the game folder. To find it, open Battle.net, click the gear next to **Play**, then **Show in Explorer**. Use **Change** to select the game folder or its **_forever_** folder.

**Agree and install** adds the addon and starts the desktop app now and at sign-in. It sends saved character and game data to ForeverLink Cloud. Boss fights include group names and combat numbers except on China clients. [What gets synced](https://wowforeverlink.com/data) · [Privacy policy](https://wowforeverlink.com/privacy)

**Addon only** installs the addon without the desktop app. The addon alone sends nothing. If the app is already installed, it keeps its settings and continues syncing. **Cancel** leaves the installation unchanged.

Choose **Open ForeverLink** to see your characters, when each kind of data last reached ForeverLink Cloud, and your AI connections. If WoW was open, quit fully and reopen it. Log in to the character you want to ask about, then click **App installed: read my character** in the ForeverLink guide, or type `/reload`. Choose **Connect** in [ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa) or another supported AI app, then review the character before allowing access. Reopen **ForeverLink** (formerly **ForeverLink Pairing**) from your desktop at any time.

## Update

Quit WoW Forever. Open **ForeverLink** and click **Update**. Review the version and notes, then choose **Install update**. Click **Update** in setup.

If the button is missing or takes you to the [Windows download page](https://wowforeverlink.com/download/windows/start), open **ForeverLinkSetup.exe** and choose **Update**. Keep your settings and AI connections. This updates the addon too. For just the addon, open **CurseForge → World of Warcraft → Forever → ForeverLink → Update**. Nothing updates without your click. The app and addon versions can differ.

If setup reports an old version still running, end **ForeverLink** in Task Manager. A previous elevated installation may require a one-time repair. Use **Run as administrator** only if setup explicitly requests it.

## Play on two computers

Install ForeverLink and save your character on the other computer. Close WoW on the first computer and ask your connected AI “Is ForeverLink connected?” Open the add-computer option on the other computer and confirm the account there. AI apps on the first computer can then read characters from the second. This is one-way access. Ask the same question and choose **Remove link** to disconnect a computer.

## Startup and files

**Forever MCP Companion** is the existing Task Scheduler name. Its author and description identify ForeverLink. It starts **ForeverLink.exe** under your account when you sign in. Every 10 minutes it starts the app again if it is not running. To stop the app and keep it stopped, disable that task first, then end **ForeverLink** in Task Manager. Opening **ForeverLink** from the desktop then runs it only until you sign out or end it. Running setup again turns the task back on. Setup removes **ForeverLink-start.js**, which older versions used.

The app and its settings live in `%LOCALAPPDATA%\ForeverLink`. The log lives in `%LOCALAPPDATA%\forever-mcp`. The addon goes in `_forever_\Interface\AddOns\ForeverLink`. Setup keeps older copies in **ForeverLink Backups**, or **.ForeverLink Backups** inside a linked AddOns folder. Linking a shared AddOns folder means changes there also affect synced copies.

## Uninstall

Open **Settings → Apps → Installed apps → ForeverLink → Uninstall**. If you want to erase the current cloud account, choose **Delete cloud account** and confirm separately while this computer still has its settings. This disconnects its AI apps. Removing the app alone leaves cloud data in place.

**Remove the ForeverLink addon** and **Remove local data** are separate options, both off by default. Local data includes this installation’s settings, synced copies and log. Choose **Remove** to stop the app and remove its startup task, desktop shortcut, program and Apps entry. WoW’s **SavedVariables**, addon backups and other addons stay in place.

## 简体中文

从 [Windows 下载页](https://wowforeverlink.com/download/windows) 下载 **ForeverLinkSetup.exe**。文件没有数字签名，Windows 可能会显示“未知发布者”。如果文件被拦截，请先停止安装，在 **Windows 安全中心 → 病毒和威胁防护 → 保护历史记录** 查看原因。可将警告名称和文件版本发给[客服](mailto:support@wowforeverlink.com)。文件属性和应用列表中的 ForeverLink 是产品信息，不代表数字签名。

双击安装程序，核对游戏文件夹。可在战网点击“开始游戏”旁的齿轮，选择“在资源管理器中显示”。点 **更改** 可选择游戏目录或其中的 **_forever_** 文件夹。

选 **同意并安装** 会安装插件和客户端。客户端会立即启动，以后每次登录电脑时自动启动，把角色和游戏数据同步到 ForeverLink 云端。首领战包含队友名字和战斗数据，国服客户端不发送这些队友信息。[查看同步内容](https://wowforeverlink.com/zh/data) · [隐私政策](https://wowforeverlink.com/zh/privacy)

**仅安装插件** 不会新增客户端。插件本身不发送数据。已有客户端会按原设置继续同步。选 **取消** 不会更改安装。

点 **打开 ForeverLink** 可查看角色、每类数据上次传到云端的时间和已连接的 AI 应用。若游戏开着，请完全退出再重开。登录你想问的角色，在 ForeverLink 教程里点 **客户端已装好，读取我的角色**，或输入 `/reload`。在 [ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa) 或其他支持的 AI 应用中点 **连接**，核对角色后授权。以后双击桌面上的 **ForeverLink**（旧版叫 **ForeverLink Pairing**）即可打开主页。

完全退出《魔兽世界：无限》。打开 **ForeverLink**，点击 **更新**。查看版本和更新说明，确认安装，在安装程序中点击 **更新**。

如果没有这个按钮，或点击后打开了 [Windows 下载页](https://wowforeverlink.com/zh/download/windows/start)，请双击下载的 **ForeverLinkSetup.exe**，选择 **更新**。设置和 AI 连接会保留，插件也会一起更新。单独更新插件可打开 **CurseForge → World of Warcraft → Forever → ForeverLink → Update**。不点就不会更新。客户端和插件的版本可能不同。若提示旧客户端仍在运行，请在任务管理器中结束 **ForeverLink**。只有安装程序明确提示修复时，才需右键选择 **以管理员身份运行**。

任务计划程序沿用 **Forever MCP Companion**，作者和说明标明 ForeverLink。登录电脑时，它会以你的账号启动 **ForeverLink.exe**。之后每 10 分钟检查一次，客户端没在运行就再次启动。如果不想让它运行，请先禁用此任务，再在任务管理器中结束 **ForeverLink**。之后从桌面打开 **ForeverLink** 只会临时运行，注销或结束后不会自动启动。重新运行安装程序会再次启用任务。旧版使用的 **ForeverLink-start.js** 会由安装程序删除。客户端和设置位于 `%LOCALAPPDATA%\ForeverLink`，日志位于 `%LOCALAPPDATA%\forever-mcp`，插件位于 `_forever_\Interface\AddOns\ForeverLink`。如果使用共享插件目录，更改会同步到其他副本。

卸载请打开 **设置 → 应用 → 已安装的应用 → ForeverLink → 卸载**。如需清除当前云端账号，请在移除本地设置之前选 **删除云端账号** 并单独确认。这会断开该账号的 AI 连接。只卸载客户端会保留云端数据。

**移除 ForeverLink 插件** 和 **删除本地数据** 默认都不勾选。后者包括本次安装的设置、同步副本和日志。点 **卸载** 后，客户端会停止运行，程序、登录启动项、桌面快捷方式和应用列表条目会被移除。游戏存档、插件备份和其他插件会保留。


### 在两台电脑上玩

在另一台电脑上安装 ForeverLink 并保存角色。关闭第一台电脑上的游戏，问已连接的 AI“ForeverLink 连上了吗？”在另一台电脑上打开添加电脑的选项并核对账号。关联后，第一台电脑连接的 AI 可以读取第二台电脑的角色。这是单向授权。要解除关联，请再问一次并选择 **解除关联**。
