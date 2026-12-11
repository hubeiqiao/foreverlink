---
name: foreverlink
description: Answer questions about the user's own WoW Forever (魔兽世界：无限) character with the ForeverLink MCP tools, and set ForeverLink up when it is missing. Use when the user asks about their WoW Forever character's gear, enchants, hit, talents, bags, bank, gold, auctions, crafting, quests, attunements, reputation, raid readiness or farming, or asks to install or connect ForeverLink.
---

# ForeverLink

ForeverLink gives an assistant read-only access to one WoW Forever character: a game addon records it, a companion serves it as MCP tools, and the official Armory fills in when the addon has not. Project: https://github.com/hubeiqiao/foreverlink

## 1. Find the tools

Look for ForeverLink's MCP tools (`character`, `journal`, `equipment`, `economy`, `activity`, `readiness`, `combat`, `professions`; the server is usually named `forever` or `foreverlink`). If they exist, start every session with `character` and `view: "sources"`: it shows which sources are connected and how fresh each one is.

If there are no ForeverLink tools, go to section 4.

## 2. Pick the view

| Question | Tool and view |
| --- | --- |
| Who am I, what does the server know | `character` → `sources`, `overview`, `detail` (`section: "bags"`, `"bank"`, `"stats"`, `"equipment"`) |
| Talents, PvP | `character` → `talents`, `pvp` |
| Official Armory copy of the character | `character` → `armory` |
| Quests, chains, attunements, reputation, what next | `journal` → `quests`, `chain`, `attunements`, `standing`, `reputation`, `next`, `news` |
| Gear upgrades, upgrades per gold | `equipment` → `upgrades`, `value` |
| Gold, currencies, income, prices, own listings, flips, crafting | `economy` → `wealth`, `income`, `price`, `history`, `listings`, `flips`, `craft` |
| Farming and dungeon runs | `activity` → `farm`, `dungeon` |
| Raid readiness, action bars and macros | `readiness` → `raid`, `loadout` |
| Completed encounters; one boss fight by group member | `combat` → `encounters`, `group` (`anonymous: true` for sharing) |
| Profession ranks and recipes | `professions` → `recipes` |

Pass `lang: "zh"` for Chinese item and place names where a view supports it.

## 3. Read the answers correctly

- Every value carries a source and an `as_of` time. Say how old the data is when it matters, and prefer the newest source.
- `source: "armory"` comes from the official Armory. It updates only after the character logs out and has no bags, bank, quests, auctions, currencies or live state. Addon data wins where both exist.
- WoW Forever is not Classic Era. Content, drops and attunements can differ. Trust views marked for Forever over general Classic knowledge, and say so when an answer relies on Classic data.
- Forever has no realms. Never mention one.
- Hit: `readiness` → `raid` gives `totalPercent` (talents + hit rating + gear "+X% hit" effects). Against raid bosses, also apply the weapon-skill penalty.
- The tools are read-only. ForeverLink never plays, posts auctions or trades, and it filters out other players. Do not offer to automate the game.

## 4. Set ForeverLink up

Ask which assistant the user wants to use, then follow https://github.com/hubeiqiao/foreverlink/blob/main/docs/SETUP_PROMPT.md:

- **Claude Code, Codex, Gemini CLI, Cursor or Claude Desktop:** local stdio. Clone the repo into a permanent folder, install the addon into `_forever_/Interface/AddOns`, run the companion once, then register `server/local-mcp.mjs` with the client (for Claude Code: `claude mcp add --transport stdio --scope user forever -- <node> <repo>/server/local-mcp.mjs`).
- **ChatGPT or Claude on the web:** ForeverLink Cloud at `https://mcp.wowforeverlink.com/mcp` as a custom OAuth connector. Without the addon, the user can choose "No addon? Use your Armory character" on its sign-in page and enter the character's name and surname.

The user enters pairing codes, tokens and passwords themselves. Never type them, ask for them in chat or print them.
