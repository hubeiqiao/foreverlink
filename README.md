# Forever US · private snapshot prototype

Use Python 3.12+ in a virtual environment. Run `pip install -r requirements.txt`, then `sh export.sh` after manually saving the game. Review profile.json before attaching it to ChatGPT. latest.json includes the full filtered market. Both contain private gameplay data for all cached characters. Never publish this directory. IDs are pseudonyms. The exporter uses already saved game files.

BagBrother supplies base item IDs, counts, slots 0–4 bags and money. Modifiers and unsupported item strings are omitted. Questie true flags match the exact BagBrother character key on this installation. Check against the game before relying on them. Auctionator m is the last minimum. scanDay approximates the last history bucket. Missing values are unknown. No bank, live scans, lockouts or talents yet.

Run `node check.mjs latest.json` for in-memory query tests. To exercise the full OAuth flow locally, build with `wrangler deploy --dry-run --outdir .wrangler/oauth-test` and run `node check-oauth.mjs .wrangler/oauth-test/oauth.js` with Miniflare installed or set FOREVER_MINIFLARE to Wrangler’s bundled Miniflare module.

POST /mcp supports initialize, tools/list and tools/call (summary, character by ID, and price by character ID and item string). PUT /snapshot replaces the last snapshot. KV may take time to propagate changes. This is a single-owner store with no automatic snapshot expiry.

## ChatGPT OAuth and scheduled sync

Install the pinned Worker dependency with `npm ci`. The deployed entry point is oauth.mjs. Give it separate DATA and OAUTH_KV namespaces and set OAUTH_ORIGIN to the exact HTTPS Worker origin. Configure separate randomly generated Worker secrets WRITE_TOKEN and OWNER_TOKEN. READ_TOKEN is optional for direct bearer-token clients. The OAuth grant only carries the `mcp:read` scope.

Create a private custom MCP app in ChatGPT using the Worker URL ending in /mcp and choose OAuth. The default redirect is `https://chatgpt.com/connector_platform_oauth_redirect`. If ChatGPT displays a different exact callback, set CHATGPT_REDIRECT_URI in Wrangler and redeploy. Enter OWNER_TOKEN only on the Worker’s consent page after confirming the hostname. OAuth metadata and endpoints are public. Snapshot data requires a valid read grant or explicit read token. To disconnect, revoke the app grant in ChatGPT and clear the associated OAuth records and snapshot in Cloudflare.

For scheduled uploads create a macOS Keychain generic password item named `Forever MCP snapshot upload`, with the Worker origin as its account and WRITE_TOKEN as its password. Run `python3 sync.py https://YOUR-WORKER` from your Python environment to exercise it once. Generate a LaunchAgent for this same interpreter with `python3 launch_agent.py https://YOUR-WORKER > ~/Library/LaunchAgents/local.forever-mcp.sync.plist`, then run `launchctl bootstrap gui/"$(id -u)" ~/Library/LaunchAgents/local.forever-mcp.sync.plist`. The five-minute check uploads only when the parsed snapshot changes. To stop it use `launchctl bootout gui/"$(id -u)"/local.forever-mcp.sync`. The sync process reads snapshots already saved by WoW.
