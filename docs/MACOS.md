# Set up ForeverLink on macOS

## Install from Terminal

Open **Terminal**, paste the following line, and press Return. The helper supports Apple silicon and Intel Macs. It runs without Python, Node.js, or `sudo`.

```bash
curl -fsSL https://wowforeverlink.com/mac | bash
```

The script downloads `ForeverLinkSetup-macos` and `SHA256SUMS.txt` through `wowforeverlink.com` using a single release tag. It retries a failed download directly from GitHub. It checks the binary's SHA-256 before running it, then removes the temporary download. A matching checksum confirms the bytes match the published release manifest. Publisher identity requires a signed attestation. To verify it before running the helper, use the manual release download steps below. [ForeverLink releases](https://github.com/hubeiqiao/foreverlink/releases)

If setup asks for a folder, choose your World of Warcraft folder or its `_forever_` subfolder. In Battle.net, use the gear next to **Play** and choose **Show in Finder**. If setup finds multiple installs without an interactive terminal, it prints the first folder found and uses it.

If setup asks you to restart WoW, quit the game completely, reopen it, and log in. Otherwise, log in and type `/reload`.

In ChatGPT on the web, use a paid plan and choose **Plugins** → **Add** → **Add custom MCP server**. Name it `ForeverLink`, paste `https://mcp.wowforeverlink.com/mcp`, select **OAuth**, then select **Create**, **Install** if prompted, and **Connect**. In Claude, you can upload [ForeverLink-plugin.zip](https://wowforeverlink.com/download/plugin) and click **Connect**. Other compatible AI apps can add the same server URL with OAuth.

Using the ChatGPT desktop app? You can upload [ForeverLink-plugin.zip](https://wowforeverlink.com/download/plugin) instead.

On the ForeverLink consent page, click **Approve on this computer**. In the local ForeverLink page, check your character and WoW account folder, then click **Allow and connect**. Back on the consent page, click **Connect**.

If nothing happens, you have an older helper, or the AI is on another device, open **ForeverLink Pairing** from the desktop of the computer where you play. Click **Get pairing code**, copy the code and paste it on the consent page. Click **Continue**, check your character, then click **Allow read access**.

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

如果安装时魔兽世界开着，请完全退出并重开。登录要连接的角色后输入 `/reload` 保存角色。

在付费版 ChatGPT 网页端打开 **Plugins** → **Add** → **Add custom MCP server**。名称填 `ForeverLink`，粘贴 `https://mcp.wowforeverlink.com/mcp`，认证选 **OAuth**，再点 **Create**。如果出现 **Install** 就点击它，再点 **Connect**。Claude 也可以上传 [ForeverLink-plugin.zip](https://wowforeverlink.com/download/plugin) 后点 **Connect**。其他兼容的 AI 应用可添加同一服务器地址并选 OAuth。

使用 ChatGPT 桌面应用？也可以上传 [ForeverLink-plugin.zip](https://wowforeverlink.com/download/plugin)。

在 ForeverLink 授权页点 **在这台电脑上批准**。在本机 ForeverLink 页面核对角色和魔兽账号文件夹，点 **允许并连接**。回到授权页点 **连接**。

如果点击后没反应、助手版本较旧，或 AI 在另一台设备上，请在玩魔兽的电脑上打开桌面的 **ForeverLink Pairing**，点 **获取配对码**。复制配对码并粘贴到授权页，点 **继续**，核对角色后点 **允许读取**。

魔兽插件在沙盒中运行，无法联网。ForeverLink 桌面助手读取插件保存的数据，连接云端，供你授权的 AI 助手读取。它不会读取游戏内存或发送按键。插件装在 `_forever_/Interface/AddOns/ForeverLink`，助手和设置放在 `~/Library/Application Support/ForeverLink`。安装会创建桌面快捷方式 **ForeverLink Pairing**，助手会在登录时启动。移除登录启动项和配对快捷方式，请运行上面 **Uninstall** 中的命令。
