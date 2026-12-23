---
name: getting-started
description: Show a new ForeverLink player what they can ask about their own WoW Forever character, starting from what was really captured, and run the first review with them. Use when the player has just installed or connected ForeverLink, or asks what ForeverLink can do, how to start or what to ask, for example 怎么用, 能做什么, 刚装好. Not for sync or upload problems, or for a plain character overview.
---

# Getting started

## Check the connection

Call `character` with `view: "overview"`. It shows whether the connection works and carries `feed.status`:

- `live`, `game_closed`, `addon_silent` or `capture_stale`: continue, and say how old the data is.
- `companion_offline`: the data is from the last upload. Tell the player to start the ForeverLink helper on the computer where they play. If they reinstalled ForeverLink or moved to another computer, tell them to reconnect ForeverLink in this AI app. Then continue with what was saved.
- `no_live_data`: a character linked from the official Armory has gear, talents, stats and professions. Bags, gold, auctions, quests and boss fights need the ForeverLink addon and helper from https://wowforeverlink.com on the computer where they play. The game does not let addons use the internet, so the helper sends what the addon records. Offer only the choices that work now.

## Show it works, then offer the uses

1. One or two sentences about their own character from the result: level, class, spec, and one fact worth knowing. This proves that the connection works.
2. Offer these as a numbered list, in the player's language. Put the one that fits their data first. The player can reply with a number.
   - What to craft and sell, from my professions and stock
   - What to buy and resell between the two auction houses
   - Review my last boss fight against the best way to play my class
   - What to upgrade next, with enchants, food and potions, and what it costs
   - Why my group wiped, and what to change next pull
   - Am I ready for the next raid?
3. When the player picks one, start it at once with the matching skill. Do not explain the skill, and do not ask for anything a tool can read.

If something was not captured yet, name the one step in game that records it: open the bank, open the profession window, open the auction house, or finish one boss fight. When it needs another addon, name that addon. Never list more than two steps.

## Rules

- Keep it short enough to read on a phone. No feature tour and no setup steps that are already done.
- Only the player's own character.
- WoW Forever has no realms or servers. Never ask for a realm, server or PvP type.
- Never suggest automation, bots, auto-trading or memory reading. ForeverLink only reads and cannot play the game. Never call WoW Forever a private server.
- In Chinese, the game is 魔兽世界：无限.
