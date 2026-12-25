# Personal estimates with cached MCP tools

## Profession leveling

Call `economy` with `{"view":"craft","profession":"Tailoring","recipe":"leveling"}` for the next 75-point bracket. Use `"recipe":"leveling 300"` or a smaller target to set a goal. The `professions` recipes response includes `levelingGuide` and the observed color on each readable recipe. Pass the existing character ID to plan for a registered alt.

The route requires a learned recipe list and a known skill rank. An old list still shows what is learned, so it is used with its date in `as_of` and `recipeListNote`. Its colors expire after 24 hours. Future timestamps are invalid. Each step identifies its `colorSource`. An in-game color observed at the current rank takes priority (`observed_in_game`). For missing or mismatched colors the server can use an exact spell match from the [Forever client catalog](https://wuxianwow.com/recipes) (`forever_client_range`). The step includes the client build, recipe link and thresholds. The player's own record still determines learned status, reagent IDs and quantities. Existing helpers need no update.

When several learned recipes need comparison, the server checks the public Forever profession guide, cached by profession until the next midnight in China. It checks the current band first, then likely learned recipes in later bands up to the target, followed by recipes that make or use materials from nearby bands. A guide recipe ID is matched to a learned spell through the recipe page. The guide's color is a cross-check. Its auction prices and material counts never enter the basket.

The guide and recipe pages share a ceiling of ten upstream requests. CN reserves three for auction lookups. A confirmed step can cover the target even when `missingColors` shows that some alternatives could not be compared. A partial route reports where to recalculate. If no recipe has a usable color, read `why` before retrying or refreshing the profession window.

If the captured skill list lacks the requested profession, `leveling.notLearned` is true and `nextAction` gives the steps to learn it, including a full pair of primary professions. `leveling.outline` then lists the public guide's bands up to the target from one cached guide request. It has recipe and material names only. Quantities and total cost stay unknown until the profession is learned and its window is captured. Gathering professions have no outline.

Compare orange and yellow recipes by the remaining cost of complete shopping lists for the same skill interval. Use green only without either. Tools made once (enchanting rods, the spanner) and recipes with a cooldown are never a leveling step. `notRepeatable` names the learned ones that were left out. A confirmed guide recipe wins ties. Budget 1, 1.5 or 3 crafts per skill point respectively. These multipliers are estimates. Stop at the end of the confirmed band, a known color change, the next bracket, the training cap or the target, whichever comes first. Recheck after skill or color changes. Grey recipes and incomplete reagent rows cannot advance the plan. If the route runs out, check the trainer and available recipes. There is no forecast of future unlocks.

The crafting planner shares stock, intermediate yields and auction depth across the basket. Only this account's registered records contribute bags and bank. Check older transfers and unobserved binding before buying. The list excludes mail and training fees. `totalCopper` is null for incomplete routes or missing prices. `pricedSubtotalCopper` sums the priced purchases. Follow `page.nextOffset` with the same arguments for longer baskets. Totals apply once across all pages.

Costs use the faction house and available vendor prices. A single existing public lookup can supplement the player's scans for up to 16 items on a detected house, starting with the selected basket and then alternatives. Public estimates use median unit prices within observed supply. Assumed-house and region-wide reference prices do not enter totals.

## What a recommendation may assume

`server/feasibility.mjs` holds what a character cannot repeat or trade: tools made once, recipes with a cooldown, and bind types that cannot be sold. Every view that ranks an action reads it, and `tests/check-feasibility.mjs` feeds the same impossible candidates to all of them. Add a new fact there, never in a view.

- `cooldown` on a plan gives the timer, `maxCraftsNow` and `craftsPerDayAtMost`. Without an observed timer its length and readiness are unknown and one craft a day is the ceiling. A larger batch or a running timer gives the verdict `wait_for_cooldown`. An intermediate is bought when the cooldown cannot make enough of it (`craftLimit` in `decisions`).
- `dailyLimit` appears when the reagents on sale do not support a day of sales at the batch price. `profitPerDayCopper` then uses its units and unit profit.
- Carry limits (unique items) and a vendor's limited stock are not in the data, so no answer checks them.

## Pre-raid upgrades

Call `equipment` with `{"view":"upgrades","where":"pre-raid"}`. The existing `slot`, `source` and `maxRequiredLevel` arguments can narrow the result. The character's level is always the ceiling. This is ForeverLink's item-level estimate. Check stats and availability in game.

Each group keeps one choice per named slot. Within a group, prefer the best armor type the class can wear at its current level. Warriors and paladins move from mail to plate at 40, hunters and shamans from leather to mail. Rogues and druids prefer leather. Priests, mages and warlocks wear cloth. A lower type appears only if there is no eligible preferred choice in that group. Check `armor`, `armorFallback: true` and `preferredArmor`. Cloaks, necklaces, rings and trinkets are neutral. Weapons use the same class mask and weapon proficiencies as `equipment/value`.

- `preRaid.pieces` contains listed upgrades in descending `gainPerGold` order. Compare item-level gain divided by the buyout in gold after checking listings and armor type. A tie favors the larger gain. Require at least +3 except for an empty position or an equipped item level at most half the character's level. A ring or trinket replaces the weaker position. A selected two-handed weapon suppresses an off-hand purchase. A confirmed binding restriction overrides conflicting listings. A listing can establish availability while leaving `binding` unknown.
- `totalCopper` sums only the selected auction choices. It stays null with a reason if no purchase can be verified. `pricedPieces` counts those purchases. Check each quote's observation time. A day-only minimum, a regional reference and an assumed or neutral house cannot establish availability.
- `farmInstead` compares non-raid dungeon, quest and vendor alternatives by gain. A captured vendor buy cost appears as `vendorCopper`, including when the item is resold on the AH. Vendor sell values and unverified costs are omitted. `vendorPieces` counts gold quotes and `unpricedPieces` counts alternatives without a gold quote.
- `requiresPvpRank` shows up to five of the character's faction rewards, ranked by gain. Use `slot` to focus on a particular slot. Exclude rewards with unresolved or conflicting faction evidence. Both alternative groups stay outside the auction total.

An in-game shortlist without measured levels supplies alternatives in captured rank order. It lacks weapon subclasses, so it cannot verify weapon choices. For unusually long results pass `page.nextOffset` as `offset` with the same arguments.

A full faction scan needs positive supply within 24 hours. The detected Blizzard house uses the latest cached buyouts less than three hours old, with no extra scans or history reads. A newer complete snapshot supersedes older listings, including items that sold out. The detected CN house uses the latest reliable cached collection under 36 hours old. CN coverage is partial, so only an explicit quote or absence supersedes an own observation. Its upstream request limits are unchanged.

### Dependency evidence

Use the project's instance registry and the character's instance types, loot, quest objectives, turn-ins, prerequisite paths, drop NPCs and captured recipe materials. Raid pattern names are matched to exact product names. Raid dependencies propagate through intermediate crafts even if a recipe cycle is present. A drop needs an identifiable source even when a mixed loot index includes it. A boss drop also needs positive dungeon evidence. A reputation reward alone does not establish a reputation prerequisite. Missing recipe or quest links can leave other dependencies unknown.

The following exceptions come from the owner's ForeverLink in-game review of build `916a714` and the indicated follow-up. They cover source details missing from the uploaded gear tuple, including captures without quest IDs. The implementation is in `server/pre-raid-sources.mjs`.

| Evidence from the review | Missing dependency or restriction |
| --- | --- |
| Item 19019, quest 7787 | Thunderfury requires Molten Core bindings. |
| Items 21200 and 21205, quests 8751 and 8756 | Bronze Dragonflight rings require Brood of Nozdormu standing earned in Ahn'Qiraj raids. |
| Items 22652, 22654, 22655 and 22658 | The Glacial crafts require Naxxramas recipes and Frozen Runes. |
| Item 19162 | The belt requires a Molten Core recipe and Core Leather. |
| Items 16468, 16467, 16462 and 18833 | These Alliance vendor rewards require PvP rank. A gold field cannot establish eligibility. |
| Item 22736 (review of `60773d8`) | This Naxxramas item can appear as an unidentified drop. Exclude it even if a dungeon table includes it. |

## Official events alongside prices

Call `economy` with `{"view":"history","item":"2996","days":30}`. The `marketEvents` array covers the requested UTC days, up to 60. The `price` view with a regional trend and the `craft` view's `sellRecommendations` use a 30-day window. Each event includes the queried `item`, date, short title, official forum URL and relation. The changed item is either the item itself (`direct_item`), an ingredient of it (`reagent_of`), or a product made with it (`product_of`). The player's own recipe windows and explicit reagent changes in official notes supply the links. Matching uses one recipe step and unambiguous names. A date near a price change does not establish its cause.

History and price retain up to six events. Ranked comparisons retain up to five within the report budget. Check `eventsTruncated` and request a narrower history when necessary. The regional Forever forum cache covers US and EU. Check `eventsBasis` or the report's `changesBasis` for coverage. CN listing trends report unavailable official notes and never inherit US events.
