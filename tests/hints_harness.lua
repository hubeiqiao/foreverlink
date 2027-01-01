-- Loads every file of the .toc in order against stubbed WoW APIs and plays the moments that show a hint.
-- Usage: luajit tests/hints_harness.lua <addon folder> <locale> <scenario>
-- Prints every chat line and every question the box shows. All data is synthetic.
local dir, locale, scenario = arg[1], arg[2] or "enUS", arg[3]
local china = scenario:match("^china") ~= nil
function GetCurrentRegion() return china and 5 or 1 end
local printed, timers, frames = {}, {}, {}
local clock, now, day = 1000, 1796400000, 1
local combat, place, inRaid, leader, assistant = false, "none", true, false, false
local resting, ghost, zone = false, false, "Fixture Vale"
local logging, refused, switches = false, false, {}
local class = "HUNTER"
local worn, buffs = {}, {}

local function frame(kind, name)
  local f = { kind = kind, name = name, scripts = {}, events = {}, text = "", children = {}, shown = true }
  setmetatable(f, { __index = function(_, k) if k:match("^[A-Z]") then return function() end end end })
  function f:RegisterEvent(e) self.events[e] = true end
  function f:UnregisterEvent(e) self.events[e] = nil end
  function f:SetScript(k, fn) self.scripts[k] = fn end
  function f:HookScript(k, fn)
    local before = self.scripts[k]
    self.scripts[k] = function(...) if before then before(...) end; fn(...) end
  end
  function f:SetText(t) self.text = t end
  function f:GetText() return self.text end
  function f:SetSize(w, h) self.width, self.height = w, h end
  function f:SetWidth(w) self.width = w end
  function f:SetFocus() self.focused = true end
  function f:HighlightText() self.selected = self.text end
  function f:SetChecked(v) self.checked = v end
  function f:GetChecked() return self.checked end
  function f:Show() self.shown = true; if self.scripts.OnShow then self.scripts.OnShow(self) end end
  function f:Hide() self.shown = false end
  function f:IsShown() return self.shown end
  function f:CreateFontString() local s = frame("FontString"); self.children[#self.children + 1] = s; return s end
  function f:CreateTexture() return frame("Texture") end
  if name then _G[name] = f end
  frames[#frames + 1] = f
  return f
end
function CreateFrame(kind, name, parent)
  if kind == "GameTooltip" then error("no tooltip") end
  local f = frame(kind, name)
  if parent and parent.children then parent.children[#parent.children + 1] = f end
  return f
end
UIParent, UISpecialFrames, SlashCmdList, ChatFontNormal = {}, {}, {}, {}
function print(s) printed[#printed + 1] = s; io.write("chat\t", s, "\n") end
function time() return now end
function GetTime() return clock end
date = function() return "day " .. day end
C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end, NewTicker = function() end }
C_Log = { LogMessage = function() end }
function GetLocale() return locale end
function IsMacClient() return scenario == "mac" end
function GetBuildInfo() return "1.60.1", "1", "Dec 1 2026", 16001 end
function GetRealmName() return "Fixturerealm" end
function UnitFullName() return "Testhero", "Fixturerealm" end
function UnitName() return "Testhero" end
function UnitClass() return class, class end
function UnitGUID() return "Player-1-0000FEED" end
function InCombatLockdown() return combat end
function GetInstanceInfo() return place == "none" and "Fixture Continent" or "Fixture Keep", place, 0, "", 40, 0, false, 249 end
function IsInInstance() return place ~= "none", place end
function IsInRaid() return inRaid end
function IsResting() return resting end
function UnitIsDeadOrGhost() return ghost end
function UnitIsGroupLeader() return leader end
function UnitIsGroupAssistant() return assistant end
function GetInventoryItemLink(_, slot) return worn[slot] and "|Hitem:100:" .. worn[slot] .. ":::|h[Fixture Item " .. slot .. "]|h" end
function GetRealZoneText() return zone end
C_UnitAuras = { GetAuraDataByIndex = function(_, i) return buffs[i] and { name = buffs[i] } end }
C_ChatInfo = { IsLoggingCombat = function() return logging, false end }
function LoggingCombat(v)
  if refused then return nil end
  if v ~= nil then logging = v; switches[#switches + 1] = v end
  return logging
end

-- Blizzard's own link code must stay as it is: replacing or hooking it can spread taint.
local callbacks = {}
EventRegistry = { RegisterCallback = function(_, event, fn, owner) callbacks[#callbacks + 1] = { event, fn, owner } end }
if scenario == "no-registry" then EventRegistry = nil end
function SetItemRef() error("addon code must not call SetItemRef") end
local original = SetItemRef
local hooked = {}
function hooksecurefunc(target, name) hooked[#hooked + 1] = type(target) == "string" and target or name end
C_AuctionHouse = { PostCommodity = function() end, QueryOwnedAuctions = function() end }

local optionsPanel
Settings = { RegisterCanvasLayoutCategory = function(f) optionsPanel = f; return {} end, RegisterAddOnCategory = function() end }

if scenario ~= "no-client" then ForeverLinkHelper = { installed = true } end
ForeverLinkDB = { guideDone = true }
if scenario == "log-off" then ForeverLinkDB.combatlog = false end
if scenario == "priest" then class = "PRIEST" end

local shared = {}
for line in io.lines(dir .. "/ForeverLink.toc") do
  local file = line:match("^(%w+%.lua)%s*$")
  if file and file ~= "Helper.lua" then assert(loadfile(dir .. "/" .. file))("ForeverLink", shared) end
end

local function drain()
  local list = timers
  timers = {}
  for _, fn in ipairs(list) do fn() end
end
local function fire(event, ...)
  for i = 1, #frames do
    local f = frames[i]
    if f.events[event] and f.scripts.OnEvent then f.scripts.OnEvent(f, event, ...) end
  end
end
local function hints()
  local out = {}
  for _, line in ipairs(printed) do
    local kind = line:match("|Haddon:ForeverLink:(%a+):?%d*|h")
    if kind then out[#out + 1] = kind end
  end
  return table.concat(out, " ")
end
local function click(link)
  for _, c in ipairs(callbacks) do if c[1] == "SetItemRef" then c[2](c[3], link, "", "LeftButton") end end
  local box = ForeverLinkQuestion and ForeverLinkQuestion.box
  return box
end
local function enter(to, login, reload) place = to; fire("PLAYER_ENTERING_WORLD", login or false, reload or false); drain(); drain() end
local function boss(success, seconds, dead, id, name)
  fire("ENCOUNTER_START", id or 1084, name or "Fixture Boss", 9, 40)
  combat = true
  clock = clock + (seconds or 60)
  if dead then fire("PLAYER_DEAD") end
  fire("ENCOUNTER_END", 1084, "Fixture", 9, 40, success)
end
local function later() clock = clock + 1201 end
local function gather(raid, rest) inRaid, resting = raid, rest ~= false; fire("GROUP_ROSTER_UPDATE"); drain(); drain() end
local function peace() combat = false; fire("PLAYER_REGEN_ENABLED"); drain() end
local function said(text, why)
  local line = ""
  for _, one in ipairs(printed) do if one:find("|Haddon:ForeverLink:", 1, true) then line = one end end
  assert(line:find(text, 1, true), (why or "text") .. ": wanted '" .. text .. "' in '" .. line .. "'")
end
local en = locale == "enUS"
local function expect(want, why) assert(hints() == want, (why or "hints") .. ": wanted '" .. want .. "', got '" .. hints() .. "'") end

fire("ADDON_LOADED", "ForeverLink")
for _, slot in ipairs({ 5, 8, 9, 10, 15, 16 }) do worn[slot] = "1503" end
buffs = { "Fixture Buff", locale == "enUS" and "Well Fed" or "进食充分" }
enter("none", true)
if scenario ~= "log-off" and not china then enter("raid") else logging = false end

-- Only the English guide outside China has a question for the raid leader.
local LEAD = locale == "enUS" and not china and "wipe" or "lost"
local S = {}
function S.combat()
  boss(0, 60, true); drain()
  expect("", "never in combat")
  peace()
  expect("lost", "a member reviews their own fight after combat")
end
function S.leader()
  leader = true
  boss(0); peace()
  expect(LEAD)
end
function S.assistant()
  assistant = true
  boss(0); peace()
  expect(LEAD)
end
function S.party()
  leader, inRaid = true, false
  enter("party")
  boss(1); peace()
  expect("", "a dungeon kill is nothing to stop for")
  boss(0); peace()
  expect("lost", "a five-player group has no raid leader")
end
function S.kill()
  boss(1); peace(); boss(1); peace()
  expect("", "after a kill the raid moves on")
  ghost = true; enter("none"); resting = true; fire("PLAYER_UPDATE_RESTING"); drain()
  expect("", "a ghost is on the way back")
  ghost, resting = false, false; fire("PLAYER_UPDATE_RESTING"); drain()
  expect("", "still outside with the group")
  resting = true; fire("PLAYER_UPDATE_RESTING"); drain()
  expect("fight", "home after the raid, also for the leader")
  said(en and "Back from Fixture Keep." or "从Fixture Keep回来了")
  fire("PLAYER_UPDATE_RESTING"); drain()
  day = 2; fire("PLAYER_UPDATE_RESTING"); drain()
  expect("fight", "once for each raid")
  enter("raid"); boss(1); peace(); resting = false; enter("none"); expect("fight", "the group is still together outside")
  later(); gather(false, false)
  expect("fight fight", "left the group")
  day = 4; later(); gather(true); enter("raid"); fire("ENCOUNTER_START", 1084, "Fixture Boss", 9, 40); place = "none"
  fire("ENCOUNTER_END", 1084, "Fixture Boss", 9, 40, 1); drain(); gather(false)
  expect("fight fight fight", "released before the kill")
  said(en and "Back from Fixture Keep." or "从Fixture Keep回来了", "the raid, not where the ghost is")
  day = 5; enter("raid"); gather(true); boss(0); peace(); enter("none"); drain()
  expect("fight fight fight lost", "a raid without a kill had its line at the wipe")
end
function S.wipes()
  boss(0); peace(); said(en and "Wiped on Fixture Boss." or "打Fixture Boss灭团了", "the boss")
  for i = 1, 4 do boss(0); peace() end
  expect("lost lost", "the first and the third wipe on a boss")
  said(en and "Wiped on Fixture Boss 3 times." or "打Fixture Boss灭了 3 次", "how often")
  boss(0, 60, false, 1085); peace()
  expect("lost lost", "two a day")
  later(); fire("AUCTION_HOUSE_SHOW"); fire("AUCTION_HOUSE_AUCTION_CREATED", 1); fire("AUCTION_HOUSE_CLOSED")
  expect("lost lost", "an auction house inside a raid")
  enter("none"); fire("AUCTION_HOUSE_SHOW"); fire("AUCTION_HOUSE_AUCTION_CREATED", 1); fire("AUCTION_HOUSE_CLOSED")
  expect("lost lost sell", "wipes leave the quiet moments their own two")
end
function S.names()
  -- A name the client hides or that could break the line is left out.
  local hidden = {}
  function issecretvalue(v) return v == hidden end
  boss(0, 60, false, 1, hidden); peace(); said(en and "|r: Wiped. " or "：灭团了。", "a hidden name")
  boss(0, 60, false, 2, "Bad|Hname"); peace(); said(en and "|r: Wiped. " or "：灭团了。", "a broken name")
  day = 2; boss(0, 60, false, 3, "100% Boss"); peace(); said("100% Boss", "a percent sign")
end
function S.inside()
  -- Inside an instance only a wipe is worth a line. What can wait comes up outside.
  inRaid = false; enter("party")
  combat = true; fire("PLAYER_LEVEL_UP", 30); peace()
  expect("", "a level in a dungeon waits")
  boss(0); peace(); expect("lost", "a wipe does not")
  later(); fire("PLAYER_REGEN_ENABLED"); drain(); expect("lost", "still inside")
  enter("none"); expect("lost level", "outside")
end
function S.encounter()
  -- A dead player is out of combat while the others still fight.
  fire("ENCOUNTER_START", 1084, "Fixture Boss", 9, 40)
  combat = true; clock = clock + 60; fire("PLAYER_DEAD")
  local before = #printed
  shared.notice("logOff"); peace()
  assert(#printed == before, "said during the encounter")
  fire("ENCOUNTER_END", 1084, "Fixture Boss", 9, 40, 1); drain()
  assert(#printed == before + 1, "said after it")
end
function S.arrival()
  enter("none"); enter("raid")
  local before = #printed
  shared.notice("logOff"); boss(0, 20, true); peace()
  assert(#printed == before, "said on the way in")
  clock = clock + 20; fire("PLAYER_REGEN_ENABLED"); drain()
  expect("lost", "after the first half minute")
end
function S.retired()
  -- Kinds of 0.4.86 and before: their last counts still go out, and an old link in chat does nothing.
  local sent
  function shared.sendHintUse(rows) sent = rows end
  local today = math.floor(now / 86400)
  ForeverLinkDB.hintUse = { [today] = { reward = { 2, 0 }, bags = { 1, 1 } } }
  enter("none", true)
  assert(sent and #sent == 2, "the last counts of a retired kind were dropped")
  click("addon:ForeverLink:reward"); click("addon:ForeverLink:bags")
  assert(not ForeverLinkQuestion and ForeverLinkDB.hintUse[today].bags[2] == 1, "a retired link still works")
  ERR_INV_FULL = "Fixture full"
  function GetNumQuestChoices() return 3 end
  fire("QUEST_COMPLETE"); fire("UI_ERROR_MESSAGE", 3, "Fixture full"); drain()
  expect("")
end
function S.use()
  local sent = {}
  function shared.sendHintUse(rows)
    local out = {}
    for i, row in ipairs(rows) do out[i] = table.concat(row, ",") end
    sent[#sent + 1] = table.concat(out, " ")
  end
  local today = math.floor(now / 86400)
  local function last(want, why) assert(sent[#sent] == want, why .. ": " .. tostring(sent[#sent])) end
  boss(0); peace()
  last(today .. ",lost,1,0", "shown")
  click("addon:ForeverLink:lost"); click("addon:ForeverLink:lost")
  last(today .. ",lost,1,2", "opened")
  click("addon:ForeverLink:nosuch"); assert(#sent == 3, "an unknown link was counted")
  now, day = now + 86400, 2
  boss(0, 60, false, 1085); peace()
  last(today .. ",lost,1,2 " .. today + 1 .. ",lost,1,0", "yesterday stays, so a missed upload is made up")
  local n = #sent
  enter("none", false, true); assert(#sent == n, "a reload sends nothing")
  enter("none", true); assert(#sent == n + 1, "a login repeats the counts")
  now = now + 3 * 86400
  shared.hintsEnabled(false); shared.hintsEnabled(false)
  last(today + 4 .. ",off,1,0", "old days go, and switching off counts once")
  n = #sent
  boss(0, 60, false, 1086); peace(); click("addon:ForeverLink:lost")
  assert(#sent == n, "counted while suggestions are off")
end
function S.quests()
  enter("none")
  fire("QUEST_ACCEPTED", 1); fire("QUEST_ACCEPTED", 2); drain(); expect("", "two are easy to order")
  later(); fire("QUEST_ACCEPTED", 3); clock = clock + 5; fire("QUEST_ACCEPTED", 4); drain(); expect("", "two in ten minutes")
  clock = clock + 5; fire("QUEST_ACCEPTED", 5); fire("QUEST_REMOVED", 5); drain(); expect("quests")
  said(en and "3 new quests." or "刚接了 3 个任务")
end
function S.stuck()
  enter("none")
  fire("PLAYER_DEAD"); clock = clock + 1000; fire("PLAYER_DEAD"); expect("", "one death at a time")
  clock = clock + 300; fire("PLAYER_DEAD"); expect("stuck")
  said(en and "Died twice in Fixture Vale." or "在Fixture Vale连死两次")
  day = 2; later(); fire("PLAYER_DEAD"); zone = "Fixture Hills"; fire("PLAYER_DEAD"); expect("stuck stuck")
  said(en and "Died twice." or "：连死两次", "two places")
  day = 3; later(); enter("pvp"); fire("PLAYER_DEAD"); fire("PLAYER_DEAD"); expect("stuck stuck", "dying is part of a battleground")
end
function S.level()
  enter("none")
  fire("PLAYER_LEVEL_UP", 9); fire("PLAYER_LEVEL_UP", 23); expect("", "nothing new opens")
  combat = true; fire("PLAYER_LEVEL_UP", 30); expect(""); peace(); expect("level")
  said(en and "Level 30." or "30 级了")
  later(); fire("PLAYER_LEVEL_UP", 40); expect("level", "once a day")
  fire("PLAYER_LEVEL_UP", 60); expect("level cap")
end
function S.craft()
  enter("none")
  local rank, id, linked = 100, 171, false
  C_TradeSkillUI = { GetBaseProfessionInfo = function() return { skillLevel = rank, professionID = id, professionName = "Fixture Craft " .. id } end,
    IsTradeSkillLinked = function() return linked end, IsTradeSkillGuild = function() return false end }
  local function visit(to) fire("TRADE_SKILL_LIST_UPDATE"); rank = to; fire("TRADE_SKILL_LIST_UPDATE"); fire("TRADE_SKILL_CLOSE") end
  visit(100); expect("", "only looking")
  fire("TRADE_SKILL_LIST_UPDATE"); id, rank = 164, 140; fire("TRADE_SKILL_LIST_UPDATE"); fire("TRADE_SKILL_CLOSE"); expect("", "another profession")
  linked = true; visit(200); expect("", "someone else's")
  linked = false; rank = 299; visit(300); expect("", "finished")
  rank = 100; visit(103); expect("craft")
  said(en and "Fixture Craft 164 is at 103." or "Fixture Craft 164 103 点了")
  local box = click("addon:ForeverLink:craft:164")
  assert(box.text:find("Fixture Craft 164", 1, true), "the question names the profession: " .. box.text)
  assert(click("addon:ForeverLink:craft:171").text == ForeverLinkGuideText().questions.craft, "a link from before a reload")
  day = 2; later(); enter("party"); rank = 110; visit(112); enter("none"); expect("craft", "made inside an instance")
end
function S.week()
  local left = 5000
  C_DateAndTime = { GetSecondsUntilWeeklyReset = function() return left end }
  function UnitLevel() return 60 end
  enter("none", true); expect("", "the first login only notes the week")
  now, left = now + 4000, 1003; enter("none", true); expect("", "the same week")
  now, left = now + 2000, 603800; enter("none", false, true); expect("", "a reload")
  function UnitLevel() return 40 end; enter("none", true); expect("", "still leveling")
  function UnitLevel() return 60 end; enter("none", true); expect("week")
  enter("none", true); expect("week", "once")
end
function S.scan()
  enter("none")
  shared.scanned()
  expect("", "a scan that is sent after the visit")
  fire("AUCTION_HOUSE_SHOW"); drain(); shared.scanned()
  expect("sell", "new prices, and the auction house is open")
  said(en and "Scan done." or "扫描好了")
  fire("AUCTION_HOUSE_AUCTION_CREATED", 1); fire("AUCTION_HOUSE_CLOSED")
  expect("sell", "once a day")
end
function S.reset()
  clock = clock + 60
  boss(0, 2); peace()
  expect("", "a boss that resets at once is not a wipe")
  boss(0, 2, true); peace()
  expect("lost", "a quick death is")
end
function S.release()
  leader = true
  fire("ENCOUNTER_START", 1084, "Fixture", 9, 40)
  fire("PLAYER_DEAD")
  enter("none")
  expect(LEAD, "released before the client reported the end of the fight")
  enter("raid")
  fire("ENCOUNTER_START", 1084, "Fixture", 9, 40)
  day, clock = 2, clock + 60
  enter("none")
  expect(LEAD, "leaving alive is not a wipe")
end
function S.limits()
  -- One line per quiet kind and two of them a day.
  local function sell() fire("AUCTION_HOUSE_SHOW"); fire("AUCTION_HOUSE_AUCTION_CREATED", 1); fire("AUCTION_HOUSE_CLOSED") end
  boss(1); peace(); enter("none"); gather(false)
  expect("fight")
  worn[5] = ""; gather(true)
  expect("fight", "not right after another line")
  later(); gather(false); gather(true)
  expect("fight improve")
  later(); sell()
  expect("fight improve", "two a day in total")
  day = 2
  sell(); clock = clock + 1100; gather(false); gather(true)
  expect("fight improve sell", "a new day, and twenty minutes apart")
end
function S.ignored()
  for i = 1, 8 do day = i; boss(0, 60, false, i); peace(); boss(0, 60, false, 100 + i); peace() end
  expect("lost lost lost lost lost lost lost lost lost lost", "stops after five days without a click")
  shared.hintsEnabled(false); shared.hintsEnabled(true)
  boss(0, 60, false, 200); peace()
  expect("lost lost lost lost lost lost lost lost lost lost lost", "switched on by hand")
end
function S.quiet()
  enter("none")
  for i = 1, 6 do day = i; later(); fire("AUCTION_HOUSE_SHOW"); shared.scanned(); fire("AUCTION_HOUSE_CLOSED") end
  expect("sell sell sell", "a quiet kind stops after three days without a click")
end
function S.clicked()
  -- Records of 0.4.74 and before counted clicks and stopped after two.
  ForeverLinkDB.hints = { day = "day 0", today = 2, kinds = { wipe = { ignored = 0, clicks = 2 } } }
  local want = {}
  for i = 1, 9 do
    day = i; boss(0, 60, false, i); peace(); click("addon:ForeverLink:lost")
    want[i] = "lost"
  end
  expect(table.concat(want, " "), "a line that is used stays")
end
function S.told()
  boss(0); peace(); day = 2; boss(0, 60, false, 1085); peace()
  local n = 0
  for _, line in ipairs(printed) do if line:find("/flk settings", 1, true) then n = n + 1 end end
  assert(n == 1, "where to switch it off is said once, not " .. n)
end
function S.box()
  for _, kind in ipairs(LEAD == "wipe" and { "wipe", "lost", "fight", "sell", "improve", "quests", "stuck", "level", "cap", "craft", "week" }
    or { "lost", "fight", "sell", "improve", "quests", "stuck", "level", "cap", "craft", "week" }) do
    local box = assert(click("addon:ForeverLink:" .. kind), "no box")
    assert(box.focused and box.selected == box.text and box.text ~= "", "question not selected")
    assert(ForeverLinkQuestion.shown)
    io.write("box\t", kind, "\t", box.width, "\t", ForeverLinkQuestion.height, "\t", ForeverLinkQuestion.hint.text, "\t", box.text, "\n")
    box:SetText("typed over"); box.scripts.OnTextChanged(box, true)
    assert(box.text == box.value, "the question can be overwritten")
  end
end
S.mac, S.priest = S.box, S.box
function S.links()
  assert(SetItemRef == original, "SetItemRef replaced")
  for _, name in ipairs(hooked) do assert(name == "PostCommodity" or name == "LoggingCombat", "unexpected secure hook: " .. tostring(name)) end
  assert(#callbacks == 1 and callbacks[1][3], "one owned callback")
  for _, link in ipairs({ "addon:DBM:cancel:wipe", "addon:ForeverLinkOther:wipe", "addon:ForeverLink:unknown", "addon:ForeverLink:title",
    "item:19019", "player:Someone", "garrmission:ForeverLink:wipe" }) do click(link) end
  assert(not ForeverLinkQuestion, "another addon's link opened the box")
  assert(not ForeverLinkDB.hints, "another addon's link was counted")
end
S["no-client"] = function()
  boss(0); peace()
  fire("AUCTION_HOUSE_SHOW"); fire("AUCTION_HOUSE_AUCTION_CREATED", 1); fire("AUCTION_HOUSE_CLOSED")
  worn[5] = ""; enter("none"); gather(false); gather(true)
  logging = false; fire("ENCOUNTER_START", 1, "Fixture", 9, 40); drain()
  assert(not logging, "a manual off holds without the client too")
  expect("")
  for _, line in ipairs(printed) do assert(line:find("wowforeverlink.com/go", 1, true), "said before the client: " .. line) end
end
S["no-registry"] = function() boss(0); peace(); expect("", "a link nobody can click") end
function S.off()
  local boxes = {}
  for _, child in ipairs(optionsPanel.children) do if child.kind == "CheckButton" then boxes[#boxes + 1] = child end end
  assert(#boxes == 2, "two settings")
  for _, box in ipairs(boxes) do box.scripts.OnShow(box); assert(box.checked, "both start on") end
  boxes[2].checked = false; boxes[2].scripts.OnClick(boxes[2])
  boss(0); peace()
  expect("", "switched off")
  boxes[2].checked = true; boxes[2].scripts.OnClick(boxes[2])
  boss(0, 60, false, 1085); peace()
  expect("lost", "switched on again")
  assert(logging)
  boxes[1].checked = false; boxes[1].scripts.OnClick(boxes[1])
  assert(ForeverLinkDB.combatlog == false and not logging, "the combat log box did not switch it off")
end
function S.auction()
  enter("none")
  local function visit(use) fire("AUCTION_HOUSE_SHOW"); drain(); if use then use() end; fire("AUCTION_HOUSE_CLOSED") end
  visit()
  expect("", "only looking around")
  AuctionHouseFrame = { AuctionsFrame = frame("Frame") }
  visit(); visit()
  expect("", "a window that never opened")
  visit(function() AuctionHouseFrame.AuctionsFrame:Show() end)
  expect("sell", "looked at own auctions")
  assert(next(AuctionHouseFrame.AuctionsFrame.scripts) == "OnShow")
end
function S.improve()
  worn[5] = ""; enter("none"); enter("raid"); enter("raid", false, true)
  expect("", "inside the raid it is too late to fix anything")
  enter("none"); gather(false)
  expect("", "no raid group, no raid")
  gather(true, false)
  expect("", "out in the world there is no enchanter")
  resting = true; fire("PLAYER_UPDATE_RESTING"); drain()
  expect("improve", "grouped up in a city with no enchant on the chest")
  said(en and "Fixture Item 5 has no enchant." or "Fixture Item 5没附魔")
  day = 2; worn[10] = "0"; gather(true); enter("none"); fire("GROUP_ROSTER_UPDATE"); drain()
  expect("improve", "said once for each raid group")
  later(); gather(false); gather(true)
  expect("improve improve", "a new raid group on another day")
  said(en and "Fixture Item 5 and 1 more have no enchant." or "Fixture Item 5和另外 1 件没附魔")
  worn[10] = "1503"
  day = 3; later(); gather(false); gather(true, false); enter("raid"); resting = true; enter("none"); fire("PLAYER_UPDATE_RESTING"); drain()
  expect("improve improve", "home after the raid, still in the group")
  worn[5], buffs = "1503", {}; gather(false); gather(true)
  expect("improve improve", "enchanted: food in the city is no reason")
  worn = {}; gather(false); gather(true)
  expect("improve improve", "an empty slot has nothing to enchant")
  worn = { [5] = "" }; gather(false)
  resting = true; inRaid = true; fire("GROUP_ROSTER_UPDATE"); place = "raid"; drain()
  expect("improve improve", "already pulled into the raid")
end
S["log-off"] = function()
  enter("raid")
  expect("", "nothing on the way in")
  boss(0); peace()
  expect("log", "when there is a fight to review")
  assert(not logging, "the option is off")
  for i = 2, 4 do day = i; enter("none"); enter("raid"); boss(0, 60, false, i); peace() end
  expect("log lost lost lost", "said a single time")
  local before = #printed
  click("addon:ForeverLink:log")
  assert(ForeverLinkDB.combatlog == true and logging, "the link did not turn it on")
  drain()
  assert(#printed == before + 1, "one confirmation")
end
function S.china()
  leader = true
  click("addon:ForeverLink:log"); click("addon:ForeverLink:wipe")
  assert(not ForeverLinkQuestion, "an old link still works")
  enter("raid"); boss(0); peace()
  expect("lost", "a review of the player's own play")
  assert(not logging and #switches == 0, "the combat log was touched")
  later(); worn[5] = ""; enter("none"); gather(false); gather(true)
  expect("lost improve", "no word about the combat log")
end
function S.relog()
  -- Switched off by hand after it was seen on: it stays off, and the player hears about it once.
  logging = false
  local before = #printed
  clock = clock + 60
  fire("ENCOUNTER_START", 1, "Fixture", 9, 40); combat = true; drain()
  assert(not logging, "a boss pull overrode a manual off")
  assert(#printed == before, "nothing is said in combat")
  fire("ENCOUNTER_END", 1, "Fixture", 9, 40, 1); peace()
  assert(#printed == before + 1, "said once")
  fire("ENCOUNTER_START", 1, "Fixture", 9, 40); drain()
  assert(not logging and #printed == before + 1, "not said again")
end
function S.ask()
  SlashCmdList.FOREVERLINK("ask")
  local guide = ForeverLinkGuide
  assert(guide.shown and guide.tabs[4].visible ~= false)
  io.write("head\t", guide.head.text, "\n")
  assert(guide.box.text == ForeverLinkGuideText().questions.sell, "opens on the first question")
  for i, kind in ipairs({ "sell", "flip", "fight", "improve", LEAD == "wipe" and "wipe" or nil }) do
    guide.tabs[i].scripts.OnClick()
    assert(guide.box.text == ForeverLinkGuideText().questions[kind], "the page and the hint differ: " .. kind)
  end
  local before = #printed
  SlashCmdList.FOREVERLINK("")
  assert(table.concat(printed, "\n", before + 1):find("| ask |", 1, true), "/flk ask is not in the help")
end
S["china-options"] = function() S.options() end
function S.options()
  for i, child in ipairs(optionsPanel.children) do
    if child.kind == "CheckButton" then io.write("option\t", optionsPanel.children[i + 1].text, "\n") end
  end
end
assert(S[scenario], "unknown scenario")()
