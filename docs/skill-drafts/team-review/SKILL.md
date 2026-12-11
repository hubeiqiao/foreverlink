---
name: team-review
description: Review one WoW Forever (魔兽世界：无限) boss encounter for the player's whole party or raid with ForeverLink's combat → group view, and give each member a short, constructive improvement list. Use when the player asks how the group or raid did on a boss, who died to what, who stood in avoidable damage, whether interrupts and dispels were covered, how healing was spread, or wants a shareable (anonymous) team review.
---

# Team review

ForeverLink's `combat` tool, `view: "group"`, returns one completed boss encounter broken down by member of the player's own party or raid. Players outside the group are never recorded. Work only from what the view returns.

## 1. Check the connection first

1. Call `character` with `view: "sources"`. Look at `feed.status`.
   - `companion_offline`: say the ForeverLink helper on their PC stopped reporting and the data is from its last capture. Ask them to start the helper again, or reconnect ForeverLink in this AI app if they reinstalled or moved computers. Then continue with the stored encounter if they want.
   - `game_closed` or `addon_silent`: the stored encounters are still usable; mention that new pulls will appear after the combat log flushes.
2. Call `combat` with `view: "group"`. It defaults to the latest encounter. To review another, take its `key` from `otherEncounters` or from `combat` → `encounters` and pass it as `encounter`.
3. If `status` is `unknown`: there is no group breakdown yet. It needs a boss encounter in a party or raid, combat logging on (ForeverLink turns it on inside dungeons and raids) and the helper running. Say so and stop.
4. Players come 15 per page. If `nextOffset` is present, call again with `offset: nextOffset` until you have everyone before ranking anyone.

## 2. Anonymous mode

If the player wants to share a screenshot or post the review, call with `anonymous: true`. Members become `Player 1..N` ordered by damage plus pet damage. Use only those labels in that answer, never names from an earlier call. `self: true` still marks the player's own row.

## 3. What to cover, in this order

1. **Overall pace.** `encounter.success`, `duration`, `totals.dps`, `totals.hps`. Read `pace.dps` (group damage per second per `bucketSeconds` window): a slow opening, a dip after the first deaths, a burn phase. Quote the windows, not invented phase names.
2. **Deaths and causes, in order.** `deaths` rows are `[at, player, spellId, name]`, first ten in time order. Separate the first one or two deaths (usually the real cause of a wipe) from deaths that followed. A `null` spell means the killing hit was not in the log.
3. **Avoidable damage.** `avoidable` lists creature abilities that hit at least two members, with total damage, hits and how many members were hit. Each member's `avoidable` rows are `[spellId, hits]`. ForeverLink does not know which abilities are avoidable: judge each one from what you know about the fight and say how sure you are. Raid-wide unavoidable damage hits everyone about once; an ability one or two members take far more often than the rest points to positioning. Name those members per ability.
4. **Interrupts and dispels.** Who interrupted what (`interrupted` rows are `[spellId, name, count]`) and how many dispels each member made. Point out casts nobody interrupted only when the data shows it (for example, damage taken from that cast); otherwise ask.
5. **Healing.** Effective `healing`, `overheal` and `absorbs` per member, `totals.overhealPct`. High overheal on one healer while another member died can mean assignments or timing; do not call it a mistake without context.
6. **DPS outliers.** ForeverLink records no class, spec or role. Do not infer roles from numbers alone: a low-damage member may be a tank or healer. Ask the player who tanked and healed, or hedge ("if Name was on damage, …"). Compare damage dealers with each other, use `activePct` (time after death counts as idle) and `casts`, and note `petDamage` for pet classes. `totals.unattributedPetDamage` is pet damage whose owner was never seen.

## 4. Per-person improvement list

End with a prioritised list: one line per member who has something to work on, most impactful first (deaths that caused a wipe, repeated avoidable hits, long idle stretches, missed interrupts). Use names, or `Player N` in anonymous mode. Give each person one or two concrete, kind actions. Mention what went well too. Skip members with nothing useful to say rather than padding.

## 5. Rules

- Tone: constructive and specific, like a helpful raid leader. No blame, no ranking people as bad players.
- WoW Forever has no realms or servers. Never ask about realm, server or PvP/PvE type.
- WoW Forever is not Classic Era. Boss mechanics, spell ranks and tactics from Classic Era guides may differ: label that guidance as unverified for Forever and prefer Forever blue posts, hotfix notes and the player's own observations.
- Never suggest automation, botting, input scripts, memory reading or any third-party tool that plays the game. Addons that use the normal UI API are fine.
- One encounter at a time. ForeverLink keeps no history per person across encounters; do not build one by combining reviews.
- Names belong to the player's group and stay in this conversation. Do not invent names, classes or numbers the view did not return.
