# Set up ForeverLink in ChatGPT

English | [简体中文](CHATGPT.zh-CN.md)

ChatGPT reaches ForeverLink through a Cloudflare Worker in your own account. The companion on your computer uploads your character data to that Worker, and ChatGPT reads it over OAuth. Nothing goes to a shared server.

You need:

- a ChatGPT plan that allows custom MCP servers (custom plugins), on the web at chatgpt.com;
- a free Cloudflare account;
- Node.js 22.12+ and Python 3.10+;
- the ForeverLink addon installed in WoW Forever ([Quick start](../README.md#quick-start), steps 1–3).

## 1. Deploy your Worker

In the ForeverLink directory:

```sh
npm ci
npm run deploy
```

Sign in to Cloudflare in the browser window that opens. If Cloudflare asks, enable a `workers.dev` subdomain under **Workers & Pages** first. The command deploys a Worker named `foreverlink` and prints its MCP URL:

```
https://foreverlink.<your-subdomain>.workers.dev/mcp
```

It also writes `write_token` and `owner_token` to your private `forever.config.json`. Keep both out of chats, screenshots and Git. With more than one Cloudflare account, add `-- --account-id <id>`.

## 2. Start the companion

```sh
python3 companion/companion.py
```

Log into your character and run `/reload` once. The companion uploads your data within a few seconds. To keep it running in the background, run `python3 companion/launch_agent.py --install`.

## 3. Add ForeverLink to ChatGPT

1. Open [chatgpt.com/plugins](https://chatgpt.com/plugins).
2. Select **Add** → **Add custom MCP server**.
3. Fill in the form:

   | Field | Value |
   | --- | --- |
   | Icon | [`docs/assets/chatgpt-icon.png`](assets/chatgpt-icon.png) (256 px, under 10 KB) |
   | Name | `ForeverLink` |
   | Description | `Read-only access to your WoW Forever character: quests, gear, raid readiness, auctions, crafting profit and gold.` |
   | Connection | **Server URL**, then the `/mcp` URL from step 1 |
   | Authentication | **OAuth** (leave the advanced OAuth settings alone; the Worker supports dynamic client registration) |

4. Read the risk notice, tick **I understand and want to continue**, and create the server.
5. ChatGPT opens your Worker's page, **Connect ChatGPT to ForeverLink**. Check that the address is your own `workers.dev` hostname. Paste `owner_token` from `forever.config.json` into **Owner access key** and select **Allow**.

If ChatGPT reports a callback URL other than `https://chatgpt.com/connector_platform_oauth_redirect`, set `CHATGPT_REDIRECT_URI` to that exact URL in `wrangler.toml` and run `npm run deploy` again.

## 4. Check the connection

In a new chat, type `@ForeverLink` and pick it from the list, then ask:

> Which data sources can you see for my character?

ChatGPT should call `character` → `sources` and list your character, the addon feed and the saved files it found, each with a timestamp. If it says the feed is offline, check that the companion is running and the game has written data since your last `/reload`.

## 5. Ask real questions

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
- **Refresh tools** loads new tools after you update and redeploy the Worker.
- **Uninstall** disconnects ChatGPT. To erase the remote data as well, delete the Worker, its Durable Object and its OAuth KV namespace in Cloudflare ([Troubleshooting](../README.md#faq)).
