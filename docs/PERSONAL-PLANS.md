# Personal estimates with cached MCP tools

## Profession leveling

Call `economy` with `{"view":"craft","profession":"Tailoring","recipe":"leveling"}` for the next 75-point bracket. Use `"recipe":"leveling 300"` or a smaller target to set a goal. The `professions` recipes response includes `levelingGuide` and the observed color on each readable recipe. Pass the existing character ID to plan for a registered alt.

The route uses the character's latest captured skill and learned recipes from their own profession window. Windows at least 24 hours old, future timestamps, a changed rank and missing colors call for a fresh capture. An older addon still supplies ordinary recipe details. Open the window with the updated ForeverLink addon to capture difficulty. The desktop helper can stay installed.

Prefer orange, then yellow, then green. At the best available color compare the remaining cost of complete shopping lists. Budget 1, 1.5 or 3 crafts per skill point respectively. These multipliers are estimates. A window shows only today's colors, so the estimate stops at the next bracket, training cap or target, whichever comes first. Recheck after skill or color changes. Grey recipes, observed cooldowns and incomplete reagent rows cannot advance the plan. If the route runs out, check the trainer and available recipes. There is no forecast of future unlocks.

The crafting planner shares stock, intermediate yields and auction depth across the basket. Only this account's registered records contribute bags and bank. Check older transfers and unobserved binding before buying. The list excludes mail and training fees. `totalCopper` is null for incomplete routes or missing prices. `pricedSubtotalCopper` sums the priced purchases. Follow `page.nextOffset` with the same arguments for longer baskets. Totals apply once across all pages.

Costs use the faction house and available vendor prices. A single existing public lookup can supplement the player's scans for up to 16 items on a detected house, starting with the selected basket and then alternatives. Public estimates use median unit prices within observed supply. Assumed-house and region-wide reference prices do not enter totals.

## Pre-raid upgrades

Call `equipment` with `{"view":"upgrades","where":"pre-raid"}`. The existing `slot`, `source` and `maxRequiredLevel` filters narrow the budget. This estimate reuses the class and quest checks, equipment comparison and rank order. It removes known raids and unclassified acquisition sources before ranking. With the full catalog it requires positive item-level gain. With in-game advice only, it uses the recorded specialization ranks. Check the actual stats, source and weapon combination in game.

Each position contributes at most one missing piece. Owned options can fill positions without a purchase. Only explicit bind type 2 permits an auction quote for a finished item. Craft quotes require an observed recipe in the player's own profession window. Without one, a crafted source has an unknown material cost. Reagent costs cover one craft at vendor or faction prices, without labor or inventory discounts. The estimate reserves auction depth across selected purchases in slot order. The lower of the finished price and quoted craft enters the total. Non-market drops and quests remain listed separately. Missing prices or unknown equipped item levels leave `totalCopper` null. Use `pricedSubtotalCopper` for the priced part.

## Official events alongside prices

Call `economy` with `{"view":"history","item":"2996","days":30}`. The `marketEvents` array covers the requested UTC days, up to 60. The `price` view with a regional trend and the `craft` view's `sellRecommendations` use a 30-day window. Each event includes the queried `item`, date, short title, official forum URL and relation. The changed item is either the item itself (`direct_item`), an ingredient of it (`reagent_of`), or a product made with it (`product_of`). The player's own recipe windows and explicit reagent changes in official notes supply the links. Matching uses one recipe step and unambiguous names. A date near a price change does not establish its cause.

History and price retain up to six events. Ranked comparisons retain up to five within the report budget. Check `eventsTruncated` and request a narrower history when necessary. The regional Forever forum cache covers US and EU. Check `eventsBasis` or the report's `changesBasis` for coverage. CN listing trends report unavailable official notes and never inherit US events.
