# Set up ForeverLink on Windows

## Easiest: ForeverLinkSetup.exe

Download **ForeverLinkSetup.exe** from the latest tagged release that lists it under **Assets**, then double-click it. Everything it needs is bundled in the download. The helper installs the addon, links your default browser to ForeverLink Cloud, and starts the companion now and at Windows sign-in. Setup asks for a folder only if it cannot identify a single WoW Forever installation. [ForeverLink releases](https://github.com/hubeiqiao/foreverlink/releases)

Restart WoW if it was open during setup. Enable **ForeverLink** at character selection, log in and run **/reload**. The local guide opens at `http://127.0.0.1:47615/`. You can reopen it from the **ForeverLink Pairing** desktop shortcut. In your AI app, add `https://mcp.wowforeverlink.com/mcp` as a custom MCP server with OAuth, choose **Connect** and select **Allow read access**.

To remove sign-in startup and the desktop shortcut, run `.\ForeverLinkSetup.exe --uninstall` in PowerShell from the folder where you downloaded it. Your game files and settings stay in place.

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
