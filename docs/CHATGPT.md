# Set up ForeverLink in ChatGPT

English | [简体中文](CHATGPT.zh-CN.md)

Use ChatGPT on the web with a plan or workspace that allows custom MCP servers. Install Node.js 22.12+, Python 3.10+ and the ForeverLink addon first. Follow [Quick start](../README.md#quick-start), steps 1–3, from a permanent ForeverLink folder so autostart can find it.

## ForeverLink Cloud (easiest)

ForeverLink Cloud is run by the ForeverLink author. Your character data is stored on the author’s Cloudflare server, not in your own account, so you don’t need a Cloudflare account. [Privacy](https://mcp.wowforeverlink.com/privacy)

1. From the ForeverLink folder, run `python3 companion/companion.py --register-cloud` to register and get an eight-character pairing code. Use `python` on Windows if needed.
2. Log into your character and run `/reload`. When ready to send your data to ForeverLink Cloud, run `python3 companion/companion.py --once`. After the first upload succeeds, run `python3 companion/launch_agent.py --install` to keep uploading at sign-in.
3. [Add the custom connector](#add-foreverlink-to-chatgpt) using `https://mcp.wowforeverlink.com/mcp`. One code connects up to six apps within 30 minutes. For a new one, open **ForeverLink Pairing** at `http://127.0.0.1:47615/` (setup also puts a shortcut on your desktop) while the companion runs, or run `python3 companion/companion.py --pair`.
4. [Check the connection](#check-the-connection) in a new chat.

Connectors added with the earlier `https://foreverlink-cloud.hubeiqiao.workers.dev/mcp` URL keep working; their consent page stays on that host.

## Self-hosted Cloudflare

Use a free Cloudflare account to deploy and store data in your own Worker.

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

Log into your character and run `/reload`. When ready to send data to your Worker, run `python3 companion/companion.py --once`. After the first upload succeeds, run `python3 companion/launch_agent.py --install`. Use the URL printed by deployment to add the connector below.

If ChatGPT reports a callback URL other than `https://chatgpt.com/connector_platform_oauth_redirect`, set `CHATGPT_REDIRECT_URI` to that exact URL in `wrangler.toml` and run `npm run deploy -- --self-host` again.

## Add ForeverLink to ChatGPT

1. Open **Plugins** or **Apps** in ChatGPT on the web. [ChatGPT Plugins](https://chatgpt.com/plugins)
2. Select **Add** → **Add custom MCP server**.
3. Fill in the form:

   | Field | Value |
   | --- | --- |
   | Icon | [`docs/assets/chatgpt-icon.png`](assets/chatgpt-icon.png) (256 px, under 10 KB) |
   | Name | `ForeverLink` |
   | Description | `Read-only access to your WoW Forever character: quests, gear, raid readiness, auctions, crafting profit and gold.` |
   | Connection | **Server URL**, then the hosted or self-hosted `/mcp` URL above |
   | Authentication | **OAuth** (leave the advanced OAuth settings alone; the Worker supports dynamic client registration) |

4. Read the risk notice, tick **I understand and want to continue**, and create the server.
5. Open the new connector, review the tools and select **Install** if offered. Choose **Connect**.
6. For ForeverLink Cloud, confirm the consent page is on `mcp.wowforeverlink.com`, enter your pairing code, select **Continue**, then **Allow read access**. For a self-hosted Worker, check your own `workers.dev` hostname, paste `owner_token` from `forever.config.json` into **Owner access key**, and select **Allow**.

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
- **Uninstall** disconnects ChatGPT. To erase hosted data, run `python3 companion/companion.py --delete-cloud-account`. For self-hosted data, delete the Worker, its Durable Object and its OAuth KV namespace in Cloudflare. [Troubleshooting](../README.md#faq)
