# ForeverLink addon guide

English | [简体中文](ADDON-GUIDE.zh-CN.md)

The ForeverLink addon records your own character's state while you play, so the ForeverLink desktop app can pass it to ChatGPT, Claude and other assistants. It reads with the normal addon API and never acts on your character, the auction house or other players. It runs on WoW Forever (interface 16001). [Release notes](RELEASE-NOTES.md) list what each version changed.

## Install

**Why a desktop app?** ForeverLink passes your character’s data to ChatGPT, so its answers fit your gear, bags and quests. WoW addons can’t go online, so you need this app on the computer you play on. Open it any time to see your characters, when their data was last updated and which AI apps are connected.

Get the desktop app from [wowforeverlink.com](https://wowforeverlink.com). On Windows, download and double-click [ForeverLinkSetup.exe](https://wowforeverlink.com/download/windows). On Mac, use the [Mac download page](https://wowforeverlink.com/download/mac/start), drag **ForeverLink** to **Applications** and open it from there. Setup installs both the desktop app and addon. Follow the [picture guide](https://wowforeverlink.com/guide) to add ForeverLink in your AI app and approve the connection.

For an addon-only install, use one of these sites. Pick the **Forever** game version where the site asks.

- [CurseForge](https://www.curseforge.com/wow/addons/foreverlink)
- [Wago](https://addons.wago.io/addons/foreverlink)
- [WoWInterface](https://www.wowinterface.com/downloads/info27374-ForeverLink.html)

To install by hand, copy the `addon/ForeverLink` folder from this repository into `_forever_/Interface/AddOns` under your World of Warcraft folder, so that `_forever_/Interface/AddOns/ForeverLink/ForeverLink.toc` exists. The Windows setup wizard (`Setup-ForeverLink.cmd`) and `npm run setup` can copy it for you.

Restart the game if it was open, make sure **ForeverLink** is enabled in the AddOns list on the character screen, log in and run `/reload` once.

For source installs and self-hosting, see the [Quick start](../README.md#quick-start).

## What it records

Everything is about your own character. Records update when the game reports a change:

| Area | Updates when |
| --- | --- |
| Level, XP, rested XP, zone and position | You level, change zone, or move a noticeable distance (checked every 10 seconds) |
| Equipped gear, enchants and durability | You change gear or durability changes |
| Stats, resistances and buffs | Gear or buffs change, and again when combat ends |
| Bags, free slots and gold | Your bags or money change |
| Bank | You open the bank |
| Mailbox items, money and COD | You open the mailbox |
| Quests | Your quest log changes; NPC dialogs also record which quests an NPC offers |
| Professions and recipes | Skills change or you open a profession window |
| Reputation, talents and legacy tree | They change |
| Action bars, macros and spellbook | They change (macros are reduced to the spells they cast) |
| Hunter pet: abilities with ranks, pet bar autocast and pet talents; the last pet seen is kept after you dismiss it | Your pet, its level, happiness, pet bar or abilities change |
| Currencies, honor, mounts, pets and toys | They change |
| Hearthstone and teleport item/spell destinations and cooldowns | Your bind, bags, equipment, learned spells, or cooldowns change. Travel details include whether a trinket is equipped and how many required runes are in your bags. |
| Completed quests, quest rewards, collection lists and flight points | At login and when they change, outside combat. A quest you hand in is noted at once |
| Bids on your auctions and your own bids | You open the Auctions or Bids tab |
| Raid lockouts | The game sends lockout info, and after each boss encounter |
| Loot and coin | You loot an item or money (your own loot only) |
| Deaths, played time and repair cost | You die, type `/played`, or open a merchant |
| Time played, experience and gold by hour and place | Added up every 15 seconds while you play, sent outside combat at most every 10 minutes and at login and logout |
| What each creature dropped for you | You loot a corpse |
| What a vendor sells | You open the vendor |
| Gear on sale, with stats and random suffixes | You run a full scan at a faction auction house |
| Boss encounters | A boss pull starts and ends. A wipe also keeps the health each boss had left, when the game reports it |
| Auction house | You open and close the auction house, your own auctions update, or auction mail arrives. Prices come from scans you ran with Auctionator or DungeonsForeverProf; ForeverLink never searches the auction house itself |

When you enter the world, the addon also sends a full copy of every area above, a status record, and a heartbeat every two minutes so the desktop app can tell "nothing changed" from "the addon stopped".

It does not record chat text, macro text, mail text or subjects, other players' names or mail senders. The mailbox read keeps each letter's items, money, COD, days left and kind (auction, your own character, another player or the game), plus the sender's name only when it is one of your own characters.

### What the addon changes in your client

- **Chat logging.** ForeverLink leaves WoW’s chat logging setting alone.
- **Combat logging.** Outside China, in dungeons and raids the addon turns on the combat log (`Logs/WoWCombatLog*.txt`) so the desktop app can measure boss fights, and checks it again at every boss pull. When you leave, it turns logging off again, but only if it was the one that turned it on. Boss fights include the names and combat numbers of your group. A checkbox under Options → AddOns → ForeverLink switches this off. From 0.4.69, turning the log off with `/combatlog` anywhere is remembered as well, until you turn it on with `/combatlog` or in `/flk settings`. The game saves this at logout or `/reload`, so a crash before then loses it. On China realms the addon never turns the log on and records nothing about other players.
- **Log padding.** The game holds addon log lines in a buffer before writing them. After a batch of records the addon writes 25 short filler lines so the batch reaches disk at once. After changes that happen all the time it waits: up to 10 seconds for bags and quests, up to 30 seconds for position, buffs and stats. `/flk pad` changes the count.

## How the desktop app gets it

The addon writes each record as a line in `Logs/General.log` through the game's `C_Log` API. The desktop app follows that file and usually sees a change 1–3 seconds after it happens in game. Combat log lines can take from a moment to a few minutes, depending on when the game flushes them.

The addon also keeps the newest record of each kind in its saved variables (`WTF/Account/<account>/SavedVariables/ForeverLink.lua`, plus a per-character file for auctions, recipes and NPC quest offers). The game writes saved variables only at `/reload`, logout or exit. The desktop app checks them, and other addons' saved data, every 5 minutes. When the game is closed, assistants see these last saved records.

With ForeverLink Cloud, the desktop app keeps one connection open while you play and sends the latest live data when your assistant asks. If the live connection is unavailable, the service uses the last upload while the desktop app sends changed data at the interval the service sets. Saved snapshots upload when they change. With a self-hosted Worker, the desktop app uploads live state at most once every 2 seconds.

**How it works, and hosting it yourself.** The game writes what the addon records to files on your computer. The open-source desktop app reads those files and passes on what your AI needs. You don’t have to use ForeverLink Cloud: host everything in [your own Cloudflare account](../README.md#self-hosted-cloudflare-setup), where the free plan is enough, or keep it [on your computer](../README.md#local-client-setup).

## When data refreshes

| You want the assistant to see | Do this |
| --- | --- |
| Gear, bags, gold, quests, position, buffs | Nothing: 1–3 seconds |
| Bank contents | Open the bank |
| Mailbox contents | Open the mailbox |
| Recipes | Open each profession window once, Cooking and First Aid included. The list stays recorded and updates when you open it again |
| Auction prices | Run a scan with Auctionator or DungeonsForeverProf, then close the auction house |
| Repair cost | Open a merchant |
| Played time | Type `/played` |
| Gold ledger and other addons' saved data | `/reload` or log out, then wait up to 5 minutes |
| Everything again, right now | `/flk sync` |

Every answer from ForeverLink includes when each source was last observed. Ask *"Which data sources can you see for my character?"* to check.

## Questions to ask, at the right moment

After setup, type `/flk` to see the current character, the addon version and the desktop app version. Updating either part keeps your guide progress. A missing marker can also mean the desktop app hasn’t written it yet. Double-click **ForeverLink** (formerly **ForeverLink Pairing**) on the desktop to check uploads and connected AI apps. If you only see pairing, follow [the download page](https://wowforeverlink.com/go) to update the desktop app.

**Reminders** switches both question suggestions and update notices on or off. For an addon update, quit the game, open CurseForge, choose **World of Warcraft → Forever → ForeverLink → Update**, then reopen the game. You can also use the addon sites above or rerun the installer.

`/flk ask` opens the page with questions worth asking: what to sell, what to flip, how your last fight went, what to improve next, and, outside China in English, why the raid wiped. Each one has a copy box.

Once the ForeverLink desktop app is installed, the addon also suggests one of these in chat when it helps:

| When | Question |
| --- | --- |
| A raid or dungeon boss wipes you, the first and the third time on that boss | Your own fight. In English outside China, the raid leader and assistants get the wipe review |
| The raid is over and killed a boss: you are back in a city or an inn, or have left the group | Your own fight |
| A full auction scan is done, or you close the auction house after posting or looking at your auctions | What to sell today |
| You are in a raid group in a city or an inn, before the raid, with an unenchanted chest, boots, bracers, gloves, cloak or main weapon | What to improve next |
| You accept three or more quests in one place | Which to do first, and the route |
| You die twice within 15 minutes out in the world | What killed you, and how to fight it |
| You reach level 10, 20, 30, 40 or 50 | Talents, new skills and where to go next. At 60, what to improve first |
| A profession skill went up while its window was open | The cheapest way to 300 |
| First login after the weekly reset, at level 60 | What to do first this week |

Click the link and a small box opens with the question selected. Copy it and paste it into your AI. Your question is never sent. From 0.4.75 the addon counts how often each kind of hint is shown and opened, and the ForeverLink desktop app sends those counts with your data, so that we can keep the useful ones. Turning hints off ends the count.

Hints never appear in combat, during a boss fight or in the first half minute inside an instance. Inside a dungeon or raid you only get the ones about a wipe; the rest wait until you are out. You get at most two a day about wipes, and two about everything else, at least twenty minutes apart. A kind stops after three days in a row without a click, or five for wipes. Hints are on by default. To turn them off, untick the box under Options → AddOns → ForeverLink.

## Commands

Settings are saved for your account.

| Command | What it does |
| --- | --- |
| `/flk guide` | Reopens the in-game picture setup guide. |
| `/flk ask` | Opens the questions you can ask your AI. |
| `/flk settings` | Opens the ForeverLink page in the game's options. |
| `/flk copy` | Shows a text snapshot of your character to read, copy and paste into any AI. It works without the ForeverLink desktop app and leaves out your character name, realm, guild and other players. |
| `/flk` | After setup, opens the character, desktop app and addon status. Shows the version, the command list, and whether chat and combat logging are on. Any unknown command shows the same. |
| `/flk sync` | Sends a full copy of every record now. Use it when an answer looks out of date. |
| `/flk probe` | Writes a test marker to each output channel. The desktop app log reports which log files received it and how late. |
| `/flk sinks` | Lists the output channels in use. The default is `clog` (`General.log`). |
| `/flk sink <name>` | Turns one output channel on or off: `clog`, `chat`, `hiddenchat`, `frame` or `console`. Only for troubleshooting a client whose logs stay empty. |
| `/flk perf` | Shows in chat which steps of ForeverLink, and which addons, had the slowest frames. Nothing is sent. |
| `/flk pad <0-100>` | Sets how many filler lines follow a batch of records (default 25). `0` turns padding off, which can delay records by minutes. |

## Troubleshooting

**The assistant says the live feed is offline.** Check that the desktop app is running (setup starts it at sign-in) and that you are logged in. Run `/flk sync`, then ask again for the data sources.

**`/flk` does nothing.** The addon is not loaded. On the character screen, open AddOns, enable ForeverLink, and if it is listed as out of date, enable out-of-date addons. Check the folder: `_forever_/Interface/AddOns/ForeverLink/ForeverLink.toc`, not a nested `ForeverLink/ForeverLink/` folder.

**Answers lag by minutes.** Run `/flk pad 25` to restore the default padding. Run `/flk probe` and check the desktop app log for which channel arrived and how late.

**Bank, recipes or prices are missing.** These update only when you open the bank, the profession window or the auction house. See [When data refreshes](#when-data-refreshes).

**Other addons' data are old.** Saved data reaches the desktop app only after `/reload` or logout. Wait up to 5 minutes afterwards.

**It shows the wrong character.** With ForeverLink Cloud, log in to the character you want on the same WoW account and type `/reload`. To switch WoW accounts, run the desktop app with `--choose-account` and approve the new account in ForeverLink (formerly ForeverLink Pairing). For local source installs, see [character discovery](../README.md#quick-start).

**Combat log shows `false` in `/flk`.** That is normal outside dungeons and raids.

**Boss damage is missing.** From 0.4.68 the addon reads your own numbers from the game's built-in damage meter after each boss, when the game makes it available. Turn it on under Esc → Options → Advanced Options → Damage Meter → Enable Damage Meter. More detail comes from the combat log, which the addon turns on only inside dungeons and raids outside China. Check that its box is ticked under Options → AddOns → ForeverLink. If you turn the log off by hand during a fight, that fight has no damage.

For anything else, [open an issue](https://github.com/hubeiqiao/foreverlink/issues) with your operating system, `/flk` output and the desktop app log. Keep pairing codes and your config file private.

ForeverLink is an unofficial fan project by Just Joe Technologies Inc., not affiliated with or endorsed by Blizzard Entertainment.
