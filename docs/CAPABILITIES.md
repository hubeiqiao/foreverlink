# Forever US live assistant: field-by-field capability table

Status as of 2026-12-05 (night before the first in-game test). "Verified" means observed on this Mac's client or proven in tests here; "Source" means read in code or docs but not yet observed on this client.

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
| Current quest log: titles, objective have/need, complete, failed | ForeverLink `quests` on QUEST_LOG_UPDATE etc. (C_QuestLog.GetInfo / GetQuestObjectives; legacy GetQuestLogTitle path kept) | none live; Questie history from snapshot | ~1–3 s game → Worker | Empty log reports `count: 0` (known), never-received reports `status: unknown` |
| Questie completed history | snapshot (Questie SavedVariables) | — | saved-file age | Unchanged, `questieCompletedCount` added to `quests` |
| Quest chains and attunements (`quest_chain`) | live quest log for in-log steps | QuestieDB (Forever) data decoded from its TOC on the Mac (`questdb.py`, uploaded to KV `questdb` only when it changes) + Questie completed history | completed list: saved-file age | Filtered by race and class; quest giver, turn-in NPC and map coordinates (null inside instances). Verified in production 2026-12-05 (Onyxia chain 14/19) |
| Gear upgrades (`gear_upgrades`) | ForeverLink `equip` (inventory slots 1-19, on PLAYER_EQUIPMENT_CHANGED) | DungeonsForeverGear item data exported by its own Lua (`gear_export.lua` via luajit), uploaded with `/questdb` and stored as KV `gear` + BagBrother saved equipment | live equipment: event time; saved: file age | Item level, slot, armor type, source and BiS rank only (no stats). Class proficiency and class-mask filtered; quest rewards closed to the race or class are dropped and the rest carry quest_chain progress. Verified in production 2026-12-05 (Hyjal rewards for the hunter) |
| Reputation (`reputation`) | ForeverLink `rep` on UPDATE_FACTION / CHAT_MSG_COMBAT_FACTION_CHANGE (C_Reputation or GetFactionInfo) | — | event time | As the reputation panel shows it; collapsed groups are listed, not expanded, so their factions are missing until expanded in game. |
| Vendor flips and cross-house trades (`vendor_flips`) | Newest house-labelled full scans, live vendor facts and recipes | Snapshot scan and item/vendor data, plus Auctionator lowest quotes | Scan completion time | Uses lowest listings for buys. Cross-house estimates require a lowest price at each identified house. Each row reports warnings and `recommendBuy`. |
| Neutral auction house (`craft_plan`, `vendor_flips`) | ForeverLink labels each full scan with its auction house visit | `ah-scans.json` keeps faction and neutral snapshots separately | Scan completion time | Auctionator data read before a visit is house-unknown. Same-day values can fill a reference-only faction quote. Neutral sale cut is 15%. |
| Talents (`talents`) | ForeverLink `talents` on CHARACTER_POINTS_CHANGED / PLAYER_TALENT_UPDATE / ACTIVE_TALENT_GROUP_CHANGED; both groups when dual spec exists | — | event time | Points summed from talent ranks (tab info returns differ by client); names as the client shows them. |
| Legacy tree 传承树 (in `talents`) | ForeverLink `legacy` via C_Traits config type 3 on TRAIT_CONFIG_UPDATED / TRAIT_NODE_CHANGED: node rank, position, points needed in tree, spell name and description, available points | — | event time | Same reads DungeonsForeverClass makes; tree names follow its order (专业, 冒险, 充裕). |
| Quests NPCs actually offer (`quest_chain` states `not_offered` / offered override) | ForeverLink `offers`: on GOSSIP_SHOW / QUEST_GREETING (full list) and QUEST_DETAIL (one quest), creature NPCs only, newest 300 NPCs per character | — | event time | Reads only the dialog the player opened. A quest is `not_offered` only when every giver showed its full list at the current level and the quest is not trivial; an offered quest overrides missing prerequisites in QuestieDB. Hand fix for Return to Jereman (99670) kept until the game confirms. |
| Profession ranks | ForeverLink `skills` (GetProfessions or GetSkillLineInfo) + native skill-up lines | — | ~1–3 s | |
| Known recipes + reagents + output count | ForeverLink `recipes.<profession>` when that profession window opens | DungeonsForeverProf SavedVariables (learned recipes per profession, names from its enUS tables); the newer capture wins per profession. Verified in production 2026-12-05 | at window open | Legacy API only lists rows visible under current filters/collapsed headers |
| Bags (item counts, money) | ForeverLink `bags` on BAG_UPDATE_DELAYED / PLAYER_MONEY | BagBrother snapshot (used by `craft_plan` when no live bags) | ~1–3 s | Bank only after opening the bank this session |
| Own loot | ForeverLink `loot` from CHAT_MSG_LOOT, own-loot patterns only | — | ~1–3 s | Other players' loot ignored on purpose |
| Boss encounters | ForeverLink `encounter` (ENCOUNTER_START/END) + combat log, de-duplicated | — | addon ~1–3 s; combat log varies | Trash kills not tracked |
| Lockouts | ForeverLink `lockouts` (GetSavedInstanceInfo) | — | after RequestRaidInfo | |
| Scanned AH prices | ForeverLink `prices` from Auctionator's database at login, AH close and after recipe reads | snapshot (Auctionator SavedVariables, minimum + scan day) | at AH close | Minimum listing seen, not a sale; age in days from Auctionator (nil after 21 days) |
| Full scan pricing and depth (`craft_plan`) | DungeonsForeverProf batch read from addon data on AH close | DungeonsForeverProf SavedVariables | Live upload after AH close | Five depth levels, units at lowest, total units and robust reference. Legacy cache pairs are reference-only. Multi-unit buy costs require enough depth. |
| Price history (`price_history`) | Last observation per item per UTC day, by house, in local `ah-history.json.gz` beside `ah-scans.json` | Auctionator daily minimum and availability, attributed to house-unknown | At live upload or snapshot sync | 60 days locally. The Worker gets up to 128 items per house for the current character and up to 3,000 Auctionator items per saved market. Bag and recipe items take priority, then ascending item ID. A seven-day change needs today’s or a later-than-baseline observation and a lowest quote on or before the date seven days ago. |
| Suspicious price guard | Price kind, timestamp, depth and source comparison | Same validation for snapshot data | At query time | Warns on reference-only quotes, missing or insufficient depth, freshness over one hour or unverified for resale, unknown house, and source differences above 3×. Warned plans require verification before buying. |
| Vendor sell / vendor buy / bind on pickup | ForeverLink `prices.vendor` | DungeonsForeverProf item table (`Data/Entities.lua`) | static | Vendor-sold reagents are costed at the cheaper of vendor and auction; BoP products are never priced at auction |
| AH cut | constant 5% (Auctionator's AfterAHCut) | — | — | Not confirmed for Forever |
| Deposit | not computed | — | — | Depends on duration and vendor price; refunded on sale |
| Actual sales | not available | — | — | No source |

## Status values returned by every live tool (`feed.status`)

- `live`: companion heartbeat < 150 s, game process running, last addon record < 330 s.
- `game_closed`: companion running, game not running; data is from the last session.
- `addon_silent`: game running, no addon record for > 330 s (character select, addon disabled, or the log channel not reaching disk).
- `companion_offline`: no companion heartbeat for > 150 s (Mac asleep, offline, or live.py stopped).
- `no_live_data`: nothing ever uploaded.
