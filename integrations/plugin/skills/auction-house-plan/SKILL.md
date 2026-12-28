---
name: auction-house-plan
description: Plan what the player should craft, list, relist or hold on the WoW Forever auction house with ForeverLink data, from their own professions, stock and past sales. Use when the player asks how to make gold, what to craft or sell, how many, how their auctions are doing, or what price to post at, for example 做什么卖最赚, 我该卖什么, 专业赚钱. For buying and reselling, use auction-flips. Also the default for a general 怎么赚钱. Not for a plain price or stock lookup, or for making consumables for the player's own use, which is character-upgrade.
---

# Auction house plan

## Check the connection

No separate status call is needed. The first result says how fresh the data is, in `feed.status` or in `notLive`. When neither is there, go by the capture times.

- No ForeverLink tool can be called, or it asks to connect or sign in: nothing is broken, the player has not connected yet. Follow “Not connected yet” in the getting-started skill, with this question as the one to answer afterwards.
- `live`, `game_closed`, `addon_silent` or `capture_stale`: continue, and say how old the data is.
- `companion_offline`: the data is from the last upload. Tell the player to start the ForeverLink helper on the computer where they play. If they reinstalled ForeverLink or moved to another computer, tell them to reconnect ForeverLink in this AI app. Then answer from what was saved, labelled as old.
- `no_live_data`: auction data needs the ForeverLink addon and helper. Say so and stop.

When a result says that a value needs another addon, name that addon and say it must be installed. Never guess the value and never show an unknown as 0.

## Gather before asking

Do not ask the player what they own or which professions they have. Read it:

1. Read `economy` with `view: "craft"` and no filters. Use only the funded rows of `sellRecommendations.capitalPlan` for purchases. Respect its order, whole crafts, stock, shared costs and reservations. A short or empty list is fine.
2. Check `journal` with `view: "news"` for official changes. If web search is available, check WoW Forever community sources for the product. Search by public item name only. Never send player data. Explain a conflict and hold that purchase until the player can verify it.
3. Use `economy` with `view: "listings"` to check existing stock and pending sales. For an exact recipe question use `focus: "cost"` with the same quantity. Keep that quote separate from the funded plan.

## Answer

Check the lowest price before buying. State the loss if nothing sells.

Lead with what to make first, whole crafts, output, house and price each. Give cash needed, deposit, materials taken from stock, profit range if sold, estimated days and the stopping reason. Follow `capitalPlan.next` and the supplied player steps. If stock covers demand, explain what to sell or reprice first. If gold limits the plan, collect proceeds or sell stock first. Compare flips only with unreserved gold.

Explain evidence briefly. `own_sales` may be estimated from mail alone. A last sighting cannot date a post. `market_drops` and public removals include cancellations. `region_reference` is weak. A confirmed `vendor_sale` pays immediately. With `none`, the rate is unknown. Never invent a trial size or fill a quota. Convert copper to gold, silver and copper. Name the sources, observation times and missing facts.

## Rules

- Only the player's own character and account. Never identify buyers, sellers or other players.
- Never promise a sale or a profit.
- Never cite or link a site that sells gold, boosting or accounts.
- WoW Forever has no realms or servers. Never ask for a realm, server or PvP type.
- Never suggest automation, bots, auction scanners that post for the player, auto-trading, memory reading or third-party tools that break the game's rules. Every action is done by the player in game. Never call WoW Forever a private server.
- Answer in the player's language. In Chinese, the game is 魔兽世界：无限. Never show raw field names, item IDs, null or codes.
