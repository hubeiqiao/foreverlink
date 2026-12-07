# Forever MCP capability reference

The original channel observations date to 2026-12-05. ForeverLink 0.3.0 and 0.4.0 coverage below is based on local tests with stubbed APIs and a read-only smoke using existing logs and SavedVariables. The local builds still need an in-game verification pass.

## Channels

| Channel | Writes during play? | Evidence | Compliance basis |
|---|---|---|---|
| `Logs/General.log` via `C_Log.LogMessage` (ForeverLink) | Expected yes, flushed by ~100 KB padding per batch | Source: `C_Log` documented on the Forever branch of Blizzard's UI source (Gethe/wow-ui-source, commit e52e9b10); Witchcraft (MIT, Forever-only) ships this lane and reports it works in combat and in the background. Not yet observed here: first in-game probe pending | Blizzard-provided addon API writing to the client's own log; no clause in the UI Add-On Policy or EULA addresses it. Technically feasible, not explicitly authorized |
| `Logs/General.log` native `[Console]` lines | Verified: `Skill 226 increased from 216 to 217` written within the same minute | Observed 2026-12-04 16:13 | Client's own log |
| `Logs/WoWCombatLog*.txt` | Source: flush lag varies (near real time to minutes) | Warcraft Recorder has a `ForeverLogHandler`; ForeverLink turns logging on inside dungeons and raids | Blizzard feature used by Warcraft Logs and Warcraft Recorder; community practice, not explicit authorization |
| `Logs/WoWChatLog.txt` | Source: buffered until close on Classic-family clients unless toggled | Community reports (dustinlyons/nixos-config, BabelChat). Only used for the probe | Blizzard feature |
| SavedVariables (BagBrother, Questie, Auctionator, ForeverLink) | No: written only at /reload, logout or exit | Verified (existing prototype) | Normal addon storage |
| Battle.net Game Data / Profile API | n/a | No Forever namespace found in docs or search | Official, but does not cover Forever |
| Pixel strip, OCR, memory, input automation | Excluded | | Excluded by the brief |

## Fields

| Field | Live source | Fallback | Latency target | Gaps / notes |
|---|---|---|---|---|
| Current quest log: titles, objective have/need, complete, failed | ForeverLink `quests` on QUEST_LOG_UPDATE etc. (C_QuestLog.GetInfo / GetQuestObjectives; legacy GetQuestLogTitle path kept) | none live; Questie history from snapshot | ~1–3 s from game to live feed | Empty log reports `count: 0` (known), never-received reports `status: unknown` |
| Questie completed history | snapshot (Questie SavedVariables) | — | saved-file age | Unchanged, `questieCompletedCount` added to `quests` |
| Quest chains and attunements (`quest_chain`) | live quest log for in-log steps | QuestieDB (Forever) data decoded locally from its TOC and stored alongside gear, plus Questie completed history | completed list: saved-file age | Filtered by race and class. Quest givers and turn-in NPCs carry map coordinates when available. Traversal caps at 40 steps. Tested with synthetic chains |
| Gear upgrades (`gear_upgrades`) | ForeverLink `equip` (inventory slots 1–19, on PLAYER_EQUIPMENT_CHANGED) | DungeonsForeverGear item data exported via LuaJIT, stored with the quest catalog, plus BagBrother saved equipment | live equipment: event time; saved: file age | Item level, slot, armor type, source and BiS rank. Class proficiency and quest eligibility filter the results. Tested with synthetic class and quest filters |
| Combat stats (`character.live.stats`) | On world entry, player equipment/inventory changes, player aura changes, and combat end | Last owner capture in ForeverLink SavedVariables | Event time, coalesced; auras and stats defer during combat | Ranged and melee AP components, crit %, hit modifier, ranged weapon damage and speed, main/off-hand speed, effective attributes, armor and resistances, health/mana max and supported rating bonuses. Each read is optional. The hit modifier has no assumed cap. |
| Equipment and repair (`character.live.equip`, `repair`) | Inventory link and durability on world entry, equipment, inventory and durability updates. Repair quote on MERCHANT_SHOW | Last owner capture in ForeverLink SavedVariables | Event time | `[slot, id]` remains the equipment prefix; a third object carries enchant ID and current/max durability when supplied. Repair is the merchant's copper quote and the observed number of missing equipped durability points. The repair-all quote may include items in bags. |
| Hunter pet (`character.live.pet`) | On world entry, player pet changes, supported pet update events and combat end | Last owner capture in ForeverLink SavedVariables | Event time | Own pet presence, name, family, level, health max, happiness, loyalty and available training or talent points where supported. |
| Player buffs (`character.live.auras`) | C_UnitAuras or UnitBuff for the player, on world entry, UNIT_AURA and combat end | Last owner capture in ForeverLink SavedVariables | Event time; coalesced and deferred in combat | Up to 64 helpful auras, with spell ID and seconds remaining when provided. Live reads age the recorded timer. Offline reads retain the captured timer. Texture-only APIs have no usable names. |
| Played time (`character.live.played`) | TIME_PLAYED_MSG when the player uses `/played` | Last owner capture in ForeverLink SavedVariables | Last `/played` | Total and current-level seconds. |
| Bind, riding and currency (`character.live.meta`) | GetBindLocation, collected skill rows and optional currency list APIs | Last owner capture in ForeverLink SavedVariables | On world entry and relevant updates | Riding is the highest recognized riding skill rank in visible skill rows. Mount items are outside the capture. Currency headers are skipped. |
| Action slots, macros and spellbook | GetActionInfo, GetMacroInfo, legacy spellbook or C_SpellBook | Owner-scoped ForeverLink SavedVariables | World entry, action slot changes, macro changes and spell changes | Filled spell/item/macro slots 1–120, account and character macros, highest known ranks by player tab. `character` can include the full captured loadout. |
| Ammo | Equipped ammo ID plus bag stacks 0–4, including the equipped quiver or ammo pouch | Last ammo capture | Bag/inventory or equipment update | Current stock of the equipped ammo type. UnitUsesAmmo can identify a weapon that needs no ammo. |
| Honor and rank (`pvp_status`) | Legacy rank and honorable-kill APIs plus honor where supported | Owner-scoped ForeverLink SavedVariables and DungeonsForeverPvP static rank thresholds | World entry or PvP status events | The rank table separates rank points from recorded honor. |
| Achievements and collections | Optional achievement, mount, companion/pet and toy count APIs | Owner-scoped ForeverLink SavedVariables | World entry or collection/achievement updates | Counts only. `live_status` and `whoami` report available API probes. |
| Reputation (`reputation`) | ForeverLink `rep` on UPDATE_FACTION / CHAT_MSG_COMBAT_FACTION_CHANGE (C_Reputation or GetFactionInfo) | — | event time | As the reputation panel shows it; collapsed groups are listed, not expanded, so their factions are missing until expanded in game. |
| Vendor flips and cross-house trades (`vendor_flips`) | Newest house-labelled full scans, live vendor facts and recipes | Snapshot scan and item/vendor data, plus Auctionator lowest quotes | Scan completion time | Uses lowest listings for buys. Cross-house estimates require a lowest price at each identified house. Each row reports warnings and `recommendBuy`. |
| Neutral auction house (`craft_plan`, `vendor_flips`) | ForeverLink labels each full scan with its auction house visit | `ah-scans.json` keeps faction and neutral snapshots separately | Scan completion time | Auctionator data read before a visit is house-unknown. Same-day values can fill a reference-only faction quote. Neutral sale cut is 15%. |
| Talents (`talents`) | ForeverLink `talents` on CHARACTER_POINTS_CHANGED / PLAYER_TALENT_UPDATE / ACTIVE_TALENT_GROUP_CHANGED; both groups when dual spec exists | — | event time | Points summed from talent ranks (tab info returns differ by client); names as the client shows them. |
| Legacy tree 传承树 (in `talents`) | ForeverLink `legacy` via C_Traits config type 3 on TRAIT_CONFIG_UPDATED / TRAIT_NODE_CHANGED: node rank, position, points needed in tree, spell name and description, available points | — | event time | Same reads DungeonsForeverClass makes; tree names follow its order (专业, 冒险, 充裕). |
| Quests NPCs actually offer (`quest_chain` states `not_offered` / offered override) | ForeverLink `offers`: on GOSSIP_SHOW / QUEST_GREETING (full list) and QUEST_DETAIL (one quest), creature NPCs only, newest 300 NPCs per character | — | event time | Reads only the dialog the player opened. A quest is `not_offered` only when every giver showed its full list at the current level and the quest is not trivial; an offered quest overrides missing prerequisites in QuestieDB. Hand fix for Return to Jereman (99670) kept until the game confirms. |
| Profession ranks | ForeverLink `skills` (GetProfessions or GetSkillLineInfo) + native skill-up lines | — | ~1–3 s | |
| Known recipes + reagents + output count | ForeverLink `recipes.<profession>` when that profession window opens | DungeonsForeverProf SavedVariables (learned recipes per profession, names from its enUS tables); the newer capture wins per profession. Covered by local tests | at window open | Legacy API only lists rows visible under current filters/collapsed headers |
| Bags (item counts, money) | ForeverLink `bags` on BAG_UPDATE_DELAYED / PLAYER_MONEY | BagBrother snapshot (used by `craft_plan` when no live bags) | ~1–3 s | Bank only after opening the bank this session |
| Own loot | ForeverLink `loot` from CHAT_MSG_LOOT, own-loot patterns only | — | ~1–3 s | Other players' loot ignored on purpose |
| Boss encounters | ForeverLink `encounter` (ENCOUNTER_START/END) + combat log, de-duplicated | — | addon ~1–3 s; combat log varies | Trash kills not tracked |
| Lockouts | ForeverLink `lockouts` (GetSavedInstanceInfo) | — | after RequestRaidInfo | |
| Scanned AH prices | ForeverLink `prices` from Auctionator's database at login, AH close and after recipe reads | snapshot (Auctionator SavedVariables, minimum + scan day) | at AH close | Minimum listing seen, not a sale; age in days from Auctionator (nil after 21 days) |
| Full scan pricing and depth (`craft_plan`) | DungeonsForeverProf batch read from addon data on AH close | DungeonsForeverProf SavedVariables | Live upload after AH close | Five depth levels, units at lowest, total units and robust reference. Legacy cache pairs are reference-only. Multi-unit buy costs require enough depth. |
| Price history (`price_history`) | Last observation per item per UTC day, by house, in local `ah-history.json.gz` beside `ah-scans.json` | Auctionator daily minimum and availability, attributed to house-unknown | At live upload or snapshot sync | Last 60 UTC days through today. The Worker gets 128–512 items per house for the owner, with auction, bag and recipe items first and explicit overflow counts. The saved-market cap is 3,000. A seven-day change requires an observed baseline and a later lowest quote. |
| Suspicious price guard | Price kind, timestamp, depth and source comparison | Same validation for snapshot data | At query time | Warns on reference-only quotes, missing or insufficient depth, freshness over one hour or unverified for resale, unknown house, and source differences above 3×. Warned plans require verification before buying. |
| Vendor sell / vendor buy / bind on pickup | ForeverLink `prices.vendor` | DungeonsForeverProf item table (`Data/Entities.lua`) | static | Vendor-sold reagents are costed at the cheaper of vendor and auction; BoP products are never priced at auction |
| AH cut | constant 5% (Auctionator's AfterAHCut) | — | — | Not confirmed for Forever |
| Own listings (`my_auctions`) | ForeverLink `auctions` on modern or legacy owned-list updates while the auction house is open | Last capture per house | Last changed list per house | Shows units, unit buyout, time-left band and difference from the observed house-specific low. The modern API has one fallback query per visit if the UI emits no update. |
| Auction outcomes and deposits (`my_auctions`) | ForeverLink `auctionResults` from inbox updates, latest 500 outcomes per account | Per-character results from ForeverLink SavedVariables | First inbox observation | Sold, expired and cancelled mail. Sold invoices report gross, returned deposit, cut and net in copper. Lost deposits are summed when the client exposes them. Buyer, seller and sender names are omitted. |
| Own sell-through (`my_auctions`, `craft_plan`) | Last seen open units and 30 days of recorded outcomes, matched to a house when one house has a matching owned lot sighting | 30 days of account-wide Auctionator posting time, unit price and quantity | At query time | Rate is sold units divided by sold, expired and cancelled units. Unattributed outcomes have no house rate. Median timing estimates use unique matching account posts and the first inbox read, which can lag a sale. Auctionator groups same-day posts. Drops between market observations measure market listing activity. Auction craft plans warn below 50% or when a rate is missing. |

## Status values returned by every live tool (`feed.status`)

- `live`: companion heartbeat < 150 s, game process running, last addon record < 330 s.
- `game_closed`: companion running, game not running; data is from the last session.
- `addon_silent`: game running, no addon record for > 330 s (character select, addon disabled, or the log channel not reaching disk).
- `companion_offline`: no companion heartbeat for > 150 s (Mac asleep, offline, or live.py stopped).
- `no_live_data`: no live capture yet.

## Character context

The snapshot reads the selected character’s local addon data. Live inputs use the same character ID. Amounts use copper and time buckets use UTC.

| Tool | Sources | Interpretation |
|---|---|---|
| `net_worth` | Syndicator inventory and cash, newer ForeverLink or BagBrother cash, ForeverLink owned-auction observations, existing auction price book and vendor facts | Known cash plus last seen gross auction buyouts and priced, explicitly unbound stacks. Listing captures older than 48 hours are omitted. A recent auction quote takes precedence over vendor sell price. Unknown binding and unpriced stacks have no assigned value. The gold goal uses the estimated subtotal. ETA divides the seven-day ledger net by seven and reports the number of days with recorded events. |
| `income` | Journalator SavedVariables and Archivist stores, DungeonsForever `instanceTrack`, optional NovaInstanceTracker, and matching owner-only ForeverLink loot or encounter events | Cash flows include auction deposits when posted, proceeds and returned deposits when collected, and repair, travel and training costs. Trades and personal mail retain time, kind and amount. Sessions split at gaps over 30 minutes. Instance rates require a known exit and ledger coverage. An account-wide entry needs independent owner attribution. Recent unattributed entries make the rolling five-entry estimate incomplete. |
| `attunements` | Attune SavedVariables, installed definitions and locales, Questie completion and Syndicator counts | Uses the Forever registry for launch raid access. Excludes known out-of-lineup raids and labels remaining Classic progress as unverified unless the installed Forever catalog corroborates a dungeon key. LuaJIT materializes the current class’s generated dungeon-set and class chains from the installed files. |
| `reputation_plan` | ForeverLink and Attune faction values, QuestieDB rewards and repeatable flags, DungeonsForeverFaction requirements and NPCs, Questie completion, Syndicator counts | Shows up to five quests per faction after level, race, class and completion filtering. Active quests come first, followed by reputation gain. Set `repeatable_only` to focus on repeatable quests. Owned counts can include items in the bank or mail. |
| `next_steps` | Live quest readiness, saved quest item rewards with localized names, QuestieDB follow-ups, reputation and attunement context, and the gear upgrade query | Orders by configured priority and known benefits. Follow-up item rewards contribute to a ready turn-in's gear priority and carry item-level gain and BiS rank when available. An unknown equipped item level produces null gain and ranks after measured gear gains. |
| `farm_report` | Owner-only live location, loot, money, encounters, deaths, equipment wear and repair quotes, plus owner Journalator and saved instance runs | Vendor and estimated auction gold/hour, with five top items per measured zone or session, sample duration and hours to the gold goal. |
| `upgrade_per_gold` | Existing gear score, explicit BoE binding and lowest faction listing with units observed within 24 hours | Score gain is the existing item-level comparison. Unusable items and unknown or nonpositive gains are excluded. |

`goals.json` is private and ignored by Git. `goals.example.json` documents its fields.

## Farm measurement

- **Location and time.** ForeverLink's player-zone and map changes delimit visits. Item loot, personal coin receipts, encounters and player deaths supply live activity. Journalator loot money and quest money can extend a visit within ten minutes of live evidence in that visit. Complete, owner-attributed instance runs can also locate ledger events and refine the start and end when the nearest activity is at most ten minutes from that boundary. An activity gap over ten minutes starts a new session. Movement alone supplies location evidence. A single timestamp with no measured span supplies no rate.
- **History.** The companion buffers up to 1,200 farm records for the selected character and clears the pending batch after upload succeeds. SQLite in the live Durable Object appends by character and event key, so retries keep one copy. The report reads the last 14 days. Inserts prune older records and cap storage at the newest 8,192 records of at most 768 UTF-8 payload bytes each (6 MiB of record JSON, plus SQLite keys and indexes). Position changes, equipment wear and merchant quotes are stored without player names, coordinates, or GUIDs.
- **Cash and items.** Coin totals from live and Journalator within five seconds use the larger total for that window to handle overlapping captures. Saved quest money is included when attributable. New loot records distinguish item drops from the pushed/created messages used by rewards and crafting. Old addon loot lacks that distinction. Item value uses observed vendor price and, for known tradeable items, a recent lowest faction AH quote less the assumed 5% cut. Bound or unknown-binding items and missing or stale faction quotes use vendor value. Unpriced items remain visible as an unpriced type count. Prices are latest observed quotes at report time. Owner outcomes and daily market history determine the sell-through caveat.
- **Costs.** Recorded repair receipts during a session take precedence. Otherwise, a nearby merchant quote (within 24 hours) divided by observed missing durability points estimates the cost of wear on matching equipped slots. That estimate can include some cost attributable to items in bags. Journalator purchases of identifiable potions and ammo during the session count as expenses. Purchased units can outlast the session. Stock used from bags, most consumables and repairs outside measured windows can be missing.
- **Rates and goal.** Per-zone rates and the seven-day average divide total value by summed measured time. The seven-day average uses measured sessions that started in that window. The best rate is the highest observed zone or instance rate for each outlet. Both estimates use the latest known cash balance toward the configured target, or 900g by default. Under 30 minutes of measured time overall raises a low-confidence warning. Auction payouts, taxes beyond the assumed cut and time needed to sell can change actual hours to the goal.

### 0.3.0 in-game verification

The `live_status.client.caps` flags show function presence. Verify the returned fields in `character` after a reload, gear change, buff change and combat, opening a repair merchant, and `/played`. Still unconfirmed on the Forever build are the stat and rating API return shapes, inventory durability and repair availability, hunter happiness/loyalty/training/talent functions (legacy or C_PetInfo), the aura API shape, bind and currency APIs, riding visibility, localized loot-money formatting, and the relevant event delivery. Tests exercise supported, missing and some throwing API variants.

## Character companion

| Tool | Sources and interpretation |
|---|---|
| `whoami` | Owner identity and goals, tool catalog, signals and per-source timestamps for current state, saved files, indexed addons, auction observations, and retained farm/combat history. Every MCP tool description points here. |
| `loadout_audit` | Observed action slots, spellbook, cast clauses and ammo, plus Forever Hunter spell ranks and rotations. Uses a supplied spec or the active spec's largest talent tree. When spec is unknown it covers all three rotations. Separates learned spells missing from bars, recommended spells absent from the book, and lower ranks in use. |
| `raid_ready` | Published Forever launch raids and entry requirements, owner goals, The Watchers reputation, and observed equipment durability, ammo, pet, resistances and buffs. Includes relevant official changes. |
| `my_combat` | Completed boss windows from the native combat log, associated by timestamps with the owner GUID and pet/owned combat unit. DPS uses pull-to-end seconds and excludes overkill. Personal and pet damage rates are shown separately. |
| `pvp_status` | Recorded honorable kills, rank, rank progress and honor. Next-rank point thresholds come from the installed static table. |

Macro capture uploads the slot ID, scope, numeric icon ID, resolved spell IDs and ranks, and a count of unrecognized references. Free-form labels, bodies, selectors and error text stay local. The audit can flag commands for review from that count. See [the owner-only boundary and provenance checks](PART-D.md).

The companion keeps owner and pet GUIDs in memory to match log events. The addon writes those identifiers only to the local game log. The upload contains encounter summaries, with no unit GUIDs, player names, or target names. The Durable Object shows the last 14 days, deduplicates by encounter/difficulty/start time, and caps the separate history at 256 records of 3,072 payload bytes (768 KiB plus keys/indexes). Each record keeps up to eight abilities. Completed pulls need both native encounter markers and at least one attributable owner or pet event. Older logs without an owner-identity marker yield no personal combat summary.

### Addon sources assessed during development

The inspection covered installed code/data files, TOC declarations and SavedVariables table keys. The snapshot indexes the static subsets below and records their source file modification times.

| Installed addon | What it holds | Part C use |
|---|---|---|
| DungeonsForeverClass | Hunter ranks, rotations, class guides, prep quests and talent/UI settings | Hunter spell families and rotation priorities for the loadout audit |
| DungeonsForeverSpell | Localized spellbook and ranks, trainers, spell sources and UI settings | Hunter spell IDs, names and rank aliases |
| DungeonsForeverPvP | Forever rank thresholds, PvP equipment and honor reference tables | Rank point thresholds for `pvp_status` |
| DungeonsForeverExplore | Mounts, pets, toys, routes and exploration settings | Skipped. Collected counts come from guarded client APIs. |
| AtlasLootClassic | Loot catalog runtime, requirements, recipes, preferences and favorites | Skipped as a separate index. The instance module supplies the needed rows. |
| AtlasLootClassic_Data | Static item source metadata by game version | Skipped. Existing item and gear catalogs supply names and slot data. |
| AtlasLootClassic_DungeonsAndRaids | Per-instance loot tables, custom Forever modules and localizations | Selected endgame instance item IDs and Chinese encounter labels. Placeholder rows are omitted. |
| AtlasLootClassic_Factions | Faction rewards and vendor lists | Skipped. The existing reputation tool uses Forever-specific faction data. |
| AtlasLootClassic_PvP | Battleground, rank and vendor reward tables | Skipped. The PvP tool uses the Forever rank table. |
| AtlasLootClassic_Crafting | Profession and crafting catalogs | Skipped. The existing recipe and crafting tools supply this data. |
| AtlasBIStooltips | Per-spec BiS registrations and tooltip settings | Skipped. The equipment upgrade query uses the DungeonsForeverGear Hunter BiS index and filters excluded sources. |
| HunterSuite | Hunter HUD, ammo and pet tracking, account/character settings | Read-only ammo slot/count behavior used as a reference. Settings stay local. |
| Tamed | Tameable NPCs and families, pet abilities/ranks and UI state | Family ability catalog for pet readiness. Tame locations and UI state are outside the tools. |
| GatherLite | Static nodes and account-wide recorded nodes, plus character preferences | Skipped. The recorded node table has no per-node owner attribution. |
| RXPGuides | Guides, Forever quest/spell data, character tracking and communications | Skipped. QuestieDB and the Forever spell tables cover the relevant questions. |
| NovaInstanceTracker | Instance tracking and character/party observations | Reuses existing owner-attributed instance windows. No additional records exported. |
| BooksForever | Book locations, reading progress and settings | Skipped. Current companion tools have no book lookup. |

### 0.4.x in-game verification

ForeverLink 0.4.1 adds race, faction, and region to the player capture and falls back to the game’s realm name when the full-name API returns an empty realm. Confirm action slot and macro indices, spellbook rank/subtext behavior, quiver stock and ammo-free weapons, rank and honor return values, achievement/collection counts, action/spell/PvP event delivery, and combat identity refresh on summoning/dismissing a pet. The installed HunterSuite, SpellRank and PvP UI code supplies evidence for the expected API shapes. The read-only log smoke can verify damage row layout. A gameplay capture is needed to verify personal attribution and the client API probes end to end.
