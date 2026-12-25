-- Runs /flk copy (Copy.lua with the real ForeverLink.lua and Guide.lua) against stubbed WoW APIs.
-- Usage: luajit tests/copy_harness.lua <addon folder> <locale> <scenario> [save path]
-- Scenario: full | fresh | missing | restricted | secret | large | mac. All data is synthetic.
-- Prints the text in the window. With a save path it also writes the SavedVariables it produced.
local dir, locale, scenario, savePath = arg[1], arg[2] or "enUS", arg[3] or "full", arg[4]
local zh = locale ~= "enUS"
local now = 1796400000
local logged, printed, timers, frames = {}, {}, {}, {}

local function frame(kind, name)
  local f = { kind = kind, name = name, scripts = {}, text = "", shown = kind ~= "GameTooltip" }
  setmetatable(f, { __index = function(_, k) if k:match("^[A-Z]") then return function() end end end })
  function f:SetScript(event, fn) self.scripts[event] = fn end
  function f:SetText(text) self.text = text end
  function f:GetText() return self.text end
  function f:SetPoint(...) self.point = { ... } end
  function f:SetVerticalScroll(value) self.scrolled = value end
  function f:HighlightText() self.selected = self.text end
  function f:SetFocus() self.focused = true; if self.scripts.OnEditFocusGained then self.scripts.OnEditFocusGained(self) end end
  function f:ClearFocus() self.focused = false end
  function f:SetScrollChild(child) self.child = child end
  function f:SetMultiLine(value) self.multiLine = value end
  function f:Show() self.shown = true end
  function f:Hide() self.shown = false; if self.scripts.OnHide then self.scripts.OnHide(self) end end
  function f:SetShown(value) self.shown = value end
  function f:IsShown() return self.shown end
  function f:CreateFontString() return frame("FontString") end
  function f:CreateTexture() return frame("Texture") end
  if name then _G[name] = f end
  frames[#frames + 1] = f
  return f
end
-- A tooltip adds one green line for an enchant, and one for the player who made the item.
local green = { [5] = "<Made by Crafterfriend>", [18] = "Enchanted: +7 Damage" }
local function tooltip(name)
  local f = frame("GameTooltip", name)
  local function lines(self, extra)
    local list = { "Fixture item", extra }
    self.count = #list
    for i, text in ipairs(list) do
      _G[name .. "TextLeft" .. i] = { GetText = function() return text end, GetTextColor = function() return i == 1 and 1 or 0, 1, i == 1 and 1 or 0 end }
    end
  end
  function f:SetHyperlink() lines(self) end
  function f:SetInventoryItem(_, slot) lines(self, green[slot]) end
  function f:NumLines() return self.count end
  return f
end
function CreateFrame(kind, name) return kind == "GameTooltip" and tooltip(name) or frame(kind, name) end
UIParent, UISpecialFrames, SlashCmdList, ChatFontNormal = {}, {}, {}, {}
function print(text) printed[#printed + 1] = text end
function time() return now end
date = function(format, at) return os.date("!" .. format, at) end
C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
C_Log = { LogMessage = function(text) logged[#logged + 1] = text end }
function GetLocale() return locale end
function IsMacClient() return scenario == "mac" end
function GetBuildInfo() return "1.60.1", "1", "Dec 1 2026", 16001 end
function GetRealmName() return "Fixturerealm" end
function UnitFullName() return "Testhero", "Fixturerealm" end
function UnitName(unit)
  local first = ({ player = "Testhero", party1 = "Partymate", party4 = "Lastmate", raid40 = "Raidmate", pet = "Fixturepet" })[unit]
  return first, unit == "raid40" and "Farsurname" or nil
end
function GetGuildInfo() return "Fixture Guild" end
function GetInstanceInfo() return "Fixture", "none", 0, "", 5, 0, false, 0 end
function UnitGUID() return "Player-1-0000FEED" end
function InCombatLockdown() return false end
GUILD = zh and "公会" or "Guild"
ITEM_CREATED_BY = "<Made by %s>"

local items = {
  [101] = { zh and "符文布" or "Runecloth", 1 }, [102] = { zh and "治疗药水" or "Healing Potion", 1 },
  [103] = { zh and "破损的牙齿" or "Broken Tooth", 0 }, [104] = { zh and "奥术水晶" or "Arcane Crystal", 2 },
  [105] = { zh and "雷霆胸甲" or "Thunder Chestplate", 3 }, [106] = { zh and "守护指环" or "Ring of Guarding", 2 },
  [107] = { zh and "精准猎弓" or "Fine Hunting Bow", 2 }, [108] = { zh and "迅捷披风" or "Swift Cloak", 2 },
}
local function link(id, enchant, suffix)
  return "|cff0070dd|Hitem:" .. id .. ":" .. (enchant or "") .. ":::::|h[" .. items[id][1] .. (suffix or "") .. "]|h|r"
end
local worn = { [5] = { 105, 1503, 80, 100 }, [11] = { 106 }, [15] = { 108 }, [18] = { 107, 664, 0, 75 } }
local bags = { [0] = { { 101, 20 }, { 102, 5 }, { 103, 3 } }, [1] = { { 101, 7 }, { 108, 1, " of the Monkey" } }, [6] = { { 104, 4 }, { 101, 40 }, { 104, 2 } } }

local function live()
  function UnitLevel() return 58 end
  function UnitRace() return zh and "暗夜精灵" or "Night Elf", "NightElf" end
  function UnitClass() return zh and "猎人" or "Hunter", "HUNTER" end
  function UnitFactionGroup() return "Alliance", zh and "联盟" or "Alliance" end
  function GetRealZoneText() return zh and "冬泉谷" or "Winterspring" end
  function GetSubZoneText() return zh and "永望镇" or "Everlook" end
  function GetMoney() return 1234567 end
  function UnitXP() return 1 end
  function UnitXPMax() return 2 end
  function GetInventoryItemID(_, slot) return worn[slot] and worn[slot][1] end
  function GetInventoryItemLink(_, slot) return worn[slot] and link(worn[slot][1], worn[slot][2]) end
  function GetInventoryItemDurability(slot) if worn[slot] then return worn[slot][3], worn[slot][4] end end
  C_Item = { GetItemInfo = function(item)
    local id = tonumber(item) or tonumber(tostring(item):match("item:(%d+)"))
    if id and items[id] then return items[id][1], nil, items[id][2], 60, 1, "", "", 1, id == 107 and "INVTYPE_RANGED" or "INVTYPE_CHEST", 0, 1, id == 107 and 2 or 4, id == 107 and 2 or 0 end
  end }
  function UnitStat(_, i) return 100, 100 + i end
  function UnitArmor() return 2000, 2300 end
  function UnitResistance(_, i) return 0, i == 2 and 40 or 0, i == 2 and 45 or 0, i == 2 and 5 or 0 end
  function UnitHealthMax() return 3500 end
  function UnitPowerMax() return 2100 end
  function UnitRangedAttackPower() return 800, 35, -10 end
  function GetRangedCritChance() return 21.456 end
  function GetNumTalentTabs() return 2 end
  function GetTalentTabInfo(tab) return tab, zh and ({ "野兽掌握", "射击" })[tab] or ({ "Beast Mastery", "Marksmanship" })[tab] end
  function GetNumTalents() return 2 end
  function GetTalentInfo(tab, i) return (zh and "天赋" or "Talent ") .. tab .. i, "", i, 1, tab == 1 and 5 or 0, 5 end
  function UnitCharacterPoints() return 3 end
  function GetProfessions() return 1, 2, nil, 3 end
  function GetProfessionInfo(i)
    local name = (zh and { "炼金术", "附魔", "钓鱼" } or { "Alchemy", "Enchanting", "Fishing" })[i]
    return name, nil, ({ 225, 150, 1 })[i], 300, 0, 0, ({ 171, 333, 356 })[i], i == 1 and 5 or 0
  end
  C_Reputation = { GetNumFactions = function() return 5 end, GetFactionDataByIndex = function(i)
    return ({
      { name = zh and "联盟" or "Alliance", isHeader = true, factionID = 469 },
      { name = zh and "暴风城" or "Stormwind", reaction = 6, currentReactionThreshold = 9000, nextReactionThreshold = 21000, currentStanding = 15000, factionID = 72 },
      { name = zh and "银色黎明" or "Argent Dawn", reaction = 4, currentReactionThreshold = 0, nextReactionThreshold = 3000, currentStanding = 1200, factionID = 529 },
      { name = GUILD, isHeader = true, factionID = 1169 },
      { name = "Fixture Guild", reaction = 7, currentReactionThreshold = 21000, nextReactionThreshold = 42000, currentStanding = 22000, factionID = 1168 },
    })[i]
  end }
  FACTION_STANDING_LABEL4, FACTION_STANDING_LABEL6 = zh and "中立" or "Neutral", zh and "尊敬" or "Honored"
  local quests = {
    { title = zh and "冬泉谷" or "Winterspring", isHeader = true },
    { title = zh and "雪怪的威胁" or "The Yeti Threat", questID = 1, level = 57, objectives = {
      { text = zh and "已杀死冰爪雪怪：3/10" or "Ice Yeti slain: 3/10", type = "monster", numFulfilled = 3, numRequired = 10, finished = false } } },
    { title = zh and "护送同伴" or "Escort", questID = 2, level = 58, objectives = {
      { text = "Partymate rescued: 0/1", type = "event", numFulfilled = 0, numRequired = 1, finished = false },
      { text = "Speak to |Hplayer:Linkedplayer|h[Linkedplayer]|h", type = "event", numFulfilled = 1, numRequired = 1, finished = true },
      { text = "Unlistedplayer slain: 0/1", type = "player", numFulfilled = 0, numRequired = 1, finished = false } } },
    { title = "A letter for Testhero", questID = 3, level = 58, ready = true, objectives = {} },
    { title = "Farsurname needs help", questID = 4, level = 58, objectives = {
      { text = "Raidmate healed: 0/2", type = "event", numFulfilled = 0, numRequired = 2, finished = false },
      { text = "Lastmate met: 1/1", type = "event", numFulfilled = 1, numRequired = 1, finished = true } } },
  }
  C_QuestLog = { GetNumQuestLogEntries = function() return #quests end, GetInfo = function(i) return quests[i] end,
    GetQuestObjectives = function(id) return quests[id + 1].objectives end, ReadyForTurnIn = function(id) return quests[id + 1].ready end }
  function GetQuestLogQuestText() return "", "Bring this to Testhero of Fixture Guild." end
  C_Container = { GetContainerNumSlots = function(bag) return bags[bag] and #bags[bag] + 1 or 0 end,
    GetContainerNumFreeSlots = function(bag) return bags[bag] and 1 or 0 end,
    GetContainerItemInfo = function(bag, slot)
      local row = bags[bag] and bags[bag][slot]
      if row then return { itemID = row[1], stackCount = row[2], hyperlink = link(row[1], nil, row[3]) } end
    end }
  function GetInboxNumItems() return 2, 2 end
  function GetInboxHeaderInfo(i)
    if i == 1 then return nil, nil, "Mailfriend", "Private subject", 50000, 0, 20, 1, nil, nil, nil, true end
    return nil, nil, "Mailfriend", "Private subject", 0, 30000, 3, 1, nil, nil, nil, true
  end
  function GetInboxItem(_, slot) if slot == 1 then return items[102][1], 102, nil, 6 end end
  function GetInboxItemLink(i, slot) if slot == 1 then return link(i == 1 and 102 or 105) end end
  C_TradeSkillUI = { GetAllRecipeIDs = function() return { 11, 12, 13 } end,
    GetRecipeInfo = function(id) return { name = (zh and "配方" or "Recipe ") .. id, learned = id ~= 13 } end,
    GetBaseProfessionInfo = function() return { professionName = zh and "炼金术" or "Alchemy", skillLevel = 225, maxSkillLevel = 300, professionID = 171 } end }
end
if scenario ~= "missing" then live() end

if scenario == "large" then
  local long = zh and "超长名字的测试物品" or "Fixture Item With A Long Name "
  for bag = 0, 4 do
    bags[bag] = {}
    for slot = 1, 36 do
      local id = 1000 + bag * 100 + slot
      items[id] = { long .. id, bag == 0 and 4 or 0 }
      bags[bag][slot] = { id, 1 }
    end
  end
  bags[6] = {}
  for slot = 1, 98 do items[2000 + slot] = { long .. (2000 + slot), 1 }; bags[6][slot] = { 2000 + slot, 2 } end
  local ids = {}
  for i = 1, 900 do ids[i] = i end
  C_TradeSkillUI.GetAllRecipeIDs = function() return ids end
  C_TradeSkillUI.GetRecipeInfo = function(id) return { name = long .. id, learned = true } end
end

local addon = {}
for _, file in ipairs({ "ForeverLink", "Copy", "Guide" }) do assert(loadfile(dir .. "/" .. file .. ".lua"))("ForeverLink", addon) end
local main
for _, f in ipairs(frames) do main = main or f.scripts.OnEvent and f end
local function fire(...) main.scripts.OnEvent(main, ...) end
local function settle()
  for _ = 1, 20 do
    local due = timers
    timers = {}
    if #due == 0 then return end
    for _, fn in ipairs(due) do fn() end
  end
end
fire("ADDON_LOADED", "ForeverLink")
if scenario ~= "missing" and scenario ~= "fresh" then
  fire("BANKFRAME_OPENED"); settle(); fire("BANKFRAME_CLOSED")
  fire("MAIL_SHOW"); fire("MAIL_INBOX_UPDATE"); settle(); fire("MAIL_CLOSED")
  fire("TRADE_SKILL_SHOW"); settle(); fire("TRADE_SKILL_CLOSE")
  if savePath then SlashCmdList.FOREVERLINK("sync"); settle() end
end
settle()

if scenario == "restricted" then
  -- The client refuses every read, as it can in combat.
  local function refuse() error("restricted") end
  for _, name in ipairs({ "UnitLevel", "UnitRace", "UnitClass", "UnitFactionGroup", "GetRealZoneText", "GetSubZoneText", "GetMoney",
    "GetInventoryItemID", "GetInventoryItemLink", "GetInventoryItemDurability", "UnitStat", "UnitArmor", "UnitResistance", "UnitHealthMax",
    "UnitPowerMax", "UnitRangedAttackPower", "GetRangedCritChance", "GetTalentInfo", "GetProfessionInfo" }) do _G[name] = refuse end
  C_Reputation.GetFactionDataByIndex, C_QuestLog.GetInfo, C_Container.GetContainerItemInfo = refuse, refuse, refuse
elseif scenario == "secret" then
  -- Hidden values keep their Lua type and only issecretvalue tells them apart.
  local N, S = 987654, "HIDDENTEXT"
  function issecretvalue(value) return value == N or value == S end
  local function hide(names, value) for _, name in ipairs(names) do _G[name] = function() return value, value, value end end end
  hide({ "UnitLevel", "GetMoney", "UnitStat", "UnitArmor", "UnitResistance", "UnitHealthMax", "UnitPowerMax", "GetRangedCritChance",
    "GetInventoryItemID", "GetInventoryItemDurability" }, N)
  hide({ "UnitRace", "UnitClass", "UnitFactionGroup", "GetRealZoneText", "GetSubZoneText", "GetInventoryItemLink" }, S)
  UnitRangedAttackPower = nil
  C_Container.GetContainerItemInfo = function(bag, slot)
    if bag ~= 0 or slot > 2 then return end
    return { itemID = slot == 1 and N or 101, stackCount = N, hyperlink = S }
  end
  function GetProfessionInfo() return S, nil, N, N, 0, 0, N, N end
  C_QuestLog.GetInfo = function(i) if i == 1 then return { title = S, questID = 1, level = N } end end
  C_QuestLog.GetQuestObjectives = function() return { { text = "", type = "item", numFulfilled = N, numRequired = N } } end
  function GetQuestLogQuestText() return S, S end
  C_Reputation.GetFactionDataByIndex = function() return { name = S, factionID = N } end
  function GetTalentInfo() return S, "", 1, 1, 1, N end
end

-- Opening the window must not log or save anything.
local function dump(value, seen)
  if type(value) ~= "table" then return tostring(value) end
  local keys = {}
  for key in pairs(value) do keys[#keys + 1] = tostring(key) .. "=" .. dump(value[key]) end
  table.sort(keys)
  return "{" .. table.concat(keys, ",") .. "}"
end
local savedBefore, loggedBefore = dump(ForeverLinkDB) .. dump(ForeverLinkCharDB), #logged
local queued = #timers
printed = {}
SlashCmdList.FOREVERLINK("copy")
assert(#printed == 0, printed[1])
local window = assert(ForeverLinkCopy, "/flk copy did not open the window")
local box = window.box
local text = box:GetText()
assert(#logged == loggedBefore and dump(ForeverLinkDB) .. dump(ForeverLinkCharDB) == savedBefore, "the window logged or saved something")
assert(#timers == queued, "every fixture item is loaded, so nothing should be scheduled")

-- Window: shown, selected, focused, scrollable, movable by the template, closed by Escape.
assert(window.shown and box.focused and box.selected == text and box.multiLine)
assert(window.scroll.child == box and window.scroll.scrolled == 0)
assert(UISpecialFrames[#UISpecialFrames] == "ForeverLinkCopy" and window.scripts.OnDragStart)
local key = ForeverLinkGuideText().copy:match("^%S+") -- Ctrl+C, or Command+C on a Mac
assert(window.hint.text:find(key, 1, true) and (window.hint.text:find("Nothing is sent", 1, true) or window.hint.text:find("不会自动发送", 1, true)))
-- Text the addon sets itself is never written again, so the box cannot loop.
local kept = box.value
box.value = "different"
box.scripts.OnTextChanged(box, false)
assert(box:GetText() == text)
box.value = kept
-- Typing, deleting and clicking leave the whole text there and selected.
for _, typed in ipairs({ "x", "", text .. "w" }) do
  box.selected = nil
  box:SetText(typed)
  box.scripts.OnTextChanged(box, true)
  assert(box:GetText() == text and box.selected == text, "typing changed the text")
end
box.selected = nil
box.scripts.OnMouseUp(box)
assert(box.selected == text, "a click dropped the selection")
box.scripts.OnEscapePressed(box)
assert(not window.shown and not box.focused)

if scenario == "full" then
  -- Reopening reads the current state.
  function GetMoney() return 10000 end
  SlashCmdList.FOREVERLINK("copy")
  assert(window.shown and ForeverLinkCopy == window)
  assert(box:GetText() ~= text and box:GetText():find(zh and "金币：1金0银0铜" or "Gold: 1g 0s 0c", 1, true), "reopening kept old text")
  assert(box.selected == box:GetText())
  -- An item the client has not loaded shows its number, then its name.
  local loaded = items[104]
  bags[0][4], items[104] = { 104, 1 }, nil
  C_Container.GetContainerItemInfo = function(_, slot) if slot == 4 then return { itemID = 104, stackCount = 1 } end end
  SlashCmdList.FOREVERLINK("copy")
  assert(box:GetText():find(zh and "物品 104 ×1" or "item 104 ×1", 1, true))
  items[104] = loaded
  settle()
  assert(box:GetText():find(loaded[1] .. " ×1", 1, true) and box.selected == box:GetText(), "a loaded name was not filled in")
  -- The guide's first page opens the same window.
  window:Hide()
  ForeverLinkGuideShow()
  assert(ForeverLinkGuide.copyForAI.shown)
  ForeverLinkGuide.copyForAI.scripts.OnClick()
  assert(window.shown)
  ForeverLinkGuide.next.scripts.OnClick()
  assert(not ForeverLinkGuide.copyForAI.shown, "the button belongs to the first page")
end
if scenario == "fresh" then
  -- A game that was open during the update has no Copy.lua yet.
  ForeverLinkCopyShow, printed = nil, {}
  SlashCmdList.FOREVERLINK("copy")
  assert(#printed == 1 and printed[1]:find("/reload", 1, true))
end

if savePath then
  local function write(value)
    if type(value) == "string" then return (string.format("%q", value):gsub("\\\n", "\\n")) end
    if type(value) ~= "table" then return tostring(value) end
    local out = {}
    for key, item in pairs(value) do out[#out + 1] = "[" .. write(key) .. "]=" .. write(item) end
    return "{" .. table.concat(out, ",") .. "}"
  end
  local file = assert(io.open(savePath, "w"))
  file:write("ForeverLinkDB = ", write(ForeverLinkDB), "\nForeverLinkCharDB = ", write(ForeverLinkCharDB), "\n")
  file:close()
end
io.write(text, "\n")
