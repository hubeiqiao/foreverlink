-- One chat line at the moment a question to the AI helps. Its link opens a small box with the question
-- selected, ready to copy. All that leaves the game is a count per day and kind: lines shown and links opened.
-- A moment is worth a line when the player has a question right then, has their hands free, and can still act on the answer.
-- Never in combat, during an encounter or on the way into an instance, and nothing before the client is installed.

local _, addon = ...
if type(addon) ~= "table" or not addon.newBox then return end

-- PER_DAY is for the quiet moments together, one of each and GAP seconds apart. A wipe has its own limit: the first and the third on a boss.
-- A click shows that a line helps, so only ignoring one ends it: on QUIET_IGNORED days in a row, or on WIPE_IGNORED for a wipe.
local PER_DAY, WIPES_PER_DAY, QUIET_IGNORED, WIPE_IGNORED, GAP = 2, 2, 3, 5, 1200
local ARRIVAL = 30 -- seconds after entering an instance without a line
local MAX_LEVEL, MAX_SKILL = 60, 300
-- When two wait for the end of combat, the first wins: what holds the player up now goes before what can wait.
local ORDER = { "log", "wipe", "lost", "stuck", "fight", "improve", "sell", "cap", "level", "quests", "craft", "week" }
local INSIDE = { log = true, wipe = true, lost = true } -- worth a line inside an instance. The others wait until the player is out
-- The kinds that are counted. "off" is the player switching suggestions off. 0.4.86 was the last version to show "reward" and "bags":
-- their counts of the last days still go out, and the cloud keeps knowing them.
local USED = { "off", "reward", "bags" }
for _, kind in ipairs(ORDER) do USED[#USED + 1] = kind end
local COUNTED = { lost = "wipe" } -- the leader's line and a member's are one kind
local QUESTION = { lost = "fight", cap = "improve" } -- a member asks about their own play
local ONCE = { log = true } -- the combat log may be off on purpose: say it a single time
local LINK = "|Haddon:ForeverLink:%s|h|cff66ccff[%s]|r|h"
-- Each kind: its plain line, then lines with what the addon knows about this moment.
local TEXT = {
  zh = {
    prefix = "|cff88ccffForeverLink|r：", title = "问 ChatGPT 等 AI", paste = "，再粘贴给 ChatGPT 等 AI",
    link = "点这里复制问题", ask = "%s，问 ChatGPT 等 AI。",
    lost = { "灭团了。下一把你能改什么？", boss = "打%s灭团了。下一把你能改什么？", again = "打%s灭了 %d 次。下一把你能改什么？" },
    fight = { "团打完了，哪里还能打得更好？", raid = "从%s回来了，哪里还能打得更好？" },
    sell = { "今天卖什么划算？", scan = "扫描好了，价格是新的。现在卖什么划算？" },
    improve = { "有装备没附魔，先补什么？", one = "%s没附魔，先补什么？", more = "%s和另外 %d 件没附魔，先补什么？" },
    quests = { "接了不少任务，先做哪个？", count = "刚接了 %d 个任务，先做哪个、怎么走最顺？" },
    stuck = { "连死两次了，换个打法还是换个地方？", zone = "在%s连死两次了，换个打法还是换个地方？" },
    level = { "升级了，天赋怎么点，接下来去哪练？", at = "%d 级了，天赋怎么点，接下来去哪练？" },
    cap = { "满级了！接下来先补什么？" },
    craft = { "专业怎么练最省钱？", skill = "%s %d 点了，怎么到 300 最省钱？" },
    week = { "新的一周：团本、周常、专业冷却，先做哪个？" },
    log = { "战斗记录没开，BOSS 战里 AI 最多只能看到你自己的数据。", link = "点这里打开" },
    off = "不想看这类提醒，可以在 /flk settings 里关掉。",
    logOn = "战斗记录刚才关着，已经打开。",
    logOff = "战斗记录已被关掉，不会再自动打开。想再开，去 /flk settings。",
  },
  en = {
    prefix = "|cff88ccffForeverLink|r: ", title = "Ask ChatGPT or another AI", paste = ", then paste it into ChatGPT or another AI",
    link = "Copy the question", ask = " %s for ChatGPT or another AI.",
    wipe = { "Wiped. What went wrong?", boss = "Wiped on %s. What went wrong?", again = "Wiped on %s %d times. What went wrong?" },
    lost = { "Wiped. What can you change?", boss = "Wiped on %s. What can you change?", again = "Wiped on %s %d times. What can you change?" },
    fight = { "Raid done. What could go better?", raid = "Back from %s. What could go better?" },
    sell = { "What is worth selling today?", scan = "Scan done. What is worth selling now?" },
    improve = { "Some gear has no enchant. What to fix first?", one = "%s has no enchant. What to fix first?",
      more = "%s and %d more have no enchant. What to fix first?" },
    quests = { "New quests. Which first?", count = "%d new quests. Which first, and what route?" },
    stuck = { "Died twice. Fight differently, or go elsewhere?", zone = "Died twice in %s. Fight differently, or go elsewhere?" },
    level = { "Level up. Which talents, and where next?", at = "Level %d. Which talents, and where next?" },
    cap = { "Max level! What to improve first?" },
    craft = { "What is the cheapest way to level this?", skill = "%s is at %d. What is the cheapest way to 300?" },
    week = { "A new week: raids, weekly quests or cooldowns first?" },
    log = { "Combat logging is off, so AI sees at most your own numbers from boss fights.", link = "Turn it on" },
    off = "To turn these suggestions off: /flk settings.",
    logOn = "Combat logging was off. It is on now.",
    logOff = "Combat logging was switched off, so ForeverLink will leave it off. To turn it back on: /flk settings.",
  },
}

local function safe(fn, ...)
  if type(fn) ~= "function" then return end
  local ok, a, b = pcall(fn, ...)
  if ok then return a, b end
end
local function secret(value) return issecretvalue and issecretvalue(value) end
-- A name fit for a chat line. Nil if the client hides it or it has codes of its own.
local function plain(name)
  if not secret(name) and type(name) == "string" and name ~= "" and #name <= 96 and not name:find("[|%c]") then return name end
end

-- Counts for the last USE_DAYS days (UTC). They are sent whole each time, so a repeat changes nothing on the server.
local USE_DAYS = 3
local function sendUse()
  local use = ForeverLinkDB.hintUse
  if type(use) ~= "table" or not addon.sendHintUse then return end
  local today, rows = math.floor(time() / 86400), {}
  for day in pairs(use) do
    if type(day) ~= "number" or day <= today - USE_DAYS or day > today then use[day] = nil end
  end
  for day = today - USE_DAYS + 1, today do
    for _, kind in ipairs(USED) do
      local one = use[day] and use[day][kind]
      if one then rows[#rows + 1] = { day, kind, one[1], one[2] } end
    end
  end
  if rows[1] then pcall(addon.sendHintUse, rows) end
end
local function count(kind, opened)
  if type(ForeverLinkDB.hintUse) ~= "table" then ForeverLinkDB.hintUse = {} end
  local use, today = ForeverLinkDB.hintUse, math.floor(time() / 86400)
  use[today] = use[today] or {}
  local one = use[today][kind] or { 0, 0 }
  use[today][kind] = one
  local i = opened and 2 or 1
  one[i] = math.min(one[i] + 1, 999)
  sendUse()
end

local function enabled() return type(ForeverLinkDB) == "table" and not ForeverLinkDB.hintsOff end
function addon.hintsEnabled(value)
  if value ~= nil then
    if not value and enabled() then count("off") end
    ForeverLinkDB.hintsOff = not value or nil
    -- Switched on by hand: lines that had stopped after being ignored come back.
    if value and type(ForeverLinkDB.hints) == "table" then ForeverLinkDB.hints.kinds = nil end
  end
  return enabled()
end

local function words()
  local guide = ForeverLinkGuideText()
  return TEXT[guide.lang], guide
end

---------------------------------------------------------------------------
-- Limits
---------------------------------------------------------------------------
local function record(kind)
  local all = ForeverLinkDB.hints
  if type(all) ~= "table" then all = {}; ForeverLinkDB.hints = all end
  local today = date("%Y-%m-%d")
  if all.day ~= today then all.day, all.today = today, 0 end
  all.kinds = all.kinds or {}
  kind = COUNTED[kind] or kind
  local one = all.kinds[kind]
  if not one then one = { ignored = 0 }; all.kinds[kind] = one end
  return all, one
end

local waiting, notices, noticed = {}, {}, {}
local lastAt
local pull, arrived -- the encounter going on, and when the player came into this instance
local function place() return select(2, safe(GetInstanceInfo)) end

local function show(kind, about)
  local all, one = record(kind)
  local wipe = (COUNTED[kind] or kind) == "wipe"
  local again = one.day == all.day
  if one.ignored >= (ONCE[kind] and 1 or wipe and WIPE_IGNORED or QUIET_IGNORED) and not again then return end
  if wipe then
    one.shown = again and one.shown or 0
    if one.shown >= WIPES_PER_DAY then return end
    one.shown = one.shown + 1
  elseif again or not ONCE[kind] and (all.today >= PER_DAY or lastAt and GetTime() - lastAt < GAP) then return
  elseif not ONCE[kind] then all.today = all.today + 1 end
  if not ONCE[kind] then lastAt = GetTime() end
  if not again then one.day, one.ignored = all.day, one.ignored + 1 end
  local t = words()
  local line = t[kind][about.line] and string.format(t[kind][about.line], about[1], about[2]) or t[kind][1]
  local link = string.format(LINK, about.id and kind .. ":" .. about.id or kind, t[kind].link or t.link)
  print(t.prefix .. line .. (ONCE[kind] and " " .. link or string.format(t.ask, link)))
  count(kind)
  if not all.told and not ONCE[kind] then
    all.told = true
    print(t.prefix .. t.off)
  end
  return true
end

local function flush()
  if safe(InCombatLockdown) then return end
  -- A dead player is out of combat while the others fight on. An encounter in the open world may never report its end.
  if pull and GetTime() - pull.at < 1200 then return end
  local outside = place() == "none"
  if not outside and arrived and GetTime() - arrived < ARRIVAL then return end
  local due, said = waiting, notices
  waiting, notices = {}, {}
  for _, key in ipairs(said) do
    local t = words()
    print(t.prefix .. t[key])
  end
  if not enabled() then return end
  if not outside then
    for kind, about in pairs(due) do if not INSIDE[kind] then waiting[kind] = about end end
  end
  for _, kind in ipairs(ORDER) do
    if due[kind] and (outside or INSIDE[kind]) and show(kind, due[kind]) then return end
  end
end

-- `line` names the text to use, and the values after it go into that text.
local function hint(kind, line, a, b, id)
  -- Without EventRegistry the client can't deliver a click on an addon link, so there is nothing to offer.
  if not (enabled() and ForeverLinkGuideText().installed and EventRegistry) then return end
  waiting[kind] = { line = line, a, b, id = id }
  flush()
end

-- A plain statement about something the addon did, once per session.
function addon.notice(key)
  if noticed[key] or not ForeverLinkGuideText().installed then return end
  noticed[key] = true
  notices[#notices + 1] = key
  C_Timer.After(1, flush) -- a boss pull is reported a moment before combat starts
end

---------------------------------------------------------------------------
-- The link and its box
---------------------------------------------------------------------------
local window
local crafts = {} -- names of the professions offered since login, by skill line
local function open(kind, id)
  local t, guide = words()
  if not window then
    window = addon.newWindow("ForeverLinkQuestion", 440, 150, t.title)
    addon.newBox(window, window, 396):SetPoint("TOPLEFT", 22, -40)
    window.hint:SetText(guide.copy .. t.paste)
  end
  local craft = kind == "craft" and crafts[id]
  window.box.value = craft and string.format(guide.questions.craftOf, craft) or guide.questions[QUESTION[kind] or kind]
  window.box:SetText(window.box.value)
  window:Show()
  window:Raise()
  window.box:SetCursorPosition(0)
  window.box:SetFocus()
  window.box:HighlightText()
end

-- The client hands every "addon" link to this event, so Blizzard's link code stays unhooked and
-- links of other addons are left alone.
if EventRegistry then
  EventRegistry:RegisterCallback("SetItemRef", function(_, link)
    if type(link) ~= "string" then return end
    local kind, id = link:match("^addon:ForeverLink:(%a+):?(%d*)$")
    if not kind or type(TEXT.en[kind]) ~= "table" then return end
    -- Chat keeps old links. One may name a question this client does not offer.
    if kind ~= "log" and not ForeverLinkGuideText().questions[QUESTION[kind] or kind] then return end
    local _, one = record(kind)
    one.ignored = 0
    if enabled() then count(kind, true) end
    if kind == "log" then
      noticed.logOn = nil
      if addon.combatLogEnabled then addon.combatLogEnabled(true) end
    else open(kind, tonumber(id)) end
  end, addon)
end

---------------------------------------------------------------------------
-- Moments
---------------------------------------------------------------------------
-- Chest, feet, wrist, hands, back and main hand: the slots an enchanter can enchant.
local MAIN_SLOTS = { 5, 8, 9, 10, 15, 16 }

local function missingEnchant()
  local count, name = 0, nil
  for _, slot in ipairs(MAIN_SLOTS) do
    local link = safe(GetInventoryItemLink, "player", slot)
    local enchant = type(link) == "string" and not secret(link) and link:match("item:%d+:(%d*)[:|]")
    if enchant and (tonumber(enchant) or 0) == 0 then
      count, name = count + 1, name or plain(link:match("|h%[(.-)%]|h"))
    end
  end
  return count, name
end

-- Without the combat log a review misses the rest of the group. Say so when there is a fight to review, not on the way in.
-- A player who switched it off by hand was already told how to turn it back on.
local function review(kind, ...)
  if enabled() and addon.combatLogEnabled and not addon.combatLogEnabled() and not ForeverLinkDB.combatStopped then waiting.log = {} end
  hint(kind, ...)
end

local wipes, raided = {}, nil -- wipes on each boss since login, and the raid with a kill to look back on
local function reviewed(won)
  local fight = pull
  pull = nil
  local kind = fight and fight.place or place()
  -- After a kill the group moves on at once. The look back waits until the raid is over.
  if won then
    if kind == "raid" then raided = fight and fight.raid or true end
  elseif fight and (kind == "raid" or kind == "party") then
    -- A boss that resets seconds after the pull is not a wipe.
    if not fight.died and GetTime() - fight.at < 20 then return end
    local count = (wipes[fight.boss] or 0) + 1
    wipes[fight.boss] = count
    -- The first wipe raises the question. By the third the group is stuck, and there are pulls to compare.
    if count ~= 1 and count ~= 3 then return end
    local leads = safe(IsInRaid) and (safe(UnitIsGroupLeader, "player") or safe(UnitIsGroupAssistant, "player"))
    review(leads and ForeverLinkGuideText().questions.wipe and "wipe" or "lost",
      fight.name and (count > 1 and "again" or "boss"), fight.name, count)
  end
end

-- After the raid: out of it alive, and in a city, in an inn or without the group. A ghost on the way back is still raiding.
local function afterRaid()
  if not raided or place() ~= "none" or safe(UnitIsDeadOrGhost, "player") then return end
  if safe(IsInRaid) and not safe(IsResting) then return end
  local raid = raided
  raided = nil
  review("fight", raid ~= true and "raid", raid)
end

-- Before the raid, while an enchanter and the auction house are still near: grouped up, in a city or an inn.
-- Inside the raid it is too late to fix anything. Food is not checked, because nobody eats that early.
local prepared
local function beforeRaid()
  if not safe(IsInRaid) then prepared = nil; return end
  if prepared or place() ~= "none" or not safe(IsResting) then return end
  prepared = true
  C_Timer.After(5, function() -- item links are complete by then
    if not safe(IsInRaid) or place() ~= "none" then return end
    local count, name = missingEnchant()
    if count > 0 then hint("improve", name and (count > 1 and "more" or "one"), name, count - 1) end
  end)
end

local auction
local watched = {} -- kept here: a field on Blizzard's frame would taint it
local function watchOwnAuctions()
  for _, list in ipairs({ AuctionHouseFrame and AuctionHouseFrame.AuctionsFrame or false, AuctionatorCancellingFrame or false }) do
    if list and list.HookScript and not watched[list] then
      watched[list] = true
      list:HookScript("OnShow", function() if auction then auction.used = true end end)
    end
  end
end

local on = {}

-- Several quests from one place, and no more for a moment: the player is about to walk off.
local accepted = {}
function on.QUEST_ACCEPTED()
  local at = GetTime()
  accepted[#accepted + 1] = at
  C_Timer.After(20, function()
    if accepted[#accepted] ~= at then return end
    local recent = 0
    for _, t in ipairs(accepted) do if at - t < 600 then recent = recent + 1 end end
    if recent < 3 then return end
    accepted = {}
    if place() == "none" then hint("quests", "count", recent) end
  end)
end

-- Every tenth level, from the first talent: new zones and dungeons open, so the answer differs from the last one.
function on.PLAYER_LEVEL_UP(level)
  if type(level) ~= "number" or secret(level) or level < MAX_LEVEL and level % 10 ~= 0 then return end
  if level >= MAX_LEVEL then hint("cap") else hint("level", "at", level) end
end

-- A skill that rose while the window was open: this player is leveling the profession now.
local function craftSkill()
  local ui = C_TradeSkillUI
  if not ui or safe(ui.IsTradeSkillLinked) or safe(ui.IsTradeSkillGuild) then return end
  local base = safe(ui.GetBaseProfessionInfo)
  local rank = type(base) == "table" and base.skillLevel
  if type(rank) == "number" and not secret(rank) and rank > 0 then return rank, base.professionID, plain(base.professionName) end
end
local craft
function on.TRADE_SKILL_LIST_UPDATE()
  local rank, id, name = craftSkill()
  if not rank then return end
  if not craft or craft.id ~= id then craft = { id = id, name = name, from = rank } end
  craft.rank = rank
end
function on.TRADE_SKILL_CLOSE()
  local seen = craft
  craft = nil
  if not seen or seen.rank <= seen.from or seen.rank >= MAX_SKILL or place() ~= "none" then return end
  if seen.name and type(seen.id) == "number" then
    crafts[seen.id] = seen.name
    hint("craft", "skill", seen.name, seen.rank, seen.id)
  else hint("craft") end
end

-- The first login after the weekly reset: lockouts and weekly quests are open again.
local function newWeek()
  local left = safe(C_DateAndTime and C_DateAndTime.GetSecondsUntilWeeklyReset)
  if type(left) ~= "number" or secret(left) or left <= 0 or (safe(UnitLevel, "player") or 0) < MAX_LEVEL then return end
  local all, resets = record("week"), time() + left
  local before = all.week
  all.week = resets
  if before and resets - before > 86400 then hint("week") end
end
function on.ENCOUNTER_START(id, name)
  -- The raid's name is read now: a player who released may be outside when the fight ends.
  pull = { at = GetTime(), place = place(), boss = not secret(id) and id or 0, name = plain(name), raid = plain((safe(GetInstanceInfo))) }
end
function on.ENCOUNTER_END(_, _, _, _, success)
  reviewed(success == 1)
  C_Timer.After(1, flush) -- what waited for the end, if the player is out of combat already
end
local deaths = {}
function on.PLAYER_DEAD()
  if pull then pull.died = true; return end
  if place() ~= "none" then return end
  local at, zone = GetTime(), plain(safe(GetRealZoneText))
  if deaths.at and at - deaths.at < 900 then
    local same = zone and zone == deaths.zone
    deaths = {}
    hint("stuck", same and "zone", zone)
  else deaths = { at = at, zone = zone } end
end
function on.PLAYER_REGEN_ENABLED() C_Timer.After(1, flush) end
function on.AUCTION_HOUSE_SHOW()
  auction = auction or {}
  C_Timer.After(0, watchOwnAuctions) -- after the auction house and Auctionator have built their windows
end
function on.AUCTION_HOUSE_AUCTION_CREATED() if auction then auction.used = true end end
function on.AUCTION_HOUSE_CLOSED()
  local used = auction and auction.used
  auction = nil
  if used then hint("sell") end
end
-- A finished scan is the best moment: the prices are new and the auction house is still open. ForeverLink.lua calls this.
function addon.scanned() if auction then hint("sell", "scan") end end
local function moved() afterRaid(); beforeRaid() end
on.GROUP_ROSTER_UPDATE, on.PLAYER_UPDATE_RESTING = moved, moved
function on.PLAYER_ENTERING_WORLD(login)
  if login then
    C_Timer.After(30, newWeek) -- after the greetings of every other addon
    C_Timer.After(30, sendUse) -- counts of a session that ended before they were read
  end
  local here = place()
  -- Releasing outside after a wipe takes the player away before the client reports the end of the fight.
  if pull and pull.died and here == "none" then reviewed(false) end
  pull = nil
  arrived = here ~= "none" and GetTime() or nil
  if here ~= "raid" then beforeRaid() else prepared = true end -- back in the city with the same group, the raid is over
  C_Timer.After(here == "none" and 3 or ARRIVAL + 1, function() afterRaid(); flush() end)
end

local frame = CreateFrame("Frame")
frame:SetScript("OnEvent", function(_, event, ...) on[event](...) end)
for event in pairs(on) do pcall(frame.RegisterEvent, frame, event) end
