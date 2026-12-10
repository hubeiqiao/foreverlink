# Set up ForeverLink on Windows

## Install ForeverLinkSetup.exe

Download **ForeverLinkSetup.exe** from the latest tagged release that lists it under **Assets**, then double-click it. Everything it needs is bundled in the download. The helper installs the addon, links your default browser to ForeverLink Cloud, and starts the companion now and at Windows sign-in. Setup asks for a folder only if it cannot identify a single WoW Forever installation. [ForeverLink releases](https://github.com/hubeiqiao/foreverlink/releases)

If setup asks you to restart WoW, quit the game completely and reopen it. Log in to your character. The local guide opens at `http://127.0.0.1:47615/`. You can reopen it from the **ForeverLink Pairing** desktop shortcut. In your AI app, add `https://mcp.wowforeverlink.com/mcp` as a custom MCP server with OAuth, choose **Connect** and select **Allow read access**.

## What the helper installs

WoW addons run in a sandbox without network access. ForeverLink's desktop companion reads the addon's saved data and sends it to ForeverLink Cloud so your AI assistant can read it with your approval. WeakAuras Companion, the Raider.IO client, and the Warcraft Logs uploader use a similar desktop helper to bridge local game files and the web. ForeverLink is read-only with respect to gameplay. It never reads game memory or sends keystrokes. [WeakAuras Companion](https://weakauras.wtf/) · [Raider.IO client](https://raider.io/addon/) · [Warcraft Logs uploader](https://www.warcraftlogs.com/help/start)

| What | Where |
| --- | --- |
| Addon | `_forever_\Interface\AddOns\ForeverLink` in your WoW folder. An older copy that setup replaces goes into `_forever_\Interface\ForeverLink Backups`. |
| Companion, bundled files, configuration, and local state | `%LOCALAPPDATA%\ForeverLink`. The companion is `ForeverLink.exe` and settings are in `forever.config.json`. |
| Companion log | `%LOCALAPPDATA%\forever-mcp\companion.log` |
| Sign-in startup | The **Forever MCP Companion** task in Windows Task Scheduler |
| Pairing shortcut | **ForeverLink Pairing.url** on your desktop |

## Verify the download

Before opening the helper, download `SHA256SUMS.txt` from the same release as `ForeverLinkSetup.exe`. Open PowerShell in the download folder and run the following. Compare the `Hash` in the first output with the SHA-256 on the matching line in the second output. Only run the helper if the values match.

```powershell
Get-FileHash .\ForeverLinkSetup.exe -Algorithm SHA256
Select-String '  ForeverLinkSetup\.exe$' .\SHA256SUMS.txt
```

With an authenticated GitHub CLI, verify that GitHub Actions built the file in the ForeverLink repository. [GitHub CLI attestation docs](https://cli.github.com/manual/gh_attestation_verify)

```powershell
gh attestation verify .\ForeverLinkSetup.exe -R hubeiqiao/foreverlink
```

Windows SmartScreen may show **Windows protected your PC** because the executable has no Windows publisher signature and may have little download reputation. If verification succeeds and you choose to continue, select **More info**, then **Run anyway** if your Windows policy offers it.

## Uninstall

Run `.\ForeverLinkSetup.exe --uninstall` in PowerShell from the download folder. This stops the companion, removes its sign-in task, and removes the pairing shortcut. The addon, settings, local data, and logs stay on disk. To remove those too, delete the ForeverLink addon folder and any ForeverLink backups you no longer need, then delete `%LOCALAPPDATA%\ForeverLink` and the companion log.

## 简体中文

从同一个 GitHub Release 下载 `ForeverLinkSetup.exe` 和 `SHA256SUMS.txt`。先按上面的 PowerShell 命令核对 SHA-256，也可以用 `gh attestation verify` 验证 GitHub Actions 构建来源。安装程序未签署 Windows 发布者证书，因此可能出现 SmartScreen 提示。请先验证文件，再决定是否运行。

魔兽插件在沙盒中运行，无法联网。ForeverLink 桌面助手读取插件保存的数据，连接云端，供你授权的 AI 助手读取。它不会读取游戏内存或发送按键。插件装在 `_forever_\Interface\AddOns\ForeverLink`，助手和设置放在 `%LOCALAPPDATA%\ForeverLink`。安装会在桌面创建配对快捷方式，并设为登录时启动。运行 `.\ForeverLinkSetup.exe --uninstall` 可停止助手并移除启动任务及配对快捷方式。完整清理步骤见上面的 **Uninstall**。

## Source setup

1. Download the ForeverLink source archive and extract it to a folder you plan to keep. Open the extracted folder and double-click **Setup-ForeverLink.cmd**.
2. If prompted, let Windows Package Manager install Node.js and Python. You can also use the official [Node.js Windows installer](https://nodejs.org/en/download/) and [Python Windows installer](https://www.python.org/downloads/windows/). Setup requires Node.js 22.12 or newer and Python 3.10 or newer. If you install them manually, enable Python’s **Add Python to PATH** option and reopen setup.
3. If setup asks for the game folder, paste your World of Warcraft folder or its `_forever_` subfolder. In Battle.net, use the gear next to **Play** and choose **Show in Explorer**. Setup copies the bundled ForeverLink addon and asks before replacing a different copy.
4. Choose your client.
   - **ForeverLink Cloud (easiest)**, once the hosted service is available, starts the companion at sign-in and opens **ForeverLink Pairing** in your browser with a pairing code and a **Copy** button. Open ForeverLink in ChatGPT, Claude or another AI app, click **Connect** and paste the code. One code connects up to six apps within 30 minutes. For a new code, open the **ForeverLink Pairing** shortcut on your desktop and select **New code**.
   - **Claude Desktop** keeps game data on your computer. Review the proposed configuration change, approve it and restart Claude Desktop.
   - **ChatGPT** uses your own Cloudflare Worker. Create a free Cloudflare account and enable a `workers.dev` subdomain under **Workers & Pages**. Approve deployment and complete browser sign-in if prompted. Use the MCP URL shown by setup and follow the [ChatGPT connection guide](CHATGPT.md). Approve the separate sign-in startup prompt if you want the companion to upload game data automatically.
   - **Another client** gets an MCP configuration you can copy into that client’s settings.
5. Restart WoW if it was open, enable **ForeverLink** at character selection and log in. Run `/reload`, then `/flk`. If setup reports a missing live capture, run `/flk sync` and rerun setup to check capture and companion health.

For a preview with default selections, run `npm run setup -- --dry-run --yes` from the ForeverLink folder. Omit `--yes` to preview the interactive choices. With `--yes`, setup prints client settings and skips optional approvals.
