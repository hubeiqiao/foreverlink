-- Runs ForeverLink.lua against stubbed WoW APIs and prints every line the
-- sinks would write, so tests/test_pipeline.py can feed them to the parser.
-- Usage: luajit tests/addon_harness.lua addon/ForeverLink/ForeverLink.lua [scenario]
local path, scenario = arg[1], arg[2] or "basic"
local lines = {}
local handlers, timers, createdFrames = {}, {}, {}
local now = 1796400000

local function chatFrame(name, shown)
  return {
    name = name,
    IsShown = function() return shown end,
    AddMessage = function(self, text) lines[#lines + 1] = text end,
    RemoveMessagesByPredicate = function() end,
  }
end
DEFAULT_CHAT_FRAME = chatFrame("ChatFrame1", true)
ChatFrame1 = DEFAULT_CHAT_FRAME
ChatFrame10 = chatFrame("ChatFrame10", false)
NUM_CHAT_WINDOWS = 10
UIParent = {}
SlashCmdList = {}
LOOT_ITEM_SELF = "You receive loot: %s."
LOOT_ITEM_PUSHED_SELF = "You receive item: %s."
LOOT_ITEM_CREATED_SELF = "You create: %s."
YOU_LOOT_MONEY = "You loot %s."
LOOT_MONEY_SPLIT = "Your share of the loot is %s."
GOLD_AMOUNT, SILVER_AMOUNT, COPPER_AMOUNT = "%d Gold", "%d Silver", "%d Copper"
ChatFontNormal = {}
function CreateFrame(kind, name)
  if kind == "GameTooltip" then
    if scenario == "legacy-state-apis" then error("Tooltip unavailable") end
    local f = {}
    function f:SetOwner(_, anchor) assert(anchor == "ANCHOR_NONE") end
    function f:Hide() end
    function f:ClearLines() self.count = 0 end
    function f:NumLines() return self.count end
    local function setLines(self, lines)
      self.count = #lines
      for i, line in ipairs(lines) do
        local green = line:sub(1, 1) == "+"
        _G[name .. "TextLeft" .. i] = {
          GetText = function() return line end,
          GetTextColor = function() return green and 0 or 1, 1, green and 0 or 1 end,
        }
      end
    end
    function f:SetInventoryItem(unit, slot)
      assert(unit == "player")
      if slot == 11 then
        setLines(self, {"Fixture Belt", "Equip: Improves your chance to hit with ranged weapons by 1.0%.",
          "Equip: Improves your chance to hit with spells by 1%.", "(2) Set: Improves your chance to hit by 2%."})
      elseif slot == 2 then
        setLines(self, {"Fixture Necklace", "Soulbound", "+3 Stamina", "+7 Fixture Agility", "Durability 30 / 40"})
      else
        setLines(self, {})
      end
    end
    function f:SetHyperlink(link)
      assert(link:find("item:15411:0:0", 1, true), "only the enchant field should change")
      setLines(self, {"Fixture Necklace", "Binds when equipped", "+3 Stamina", "Durability 40 / 40"})
    end
    return f
  end
  local f = { events = {} }
  createdFrames[#createdFrames + 1] = f
  function f:RegisterEvent(e) self.events[e] = true end
  if scenario == "aura-events" and arg[3] ~= "absent"
    or scenario == "craft-cooldowns" and (arg[3] == "unit-event" or arg[3] == "unit-fallback") then
    function f:RegisterUnitEvent(e, unit)
      if arg[3] == "throws" then error("unsupported unit event") end
      if arg[3] == "unit-fallback" then return false end
      self.events[e] = unit
    end
  end
  function f:SetScript(script, fn)
    if script == "OnEvent" then self.onEvent = fn end
    handlers[#handlers + 1] = fn
  end
  function f:SetSize() end
  function f:SetMaxLines() end
  function f:SetFontObject() end
  function f:Hide() end
  function f:AddMessage(text) lines[#lines + 1] = text end
  return f
end
function time() return now end
function print(...) end
function ConsoleEcho(text) lines[#lines + 1] = text end
C_Log = { LogMessage = function(text) if text:sub(1,4) ~= "FLKP" then lines[#lines + 1] = text end end }
local chatLogging = false
function LoggingChat(v) if v ~= nil then chatLogging = v end return chatLogging end
function LoggingCombat() return false end
function GetBuildInfo() return "1.6.0", "99999", "Nov 25 2026", 16001 end
function UnitFullName() return "Hunterx", "Dawnbringer" end
function GetRealmName() return "Dawnbringer" end
function UnitClass() if scenario == "warlock-pet" then return "Warlock", "WARLOCK" end return "Hunter", "HUNTER" end
function UnitLevel() return 58 end
function UnitXP() return 100 end
function UnitXPMax() return 1000 end
-- Rested experience: nil when there is none. Rest state 1 is rested and 2 is normal.
local restedXP, restState = nil, nil
if scenario == "basic" then
  restedXP, restState = 450, 1
  function GetXPExhaustion() return restedXP end
  function GetRestState() return restState end
end
function UnitName() return "Hunterx" end
function GetMoney() return 123456 end
function GetRealZoneText() return "Stranglethorn Vale" end
function GetSubZoneText() return "" end
function GetInstanceInfo() return "Stranglethorn Vale", "none", 0, "", 5, 0, false, 0 end
function IsInInstance() return false, "none" end
function InCombatLockdown() return false end
FACTION_STANDING_LABEL5 = "友善"
FACTION_STANDING_LABEL6 = "尊敬"
local factions = {
  { "联盟", "", 6, 9000, 21000, 12000, false, false, true, false, false, false, false, 469 },
  { "暴风城", "", 6, 9000, 21000, 15000, false, false, false, false, false, false, true, 72 },
  { "海加尔山", "", 5, 3000, 9000, 4200, false, false, true, false, true, false, false, 9001 },
  { "其他", "", 4, 0, 3000, 0, false, false, true, true, false, false, false, nil },
}
function GetNumFactions() return #factions end
function GetFactionInfo(i) return unpack(factions[i]) end
-- Classic Era style: GetTalentTabInfo returns id first; two talent groups (dual spec).
local trees = { { "野兽控制", { { "狂野怒火", 7, 2, 1, 1 }, { "凶暴", 2, 2, 5, 5 } } }, { "射击", { { "致命射击", 2, 3, 5, 5 } } }, { "生存", {} } }
-- Pet talents (WotLK-style isPet argument): one synthetic tree. legacy-state-apis ignores the pet argument,
-- which must not report the player's own talents as the pet's.
local petTrees = { { "Ferocity", { { "Fixture Cobra Reflexes", 1, 1, 2, 2 }, { "Fixture Dive", 2, 2, 0, 1 } } } }
local function treesFor(pet) return (pet and scenario ~= "legacy-state-apis") and petTrees or trees end
function GetNumTalentTabs(_, pet) return #treesFor(pet) end
function GetTalentTabInfo(tab, _, pet) return 360 + tab, treesFor(pet)[tab][1], "", "", 0 end
function GetNumTalents(tab, _, pet) return #treesFor(pet)[tab][2] end
function GetTalentInfo(tab, i, _, pet, group)
  local t = treesFor(pet)[tab][2][i]
  return t[1], "", t[2], t[3], group == 2 and 0 or t[4], t[5]
end
if scenario ~= "legacy-state-apis" then function GetPetTalentPoints() return 3 end end
function GetActiveTalentGroup() return 1 end
function GetNumTalentGroups() return 2 end
function UnitCharacterPoints() return 0 end
-- Class talents in one trait tree (config 88, tree 950): three clusters of columns.
local classNodes = {
  [11] = { ranksPurchased = 5, maxRanks = 5, posX = 1000, posY = 100, name = "凶暴" },
  [12] = { ranksPurchased = 1, maxRanks = 1, posX = 1300, posY = 700, name = "狂野怒火" },
  [13] = { ranksPurchased = 5, maxRanks = 5, posX = 5000, posY = 100, name = "致命射击" },
  [14] = { ranksPurchased = 0, maxRanks = 3, posX = 9000, posY = 100, name = "生存本能" },
}
if scenario == "traits" or scenario == "gear-advice" then
  GetNumTalentTabs = nil
  C_ClassTalents = { GetActiveConfigID = function() return 88 end }
  UnitCharacterPoints = nil -- Forever does not have it
end
local classPoints = 4
C_Traits = {
  GetConfigsByType = function(kind) return kind == 3 and { 77 } or {} end,
  GetConfigInfo = function(cid) return cid == 88 and { treeIDs = { 950 } } or { treeIDs = { 1187, 1118 } } end,
  GetTreeNodes = function(tid) return tid == 950 and { 11, 12, 13, 14 } or tid == 1187 and { 1, 2 } or {} end,
  GetNodeInfo = function(cid, nid)
    if cid == 88 then local n = classNodes[nid]; return { ranksPurchased = n.ranksPurchased, maxRanks = n.maxRanks, posX = n.posX, posY = n.posY, entryIDs = { 1000 + nid } } end
    return ({ [1] = { ranksPurchased = 2, maxRanks = 5, posX = 2400, posY = 1750, conditionIDs = {} },
    [2] = { ranksPurchased = 0, maxRanks = 1, posX = 4200, posY = 1750, conditionIDs = { 5 }, activeEntry = { entryID = 50 } } })[nid] end,
  GetConditionInfo = function() return { spentAmountRequired = 5 } end,
  GetEntryInfo = function(_, eid) return { definitionID = eid > 1000 and eid or 60 } end,
  GetDefinitionInfo = function(def) if def > 1000 then return { overrideName = classNodes[def - 1000].name, spellID = 2000 + def } end return { spellID = 1234 } end,
  GetTreeCurrencyInfo = function(cid, tid, excludeStaged)
    if cid == 88 then
      assert(tid == 950 and excludeStaged == false)
      return classPoints and { {traitCurrencyID = 9001, quantity = classPoints, spent = 11}, {traitCurrencyID = 9002, quantity = 7, spent = 0} } or {}
    end
    assert(cid == 77 and tid == 1187 and excludeStaged == false)
    return { {traitCurrencyID = 3820, quantity = 12, maxQuantity = 51},
      {traitCurrencyID = 4225, quantity = 6, spent = 2, maxQuantity = 8} }
  end,
}
if scenario == "legacy-state-apis" then
  local nodeInfo = C_Traits.GetNodeInfo
  C_Traits.GetConfigInfo = function() return {treeIDs = {1188, 1118, 1187, 1189}} end
  C_Traits.GetTreeNodes = function(tid) return ({[1187] = {1, 2}, [1188] = {3}, [1189] = {4}})[tid] end
  C_Traits.GetNodeInfo = function(cid, nid)
    if nid >= 3 then return {ranksPurchased = nid - 2, maxRanks = 3, conditionIDs = true, entryIDs = {50}} end
    return nodeInfo(cid, nid)
  end
  C_Traits.GetEntryInfo = function() error("spell info unavailable") end
  C_Traits.GetTreeCurrencyInfo = function(_, tid)
    if tid == 1187 then error("currency unavailable for this tree") end
    return {false, {traitCurrencyID = 4225, quantity = 4, maxQuantity = 10}}
  end
end
C_Spell = { GetSpellInfo = function() return { name = "商人好价" } end, GetSpellDescription = function() return "出售给商人的价格提高 2%。" end }
local dialog = "Creature-0-1465-0-2105-40833-0000ABCD"
function UnitGUID(unit) if unit == "npc" then return dialog end end
function GetNumLootItems() return 0 end
function GetLootSourceInfo() end
C_GossipInfo = { GetAvailableQuests = function() return { { questID = 93127, title = "x" } } end }
if scenario == "basic" then C_DateAndTime = { GetSecondsUntilWeeklyReset = function() return 3600 end } end
function GetQuestID() return 92533 end
function GetInventoryItemID(_, slot)
  return ({ [0] = 3030, [2] = 15411, [11] = 19325, [15] = scenario == "basic" and 10249 or nil })[slot]
end
local combat = false
local attackPower, durability = 800, 35
petOut, clawAutocast = true, true
if scenario ~= "no-state-apis" then
  function InCombatLockdown() return combat end
  function UnitExists(unit) return unit == "pet" and petOut end
  function UnitRangedAttackPower() return attackPower, 35, -10 end
  function UnitAttackPower() return 400, 20, -5 end
  function GetRangedCritChance() return 21.5 end
  function GetCritChance() error("API is restricted") end
  function GetHitModifier() return 4 end
  if scenario == "basic" then function GetRangedHitModifier() return 5.25 end end
  function UnitRangedDamage() return 2.8, 150, 200 end
  function UnitAttackSpeed() return 2.6, 1.8 end
  function UnitStat(_, i) return 100, 100 + i * 2 end
  function UnitArmor() return 2000, 2300, 300, 0 end
  function UnitResistance(_, i) return 1, 5, 10 + i, 30 end -- base, real, effective, bonus
  function UnitHealthMax(unit) return unit == "pet" and 2400 or 3500 end
  function UnitPowerMax() return 2100 end
  CR_HIT_RANGED = 7
  function GetCombatRatingBonus(index) assert(index == CR_HIT_RANGED); return 2.5 end
  function GetInventoryItemLink(_, slot)
    return ({ [2] = "|Hitem:15411:1503:0|h[Neck]|h", [11] = "|Hitem:19325::0:0:0:0:0:42|h[Ring]|h",
      [15] = scenario == "basic" and "|Hitem:10249::::::-15:42|h[大师披风 of the Monkey]|h" })[slot]
  end
  function GetInventoryItemDurability(slot)
    assert(type(slot) == "number", "durability API requires an inventory slot")
    if slot == 2 then return durability, 40 end
  end
  function GetRepairAllCost() return 250, true end
  function UnitCreatureFamily() return scenario == "warlock-pet" and "Voidwalker" or "Cat" end
  function UnitName(unit) return unit == "pet" and "Testcat" or "Hunterx" end
  function GetPetHappiness() return 3, 125, 100 end
  function GetPetLoyalty() return "Best Friend" end
  function GetPetTrainingPoints() return 150, 20 end
  function GetTime() return 100 end
  C_UnitAuras = { GetAuraDataByIndex = function(unit, i)
    assert(unit == "player")
    if i == 1 then return {name = "Mongoose", spellId = 17538, expirationTime = 300} end
  end }
  if scenario == "legacy-state-apis" then
    C_UnitAuras = nil
    function UnitBuff(unit, i)
      assert(unit == "player")
      if i == 1 then return "Mongoose", "Rank 1", "icon", 1, nil, 600, 300, "player", nil, nil, 17538 end
    end
  end
  function GetBindLocation() return "Darnassus" end
  C_CurrencyInfo = {
    GetCurrencyListSize = function() return 2 end,
    GetCurrencyListInfo = function(i)
      if i == 1 then return {name = "Tokens", isHeader = true} end
      return {name = "Badge", currencyID = 7, quantity = 3}
    end,
  }
  if scenario == "legacy-state-apis" then
    C_CurrencyInfo = nil
    function GetCurrencyListSize() return 2 end
    function GetCurrencyListInfo(i)
      if i == 1 then return "Tokens", true, true end
      return "Badge", false, false, false, true, 3
    end
  end
end
local ringCached
C_Item = { GetItemInfo = function(id)
  if type(id) == "string" then id = tonumber(id:match("item:(%d+)")) end
  if scenario == "basic" and id == 10249 then return "大师披风", nil, 1, 25, 1, "", "", 1, "INVTYPE_CLOAK", 0, 50, 4, 1 end
  -- The ring's quality is not cached on the first read either.
  local quality = id == 15411 and 3 or (id ~= 19325 or ringCached or scenario ~= "basic") and 1 or nil
  if id == 19325 then ringCached = true end
  if id and id ~= 3030 then return "Item" .. id, nil, quality, ({ [10249] = 25 })[id], 1, "", "", 20, "", 0, 50, nil, nil, 0 end
end }
local statReads = {}
local function fixtureItemStats(link)
  assert(type(link) == "string" and link:find("|Hitem:", 1, true), "stats require the original item link")
  statReads[link] = (statReads[link] or 0) + 1
  local suffix = link:match(":(%-?%d+):42|h")
  if suffix == "-15" then return {ITEM_MOD_AGILITY_SHORT = 12, ITEM_MOD_INTELLECT_SHORT = 7, OTHER_FIELD = "discard"} end
  if suffix == "-16" then return {ITEM_MOD_AGILITY_SHORT = 18} end
  if suffix == "-17" then return {ITEM_MOD_AGILITY_SHORT = 21} end
end
local bagCape = "|Hitem:10249::::::-16:42|h[大师披风 of the Falcon]|h"
local bankCape = "|Hitem:10249::::::-17:42|h[大师披风 of the Tiger]|h"
if scenario == "basic" then C_Item.GetItemStats = fixtureItemStats end
local lateBankName
if scenario == "bags-forever" then
  GetItemStats = fixtureItemStats
  local itemInfo = C_Item.GetItemInfo
  C_Item.GetItemInfo = function(item)
    if item == bankCape or item == 10249 then return "大师披风", nil, 1, 25, 1, "", "", 1, "INVTYPE_CLOAK", 0, 50, 4, 1, 2, 0, 999 end
    if item == 13463 and not lateBankName then return end
    return itemInfo(item)
  end
  C_Item.GetItemSetInfo = function(id) if id == 999 then return "Fixture Set" end end
end
local ringLevelReads = 0
if scenario == "basic" then
  -- The neck reports its effective level, the cloak falls back to GetItemInfo, and the ring
  -- is not cached on the first read.
  C_Item.GetDetailedItemLevelInfo = function(link)
    local id = tonumber(tostring(link):match("item:(%d+)"))
    if id == 15411 then return 63, false, 60 end
    if id == 10249 then error("item level is restricted") end
    if id == 19325 then
      ringLevelReads = ringLevelReads + 1
      if ringLevelReads > 1 then return 60, false, 60 end
    end
  end
end
-- A cave map (mapType 5) inside Winterspring (zone map, mapType 3): coordinates must come from the zone map.
C_Map = {
  GetBestMapForUnit = function() return 9001 end,
  GetMapInfo = function(id) return ({ [9001] = { name = "麦索瑞尔", mapType = 5, parentMapID = 1452 }, [1452] = { name = "冬泉谷", mapType = 3, parentMapID = 1414 } })[id] end,
  GetPlayerMapPosition = function(id) if id == 1452 then return { GetXY = function() return 0.5492, 0.5098 end } end end,
}
local explorationReads, revealed = 0, false
if scenario == "basic" then
  ERR_ZONE_EXPLORED, ERR_ZONE_EXPLORED_XP = "Discovered: %s", "Discovered %1$s: %2$d experience gained"
  C_Map.GetMapArtID = function(mapID)
    if mapID == 1452 then error("map art unavailable") end
    return ({[1411] = 2169, [1412] = 1200, [1413] = 2181, [1416] = 2133, [1444] = 2170, [1447] = 1})[mapID]
  end
  C_MapExplorationInfo = {GetExploredMapTextures = function(mapID)
    if mapID == 1411 then return nil end
    if mapID == 1412 then return {} end
    if mapID == 1413 then return {{fileDataIDs = {1}}} end
    if mapID == 1416 then error("exploration unavailable") end
    assert(mapID == 1444, "called exploration on unmatched map art")
    explorationReads = explorationReads + 1
    local result = {{fileDataIDs = {8078763, 8078764}}, {fileDataIDs = {8078763}}}
    if revealed then result[#result + 1] = {fileDataIDs = {8078745}} end
    return result
  end}
end
local criteriaTimers, timed = 0, {}
C_Timer = { After = function(delay, fn)
  timers[#timers + 1] = fn
  if delay == 30 then criteriaTimers = criteriaTimers + 1 end
end, NewTicker = function() end }

local questScenario = {
  basic = {
    { title = "Stranglethorn Vale", isHeader = true },
    { title = "Raptor Mastery | test", questID = 194, level = 40,
      objectives = { { text = "Stranglethorn Raptor slain: 3/10", type = "monster", finished = false, numFulfilled = 3, numRequired = 10 } } },
    { title = "Bloodscalp Insight", questID = 584, level = 41, complete = true,
      objectives = { { text = "Shrunken Head: 1/1", type = "item", finished = true, numFulfilled = 1, numRequired = 1 } } },
  },
  empty = {},
  utf8 = {
    { title = string.rep("Jöe 雪", 200), questID = 7, level = 1,
      objectives = { { text = "Ö: 1/2", type = "item", finished = false, numFulfilled = 1, numRequired = 2 } } },
  },
}
local entries = questScenario[scenario] or questScenario.basic
C_QuestLog = {
  GetNumQuestLogEntries = function() return #entries end,
  GetInfo = function(i) return entries[i] end,
  IsComplete = function(id) for _, e in ipairs(entries) do if e.questID == id then return e.complete or false end end end,
  IsFailed = function() return false end,
  GetQuestObjectives = function(id) for _, e in ipairs(entries) do if e.questID == id then return e.objectives end end end,
}
function GetQuestLogQuestText(i)
  if i == 2 then return "Long description", "Speak to the marshal to receive a disguise." end
  if i == 3 then return "Long description", string.rep("雪", 301) end
end
if scenario == "legacy-state-apis" then
  C_QuestLog = nil
  function GetNumQuestLogEntries() return #entries end
  function GetQuestLogTitle(i)
    local e = entries[i]
    return e.title, e.level, nil, e.isHeader, nil, e.complete and 1, nil, e.questID
  end
  function GetNumQuestLeaderBoards(i) return #(entries[i].objectives or {}) end
  function GetQuestLogLeaderBoard(i, logIndex)
    local o = entries[logIndex].objectives[i]
    return o.text, o.type, o.finished
  end
end
function GetProfessions() return 1, nil, nil, 2, 3 end
local profs = { { "Alchemy", 150, 225, 171 }, [2] = { "Fishing", 75, 150, 356 }, [3] = { "Cooking", 120, 150, 185 } }
if scenario == "recipe-colors" then
  profs[4] = {"First Aid", 20, 75, 129}
  profs[5] = {"附魔", 65, 75, 333}
  function GetProfessions() return 1, 5, nil, 2, 3, 4 end
end
function GetProfessionInfo(i) local p = profs[i] return p[1], "", p[2], p[3], 7, 1000 + i, p[4], 0 end
function GetNumSkillLines() return 2 end
function GetSkillLineInfo(i)
  if i == 1 then return "Riding", false, false, 75, 0, 0, 150 end
  return "Unrelated", false, false, 250, 0, 0, 300
end
if scenario ~= "no-state-apis" then
  function GetActionInfo(slot)
    if slot == 1 then return "spell", 75 end
    if slot == 120 then return "macro", 121 end
  end
  local bindingRows = {
    {"HEADER_BLANK", "BINDING_HEADER_MOVEMENT"},
    {"ACTIONBUTTON1", "BINDING_HEADER_ACTIONBAR", "1"},
    {"MULTIACTIONBAR1BUTTON2", "BINDING_HEADER_MULTIACTIONBAR", "SHIFT-BUTTON4", "F"},
    {"MOVEFORWARD", nil, "W", "UP"},
    {"TOGGLEWORLDMAP", "BINDING_HEADER_INTERFACE"},
  }
  function GetNumBindings() return #bindingRows end
  function GetBinding(i) local r = bindingRows[i] return r[1], r[2], r[3], r[4] end
  function GetNumMacros() return 1, 2 end
  SLASH_CAST2 = "/施放"
  function GetMacroInfo(i)
    if i == 1 then return "Shot", 42, "/cast Auto Shot\n/whisper PrivateOther secret" end
    if i == 121 then return "Trap", 43, "/施放 [@PrivateOther] Freezing Trap" end
  end
  function GetSpellInfo(id) return ({[75] = "Auto Shot", [3044] = "Arcane Shot", [14281] = "Arcane Shot"})[id] end
  function GetNumSpellTabs() return 1 end
  function GetSpellTabInfo() return "Marksmanship", 1, 0, 3 end
  -- Pet book entries carry the action state in the high byte: 0x07 command, 0xC1/0x81 spell, 0x01 passive.
  local petBook = { { "Attack", nil, 0x07000002 }, { "Fixture Bite", "Rank 3", 0xC1000000 + 17253 },
    { "Fixture Claw", "Rank 4", 0x81000000 + 3009 }, { "Fixture Stamina", "Rank 2", 0x01000000 + 4188 } }
  function HasPetSpells() if petOut then return #petBook, "HUNTER" end end
  function GetSpellBookItemInfo(i, book)
    if book == "pet" then return "PETACTION", petBook[i][3] end
    return "SPELL", ({75, 3044, 14281})[i]
  end
  function GetSpellBookItemName(i, book)
    if book == "pet" then return petBook[i][1], petBook[i][2] end
    return GetSpellInfo(({75, 3044, 14281})[i]), ({"", "Rank 1", "Rank 2"})[i]
  end
  -- Older layout: name, subtext, texture, isToken, isActive, autoCastAllowed, autoCastEnabled.
  function GetPetActionInfo(i)
    if not petOut then return end
    if i == 1 then return "PET_ACTION_ATTACK", nil, "Interface\\Icons\\Attack", true, false, false, false end
    if i == 2 then return "Fixture Bite", "Rank 3", "Interface\\Icons\\Bite", false, false, true, true end
    if i == 3 then return "Fixture Claw", "Rank 4", "Interface\\Icons\\Claw", false, false, true, clawAutocast end
  end
  if scenario == "pet-modern" then
    HasPetSpells, GetSpellBookItemInfo, GetSpellBookItemName = nil, nil, nil
    Enum = { SpellBookSpellBank = { Player = 0, Pet = 1 }, SpellBookItemType = { Spell = 1, PetAction = 3 },
      TraitConfigType = { Combat = 1, Generic = 3, PetTalents = 9 } }
    local modernBook = { { itemType = 3, actionID = 0x07000002, name = "Attack" },
      { itemType = 3, spellID = 17253, actionID = 0xC1000000 + 17253, name = "Fixture Bite" },
      { itemType = 3, spellID = 4188, name = "Fixture Stamina", isPassive = true } }
    C_SpellBook = {
      HasPetSpells = function() if petOut then return #modernBook, "HUNTER" end end,
      GetSpellBookItemInfo = function(i, bank) assert(bank == 1, "pet bank expected"); return modernBook[i] end,
    }
    C_Spell.GetSpellSubtext = function(id) return ({ [17253] = "Rank 3", [4188] = "Rank 2" })[id] end
    -- Newer layout: name, texture, isToken, isActive, autoCastAllowed, autoCastEnabled, spellID.
    function GetPetActionInfo(i)
      if not petOut then return end
      if i == 1 then return "PET_ACTION_ATTACK", 132143, true, false, false, false end
      if i == 2 then return "Fixture Bite", 132140, false, false, true, clawAutocast, 17253 end
    end
    -- A pet trait config, if a client exposes one: one purchased node.
    GetNumTalentTabs = function(_, pet) return pet and 0 or #trees end
    local configsByType, configInfo, treeNodes, nodeInfo = C_Traits.GetConfigsByType, C_Traits.GetConfigInfo,
      C_Traits.GetTreeNodes, C_Traits.GetNodeInfo
    C_Traits.GetConfigsByType = function(kind) if kind == 9 then return { 99 } end return configsByType(kind) end
    C_Traits.GetConfigInfo = function(cid) if cid == 99 then return { treeIDs = { 960 } } end return configInfo(cid) end
    C_Traits.GetTreeNodes = function(tid) if tid == 960 then return { 31 } end return treeNodes(tid) end
    C_Traits.GetNodeInfo = function(cid, nid)
      if cid == 99 then return { ranksPurchased = 2, maxRanks = 3, posX = 100, posY = 200, entryIDs = { 1031 } } end
      return nodeInfo(cid, nid)
    end
    local definition = C_Traits.GetDefinitionInfo
    C_Traits.GetDefinitionInfo = function(def)
      if def == 1031 then return { overrideName = "Fixture Spiked Collar", spellID = 61685 } end
      return definition(def)
    end
  end
  if scenario == "modern-loadout" then
    GetNumSpellTabs, GetSpellTabInfo, GetSpellBookItemInfo, GetSpellBookItemName = nil, nil, nil, nil
    Enum = { SpellBookSpellBank = { Player = 0 }, SpellBookItemType = { Spell = 2 } }
    C_SpellBook = {
      GetNumSpellBookSkillLines = function() return 1 end,
      GetSpellBookSkillLineInfo = function() return {name = "Marksmanship", itemIndexOffset = 0, numSpellBookItems = 3} end,
      GetSpellBookItemInfo = function(i)
        local id = ({75, 3044, 14281})[i]
        return {itemType = 2, spellID = id, name = GetSpellInfo(id), subName = ({"", "Rank 1", "Rank 2"})[i]}
      end,
    }
  end
  function GetPVPLifetimeStats() return 120, 0, 6 end
  function GetPVPSessionStats() return 3, 0 end
  function GetPVPYesterdayStats() return 9, 320 end
  function GetPVPThisWeekStats() return 30, 850 end
  function UnitPVPRank() return 9 end
  function GetPVPRankInfo() return "Sergeant", 3 end
  function GetPVPRankProgress() return 0.4 end
  function GetNumCompletedAchievements() return 500, 20 end
  function GetTotalAchievementPoints() return 100 end
  C_PetJournal = { GetNumPets = function() return 100, 5 end }
end
local challengeReads, challengeHave, challengeEarned = 0, 2, false
if scenario == "basic" or scenario == "legacy-state-apis" then
  function GetAchievementInfo(id)
    if id == 684 then error("Older ID is unavailable") end
    if id == 64030 then return id, "Private name", 0, true, 12, 2, 26, "", 0x20000, 0, "", false, false, "Private alt" end
    if id == 62031 then
      challengeReads = challengeReads + 1
      return id, "Private name", 0, challengeEarned, 12, 13, 2026, "", 0x20000, 0, "", false, challengeEarned
    end
    if id == 62012 then return id, "Private name", 0, true, 1, 2, 2026, "", 0, 0, "", false, false end
    if id == 64018 then return "unknown", "Malformed" end
  end
  function GetAchievementNumCriteria(id)
    if id == 62012 then error("Criteria count unavailable") end
    if id == 62031 then return 6 end
  end
  function GetAchievementCriteriaInfo(id, index)
    assert(id == 62031, "completed or unknown challenge criteria read")
    if index == 1 then return "Private criterion", 0, false, challengeHave, 5, "Private name", 0, 0, "", 19213 end
    if index == 2 then return "Private criterion", 0, true, 1, 1 end
    if index == 3 then error("Criterion unavailable") end
    if index == 4 then return "Private criterion", 0, false, "bad quantity", 3 end
  end
end
C_Container = {
  GetContainerNumSlots = function(bag) return bag == 0 and (scenario == "basic" and 6 or 4) or bag == 4 and 1 or 0 end,
  GetContainerItemInfo = function(bag, slot)
    if bag == 4 then return { itemID = 3030, stackCount = 70 } end
    local items = { { itemID = 2453, stackCount = 7 }, { itemID = 2452, stackCount = 4 }, { itemID = 2453, stackCount = 3 },
      { itemID = 3030, stackCount = 30 }, { itemID = 10249, hyperlink = bagCape }, { itemID = 10249, hyperlink = bagCape } }
    return items[slot]
  end,
}
local hearthClock, hearthBind, hearthReads = 100.6, "Fixture Inn", 0
if scenario == "hearthstone" then
  function GetTime() return hearthClock end
  function GetBindLocation() return hearthBind end
  C_Container.GetItemCooldown = function(id)
    assert(id == 6948)
    hearthReads = hearthReads + 1
    return 95, 65, 1
  end
end
local travelBags, travelEquipped, spellCooldownReads
if scenario:match("^travel%-") then
  travelBags = {6948}
  function GetTime() return hearthClock end
  function GetBindLocation() return hearthBind end
  C_Container.GetContainerNumSlots = function(bag) return bag == 0 and #travelBags or 0 end
  C_Container.GetContainerItemInfo = function(_, slot)
    local id = travelBags[slot]
    if id then return {itemID = id, stackCount = id == 17031 and 2 or 1} end
  end
  local getItemInfo = C_Item.GetItemInfo
  C_Item.GetItemInfo = function(id)
    local names = {[6948] = "Hearthstone", [18984] = "Dimensional Ripper - Everlook", [18986] = "Ultrasafe Transporter: Gadgetzan"}
    if names[id] then return names[id] end
    return getItemInfo(id)
  end
  C_Container.GetItemCooldown = function(id)
    if id == 6948 then return 0, 0, 1 end
    if id == 18984 then return 90, 132, 1 end
  end
  function GetItemCooldown(id) if id == 18986 then return 0, 0, 1 end end
end
if scenario == "travel-engineer" then
  travelBags, travelEquipped = {18986, 260822}, 18984
  local inventoryItemID = GetInventoryItemID
  function GetInventoryItemID(unit, slot)
    if slot == 13 then return travelEquipped end
    return inventoryItemID(unit, slot)
  end
  function GetInventoryItemCooldown(unit, slot)
    assert(unit == "player" and slot == 13)
    if travelEquipped == 18986 then return 110.6, 30, 1 end
    return 0, 0, 1
  end
elseif scenario == "travel-mage" then
  travelBags, spellCooldownReads = {17031}, 0
  Enum = {SpellBookSpellBank = {Player = 0, Pet = 1}, SpellBookItemType = {Spell = 1, FutureSpell = 2, Flyout = 4}}
  local book = {
    {itemType = 4, actionID = 101},
    {itemType = 1, spellID = 1297659, name = "Teleport: Dalaran"},
    {itemType = 2, spellID = 11419, name = "Portal: Darnassus"},
  }
  C_SpellBook = {
    GetNumSpellBookSkillLines = function() return 1 end,
    GetSpellBookSkillLineInfo = function() return {name = "Arcane", itemIndexOffset = 0, numSpellBookItems = #book} end,
    GetSpellBookItemInfo = function(slot, bank) if bank == 0 then return book[slot] end end,
  }
  function GetFlyoutInfo(id) if id == 101 then return "Travel", "", 3, true end end
  function GetFlyoutSlotInfo(id, slot)
    assert(id == 101)
    return unpack(({ {3561, 3561, true, "Teleport: Stormwind"}, {11416, 11416, true, "Portal: Ironforge"},
      {3567, 3567, false, "Teleport: Orgrimmar"} })[slot])
  end
  C_Spell.GetSpellCooldown = function(id)
    assert(id == 3561 or id == 11416 or id == 1297659, "unexpected spell cooldown query")
    spellCooldownReads = spellCooldownReads + 1
    if id == 3561 then return {startTime = 100, duration = 12, isEnabled = true} end
    if id == 11416 then return {startTime = 0, duration = 0, isEnabled = true} end
  end
  function GetSpellCooldown(id) if id == 1297659 then return 0, 0, 1 end end
elseif scenario == "travel-shaman" or scenario == "travel-druid" then
  local id, name = 556, "Astral Recall"
  if scenario == "travel-druid" then id, name = 18960, "Teleport: Moonglade" end
  local spellbookItem, spellbookName = GetSpellBookItemInfo, GetSpellBookItemName
  function GetSpellTabInfo() return "Travel", 1, 0, 1 end
  function GetSpellBookItemInfo(i, book)
    if book == "pet" then return spellbookItem(i, book) end
    return "SPELL", id
  end
  function GetSpellBookItemName(i, book)
    if book == "pet" then return spellbookName(i, book) end
    return name
  end
  function GetSpellCooldown(spell) if spell == id then return 0, 0, 1 end end
end
-- Container layouts. Forever: reagent bag after the four bags, then numbered character bank tabs and no
-- legacy bank container. Classic Era: bank container -1 plus six bank bags after the four bags.
local containers
if scenario == "bags-forever" then
  Enum = Enum or {}
  Enum.BagIndex = { Backpack = 0, Bag_1 = 1, Bag_2 = 2, Bag_3 = 3, Bag_4 = 4, ReagentBag = 5, Keyring = -2 }
  for i = 1, 9 do Enum.BagIndex["CharacterBankTab_" .. i] = 5 + i end
  NUM_BAG_SLOTS, NUM_BANKBAGSLOTS = 4, nil
  containers = { [0] = { { itemID = 2453, stackCount = 7 } }, [5] = { { itemID = 8831, stackCount = 12 } },
    [6] = { { itemID = 4306, stackCount = 20 } }, [14] = { { itemID = 13463, stackCount = 3 },
      { itemID = 10249, hyperlink = bankCape } },
    [-1] = { { itemID = 9999, stackCount = 1 } }, [-2] = { { itemID = 9998, stackCount = 1 } } }
elseif scenario == "bags-era" then
  function GetBuildInfo() return "1.15.0", "99999", "Nov 25 2026", 11500 end
  NUM_BAG_SLOTS, NUM_BANKBAGSLOTS = 4, 6
  containers = { [0] = { { itemID = 2453, stackCount = 7 } }, [4] = { { itemID = 3030, stackCount = 70 } },
    [-1] = { { itemID = 4306, stackCount = 20 } }, [5] = { { itemID = 8831, stackCount = 12 } },
    [10] = { { itemID = 13463, stackCount = 3 } }, [11] = { { itemID = 9999, stackCount = 1 } } }
end
local bankOpen = false
-- Family bits: 32 is a herb bag. Bag 2 is unequipped.
local bagSizes = scenario == "bags-forever" and {[0] = 16, [1] = 20, [5] = 12, [6] = 28, [7] = 24, [14] = 14} or {}
local bagFamilies, bagInventory = {[1] = 32}, {[20] = 22251, [24] = 184937, [51] = 14046, [58] = 4500}
if containers then
  C_Container = {
    GetContainerNumSlots = function(bag)
      local firstBankBag = scenario == "bags-era" and 5 or 6
      if (bag == -1 or bag >= firstBankBag) and not bankOpen then return 0 end -- the bank reads only while open
      return bagSizes[bag] or containers[bag] and #containers[bag] or 0
    end,
    GetContainerItemInfo = function(bag, slot) return containers[bag] and containers[bag][slot] end,
  }
  if scenario == "bags-forever" then
    function C_Container.GetContainerNumFreeSlots(bag)
      return C_Container.GetContainerNumSlots(bag) - (containers[bag] and #containers[bag] or 0), bagFamilies[bag] or 0
    end
    function C_Container.ContainerIDToInventoryID(bag) assert(bag >= 1 and bag <= 5, "bank tab read as a worn bag"); return 19 + bag end
    C_Bank = {BankBagTypeAndIDToInvSlot = function(kind, index) assert(kind == 0); return 48 + index end}
    Enum.BankType = {Character = 0}
    local worn = GetInventoryItemID
    function GetInventoryItemID(unit, slot) if slot >= 20 then return bagInventory[slot] end return worn(unit, slot) end
    C_Item.GetItemInfoInstant = function(id) return id, "", "", "", 1, id == 4500 and 7 or 1, 0 end
  end
end
function GetNumSavedInstances() return 0 end
local ahPrices = { [2453] = 120, [2452] = 85, [3827] = 900 }
local owned, queries = true, 0
local ownedRows
local legacy = scenario == "sales-legacy"
local soldRows = scenario == "sales" or legacy
if soldRows then
  ERR_AUCTION_SOLD_S = legacy and "A buyer has been found for your auction of %s." or "（已售出）%1$s。"
  function C_Item.GetItemNameByID(id) return ({[3827] = "Potion", [2453] = "Bruiseweed"})[id] end
end
if legacy then
  function GetNumAuctionItems(kind) assert(kind == "owner"); return owned and 2 or 0 end
  function GetAuctionItemInfo(kind, i)
    assert(kind == "owner")
    if i == 2 then
      return "Bruiseweed", nil, 3, nil, nil, nil, nil, nil, nil, 900, 700, "PrivateBidder", nil, nil, nil, 1, 2453
    end
    return "Potion", nil, 2, nil, nil, nil, nil, nil, nil, 1000, nil, "PrivateBidder", nil, nil, nil, 0, 3827
  end
  function GetAuctionItemTimeLeft() return 3 end
elseif scenario == "owned-prices" then
  Enum = {AuctionStatus = {Active = 0, Sold = 1}}
  ownedRows = {}
  C_Item = C_Item or {}
  C_Item.GetItemID = function(location) return location.id end
  C_AuctionHouse = {PostCommodity = function() return false end, QueryOwnedAuctions = function() end,
    GetNumOwnedAuctions = function() return #ownedRows end,
    GetOwnedAuctionInfo = function(i)
      local id, quantity, buyout, sold = unpack(ownedRows[i])
      return {auctionID = 100 + i, itemKey = {itemID = id}, quantity = quantity, buyoutAmount = buyout,
        status = sold and 1 or 0, timeLeftSeconds = 18000}
    end}
  function hooksecurefunc(target, name, after)
    local before = target[name]
    target[name] = function(...) local result = before(...); after(...); return result end
  end
  -- Saved by 0.4.53: the per-item price divided by the stack once more.
  ForeverLinkCharDB = {auctions = {faction = {at = now - 60, items = {{item = 11285, quantity = 1600, buyout = 49, unitBuyout = 0}}}},
    auctionLots = {{item = 11285, quantity = 1600, buyout = 49, unitBuyout = 0, house = "faction", at = now - 60, firstSeen = now - 900}}}
elseif scenario == "sales" or scenario == "sales-query" then
  Enum = {AuctionStatus = {Active = 0, Sold = 1}}
  C_AuctionHouse = {
    QueryOwnedAuctions = function() queries = queries + 1 end,
    GetNumOwnedAuctions = function() return owned and (soldRows and 2 or 1) or 0 end,
    GetOwnedAuctionInfo = function(i)
      if i == 2 then
        return {auctionID = 12, itemKey = {itemID = 2453}, quantity = 3, buyoutAmount = 900, bidAmount = 700,
          status = Enum.AuctionStatus.Sold, bidder = "PrivateBidder"}
      end
      -- An active row carries one item's price, a sold row the total. The 1400 arrows for 75600 copper
      -- that once suggested a total here were a sold row.
      return {auctionID = 11, itemKey = {itemID = 3827}, quantity = 2, buyoutAmount = 500, status = Enum.AuctionStatus.Active,
        timeLeftSeconds = 18000, bidder = "PrivateBidder"}
    end,
  }
end
if scenario == "sales" then
  AUCTION_EXPIRED_MAIL_SUBJECT = "Auction expired: %s"
  AUCTION_REMOVED_MAIL_SUBJECT = "Auction cancelled: %1$s."
  function GetInboxNumItems() return 6 end
  function GetInboxHeaderInfo(i)
    local subject = (i == 2 or i == 3) and "Auction expired: Bruiseweed"
      or i == 5 and "Auction cancelled: Potion." or "Other subject"
    return nil, nil, i == 3 and "PrivateSender" or "Auction House", subject,
      i == 1 and 960 or 0, 0, 30 - (now - 1796403611) / 86400, 1, false, false, false, i == 3
  end
  function GetInboxInvoiceInfo(i)
    if i == 1 then return "seller", "Potion", "PrivateBuyer", 1000, 1000, 10, 50, nil, nil, nil, 2 end
    if i == 4 then return "buyer", "Other item", "PrivateSeller", 200, 200 end
    if i == 6 then return "seller_temp_invoice", "Bruiseweed", "PrivateBuyer", 700, 900, 30, 35, nil, nil, nil, 3 end
  end
  function C_Item.GetItemInfoInstant(name) return ({Potion = 3827, Bruiseweed = 2453})[name] end
  function GetInboxItem(i, slot)
    if slot ~= 1 then return end
    if i == 2 or i == 3 then return "Bruiseweed", 2453, nil, 3 end
    if i == 5 then return "Potion", 3827, nil, 2 end
  end
end
local mailReads = 0
if scenario == "mail" then
  -- Synthetic inbox: 60 letters, 50 visible. An alt of this account logged in earlier with ForeverLink.
  ForeverLinkDB = { last = { player = { t = now - 3600, owner = "Altx-Dawnbringer", body = "{}" } } }
  AUCTION_EXPIRED_MAIL_SUBJECT = "Auction expired: %s"
  AUCTION_SOLD_MAIL_SUBJECT = "Auction successful: %s"
  AUCTION_WON_MAIL_SUBJECT = "Auction won: %s"
  ATTACHMENTS_MAX_RECEIVE = 12
  local inbox = {
    { sender = "PrivatePlayerSender", subject = "PrivateSubjectLine", money = 500, days = 12.5, canReply = true,
      items = { { "Linen Cloth", 2589, 20 } } },
    { sender = "Altx", subject = "PrivateAltSubject", days = 29.4, canReply = true, items = { { "Fixture Ore", 2771, 10 } } },
    { sender = "Fixture Auction House", subject = "Auction expired: Mechanical Yeti", days = 1.5,
      items = { { "Mechanical Yeti", 21277, 1 }, [3] = { "Mechanical Yeti", 21277, 1 } } },
    { sender = "Fixture Auction House", subject = "Auction successful: Fixture Potion", money = 960, days = 29 },
    { sender = "Fixture Herald", subject = "PrivateSystemSubject", days = 2.25, legacy = true,
      items = { { "Fixture Gift", 9001, 2 } } },
    { sender = "PrivatePlayerSender", subject = "PrivateSubjectLine", days = 3, canReply = true, cod = 5000,
      returned = true, items = { { "Fixture Unknown", nil, 1 } } },
    { sender = "Fixture Auction House", subject = "Auction won: Essence", days = 29.5,
      items = { { "Fixture Essence", 11174, 2 } } },
    { sender = "Fixture Auction House", subject = "Auction won: Dust", days = 28,
      items = { { "Fixture Dust", 11176, 1 } } },
    { sender = "PrivatePlayerSender", subject = "Auction won: Fake", days = 29, canReply = true,
      items = { { "Fixture Fake", 5555, 1 } } },
  }
  for i = #inbox + 1, 50 do inbox[i] = { sender = "PrivatePlayerSender", subject = "PrivateSubjectLine", days = 20, canReply = true } end
  function GetInboxNumItems() return 50, 60 end
  function GetInboxHeaderInfo(i)
    mailReads = mailReads + 1
    local m = inbox[i]
    return nil, nil, m.sender, m.subject, m.money or 0, m.cod or 0, m.days, m.items and true or nil, false,
      m.returned or false, false, m.canReply or false, false
  end
  function GetInboxInvoiceInfo(i)
    if i == 4 then return "seller", "Fixture Potion", "PrivateBuyer", 1000, 1000, 10, 50 end
    if i == 7 then return "buyer", "Fixture Essence", "PrivateSeller", 1234, 4000, 0, 0, nil, nil, nil, 2 end
  end
  function GetInboxItem(i, slot)
    local row = inbox[i].items and inbox[i].items[slot]
    if not row then return end
    if inbox[i].legacy then return row[1], 133784, row[3], 1, true end -- older order: no item ID
    return row[1], row[2], 133784, row[3], 1, true
  end
  function GetInboxItemLink(i, slot)
    local row = inbox[i].items and inbox[i].items[slot]
    if row and row[2] then return "|cffffffff|Hitem:" .. row[2] .. "::::::::60:::::|h[" .. row[1] .. "]|h|r" end
  end
  function GetInboxText() error("mail body read") end
end
function IsAddOnLoaded(name) return name == "Auctionator" end
Auctionator = { API = { v1 = {
  GetAuctionPriceByItemID = function(_, id) return ahPrices[id] end,
  GetAuctionAgeByItemID = function(_, id) return 0 end,
} } }
local recipeReads = 0
C_TradeSkillUI = {
  GetAllRecipeIDs = function()
    assert(not combat, "Recipe enumeration in combat")
    recipeReads = recipeReads + 1
    return { 3171, 9999 }
  end,
  GetRecipeInfo = function(id) return { name = id == 3171 and "Mana Potion" or "Unknown", learned = id == 3171 } end,
  GetBaseProfessionInfo = function() return { professionName = scenario == "utf8" and "First Aid" or "Alchemy", skillLevel = 150, maxSkillLevel = 225, professionID = 171 } end,
  GetRecipeSchematic = function() return { outputItemID = 3827, quantityMin = 1, quantityMax = 1,
    -- The second count is unreadable in the schematic; the reagent-info API still has it.
    reagentSlotSchematics = { { quantityRequired = 1, reagents = { { itemID = 2453 } } }, { reagents = { { itemID = 2452 } } } } } end,
  GetRecipeNumReagents = function() return 2 end,
  GetRecipeReagentInfo = function(_, i) return "Reagent", 0, 1, 99 end,
  GetRecipeReagentItemLink = function(_, i) return ({ "|Hitem:2453::|h[a]|h", "|Hitem:2452::|h[b]|h" })[i] end,
}

if scenario == "no-state-apis" then GetBuildInfo, IsInInstance, C_Traits = nil, nil, nil end
-- Group roster: other members have names the addon must never write.
local roster = {size = 0, raid = false, leader = false, role = "NONE", units = {}}
if scenario == "party" then
  local playerClass, playerLevel, playerName = UnitClass, UnitLevel, UnitName
  function GetNumGroupMembers() return roster.size end
  function IsInRaid() return roster.raid end
  function UnitIsGroupLeader(unit) assert(unit == "player"); return roster.leader end
  function UnitGroupRolesAssigned(unit) assert(unit == "player"); return roster.role end
  function UnitIsUnit(a, b) return a == b or (b == "player" and roster.units[a] == "self") end
  function UnitClass(unit)
    local m = roster.units[unit]
    if m and m ~= "self" then return m.className, m.class end
    return playerClass(unit)
  end
  function UnitLevel(unit)
    local m = roster.units[unit]
    if m and m ~= "self" then return m.level end
    return playerLevel(unit)
  end
  function UnitName(unit)
    local m = roster.units[unit]
    if m and m ~= "self" then return m.name, "OtherRealm" end
    return playerName(unit)
  end
  function UnitGUID(unit)
    local m = roster.units[unit]
    if m and m ~= "self" then return "Player-4242-0000BEEF" end
    return "Player-1-00000001"
  end
end
local bagNameCached, bagNameReads = false, 0
local honor, pvpRank, onHonorShow
local bg = {status = "none", points = 1200, marks = 4, rep = 3000}
if scenario == "pvp-location" then
  honor, pvpRank = 0, 6
  function UnitPVPRank() return 0 end
  GetPVPRankInfo = nil
  function UnitHonor() return 0 end -- honor level progress, never spendable Honor
  function UnitHonorMax() return 8000 end
  C_MajorFactions = {GetCurrentRenownLevel = function(id) assert(id == 2800); return pvpRank end,
    GetMajorFactionData = function(id) assert(id == 2800)
      return {renownLevel = pvpRank, renownReputationEarned = bg.points, renownLevelThreshold = 5000} end}
  function GetMaxBattlefieldID() return 2 end
  function GetBattlefieldStatus(i) if i == 1 then return bg.status, "Warsong Gulch" end return "none" end
  function GetBattlefieldTimeWaited() return 95000 end
  function GetBattlefieldWinner() return bg.winner end
  function GetBattlefieldInstanceRunTime() return 1260000 end
  function GetNumBattlefieldScores() return bg.rows and #bg.rows or 2 end
  function GetBattlefieldScore(i)
    if bg.rows then return unpack(bg.rows[i]) end
    if i == 1 then return "PvpOtherguy", 9, 30, 1, 400 end
    return "Hunterx", 4, 22, 2, bg.scoreHonor or 310
  end
  function UnitFactionGroup() return "Alliance" end
  function GetItemCount(id) return id == 20558 and bg.marks or 0 end
  function GetFactionInfoByID(id) if id == 890 then return "Silverwing Sentinels", "", 5, 0, 21000, bg.rep end end
  C_CurrencyInfo.GetCurrencyInfo = function(id) if id == 1792 and honor then return {quantity = honor, maxQuantity = 75000} end end
  function GetInstanceInfo() return "Fixture Depths", "party", 1, "Normal", 5, 0, false, 123 end
  C_Map.GetBestMapForUnit = function() return nil end
end
if scenario == "feedback" then
  -- The legacy API may give an unusable ID while the item link still identifies the slot.
  local inventory = GetInventoryItemID
  GetInventoryItemID = function(unit, slot) return slot == 2 and 0 or inventory(unit, slot) end
  local container = C_Container.GetContainerItemInfo
  C_Container.GetContainerItemInfo = function(bag, slot)
    local row = container(bag, slot)
    if row and row.itemID == 2453 then row.itemID = 9902453 end
    return row
  end
  local itemInfo = C_Item.GetItemInfo
  C_Item.GetItemInfo = function(item) if item ~= 9902453 then return itemInfo(item) end end
  C_Item.GetItemNameByID = function(item)
    if item == 9902453 then
      bagNameReads = bagNameReads + 1
      if bagNameCached then return "测试草药" end
    end
  end
end
-- Threat: the stub fails loudly if the addon asks about any unit pair except the player against target/boss1-4.
local threatClock, threatUnits, threatValues, threatReads = 1000, {}, {}, {}
if scenario == "threat" then
  function GetInstanceInfo() return "Fixture Raid", "raid", 9, "Normal", 40, 0, false, 123 end
  function GetTime() return threatClock end
  local exists = UnitExists
  function UnitExists(unit) return threatUnits[unit] or exists(unit) end
  function UnitDetailedThreatSituation(unit, mob)
    assert(unit == "player", "read another unit's threat: " .. tostring(unit))
    assert(mob == "target" or tostring(mob):match("^boss[1-4]$"), "unexpected threat unit " .. tostring(mob))
    threatReads[#threatReads + 1] = mob
    local row = threatValues[mob]
    if row == "secret" then error("attempt to compare a secret value") end
    if row then return row[1], row[2], row[3], row[3], 1000 end
  end
end
-- Boss fights: arg[3] is the client, arg[4] the saved settings.
local fights = scenario == "fights" and { place = "none", on = false, switches = {} }
if fights then
  local region, portal, locale = unpack(({ us = { 1, "US", "enUS" }, ["us-zh"] = { 1, "US", "zhCN" }, cn = { 5, "CN", "zhCN" },
    ["cn-region"] = { 5, nil, "enUS" }, ["cn-portal"] = { nil, "cn", "enUS" }, ["cn-locale"] = { nil, nil, "zhCN" },
    ["unread-en"] = { nil, nil, "enUS" } })[arg[3]], 1, 3)
  function GetCurrentRegion() return region or error("unreadable") end
  function GetCVar(name) assert(name == "portal"); return portal end
  function GetLocale() return locale end
  function UnitGUID(unit) return unit == "player" and "Player-1-00000001" or nil end
  function GetInstanceInfo() return "Fixture Keep", fights.place, 9, "", 40, 0, false, 249 end
  function IsInInstance() return fights.place ~= "none", fights.place end
  function GetNumGroupMembers() return 3 end
  function IsInRaid() return true end
  function UnitIsUnit(a, b) return a == "raid1" and b == "player" end
  C_ChatInfo = { IsLoggingCombat = function() return fights.on, false end }
  function LoggingCombat(v)
    if v ~= nil then fights.on = v; fights.switches[#fights.switches + 1] = v end
    return fights.on
  end
  ForeverLinkDB = ({ fresh = {}, old = { combatlog = true },
    owned = { combatlog = true, combatOwned = true } })[arg[4]]
  if arg[4] == "owned" then fights.place, fights.on = "raid", true end
end
-- /combatlog as in Blizzard_ChatFrameBase/Shared/SlashCommands.lua. arg[3] is "cn" for a China realm.
local hand = scenario == "combat-log-hand" and { place = "none", on = false, calls = {}, caller = "Blizzard_ChatFrameBase/Shared/SlashCommands.lua", notices = {} }
if hand then
  function GetCurrentRegion() return arg[3] == "cn" and 5 or 1 end
  function IsInInstance() return hand.place ~= "none", hand.place end
  function LoggingCombat(v)
    if v ~= nil then hand.on = v; hand.calls[#hand.calls + 1] = v end
    return hand.on
  end
  function hooksecurefunc(name, hook)
    local original = assert(_G[name], name)
    _G[name] = function(...) local out = { original(...) }; hook(...); return unpack(out) end
  end
  function debugstack()
    return "[Interface/AddOns/ForeverLink/ForeverLink.lua]:1: in function <x>\n[C]: in function 'LoggingCombat'\n[Interface/AddOns/" .. hand.caller .. "]:859: in function <y>\n"
  end
  hand.client = LoggingCombat
  function hand.slash() if LoggingCombat() then LoggingCombat(false) else LoggingCombat(true) end end
end
local chunk = assert(loadfile(path))
local secretText, chatWrites, chatSweeps, secretChecks
if scenario == "secret-chat" then
  secretText = setmetatable({}, {
    __index = function(_, key) error("attempt to index secret chat text: " .. key) end,
  })
  chatWrites, chatSweeps, secretChecks = 0, 0, 0
  local nativeType = type
  -- WoW's type() still reports "string" for a secret string.
  setfenv(chunk, setmetatable({
    type = function(value) return value == secretText and "string" or nativeType(value) end,
  }, { __index = _G }))
  function issecretvalue(value)
    if value ~= secretText then return false end
    secretChecks = secretChecks + 1
    return true
  end
  function DEFAULT_CHAT_FRAME:AddMessage(text)
    chatWrites = chatWrites + 1
    self.last = text
  end
  function DEFAULT_CHAT_FRAME:RemoveMessagesByPredicate(predicate)
    if issecretvalue then assert(not predicate(secretText), "secret chat removed") end
    assert(not predicate("Ordinary chat"), "ordinary chat removed")
    assert(predicate(self.last), "ForeverLink log line not removed")
    chatSweeps = chatSweeps + 1
  end
end
local addon = {}
assert(loadfile((path:gsub("ForeverLink%.lua$", "ExplorationData.lua"))))("ForeverLink", addon)
assert(loadfile((path:gsub("ForeverLink%.lua$", "LegacyChallengeData.lua"))))("ForeverLink", addon)
-- Only the shape of the optional addon's public tables. No installed addon data.
local sourceReads = 0
local function syntheticGear()
  local ranks = {private = {{999001, 1}}}
  for i, slot in ipairs({"head", "neck", "shoulder", "back", "chest", "wrist", "hands", "waist",
      "legs", "feet", "finger", "trinket", "main", "off", "ranged"}) do
    local base = 60000 + 10 * i
    ranks[slot] = {{base + 1, 9}, {base + 6, 6}, {base + 5, 5}, {base + 3, 3},
      {base + 4, 4}, {base + 1, 1}, {base + 2, 2}, {-1, 1}, {"PrivatePlayer", 1}}
  end
  return {
    BisModule = {cls = "mage", tspec = "fire", TreeSpecMap = {hunter = {"bm", "mm", "surv"}}},
    BisRank = {hunter = {bm = ranks, mm = {head = {{888001, 1}}}}, mage = {fire = {head = {{999002, 1}}}}},
    GearSrc = setmetatable({}, {__index = function(_, id)
      sourceReads = sourceReads + 1
      if id == 888001 then error("source unavailable") end
      return "掉落|Fixture Vault " .. id
    end}),
  }
end
local bagChanges = 0
if scenario == "heavy" then
  -- Thirty busy days of Journalator rows, twelve kinds a day.
  local logs = {}
  for i, kind in ipairs({ "BasicMailReceived", "BasicMailSent", "Failures", "Invoices", "LootContainers", "Posting", "Questing", "Taxis",
    "Trades", "TrainingCosts", "VendorRepairs", "Vendoring" }) do
    logs[kind] = {}
    for day = 0, 29 do
      local copper = 1000 + (day * 7919 + i * 104729) % 200000
      logs[kind][day + 1] = { time = now - day * 86400, source = { character = "Hunterx Dawnbringer", realm = "PvE" }, money = copper, deposit = copper,
        rewardMoney = copper, moneyIn = copper, moneyOut = 0, invoiceType = "seller", value = copper, vendorType = "sell", unitPrice = copper, count = 1 }
    end
  end
  Journalator, JOURNALATOR_ARCHIVE_TIMES = { State = { Logs = logs } }, { now - 40 * 86400 }
  DF_NS = syntheticGear()
  -- Six full 20-slot bags, nine 98-slot bank tabs. 19 worn, 11 carried and 30 stored gear items.
  Enum = {BagIndex = {ReagentBag = 5}}
  for i = 1, 9 do Enum.BagIndex["CharacterBankTab_" .. i] = 5 + i end
  local function name(id) return "Fixture " .. (id < 5000 and "Armor " or "Material ") .. id end
  local function link(id) return "|Hitem:" .. id .. ":0:0|h[" .. name(id) .. "]|h" end
  function GetInventoryItemID(_, slot) if slot > 0 then return 1000 + slot end end
  function GetInventoryItemLink(_, slot) if slot > 0 then return link(1000 + slot) end end
  C_Item = {
    GetItemInfo = function(value)
      local id = type(value) == "number" and value or tonumber(value:match("item:(%d+)"))
      return name(id), nil, 3, 63, nil, nil, nil, nil, id < 5000 and "INVTYPE_CHEST" or "", nil, nil, 4, 1, nil, nil, 999
    end,
    GetItemSetInfo = function() return "Fixture Armor Set" end,
    GetItemStats = function() return {ITEM_MOD_AGILITY_SHORT=18, ITEM_MOD_STAMINA_SHORT=14} end,
  }
  C_Container = {
    GetContainerNumSlots = function(bag) return bag < 6 and 20 or 98 end,
    GetContainerItemInfo = function(bag, slot)
      local id = 10000 + bag * 100 + slot
      if bag == 0 and slot <= 11 then id = 2000 + slot end
      if bag == 6 and slot <= 30 then id = 3000 + slot end
      if bag == 1 and slot == 1 then id = 6948 end
      return {itemID = id, hyperlink = link(id), stackCount = bag == 5 and slot == 20 and 1 + bagChanges or 1}
    end,
    GetItemCooldown = function() return 0, 0, 1 end,
  }
  function GetRangedHitModifier() return 5.25 end
  C_Map.GetMapArtID = function(id) return addon.explorationMaps[id].artID end
  C_MapExplorationInfo = {GetExploredMapTextures = function(id)
    local tiles = {}
    for file in pairs(addon.explorationMaps[id].textures) do tiles[#tiles + 1] = {fileDataIDs = {file}} end
    return tiles
  end}
  function GetAchievementInfo(id)
    return id, "Fixture Challenge", 0, false
  end
  function GetAchievementNumCriteria(id) return arg[3] == "overflow" and id < 70000 and 8 or 3 end
  function GetAchievementCriteriaInfo(id, i)
    return "Explore area " .. id .. "-" .. i, 0, false, i, 5, nil, nil, nil, nil, id * 10 + i
  end
  ForeverLinkDB = {auctionResults = {}}
  ForeverLinkCharDB = {auctionInboxSeen = true, pendingAuctions = {owned = {}, notices = {}},
    flights = {at = now - 20, nodes = {}}}
  for i = 1, 25 do ForeverLinkCharDB.flights.nodes[i] = {id = i, name = "Fixture Port " .. i} end
  for i = 1, 30 do
    local row = {item = 11000 + i, name = name(11000 + i), quantity = i, at = now - 60 * i, house = "faction"}
    if i % 2 == 0 then row.status, row.pricePaid = "bought", 1327 * i
    else row.status, row.gross, row.net, row.deliveredAt = "sold", 1000 * i, 950 * i, row.at + 10 end
    ForeverLinkDB.auctionResults[i] = {owner = "Hunterx-Dawnbringer", result = row}
  end
  for i = 1, 3 do ForeverLinkCharDB.pendingAuctions.notices[i] = {at = now - i, item = 11000 + i, name = name(11000 + i)} end
end
local craftFixture
if scenario == "craft-sequence" then
  local mode, epoch = arg[3], now
  local f = {reads = 0, clocks = 0, ids = {}, names = {}, open = false, epoch = epoch}
  craftFixture = f
  local extra = ({fishing={"Fishing",356},herbalism={"Herbalism",182},skinning={"Skinning",393},
    ["tool-fishing"]={"Fishing",356},["second-profession"]={"Tailoring",197},
    ["modern-off-zero"]={"Tailoring",197},modernPair={"Tailoring",197}})[mode]
  local transition = mode:match("^cast%-close") or mode:match("^missed%-") or mode:match("^tool%-missed") or mode == "dedupe" or mode == "failed-write"
  if transition then extra = {"Tailoring",197} end
  if extra then profs[2] = {extra[1], 75, 150, extra[2]} end
  function GetProfessions()
    if f.startup == "partial" then return 2 end
    if f.startup then return end
    if mode == "tool-fishing" then return 2 end
    if mode:match("^sold") or mode == "zero-slots" or mode == "long-wrap" or f.none then return end
    if extra then return 1, 2 end
    return 1
  end
  local size = tonumber(mode:match("logout%-(%d+)")) or tonumber(mode:match("closed%-(%d+)")) or (mode:match("^drop") and 40 or 500)
  for i = 1, size do
    local id = 800000 + i
    f.ids[i], f.names[id] = id, "Study " .. i
  end
  if extra or mode == "rollback" or mode == "invalid-trade" or mode:match("^group") or mode:match("^alternate") or mode == "cast-unreadable" or mode == "partial"
    or mode == "empty" or mode == "clock-conflict" or mode == "roster-recover" or mode == "linked-close"
    or mode == "last-profession" or mode == "second-profession" or mode:match("^logout%-pending") then
    f.ids[1], f.ids[2] = 17187, 17562
    f.names[17187], f.names[17562] = "Transmute: Arcanite", "Transmute: Water to Air"
    if mode ~= "group-slices" then f.ids = {17187, 17562} end
  elseif mode == "linked" or mode:match("^reload") or mode == "unlearned" or mode == "removed" or mode == "relearn" then
    f.ids, f.names, f.open = {17187}, {[17187] = "Transmute: Arcanite"}, true
  end
  if mode:match("^install") or mode == "tool-refresh" or mode == "tool-unreadable" or mode == "independent" or mode == "unreadable-cast" then
    f.ids, f.names = {17187}, {[17187]="Transmute: Arcanite"}
    if mode:match("^install") then
      ForeverLinkCharDB = {craftSequence = 41, installationId = string.rep("a", 24)}
    elseif mode == "independent" then
      f.ids[2], f.names[11479] = 11479, "Transmute: Iron to Gold"
    end
  end
  if transition then
    f.transition = true
    if mode:match("^cast%-close") or mode == "dedupe" or mode == "failed-write" then
      f.ids[3], f.names[11479] = 11479, "Transmute: Iron to Gold"
    end
  end
  function GetTime() return now - epoch + 100 end
  function IsPlayerSpell(id) return false end
  if transition or mode == "modernPair" or mode == "modern-off-zero" then
    f.names[18560] = "Mooncloth"
    C_TradeSkillUI.GetBaseProfessionInfo = function()
      return f.tailoring and {professionName="Tailoring",professionID=197} or {professionName="Alchemy",professionID=171}
    end
  end
  C_TradeSkillUI.GetAllRecipeIDs = function() f.reads = f.reads + 1; return f.ids end
  C_TradeSkillUI.GetRecipeInfo = function(id)
    f.reads = f.reads + 1
    if f.open and f.names[id] then return {name = f.names[id], learned = id ~= f.unlearned} end
    if f.open and id ~= f.missing then return {learned=false} end
  end
  C_TradeSkillUI.GetRecipeSchematic, C_TradeSkillUI.GetRecipeNumReagents = nil, nil
  C_TradeSkillUI.GetRecipeCooldown = function(id)
    f.reads, f.clocks = f.reads + 1, f.clocks + 1
    if mode == "linked-close" and id == 17562 then return 0 end
    if not f.open then return end
    if transition then
      if id == 3171 then f.potionReads = f.potionReads + 1; return end
      if id == 18560 then return 342000 end
      if id == 11479 then return 3600 - (now - epoch) end
      if id == 17562 then return 0 end
      if f.cast then
        if f.delayed then return 0 end
        if f.pending then return end
        return 169200 - (GetTime() - f.cast)
      end
      if mode == "failed-write" and f.changed then return 7200 end
      if mode == "cast-close-tailor" or mode == "dedupe" then return 0 end
      return math.max(0, 10 - (now - epoch))
    end
    if mode == "modernPair" or mode == "modern-off-zero" then
      if f.tailoring then if id == 18560 then return 342000 end; if mode == "modern-off-zero" then return 0 end; return end
      return id == 17187 and 169200 or 0
    end
    if mode:match("^install") then return f.cast and 169200 or 0 end
    if mode == "tool-refresh" or mode == "tool-unreadable" then return f.cast and 169200 or 10 end
    if mode == "independent" or mode == "unreadable-cast" then
      if id == 11479 then return f.cast and 3600 or 10 end
      if not f.cast then return 5 end
      return
    end
    if mode == "invalid-trade" and id == 17187 then return 2592001 end
    if mode == "clock-conflict" then return 0 end
    if mode == "reload-zero" or mode == "reload-global" then return 169200 end
    if mode == "cast-unreadable" and id == 17562 and f.cast then return end
    if mode == "logout-cast-slice" and id == 800001 then return 3600 end
    if mode:match("^logout%-%d") then return id == f.used and 4500 or 0 end
    if mode:match("^alternate") then
      local active = mode == "alternate" and 17187 or 17562
      if id == active and now ~= epoch + 60 then return 169200 - (now - epoch) end
      if id ~= active and now ~= epoch + 120 then return 0 end
    elseif mode == "group-slices" and (id == 17187 or id == 17562) then
      if not f.first then f.first = id end
      if id == f.first then return 169200 - (now - epoch) end
      now = epoch + 1; return 0
    elseif id == 17562 or id == 17187 and not f.cast then return 0
    elseif (mode:match("^closed") or mode:match("^drop") or mode == "interrupted") and id == 800001 then return 3600 end
  end
  C_Spell.GetSpellCooldown = function(id)
    f.reads, f.clocks = f.reads + 1, f.clocks + 1
    if mode == "cast-unreadable" and id == 17562 and f.cast then return end
    if mode:match("^alternate") or mode == "group-slices" and id < 800000 then return end
    if id == 3171 and f.potionReads then return end
    if id == 17187 then
      if transition or mode:match("^install") or mode == "independent" or mode == "unreadable-cast" or f.zero or mode == "invalid-trade" or mode == "modernPair" or mode == "modern-off-zero" or mode == "reload-zero" or (mode == "rollback" or mode == "group-refresh" or mode == "cast-unreadable" or mode == "roster-recover"
        or mode == "linked-close" or mode:match("^logout%-pending")) and not f.cast then return {startTime = 0, duration = 0} end
      return {startTime = f.cast or 100, duration = 169200}
    end
    if id == f.used then return {startTime = 100, duration = 4500} end
    if f.open or mode == "closed-zero" or mode == "linked-close" then return {startTime = 0, duration = 0} end
  end
  if mode:match("^tool%-") or mode == "zero-slots" or mode == "long-wrap" or mode == "sold" or mode == "sold-unreadable" then
    C_Container.GetContainerNumSlots = function(bag) return bag == 0 and not f.unavailable and 16 or 0 end
    C_Container.GetContainerItemInfo = function(_, slot)
      if slot == 1 and not f.empty then return {itemID = 15846, stackCount = 1} end
    end
    C_Container.GetItemCooldown = function(id)
      if id ~= 15846 then return end
      if mode == "long-wrap" then return GetTime() + 4294967.296 - 25 * 86400, 30 * 86400, 1 end
      if not f.noClock then return f.toolStart or 100, 255600, 1 end
    end
    if mode == "sold" then function GetItemCount(id) return id == 15846 and not f.empty and 1 or 0 end end
  end
  if mode == "tool-no-trade" then
    C_TradeSkillUI, GetProfessions, GetProfessionInfo = nil, nil, nil
  elseif mode == "tool-no-skills" then
    GetProfessions, GetProfessionInfo = nil, nil
  elseif mode == "tool-no-container" then
    GetItemCooldown, C_Container.GetItemCooldown = C_Container.GetItemCooldown, nil
  end
  if mode:match("^legacy") then
    f.ui, C_TradeSkillUI = C_TradeSkillUI, nil
    f.ids, f.names = {17187,17562}, {[17187]="Transmute: Arcanite",[17562]="Transmute: Water to Air"}
    ForeverLinkCharDB = {craftSources = {[171] = {["Alchemy:Transmute: Arcanite"]=true}}}
    function GetNumTradeSkills() f.legacyRead = true; return f.filtered and 1 or 2 end
    function GetTradeSkillLine() return "Alchemy", 150, 225 end
    function GetTradeSkillInfo(i) return (i == 1 and not f.filtered) and "Transmute: Arcanite" or "Transmute: Water to Air", "optimal" end
    function GetTradeSkillNumMade() return 1, 1 end
    function GetTradeSkillNumReagents() return 0 end
    function GetTradeSkillItemLink() end
    function GetTradeSkillCooldown(i) f.legacyCooldown = true; return (i == 1 and not f.filtered) and 169199 or 0 end
  end
end
if scenario == "craft-scale" or (scenario == "craft-cooldowns" and arg[3] == "discovery") then
  local mode = arg[3]
  function IsPlayerSpell() return false end
  function GetTime() return 100 end
  local size = mode == "discovery" and 500 or mode == "over-count" and 129 or 128
  local rows = {}
  for i = 1, size do
    local prefix = mode == "over-bytes" and string.rep("精", 20) or mode == "near" and string.rep("精", 9) or ""
    rows[i] = {id = 800000 + i, name = prefix .. "Study " .. i}
  end
  function GetProfessions() return 1 end
  local ids = {}
  for i, row in ipairs(rows) do ids[i] = row.id end
  C_TradeSkillUI.GetAllRecipeIDs = function() return ids end
  C_TradeSkillUI.GetRecipeSchematic, C_TradeSkillUI.GetRecipeNumReagents = nil, nil
  local stats = {calls = 0, peak = 0}
  craftFixture = stats
  local function probe(id)
    if id > 800000 and id <= 800000 + size then stats.calls = stats.calls + 1; return true end
  end
  C_TradeSkillUI.GetRecipeInfo = function(id)
    if rows[id - 800000] then return {name = rows[id - 800000].name, learned = true} end
    stats.other = (stats.other or 0) + 1
  end
  C_TradeSkillUI.GetRecipeCooldown = function(id)
    if probe(id) and (mode ~= "discovery" or id == 800500) then return id - 790000 end
  end
  C_Spell.GetSpellCooldown = function(id) probe(id); return {startTime=0,duration=0} end
end
if scenario == "craft-cooldowns" and arg[3] ~= "discovery" then
  local f = {bags = {15846, 17716, 2453}, calls = {}, saltDuration = 259200, arcDuration = 172800}
  craftFixture = f
  function IsPlayerSpell(id) return id == 18560 end
  profs[2] = {"Tailoring", 300, 300, 197}
  function GetProfessions() return 1, 2 end
  ForeverLinkCharDB = {recipes = {Tailoring = {profession = "Tailoring", skillLine = 197,
    recipes = {{id = 18560, name = "Mooncloth"}}}}}
  if arg[3] == "sinks" then
    ForeverLinkDB = {sinks = {clog = true, whisper = true}}
    function SendChatMessage() f.whisper = true end
  end
  if arg[3] == "evidence" then
    f.bags, f.arcDuration, f.saltDuration = {15846}, 169200, 255600
    function GetSpellInfo(id) if id == 18560 then return "Mooncloth" end end
  end
  function GetTime() return now - 1796400000 + 100.6 end
  C_Container.GetContainerNumSlots = function(bag) return bag == 0 and #f.bags or 0 end
  C_Container.GetContainerItemInfo = function(_, slot) return {itemID = f.bags[slot], stackCount = 1} end
  C_Container.GetItemCooldown = function(id)
    if id == 15846 then return 90, f.saltDuration, 1 end
    if id == 17716 then return 0, 0, 1 end
    if id == 2453 then f.unrelated = true end
  end
  local names = {[17187] = "Transmute: Arcanite", [17562] = "Transmute: Water to Air",
    [990111] = "Fixture Refining", [990114] = "Fixture Research", [990112] = "Fixture Study", [3171] = "Mana Potion", [9999] = "PrivatePlayer"}
  C_TradeSkillUI.GetAllRecipeIDs = function() return {17187, 17562, 990111, 990112, 990114, 3171, 9999} end
  if arg[3] == "evidence" or arg[3] == "legionite" then
    names[11479], names[1317279] = "Transmute: Iron to Gold", "Transmute: Legionite"
    C_TradeSkillUI.GetAllRecipeIDs = function() return {17187, 17562, 11479, 1317279} end
  end
  local alchemy = C_TradeSkillUI.GetAllRecipeIDs
  C_TradeSkillUI.GetBaseProfessionInfo = function()
    return f.tailoring and {professionName="Tailoring",professionID=197} or {professionName="Alchemy",professionID=171}
  end
  C_TradeSkillUI.GetAllRecipeIDs = function() return f.tailoring and {18560} or alchemy() end
  names[18560] = "Mooncloth"
  C_TradeSkillUI.GetRecipeInfo = function(id) if names[id] then return {name = names[id], learned = id ~= 9999} end end
  C_TradeSkillUI.GetRecipeCooldown = function(id)
    if id == 17562 or id == 11479 or id == 1317279 then return 0 end
    if id == 990111 then return f.refining or 12345.2, false end
    if id == 990112 then return 6000, false, 1, 2 end
    if id == 9999 then f.unrelated = true end
  end
  C_Spell = { GetSpellCooldown = function(id)
    f.calls[id] = (f.calls[id] or 0) + 1
    if id == 18560 and arg[3] == "evidence" then return {startTime = 99, duration = 342000} end
    if id == 18560 then return {startTime = 99, duration = 345600, isEnabled = true} end
    if id == 3171 then return {startTime = GetTime(), duration = 1.5, isEnabled = true} end
    if id == 990112 then return {startTime=100,duration=6000} end -- an available charge still wins
    if id == 990114 and f.firstUse then return {startTime = 100, duration = 4500, isEnabled = true} end
    if id == 990114 then return {startTime = 0, duration = 0} end
    if id == 17187 then return {startTime=95,duration=f.arcDuration} end
    if id == 17562 or id == 990111 or id == 11479 or id == 1317279 then return {startTime=0,duration=0} end
  end }
end
local vault
if scenario == "guildbank" or scenario == "guildbank-full" then
  vault = {tab = 1, guild = "Fixture Guild", reads = 0, full = scenario == "guildbank-full"}
  function GetGuildInfo(unit) assert(unit == "player"); return vault.guild, "PrivateRank" end
  function GetNumGuildBankTabs() return vault.full and 8 or 4 end
  function GetCurrentGuildBankTab() return vault.tab end
  function GetGuildBankTabInfo(tab)
    if not vault.full and (tab == 2 or tab == 1 and vault.revoked) then return "PrivateTab", 1, false end
    return tab == 1 and "材料" or "Tab " .. tab, 1, true, false, 0
  end
  local function checkSlot(tab, slot)
    vault.reads = vault.reads + 1
    if vault.closed or tab ~= vault.tab or not select(3, GetGuildBankTabInfo(tab)) or slot < 1 or slot > 98 then
      vault.forbidden = true
    end
    return not vault.empty and (vault.full or slot == 98 or tab == 1 and slot == 2)
  end
  function GetGuildBankItemInfo(tab, slot)
    if checkSlot(tab, slot) then return 123, vault.full and 1000 or tab + slot, false end
  end
  function GetGuildBankItemLink(tab, slot)
    if checkSlot(tab, slot) and not vault.loading then
      return "|Hitem:" .. (vault.full and 1000000 + slot or 2589) .. ":0|h[PrivatePlayer]|h"
    end
  end
  local function forbidden() vault.forbidden = true end
  GetGuildBankTransaction, GetGuildBankMoney, GetGuildRosterInfo = forbidden, forbidden, forbidden
  QueryGuildBankTab, SetCurrentGuildBankTab, QueryGuildBankLog = forbidden, forbidden, forbidden
end
chunk("ForeverLink", addon)
local function fire(event, ...) for _, h in ipairs(handlers) do h(nil, event, ...) end end
local function drain() while #timers > 0 do local t = table.remove(timers, 1); t() end end
-- The newest reason record, with the carrier's escapes removed: which list or scan was read and not kept.
local function readFailures()
  local found
  for _, line in ipairs(lines) do found = line:match("^FLK1 %S+ %d+ recipes 1/1 %d+ (.*!FLK2:readFailures.*)$") or found end
  return found and found:gsub('\\"', '"')
end
if scenario == "recipes-replay" then
  -- Every window was opened while no helper followed the log. The account save keeps only the last one.
  local function saved(profession, line, id)
    return {profession = profession, rank = 100, max = 150, skillLine = line, count = 1,
      recipes = {{id = id, name = "Fixture " .. id, item = id + 1, min = 1, max = 1, mats = {{2453, 1}}}}}
  end
  ForeverLinkDB = {last = {recipes = {t = now - 7200, owner = "Hunterx-Dawnbringer", body = "{}"}}}
  ForeverLinkCharDB = {
    recipes = {Alchemy = saved("Alchemy", 171, 990201), Cooking = saved("Cooking", 185, 990203), Tailoring = saved("Tailoring", 197, 990205)},
    recipeSaves = {Alchemy = {t = now - 7200, colors = "o"}, Tailoring = {t = now - 7200}},
  }
end
fire("ADDON_LOADED", "ForeverLink")
fire("PLAYER_ENTERING_WORLD")
if scenario == "aura-events" then
  drain()
  local calls, reads = 0, 0
  C_UnitAuras.GetAuraDataByIndex = function(_, i) if i == 1 then reads = reads + 1 end end
  local function dispatch(unit)
    for _, f in ipairs(createdFrames) do
      local filter = f.events.UNIT_AURA
      if filter == true or filter == unit then
        calls = calls + 1
        f:onEvent("UNIT_AURA", unit)
      end
    end
  end
  for i = 1, 100 do dispatch("raid" .. (i % 40 + 1)) end
  drain()
  assert(reads == 0, "another unit triggered a player read")
  attackPower = 915
  dispatch("player"); drain()
  io.write("UNIT_AURA ", arg[3], " calls=", calls, " player reads=", reads, "\n")
  assert(reads == 1 and ForeverLinkDB.last.stats.body:find("915"), "player buffs or stats not refreshed")
  assert(calls == (arg[3] == "unit-event" and 1 or 101), "wrong UNIT_AURA registration")
  return
end

if scenario == "partial-auras" then
  drain()
  local secret = setmetatable({}, {__index = function() error("secret aura indexed") end})
  function issecretvalue(v) return rawequal(v, secret) end
  local full, changed = false, false
  local function read(_, i)
    if i == 1 then return {name = "First", spellId = 101, expirationTime = 130} end
    if full then if i == 2 then return {name = "Last", spellId = 102} end; return end
    if i == 2 then return {name = secret} end
    if i == 3 then error("one slot refused") end
    if i == 4 then return secret end
    if i == 5 then return {name = changed and "Changed" or "Last", spellId = 102} end
  end
  C_UnitAuras.GetAuraDataByIndex = read
  if arg[3] == "hybrid" then UnitBuff = function() return nil end end
  if arg[3] == "legacy" then
    C_UnitAuras = nil
    function UnitBuff(unit, i)
      local row = read(unit, i)
      if rawequal(row, secret) then return secret end
      if row then return row.name, nil, "icon", 1, nil, 60, row.expirationTime, nil, nil, nil, row.spellId end
    end
  end
  local function refresh()
    now = now + 1
    fire("UNIT_AURA", "player"); drain()
    local last
    for _, line in ipairs(lines) do if line:find("!FLK2:hiddenNow", 1, true) then last = line end end
    return (last or ""):gsub('\\"', '"')
  end
  local marker = refresh()
  assert(marker:find('"partialBuffs"', 1, true) and marker:find("First") and marker:find("Last"), "readable rows lost")
  assert(marker:find('"kinds":["auras"]', 1, true) and marker:find('"remainingSeconds":30', 1, true), "missing marker or duration")
  assert(ForeverLinkDB.last["auras.unavailable"] and not ForeverLinkDB.last.auras, "old list still implies missing buffs")
  if arg[3] == "capture" then io.write(table.concat(lines, "\n"), "\n"); return end
  lines = {}
  assert(refresh() == "", "unchanged partial repeated")
  changed = true
  assert(refresh():find("Changed"), "new readable rows lost while hidden")
  changed, full = false, true
  assert(refresh():find('"kinds":[]', 1, true) and ForeverLinkDB.last.auras.body:find("Last") and not ForeverLinkDB.last["auras.unavailable"], "full read did not recover")
  full = false
  assert(refresh():find("First"), "identical rows hid a change of completeness")
  full = true
  assert(refresh():find('"kinds":[]', 1, true), "identical rows kept the hidden marker")
  return
end

if scenario == "partial-owned" or scenario == "owned-fallback" then
  drain()
  local full, rows, secret = true, {}, {}
  function issecretvalue(v) return rawequal(v, secret) end
  C_AuctionHouse = {
    HasFullOwnedAuctionResults = function() return full end,
    QueryOwnedAuctions = function() queries = queries + 1 end,
    GetNumOwnedAuctions = function() return #rows end,
    GetOwnedAuctionInfo = function(i) return rows[i] end,
  }
  local active = {itemKey = {itemID = 2453}, status = 0, quantity = 1, buyoutAmount = 500, bidAmount = 300}
  local function sold(id)
    return {auctionID = id, itemKey = {itemID = 2452}, status = 1, quantity = 2, bidAmount = 700}
  end
  local function update(...)
    rows, now = {...}, now + 1
    fire("OWNED_AUCTIONS_UPDATED")
  end
  fire("AUCTION_HOUSE_SHOW")
  if arg[3] == "unread-first" then
    update({}, sold(17)); drain()
    local db = ForeverLinkCharDB
    assert(#db.pendingAuctions.owned == 1, "first readable sale lost")
    assert(not db.auctions and not db.auctionBids, "unread first list created an empty house or bid record")
    return
  end
  update(active, sold(nil)); drain()
  local db, house = ForeverLinkCharDB, ForeverLinkDB.ahVisits[1].market
  local saved, lots, bids = db.auctions[house], db.auctionLots, db.auctionBids.own[house]
  if scenario == "owned-fallback" then
    local mode, reads = arg[3], 0
    if mode == "migration" then db.ownedKeys = nil end
    local function lot(id, bid)
      return {auctionID = id, itemKey = {itemID = 3827}, quantity = 1, buyoutAmount = 900, bidAmount = bid, status = 0}
    end
    C_AuctionHouse.GetOwnedAuctionInfo = function(i) reads = reads + 1; return rows[i] end
    fire("AUCTION_HOUSE_CLOSED"); drain(); fire("AUCTION_HOUSE_SHOW")
    full = false
    if mode == "nil" or mode == "error" then
      C_AuctionHouse.HasFullOwnedAuctionResults = function() if mode == "error" then error("unsupported") end end
      update(lot(21, 400))
      assert(#db.auctions[house].items == 1 and db.auctions[house].items[1].item == 3827, "unknown completeness blocked a usable list")
      drain(); assert(queries == 0)
      return
    end
    if mode == "hole" then full = true end
    if mode == "hole" then update(lot(21, 400), {}, lot(22, 450), sold(13))
    else update(lot(21, 400), lot(22, 450), sold(13)) end
    assert(#db.pendingAuctions.owned == 2, "sale waited for full results")
    assert(db.auctions[house] == saved, "partial committed before the full list had a chance")
    if mode == "complete" then
      full = true
      update(lot(23, 600)); drain()
      assert(#db.auctions[house].items == 1 and db.auctionBids.own[house].row[1][1][4] == 600)
      assert(not db.auctionBids.own[house].row[2] and queries == 0, "delayed partial replaced a full list")
      return
    end
    local function merged()
      local tab = db.auctions[house]
      assert(#tab.items == 3 and tab.items[1].item == 2453, "partial lost an old or new listing")
      local count = 0
      for _, lot in ipairs(db.auctionLots) do
        if lot.house == house then
          count = count + 1
          if lot.item == 2453 then assert(lot.at == saved.at, "old lot refreshed") end
        end
      end
      assert(count == 2, "new lot lost or duplicated")
      local own = db.auctionBids.own[house].row
      assert(#own[1] == 3 and own[2] == 0, "missing partial bid marker or merged bids")
      assert(#db.pendingAuctions.owned == 2 and not db.pendingAuctions.owned[1].left, "partial changed sale history")
    end
    if mode == "close" or mode == "reopen" or mode == "logout" then
      fire(mode == "logout" and "PLAYER_LOGOUT" or "AUCTION_HOUSE_CLOSED"); merged()
      if mode == "logout" then return end
      if mode == "reopen" then
        GetRealZoneText = function() return "Elwynn Forest" end
        C_Map.GetBestMapForUnit = function() return 1429 end
        fire("AUCTION_HOUSE_SHOW")
        full = true
        update(lot(31, 600))
        assert(house == "neutral" and #db.auctions.faction.items == 1, "wrong house")
      end
      drain(); merged(); assert(queries == 0, "closed visit queried again")
      return
    end
    if mode == "hole" then update({}, lot(21, 500)) else update(lot(21, 500)) end
    local before = reads
    drain(); merged()
    assert(queries == 1 and reads == before, "fallback polled or queried twice")
    assert(db.auctionBids.own[house].row[1][3][4] == 500, "latest bid lost")
    if mode == "capture" then io.write(table.concat(lines, "\n"), "\n"); return end
    if mode == "hole" then update(lot(22, 450), {}) else update(lot(22, 450)) end
    drain(); merged()
    assert(queries == 1)
    full = true
    update(active, lot(21, 500), lot(22, 450)); drain()
    assert(db.auctions[house].at == now and not db.auctionBids.own[house].partial, "same rows never confirmed complete")
    update(lot(22, 450)); drain()
    assert(#db.auctions[house].items == 1 and not db.auctionBids.own[house].row[2], "full list failed to retire old rows")
    return
  end
  fire("AUCTION_HOUSE_CLOSED"); drain(); fire("AUCTION_HOUSE_SHOW")
  full = false
  update(); drain()
  local carried = db.auctionBids.own[house].row
  assert(db.auctions[house] == saved and db.auctionLots == lots and carried[1][1][4] == bids.row[1][1][4] and carried[2] == 0,
    "empty partial retired listings, lots or bids")
  assert(queries == 1, "partial cancelled the fallback query")
  local unread = sold(12)
  unread.bidAmount = secret
  update(sold(11), {}, {itemKey = secret}, unread)
  assert(#db.pendingAuctions.owned == 3 and not db.pendingAuctions.owned[3].gross, "sold rows around a cache hole lost")
  update(sold(11), sold(12), sold(12))
  assert(db.pendingAuctions.owned[3].gross == 700, "missing sale amount not filled on a later read")
  update(sold(nil))
  assert(#db.pendingAuctions.owned == 3 and not db.pendingAuctions.owned[1].left, "partial retired or duplicated a sale")
  assert(db.auctions[house] == saved and db.auctionLots == lots, "partial rewrote the house")
  full = true
  update({itemKey = {itemID = 2453}, status = 0, quantity = 1, buyoutAmount = secret})
  assert(db.auctions[house] == saved, "a hidden buyout became a zero-price listing")
  update(sold(11), sold(12), sold(nil))
  assert(#db.pendingAuctions.owned == 3 and #db.auctions[house].items == 0, "full update failed to reconcile")
  return
end

if scenario == "price-source" then
  local api, mode = Auctionator.API.v1, arg[3] == "capture" and "mixed" or arg[3]
  local secret = {}
  function issecretvalue(v) return rawequal(v, secret) end
  local function loaded(name) assert(name == "Auctionator"); return mode == "genuine" end
  if mode == "legacy" then IsAddOnLoaded = loaded else C_AddOns = {IsAddOnLoaded = loaded} end
  if mode == "hidden-price" then ahPrices[2453] = secret end
  if mode ~= "unknown" then
    api.IsAuctionDataExactByItemID = function(caller, id)
      assert(caller == "ForeverLink")
      if mode == "throws" then error("no exactness") end
      if mode == "secret" then return secret end
      return id == 2453
    end
  end
  drain()
  local genuine = mode == "genuine"
  if not genuine then assert(not ForeverLinkDB.last.prices.body:find('"min"'), "attributed before visiting a house") end
  fire("AUCTION_HOUSE_SHOW"); fire("AUCTION_HOUSE_CLOSED"); drain()
  local body = ForeverLinkDB.last.prices.body
  local house = ForeverLinkDB.ahVisits[1].market
  local seen = ForeverLinkCharDB.priceSeen[house]
  assert((body:find('"source":"Auctionator"', 1, true) ~= nil) == genuine, "wrong provider")
  assert(body:find('"id":2452', 1, true) and body:find('"vendor"', 1, true), "item metadata lost")
  local exact = genuine or mode == "mixed" or mode == "legacy"
  assert((body:find('"min":120', 1, true) ~= nil) == exact and (seen[2453] == 120) == exact, "wrong exact price")
  assert((body:find('"min":85', 1, true) ~= nil) == genuine and (seen[2452] == 85) == genuine, "regional price leaked")
  assert(select(2, body:gsub('"ageDays"', "")) == (genuine and 2 or exact and 1 or 0), "orphan price age")
  if arg[3] == "capture" then io.write(table.concat(lines, "\n"), "\n"); return end
  C_AuctionHouse = {
    GetNumOwnedAuctions = function() return 1 end,
    GetOwnedAuctionInfo = function() return {itemKey = {itemID = 2452}, status = 0, quantity = 10, buyoutAmount = 85} end,
  }
  fire("AUCTION_HOUSE_SHOW"); fire("OWNED_AUCTIONS_UPDATED")
  local lot = ForeverLinkCharDB.auctions[house].items[1]
  assert(lot.buyout == (genuine and 850 or 85), "regional price used to infer a listing total")
  return
end

if scenario == "craft-cooldowns" and arg[3] == "discovery" then
  local function measure()
    local f = craftFixture
    f.calls, f.peak = 0, 0
    while #timers > 0 do
      local before = f.calls
      table.remove(timers, 1)()
      f.peak = math.max(f.peak, f.calls - before)
    end
    return f.calls, f.peak
  end
  drain()
  fire("TRADE_SKILL_SHOW")
  local calls, peak = measure()
  assert(table.concat(lines):find("10500", 1, true), "scan never reached the final recipe")
  assert(peak <= 200, "unbounded discovery callback: " .. peak)
  local other = craftFixture.other
  profs[1][2] = profs[1][2] + 1
  fire("SKILL_LINES_CHANGED")
  local again = measure()
  assert(again <= 5, "unchanged membership repeated discovery: " .. again .. " of " .. calls)
  assert(craftFixture.other == other, "unchanged skill roster re-probed known membership")
  io.write("500 recipes: " .. calls .. " reads, peak " .. peak .. " per callback, " .. again .. " on rank change\n")
  return
end
drain()
if vault then
  local function saved() return ForeverLinkDB.last.guildbank end
  local function slots(tab)
    vault.tab, now = tab, now + 1
    fire("GUILDBANKBAGSLOTS_CHANGED")
    drain()
  end
  slots(1)
  assert(not saved() and vault.reads == 0, "read before opening")
  Enum = Enum or {}
  Enum.PlayerInteractionType = {GuildBanker = 88}
  C_GuildBank = {IsGuildBankEnabled = function() return false end}
  fire("PLAYER_INTERACTION_MANAGER_FRAME_SHOW", 88)
  slots(1)
  fire("PLAYER_INTERACTION_MANAGER_FRAME_HIDE", 88)
  assert(not saved() and vault.reads == 0, "disabled guild bank read")
  C_GuildBank.IsGuildBankEnabled = function() return true end
  fire("PLAYER_INTERACTION_MANAGER_FRAME_SHOW", 77)
  slots(1)
  assert(not saved() and vault.reads == 0, "other interaction opened guild bank")
  vault.empty = true
  fire("GUILDBANKFRAME_OPENED"); drain()
  assert(not saved(), "opening an unloaded tab certified it empty")
  vault.empty = false
  slots(1)
  local first = assert(saved(), "missing guild bank capture")
  assert(first.t == now and first.owner == "Hunterx-Dawnbringer")
  if vault.full then
    for tab = 2, 8 do slots(tab) end
    assert(#saved().body < 32 * 1024 and saved().body:find("[1000098,1000,98]", 1, true))
  else
    assert(first.body:find("[2589,99,98]", 1, true) and first.body:find("材料", 1, true))
    vault.loading = true
    slots(1)
    vault.loading = false
    slots(2)
    assert(saved() == first, "denied or loading tab changed the last read")
    vault.tab, vault.loading, now = 3, true, now + 1
    fire("GUILDBANKBAGSLOTS_CHANGED")
    assert(saved() == first, "missing links replaced the last read")
    vault.loading = false
    drain()
    assert(saved().body:find("[2589,101,98]", 1, true) and saved().body:find("[2589,99,98]", 1, true))
    if arg[3] ~= "capture" then
      vault.empty = true
      slots(3)
      assert(not saved().body:find("[2589,101,98]", 1, true), "emptied tab retained items")
      vault.revoked = true
      fire("GUILDBANK_UPDATE_TABS"); drain()
      assert(not saved().body:find("材料", 1, true), "lost permission")
      vault.empty, vault.guild = false, "Second Guild"
      slots(4)
      assert(saved().body:find("Second Guild", 1, true) and not saved().body:find("Tab 3", 1, true))
      local good = saved()
      local info = GetGuildBankItemInfo
      GetGuildBankItemInfo = function() error("unreadable") end
      slots(4)
      assert(saved() == good, "failed API replaced readable stock")
      GetGuildBankItemInfo = nil
      slots(4)
      assert(saved() == good, "missing API cleared readable stock")
      GetGuildBankItemInfo = info
      fire("GUILDBANKFRAME_CLOSED")
      fire("PLAYER_INTERACTION_MANAGER_FRAME_SHOW", 88)
      assert(saved().t == now, "interaction event missed a loaded tab")
      fire("PLAYER_INTERACTION_MANAGER_FRAME_HIDE", 88)
    end
  end
  vault.loading = true
  fire("GUILDBANKBAGSLOTS_CHANGED")
  fire("GUILDBANKFRAME_CLOSED")
  vault.closed = true
  slots(1)
  local output = table.concat(lines, "\n")
  assert(not vault.forbidden and not output:find("PrivateTab") and not output:find("PrivateRank")
    and not output:find("PrivatePlayer") and not output:find(" error 1/"))
  assert(output:find("!FLK2:guildbank", 1, true), "no old-helper copy")
  assert(not ForeverLinkDB.last.recipes or not ForeverLinkDB.last.recipes.body:find("!FLK2:"))
  io.write(output, "\n")
  return
end
if scenario == "bank-deposit" or scenario == "bank-withdraw" or scenario == "bank-resize"
    or scenario == "bank-bag-slot" or scenario == "bank-truncated" or scenario == "bank-immediate" then
  Enum = {BagIndex = {ReagentBag = 5, CharacterBankTab_1 = 6, CharacterBankTab_2 = 7},
    BankType = {Character = 0}}
  local count = (scenario == "bank-deposit" or scenario == "bank-immediate") and 0 or 5
  local capacity, equipped, visible = 16, true, true
  C_Bank = {
    CanViewBank = function() return visible end,
    FetchPurchasedBankTabIDs = function() return {6, 7} end,
    FetchNumPurchasedBankTabs = function() return 2 end,
    ShouldUsePlayerBagsInBank = function() return true end,
    BankBagTypeAndIDToInvSlot = function(kind, index) assert(kind == 0 and index == 2); return 77 end,
  }
  function GetInventoryItemID(unit, slot)
    if unit == "player" and slot == 78 and equipped then return 12345 end
  end
  C_Container = {
    GetContainerNumSlots = function(bag) return bag == 6 and 28 or bag == 7 and capacity or 0 end,
    GetContainerNumFreeSlots = function(bag) return bag == 6 and 28 or capacity - (count > 0 and 1 or 0) end,
    GetContainerItemInfo = function(bag, slot)
      if bag == 7 and slot == 1 and count > 0 then return {itemID = 2589, stackCount = count} end
    end,
  }
  local function bank() return ForeverLinkDB.last.bank end
  local function check(expected)
    local body = expected > 0 and ('"items":[[2589,' .. expected .. ']]') or ('"emptySlots":' .. (28 + capacity))
    assert(bank() and bank().body:find(body, 1, true), scenario .. " expected " .. body .. ", got " .. tostring(bank() and bank().body))
  end
  if scenario == "bank-truncated" then
    C_Bank.FetchPurchasedBankTabIDs = function() return {6} end
    fire("BANKFRAME_OPENED"); drain()
    assert(not bank(), "certified empty despite missing purchased ID")
  else
    fire("BANKFRAME_OPENED"); drain(); check(count)
    local before = bank()
    now = now + 2
    if scenario == "bank-resize" then
      capacity, count = 12, 0
      fire("BANK_TABS_CHANGED"); drain(); check(0)
      fire("BANKFRAME_CLOSED"); now = now + 1
      count = 8
      fire("BANKFRAME_OPENED"); drain(); check(8)
    elseif scenario == "bank-bag-slot" then
      capacity, count = 0, 0
      fire("PLAYERBANKSLOTS_CHANGED"); drain()
      assert(bank() == before, "equipped bag still loading")
      equipped = false
      fire("PLAYERBANKSLOTS_CHANGED"); drain(); check(0)
      Enum.BagIndex.Characterbanktab = -5
      ItemLocation = {CreateFromBagAndSlot = function(_, parent, index)
        assert(parent == -5 and index == 2); return {slot = index}
      end}
      C_Item.DoesItemExist = function(location) assert(location.slot == 2); return equipped end
      capacity, count, equipped = 12, 8, true
      fire("BANK_TABS_CHANGED"); drain(); check(8)
      capacity, count = 0, 0
      fire("BANK_TABS_CHANGED"); drain(); check(8)
      equipped = false
      fire("BANK_TABS_CHANGED"); drain(); check(0)
    else
      count = count == 0 and 5 or 0
      local event = scenario == "bank-immediate" and "BAG_UPDATE"
        or scenario == "bank-deposit" and "BAG_UPDATE_DELAYED" or "PLAYERBANKSLOTS_CHANGED"
      fire(event, 7)
      visible = false
      fire("BANKFRAME_CLOSED"); fire("PLAYER_LOGOUT"); drain()
      check(count)
      assert(bank().t == now and table.concat(lines, "\n"):find(bank().body, 1, true), "save and log must match")
    end
  end
  return
end
if scenario == "bank-readability" then
  Enum = {BagIndex = {ReagentBag = 5, CharacterBankTab_1 = 6, CharacterBankTab_2 = 7, CharacterBankTab_3 = 8},
    BankType = {Character = 0}}
  local visible, loaded, occupied = false, false, true
  C_Bank = {
    CanViewBank = function(kind) assert(kind == 0); return visible end,
    FetchPurchasedBankTabIDs = function(kind) assert(kind == 0); return {6, 7} end,
  }
  local reads = 0
  local function slots(bag)
    reads = reads + 1
    if bag == 5 then return 20 end
    return loaded and (bag == 6 or bag == 7) and 98 or 0
  end
  local function item(bag, slot)
    if bag == 5 and slot == 1 then return {itemID = 8831, stackCount = 7} end
    if occupied and bag == 7 and slot == 3 then return {itemID = 2589, stackCount = 5} end
  end
  C_Container = {GetContainerNumSlots = slots, GetContainerItemInfo = item,
    GetContainerNumFreeSlots = function(bag) return occupied and bag == 7 and 97 or 98 end}
  local saved = {owner = "Hunterx-Dawnbringer", t = now - 50, body = '{"items":[[2589,40]]}'}
  ForeverLinkDB.last.bank = saved
  local function unchanged(reason)
    assert(ForeverLinkDB.last.bank == saved, "replaced SavedVariables bank " .. reason)
    assert(not table.concat(lines, "\n"):find(" bank ", 1, true), "published a bank " .. reason)
  end
  fire("PLAYERBANKSLOTS_CHANGED"); fire("BANK_TABS_CHANGED"); drain()
  unchanged("before first open")
  assert(reads == 0, "queried closed containers")
  visible = true
  fire("BANKFRAME_OPENED"); drain()
  unchanged("before containers loaded")
  loaded = true
  C_Container.GetContainerNumSlots = function(bag) return bag == 6 and 98 or 0 end
  fire("BANK_TABS_CHANGED"); drain()
  unchanged("with a missing purchased tab")
  local purchased = C_Bank.FetchPurchasedBankTabIDs
  C_Bank.FetchPurchasedBankTabIDs = nil
  C_Bank.FetchNumPurchasedBankTabs = function() return 2 end
  fire("BANK_TABS_CHANGED"); drain()
  unchanged("with only one of two tabs loaded")
  C_Bank.FetchPurchasedBankTabIDs = purchased
  C_Container.GetContainerNumSlots = slots
  C_Container.GetContainerItemInfo = nil
  fire("PLAYERBANKSLOTS_CHANGED"); drain()
  unchanged("with no item reader")
  C_Container.GetContainerItemInfo = function() end
  fire("PLAYERBANKSLOTS_CHANGED"); drain()
  unchanged("with an occupied slot still loading")
  C_Container.GetContainerItemInfo = item
  visible = false
  fire("PLAYERBANKSLOTS_CHANGED"); drain()
  unchanged("without bank access")
  fire("BANKFRAME_CLOSED")
  visible, loaded = true, false
  fire("BANKFRAME_OPENED")
  table.remove(timers, 1)() -- first attempt before either tab is ready
  unchanged("during open")
  loaded = true
  drain()
  local full = ForeverLinkDB.last.bank
  assert(full.body:find("[2589,5]", 1, true), "bank did not retry after loading")
  Enum.BagIndex = {CharacterBankTab_1 = 6, CharacterBankTab_3 = 8}
  C_Bank.FetchPurchasedBankTabIDs = function() return {6, 8} end
  C_Container.GetContainerNumSlots = function(bag) return (bag == 6 or bag == 8) and 98 or 0 end
  C_Container.GetContainerItemInfo = function(bag, slot)
    if bag == 8 and slot == 1 then return {itemID = 2589, stackCount = 6} end
  end
  C_Container.GetContainerNumFreeSlots = function(bag) return bag == 8 and 97 or 98 end
  now = now + 1
  fire("BANK_TABS_CHANGED"); drain()
  full = ForeverLinkDB.last.bank
  assert(full.body:find("[2589,6]", 1, true), "stopped at a missing enum entry")
  C_Bank = nil
  C_Container.GetContainerItemInfo = item
  C_Container.GetContainerNumFreeSlots = function(bag) return occupied and bag == 7 and 97 or 98 end
  C_Container.GetContainerNumSlots = function(bag) return bag == 6 and 98 or 0 end
  fire("BANK_TABS_CHANGED"); drain()
  assert(ForeverLinkDB.last.bank == full, "a previously readable tab disappeared")
  C_Container.GetContainerNumSlots = slots
  now = now + 10
  occupied = false
  local free = C_Container.GetContainerNumFreeSlots
  C_Container.GetContainerNumFreeSlots = nil
  fire("BAG_UPDATE_DELAYED"); drain()
  assert(ForeverLinkDB.last.bank == full, "nil item info alone was treated as proof")
  C_Container.GetContainerNumFreeSlots = free
  Enum.BagIndex = nil -- Forever interface fallback must still exclude reagent container 5
  fire("BAG_UPDATE_DELAYED"); drain()
  local empty = ForeverLinkDB.last.bank
  assert(empty.t == now and empty.body == '{"emptySlots":196,"items":[],"slots":[[6,98,0,0,-1],[7,98,0,0,-1]]}', "missing verified empty bank")
  assert(table.concat(lines, "\n"):find(" bank 1/1 " .. now .. " " .. empty.body, 1, true), "log and save disagree")
  occupied, loaded = true, false
  fire("PLAYERBANKSLOTS_CHANGED"); fire("PLAYER_LOGOUT"); loaded = true; drain()
  assert(ForeverLinkDB.last.bank == empty, "deferred bank read at logout")
  io.write(table.concat(lines, "\n"), "\n")
  return
end
if scenario == "craft-sequence" then
  local f, mode = craftFixture, arg[3]
  local function writes() return select(2, table.concat(lines, "\n"):gsub("!FLK2:craftCooldowns", "")) end
  local function cast(id)
    f.used = id
    fire("UNIT_SPELLCAST_SUCCEEDED", "player", "own", id)
  end
  local function open()
    f.open = true
    fire("TRADE_SKILL_SHOW")
  end
  local function close()
    f.open = false
    fire("TRADE_SKILL_CLOSE")
  end
  local function firstSlice()
    table.remove(timers, 1)()
    local before = f.reads
    repeat table.remove(timers, 1)() until f.reads > before
  end
  if mode == "linked" or mode:match("^reload") or mode == "unlearned" or mode == "removed" or mode == "relearn" then
    open(); drain()
    assert(writes() > 0, "no owner observation")
    local before = writes()
    now = now + 30
    if mode:match("^reload") then
      handlers, timers = {}, {}
      local lastSequence = ForeverLinkCharDB.craftSequence
      if mode == "reload-zero" then C_TradeSkillUI.GetRecipeCooldown = nil
      elseif mode == "reload-global" then
        C_TradeSkillUI.GetRecipeCooldown, C_Spell.GetSpellCooldown = nil, nil
        function GetSpellCooldown(id) if id == 17187 then return GetTime(), 120, 1 end end
      elseif mode == "reload-filtered" then
        f.ids, f.names[17187], f.names[17562], f.missing = {17562}, nil, "Transmute: Water to Air", 17187
      else C_TradeSkillUI, C_Spell, IsPlayerSpell = nil, nil, nil end
      chunk("ForeverLink", addon)
      fire("ADDON_LOADED", "ForeverLink")
      fire("PLAYER_ENTERING_WORLD", false, true); drain()
      assert(writes() == before + 1 and table.concat(lines):find("unknown",1,true), "missing reload marker")
      before = writes()
      if mode == "reload-zero" or mode == "reload-global" or mode == "reload-filtered" then
        open(); drain()
        assert(writes() == before, "reload replaced active clock with a generic or unresolved zero")
        if mode ~= "reload-filtered" then
          now = now + 30
          C_TradeSkillUI.GetRecipeCooldown = function() return 169140 end
          fire("SPELL_UPDATE_COOLDOWN"); drain()
          assert(writes() > before, "trade clock recovery was ignored")
          assert(ForeverLinkCharDB.craftSequence > lastSequence, "sequence went backwards on reload")
        end
      elseif mode == "reload-recover" then
        C_TradeSkillUI = {GetBaseProfessionInfo = function() return {professionName = "Alchemy", professionID = 171} end,
          GetAllRecipeIDs = function() return {17187} end, GetRecipeInfo = function(id) return {learned = id == 17187, name = f.names[id]} end}
        C_Spell = {GetSpellCooldown = function(id) if id == 17187 then return {startTime=GetTime(),duration=169200} end end}
        open(); drain()
        assert(writes() > before, "owner window did not recover")
      end
    elseif mode == "removed" or mode == "relearn" then
      close()
      f.none = true
      fire("SKILL_LINES_CHANGED"); drain()
      f.none = false
      profs[1] = {"Tailoring", 1, 75, 197}
      fire("SKILL_LINES_CHANGED"); drain()
      if mode == "relearn" then
        profs[1] = {"Alchemy", 1, 75, 171}
        fire("SKILL_LINES_CHANGED"); drain()
      end
      now = f.epoch + 901
      fire("SPELL_UPDATE_COOLDOWN"); drain()
      now, f.zero = f.epoch + 180000, true
      fire("SPELL_UPDATE_COOLDOWN"); drain()
    else
      if mode == "linked" then C_TradeSkillUI.IsTradeSkillLinked = function() return true end
      else f.unlearned = 17187 end
      fire("SPELLS_CHANGED"); drain()
      if mode == "linked" then assert(writes() == before, "linked window published a snapshot") end
    end
  elseif mode == "tool-no-trade" or mode == "tool-no-skills" then
    open(); drain()
    assert(writes() > 0, "C_Container tool lost without profession API")
  elseif mode == "tool-no-container" then
    assert(writes() == 0, "used global item cooldown")
  elseif mode == "tool-fishing" then
    assert(writes() > 0, "Fishing blocked a carried tool")
  elseif mode == "zero-slots" or mode:match("^sold") then
    local before = writes()
    assert(before > 0)
    now = now + 90
    if mode == "zero-slots" then
      f.unavailable, f.noClock = true, true
      fire("BAG_UPDATE_DELAYED"); drain()
      assert(writes() == before, "zero capacity replaced a complete snapshot")
      f.unavailable = false
      fire("BAG_UPDATE_DELAYED"); drain()
      assert(writes() == before, "missing clock replaced a complete snapshot")
    end
    f.empty = true
    fire("BAG_UPDATE_DELAYED")
    if mode == "zero-slots" then drain() else fire("PLAYER_LOGOUT") end
    if mode == "sold-unreadable" then assert(writes() == before, "unreadable sale published") end
  elseif mode ~= "long-wrap" then
    open()
    if f.transition then
      drain()
      local first = writes()
      local function tailoring()
        f.tailoring, f.ids = true, {18560}
        open(); drain()
      end
      local function reload()
        handlers, timers = {}, {}
        chunk("ForeverLink", addon)
        fire("ADDON_LOADED", "ForeverLink")
        local startup = mode:match("startup%-(.+)")
        if not startup then fire("PLAYER_ENTERING_WORLD", false, true); drain(); return end
        -- Run the early skill callback at +0.5 s, before the normal +3 s sync.
        C_Timer.After = function(delay, fn) timed[#timed+1] = {at = now + delay, run = fn} end
        fire("PLAYER_ENTERING_WORLD", false, true)
        f.startup = startup ~= "healthy" and startup or nil
        if startup == "line" then f.startup, profs[1][4] = nil, nil end
        fire(startup == "spells" and "SPELLS_CHANGED" or "SKILL_LINES_CHANGED")
        if startup == "bags" then fire("BAG_UPDATE_DELAYED") end
        local published = ForeverLinkCharDB.craftPublished[171]
        if startup == "slow" then
          C_Timer.After(4, function() f.startup = "partial"; fire("SKILL_LINES_CHANGED") end)
        end
        C_Timer.After(startup == "slow" and 6 or 1, function()
          assert(ForeverLinkCharDB.craftPublished[171] == published and ForeverLinkCharDB.craftSpells[171][17187],
            "startup erased the last Alchemy sequence or membership")
          f.startup, profs[1][4] = nil, 171
          if startup == "slow" then fire("SKILL_LINES_CHANGED") end
        end)
        while #timed > 0 do
          table.sort(timed, function(a,b) return a.at < b.at end)
          local job = table.remove(timed,1)
          now = job.at
          job.run()
        end
        if startup == "tailor" then
          f.tailoring, f.ids = true, {18560}
          C_Timer.After = function(_, fn) timers[#timers+1] = fn end
          open(); drain()
        end
      end
      if mode == "dedupe" or mode == "cast-close-tailor" or mode == "failed-write" then
        now = f.epoch + 5
        local log = C_Log.LogMessage
        if mode == "failed-write" then
          f.changed = true
          C_Log.LogMessage = function(line) if line:find("!FLK2:craftCooldowns",1,true) then error("unwritable") end log(line) end
        end
        fire("SPELL_UPDATE_COOLDOWN"); drain()
        C_Log.LogMessage = log
        assert(writes() == first, "unexpected successful write")
      end
      if mode == "missed-before-roster" then
        close(); now = f.epoch + 5; reload()
        now = f.epoch + 11; f.cast = GetTime()
        open(); cast(17187); close(); drain()
      elseif mode == "dedupe" or mode == "failed-write" then
        close(); tailoring()
      else
        now = f.epoch + (mode == "cast-close-tailor" and 60 or 11)
        f.cast, f.pending = GetTime(), mode:match("^cast%-close")
        if mode == "cast-close-write" then
          local log = C_Log.LogMessage
          C_Log.LogMessage = function(line)
            if line:find("!FLK2:craftCooldowns",1,true) then C_Log.LogMessage = log; error("first write failed") end
            log(line)
          end
        end
        f.delayed = mode:match("^tool%-missed%-delay")
        cast(17187)
        if f.delayed then
          now = now + 1; drain()
          now, f.toolStart = now + 1, 101
          fire("BAG_UPDATE_COOLDOWN"); drain()
          if mode == "tool-missed-delay-recover" then
            now, f.delayed = now + 1, nil
            fire("SPELL_UPDATE_COOLDOWN"); drain()
          end
        elseif f.pending then
          assert(writes() == first + 1, "cast was not invalidated synchronously")
          close() -- deliberately close between the confirmed cast and the deferred read
          if mode == "cast-close-logout" then fire("PLAYER_LOGOUT")
          elseif mode == "cast-close-reload" then reload()
          else drain() end
          if mode == "cast-close-tailor" then now = now + 5; tailoring() end
          if mode == "cast-close-reopen" then now = now + 10; f.pending = nil; open(); drain() end
        else
          drain(); close()
          now = f.epoch + 20
          if mode == "tool-missed-unreadable" then f.noClock = true end
          reload()
          if mode == "missed-tailor" then tailoring() end
          if mode == "missed-reopen" then open(); drain() end
          if mode == "tool-missed-potion" then
            f.ids[3], f.names[3171], f.potionReads = 3171, "Mana Potion", 0
            open(); drain()
            fire("TRADE_SKILL_LIST_UPDATE"); drain()
            assert(f.potionReads == 1, "unchanged window retried the failed recipe")
            for i = 1, 5 do
              close(); now = f.epoch + 24 + i * 1000; open(); drain()
            end
            assert(f.potionReads == 6, "failed recipe did not retry on reopen")
          end
        end
      end
    elseif mode:match("^install") then
      drain(); close()
      handlers, timers = {}, {}
      if mode == "install-reset" then ForeverLinkCharDB = nil
      elseif mode == "install-overflow" then ForeverLinkCharDB.craftSequence = 2^53 - 1
      elseif mode == "install-invalid" then ForeverLinkCharDB.craftSequence = "invalid" end
      now = now + 5; f.cast = GetTime()
      chunk("ForeverLink", addon)
      fire("ADDON_LOADED", "ForeverLink")
      fire("PLAYER_ENTERING_WORLD", false, true); drain()
      open(); drain()
    elseif mode == "tool-refresh" or mode == "tool-unreadable" or mode == "independent" or mode == "unreadable-cast" then
      drain()
      now = now + 11; f.cast = GetTime()
      f.noClock = mode == "tool-unreadable"
      cast(mode == "independent" and 11479 or 17187); drain()
      if mode == "tool-refresh" then
        now, f.toolStart = now + 1, 101
        C_TradeSkillUI.IsTradeSkillLinked = function() return true end
        fire("TRADE_SKILL_SHOW"); fire("BAG_UPDATE_COOLDOWN"); drain()
      end
    elseif mode == "invalid-trade" then
      drain()
      assert(writes() == 0, "invalid trade clock manufactured a generic zero")
    elseif mode == "legacy-list" then
      function GetTradeSkillRecipeLink(i) return "enchant:" .. (i == 1 and 17187 or 17562) end
      function GetTradeSkillNumReagents(i) return i == 1 and 1 or 0 end
      function GetTradeSkillReagentInfo() return "Thorium Bar", nil, 1 end
      function GetTradeSkillReagentItemLink() return "item:12359" end
      drain()
      assert(not f.legacyCooldown and writes() == 0, "legacy clock used")
    elseif mode == "legacy-first-filtered" or mode == "legacy-identity" then
      now = f.epoch + 60
      f.cast, f.filtered = GetTime(), mode == "legacy-first-filtered"
      drain()
      assert(writes() == 0, "used a legacy roster for cooldowns")
      f.filtered, now = false, now + 1
      function GetTradeSkillRecipeLink(i) return "enchant:" .. (i == 1 and 17187 or 17562) end
      fire("TRADE_SKILL_UPDATE"); drain()
      assert(writes() == 0 and not f.legacyCooldown, "legacy links created a timer")
      close()
      C_TradeSkillUI = f.ui
      open(); drain()
      assert(writes() == 1, "obsolete localized keys blocked modern discovery")
    elseif mode == "modernPair" or mode == "modern-off-zero" then
      f.cast = 100; drain(); close()
      now, f.tailoring, f.ids = now + 60, true, {18560}
      open(); drain()
    elseif mode == "cast-unreadable" or mode == "roster-recover" or mode == "linked-close" then
      drain()
      local before = writes()
      assert(before > 0)
      now = now + 60
      f.cast = GetTime()
      if mode == "cast-unreadable" then
        cast(17187); drain(); fire("PLAYER_LOGOUT")
        assert(writes() > before, "readable shared positive suppressed by missing sibling")
      else
        if mode == "linked-close" then
          C_TradeSkillUI.IsTradeSkillLinked = function() return true end
          fire("TRADE_SKILL_SHOW"); drain(); close()
          C_TradeSkillUI.IsTradeSkillLinked = nil
          fire("SPELL_UPDATE_COOLDOWN"); drain()
          assert(writes() == before, "closed window refreshed a shared timer")
          open()
        else
          local ids = f.ids
          f.ids = nil; fire("TRADE_SKILL_LIST_UPDATE"); drain(); f.ids = ids
          fire("TRADE_SKILL_LIST_UPDATE"); drain()
        end
        now = f.epoch + 1000
        fire("SPELL_UPDATE_COOLDOWN"); drain()
        assert(writes() > before, "transient failure blocked recovery")
      end
    elseif mode == "partial" or mode == "empty" then
      f.cast = 100; drain()
      local before = writes()
      assert(before > 0)
      now = now + 1000
      f.ids = mode == "partial" and {17562} or {}
      fire("TRADE_SKILL_LIST_UPDATE")
      drain()
      assert(writes() == before, "incomplete roster replaced prior snapshot")
    elseif mode == "last-profession" then
      drain(); close()
      f.none, now = true, now + 1
      fire("SKILL_LINES_CHANGED"); drain()
      f.none, now, profs[1][2] = false, f.epoch + 901, 1
      fire("SKILL_LINES_CHANGED"); fire("SPELL_UPDATE_COOLDOWN"); drain()
    elseif mode == "second-profession" or mode == "fishing" or mode == "herbalism" or mode == "skinning" then
      drain()
      now, f.cast = now + 60, GetTime() + 60
      cast(17187); drain()
      assert(writes() >= 2, "other profession blocked Alchemy")
    elseif mode == "rollback" then
      drain()
      function time() return f.epoch - 300 end
      now = now + 4
      f.cast = GetTime()
      cast(17187); drain()
      assert(writes() == 2, "rollback lost the cast")
    elseif mode == "clock-conflict" then drain()
    elseif mode:match("^logout%-%d") or mode:match("^logout%-pending") then
      drain()
      local before, reads = writes(), f.reads
      now = now + 60; f.cast = GetTime()
      cast(f.ids[1])
      if mode:match("pending") then fire(mode:match("skill") and "SKILL_LINES_CHANGED" or "SPELLS_CHANGED") end
      fire("PLAYER_LOGOUT")
      assert(writes() == before + 1 and f.reads - reads <= 120, "cast not resolved within logout budget")
    elseif mode:match("^alternate") then
      drain()
      local before = writes()
      for _, elapsed in ipairs({60, 120}) do
        now = f.epoch + elapsed
        fire("SPELL_UPDATE_COOLDOWN"); drain()
      end
      assert(writes() == before, "partial sibling reads published")
    elseif mode:match("^group") then
      drain()
      if mode ~= "group-slices" then
        now = f.epoch + 60
        f.cast = GetTime()
        cast(17187)
        drain()
        now = f.epoch + 900
        fire("SPELL_UPDATE_COOLDOWN"); drain()
      end
    elseif mode == "missing-skills" then
      drain()
      local before = writes()
      GetProfessions = function() error("not readable") end
      now = now + 1000
      fire("SKILL_LINES_CHANGED"); fire("BAG_UPDATE_DELAYED"); drain()
      assert(writes() == before, "unreadable skills published")
      return
    elseif mode == "unreadable-roster" then
      drain()
      local before = writes()
      C_TradeSkillUI.GetAllRecipeIDs = function() return nil end
      now = now + 1000
      fire("TRADE_SKILL_UPDATE"); fire("BAG_UPDATE_DELAYED"); drain()
      assert(writes() == before, "unreadable profession roster published")
    elseif mode == "updates" then
      drain()
      local before = f.clocks
      for _ = 1, 10 do fire("TRADE_SKILL_LIST_UPDATE"); drain() end
      assert(f.clocks == before, "unchanged roster repeated " .. (f.clocks - before) .. " probes")
      f.ids[501], f.names[800501] = 800501, "Study 501"
      fire("TRADE_SKILL_LIST_UPDATE"); drain()
      assert(f.clocks > before and f.clocks - before <= 4, "new recipe was not targeted")
    elseif mode:match("^closed") or mode == "interrupted" then
      local before = writes()
      if mode == "interrupted" then firstSlice() else table.remove(timers, 1)() end
      if mode == "closed-zero" then now = now + 901 end
      close(); drain()
      assert(writes() == before, "incomplete scan published")
      open(); drain()
    elseif mode == "ordinary-cast" then
      drain()
      fire("UNIT_SPELLCAST_SUCCEEDED", "player", "own", 800500)
      fire("PLAYER_LOGOUT")
    elseif mode == "unlearned-window" or mode:match("^drop") then
      drain()
      if mode == "unlearned-window" then cast(800500); drain() end
      f.unlearned = mode:match("^drop") and 800001 or 800500
      now = now + 90
      fire("TRADE_SKILL_UPDATE")
      if mode == "drop" then table.remove(timers, 1)(); fire("PLAYER_LOGOUT")
      elseif mode == "drop-pending" then
        local before = writes()
        fire("PLAYER_LOGOUT")
        assert(writes() == before, "unverified pending roster published")
      else drain() end
    else
      if mode == "logout-slice" or mode == "logout-cast-slice" then firstSlice() end
      if mode == "logout-after-close" then table.remove(timers, 1)(); close() end
      local before, written = f.reads, writes()
      if mode == "logout-foreign" then C_TradeSkillUI.IsTradeSkillLinked = function() return true end end
      if mode == "logout-unlearned" then f.unlearned = 800500 end
      if mode ~= "logout-slice" then cast(800500) end
      if mode == "logout-close-first" then close() end
      fire("PLAYER_LOGOUT")
      local reads = f.reads - before
      assert(reads <= 12, "logout performed " .. reads .. " synchronous reads")
      io.write(mode .. " reads: " .. reads .. "\n")
      assert(writes() == written, "unverified or interrupted read published")
    end
  end
  assert(not table.concat(lines, "\n"):find("collector_failed", 1, true), "collector failed")
  io.write(table.concat(lines, "\n"), "\n")
  return
end
if scenario == "craft-scale" then
  fire("TRADE_SKILL_SHOW"); drain()
  local seq
  for _, line in ipairs(lines) do
    local n = line:match("^FLK1 %S+ (%d+) recipes ")
    if line:find("!FLK2:craftCooldowns", 1, true) then seq = n end
    if seq and seq == n then io.write(line, "\n") end
  end
  return
end
if scenario == "craft-cooldowns" then
  local f = craftFixture
  local function latest()
    local body, count = "", 0
    for _, line in ipairs(lines) do
      if line:find("!FLK2:craftCooldowns", 1, true) then body, count = line, count + 1
      elseif line:find(" recipes ", 1, true) and not line:find(" recipes 1/", 1, true) then body = body .. line end
    end
    return body, count
  end
  local mode = arg[3]
  assert(not latest():find("Mooncloth", 1, true), "saved hints counted as discovery")
  f.tailoring = true; fire("TRADE_SKILL_SHOW"); drain()
  assert(latest():find("Mooncloth", 1, true) and not latest():find("Arcanite", 1, true), "Tailoring requires its own observation")
  f.tailoring = false; fire("TRADE_SKILL_SHOW"); drain()
  local observed = latest()
  if mode == "unit-fallback" then
    for _, frame in ipairs(createdFrames) do
      if frame.events.UNIT_SPELLCAST_SUCCEEDED == true then return end
    end
    error("missing generic fallback when RegisterUnitEvent returned false")
  elseif mode == "unit-event" then
    for _, frame in ipairs(createdFrames) do
      if frame.events.UNIT_SPELLCAST_SUCCEEDED == "player" then return end
    end
    error("unfiltered cast registration")
  elseif mode == "sinks" then
    assert(not f.whisper and observed:find("!FLK2:craftCooldowns", 1, true), "a record was sent as chat")
    return
  elseif mode == "legionite" then
    assert(observed:find("1317279", 1, true), "learned Legionite missing after discovery")
    return
  end
  if mode ~= "capture" and mode ~= "evidence" then
    assert(observed:find("345599", 1, true), "missing learned Mooncloth duration")
    assert(observed:find("172795", 1, true), "missing learned transmute")
    assert(observed:find("259190", 1, true) and observed:find("17716", 1, true), "missing owned tools")
  end
  if mode == "capture" or mode == "evidence" then io.write(table.concat(lines, "\n"), "\n"); return end
  if mode == "logout-unavailable" or mode == "logout-combat" then
    local original = select(2, latest())
    now = now + 1000
    local reads = f.calls[17187]
    if mode == "logout-combat" then
      function InCombatLockdown() return true end
    else
      C_Spell.GetSpellCooldown = nil
    end
    fire("UNIT_SPELLCAST_SUCCEEDED", "player", "own", 17187)
    fire("PLAYER_LOGOUT")
    if mode == "logout-combat" then assert(f.calls[17187] == reads, "read cooldown during combat") end
    if mode == "logout-combat" then assert(select(2, latest()) == original) end
    if mode == "logout-unavailable" then
      assert(not latest():find("17187", 1, true) and not latest():find("17562", 1, true),
        "unreadable cast retained an old estimate or a sibling zero")
      assert(latest():find("990111", 1, true), "independent clock disappeared at logout")
    end
    return
  elseif mode == "logout" or mode == "cast-after-window" then
    if mode == "cast-after-window" then
      local trade = C_TradeSkillUI.GetRecipeCooldown
      C_TradeSkillUI.GetRecipeCooldown = function(id) if id == 990114 and not f.firstUse then return 0 end return trade(id) end
      fire("TRADE_SKILL_UPDATE"); table.remove(timers, 1)()
    end
    f.firstUse = true
    fire("UNIT_SPELLCAST_SUCCEEDED", "player", "own", 990114)
    fire("PLAYER_LOGOUT")
    assert(latest():find("4500", 1, true), "pending craft lost at logout")
    local _, writes = latest()
    drain()
    assert(select(2, latest()) == writes, "delayed callback wrote twice")
    return
  elseif mode == "early-bags" or mode == "early-skills" or mode == "clock-wrap" or mode == "invalid-clock" or mode == "missing-bags" then
    local original = select(2, latest())
    local alchemy, tailoring = ForeverLinkCharDB.craftPublished[171], ForeverLinkCharDB.craftPublished[197]
    now = now + 7200
    function GetTime() return 10.6 end
    handlers, timers = {}, {}
    C_TradeSkillUI, C_Spell, GetSpellCooldown, GetItemCooldown, C_Container.GetItemCooldown = nil, nil, nil, nil, nil
    if mode == "missing-bags" then
      C_Container.GetContainerNumSlots, GetContainerNumSlots = nil, nil
    end
    if mode == "clock-wrap" or mode == "invalid-clock" then
      f.bags = {15846}
      ForeverLinkCharDB.recipes.Alchemy = nil
      local delta = mode == "clock-wrap" and 4294967.296 - 7190 or 600
      C_Spell = {GetSpellCooldown = function(id) if id == 18560 then return {startTime=delta-1,duration=345600} end end}
      C_Container.GetItemCooldown = function(id) if id == 15846 then return delta - 10, 259200, 1 end end
    end
    chunk("ForeverLink", addon)
    fire("ADDON_LOADED", "ForeverLink")
    if mode == "early-bags" or mode == "early-skills" then
      fire(mode == "early-bags" and "BAG_UPDATE_DELAYED" or "SKILL_LINES_CHANGED"); drain()
      assert(select(2, latest()) == original + (mode == "early-skills" and 1 or 0), "unexpected startup publication")
    end
    fire("PLAYER_ENTERING_WORLD", false, true); drain()
    if mode ~= "clock-wrap" then
      -- Before any confirmed change, only the two saved sequences can be sent.
      local body, count = latest()
      assert(count == original + 1 and body:find('\\"rows\\":[]', 1, true) and not body:find("@tools", 1, true))
      assert(body:find('Alchemy\\":[' .. alchemy .. ',171,\\"unknown\\"]', 1, true))
      assert(body:find('Tailoring\\":[' .. tailoring .. ',197,\\"unknown\\"]', 1, true))
    end
    if mode == "clock-wrap" or mode == "invalid-clock" then
      function GetProfessions() return 2 end
      fire("SKILL_LINES_CHANGED"); drain()
      C_TradeSkillUI = {GetBaseProfessionInfo=function() return {professionName="Tailoring",professionID=197} end,
        GetAllRecipeIDs=function() return {18560} end, GetRecipeInfo=function() return {name="Mooncloth", learned=true} end}
      fire("TRADE_SKILL_SHOW"); drain()
    end
    local body, count = latest()
    if mode == "clock-wrap" then
      assert(count > original and body:find("338399", 1, true) and body:find("251990", 1, true), "bad wrapped expiry")
    elseif mode == "invalid-clock" then
      -- The Tailoring-only roster clears Alchemy but cannot validate either clock.
      assert(count == original + 2 and body:find('\\"rows\\":[]', 1, true) and not body:find("@tools", 1, true))
      assert(body:find('Alchemy\\":[' .. ForeverLinkCharDB.craftSequence .. ',171]', 1, true))
      assert(body:find('Tailoring\\":[' .. tailoring .. ',197,\\"unknown\\"]', 1, true))
    end
    return
  end
  local opened, writes = latest()
  assert(opened:find("172795", 1, true) and opened:find("12346", 1, true), "spell or trade skill expiry")
  assert(not f.unrelated and not f.calls[9999] and not opened:find("Mana Potion", 1, true), "unlearned recipe, unrelated item or GCD")
  assert(not ForeverLinkDB.last.recipes.body:find("!FLK", 1, true))
  local reads = f.calls[17187]
  for _ = 1, 20 do fire("SPELL_UPDATE_COOLDOWN"); fire("BAG_UPDATE_COOLDOWN") end
  assert(f.calls[17187] == reads, "cooldown read in event handler")
  drain()
  assert(f.calls[17187] == reads + 1 and select(2, latest()) == writes, "burst not coalesced or duplicate written")
  now, f.arcDuration, f.refining = now + 15, 172900, 3333
  fire("SPELL_UPDATE_COOLDOWN"); drain()
  assert(latest():find("172880", 1, true), "spell update did not refresh timer")
  assert(latest():find("3333", 1, true), "trade timer did not refresh on spell update")
  local trade, before = C_TradeSkillUI.GetRecipeCooldown, select(2, latest())
  local seen = latest():match('Alchemy\\":%[(%d+),171%]')
  assert(seen)
  C_TradeSkillUI.GetRecipeCooldown = function() error("window closed") end
  f.saltDuration = 259250
  fire("BAG_UPDATE_COOLDOWN"); drain()
  assert(select(2, latest()) > before and latest():match('Alchemy\\":%[(%d+),171%]') == seen
    and latest():find("259225",1,true), "tool refresh changed unreadable Alchemy")
  C_TradeSkillUI.GetRecipeCooldown = trade
  fire("BAG_UPDATE_COOLDOWN"); drain()
  assert(latest():find("259225", 1, true), "bag cooldown update missing")
  assert(latest():find("3333", 1, true), "generic spell zero erased trade observation")
  f.firstUse = true
  fire("UNIT_SPELLCAST_SUCCEEDED", "party1", "other", 990114); drain()
  assert(not latest():find("Fixture Research", 1, true), "another player's cast activated a timer")
  fire("UNIT_SPELLCAST_SUCCEEDED", "player", "own", 990114)
  fire("SPELL_UPDATE_COOLDOWN"); drain()
  assert(latest():find("4485", 1, true), "first use of a recipe without a base cooldown missed")
  f.bags = {2453}
  fire("BAG_UPDATE_DELAYED"); drain()
  assert(not latest():find("15846", 1, true) and not latest():find("17716", 1, true), "removed tools lingered")
  C_TradeSkillUI.IsTradeSkillLinked = function() return true end
  C_TradeSkillUI.GetAllRecipeIDs = function() f.unrelated = true; return {} end
  fire("TRADE_SKILL_UPDATE"); drain()
  assert(not f.unrelated, "inspected a linked profession")
  assert(ForeverLinkCharDB.craftCooldowns == nil, "addon persisted timer state")
  assert(not table.concat(lines, "\n"):find(" error 1/", 1, true), "optional API failure escaped")
  return
end
if scenario == "gear-advice" then
  local function writes()
    local _, count = table.concat(lines, "\n"):gsub("!FLK2:gearAdvice", "")
    return count
  end
  assert(writes() == 0)
  DF_NS = syntheticGear()
  fire("ADDON_LOADED", "DungeonsForeverGear")
  while #timers > 0 do
    local before = sourceReads
    table.remove(timers, 1)()
    assert(sourceReads - before <= 5, "read more than one slot in a callback")
  end
  assert(writes() == 1 and sourceReads == 75, "missing bounded load-on-demand gear advice")
  fire("PLAYER_TALENT_UPDATE"); drain()
  assert(writes() == 1, "duplicate gear advice")
  InCombatLockdown = function() return true end
  classNodes[11].ranksPurchased = 0
  fire("TRAIT_CONFIG_UPDATED", 88); drain()
  assert(writes() == 1)
  InCombatLockdown = function() return false end
  fire("PLAYER_REGEN_ENABLED"); drain()
  assert(writes() == 2, "did not refresh on spec change")
  assert(not table.concat(lines):find("99900[12]"), "foreign recommendations")
  -- Next session: DungeonsForever core is loaded but its gear module isn't yet.
  local loaded = DF_NS
  DF_NS = {}
  classNodes[11].ranksPurchased = 1
  fire("TRAIT_CONFIG_UPDATED", 88); drain()
  assert(writes() == 2, "cleared saved gear advice before DungeonsForeverGear loaded")
  DF_NS = loaded
  if arg[3] == "clear" then
    DF_NS.BisRank = setmetatable({}, {__index = function() error("not ready") end})
    fire("PLAYER_TALENT_UPDATE"); drain()
    assert(writes() == 3, "stale gear advice")
  end
  io.write(table.concat(lines, "\n"), "\n")
  return
end
if scenario == "heavy" then
  fire("BANKFRAME_OPENED"); drain(); fire("BANKFRAME_CLOSED")
  fire("TRADE_SKILL_SHOW"); drain()
  for i = 1, 12 do
    lines[#lines + 1] = "BATCH"
    now = now + 600
    if i <= 10 then bagChanges = i; fire("BAG_UPDATE_DELAYED")
    else fire("AUCTION_HOUSE_SHOW"); drain(); fire("AUCTION_HOUSE_CLOSED") end
    drain()
  end
  io.write(table.concat(lines, "\n"), "\n")
  return
end
if scenario == "journalator" then
  -- Synthetic Journalator 173: the newest store is an open table, older ones are text that only DeArchive can read.
  local DAY, secret = 86400, {}
  local me, unpacked = { character = "Hunterx Dawnbringer", realm = "PvP" }, {}
  local function own(day, row) row.source, row.time = row.source or me, now - day * DAY; return row end
  function InCombatLockdown() return combat end
  local images = {
    oldest = { Version = 15, Questing = { own(60, { rewardMoney = 7777 }) } },
    old = { Version = 15, Questing = { own(12, { rewardMoney = 1500 }), own(40, { rewardMoney = 99999 }) },
      Invoices = { own(12, { invoiceType = "seller", value = 1000, deposit = 60, consignment = 50, playerName = "PrivateBuyer", itemName = "PrivateItem" }) } },
    recent = { Version = 15, VendorRepairs = { own(5, { money = 40 }) }, Taxis = { own(5, { money = 30 }) } },
  }
  JOURNALATOR_ARCHIVE = { stores = { SometimesLocked = {} } }
  JOURNALATOR_ARCHIVE_TIMES = { now - 70 * DAY, now - 45 * DAY, now - 8 * DAY, now - 2 * DAY }
  for i, name in ipairs({ "oldest", "old", "recent", "open" }) do
    JOURNALATOR_ARCHIVE.stores.SometimesLocked["Logs-" .. JOURNALATOR_ARCHIVE_TIMES[i]] = { data = name }
  end
  local logs = { Version = 15, Trades = { own(1, { moneyIn = 80, moneyOut = 15, player = "PrivatePlayer" }) },
    Posting = { own(1, { deposit = 10 }) }, Failures = { own(1, {}) },
    BasicMailSent = { own(1, { money = 200, sendCost = 30 }) }, BasicMailReceived = { own(1, { money = 0, cod = 300, sender = "PrivateSender" }) },
    TrainingCosts = { own(0, { money = 5 }) }, WoWTokens = { own(0, { value = 5 }) },
    Vendoring = { own(0, { vendorType = "sell", unitPrice = 25, count = 4 }), own(0, { vendorType = "purchase", unitPrice = 10, count = 2 }) },
    LootContainers = { own(0, { money = 12, items = {} }), own(0, { items = {} }),
      -- A namesake, the first name alone, another character, an unknown realm and a future row.
      own(0, { money = 1000000, source = { character = "Hunterx Otherrealm", realm = "PvP" } }),
      own(0, { money = 1000000, source = { character = "Hunterx", realm = "PvP" } }),
      own(0, { money = 1000000, source = { character = "Elm Dawnbringer", realm = "PvP" } }),
      own(0, { money = 1000000, source = { character = "Hunterx Dawnbringer", realm = "Elsewhere" } }),
      own(-1, { money = 1000000 }),
      own(0, { money = 3, source = { character = "Hunterx", realm = "Dawnbringer" } }) } }
  Journalator = { State = { Logs = logs, Archive = { DeArchive = function(_, text)
    assert(not combat, "unpacked a store in combat")
    unpacked[#unpacked + 1] = text
    return assert(images[text])
  end } }, Constants = { STORE_PREFIX = "Logs-" } }
  local addToLogs = function() end
  Journalator.AddToLogs = addToLogs
  local ticks = {}
  C_Timer.NewTicker = function(delay, fn) if delay == 300 then ticks[#ticks + 1] = fn end end
  local function sent()
    local records, parts = {}, {}
    for _, line in ipairs(lines) do
      local seq, part, total, chunk = line:match("^FLK1 %S+ (%d+) recipes (%d+)/(%d+) %d+ (.*)$")
      if seq then
        parts[seq] = (parts[seq] or "") .. chunk
        if part == total and parts[seq]:find("!FLK2:ledgerDays_", 1, true) then records[#records + 1] = parts[seq]:gsub('\\"', '"') end
      end
    end
    return records
  end
  local function login()
    for i = #handlers, 1, -1 do handlers[i] = nil end
    timers, lines, unpacked, ticks = {}, {}, {}, {}
    assert(loadfile(path))("ForeverLink", {})
    fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", true, false); drain()
  end
  local function tick() lines = {}; for _, fn in ipairs(ticks) do fn() end; drain() end
  local today = math.floor(now / DAY)
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  login()
  local records = sent()
  assert(#records == 1 and #ticks == 1, "one record at login, then a timer")
  local body = records[1]
  -- Kinds in order: Failures, Invoices, LootContainers, Posting, Questing, Taxis, Trades, TrainingCosts, VendorRepairs, Vendoring and mail.
  assert(body:find('"kinds":"BasicMailReceived,BasicMailSent,Failures,Invoices,LootContainers,Posting,Questing,Taxis,Trades,TrainingCosts,VendorRepairs,Vendoring"', 1, true), body)
  assert(body:find('"first":' .. (today - 12), 1, true) and body:find('"from":' .. (today - 29) * DAY, 1, true) and body:find('"recorded":true', 1, true), body)
  assert(body:find('"days":",,,1010,,,1500;;;;;;;,,,,,,,-30,,,-40;;;;-300,-230,0,,,-10,,,65;,,,,15,,,,,-5,,80"', 1, true), body)
  assert(not body:find("Private", 1, true) and #body < 800)
  -- The store that ended before the window is never opened, and the client's own table was not touched.
  assert(table.concat(unpacked, ",") == "recent,old" and Journalator.AddToLogs == addToLogs)
  if arg[3] == "capture" then io.write(table.concat(lines, "\n"), "\n"); return end
  if arg[3] == "unread" then
    -- One amount that cannot be read, and one row without its amount. Neither is 0 copper.
    logs.Vendoring[3], logs.TrainingCosts[2] = own(0, { vendorType = "sell", unitPrice = 0 / 0, count = 7 }), own(0, {})
    tick(); io.write(table.concat(lines, "\n"), "\n")
    body = assert(sent()[1], "unread rows were counted as 0")
    assert(body:find('"unread":2', 1, true) and body:find(',80"', 1, true), body)
    return
  end
  tick(); assert(#sent() == 0, "sent unchanged totals again")
  logs.Vendoring[#logs.Vendoring + 1] = own(0, { vendorType = "sell", unitPrice = 1, count = 7 })
  tick(); assert(#sent() == 1 and sent()[1]:find(',87"', 1, true))
  -- A new login unpacks nothing twice and gives the same totals.
  login(); assert(#unpacked == 0 and #sent() == 1 and sent()[1]:find(',87"', 1, true))
  -- Journalator starts a new store after 1,500 rows. The closed one is read once more, whole, and replaces its own totals.
  images.open = { Vendoring = logs.Vendoring, LootContainers = logs.LootContainers, Trades = logs.Trades }
  JOURNALATOR_ARCHIVE_TIMES[5] = now
  Journalator.State.Logs = { Taxis = { own(0, { money = 9 }) } }
  combat = true
  tick(); assert(#unpacked == 0 and sent()[1]:find('"from":' .. now, 1, true) and sent()[1]:find('"days":"-9"', 1, true))
  combat = false
  tick(); assert(table.concat(unpacked, ",") == "open")
  assert(sent()[1]:find(";,15,,-9,,,87\"", 1, true) and sent()[1]:find('"from":' .. (today - 29) * DAY, 1, true), sent()[1])
  -- Rows logged in the last minutes leave at logout.
  Journalator.State.Logs.Taxis[2] = own(0, { money = 1 })
  lines = {}; fire("PLAYER_LOGOUT"); assert(#sent() == 1 and sent()[1]:find(",-10,", 1, true))
  -- A folder copied from another character starts over.
  ForeverLinkCharDB.journalator.owner = "Elm-Dawnbringer"
  login(); assert(#unpacked == 3)
  -- A store that cannot be unpacked ends the covered time there. It is not zero.
  ForeverLinkCharDB, images.recent = {}, nil
  login(); assert(sent()[1]:find('"from":' .. JOURNALATOR_ARCHIVE_TIMES[4], 1, true), sent()[1])
  -- Loaded with nothing for this character, then with only rows that are older than the window.
  ForeverLinkCharDB, JOURNALATOR_ARCHIVE_TIMES = {}, { now - 3 * DAY }
  Journalator.State.Logs = { Taxis = { own(0, { money = 9, source = { character = "Elm Dawnbringer", realm = "PvP" } }) } }
  login(); assert(#sent() == 1 and sent()[1]:find('{"from":' .. (now - 3 * DAY) .. ',"recorded":false}', 1, true), sent()[1])
  Journalator.State.Logs = { Taxis = { own(31, { money = 9 }) } }
  tick(); assert(sent()[1]:find('"recorded":true}', 1, true), sent()[1])
  -- A year of long numbers stays under the limit by dropping the oldest days.
  local full = {}
  for _, kind in ipairs({ "Questing", "Taxis", "Training", "TrainingCosts", "Repairing", "VendorRepairs", "Trades", "BasicMailSent", "BasicMailReceived", "Posting", "Looting", "LootContainers" }) do
    full[kind] = {}
    for day = 0, 60 do full[kind][day + 1] = own(day, { money = 123456789012, moneyIn = 123456789012, rewardMoney = 123456789012, deposit = 123456789012 }) end
  end
  Journalator.State.Logs, JOURNALATOR_ARCHIVE_TIMES = full, { now - 60 * DAY }
  tick(); assert(#sent()[1] < 4096 and sent()[1]:find('"from":', 1, true) and not sent()[1]:find('"name":"false"', 1, true), #sent()[1])
  -- Unreadable is its own state.
  Journalator.State.Logs = nil
  tick(); assert(#sent() == 1 and sent()[1]:find('"name":"false"', 1, true))
  tick(); assert(#sent() == 0)
  -- Without Journalator nothing is sent.
  Journalator = nil
  login(); assert(#sent() == 0)
  return
end
if scenario == "guide-step" then
  -- Synthetic guide text with RestedXP's own markup. The rest of the guide and other players' steps never leave.
  local combat, ticks = false, {}
  function InCombatLockdown() return combat end
  C_Timer.NewTicker = function(delay, fn) if delay == 15 then ticks[#ticks + 1] = fn end end
  local function sent()
    local records, parts = {}, {}
    for _, line in ipairs(lines) do
      local seq, part, total, chunk = line:match("^FLK1 %S+ (%d+) recipes (%d+)/(%d+) %d+ (.*)$")
      if seq then
        parts[seq] = (parts[seq] or "") .. chunk
        if part == total and parts[seq]:find("!FLK2:guideStep_", 1, true) then records[#records + 1] = parts[seq]:gsub('\\"', '"') end
      end
    end
    return records
  end
  local function login()
    for i = #handlers, 1, -1 do handlers[i] = nil end
    timers, lines, ticks = {}, {}, {}
    assert(loadfile(path))("ForeverLink", {})
    fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", true, false); drain()
  end
  local function tick() lines = {}; for _, fn in ipairs(ticks) do fn() end; drain(); return sent() end
  local function has(body, text) assert(body:find(text, 1, true), text .. " missing in " .. body) end
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  -- Without RestedXP nothing is sent.
  login(); assert(#sent() == 0 and #ticks == 1)
  local talk = { index = 12, elements = {
    { text = "|Tinterface/worldmap/chatbubble_64grey.blp:20|tTalk to |cRXP_FRIENDLY_Fixture Keeper::4242|r", textOnly = true, completed = true, skip = true },
    { text = "Bring |T132608:0|t[|cRXP_LOOT_Oak Bracers|r] to npc:Fixture Smith:77\\nin |cFFfa9602Oak Town|r" }, { text = " " }, { tag = "goto", x = 1, y = 2 } } }
  local sticky = { index = 7, sticky = true, elements = { { text = "收集 |cRXP_LOOT_橡木|r: 3/10" } } }
  RXPGuides = {}
  RXPFrame = { activeSteps = { sticky, talk, { index = 13, hidewindow = true, elements = { { text = "HiddenStep" } } } } }
  RXPCData = { currentGuideName = "11-13 Oak Valley", currentGuideGroup = "Fixture Guides", currentStep = 12 }
  LibStub = function(name)
    assert(name == "AceAddon-3.0")
    local steps = {}
    for i = 1, 40 do steps[i] = { elements = { { text = "LaterStep" } } } end
    steps[12] = talk
    return { GetAddon = function() return { currentGuide = { steps = steps } } end }
  end
  login()
  local body = sent()[1]
  assert(#sent() == 1)
  has(body, '"state":"active"'); has(body, '"guide":"11-13 Oak Valley"'); has(body, '"group":"Fixture Guides"')
  has(body, '"step":12'); has(body, '"total":40')
  assert(not body:find('"done"', 1, true), "a line without a checkbox is not a finished objective")
  has(body, "Talk to Fixture Keeper"); has(body, "Bring [Oak Bracers] to Fixture Smith in Oak Town"); has(body, "收集 橡木: 3/10")
  for _, private in ipairs({ "HiddenStep", "LaterStep", "|", "RXP_", "4242", "132608" }) do assert(not body:find(private, 1, true), private) end
  if arg[3] == "capture" then io.write(table.concat(lines, "\n"), "\n"); return end
  assert(#tick() == 0, "sent an unchanged step again")
  talk.elements[2].completed = true
  combat = true; assert(#tick() == 0); combat = false
  body = tick(); assert(#body == 1); has(body[1], '"done":true'); assert(select(2, body[1]:gsub('"done"', "")) == 1)
  -- A very long step stays inside the limit and keeps valid text.
  for i = 1, 40 do talk.elements[i] = { text = string.rep("橡", 400) } end
  body = tick()[1]; assert(#body < 4096 and not body:find('"name":"false"', 1, true), #body)
  -- No guide selected, unreadable, then switched off. Each is its own state.
  RXPCData.currentGuideName = ""
  has(tick()[1], '"state":"none"')
  RXPFrame.activeSteps = nil
  has(tick()[1], '"name":"false"'); assert(#tick() == 0)
  RXPFrame, RXPGuides, LibStub = nil, nil, nil
  login(); assert(#sent() == 1); has(sent()[1], '"state":"absent"')
  login(); assert(#sent() == 0, "repeated that RestedXP is off")
  return
end
-- One login of the addon with its own ticker and the text of each supplement it sent. Used by the ledgers.
local function ledgerSession(kind)
  local h, earlier = { ticks = {} }, {}
  C_Timer.NewTicker = function(delay, fn) if delay == 15 then h.ticks[#h.ticks + 1] = fn end end
  function h.sent(which)
    local out, parts = {}, {}
    for _, line in ipairs(lines) do
      local seq, part, total, chunk = line:match("^FLK1 %S+ (%d+) recipes (%d+)/(%d+) %d+ (.*)$")
      if seq then
        parts[seq] = (parts[seq] or "") .. chunk
        if part == total and parts[seq]:find("!FLK2:" .. (which or kind) .. "_", 1, true) then
          local text = {}
          for piece in parts[seq]:gmatch('{"name":"(.-[^\\])"}') do text[#text + 1] = piece end
          out[#out + 1] = table.concat(text):gsub('\\"', '"')
        end
      end
    end
    return out
  end
  function h.login()
    for i = #handlers, 1, -1 do handlers[i] = nil end
    h.clear()
    timers, h.ticks = {}, {}
    h.addon = {}
    assert(loadfile(path))("ForeverLink", h.addon)
    fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", true, false); drain()
    assert(#h.ticks == 1, "exactly one 15-second ticker")
  end
  -- Forget what was sent so far, except for the capture that the old helpers read.
  function h.clear()
    for _, line in ipairs(lines) do earlier[#earlier + 1] = line end
    lines = {}
  end
  function h.capture() h.clear(); io.write(table.concat(earlier, "\n"), "\n") end
  return h
end
if scenario == "boss-health" then
  local secret = {}
  function issecretvalue(v) return v == secret end
  IsInInstance = function() return true, "raid" end
  GetInstanceInfo = function() return "Fixture Raid", "raid", 9, "40", 40, 0, false, 409 end
  local s = ledgerSession("bossHealth")
  local function pull(at, success, units)
    now = at; s.clear()
    fire("ENCOUNTER_END", 700, "Fixture Boss", 9, 40, success, units); drain()
    return s.sent()
  end
  local function boss(pct, id) return { creatureID = id or 11502, creatureName = "PrivatePlayer", remainingHealthPercent = pct } end
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  local start = now
  s.login(); assert(#s.sent() == 0, "nothing is recorded yet")
  local body = pull(start + 100, 0, { boss(43.26) })
  assert(#body == 1 and body[1]:gsub('"file":%d+,', "") == '{"rows":"' .. start + 100 .. ',700,9,11502,43.3","since":' .. start .. '}', body[1])
  -- Several wipes before the next upload all stay. A dead boss is 0, a boss with a sliver of health never is.
  body = pull(start + 160, 0, { boss(0.01), boss(0, 11503) })
  if arg[3] == "capture" then pull(start + 400, 0, { boss(12) }); s.capture(); return end
  assert(body[1]:find(start + 160 .. ',700,9,11502,0.1,11503,0"', 1, true) and body[1]:find("43.3;", 1, true), body[1])
  assert(not body[1]:find("Private", 1, true))
  -- A kill, an old client, a secret or impossible value and an empty list add nothing. No partial rows.
  for i, units in ipairs({ { boss(secret) }, { boss(50), boss(secret, 11503) }, { boss(101) }, { boss(-1) }, { boss(0 / 0) }, { boss(5, 0) }, { boss(5, secret) }, {}, { 5 } }) do
    assert(#pull(start + 500, 0, units) == 0, i)
  end
  -- Each one says why in the local log, without a value the game hides or a creature name.
  for _, row in ipairs({ { { boss(secret) }, "health hidden" }, { { boss(50), boss(secret, 11503) }, "health hidden" },
    { { boss(101) }, "health out of range" }, { { boss(5, secret) }, "creature hidden" }, { {}, "empty list" }, { { 5 }, "boss out of range" },
    { secret, "list hidden" }, { nil, "list nil" } }) do
    pull(start + 500, 0, row[1])
    local text = table.concat(lines, "\n")
    assert(text:find('"err":"no_row"', 1, true) and text:find('"kind":"bossHealth"', 1, true) and text:find('"reason":"' .. row[2] .. '"', 1, true), row[2] .. text)
    assert(not text:find("Private", 1, true))
  end
  pull(start + 500, 1, { boss(0) }); assert(not table.concat(lines, "\n"):find("no_row", 1, true), "a kill is no missing wipe")
  assert(#pull(start + 500, 0, nil) == 0 and #pull(start + 500, 0, secret) == 0 and #pull(start + 500, 1, { boss(0) }) == 0)
  -- Outside a dungeon or raid there is no fight to match.
  local inside = GetInstanceInfo
  GetInstanceInfo = function() return "Fixture Vale", "none", 0, "", 5, 0, false, 0 end
  assert(#pull(start + 510, 0, { boss(9) }) == 0)
  GetInstanceInfo = inside
  -- A new login sends the list again for a helper that started later.
  s.login(); assert(#s.sent() == 1 and s.sent()[1] == body[1])
  -- A copied folder never brings another character's pulls along.
  ForeverLinkCharDB.bossHealth.owner = "Elm-Dawnbringer"
  s.login(); assert(#s.sent() == 0)
  -- Bounded: the oldest pulls go first.
  for i = 1, 60 do body = pull(now + 60, 0, { boss(i), boss(99.9, 100003), boss(99.9, 100004), boss(99.9, 100005) }) end
  local _, rows = body[1]:gsub(";", "")
  assert(rows == 39 and body[1]:find(",60,100003", 1, true) and not body[1]:find(",20,100003", 1, true), rows)
  assert(#body[1] < 3 * 1024, #body[1])
  -- A crash without a save: the next login starts from the last saved file and says since when.
  ForeverLinkDB, ForeverLinkCharDB = nil, nil
  now = now + 1000
  local again = now
  s.login(); assert(#s.sent() == 0)
  body = pull(now + 5, 0, { boss(7) }); assert(body[1]:find('"since":' .. again, 1, true), body[1])
  return
end
if scenario == "mob-fights" then
  -- Ordinary fights: the player's own numbers and the creature at the start, never another player.
  local secret, combat, hidden, place, target, grouped, power, asked = {}, false, 0, "none", "Fixture Boar", false, 500, 0
  function issecretvalue(v) return v == secret end
  function InCombatLockdown() return combat end
  local targetGuid = "Creature-0-1-1-1-3100-0000000001"
  function UnitGUID(unit) return unit == "player" and "Player-1-00000001" or unit == "target" and targetGuid or unit ~= "pet" and "Player-1-PrivatePlayer" or nil end
  function SetCVar() error("the addon changed a setting") end
  function IsInInstance() return place ~= "none", place end
  function GetInstanceInfo() return "Fixture Vale", place, 1, "5", 5, 0, false, 36 end
  function IsInGroup() return grouped end
  function UnitIsPlayer(unit) return unit == "player" or target == "PrivatePlayer" end
  local oldName, oldLevel = UnitName, UnitLevel
  function UnitName(unit) if unit == "target" then return target end return oldName(unit) end
  function UnitLevel(unit) if unit == "target" then return 13 end return oldLevel(unit) end
  function UnitPower() return power end
  Enum = Enum or {}
  Enum.DamageMeterSessionType = { Overall = 0, Current = 1, Expired = 2 }
  Enum.DamageMeterType = { DamageDone = 0, HealingDone = 2, Interrupts = 5, Dispels = 6, DamageTaken = 7 }
  local function everyone() error("this call lists every player") end
  local done = 300
  C_DamageMeter = { GetCombatSessionFromType = everyone, GetCombatSessionFromID = everyone, ResetAllCombatSessions = everyone,
    IsDamageMeterAvailable = function() return true, "" end,
    GetSessionDurationSeconds = function() return 9.96 end,
    GetCombatSessionSourceFromType = function(session, kind, guid)
      assert(session == 1 and guid == "Player-1-00000001", "asked for someone else")
      asked = asked + 1
      if combat or hidden > 0 then hidden = hidden - 1; return { totalAmount = secret, combatSpells = secret } end
      if kind ~= 0 then return { totalAmount = kind == 7 and 30 or 0, combatSpells = {} } end
      return { totalAmount = done, combatSpells = { { spellID = 6603, totalAmount = 40, overkillAmount = 0 }, { spellID = 5177, totalAmount = 260, overkillAmount = 3 } } }
    end }
  local s = ledgerSession("mobfights")
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  s.login(); assert(#s.sent() == 0)
  local function saved() return ForeverLinkCharDB.mobfights and ForeverLinkCharDB.mobfights.rows or {} end
  local function kill(during)
    fire("UNIT_SPELLCAST_SUCCEEDED", "player", "cast", 5177)
    combat, power = true, 480; fire("PLAYER_REGEN_DISABLED")
    fire("UNIT_SPELLCAST_SUCCEEDED", "player", "cast", 5177)
    if during then during() end
    now, power = now + 10, 420
    combat = false; fire("PLAYER_REGEN_ENABLED"); drain()
  end
  kill()
  local row = saved()[1]
  assert(#saved() == 1 and row.secs == 10 and row.foe == "Fixture Boar" and row.foeLevel == 13 and not row.group)
  assert(row.done.total == 300 and row.done.spells[1][1] == 5177 and #row.done.spells[1] == 2 and row.taken == 30 and row.heal == 0)
  assert(row.casts[1][1] == 5177 and row.casts[1][2] == 2 and row.mana == 480 and row.manaEnd == 420)
  assert(#s.sent() == 1, "the first fight is sent at once")
  kill(); assert(#s.sent() == 1, "then at most every two minutes")
  now = now + 121; s.ticks[1](); drain(); assert(#s.sent() == 2)
  now = now + 121; s.ticks[1](); drain(); assert(#s.sent() == 2, "nothing new to send")
  hidden = 2; kill(); assert(#saved() == 3, "read once the numbers show")
  if arg[3] == "capture" then now = now + 121; s.ticks[1](); drain(); s.capture(); return end
  hidden = math.huge; asked = 0; kill(); assert(#saved() == 3 and asked == 6, "a hidden fight leaves no row"); hidden = 0
  done = 0; kill(); assert(#saved() == 3, "a fight without damage leaves no row"); done = 300
  local creatureGuid = targetGuid
  target, targetGuid = "PrivatePlayer", "Player-1-PrivatePlayer"; kill(); assert(#saved() == 4 and not saved()[4].foe)
  -- Another player's pet carries a name that player chose.
  for _, guid in ipairs({ "Pet-0-1-1-1-417-0100000001", secret }) do
    target, targetGuid = "PrivatePet", guid; kill(); assert(not saved()[#saved()].foe and not saved()[#saved()].foeLevel, "named a pet")
    table.remove(saved())
  end
  target, targetGuid = "Fixture Boar", "Vehicle-0-1-1-1-3101-0000000001"; kill(); assert(saved()[5].foe == "Fixture Boar"); table.remove(saved())
  target, targetGuid = "Fixture Boar", creatureGuid
  for _, where in ipairs({ "pvp", "arena" }) do place = where; kill(); assert(#saved() == 4, where) end
  place = "party"; kill(function() fire("ENCOUNTER_START", 700, "Fixture Boss", 9, 5) end)
  assert(#saved() == 4, "a boss fight has its own record")
  fire("ENCOUNTER_END", 700, "Fixture Boss", 9, 5, 1); drain()
  place, grouped = "none", true; kill(); assert(#saved() == 5 and saved()[5].group == true); grouped = false
  kill(function() fire("UNIT_SPELLCAST_SUCCEEDED", "player", "cast", secret) end)
  assert(saved()[6].casts == nil and saved()[6].done, "a hidden cast leaves the counts unknown")
  power = secret
  local old = UnitPower; function UnitPower() return secret end
  kill(); assert(saved()[7].mana == nil and saved()[7].manaEnd == nil); UnitPower = old
  target = string.rep("雪", 40)
  for _ = 1, 50 do kill() end
  assert(#saved() == 40)
  s.clear(); fire("PLAYER_LOGOUT")
  local body = s.sent()[1]
  assert(body and #body < 9000, body and #body)
  assert(not body:find("Private", 1, true))
  C_DamageMeter = nil; kill(); assert(#saved() == 40)
  return
end
if scenario == "pet-hidden" then
  -- Every pet value of the client, hidden one at a time. Like the real ones, a hidden value keeps its type and raises when it
  -- is compared, added or searched. It may cost its own field, never the pet.
  local nativeType, hide, asked, secret = type, nil, {}, nil
  local function raise() error("attempt to use a secret value") end
  secret = setmetatable({}, { __index = raise, __add = raise, __sub = raise, __mul = raise, __div = raise, __mod = raise,
    __lt = raise, __le = raise, __concat = raise, __len = raise, __call = raise, __tostring = raise })
  local function shown(name, value) asked[name] = value; if hide == name then return secret end return value end
  function type(value) if rawequal(value, secret) then return nativeType(asked[hide]) end return nativeType(value) end
  function issecretvalue(value) return rawequal(value, secret) end
  function UnitClass() return "Hunter", "HUNTER", 3 end
  function UnitExists(unit) return shown("exists", unit == "pet") end
  local level = UnitLevel
  function UnitLevel(unit) if unit == "pet" then return shown("level", 41) end return level(unit) end
  function UnitHealthMax(unit) if unit == "pet" then return shown("healthMax", 2400) end return 3500 end
  function UnitName(unit) if unit == "pet" then return shown("name", "Testcat") end return "Hunterx" end
  function UnitCreatureFamily() return shown("family", "Cat") end
  function GetPetHappiness() return shown("happiness", 3), shown("damagePercent", 125), shown("loyaltyRate", 100) end
  function GetPetLoyalty() return shown("loyalty", "Best Friend") end
  function GetPetTrainingPoints() return shown("trainingPointsTotal", 150), shown("trainingPoints", 20) end
  function HasPetSpells() return shown("spells", 2), "HUNTER" end
  function GetSpellInfo(id) return ({ [17253] = "Fixture Bite", [3009] = "Fixture Claw" })[id] end
  function GetSpellBookItemInfo(i, book)
    if book ~= "pet" then return end
    return "PETACTION", i == 1 and shown("bookSpell", 0xC1000000 + 17253) or 0x81000000 + 3009
  end
  function GetSpellBookItemName(i, book)
    if book ~= "pet" then return end
    if i == 1 then return shown("bookName", "Fixture Bite"), shown("bookRank", "Rank 3") end
    return "Fixture Claw", "Rank 4"
  end
  C_Spell, C_SpellBook, C_PetInfo = nil, nil, nil
  function GetPetActionInfo(i)
    if i == 1 then return shown("barName", "Fixture Bite"), 132140, false, false, shown("barAllowed", true), shown("barEnabled", true), shown("barSpell", 17253) end
    if i == 2 then return "Fixture Claw", 132140, false, false, true, false, 3009 end
  end
  local s = ledgerSession("checked")
  local function read(name)
    hide = name
    ForeverLinkDB, ForeverLinkCharDB = {}, {}
    s.login()
    for _, line in ipairs(lines) do assert(not line:find('collector_failed.*"kind":"pet"'), tostring(name) .. " stopped the whole pet") end
    local row = ForeverLinkDB.last.pet
    return row and row.body
  end
  local whole = read()
  assert(whole and whole:find('"trainingPoints":130', 1, true) and whole:find('"healthMax":2400', 1, true), whole)
  local names = {}
  for name in pairs(asked) do names[#names + 1] = name end
  assert(#names == 19, #names)
  for _, name in ipairs(names) do
    local body = read(name)
    if name == "exists" then assert(not body, "a hidden presence is neither a pet nor none")
    else
      assert(body, name .. " lost the whole pet")
      assert(body:find('"present":true', 1, true) and body:find("Fixture Claw", 1, true), name .. ": " .. body)
      for _, other in ipairs({ "level", "healthMax", "name", "family", "happiness", "damagePercent", "loyaltyRate", "loyalty", "trainingPointsTotal" }) do
        -- "name" alone also names spells, so it is looked for with its value.
        local field = other == "name" and '"name":"Testcat"' or '"' .. other .. '":'
        assert((body:find(field, 1, true) ~= nil) == (other ~= name), name .. " hidden, " .. other .. " in " .. body)
      end
      if name == "barEnabled" then assert(not body:find('"autocastAllowed":true,"autocastEnabled":false,"name":"Fixture Bite"', 1, true), "a hidden switch was called off") end
    end
  end
  return
end
if scenario == "checked" then
  -- What the two-minute check may call confirmed.
  local secret, combat, bagItems, broken = {}, false, 3, false
  function issecretvalue(v) return v == secret end
  function InCombatLockdown() return combat end
  function UnitGUID(unit) return unit == "player" and "Player-1-00000001" or nil end
  function GetContainerNumSlots(bag) return bag == 0 and 16 or 0 end
  function GetContainerItemInfo(bag, slot)
    assert(not broken, "restricted")
    if bag == 0 and slot == 1 then return { stackCount = bagItems, itemID = 2589, hyperlink = "|Hitem:2589|h[Linen]|h", quality = 1 } end
  end
  C_Container = { GetContainerNumSlots = GetContainerNumSlots, GetContainerItemInfo = GetContainerItemInfo }
  local beat
  local s = ledgerSession("checked")
  local made = C_Timer.NewTicker
  C_Timer.NewTicker = function(delay, fn) if delay == 120 then beat = fn end return made(delay, fn) end
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  s.login()
  local function checked()
    local out = s.sent()
    assert(#out <= 1, #out)
    return out[1]
  end
  local function count(kind)
    local n = 0
    for _, line in ipairs(lines) do if line:find("^FLK1 %S+ %d+ " .. kind .. " 1/") then n = n + 1 end end
    return n
  end
  local first = checked()
  assert(first and first:find('"readAt":' .. now, 1, true) and first:find('"bags"', 1, true) and first:find('"player"', 1, true), tostring(first))
  -- Nothing changed: the values are not written again, the time is.
  now = now + 120; s.clear(); beat(); drain()
  assert(count("bags") == 0 and count("player") == 0 and count("beat") == 1)
  assert(checked():find('"readAt":' .. now, 1, true) and checked():find('"bags"', 1, true))
  if arg[3] == "capture" then s.capture(); return end
  -- A change without its event is found by the next check.
  bagItems = 7; now = now + 120; s.clear(); beat(); drain()
  assert(count("bags") == 1 and ForeverLinkDB.last.bags.body:find("2589,7", 1, true), ForeverLinkDB.last.bags.body)
  assert(checked():find('"bags"', 1, true))
  -- In combat nothing is read and nothing is confirmed. The check follows the fight.
  combat, bagItems = true, 9; now = now + 120; s.clear(); beat(); drain()
  assert(count("beat") == 1 and count("bags") == 0 and not checked(), "read in combat")
  now = now + 30; combat = false; fire("PLAYER_REGEN_ENABLED"); drain()
  assert(count("bags") == 1 and checked():find('"readAt":' .. now, 1, true))
  s.clear(); fire("PLAYER_REGEN_ENABLED"); drain(); assert(not checked(), "one check is enough")
  -- Combat that begins during the check ends it without a claim.
  now = now + 120; s.clear(); beat(); combat = true; drain()
  assert(not checked() and count("beat") == 1)
  combat = false; fire("PLAYER_REGEN_ENABLED"); drain(); assert(checked())
  -- A read that fails is not confirmed, and the others are.
  broken, bagItems = true, 11; now = now + 120; s.clear(); beat(); drain()
  assert(not checked():find('"kinds":[^%]]*"bags"') and checked():find('"failed":["bags"]', 1, true) and checked():find('"player"', 1, true), checked())
  broken = false; now = now + 120; s.clear(); beat(); drain()
  assert(checked():find('"bags"', 1, true) and not checked():find("failed", 1, true) and count("bags") == 1, checked())
  -- A zone change in combat reads what it may. Bags wait, so they are not confirmed by what was read before it.
  combat = true; now = now + 120; s.clear(); fire("PLAYER_ENTERING_WORLD", false, false); drain()
  assert(checked() and not checked():find('"bags"', 1, true) and checked():find('"player"', 1, true), tostring(checked()))
  return
end
if scenario == "fight-sessions" then
  -- The meter's list of combats. The newest one is not always the boss.
  local secret, combat, list, current, fromList = {}, false, {}, nil, 0
  function issecretvalue(v) return v == secret end
  function InCombatLockdown() return combat end
  function UnitGUID(unit) return unit == "player" and "Player-1-00000001" or nil end
  function IsInInstance() return true, "party" end
  function GetInstanceInfo() return "黑石塔", "party", 1, "5", 5, 0, false, 229 end
  Enum = Enum or {}
  Enum.DamageMeterSessionType = { Overall = 0, Current = 1, Expired = 2 }
  Enum.DamageMeterType = { DamageDone = 0, HealingDone = 2, Interrupts = 5, Dispels = 6, DamageTaken = 7 }
  local function everyone() error("this call lists every player") end
  local function source(row, kind, guid)
    assert(guid == "Player-1-00000001", "asked for someone else")
    if combat then return { totalAmount = secret, combatSpells = secret } end
    return { totalAmount = kind == 0 and row and row.done or 0, combatSpells = {} }
  end
  C_DamageMeter = { GetCombatSessionFromType = everyone, GetCombatSessionFromID = everyone, ResetAllCombatSessions = everyone,
    IsDamageMeterAvailable = function() return true, "" end,
    GetAvailableCombatSessions = function()
      local out = {}
      for i, row in ipairs(list) do out[i] = { sessionID = row.id, name = row.name, durationSeconds = row.secs } end
      return out
    end,
    GetSessionDurationSeconds = function() return list[#list] and list[#list].secs end,
    GetCombatSessionSourceFromType = function(_, kind, guid) return source(list[#list], kind, guid) end,
    GetCombatSessionSourceFromID = function(id, kind, guid)
      fromList = fromList + 1
      for _, row in ipairs(list) do if row.id == id then return source(row, kind, guid) end end
      error("no such session")
    end }
  local s = ledgerSession("ownfights")
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  s.login()
  local boss, nextID = "维姆萨拉克", 1
  local function session(name, secs, done) list[#list + 1] = { id = nextID, name = name, secs = secs, done = done }; nextID = nextID + 1 end
  local function rows() return ForeverLinkCharDB.ownfights and ForeverLinkCharDB.ownfights.rows or {} end
  local function last() return rows()[#rows()] end
  local function start(id) combat = true; fire("PLAYER_REGEN_DISABLED"); fire("ENCOUNTER_START", id, boss, 1, 5); now = now + 60 end
  local function stop(id) fire("ENCOUNTER_END", id, boss, 1, 5, 1) end
  local function calm() combat = false; fire("PLAYER_REGEN_ENABLED") end
  session("Trash", 20, 50)
  -- The ordinary case still reads the newest combat.
  start(1); session(boss, 59, 1000); stop(1); calm(); drain()
  assert(last().done.total == 1000 and last().meterSecs == 59 and fromList == 0)
  -- His guards outlive him, and the meter starts a new combat for them.
  start(2); session(boss, 58, 2000); stop(2); session("Guard", 4, 0); drain(); calm(); drain()
  assert(last().id == 2 and last().done and last().done.total == 2000 and last().meterSecs == 58, last().reason or last().done.total)
  -- Without his name the length decides, and a combat that was over before the pull never counts.
  start(3); session("?", 61, 3000); stop(3); session("?", 5, 7); calm(); drain()
  assert(last().id == 3 and last().done.total == 3000)
  -- The next pull begins before the numbers show. They are read after it.
  start(4); session(boss, 60, 4000); stop(4); calm(); combat = true; fire("PLAYER_REGEN_DISABLED"); drain()
  assert(last().id == 3, "saved before it could be read")
  session("Trash", 30, 9); calm(); drain()
  assert(last().id == 4 and last().done.total == 4000 and last().name == boss)
  -- Two bosses without a pause keep their own numbers.
  start(5); session(boss, 60, 5000); stop(5); fire("ENCOUNTER_START", 6, "Second", 1, 5); now = now + 40
  session("Second", 40, 6000); fire("ENCOUNTER_END", 6, "Second", 1, 5, 1); calm(); drain()
  assert(rows()[#rows() - 1].id == 5 and rows()[#rows() - 1].done.total == 5000 and last().id == 6 and last().done.total == 6000)
  -- No trace of the fight: a tail of nothing is not a fight without damage, and another combat is not his.
  start(7); stop(7); session("Guard", 4, 0); calm(); drain()
  assert(last().id == 7 and last().status == "unavailable" and last().reason == "no data" and not last().done)
  start(8); stop(8); calm(); combat = true; fire("PLAYER_REGEN_DISABLED"); drain(); session("Trash", 20, 9); calm(); drain()
  assert(last().id == 8 and last().reason == "next combat" and not last().done)
  -- Logging out before the pause reads what it can.
  start(9); session(boss, 60, 9000); stop(9); calm(); fire("PLAYER_LOGOUT")
  assert(last().id == 9 and last().done.total == 9000)
  return
end
if scenario == "own-fights" then
  -- arg[4] is the region. The meter must never be asked for anyone else.
  function GetCurrentRegion() return arg[4] == "cn" and 5 or 1 end
  local secret, combat, hidden, available, reads, casts = {}, false, 0, true, 0, { 133, 133, 116 }
  function issecretvalue(v) return v == secret end
  function InCombatLockdown() return combat end
  function UnitGUID(unit) return unit == "player" and "Player-1-00000001" or unit ~= "pet" and "Player-1-PrivatePlayer" or nil end
  function SetCVar() error("the addon changed a setting") end
  function IsInInstance() return true, "raid" end
  function GetInstanceInfo() return "Fixture Raid", "raid", 9, "40", 40, 0, false, 409 end
  Enum = Enum or {}
  Enum.DamageMeterSessionType = { Overall = 0, Current = 1, Expired = 2 }
  Enum.DamageMeterType = { DamageDone = 0, HealingDone = 2, Interrupts = 5, Dispels = 6, DamageTaken = 7 }
  local function spell(id, total, more)
    local out = { spellID = id, totalAmount = total, overkillAmount = 0, isAvoidable = false, creatureName = "PrivatePet",
      combatSpellDetails = { unitName = "PrivatePlayer", isMob = false, isPet = false } }
    for key, value in pairs(more or {}) do out[key] = value end
    return out
  end
  local meter
  local function everyone() error("this call lists every player") end
  C_DamageMeter = { GetCombatSessionFromType = everyone, GetCombatSessionFromID = everyone, ResetAllCombatSessions = everyone,
    IsDamageMeterAvailable = function() return available, available and "" or "Fixture reason" end,
    GetSessionDurationSeconds = function() return meter.secs end,
    GetCombatSessionSourceFromType = function(session, kind, guid)
      assert(session == 1 and guid == "Player-1-00000001", "asked for someone else")
      reads = reads + 1
      if combat or hidden > 0 then hidden = hidden - 1; return { totalAmount = secret, combatSpells = secret } end
      return meter[kind] or { totalAmount = 0, combatSpells = {} }
    end }
  local function full()
    local many = {}
    for i = 1, 15 do many[i] = spell(100 + i, i * 10.4, { overkillAmount = i }) end
    return { secs = 61.2, [0] = { totalAmount = 1248, combatSpells = many }, [5] = { totalAmount = 2 },
      [7] = { totalAmount = 900, combatSpells = { spell(9, 100), spell(8, 800, { isAvoidable = true,
        combatSpellDetails = { unitName = "Fixture Lord", isMob = true } }) } } }
  end
  meter = full()
  -- The game's own switch. Its value is a text, and a client can lack it.
  local setting, broken = "0", false
  C_CVar = { GetCVar = function(name) assert(not broken, "restricted"); return name == "damageMeterEnabled" and setting or nil end, SetCVar = SetCVar }
  local s = ledgerSession("ownfights")
  -- Combat ends after the boss, unless the player died before it.
  local function pull(id, success, during)
    s.clear()
    combat = true; fire("PLAYER_REGEN_DISABLED"); fire("ENCOUNTER_START", id, "Fixture Boss", 9, 40)
    for _, cast in ipairs(casts) do fire("UNIT_SPELLCAST_SUCCEEDED", "player", "cast", cast) end
    now = now + 60
    if during then during() end
    fire("ENCOUNTER_END", id, "Fixture Boss", 9, 40, success); drain()
    fire("UNIT_SPELLCAST_SUCCEEDED", "player", "cast", 999)
    if combat then
      assert(#s.sent() == 0, "read in combat")
      combat = false; fire("PLAYER_REGEN_ENABLED")
    end
    drain()
    return s.sent()
  end
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  s.login()
  -- The state of the meter goes out at login, before any fight, and then only when it changes.
  local function meterSent(text, message)
    local out = s.sent()
    assert(#out == 1 and out[1]:find('"meter":' .. text, 1, true), (message or "") .. #out .. " " .. tostring(out[1]))
    s.clear()
  end
  local function tick() s.ticks[1](); drain() end
  meterSent('{"available":1,"setting":0}')
  if arg[3] ~= "capture" then
    tick(); tick(); assert(#s.sent() == 0, "sent without a change")
    available = false; combat = true; tick(); assert(#s.sent() == 0, "read in combat")
    combat = false; tick(); meterSent('{"available":0,"reason":"Fixture reason","setting":0}')
    -- An absent switch is unknown, never off. A failed or hidden read changes nothing.
    available, setting = true, nil; tick(); meterSent('{"available":1}')
    broken = true; available = secret; tick(); assert(#s.sent() == 0, "a failed read was sent")
    broken, available = false, true
    local meters = C_DamageMeter
    C_DamageMeter = nil; tick(); meterSent('{"available":0,"reason":"no damage meter"}'); C_DamageMeter = meters
  end
  setting = "1"; tick(); meterSent('{"available":1,"setting":1}')
  -- A record that got lost is written again by /flk sync, and by nothing else while it stays the same.
  tick(); assert(#s.sent() == 0, "sent twice")
  SlashCmdList.FOREVERLINK("sync"); drain(); meterSent('{"available":1,"setting":1}', "after /flk sync: ")
  local start = now
  local body = pull(700, 1)
  assert(#body == 1, #body)
  local function has(text) assert(body[#body]:find(text, 1, true), text .. " missing in " .. body[#body]) end
  has('"v":1'); has('"id":700'); has('"name":"Fixture Boss"'); has('"diff":9'); has('"ok":true')
  has('"start":' .. start); has('"secs":60'); has('"meterSecs":61'); has('"casts":[[133,2],[116,1]]'); has('"deaths":0')
  has('"spells":[[115,156,15],[114,146,14],'); has('[104,42,4]],"total":1248'); has('"heal":{"spells":[],"total":0}')
  has('"taken":{"spells":[[8,800,1,"Fixture Lord"],[9,100,0]],"total":900}'); has('"interrupts":2'); has('"dispels":0')
  assert(not body[1]:find("[103,", 1, true), "more than twelve spells")
  -- Hidden for a while, then readable. The newest fight comes first.
  hidden = 3
  body = pull(701, 0); assert(#body == 1)
  assert(body[1]:find('"id":701', 1, true) < body[1]:find('"id":700', 1, true) and not body[1]:find("unavailable", 1, true))
  if arg[3] == "capture" then s.capture(); return end
  -- The player died, so combat had ended before the boss did.
  local function last() return ForeverLinkCharDB.ownfights.rows[#ForeverLinkCharDB.ownfights.rows] end
  pull(702, 0, function() fire("PLAYER_DEAD"); combat = false; fire("PLAYER_REGEN_ENABLED") end)
  assert(last().deaths == 1 and last().done.total == 1248 and last().ok == false)
  casts[4] = secret; pull(702, 0); casts[4] = nil
  assert(last().casts == nil and last().done, "a hidden cast leaves the counts unknown")
  local function lost(reason)
    local row = last()
    assert(row.status == "unavailable" and row.reason == reason and not row.done and not row.heal and not row.taken
      and not row.interrupts and row.casts[1][2] == 2, tostring(row.reason) .. " instead of " .. reason)
  end
  hidden, reads = math.huge, 0
  pull(703, 1); lost("hidden"); assert(reads == 6, "tried " .. reads .. " times")
  hidden = 0
  available = false; pull(704, 1); lost("Fixture reason"); available = true
  -- A meter that measured nothing answers 0 for everything. A measured fight without damage is a real zero.
  meter = {}; pull(706, 1); lost("no data")
  meter = { secs = 60 }; pull(707, 1); assert(last().done.total == 0 and not last().status)
  -- Someone else's row is dropped, whatever it says.
  meter = full(); meter[0].sourceGUID = "Player-1-PrivatePlayer"; meter[7].isLocalPlayer = false
  pull(708, 1); assert(not last().done and not last().taken and last().interrupts == 2)
  -- The next combat replaces the numbers before they could be read.
  meter = full()
  combat = true; fire("ENCOUNTER_START", 709, "Fixture Boss", 9, 40)
  for _ = 1, 2 do fire("UNIT_SPELLCAST_SUCCEEDED", "player", "cast", 133) end
  fire("ENCOUNTER_END", 709, "Fixture Boss", 9, 40, 1); combat = false; fire("PLAYER_REGEN_ENABLED")
  combat = true; fire("PLAYER_REGEN_DISABLED"); drain(); lost("next combat")
  combat = false
  local meters = C_DamageMeter
  C_DamageMeter = nil; pull(710, 1); lost("no damage meter"); C_DamageMeter = meters
  for id = 711, 725 do body = pull(id, 1) end
  local _, count = body[1]:gsub('"start":', "")
  assert(#ForeverLinkCharDB.ownfights.rows == 10 and count == 10, count)
  -- The largest fights still fit the carrier. The oldest go first.
  for i = 1, 15 do
    meter[7].combatSpells[i] = spell(1e6 + i, 1e9, { isAvoidable = true, combatSpellDetails = { unitName = string.rep("雪", 40), isMob = true } })
  end
  for id = 726, 740 do body = pull(id, 1) end
  _, count = body[1]:gsub('"start":', "")
  assert(count > 3 and body[1]:find('"id":740', 1, true) and #body[1] < 16 * 1024, count)
  s.login(); assert(#s.sent() == 1, "a helper that starts later gets the list at login")
  -- Outside a dungeon or raid nothing is recorded.
  GetInstanceInfo = function() return "Fixture Vale", "none", 0, "", 5, 0, false, 0 end
  assert(#pull(741, 1) == 0)
  s.capture()
  return
end
if scenario == "time-ledger" then
  local secret = {}
  function issecretvalue(v) return v == secret end
  local clock, combat, afk, rested = 5000, false, false, nil
  local xp, xpMax, level, money, mapID, mapName = 100, 1000, 20, 5000, 1434, "Fixture Vale"
  GetTime = function() return clock end
  GetServerTime = function() return now end
  InCombatLockdown = function() return combat end
  UnitIsAFK = function() return afk end
  UnitXP = function() return xp end
  UnitXPMax = function() return xpMax end
  UnitLevel = function() return level end
  GetXPExhaustion = function() return rested end
  GetMoney = function() return money end
  C_Map = { GetBestMapForUnit = function() return mapID end, GetMapInfo = function(id) return { mapID = id, name = mapName, mapType = 3 } end,
    GetPlayerMapPosition = function() end }
  local s = ledgerSession("timeLedger")
  local ledgerTicker, poll = C_Timer.NewTicker, nil
  C_Timer.NewTicker = function(delay, fn) if delay == 10 then poll = fn end return ledgerTicker(delay, fn) end
  -- Let time pass the way the client does: position every 10 s, everything else every 15 s.
  local function play(seconds)
    s.clear()
    for _ = 1, seconds / 15 do
      clock, now = clock + 15, now + 15
      poll(); for _, fn in ipairs(s.ticks) do fn() end
    end
    drain()
    return s.sent()
  end
  local function gain(amount) xp = xp + amount; fire("PLAYER_XP_UPDATE", "player") end
  local function pay(copper) money = money + copper; fire("PLAYER_MONEY") end
  local function field(body, name) return body:match('"' .. name .. '":"([^"]*)"') or body:match('"' .. name .. '":(%-?%d+)') end
  local function rows(body)
    local out = {}
    for row in field(body, "rows"):gmatch("[^;]+") do out[#out + 1] = row end
    return out
  end
  local function eq(a, b) if a ~= b then error("got " .. tostring(a) .. ", expected " .. tostring(b), 2) end end
  now = math.floor(now / 86400) * 86400 + 36000
  local start = now
  local active, away = 0, 0
  -- Play until the next record, at most eleven minutes later.
  local function record()
    for i = 1, 44 do
      local sent = play(15)
      active, away = active + (afk == true and 0 or 15), away + (afk == true and 15 or 0)
      if #sent > 0 then return sent[#sent] end
    end
    error("no record in eleven minutes", 2)
  end
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  s.login(); eq(#s.sent(), 0)
  -- Nothing is sent for each event. The first record comes after ten minutes.
  gain(50); eq(#play(300), 0); active = 300
  -- A quest: 200 XP and 1s 50c. The rested bonus never applies to quests, so only the 100 from kills is rested XP.
  rested = 5000; play(15)
  fire("QUEST_TURNED_IN", 501, 200, 150); gain(200); pay(150)
  gain(100)
  rested = nil; play(15)
  -- The client can also report the experience first.
  rested = 5000; play(15); active = active + 45
  gain(60); fire("QUEST_TURNED_IN", 502, 60, 0)
  rested = nil
  local body = record()
  eq(active, 600)
  eq(field(body, "since"), tostring(start)); eq(field(body, "first"), tostring(start / 3600))
  eq(field(body, "rows"), "0,1,20,600,0,410,100,260,150")
  eq(field(body, "places"), "m1434 Fixture Vale")
  eq(field(body, "quests"), "501,315,200,150;502,345,60,0")
  -- Away from the keyboard: the time is counted apart, and it alone never causes another record.
  afk = true; eq(#play(1200), 0); away = 1200
  afk = false
  -- Money by window. Coins from loot are counted from the game's own message.
  fire("MERCHANT_SHOW"); pay(700); pay(-200); fire("MERCHANT_CLOSED")
  fire("MAIL_SHOW"); pay(1000); pay(-30); fire("MAIL_CLOSED")
  fire("AUCTION_HOUSE_SHOW"); pay(-45); fire("AUCTION_HOUSE_CLOSED")
  fire("CHAT_MSG_MONEY", "You loot 2 Silver, 5 Copper."); pay(205)
  pay(-500) -- a trainer: no source, so it stays in the total only
  body = record()
  eq(field(body, "gold"), "0,150,205,700,-200,1000,-30,-45,1280,15")
  eq(rows(body)[1], "0,1,20,615,1200,410,100,260,1280")
  -- A level-up. The client can change the level before the experience: nothing is counted twice.
  level = 21; fire("PLAYER_LEVEL_UP", 21); fire("PLAYER_XP_UPDATE", "player"); play(15)
  xp, xpMax = 40, 1200; fire("PLAYER_XP_UPDATE", "player"); play(15)
  local levelledAt = now - start
  -- Another zone in another hour gets a row of its own.
  now = start + 3600; play(15)
  mapID, mapName = 1435, "Fixture | Marsh"
  gain(500); body = record()
  local list = rows(body)
  eq(list[1], "0,1,20,645,1200,940,100,260,1280"); eq(list[2], "1,1,21,15,0,0,0,0,0")
  eq(list[3]:match("^1,2,21,%d+,0,500,0,0,0$"), list[3])
  assert(field(body, "places"):find("m1435 Fixture   Marsh", 1, true), field(body, "places"))
  -- The time at level 20 was not recorded from its start, so its length stays unknown.
  eq(field(body, "levels"), "21," .. levelledAt .. ",")
  if arg[3] == "capture" then s.capture(); return end
  -- Another level: this one is complete.
  xp, xpMax, level = 10, 1300, 22; body = record()
  assert(field(body, "levels"):match("^21,%d+,;22,%d+,%d+$"), field(body, "levels"))
  -- In combat it only counts. The record waits for the end of the fight.
  combat = true; gain(5); eq(#play(1200), 0); combat = false; eq(#play(15), 1)
  -- Restricted, missing or failing calls leave an empty cell, never a zero, and never slow another row down.
  mapID, mapName = 1436, "Fixture Shore"; play(30)
  xp, money, afk = secret, secret, secret; UnitIsAFK = function() error("restricted") end
  now = now + 3600; body = record()
  assert(rows(body)[#rows(body)]:match("^%d+,%d+,22,%d+,,,,,$"), rows(body)[#rows(body)])
  xp, money, afk = 700, 9000, false; UnitIsAFK = function() return afk end
  play(15)
  -- A smaller value than before without a level-up is not a loss of experience.
  xp = 300; play(60); gain(7); body = record()
  assert(rows(body)[#rows(body)]:find(",7,0,0,0$"), rows(body)[#rows(body)])
  -- A long loading screen or a sleeping computer is not play time.
  local function online(body)
    local sum = 0
    for _, row in ipairs(rows(body)) do sum = sum + tonumber(row:match("^%d+,%d+,%d+,(%d+)")) end
    return sum
  end
  local before = online(body)
  clock = clock + 7200; body = record()
  eq(online(body) - before, 60)
  -- Logout saves and sends what is left. The next login goes on from there, and experience between logins is not a gain.
  gain(3); lines = {}; fire("PLAYER_LOGOUT"); drain(); eq(#s.sent(), 1)
  local saved = s.sent()[1]
  xp = 900; s.login(); eq(#s.sent(), 1); eq(s.sent()[1], saved)
  local function gained(body) return rows(body)[#rows(body)]:match("^%d+,%d+,%d+,%d+,%d*,(%d+)") end
  body = record(); eq(#rows(body), #rows(saved)); eq(gained(body), gained(saved))
  -- A purse that is not loaded yet, or already gone, reads as 0. That is no loss and no gain.
  local purse, golds = money, field(body, "gold")
  money = 0; fire("PLAYER_LOGOUT"); drain(); money = purse; s.login()
  body = record(); eq(field(body, "gold"), golds)
  money = 0; s.login(); money = purse
  body = record(); eq(field(body, "gold"), golds)
  -- The wall clock can jump back and ahead. Rows that lie in the future are not sent, and none is lost.
  local count, real = #rows(body), now
  now = now - 86400; body = record(); eq(#rows(body), 1)
  assert(tonumber(field(body, "first")) < start / 3600)
  now = real + 400 * 86400; eq(#rows(record()), count + 2)
  now = real; body = record(); eq(#rows(body), count + 1)
  -- A character folder copied from another character starts a new ledger.
  ForeverLinkCharDB.timeLedger.owner = "Elm-Dawnbringer"
  s.login(); eq(#s.sent(), 0)
  -- A crash without a save: a new start date, no invented past.
  ForeverLinkDB, ForeverLinkCharDB = nil, nil
  now = now + 500; local again = now; s.login(); eq(field(record(), "since"), tostring(again))
  -- The level cap: no experience, but gold and time go on.
  now = math.ceil(now / 3600) * 3600
  level, xp, xpMax = 60, 0, 0; s.login(); pay(77); body = record()
  assert(rows(body)[#rows(body)]:match(",60,%d+,0,,,,77$"), rows(body)[#rows(body)])
  -- Bounded: many small rows, long names and many quests stay under the limit, and the oldest go first.
  level, xp, xpMax = 30, 0, 100000000; s.login()
  for i = 1, 400 do
    mapID, mapName = 2000 + i % 60, "Fixture Region With A Long Name " .. i % 60
    now = now + 3600; gain(12345); pay(98765); fire("QUEST_TURNED_IN", 90000 + i, 12345, 98765); play(30)
  end
  body = record()
  assert(#body < 8 * 1024 and #body > 5 * 1024, #body)
  assert(tonumber(field(body, "first")) > again / 3600 + 100 and field(body, "quests"):find("90400,", 1, true) and not field(body, "quests"):find("90300,", 1, true))
  if arg[3] == "size" then io.write("full time ledger: ", #body, " bytes, ", #rows(body), " rows\n") end
  -- An old client without these functions raises nothing and invents nothing.
  UnitXP, UnitXPMax, GetMoney, GetServerTime, UnitIsAFK, GetXPExhaustion = nil, nil, nil, nil, nil, nil
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  s.login(); fire("QUEST_TURNED_IN", 1); fire("PLAYER_MONEY"); body = record()
  assert(rows(body)[1]:match("^0,1,30,600,,,,,$"), rows(body)[1])
  UnitLevel = nil; ForeverLinkDB, ForeverLinkCharDB = {}, {}
  s.login(); eq(#play(1200), 0)
  return
end
if scenario == "loot-ledger" then
  local secret = {}
  function issecretvalue(v) return v == secret end
  local clock, slots, target, combat, grouped = 5000, {}, nil, false, false
  GetTime = function() return clock end
  GetServerTime = function() return now end
  InCombatLockdown = function() return combat end
  IsInGroup = function() return grouped end
  C_Spell = { GetSpellInfo = function(id)
    local names = { [8613] = "Fixture Skinning", [10768] = "Fixture Skinning", [921] = "Fixture Pickpocket", [2366] = "Fixture Herbs", [2575] = "Fixture Mining" }
    return { name = names[id] or "Fixture Bolt" }
  end }
  GetNumLootItems = function() return #slots end
  GetLootSlotType = function(i) return slots[i].kind or 1 end
  GetLootSlotLink = function(i) return slots[i].id and (slots[i].id == secret and secret or "|Hitem:" .. slots[i].id .. "::|h[Fixture]|h") or nil end
  GetLootSourceInfo = function(i) return unpack(slots[i].from or {}) end
  UnitGUID = function(unit) return unit == "target" and target and target[1] or unit == "player" and "Player-1-ABC" or nil end
  local unitName = UnitName
  UnitName = function(unit) if unit == "target" then return target and target[2] end return unitName(unit) end
  local s = ledgerSession("lootLedger")
  local function corpse(npc, n) return ("Creature-0-1-0-2-%d-%010d"):format(npc, n) end
  local function item(id, ...) return { id = id, from = { ... } } end
  local function coins(...) return { kind = 2, from = { ... } } end
  local function loot(...)
    slots = { ... }
    fire("LOOT_READY", true); fire("LOOT_OPENED", true)
    fire("LOOT_CLOSED")
    slots = {}
  end
  local function tick(seconds)
    s.clear()
    for _ = 1, (seconds or 600) / 15 do clock, now = clock + 15, now + 15; for _, fn in ipairs(s.ticks) do fn() end end
    drain()
    local sent = s.sent()
    return sent[#sent], #sent
  end
  local function field(body, name) return body and (body:match('"' .. name .. '":"([^"]*)"') or body:match('"' .. name .. '":(%-?%d+)')) end
  local function eq(a, b) if a ~= b then error("got " .. tostring(a) .. ", expected " .. tostring(b), 2) end end
  local start = now
  local day = math.floor(start / 86400)
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  s.login(); eq(#s.sent(), 0); eq(tick(1200), nil)
  -- One corpse. The window opens again because the bags were full: still one corpse.
  target = { corpse(100, 1), "Fixture | Wolf" }
  loot(item(2589, corpse(100, 1), 2), coins(corpse(100, 1), 35))
  loot(item(2589, corpse(100, 1), 2))
  -- Coins alone are a looted corpse too.
  loot(coins(corpse(100, 2), 12))
  -- Area looting: one slot can hold items of several corpses, and each creature gets its own.
  loot(item(2589, corpse(100, 3), 1, corpse(200, 4), 3), item(4306, corpse(200, 4), 1))
  local body = tick()
  eq(field(body, "since"), tostring(start)); eq(field(body, "skipped"), "0")
  eq(field(body, "rows"):gsub(",%d%d%d%d%d%d%d%d%d%d,", ",START,"), "200,START," .. day .. ",1,0,0,2589,1,3,4306,1,1;100,START," .. day .. ",3,0,0,2589,2,3")
  eq(field(body, "names"), "100 Fixture   Wolf")
  assert(not body:find("Creature", 1, true) and not body:find("Player", 1, true))
  -- A chest, an item container and a player are no corpse of a creature.
  loot(item(2589, "GameObject-0-1-0-2-500-0000000001", 1)); loot(item(2589, "Item-1-0-4000000000000001", 1)); loot(item(2589, "Player-1-ABC", 1))
  eq(tick(1200), nil)
  -- Without a readable source or item the whole window stays out, and the answer can say how many.
  loot(item(2589, corpse(100, 5), 1), item(4306))
  loot(item(2589, corpse(100, 5), 1))
  loot(item(secret, corpse(100, 6), 1)); loot(item(2589, secret, 1)); loot(item(nil, corpse(100, 7), 1)); loot(item(2589, corpse(100, 8), secret))
  loot({ kind = 0 }, item(2589, corpse(100, 9), 1))
  body = tick(); eq(field(body, "skipped"), "6")
  assert(field(body, "rows"):gsub(",%d%d%d%d%d%d%d%d%d%d,", ",START,"):find("100,START," .. day .. ",3,0,0,2589,2,3", 1, true), field(body, "rows"))
  -- Skinning a corpse that somebody else looted, and picking a pocket, are not looted corpses. The kill after a picked pocket is.
  fire("UNIT_SPELLCAST_SUCCEEDED", "player", "cast", 10768); loot(item(2318, corpse(100, 10), 1))
  clock = clock + 60; loot(item(2318, corpse(100, 10), 1))
  fire("UNIT_SPELLCAST_SUCCEEDED", "player", "cast", 921); loot(item(5374, corpse(100, 11), 1))
  clock = clock + 60; fire("UNIT_SPELLCAST_SUCCEEDED", "player", "cast", 133); loot(item(2592, corpse(100, 11), 1))
  -- An item that was not ready at LOOT_READY is ready when the window opens.
  slots = { item(nil, corpse(100, 12), 1) }; fire("LOOT_READY", true); slots = { item(2592, corpse(100, 12), 1) }; fire("LOOT_OPENED", true); fire("LOOT_CLOSED")
  -- In a group others can take drops, so those corpses are counted apart.
  grouped = true; loot(item(2592, corpse(100, 13), 1)); grouped = false
  body = tick()
  if arg[3] == "capture" then s.capture(); return end
  eq(field(body, "rows"):match("(100,[^;]*)"):gsub(",%d%d%d%d%d%d%d%d%d%d,", ",START,"), "100,START," .. day .. ",6,1,0,2589,2,3,2592,3,3")
  -- In combat it only counts.
  combat = true; loot(coins(corpse(100, 14), 1)); eq(tick(1200), nil); combat = false; assert(tick(15))
  -- A reload keeps the counts and still knows the corpses.
  s.login(); body = s.sent()[1]
  loot(coins(corpse(100, 14), 1)); eq(tick(1200), nil)
  fire("PLAYER_LOGOUT"); drain(); eq(#s.sent(), 0)
  -- A copied folder and a crash start again, with a new date.
  ForeverLinkCharDB.lootLedger.owner = "Elm-Dawnbringer"; s.login(); eq(#s.sent(), 0)
  ForeverLinkDB, ForeverLinkCharDB = nil, nil
  now = now + 500; local again = now; s.login(); loot(coins(corpse(100, 14), 1)); eq(field(tick(), "since"), tostring(again))
  -- Bounded: the newest creatures are sent. A creature with too many kinds of items says that its list is not complete.
  for i = 1, 90 do loot(item(3000 + i, corpse(900, 100 + i), 1)) end
  body = tick()
  local row = field(body, "rows"):match("(900,[^;]*)")
  assert(row:find("^900,%d+,%d+,90,0,1,"), row); local _, commas = row:gsub(",", ""); eq(commas, 5 + 60 * 3)
  for i = 1, 400 do loot(item(20000 + i, corpse(100000 + i, 1000 + i), 1), item(30000, corpse(100000 + i, 1000 + i), 20)) end
  body = tick()
  assert(#body < 8 * 1024 and #body > 5 * 1024, #body)
  assert(field(body, "rows"):find("^100400,") and not field(body, "rows"):find("100001,", 1, true))
  local kept = 0; for _ in pairs(ForeverLinkCharDB.lootLedger.rows) do kept = kept + 1 end
  assert(kept == 200 and #ForeverLinkCharDB.lootLedger.seen <= 200, kept)
  if arg[3] == "size" then local _, n = field(body, "rows"):gsub(";", ""); io.write("full loot ledger: ", #body, " bytes, ", n + 1, " creatures\n") end
  -- An old client without these functions, or one that fails, records nothing.
  GetLootSourceInfo = function() error("restricted") end; loot(item(1, corpse(5, 1), 1))
  GetLootSourceInfo = nil; loot(item(1, corpse(5, 2), 1))
  GetNumLootItems = nil; loot(); body = tick()
  eq(body, "false")
  return
end
-- What a vendor sells, from the window the player opened.
if scenario == "vendors" or scenario == "vendors-old-api" then
  local secret = {}
  function issecretvalue(v) return v == secret end
  local npc, vendorName, slots, filter, combat, calls, ruled = 700, "Fixture | Trader; Oak", {}, 1, false, {}, false
  LE_LOOT_FILTER_ALL = 1
  Enum = Enum or {}; Enum.GameRule = { MerchantFilterDisabled = 77 }
  C_GameRules = { IsGameRuleActive = function(rule) return rule == 77 and ruled end }
  GetMerchantFilter = function() return filter end
  -- The addon never buys, sells, turns a page or touches the filter.
  for _, name in ipairs({ "SetMerchantFilter", "ResetSetMerchantFilter", "BuyMerchantItem", "PickupMerchantItem", "MerchantNextPageButton_OnClick", "BuybackItem" }) do
    _G[name] = function() calls[#calls + 1] = name end
  end
  hooksecurefunc = function(name, fn) local old = _G[name]; _G[name] = function(...) if old then old(...) end fn(...) end end
  InCombatLockdown = function() return combat end
  UnitGUID = function(unit) if unit == "npc" then return type(npc) == "number" and ("Creature-0-1465-0-2105-%d-0000ABCD"):format(npc) or npc end return "Player-1-ABC" end
  local unitName = UnitName
  UnitName = function(unit) if unit == "npc" then return vendorName end return unitName(unit) end
  GetMerchantNumItems = function() return #slots end
  GetMerchantItemID = function(i) return slots[i].id end
  GetMerchantItemLink = function(i) return slots[i].id and slots[i].name and "|Hitem:" .. tostring(slots[i].id) .. "::|h[x]|h" or nil end
  GetMerchantItemCostInfo = function(i) return #(slots[i].cost or {}) end
  GetMerchantItemCostItem = function(i, j)
    local cost = (slots[i].cost or {})[j]
    if cost then return 1, cost[3], cost[1] and "|H" .. cost[1] .. ":" .. cost[2] .. "::|h[y]|h" or nil, "y" end
  end
  local function value(slot, key, default) if slot[key] == nil then return default end return slot[key] end
  if scenario == "vendors" then
    C_MerchantFrame = { GetItemInfo = function(i)
      local s = slots[i]
      return { name = s.name, texture = 1, price = value(s, "price", 0), stackCount = value(s, "stack", 1), numAvailable = value(s, "stock", -1), isPurchasable = value(s, "buy", true),
        isUsable = value(s, "use", true), hasExtendedCost = value(s, "extended", s.cost ~= nil), currencyID = s.currency }
    end }
  else
    GetMerchantItemInfo = function(i)
      local s = slots[i]
      return s.name, 1, value(s, "price", 0), value(s, "stack", 1), value(s, "stock", -1), value(s, "buy", true), value(s, "use", true), value(s, "extended", s.cost ~= nil), s.currency
    end
  end
  C_Item = C_Item or {}
  C_Item.GetItemInfoInstant = function(id) return id, "", "", "", 1, id >= 9000 and id < 9100 and 9 or 0 end
  local s = ledgerSession("vendors")
  local function eq(a, b) if a ~= b then error("got " .. tostring(a) .. ", expected " .. tostring(b), 2) end end
  -- Run timers only for the given number of steps: the window stays open meanwhile.
  local function settle() drain() end
  local function open() fire("MERCHANT_SHOW"); settle() end
  local function close() fire("MERCHANT_CLOSED") end
  local function tick(seconds)
    s.clear()
    for _ = 1, (seconds or 15) / 15 do now = now + 15; for _, fn in ipairs(s.ticks) do fn() end end
    drain()
    local sent = s.sent()
    return sent[#sent], #sent
  end
  local function row(body, id) return body and body:match("%[" .. id .. ",[^%]]*%]") end
  local goods = {
    { id = 159, name = "Fixture Water", price = 25, stack = 5 },
    { id = 9001, name = "Schematic: Fixture, \"Gadget\"", cost = { { "currency", 3402, 40 } }, stock = 1, use = false },
    { id = 4306, name = "Fixture Silk", price = 1200, stock = 3, cost = { { "item", 2589, 10 }, { "currency", 3402, 2 } }, buy = false },
    { currency = 3402, name = "Merchant's Favor", price = 100 },
  }
  local cells = "159,5,25;9001,,0,1,1,1,3402,40;4306,,1200,3,2,2,2589,10,1,3402,2;3402,,100,,8"
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  local start = now
  s.login(); eq(#s.sent(), 0); eq(tick(600), nil)
  slots = goods
  open()
  eq(#s.sent(), 0)
  local at = now
  local body = tick()
  local want = '[700,' .. at .. ',0,4,1,'
  assert(body and body:find(want, 1, true), body)
  assert(body:find(',"Fixture   Trader  Oak",', 1, true), body)
  assert(body:find('"' .. cells .. '","9001 Schematic: Fixture   Gadget ;4306 Fixture Silk"]', 1, true), body)
  assert(body:find('"since":' .. start, 1, true) and body:find('"skipped":0', 1, true) and not body:find('"more"', 1, true), body)
  assert(not body:find("Creature", 1, true) and not body:find("Player", 1, true))
  if arg[3] == "capture" then
    s.addon.sendHintUse({ { 20000, "off", 1, 0 }, { 20000, "wipe", 2, 1 } }) -- what Hints.lua sends
    s.capture(); return
  end
  -- The same list is not sent again, by the clock, by an event or by another visit.
  eq(tick(1200), nil); fire("MERCHANT_UPDATE"); settle(); eq(tick(600), nil)
  close(); open(); eq(tick(600), nil)
  -- A list that got lost is written again by /flk sync, once.
  s.clear(); SlashCmdList.FOREVERLINK("sync"); drain()
  eq(#s.sent(), 1); assert(s.sent()[1]:find(cells, 1, true), s.sent()[1]); eq(tick(600), nil)
  -- A change waits for the interval and for the end of combat.
  goods[1].price = 30; fire("MERCHANT_UPDATE"); settle()
  combat = true; eq(tick(600), nil); combat = false
  body = tick(); assert(body:find("159,5,30;", 1, true), body)
  goods[1].price = 35; fire("MERCHANT_UPDATE"); settle(); eq(tick(150), nil)
  body = tick(300); assert(body:find("159,5,35;", 1, true), body)
  close()
  -- Item data arrive after the window opens: nothing of the unfinished read is sent while it loads.
  npc, vendorName = 701, "Late Trader"
  slots = { { id = 160, name = nil, price = 5 }, { id = nil, name = nil, price = 7 } }
  fire("MERCHANT_SHOW"); for _ = 1, #timers do table.remove(timers, 1)() end
  s.clear(); now = now + 600; for _, fn in ipairs(s.ticks) do fn() end; eq(#s.sent(), 0)
  eq(ForeverLinkCharDB.vendors.rows[701].full, nil)
  slots[1].name, slots[2].id, slots[2].name = "One", 161, "Two"
  timers = {}; fire("MERCHANT_CLOSED"); fire("MERCHANT_SHOW"); fire("ITEM_DATA_LOAD_RESULT", 161, true); settle()
  body = tick(600); assert(row(body, 701):find(',0,2,0,', 1, true) and row(body, 701):find('"160,,5;161,,7"', 1, true), body)
  close()
  -- The client never gives one item: the list is marked incomplete.
  npc = 702; slots = { { id = 160, name = "One" }, { id = secret, name = secret, price = secret } }
  open(); body = tick(600); assert(row(body, 702):find(',2,2,0,', 1, true) and row(body, 702):find('"160,,0"', 1, true), row(body, 702))
  close()
  -- An unreadable price or cost marks its slot only.
  npc = 703; slots = { { id = 170, name = "One", price = secret }, { id = 171, name = "Two", cost = { { nil, 1, 5 } } }, { id = 172, name = "Three", extended = secret } }
  open(); body = tick(600); assert(row(body, 703):find('"170,,,,4;171,,0,,4;172,,0,,4"', 1, true), row(body, 703))
  close()
  -- The class filter hides items: marked, and the last complete list stays beside it.
  npc, vendorName, slots, filter = 700, "Trader", { goods[1] }, 4
  open(); body = tick(600)
  assert(row(body, 700):find('159,5,35"', 1, true) and body:find('[700,' .. at, 1, true) == nil, body)
  local full, part = 0, 0
  for state in body:gmatch("%[700,%d+,(%d),") do if state == "0" then full = full + 1 elseif state == "1" then part = part + 1 end end
  assert(full == 1 and part == 1, body)
  -- Everything is shown again: only the complete list is left.
  slots, filter = goods, 1; SetMerchantFilter(1); settle()
  calls = {}
  eq(ForeverLinkCharDB.vendors.rows[700].part, nil); body = tick(600)
  assert(row(body, 700):find(',0,4,1,', 1, true) and not body:find("%[700,%d+,1,"), body)
  close()
  -- A hidden filter is not "all". A client without the filter shows everything.
  npc = 704; slots = { { id = 180, name = "One" } }; filter = secret; open(); body = tick(600); assert(row(body, 704):find(',1,1,0,', 1, true), row(body, 704)); close()
  npc = 705; filter = 4; ruled = true; open(); body = tick(600); assert(row(body, 705):find(',0,1,0,', 1, true), row(body, 705)); close()
  ruled, filter = false, 1
  -- A window without a vendor's ID stores no list, and the record says that one was left out.
  npc = "GameObject-0-1-0-2-500-0000000001"; open(); body = tick(600); assert(body:find('"skipped":1', 1, true), body); close()
  npc = secret; open(); close(); body = tick(600); assert(body:find('"skipped":2', 1, true), body)
  -- /reload with the window open sends the list. The next login repeats it once.
  npc = 706; slots = { { id = 190, name = "One" } }; open(); s.clear(); fire("PLAYER_LOGOUT"); drain()
  assert(row(s.sent()[1], 706)); s.login(); drain(); eq(#s.sent(), 1); eq(tick(600), nil)
  -- Many vendors: the record stays small, names what it left out, and keeps vendors with recipes or other costs.
  for i = 1, 90 do
    npc, slots = 1000 + i, {}
    for j = 1, 20 do slots[j] = { id = 30000 + i * 20 + j, name = "Item", price = 12345 } end
    if i <= 5 then slots[1] = goods[2] end
    open(); close(); now = now + 5
  end
  body = tick(15); if not body then body = tick(300) end
  assert(#body < 8 * 1024 and #body > 5 * 1024, #body)
  assert(row(body, 1001) and row(body, 1005) and row(body, 1090) and not row(body, 1006), "wrong vendors first")
  -- What had no room follows in later records, five minutes apart, and then it is quiet again.
  local arrived, records = {}, 1
  local first = body
  while body do
    for id in body:gmatch("%[(%d+),%d+,%d,%d+,%d,") do arrived[tonumber(id)] = true end
    local count; body, count = tick(300); records = records + (count or 0)
  end
  for id in pairs(ForeverLinkCharDB.vendors.rows) do assert(arrived[id], "never sent " .. id) end
  assert(records <= 7, records); eq(tick(1200), nil)
  body = first
  local more = body:match('"more":%[([%d,]+)%]'); assert(("," .. more .. ","):find(",1006,", 1, true), body:sub(1, 400))
  local kept = 0; for _ in pairs(ForeverLinkCharDB.vendors.rows) do kept = kept + 1 end
  eq(kept, 60); assert(ForeverLinkCharDB.vendors.rows[1001] and ForeverLinkCharDB.vendors.rows[700])
  -- One huge vendor is cut and says so.
  npc, slots = 2000, {}
  for j = 1, 600 do slots[j] = { id = 200000 + j, name = "Item", price = 12345 } end
  open(); body = tick(600); assert(row(body, 2000):find(",2,600,0,", 1, true) and #body < 8 * 1024, #body); close()
  if arg[3] == "size" then
    ForeverLinkDB, ForeverLinkCharDB = {}, {}; s.login()
    npc, slots = 3000, {}
    for j = 1, 20 do slots[j] = { id = 230000 + j, name = "Schematic: Fixture Gadget " .. j, price = 0, cost = { { "currency", 3402, 40 } } } end
    open(); local special = #tick(600)
    npc, slots = 3001, {}
    ForeverLinkDB, ForeverLinkCharDB = {}, {}; close(); s.login()
    for j = 1, 20 do slots[j] = { id = 2300 + j, name = "Item", price = 1250 } end
    open(); io.write("vendor record: 20 plain items ", #tick(600), " bytes, 20 schematics for a currency ", special, " bytes, full ", #body, " bytes\n")
  end
  -- An old client without these functions, or one that fails, records nothing and breaks nothing.
  local before = #ForeverLinkCharDB.vendors.rows
  C_MerchantFrame, GetMerchantItemInfo = { GetItemInfo = function() error("restricted") end }, nil
  npc = 4000; open(); close(); eq(ForeverLinkCharDB.vendors.rows[4000], nil)
  C_MerchantFrame, GetMerchantNumItems, GetMerchantItemID, GetMerchantItemLink, GetMerchantFilter = nil, nil, nil, nil, nil
  open(); close(); eq(ForeverLinkCharDB.vendors.rows[4000], nil)
  eq(#calls, 0)
  return
end
-- Gear in the scanned auction list, with the stats of each random suffix. All items are invented.
if scenario == "gear-listings" or scenario == "gear-quick" or scenario == "gear-resume" or scenario == "gear-load" then
  local quick, resume, loading = scenario == "gear-quick", scenario == "gear-resume", scenario == "gear-load"
  local secret, combat, forbidden, rows, level = {}, false, 0, {}, 40
  function issecretvalue(v) return v == secret end
  InCombatLockdown = function() return combat end
  UnitLevel = function() return level end
  ITEM_MOD_INTELLECT_SHORT, ITEM_MOD_STAMINA_SHORT, ITEM_MOD_SPELL_POWER_SHORT, ITEM_MOD_HIT_RATING = "Intellect", "Stamina", "Spell Power", "Improves hit rating by %s."
  ITEM_SPELL_TRIGGER_ONEQUIP = "Equip:"
  Enum = Enum or {}
  Enum.TooltipDataLineType = { ItemEnchantmentPermanent = 15, EquipSlot = 21, UsageRequirement = 43, ItemSpellTriggerOnUse = 44, ItemSpellTriggerOnEquip = 45 }
  Enum.TooltipDataUsageRequirementType = { RaceClass = 0, Level = 5 }
  local fire14, fire27 = "Equip: Increases damage done by Fire spells and effects by up to 14.", "+27 Fire Spell Damage"
  -- id: name, place, class, subclass, item level, required level, stats of the client's function, tooltip lines
  local items = {
    [50001] = { "Fixture Staff", "INVTYPE_2HWEAPON", 2, 10, 42, 37, { INTELLECT = 10, SPELL_POWER = 20, DAMAGE_PER_SECOND = 30.25 }, { "+10 Intellect" } },
    [50002] = { "Fixture Dagger", "INVTYPE_WEAPON", 2, 15, 40, 35, { DAMAGE_PER_SECOND = 25 }, {} },
    [50003] = { "Fixture Orb", "INVTYPE_HOLDABLE", 4, 0, 38, 33, { INTELLECT = 6 }, { "+6 Intellect", fire14 } },
    [50004] = { "Fixture Robe", "INVTYPE_ROBE", 4, 1, 40, 35, { STAMINA = 5 }, { "+5 Stamina", "Equip: Improves hit rating by 8." } },
    [50005] = { "Fixture Plate", "INVTYPE_CHEST", 4, 4, 40, 35, { STAMINA = 30 }, { "+30 Stamina" }, plate = true },
    [50006] = { "Fixture Sword", "INVTYPE_WEAPON", 2, 7, 60, 55, { DAMAGE_PER_SECOND = 50 }, {} },
    [50007] = { "Fixture Slow Ring", "INVTYPE_FINGER", 4, 0, 40, 35, { STAMINA = 3 }, { "+3 Stamina" }, wait = 2 },
    [50008] = { "Fixture Lost Ring", "INVTYPE_FINGER", 4, 0, 40, 35, {}, {}, wait = 1e9 },
    [50009] = { "Fixture Class Hood", "INVTYPE_HEAD", 4, 1, 40, 35, { STAMINA = 9 }, { "+9 Stamina" }, class = true },
    [50010] = { "Fixture Cloth", "", 7, 5, 1, 0, {}, {} },
    [50011] = { "Fixture Hood", "INVTYPE_HEAD", 4, 1, 30, 25, { STAMINA = 4 }, { "+4 Stamina" } },
  }
  -- The client's stats function leaves the suffix out. Only the tooltip names it.
  local suffixes = { [101] = { "of Fixture Wrath", { fire27 } }, [102] = { "of the Fixture Eagle", { "+7 Intellect", "+7 Stamina" } } }
  local reads, loads = {}, {}
  local function parts(link)
    if type(link) == "number" then return link, 0 end
    local id, suffix = link:match("item:(%d+):[^:]*:[^:]*:[^:]*:[^:]*:[^:]*:(%-?%d*)")
    return tonumber(id or link:match("item:(%d+)")), tonumber(suffix) or 0
  end
  local function named(id, suffix) return items[id][1] .. (suffixes[suffix] and " " .. suffixes[suffix][1] or "") end
  local function link(id, suffix, unique, enchant)
    return ("|cffffffff|Hitem:%d:%s:::::%s:%d:40:63|h[%s]|h|r"):format(id, enchant or "", suffix or "", unique or 0, named(id, suffix))
  end
  C_Item.GetItemInfoInstant = function(id) id = parts(id); local i = items[id]; if i then return id, "", "", i[2], 1, i[3], i[4] end end
  C_Item.GetItemInfo = function(item)
    local id = parts(item); local i = items[id]
    if not i then return end
    reads[id] = (reads[id] or 0) + 1
    if reads[id] <= (i.wait or 0) then return end
    return i[1], nil, 2, i[5], i[6], "", "", 1, i[2], 1, 1, i[3], i[4], 2, 0
  end
  C_Item.RequestLoadItemDataByID = function(id) loads[id] = (loads[id] or 0) + 1 end
  C_Item.GetDetailedItemLevelInfo = nil
  C_Item.GetItemStats = function(item)
    local out = {}
    for stat, value in pairs(items[(parts(item))][7]) do out["ITEM_MOD_" .. stat .. "_SHORT"] = value end
    if (parts(item)) == 50004 then out.ITEM_MOD_HIT_RATING_SHORT = 8 end
    return out
  end
  local function tooltip(id, suffix, enchanted)
    local i = items[id]
    if reads[id] and reads[id] < (i.wait or 0) then return end
    local out = { { type = 22, leftText = named(id, suffix) }, { type = 21, leftText = "Slot", rightText = "Type", isValidInvSlot = true, isValidItemType = not i.plate } }
    local function add(text) out[#out + 1] = { type = text:find("^Equip:") and 45 or 0, leftText = text } end
    for _, text in ipairs(i[8]) do add(text) end
    for _, text in ipairs(suffixes[suffix] and suffixes[suffix][2] or {}) do add("|cff00ff00" .. text .. "|r") end
    if enchanted then out[#out + 1] = { type = 15, leftText = "+50 Intellect" } end
    if i.class then out[#out + 1] = { type = 43, requirementType = 0, leftText = "Classes: Other", leftColor = { r = 1, g = 0.125, b = 0.125 } } end
    return { lines = out }
  end
  C_TooltipInfo = {
    GetHyperlink = function(text) local id, suffix = parts(text); return tooltip(id, suffix, text:find("item:%d+:%d") ~= nil) end,
    GetItemKey = function(id, _, suffix) local data = tooltip(id, suffix); if data then data.hyperlink = link(id, suffix) end return data end,
  }
  local worn = { [16] = link(50001, nil, 5, 2504), [1] = link(50011) }
  GetInventoryItemLink = function(_, slot) return worn[slot] end
  GetInventoryItemID = function(_, slot) return worn[slot] and (parts(worn[slot])) end
  local bag = { link(50003) }
  C_Container = { GetContainerNumSlots = function(id) return id == 0 and 4 or 0 end, GetContainerNumFreeSlots = function(id) return id == 0 and 4 - #bag or 0, 0 end,
    GetContainerItemInfo = function(id, slot) local l = id == 0 and bag[slot]; if l then return { itemID = (parts(l)), stackCount = 1, hyperlink = l } end end }
  local function no() forbidden = forbidden + 1 end
  local bus = {}
  C_AuctionHouse = { ReplicateItems = no, SendSearchQuery = no, SendBrowseQuery = no, RequestMoreBrowseResults = no, PlaceBid = no, StartCommoditiesPurchase = no,
    QueryOwnedAuctions = function() end, GetNumOwnedAuctions = function() return 0 end,
    GetNumReplicateItems = function() return quick and 0 or #rows end,
    GetReplicateItemInfo = function(i)
      local r = rows[i + 1]
      return "Fixture", nil, r.count or 1, nil, r.usable, nil, nil, nil, nil, r.price, nil, "PrivateBidder", nil, "PrivateSeller", "PrivateSeller-Full", nil, r.id, not r.cold
    end,
    GetReplicateItemLink = function(i)
      local r = rows[i + 1]
      if not r or r.nolink then return end
      if r.cold then r.cold = r.cold - 1; if r.cold >= 0 then return end end
      return r.maker and (link(r.id, r.suffix, i):gsub("|h%[", ":Player-1-0ABCDEF0|h[", 1)) or link(r.id, r.suffix, i)
    end }
  Auctionator = { IncrementalScan = { Events = { ScanComplete = "done" } }, EventBus = { Register = function(_, l) bus[#bus + 1] = l end } }
  local s = ledgerSession("gearListings")
  local function eq(a, b) if a ~= b then error("got " .. tostring(a) .. ", expected " .. tostring(b), 2) end end
  local function place(neutral)
    GetRealZoneText = function() return neutral and "Tanaris" or "Elwynn Forest" end
    C_Map.GetBestMapForUnit = function() return neutral and 1446 or 1429 end
  end
  local function begin()
    if quick then
      local list = {}
      for i, r in ipairs(rows) do list[i] = { itemKey = { itemID = r.id, itemLevel = items[r.id][5], itemSuffix = r.suffix or 0 }, minPrice = r.price, totalQuantity = r.count or 1, private = "PrivateSeller" } end
      for _, l in ipairs(bus) do l:ReceiveEvent("done", list) end
    else fire("REPLICATE_ITEM_LIST_UPDATE") end
  end
  local function scan(neutral)
    now = now + 1000; s.clear(); place(neutral)
    fire("AUCTION_HOUSE_SHOW"); drain(); begin()
  end
  local function sent() local out = s.sent(); eq(forbidden, 0); return out[#out], #out end
  local function field(body, name) return body and (body:match('"' .. name .. '":"([^"]*)"') or body:match('"' .. name .. '":(%-?[%d]+)')) end
  local function row(body, id, suffix) for r in (field(body, "rows") or ""):gmatch("[^;]+") do if r:find("^" .. id .. "," .. (suffix or 0) .. ",") then return r end end end
  -- Stats by name, because the numbers of a record's own lists depend on what else is in it.
  local function stats(body, r)
    local names, texts, out = {}, {}, {}
    for n in field(body, "stats"):gmatch("[^,]+") do names[#names + 1] = n end
    for t in (body:match('"texts":%[(.-)%]') or ""):gmatch('"([^"]*)"') do texts[#texts + 1] = t end
    local amounts, effects = r:match("([^,]*),([^,]*)$")
    for i, v in amounts:gmatch("(%d+):(%S+)") do out[#out + 1] = names[tonumber(i)] .. " " .. v end
    for e in effects:gmatch("%S+") do local i, v = e:match("^(%d+)=?(.*)$"); out[#out + 1] = (texts[tonumber(i)]:gsub("#", v)) end
    return table.concat(out, "|")
  end
  ForeverLinkDB, ForeverLinkCharDB = {}, { bankGear = { (link(50002, 102):gsub("|h%[", ":Player-1-0ABCDEF0|h[", 1)) } }
  s.login(); eq(#s.sent(), 0)
  -- Links that an addon before 0.4.80 saved lose the crafter at login.
  assert(#ForeverLinkCharDB.bankGear == 1 and not ForeverLinkCharDB.bankGear[1]:find("Player-", 1, true), ForeverLinkCharDB.bankGear[1])
  rows = {
    { id = 50002, suffix = 101, price = 90000 }, { id = 50002, suffix = 101, price = 70000 }, { id = 50002, suffix = 102, price = 40000 },
    { id = 50002, price = 80000 }, -- the plain dagger costs more than the same dagger with a suffix, but two one-handers can be worn
    { id = 50003, price = 30000 }, { id = 50004, price = 20000 }, { id = 50005, price = 10, usable = false }, { id = 50006, price = 10, usable = false },
    { id = 50007, price = 500 }, { id = 50008, price = 500 }, { id = 50009, price = 10 }, { id = 50010, price = 5, count = 20 },
    { id = 50011, price = 10 }, -- the same hood is worn
  }
  if resume then
    local function state() local out = s.sent("gearReading"); return out[#out], #out end
    local function has(text) local body = state(); assert(body and body:find(text, 1, true), text .. " missing in " .. tostring(body)) end
    local function run(count) for _ = 1, count do if timers[1] then table.remove(timers, 1)() end end end
    local function reload(kind, then_)
      fire("PLAYER_LOGOUT")
      local left, partial = state(), sent()
      s.savedRows = {}; for i, line in ipairs(ForeverLinkCharDB.gearReading.rows) do s.savedRows[i] = line end
      if then_ then then_() end
      combat = false; s.enter(kind == "reload")
      return left, partial
    end
    s.enter = function(reloading)
      for _, list in ipairs({ handlers, bus }) do for i = #list, 1, -1 do list[i] = nil end end
      s.clear(); timers, s.ticks = {}, {}
      assert(loadfile(path))("ForeverLink", {})
      fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", not reloading, reloading == true); drain()
    end
    -- Not loaded by the client before the /reload. The rest of the scan is read after it.
    items[50007].wait = 1e9
    rows = { { id = 50002, suffix = 101, price = 210000, count = 3 }, { id = 50003, price = 30000, maker = true }, { id = 50007, price = 500, maker = true }, { id = 50010, price = 5 } }
    scan(); run(4); has('"state":"reading"'); eq(select(2, state()), 1)
    local scanned = field(state(), "at")
    -- The client has the item after the /reload. The same scan is complete, and nothing was asked of the auction house.
    local left, partial = reload("reload", function() items[50007].wait = 0 end)
    -- The saved list must not name who crafted an item.
    assert(#s.savedRows > 0); for _, line in ipairs(s.savedRows) do assert(not line:find("Player-", 1, true), line) end
    assert(left:find('"kept":1', 1, true) and left:find('"state":"left"', 1, true), left)
    eq(field(partial, "unread"), "1"); eq(row(partial, 50007), nil)
    local whole, count = sent()
    eq(count, 1); eq(field(whole, "unread"), "0"); eq(field(whole, "at"), scanned)
    assert(row(whole, 50007) and row(whole, 50002, 101):find("^50002,101,70000,3,") and row(whole, 50003), field(whole, "rows"))
    assert(s.sent("gearReading")[1]:find('"reason":"reload"', 1, true), s.sent("gearReading")[1]); has('"state":"done"')
    eq(#ForeverLinkCharDB.gearReading.rows, 0)
    if arg[3] == "capture" then s.capture(); return end
    -- Nothing is left to do or to say at the next login.
    fire("PLAYER_LOGOUT"); s.enter(false); eq(#s.sent(), 0); eq(#s.sent("gearReading"), 0)
    -- Combat pauses the work. A long fight is reported once, and so is going on.
    scan(); combat = true; run(30); eq(#s.sent(), 0); has('"state":"paused"'); has('"reason":"combat"'); eq(select(2, state()), 2)
    combat = false; drain(); eq(select(2, sent()), 1); has('"state":"done"'); eq(select(2, state()), 4)
    -- A short fight is not worth a message.
    scan(); combat = true; run(4); combat = false; drain(); eq(select(2, state()), 2)
    -- Logging out in combat keeps the list too, and the next login says that it was a logout.
    items[50007].wait = 1e9; scan(); combat = true; run(3); reload("login")
    assert(s.sent("gearReading")[1]:find('"reason":"logout"', 1, true), s.sent("gearReading")[1])
    -- An item that never loads ends the reading, with the scan's time and the count.
    has('"state":"done"'); eq(field(sent(), "unread"), "1"); items[50007].wait = 0
    -- A scan older than a day is not taken up again, and another character's list never is.
    scan(); run(2); fire("PLAYER_LOGOUT"); now = now + 90000; s.enter(false); eq(#s.sent(), 0); eq(#ForeverLinkCharDB.gearReading.rows, 0)
    scan(); run(2); fire("PLAYER_LOGOUT"); ForeverLinkCharDB.gearReading.owner = "Other-Fixture"; s.enter(false); eq(#s.sent(), 0)
    -- The window closed before half the list was read.
    rows = {}; for i = 1, 1000 do rows[i] = { id = 50010, price = 5 } end; rows[2] = { id = 50003, price = 30000 }
    scan(); run(1); local size = C_AuctionHouse.GetNumReplicateItems
    C_AuctionHouse.GetNumReplicateItems = function() return 0 end
    fire("AUCTION_HOUSE_CLOSED"); drain(); C_AuctionHouse.GetNumReplicateItems = size
    eq(#s.sent(), 0); has('"state":"lost"'); has('"reason":"closed"'); has('"part":25')
    -- A busy house is taken up in slices too.
    rows = {}
    for i = 1, 3000 do items[70000 + i] = { "Fixture Part " .. i, "INVTYPE_HEAD", 4, 1, 30, 30, { STAMINA = i % 13 + 1 }, {} }; rows[i] = { id = 70000 + i, price = 1000 + i } end
    scan(); run(14); fire("PLAYER_LOGOUT")
    for i = #handlers, 1, -1 do handlers[i] = nil end
    local kinds, most = 0, 0
    local instant = C_Item.GetItemInfoInstant
    C_Item.GetItemInfoInstant = function(...) kinds = kinds + 1; return instant(...) end
    if #ForeverLinkCharDB.gearReading.rows == 0 then -- everything was loaded, so the logout itself finished it
      ForeverLinkCharDB.gearReading.state, ForeverLinkCharDB.gearReading.at = "left", now
      for i = 1, 3000 do ForeverLinkCharDB.gearReading.rows[i] = ("%d %d 1   %s"):format(70000 + i, 1000 + i, link(70000 + i)) end
    end
    s.clear(); timers = {}; assert(loadfile(path))("ForeverLink", {})
    fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", false, true)
    while timers[1] do kinds = 0; table.remove(timers, 1)(); most = math.max(most, kinds) end
    eq(field(sent(), "seen"), "3000"); assert(most <= 150, most .. " rows in one frame")
    -- An error is reported as one, and is not tried again at each login.
    rows = { { id = 50003, price = 30000 } }
    local make, own = CreateFrame, nil
    CreateFrame = function(...) local f = make(...); own = own or f; return f end
    s.login(); CreateFrame = make
    local real = own.gearRecord; own.gearRecord = function() error("fixture") end
    scan(); drain(); has('"state":"failed"'); own.gearRecord = real
    fire("PLAYER_LOGOUT"); s.enter(false); eq(#s.sent(), 0)
    eq(forbidden, 0)
    return
  end
  if loading then
    -- A client with a clock that loads item data over time. It takes no new request while `most` are open and says
    -- nothing about the ones it dropped. Which of these a real client does is not known, so every case has to end well.
    local function client(o)
      local clock, queue, cached, open, waiting, stats = 0, {}, {}, 0, {}, { asks = 0, most = 0, frame = 0, dropped = 0 }
      local function at(delay, fn) queue[#queue + 1] = { clock + math.max(delay, 0.016), fn } end
      local function request(id)
        stats.asks, stats.now = stats.asks + 1, stats.now + 1
        if cached[id] or waiting[id] then return end
        if open >= (o.most or math.huge) then stats.dropped = stats.dropped + 1; return end
        open, waiting[id] = open + 1, true
        o.free = math.max(o.free or 0, clock) + 1 / o.rate
        at(o.free - clock + 0.1, function()
          open, waiting[id] = open - 1, nil
          if o.silent and o.silent(id) then return end
          local ok = not (o.refused and o.refused(id))
          cached[id] = ok or nil
          fire("ITEM_DATA_LOAD_RESULT", id, ok)
          if o.notify then fire("REPLICATE_ITEM_LIST_UPDATE") end
        end)
      end
      local after, info, ask, isCached, stop = C_Timer.After, C_Item.GetItemInfo, C_Item.RequestLoadItemDataByID, C_Item.IsItemDataCachedByID, debugprofilestop
      debugprofilestop = function() return 0 end
      GetTime = function() return clock end
      C_Item.RequestLoadItemDataByID = request
      C_Item.IsItemDataCachedByID = function(id) return cached[id] == true end
      C_Item.GetItemInfo = function(item)
        local id = parts(item)
        if not cached[id] then if o.implicit then request(id) end return end
        return info(item)
      end
      local list, count = {}, o.count or 6000
      for i = 1, count do
        local id = 80000 + i
        items[id] = { "Fixture Load " .. i, "INVTYPE_HEAD", 4, 1, 30, 30, { STAMINA = i % 13 + 1 }, {} }
        list[i] = { id = id, price = 1000 + i, late = o.late and i % o.late == 0 }
      end
      for _, id in ipairs({ 50001, 50011, 50003, 50002 }) do cached[id] = true end
      rows, stats.now = list, 0
      s.login() -- the addon keeps the function that reads an item from its start
      C_Timer.After = at
      local real, realInfo = C_AuctionHouse.GetReplicateItemLink, C_AuctionHouse.GetReplicateItemInfo
      C_AuctionHouse.GetReplicateItemInfo = function(i)
        if o.closes and clock >= o.closes then return end
        return realInfo(i)
      end
      C_AuctionHouse.GetReplicateItemLink = function(i)
        local r = rows[i + 1]
        if o.closes and clock >= o.closes or r and r.late and (o.nolink or not cached[r.id]) then return end
        return real(i)
      end
      now = now + 1000; s.clear(); place(false)
      fire("AUCTION_HOUSE_SHOW"); begin()
      local body
      while not body and queue[1] and clock < 3600 do
        local first = 1
        for i = 2, #queue do if queue[i][1] < queue[first][1] then first = i end end
        local job = table.remove(queue, first)
        if o.notify then now = now + math.floor(math.max(clock, job[1])) - math.floor(clock) end
        clock, stats.now = math.max(clock, job[1]), 0
        job[2]()
        stats.frame, stats.most = math.max(stats.frame, stats.now), math.max(stats.most, open)
        if o.logout and clock >= o.logout then o.logout = nil; fire("PLAYER_LOGOUT") end
        body = sent()
      end
      stats.seconds, stats.unread, stats.seen = math.floor(clock), tonumber(field(body, "unread")), tonumber(field(body, "seen"))
      stats.why, stats.load = field(body, "why"), field(body, "load")
      C_Timer.After, C_Item.GetItemInfo, C_Item.RequestLoadItemDataByID, C_Item.IsItemDataCachedByID, debugprofilestop = after, info, ask, isCached, stop
      C_AuctionHouse.GetReplicateItemLink, C_AuctionHouse.GetReplicateItemInfo = real, realInfo
      fire("AUCTION_HOUSE_CLOSED"); timers = {}
      return stats
    end
    local cases = {
      { "drops, asked only on request", { most = 100, rate = 200 }, 0 },
      { "drops, every read asks", { most = 100, rate = 200, implicit = true }, 0 },
      { "drops most", { most = 30, rate = 50 }, 0 },
      { "slow, keeps every request", { rate = 40 }, 0 },
      { "slow, every read asks", { rate = 40, implicit = true }, 0 },
      { "slow, links late", { rate = 40, late = 3 }, 0 },
      -- The game repeats the notification of the list for items that load after the list was read.
      { "slow, the list is announced again", { rate = 40, late = 3, notify = true }, 0 },
      { "far too slow", { rate = 5 }, nil, "^time:%d+$" },
      { "some never answered", { rate = 200, silent = function(id) return id % 100 == 0 end }, 60, "^silent:60$" },
      { "some refused", { rate = 200, refused = function(id) return id % 100 == 0 end }, 60, "^refused:60$" },
      { "loaded without a link", { rate = 200, count = 600, late = 10, nolink = true }, 60, "^nolink:60$" },
      { "window closes before the links", { rate = 40, count = 3000, late = 3, closes = 10 }, nil, "^list:%d+$" },
      { "logout in the middle", { rate = 40, logout = 20 }, nil, "^left:%d+$" },
    }
    for _, case in ipairs(cases) do
      local out = client(case[2])
      if arg[3] == "report" then
        io.write(("%-34s %4d s, seen %4d, unread %4d, %6d requests, %4d in one frame, %5d dropped, why %s, load %s\n"):format(case[1], out.seconds, out.seen, out.unread, out.asks, out.frame, out.dropped, tostring(out.why), tostring(out.load)))
      else
        local said = case[1] .. ": " .. tostring(out.unread) .. " unread, " .. tostring(out.why) .. ", " .. out.seconds .. " s"
        if case[3] then assert(out.unread == case[3], said) else assert(out.unread > 0, said) end
        assert(case[4] and tostring(out.why):find(case[4]) or not case[4] and out.why == nil, said)
        assert(out.seconds <= 400, said)
        assert(out.frame <= 200, said .. ", " .. out.frame .. " requests in one frame")
        assert(out.asks <= 2 * (case[2].count or 6000), said .. ", " .. out.asks .. " requests: the same list was read again")
        assert(tostring(out.load):find("^%d+,%d+,%d+,%d+$"), said .. ", load " .. tostring(out.load))
      end
    end
    eq(forbidden, 0)
    return
  end
  if quick then rows[7].usable, rows[8].usable = nil, nil; table.remove(rows, 1) end
  scan(); eq(#s.sent(), 0); fire("AUCTION_HOUSE_CLOSED"); drain()
  local body, count = sent()
  eq(count, 1); eq(field(body, "level"), "40"); eq(field(body, "quick"), quick and "1" or nil)
  -- One price per suffix, the lowest one, and the units of that suffix.
  assert(row(body, 50002, 101):find(quick and "^50002,101,70000,1,40,35,WEAPON,2,15,1," or "^50002,101,70000,2,40,35,WEAPON,2,15,1,"), row(body, 50002, 101))
  eq(stats(body, row(body, 50002, 101)), "damage_per_second 25|" .. fire27)
  eq(stats(body, row(body, 50002, 102)), "damage_per_second 25|intellect 7|stamina 7")
  eq(stats(body, row(body, 50003)), "intellect 6|" .. fire14)
  assert(row(body, 50003):find("=14$") and body:find("by up to #.", 1, true), "the number took the full stop")
  -- An effect line that only repeats the stats function is not sent again.
  eq(stats(body, row(body, 50004)), "hit_rating 8|stamina 5")
  assert(not body:find("Improves hit", 1, true) and body:find("hit_rating", 1, true), body)
  assert(row(body, 50007), "an item that loaded late was lost")
  eq(row(body, 50008), nil); eq(field(body, "unread"), "1"); assert(loads[50008] >= 2 and loads[50008] <= 7, loads[50008] .. " requests for an item that never loads")
  eq(row(body, 50005), nil); eq(row(body, 50006), nil); eq(row(body, 50009), nil); eq(row(body, 50010), nil)
  eq(row(body, 50011), nil); eq(row(body, 50002, 0), nil); eq(field(body, "beaten"), "2"); eq(field(body, "seen"), "7"); eq(field(body, "more"), "0")
  -- Worn gear without its enchant, the bags, and the bank from its last visit.
  local own = {}
  for r in field(body, "own"):gmatch("[^;]+") do own[r:match("^[^,]+")] = own[r:match("^[^,]+")] or r end
  eq(stats(body, own["16"]), "damage_per_second 30.3|intellect 10|spell_power 20")
  assert(own.b:find("^b,50003,0,,,38,33,HOLDABLE,4,0,1,") and own.k:find("^k,50002,102,"), field(body, "own"))
  assert(field(body, "ownNames"):find("Fixture Dagger of the Fixture Eagle", 1, true))
  assert(not table.concat(lines, "\n"):find("Private", 1, true), "another player's name was sent")
  if arg[3] == "capture" then s.capture(); return end
  -- The neutral auction house has its own prices, which these answers never use.
  scan(true); fire("AUCTION_HOUSE_CLOSED"); drain(); eq(sent(), nil)
  -- In combat nothing is read. The next scan replaces an unfinished one.
  combat = true; scan(); for _ = 1, 30 do if timers[1] then table.remove(timers, 1)() end end
  eq(#s.sent(), 0); combat = false; drain(); fire("AUCTION_HOUSE_CLOSED"); drain(); eq(select(2, sent()), 1)
  -- A listing without a readable link is counted, never sent as the plain item.
  if not quick then rows = { { id = 50002, nolink = true, price = 5 } }; scan(); drain(); body = sent(); eq(field(body, "rows"), ""); eq(field(body, "unread"), "1") end
  if not quick then
    -- The price is there before the item: its link comes later, and "usable" is false until then.
    rows = { { id = 50002, suffix = 101, price = 70000, cold = 2, usable = false }, { id = 50002, suffix = 101, price = 60000 }, { id = 50004, price = 20000, cold = 1, usable = false } }
    scan(); drain(); body = sent()
    assert(row(body, 50002, 101):find("^50002,101,60000,2,"), row(body, 50002, 101)); assert(row(body, 50004), "gear that loaded late was lost"); eq(field(body, "unread"), "0")
    -- A new list can take the place of the old one before the link is there. Its items never get an old price.
    rows = { { id = 50002, suffix = 101, price = 70000, cold = 9 }, { id = 50004, price = 20000 } }
    scan(); while rows[1].cold > 8 do table.remove(timers, 1)() end
    rows = { { id = 50003, price = 1 } }; drain(); body = sent()
    eq(row(body, 50003), nil); eq(row(body, 50002, 101), nil); eq(field(body, "unread"), "1")
  end
  if not quick then
    -- DungeonsForeverProf finishes the same scan first. Its batch has prices but no links, so our own read goes on for the gear.
    fire("AUCTION_HOUSE_CLOSED"); drain()
    local tickers, made, open = {}, C_Timer.NewTicker, C_AuctionHouse.GetNumReplicateItems
    C_Timer.NewTicker = function(_, fn) tickers[#tickers + 1] = fn; return { Cancel = function() end } end
    DungeonsForeverProfDB = { prof = { auctionFullScans = {} } }
    local function filler(n) rows = {}; for i = 1, n do rows[i] = { id = 50010, price = 5 } end end
    filler(5000); rows[4999] = { id = 50003, price = 30000 }
    scan(); table.remove(timers, 1)()
    DungeonsForeverProfDB.prof.auctionFullScans.house = { c = true, t = now, completedAt = now, items = { [50010] = { p = 5, q = 9, d = { { 5, 9 } } } }, ref = {} }
    now = now + 6; tickers[#tickers](); drain()
    body, count = sent(); eq(count, 1); assert(row(body, 50003), "a batch of another addon ended the read of the gear"); eq(field(body, "part"), nil)
    fire("AUCTION_HOUSE_CLOSED"); drain(); eq(select(2, sent()), 1)
    DungeonsForeverProfDB, C_Timer.NewTicker = nil, made
    -- The client repeats the notification while the list is read. That is no reason to start over.
    local reads, info = 0, C_AuctionHouse.GetReplicateItemInfo
    C_AuctionHouse.GetReplicateItemInfo = function(i) reads = reads + 1; return info(i) end
    scan(); for _ = 1, 15 do table.remove(timers, 1)(); fire("REPLICATE_ITEM_LIST_UPDATE") end
    drain(); body, count = sent(); eq(count, 1); assert(row(body, 50003)); assert(reads < 6000, "started over " .. reads)
    fire("AUCTION_HOUSE_CLOSED"); drain()
    -- Another list of the same size does start over.
    scan(); table.remove(timers, 1)(); filler(5000); rows[1] = { id = 50004, price = 20000 }; rows[4999] = { id = 50003, price = 7 }
    fire("REPLICATE_ITEM_LIST_UPDATE"); drain(); body = sent()
    assert(row(body, 50004) and row(body, 50003):find("^50003,0,7,"), "kept rows of the replaced list"); fire("AUCTION_HOUSE_CLOSED"); drain()
    C_AuctionHouse.GetReplicateItemInfo = info
    -- The window closes early: at least half a list is worth a record that says so, less is not.
    for steps, part in pairs({ [3] = "75", [1] = false }) do
      filler(1000); rows[2] = { id = 50003, price = 30000 }
      scan(); for _ = 1, steps do table.remove(timers, 1)() end
      C_AuctionHouse.GetNumReplicateItems = function() return 0 end
      fire("AUCTION_HOUSE_CLOSED"); drain(); body, count = sent()
      C_AuctionHouse.GetNumReplicateItems = open
      if part then eq(count, 1); eq(field(body, "part"), part); assert(row(body, 50003))
      else eq(count, 0); assert(table.concat(lines, "\n"):find("closed at 25%", 1, true), "no reason in the local log") end
    end
    -- With the client's clock a quick frame reads more rows.
    local clock = 0; debugprofilestop = function() return clock end
    filler(2000); scan(); table.remove(timers, 1)(); fire("REPLICATE_ITEM_LIST_UPDATE"); local left = #timers; drain(); assert(left == 1); eq(select(2, sent()), 1)
    fire("AUCTION_HOUSE_CLOSED"); drain(); debugprofilestop = nil
  end
  -- Logging out at the open auction house still sends it, without a timer.
  rows = { { id = 50003, price = 30000 } }; scan()
  for _ = 1, 40 do if timers[1] and not s.sent()[1] then local n = #timers; table.remove(timers, 1)(); if C_AuctionHouse and #timers == n and n == 1 then break end end end
  fire("PLAYER_LOGOUT"); eq(select(2, sent()), 1); fire("AUCTION_HOUSE_CLOSED"); drain()
  -- A busy house: 7,400 rows, 1,200 kinds of gear. No callback reads more than ten of them, and the record keeps to its limit.
  s.login(); rows = {}
  local places = { "INVTYPE_HEAD", "INVTYPE_LEGS", "INVTYPE_WEAPON", "INVTYPE_HOLDABLE", "INVTYPE_FINGER", "INVTYPE_WRIST" }
  for i = 1, 600 do
    items[60000 + i] = { "Fixture Piece " .. i, places[i % 6 + 1], i % 6 == 2 and 2 or 4, i % 6 == 2 and 15 or 1, 30 + i % 11, 30, { STAMINA = i % 13 + 1, INTELLECT = (i * 7) % 17 + 1, SPIRIT = (i * 5) % 19 + 1 }, {} }
  end
  for i = 1, 7400 do local k = math.floor(i / 3); rows[i] = i % 3 == 0 and { id = 60001 + k % 600, suffix = math.floor(k / 600) % 2 == 0 and 101 or 102, price = 1000 + (i * 7919) % 90000 } or { id = 50010, price = 5 } end
  local most, tips = 0, 0
  for _, name in ipairs({ "GetHyperlink", "GetItemKey" }) do local f = C_TooltipInfo[name]; C_TooltipInfo[name] = function(...) tips = tips + 1; return f(...) end end
  scan(); local steps = 0
  while timers[1] do tips = 0; table.remove(timers, 1)(); most, steps = math.max(most, tips), steps + 1; assert(steps < 20000) end
  body = sent()
  assert(most <= 10 and most > 0, most)
  assert(#body < 14 * 1024 and #body > 8 * 1024, #body)
  assert(tonumber(field(body, "more")) > 0 or arg[3] == "size", "a full record must say what it left out")
  -- Every kind of item is present, not only the first ones.
  for _, kind in ipairs({ "HEAD", "LEGS", "WEAPON", "HOLDABLE", "FINGER", "WRIST" }) do assert(field(body, "rows"):find("," .. kind .. ",", 1, true), kind) end
  if arg[3] == "size" then
    local _, n = field(body, "rows"):gsub(";", ""); local wire = 0
    for _, l in ipairs(lines) do if l:find(" recipes ", 1, true) then wire = wire + #l + 1 end end
    io.write(("gear listings: %d bytes, %d of %s listings, %s beaten, %s more, %d log bytes\n"):format(#body, n + 1, field(body, "seen"), field(body, "beaten"), field(body, "more"), wire))
  end
  -- With the client's clock, time limits a frame and not a count: a /reload soon after the scan loses nothing.
  if not quick then
    local clock, asked = 0, 0
    debugprofilestop = function() return clock end
    local real, ask, cold = C_TooltipInfo.GetHyperlink, C_Item.RequestLoadItemDataByID, {}
    C_TooltipInfo.GetHyperlink = function(...) clock = clock + 0.2; return real(...) end
    C_Item.RequestLoadItemDataByID = function(...) asked = asked + 1; return ask(...) end
    scan(); steps = 0; most = 0
    while timers[1] do local at = clock; table.remove(timers, 1)(); steps = steps + 1; most = math.max(most, clock - at) end
    body = sent(); eq(field(body, "unread"), "0"); eq(field(body, "seen"), "1200")
    assert(steps < 200, steps .. " frames"); assert(most < 4.5, most .. " ms in one frame"); eq(asked, 0)
    -- Items that load over many seconds are all read. None is asked for twice or gets a tooltip before it is there.
    for i = 1, 600 do items[60000 + i].wait = math.huge end
    local loaded = 0
    fire("AUCTION_HOUSE_CLOSED"); drain(); scan(); tips = 0
    -- Ten more are there each second: every pass finds some, over a minute in all.
    while timers[1] do for i = loaded + 1, math.min(loaded + 10, 600) do items[60000 + i].wait = 0 end; loaded = loaded + 10; table.remove(timers, 1)() end
    body = sent(); eq(field(body, "unread"), "0"); eq(field(body, "seen"), "1200")
    assert(asked > 0 and asked <= 600, asked .. " requests"); assert(tips <= 1300, tips .. " tooltips")
    C_TooltipInfo.GetHyperlink, C_Item.RequestLoadItemDataByID, debugprofilestop = real, ask, nil
    fire("AUCTION_HOUSE_CLOSED"); drain()
  end
  -- A failure names its step in the local log, once, and the next scan works again.
  rows = { { id = 50003, price = 30000 } }
  local make, own = CreateFrame, nil
  CreateFrame = function(...) local f = make(...); own = own or f; return f end
  for i = #bus, 1, -1 do bus[i] = nil end -- only the newly loaded addon listens
  s.login(); CreateFrame = make
  for name, stage in pairs({ gearOwn = "start", gearBeaten = "compare", gearRecord = "send" }) do
    local real = own[name]
    own[name] = function() error("fixture " .. name) end
    scan(); drain(); fire("AUCTION_HOUSE_CLOSED"); drain()
    own[name] = real
    local said = 0
    for _, line in ipairs(lines) do if line:find('"kind":"gearListings"', 1, true) and line:find("fixture " .. name, 1, true) and line:find('"stage":"' .. stage .. '"', 1, true) then said = said + 1 end end
    eq(said, 1); eq(#s.sent(), 0); assert(not table.concat(lines, "\n"):find("/addon", 1, true), "a local path was logged")
  end
  scan(); drain(); fire("AUCTION_HOUSE_CLOSED"); drain(); eq(select(2, sent()), 1)
  -- An old client without these functions sends nothing wrong.
  C_TooltipInfo = nil; rows = { { id = 50003, price = 30000 } }; now = now + 1000; scan(); drain()
  if not quick then body = sent(); assert(row(body, 50003):find("^50003,0,30000,1,38,33,HOLDABLE,4,0,0,"), "an unread tooltip must say so") end
  C_Item.GetItemInfoInstant = nil; GetItemInfoInstant = nil; now = now + 1000; scan(); drain(); eq(field(sent(), "rows"), "")
  return
end
-- Edges of the time and loot ledgers. Every check runs, so one failure does not hide the next.
if scenario == "ledger-edges" then
  local failed, clock, slots, dead = {}, 5000, {}, nil
  local xp, xpMax, level, money = 950, 1000, 20, 5000
  GetTime = function() return clock end
  GetServerTime = function() return now end
  UnitXP = function() return xp end
  UnitXPMax = function() return xpMax end
  UnitLevel = function() return level end
  GetMoney = function() return money end
  GetXPExhaustion = function() return nil end
  UnitIsAFK = function() return false end
  C_Spell = { GetSpellInfo = function(id) return { name = ({ [8613] = "Skinning", [921] = "Pick Pocket" })[id] or "Bolt " .. (id == 133 and "x" or "y") } end }
  GetNumLootItems = function() return #slots end
  GetLootSlotType = function(i) return slots[i].kind or 1 end
  GetLootSlotLink = function(i) return slots[i].id and "|Hitem:" .. slots[i].id .. "::|h[Fixture]|h" or nil end
  local sourceInfo = function(i) return unpack(slots[i].from or {}) end
  GetLootSourceInfo = sourceInfo
  now = math.floor(now / 3600) * 3600
  local s = ledgerSession("lootLedger")
  local function eq(name, a, b) if a ~= b then failed[#failed + 1] = name .. ": got " .. tostring(a) .. ", expected " .. tostring(b) end end
  local function field(body, name) return body and (body:match('"' .. name .. '":"([^"]*)"') or body:match('"' .. name .. '":(%-?%d+)')) end
  local function step(count) for _ = 1, count or 1 do clock, now = clock + 15, now + 15; for _, fn in ipairs(s.ticks) do fn() end end end
  local function fresh() ForeverLinkDB, ForeverLinkCharDB = {}, {}; s.login() end
  local function sent(kind) s.clear(); fire("PLAYER_LOGOUT"); drain(); local out = s.sent(kind); return out[#out] end
  local function corpse(npc, n) return ("Creature-0-1-0-2-%d-%010d"):format(npc, n) end
  local function item(id, guid) return { id = id, from = { guid, 1 } } end
  local function window(...) slots = { ... }; fire("LOOT_READY", true); fire("LOOT_OPENED", true); fire("LOOT_CLOSED"); slots = {} end
  local function cast(id) fire("UNIT_SPELLCAST_SUCCEEDED", "player", "cast", id) end
  local function wolves(body) return (field(body, "rows") or ""):match("^300,%d+,%d+,(%d+),") end

  -- The next corpse right after a gathered one or a picked pocket.
  fresh(); cast(8613); window(item(2318, corpse(300, 1))); clock = clock + 1.5; window(item(2589, corpse(300, 2)))
  eq("corpse 1.5 s after skinning", wolves(sent()), "1")
  fresh(); cast(921); window(item(5374, corpse(300, 1))); clock = clock + 1.5; window(item(2589, corpse(300, 1)))
  eq("corpse 1.5 s after a picked pocket", wolves(sent()), "1")
  -- Leather left in the corpse opens again without a cast. That is still not a looted corpse.
  fresh(); cast(8613); window(item(2318, corpse(300, 1))); clock = clock + 60; window(item(2318, corpse(300, 1)))
  eq("leftover leather", sent(), nil)
  -- A skinning cast that opened no window takes no corpse with it for good.
  fresh(); cast(8613); window(item(2589, corpse(300, 1))); clock = clock + 60; window(item(2589, corpse(300, 1)), { kind = 2, from = { corpse(300, 1), 5 } })
  eq("corpse reopened after a cast without a window", wolves(sent()), "1")
  -- Fast auto loot empties the slots between the two events.
  fresh(); slots = { item(2589, corpse(300, 1)) }; fire("LOOT_READY", true); slots = { { kind = 0 } }; fire("LOOT_OPENED", true); fire("LOOT_CLOSED")
  local body = sent(); eq("fast auto loot", wolves(body), "1"); eq("fast auto loot left out", field(body, "skipped"), "0")
  -- The next window counts again, also when the client did not report that the first one closed.
  fresh(); slots = { item(2589, corpse(300, 1)) }; fire("LOOT_READY", true); slots = { item(2589, corpse(300, 2)) }; fire("LOOT_READY", true); fire("LOOT_OPENED", true); slots = {}
  eq("window without a close", wolves(sent()), "2")

  -- Counters that start again say so.
  fresh(); window(item(2589, corpse(300, 1))); body = sent()
  local file, start = field(body, "file"), (field(body, "rows") or ""):match("^300,(%d+),")
  for i = 1, 205 do window(item(2589, corpse(1000 + i, i))) end
  s.clear(); fire("PLAYER_LOGOUT"); drain(); s.login()
  window(item(2589, corpse(300, 2))); body = sent()
  eq("the file keeps its number", field(body, "file"), file); eq("a creature dropped at 200 counts from 1", wolves(body), "1")
  eq("its counter has a later number", (tonumber((field(body, "rows") or ""):match("^300,(%d+),%d+,%d+,%d+,[01],")) or 0) > (tonumber(start) or math.huge), true)
  fresh(); window(item(2589, corpse(300, 3))); eq("a new file has a new number", field(sent(), "file") ~= file, true)

  -- A crash brings back the file of the last save. A creature first looted after that save starts a counter that is
  -- later than the lost one, or the server would take it for an old upload.
  local function copy(value)
    if type(value) ~= "table" then return value end
    local out = {}
    for k, v in pairs(value) do out[k] = copy(v) end
    return out
  end
  fresh(); for i = 1, 5 do window(item(2589, corpse(1000 + i, i))) end; sent()
  local account, character = copy(ForeverLinkDB), copy(ForeverLinkCharDB)
  for i = 6, 24 do window(item(2589, corpse(1000 + i, i))) end
  for i = 1, 10 do window(item(2589, corpse(300, i))) end
  body = sent(); eq("before the crash", wolves(body), "10")
  local function begun(body) return tonumber((field(body, "rows") or ""):match("^300,(%d+),")) or 0 end
  local lost, number = begun(body), field(body, "file")
  ForeverLinkDB, ForeverLinkCharDB = account, character; clock, now = clock + 60, now + 60; s.login()
  for i = 11, 15 do window(item(2589, corpse(300, i))) end
  body = sent(); eq("after the crash", wolves(body), "5"); eq("the same file", field(body, "file"), number)
  eq("a later counter after the crash", begun(body) > lost, true)
  -- The clock can stand still or go back. The next counter is still later.
  now = now - 7200; for i = 1, 205 do window(item(2589, corpse(2000 + i, i))) end; sent(); lost = begun(body)
  window(item(2589, corpse(300, 16))); eq("a later counter with an earlier clock", begun(sent()) > lost, true); now = now + 7200
  -- A saved file without a number cannot be told apart, so it starts again.
  fresh(); window(item(2589, corpse(301, 1))); ForeverLinkCharDB.lootLedger.file = nil; s.login(); window(item(2589, corpse(300, 2)))
  body = sent(); eq("file without a number", (field(body, "rows") or ""):find("301,") == nil and field(body, "file") ~= nil, true)
  -- LOOT_CLOSED can come before LOOT_OPENED. What was in the pocket is not what was in the corpse.
  fresh(); cast(921); slots = { item(5374, corpse(300, 1)) }; fire("LOOT_READY", true); fire("LOOT_CLOSED"); fire("LOOT_OPENED", true); fire("LOOT_CLOSED")
  eq("pocket opened after its close", sent(), nil)
  clock = clock + 1.5; window(item(2589, corpse(300, 1))); eq("the corpse after that pocket", wolves(sent()), "1")
  fresh(); slots = { item(2589, corpse(300, 1)) }; fire("LOOT_READY", true); fire("LOOT_CLOSED"); slots = { { kind = 0 } }; fire("LOOT_OPENED", true); fire("LOOT_CLOSED")
  eq("empty window after its close", field(sent(), "skipped"), "0")

  -- A client that cannot name the source says so once per login.
  GetLootSourceInfo = nil; s.clear(); fresh()
  local said = s.sent(); eq("no loot sources", #said .. tostring(said[1]), "1false")
  GetLootSourceInfo = sourceInfo

  local function gold(body) return (field(body, "gold") or "0,0,0,0,0,0,0,0,0,0"):match("^%-?%d+,%-?%d+,%-?%d+,%-?%d+,%-?%d+,%-?%d+,%-?%d+,%-?%d+,(%-?%d+)") end
  -- The purse can still read 0 for a moment after login.
  money = 0; fresh(); fire("PLAYER_MONEY"); money = 5000; fire("PLAYER_MONEY"); step(2); eq("0 at the first money event", gold(sent("timeLedger")), "0")
  money = 0; fresh(); step(1); money = 5000; step(2); eq("0 at the first tick", gold(sent("timeLedger")), "0")
  -- A purse that stays empty is empty, and one emptied by a purchase needs no confirmation.
  money = 0; fresh(); step(3); money = 70; fire("PLAYER_MONEY"); step(1); eq("first coins", gold(sent("timeLedger")), "70")
  money = 70; fresh(); step(1); money = 0; fire("PLAYER_MONEY"); money = 30; fire("PLAYER_MONEY"); step(1); eq("spent all", gold(sent("timeLedger")), "-40")

  local function gained(body)
    local sum = 0
    for row in (field(body, "rows") or ""):gmatch("[^;]+") do sum = sum + (tonumber(row:match("^%d+,%d+,%d+,%d+,%d*,(%d+)")) or 0) end
    return sum
  end
  -- The experience starts again before the level changes: 50 to the level and 40 after it.
  money = 5000; level, xp, xpMax = 20, 950, 1000; fresh(); step(1); xp = 40; step(1); level, xpMax = 21, 1200; step(2)
  body = sent("timeLedger"); eq("experience before the level", gained(body), 90); eq("that level", (field(body, "levels") or ""):match("^%d+"), "21")
  -- Two levels between two reads: both are recorded, and the experience is unknown.
  level, xp, xpMax = 20, 950, 1000; fresh(); step(1); level, xp, xpMax = 22, 10, 1300; step(1); xp = 30; step(1)
  body = sent("timeLedger"); eq("two levels", (field(body, "levels") or ""):gsub(",%d+,%d*", ""), "21;22"); eq("experience after two levels", gained(body), 20)
  eq("no zero for the unknown part", (field(body, "rows") or ""):find("^0,1,20,15,0,0,0,0,0;0,1,20,15,0,,,,0;") ~= nil, true)
  for _, text in ipairs(failed) do io.write("FAIL ", text, "\n") end
  if failed[1] then os.exit(1) end
  return
end
if scenario == "loot-origin" then
  lines = {}
  local link = "|cffffffff|Hitem:2589::::::::58:::::|h[Fixture Cloth]|h|r"
  fire("PLAYER_ENTERING_WORLD", true, false); drain()
  fire("CHAT_MSG_LOOT", "You receive loot: " .. link .. "x2.")
  fire("CHAT_MSG_LOOT", "You receive item: " .. link .. ".")
  fire("CHAT_MSG_LOOT", "You create: " .. link .. ".")
  drain(); io.write(table.concat(lines, "\n"), "\n")
  return
end
if scenario == "journals" then
  -- Journals and logs behind the game's own panels. arg[3] picks one case; tests/check-journals.mjs reads the records.
  local mode, SECRET = arg[3] or "capture", 987654321
  local combat, ticks, clock, offset = false, {}, time, 0
  time = function() return clock() + offset end
  function GetTime() return 1000 + offset end
  function InCombatLockdown() return combat end
  function issecretvalue(v) return v == SECRET end
  C_Timer.NewTicker = function(delay, fn) if delay == 15 then ticks[#ticks + 1] = fn end end
  local touched = {}
  local function forbidden(name) return function() touched[#touched + 1] = name; error("forbidden call " .. name) end end
  local function mark(name) lines[#lines + 1] = "MARK " .. name end
  -- Broken replaces every function of a table: gone, raising, or returning a secret.
  local function broken(api, kind)
    for name, fn in pairs(api) do
      if type(fn) == "function" then
        api[name] = kind ~= "absent" and function() if kind == "error" then error("fixture failure") end; return SECRET, SECRET, SECRET end or nil
      end
    end
  end
  local bad = (mode == "absent" or mode == "secret" or mode == "error") and mode
  local lists = mode ~= "counts" and mode ~= "timers" and mode ~= "achievements"
  local mounts = { [10] = { 9001, false, true }, [11] = { 9002, false, false }, [12] = { 9003, true, true }, [13] = { 9004, false, true } }
  C_MountJournal = {
    GetMountIDs = function() return { 10, 11, 12, 13 } end,
    GetMountInfoByID = function(id)
      local row = mounts[id]
      return "Fixture Mount " .. id, row[1], 0, false, true, 1, false, false, nil, row[2], row[3], id
    end,
  }
  if mode == "zero" or mode == "late" then for _, row in pairs(mounts) do row[3] = false end end
  if mode == "unreadable" then mounts[11][3] = nil end
  C_PetJournal = { GetNumPets = function() return 100, 2 end }
  C_ToyBox = { GetNumLearnedDisplayedToys = function() return (mode == "zero" or mode == "late") and 0 or 2 end, GetNumTotalDisplayedToys = function() return 3 end }
  local done, apis = { 900, 5, 3, 1000 }, { C_MountJournal, C_PetJournal, C_ToyBox }
  local questLog, logged, watched, loaded = {}, 3, { [201] = 0 }, { [201] = true, [302] = true }
  local pets, pageCalls, mostCalls = {}, 0, 0
  if lists then
    -- Two quests are listed and a third sits under a collapsed header.
    questLog = { { title = "Fixture Vale", isHeader = true, isCollapsed = false },
      { title = "Fixture Hunt", questID = 201, level = 20, frequency = 1, suggestedGroup = 3 },
      { title = "Fixture Errand", questID = 194, level = 21, frequency = 0, suggestedGroup = 0 },
      { title = "Fixture Coast", isHeader = true, isCollapsed = true } }
    if mode == "big" then
      done = {}
      for i = 1, 3000 do done[i] = i * 3 end
      questLog, logged = {}, 40
      for i = 1, 40 do questLog[i] = { title = "Fixture " .. i, questID = 9000 + i, level = 20 }; loaded[9000 + i] = true end
      for i = 1, 600 do pets[i] = { i, "Fixture Species With A Long Name " .. i, 1 } end
    else
      pets = { { 40, "Fixture Cat", 5 }, { 40, "Fixture Cat", 5 }, { 39, "Fixture Toad", 1 } }
    end
    C_QuestLog = {
      GetAllCompletedQuestIDs = function() return { unpack(done) } end,
      GetNumQuestLogEntries = function() return #questLog, logged end,
      GetInfo = function(i) return questLog[i] end,
      GetQuestTagInfo = function(id) if id == 201 then return { tagID = 81, tagName = "Dungeon" } end end,
      GetQuestWatchType = function(id) return watched[id] end,
      IsPushableQuest = function(id) return id == 201 end,
      GetQuestObjectives = function() return {} end,
    }
    local function per(count) return function(id) assert(id, "rewards need a quest ID"); return mode == "big" and 6 or count[id] or 0 end end
    local rewards = {
      HaveQuestRewardData = function(id) return loaded[id] == true end,
      GetQuestLogRewardXP = function(id) return id == 201 and 1250 or 0 end,
      GetQuestLogRewardMoney = function(id) return id == 201 and 1500 or 0 end,
      GetNumQuestLogRewards = per({ [201] = 1 }), GetNumQuestLogChoices = per({ [201] = 2 }),
      GetQuestLogRewardInfo = function(i, id) assert(id); return "Fixture Potion", 0, 5, 1, true, 118 end,
      GetQuestLogChoiceInfo = function(i, id) assert(id); return "Fixture Blade With A Long Name " .. i, 0, 1, 2, true, 2000 + i end,
    }
    C_PetJournal.GetOwnedPetIDs = function() local out = {}; for i in ipairs(pets) do out[i] = "BattlePet-0-PrivatePlayer" .. i end; return out end
    C_PetJournal.GetPetInfoTableByPetID = function(guid)
      pageCalls = pageCalls + 1
      local row = pets[tonumber(guid:match("%d+$"))]
      return { speciesID = row[1], name = row[2], petLevel = row[3], customName = "PrivatePlayer pet" }
    end
    C_ToyBox.GetNumFilteredToys = function() return mode == "filtered" and 1 or 3 end
    C_ToyBox.GetToyFromIndex = function(i) return 5000 + i end
    C_ToyBox.GetToyInfo = function(id) return id, "Fixture Toy " .. id end
    local toys = { PlayerHasToy = function(id) return id ~= 5002 end }
    Enum = Enum or {}
    Enum.TransmogCollectionType = { Head = 1, Shoulder = 2, Paired = 29 }
    C_TransmogCollection = {
      GetCategoryInfo = function(kind) return ({ "Head", "Shoulders" })[kind] end,
      GetCategoryCollectedCount = function(kind) return kind == 1 and (mode == "zero" and 0 or 12) or 0 end,
      GetCategoryTotal = function(kind) return kind * 100 end,
    }
    C_TaxiMap = {
      ShouldMapShowTaxiNodes = function(map) return map == 1414 or map == 1413 end,
      GetTaxiNodesForMap = function(map)
        assert(map == 1414 or map == 1413)
        return { { nodeID = 23, name = "Fixture Harbor", faction = 2, isUndiscovered = false }, { nodeID = 22, name = "Fixture Camp", faction = 1, isUndiscovered = true },
          { nodeID = 80, name = "Fixture Port", faction = 0, isUndiscovered = true } }
      end,
    }
    function UnitFactionGroup() return "Alliance", "Alliance" end
    local extra = { rewards = rewards, toys = toys }
    for _, group in pairs(extra) do
      if bad then broken(group, bad) end
      for name in pairs({ HaveQuestRewardData = 1, GetQuestLogRewardXP = 1, GetQuestLogRewardMoney = 1, GetNumQuestLogRewards = 1, GetNumQuestLogChoices = 1,
        GetQuestLogRewardInfo = 1, GetQuestLogChoiceInfo = 1, PlayerHasToy = 1 }) do
        if (group == toys) == (name == "PlayerHasToy") then _G[name] = group[name] end
      end
    end
    for _, api in ipairs({ C_QuestLog, C_TransmogCollection, C_TaxiMap }) do apis[#apis + 1] = api end
    local saved = {
      GetNumSavedInstances = function() return 2 end,
      GetSavedInstanceInfo = function(i)
        if i == 1 then return "Fixture Hold", 501, 5000, 9, true, false, 0, true, 40, "40 Player", 2, 1 end
        return "Fixture Crypt", 502, 0, 1, false, true, 0, true, 20, "20 Player", 1, 0
      end,
      GetSavedInstanceEncounterInfo = function(i, j) if i == 1 then return "Fixture Boss " .. j, 0, j == 1 end; return "Fixture Lich", 0, false end,
      GetNumSavedWorldBosses = function() return 1 end,
      GetSavedWorldBossInfo = function() return "Fixture Dragon", 77, 86400 - offset + offset % 2 end,
    }
    for name, fn in pairs(saved) do _G[name] = fn end
    if bad then broken(saved, bad); for _, name in ipairs({ "GetNumSavedInstances", "GetSavedInstanceInfo", "GetSavedInstanceEncounterInfo", "GetNumSavedWorldBosses", "GetSavedWorldBossInfo" }) do _G[name] = saved[name] end end
    if mode == "no-encounters" then GetSavedInstanceEncounterInfo, GetNumSavedWorldBosses = nil, nil end
  end
  local house = { owned = { { auctionID = 1, itemKey = { itemID = 2589 }, status = 0, quantity = 1, buyoutAmount = 900, bidAmount = 450, bidder = "Player-1-PrivateBidder", timeLeftSeconds = 5000 },
      { auctionID = 2, itemKey = { itemID = 2592 }, status = 0, quantity = 1, buyoutAmount = 700, timeLeftSeconds = 5000 } },
    bids = { { auctionID = 3, itemKey = { itemID = 2770 }, timeLeft = 2, minBid = 210, bidAmount = 200, buyoutAmount = 500, bidder = "Player-1-Me" },
      { auctionID = 4, itemKey = { itemID = 2771 }, timeLeft = 0, minBid = 310, bidAmount = 300, bidder = "Player-1-PrivateBidder" } } }
  function GetNumCompanions() return 0 end
  local hearth, bind = { 0, 0 }, "Fixture Inn"
  C_Container.GetContainerNumSlots = function(bag) return bag == 0 and 1 or 0 end
  C_Container.GetContainerItemInfo = function(bag, slot) if bag == 0 and slot == 1 then return { itemID = 6948, stackCount = 1 } end end
  C_Container.GetItemCooldown = function() return hearth[1], hearth[2], 1 end
  function GetBindLocation() return bind end
  if bad then for _, api in ipairs(apis) do broken(api, bad) end end
  -- Filters, selections, expanded headers and requests to the server belong to the player.
  for api, names in pairs({ [C_ToyBox] = { "SetFilterString", "ForceToyRefilter", "SetCollectedShown", "SetUncollectedShown", "SetAllSourceTypeFilters", "SetUnusableShown" },
    [C_PetJournal] = { "SetSearchFilter", "ClearSearchFilter", "SetFilterChecked", "SetAllPetSourcesChecked", "SetAllPetTypesChecked", "SetPetSortParameter" },
    [C_MountJournal] = { "SetSearch", "SetCollectedFilterSetting", "SetAllSourceFilters", "SetDefaultFilters" },
    [C_QuestLog] = { "SetSelectedQuest", "ExpandQuestHeader", "CollapseQuestHeader", "RequestLoadQuestByID" } }) do
    for _, name in ipairs(names) do api[name] = forbidden(name) end
  end
  ExpandQuestHeader, SelectQuestLogEntry, SetSavedInstanceExtend = forbidden("ExpandQuestHeader"), forbidden("SelectQuestLogEntry"), forbidden("SetSavedInstanceExtend")
  if bad then GetNumCompanions = nil end
  local challenge, panel, earned = 62031, {}, false
  if mode == "achievements" then
    GetCategoryList, GetCategoryInfo, GetNumCompletedAchievements, GetTotalAchievementPoints = forbidden("GetCategoryList"),
      forbidden("GetCategoryInfo"), forbidden("GetNumCompletedAchievements"), forbidden("GetTotalAchievementPoints")
    panel.legacyChallengeIDs = { { challenge } }
    function GetAchievementInfo(id)
      assert(id == challenge)
      return id, "Fixture", 0, earned, 12, 13, 2026, "", 0, 0, "", false, earned
    end
  end
  ForeverLinkDB, ForeverLinkCharDB = { last = { achievements = { t = 1, body = "{}" } } }, {}
  for i = #handlers, 1, -1 do handlers[i] = nil end
  timers, lines = {}, {}
  assert(loadfile(path))("ForeverLink", panel)
  fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", true, false); drain()
  assert(not ForeverLinkDB.last.achievements, "an old achievements record stays saved")
  local function mostPerFrame() return mostCalls end
  local function tick(seconds)
    offset = offset + (seconds or 15)
    for _, fn in ipairs(ticks) do fn() end
    while #timers > 0 do
      local before = pageCalls
      table.remove(timers, 1)()
      mostCalls = math.max(mostCalls, pageCalls - before)
    end
  end
  if mode == "timers" then
    local function cooldown(event) fire(event or "BAG_UPDATE_COOLDOWN"); drain() end
    mark("gcd"); hearth = { GetTime(), 1.5 }; cooldown()
    mark("used"); hearth = { GetTime(), 3600 }; cooldown()
    mark("countdown"); for _ = 1, 20 do offset = offset + 30; cooldown() end
    mark("moved"); bind = "Fixture Harbor"; cooldown("HEARTHSTONE_BOUND")
    mark("reset"); hearth = { 0, 0 }; cooldown()
  end
  if lists then
    local function settle(count) for _ = 1, count do tick() end end
    -- The list of completed quests can be partly loaded at login, and shrink for a moment later.
    if mode == "partial" then
      local all, some = {}, {}
      for i = 1, 2500 do all[i] = i * 3 end
      for i = 1, 700 do some[i] = all[i] end
      done = some; mark("first"); settle(2)
      done = all; mark("loaded"); settle(20)
      mark("unchanged"); settle(140)
      done[#done + 1] = 9998; mark("slow"); settle(140)
      done = some; mark("shrunk"); fire("QUEST_TURNED_IN", 3); settle(2); done = all; settle(8)
      io.write(table.concat(lines, "\n"), "\n"); return
    end
    if mode == "late" then
      mark("zero"); settle(2)
      for _, row in pairs(mounts) do row[3] = true end
      C_ToyBox.GetNumLearnedDisplayedToys = function() return 2 end
      mark("late"); fire("TOYS_UPDATED"); fire("PET_JOURNAL_LIST_UPDATE"); settle(8)
      io.write(table.concat(lines, "\n"), "\n"); return
    end
    -- A turn-in goes out at once, also in combat or before this session's first read.
    if mode == "turnin" then
      mark("early"); fire("QUEST_TURNED_IN", 77)
      done[#done + 1] = 77; mark("full"); settle(4)
      mark("reload"); combat = true; done[#done + 1] = 88; fire("QUEST_TURNED_IN", 88)
      for i = #handlers, 1, -1 do handlers[i] = nil end
      timers, ticks, combat = {}, {}, false
      mark("next")
      assert(loadfile(path))("ForeverLink", panel or {})
      fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", false, true)
      fire("QUEST_TURNED_IN", 99)
      done[#done + 1] = 99; mark("repeat"); settle(4)
      -- A quest that never counts as completed is taken back once and not announced again.
      fire("QUEST_TURNED_IN", 55); settle(4); mark("again"); fire("QUEST_TURNED_IN", 55); settle(4)
      io.write(table.concat(lines, "\n"), "\n"); return
    end
    mark("lists"); fire("UPDATE_INSTANCE_INFO"); settle(24)
    if not bad then
      mark("again"); for event in pairs({ QUEST_LOG_UPDATE = 1, UPDATE_INSTANCE_INFO = 1, TOYS_UPDATED = 1, PET_JOURNAL_LIST_UPDATE = 1, TAXI_NODE_STATUS_CHANGED = 1 }) do fire(event) end; settle(3)
      mark("combat"); combat = true; done[#done + 1] = 9999; fire("QUEST_TURNED_IN", 9999); watched[201] = nil; fire("QUEST_WATCH_LIST_CHANGED", 201); settle(3)
      mark("turnin"); combat = false; settle(3)
      mark("more"); done[#done + 1] = 201; fire("QUEST_TURNED_IN", 201); settle(3)
      mark("reset"); table.remove(done, 1); fire("QUEST_TURNED_IN", 201); settle(3)
    end
    mark("bids")
    Enum = Enum or {}; Enum.AuctionStatus = { Active = 0, Sold = 1 }
    C_AuctionHouse = { GetNumOwnedAuctions = function() return #house.owned end, GetOwnedAuctionInfo = function(i) return house.owned[i] end,
      GetNumBids = function() return #house.bids end, GetBidInfo = function(i) return house.bids[i] end, HasFullBidResults = function() return true end,
      QueryBids = forbidden("QueryBids"), QueryOwnedAuctions = function() end, PlaceBid = forbidden("PlaceBid"), CancelAuction = forbidden("CancelAuction") }
    local guid = UnitGUID
    function UnitGUID(unit) if unit == "player" then return "Player-1-Me" end; return guid(unit) end
    if bad == "absent" then C_AuctionHouse.GetNumBids = nil
    elseif bad == "secret" then house.owned[1].bidAmount = SECRET; C_AuctionHouse.GetNumBids = function() return SECRET end
    elseif bad == "error" then C_AuctionHouse.GetBidInfo = function() error("fixture failure") end end
    if mode == "big" then
      for i = 1, 100 do
        local name = i -- distinct rows with full-length numbers
        house.owned[i] = { auctionID = i, itemKey = { itemID = 200000 + name }, status = 0, quantity = 20, buyoutAmount = 123456789, bidAmount = 98765432, timeLeftSeconds = 5000 }
        house.bids[i] = { auctionID = 500 + i, itemKey = { itemID = 210000 + name }, timeLeft = 2, minBid = 110000000 + i, bidAmount = 100000000, buyoutAmount = 123456789, bidder = "Player-1-Me" }
      end
      GetItemInfo = function(id) return "Fixture Item With A Rather Long Name " .. id end
      C_Item = C_Item or {}; C_Item.GetItemNameByID = GetItemInfo
    end
    fire("BIDS_UPDATED") -- the auction house is closed
    mark("house"); fire("AUCTION_HOUSE_SHOW"); fire("OWNED_AUCTIONS_UPDATED"); fire("BIDS_UPDATED"); fire("BIDS_UPDATED"); drain()
    mark("outbid"); house.bids[1].bidder = "Player-1-PrivateBidder"; house.bids[1].bidAmount = 260; fire("BIDS_UPDATED"); drain()
    fire("AUCTION_HOUSE_CLOSED"); drain()
    lines[#lines + 1] = "CALLS " .. mostPerFrame()
  end
  assert(#touched == 0, "forbidden call " .. tostring(touched[1]))
  if mode == "achievements" then
    mark("earned"); earned = true
    fire("ACHIEVEMENT_EARNED", challenge); fire("MAP_EXPLORATION_UPDATED"); drain()
  end
  io.write(table.concat(lines, "\n"), "\n")
  return
end
if scenario == "statistics" then
  local combat, ticks, secret = false, {}, "77"
  function InCombatLockdown() return combat end
  function issecretvalue(v) return v == secret end
  C_Timer.NewTicker = function(delay, fn) if delay == 15 then ticks[#ticks + 1] = fn end end
  local function sent()
    local records, parts = {}, {}
    for _, line in ipairs(lines) do
      local seq, part, total, chunk = line:match("^FLK1 %S+ (%d+) recipes (%d+)/(%d+) %d+ (.*)$")
      if seq then
        parts[seq] = (parts[seq] or "") .. chunk
        if part == total and parts[seq]:find("!FLK2:statistics_", 1, true) then records[#records + 1] = parts[seq]:gsub('\\"', '"') end
      end
    end
    return records
  end
  local function tick() lines = {}; for _, fn in ipairs(ticks) do fn() end; drain(); return sent() end
  local stats = { [14821] = { { "12", false, 1096 }, { "--", false, 1095 }, { secret, false, 6145 } },
    [140] = { { "1,234|TInterface\\MoneyFrame\\UI-GoldIcon:0:0:2:0|t 5|TInterface\\MoneyFrame\\UI-SilverIcon:0|t", false, 328 },
      { "4,300,000,000", false, 60 }, { "5", true, 98 }, { "|cffffffffHumanoid|r (45)", false, 1336 }, { "12.5", false, 95 }, { 7, false, 94 },
      { "7|A:coin-gold:0:0|a 8|A:coin-copper:0:0|a", false, 334 } } }
  local reads = 0
  GetStatisticsCategoryList = function() return { 14821, 140 } end
  GetCategoryNumAchievements = function(id) return stats[id] and #stats[id] or 0 end
  GetStatistic = function(id, i) reads = reads + 1; return unpack(stats[id][i]) end
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  for i = #handlers, 1, -1 do handlers[i] = nil end
  timers, lines = {}, {}
  assert(loadfile(path))("ForeverLink", {})
  fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", true, false); drain()
  if arg[3] == "capture" then
    for _, fn in ipairs(ticks) do fn() end
    drain(); io.write(table.concat(lines, "\n"), "\n")
    return
  end
  combat = true; assert(#tick() == 0 and reads == 0, "read during combat"); combat = false
  local body = tick()
  assert(#body == 1)
  assert(body[1]:find('{"rows":[[1096,12],[1095,0],[328,"1,234g 5s"],[60,4300000000],[1336,"Humanoid (45)"],[95,12.5000],[94,7],[334,"7g 8c"]]}', 1, true), body[1])
  -- Damage totals pass 2^31.
  assert(body[1]:find('[1096,12]', 1, true))
  -- Read again only when due, after a boss, and send only a change.
  local before = reads
  assert(#tick() == 0 and reads == before)
  local clock = time
  time = function() return clock() + 10 end
  fire("ENCOUNTER_END", 3069, "Fixture Boss", 1, 5, 1); lines = {}
  time = function() return clock() + 20 end
  assert(#tick() == 0 and reads > before, "a boss did not trigger a read")
  stats[14821][1][1] = "13"
  fire("BOSS_KILL", 3069, "Fixture Boss")
  time = function() return clock() + 40 end
  body = tick(); assert(#body == 1 and body[1]:find("[1096,13]", 1, true))
  -- A client without the tab sends nothing.
  GetStatistic = nil
  time = function() return clock() + 4000 end
  assert(#tick() == 0)
  return
end
if scenario == "character-panels" or scenario == "hidden-reads" then
  -- Every number of the character panels, with invented names. "absent" removes the client functions, "error" makes
  -- them raise and "secret" makes them return a value the game hides.
  local mode, combat = scenario == "hidden-reads" and "hidden" or arg[3], false
  -- Like the client's hidden values: they have a type, but arithmetic, comparison and joining text raise an error.
  local SECRET, SECRET_TEXT, plainType, ticks = {}, {}, type, {}
  function type(v) return rawequal(v, SECRET) and "number" or rawequal(v, SECRET_TEXT) and "string" or plainType(v) end
  function InCombatLockdown() return combat end
  function issecretvalue(v) return rawequal(v, SECRET) or rawequal(v, SECRET_TEXT) end
  C_Timer.NewTicker = function(delay, fn) if delay == 15 then ticks[#ticks + 1] = fn end end
  local function value(...)
    local list = { ... }
    return function() if mode == "error" then error("restricted") end; if mode == "secret" then return SECRET, SECRET, SECRET, SECRET end; return unpack(list) end
  end
  GetNumSkillLines, GetSkillLineInfo, GetNumTalentTabs, UnitCharacterPoints, GetFactionInfoByID, UnitBuff = nil, nil, nil, nil, nil, nil
  local readProfessions, professionReads = GetProfessions, 0
  if mode == "no-professions" or mode == "none" then function GetProfessions() end end
  if mode == "late-professions" then
    function GetProfessions() professionReads = professionReads + 1; if professionReads > 1 then return readProfessions() end end
  end
  UnitDefenseSkill = value(300, 12)
  local function skill(id, name, rank, more)
    local row = { skillID = id, name = name, rank = rank, maxRank = 300, tempPoints = 0, modifier = 0, parentSkillLineID = 0, skillLineCategoryID = 6 }
    for k, v in pairs(more or {}) do row[k] = v end
    return row
  end
  local skillRows = { skill(0, "Weapon Skills", 0, { isHeader = true }), skill(43, "Swords", 291, { modifier = 5 }), skill(173, "Daggers", 1),
    skill(95, "Defense", 300, { modifier = 99 }), skill(163, "Marksmanship", 300, { skillLineCategoryID = 7 }), skill(171, "Alchemy", 150),
    skill(2485, "Classic Alchemy", 150, { parentSkillLineID = 171 }), skill(762, "Riding", 75), skill(0, "Languages", 0, { isHeader = true, isCollapsed = true }) }
  if mode == "none" or mode == "late-professions" then table.remove(skillRows, 7); table.remove(skillRows, 6) end
  C_SkillInfo = { GetNumSkillLines = value(#skillRows), GetSkillLineInfo = function(i) return skillRows[i] end }
  -- Two specs. Group IDs name the trees.
  local groupsOf = { [11] = { 501 }, [12] = { 501 }, [13] = { 502 }, [14] = { 503 } }
  local ranks = { [88] = { [11] = 5, [12] = 1, [13] = 5, [14] = 0 }, [89] = { [11] = 0, [12] = 0, [13] = 2, [14] = 3 } }
  if mode == "unloaded-spec" then ranks[89] = { [11] = 0, [12] = 0, [13] = 0, [14] = 0 } end
  C_ClassTalents = { GetActiveConfigID = function() return 88 end }
  GetNumSpecGroups = value(mode == "one-spec" and 1 or 2)
  C_SpecializationInfo = { GetActiveSpecGroup = value(mode == "one-spec" and 1 or 2), GetCombatConfigIDForSpecGroup = function(g) return g == 1 and 89 or 88 end }
  local info, node = C_Traits.GetConfigInfo, C_Traits.GetNodeInfo
  C_Traits.GetConfigInfo = function(cid) return cid == 89 and { treeIDs = { 950 } } or info(cid) end
  C_Traits.GetNodeInfo = function(cid, nid)
    if not ranks[cid] then return node(cid, nid) end
    local row = node(88, nid)
    row.ranksPurchased, row.groupIDs = ranks[cid][nid], groupsOf[nid]
    return row
  end
  local currency = C_Traits.GetTreeCurrencyInfo
  C_Traits.GetTreeCurrencyInfo = function(cid, ...)
    if cid == 89 then return { { quantity = mode == "unloaded-spec" and 0 or 6 } } end
    return currency(cid, ...)
  end
  C_Traits.GetGroupDisplayInfoByTreeID = function(tree)
    assert(tree == 950)
    return { { groupID = 501, displayName = "Beast Mastery" }, { groupID = 502, displayName = "Marksmanship" }, { groupID = 503, displayName = "Survival" } }
  end
  CR_HIT_MELEE, CR_HIT_RANGED, CR_HIT_SPELL = 6, 7, 8
  GetCombatRatingBonus = value(1.5)
  GetCritChance, GetHitModifier, GetRangedHitModifier, GetOffhandHitModifier, GetSpellHitModifier = value(18.25), value(4), value(5), value(2), value(3)
  GetDodgeChance, GetParryChance, GetBlockChance, GetShieldBlock = value(17.456), value(5), value(0), value(0)
  GetSpellBonusDamage, GetSpellBonusHealing, GetSpellCritChance = value(41), value(66), value(3.6)
  GetMeleeHaste, GetRangedHaste, UnitSpellHaste = value(1), value(2, 15), value(0)
  GetExpertise, GetArmorPenetration, GetSpellPenetration = value(2.5, 1, 0), value(120), value(10)
  UnitDamage, GetAverageItemLevel = value(120.4, 180.2, 60.7, 90.1), value(63.5, 61.25)
  UnitStat = value(140, 150, 15, -5)
  local readArmor = UnitArmor
  UnitArmor = function(...) if mode == "secret" or mode == "one-hidden" then return SECRET, SECRET end; return readArmor(...) end
  C_MajorFactions = {
    GetCurrentRenownLevel = value(5),
    GetMajorFactionData = function() return { renownLevel = 5, renownReputationEarned = 700, renownLevelThreshold = 2500 } end,
    GetMajorFactionProgressionInfo = value({ renownLevel = 5, renownReputationEarned = 700, renownLevelThreshold = 2500, currentWeekProgressiveMaxLevel = 8,
      previousWeekProgressiveMaxLevel = 7, maxLevel = 14, weekNumber = 3 }),
    GetTotalReputationForRenownLevel = function(_, level) return level * 2000 end,
    GetRenownRewardsForLevel = function(_, level) return level == 7 and { { description = "|cffffffffFixture Cloak|r and |T1:0|tTabard" } } or {} end }
  C_SeasonInfo = { GetTimeUntilCurrentPVPSeasonEnd = value(86400 * 10 + 7) }
  GetCurrentArenaSeason = value(1)
  Enum = Enum or {}
  Enum.PvPRanks = { Rank_1 = 5 }
  function UnitFactionGroup() return "Horde" end
  function UnitSex() return 2 end
  function GetText(key) return _G[key] end
  PVP_RANK_9_0 = "Fixture Senior Sergeant"
  function GetPVPYesterdayStats() return 9, 320 end
  local currencies = { { name = "Player vs. Player", isHeader = true, isHeaderExpanded = true },
    { currencyID = 1792, name = "Honor", quantity = 500, maxQuantity = 75000 },
    { currencyID = 7001, name = "Fixture Marks", quantity = 4, maxQuantity = 0, canEarnPerWeek = true, maxWeeklyQuantity = 20, quantityEarnedThisWeek = 3, isAccountWide = true },
    { currencyID = 7002, name = "Fixture Shards", quantity = 9, maxQuantity = 0, canEarnPerWeek = false },
    { name = "Fixture Hidden", isHeader = true, isHeaderExpanded = false } }
  C_CurrencyInfo = { GetCurrencyListSize = function() return #currencies end, GetCurrencyListInfo = function(i) return currencies[i] end, GetCurrencyInfo = function() end }
  local open = true
  local function faction(id, name, more)
    local row = { factionID = id, name = name, reaction = 5, currentReactionThreshold = 3000, nextReactionThreshold = 9000, currentStanding = 4000 + id }
    for k, v in pairs(more or {}) do row[k] = v end
    return row
  end
  local rows = { faction(980, "Fixture Group", { isHeader = true }), faction(21, "Oak Harbor", { atWarWith = true }), faction(22, "Elm Harbor", { isAccountWide = true, isWatched = true }) }
  C_Reputation = { GetNumFactions = function() return open and 3 or 1 end,
    GetFactionDataByIndex = function(i) rows[1].isCollapsed = not open; return rows[i] end,
    IsFactionActive = function(i) return i ~= 2 end,
    GetFactionDataByID = function(id) if mode == "error" then error("restricted") end; return id == 21 and rows[2] or id == 22 and rows[3] or nil end }
  Enum.SpellBookSpellBank, Enum.SpellBookItemType = { Player = 0, Pet = 1 }, { Spell = 1, FutureSpell = 2, Flyout = 4 }
  local spells = { { 1, 6673, "Fixture Shout", "Rank 1", low = true }, { 1, 5242, "Fixture Shout", "Rank 2" }, { 1, 3127, "Fixture Parry", "Passive", passive = true },
    { 2, 6192, "Fixture Shout", "Rank 3", level = 22 } }
  -- 150 spells to learn, the highest level first, as a book sorted by name can have them.
  if mode == "large" then for i = 150, 1, -1 do spells[#spells + 1] = { 2, 700000 + i, "测试法术名称很长" .. i, "等级 2", level = 10 + math.floor(i / 3) } end end
  C_SpellBook = { GetNumSpellBookSkillLines = function() return 1 end,
    GetSpellBookSkillLineInfo = function() return { name = "Arms", itemIndexOffset = 0, numSpellBookItems = #spells } end,
    GetSpellBookItemInfo = function(i) local s = spells[i]; return { itemType = s[1], spellID = s[2], actionID = s[2], name = s[3], subName = s[4], isPassive = s.passive or false, isOffSpec = false } end,
    IsSpellBookItemLowRank = function(i) return spells[i].low or false end,
    GetSpellBookItemLevelLearned = function(i) return spells[i].level or 0 end }
  local bars = { [1] = { "spell", 75 }, [2] = { "flyout", 9 }, [3] = { "equipmentset", "Private set name" }, [130] = { "spell", 75 }, [145] = { "spell", 75 }, [180] = { "item", 6948 } }
  if mode == "large" then for i = 1, 180 do bars[i] = { "spell", 75 } end end
  GetActionInfo = function(slot) if bars[slot] then return unpack(bars[slot]) end end
  GetNumShapeshiftForms = value(2)
  GetShapeshiftFormInfo = function(i) return 1, i == 1, true, 2456 + i end
  local bindings = { { "MULTIACTIONBAR5BUTTON1", "x", "F5" }, { "SHAPESHIFTBUTTON2", "x", "CTRL-2" } }
  if mode == "large" then
    for i = 1, 12 do bindings[#bindings + 1] = { "ACTIONBUTTON" .. i, "x", "CTRL-SHIFT-" .. i } end
    for bar = 1, 7 do for i = 1, 12 do bindings[#bindings + 1] = { "MULTIACTIONBAR" .. bar .. "BUTTON" .. i, "x", "ALT-F" .. bar .. i } end end
    for i = 1, 110 do bindings[#bindings + 1] = { "FIXTURECOMMAND" .. i, "x", "CTRL-F" .. i } end
    function GetSpellInfo() return "测试技能名称" end
  end
  function GetNumBindings() return #bindings end
  function GetBinding(i) return unpack(bindings[i]) end
  local buffs = { { name = "Fixture Blessing", spellId = 20217, expirationTime = 0 } }
  C_UnitAuras = { GetAuraDataByIndex = function(_, i)
    if mode == "error" then error("no aura access") end
    if mode == "secret" then return { name = SECRET_TEXT, spellId = SECRET, expirationTime = SECRET } end
    return buffs[i]
  end }
  if mode == "absent" then
    C_SkillInfo, GetNumSpecGroups, C_SpecializationInfo, UnitDefenseSkill, GetDodgeChance, GetParryChance, GetBlockChance, GetShieldBlock = nil
    GetSpellBonusDamage, GetSpellBonusHealing, GetSpellCritChance, GetSpellHitModifier, GetOffhandHitModifier, GetMeleeHaste, GetRangedHaste = nil
    UnitSpellHaste, GetExpertise, GetArmorPenetration, GetSpellPenetration, UnitDamage, GetAverageItemLevel, GetNumShapeshiftForms, C_SeasonInfo = nil
    C_Traits.GetGroupDisplayInfoByTreeID, C_MajorFactions.GetMajorFactionProgressionInfo, C_Reputation.IsFactionActive, C_Reputation.GetFactionDataByID = nil
    C_SpellBook.IsSpellBookItemLowRank, C_SpellBook.GetSpellBookItemLevelLearned, UnitStat, GetCombatRatingBonus = nil
  end
  ForeverLinkDB, ForeverLinkCharDB = {}, {}
  for i = #handlers, 1, -1 do handlers[i] = nil end
  timers, lines = {}, {}
  assert(loadfile(path))("ForeverLink", {})
  if mode == "combat" then combat = true end
  fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", true, false); drain()
  if mode == "combat" then
    -- Nothing from these panels leaves during combat. All of it follows once combat ends.
    for _, kind in ipairs({ "skills", "talents", "stats", "rep", "meta", "pvp", "spellbook", "actionbars", "auras" }) do
      assert(not table.concat(lines, "\n"):find("^FLK1 %S+ %d+ " .. kind .. " ") and not table.concat(lines, "\n"):find("\nFLK1 %S+ %d+ " .. kind .. " "), kind .. " read in combat")
    end
    combat = false
    fire("PLAYER_REGEN_ENABLED"); drain()
  elseif mode == "collapse" then
    open, rows[2].currentStanding, lines = false, 5500, {}
    fire("UPDATE_FACTION"); drain()
  elseif mode == "repeat" then
    lines = {}
    for _, event in ipairs({ "SKILL_LINES_CHANGED", "UPDATE_FACTION", "CURRENCY_DISPLAY_UPDATE", "SPELLS_CHANGED", "UPDATE_SHAPESHIFT_FORMS", "ACTIVE_TALENT_GROUP_CHANGED" }) do fire(event); drain() end
  elseif mode == "hidden" or mode == "readable" then
    -- A PvP match: out of combat, and the game hides the numbers read a moment ago.
    local back = mode == "readable"
    local function count(kind) return select(2, table.concat(lines, "\n"):gsub("FLK1 %S+ %d+ " .. kind .. " 1/", "")) end
    assert(count("stats") == 1 and count("auras") == 1, "no good read to keep")
    mode, now = "secret", now + 60
    fire("UNIT_AURA", "player"); fire("PLAYER_EQUIPMENT_CHANGED", 1); drain()
    fire("ZONE_CHANGED_NEW_AREA"); drain()
    for _ = 1, 3 do for _, tick in ipairs(ticks) do tick() end; drain() end
    assert(count("stats") == 1, "a hidden read replaced the last good one")
    assert(count("auras%.unavailable") == 0, "a hidden read made the helper delete the buffs")
    if back then
      -- No event says that the numbers can be read again.
      mode, now, lines = nil, now + 60, {}
      GetCritChance = value(19.5)
      for _, tick in ipairs(ticks) do tick() end; drain()
      assert(count("stats") == 1 and count("auras") == 1, "not read again once readable")
      lines = {}
      for _, tick in ipairs(ticks) do tick() end; drain()
      assert(count("stats") == 0 and count("auras") == 0, "still reading after everything was read")
      mode, lines = "secret", {}
      fire("UNIT_AURA", "player"); drain()
      mode, now = nil, now + 60
      fire("ZONE_CHANGED_NEW_AREA"); drain()
      assert(count("auras") == 1, "a zone change did not read the buffs again")
    end
  elseif mode == "error" then
    mode, lines = nil, {}
    fire("UNIT_AURA", "player"); drain()
    mode = "error"; fire("UNIT_AURA", "player"); drain()
    mode = nil; fire("UNIT_AURA", "player"); drain()
    local last
    for _, line in ipairs(lines) do last = line:match("^FLK1 %S+ %d+ (auras%S*) ") or last end
    assert(last == "auras", "the same buffs were not sent again after a refused read: " .. tostring(last))
    mode, lines = "error", {}
    for i = #handlers, 1, -1 do handlers[i] = nil end
    assert(loadfile(path))("ForeverLink", {})
    fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", true, false); drain()
  end
  io.write(table.concat(lines, "\n"), "\n")
  return
end
if scenario == "panels" then
  -- Synthetic stable, gear sets, titles, reward track, weapon enchants and pet. The reads share the 15-second ticker.
  local SECRET, SECRET_NUMBER, combat, ticks, clock = "secret name", 990077, false, {}, now
  function issecretvalue(v) return v == SECRET or v == SECRET_NUMBER end
  function InCombatLockdown() return combat end
  function time() return clock end
  C_Timer.NewTicker = function(delay, fn) if delay == 15 then ticks[#ticks + 1] = fn end end
  local function sent(kind)
    local records, parts = {}, {}
    for _, line in ipairs(lines) do
      local seq, part, total, chunk = line:match("^FLK1 %S+ (%d+) recipes (%d+)/(%d+) %d+ (.*)$")
      if seq then
        parts[seq] = (parts[seq] or "") .. chunk
        if part == total and parts[seq]:find("!FLK2:" .. kind .. "_", 1, true) then
          records[#records + 1] = parts[seq]:gsub('"},{"name":"', ""):gsub('\\"', '"')
        end
      end
    end
    return records
  end
  local function tick(seconds, keep)
    clock = clock + (seconds or 15)
    if not keep then lines = {} end
    for _, fn in ipairs(ticks) do fn() end
    drain()
  end
  local function has(kind, text)
    local records = sent(kind)
    assert(#records == 1, kind .. ": expected one record, got " .. #records)
    assert(records[1]:find(text, 1, true), kind .. " lacks " .. text .. " in " .. records[1])
  end
  local function none(...) for _, kind in ipairs({ ... }) do assert(#sent(kind) == 0, kind .. " was sent: " .. tostring(sent(kind)[1])) end end
  local all = { "stable", "gearSets", "titles", "legacyTrack", "weaponEnchants", "petCare" }

  local pets, foods, slots, cost, sets, known, current, level, enchants, xp, activeFoods, petGUID
  local function world()
    pets = {
      { name = "Fixture Owl", level = 58, familyName = "Owl", loyaltyName = "Best Friend", loyaltyLevel = 6, happinessLevel = 3,
        experience = 1200, experienceNeeded = 9000, petAbilities = { 17253, 23099 } },
      { name = "Fixture Cat", level = 60, familyName = "Cat", loyaltyName = "Rebellious", loyaltyLevel = 1, happinessLevel = 1,
        experience = 0, experienceNeeded = 0, petAbilities = {} },
    }
    foods, slots, cost = { { "Meat" }, { "Meat", "Fish" } }, 1, 50000
    sets = { [0] = { "Fixture Raid", true, 0, { [1] = 16465, [16] = 19334 }, { [4] = true, [19] = true, [1] = false } },
      [3] = { "Fixture Fire", false, 1, { [1] = 16465, [15] = 18510 }, {} } }
    known, current = { [2] = "Corporal ", [5] = " the Fixture" }, 5
    level = 4
    enchants = { [16] = { enchantID = 2630, remainingTimeMs = 1740000, chargesRemaining = 105, hasExpirationTime = true },
      [17] = { enchantID = 603, remainingTimeMs = 0, chargesRemaining = 0, hasExpirationTime = false } }
    xp, activeFoods = { 1200, 9000 }, { "Meat", "Fish" }
    Constants = { LegacyConsts = { LEGACY_REWARD_TRACK_FACTION_ID = 2802 }, PetConsts = { MAX_STABLE_SLOTS = 2 } }
    C_StableInfo = { GetNumStableSlots = function() return slots end, GetNextStableSlotCost = function() return cost end,
      GetStablePetInfo = function(slot) return pets[slot] end, GetStablePetFoodTypes = function(slot) return foods[slot] end }
    C_EquipmentSet = { CanUseEquipmentSets = function() return true end,
      GetEquipmentSetIDs = function() local ids = {}; for id in pairs(sets) do ids[#ids + 1] = id end; table.sort(ids); return ids end,
      GetEquipmentSetInfo = function(id) local s = sets[id]; if s then return s[1], 1, id, s[2], 2, s[2] and 2 or 0, 0, s[3], 2 end end,
      GetItemIDs = function(id) return sets[id][4] end, GetIgnoredSlots = function(id) return sets[id][5] end }
    GetNumTitles = function() return 6 end
    IsTitleKnown = function(i) return known[i] ~= nil end
    GetTitleName = function(i) return known[i], true end
    GetCurrentTitle = function() return current end
    local rewards = { [2] = { { itemID = 9902453, name = "Fixture Tabard", isCollected = true } },
      [6] = { { titleMaskID = 5, isCollected = false }, { spellID = 990201 } }, [10] = {} }
    C_MajorFactions = { GetCurrentRenownLevel = function(id) assert(id == 2802); return level end,
      GetRenownLevels = function(id) assert(id == 2802); return { { level = 2 }, { level = 6 }, { level = 10 } } end,
      GetRenownRewardsForLevel = function(id, at) assert(id == 2802); return rewards[at] end }
    C_PaperDollInfo = { GetTemporaryEnchantmentInfo = function(slot) return enchants[slot] end }
    C_PetInfo = { GetPetFoodTypes = function() return activeFoods end }
    GetPetExperience = function() return unpack(xp) end
    UnitExists = function(unit) return unit == "pet" end
    petGUID = "Pet-0-1-1-1-100-0000000001"
    UnitGUID = function(unit) if unit == "pet" then return petGUID end end
    C_Spell = { GetSpellInfo = function(id) return { name = "Fixture Spell " .. id } end }
    GetSpellInfo = nil
  end
  local function boot(saved)
    ForeverLinkDB, ForeverLinkCharDB = {}, saved or {}
    for i = #handlers, 1, -1 do handlers[i] = nil end
    timers, lines, ticks, combat = {}, {}, {}, false
    assert(loadfile(path))("ForeverLink", {})
    fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", true, false); drain()
    assert(#ticks == 1, "only one 15-second ticker")
  end

  world(); boot()
  if arg[3] == "capture" then
    clock = now
    fire("PET_STABLE_SHOW"); tick(0, true); tick(60, true)
    io.write(table.concat(lines, "\n"), "\n")
    return
  end
  -- Nothing during combat. Then one read each, except the stable, which was never opened.
  combat = true; tick(); none(unpack(all)); combat = false
  tick()
  none("stable")
  has("gearSets", '{"sets":[{"ignored":[4,19],"items":[[1,16465],[16,19334]],"lost":0,"name":"Fixture Raid","worn":true},'
    .. '{"ignored":[],"items":[[1,16465],[15,18510]],"lost":1,"name":"Fixture Fire","worn":false}],"usable":true}')
  has("titles", '{"current":5,"known":[[2,"Corporal"],[5,"the Fixture"]]}')
  local expires = clock + 1740
  has("weaponEnchants", '{"readAt":' .. clock .. ',"rows":[{"charges":105,"expiresAt":' .. expires .. ',"id":2630,"slot":16},{"id":603,"slot":17}]}')
  has("petCare", '"foods":["Meat","Fish"]'); has("petCare", '"xp":1200,"xpNeeded":9000')
  assert(not table.concat(lines, "\n"):find("Pet-0-", 1, true), "the pet's GUID was sent")
  -- Level 10 lists no reward. That can be true or still loading, so a second read a minute later must agree.
  none("legacyTrack"); tick(30); none("legacyTrack"); tick(30)
  has("legacyTrack", '{"level":4,"levels":[{"level":2,"rewards":[{"collected":true,"id":9902453,"kind":"item","name":"Fixture Tabard"}]},'
    .. '{"level":6,"rewards":[{"collected":false,"id":5,"kind":"title","name":"the Fixture"},{"id":990201,"kind":"spell","name":"Fixture Spell 990201"}]},{"level":10}]}')
  -- Unchanged data stays silent, even when an event asks for another read. A running timer is not a change.
  local function events()
    for _, e in ipairs({ "EQUIPMENT_SETS_CHANGED", "KNOWN_TITLES_UPDATE", "WEAPON_ENCHANT_CHANGED" }) do fire(e) end
    fire("MAJOR_FACTION_RENOWN_LEVEL_CHANGED", 2802, 5, 4); fire("UNIT_PET_EXPERIENCE", "player"); drain()
  end
  events()
  enchants[16].remainingTimeMs = 1650000
  tick(30); none(unpack(all))
  -- Changes travel after their event. Charges and pet XP change all the time, so they wait.
  current, sets[3], level = 0, nil, 6
  xp[1], enchants[16].chargesRemaining, enchants[16].remainingTimeMs = 1300, 99, 1635000
  events(); tick()
  has("titles", '"current":0'); has("gearSets", '"name":"Fixture Raid"');
  none("weaponEnchants", "petCare", "legacyTrack")
  enchants[16].remainingTimeMs = enchants[16].remainingTimeMs - 120000
  tick(120); has("petCare", '"xp":1300'); has("legacyTrack", '{"level":6,'); none("weaponEnchants")
  enchants[16].remainingTimeMs = enchants[16].remainingTimeMs - 240000
  tick(240); has("weaponEnchants", '"charges":99')
  -- A new coat is a change at once.
  enchants[16].remainingTimeMs = 1800000
  fire("WEAPON_ENCHANT_CHANGED"); tick(); has("weaponEnchants", '"expiresAt":' .. clock + 1800)
  -- None left is confirmed by a second read.
  enchants = {}
  fire("WEAPON_ENCHANT_CHANGED"); tick(); none("weaponEnchants")
  tick(); has("weaponEnchants", '"rows":[]}')

  -- The stable is read while it is open, and once more after the next login with its original date.
  lines = {}; fire("PET_STABLE_UPDATE"); none("stable")
  fire("PET_STABLE_SHOW")
  local opened = clock
  has("stable", '"maxSlots":2,"nextCost":50000,"pets":[{"abilities":[{"name":"Fixture Spell 17253","spell":17253},{"name":"Fixture Spell 23099","spell":23099}],'
    .. '"family":"Owl","foods":["Meat"],"happiness":3,"level":58,"loyalty":"Best Friend","loyaltyLevel":6,"name":"Fixture Owl","slot":1,"xp":1200,"xpNeeded":9000}')
  has("stable", '"family":"Cat","foods":["Meat","Fish"],"happiness":1,"level":60,"loyalty":"Rebellious","loyaltyLevel":1,"name":"Fixture Cat","slot":2}],"readAt":' .. opened .. ',"slots":1}')
  lines = {}; fire("PET_STABLE_UPDATE"); none("stable")
  pets[2] = nil; fire("PET_STABLE_UPDATE")
  assert(sent("stable")[1] and not sent("stable")[1]:find("Fixture Cat", 1, true))
  fire("PET_STABLE_CLOSED")
  local saved = ForeverLinkCharDB
  clock = clock + 86400
  world(); boot(saved); tick()
  has("stable", '"readAt":' .. opened)
  -- A stable without any pet is also confirmed by a second read while it is open.
  pets = {}; lines = {}
  fire("PET_STABLE_SHOW"); none("stable"); tick(); has("stable", '"pets":[]')

  -- An empty title or set list is confirmed too. A list the client has not loaded is never sent.
  world(); known, sets, current = {}, {}, 0; boot()
  tick(); none("titles", "gearSets"); tick(); has("titles", '{"current":0,"known":[]}'); has("gearSets", '{"sets":[],"usable":true}')
  world(); GetNumTitles = function() return 0 end; C_MajorFactions.GetRenownLevels = function() return {} end; boot()
  for _ = 1, 3 do tick(400); none("titles", "legacyTrack") end
  world(); C_EquipmentSet.CanUseEquipmentSets = function() return false end; boot()
  tick(); tick(); has("gearSets", '{"usable":false}')

  -- Without the APIs nothing is sent.
  world(); C_StableInfo, C_EquipmentSet, GetNumTitles, C_MajorFactions, C_PaperDollInfo, C_PetInfo, GetPetExperience = nil; boot()
  fire("PET_STABLE_SHOW"); for _ = 1, 3 do tick(400, true) end
  none(unpack(all))
  -- An error or a secret value anywhere in a list drops that whole record, not only the row.
  local function broken() error("synthetic failure") end
  for _, break_ in ipairs({
    function()
      C_StableInfo.GetStablePetInfo, C_EquipmentSet.GetItemIDs, IsTitleKnown = broken, broken, broken
      C_MajorFactions.GetRenownRewardsForLevel, C_PaperDollInfo.GetTemporaryEnchantmentInfo = broken, broken
      GetPetExperience, C_PetInfo.GetPetFoodTypes = broken, broken
    end,
    function()
      pets[2].name, sets[3][1], known[5], enchants[17].enchantID = SECRET, SECRET, SECRET, SECRET_NUMBER
      level, xp[1], activeFoods[2] = SECRET_NUMBER, SECRET_NUMBER, SECRET
    end,
  }) do
    world(); break_(); boot()
    fire("PET_STABLE_SHOW"); for _ = 1, 3 do tick(400, true) end
    none(unpack(all))
  end
  -- A failed read keeps the last good record and is tried again.
  world(); boot(); tick(); has("titles", "Corporal")
  IsTitleKnown = broken; fire("KNOWN_TITLES_UPDATE"); tick(); none("titles")
  known[3] = "Fixture Sergeant"; IsTitleKnown = function(i) return known[i] ~= nil end
  tick(300); has("titles", "Fixture Sergeant")
  -- Another pet with the same name, level and food is a new pet, not an XP change. The old pet's XP is withdrawn before
  -- the new pet's own record, even during combat, and the new XP follows at the next read.
  local function gone() has("petCare", '{"changed":true}') end
  local function swap(guid) petGUID = guid; lines = {}; fire("UNIT_PET", "player"); drain() end
  world(); boot(); none("petCare"); tick(); has("petCare", '"xp":1200')
  xp[1] = 40; combat = true; swap("Pet-0-1-1-1-200-0000000002"); gone(); tick(); none("petCare")
  combat = false; tick(); has("petCare", '"xp":40')
  swap("Pet-0-1-1-1-300-0000000003"); gone(); tick(); has("petCare", '"xp":40') -- even with the same XP
  swap(petGUID); none("petCare"); tick(); none("petCare")
  -- The client can withhold the GUID for a while. That alone is not a swap, but a pet event then is.
  petGUID = SECRET; lines = {}; fire("UNIT_HAPPINESS", "pet"); drain(); none("petCare")
  petGUID = "Pet-0-1-1-1-300-0000000003"; fire("UNIT_HAPPINESS", "pet"); drain(); none("petCare"); tick(); none("petCare")
  swap(SECRET); gone(); tick(); has("petCare", '"xp":40')
  -- XP sent in an earlier session can belong to another pet.
  local charsave = ForeverLinkCharDB
  world(); boot(charsave); gone(); tick(); has("petCare", '"xp":1200')

  -- A renamed pet refreshes the pet, and only the player's own name change refreshes the titles.
  world(); boot(); tick()
  UnitName = function() return "Fixture Renamed" end
  current = 0; fire("UNIT_NAME_UPDATE", "pet"); tick(); has("petCare", '"name":"Fixture Renamed"'); none("titles")
  fire("UNIT_NAME_UPDATE", "player"); tick(); has("titles", '"current":0')

  -- A reward track that is still loading is not sent. A fully loaded one needs no second read.
  world()
  local levels = { { level = 2 } }
  local rewardOf = { [2] = { { itemID = 9902453, name = "Fixture Tabard" } }, [6] = {} }
  C_MajorFactions.GetRenownLevels = function() return levels end
  C_MajorFactions.GetRenownRewardsForLevel = function(_, at) return rewardOf[at] end
  levels = { { level = 2 }, { level = 6 } }; boot(); tick(); none("legacyTrack")
  rewardOf[6] = { { mountID = 990401 } }; tick(60); none("legacyTrack") -- the second read differs
  rewardOf[6] = { { itemID = 16465, name = "Fixture Helm" } }; tick(60); has("legacyTrack", '"name":"Fixture Helm"')
  -- Level 0 beside earned Legacy points is not loaded yet.
  level = 0; boot(); tick(); none("legacyTrack"); tick(60); none("legacyTrack")
  level = 4; tick(60); has("legacyTrack", '{"level":4,')

  -- The PC's clock can be set back. That must not silence a panel until the clock catches up.
  world(); boot(); tick()
  clock = clock - 7200; xp[1] = 1400; enchants[16].chargesRemaining = 80
  fire("UNIT_PET_EXPERIENCE", "player"); fire("WEAPON_ENCHANT_CHANGED"); tick(); has("petCare", '"xp":1400'); has("weaponEnchants", '"charges":80')
  world(); IsTitleKnown = broken; boot(); tick(); none("titles")
  IsTitleKnown = function(i) return known[i] ~= nil end
  clock = clock - 7200; tick(); has("titles", "Corporal")
  -- A loading screen sends the coats again, so the server knows they were read after it.
  world(); boot(); tick(); has("weaponEnchants", '"id":2630')
  fire("PLAYER_ENTERING_WORLD", false, false); tick(); has("weaponEnchants", '"id":2630')

  -- Only a hunter has a stable and a pet to feed.
  world(); UnitClass = function() return "Warlock", "WARLOCK" end; boot()
  fire("PET_STABLE_SHOW"); tick(15, true); none("stable", "petCare")
  -- A list above its size limit is withdrawn, never cut.
  world(); GetNumTitles = function() return 900 end
  for i = 1, 900 do known[i] = "Fixture Title Number " .. i end
  boot(); tick(); has("titles", '"recipes":[{"name":"false"}]')
  return
end
if scenario == "beast-training" then
  -- A synthetic trainer window. Names arrive late, statuses change after teaching, and only getters may be called.
  local SECRET, combat, ticks, clock = "secret name", false, {}, now
  function issecretvalue(v) return v == SECRET end
  function InCombatLockdown() return combat end
  function time() return clock end
  C_Timer.NewTicker = function(delay, fn) if delay == 15 then ticks[#ticks + 1] = fn end end
  local function sent()
    local records, parts = {}, {}
    for _, line in ipairs(lines) do
      local seq, part, total, chunk = line:match("^FLK1 %S+ (%d+) recipes (%d+)/(%d+) %d+ (.*)$")
      if seq then
        parts[seq] = (parts[seq] or "") .. chunk
        if part == total and parts[seq]:find("!FLK2:beastTraining_", 1, true) then
          records[#records + 1] = parts[seq]:gsub('"},{"name":"', ""):gsub('\\"', '"')
        end
      end
    end
    return records
  end
  local function has(...)
    local records = sent()
    assert(#records == 1, "expected one record, got " .. #records)
    for _, text in ipairs({ ... }) do assert(records[1]:find(text, 1, true), "no " .. text .. " in " .. records[1]) end
    lines = {}
  end
  local function none() assert(#sent() == 0, "sent: " .. tostring(sent()[1])); lines = {} end
  local function lacks(text) assert(#sent() == 1 and not sent()[1]:find(text, 1, true), text .. " in " .. tostring(sent()[1])) end
  local function tick() clock = clock + 15; for _, fn in ipairs(ticks) do fn() end; drain() end
  local kind, services, filters, pet, class, acted
  local function world()
    kind, class = 3, "HUNTER"
    filters = { available = true, unavailable = true, used = true }
    pet = { "Fixture Lynx", "Cat", 59 }
    services = {
      { "Fixture Claw", "used", 0, "Rank 7", 21, 990301 },
      { "Fixture Claw", "available", 56, "Rank 8", 25, 990302 },
      { "Fixture Bite", "unavailable", 60, "Rank 8", 26, 990303, { { "Fixture Bite Rank 7", false }, { "Fixture Basics", true } } },
      { "Fixture Prowl", "available", 30, "", 15, 990304 },
    }
    Enum = Enum or {}
    Enum.TrainerType = { General = 0, Tradeskills = 2, Pet = 3 }
    Enum.TooltipDataType = { Item = 0, Spell = 1 }
    local function row(i)
      local n = 0
      for _, s in ipairs(services) do if filters[s[2]] ~= false then n = n + 1; if n == i then return s end end end
    end
    C_Trainer = { GetTrainerType = function() return kind end }
    C_TooltipInfo = { GetTrainerService = function(i) return { type = 1, id = row(i)[6] } end }
    GetTrainerServiceTypeFilter = function(name) return filters[name] end
    GetNumTrainerServices = function() local n = 0; while row(n + 1) do n = n + 1 end; return n end
    GetTrainerServiceInfo = function(i) local s = row(i); return s[1], s[2], 4100 + i, s[3], s[4] end
    GetTrainerServiceCost = function(i) return row(i)[5], false end
    GetTrainerServiceNumAbilityReq = function(i) return #(row(i)[7] or {}) end
    GetTrainerServiceAbilityReq = function(i, j) return unpack(row(i)[7][j]) end
    for _, name in ipairs({ "BuyTrainerService", "SelectTrainerService", "SetTrainerServiceTypeFilter", "CloseTrainer" }) do
      _G[name] = function() acted = name end
    end
    UnitClass = function() return class, class end
    UnitExists = function(unit) return unit == "pet" and pet ~= nil end
    UnitName = function(unit) if unit == "pet" then return pet and pet[1] end return "Oak" end
    UnitCreatureFamily = function() return pet and pet[2] end
    UnitLevel = function(unit) if unit == "pet" then return pet and pet[3] end return 60 end
  end
  local function boot(saved)
    ForeverLinkDB, ForeverLinkCharDB = {}, saved or {}
    for i = #handlers, 1, -1 do handlers[i] = nil end
    timers, lines, ticks, combat, acted = {}, {}, {}, false, nil
    assert(loadfile(path))("ForeverLink", {})
    fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", true, false); drain()
  end
  local function open() lines = {}; fire("TRAINER_SHOW"); drain() end

  world(); boot()
  if arg[3] == "capture" then
    clock = now
    fire("TRAINER_SHOW"); drain()
    io.write(table.concat(lines, "\n"), "\n")
    return
  end
  tick(); none(); open()
  local first = clock
  has('"names":["Fixture Claw","Fixture Bite","Fixture Bite Rank 7","Fixture Prowl"]', '"pet":{"family":"Cat","level":59,"name":"Fixture Lynx"}',
    '"readAt":' .. first, '"rows":"1,1,7,21,0,990301,;1,2,8,25,56,990302,;2,3,8,26,60,990303,3;4,2,,15,30,990304,"')
  -- The same list is not sent again. Teaching one ability changes it, and the proof that it could be taught stays.
  fire("TRAINER_UPDATE"); drain(); none()
  services[2][2], services[2][3] = "used", 0
  clock = clock + 5; fire("TRAINER_UPDATE"); fire("TRAINER_UPDATE"); drain()
  has('1,1,8,25,0,990302,', '"earlier":[{"at":' .. first .. ',"family":"Cat","rows":"1,2,8,990302"}]')
  fire("TRAINER_CLOSED"); none()
  -- After the next login the last read is sent once more with its own date.
  local kept, when = ForeverLinkCharDB, clock
  clock = clock + 86400; world(); boot(kept); tick(); has('"readAt":' .. when); tick(); none()
  -- Another pet with another list: what was proven before stays beside it. A blocked ability is no proof.
  pet, services = { "Fixture Owl", "Owl", 60 }, { { "Fixture Claw", "available", 1, "Rank 1", 1, 990300 } }
  open(); has('"rows":"1,2,1,1,1,990300,"', '"family":"Cat"', ',1,7,990301', ',2,8,990302', ',2,,990304'); fire("TRAINER_CLOSED")
  assert(not ForeverLinkCharDB.beastTraining.earlier[1].rows:find("990303", 1, true), "a blocked ability passed as learned")

  -- Closed before the names came: nothing is recorded, and the earlier read stays.
  kept = ForeverLinkCharDB
  world(); services[1][1] = nil; boot(kept); tick(); lines = {}
  local before = kept.beastTraining.readAt
  open(); none(); fire("TRAINER_CLOSED"); drain(); tick(); none()
  assert(kept.beastTraining.readAt == before)
  lines = {}; fire("TRAINER_SHOW"); fire("TRAINER_CLOSED"); drain(); none()
  -- The names come while it is open.
  services[1][1] = nil; open(); none(); services[1][1] = "Fixture Claw"; fire("TRAINER_SERVICE_INFO_NAME_UPDATE"); drain(); has("990301")
  -- The rank text comes later still. The ability is not listed twice.
  world(); services = { { "Fixture Claw", "available", 56, nil, 25, 990302 } }; boot(); open(); has('"rows":"1,2,,25,56,990302,"')
  services[1][4] = "Rank 8"; fire("TRAINER_SERVICE_INFO_NAME_UPDATE"); drain(); lacks("earlier"); has('"rows":"1,2,8,25,56,990302,"')

  -- A filter hides rows. The record says which, and the filter is left alone.
  world(); boot(); filters.available = false; open(); has('"hidden":["available"]', '"rows":"1,1,7,21,0,990301,;2,3,8'); assert(not acted, acted)
  -- Class and profession trainers use the same window.
  for _, other in ipairs({ 0, 2 }) do world(); kind = other; boot(); open(); fire("TRAINER_UPDATE"); drain(); tick(); none() end
  world(); class = "WARRIOR"; boot(); open(); tick(); none()
  world(); pet = nil; boot(); open(); none()
  -- One hidden value drops the read. Combat delays it until the next tick outside combat.
  for column = 1, 5 do world(); services[2][column] = SECRET; boot(); open(); none() end
  world(); pet[2] = SECRET; boot(); open(); none()
  world(); filters.used = SECRET; boot(); open(); none()
  world(); services[2][6] = SECRET; boot(); open(); has("1,2,8,25,56,,") -- the number of the spell is an extra
  world(); boot(); combat = true; open(); tick(); none(); combat = false; tick(); has("990302")
  -- The window can open before the list is there. No rows is no reading: the last one stays, and the rows are read when they come.
  world(); boot(); open(); has("990302"); kept = ForeverLinkCharDB; before = kept.beastTraining.rows
  world(); local late = services; services = {}; boot(kept); tick(); lines = {}
  open(); none(); tick(); none(); assert(kept.beastTraining.rows == before, "an empty list replaced a reading")
  clock = clock + 5; services = late; services[2][2] = "used"; fire("TRAINER_UPDATE"); drain(); has("1,1,8,25,56,990302,")
  -- The record stays whole within its limit.
  world(); services = {}
  for i = 1, 300 do services[i] = { "Fixture Ability " .. math.ceil(i / 10), "available", 10 + i % 50, "Rank " .. i % 10 + 1, 20, 990300 + i } end
  boot(); open(); assert(sent()[1] and not sent()[1]:find('"name":"false"', 1, true)); has('"rows":"1,2,2,20,11,990301,;')
  assert(not acted, acted)
  -- Without the functions nothing is sent.
  world(); C_Trainer = nil; boot(); open(); none()
  world(); GetTrainerServiceTypeFilter = nil; boot(); open(); none()
  return
end
if scenario == "deaths" then
  -- The client's death recap is restricted until combat ends. Creature names stay; other players' never leave.
  local restricted, combat, secret = true, true, {}
  function issecretvalue(v) return v == secret end
  InCombatLockdown = function() return combat end
  -- The plain name is a deprecated twin that a client can lack. Only the C_ one is certain.
  IsEncounterInProgress, C_InstanceEncounter = nil, { IsEncounterInProgress = function() return true end }
  GetRealZoneText = function() return "Fixture Depths" end
  GetInstanceInfo = function() return "Fixture Depths", "party", 1, "Normal", 5, 0, false, 230 end
  local events = {}
  C_DeathRecap = {GetRecapEvents = function() return restricted and secret or events end,
    GetRecapMaxHealth = function() return 3000 end}
  local function step() local due = timers; timers = {}; for _, fn in ipairs(due) do fn() end end
  local function sent()
    local n = 0
    for _, line in ipairs(lines) do if line:find("!FLK2:deaths", 1, true) then n = n + 1 end end
    return n
  end
  local died = now
  fire("PLAYER_DEAD")
  step(); assert(sent() == 0, "read in combat")
  combat = false
  step(); assert(sent() == 0 and not (ForeverLinkCharDB or {}).deaths, "published a restricted recap")
  restricted = false
  events = {{timestamp = died - 400, amount = 5, sourceGUID = "Creature-0-1-1-1-1-1", sourceName = "Stale Mob"}}
  step(); assert(sent() == 0, "published an earlier death's recap")
  events = {
    {timestamp = died - 0.5, event = "SPELL_DAMAGE", spellId = 13341, spellName = "Fire Blast", amount = 900, overkill = 120,
      currentHP = 780, sourceName = "Fixture Geomancer", sourceGUID = "Creature-0-1-230-1-8000-1"},
    {timestamp = died - 4, event = "SWING_DAMAGE", amount = 1500, overkill = -1, currentHP = 2280,
      sourceName = "Fixture Guard", sourceGUID = "Creature-0-1-230-1-8001-1"},
    {timestamp = died - 2, event = "SPELL_DAMAGE", spellId = 133, spellName = "Fireball", amount = 10, currentHP = 790,
      sourceName = "PrivatePlayer", sourceGUID = "Player-1-0001"},
    {timestamp = died - 3, event = "ENVIRONMENTAL_DAMAGE", environmentalType = "Lava", amount = 20, currentHP = 800},
  }
  step()
  assert(sent() > 0, "recap was not sent after combat")
  local before = sent()
  step(); assert(sent() == before, "sent the same death twice")
  assert(not table.concat(lines):find("PrivatePlayer", 1, true), "another player's name was sent")
  io.write(table.concat(lines, "\n"), "\n")
  assert(ForeverLinkCharDB.deaths[1].boss == true and ForeverLinkCharDB.deaths[1].bossRead == true, "a boss death was saved as an ordinary one")
  for _, read in ipairs({ { false }, { nil }, { "error" } }) do
    now = now + 60
    C_InstanceEncounter.IsEncounterInProgress = function() if read[1] == "error" then error("restricted") end return read[1] end
    events = { { timestamp = now - 1, amount = 5, sourceGUID = "Creature-0-1-1-1-1-1", sourceName = "Fixture Mob" } }
    fire("PLAYER_DEAD"); step(); step()
    local death = ForeverLinkCharDB.deaths[1]
    assert(death.at == now, "the next death is missing")
    if read[1] == false then assert(death.boss == false and death.bossRead == true, "a read false was lost")
    else assert(death.boss == nil and death.bossRead == nil, "an unread boss state was saved as no boss") end
  end
  return
end
if scenario == "summary" then
  -- Auctionator's default full scan: browse results, never a listing download. Nothing here may query.
  local bus, requests = {}, 0
  local secret = 987654321
  function issecretvalue(v) return v == secret end
  local function forbidden() requests = requests + 1 end
  C_AuctionHouse = {ReplicateItems = forbidden, SendSearchQuery = forbidden, SendBrowseQuery = forbidden,
    RequestMoreBrowseResults = forbidden, QueryOwnedAuctions = function() end,
    GetNumOwnedAuctions = function() return 0 end, GetNumReplicateItems = function() return 0 end}
  Auctionator = {IncrementalScan = {Events = {ScanComplete = "done"}}, EventBus = {
    Register = function(_, listener, names)
      assert(#names == 1 and names[1] == "done")
      bus[#bus + 1] = listener
    end}}
  local function complete(rows) for _, l in ipairs(bus) do l:ReceiveEvent("done", rows) end end
  local function finish() while #timers > 0 do table.remove(timers, 1)() end end
  local function records()
    local out, body = {}, ""
    for _, line in ipairs(lines) do
      local part, total, chunk = line:match("^FLK1 %S+ %d+ ahScan (%d+)/(%d+) %d+ (.*)$")
      if part then
        body = body .. chunk
        if part == total then out[#out + 1], body = body, "" end
      end
    end
    return out
  end
  local function row(id, price, count) return {itemKey = {itemID = id, itemLevel = 1}, minPrice = price, totalQuantity = count, private = "PrivateSeller"} end
  local function open(zone, map)
    now = now + 1000
    GetRealZoneText = function() return zone end
    C_Map.GetBestMapForUnit = function() return map end
    fire("AUCTION_HOUSE_SHOW"); finish()
  end
  open("Elwynn Forest", 1429)
  local rows = {row(201, 90, 4), row(202, 15, 1), row(201, 80, 3), row(203, 0, 5), row(204, 10, 0), row(secret, 5, 5),
    row(205, secret, 5), {minPrice = 1, totalQuantity = 1}, "broken"}
  complete(rows)
  assert(#records() == 0, "read the scan inside Auctionator's callback")
  finish()
  local expected = '{"at":' .. now .. ',"items":[[201,80,0,7,80,[]],[202,15,0,1,15,[]]],"market":"faction","ref":[]}'
  assert(#records() == 1 and records()[1] == expected, records()[1])
  fire("AUCTION_HOUSE_CLOSED"); finish()
  now = now + 60
  complete(rows); finish()
  assert(#records() == 1, "read a scan outside a visit")
  open("Tanaris", 1446)
  assert(#bus == 1, "registered again on the second visit")
  complete(nil); complete({}); finish()
  assert(#records() == 1, "an empty scan was published")
  -- The window can close before a large scan is read; it still belongs to that visit.
  rows = {}
  for i = 1, 5000 do rows[i] = row(3000 + i, i, 2) end
  complete(rows)
  table.remove(timers, 1)()
  fire("AUCTION_HOUSE_CLOSED"); finish()
  local scans = records()
  assert(#scans == 2 and scans[2]:find('"market":"neutral"', 1, true) and scans[2]:find("[8000,5000,0,2,5000,[]]", 1, true))
  -- A listing scan from this visit has the quantity at each price: a quick scan minutes later must not replace it.
  open("Elwynn Forest", 1429)
  C_AuctionHouse.GetNumReplicateItems = function() return 1 end
  C_AuctionHouse.GetReplicateItemInfo = function()
    return "Fixture", nil, 2, nil, nil, nil, nil, nil, nil, 200, nil, nil, nil, nil, nil, nil, 301, true
  end
  fire("REPLICATE_ITEM_LIST_UPDATE"); finish()
  now = now + 60
  complete({row(301, 100, 2)}); finish()
  assert(#records() == 3, "a quick scan replaced a listing scan")
  now = now + 900
  complete({row(301, 95, 2)}); finish()
  scans = records()
  assert(#scans == 4 and scans[4]:find("[301,95,0,2,95,[]]", 1, true), "a later quick scan was dropped")
  -- Auctionator reports the end only after it has stored every price. A window closed meanwhile loses nothing.
  fire("AUCTION_HOUSE_CLOSED"); finish()
  open("Elwynn Forest", 1429)
  fire("AUCTION_HOUSE_CLOSED"); finish()
  now = now + 3
  complete({row(302, 95, 2)}); finish()
  scans = records()
  assert(#scans == 5 and scans[5]:find("[302,95,0,2,95,[]]", 1, true) and scans[5]:find('"market":"faction"', 1, true), "a scan that ended at the close was lost")
  -- /reload before the next frame.
  open("Elwynn Forest", 1429)
  complete({row(303, 95, 2)})
  fire("PLAYER_LOGOUT")
  assert(#records() == 6 and records()[6]:find("[303,95,", 1, true), "/reload lost a finished quick scan")
  finish(); assert(#records() == 6, "sent again after the logout")
  assert(not readFailures(), "a kept scan was reported as a failure")
  assert(requests == 0, "ForeverLink queried the auction house")
  assert(not table.concat(lines):find("Private", 1, true))
  io.write(table.concat(lines, "\n"), "\n")
  return
end
if scenario == "replicate" or scenario == "replicate-size" or scenario == "replicate-coverage" or scenario == "replicate-logout" or scenario == "replicate-batch" then
  local event = "REPLICATE_ITEM_LIST_UPDATE"
  local rows, reads, requests, count, largest, callbacks = {}, 0, 0, 0, 0, 0
  local secret = 987654321
  function issecretvalue(v) return v == secret end
  local function forbidden() requests = requests + 1 end
  C_AuctionHouse = {
    ReplicateItems = forbidden, SendSearchQuery = forbidden, SendBrowseQuery = forbidden,
    QueryOwnedAuctions = function() queries = queries + 1 end,
    GetNumOwnedAuctions = function() return 0 end, GetOwnedAuctionInfo = forbidden,
    GetNumReplicateItems = function() return count end,
    GetReplicateItemInfo = function(i)
      reads = reads + 1
      local row = rows[i + 1]
      if not row then return end
      if row.fail then error("buffer closed") end
      row.reads = (row.reads or 0) + 1
      local ready = row.hidden and secret or row.reads > (row.wait or 0)
      -- Forever returns count, total buyout, itemID and hasAllInfo at 3, 10, 17 and 18. An uncached item has the first
      -- three already (priced). Without that mark the row waits for its price too.
      local price = (ready or row.priced) and row[3] or nil
      return "Fixture", nil, row[2], nil, nil, nil, nil, nil, nil, price, nil, "PrivateBidder",
        nil, "PrivateSeller", "PrivateSeller-Full", nil, row[1], ready
    end,
    GetReplicateItemLink = function(i) return rows[i + 1].link end,
  }
  local function step()
    local before = reads
    callbacks = callbacks + 1
    assert(callbacks < 2000, "unbounded replicate retries")
    table.remove(timers, 1)()
    largest = math.max(largest, reads - before)
    assert(largest <= 500, "too many replicate rows in one callback")
  end
  local function finish()
    while #timers > 0 do step() end
    assert(requests == 0, "ForeverLink initiated a market scan, search or browse query")
  end
  local function records()
    local out, chunks, bytes, maxBytes = {}, {}, 0, 0
    for _, line in ipairs(lines) do
      local seq, part, total, chunk = line:match("^FLK1 %S+ (%d+) ahScan (%d+)/(%d+) %d+ (.*)$")
      if seq then
        assert(#chunk <= 1600 and tonumber(total) <= 4096, "companion part limit exceeded")
        assert(not chunk:find("Private", 1, true) and not chunk:find("owner", 1, true))
        chunks[seq] = chunks[seq] or {}
        assert(#chunks[seq] + 1 == tonumber(part))
        table.insert(chunks[seq], chunk)
        bytes, maxBytes = bytes + #chunk, math.max(maxBytes, #chunk)
        if part == total then
          out[#out + 1] = table.concat(chunks[seq])
          chunks[seq] = nil
        end
      end
    end
    assert(next(chunks) == nil, "incomplete wire record")
    assert(not ForeverLinkDB.last.ahScan, "scan persisted in SavedVariables")
    return out, bytes, maxBytes
  end
  local function open(neutral)
    now = now + 10
    GetRealZoneText = function() return neutral and "Tanaris" or "Elwynn Forest" end
    C_Map.GetBestMapForUnit = function() return neutral and 1446 or 1429 end
    local before = queries
    fire("AUCTION_HOUSE_SHOW")
    assert(queries == before, "owned query should wait for the UI")
    finish()
    assert(queries == before + 1, "missing fallback query for the player's own auctions")
  end
  local function close()
    fire("AUCTION_HOUSE_CLOSED")
    finish()
  end
  local function update()
    count = #rows
    fire(event)
  end
  assert(createdFrames[1].events[event], "replicate event not registered")
  if scenario == "replicate-logout" then
    -- /reload at the open auction house never closes it. A batch that DungeonsForeverProf completed a moment ago is
    -- written during PLAYER_LOGOUT, without timers.
    DungeonsForeverProfDB = {prof = {auctionFullScans = {}}}
    open(false)
    now = now + 1
    local scans = DungeonsForeverProfDB.prof.auctionFullScans
    scans.half = {c = false, t = now, completedAt = now, items = {[205] = {p = 5, q = 5}}}
    scans.done = {c = true, t = now, completedAt = now, items = {[204] = {p = 200, q = 2, d = {{200, 2}}}}, ref = {}}
    assert(#records() == 0)
    local log, pads = C_Log.LogMessage, 0
    C_Log.LogMessage = function(text) if text:sub(1, 4) == "FLKP" then pads = pads + 1 end log(text) end
    fire("PLAYER_LOGOUT") -- no timer runs after this: every part and the padding are already written
    C_Log.LogMessage = log
    assert(pads == 25, "logout scan was not flushed to disk")
    local sent = records()
    assert(#sent == 1 and sent[1]:find('[204,200,2,2,200,', 1, true) and sent[1]:find('"market":"faction"', 1, true),
      "scan waiting at logout was lost")
    assert(ForeverLinkDB.lastAuctionScanAt == now, "logout scan did not advance the timestamp")
    fire("PLAYER_LOGOUT")
    assert(#records() == 1, "logout repeated a written scan")
    -- /reload while our own read of a large list is under way.
    now = now + 1000
    close(); open(false)
    rows = {}
    for i = 1, 1000 do rows[i] = {206, 1, 50} end
    now = now + 1; update()
    table.remove(timers, 1)()
    assert(#records() == 1)
    fire("PLAYER_LOGOUT")
    assert(#records() == 2 and records()[2]:find('[206,50,1000,1000,50,', 1, true), "/reload lost the scan being read")
    -- A list that no longer matches is not guessed at. The reason goes out instead.
    timers = {}
    now = now + 1000
    close(); open(false)
    now = now + 1; update()
    table.remove(timers, 1)()
    count = 5
    fire("PLAYER_LOGOUT")
    assert(#records() == 2, "a partial scan was sent at logout")
    assert(readFailures():find('"reason":"changed"', 1, true), readFailures())
  elseif scenario == "replicate-batch" then
    -- DungeonsForeverProf completes a scan while the auction house stays open.
    local tickers = {}
    C_Timer.NewTicker = function(delay, fn)
      local ticker = {delay = delay, fn = fn, Cancel = function(self) self.cancelled = true end}
      tickers[#tickers + 1] = ticker
      return ticker
    end
    local function running()
      local out = {}
      for _, t in ipairs(tickers) do if not t.cancelled then out[#out + 1] = t end end
      return out
    end
    -- Time passes in the open window. Only five-second steps, as in the game.
    local function wait(seconds)
      for _ = 5, seconds, 5 do now = now + 5; for _, t in ipairs(running()) do t.fn() end; finish() end
    end
    local function batch(id, more)
      local out = {c = true, t = now, completedAt = now, items = {[id] = {p = 130, q = 9, d = {{120, 4}, {140, 5}}}}, ref = {[id + 1] = {p = 7, q = 3}}}
      for key, value in pairs(more or {}) do out[key] = value end
      DungeonsForeverProfDB.prof.auctionFullScans.house = out
      return out
    end
    open(false)
    assert(#running() == 0, "a timer without DungeonsForeverProf")
    close()
    DungeonsForeverProfDB = {prof = {auctionFullScans = {}}}
    now = now + 10
    batch(290) -- before the visit
    open(false)
    assert(#running() == 1, "one timer while the window is open")
    wait(20)
    assert(#records() == 0, "a batch of an earlier visit was sent")
    -- A batch that is still being written is never read.
    local half = batch(300, {c = false}); wait(20)
    half.c = secret; wait(20)
    assert(#records() == 0, "a half-written batch was sent")
    half.c, half.completedAt = true, now
    wait(10)
    local sent = records()
    assert(#sent == 1, "a completed batch must go out within ten seconds, not at close")
    assert(sent[1] == '{"at":' .. (now - 10) .. ',"items":[[300,120,4,9,130,[[120,4],[140,5]]]],"market":"faction","ref":[[301,7,3]]}', sent[1])
    wait(60); assert(#records() == 1, "sent the same batch twice")
    -- A second scan of the same visit.
    now = now + 900; batch(310); wait(10)
    assert(#records() == 2 and records()[2]:find("[310,", 1, true), "lost a later scan of the visit")
    close(); assert(#records() == 2 and #running() == 0, "sent again at close, or the timer went on")
    -- Our own read of the list goes out at once. The batch of that list has fewer price levels and is not sent.
    open(true)
    rows = {{320, 2, 200}, {321, 1, 50}}
    now = now + 1; update()
    batch(320); finish()
    assert(#records() == 3 and records()[3]:find("[321,50,1,1,50,[[50,1]]]", 1, true), "our own read must not wait for the close")
    now = now + 3; DungeonsForeverProfDB.prof.auctionFullScans.house.completedAt = now
    wait(30); assert(#records() == 3, "the batch of a list that was already sent")
    close(); assert(#records() == 3, "a poorer batch replaced our own read at close")
    -- The next list of the visit: our own read of it fails, so its batch is used.
    open(true); now = now + 1; rows = {{330, 1, 10}}; update(); finish()
    assert(#records() == 4)
    now = now + 900; rows = {}
    for i = 1, 100 do rows[i] = {340, 1, 10, wait = i > 80 and 100 or 0} end
    update(); finish(); batch(340); wait(10)
    assert(#records() == 5 and records()[5]:find("[340,120,", 1, true), "lost the batch of a newer list")
    close(); assert(#records() == 5)
    -- Our own read is slow: the batch does not wait for it for long, and the read does not repeat it.
    open(false); now = now + 1; rows = {}
    for i = 1, 5000 do rows[i] = {350, 1, 10} end
    count = #rows; fire(event); step(); batch(350)
    now = now + 4; running()[1].fn(); assert(#records() == 5)
    now = now + 5; running()[1].fn(); finish()
    assert(#records() == 6 and records()[6]:find("[350,120,", 1, true), "waited too long for our own read")
    close(); assert(#records() == 6, "one list sent twice")
    -- Auctionator's quick scan has no price levels. It never replaces a batch, and a batch follows it.
    Auctionator = {IncrementalScan = {Events = {ScanComplete = "done"}}, EventBus = {Register = function(self, l) self.l = l end}}
    local function quick(id) Auctionator.EventBus.l:ReceiveEvent("done", {{itemKey = {itemID = id}, minPrice = 5, totalQuantity = 1}}); finish() end
    open(false); now = now + 1; batch(360); now = now + 2; quick(361)
    assert(#records() == 7 and records()[7]:find("[360,", 1, true), "a quick scan replaced a batch")
    now = now + 1000; quick(362)
    assert(#records() == 8 and records()[8]:find("[362,", 1, true), "a quick scan must not wait for the close")
    now = now + 5; batch(363); wait(10)
    assert(#records() == 9 and records()[9]:find("[363,", 1, true), "a batch after a quick scan was lost")
    -- The window closes, or the player logs out, while a large batch is being copied.
    for _, how in ipairs({"close", "logout"}) do
      local before = #records()
      now = now + 1000
      close(); open(false)
      now = now + 1
      local large = {}
      for i = 1, 7400 do large[400000 + i] = {p = i, q = 2} end
      batch(370, {items = {[370] = {p = 130, q = 9, d = {{120, 9}}}}, ref = large})
      now = now + 5; running()[1].fn()
      local ids, begin = 0, #timers
      assert(begin == 1 and #records() == before, "the copy must start in a later frame")
      for _ = 1, 3 do table.remove(timers, 1)() end
      assert(#records() == before, "a large batch in three frames")
      if how == "close" then close() else fire("PLAYER_LOGOUT") end
      local text = records()[before + 1]
      for _ in text:gmatch("%[4%d%d%d%d%d,") do ids = ids + 1 end
      assert(#records() == before + 1 and ids == 7400, how .. " lost part of the batch: " .. ids)
      finish(); assert(#records() == before + 1, how .. " sent the batch twice")
    end
    -- The other addon drops a batch while it is copied: nothing of it is sent.
    close(); now = now + 1000; open(false); now = now + 1
    local gone = batch(380, {ref = (function() local out = {}; for i = 1, 900 do out[i] = {p = 1, q = 1} end return out end)()})
    local before = #records()
    now = now + 5; running()[#running()].fn(); table.remove(timers, 1)(); gone.c = false; finish()
    assert(#records() == before, "sent a batch that was withdrawn")
  elseif scenario == "replicate-coverage" then
    for _, resolved in ipairs({95, 94}) do
      open(false)
      rows = {}
      -- One listing resolves on the last retry. Each missing listing counts
      -- separately even though all 100 share the same item ID.
      for i = 1, resolved do rows[i] = {701, 2, 200} end
      rows[resolved].wait = 8
      for i = resolved + 1, 100 do rows[i] = {701, 2, 2, wait = 100} end
      update(); close()
      assert(rows[1].reads == 1 and rows[resolved].reads == 9 and rows[100].reads == 9)
      local scans = records()
      assert(#scans == 1, "expected only the 95% capture, got " .. #scans .. " at " .. resolved .. "%")
      assert(scans[1]:find('"unresolved":5', 1, true) and scans[1]:find('[701,100,190,190,100,[[100,190]]]', 1, true))
      assert(ForeverLinkDB.lastAuctionScanAt == 1796400010, "rejected scan advanced the timestamp")
      local failed = readFailures()
      if resolved == 95 then assert(not failed, failed)
      else
        assert(failed:find('"house":"faction"', 1, true) and failed:find('"kind":"scan"', 1, true) and failed:find('"listed":100', 1, true)
          and failed:find('"read":94', 1, true) and failed:find('"reason":"unreadable"', 1, true), failed)
      end
    end
    -- hasAllInfo waits for the item's name. Count, buyout and ID are there at once, so such a row counts on its first read.
    open(true)
    rows = {}
    for i = 1, 100 do rows[i] = {702, 2, 200, wait = i > 80 and 100 or 0, priced = true} end
    update(); close()
    local scans = records()
    assert(rows[100].reads == 1 and #scans == 2, "uncached items cost the whole scan")
    assert(scans[2]:find('[702,100,200,200,100,[[100,200]]]', 1, true) and not scans[2]:find("unresolved", 1, true), scans[2])
  elseif scenario == "replicate-size" then
    for i = 1, 20000 do rows[i] = {100000 + i, 3, 300000000 + 3 * i} end
    open(true)
    update()
    assert(reads == 0, "event handler read the list synchronously")
    step()
    assert(reads > 0 and reads < count and #records() == 0)
    now = now + 2
    close() -- the client still exposes the same list
    local scans, bytes, maxBytes = records()
    assert(reads == count and #scans == 1 and scans[1]:find('"at":' .. now, 1, true))
    assert(scans[1]:find('"market":"neutral"', 1, true))
    local _, items = scans[1]:gsub("%[%d+,1000%d+,3,3,1000%d+,%[%[", "")
    assert(items == count, "truncated large scan")
    local parts = 0
    for _, line in ipairs(lines) do if line:find(" ahScan ", 1, true) then parts = parts + 1 end end
    io.stderr:write(string.format("%d rows, %d bytes, %d parts, max %d bytes/part, max %d reads/callback\n",
      count, bytes, parts, maxBytes, largest))
  else
    rows = {{101, 1, 90}, {101, 2, 40}, {101, 4, 80}, {101, 3, 30, wait = 1},
      {101, 1, 30}, {101, 1, 40}, {101, 1, 50}, {101, 1, 60}, {102, 2, 15},
      {103, 1, 0}, {104, 2}, {105, 0, 5}, {secret, 2, 2}, {106, secret, 2}, {107, 1, secret},
      {nil, 2, 200, link = "|Hitem:108:0|h[Fixture]|h"}, {110, 2, 100, hidden = true},
      {111, 2, 0, wait = 100, priced = true}}
    update(); finish()
    assert(reads == 0, "read outside a visit")
    open(false)
    assert(reads == 0, "replayed a stale buffer on open")
    count = secret; fire(event); finish()
    count = 0; fire(event); finish()
    assert(reads == 0)
    update(); fire(event)
    step()
    assert(#records() == 0, "published before pending item data was ready")
    now = now + 1
    finish()
    local scans = records()
    assert(#scans == 1 and rows[4].reads == 2, "missing or repeated scan")
    assert(scans[1] == '{"at":' .. now .. ',"items":[[101,10,3,14,10,[[10,3],[20,6],[30,1],[40,1],[50,1]]],' ..
      '[102,7.5000,2,2,7.5000,[[7.5000,2]]],[108,100,2,2,100,[[100,2]]]],"market":"faction","ref":[]}', scans[1])
    now = now + 1
    rows[1], rows[9] = rows[9], rows[1] -- item data can become ready in a different order
    fire(event); finish()
    assert(#records() == 1, "delayed duplicate update")
    now = now + 901
    rows = {{109, 2, 300}}
    update(); finish(); close()
    assert(#records() == 2, "another full scan in one visit was lost or duplicated")
    -- Losing the buffer, even with a stale count, must never publish the prefix.
    for _, lost in ipairs({"empty", "nil", "error", "pending", "replaced", "reopened"}) do
      open(true)
      rows = {}
      for i = 1, 650 do rows[i] = {110, 1, 100} end
      update(); step()
      fire("AUCTION_HOUSE_CLOSED")
      if lost == "empty" then count = 0
      elseif lost == "nil" then rows = {}
      elseif lost == "error" then rows[650].fail = true
      elseif lost == "replaced" then rows[650] = {111, 2, 200}; fire(event)
      elseif lost == "reopened" then fire("AUCTION_HOUSE_SHOW"); fire("AUCTION_HOUSE_CLOSED")
      else
        for i = 618, 650 do rows[i].wait = 100 end -- 33/650 exceeds 5%
      end
      finish()
      assert(#records() == 2, "partial scan after " .. lost)
    end
    local function batch(at)
      DungeonsForeverProfDB = {prof = {auctionFullScans = {
        done = {c = true, completedAt = at, items = {[201] = {p = 125, q = 4, d = {{120, 4}}}},
          ref = {[202] = {p = secret, q = 2}}},
        pending = {c = false, completedAt = at + 1}, hidden = {c = true, completedAt = secret},
      }}}
    end
    open(true); batch(now); close()
    scans = records()
    assert(#scans == 3 and scans[3]:find('[201,120,4,4,125,[[120,4]]]', 1, true) and not scans[3]:find('202,'))
    open(true); batch(now)
    now = now + 1
    rows = {{203, 5, 500}}
    update(); finish(); close()
    scans = records()
    assert(#scans == 4 and scans[4]:find('[203,100,5,5,100,', 1, true), "older batch beat replicate")
    open(false); now = now + 1; update(); finish()
    assert(#records() == 5, "a finished scan waited for the window to close")
    now = now + 2
    batch(now); close()
    assert(#records() == 5, "the batch of the same list replaced our own read")
    open(false); batch(now); update(); count = 0; close()
    scans = records()
    assert(#scans == 6 and scans[6]:find('[201,120,', 1, true), "lost fallback after failed read")
    -- Replay the event while JSON is being prepared, then close before the writes finish.
    DungeonsForeverProfDB = nil
    open(false)
    rows = {}
    for i = 1, 1000 do rows[i] = {3000 + i, 1, i} end
    local before = reads
    update()
    while reads - before < count do step() end
    step()
    now = now + 1
    update(); close()
    assert(#records() == 7, "duplicate scan during encoding")
  end
  io.write(table.concat(lines, "\n"), "\n")
  return
end
if scenario == "recipes-empty" then
  local ids, info = C_TradeSkillUI.GetAllRecipeIDs, C_TradeSkillUI.GetRecipeInfo
  local function count(text) return select(2, table.concat(lines, "\n"):gsub(text, "")) end
  fire("TRADE_SKILL_SHOW"); drain()
  local good, saved = ForeverLinkDB.last.recipes, ForeverLinkCharDB.recipes.Alchemy
  assert(good and #saved.recipes == 1, "learned recipe missing")
  -- The window can open before its list loads, hold only unlearned recipes, or never answer.
  local reads = 0
  for _, broken in ipairs({
    function() C_TradeSkillUI.GetAllRecipeIDs = function() reads = reads + 1; return {} end end,
    function() C_TradeSkillUI.GetAllRecipeIDs = function() reads = reads + 1; return ids() end
      C_TradeSkillUI.GetRecipeInfo = function(id) return {name = "Unknown " .. id, learned = false} end end,
    function() C_TradeSkillUI.GetRecipeInfo = function() end end,
  }) do
    broken()
    now, reads = now + 60, 0
    fire("TRADE_SKILL_SHOW"); drain()
    assert(ForeverLinkDB.last.recipes == good and ForeverLinkCharDB.recipes.Alchemy == saved, "empty read replaced the last good recipes")
    assert(count(' recipes 1/1 %d+ {"count":0') == 0, "empty recipe list published")
    assert(reads > 4 and reads <= 24, "empty list needs bounded retries, got " .. reads)
  end
  -- A list that loads late is picked up without reopening the window.
  local late = 0
  C_TradeSkillUI.GetRecipeInfo = info
  C_TradeSkillUI.GetAllRecipeIDs = function() late = late + 1; return late > 2 and ids() or {} end
  now = now + 3600
  fire("TRADE_SKILL_SHOW"); drain()
  assert(ForeverLinkDB.last.recipes.t == now and #ForeverLinkCharDB.recipes.Alchemy.recipes == 1, "late recipe list missed")
  -- Closing the window ends the retries.
  C_TradeSkillUI.GetAllRecipeIDs = function() reads = reads + 1; return {} end
  fire("TRADE_SKILL_SHOW"); table.remove(timers, 1)()
  reads = 0
  fire("TRADE_SKILL_CLOSE"); drain()
  assert(reads == 0, "read a closed profession window")
  return
end
if scenario == "recipes-replay" then
  drain()
  local function sent(profession)
    local found = {}
    for _, line in ipairs(lines) do
      local at, body = line:match("^FLK1 %S+ %d+ recipes 1/1 (%d+) (.*)$")
      if body and body:find('"profession":"' .. profession .. '"', 1, true) then found[#found + 1] = {at = tonumber(at), body = body} end
    end
    return found
  end
  local alchemy, cooking = sent("Alchemy"), sent("Cooking")
  assert(#alchemy == 1 and alchemy[1].at == now - 7200, "a saved list must return with its own capture time")
  assert(alchemy[1].body:find("Fixture 990201", 1, true), "saved recipes missing")
  assert(table.concat(lines, "\n"):find("_Alchemy", 1, true), "saved colors missing")
  -- Older addons kept no time. The list dates from the first release, so any dated copy wins.
  assert(#cooking == 1 and cooking[1].at <= 1796448664 and cooking[1].at <= now, "undated list must not look recent")
  assert(#sent("Tailoring") == 0, "a profession this character dropped came back")
  -- A loading screen repeats the sync, not the lists.
  fire("PLAYER_ENTERING_WORLD", false, false); drain()
  assert(#sent("Alchemy") == 1, "saved lists repeated after a loading screen")
  -- Opening the window stores the time that the next login sends.
  now = now + 60
  fire("TRADE_SKILL_SHOW"); drain()
  assert(ForeverLinkCharDB.recipeSaves.Alchemy.t == now, "capture time not saved")
  io.write(table.concat(lines, "\n"), "\n")
  return
end
if scenario == "recipes-tabs" then
  drain()
  -- The Forever window switches professions on side tabs. Each one is on screen for half a second.
  local timed, open = {}, nil
  local books = {[171] = {"Alchemy", 3171}, [129] = {"First Aid", 3275}, [185] = {"Cooking", 2538}}
  local lists, changing, unloaded = nil, false, {}
  C_Timer.After = function(delay, fn) timed[#timed + 1] = {at = now + delay, run = fn} end
  local function advance(seconds)
    local stop = now + seconds
    while true do
      table.sort(timed, function(a, b) return a.at < b.at end)
      if not timed[1] or timed[1].at > stop then break end
      now = math.max(now, timed[1].at)
      table.remove(timed, 1).run()
    end
    now = stop
  end
  C_TradeSkillUI.IsDataSourceChanging = function() return changing end
  C_TradeSkillUI.GetBaseProfessionInfo = function()
    local book = books[open]
    return {professionName = book and book[1] or "", skillLevel = 1, maxSkillLevel = 75, professionID = book and open or 0}
  end
  C_TradeSkillUI.GetAllRecipeIDs = function() local book = books[lists or open]; return book and {book[2], book[2] + 1} or {} end
  C_TradeSkillUI.GetRecipeInfo = function(id) if not unloaded[id] then return {name = "Fixture " .. id, learned = true} end end
  local function show(line) open = line; fire("TRADE_SKILL_SHOW") end
  local function close() open = nil; fire("TRADE_SKILL_CLOSE") end
  local book = ForeverLinkCharDB
  book.recipes = {}
  for _, line in ipairs({171, 129, 185}) do show(line); advance(0.5) end
  close(); advance(10)
  for _, row in pairs(books) do
    assert(book.recipes[row[1]] and book.recipes[row[1]].recipes[1].id == row[2], row[1] .. " was on screen but not captured")
  end
  -- While the client swaps lists, the new profession still has the old recipes.
  book.recipes = {}
  changing, lists = true, 171
  show(185); advance(0.4)
  assert(not book.recipes.Cooking, "captured the previous profession's recipes as Cooking")
  changing, lists = false, nil
  advance(3)
  assert(book.recipes.Cooking.recipes[1].id == 2538, "list missed after the swap")
  close(); advance(10)
  -- A half-loaded list waits for the rest, but one unreadable recipe cannot block the others for good.
  book.recipes, unloaded[3276] = {}, true
  show(129); advance(0.4)
  assert(not book.recipes["First Aid"], "captured half a list")
  unloaded[3276] = nil
  advance(3)
  assert(#book.recipes["First Aid"].recipes == 2, "late half missed")
  close(); advance(10)
  book.recipes, unloaded[3276] = {}, true
  show(129); advance(10)
  assert(#book.recipes["First Aid"].recipes == 1, "one unreadable recipe hid the list")
  close(); advance(30)
  -- One record per profession and session says why a list is missing. It never replaces a list.
  local function missed()
    local out = {}
    for _, line in ipairs(lines) do
      local body = line:match("^FLK1 %S+ %d+ error 1/1 %d+ (.*)$")
      if body and body:find('"err":"no_list"', 1, true) then out[#out + 1] = body end
      assert(not line:find(" recipes.unavailable ", 1, true), line)
    end
    return out
  end
  assert(#missed() == 0, missed()[1])
  unloaded = {}
  books[202], books[186], books[182] = {"Engineering", 3918}, {"Smelting", 2657}, {"Herbalism", 0}
  -- The old window's close can arrive after the new one opened, and its list can come late.
  local late = {}
  local listed = C_TradeSkillUI.GetAllRecipeIDs
  C_TradeSkillUI.GetAllRecipeIDs = function() return open and now < (late[open] or 0) and {} or listed() end
  book.recipes = {}
  for _, line in ipairs({202, 186, 129, 185}) do
    open = line; late[line] = line == 185 and now + 9 or 0
    fire("TRADE_SKILL_SHOW"); advance(0.1); fire("TRADE_SKILL_CLOSE"); fire("TRADE_SKILL_DATA_SOURCE_CHANGED"); advance(1.4)
  end
  assert(book.recipes.Engineering and book.recipes.Smelting and book.recipes["First Aid"] and not book.recipes.Cooking)
  advance(12)
  assert(book.recipes.Cooking.recipes[1].id == 2538, "a list that came nine seconds late was missed")
  close(); advance(30)
  -- The client can still name the old profession when the new window opens.
  book.recipes = {}
  show(202); advance(3); fire("TRADE_SKILL_SHOW"); advance(0.5); open = 185; advance(3)
  assert(book.recipes.Cooking, "a read of the previous profession ended the attempt")
  close(); advance(30)
  assert(#missed() == 0, missed()[1])
  -- In combat the open window is read at once. The scans that follow a read wait.
  local combat, secret = true, {}
  InCombatLockdown = function() return combat end
  issecretvalue = function(value) return value == secret end
  book.recipes = {}
  fire("PLAYER_REGEN_DISABLED")
  for _, line in ipairs({129, 185, 186}) do show(line); advance(0.5) end
  assert(book.recipes["First Aid"] and book.recipes.Cooking and book.recipes.Smelting, "opened in combat and lost")
  close(); combat = false; fire("PLAYER_REGEN_ENABLED"); advance(30)
  assert(#missed() == 0, missed()[1])
  -- Hidden values are never saved. A window still open after combat is read then. One that was left is reported once.
  local info = C_TradeSkillUI.GetRecipeInfo
  C_TradeSkillUI.GetRecipeInfo = function(id) return combat and {name = secret, learned = secret} or info(id) end
  books[171], books[333], books[197] = nil, {"Enchanting", 7418}, {"Tailoring", 2385}
  book.recipes, combat = {}, true
  fire("PLAYER_REGEN_DISABLED")
  for _ = 1, 2 do for _, line in ipairs({333, 197, 186}) do show(line); advance(0.5) end end
  assert(not next(book.recipes), "hidden values were saved")
  advance(60); combat = false; fire("PLAYER_REGEN_ENABLED"); advance(3)
  assert(book.recipes.Smelting and not book.recipes.Enchanting and not book.recipes.Tailoring)
  close(); advance(30)
  local found = missed()
  assert(#found == 2 and found[1]:find('"professionID":333', 1, true) and found[2]:find('"professionID":197', 1, true), #found)
  for _, body in ipairs(found) do assert(body:find('"reason":"combat"', 1, true) and body:find('"events":"SHOW', 1, true), body) end
  -- `learned` missing: nothing is claimed as known. A gathering journal has no recipes. A window closed before its list loads.
  C_TradeSkillUI.GetRecipeInfo = function(id) return {name = "Fixture " .. id} end
  books[164] = {"Blacksmithing", 2660}
  show(164); advance(30); close()
  C_TradeSkillUI.GetRecipeInfo, C_TradeSkillUI.GetAllRecipeIDs = info, function() return {} end
  show(182); advance(30); close(); advance(1); show(182); advance(30); close()
  books[165] = {"Leatherworking", 2149}
  show(165); advance(0.5); close(); advance(30)
  found = missed()
  assert(#found == 5, #found)
  assert(found[3]:find('"professionID":164', 1, true) and found[3]:find('"ids":2', 1, true) and not found[3]:find('"learned"', 1, true), found[3])
  assert(found[4]:find('"professionID":182', 1, true) and found[4]:find('"ids":0', 1, true), found[4])
  assert(found[5]:find('"professionID":165', 1, true) and found[5]:find('"reason":"closed"', 1, true), found[5])
  assert(not book.recipes.Blacksmithing and not book.recipes.Herbalism and not book.recipes.Leatherworking)
  -- Every helper cuts the text of an error record. The carrier has the newest reason per profession, as codes and counts.
  local reasons = readFailures()
  for id, expected in pairs({[333] = "combat", [197] = "combat", [164] = "timeout", [182] = "timeout", [165] = "closed"}) do
    local row = reasons:match('{[^{}]-"id":' .. id .. '[,}][^{}]*') or ""
    assert(row:find('"reason":"' .. expected .. '"', 1, true), id .. ": " .. reasons)
  end
  assert(reasons:find('"listed":2', 1, true) and not reasons:find("Blacksmithing", 1, true), reasons)
  return
end
if scenario == "pvp-location" then
  assert(ForeverLinkDB.last.pos.body:find('"instance":"Fixture Depths"', 1, true), "instance lost without a map")
  assert(not ForeverLinkDB.last.pos.body:find('"x":', 1, true), "instance coordinates were guessed")
  assert(ForeverLinkDB.last.pvp.body:find('"rank":6', 1, true), "Forever PvP rank missing")
  HonorFrame = {HookScript = function(_, script, callback) assert(script == "OnShow"); onHonorShow = callback end}
  fire("ADDON_LOADED", "Blizzard_PVPUI")
  honor = 12
  now = now + 1
  onHonorShow(); drain()
  assert(ForeverLinkDB.last.pvp.body:find('"honor":12', 1, true), "honor panel did not refresh")
  now = now + 1
  fire("CHAT_MSG_COMBAT_HONOR_GAIN"); drain()
  assert(ForeverLinkDB.last.pvp.t == now, "same-value honor capture time did not advance")
  honor, pvpRank = 74, 7
  fire("CURRENCY_DISPLAY_UPDATE", 1792); fire("MAJOR_FACTION_RENOWN_LEVEL_CHANGED", 2800); drain()
  assert(ForeverLinkDB.last.pvp.body:find('"honor":74', 1, true), "spendable Honor currency missing")
  assert(ForeverLinkDB.last.pvp.body:find('"rank":7', 1, true), "renown rank change missing")
  local zone, instance = GetRealZoneText, GetInstanceInfo
  GetRealZoneText, GetInstanceInfo = nil, nil
  fire("ZONE_CHANGED"); drain()
  assert(ForeverLinkDB.last["pos.unavailable"] and not ForeverLinkDB.last.pos, "missing location transition was not saved")
  GetRealZoneText, GetInstanceInfo = zone, instance
  fire("ZONE_CHANGED"); drain()
  assert(ForeverLinkDB.last.pos and not ForeverLinkDB.last["pos.unavailable"], "recovered location did not replace stale unavailability")
  -- One Warsong Gulch: queue, enter, win, leave. Only the player's own score row is kept.
  bg.status = "queued"; fire("UPDATE_BATTLEFIELD_STATUS")
  now = now + 95; bg.status = "active"; fire("UPDATE_BATTLEFIELD_STATUS")
  now = now + 1260; bg.winner = 1; fire("UPDATE_BATTLEFIELD_SCORE")
  now = now + 20; bg.status, bg.winner, bg.points, bg.marks, bg.rep = "none", nil, 1650, 7, 3400
  fire("UPDATE_BATTLEFIELD_STATUS"); drain()
  local match = assert(ForeverLinkCharDB.pvpMatches and ForeverLinkCharDB.pvpMatches[1], "battleground not recorded")
  assert(match.map == "Warsong Gulch" and match.result == "win" and match.queueSeconds == 95 and match.durationSeconds == 1260,
    "battleground timing or result wrong")
  assert(match.honorGained == 310 and match.killingBlows == 4 and match.rankPointsGained == 450, "own score or rank points wrong")
  assert(match.marks[1][1] == 20558 and match.marks[1][2] == 3 and match.reputation[1][2] == 400, "marks or reputation wrong")
  -- A namesake's row is never the player's: another surname, or two rows nothing can tell apart.
  local function kills(rows)
    bg.rows, bg.status = rows, "active"; fire("UPDATE_BATTLEFIELD_STATUS")
    now = now + 600; bg.winner = 1; fire("UPDATE_BATTLEFIELD_SCORE")
    bg.status, bg.winner = "none", nil; fire("UPDATE_BATTLEFIELD_STATUS"); drain()
    bg.rows = nil
    return ForeverLinkCharDB.pvpMatches[#ForeverLinkCharDB.pvpMatches].killingBlows
  end
  local other, mine = { "Hunterx-Otherwood", 9, 30, 1, 400 }, { "Hunterx-Dawnbringer", 4, 22, 2, 310 }
  if arg[3] ~= "capture" then
  assert(kills({ other, mine }) == 4 and kills({ mine, other }) == 4, "a namesake's score was saved")
  assert(kills({ other, { "Hunterx", 4, 22, 2, 310 } }) == 4, "the bare name is the player")
  assert(kills({ other }) == nil, "only a namesake is on the board")
  assert(kills({ { "Hunterx", 9, 30, 1, 400 }, { "Hunterx", 4, 22, 2, 310 } }) == nil, "two equal names are unknown")
  -- The game's own lookup by ID settles it. It is asked for the player's row only.
  local guid = UnitGUID
  UnitGUID = function(unit) if unit == "player" then return "Player-1-Me" end end
  C_PvP = { GetScoreInfoByPlayerGuid = function(guid)
    assert(guid == UnitGUID("player"), "read another player's row")
    return { name = "Hunterx", killingBlows = 5, honorableKills = 21, deaths = 0, honorGained = 300 }
  end }
  assert(kills({ { "Hunterx", 9, 30, 1, 400 }, { "Hunterx", 4, 22, 2, 310 } }) == 5, "the score lookup by ID was not used")
  C_PvP, UnitGUID = nil, guid
  local function result(winner, read)
    local count, plain = GetItemCount, C_Item.GetItemCount
    if read == "unread" then GetItemCount, C_Item.GetItemCount = nil, nil
    elseif read then GetItemCount, C_Item.GetItemCount = nil, read end
    bg.status = "active"; fire("UPDATE_BATTLEFIELD_STATUS")
    now = now + 600; bg.winner = winner; fire("UPDATE_BATTLEFIELD_SCORE")
    bg.status, bg.winner = "none", nil; fire("UPDATE_BATTLEFIELD_STATUS"); drain()
    GetItemCount, C_Item.GetItemCount = count, plain
    return ForeverLinkCharDB.pvpMatches[#ForeverLinkCharDB.pvpMatches]
  end
  local draw, lost = result(255), result(0)
  assert(draw.result == "unknown" and draw.winner == 255, "a draw was saved as a loss")
  assert(lost.result == "loss" and lost.winner == 0, "a real loss was not kept")
  assert(lost.marks and #lost.marks == 0 and lost.reputation and #lost.reputation == 0, "nothing gained is a measured result")
  assert(result(1, "unread").marks == nil, "unread marks were saved as no marks")
  local owned = 2
  local paid = result(1, function(id) owned = owned + 1; return id == 20558 and owned or 0 end)
  assert(paid.marks[1][1] == 20558 and paid.marks[1][2] == 3, "marks need the C_ function where the plain one is missing")
  end
  -- The scoreboard can stay at 0. The change in the player's own Honor is the measured gain.
  local function play(finalHonor)
    bg.status = "active"; fire("UPDATE_BATTLEFIELD_STATUS")
    now = now + 600; bg.winner = 1; fire("UPDATE_BATTLEFIELD_SCORE")
    honor = finalHonor; bg.status, bg.winner = "none", nil
    fire("UPDATE_BATTLEFIELD_STATUS"); drain()
    return ForeverLinkCharDB.pvpMatches[#ForeverLinkCharDB.pvpMatches]
  end
  bg.scoreHonor = 0
  match = play(474)
  assert(match.honorGained == 400 and match.honorChange == 400, "scoreboard zero hid the Honor gained")
  match = play(474)
  assert(match.honorGained == 0 and match.honorChange == 0, "measured zero lost")
  match = play(74)
  assert(match.honorGained == nil and match.honorChange == nil, "a drop in Honor is not a gain of zero")
  honor = 74900
  match = play(75000)
  assert(match.honorGained == nil and match.honorChange == nil, "the Honor cap hides the real gain")
  -- A bulk currency update names no currency.
  honor = 74
  now = now + 1
  fire("CURRENCY_DISPLAY_UPDATE"); drain()
  assert(ForeverLinkDB.last.pvp.body:find('"honor":74,', 1, true), "bulk currency update did not refresh Honor")
  local readable = honor
  honor = nil
  fire("CURRENCY_DISPLAY_UPDATE", 1792); drain()
  assert(not ForeverLinkDB.last.pvp.body:find('"honor":', 1, true) and not ForeverLinkDB.last.pvp.body:find('"honorMax":', 1, true),
    "honor level progress reported as spendable Honor")
  assert(play(nil).honorGained == nil, "unreadable Honor recorded as zero")
  honor = readable
  fire("CURRENCY_DISPLAY_UPDATE", 1792); drain()
end
if scenario == "party" then
  local function groupCarrier()
    local last
    for line in table.concat(lines, "\n"):gmatch("[^\n]+") do
      local body = line:match("^FLK1 %S+ %d+ recipes 1/1 %d+ (.*!FLK2:group.*)$")
      if body then last = body end
    end
    return last
  end
  assert(ForeverLinkDB.last.player.body:find('"group":{"inGroup":false}', 1, true), "solo status missing")
  assert(groupCarrier() and groupCarrier():find('inGroup', 1, true), "solo status must use the carrier 0.4.35+ helpers keep")
  -- A raid of six: raid3 is the player. The "??" level of an out-of-range member is not a level.
  now = now + 1
  roster.size, roster.raid, roster.units = 6, true, {
    raid1 = {class = "PRIEST", className = "Priest", level = 60, name = "PartyOtherguy"},
    raid2 = {class = "WARRIOR", className = "Warrior", level = 60, name = "PartyOtherguyTwo"},
    raid3 = "self",
    raid4 = {class = "MAGE", className = "Mage", level = -1, name = "PartyOtherguyThree"},
    raid5 = {class = "ROGUE", className = "Rogue", level = 59, name = "PartyOtherguyFour"},
    raid6 = {class = "DRUID", className = "Druid", level = 58, name = "PartyOtherguyFive"},
  }
  fire("GROUP_ROSTER_UPDATE"); drain()
  local raid = ForeverLinkDB.last.player.body
  assert(raid:find('"kind":"raid"', 1, true) and raid:find('"size":6', 1, true), "raid status missing")
  assert(raid:find('"members":[{"class":"DRUID","level":58},{"class":"MAGE"},{"class":"PRIEST","level":60},{"class":"ROGUE","level":59},{"class":"WARRIOR","level":60}]', 1, true),
    "raid members must be sorted class and level only, without the player")
  -- Then a party of three the player leads as healer.
  now = now + 1
  roster.size, roster.raid, roster.leader, roster.role, roster.units = 3, false, true, "HEALER", {
    party1 = {class = "WARRIOR", className = "Warrior", level = 60, name = "PartyOtherguy"},
    party2 = {class = "MAGE", className = "Mage", level = 57, name = "PartyOtherguyTwo"},
  }
  fire("GROUP_ROSTER_UPDATE"); drain()
  local writes = #lines
  fire("PARTY_LEADER_CHANGED"); drain()
  assert(#lines == writes, "an unchanged group wrote again")
  local party = groupCarrier()
  assert(party and party:find('\\"kind\\":\\"party\\"', 1, true) and party:find('\\"leader\\":true', 1, true)
    and party:find('\\"role\\":\\"HEALER\\"', 1, true) and party:find('\\"size\\":3', 1, true), "party status missing from the carrier")
  assert(ForeverLinkDB.last.player.body:find('"members":[{"class":"MAGE","level":57},{"class":"WARRIOR","level":60}]', 1, true), "party members wrong")
  local all = table.concat(lines, "\n")
  assert(not all:find("PartyOtherguy", 1, true) and not all:find("OtherRealm", 1, true) and not all:find("BEEF", 1, true),
    "a group member's identity was written")
end
if scenario == "feedback" then
  assert(not ForeverLinkDB.last.bags.body:find('测试草药', 1, true), "uncached name was guessed")
  bagNameCached = true
  fire("GET_ITEM_INFO_RECEIVED", 9902453, true)
  drain()
  local reads = bagNameReads
  fire("PLAYER_MONEY")
  drain()
  assert(bagNameReads == reads, "cached bag name was looked up again")
end
if scenario == "basic" then
  local function exploration() return ForeverLinkDB.last.exploration.body end
  assert(explorationReads == 1)
  assert(exploration() == '{"zones":[{"artID":2169,"explored":[],"mapID":1411},{"artID":1200,"explored":[],"mapID":1412},{"artID":2170,"explored":[5375],"mapID":1444}]}')
  local legacyBody = ForeverLinkDB.last.legacy.body
  assert(legacyBody:find('"available":6,"earned":8,"max":8,"spent":2,"total":8', 1, true))
  local function challenges() return ForeverLinkDB.last.legacyChallenges.body end
  assert(challengeReads == 1)
  assert(challenges():find('{"accountWide":true,"completed":true,"date":20261202,"id":64030,"wasEarnedByMe":false}', 1, true))
  assert(challenges():find('{"accountWide":false,"completed":false,"id":62012,"wasEarnedByMe":false}', 1, true))
  assert(challenges():find('{"done":false,"have":2,"i":1,"id":19213,"need":5}', 1, true))
  assert(challenges():find('{"done":false,"i":4,"need":3}', 1, true))
  assert(not challenges():find('"i":3', 1, true) and not challenges():find("Private", 1, true))
  assert(not challenges():find('"id":684', 1, true) and not challenges():find('"id":64018', 1, true))
  assert(createdFrames[1].events.CRITERIA_UPDATE and createdFrames[1].events.ACHIEVEMENT_EARNED)
  local beforeTimers = criteriaTimers
  challengeHave = 3
  for _ = 1, 4 do fire("CRITERIA_UPDATE") end
  assert(challengeReads == 1 and criteriaTimers == beforeTimers + 1)
  drain()
  assert(challengeReads == 2 and challenges():find('"have":3', 1, true))
  challengeEarned = true
  fire("ACHIEVEMENT_EARNED", 62031)
  drain()
  assert(challengeReads == 3 and challenges():find('"date":20261213,"id":62031', 1, true))
  assert(not challenges():find('"criteria"', 1, true), "completed criteria should not cross the wire")
  fire("UI_INFO_MESSAGE", 1, "Inventory is full")
  drain()
  assert(explorationReads == 1)
  revealed = true
  fire("UI_INFO_MESSAGE", 408, "Discovered Camp Mojache: 42 experience gained")
  drain()
  assert(explorationReads == 2 and exploration():find('"explored":[5369,5375]', 1, true))
  local before = ForeverLinkDB.last.exploration
  fire("ZONE_CHANGED")
  fire("MAP_EXPLORATION_UPDATED")
  fire("UI_INFO_MESSAGE", 1, "Discovered: Camp Mojache")
  drain()
  assert(explorationReads == 3 and ForeverLinkDB.last.exploration == before, "coalesce events and omit unchanged exploration")
elseif scenario == "legacy-state-apis" then
  local body = ForeverLinkDB.last.legacy.body
  assert(body:find('"available":4,"earned":9,"max":10,"spent":5,"total":10', 1, true))
  assert(body:find('"id":3,"max":3,"rank":1', 1, true), "node rank lost when spell info throws")
  assert(createdFrames[1].events.TRAIT_TREE_CURRENCY_INFO_UPDATED, "currency events must refresh Legacy")
  C_Traits.GetTreeCurrencyInfo = function() return {{traitCurrencyID = 4225, quantity = 5, spent = 5}} end
  fire("TRAIT_TREE_CURRENCY_INFO_UPDATED")
  drain()
  assert(ForeverLinkDB.last.legacy.body:find('"available":5,"earned":10', 1, true), "currency update was missed")
  assert(not ForeverLinkDB.last.legacy.body:find('"max":10', 1, true) and not ForeverLinkDB.last.legacy.body:find('"max":16', 1, true), "a maximum the client did not give")
  assert(challengeReads == 2, "running Legacy must schedule the challenge collector")
elseif scenario == "no-state-apis" then
  assert(ForeverLinkDB.last["exploration.unavailable"] and ForeverLinkDB.last["legacy.unavailable"])
  assert(ForeverLinkDB.last["legacyChallenges.unavailable"] and not ForeverLinkDB.last.legacyChallenges)
end
if scenario == "hearthstone" then
  assert(hearthReads == 1, "initial sync should read the hearthstone cooldown")
  assert(createdFrames[1].events.BAG_UPDATE_COOLDOWN and createdFrames[1].events.HEARTHSTONE_BOUND)
  now, hearthClock = now + 10, hearthClock + 10
  for _ = 1, 4 do fire("BAG_UPDATE_COOLDOWN") end
  assert(hearthReads == 1 and #timers == 2, "cooldown updates should coalesce per collector")
  drain()
  assert(hearthReads == 2, "one read for the cooldown event burst")

  now, hearthBind = now + 60, "Fixture Harbor"
  C_Container.GetItemCooldown = function() error("unavailable") end
  function GetItemCooldown(id)
    assert(id == 6948)
    return 0, 0, 1
  end
  fire("HEARTHSTONE_BOUND")
  drain()

  now = now + 1
  function GetItemCooldown() return 0, 0, 0 end
  fire("BAG_UPDATE_COOLDOWN")
  drain()
end
if scenario == "travel-flights" then
  assert(createdFrames[1].events.TAXIMAP_OPENED, "flight map open event not registered")
  local reads = 0
  function GetTaxiMapID() return 42 end
  C_TaxiMap = { GetAllTaxiNodes = function(map)
    if map ~= 42 then error("wrong flight map") end
    reads = reads + 1
    return {{nodeID = 2, name = "Fixture City", state = 0}, {nodeID = 3, name = "Fixture Port", state = 1},
      {nodeID = 4, name = "Locked", state = 2}, {nodeID = 5, name = "Transition", state = 1, isMapLayerTransition = true}}
  end }
  now = now + 5
  fire("TAXIMAP_OPENED")
  assert(reads == 1, "must read while the map is open")
  C_TaxiMap = nil
  drain()
  now = now + 5
  function NumTaxiNodes() return 3 end
  function TaxiNodeGetType(i) return ({"CURRENT", "REACHABLE", "DISTANT"})[i] end
  function TaxiNodeName(i) return ({"Fixture City", "Fixture Harbor", "Locked"})[i] end
  fire("TAXIMAP_OPENED")
  NumTaxiNodes = nil
  drain()
  now, hearthBind = now + 10, "New Inn"
  fire("TAXIMAP_OPENED")
  fire("HEARTHSTONE_BOUND")
  drain()
elseif scenario == "travel-engineer" then
  now, hearthClock = now + 10, hearthClock + 10
  travelBags[1], travelEquipped = 18984, 18986
  fire("BAG_UPDATE_DELAYED")
  fire("PLAYER_EQUIPMENT_CHANGED", 13)
  drain()
  now, hearthClock = now + 31, hearthClock + 31
  fire("BAG_UPDATE_COOLDOWN")
  drain()
  now = now + 1
  table.remove(travelBags, 1)
  fire("BAG_UPDATE_DELAYED")
  drain()
elseif scenario == "travel-mage" then
  local initialReads = spellCooldownReads
  assert(initialReads >= 3, "initial sync should read the learned teleport spells")
  now, hearthClock = now + 12, hearthClock + 12
  for _ = 1, 4 do fire("SPELL_UPDATE_COOLDOWN") end
  assert(#timers == 1 and spellCooldownReads == initialReads, "spell cooldown updates should coalesce")
  drain()
  assert(spellCooldownReads == initialReads + 3, "unexpected extra travel read")
  now = now + 1
  travelBags[#travelBags + 1] = 17032
  fire("BAG_UPDATE_DELAYED")
  drain()
elseif scenario == "travel-hearth" or scenario == "travel-shaman" then
  now, hearthBind = now + 1, "Fixture Harbor"
  fire("HEARTHSTONE_BOUND")
  drain()
end
if scenario == "secret-chat" then
  assert(chatWrites == 0, "world entry used the disabled visible chat sink")
  SlashCmdList.FOREVERLINK("probe")
  drain()
  assert(chatWrites == 0, "manual probe used the disabled visible chat sink")

  SlashCmdList.FOREVERLINK("sink chat")
  SlashCmdList.FOREVERLINK("probe")
  drain()
  assert(chatWrites == 1 and chatSweeps == 1 and secretChecks == 1,
    "enabled chat probe did not finish scanning past secret text")
  assert(DEFAULT_CHAT_FRAME.last:find("sink=chat", 1, true), "missing visible chat probe marker")

  fire("CHAT_MSG_MONEY", secretText)
  fire("CHAT_MSG_LOOT", secretText)
  assert(secretChecks == 3 and chatWrites == 1, "restricted loot or money chat was processed")

  issecretvalue = nil
  SlashCmdList.FOREVERLINK("probe")
  drain()
  assert(chatWrites == 2 and chatSweeps == 2, "visible chat probe failed without issecretvalue")
  return
end
if scenario == "guide-command" then
  local locale = arg[3] or "enUS"
  function GetLocale() return locale end
  local messages = {}
  function print(line) messages[#messages + 1] = line end
  assert(ForeverLinkGuideShow == nil, "simulate an older TOC that did not load Guide.lua")
  SlashCmdList.FOREVERLINK("guide")
  assert(#messages == 1, "missing guide should print one restart hint")
  io.write("restart=", messages[1], "\n")
  SlashCmdList.FOREVERLINK("help")
  assert(#messages == 4, "help should add a feedback line")
  io.write("feedback=", messages[#messages], "\n")
  local shown = 0
  function ForeverLinkGuideShow() shown = shown + 1 end
  SlashCmdList.FOREVERLINK("guide")
  assert(shown == 1 and #messages == 4, "loaded guide should open without printing")
  return
end
if scenario == "recipe-colors" then
  -- One helper must keep independent owner windows, including rows without a spell ID.
  Enum = Enum or {}
  Enum.TradeskillRelativeDifficulty = {Optimal=0, Medium=1, Easy=2, Trivial=3}
  C_TradeSkillUI.GetAllRecipeIDs = function() return {3171, 990001, 990002, 990003, 9999} end
  C_TradeSkillUI.GetRecipeInfo = function(id)
    return {name = "Fixture " .. id, learned = id ~= 9999,
      relativeDifficulty = id == 3171 and 0 or id - 990000}
  end
  -- The window's own "Requires" line: a consumable station, a shared tool, nothing at all, and one the client hides.
  C_TradeSkillUI.GetRecipeRequirements = function(id)
    assert(id ~= 9999, "an unlearned recipe was read")
    return ({[3171] = {{name = "Alchemy Lab", met = false, type = 0}, {name = "Stone", met = true, type = 1}},
      [990001] = {}, [990002] = {{name = "Stone", met = true, type = 1}}, [990003] = {{name = "", met = true, type = 0}}})[id]
  end
  fire("TRADE_SKILL_SHOW"); drain()
  fire("TRADE_SKILL_CLOSE")
  C_TradeSkillUI = nil
  local foreign = false
  function IsTradeSkillLinked() return foreign end
  function GetTradeSkillLine() return foreign and "Foreign" or "First Aid", 20, 75 end
  function GetNumTradeSkills() return 5 end
  function GetTradeSkillInfo(i)
    return "Bandage " .. i, ({"header","optimal","medium","easy","trivial"})[i]
  end
  function GetTradeSkillNumMade() return 1, 1 end
  function GetTradeSkillItemLink(i) return "item:" .. (80000+i) end
  function GetTradeSkillNumReagents() return 1 end
  function GetTradeSkillReagentItemLink() return "item:2589" end
  function GetTradeSkillReagentInfo() return "Cloth", nil, 2 end
  now = now + 2
  fire("TRADE_SKILL_SHOW"); drain()
  foreign = true
  fire("TRADE_SKILL_SHOW"); drain()
  fire("TRADE_SKILL_CLOSE")
  foreign = false
  function GetCraftDisplaySkillLine() return "附魔", 65, 75 end
  function GetNumCrafts() return 4 end
  function GetCraftInfo(i)
    return "测试 " .. i, "", ({"header","medium","trivial","unavailable"})[i]
  end
  function GetCraftRecipeLink(i) return "enchant:" .. (990100+i) end
  function GetCraftNumReagents() return 1 end
  function GetCraftReagentInfo() return "Dust", nil, 3 end
  function GetCraftReagentItemLink() return "item:88880" end
  now = now + 2
  fire("CRAFT_SHOW"); drain()
  fire("CRAFT_CLOSE")
  io.write(table.concat(lines, "\n"), "\n")
  return
end
fire("TRADE_SKILL_SHOW")
drain()
-- A duplicate update must not produce a second quests record.
fire("QUEST_LOG_UPDATE")
drain()
now = now + 5
fire("CHAT_MSG_LOOT", "You receive loot: |cffffffff|Hitem:2453::::::::58:::::|h[Bruiseweed]|h|rx2.")
fire("CHAT_MSG_LOOT", "Otherguy receives loot: |cffffffff|Hitem:2453::::::::58:::::|h[Bruiseweed]|h|r.")
fire("CHAT_MSG_MONEY", "Your share of the loot is 1 Gold, 2 Silver, 3 Copper.")
fire("CHAT_MSG_MONEY", "Otherguy loots 10 Gold.")
fire("TIME_PLAYED_MSG", 50000, 9000)
fire("MERCHANT_SHOW")
fire("PLAYER_DEAD")
fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1)
fire("GOSSIP_SHOW")
fire("QUEST_DETAIL") -- adds to the same NPC's list
dialog = "Player-1-0000"
fire("GOSSIP_SHOW") -- another player: ignored
drain()
if scenario ~= "no-state-apis" then
  now = now + 5
  combat, attackPower, durability = true, 900, 30
  fire("UNIT_AURA", "target")
  fire("UNIT_INVENTORY_CHANGED", "target")
  drain()
  fire("UNIT_AURA", "player")
  fire("UNIT_INVENTORY_CHANGED", "player")
  fire("UPDATE_INVENTORY_DURABILITY")
  local before = recipeReads
  fire("TRADE_SKILL_SHOW")
  drain()
  assert(recipeReads == before, "Trade skill event enumerated during combat")
  combat = false
  fire("PLAYER_REGEN_ENABLED")
  drain()
  assert(recipeReads > before, "Deferred recipe enumeration did not resume")
end
if scenario == "ah" then
  -- Faction house in Elwynn, then Gadgetzan's neutral house, then back to the faction house without a new scan.
  local zone, map = "Elwynn Forest", 1429
  GetRealZoneText = function() return zone end
  C_Map.GetBestMapForUnit = function() return map end
  local function visit(npc, price)
    dialog = "Creature-0-1465-0-12-" .. npc .. "-0000AB"
    fire("AUCTION_HOUSE_SHOW")
    if price then
      DungeonsForeverProfDB = {prof = {auctionFullScans = {
        older = {c = true, completedAt = now - 600}, incomplete = {c = false, completedAt = now + 1},
        newest = {c = true, completedAt = now, ref = {[9] = {p = 700, q = 2}},
          items = {[18334] = {p = 231111, q = 55, d = {{price, 2}, {price + 300, 53}}}}},
      }}}
      for id = 1, 100 do DungeonsForeverProfDB.prof.auctionFullScans.newest.ref[id] = {p = 700, q = 2} end
    end
    now = now + 60; fire("AUCTION_HOUSE_CLOSED"); drain(); now = now + 60
  end
  visit(8670, 9596)
  ahPrices[2453] = 150 -- seen at the neutral house; the other items keep their faction values
  zone, map = "Tanaris", 1446
  visit(9856, 8100)
  zone, map = "Elwynn Forest", 1429
  ahPrices[2452] = 80 -- rescanned at the faction house; 2453 still holds the neutral value
  visit(8670)
end
if scenario == "owned-prices" then
  local function row(item)
    for _, r in ipairs(ForeverLinkCharDB.auctions[ForeverLinkDB.ahVisits[1].market].items) do if r.item == item then return r end end
  end
  local function expect(item, buyout, unit, why)
    local r = assert(row(item), "row missing: " .. why)
    assert(r.buyout == buyout and r.unitBuyout == unit,
      why .. ": got " .. tostring(r.buyout) .. " / " .. tostring(r.unitBuyout))
  end
  local old = ForeverLinkCharDB.auctions.faction.items[1]
  assert(old.buyout == 49 and old.unitBuyout == nil, "the wrong unit price saved by 0.4.53 must go")
  AUCTIONATOR_POSTING_HISTORY = {["11285"] = {{price = 60, quantity = 5}, {price = 49, quantity = 1600}}, ["777"] = {{price = 250, quantity = 4}}}
  ahPrices[2512], ahPrices[888], ahPrices[999] = 49, 5000, 100
  fire("AUCTION_HOUSE_SHOW")
  C_AuctionHouse.PostCommodity({id = 555}, 2, 20, 1200)
  ownedRows = {
    {2512, 3600, 47},      -- per item: lowest listing 49
    {888, 10, 45000},      -- total: 4500 each beside a lowest listing of 5000
    {555, 20, 1200},       -- per item: posted by the player a moment ago
    {777, 4, 1000},        -- total: Auctionator remembers 250 each
    {11285, 1600, 49},     -- per item: Auctionator's newest post
    {999, 2, 141},         -- as far from one reading as from the other
    {444, 30, 90},         -- no price known at all
    {333, 1, 70}, {222, 5, 0},
  }
  fire("OWNED_AUCTIONS_UPDATED"); drain()
  expect(2512, 169200, 47, "arrows")
  expect(888, 45000, 4500, "total beside the lowest listing")
  expect(555, 24000, 1200, "own post")
  expect(777, 1000, 250, "total beside Auctionator's post")
  expect(11285, 78400, 49, "Auctionator's newest post")
  expect(999, 141, nil, "ambiguous")
  expect(444, 90, nil, "unknown")
  expect(333, 70, 70, "single item")
  expect(222, 0, 0, "bid only")
  for _, r in ipairs(ForeverLinkCharDB.auctions[ForeverLinkDB.ahVisits[1].market].items) do
    for key in pairs(r) do assert(({item = 1, quantity = 1, buyout = 1, unitBuyout = 1, timeLeft = 1})[key], "old helpers drop " .. key) end
  end
  local lots = 0
  for _, lot in ipairs(ForeverLinkCharDB.auctionLots) do
    if lot.item == 11285 and lot.house == "faction" then
      lots = lots + 1
      assert(lot.unitBuyout == 49 and lot.buyout == 78400, "the lot saved by 0.4.53 was not corrected")
      assert(lot.firstSeen == now - 900 or lot.firstSeen < now, "first sighting lost")
    end
  end
  assert(lots == 1, "one lot, not an old and a new reading")
  -- Sale letters carry totals. Each must find its listing, whichever way the listing was read.
  AUCTION_EXPIRED_MAIL_SUBJECT = "Auction expired: %s"
  local letters = {{"Arrow", 2512, 3600, 169200}, {"Whole", 888, 10, 45000}, {"Unclear unit", 444, 30, 2700}, {"Unclear total", 999, 2, 141},
    {"Wrong amount", 777, 4, 4000}}
  function GetInboxNumItems() return #letters end
  function GetInboxHeaderInfo() return nil, nil, "Auction House", "x", 100, 0, 29, nil, false, false, false, false end
  function GetInboxInvoiceInfo(i) local l = letters[i]; return "seller", l[1], "B", l[4], l[4], 0, 0, nil, nil, nil, l[3] end
  C_Item.GetItemInfoInstant = function(name) for _, l in ipairs(letters) do if l[1] == name then return l[2] end end end
  fire("AUCTION_HOUSE_CLOSED"); now = now + 60
  fire("MAIL_SHOW"); fire("MAIL_INBOX_UPDATE"); drain()
  local market, found = ForeverLinkDB.ahVisits[1].market, 0
  for _, entry in ipairs(ForeverLinkDB.auctionResults) do
    found = found + 1
    local r = entry.result
    assert(r.house == (r.name == "Wrong amount" and "house-unknown" or market), r.name .. " matched " .. r.house)
  end
  assert(found == #letters)

  -- Only specific auction senders identify a house. No player letters or sender names are saved.
  AUCTION_REMOVED_MAIL_SUBJECT = "Auction cancelled: %s"
  local returns = {{"Blackwater Auction House", "neutral"}, {"暴风城拍卖行", "faction"},
    {"黑水拍卖行", "neutral"}, {"Thunder Bluff  Auction House", "faction"},
    {"Auction House", "house-unknown"}, {"拍卖行", "house-unknown"}, {"Blackwater Auction House", "player"}}
  function GetInboxNumItems() return #returns end
  function GetInboxHeaderInfo(i)
    return nil, nil, returns[i][1], i == 3 and "Auction cancelled: Test" or "Auction expired: Test",
      0, 0, 29, 1, false, false, false, returns[i][2] == "player"
  end
  function GetInboxInvoiceInfo() end
  function GetInboxItem(i, slot)
    if slot ~= 1 then return end
    if i == 2 then return "Test2", 98765, 40, 1, true end -- older attachment format
    return "Test" .. i, 6000 + i, 98765, 40, 1, true
  end
  function GetInboxItemLink(i) return "|Hitem:" .. (6000 + i) .. "|h[Test]|h" end
  now = now + 60
  fire("MAIL_INBOX_UPDATE"); fire("MAIL_INBOX_UPDATE"); drain()
  assert(#ForeverLinkDB.auctionResults == found + #returns - 1)
  for i = 1, #returns - 1 do
    local r = ForeverLinkDB.auctionResults[found + i].result
    assert(r.house == returns[i][2], r.name .. " attributed to " .. r.house)
    assert(r.item == 6000 + i and r.quantity == 40 and not r.sender)
    assert(r.status == (i == 3 and "cancelled" or "expired"))
  end
end
if fights then
  local china = arg[3]:sub(1, 2) == "cn"
  assert((addon.china and true or false) == china, "wrong China test for " .. arg[3])
  assert((addon.combatLogEnabled ~= nil) == not china, "the switch must exist exactly where it may be used")
  local function identity()
    local last
    for _, line in ipairs(lines) do last = line:match("^FLK1 %S+ %d+ combatIdentity 1/1 %d+ (.*)$") or last end
    return last
  end
  drain()
  if arg[4] == "owned" and china then
    assert(not fights.on and not ForeverLinkDB.combatOwned, "a log the old version started was left on")
    fights.on = true -- /combatlog
    fire("ENCOUNTER_START", 1084, "Fixture", 9, 40); drain()
    fights.place = "none"; fire("PLAYER_ENTERING_WORLD", false, false); drain()
    assert(fights.on, "stopped the player's own log")
    return
  end
  assert(identity(), "login must send an identity")
  now, fights.place = now + 60, "raid"
  fire("PLAYER_ENTERING_WORLD", false, false); drain()
  assert((identity():find('"instance":"Fixture Keep"', 1, true) ~= nil) == not china, identity())
  now = now + 10
  fire("ENCOUNTER_START", 1084, "Fixture", 9, 40); drain()
  assert(fights.on == not china, "wrong combat log state at the pull")
  for _, value in ipairs(fights.switches) do assert(not (value and china), "LoggingCombat(true) in China") end
  assert((ForeverLinkDB.last.player.body:find('"members"', 1, true) == nil) == china, "group members")
  assert(ForeverLinkDB.last.player.body:find('"size":3', 1, true), "group size")
end
if scenario == "bag-layout" then
  Enum = {BagIndex = {ReagentBag = 5, CharacterBankTab_1 = 6, CharacterBankTab_2 = 7}, BankType = {Character = 0}}
  local bags = {[0] = {[1] = {2589, 20}, [3] = {2589, 5}, [16] = {6948, 1}}, [2] = {}, [5] = {[2] = {8831, 7}},
    [6] = {[1] = {2589, 200}, [98] = {13463, 3}}, [7] = {[4] = {77001, 1}}}
  local sizes, combat, slotReads = {[0] = 16, [2] = 14, [5] = 12, [6] = 98, [7] = 98}, false, 0
  C_Bank = {CanViewBank = function() return true end, FetchPurchasedBankTabIDs = function() return {6, 7} end}
  C_Container = {
    GetContainerNumSlots = function(bag) return sizes[bag] or 0 end,
    GetContainerItemInfo = function(bag, slot)
      slotReads = slotReads + 1
      local row = bags[bag] and bags[bag][slot]
      return row and {itemID = row[1], stackCount = row[2]}
    end,
    GetContainerNumFreeSlots = function(bag)
      local used = 0
      for _ in pairs(bags[bag] or {}) do used = used + 1 end
      return (sizes[bag] or 0) - used, 0
    end,
  }
  function InCombatLockdown() return combat end
  if arg[3] == "full" then
    -- Every slot holds another item. Backpack, four 18-slot bags, a 36-slot reagent bag and nine 98-slot bank tabs.
    sizes = {[0] = 16, [5] = 36}
    for bag = 1, 4 do sizes[bag] = 18 end
    for i = 1, 9 do Enum.BagIndex["CharacterBankTab_" .. i], sizes[5 + i] = 5 + i, 98 end
    C_Bank.FetchPurchasedBankTabIDs = function() return {6, 7, 8, 9, 10, 11, 12, 13, 14} end
    for bag, size in pairs(sizes) do
      bags[bag] = {}
      for slot = 1, size do bags[bag][slot] = {184000 + bag * 100 + slot, 200} end
    end
  end
  local s = ledgerSession("bagLayout")
  s.login()
  local function tick(seconds) now = now + seconds; s.ticks[1](); drain() end
  local function moved() fire("BAG_UPDATE_DELAYED"); drain() end
  tick(15)
  if arg[3] then fire("BANKFRAME_OPENED"); drain(); tick(15); fire("BANKFRAME_CLOSED"); s.capture(); return end
  assert(#s.sent() == 1 and s.sent()[1] == '{"slots":"0:2589x20,,2589x5,,,,,,,,,,,,,6948;2:;5:,8831x7"}', tostring(s.sent()[1]))
  assert(#s.sent("bankLayout") == 0, "a closed bank has no layout")
  -- Sorting: the totals stay the same, so only the layout can tell. Many events make one record.
  local native = ForeverLinkDB.last.bags
  local before = slotReads
  for slot = 4, 12 do bags[0][slot], bags[0][slot - 1] = bags[0][slot - 1], nil; moved(); tick(15) end
  assert(#s.sent() == 1, "a new layout within five minutes")
  assert(ForeverLinkDB.last.bags == native, "sorting is not a new bag total")
  assert(slotReads - before == 9 * 42, "the layout must not read the slots again")
  tick(300)
  assert(#s.sent() == 2 and s.sent()[2]:find('"0:2589x20,,,,,,,,,,,2589x5,,,,6948;', 1, true), tostring(s.sent()[2]))
  for _ = 1, 40 do moved(); tick(15) end
  assert(#s.sent() == 2, "sent without a change")
  -- /flk sync writes the same layout once more, for a record that got lost.
  s.clear(); SlashCmdList.FOREVERLINK("sync"); drain(); tick(15); tick(300)
  assert(#s.sent() == 1 and s.sent()[1]:find('"0:2589x20,,,,,,,,,,,2589x5,,,,6948;', 1, true), "after /flk sync: " .. #s.sent())
  s.clear()
  -- Looting for an hour: at most one record every five minutes.
  for i = 1, 240 do bags[2][1] = {2592, i}; moved(); tick(15) end
  local hour = #s.sent()
  assert(hour >= 10 and hour <= 13, "records in an hour of looting: " .. hour)
  -- In combat nothing is written. The last contents go out at logout.
  tick(300)
  local count = #s.sent()
  combat = true
  bags[2][1] = {2592, 999}; moved(); tick(600)
  assert(#s.sent() == count, "written in combat")
  -- Bags are read once the fight is over.
  combat = false; fire("PLAYER_REGEN_ENABLED"); drain()
  assert(#s.sent() == count, "written before the contents settled")
  fire("PLAYER_LOGOUT")
  assert(#s.sent() == count + 1 and s.sent()[count + 1]:find("2592x999", 1, true), "logout lost the last layout")
  fire("PLAYER_LOGOUT"); assert(#s.sent() == count + 1)
  -- The bank: read while it is open, also sent when it closes before the next tick.
  combat = false
  s.login(); fire("BANKFRAME_OPENED"); drain(); fire("BANKFRAME_CLOSED"); tick(15)
  local bank = s.sent("bankLayout")
  assert(#bank == 1 and bank[1] == '{"slots":"6:2589x200,' .. string.rep(",", 96) .. '13463x3;7:,,,77001"}', tostring(bank[1]))
  -- An item whose ID the client has not loaded makes the layout unknown. The old one stays.
  local info = C_Container.GetContainerItemInfo
  C_Container.GetContainerItemInfo = function(bag, slot) if bag == 0 and slot == 2 then return {stackCount = 1} end return info(bag, slot) end
  bags[2][1] = {2592, 5}; moved(); count = #s.sent(); tick(400)
  assert(#s.sent() == count, "sent a layout with an unreadable slot")
  return
end
if hand then
  addon.notice = function(key) hand.notices[#hand.notices + 1] = key end
  local function visit(place) hand.place = place; fire("PLAYER_ENTERING_WORLD", false, false); drain() end
  -- A new session has only what the client saved.
  local function relog()
    fire("PLAYER_LOGOUT")
    for i = #handlers, 1, -1 do handlers[i] = nil end
    timers, hand.on, LoggingCombat = {}, false, hand.client
    assert(loadfile(path))("ForeverLink", addon)
    fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", true, false); drain()
  end
  drain()
  if arg[3] == "cn" then
    hand.slash(); hand.slash(); visit("raid"); hand.slash(); hand.slash(); visit("none"); relog(); visit("party")
    assert(#hand.calls == 4 and not hand.on and #hand.notices == 0, "the addon touched combat logging in China")
    return
  end
  visit("raid"); assert(hand.on, "logging is on by default in a raid")
  visit("none"); assert(not hand.on and not ForeverLinkDB.combatStopped, "the addon's own switch counted as a manual off")
  -- On and off by hand in the open world, then a dungeon.
  hand.slash(); hand.slash()
  assert(not hand.on and ForeverLinkDB.combatStopped, "a manual off outside an instance was not remembered")
  visit("party"); assert(not hand.on, "a manual off outside was overridden in the next dungeon")
  visit("none"); relog(); visit("party"); assert(not hand.on, "a manual off outside was forgotten in the next session")
  assert(#hand.notices == 1 and hand.notices[1] == "logOff", "say once that logging stays off")
  -- On by hand clears it, and that log belongs to the player until they stop it.
  hand.slash(); assert(hand.on and not ForeverLinkDB.combatStopped, "turning it on by hand did not clear the manual off")
  visit("none"); assert(hand.on, "stopped the log that the player started")
  hand.on = false; visit("raid"); assert(hand.on, "logging did not resume by default")
  -- Off by hand inside is in the saved table at once, not at the next loading screen.
  hand.slash(); assert(ForeverLinkDB.combatStopped and not ForeverLinkDB.combatOwned, "a manual off inside waits for the next check")
  addon.combatLogEnabled(true); drain()
  assert(hand.on and not ForeverLinkDB.combatStopped, "the setting did not clear the manual off")
  -- Another addon that stops its own log outside is not the player.
  visit("none"); hand.caller = "OtherLogger/Core.lua"
  LoggingCombat(true); LoggingCombat(false)
  assert(not ForeverLinkDB.combatStopped, "another addon's switch counted as the player's")
  visit("raid"); assert(hand.on)
  -- Without the option there is nothing to remember, and no line about it.
  hand.caller = "Blizzard_ChatFrameBase/Shared/SlashCommands.lua"
  addon.combatLogEnabled(false); hand.notices = {}
  LoggingCombat(true); LoggingCombat(false)
  assert(#hand.notices == 0 and not ForeverLinkDB.combatStopped)
  return
end
if scenario == "combat-log" then
  -- The client allows five calls in ten seconds, over every addon, and answers nil above that.
  local place, budget, on, calls, clock = "none", 5, false, 0, {}
  IsInInstance = function() return place ~= "none", place end
  C_ChatInfo = arg[3] == "query" and {IsLoggingCombat = function() return on, false end} or nil
  LoggingCombat = function(v)
    calls = calls + 1
    if budget < 1 then return nil end
    budget = budget - 1
    if v ~= nil then on = v end
    return on
  end
  local db = ForeverLinkDB
  drain()
  -- A raid invite just before the portal: roster events must not use up the calls.
  calls = 0
  for _ = 1, 40 do fire("GROUP_ROSTER_UPDATE") end
  assert(calls == 0, "roster events outside an instance asked the client " .. calls .. " times")
  -- Zoning in while the calls are used up, by whichever addon.
  budget, place = 0, "raid"
  fire("PLAYER_ENTERING_WORLD", false, false)
  assert(not on and not db.combatOwned, "a refused call must not count as switched on")
  calls = 0
  for _ = 1, 40 do fire("GROUP_ROSTER_UPDATE") end
  assert(calls == 0, "waiting for the retry used up " .. calls .. " more calls")
  budget = 5
  drain()
  assert(on and db.combatOwned, "the refused switch was not tried again")
  calls = 0
  for _ = 1, 40 do fire("GROUP_ROSTER_UPDATE") end
  assert(calls == 0, "roster events in the raid asked the client " .. calls .. " times")
  -- The player switches it off. Neither a pull nor a loading screen turns it back on.
  on, budget = false, 5
  fire("ENCOUNTER_START", 1084, "Fixture", 9, 40); drain()
  assert(not on and not db.combatOwned, "a manual off was overridden by a boss pull")
  fire("PLAYER_ENTERING_WORLD", false, false); drain()
  place = "none"; fire("PLAYER_ENTERING_WORLD", false, false); drain()
  place, budget = "raid", 5; fire("PLAYER_ENTERING_WORLD", false, false); drain()
  assert(not on, "a manual off was overridden on the next visit")
  -- Asking for it in the settings turns it on again.
  addon.combatLogEnabled(true); drain()
  assert(on and db.combatOwned, "the setting did not turn logging back on")
  -- Switched off by hand and gone before another pull: the exit notices it, and it is saved for the next session.
  on, budget = false, 5
  place = "none"; fire("PLAYER_ENTERING_WORLD", false, false); drain()
  place, budget = "raid", 5; fire("PLAYER_ENTERING_WORLD", false, false); drain()
  assert(not on and db.combatStopped, "leaving at once lost the manual off")
  assert(addon.combatLogEnabled() == false, "the settings box still shows it on")
  budget = 5; addon.combatLogEnabled(true); drain()
  assert(on and not db.combatStopped, "the setting did not clear the manual off")
  -- Switched off by hand, then /reload before anything else looks.
  on, budget = false, 5
  fire("PLAYER_LOGOUT")
  assert(db.combatStopped and not db.combatOwned, "a reload would forget the manual off")
  budget = 5; addon.combatLogEnabled(true); drain()
  assert(on)
  -- Refused on the way out: still switched off later, because the addon switched it on.
  place, budget = "none", 0
  fire("PLAYER_ENTERING_WORLD", false, false)
  budget = 5; drain()
  assert(not on and not db.combatOwned, "logging stayed on outside")
  -- Logging the player started by hand is left alone.
  on, place = true, "raid"
  fire("PLAYER_ENTERING_WORLD", false, false); drain()
  budget, place = 5, "none"
  fire("PLAYER_ENTERING_WORLD", false, false); drain()
  assert(on, "switched off the player's own log")
  -- A relog inside the instance starts with logging off.
  on, place, budget, db.combatOwned = false, "raid", 5, true
  fire("PLAYER_ENTERING_WORLD", true, false); drain()
  assert(on, "relog inside the raid")
  db.combatlog, on, budget = false, false, 5
  fire("ENCOUNTER_START", 1084, "Fixture", 9, 40); drain()
  assert(not on, "the option is off")
end
if soldRows then
  local event = legacy and "AUCTION_OWNED_LIST_UPDATE" or "OWNED_AUCTIONS_UPDATED"
  for _, frame in ipairs(createdFrames) do
    assert(not frame.events.CHAT_MSG_SAY and not frame.events.CHAT_MSG_CHANNEL, "player chat registered")
  end
  fire("AUCTION_HOUSE_SHOW")
  fire(event); drain()
  local listings = assert(ForeverLinkDB.last.auctions, "owned list not recorded").body
  assert(listings:find('"item":3827', 1, true) and not listings:find('"item":2453', 1, true), "only active rows are listings")
  local observed = assert(ForeverLinkDB.last.auctionPending, "sold owned rows not recorded").body
  assert(observed:find('"gross":700', 1, true) and observed:find('"quantity":3', 1, true), "sold row amount or quantity missing")
  now = now + 1
  fire(event); drain()
  assert(ForeverLinkDB.last.auctionPending.body == observed, "repeat read changed the pending observation")
  local message = ERR_AUCTION_SOLD_S:gsub("%%.-s", "Potion")
  fire("CHAT_MSG_SYSTEM", "An unrelated system message")
  fire("CHAT_MSG_SAY", message)
  fire("CHAT_MSG_SYSTEM", message .. " trailing text")
  assert(ForeverLinkDB.last.auctionPending.body == observed, "unrelated text created a sale")
  fire("CHAT_MSG_SYSTEM", message)
  local pending = ForeverLinkDB.last.auctionPending.body
  assert(pending:find('"item":3827,"name":"Potion"', 1, true), "localized sale notice not recorded or resolved")
  assert(not pending:find(message, 1, true) and not pending:find("PrivateBidder", 1, true), "private text saved")
  owned = false
  fire(event); drain()
  fire("AUCTION_HOUSE_CLOSED")
  owned = true
  fire(event); drain()
  assert(queries == 0, "The auction UI already supplied the owned list")
  if not legacy then
    now = 1796403671
    fire("MAIL_SHOW")
    fire("MAIL_INBOX_UPDATE"); drain()
    now = now + 60
    fire("MAIL_INBOX_UPDATE"); drain()
    fire("MAIL_CLOSED")
  end
end
if scenario == "mail" then
  local function mailRecords()
    local out = {}
    for _, line in ipairs(lines) do
      local body = line:match("^FLK1 %S+ %d+ mail 1/1 %d+ (.*)$")
      if body then out[#out + 1] = body end
    end
    return out
  end
  fire("MAIL_INBOX_UPDATE"); drain()
  assert(mailReads == 0, "inbox read while the mailbox was closed")
  fire("MAIL_SHOW")
  for _ = 1, 5 do fire("MAIL_INBOX_UPDATE") end
  drain()
  assert(#mailRecords() == 1, "one mailbox record per burst of inbox updates")
  local mail = mailRecords()[1]
  assert(mail:find('"shown":50', 1, true) and mail:find('"total":60', 1, true), "inbox cap not recorded")
  assert(mail:find('{"days":12.5000,"items":[[2589,20]],"kind":"player","money":500}', 1, true), "player mail stock missing")
  assert(mail:find('{"days":29.4000,"from":"Altx","items":[[2771,10]],"kind":"own_character"}', 1, true), "own-alt mail missing")
  assert(mail:find('{"days":1.5000,"items":[[21277,1],[21277,1]],"kind":"auction_expired"}', 1, true), "expired auction items missing")
  assert(mail:find('{"days":29,"kind":"auction_sold","money":960}', 1, true), "auction sale money missing")
  assert(mail:find('{"days":2.2500,"items":[[9001,2]],"kind":"system"}', 1, true), "older GetInboxItem order not read")
  assert(mail:find('{"cod":5000,"days":3,"kind":"player","returned":true}', 1, true), "COD letter missing")
  assert(mail:find('"unresolved":1', 1, true), "unresolved attachment not counted")
  local auction = assert(ForeverLinkDB.last.auctionResults).body
  assert(auction:find('"item":11174,"name":"Fixture Essence","pricePaid":1234,"quantity":2,"status":"bought"', 1, true),
    "buyer invoice not recorded with amount paid")
  assert(auction:find('"item":11176,"name":"Fixture Dust","quantity":1,"status":"bought"', 1, true),
    "won mail without an invoice must leave the price unknown")
  assert(not auction:find("PrivateSeller", 1, true) and not auction:find("Fixture Fake", 1, true), "purchase capture leaked other players")
  for _, private in ipairs({ "PrivatePlayerSender", "PrivateSubjectLine", "PrivateAltSubject", "PrivateSystemSubject",
    "Fixture Herald", "Fixture Auction House", "PrivateBuyer", "Mechanical Yeti" }) do
    assert(not mail:find(private, 1, true), "mail record leaked " .. private)
  end
  -- Closing before the deferred read records nothing.
  fire("MAIL_INBOX_UPDATE"); fire("MAIL_CLOSED"); drain()
  assert(#mailRecords() == 1, "inbox read after the mailbox closed")
  assert(not table.concat(lines, "\n"):find(" mail.unavailable ", 1, true), "closed mailbox reported as unavailable")
end
if scenario == "sales-query" then
  fire("AUCTION_HOUSE_SHOW")
  fire("AUCTION_HOUSE_SHOW")
  drain()
  assert(queries == 1, "One fallback query when the UI supplies no owned update")
  fire("OWNED_AUCTIONS_UPDATED"); drain()
  fire("AUCTION_HOUSE_CLOSED")
  fire("AUCTION_HOUSE_SHOW")
  fire("AUCTION_HOUSE_CLOSED"); drain()
  assert(queries == 1, "cancel the delayed owned query on close")
end
if containers then
  local function records(kind)
    local out = {}
    for _, line in ipairs(lines) do
      local body = line:match("^FLK1 %S+ %d+ " .. kind .. " 1/1 %d+ (.*)$")
      if body then out[#out + 1] = body end
    end
    return out
  end
  local bags = assert(records("bags")[1], "missing bags")
  assert(#records("bank") == 0, "bank read before the bank was opened")
  bankOpen = true
  fire("BANKFRAME_OPENED"); drain()
  local bank = assert(records("bank")[1], "missing bank")
  if scenario == "bags-forever" then
    assert(bags:find("[8831,12]", 1, true), "reagent bag item missing from bags")
    assert(not bank:find("8831", 1, true), "reagent bag counted as bank")
    assert(bank:find("[4306,20]", 1, true) and bank:find("[13463,3]", 1, true), "bank tab items missing")
    assert(not bank:find("9999", 1, true) and not bags:find("9999", 1, true), "legacy bank container scanned")
    assert(bags:find("[9998,1]", 1, true), "key ring item missing from bags")
    -- Container, size, used, bag item, family.
    assert(bags:find('"slots":[[0,16,1,0,0],[1,20,0,22251,32],[5,12,1,184937,0]]', 1, true), "bag slots: " .. bags)
    -- Names of stored items and of the bank bags themselves. One name arrives after the bank was read.
    assert(bank:find('"itemNames":{"14046":"Item14046","4306":"Item4306"}', 1, true), "bank names: " .. bank)
    lateBankName = true
    fire("GET_ITEM_INFO_RECEIVED", 13463, true); drain()
    local named = ForeverLinkDB.last.bank.body
    assert(named:find('"13463":"Item13463"', 1, true), "bank name not read again once loaded: " .. named)
    -- A tab holding something that is not a bag leaves the bag unknown.
    assert(bank:find('"slots":[[6,28,1,0,0],[7,24,0,14046,0],[14,14,2,0,0]]', 1, true), "bank slots: " .. bank)
  else
    assert(bags:find("[3030,70]", 1, true) and not bags:find("8831", 1, true), "Era bags are 0..4")
    assert(bank:find("[4306,20]", 1, true) and bank:find("[8831,12]", 1, true) and bank:find("[13463,3]", 1, true),
      "Era bank is -1 plus six bank bags")
    assert(not bank:find("9999", 1, true), "Era bank scanned past its last bank bag")
  end
  if scenario == "bags-forever" then
    assert(bank:find('"stats":{"agility":21}', 1, true) and bank:find('"suffixName":"of the Tiger"', 1, true)
      and bank:find('"setID":999', 1, true) and bank:find('"setName":"Fixture Set"', 1, true), "missing bank gear details")
  end
  -- A move inside an open bank tab or bank bag only fires the generic bag events.
  local tab = scenario == "bags-forever" and 14 or 10
  now = now + 5
  local reads = #records("bank")
  containers[tab][1].stackCount = 4
  fire("BAG_UPDATE_DELAYED"); drain()
  assert(#records("bank") == reads + 1 and records("bank")[reads + 1]:find("[13463,4]", 1, true), "bank change while open not refreshed")
  now = now + 5
  fire("BANKFRAME_CLOSED")
  bankOpen = false
  containers[0][1].stackCount = 8
  fire("BAG_UPDATE_DELAYED"); drain()
  assert(#records("bank") == reads + 1, "closed bank was read")
  assert(not table.concat(lines, "\n"):find(" bank.unavailable ", 1, true), "closed bank reported as unavailable")
  -- Closing the bank before the deferred read must not record an empty bank.
  fire("BANKFRAME_OPENED"); fire("BANKFRAME_CLOSED"); drain()
  assert(#records("bank") == reads + 1, "bank read after it closed")
end
if scenario == "threat" then
  local main
  for _, f in ipairs(createdFrames) do if f.events.ENCOUNTER_START then main = f end end
  assert(main and main.events.UNIT_THREAT_LIST_UPDATE and main.events.UNIT_THREAT_SITUATION_UPDATE, "threat events not registered")
  threatUnits.target, threatUnits.boss1 = true, true
  threatValues.target, threatValues.boss1 = { false, 1, 60 }, { false, 1, 70 }
  fire("UNIT_THREAT_LIST_UPDATE", "target"); drain()
  assert(#threatReads == 0, "threat read outside an encounter")
  fire("ENCOUNTER_START", 1084, "Onyxia", 9, 40)
  assert(#threatReads == 2, "encounter start should read target and boss1 once")
  threatClock = 1000.1
  threatValues.boss1 = { true, 3, 100 }
  local queued = #timers
  for _ = 1, 3 do fire("UNIT_THREAT_SITUATION_UPDATE", "player") end
  assert(#threatReads == 2 and #timers == queued + 1, "threat reads are not throttled to one trailing read")
  threatClock = 1000.6; drain()
  threatClock = 1001.2; threatValues.boss1 = { false, 2, 95 }; fire("UNIT_THREAT_LIST_UPDATE", "boss1"); drain()
  threatClock = 1001.8; threatValues.boss1 = { true, 3, 100 }; fire("UNIT_THREAT_LIST_UPDATE", "boss1"); drain()
  threatClock = 1002.4; threatValues.target = "secret"; fire("UNIT_THREAT_LIST_UPDATE", "target"); drain()
  local reads = #threatReads
  assert(reads == 10, "expected five passes over two units, got " .. reads)
  fire("ENCOUNTER_END", 1084, "Onyxia", 9, 40, 1); drain()
  threatClock = 1010; fire("UNIT_THREAT_LIST_UPDATE", "target"); drain()
  assert(#threatReads == reads, "threat read after the encounter ended")
  local sentLines = lines
  local record = assert(table.concat(lines, "\n"):match(" threat 1/1 %d+ ([^\n]+)"), "missing threat record")
  for _, part in ipairs({ '"id":1084', '"maxPct":100', '"aggroCount":2', '"samples":5' }) do
    assert(record:find(part, 1, true), "threat record lacks " .. part .. ": " .. record)
  end
  -- Numbers that stay hidden for a whole fight are no samples, and no summary with 0% threat.
  local secret = newproxy()
  function issecretvalue(value) return value == secret end
  threatClock, threatValues.target, threatValues.boss1, lines = 1100, { secret, secret, secret }, { secret, secret, secret }, {}
  fire("ENCOUNTER_START", 1085, "Fixture Boss", 9, 40); drain()
  fire("ENCOUNTER_END", 1085, "Fixture Boss", 9, 40, 1); drain()
  assert(not table.concat(lines, "\n"):find(" threat 1/", 1, true), "hidden threat was sent as 0%")
  issecretvalue, lines = nil, sentLines
  local hello = {}
  for _, line in ipairs(lines) do
    local chunk = line:match("^FLK1 %S+ %d+ hello %d+/%d+ %d+ (.*)$")
    if chunk then hello[#hello + 1] = chunk end
  end
  assert(table.concat(hello):find('"UnitDetailedThreatSituation":true', 1, true), "threat API missing from capabilities")
end
if scenario ~= "threat" then
  assert(not table.concat(lines, "\n"):find(" threat 1/", 1, true), "threat record without the threat API")
end
if scenario ~= "no-state-apis" then
  -- Same clock as the records above: tests/make_live_fixture.py observes them all at one fixed time.
  clawAutocast = false
  fire("PET_BAR_UPDATE")
  drain()
  petOut = false
  fire("UNIT_PET", "player")
  drain()
end
if scenario == "traits" then
  local function unspent() return ForeverLinkDB.last.talents.body:match('"unspent":(%d+)') end
  assert(unspent() == "4", "unspent class talent points missing")
  classPoints = 5
  fire("TRAIT_TREE_CURRENCY_INFO_UPDATED", 950); drain()
  assert(unspent() == "5", "a point gained on level up was not read")
  classPoints = 0
  fire("TRAIT_CONFIG_UPDATED", 88); drain()
  assert(unspent() == "0", "no points left is a known zero")
  classPoints = nil
  fire("TRAIT_CONFIG_UPDATED", 88); drain()
  assert(unspent() == nil, "an unreadable count must stay unknown")
  classPoints = 4
  fire("TRAIT_CONFIG_UPDATED", 88); drain()
end
if scenario == "basic" then
  local function rested() return ForeverLinkDB.last.player.body:match('"rested":(%d+)') end
  assert(rested() == "450", "rested experience missing")
  restedXP, restState = nil, 2
  fire("PLAYER_XP_UPDATE", "player"); drain()
  assert(rested() == "0", "the normal rest state means no rested experience")
  restState = nil
  fire("PLAYER_XP_UPDATE", "player"); drain()
  assert(rested() == nil, "unreadable rested experience must stay unknown")
  restedXP, restState = 450, 1
  fire("PLAYER_XP_UPDATE", "player"); drain()
end
local output = table.concat(lines, "\n")
if scenario == "basic" then
  local equipment = assert(output:match(" equip 1/[^\n]+"), "missing equipment")
  assert(equipment:find('"name":"Item15411"', 1, true), "missing equipped item name")
  assert(equipment:find('"enchantText":"+7 Fixture Agility"', 1, true), "missing applied enchant text")
  assert(equipment:match('%[2,15411,(%b{})'):find('"quality":3', 1, true), "missing equipped item quality")
  assert(not equipment:match('%[11,19325,(%b{})'):find("quality", 1, true), "uncached quality was guessed")
  assert(not equipment:find("Soulbound", 1, true), "inventory-only line is not an enchant")
  assert(not equipment:find("enchantUnknown", 1, true), "empty enchant field means no enchant")
  assert(equipment:find('"suffixID":-15', 1, true), "missing signed suffix ID")
  assert(equipment:find('"stats":{"agility":12,"intellect":7}', 1, true), "missing per-link equipment stats")
  assert(equipment:find('"suffixName":"of the Monkey"', 1, true), "missing suffix name")
  local bags = assert(output:match(" bags 1/[^\n]+"), "missing bags")
  assert(bags:find('"gear":[[10249,2,{', 1, true) and bags:find('"stats":{"agility":18}', 1, true),
    "bag variants must retain stats and dedupe identical links")
  local before, previousLines = statReads[bagCape], #lines
  fire("PLAYER_MONEY"); drain()
  assert(statReads[bagCape] == before and #lines == previousLines,
    "a known item is not looked up again and unchanged payloads are deduped")
  local stats = assert(output:match(" stats 1/[^\n]+"), "missing stats")
  assert(stats:find('"rangedHitModifier":5.2500', 1, true), "missing native ranged hit modifier")
  assert(stats:find('"resistances":{"arcane":16,"fire":12,"frost":14,"holy":11,"nature":13,"shadow":15}', 1, true),
    "the character sheet shows the effective resistance, the third value: " .. stats)
  assert(not output:find(" lockouts 1/", 1, true), "no lockouts before the server has answered")
  fire("UPDATE_INSTANCE_INFO"); drain()
  assert(ForeverLinkDB.last.lockouts.body == '{"lockouts":[]}', "an answered empty list is a fact")
  assert(stats:find('"itemHitPercent":1}', 1, true) or stats:find('"itemHitPercent":1,', 1, true),
    "spell and set effects are not individual item equip effects")
  assert(equipment:find('"displayName":"大师披风 of the Monkey"', 1, true), "missing full link name")
  assert(not equipment:find('"suffixID":0', 1, true), "zero means no suffix")
  assert(equipment:find('[2,15411,{', 1, true) and equipment:match('%[2,15411,(%b{})'):find('"itemLevel":63', 1, true),
    "missing effective item level")
  assert(equipment:match('%[15,10249,(%b{})'):find('"itemLevel":25', 1, true), "missing GetItemInfo item level")
  assert(not equipment:match('%[11,19325,(%b{})'):find("itemLevel", 1, true), "uncached item level was guessed")
  local ring = {}
  for row in output:gmatch(" equip 1/1 %d+ [^\n]*%[11,19325,(%b{})") do ring[#ring + 1] = row end
  assert(#ring >= 2 and ring[#ring]:find('"itemLevel":60', 1, true), "equipment not read again once the item was cached")
  assert(ringLevelReads == #ring, "equipment re-read more than once")
  local hello = {}
  for line in output:gmatch("[^\n]+") do
    local chunk = line:match("^FLK1 %S+ %d+ hello %d+/%d+ %d+ (.*)$")
    if chunk then hello[#hello + 1] = chunk end
  end
  assert(table.concat(hello):find('"C_Item.GetDetailedItemLevelInfo":true', 1, true), "item level API missing from capabilities")
  assert(output:find('"quantity":3', 1, true), "missing captured currency quantity")
end
assert(output:find('"mats":[[2453,1],[2452,1]]', 1, true), "reagent counts lost")
if scenario == "basic" then
  assert(output:find('"nextWeeklyReset":', 1, true), "missing weekly reset with offers")
  assert(output:find('"since":', 1, true), "offers missing when their list began")
end
if scenario == "basic" or scenario == "legacy-state-apis" then
  assert(output:find('"objectiveText":"Stranglethorn Raptor slain: 3/10"', 1, true), "missing objective text")
  assert(output:find('"objectiveSummary":"Speak to the marshal to receive a disguise."', 1, true), "missing objective summary")
  assert(not output:find("Long description", 1, true), "long quest description was collected")
end
for _, kind in ipairs({"played", "meta", "moneyLoot", "death"}) do
  assert(output:find(" " .. kind .. " 1/", 1, true), "missing " .. kind)
end
if scenario == "basic" then
  assert(output:find('"bindings":[["1","ACTIONBUTTON1"],["SHIFT-BUTTON4","MULTIACTIONBAR1BUTTON2"],["F","MULTIACTIONBAR1BUTTON2"],["W","MOVEFORWARD"],["UP","MOVEFORWARD"]]', 1, true),
    "missing key bindings")
  assert(output:find("!FLK2:actionbars", 1, true), "bindings must use the carrier 0.4.35+ helpers keep")
end
for _, kind in ipairs({"stats", "pet", "auras", "repair", "actionbars", "macros", "spellbook", "pvp", "collections"}) do
  local expected = scenario == "no-state-apis" and kind .. ".unavailable" or kind
  -- pet-modern has no function that reads the player's own spells. An unread book must not be sent as an empty one.
  local unread = scenario == "pet-modern" and kind == "spellbook"
  assert((output:find(" " .. expected .. " 1/", 1, true) ~= nil) ~= unread, (unread and "empty " or "missing ") .. expected)
end
if scenario == "basic" or scenario == "legacy-state-apis" or scenario == "pet-modern" then
  -- Reassemble chunked pet records by sequence number.
  local pets, parts = {}, {}
  for line in output:gmatch("[^\n]+") do
    local seq, part, total, chunk = line:match("^FLK1 %S+ (%d+) pet (%d+)/(%d+) %d+ (.*)$")
    if seq then
      parts[seq] = (parts[seq] or "") .. chunk
      if part == total then pets[#pets + 1] = parts[seq] end
    end
  end
  local first, dismissed = assert(pets[1], "missing pet"), pets[#pets]
  assert(first:find('"present":true', 1, true), "first pet record is the summoned pet")
  assert(first:find('"spell":17253', 1, true) and first:find('"rank":3', 1, true), "pet ability rank missing")
  assert(not first:find('"name":"Attack"', 1, true), "pet command listed as an ability")
  assert(first:find('"passive":true', 1, true), "passive pet ability not marked")
  assert(first:find('"command":"PET_ACTION_ATTACK"', 1, true), "pet bar command not marked")
  assert(first:find('"autocastAllowed":true', 1, true), "pet autocast missing")
  if scenario == "pet-modern" then
    assert(first:find('"source":"C_Traits"', 1, true) and first:find('Fixture Spiked Collar', 1, true), "pet trait talents missing")
  elseif scenario == "legacy-state-apis" then
    assert(first:find('"status":"unavailable"', 1, true), "pet talents should be unavailable when the pet argument is ignored")
    assert(not first:find("狂野怒火", 1, true), "player talents reported as pet talents")
  else
    assert(first:find('"source":"GetTalentInfo"', 1, true) and first:find('Fixture Cobra Reflexes', 1, true), "pet talent tree missing")
    assert(not first:find("Fixture Dive", 1, true), "unpurchased pet talent listed")
    assert(first:find('"unspent":3', 1, true), "unspent pet talent points missing")
  end
  assert(#pets >= 3, "pet bar change did not refresh the pet")
  assert(pets[#pets - 1]:find('"autocastEnabled":false', 1, true), "pet bar refresh missed the autocast change")
  assert(dismissed:find('"present":false', 1, true), "dismissed pet not reported")
  assert(dismissed:find('"lastSeen":{', 1, true) and dismissed:find('"spell":17253', 1, true), "dismissed pet lost its last details")
  assert(dismissed:find('"seenAt":' .. now, 1, true), "lastSeen does not keep the capture time")
end
if scenario == "pvp-location" then
  assert(output:match("!FLK2:pvp[^\n]+"), "battlegrounds must use the carrier 0.4.35+ helpers keep")
  assert(output:find('"matches":[{', 1, true) and output:find('"rankPointsGained":450', 1, true), "battleground missing from capture")
  assert(not output:find("PvpOtherguy", 1, true), "another player's score leaked")
end
if scenario == "warlock-pet" then
  -- Demon spells reach 0.4.35+ helpers only through the second carrier.
  local carrier = assert(output:match("!FLK2:pet[^\n]+"), "demons must use the carrier 0.4.35+ helpers keep")
  local demons = output:match('"demons":%[{[^\n]*') or ""
  assert(demons:find('"family":"Voidwalker"', 1, true) and demons:find('"spell":17253', 1, true) and demons:find('"rank":3', 1, true),
    "demon spells and ranks missing")
  local parts, kept = {}, false
  for line in output:gmatch("[^\n]+") do
    local seq, part, total, chunk = line:match("^FLK1 %S+ (%d+) pet (%d+)/(%d+) %d+ (.*)$")
    if seq then
      parts[seq] = (parts[seq] or "") .. chunk
      local body = parts[seq]
      if part == total and body:find('"present":false', 1, true) and body:find('"demons":[{', 1, true) then kept = true end
    end
  end
  assert(kept, "a dismissed demon keeps its spells")
  assert(carrier)
end
if scenario == "namesake" then
  -- Real logins with their SavedVariables. Oak-Willow and Oak-Birch share a first name and a helper ID.
  local who
  function UnitFullName() return who.name, who.surname end
  function UnitName(unit) return unit == "pet" and "Testcat" or who.name end
  function GetRealmName() return who.group or "Old Grove" end
  function UnitClass() return "Mage", "MAGE" end
  function UnitLevel() return who.level end
  function UnitGUID(unit) if unit == "player" then return who.guid end end
  local folders = {}
  local function login(character)
    who = character
    now = now + 60
    for i = #handlers, 1, -1 do handlers[i] = nil end
    timers, lines = {}, {}
    DEFAULT_CHAT_FRAME.AddMessage = function() end
    ForeverLinkCharDB = folders[character]
    assert(loadfile(path))("ForeverLink", {})
    fire("ADDON_LOADED", "ForeverLink")
    fire("PLAYER_ENTERING_WORLD", true, false)
    folders[character] = ForeverLinkCharDB
  end
  -- Every record in order, joined from its parts: {kind, time, body}.
  local function sent()
    local records, parts = {}, {}
    for _, line in ipairs(lines) do
      local seq, kind, part, total, t, chunk = line:match("^FLK1 %S+ (%d+) (%S+) (%d+)/(%d+) (%d+) (.*)$")
      if seq then
        parts[seq] = (parts[seq] or "") .. chunk
        if part == total then
          records[#records + 1] = { kind = parts[seq]:find("!FLK2:owner_", 1, true) and "owner" or kind, t = tonumber(t), body = parts[seq]:gsub('\\"', '"') }
        end
      end
    end
    return records
  end
  local function owner(optional)
    local found, player
    for _, record in ipairs(sent()) do
      if record.kind == "player" then player = record end
      if record.kind == "owner" then
        assert(player and player.t == record.t, "the token must carry its player record's time")
        found = record
      elseif record.kind == "hello" and not optional then
        assert(found and found.t == record.t, "a login line without a fresh token")
      end
    end
    if not found then return end
    assert(not found.body:find("Willow", 1, true) and not found.body:find("Birch", 1, true) and not found.body:find("Oak", 1, true)
      and not found.body:find("Player-", 1, true), "the token record names the character")
    return { token = found.body:match('"token":"(%x+)"'), since = tonumber(found.body:match('"since":(%d+)')),
      siblings = found.body:match('"siblings":%[(.-)%]') or "", open = found.body:find('"open":true', 1, true) ~= nil }
  end
  local willow = { name = "Oak", surname = "Willow", guid = "Player-91-000000AB", level = 30 }
  local birch = { name = "Oak", surname = "Birch", guid = "Player-91-000000CD", level = 30 }
  local other = { name = "Elm", surname = "Willow", guid = "Player-91-000000EF", level = 30 }
  if arg[3] == "capture" then
    -- One log per login, for the frozen helpers: willow, birch, willow, with a zone change in the second.
    now, ForeverLinkDB = tonumber(arg[4]) or now, {}
    for i, character in ipairs({ willow, birch, willow }) do
      if i == 3 then willow.level = 31 end
      login(character); drain()
      if i == 2 then now = now + 20; fire("PLAYER_ENTERING_WORLD", false, false); drain() end
      io.write("LOGIN ", character.surname, " ", character.level, " ", now, "\n", table.concat(lines, "\n"), "\nSAVED ", ForeverLinkDB.last.equip.body, "\n")
    end
    return
  end
  ForeverLinkDB = {}
  login(willow); drain()
  local a = assert(owner(), "no token")
  assert(#a.token == 24 and a.since == now and a.siblings == "" and not a.open)
  -- The save names its login beside the equipment. The log line does not.
  assert(ForeverLinkDB.last.equip.body:find('"login":{', 1, true) and ForeverLinkDB.last.equip.body:find(a.token, 1, true))
  for _, record in ipairs(sent()) do assert(record.kind ~= "equip" or not record.body:find(a.token, 1, true)) end
  now, lines = now + 30, {}
  fire("PLAYER_ENTERING_WORLD", false, false); drain()
  local zone = assert(owner(), "a zone change must repeat the token")
  assert(zone.token == a.token and zone.since == a.since, "a zone change is the same login")
  login(birch); drain()
  local b = owner()
  assert(b.token ~= a.token and b.siblings == '"' .. a.token .. '"' and not b.open and b.since > a.since)
  login(willow); drain()
  local back = owner()
  assert(back.token == a.token and back.siblings == '"' .. b.token .. '"', "a token must survive the other login")
  assert(ForeverLinkDB.last.player.body and not ForeverLinkDB.last.player.body:find(a.token, 1, true))
  login(other); drain()
  assert(owner().siblings == "" and not owner().open, "another first name is not a namesake")
  -- A new surname keeps the token. The old name is nobody's now, and the token is already known.
  willow.surname = "Alder"
  login(willow); drain()
  assert(owner().token == a.token, "a rename changed the token")
  willow.surname = "Willow"
  -- A character folder copied to a new character brings the counter along, never the token.
  folders[willow] = { installationId = a.token, craftSequence = 5 }
  ForeverLinkDB = {}
  login(willow); drain()
  assert(owner().token == a.token, "the character's own counter restores a lost account file")
  local copy = { name = "Oak", surname = "Rowan", guid = "Player-91-00000F0F", level = 30 }
  folders[copy] = { installationId = a.token, craftSequence = 5 }
  login(copy); drain()
  assert(owner().token ~= a.token and folders[copy].installationId ~= a.token, "two characters share a token")
  -- A full reinstall starts over and claims nothing about other characters.
  ForeverLinkDB, folders[willow] = {}, nil
  login(willow); drain()
  assert(owner().token ~= a.token and owner().siblings == "" and not owner().open)
  -- An older addon already recorded the other name.
  ForeverLinkDB, folders[willow] = { characters = { ["Oak-Birch"] = true, ["Oakley-Birch"] = true } }, nil
  login(willow); drain()
  assert(owner().open, "a namesake seen before the update is unknown")
  login(birch); drain()
  assert(not owner().open and owner().siblings ~= "", "both have logged in")
  -- An unreadable GUID sends no token. The next read sends it, although the player record is unchanged.
  local hidden = birch.guid
  birch.guid = nil
  login(birch)
  assert(not owner(true), "a token without an identity")
  birch.guid = hidden
  drain()
  assert(owner(true), "the token was not retried")
  -- The realm group stands in for a surname that is not readable yet. That is one character, not two.
  willow.surname = nil
  ForeverLinkDB, folders[willow] = { characters = { ["Oak-OldGrove"] = true }, last = { bags = { owner = "Oak-Old Grove", body = "{}", t = 1 } },
    auctionResults = { { owner = "Oak-Old Grove" } } }, nil
  login(willow); drain()
  local early = owner()
  assert(early.siblings == "" and not early.open, "the fallback name was counted as a namesake")
  willow.surname = "Willow"
  now, lines = now + 30, {}
  fire("PLAYER_ENTERING_WORLD", false, false); drain()
  assert(owner().token == early.token and owner().siblings == "" and not owner().open, "one character became its own namesake")
  assert(ForeverLinkDB.owners[willow.guid].name == "Oak-Willow", "the fallback name was kept")
  -- A surname that goes missing for a moment does not replace the known one.
  willow.surname = nil
  now, lines = now + 30, {}
  fire("PLAYER_ENTERING_WORLD", false, false); drain()
  assert(ForeverLinkDB.owners[willow.guid].name == "Oak-Willow" and owner().siblings == "" and not owner().open)
  willow.surname = "Willow"
  -- The same full name under a new GUID is the same character after a transfer.
  willow.guid = "Player-92-000000AB"
  login(willow); drain()
  assert(owner().token == early.token and owner().siblings == "", "a transfer changed the token")
  -- The same first name in another realm group has its own helper ID, so it is no namesake.
  birch.group = "Far Shore"
  login(birch); drain()
  assert(owner().siblings == "" and owner().token ~= early.token, "a character of another realm group was counted")
  birch.group = nil
  login(birch); drain()
  assert(owner().siblings ~= "", "two characters of one realm group are namesakes")
  -- Every way to send a login line: login, /reload and loading screens. owner() checks the pair before each.
  -- /flk sync and /flk probe send none, so the pair from the last one stays valid.
  local function count(kind)
    local n = 0
    for _, record in ipairs(sent()) do if record.kind == kind then n = n + 1 end end
    return n
  end
  for _, args in ipairs({ { true, false }, { false, true }, { false, false } }) do
    now, lines = now + 45, {}
    fire("PLAYER_ENTERING_WORLD", args[1], args[2]); drain()
    assert(count("hello") == 1 and owner().token)
  end
  for _, command in ipairs({ "sync", "probe" }) do
    now, lines = now + 45, {}
    SlashCmdList.FOREVERLINK(command); drain()
    assert(count("hello") == 0, "/flk " .. command .. " sends a login line without a token")
  end
  -- Any new sender of a login line must be added above.
  local source, senders = assert(io.open(path)):read("*a"), 0
  for _ in source:gmatch('emit%("hello"') do senders = senders + 1 end
  assert(senders == 1, "a login line is sent from an untested place")
  return
end
assert(not output:find(" error 1/", 1, true), "unexpected collector error")
assert(not output:find("Otherguy", 1, true), "another character leaked")
assert(not output:find("PrivateOther", 1, true), "named macro target leaked")
io.write(output, "\n")
