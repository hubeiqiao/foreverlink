# Set up ForeverLink in ChatGPT

English | [简体中文](CHATGPT.zh-CN.md)

Use ChatGPT on the web with a plan or workspace that allows uploading plugins or adding custom MCP servers. ForeverLink Cloud setup requires no Node.js or Python.

## ForeverLink Cloud (easiest)

ForeverLink Cloud is run by the ForeverLink author. Your character data is stored on the author’s Cloudflare server, not in your own account, so you don’t need a Cloudflare account. [Privacy](https://mcp.wowforeverlink.com/privacy)

1. Get the helper from [wowforeverlink.com](https://wowforeverlink.com). On Windows, download and double-click [ForeverLinkSetup.exe](https://wowforeverlink.com/download/windows). On Mac, paste `curl -fsSL https://wowforeverlink.com/mac | bash` into Terminal and press Return.
2. If WoW was open during setup, fully quit and reopen it. Log in to the character you want to connect and type `/reload` to save it.
3. [Add ForeverLink to ChatGPT](#add-foreverlink-to-chatgpt) and click **Connect**.
4. On the ForeverLink consent page, click **Approve on this computer**. In the local ForeverLink page, check your character and WoW account folder, then click **Allow and connect**. Back on the consent page, click **Connect**.
5. [Check the connection](#check-the-connection) in a new chat.

If nothing happens, you have an older helper, or the AI is on another device, open **ForeverLink Pairing** from the desktop of the computer where you play. Click **Get pairing code**, copy the code and paste it on the consent page. Click **Continue**, check your character, then click **Allow read access**.

Connectors added with the earlier `https://foreverlink-cloud.hubeiqiao.workers.dev/mcp` URL keep working; their consent page stays on that host.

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

1. Download [ForeverLink-plugin.zip](https://wowforeverlink.com/download/plugin).
2. In [ChatGPT Plugins](https://chatgpt.com/plugins), select **Add** → **Upload plugin archive** and choose the file.
3. Select **Install** if offered, then **Connect**.
4. Confirm the consent page is on `mcp.wowforeverlink.com` and follow the [ForeverLink Cloud approval steps](#foreverlink-cloud-easiest).

The plugin also adds skills for personal fight reviews, team reviews of your party or raid, auction house plans and raid readiness.

No upload option, or a self-hosted Worker? Select **Add** → **Add custom MCP server**, name it `ForeverLink`, enter the `/mcp` URL, choose **OAuth** and leave the advanced OAuth settings alone. For a self-hosted Worker, check your own `workers.dev` hostname on the consent page, paste `owner_token` from `forever.config.json` into **Owner access key**, and select **Allow**.

## Check the connection

In a new chat, type `@ForeverLink` and pick it from the list, then ask:

> Which data sources can you see for my character?

Confirm ChatGPT calls `character` with `view: "sources"` and reports a recent timestamp for the live addon feed. If it says the feed is offline, check that the companion is running and the game has written data since your last `/reload`.

## Ask real questions

Start each chat with `@ForeverLink` so ChatGPT uses the tools instead of guessing from memory. [EXAMPLES.md](EXAMPLES.md) shows real answers to questions such as:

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
- **Uninstall** disconnects ChatGPT. To erase hosted data, follow the Windows or macOS commands on the [support page](https://mcp.wowforeverlink.com/support). For a source install, run `python3 companion/companion.py --delete-cloud-account`. For self-hosted data, delete the Worker, its Durable Object and its OAuth KV namespace in Cloudflare. [Troubleshooting](../README.md#faq)
