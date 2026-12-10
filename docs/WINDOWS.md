# Set up ForeverLink on Windows

## Install ForeverLinkSetup.exe

Download [ForeverLinkSetup.exe](https://wowforeverlink.com/download/windows) from wowforeverlink.com and double-click it. If Windows SmartScreen shows **Windows protected your PC**, click **More info**, check the file name, then click **Run anyway** if your Windows policy offers it. The bundled helper installs the addon and starts the companion now and at sign-in.

If setup asks you to restart WoW, quit the game completely, reopen it, and log in. Otherwise, log in and type `/reload`.

Setup opens **ForeverLink Pairing** in your browser. The page updates when a save arrives. Check the character and account folder, and select yours if several appear. Click **Approve and link this browser**, then **Confirm link**. Return to WoW and click **Next** in the guide.

If you use your AI on the web in a different browser, before confirming choose **AI in a different web browser? Copy link**. Open the link in that browser and click **Confirm link**. Doubao, Qwen Work and Kimi desktop users can link in the browser setup opens. In your AI app, add `https://mcp.wowforeverlink.com/mcp` as a custom MCP server with OAuth, choose **Connect**, and select **Allow read access**.

To switch accounts, run the installed helper with `--choose-account` and approve the new folder on the local page. Switching revokes the previous account’s assistant grants and browser links.

## What the helper installs

WoW addons run in a sandbox without network access. ForeverLink's desktop companion reads the addon's saved data and sends it to ForeverLink Cloud so your AI assistant can read it with your approval. WeakAuras Companion, the Raider.IO client, and the Warcraft Logs uploader use a similar desktop helper to bridge local game files and the web. ForeverLink is read-only with respect to gameplay. It never reads game memory or sends keystrokes. [WeakAuras Companion](https://weakauras.wtf/) · [Raider.IO client](https://raider.io/addon/) · [Warcraft Logs uploader](https://www.warcraftlogs.com/help/start)

| What | Where |
| --- | --- |
| Addon | `_forever_\Interface\AddOns\ForeverLink` in your WoW folder. An older copy that setup replaces goes into `_forever_\Interface\ForeverLink Backups`. |
| Companion, bundled files, configuration, and local state | `%LOCALAPPDATA%\ForeverLink`. The companion is `ForeverLink.exe` and settings are in `forever.config.json`. |
| Companion log | `%LOCALAPPDATA%\forever-mcp\companion.log` |
| Sign-in startup | The **Forever MCP Companion** task in Windows Task Scheduler |
| Pairing shortcut | **ForeverLink Pairing.lnk** on your desktop |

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

## Uninstall

Delete your hosted account while the installed companion still has its owner credential. Run this in PowerShell and wait for “ForeverLink Cloud account deleted.”

```powershell
& "$env:LOCALAPPDATA\ForeverLink\ForeverLink.exe" --companion --delete-cloud-account
```

Run `& "$env:LOCALAPPDATA\ForeverLink\ForeverLink.exe" --uninstall` in PowerShell (or `.\ForeverLinkSetup.exe --uninstall` from the download folder) to stop the companion and remove its sign-in task and pairing shortcut. Exit WoW before removing local files. For complete cleanup, delete the addon folder, any ForeverLink backups you no longer need, and the files named `ForeverLink.lua` and `ForeverLink.lua.bak` in both locations below.

- `_forever_\WTF\Account\<account>\SavedVariables\`
- `_forever_\WTF\Account\<account>\<group>\<character>\SavedVariables\`

Then delete `%LOCALAPPDATA%\ForeverLink` and the companion log.

## 简体中文

从 [wowforeverlink.com/zh](https://wowforeverlink.com/zh) 下载并双击 `ForeverLinkSetup.exe`。如果出现 Windows SmartScreen 提示，点「更多信息」，确认文件名后点「仍要运行」。如需自行校验，请从同一个 GitHub Release 下载 `SHA256SUMS.txt`，按上面的 PowerShell 命令核对 SHA-256，再用 `gh attestation verify` 验证构建来源。

如果安装程序提示重启，请完全退出魔兽世界，重新打开并登录。否则登录后输入 `/reload`。「ForeverLink 配对」页会在收到存档后自动更新。核对角色和账号文件夹，点「批准并关联此浏览器」，再点「确认关联」。关联后回到游戏，点教程的「下一步」。如果 AI 在另一个网页浏览器里，请在确认前点「AI 在另一个浏览器的网页里？复制链接」，到那个浏览器打开并确认。豆包、千问办公、Kimi 工作电脑版可以在安装程序打开的浏览器里关联。在 AI 中添加 `https://mcp.wowforeverlink.com/mcp` 并选择 OAuth。连接时在授权页点「允许读取」。

魔兽插件在沙盒中运行，无法联网。ForeverLink 桌面助手读取插件保存的数据，连接云端，供你授权的 AI 助手读取。它不会读取游戏内存或发送按键。插件装在 `_forever_\Interface\AddOns\ForeverLink`，助手和设置放在 `%LOCALAPPDATA%\ForeverLink`。安装会创建桌面快捷方式 **ForeverLink Pairing**，助手会在登录时启动。在 PowerShell 中运行 `& "$env:LOCALAPPDATA\ForeverLink\ForeverLink.exe" --uninstall` 可停止助手并移除启动任务及配对快捷方式。完整清理步骤见上面的 **Uninstall**。

## Source setup

1. Download the ForeverLink source archive and extract it to a folder you plan to keep. Open the extracted folder and double-click **Setup-ForeverLink.cmd**.
2. If prompted, let Windows Package Manager install Node.js and Python. You can also use the official [Node.js Windows installer](https://nodejs.org/en/download/) and [Python Windows installer](https://www.python.org/downloads/windows/). Setup requires Node.js 22.12 or newer and Python 3.10 or newer. If you install them manually, enable Python’s **Add Python to PATH** option and reopen setup.
3. If setup asks for the game folder, paste your World of Warcraft folder or its `_forever_` subfolder. In Battle.net, use the gear next to **Play** and choose **Show in Explorer**. Setup copies the bundled ForeverLink addon and asks before replacing a different copy.
4. Choose your client.
   - **ForeverLink Cloud (easiest)** starts the companion at sign-in and opens **ForeverLink Pairing**. Click **Approve and link this browser**, then **Confirm link**. In your AI app, add `https://mcp.wowforeverlink.com/mcp` with OAuth, choose **Connect**, and select **Allow read access**.
   - **Claude Desktop** keeps game data on your computer. Review the proposed configuration change, approve it and restart Claude Desktop.
   - **ChatGPT** uses your own Cloudflare Worker. Create a free Cloudflare account and enable a `workers.dev` subdomain under **Workers & Pages**. Approve deployment and complete browser sign-in if prompted. Use the MCP URL shown by setup and follow the [ChatGPT connection guide](CHATGPT.md). Approve the separate sign-in startup prompt if you want the companion to upload game data automatically.
   - **Another client** gets an MCP configuration you can copy into that client’s settings.
5. Restart WoW if it was open, enable **ForeverLink** at character selection and log in. Run `/reload`, then `/flk`. If setup reports a missing live capture, run `/flk sync` and rerun setup to check capture and companion health.

For ForeverLink Cloud, the source wizard uses the same account approval as the helper. For a self-hosted Worker, set `account` in `forever.config.json` to your approved folder under `_forever_\WTF\Account` before starting the companion.

For a preview with default selections, run `npm run setup -- --dry-run --yes` from the ForeverLink folder. Omit `--yes` to preview the interactive choices. With `--yes`, setup prints client settings and skips optional approvals.
