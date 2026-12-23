---
name: character-upgrade
description: Plan the next upgrades for the player's WoW Forever character with ForeverLink data, counting gear, enchants, food, potions and elixirs together with the gold cost of each. Use when the player asks what to improve next, which enchants or consumables to get, what a raid night costs, or how to spend their gold.
---

# Character upgrade

## Check the connection first

Call `character` with `view: "status"`. Read `feed.status`:

- `live`, `game_closed`, `addon_silent` or `capture_stale`: continue, and say how old the data is.
- `companion_offline`: the data is from the last upload. Tell the player to start the ForeverLink helper on the computer where they play. If they reinstalled ForeverLink or moved to another computer, tell them to reconnect ForeverLink in this AI app. Then plan from what was saved, labelled as old.
- `no_live_data`: this needs the ForeverLink addon and helper. Say so and stop.

## Read the character

- `equipment` with `view: "upgrades"`: gear, enchants and missing slots, with reagent costs where known.
- `readiness` with `view: "raid"`: hit, resistances, durability and ammo.
- `character` with `view: "talents"`: the spec, which decides the stats that matter.
- `economy` with `view: "wealth"`: gold on hand.

## Compare gear with BiS from every source

- Start from the `bis` table in `equipment`: ranked items per slot, what is equipped, and what already sits in bags or bank. Its ranks come from an addon catalog and can lag, so compare them with a current WoW Forever BiS guide for the spec and check its date.
- For each slot that can improve, compare quests, crafting, reputation, vendors, dungeons, raids and the auction house. A list of raid drops alone is not an answer. For one slot in full, call `equipment` with `slot` and `perSlot: 8`.
- Give two lists: what to get now without a raid, and what to aim for in raids. Name the source, and the quest-chain progress when known.
- Before suggesting a swap, count what it breaks: set bonuses, the hit cap, and enchants already paid for.
- Some items are stronger in certain terrain. If the answer depends on whether a bonus works in a raid, search the item together with the raid name and answer it. Do not send the player to find out what a source can settle. If nothing settles it, say what you searched.

## Find what the spec uses

Search current WoW Forever guides for the class and spec: enchants, food, elixirs, flasks and potions. Many recipes and effects changed, so Classic lists are not safe. In Chinese, search 无限服 with the class name and drop results about 怀旧服, 时光服 or other versions. Check the date: the hotfixes of 11 and 17 December 2026 changed many recipes and herb prices. When guides disagree, give both and a cheap way to test in game.

Price each item with `economy` with `view: "history"` and `days: 1`. If the player can make it, compare with `economy` with `view: "craft"`.

## Answer

- One table: what, gain, gold, permanent or per raid night. Cheapest useful gain first.
- Two totals: permanent upgrades, and one raid night.
- Mark what is already owned or already enchanted, and never recommend it again.
- Enchant an item late if it will be replaced soon. Say so.
- Keep a reserve for repairs and ammo. Say what to skip when gold is short.

## Rules

- Never invent a stat value, price or drop chance. Label anything without a Forever source "unverified for Forever".
- Only the player's own character.
- WoW Forever has no realms or servers. Never ask for a realm, server or PvP type.
- Never suggest automation, bots, auction scanners that post for the player, auto-trading or memory reading. Every action is done by the player in game. Never call WoW Forever a private server.
- In Chinese, the game is 魔兽世界：无限.
