<p align="center">
  <img src="docs/assets/banner.png" alt="ForeverLink" width="100%">
</p>

<p align="center">
  <a href="https://github.com/hubeiqiao/foreverlink/actions/workflows/ci.yml"><img src="https://github.com/hubeiqiao/foreverlink/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="docs/assets/badges/license.svg" alt="MIT license"></a>
  <a href="addon/ForeverLink/ForeverLink.toc"><img src="docs/assets/badges/forever.svg" alt="WoW Forever 1.60, interface 16001"></a>
  <a href="https://modelcontextprotocol.io"><img src="docs/assets/badges/mcp.svg" alt="MCP, 9 read-only tools plus feedback"></a>
  <a href="https://www.curseforge.com/wow/addons/foreverlink"><img src="docs/assets/badges/curseforge.svg" alt="ForeverLink addon on CurseForge"></a>
</p>

<p align="center">
  <a href="https://www.producthunt.com/posts/foreverlink?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-foreverlink"><img src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1350926&theme=light" alt="ForeverLink on Product Hunt" width="250" height="54"></a>
</p>

<p align="center">English | <a href="README.zh-CN.md">简体中文</a> · <a href="https://wowforeverlink.com">wowforeverlink.com</a></p>

<h3 align="center">ChatGPT and Claude see your whole WoW Forever character (gear, bags, quests, professions, auctions) and answer from it.</h3>

https://github.com/user-attachments/assets/981a1b95-e7f5-467a-94c9-c7a5646f44d6

A generic chatbot knows WoW, not your character. ForeverLink gives ChatGPT or Claude your gear, bags, bank, quests, professions and your own auction scans, so the answer fits what you actually have.

It also reads your character's official [WoW Forever Armory](#without-the-addon-the-armory) page, so gear, talents, stats and professions work even before the addon has sent anything.

<p align="center">
  <a href="docs/EXAMPLES.md#gold-where-did-i-earn-the-most-per-hour"><img src="docs/assets/examples/gold.png" alt="Real ChatGPT capture: gold per hour by zone this week, and 329.72g of a 900g goal" width="49%"></a>
  <a href="docs/EXAMPLES.md#quests-what-can-i-turn-in-and-what-next"><img src="docs/assets/examples/quests.png" alt="Real ChatGPT capture: 36 active quests, four ready to turn in, with who to turn them in to and where" width="49%"></a>
  <a href="docs/EXAMPLES.md#gear-best-upgrades-and-where-to-get-them"><img src="docs/assets/examples/gear.png" alt="Real ChatGPT capture: the best gear upgrades, what each replaces and where it drops" width="49%"></a>
  <a href="docs/EXAMPLES.md#raid-night-am-i-ready-for-all-three-raids"><img src="docs/assets/examples/raid.png" alt="Real ChatGPT capture: a raid readiness card for a level 60 Night Elf Hunter" width="49%"></a>
</p>

| You ask | It checks | You get |
| --- | --- | --- |
| *How do I make gold this week?* | Every recipe you know, reagents on hand, both auction houses, your past sales | A plan for the week from 206 recipes screened against your own scans: what to craft, where to buy, which house to sell on and what to stop making. |
| *What’s the cheapest way to enchant my boots, cloak and chest?* | Your professions, bags, bank and both auction houses | The materials for all three come to 6g 07s 81c across your faction and neutral scans. |
| *Three raids open tomorrow. Am I ready?* | Bags, gear, durability, resistances | A card per raid. Only Onyxia’s Lair needs an attunement, and your Drakefire Amulet is in your bags. Fix tonight: 0 fire resistance. |

More in [real ChatGPT conversations](docs/EXAMPLES.md).

## Try it

**Why a desktop app?** ForeverLink passes your character’s data to ChatGPT, so its answers fit your gear, bags and quests. WoW addons can’t go online, so you need this app on the computer you play on. Open it any time to see your characters, when their data was last updated and which AI apps are connected.

### ForeverLink Cloud setup

1. Download the ForeverLink desktop app for [Windows](https://wowforeverlink.com/download/windows/start) or [Mac](https://wowforeverlink.com/download/mac/start).
2. On Windows, double-click **ForeverLinkSetup.exe**. On Mac, open **ForeverLink-macos.dmg**, drag **ForeverLink** to **Applications**, then open it from there. The setup window says what it installs and what it sends. Click **Agree and install** and wait for **ForeverLink is ready**.
3. If WoW was open during setup, fully quit and reopen it. Log in to the character you want to ask about. In the ForeverLink guide that opens in the game, click **App installed: read my character**. No guide? Press Enter, type `/reload` and press Enter again. The game reloads for a few seconds. Then click **Open ForeverLink**, or double-click it on your desktop: it shows **Connect your AI and start asking**.
4. In ChatGPT, open [ForeverLink in the plugin directory](https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa) and choose **Connect**. Plugin access depends on your ChatGPT plan and region. Added ForeverLink as a custom server before? It keeps working.

   In Claude, download [ForeverLink-plugin.zip](https://wowforeverlink.com/download/plugin), open **Customize → Plugins → Add → Upload plugin**, then choose **Connect** under **ForeverLink → Connectors**. In other AI apps that support remote MCP, add the same server URL with OAuth and click **Connect**.
5. Two pages open in turn. On the first, click **Approve on this computer**. On the second, check your character and WoW account, then click **Allow and connect**. You return to your AI app automatically; ask a question. In a new ChatGPT chat, type `@` and pick ForeverLink.

If approval doesn’t work, or your AI is on another device, double-click **ForeverLink** (formerly **ForeverLink Pairing**) on your game computer’s desktop. Click **Connect another AI** if shown, then **Get pairing code**, copy the code, then go back to the ForeverLink page in your browser and paste it there. Click **Continue**, check your character, then click **Allow read access**.

See the [web picture guide](https://wowforeverlink.com/guide) or [ChatGPT setup guide](docs/CHATGPT.md). After setup, type `/flk` for your character and versions. Type `/flk guide` in WoW chat to reopen the in-game picture guide.

**How it works, and hosting it yourself.** The game writes what the addon records to files on your computer. The open-source desktop app reads those files and passes on what your AI needs. You don’t have to use ForeverLink Cloud: host everything in [your own Cloudflare account](#self-hosted-cloudflare-setup), where the free plan is enough, or keep it [on your computer](#local-client-setup).

### Other ways to try it

- **No install:** add `https://demo.wowforeverlink.com/mcp` as a custom connector with no authentication. It serves Demohunter, a synthetic level 60 Hunter ([demo notes](docs/DEMO.md)). Claude's free plan allows one custom connector. ChatGPT needs a paid plan.
- **Addon only:** type `/flk copy` in WoW chat. A window shows your character as text. Read it, copy it and paste it into any AI. Nothing is sent, and the text is a snapshot, so copy it again after things change.
- **Armory only:** Add ForeverLink the same way and choose **No addon? Use your Armory character** on the ForeverLink page that opens. [Armory setup](#without-the-addon-the-armory)

Unofficial fan project, not affiliated with Blizzard Entertainment. See [Blizzard policies](#blizzard-policies).

**Can it get me banned?** The addon uses the normal addon API. The desktop app reads WoW logs, SavedVariables and data catalogs from installed addons, and writes the addon's `Helper.lua` marker so the addon can recognize an installed desktop app. It never reads memory, injects code, sends keystrokes or plays for you. You install it yourself and approve each AI you connect. On China realms it keeps your own character's data, not your group's. All the code is [public on GitHub](https://github.com/hubeiqiao/foreverlink) under the MIT license, so anyone can check what it reads and sends, and you can host it yourself. Blizzard has not approved ForeverLink and decides how its rules apply. The operator in China does penalize accounts for using some third-party apps that send game data, as ForeverLink does. More in [Blizzard policies](#blizzard-policies).

**[What ForeverLink reads](https://wowforeverlink.com/data)** lists what syncs, what optional addons provide and what stays on your computer. The desktop app tells you when a new version is out and updates only when you click **Update**. [Check versions, update or uninstall](https://wowforeverlink.com/data#updates) · [Email feedback](mailto:support@wowforeverlink.com)

## What you can ask

| You ask | Tools | What comes back |
| --- | --- | --- |
| *Which quests can I turn in, and what comes next?* | `journal` → `quests`, `chain`, `next` | Objective have/need and completion from your live quest log, chain steps with quest givers and map coordinates where available, and follow-up rewards with item-level gain. |
| *Am I ready for Onyxia’s Lair?* | `readiness` → `raid` | Whether the Drakefire Amulet is in your bags, plus observed durability, ammo, pet, resistances and buffs, with relevant official changes. |
| *What should I craft and sell today?* | `economy` → `craft`, `flips` | Reagent costs from your own scans and vendor prices, market depth, bag, bank and mailbox counts per reagent, sell-through from your past auctions, and warnings on stale or thin quotes. |
| *Where did I earn the most gold per hour this week?* | `activity` → `farm` | Vendor and estimated auction gold per hour by zone or session, the top five items, measured time and hours to your gold goal. |
| *Why did we wipe, and what should I change?* | `combat` → `encounters` | Your own damage, casts, deaths and idle time, compared with the pull before. Outside China, a combat log adds your group. |
| *How has my character grown?* | `character` → `detail` | Dated milestones, then against now, and charts where your AI app can draw them. |
| *Which spells are missing from my action bars?* | `readiness` → `loadout` | Learned spells missing from bars, recommended spells absent from the book and lower ranks in use. Rotation guidance currently covers Hunters. |

See [real ChatGPT conversations](docs/EXAMPLES.md) ([简体中文](docs/EXAMPLES.zh-CN.md)) for full answers to these and other questions.

## How it works

<p align="center">
  <img src="docs/assets/how-it-works@2x.png" alt="WoW Forever, with the ForeverLink addon recording your character, feeds the ForeverLink desktop app on your PC, which gives ChatGPT or Claude 9 read-only tools. Every answer can draw on gear and stats, bags, bank and gold, quests and reputation, professions and recipes, auctions and prices, and raid readiness. Three ways to connect: ForeverLink Cloud for ChatGPT, Claude, Gemini and other AI apps, your own Cloudflare Worker, or only on your PC for Claude Code, Codex, Gemini CLI, Cursor and others. Read-only, no memory reading, no input automation, no trades or auction posts, and other players only in your group’s boss fights." width="100%">
</p>

The addon writes records to the client’s local log with `C_Log`, and its saved state reaches disk on `/reload`, logout or exit. The companion tails those files, keeps one character’s records and serves them through eight data tools and a tool for character overview and raid readiness cards. A separate `send_feedback` tool reports missing, wrong or stale data and tool problems. ForeverLink never changes your character.

The Armory path skips the addon. When you give a character's name and surname, the server fetches that character's public page on the official WoW Forever Armory, reads the profile data Blizzard embeds in it (gear, talents, stats, professions) and keeps a compact copy for your account. It refetches only when you ask, at most every 30 minutes, and addon data always wins where both exist.

| Mode | Clients | Where the companion sends data |
| --- | --- | --- |
| **Local (stdio)** | Claude Desktop, Claude Code, Codex, Gemini CLI, Cursor and other stdio MCP clients | To the client process on your computer. No server or Cloudflare account is needed. |
| **[ForeverLink Cloud](https://mcp.wowforeverlink.com)** | ChatGPT, Claude, Gemini, Grok, Perplexity, Le Chat and other remote MCP clients | To ForeverLink’s hosted Worker in a separate account store for each player. Approve on the computer where you play, or connect using your Armory character alone. |
| **Self-hosted (HTTPS + OAuth)** | ChatGPT and compatible remote MCP clients | To a Worker and storage in your own Cloudflare account. A Workers Free setup uses one SQLite Durable Object and one KV namespace. |

Gemini custom apps are US only, for ages 18+ with a personal Google account. On [Gemini web](https://gemini.google.com/), go to **Settings → Connected Apps → Custom apps → Add a custom app**. Paste `https://mcp.wowforeverlink.com/mcp`, sign in, and choose **Allow read access** once server sign-in is enabled. See [Google’s Gemini help](https://support.google.com/gemini/answer/17209137).

| Tool | Views |
| --- | --- |
| `character` | sources, overview, detail, status, talents, pvp, armory |
| `journal` | quests, chain, attunements, standing, reputation, next, news |
| `equipment` | upgrades, value |
| `economy` | wealth, income, price, history, listings, flips, craft, inventory |
| `activity` | farm, dungeon |
| `readiness` | raid, loadout |
| `combat` | encounters, group |
| `professions` | recipes |
| `character_card` | overview, raid |

English is the default for localized lookup names. Where a view supports it, pass `lang: "zh"` for available Chinese names. Live names come from the game and English translations may be unavailable in some addon catalogs. Older tool names still resolve, including `whoami` for `character` → `sources`. See the [capability reference](docs/CAPABILITIES.md) for field coverage and the [output contract](docs/PART-D.md) for timestamps, pagination and evidence.

## What it sees

<p align="center">
  <a href="docs/DATA.md"><img src="docs/assets/data-layer@2x.png" alt="What ForeverLink reads, and when: live in 1 to 3 seconds, when you open the bank, auction house or a vendor, after a boss pull, within 5 minutes of /reload, and from installed addon catalogs. Data flows from WoW Forever to your PC, then to ForeverLink Cloud, your own Worker or this PC, then ChatGPT or Claude through 9 read-only tools. Game memory, chat text and mail text are never collected." width="100%"></a>
</p>

The ForeverLink addon alone covers everything in the Live, Panel open and Boss pull columns. The other addons add history, catalogs and ledgers. Compatible versions of DungeonsForeverGear supply item levels, acquisition sources and BiS ranks. [How data syncs](docs/DATA.md) traces six examples end to end, [supported addons](docs/ADDONS.md) lists what each one unlocks, and the [capability reference](docs/CAPABILITIES.md) gives sources, latency and gaps per field.

Beyond gear, bags and quests, you can ask about:

- **What to sell.** Every craft that pays, compared at both auction houses and ranked by how well it sells, with materials, workbenches and cooldowns counted. Estimates are marked as estimates.
- **Prices during the day.** ForeverLink Cloud and your own Worker keep the prices of each full auction scan for seven days.
- **Auction gear by its real stats**, random suffixes included.
- **Your fights.** Damage, healing, casts and deaths from the game's built-in damage meter, for bosses and ordinary fights, and whether the last pull fixed what went wrong in the one before. Damage includes your pet's; damage taken is yours alone.
- **How your character grew.** Dated milestones, then against now, experience per hour, and where your gold came from.
- **Your whole life in numbers.** Everything in the game's Statistics tab: "How many times have I killed General Drakkisath?"
- **The rest of your character.** Full character sheet, buffs, both talent specs, spellbook, action bars, reputation, currencies and their caps, Legacy rewards, titles, saved gear sets, mounts, companion pets, toys, appearance counts, completed quests, flight points, and lockouts by boss.
- **Where things are.** Which bag and slot holds an item, and what each vendor you opened sells and costs.
- **Hunter pets.** Learned pet abilities, once you open Beast Training, and the pets in your stable.

At the right moment, such as after a wipe or a full auction scan, the addon suggests one question in chat. You can turn that off in the game's options.

Some of this needs a recent ForeverLink addon. When yours is too old, the answer says so. [What each version changed](docs/RELEASE-NOTES.md)

### Addons

| Addon | | Unlocks |
| --- | --- | --- |
| [ForeverLink](https://www.curseforge.com/wow/addons/foreverlink) | Required | Your live character, quests, bags, gear, professions, auctions and combat |
| [Questie](https://www.curseforge.com/wow/addons/questie) with its Forever QuestieDB module | Recommended | Quest chains, prerequisites and quest givers |
| [Auctionator](https://www.curseforge.com/wow/addons/auctionator) | Recommended | Saved prices, price history and live market captures |
| [Journalator](https://www.curseforge.com/wow/addons/journalator) | Recommended | Gold ledger for income and gold per hour |
| [Syndicator](https://www.curseforge.com/wow/addons/syndicator) | Recommended | Saved bags, bank, mail and cash |
| [BagBrother](https://www.curseforge.com/wow/addons/bagbrother) with [Bagnon](https://www.curseforge.com/wow/addons/bagnon) | Recommended | Saved equipment, bags and character discovery |
| [DungeonsForever suite](https://www.curseforge.com/wow/addons/dungeonsforever) | Optional | Forever item levels, recipes, factions, quest rewards and Hunter rotations |
| [Nova Instance Tracker](https://www.curseforge.com/wow/addons/nova-instance-tracker) | Optional | Instance visits and durations |
| [AtlasLootClassic Continued](https://www.curseforge.com/wow/addons/atlasloot-continued) | Optional | Raid loot and boss names (Forever flavor) |
| [Attune](https://www.curseforge.com/wow/addons/attune) | Optional | Saved attunement steps, from Classic data not verified for Forever |
| [RestedXP Guides](https://www.curseforge.com/wow/addons/restedxp-guide) | Optional | The guide step you are on |
| [Tamed](https://www.curseforge.com/wow/addons/tamed) | Optional | Hunter pet ability references |
| EnglishLinks | Optional | English item, quest and spell names |
| Leatrix Maps | Optional | English place names for Chinese clients |

[Supported addons](docs/ADDONS.md) lists exactly what each one feeds. The [addon guide](docs/ADDON-GUIDE.md) covers installing ForeverLink, its `/flk` commands, when data refreshes and troubleshooting.

### Without the addon: the Armory

Tell ChatGPT or Claude your character's name and surname, and ForeverLink reads that character's page on the official WoW Forever Armory at worldofwarcraft.blizzard.com: level, class, guild, equipped gear with enchants and item stats, talents, character stats, hit from gear and professions. On ForeverLink Cloud, the character you connect on the sign-in page stays linked and later questions reuse it. A name given in chat is read for that answer only and changes nothing. Add region `eu` for a European character.

The Armory lists a character from level 10, and only after it logs out. It has no bags, bank, quests, auctions, currencies or live state, so the addon stays the fuller source. Where the addon has sent a section, its data wins. Armory values carry `source: "armory"` and the Armory's `as_of`. ForeverLink reads the page only when you ask, at most once every 30 minutes per account.

On ForeverLink Cloud you can connect with the Armory alone. In ChatGPT, open [ForeverLink in the plugin directory](https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa) and choose **Connect**. When the sign-in page opens, choose **No addon? Use your Armory character**, type the name and surname, pick US or EU, check the character it found and allow read access. That account holds just this character and is deleted after 90 days without use. To add the addon later, install the desktop app, connect again, and approve on the computer where you play. The desktop app brings its own account, so link the Armory character there too.

## Developers and self-hosting

In the source, the desktop app is the `companion/` folder. Its setup window and Mac app are built from `installer/`.

Paste the [setup prompt](docs/SETUP_PROMPT.md) into Claude Code, Codex, or Gemini CLI to set up from source. On Windows, you can also double-click `Setup-ForeverLink.cmd`. For Claude Code, Codex, Cursor and other agents, `npx skills add hubeiqiao/foreverlink` installs the ForeverLink skill.

**ForeverLink Cloud from source**

```text
Follow https://github.com/hubeiqiao/foreverlink/blob/main/docs/SETUP_PROMPT.md to install ForeverLink from source and connect my WoW Forever character to ChatGPT using ForeverLink Cloud. Walk me through opening the ForeverLink plugin page https://chatgpt.com/plugins/plugin_asdk_app_6b19c25d84688191a7457cb7cdf257aa in ChatGPT and selecting Connect. Guide me through Approve on this computer and Allow and connect, then test the connection.
```

**Your own Cloudflare account**

```text
Follow https://github.com/hubeiqiao/foreverlink/blob/main/docs/SETUP_PROMPT.md to connect my WoW Forever character to ChatGPT on my own Cloudflare account. Clone the repo, find the game, install the addon and the desktop app from source, then get my approval to deploy my Worker and upload my data before setting up autostart. Walk me through adding the custom OAuth connector in ChatGPT, authorizing it and testing a tool call.
```

### Fallback: manual pairing codes

For a source install, you can also get a pairing code by running `python3 companion/companion.py --pair` after approving an account (use `python` on Windows if needed). A code can connect up to six apps in 30 minutes.

### Quick start

Clone the repository or download and extract its source archive. Open a terminal in the ForeverLink directory. For guided setup, paste [SETUP_PROMPT.md](docs/SETUP_PROMPT.md) into Claude Code, Codex or Gemini CLI opened in that directory.

1. Install Node.js 22.12+ and Python 3.10+. Run `npm ci` here. Python needs no packages for the basic path. See [ADDONS.md](docs/ADDONS.md) for optional data sources, CBOR support and LuaJIT.
2. Find the `_forever_` directory under your World of Warcraft installation. Install the addon from [CurseForge](https://www.curseforge.com/wow/addons/foreverlink) (Forever flavor) or [Wago](https://addons.wago.io/addons/foreverlink), or copy this repo’s `addon/ForeverLink` directory into `_forever_/Interface/AddOns` so that the new directory contains `ForeverLink.toc`. Restart the game if you added the addon while it was open. Enable the ForeverLink addon, log into the intended character, run `/reload` and wait for the loading screen to finish.
3. Keep the default local configuration or copy `examples/forever.config.example.json` to `forever.config.json` and set what you need. To point at a custom install, set `FOREVER_WOW_DIR` or `wow_dir` to the game root or its `_forever_` folder. Run the capture and health check below. Use `python` on Windows if that is the Python 3.10+ command there.
4. Add the server to your [MCP client](#local-client-setup). The client starts the companion and stdio server with a single command. Use `python3 companion/launch_agent.py --install` to keep capturing while your MCP client is closed. Run the installer with the same Python environment you want the companion to use. Run it without arguments to preview the launchd plist, Task Scheduler XML or systemd user unit. Use `--uninstall` to remove it.

```sh
python3 companion/companion.py --local --once
npm run health
```

Health checks the character snapshot, companion heartbeat, and latest owner capture. A valid snapshot and recent heartbeat pass with `game: closed` and `capture: stale` when the game is closed. Log in and run `/reload` to refresh the capture. Missing or unresolved snapshots, missing or stale heartbeats, and missing captures fail. Stale captures also fail while the game is running or its status is unknown. `npm run local` starts both processes in the foreground for manual stdio use. Stop it with Ctrl-C. MCP clients should launch Node directly so that the npm banner stays out of the protocol stream.

<details>
<summary><b>Autostart logs, settings and character discovery</b></summary>

Autostart uses the Python executable’s directory and standard OS command directories. On macOS it also includes `/opt/homebrew/bin` when present. Companion stderr goes to `~/Library/Logs/forever-mcp/companion.log` on macOS, `%LOCALAPPDATA%\forever-mcp\companion.log` on Windows, and `$XDG_STATE_HOME/forever-mcp/companion.log` on Linux (defaulting to `~/.local/state`).

The companion checks the standard macOS and Windows World of Warcraft install directories and common Linux Wine/Lutris prefixes. When the game is installed elsewhere, an explicit path takes priority. `FOREVER_WOW_DIR` wins over `wow_dir`. Relative paths in the private config resolve beside that file. In client configs, use an absolute Node path and set `python` to the absolute Python executable if the client cannot find it.

The companion selects one account and character when it starts. It ranks the latest player save from the ForeverLink addon, per-character save timestamps and available bag data. If it cannot decide, set `account` to the account directory basename under `WTF/Account`, and set `character.name` and `character.realm` to the in-game values. To switch characters, save the desired character and restart the companion, or change the explicit settings and restart. The game region comes from the client API when available. You can set `region` explicitly if it is missing or incorrect. To maintain separate character histories, use separate state directories.

</details>

### Local client setup

Substitute absolute paths for both arguments below. In Windows JSON, use paths such as `C:/Games/ForeverLink/server/local-mcp.mjs` or escape each backslash.

**Claude Desktop**, **Gemini CLI** and **Cursor** use the following entry under `mcpServers`. Merge it into the existing config.

```json
{
  "mcpServers": {
    "forever": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/forever/server/local-mcp.mjs"]
    }
  }
}
```

- Claude Desktop uses `claude_desktop_config.json`, available via Settings → Developer → Edit Config. Restart Claude Desktop after saving. [Claude Desktop configuration](https://modelcontextprotocol.io/quickstart/user)
- Gemini CLI uses `~/.gemini/settings.json` or a workspace’s `.gemini/settings.json`. Run `/mcp list` in the CLI to check the connection. [Gemini CLI MCP docs](https://geminicli.com/docs/tools/mcp-server/)
- Cursor uses `~/.cursor/mcp.json` or `.cursor/mcp.json` for the current project. [Cursor MCP setup](https://cursor.com/docs/mcp)

**Claude Code**

```sh
claude mcp add --transport stdio --scope user forever -- "/absolute/path/to/node" "/absolute/path/to/forever/server/local-mcp.mjs"
```

Check with `claude mcp list` or `/mcp` in a session. [Claude Code MCP docs](https://code.claude.com/docs/en/mcp)

**Codex** uses `~/.codex/config.toml`.

```toml
[mcp_servers.forever]
command = "/absolute/path/to/node"
args = ["/absolute/path/to/forever/server/local-mcp.mjs"]
```

Alternatively, run `codex mcp add forever -- "/absolute/path/to/node" "/absolute/path/to/forever/server/local-mcp.mjs"`. Then check `codex mcp list`. [Codex MCP docs](https://developers.openai.com/codex/mcp)

In any client, ask it to call `character` with `view: "sources"` and report the sources it found. If you installed autostart, the stdio server can read its state without launching a second companion. Add `--no-companion` to the server arguments to do this explicitly.

### Other MCP apps

- **Gemini web** — Go to **gemini.google.com → Settings → Connected Apps → Custom apps → Add a custom app** and paste `https://mcp.wowforeverlink.com/mcp`. Custom apps require a personal Google Account and are available in the US for ages 18 and up.
- **Google Antigravity** — Go to **Plugins → Installed → MCP Servers → Add MCP Server (+) → + Custom**, paste `https://mcp.wowforeverlink.com/mcp` and choose **Continue → Add → Authenticate**. After you approve in the browser, copy the code it shows, paste it into **Enter authorization code** and choose **Submit**. See [Google’s Antigravity MCP help](https://antigravity.google/docs/mcp).
- **Grok (paid plans)** — Go to `grok.com/connectors`, choose **New Connector → Custom**, and paste `https://mcp.wowforeverlink.com/mcp`.
- **Perplexity (Pro)** — Go to **Settings → Connectors → + Custom connector → Remote** and paste `https://mcp.wowforeverlink.com/mcp`.
- **Le Chat** — Go to **Connectors → + Add Connector → Custom MCP Connector** and paste `https://mcp.wowforeverlink.com/mcp`.

Desktop apps that support remote MCP with browser sign-in can use the same Cloud URL. The consent page accepts their own callback scheme or a loopback (`127.0.0.1`) callback. Setup steps for these apps are in the [Chinese README](README.zh-CN.md#国服与国内-ai-应用). If an app reports an unsupported callback, [open an issue](https://github.com/hubeiqiao/foreverlink/issues) with its name and version.

### Self-hosted Cloudflare setup

1. In the Cloudflare dashboard under **Workers & Pages**, enable a `workers.dev` subdomain if your account needs one.
2. Run `npm ci` if you have yet to install dependencies. Then run `npm run deploy -- --self-host` (which runs `node server/deploy.mjs`) and sign in to Cloudflare in your browser if prompted. The command creates the local Wrangler config, provisions OAuth KV, deploys the Worker and writes its URL and keys to your ignored configuration. If you have multiple accounts, choose one with `npm run deploy -- --self-host --account-id <id>` or `CLOUDFLARE_ACCOUNT_ID`.
3. On a paid ChatGPT plan, open **Plugins** → **Add** → **Add custom MCP server** and enter the printed `/mcp` URL. [Set up ForeverLink in ChatGPT](docs/CHATGPT.md) ([简体中文](docs/CHATGPT.zh-CN.md)) walks through every field. Your account or workspace must allow custom MCP connections. Select OAuth with dynamic client registration. Confirm the Worker hostname and enter `owner_token` from your private `forever.config.json` on its consent page. Send the first snapshot with `python3 companion/companion.py --once`, keep uploading at sign-in with `python3 companion/launch_agent.py --install`, and ask ChatGPT for `character` → `sources`. [ChatGPT custom MCP setup](https://developers.openai.com/api/docs/guides/custom-mcp-server)

The default OAuth callback is `https://chatgpt.com/connector_platform_oauth_redirect`. If ChatGPT displays a different callback, set `CHATGPT_REDIRECT_URI` to that exact URL in `wrangler.toml` and rerun deploy. The Worker checks the exact callback at both registration and consent, requires PKCE S256 and checks the origin of the consent POST. Its read scope is separate from the upload key. A manually configured `READ_TOKEN` secret can support compatible private bearer clients. [ChatGPT OAuth and callbacks](https://developers.openai.com/plugins/build/auth)

The default Worker name is `foreverlink`. To choose another name for a new Worker, run `npm run deploy -- --self-host --name <worker-name>`. For a custom domain, copy `examples/wrangler.example.toml` to the checkout root as `wrangler.toml`. Set `main = "server/oauth.mjs"`, the Worker name, route, matching HTTPS `OAUTH_ORIGIN`, and a stable `OAUTH_OWNER_ID`, then run `npm run deploy -- --self-host`.

## Forever vs Classic data

Installed addons can contain Classic Era raid chains, loot tables, and quest definitions. Results with `origin: "classic-addon-data"` and `forever_verified: false` are references to those inputs. A saved Attune percentage for an unverified raid is shown as `addon_percent` and does not establish your Forever progress. Dungeon keys can be corroborated by the installed Forever quest or item catalog.

[Quests that are not open in Forever](data/forever_quests.json) are never suggested, even when a quest database lists them; the player's own quest log and quest givers always win over that list. `node tools/check_forever_quests.mjs` compares it with Questie's list for Forever.

The [Forever content registry](data/forever_content.json) tracks sources, verification dates, and known access requirements. Raid readiness uses the published December 9 lineup of Barrow Deeps, Hyjal Summit, and Onyxia’s Lair. Barrow Deeps and Hyjal Summit need no entrance attunement. The Barrow Deeps section shows your observed standing with The Watchers. Onyxia’s Lair requires the Drakefire Amulet in your bags, and readiness reports whether you own it. [Blizzard launch guide](https://news.blizzard.com/en-us/article/24320506/world-of-warcraft-forever-raids-go-live-december-9) · [Launch attunement interview](https://www.wowhead.com/forever/news/no-raid-attunements-for-launch-raids-but-why-tho-interview-on-wow-forever-382964)

<details>
<summary><b>Official news feed</b></summary>

Ask for `journal` → `news` to see linked changes relevant to your character. Pass `since` as `YYYY-MM-DD` to change the default seven-day window. Gear upgrades, loadout, raid readiness, and character sources include up to three recent relevant posts. The companion and the Worker use public Blizzard forum JSON and cache short excerpts for up to 60 days. A missing feed can leave only the dated seed or no matching changes.

The local news refresh runs while the companion is active and Node is available. Set `official_news: false` in your private config for offline capture, or set `news_node` to your Node 22 executable if autostart cannot find it. Existing Workers can enable refresh by copying the `[triggers]` section from [examples/wrangler.example.toml](examples/wrangler.example.toml) into their Wrangler config on their next deploy. To review possible registry updates from a local cache, run `node tools/suggest_content_updates.mjs`. Pass the cache path if you use a custom state directory. The script prints suggestions for human review.

</details>

## Privacy and limits

- The companion selects one character’s records locally. Other characters’ personal captures and unrelated combat events are filtered. Raw game logs, raw SavedVariables, player GUIDs and macro bodies stay on the computer. Public AH observations and de-identified Auctionator posting summaries can be account-wide. Trade partners and mailbox senders are excluded from the exported ledger. The mailbox read never keeps letter text, subjects or other players' names. For boss encounters in a party or raid outside China, ForeverLink keeps the names and combat numbers of members of your own group, in your account only, for 14 days. They are never public and never include players outside your group.
- In local mode, game files and captures stay on your computer. The optional news requests use public Blizzard forum URLs and send no player data. The stdio client receives tool results, and it may send those results to the model provider you configured.
- Hosted data is stored on ForeverLink Cloud (Cloudflare). Established companion-backed accounts expire after 90 days without an upload. For established Armory-only accounts, successful tool calls extend the 90-day retention window. See [Support](https://mcp.wowforeverlink.com/support) for the account deletion steps. [Privacy](https://mcp.wowforeverlink.com/privacy) · [Terms](https://mcp.wowforeverlink.com/terms)
- In Cloudflare mode, the companion uploads normalized snapshots, live observations, bounded history and parsed addon lookup data to your Worker. Its OAuth endpoints are public, and character tools require authenticated read access. To disconnect, remove the ChatGPT connection and stop the companion. Delete the Worker’s storage and OAuth KV if you want to erase the remote data.
- Once a day a Worker (self-hosted or ForeverLink Cloud) downloads TradeSkillMaster's public US and EU region price files. The download sends no player data.
- When you link an Armory character, the server requests that one character's public Armory page from worldofwarcraft.blizzard.com and keeps the link and a compact summary with your other data. It never lists or searches other characters.
- SavedVariables flush on `/reload`, logout or game exit. The companion checks for saved changes every five minutes. Live updates from the ForeverLink addon typically arrive within seconds, including captures after loading screens. ForeverLink Cloud requests fresh live data when your assistant asks. If the live connection is unavailable, it uses the last upload while the companion sends changed data at the interval set by the service. An addon event, open profession window, full auction scan or logged encounter may be needed before a field becomes available. Stats and collections depend on the game API.
- Listing prices are observations, sale proceeds come from attributable outcomes, and a partial capture may leave fields unknown. Loadout rotation guidance currently covers Hunters. The addon and companion read game data and do not issue gameplay actions.

## Blizzard policies

World of Warcraft is a trademark of Blizzard Entertainment, Inc.

- The ForeverLink addon uses the game’s addon API. It is free, its source is readable, and it has no ads or donation requests, as the [UI Add-On Development Policy](https://us.forums.blizzard.com/en/wow/t/ui-add-on-development-policy/24534) requires. It writes records to the client’s local log with `C_Log`. The `whisper` sink, which would send chat traffic to the server, stays off unless you enable it.
- The desktop app reads WoW logs, addon SavedVariables and installed addon data catalogs. It updates the addon's `Helper.lua` installation marker. It never reads game memory, injects code, sends keystrokes, moves your character, trades or posts auctions.
- Price answers can include your in-game scan results and TradeSkillMaster regional reference prices. When you open the auction house, the ForeverLink addon requests your own listings once. It never searches the market.

Blizzard’s [End User License Agreement](https://www.blizzard.com/en-us/legal/08b946df-660a-40e4-a072-1fbde65173b1/blizzard-end-user-license-agreement) restricts unauthorized software that reads or collects platform data. Review the rules of the service you play on before using ForeverLink. Blizzard can change or remove the addon APIs this project relies on.

Blizzard has not expressly approved companion apps that read game files. Its [Termination of Service Agreement](https://www.blizzard.com/en-gb/legal/b8a1574a-8137-44ad-acf0-11c92e90b26f/null) prohibits third-party software that “intercepts, "mines", or otherwise collects information from or through any Games.” We read that clause as aimed at tools that read memory or network traffic, and ForeverLink reads neither. It does not name log readers, and Blizzard decides how it applies. Use ForeverLink at your own risk. If Blizzard asks tools like this to stop, the project will comply.

The operator in China published a [notice on December 23, 2026](https://ds.163.com/feed/6b2b7f2587dbcb2cef22f10a/) about accounts it suspended for running third-party apps that transmit or store data during play, and for uploading logs with other players’ data. It named no app. ForeverLink transmits game data and has no authorization from the operator. For characters in the China region it stores no other players’ combat data.

## FAQ

**Doesn't ChatGPT already read my Armory?** ForeverLink reads it too: give it your character's name and surname and it pulls gear, enchants, random suffixes, talents, stats, hit from gear and professions from the official Armory. The Armory only updates after you log out and stops at what you wear. The addon adds bags, bank, quests, auction prices, currencies and live updates while you play. [Details](#without-the-addon-the-armory)

**My AI says it isn't connected, or asks me to `/reload` for prices.** It may be reading old saved files instead of ForeverLink. Those change only on `/reload`, logout or exit. In your AI app, open ForeverLink and choose **Connect** or **Authenticate**, then **Approve on this computer**. If the app refuses ForeverLink, [open an issue](https://github.com/hubeiqiao/foreverlink/issues) with its name.

**Windows warns about the installer. Why?** `ForeverLinkSetup.exe` is not digitally signed, so SmartScreen or an antivirus can flag it. Download it only from wowforeverlink.com or this repository. You can [check the file](docs/WINDOWS.md#verify-the-download-optional), read [what to do if Windows blocked it](docs/WINDOWS.md#if-windows-blocks-the-installer), or start with [the Armory, with nothing to install](#without-the-addon-the-armory).

**Can I use this with no other addons?** Yes. The ForeverLink addon provides live character data and a small saved fallback. Additional addons unlock richer quest, inventory, economy and preparation views. [Supported addons](docs/ADDONS.md)

**Why is my latest action missing?** Type `/flk guide` to reopen the setup guide. Run `/flk` in game to check addon status, then `/flk sync` to resend the current state. `/flk probe` tests the log channel. For saved sources, run `/reload` and wait for the next snapshot refresh. Check the timestamps in `character` → `sources`.

**I play on a PC and a Mac. Can my AI read both?** Yes. Connect your AI app on one, then add the other once with a link from your AI. It then reads whichever computer the game is running on. [How to add a computer](docs/WINDOWS.md#play-on-two-computers)

**Can I keep my existing private Worker?** Yes. Follow the [migration notes](docs/MIGRATION.md) to carry over the same storage, credentials and character selection.

**Can I add raid dates or a gold target?** Copy `examples/goals.example.json` to `goals.json` beside your private config and edit it locally. Add dates such as `"2027-01-10"` to `raid_dates`, or use an entry like `{"date":"2027-01-10","instance":"Barrow Deeps"}` to name the raid. Set `gold_target_copper` in copper. The next snapshot includes the supported raid dates and gold target.

<details>
<summary><b>Developer troubleshooting</b></summary>

**The companion is stuck on macOS or Linux.** Run `kill -USR1 <companion-pid>` to append Python stacks for all threads to `companion-stacks.log` beside `companion.log`.

**Wrangler warns about missing OAuth scopes.** Run `npx wrangler whoami --json` and check `loggedIn`. A warning can appear while you are still signed in. If `loggedIn` is false, or deployment fails because it needs a scope you have not granted, run `npx wrangler login` and approve the requested Cloudflare permissions before retrying.

**The first upload returns HTTP 500.** `python3 companion/companion.py --once` retries network failures and HTTP 5xx responses up to twice, after 1 and 2 seconds. If the retries fail, use the final HTTP status and the Worker’s logs in the Cloudflare dashboard to diagnose the failure. For a 401, check that the configured Worker origin and local write key match the deployment.

**Remove a test Worker and its ChatGPT connector.**

1. Stop the test companion. If you installed its autostart job, use `python3 companion/launch_agent.py --uninstall` from that checkout.
2. In ChatGPT, open Settings → Plugins or Apps, select the test connector, and choose Disconnect. Remove or uninstall its custom app entry if it is still listed. For a managed workspace app, an admin can remove it from the workspace’s plugin settings. [ChatGPT connection settings](https://help.openai.com/en/articles/20001494-connecting-and-managing-app-accounts-in-chatgpt)
3. Confirm the Worker name in the test checkout’s `wrangler.toml`. Run `npx wrangler delete --config wrangler.toml --dry-run` to preview, then remove `--dry-run` when you are ready to delete that Worker and its Durable Object data. In the Cloudflare dashboard, check Workers KV for the test OAuth namespace and delete it if it remains and is dedicated to this Worker. [Wrangler Worker deletion](https://developers.cloudflare.com/workers/wrangler/commands/workers/#delete)

</details>

## Price data

Prices come from your own auction scans and Auctionator data. On a Worker or ForeverLink Cloud, price, price history, profession and crafting answers can also show an optional region reference price from [TradeSkillMaster](https://tradeskillmaster.com) public data, beside your own price and never in place of it. Pricing data from TradeSkillMaster. ForeverLink is not affiliated with or endorsed by TradeSkillMaster.

## Support the project

ForeverLink is free and open source, and we pay the basic running costs of ForeverLink Cloud. You can [donate](https://wowforeverlink.com/donate) to help with them, or [host it yourself](#developers-and-self-hosting) on Cloudflare. Donating unlocks nothing: every feature is free for everyone.

## Credits

ForeverLink reads data from addons maintained by their own authors, including Questie and QuestieDB, Auctionator, Journalator, Syndicator, BagBrother, Attune, Nova Instance Tracker, AtlasLootClassic and the DungeonsForever suite. This repository never redistributes their files. The `C_Log` lane follows the approach shipped by Witchcraft.

WoW icons © Blizzard Entertainment, via Wowhead. Brand marks via Simple Icons; trademarks belong to their owners.

[MIT license](LICENSE) · [Code signing policy](docs/CODE-SIGNING.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)
