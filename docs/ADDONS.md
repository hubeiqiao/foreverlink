# Supported addons

Install optional addons separately. ForeverLink reads installed addon files and creates lookup data in your private state or configured Worker. Keep addon catalogs, generated exports, SavedVariables and logs out of contributions. Check the license of the exact upstream files before redistributing any of that data. [QuestieDB licensing](https://github.com/Questie/QuestieDB/blob/master/LICENSE.md) · [DungeonsForever licensing](https://www.curseforge.com/wow/addons/dungeonsforever) · [Attune licensing](https://www.curseforge.com/wow/addons/attune)

Install third-party addons from their CurseForge pages and select a file compatible with WoW Forever. The desktop app reads the listed files from your installation at runtime. This repository and its releases never redistribute third-party addon files, databases or your generated state. A self-hosted Worker receives parsed subsets for the selected tools. Live data from the ForeverLink addon is available without the recommended or optional addons.

In `character` → `sources`, `sources.optionalAddons` groups readers by `detected` and `missing` and lists what each supplies. The same summary is on `character` → `status`. Missing means no evidence in the selected snapshot or indexes. A disabled addon or one that has never saved can look missing. Without a snapshot, unconfirmed readers are `unknown`. There is no scan of your installed addon list, with one exception: the ForeverLink addon reports at login whether Auctionator is loaded, and that report outranks saved evidence.

When a missing source affects a result, its main reason (`why`, `reason` or `upgradeReason`) names the addon and says that it must be installed and enabled. The value is null or unknown, never 0 or an empty list. A captured zero stays 0. Relay the reason, `addonHint` and any `additionalAddonHints`. An `install` hint links to the addon. A `capture` hint gives the next step for an existing source. A `check` hint means no saved data has arrived, so it is not known whether the addon is installed. An Armory-only connection gets one hint, for the ForeverLink addon and desktop app. Auctionator supplies minimum prices. Multi-unit depth comes from a full scan: run Auctionator's full scan, then close the auction house window (a DungeonsForeverProf scan also works). ForeverLink 0.4.51 and later also read Auctionator's default quick scan, which has only the lowest price and total quantity. For the quantity at each price, or on an older ForeverLink addon, turn on "Use alternate slower scan mode by default" in Auctionator's Advanced options first. For an alt, log in on that character and select it in the desktop app. Only the selected character's records are shared.

## Required

| Addon | Data and tools | Install |
| --- | --- | --- |
| ForeverLink | Your live quests, professions and recipes, bags, equipment, talents, reputation, lockouts, owned loot, auction observations, pet and combat attribution. Supplies player identity for discovery and a SavedVariables fallback. | Installed by the [ForeverLink desktop app](https://wowforeverlink.com). For the addon alone, use [CurseForge](https://www.curseforge.com/wow/addons/foreverlink), [Wago](https://addons.wago.io/addons/foreverlink), [WoWInterface](https://www.wowinterface.com/downloads/info27374-ForeverLink.html), or copy [addon/ForeverLink](../addon/ForeverLink) into `_forever_/Interface/AddOns`. |

## Recommended

| Addon | Data and tools | Install |
| --- | --- | --- |
| BagBrother | Saved equipment, bags, money, level, race, faction and character discovery for `character`, `equipment` and related views. Bagnon or Bagnonium supplies the inventory addon around this library. | [Bagnon](https://www.curseforge.com/wow/addons/bagnon) · [BagBrother](https://www.curseforge.com/wow/addons/bagbrother) |
| Questie and its Forever QuestieDB module | Saved completion for `journal`. The module’s catalog provides quest chains, prerequisites, NPCs, localized names and reputation rewards. Questie’s zone translations and QuestieDB’s map relationships also label captured locations. | [Questie](https://www.curseforge.com/wow/addons/questie) |
| Auctionator | Saved minimum listings, history and posting summaries for `economy`. Also gives the ForeverLink addon the price API for live market captures. | [Auctionator](https://www.curseforge.com/wow/addons/auctionator) |
| Journalator | Owner-attributed gold ledger and archive for `economy → income` and `activity → farm`. The ForeverLink addon also reads it in the game and sends daily gold in and out by type, for this character only. It records only from the day you install it. | [Journalator](https://www.curseforge.com/wow/addons/journalator) |
| Syndicator | Saved bags, bank, mail and equipped item counts, binding, and cash for `economy → wealth`, `journal → attunements` and planning. | [Syndicator](https://www.curseforge.com/wow/addons/syndicator) |

## Optional

| Addon | Data and tools | Install |
| --- | --- | --- |
| RestedXP Guides | The guide, step number and step text shown on your screen, for `journal → quests` and `journal → next`. The ForeverLink addon reads it in the game and never sends the rest of the guide. Pick a guide in its window first. | [RestedXP Guides](https://www.curseforge.com/wow/addons/restedxp-guide) |
| EnglishLinks | English item, quest, spell and skill names by ID, including many Forever legacy spells. | [English Links](https://www.curseforge.com/wow/addons/english-links) |
| Leatrix Maps | Exact zhCN-to-English place aliases when a saved location has no usable ID. | [Leatrix Maps](https://www.curseforge.com/wow/addons/leatrix-maps) |
| AtlasLootClassic_Factions | English faction names for entries that include a faction ID and a literal display name. | Included with AtlasLootClassic Continued |
| Attune | Saved attunement progress, next steps, key items and reputation for `journal` and `readiness → raid`. LuaJIT adds generated dungeon-set and class chains. | [Attune](https://www.curseforge.com/wow/addons/attune) |
| Nova Instance Tracker | Attributable saved instance visits and durations for `activity` and `economy → income`. | [Nova Instance Tracker](https://www.curseforge.com/wow/addons/nova-instance-tracker) |
| AtlasLootClassic_DungeonsAndRaids | Selected endgame loot IDs and localized boss labels for raid preparation and combat summaries. Install the Forever flavor. | [AtlasLootClassic Continued](https://www.curseforge.com/wow/addons/atlasloot-continued) |
| Tamed | Hunter pet family ability references for readiness. | [Tamed](https://www.curseforge.com/wow/addons/tamed) |
| DungeonsForever | **Forever-specific reader.** Attributable instance windows, dungeon and boss names, and translated game labels for `activity` and income. | [DungeonsForever suite](https://www.curseforge.com/wow/addons/dungeonsforever) |
| DungeonsForeverClass | **Forever-specific.** Hunter rotations and spell families for loadout, and talent tree data. | [DungeonsForever suite](https://www.curseforge.com/wow/addons/dungeonsforever) |
| DungeonsForeverFaction | **Forever-specific.** Faction definitions, requirements and NPC locations for reputation planning. | [DungeonsForever suite](https://www.curseforge.com/wow/addons/dungeonsforever) |
| DungeonsForeverGear | **Forever-specific.** The desktop app reads static item data, acquisition sources and BiS ranks without running addon Lua. | [DungeonsForever suite](https://www.curseforge.com/wow/addons/dungeonsforever) |
| DungeonsForeverProf | **Forever-specific.** Saved recipes, full scans, vendor and binding facts and localized names for professions and economy. | [DungeonsForever suite](https://www.curseforge.com/wow/addons/dungeonsforever) |
| DungeonsForeverPvP | **Forever-specific.** PvP rank point thresholds for `character → pvp`. | [DungeonsForever suite](https://www.curseforge.com/wow/addons/dungeonsforever) |
| DungeonsForeverQuest | **Forever-specific.** Quest reward IDs and names for `journal → next` and gear follow-ups. | [DungeonsForever suite](https://www.curseforge.com/wow/addons/dungeonsforever) |
| DungeonsForeverSpell | **Forever-specific.** Spell ranks and name aliases for the Hunter loadout audit. | [DungeonsForever suite](https://www.curseforge.com/wow/addons/dungeonsforever) |

The desktop app includes a CBOR decoder for compressed QuestieDB and Auctionator tables and uses `cbor2` when it is available. Use LuaJIT from a trusted package source and include it on PATH before installing autostart if you need the Lua-based exporters.
