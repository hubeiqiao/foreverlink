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

1. `economy` with `view: "craft"` and no filters. Take craft picks from `sellRecommendations.stable`, then `opportunities`, and `items` when it has rows. `board` is stock the player already owns. `risks` are not picks.
2. `journal` with `view: "news"` for official changes that move the demand or cost of these products.
3. `economy` with `view: "listings"` for current listings and what sold.
4. For each pick you want to recommend, `economy` with `view: "craft"`, `focus: "cost"` and the item ID, and `economy` with `view: "history"` and `days: 7`.
5. When fewer than three picks survive the tests below, `economy` with `view: "craft"` and `sort: "own_mats"` for small crafts from materials the player already has. Test them the same way and call them small extras. A short list is a fine answer, so never fill it with weak picks.

Ask only for what no tool returns, such as a gold budget.

## Test each pick before recommending it

- **Reagent prices.** If a reagent is priced from a vendor and marked unverified, and the auction house asks more than three times as much, work out the profit at the auction price and lead with that number. Mention the vendor price as unconfirmed. Results that already did this carry `unconfirmedVendor`.
- **Price jumps.** `atRecentPrice` shows what is left at the recent price. When it is absent, check yesterday's price in the history yourself. If the pick loses money there, do not recommend it. Say why.
- **Thin supply.** Fewer than about three listings means the price is one seller's wish. Plan with the recent lower price.
- **Sales evidence.** `own_sales` is the strongest. `market_drops` counts listings that left the house, cancelled ones included. `region_reference` is a region-wide rate and weak. `vendor_sale` pays at once. With `none`, suggest a test batch of 2 to 5. When two results give different rates or profits for the same item, use the lower one. Never plan more units a day than the whole region sells, and call any daily figure an estimate.
- **Break-even.** Cost divided by 0.95 at the faction house, or by 0.85 at the neutral house, plus the deposit lost if it expires. Treat Master Chef output as an average.
- **Freshness.** ForeverLink reads official snapshots of both houses, so ask for a scan only when `scanHelps` is true. Tell the player to check the lowest price before buying materials.

To search for an item, find its exact English name by item ID first. Do not translate it yourself.

## Answer

- Start with the one thing to do first, how many, and the expected profit.
- One table of at most three crafts: quantity, posting price, cost, profit each, evidence. Under it, for each: what to buy, cash needed, and the price below which to stop.
- Then what to do with stock already owned: sell now, or hold and why.
- Then current listings that need action.
- Name tempting items you rejected, one line each with the reason.
- When this app can draw charts, chart the price of the top pick.
- Convert copper to gold, silver and copper. Say when each price was observed. End with the sources.

## Rules

- Only the player's own character and account. Never identify buyers, sellers or other players.
- Never promise a sale or a profit.
- Never cite or link a site that sells gold, boosting or accounts.
- WoW Forever has no realms or servers. Never ask for a realm, server or PvP type.
- Never suggest automation, bots, auction scanners that post for the player, auto-trading, memory reading or third-party tools that break the game's rules. Every action is done by the player in game. Never call WoW Forever a private server.
- Answer in the player's language. In Chinese, the game is 魔兽世界：无限. Never show raw field names, item IDs, null or codes.
