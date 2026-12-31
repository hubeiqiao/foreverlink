---
name: auction-flips
description: Find what is worth buying and reselling on the faction and neutral WoW Forever auction houses with ForeverLink data, judging trend, supply, turnover, vendor prices and official changes instead of one price gap. Use when the player asks what to flip, whether a price gap is real, whether to buy now or wait, how many to buy, or when to stop, for example 倒卖, 低买高卖, 两个拍卖行差价. Covers buy now or wait for any auction item. Not for a plain price lookup, or for making gold in general, which is auction-house-plan.
---

# Auction flips

## Check the connection

No separate status call is needed. The first result says how fresh the data is, in `feed.status` or in `notLive`. When neither is there, go by the capture times.

- No ForeverLink tool can be called, or it asks to connect or sign in: nothing is broken, the player has not connected yet. Follow “Not connected yet” in the getting-started skill, with this question as the one to answer afterwards.
- `live`, `game_closed`, `addon_silent` or `capture_stale`: continue, and say how old the data is.
- `companion_offline`: the data is from the last upload. Tell the player to start the ForeverLink helper on the computer where they play. If they reinstalled ForeverLink or moved to another computer, tell them to reconnect ForeverLink in this AI app. Then answer from what was saved, labelled as old.
- `no_live_data`: auction data needs the ForeverLink addon and helper. Say so and stop.

When a result says that a value needs another addon, name that addon and say it must be installed. Never guess the value and never show an unknown as 0.

## Read the market before the item

1. `economy` with `view: "flips"`. Read `resale`, `board` and `rejected`. Buy, sell, break-even and stop prices are in `crossHouse`. For the full row, call again with `offset` set to `nextOffset`.
2. `journal` with `view: "news"` for official changes to the item, its reagents or the recipes that use it.
3. For a gold goal, compare `goldPerDay.total` with the goal in the first sentence, then show the few largest `profitTotal` trades worth one trip. The market is already screened, so skip individual searches, trivial profits and invented category targets.
4. Check whether a vendor sells the item: `vendorBuy` when present, otherwise a search. When a vendor is cheaper than the auction house, plan from the vendor price and tell the player to check it first. When nothing confirms a vendor price, say so.

Ask only for what no tool returns, such as how much gold the player will risk.

## Judge

- Look at the trend over 7 days, then at the last 24 hours. Up on the week but falling today: a small batch only.
- Falling price with rising quantity: sellers are running. Do not buy.
- Falling price with falling quantity: wait and look again, unless the week is still up. Then the small batch applies.
- One cheap listing far below the rest is bait or a mistake. It can be bought, but it is never the resale price.
- Fewer than about three listings where you would sell means the price is one seller's wish. Work out the profit at the lowest price of the last 7 days.
- A wide gap with no sales is not a profit. Turnover counted from listings that left the house includes cancelled ones, so real sales are slower. When it is above the region's sales, treat it as unproven.
- After an official change, prices from before it say little. Wait until a new level holds.
- The cut is 5% at the faction house and 15% at the neutral house. The deposit depends on the listing time and is lost when the auction expires.

## Answer

- No good flip is a valid answer. Say it plainly.
- Name the neutral auction towns (Gadgetzan, Booty Bay, Everlook) for a cross-house flip. When a vendor price or a deposit is not confirmed, say so.
- One table of at most three flips: where to buy, highest buy price, how many, where to sell, planned sell price, profit each after the cut, break-even price, stop price, expected days to sell.
- Start with a batch that should sell within a day or two. Give the total gold at risk and what is lost if nothing sells.
- Say what would prove you wrong, such as three days without a sale or a jump in supply.
- Name tempting items you rejected, one line each with the reason.
- When this app can draw charts, chart the price of the top flip at both houses.
- Convert copper to gold, silver and copper. Say when each price was observed. End with the sources.

## Rules

- These are odds, never a promise. Never identify buyers, sellers or other players.
- Never cite or link a site that sells gold, boosting or accounts.
- WoW Forever has no realms or servers. Never ask for a realm, server or PvP type.
- Never suggest automation, bots, auction scanners that post for the player, auto-trading, memory reading or third-party tools that break the game's rules. Every action is done by the player in game. Never call WoW Forever a private server.
- Answer in the player's language. In Chinese, the game is 魔兽世界：无限. Never show raw field names, item IDs, null or codes.
