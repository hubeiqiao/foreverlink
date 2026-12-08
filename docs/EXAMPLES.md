# Example conversations

English | [简体中文](EXAMPLES.zh-CN.md)

Real questions asked in ChatGPT with the ForeverLink plugin, about a level 60 Night Elf Hunter on WoW Forever. Each answer is an excerpt of what ChatGPT returned on December 7, 2026, shortened for length; figures, item names and recommendations are as ChatGPT wrote them. Two passages that described bugs fixed later that day (short farm sessions ranked by gold per hour, Auto Shot flagged as missing) were updated to match current behavior. The character name is left out.

The questions were asked in ChatGPT on the web with extended thinking. Each took 30–110 seconds. To set up the same thing, see [Set up ForeverLink in ChatGPT](CHATGPT.md). Local clients such as Claude Desktop, Claude Code and Codex use the same eight tools.

| Question | Tools |
| --- | --- |
| [Which quests can I turn in, and what next?](#quests-what-can-i-turn-in-and-what-next) | `journal` |
| [Am I ready for Onyxia's Lair?](#raid-readiness-am-i-ready-for-onyxias-lair) | `readiness`, `equipment` |
| [What can I craft and sell for a profit?](#crafting-what-can-i-craft-and-sell-for-a-profit) | `economy`, `professions` |
| [Where did I earn the most gold per hour?](#gold-where-did-i-earn-the-most-per-hour) | `activity`, `economy` |
| [Which spells are missing from my action bars?](#action-bars-and-rotation) | `readiness`, `combat` |
| [What are my best gear upgrades?](#gear-best-upgrades-and-where-to-get-them) | `equipment` |
| [Should I relist or undercut my auctions?](#auctions-should-i-relist-or-undercut) | `economy` |
| [Where am I on attunements and reputation?](#attunements-and-reputation) | `journal`, `readiness` |

ChatGPT checks dates on every source. When the game is closed it answers from the last saved snapshot and says so, and it flags thin or stale auction prices instead of treating them as fact.

## Quests: what can I turn in, and what next?

> **You:** @ForeverLink Which quests can I turn in right now, and what should I do next?

**Tools used:** `character` → `sources`, `journal` → `quests`, `next`, `attunements`, `reputation`, `readiness` → `raid`

**ChatGPT (excerpt):**

> I checked your level 60 Hunter, using your latest saved quest log from December 7, 7:25 PM. You last logged out in Scholomance. You have 36 active quests, four ready to turn in, and 1,129 quests marked completed by Questie.
>
> **Ready to turn in**
>
> | Quest | Turn in to | Where |
> | --- | --- | --- |
> | Good Luck Charm | Janice Felstone | Western Plaguelands 38.4, 54.0 |
> | A Plague Upon Thee | Termite Barrel | Western Plaguelands 48.3, 32.0 |
> | Find Ranshalla | Ranshalla | Winterspring 63.1, 59.5 |
> | The Morrow Stone | Troyas Moonbreeze | Feralas 31.8, 45.5 |
>
> *Find Ranshalla* is listed under Rut'theran Village in your quest log, but the turn-in is in Winterspring. Don't travel to the wrong continent for a conversation.
>
> **Priority 1: Scholomance.** You're already there. *Barov Family Fortune* is 3/4 and *Plagued Hatchlings* is 9/20.
>
> **Priority 2: Stratholme.** Four active quests: *The Great Ezra Grimm* 0/1, *The Archivist* 0/2, *Houses of the Holy* 0/5, *The Flesh Does Not Lie* 0/20. Gear candidates from your addon's gear database: Cape of the Black Baron, Star of Mystaria, Plaguehound Leggings.
>
> **Priority 3: Lower Blackrock Spire.** Six open quests, and you own the Unadorned Seal of Ascension but not the completed Seal.
>
> At level 60, prioritize gear, gold and useful reputation rather than clearing every quest simply because it exists. Your quest log is not a contractual obligation.

## Raid readiness: am I ready for Onyxia's Lair?

> **You:** @ForeverLink Am I ready for Onyxia's Lair? Check everything I should fix before the raid.

**ChatGPT (excerpt):**

> **Eligible to enter. Combat preparation still needs work.** You completed the attunement and the Drakefire Amulet is in your bags.
>
> | Requirement | Current state | Status |
> | --- | --- | --- |
> | Drakefire Amulet | In your bags | Ready |
> | Ranged weapon | Bloodseeker | Ready |
> | Scope | Sniper Scope | Ready |
> | Ammunition | 2,022 Jagged Arrow | Upgrade |
> | Fire resistance | 0 | Fix |
> | Fire Protection Potions | 0 | Buy |
> | Second trinket | Argent Dawn Commission | Replace |
>
> **Free upgrades from your own bank.** Ward of the Elements (+7 all resistances) instead of Argent Dawn Commission, Emberscale Cape (+4 fire resistance) as a swap, and 3 Juju Ember.
>
> | Fire resistance source | Gain |
> | --- | --- |
> | Drakefire Amulet | +15 |
> | Ward of the Elements | +7 |
> | Emberscale Cape | +4 |
> | Greater Fire Resistance cloak enchant | +15 |
> | **Potential unbuffed total** | **41** (from 0) |
>
> **Missing enchants:** cloak (Greater Fire Resistance), boots (Minor Speed or Greater Agility), chest (Stats), necklace (Agility; Forever allows necklace enchants), head (Lesser Arcanum of Voracity).

## Crafting: what can I craft and sell for a profit?

> **You:** @ForeverLink What can I craft and sell for a profit right now?

**ChatGPT (excerpt):**

> Engineering looks like your best profession for making gold, particularly if you sell through both faction and neutral auction houses. 206 recipes evaluated, 0 high-confidence: the tool flagged the cached prices as not reliable enough to confirm the margins, so verify before committing gold.
>
> | Item | Cost | Faction AH profit | Neutral AH profit |
> | --- | --- | --- | --- |
> | Tranquil Mechanical Yeti | 28.12g | +5.13g | +10.13g |
> | Delicate Arcanite Converter | 35.16g | +0.85g | +6.87g |
> | World Enlarger | 1.45g | +3.78g | unknown |
> | Thorium Tube | 0.78g | +0.70g | +1.30g |
> | Sniper Scope | 1.27g | +0.24g | +0.77g |
>
> **Thorium Tube:** you already have 32 Thorium Bars in your bank. Five tubes use 30 bars and need no purchases.
>
> **Sniper Scope:** you sold one today for 2.21g before commission, so there is evidence someone will buy it.
>
> **What not to craft.** Hi-Impact Mithril Slugs: the cached faction price is 100c, but yesterday it was 3c, and a newer reading shows 6c. SAF-T Clever Dynamite: your auction history shows five expired listings and zero sales.
>
> | Source | Last observation |
> | --- | --- |
> | Faction AH full scan | Dec 7, 2:29 PM |
> | Neutral AH full scan | Dec 6, 10:43 AM |
> | Auction sale results | Dec 7, 5:31 PM |
> | Bank inventory | Dec 7, 7:25 PM |

## Gold: where did I earn the most per hour?

> **You:** @ForeverLink Where did I earn the most gold per hour this week, and how long until I reach my gold goal?

**Tools used:** `character` → `sources`, `activity` → `farm`, `economy` → `income`

**ChatGPT (excerpt):**

> **Your gold goal: 900g.** Current gold 317.60g, remaining 582.40g, 35% complete.
>
> Sessions shorter than 10 minutes are listed separately and left out of the per-hour ranking.
>
> | Location | Vendor gold/h | AH value/h | Time recorded |
> | --- | --- | --- | --- |
> | Burning Steppes | 40.44g | 45.79g | 10 min |
> | Scholomance | 10.09g | 14.24g | 90 min |
> | Western Plaguelands | 11.52g | 13.56g | 71 min |
> | Eastern Plaguelands | 5.28g | 11.86g | 124 min |
> | Blackrock Spire | 2.14g | 2.26g | 53 min |
>
> Your gold ledger recorded **82.55g net income** across about 11.9 hours of play: questing +43.75g, vendoring +27.98g, auction invoices +19.56g, loot +7.87g, auction posting −9.86g, repairs −2.74g, transport −1.99g. That is **6.93g/hour net**.
>
> Spend one hour mining in Burning Steppes to validate its rate. If you hold 30g/hour, the remaining 582g takes 19.4 hours. Your auction posting fees have already cost you 9.86g, so be more selective about what you list.

## Action bars and rotation

> **You:** @ForeverLink Which spells are missing from my action bars, and is my hunter rotation set up well?

**Tools used:** `readiness` → `loadout`, `combat` → `encounters`

**ChatGPT (excerpt):**

> Active specialization 39/12/0 Beast Mastery. 62 learned spells, 57 occupied action slots.
>
> **Missing from your bars:** Call Pet. Auto Shot has no button of its own, but your other shots start it. No outdated ranks. Macros #121 and #122 contain unresolved spell references; check them by hand.
>
> **Your last five boss fights in Scholomance**
>
> | Boss | DPS |
> | --- | --- |
> | Lorekeeper Polkelt | 482.0 |
> | Instructor Malicia | 460.9 |
> | Doctor Theolen Krastinov | 451.3 |
> | The Ravenian | 378.2 |
> | Darkmaster Gandling | 293.5 |
>
> Damage split across 84,830 total: Auto Shot 36.9%, Serpent Sting 18.7%, Aimed Shot 18.4%, Arcane Shot 15.6%, Sniper Shot 10.3%.
>
> No pet damage was recorded in these fights. They came before your current talent snapshot, so you may have been Marksmanship at the time. Run another dungeon with your Beast Mastery build before the raids open.
>
> **After the December 4 hotfix:** Arcane Shot −30% damage, Summon Hawk −25%, Hunter's Mark 143 → 90 ranged attack power, Volley on a 30-second cooldown. Don't build your rotation around Arcane Shot spam any more.

## Gear: best upgrades and where to get them

> **You:** @ForeverLink What are my best gear upgrades right now, and where do I get them?

Asked in the same message as the action bar question above; this excerpt covers the gear part.

**ChatGPT (excerpt):**

> **Free upgrades you already own:** Devilsaur Eye is in your bank; it replaces Argent Dawn Commission outside reputation farming. Tombstone Breastplate is in your bags; compare it with Royal Decorated Armor.
>
> | Upgrade | Replaces | Source |
> | --- | --- | --- |
> | Cutthroat's Signet | Masons Fraternity Ring | Pix Xizzix, Booty Bay 28.5, 75.8 (75 Tarnished Undermine Reals) |
> | Heart of Wyrmthalak | Argent Dawn Commission | Overlord Wyrmthalak, Lower Blackrock Spire |
> | Cape of the Black Baron | Master's Cloak | Baron Rivendare, Stratholme |
> | Marksman's Girdle | Sash of the Grand Hunt | Urok Doomhowl, Lower Blackrock Spire |
> | Beastmaster's Treads | Shadowcraft Boots | Dungeon Set 2 upgrade chain |
>
> **Keep:** Bloodseeker, Devilsaur Gauntlets, Devilsaur Leggings and Blackhand's Breadth are already pre-raid best in slot. Item level is not DPS.
>
> **Run next:** Lower Blackrock Spire first, for the trinket and the belt in one run. I wouldn't farm Don Julio's Band yet: your Stormpike Guard reputation is Neutral and the ring needs Exalted.

## Auctions: should I relist or undercut?

> **You:** @ForeverLink How are my auctions doing? Should I relist or undercut anything?

**Tools used:** `character` → `sources`, `economy` → `listings`, `price`

**ChatGPT (excerpt):**

> Thorium Headed Arrow is your clear winner. Sniper Scope is underperforming badly.
>
> **30-day sell-through**, from your own mailbox results:
>
> | Item | Sell-through | Sold | Expired |
> | --- | --- | --- | --- |
> | Thorium Headed Arrow | 97.6% | 17,000 | 410 |
> | SAF-T Clever Dynamite | 80.0% | 20 | 5 |
> | Mechanical Repair Kit | 50.0% | 4 | 4 |
> | Sniper Scope | 10.0% | 1 | 9 |
> | Thorium Shells | 0.0% | 0 | 400 |
>
> **Thorium Headed Arrow, per 200:** 57s net on the faction auction house (5% cut) against 85s net on the neutral one (15% cut). The neutral house pays 49% more after fees, and it had 23,224 arrows listed against 143,116.
>
> Sniper Scope: nine of ten resolved units expired. That's not a business model. That's inventory with abandonment issues. Test one or two on the neutral house rather than dumping them at a discount.
>
> Don't undercut anything until you refresh your scans. Your faction scan is from 2:29 PM and your neutral scan is a day old.

## Attunements and reputation

> **You:** @ForeverLink Where am I on my raid attunements, and which reputations are closest to the next level?

**Tools used:** `character` → `sources`, `journal` → `attunements`, `standing`, `readiness` → `raid`

**ChatGPT (excerpt):**

> You have completed the entrance requirements for all three raids launching on December 9.
>
> | Raid | Size | Status |
> | --- | --- | --- |
> | Onyxia's Lair | 40 players, 1 boss | Drakefire Amulet owned. Complete |
> | Hyjal Summit | 20 players, 13 bosses | No attunement required. Eligible |
> | Barrow Deeps | 10 players, 8 bosses | No attunement required; reputation gate after boss 5. Eligible |
>
> **Closest reputations, by points remaining**
>
> | Faction | Next standing | Points left |
> | --- | --- | --- |
> | Argent Dawn | Friendly | 213 |
> | Gadgetzan | Honored | 281 |
> | Timbermaw Hold | Neutral | 689 |
> | Darnassus | Revered | 1,030 |
> | Stormpike Guard | Friendly | 1,588 |
>
> Finish Argent Dawn tonight: your Argent Dawn Commission was already equipped when you logged out. There is no reason to grind unrelated attunements just to fill progress bars. Blizzard already provides enough unpaid work.
