# Set up ForeverLink on macOS

## Install from Terminal

Open **Terminal**, paste the following line, and press Return. The helper supports Apple silicon and Intel Macs. It runs without Python, Node.js, or `sudo`.

```bash
curl -fsSL https://wowforeverlink.com/mac | bash
```

The script downloads `ForeverLinkSetup-macos` and `SHA256SUMS.txt` through `wowforeverlink.com` using a single release tag. It retries a failed download directly from GitHub. It checks the binary's SHA-256 before running it, then removes the temporary download. A matching checksum confirms the bytes match the published release manifest. Publisher identity requires a signed attestation. To verify it before running the helper, use the manual release download steps below. [ForeverLink releases](https://github.com/hubeiqiao/foreverlink/releases)

If setup asks for a folder, choose your World of Warcraft folder or its `_forever_` subfolder. In Battle.net, use the gear next to **Play** and choose **Show in Finder**. If setup finds multiple installs without an interactive terminal, it prints the first folder found and uses it.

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

## What the helper installs

WoW addons run in a sandbox without network access. ForeverLink's desktop helper reads the addon's saved data and sends it to ForeverLink Cloud so your AI assistant can read it with your approval. WeakAuras Companion, the Raider.IO client, and the Warcraft Logs uploader use a similar desktop helper to bridge local game files and the web. ForeverLink is read-only with respect to gameplay. It never reads game memory or sends keystrokes. [WeakAuras Companion](https://weakauras.wtf/) · [Raider.IO client](https://raider.io/addon/) · [Warcraft Logs uploader](https://www.warcraftlogs.com/help/start)

| What | Where |
| --- | --- |
| Addon | `_forever_/Interface/AddOns/ForeverLink` in your WoW folder. An older copy that setup replaces goes into `_forever_/Interface/ForeverLink Backups`. |
| Helper, bundled files, configuration, and local state | `~/Library/Application Support/ForeverLink`. The helper is `ForeverLink` and settings are in `forever.config.json`. |
| Helper log | `~/Library/Logs/forever-mcp/companion.log` |
| Sign-in startup | `~/Library/LaunchAgents/local.forever-mcp.companion.plist`. It starts the helper now and when you sign in. |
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

Delete your hosted account while the installed helper still has its owner credential. Run this in Terminal and wait for “ForeverLink Cloud account deleted.”

```bash
"$HOME/Library/Application Support/ForeverLink/ForeverLink" --companion --delete-cloud-account
```

Then stop the helper and remove the LaunchAgent and desktop shortcut.

```bash
"$HOME/Library/Application Support/ForeverLink/ForeverLink" --uninstall
```

Exit WoW before removing local files. For complete cleanup, delete the addon folder, any ForeverLink backups you no longer need, and the files named `ForeverLink.lua` and `ForeverLink.lua.bak` in both locations below.

- `_forever_/WTF/Account/<account>/SavedVariables/`
- `_forever_/WTF/Account/<account>/<group>/<character>/SavedVariables/`

Then delete `~/Library/Application Support/ForeverLink` and the helper log.

## 简体中文

### 在两台电脑上玩

先在一台电脑上连接 AI 应用，再把另一台加进来，只需一次：

1. 在另一台电脑上从 [wowforeverlink.com/zh](https://wowforeverlink.com/zh) 安装 ForeverLink，启动游戏，登录角色，输入 `/reload`。
2. 关掉第一台电脑上的游戏，问你的 AI「ForeverLink 连上了吗？」。回答里会有一个链接，只能用一次，30 分钟内有效。
3. 在另一台电脑上打开这个链接，点「在这台电脑上批准」，再点「允许并连接」。

以后游戏在哪台电脑上运行，AI 就读取哪台。两台都没开游戏时，用最新上传的那台；两台都开着时，用第一台，除非另一台明显玩得更晚（至少晚 5 分钟）。回答来自后加的电脑时，会说明并写出角色名。每次回答只来自一台电脑，两边的历史记录不会合并。最多可以加四台。

关联是单向的：连接到第一台的 AI 应用，不论现在还是以后连接，都能读取你在第二台上玩的角色，反过来不行。

想解除时，问你的 AI「ForeverLink 连上了吗？」，回答里会有解除链接，打开后点「解除关联」。任意一台上连接的 AI 都能给出这个链接，关联完成的页面上也有。任意一台改选别的魔兽账号文件夹，或删除它的 ForeverLink 账号，关联也会解除。如果 AI 说新关联了一台电脑，但那不是你的，请用那条回答里的解除链接。

打开「终端」，粘贴 `curl -fsSL https://wowforeverlink.com/mac | bash`，按回车即可安装。脚本优先通过 wowforeverlink.com 下载同一个 GitHub Release 的ForeverLink 客户端和校验文件，核对 SHA-256 后才运行。也可以按上面的命令手动校验 SHA-256，并用 `gh attestation verify` 验证 GitHub Actions 构建来源。

如果安装时魔兽世界开着，请完全退出并重开。登录要连接的角色后输入 `/reload` 保存角色。

在 ChatGPT 打开 [ForeverLink 插件页](https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa)，点 **Connect**。Claude 也可以上传 [ForeverLink-plugin.zip](https://wowforeverlink.com/download/plugin) 后点 **Connect**。其他兼容的 AI 应用可添加同一服务器地址并选 OAuth。

在 ForeverLink 授权页点 **在这台电脑上批准**。在本机 ForeverLink 页面核对角色和魔兽账号文件夹，点 **允许并连接**，会自动回到 AI。

如果批准没成功，或 AI 在另一台设备上，请在玩魔兽的电脑上打开桌面的 **ForeverLink Pairing**，点 **获取配对码**。复制配对码，然后返回授权页粘贴，点 **继续**，核对角色后点 **允许读取**。

魔兽插件在沙盒中运行，无法联网。ForeverLink 客户端读取插件保存的数据，连接云端，供你授权的 AI 助手读取。它不会读取游戏内存或发送按键。插件装在 `_forever_/Interface/AddOns/ForeverLink`，ForeverLink 客户端和设置放在 `~/Library/Application Support/ForeverLink`。安装会创建桌面快捷方式 **ForeverLink Pairing**，ForeverLink 客户端会在登录时启动。移除登录启动项和配对快捷方式，请运行上面 **Uninstall** 中的命令。
