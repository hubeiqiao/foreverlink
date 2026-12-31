---
name: getting-started
description: Connect a new ForeverLink player and show what they can ask about their own WoW Forever character, starting from what was really captured. Use when ForeverLink is added but not connected, when its tools are missing, ask to sign in or fail with an authorization error, whatever the player asked, for example what should I sell or 我该卖什么. Also use when the player has just installed or connected ForeverLink, or asks what it can do, how to start or what to ask, for example 怎么用, 能做什么, 刚装好, 怎么连接. Not for a plain character overview.
---

# Getting started

## Check the connection

Call `character` with `view: "overview"`. It shows whether the connection works. If it cannot be called, asks to connect or sign in, or fails with an authorization error, go to “Not connected yet”. Do not try other tools first. Otherwise read the state in `feed.status` or in `notLive`:

- `waiting_for_first_save`: the AI is connected and the character has not arrived. Give every step in `playerSteps`, then invite the player to ask again.
- `live`, `game_closed`, `addon_silent` or `capture_stale`: continue, and say how old the data is.
- `companion_offline`: the data is from the last upload. Tell the player to start the ForeverLink helper on the computer where they play. If they reinstalled ForeverLink or moved to another computer, tell them to reconnect ForeverLink in this AI app. Then continue with what was saved.
- `no_live_data`: a character linked from the official Armory has gear, talents, stats and professions. Bags, gold, auctions, quests and boss fights need the ForeverLink addon and helper from https://wowforeverlink.com on the computer where they play. The game does not let addons use the internet, so the helper sends what the addon records. Offer only upgrades and raid readiness, both from gear and talents alone and without prices. When the player wants the rest, give every step in `playerSteps`.

## Not connected yet

This needs no tool. Nothing is broken, so never say that something failed, and never guess what the character has.

1. Start with one sentence that fits the question and says why connecting helps. For “what should I sell?”: “I can work that out from your own recipes, stock and auction prices as soon as ForeverLink is connected.” For “what can you do?”: “I can read your own gear, bags, gold, quests and boss fights, so you never have to type them in.” Say it once.
2. Give the steps for the computer where they play, in the player's language. They are the same on Windows and Mac:
   1. Install ForeverLink: open https://wowforeverlink.com on that computer and follow the steps for Windows or Mac. This takes a few minutes and also installs the game addon. Skip this if ForeverLink (formerly ForeverLink Pairing) is already on the desktop.
   2. If World of Warcraft is open, quit it fully. Start it and log in to your character. Press Enter, type /reload and press Enter again.
   3. Come back to this chat and click Connect for ForeverLink. No Connect button here? Open this app's settings, find ForeverLink in the list of plugins, apps or connectors, and click Connect there.
   4. In the page that opens, click Approve on this computer. Choose the line with your character's name and click Allow and connect.
   5. It worked when your browser returns to this app. Ask the same question again. The answer then names your character. If bags or gold are still missing, wait 5 minutes and ask once more.
3. Add only what fits the player:
   - On a phone: do steps 1 and 2 on the computer and step 3 on the phone. Then double-click ForeverLink (formerly ForeverLink Pairing) on the computer’s desktop, click Connect another AI if shown, then Get pairing code, and enter the code on the page on the phone. Click Continue, then Allow read access.
   - The browser shows an error page after Approve on this computer: ForeverLink is not running. Double-click ForeverLink (formerly ForeverLink Pairing) on the desktop, go back to the page, reload it and click Approve on this computer again.
   - No addon, or not at the computer now: click Connect and use “No addon? Use your Armory character”. Enter the name and surname and choose US or EU. The character must be level 10 or higher and logged out. This gives gear, talents, stats and professions, but no bags, gold, quests, auctions or boss fights. It does not work for characters in China.

In Chinese, the buttons are 连接, 在这台电脑上批准, 允许并连接, 连接其他 AI, 获取配对码, 继续, 允许读取 and 没装插件？使用英雄榜角色. Call the desktop shortcut ForeverLink（旧版叫 ForeverLink Pairing）. The site is https://wowforeverlink.com/zh. Pairing codes go only on the ForeverLink page. Never ask for one in chat.

## Show it works, then offer the uses

1. One or two sentences about their own character: level, class, and one fact worth knowing. Take it from their latest boss fight (`combat` with `view: "encounters"` and `limit: 1`) when there is one, otherwise from gear or gold. This proves that the connection works.
2. Offer these as a numbered list, in the player's language. Put the fight review first when a fight was captured, otherwise upgrades. The player can reply with a number, and it always means this list, so leave out any menu a tool returns.
   - What to craft and sell, from my professions and stock
   - What to buy and resell between the two auction houses
   - Review my last boss fight against the best way to play my class
   - What to upgrade next, with enchants, food and potions, and what it costs
   - Why my group wiped, and what to change next pull
   - Am I ready for the next raid?
3. When the player picks one, start it at once with the matching skill. Do not explain the skill, and do not ask for anything a tool can read.

If something was not captured yet, name the one step in game that records it: open the bank, open the profession window, open the auction house, or finish one boss fight. When it needs another addon, name that addon. Never list more than two steps.

## Rules

- Keep it short enough to read on a phone. No feature tour and no setup steps that are already done.
- Only the player's own character.
- Never cite or link a site that sells gold, boosting or accounts.
- WoW Forever has no realms or servers. Never ask for a realm, server or PvP type.
- Never suggest automation, bots, auto-trading or memory reading. ForeverLink only reads and cannot play the game. Never call WoW Forever a private server.
- In Chinese, the game is 魔兽世界：无限.
