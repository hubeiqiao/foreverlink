# Forever US · private snapshot prototype

Use Python 3.12+ in a virtual environment. Run `pip install -r requirements.txt`, then `sh export.sh` after manually saving the game. Review profile.json before attaching it to ChatGPT. latest.json includes the full filtered market. Both contain private gameplay data for all cached characters. Never publish this directory. IDs are pseudonyms. The exporter uses already saved game files.

BagBrother supplies base item IDs, counts, slots 0–4 bags and money for the saved snapshot. Questie true flags match the exact BagBrother character key on this installation. Auctionator m is the last minimum, and scanDay approximates the last history bucket. Missing values are unknown. The live feed and character context below cover additional fields.

Run `node check.mjs latest.json` for in-memory query tests. To exercise the full OAuth flow locally, build with `wrangler deploy --dry-run --outdir .wrangler/oauth-test` and run `node check-oauth.mjs .wrangler/oauth-test/oauth.js` with Miniflare installed or set FOREVER_MINIFLARE to Wrangler’s bundled Miniflare module.

POST /mcp supports initialize, tools/list and tools/call. The snapshot tools include summary, character by ID, and price by character ID and item string. PUT /snapshot replaces the last snapshot. KV may take time to propagate changes. This is a single-owner store with no automatic snapshot expiry.

## ChatGPT OAuth and scheduled sync

Install the pinned Worker dependency with `npm ci`. The deployed entry point is oauth.mjs. Give it separate DATA and OAUTH_KV namespaces and set OAUTH_ORIGIN to the exact HTTPS Worker origin. Configure separate randomly generated Worker secrets WRITE_TOKEN and OWNER_TOKEN. READ_TOKEN is optional for direct bearer-token clients. The OAuth grant only carries the `mcp:read` scope.

Create a private custom MCP app in ChatGPT using the Worker URL ending in /mcp and choose OAuth. The default redirect is `https://chatgpt.com/connector_platform_oauth_redirect`. If ChatGPT displays a different exact callback, set CHATGPT_REDIRECT_URI in Wrangler and redeploy. Enter OWNER_TOKEN only on the Worker’s consent page after confirming the hostname. OAuth metadata and endpoints are public. Snapshot data requires a valid read grant or explicit read token. To disconnect, revoke the app grant in ChatGPT and clear the associated OAuth records and snapshot in Cloudflare.

For scheduled uploads create a macOS Keychain generic password item named `Forever MCP snapshot upload`, with the Worker origin as its account and WRITE_TOKEN as its password. Run `python3 sync.py https://YOUR-WORKER` from your Python environment to exercise it once. Generate a LaunchAgent for this same interpreter with `python3 launch_agent.py https://YOUR-WORKER > ~/Library/LaunchAgents/local.forever-mcp.sync.plist`, then run `launchctl bootstrap gui/"$(id -u)" ~/Library/LaunchAgents/local.forever-mcp.sync.plist`. The five-minute check uploads only when the parsed snapshot changes. To stop it use `launchctl bootout gui/"$(id -u)"/local.forever-mcp.sync`. The sync process reads snapshots already saved by WoW.

## Live feed (ForeverLink)

SavedVariables only change at /reload or logout, so live data takes a different path. The `addon/ForeverLink` addon writes the player's own quest log, skills, recipes (when a profession window opens), bags, own loot, encounters, lockouts and Auctionator prices through `C_Log.LogMessage`, which the client writes to `Logs/General.log`. After each batch it logs about 100 KB of padding so the client flushes at once (the technique Witchcraft uses on Forever, MIT). `live.py` follows that file plus the combat log, and uploads to `PUT /live` with the same write token. The Worker keeps live state in a SQLite Durable Object, because Workers KV can lag up to 60 s between locations and allows 1,000 writes a day on the Free plan.

The companion writes full auction scans and published price history to `live-market.json` and sends changes to `PUT /live/market`. A local `live-market.sent` receipt records the last successful upload for the configured origin.

Live tools such as `live_status`, `quests`, `professions`, `dungeon_log` and `craft_plan` return feed status and event times. ForeverLink 0.3.0 adds observed stats, equipment details, a merchant repair estimate, pet details, player buffs, played time and character metadata to `character.live`. Use `/played` in game to supply the played-time capture. Individual sections have a capture time and source. Check [the capability table](docs/CAPABILITIES.md#fields) for API fallbacks and client verification status.

In game: `/flk` shows status, `/flk probe` writes one marker per channel (the companion records which log received it and how late), `/flk sync` re-sends everything, `/flk pad 0` turns padding off for measurement.

Install: copy `addon/ForeverLink` into `_forever_/Interface/AddOns`, copy `live.py` and `combat_history.py` next to the runtime `snapshot.py`, generate the agent with `python3 launch_agent.py --live https://YOUR-WORKER > ~/Library/LaunchAgents/local.forever-mcp.live.plist` and bootstrap it. Tests: `luajit tests/addon_harness.lua addon/ForeverLink/ForeverLink.lua`, `python3 -m unittest tests/test_live.py`, `node tests/check-live.mjs <fixture from tests/make_live_fixture.py>`, and the Miniflare OAuth check above.

## Character context and goals

The snapshot includes Restar-Moonstalker’s saved Journalator, Syndicator, Attune and attributable instance records. Keep `character_context.py`, `journalator_archive.py`, `attune_export.lua` and `knowledge_index.py` next to the runtime `snapshot.py`. LuaJIT is used to materialize Attune’s generated dungeon-set and class chains. Save the game with `/reload`, logout or exit to refresh saved character sources.

Copy `goals.example.json` to the ignored `goals.json` next to `snapshot.py` and edit it locally. The next snapshot includes the configured goal and priority order. Gold amounts are in copper.

| Tool | What it answers |
|---|---|
| `net_worth` | Cash, last seen own auction buyouts, priced unbound inventory, progress toward the gold target and a seven-day income ETA |
| `income` | Cash flows over the past 30 days by activity, UTC day, session and measured instance run, plus repair and taxi costs and the rolling five-entry estimate |
| `attunements` | Saved progress, next steps and counts for keys and required items in the character’s storage |
| `reputation_plan` | Standing and remaining reputation, eligible turn-ins, material counts and observed auction quotes |
| `next_steps` | Ready turn-ins, reputation quests, gear upgrades and attunements ranked by goal and grouped by destination |
| `farm_report` | Observed farming sessions by zone and instance, with vendor and estimated auction gold per hour, top loot, deaths, costs and play hours to the gold goal |
| `upgrade_per_gold` | Usable BoE upgrades ranked by item-level gain per gold from existing faction auction listings observed in the last 24 hours |
| `whoami` | Which character this server covers, what the tools answer, and when their data sources last reported |
| `loadout_audit` | Recommended Hunter spells missing from the bars, known lower ranks in use, macro spell references, and ammo |
| `raid_ready` | Upcoming raid dates, access, current condition and supplies to buy, with observed AH costs when available |
| `my_combat` | Personal and pet damage, DPS, top abilities and deaths in measured boss encounters |
| `pvp_status` | Honor, kill counts, rank and progress, with installed Forever rank thresholds |

These tools default to the snapshot’s owner. `feed` describes the live companion and `as_of` describes the newest relevant record, with individual source timestamps where available. See [the capability table](docs/CAPABILITIES.md#character-context).

The farm report splits on a zone or instance change or on more than ten minutes between activity records. Location records establish the visit. Loot, coin, encounter, death and attributable quest records establish active time. For a known dungeon run, nearby saved entry and exit times can refine the duration. Sessions with a single timestamp carry value and have no hourly rate. Under 30 minutes of measured time is low confidence.

Each live upload can append owner farm events to the same Durable Object that stores live state. The report reads up to 14 days and storage keeps at most 8,192 records of 768 UTF-8 payload bytes each. Cash income can come from live coin loot or saved Journalator entries. Auction estimates apply the assumed faction cut and flag sparse sell-through evidence. The goal starts from the latest known cash balance and defaults to 900g. See [the measurement details](docs/CAPABILITIES.md#farm-measurement).

On a new MCP client, call `whoami` first. ForeverLink 0.4.0 adds action slots, sanitized macro bodies, highest learned spell ranks, ammo, and supported PvP, achievement and collection counters. Set `includeLoadout: true` on `character` to inspect the captured loadout. For `raid_ready`, name an instance such as `MC` or associate an instance with a goal date using an entry such as `{"date":"2026-12-09","instance":"MC"}`. Plain dates continue to work. See [the companion sources and limits](docs/CAPABILITIES.md#character-companion).
