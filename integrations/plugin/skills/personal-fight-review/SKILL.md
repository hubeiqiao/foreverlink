---
name: personal-fight-review
description: Review the player's own performance in a completed WoW Forever boss fight with ForeverLink data and compare it with sourced best practice for their class and spec, down to opener, rotation, keys, macros and pet. Use when the player asks how their fight or pull went, why their DPS was low, why they died, whether they ran out of mana, how their pet did, or how to play their class better, for example 复盘我自己, 我输出怎么样, 怎么提升手法. Also the default when 复盘 does not say whose. For why the group wiped, use team-review. Not for writing a macro unrelated to the player's own fight.
---

# Personal fight review

## Check the connection

No separate status call is needed. The first result says how fresh the data is, in `feed.status` or in `notLive`. When neither is there, go by the capture times.

- No ForeverLink tool can be called, or it asks to connect or sign in: nothing is broken, the player has not connected yet. Follow “Not connected yet” in the getting-started skill, with this question as the one to answer afterwards.
- `live`, `game_closed`, `addon_silent` or `capture_stale`: continue, and say how old the data is.
- `companion_offline`: the data is from the last upload. Tell the player to start the ForeverLink helper on the computer where they play. If they reinstalled ForeverLink or moved to another computer, tell them to reconnect ForeverLink in this AI app. Then answer from what was saved, labelled as old.
- `no_live_data`: combat data needs the ForeverLink addon and helper. Say so and stop.

When a result says that a value needs another addon, name that addon and say it must be installed. Never guess the value and never show an unknown as 0.

## Read the fight

Call `combat` with `view: "encounters"` and `limit: 5`. Pass `instance` when the player names a raid or dungeon. If `unrecorded` lists a newer fight, say first that it was not recorded and why. Follow `fieldGuide`, and use only fields that are present.

1. **Own damage and pet damage apart.** In `review`, `dps` is player plus pet, `ownDps` the player and `petDps` the pet. In `encounters`, `dps` is the player alone. Compare both parts with each earlier pull marked similar, and say which one changed.
2. **Findings.** Read `review.findings`, then check each one against the fight before repeating it. An unused ability is not a mistake when the player had no mana for it. A `note` on a finding limits what it proves.
3. **Casts.** `casts.activePct`, `casts.longestGapSeconds` and `casts.longestGapAt`. Channels and movement can read as idle, and kiting is not idling.
4. **Burst.** From `casts.abilities`, list when each major cooldown was first used and what it was stacked with. Compare it with a sourced opener and with the player's other bosses that day.
5. **Mana.** `mana.pct`, `mana.below10At` and `mana.gains`. Look for the one expensive cast just before a drop. Before you name it as the cause, check whether similar pulls without that cast also ran dry. If they did, say that mana is tight anyway and name what to cut.
6. **Damage taken and deaths.** `taken.abilities` and `taken.killedBy`.
7. **Boss and adds.** `split`. **Threat.** `threat.maxPct`, where 100 means they pulled aggro.
8. **Pet.** A Revive Pet cast means the pet died, even when the recorded count is 0. The time of death is then unknown. List which pet abilities did damage, and which expected one is missing.

A fight with `source: "damageMeter"` comes from the game's damage meter, own character only: review its damage, healing, damage taken, casts and deaths, and say that idle time, mana and buffs are not recorded there. Its damage and `dps` include the pet, unlike other rows of `encounters`, and damage taken leaves out hits on the pet.

Never compare pulls played with a different build. `rank` is context only. A `manaNote`, `threatNote`, `petDamageNote` or `metricsNote` says why something is missing: pass that on.

## Read how they play

- `character` with `view: "talents"` for the spec.
- `character` with `view: "detail"` and `section: "actionbars"` for keys, and `section: "macros"` for macros. Name important abilities that have no key.
- For Hunters, `readiness` with `view: "loadout"` for abilities, ranks and ammo.

## Find best practice for the class and spec

This compares the player with the best way to play the spec, not with their raid mates. WoW Forever is not Classic Era: its classes, talents and tuning differ.

- Use `journal` with `view: "news"` for class hotfixes, then current Forever guides, spell pages for cost and cooldown, log statistics and videos.
- Search one language per query: the player's language, then English, then one or two more. In Chinese use 无限服 and drop results about 怀旧服, 时光服 or other versions. Check each date, because hotfixes change prices, recipes and abilities. If a page refuses to open, use another source, and say when a claim rests on a search summary only. Settle what a source can settle instead of asking the player to test it.
- About ten good pages are enough. Stop when each of the three changes has a source.
- When guides disagree, give both and say which one most sources support.
- For log statistics, name the metric, such as the median of the top 100, and the content it covers. Never compare a raid figure with a dungeon fight. Prefer real logs to simulations, and label a simulation as one.
- Label advice that rests on Classic Era or another version "unverified for Forever". Never invent a target DPS, uptime or cast count.

## Answer

- First line: the fight, the result, its length, when it ended, total DPS, and the split between player and pet.
- Then one sentence with the verdict: where the gap is, and where it is not. Say what is already right.
- At most three changes, most impact first. For each: the number from their data, the best practice with its source, and what to do next pull with the actual key. Mark thresholds and guesses of your own as your suggestion. If a macro helps, write it out in full and ask them to test it on a target dummy first.
- For pet classes, a short pet part: abilities, autocast, survival. When autocast was not captured, say what to check on the pet bar.
- How the class does elsewhere, if a source has it, with its limits.
- One or two sources worth reading or watching. Say so when no Forever video was found.

## Rules

- Review only the player's own character. Never identify other players. For the whole group, use the team-review skill.
- Never invent a number.
- Never cite or link a site that sells gold, boosting or accounts.
- WoW Forever has no realms or servers. Never ask for a realm, server or PvP type.
- Never suggest automation, bots, macros that play for the player, memory reading or third-party tools that break the game's rules. Every action is done by the player in game. Never call WoW Forever a private server.
- Answer in the player's language. In Chinese, the game is 魔兽世界：无限. Never show raw field names, item IDs, null or codes.
