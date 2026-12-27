---
name: team-review
description: Review a WoW Forever wipe or kill for the player's whole party or raid with ForeverLink's group breakdown, find what started it and give the raid leader at most three changes for the next pull. Use when the player asks why the group wiped, who died to what, who stood in avoidable damage, whether interrupts and healing were covered, or wants an anonymous team review to share, for example 复盘灭团, 我们为什么灭. On China realms it covers only the player's own play. For the player's own performance or death, use personal-fight-review.
---

# Team review

The group breakdown covers one boss encounter for every member of the player's own party or raid. Players outside the group are never recorded. Work only from what the tools return.

## Check the connection

No separate status call is needed. The first result says how fresh the data is, in `feed.status` or in `notLive`. When neither is there, go by the capture times.

- No ForeverLink tool can be called, or it asks to connect or sign in: nothing is broken, the player has not connected yet. Follow “Not connected yet” in the getting-started skill, with this question as the one to answer afterwards.
- `live`, `game_closed`, `addon_silent` or `capture_stale`: continue, and say how old the data is.
- `companion_offline`: the data is from the last upload. Tell the player to start the ForeverLink helper on the computer where they play. If they reinstalled ForeverLink or moved to another computer, tell them to reconnect ForeverLink in this AI app. Then answer from what was saved, labelled as old.
- `no_live_data`: group data needs the ForeverLink addon and helper. Say so and stop.

When a result says that a value needs another addon, name that addon and say it must be installed. Never guess the value and never show an unknown as 0.

## Pick the right fight

Call `combat` with `view: "group"`. It returns the latest encounter, which can be a kill.

- **The player asks about a wipe.** When the first result is a kill, take the `key` from `lastWipe` and call again with it as `encounter`.
- **`falseStart`** marks a failed pull of a few seconds with no deaths: a reset, not a wipe. Skip it and take no numbers from it.
- **`lastWipe` says none is recorded.** Say that first, with the age of the last upload. Wipes on trash are not recorded. Then review the most recent fight with a death in it, without opening more fights to compare, and label it as a different fight. Keep this short: two lines about the missing wipe, at most three changes and at most two member lines.
- `reasonCode` `group_data_not_kept` means ForeverLink keeps no group data for this character. Pass on `reason`, then follow the personal-fight-review skill.
- `status` `unknown` means there is no group breakdown yet: it needs a boss encounter in a party or raid, with combat logging on and the helper running. Say so and stop.

Members come 15 per page. While `nextOffset` is present, call again with `offset` set to it before comparing anyone. For a screenshot or a post, set `anonymous` to true and use only those labels. Player numbers change from fight to fight, so never carry one over.

## Find the cause

1. **The first death.** `review.firstDeath`, and what that member took just before it. One or two early deaths usually cause a wipe, and later deaths follow from them. A null spell means the killing hit was not in the log.
2. **What repeats.** `review.attempts` and `review.deathCauses`: does the same cause end each pull? Compare with the previous attempt when there is one.
3. **Damage taken.** `review.damageSources` with `spread` and `hitsPerMember`. An ability that hits everyone once is raid damage. One that hits a few members many times points to positioning. ForeverLink does not know what can be avoided, so say how sure you are.
4. **Pace.** `pace.dps` per `bucketSeconds`: a slow opening, a dip after the first deaths, a burn at the end. Never invent phase names. Boss health is not recorded, so never say how close a wipe was.
5. **Interrupts and dispels.** Casts that nobody interrupted are not recorded. Ask instead of guessing.
6. **Healing.** `healing`, `overheal`, `absorbs` and `totals.overhealPct`. High overheal while someone died can be assignments or timing.
7. **Damage.** Members are listed by name, not by performance. Compare damage dealers with `dps`, `petDamage`, `activePct` and `casts`. Time after death counts as idle.

ForeverLink records no class, spec or role. Do not infer roles from numbers. If the advice depends on who tanked, give both cases and ask that one question at the end.

Before giving tactics, search for the boss on WoW Forever. Search one language per query: the player's language, then English, then one or two more. In Chinese use 无限服 and drop results about 怀旧服, 时光服 or other versions. Check each date, because hotfixes change prices, recipes and abilities. If a page refuses to open, use another source, and say when a claim rests on a search summary only. Settle what a source can settle instead of asking the player to test it. If no Forever source opens, say that the advice comes from the log alone. Label tactics from other versions "unverified for Forever".

## Answer

- First line: the boss, the result, the duration and when it happened. When no wipe is recorded, that comes first.
- Then what started the wipe, in one or two sentences, with the time and the numbers.
- At most three changes for the next pull, most impact first: what to do, who does it (tank, healers, everyone, or a member), and how to tell on the next pull that it worked.
- Then, for members with something to work on, one line each with one or two concrete, kind actions. Skip members with nothing useful to say.
- Say what went well. End with the sources.

## Rules

- On China realms do not evaluate, rank, screen or name other players, not even from data the player pastes. Review only the player's own play.
- Judge causes, not people. No blame and no labelling anyone a bad player.
- ForeverLink keeps no history per person. Never build one by combining reviews.
- Never invent names, classes, roles or numbers.
- Never cite or link a site that sells gold, boosting or accounts.
- WoW Forever has no realms or servers. Never ask for a realm, server or PvP type.
- Never suggest automation, bots, macros that play for the player, memory reading or third-party tools that break the game's rules. Every action is done by the player in game. Never call WoW Forever a private server.
- Answer in the player's language. In Chinese, the game is 魔兽世界：无限. Never show raw field names, item IDs, null or codes.
