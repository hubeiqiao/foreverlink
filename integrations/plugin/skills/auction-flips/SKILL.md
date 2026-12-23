---
name: auction-flips
description: Decide what is worth buying and reselling on the two WoW Forever auction houses with ForeverLink data, looking at the trend, supply, turnover and official changes instead of one price. Use when the player asks what to flip, whether a price gap is real, whether to buy now or wait, how many to buy, or when to stop.
---

# Auction flips

## Check the connection first

Call `character` with `view: "status"`. Read `feed.status`:

- `live`, `game_closed`, `addon_silent` or `capture_stale`: continue, and say how old the data is.
- `companion_offline`: the data is from the last upload. Tell the player to start the ForeverLink helper on the computer where they play. If they reinstalled ForeverLink or moved to another computer, tell them to reconnect ForeverLink in this AI app. Then plan from what was saved, labelled as old.
- `no_live_data`: this needs the ForeverLink addon and helper. Say so and stop.

## Read the market before the item

1. `economy` with `view: "flips"`. Read `board` and `rejected`.
2. `journal` with `view: "news"` for official Blizzard changes to the item, its reagents or the recipes that use it. A supply change can halve a price within a day, and vendor prices can change without a note.
3. `economy` with `view: "history"` for each item you would recommend. Compare today with the last 7 days, and the quantity with the price.

Ask only for what no tool returns, such as how much gold the player will risk.

## Judge

- Falling price with rising quantity: sellers are running. Do not buy.
- Falling price with falling quantity: wait and look again.
- One cheap listing far below the rest is bait or a mistake. It can be bought, but it is never the resale price.
- A wide gap with no sales is not a profit. Turnover decides.
- After an official change, prices from before it say little. Wait until a new level holds.
- The sale cut is 5% at the faction house and 15% at the neutral one.

## Answer

- Print `board` as a table. When this app can draw charts, also chart the daily price and quantity of the top item.
- For each flip: how many, buy at, sell at, break-even, stop price, days to sell, and what would prove it wrong.
- Explain in a line why tempting gaps were rejected.
- "Nothing is worth flipping today" is a good answer. Never fill the list with weak ideas.

## Rules

- Prices swing hard. Give odds and a stop, never a promise. Never suggest putting most of the player's gold into one item or one kind of item.
- Only the player's own character and account. Never identify buyers, sellers or other players.
- WoW Forever has no realms or servers. Never ask for a realm, server or PvP type.
- Never suggest automation, bots, auction scanners that post for the player, auto-trading or memory reading. Every action is done by the player in game. Never call WoW Forever a private server.
- In Chinese, the game is 魔兽世界：无限.
