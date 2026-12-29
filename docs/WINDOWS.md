# Set up ForeverLink on Windows

## Install ForeverLinkSetup.exe

Download [ForeverLinkSetup.exe](https://wowforeverlink.com/download/windows) from wowforeverlink.com and double-click it. If Windows SmartScreen shows **Windows protected your PC**, click **More info**, check the file name, then click **Run anyway** if your Windows policy offers it. The bundled helper installs the addon and starts the helper now and at sign-in.

If setup asks you to restart WoW, quit the game completely, reopen it, and log in. Otherwise, log in and type `/reload`.

In ChatGPT, open [ForeverLink in the plugin directory](https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa) and choose **Connect**. In Claude, you can upload [ForeverLink-plugin.zip](https://wowforeverlink.com/download/plugin) and click **Connect**. Other compatible AI apps can add the same server URL with OAuth.

On the ForeverLink consent page, click **Approve on this computer**. In the local ForeverLink page, check your character and WoW account folder, then click **Allow and connect**. You return to your AI app automatically.

If approval doesn’t work, or your AI is on another device, open **ForeverLink Pairing** from the desktop of the computer where you play. Click **Get pairing code**, copy the code, then go back to the consent page and paste it there. Click **Continue**, check your character, then click **Allow read access**.

To switch accounts, run the installed helper with `--choose-account` and approve the new folder on the local page. Switching revokes the previous account’s assistant grants and browser links.

## Play on two computers

Connect your AI app on one computer, then add the other one once:

1. On the other computer, install ForeverLink from [wowforeverlink.com](https://wowforeverlink.com), start the game, log in and type `/reload`.
2. Close the game on the first computer. Ask your AI “Is ForeverLink connected?”. The answer has a link that works once, for 30 minutes.
3. Open the link on the other computer. Click **Approve on this computer**, then **Allow and connect**.

From then on your AI reads the computer where the game is running. If it runs on neither, the newest upload answers. If it runs on both, the first computer answers unless the other was played clearly later, by at least 5 minutes. An answer from the added computer says so and names the character. Each answer comes from one computer, and their histories are not merged. You can add up to four computers.

The link goes one way: AI apps connected to the first computer, now or later, can read the characters you play on the second, not the reverse.

To remove it, ask your AI “Is ForeverLink connected?”. The answer has a remove link. Open it and click **Remove link**. An AI connected on either computer can give you one, and the page you see after linking has it too. Choosing another WoW account folder on either computer, or deleting its ForeverLink account, also ends the link. If your AI says a computer was added and it is not yours, use the remove link in that answer. The other computer’s ForeverLink Pairing page counts it as one connected app.

## Sync folders on two PCs

On each PC, you can link `Interface\AddOns`, `WTF`, `WTF\Account`, an account folder, or account and character `SavedVariables` folders to a writable local folder using a junction or directory symlink. Your account must own the target, or the local Administrators group must own it and be enabled in the current Windows session. Keep `Interface`, `ForeverLink` and individual files unlinked. Setup installs into the linked AddOns folder and saves the previous version in `.ForeverLink Backups` there.

ForeverLink checks write access by creating and immediately removing an empty temporary file in the linked folder. If the check fails, verify that you can create and delete files there. The target must exist on this PC, outside system folders and other users’ profiles. Replace network shares, mapped network drives or looping links with a local synced copy, then rerun setup.

## What the helper installs

WoW addons run in a sandbox without network access. ForeverLink's desktop helper reads the addon's saved data and sends it to ForeverLink Cloud so your AI assistant can read it with your approval. WeakAuras Companion, the Raider.IO client, and the Warcraft Logs uploader use a similar desktop helper to bridge local game files and the web. ForeverLink is read-only with respect to gameplay. It never reads game memory or sends keystrokes. [WeakAuras Companion](https://weakauras.wtf/) · [Raider.IO client](https://raider.io/addon/) · [Warcraft Logs uploader](https://www.warcraftlogs.com/help/start)

| What | Where |
| --- | --- |
| Addon | `_forever_\Interface\AddOns\ForeverLink` in your WoW folder. With an unlinked AddOns folder, an older copy goes into `_forever_\Interface\ForeverLink Backups`. |
| Helper, bundled files, configuration, and local state | `%LOCALAPPDATA%\ForeverLink`. The helper is `ForeverLink.exe` and settings are in `forever.config.json`. |
| Helper log | `%LOCALAPPDATA%\forever-mcp\companion.log` |
| Sign-in startup | The **Forever MCP Companion** task in Windows Task Scheduler |
| Pairing shortcut | **ForeverLink Pairing.lnk** on your desktop |

### Sign-in and network startup

The task uses Windows Script Host to run `ForeverLink-start.js` from the settings folder. It starts the helper hidden under your existing Windows account and waits for it to exit. If the helper ends for any reason, the script starts it again after 1, 2, 4, 8 and 16 minutes, then every 30 minutes. After a run of more than 10 minutes the wait starts at 1 minute again. At sign-in the helper waits for a game drive or settings that are not ready yet. Ending the **Forever MCP Companion** task in Task Scheduler ends only that script, not a helper that is already running. To stop the helper yourself, end the task first, then end every entry that starts with **ForeverLink** in Task Manager. Disable the task as well if the helper should not start at your next sign-in. Interactive setup and terminal commands keep their console.

On its first start, an updated helper checks for the old task that launched it directly. It updates that task in place without administrator access or another setup run. The old window stays open during that first start. Older helper binaries cannot repair themselves. The updated helper must be present and run before the change takes effect.

Some networks cut every connection to `mcp.wowforeverlink.com`. The helper then uses `foreverlink-cloud.hubeiqiao.workers.dev`, which is the same ForeverLink Cloud, and tries the main address again after 30 minutes, then less often, up to every 6 hours. It never uses any other address, and an error answer from Cloud does not change the address.

If the network or proxy is still starting, the helper logs one waiting message. It retries live and snapshot uploads after 5, 10, 20, 40 and 80 seconds, then every two minutes. Health reports a connection failure only if a retry still fails after three minutes. Cloud rate limits and rejected uploads keep their usual handling.

### Updating

To update, run the new `ForeverLinkSetup.exe`. You don't need to uninstall first. Setup ends the task and asks the running helper to end by itself. If it doesn't, setup closes it through the Windows Restart Manager, which finds the programs that use `%LOCALAPPDATA%\ForeverLink\ForeverLink.exe`. Then setup checks that none came back, replaces the program and starts the new helper. It doesn't end other programs or a copy in another folder, and closes nothing while another program has the file open. Your settings and AI connection in `forever.config.json` stay. If setup fails after it stopped the old helper, it starts the task again.

If setup says the old helper is still running, close the game and the setup window. Press **Ctrl+Shift+Esc** to open Task Manager, end every entry that starts with **ForeverLink**, then run `ForeverLinkSetup.exe` again. Restarting the computer may not help, because the helper starts at sign-in.

## Verify the download (optional)

To verify the installer yourself, get `ForeverLinkSetup.exe` and `SHA256SUMS.txt` from the same [GitHub release](https://github.com/hubeiqiao/foreverlink/releases). Open PowerShell in the download folder and run the following. Compare the `Hash` in the first output with the SHA-256 on the matching line in the second output. A match confirms the executable has the same bytes as the published release whose manifest you downloaded. A checksum does not establish who published the file.

```powershell
Get-FileHash .\ForeverLinkSetup.exe -Algorithm SHA256
Select-String '  ForeverLinkSetup\.exe$' .\SHA256SUMS.txt
```

For publisher provenance, authenticate the GitHub CLI and verify the signed GitHub Actions attestation against the official ForeverLink repository. [GitHub CLI attestation docs](https://cli.github.com/manual/gh_attestation_verify)

```powershell
gh attestation verify .\ForeverLinkSetup.exe -R hubeiqiao/foreverlink
```

After both checks pass, double-click the verified release copy of **ForeverLinkSetup.exe**.

## If setup stops with an error or the desktop icon is blank

Setup before 0.4.81 could lock the helper out of its own files when it ran as administrator. Download the newest [ForeverLinkSetup.exe](https://wowforeverlink.com/download/windows), right-click it, choose **Run as administrator** and click **Yes**. This repairs the old install and is needed only once. If Windows asks for a password instead, your account is not an administrator: do not continue, and write to support@wowforeverlink.com. You do not need to delete anything or change folder permissions.

中文：0.4.81 以前的安装程序如果用管理员身份运行过，客户端可能打不开自己的文件，表现为安装报错或桌面图标空白。下载最新的 [ForeverLinkSetup.exe](https://wowforeverlink.com/download/windows)，右键点它，选「以管理员身份运行」，再点「是」。如果 Windows 要求输入密码，说明你的账号不是管理员：不要继续，请写邮件到 support@wowforeverlink.com。只需要做一次，不用删除文件，也不用改文件夹权限。

## If Windows removed the helper

Open **Windows Security** from the Start menu, click **Virus & threat protection**, then **Protection history**, and look for `ForeverLink.exe` or `ForeverLinkSetup.exe`. The file is not digitally signed. You can [check it against the published checksum](#verify-the-download-optional) and decide whether to install it again. If Windows removes it again, send the name shown in Protection history to support@wowforeverlink.com.

## Windows build and false positives

GitHub Actions builds the Windows release bootloader with MSVC from the hash-pinned PyInstaller 6.17.0 source distribution. The build uses the release console bootloader without compiler debug symbols or UPX compression. Every build is scanned with Microsoft Defender and current definitions, and a release with a detection is not published. A clean scan there does not rule out a detection on your computer. An addon-only release carries the program of an earlier release unchanged, so its file version can be lower than the release tag. The build embeds the ForeverLink icon and version metadata from `data/helper-release.json` and uses PyInstaller's `asInvoker` manifest to run with your current permissions.

The installer stays a single executable because setup copies that same file to your local ForeverLink folder to run as the helper. Setup installs its bundled files without downloading executables. The build is unsigned, so Defender detections or SmartScreen warnings can still occur. See the [code signing policy](CODE-SIGNING.md).

If Microsoft flags a verified release, open [Microsoft's file submission portal](https://www.microsoft.com/en-us/wdsi/filesubmission) and choose **Home customer**. Select the product that flagged the file, such as Microsoft Defender Antivirus or Microsoft Defender SmartScreen, then upload the affected `ForeverLinkSetup.exe` as an incorrect detection. Include the release version, SHA-256, and detection name or warning. The portal's submission history shows the review result.

## Uninstall

Delete your hosted account while the installed helper still has its owner credential. Run this in PowerShell and wait for “ForeverLink Cloud account deleted.”

```powershell
& "$env:LOCALAPPDATA\ForeverLink\ForeverLink.exe" --companion --delete-cloud-account
```

Run `& "$env:LOCALAPPDATA\ForeverLink\ForeverLink.exe" --uninstall` in PowerShell (or `.\ForeverLinkSetup.exe --uninstall` from the download folder) to stop the helper and remove its sign-in task and pairing shortcut. This also stops a helper that was started without the task. Exit WoW before removing local files. For complete cleanup, delete the addon folder, any ForeverLink backups you no longer need, and the files named `ForeverLink.lua` and `ForeverLink.lua.bak` in both locations below.

- `_forever_\WTF\Account\<account>\SavedVariables\`
- `_forever_\WTF\Account\<account>\<group>\<character>\SavedVariables\`

Then delete `%LOCALAPPDATA%\ForeverLink` and the helper log.

## 简体中文

从 [wowforeverlink.com/zh](https://wowforeverlink.com/zh) 下载并双击 `ForeverLinkSetup.exe`。如果出现 Windows SmartScreen 提示，点「更多信息」，确认文件名后点「仍要运行」。如需自行校验，请从同一个 GitHub Release 下载 `SHA256SUMS.txt`，按上面的 PowerShell 命令核对 SHA-256，再用 `gh attestation verify` 验证构建来源。

如果安装时魔兽世界开着，请完全退出并重开。登录要连接的角色后输入 `/reload` 保存角色。

在两台电脑间同步时，可用目录联接或符号链接把 `Interface\AddOns`、`WTF`、`WTF\Account`、账号目录或账号和角色的 `SavedVariables` 指向各自电脑上可写的本地文件夹。目标须由当前用户拥有，或由本地 Administrators 组拥有且当前进程已启用该组权限。请勿链接单个文件。若安装被拒绝，请检查目标是否存在，避开网络盘、系统目录和其他用户的目录，修复链接后重新安装。

### 在两台电脑上玩

先在一台电脑上连接 AI 应用，再把另一台加进来，只需一次：

1. 在另一台电脑上从 [wowforeverlink.com/zh](https://wowforeverlink.com/zh) 安装 ForeverLink，启动游戏，登录角色，输入 `/reload`。
2. 关掉第一台电脑上的游戏，问你的 AI「ForeverLink 连上了吗？」。回答里会有一个链接，只能用一次，30 分钟内有效。
3. 在另一台电脑上打开这个链接，点「在这台电脑上批准」，再点「允许并连接」。

以后游戏在哪台电脑上运行，AI 就读取哪台。两台都没开游戏时，用最新上传的那台；两台都开着时，用第一台，除非另一台明显玩得更晚（至少晚 5 分钟）。回答来自后加的电脑时，会说明并写出角色名。每次回答只来自一台电脑，两边的历史记录不会合并。最多可以加四台。

关联是单向的：连接到第一台的 AI 应用，不论现在还是以后连接，都能读取你在第二台上玩的角色，反过来不行。

想解除时，问你的 AI「ForeverLink 连上了吗？」，回答里会有解除链接，打开后点「解除关联」。任意一台上连接的 AI 都能给出这个链接，关联完成的页面上也有。任意一台改选别的魔兽账号文件夹，或删除它的 ForeverLink 账号，关联也会解除。如果 AI 说新关联了一台电脑，但那不是你的，请用那条回答里的解除链接。

在 ChatGPT 打开 [ForeverLink 插件页](https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa)，点 **Connect**。Claude 也可以上传 [ForeverLink-plugin.zip](https://wowforeverlink.com/download/plugin) 后点 **Connect**。其他兼容的 AI 应用可添加同一服务器地址并选 OAuth。

在 ForeverLink 授权页点 **在这台电脑上批准**。在本机 ForeverLink 页面核对角色和魔兽账号文件夹，点 **允许并连接**，会自动回到 AI。

如果批准没成功，或 AI 在另一台设备上，请在玩魔兽的电脑上打开桌面的 **ForeverLink Pairing**，点 **获取配对码**。复制配对码，然后返回授权页粘贴，点 **继续**，核对角色后点 **允许读取**。

更新时直接运行新的 `ForeverLinkSetup.exe`，不用先卸载。安装程序会先关掉旧客户端，再换上新版，设置和 AI 连接都会保留。如果提示旧的客户端还在运行，请关闭游戏和安装窗口，按 **Ctrl+Shift+Esc** 打开「任务管理器」，结束所有名称以 **ForeverLink** 开头的项目，然后重新运行 `ForeverLinkSetup.exe`。

魔兽插件在沙盒中运行，无法联网。ForeverLink 客户端读取插件保存的数据，连接云端，供你授权的 AI 助手读取。它不会读取游戏内存或发送按键。插件装在 `_forever_\Interface\AddOns\ForeverLink`，ForeverLink 客户端和设置放在 `%LOCALAPPDATA%\ForeverLink`。安装会创建桌面快捷方式 **ForeverLink Pairing**，ForeverLink 客户端会在登录时启动。在 PowerShell 中运行 `& "$env:LOCALAPPDATA\ForeverLink\ForeverLink.exe" --uninstall` 可停止ForeverLink 客户端并移除启动任务及配对快捷方式。完整清理步骤见上面的 **Uninstall**。

## Source setup

1. Download the ForeverLink source archive and extract it to a folder you plan to keep. Open the extracted folder and double-click **Setup-ForeverLink.cmd**.
2. If prompted, let Windows Package Manager install Node.js and Python. You can also use the official [Node.js Windows installer](https://nodejs.org/en/download/) and [Python Windows installer](https://www.python.org/downloads/windows/). Setup requires Node.js 22.12 or newer and Python 3.10 or newer. If you install them manually, enable Python’s **Add Python to PATH** option and reopen setup.
3. If setup asks for the game folder, paste your World of Warcraft folder or its `_forever_` subfolder. In Battle.net, use the gear next to **Play** and choose **Show in Explorer**. Setup copies the bundled ForeverLink addon and asks before replacing a different copy.
4. Choose your client.
   - **ForeverLink Cloud (easiest)** starts the helper at sign-in. Follow the connection steps above after logging in to WoW and saving your character.
   - **Claude Desktop** keeps game data on your computer. Review the proposed configuration change, approve it and restart Claude Desktop.
   - **ChatGPT** uses your own Cloudflare Worker. Create a free Cloudflare account and enable a `workers.dev` subdomain under **Workers & Pages**. Approve deployment and complete browser sign-in if prompted. Use the MCP URL shown by setup and follow the [ChatGPT connection guide](CHATGPT.md). Approve the separate sign-in startup prompt if you want the helper to upload game data automatically.
   - **Another client** gets an MCP configuration you can copy into that client’s settings.
5. Restart WoW if it was open, enable **ForeverLink** at character selection and log in. Run `/reload`, then `/flk`. If setup reports a missing live capture, run `/flk sync` and rerun setup to check capture and helper health.

For ForeverLink Cloud, the source wizard uses the same account approval as the helper. For a self-hosted Worker, set `account` in `forever.config.json` to your approved folder under `_forever_\WTF\Account` before starting the helper.

For a preview with default selections, run `npm run setup -- --dry-run --yes` from the ForeverLink folder. Omit `--yes` to preview the interactive choices. With `--yes`, setup prints client settings and skips optional approvals.
