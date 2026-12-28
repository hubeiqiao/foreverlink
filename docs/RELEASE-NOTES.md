# Release notes

The addon and the helper update by hand. ForeverLink Cloud updates by itself, so what is listed under Cloud needs nothing from you.

## Cloud, December 28, 2026

- Crafting advice now shows how much gold you have, what to buy, how much to make and where to sell it. The total depends on your sales, returns, supplies, unsold stock and available gold. If you already have enough, sell that first.
- Compare foods and elixirs that give the same bonus. The plan picks one for the same buyers. Unit costs include expected extra servings and the share of a placed crafting station.
- A crowded auction house now reduces the suggested batch even after good sales. Returned auctions still count when the mailbox leaves their house unclear.
- Past sales without a recorded auction house now count. The fee in the sale mail shows whether the faction house (5%) or the neutral house (15%) sold the item. No addon update needed.
- The crafting plan leaves out profits too small to matter for your gold, and names the three facts that decided its size.
- Goods you sell every day keep a full day’s batch in a crowded auction house. Dishes cooked together share the cost of one Forge.
- Expected sales now use a whole day of auction house records. Before, a few quiet hours could hide an item that sells every day.
- The crafting plan is longer and starts with goods you have sold before.
- A sale you saw in your Auctions tab now counts as a sale, even when its mail was never read. Each sale counts once.
- What sold in the last two days now outweighs returns from earlier in the week.
- A test craft now counts your own materials as part of the risk, and the plan names what it takes from your bags and bank.
- Asking about one recipe or one profession now prices the materials of its parts too, so the cost matches the full list.

- Your GearScore, computed from the items you wear with the formula TacoTip uses. No addon update needed.
- A class without a pet is no longer asked to summon one.
- Characters below 60: today’s plan and talent answers now name the city buffs worth picking up, and the food and elixirs that your own auction house sells for at most 5% of the character’s gold.
- A computer that answers slowly is given more time after its first late answer, so the next question gets current data. A question right after a reconnect no longer gives up early.
- No data at all after the install: the answer now has steps that show whether the network blocks ForeverLink.

## Cloud, December 27, 2026

- Google Antigravity can sign in.
- When an AI app is not connected, the answer says so and gives the next step.
- `economy` → `history` lists the price of an item at every full auction scan of the last seven days.
- Skyborne characters see the quests of their faction.

## 0.4.80

- The addon’s saved file now begins with a note that it is not live data. An AI app that opens the file because it is not connected can then tell you so.
- `/flk sync` sends every record again, so one that got lost can still arrive.
- The addon no longer saves who crafted an item.
- The level-up suggestion also asks your AI about city buffs and cheap elixirs and food.
- Helper: it answers an AI question with current data while an upload hangs. Before, such a question could wait too long and get older data.
- Helper: new items in your bags no longer upload the same auction scan again.
- Helper: after a network error it reads the system proxy settings again, however long it has been running.
- Helper: when a network lets small requests through but blocks uploads, the third upload uses the other ForeverLink address.

## 0.4.79

- Helper: when a network cuts the main ForeverLink address, a helper that is already set up uses the other address of the same Cloud.
- Helper on Windows: it starts again after it ends for any reason. A locked file, a missing drive or a damaged history file no longer stops it.
- Setup on Windows: it asks the running helper to end, then uses the Windows Restart Manager if it doesn't.
- Addon: reading the stats of scanned auction gear continues after a `/reload` or logout.
- Addon: it reports whether the game's damage meter is available and switched on, so an answer can name the exact reason when fight data is missing.
- Every Windows helper is scanned with Microsoft Defender before release. The installer is not digitally signed, so Windows may still warn.

## 0.4.78

- Addon: less work in any one frame. After looting, bags, gold and quests are read in separate frames.
- Addon: `/flk perf` shows in chat which step of ForeverLink, or which other addon, had the slowest frames. Nothing is sent.

## 0.4.77

- Addon: quieter while nothing new happens. A buff that only counts down is not sent again, and equipment tooltips are read again only after your gear changes.
- Addon: work after a loading screen is spread over several frames.
- Helper: it no longer rewrites the whole auction history with every new log line.

## 0.4.76

- Addon: it records ordinary fights from the game's damage meter, not only bosses, and never names another player's pet as the target.
- Addon: it reads what each recipe requires, such as a workbench or an oven.
- Addon: it reads the gear of a large auction house in seconds.
- Helper: a first connection works on networks that cut the main ForeverLink address.

## 0.4.75

- Addon: it suggests a question in chat at more moments, such as a new wipe, a quest reward choice, full bags, a new level or a new week. You can turn suggestions off under Options → AddOns → ForeverLink.
- Addon: it counts how often each kind of suggestion is shown and opened. Your question is never sent. Turning suggestions off ends the count.

## 0.4.74

- Addon: gear stats from an auction scan arrive even when another addon finishes the scan first.
- Addon: the reminder about missing enchants comes before the raid, in a city or an inn, instead of inside it.
- Addon: the list of learned pet abilities stays when the Beast Training window opens empty.

## 0.4.73

- Setup on Windows: it replaces a running helper by itself. Before, an update could stop with a `PermissionError`.
- Helper: it follows you to another character at login instead of waiting for a save.

## Repository layout update

- Companion scripts moved to `companion/`, JavaScript entry points to `server/`, and example configs to `examples/`. The root Windows launcher and npm commands still work.
- Existing installs keep their root config, state and upload receipts. Reinstall startup with `python3 companion/launch_agent.py --install` (use `python` on Windows), retaining any previous `--local` and `--config` arguments. Update any MCP client command that points to the old root script. See the [migration guide](MIGRATION.md#update-an-existing-checkout-after-the-directory-reorganization) for the Wrangler path and verification steps.
