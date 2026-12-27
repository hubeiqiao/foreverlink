---
name: character-upgrade
description: Plan the next upgrades for the player's WoW Forever character with ForeverLink data, starting from what they already own, then gear from every source, enchants, food, potions and elixirs, with the gold cost of each. Use when the player asks what to improve next, whether their gear is BiS, which enchants or consumables to get, what a raid night costs, or how to spend their gold, for example 先提升什么, 配装, 毕业装, 附魔合剂要花多少金. Includes whether to craft or buy consumables for own use. For what to bring or fix before a specific raid, use raid-readiness. Not for a single item lookup such as where it drops.
---

# Character upgrade

## Check the connection

No separate status call is needed. The first result says how fresh the data is, in `feed.status` or in `notLive`. When neither is there, go by the capture times.

- No ForeverLink tool can be called, or it asks to connect or sign in: nothing is broken, the player has not connected yet. Follow “Not connected yet” in the getting-started skill, with this question as the one to answer afterwards.
- `live`, `game_closed`, `addon_silent` or `capture_stale`: continue, and say how old the data is.
- `companion_offline`: the data is from the last upload. Tell the player to start the ForeverLink helper on the computer where they play. If they reinstalled ForeverLink or moved to another computer, tell them to reconnect ForeverLink in this AI app. Then answer from what was saved, labelled as old.
- `no_live_data`: a character linked from the official Armory still has gear, talents and stats, so compare those with a guide. Bags, bank, gold and prices need the ForeverLink addon and helper. Say so.

When a result says that a value needs another addon, name that addon and say it must be installed. Never guess the value and never show an unknown as 0.

## Read what the player has

1. `equipment` with `view: "upgrades"`: equipped gear, enchants, `activeSets`, `ownedFixes` and the `bis` table.
2. `character` with `view: "talents"`: the spec, which decides the stats that matter.
3. `character` with `view: "detail"` and `section` `bags`, `bank` and `mail`. Follow `nextOffset` to the last page. List the gear, trinkets, ammo, food, elixirs and potions they own.
4. `journal` with `view: "quests"`: quests close to done that reward gear.
5. `readiness` with `view: "raid"`: hit, resistances and durability.
6. `economy` with `view: "wealth"` and `focus: "cash"`: gold on hand.

## Look for free upgrades first

- `ownedFixes`: better ammo they already own, and worn items with no combat use. A riding item may have been put on for travel, so say "for fights, swap it".
- Anything else in bags, bank or mail that beats what is worn. The list above does not cover everything.
- Upgrades with `fromQuest`: a quest in the log that rewards gear. Say what is missing and where it comes from.

## Compare gear with BiS from every source

- Ranks in `bis` come from an addon catalog and can lag. Compare them with a current WoW Forever BiS guide for the spec, and check its date.
- For each slot that can improve, compare quests, crafting, reputation, vendors, dungeons, raids and the auction house. A list of raid drops alone is not an answer. For a slot you plan to change, call `equipment` with `slot` and `perSlot: 8`.
- Item level is not a gain. Compare stats, and count what a swap breaks: a set bonus (`breaksSet`), the hit cap, and enchants already paid for. Name every one of these losses next to the gain.
- Do not suggest an expensive purchase for a slot that a quest or a close drop will fill.
- Some items are stronger in certain terrain. If the answer depends on whether a bonus works in a raid, search the item together with the raid name.

## Find enchants and consumables

Search current WoW Forever guides for the class and spec: enchants, food, elixirs, flasks and potions. Search one language per query: the player's language, then English. In Chinese use 无限服 and drop results about 怀旧服, 时光服 or other versions. Many recipes and effects changed, so Classic lists are not safe, and guides older than the latest hotfix may be wrong. If a page refuses to open or returns only its header, use another source. Settle what a source can settle instead of asking the player to test it. When nothing settles it, say what you searched. When guides disagree, give both.

Cover every slot that can take an enchant, head and legs included, and ammo they could buy or make. `equipment` with `slot` lists more options than the overview: call it for gloves, two-handed weapons and any slot that looks empty.

Take out everything the player owns, then price only the rest with `economy` with `view: "history"` and `days: 1`. Several enchants can give the same effect: use the cheapest. If the player can make the item, compare with `economy` with `view: "craft"`. Name materials that bind on pickup and cannot be bought, and where to get them.

## Answer

- First, two sentences: what to do now, what it costs, and how much gold is left.
- **Free now**: swaps from bags and bank, and the quest that is almost done.
- **Worth buying**: one table with what, gain over what they have now, gold, and permanent or per raid night. Best gain for the gold first.
- Two totals: permanent, and one raid night. State what a raid night assumes, 3 hours unless the player says otherwise. Count only what they must buy, then add the cost once their stock runs out.
- The plan must fit the gold on hand, with a reserve for repairs and ammo. Say what to skip first when gold is short.
- **Next gear**: what to get without a raid, then what to aim for in raids, with the source of each.
- Warn about swaps that look better but are not. Say when an enchant should wait because the item will be replaced soon.
- End with the sources and their dates.

## Rules

- Never recommend something the player already owns, wears or has applied.
- Never invent a stat value, price or drop chance. Label anything without a Forever source "unverified for Forever", and mark your own estimates as estimates.
- Only the player's own character.
- Never cite or link a site that sells gold, boosting or accounts.
- WoW Forever has no realms or servers. Never ask for a realm, server or PvP type.
- Never suggest automation, bots, auction scanners that post for the player, auto-trading, memory reading or third-party tools that break the game's rules. Every action is done by the player in game. Never call WoW Forever a private server.
- Answer in the player's language. In Chinese, the game is 魔兽世界：无限. Never show raw field names, item IDs, null or codes.
