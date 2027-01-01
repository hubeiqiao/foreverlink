# Set up ForeverLink in ChatGPT

English | [简体中文](CHATGPT.zh-CN.md)

ForeverLink is listed in the ChatGPT plugin directory. Plugin access depends on your ChatGPT plan, workspace and region. ForeverLink Cloud setup requires no Node.js or Python.

**Why a desktop app?** ForeverLink passes your character’s data to ChatGPT, so its answers fit your gear, bags and quests. WoW addons can’t go online, so you need this app on the computer you play on. Open it any time to see your characters, when their data was last updated and which AI apps are connected.

## ForeverLink Cloud (easiest)

ForeverLink Cloud is run by the ForeverLink author. Your character data is stored on the author’s Cloudflare server, not in your own account, so you don’t need a Cloudflare account. [Privacy](https://mcp.wowforeverlink.com/privacy)

1. Get the desktop app from [wowforeverlink.com](https://wowforeverlink.com). On Windows, download and double-click [ForeverLinkSetup.exe](https://wowforeverlink.com/download/windows). On Mac, use the [Mac download page](https://wowforeverlink.com/download/mac/start), drag **ForeverLink** to **Applications** and open it from there.
2. If WoW was open during setup, fully quit and reopen it. Log in to the character you want to ask about, then click **App installed: read my character** in the ForeverLink guide. No guide? Press Enter, type `/reload` and press Enter again.
3. [Add ForeverLink to ChatGPT](#add-foreverlink-to-chatgpt) and click **Connect**.
4. Two pages open in turn. On the first, click **Approve on this computer**. On the second, check your character and WoW account, then click **Allow and connect**. You return to ChatGPT automatically.
5. [Check the connection](#check-the-connection) in a new chat.

If approval doesn’t work, or your AI is on another device, double-click **ForeverLink** (formerly **ForeverLink Pairing**) on your game computer’s desktop. Click **Connect another AI** if shown, then **Get pairing code**, copy the code, then go back to the ForeverLink page in your browser and paste it there. Click **Continue**, check your character, then click **Allow read access**.

Connectors added with the earlier `https://foreverlink-cloud.hubeiqiao.workers.dev/mcp` URL keep working; their consent page stays on that host.

**How it works, and hosting it yourself.** The game writes what the addon records to files on your computer. The open-source desktop app reads those files and passes on what your AI needs. You don’t have to use ForeverLink Cloud: host everything in [your own Cloudflare account](../README.md#self-hosted-cloudflare-setup), where the free plan is enough, or keep it [on your computer](../README.md#local-client-setup).

## Self-hosted Cloudflare

Use a free Cloudflare account to deploy and store data in your own Worker. First install Node.js, Python and the addon using the [source quick start](../README.md#quick-start).

In the ForeverLink directory:

```sh
npm ci
npm run deploy -- --self-host
```

Sign in to Cloudflare in the browser window that opens. If Cloudflare asks, enable a `workers.dev` subdomain under **Workers & Pages** first. The command deploys a Worker named `foreverlink` and prints its MCP URL:

```
https://foreverlink.<your-subdomain>.workers.dev/mcp
```

It also writes `write_token` and `owner_token` to your private `forever.config.json`. Keep both out of chats, screenshots and Git. With more than one Cloudflare account, add `-- --account-id <id>`.

Log into your character and run `/reload`. When ready to send data to your Worker, run `python3 companion/companion.py --once`. After the first upload succeeds, run `python3 companion/launch_agent.py --install`. Add the connector with the URL printed by deployment, using the custom MCP server path below; the plugin file connects to ForeverLink Cloud only.

If ChatGPT reports a callback URL other than `https://chatgpt.com/connector_platform_oauth_redirect`, set `CHATGPT_REDIRECT_URI` to that exact URL in `wrangler.toml` and run `npm run deploy -- --self-host` again.

## Add ForeverLink to ChatGPT

1. Open [ForeverLink in the ChatGPT plugin directory](https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa) and choose **Connect**.
2. Confirm the consent page is on `mcp.wowforeverlink.com` and follow the [ForeverLink Cloud approval steps](#foreverlink-cloud-easiest).

Already added ForeverLink yourself, as a custom server or by uploading the ZIP? It keeps working, and you don’t need to change anything. The listing also comes with skills for selling, upgrades, fight reviews and raid preparation, which a custom server doesn’t have.

To switch from a custom server, connect the listing first and check that it answers. Then delete the old one, so ChatGPT doesn’t show two ForeverLinks.

### Self-hosted Worker or the demo server

The directory listing connects to ForeverLink Cloud. For your own Worker or the demo server, add a custom server instead:

1. In [ChatGPT Plugins](https://chatgpt.com/plugins), choose **Add** → **Add custom MCP server**. Your account or workspace must allow custom MCP servers.
2. Enter a name, paste the server URL and select **OAuth** (the demo server needs no authentication). Leave the advanced OAuth settings at their defaults.
3. Select **Create**, then **Install** if prompted. Select **Connect**.

For a self-hosted Worker, use its printed `/mcp` URL in step 2. Check your own `workers.dev` hostname on the consent page, enter `owner_token` from `forever.config.json` in **Owner access key**, and select **Allow**.

## Check the connection

In a new chat, type `@` and pick ForeverLink, then ask:

> Which data sources can you see for my character?

Confirm ChatGPT calls `character` with `view: "sources"` and reports a recent timestamp for the live addon feed. If it says the feed is offline, check that the desktop app is running and the game has written data since your last `/reload`.

## Ask real questions

In each new chat, pick your connector so ChatGPT can use its tools. [EXAMPLES.md](EXAMPLES.md) shows real answers to questions such as:

- *Which quests can I turn in right now, and what should I do next?*
- *Am I ready for Onyxia's Lair? Check everything I should fix before the raid.*
- *What can I craft and sell for a profit right now?*
- *How are my auctions doing? Should I relist or undercut anything?*

Tips:

- **Use a reasoning model.** The examples were recorded with extended thinking. Answers draw on several tools at once and take 30–100 seconds.
- **Refresh what you ask about.** Price answers are only as fresh as your last auction house scan, and bags and bank update when you open them. Every answer states when each source was last observed.
- **Set goals.** Copy `examples/goals.example.json` to `goals.json` to give ChatGPT your gold target and raid dates.
- **Tool permissions.** Every ForeverLink tool is read-only, so ChatGPT's **Allow low-risk tools** setting lets them run without a prompt each time.

## Rename, refresh or remove

In ChatGPT, open **Settings** → **Plugins** → **ForeverLink**:

- **App name** and **App description** change what you see in the `@` list.
- **Refresh tools** reloads the tools from your connector.
- **Uninstall** disconnects ChatGPT. To erase hosted data, open **ForeverLink** on your computer and choose **Help → Delete cloud account**. No such button? Update ForeverLink first. For a source install, run `python3 companion/companion.py --delete-cloud-account`. For self-hosted data, delete the Worker, its Durable Object and its OAuth KV namespace in Cloudflare. [Troubleshooting](../README.md#faq)
