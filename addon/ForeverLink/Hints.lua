-- One chat line at the moment a question to the AI helps. Its link opens a small box with the question
-- selected, ready to copy. Everything here is local: nothing is logged or sent.
-- Never in combat, one line per kind and two in total a day, and nothing before the client is installed.

local _, addon = ...
if type(addon) ~= "table" or not addon.newBox then return end

local PER_DAY, MAX_CLICKS, MAX_IGNORED = 2, 2, 5
local ORDER = { "log", "wipe", "fight", "improve", "sell" } -- when two wait for the end of combat, the first wins
local ONCE = { log = true } -- the combat log may be off on purpose: say it a single time
local LINK = "|Haddon:ForeverLink:%s|h|cff66ccff[%s]|r|h"
local TEXT = {
  zh = {
    prefix = "|cff88ccffForeverLink|r：", title = "问 AI", paste = "，再粘贴给 AI",
    fight = { "这场 BOSS 战打得怎么样？%s，让 AI 帮你复盘。", "点这里复制问题" },
    sell = { "今天还能卖什么？%s，让 AI 看卖多少、挂多少钱。", "点这里复制问题" },
    improve = { "装备和补给还缺什么？%s，让 AI 算好每项花多少金。", "点这里复制问题" },
    log = { "战斗记录没开，AI 没法复盘 BOSS 战。%s", "点这里打开" },
    logOn = "战斗记录刚才关着，已经打开。",
    logOff = "战斗记录已被关掉，不会再自动打开。想再开，去 /flk settings。",
  },
  en = {
    prefix = "|cff88ccffForeverLink|r: ", title = "Ask your AI", paste = ", then paste it into your AI",
    wipe = { "Wiped? %s and let your AI find out why.", "Copy the question" },
    fight = { "How did that boss fight go? %s and let your AI review it.", "Copy the question" },
    sell = { "What else can you sell today? %s and let your AI pick amounts and prices.", "Copy the question" },
    improve = { "Is your gear and food ready? %s and let your AI price what is missing.", "Copy the question" },
    log = { "Combat logging is off, so your AI can’t review boss fights. %s", "Turn it on" },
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

local function enabled() return type(ForeverLinkDB) == "table" and not ForeverLinkDB.hintsOff end
function addon.hintsEnabled(value)
  if value ~= nil then ForeverLinkDB.hintsOff = not value or nil end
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
  local one = all.kinds[kind]
  if not one then one = { ignored = 0, clicks = 0 }; all.kinds[kind] = one end
  return all, one
end

local waiting, notices, noticed = {}, {}, {}

local function show(kind)
  local all, one = record(kind)
  if all.today >= PER_DAY or one.day == all.day or one.clicks >= MAX_CLICKS
    or one.ignored >= (ONCE[kind] and 1 or MAX_IGNORED) then return end
  all.today, one.day, one.ignored = all.today + 1, all.day, one.ignored + 1
  local t = words()
  print(t.prefix .. string.format(t[kind][1], string.format(LINK, kind, t[kind][2])))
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
  window.box.value = guide.questions[kind]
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
    if kind ~= "log" and not ForeverLinkGuideText().questions[kind] then return end
    local _, one = record(kind)
    one.clicks, one.ignored = one.clicks + 1, 0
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
local WELL_FED = { ["Well Fed"] = true, ["进食充分"] = true, ["進食充分"] = true }

local function missingEnchant()
  for _, slot in ipairs(MAIN_SLOTS) do
    local link = safe(GetInventoryItemLink, "player", slot)
    local enchant = type(link) == "string" and not secret(link) and link:match("item:%d+:(%d*)[:|]")
    if enchant and (tonumber(enchant) or 0) == 0 then return true end
  end
end

-- True only when every buff could be read and none is a food buff. The client has no list of elixir buffs.
local function hungry()
  local read = C_UnitAuras and C_UnitAuras.GetAuraDataByIndex
  if not read then return end
  for i = 1, 64 do
    local ok, aura = pcall(read, "player", i, "HELPFUL")
    if not ok then return end
    if type(aura) ~= "table" then return true end
    if secret(aura.name) or type(aura.name) ~= "string" then return end
    if WELL_FED[aura.name] then return end
  end
end

local function place() return select(2, safe(GetInstanceInfo)) end

local pull, lastPlace
local function reviewed(won)
  local fight = pull
  pull = nil
  local kind = fight and fight.place or place()
  if won then
    if kind == "raid" then hint("fight") end
  elseif fight and (kind == "raid" or kind == "party") then
    -- A boss that resets seconds after the pull is not a wipe.
    if not fight.died and GetTime() - fight.at < 20 then return end
    local leads = safe(IsInRaid) and (safe(UnitIsGroupLeader, "player") or safe(UnitIsGroupAssistant, "player"))
    hint(leads and ForeverLinkGuideText().questions.wipe and "wipe" or "fight")
  end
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
function on.ENCOUNTER_START() pull = { at = GetTime(), place = place() } end
function on.ENCOUNTER_END(_, _, _, _, success) reviewed(success == 1) end
function on.PLAYER_DEAD() if pull then pull.died = true end end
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
function on.PLAYER_ENTERING_WORLD(login, reload)
  local here, before = place(), lastPlace
  lastPlace = here
  -- Releasing outside after a wipe takes the player away before the client reports the end of the fight.
  if pull and pull.died and here == "none" then reviewed(false) end
  pull = nil
  if here ~= "raid" then return end
  local entered = before ~= "raid" and not login and not reload
  C_Timer.After(5, function() -- buffs and item links are complete by then
    if place() ~= "raid" then return end
    if addon.combatLogEnabled and not addon.combatLogEnabled() then
      -- A player who switched it off by hand was already told how to turn it back on.
      if not ForeverLinkDB.combatStopped then hint("log") end
    elseif entered and (missingEnchant() or hungry()) then hint("improve") end
  end)
end

local frame = CreateFrame("Frame")
frame:SetScript("OnEvent", function(_, event, ...) on[event](...) end)
for event in pairs(on) do pcall(frame.RegisterEvent, frame, event) end
