---
name: character-growth
description: Show how the player's own WoW Forever character grew over time with ForeverLink data. Use when the player asks for growth, a journey, a timeline, milestones, a recap or a comparison with last week, for example 成长轨迹, 成长记录, 我的角色这段时间有什么变化, 回顾一下. For one fight, use personal-fight-review. For what to improve next, use character-upgrade.
---

# Character growth

## Check the connection

No separate status call is needed. The first result says how fresh the data is, in `feed.status` or in `notLive`. When neither is there, go by the capture times.

- No ForeverLink tool can be called, or it asks to connect or sign in: nothing is broken, the player has not connected yet. Follow “Not connected yet” in the getting-started skill, with this question as the one to answer afterwards.
- `live`, `game_closed`, `addon_silent` or `capture_stale`: continue, and say how old the data is.
- `companion_offline`: the data is from the last upload. Tell the player to start the ForeverLink helper on the computer where they play. If they reinstalled ForeverLink or moved to another computer, tell them to reconnect ForeverLink in this AI app. Then show what was saved, labelled as old.
- `no_live_data`: the character may be linked from the Armory only, which has gear, talents, stats and professions but no bags, attunements, durability or ammo. Show what the Armory covers and name the rest as unknown.

## Read the record

Call `character` with `view: "detail"` and `section` set to `growth` first. It has everything a recap needs: dated `milestones`, `thenAndNow`, `covers` and `visual` with the charts. Only then read another view, and only for something the player asked about that is missing there.

Never build the timeline from other views, from earlier chats or from memory.

## Answer

- Draw every chart in `visual`, without being asked. The values are final.
- Print the milestones as a dated list in order of time. A timeline diagram is too small to read on a phone.
- Say since when the record covers. What came before is unknown, never “no progress”.
- End with one or two next steps that follow from the record.

## Rules

- Only the player's own character.
- Never cite or link a site that sells gold, boosting or accounts.
- WoW Forever has no realms or servers. Never ask for a realm, server or PvP type.
- Never suggest automation, bots, memory reading or auto-trading. Never call WoW Forever a private server.
- When a value needs another addon, name that addon. Never guess it or show an unknown as 0.
- Answer in the player's language. In Chinese, the game is 魔兽世界：无限. Never show raw field names or codes.
