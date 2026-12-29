-- How much the addon writes and reads while a player stands in town or fights. Synthetic data, stubbed game API.
-- usage: luajit tests/addon_load.lua addon/ForeverLink   prints "<scenario> <log bytes> <tooltip reads> <records>" per minute
local dir = arg[1]
local clock, wall = 1000, 1796400000
local calls, ncalls = {}, 0
local function C(name, fn) return function(...) calls[name]=(calls[name] or 0)+1; ncalls=ncalls+1; return fn(...) end end
local logBytes, logLines, padBytes, recs = 0,0,0,{}
local realclock = os.clock
function time() return math.floor(wall + clock - 1000) end
function GetTime() return clock end
date = os.date
local timers = {}
C_Timer = { After=function(d,f) timers[#timers+1]={at=clock+math.max(d,0.016),f=f} end,
  NewTicker=function(p,f) local t; t={at=clock+p,f=function() f(); t.at=clock+p; timers[#timers+1]=t end, tick=true}; timers[#timers+1]=t; return {Cancel=function() end} end }
local curKinds = {}
C_Log = { LogMessage=function(s)
  logBytes=logBytes+#s+30; logLines=logLines+1
  if s:sub(1,4)=="FLKP" then padBytes=padBytes+#s+30
  else local k=s:match("^FLK1 %S+ %d+ (%S+) 1/"); if k then if k=="recipes" then k=s:match('!FLK[12]:([%a]+)') or k end; recs[k]=(recs[k] or 0)+1; curKinds[#curKinds+1]=k end end
end }
local fr = {}
UIParent={}; SlashCmdList={}; DEFAULT_CHAT_FRAME={AddMessage=function() end}; NUM_CHAT_WINDOWS=10
for i=1,40 do _G["ForeverLinkEquipmentTooltipTextLeft"..i]={GetText=C("tip.GetText",function() return "Equip: Improves something by "..i.."." end),GetTextColor=function() return 1,1,1 end} end
function CreateFrame(kind)
  local f={ev={}}
  f.RegisterEvent=function(s,e) s.ev[e]=true end
  f.RegisterUnitEvent=function(s,e) s.ev[e]=true; return true end
  f.SetScript=function(s,n,fn) if n=="OnEvent" then s.on=fn end end
  if kind=="GameTooltip" then
    f.SetInventoryItem=C("GameTooltip:SetInventoryItem",function() end); f.SetHyperlink=C("GameTooltip:SetHyperlink",function() end)
    f.NumLines=function() return 14 end; f.ClearLines=function() end; f.SetOwner=function() end; f.Hide=function() end
  else setmetatable(f,{__index=function(_,k) if type(k)=="string" and k:match("^%u") then return function() end end end}) end
  fr[#fr+1]=f; return f
end
local combat=false
function InCombatLockdown() return combat end
function print() end
function issecretvalue() return false end
function GetLocale() return "enUS" end
function GetCurrentRegion() return 1 end
function GetBuildInfo() return "1.60","1","",16001 end
function UnitFullName() return "Benchx","Testrealm" end
function UnitName() return "Benchx" end
function GetRealmName() return "Testrealm" end
function UnitGUID() return "Player-1-ABC" end
function UnitClass() return "Hunter","HUNTER" end
function UnitRace() return "Orc","Orc" end
function UnitLevel() return 60 end
xp=0; function UnitXP() return xp end; function UnitXPMax() return 1e5 end
money=123456; function GetMoney() return money end
function GetRealZoneText() return "Orgrimmar" end; function GetSubZoneText() return "Sub" end
function GetInstanceInfo() return "Kalimdor","none",0,"",5,0,false,1 end
function IsInInstance() return false,"none" end
function LoggingCombat() return false end; function LoggingChat() return false end
C_Map={GetBestMapForUnit=function() return 1454 end,GetMapInfo=function() return {name="Org",mapType=3} end,
  GetPlayerMapPosition=function() local x=(clock%100)/100; return {GetXY=function() return x,0.5 end} end,GetMapArtID=C("GetMapArtID",function(id) return ART and ART[id] end)}
C_MapExplorationInfo={GetExploredMapTextures=C("GetExploredMapTextures",function(id) return TEX and TEX[id] end)}
local function link(id) return "|cffa335ee|Hitem:"..id..":2564:0:0:0:0:0:0:60:0|h[Synthetic Item Name "..id.."]|h|r" end
-- bags: NB bags x 28 slots
local BAGS=6; local ammo=2000
C_Container={ GetContainerNumSlots=C("GetContainerNumSlots",function(b) return (b>=0 and b<=14) and 28 or 0 end),
 GetContainerItemInfo=C("GetContainerItemInfo",function(b,s) local id=10000+b*100+s; if b==0 and s==1 then return {itemID=9000,stackCount=ammo,hyperlink=link(9000)} end
   return {itemID=id,stackCount=(s%3==0) and 1 or 20,hyperlink=link(id)} end),
 GetContainerNumFreeSlots=function() return 0,0 end, ContainerIDToInventoryID=function(b) return 30+b end,GetItemCooldown=C("GetItemCooldown",function() return 0,0,1 end)}
C_Item={ GetItemInfo=C("GetItemInfo",function(l) local id=type(l)=="number" and l or tonumber(l:match("item:(%d+)")); local gear=id%3==0
   return "Synthetic Item Name "..id,link(id),4,60,60,"Armor","Plate",1,gear and "INVTYPE_CHEST" or "",134,1234,4,4,1,1 end),
 GetDetailedItemLevelInfo=C("GetDetailedItemLevelInfo",function() return 60 end),
 GetItemStats=C("GetItemStats",function() return {ITEM_MOD_STAMINA_SHORT=10,ITEM_MOD_STRENGTH_SHORT=11,ITEM_MOD_AGILITY_SHORT=5,RESISTANCE0_NAME=400,ITEM_MOD_CRIT_RATING_SHORT=8} end),
 GetItemNameByID=C("GetItemNameByID",function(id) return "Synthetic Item Name "..id end),GetItemInfoInstant=function(id) return id,"","","",1,1,0 end,
 GetItemCount=function() return 1 end,GetItemSetInfo=function() return "Set" end}
GetItemInfo=C_Item.GetItemInfo
function GetInventoryItemID(_,s) if s<=19 and s>0 then return 6000+s*3 elseif s>30 then return 5000+s elseif s==0 then return 9000 end end
function GetInventoryItemLink(_,s) if s<=19 and s>0 then return link(6000+s*3) end end
function GetInventoryItemDurability() return 50,60 end
function GetInventoryItemCooldown() return 0,0,1 end
function UnitUsesAmmo() return true end
-- quests: 35 with 4 objectives
progress=0
C_QuestLog={GetNumQuestLogEntries=function() return 40 end,
 GetInfo=C("C_QuestLog.GetInfo",function(i) if i%8==0 then return {isHeader=true,title="Zone"..i} end return {questID=100+i,title="Synthetic quest title "..i,level=60} end),
 IsComplete=C("IsComplete",function() return false end),IsFailed=function() return false end,ReadyForTurnIn=function() return false end,
 GetQuestObjectives=C("GetQuestObjectives",function(id) local o={} for k=1,4 do o[k]={text="Something slain by the player: "..progress.."/50",type="monster",finished=false,numFulfilled=progress,numRequired=50} end return o end),
 GetAllCompletedQuestIDs=C("GetAllCompletedQuestIDs",function() local t={} for i=1,3000 do t[i]=i*3 end return t end)}
GetQuestLogQuestText=C("GetQuestLogQuestText",function() return "desc",string.rep("Objective summary text ",10) end)
-- auras: 25 buffs, timed
C_UnitAuras={GetAuraDataByIndex=C("GetAuraDataByIndex",function(_,i) if i<=25 then return {name="Synthetic Buff "..i,spellId=20000+i,expirationTime=5000+i*60} end end)}
-- stats
for _,n in ipairs{"UnitAttackPower","UnitRangedAttackPower"} do _G[n]=function() return 1000,100,0 end end
function UnitStat() return 100,120,20,0 end; function UnitArmor() return 100,5000 end; function UnitResistance() return 0,10,10,0 end
function UnitRangedDamage() return 2.8,100,200 end; function UnitAttackSpeed() return 2.6 end
function GetCritChance() return 20 end; GetRangedCritChance=GetCritChance; function GetHitModifier() return 1 end; GetRangedHitModifier=GetHitModifier
function UnitHealthMax() return 5000 end; function UnitPowerMax() return 5000 end
function GetCombatRatingBonus() return 1 end
-- spells/cooldowns
C_Spell={GetSpellCooldown=C("GetSpellCooldown",function() return {startTime=0,duration=0,isEnabled=true} end),GetSpellInfo=C("C_Spell.GetSpellInfo",function(id) return {name="Spell "..tostring(id),spellID=id} end),GetSpellDescription=function() return string.rep("desc ",60) end}
C_SpellBook={GetNumSpellBookSkillLines=function() return 4 end,GetSpellBookSkillLineInfo=function(i) return {name="Tab"..i,itemIndexOffset=(i-1)*60,numSpellBookItems=60} end,
 GetSpellBookItemInfo=C("GetSpellBookItemInfo",function(i) return {name="Spell "..i,spellID=1000+i,itemType=1,isPassive=false} end),IsSpellBookItemLowRank=function() return false end}
Enum={SpellBookSpellBank={Player=0,Pet=1},SpellBookItemType={Spell=1,FutureSpell=2},BagIndex={Backpack=0,Bag_1=1,Bag_2=2,Bag_3=3,Bag_4=4,ReagentBag=5,CharacterBankTab_1=6,CharacterBankTab_2=7,CharacterBankTab_3=8,CharacterBankTab_4=9,CharacterBankTab_5=10,CharacterBankTab_6=11,CharacterBankTab_7=12,CharacterBankTab_8=13,CharacterBankTab_9=14}}
GetActionInfo=C("GetActionInfo",function(i) return "spell",1000+i end)
GetNumBindings=function() return 300 end; GetBinding=function(i) return "CMD"..i,"cat","K"..i end
GetNumMacros=function() return 60,18 end; GetMacroInfo=C("GetMacroInfo",function(i) return "m"..i,1,"#showtooltip\n/cast [@mouseover] Spell One\n/cast Spell Two\n/use 13\n" end)
function GetNumFactions() return 60 end; function GetFactionInfo(i) return "Faction "..i,"",5,0,6000,3000,false,false,false,false,false,false,false,i end
-- recipes
RECIPES=500; windowOpen=false
C_TradeSkillUI={GetBaseProfessionInfo=function() if windowOpen then return {professionName="Tailoring",skillLevel=300,maxSkillLevel=300,professionID=197} end end,
 GetAllRecipeIDs=C("GetAllRecipeIDs",function() if not windowOpen then return end local t={} for i=1,RECIPES do t[i]=30000+i end return t end),
 GetRecipeInfo=C("GetRecipeInfo",function(id) return {learned=true,name="Synthetic Recipe "..id,relativeDifficulty=1} end),
 GetRecipeSchematic=C("GetRecipeSchematic",function(id) local s={} for k=1,5 do s[k]={reagents={{itemID=40000+(id*k)%700}},quantityRequired=k} end return {outputItemID=50000+id,quantityMin=1,quantityMax=1,reagentSlotSchematics=s} end),
 GetRecipeRequirements=C("GetRecipeRequirements",function() return {{name="Forge",type=0}} end),GetRecipeCooldown=C("GetRecipeCooldown",function() return nil end)}
GetProfessions=function() return 1,2 end; GetProfessionInfo=function(i) if i==1 then return "Tailoring",1,300,300,0,0,197 else return "Enchanting",1,300,300,0,0,333 end end
function GetNumSkillLines() return 0 end
function IsAddOnLoaded(name) return name == "Auctionator" end
Auctionator={API={v1={GetAuctionPriceByItemID=C("Auctionator.price",function(_,id) return id*3 end),GetAuctionAgeByItemID=C("Auctionator.age",function() return 1 end),RegisterForDBUpdate=function() end}}}
-- legacy tree 3x40 nodes / talents
C_Traits={GetConfigsByType=function() return {9} end,GetConfigInfo=function(c) return {treeIDs=c==9 and {1187,1188,1189} or {950}} end,
 GetTreeNodes=function(t) local n={} for i=1,60 do n[i]=t*100+i end return n end,GetNodeInfo=C("C_Traits.GetNodeInfo",function(c,n) return {ID=n,ranksPurchased=1,maxRanks=5,posX=(n%6)*100,posY=n,entryIDs={n},activeEntry={entryID=n},conditionIDs={1}} end),
 GetEntryInfo=function(_,e) return {definitionID=e} end,GetDefinitionInfo=function(d) return {spellID=d} end,GetConditionInfo=function() return {spentAmountRequired=5} end,GetTreeCurrencyInfo=function() return {{traitCurrencyID=4225,quantity=5,maxQuantity=60,spent=50}} end}
C_ClassTalents={GetActiveConfigID=function() return 88 end}
C_CurrencyInfo={GetCurrencyListSize=function() return 40 end,GetCurrencyListInfo=function(i) return {name="Cur"..i,currencyID=i,quantity=5} end}
CRIT=600
GetAchievementInfo=C("GetAchievementInfo",function(id) return id,"Challenge "..id,10,false,nil,nil,nil,"d",0,1,"r",false,false,nil end)
GetAchievementNumCriteria=C("GetAchievementNumCriteria",function() return 5 end)
GetAchievementCriteriaInfo=C("GetAchievementCriteriaInfo",function(a,i) return "c"..i,0,false,1,5,"",0,0,"1/5",a*10+i end)
C_AchievementInfo={}
C_DateAndTime={GetSecondsUntilWeeklyReset=function() return 1000 end}
debugprofilestop=function() return realclock()*1000 end

local addon={}
local function load(f) local fn=assert(loadfile(dir.."/"..f)); fn("ForeverLink",addon) end
load("ExplorationData.lua"); load("LegacyChallengeData.lua")
if addon.explorationMaps then ART,TEX={}, {}; for id,m in pairs(addon.explorationMaps) do ART[id]=m.artID; local o={} for file in pairs(m.textures) do o[#o+1]={fileDataIDs={file}} end; TEX[id]=o end end
-- old saved history
ForeverLinkDB={sinks={clog=true}}; ForeverLinkCharDB={}
load("ForeverLink.lua")
local rows={}
collectgarbage("stop")
local function measure(label,fn,quiet)
  collectgarbage("collect"); collectgarbage("stop")
  calls,ncalls,logBytes,logLines,padBytes,curKinds={},0,0,0,0,{}
  local m,t=collectgarbage("count"),realclock(); fn(); local ms,kb=(realclock()-t)*1000,collectgarbage("count")-m
  if not quiet then
    local top={} for k,v in pairs(calls) do top[#top+1]={k,v} end table.sort(top,function(a,b) return a[2]>b[2] end)
    local s={} for i=1,math.min(4,#top) do s[i]=top[i][1].."="..top[i][2] end
    io.write(string.format("%-34s %7.2f ms %7.0f KB garbage  api=%-6d log=%.1f KB (pad %.1f) [%s] %s\n",label,ms,kb,ncalls,logBytes/1024,padBytes/1024,table.concat(curKinds,","):sub(1,70),table.concat(s," ")))
  end
  return ms,kb
end
local function fire(e,...) for _,f in ipairs(fr) do if f.ev[e] and f.on then f.on(f,e,...) end end end
local function advance(sec,label,min)
  local stop,agg=clock+sec,{n=0,ms=0,kb=0,max=0,log=0,pad=0,api=0,tips=0}
  while true do
    local best
    for i,t in ipairs(timers) do if t.at<=stop and (not best or t.at<timers[best].at) then best=i end end
    if not best then break end
    local at=math.max(clock,timers[best].at); clock=at
    local due={}
    for i=#timers,1,-1 do if timers[i].at<=at+0.001 then table.insert(due,1,table.remove(timers,i)) end end
    local ms,kb=measure("",function() for _,t in ipairs(due) do t.f() end end,true)
    agg.n=agg.n+1; agg.ms=agg.ms+ms; agg.kb=agg.kb+kb; agg.log=agg.log+logBytes; agg.pad=agg.pad+padBytes; agg.api=agg.api+ncalls
    agg.tips=agg.tips+(calls["GameTooltip:SetInventoryItem"] or 0)
    if ms>agg.max then agg.max=ms; agg.what=table.concat(curKinds,",") end
    if min and ms>=min then local top={} for k,v in pairs(calls) do top[#top+1]={k,v} end table.sort(top,function(a,b) return a[2]>b[2] end)
      io.write(string.format("   t=+%.2f frame %.2f ms %.0f KB api=%d [%s] %s\n",clock-(stop-sec),ms,kb,ncalls,table.concat(curKinds,","):sub(1,90),top[1] and top[1][1].."="..top[1][2] or "")) end
  end
  clock=stop; return agg
end

fire("ADDON_LOADED", "ForeverLink"); fire("PLAYER_ENTERING_WORLD", true, false)
advance(360)
local function perMinute(name, step)
  advance(10)
  for k in pairs(recs) do recs[k] = nil end
  local bytes, tips = 0, 0
  for i = 1, 300 do
    measure("", function() step(i) end, true)
    bytes, tips = bytes + logBytes, tips + (calls["GameTooltip:SetInventoryItem"] or 0)
    local a = advance(1)
    bytes, tips = bytes + a.log, tips + a.tips
  end
  local list = {}
  for k, v in pairs(recs) do list[#list + 1] = k .. "=" .. v end
  table.sort(list)
  io.write(table.concat({ name, math.floor(bytes / 5), math.floor(tips / 5), table.concat(list, ",") }, "\t"), "\n")
end
perMinute("town", function(i) if i % 2 == 0 then fire("UNIT_AURA", "player") end end)
combat = true
fire("PLAYER_REGEN_DISABLED")
perMinute("combat", function(i)
  if i % 2 == 0 then ammo = ammo - 1; fire("BAG_UPDATE", 0); fire("BAG_UPDATE_DELAYED") end
  fire("UNIT_AURA", "player"); fire("SPELL_UPDATE_COOLDOWN")
end)
for k in pairs(recs) do recs[k] = nil end
combat = false
fire("PLAYER_REGEN_ENABLED")
advance(5)
io.write("after\t0\t0\tbags=" .. (recs.bags or 0) .. "\n")
-- A corpse: how many kinds one frame reads at most, and whether known items are looked up again.
advance(30)
ammo, money, progress = ammo - 1, money + 5, progress + 1
fire("BAG_UPDATE_DELAYED"); fire("PLAYER_MONEY"); fire("QUEST_LOG_UPDATE"); fire("UNIT_AURA", "player")
local most, looked, stop = 0, 0, clock + 9
while clock < stop do
  local next_ = stop
  for _, t in ipairs(timers) do next_ = math.min(next_, math.max(clock, t.at)) end
  clock = next_
  local due = {}
  for i = #timers, 1, -1 do if timers[i].at <= clock + 0.001 then table.insert(due, 1, table.remove(timers, i)) end end
  measure("", function() for _, t in ipairs(due) do t.f() end end, true)
  local kinds = {}
  for _, k in ipairs(curKinds) do if k == "bags" or k == "quests" then kinds[k] = true end end
  local n = 0
  for _ in pairs(kinds) do n = n + 1 end
  most, looked = math.max(most, n), looked + (calls.GetItemStats or 0)
end
io.write("corpse\t", most, "\t", looked, "\tbags=", recs.bags or 0, "\n")
-- Moving alone writes to the disk at most once every thirty seconds.
advance(20)
for _ = 1, 60 do advance(1); fire("ZONE_CHANGED") end
local total = advance(60).pad
io.write("moving\t", math.floor(total), "\t0\tbags=0\n")
local shown = {}
print = function(text) shown[#shown + 1] = text end
C_AddOnProfiler = { IsEnabled = function() return true end,
  GetTopKAddOnsForMetric = function() return { { addOnName = "OtherAddon", metricValue = 40 } } end,
  GetAddOnMetric = function(name, m) return m == 7 and 3 or name == "OtherAddon" and 88 or 12 end }
Enum.AddOnProfilerMetric = { PeakTime = 4, CountTimeOver10Ms = 7 }
local logged = logLines
SlashCmdList.FOREVERLINK("perf")
io.write("perf\t", logLines - logged, "\t0\tbags=0\t", table.concat(shown, " / "), "\n")
