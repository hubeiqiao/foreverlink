# Set up ForeverLink on macOS

## Install from Terminal

Open **Terminal**, paste the following line, and press Return. The helper supports Apple silicon and Intel Macs. It runs without Python, Node.js, or `sudo`.

```bash
curl -fsSL https://wowforeverlink.com/mac | bash
```

The script downloads `ForeverLinkSetup-macos` and `SHA256SUMS.txt` through `wowforeverlink.com` using a single release tag. It retries a failed download directly from GitHub. It checks the binary's SHA-256 before running it, then removes the temporary download. A matching checksum confirms the bytes match the published release manifest. Publisher identity requires a signed attestation. To verify it before running the helper, use the manual release download steps below. [ForeverLink releases](https://github.com/hubeiqiao/foreverlink/releases)

If setup asks for a folder, choose your World of Warcraft folder or its `_forever_` subfolder. In Battle.net, use the gear next to **Play** and choose **Show in Finder**. If setup finds multiple installs without an interactive terminal, it prints the first folder found and uses it.

If setup asks you to restart WoW, quit the game completely, reopen it, and log in. Otherwise, log in and type `/reload`.

Setup opens **ForeverLink Pairing** in your browser. The page updates when a save arrives. Check the character and account folder, and select yours if several appear. Click **Approve and link this browser**, then **Confirm link**. Return to WoW and click **Next** in the guide.

If you use your AI on the web in a different browser, before confirming choose **AI in a different web browser? Copy link**. Open the link in that browser and click **Confirm link**. Doubao, Qwen Work and Kimi desktop users can link in the browser setup opens. In your AI app, add `https://mcp.wowforeverlink.com/mcp` as a custom MCP server with OAuth, choose **Connect**, and select **Allow read access**.

To switch accounts, run the installed helper with `--choose-account` and approve the new folder on the local page. Switching revokes the previous account’s assistant grants and browser links.

## What the helper installs

WoW addons run in a sandbox without network access. ForeverLink's desktop companion reads the addon's saved data and sends it to ForeverLink Cloud so your AI assistant can read it with your approval. WeakAuras Companion, the Raider.IO client, and the Warcraft Logs uploader use a similar desktop helper to bridge local game files and the web. ForeverLink is read-only with respect to gameplay. It never reads game memory or sends keystrokes. [WeakAuras Companion](https://weakauras.wtf/) · [Raider.IO client](https://raider.io/addon/) · [Warcraft Logs uploader](https://www.warcraftlogs.com/help/start)

| What | Where |
| --- | --- |
| Addon | `_forever_/Interface/AddOns/ForeverLink` in your WoW folder. An older copy that setup replaces goes into `_forever_/Interface/ForeverLink Backups`. |
| Companion, bundled files, configuration, and local state | `~/Library/Application Support/ForeverLink`. The companion is `ForeverLink` and settings are in `forever.config.json`. |
| Companion log | `~/Library/Logs/forever-mcp/companion.log` |
| Sign-in startup | `~/Library/LaunchAgents/local.forever-mcp.companion.plist`. It starts the companion now and when you sign in. |
| Pairing shortcut | `~/Desktop/ForeverLink Pairing.command` |

## Verify the download

Download `ForeverLinkSetup-macos` and `SHA256SUMS.txt` from the same release. Open Terminal in that folder, run the check, and look for `ForeverLinkSetup-macos: OK`. [ForeverLink releases](https://github.com/hubeiqiao/foreverlink/releases)

```bash
grep '  ForeverLinkSetup-macos$' SHA256SUMS.txt | shasum -a 256 -c
```

For publisher provenance, authenticate the GitHub CLI and verify the signed GitHub Actions attestation against the official ForeverLink repository. [GitHub CLI attestation docs](https://cli.github.com/manual/gh_attestation_verify)

```bash
gh attestation verify ./ForeverLinkSetup-macos -R hubeiqiao/foreverlink
```

After both checks pass, run the manual download in Terminal.

```bash
chmod +x ./ForeverLinkSetup-macos
./ForeverLinkSetup-macos
```

The helper has no Apple Developer ID signature or notarization. The Terminal install uses `curl`, which normally leaves the quarantine flag unset. This requires no changes to Gatekeeper settings. On Windows, the unsigned `.exe` may trigger SmartScreen. [Windows setup and SmartScreen](WINDOWS.md#install-foreverlinksetupexe)

## Uninstall

Delete your hosted account while the installed companion still has its owner credential. Run this in Terminal and wait for “ForeverLink Cloud account deleted.”

```bash
"$HOME/Library/Application Support/ForeverLink/ForeverLink" --companion --delete-cloud-account
```

Then stop the companion and remove the LaunchAgent and desktop shortcut.

```bash
"$HOME/Library/Application Support/ForeverLink/ForeverLink" --uninstall
```

Exit WoW before removing local files. For complete cleanup, delete the addon folder, any ForeverLink backups you no longer need, and the files named `ForeverLink.lua` and `ForeverLink.lua.bak` in both locations below.

- `_forever_/WTF/Account/<account>/SavedVariables/`
- `_forever_/WTF/Account/<account>/<group>/<character>/SavedVariables/`

Then delete `~/Library/Application Support/ForeverLink` and the companion log.

## 简体中文

打开「终端」，粘贴 `curl -fsSL https://wowforeverlink.com/mac | bash`，按回车即可安装。脚本优先通过 wowforeverlink.com 下载同一个 GitHub Release 的助手和校验文件，核对 SHA-256 后才运行。也可以按上面的命令手动校验 SHA-256，并用 `gh attestation verify` 验证 GitHub Actions 构建来源。

如果安装程序提示重启，请完全退出魔兽世界，重新打开并登录。否则登录后输入 `/reload`。「ForeverLink 配对」页会在收到存档后自动更新。核对角色和账号文件夹，点「批准并关联此浏览器」，再点「确认关联」。关联后回到游戏，点教程的「下一步」。只有在另一个浏览器的网页里使用 AI 时才需要复制链接。豆包、千问办公、Kimi 工作电脑版可以在安装程序打开的浏览器里关联。

魔兽插件在沙盒中运行，无法联网。ForeverLink 桌面助手读取插件保存的数据，连接云端，供你授权的 AI 助手读取。它不会读取游戏内存或发送按键。插件装在 `_forever_/Interface/AddOns/ForeverLink`，助手和设置放在 `~/Library/Application Support/ForeverLink`。安装会创建桌面快捷方式 **ForeverLink Pairing**，助手会在登录时启动。移除登录启动项和配对快捷方式，请运行上面 **Uninstall** 中的命令。
