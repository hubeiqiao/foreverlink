-- One chat line at the moment a question to the AI helps. Its link opens a small box with the question
-- selected, ready to copy. All that leaves the game is a count per day and kind: lines shown and links opened.
-- A moment is worth a line when the player has a question right then, has their hands free, and can still act on the answer.
-- Never in combat, and nothing before the client is installed.

local _, addon = ...
if type(addon) ~= "table" or not addon.newBox then return end

-- PER_DAY is for the quiet moments together, one of each and GAP seconds apart. A wipe has its own limit: the first and the third on a boss.
-- A click shows that a line helps, so only ignoring one, on MAX_IGNORED days in a row, ends it.
local PER_DAY, WIPES_PER_DAY, MAX_IGNORED, GAP = 3, 3, 5, 600
local MAX_LEVEL, MAX_SKILL = 60, 300
-- When two wait for the end of combat, the first wins: what holds the player up now goes before what can wait.
local ORDER = { "log", "wipe", "lost", "reward", "bags", "stuck", "fight", "improve", "sell", "cap", "level", "quests", "craft", "week" }
local USED = { "off" } -- the kinds that are counted. "off" is the player switching suggestions off
for _, kind in ipairs(ORDER) do USED[#USED + 1] = kind end
local COUNTED = { lost = "wipe" } -- the leader's line and a member's are one kind
local QUESTION = { lost = "fight", cap = "improve" } -- a member asks about their own play
local ONCE = { log = true } -- the combat log may be off on purpose: say it a single time
local LINK = "|Haddon:ForeverLink:%s|h|cff66ccff[%s]|r|h"
local TEXT = {
  zh = {
    prefix = "|cff88ccffForeverLink|r：", title = "问 AI", paste = "，再粘贴给 AI",
    lost = { "灭团了？%s，让 AI 复盘这一把，看你能改什么。", "点这里复制问题" },
    fight = { "团打完了，哪里还能打得更好？%s，让 AI 复盘。", "点这里复制问题" },
    sell = { "今天卖什么划算？%s，让 AI 看卖多少、挂多少钱。", "点这里复制问题" },
    improve = { "要打团了，装备补给还缺什么？%s，让 AI 算好每项花多少金。", "点这里复制问题" },
    reward = { "奖励选哪个？%s，让 AI 和你身上的装备比。", "点这里复制问题" },
    quests = { "接了不少任务，先做哪个？%s，让 AI 排条顺路的路线。", "点这里复制问题" },
    stuck = { "连死两次了？%s，让 AI 看怎么打，或者换哪里。", "点这里复制问题" },
    bags = { "背包满了？%s，让 AI 看哪些能卖、能扔、该留。", "点这里复制问题" },
    level = { "升级了，怎么练更快？%s，让 AI 看天赋、buff 和药剂。", "点这里复制问题" },
    cap = { "满级了！接下来先补什么？%s，让 AI 排个顺序。", "点这里复制问题" },
    craft = { "专业怎么练最省钱？%s，让 AI 算好要买多少材料。", "点这里复制问题" },
    week = { "新的一周开始了，先做什么？%s，让 AI 排好。", "点这里复制问题" },
    log = { "战斗记录没开，AI 没法复盘 BOSS 战。%s", "点这里打开" },
    off = "不想看这类提醒，可以在 /flk settings 里关掉。",
    logOn = "战斗记录刚才关着，已经打开。",
    logOff = "战斗记录已被关掉，不会再自动打开。想再开，去 /flk settings。",
  },
  en = {
    prefix = "|cff88ccffForeverLink|r: ", title = "Ask your AI", paste = ", then paste it into your AI",
    wipe = { "Wiped? %s and let your AI find out why.", "Copy the question" },
    lost = { "Wiped? %s and let your AI review what you can change.", "Copy the question" },
    fight = { "Raid done. What could go better? %s and let your AI review it.", "Copy the question" },
    sell = { "What is worth selling today? %s and let your AI pick amounts and prices.", "Copy the question" },
    improve = { "Is your gear and food ready? %s and let your AI price what is missing.", "Copy the question" },
    reward = { "Which reward? %s and let your AI compare them with your gear.", "Copy the question" },
    quests = { "New quests: which first? %s and let your AI plan a route.", "Copy the question" },
    stuck = { "Died twice? %s and let your AI find a better way, or place.", "Copy the question" },
    bags = { "Bags full? %s and let your AI sort what to sell, drop or keep.", "Copy the question" },
    level = { "Level up. How to go faster? %s and let your AI check talents and buffs.", "Copy the question" },
    cap = { "Max level! What comes first? %s and let your AI set the order.", "Copy the question" },
    craft = { "Cheapest way to level this? %s and let your AI list the materials.", "Copy the question" },
    week = { "A new week. What comes first? %s and let your AI plan it.", "Copy the question" },
    log = { "Combat logging is off, so your AI can’t review boss fights. %s", "Turn it on" },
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

local function show(kind)
  local all, one = record(kind)
  local wipe = (COUNTED[kind] or kind) == "wipe"
  local again = one.day == all.day
  if one.ignored >= (ONCE[kind] and 1 or MAX_IGNORED) and not again then return end
  if wipe then
    one.shown = again and one.shown or 0
    if one.shown >= WIPES_PER_DAY then return end
    one.shown = one.shown + 1
  elseif again or not ONCE[kind] and (all.today >= PER_DAY or lastAt and GetTime() - lastAt < GAP) then return
  elseif not ONCE[kind] then all.today = all.today + 1 end
  if not ONCE[kind] then lastAt = GetTime() end
  if not again then one.day, one.ignored = all.day, one.ignored + 1 end
  local t = words()
  print(t.prefix .. string.format(t[kind][1], string.format(LINK, kind, t[kind][2])))
  count(kind)
  if not all.told and not ONCE[kind] then
    all.told = true
    print(t.prefix .. t.off)
  end
  return true
end

local function flush()
  if safe(InCombatLockdown) then return end
  local due, said = waiting, notices
  waiting, notices = {}, {}
  for _, key in ipairs(said) do
    local t = words()
    print(t.prefix .. t[key])
  end
  if not enabled() then return end
  for _, kind in ipairs(ORDER) do
    if due[kind] and show(kind) then return end
  end
end

local function hint(kind)
  -- Without EventRegistry the client can't deliver a click on an addon link, so there is nothing to offer.
  if not (enabled() and ForeverLinkGuideText().installed and EventRegistry) then return end
  waiting[kind] = true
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
local function open(kind)
  local t, guide = words()
  if not window then
    window = addon.newWindow("ForeverLinkQuestion", 440, 150, t.title)
    addon.newBox(window, window, 396):SetPoint("TOPLEFT", 22, -40)
    window.hint:SetText(guide.copy .. t.paste)
  end
  window.box.value = guide.questions[QUESTION[kind] or kind]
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
    local kind = type(link) == "string" and link:match("^addon:ForeverLink:(%a+)$")
    if not kind or type(TEXT.en[kind]) ~= "table" then return end
    -- Chat keeps old links. One may name a question this client does not offer.
    if kind ~= "log" and not ForeverLinkGuideText().questions[QUESTION[kind] or kind] then return end
    local _, one = record(kind)
    one.ignored = 0
    if enabled() then count(kind, true) end
    if kind == "log" then
      noticed.logOn = nil
      if addon.combatLogEnabled then addon.combatLogEnabled(true) end
    else open(kind) end
  end, addon)
end

---------------------------------------------------------------------------
-- Moments
---------------------------------------------------------------------------
-- Chest, feet, wrist, hands, back and main hand: the slots an enchanter can enchant.
local MAIN_SLOTS = { 5, 8, 9, 10, 15, 16 }

local function missingEnchant()
  for _, slot in ipairs(MAIN_SLOTS) do
    local link = safe(GetInventoryItemLink, "player", slot)
    local enchant = type(link) == "string" and not secret(link) and link:match("item:%d+:(%d*)[:|]")
    if enchant and (tonumber(enchant) or 0) == 0 then return true end
  end
end

local function place() return select(2, safe(GetInstanceInfo)) end

local pull
local wipes, raided = {}, nil -- wipes on each boss since login, and whether this raid has a kill to look back on
local function reviewed(won)
  local fight = pull
  pull = nil
  local kind = fight and fight.place or place()
  -- After a kill the group moves on at once. The look back waits until the raid is over.
  if won then raided = raided or kind == "raid"
  elseif fight and (kind == "raid" or kind == "party") then
    -- A boss that resets seconds after the pull is not a wipe.
    if not fight.died and GetTime() - fight.at < 20 then return end
    local count = (wipes[fight.boss] or 0) + 1
    wipes[fight.boss] = count
    -- The first wipe raises the question. By the third the group is stuck, and there are pulls to compare.
    if count ~= 1 and count ~= 3 then return end
    local leads = safe(IsInRaid) and (safe(UnitIsGroupLeader, "player") or safe(UnitIsGroupAssistant, "player"))
    hint(leads and ForeverLinkGuideText().questions.wipe and "wipe" or "lost")
  end
end

-- After the raid: out of it alive, and in a city, in an inn or without the group. A ghost on the way back is still raiding.
local function afterRaid()
  if not raided or place() ~= "none" or safe(UnitIsDeadOrGhost, "player") then return end
  if safe(IsInRaid) and not safe(IsResting) then return end
  raided = nil
  hint("fight")
end

-- Before the raid, while an enchanter and the auction house are still near: grouped up, in a city or an inn.
-- Inside the raid it is too late to fix anything. Food is not checked, because nobody eats that early.
local prepared
local function beforeRaid()
  if not safe(IsInRaid) then prepared = nil; return end
  if prepared or place() ~= "none" or not safe(IsResting) then return end
  prepared = true
  C_Timer.After(5, function() -- item links are complete by then
    if safe(IsInRaid) and place() == "none" and missingEnchant() then hint("improve") end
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

-- Which reward: the window is open and the choice is final.
function on.QUEST_COMPLETE() if (safe(GetNumQuestChoices) or 0) > 1 then hint("reward") end end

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
    if place() == "none" then hint("quests") end
  end)
end

function on.UI_ERROR_MESSAGE(_, message)
  if type(message) == "string" and not secret(message) and message == ERR_INV_FULL then hint("bags") end
end

function on.PLAYER_LEVEL_UP(level)
  if type(level) ~= "number" or secret(level) or level < 10 then return end -- no talents before 10
  hint(level >= MAX_LEVEL and "cap" or "level")
end

-- A skill that rose while the window was open: this player is leveling the profession now.
local function craftSkill()
  local ui = C_TradeSkillUI
  if not ui or safe(ui.IsTradeSkillLinked) or safe(ui.IsTradeSkillGuild) then return end
  local base = safe(ui.GetBaseProfessionInfo)
  local rank = type(base) == "table" and base.skillLevel
  if type(rank) == "number" and not secret(rank) and rank > 0 then return rank, base.professionID end
end
local craft
function on.TRADE_SKILL_LIST_UPDATE()
  local rank, id = craftSkill()
  if not rank then return end
  if not craft or craft.id ~= id then craft = { id = id, from = rank } end
  craft.rank = rank
end
function on.TRADE_SKILL_CLOSE()
  local seen = craft
  craft = nil
  if seen and seen.rank > seen.from and seen.rank < MAX_SKILL then hint("craft") end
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
function on.ENCOUNTER_START(id) pull = { at = GetTime(), place = place(), boss = not secret(id) and id or 0 } end
function on.ENCOUNTER_END(_, _, _, _, success) reviewed(success == 1) end
local deaths = {}
function on.PLAYER_DEAD()
  if pull then pull.died = true; return end
  if place() ~= "none" then return end
  local at = GetTime()
  if deaths[1] and at - deaths[1] < 900 then deaths = {}; hint("stuck") else deaths = { at } end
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
function addon.scanned() if auction then hint("sell") end end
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
  if here ~= "raid" then C_Timer.After(3, afterRaid); beforeRaid(); return end
  prepared = true -- back in the city with the same group, the raid is over
  C_Timer.After(5, function()
    if place() ~= "raid" then return end
    if addon.combatLogEnabled and not addon.combatLogEnabled() then
      -- A player who switched it off by hand was already told how to turn it back on.
      if not ForeverLinkDB.combatStopped then hint("log") end
    end
  end)
end

local frame = CreateFrame("Frame")
frame:SetScript("OnEvent", function(_, event, ...) on[event](...) end)
for event in pairs(on) do pcall(frame.RegisterEvent, frame, event) end
